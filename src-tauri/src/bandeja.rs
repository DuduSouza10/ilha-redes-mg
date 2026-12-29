//! Ícones que os apps põem perto do relógio (os "recolhidos" na setinha da barra de tarefas), para a barra de
//! menus mostrar, como no Mac.
//!
//! O Windows 11 não deixa ler essa lista de fora. Os apps mandam o ícone para a janela "Shell_TrayWnd" (a barra
//! de tarefas) numa mensagem; aqui o JetPeeky cria uma janela com esse mesmo nome, por cima da de verdade, anota
//! o ícone e repassa a mensagem inteira para a barra de verdade. Assim a barra do Windows continua sabendo de
//! tudo: se o JetPeeky fechar ou a opção for desligada, nada se perde.
//! O clique vai direto para o app dono do ícone, do mesmo jeito que o Windows manda.
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use windows::core::{w, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HINSTANCE, HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::System::Threading::{GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION};
use windows::Win32::UI::WindowsAndMessaging::*;

#[derive(Clone, serde::Serialize, Debug, PartialEq)]
pub struct IconeApp {
    pub chave: String,
    pub img: String,
    /// texto que o app mostra ao passar o mouse
    pub dica: String,
    /// caminho do programa dono
    pub exe: String,
}

#[derive(Clone, Default)]
struct Ic {
    janela: isize,
    uid: u32,
    guid: u128,
    aviso: u32,
    versao: u32,
    escondido: bool,
    img: String,
    dica: String,
    exe: String,
    pid: u32,
    ordem: u32,
    /// onde o ícone está na tela (px físicos), para o app abrir a janelinha dele perto
    lugar: Option<[i32; 4]>,
}

fn icones() -> &'static Mutex<HashMap<String, Ic>> {
    static I: OnceLock<Mutex<HashMap<String, Ic>>> = OnceLock::new();
    I.get_or_init(|| Mutex::new(HashMap::new()))
}
type Aviso = Box<dyn Fn() + Send + Sync>;
static AVISO: OnceLock<Aviso> = OnceLock::new();
static JANELA: AtomicIsize = AtomicIsize::new(0);
static MUDOU: AtomicBool = AtomicBool::new(false);
static ORDEM: AtomicU32 = AtomicU32::new(0);
static VOLTAS: AtomicU32 = AtomicU32::new(0);
/// em que volta perguntar de novo aos apps que ainda não mandaram ícone (0 = nada marcado) e a última pergunta
static PERGUNTAR: AtomicU32 = AtomicU32::new(0);
static ULTIMA: AtomicU32 = AtomicU32::new(0);
/// fecha a janela (mensagem só nossa)
const FECHAR: u32 = WM_APP + 0x4A50;

/* ---------- a barra de tarefas de verdade ---------- */

fn pid_de(h: HWND) -> u32 {
    let mut p = 0u32;
    unsafe { GetWindowThreadProcessId(h, Some(&mut p)) };
    p
}

/// a barra de tarefas do Windows, pulando a janela do JetPeeky com o mesmo nome
pub fn barra_de_verdade() -> Option<isize> {
    let eu = unsafe { GetCurrentProcessId() };
    let mut depois: Option<HWND> = None;
    while let Ok(h) = unsafe { FindWindowExW(None, depois, w!("Shell_TrayWnd"), PCWSTR::null()) } {
        if h.is_invalid() {
            return None;
        }
        if pid_de(h) != eu {
            return Some(h.0 as isize);
        }
        depois = Some(h);
    }
    None
}

fn exe_de(pid: u32) -> String {
    unsafe {
        let Ok(p) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
        let mut b = vec![0u16; 1024];
        let mut n = b.len() as u32;
        let ok = QueryFullProcessImageNameW(p, PROCESS_NAME_WIN32, PWSTR(b.as_mut_ptr()), &mut n).is_ok();
        let _ = CloseHandle(p);
        if ok { String::from_utf16_lossy(&b[..n as usize]) } else { String::new() }
    }
}

/* ---------- mensagens dos apps ---------- */

