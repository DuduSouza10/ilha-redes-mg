import { emit } from "@tauri-apps/api/event";
import { supabase } from "../redes/cliente";
import { PADRAO, lerCfg, gravarCfg, lerIconesDock, gravarIconesDock, lerOcultosLp, gravarOcultosLp, type Cfg } from "./config";

/* Configurações do JetPeeky guardadas na conta do Redes, para valerem em qualquer PC: aparência, widgets, player,
   dock, barra de menus, ícones trocados e apps tirados do Launchpad.
   Cada PC escolhe: usar as da conta (o que muda aqui vai para os outros PCs, e vale a versão mais nova) ou ter as
   suas próprias (nada sai nem chega). Ao trocar, as que saem ficam guardadas, e dá para voltar para elas.
   Os apps fixos do dock ficam sempre só neste PC (cada PC tem os seus programas e caminhos). */

/** o que é de cada PC e nunca vai para a conta: telas, pasta da extensão e o "não perturbe" do momento */
const SO_DO_PC: (keyof Cfg)[] = ["configurado", "monitor", "dockTela", "menuTela", "extAuto", "extPasta", "naoPerturbe", "menuAuto"];
const CAMPOS = (Object.keys(PADRAO) as (keyof Cfg)[]).filter((k) => !SO_DO_PC.includes(k));
/** v 1: só o dock; v 2: todas as configurações (continuam em "dock", para as versões antigas lerem) */
type Prefs = { v: number; em: number; pc?: string; icones: Record<string, string>; lpOcultos: string[]; dock: Partial<Cfg> };
export type Modo = "conta" | "pc";

const ler = (k: string) => localStorage.getItem(k);
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); return true; } catch { return false; } };
const emLocal = () => Number(ler("jp-prefs-em") || 0);
const marcar = (em: number) => guardar("jp-prefs-em", String(em));
/** o que este PC escolheu; null = ainda não escolheu */
export const modoConta = (): Modo | null => { const m = ler("jp-prefs-modo"); return m === "conta" || m === "pc" ? m : null; };
const definirModo = (m: Modo) => guardar("jp-prefs-modo", m);
/** tem configurações só deste PC guardadas de antes */
export const temGuardadasDoPc = () => !!ler("jp-prefs-pc");
function idDoPc() {
  let id = ler("jp-pc-id");
  if (!id) { id = crypto.randomUUID(); guardar("jp-pc-id", id); }
  return id;
}
/** outra pessoa entrou neste PC: a escolha e as configurações guardadas eram da anterior */
function conferirDono(usuario: string) {
  const d = ler("jp-prefs-dono");
  if (d === usuario) return;
  if (d) for (const k of ["jp-prefs-em", "jp-prefs-modo", "jp-prefs-pc"]) localStorage.removeItem(k);
  guardar("jp-prefs-dono", usuario);
}

function coletar(em: number): Prefs {
  const c = lerCfg();
  const dock: Partial<Cfg> = {};
  for (const k of CAMPOS) (dock as Record<string, unknown>)[k] = c[k];
  return { v: 2, em, pc: idDoPc(), icones: lerIconesDock(), lpOcultos: lerOcultosLp(), dock };
}
async function aplicar(p: Prefs) {
  gravarIconesDock(p.icones ?? {});
  gravarOcultosLp(p.lpOcultos ?? []);
  const c = lerCfg();
  for (const k of CAMPOS) if (p.dock && k in p.dock) (c as Record<string, unknown>)[k] = (p.dock as Record<string, unknown>)[k];
  gravarCfg(c);
  await Promise.all([emit("dock-icones"), emit("lp-ocultos"), emit("cfg", { recarregar: true }), emit("conta-mudou")].map((x) => x.catch(() => {})));
}
/** o que está na conta; null = nada ainda; "erro" = sem internet ou sem sessão */
async function lerConta(): Promise<Prefs | null | "erro"> {
  try {
    const { data, error } = await supabase.rpc("jetpeeky_prefs_ler");
    if (error) return "erro";
    const p = data as Prefs | null;
    return p && typeof p === "object" && p.em ? p : null;
  } catch { return "erro"; }
}
async function enviar(): Promise<boolean> {
  if (modoConta() !== "conta") return false;
  try {
    const { data, error } = await supabase.rpc("jetpeeky_prefs_salvar", { p_dados: coletar(emLocal()) });
    return !error && !!(data as { ok?: boolean } | null)?.ok;
  } catch { return false; } // sem internet: vai na próxima mudança ou na próxima conferida
}

