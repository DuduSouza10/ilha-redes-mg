//! Notificações do Windows na ilha.
//! O Windows guarda as notificações de todos os apps num banco SQLite do próprio usuário
//! (%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db). Lemos só as novas, só para mostrar;
//! nada é alterado nem apagado.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Clone)]
pub struct Notificacao {
    pub id: i64,
    pub app: String,
    pub titulo: String,
    pub texto: String,
    /// ícone do app (ou a foto que a notificação trouxe), como data URL
    pub icone: Option<String>,
}

fn data_url(bytes: &[u8], mime: &str) -> String {
    use base64::Engine;
    format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes))
}

/// imagem própria da notificação (ex.: foto do contato), quando é um arquivo local
fn imagem_da_notificacao(xml: &str) -> Option<String> {
    let mut resto = xml;
    while let Some(i) = resto.find("<image") {
        resto = &resto[i..];
        let fim = resto.find('>')?;
        let tag = &resto[..fim];
        resto = &resto[fim..];
        if !tag.contains("appLogoOverride") {
            continue;
        }
        let a = tag.find("src=\"")? + 5;
        let b = tag[a..].find('"')? + a;
        let src = tag[a..b].replace("&amp;", "&");
        let caminho = src.strip_prefix("file:///").unwrap_or(&src).replace("%20", " ").replace('/', "\\");
        let p = std::path::Path::new(&caminho);
        if !p.is_absolute() {
            return None;
        }
        let bytes = std::fs::read(p).ok().filter(|b| b.len() < 1_500_000)?;
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("png").to_lowercase();
        let mime = match ext.as_str() { "jpg" | "jpeg" => "image/jpeg", "gif" => "image/gif", "webp" => "image/webp", "bmp" => "image/bmp", _ => "image/png" };
        return Some(data_url(&bytes, mime));
    }
    None
}

/// ícone do app pelo Menu Iniciar do Windows (vale para apps da loja e programas comuns)
#[cfg(windows)]
fn icone_do_app(aumid: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ};
    use windows::Win32::UI::Shell::{IShellItemImageFactory, SHCreateItemFromParsingName, SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY};
    unsafe {
        let item: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(format!("shell:AppsFolder\\{aumid}")), None).ok()?;
        let hbm = item.GetImage(SIZE { cx: 64, cy: 64 }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
        let dc = CreateCompatibleDC(None);
        let mut bi = BITMAPINFO::default();
        bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
        GetDIBits(dc, hbm, 0, 0, None, &mut bi, DIB_RGB_COLORS);
        let (w, h) = (bi.bmiHeader.biWidth, bi.bmiHeader.biHeight.abs());
        let mut buf = Vec::new();
        if w > 0 && h > 0 && w <= 512 && h <= 512 {
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB.0;
            bi.bmiHeader.biHeight = -h;
            buf = vec![0u8; (w * h * 4) as usize];
            GetDIBits(dc, hbm, 0, h as u32, Some(buf.as_mut_ptr() as *mut core::ffi::c_void), &mut bi, DIB_RGB_COLORS);
        }
        let _ = DeleteDC(dc);
        let _ = DeleteObject(HGDIOBJ(hbm.0));
        if buf.is_empty() {
            return None;
        }
        // BGRA → RGBA
        for px in buf.chunks_exact_mut(4) {
            px.swap(0, 2);
        }
        let mut png_bytes = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png_bytes, w as u32, h as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            let mut wr = enc.write_header().ok()?;
            wr.write_image_data(&buf).ok()?;
        }
        Some(data_url(&png_bytes, "image/png"))
    }
}
#[cfg(not(windows))]
fn icone_do_app(_aumid: &str) -> Option<String> {
    None
}

/// tira os textos (<text>…</text>) do XML da notificação
fn textos(xml: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut resto = xml;
    while let Some(i) = resto.find("<text") {
        resto = &resto[i..];
        let Some(fim_tag) = resto.find('>') else { break };
        if resto[..fim_tag].ends_with('/') {
            resto = &resto[fim_tag + 1..];
            continue;
        }
        let corpo = &resto[fim_tag + 1..];
        let Some(fecha) = corpo.find("</text>") else { break };
        let t = corpo[..fecha]
            .replace("&amp;", "&")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&#39;", "'");
        let t = t.trim();
        if !t.is_empty() {
            out.push(t.to_string());
        }
        resto = &corpo[fecha + 7..];
    }
    out
}

fn caminho() -> Option<std::path::PathBuf> {
    let base = std::env::var("LOCALAPPDATA").ok()?;
    let p = std::path::PathBuf::from(base).join("Microsoft").join("Windows").join("Notifications").join("wpndatabase.db");
    p.exists().then_some(p)
}

