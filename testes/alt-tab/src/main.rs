//! Abre duas janelas iguais às do dock (a mesma biblioteca do app), uma com a proteção e outra sem, e olha no
//! Alt+Tab e no Win+Tab de verdade quais aparecem.
#[path = "../../../src-tauri/src/alt_tab.rs"]
mod alt_tab;
#[allow(dead_code)]
#[path = "../../../src-tauri/src/bandeja.rs"]
mod bandeja;
#[path = "../../../src-tauri/src/hicon.rs"]
mod hicon;
use std::time::Duration;
use tao::event_loop::{ControlFlow, EventLoop};
use tao::platform::windows::{WindowBuilderExtWindows, WindowExtWindows};
use tao::window::{Window, WindowBuilder};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::WindowsAndMessaging::*;

fn estilo(h: isize) -> u32 {
    unsafe { GetWindowLongW(HWND(h as *mut _), GWL_EXSTYLE) as u32 }
}
fn tecla(k: VIRTUAL_KEY, solta: bool) {
    unsafe { keybd_event(k.0 as u8, 0, if solta { KEYEVENTF_KEYUP } else { KEYBD_EVENT_FLAGS(0) }, 0) };
}
fn na_tela() -> String {
    let ps = "Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes; $r=[Windows.Automation.AutomationElement]::RootElement; foreach($w in $r.FindAll('Children',[Windows.Automation.Condition]::TrueCondition)){ $c=$w.Current.ClassName; if($c -match 'Xaml|MultitaskingView|TaskSwitch|ForegroundStaging|CoreWindow'){ \"[$c]\"; $w.FindAll('Descendants',[Windows.Automation.Condition]::TrueCondition) | % { $_.Current.Name } | ? { $_ } | select -Unique } }";
    let o = std::process::Command::new("powershell").args(["-NoProfile", "-Command", ps]).output().unwrap();
    String::from_utf8_lossy(&o.stdout).to_string()
}

fn main() {
    let ev = EventLoop::new();
    let nova = |t: &str, x: f64, visivel: bool| -> Window {
        WindowBuilder::new().with_title(t).with_decorations(false).with_transparent(true).with_always_on_top(true).with_skip_taskbar(true).with_focused(false).with_focusable(false).with_visible(visivel)
            .with_position(tao::dpi::LogicalPosition::new(x, 50.0)).with_inner_size(tao::dpi::LogicalSize::new(260.0, 160.0)).build(&ev).unwrap()
    };
    let comum = nova("TESTE COMUM", 20.0, false);
    comum.set_visible(true);
    unsafe extern "system" fn uma(_h: HWND, n: windows::core::PCWSTR, v: windows::Win32::Foundation::HANDLE) -> windows::core::BOOL {
        if n.0 as usize > 0xffff { println!("  etiqueta {} = {:?}", unsafe { n.to_string() }.unwrap_or_default(), v); }
        true.into()
    }
    // como o dock: criada depois que a nossa barra entra no lugar da do Windows. A primeira sem a etiqueta (o defeito)
    let tray = |t: &str| unsafe { let h = FindWindowW(windows::core::w!("Shell_TrayWnd"), None).unwrap(); println!("{t} {h:?}"); EnumPropsW(h, Some(uma)); h };
    tray("barra do Windows");
    bandeja::ligar(true, || {});
    std::thread::sleep(Duration::from_millis(300));
    let nossa = tray("a nossa");
    let e = unsafe { RemovePropW(nossa, windows::core::w!("TaskbandHWND")) };
    let sem = nova("TESTE SEM", 20.0, false);
    sem.set_visible(true);
    if let Ok(e) = e { let _ = unsafe { SetPropW(nossa, windows::core::w!("TaskbandHWND"), Some(e)) }; }
    let com = nova("TESTE ETIQUETA", 20.0, false);
    com.set_visible(true);
    let app = WindowBuilder::new().with_title("TESTE APP").with_position(tao::dpi::LogicalPosition::new(20.0, 260.0)).build(&ev).unwrap();
    let dock = nova("TESTE DOCK", 320.0, false);
    alt_tab::esconder(dock.hwnd() as isize);
    dock.set_visible(true);
    let notch = nova("TESTE NOTCH", 620.0, true); // já à mostra quando é marcada
    alt_tab::esconder(notch.hwnd() as isize);
    let (d, n) = (dock.hwnd() as isize, notch.hwnd() as isize);
    std::thread::spawn(move || {
        let mut falhas = 0;
        let mut ok = |nome: &str, c: bool| {
            if !c { falhas += 1; }
            println!("{} {nome}", if c { "OK   " } else { "FALHA" });
        };
        std::thread::sleep(Duration::from_secs(2));
        // o mouse entrando e saindo do dock
        for i in 0..6 {
            for j in [&dock, &notch, &comum] { let _ = j.set_ignore_cursor_events(i % 2 == 0); }
            std::thread::sleep(Duration::from_millis(120));
            for h in [d, n] {
                if estilo(h) & WS_EX_TOOLWINDOW.0 == 0 || estilo(h) & WS_EX_APPWINDOW.0 != 0 { ok("marca mantida na troca de estilo", false); }
            }
        }
        let t = estilo(d) & WS_EX_TRANSPARENT.0;
        let _ = dock.set_ignore_cursor_events(true);
        std::thread::sleep(Duration::from_millis(150));
        ok("o clique que atravessa continua ligando e desligando", t == 0 && estilo(d) & WS_EX_TRANSPARENT.0 != 0);
        ok("continua por cima de tudo", estilo(d) & WS_EX_TOPMOST.0 != 0 && estilo(n) & WS_EX_TOPMOST.0 != 0);
        ok("continuam a mostra", unsafe { IsWindowVisible(HWND(d as *mut _)).as_bool() && IsWindowVisible(HWND(n as *mut _)).as_bool() });
        ok("sem a protecao a janela fica marcada para aparecer", estilo(comum.hwnd() as isize) & WS_EX_TOOLWINDOW.0 == 0);
        let mut viu = false;
        for (nome, k) in [("Win+Tab", VK_LWIN), ("Alt+Tab", VK_MENU)] {
            tecla(k, false); tecla(VK_TAB, false); tecla(VK_TAB, true);
            if k == VK_LWIN { tecla(k, true); }
            std::thread::sleep(Duration::from_secs(4));
            let v = na_tela();
            println!("--- {nome}:\n{v}---");
            if v.contains("TESTE APP") {
                viu = true;
                ok(&format!("{nome}: a janela sem protecao aparece (o defeito)"), v.contains("TESTE SEM"));
                ok(&format!("{nome}: com a etiqueta o pedido chega"), !v.contains("TESTE ETIQUETA") && !v.contains("TESTE COMUM"));
                ok(&format!("{nome}: dock e notch nao aparecem"), !v.contains("TESTE DOCK") && !v.contains("TESTE NOTCH"));
            }
            tecla(VK_ESCAPE, false); tecla(VK_ESCAPE, true); tecla(k, true);
            std::thread::sleep(Duration::from_secs(1));
        }
        println!("abriu a lista do Windows: {viu}");
        println!("{falhas} falhas");
        let _ = (&app, &sem, &com);
        std::process::exit(if falhas > 0 { 1 } else { 0 });
    });
    ev.run(|_, _, f| *f = ControlFlow::Wait);
}
