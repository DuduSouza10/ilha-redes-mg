#[cfg(windows)]
mod alt_tab;
#[cfg(windows)]
mod bandeja;
mod dock;
mod ext;
#[cfg(windows)]
mod hicon;
mod midia;
mod notif;
mod sistema;

use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder,
};
use std::collections::HashMap;
use std::sync::Mutex;

/* A sessão do Redes fica no Gerenciador de Credenciais do Windows, nunca em arquivo. */
const SERVICO: &str = "ilha-redes-mg";
const CONTA: &str = "sessao";

#[tauri::command]
fn sessao_ler() -> Option<String> {
    keyring::Entry::new(SERVICO, CONTA).ok()?.get_password().ok()
}

#[tauri::command]
fn sessao_salvar(token: String) -> Result<(), String> {
    keyring::Entry::new(SERVICO, CONTA)
        .and_then(|e| e.set_password(&token))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn sessao_apagar() {
    if let Ok(e) = keyring::Entry::new(SERVICO, CONTA) {
        let _ = e.delete_credential();
    }
}

/// abre (ou traz para frente) a janela de configuração.
/// Precisa ser async: no Windows, criar uma janela dentro de um comando síncrono trava o
/// WebView2 e a janela fica branca.
#[tauri::command]
async fn abrir_setup(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("setup") {
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, "setup", WebviewUrl::App("setup.html".into()))
        .title("JetPeeky — configuração")
        .inner_size(900.0, 640.0)
        .min_inner_size(760.0, 580.0)
        .background_color(tauri::window::Color(12, 13, 16, 255))
        .theme(Some(tauri::Theme::Dark))
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// Área da ilha dentro da janela (px lógicos). A janela cobre a tela toda e é transparente;
/// fora dessa área os cliques passam direto para o que estiver embaixo.
/// Uma área por janela de ilha (há uma por monitor quando a ilha abre em todos).
struct Area(Mutex<HashMap<String, [f64; 4]>>);

#[tauri::command]
fn ilha_area(window: tauri::Window, area: State<Area>, x: f64, y: f64, w: f64, h: f64) {
    if let Ok(mut a) = area.0.lock() {
        a.insert(window.label().to_string(), [x, y, w, h]);
    }
}

/// cria (ou reposiciona) uma ilha extra cobrindo a área de trabalho de outro monitor
#[tauri::command]
async fn ilha_extra(app: AppHandle, rotulo: String, x: f64, y: f64, w: f64, h: f64) -> Result<(), String> {
    if !rotulo.starts_with("ilha-") {
        return Err("rótulo inválido".into());
    }
    // um pedido de cada vez: dois ao mesmo tempo criavam duas janelas com o mesmo nome, e uma delas ficava
    // perdida na tela (um segundo notch parado, que não estendia)
    static CRIANDO: Mutex<()> = Mutex::new(());
    let _vez = CRIANDO.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(j) = app.get_webview_window(&rotulo) {
        let _ = j.set_position(tauri::LogicalPosition::new(x, y));
        let _ = j.set_size(tauri::LogicalSize::new(w, h));
        let _ = j.show();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, &rotulo, WebviewUrl::App("index.html".into()))
        .title("JetPeeky")
        .transparent(true)
        .decorations(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .shadow(false)
        .focused(false)
        .position(x, y)
        .inner_size(w, h)
        .build()
        .map_err(|e| e.to_string())
        // nasce deixando o clique passar: sem isso ela cobria a outra tela inteira até o mouse passar no notch
        .map(|j| {
            let _ = j.set_ignore_cursor_events(true);
            fora_do_alt_tab(&j);
        })?;
    Ok(())
}

/// fecha as ilhas extras que não estão na lista
#[tauri::command]
fn ilha_extras_fechar(app: AppHandle, manter: Vec<String>) {
    for (rotulo, j) in app.webview_windows() {
        if rotulo.starts_with("ilha-") && !manter.contains(&rotulo) {
            let _ = j.destroy();
        }
    }
}

static MENU_RESERVA: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// com a barra de menus ligada (e reservando o espaço dela), nenhuma janela fica por baixo dela: as soltas
/// descem para logo abaixo, e se uma maximizada aparece por baixo, o espaço é reservado de novo
fn vigiar_barra() {
    static LIGADO: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if LIGADO.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(|| {
        let mut refez = std::time::Instant::now() - std::time::Duration::from_secs(60);
        loop {
            std::thread::sleep(std::time::Duration::from_millis(700));
            if !MENU_RESERVA.load(std::sync::atomic::Ordering::SeqCst) {
                continue;
            }
            let menus = MENUS.lock().map(|m| m.clone()).unwrap_or_default();
            if menus.is_empty() {
                continue;
            }
            let barras: Vec<[i32; 5]> = menus.iter().map(|l| [l.mon[0], l.mon[1], l.mon[2], (MENU_BARRA * l.esc).round() as i32, l.mon[3]]).collect();
            if dock::afastar_da_barra(&barras) && refez.elapsed() > std::time::Duration::from_secs(10) {
                refez = std::time::Instant::now();
                for l in &menus {
                    dock::reservar(l.hwnd, l.mon, (MENU_BARRA * l.esc).round() as i32, true, 3);
                }
            }
        }
    });
}

/// liga e desliga a passagem de cliques conforme o mouse entra e sai da ilha
fn vigiar_mouse(app: AppHandle) {
    std::thread::spawn(move || {
        let mut antes: HashMap<String, bool> = HashMap::new();
        let mut volta = 0u32;
        let mut juntas: HashMap<String, u32> = HashMap::new();
        let mut borda_em: HashMap<String, std::time::Instant> = HashMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(35));
            // mouse na borda da tela onde fica o dock: avisa o dock para subir. Daqui o aviso sai mesmo com o
            // app ocupado (a conferência do próprio dock às vezes atrasava e ele não subia)
            if let Some([cx, cy]) = dock::cursor_tela() {
                let docks = DOCKS.lock().map(|d| d.clone()).unwrap_or_default();
                for l in &docks {
                    let [mx, my, mw, mh] = l.mon;
                    if cx < mx || cx >= mx + mw || cy < my || cy >= my + mh {
                        continue;
                    }
                    let (dx, dy, dw, dh) = (l.x, l.y, l.w as i32, l.h as i32);
                    let baixo = dy + dh >= my + mh - 1 && dw >= mw - 2 && cy >= my + mh - 3;
                    let esq = dx <= mx + 1 && dh >= mh - 2 && dw < mw - 2 && cx <= mx + 2;
                    let dir = dx + dw >= mx + mw - 1 && dh >= mh - 2 && dw < mw - 2 && cx >= mx + mw - 3;
                    if (baixo || esq || dir) && borda_em.get(&l.rotulo).map(|t| t.elapsed().as_millis() > 250).unwrap_or(true) {
                        borda_em.insert(l.rotulo.clone(), std::time::Instant::now());
                        let _ = app.emit_to(l.rotulo.as_str(), "dock-borda", serde_json::json!({ "para": l.rotulo }));
                    }
                }
            }
            let Ok(c) = app.cursor_position() else { continue };
            let janelas: Vec<(String, tauri::WebviewWindow)> = app
                .webview_windows()
                .into_iter()
                .filter(|(r, w)| (r == "ilha" || r.starts_with("ilha-") || r.starts_with("dock") || r.starts_with("menubar")) && w.is_visible().unwrap_or(false))
                .collect();
            let areas = app.state::<Area>().0.lock().map(|a| a.clone()).unwrap_or_default();
            let dentro_de = |rotulo: &str, w: &tauri::WebviewWindow| -> bool {
                let (Ok(p), Ok(s)) = (w.outer_position(), w.scale_factor()) else { return false };
                let (x, y) = ((c.x - p.x as f64) / s, (c.y - p.y as f64) / s);
                let a = areas.get(rotulo).copied().unwrap_or([0.0; 4]);
                x >= a[0] && y >= a[1] && x <= a[0] + a[2] && y <= a[1] + a[3]
            };
            // em cima do notch, ele ganha o clique mesmo que a barra de menus esteja por cima dele
            let no_notch = janelas.iter().any(|(r, w)| (r == "ilha" || r.starts_with("ilha-")) && dentro_de(r, w));
            if antes.len() > 200 {
                antes.clear();
            }
            for (rotulo, w) in &janelas {
                let mut dentro = dentro_de(rotulo, w);
                if rotulo.starts_with("menubar") && no_notch {
                    dentro = false;
                }
                // a chave leva o HWND: uma janela fechada e criada de novo com o mesmo nome (a ilha de outra
                // tela, a barra de menus) não herda o estado da antiga e não fica pegando o clique da tela toda
                let chave = format!("{rotulo}#{}", hwnd_de(w));
                if antes.get(&chave) != Some(&dentro) {
                    let _ = w.set_ignore_cursor_events(!dentro);
                    antes.insert(chave, dentro);
                }
            }
            // duas ilhas na mesma tela (uma "tela fantasma" na lista do Windows, como a tela virtual de um
            // programa de acesso remoto, faz a ilha dela cair na tela de verdade): a de sobra mostrava cards
            // cortados e segurava cliques. Se continuam juntas por uns segundos, fecha a de sobra
            if volta % 40 == 20 {
                let conhecidas: Vec<isize> = app.webview_windows().values().map(hwnd_de).collect();
                dock::esconder_orfas(&conhecidas);
                // compara o retângulo de verdade das janelas (o Windows pode dizer que estão em telas
                // diferentes e mesmo assim elas estarem uma em cima da outra)
                let mut ilhas: Vec<(String, [i64; 4])> = janelas
                    .iter()
                    .filter(|(r, _)| r == "ilha" || r.starts_with("ilha-"))
                    .filter_map(|(r, w)| {
                        let (p, t) = (w.outer_position().ok()?, w.outer_size().ok()?);
                        Some((r.clone(), [p.x as i64, p.y as i64, t.width as i64, t.height as i64]))
                    })
                    .collect();
                ilhas.sort_by_key(|(r, _)| (r != "ilha", r.len(), r.clone()));
                let mut sobrando: Vec<String> = Vec::new();
                for i in 0..ilhas.len() {
                    if sobrando.contains(&ilhas[i].0) {
                        continue;
                    }
                    for j in (i + 1)..ilhas.len() {
                        let (a, b) = (ilhas[i].1, ilhas[j].1);
                        let lx = (a[0] + a[2]).min(b[0] + b[2]) - a[0].max(b[0]);
                        let ly = (a[1] + a[3]).min(b[1] + b[3]) - a[1].max(b[1]);
                        let menor = (a[2] * a[3]).min(b[2] * b[3]).max(1);
                        if lx > 0 && ly > 0 && lx * ly * 2 > menor && !sobrando.contains(&ilhas[j].0) {
                            sobrando.push(ilhas[j].0.clone());
                        }
                    }
                }
                juntas.retain(|r, _| sobrando.contains(r));
                for r in sobrando {
                    let n = juntas.entry(r.clone()).or_insert(0);
                    *n += 1;
                    if *n >= 3 {
                        if let Some((_, w)) = janelas.iter().find(|(x, _)| *x == r) {
                            // esconde já (o fechar pode demorar a valer) e fecha
                            let _ = w.hide();
                            let _ = w.destroy();
                        }
                        juntas.remove(&r);
                    }
                }
            }
            // o Windows às vezes põe a barra de menus por cima do notch: devolve o notch para cima dela
            volta += 1;
            if volta % 40 == 0 && janelas.iter().any(|(r, _)| r.starts_with("menubar")) {
                let ilhas: Vec<isize> = janelas.iter().filter(|(r, _)| r == "ilha" || r.starts_with("ilha-")).map(|(_, j)| hwnd_de(j)).collect();
                dock::por_cima(&ilhas);
            }
        }
    });
}

/// play/pausa, próxima e anterior no player do Windows
#[tauri::command]
async fn midia_controle(acao: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || midia::controle(&acao)).await.map_err(|e| e.to_string())?
}

