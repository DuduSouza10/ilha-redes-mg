import type { Base } from "./types";
import { chaveRede } from "./sla";

/* Contas do indicador Backlog Geral.
   Vem da tela do JMS "Estatística de itens retidos na base (dias corridos)", com Regional MG e sem
   pacotes problemáticos. Para cada base e cada data prevista de entrega o JMS conta os pacotes
   retidos (não entregues) por faixa de dias:
     r5  = retidos até 5 dias       r7  = até 7 dias      r10 = até 10 dias
     r10m = retidos há mais de 10   r15 = até 15 dias     r15m = acima de 15 dias
   As faixas "até" se acumulam (r5 ≤ r7 ≤ r10 ≤ r15) e o total retido é r15 + r15m (= r10 + r10m).
   q* é a quantidade a entregar de cada faixa; a taxa de retenção é r/q.
   Cada pacote tem uma data prevista só, então dá para somar dias diferentes. */

/** Backlog Geral e Backlog TikTok: mesma tela do JMS e mesmas contas; o TikTok lê só os pedidos de origem TikTok
    e grava em tabelas próprias. */
export type VarianteBL = "geral" | "tiktok";
export const VAR_BL = {
  geral: { tipo: "backlog", nome: "Backlog Geral", tabela: "backlog_dias", coletas: "backlog_coletas", pagina: "/indicadores/backlog", arq: "Backlog", slug: "backlog" },
  tiktok: { tipo: "backlog_tiktok", nome: "Backlog TikTok", tabela: "backlog_tiktok_dias", coletas: "backlog_tiktok_coletas", pagina: "/indicadores/backlog-tiktok", arq: "Backlog TikTok", slug: "backlog-tiktok" },
} as const;

export const CAMPOS_BL = ["r1", "q1", "r2", "q2", "r3", "q3", "r5", "q5", "r7", "q7", "r10", "q10", "r10m", "q10m", "r15", "q15", "r15m", "q15m"] as const;
export type CampoBL = (typeof CAMPOS_BL)[number];
export type SomaBL = Record<CampoBL, number>;

export type BacklogDia = SomaBL & { dia: string; codigo: string; rede: string; rede_chave: string; area: string | null };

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

/** faixas que o usuário enxerga, na ordem da tela do JMS. dayNum é o código da faixa no JMS. */
export const FAIXAS_BL = [
  { id: "r5", q: "q5", dayNum: "5", rotulo: "Até 5 dias", curto: "≤ 5 d" },
  { id: "r7", q: "q7", dayNum: "7", rotulo: "Até 7 dias", curto: "≤ 7 d" },
  { id: "r10", q: "q10", dayNum: "10", rotulo: "Até 10 dias", curto: "≤ 10 d" },
  { id: "r10m", q: "q10m", dayNum: "11", rotulo: "Mais de 10 dias", curto: "> 10 d" },
  { id: "r15m", q: "q15m", dayNum: "60", rotulo: "Mais de 15 dias", curto: "> 15 d" },
] as const;
export type FaixaBL = (typeof FAIXAS_BL)[number];

/** pedaços que não se repetem (para empilhar nos gráficos): somam o total retido */
export const PEDACOS_BL = [
  { id: "p5", rotulo: "Até 5 dias", cls: "bl-a", de: (s: SomaBL) => s.r5 },
  { id: "p7", rotulo: "6 a 7 dias", cls: "bl-b", de: (s: SomaBL) => Math.max(0, s.r7 - s.r5) },
  { id: "p10", rotulo: "8 a 10 dias", cls: "bl-c", de: (s: SomaBL) => Math.max(0, s.r10 - s.r7) },
  { id: "p15", rotulo: "11 a 15 dias", cls: "bl-d", de: (s: SomaBL) => Math.max(0, s.r15 - s.r10) },
  { id: "p15m", rotulo: "Mais de 15 dias", cls: "bl-e", de: (s: SomaBL) => s.r15m },
] as const;

export const retidosBL = (s: SomaBL) => s.r15 + s.r15m;
/** taxa de retenção de uma faixa, em % (null quando não há nada a entregar) */
export const taxaBL = (s: SomaBL, f: FaixaBL) => (s[f.q] ? (s[f.id] / s[f.q]) * 100 : null);

export const somaVaziaBL = (): SomaBL => Object.fromEntries(CAMPOS_BL.map((c) => [c, 0])) as SomaBL;
export const somarBL = (a: SomaBL, b: SomaBL) => {
  for (const c of CAMPOS_BL) a[c] += b[c] || 0;
  return a;
};

export type TipoRede = "Base" | "Franquia" | "PA" | "DC";
export const tipoPeloNome = (rede: string): TipoRede => { const n = rede.trim(); return /^F\s/i.test(n) ? "Franquia" : /^PA[\s-]/i.test(n) ? "PA" : /^(DC|CD)[\s-]/i.test(n) ? "DC" : "Base"; };

export type LinhaBL = SomaBL & { base: Base; codigos: string[]; dias: Map<string, SomaBL> };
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
  return { linhas: [...linhas.values()], fora: [...fora.values()].sort((a, b) => retidosBL(b) - retidosBL(a)) };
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
  const lista: BacklogDia[] = [];
  for (let de = 0; de < 300000; de += 1000) {
    const { data, error } = await sb.from(VAR_BL[variante].tabela).select(`dia, codigo, rede, rede_chave, area, ${CAMPOS_BL.join(", ")}`)
      .gte("dia", ini).lte("dia", fim).order("dia").order("codigo").range(de, de + 999);
    if (error) throw error;
    lista.push(...((data ?? []) as unknown as BacklogDia[]));
    if (!data || data.length < 1000) break;
  }
  return lista;
}

export const fmtPctBL = (v: number | null, intl: string) => (v == null ? "—" : `${v.toLocaleString(intl, { maximumFractionDigits: v < 10 ? 2 : 1 })}%`);
