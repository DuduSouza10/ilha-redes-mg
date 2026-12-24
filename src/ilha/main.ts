import "@fontsource-variable/inter";
/* cabeça do Maomao sem os olhos + os olhos originais numa camada própria: parados ficam idênticos à imagem; a camada pisca, dorme e segue o mouse */
import MAOMAO from "./maomao.png";
import MAOMAO_OLHOS from "./maomao-olhos.png";
import { domToPng } from "modern-screenshot";
import { getCurrentWindow, currentMonitor, monitorFromPoint, availableMonitors, primaryMonitor, LogicalSize, LogicalPosition, PhysicalPosition, type Monitor } from "@tauri-apps/api/window";
import { listen, emit } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { isPermissionGranted, requestPermission, sendNotification } from "@tauri-apps/plugin-notification";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { openUrl } from "@tauri-apps/plugin-opener";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { eu, sair, pode, perfilGuardado, aoVivo, ultimaLeituraSla } from "../redes/cliente";
import { mudouAqui, trazerDaConta, assinatura, modoConta, usarDaConta, usarDestePc } from "../comum/conta";
import { lerFoto, total, grupos, porBase, desc, CHAVES, type Chave, type Foto, type Ind } from "../redes/indicadores";
import { situacaoDe, type Rastreio } from "../redes/site/rastreio";
import type { Perfil } from "../redes/site/types";
import { lerCfg, gravarCfg, PADRAO, LOOKS, ACC, EASE, ZOOM, CORES, SITE, OLHOS, BOLINHAS, BOLPOS, SATS, lerExtStatus, gravarExtStatus, versaoMenor, dockAltura, type Cfg } from "../comum/config";

/* A janela da ilha cobre a área de trabalho inteira e é transparente. A ilha anda e muda de
   tamanho só com CSS (nada de redimensionar janela no meio da animação, que era o que travava).
   O Rust deixa os cliques passarem para o que está embaixo sempre que o mouse está fora dela. */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const isl = $("#isl");
const win = getCurrentWindow();
/** ilhas extras (uma por monitor a mais, no modo "todos") só mostram; alertas, lembretes e atualizações ficam com a principal */
const secundaria = win.label !== "ilha";
const RM_ = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pad = (n: number) => String(n).padStart(2, "0");
const hm = (d: Date) => pad(d.getHours()) + ":" + pad(d.getMinutes());
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const FMT = {
  pct: (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%"),
  int: (v: number | null) => (v == null ? "—" : Math.round(v).toLocaleString("pt-BR")),
};
const fmt = (i: Ind, v: number | null) => FMT[i.f](v);
const ha = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "Atualizado agora" : m < 60 ? `Atualizado há ${m} min` : `Atualizado às ${hm(new Date(iso))}`;
};
const mmss = (s: number) => (isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}` : "0:00");

const SV = (d: string, w = 1.8) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const IC: Record<string, string> = {
  sla: SV('<circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.4"/>', 1.9),
  semmov: SV('<rect x="2.5" y="3.5" width="11" height="9.5" rx="2"/><path d="M6.5 6.5v3.5M9.5 6.5v3.5"/>', 1.9),
  entregas: SV('<path d="M1.5 4h8v6.5h-8zM9.5 6.5h3l2 2.2v1.8h-5"/><circle cx="4.5" cy="12" r="1.4"/><circle cx="11.5" cy="12" r="1.4"/>'),
  backlog: SV('<path d="M2 5l6-3 6 3-6 3zM2 8l6 3 6-3M2 11l6 3 6-3"/>'),
  coletas: SV('<path d="M3 7h10v6.5H3zM8 1.5v7M5.5 4L8 1.5 10.5 4"/>'),
  pkg: SV('<path d="M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6"/>'),
  inbox: SV('<path d="M2 9.5 3.8 3.5h8.4L14 9.5V13H2zM2 9.5h3.5l1 1.5h3l1-1.5H14"/>'),
  bell: SV('<path d="M4 7a4 4 0 0 1 8 0v3l1.5 2h-11L4 10zM6.5 14h3"/>'),
  up: SV('<path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/>', 1.9),
  exp: SV('<path d="M9 2h5v5M7 14H2V9M14 2 9 7M2 14l5-5"/>'),
  x: SV('<path d="M3 3l10 10M13 3 3 13"/>'),
  home: SV('<path d="M2.5 7.5 8 3l5.5 4.5V13a.5.5 0 0 1-.5.5H10V10H6v3.5H3a.5.5 0 0 1-.5-.5z"/>'),
  chart: SV('<path d="M2.5 13.5h11M4.5 11V8M8 11V4.5M11.5 11V6.5"/>'),
  music: SV('<path d="M6 12V3.5l7-1.5V10.5"/><circle cx="4.5" cy="12" r="1.8"/><circle cx="11.5" cy="10.5" r="1.8"/>'),
  chat: SV('<path d="M2.5 4a1.5 1.5 0 0 1 1.5-1.5h8A1.5 1.5 0 0 1 13.5 4v5.5A1.5 1.5 0 0 1 12 11H7l-3 2.5V11A1.5 1.5 0 0 1 2.5 9.5z"/>'),
  paint: SV('<circle cx="8" cy="8" r="5.5"/><circle cx="6" cy="6.5" r=".8" fill="currentColor"/><circle cx="9.5" cy="5.8" r=".8" fill="currentColor"/><circle cx="10.5" cy="9" r=".8" fill="currentColor"/>'),
  cal: SV('<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>'),
  filter: SV('<path d="M2.5 3.5h11L9.2 8.6v4l-2.4 1.2V8.6z"/>'),
  user: SV('<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 13.5a5.2 5.2 0 0 1 10.4 0"/>'),
  refresh: SV('<path d="M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3"/>'),
  pin: SV('<path d="M10 2.5 13.5 6 11 7.5 8.5 10 9 13 3 7l3 .5L8.5 5z"/><path d="M5.5 10.5 2.5 13.5"/>'),
  sliders: SV('<path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6"/><circle cx="10" cy="4.5" r="1.5"/><circle cx="6" cy="11.5" r="1.5"/>'),
  site: SV('<circle cx="8" cy="8" r="5.8"/><path d="M2.2 8h11.6M8 2.2c1.8 1.6 2.6 3.6 2.6 5.8S9.8 12.2 8 13.8C6.2 12.2 5.4 10.2 5.4 8S6.2 3.8 8 2.2z"/>'),
  prev: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M3 3h2v10H3zM14 3v10L6 8z"/></svg>',
  next: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M11 3h2v10h-2zM2 3v10l8-5z"/></svg>',
  play: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4.5 2.5v11l9-5.5z"/></svg>',
  pause: '<svg viewBox="0 0 16 16" fill="currentColor"><path d="M4 2.5h3v11H4zM9 2.5h3v11H9z"/></svg>',
};
const FXC = ["#7be0a0", "#c8e86a", "#ffd166", "#ffb347", "#ff7f50", "#ff5a4e", "#d6293e"];
const FXMIN: Partial<Record<Chave, number[]>> = { backlog: [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5], semmov: [6, 8, 15] };

/* ---------- estado ---------- */
let cfg: Cfg = lerCfg();
let perfil: Perfil | null = null;
let foto: Foto | null = null;
let carregando = false;
let S = "idle", rid = 0, autoT = 0, slot = 0, live = 0;
/* ---------- consulta por data: null = hoje, ao vivo ---------- */
let diaSel: string | null = null;
const hojeLocal = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "America/Sao_Paulo" }).format(new Date());
const maisDias = (dia: string, n: number) => { const d = new Date(dia + "T12:00:00"); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const diaCurto = (dia: string) => new Date(dia + "T12:00:00").toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }).replace(".", "");
/** acha uma data no texto: hoje, ontem, anteontem, 10/12, 10/12/2026, dia 10, há 3 dias, segunda… */
function acharData(l: string): { dia: string | null; resto: string } | null {
  const hoje = hojeLocal(), tira = (re: RegExp) => l.replace(re, " ").replace(/\s+/g, " ").trim();
  let m: RegExpMatchArray | null;
  if ((m = l.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
    const a = m[3] ? (m[3].length === 2 ? "20" + m[3] : m[3]) : hoje.slice(0, 4);
    let dia = `${a}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
    if (!m[3] && dia > hoje) dia = `${+a - 1}${dia.slice(4)}`;
    return { dia: dia >= hoje ? null : dia, resto: tira(/\b(?:em |no dia |dia |de )?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/) };
  }
  if (/\banteontem\b/.test(l)) return { dia: maisDias(hoje, -2), resto: tira(/\b(?:de )?anteontem\b/) };
  if (/\bontem\b/.test(l)) return { dia: maisDias(hoje, -1), resto: tira(/\b(?:de )?ontem\b/) };
  if ((m = l.match(/\b(?:ha|faz) (\d{1,2}) dias?\b/))) return { dia: maisDias(hoje, -+m[1]), resto: tira(/\b(?:de )?(?:ha|faz) \d{1,2} dias?\b/) };
  if ((m = l.match(/\bdia (\d{1,2})\b/))) {
    let dia = hoje.slice(0, 8) + m[1].padStart(2, "0");
    if (dia > hoje) { const d = new Date(hoje + "T12:00:00"); d.setMonth(d.getMonth() - 1); dia = d.toISOString().slice(0, 8) + m[1].padStart(2, "0"); }
    return { dia: dia >= hoje ? null : dia, resto: tira(/\b(?:no |do |de )?dia \d{1,2}\b/) };
  }
  const sem = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"].findIndex((d) => new RegExp(`\\b${d}(?:-feira)?(?: passada)?\\b`).test(l));
  if (sem >= 0) {
    const d = new Date(hoje + "T12:00:00"); let n = (d.getDay() - sem + 7) % 7; if (n === 0) n = 7;
    return { dia: maisDias(hoje, -n), resto: tira(new RegExp(`\\b(?:de |na |no )?${["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"][sem]}(?:-feira)?(?: passada)?\\b`)) };
  }
  if (/\b(hoje|agora|ao vivo)\b/.test(l)) return { dia: null, resto: tira(/\b(?:de )?(?:hoje|agora|ao vivo)\b/) };
  return null;
}
/** troca o dia consultado e relê os indicadores */
async function mudarDia(dia: string | null) {
  if (dia && dia >= hojeLocal()) dia = null;
  if (dia === diaSel) return;
  diaSel = dia;
  await atualizar(true);
}
/** visão geral aberta no painel: uma base, uma RM ou um supervisor */
let vis: { tipo: "base" | "rm" | "sup"; nome: string } | null = null;
let tab = "inicio", pi: Chave = "sla", pg: "base" | "rm" | "sup" = "base", prm = "", psup = "", pq = "", dd: string | null = null;
let hist: any[] = [], last: any = null, navBack = false;
let atualizacao: Update | null = null;
let modoBolha = localStorage.getItem("ilha-bolha") === "1";
const log: [string, string][] = [["mx", 'Oi! Pergunte algo como "SLA por RM" ou "backlog acima de 5 dias".']];
type Lembrete = { t: string; em: number; d: boolean; avisado?: boolean };
let rems: Lembrete[] = [];
try { rems = JSON.parse(localStorage.getItem("ilha-lembretes") || "[]"); } catch { rems = []; }
const salvarRems = () => { try { localStorage.setItem("ilha-lembretes", JSON.stringify(rems)); } catch { /* sem espaço */ } };
const quando = (ms: number) => { const d = new Date(ms), h = new Date(); const am = new Date(h.getTime() + 864e5); return (d.toDateString() === h.toDateString() ? "hoje " : d.toDateString() === am.toDateString() ? "amanhã " : d.toLocaleDateString("pt-BR") + " ") + hm(d); };
const nome = () => cfg.apelido?.trim() || perfil?.nome?.split(" ")[0] || "você";

const inds = () => CHAVES.filter((k) => foto?.inds[k]).map((k) => foto!.inds[k]!) as Ind[];
const ind = (k: Chave) => foto?.inds[k] as Ind | undefined;
/* ---------- escopo dos cards: regional, uma RM, um supervisor ou uma base ----------
   Os cards (notch, painel inicial, bolinha, resumo, Início) usam indC/indsC; as páginas de indicadores e a busca continuam com tudo. */
/** cargo "Só as franquias" (o banco já entrega só as franquias): a visão geral se chama "Franquias MG" */
const soFranquias = () => !!perfil && !perfil.dev && !!(perfil.permissoes as Record<string, boolean> | undefined)?.["escopo.franquias"];
const GERAL = () => (soFranquias() ? "Franquias MG" : "Regional MG");
const escopoAtivo = () => (cfg.escopo && cfg.escopo.tipo !== "geral" && cfg.escopo.nome ? cfg.escopo : null);
function escopoNome(curto = false) {
  const e = escopoAtivo();
  if (!e) return GERAL();
  return e.tipo === "rm" ? `RM ${e.nome}` : e.tipo === "sup" ? `${curto ? "Sup." : "Supervisor"} ${e.nome}` : e.nome;
}
const naEscopo = (e: NonNullable<ReturnType<typeof escopoAtivo>>) => (l: { nome: string; rm: string; sup: string }) => (e.tipo === "base" ? l.nome === e.nome : l[e.tipo as "rm" | "sup"] === e.nome);
let escMemo: { em: number; chave: string; m: Map<Chave, Ind> } = { em: -1, chave: "", m: new Map() };
function indC(k: Chave): Ind | undefined {
  const I = ind(k), e = escopoAtivo();
  if (!I || !e) return I;
  const chave = e.tipo + "|" + e.nome, em = foto?.em ?? 0;
  if (escMemo.em !== em || escMemo.chave !== chave) escMemo = { em, chave, m: new Map() };
  let X = escMemo.m.get(k);
  if (!X) {
    const Y: Ind = { ...I, linhas: I.linhas.filter(naEscopo(e)), serie: null, aviso: undefined };
    X = Y; escMemo.m.set(k, Y);
    // a curva do dia só dessas unidades vem do banco: quando chegar, redesenha a tela aberta
    if (I.curvaDe && Y.linhas.length) {
      const memo = escMemo;
      I.curvaDe(Y.linhas).then((sr) => { if (!sr || escMemo !== memo) return; Y.serie = sr; redesenhar(); }).catch(() => {});
    }
  }
  return X.linhas.length ? X : undefined;
}
/** o indicador como as telas mostram: com "Ver dados de" escolhido, só as unidades escolhidas */
const indP = (k: Chave) => (escopoAtivo() ? indC(k) : ind(k));
function redesenhar() {
  if (S === "panel" && !/lembretes|conta/.test(tab) && !(document.activeElement instanceof HTMLInputElement)) repm();
  else if (S === "home") homeCard();
  else if (S === "idle") idle();
}
const indsC = () => inds().map((I) => indC(I.key)).filter(Boolean) as Ind[];
function mudarEscopo(tipo: Cfg["escopo"]["tipo"], nome = "") {
  cfg.escopo = { tipo, nome: tipo === "geral" ? "" : nome };
  gravarCfg(cfg);
  emit("cfg", { recarregar: false }).catch(() => {});
  idle(true);
}
const baixo = (i: Ind, v: number | null) => i.meta != null && v != null && v < i.meta;
const repouso = () => (modoBolha ? "bolha" : "idle");
const k_ = () => Math.max(0.8, Math.min(1.3, Number(cfg.escala) || ZOOM[cfg.size] || 1));

/* ---------- aparência e posição ---------- */
function applyCfg() {
  const r = document.documentElement.style;
  r.setProperty("--acc", cfg.acc); r.setProperty("--ez", EASE[cfg.ease][0]); r.setProperty("--dur", EASE[cfg.ease][1]);
  isl.dataset.look = cfg.look; (isl.style as any).zoom = String(k_());
  isl.classList.toggle("olho-fixo", !cfg.olhosSeguem); if (!cfg.olhosSeguem) isl.classList.remove("espia");
  isl.style.setProperty("--satk", String(Math.min(4, Math.max(0.7, Number(cfg.satLarg) || 1))));
  isl.dataset.olhos = cfg.olhos; isl.dataset.bol = cfg.bolinha; bolKey = "";
  isl.classList.toggle("sem-barra", !cfg.barra); isl.classList.toggle("capa-fixa", !cfg.capaGira);
}

/** área de trabalho (sem a barra de tarefas) de um monitor, em px lógicos */
let primNome: string | null = null;
/** a barra de menus fica sempre à mostra nessa tela */
function temBarra(mon: Monitor) {
  if (!cfg.menuOn) return false;
  const t = cfg.menuTela || "todas";
  return t === "todas" || (t === "principal" ? mon.name === primNome : mon.name === t);
}
function areaDe(mon: Monitor) {
  const s = mon.scaleFactor, wa = (mon as any).workArea ?? { position: mon.position, size: mon.size };
  // com a barra de menus nesta tela, o notch vira parte dela (como no Mac): a ilha começa no alto da tela,
  // por cima da barra, mesmo com a área livre das janelas começando abaixo dela
  if (temBarra(mon)) {
    const fim = wa.position.y + wa.size.height;
    return { x: wa.position.x / s, y: mon.position.y / s, w: wa.size.width / s, h: (fim - mon.position.y) / s };
  }
  return { x: wa.position.x / s, y: wa.position.y / s, w: wa.size.width / s, h: wa.size.height / s };
}
/** a barra de menus está ligada na tela desta ilha: o notch fica unido a ela */
let barraUnida = false;
/* com algo em tela cheia (vídeo, F11) a barra de menus some e o notch some junto; os dois voltam quando o
   mouse encosta no alto da tela. A ilha confere sozinha (não depende do aviso da barra) */
let tcOculto = false, tcRevelado = false, tcSaiu = 0;
setInterval(async () => {
  if (!barraUnida) { if (tcOculto) { tcOculto = false; isl.classList.remove("sob-tela-cheia", "sumiu"); area(); } return; }
  const tc = await invoke<boolean>("dock_tela_cheia").catch(() => false);
  let oculto = false;
  if (tc) {
    const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
    const y = p ? p[1] : 999, x = p ? p[0] : -1;
    const naTela = x >= 0 && x <= innerWidth;
    if (!tcRevelado && naTela && y <= 1) { tcRevelado = true; tcSaiu = 0; }
    else if (tcRevelado) {
      if (naTela && y <= ALT_BARRA + 10 || S !== "idle") tcSaiu = 0;
      else if (!tcSaiu) tcSaiu = Date.now();
      else if (Date.now() - tcSaiu > 450) tcRevelado = false;
    }
    oculto = !tcRevelado && S === "idle";
  } else tcRevelado = false;
  if (oculto !== tcOculto) {
    tcOculto = oculto; isl.classList.toggle("sob-tela-cheia", oculto);
    if (!oculto) isl.classList.remove("sumiu");
    setTimeout(() => { area(); if (tcOculto) isl.classList.add("sumiu"); }, 320);
  }
}, 250);

let satAnt = 0;
/** notch com o indicador colado: a peça inteira (notch + indicador) fica no meio da tela, não só o notch */
function centralizarUnida() {
  if (!barraUnida || S !== "idle") return;
  const k = k_(), t = alvo("idle");
  const sat = isl.classList.contains("com-sat") ? $("#sat").getBoundingClientRect().width - 12 * k : 0;
  const left = Math.max(0, (innerWidth - t.ww - Math.max(0, sat)) / 2) / k + "px";
  if (isl.style.left !== left) isl.style.left = left;
  // o indicador colado muda de largura sozinho (rodízio): a área do clique acompanha
  const l = Math.round(sat);
  if (l !== satAnt) { satAnt = l; clearTimeout(areaT); areaT = window.setTimeout(() => area(), 700); }
}
/** altura da barra de menus: nos MacBook com notch a barra tem a altura do notch */
const ALT_BARRA = 32;
let monsChave = "";
/** põe a janela no monitor escolhido e, no modo "todos", abre uma ilha extra em cada outro monitor */
let semTela = 0;
/* uma cobertura de cada vez: na abertura ela era chamada duas vezes juntas e as duas criavam o notch da
   outra tela, sobrando um notch parado por cima do certo */
let filaCobrir: Promise<void> = Promise.resolve();
function cobrirTela(): Promise<void> { const p = filaCobrir.then(cobrirTela0, cobrirTela0); filaCobrir = p.catch(() => {}); return p; }
async function cobrirTela0() {
  let mon: Monitor | null;
  // a mesma tela pode aparecer duas vezes (tela espelhada ou virtual): uma ilha só por lugar
  const mons = (await availableMonitors().catch(() => [] as Monitor[]))
    .filter((m, i, t) => t.findIndex((o) => o.position.x === m.position.x && o.position.y === m.position.y) === i);
  primNome = (await primaryMonitor().catch(() => null))?.name ?? null;
  if (secundaria) {
    // a ilha de outra tela: logo que abre, o Windows ainda pode não dizer em que tela ela está. Antes ela
    // desistia e ficava no formato solto (sem se unir à barra de menus); agora acha a tela pela posição
    mon = await currentMonitor().catch(() => null);
    if (!mon) {
      const p = await win.outerPosition().catch(() => null);
      if (p) mon = await monitorFromPoint(p.x + 60, p.y + 60).catch(() => null);
    }
    // sem tela de verdade (uma "tela fantasma" da lista do Windows): depois de algumas tentativas, some
    if (!mon) { if (++semTela >= 4) { win.hide().catch(() => {}); return; } setTimeout(() => cobrirTela().then(() => go(S)), 1000); return; }
    semTela = 0;
  } else {
    const prim = (await primaryMonitor().catch(() => null)) ?? mons[0] ?? null;
    mon = /^\d+$/.test(cfg.monitor) ? mons[+cfg.monitor] ?? prim : prim;
  }
  if (!mon) return;
  barraUnida = temBarra(mon);
  isl.classList.toggle("unida", barraUnida);
  const a = areaDe(mon);
  await win.setPosition(new LogicalPosition(a.x, a.y));
  await win.setSize(new LogicalSize(a.w, a.h));
  lugarAlvo = { x: a.x, y: a.y };
  setTimeout(conferirLugar, 400);
  if (secundaria) return;
  const outros = cfg.monitor === "todos" ? mons.filter((m) => m.name !== mon!.name || m.position.x !== mon!.position.x) : [];
  const rotulos = outros.map((_, i) => `ilha-${i + 1}`);
  await Promise.all(outros.map((m, i) => { const b = areaDe(m); return invoke("ilha_extra", { rotulo: rotulos[i], x: b.x, y: b.y, w: b.w, h: b.h }).catch(() => {}); }));
  await invoke("ilha_extras_fechar", { manter: rotulos }).catch(() => {});
  monsChave = mons.map((m) => `${m.name}${m.position.x},${m.position.y},${m.size.width}`).join("|");
}
/* confere onde a janela da ilha ficou de verdade e corrige: o Windows podia deixá-la uns 8 px acima do alto
   da tela (borda invisível da janela, ou empurrada pela faixa reservada da barra de menus), e o notch
   aparecia cortado em cima, mais baixo que a barra */
let lugarAlvo: { x: number; y: number } | null = null;
async function conferirLugar() {
  if (!lugarAlvo) return;
  try {
    const [o, i, sf] = await Promise.all([win.outerPosition(), win.innerPosition(), win.scaleFactor()]);
    const dx = i.x - Math.round(lugarAlvo.x * sf), dy = i.y - Math.round(lugarAlvo.y * sf);
    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) await win.setPosition(new PhysicalPosition(o.x - dx, o.y - dy));
  } catch { /* janela fechando */ }
}
setInterval(conferirLugar, 2000);
/* monitor ligado ou desligado: refaz as ilhas */
setInterval(async () => {
  if (secundaria || !perfil) return;
  const mons = await availableMonitors().catch(() => [] as Monitor[]);
  const k = mons.map((m) => `${m.name}${m.position.x},${m.position.y},${m.size.width}`).join("|");
  if (monsChave && k !== monsChave) { await cobrirTela(); go(S); }
}, 8000);

function dims(s: string): [number, number, number] {
  const k = k_(), sw = (innerWidth - 40) / k, sh = (innerHeight - 40) / k;
  const m: Record<string, [number, number, number]> = {
    idle: temMusica() && mid!.tocando ? [370, 42, 21] : [isl.classList.contains("dorme") ? 200 : 226, 38, 19], bolha: cfg.bolinha === "ponto" ? [38, 38, 19] : cfg.bolinha === "maomao" ? [64, 56, 14] : [54, 54, 27],
    listen: [470, 50 + sugAlt, 25], think: [280, 50, 25], reply: [490, rpAlt, 25], lst: [500, lstH, 32],
    ind: [480, 304, 32], sum: [Math.max(320, inds().length * 118 + 32), 178, 32], fx: [490, 240, 32],
    pkg: [480, 252, 32], mini: [340, temMusica() ? 214 : 116, 26], alert: [470, 100, 30], notif: [480, notifAlt, 30], upd: [470, 114, 30], prefs: [470, 134, 30], music: [470, 192 + (temLetraSync() ? 26 : 0), 34],
    panel: [Math.min(1280, Math.max(1040, Math.round(sw * 0.82))), Math.min(780, Math.max(560, Math.round(sh * 0.8))), 26], home: [660, 322, 30],
  };
  const v = [...(m[s] ?? m.idle)] as [number, number, number];
  // notch unido à barra de menus: fechado, tem a altura da barra (vira um pedaço dela)
  // largura e cantos do notch dos MacBook Pro mais novos: cerca de 12% da largura da tela, lados retos,
  // cantos de baixo arredondados e curvinhas onde ele encosta no alto da tela
  if (barraUnida && s === "idle") {
    if (!(temMusica() && mid!.tocando) && !isl.classList.contains("dorme")) v[0] = Math.max(200, Math.min(270, innerWidth * 0.12)) / k_();
    v[1] = ALT_BARRA / k_(); v[2] = 11;
  }
  // largura escolhida nos ajustes: só o notch fechado (com ou sem música) fica mais estreito; painel e cards não mudam
  const f = Math.min(1, Math.max(0.6, Number(cfg.largura) || 1));
  const w = s === "idle" && f < 1 ? Math.max(130, Math.round(v[0] * f)) : v[0];
  return [Math.min(w, sw), Math.min(v[1], sh), v[2]];
}
function alvo(s: string) {
  const k = k_(), [w, h, r] = dims(s), ww = w * k, hh = h * k, W = innerWidth, H = innerHeight;
  const canto = modoBolha || s === "bolha";
  const notch = !canto && (barraUnida || (cfg.forma !== "pilula" && cfg.pos !== "bottom"));
  // recolhido (bolinha e os cards que abrem dela): canto inferior direito ou esquerdo, centro da direita, centro da esquerda ou topo
  const bp = cfg.bolPos || "canto";
  const pos = barraUnida ? "center" : cfg.pos;
  const x = canto ? (bp === "esq" || bp === "cantoEsq" ? 22 : bp === "topo" ? (W - ww) / 2 : W - ww - 22) : pos === "left" ? 16 : pos === "right" ? W - ww - 16 : (W - ww) / 2;
  const y = canto ? (bp === "topo" ? (barraUnida ? ALT_BARRA + 8 : 14) : bp === "canto" || bp === "cantoEsq" ? H - hh - 22 : (H - hh) / 2) : pos === "bottom" ? H - hh - 16 : notch ? 0 : 10;
  return { x, y, w, h, r, ww, hh, notch };
}
/* área clicável enviada ao Rust: durante a animação vale a união do tamanho atual com o final */
let areaT = 0;
function area(alvoR?: { x: number; y: number; ww: number; hh: number }) {
  const r = isl.getBoundingClientRect(), m = 6;
  let x1 = r.left, y1 = r.top, x2 = r.right, y2 = r.bottom;
  if (alvoR) { x1 = Math.min(x1, alvoR.x); y1 = Math.min(y1, alvoR.y); x2 = Math.max(x2, alvoR.x + alvoR.ww); y2 = Math.max(y2, alvoR.y + alvoR.hh); }
  // a segunda bolinha fica fora da ilha, à direita: entra na área clicável. Unida à barra vale o tamanho real dela:
  // com a folga antiga (até 400 px) o notch pegava os cliques dos ícones da barra de menus
  if (isl.classList.contains("com-sat")) {
    const k = k_(), fim = barraUnida && S === "idle" ? $("#sat").getBoundingClientRect().width - 12 * k : (40 + 90 * (Number(cfg.satLarg) || 1)) * k;
    x2 = Math.max(x2, (alvoR ? alvoR.x + alvoR.ww : r.right) + Math.max(0, fim));
  }
  invoke("ilha_area", { x: x1 - m, y: y1 - m, w: x2 - x1 + 2 * m, h: y2 - y1 + 2 * m }).catch(() => {});
}
isl.addEventListener("transitionend", (e) => { if (e.target === isl) { clearTimeout(areaT); areaT = window.setTimeout(() => area(), 30); } });

