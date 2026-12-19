import { invoke } from "@tauri-apps/api/core";
import type { Cfg } from "./config";

/* O Arquivos é o explorador de arquivos no estilo do Finder que o Eduardo fez para o Windows. Quando ele está
   instalado neste PC, o primeiro ícone do dock, a pilha de Downloads, a Lixeira e os menus de pastas da barra
   de menus abrem nele (ele recebe a pasta a abrir como argumento). Sem ele, tudo abre no Explorador do Windows. */

let achado: Promise<string | null> | null = null;
function procurar(): Promise<string | null> {
  achado ??= (async () => {
    const la = await invoke<string | null>("dock_pasta", { qual: "localappdata" });
    if (!la) return null;
    const c = `${la}\\Programs\\Arquivos\\Arquivos.exe`;
    return (await invoke<boolean>("existe", { caminho: c })) ? c : null;
  })().catch(() => null);
  return achado;
}

/** caminho do Arquivos.exe, se ele estiver instalado e escolhido nos Ajustes */
export async function arquivos(cfg: Cfg): Promise<string | null> {
  return cfg.dockExplorador === "windows" ? null : procurar();
}

/** abre uma pasta (ou mostra um arquivo nela) no Arquivos ou, sem ele, no Explorador do Windows */
export async function abrirPasta(cfg: Cfg, caminho: string) {
  const a = await arquivos(cfg);
  if (a) return invoke("dock_abrir_com", { exe: a, arg: caminho }).catch(() => {});
  return invoke("dock_abrir", { id: caminho }).catch(() => {});
}

/** abre uma pasta do usuário (downloads, documentos, desktop, imagens, musicas, videos, home) */
export async function abrirPastaDe(cfg: Cfg, qual: string) {
  const p = await invoke<string | null>("dock_pasta", { qual }).catch(() => null);
  if (p) return abrirPasta(cfg, p);
}
