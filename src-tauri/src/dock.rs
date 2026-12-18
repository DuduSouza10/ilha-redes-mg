//! Dock no estilo do Mac: esconde a barra de tarefas do Windows (em todos os monitores), reserva o espaço
//! do dock embaixo da tela, lista as janelas abertas, tira os ícones dos apps, abre e foca apps e lista
//! todos os apps instalados para o Launchpad.
//!
//! A barra volta sempre que o dock é desligado, que o JetPeeky fecha ou é desinstalado. Se o app cair,
//! a próxima abertura com o dock desligado devolve a barra (o estado fica anotado no registro).

use serde::Serialize;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};

static ESCONDER: AtomicBool = AtomicBool::new(false);
static VIGIA: AtomicBool = AtomicBool::new(false);

#[derive(Serialize, Clone)]
pub struct Janela {
    pub hwnd: isize,
    pub titulo: String,
    /// caminho do .exe (minúsculo) ou o id do app da loja
    pub app: String,
    /// id para tirar o ícone e abrir de novo (caminho do .exe ou shell:AppsFolder\…)
    pub id: String,
    pub nome: String,
    pub ativa: bool,
    pub minimizada: bool,
}

#[derive(Serialize, Clone)]
pub struct App {
    pub nome: String,
    /// o que abre o app (atalho .lnk, .exe ou shell:AppsFolder\…)
    pub id: String,
    /// para casar com as janelas abertas: .exe em minúsculo ou id do app da loja
    pub app: String,
}

fn icones() -> &'static Mutex<HashMap<String, Option<String>>> {
    static C: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    C.get_or_init(|| Mutex::new(HashMap::new()))
}