/// abre (ou traz para frente) a janela de configurações, na seção pedida
#[tauri::command]
async fn abrir_ajustes(app: AppHandle, secao: Option<String>) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("ajustes") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let url = format!("ajustes.html#{}", secao.unwrap_or_default());
    WebviewWindowBuilder::new(&app, "ajustes", WebviewUrl::App(url.into()))
        .title("JetPeeky — configurações")
        .inner_size(880.0, 600.0)
        .min_inner_size(720.0, 480.0)
        .decorations(false)
        .shadow(true)
        .background_color(tauri::window::Color(18, 13, 20, 255))
        .theme(Some(tauri::Theme::Dark))
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

/// abre o app ou a página de onde a música está tocando
#[tauri::command]
async fn midia_abrir(app: String, titulo: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || midia::abrir(&app, &titulo)).await.map_err(|e| e.to_string())?
}

/// nível do som agora, para o visualizer (a ilha pergunta quando vai desenhar)
#[tauri::command]
fn midia_nivel() -> f32 {
    midia::nivel()
}

/// posição do mouse em relação à janela que pergunta (os olhinhos seguem o mouse).
/// A ilha pergunta quando vai desenhar, em vez de receber eventos o tempo todo: assim não forma fila e os olhos não atrasam.
#[tauri::command]
async fn cursor_pos(janela: tauri::WebviewWindow) -> Option<[f64; 2]> {
    // pelo Windows direto, fora da linha principal do app: assim responde na hora mesmo com o app ocupado
    if cfg!(windows) {
        if let Some(h) = hwnd_guardado(&janela) {
            if let Some(p) = dock::cursor_na_janela(h) {
                return Some(p);
            }
        }
    }
    let c = janela.cursor_position().ok()?;
    let p = janela.outer_position().ok()?;
    let s = janela.scale_factor().ok()?;
    Some([(c.x - p.x as f64) / s, (c.y - p.y as f64) / s])
}

