import { supabase, pode } from "./cliente";
import type { Base, Perfil } from "./site/types";
import { hojeBR, somarDias, diasEntre } from "./site/sla";
import { buscarAtual, buscarCurvaAT, buscarDiasAT, juntarDiasAT, porDiaAT, montarAT, slaAT, totalAT, type SomaAT, type LinhaJmsAT } from "./site/slaAtual";
import { montarSM, totalSM, type ResumoSM, type SomaSM, type DiaSM } from "./site/semmov";
import { buscarEntregas, montarEN, totalEN, somaVaziaEN, type SomaEN } from "./site/entregas";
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
  /** aviso para quem olha (ex.: leitura incompleta) */
  aviso?: string;
  linhas: Linha<S>[];
  val: (s: S) => number | null;
  soma: (ss: S[]) => S;
  serie: { rotulos: string[]; v: number[] } | null;
  /** curva do dia só de algumas linhas (ex.: as bases de uma RM), quando o indicador sabe montar */
  curvaDe?: (linhas: Linha<S>[]) => Promise<{ rotulos: string[]; v: number[] } | null>;
  faixas: { rotulos: string[]; de: (s: S) => number[] } | null;
};
export type Foto = {
  em: number;
  inds: Partial<Record<Chave, Ind>>;
  erros: Partial<Record<Chave, string>>;
  rastreio: Rastreio[] | null;
  /** dia consultado (null = hoje, ao vivo) */
  dia?: string | null;
};

const und = (b: Base | null | undefined, nome: string) => ({ nome: b?.nome ?? nome, tipo: b?.tipo ?? "", rm: (b?.rm ?? "").trim(), sup: (b?.supervisor ?? "").trim() });
const hm = (iso: string) => new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const dm = (dia: string) => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/* SLA: a mesma conta do site (página SLA Atual): entram todas as unidades que vêm do JMS, menos as PAs,
   inclusive as que não estão no Registro de bases (como o CGE). Essas contam no total de Minas Gerais,
   mas não nos grupos de RM e supervisor. Mudou a regra no site? Muda aqui também. */

async function sla(bases: Base[]): Promise<Ind<SomaAT>> {
  const [atual, cfg] = await Promise.all([
    buscarAtual(supabase),
    supabase.from("sla_config").select("meta").eq("id", 1).maybeSingle(),
  ]);
  // Proteção: se a leitura atual veio com bem menos bases que as anteriores (ex.: alguém atualizou com um
  // acesso do JMS que só enxerga a própria base), usa a última leitura completa do histórico de hoje.
  let linhasJms = atual.linhas, periodo = "Hoje", atualizado = atual.meta?.concluido_em ?? null, aviso: string | undefined;
  if (atual.linhas.length < 50) {
    const horaBR = +new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", hour12: false }).format(new Date());
    const { data: h } = await supabase.from("sat_hist").select("hora, rede_chave, a_entregar, no_prazo, contato, prob_cliente, prob_outros, sem_problema")
      .eq("dia", hojeBR()).gte("hora", Math.max(0, horaBR - 4)).order("hora", { ascending: false }).limit(1000);
    const porHora = new Map<number, any[]>();
    for (const r of (h ?? []) as any[]) porHora.set(r.hora, [...(porHora.get(r.hora) ?? []), r]);
    const boa = [...porHora.entries()].sort((a, b) => b[0] - a[0]).find(([, rs]) => rs.length >= Math.max(5, atual.linhas.length * 3));
    if (boa) {
      const [hora, rs] = boa;
      linhasJms = rs.map((r) => ({
        codigo: r.rede_chave, turno: "", rede: r.rede_chave, rede_chave: r.rede_chave, centro: null, centro_codigo: null, rodada: null, prazo: null, media: null,
        entregadores: 0, atraso: 0, a_entregar: +r.a_entregar || 0, no_prazo: +r.no_prazo || 0, contato: +r.contato || 0,
        prob_cliente: +r.prob_cliente || 0, prob_outros: +r.prob_outros || 0, sem_problema: +r.sem_problema || 0,
      })) as LinhaJmsAT[];
      periodo = `Hoje · leitura das ${hora}h`;
      atualizado = null;
      const quem = atual.meta?.usuario_nome ? ` (${atual.meta.usuario_nome.split(" ")[0]})` : "";
      aviso = `A última leitura do Redes${quem} veio com só ${atual.linhas.length} base${atual.linhas.length === 1 ? "" : "s"}. Mostrando a última completa, das ${hora}h, com ${rs.length} bases.`;
    }
  }
  const ls = montarAT(bases, linhasJms);
  // a curva do dia com as mesmas unidades do número de agora
  const curva = await buscarCurvaAT(supabase, ls.map((l) => l.chave)).catch(() => []);
  const pts = curva.map((p) => ({ r: hm(p.em), v: slaAT(p) })).filter((p) => p.v != null) as { r: string; v: number }[];
  return {
    key: "sla", nome: "SLA atual", f: "pct", meta: cfg.data?.meta != null ? Number(cfg.data.meta) : null, up: true, u: "%",
    periodo, atualizado, aviso,
    linhas: ls.map((l) => ({ ...und(l.base, l.rede), s: l })),
    val: slaAT, soma: totalAT,
    serie: pts.length > 1 ? { rotulos: pts.map((p) => p.r), v: pts.map((p) => p.v) } : null,
    // com "Ver dados de" escolhido, a curva "ao longo do dia" é refeita só com as bases escolhidas
    curvaDe: async (ls2) => {
      const c = await buscarCurvaAT(supabase, ls2.map((l) => (l.s as unknown as { chave: string }).chave));
      const p2 = c.map((p) => ({ r: hm(p.em), v: slaAT(p) })).filter((p) => p.v != null) as { r: string; v: number }[];
      return p2.length > 1 ? { rotulos: p2.map((p) => p.r), v: p2.map((p) => p.v) } : null;
    },
    faixas: null,
  };
}