#[cfg(windows)]
mod w {
    use super::*;
    use windows::core::{w, Interface, HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT, SIZE, TRUE, WPARAM};
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
    use windows::Win32::Graphics::Gdi::{CreateCompatibleDC, DeleteDC, DeleteObject, GetDIBits, BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HGDIOBJ};
    use windows::Win32::Storage::Packaging::Appx::GetApplicationUserModelId;
    use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, IPersistFile, CLSCTX_INPROC_SERVER, COINIT_APARTMENTTHREADED, STGM_READ};
    use windows::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
    use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_A, VK_D, VK_LWIN, VK_MENU, VK_N};
    use windows::Win32::UI::Shell::{
        IEnumShellItems, IShellItem, IShellItemImageFactory, IShellLinkW, SHAppBarMessage, SHCreateItemFromParsingName, ShellExecuteW, ShellLink, ABE_BOTTOM, ABM_GETSTATE,
        ABM_NEW, ABM_QUERYPOS, ABM_REMOVE, ABM_SETPOS, ABM_SETSTATE, ABS_AUTOHIDE, APPBARDATA, BHID_EnumItems, SIGDN_NORMALDISPLAY, SIGDN_PARENTRELATIVEPARSING,
        SIIGBF_BIGGERSIZEOK, SIIGBF_ICONONLY,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, EnumWindows, FindWindowExW, FindWindowW, GetClassNameW, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW,
        GetWindowThreadProcessId, IsIconic, IsWindowVisible, PostMessageW, SetForegroundWindow, ShowWindow, GWL_EXSTYLE, GW_OWNER, SW_HIDE, SW_MINIMIZE, SW_RESTORE, SW_SHOW,
        SW_SHOWNORMAL, WM_CLOSE, WS_EX_TOOLWINDOW,
    };
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    const REG: &str = r"Software\IlhaRedesMG\Dock";
    /// marca das teclas que o próprio JetPeeky manda (o gancho da tecla Windows deixa passar)
    const MARCA: usize = 0x4A50_4B59;

    fn com() {
        unsafe {
            let _ = CoInitializeEx(None, COINIT_APARTMENTTHREADED);
        }
    }

    /* ---------- barra de tarefas ---------- */

    fn barras() -> Vec<HWND> {
        let mut v = Vec::new();
        unsafe {
            if let Ok(h) = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()) {
                v.push(h);
            }
            let mut depois: Option<HWND> = None;
            while let Ok(h) = FindWindowExW(None, depois, w!("Shell_SecondaryTrayWnd"), PCWSTR::null()) {
                v.push(h);
                depois = Some(h);
            }
        }
        v
    }

    fn autohide(ligar: bool) -> bool {
        unsafe {
            let mut abd = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
            if let Some(h) = barras().first() {
                abd.hWnd = *h;
            }
            let antes = SHAppBarMessage(ABM_GETSTATE, &mut abd) as u32 & ABS_AUTOHIDE != 0;
            abd.lParam = LPARAM(if ligar { ABS_AUTOHIDE as isize } else { 0 });
            SHAppBarMessage(ABM_SETSTATE, &mut abd);
            antes
        }
    }

    fn mostrar_barras(mostrar: bool) {
        for h in barras() {
            unsafe {
                let vis = IsWindowVisible(h).as_bool();
                if mostrar && !vis {
                    let _ = ShowWindow(h, SW_SHOW);
                } else if !mostrar && vis {
                    let _ = ShowWindow(h, SW_HIDE);
                }
            }
        }
    }

    pub fn barra(esconder: bool) {
        let hk = RegKey::predef(HKEY_CURRENT_USER);
        let Ok((k, _)) = hk.create_subkey(REG) else { return };
        let escondida: u32 = k.get_value("escondida").unwrap_or(0);
        if esconder {
            if escondida == 0 {
                // guarda como estava, para devolver igual
                let antes = autohide(true);
                let _ = k.set_value("autohide_antes", &(antes as u32));
                let _ = k.set_value("escondida", &1u32);
            } else {
                autohide(true);
            }
            mostrar_barras(false);
        } else if escondida == 1 {
            mostrar_barras(true);
            let antes: u32 = k.get_value("autohide_antes").unwrap_or(0);
            autohide(antes == 1);
            let _ = k.set_value("escondida", &0u32);
        }
    }

    /* ---------- espaço reservado embaixo (como uma barra do Windows) ---------- */

    pub fn reservar(hwnd: isize, mon: [i32; 4], altura: i32, ligar: bool) {
        unsafe {
            let mut abd = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, hWnd: HWND(hwnd as *mut core::ffi::c_void), ..Default::default() };
            if !ligar {
                SHAppBarMessage(ABM_REMOVE, &mut abd);
                return;
            }
            abd.uCallbackMessage = 0x0400 + 77;
            SHAppBarMessage(ABM_NEW, &mut abd);
            abd.uEdge = ABE_BOTTOM;
            abd.rc = RECT { left: mon[0], top: mon[1] + mon[3] - altura, right: mon[0] + mon[2], bottom: mon[1] + mon[3] };
            SHAppBarMessage(ABM_QUERYPOS, &mut abd);
            abd.rc.top = abd.rc.bottom - altura;
            SHAppBarMessage(ABM_SETPOS, &mut abd);
        }
    }

    /* ---------- janelas abertas ---------- */

    unsafe extern "system" fn junta(h: HWND, l: LPARAM) -> windows::core::BOOL {
        let v = &mut *(l.0 as *mut Vec<HWND>);
        v.push(h);
        TRUE
    }

    fn texto(h: HWND) -> String {
        unsafe {
            let n = GetWindowTextLengthW(h);
            if n <= 0 {
                return String::new();
            }
            let mut b = vec![0u16; n as usize + 1];
            let k = GetWindowTextW(h, &mut b);
            String::from_utf16_lossy(&b[..k.max(0) as usize])
        }
    }

    fn classe(h: HWND) -> String {
        unsafe {
            let mut b = [0u16; 128];
            let k = GetClassNameW(h, &mut b);
            String::from_utf16_lossy(&b[..k.max(0) as usize])
        }
    }

    fn pid(h: HWND) -> u32 {
        let mut p = 0u32;
        unsafe {
            GetWindowThreadProcessId(h, Some(&mut p));
        }
        p
    }

    /// caminho do .exe e id do app da loja (quando é um app empacotado)
    fn processo(p: u32) -> (String, Option<String>) {
        unsafe {
            let Ok(hp) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, p) else { return (String::new(), None) };
            let mut b = vec![0u16; 1024];
            let mut n = b.len() as u32;
            let caminho = if QueryFullProcessImageNameW(hp, PROCESS_NAME_WIN32, PWSTR(b.as_mut_ptr()), &mut n).is_ok() { String::from_utf16_lossy(&b[..n as usize]) } else { String::new() };
            let mut a = vec![0u16; 512];
            let mut an = a.len() as u32;
            let aumid = if GetApplicationUserModelId(hp, &mut an, Some(PWSTR(a.as_mut_ptr()))).is_ok() && an > 1 { Some(String::from_utf16_lossy(&a[..an as usize - 1])) } else { None };
            let _ = CloseHandle(hp);
            (caminho, aumid)
        }
    }

    pub fn janelas() -> Vec<Janela> {
        let mut hs: Vec<HWND> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(junta), LPARAM(&mut hs as *mut _ as isize));
        }
        let eu = unsafe { GetCurrentProcessId() };
        let frente = unsafe { GetForegroundWindow() };
        let mut out = Vec::new();
        for h in hs {
            unsafe {
                if !IsWindowVisible(h).as_bool() {
                    continue;
                }
                if GetWindow(h, GW_OWNER).map(|o| !o.is_invalid()).unwrap_or(false) {
                    continue;
                }
                if GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
                    continue;
                }
                let mut oculta = 0u32;
                let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut oculta as *mut _ as *mut core::ffi::c_void, 4);
                if oculta != 0 {
                    continue;
                }
            }
            let cl = classe(h);
            if matches!(cl.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
                continue;
            }
            let titulo = texto(h);
            if titulo.is_empty() {
                continue;
            }
            let mut p = pid(h);
            if p == eu {
                continue;
            }
            let (mut exe, mut aumid) = processo(p);
            // apps da loja ficam dentro do ApplicationFrameHost: o app de verdade é a janela filha
            if exe.to_lowercase().ends_with("applicationframehost.exe") {
                let mut filhas: Vec<HWND> = Vec::new();
                unsafe {
                    let _ = EnumChildWindows(Some(h), Some(junta), LPARAM(&mut filhas as *mut _ as isize));
                }
                if let Some(f) = filhas.into_iter().find(|f| pid(*f) != p) {
                    p = pid(f);
                    let (e2, a2) = processo(p);
                    exe = e2;
                    aumid = a2;
                }
            }
            let (app, id) = match &aumid {
                Some(a) => (a.clone(), format!("shell:AppsFolder\\{a}")),
                None => (exe.to_lowercase(), exe.clone()),
            };
            let nome = nome_de(&id).unwrap_or_else(|| {
                std::path::Path::new(&exe).file_stem().and_then(|s| s.to_str()).map(|s| { let mut c = s.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() }).unwrap_or_default()
            });
            out.push(Janela {
                hwnd: h.0 as isize,
                titulo,
                app,
                id,
                nome,
                ativa: h == frente,
                minimizada: unsafe { IsIconic(h).as_bool() },
            });
        }
        out
    }

    /// nome do app como o Windows mostra (descrição do programa ou nome do app da loja)
    fn nome_de(id: &str) -> Option<String> {
        static NOMES: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
        let c = NOMES.get_or_init(|| Mutex::new(HashMap::new()));
        if let Some(n) = c.lock().ok()?.get(id) {
            return n.clone();
        }
        com();
        let n = unsafe {
            (|| -> Option<String> {
                let item: IShellItem = SHCreateItemFromParsingName(&HSTRING::from(id), None).ok()?;
                if id.starts_with("shell:AppsFolder") {
                    let p = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
                    let s = p.to_string().ok();
                    CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
                    return s;
                }
                // .exe: a descrição do arquivo (ex.: "Google Chrome")
                use windows::Win32::Foundation::PROPERTYKEY;
                use windows::Win32::UI::Shell::IShellItem2;
                use windows::Win32::UI::Shell::PropertiesSystem::{IPropertyStore, GPS_DEFAULT};
                let i2: IShellItem2 = item.cast().ok()?;
                let ps: IPropertyStore = i2.GetPropertyStore(GPS_DEFAULT).ok()?;
                // PKEY_FileDescription {0CEF7D53-FA64-11D1-A203-0000F81FEDEE}, 3
                let k = PROPERTYKEY { fmtid: windows::core::GUID::from_u128(0x0CEF7D53_FA64_11D1_A203_0000F81FEDEE), pid: 3 };
                let v = ps.GetValue(&k).ok()?;
                let s = v.to_string();
                if s.trim().is_empty() { None } else { Some(s.trim().to_string()) }
            })()
        };
        if let Ok(mut m) = c.lock() {
            m.insert(id.to_string(), n.clone());
        }
        n
    }

    /// o app da frente está em tela cheia (vídeo, jogo, apresentação)? o dock some enquanto isso
    pub fn tela_cheia() -> bool {
        use windows::Win32::Graphics::Gdi::{GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        unsafe {
            let h = GetForegroundWindow();
            if h.is_invalid() {
                return false;
            }
            let cl = classe(h);
            if matches!(cl.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd") || pid(h) == GetCurrentProcessId() {
                return false;
            }
            let mut r = RECT::default();
            if GetWindowRect(h, &mut r).is_err() {
                return false;
            }
            let m = MonitorFromWindow(h, MONITOR_DEFAULTTONEAREST);
            let mut mi = MONITORINFO { cbSize: std::mem::size_of::<MONITORINFO>() as u32, ..Default::default() };
            if !GetMonitorInfoW(m, &mut mi).as_bool() {
                return false;
            }
            let t = mi.rcMonitor;
            r.left <= t.left && r.top <= t.top && r.right >= t.right && r.bottom >= t.bottom
        }
    }

    /// foto da tela (em 1/4 do tamanho, só para virar o fundo desfocado do Launchpad)
    pub fn captura(mon: [i32; 4]) -> Option<String> {
        use windows::Win32::Graphics::Gdi::{CreateCompatibleBitmap, GetDC, ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, HALFTONE, SRCCOPY};
        let (x, y, wd, ht) = (mon[0], mon[1], mon[2], mon[3]);
        let (tw, th) = ((wd / 4).max(1), (ht / 4).max(1));
        unsafe {
            let tela = GetDC(None);
            let mdc = CreateCompatibleDC(Some(tela));
            let bmp = CreateCompatibleBitmap(tela, tw, th);
            let antes = SelectObject(mdc, HGDIOBJ(bmp.0));
            SetStretchBltMode(mdc, HALFTONE);
            let ok = StretchBlt(mdc, 0, 0, tw, th, Some(tela), x, y, wd, ht, SRCCOPY).as_bool();
            SelectObject(mdc, antes);
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bi.bmiHeader.biWidth = tw;
            bi.bmiHeader.biHeight = -th;
            bi.bmiHeader.biPlanes = 1;
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB.0;
            let mut buf = vec![0u8; (tw * th * 4) as usize];
            let n = if ok { GetDIBits(mdc, bmp, 0, th as u32, Some(buf.as_mut_ptr() as *mut core::ffi::c_void), &mut bi, DIB_RGB_COLORS) } else { 0 };
            let _ = DeleteDC(mdc);
            ReleaseDC(None, tela);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            if n == 0 {
                return None;
            }
            for px in buf.chunks_exact_mut(4) {
                px.swap(0, 2);
                px[3] = 255;
            }
            let mut png_bytes = Vec::new();
            {
                let mut enc = png::Encoder::new(&mut png_bytes, tw as u32, th as u32);
                enc.set_color(png::ColorType::Rgba);
                enc.set_depth(png::BitDepth::Eight);
                let mut wr = enc.write_header().ok()?;
                wr.write_image_data(&buf).ok()?;
            }
            use base64::Engine;
            Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_bytes)))
        }
    }

    /* ---------- ícones ---------- */

    pub fn icone(id: &str, tam: i32) -> Option<String> {
        com();
        unsafe {
            let item: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(id), None).ok()?;
            let hbm = item.GetImage(SIZE { cx: tam, cy: tam }, SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK).ok()?;
            let dc = CreateCompatibleDC(None);
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            GetDIBits(dc, hbm, 0, 0, None, &mut bi, DIB_RGB_COLORS);
            let (wd, ht) = (bi.bmiHeader.biWidth, bi.bmiHeader.biHeight.abs());
            let mut buf = Vec::new();
            if wd > 0 && ht > 0 && wd <= 512 && ht <= 512 {
                bi.bmiHeader.biBitCount = 32;
                bi.bmiHeader.biCompression = BI_RGB.0;
                bi.bmiHeader.biHeight = -ht;
                buf = vec![0u8; (wd * ht * 4) as usize];
                GetDIBits(dc, hbm, 0, ht as u32, Some(buf.as_mut_ptr() as *mut core::ffi::c_void), &mut bi, DIB_RGB_COLORS);
            }
            let _ = DeleteDC(dc);
            let _ = DeleteObject(HGDIOBJ(hbm.0));
            if buf.is_empty() {
                return None;
            }
            for px in buf.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
            let mut png_bytes = Vec::new();
            {
                let mut enc = png::Encoder::new(&mut png_bytes, wd as u32, ht as u32);
                enc.set_color(png::ColorType::Rgba);
                enc.set_depth(png::BitDepth::Eight);
                let mut wr = enc.write_header().ok()?;
                wr.write_image_data(&buf).ok()?;
            }
            use base64::Engine;
            Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_bytes)))
        }
    }

    /* ---------- ações ---------- */

    fn hwnd(h: isize) -> HWND {
        HWND(h as *mut core::ffi::c_void)
    }

    fn tecla(vk: VIRTUAL_KEY, solta: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if solta { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, time: 0, dwExtraInfo: MARCA } },
        }
    }

    pub fn focar(h: isize) {
        let h = hwnd(h);
        unsafe {
            if IsIconic(h).as_bool() {
                let _ = ShowWindow(h, SW_RESTORE);
            }
            // um Alt rápido libera o Windows a trazer a janela para a frente
            let alt = [tecla(VK_MENU, false), tecla(VK_MENU, true)];
            SendInput(&alt, std::mem::size_of::<INPUT>() as i32);
            let _ = SetForegroundWindow(h);
        }
    }

    pub fn minimizar(h: isize) {
        unsafe {
            let _ = ShowWindow(hwnd(h), SW_MINIMIZE);
        }
    }

    /* ---------- animação das janelas (o efeito "gênio" do Mac) ---------- */

    /// liga/desliga a animação de minimizar do próprio Windows (devolve como estava)
    fn anim_windows(ligar: Option<bool>) -> bool {
        use windows::Win32::UI::WindowsAndMessaging::{SystemParametersInfoW, ANIMATIONINFO, SPI_GETANIMATION, SPI_SETANIMATION, SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS};
        unsafe {
            let mut ai = ANIMATIONINFO { cbSize: std::mem::size_of::<ANIMATIONINFO>() as u32, iMinAnimate: 0 };
            let _ = SystemParametersInfoW(SPI_GETANIMATION, ai.cbSize, Some(&mut ai as *mut _ as *mut core::ffi::c_void), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
            let antes = ai.iMinAnimate != 0;
            if let Some(l) = ligar {
                ai.iMinAnimate = l as i32;
                let _ = SystemParametersInfoW(SPI_SETANIMATION, ai.cbSize, Some(&mut ai as *mut _ as *mut core::ffi::c_void), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
            }
            antes
        }
    }
    /// minimiza ou restaura sem a animação do Windows (a do JetPeeky toca no lugar dela)
    pub fn sem_anim(h: isize, minimizar: bool) {
        let antes = anim_windows(Some(false));
        unsafe {
            let _ = ShowWindow(hwnd(h), if minimizar { SW_MINIMIZE } else { SW_RESTORE });
        }
        if !minimizar {
            focar(h);
        }
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(350));
            if antes {
                anim_windows(Some(true));
            }
        });
    }

    /// foto da janela (como ela está na tela) e o retângulo visível dela, em px físicos da tela
    pub fn foto_janela(h: isize, larg_max: i32) -> Option<(String, [i32; 4])> {
        use windows::Win32::Graphics::Dwm::DWMWA_EXTENDED_FRAME_BOUNDS;
        use windows::Win32::Graphics::Gdi::{CreateCompatibleBitmap, GetDC, ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, HALFTONE, SRCCOPY};
        use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let hw = hwnd(h);
        unsafe {
            if IsIconic(hw).as_bool() {
                return None;
            }
            let mut r = RECT::default();
            GetWindowRect(hw, &mut r).ok()?;
            // a parte visível (sem a sombra invisível em volta da janela)
            let mut v = r;
            let _ = DwmGetWindowAttribute(hw, DWMWA_EXTENDED_FRAME_BOUNDS, &mut v as *mut _ as *mut core::ffi::c_void, std::mem::size_of::<RECT>() as u32);
            let (ww, wh) = (r.right - r.left, r.bottom - r.top);
            let (vw, vh) = (v.right - v.left, v.bottom - v.top);
            if ww <= 0 || wh <= 0 || vw <= 0 || vh <= 0 {
                return None;
            }
            let k = (larg_max as f64 / vw as f64).min(1.0);
            let (tw, th) = (((vw as f64) * k).round().max(1.0) as i32, ((vh as f64) * k).round().max(1.0) as i32);
            let tela = GetDC(None);
            let cheio = CreateCompatibleDC(Some(tela));
            let bmp_cheio = CreateCompatibleBitmap(tela, ww, wh);
            let a1 = SelectObject(cheio, HGDIOBJ(bmp_cheio.0));
            let ok = PrintWindow(hw, cheio, PRINT_WINDOW_FLAGS(2)).as_bool();
            let menor = CreateCompatibleDC(Some(tela));
            let bmp = CreateCompatibleBitmap(tela, tw, th);
            let a2 = SelectObject(menor, HGDIOBJ(bmp.0));
            SetStretchBltMode(menor, HALFTONE);
            let _ = StretchBlt(menor, 0, 0, tw, th, Some(cheio), v.left - r.left, v.top - r.top, vw, vh, SRCCOPY);
            SelectObject(cheio, a1);
            SelectObject(menor, a2);
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bi.bmiHeader.biWidth = tw;
            bi.bmiHeader.biHeight = -th;
            bi.bmiHeader.biPlanes = 1;
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB.0;
            let mut buf = vec![0u8; (tw * th * 4) as usize];
            let n = if ok { GetDIBits(menor, bmp, 0, th as u32, Some(buf.as_mut_ptr() as *mut core::ffi::c_void), &mut bi, DIB_RGB_COLORS) } else { 0 };
            let _ = DeleteDC(cheio);
            let _ = DeleteDC(menor);
            ReleaseDC(None, tela);
            let _ = DeleteObject(HGDIOBJ(bmp_cheio.0));
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            if n == 0 {
                return None;
            }
            for px in buf.chunks_exact_mut(4) {
                px.swap(0, 2);
                px[3] = 255;
            }
            let mut png_bytes = Vec::new();
            {
                let mut enc = png::Encoder::new(&mut png_bytes, tw as u32, th as u32);
                enc.set_color(png::ColorType::Rgba);
                enc.set_depth(png::BitDepth::Eight);
                enc.set_compression(png::Compression::Fast);
                let mut wr = enc.write_header().ok()?;
                wr.write_image_data(&buf).ok()?;
            }
            use base64::Engine;
            Some((format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_bytes)), [v.left, v.top, vw, vh]))
        }
    }

    /* ---------- tecla Windows sozinha abre o Launchpad ----------
       Um gancho do teclado vê a tecla Windows. Se ela foi apertada e solta sem outra tecla no meio,
       o JetPeeky segura o "soltar", manda uma tecla neutra (assim o Menu Iniciar não abre) e abre o Launchpad.
       Atalhos como Win+E, Win+D e Win+Shift+S continuam iguais. */
    static WIN_ATIVO: AtomicBool = AtomicBool::new(false);
    static WIN_BAIXO: AtomicBool = AtomicBool::new(false);
    static WIN_OUTRA: AtomicBool = AtomicBool::new(false);
    static GANCHO: AtomicBool = AtomicBool::new(false);
    static AO_WIN: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

    unsafe extern "system" fn gancho_teclado(code: i32, w: WPARAM, l: LPARAM) -> windows::Win32::Foundation::LRESULT {
        use windows::Win32::UI::Input::KeyboardAndMouse::VK_RWIN;
        use windows::Win32::UI::WindowsAndMessaging::{CallNextHookEx, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP};
        if code >= 0 && WIN_ATIVO.load(Ordering::SeqCst) {
            let k = &*(l.0 as *const KBDLLHOOKSTRUCT);
            if k.dwExtraInfo != MARCA {
                let msg = w.0 as u32;
                let baixo = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                let cima = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                let eh_win = k.vkCode == VK_LWIN.0 as u32 || k.vkCode == VK_RWIN.0 as u32;
                if eh_win && baixo {
                    if !WIN_BAIXO.swap(true, Ordering::SeqCst) {
                        WIN_OUTRA.store(false, Ordering::SeqCst);
                    }
                } else if eh_win && cima {
                    WIN_BAIXO.store(false, Ordering::SeqCst);
                    if !WIN_OUTRA.load(Ordering::SeqCst) {
                        // tecla neutra antes de soltar: o Windows não abre o Menu Iniciar
                        let v = [tecla(VIRTUAL_KEY(0xE8), false), tecla(VIRTUAL_KEY(0xE8), true), tecla(VIRTUAL_KEY(k.vkCode as u16), true)];
                        SendInput(&v, std::mem::size_of::<INPUT>() as i32);
                        if let Some(f) = AO_WIN.get() {
                            f();
                        }
                        return windows::Win32::Foundation::LRESULT(1);
                    }
                } else if baixo && WIN_BAIXO.load(Ordering::SeqCst) {
                    WIN_OUTRA.store(true, Ordering::SeqCst);
                }
            }
        }
        CallNextHookEx(None, code, w, l)
    }

    pub fn tecla_win(ligar: bool, ao_apertar: impl Fn() + Send + Sync + 'static) {
        let _ = AO_WIN.set(Box::new(ao_apertar));
        WIN_ATIVO.store(ligar, Ordering::SeqCst);
        if !ligar || GANCHO.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| unsafe {
            use windows::Win32::UI::WindowsAndMessaging::{DispatchMessageW, GetMessageW, SetWindowsHookExW, TranslateMessage, MSG, WH_KEYBOARD_LL};
            if SetWindowsHookExW(WH_KEYBOARD_LL, Some(gancho_teclado), None, 0).is_err() {
                GANCHO.store(false, Ordering::SeqCst);
                return;
            }
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&m);
                DispatchMessageW(&m);
            }
        });
    }

    pub fn fechar(h: isize) {
        unsafe {
            let _ = PostMessageW(Some(hwnd(h)), WM_CLOSE, WPARAM(0), LPARAM(0));
        }
    }

    pub fn abrir(id: &str) {
        com();
        unsafe {
            ShellExecuteW(None, w!("open"), &HSTRING::from(id), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
        }
    }

    /// atalhos do Windows: Iniciar, Wi-Fi e volume (Win+A), notificações (Win+N), área de trabalho (Win+D)
    pub fn atalho(qual: &str) {
        let k = match qual {
            "a" => Some(VK_A),
            "n" => Some(VK_N),
            "d" => Some(VK_D),
            _ => None,
        };
        let mut v = vec![tecla(VK_LWIN, false)];
        if let Some(k) = k {
            v.push(tecla(k, false));
            v.push(tecla(k, true));
        }
        v.push(tecla(VK_LWIN, true));
        unsafe {
            SendInput(&v, std::mem::size_of::<INPUT>() as i32);
        }
    }

    /* ---------- apps fixados na barra de tarefas (viram os fixos do dock na primeira vez) ---------- */

    pub fn fixados_windows() -> Vec<App> {
        com();
        let Ok(ad) = std::env::var("APPDATA") else { return Vec::new() };
        let pasta = std::path::Path::new(&ad).join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar");
        let Ok(rd) = std::fs::read_dir(&pasta) else { return Vec::new() };
        let mut v = Vec::new();
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().and_then(|x| x.to_str()).map(|x| x.eq_ignore_ascii_case("lnk")) != Some(true) {
                continue;
            }
            let nome = p.file_stem().and_then(|s| s.to_str()).unwrap_or("").to_string();
            let caminho = p.to_string_lossy().to_string();
            let alvo = unsafe {
                (|| -> Option<String> {
                    let link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_INPROC_SERVER).ok()?;
                    let pf: IPersistFile = link.cast().ok()?;
                    pf.Load(&HSTRING::from(caminho.as_str()), STGM_READ).ok()?;
                    let mut b = vec![0u16; 1024];
                    link.GetPath(&mut b, std::ptr::null_mut(), 0).ok()?;
                    let n = b.iter().position(|c| *c == 0).unwrap_or(b.len());
                    let s = String::from_utf16_lossy(&b[..n]);
                    if s.is_empty() { None } else { Some(s) }
                })()
            };
            let app = alvo.clone().unwrap_or_default().to_lowercase();
            // o explorer fixado aparece como "Explorador de Arquivos": o dock já tem o seu
            if app.ends_with("\\explorer.exe") {
                continue;
            }
            v.push(App { nome, id: caminho, app });
        }
        v.sort_by(|a, b| a.nome.to_lowercase().cmp(&b.nome.to_lowercase()));
        v
    }

    /// "{GUID da pasta conhecida}\\resto" → caminho completo (ex.: C:\\Program Files\\…\\app.exe)
    fn caminho_real(id: &str) -> Option<String> {
        use windows::Win32::UI::Shell::{SHGetKnownFolderPath, KF_FLAG_DEFAULT};
        let id = id.strip_prefix('{')?;
        let (g, resto) = id.split_once('}')?;
        let guid = windows::core::GUID::try_from(g).ok()?;
        unsafe {
            let p = SHGetKnownFolderPath(&guid, KF_FLAG_DEFAULT, None).ok()?;
            let base = p.to_string().ok();
            CoTaskMemFree(Some(p.0 as *const core::ffi::c_void));
            Some(format!("{}{}", base?, resto))
        }
    }

    /* ---------- todos os apps (Launchpad): a lista "Todos os aplicativos" do Iniciar ---------- */

    pub fn todos_apps() -> Vec<App> {
        com();
        let mut v = Vec::new();
        unsafe {
            let Ok(pasta) = SHCreateItemFromParsingName::<_, _, IShellItem>(w!("shell:AppsFolder"), None) else { return v };
            let Ok(en) = pasta.BindToHandler::<_, IEnumShellItems>(None, &BHID_EnumItems) else { return v };
            loop {
                let mut itens: [Option<IShellItem>; 1] = [None];
                let mut n = 0u32;
                if en.Next(&mut itens, Some(&mut n)).is_err() || n == 0 {
                    break;
                }
                let Some(it) = itens[0].take() else { break };
                let (Ok(pn), Ok(pi)) = (it.GetDisplayName(SIGDN_NORMALDISPLAY), it.GetDisplayName(SIGDN_PARENTRELATIVEPARSING)) else { continue };
                let nome = pn.to_string().unwrap_or_default();
                let id = pi.to_string().unwrap_or_default();
                CoTaskMemFree(Some(pn.0 as *const core::ffi::c_void));
                CoTaskMemFree(Some(pi.0 as *const core::ffi::c_void));
                let l = format!("{} {}", nome, id).to_lowercase();
                // fica de fora o que não é app: desinstaladores, leia-me, sites e ajudas
                if nome.is_empty() || ["uninstall", "desinstalar", "readme", "leia-me", "license", "licença", "help", "ajuda", ".url", ".chm", ".txt", ".pdf", ".htm"].iter().any(|x| l.contains(x)) {
                    continue;
                }
                // app da loja: o id já é o mesmo das janelas; programa comum: "{pasta conhecida}\\caminho\\app.exe" vira o caminho de verdade
                let app = if id.contains('!') { id.clone() } else { caminho_real(&id).unwrap_or_else(|| id.clone()).to_lowercase() };
                v.push(App { nome, id: format!("shell:AppsFolder\\{id}"), app });
            }
        }
        v.sort_by(|a, b| a.nome.to_lowercase().cmp(&b.nome.to_lowercase()));
        v.dedup_by(|a, b| a.nome == b.nome);
        v
    }
}

