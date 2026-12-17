import type { Base } from "./types";

/* Contas do indicador SLA.
   SLA = entregues no prazo ÷ (no prazo + fora do prazo + vencidos sem entrega).
   Pendentes (ainda dentro do prazo) ficam fora da conta até o prazo vencer. */

export type SlaDia = {
  dia: string;
  rede: string;
  rede_chave: string;
  total: number;
  no_prazo: number;
  fora_prazo: number;
  vencidos: number;
  pendentes: number;
  coletado_em: string;
};

export type Coleta = {
  id: number;
  iniciado_em: string | null;
  concluido_em: string;
  dia_ini: string | null;
  dia_fim: string | null;
  dias_gravados: number;
  origem: "auto" | "manual";
  usuario_nome: string | null;
  registros: number | null;
  total_jms: number | null;
  paginas: number | null;
  segundos: number | null;
  status: "ok" | "parcial" | "erro";
  aviso: string | null;
};

export type Soma = { total: number; no_prazo: number; fora_prazo: number; vencidos: number; pendentes: number };
export const somaVazia = (): Soma => ({ total: 0, no_prazo: 0, fora_prazo: 0, vencidos: 0, pendentes: 0 });
export const somar = (a: Soma, b: Soma) => {
  a.total += b.total; a.no_prazo += b.no_prazo; a.fora_prazo += b.fora_prazo; a.vencidos += b.vencidos; a.pendentes += b.pendentes;
  return a;
};
export const contaveis = (s: Soma) => s.no_prazo + s.fora_prazo + s.vencidos;
/** SLA em %, com uma casa; null quando ainda não há nada com prazo vencido ou entregue */
export const sla = (s: Soma): number | null => {
  const d = contaveis(s);
  return d ? Math.round((s.no_prazo / d) * 10000) / 100 : null;   // 2 casas, igual ao site
};
export const fmtPct = (v: number | null, intl = "pt-BR") =>
  v == null ? "—" : `${v.toLocaleString(intl, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** nome da base no formato usado para casar cadastro e JMS: maiúsculo e sem espaços ("AFS -MG" = "AFS-MG") */
export const chaveRede = (s: string | null | undefined) => (s ?? "").trim().replace(/\s+/g, "").toUpperCase();

export type LinhaBase = Soma & { base: Base; sla: number | null; dias: Map<string, Soma> };
export type LinhaGrupo = Soma & { nome: string; sla: number | null; bases: LinhaBase[] };

/** PA fora do cadastro: pelo nome (ex.: "PA BETIM-MG") */
export const ehPA = (nome: string | null | undefined) => /^PA[\s-]/i.test(String(nome ?? "").trim());

export function montar(bases: Base[], dados: SlaDia[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);

  const linhas = new Map<string, LinhaBase>();
  // PA não entra no SLA
  for (const b of bases) if (b.tipo !== "PA") linhas.set(b.id, { base: b, ...somaVazia(), sla: null, dias: new Map() });

  const foraCadastro = new Map<string, Soma & { rede: string }>();
  const diasComDados = new Set<string>();

  for (const d of dados) {
    diasComDados.add(d.dia);
    const b = porChave.get(d.rede_chave) ?? porChave.get(chaveRede(d.rede));
    if (b?.tipo === "PA" || (!b && ehPA(d.rede))) continue;
    if (!b) {
      const f = foraCadastro.get(d.rede_chave) ?? { rede: d.rede, ...somaVazia() };
      somar(f, d);
      foraCadastro.set(d.rede_chave, f);
      continue;
    }
    const l = linhas.get(b.id)!;
    somar(l, d);
    const sd = l.dias.get(d.dia) ?? somaVazia();
    l.dias.set(d.dia, somar(sd, d));
  }
  for (const l of linhas.values()) l.sla = sla(l);

  return {
    linhas: [...linhas.values()],
    foraCadastro: [...foraCadastro.values()].sort((a, b) => b.total - a.total),
    diasComDados,
  };
}

export function agruparPor(linhas: LinhaBase[], campo: "rm" | "supervisor"): LinhaGrupo[] {
  const m = new Map<string, LinhaGrupo>();
  for (const l of linhas) {
    const nome = (l.base[campo] ?? "").trim();
    const k = nome.toLocaleLowerCase("pt-BR");
    const g = m.get(k) ?? { nome, ...somaVazia(), sla: null, bases: [] };
    somar(g, l);
    g.bases.push(l);
    m.set(k, g);
  }
  const lista = [...m.values()];
  for (const g of lista) g.sla = sla(g);
  return lista.sort((a, b) => (!a.nome ? 1 : !b.nome ? -1 : (b.sla ?? -1) - (a.sla ?? -1) || b.total - a.total));
}

export function totalDe(linhas: LinhaBase[]) {
  return linhas.reduce((a, l) => somar(a, l), somaVazia());
}

export function seriePorDia(linhas: LinhaBase[], dias: string[]) {
  return dias.map((dia) => {
    const s = somaVazia();
    for (const l of linhas) { const d = l.dias.get(dia); if (d) somar(s, d); }
    return { dia, ...s, sla: sla(s) };
  });
}

/* datas */
export const hojeBR = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
export function somarDias(dia: string, n: number) {
  const d = new Date(dia + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export function diasEntre(ini: string, fim: string) {
  const r: string[] = [];
  for (let d = ini; d <= fim && r.length < 400; d = somarDias(d, 1)) r.push(d);
  return r;
}
export const fmtDia = (dia: string, intl = "pt-BR", opts: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit" }) =>
  new Date(dia + "T12:00:00Z").toLocaleDateString(intl, { timeZone: "UTC", ...opts });
