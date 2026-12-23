import type { Base } from "./types";
import { chaveRede } from "./sla";

/** unidade de Minas Gerais pelo nome do JMS (ex.: "BHZ 03 -MG", "MG CGE", "F STL-MG") */
const ehDeMG = (nome: string | null | undefined) => /(^|[^A-Z])MG([^A-Z]|$)/i.test(String(nome ?? ""));

/* Contas do indicador Backlog Geral.
   Vem da tela do JMS "Status da assinatura dos pacotes", quadro "Detido", com Regional MG e "Pedido unificado" = Sim.
   Para cada base e cada dia o JMS conta os pacotes ainda não entregues que estão retidos há 1, 2, … 7 dias
   (d1 … d7; não se acumulam). O total retido do dia é a soma dos sete.
   É uma foto de cada dia: o mesmo pacote aparece em todos os dias em que ficou parado, então a soma de vários
   dias (a mesma conta que o JMS faz) não é a quantidade de pacotes diferentes. Por isso a tela mostra também a média por dia. */

/** Backlog Geral e Backlog TikTok: mesma tela do JMS e mesmas contas; o TikTok lê só os pedidos de origem TikTok
    e grava em tabelas próprias. */
export type VarianteBL = "geral" | "tiktok";
export const VAR_BL = {
  geral: { tipo: "backlog", nome: "Backlog Geral", tiktok: false, pagina: "/indicadores/backlog", arq: "Backlog", slug: "backlog" },
  tiktok: { tipo: "backlog_tiktok", nome: "Backlog TikTok", tiktok: true, pagina: "/indicadores/backlog-tiktok", arq: "Backlog TikTok", slug: "backlog-tiktok" },
} as const;

export const TABELA_BL = "backlog_status", COLETAS_BL = "backlog_status_coletas";

export const CAMPOS_BL = ["d1", "d2", "d3", "d4", "d5", "d6", "d7"] as const;
export type CampoBL = (typeof CAMPOS_BL)[number];
export type SomaBL = Record<CampoBL, number> & {
  /** total retido de verdade, guardado quando a soma está cortada num dia só (filtro de dias retido) */
  todos?: number;
};

export type BacklogDia = SomaBL & { dia: string; codigo: string; rede: string; rede_chave: string };

export type ColetaBL = {
  id: number;
  iniciado_em: string | null;
  concluido_em: string;
  dia_ini: string | null;
  dia_fim: string | null;
  dias_gravados: number | null;
  origem: "auto" | "manual";
  usuario_nome: string | null;
  registros: number | null;
  retidos: number | null;
  segundos: number | null;
  status: "ok" | "parcial" | "erro";
  aviso: string | null;
};

/** colunas da tela: retidos há 1, 2, … 7 dias. Não se repetem e somam o total retido. */
export const FAIXAS_BL = [
  { id: "d1", n: 1, rotulo: "1 dia", cls: "bl-1" },
  { id: "d2", n: 2, rotulo: "2 dias", cls: "bl-2" },
  { id: "d3", n: 3, rotulo: "3 dias", cls: "bl-3" },
  { id: "d4", n: 4, rotulo: "4 dias", cls: "bl-4" },
  { id: "d5", n: 5, rotulo: "5 dias", cls: "bl-5" },
  { id: "d6", n: 6, rotulo: "6 dias", cls: "bl-6" },
  { id: "d7", n: 7, rotulo: "7 dias", cls: "bl-7" },
] as const;
export type FaixaBL = (typeof FAIXAS_BL)[number];
export type FaixaId = FaixaBL["id"];
export const faixaBL = (id: FaixaId | null) => FAIXAS_BL.find((f) => f.id === id) ?? null;

export const retidosBL = (s: SomaBL) => s.d1 + s.d2 + s.d3 + s.d4 + s.d5 + s.d6 + s.d7;
/** os mais velhos: 5, 6 e 7 dias */
export const antigosBL = (s: SomaBL) => s.d5 + s.d6 + s.d7;
/** parte de um total, em % */
export const pctBL = (v: number, total: number) => (total ? (v / total) * 100 : null);

export const somaVaziaBL = (): SomaBL => ({ d1: 0, d2: 0, d3: 0, d4: 0, d5: 0, d6: 0, d7: 0 });
export const somarBL = (a: SomaBL, b: SomaBL) => {
  for (const c of CAMPOS_BL) a[c] += b[c] || 0;
  if (b.todos != null) a.todos = (a.todos ?? 0) + b.todos;
  return a;
};

/** Filtro "Dias retido": deixa na linha só os retidos há aquele número de dias
    (daí em diante todas as contas, gráficos, imagens e planilhas saem com ele) */
export function cortarBL<X extends SomaBL>(l: X, c: FaixaBL | null): X {
  if (!c) return l;
  return { ...l, ...somaVaziaBL(), [c.id]: l[c.id], todos: retidosBL(l) };
}
/** com o filtro de dias: quanto a faixa representa do total retido, em % */
export const parteBL = (s: SomaBL) => (s.todos ? (retidosBL(s) / s.todos) * 100 : null);
/** dias do período que têm leitura */
export const diasComBL = (linhas: { dias: Map<string, SomaBL> }[]) => { const d = new Set<string>(); for (const l of linhas) for (const k of l.dias.keys()) d.add(k); return d.size; };