/// COPYDATASTRUCT
#[repr(C)]
struct Copia {
    tipo: usize,
    tam: u32,
    dados: *const u8,
}

fn u32_em(b: &[u8], i: usize) -> u32 {
    b.get(i..i + 4).map(|x| u32::from_le_bytes([x[0], x[1], x[2], x[3]])).unwrap_or(0)
}
fn texto_em(b: &[u8], i: usize, n: usize) -> String {
    let v: Vec<u16> = b.get(i..(i + n * 2).min(b.len())).unwrap_or(&[]).chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).take_while(|c| *c != 0).collect();
    String::from_utf16_lossy(&v).trim().to_string()
}
fn guid_em(b: &[u8], i: usize) -> u128 {
    b.get(i..i + 16).map(|x| u128::from_le_bytes(x.try_into().unwrap())).unwrap_or(0)
}
fn chave(janela: isize, uid: u32, guid: u128) -> String {
    if guid != 0 { format!("g{guid:032x}") } else { format!("{janela:x}-{uid}") }
}

// o que o app pede
const NOVO: u32 = 0;
const MUDAR: u32 = 1;
const TIRAR: u32 = 2;
const VERSAO: u32 = 4;
// quais partes vieram preenchidas
const TEM_AVISO: u32 = 0x1;
const TEM_ICONE: u32 = 0x2;
const TEM_DICA: u32 = 0x4;
const TEM_ESTADO: u32 = 0x8;
const TEM_GUID: u32 = 0x20;

/// guarda o que o app mandou (os dados chegam sempre no formato de 32 bits). `ok`: a barra de verdade aceitou
fn anotar(b: &[u8], ok: bool) -> bool {
    if u32_em(b, 0) != 0x3475_3423 {
        return false;
    }
    let pedido = u32_em(b, 4);
    let janela = u32_em(b, 12) as i32 as isize;
    let uid = u32_em(b, 16);
    let partes = u32_em(b, 20);
    let guid = if partes & TEM_GUID != 0 { guid_em(b, 944) } else { 0 };
    let k = chave(janela, uid, guid);
    let Ok(mut m) = icones().lock() else { return false };
    match pedido {
        TIRAR => {
            if m.remove(&k).is_some() {
                MUDOU.store(true, Ordering::SeqCst);
                return true;
            }
            false
        }
        VERSAO => match m.get_mut(&k) {
            Some(i) => {
                i.versao = u32_em(b, 808);
                true
            }
            None => false,
        },
        NOVO | MUDAR => {
            // um "mudar" de ícone que ninguém conhece: o app espera um não, para mandar ele inteiro de novo
            if pedido == MUDAR && !m.contains_key(&k) && !ok {
                return false;
            }
            let i = m.entry(k).or_insert_with(|| Ic { ordem: ORDEM.fetch_add(1, Ordering::SeqCst), ..Default::default() });
            let p = pid_de(HWND(janela as *mut core::ffi::c_void));
            if i.pid != p {
                i.pid = p;
                i.exe = exe_de(p);
            }
            i.janela = janela;
            i.uid = uid;
            i.guid = guid;
            if partes & TEM_AVISO != 0 {
                i.aviso = u32_em(b, 24);
            }
            if partes & TEM_ICONE != 0 {
                let ic = HICON(u32_em(b, 28) as i32 as isize as *mut core::ffi::c_void);
                i.img = if ic.is_invalid() { String::new() } else { crate::hicon::desenhar_icone(ic, crate::hicon::tamanho(ic).unwrap_or(32).clamp(16, 64)).unwrap_or_default() };
            }
            if partes & TEM_DICA != 0 {
                i.dica = texto_em(b, 32, 128);
            }
            if partes & TEM_ESTADO != 0 && u32_em(b, 292) & 1 != 0 {
                i.escondido = u32_em(b, 288) & 1 != 0;
            }
            MUDOU.store(true, Ordering::SeqCst);
            true
        }
        _ => false,
    }
}