function go(s: string, view?: string) {
  if (mudo && s !== "panel") return;
  S = s; clearTimeout(autoT); fechaMs = 0; isl.dataset.s = s;
  if (s !== "idle" && s !== "bolha") { ultimaAcao = Date.now(); isl.classList.remove("dorme"); }
  if (s !== "alert") isl.classList.remove("bad");
  const k = k_(), t = alvo(s);
  isl.style.left = t.x / k + "px"; isl.style.top = t.y / k + "px";
  if (barraUnida && s === "idle") requestAnimationFrame(centralizarUnida);
  isl.style.width = t.w + "px"; isl.style.height = t.h + "px";
  isl.classList.toggle("notch", t.notch);
  isl.style.borderRadius = t.notch ? `0 0 ${t.r}px ${t.r}px` : t.r + "px";
  isl.style.setProperty("--orelha", s === "panel" ? "22px" : t.h > 60 ? "18px" : "12px");
  isl.style.setProperty("--barra", ALT_BARRA / k + "px");
  if (barraUnida && s === "idle") isl.style.setProperty("--orelha", 7 / k + "px");
  isl.classList.toggle("com-musica", temMusica() && !!mid?.tocando);
  sat();
  area(t);
  isl.classList.remove("pop"); void isl.offsetWidth; isl.classList.add("pop");
  if (s === "panel") panel();
  if (s === "home") homeCard();
  if (s === "idle") idle(true);
  if (s === "bolha") bolha();
  // redesenhar com um card aberto (aviso, versão nova, música…): continua nele; antes o card ficava vazio
  const v = view || (isl.querySelector(`.casca>.v[data-v="${s}"]`) ? s : "d" + slot);
  document.querySelectorAll<HTMLElement>("#isl .casca>.v").forEach((e) => e.classList.toggle("on", e.dataset.v === v));
  countUp(isl.querySelector(".v.on"));
  if (s === "listen") setTimeout(() => { win.setFocus(); $<HTMLInputElement>("#q").focus(); }, 60);
  if (s === "home") setTimeout(() => { win.setFocus(); document.querySelector<HTMLInputElement>("#q2")?.focus(); }, 80);
  if (s === "panel") win.setFocus();
}
let ultimaAcao = Date.now();
/* "mudo": respostas aparecem só na conversa do painel, sem a ilha trocar de tela */
let mudo = false;
function dyn(s: string, html: string) { if (mudo) return; slot ^= 1; const el = isl.querySelector(`[data-v=d${slot}]`)!; el.innerHTML = html; go(s, "d" + slot); }
/* recolhe sozinha depois de alguns segundos sem mexer; com o mouse em cima ela espera, e conta de novo quando o mouse sai */
let fechaMs = 0;
const segs = () => Math.max(2, Number(cfg.fechaSeg) || 3) * 1000;
function later(ms: number) { if (mudo) return; fechaMs = ms; clearTimeout(autoT); autoT = window.setTimeout(() => { if (!isl.matches(":hover")) go(repouso()); }, ms); }
const auto = (vezes = 1) => later(segs() * vezes);
isl.addEventListener("mouseleave", () => { if (fechaMs && S !== repouso() && S !== "panel" && S !== "listen" && S !== "home") later(fechaMs); });
let rpAlt = 50;
function say(m: string, vezes = 1) {
  log.push(["mx", m]); if (mudo) return;
  const linhas = Math.min(5, Math.ceil(m.length / 58));
  rpAlt = linhas <= 1 ? 50 : 30 + linhas * 19;
  $("#rp").textContent = m; $("#rp").classList.toggle("ell", linhas <= 1);
  go("reply"); auto(Math.max(vezes, linhas > 2 ? 3 : 1));
}
function recolher() { rid++; go(repouso()); }

/* ---------- efeitos ---------- */
function countUp(root: Element | null) {
  root?.querySelectorAll<HTMLElement>("[data-cu]").forEach((el) => {
    const to = +el.dataset.cu!, f = FMT[(el.dataset.f as "pct" | "int") || "int"];
    if (RM_.matches || !isFinite(to)) { el.textContent = isFinite(to) ? f(to) : "—"; return; }
    const t0 = performance.now(), d = 900;
    const step = (t: number) => { const p = Math.min(1, (t - t0) / d), e = 1 - (1 - p) ** 3; el.textContent = f(to * e); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
function burst(col?: string) {
  if (RM_.matches) return;
  const r = isl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 16; i++) {
    const p = document.createElement("i"), a = Math.random() * Math.PI * 2, d = 26 + Math.random() * 40, sz = 3 + Math.random() * 4;
    p.style.cssText = `position:fixed;left:${cx + Math.cos(a) * r.width * .4}px;top:${cy + Math.sin(a) * r.height * .4}px;width:${sz}px;height:${sz}px;border-radius:50%;background:${i % 3 ? col || cfg.acc : "#fff"};pointer-events:none;z-index:9`;
    document.body.appendChild(p);
    p.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(0)`, opacity: 0 }], { duration: 700 + Math.random() * 400, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => p.remove();
  }
}
function spark(v: number[], h: number, col: string, meta?: number | null) {
  if (!v || v.length < 2) return "";
  // a meta só entra na escala quando está perto dos valores; senão achatava a linha (ex.: SLA em 35% com meta 92%)
  const vmn = Math.min(...v), vmx = Math.max(...v), perto = meta != null && meta >= vmn - (vmx - vmn) * 1.5 - 2 && meta <= vmx + (vmx - vmn) * 1.5 + 2;
  if (!perto) meta = null;
  const mn = Math.min(vmn, meta ?? Infinity), mx = Math.max(vmx, meta ?? -Infinity), rg = mx - mn || 1;
  const y = (x: number) => (h - 4 - ((x - mn) / rg) * (h - 10)).toFixed(1);
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${y(x)}`);
  const id = "g" + Math.random().toString(36).slice(2, 7);
  return `<svg class="spk" viewBox="0 0 100 ${h}" preserveAspectRatio="none" style="height:${h}px"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>${meta != null ? `<line x1="0" x2="100" y1="${y(meta)}" y2="${y(meta)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>` : ""}<path class="ar" d="M0,${h} L${pts.join(" L")} L100,${h}Z" fill="url(#${id})"/><path class="ln" d="M${pts.join(" L")}" stroke="${col}" vector-effect="non-scaling-stroke"/></svg>`;
}
/** colunas por hora (ou por dia), com o valor em cima de cada uma e a escala ajustada aos valores */
function colunas(I: Ind, alt = 120) {
  const s = I.serie; if (!s || s.v.length < 2) return "";
  let r = s.rotulos, v = s.v;
  // leituras com horário: fica a última de cada hora
  if (r.every((x) => /^\d{1,2}:\d{2}$/.test(x))) {
    const m = new Map<string, number>();
    r.forEach((x, i) => m.set(x.split(":")[0].padStart(2, "0") + "h", v[i]));
    r = [...m.keys()]; v = [...m.values()];
  }
  r = r.slice(-12); v = v.slice(-12);
  const pct = I.f === "pct", mn = Math.min(...v), mx = Math.max(...v), rg = mx - mn;
  const base = pct ? Math.max(0, mn - Math.max(rg * 0.9, 1.5)) : 0, topo = mx + Math.max(rg * 0.18, pct ? 0.4 : mx * 0.06) || 1;
  const alto = (x: number) => Math.max(3, ((x - base) / (topo - base)) * 100);
  const metaDentro = I.meta != null && I.meta > base && I.meta < topo;
  // dia ainda zerado no fim (sem leitura) não conta na comparação
  let fim = v.length - 1; while (fim > 0 && !pct && v[fim] === 0) fim--;
  const d = v[fim] - v[0];
  const dTxt = pct ? `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1).replace(".", ",")} p.p.` : `${d >= 0 ? "+" : "−"}${FMT.int(Math.abs(d))}`;
  const bom = I.up ? d >= 0 : d <= 0;
  const curtoV = (x: number) => (pct ? x.toFixed(1).replace(".", ",") + "%" : curto(x));
  return `<div class="col-graf">
   <div class="row sb" style="margin-bottom:8px"><small class="mu">${esc(pct ? "Ao longo do dia" : "Últimos dias")}</small><span class="col-delta ${bom ? "ok" : "no"}">${d === 0 ? "sem mudança" : `${dTxt} de ${esc(r[0])} a ${esc(r[fim])}`}</span></div>
   <div class="col-area" style="height:${alt}px">
    ${metaDentro ? `<i class="col-meta" style="bottom:${alto(I.meta!)}%"><b>meta ${FMT.pct(I.meta!)}</b></i>` : ""}
    ${v.map((x, i) => `<div class="col ${i === v.length - 1 ? "ult" : ""}" title="${esc(r[i])}: ${esc(fmt(I, x))}"><small>${curtoV(x)}</small><b style="height:${alto(x)}%;--c:${baixo(I, x) ? "var(--red)" : CORES[I.key]};animation-delay:${i * 35}ms"></b></div>`).join("")}
   </div>
   <div class="col-eixo">${r.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
   ${I.meta != null && !metaDentro ? `<small class="mu" style="display:block;margin-top:6px">Meta ${FMT.pct(I.meta)} ${I.meta >= topo ? "acima" : "abaixo"} da escala do gráfico</small>` : ""}
  </div>`;
}
function eixo(r: string[]) {
  if (r.length < 2) return "";
  const n = Math.min(5, r.length), idx = [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (r.length - 1)) / (n - 1))))];
  return `<div class="row sb mu" style="font-size:10.5px;margin-top:2px">${idx.map((i) => `<span>${esc(r[i])}</span>`).join("")}</div>`;
}
/** anel de progresso (0–100) */
function anel(v: number | null, meta: number | null, tam: number, cor: string, esp = 10) {
  const r = (tam - esp) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, v ?? 0));
  const mk = meta != null ? (meta / 100) * 360 - 90 : null;
  return `<svg class="anel" width="${tam}" height="${tam}" viewBox="0 0 ${tam} ${tam}"><circle cx="${tam / 2}" cy="${tam / 2}" r="${r}" fill="none" stroke="var(--sf2)" stroke-width="${esp}"/><circle class="anel-v" cx="${tam / 2}" cy="${tam / 2}" r="${r}" fill="none" stroke="${cor}" stroke-width="${esp}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c}" style="--fim:${c * (1 - p / 100)};transform:rotate(-90deg);transform-origin:center"/>${mk != null ? `<line x1="${tam / 2}" y1="${esp / 2 - 4}" x2="${tam / 2}" y2="${esp * 1.5 + 4}" stroke="var(--fg)" stroke-width="2.5" stroke-linecap="round" style="transform:rotate(${mk + 90}deg);transform-origin:center"/>` : ""}</svg>`;
}

/* ---------- player (o que está tocando no Windows) ---------- */
type Midia = { titulo: string; artista: string; album?: string; app: string; tocando: boolean; pos: number; dur: number; capa: string | null };
let mid: Midia | null = null, capaAtual = "", nivelAlvo = 0, nivel = 0, ultTitulo = "";
const temMusica = () => !!(cfg.player && mid && mid.titulo);
function nomeApp(a: string) {
  const s = a.toLowerCase();
  if (s.includes("spotify")) return "Spotify";
  if (s.includes("msedge") || s.includes("edge")) return "Edge";
  if (s.includes("chrome")) return "Chrome";
  if (s.includes("brave")) return "Brave";
  if (s.includes("firefox")) return "Firefox";
  if (s.includes("zune") || s.includes("media")) return "Media Player";
  if (s.includes("deezer")) return "Deezer";
  if (s.includes("youtube")) return "YouTube Music";
  return a.replace(/\.exe$/i, "").split(/[!\\._]/).filter(Boolean).pop() || "Player";
}
const viz = (n: number, cls = "") => `<span class="viz ${cls}">${"<i></i>".repeat(n)}</span>`;
const botaoApp = () => (mid ? `<button class="abre-app" data-act="abrir-app" title="Abrir de onde está tocando">${IC.exp}Abrir no ${esc(nomeApp(mid.app))}</button>` : "");
const capaHtml = (tam: number, cls = "") => `<span class="capa ${cls}" style="width:${tam}px;height:${tam}px">${capaAtual ? `<img src="${capaAtual}" alt="">` : IC.music}</span>`;
/* card compacto da bolinha: um clique abre aqui no canto; dois cliques voltam para o notch */
function miniCard() {
  const s = indC("sla"), v = s ? total(s) : null;
  const st = (k: Chave) => { const I = indC(k); if (!I) return ""; const x = total(I); return `<button class="mn-st" data-go="panel" data-tab="ind" data-ind="${k}"><small class="mu ell">${esc(CURTO[k][0].toUpperCase() + CURTO[k].slice(1))}</small><b style="color:${baixo(I, x) ? "#ff8a80" : "inherit"}">${fmt(I, x)}</b></button>`; };
  const m = temMusica() ? mid! : null;
  dyn("mini", `<div class="mn">
  <div class="row st" style="gap:8px">${rosto()}<b>${hm(new Date())}</b><button class="esc-chip" data-act="escopo" title="Escolher de quem são os dados">${esc(escopoNome(true))}</button><span style="flex:1"></span><button class="ib" data-act="notch" title="Voltar para o notch (ou dois cliques)" aria-label="Voltar para o notch">${SV('<path d="M4 9 8 5l4 4"/>', 2)}</button><button class="ib" data-go="panel" data-tab="inicio" title="Abrir o painel" aria-label="Abrir o painel">${IC.exp}</button></div>
  ${m ? `<div class="row st mn-mus" style="--d:1">${capaHtml(50)}<div style="flex:1;min-width:0;line-height:1.25"><b class="ell" style="display:block">${esc(m.titulo)}</b><small class="mu ell" style="display:block">${esc(m.artista || nomeApp(m.app))}</small><div class="trilha fina" style="margin-top:7px"><b class="mp-bar"></b></div></div></div>
  <div class="row st" style="--d:2;justify-content:center;gap:14px;margin-top:2px"><button class="mbt" data-mid="anterior" aria-label="Voltar">${IC.prev}</button><button class="mbt mp-pp" data-mid="tocar" aria-label="Tocar ou pausar">${m.tocando ? IC.pause : IC.play}</button><button class="mbt" data-mid="proxima" aria-label="Avançar">${IC.next}</button></div>` : ""}
  <div class="mn-sts st" style="--d:3">${st("sla")}${st("backlog")}${st("semmov")}${st("entregas")}</div>
 </div>`);
  countUp(isl); tickMusica();
  auto(2);
}
function musicCard() {
  if (!temMusica()) return say("Nada tocando agora.");
  const m = mid!;
  dyn("music", `<div class="mpl">
  <div class="row" style="gap:14px;align-items:flex-start">${capaHtml(78, "st")}
   <div class="st" style="--d:1;flex:1;padding-top:2px"><small class="mu row" style="gap:6px">${IC.music.replace("<svg", '<svg width="12" height="12"')}${esc(nomeApp(m.app))}</small><b class="mp-tit ell" style="display:block;font-size:16px;margin-top:3px">${esc(m.titulo)}</b><span class="mp-art mu ell" style="display:block">${esc(m.artista)}</span></div>
   <span class="st" style="--d:1;display:flex;flex-direction:column;align-items:flex-end;gap:10px">${viz(5, "mini")}<button class="ib" data-act="abrir-app" title="Abrir no ${esc(nomeApp(m.app))}">${IC.exp}</button></span>
  </div>
  <div class="st" style="--d:2;margin-top:12px"><div class="trilha"><b class="mp-bar"></b><i class="mp-bol"></i></div><div class="row sb mu" style="font-size:11px;margin-top:4px"><span class="mp-t">0:00</span><span class="mp-d">${mmss(m.dur)}</span></div></div>
  <div class="row st" style="--d:3;justify-content:center;gap:18px;margin-top:2px">
   <button class="mbt" data-mid="anterior" aria-label="Voltar">${IC.prev}</button>
   <button class="mbt grande mp-pp" data-mid="tocar" aria-label="Tocar ou pausar">${m.tocando ? IC.pause : IC.play}</button>
   <button class="mbt" data-mid="proxima" aria-label="Avançar">${IC.next}</button>
  </div>
  <button class="mp-linha st" style="--d:4" data-go="panel" data-tab="musica" title="Ver a letra"></button>
 </div>`);
  tickMusica(); tickLetra();
  auto();
}
function tickMusica() {
  if (!mid) return;
  const p = mid.dur > 0 ? Math.min(100, (mid.pos / mid.dur) * 100) : 0;
  document.querySelectorAll<HTMLElement>(".mp-bar").forEach((e) => (e.style.width = p + "%"));
  document.querySelectorAll<HTMLElement>(".mp-bol").forEach((e) => (e.style.left = p + "%"));
  document.querySelectorAll(".mp-t").forEach((e) => (e.textContent = mmss(mid!.pos)));
  document.querySelectorAll(".mp-d").forEach((e) => (e.textContent = mmss(mid!.dur)));
  document.querySelectorAll(".mp-pp").forEach((e) => (e.innerHTML = mid!.tocando ? IC.pause : IC.play));
}
setInterval(() => { if (mid?.tocando && !arrasto) { mid.pos += (performance.now() - posEm) / 1000; posEm = performance.now(); tickMusica(); } }, 500);
/** quando mid.pos foi acertada pela última vez (para saber o ponto exato entre uma leitura e outra) */
let posEm = performance.now();
const posAgora = () => (mid ? mid.pos + (mid.tocando && !arrasto ? (performance.now() - posEm) / 1000 : 0) : 0);

/* ---------- avançar e voltar pela barra da música (clicar ou arrastar) ---------- */
let arrasto: HTMLElement | null = null, pulouEm = 0;
function moverArrasto(x: number) {
  if (!arrasto || !mid) return;
  const r = arrasto.getBoundingClientRect();
  mid.pos = Math.max(0, Math.min(1, (x - r.left) / r.width)) * mid.dur;
  posEm = performance.now();
  tickMusica(); tickLetra();
}
async function irPara(seg: number) {
  if (!mid) return;
  mid.pos = Math.max(0, Math.min(mid.dur || seg, seg)); posEm = performance.now(); pulouEm = Date.now();
  tickMusica(); tickLetra();
  try { await invoke("midia_controle", { acao: `ir:${mid.pos.toFixed(2)}` }); } catch (e) { say(String(e)); }
}
isl.addEventListener("pointerdown", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>(".trilha");
  if (!t || !t.querySelector(".mp-bar") || !mid || !(mid.dur > 0) || e.button !== 0) return;
  e.preventDefault(); e.stopPropagation();
  arrasto = t; t.classList.add("arrastando");
  try { t.setPointerCapture(e.pointerId); } catch { /* sem captura */ }
  moverArrasto(e.clientX);
}, true);
isl.addEventListener("pointermove", (e) => { if (arrasto) moverArrasto(e.clientX); });
const soltarArrasto = (e: PointerEvent) => {
  if (!arrasto) return;
  moverArrasto(e.clientX);
  arrasto.classList.remove("arrastando"); arrasto = null;
  if (mid) irPara(mid.pos);
};
isl.addEventListener("pointerup", soltarArrasto);
isl.addEventListener("pointercancel", soltarArrasto);
// o clique na barra (ou numa linha da letra) não abre nem fecha nada da ilha
isl.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const linha = t.closest<HTMLElement>(".letra [data-lt]");
  if (linha) { e.stopPropagation(); irPara(Number(linha.dataset.lt)); return; }
  if (t.closest(".trilha")?.querySelector(".mp-bar")) e.stopPropagation();
}, true);

/* ---------- letra sincronizada (do LRCLIB, um banco aberto de letras) ---------- */
type Letra = { st: "busca" } | { st: "nada" } | { st: "inst" } | { st: "ok"; sync: boolean; linhas: { t: number; s: string }[] };
const letras = new Map<string, Letra>();
const chaveLetra = (m: Midia) => `${m.artista}|${m.titulo}`;
/** tira do título o que atrapalha a busca: "(Official Video)", "feat.", e o "Artista - Música" dos vídeos */
function limparMusica(titulo: string, artista: string) {
  let t = titulo, a = artista.replace(/\s*-\s*Topic$/i, "").replace(/VEVO$/i, "").trim();
  t = t.replace(/\s*[([][^)\]]*(official|oficial|video|vídeo|clipe|clip|lyric|letra|audio|áudio|visuali[sz]er|hd|4k|remaster)[^)\]]*[)\]]/gi, "").trim();
  const m = t.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (m) {
    const x = m[1].toLowerCase(), y = a.toLowerCase();
    if (!a || x.includes(y) || y.includes(x) || /youtube|vevo|records|music|oficial|official/i.test(artista)) { a = m[1].trim(); t = m[2].trim(); }
  }
  t = t.replace(/\s*[([](feat|ft)\.?[^)\]]*[)\]]/i, "").replace(/\s+-\s+(remaster\w*|ao vivo|live)\b.*$/i, "").trim();
  return { t, a };
}
function lerLrc(txt: string) {
  const linhas: { t: number; s: string }[] = [];
  for (const l of txt.split(/\r?\n/)) {
    const tempos = [...l.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tempos.length) continue;
    const s = l.replace(/\[[^\]]*\]/g, "").trim();
    for (const x of tempos) linhas.push({ t: Number(x[1]) * 60 + Number(x[2].replace(":", ".")), s });
  }
  return linhas.sort((a, b) => a.t - b.t);
}
type Lrc = { syncedLyrics?: string | null; plainLyrics?: string | null; instrumental?: boolean; duration?: number };
async function buscarLetra(m: Midia) {
  const chave = chaveLetra(m);
  if (letras.has(chave)) return;
  letras.set(chave, { st: "busca" });
  const { t, a } = limparMusica(m.titulo, m.artista);
  const api = "https://lrclib.net/api";
  const pega = async (u: string) => { try { const r = await fetch(u); return r.ok ? await r.json() : null; } catch { return null; } };
  const melhor = (l: Lrc[] | null) => {
    if (!Array.isArray(l) || !l.length) return null;
    const perto = (x: Lrc) => (m.dur > 0 && x.duration ? Math.abs(x.duration - m.dur) : 0);
    return [...l].sort((x, y) => (+!!y.syncedLyrics - +!!x.syncedLyrics) || perto(x) - perto(y))[0];
  };
  let r: Lrc | null = null;
  if (a) {
    const q = new URLSearchParams({ track_name: t, artist_name: a });
    if (m.album) q.set("album_name", m.album);
    if (m.dur > 0) q.set("duration", String(Math.round(m.dur)));
    r = await pega(`${api}/get?${q}`);
    if (!r?.syncedLyrics) r = melhor(await pega(`${api}/search?${new URLSearchParams({ track_name: t, artist_name: a })}`)) ?? r;
  }
  if (!r?.syncedLyrics && !r?.plainLyrics) r = melhor(await pega(`${api}/search?${new URLSearchParams({ q: `${a} ${t}`.trim() })}`)) ?? r;
  let res: Letra = { st: "nada" };
  if (r?.instrumental) res = { st: "inst" };
  else if (r?.syncedLyrics) { const linhas = lerLrc(r.syncedLyrics); if (linhas.length) res = { st: "ok", sync: true, linhas }; }
  else if (r?.plainLyrics) res = { st: "ok", sync: false, linhas: r.plainLyrics.split(/\r?\n/).map((s) => ({ t: -1, s: s.trim() })) };
  letras.set(chave, res);
  if (mid && chaveLetra(mid) === chave) {
    document.querySelectorAll<HTMLElement>(".letra").forEach((el) => { el.innerHTML = corpoLetra(); delete el.dataset.i; el.classList.toggle("simples", res.st === "ok" && !res.sync); });
    tickLetra();
    // o card da música ganha a linha da letra embaixo: acerta a altura dele
    if (S === "music" && res.st === "ok") { go("music", "d" + slot); auto(); }
  }
}
/** o notch fechado mostra a linha da letra: tocando, com letra sincronizada achada */
const letraNoNotch = () => cfg.player && !!mid?.tocando && temLetraSync();
const temLetraSync = () => { const l = letraAtual(); return l?.st === "ok" && l.sync; };
const letraAtual = (): Letra | null => (mid ? letras.get(chaveLetra(mid)) ?? null : null);
function corpoLetra() {
  const l = letraAtual();
  if (!l || l.st === "busca") return `<div class="msg">Procurando a letra…</div>`;
  if (l.st === "inst") return `<div class="msg">♪ Instrumental</div>`;
  if (l.st === "nada") return `<div class="msg">Não achei a letra dessa música.</div>`;
  if (!l.sync) return `<div class="msg">Letra sem sincronia</div>${l.linhas.map((x) => `<p>${esc(x.s) || "&nbsp;"}</p>`).join("")}`;
  return l.linhas.map((x) => `<p data-lt="${x.t}">${esc(x.s) || "♪"}</p>`).join("");
}
/** quebra a linha em pedaços que cabem na largura do notch (por palavras) */
const medidor = document.createElement("canvas").getContext("2d")!;
let pedCache = { k: "", v: [] as string[] };
function pedacosLinha(txt: string, ly: HTMLElement) {
  const larg = ly.clientWidth - 10;
  const fonte = `650 ${isl.classList.contains("unida") ? 15 : 13}px ${getComputedStyle(ly).fontFamily}`;
  const k = `${txt}|${larg}|${fonte}`;
  if (pedCache.k === k) return pedCache.v;
  medidor.font = fonte;
  const out: string[] = [];
  if (larg < 120) out.push(txt); // notch ainda abrindo: espera ele ter a largura certa
  else {
    let atual = "";
    for (const w of txt.split(/\s+/)) {
      const tenta = atual ? atual + " " + w : w;
      if (!atual || medidor.measureText(tenta).width <= larg) atual = tenta;
      else { out.push(atual); atual = w; }
    }
    if (atual) out.push(atual);
  }
  pedCache = { k, v: out };
  return out;
}
const htmlLetra = () => { const l = letraAtual(); return `<div class="letra ${l?.st === "ok" && !l.sync ? "simples" : ""}">${corpoLetra()}</div>`; };
/** acende a linha que está sendo cantada e rola a letra até ela */
function tickLetra() {
  const l = letraAtual();
  const linhas = l?.st === "ok" && l.sync ? l.linhas : null;
  let i = -1;
  if (linhas) { const p = posAgora() + 0.2; for (let k = 0; k < linhas.length && linhas[k].t <= p; k++) i = k; }
  document.querySelectorAll<HTMLElement>(".mp-linha").forEach((e) => { const s = i >= 0 ? linhas![i].s : ""; e.textContent = s || "♪"; e.hidden = !linhas; });
  // notch fechado: a linha cantada toma o lugar do nome da música, uma por vez; nos trechos só de som
  // (introdução, solo, final) entra o visualizer no lugar
  const nm = document.querySelector<HTMLElement>("#nmm"), ly = nm?.querySelector<HTMLElement>(".nm-ly");
  if (nm && ly) {
    const comLetra = letraNoNotch();
    const cheia = comLetra && i >= 0 ? linhas![i].s.replace(/^[♪♫\s]+$/, "") : "";
    nm.classList.toggle("ly-on", comLetra && !!cheia);
    nm.classList.toggle("ly-som", comLetra && !cheia);
    // linha que não cabe no notch: vai em pedaços, um depois do outro, dentro do tempo da própria linha
    let s = cheia, chave = String(i);
    if (cheia) {
      const ps = pedacosLinha(cheia, ly);
      if (ps.length > 1) {
        const ini = linhas![i].t, prox = linhas![i + 1]?.t ?? ini + 6, dur = Math.max(1, Math.min(prox - ini, 12));
        const total = ps.reduce((n, x) => n + x.length, 0), p = posAgora() + 0.2;
        let k = 0, ant = 0;
        for (let j = 0; j < ps.length; j++) { if (ini + (dur * ant) / total <= p) k = j; ant += ps[j].length; }
        s = ps[k]; chave = `${i}.${k}`;
      }
    }
    if (comLetra && s && ly.dataset.i !== chave) {
      ly.dataset.i = chave;
      ly.querySelectorAll(".nm-linha").forEach((o) => { o.classList.add("sai"); setTimeout(() => o.remove(), 300); });
      const novo = document.createElement("span");
      novo.className = "nm-linha";
      novo.textContent = s;
      ly.appendChild(novo);
    } else if (!s) { ly.dataset.i = ""; ly.querySelectorAll(".nm-linha").forEach((o) => o.remove()); }
  }
  document.querySelectorAll<HTMLElement>(".letra").forEach((box) => {
    if (!linhas || box.dataset.i === String(i)) return;
    const primeira = box.dataset.i == null;
    box.dataset.i = String(i);
    const ps = box.querySelectorAll<HTMLElement>("p[data-lt]");
    ps.forEach((p, k) => { p.classList.toggle("on", k === i); p.classList.toggle("passou", k < i); });
    const alvo = ps[Math.max(0, i)];
    if (alvo) box.scrollTo({ top: alvo.offsetTop - box.clientHeight / 2 + alvo.offsetHeight / 2, behavior: primeira ? "auto" : "smooth" });
  });
}
setInterval(() => { if (mid) tickLetra(); }, 150);
async function controleMusica(acao: string) {
  try { await invoke("midia_controle", { acao }); } catch (e) { say(String(e)); return; }
  if (acao === "tocar" && mid) { mid.tocando = !mid.tocando; tickMusica(); }
}
/** tira a cor mais viva da capa do álbum e usa no visualizer, na barra e na linha ondulada */
function corDaCapa(url: string) {
  const limpa = () => { isl.style.removeProperty("--mc"); isl.style.removeProperty("--mc2"); };
  if (!url || !cfg.corAlbum) return limpa();
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const g = c.getContext("2d", { willReadFrequently: true }); if (!g) return limpa();
    g.drawImage(img, 0, 0, 32, 32);
    const d = g.getImageData(0, 0, 32, 32).data;
    let br = 0, bg = 0, bb = 0, bp = 0, mr = 0, mg = 0, mb = 0, mp = 0;
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], gg = d[i + 1], b = d[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b), l = (mx + mn) / 510, sat = mx ? (mx - mn) / mx : 0;
      if (l < 0.12 || l > 0.94) continue;
      const peso = sat * sat * (1 - Math.abs(l - 0.55));
      br += r * peso; bg += gg * peso; bb += b * peso; bp += peso;
      mr += r; mg += gg; mb += b; mp++;
    }
    if (!mp) return limpa();
    let [r, gg, b] = bp > 0.5 ? [br / bp, bg / bp, bb / bp] : [mr / mp, mg / mp, mb / mp];
    const mx = Math.max(r, gg, b); if (mx < 150) { const f = 170 / Math.max(1, mx); r *= f; gg *= f; b *= f; }
    const cor = `rgb(${Math.min(255, r) | 0},${Math.min(255, gg) | 0},${Math.min(255, b) | 0})`;
    isl.style.setProperty("--mc", cor);
    isl.style.setProperty("--mc2", `color-mix(in srgb, ${cor} 55%, #ffffff)`);
  };
  img.onerror = limpa;
  img.src = url;
}
function vizLoop(t: number) {
  requestAnimationFrame(vizLoop);
  const els = document.querySelectorAll<HTMLElement>(".viz");
  if (!els.length) return;
  if (!mid?.tocando) nivelAlvo *= 0.9;
  nivel += (nivelAlvo - nivel) * (nivelAlvo > nivel ? 0.45 : 0.1);
  const s = t / 1000;
  els.forEach((el) => {
    const b = el.children as HTMLCollectionOf<HTMLElement>, n = b.length;
    for (let i = 0; i < n; i++) {
      const f = 0.55 + 0.45 * Math.sin(s * (3.1 + i * 0.53) + i * 1.7) * Math.sin(s * (1.7 + i * 0.29) + i * 0.6);
      const meio = 1 - (Math.abs(i - (n - 1) / 2) / Math.max(1, n / 2)) * 0.5;
      const h = Math.max(0.1, Math.min(1, nivel * (0.3 + 1.1 * f) * meio * 1.5));
      b[i].style.transform = `scaleY(${h.toFixed(3)})`;
    }
  });
}
requestAnimationFrame(vizLoop);

