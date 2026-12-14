use tauri::{
    menu::{Menu, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewUrl, WebviewWindowBuilder,
};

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
        .title("Ilha Redes MG — configuração")
        .inner_size(900.0, 640.0)
        .min_inner_size(760.0, 580.0)
        .background_color(tauri::window::Color(12, 13, 16, 255))
        .theme(Some(tauri::Theme::Dark))
        .center()
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn avisar(app: &AppHandle, oque: &str) {
    if let Some(w) = app.get_webview_window("ilha") {
        let _ = w.show();
    }
    let _ = app.emit_to("ilha", "bandeja", oque.to_string());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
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
        .invoke_handler(tauri::generate_handler![sessao_ler, sessao_salvar, sessao_apagar, abrir_setup])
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
                .tooltip("Ilha Redes MG")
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
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("não foi possível iniciar a ilha");
}
