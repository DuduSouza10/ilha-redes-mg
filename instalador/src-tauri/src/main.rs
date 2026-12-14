#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{env, fs, path::PathBuf, process::Command};
use tauri::AppHandle;

const PACOTE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.exe"));
const EXE: &str = "ilha-redes-mg.exe";

/// pasta onde o instalador padrão coloca a ilha (instalação por usuário)
fn pasta() -> PathBuf {
    PathBuf::from(env::var("LOCALAPPDATA").unwrap_or_default()).join("Ilha Redes MG")
}

fn sem_janela(c: &mut Command) -> &mut Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    c
}

#[derive(serde::Serialize)]
struct Info {
    versao: &'static str,
    instalado: bool,
    pacote: bool,
}

#[tauri::command]
fn info() -> Info {
    Info { versao: env!("CARGO_PKG_VERSION"), instalado: pasta().join(EXE).exists(), pacote: !PACOTE.is_empty() }
}

/// grava o instalador padrão numa pasta temporária e roda em silêncio (/S).
/// /NS pula o atalho na área de trabalho.
#[tauri::command]
async fn instalar(atalho: bool) -> Result<(), String> {
    if PACOTE.is_empty() {
        return Err("Este instalador foi gerado sem o pacote da ilha.".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        // se a ilha estiver aberta, fecha antes de trocar os arquivos
        let _ = sem_janela(Command::new("taskkill").args(["/IM", EXE, "/F"])).status();
        let tmp = env::temp_dir().join(format!("ilha-redes-mg-setup-{}.exe", env!("CARGO_PKG_VERSION")));
        fs::write(&tmp, PACOTE).map_err(|e| format!("Não consegui preparar os arquivos ({e})."))?;
        let mut cmd = Command::new(&tmp);
        cmd.arg("/S");
        if !atalho {
            cmd.arg("/NS");
        }
        let st = sem_janela(&mut cmd).status().map_err(|e| format!("Não consegui iniciar a instalação ({e})."))?;
        let _ = fs::remove_file(&tmp);
        if st.success() && pasta().join(EXE).exists() {
            Ok(())
        } else {
            Err(format!("A instalação parou (código {}).", st.code().unwrap_or(-1)))
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// abre a ilha instalada e fecha o instalador
#[tauri::command]
fn abrir(app: AppHandle) {
    let _ = Command::new(pasta().join(EXE)).spawn();
    app.exit(0);
}

fn main() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![info, instalar, abrir])
        .run(tauri::generate_context!())
        .expect("não foi possível abrir o instalador");
}
