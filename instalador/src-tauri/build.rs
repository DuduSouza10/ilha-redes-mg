use std::{env, fs, path::PathBuf};

/// O instalador padrão (NSIS) da ilha vai embutido no binário.
/// No GitHub Actions a variável ILHA_PAYLOAD aponta para o setup.exe recém-gerado;
/// sem ela, entra um arquivo vazio e o botão Instalar avisa que falta o pacote.
fn main() {
    println!("cargo:rerun-if-env-changed=ILHA_PAYLOAD");
    let destino = PathBuf::from(env::var("OUT_DIR").unwrap()).join("payload.exe");
    match env::var("ILHA_PAYLOAD") {
        Ok(p) if !p.is_empty() => {
            println!("cargo:rerun-if-changed={p}");
            fs::copy(&p, &destino).expect("não achei o setup.exe indicado em ILHA_PAYLOAD");
        }
        _ => fs::write(&destino, []).unwrap(),
    }
    tauri_build::build()
}