let enviarT = 0;
/** algo mudou aqui: guarda na conta daqui a pouco (se este PC usa as da conta) */
export function mudouAqui() {
  if (modoConta() !== "conta") return;
  marcar(Date.now());
  clearTimeout(enviarT);
  enviarT = window.setTimeout(enviar, 1500);
}
/** o mesmo, sem esperar (a janela vai fechar) */
export async function mudouAquiJa() {
  if (modoConta() !== "conta") return;
  marcar(Date.now());
  await enviar();
}

/** este PC ainda não escolheu e a conta tem configurações vindas de outro PC */
const temQueEscolher = (p: Prefs) => !modoConta() && (p.v >= 2 ? p.pc !== idDoPc() : !emLocal());
export async function precisaEscolher(usuario: string): Promise<boolean> {
  conferirDono(usuario);
  if (modoConta()) return false;
  const p = await lerConta();
  return !!p && p !== "erro" && temQueEscolher(p);
}

/** traz da conta o que for mais novo que o daqui (ao abrir e de tempos em tempos) */
export async function trazerDaConta(usuario: string): Promise<"mudou" | "igual" | "perguntar"> {
  conferirDono(usuario);
  if (modoConta() === "pc") return "igual";
  const p = await lerConta();
  if (p === "erro" || modoConta() === "pc") return "igual";
  if (!p) {
    // a conta ainda não tem nada: sobe o que este PC tem
    definirModo("conta");
    if (!emLocal()) marcar(Date.now());
    await enviar();
    return "igual";
  }
  if (temQueEscolher(p)) return "perguntar";
  definirModo("conta");
  if (p.em <= emLocal()) {
    if (p.em < emLocal() || p.v < 2) await enviar(); // este PC tem coisa mais nova (ou mais completa) que a conta
    return "igual";
  }
  await aplicar(p);
  marcar(p.em);
  if (p.v < 2) await enviar(); // veio de uma versão antiga, só com o dock: completa com o resto
  return "mudou";
}

/** passa este PC para as configurações da conta; as que estavam aqui ficam guardadas */
export async function usarDaConta(): Promise<string | null> {
  const p = await lerConta();
  if (p === "erro") return "Sem conexão com o Redes. Tente de novo.";
  if (modoConta() !== "conta" && !guardar("jp-prefs-pc", JSON.stringify(coletar(Date.now())))) return "Não consegui guardar as configurações deste PC, então não troquei.";
  if (!p) { marcar(Date.now()); definirModo("conta"); await enviar(); return null; }
  await aplicar(p);
  marcar(p.em);
  definirModo("conta");
  if (p.v < 2) await enviar();
  return null;
}
/** este PC passa a ter as suas próprias; as da conta ficam como estão, para voltar depois */
export async function usarDestePc(): Promise<string | null> {
  if (modoConta() === "conta") {
    // garante que a última mudança feita aqui está na conta antes de separar
    const p = await lerConta();
    if (p === "erro") return "Sem conexão com o Redes. Tente de novo.";
    if (!p || p.em <= emLocal()) { marcar(Date.now()); if (!(await enviar())) return "Não consegui salvar na conta agora. Tente de novo."; }
  }
  definirModo("pc");
  try { const g = JSON.parse(ler("jp-prefs-pc") || "null") as Prefs | null; if (g) await aplicar(g); } catch { /* guardado inválido: fica com as atuais */ }
  localStorage.removeItem("jp-prefs-pc");
  await emit("conta-mudou").catch(() => {});
  return null;
}

/** retrato do que vai para a conta (para perceber quando algo mudou aqui, venha de onde vier) */
export function assinatura() {
  const p = coletar(0);
  return JSON.stringify([p.icones, p.lpOcultos, p.dock]);
}
