import { supabase, pode } from "./cliente";
import type { Base, Perfil } from "./site/types";
import { hojeBR, somarDias, diasEntre } from "./site/sla";
import { buscarAtual, buscarCurvaAT, montarAT, slaAT, totalAT, type SomaAT } from "./site/slaAtual";
import { montarSM, totalSM, FAIXAS, type ResumoSM, type SomaSM } from "./site/semmov";
import { buscarEntregas, montarEN, totalEN, type SomaEN } from "./site/entregas";
import { buscarBacklog, montarBL, totalBL, retidosBL, PEDACOS_BL, somaVaziaBL, somarBL, type SomaBL } from "./site/backlog";
import { buscarColetasBanco, montarCO, somarCO, totalCO, type SomaCO } from "./site/coletas";
import { buscarRastreio, type Rastreio } from "./site/rastreio";

/* Lê os indicadores do Redes MG com as mesmas funções do site (pasta site/) e entrega
   para a ilha num formato só: uma linha por base, com a soma crua do indicador.
   Totais e grupos (RM, supervisor) são sempre calculados somando as linhas, nunca tirando média de %. */

export type Chave = "sla" | "semmov" | "entregas" | "backlog" | "coletas";
export const CHAVES: Chave[] = ["sla", "semmov", "entregas", "backlog", "coletas"];

export type Linha<S> = { nome: string; tipo: string; rm: string; sup: string; s: S };
export type Ind<S = any> = {
  key: Chave;
  nome: string;
  f: "pct" | "int";
  meta: number | null;
  /** true quando quanto maior, melhor */
  up: boolean;
  u: string;
  periodo: string;
  atualizado: string | null;
  linhas: Linha<S>[];
  val: (s: S) => number | null;
  soma: (ss: S[]) => S;
  serie: { rotulos: string[]; v: number[] } | null;
  faixas: { rotulos: string[]; de: (s: S) => number[] } | null;
};
export type Foto = {
  em: number;
  inds: Partial<Record<Chave, Ind>>;
  erros: Partial<Record<Chave, string>>;
  rastreio: Rastreio[] | null;
};

const und = (b: Base | null | undefined, nome: string) => ({ nome: b?.nome ?? nome, tipo: b?.tipo ?? "", rm: (b?.rm ?? "").trim(), sup: (b?.supervisor ?? "").trim() });
const hm = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

async function sla(bases: Base[]): Promise<Ind<SomaAT>> {
  const [atual, cfg, curva] = await Promise.all([
    buscarAtual(supabase),
    supabase.from("sla_config").select("meta").eq("id", 1).maybeSingle(),
    buscarCurvaAT(supabase, null).catch(() => []),
  ]);
  const ls = montarAT(bases, atual.linhas);
  const pts = curva.map((p) => ({ r: hm(p.em), v: slaAT(p) })).filter((p) => p.v != null) as { r: string; v: number }[];
  return {
    key: "sla", nome: "SLA atual", f: "pct", meta: cfg.data?.meta != null ? Number(cfg.data.meta) : null, up: true, u: "%",
    periodo: "Hoje", atualizado: atual.meta?.concluido_em ?? null,
    linhas: ls.map((l) => ({ ...und(l.base, l.rede), s: l })),
    val: slaAT, soma: totalAT,
    serie: pts.length > 1 ? { rotulos: pts.map((p) => p.r), v: pts.map((p) => p.v) } : null,
    faixas: null,
  };
}

async function semmov(bases: Base[]): Promise<Ind<SomaSM>> {
  const [r, c] = await Promise.all([
    supabase.from("semmov_resumo").select("*"),
    supabase.from("semmov_coletas").select("concluido_em").eq("atual", true).maybeSingle(),
  ]);
  if (r.error) throw r.error;
  const { linhas } = montarSM(bases, (r.data ?? []) as ResumoSM[]);
  return {
    key: "semmov", nome: "Sem movimentação", f: "int", meta: null, up: false, u: "pacotes",
    periodo: "Agora", atualizado: (c.data?.concluido_em as string | undefined) ?? null,
    linhas: linhas.map((l) => ({ ...und(l.base, l.base.nome), s: l })),
    val: (s) => s.total, soma: totalSM, serie: null,
    faixas: { rotulos: FAIXAS.map((f) => f.rotulo), de: (s) => FAIXAS.map((f) => s[f.k]) },
  };
}

function periodo7() { const fim = somarDias(hojeBR(), -1); return { ini: somarDias(fim, -6), fim }; }

