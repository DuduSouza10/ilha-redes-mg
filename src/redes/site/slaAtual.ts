import type { Base } from "./types";
import { chaveRede, ehPA } from "./sla";

/* SLA Atual = JMS › Indicadores de Negócios › Status da assinatura dos pacotes › "Progresso assinado de hoje"
   (bus_signprogress_total, Regional MG, uma linha por base de entrega e turno).
   Contas, iguais às do quadro do JMS:
     a entregar (Deve ser assinado)  = needSignCount
     assinados no prazo (Assinado)   = signOnTimeCount
     não assinados                   = a entregar − assinados = problema do cliente + outros problemas + sem problema registrado
     SLA                             = assinados ÷ a entregar
     com contato                     = assinados + problema do cliente (signContactCount)
   O banco guarda só o dia de hoje (cada leitura fica para a curva do dia) e zera à meia-noite. */

export const CAMPOS_AT = ["a_entregar", "no_prazo", "atraso", "contato", "prob_cliente", "prob_outros", "sem_problema", "entregadores"] as const;
export type CampoAT = (typeof CAMPOS_AT)[number];
/** a_ent: pacotes a entregar só das linhas (base + turno) que têm entregador — é o que o JMS divide pelos entregadores */
export type SomaAT = Record<CampoAT, number> & { a_ent?: number };

/** uma linha do JMS (base + turno) */
export type LinhaJmsAT = SomaAT & {
  /** dia da linha no JMS (num período vem uma linha por dia) */
  dia?: string | null;
  codigo: string; turno: string; rede: string; rede_chave?: string; centro: string | null; centro_codigo: string | null;
  rodada: string | null; prazo: string | null; media: number | null; dados?: Record<string, unknown> | null;
};
export type MetaAT = {
  dia: string; carga: number; concluido_em: string; atualizado_jms: string | null; origem: "auto" | "manual"; usuario_nome: string | null;
  linhas: number; jms_total: number | null; segundos: number | null; status: "ok" | "parcial"; aviso: string | null;
};
export type PontoCurva = SomaAT & { carga: number; em: string };

export const vaziaAT = (): SomaAT => ({ a_entregar: 0, no_prazo: 0, atraso: 0, contato: 0, prob_cliente: 0, prob_outros: 0, sem_problema: 0, entregadores: 0 });
export function somarAT<S extends SomaAT>(alvo: S, l: SomaAT) {
  for (const c of CAMPOS_AT) alvo[c] += Number(l[c]) || 0;
  alvo.a_ent = (alvo.a_ent ?? 0) + (l.a_ent != null ? Number(l.a_ent) || 0 : (Number(l.entregadores) || 0) > 0 ? Number(l.a_entregar) || 0 : 0);
  return alvo;
}
export const totalAT = (ls: SomaAT[]) => ls.reduce((a, l) => somarAT(a, l), vaziaAT());

export const naoAssinados = (s: SomaAT) => s.prob_cliente + s.prob_outros + s.sem_problema;
const taxa = (n: number, d: number) => (d ? (n / d) * 100 : null);
/** SLA (Status da assinatura dos pacotes do JMS) */
export const slaAT = (s: SomaAT) => taxa(s.no_prazo, s.a_entregar);
export const contatoAT = (s: SomaAT) => taxa(s.contato, s.a_entregar);
export const naoAT = (s: SomaAT) => taxa(naoAssinados(s), s.a_entregar);
/** pacotes por entregador, como no JMS: só os pacotes dos turnos que têm entregador */
export const mediaAT = (s: SomaAT) => (s.entregadores ? (s.a_ent ?? s.a_entregar) / s.entregadores : null);

/** os motivos dos não assinados, na ordem do JMS */
export const MOTIVOS_AT = [
  { id: "prob_cliente", rotulo: "Problema do cliente", desc: "Não assinados com problema do cliente registrado (ex.: ausente, recusou)", cls: "at-cli" },
  { id: "prob_outros", rotulo: "Outros problemas", desc: "Não assinados com outro tipo de problema registrado", cls: "at-out" },
  { id: "sem_problema", rotulo: "Sem problema registrado", desc: "Não assinados e sem nenhum problema registrado", cls: "at-sem" },
] as const;
export type MotivoAT = (typeof MOTIVOS_AT)[number]["id"];

export type LinhaBaseAT = SomaAT & { chave: string; rede: string; base: Base | null; linhas: LinhaJmsAT[]; centros: string[]; turnos: string[] };
export type GrupoAT = SomaAT & { nome: string; bases: LinhaBaseAT[] };

