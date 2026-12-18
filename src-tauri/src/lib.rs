mod dock;
mod ext;
mod midia;
mod notif;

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
        .map_err(|e| e.to_string())?;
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

/// liga e desliga a passagem de cliques conforme o mouse entra e sai da ilha
fn vigiar_mouse(app: AppHandle) {
    std::thread::spawn(move || {
        let mut antes: HashMap<String, bool> = HashMap::new();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(35));
            let Ok(c) = app.cursor_position() else { continue };
            for (rotulo, w) in app.webview_windows() {
                if rotulo != "ilha" && rotulo != "dock" && !rotulo.starts_with("ilha-") {
                    continue;
                }
                if !w.is_visible().unwrap_or(false) {
                    continue;
                }
                let (Ok(p), Ok(s)) = (w.outer_position(), w.scale_factor()) else { continue };
                let (x, y) = ((c.x - p.x as f64) / s, (c.y - p.y as f64) / s);
                let a = app.state::<Area>().0.lock().ok().and_then(|a| a.get(&rotulo).copied()).unwrap_or([0.0; 4]);
                let dentro = x >= a[0] && y >= a[1] && x <= a[0] + a[2] && y <= a[1] + a[3];
                if antes.get(&rotulo) != Some(&dentro) {
                    let _ = w.set_ignore_cursor_events(!dentro);
                    antes.insert(rotulo, dentro);
                }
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
fn cursor_pos(janela: tauri::WebviewWindow) -> Option<[f64; 2]> {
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

/// onde a janela do dock tem que ficar (px físicos: x, y, largura, altura)
static DOCK_LUGAR: Mutex<Option<(i32, i32, u32, u32)>> = Mutex::new(None);
static DOCK_VIGIA: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// confere sempre se o dock continua colado na borda de baixo: ao reservar o espaço, o Windows
/// empurra a janela para dentro da área livre (ela subia e ficava por cima das outras janelas)
fn vigiar_dock(app: AppHandle) {
    if DOCK_VIGIA.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || loop {
        std::thread::sleep(std::time::Duration::from_millis(700));
        let Some((x, y, w, h)) = DOCK_LUGAR.lock().ok().and_then(|l| *l) else { continue };
        let Some(j) = app.get_webview_window("dock") else { continue };
        let (Ok(p), Ok(t)) = (j.outer_position(), j.outer_size()) else { continue };
        if p.x != x || p.y != y || t.width != w || t.height != h {
            let _ = j.set_size(tauri::PhysicalSize::new(w, h));
            let _ = j.set_position(tauri::PhysicalPosition::new(x, y));
        }
    });
}

/// janela do dock (para tirar a reserva de espaço ao sair)
static DOCK_HWND: std::sync::atomic::AtomicIsize = std::sync::atomic::AtomicIsize::new(0);
/// altura da janela do dock (px lógicos): sobra espaço em cima para o zoom, os nomes e os menus
const DOCK_JANELA: f64 = 360.0;

fn hwnd_de(w: &tauri::WebviewWindow) -> isize {
    w.hwnd().map(|h| h.0 as isize).unwrap_or(0)
}

/// liga o dock (esconde a barra do Windows e reserva o espaço embaixo) ou desliga (tudo volta como era)
#[tauri::command]
async fn dock_ligar(app: AppHandle, ligar: bool, altura: f64) -> Result<(), String> {
    if !ligar {
        if let Ok(mut l) = DOCK_LUGAR.lock() {
            *l = None;
        }
        let h = DOCK_HWND.swap(0, std::sync::atomic::Ordering::SeqCst);
        if h != 0 {
            dock::reservar(h, [0; 4], 0, false);
        }
        dock::tecla_win(false, || {});
        for r in ["dock", "launchpad", "anim"] {
            if let Some(j) = app.get_webview_window(r) {
                let _ = j.destroy();
            }
        }
        dock::barra(false);
        return Ok(());
    }
    let mon = app.primary_monitor().map_err(|e| e.to_string())?.ok_or("sem monitor")?;
    let (pos, tam, esc) = (*mon.position(), *mon.size(), mon.scale_factor());
    let alt_px = (DOCK_JANELA * esc).round() as i32;
    let j = match app.get_webview_window("dock") {
        Some(j) => j,
        None => WebviewWindowBuilder::new(&app, "dock", WebviewUrl::App("dock.html".into()))
            .title("JetPeeky Dock")
            .transparent(true)
            .decorations(false)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(false)
            .visible(false)
            .build()
            .map_err(|e| e.to_string())?,
    };
    let _ = j.set_size(tauri::PhysicalSize::new(tam.width, alt_px as u32));
    let _ = j.set_position(tauri::PhysicalPosition::new(pos.x, pos.y + tam.height as i32 - alt_px));
    let _ = j.set_ignore_cursor_events(true);
    let _ = j.show();
    let h = hwnd_de(&j);
    DOCK_HWND.store(h, std::sync::atomic::Ordering::SeqCst);
    dock::barra(true);
    // com o dock se escondendo sozinho (altura 0) não há espaço reservado: as janelas usam a tela inteira
    dock::reservar(h, [pos.x, pos.y, tam.width as i32, tam.height as i32], (altura * esc).round() as i32, altura > 0.0);
    // depois de reservar o espaço, volta a janela para a borda de baixo e fica de olho
    let lugar = (pos.x, pos.y + tam.height as i32 - alt_px, tam.width, alt_px as u32);
    if let Ok(mut l) = DOCK_LUGAR.lock() {
        *l = Some(lugar);
    }
    let _ = j.set_size(tauri::PhysicalSize::new(lugar.2, lugar.3));
    let _ = j.set_position(tauri::PhysicalPosition::new(lugar.0, lugar.1));
    vigiar_dock(app.clone());
    Ok(())
}

#[tauri::command]
async fn dock_janelas() -> Vec<dock::Janela> {
    tauri::async_runtime::spawn_blocking(dock::janelas).await.unwrap_or_default()
}
#[tauri::command]
async fn dock_icone(id: String, tam: Option<i32>) -> Option<String> {
    tauri::async_runtime::spawn_blocking(move || dock::icone(&id, tam.unwrap_or(128))).await.ok().flatten()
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
fn dock_tela_cheia() -> bool {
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
    /// retângulo visível da janela, em px lógicos a partir do canto do monitor principal
    x: f64,
    y: f64,
    w: f64,
    h: f64,
}

/// foto da janela para a animação de minimizar (some para dentro do ícone do dock)
#[tauri::command]
async fn dock_foto_janela(app: AppHandle, hwnd: isize) -> Option<FotoJanela> {
    let mon = app.primary_monitor().ok().flatten()?;
    let (pos, esc) = (*mon.position(), mon.scale_factor());
    let (img, r) = tauri::async_runtime::spawn_blocking(move || dock::foto_janela(hwnd, 1100)).await.ok().flatten()?;
    Some(FotoJanela { img, x: (r[0] - pos.x) as f64 / esc, y: (r[1] - pos.y) as f64 / esc, w: r[2] as f64 / esc, h: r[3] as f64 / esc })
}

/// minimiza ou restaura sem a animação do Windows (a do JetPeeky toca no lugar)
#[tauri::command]
fn dock_sem_anim(hwnd: isize, minimizar: bool) {
    dock::sem_anim(hwnd, minimizar);
}

/// toca a animação das janelas numa camada transparente por cima de tudo (não pega cliques)
#[tauri::command]
async fn dock_anim(app: AppHandle, dados: serde_json::Value) -> Result<(), String> {
    let mon = app.primary_monitor().map_err(|e| e.to_string())?.ok_or("sem monitor")?;
    let (pos, tam) = (*mon.position(), *mon.size());
    let j = match app.get_webview_window("anim") {
        Some(j) => j,
        None => {
            let j = WebviewWindowBuilder::new(&app, "anim", WebviewUrl::App("anim.html".into()))
                .title("JetPeeky Animação")
                .transparent(true)
                .decorations(false)
                .always_on_top(true)
                .skip_taskbar(true)
                .resizable(false)
                .shadow(false)
                .focused(false)
                .visible(false)
                .build()
                .map_err(|e| e.to_string())?;
            let _ = j.set_ignore_cursor_events(true);
            // a página precisa de um instante para começar a ouvir
            tokio_sleep(350).await;
            j
        }
    };
    let _ = j.set_size(tam);
    let _ = j.set_position(pos);
    let _ = j.show();
    let _ = app.emit_to("anim", "genie", dados);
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
    let mon = app.primary_monitor().map_err(|e| e.to_string())?.ok_or("sem monitor")?;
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
            .map_err(|e| e.to_string())?,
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
        .invoke_handler(tauri::generate_handler![sessao_ler, sessao_salvar, sessao_apagar, abrir_setup, midia_controle, ilha_area, abrir_ajustes, midia_abrir, ilha_extra, ilha_extras_fechar, abrir_notif_windows, notif_baloes, cursor_pos, midia_nivel, ext_versao, ext_procurar, ext_escolher, ext_atualizar, salvar_print, dock_ligar, dock_janelas, dock_icone, dock_fixados, dock_apps, dock_focar, dock_minimizar, dock_fechar, dock_abrir, dock_atalho, dock_launchpad, dock_tela_cheia, dock_tecla_win, dock_foto_janela, dock_sem_anim, dock_anim])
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
                let h = DOCK_HWND.swap(0, std::sync::atomic::Ordering::SeqCst);
                if h != 0 {
                    dock::reservar(h, [0; 4], 0, false);
                }
                dock::barra(false);
            }
        });
}
