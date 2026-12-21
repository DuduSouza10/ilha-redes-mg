//! Player da ilha: lê o que está tocando no Windows (Spotify, YouTube no navegador, qualquer
//! app que apareça no controle de mídia do Windows), manda para a ilha e controla play/pausa.
//! O "visualizer" usa o medidor de volume da saída de som, então as barras seguem o áudio real.

use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};

/// nível do som agora (0–1); a ilha pergunta quando vai desenhar o visualizer (sem fila de eventos)
static NIVEL: AtomicU32 = AtomicU32::new(0);
/// pedido de leitura imediata (depois de tocar/pausar/pular)
#[allow(dead_code)]
static FORCAR: AtomicBool = AtomicBool::new(false);
pub fn nivel() -> f32 {
    f32::from_bits(NIVEL.load(Ordering::Relaxed))
}

#[derive(Serialize, Clone, Default, PartialEq)]
#[allow(dead_code)]
pub struct Midia {
    pub titulo: String,
    pub artista: String,
    /// álbum (ajuda a achar a letra certa)
    pub album: String,
    pub app: String,
    pub tocando: bool,
    /// segundos
    pub pos: f64,
    pub dur: f64,
    /// imagem da capa (data URL); só vem quando a música muda
    pub capa: Option<String>,
}

/// o que está tocando agora (com a capa), para quem abrir depois (a central de controle da barra de menus)
pub static ATUAL: std::sync::Mutex<Option<Midia>> = std::sync::Mutex::new(None);
fn guardar(m: &Midia) {
    if let Ok(mut a) = ATUAL.lock() {
        let capa = if m.capa.is_none() { a.as_ref().filter(|x| x.titulo == m.titulo).and_then(|x| x.capa.clone()) } else { m.capa.clone() };
        *a = if m.titulo.is_empty() { None } else { Some(Midia { capa, ..m.clone() }) };
    }
}

