import { createClient } from "@supabase/supabase-js";
import { invoke } from "@tauri-apps/api/core";
import type { Perfil } from "./site/types";

/* Conexão com o Redes MG, do mesmo jeito que o site faz:
   login próprio (usuário + senha) pela função "entrar" do schema dados_mg, e a sessão
   vai em todo pedido no cabeçalho x-sessao. A chave abaixo é a publicável (pública por natureza):
   quem decide o que cada pessoa pode ver é o banco, pela sessão. */

export const SUPABASE_URL = "https://exqshkrnddeefxbuwtrw.supabase.co";
export const SUPABASE_KEY = "sb_publishable_9idPieXAEc2QhoGMTZOv_Q_52LPKlH4";

// A sessão fica no Gerenciador de Credenciais do Windows (comandos em src-tauri/src/lib.rs).
let token: string | null = null;
export async function carregarSessao(): Promise<string | null> {
  try { token = (await invoke<string | null>("sessao_ler")) ?? null; } catch { token = null; }
  return token;
}
async function guardarSessao(t: string) { token = t; try { await invoke("sessao_salvar", { token: t }); } catch { /* fica só na memória */ } }
async function apagarSessao() { token = null; try { await invoke("sessao_apagar"); } catch { /* nada a apagar */ } }

const comSessao: typeof fetch = (input, init) => {
  const headers = new Headers(init?.headers);
  if (token) headers.set("x-sessao", token);
  return fetch(input, { ...init, headers });
};

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, {
  db: { schema: "dados_mg" },
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: comSessao },
});

const MENSAGENS: Record<string, string> = {
  muitas_tentativas: "Muitas tentativas. Aguarde alguns minutos e tente de novo.",
  credenciais_invalidas: "Usuário ou senha incorretos.",
  bloqueado: "Acesso bloqueado. Fale com o Dev.",
  aguardando_aprovacao: "Sua conta ainda está aguardando a aprovação de um Dev.",
  sem_permissao: "Você não tem permissão para isso.",
};
const mensagem = (c: string) => MENSAGENS[c] ?? "Não foi possível entrar. Tente de novo.";

export type Resultado = { ok: true; perfil: Perfil } | { ok: false; erro: string };

export async function entrar(usuario: string, senha: string): Promise<Resultado> {
  const { data, error } = await supabase.rpc("entrar", { p_usuario: usuario.trim().toLowerCase(), p_senha: senha });
  if (error) return { ok: false, erro: "Sem conexão com o Redes MG. Confira a internet e tente de novo." };
  const r = data as { token?: string; perfil?: Perfil; erro?: string; pendente?: boolean };
  if (r?.erro) return { ok: false, erro: mensagem(r.erro) };
  if (r?.pendente) return { ok: false, erro: mensagem("aguardando_aprovacao") };
  if (!r?.token || !r.perfil) return { ok: false, erro: mensagem("") };
  await guardarSessao(r.token);
  return { ok: true, perfil: r.perfil };
}

/** perfil da sessão guardada; null quando ela expirou ou foi encerrada no site */
export async function eu(): Promise<Perfil | null | "offline"> {
  if (!token) await carregarSessao();
  if (!token) return null;
  const { data, error } = await supabase.rpc("eu");
  if (error) return "offline";
  if (!data) { await apagarSessao(); guardarPerfil(null); return null; }
  guardarPerfil(data as Perfil);
  return data as Perfil;
}

/* Último perfil lido. Quando o JetPeeky abre junto com o Windows a internet às vezes ainda não voltou:
   aí ele usa este perfil (cargo e permissões) e tenta de novo, em vez de ficar sem indicadores até reiniciar. */
export function perfilGuardado(): Perfil | null { try { return JSON.parse(localStorage.getItem("jp-perfil") || "null"); } catch { return null; } }
function guardarPerfil(p: Perfil | null) { try { if (p) localStorage.setItem("jp-perfil", JSON.stringify(p)); else localStorage.removeItem("jp-perfil"); } catch { /* sem espaço */ } }

/* Tempo real, do mesmo jeito que o site: o banco avisa no canal "dados-mg" o nome da tabela que mudou
   (fim de cada leitura dos indicadores, meta do SLA, bases, cargos…). Quem chama decide o que buscar de novo. */
let canal: ReturnType<typeof supabase.channel> | null = null;
export function aoVivo(fn: (tabela: string) => void) {
  if (canal) return;
  let ligou = false;
  canal = supabase
    .channel("dados-mg", { config: { broadcast: { self: true } } })
    .on("broadcast", { event: "mudou" }, ({ payload }) => fn(String((payload as { tabela?: string })?.tabela ?? "")))
    .subscribe((st) => {
      // a conexão caiu e voltou (PC suspenso, internet): os avisos desse meio-tempo se perderam, então lê tudo de novo
      if (st === "SUBSCRIBED") { if (ligou) fn("*"); ligou = true; }
      if (st === "CLOSED") { canal = null; setTimeout(() => { aoVivo(fn); fn("*"); }, 5000); }
    });
}
/** quando terminou a última leitura do SLA no Redes (uma linha só, bem leve) */
export async function ultimaLeituraSla(): Promise<string | null> {
  const { data, error } = await supabase.from("sat_meta").select("concluido_em").eq("id", 1).maybeSingle();
  return error ? null : ((data as { concluido_em?: string } | null)?.concluido_em ?? null);
}

export async function sair() {
  try { await supabase.rpc("sair"); } catch { /* sem internet: apaga só aqui */ }
  await apagarSessao();
  guardarPerfil(null);
}

/* Cada indicador da ilha usa a mesma permissão da página dele no site. */
export const PERM: Record<string, string> = {
  sla: "paginas.indicadores",
  semmov: "paginas.semmov",
  entregas: "paginas.entregas",
  backlog: "paginas.backlog",
  coletas: "paginas.coletas",
  rastreio: "paginas.rastreio",
};
export const pode = (p: Perfil | null, chave: string) => !!p && (p.dev || !!p.permissoes?.[PERM[chave]]);
