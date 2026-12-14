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
};

export type PacoteSM = {
  pedido: string;
  base: string;
  base_chave: string;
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

export type SomaSM = { total: number; d1: number; d2: number; d3: number; d4_7: number; d8_14: number; d15: number; com_problema: number };
export const somaVaziaSM = (): SomaSM => ({ total: 0, d1: 0, d2: 0, d3: 0, d4_7: 0, d8_14: 0, d15: 0, com_problema: 0 });
export function somarSM(a: SomaSM, b: Partial<SomaSM>) {
  a.total += b.total ?? 0;
  for (const f of FAIXAS) a[f.k] += b[f.k] ?? 0;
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

export function montarSM(bases: Base[], resumo: ResumoSM[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const linhas = new Map<string, LinhaSM>();
  for (const b of bases) linhas.set(b.id, { base: b, ...somaVaziaSM(), mais_antigo: null });
  const fora: (SomaSM & { rede: string })[] = [];
  for (const r of resumo) {
    const b = porChave.get(r.base_chave) ?? porChave.get(chaveRede(r.base));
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
export async function buscarTodosPacotes(chaves: string[], minDias: number, aoAvancar: (n: number) => void): Promise<PacoteSM[]> {
  const { data: c } = await supabase.from("semmov_coletas").select("id").eq("atual", true).maybeSingle();
  if (!c) return [];
  const todos: PacoteSM[] = [];
  const blocosChaves: string[][] = [];
  for (let i = 0; i < chaves.length; i += 80) blocosChaves.push(chaves.slice(i, i + 80));
  for (const bloco of blocosChaves) {
    for (let de = 0; ; de += 1000) {
      let qy = supabase.from("semmov_pacotes").select("*").eq("coleta_id", c.id).in("base_chave", bloco).order("pedido").range(de, de + 999);
      if (minDias > 1) qy = qy.gte("dias", minDias);
      const { data, error } = await qy;
      if (error) throw new Error(error.message);
      todos.push(...((data ?? []) as PacoteSM[]));
      aoAvancar(todos.length);
      if (!data || data.length < 1000) break;
    }
  }
  return todos;
}