async function entregas(bases: Base[]): Promise<Ind<SomaEN>> {
  const { ini, fim } = periodo7();
  const dados = await buscarEntregas(supabase, ini, fim);
  // PA e DC não contam nas entregas
  const ls = montarEN(bases, dados).linhas.filter((l) => l.base.tipo !== "PA" && l.base.tipo !== "DC");
  const dias = diasEntre(ini, fim);
  return {
    key: "entregas", nome: "Entregas", f: "int", meta: null, up: true, u: "entregas",
    periodo: "Últimos 7 dias", atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l })),
    val: (s) => s.entregues, soma: totalEN,
    serie: { rotulos: dias.map(dm), v: dias.map((d) => ls.reduce((a, l) => a + (l.dias.get(d)?.entregues ?? 0), 0)) },
    faixas: null,
  };
}

async function backlog(bases: Base[]): Promise<Ind<SomaBL>> {
  const { ini, fim } = periodo7();
  const dados = await buscarBacklog(supabase, ini, fim, "geral");
  const ls = montarBL(bases, dados).linhas;
  const dias = diasEntre(ini, fim);
  return {
    key: "backlog", nome: "Backlog geral", f: "int", meta: null, up: false, u: "retidos",
    periodo: "Últimos 7 dias", atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l })),
    val: retidosBL, soma: totalBL,
    serie: { rotulos: dias.map(dm), v: dias.map((d) => retidosBL(ls.reduce((a, l) => somarBL(a, l.dias.get(d) ?? somaVaziaBL()), somaVaziaBL()))) },
    faixas: { rotulos: PEDACOS_BL.map((p) => p.rotulo), de: (s) => PEDACOS_BL.map((p) => p.de(s)) },
  };
}

async function coletas(bases: Base[]): Promise<Ind<SomaCO>> {
  const { dias, pendentes } = await buscarColetasBanco(supabase);
  const ultimo = dias.reduce((a, d) => (d.dia > a ? d.dia : a), "");
  const ls = montarCO(bases, pendentes.filter((p) => p.dia === ultimo)).linhas;
  const ds = [...new Set(dias.map((d) => d.dia))].sort();
  const em = dias.filter((d) => d.dia === ultimo).map((d) => d.coletado_em).sort().pop() ?? null;
  return {
    key: "coletas", nome: "Coletas pendentes", f: "int", meta: null, up: false, u: "pedidos",
    periodo: ultimo === hojeBR() ? "Hoje" : ultimo ? dm(ultimo) : "—", atualizado: em,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l })),
    val: totalCO, soma: somarCO,
    serie: ds.length > 1 ? { rotulos: ds.map(dm), v: ds.map((d) => pendentes.filter((p) => p.dia === d).length) } : null,
    faixas: { rotulos: ["Dropoff", "Pickup"], de: (s) => [s.dropoff, s.pickup] },
  };
}

const LEITORES: Record<Chave, (b: Base[]) => Promise<Ind>> = { sla, semmov, entregas, backlog, coletas };

/** lê tudo o que a pessoa tem permissão de ver */
export async function lerFoto(perfil: Perfil, ativos: Chave[]): Promise<Foto> {
  const foto: Foto = { em: Date.now(), inds: {}, erros: {}, rastreio: null };
  const { data: bases, error } = await supabase.from("bases").select("*").order("nome");
  if (error) throw error;
  const b = (bases ?? []) as Base[];
  await Promise.all([
    ...ativos.filter((k) => pode(perfil, k)).map(async (k) => {
      try { foto.inds[k] = await LEITORES[k](b); } catch (e) { foto.erros[k] = e instanceof Error ? e.message : String(e); }
    }),
    pode(perfil, "rastreio") ? buscarRastreio(supabase).then((r) => { foto.rastreio = r; }).catch(() => { foto.rastreio = []; }) : Promise.resolve(),
  ]);
  return foto;
}

/* contas usadas pela ilha */
export const total = (i: Ind) => i.val(i.soma(i.linhas.map((l) => l.s)));
export function grupos(i: Ind, campo: "rm" | "sup") {
  const m = new Map<string, Linha<any>[]>();
  for (const l of i.linhas) { const n = l[campo] || "Sem " + (campo === "rm" ? "RM" : "supervisor"); m.set(n, [...(m.get(n) ?? []), l]); }
  return [...m.entries()].map(([nome, ls]) => ({ nome, v: i.val(i.soma(ls.map((l) => l.s))), n: ls.length }));
}
/** ranking sempre do maior para o menor */
export const desc = <T extends { v: number | null }>(a: T, b: T) => (b.v ?? -1) - (a.v ?? -1);
export const porBase = (i: Ind) => i.linhas.map((l) => ({ ...l, v: i.val(l.s) }));