/* "conta" = os pacotes que o site conta (responsável não é SC e destino é MG).
   Sem movimentação conta só pacotes parados há 6 dias ou mais.
   O resumo do site separa as faixas em 1, 2, 3, 4 a 7, 8 a 14 e 15+, então os 6 dias exatos vêm
   da lista de pacotes (só os de 6 dias para cima, uns poucos milhares). Na soma, a faixa "6 a 7 dias"
   fica no campo d4_7; as de 1 a 3 dias ficam zeradas. */
const MIN_SM = 6;
const FAIXAS_6 = { rotulos: ["6 a 7 dias", "8 a 14 dias", "15 dias ou mais"], de: (s: SomaSM) => [s.d4_7, s.d8_14, s.d15] };
async function semmov(bases: Base[]): Promise<Ind<SomaSM>> {
  const c = await supabase.from("semmov_coletas").select("id, concluido_em").eq("atual", true).maybeSingle();
  if (c.error) throw c.error;
  const porBase = new Map<string, ResumoSM>();
  for (let de = 0; de < 200000; de += 1000) {
    let q = supabase.from("semmov_pacotes").select("base_chave, base, dias").eq("conta", true).gte("dias", MIN_SM).order("pedido").range(de, de + 999);
    if (c.data?.id != null) q = q.eq("coleta_id", c.data.id);
    const { data, error } = await q;
    if (error) throw error;
    for (const p of (data ?? []) as { base_chave: string; base: string; dias: number }[]) {
      const r = porBase.get(p.base_chave) ?? { base_chave: p.base_chave, base: p.base, total: 0, d1: 0, d2: 0, d3: 0, d4_7: 0, d8_14: 0, d15: 0, com_problema: 0, mais_antigo: null };
      r.total++;
      if (p.dias >= 15) r.d15++; else if (p.dias >= 8) r.d8_14++; else r.d4_7++;
      porBase.set(p.base_chave, r);
    }
    if (!data || data.length < 1000) break;
  }
  const { linhas } = montarSM(bases, [...porBase.values()]);
  return {
    key: "semmov", nome: "Sem movimentação", f: "int", meta: null, up: false, u: "pacotes (6+ dias)",
    periodo: "Agora · 6 dias ou mais", atualizado: (c.data?.concluido_em as string | undefined) ?? null,
    linhas: linhas.filter((l) => l.total > 0).map((l) => ({ ...und(l.base, l.base.nome), s: l })),
    val: (s) => s.total, soma: totalSM, serie: null,
    faixas: FAIXAS_6,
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

/* ---------- um dia escolhido (consulta por data) ----------
   Usa o que o site guarda de cada dia: fechamento do SLA, sem movimentação, entregas, backlog e coletas.
   Cada indicador mostra o valor daquele dia, e o gráfico mostra os 7 dias que terminam nele. */
const dataLonga = (dia: string) => new Date(dia + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" });
async function slaDia(bases: Base[], dia: string): Promise<Ind<SomaAT>> {
  const [r, cfg] = await Promise.all([buscarDiasAT(supabase, somarDias(dia, -6), dia), supabase.from("sla_config").select("meta").eq("id", 1).maybeSingle()]);
  const doDia = r.linhas.filter((l) => String(l.dia) === dia);
  if (!doDia.length) throw new Error(`O SLA de ${dm(dia)} não está salvo no Redes.`);
  const ls = montarAT(bases, juntarDiasAT(doDia));
  const pd = porDiaAT(r.linhas, new Set(ls.map((l) => l.chave))).map((p) => ({ r: dm(p.dia), v: slaAT(p.s) })).filter((p) => p.v != null) as { r: string; v: number }[];
  return {
    key: "sla", nome: "SLA", f: "pct", meta: cfg.data?.meta != null ? Number(cfg.data.meta) : null, up: true, u: "%",
    periodo: dataLonga(dia), atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.rede), s: l })), val: slaAT, soma: totalAT,
    serie: pd.length > 1 ? { rotulos: pd.map((p) => p.r), v: pd.map((p) => p.v) } : null, faixas: null,
  };
}
async function semmovDia(bases: Base[], dia: string): Promise<Ind<SomaSM>> {
  // o histórico por dia só guarda as faixas (4 a 7 dias juntos), então nos dias passados conta a partir de 8 dias
  const { data, error } = await supabase.from("semmov_dias").select("dia, base_chave, base, total, d1, d2, d3, d4_7, d8_14, d15").gte("dia", somarDias(dia, -6)).lte("dia", dia);
  if (error) throw error;
  const todos = (data ?? []) as DiaSM[], doDia = todos.filter((x) => x.dia === dia);
  if (!doDia.length) throw new Error(`Sem movimentação de ${dm(dia)} não está salvo no Redes.`);
  const so8 = (x: DiaSM): ResumoSM => ({ base_chave: x.base_chave, base: x.base, total: (+x.d8_14 || 0) + (+x.d15 || 0), d1: 0, d2: 0, d3: 0, d4_7: 0, d8_14: +x.d8_14 || 0, d15: +x.d15 || 0, com_problema: 0, mais_antigo: null });
  const { linhas } = montarSM(bases, doDia.map(so8));
  const ds = [...new Set(todos.map((x) => x.dia))].sort();
  return {
    key: "semmov", nome: "Sem movimentação", f: "int", meta: null, up: false, u: "pacotes (8+ dias)",
    periodo: dataLonga(dia) + " · 8 dias ou mais", atualizado: null,
    linhas: linhas.filter((l) => l.total > 0).map((l) => ({ ...und(l.base, l.base.nome), s: l })), val: (s) => s.total, soma: totalSM,
    serie: ds.length > 1 ? { rotulos: ds.map(dm), v: ds.map((d) => todos.filter((x) => x.dia === d).reduce((a, x) => a + (+x.d8_14 || 0) + (+x.d15 || 0), 0)) } : null,
    faixas: { rotulos: ["8 a 14 dias", "15 dias ou mais"], de: (s) => [s.d8_14, s.d15] },
  };
}
async function entregasDia(bases: Base[], dia: string): Promise<Ind<SomaEN>> {
  const ini = somarDias(dia, -6);
  const ls = montarEN(bases, await buscarEntregas(supabase, ini, dia)).linhas.filter((l) => l.base.tipo !== "PA" && l.base.tipo !== "DC");
  const dias = diasEntre(ini, dia);
  return {
    key: "entregas", nome: "Entregas", f: "int", meta: null, up: true, u: "entregas",
    periodo: dataLonga(dia), atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l.dias.get(dia) ?? somaVaziaEN() })), val: (s) => s.entregues, soma: totalEN,
    serie: { rotulos: dias.map(dm), v: dias.map((d) => ls.reduce((a, l) => a + (l.dias.get(d)?.entregues ?? 0), 0)) }, faixas: null,
  };
}
async function backlogDia(bases: Base[], dia: string): Promise<Ind<SomaBL>> {
  const ini = somarDias(dia, -6);
  const ls = montarBL(bases, await buscarBacklog(supabase, ini, dia, "geral")).linhas;
  const dias = diasEntre(ini, dia);
  return {
    key: "backlog", nome: "Backlog geral", f: "int", meta: null, up: false, u: "retidos",
    periodo: dataLonga(dia), atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l.dias.get(dia) ?? somaVaziaBL() })), val: retidosBL, soma: totalBL,
    serie: { rotulos: dias.map(dm), v: dias.map((d) => retidosBL(ls.reduce((a, l) => somarBL(a, l.dias.get(d) ?? somaVaziaBL()), somaVaziaBL()))) },
    faixas: { rotulos: PEDACOS_BL.map((p) => p.rotulo), de: (s) => PEDACOS_BL.map((p) => p.de(s)) },
  };
}
async function coletasDia(bases: Base[], dia: string): Promise<Ind<SomaCO>> {
  const { dias, pendentes } = await buscarColetasBanco(supabase);
  if (!dias.some((d) => d.dia === dia)) throw new Error(`As coletas de ${dm(dia)} não estão mais salvas (o Redes guarda só os últimos 3 dias).`);
  const ls = montarCO(bases, pendentes.filter((p) => p.dia === dia)).linhas;
  const ds = [...new Set(dias.map((d) => d.dia))].sort();
  return {
    key: "coletas", nome: "Coletas pendentes", f: "int", meta: null, up: false, u: "pedidos",
    periodo: dataLonga(dia), atualizado: null,
    linhas: ls.map((l) => ({ ...und(l.base, l.base.nome), s: l })), val: totalCO, soma: somarCO,
    serie: ds.length > 1 ? { rotulos: ds.map(dm), v: ds.map((d) => pendentes.filter((p) => p.dia === d).length) } : null,
    faixas: { rotulos: ["Dropoff", "Pickup"], de: (s) => [s.dropoff, s.pickup] },
  };
}
const LEITORES_DIA: Record<Chave, (b: Base[], dia: string) => Promise<Ind>> = { sla: slaDia, semmov: semmovDia, entregas: entregasDia, backlog: backlogDia, coletas: coletasDia };