/// esconde (ou devolve) os balões de notificação dos outros apps
#[tauri::command]
async fn notif_baloes(esconder: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || notif::baloes(esconder)).await.map_err(|e| e.to_string())
}

/// abre a tela de notificações do Windows (onde fica o "Não incomodar")
#[tauri::command]
fn abrir_notif_windows() -> Result<(), String> {
    std::process::Command::new("explorer.exe").arg("ms-settings:notifications").spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// print do painel: grava o PNG (vem como data URL) em Imagens\JetPeeky e mostra o arquivo no Explorer
#[tauri::command]
fn salvar_print(app: tauri::AppHandle, png: String, nome: String) -> Result<String, String> {
    use base64::Engine;
    use tauri::Manager;
    let b64 = png.split_once(',').map(|(_, b)| b).unwrap_or(&png);
    let bytes = base64::engine::general_purpose::STANDARD.decode(b64).map_err(|e| e.to_string())?;
    let pasta = app.path().picture_dir().map_err(|e| e.to_string())?.join("JetPeeky");
    std::fs::create_dir_all(&pasta).map_err(|e| e.to_string())?;
    let limpo: String = nome.chars().map(|c| if c.is_alphanumeric() || c == '-' || c == '_' || c == ' ' { c } else { '-' }).collect();
    let caminho = pasta.join(format!("{}.png", limpo.trim()));
    std::fs::write(&caminho, bytes).map_err(|e| e.to_string())?;
    let _ = std::process::Command::new("explorer.exe").arg(format!("/select,{}", caminho.display())).spawn();
    Ok(caminho.display().to_string())
}

/* ---------- dock no estilo do Mac ---------- */

/// onde fica cada janela de dock (uma por tela): px físicos da janela, o monitor e a escala dele
#[derive(Clone)]
struct LugarDock {
    rotulo: String,
    x: i32,
    y: i32,
    w: u32,
    h: u32,
    mon: [i32; 4],
    esc: f64,
    hwnd: isize,
}
static DOCKS: Mutex<Vec<LugarDock>> = Mutex::new(Vec::new());
/// barras de menus (uma por tela escolhida), no alto da tela
static MENUS: Mutex<Vec<LugarDock>> = Mutex::new(Vec::new());
static DOCK_VIGIA: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// confere sempre se cada dock continua colado na borda dele: ao reservar o espaço, o Windows
/// empurra a janela para dentro da área livre (ela saía do lugar e ficava por cima das outras janelas)
fn vigiar_dock(app: AppHandle) {
    if DOCK_VIGIA.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(700));
        let mut docks = DOCKS.lock().map(|d| d.clone()).unwrap_or_default();
        docks.extend(MENUS.lock().map(|d| d.clone()).unwrap_or_default());
        for l in docks {
            let Some(j) = app.get_webview_window(&l.rotulo) else { continue };
            let (Ok(p), Ok(t)) = (j.outer_position(), j.outer_size()) else { continue };
            if p.x != l.x || p.y != l.y || t.width != l.w || t.height != l.h {
                let _ = j.set_size(tauri::PhysicalSize::new(l.w, l.h));
                let _ = j.set_position(tauri::PhysicalPosition::new(l.x, l.y));
            }
        }
    });
}

/// largura da faixa da janela do dock (px lógicos): sobra espaço para o zoom, os nomes e os menus
const DOCK_JANELA: f64 = 440.0;

/// o HWND de cada janela, guardado na primeira vez (perguntar de novo passa pela linha principal do app)
fn hwnd_guardado(w: &tauri::WebviewWindow) -> Option<isize> {
    static GUARDADOS: Mutex<Vec<(String, isize)>> = Mutex::new(Vec::new());
    let r = w.label().to_string();
    let mut g = GUARDADOS.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, h)) = g.iter().find(|(x, _)| *x == r) {
        return Some(*h);
    }
    let h = hwnd_de(w);
    if h == 0 {
        return None;
    }
    g.push((r, h));
    Some(h)
}

/// o dock subiu: garante que ele está por cima das outras janelas
#[tauri::command]
async fn dock_frente(window: tauri::WebviewWindow) {
    if let Some(h) = hwnd_guardado(&window) {
        dock::por_cima_ja(h);
    }
}

