import type { Base } from "./types";
import { chaveRede } from "./sla";
import { tipoPeloNome, type TipoRede } from "./backlog";

/* Monitoramento de coletas (JMS › Monitoramento de coletas, Regional MG, primeira dimensão).
   Por dia, o JMS conta quantos pedidos deveriam ser coletados e quantos foram, e lista os pedidos
   que ficaram sem coleta:
     dropoff = pedido deixado num ponto de coleta (ex.: YoYi!) que a rede ainda não buscou
     pickup  = pedido de coleta na loja do cliente que ainda não foi coletado
   O banco guarda hoje, ontem e anteontem; dias mais antigos se apagam sozinhos. */

export type TipoCO = "dropoff" | "pickup";
export const TIPOS_CO: { id: TipoCO; rotulo: string; curto: string; desc: string; cls: string }[] = [
  { id: "dropoff", rotulo: "Dropoff não coletados", curto: "Dropoff", desc: "Deixados num ponto de coleta e ainda não buscados pela rede", cls: "co-drop" },
  { id: "pickup", rotulo: "Pickup não coletados", curto: "Pickup", desc: "Coletas na loja do cliente que ainda não foram feitas", cls: "co-pick" },
];

export type ColetaDia = {
  dia: string; carga: number; area: string | null; coletado_em: string;
  taxa_loja: number | null; taxa_real: number | null;
  coletados: number; dropoff_previstos: number; pickup_previstos: number; dropoff_nao: number; pickup_nao: number; retirados: number;
  entrada_base: number; ensacados_base: number; expedidos_base: number; transito_base: number; transito_centro: number; transito_js: number;
  chegada_js: number; expedidos_js: number; transito_saida_js: number; chegada_centro: number; prob_tratados: number; prob_nao_tratados: number;
  lidos_dropoff: number | null; lidos_pickup: number | null;
};
export const CAMPOS_DIA_CO = [
  "coletados", "dropoff_previstos", "pickup_previstos", "dropoff_nao", "pickup_nao", "retirados", "entrada_base", "ensacados_base", "expedidos_base",
  "transito_base", "transito_centro", "transito_js", "chegada_js", "expedidos_js", "transito_saida_js", "chegada_centro", "prob_tratados", "prob_nao_tratados",
] as const;
export type CampoDiaCO = (typeof CAMPOS_DIA_CO)[number];

/** o caminho do pacote depois da coleta, na ordem da tela do JMS */
export const FLUXO_CO: { id: CampoDiaCO; rotulo: string; grupo: "coleta" | "base" | "consolidacao" | "centro" | "problema" }[] = [
  { id: "pickup_previstos", rotulo: "Pedidos para coletar", grupo: "coleta" },
  { id: "coletados", rotulo: "Coletados", grupo: "coleta" },
  { id: "retirados", rotulo: "Bipes de coleta", grupo: "coleta" },
  { id: "entrada_base", rotulo: "Entrada na base", grupo: "base" },
  { id: "ensacados_base", rotulo: "Ensacados na base", grupo: "base" },
  { id: "expedidos_base", rotulo: "Expedidos pela base", grupo: "base" },
  { id: "transito_base", rotulo: "Em trânsito saindo da base", grupo: "base" },
  { id: "transito_js", rotulo: "A caminho da consolidação", grupo: "consolidacao" },
  { id: "chegada_js", rotulo: "Chegada na consolidação", grupo: "consolidacao" },
  { id: "expedidos_js", rotulo: "Expedidos da consolidação", grupo: "consolidacao" },
  { id: "transito_saida_js", rotulo: "Em trânsito saindo da consolidação", grupo: "consolidacao" },
  { id: "transito_centro", rotulo: "A caminho do centro", grupo: "centro" },
  { id: "chegada_centro", rotulo: "Chegada no centro", grupo: "centro" },
  { id: "prob_tratados", rotulo: "Problemáticos tratados", grupo: "problema" },
  { id: "prob_nao_tratados", rotulo: "Problemáticos sem tratativa", grupo: "problema" },
];

