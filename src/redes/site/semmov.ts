import type { Base } from "./types";
import { supabase } from "./supabase";
import { chaveRede } from "./sla";

/* Sem Movimentação: pacotes parados, contados pela base da última bipagem (scanName no JMS). */

export type ResumoSM = {
  base_chave: string;
  base: string;
  total: number;
  d1: number;
  d2: number;
  d3: number;
  d4_7: number;
  d8_14: number;
  d15: number;
  com_problema: number;
  mais_antigo: string | null;
  /** períodos do filtro de dias (a view semmov_resumo manda; o histórico não tem) */
  d4_5?: number; d6_7?: number; d8_10?: number; d11_15?: number; d16?: number;
  /** faixa escolhida nos dois marcadores (de X a Y dias), contada no banco */
  dx?: number;
};

export type PacoteSM = {
  pedido: string;
  base: string;
  base_chave: string;
  base_codigo?: string | null;
  dias: number | null;
  faixa: string | null;
  ultima_operacao: string | null;
  operado_em: string | null;
  operador: string | null;
  problema: string | null;
  cliente: string | null;
  origem: string | null;
  produto: string | null;
  remetente: string | null;
  destino: string | null;
  estado_destino: string | null;
  lote: string | null;
  responsavel: string | null;
};

export type ColetaSM = {
  id: number;
  iniciado_em: string | null;
  concluido_em: string | null;
  origem: "auto" | "manual";
  usuario_nome: string | null;
  registros: number;
  total_jms: number | null;
  bases: number | null;
  segundos: number | null;
  status: "gravando" | "ok" | "parcial" | "erro";
  aviso: string | null;
  atual: boolean;
};

export type DiaSM = { dia: string; base_chave: string; base: string; total: number; d1: number; d2: number; d3: number; d4_7: number; d8_14: number; d15: number };

/** faixas de tempo parado (do mais recente ao mais antigo) */
export const FAIXAS = [
  { k: "d1", rotulo: "1 dia", min: 0, max: 1 },
  { k: "d2", rotulo: "2 dias", min: 2, max: 2 },
  { k: "d3", rotulo: "3 dias", min: 3, max: 3 },
  { k: "d4_7", rotulo: "4 a 7 dias", min: 4, max: 7 },
  { k: "d8_14", rotulo: "8 a 14 dias", min: 8, max: 14 },
  { k: "d15", rotulo: "15 dias ou mais", min: 15, max: 9999 },
] as const;
export type FaixaK = (typeof FAIXAS)[number]["k"];

export type SomaSM = { total: number; d1: number; d2: number; d3: number; d4_7: number; d8_14: number; d15: number; com_problema: number;
  d4_5?: number; d6_7?: number; d8_10?: number; d11_15?: number; d16?: number; dx?: number;
  /** com um período escolhido: quantos estão parados somando todos os períodos */
  todos?: number };