fn hwnd_de(w: &tauri::WebviewWindow) -> isize {
    w.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

/// notch, dock, barra de menus, animação e Launchpad não são janelas para o usuário: fora do Alt+Tab e do Win+Tab
fn fora_do_alt_tab(j: &tauri::WebviewWindow) {
    #[cfg(windows)]
    {
        let h = hwnd_de(j);
        let _ = j.run_on_main_thread(move || alt_tab::esconder(h));
    }
    #[cfg(not(windows))]
    let _ = j;
}

fn lado_num(l: &str) -> u8 {
    match l {
        "esquerda" => 1,
        "direita" => 2,
        _ => 0,
    }
}

#[derive(serde::Serialize)]
struct Tela {
    nome: String,
    principal: bool,
    w: u32,
    h: u32,
}

/// telas ligadas no PC (para escolher onde fica o dock)
#[tauri::command]
fn dock_telas(app: AppHandle) -> Vec<Tela> {
    let p = app.primary_monitor().ok().flatten().and_then(|m| m.name().cloned());
    app.available_monitors()
        .unwrap_or_default()
        .into_iter()
        .map(|m| Tela { nome: m.name().cloned().unwrap_or_default(), principal: m.name().cloned() == p, w: m.size().width, h: m.size().height })
        .collect()
}

/// telas escolhidas: "principal", "todas" (a principal primeiro) ou o nome de uma tela
fn telas_escolhidas(app: &AppHandle, tela: &str) -> Vec<tauri::Monitor> {
    let principal = app.primary_monitor().ok().flatten();
    let todos = app.available_monitors().unwrap_or_default();
    let p_nome = principal.as_ref().and_then(|m| m.name().cloned());
    let mons: Vec<tauri::Monitor> = match tela {
        "todas" => {
            let mut v: Vec<_> = todos.iter().filter(|m| m.name().cloned() == p_nome).cloned().collect();
            v.extend(todos.iter().filter(|m| m.name().cloned() != p_nome).cloned());
            v
        }
        "principal" => principal.clone().into_iter().collect(),
        nome => todos.iter().filter(|m| m.name().map(|n| n == nome).unwrap_or(false)).cloned().collect(),
    };
    if mons.is_empty() {
        principal.into_iter().collect()
    } else {
        mons
    }
}

fn tirar_reservas_menus() {
    if let Ok(mut d) = MENUS.lock() {
        for l in d.drain(..) {
            if l.hwnd != 0 {
                dock::reservar(l.hwnd, [0; 4], 0, false, 3);
            }
        }
    }
}

/// altura da barra de menus e da janela dela (px lógicos; sobra espaço embaixo para os menus abertos)
const MENU_BARRA: f64 = 32.0;
const MENU_JANELA: f64 = 640.0;

/// liga a barra de menus no alto da tela (uma em cada tela escolhida) ou desliga
#[tauri::command]
async fn menu_ligar(app: AppHandle, ligar: bool, reservar: bool, tela: String) -> Result<(), String> {
    tirar_reservas_menus();
    MENU_RESERVA.store(ligar && reservar, std::sync::atomic::Ordering::SeqCst);
    vigiar_barra();
    let mons = if ligar { telas_escolhidas(&app, &tela) } else { vec![] };
    let rotulos: Vec<String> = (0..mons.len()).map(|i| if i == 0 { "menubar".to_string() } else { format!("menubar-{i}") }).collect();
    for (r, j) in app.webview_windows() {
        if r.starts_with("menubar") && !rotulos.contains(&r) {
            let _ = j.destroy();
        }
    }
    let mut lugares = Vec::new();
    for (mon, rotulo) in mons.iter().zip(rotulos.iter()) {
        let (pos, tam, esc) = (*mon.position(), *mon.size(), mon.scale_factor());
        let j = match app.get_webview_window(rotulo) {
            Some(j) => j,
            None => WebviewWindowBuilder::new(&app, rotulo, WebviewUrl::App("menubar.html".into()))
                .title("JetPeeky Barra de menus")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(false)
                // clicar na barra não tira o foco do app da frente: os menus agem nele
                .focusable(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())
                .inspect(fora_do_alt_tab)?,
        };
        let (w, h) = (tam.width, (MENU_JANELA * esc).round() as u32);
        let _ = j.set_size(tauri::PhysicalSize::new(w, h));
        let _ = j.set_position(tauri::PhysicalPosition::new(pos.x, pos.y));
        let _ = j.set_ignore_cursor_events(true);
        let _ = j.show();
        let hw = hwnd_de(&j);
        dock::reservar(hw, [pos.x, pos.y, tam.width as i32, tam.height as i32], (MENU_BARRA * esc).round() as i32, reservar, 3);
        let _ = j.set_size(tauri::PhysicalSize::new(w, h));
        let _ = j.set_position(tauri::PhysicalPosition::new(pos.x, pos.y));
        lugares.push(LugarDock { rotulo: rotulo.clone(), x: pos.x, y: pos.y, w, h, mon: [pos.x, pos.y, tam.width as i32, tam.height as i32], esc, hwnd: hw });
    }
    if let Ok(mut d) = MENUS.lock() {
        *d = lugares;
    }
    // o notch (a ilha) fica por cima da barra de menus: os dois viram uma peça só, como no Mac
    let ilhas: Vec<isize> = app.webview_windows().iter().filter(|(r, _)| r.starts_with("ilha")).map(|(_, j)| hwnd_de(j)).collect();
    dock::por_cima(&ilhas);
    if ligar {
        vigiar_dock(app.clone());
    }
    Ok(())
}

#[tauri::command]
async fn menu_frente() -> Option<dock::Frente> {
    tauri::async_runtime::spawn_blocking(dock::frente).await.ok().flatten()
}
#[tauri::command]
async fn menu_itens(hwnd: isize, i: i32) -> Vec<dock::ItemMenu> {
    tauri::async_runtime::spawn_blocking(move || dock::menu_itens(hwnd, i)).await.unwrap_or_default()
}
#[tauri::command]
async fn menu_comando(hwnd: isize, id: u32) {
    let _ = tauri::async_runtime::spawn_blocking(move || dock::menu_comando(hwnd, id)).await;
}
#[tauri::command]
async fn menu_teclas(hwnd: isize, combo: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || dock::teclas(hwnd, &combo)).await;
}
#[tauri::command]
fn menu_janela(hwnd: isize, acao: String) {
    dock::janela_acao(hwnd, &acao);
}
#[tauri::command]
fn menu_sistema(acao: String) {
    dock::sistema(&acao);
}
/// pasta do usuário (downloads, documentos, desktop, imagens, musicas, videos, home)
#[tauri::command]
fn dock_pasta(qual: String) -> Option<String> {
    dock::pasta(&qual)
}
/// os arquivos mais novos da pasta (pilha de Downloads)
#[tauri::command]
async fn dock_recentes(pasta: String, n: usize) -> Vec<dock::Arq> {
    tauri::async_runtime::spawn_blocking(move || dock::recentes(&pasta, n)).await.unwrap_or_default()
}
#[tauri::command]
async fn dock_miniatura(caminho: String, tam: i32) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || dock::miniatura(&caminho, tam)).await.ok().flatten()
}
#[tauri::command]
fn dock_abrir_com(exe: String, arg: String) {
    dock::abrir_com(&exe, &arg);
}
/// o programa existe neste PC (ex.: o Arquivos)
#[tauri::command]
fn existe(caminho: String) -> bool {
    std::path::Path::new(&caminho).exists()
}
/// a janela da frente encosta no dock? (o retângulo vem em px lógicos dentro da janela do dock)
#[tauri::command]
async fn dock_cobre(window: tauri::WebviewWindow, r: [f64; 4]) -> bool {
    let rotulo = window.label().to_string();
    let Some(l) = DOCKS.lock().ok().and_then(|d| d.iter().find(|l| l.rotulo == rotulo).cloned()) else { return false };
    let e = l.esc;
    dock::frente_cobre([l.x + (r[0] * e) as i32, l.y + (r[1] * e) as i32, (r[2] * e) as i32, (r[3] * e) as i32])
}