/* ---------- ilha parada e bolinha ---------- */
/* ---------- segunda bolinha (como no iPhone com dois apps): só com música tocando, mostra os indicadores ao lado do notch ---------- */
const curto = (v: number | null) => v == null ? "—" : v >= 1e6 ? (v / 1e6).toFixed(1).replace(".", ",") + "M" : v >= 1e4 ? Math.round(v / 1e3) + "k" : v >= 1e3 ? (v / 1e3).toFixed(1).replace(".", ",") + "k" : String(Math.round(v));
let satI = 0;
function sat() {
  const el = $("#sat");
  const est = cfg.satEstilo ?? "anel";
  const quer = (cfg.parada ?? ["hora", "sla", "backlog", "semmov"]).filter((x) => x !== "hora") as Chave[];
  const chaves: Chave[] = cfg.satInd && cfg.satInd !== "rodizio" ? [cfg.satInd as Chave] : est === "ponto" ? ["sla"] : quer.length ? quer : ["sla", "backlog", "semmov"];
  const L = chaves.map((k) => indC(k)).filter((I) => I && total(I) != null) as Ind[];
  const mostra = cfg.satOn !== false && S === "idle" && !modoBolha && temMusica() && !!mid!.tocando && L.length > 0;
  if (isl.classList.contains("com-sat") !== mostra) { isl.classList.toggle("com-sat", mostra); requestAnimationFrame(centralizarUnida); }
  isl.dataset.sat = est;
  if (!mostra) return;
  const I = L[satI % L.length], v = total(I), lo = baixo(I, v), cor = lo ? "var(--red)" : I.f === "pct" ? "var(--acc)" : CORES[I.key];
  const valor = I.f === "pct" ? (v == null ? "—" : Math.round(v) + "%") : curto(v);
  let h: string;
  if (est === "pilula") h = `<span class="sat-p"><span class="sat-ic" style="color:${cor}">${IC[I.key]}</span><b>${valor}</b></span>`;
  else if (est === "numero") h = `<b class="sat-num" style="color:${lo ? "#ff8a80" : "var(--fg)"}">${I.f === "pct" ? (v == null ? "—" : Math.round(v)) : curto(v)}${I.f === "pct" ? "<small>%</small>" : ""}</b>`;
  else if (est === "rosto") h = `<span class="sat-anel">${anel(I.f === "pct" ? v : 100, null, 34, cor, 3)}</span><span class="rosto sat-rosto"><i></i><i></i></span>`;
  else if (est === "ponto") h = `<span class="sat-ponto" style="--cor:${cor}"></span>`;
  else h = I.f === "pct"
    ? `<span class="sat-anel">${anel(v, null, 30, cor, 3.5)}</span><b>${v == null ? "—" : Math.round(v)}</b>`
    : `<span class="sat-ic" style="color:${CORES[I.key]}">${IC[I.key]}</span><b class="sat-n">${curto(v)}</b>`;
  // mais larga = mais informação: nome do indicador, depois valor completo, meta e quantas bases estão abaixo
  const kl = Math.min(4, Math.max(0.7, Number(cfg.satLarg) || 1)), nivelInfo = est === "ponto" ? 0 : kl >= 3.4 ? 3 : kl >= 2.7 ? 2 : kl >= 2 ? 1 : 0;
  isl.dataset.satInfo = String(nivelInfo);
  if (nivelInfo) {
    const nomeC = I.key === "sla" ? "SLA" : CURTO[I.key][0].toUpperCase() + CURTO[I.key].slice(1);
    const fora = I.meta != null ? porBase(I).filter((b) => baixo(I, b.v)).length : 0;
    const l2 = nivelInfo >= 3 ? (I.meta != null ? `meta ${FMT.pct(I.meta)} · ${fora} abaixo` : `${I.linhas.length} bases · ${escopoNome(true)}`) : nivelInfo >= 2 ? (I.meta != null ? `meta ${FMT.pct(I.meta)}` : escopoNome(true)) : "";
    const ico = est === "rosto" ? `<span class="rosto sat-rosto"><i></i><i></i></span>` : I.f === "pct" ? `<span class="sat-anel">${anel(v, null, 28, cor, 3.5)}</span>` : `<span class="sat-ico" style="background:${CORES[I.key]}">${IC[I.key]}</span>`;
    h = `<span class="sat-rico">${ico}<span class="sat-tx"><b>${nivelInfo >= 2 ? `<em>${esc(nomeC)}</em> ` : ""}<span style="color:${lo ? "#ff6961" : "inherit"}">${nivelInfo >= 2 ? esc(fmt(I, v)) : valor}</span></b>${l2 ? `<small>${esc(l2)}</small>` : ""}</span></span>`;
  }
  if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; el.title = `${I.nome}: ${fmt(I, v)}`; }
  requestAnimationFrame(centralizarUnida);
}
setInterval(() => { if (isl.classList.contains("com-sat")) { satI++; sat(); } }, 4500);
function idle(reset?: boolean) {
  const r = $("#idr"); if (reset) live = 0;
  $("#nm").textContent = nome();
  $(".v[data-v=idle] .rosto").classList.toggle("off", !foto);
  const v = $(".casca>.v[data-v=idle]");
  let nm = document.querySelector<HTMLElement>("#nmm");
  if (!nm) { nm = document.createElement("div"); nm.id = "nmm"; nm.className = "nm-mus"; v.appendChild(nm); }
  const tocando = temMusica() && mid!.tocando;
  nm.style.display = tocando ? "" : "none";
  (v.querySelector(".acorda") as HTMLElement).style.display = tocando ? "none" : "";
  if (tocando) {
    const txt = `<b>${esc(mid!.titulo)}</b>${mid!.artista ? ` <span>· ${esc(mid!.artista)}</span>` : ""}`;
    const key = mid!.titulo + "|" + mid!.artista + "|" + capaAtual.length;
    if (nm.dataset.k !== key) { nm.dataset.k = key; nm.innerHTML = `${capaHtml(24, "mini")}<span class="tt ell">${txt}</span><span class="nm-ly"><span class="nm-som">${viz(18, "mini larga")}</span></span>${viz(6, "mini nm-viz")}`; tickLetra(); }
    return;
  }
  const quer = (x: string) => (cfg.parada ?? ["hora", "sla", "backlog", "semmov"]).includes(x);
  const opts: string[] = quer("hora") ? [`<span class="rot mu">${hm(new Date())}</span>`] : [];
  // indicador zerado (ou sem leitura) não entra no rodízio: com tudo zerado fica só o horário, parado
  const tem = (I?: Ind) => (I && total(I) ? I : undefined);
  const s = tem(quer("sla") ? indC("sla") : undefined), b = tem(quer("backlog") ? indC("backlog") : undefined), m = tem(quer("semmov") ? indC("semmov") : undefined);
  if (s) { const v = total(s); opts.push(`<span class="rot"><span style="width:7px;height:7px;border-radius:50%;background:${baixo(s, v) ? "var(--red)" : "var(--acc)"}"></span><small class="mu">SLA${diaSel ? " " + diaSel.slice(8) + "/" + diaSel.slice(5, 7) : ""}</small><b style="font-size:12.5px">${fmt(s, v)}</b></span>`); }
  if (b) opts.push(`<span class="rot"><small class="mu">Backlog</small><b style="font-size:12.5px">${fmt(b, total(b))}</b></span>`);
  if (m) opts.push(`<span class="rot"><small class="mu">Parados</small><b style="font-size:12.5px">${fmt(m, total(m))}</b></span>`);
  if (atualizacao) opts.push(`<span class="rot" style="color:var(--acc)"><small>Atualização</small></span>`);
  const h = opts.length ? opts[live % opts.length] : "";
  if (r.dataset.h !== h) { r.dataset.h = h; r.innerHTML = h; } // não redesenha o que não mudou
}
setInterval(() => { if (S === "idle") { live++; idle(); } }, 4500);
/* a ilha "dorme" depois de alguns segundos sem nada acontecendo (30 s por padrão) e acorda quando o mouse passa por ela */
const acordar = () => { ultimaAcao = Date.now(); if (isl.classList.contains("dorme")) { isl.classList.remove("dorme"); if (S === "idle") go("idle"); } };
setInterval(() => {
  const parada = S === "idle" || (S === "bolha" && (cfg.bolinha === "rosto" || cfg.bolinha === "maomao"));
  const dorme = !!cfg.dormir && parada && !(temMusica() && mid!.tocando) && Date.now() - ultimaAcao > Math.max(5, Number(cfg.dormirSeg) || 30) * 1000;
  if (dorme !== isl.classList.contains("dorme")) { isl.classList.toggle("dorme", dorme); if (S === "idle") go("idle"); }
}, 1000);
/* olhinhos seguem o mouse: o Rust manda a posição do mouse mesmo quando ele está fora da ilha */
/* Sem requestAnimationFrame: com a janela transparente sem foco o Windows pode segurar os quadros, e os olhos travavam.
   Dormindo, os olhos abrem enquanto o mouse se mexe e fecham quando ele para. */
let olharEm = 0, mx0 = -1, my0 = -1, espiaT = 0;
/* laço que pergunta a posição do mouse ~30 vezes por segundo; espera cada resposta antes de pedir a próxima */
async function lacoOlhar() {
  for (;;) {
    const visivel = !document.hidden && cfg.olhosSeguem && document.querySelector("#isl .rosto, #isl .mm-olhos, #isl.dorme .olhos");
    if (visivel) {
      const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
      if (p) {
        const [cx, cy] = p, mexeu = Math.abs(cx - mx0) + Math.abs(cy - my0) > 2;
        mx0 = cx; my0 = cy;
        if (mexeu && isl.classList.contains("dorme")) {
          isl.classList.add("espia");
          clearTimeout(espiaT);
          espiaT = window.setTimeout(() => isl.classList.remove("espia"), 1400);
        }
        if (mexeu || performance.now() - olharEm > 500) olhar(cx, cy);
      }
    }
    await wait(visivel ? 33 : 400);
  }
}
lacoOlhar();
let olharT = 0;
function olhar(cx: number, cy: number) {
  olharEm = performance.now();
  // posição na tela calculada a partir do tamanho real da ilha: não depende de como o navegador mede elementos com zoom
  const t = alvo(S), ir = isl.getBoundingClientRect();
  if (!ir.width || !ir.height) return;
  const ex = t.ww / ir.width, ey = t.hh / ir.height;
  document.querySelectorAll<HTMLElement>("#isl .rosto, #isl .mm-olhos, #isl .olhos").forEach((el) => {
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const fx = t.x + (r.left + r.width / 2 - ir.left) * ex, fy = t.y + (r.top + r.height / 2 - ir.top) * ey;
    const vx = cx - fx, vy = cy - fy, d = Math.hypot(vx, vy) || 1;
    const k = Math.min(1, d / Math.max(50, r.width * ex * 2.5));
    el.style.setProperty("--ox", ((vx / d) * k).toFixed(2));
    el.style.setProperty("--oy", ((vy / d) * k).toFixed(2));
  });
}
isl.addEventListener("mouseenter", acordar);
addEventListener("keydown", acordar);
let bolKey = "";
function bolha() {
  const s = ind("sla"), v = s ? total(s) : null;
  const tocando = temMusica() && !!mid?.titulo;
  const est = cfg.bolinha;
  const key = est + (tocando && est !== "rosto" && est !== "maomao" ? "m" + capaAtual.length + capaAtual.slice(-32) : "s" + (v == null ? "" : v.toFixed(1)) + (s?.meta ?? ""));
  if (key === bolKey) return;
  bolKey = key;
  const cor = s && baixo(s, v) ? "var(--red)" : "var(--acc)", num = v == null ? "—" : String(Math.round(v));
  let h: string;
  if (est === "maomao") h = `<span class="mm"><img src="${MAOMAO}" alt="" draggable="false"><span class="mm-olhos"><img src="${MAOMAO_OLHOS}" alt="" draggable="false"></span>${s ? `<span class="mm-sla" style="--cor:${cor}">${num}<small>%</small></span>` : ""}${tocando ? `<span class="bb-nota mm-nota">${IC.music}</span>` : ""}</span>`;
  else if (tocando && est !== "rosto") h = capaHtml(est === "ponto" ? 30 : 40, "redonda");
  else if (est === "rosto") h = `<span class="rosto bb" style="--cor:${cor}"><i></i><i></i></span>${tocando ? `<span class="bb-nota">${IC.music}</span>` : ""}`;
  else if (est === "orbe") h = `<span class="orbe" style="--cor:${cor}"><b>${s ? num : ""}</b></span>`;
  else if (est === "numero") h = `<span class="bol-num" style="color:${cor}">${s ? num : "•"}<small>${s ? "%" : ""}</small></span>`;
  else if (est === "ponto") h = `<span class="bol-ponto" style="--cor:${cor}"></span>`;
  else h = s ? `${anel(v, s.meta, 46, cor, 5)}<span class="bol-v">${num}</span>` : `<span class="dot" style="width:12px;height:12px"></span>`;
  $("#bol").innerHTML = h;
}