export type TipoRede = "Base" | "Franquia" | "PA" | "DC";
export const tipoPeloNome = (rede: string): TipoRede => { const n = rede.trim(); return /^F\s/i.test(n) ? "Franquia" : /^PA[\s-]/i.test(n) ? "PA" : /^(DC|CD)[\s-]/i.test(n) ? "DC" : "Base"; };

/** `fora` = unidade de MG que veio do JMS e não está no Registro de bases (sem RM e sem supervisor) */
export type LinhaBL = SomaBL & { base: Base & { fora?: boolean }; codigos: string[]; dias: Map<string, SomaBL> };
export type ForaBL = SomaBL & { rede: string; codigo: string; tipo: TipoRede; dias: Map<string, SomaBL> };
export type GrupoBL = SomaBL & { nome: string; bases: LinhaBL[] };

export function montarBL(bases: Base[], dados: BacklogDia[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const linhas = new Map<string, LinhaBL>();
  for (const b of bases) linhas.set(b.id, { base: b, ...somaVaziaBL(), codigos: [], dias: new Map() });
  const fora = new Map<string, ForaBL>();
  for (const d of dados) {
    const b = porChave.get(d.rede_chave) ?? porChave.get(chaveRede(d.rede));
    const alvo: SomaBL & { dias: Map<string, SomaBL> } = b
      ? linhas.get(b.id)!
      : fora.get(d.codigo) ?? (() => {
        const f: ForaBL = { rede: d.rede, codigo: d.codigo, tipo: tipoPeloNome(d.rede), ...somaVaziaBL(), dias: new Map() };
        fora.set(d.codigo, f);
        return f;
      })();
    somarBL(alvo, d);
    alvo.dias.set(d.dia, somarBL(alvo.dias.get(d.dia) ?? somaVaziaBL(), d));
    if (b) { const l = linhas.get(b.id)!; if (!l.codigos.includes(d.codigo)) l.codigos.push(d.codigo); }
  }
  // as unidades de MG que não estão no Registro também contam: o total fica igual ao do JMS
  const semCadastro = [...fora.values()].filter((f) => ehDeMG(f.rede)).map((f): LinhaBL => {
    const { rede, codigo, tipo, dias, ...soma } = f;
    return { ...soma, dias, codigos: [codigo], base: { id: `fora:${codigo}`, nome: rede, tipo, fora: true, lider: null, supervisor: null, rm: null, endereco: null, cidade: null, criado_em: "", atualizado_em: "" } as LinhaBL["base"] };
  });
  return { linhas: [...linhas.values(), ...semCadastro], fora: [...fora.values()].sort((a, b) => retidosBL(b) - retidosBL(a)) };
}

export function totalBL(ls: SomaBL[]) {
  const s = somaVaziaBL();
  for (const l of ls) somarBL(s, l);
  return s;
}

export function agruparBL(linhas: LinhaBL[], campo: "rm" | "supervisor" | "cidade"): GrupoBL[] {
  const m = new Map<string, GrupoBL>();
  for (const l of linhas) {
    const nome = (l.base[campo] ?? "").trim();
    const k = nome.toLocaleLowerCase("pt-BR");
    const g = m.get(k) ?? { nome, ...somaVaziaBL(), bases: [] };
    somarBL(g, l);
    g.bases.push(l);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => retidosBL(b) - retidosBL(a));
}

export function serieBL(linhas: { dias: Map<string, SomaBL> }[], dias: string[]) {
  return dias.map((dia) => {
    const s = somaVaziaBL();
    for (const l of linhas) { const d = l.dias.get(dia); if (d) somarBL(s, d); }
    return { dia, ...s };
  });
}

/** busca as linhas de um período (o banco devolve no máximo 1000 por pedido, então lê em partes) */
export async function buscarBacklog(sb: typeof import("./supabase").supabase, ini: string, fim: string, variante: VarianteBL = "geral") {
  const parte = (de: number) => sb.from(TABELA_BL).select(`dia, codigo, rede, rede_chave, ${CAMPOS_BL.join(", ")}`, de ? undefined : { count: "exact" })
    .eq("tiktok", VAR_BL[variante].tiktok).gte("dia", ini).lte("dia", fim).order("dia").order("codigo").range(de, de + 999);
  const p1 = await parte(0);
  if (p1.error) throw p1.error;
  const lista = (p1.data ?? []) as unknown as BacklogDia[];
  const total = p1.count ?? lista.length, resto: number[] = [];
  for (let de = 1000; de < total; de += 1000) resto.push(de);
  for (let i = 0; i < resto.length; i += 6) {
    for (const r of await Promise.all(resto.slice(i, i + 6).map(parte))) { if (r.error) throw r.error; lista.push(...((r.data ?? []) as unknown as BacklogDia[])); }
  }
  return lista;
}

export const fmtPctBL = (v: number | null, intl: string) => (v == null ? "—" : `${v.toLocaleString(intl, { maximumFractionDigits: v < 10 ? 2 : 1 })}%`);