/* ---------- painéis da barra de menus (som, Wi-Fi, central de controle, bateria, notificações) ---------- */
macro_rules! bloqueante {
    ($e:expr) => {
        tauri::async_runtime::spawn_blocking(move || $e).await.map_err(|e| e.to_string())
    };
}
#[tauri::command]
async fn painel_som() -> Result<sistema::Som, String> {
    bloqueante!(sistema::som())
}
#[tauri::command]
async fn painel_volume(v: u32) -> Result<(), String> {
    bloqueante!(sistema::definir_volume(v))
}
#[tauri::command]
async fn painel_mudo(mudo: bool) -> Result<(), String> {
    bloqueante!(sistema::definir_mudo(mudo))
}
#[tauri::command]
async fn painel_saida(id: String) -> Result<(), String> {
    bloqueante!(sistema::definir_saida(&id))?
}
#[tauri::command]
async fn menu_conexao() -> Result<sistema::Conexao, String> {
    bloqueante!(sistema::conexao())
}
#[tauri::command]
async fn painel_radios() -> Result<sistema::Radios, String> {
    bloqueante!(sistema::radios())
}
#[tauri::command]
async fn painel_radio(tipo: String, ligar: bool) -> Result<(), String> {
    bloqueante!(sistema::definir_radio(&tipo, ligar))?
}
#[tauri::command]
async fn painel_redes(procurar: bool) -> Result<Vec<sistema::Rede>, String> {
    bloqueante!(sistema::redes(procurar))
}
#[tauri::command]
async fn painel_conectar(nome: String, senha: Option<String>) -> Result<(), String> {
    bloqueante!(sistema::conectar(&nome, senha))?
}
#[tauri::command]
async fn painel_desconectar() -> Result<(), String> {
    bloqueante!(sistema::desconectar())
}
#[tauri::command]
async fn painel_brilho() -> Result<Option<u32>, String> {
    bloqueante!(sistema::brilho())
}
#[tauri::command]
async fn painel_definir_brilho(v: u32) -> Result<(), String> {
    bloqueante!(sistema::definir_brilho(v))
}
#[tauri::command]
fn painel_bateria() -> Option<sistema::Bateria> {
    sistema::bateria()
}
#[tauri::command]
async fn painel_notifs(n: u32) -> Result<Vec<notif::NotifCentro>, String> {
    bloqueante!(notif::recentes(n))
}
#[tauri::command]
fn midia_atual() -> Option<midia::Midia> {
    midia::ATUAL.lock().ok().and_then(|a| a.clone())
}
/// a barra de menus pega o teclado só enquanto precisa (digitar a senha do Wi-Fi) e depois devolve
#[tauri::command]
fn menu_teclado(window: tauri::WebviewWindow, ligar: bool) {
    let _ = window.set_focusable(ligar);
    if ligar {
        let _ = window.set_focus();
    }
}