/// o app pergunta onde está o ícone dele (para abrir a janelinha perto): 1 = canto de cima, 2 = tamanho
fn lugar_do_icone(b: &[u8]) -> Option<isize> {
    let k = chave(u32_em(b, 16) as i32 as isize, u32_em(b, 20), guid_em(b, 24));
    let [x, y, w, h] = icones().lock().ok()?.get(&k)?.lugar?;
    let par = |a: i32, b: i32| ((b as u32 & 0xffff) << 16 | (a as u32 & 0xffff)) as i32 as isize;
    match u32_em(b, 4) {
        1 => Some(par(x, y)),
        2 => Some(par(w, h)),
        _ => None,
    }
}

/// Programa reservando espaço na tela, ou perguntando onde está a barra de tarefas. A resposta volta numa memória
/// combinada entre quem pediu e o dono da barra (nós), então não dá para só repassar a mensagem: o pedido é feito
/// de novo daqui, com a barra de verdade na frente da nossa por um instante, e a resposta é copiada de volta.
/// Formato: 0 tamanho, 4 janela, 8 aviso, 12 lado, 16 retângulo, 32 extra (64 bits), 40 pedido, 48 memória, 56 processo
fn espaco_na_tela(eu: HWND, b: &[u8]) -> Option<isize> {
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::UI::Shell::{SHAppBarMessage, SHLockShared, SHUnlockShared, APPBARDATA};
    if b.len() < 60 {
        return None;
    }
    let real = HWND(barra_de_verdade()? as *mut core::ffi::c_void);
    let i32_em = |i: usize| u32_em(b, i) as i32;
    let i64_em = |i: usize| (u32_em(b, i) as u64 | (u32_em(b, i + 4) as u64) << 32) as i64;
    let mut d = APPBARDATA { cbSize: std::mem::size_of::<APPBARDATA>() as u32, hWnd: HWND(i32_em(4) as isize as *mut core::ffi::c_void), uCallbackMessage: u32_em(b, 8), uEdge: u32_em(b, 12), lParam: LPARAM(i64_em(32) as isize), ..Default::default() };
    d.rc = windows::Win32::Foundation::RECT { left: i32_em(16), top: i32_em(20), right: i32_em(24), bottom: i32_em(28) };
    unsafe {
        let fl = SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE;
        let _ = SetWindowPos(eu, Some(real), 0, 0, 0, 0, fl);
        let na_vez = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()).map(|x| x != eu).unwrap_or(false);
        // se a nossa ainda fosse a primeira, o pedido voltaria para cá sem fim
        let r = if na_vez { SHAppBarMessage(u32_em(b, 40), &mut d) } else { 0 };
        let _ = SetWindowPos(eu, Some(HWND_TOPMOST), 0, 0, 0, 0, fl);
        marcar_pergunta(VOLTAS.load(Ordering::SeqCst));
        let mem = i64_em(48);
        if na_vez && mem != 0 {
            let q = SHLockShared(HANDLE(mem as isize as *mut core::ffi::c_void), u32_em(b, 56)) as *mut i32;
            if !q.is_null() {
                q.add(3).write_unaligned(d.uEdge as i32);
                for (i, v) in [d.rc.left, d.rc.top, d.rc.right, d.rc.bottom].into_iter().enumerate() {
                    q.add(4 + i).write_unaligned(v);
                }
                (q.add(8) as *mut i64).write_unaligned(d.lParam.0 as i64);
                let _ = SHUnlockShared(q as *const core::ffi::c_void);
            }
        }
        Some(r as isize)
    }
}

/// repassa a mensagem para a barra de tarefas de verdade e devolve a resposta dela
fn repassar(msg: u32, wp: WPARAM, lp: LPARAM) -> Option<isize> {
    let h = HWND(barra_de_verdade()? as *mut core::ffi::c_void);
    let mut r = 0usize;
    let ok = unsafe { SendMessageTimeoutW(h, msg, wp, lp, SMTO_ABORTIFHUNG, 3000, Some(&mut r)) };
    (ok.0 != 0).then_some(r as isize)
}