/* ---------- cards de indicadores ---------- */
function semAcesso(k: string) {
  if (foto?.erros[k as Chave]) return say("Não consegui ler esse indicador agora. Tento de novo na próxima atualização.");
  return say(perfil && !pode(perfil, k) ? "Seu cargo no Redes não tem acesso a esse indicador." : "Esse indicador está desligado nas configurações da ilha.");
}
function indCard(k: Chave, g: "rm" | "sup" | null, base: string | null) {
  const I = ind(k); if (!I) return semAcesso(k);
  let val: number | null, scope: string, tag: string, label: string, rows: any[];
  const bs = porBase(I).sort(desc);
  if (base) {
    const b = bs.find((x) => x.nome === base)!; val = b.v;
    scope = [b.nome, b.tipo, b.rm && "RM " + b.rm].filter(Boolean).join(" · ");
    tag = `<span class="tag">${bs.indexOf(b) + 1}º de ${bs.length}</span>`;
    label = "Outros indicadores da base";
    rows = inds().filter((x) => x.key !== k).map((x) => { const l = x.linhas.find((y) => y.nome === base); return { n: x.nome, v: l ? x.val(l.s) : null, x }; });
  } else {
    val = total(I);
    if (g) {
      rows = grupos(I, g).sort(desc).slice(0, 4).map((r) => ({ n: r.nome, v: r.v }));
      scope = g === "rm" ? `${GERAL()} · por RM` : `${GERAL()} · por supervisor`;
      label = (g === "rm" ? "Ranking por RM" : "Ranking por supervisor") + " (maior → menor)";
    } else {
      scope = `${GERAL()} · ${I.periodo}`;
      if (I.meta != null) { rows = bs.filter((b) => baixo(I, b.v)).slice(0, 3).map((b) => ({ n: b.nome, v: b.v })); label = "Abaixo da meta (maior → menor)"; }
      else { rows = bs.slice(0, 3).map((b) => ({ n: b.nome, v: b.v })); label = "Ranking por base (maior → menor)"; }
    }
    tag = I.meta != null ? `<span class="tag ${baixo(I, val) ? "no" : "ok"}">${baixo(I, val) ? "Abaixo da meta" : "Na meta"}</span>` : `<span class="tag">${esc(I.u)}</span>`;
  }
  const mx = Math.max(...rows.map((r) => r.v ?? 0), 1);
  const linha = (r: any, i: number) => {
    const X: Ind = r.x ?? I, lo = baixo(X, r.v), w = X.f === "pct" ? r.v ?? 0 : r.x ? 100 : ((r.v ?? 0) / mx) * 100;
    return `<div class="lr st" style="--d:${4 + i}"><span class="ell">${esc(r.n)}</span><span class="mb"><b style="width:${Math.max(4, Math.min(100, w))}%;background:${lo ? "var(--red)" : CORES[X.key]}"></b></span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(X, r.v)}</b></div>`;
  };
  const se = I.serie;
  dyn("ind", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row" style="gap:10px"><span class="ico" style="background:${CORES[k]}">${IC[k]}</span><span style="line-height:1.25"><b>${esc(I.nome)}</b><br><small class="mu ell" style="display:block;max-width:250px">${esc(scope)}</small></span></span>${tag}</div>
  <div class="row st" style="--d:1;align-items:end;gap:12px;margin:12px 0 6px"><span class="big" data-cu="${val ?? NaN}" data-f="${I.f}">—</span><span class="mu" style="font-size:12px;padding-bottom:4px">${I.meta != null ? "meta " + FMT.pct(I.meta) : esc(I.u)}</span></div>
  <div class="st" style="--d:2">${I.aviso && !base ? `<p class="aviso" style="margin:0 0 6px">${esc(I.aviso)}</p>` : ""}${se && !base ? colunas(I, 54) : ""}</div>
  <div class="st" style="--d:3;margin-top:8px"><small class="mu">${label}</small>${rows.map(linha).join("") || '<div class="mu" style="font-size:12px;padding:4px 0">Todas as bases estão na meta.</div>'}</div>
  <div class="row sb st" style="--d:8;margin-top:8px"><small class="mu">${esc(ha(I.atualizado) || I.periodo)}</small><span class="row" style="gap:6px"><button class="bt2" data-act="site-ind" data-k="${k}" title="Abrir no site do Redes">Site ↗</button><button class="btn" data-go="panel" data-tab="ind" data-ind="${k}" ${base ? `data-dd="${esc(base)}"` : ""}>Detalhar</button></span></div>
 </div>`);
  const det = rows.slice(0, 4).map((r: any) => `${r.n} ${fmt(r.x ?? I, r.v)}`).join(" · ");
  log.push(["mx", `${I.nome}${base ? " em " + base : g ? (g === "rm" ? " por RM" : " por supervisor") : ""}: ${fmt(I, val)}.${det ? " " + label.replace(/ \(maior → menor\)/, "") + ": " + det + "." : ""}`]);
  auto();
}
function sumCard() {
  const L = indsC(); if (!L.length) return say(foto ? "Nenhum indicador disponível para o seu cargo." : "Ainda estou carregando os indicadores…");
  dyn("sum", `<div style="padding:14px 16px">
  <div class="row sb st"><b>Resumo · ${esc(escopoNome())}</b><small class="mu">${esc(ha(new Date(foto!.em).toISOString()))}</small></div>
  <div class="sv" style="margin-top:10px">${L.map((I, i) => { const v = total(I); return `<button class="st" style="--d:${i + 1}" data-go="${I.key}"><span class="ico" style="width:22px;height:22px;border-radius:7px;background:${CORES[I.key]}">${IC[I.key]}</span><b data-cu="${v ?? NaN}" data-f="${I.f}" style="${baixo(I, v) ? "color:#ff8a80" : ""}">—</b><small class="mu ell" style="display:block">${esc(I.nome)}</small></button>`; }).join("")}</div>
  <div class="row sb st" style="--d:7;margin-top:10px"><small class="mu">Toque num indicador para ver o detalhe</small><button class="bt2" data-go="panel" data-tab="ind">Abrir painel</button></div>
 </div>`);
  log.push(["mx", `Resumo dos indicadores · ${escopoNome()}: ${L.map((I) => `${I.nome} ${fmt(I, total(I))}`).join(" · ")}.`]);
  auto();
}
function faixaCard(k: Chave, n: number) {
  const I = ind(k); if (!I || !I.faixas) return semAcesso(k);
  // o JMS conta o backlog só até 7 dias: um pedido "acima de 10" mostra a divisão inteira
  const alem = k === "backlog" && n > 6; if (alem) n = 0;
  const tot = I.faixas.de(I.soma(I.linhas.map((l) => l.s)));
  const all = tot.reduce((a, c) => a + c, 0) || 1;
  const mins = FXMIN[k] ?? tot.map((_, i) => i);
  let from = 0; mins.forEach((m, i) => { if (n >= m && n > 0) from = Math.min(i + (n > m ? 1 : 0), mins.length - 1); });
  const sel = tot.slice(from).reduce((a, c) => a + c, 0);
  const cor = (i: number) => FXC[Math.round((i / Math.max(1, tot.length - 1)) * (FXC.length - 1))];
  const worst = porBase(I).map((b) => ({ n: b.nome, v: I.faixas!.de(b.s).slice(from).reduce((a, c) => a + c, 0) })).sort(desc).slice(0, 3);
  dyn("fx", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row"><span class="ico" style="background:${CORES[k]}">${IC[k]}</span><span style="line-height:1.25"><b>${esc(I.nome)}</b><br><small class="mu">${n ? "Acima de " + n + " dias" : alem ? "O JMS conta só até 7 dias" : "Por faixa"} · ${esc(I.periodo)}</small></span></span><span class="tag">${FMT.int(all)} no total</span></div>
  <div class="row st" style="--d:1;align-items:end;gap:10px;margin:12px 0 8px"><span class="big" data-cu="${sel}">0</span><span class="mu" style="padding-bottom:4px">${esc(I.u)}${n ? " acima de " + n + " dias" : ""}</span></div>
  <div class="stk st" style="--d:2">${tot.map((v, i) => `<i style="width:${(v / all) * 100}%;background:${cor(i)};opacity:${i >= from ? 1 : 0.3};animation-delay:${0.4 + i * 0.08}s"></i>`).join("")}</div>
  <div class="row st" style="--d:3;gap:10px;flex-wrap:wrap;margin:6px 0 8px">${I.faixas.rotulos.map((l, i) => `<small class="row" style="gap:4px;opacity:${i >= from ? 1 : 0.5}"><i style="width:8px;height:8px;border-radius:2px;background:${cor(i)}"></i>${esc(l)}</small>`).join("")}</div>
  <div class="st" style="--d:4">${worst.map((w, i) => `<div class="lr st" style="--d:${5 + i}"><span class="ell">${esc(w.n)}</span><span class="mb"><b style="width:${((w.v ?? 0) / Math.max(1, worst[0].v ?? 1)) * 100}%;background:${cor(Math.max(from, tot.length - 2))}"></b></span><b>${FMT.int(w.v)}</b></div>`).join("")}</div>
 </div>`);
  log.push(["mx", `${I.nome}${n ? " acima de " + n + " dias" : ""}: ${FMT.int(sel)}.`]);
  auto();
}
const COR_SIT: Record<string, string> = { "Entregue": "#b8f34a", "Em rota de entrega": "#4de8ff", "Em trânsito": "#ffd166", "Retido na base": "#ff9f43", "Problemático": "#ff5a4e", "Devolução": "#b18cff", "Não encontrado": "#8d93a0" };
function pkgCard(id: string) {
  if (!perfil || !pode(perfil, "rastreio")) return say("Seu cargo no Redes não tem acesso ao Status do Pacote.");
  const r = foto?.rastreio?.find((x) => x.pedido.toUpperCase() === id.toUpperCase());
  if (!r) { log.push(["mx", `O pacote ${id} não está nas suas consultas.`]); return say(`${id} não está nas suas consultas. Consulte primeiro no site do Redes.`, 2); }
  const sit = situacaoDe(r), c = COR_SIT[sit] ?? "#ffd166";
  const ev = (r.linhas ?? []).slice(0, 4);
  dyn("pkg", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row"><span class="ico" style="background:${c}">${IC.pkg}</span><span style="line-height:1.25"><b>${esc(r.pedido)}</b><br><small class="mu">Último registro do POD</small></span></span><button class="ib" data-copy="${esc(r.pedido)}" aria-label="Copiar ID"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="5" width="9" height="9" rx="2"/><path d="M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/></svg></button></div>
  <div class="st" style="--d:1;margin:12px 0 4px;font-size:16px;font-weight:700;color:${c}">${esc(sit)}</div>
  <div class="st mu" style="--d:2;font-size:12.5px;margin-bottom:8px">${esc([r.operacao, r.base].filter(Boolean).join(" · "))}</div>
  <div class="tl st" style="--d:3">${ev.map((e) => `<div class="row sb"><span class="ell">${esc([e.operacao, e.base].filter(Boolean).join(" · "))}</span><small class="mu" style="flex:none">${esc(e.quando ? new Date(e.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}</small></div>`).join("") || '<div class="mu">Sem histórico salvo.</div>'}</div>
 </div>`);
  log.push(["mx", `Pacote ${r.pedido}: ${sit}.`]);
  auto();
}
/* ---------- notificações do Windows ---------- */
type Notif = { id: number; app: string; titulo: string; texto: string; icone: string | null; em: number };
let notifs: Notif[] = [], naoLidas = 0;
function nomeNotif(a: string) {
  const s = a.toLowerCase();
  const conhecidos: [string, string][] = [["whatsapp", "WhatsApp"], ["teams", "Teams"], ["feishu", "Feishu"], ["lark", "Lark"], ["outlook", "Outlook"], ["telegram", "Telegram"], ["discord", "Discord"], ["slack", "Slack"], ["zoom", "Zoom"], ["signal", "Signal"], ["spotify", "Spotify"], ["chrome", "Chrome"], ["msedge", "Edge"], ["firefox", "Firefox"], ["brave", "Brave"], ["opera", "Opera"], ["securityandmaintenance", "Segurança do Windows"], ["windows.defender", "Segurança do Windows"], ["windowsupdate", "Windows Update"], ["explorer", "Explorador de Arquivos"]];
  const c = conhecidos.find(([k]) => s.includes(k));
  if (c) return c[1];
  let n = a.includes("!") ? a.split("!")[0].split("_")[0].split(".").pop()! : a.replace(/\.exe$/i, "").split(/[\\/]/).pop()!.split(".").pop()!;
  n = n.replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  return n || "Aplicativo";
}
const iconeNotif = (n: Notif, tam = 40) => `<span class="nt-ic" style="width:${tam}px;height:${tam}px">${n.icone ? `<img src="${n.icone}" alt="">` : `<b>${esc(nomeNotif(n.app)[0] ?? "•")}</b>`}</span>`;
function badgeNotifs() {
  const el = document.querySelector("#sb-notifs");
  if (!el) return;
  el.querySelector(".sbn")?.remove();
  if (naoLidas) el.insertAdjacentHTML("beforeend", `<em class="sbn">${naoLidas}</em>`);
}
let notifAlt = 84;
function notifCard(n: Notif) {
  // altura conforme o texto: título só, ou título + 1 ou 2 linhas
  notifAlt = !n.texto ? 70 : n.texto.length > 52 ? 96 : 80;
  dyn("notif", `<div class="nt">
  ${iconeNotif(n, 44).replace('class="nt-ic"', 'class="nt-ic st"')}
  <div class="st" style="--d:1;flex:1;min-width:0;line-height:1.3"><small class="mu row" style="gap:6px"><span class="ell">${esc(nomeNotif(n.app))}</span><span>· agora</span></small><b class="ell" style="display:block">${esc(n.titulo)}</b>${n.texto ? `<span class="nt-tx">${esc(n.texto)}</span>` : ""}</div>
  <div class="row st" style="--d:2;gap:6px"><button class="btn" data-act="notif-abrir" data-nid="${n.id}" title="Traz o ${esc(nomeNotif(n.app))} para a frente">Abrir</button><button class="ib" data-go="fechar" aria-label="Dispensar">${IC.x}</button></div>
 </div>`);
  auto(2);
}
/** só a ilha principal mexe nos balões do Windows */
const baloes = () => { if (!secundaria) invoke("notif_baloes", { esconder: !!((cfg.notifs && cfg.semBalao && perfil) || cfg.naoPerturbe) }).catch(() => {}); };
/* escolher de quem são os dados dos cards */
let escTipo: Cfg["escopo"]["tipo"] = "rm", escTravado = false, escVisto = false;
function repmSemEsc() { escTravado = true; repm(); escTravado = false; }
function vEscopo() {
  const s = ind("sla") ?? inds()[0], e = escopoAtivo();
  if (e && !escTravado && tab === "escopo" && !escVisto) escTipo = e.tipo;
  escVisto = true;
  const { bases, rms, sups } = entidades();
  const listaDe = (t: Cfg["escopo"]["tipo"]) => (t === "rm" ? rms : t === "sup" ? sups : bases);
  const linhasDe = (t: Cfg["escopo"]["tipo"], n: string) => (s ? s.linhas.filter((l) => (t === "base" ? l.nome === n : t === "geral" ? true : l[t as "rm" | "sup"] === n)) : []);
  const valor = (t: Cfg["escopo"]["tipo"], n: string) => { const ls = linhasDe(t, n); return { v: s && ls.length ? s.val(s.soma(ls.map((l) => l.s))) : null, n: ls.length, rm: ls[0]?.rm ?? "", sup: ls[0]?.sup ?? "" }; };
  const iniciais = (n: string) => n.replace(/-MG$/i, "").split(/\s+/).filter((x) => x.length > 1 && !/^(de|da|do|dos|das)$/i.test(x)).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "•";
  const tipoNome = (t: Cfg["escopo"]["tipo"]) => (t === "rm" ? "RM" : t === "sup" ? "Supervisor" : t === "base" ? "Base" : "Regional");
  const barra = (v: number | null) => s && s.f === "pct" ? `<span class="ev-bar"><b style="width:${Math.max(3, Math.min(100, v ?? 0))}%;background:${baixo(s, v) ? "var(--red)" : "var(--acc)"}"></b>${s.meta != null ? `<i style="left:${s.meta}%"></i>` : ""}</span>` : "";
  // card da escolha atual
  const at = e ? valor(e.tipo, e.nome) : valor("geral", "");
  const atual = `<div class="ev-atual">
   <span class="ev-av grande ${s && baixo(s, at.v) ? "no" : ""}">${e ? esc(iniciais(e.nome)) : IC.home}</span>
   <span class="ev-at-t"><small class="mu">Os cards estão mostrando</small><b>${esc(e ? e.nome : GERAL())}</b><small class="mu">${e ? `${tipoNome(e.tipo)} · ${at.n} base${at.n === 1 ? "" : "s"}` : `Todas as ${at.n} bases`}</small></span>
   ${s ? `<span class="ev-at-v"><span class="ev-at-anel">${anel(at.v, s.meta, 64, baixo(s, at.v) ? "var(--red)" : "var(--acc)", 6)}<b>${at.v == null ? "—" : Math.round(at.v) + "%"}</b></span><small class="mu">${esc(s.nome)}</small></span>` : ""}
   ${e ? `<button class="bt2" data-act="esc-sel" data-t="geral" data-n="">${IC.home} Voltar para a regional</button>` : ""}
  </div>`;
  const seg = (t: Cfg["escopo"]["tipo"], n: string) => `<button class="${escTipo === t ? "on" : ""}" data-act="esc-tipo" data-t="${t}">${n}<em>${listaDe(t).length}</em></button>`;
  const nomes = listaDe(escTipo);
  const itens = nomes.map((n) => {
    const x = valor(escTipo, n), on = !!e && e.tipo === escTipo && e.nome === n, lo = !!s && baixo(s, x.v);
    const sub = escTipo === "base" ? [x.rm && "RM " + x.rm, x.sup].filter(Boolean).join(" · ") : `${x.n} base${x.n === 1 ? "" : "s"}${escTipo === "sup" && x.rm ? " · RM " + x.rm : ""}`;
    return `<button class="ev-i ${on ? "on" : ""}" data-act="esc-sel" data-t="${escTipo}" data-n="${esc(n)}" data-busca="${esc(norm(n + " " + sub))}" title="${esc(n)}">
     <span class="ev-av ${lo ? "no" : ""}">${esc(iniciais(n))}</span>
     <span class="ev-tx"><b>${esc(n)}</b><small class="mu ell">${esc(sub)}</small></span>
     <span class="ev-val"><b style="color:${lo ? "#ff8a80" : "inherit"}">${s && x.v != null ? fmt(s, x.v) : "—"}</b>${barra(x.v)}</span>
     ${on ? `<span class="ev-ok">✓</span>` : ""}
    </button>`;
  }).join("");
  return `<h2 style="margin-bottom:2px">Ver dados de</h2><p class="sub">Escolha de quem são os números do notch, do painel inicial, da bolinha e do Início. As páginas de indicadores continuam com tudo.</p>
  ${atual}
  <div class="ev-barra"><div class="seg2">${seg("rm", "RMs")}${seg("sup", "Supervisores")}${seg("base", "Bases")}</div>
   <label class="ev-busca">${SV('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>')}<input id="escq" autocomplete="off" spellcheck="false" placeholder="Procurar ${escTipo === "rm" ? "RM" : escTipo === "sup" ? "supervisor" : "base, RM ou supervisor"}…" aria-label="Procurar"></label></div>
  <div class="ev-l">${itens || '<div class="vazio">Nada para escolher ainda.</div>'}</div>`;
}
isl.addEventListener("click", (e) => {
  const lb = (e.target as HTMLElement).closest(".dia-sel"); if (!lb) return;
  const inp = lb.querySelector<HTMLInputElement>("input"); try { inp?.showPicker(); } catch { inp?.focus(); }
});
isl.addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement; if (t.id !== "diasel") return;
  const v = t.value || null;
  t.closest(".dia-sel")!.classList.add("lendo");
  mudarDia(v).then(() => { if (S === "panel") panel(); });
});
isl.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement; if (t.id !== "escq") return;
  const q = norm(t.value).trim();
  document.querySelectorAll<HTMLElement>(".ev-i").forEach((b) => { b.style.display = !q || b.dataset.busca!.includes(q) || comp(b.dataset.busca!).includes(comp(q)) ? "" : "none"; });
});
/** abre no painel a visão geral de uma base, RM ou supervisor (em vez de responder no chat) */
function abrirVisao(tipo: "base" | "rm" | "sup", nome: string) {
  vis = { tipo, nome }; tab = "visao";
  log.push(["mx", `Abri a visão geral de ${tipo === "rm" ? "RM " : tipo === "sup" ? "supervisor " : ""}${nome}.`]);
  if (S === "panel") panel(); else go("panel");
}
function vVisao() {
  if (!vis) return vInicio();
  const v0 = vis, L = inds(), noGrupo = naEscopo(v0);
  if (!L.length) return `<div class="vazio">${carregando ? "Carregando…" : "Nenhum indicador disponível."}</div>`;
  const ref = L.find((I) => I.linhas.some(noGrupo));
  if (!ref) return `<div class="vazio">Não achei dados de ${esc(v0.nome)}.</div>`;
  const linha0 = ref.linhas.find(noGrupo)!, bases = [...new Set(L.flatMap((I) => I.linhas.filter(noGrupo).map((l) => l.nome)))];
  const iniciais = (n: string) => n.replace(/-MG$/i, "").split(/\s+/).filter((x) => x.length > 1 && !/^(de|da|do|dos|das)$/i.test(x)).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "•";
  const sub = v0.tipo === "base" ? [linha0.tipo, linha0.rm && "RM " + linha0.rm, linha0.sup && "Supervisor " + linha0.sup].filter(Boolean).join(" · ") : `${v0.tipo === "rm" ? "RM" : "Supervisor"} · ${bases.length} base${bases.length === 1 ? "" : "s"}${v0.tipo === "sup" && linha0.rm ? " · RM " + linha0.rm : ""}`;
  const fixado = cfg.escopo?.tipo === v0.tipo && cfg.escopo?.nome === v0.nome;
  const quando = diaSel ? ` · dados de ${diaCurto(diaSel)}` : " · hoje";
  // um card por indicador: valor, posição no ranking (maior → menor), comparação com a regional e as faixas
  const cards = L.map((I) => {
    const ls = I.linhas.filter(noGrupo); if (!ls.length) return "";
    const v = I.val(I.soma(ls.map((l) => l.s))), reg = total(I), lo = baixo(I, v);
    const lista = (v0.tipo === "base" ? porBase(I) : grupos(I, v0.tipo)).filter((x) => x.v != null).sort(desc);
    const pos = lista.findIndex((x) => x.nome === v0.nome) + 1;
    const fx = I.faixas ? I.faixas.de(I.soma(ls.map((l) => l.s))) : null, ft = fx ? fx.reduce((a, c) => a + c, 0) || 1 : 1;
    const cor = (i: number) => FXC[Math.round((i / Math.max(1, (fx?.length ?? 1) - 1)) * (FXC.length - 1))];
    const dif = v != null && reg != null ? v - reg : null;
    const difTxt = dif == null ? "" : I.f === "pct" ? `${dif >= 0 ? "+" : "−"}${Math.abs(dif).toFixed(1).replace(".", ",")} p.p. vs regional` : "";
    return `<button class="cd vg-k" data-go="panel" data-tab="ind" data-ind="${I.key}" ${v0.tipo === "base" ? `data-dd="${esc(v0.nome)}"` : ""}>
     <div class="row sb"><span class="row" style="gap:8px"><span class="w-ic" style="color:${CORES[I.key]}">${IC[I.key]}</span><b style="color:${CORES[I.key]}">${esc(I.nome)}</b></span>${pos ? `<span class="tag">${pos}º de ${lista.length}</span>` : ""}</div>
     <div class="vg-v">${I.f === "pct" ? `<span class="vg-anel">${anel(v, I.meta, 74, lo ? "var(--red)" : "var(--acc)", 7)}</span>` : ""}<span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(I, v)}</b><small class="mu">${I.meta != null ? `meta ${FMT.pct(I.meta)} · ` : ""}regional ${fmt(I, reg)}</small>${difTxt ? `<small class="vg-dif ${(I.up ? dif! >= 0 : dif! <= 0) ? "ok" : "no"}">${difTxt}</small>` : ""}</span></div>
     ${fx && I.faixas ? `<div class="stk" style="margin:10px 0 6px">${fx.map((x, i) => `<i style="width:${(x / ft) * 100}%;background:${cor(i)}"></i>`).join("")}</div><div class="row" style="gap:8px;flex-wrap:wrap">${I.faixas.rotulos.map((r, i) => `<small class="row" style="gap:4px"><i style="width:7px;height:7px;border-radius:2px;background:${cor(i)}"></i>${esc(r)} <b>${FMT.int(fx[i])}</b></small>`).join("")}</div>` : ""}
    </button>`;
  }).join("");
  // RM ou supervisor: tabela com todas as bases do grupo, do maior para o menor SLA
  let tabela = "";
  if (v0.tipo !== "base") {
    const s = ind("sla") ?? ref;
    const val = (I: Ind, b: string) => { const l = I.linhas.find((x) => x.nome === b); return l ? I.val(l.s) : null; };
    const ord = [...bases].sort((a, b) => (val(s, b) ?? -1) - (val(s, a) ?? -1));
    tabela = `<h3 style="margin:18px 0 8px">Bases ${v0.tipo === "rm" ? "da RM" : "do supervisor"}</h3>
    <div class="vg-tab" style="--cols:${L.length}"><div class="vg-tr vg-th"><span>Base</span>${L.map((I) => `<span>${esc(CURTO[I.key][0].toUpperCase() + CURTO[I.key].slice(1))}</span>`).join("")}</div>
    ${ord.map((b) => `<button class="vg-tr" data-act="visao" data-t="base" data-n="${esc(b)}"><span class="ell"><b>${esc(b)}</b></span>${L.map((I) => { const x = val(I, b); return `<span style="color:${baixo(I, x) ? "#ff8a80" : "inherit"}">${x == null ? "—" : fmt(I, x)}</span>`; }).join("")}</button>`).join("")}</div>`;
  }
  return `<div class="vg-top"><span class="ev-av grande">${esc(iniciais(v0.nome))}</span><span style="flex:1;min-width:0"><h2 style="margin:0">${esc(v0.nome)}</h2><small class="mu">${esc(sub + quando)}</small></span>
   <button class="bt2" data-act="esc-sel" data-t="${v0.tipo}" data-n="${esc(v0.nome)}" ${fixado ? "disabled" : ""}>${IC.filter} ${fixado ? "Já está nos cards" : "Mostrar nos cards"}</button></div>
  <div class="vg-grid">${cards}</div>${tabela}`;
}
function vNotifs() {
  const quando = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? "agora" : m < 60 ? `há ${m} min` : hm(new Date(t)); };
  const dica = `<div class="cd nt-dica">${IC.bell.replace("<svg", '<svg width="18" height="18"')}<span style="flex:1"><b>${cfg.semBalao ? "Aparecendo só aqui" : "Aparecendo aqui e no canto do Windows"}</b><br><small class="mu">${cfg.semBalao ? "Os balões do canto do Windows estão escondidos. As notificações continuam indo para a central do Windows." : "Ligue para esconder os balões do canto e deixar só a ilha."}</small></span><button class="sw2 ${cfg.semBalao ? "on" : ""}" data-act="sem-balao" role="switch" aria-checked="${cfg.semBalao}" aria-label="Só na ilha"><i></i></button></div>`;
  return `<div class="row sb" style="margin-bottom:4px"><h2 style="margin:0">Notificações</h2>${notifs.length ? `<button class="bt2" data-act="notif-limpar">Limpar</button>` : ""}</div><p class="sub">${cfg.notifs ? "O que chegou no Windows desde que a ilha abriu" : "Desligadas. Ligue em Ajustes › Geral."}</p>
  ${dica}
  ${notifs.map((n) => `<div class="li nt-li">${iconeNotif(n, 36)}<span style="flex:1;min-width:0;line-height:1.3"><small class="mu">${esc(nomeNotif(n.app))} · ${quando(n.em)}</small><b class="ell" style="display:block">${esc(n.titulo)}</b>${n.texto ? `<span class="nt-tx">${esc(n.texto)}</span>` : ""}</span><button class="bt2" data-act="notif-abrir" data-nid="${n.id}">Abrir</button></div>`).join("") || '<div class="vazio">Nenhuma notificação ainda.</div>'}`;
}
function alertCard(t: string, s: string, verde = false, k?: Chave, base?: string) {
  dyn("alert", `<div class="row" style="height:100%;padding:0 14px;gap:12px">
  <span class="ico st" style="background:${verde ? "var(--acc)" : "var(--red)"};color:${verde ? "#111" : "#fff"};width:40px;height:40px;border-radius:12px">${IC.bell}</span>
  <div class="st" style="--d:1;flex:1;line-height:1.3"><b>${esc(t)}</b><br><small class="mu">${esc(s)}</small></div>
  <div class="row st" style="--d:2;gap:6px"><button class="bt2" data-go="fechar">Dispensar</button>${k ? `<button class="btn" data-go="${k}" ${base ? `data-base="${esc(base)}"` : ""}>Ver</button>` : ""}</div>
 </div>`);
  if (!verde) isl.classList.add("bad");
  log.push(["mx", t + ". " + s]);
  auto(2);
}
function updCard() {
  if (!atualizacao) return;
  dyn("upd", `<div style="padding:13px 15px">
  <div class="row st" style="gap:12px"><span class="ico" style="background:var(--acc);width:38px;height:38px;border-radius:12px">${IC.up}</span><div style="flex:1;line-height:1.3"><b>Nova versão ${esc(atualizacao.version)}</b><br><small class="mu ell" style="display:block">${esc(atualizacao.body || "Melhorias e correções")}</small></div><button class="bt2" data-go="fechar" id="udep">Depois</button><button class="btn" data-act="instalar" id="ubtn">Atualizar</button></div>
  <div class="bar st" style="--d:1;margin-top:10px"><b id="ubar"></b></div>
 </div>`);
  // fica aberto até a pessoa escolher "Atualizar" ou "Depois"
}

/* outro PC desta conta já tem configurações: pergunta uma vez por abertura, até a pessoa escolher */
let prefsPerguntou = false;
async function perguntarPrefs() {
  if (prefsPerguntou) return;
  prefsPerguntou = true;
  while (S !== repouso()) await wait(1500); // não passa por cima do que estiver aberto
  if (modoConta()) return;
  dyn("prefs", `<div style="padding:14px 15px">
  <div class="row st" style="gap:12px"><span class="ico" style="background:var(--acc);color:#111;width:38px;height:38px;border-radius:12px">${IC.sliders}</span><div style="flex:1;line-height:1.3"><b>Suas configurações de outro PC</b><br><small class="mu" id="prmsg">Quer usar aqui também? Dá para trocar depois em Ajustes, Conta.</small></div></div>
  <div class="row st" style="--d:1;gap:8px;margin-top:12px;justify-content:flex-end"><button class="bt2" data-act="prefs-pc">Manter as deste PC</button><button class="btn" data-act="prefs-conta">Usar as da conta</button></div>
 </div>`);
}
async function escolherPrefs(daConta: boolean) {
  const erro = daConta ? await usarDaConta() : await usarDestePc();
  if (erro) { const m = document.querySelector("#prmsg"); if (m) m.textContent = erro; return; }
  assinConta = assinatura();
  say(daConta ? "Pronto, usando as configurações da sua conta." : "Certo, este PC fica com as configurações dele.");
}