/// há quantos segundos ninguém mexe no mouse nem no teclado (para atualizar sem atrapalhar)
#[tauri::command]
fn ocioso_seg() -> u64 {
    #[cfg(windows)]
    unsafe {
        use windows::Win32::System::SystemInformation::GetTickCount;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
        let mut li = LASTINPUTINFO { cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        if GetLastInputInfo(&mut li).as_bool() {
            return (GetTickCount().wrapping_sub(li.dwTime) / 1000) as u64;
        }
    }
    0
}

#[tauri::command]
fn menu_bateria() -> Option<(u8, bool)> {
    dock::bateria()
}

fn tirar_reservas() {
    if let Ok(mut d) = DOCKS.lock() {
        for l in d.drain(..) {
            if l.hwnd != 0 {
                dock::reservar(l.hwnd, [0; 4], 0, false, 0);
            }
        }
    }
}

/// liga o dock (esconde a barra do Windows; um dock em cada tela escolhida, na borda escolhida)
/// ou desliga (tudo volta como era)
#[tauri::command]
async fn dock_ligar(app: AppHandle, ligar: bool, altura: f64, lado: Option<String>, tela: Option<String>) -> Result<(), String> {
    tirar_reservas();
    if !ligar {
        dock::tecla_win(false, || {});
        dock::animacoes(false, |_, _, _| {});
        for (r, j) in app.webview_windows() {
            if r.starts_with("dock") || r.starts_with("anim") || r == "launchpad" {
                let _ = j.destroy();
            }
        }
        dock::barra(false);
        return Ok(());
    }
    let lado = lado.unwrap_or_default();
    let ld = lado_num(&lado);
    let tela = tela.unwrap_or_else(|| "principal".into());
    let mons = telas_escolhidas(&app, &tela);
    if mons.is_empty() {
        return Err("sem monitor".into());
    }
    let rotulos: Vec<String> = (0..mons.len()).map(|i| if i == 0 { "dock".to_string() } else { format!("dock-{i}") }).collect();
    // docks de telas que não estão mais na lista
    for (r, j) in app.webview_windows() {
        let anim_de = r.strip_prefix("anim").map(|s| format!("dock{s}"));
        if (r.starts_with("dock") && !rotulos.contains(&r)) || anim_de.map(|d| !rotulos.contains(&d)).unwrap_or(false) {
            let _ = j.destroy();
        }
    }
    dock::barra(true);
    let mut lugares = Vec::new();
    for (mon, rotulo) in mons.iter().zip(rotulos.iter()) {
        let (pos, tam, esc) = (*mon.position(), *mon.size(), mon.scale_factor());
        let faixa = (DOCK_JANELA * esc).round() as i32;
        let j = match app.get_webview_window(rotulo) {
            Some(j) => j,
            None => WebviewWindowBuilder::new(&app, rotulo, WebviewUrl::App("dock.html".into()))
                .title("JetPeeky Dock")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(false)
                // clicar no dock não tira o foco do app que está na frente (como no Mac)
                .focusable(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())
                .inspect(fora_do_alt_tab)?,
        };
        let (x, y, w, h) = match ld {
            1 => (pos.x, pos.y, faixa as u32, tam.height),
            2 => (pos.x + tam.width as i32 - faixa, pos.y, faixa as u32, tam.height),
            _ => (pos.x, pos.y + tam.height as i32 - faixa, tam.width, faixa as u32),
        };
        let _ = j.set_size(tauri::PhysicalSize::new(w, h));
        let _ = j.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = j.set_ignore_cursor_events(true);
        let _ = j.show();
        let hw = hwnd_de(&j);
        // sem "ocultar automaticamente" e com a reserva ligada, as janelas maximizadas param antes do dock
        dock::reservar(hw, [pos.x, pos.y, tam.width as i32, tam.height as i32], (altura * esc).round() as i32, altura > 0.0, ld);
        let _ = j.set_size(tauri::PhysicalSize::new(w, h));
        let _ = j.set_position(tauri::PhysicalPosition::new(x, y));
        lugares.push(LugarDock { rotulo: rotulo.clone(), x, y, w, h, mon: [pos.x, pos.y, tam.width as i32, tam.height as i32], esc, hwnd: hw });
        let _ = camada_anim(&app, &rotulo.replacen("dock", "anim", 1), [pos.x, pos.y, tam.width as i32, tam.height as i32]);
    }
    if let Ok(mut d) = DOCKS.lock() {
        *d = lugares;
    }
    vigiar_dock(app.clone());
    // animação de minimizar em qualquer janela: avisa o dock da tela onde a janela estava
    let a = app.clone();
    dock::animacoes(true, move |h, img, r| {
        let (cx, cy) = (r[0] + r[2] / 2, r[1] + r[3] / 2);
        let docks = DOCKS.lock().map(|d| d.clone()).unwrap_or_default();
        let Some(l) = docks.iter().find(|l| cx >= l.mon[0] && cx < l.mon[0] + l.mon[2] && cy >= l.mon[1] && cy < l.mon[1] + l.mon[3]).or(docks.first()) else { return };
        let _ = a.emit_to(l.rotulo.as_str(), "janela-min", serde_json::json!({ "hwnd": h, "img": img, "r": r, "para": l.rotulo.clone() }));
    });
    Ok(())
}

#[tauri::command]
async fn dock_janelas() -> Vec<dock::Janela> {
    tauri::async_runtime::spawn_blocking(dock::janelas).await.unwrap_or_default()
}
#[tauri::command]
async fn dock_icone(id: String, tam: Option<i32>, hwnd: Option<isize>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || dock::icone(&id, tam.unwrap_or(128), hwnd)).await.ok().flatten()
}
#[tauri::command]
async fn dock_fixados() -> Vec<dock::App> {
    tauri::async_runtime::spawn_blocking(dock::fixados_windows).await.unwrap_or_default()
}
#[tauri::command]
async fn dock_apps() -> Vec<dock::App> {
    tauri::async_runtime::spawn_blocking(dock::todos_apps).await.unwrap_or_default()
}
#[tauri::command]
async fn dock_tela_cheia() -> bool {
    dock::tela_cheia()
}
#[tauri::command]
fn dock_focar(hwnd: isize) {
    dock::focar(hwnd);
}
#[tauri::command]
fn dock_minimizar(hwnd: isize) {
    dock::minimizar(hwnd);
}
#[tauri::command]
fn dock_fechar(hwnd: isize) {
    dock::fechar(hwnd);
}
#[tauri::command]
async fn dock_abrir(id: String) {
    let _ = tauri::async_runtime::spawn_blocking(move || dock::abrir(&id)).await;
}
#[tauri::command]
fn dock_atalho(qual: String) {
    dock::atalho(&qual);
}

/// tecla Windows sozinha abre (ou fecha) o Launchpad no lugar do Menu Iniciar
#[tauri::command]
fn dock_tecla_win(app: AppHandle, ligar: bool) {
    let a = app.clone();
    dock::tecla_win(ligar, move || {
        let a = a.clone();
        tauri::async_runtime::spawn(async move {
            let aberto = a.get_webview_window("launchpad").map(|j| j.is_visible().unwrap_or(false)).unwrap_or(false);
            if aberto {
                let _ = a.emit_to("launchpad", "launchpad-fechar", ());
            } else {
                let _ = dock_launchpad(a.clone(), true).await;
            }
        });
    });
}

#[derive(serde::Serialize)]
struct FotoJanela {
    img: String,
    /// retângulo visível da janela, em px físicos da tela
    r: [i32; 4],
}

/// foto da janela agora, para a animação de minimizar pelo dock (some para dentro do ícone)
#[tauri::command]
async fn dock_foto_janela(hwnd: isize) -> Option<FotoJanela> {
    let (img, r) = tauri::async_runtime::spawn_blocking(move || dock::foto_janela(hwnd, 960)).await.ok().flatten()?;
    Some(FotoJanela { img, r })
}

/// foto pequena de uma janela, para a prévia que abre ao passar o mouse no ícone do dock
#[tauri::command]
async fn dock_previa(hwnd: isize) -> Option<FotoJanela> {
    let (img, r) = tauri::async_runtime::spawn_blocking(move || dock::previa(hwnd)).await.ok().flatten()?;
    Some(FotoJanela { img, r })
}