export type PendenteCO = {
  dia: string; tipo: TipoCO; pedido: string;
  base_codigo: string | null; base: string | null; rm_jms: string | null; origem: string | null; ponto_codigo: string | null; ponto: string | null;
  cliente: string | null; loja: string | null; coletor: string | null; status: string | null;
  criado_em: string | null; prazo: string | null; recebido_ponto: string | null; primeiro_bipe: string | null;
  /** tudo o que o JMS mandou do pedido (só vem quando a pessoa abre o pedido ou na busca personalizada) */
  dados?: Record<string, unknown> | null;
};
const COLS_PEND = "dia, tipo, pedido, base_codigo, base, rm_jms, origem, ponto_codigo, ponto, cliente, loja, coletor, status, criado_em, prazo, recebido_ponto, primeiro_bipe";

export type ColetaCO = {
  id: number; carga: number | null; iniciado_em: string | null; concluido_em: string; dia_ini: string | null; dia_fim: string | null; dias_gravados: number | null;
  origem: "auto" | "manual"; usuario_nome: string | null; pendentes: number | null; previstos: number | null; segundos: number | null; status: "ok" | "parcial" | "erro"; aviso: string | null;
};

type SB = typeof import("./supabase").supabase;

/** os dias guardados e os pedidos não coletados de cada um (o banco devolve no máximo 1000 por pedido) */
export async function buscarColetasBanco(sb: SB) {
  const { data: d, error: e1 } = await sb.from("coleta_dias").select(`dia, carga, area, coletado_em, taxa_loja, taxa_real, lidos_dropoff, lidos_pickup, ${CAMPOS_DIA_CO.join(", ")}`).order("dia");
  if (e1) throw e1;
  const dias = ((d ?? []) as unknown as ColetaDia[]).map((x) => ({ ...x, carga: Number(x.carga), taxa_loja: x.taxa_loja == null ? null : Number(x.taxa_loja), taxa_real: x.taxa_real == null ? null : Number(x.taxa_real) }));
  const pendentes: PendenteCO[] = [];
  await Promise.all(dias.map(async (dia) => {
    for (let de = 0; de < 200000; de += 1000) {
      const { data, error } = await sb.from("coleta_pendentes").select(COLS_PEND).eq("dia", dia.dia).eq("carga", dia.carga).order("tipo").order("pedido").range(de, de + 999);
      if (error) throw error;
      pendentes.push(...((data ?? []) as unknown as PendenteCO[]));
      if (!data || data.length < 1000) break;
    }
  }));
  return { dias, pendentes };
}

/** tudo o que o JMS mandou de um pedido (para a aba "Monitoramento" do pedido) */
export async function dadosPendente(sb: SB, p: Pick<PendenteCO, "dia" | "tipo" | "pedido">) {
  const { data } = await sb.from("coleta_pendentes").select("dados").eq("dia", p.dia).eq("tipo", p.tipo).eq("pedido", p.pedido).order("carga", { ascending: false }).limit(1).maybeSingle();
  return ((data as { dados?: Record<string, unknown> } | null)?.dados ?? null);
}

/* ---------- contas ---------- */

export type SomaCO = { dropoff: number; pickup: number };
export const totalCO = (s: SomaCO) => s.dropoff + s.pickup;
const vazia = (): SomaCO => ({ dropoff: 0, pickup: 0 });

export type LinhaCO = SomaCO & { base: Base; pedidos: PendenteCO[]; pontos: Set<string>; dias: Map<string, SomaCO> };
export type ForaCO = SomaCO & { rede: string; codigo: string; tipo: TipoRede; pedidos: PendenteCO[] };
export type GrupoCO = SomaCO & { nome: string; bases: LinhaCO[] };