fn ler_novas(con: &rusqlite::Connection, desde: i64) -> rusqlite::Result<Vec<Notificacao>> {
    let mut st = con.prepare(
        "SELECT n.Id, n.Payload, h.PrimaryId FROM Notification n \
         JOIN NotificationHandler h ON n.HandlerId = h.RecordId \
         WHERE n.Type = 'toast' AND n.Id > ?1 ORDER BY n.Id LIMIT 30",
    )?;
    let linhas = st.query_map([desde], |r| {
        let id: i64 = r.get(0)?;
        let payload: Vec<u8> = r.get::<_, Option<Vec<u8>>>(1)?.unwrap_or_default();
        let app: String = r.get::<_, Option<String>>(2)?.unwrap_or_default();
        Ok((id, payload, app))
    })?;
    let mut out = Vec::new();
    for l in linhas.flatten() {
        let (id, payload, app) = l;
        let xml = String::from_utf8_lossy(&payload);
        let t = textos(&xml);
        if t.is_empty() {
            continue;
        }
        let icone = imagem_da_notificacao(&xml);
        out.push(Notificacao { id, app, titulo: t[0].clone(), texto: t[1..].join(" · "), icone });
    }
    Ok(out)
}

/// notificação para a central de notificações da barra de menus (com a hora em que chegou e o nome do app)
#[derive(Serialize, Clone)]
pub struct NotifCentro {
    pub id: i64,
    pub app: String,
    pub nome: String,
    pub titulo: String,
    pub texto: String,
    pub icone: Option<String>,
    /// milissegundos desde 1970
    pub em: i64,
}

/// nome do app pelo Menu Iniciar ("Microsoft Teams", "WhatsApp"…)
#[cfg(windows)]
fn nome_do_app(aumid: &str) -> Option<String> {
    use windows::core::HSTRING;
    use windows::Win32::System::Com::CoTaskMemFree;
    use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};
    unsafe {
        let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(format!("shell:AppsFolder\\{aumid}")), None).ok()?;
        let p = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
        let s = p.to_string().ok();
        CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
        s
    }
}
#[cfg(not(windows))]
fn nome_do_app(_a: &str) -> Option<String> {
    None
}

/// as últimas notificações do Windows (só leitura: nada é apagado)
pub fn recentes(n: u32) -> Vec<NotifCentro> {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
        let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
    }
    let Some(p) = caminho() else { return vec![] };
    let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
    let Ok(con) = rusqlite::Connection::open_with_flags(&p, flags) else { return vec![] };
    let _ = con.busy_timeout(std::time::Duration::from_millis(500));
    let Ok(mut st) = con.prepare(
        "SELECT n.Id, n.Payload, h.PrimaryId, IFNULL(n.ArrivalTime, 0) FROM Notification n \
         JOIN NotificationHandler h ON n.HandlerId = h.RecordId \
         WHERE n.Type = 'toast' ORDER BY n.Id DESC LIMIT ?1",
    ) else {
        return vec![];
    };
    let Ok(linhas) = st.query_map([n], |r| {
        Ok((r.get::<_, i64>(0)?, r.get::<_, Option<Vec<u8>>>(1)?.unwrap_or_default(), r.get::<_, Option<String>>(2)?.unwrap_or_default(), r.get::<_, i64>(3)?))
    }) else {
        return vec![];
    };
    let mut icones: std::collections::HashMap<String, (Option<String>, String)> = std::collections::HashMap::new();
    let mut out = Vec::new();
    for (id, payload, app, chegou) in linhas.flatten() {
        if app.to_lowercase().contains("ilha") || app.contains("br.redesmg") {
            continue;
        }
        let xml = String::from_utf8_lossy(&payload);
        let t = textos(&xml);
        if t.is_empty() {
            continue;
        }
        let (ic, nome) = icones
            .entry(app.clone())
            .or_insert_with(|| {
                #[cfg(windows)]
                let ic = icone_do_app(&app);
                #[cfg(not(windows))]
                let ic = None;
                (ic, nome_do_app(&app).unwrap_or_else(|| app.rsplit(['!', '\\', '.']).next().unwrap_or(&app).to_string()))
            })
            .clone();
        // ArrivalTime vem em FILETIME (de 100 em 100 nanossegundos desde 1601)
        let em = if chegou > 0 { chegou / 10_000 - 11_644_473_600_000 } else { 0 };
        out.push(NotifCentro { id, app, nome, titulo: t[0].clone(), texto: t[1..].join(" · "), icone: imagem_da_notificacao(&xml).or(ic), em });
    }
    out
}

fn ultimo_id(con: &rusqlite::Connection) -> i64 {
    con.query_row("SELECT IFNULL(MAX(Id), 0) FROM Notification", [], |r| r.get(0)).unwrap_or(0)
}

/* ---------- balões do Windows ----------
   Para as notificações aparecerem só na ilha, desligamos a opção oficial "Mostrar balões de notificação"
   de cada app (ShowBanner = 0). Elas continuam chegando e indo para a central de notificações.
   Guardamos quais apps mudamos para devolver tudo como estava (ao desligar a função ou desinstalar). */
