//! Tira do Alt+Tab e do Win+Tab as janelas que são só enfeite (notch, dock, barra de menus, animação, Launchpad).
//! `skip_taskbar` só tira da barra de tarefas: no Alt+Tab o Windows olha o estilo da janela (WS_EX_TOOLWINDOW).
//! E a biblioteca de janelas reescreve o estilo inteiro a cada mudança (o clique que atravessa liga e desliga
//! conforme o mouse entra e sai do dock), então a marca é recolocada em toda troca de estilo.
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowLongW, IsWindowVisible, SetWindowLongW, ShowWindow, GWL_EXSTYLE, STYLESTRUCT, SW_HIDE, SW_SHOWNA, WM_NCDESTROY, WM_STYLECHANGING, WS_EX_APPWINDOW,
    WS_EX_TOOLWINDOW,
};

const ID: usize = 0x4a50; // "JP"

fn marcado(estilo: u32) -> u32 {
    (estilo | WS_EX_TOOLWINDOW.0) & !WS_EX_APPWINDOW.0
}

unsafe extern "system" fn guarda(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM, _id: usize, _d: usize) -> LRESULT {
    let r = unsafe { DefSubclassProc(h, msg, wp, lp) };
    if msg == WM_STYLECHANGING && wp.0 as i32 == GWL_EXSTYLE.0 && lp.0 != 0 {
        let s = unsafe { &mut *(lp.0 as *mut STYLESTRUCT) };
        s.styleNew = marcado(s.styleNew);
    }
    if msg == WM_NCDESTROY {
        let _ = unsafe { RemoveWindowSubclass(h, Some(guarda), ID) };
    }
    r
}

/// chamar na linha da própria janela (a principal do app)
pub fn esconder(h: isize) {
    if h == 0 {
        return;
    }
    let h = HWND(h as *mut core::ffi::c_void);
    unsafe {
        if !SetWindowSubclass(h, Some(guarda), ID, 0).as_bool() {
            return;
        }
        // já à mostra: o Windows só refaz a lista dele quando a janela some e volta
        let visivel = IsWindowVisible(h).as_bool();
        if visivel {
            let _ = ShowWindow(h, SW_HIDE);
        }
        SetWindowLongW(h, GWL_EXSTYLE, marcado(GetWindowLongW(h, GWL_EXSTYLE) as u32) as i32);
        if visivel {
            let _ = ShowWindow(h, SW_SHOWNA);
        }
    }
}
