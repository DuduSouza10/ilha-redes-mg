import type { Base } from "./types";
import { chaveRede } from "./sla";

/* Contas do indicador Entregas - Bases e Franquias.
   Entregas = soma do signNum do JMS (pacotes assinados/entregues) de cada base ou franquia, por dia.
   PA e DC entram como unidades próprias (do lado das bases nos gráficos). SC não entra. */

export type EntregaDia = {
  dia: string;
  codigo: string;
  rede: string;
  rede_chave: string;
  franquia: string | null;
  cidade: string | null;
  coletados: number;
  enviados: number;
  chegadas: number;
  saida_entrega: number;
  entregues: number;
};

export type ColetaEN = {
  id: number;
  iniciado_em: string | null;
  concluido_em: string;
  dia_ini: string | null;
  dia_fim: string | null;
  dias_gravados: number | null;
  origem: "auto" | "manual";
  usuario_nome: string | null;
  registros: number | null;
  entregues: number | null;
  segundos: number | null;
  status: "ok" | "parcial" | "erro";
  aviso: string | null;
};

export type SomaEN = { entregues: number; saida_entrega: number; chegadas: number; coletados: number; enviados: number };
export const somaVaziaEN = (): SomaEN => ({ entregues: 0, saida_entrega: 0, chegadas: 0, coletados: 0, enviados: 0 });
export const somarEN = (a: SomaEN, b: SomaEN) => {
  a.entregues += b.entregues; a.saida_entrega += b.saida_entrega; a.chegadas += b.chegadas; a.coletados += b.coletados; a.enviados += b.enviados;
  return a;
};

export type TipoRede = "Base" | "Franquia" | "PA" | "DC";
/** franquia no JMS começa com "F " (F GUI-MG); o cadastro manda quando a base está nele */
export const tipoPeloNome = (rede: string): TipoRede => { const n = rede.trim(); return /^F\s/i.test(n) ? "Franquia" : /^PA[\s-]/i.test(n) ? "PA" : /^(DC|CD)[\s-]/i.test(n) ? "DC" : "Base"; };

export type LinhaEN = SomaEN & { base: Base; codigos: string[]; dias: Map<string, SomaEN>; diasComEntrega: number };
export type ForaEN = SomaEN & { rede: string; codigo: string; tipo: TipoRede; cidade: string | null; dias: Map<string, SomaEN> };
export type GrupoEN = SomaEN & { nome: string; bases: LinhaEN[] };

export function montarEN(bases: Base[], dados: EntregaDia[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const linhas = new Map<string, LinhaEN>();
  // SC não entra: o indicador é só de bases próprias e franquias
  for (const b of bases) if (b.tipo !== "SC") linhas.set(b.id, { base: b, ...somaVaziaEN(), codigos: [], dias: new Map(), diasComEntrega: 0 });
  const fora = new Map<string, ForaEN>();

  for (const d of dados) {
    const b = porChave.get(d.rede_chave) ?? porChave.get(chaveRede(d.rede));
    if (b?.tipo === "SC") continue;
    const alvo: (SomaEN & { dias: Map<string, SomaEN> }) = b
      ? linhas.get(b.id)!
      : fora.get(d.codigo) ?? (() => {
        const f: ForaEN = { rede: d.rede, codigo: d.codigo, tipo: tipoPeloNome(d.rede), cidade: d.cidade, ...somaVaziaEN(), dias: new Map() };
        fora.set(d.codigo, f);
        return f;
      })();
    somarEN(alvo, d);
    const sd = alvo.dias.get(d.dia) ?? somaVaziaEN();
    alvo.dias.set(d.dia, somarEN(sd, d));
    if (b) { const l = linhas.get(b.id)!; if (!l.codigos.includes(d.codigo)) l.codigos.push(d.codigo); }
  }
  for (const l of linhas.values()) l.diasComEntrega = [...l.dias.values()].filter((s) => s.entregues > 0).length;
  return { linhas: [...linhas.values()], fora: [...fora.values()].sort((a, b) => b.entregues - a.entregues) };
}

export function totalEN(ls: SomaEN[]) {
  const s = somaVaziaEN();
  for (const l of ls) somarEN(s, l);
  return s;
}

export function agruparEN(linhas: LinhaEN[], campo: "rm" | "supervisor" | "cidade"): GrupoEN[] {
  const m = new Map<string, GrupoEN>();
  for (const l of linhas) {
    const nome = (l.base[campo] ?? "").trim();
    const k = nome.toLocaleLowerCase("pt-BR");
    const g = m.get(k) ?? { nome, ...somaVaziaEN(), bases: [] };
    somarEN(g, l);
    g.bases.push(l);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => b.entregues - a.entregues);
}

export function serieEN(linhas: { dias: Map<string, SomaEN> }[], dias: string[]) {
  return dias.map((dia) => {
    const s = somaVaziaEN();
    for (const l of linhas) { const d = l.dias.get(dia); if (d) somarEN(s, d); }
    return { dia, ...s };
  });
}

/** busca as linhas de um período (o site guarda no máximo 1000 por pedido, então lê em partes) */
export async function buscarEntregas(sb: typeof import("./supabase").supabase, ini: string, fim: string) {
  const lista: EntregaDia[] = [];
  for (let de = 0; de < 300000; de += 1000) {
    const { data, error } = await sb.from("entregas_dias").select("dia, codigo, rede, rede_chave, franquia, cidade, coletados, enviados, chegadas, saida_entrega, entregues")
      .gte("dia", ini).lte("dia", fim).order("dia").order("codigo").range(de, de + 999);
    if (error) throw error;
    lista.push(...((data ?? []) as EntregaDia[]));
    if (!data || data.length < 1000) break;
  }
  return lista;
}