unsafe extern "system" fn janela_proc(h: HWND, msg: u32, wp: WPARAM, lp: LPARAM) -> LRESULT {
    match msg {
        WM_COPYDATA => {
            let c = lp.0 as *const Copia;
            if c.is_null() {
                return LRESULT(0);
            }
            let (tipo, dados) = unsafe { ((*c).tipo, if (*c).dados.is_null() { &[][..] } else { std::slice::from_raw_parts((*c).dados, (*c).tam as usize) }) };
            if tipo == 3 {
                if let Some(r) = lugar_do_icone(dados) {
                    return LRESULT(r);
                }
            }
            // espaço reservado na tela (barras como a de menus do JetPeeky)
            if tipo == 0 {
                return LRESULT(espaco_na_tela(h, dados).unwrap_or(0));
            }
            // 1 = ícones, 3 = lugar do ícone: tudo segue para a barra de verdade
            let r = repassar(msg, wp, lp);
            if tipo == 1 {
                let nosso = anotar(dados, r.unwrap_or(0) != 0);
                return LRESULT(if nosso { 1 } else { r.unwrap_or(0) });
            }
            LRESULT(r.unwrap_or(0))
        }
        WM_TIMER => {
            ao_tempo(h);
            LRESULT(0)
        }
        FECHAR => {
            let _ = unsafe { DestroyWindow(h) };
            LRESULT(0)
        }
        WM_DESTROY => {
            JANELA.store(0, Ordering::SeqCst);
            unsafe { PostQuitMessage(0) };
            LRESULT(0)
        }
        // o resto que programas pedem à barra de tarefas (mostrar a área de trabalho, minimizar tudo…)
        WM_COMMAND | WM_SYSCOMMAND | WM_HOTKEY => LRESULT(repassar(msg, wp, lp).unwrap_or(0)),
        m if m >= WM_USER && m < 0xC000 => LRESULT(repassar(msg, wp, lp).unwrap_or(0)),
        _ => unsafe { DefWindowProcW(h, msg, wp, lp) },
    }
}

/// a cada 250 ms: avisa se algo mudou, mantém a janela na frente da barra de verdade e tira ícone de app que fechou
fn ao_tempo(h: HWND) {
    let v = VOLTAS.fetch_add(1, Ordering::SeqCst);
    // no primeiro meio minuto (todos os apps respondendo juntos) confere a cada volta
    if (v < 120 || v % 2 == 0) && na_frente(h) {
        // a barra do Windows passou na frente: um app que falou nesse instante não chegou aqui
        marcar_pergunta(v);
    }
    // o Explorer pode ter reiniciado: a etiqueta muda
    if v % 8 == 0 {
        copiar_etiqueta(h);
    }
    let marcada = PERGUNTAR.load(Ordering::SeqCst);
    if v == 10 || v == 40 || v == 120 || (marcada != 0 && v >= marcada) {
        PERGUNTAR.store(0, Ordering::SeqCst);
        ULTIMA.store(v, Ordering::SeqCst);
        perguntar_de_novo();
    }
    if v % 8 == 0 {
        if let Ok(mut m) = icones().lock() {
            let antes = m.len();
            m.retain(|_, i| unsafe { IsWindow(Some(HWND(i.janela as *mut core::ffi::c_void))).as_bool() });
            if m.len() != antes {
                MUDOU.store(true, Ordering::SeqCst);
            }
        }
    }
    if MUDOU.swap(false, Ordering::SeqCst) {
        if let Some(f) = AVISO.get() {
            f();
        }
    }
}

/// os apps acham a barra pelo nome e pegam a primeira: a nossa tem que vir antes da de verdade.
/// Devolve se ela tinha ficado para trás
fn na_frente(h: HWND) -> bool {
    unsafe {
        let atras = FindWindowW(w!("Shell_TrayWnd"), PCWSTR::null()).map(|x| x != h).unwrap_or(true);
        if atras {
            let _ = SetWindowPos(h, Some(HWND_TOPMOST), 0, 0, 0, 0, SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE);
        }
        atras
    }
}

