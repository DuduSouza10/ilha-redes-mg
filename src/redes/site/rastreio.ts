import { hojeBR } from "./sla";

/* Status atual do pacote: a última bipagem de cada pedido que o usuário consultou.
   Os pacotes ficam guardados só para quem consultou, até ele limpar. */

export type LinhaPod = {
  quando: string | null; operacao: string | null; base: string | null; quem: string | null;
  proxima: string | null; problema: string | null; descricao: string | null;
};

export type Rastreio = {
  pedido: string;
  consultado_em: string;
  encontrado: boolean;
  situacao: string | null;
  codigo: number | null;
  operacao: string | null;
  status_jms: string | null;
  base: string | null;
  bipado_em: string | null;
  escaneador: string | null;
  descricao: string | null;
  problema: string | null;
  problema_codigo: string | null;
  proxima: string | null;
  entregador: string | null;
  origem: string | null;
  cidade_origem: string | null;
  unidade_destino: string | null;
  cidade_destino: string | null;
  uf_destino: string | null;
  cliente: string | null;
  plataforma: string | null;
  produto: string | null;
  peso: number | null;
  coletado_em: string | null;
  linhas: LinhaPod[] | null;
};

/** situações na ordem em que aparecem; `cls` dá a cor */
export const SITUACOES = [
  { id: "Entregue", cls: "rs-ok", desc: "Já foi entregue ao destinatário" },
  { id: "Em rota de entrega", cls: "rs-rota", desc: "Saiu com o entregador" },
  { id: "Em trânsito", cls: "rs-tr", desc: "Andando entre bases e centros" },
  { id: "Retido na base", cls: "rs-ret", desc: "Ficou na base sem sair para entrega" },
  { id: "Problemático", cls: "rs-prob", desc: "Tem um problema registrado" },
  { id: "Devolução", cls: "rs-dev", desc: "Voltando para o remetente" },
  { id: "Não encontrado", cls: "rs-nd", desc: "O JMS não achou esse ID" },
] as const;
export type SituacaoId = (typeof SITUACOES)[number]["id"];
export const situacaoDe = (r: Pick<Rastreio, "situacao" | "encontrado">): SituacaoId => {
  if (!r.encontrado) return "Não encontrado";
  return (SITUACOES.find((s) => s.id === r.situacao)?.id ?? "Em trânsito") as SituacaoId;
};
export const clsSituacao = (s: string) => SITUACOES.find((x) => x.id === s)?.cls ?? "rs-tr";

/** faixas de tempo desde a última bipagem */
export const FAIXAS_TEMPO = [
  { id: "hoje", rotulo: "Hoje", de: 0, ate: 0, cls: "rs-t0" },
  { id: "1", rotulo: "1 dia", de: 1, ate: 1, cls: "rs-t1" },
  { id: "2-3", rotulo: "2 a 3 dias", de: 2, ate: 3, cls: "rs-t2" },
  { id: "4-7", rotulo: "4 a 7 dias", de: 4, ate: 7, cls: "rs-t3" },
  { id: "8+", rotulo: "8 dias ou mais", de: 8, ate: Infinity, cls: "rs-t4" },
] as const;
export type FaixaTempoId = (typeof FAIXAS_TEMPO)[number]["id"];

/** dias corridos desde a última bipagem (no horário de Brasília) */
export function diasSemBipar(r: Pick<Rastreio, "bipado_em">, hoje = hojeBR()): number | null {
  const d = r.bipado_em?.slice(0, 10);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const ms = Date.parse(`${hoje}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`);
  return Math.max(0, Math.round(ms / 86400000));
}
export function faixaTempo(r: Pick<Rastreio, "bipado_em">, hoje = hojeBR()): FaixaTempoId | null {
  const n = diasSemBipar(r, hoje);
  if (n == null) return null;
  return FAIXAS_TEMPO.find((f) => n >= f.de && n <= f.ate)!.id;
}

/** lê os IDs colados: um por linha, ou separados por vírgula, ponto e vírgula, espaço ou tab */
export function lerIds(txt: string): { validos: string[]; invalidos: string[] } {
  const partes = txt.split(/[\s,;|]+/).map((p) => p.trim().replace(/^["']|["']$/g, "")).filter(Boolean);
  const validos: string[] = [];
  const invalidos: string[] = [];
  const vistos = new Set<string>();
  for (const p of partes) {
    const v = p.toUpperCase();
    if (!/^[A-Z0-9-]{4,40}$/.test(v)) { if (!invalidos.includes(p)) invalidos.push(p); continue; }
    if (!vistos.has(v)) { vistos.add(v); validos.push(v); }
  }
  return { validos, invalidos };
}

/** conta por um campo (o vazio vira "—"), do maior para o menor */
export function contarPor<T>(lista: T[], campo: (x: T) => string | null | undefined): { nome: string; n: number }[] {
  const m = new Map<string, number>();
  for (const x of lista) { const k = (campo(x) ?? "").trim() || "—"; m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([nome, n]) => ({ nome, n })).sort((a, b) => b.n - a.n || a.nome.localeCompare(b.nome, "pt-BR"));
}

export const pendente = (r: Rastreio) => r.encontrado && situacaoDe(r) !== "Entregue";

/** ordena: quem está há mais tempo sem bipar (e não foi entregue) primeiro */
export function ordenarParados(a: Rastreio, b: Rastreio) {
  const pa = pendente(a) ? 0 : 1, pb = pendente(b) ? 0 : 1;
  if (pa !== pb) return pa - pb;
  return String(a.bipado_em ?? "9").localeCompare(String(b.bipado_em ?? "9")) || a.pedido.localeCompare(b.pedido);
}

export async function buscarRastreio(sb: typeof import("./supabase").supabase): Promise<Rastreio[]> {
  const out: Rastreio[] = [];
  for (let de = 0; de < 5000; de += 1000) {
    const { data, error } = await sb.from("rastreio").select("*").order("consultado_em", { ascending: false }).range(de, de + 999);
    if (error) throw error;
    out.push(...((data ?? []) as Rastreio[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** "2026-11-01T09:08:28" → "01/11 09:08" */
export function fmtQuando(v: string | null | undefined, intl: string, ano = false) {
  if (!v) return "—";
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!m) return v;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
  return d.toLocaleString(intl, { day: "2-digit", month: "2-digit", ...(ano ? { year: "numeric" } : {}), hour: "2-digit", minute: "2-digit", timeZone: "UTC" });
}
