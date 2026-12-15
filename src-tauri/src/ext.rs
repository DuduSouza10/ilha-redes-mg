//! Mantém a extensão do Chrome "Redes MG — Coletor JMS" atualizada.
//! A extensão é instalada como pasta (modo do desenvolvedor) e o Chrome não deixa ela trocar os
//! próprios arquivos. O JetPeeky baixa o zip do site, extrai e copia por cima da pasta escolhida;
//! a extensão percebe os arquivos novos e se recarrega sozinha.
//! Download, extração e a janela de escolher pasta usam o PowerShell do próprio Windows (sem crates novos).

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
#[cfg(windows)]
use std::os::windows::process::CommandExt;

/// só aceita baixar do site do Redes
const SITE: &str = "https://redes-mg.vercel.app/";
/// nome que identifica a extensão no manifest.json (a pasta escolhida tem que ser ela)
const NOME: &str = "Coletor JMS";

fn ps(script: &str, sta: bool) -> Result<String, String> {
    let mut c = Command::new("powershell.exe");
    c.args(["-NoProfile", "-ExecutionPolicy", "Bypass"]);
    if sta {
        c.arg("-STA");
    } else {
        c.arg("-NonInteractive");
    }
    c.args(["-Command", &format!("[Console]::OutputEncoding=[Text.Encoding]::UTF8; {script}")]);
    #[cfg(windows)]
    c.creation_flags(0x0800_0000); // sem janela preta do console
    let o = c.output().map_err(|e| e.to_string())?;
    if !o.status.success() {
        let erro: String = String::from_utf8_lossy(&o.stderr).trim().chars().take(300).collect();
        return Err(if erro.is_empty() { "o PowerShell não conseguiu terminar".into() } else { erro });
    }
    Ok(String::from_utf8_lossy(&o.stdout).trim().to_string())
}

/// texto entre aspas simples para o PowerShell
fn q(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// versão da extensão que está na pasta (None se a pasta não for a extensão do Redes)
pub fn versao_da_pasta(p: &Path) -> Option<String> {
    let txt = fs::read_to_string(p.join("manifest.json")).ok()?;
    let v: serde_json::Value = serde_json::from_str(txt.trim_start_matches('\u{feff}')).ok()?;
    if !v.get("name")?.as_str()?.contains(NOME) {
        return None;
    }
    Some(v.get("version")?.as_str()?.to_string())
}

fn copiar(de: &Path, para: &Path) -> std::io::Result<()> {
    fs::create_dir_all(para)?;
    for e in fs::read_dir(de)? {
        let e = e?;
        let alvo = para.join(e.file_name());
        if e.file_type()?.is_dir() {
            copiar(&e.path(), &alvo)?;
        } else {
            fs::copy(e.path(), alvo)?;
        }
    }
    Ok(())
}

/// procura a pasta da extensão nos lugares de costume (Downloads, Área de Trabalho, Documentos, OneDrive)
pub fn procurar() -> Vec<String> {
    let Some(casa) = std::env::var_os("USERPROFILE").map(PathBuf::from) else { return vec![] };
    let mut raizes: Vec<PathBuf> = ["Downloads", "Desktop", "Documents", "Área de Trabalho", "Documentos"].iter().map(|n| casa.join(n)).collect();
    if let Ok(rd) = fs::read_dir(&casa) {
        for e in rd.flatten() {
            if e.file_name().to_string_lossy().starts_with("OneDrive") {
                let p = e.path();
                raizes.extend(["Desktop", "Documents", "Área de Trabalho", "Documentos", "Downloads"].iter().map(|n| p.join(n)));
                raizes.push(p);
            }
        }
    }
    raizes.push(casa.clone());
    let mut achadas: Vec<String> = vec![];
    let mut vistos = 0usize;
    fn andar(p: &Path, nivel: u32, achadas: &mut Vec<String>, vistos: &mut usize) {
        if *vistos > 40_000 || nivel > 4 {
            return;
        }
        *vistos += 1;
        if versao_da_pasta(p).is_some() {
            let s = p.to_string_lossy().to_string();
            if !achadas.contains(&s) {
                achadas.push(s);
            }
            return;
        }
        let Ok(rd) = fs::read_dir(p) else { return };
        for e in rd.flatten() {
            let nome = e.file_name().to_string_lossy().to_lowercase();
            if nome.starts_with('.') || ["node_modules", "appdata", "$recycle.bin", "windows", "program files"].contains(&nome.as_str()) {
                continue;
            }
            if e.file_type().map(|t| t.is_dir()).unwrap_or(false) {
                andar(&e.path(), nivel + 1, achadas, vistos);
            }
        }
    }
    for r in raizes {
        // a pasta do usuário só no primeiro nível (as de baixo já foram)
        let nivel = if r == casa { 3 } else { 0 };
        andar(&r, nivel, &mut achadas, &mut vistos);
    }
    achadas
}

/// janela do Windows para escolher a pasta
pub fn escolher() -> Result<Option<String>, String> {
    let s = ps(
        "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; \
         $d.Description = 'Escolha a pasta redes-mg-coletor (a da extensão do Chrome)'; $d.ShowNewFolderButton = $false; \
         $f = New-Object System.Windows.Forms.Form -Property @{TopMost=$true; ShowInTaskbar=$false; WindowState='Minimized'}; \
         if ($d.ShowDialog($f) -eq 'OK') { $d.SelectedPath }",
        true,
    )?;
    Ok(if s.is_empty() { None } else { Some(s) })
}

/// baixa o zip do site, extrai e copia por cima da pasta; devolve a versão nova
pub fn atualizar(pasta: &str, url: &str) -> Result<String, String> {
    if !url.starts_with(SITE) || !url.split('?').next().unwrap_or("").ends_with(".zip") {
        return Err("endereço inválido".into());
    }
    let alvo = PathBuf::from(pasta);
    if versao_da_pasta(&alvo).is_none() {
        return Err("a pasta escolhida não é a da extensão".into());
    }
    let tmp = std::env::temp_dir().join(format!("jetpeeky-ext-{}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)));
    fs::create_dir_all(&tmp).map_err(|e| e.to_string())?;
    let zip = tmp.join("extensao.zip");
    let dest = tmp.join("x");
    let r = (|| {
        ps(&format!(
            "$ProgressPreference='SilentlyContinue'; [Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12; \
             Invoke-WebRequest -UseBasicParsing -Uri {} -OutFile {}; Expand-Archive -LiteralPath {} -DestinationPath {} -Force",
            q(url), q(&zip.to_string_lossy()), q(&zip.to_string_lossy()), q(&dest.to_string_lossy())
        ), false)?;
        // o zip tem a pasta redes-mg-coletor dentro
        let origem = if versao_da_pasta(&dest.join("redes-mg-coletor")).is_some() { dest.join("redes-mg-coletor") } else { dest.clone() };
        let nova = versao_da_pasta(&origem).ok_or("o arquivo baixado não é a extensão")?;
        copiar(&origem, &alvo).map_err(|e| format!("não deu para copiar os arquivos: {e}"))?;
        Ok::<String, String>(nova)
    })();
    let _ = fs::remove_dir_all(&tmp);
    r
}