/* ---------- ícones dos apps na barra de menus (os recolhidos perto do relógio) ---------- */

#[derive(Clone, serde::Serialize)]
struct IconeDeApp {
    chave: String,
    img: String,
    dica: String,
}

/// liga ou desliga a escuta dos ícones; quando a lista muda, as barras de menus recebem "icones-apps"
#[tauri::command]
async fn bandeja_ligar(app: AppHandle, ligar: bool) {
    #[cfg(windows)]
    {
        let _ = tauri::async_runtime::spawn_blocking(move || {
            bandeja::ligar(ligar, move || {
                let _ = app.emit("icones-apps", ());
            })
        })
        .await;
    }
    #[cfg(not(windows))]
    let _ = (app, ligar);
}

#[tauri::command]
async fn bandeja_lista() -> Vec<IconeDeApp> {
    #[cfg(windows)]
    return bandeja::lista()
        .into_iter()
        .map(|i| {
            // sem texto do app: o nome do programa
            let dica = if i.dica.is_empty() { std::path::Path::new(&i.exe).file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default() } else { i.dica };
            IconeDeApp { chave: i.chave, img: i.img, dica }
        })
        .collect();
    #[cfg(not(windows))]
    Vec::new()
}

/// clique num ícone: `r` é o lugar dele dentro da barra de menus (px lógicos)
#[tauri::command]
async fn bandeja_clicar(window: tauri::WebviewWindow, chave: String, botao: String, r: [f64; 4]) -> bool {
    #[cfg(windows)]
    {
        let esc = window.scale_factor().unwrap_or(1.0);
        let p = window.outer_position().unwrap_or_default();
        let px = |v: f64| (v * esc).round() as i32;
        let lugar = [p.x + px(r[0]), p.y + px(r[1]), px(r[2]), px(r[3])];
        return tauri::async_runtime::spawn_blocking(move || {
            if let Some(d) = bandeja::dono(&chave) {
                dock::deixar_vir(d);
            }
            bandeja::clicar(&chave, &botao, lugar, dock::cursor_tela().unwrap_or([lugar[0], lugar[1]]))
        })
        .await
        .unwrap_or(false);
    }
    #[cfg(not(windows))]
    {
        let _ = (window, chave, botao, r);
        false
    }
}

/// até onde vai o notch na tela desta barra de menus (px lógicos): os ícones dos apps não passam dali
#[tauri::command]
fn menu_notch(app: AppHandle, window: tauri::WebviewWindow, area: State<Area>) -> Option<f64> {
    let p = window.outer_position().ok()?;
    let areas = area.0.lock().ok()?.clone();
    for (r, j) in app.webview_windows() {
        if r != "ilha" && !r.starts_with("ilha-") {
            continue;
        }
        if j.outer_position().map(|q| (q.x - p.x).abs() < 4 && (q.y - p.y).abs() < 200).unwrap_or(false) {
            // com o notch aberto (painel, card) a área é outra: vale a última do notch fechado
            return areas.get(&r).filter(|a| a[2] > 0.0 && a[1] + a[3] < 70.0).map(|a| a[0] + a[2]);
        }
    }
    None
}

/// foto guardada da janela minimizada (para ela sair do ícone ao restaurar)
#[tauri::command]
async fn dock_foto_guardada(hwnd: isize) -> Option<FotoJanela> {
    let (img, r) = tauri::async_runtime::spawn_blocking(move || dock::foto_guardada(hwnd)).await.ok().flatten()?;
    Some(FotoJanela { img, r })
}

/// minimiza ou restaura sem a animação do Windows (a do JetPeeky toca no lugar)
#[tauri::command]
fn dock_sem_anim(hwnd: isize, minimizar: bool) {
    dock::sem_anim(hwnd, minimizar);
}

/// camada transparente da animação (uma por dock), por cima de tudo e sem pegar cliques. Fica criada e
/// à mostra desde que o dock liga: assim a animação começa na hora, sem esperar a janela abrir
fn camada_anim(app: &AppHandle, rotulo: &str, m: [i32; 4]) -> Result<(tauri::WebviewWindow, bool), String> {
    let (j, nova) = match app.get_webview_window(rotulo) {
        Some(j) => (j, false),
        None => {
            let j = WebviewWindowBuilder::new(app, rotulo, WebviewUrl::App("anim.html".into()))
                .title("JetPeeky Animação")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(false)
                .focusable(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            let _ = j.set_ignore_cursor_events(true);
            fora_do_alt_tab(&j);
            (j, true)
        }
    };
    let _ = j.set_size(tauri::PhysicalSize::new(m[2] as u32, m[3] as u32));
    let _ = j.set_position(tauri::PhysicalPosition::new(m[0], m[1]));
    let _ = j.show();
    Ok((j, nova))
}

/// toca a animação das janelas numa camada transparente por cima de tudo (não pega cliques), na tela
/// do dock que pediu. A janela vem em px físicos da tela; o ícone, em px lógicos dentro da janela do dock.
#[tauri::command]
async fn dock_anim(app: AppHandle, window: tauri::WebviewWindow, img: String, janela: [f64; 4], icone: [f64; 4], tipo: String, lado: String, id: Option<u32>) -> Result<(), String> {
    let rotulo = window.label().to_string();
    let l = DOCKS.lock().ok().and_then(|d| d.iter().find(|l| l.rotulo == rotulo).cloned()).ok_or("dock não encontrado")?;
    let anim = rotulo.replacen("dock", "anim", 1);
    let (_j, nova) = camada_anim(&app, &anim, l.mon)?;
    if nova {
        // a página precisa de um instante para começar a ouvir
        tokio_sleep(350).await;
    }
    let (m, e) = (l.mon, l.esc);
    let jan = [(janela[0] - m[0] as f64) / e, (janela[1] - m[1] as f64) / e, janela[2] / e, janela[3] / e];
    let ic = [(l.x - m[0]) as f64 / e + icone[0], (l.y - m[1]) as f64 / e + icone[1], icone[2], icone[3]];
    let _ = app.emit_to(anim.as_str(), "genie", serde_json::json!({ "img": img, "janela": jan, "icone": ic, "tipo": tipo, "lado": lado, "id": id.unwrap_or(0), "para": anim.clone() }));
    Ok(())
}

async fn tokio_sleep(ms: u64) {
    let _ = tauri::async_runtime::spawn_blocking(move || std::thread::sleep(std::time::Duration::from_millis(ms))).await;
}

/// Launchpad: tela cheia com todos os apps (vidro fosco por cima da área de trabalho)
#[tauri::command]
async fn dock_launchpad(app: AppHandle, abrir: bool) -> Result<(), String> {
    if !abrir {
        if let Some(j) = app.get_webview_window("launchpad") {
            let _ = j.hide();
        }
        return Ok(());
    }
    // abre na tela onde está o mouse (o dock de cada tela abre o Launchpad nela)
    let mon = app
        .cursor_position()
        .ok()
        .and_then(|c| app.monitor_from_point(c.x, c.y).ok().flatten())
        .or(app.primary_monitor().ok().flatten())
        .ok_or("sem monitor")?;
    let (pos, tam) = (*mon.position(), *mon.size());
    let j = match app.get_webview_window("launchpad") {
        Some(j) => j,
        None => WebviewWindowBuilder::new(&app, "launchpad", WebviewUrl::App("launchpad.html".into()))
            .title("Launchpad")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())
            .inspect(fora_do_alt_tab)?,
    };
    // foto da tela antes de mostrar: vira o fundo desfocado (blur) do Launchpad
    let foto = tauri::async_runtime::spawn_blocking(move || dock::captura([pos.x, pos.y, tam.width as i32, tam.height as i32])).await.ok().flatten();
    let _ = app.emit_to("launchpad", "launchpad-abrir", foto);
    let _ = j.set_size(tam);
    let _ = j.set_position(pos);
    let _ = j.show();
    let _ = j.set_focus();
    Ok(())
}