/// a lista de janelas da barra de tarefas é achada por uma etiqueta presa na Shell_TrayWnd. Sem ela na nossa, os pedidos
/// dos programas (sair da barra e do Alt+Tab, barra de progresso, número no ícone) se perdiam
fn copiar_etiqueta(h: HWND) {
    let nome = w!("TaskbandHWND");
    unsafe {
        let Some(b) = barra_de_verdade() else { return };
        let v = GetPropW(HWND(b as *mut core::ffi::c_void), nome);
        if !v.is_invalid() && GetPropW(h, nome) != v {
            let _ = SetPropW(h, nome, Some(v));
        }
    }
}

/// marca uma nova pergunta para daqui a 2 s, no máximo uma por minuto
fn marcar_pergunta(v: u32) {
    if PERGUNTAR.load(Ordering::SeqCst) == 0 {
        PERGUNTAR.store((v + 8).max(ULTIMA.load(Ordering::SeqCst) + 240), Ordering::SeqCst);
    }
}

fn barra_criada() -> u32 {
    unsafe { RegisterWindowMessageW(w!("TaskbarCreated")) }
}

/// "a barra de tarefas foi criada", só para os apps que ainda não têm ícone aqui: quem respondeu no instante em
/// que a barra do Windows estava na frente da nossa ganha outra chance, e os outros não são incomodados
fn perguntar_de_novo() {
    struct Quem {
        ja: std::collections::HashSet<u32>,
        msg: u32,
    }
    unsafe extern "system" fn cada(h: HWND, lp: LPARAM) -> windows::core::BOOL {
        let q = unsafe { &*(lp.0 as *const Quem) };
        if !q.ja.contains(&pid_de(h)) {
            let _ = unsafe { SendNotifyMessageW(h, q.msg, WPARAM(0), LPARAM(0)) };
        }
        true.into()
    }
    let mut ja: std::collections::HashSet<u32> = match icones().lock() {
        Ok(m) => m.values().filter(|i| !i.img.is_empty()).map(|i| i.pid).collect(),
        Err(_) => return,
    };
    ja.insert(unsafe { GetCurrentProcessId() });
    // o próprio Windows não entra: os ícones dele a barra de menus já tem
    if let Some(b) = barra_de_verdade() {
        ja.insert(pid_de(HWND(b as *mut core::ffi::c_void)));
    }
    let q = Quem { ja, msg: barra_criada() };
    let _ = unsafe { EnumWindows(Some(cada), LPARAM(&q as *const Quem as isize)) };
}

/// liga (ou desliga) a escuta dos ícones; `f` roda quando a lista muda
pub fn ligar(sim: bool, f: impl Fn() + Send + Sync + 'static) {
    let _ = AVISO.set(Box::new(f));
    static VEZ: Mutex<()> = Mutex::new(());
    let _v = VEZ.lock().unwrap_or_else(|e| e.into_inner());
    let h = JANELA.load(Ordering::SeqCst);
    if !sim {
        if h != 0 {
            let _ = unsafe { PostMessageW(Some(HWND(h as *mut core::ffi::c_void)), FECHAR, WPARAM(0), LPARAM(0)) };
            for _ in 0..40 {
                if JANELA.load(Ordering::SeqCst) == 0 {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(25));
            }
            if let Ok(mut m) = icones().lock() {
                m.clear();
            }
        }
        return;
    }
    if h != 0 {
        return;
    }
    let (pronto, espera) = std::sync::mpsc::channel::<bool>();
    std::thread::spawn(move || unsafe {
        let inst: HINSTANCE = GetModuleHandleW(None).map(|m| m.into()).unwrap_or_default();
        static CLASSE: OnceLock<u16> = OnceLock::new();
        CLASSE.get_or_init(|| {
            let wc = WNDCLASSEXW { cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32, lpfnWndProc: Some(janela_proc), hInstance: inst, lpszClassName: w!("Shell_TrayWnd"), ..Default::default() };
            RegisterClassExW(&wc)
        });
        let Ok(h) = CreateWindowExW(WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE, w!("Shell_TrayWnd"), PCWSTR::null(), WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, 0, 0, 0, 0, None, None, Some(inst), None) else {
            let _ = pronto.send(false);
            return;
        };
        JANELA.store(h.0 as isize, Ordering::SeqCst);
        for x in [&VOLTAS, &PERGUNTAR, &ULTIMA] {
            x.store(0, Ordering::SeqCst);
        }
        copiar_etiqueta(h);
        na_frente(h);
        SetTimer(Some(h), 1, 250, None);
        let _ = pronto.send(true);
        let mut m = MSG::default();
        while GetMessageW(&mut m, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&m);
            DispatchMessageW(&m);
        }
    });
    if espera.recv().unwrap_or(false) {
        // "a barra de tarefas foi criada": os apps que já estavam abertos mandam o ícone deles de novo
        unsafe {
            let _ = SendNotifyMessageW(HWND_BROADCAST, barra_criada(), WPARAM(0), LPARAM(0));
        }
    }
}

