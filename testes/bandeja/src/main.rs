//! Teste no Windows de verdade: um app separado põe um ícone perto do relógio e o JetPeeky tem que ver, atualizar,
//! mandar o clique e tirar quando o app fecha. Roda no "Checar no Windows".
#[allow(dead_code)]
#[path = "../../../src-tauri/src/bandeja.rs"]
mod bandeja;
#[path = "../../../src-tauri/src/hicon.rs"]
mod hicon;

use std::io::{BufRead, BufReader};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use windows::core::w;
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

static CRIADA: AtomicU32 = AtomicU32::new(0);
static V4: AtomicU32 = AtomicU32::new(0);
/// app que perde o primeiro aviso (como o que responde quando a barra do Windows está na frente)
static SURDO: AtomicU32 = AtomicU32::new(0);
static AVISOS_APP: AtomicU32 = AtomicU32::new(0);

fn dados(h: HWND, dica: &str) -> NOTIFYICONDATAW {
    let mut d = NOTIFYICONDATAW { cbSize: std::mem::size_of::<NOTIFYICONDATAW>() as u32, hWnd: h, uID: 7, uFlags: NIF_MESSAGE | NIF_ICON | NIF_TIP, uCallbackMessage: WM_APP + 1, ..Default::default() };
    d.hIcon = unsafe { LoadIconW(None, IDI_INFORMATION).unwrap() };
    for (i, c) in dica.encode_utf16().enumerate() {
        d.szTip[i] = c;
    }
    d
}
fn por(h: HWND) {
    let mut d = dados(h, "Olá do app");
    let ok = unsafe { Shell_NotifyIconW(NIM_ADD, &d) }.as_bool();
    println!("add {ok}");
    if V4.load(Ordering::SeqCst) == 1 {
        d.Anonymous.uVersion = 4;
        println!("versao {}", unsafe { Shell_NotifyIconW(NIM_SETVERSION, &d) }.as_bool());
    }
}
unsafe extern "system" fn proc_app(h: HWND, m: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    if m == WM_APP + 1 {
        println!("evento {:x} {:x}", wp.0, lp.0);
        let id = NOTIFYICONIDENTIFIER { cbSize: std::mem::size_of::<NOTIFYICONIDENTIFIER>() as u32, hWnd: h, uID: 7, ..Default::default() };
        if lp.0 as u32 & 0xffff == WM_LBUTTONUP {
            match unsafe { Shell_NotifyIconGetRect(&id) } {
                Ok(r) => println!("lugar {} {} {} {}", r.left, r.top, r.right, r.bottom),
                Err(e) => println!("lugar erro {e}"),
            }
        }
        return LRESULT(0);
    }
    if m == CRIADA.load(Ordering::SeqCst) && m != 0 {
        println!("barra criada");
        if SURDO.load(Ordering::SeqCst) == 0 || AVISOS_APP.fetch_add(1, Ordering::SeqCst) > 0 {
            por(h);
        }
    }
    if m == WM_TIMER {
        let _ = unsafe { KillTimer(Some(h), 1) };
        let d = dados(h, "Dica nova");
        println!("mudar {}", unsafe { Shell_NotifyIconW(NIM_MODIFY, &d) }.as_bool());
    }
    unsafe { DefWindowProcW(h, m, wp, lp) }
}
fn app() {
    unsafe {
        let i = GetModuleHandleW(None).unwrap();
        CRIADA.store(RegisterWindowMessageW(w!("TaskbarCreated")), Ordering::SeqCst);
        let wc = WNDCLASSEXW { cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32, lpfnWndProc: Some(proc_app), hInstance: i.into(), lpszClassName: w!("AppDeTeste"), ..Default::default() };
        RegisterClassExW(&wc);
        let h = CreateWindowExW(WINDOW_EX_STYLE(0), w!("AppDeTeste"), w!("app"), WS_OVERLAPPED, 0, 0, 10, 10, None, None, Some(i.into()), None).unwrap();
        if SURDO.load(Ordering::SeqCst) == 0 {
            por(h);
        }
        SetTimer(Some(h), 1, 6000, None);
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {
            DispatchMessageW(&m);
        }
    }
}
fn abrir(arg: &str) -> (Child, Arc<Mutex<Vec<String>>>) {
    let mut c = Command::new(std::env::current_exe().unwrap()).args(["app", arg]).stdout(Stdio::piped()).spawn().unwrap();
    let saida = c.stdout.take().unwrap();
    let l = Arc::new(Mutex::new(Vec::new()));
    let l2 = l.clone();
    std::thread::spawn(move || for x in BufReader::new(saida).lines().map_while(Result::ok) { l2.lock().unwrap().push(x) });
    (c, l)
}
fn espera(ms: u64) { std::thread::sleep(Duration::from_millis(ms)) }
static ERROS: AtomicU32 = AtomicU32::new(0);
fn ok(nome: &str, sim: bool) {
    println!("{} {nome}", if sim { "OK   " } else { "FALHA" });
    if !sim { ERROS.fetch_add(1, Ordering::SeqCst); }
}
/// reserva uma faixa no alto da tela e devolve [resposta, faixa, lugar da barra, área livre]
fn reservar() -> String {
    unsafe {
        let i = GetModuleHandleW(None).unwrap();
        let h = CreateWindowExW(WS_EX_TOOLWINDOW, w!("STATIC"), w!(""), WS_POPUP, 0, 0, 10, 10, None, None, Some(i.into()), None).unwrap();
        let mut b = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, ..Default::default() };
        let r0 = SHAppBarMessage(ABM_GETTASKBARPOS, &mut b);
        let mut a = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, hWnd: h, uCallbackMessage: WM_APP + 9, ..Default::default() };
        let r1 = SHAppBarMessage(ABM_NEW, &mut a);
        a.uEdge = ABE_TOP;
        a.rc = windows::Win32::Foundation::RECT { left: 0, top: 0, right: GetSystemMetrics(SM_CXSCREEN), bottom: 32 };
        let r2 = SHAppBarMessage(ABM_QUERYPOS, &mut a);
        a.rc.bottom = a.rc.top + 32;
        let r3 = SHAppBarMessage(ABM_SETPOS, &mut a);
        espera(700);
        let mut livre = windows::Win32::Foundation::RECT::default();
        let _ = SystemParametersInfoW(SPI_GETWORKAREA, 0, Some(&mut livre as *mut _ as *mut core::ffi::c_void), SYSTEM_PARAMETERS_INFO_UPDATE_FLAGS(0));
        let s = format!("{r0} {:?} | {r1} {r2} {r3} {:?} | livre {:?}", b.rc, a.rc, livre);
        SHAppBarMessage(ABM_REMOVE, &mut a);
        let _ = DestroyWindow(h);
        espera(700);
        s
    }
}
unsafe extern "system" fn cada(h: HWND, lp: LPARAM) -> windows::core::BOOL {
    let v = unsafe { &mut *(lp.0 as *mut Vec<(isize, String)>) };
    unsafe {
        let mut c = [0u16; 128]; let n = GetClassNameW(h, &mut c) as usize;
        let mut t = [0u16; 128]; let m = GetWindowTextW(h, &mut t) as usize;
        let mut p = 0u32; GetWindowThreadProcessId(h, Some(&mut p));
        v.push((h.0 as isize, format!("{:x} vis {} classe {} titulo {:?} pid {p}", h.0 as isize, IsWindowVisible(h).as_bool(), String::from_utf16_lossy(&c[..n]), String::from_utf16_lossy(&t[..m]))));
    }
    true.into()
}
fn janelas() -> Vec<(isize, String)> { let mut v = vec![]; let _ = unsafe { EnumWindows(Some(cada), LPARAM(&mut v as *mut _ as isize)) }; v }
fn seguranca() {
    let _ = Command::new("taskkill").args(["/f", "/im", "SecurityHealthSystray.exe"]).output();
    bandeja::ligar(true, || {});
    espera(500);
    let c = Command::new("C:\\Windows\\System32\\SecurityHealthSystray.exe").spawn();
    println!("abriu systray: {:?}", c.as_ref().map(|c| c.id()).map_err(|e| e.to_string()));
    espera(8000);
    for x in bandeja::crus() { println!("  {x}"); }
    for x in janelas() { if x.1.to_lowercase().contains("health") || c.as_ref().map(|c| x.1.ends_with(&format!("pid {}", c.id()))).unwrap_or(false) { println!("  janela {}", x.1); } }
    println!("lista: {:?}", bandeja::lista().iter().map(|i| (&i.chave, &i.dica, &i.exe)).collect::<Vec<_>>());
    let alvo = bandeja::lista().into_iter().find(|i| i.exe.to_lowercase().contains("securityhealth"));
    for b in ["esq", "duplo", "dir", "uri"] {
        let antes: Vec<isize> = janelas().into_iter().filter(|x| x.1.contains("vis true")).map(|x| x.0).collect();
        if b == "uri" { let _ = Command::new("explorer.exe").arg("windowsdefender:").spawn(); }
        else if let Some(i) = &alvo { println!("{b}: {}", bandeja::clicar(&i.chave, b, [700, 5, 20, 20], [710, 15])); } else { continue }
        espera(7000);
        println!("--- {b}: janelas novas");
        for x in janelas() { if x.1.contains("vis true") && !antes.contains(&x.0) { println!("  {}", x.1); } }
        let _ = Command::new("taskkill").args(["/f", "/im", "SecHealthUI.exe"]).output().map(|o| println!("  fechar: {}", String::from_utf8_lossy(&o.stdout).trim()));
        espera(1500);
    }
}
fn main() {
    let a: Vec<String> = std::env::args().collect();
    if a.get(1).map(|s| s == "seguranca").unwrap_or(false) { seguranca(); std::process::exit(0); }
    if a.get(1).map(|s| s == "reservar").unwrap_or(false) {
        std::thread::spawn(|| { espera(12_000); println!("travou"); std::process::exit(2) });
        println!("{}", reservar());
        return;
    }
    // reserva feita por outro programa
    let outro = || String::from_utf8_lossy(&Command::new(std::env::current_exe().unwrap()).arg("reservar").output().unwrap().stdout).trim().to_string();
    if a.get(1).map(|s| s == "app").unwrap_or(false) {
        SURDO.store((a.get(2).map(|s| s.as_str()) == Some("surdo")) as u32, Ordering::SeqCst);
        V4.store((a.get(2).map(|s| s.as_str()) == Some("4")) as u32, Ordering::SeqCst);
        return app();
    }
    // se algo travar, o teste termina e mostra onde parou
    std::thread::spawn(|| { espera(95_000); println!("FALHA travou"); std::process::exit(2) });
    println!("barra de verdade: {:?}", bandeja::barra_de_verdade());
    let antes = reservar();
    println!("espaco antes:  {antes}");
    let antes_outro = outro();
    println!("espaco antes (outro programa):  {antes_outro}");
    static AVISOS: AtomicU32 = AtomicU32::new(0);
    // app aberto ANTES do JetPeeky
    let (mut c1, l1) = abrir("0");
    espera(1500);
    bandeja::ligar(true, || { AVISOS.fetch_add(1, Ordering::SeqCst); });
    espera(2000);
    let v = bandeja::lista();
    println!("{:?}", v.iter().map(|i| (&i.chave, &i.dica, &i.exe, i.img.len())).collect::<Vec<_>>());
    println!("app 1: {:?}", l1.lock().unwrap());
    let meu = |v: &[bandeja::IconeApp], n: usize| v.iter().filter(|i| i.exe.to_lowercase().contains("teste-bandeja")).nth(n).cloned();
    let i1 = meu(&v, 0);
    ok("ve o icone do app que ja estava aberto", i1.as_ref().map(|i| i.dica == "Olá do app" && i.img.len() > 200).unwrap_or(false));
    ok("avisou que a lista mudou", AVISOS.load(Ordering::SeqCst) > 0);
    // app aberto DEPOIS, no formato novo (versao 4)
    let (mut c2, l2) = abrir("4");
    espera(1500);
    let i2 = meu(&bandeja::lista(), 1);
    ok("ve o icone de app aberto depois", i2.is_some());
    println!("app 2: {:?}", l2.lock().unwrap());
    if let Some(i) = &i1 {
        bandeja::clicar(&i.chave, "esq", [100, 5, 20, 20], [110, 15]);
        bandeja::clicar(&i.chave, "dir", [100, 5, 20, 20], [110, 15]);
        espera(700);
        let l = l1.lock().unwrap().clone();
        println!("app 1: {l:?}");
        ok("clique esquerdo chega", l.iter().any(|x| x == "evento 7 202"));
        ok("clique direito chega", l.iter().any(|x| x == "evento 7 205"));
        ok("o app sabe onde esta o icone", l.iter().any(|x| x == "lugar 100 5 120 25"));
    }
    if let Some(i) = &i2 {
        bandeja::clicar(&i.chave, "dir", [130, 5, 20, 20], [140, 15]);
        espera(700);
        let l = l2.lock().unwrap().clone();
        println!("app 2: {l:?}");
        // lugar do clique (15 << 16 | 140) e WM_CONTEXTMENU com o numero do icone
        ok("menu no formato novo", l.iter().any(|x| x == "evento f008c 7007b"));
    }
    espera(5000);
    ok("dica atualizada", meu(&bandeja::lista(), 0).map(|i| i.dica == "Dica nova").unwrap_or(false));
    // reservar espaco na tela (a barra de menus usa) tem que dar no mesmo com a escuta ligada
    let depois = reservar();
    println!("espaco depois: {depois}");
    ok("reservar espaco na tela continua igual", antes == depois);
    let depois_outro = outro();
    println!("espaco depois (outro programa): {depois_outro}");
    ok("e para os outros programas tambem", antes_outro == depois_outro);
    let _ = c1.kill();
    let _ = c1.wait();
    espera(3000);
    ok("some quando o app fecha", meu(&bandeja::lista(), 1).is_none() && meu(&bandeja::lista(), 0).is_some());
    bandeja::ligar(false, || {});
    ok("desliga e limpa", bandeja::lista().is_empty());
    bandeja::ligar(true, || {});
    espera(2000);
    ok("liga de novo e reencontra", meu(&bandeja::lista(), 0).is_some());
    // um app que perdeu o primeiro aviso tem que aparecer sozinho, sem incomodar quem já respondeu
    bandeja::ligar(false, || {});
    let (mut c3, l3) = abrir("surdo");
    espera(1500);
    let quantos = |l: &Arc<Mutex<Vec<String>>>| l.lock().unwrap().iter().filter(|x| *x == "barra criada").count();
    let antes2 = quantos(&l2);
    bandeja::ligar(true, || {});
    espera(1200);
    ok("o app que perdeu o aviso ainda nao esta", meu(&bandeja::lista(), 1).is_none());
    espera(4000);
    ok("e aparece na segunda pergunta", meu(&bandeja::lista(), 1).is_some());
    println!("app 3: {:?}", l3.lock().unwrap());
    println!("avisos ao app que ja tinha respondido: {}", quantos(&l2) - antes2);
    ok("quem ja respondeu nao e perguntado de novo", quantos(&l2) - antes2 == 1);
    let _ = c3.kill();
    let _ = c2.kill();
    let n = ERROS.load(Ordering::SeqCst);
    println!("{n} falhas");
    std::process::exit((n > 0) as i32);
}