/* ---------- sugestões enquanto digita ---------- */
let rec: string[] = (() => { try { return JSON.parse(localStorage.getItem("ilha-recentes") || "[]"); } catch { return []; } })();
function recentes(t: string) { rec = [t, ...rec.filter((x) => norm(x) !== norm(t))].slice(0, 12); try { localStorage.setItem("ilha-recentes", JSON.stringify(rec)); } catch {} }
type Sug = { t: string; d: string };
function catalogo(): Sug[] {
  const L = inds(), out: Sug[] = [];
  const add = (t: string, d: string) => out.push({ t, d });
  add("Resumo dos indicadores", "Visão geral");
  for (const I of L) {
    const c = CURTO[I.key];
    add(`${I.nome}`, "Indicador");
    add(`${c} por RM`, "Ranking"); add(`${c} por supervisor`, "Ranking");
    add(`Piores 5 bases ${NO[I.key]}`, "Ranking"); add(`Melhores 5 bases ${NO[I.key]}`, "Ranking");
    add(`Piores RMs ${NO[I.key]}`, "Ranking"); add(`Piores supervisores ${NO[I.key]}`, "Ranking");
    if (I.meta != null) { add(`Bases abaixo da meta ${NO[I.key]}`, "Meta"); add(`RMs abaixo da meta ${NO[I.key]}`, "Meta"); add(`Meta ${DO[I.key]}`, "Meta"); }
    if (I.serie) add(`Evolução ${DO[I.key]}`, "Últimos dias");
    if (FXMIN[I.key]) add(`${c[0].toUpperCase() + c.slice(1)} acima de ${I.key === "backlog" ? 5 : 10} dias`, "Faixa");
  }
  if (entidades().bases.length > 1) add(`Comparar ${entidades().bases.slice(0, 2).join(" e ")}`, "Duas bases");
  if (perfil && pode(perfil, "rastreio")) add("Rastrear pacote", "Pacotes");
  add("Me lembra de revisar o SLA em 30 min", "Lembrete"); add("Meus lembretes", "Lembretes");
  add("Notificações", "Painel"); add("O que está tocando?", "Música"); add("Pausar a música", "Música"); add("Próxima música", "Música");
  add("Atualizar indicadores", "Dados"); add("Verificar nova versão", "App"); add("Abrir ajustes", "App"); add("Abrir o site", "Redes MG");
  for (const [, n] of OLHOS) add(`Olhos ${n.toLowerCase()}`, "Aparência");
  for (const [, n] of BOLINHAS) add(`Bolinha ${n.toLowerCase()}`, "Aparência");
  for (const k of Object.keys(LOOKS) as Cfg["look"][]) add(`Tema ${LOOKS[k].toLowerCase()}`, "Aparência");
  add("Indicadores de ontem", "Data"); add("SLA de ontem", "Data"); add("Backlog de anteontem", "Data"); add("Entregas dia 10", "Data"); add("Voltar para hoje", "Data");
  add("Mostrar só a base…", "Cards"); add("Voltar para a regional", "Cards");
  add("Deixar mais estreito", "Aparência"); add("Deixar mais largo", "Aparência");
  add("Que horas são?", "Hora"); add("Ajuda", "O que dá pra pedir");
  const { bases, rms, sups } = entidades();
  for (const b of bases) { add(`Dados de ${b}`, "Base"); add(`Mostrar só ${b} nos cards`, "Cards"); }
  for (const r of rms) add(`Mostrar só a RM ${r} nos cards`, "Cards");
  for (const x of sups) add(`Mostrar só o supervisor ${x} nos cards`, "Cards");
  for (const r of rms) add(`Dados da RM ${r}`, "RM");
  for (const x of sups) add(`Dados do supervisor ${x}`, "Supervisor");
  return out;
}
function sugestoes(q: string): Sug[] {
  const t = norm(q).trim();
  if (t.length < 1) return [];
  const pal = t.split(/\s+/).filter(Boolean), tc = comp(t);
  const conta = (x: Sug) => {
    const n = norm(x.t), c = comp(x.t);
    if (!pal.every((p) => n.includes(p) || c.includes(comp(p)))) return c.includes(tc) && tc.length >= 3 ? 50 : -1;
    return (n.startsWith(t) ? 100 : 0) + (pal.every((p) => new RegExp("\\b" + p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).test(n)) ? 30 : 0) - n.length / 10;
  };
  const vistos = new Set<string>(), res: (Sug & { s: number })[] = [];
  for (const r of rec) { const x = { t: r, d: "Recente" }, s = conta(x); if (s >= 0) { res.push({ ...x, s: s + 40 }); vistos.add(norm(r)); } }
  for (const x of catalogo()) { if (vistos.has(norm(x.t))) continue; const s = conta(x); if (s >= 0) { res.push({ ...x, s }); vistos.add(norm(x.t)); } }
  // base com o nome escrito de outro jeito ("f btm 02")
  const b = acharBase(t);
  if (b && !vistos.has(norm(`Dados de ${b}`))) res.push({ t: `Dados de ${b}`, d: "Base", s: 90 });
  return res.sort((a, b) => b.s - a.s).slice(0, 6);
}
let sugAlt = 0, sugSel = -1;
function sugMostrar(inp: HTMLInputElement) {
  const f = inp.form!; let box = f.parentElement!.querySelector<HTMLElement>(`.sug[data-de="${f.id}"]`);
  const l = sugestoes(inp.value); sugSel = -1;
  if (!l.length) { box?.remove(); if (f.id === "fq" && sugAlt) { sugAlt = 0; redim(); } return; }
  if (!box) { box = document.createElement("div"); box.className = "sug " + (f.id === "fq3" ? "baixo" : f.id === "fq" ? "fluxo" : "cima"); box.dataset.de = f.id; f.id === "fq" ? f.after(box) : f.append(box); }
  box.innerHTML = l.map((x, i) => `<button type="button" class="sg" data-sug="${esc(x.t)}" data-i="${i}">${SV('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>')}<span class="ell">${esc(x.t)}</span><small>${esc(x.d)}</small></button>`).join("");
  if (f.id === "fq") { const a = l.length * 34 + 10; if (a !== sugAlt) { sugAlt = a; redim(); } }
}
function sugFechar() { document.querySelectorAll(".sug").forEach((x) => x.remove()); if (sugAlt) { sugAlt = 0; if (S === "listen") redim(); } }
function sugMover(inp: HTMLInputElement, d: number) {
  const box = inp.form!.parentElement!.querySelector<HTMLElement>(`.sug[data-de="${inp.form!.id}"]`); if (!box) return false;
  const bs = [...box.querySelectorAll<HTMLElement>(".sg")]; if (!bs.length) return false;
  sugSel = (sugSel + d + bs.length) % bs.length;
  bs.forEach((b, i) => b.classList.toggle("on", i === sugSel));
  return true;
}
function sugEscolher(inp: HTMLInputElement, t: string) { inp.value = t; sugFechar(); inp.form!.requestSubmit(); }
isl.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.matches("#fq input, #fq2 input, #fq3 input, #fq4 input")) sugMostrar(t); });
isl.addEventListener("keydown", (e) => {
  const t = e.target as HTMLInputElement; if (!t.matches?.("#fq input, #fq2 input, #fq3 input, #fq4 input")) return;
  if (e.key === "ArrowDown" || e.key === "ArrowUp") { if (sugMover(t, e.key === "ArrowDown" ? 1 : -1)) e.preventDefault(); }
  else if ((e.key === "Enter" || e.key === "Tab") && sugSel >= 0) { const b = t.form!.parentElement!.querySelectorAll<HTMLElement>(`.sug[data-de="${t.form!.id}"] .sg`)[sugSel]; if (b) { e.preventDefault(); if (e.key === "Tab") { t.value = b.dataset.sug!; sugMostrar(t); } else sugEscolher(t, b.dataset.sug!); } }
  else if (e.key === "Escape" && document.querySelector(".sug")) { e.stopPropagation(); sugFechar(); }
}, true);
isl.addEventListener("mousedown", (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-sug]"); if (!b) return; e.preventDefault(); const box = b.closest<HTMLElement>(".sug")!, inp = document.querySelector<HTMLInputElement>(`#${box.dataset.de} input`); if (inp) sugEscolher(inp, b.dataset.sug!); });
isl.addEventListener("focusout", (e) => { if ((e.target as HTMLElement).matches?.("#fq input, #fq2 input, #fq3 input, #fq4 input")) setTimeout(() => { if (!document.activeElement?.matches("#fq input, #fq2 input, #fq3 input, #fq4 input")) sugFechar(); }, 120); });
/** recalcula o tamanho da ilha sem animação de troca de tela */
function redim() { const k = k_(), t = alvo(S); isl.style.left = t.x / k + "px"; isl.style.top = t.y / k + "px"; isl.style.width = t.w + "px"; isl.style.height = t.h + "px"; area(t); }

/* ---------- comandos ---------- */
/* nomes de bases, RMs e supervisores achados no texto, com tolerância: "f btm 02", "FBTM02" e "F BTM 02-MG" são a mesma base */
const comp = (x: string) => norm(x).replace(/[^a-z0-9]/g, "");
const PARADAS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "no", "na", "por", "para", "pra", "me", "mostra", "mostrar", "dados", "base", "qual", "quais", "como", "esta", "sla", "rm", "sup", "supervisor"]);
let entCache: { em: number; bases: string[]; rms: string[]; sups: string[] } | null = null;
function entidades() {
  const em = foto?.em ?? 0;
  if (entCache && entCache.em === em) return entCache;
  const L = inds(), uniq = (a: string[]) => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y, "pt-BR"));
  entCache = { em, bases: uniq(L.flatMap((i) => i.linhas.map((x) => x.nome))), rms: uniq(L.flatMap((i) => i.linhas.map((x) => x.rm))), sups: uniq(L.flatMap((i) => i.linhas.map((x) => x.sup))) };
  return entCache;
}
const chavesBase = (n: string) => [...new Set([comp(n), comp(n.replace(/[-\s]*mg$/i, ""))])].filter((k) => k.length >= 4);
function acharBase(l: string) {
  const { bases } = entidades(), lc = comp(l);
  // 1) o nome inteiro (com ou sem "-MG") aparece no texto: fica com o mais comprido
  let melhor: string | null = null, tam = 0;
  for (const n of bases) for (const k of chavesBase(n)) if (k.length > tam && lc.includes(k)) { melhor = n; tam = k.length; }
  if (melhor) return melhor;
  // 2) pedaço do nome com número ("btm 02", "bhz05"): vale se só uma base tiver esse pedaço
  const t = norm(l).split(/[^a-z0-9]+/).filter((x) => x && !PARADAS.has(x));
  for (let w = 3; w >= 1; w--) for (let i = 0; i + w <= t.length; i++) {
    const p = t.slice(i, i + w).join("");
    if (p.length < 4 || !/\d/.test(p)) continue;
    const ach = bases.filter((n) => chavesBase(n).some((k) => k.includes(p)));
    if (ach.length === 1) return ach[0];
  }
  // 3) só a sigla, sem o "F" e o "-MG": "sgt", "car 03"
  const miolo = (n: string) => comp(n.replace(/^f\s+/i, "").replace(/[-\s]*mg$/i, ""));
  for (let w = 2; w >= 1; w--) for (let i = 0; i + w <= t.length; i++) {
    const p = t.slice(i, i + w).join("");
    if (p.length < 3) continue;
    const ach = bases.filter((n) => miolo(n) === p);
    if (ach.length === 1) return ach[0];
  }
  return null;
}
/** bases com nome parecido, para quando não acha */
function parecidas(x: string) {
  const p = comp(x).replace(/^(dadosd[eao]|based[eao]|unidaded[eao])/, "");
  if (p.length < 2) return [];
  const nota = (n: string) => { const c = comp(n); let s = 0; for (let i = 0; i + 2 <= p.length; i++) if (c.includes(p.slice(i, i + 2))) s++; return s; };
  return entidades().bases.map((n) => ({ n, s: nota(n) })).filter((b) => b.s > 0).sort((a, b) => b.s - a.s).slice(0, 4).map((b) => b.n);
}
/** RM ou supervisor citado: nome inteiro, ou só o primeiro nome quando ele é único */
function acharPessoa(l: string, lista: string[]) {
  const lc = comp(l), pal = new Set(norm(l).split(/[^a-z0-9]+/));
  const cheio = lista.filter((n) => comp(n).length >= 4 && lc.includes(comp(n))).sort((a, b) => b.length - a.length)[0];
  if (cheio) return cheio;
  const porNome = (n: string) => norm(n).split(/\s+/).filter((x) => x.length >= 3 && !PARADAS.has(x));
  const ach = lista.filter((n) => { const p = porNome(n); return p.length > 0 && p.some((x) => x.length >= 4 && pal.has(x)); });
  return ach.length === 1 ? ach[0] : null;
}
const acharRm = (l: string) => acharPessoa(l, entidades().rms);
const acharSup = (l: string) => acharPessoa(l, entidades().sups);
/** qual indicador o texto pede */
function qualInd(l: string): Chave | null {
  if (/sem mov|movimenta|parad/.test(l)) return "semmov";
  if (/\bsla\b|no prazo|prazo/.test(l)) return "sla";
  if (/entreg/.test(l)) return "entregas";
  if (/backlog|retid|atrasad/.test(l)) return "backlog";
  if (/colet/.test(l)) return "coletas";
  return null;
}
const NO: Record<string, string> = { sla: "no SLA", semmov: "em sem movimentação", entregas: "nas entregas", backlog: "no backlog", coletas: "nas coletas" };
const DO: Record<string, string> = { sla: "do SLA", semmov: "de sem movimentação", entregas: "das entregas", backlog: "do backlog", coletas: "das coletas" };
const CURTO: Record<Chave, string> = { sla: "SLA", semmov: "sem movimentação", entregas: "entregas", backlog: "backlog", coletas: "coletas", rastreio: "pacotes" } as any;

/* cartão de lista (rankings, abaixo da meta, RM, supervisor, comparação) */
type LinhaLista = { n: string; v: number | null; X: Ind; sub?: string };
let lstH = 220;
function listaCard(k: Chave, titulo: string, sub: string, linhas: LinhaLista[], detalhar: string, texto: string) {
  const I = ind(k)!;
  const mx = Math.max(...linhas.map((r) => (r.X.f === "pct" ? 100 : r.v ?? 0)), 1);
  const linha = (r: LinhaLista, i: number) => {
    const lo = baixo(r.X, r.v), w = r.X.f === "pct" ? r.v ?? 0 : r.X === I ? ((r.v ?? 0) / mx) * 100 : 100;
    return `<div class="lr st" style="--d:${2 + i}"><span class="ell">${esc(r.n)}${r.sub ? ` <small class="mu">${esc(r.sub)}</small>` : ""}</span><span class="mb"><b style="width:${Math.max(4, Math.min(100, w))}%;background:${lo ? "var(--red)" : CORES[r.X.key]}"></b></span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(r.X, r.v)}</b></div>`;
  };
  lstH = 104 + Math.max(1, linhas.length) * 25.5;
  log.push(["mx", texto]);
  dyn("lst", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row" style="gap:10px"><span class="ico" style="background:${CORES[k]}">${IC[k]}</span><span style="line-height:1.25"><b>${esc(titulo)}</b><br><small class="mu ell" style="display:block;max-width:300px">${esc(sub)}</small></span></span></div>
  <div style="margin-top:10px">${linhas.map(linha).join("") || '<div class="mu" style="font-size:12.5px;padding:4px 0">Nada para mostrar.</div>'}</div>
  <div class="row sb st" style="--d:9;margin-top:8px"><small class="mu">${esc(ha(I.atualizado) || I.periodo)}</small><button class="btn" data-go="panel" data-tab="ind" data-ind="${k}" ${detalhar}>Detalhar</button></div>
 </div>`);
  auto(2);
}
const unidades = (I: Ind, g: "rm" | "sup" | null): { nome: string; v: number | null }[] => (g ? grupos(I, g) : porBase(I));
/** "pior" depende do indicador: no SLA é o menor, no backlog é o maior */
function ordenar<T extends { v: number | null }>(I: Ind, l: T[], piores: boolean) {
  const cresc = I.up === piores; // up=maior é melhor
  return [...l].filter((x) => x.v != null).sort((a, b) => (cresc ? a.v! - b.v! : b.v! - a.v!));
}
function resumoDe(nome: string, filtro: (x: { nome: string; rm: string; sup: string }) => boolean, tipo: string) {
  const L = inds(); if (!L.length) return say("Ainda estou carregando os indicadores…");
  const linhas: LinhaLista[] = [];
  let n = 0;
  for (const I of L) {
    const ls = I.linhas.filter(filtro); if (!ls.length) continue;
    n = Math.max(n, ls.length);
    linhas.push({ n: I.nome, v: I.val(I.soma(ls.map((x) => x.s))), X: I });
  }
  if (!linhas.length) return say(`Não achei dados de ${nome}.`);
  const k = (linhas.find((r) => r.X.key === "sla") ?? linhas[0]).X.key;
  listaCard(k, `${tipo} ${nome}`, `${n} unidade${n === 1 ? "" : "s"} · ${GERAL()}`, linhas, tipo === "RM" ? `data-frm="${esc(nome)}"` : "", `${tipo} ${nome}: ${linhas.map((r) => `${r.X.nome} ${fmt(r.X, r.v)}`).join(" · ")}.`);
}
const AJUDA = 'Dá pra pedir: "resumo", "SLA por RM", "piores 5 bases no SLA", "bases abaixo da meta", "meta do SLA", "backlog acima de 5 dias", "dados de BHZ 05", "SLA da RM Fulano", "comparar BHZ 05 e BTM 02", "evolução das entregas", "rastrear JMS…", "me lembra de … em 30 min", "pausar a música", "olhos pixel", "bolinha orbe", "tema neon".';

async function run(t: string) {
  t = t.trim(); if (!t) return;
  const id = ++rid; log.push(["me", t]); acordar(); recentes(t);
  let l = norm(t);
  // música
  if (/^(pausa|pausar|play|tocar|toca|continuar|despausa|para a musica|parar a musica)/.test(l)) { await controleMusica("tocar"); return musicCard(); }
  if (/^(proxima|pula|pular|avanca|avancar|passa)/.test(l)) { await controleMusica("proxima"); return setTimeout(musicCard, 900); }
  if (/^(anterior|volta a musica|voltar a musica|musica anterior)/.test(l)) { await controleMusica("anterior"); return setTimeout(musicCard, 900); }
  if (/abr\w* (o |no )?(spotify|youtube|app da musica|player)/.test(l) && mid) { invoke("midia_abrir", { app: mid.app, titulo: mid.titulo }).catch(() => {}); return say(`Abrindo o ${nomeApp(mid.app)}.`); }
  if (/musica|tocando|player|spotify/.test(l)) return musicCard();
  // ajuda, hora, conversa
  if (/^(ajuda|help|comandos|\?|o que (voce|vc) (faz|sabe)|como (te )?uso)/.test(l)) return say(AJUDA, 3);
  if (/que horas|^horas?\b/.test(l)) return say(`Agora são ${hm(new Date())}.`);
  if (/que dia|^data\b|hoje e que/.test(l)) return say(new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }) + ".");
  if (/^(oi|ola|opa|e ai|bom dia|boa tarde|boa noite)\b/.test(l)) return say(`${saudacao()}, ${nome()}! Em que posso ajudar?`);
  if (/^(obrigad|valeu|vlw|brigad)/.test(l)) return say(`De nada, ${nome()}!`);
  // lembretes, pacotes, telas
  const pid = t.match(/\b[a-z]{2,3}\d{8,}\b/i) || t.match(/\b\d{12,}\b/);
  if (/(meus|ver|abrir|lista) lembretes|^lembretes$/.test(l)) return (tab = "lembretes", go("panel"));
  if (/lembr/.test(l)) return rem(t);
  if (pid || /pacote|rastre/.test(l)) return pid ? pkgCard(pid[0].toUpperCase()) : (tab = "pkg", go("panel"));
  if (/limpa\w* (as )?notifica/.test(l)) { notifs = []; naoLidas = 0; return say("Notificações limpas."); }
  if (/notifica/.test(l)) return (tab = "notifs", go("panel"));
  if (/ajustes|configura|preferencia/.test(l)) { invoke("abrir_ajustes", { secao: null }).catch(() => {}); return say("Abrindo os ajustes."); }
  if (/quem sou|meu cargo|minha conta|meu perfil/.test(l)) return say(perfil ? `${nome()} · ${perfil.cargos?.join(", ") || "sem cargo"} · vê: ${inds().map((I) => I.nome).join(", ") || "nada ainda"}.` : "Você não está conectado.");
  // aparência
  const olho = OLHOS.find(([v, n]) => l.includes("olho") && (l.includes(norm(n)) || l.includes(v)));
  if (olho) { cfg.olhos = olho[0]; gravarCfg(cfg); applyCfg(); return say(`Olhinhos ${olho[1].toLowerCase()} aplicados.`); }
  if (/segunda bolinha|bolinha da musica/.test(l) && /(mais )?(larga|largura|maior|aument)/.test(l) && !/(estreit|menor|diminu)/.test(l)) { cfg.satLarg = Math.min(4, +((cfg.satLarg ?? 1) + 0.2).toFixed(1)); gravarCfg(cfg); applyCfg(); go(S); return say(`Segunda bolinha com ${Math.round(cfg.satLarg * 100)}% da largura.`); }
  if (/segunda bolinha|bolinha da musica/.test(l) && /(estreit|menor|diminu)/.test(l)) { cfg.satLarg = Math.max(0.7, +((cfg.satLarg ?? 1) - 0.2).toFixed(1)); gravarCfg(cfg); applyCfg(); go(S); return say(`Segunda bolinha com ${Math.round(cfg.satLarg * 100)}% da largura.`); }
  const sa = SATS.find(([v, n]) => /segunda bolinha|bolinha da musica/.test(l) && (l.includes(norm(n)) || l.includes(v)));
  if (sa) { cfg.satEstilo = sa[0]; gravarCfg(cfg); sat(); return say(`Segunda bolinha: ${sa[1].toLowerCase()}.`); }
  if (/bolinha|maomao|recolhid/.test(l) && /(topo|em cima|esquerd|direit|canto|embaixo|inferior)/.test(l) && !/segunda/.test(l)) {
    const baixo = /canto|embaixo|inferior/.test(l), esq = /esquerd/.test(l);
    const p: Cfg["bolPos"] = /topo|em cima/.test(l) ? "topo" : baixo ? (esq ? "cantoEsq" : "canto") : esq ? "esq" : "dir";
    cfg.bolPos = p; gravarCfg(cfg); applyCfg(); go(S);
    return say(`Bolinha ${BOLPOS.find(([v]) => v === p)![1].toLowerCase()}.`);
  }
  if (/^(gerar |tirar |fazer )?(print|captura|screenshot|foto da tela)/.test(l)) { if (S !== "panel") { rid++; go("panel"); await wait(500); } gerarPrint(); return; }
  const bol = BOLINHAS.find(([v, n]) => l.includes("bolinha") && (l.includes(norm(n)) || l.includes(v)));
  if (bol) { cfg.bolinha = bol[0]; gravarCfg(cfg); applyCfg(); return say(`Bolinha "${bol[1]}" aplicada.`); }
  const tm = (Object.keys(LOOKS) as Cfg["look"][]).find((x) => l.includes(x) || l.includes(norm(LOOKS[x])));
  if (/tema|estilo|visual|aparencia/.test(l) && tm) { cfg.look = tm; gravarCfg(cfg); applyCfg(); burst(); return say(`Pronto, estilo ${LOOKS[tm]} aplicado.`); }
  if (/aparencia|tema|estilo/.test(l)) return (tab = "look", go("panel"));
  if (/(mais )?(estreit|fin[ao])|diminu\w* (a )?largura|menos larg/.test(l)) { cfg.largura = Math.max(0.6, +((cfg.largura ?? 1) - 0.1).toFixed(2)); gravarCfg(cfg); applyCfg(); go(S); return say(`Notch com ${Math.round(cfg.largura * 100)}% da largura.`); }
  if (/(mais )?larg[ao]\b|aumenta\w* (a )?largura/.test(l)) { cfg.largura = Math.min(1, +((cfg.largura ?? 1) + 0.1).toFixed(2)); gravarCfg(cfg); applyCfg(); go(S); return say(`Notch com ${Math.round(cfg.largura * 100)}% da largura.`); }
  if (/(aumenta|maior)\b.*(ilha|tamanho)|ilha maior/.test(l)) { cfg.escala = Math.min(1.5, +(cfg.escala + 0.1).toFixed(2)); gravarCfg(cfg); applyCfg(); return say("Ilha maior."); }
  if (/(diminui|menor)\b.*(ilha|tamanho)|ilha menor/.test(l)) { cfg.escala = Math.max(0.8, +(cfg.escala - 0.1).toFixed(2)); gravarCfg(cfg); applyCfg(); return say("Ilha menor."); }
  if (/bolinha|minimiz|canto/.test(l)) { modoBolha = true; localStorage.setItem("ilha-bolha", "1"); return go("bolha"); }
  if (/^(fecha|fechar|esconde|recolhe)/.test(l)) return recolher();
  if (/\bsite\b|abrir o redes/.test(l)) { const k = qualInd(l); abrirSite(k ? PAG_SITE[k] ?? "" : ""); return say(k ? `Abrindo ${ind(k)?.nome ?? "o indicador"} no site.` : "Abrindo o site do Redes MG."); }
  if (/versao|atualizac|update/.test(l)) return verificarVersao(true);
  if (/atualiz|recarreg/.test(l)) { go("think"); await atualizar(); return say("Indicadores atualizados."); }

  // escolher de quem são os dados dos cards
  if (/(tira|tirar|limpa|limpar|remove)\w* (o )?filtro|(volta|voltar|mostra|mostrar|ver)\w* (?:(?:pra|para|pro|o|a) )*(geral|regional|tudo|todas)/.test(l)) { mudarEscopo("geral"); return say(`Pronto, os cards voltaram a mostrar ${soFranquias() ? "as Franquias MG" : "a Regional MG"}.`); }
  if (/^(fixa|fixar|filtra|filtrar|foca|focar|acompanha|acompanhar|so mostra|mostra so|mostrar so|ver so|ver apenas|mostrar apenas|cards? d[aoe])/.test(l) || /nos cards/.test(l)) {
    const b = acharBase(l), r = !b ? acharRm(l) : null, sp = !b && !r ? acharSup(l) : null;
    if (b) { mudarEscopo("base", b); return say(`Pronto, os cards agora mostram só ${b}.`); }
    if (r) { mudarEscopo("rm", r); return say(`Pronto, os cards agora mostram só a RM ${r}.`); }
    if (sp) { mudarEscopo("sup", sp); return say(`Pronto, os cards agora mostram só o supervisor ${sp}.`); }
    tab = "escopo"; escVisto = false; return go("panel");
  }
  if (/ver dados de$|escolher (base|rm|supervisor)|trocar (base|rm|supervisor)/.test(l)) { tab = "escopo"; escVisto = false; return go("panel"); }
  // indicadores: espera os dados chegarem
  go("think");
  // data no pedido ("SLA de ontem", "backlog 10/12", "BHZ 03 dia 8"): lê aquele dia antes de responder
  const dt = acharData(l);
  if (dt) {
    l = dt.resto;
    await mudarDia(dt.dia);
    if (id !== rid) return;
    if (!l.replace(/\b(dados|indicadores|ver|mostra\w*|abre|abrir|volta\w*|para|pra|como (foi|estava)|resultado\w*|de|do|da|o|a|e|me)\b/g, "").trim()) {
      tab = "inicio"; dd = null;
      log.push(["mx", diaSel ? `Mostrando os indicadores de ${diaCurto(diaSel)}.` : "Voltei para hoje, ao vivo."]);
      return S === "panel" ? panel() : go("panel");
    }
  }
  if (!foto && carregando) { for (let i = 0; i < 40 && !foto; i++) await wait(250); }
  await wait(350); if (id !== rid) return;
  if (/resumo|indicadores|como (esta|estao|anda|ta)|visao geral|tudo/.test(l) && !qualInd(l)) return sumCard();
  let k = qualInd(l);
  const base = acharBase(l);
  const rm = /\brm\b|regional manager/.test(l) || !base ? acharRm(l) : null;
  const sup = !rm && (/supervis|\bsup\b/.test(l) || !base) ? acharSup(l) : null;
  const g: "rm" | "sup" | null = /por rm|por regional|\brms\b|cada rm/.test(l) || (/\brm\b/.test(l) && !rm) ? "rm" : /por supervis|supervisores|cada supervisor/.test(l) || (/supervis/.test(l) && !sup) ? "sup" : null;
  const nDias = +((l.match(/(\d+)\s*dias?/) || [])[1] ?? 0);
  const nTop = Math.min(10, +((l.match(/(?:top|piores|melhores|maiores|menores|\b)\s*(\d{1,2})\b(?!\s*dias?)/) || [])[1] ?? 0) || 5);

  // comparar duas bases
  if (/compar|versus|\bvs\b| x /.test(l)) {
    const partes = l.split(/\bcom\b|\be\b|versus|\bvs\b| x /).map(acharBase).filter(Boolean) as string[];
    const [a, b] = [...new Set(partes)];
    if (a && b) {
      const L = inds().filter((I) => !k || I.key === k), linhas: LinhaLista[] = [];
      for (const I of L) for (const n of [a, b]) { const x = I.linhas.find((y) => y.nome === n); linhas.push({ n: `${I.nome}`, sub: n, v: x ? I.val(x.s) : null, X: I }); }
      return listaCard((k ?? L[0].key) as Chave, `${a} × ${b}`, k ? CURTO[k] : "Todos os indicadores", linhas, "", `${a} × ${b}: ` + L.map((I) => `${I.nome} ${fmt(I, I.val(I.linhas.find((y) => y.nome === a)?.s ?? I.soma([])))} × ${fmt(I, I.val(I.linhas.find((y) => y.nome === b)?.s ?? I.soma([])))}`).join(" · "));
    }
    const ex = entidades().bases.slice(0, 2).join(" e ") || "BHZ 05 e BTM 02";
    return say(a || b ? `Achei só uma base. Escreva assim: comparar ${ex}.` : `Escreva as duas bases, assim: comparar ${ex}.`, 2);
  }
  // RM ou supervisor citado pelo nome
  if (rm || sup) {
    const quem = (rm ?? sup)!, campo = rm ? "rm" : "sup";
    if (!k) return abrirVisao(rm ? "rm" : "sup", quem);
    const I = ind(k); if (!I) return semAcesso(k);
    const bs = porBase(I).filter((x) => x[campo] === quem);
    const v = I.val(I.soma(bs.map((x) => x.s)));
    const lista = ordenar(I, bs, true).slice(0, 8).map((b) => ({ n: b.nome, v: b.v, X: I }));
    return listaCard(k, `${I.nome} · ${rm ? "RM" : "Supervisor"} ${quem}`, `${fmt(I, v)} no total · ${bs.length} unidades${I.meta != null ? ` · ${bs.filter((b) => baixo(I, b.v)).length} abaixo da meta` : ""}`, lista, rm ? `data-frm="${esc(quem)}"` : "", `${I.nome} de ${quem}: ${fmt(I, v)}. Piores: ${lista.slice(0, 5).map((b) => `${b.n} ${fmt(I, b.v)}`).join(" · ")}.`);
  }
  if (!k && base) return abrirVisao("base", base);
  if (!k && /meta/.test(l)) k = "sla";
  if (!k && /pior|melhor|ranking|top/.test(l)) k = ind("sla") ? "sla" : inds()[0]?.key ?? null;
  if (k) {
    const I = ind(k); if (!I) return semAcesso(k);
    // meta e quem está fora dela
    if (/fora da meta|abaixo da meta|nao bate|nao bateu|abaixo/.test(l) && I.meta != null) {
      const fora = ordenar(I, unidades(I, g).filter((b) => baixo(I, b.v)), true);
      const q = g === "rm" ? "RMs" : g === "sup" ? "supervisores" : "bases";
      return listaCard(k, `${q[0].toUpperCase() + q.slice(1)} abaixo da meta`, `${I.nome} · meta ${FMT.pct(I.meta)} · ${fora.length} ${q}`, fora.slice(0, 8).map((b) => ({ n: b.nome, v: b.v, X: I })), "", fora.length ? `${fora.length} ${q} abaixo da meta em ${I.nome}: ${fora.slice(0, 8).map((b) => `${b.nome} ${fmt(I, b.v)}`).join(" · ")}.` : `Todas as ${q} estão na meta.`);
    }
    if (/acima da meta|na meta|bate a meta|bateram/.test(l) && I.meta != null) {
      const ok = ordenar(I, unidades(I, g).filter((b) => b.v != null && !baixo(I, b.v)), false);
      return listaCard(k, "Na meta", `${I.nome} · meta ${FMT.pct(I.meta)} · ${ok.length} na meta`, ok.slice(0, 8).map((b) => ({ n: b.nome, v: b.v, X: I })), "", `${ok.length} na meta em ${I.nome}.`);
    }
    if (/\bmeta\b/.test(l)) {
      const v = total(I);
      return say(I.meta == null ? `${I.nome} não tem meta.` : `Meta de ${I.nome}: ${FMT.pct(I.meta)}. Agora: ${fmt(I, v)} (${baixo(I, v) ? "abaixo" : "na meta"}), ${porBase(I).filter((b) => baixo(I, b.v)).length} unidades abaixo.`, 2);
    }
    // rankings
    const piores = /pior|piores|ruim|critic|baix/.test(l) ? true : /melhor|melhores|destaque/.test(l) ? false : /maior|maiores|mais/.test(l) ? !I.up : /menor|menores|menos/.test(l) ? I.up : null;
    if (piores != null || /ranking|top/.test(l)) {
      const p = piores ?? true, lista = ordenar(I, unidades(I, g), p).slice(0, nTop);
      const q = g === "rm" ? "RMs" : g === "sup" ? "supervisores" : "bases";
      return listaCard(k, `${p ? "Piores" : "Melhores"} ${nTop} ${q} · ${CURTO[k]}`, `${I.nome} · ${I.periodo}`, lista.map((b) => ({ n: b.nome, v: b.v, X: I })), g ? `data-pg="${g}"` : "", `${p ? "Piores" : "Melhores"} ${q} em ${I.nome}: ${lista.map((b, i) => `${i + 1}. ${b.nome} ${fmt(I, b.v)}`).join(" · ")}.`);
    }
    // evolução
    if (/evolu|historic|tendencia|semana|ultimos|grafico|dias anteriores|ontem/.test(l) && I.serie && !nDias) {
      const s = I.serie, n = s.v.length, ult = s.v[n - 1], ant = s.v[n - 2];
      const linhas = s.rotulos.map((r, i) => ({ n: r, v: s.v[i], X: I })).slice(-8);
      return listaCard(k, `Evolução · ${I.nome}`, n > 1 ? `${s.rotulos[n - 1]}: ${fmt(I, ult)} (${ult >= ant ? "subiu" : "caiu"} de ${fmt(I, ant)})` : I.periodo, linhas, "", `${I.nome} nos últimos dias: ${linhas.map((x) => `${x.n} ${fmt(I, x.v)}`).join(" · ")}.`);
    }
    if ((nDias || /faixa/.test(l)) && !g && !base && FXMIN[k]) return faixaCard(k, nDias);
    if (/quantas (bases|unidades)/.test(l)) return say(`${I.nome}: ${porBase(I).length} unidades no total.`);
    return indCard(k, g, base);
  }
  const pedeBase = l.match(/^(?:dados|base|unidade|como esta|como ta)\s+(?:d[aoe]s?\s+)?(.+)/);
  if (pedeBase) { const p = parecidas(pedeBase[1]); return say(`Não achei a base "${pedeBase[1].toUpperCase()}"${p.length ? `. Parecidas: ${p.join(", ")}` : ""}.`, 2); }
  say(`Não entendi "${t}". ${AJUDA}`, 3);
}
const saudacao = () => { const h = new Date().getHours(); return h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite"; };
async function rem(t: string) {
  let x = t.replace(/^.*?lembr\w*\s*(?:de\s+|que\s+)?/i, "").trim(), em: number;
  const nm = t.match(/em\s+(\d+)\s*min/i), nh = t.match(/em\s+(\d+)\s*h/i), as = t.match(/(?:as|às)\s+(\d{1,2})(?:[:h](\d{2}))?/i);
  if (nm) { em = Date.now() + +nm[1] * 60000; x = x.replace(/\s*em\s+\d+\s*min\w*/i, ""); }
  else if (nh) { em = Date.now() + +nh[1] * 3600000; x = x.replace(/\s*em\s+\d+\s*h\w*/i, ""); }
  else {
    const d = new Date(); if (/amanh/i.test(t)) d.setDate(d.getDate() + 1);
    if (as) d.setHours(+as[1], +(as[2] ?? 0), 0, 0); else if (/amanh/i.test(t)) d.setHours(9, 0, 0, 0); else d.setTime(Date.now() + 3600000);
    em = d.getTime(); x = x.replace(/\s*amanh[ãa]\s*/i, " ").replace(/\s*(?:as|às)\s+\d{1,2}(?:[:h]\d{2})?/i, "");
  }
  x = x.trim() || "Lembrete"; x = x[0].toUpperCase() + x.slice(1);
  rems.unshift({ t: x, em, d: false }); salvarRems();
  say(`Combinado, ${nome()}! Vou te lembrar de "${x}" ${quando(em)}.`); burst();
}
setInterval(() => {
  if (secundaria) return;
  const r = rems.find((x) => !x.d && !x.avisado && x.em <= Date.now());
  if (!r) return;
  r.avisado = true; salvarRems();
  alertCard(`Lembrete, ${nome()}`, r.t, true);
}, 20000);

/* ---------- painel inicial (a ilha aberta, compacta) ---------- */
const rosto = (cls = "") => `<span class="rosto ${cls}"><i></i><i></i></span>`;
/** nome curto para chips: pessoas viram "Primeiro Último" */
function nomeCurto(n: string) {
  const p = n.split(/\s+/).filter(Boolean);
  return p.length > 2 && !/\d/.test(n) ? `${p[0]} ${p[p.length - 1]}` : n;
}
function homeCard() {
  const s = indC("sla"), v = s ? total(s) : null, e = escopoAtivo();
  const d = new Date(), dia = d.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric" }).replace("-feira", "");
  const bs = s ? porBase(s) : [], abaixo = s && s.meta != null ? bs.filter((b) => baixo(s, b.v)).length : 0, lo = !!s && baixo(s, v);
  // widget do SLA: anel do app Atividade
  const wSla = s ? `<button class="w2 w2-sla" data-go="panel" data-tab="ind" data-ind="sla">
    <span class="w2-t" style="color:${CORES.sla}">${IC.sla}SLA${diaSel ? " · " + esc(diaCurto(diaSel)) : ""}</span>
    <span class="w2-anel">${anel(v, s.meta, 112, lo ? "var(--red)" : CORES.sla, 11)}<span class="w2-av"><b data-cu="${v ?? NaN}" data-f="pct">—</b>${s.meta != null ? `<small>meta ${FMT.pct(s.meta)}</small>` : ""}</span></span>
    ${s.meta != null ? `<span class="w2-pe ${abaixo ? "no" : "ok"}">${abaixo ? `${abaixo} de ${bs.length} abaixo` : "Todas na meta"}</span>` : ""}
   </button>`
    : `<div class="w2 w2-sla"><span class="w2-anel">${rosto("gg")}</span><small class="mu">${carregando ? "Carregando…" : e ? "Sem SLA nessa escolha" : "Sem SLA para o seu cargo"}</small></div>`;
  // widget do meio: "Tocando agora" ou os outros indicadores
  let meio: string;
  if (temMusica()) {
    const m = mid!;
    meio = `<div class="w2 w2-mus">${capaAtual ? `<img class="w2-bg" src="${capaAtual}" alt="">` : ""}
     <div class="w2-mus-in">
      <div class="w2-mus-top">${capaHtml(64)}<span class="w2-mus-tx"><b class="ell">${esc(m.titulo)}</b><small class="ell">${esc(m.artista || nomeApp(m.app))}</small></span><button class="w2-app" data-act="abrir-app" title="Abrir no ${esc(nomeApp(m.app))}">${IC.music}</button></div>
      <div class="w2-prog"><span class="mp-t">0:00</span><div class="trilha fina"><b class="mp-bar"></b></div><span class="mp-d">${mmss(m.dur)}</span></div>
      <div class="w2-ctl"><button class="mbt" data-mid="anterior" aria-label="Voltar">${IC.prev}</button><button class="mbt w2-play mp-pp" data-mid="tocar" aria-label="Tocar ou pausar">${m.tocando ? IC.pause : IC.play}</button><button class="mbt" data-mid="proxima" aria-label="Avançar">${IC.next}</button></div>
     </div></div>`;
  } else {
    const mini = (k: Chave) => { const I = indC(k); if (!I) return ""; const x = total(I); return `<button class="w2-k" data-go="${k}"><span class="w2-t" style="color:${CORES[k]}">${IC[k]}${esc(k === "semmov" ? "Parados" : k === "backlog" ? "Backlog" : k === "coletas" ? "Coletas" : I.nome)}</span><b style="${baixo(I, x) ? "color:#ff6961" : ""}">${fmt(I, x)}</b><small>${esc(I.u)}</small></button>`; };
    meio = `<div class="w2 w2-ks">${mini("backlog")}${mini("semmov")}${mini("entregas")}${mini("coletas")}</div>`;
  }
  // atalhos: botões redondos da Central de Controle
  const cc = (ic: string, t: string, attr: string) => `<button class="cc" ${attr} title="${t}" aria-label="${t}">${IC[ic]}</button>`;
  const chip = `<button class="ph2-chip" data-act="escopo" title="Ver dados de: ${esc(escopoNome())}">${IC.filter}${esc(e ? (e.tipo === "rm" ? "RM " : e.tipo === "sup" ? "Sup. " : "") + nomeCurto(e.nome) : GERAL())}</button>`;
  $("#hv").innerHTML = `<div class="ph2">
  <div class="ph2-top">${rosto()}<b>${esc(dia[0].toUpperCase() + dia.slice(1))}</b><span class="ph2-h">${hm(d)}</span>${chip}${diaSel ? `<button class="ph2-chip on" data-act="dia-hoje" title="Voltar para hoje">${IC.cal}${esc(diaCurto(diaSel))} ✕</button>` : ""}<span style="flex:1"></span>${atualizacao ? `<button class="ph2-upd" data-act="mostrar-upd" title="Nova versão ${esc(atualizacao.version)}">${IC.up}Atualizar</button>` : ""}<button class="ph2-mais" data-go="panel" data-tab="inicio">Abrir painel ›</button></div>
  <div class="ph2-grid">${wSla}${meio}<div class="ph2-cc">${cc("chart", "Indicadores", 'data-go="panel" data-tab="ind"')}${cc("pkg", "Pacotes", 'data-go="panel" data-tab="pkg"')}${cc("bell", "Lembretes", 'data-go="panel" data-tab="lembretes"')}${cc("chat", "Conversa", 'data-go="panel" data-tab="conversa"')}${cc("music", "Música", 'data-go="panel" data-tab="musica"')}${cc("sliders", "Ajustes", 'data-act="setup"')}</div></div>
  <form class="ph2-in" id="fq2">${SV('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>', 1.8)}<input id="q2" autocomplete="off" spellcheck="false" placeholder="Pergunte ou pesquise uma base, RM ou indicador" aria-label="Peça algo"><button class="ph2-env" aria-label="Enviar">${SV('<path d="M8 13V3M4 7l4-4 4 4"/>', 2.2)}</button></form>
 </div>`;
  countUp($("#hv"));
  tickMusica();
}
/** pergunta feita dentro do painel: a resposta fica na conversa, sem fechar o painel */
async function conversar(t: string) {
  if (!t.trim()) return;
  tab = "conversa";
  mudo = true;
  try { await run(t); } finally { mudo = false; }
  if (S === "panel") panel();
}

