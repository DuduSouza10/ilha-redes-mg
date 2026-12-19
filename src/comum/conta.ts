import { emit } from "@tauri-apps/api/event";
import { supabase } from "../redes/cliente";
import { lerCfg, gravarCfg, lerIconesDock, gravarIconesDock, lerOcultosLp, gravarOcultosLp, type Cfg } from "./config";

/* Preferências do JetPeeky guardadas na conta do Redes, para valerem em qualquer PC:
   os ícones trocados, os apps tirados do Launchpad e os ajustes do dock.
   Os apps fixos do dock ficam só neste PC (cada PC tem os seus programas e caminhos).
   Vale a versão mais nova: quem mudou por último, aqui ou em outro PC. */

const CAMPOS_DOCK = ["dockTema", "dockTam", "dockZoom", "dockZoomMax", "dockAuto", "dockReserva", "dockTeclaWin", "dockLado", "dockIntel", "dockExplorador", "menuOn", "menuReserva", "menuAuto"] as const;
type Prefs = { v: 1; em: number; icones: Record<string, string>; lpOcultos: string[]; dock: Partial<Cfg> };

const emLocal = () => Number(localStorage.getItem("jp-prefs-em") || 0);
const marcar = (em: number) => { try { localStorage.setItem("jp-prefs-em", String(em)); } catch { /* sem espaço */ } };

function coletar(em: number): Prefs {
  const c = lerCfg();
  const dock: Partial<Cfg> = {};
  for (const k of CAMPOS_DOCK) (dock as Record<string, unknown>)[k] = c[k];
  return { v: 1, em, icones: lerIconesDock(), lpOcultos: lerOcultosLp(), dock };
}

let enviarT = 0;
/** algo mudou aqui (ícone, Launchpad, ajustes do dock): guarda na conta daqui a pouco */
export function mudouAqui() {
  marcar(Date.now());
  clearTimeout(enviarT);
  enviarT = window.setTimeout(enviar, 1500);
}
async function enviar() {
  try { await supabase.rpc("jetpeeky_prefs_salvar", { p_dados: coletar(emLocal()) }); } catch { /* sem internet: vai na próxima mudança ou na próxima conferida */ }
}

/** traz da conta o que for mais novo que o daqui (ao abrir e de tempos em tempos); devolve true se mudou algo */
export async function trazerDaConta(): Promise<boolean> {
  const { data, error } = await supabase.rpc("jetpeeky_prefs_ler");
  if (error) return false;
  const p = data as Prefs | null;
  if (!p || typeof p !== "object" || !p.em) {
    // a conta ainda não tem nada: sobe o que este PC tem (ícones trocados, Launchpad, ajustes do dock)
    if (!emLocal()) marcar(Date.now());
    await enviar();
    return false;
  }
  if (p.em <= emLocal()) {
    if (p.em < emLocal()) await enviar(); // este PC tem coisa mais nova que a conta
    return false;
  }
  gravarIconesDock(p.icones ?? {});
  gravarOcultosLp(p.lpOcultos ?? []);
  const c = lerCfg();
  for (const k of CAMPOS_DOCK) if (p.dock && k in p.dock) (c as Record<string, unknown>)[k] = (p.dock as Record<string, unknown>)[k];
  gravarCfg(c);
  marcar(p.em);
  await Promise.all([emit("dock-icones"), emit("lp-ocultos"), emit("cfg", { recarregar: false })].map((x) => x.catch(() => {})));
  return true;
}

/** retrato do que vai para a conta (para perceber quando algo mudou aqui, venha de onde vier) */
export function assinatura() {
  const p = coletar(0);
  return JSON.stringify([p.icones, p.lpOcultos, p.dock]);
}
