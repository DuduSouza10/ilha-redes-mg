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

/// o app da frente, para a barra de menus
#[derive(Serialize, Clone, Default)]
pub struct Frente {
    pub hwnd: isize,
    pub nome: String,
    pub app: String,
    pub id: String,
    /// a área de trabalho está na frente (a barra mostra o Explorador, como o Finder no Mac)
    pub area: bool,
    /// títulos dos menus do próprio app (só apps com a barra de menus clássica do Windows)
    pub menus: Vec<String>,
    pub max: bool,
}

/// um item de menu de um app
#[derive(Serialize, Clone)]
pub struct ItemMenu {
    pub t: String,
    pub atalho: String,
    pub id: u32,
    pub sep: bool,
    pub ativo: bool,
    pub marcado: bool,
    pub sub: Vec<ItemMenu>,
}

fn icones() -> &'static Mutex<HashMap<String, String>> {
    static C: OnceLock<Mutex<HashMap<String, String>>> = OnceLock::new();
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
    use windows::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYBD_EVENT_FLAGS, KEYEVENTF_KEYUP, VIRTUAL_KEY, VK_A, VK_D, VK_ESCAPE, VK_LWIN, VK_MENU, VK_N};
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

    /// lado: 0 = embaixo, 1 = esquerda, 2 = direita, 3 = em cima (barra de menus)
    pub fn reservar(hwnd: isize, mon: [i32; 4], altura: i32, ligar: bool, lado: u8) {
        use windows::Win32::UI::Shell::{ABE_LEFT, ABE_RIGHT};
        unsafe {
            let mut abd = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, hWnd: HWND(hwnd as *mut core::ffi::c_void), ..Default::default() };
            if !ligar {
                SHAppBarMessage(ABM_REMOVE, &mut abd);
                return;
            }
            abd.uCallbackMessage = 0x0400 + 77;
            SHAppBarMessage(ABM_NEW, &mut abd);
            match lado {
                1 => {
                    abd.uEdge = ABE_LEFT;
                    abd.rc = RECT { left: mon[0], top: mon[1], right: mon[0] + altura, bottom: mon[1] + mon[3] };
                    SHAppBarMessage(ABM_QUERYPOS, &mut abd);
                    abd.rc.right = abd.rc.left + altura;
                }
                3 => {
                    abd.uEdge = windows::Win32::UI::Shell::ABE_TOP;
                    abd.rc = RECT { left: mon[0], top: mon[1], right: mon[0] + mon[2], bottom: mon[1] + altura };
                    SHAppBarMessage(ABM_QUERYPOS, &mut abd);
                    abd.rc.bottom = abd.rc.top + altura;
                }
                2 => {
                    abd.uEdge = ABE_RIGHT;
                    abd.rc = RECT { left: mon[0] + mon[2] - altura, top: mon[1], right: mon[0] + mon[2], bottom: mon[1] + mon[3] };
                    SHAppBarMessage(ABM_QUERYPOS, &mut abd);
                    abd.rc.left = abd.rc.right - altura;
                }
                _ => {
                    abd.uEdge = ABE_BOTTOM;
                    abd.rc = RECT { left: mon[0], top: mon[1] + mon[3] - altura, right: mon[0] + mon[2], bottom: mon[1] + mon[3] };
                    SHAppBarMessage(ABM_QUERYPOS, &mut abd);
                    abd.rc.top = abd.rc.bottom - altura;
                }
            }
            SHAppBarMessage(ABM_SETPOS, &mut abd);
        }
    }

    /// como no Mac, nenhuma janela fica por baixo da barra de menus: uma janela solta (não maximizada) cujo alto
    /// entrou na faixa da barra desce para logo abaixo dela (antes, a aba do navegador ficava embaixo da barra
    /// e não dava para clicar). `barras`: [x, y, largura, altura da barra, altura da tela], em pixels físicos.
    /// Devolve true se alguma janela maximizada está por baixo da barra (o Windows perdeu a reserva do espaço)
    pub fn afastar_da_barra(barras: &[[i32; 5]]) -> bool {
        use windows::Win32::Graphics::Dwm::DWMWA_EXTENDED_FRAME_BOUNDS;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
        use windows::Win32::UI::WindowsAndMessaging::{GetWindowRect, IsZoomed, SetWindowPos, GWL_STYLE, SWP_NOACTIVATE, SWP_NOOWNERZORDER, SWP_NOZORDER, WS_CAPTION, WS_THICKFRAME};
        static MEXIDAS: Mutex<Vec<(isize, u64)>> = Mutex::new(Vec::new());
        // com o botão do mouse apertado a pessoa pode estar arrastando a janela: espera ela soltar
        if unsafe { GetAsyncKeyState(VK_LBUTTON.0 as i32) } as u16 & 0x8000 != 0 {
            return false;
        }
        let mut hs: Vec<HWND> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(junta), LPARAM(&mut hs as *mut _ as isize));
        }
        let eu = unsafe { GetCurrentProcessId() };
        let agora = agora_ms();
        let mut perdeu = false;
        for h in hs {
            unsafe {
                if !IsWindowVisible(h).as_bool() || IsIconic(h).as_bool() {
                    continue;
                }
                if GetWindow(h, GW_OWNER).map(|o| !o.is_invalid()).unwrap_or(false) {
                    continue;
                }
                if GetWindowLongW(h, GWL_EXSTYLE) as u32 & WS_EX_TOOLWINDOW.0 != 0 {
                    continue;
                }
                if GetWindowLongW(h, GWL_STYLE) as u32 & (WS_CAPTION.0 | WS_THICKFRAME.0) == 0 {
                    continue;
                }
                let mut oculta = 0u32;
                let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, &mut oculta as *mut _ as *mut core::ffi::c_void, 4);
                if oculta != 0 {
                    continue;
                }
            }
            if pid(h) == eu || matches!(classe(h).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
                continue;
            }
            let mut v = RECT::default();
            let mut o = RECT::default();
            unsafe {
                if DwmGetWindowAttribute(h, DWMWA_EXTENDED_FRAME_BOUNDS, &mut v as *mut _ as *mut core::ffi::c_void, std::mem::size_of::<RECT>() as u32).is_err() {
                    continue;
                }
                if GetWindowRect(h, &mut o).is_err() {
                    continue;
                }
            }
            let (lv, av) = (v.right - v.left, v.bottom - v.top);
            if lv < 120 || av < 80 {
                continue;
            }
            for b in barras {
                let (bx, by, bl, ba, th) = (b[0], b[1], b[2], b[3], b[4]);
                // a janela começa nesta tela, na faixa da barra
                if v.right <= bx || v.left >= bx + bl || v.top < by - 12 || v.top >= by + ba {
                    continue;
                }
                // tela cheia (vídeo, F11, jogo): fica como está
                if lv >= bl - 2 && av >= th - 2 {
                    continue;
                }
                if unsafe { IsZoomed(h).as_bool() } {
                    perdeu = true;
                    continue;
                }
                // um app que insiste em voltar para o alto: depois de 3 vezes em 30 s, deixa ele em paz
                let mut m = MEXIDAS.lock().unwrap_or_else(|e| e.into_inner());
                m.retain(|(_, t)| agora.saturating_sub(*t) < 30_000);
                if m.iter().filter(|(x, _)| *x == h.0 as isize).count() >= 3 {
                    continue;
                }
                m.push((h.0 as isize, agora));
                drop(m);
                let desce = by + ba - v.top;
                let mut alt = o.bottom - o.top;
                let sobra = o.bottom + desce - (by + th);
                if sobra > 0 {
                    alt = (alt - sobra).max(80);
                }
                unsafe {
                    let _ = SetWindowPos(h, None, o.left, o.top + desce, o.right - o.left, alt, SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER);
                }
                break;
            }
        }
        perdeu
    }

    /// esconde janelas do notch "órfãs": do próprio JetPeeky, com o título do notch, mas que o Tauri já não
    /// conhece (sobraram de duas criações ao mesmo tempo). Elas ficavam paradas por cima do notch certo
    pub fn esconder_orfas(conhecidas: &[isize]) {
        let mut hs: Vec<HWND> = Vec::new();
        unsafe {
            let _ = EnumWindows(Some(junta), LPARAM(&mut hs as *mut _ as isize));
        }
        let eu = unsafe { GetCurrentProcessId() };
        for h in hs {
            if conhecidas.contains(&(h.0 as isize)) || pid(h) != eu || !unsafe { IsWindowVisible(h).as_bool() } {
                continue;
            }
            if texto(h) == "JetPeeky" {
                unsafe {
                    let _ = ShowWindow(h, SW_HIDE);
                }
            }
        }
    }

    /// posição do mouse dentro da janela, em px lógicos, sem passar pela linha principal do app (que pode
    /// estar ocupada, por exemplo numa animação): o dock perguntava e esperava, e às vezes não subia
    pub fn cursor_na_janela(h: isize) -> Option<[f64; 2]> {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::HiDpi::GetDpiForWindow;
        use windows::Win32::UI::WindowsAndMessaging::{GetCursorPos, GetWindowRect};
        let h = hwnd(h);
        let mut c = POINT::default();
        let mut r = RECT::default();
        unsafe {
            GetCursorPos(&mut c).ok()?;
            GetWindowRect(h, &mut r).ok()?;
        }
        let s = (unsafe { GetDpiForWindow(h) } as f64 / 96.0).max(1.0);
        Some([(c.x - r.left) as f64 / s, (c.y - r.top) as f64 / s])
    }

    /// posição do mouse na tela, em pixels físicos
    pub fn cursor_tela() -> Option<[i32; 2]> {
        use windows::Win32::Foundation::POINT;
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut c = POINT::default();
        unsafe { GetCursorPos(&mut c).ok()? };
        Some([c.x, c.y])
    }

    /// põe a janela por cima de tudo sem esperar por ela (não trava se o app estiver ocupado)
    pub fn por_cima_ja(h: isize) {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE};
        unsafe {
            let _ = SetWindowPos(hwnd(h), Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_ASYNCWINDOWPOS);
        }
    }

    /* ---------- janelas abertas ---------- */

    /// a última janela de outro programa que esteve na frente. Clicar no dock, no Launchpad ou na ilha
    /// não conta: assim o dock sabe qual app estava na frente antes do clique (e minimiza em vez de só focar)
    static ULTIMA_FRENTE: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
    static FRENTE_MUDOU: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    fn agora_ms() -> u64 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0)
    }

    fn anotar_frente(f: HWND) {
        if f.is_invalid() || pid(f) == unsafe { GetCurrentProcessId() } {
            return;
        }
        if ULTIMA_FRENTE.swap(f.0 as isize, Ordering::SeqCst) != f.0 as isize {
            FRENTE_MUDOU.store(agora_ms(), Ordering::SeqCst);
        }
    }

    fn frente_externa() -> HWND {
        let f = unsafe { GetForegroundWindow() };
        anotar_frente(f);
        HWND(ULTIMA_FRENTE.load(Ordering::SeqCst) as *mut core::ffi::c_void)
    }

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
        let frente = frente_externa();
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

    /// ícone do app. O Windows às vezes não entrega na primeira (app se atualizando, PC acabando de ligar):
    /// tenta de novo, depois lê direto do programa e, por último, usa o ícone da própria janela aberta
    pub fn icone(id: &str, tam: i32, janela: Option<isize>) -> Option<String> {
        for t in 0..3 {
            if t > 0 {
                std::thread::sleep(std::time::Duration::from_millis(250));
            }
            if let Some(v) = imagem(id, tam, true) {
                return Some(v);
            }
        }
        icone_do_exe(id, tam).or_else(|| icone_da_janela(janela?, tam))
    }

    fn icone_do_exe(exe: &str, tam: i32) -> Option<String> {
        use windows::Win32::UI::WindowsAndMessaging::{DestroyIcon, PrivateExtractIconsW, HICON};
        if !exe.to_lowercase().ends_with(".exe") {
            return None;
        }
        let mut nome = [0u16; 260];
        let largo: Vec<u16> = exe.encode_utf16().collect();
        if largo.len() >= nome.len() {
            return None;
        }
        nome[..largo.len()].copy_from_slice(&largo);
        let mut ics = [HICON::default(); 1];
        unsafe {
            let n = PrivateExtractIconsW(&nome, 0, tam, tam, Some(&mut ics), None, 0);
            if n == 0 || n == u32::MAX || ics[0].is_invalid() {
                return None;
            }
            let v = desenhar_icone(ics[0], tam);
            let _ = DestroyIcon(ics[0]);
            v
        }
    }

    fn icone_da_janela(h: isize, tam: i32) -> Option<String> {
        use windows::Win32::UI::WindowsAndMessaging::{GetClassLongPtrW, SendMessageTimeoutW, GCLP_HICON, HICON, SMTO_ABORTIFHUNG, WM_GETICON};
        let h = hwnd(h);
        unsafe {
            let mut r = 0usize;
            // 1 = ícone grande
            let _ = SendMessageTimeoutW(h, WM_GETICON, WPARAM(1), LPARAM(0), SMTO_ABORTIFHUNG, 200, Some(&mut r));
            if r == 0 {
                r = GetClassLongPtrW(h, GCLP_HICON);
            }
            if r == 0 {
                return None;
            }
            desenhar_icone(HICON(r as *mut core::ffi::c_void), tam)
        }
    }

    /// desenha um HICON num quadro transparente e devolve em PNG
    fn desenhar_icone(ic: windows::Win32::UI::WindowsAndMessaging::HICON, tam: i32) -> Option<String> {
        use windows::Win32::Graphics::Gdi::{CreateDIBSection, GdiFlush, SelectObject};
        use windows::Win32::UI::WindowsAndMessaging::{DrawIconEx, DI_NORMAL};
        unsafe {
            let dc = CreateCompatibleDC(None);
            let mut bi = BITMAPINFO::default();
            bi.bmiHeader.biSize = std::mem::size_of::<BITMAPINFOHEADER>() as u32;
            bi.bmiHeader.biWidth = tam;
            bi.bmiHeader.biHeight = -tam;
            bi.bmiHeader.biPlanes = 1;
            bi.bmiHeader.biBitCount = 32;
            bi.bmiHeader.biCompression = BI_RGB.0;
            let mut bits: *mut core::ffi::c_void = std::ptr::null_mut();
            let Ok(bmp) = CreateDIBSection(Some(dc), &bi, DIB_RGB_COLORS, &mut bits, None, 0) else {
                let _ = DeleteDC(dc);
                return None;
            };
            let antes = SelectObject(dc, HGDIOBJ(bmp.0));
            let ok = DrawIconEx(dc, 0, 0, ic, tam, tam, 0, None, DI_NORMAL).is_ok();
            let _ = GdiFlush();
            let mut buf = Vec::new();
            if ok && !bits.is_null() {
                buf = std::slice::from_raw_parts(bits as *const u8, (tam * tam * 4) as usize).to_vec();
            }
            SelectObject(dc, antes);
            let _ = DeleteObject(HGDIOBJ(bmp.0));
            let _ = DeleteDC(dc);
            bgra_em_png(buf, tam, tam)
        }
    }

    /// pixels BGRA do Windows → PNG; imagem vazia não vale (o dock mostraria um quadro em branco)
    fn bgra_em_png(mut buf: Vec<u8>, wd: i32, ht: i32) -> Option<String> {
        if buf.is_empty() {
            return None;
        }
        // ícone antigo, sem transparência: o Windows devolve tudo com transparência zero
        if buf.chunks_exact(4).all(|p| p[3] == 0) {
            if buf.iter().all(|b| *b == 0) {
                return None;
            }
            for p in buf.chunks_exact_mut(4) {
                p[3] = if p[0] | p[1] | p[2] == 0 { 0 } else { 255 };
            }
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

    /// miniatura do arquivo (foto, vídeo, PDF…) ou o ícone dele, para a pilha de Downloads
    pub fn miniatura(caminho: &str, tam: i32) -> Option<String> {
        imagem(caminho, tam, false)
    }

    fn imagem(id: &str, tam: i32, so_icone: bool) -> Option<String> {
        com();
        unsafe {
            let item: IShellItemImageFactory = SHCreateItemFromParsingName(&HSTRING::from(id), None).ok()?;
            let fl = if so_icone { SIIGBF_ICONONLY | SIIGBF_BIGGERSIZEOK } else { SIIGBF_BIGGERSIZEOK };
            let hbm = item.GetImage(SIZE { cx: tam, cy: tam }, fl).ok()?;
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
            bgra_em_png(buf, wd, ht)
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
        suprimir(h);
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

    /// foto de uma janela: pixels RGBA já reduzidos e o retângulo visível dela (px físicos da tela)
    #[derive(Clone)]
    struct Foto {
        /// a foto já em PNG (feita na hora em que a foto é tirada, para a animação começar sem espera)
        url: String,
        px: Vec<u8>,
        w: i32,
        h: i32,
        r: [i32; 4],
        em: u64,
    }

    fn fotos() -> &'static Mutex<HashMap<isize, Foto>> {
        static F: OnceLock<Mutex<HashMap<isize, Foto>>> = OnceLock::new();
        F.get_or_init(|| Mutex::new(HashMap::new()))
    }

    /// retângulo visível da janela (sem a sombra invisível em volta) e o retângulo inteiro dela
    fn retangulos(hw: HWND) -> Option<(RECT, RECT)> {
        use windows::Win32::Graphics::Dwm::DWMWA_EXTENDED_FRAME_BOUNDS;
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        unsafe {
            let mut r = RECT::default();
            GetWindowRect(hw, &mut r).ok()?;
            let mut v = r;
            let _ = DwmGetWindowAttribute(hw, DWMWA_EXTENDED_FRAME_BOUNDS, &mut v as *mut _ as *mut core::ffi::c_void, std::mem::size_of::<RECT>() as u32);
            if r.right <= r.left || r.bottom <= r.top || v.right <= v.left || v.bottom <= v.top {
                return None;
            }
            Some((v, r))
        }
    }

    fn tirar_foto(hw: HWND, larg_max: i32) -> Option<Foto> {
        use windows::Win32::Graphics::Gdi::{CreateCompatibleBitmap, GetDC, ReleaseDC, SelectObject, SetStretchBltMode, StretchBlt, HALFTONE, SRCCOPY};
        use windows::Win32::Storage::Xps::{PrintWindow, PRINT_WINDOW_FLAGS};
        unsafe {
            if IsIconic(hw).as_bool() || !IsWindowVisible(hw).as_bool() {
                return None;
            }
            let (v, r) = retangulos(hw)?;
            let (ww, wh) = (r.right - r.left, r.bottom - r.top);
            let (vw, vh) = (v.right - v.left, v.bottom - v.top);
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
            // foto toda preta: o programa não deixa tirar foto assim (fica sem animação)
            if buf.chunks_exact(4).step_by(97).all(|p| p[0] < 3 && p[1] < 3 && p[2] < 3) {
                return None;
            }
            for px in buf.chunks_exact_mut(4) {
                px.swap(0, 2);
                px[3] = 255;
            }
            let mut f = Foto { url: String::new(), px: buf, w: tw, h: th, r: [v.left, v.top, vw, vh], em: agora_ms() };
            f.url = png(&f)?;
            // a foto em pixels não é mais necessária (só gastaria memória)
            f.px = Vec::new();
            Some(f)
        }
    }

    fn png(f: &Foto) -> Option<String> {
        if !f.url.is_empty() {
            return Some(f.url.clone());
        }
        let mut png_bytes = Vec::new();
        {
            let mut enc = png::Encoder::new(&mut png_bytes, f.w as u32, f.h as u32);
            enc.set_color(png::ColorType::Rgba);
            enc.set_depth(png::BitDepth::Eight);
            enc.set_compression(png::Compression::Fast);
            let mut wr = enc.write_header().ok()?;
            wr.write_image_data(&f.px).ok()?;
        }
        use base64::Engine;
        Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png_bytes)))
    }

    fn guardar(h: isize, f: Foto) {
        if let Ok(mut m) = fotos().lock() {
            m.insert(h, f);
            while m.len() > 12 {
                let Some(velha) = m.iter().min_by_key(|(_, f)| f.em).map(|(k, _)| *k) else { break };
                m.remove(&velha);
            }
        }
    }

    const LARGURA_FOTO: i32 = 820;

    /// foto da janela agora (ela vai ser minimizada pelo dock) e o retângulo visível dela em px físicos
    pub fn foto_janela(h: isize, _larg_max: i32) -> Option<(String, [i32; 4])> {
        let f = tirar_foto(hwnd(h), LARGURA_FOTO).or_else(|| fotos().lock().ok()?.get(&h).cloned())?;
        guardar(h, f.clone());
        // o dock toca a animação ele mesmo: o aviso de "minimizou" dessa janela não toca outra
        suprimir(h);
        Some((png(&f)?, f.r))
    }

    /// foto guardada de uma janela minimizada (para ela sair do ícone ao restaurar)
    pub fn foto_guardada(h: isize) -> Option<(String, [i32; 4])> {
        let f = fotos().lock().ok()?.get(&h).cloned()?;
        Some((png(&f)?, f.r))
    }

    fn suprimidas() -> &'static Mutex<HashMap<isize, u64>> {
        static S: OnceLock<Mutex<HashMap<isize, u64>>> = OnceLock::new();
        S.get_or_init(|| Mutex::new(HashMap::new()))
    }
    fn suprimir(h: isize) {
        if let Ok(mut s) = suprimidas().lock() {
            s.insert(h, agora_ms());
        }
    }

    /* ---------- barra de menus (como a do Mac) ---------- */

    const EXPLORER_EXE: &str = r"C:\Windows\explorer.exe";

    fn app_de(h: HWND) -> (String, String, String) {
        let mut p = pid(h);
        let (mut exe, mut aumid) = processo(p);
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
        (app, id, nome)
    }

    /// texto de um item de menu: sem o "&" das teclas de acesso, e o atalho (o que vem depois do Tab) à parte
    fn limpa_menu(s: &str) -> (String, String) {
        let (t, a) = s.split_once('\t').unwrap_or((s, ""));
        let t = t.replace("&&", "\u{1}").replace('&', "").replace('\u{1}', "&");
        (t.trim().to_string(), a.trim().to_string())
    }

    fn item_menu(m: windows::Win32::UI::WindowsAndMessaging::HMENU, i: u32) -> Option<(String, windows::Win32::UI::WindowsAndMessaging::MENUITEMINFOW)> {
        use windows::Win32::UI::WindowsAndMessaging::{GetMenuItemInfoW, MENUITEMINFOW, MIIM_FTYPE, MIIM_ID, MIIM_STATE, MIIM_STRING, MIIM_SUBMENU};
        unsafe {
            let mut mi = MENUITEMINFOW { cbSize: std::mem::size_of::<MENUITEMINFOW>() as u32, fMask: MIIM_STRING | MIIM_ID | MIIM_SUBMENU | MIIM_FTYPE | MIIM_STATE, ..Default::default() };
            GetMenuItemInfoW(m, i, true, &mut mi).ok()?;
            let mut buf = vec![0u16; mi.cch as usize + 1];
            mi.dwTypeData = PWSTR(buf.as_mut_ptr());
            mi.cch += 1;
            GetMenuItemInfoW(m, i, true, &mut mi).ok()?;
            let n = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
            Some((String::from_utf16_lossy(&buf[..n]), mi))
        }
    }

    fn ler_menu(m: windows::Win32::UI::WindowsAndMessaging::HMENU, nivel: u8) -> Vec<ItemMenu> {
        use windows::Win32::UI::WindowsAndMessaging::{GetMenuItemCount, MFS_CHECKED, MFS_DISABLED, MFT_SEPARATOR};
        let mut v = Vec::new();
        let n = unsafe { GetMenuItemCount(Some(m)) };
        for i in 0..n.clamp(0, 80) as u32 {
            let Some((texto, mi)) = item_menu(m, i) else { continue };
            if mi.fType.0 & MFT_SEPARATOR.0 != 0 {
                if v.last().map(|x: &ItemMenu| !x.sep).unwrap_or(false) {
                    v.push(ItemMenu { t: String::new(), atalho: String::new(), id: 0, sep: true, ativo: false, marcado: false, sub: vec![] });
                }
                continue;
            }
            let (t, atalho) = limpa_menu(&texto);
            if t.is_empty() {
                continue;
            }
            let sub = if !mi.hSubMenu.is_invalid() && nivel < 3 { ler_menu(mi.hSubMenu, nivel + 1) } else { vec![] };
            v.push(ItemMenu { t, atalho, id: mi.wID, sep: false, ativo: mi.fState.0 & MFS_DISABLED.0 == 0, marcado: mi.fState.0 & MFS_CHECKED.0 != 0, sub });
        }
        while v.last().map(|x| x.sep).unwrap_or(false) {
            v.pop();
        }
        v
    }

    pub fn frente() -> Option<Frente> {
        use windows::Win32::UI::WindowsAndMessaging::{GetMenu, GetMenuItemCount, IsZoomed};
        let h = frente_externa();
        if h.is_invalid() || unsafe { !windows::Win32::UI::WindowsAndMessaging::IsWindow(Some(h)).as_bool() } {
            return Some(Frente { nome: "Explorador".into(), app: EXPLORER_EXE.to_lowercase(), id: EXPLORER_EXE.into(), area: true, ..Default::default() });
        }
        let cl = classe(h);
        if matches!(cl.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
            return Some(Frente { hwnd: h.0 as isize, nome: "Explorador".into(), app: EXPLORER_EXE.to_lowercase(), id: EXPLORER_EXE.into(), area: true, ..Default::default() });
        }
        let (app, id, nome) = app_de(h);
        let mut menus = Vec::new();
        unsafe {
            let m = GetMenu(h);
            if !m.is_invalid() {
                for i in 0..GetMenuItemCount(Some(m)).clamp(0, 20) as u32 {
                    if let Some((t, _)) = item_menu(m, i) {
                        let (t, _) = limpa_menu(&t);
                        if !t.is_empty() {
                            menus.push(t);
                        }
                    }
                }
            }
        }
        Some(Frente { hwnd: h.0 as isize, nome, app, id, area: false, menus, max: unsafe { IsZoomed(h).as_bool() } })
    }

    /// itens de um dos menus do app (pela posição na barra de menus dele)
    pub fn menu_itens(h: isize, i: i32) -> Vec<ItemMenu> {
        use windows::Win32::UI::WindowsAndMessaging::{GetMenu, GetSubMenu, WM_INITMENUPOPUP, SendMessageTimeoutW, SMTO_ABORTIFHUNG};
        unsafe {
            let m = GetMenu(hwnd(h));
            if m.is_invalid() {
                return vec![];
            }
            let sub = GetSubMenu(m, i);
            if sub.is_invalid() {
                return vec![];
            }
            // o app atualiza o que está ligado/desligado no menu antes de mostrar
            let _ = SendMessageTimeoutW(hwnd(h), WM_INITMENUPOPUP, WPARAM(sub.0 as usize), LPARAM(i as isize), SMTO_ABORTIFHUNG, 150, None);
            ler_menu(sub, 0)
        }
    }

    /// escolhe um item de menu do app (como se fosse clicado no menu dele)
    pub fn menu_comando(h: isize, id: u32) {
        use windows::Win32::UI::WindowsAndMessaging::WM_COMMAND;
        focar_se_preciso(h);
        unsafe {
            let _ = PostMessageW(Some(hwnd(h)), WM_COMMAND, WPARAM(id as usize), LPARAM(0));
        }
    }

    fn focar_se_preciso(h: isize) {
        if h != 0 && unsafe { GetForegroundWindow() }.0 as isize != h {
            focar(h);
            std::thread::sleep(std::time::Duration::from_millis(60));
        }
    }

    /// manda um atalho de teclado para o app da frente (ex.: "ctrl+z", "f11", "win+left")
    pub fn teclas(h: isize, combo: &str) {
        use windows::Win32::UI::Input::KeyboardAndMouse::*;
        let mut vks = Vec::new();
        for p in combo.to_lowercase().split('+') {
            let vk = match p {
                "ctrl" => VK_CONTROL,
                "shift" => VK_SHIFT,
                "alt" => VK_MENU,
                "win" => VK_LWIN,
                "left" => VK_LEFT,
                "right" => VK_RIGHT,
                "up" => VK_UP,
                "down" => VK_DOWN,
                "esc" => VK_ESCAPE,
                "tab" => VK_TAB,
                "=" | "plus" => VK_OEM_PLUS,
                "-" | "minus" => VK_OEM_MINUS,
                "." | "period" => VK_OEM_PERIOD,
                f if f.len() > 1 && f.starts_with('f') && f[1..].parse::<u16>().is_ok() => VIRTUAL_KEY(VK_F1.0 + f[1..].parse::<u16>().unwrap_or(1) - 1),
                c if c.len() == 1 => VIRTUAL_KEY(c.to_ascii_uppercase().as_bytes()[0] as u16),
                _ => continue,
            };
            vks.push(vk);
        }
        if vks.is_empty() {
            return;
        }
        focar_se_preciso(h);
        let mut v: Vec<INPUT> = vks.iter().map(|k| tecla(*k, false)).collect();
        v.extend(vks.iter().rev().map(|k| tecla(*k, true)));
        unsafe {
            SendInput(&v, std::mem::size_of::<INPUT>() as i32);
        }
    }

    /// minimizar, zoom (maximizar ou voltar) e fechar a janela
    pub fn janela_acao(h: isize, acao: &str) {
        use windows::Win32::UI::WindowsAndMessaging::{IsZoomed, SW_MAXIMIZE};
        let hw = hwnd(h);
        unsafe {
            match acao {
                "min" => {
                    let _ = ShowWindow(hw, SW_MINIMIZE);
                }
                "zoom" => {
                    let _ = ShowWindow(hw, if IsZoomed(hw).as_bool() { SW_RESTORE } else { SW_MAXIMIZE });
                }
                "fechar" => {
                    let _ = PostMessageW(Some(hw), WM_CLOSE, WPARAM(0), LPARAM(0));
                }
                _ => {}
            }
        }
    }

    /// suspender, reiniciar, desligar, bloquear e sair da conta do Windows
    pub fn sistema(acao: &str) {
        use std::os::windows::process::CommandExt;
        let args: &[&str] = match acao {
            "bloquear" => {
                let _ = unsafe { windows::Win32::System::Shutdown::LockWorkStation() };
                return;
            }
            "suspender" => {
                let _ = unsafe { windows::Win32::System::Power::SetSuspendState(false, false, false) };
                return;
            }
            "reiniciar" => &["/r", "/t", "0"],
            "desligar" => &["/s", "/hybrid", "/t", "0"],
            "sair" => &["/l"],
            _ => return,
        };
        let _ = std::process::Command::new("shutdown").args(args).creation_flags(0x0800_0000).spawn();
    }

    /// bateria: porcentagem e se está na tomada (None em PC sem bateria)
    pub fn bateria() -> Option<(u8, bool)> {
        use windows::Win32::System::Power::{GetSystemPowerStatus, SYSTEM_POWER_STATUS};
        let mut s = SYSTEM_POWER_STATUS::default();
        unsafe { GetSystemPowerStatus(&mut s).ok()? };
        if s.BatteryFlag & 128 != 0 || s.BatteryFlag == 255 || s.BatteryLifePercent > 100 {
            return None;
        }
        Some((s.BatteryLifePercent, s.ACLineStatus == 1))
    }

    /// põe as janelas da ilha por cima de tudo de novo (o notch fica por cima da barra de menus, unido a ela)
    pub fn por_cima(hs: &[isize]) {
        use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE};
        for h in hs {
            unsafe {
                let _ = SetWindowPos(hwnd(*h), Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
            }
        }
    }

    /* ---------- animação de qualquer janela que minimiza ----------
       Enquanto o dock está ligado, a animação do próprio Windows fica desligada e o JetPeeky toca a dele
       (a janela escorre para dentro do ícone) quando qualquer janela minimiza: pelo botão dela, pelo dock ou
       pelo teclado. Para isso guarda uma foto de cada janela que fica na frente (ao chegar na frente, quando o
       mouse vai para os botões do canto dela e de tempos em tempos), porque a janela minimizada não dá foto. */
    static ANIM_LIGADA: AtomicBool = AtomicBool::new(false);
    static ANIM_THREADS: AtomicBool = AtomicBool::new(false);
    static ANIM_ANTES: Mutex<Option<bool>> = Mutex::new(None);
    static AO_MIN: OnceLock<Box<dyn Fn(isize, String, [i32; 4]) + Send + Sync>> = OnceLock::new();

    unsafe extern "system" fn ao_evento(_g: windows::Win32::UI::Accessibility::HWINEVENTHOOK, ev: u32, h: HWND, obj: i32, filho: i32, _t: u32, _m: u32) {
        if obj != 0 || filho != 0 || h.is_invalid() {
            return;
        }
        match ev {
            0x0003 => {
                anotar_frente(h);
                barrar_iniciar(h);
            }
            0x0016 if ANIM_LIGADA.load(Ordering::SeqCst) => {
                let k = h.0 as isize;
                let agora = agora_ms();
                let pulada = suprimidas().lock().ok().map(|mut s| {
                    s.retain(|_, em| agora.saturating_sub(*em) < 5000);
                    s.remove(&k).is_some()
                });
                if pulada == Some(true) {
                    return;
                }
                let Some(f) = fotos().lock().ok().and_then(|m| m.get(&k).cloned()) else { return };
                std::thread::spawn(move || {
                    if let (Some(img), Some(cb)) = (png(&f), AO_MIN.get()) {
                        cb(k, img, f.r);
                    }
                });
            }
            _ => {}
        }
    }

    /// a pessoa pediu o Menu Iniciar de propósito (menu do dock): nessa hora ele pode abrir
    static INICIAR_PERMITIDO: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    /// segunda proteção da tecla Windows: com a barra do Windows escondida, o Menu Iniciar só abre pelo teclado.
    /// Se ele abrir mesmo assim (o gancho do teclado perdeu a tecla: o Windows o tirou por um instante, ou um
    /// app de administrador estava na frente), o JetPeeky fecha o Iniciar na hora e abre o Launchpad no lugar
    fn barrar_iniciar(h: HWND) {
        if !WIN_ATIVO.load(Ordering::SeqCst) || agora_ms().saturating_sub(INICIAR_PERMITIDO.load(Ordering::SeqCst)) < 3000 {
            return;
        }
        let (exe, _) = processo(pid(h));
        let exe = exe.to_lowercase();
        if !(exe.ends_with("\\startmenuexperiencehost.exe") || exe.ends_with("\\searchhost.exe") || exe.ends_with("\\searchapp.exe")) {
            return;
        }
        let esc = [tecla(VK_ESCAPE, false), tecla(VK_ESCAPE, true)];
        unsafe {
            SendInput(&esc, std::mem::size_of::<INPUT>() as i32);
        }
        if let Some(f) = AO_WIN.get() {
            f();
        }
    }

    /// tira as fotos das janelas da frente (só o necessário: é rápido, mas não é de graça)
    fn fotografo() {
        use windows::Win32::UI::WindowsAndMessaging::GetCursorPos;
        let mut ult: (isize, RECT, u64) = (0, RECT::default(), 0);
        let mut na_zona = false;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(120));
            if !ANIM_LIGADA.load(Ordering::SeqCst) {
                continue;
            }
            let f = frente_externa();
            if f.is_invalid() || unsafe { IsIconic(f).as_bool() || !IsWindowVisible(f).as_bool() } {
                continue;
            }
            let cl = classe(f);
            if matches!(cl.as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") || tela_cheia() {
                continue;
            }
            let Some((v, _)) = retangulos(f) else { continue };
            let k = f.0 as isize;
            let agora = agora_ms();
            // esperando a janela parar de mexer (arrastando ou mudando de tamanho)
            if ult.0 != k || ult.1 != v {
                ult = (k, v, agora);
                continue;
            }
            if agora.saturating_sub(ult.2) < 300 || agora.saturating_sub(FRENTE_MUDOU.load(Ordering::SeqCst)) < 350 {
                continue;
            }
            let mut c = windows::Win32::Foundation::POINT::default();
            let _ = unsafe { GetCursorPos(&mut c) };
            // o mouse foi para os botões do canto (minimizar, maximizar, fechar)
            let zona = c.y >= v.top && c.y <= v.top + 56 && c.x >= v.right - 260 && c.x <= v.right;
            let entrou = zona && !na_zona;
            na_zona = zona;
            let guardada = fotos().lock().ok().and_then(|m| m.get(&k).map(|x| (x.r, x.em)));
            let precisa = match guardada {
                None => true,
                Some((r, em)) => r != [v.left, v.top, v.right - v.left, v.bottom - v.top] || entrou || (zona && agora.saturating_sub(em) > 1500) || agora.saturating_sub(em) > 6000,
            };
            if precisa {
                if let Some(foto) = tirar_foto(f, LARGURA_FOTO) {
                    guardar(k, foto);
                }
            }
        }
    }

    /// liga (ou desliga) a animação do JetPeeky em todas as janelas
    pub fn animacoes(ligar: bool, ao_min: impl Fn(isize, String, [i32; 4]) + Send + Sync + 'static) {
        let _ = AO_MIN.set(Box::new(ao_min));
        if let Ok(mut a) = ANIM_ANTES.lock() {
            if ligar && a.is_none() {
                *a = Some(anim_windows(Some(false)));
            } else if !ligar {
                if let Some(antes) = a.take() {
                    anim_windows(Some(antes));
                }
            }
        }
        ANIM_LIGADA.store(ligar, Ordering::SeqCst);
        if !ligar || ANIM_THREADS.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(fotografo);
        std::thread::spawn(|| unsafe {
            use windows::Win32::UI::Accessibility::SetWinEventHook;
            use windows::Win32::UI::WindowsAndMessaging::{DispatchMessageW, GetMessageW, TranslateMessage, MSG, WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS};
            let fl = WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS;
            let _ = SetWinEventHook(0x0003, 0x0003, None, Some(ao_evento), 0, 0, fl);
            let _ = SetWinEventHook(0x0016, 0x0016, None, Some(ao_evento), 0, 0, fl);
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() {
                let _ = TranslateMessage(&m);
                DispatchMessageW(&m);
            }
        });
    }

    /* ---------- tecla Windows sozinha abre o Launchpad ----------
       Um gancho do teclado segura a tecla Windows desde o momento em que ela desce: o Windows nem fica sabendo.
       Se outra tecla for apertada com ela (Win+E, Win+D, Win+Shift+S…), o JetPeeky manda a tecla Windows e
       essa outra tecla na ordem certa, e o atalho funciona igual. Se ela for solta sozinha, abre (ou fecha) o
       Launchpad, e o Menu Iniciar não abre nunca, nem com o Launchpad aberto. */
    static WIN_ATIVO: AtomicBool = AtomicBool::new(false);
    static WIN_BAIXO: AtomicBool = AtomicBool::new(false);
    /// a tecla Windows já foi mandada para o Windows (virou atalho)
    static WIN_MANDADA: AtomicBool = AtomicBool::new(false);
    static WIN_VK: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    /// hora (do teclado) em que a tecla Windows desceu ou repetiu por último: segurada, ela repete sozinha
    static WIN_ULTIMO: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
    static GANCHO: AtomicBool = AtomicBool::new(false);
    static AO_WIN: OnceLock<Box<dyn Fn() + Send + Sync>> = OnceLock::new();

    fn tecla_igual(k: &windows::Win32::UI::WindowsAndMessaging::KBDLLHOOKSTRUCT, solta: bool) -> INPUT {
        use windows::Win32::UI::Input::KeyboardAndMouse::KEYEVENTF_EXTENDEDKEY;
        let mut fl = if solta { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) };
        if k.flags.0 & 1 != 0 {
            fl |= KEYEVENTF_EXTENDEDKEY;
        }
        INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(k.vkCode as u16), wScan: k.scanCode as u16, dwFlags: fl, time: 0, dwExtraInfo: MARCA } } }
    }

    unsafe extern "system" fn gancho_teclado(code: i32, w: WPARAM, l: LPARAM) -> windows::Win32::Foundation::LRESULT {
        use windows::Win32::Foundation::LRESULT;
        use windows::Win32::UI::Input::KeyboardAndMouse::{KEYEVENTF_EXTENDEDKEY, VK_RWIN};
        use windows::Win32::UI::WindowsAndMessaging::{CallNextHookEx, KBDLLHOOKSTRUCT, WM_KEYDOWN, WM_KEYUP, WM_SYSKEYDOWN, WM_SYSKEYUP};
        if code >= 0 && WIN_ATIVO.load(Ordering::SeqCst) {
            let k = &*(l.0 as *const KBDLLHOOKSTRUCT);
            // teclas simuladas por outros programas passam direto e não contam como atalho: ao abrir o
            // Launchpad, o Windows simula um Alt para dar o foco a ele, e um segundo toque na tecla Windows
            // nessa hora virava "Windows+Alt" (o Iniciar abria e o Alt podia ficar preso)
            let simulada = k.flags.0 & 0x10 != 0 && k.dwExtraInfo != MARCA;
            if k.dwExtraInfo != MARCA && !simulada {
                let msg = w.0 as u32;
                let baixo = msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN;
                let cima = msg == WM_KEYUP || msg == WM_SYSKEYUP;
                let eh_win = k.vkCode == VK_LWIN.0 as u32 || k.vkCode == VK_RWIN.0 as u32;
                // trava de segurança: se a tecla Windows "segurada" não repete há mais de 1,2 s, ela não está
                // segurada de verdade (a soltura se perdeu: bloqueio da tela, Ctrl+Alt+Del, aviso do Windows…).
                // Sem isso, toda tecla virava um atalho com a tecla Windows e o teclado parecia parar
                if !eh_win && baixo && WIN_BAIXO.load(Ordering::SeqCst) && k.time.wrapping_sub(WIN_ULTIMO.load(Ordering::SeqCst)) > 1200 {
                    WIN_BAIXO.store(false, Ordering::SeqCst);
                    if WIN_MANDADA.swap(false, Ordering::SeqCst) {
                        let v = [INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(WIN_VK.load(Ordering::SeqCst) as u16), wScan: 0, dwFlags: KEYEVENTF_KEYUP | KEYEVENTF_EXTENDEDKEY, time: 0, dwExtraInfo: MARCA } } }];
                        SendInput(&v, std::mem::size_of::<INPUT>() as i32);
                    }
                    return CallNextHookEx(None, code, w, l);
                }
                if eh_win && baixo {
                    WIN_ULTIMO.store(k.time, Ordering::SeqCst);
                    if !WIN_BAIXO.swap(true, Ordering::SeqCst) {
                        WIN_MANDADA.store(false, Ordering::SeqCst);
                        WIN_VK.store(k.vkCode, Ordering::SeqCst);
                    }
                    // segura (o repetir da tecla também)
                    return LRESULT(1);
                }
                if eh_win && cima {
                    let estava = WIN_BAIXO.swap(false, Ordering::SeqCst);
                    if WIN_MANDADA.swap(false, Ordering::SeqCst) {
                        // virou atalho: solta a tecla Windows que foi mandada
                        let v = [INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(WIN_VK.load(Ordering::SeqCst) as u16), wScan: 0, dwFlags: KEYEVENTF_KEYUP | KEYEVENTF_EXTENDEDKEY, time: 0, dwExtraInfo: MARCA } } }];
                        SendInput(&v, std::mem::size_of::<INPUT>() as i32);
                    } else if estava {
                        if let Some(f) = AO_WIN.get() {
                            f();
                        }
                    }
                    return LRESULT(1);
                }
                if baixo && WIN_BAIXO.load(Ordering::SeqCst) && k.vkCode == 0x4C && !WIN_MANDADA.load(Ordering::SeqCst) {
                    // Win+L: bloqueia o computador (o Windows não aceita esse atalho mandado por programa)
                    WIN_MANDADA.store(false, Ordering::SeqCst);
                    WIN_BAIXO.store(false, Ordering::SeqCst);
                    let _ = windows::Win32::System::Shutdown::LockWorkStation();
                    return LRESULT(1);
                }
                if baixo && WIN_BAIXO.load(Ordering::SeqCst) {
                    // outra tecla com a Windows apertada: manda Windows + essa tecla, nessa ordem
                    let mut v = Vec::with_capacity(2);
                    // atalho de verdade (Win+S, Win+E…): o que ele abrir pode ficar aberto
                    INICIAR_PERMITIDO.store(agora_ms(), Ordering::SeqCst);
                    if !WIN_MANDADA.swap(true, Ordering::SeqCst) {
                        v.push(INPUT { r#type: INPUT_KEYBOARD, Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: VIRTUAL_KEY(WIN_VK.load(Ordering::SeqCst) as u16), wScan: 0, dwFlags: KEYEVENTF_EXTENDEDKEY, time: 0, dwExtraInfo: MARCA } } });
                    }
                    v.push(tecla_igual(k, false));
                    SendInput(&v, std::mem::size_of::<INPUT>() as i32);
                    return LRESULT(1);
                }
            }
        }
        CallNextHookEx(None, code, w, l)
    }

    pub fn tecla_win(ligar: bool, ao_apertar: impl Fn() + Send + Sync + 'static) {
        let _ = AO_WIN.set(Box::new(ao_apertar));
        WIN_ATIVO.store(ligar, Ordering::SeqCst);
        WIN_BAIXO.store(false, Ordering::SeqCst);
        WIN_MANDADA.store(false, Ordering::SeqCst);
        if !ligar || GANCHO.swap(true, Ordering::SeqCst) {
            return;
        }
        std::thread::spawn(|| unsafe {
            use windows::Win32::UI::WindowsAndMessaging::{DispatchMessageW, GetMessageW, SetTimer, SetWindowsHookExW, TranslateMessage, UnhookWindowsHookEx, MSG, WH_KEYBOARD_LL, WM_TIMER};
            // prioridade máxima: o gancho responde rápido mesmo com o PC ocupado (o Windows tira ganchos lentos)
            let _ = windows::Win32::System::Threading::SetThreadPriority(windows::Win32::System::Threading::GetCurrentThread(), windows::Win32::System::Threading::THREAD_PRIORITY_TIME_CRITICAL);
            let Ok(mut gancho) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(gancho_teclado), None, 0) else {
                GANCHO.store(false, Ordering::SeqCst);
                return;
            };
            // o Windows tira o gancho do teclado sem avisar se ele demora a responder uma vez (PC ocupado):
            // aí a tecla Windows voltava a abrir o Iniciar. A cada 15 s o gancho é posto de novo
            let _ = SetTimer(None, 0, 15_000, None);
            let mut m = MSG::default();
            while GetMessageW(&mut m, None, 0, 0).as_bool() {
                if m.message == WM_TIMER && m.hwnd.is_invalid() {
                    if let Ok(novo) = SetWindowsHookExW(WH_KEYBOARD_LL, Some(gancho_teclado), None, 0) {
                        let _ = UnhookWindowsHookEx(gancho);
                        gancho = novo;
                    }
                    continue;
                }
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
        if qual.is_empty() {
            INICIAR_PERMITIDO.store(agora_ms(), Ordering::SeqCst);
        }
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

    /// pastas do usuário: downloads, documentos, desktop, imagens, musicas, videos, home
    pub fn pasta(qual: &str) -> Option<String> {
        let g = match qual {
            "downloads" => "374DE290-123F-4565-9164-39C4925E467B",
            "documentos" => "FDD39AD0-238F-46AF-ADB4-6C85480369C7",
            "desktop" => "B4BFCC3A-DB2C-424C-B029-7FE99A87C641",
            "imagens" => "33E28130-4E1E-4676-835A-98395C3BC3BB",
            "musicas" => "4BD8D571-6D19-48D3-BE97-422220080E43",
            "videos" => "18989B1D-99B5-455B-841C-AB7C74E4DDFC",
            "home" => "5E6C858F-0E22-4760-9AFE-EA3317B67173",
            "localappdata" => "F1B32785-6FBA-4FCF-9D55-7B8E7F157091",
            _ => return None,
        };
        caminho_real(&format!("{{{g}}}"))
    }

    /// abre um caminho com um programa escolhido (ex.: a pasta Downloads no Arquivos)
    pub fn abrir_com(exe: &str, arg: &str) {
        com();
        unsafe {
            ShellExecuteW(None, w!("open"), &HSTRING::from(exe), &HSTRING::from(format!("\"{arg}\"")), PCWSTR::null(), SW_SHOWNORMAL);
        }
    }

    /// a janela da frente encosta no retângulo do dock (px físicos da tela)?
    pub fn frente_cobre(r: [i32; 4]) -> bool {
        let f = frente_externa();
        if f.is_invalid() || unsafe { IsIconic(f).as_bool() || !IsWindowVisible(f).as_bool() } {
            return false;
        }
        if matches!(classe(f).as_str(), "Progman" | "WorkerW" | "Shell_TrayWnd" | "Shell_SecondaryTrayWnd") {
            return false;
        }
        let Some((v, _)) = retangulos(f) else { return false };
        v.left < r[0] + r[2] && v.right > r[0] && v.top < r[1] + r[3] && v.bottom > r[1]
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
pub use w::{cursor_tela, cursor_na_janela, por_cima_ja, esconder_orfas, afastar_da_barra, por_cima, abrir_com, frente_cobre, miniatura, pasta, bateria, frente, janela_acao, menu_comando, menu_itens, sistema, teclas, abrir, animacoes, atalho, captura, fechar, fixados_windows, focar, foto_guardada, foto_janela, janelas, minimizar, reservar, sem_anim, tecla_win, tela_cheia, todos_apps};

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
pub fn icone(id: &str, tam: i32, janela: Option<isize>) -> Option<String> {
    let k = format!("{tam}|{id}");
    if let Some(v) = icones().lock().ok().and_then(|m| m.get(&k).cloned()) {
        return Some(v);
    }
    // só guarda quando deu certo: guardar a falha deixava o app com a letra no lugar do ícone até reiniciar
    let v = w::icone(id, tam, janela)?;
    if let Ok(mut m) = icones().lock() {
        m.insert(k, v.clone());
    }
    Some(v)
}

/* fora do Windows (só para compilar em outros sistemas) */
#[cfg(not(windows))]
pub fn barra(esconder: bool) {
    ESCONDER.store(esconder, Ordering::SeqCst);
    let _ = &VIGIA;
}
#[cfg(not(windows))]
pub fn icone(_id: &str, _tam: i32, _janela: Option<isize>) -> Option<String> {
    let _ = icones();
    None
}
#[cfg(not(windows))]
pub fn janelas() -> Vec<Janela> {
    Vec::new()
}
#[cfg(not(windows))]
pub fn cursor_tela() -> Option<[i32; 2]> {
    None
}
#[cfg(not(windows))]
pub fn cursor_na_janela(_h: isize) -> Option<[f64; 2]> {
    None
}
#[cfg(not(windows))]
pub fn por_cima_ja(_h: isize) {}
#[cfg(not(windows))]
pub fn esconder_orfas(_c: &[isize]) {}
#[cfg(not(windows))]
pub fn afastar_da_barra(_b: &[[i32; 5]]) -> bool {
    false
}
#[cfg(not(windows))]
pub fn reservar(_h: isize, _m: [i32; 4], _a: i32, _l: bool, _lado: u8) {}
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
pub fn foto_guardada(_h: isize) -> Option<(String, [i32; 4])> {
    None
}
#[cfg(not(windows))]
pub fn animacoes(_l: bool, _f: impl Fn(isize, String, [i32; 4]) + Send + Sync + 'static) {}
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
#[cfg(not(windows))]
pub fn frente() -> Option<Frente> {
    None
}
#[cfg(not(windows))]
pub fn menu_itens(_h: isize, _i: i32) -> Vec<ItemMenu> {
    vec![]
}
#[cfg(not(windows))]
pub fn menu_comando(_h: isize, _id: u32) {}
#[cfg(not(windows))]
pub fn teclas(_h: isize, _c: &str) {}
#[cfg(not(windows))]
pub fn janela_acao(_h: isize, _a: &str) {}
#[cfg(not(windows))]
pub fn sistema(_a: &str) {}
#[cfg(not(windows))]
pub fn bateria() -> Option<(u8, bool)> {
    None
}
#[cfg(not(windows))]
pub fn abrir_com(_e: &str, _a: &str) {}
#[cfg(not(windows))]
pub fn frente_cobre(_r: [i32; 4]) -> bool {
    false
}
#[cfg(not(windows))]
pub fn miniatura(_c: &str, _t: i32) -> Option<String> {
    None
}
#[cfg(not(windows))]
pub fn pasta(_q: &str) -> Option<String> {
    None
}

/// um arquivo da pilha de Downloads
#[derive(Serialize, Clone)]
pub struct Arq {
    pub nome: String,
    pub caminho: String,
    pub pasta: bool,
    pub em: u64,
}

/// os arquivos mais novos de uma pasta (pela data em que chegaram), como a pilha de Downloads do Mac
pub fn recentes(pasta: &str, n: usize) -> Vec<Arq> {
    let Ok(rd) = std::fs::read_dir(pasta) else { return vec![] };
    let mut v: Vec<Arq> = rd
        .filter_map(|e| e.ok())
        .filter_map(|e| {
            let nome = e.file_name().to_string_lossy().to_string();
            // escondidos, temporários de download e arquivos do sistema ficam de fora
            if nome.starts_with('.') || nome.starts_with('~') || nome.eq_ignore_ascii_case("desktop.ini") || nome.ends_with(".crdownload") || nome.ends_with(".part") || nome.ends_with(".tmp") {
                return None;
            }
            let md = e.metadata().ok()?;
            let t = md.created().or_else(|_| md.modified()).ok()?;
            let em = t.duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
            Some(Arq { nome, caminho: e.path().to_string_lossy().to_string(), pasta: md.is_dir(), em })
        })
        .collect();
    v.sort_by(|a, b| b.em.cmp(&a.em));
    v.truncate(n);
    v
}
#[cfg(not(windows))]
pub fn por_cima(_h: &[isize]) {}