export function montarCO(bases: Base[], pendentes: PendenteCO[]) {
  const porChave = new Map<string, Base>();
  for (const b of bases) porChave.set(chaveRede(b.nome), b);
  const linhas = new Map<string, LinhaCO>();
  for (const b of bases) linhas.set(b.id, { base: b, ...vazia(), pedidos: [], pontos: new Set(), dias: new Map() });
  const fora = new Map<string, ForaCO>();
  for (const p of pendentes) {
    const b = porChave.get(chaveRede(p.base));
    if (b) {
      const l = linhas.get(b.id)!;
      l[p.tipo]++; l.pedidos.push(p);
      if (p.ponto) l.pontos.add(p.ponto);
      const d = l.dias.get(p.dia) ?? vazia(); d[p.tipo]++; l.dias.set(p.dia, d);
    } else {
      const k = p.base_codigo || p.base || "—";
      const f = fora.get(k) ?? { rede: p.base || "—", codigo: p.base_codigo || "", tipo: tipoPeloNome(p.base || ""), ...vazia(), pedidos: [] };
      f[p.tipo]++; f.pedidos.push(p);
      fora.set(k, f);
    }
  }
  return { linhas: [...linhas.values()], fora: [...fora.values()].sort((a, b) => totalCO(b) - totalCO(a)) };
}

export function somarCO(ls: SomaCO[]) {
  const s = vazia();
  for (const l of ls) { s.dropoff += l.dropoff; s.pickup += l.pickup; }
  return s;
}

export function agruparCO(linhas: LinhaCO[], campo: "rm" | "supervisor"): GrupoCO[] {
  const m = new Map<string, GrupoCO>();
  for (const l of linhas) {
    if (!totalCO(l)) continue;
    const nome = (l.base[campo] ?? "").trim();
    const k = nome.toLocaleLowerCase("pt-BR");
    const g = m.get(k) ?? { nome, ...vazia(), bases: [] };
    g.dropoff += l.dropoff; g.pickup += l.pickup; g.bases.push(l);
    m.set(k, g);
  }
  return [...m.values()].sort((a, b) => totalCO(b) - totalCO(a));
}

/** contagem por um campo do pedido (origem, ponto de coleta, loja…) */
export function contarPor(pedidos: PendenteCO[], campo: (p: PendenteCO) => string | null) {
  const m = new Map<string, SomaCO & { nome: string; base: string | null }>();
  for (const p of pedidos) {
    const nome = (campo(p) ?? "").trim() || "—";
    const x = m.get(nome) ?? { nome, ...vazia(), base: p.base };
    x[p.tipo]++;
    m.set(nome, x);
  }
  return [...m.values()].sort((a, b) => totalCO(b) - totalCO(a));
}

/** soma dos dias escolhidos; as taxas do período são ponderadas pelos pedidos para coletar */
export function resumoDias(dias: ColetaDia[]) {
  const s = Object.fromEntries(CAMPOS_DIA_CO.map((c) => [c, 0])) as Record<CampoDiaCO, number>;
  for (const d of dias) for (const c of CAMPOS_DIA_CO) s[c] += Number(d[c]) || 0;
  const pesos = dias.reduce((a, d) => a + (d.pickup_previstos || 0), 0);
  const media = (k: "taxa_loja" | "taxa_real") => {
    const ds = dias.filter((d) => d[k] != null);
    if (!ds.length) return null;
    if (ds.length === 1) return ds[0][k];
    return pesos ? ds.reduce((a, d) => a + (d[k] as number) * (d.pickup_previstos || 0), 0) / pesos : ds.reduce((a, d) => a + (d[k] as number), 0) / ds.length;
  };
  return { ...s, taxa_loja: media("taxa_loja"), taxa_real: media("taxa_real") };
}

/** o status vem com chinês ("Dropoff已收件"): fica a versão em português */
const STATUS_CO: Record<string, string> = { "Dropoff已收件": "Recebido no ponto de coleta", "已揽收": "Coletado", "待揽收": "Aguardando coleta", "已取消": "Cancelado" };
export function statusCO(s: string | null) {
  if (!s) return null;
  if (STATUS_CO[s]) return STATUS_CO[s];
  const pt = s.replace(/[　-鿿＀-￯]+/g, " ").replace(/\./g, " ").replace(/\s+/g, " ").trim();
  return pt || s;
}