#[cfg(windows)]
mod win {
    use super::Midia;
    use base64::Engine;
    use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};
    use tauri::{AppHandle, Emitter};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession as Sessao,
        GlobalSystemMediaTransportControlsSessionManager as Gerente,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus as Status,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    use windows::Win32::Media::Audio::{eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator};
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED};

    type R<T> = windows::core::Result<T>;

    fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        }
    }

    fn gerente() -> R<Gerente> {
        Gerente::RequestAsync()?.join()
    }

    fn medidor() -> R<IAudioMeterInformation> {
        unsafe {
            let en: IMMDeviceEnumerator = CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            let dev = en.GetDefaultAudioEndpoint(eRender, eConsole)?;
            dev.Activate::<IAudioMeterInformation>(CLSCTX_ALL, None)
        }
    }

    fn capa(r: &IRandomAccessStreamReference) -> R<String> {
        let s = r.OpenReadAsync()?.join()?;
        let n = s.Size()?.min(4_000_000) as u32;
        let tipo = s.ContentType()?.to_string();
        let leitor = DataReader::CreateDataReader(&s.GetInputStreamAt(0)?)?;
        leitor.LoadAsync(n)?.join()?;
        let mut buf = vec![0u8; n as usize];
        leitor.ReadBytes(&mut buf)?;
        let tipo = if tipo.is_empty() { "image/png".to_string() } else { tipo };
        Ok(format!("data:{};base64,{}", tipo, base64::engine::general_purpose::STANDARD.encode(buf)))
    }

    /// hora atual no formato do Windows (100 ns desde 1601)
    fn agora_win() -> i64 {
        let s = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default();
        (s.as_nanos() / 100) as i64 + 116_444_736_000_000_000
    }

    fn ler(s: &Sessao, com_capa: bool) -> R<Midia> {
        let p = s.TryGetMediaPropertiesAsync()?.join()?;
        let tocando = s.GetPlaybackInfo()?.PlaybackStatus()? == Status::Playing;
        let t = s.GetTimelineProperties()?;
        let mut pos = t.Position()?.Duration as f64 / 1e7;
        let dur = t.EndTime()?.Duration as f64 / 1e7;
        if tocando {
            // a posição é de quando o app avisou pela última vez; soma o tempo que passou
            let desde = (agora_win() - t.LastUpdatedTime()?.UniversalTime) as f64 / 1e7;
            if desde > 0.0 && desde < 3600.0 {
                pos += desde;
            }
        }
        let capa = if com_capa { p.Thumbnail().ok().and_then(|th| capa(&th).ok()) } else { None };
        Ok(Midia {
            titulo: p.Title()?.to_string(),
            artista: p.Artist()?.to_string(),
            album: p.AlbumTitle().map(|a| a.to_string()).unwrap_or_default(),
            app: s.SourceAppUserModelId()?.to_string(),
            tocando,
            pos: if dur > 0.0 { pos.min(dur) } else { pos },
            dur,
            capa,
        })
    }

    pub fn iniciar(app: AppHandle) {
        use super::{FORCAR, NIVEL};
        use std::sync::atomic::Ordering;
        std::thread::spawn(move || {
            com();
            let mut g: Option<Gerente> = None;
            let mut m: Option<IAudioMeterInformation> = None;
            let mut chave = String::new();
            let mut ultima = Midia::default();
            let mut ult_envio = Instant::now() - Duration::from_secs(60);
            let mut ult_info = Instant::now() - Duration::from_secs(10);
            let mut ult_medidor = Instant::now() - Duration::from_secs(60);
            loop {
                if g.is_none() {
                    g = gerente().ok();
                }
                // lê a cada 250 ms (ou na hora, depois de um comando), mas só avisa a ilha quando algo muda
                if FORCAR.swap(false, Ordering::Relaxed) || ult_info.elapsed() >= Duration::from_millis(250) {
                    ult_info = Instant::now();
                    let atual = g.as_ref().and_then(|g| g.GetCurrentSession().ok());
                    match &atual {
                        Some(s) => {
                            let titulo = s.TryGetMediaPropertiesAsync().and_then(|o| o.join()).and_then(|p| p.Title()).map(|t| t.to_string()).unwrap_or_default();
                            let nova = titulo != chave;
                            // primeiro avisa sem a capa (é o que demora), depois manda a capa
                            let mut info = ler(s, false).unwrap_or_default();
                            let pos_esperada = ultima.pos + if ultima.tocando { ult_envio.elapsed().as_secs_f64() } else { 0.0 };
                            let mudou = nova
                                || info.tocando != ultima.tocando
                                || info.artista != ultima.artista
                                || info.app != ultima.app
                                || (info.dur - ultima.dur).abs() > 0.5
                                || (info.pos - pos_esperada).abs() > 1.5
                                || ult_envio.elapsed() >= Duration::from_secs(5);
                            if mudou {
                                if nova {
                                    chave = titulo;
                                }
                                let _ = app.emit("midia", info.clone());
                                super::guardar(&info);
                                ultima = info.clone();
                                ult_envio = Instant::now();
                                if nova {
                                    if let Ok(com_capa) = ler(s, true) {
                                        if com_capa.capa.is_some() && com_capa.titulo == info.titulo {
                                            info.capa = com_capa.capa;
                                            super::guardar(&info);
                                            let _ = app.emit("midia", info);
                                        }
                                    }
                                }
                            }
                        }
                        None => {
                            if !chave.is_empty() || ultima.tocando {
                                chave.clear();
                                ultima = Midia::default();
                                super::guardar(&Midia::default());
                                let _ = app.emit("midia", Midia::default());
                            }
                        }
                    }
                }
                // o aparelho de som pode mudar (fone, caixa): refaz o medidor de tempos em tempos
                if m.is_none() || ult_medidor.elapsed() >= Duration::from_secs(15) {
                    ult_medidor = Instant::now();
                    m = medidor().ok();
                }
                if ultima.tocando {
                    let pico = m.as_ref().map(|med| unsafe { med.GetPeakValue() }.unwrap_or(0.0)).unwrap_or(0.0);
                    NIVEL.store(pico.to_bits(), Ordering::Relaxed);
                    std::thread::sleep(Duration::from_millis(30));
                } else {
                    NIVEL.store(0f32.to_bits(), Ordering::Relaxed);
                    std::thread::sleep(Duration::from_millis(120));
                }
            }
        });
    }

    pub fn controle(acao: &str) -> Result<(), String> {
        com();
        let g = gerente().map_err(|e| e.to_string())?;
        let s = g.GetCurrentSession().map_err(|_| "Nada tocando agora.".to_string())?;
        // "ir:83.5": pula para esse ponto da música (em segundos)
        if let Some(seg) = acao.strip_prefix("ir:") {
            let seg: f64 = seg.parse().map_err(|_| "Ponto inválido.".to_string())?;
            let ok = s.TryChangePlaybackPositionAsync((seg.max(0.0) * 1e7) as i64).and_then(|o| o.join()).map_err(|e| e.to_string())?;
            super::FORCAR.store(true, std::sync::atomic::Ordering::Relaxed);
            return if ok { Ok(()) } else { Err("Esse player não deixa mudar o ponto da música.".into()) };
        }
        let r = match acao {
            "proxima" => s.TrySkipNextAsync().and_then(|o| o.join()),
            "anterior" => s.TrySkipPreviousAsync().and_then(|o| o.join()),
            _ => s.TryTogglePlayPauseAsync().and_then(|o| o.join()),
        };
        super::FORCAR.store(true, std::sync::atomic::Ordering::Relaxed);
        r.map(|_| ()).map_err(|e| e.to_string())
    }
}