use std::sync::atomic::{AtomicBool, Ordering};
static SEM_BALAO: AtomicBool = AtomicBool::new(false);

#[cfg(windows)]
mod baloes {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;
    const BASE: &str = r"Software\Microsoft\Windows\CurrentVersion\Notifications\Settings";
    const NOSSO: &str = r"Software\IlhaRedesMG\Baloes";

    fn propria(n: &str) -> bool {
        let l = n.to_lowercase();
        l.contains("br.redesmg") || l.contains("ilha")
    }

    pub fn esconder_um(hk: &RegKey, nome: &str) {
        if propria(nome) {
            return;
        }
        let Ok(k) = hk.open_subkey_with_flags(format!(r"{BASE}\{nome}"), KEY_READ | KEY_WRITE) else { return };
        if k.get_value::<u32, _>("ShowBanner").ok() == Some(0) {
            return; // já estava sem balão (pela pessoa ou por nós): não mexe
        }
        if k.set_value("ShowBanner", &0u32).is_ok() {
            if let Ok((n, _)) = hk.create_subkey(NOSSO) {
                let _ = n.set_value(nome, &1u32);
            }
        }
    }

    pub fn esconder_todos() {
        let hk = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(base) = hk.open_subkey(BASE) else { return };
        let nomes: Vec<String> = base.enum_keys().flatten().collect();
        for n in nomes {
            esconder_um(&hk, &n);
        }
    }

    pub fn restaurar() {
        let hk = RegKey::predef(HKEY_CURRENT_USER);
        let Ok(n) = hk.open_subkey(NOSSO) else { return };
        let nomes: Vec<String> = n.enum_values().flatten().map(|(k, _)| k).collect();
        for nome in nomes {
            if let Ok(k) = hk.open_subkey_with_flags(format!(r"{BASE}\{nome}"), KEY_WRITE) {
                let _ = k.delete_value("ShowBanner");
            }
        }
        let _ = hk.delete_subkey_all(NOSSO);
    }
}

/// liga (esconde os balões dos outros apps) ou desliga (devolve como estava)
pub fn baloes(esconder: bool) {
    SEM_BALAO.store(esconder, Ordering::Relaxed);
    #[cfg(windows)]
    {
        if esconder {
            baloes::esconder_todos();
        } else {
            baloes::restaurar();
        }
    }
}

pub fn iniciar(app: AppHandle) {
    std::thread::spawn(move || {
        #[cfg(windows)]
        unsafe {
            use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
        let mut icones: std::collections::HashMap<String, Option<String>> = std::collections::HashMap::new();
        let mut desde: Option<i64> = None;
        let mut volta = 0u32;
        loop {
            // apps novos aparecem na lista do Windows depois da primeira notificação: confere de tempos em tempos
            volta += 1;
            if volta % 20 == 0 && SEM_BALAO.load(Ordering::Relaxed) {
                #[cfg(windows)]
                baloes::esconder_todos();
            }
            let espera = match caminho() {
                None => 30,
                Some(p) => {
                    let flags = rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY | rusqlite::OpenFlags::SQLITE_OPEN_NO_MUTEX;
                    match rusqlite::Connection::open_with_flags(&p, flags) {
                        Err(_) => 10,
                        Ok(con) => {
                            let _ = con.busy_timeout(std::time::Duration::from_millis(500));
                            let d = *desde.get_or_insert_with(|| ultimo_id(&con)); // ao abrir, não repete as antigas
                            if let Ok(novas) = ler_novas(&con, d) {
                                for n in novas {
                                    desde = Some(n.id.max(desde.unwrap_or(0)));
                                    // as da própria ilha não voltam para ela
                                    if n.app.to_lowercase().contains("ilha") || n.app.contains("br.redesmg") {
                                        continue;
                                    }
                                    #[cfg(windows)]
                                    if SEM_BALAO.load(Ordering::Relaxed) {
                                        baloes::esconder_um(&winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER), &n.app);
                                    }
                                    let mut n = n;
                                    if n.icone.is_none() {
                                        n.icone = icones.entry(n.app.clone()).or_insert_with(|| icone_do_app(&n.app)).clone();
                                    }
                                    let _ = app.emit_to("ilha", "notificacao", n);
                                }
                            }
                            1
                        }
                    }
                }
            };
            std::thread::sleep(std::time::Duration::from_secs(espera));
        }
    });
}

#[cfg(test)]
mod testes {
    use super::textos;
    #[test]
    fn le_textos() {
        let x = r#"<toast><visual><binding template="ToastGeneric"><text id="1">Maria</text><text>Bora &amp; já!</text><text/></binding></visual></toast>"#;
        assert_eq!(textos(x), vec!["Maria".to_string(), "Bora & já!".to_string()]);
    }
}