#[cfg(windows)]
pub use w::{abrir, atalho, captura, fechar, fixados_windows, focar, foto_janela, janelas, minimizar, reservar, sem_anim, tecla_win, tela_cheia, todos_apps};

#[cfg(windows)]
pub fn barra(esconder: bool) {
    ESCONDER.store(esconder, Ordering::SeqCst);
    w::barra(esconder);
    // enquanto o dock estiver ligado, o Windows às vezes traz a barra de volta: esconde de novo
    if esconder && !VIGIA.swap(true, Ordering::SeqCst) {
        std::thread::spawn(|| loop {
            std::thread::sleep(std::time::Duration::from_millis(400));
            if ESCONDER.load(Ordering::SeqCst) {
                w::barra(true);
            }
        });
    }
}

#[cfg(windows)]
pub fn icone(id: &str, tam: i32) -> Option<String> {
    let k = format!("{tam}|{id}");
    if let Some(v) = icones().lock().ok().and_then(|m| m.get(&k).cloned()) {
        return v;
    }
    let v = w::icone(id, tam);
    if let Ok(mut m) = icones().lock() {
        m.insert(k, v.clone());
    }
    v
}

/* fora do Windows (só para compilar em outros sistemas) */
#[cfg(not(windows))]
pub fn barra(esconder: bool) {
    ESCONDER.store(esconder, Ordering::SeqCst);
    let _ = &VIGIA;
}
#[cfg(not(windows))]
pub fn icone(_id: &str, _tam: i32) -> Option<String> {
    let _ = icones();
    None
}
#[cfg(not(windows))]
pub fn janelas() -> Vec<Janela> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn reservar(_h: isize, _m: [i32; 4], _a: i32, _l: bool) {}
#[cfg(not(windows))]
pub fn focar(_h: isize) {}
#[cfg(not(windows))]
pub fn minimizar(_h: isize) {}
#[cfg(not(windows))]
pub fn fechar(_h: isize) {}
#[cfg(not(windows))]
pub fn abrir(_id: &str) {}
#[cfg(not(windows))]
pub fn atalho(_q: &str) {}
#[cfg(not(windows))]
pub fn fixados_windows() -> Vec<App> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn sem_anim(_h: isize, _m: bool) {}
#[cfg(not(windows))]
pub fn foto_janela(_h: isize, _l: i32) -> Option<(String, [i32; 4])> {
    None
}
#[cfg(not(windows))]
pub fn tecla_win(_l: bool, _f: impl Fn() + Send + Sync + 'static) {}
#[cfg(not(windows))]
pub fn captura(_m: [i32; 4]) -> Option<String> {
    None
}
#[cfg(not(windows))]
pub fn tela_cheia() -> bool {
    false
}
#[cfg(not(windows))]
pub fn todos_apps() -> Vec<App> {
    Vec::new()
}
