#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::{env, fs, path::PathBuf, process::Command};
use tauri::AppHandle;

const PACOTE: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/payload.exe"));
const EXE: &str = "ilha-redes-mg.exe";

/// pasta onde o instalador padrão coloca a ilha (instalação por usuário)
fn pasta() -> PathBuf {
    PathBuf::from(env::var("LOCALAPPDATA").unwrap_or_default()).join("DYIS - MG")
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

/// Atualização automática: o próprio app baixa este instalador e o abre com /UPDATE (e /P, /R, /ARGS…).
/// Aí não aparece janela nenhuma: roda o pacote em silêncio com os mesmos parâmetros (trocando /P por /S),
/// e o pacote reabre o app sozinho no fim (/R).
fn atualizar_silencioso(args: &[String]) -> i32 {
    if PACOTE.is_empty() {
        return 1;
    }
    let tmp = env::temp_dir().join(format!("dyis-mg-atualizacao-{}.exe", env!("CARGO_PKG_VERSION")));
    if fs::write(&tmp, PACOTE).is_err() {
        return 2;
    }
    let mut cmd = Command::new(&tmp);
    let mut tem_s = false;
    for a in args {
        if a.eq_ignore_ascii_case("/P") || a.eq_ignore_ascii_case("/S") {
            if !tem_s {
                cmd.arg("/S");
                tem_s = true;
            }
        } else {
            cmd.arg(a);
        }
    }
    if !tem_s {
        cmd.arg("/S");
    }
    let codigo = sem_janela(&mut cmd).status().map(|s| s.code().unwrap_or(0)).unwrap_or(3);
    let _ = fs::remove_file(&tmp);
    codigo
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|a| a.eq_ignore_ascii_case("/UPDATE")) {
        std::process::exit(atualizar_silencioso(&args));
    }
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![info, instalar, abrir])
        .run(tauri::generate_context!())
        .expect("não foi possível abrir o instalador");
}