/// extensão do Chrome: versão que está na pasta (None se a pasta não for a extensão do Redes)
#[tauri::command]
fn ext_versao(pasta: String) -> Option<String> {
    ext::versao_da_pasta(std::path::Path::new(&pasta))
}

/// extensão do Chrome: procura a pasta nos lugares de costume
#[tauri::command]
async fn ext_procurar() -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(ext::procurar).await.map_err(|e| e.to_string())
}

/// extensão do Chrome: janela do Windows para escolher a pasta
#[tauri::command]
async fn ext_escolher() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(ext::escolher).await.map_err(|e| e.to_string())?
}

/// extensão do Chrome: baixa a versão nova do site e copia por cima da pasta
#[tauri::command]
async fn ext_atualizar(pasta: String, url: String) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || ext::atualizar(&pasta, &url)).await.map_err(|e| e.to_string())?
}

fn avisar(app: &AppHandle, oque: &str) {
    if let Some(w) = app.get_webview_window("ilha") {
        let _ = w.show();
    }
    let _ = app.emit_to("ilha", "bandeja", oque.to_string());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // o desinstalador (e quem quiser) roda "--restaurar-barra" para devolver a barra de tarefas do Windows
    if std::env::args().any(|a| a == "--restaurar-barra") {
        dock::barra(false);
        return;
    }
    tauri::Builder::default()
        .manage(Area(Mutex::new(HashMap::new())))
        // abrir o app de novo só mostra o painel da ilha que já está aberta
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            avisar(app, "painel");
        }))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec!["--autostart"]),
        ))
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .invoke_handler(tauri::generate_handler![sessao_ler, sessao_salvar, sessao_apagar, abrir_setup, midia_controle, ilha_area, abrir_ajustes, midia_abrir, ilha_extra, ilha_extras_fechar, abrir_notif_windows, notif_baloes, cursor_pos, dock_frente, midia_nivel, ext_versao, ext_procurar, ext_escolher, ext_atualizar, salvar_print, dock_ligar, dock_janelas, dock_icone, dock_fixados, dock_apps, dock_focar, dock_minimizar, dock_fechar, dock_abrir, dock_atalho, dock_launchpad, dock_tela_cheia, dock_tecla_win, dock_foto_janela, dock_foto_guardada, dock_sem_anim, dock_anim, dock_telas, menu_ligar, menu_frente, menu_itens, menu_comando, menu_teclas, menu_janela, menu_sistema, menu_bateria, dock_pasta, dock_recentes, dock_miniatura, dock_abrir_com, existe, dock_cobre, painel_som, painel_volume, painel_mudo, painel_saida, painel_radios, painel_radio, painel_redes, painel_conectar, painel_desconectar, painel_brilho, painel_definir_brilho, painel_bateria, painel_notifs, midia_atual, menu_teclado, ocioso_seg, menu_conexao, dock_previa, bandeja_ligar, bandeja_lista, bandeja_clicar, menu_notch])
        .setup(|app| {
            let painel = MenuItem::with_id(app, "painel", "Abrir painel", true, None::<&str>)?;
            let config = MenuItem::with_id(app, "config", "Configurações", true, None::<&str>)?;
            let atualizar = MenuItem::with_id(app, "atualizar", "Verificar atualizações", true, None::<&str>)?;
            let sair = MenuItem::with_id(app, "sair", "Sair da conta", true, None::<&str>)?;
            let fechar = MenuItem::with_id(app, "fechar", "Fechar a ilha", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let menu = Menu::with_items(app, &[&painel, &config, &atualizar, &sep, &sair, &fechar])?;

            TrayIconBuilder::with_id("ilha")
                .icon(app.default_window_icon().cloned().expect("ícone do app"))
                .tooltip("JetPeeky")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, e| match e.id.as_ref() {
                    "fechar" => app.exit(0),
                    id => avisar(app, id),
                })
                .on_tray_icon_event(|tray, e| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = e {
                        avisar(tray.app_handle(), "painel");
                    }
                })
                .build(app)?;
            if let Some(j) = app.get_webview_window("ilha") {
                fora_do_alt_tab(&j);
            }
            midia::iniciar(app.handle().clone());
            vigiar_mouse(app.handle().clone());
            notif::iniciar(app.handle().clone());
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("não foi possível iniciar a ilha")
        .run(|_app, ev| {
            // ao fechar o JetPeeky, a barra de tarefas do Windows volta
            if let tauri::RunEvent::Exit = ev {
                tirar_reservas();
                tirar_reservas_menus();
                dock::animacoes(false, |_, _, _| {});
                dock::barra(false);
            }
        });
}