const LEITORES: Record<Chave, (b: Base[]) => Promise<Ind>> = { sla, semmov, entregas, backlog, coletas };

/** lê tudo o que a pessoa tem permissão de ver */
export async function lerFoto(perfil: Perfil, ativos: Chave[], dia: string | null = null): Promise<Foto> {
  // hoje = leitura normal (ao vivo); outro dia = o que o Redes guardou daquele dia
  if (dia && dia >= hojeBR()) dia = null;
  const foto: Foto = { em: Date.now(), inds: {}, erros: {}, rastreio: null, dia };
  const { data: bases, error } = await supabase.from("bases").select("*").order("nome");
  if (error) throw error;
  const b = (bases ?? []) as Base[];
  await Promise.all([
    ...ativos.filter((k) => pode(perfil, k)).map(async (k) => {
      try { foto.inds[k] = dia ? await LEITORES_DIA[k](b, dia) : await LEITORES[k](b); } catch (e) { foto.erros[k] = e instanceof Error ? e.message : (e as { message?: string })?.message ?? String(e); }
    }),
    pode(perfil, "rastreio") ? buscarRastreio(supabase).then((r) => { foto.rastreio = r; }).catch(() => { foto.rastreio = []; }) : Promise.resolve(),
  ]);
  return foto;
}

/* contas usadas pela ilha */
export const total = (i: Ind) => i.val(i.soma(i.linhas.map((l) => l.s)));
export function grupos(i: Ind, campo: "rm" | "sup") {
  const m = new Map<string, Linha<any>[]>();
  // igual ao site: unidade sem RM/supervisor no cadastro não vira grupo (ela continua no total de MG)
  for (const l of i.linhas) { const n = l[campo]; if (!n) continue; m.set(n, [...(m.get(n) ?? []), l]); }
  return [...m.entries()].map(([nome, ls]) => ({ nome, v: i.val(i.soma(ls.map((l) => l.s))), n: ls.length }));
}
/** ranking sempre do maior para o menor */
export const desc = <T extends { v: number | null }>(a: T, b: T) => (b.v ?? -1) - (a.v ?? -1);
export const porBase = (i: Ind) => i.linhas.map((l) => ({ ...l, v: i.val(l.s) }));
