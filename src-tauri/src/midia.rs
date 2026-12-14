//! Player da ilha: lê o que está tocando no Windows (Spotify, YouTube no navegador, qualquer
//! app que apareça no controle de mídia do Windows), manda para a ilha e controla play/pausa.
//! O "visualizer" usa o medidor de volume da saída de som, então as barras seguem o áudio real.

use serde::Serialize;

#[derive(Serialize, Clone, Default, PartialEq)]
#[allow(dead_code)]
pub struct Midia {
    pub titulo: String,
    pub artista: String,
    pub app: String,
    pub tocando: bool,
    /// segundos
    pub pos: f64,
    pub dur: f64,
    /// imagem da capa (data URL); só vem quando a música muda
    pub capa: Option<String>,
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
            app: s.SourceAppUserModelId()?.to_string(),
            tocando,
            pos: if dur > 0.0 { pos.min(dur) } else { pos },
            dur,
            capa,
        })
    }

    pub fn iniciar(app: AppHandle) {
        std::thread::spawn(move || {
            com();
            let mut g: Option<Gerente> = None;
            let mut m: Option<IAudioMeterInformation> = None;
            let mut chave = String::new();
            let mut tocando = false;
            let mut ult_info = Instant::now() - Duration::from_secs(10);
            let mut ult_medidor = Instant::now() - Duration::from_secs(60);
            loop {
                if g.is_none() {
                    g = gerente().ok();
                }
                if ult_info.elapsed() >= Duration::from_millis(1000) {
                    ult_info = Instant::now();
                    let atual = g.as_ref().and_then(|g| g.GetCurrentSession().ok());
                    let info = match &atual {
                        Some(s) => {
                            let titulo = s.TryGetMediaPropertiesAsync().and_then(|o| o.join()).and_then(|p| p.Title()).map(|t| t.to_string()).unwrap_or_default();
                            let nova = titulo != chave;
                            let r = ler(s, nova).unwrap_or_default();
                            if nova {
                                chave = titulo;
                            }
                            r
                        }
                        None => {
                            chave.clear();
                            Midia::default()
                        }
                    };
                    tocando = info.tocando;
                    let _ = app.emit_to("ilha", "midia", info);
                }
                // o aparelho de som pode mudar (fone, caixa): refaz o medidor de tempos em tempos
                if m.is_none() || ult_medidor.elapsed() >= Duration::from_secs(15) {
                    ult_medidor = Instant::now();
                    m = medidor().ok();
                }
                if tocando {
                    if let Some(med) = &m {
                        let pico = unsafe { med.GetPeakValue() }.unwrap_or(0.0);
                        let _ = app.emit_to("ilha", "nivel", pico);
                    }
                    std::thread::sleep(Duration::from_millis(45));
                } else {
                    std::thread::sleep(Duration::from_millis(250));
                }
            }
        });
    }

    pub fn controle(acao: &str) -> Result<(), String> {
        com();
        let g = gerente().map_err(|e| e.to_string())?;
        let s = g.GetCurrentSession().map_err(|_| "Nada tocando agora.".to_string())?;
        let r = match acao {
            "proxima" => s.TrySkipNextAsync().and_then(|o| o.join()),
            "anterior" => s.TrySkipPreviousAsync().and_then(|o| o.join()),
            _ => s.TryTogglePlayPauseAsync().and_then(|o| o.join()),
        };
        r.map(|_| ()).map_err(|e| e.to_string())
    }
}

#[cfg(windows)]
pub use win::{controle, iniciar};

#[cfg(not(windows))]
pub fn iniciar(_app: tauri::AppHandle) {}

#[cfg(not(windows))]
pub fn controle(_acao: &str) -> Result<(), String> {
    Err("O player só funciona no Windows.".into())
}