/* ---------- lista e cliques ---------- */

/// "Remover hardware com segurança", o único ícone do próprio Windows que a barra de menus não tem
const HARDWARE: u128 = u128::from_le_bytes([0x78, 0xae, 0x20, 0x78, 0xe3, 0x23, 0x29, 0x42, 0x82, 0xc1, 0xe4, 0x1c, 0xb6, 0x7d, 0x5b, 0x9c]);

/// os ícones dos apps, na ordem em que chegaram (som, rede e bateria do Windows ficam de fora: a barra já tem)
pub fn lista() -> Vec<IconeApp> {
    let eu = unsafe { GetCurrentProcessId() };
    let Ok(m) = icones().lock() else { return vec![] };
    let mut v: Vec<(&String, &Ic)> = m
        .iter()
        .filter(|(_, i)| !i.escondido && !i.img.is_empty() && i.pid != eu && (i.guid == HARDWARE || !i.exe.to_lowercase().ends_with("\\windows\\explorer.exe")))
        .collect();
    v.sort_by_key(|(_, i)| i.ordem);
    v.into_iter().map(|(k, i)| IconeApp { chave: k.clone(), img: i.img.clone(), dica: i.dica.clone(), exe: i.exe.clone() }).collect()
}

/// manda o clique para o app, como o Windows faz. `lugar`: onde o ícone está na tela (px físicos)
pub fn clicar(k: &str, botao: &str, lugar: [i32; 4], cursor: [i32; 2]) -> bool {
    let i = {
        let Ok(mut m) = icones().lock() else { return false };
        let Some(i) = m.get_mut(k) else { return false };
        i.lugar = Some(lugar);
        i.clone()
    };
    let h = HWND(i.janela as *mut core::ffi::c_void);
    if i.aviso == 0 || !unsafe { IsWindow(Some(h)).as_bool() } {
        return false;
    }
    let mandar = |ev: u32| {
        // da versão 4 em diante o lugar do clique vai junto
        let (wp, lp) = if i.versao >= 4 {
            (((cursor[1] as u32 & 0xffff) << 16 | (cursor[0] as u32 & 0xffff)) as usize, ((i.uid & 0xffff) << 16 | (ev & 0xffff)) as i32 as isize)
        } else {
            (i.uid as usize, ev as isize)
        };
        let _ = unsafe { SendNotifyMessageW(h, i.aviso, WPARAM(wp), LPARAM(lp)) };
    };
    mandar(WM_MOUSEMOVE);
    match botao {
        "dir" => {
            mandar(WM_RBUTTONDOWN);
            mandar(WM_RBUTTONUP);
            if i.versao >= 3 {
                mandar(WM_CONTEXTMENU);
            }
        }
        "meio" => {
            mandar(WM_MBUTTONDOWN);
            mandar(WM_MBUTTONUP);
        }
        "duplo" => {
            mandar(WM_LBUTTONDBLCLK);
            mandar(WM_LBUTTONUP);
        }
        _ => {
            mandar(WM_LBUTTONDOWN);
            mandar(WM_LBUTTONUP);
            if i.versao >= 3 {
                mandar(WM_USER); // NIN_SELECT
            }
        }
    }
    true
}

/// processo dono do ícone (para deixar ele vir para a frente e abrir o menu dele)
pub fn dono(k: &str) -> Option<u32> {
    icones().lock().ok()?.get(k).map(|i| i.pid)
}