/// traz para a frente a janela de onde a música está tocando (Spotify, a aba do navegador…)
#[cfg(windows)]
mod janela {
    use windows::core::{BOOL, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
    use windows::Win32::System::Threading::{OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::WindowsAndMessaging::{EnumWindows, GetWindowTextW, GetWindowThreadProcessId, IsIconic, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE};

    struct Busca {
        titulo: String,
        exe: String,
        achado: Option<(i32, HWND)>,
    }

    fn exe_de(pid: u32) -> String {
        unsafe {
            let Ok(h) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
            let mut buf = [0u16; 520];
            let mut n = buf.len() as u32;
            let r = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, PWSTR(buf.as_mut_ptr()), &mut n);
            let _ = CloseHandle(h);
            if r.is_ok() { String::from_utf16_lossy(&buf[..n as usize]) } else { String::new() }
        }
    }

    unsafe extern "system" fn cada(h: HWND, lp: LPARAM) -> BOOL {
        let b = unsafe { &mut *(lp.0 as *mut Busca) };
        if !unsafe { IsWindowVisible(h) }.as_bool() {
            return BOOL(1);
        }
        let mut buf = [0u16; 512];
        let n = unsafe { GetWindowTextW(h, &mut buf) };
        if n <= 0 {
            return BOOL(1);
        }
        let titulo = String::from_utf16_lossy(&buf[..n as usize]).to_lowercase();
        let mut pid = 0u32;
        unsafe { GetWindowThreadProcessId(h, Some(&mut pid)) };
        let exe = exe_de(pid).to_lowercase();
        let mut pontos = 0;
        if !b.titulo.is_empty() && titulo.contains(&b.titulo) {
            pontos += 2;
        }
        if !b.exe.is_empty() && exe.contains(&b.exe) {
            pontos += 1;
        }
        if pontos > 0 && b.achado.map_or(true, |(p, _)| pontos > p) {
            b.achado = Some((pontos, h));
        }
        BOOL(1)
    }

    pub fn abrir(app: &str, titulo: &str) -> Result<(), String> {
        let a = app.to_lowercase();
        let exe: String = if a.contains("spotify") {
            "spotify".into()
        } else if a.contains("msedge") || a.contains("edge") {
            "msedge".into()
        } else if a.contains("chrome") {
            "chrome".into()
        } else if a.contains("firefox") {
            "firefox".into()
        } else if a.contains("brave") {
            "brave".into()
        } else if a.contains("opera") {
            "opera".into()
        } else if a.contains("deezer") {
            "deezer".into()
        } else if let Some(k) = ["whatsapp", "teams", "feishu", "lark", "outlook", "telegram", "discord", "slack", "zoom", "signal", "skype", "thunderbird"].iter().find(|k| a.contains(*k)) {
            (*k).to_string()
        } else if a.contains('!') {
            // identificador de app da loja: "Fabricante.NomeDoApp_xxxx!App" → "nomedoapp"
            let pacote = a.split('!').next().unwrap_or("").split('_').next().unwrap_or("");
            pacote.rsplit('.').next().unwrap_or("").to_string()
        } else {
            a.trim_end_matches(".exe").rsplit('\\').next().unwrap_or("").to_string()
        };
        let mut b = Busca { titulo: titulo.to_lowercase(), exe, achado: None };
        unsafe {
            let _ = EnumWindows(Some(cada), LPARAM(&mut b as *mut Busca as isize));
        }
        if let Some((_, h)) = b.achado {
            unsafe {
                if IsIconic(h).as_bool() {
                    let _ = ShowWindow(h, SW_RESTORE);
                }
                let _ = SetForegroundWindow(h);
            }
            return Ok(());
        }
        // não achou a janela: tenta abrir o app pelo identificador que o Windows deu
        std::process::Command::new("explorer.exe")
            .arg(format!("shell:AppsFolder\\{}", app))
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
pub use janela::abrir;
#[cfg(not(windows))]
pub fn abrir(_app: &str, _titulo: &str) -> Result<(), String> {
    Err("Só funciona no Windows.".into())
}

#[cfg(windows)]
pub use win::{controle, iniciar};

#[cfg(not(windows))]
pub fn iniciar(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn controle(_acao: &str) -> Result<(), String> {
    Err("O player só funciona no Windows.".into())
}