/** filtro de dias parado: cada botão mostra só os pacotes daquele dia ou período */
type KPeriodo = "d1" | "d2" | "d3" | "d4_5" | "d6_7" | "d8_10" | "d11_15" | "d16" | "dx";
export type PeriodoSM = { id: string; k: KPeriodo; curto: string; rotulo: string; min: number; max: number; faixa: FaixaK; faixaDias?: [number, number] };
export const PERIODOS_SM: readonly PeriodoSM[] = [
  { id: "1", k: "d1", curto: "1", rotulo: "1 dia", min: 0, max: 1, faixa: "d1" },
  { id: "2", k: "d2", curto: "2", rotulo: "2 dias", min: 2, max: 2, faixa: "d2" },
  { id: "3", k: "d3", curto: "3", rotulo: "3 dias", min: 3, max: 3, faixa: "d3" },
  { id: "5", k: "d4_5", curto: "4–5", rotulo: "4 e 5 dias", min: 4, max: 5, faixa: "d4_7" },
  { id: "7", k: "d6_7", curto: "6–7", rotulo: "6 e 7 dias", min: 6, max: 7, faixa: "d4_7" },
  { id: "10", k: "d8_10", curto: "8–10", rotulo: "8 a 10 dias", min: 8, max: 10, faixa: "d8_14" },
  { id: "15", k: "d11_15", curto: "11–15", rotulo: "11 a 15 dias", min: 11, max: 15, faixa: "d8_14" },
  { id: "16", k: "d16", curto: "+15", rotulo: "Mais de 15 dias", min: 16, max: 9999, faixa: "d15" },
];
const EXTRAS = ["d4_5", "d6_7", "d8_10", "d11_15", "d16", "dx"] as const;
/** faixa dos dois marcadores: 1 a 16, onde 16 é "mais de 15" */
export const FAIXA_MAX = 16;
export function periodoDaFaixa(de: number, ate: number, t: (k: string, v?: Record<string, string | number>) => string): PeriodoSM {
  const rotulo = de === ate ? (ate >= FAIXA_MAX ? t("Mais de 15 dias") : de === 1 ? t("1 dia") : t("{n} dias", { n: de }))
    : ate >= FAIXA_MAX ? t("{a} a +15 dias", { a: de }) : t("{a} a {b} dias", { a: de, b: ate });
  return { id: "faixa", k: "dx", curto: "", rotulo, min: de <= 1 ? 0 : de, max: ate >= FAIXA_MAX ? 9999 : ate, faixa: faixaDe(de), faixaDias: [de, ate] };
}
/** um período fixo que cabe inteiro dentro do escolhido (para a legenda e o gráfico de tempo parado) */
export const periodoDentro = (p: PeriodoSM, escolhido: PeriodoSM | null) => !escolhido || p.id === escolhido.id || (escolhido.id === "faixa" && p.min >= escolhido.min && p.max <= escolhido.max);
/** o histórico por dia só separa 1, 2 e 3 dias */
export const periodoNoHistorico = (p: PeriodoSM | null) => !p || p.k === "d1" || p.k === "d2" || p.k === "d3";
export const valorPeriodo = (s: SomaSM, p: PeriodoSM) => s[p.k] ?? 0;
/** deixa numa soma só os pacotes do período (a barrinha de tempo parado fica na cor da faixa dele) */
export function recortarPeriodo<X extends SomaSM>(l: X, p: PeriodoSM | null): X {
  if (!p) return l;
  const v = valorPeriodo(l, p);
  const c = { ...l, total: v, todos: l.todos ?? l.total };
  for (const f of FAIXAS) c[f.k] = 0;
  for (const k of EXTRAS) c[k] = 0;
  c[p.faixa] = v;
  c[p.k] = v;
  return c;
}
/** filtro de dias numa consulta de pacotes: um período ou "N dias ou mais" */
type ConsultaDias = { gte(c: string, v: number): ConsultaDias; lte(c: string, v: number): ConsultaDias };
export function filtrarDias<Q>(consulta: Q, f: PeriodoSM | number | null | undefined): Q {
  let qy = consulta as unknown as ConsultaDias;
  if (f == null) return consulta;
  if (typeof f === "number") return (f > 1 ? qy.gte("dias", f) : qy) as unknown as Q;
  if (f.min <= 0) return qy.lte("dias", f.max) as unknown as Q;
  qy = qy.gte("dias", f.min);
  return (f.max < 9999 ? qy.lte("dias", f.max) : qy) as unknown as Q;
}
export const pacoteNoFiltro = (dias: number | null, f: PeriodoSM | number | null | undefined) => {
  const d = dias ?? 1;
  if (f == null) return true;
  if (typeof f === "number") return f <= 1 || d >= f;
  return d >= f.min && d <= f.max;
};
export const somaVaziaSM = (): SomaSM => ({ total: 0, d1: 0, d2: 0, d3: 0, d4_7: 0, d8_14: 0, d15: 0, com_problema: 0, d4_5: 0, d6_7: 0, d8_10: 0, d11_15: 0, d16: 0 });
export function somarSM(a: SomaSM, b: Partial<SomaSM>) {
  a.total += b.total ?? 0;
  for (const f of FAIXAS) a[f.k] += b[f.k] ?? 0;
  for (const k of EXTRAS) a[k] = (a[k] ?? 0) + (b[k] ?? 0);
  a.todos = (a.todos ?? 0) + (b.todos ?? b.total ?? 0);
  a.com_problema += b.com_problema ?? 0;
  return a;
}
/** pacotes parados há N dias ou mais */
export function aPartir(s: SomaSM, n: number) {
  let v = 0;
  for (const f of FAIXAS) if (f.min >= n || (f.k === "d1" && n <= 1)) v += s[f.k];
  return v;
}