/** horas entre dois horários "2026-12-10 14:45:13" (null se faltar algum) */
export function horasEntre(a: string | null, b: string | null) {
  if (!a || !b) return null;
  const x = Date.parse(a.replace(" ", "T")), y = Date.parse(b.replace(" ", "T"));
  return Number.isFinite(x) && Number.isFinite(y) ? (y - x) / 3600000 : null;
}
/** horas desde que o pedido chegou ao ponto (ou foi criado) até agora, no horário de Brasília */
export function horasParado(p: PendenteCO, agoraBR: string) {
  return horasEntre(p.recebido_ponto || p.primeiro_bipe || p.criado_em, agoraBR);
}
export function fmtHoras(h: number | null, intl: string, t: (k: string, v?: Record<string, string | number>) => string) {
  if (h == null || h < 0) return "—";
  if (h < 1) return t("{n} min", { n: Math.max(1, Math.round(h * 60)) });
  if (h < 48) return t("{n} h", { n: Math.round(h).toLocaleString(intl) });
  return t("{n} dias", { n: Math.floor(h / 24) });
}
/** prazo de coleta já passou? */
export const atrasado = (p: PendenteCO, agoraBR: string) => !!p.prazo && p.prazo < agoraBR;

/** nomes dos campos do JMS, para a aba com tudo o que veio do pedido */
export const CAMPOS_JMS_CO: [string, string][] = [
  ["billcode", "Pedido"], ["proxyAreaName", "Regional"], ["rmName", "RM no JMS"], ["pickNetworkCode", "Código da base"], ["pickNetworkName", "Base de coleta"],
  ["orderSourceName", "Origem do pedido"], ["stationCode", "Código do ponto de coleta"], ["stationName", "Ponto de coleta"], ["customerCode", "Código do cliente"],
  ["customerName", "Cliente"], ["shopName", "Loja"], ["shopId", "Código da loja"], ["pickStaffCode", "Código do coletor"], ["pickStaffName", "Coletor"],
  ["status", "Situação"], ["inputTime", "Pedido criado em"], ["firstScantime", "Primeiro bipe"], ["collectionTime", "Recebido no ponto em"],
  ["bestPickTimeStart", "Prazo para coletar"], ["takingTime", "Coletado em"], ["connectorsTime", "Entregue ao motorista em"],
  ["networkWarehousingTime", "Entrada na base"], ["networkBagTime", "Ensacado na base"], ["networkSendTime", "Expedido pela base"], ["networkNextstationType", "Próxima parada"],
  ["networkClosureTime", "Fechamento na base"], ["jsArrivalTime", "Chegada na consolidação"], ["maxJsArrivalTime", "Prazo de chegada na consolidação"],
  ["jsBagTime", "Ensacado na consolidação"], ["jsSendTime", "Expedido da consolidação"], ["maxJsSendTime", "Prazo de saída da consolidação"], ["jsClosureTime", "Fechamento na consolidação"],
  ["centerArrivalTime", "Chegada no centro"], ["centerBagTime", "Ensacado no centro"], ["centerSendTime", "Expedido do centro"], ["maxNetworkArrivalTime", "Prazo de chegada na base de entrega"],
  ["deliverTime", "Saída para entrega"], ["signTime", "Entregue em"], ["rowStatus", "Situação da linha"], ["proxyAreaCode", "Código da regional"],
];

/** tudo o que o JMS mandou de cada pedido guardado (para o Excel), chave "dia|tipo|pedido" */
export async function dadosCompletos(sb: SB, dias: Pick<ColetaDia, "dia" | "carga">[]) {
  const m = new Map<string, Record<string, unknown>>();
  await Promise.all(dias.map(async (d) => {
    for (let de = 0; de < 200000; de += 1000) {
      const { data, error } = await sb.from("coleta_pendentes").select("tipo, pedido, dados").eq("dia", d.dia).eq("carga", d.carga).order("tipo").order("pedido").range(de, de + 999);
      if (error) throw error;
      for (const x of (data ?? []) as { tipo: string; pedido: string; dados: Record<string, unknown> }[]) m.set(`${d.dia}|${x.tipo}|${x.pedido}`, x.dados);
      if (!data || data.length < 1000) break;
    }
  }));
  return m;
}