/* ---------- painel ---------- */
const TABS: [string, string, string][] = [["inicio", "Início", "home"], ["conversa", "Conversa", "chat"], ["lembretes", "Lembretes", "bell"], ["notifs", "Notificações", "inbox"], ["escopo", "Ver dados de", "filter"], ["visao", "Visão geral", "chart"], ["ind", "Indicadores", "chart"], ["pkg", "Pacotes", "pkg"], ["musica", "Música", "music"], ["look", "Aparência", "paint"], ["conta", "Conta", "user"]];
const snap = () => ({ tab, pi, pg, prm, psup, dd, vis });
function track() { const s = snap(); if (last && !navBack && JSON.stringify(s) !== JSON.stringify(last)) { hist.push(last); if (hist.length > 30) hist.shift(); } last = s; navBack = false; }
function back() { if (!hist.length) return; ({ tab, pi, pg, prm, psup, dd, vis } = hist.pop()); navBack = true; panel(); }
function header() {
  const sub = tab === "ind" && ind(pi) && (dd || pg !== "base");
  if (!hist.length && !sub) return "";
  const c = [TABS.find((x) => x[0] === tab)![1]];
  if (tab === "visao" && vis) c.push((vis.tipo === "rm" ? "RM " : vis.tipo === "sup" ? "Supervisor " : "") + vis.nome);
  if (tab === "ind" && ind(pi)) { c.push(ind(pi)!.nome); if (dd) c.push(dd); else if (pg !== "base") c.push(pg === "rm" ? "Por RM" : "Por supervisor"); }
  return `<div class="nav">${hist.length ? `<button class="bk" data-act="back" title="Voltar (Alt+←)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 3 5 8l5 5"/></svg>Voltar</button>` : ""}<span class="cr">${c.map((x, i) => (i === c.length - 1 ? `<b>${esc(x)}</b>` : esc(x))).join(" › ")}</span></div>`;
}
function panel() {
  track();
  if (tab === "notifs") naoLidas = 0;
  const pend = rems.filter((r) => !r.d).length;
  const TILE: Record<string, string> = { inicio: "#0a84ff", conversa: "#30d158", lembretes: "#ff9f0a", escopo: "#5e5ce6", pkg: "#ac8e68", musica: "#ff375f", notifs: "#ff453a", ajustes: "#8e8e93" };
  const corDe = (attr: string) => { const ik = attr.match(/data-ind="(\w+)"/)?.[1]; if (ik) return CORES[ik as Chave]; const t = attr.match(/data-tab="(\w+)"/)?.[1] ?? (attr.includes("setup") ? "ajustes" : ""); return TILE[t] ?? "#8e8e93"; };
  const item = (on: boolean, ic: string, n: string, attr: string, extra = "") => `<button class="sbi ${on ? "on" : ""}" ${attr}><span class="sbi-ic" style="--tile:${corDe(attr)}">${ic}</span><span class="sbi-t">${n}</span>${extra}</button>`;
  const L = inds();
  const nav = `<small class="sbg">Principal</small>
   ${item(tab === "inicio", IC.home, "Início", 'data-tab="inicio"')}
   ${item(tab === "conversa", IC.chat, "Conversa", 'data-tab="conversa"')}
   ${item(tab === "lembretes", IC.bell, "Lembretes", 'data-tab="lembretes"', pend ? `<em class="sbn">${pend}</em>` : "")}
   ${item(tab === "escopo", IC.filter, "Ver dados de", 'data-tab="escopo"', `<em class="sb-esc ell">${esc(escopoNome(true))}</em>`)}
   <small class="sbg">Indicadores</small>
   ${L.map((I) => item(tab === "ind" && pi === I.key, IC[I.key], esc(I.nome), `data-tab="ind" data-ind="${I.key}"`, baixo(I, total(I)) ? `<i class="sbp"></i>` : "")).join("")}
   ${perfil && pode(perfil, "rastreio") ? item(tab === "pkg", IC.pkg, "Pacotes", 'data-tab="pkg"') : ""}
   <small class="sbg">Suas coisas</small>
   ${item(tab === "musica", IC.music, "Música", 'data-tab="musica"', temMusica() && mid!.tocando ? viz(3, "mini") : "")}
   ${item(tab === "notifs", IC.inbox, "Notificações", 'data-tab="notifs" id="sb-notifs"', naoLidas ? `<em class="sbn">${naoLidas}</em>` : "")}`;
  const mp = temMusica() ? `<div class="sb-mp">${capaHtml(32, "mini")}<div style="flex:1;min-width:0;line-height:1.2"><b class="ell" style="display:block;font-size:12.5px">${esc(mid!.titulo)}</b><small class="mu ell" style="display:block">${esc(mid!.artista)}</small></div><button class="mbt mp-pp" data-mid="tocar" aria-label="Tocar ou pausar">${mid!.tocando ? IC.pause : IC.play}</button></div>` : "";
  $("#pv").innerHTML = `<div class="app">
  <aside class="sb2"><div class="sb-logo">${rosto("lg")}<div style="line-height:1.15"><b>Redes</b><small class="mu" style="display:block">${esc(nome())}${perfil?.cargos?.[0] ? " · " + esc(perfil.cargos[0]) : ""}</small></div></div>
   <nav class="sb-nav">${nav}</nav>
   ${mp}
   ${item(false, IC.sliders, "Ajustes", 'data-act="setup"', atualizacao ? `<i class="sbp"></i>` : "")}
  </aside>
  <section class="mn">
   <div class="topo2"><form class="busca" id="fq3">${SV('<circle cx="7" cy="7" r="4.5"/><path d="M10.5 10.5 14 14"/>')}<input autocomplete="off" spellcheck="false" placeholder="Peça, pergunte ou anote" aria-label="Peça, pergunte ou anote"><span class="kbds"><kbd>Ctrl</kbd><kbd>⇧</kbd><kbd>Espaço</kbd></span></form><label class="dia-sel ${diaSel ? "on" : ""}" title="Consultar outro dia">${IC.cal}<span>${diaSel ? esc(diaCurto(diaSel)) : "Hoje"}</span><input type="date" id="diasel" value="${diaSel ?? hojeLocal()}" max="${hojeLocal()}" aria-label="Dia"></label>${diaSel ? `<button class="tbb" data-act="dia-hoje" title="Voltar para hoje, ao vivo">${IC.x}</button>` : ""}<span style="flex:1"></span><small class="mu tb-st">${carregando ? "carregando…" : foto ? (foto.dia ? "Dia salvo" : esc(ha(new Date(foto.em).toISOString()).replace(/^Atualizado/, "Conferido"))) : ""}</small><button class="tbb" data-act="print" title="Gerar print desta tela inteira (sem cortar)">${SV('<rect x="1.5" y="4" width="13" height="9.5" rx="2"/><circle cx="8" cy="8.7" r="2.4"/><path d="M5.5 4l1-1.8h3l1 1.8"/>')}</button><button class="tbb" data-act="refresh" title="Atualizar agora">${IC.refresh}</button><button class="tbb" data-act="bolha" title="Virar bolinha">${IC.pin}</button><button class="tbb" data-go="fechar" title="Recolher (Esc)">${IC.x}</button></div>
   <div class="pm" id="pm">${header()}${view()}</div>
  </section>
 </div>`;
  countUp($("#pm"));
  tickMusica();
  if (tab === "conversa") { const c = document.querySelector<HTMLElement>(".chat"); if (c) c.scrollTop = c.scrollHeight; }
}
function repm() { const pm = document.querySelector<HTMLElement>("#pm"); if (!pm) return panel(); track(); if (tab === "notifs") { naoLidas = 0; badgeNotifs(); } pm.innerHTML = header() + view(); pm.style.animation = "none"; void pm.offsetWidth; pm.style.animation = ""; countUp(pm); tickMusica(); }
function view(): string {
  if (tab === "inicio") return vInicio();
  if (tab === "ind") return dd ? vDrill() : vInd();
  if (tab === "musica") return vMusica();
  if (tab === "pkg") return vPkg();
  if (tab === "lembretes") return `<h2>Lembretes</h2><p class="sub">A ilha te avisa na hora</p><form class="pin" id="rf"><input id="ri" placeholder='Ex.: "revisar o backlog amanhã às 10h"' aria-label="Novo lembrete"><button class="btn">Criar</button></form><div class="chips">${["em 10 min", "em 30 min", "em 1 h", "amanhã às 9h"].map((c) => `<button class="chip" data-when="${c}">${c}</button>`).join("")}</div>${rems.map((r, i) => `<div class="li"><button class="ck ${r.d ? "y" : ""}" data-rck="${i}" aria-label="Concluir">${r.d ? "✓" : ""}</button><span class="${r.d ? "done" : ""}" style="flex:1">${esc(r.t)}<br><small class="mu">${esc(quando(r.em))}</small></span><button class="ib" data-rdel="${i}" aria-label="Apagar">✕</button></div>`).join("") || '<div class="vazio">Nenhum lembrete.</div>'}`;
  if (tab === "conversa") return `<div class="conv"><div class="row" style="gap:10px;margin-bottom:12px">${rosto("lg")}<div><h2 style="margin:0">Conversa</h2><small class="mu">Pergunte sobre os indicadores, peça lembretes ou controle a música</small></div></div><div class="chat">${log.map(([w, m]) => `<div class="msg ${w === "me" ? "me" : "mx"}">${esc(m)}</div>`).join("")}</div><div class="chips" style="margin:10px 0 8px">${["Resumo dos indicadores", "Piores 5 bases no SLA", "Bases abaixo da meta", "SLA por RM", "Backlog acima de 10 dias", "Evolução das entregas", "Coletas pendentes", "Comparar duas bases", "Me lembra de revisar o SLA em 30 min", "Ajuda"].map((c) => `<button class="chip" data-conv="${esc(c)}">${esc(c)}</button>`).join("")}</div><form class="ph-in" id="fq4" style="margin:0">${rosto("sm")}<input autocomplete="off" spellcheck="false" placeholder='Escreva para a Ilha… ex.: "dados de BHZ 05" ou "piores RMs no SLA"' aria-label="Escreva para a Ilha"><button class="ph-env" aria-label="Enviar">${SV('<path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5"/>', 2)}</button></form></div>`;
  if (tab === "notifs") return vNotifs();
  if (tab === "escopo") return vEscopo();
  if (tab === "visao") return vVisao();
  if (tab === "look") return vLook();
  if (tab === "conta") return vConta();
  return "";
}
/** variação do último ponto da série em relação ao anterior, com a cor certa (melhorou/piorou) */
function tendencia(I: Ind) {
  const s = I.serie; if (!s || s.v.length < 2) return "";
  let fim = s.v.length - 1; while (fim > 0 && I.f !== "pct" && s.v[fim] === 0) fim--;
  if (fim < 1) return "";
  const d = s.v[fim] - s.v[fim - 1]; if (!d) return `<span class="tend">= ${esc(s.rotulos[fim - 1])}</span>`;
  const bom = I.up ? d > 0 : d < 0, txt = I.f === "pct" ? Math.abs(d).toFixed(1).replace(".", ",") + " p.p." : FMT.int(Math.abs(d));
  return `<span class="tend ${bom ? "ok" : "no"}">${d > 0 ? "▲" : "▼"} ${txt}<small> vs ${esc(s.rotulos[fim - 1])}</small></span>`;
}
function vInicio() {
  const L = indsC(), err = foto ? Object.keys(foto.erros) : [], e = escopoAtivo();
  const quando = (diaSel ? new Date(diaSel + "T12:00:00") : new Date()).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
  const topo = `<div class="rs-topo"><div><h2>Resumo</h2><small class="mu"><span style="text-transform:capitalize">${esc(quando)}</span>${diaSel ? " · dados salvos" : ""} · ${esc(escopoNome())}</small></div>
   <button class="esc-chip grande" data-act="escopo">${IC.filter}${esc(escopoNome(true))} ▾</button></div>`;
  if (!L.length) return topo + `<div class="cd vazio-g">${carregando ? "Carregando os indicadores…" : e ? "Nenhum indicador para essa escolha." : "Nenhum indicador disponível para o seu cargo."}</div>`;
  // 1) faixa de indicadores (o mais importante no canto de cima à esquerda)
  const kpi = (I: Ind) => {
    const v = total(I), lo = baixo(I, v);
    return `<button class="cd rs-k" data-tab="ind" data-ind="${I.key}" style="--c:${CORES[I.key]}">
     <span class="rs-kt" title="${esc(I.nome)} · ${esc(I.periodo)}">${IC[I.key]}<span class="ell">${esc(I.key === "sla" ? "SLA" : I.key === "semmov" ? "Sem movimentação" : I.key === "coletas" ? "Coletas" : I.key === "backlog" ? "Backlog" : I.nome)}</span></span>
     <span class="rs-kv"><b data-cu="${v ?? NaN}" data-f="${I.f}" style="${lo ? "color:#ff6961" : ""}">—</b><small>${I.f === "pct" ? (I.meta != null ? "meta " + FMT.pct(I.meta) : "") : esc(I.u)}</small></span>
     <span class="rs-sp">${I.serie ? spark(I.serie.v, 24, CORES[I.key], I.meta) : ""}</span>
     <span class="rs-kf">${tendencia(I) || `<span class="tend">${esc(I.periodo)}</span>`}</span>
    </button>`;
  };
  const s = indC("sla"), bl = indC("backlog");
  // 2) gráfico do dia + quem precisa de atenção
  const graf = s && s.serie ? `<div class="cd rs-graf"><div class="rs-ch"><span class="rs-kt" style="color:${CORES.sla}">${IC.sla}SLA ao longo do dia</span><button class="rs-mais" data-tab="ind" data-ind="sla">Detalhes ›</button></div>${colunas(s, 214)}</div>`
    : (L[0].serie ? `<div class="cd rs-graf"><div class="rs-ch"><span class="rs-kt" style="color:${CORES[L[0].key]}">${IC[L[0].key]}${esc(L[0].nome)}</span><button class="rs-mais" data-tab="ind" data-ind="${L[0].key}">Detalhes ›</button></div>${colunas(L[0], 150)}</div>` : "");
  const fora = s && s.meta != null ? porBase(s).filter((b) => baixo(s, b.v)).sort(desc) : [];
  const atencao = s && s.meta != null ? `<div class="cd rs-at"><div class="rs-ch"><span class="rs-kt" style="color:#ff6961">${SV('<path d="M8 2.5 14 13H2z"/><path d="M8 6.5v3M8 11.3v.2"/>', 2)}Abaixo da meta</span><span class="tag ${fora.length ? "no" : "ok"}">${fora.length} de ${porBase(s).length}</span></div>
    ${fora.length ? `<div class="rs-lista">${fora.slice(0, 5).map((b) => `<button class="rs-li" data-act="visao" data-t="base" data-n="${esc(b.nome)}"><span class="ell"><b>${esc(b.nome)}</b><small class="mu ell">${esc([b.rm && "RM " + b.rm, b.sup].filter(Boolean).join(" · "))}</small></span><b style="color:#ff6961">${fmt(s, b.v)}</b><i>›</i></button>`).join("")}</div>${fora.length > 5 ? `<button class="rs-mais rs-ver" data-tab="ind" data-ind="sla">Ver as ${fora.length}</button>` : ""}`
      : `<div class="rs-ok">${SV('<circle cx="8" cy="8" r="6"/><path d="m5.3 8.2 1.8 1.8 3.6-3.8"/>', 2)}<b>Todas na meta</b><small class="mu">Nenhuma unidade abaixo de ${FMT.pct(s.meta)}</small></div>`}</div>` : "";
  // 3) comparações: o nível de baixo (RMs, supervisores ou bases) e as faixas do backlog
  const nivel: { t: string; l: { nome: string; v: number | null }[]; tipo: "rm" | "sup" | "base" } | null = !s || e?.tipo === "base" ? null : !e ? { t: "SLA por RM", l: grupos(s, "rm"), tipo: "rm" } : e.tipo === "rm" ? { t: "SLA por supervisor", l: grupos(s, "sup"), tipo: "sup" } : { t: "SLA por base", l: porBase(s), tipo: "base" };
  const cardRM = s && nivel ? `<div class="cd rs-rk"><div class="rs-ch"><span class="rs-kt" style="color:${CORES.sla}">${IC.sla}${nivel.t}</span><button class="rs-mais" data-tab="ind" data-ind="sla">Ver tudo ›</button></div>
    ${[...nivel.l].sort(desc).slice(0, 6).map((r) => `<button class="rs-li" data-act="visao" data-t="${nivel.tipo}" data-n="${esc(r.nome)}"><span class="ell"><b>${esc(r.nome)}</b></span><span class="mb"><b style="width:${Math.max(3, r.v ?? 0)}%;background:${baixo(s, r.v) ? "var(--red)" : CORES.sla}"></b></span><b style="color:${baixo(s, r.v) ? "#ff6961" : "inherit"}">${fmt(s, r.v)}</b><i>›</i></button>`).join("")}</div>` : "";
  const cardBL = bl && bl.faixas ? (() => { const f = bl.faixas.de(bl.soma(bl.linhas.map((l) => l.s))), t = f.reduce((a, c) => a + c, 0) || 1; const cor = (i: number) => FXC[Math.round((i / Math.max(1, f.length - 1)) * (FXC.length - 1))];
    return `<div class="cd rs-bl"><div class="rs-ch"><span class="rs-kt" style="color:${CORES.backlog}">${IC.backlog}Backlog por dias retido</span><button class="rs-mais" data-tab="ind" data-ind="backlog">Detalhes ›</button></div>
     <div class="rs-blv"><b>${FMT.int(total(bl))}</b><small class="mu">retidos</small></div>
     <div class="stk" style="height:10px;margin:12px 0 14px">${f.map((v, i) => `<i style="width:${(v / t) * 100}%;background:${cor(i)}"></i>`).join("")}</div>
     <div class="rs-leg">${bl.faixas.rotulos.map((r, i) => `<span><i style="background:${cor(i)}"></i><small class="mu">${esc(r)}</small><b>${FMT.int(f[i])}</b><em>${Math.round((f[i] / t) * 100)}%</em></span>`).join("")}</div></div>`; })() : "";
  return `${topo}
  <div class="rs-ks" style="--n:${L.length}">${L.map(kpi).join("")}</div>
  <div class="rs-meio ${atencao ? "" : "so"}">${graf}${atencao}</div>
  <div class="rs-baixo">${cardRM}${cardBL}</div>
  ${err.length ? `<p class="sub" style="margin:12px 0 0;color:#ff6961">${foto?.dia ? err.map((k) => esc(foto!.erros[k as Chave] ?? "")).join(" ") : `Não consegui ler: ${err.map((k) => esc(ind(k as Chave)?.nome ?? k)).join(", ")}.`}</p>` : ""}`;
}
function vMusica() {
  if (!cfg.player) return `<h2>Música</h2><div class="vazio">O player está desligado. Ligue na aba Conta.</div>`;
  if (!temMusica()) return `<h2>Música</h2><div class="vazio">Nada tocando agora. Dê play no Spotify, no YouTube ou em qualquer player e ele aparece aqui.</div>`;
  const m = mid!;
  return `<div class="mus2"><div class="player">${capaHtml(190, "grande")}<div class="pl-info"><small class="mu row" style="gap:6px">${IC.music.replace("<svg", '<svg width="12" height="12"')}Tocando no ${esc(nomeApp(m.app))}</small><h2 style="font-size:28px;margin:6px 0 2px" class="ell">${esc(m.titulo)}</h2><p class="mu" style="margin:0 0 16px">${esc(m.artista)}</p>${viz(36, "grande")}<div class="trilha" style="margin-top:16px"><b class="mp-bar"></b><i class="mp-bol"></i></div><div class="row sb mu" style="font-size:12px;margin-top:5px"><span class="mp-t">0:00</span><span class="mp-d">${mmss(m.dur)}</span></div><div class="row" style="justify-content:center;gap:22px;margin-top:8px"><button class="mbt" data-mid="anterior" aria-label="Voltar">${IC.prev}</button><button class="mbt grande mp-pp" data-mid="tocar" aria-label="Tocar ou pausar">${m.tocando ? IC.pause : IC.play}</button><button class="mbt" data-mid="proxima" aria-label="Avançar">${IC.next}</button></div><div class="row" style="justify-content:center;margin-top:14px">${botaoApp()}</div></div></div>${htmlLetra()}</div>`;
}
function rowsFor() {
  const I = indP(pi)!;
  if (pg === "base") {
    let l = porBase(I).map((b) => ({ n: b.nome, v: b.v, sub: [b.rm && "RM " + b.rm, b.sup].filter(Boolean).join(" · "), rm: b.rm, sup: b.sup, base: b.nome }));
    if (prm) l = l.filter((r) => r.rm === prm);
    if (psup) l = l.filter((r) => r.sup === psup);
    if (pq) l = l.filter((r) => norm(r.n).includes(norm(pq)));
    return l.sort(desc);
  }
  let l = grupos(I, pg).map((r) => ({ n: r.nome, v: r.v, sub: `${r.n} unidade${r.n === 1 ? "" : "s"}`, g: r.nome }));
  if (pg === "sup" && prm) { const ok = new Set(I.linhas.filter((x) => x.rm === prm).map((x) => x.sup)); l = l.filter((r) => ok.has(r.g)); }
  if (pq) l = l.filter((r) => norm(r.n).includes(norm(pq)));
  return l.sort(desc);
}
function rk() {
  const I = indP(pi)!, l = rowsFor() as any[], mx = Math.max(...l.map((r) => r.v ?? 0), 1);
  const lo0 = I.meta != null ? Math.max(0, Math.min(...l.map((r) => r.v ?? 100), I.meta) - 5) : 0;
  return l.map((r, i) => {
    const w = I.f === "pct" ? (((r.v ?? lo0) - lo0) / (100 - lo0)) * 100 : ((r.v ?? 0) / mx) * 100, lo = baixo(I, r.v);
    const attr = r.base ? `data-dd="${esc(r.base)}"` : pg === "rm" ? `data-frm="${esc(r.g)}"` : `data-fsup="${esc(r.g)}"`;
    return `<button class="hb" ${attr}><em>${i + 1}º</em><span style="line-height:1.25"><span class="ell" style="display:block">${esc(r.n)}</span>${r.sub ? `<small class="mu ell" style="display:block">${esc(r.sub)}</small>` : ""}</span><span class="tr"><b class="${lo ? "lo" : ""}" style="width:${Math.max(2, Math.min(100, w))}%;background:${lo ? "" : CORES[I.key]};animation-delay:${Math.min(i, 20) * 0.03}s"></b>${I.meta != null ? `<i style="left:${((I.meta - lo0) / (100 - lo0)) * 100}%"></i>` : ""}</span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(I, r.v)}</b></button>`;
  }).join("") || '<div class="vazio">Nada encontrado com esses filtros.</div>';
}
function vInd() {
  const L = escopoAtivo() ? indsC() : inds(); if (!L.length) return `<div class="vazio">${carregando ? "Carregando…" : escopoAtivo() && inds().length ? `Nada de ${esc(escopoNome())} nos indicadores. <button class="bt2" data-act="escopo-geral">Ver ${soFranquias() ? "as Franquias MG" : "a Regional MG"}</button>` : !foto ? "Conectando ao Redes… os indicadores aparecem assim que a leitura chegar." : "Nenhum indicador disponível para o seu cargo."}</div>`;
  if (!indP(pi)) pi = L[0].key;
  const I = indP(pi)!, v = total(I);
  const rms = [...new Set(I.linhas.map((x) => x.rm).filter(Boolean))].sort();
  const bs = porBase(I), fora = I.meta != null ? bs.filter((b) => baixo(I, b.v)).length : null, lo = baixo(I, v);
  const stat = (t: string, val: string, sub = "", cor = "") => `<div class="cd ri-s"><small class="mu">${t}</small><b style="${cor ? "color:" + cor : ""}">${val}</b>${sub ? `<small class="mu">${sub}</small>` : ""}</div>`;
  return `<div class="ri-topo"><span class="ico ri-ico" style="background:${CORES[pi]}">${IC[pi]}</span><div style="flex:1;min-width:0"><h2>${esc(I.nome)}</h2><small class="mu">${esc(I.periodo)}${I.atualizado ? ` · o Redes atualizou às ${hm(new Date(I.atualizado))} (${esc(ha(I.atualizado).replace(/^Atualizado /, ""))})` : ""} · ${bs.length} unidades</small></div><button class="esc-chip ri-esc" data-act="escopo" title="Escolher de quem são os dados">${esc(escopoNome(true))}</button><button class="bt2" data-act="site-ind" data-k="${pi}" title="Abrir esta página no site do Redes">${IC.exp} Abrir no site</button></div>
 <div class="ri-ss">
  <div class="cd ri-s ri-hero">${I.f === "pct" ? `<span class="ri-anel">${anel(v, I.meta, 64, lo ? "var(--red)" : CORES[pi], 7)}</span>` : ""}<span><small class="mu">${I.f === "pct" ? "Agora" : "Total"}</small><b class="big" data-cu="${v ?? NaN}" data-f="${I.f}" style="${lo ? "color:#ff6961" : ""}">—</b></span></div>
  ${I.meta != null ? stat("Meta", FMT.pct(I.meta), lo ? "ainda não atingida" : "atingida ✓") : stat("Unidade", esc(I.u))}
  ${fora != null ? stat("Abaixo da meta", String(fora), `de ${bs.length} unidades`, fora ? "#ff6961" : "var(--ap-green)") : stat("Unidades", String(bs.length), "com dados")}
  <div class="cd ri-s"><small class="mu">Tendência</small>${tendencia(I) || '<b class="mu">—</b>'}</div>
 </div>
 ${I.aviso ? `<p class="aviso">${esc(I.aviso)}</p>` : ""}
 ${I.serie ? `<div class="cd ri-graf">${colunas(I, 150)}</div>` : ""}
 <div class="ctr"><div class="seg" style="margin:0">${([["base", "Por base"], ["rm", "Por RM"], ["sup", "Por supervisor"]] as const).map(([k, n]) => `<button class="${k === pg ? "on" : ""}" data-pg="${k}">${n}</button>`).join("")}</div>
 ${pg !== "rm" ? `<select id="frm" aria-label="Filtrar RM"><option value="">Todos os RMs</option>${rms.map((r) => `<option value="${esc(r)}" ${prm === r ? "selected" : ""}>RM ${esc(r)}</option>`).join("")}</select>` : ""}
 <input id="fbusca" placeholder="Buscar…" value="${esc(pq)}" style="flex:1;min-width:120px" aria-label="Buscar">
 ${psup ? `<button class="chip" data-fsup="">Supervisor: ${esc(psup)} ✕</button>` : ""}</div>
 <small class="mu">Ranking do maior para o menor${pg === "base" ? " · toque numa base para detalhar" : ""}</small>
 <div id="rk" style="margin-top:6px">${rk()}</div>`;
}
function vDrill() {
  const L = inds(), b = L.flatMap((I) => I.linhas).find((x) => x.nome === dd);
  if (!b) { dd = null; return vInd(); }
  return `${hist.length ? "" : '<button class="bt2" data-dd="" style="margin-bottom:12px">← Voltar à lista</button>'}
 <h2>${esc(b.nome)}</h2><p class="sub">${esc([b.tipo, b.rm && "RM " + b.rm, b.sup && "Supervisor " + b.sup].filter(Boolean).join(" · "))}</p>
 <div class="g5">${L.map((I) => { const l = I.linhas.find((x) => x.nome === dd); const v = l ? I.val(l.s) : null; const bs = porBase(I).sort(desc); const r = l ? bs.findIndex((x) => x.nome === dd) + 1 : 0; return `<button class="cd kpi" data-pind="${I.key}" data-dd="" style="--c:${CORES[I.key]}"><span class="row sb"><small class="mu">${esc(I.nome)}</small><span class="ico sm" style="background:${CORES[I.key]}">${IC[I.key]}</span></span><div class="big" style="font-size:24px;margin:6px 0 2px;${baixo(I, v) ? "color:#ff8a80" : ""}" data-cu="${v ?? NaN}" data-f="${I.f}">—</div><small class="mu">${r ? `${r}º de ${bs.length}` : "sem dados"}</small></button>`; }).join("")}</div>
 ${L.filter((I) => I.faixas).map((I) => { const l = I.linhas.find((x) => x.nome === dd); if (!l) return ""; const f = I.faixas!.de(l.s), t = f.reduce((a, c) => a + c, 0); if (!t) return ""; const cor = (i: number) => FXC[Math.round((i / Math.max(1, f.length - 1)) * (FXC.length - 1))]; return `<h3 style="margin:16px 0 6px">${esc(I.nome)} por faixa · ${FMT.int(t)}</h3><div class="stk">${f.map((v, i) => `<i style="width:${(v / t) * 100}%;background:${cor(i)};animation-delay:${0.2 + i * 0.08}s"></i>`).join("")}</div><div class="row" style="gap:10px;flex-wrap:wrap;margin-top:6px">${I.faixas!.rotulos.map((r, i) => `<small class="row" style="gap:4px"><i style="width:8px;height:8px;border-radius:2px;background:${cor(i)}"></i>${esc(r)}: ${FMT.int(f[i])}</small>`).join("")}</div>`; }).join("")}
 <div class="row" style="margin-top:14px;gap:8px"><button class="btn" data-act="ddsay">Mostrar na ilha</button><button class="bt2" data-copy="${esc(`${b.nome} — ` + L.map((I) => { const l = I.linhas.find((x) => x.nome === dd); return `${I.nome} ${fmt(I, l ? I.val(l.s) : null)}`; }).join(" · "))}">Copiar resumo</button></div>`;
}
function vPkg() {
  if (!perfil || !pode(perfil, "rastreio")) return `<h2>Status do pacote</h2><div class="vazio">Seu cargo no Redes não tem acesso ao Status do Pacote.</div>`;
  return `<h2>Status do pacote</h2><p class="sub">Os pacotes que você consultou no site (só você vê). Para consultar novos, use o site.</p>
 <div class="ctr" style="margin-top:0"><input id="fbusca" placeholder="Buscar ID…" value="${esc(pq)}" style="flex:1" aria-label="Buscar ID"><button class="bt2" data-act="pkcopy">Copiar IDs</button><button class="bt2" data-act="site-pkg">Consultar no site</button></div>
 <div id="rk">${listaPkg()}</div>`;
}
function listaPkg() {
  const rs = (foto?.rastreio ?? []) as Rastreio[];
  const f = pq ? rs.filter((r) => r.pedido.toLowerCase().includes(pq.toLowerCase())) : rs;
  return f.slice(0, 200).map((r) => { const s = situacaoDe(r); return `<button class="li" style="width:100%;text-align:left" data-say="status do pacote ${esc(r.pedido)}"><span style="width:9px;height:9px;border-radius:50%;background:${COR_SIT[s] ?? "#ffd166"};flex:none"></span><span style="flex:1;line-height:1.35"><b>${esc(r.pedido)}</b><br><small class="mu">${esc([s, r.base].filter(Boolean).join(" · "))}</small></span><small class="mu">${esc(r.bipado_em ? new Date(r.bipado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}</small></button>`; }).join("") || '<div class="vazio">Nenhum pacote consultado.</div>';
}
function vLook() {
  const opt = (key: keyof Cfg, list: [string, string, string?][]) => `<div class="opt">${list.map(([v, n, pv]) => `<button class="${String(cfg[key]) === v ? "on" : ""}" data-cfg="${key}:${v}">${pv || ""}${n}</button>`).join("")}</div>`;
  const pvOlho = (o: string) => `<span class="pv-rosto" data-olhos="${o}"><span class="rosto lg"><i></i><i></i></span></span>`;
  return `<h2>Aparência</h2><p class="sub">Muda na hora e fica salvo</p>

 <h3>Bolinha (dois cliques na ilha)</h3>${opt("bolinha", BOLINHAS.map(([v, n]) => [v, n]))}
 <h3>Onde a bolinha fica</h3>${opt("bolPos", BOLPOS.map(([v, n]) => [v, n]))}
 <h3>Estilo da ilha</h3>${opt("look", [["grafite", "Grafite", '<span class="pv" style="background:#050506;box-shadow:0 0 0 1px #333"></span>'], ["vidro", "Vidro", '<span class="pv" style="background:linear-gradient(rgba(255,255,255,.25),rgba(255,255,255,.25)),linear-gradient(90deg,#8a4f9c,#e07a8a);box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)"></span>'], ["neon", "Neon", `<span class="pv" style="background:#050506;box-shadow:0 0 0 1.5px ${cfg.acc},0 0 10px ${cfg.acc}"></span>`], ["aurora", "Aurora", '<span class="pv" style="background:linear-gradient(90deg,#ff6bb5,#b18cff,#4de8ff,#b8f34a)"></span>'], ["claro", "Claro", '<span class="pv" style="background:#fbfbfd;box-shadow:0 0 0 1px #ccc"></span>']])}
 <h3>Cor de destaque</h3><div class="sw">${ACC.map((c) => `<button class="${cfg.acc === c ? "on" : ""}" data-cfg="acc:${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}</div>
 <h3>Tamanho</h3>${opt("escala", [["0.88", "Compacta"], ["1", "Normal"], ["1.14", "Grande"]])}
 <h3>Posição na tela</h3>${opt("pos", [["center", "Topo, centro"], ["left", "Topo, esquerda"], ["right", "Topo, direita"], ["bottom", "Embaixo"]])}
 <h3>Animação</h3>${opt("ease", [["suave", "Suave"], ["elastica", "Elástica"], ["rapida", "Rápida"]])}
 <p class="sub">Dica: dois cliques na ilha viram uma bolinha no canto inferior direito; um clique na bolinha traz ela de volta.</p>
 <div class="row" style="gap:8px"><button class="btn" data-act="setup">Todas as configurações</button><button class="bt2" data-act="reset">Restaurar padrão</button></div>`;
}
let autoOn: boolean | null = null, versao = "";
function vConta() {
  if (autoOn === null) isEnabled().then((v) => { autoOn = v; if (tab === "conta") repm(); }).catch(() => { autoOn = false; });
  const ck = (on: boolean | null, act: string, txt: string) => `<div class="li"><span style="flex:1">${txt}</span><button class="ck ${on ? "y" : ""}" data-act="${act}" aria-label="${txt}">${on ? "✓" : ""}</button></div>`;
  return `<h2>Conta e app</h2><p class="sub">Conectado ao Redes MG</p>
 <div class="cd" style="margin-bottom:12px"><b>${esc(perfil?.nome ?? "")}</b><br><small class="mu">@${esc(perfil?.usuario ?? "")} · ${esc((perfil?.cargos?.length ? perfil.cargos : [perfil?.cargo ?? ""]).join(", "))}</small></div>
 <form class="pin" id="fap"><input id="iap" value="${esc(cfg.apelido)}" placeholder="Como a ilha deve te chamar?" aria-label="Seu nome na ilha" maxlength="24"><button class="btn">Salvar nome</button></form>
 ${ck(autoOn, "autostart", "Iniciar com o Windows")}
 ${ck(cfg.alertas, "alertas", "Alertas na ilha (meta do SLA, backlog de 7 dias)")}
 ${ck(cfg.player, "player", "Mostrar o que está tocando (player com visualizer)")}
 <div class="li"><span style="flex:1">Versão ${esc(versao)}${atualizacao ? ` · <b style="color:var(--acc)">${esc(atualizacao.version)} disponível</b>` : ""}</span><button class="bt2" data-act="${atualizacao ? "mostrar-upd" : "versao"}">${atualizacao ? "Atualizar" : "Verificar atualizações"}</button></div>
 <div class="row" style="gap:8px;margin-top:14px;flex-wrap:wrap"><button class="bt2" data-act="setup">Configurações</button><button class="bt2" data-act="site">Abrir o site</button><button class="bt2" data-act="sair" style="color:#ff8a80">Sair da conta</button></div>`;
}

/* ---------- eventos ---------- */
let cliqueT = 0;
function act(e: Event): boolean {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-go],[data-act],[data-tab],[data-say],[data-conv],[data-rck],[data-rdel],[data-copy],[data-when],[data-pind],[data-pg],[data-dd],[data-frm],[data-fsup],[data-cfg],[data-mid]");
  if (!el) return false;
  const d = el.dataset;
  if (d.mid) { controleMusica(d.mid); return true; }
  if (d.go) {
    rid++;
    const g = d.go;
    if ((CHAVES as string[]).includes(g)) indCard(g as Chave, null, d.base ?? null);
    else if (g === "panel") { if (d.tab) tab = d.tab; if (d.ind) { pi = d.ind as Chave; dd = d.dd ?? null; } go("panel"); }
    else if (g === "fechar") recolher();
    else go(g);
    return true;
  }
  if (d.tab) { tab = d.tab; if (d.ind) { pi = d.ind as Chave; dd = null; } S === "panel" ? panel() : go("panel"); return true; }
  if (d.pind) { pi = d.pind as Chave; if (d.dd != null) dd = null; repm(); return true; }
  if (d.dd != null) { dd = d.dd || null; repm(); return true; }
  if (d.pg) { pg = d.pg as typeof pg; psup = ""; repm(); return true; }
  if (d.frm != null) { pg = "base"; prm = d.frm; psup = ""; repm(); return true; }
  if (d.fsup != null) { pg = "base"; psup = d.fsup; repm(); return true; }
  if (d.cfg) { const [k, v] = d.cfg.split(":"); (cfg as any)[k] = k === "escala" ? Number(v) : v; gravarCfg(cfg); applyCfg(); go("panel"); return true; }
  if (d.act) { acao(d.act, el); return true; }
  if (d.say) { run(d.say); return true; }
  if (d.conv) { conversar(d.conv); return true; }
  if (d.rck) { const r = rems[+d.rck]; r.d = !r.d; salvarRems(); if (r.d) burst(); repm(); return true; }
  if (d.rdel) { rems.splice(+d.rdel, 1); salvarRems(); repm(); return true; }
  if (d.copy) { copiar(d.copy, el); return true; }
  if (d.when) { const i = $<HTMLInputElement>("#ri"); rem(`lembrar de ${i.value.trim() || "Lembrete"} ${d.when}`).then(() => { tab = "lembretes"; }); return true; }
  return false;
}
function virarBolha(on: boolean) {
  modoBolha = on;
  try { localStorage.setItem("ilha-bolha", on ? "1" : "0"); } catch { /* sem espaço */ }
  rid++; go(on ? "bolha" : "idle");
}
async function acao(a: string, el: HTMLElement) {
  if (a === "back") back();
  if (a === "refresh") { await atualizar(); repm(); }
  if (a === "print") gerarPrint();
  if (a === "site") abrirSite("");
  if (a === "site-pkg") abrirSite("/indicadores/rastreio");
  if (a === "site-ind") abrirSite(PAG_SITE[(el.dataset.k || pi) as Chave] ?? "/indicadores");
  if (a === "pkcopy") copiar(((foto?.rastreio ?? []) as Rastreio[]).map((r) => r.pedido).join("\n"), el);
  if (a === "ddsay") { const b = dd; rid++; indCard(pi, null, b); }
  if (a === "bolha") virarBolha(true);
  if (a === "notch") virarBolha(false);
  if (a === "dia-hoje") { mudarDia(null).then(() => { if (S === "panel") panel(); else if (S === "home") homeCard(); }); return; }
  if (a === "visao") { abrirVisao(el.dataset.t as "base" | "rm" | "sup", el.dataset.n ?? ""); return; }
  if (a === "escopo-geral") { mudarEscopo("geral"); repm(); }
  if (a === "escopo") { escVisto = false; tab = "escopo"; S === "panel" ? repm() : go("panel"); }
  if (a === "esc-tipo") { escTipo = el.dataset.t as Cfg["escopo"]["tipo"]; const e = escopoAtivo(); if (e && e.tipo !== escTipo) { /* só troca a lista */ } repmSemEsc(); }
  if (a === "esc-sel") { tab = "inicio"; mudarEscopo(el.dataset.t as Cfg["escopo"]["tipo"], el.dataset.n ?? ""); panel(); }
  if (a === "notif-abrir") { const n = notifs.find((x) => x.id === Number(el.dataset.nid)); if (n) invoke("midia_abrir", { app: n.app, titulo: "" }).catch(() => say(`Não achei a janela do ${nomeNotif(n.app)}.`)); recolher(); }
  if (a === "notif-limpar") { notifs = []; naoLidas = 0; panel(); }
  if (a === "naoincomodar") invoke("abrir_notif_windows").catch(() => {});
  if (a === "sem-balao") { cfg.semBalao = !cfg.semBalao; gravarCfg(cfg); baloes(); repm(); }
  if (a === "abrir-app" && mid) { invoke("midia_abrir", { app: mid.app, titulo: mid.titulo }).catch(() => say("Não achei a janela de onde está tocando.")); recolher(); }
  if (a === "reset") { cfg = { ...PADRAO, ativos: cfg.ativos, atalho: cfg.atalho, apelido: cfg.apelido, configurado: true }; gravarCfg(cfg); applyCfg(); go("panel"); }
  if (a === "autostart") { try { autoOn ? await disable() : await enable(); autoOn = await isEnabled(); } catch { /* sem permissão */ } repm(); }
  if (a === "alertas") { cfg.alertas = !cfg.alertas; gravarCfg(cfg); repm(); }
  if (a === "player") { cfg.player = !cfg.player; gravarCfg(cfg); repm(); }
  if (a === "versao") verificarVersao(true);
  if (a === "mostrar-upd") updCard();
  if (a === "instalar") instalar();
  if (a === "prefs-conta" || a === "prefs-pc") escolherPrefs(a === "prefs-conta");
  if (a === "setup") invoke("abrir_ajustes", { secao: tab === "look" ? "aparencia" : "geral" });
  if (a === "sair") { await sair(); perfil = null; foto = null; baloes(); await invoke("ilha_extras_fechar", { manter: [] }).catch(() => {}); await win.hide(); invoke("abrir_setup"); }
}
/* páginas de cada indicador no site do Redes */
const PAG_SITE: Partial<Record<Chave, string>> = { sla: "/indicadores", semmov: "/indicadores/sem-movimentacao", entregas: "/indicadores/entregas", backlog: "/indicadores/backlog", coletas: "/indicadores/coletas" };
function abrirSite(caminho: string) {
  openUrl(SITE + caminho).catch(() => say("Não consegui abrir o navegador. Confira se tem um navegador padrão no Windows."));
}
function copiar(text: string, el: HTMLElement) {
  navigator.clipboard?.writeText(text).catch(() => {});
  const s = el.querySelector("small"); if (s) s.textContent = "copiado ✓"; else el.animate([{ transform: "scale(1.2)" }, { transform: "scale(1)" }], { duration: 300 });
}
isl.addEventListener("click", (e) => {
  if (act(e)) return;
  // bolinha: um clique abre o card compacto, dois cliques voltam para o notch
  if (S === "bolha") { clearTimeout(cliqueT); cliqueT = window.setTimeout(() => { rid++; miniCard(); }, 240); return; }
  // espera um instante para saber se é clique simples (perguntar) ou duplo (virar bolinha)
  if (S === "idle") { clearTimeout(cliqueT); cliqueT = window.setTimeout(() => { rid++; go("home"); }, 240); }
});
isl.addEventListener("dblclick", (e) => {
  if ((e.target as HTMLElement).closest("input,button,select,.pm")) return;
  if (S === "bolha" || (modoBolha && !(e.target as HTMLElement).closest(".pm,.app"))) { clearTimeout(cliqueT); virarBolha(false); return; }
  if (S === "idle" || S === "listen" || S === "reply") { clearTimeout(cliqueT); virarBolha(true); }
  else if (S === "home" && (e.target as HTMLElement).closest(".ph-top")) { virarBolha(true); }
});
/* rolar a bolinha do mouse para baixo em cima do notch abre a tela inicial */
let rodaT = 0;
isl.addEventListener("wheel", (e) => {
  if (S === "panel") return;
  e.preventDefault(); clearTimeout(cliqueT); acordar();
  if (Date.now() - rodaT < 450) return;
  rodaT = Date.now(); rid++;
  if (e.deltaY > 0) { if (S === "home") { tab = "inicio"; dd = null; go("panel"); } else go("home"); }
  else if (S === "home") go(repouso());
}, { passive: false });
isl.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target as HTMLElement;
  sugFechar();
  if (f.id === "fq") { const q = $<HTMLInputElement>("#q"); const v = q.value; q.value = ""; run(v); }
  if (f.id === "fq2") { const q = $<HTMLInputElement>("#q2"); const v = q.value; q.value = ""; run(v); }
  if (f.id === "fq3" || f.id === "fq4") { const q = f.querySelector("input") as HTMLInputElement; const v = q.value; q.value = ""; conversar(v); }
  if (f.id === "rf") { const v = $<HTMLInputElement>("#ri").value.trim(); if (v) rem("lembrar de " + v).then(() => { tab = "lembretes"; }); }
  if (f.id === "fap") { cfg.apelido = $<HTMLInputElement>("#iap").value.trim().slice(0, 24); gravarCfg(cfg); burst(); panel(); }
});
isl.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.id === "fbusca") { pq = t.value; const r = document.querySelector("#rk"); if (r) r.innerHTML = tab === "pkg" ? listaPkg() : rk(); } });
isl.addEventListener("change", (e) => { const t = e.target as HTMLSelectElement; if (t.id === "frm") { prm = t.value; psup = ""; repm(); } });
addEventListener("keydown", (e) => {
  if (e.key === "Escape") { e.preventDefault(); recolher(); return; }
  if (S === "panel" && ((e.altKey && e.key === "ArrowLeft") || (e.key === "Backspace" && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName)))) { e.preventDefault(); back(); }
});
addEventListener("mouseup", (e) => { if (e.button === 3 && S === "panel") { e.preventDefault(); back(); } });
const aberta = () => S === "panel" || S === "listen" || S === "home";
win.onFocusChanged(({ payload: focado }) => { if (!focado && aberta()) setTimeout(() => { if (aberta()) go(repouso()); }, 200); });
addEventListener("resize", () => go(S));

/* ---------- dados ---------- */
async function atualizar(forcar = false) {
  if (!perfil) { buscarPerfil(); return; }
  if (carregando) { if (!forcar) return; for (let i = 0; i < 80 && carregando; i++) await wait(100); }
  carregando = true;
  try {
    const nova = await lerFoto(perfil, cfg.ativos, diaSel);
    const velha = foto; foto = nova;
    // alertas só comparando duas leituras de hoje
    if (velha && cfg.alertas && !velha.dia && !nova.dia) alertas(velha, nova);
  } catch { /* sem internet: mantém a última leitura */ }
  carregando = false;
  if (S === "idle") idle();
  if (S === "bolha") bolha();
  if (S === "panel") {
    // a lista de indicadores do menu mudou (ex.: chegou a primeira leitura): monta o painel de novo
    const noMenu = [...document.querySelectorAll<HTMLElement>(".sb2 [data-ind]")].map((e) => e.dataset.ind).join(","), agora = inds().map((I) => I.key).join(",");
    if (noMenu !== agora) panel();
    else if (!/lembretes|conta/.test(tab) && !(document.activeElement instanceof HTMLInputElement)) repm();
  }
}
function alertas(a: Foto, b: Foto) {
  if (secundaria) return;
  const sa = a.inds.sla, sb = b.inds.sla;
  if (sa && sb && sb.meta != null) { const va = total(sa), vb = total(sb); if (va != null && vb != null && va >= sb.meta && vb < sb.meta) return alertCard("SLA abaixo da meta", `Regional em ${FMT.pct(vb)} · meta ${FMT.pct(sb.meta)}`, false, "sla"); }
  for (const k of ["backlog", "semmov"] as Chave[]) {
    const ia = a.inds[k], ib = b.inds[k]; if (!ia?.faixas || !ib?.faixas) continue;
    if (k === "backlog" && ia.periodo !== ib.periodo) continue;   // virou o dia: não é a mesma foto
    const ult = (I: Ind, s: any) => { const f = I.faixas!.de(s); return f[f.length - 1]; };
    const pa = new Map(ia.linhas.map((l) => [l.nome, ult(ia, l.s)]));
    const piora = ib.linhas.map((l) => ({ n: l.nome, d: ult(ib, l.s) - (pa.get(l.nome) ?? 0) })).sort((x, y) => y.d - x.d)[0];
    if (piora && piora.d >= 10) return alertCard(k === "backlog" ? "Backlog retido há 7 dias subiu" : "Pacotes parados há 15 dias ou mais subiram", `${piora.n}: +${piora.d} desde a última leitura`, false, k, piora.n);
  }
}
let loop = 0;
function agendar() { clearInterval(loop); loop = window.setInterval(atualizar, Math.max(2, cfg.intervalo) * 60000); }

/* ---------- print da tela do painel: a tela inteira numa imagem só, sem cortar nem paginar ----------
   Uma cópia invisível da tela, com tudo aberto (sem rolagem e sem animação), vira PNG em 2x.
   O arquivo vai para Imagens › JetPeeky (o Explorer abre com ele marcado) e também é copiado. */
let printando = false;
async function gerarPrint() {
  const pm = document.querySelector<HTMLElement>("#pm");
  if (!pm) return say("Abra o painel na tela que você quer e peça o print de novo.");
  if (printando) return;
  printando = true;
  const btn = document.querySelector<HTMLElement>('[data-act="print"]'); btn?.classList.add("girando");
  const agora = new Date(), z2 = (n: number) => String(n).padStart(2, "0");
  const quando = `${z2(agora.getDate())}/${z2(agora.getMonth() + 1)}/${agora.getFullYear()} ${z2(agora.getHours())}:${z2(agora.getMinutes())}`;
  const tela = tituloPrint();
  const w = Math.max(720, pm.clientWidth);
  const box = document.createElement("div");
  box.className = "pm print-pm";
  box.style.width = w + "px";
  box.innerHTML = `<div class="print-topo">${rosto("lg")}<div><b>${esc(tela)}</b><small>JetPeeky · Redes MG · ${esc(escopoNome())}${foto?.dia ? " · dia " + esc(foto.dia.split("-").reverse().join("/")) : ""} · gerado em ${quando}</small></div></div>${pm.innerHTML}<div class="print-rodape">Developed by: Eduardo Rodrigues</div>`;
  box.querySelectorAll<HTMLElement>("[data-cu]").forEach((e, i) => { const o = pm.querySelectorAll<HTMLElement>("[data-cu]")[i]; if (o) e.textContent = o.textContent; });
  pm.parentElement!.appendChild(box);
  try {
    await wait(80);
    const url = await domToPng(box, { width: w, height: box.scrollHeight, scale: 2, backgroundColor: "#141416" });
    const nome = `JetPeeky ${tela} ${agora.getFullYear()}-${z2(agora.getMonth() + 1)}-${z2(agora.getDate())} ${z2(agora.getHours())}h${z2(agora.getMinutes())}`;
    await invoke<string>("salvar_print", { png: url, nome });
    let copiou = false;
    try { const blob = await (await fetch(url)).blob(); await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); copiou = true; } catch { /* sem área de transferência */ }
    say(`Print salvo em Imagens › JetPeeky${copiou ? " e copiado (é só colar com Ctrl+V)" : ""}.`);
  } catch {
    say("Não consegui gerar o print agora. Tente de novo.");
  } finally {
    box.remove(); printando = false; btn?.classList.remove("girando");
  }
}
function tituloPrint() {
  if (tab === "ind") { const I = ind(pi); if (dd) return `${dd} · ${I?.nome ?? "Indicadores"}`; const filtros = [prm && "RM " + prm, psup && "supervisor " + psup, pq && `"${pq}"`].filter(Boolean).join(", ");
    return I ? `${I.nome}${pg === "rm" ? " por RM" : pg === "sup" ? " por supervisor" : " por base"}${filtros ? " · " + filtros : ""}` : "Indicadores"; }
  const T: Record<string, string> = { inicio: "Início", conversa: "Conversa", lembretes: "Lembretes", escopo: "Ver dados de", pkg: "Pacotes", musica: "Música", notifs: "Notificações", visao: "Visão geral" };
  return T[tab] ?? "Painel";
}

/* ---------- atualização do app ---------- */
async function verificarVersao(avisar: boolean) {
  if (secundaria) return;
  try {
    const achada = await check();
    if (achada) {
      atualizacao = achada;
      // instala sozinha: baixa agora e instala quando o PC ficar parado um pouco (ninguém precisa clicar)
      atualizarSozinho(achada);
      if (avisar) updCard();
    } else if (avisar) say(`Você já está na versão mais nova (${versao}).`);
  } catch (e) {
    // mostra o motivo (ex.: rede da empresa bloqueando o GitHub) para dar para resolver
    if (avisar) say(`Não consegui verificar atualizações agora (${String((e as Error)?.message ?? e).slice(0, 140)}). Dá para instalar direto pelo instalador do site do Redes, na página JetPeeky.`);
  }
}
/* Atualização automática: a versão nova é baixada em segundo plano assim que aparece e instalada quando
   ninguém mexe no PC por 1 minuto (ou em no máximo 2 horas, ou na hora, se a pessoa clicar em "Atualizar").
   Antes, a versão nova só aparecia num cartão no notch esperando um clique, e passava despercebida. */
let baixando: string | null = null, baixada: string | null = null;
async function atualizarSozinho(u: Update) {
  if (baixando === u.version || baixada === u.version) return;
  baixando = u.version;
  try {
    await u.download();
    baixada = u.version;
  } catch {
    baixando = null;
    return; // tenta de novo na próxima conferida (5 minutos)
  }
  baixando = null;
  const desde = Date.now();
  for (;;) {
    const parado = await invoke<number>("ocioso_seg").catch(() => 0);
    if (parado >= 60 || Date.now() - desde > 2 * 3600_000) break;
    await wait(15_000);
  }
  try {
    say(`Atualizando o JetPeeky para a versão ${u.version}…`);
    await wait(2500);
    await u.install();
    await relaunch();
  } catch {
    baixada = null; // na próxima conferida baixa e tenta de novo
  }
}
/** notificação do Windows uma vez por versão nova */
async function avisarVersao(v: string) {
  try {
    if (localStorage.getItem("ilha-upd-avisada") === v) return;
    let ok = await isPermissionGranted();
    if (!ok) ok = (await requestPermission()) === "granted";
    if (!ok) return;
    sendNotification({ title: "JetPeeky · nova versão", body: `A versão ${v} está pronta. Clique em "Atualizar" no notch para instalar.` });
    localStorage.setItem("ilha-upd-avisada", v);
  } catch { /* sem notificação: o cartão no notch continua */ }
}
async function instalar() {
  if (!atualizacao) return;
  if (baixada === atualizacao.version) { try { await atualizacao.install(); await relaunch(); return; } catch { baixada = null; } }
  const btn = document.querySelector<HTMLButtonElement>("#ubtn"), bar = document.querySelector<HTMLElement>("#ubar");
  if (btn) { btn.disabled = true; btn.textContent = "Baixando…"; }
  clearTimeout(autoT);
  let tt = 0, baixado = 0;
  try {
    await atualizacao.downloadAndInstall((ev) => {
      if (ev.event === "Started") tt = ev.data.contentLength ?? 0;
      if (ev.event === "Progress") { baixado += ev.data.chunkLength; if (bar && tt) bar.style.width = Math.min(100, (baixado / tt) * 100) + "%"; }
      if (ev.event === "Finished" && btn) btn.textContent = "Instalando…";
    });
    await relaunch();
  } catch { if (btn) { btn.disabled = false; btn.textContent = "Tentar de novo"; } }
}

/* ---------- extensão do Chrome (Coletor JMS): mantém a pasta sempre na versão do site ---------- */
let extRodando = false;
async function verificarExtensao(avisar: boolean) {
  if (secundaria || extRodando) return;
  cfg = lerCfg();
  if (!cfg.extAuto && !avisar) return;
  extRodando = true;
  const st = { em: Date.now(), local: null as string | null, site: null as string | null, erro: null as string | null, atualizada: lerExtStatus()?.atualizada ?? null };
  try {
    // primeira vez: acha a pasta sozinho (se houver só uma)
    if (!cfg.extPasta) {
      const achadas = await invoke<string[]>("ext_procurar").catch(() => [] as string[]);
      if (achadas.length === 1) { cfg.extPasta = achadas[0]; gravarCfg(cfg); }
      else { st.erro = achadas.length ? "Achei mais de uma pasta da extensão. Escolha qual nos Ajustes." : "Não achei a pasta da extensão. Escolha nos Ajustes."; return; }
    }
    st.local = await invoke<string | null>("ext_versao", { pasta: cfg.extPasta });
    if (!st.local) { st.erro = "A pasta escolhida não é a da extensão. Escolha de novo nos Ajustes."; return; }
    const r = await fetch(`${SITE}/api/extensao`, { cache: "no-store" });
    const j = (await r.json()) as { versao?: string; url?: string };
    st.site = j.versao ?? null;
    if (!j.versao || !j.url) { st.erro = "O site não respondeu a versão da extensão."; return; }
    if (versaoMenor(st.local, j.versao)) {
      const nova = await invoke<string>("ext_atualizar", { pasta: cfg.extPasta, url: j.url });
      st.local = nova; st.atualizada = nova;
      try {
        let ok = await isPermissionGranted();
        if (!ok) ok = (await requestPermission()) === "granted";
        if (ok) sendNotification({ title: "JetPeeky · extensão do Chrome", body: `A extensão Coletor JMS foi atualizada para a ${nova}. Ela se recarrega sozinha no Chrome.` });
      } catch { /* sem notificação */ }
      if (avisar) say(`Extensão do Chrome atualizada para a ${nova}.`);
    } else if (avisar) say(`A extensão do Chrome já está na mais nova (${st.local}).`);
  } catch (e) {
    st.erro = `Não deu para atualizar a extensão agora: ${String((e as Error)?.message ?? e).slice(0, 160)}`;
    if (avisar) say("Não consegui atualizar a extensão do Chrome agora.");
  } finally {
    gravarExtStatus(st);
    extRodando = false;
    emit("ext-status").catch(() => {});
  }
}

/* ---------- início ---------- */
async function atalho() {
  if (secundaria) return;
  try { await unregisterAll(); await register(cfg.atalho, (e) => { if (e.state !== "Pressed") return; if (!perfil) { invoke("abrir_setup"); return; } win.show(); rid++; go("home"); }); } catch { /* atalho em uso por outro programa */ }
}
let iniciado = false;
async function iniciar() {
  cfg = lerCfg(); applyCfg();
  versao = await getVersion().catch(() => "");
  const p = await eu();
  if (p === null || !cfg.configurado) { await win.hide(); if (!secundaria) await invoke("abrir_setup"); return; }
  if (p !== "offline") perfil = p;
  else { perfil = perfilGuardado(); buscarPerfil(); } // sem internet ainda (abriu junto com o Windows): usa o último perfil e tenta de novo
  await sincronizarDock();
  await cobrirTela();
  await wait(60);
  go(repouso());
  await win.show();
  await atalho();
  baloes();
  agendar();
  atualizar();
  if (!iniciado) {
    iniciado = true;
    if (!secundaria) setTimeout(() => { if (S === repouso()) say(`${saudacao()}, ${nome()}!`); }, 900);
    setTimeout(() => verificarVersao(false), 8000);
    setInterval(() => verificarVersao(false), 5 * 60000); // procura versão nova a cada 5 minutos, em segundo plano
    // extensão do Chrome: confere logo depois de abrir e junto com as versões do app
    setTimeout(() => verificarExtensao(false), 20000);
    setInterval(() => verificarExtensao(false), 30 * 60000);
    // tempo real: cada leitura nova no Redes atualiza todos os indicadores juntos, na hora
    aoVivo(aoMudarNoRedes);
    lacoConta();
    addEventListener("online", () => { if (!perfil) buscarPerfil(); else atualizar(true); });
  }
}
/* ---------- dock no estilo do Mac (no lugar da barra de tarefas) ----------
   Ligado: a barra do Windows some e o dock reserva o espaço embaixo. Desligado: a barra volta como era
   (também devolve a barra se o JetPeeky tiver fechado de mau jeito com o dock ligado). */
let dockAntes = "", menuAntes = "", appsAntes = "";
async function sincronizarDock() {
  if (secundaria) return;
  // tecla Windows sozinha abre o Launchpad (só com o dock ligado)
  invoke("dock_tecla_win", { ligar: !!cfg.dockOn && cfg.dockTeclaWin !== false }).catch(() => {});
  const km = `${!!cfg.menuOn}|${cfg.menuReserva !== false}|${cfg.menuTela || "todas"}`;
  if (km !== menuAntes) {
    menuAntes = km;
    await invoke("menu_ligar", { ligar: !!cfg.menuOn, reservar: cfg.menuReserva !== false, tela: cfg.menuTela || "todas" }).catch(() => {});
    // a área livre da tela muda com a barra: o notch vai para logo abaixo dela
    setTimeout(() => cobrirTela().then(() => go(S)), 700);
  }
  // ícones dos apps (os recolhidos perto do relógio) na barra de menus
  const ka = String(!!cfg.menuOn && cfg.menuApps !== false);
  if (ka !== appsAntes) { const antes = appsAntes; appsAntes = ka; if (ka === "true" || antes) invoke("bandeja_ligar", { ligar: ka === "true" }).catch(() => {}); }
  const k = `${!!cfg.dockOn}|${dockAltura(cfg)}|${cfg.dockLado}|${cfg.dockTela}`;
  if (k === dockAntes) return;
  const mudouEspaco = dockAntes !== "";
  dockAntes = k;
  await invoke("dock_ligar", { ligar: !!cfg.dockOn, altura: dockAltura(cfg), lado: cfg.dockLado || "baixo", tela: cfg.dockTela || "principal" }).catch(() => {});
  // a área livre da tela mudou: a ilha se ajusta a ela
  if (mudouEspaco) setTimeout(() => cobrirTela().then(() => go(S)), 700);
}

/* ---------- preferências na conta (valem em qualquer PC) ----------
   As configurações vão para a conta do Redes quando mudam aqui; ao abrir (e a cada 5 minutos) vem da conta o que
   outro PC tiver mudado por último. Um PC pode ficar de fora e ter as suas próprias (Ajustes, Conta). */
let assinConta = "";
async function lacoConta() {
  for (;;) {
    if (perfil && !secundaria) {
      const r = await trazerDaConta(perfil.usuario).catch(() => "igual" as const);
      assinConta = assinatura();
      if (r === "perguntar") perguntarPrefs();
    }
    await wait(5 * 60000);
  }
}
setInterval(() => {
  if (!perfil || secundaria || !assinConta) return;
  const a = assinatura();
  if (a !== assinConta) { assinConta = a; mudouAqui(); }
}, 4000);

/* tabelas que o banco avisa quando terminam de ser atualizadas */
const TAB_DADOS = new Set(["sat_meta", "sla_config", "sla_coletas", "semmov_coletas", "entregas_coletas", "backlog_status_coletas", "coleta_coletas", "bases"]);
const TAB_PERFIL = new Set(["usuarios", "cargos", "usuario_cargos"]);
let vivoT = 0, vivoDesde = 0;
function aoMudarNoRedes(tabela: string) {
  if (tabela === "jetpeeky") { versaoNovaAvisada(); return; }
  if (TAB_PERFIL.has(tabela)) { eu().then((q) => { if (q && q !== "offline") { perfil = q; atualizar(true); } }).catch(() => {}); return; }
  if (tabela !== "*" && !TAB_DADOS.has(tabela)) return;
  // avisos seguidos (vários indicadores terminando juntos) viram uma leitura só de tudo
  // (mas avisos sem parar não seguram a leitura: ela sai no máximo 3 s depois do primeiro)
  if (!vivoDesde) vivoDesde = Date.now();
  clearTimeout(vivoT);
  vivoT = window.setTimeout(() => { vivoDesde = 0; atualizar(true); }, Math.max(0, Math.min(1200, 3000 - (Date.now() - vivoDesde))));
}
/* garantia do tempo real: a cada 45 s confere só a hora da última leitura do SLA no Redes; se mudou e o aviso
   não chegou, lê tudo na hora (antes, sem o aviso, só na próxima volta dos 5 minutos) */
let ultimaVista = "";
async function conferirLeitura() {
  if (!perfil || !iniciado) return;
  const em = await ultimaLeituraSla().catch(() => null);
  if (!em) return;
  if (em !== ultimaVista && foto && !foto.dia && foto.inds.sla?.atualizado !== em) atualizar(true);
  ultimaVista = em;
}
setInterval(conferirLeitura, 45000);
/* o lançamento de uma versão nova avisa pelo canal ao vivo: procura na hora e, se o GitHub ainda não
   estiver entregando o arquivo novo, tenta de novo algumas vezes nos minutos seguintes */
let avisoVersao = false;
async function versaoNovaAvisada() {
  if (avisoVersao || secundaria) return;
  avisoVersao = true;
  try {
    for (const seg of [3, 30, 60, 120, 240]) {
      await wait(seg * 1000);
      await verificarVersao(false);
      if (atualizacao) return;
    }
  } finally { avisoVersao = false; }
}
/* perfil que não veio na abertura: tenta a cada 10 s até a internet voltar */
let buscandoPerfil = false;
async function buscarPerfil() {
  if (buscandoPerfil) return;
  buscandoPerfil = true;
  try {
    for (let i = 0; i < 360; i++) {
      const q = await eu().catch(() => "offline" as const);
      if (q === null) return; // a sessão acabou: o setup pede o login de novo na próxima abertura
      if (q !== "offline") { perfil = q; await atualizar(true); if (S === "panel") panel(); else if (S === "idle") go("idle"); return; }
      await wait(10000);
    }
  } finally { buscandoPerfil = false; }
}
listen<Midia>("midia", ({ payload }) => {
  if (!payload.titulo) { mid = null; capaAtual = ""; if (S === "idle") go("idle"); return; }
  const nova = payload.titulo !== ultTitulo;
  if (payload.capa) { capaAtual = payload.capa; corDaCapa(capaAtual); }
  else if (nova) { capaAtual = ""; corDaCapa(""); }
  const tocavaAntes = !!mid?.tocando;
  // arrastando a barra, ou logo depois de pular, a posição velha que ainda chega não puxa a barra de volta
  const segura = mid && !nova && (arrasto || (Date.now() - pulouEm < 1500 && Math.abs(payload.pos - posAgora()) > 2));
  const posFica = segura ? posAgora() : payload.pos;
  mid = { ...payload, capa: null, pos: posFica };
  posEm = performance.now();
  if (cfg.player) buscarLetra(mid);
  ultTitulo = payload.titulo;
  isl.classList.toggle("com-musica", cfg.player && payload.tocando);
  sat();
  tickMusica();
  if (!cfg.player) return;
  // música nova tocando: mostra o banner por alguns segundos
  if (nova && payload.tocando && cfg.banner && (S === "idle" || S === "bolha" || S === "reply")) musicCard();
  else if (S === "idle" && tocavaAntes !== payload.tocando) { acordar(); go("idle"); }
  else if (S === "bolha") bolha();
});
/* visualizer: pergunta o nível do som quando vai desenhar (sem fila de eventos, então sem atraso) */
setTimeout(async function lacoNivel() {
  for (;;) {
    const m = mid as Midia | null;
    if (cfg.player && m?.tocando && !document.hidden) {
      const p = await invoke<number>("midia_nivel").catch(() => 0);
      nivelAlvo = Math.min(1, Math.sqrt(Math.max(0, p || 0)) * 1.25 * (Number(cfg.vizSens) || 1));
      await wait(33);
    } else { nivelAlvo = 0; await wait(300); }
  }
}, 0);
listen<string>("bandeja", ({ payload }) => {
  if (secundaria) return; // é para a ilha principal; as das outras telas só recebiam junto
  win.show();
  if (payload === "painel") { rid++; tab = "inicio"; go("panel"); }
  if (payload === "config") invoke(perfil ? "abrir_ajustes" : "abrir_setup");
  if (payload === "atualizar") verificarVersao(true);
  if (payload === "extensao") verificarExtensao(true);
  if (payload === "sair") acao("sair", document.body);
});
listen("abrir-painel", () => { win.show(); rid++; go("panel"); });
listen<{ recarregar?: boolean }>("cfg", ({ payload }) => {
  const atalhoAntes = cfg.atalho, intervaloAntes = cfg.intervalo, monitorAntes = cfg.monitor;
  const barraAntes = `${!!cfg.menuOn}|${cfg.menuTela}|${cfg.menuReserva}`;
  cfg = lerCfg(); applyCfg();
  sincronizarDock();
  // barra de menus ligada/desligada ou trocada de tela: a ilha de cada tela confere se fica unida a ela
  const barraMudou = barraAntes !== `${!!cfg.menuOn}|${cfg.menuTela}|${cfg.menuReserva}`;
  if (cfg.monitor !== monitorAntes || (secundaria && barraMudou)) cobrirTela().then(() => go(S)); else go(S);
  if (cfg.atalho !== atalhoAntes) atalho();
  baloes();
  if (cfg.intervalo !== intervaloAntes) agendar();
  if (payload?.recarregar) atualizar();
});
listen<Omit<Notif, "em">>("notificacao", ({ payload }) => {
  if (!cfg.notifs || !perfil) return;
  const n: Notif = { ...payload, em: Date.now() };
  notifs.unshift(n); notifs = notifs.slice(0, 50);
  if (S === "panel") { if (tab === "notifs") repm(); else { naoLidas++; badgeNotifs(); } return; }
  naoLidas++;
  // escrevendo, com o painel inicial aberto ou no "não perturbe": não atrapalha, só conta
  if (S === "listen" || S === "home" || S === "think" || cfg.naoPerturbe) return;
  notifCard(n);
});
listen("configurado", () => {
  if (secundaria) return; iniciar(); });
iniciar();