export type LinhaSM = SomaSM & { base: Base; mais_antigo: string | null };
export type GrupoSM = SomaSM & { nome: string; bases: LinhaSM[] };

/** SC (centro de triagem: "MG CGE", "SP RBP", "DF BSB"…) não entra no Sem Movimentação: só bases, franquias, PAs e DCs */
export const ehSCNome = (nome?: string | null) => /^(?!(DC|PA)\s)[A-Z]{2}\s+[A-Z]{3}$/i.test(String(nome ?? "").trim());
export const ehSC = (tipo: string | null | undefined, nome?: string | null) => tipo === "SC" || ehSCNome(nome);
/* no banco, a coluna "conta" marca os pacotes que entram (responsável não é SC e destino é MG):
   a lista, o resumo, os dashboards e o Excel usam a mesma regra. Os dias acima de 6 são acertados
   pela data da última bipagem (o JMS só manda a faixa: 7, 10, 14 e 30). */

export function montarSM(bases: Base[], resumo: ResumoSM[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const linhas = new Map<string, LinhaSM>();
  for (const b of bases) if (!ehSC(b.tipo, b.nome)) linhas.set(b.id, { base: b, ...somaVaziaSM(), mais_antigo: null });
  const fora: (SomaSM & { rede: string })[] = [];
  for (const r of resumo) {
    const b = porChave.get(r.base_chave) ?? porChave.get(chaveRede(r.base));
    if (b ? ehSC(b.tipo, b.nome) : ehSC(null, r.base)) continue;      // SC fica de fora
    if (!b) { fora.push({ rede: r.base, ...somarSM(somaVaziaSM(), r) }); continue; }
    const l = linhas.get(b.id)!;
    somarSM(l, r);
    if (r.mais_antigo && (!l.mais_antigo || r.mais_antigo < l.mais_antigo)) l.mais_antigo = r.mais_antigo;
  }
  fora.sort((a, b) => b.total - a.total);
  return { linhas: [...linhas.values()], fora };
}

export function agruparSM(linhas: LinhaSM[], campo: "rm" | "supervisor"): GrupoSM[] {
  const m = new Map<string, GrupoSM>();
  for (const l of linhas) {
    const nome = (l.base[campo] ?? "").trim();
    const g = m.get(nome) ?? { nome, bases: [], ...somaVaziaSM() };
    somarSM(g, l);
    g.bases.push(l);
    m.set(nome, g);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt-BR"));
}

export const totalSM = (linhas: SomaSM[]) => linhas.reduce((a, l) => somarSM(a, l), somaVaziaSM());

/** faixa de um pacote pelo número de dias parado */
export const faixaDe = (dias: number | null) => FAIXAS.find((f) => (dias ?? 1) >= f.min && (dias ?? 1) <= f.max)?.k ?? "d1";

/** dias parado contados a partir da última bipagem (o JMS informa a faixa mínima) */
export function horasDesde(iso: string | null) {
  if (!iso) return null;
  const t = new Date(iso.replace(" ", "T") + (iso.includes("T") || iso.endsWith("Z") ? "" : "-03:00")).getTime();
  return Number.isFinite(t) ? (Date.now() - t) / 3600000 : null;
}

/** todos os pacotes de um conjunto de bases (em blocos, para o relatório) */
export async function buscarTodosPacotes(chaves: string[], minDias: number | PeriodoSM | null, aoAvancar: (n: number) => void): Promise<PacoteSM[]> {
  const { data: c } = await supabase.from("semmov_coletas").select("id").eq("atual", true).maybeSingle();
  if (!c) return [];
  const todos: PacoteSM[] = [];
  const blocosChaves: string[][] = [];
  for (let i = 0; i < chaves.length; i += 80) blocosChaves.push(chaves.slice(i, i + 80));
  for (const bloco of blocosChaves) {
    for (let de = 0; ; de += 1000) {
      let qy = supabase.from("semmov_pacotes").select("*").eq("coleta_id", c.id).in("base_chave", bloco).eq("conta", true).order("pedido").range(de, de + 999);
      qy = filtrarDias(qy, minDias);
      const { data, error } = await qy;
      if (error) throw new Error(error.message);
      todos.push(...((data ?? []) as PacoteSM[]));
      aoAvancar(todos.length);
      if (!data || data.length < 1000) break;
    }
  }
  return todos;
}