/** junta as linhas do JMS por base (uma base pode ter mais de um turno) e liga ao Registro de bases */
export function montarAT(bases: Base[], linhas: LinhaJmsAT[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const m = new Map<string, LinhaBaseAT>();
  for (const l of linhas) {
    const chave = l.rede_chave || chaveRede(l.rede);
    // PA não entra no SLA
    const cad = porChave.get(chave);
    if (cad?.tipo === "PA" || (!cad && ehPA(l.rede))) continue;
    const x = m.get(chave) ?? { chave, rede: l.rede, base: porChave.get(chave) ?? null, ...vaziaAT(), linhas: [], centros: [], turnos: [] };
    somarAT(x, l);
    x.linhas.push(l);
    if (l.centro && !x.centros.includes(l.centro)) x.centros.push(l.centro);
    if (l.rodada && !x.turnos.includes(l.rodada)) x.turnos.push(l.rodada);
    m.set(chave, x);
  }
  return [...m.values()].sort((a, b) => b.a_entregar - a.a_entregar);
}

export function agruparAT(ls: LinhaBaseAT[], campo: "rm" | "supervisor" | "centro"): GrupoAT[] {
  const m = new Map<string, GrupoAT>();
  for (const l of ls) {
    const nome = (campo === "centro" ? l.centros.join(" / ") : (l.base?.[campo] ?? "")).trim();
    const k = nome.toLocaleLowerCase("pt-BR");
    const g = m.get(k) ?? { nome, ...vaziaAT(), bases: [] };
    somarAT(g, l);
    g.bases.push(l);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => naoAssinados(b) - naoAssinados(a));
}

export const fmtPctAT = (v: number | null, intl: string, casas = 2) => (v == null ? "—" : `${v.toLocaleString(intl, { minimumFractionDigits: casas, maximumFractionDigits: casas })}%`);

type SB = typeof import("./supabase").supabase;
const COLS = "codigo, turno, rede, rede_chave, centro, centro_codigo, rodada, prazo, entregadores, media, a_entregar, contato, no_prazo, atraso, prob_cliente, prob_outros, sem_problema";

/** a última leitura de hoje (se a de hoje ainda não existe, nada) */
export async function buscarAtual(sb: SB, comDados = false): Promise<{ meta: MetaAT | null; linhas: LinhaJmsAT[] }> {
  const { data: m, error: e1 } = await sb.from("sat_meta").select("*").eq("id", 1).maybeSingle();
  if (e1) throw e1;
  const meta = m as MetaAT | null;
  if (!meta?.carga) return { meta: null, linhas: [] };
  const linhas: LinhaJmsAT[] = [];
  for (let de = 0; de < 20000; de += 1000) {
    const { data, error } = await sb.from("sat_bases").select(comDados ? `${COLS}, dados` : COLS).eq("carga", meta.carga).order("codigo").range(de, de + 999);
    if (error) throw error;
    linhas.push(...((data ?? []) as unknown as LinhaJmsAT[]));
    if (!data || data.length < 1000) break;
  }
  return { meta, linhas: linhas.map((l) => ({ ...l, media: l.media == null ? null : Number(l.media) })) };
}

/** fechamento salvo dos dias de um período (dias anteriores a hoje); devolve as linhas e quais dias têm dados */
export async function buscarDiasAT(sb: SB, ini: string, fim: string): Promise<{ linhas: LinhaJmsAT[]; dias: Set<string> }> {
  const linhas: LinhaJmsAT[] = [];
  const cols = "dia, codigo, turno, rede, rede_chave, centro, centro_codigo, rodada, prazo, entregadores, media, a_entregar, contato, no_prazo, atraso, prob_cliente, prob_outros, sem_problema";
  for (let de = 0; de < 100000; de += 1000) {
    const { data, error } = await sb.from("sat_dias").select(cols).gte("dia", ini).lte("dia", fim).order("dia").order("codigo").order("turno").order("centro_codigo").range(de, de + 999);
    if (error) throw error;
    linhas.push(...((data ?? []) as unknown as LinhaJmsAT[]));
    if (!data || data.length < 1000) break;
  }
  const ls = linhas.map((l) => ({ ...l, media: l.media == null ? null : Number(l.media), centro_codigo: l.centro_codigo || null, dados: null }));
  return { linhas: ls, dias: new Set(ls.map((l) => String(l.dia))) };
}

/** a curva do dia (uma ponta por leitura), das bases escolhidas (null = todas) */
export async function buscarCurvaAT(sb: SB, chaves: string[] | null): Promise<PontoCurva[]> {
  const { data, error } = await sb.rpc("sat_curva", { p_chaves: chaves });
  if (error) throw error;
  return ((data ?? []) as Record<string, unknown>[]).map((r) => ({
    carga: Number(r.carga), em: String(r.em), entregadores: 0,
    ...Object.fromEntries(CAMPOS_AT.filter((c) => c !== "entregadores").map((c) => [c, Number(r[c]) || 0])),
  }) as PontoCurva);
}

/** leitura "só para mim" (fica neste navegador até voltar para os dados gerais) */
export type PresetAT = "hoje" | "ontem" | "7d" | "15d" | "30d" | "mes" | "periodo";
/** leitura feita só para quem pediu: hoje ou um período (ini/fim), lido na hora no JMS */
export type LocalAT = { em: number; dia: string; atualizado: string | null; total: number; completo: boolean; linhas: LinhaJmsAT[]; ini?: string; fim?: string; preset?: PresetAT;
  /** de onde veio o período: fechamento salvo no site (todos veem igual) ou leitura na hora no JMS (só quem pediu) */
  fonte?: "banco" | "jms" };

/** num período o JMS manda uma linha por dia: junta os dias de cada base + turno + SC (para as tabelas e o detalhe da base) */
export function juntarDiasAT(linhas: LinhaJmsAT[]): LinhaJmsAT[] {
  const m = new Map<string, LinhaJmsAT>();
  for (const l of linhas) {
    const k = `${l.codigo}|${l.turno}|${l.centro_codigo ?? ""}`;
    const x = m.get(k);
    if (!x) { m.set(k, { ...l, dia: null, dados: null, a_ent: (Number(l.entregadores) || 0) > 0 ? Number(l.a_entregar) || 0 : 0 }); continue; }
    somarAT(x, l);
  }
  for (const x of m.values()) x.media = x.entregadores ? Math.round(((x.a_ent ?? x.a_entregar) / x.entregadores) * 10) / 10 : null;
  return [...m.values()];
}
/** soma de cada dia (para o gráfico do período); só as bases das chaves, quando vierem */
export function porDiaAT(linhas: LinhaJmsAT[], chaves?: Set<string> | null) {
  const m = new Map<string, SomaAT>();
  for (const l of linhas) {
    if (!l.dia) continue;
    if (chaves && !chaves.has(l.rede_chave || chaveRede(l.rede))) continue;
    const x = m.get(l.dia) ?? vaziaAT();
    somarAT(x, l);
    m.set(l.dia, x);
  }
  return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([dia, s]) => ({ dia, s }));
}
const CHAVE_LOCAL = "rmg-sla-atual-local";
export function lerLocalAT(): LocalAT | null {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE_LOCAL) || "null") as LocalAT | null;
    const hoje = new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
    if (!l || l.dia !== hoje) { localStorage.removeItem(CHAVE_LOCAL); return null; }
    return l;
  } catch { return null; }
}
export function guardarLocalAT(l: LocalAT) { try { localStorage.setItem(CHAVE_LOCAL, JSON.stringify(l)); } catch { /* sem espaço: fica só na tela */ } }
export function apagarLocalAT() { try { localStorage.removeItem(CHAVE_LOCAL); } catch { /* ignora */ } }

/** nomes dos campos do JMS (Excel e detalhe da base) */
export const CAMPOS_JMS_AT: [string, string][] = [
  ["statTime", "Data"], ["deliverNetAgentName", "Regional"], ["deliverNetAgentCode", "Código da regional"], ["endCenterDisName", "SC destino / HUB"],
  ["endCenterDisCode", "Código do SC destino / HUB"], ["deliverNetName", "Base de entrega"], ["deliverNetCode", "Código da base de entrega"],
  ["staffNum", "Entregadores"], ["avgNum", "Média de pacotes por entregador"], ["shift_1", "Turno"], ["planSignTime", "Horário limite de entrega"],
  ["needSignCount", "A entregar"], ["signContactCount", "Com contato"], ["signContactRate", "Taxa com contato"], ["signOnTimeCount", "Assinados no prazo"],
  ["signOnTimeRate", "SLA"], ["signDelayCount", "Assinados com atraso"], ["signDelayRate", "Taxa de atraso"],
  ["noSignCustomProblemCount", "Não assinados: problema do cliente"], ["noSignOtherProblemCount", "Não assinados: outros problemas"],
  ["noSignNoProblemCount", "Não assinados: sem problema registrado"], ["noSignRate", "Taxa de não assinados"],
];
