import "@fontsource-variable/inter";
import "./dock.css";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit, emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow as janelaAtual } from "@tauri-apps/api/window";
const EU = janelaAtual().label;
import { lerCfg, gravarCfg, lerIconesDock, gravarIconesDock, lerFixosDock, gravarFixosDock, type DockApp } from "../comum/config";
import { EXPLORADOR, LAUNCHPAD, DOWNLOADS, LIXEIRA } from "./icones";
import MAOMAO from "../ilha/maomao.png";
import MAOMAO_OLHOS from "../ilha/maomao-olhos.png";
import { arquivos, abrirPasta } from "../comum/arquivos";

/* Dock no estilo do Mac, no lugar da barra de tarefas do Windows.
   A janela cobre uma faixa embaixo da tela e é transparente: fora do dock (e do menu aberto) os cliques
   passam direto. Ordem como no Mac: Explorador, Launchpad, JetPeeky, fixos e abertos | Downloads, Lixeira. */

type Janela = { hwnd: number; titulo: string; app: string; id: string; nome: string; ativa: boolean; minimizada: boolean };
type Tipo = "especial" | "fixo" | "aberto";
type Item = { k: string; nome: string; id: string; app: string; tipo: Tipo; img?: string; js: Janela[] };

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** borda da tela onde fica o dock */
const lado = () => (cfg.dockLado === "esquerda" || cfg.dockLado === "direita" ? cfg.dockLado : "baixo");
const deLado = () => lado() !== "baixo";

let cfg = lerCfg();
let fixos: DockApp[] = lerFixosDock() ?? [];
let meusIcones = lerIconesDock();
let janelas: Janela[] = [];
let ordemAbertos: string[] = [];
let telaCheia = false;
/** a pilha de Downloads está aberta */
let pilha = false;
const icones = new Map<string, string>();
/** ícones chegando agora, os que falharam (e quando tentar de novo) e os que são todos brancos */
const icChegando = new Set<string>(), icFalhas = new Map<string, { n: number; em: number }>(), icBrancos = new Set<string>();
const pulando = new Map<string, number>();

const EXPLORER = "c:\\windows\\explorer.exe";
const ESQ: Item[] = [
  { k: "explorer", nome: "Explorador", id: "C:\\Windows\\explorer.exe", app: EXPLORER, tipo: "especial", img: EXPLORADOR, js: [] },
  { k: "launchpad", nome: "Launchpad", id: "", app: "", tipo: "especial", img: LAUNCHPAD, js: [] },
  { k: "jetpeeky", nome: "JetPeeky", id: "", app: "", tipo: "especial", js: [] },
];
const DIR: Item[] = [
  { k: "downloads", nome: "Downloads", id: "shell:Downloads", app: "", tipo: "especial", img: DOWNLOADS, js: [] },
  { k: "lixeira", nome: "Lixeira", id: "shell:RecycleBinFolder", app: "", tipo: "especial", img: LIXEIRA, js: [] },
];
/** o primeiro ícone abre o Arquivos (o explorador no estilo do Finder) quando ele está instalado */
let arquivosExe: string | null = null;
async function acharArquivos() {
  const a = await arquivos(cfg);
  if (a === arquivosExe) return;
  arquivosExe = a;
  Object.assign(ESQ[0], a ? { nome: "Arquivos", id: a, app: a.toLowerCase() } : { nome: "Explorador", id: "C:\\Windows\\explorer.exe", app: EXPLORER });
  desenhar(true);
}
/** chave do ícone trocado pela pessoa */
const chaveIcone = (it: Item) => (it.tipo === "especial" ? "especial:" + it.k : it.app);

/* ---------- itens ---------- */
function itens(): { esq: Item[]; dir: Item[] } {
  const porApp = new Map<string, Janela[]>();
  for (const j of janelas) porApp.set(j.app, [...(porApp.get(j.app) ?? []), j]);
  const esq = ESQ.map((e) => ({ ...e, js: e.app ? porApp.get(e.app) ?? [] : [] }));
  const usados = new Set([ESQ[0].app]);
  const fx = fixos.filter((f) => !usados.has(f.app) && (usados.add(f.app), true)).map((f) => ({ k: "f:" + f.app, nome: f.nome, id: f.id, app: f.app, tipo: "fixo" as Tipo, js: porApp.get(f.app) ?? [] }));
  // abertos que não estão fixos, na ordem em que foram abertos (não pulam de lugar)
  const abertos = [...porApp.keys()].filter((a) => !usados.has(a));
  ordemAbertos = [...ordemAbertos.filter((a) => abertos.includes(a)), ...abertos.filter((a) => !ordemAbertos.includes(a))];
  const ab = ordemAbertos.map((a) => { const js = porApp.get(a)!; return { k: "a:" + a, nome: js[0].nome || js[0].titulo, id: js[0].id, app: a, tipo: "aberto" as Tipo, js }; });
  return { esq: [...esq, ...fx, ...ab], dir: DIR };
}
let lista: Item[] = [];
const acha = (k: string) => lista.find((i) => i.k === k);

/* ---------- ícones ---------- */
async function iconeDe(it: Item): Promise<string | null> {
  if (!it.id || icChegando.has(it.id)) return null;
  icChegando.add(it.id);
  const v = await invoke<string | null>("dock_icone", { id: it.id, tam: 128, hwnd: it.js[0]?.hwnd ?? null }).catch(() => null);
  if (v && await todoBranco(v)) icBrancos.add(it.id);
  icChegando.delete(it.id);
  if (v) { icones.set(it.id, v); icFalhas.delete(it.id); return v; }
  // não veio (ex.: o app está se atualizando): tenta de novo daqui a pouco, cada vez mais espaçado
  const n = (icFalhas.get(it.id)?.n ?? 0) + 1;
  icFalhas.set(it.id, { n, em: Date.now() + [3, 10, 30, 60, 300][Math.min(n, 5) - 1] * 1000 });
  return null;
}
/** desenho todo branco com fundo transparente: no quadro claro do dock ele sumiria */
async function todoBranco(src: string): Promise<boolean> {
  try {
    const im = new Image(); im.src = src; await im.decode();
    const c = document.createElement("canvas"); c.width = c.height = 32;
    const x = c.getContext("2d", { willReadFrequently: true })!; x.drawImage(im, 0, 0, 32, 32);
    const d = x.getImageData(0, 0, 32, 32).data;
    let cheios = 0, brancos = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { cheios++; if (Math.min(d[i], d[i + 1], d[i + 2]) > 225) brancos++; }
    return cheios > 20 && brancos / cheios > 0.97;
  } catch { return false; }
}
/** pede os ícones que ainda não chegaram (roda a cada desenho, então uma falha não fica para sempre) */
function carregarIcones() {
  for (const it of lista) {
    if (it.img || !it.id || icones.has(it.id) || icChegando.has(it.id) || meusIcones[chaveIcone(it)]) continue;
    const f = icFalhas.get(it.id);
    if (f && Date.now() < f.em) continue;
    iconeDe(it).then((src) => {
      const el = src && $("#barra").querySelector(`[data-k="${CSS.escape(it.k)}"] .ic.win`);
      if (el) { el.innerHTML = `<img src="${src}" alt="" draggable="false">`; el.classList.toggle("noite", icBrancos.has(it.id)); }
    });
  }
}
function htmlIcone(it: Item) {
  const proprio = meusIcones[chaveIcone(it)];
  if (proprio) return `<span class="ic proprio"><img src="${proprio}" alt="" draggable="false"></span>`;
  if (it.k === "jetpeeky") return `<span class="ic jp"><img src="${MAOMAO}" alt="" draggable="false"><img class="jp-olhos" src="${MAOMAO_OLHOS}" alt="" draggable="false"></span>`;
  if (it.img) return `<span class="ic"><img src="${it.img}" alt="" draggable="false"></span>`;
  const src = icones.get(it.id);
  return `<span class="ic win${icBrancos.has(it.id) ? " noite" : ""}">${src ? `<img src="${src}" alt="" draggable="false">` : `<b>${esc((it.nome || "?").slice(0, 1).toUpperCase())}</b>`}</span>`;
}

/* ---------- desenho ---------- */
let assinatura = "";
function desenhar(forcar = false) {
  const { esq, dir } = itens();
  lista = [...esq, ...dir];
  const sig = [...esq.map((i) => i.k), "|", ...dir.map((i) => i.k)].join(",") + JSON.stringify(Object.keys(meusIcones)) + cfg.dockTam + lado();
  const b = $("#barra");
  document.documentElement.style.setProperty("--s", (Number(cfg.dockTam) || 50) + "px");
  document.documentElement.dataset.tema = cfg.dockTema === "claro" ? "claro" : "escuro";
  document.documentElement.dataset.lado = lado();
  if (forcar || sig !== assinatura) {
    assinatura = sig;
    const item = (it: Item) => `<button class="it ${it.tipo}" data-k="${esc(it.k)}" ${it.tipo === "fixo" ? 'draggable="true"' : ""} aria-label="${esc(it.nome)}">${htmlIcone(it)}<i class="pt"></i></button>`;
    b.innerHTML = esq.map(item).join("") + `<span class="sep" aria-hidden="true"></span>` + dir.map(item).join("");
    base = null;
  }
  carregarIcones();
  // estado: aberto, em primeiro plano, pulando
  const agora = Date.now();
  for (const it of lista) {
    const el = b.querySelector<HTMLElement>(`[data-k="${CSS.escape(it.k)}"]`);
    if (!el) continue;
    const abertoJa = it.js.length > 0;
    if (abertoJa && pulando.has(it.k)) pulando.delete(it.k);
    el.classList.toggle("aberto", abertoJa);
    el.classList.toggle("frente", it.js.some((j) => j.ativa));
    el.classList.toggle("pula", (pulando.get(it.k) ?? 0) > agora);
  }
  $("#dock").classList.toggle("some", telaCheia && !revelado && !cfg.dockAuto);
  $("#dock").classList.toggle("oculto", escondivel() && !revelado);
  area();
}

/* ---------- zoom (como no Mac: cresce perto do mouse) ---------- */
/** posição de cada ícone ao longo do dock (x embaixo, y nos lados) e a do mouse */
let base: { k: string; cx: number }[] | null = null;
let mouseX: number | null = null;
function aplicarZoom() {
  const S = Number(cfg.dockTam) || 50;
  const max = cfg.dockZoom ? Math.min(2.2, Math.max(1.1, Number(cfg.dockZoomMax) || 1.7)) : 1;
  const els = [...document.querySelectorAll<HTMLElement>("#barra .it")];
  if (!base) base = els.map((e) => { const r = e.getBoundingClientRect(); return { k: e.dataset.k!, cx: deLado() ? r.top + r.height / 2 : r.left + r.width / 2 }; });
  const R = S * 3;
  for (const e of els) {
    const b = base.find((x) => x.k === e.dataset.k);
    const d = mouseX == null || !b ? Infinity : Math.abs(mouseX - b.cx);
    const f = d < R ? (1 + Math.cos((Math.PI * d) / R)) / 2 : 0;
    e.style.setProperty("--z", (1 + (max - 1) * f).toFixed(3));
  }
  area();
}
const barra = () => $("#barra");
/** o mouse está no dock ou na área do zoom em volta dele */
function noDock(x: number, y: number, folga = 20) {
  const r = barra().getBoundingClientRect(), Z = (Number(cfg.dockTam) || 50) * 1.4;
  if (lado() === "esquerda") return x <= r.right + Z && y >= r.top - folga && y <= r.bottom + folga;
  if (lado() === "direita") return x >= r.left - Z && y >= r.top - folga && y <= r.bottom + folga;
  return y >= r.top - Z && x >= r.left - folga && x <= r.right + folga;
}
document.addEventListener("mousemove", (e) => {
  // em cima das miniaturas das janelas: os ícones voltam ao tamanho normal
  const naPrevia = !!(e.target as HTMLElement).closest("#previa");
  const dentro = !naPrevia && noDock(e.clientX, e.clientY);
  if ((!dentro && mouseX == null) || !$("#menu").hidden) return;
  mouseX = dentro ? (deLado() ? e.clientY : e.clientX) : null;
  aplicarZoom();
  const it = (e.target as HTMLElement).closest<HTMLElement>(".it");
  mostrarNome(it && dentro && $("#menu").hidden ? it : null);
  if (dentro) pensarPrevia(it ? acha(it.dataset.k!) ?? null : null);
});
document.addEventListener("mouseleave", () => { mouseX = null; base = null; aplicarZoom(); mostrarNome(null); });

function mostrarNome(el: HTMLElement | null) {
  const n = $("#nome");
  // com as miniaturas das janelas abertas, o nome já está no alto delas
  if (!el || pilha || prev?.k === el.dataset.k) { n.hidden = true; return; }
  const it = acha(el.dataset.k!);
  if (!it) { n.hidden = true; return; }
  n.textContent = it.nome;
  n.hidden = false;
  // ao lado do ícone já ampliado (o tamanho final, não o do meio da animação)
  const r = el.querySelector(".ic")!.getBoundingClientRect();
  const z = Number(el.style.getPropertyValue("--z")) || 1, S = Number(cfg.dockTam) || 50;
  if (lado() === "esquerda") { n.style.left = r.left + S * z + 12 + "px"; n.style.top = r.top + r.height / 2 + "px"; }
  else if (lado() === "direita") { n.style.left = r.right - S * z - 12 + "px"; n.style.top = r.top + r.height / 2 + "px"; }
  else { n.style.left = r.left + r.width / 2 + "px"; n.style.top = r.bottom - S * z - 12 + "px"; }
}

/* ---------- área clicável (o resto da janela deixa o clique passar) ---------- */
let areaAnt = "";
function area() {
  let rs: DOMRect[] = [];
  const escondido = escondivel() && !revelado;
  if (!escondido) {
    // pelo lugar final do dock, sem contar a animação de subir/descer: antes a área era medida no começo da
    // subida (ainda escondido) e ficava lá; o dock aparecia, mas o mouse passava direto por ele
    const [x, y, w, h] = lugarDock();
    const S = Number(cfg.dockTam) || 50, extra = cfg.dockZoom === false ? 6 : S * ((Number(cfg.dockZoomMax) || 1.7) - 1) + 10;
    const l = lado();
    rs.push(new DOMRect(l === "direita" ? x - extra : x, l === "baixo" ? y - extra : y, w + (l === "baixo" ? 0 : extra), h + (l === "baixo" ? extra : 0)));
  }
  if (!$("#menu").hidden) rs.push($("#menu").getBoundingClientRect());
  if (pilha) rs.push($("#pilha").getBoundingClientRect());
  if (prev) rs.push($("#previa").getBoundingClientRect());
  rs = rs.filter((r) => r.width > 0 && r.height > 0);
  const x1 = Math.min(...rs.map((r) => r.left)), y1 = Math.min(...rs.map((r) => r.top)), x2 = Math.max(...rs.map((r) => r.right)), y2 = Math.max(...rs.map((r) => r.bottom));
  const a = rs.length ? { x: x1 - 4, y: y1 - 8, w: x2 - x1 + 8, h: y2 - y1 + 12 } : { x: 0, y: 0, w: 0, h: 0 };
  const k = JSON.stringify(a);
  if (k === areaAnt) return;
  areaAnt = k;
  invoke("ilha_area", a).catch(() => {});
}

$("#dock").addEventListener("transitionend", () => { areaAnt = ""; area(); });
/* ---------- ocultar automaticamente (como no Mac) ----------
   Escondido, o dock fica fora da tela e não pega cliques. Ele sobe quando o mouse encosta na borda de baixo
   e desce meio segundo depois que o mouse sai dele (com um menu aberto, fica). */
let revelado = false, saiuEm = 0;
/** a janela da frente encosta no dock (com "esconder quando uma janela encostar" ligado) */
let cobre = false;
/** o dock pode ficar escondido agora: ocultar sempre, app em tela cheia ou uma janela encostando nele */
const escondivel = () => (!!cfg.dockAuto || telaCheia || (cfg.dockIntel !== false && cobre)) && !pilha;
/** lugar do dock quando à mostra (sem contar a animação de esconder), em px dentro da janela do dock */
function lugarDock(): [number, number, number, number] {
  const d = $("#dock"), b = barra();
  return [d.offsetLeft + b.offsetLeft, d.offsetTop + b.offsetTop, b.offsetWidth, b.offsetHeight];
}
async function lacoCobre() {
  for (;;) {
    if (cfg.dockIntel !== false && !cfg.dockAuto && !telaCheia) {
      const c = await invoke<boolean>("dock_cobre", { r: lugarDock() }).catch(() => false);
      if (c !== cobre) { cobre = c; if (!c) revelado = false; desenhar(); }
    } else if (cobre) { cobre = false; desenhar(); }
    await wait(250);
  }
}
/** o JetPeeky avisa quando o mouse encosta na borda da tela deste dock (chega mesmo com o app ocupado) */
listen<{ para?: string }>("dock-borda", ({ payload }) => {
  if (payload?.para && payload.para !== EU) return;
  if (!escondivel() || revelado) return;
  revelado = true; saiuEm = 0; desenhar(); invoke("dock_frente").catch(() => {});
});
async function lacoBorda() {
  for (;;) {
    // escondido (ocultar automático ou app em tela cheia): a borda de baixo traz o dock de volta
    if (!escondivel() && !pilha) { if (revelado) { revelado = false; desenhar(); } await wait(120); continue; }
    const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
    if (p) {
      const [x, y] = p;
      const naTela = x >= -1 && x <= innerWidth + 1 && y >= -1 && y <= innerHeight + 1;
      if (!revelado) {
        const borda = lado() === "esquerda" ? x <= 3 : lado() === "direita" ? x >= innerWidth - 3 : y >= innerHeight - 3;
        // subiu: vem para cima de tudo (uma janela "sempre por cima" podia ficar na frente dele)
        if (naTela && borda) { revelado = true; saiuEm = 0; desenhar(); invoke("dock_frente").catch(() => {}); }
      } else {
        const perto = naTela && noDock(x, y, 30);
        if (perto || !$("#menu").hidden || pilha || prev) saiuEm = 0;
        else if (!saiuEm) saiuEm = Date.now();
        else if (Date.now() - saiuEm > 500) { revelado = false; saiuEm = 0; mouseX = null; aplicarZoom(); mostrarNome(null); desenhar(); }
      }
    }
    await wait(revelado ? 90 : 60);
  }
}

/* ---------- janelas abertas (confere sempre) ---------- */
async function laco() {
  for (;;) {
    const [js, tc] = await Promise.all([invoke<Janela[]>("dock_janelas").catch(() => janelas), invoke<boolean>("dock_tela_cheia").catch(() => false)]);
    janelas = js;
    telaCheia = tc;
    desenhar();
    conferirPrevia();
    await wait(prev ? 350 : 700);
  }
}

/* ---------- cliques ---------- */
function abrirApp(it: Item) {
  if (!it.id) return;
  pulando.set(it.k, Date.now() + 8000);
  desenhar();
  invoke("dock_abrir", { id: it.id }).catch(() => {});
  setTimeout(() => { pulando.delete(it.k); desenhar(); }, 8100);
}
async function clicar(it: Item) {
  fecharMenu();
  fecharPrevia(it.k);
  if (it.k === "launchpad") return invoke("dock_launchpad", { abrir: true }).catch(() => {});
  if (it.k === "jetpeeky") return emitTo("ilha", "abrir-painel", null).catch(() => {});
  if (it.k === "downloads") return pilha ? fecharPilha() : abrirPilha(it);
  if (it.k === "lixeira") return abrirPasta(cfg, it.id);
  if (!it.js.length) return abrirApp(it);
  // já aberto: traz para a frente; se já está na frente, minimiza (ou passa para a próxima janela dele)
  const ativa = it.js.findIndex((j) => j.ativa);
  if (ativa < 0) {
    const j = it.js.find((x) => !x.minimizada) ?? it.js[0];
    if (j.minimizada) return restaurarComAnim(it, j);
    return invoke("dock_focar", { hwnd: j.hwnd });
  }
  if (it.js.length > 1) return invoke("dock_focar", { hwnd: it.js[(ativa + 1) % it.js.length].hwnd });
  return minimizarComAnim(it, it.js[0]);
}

/* ---------- animação das janelas (gênio, como no Mac) ----------
   Minimizar (pelo dock, pelo botão da janela ou pelo teclado): a janela escorre para dentro do ícone.
   Restaurar pelo dock: sai do ícone de volta para o lugar. As fotos das janelas ficam guardadas no JetPeeky. */
type Foto = { img: string; r: [number, number, number, number] };
/** onde está o ícone (px lógicos dentro da janela do dock) */
function retIcone(it: Item): [number, number, number, number] | null {
  const el = document.querySelector<HTMLElement>(`#barra [data-k="${CSS.escape(it.k)}"] .ic`);
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return [r.left, r.top, r.width, r.height];
}
function tocar(f: Foto, ic: [number, number, number, number], tipo: "min" | "max", id = 0) {
  return invoke("dock_anim", { img: f.img, janela: f.r, icone: ic, tipo, lado: lado(), id }).catch(() => {});
}
let animSeq = 0;
/** espera a animação pôr o primeiro quadro na tela (no máximo meio segundo) */
function esperarPronto(id: number) {
  return new Promise<void>((ok) => {
    let feito = false, solta: (() => void) | null = null;
    const fim = () => { if (feito) return; feito = true; solta?.(); ok(); };
    listen<number>("genie-pronto", (e) => { if (e.payload === id) fim(); }).then((u) => { solta = u; if (feito) u(); });
    setTimeout(fim, 500);
  });
}
async function minimizarComAnim(it: Item, j: Janela) {
  const f = await invoke<Foto | null>("dock_foto_janela", { hwnd: j.hwnd }).catch(() => null);
  const ic = retIcone(it);
  if (!f || !ic) return invoke("dock_minimizar", { hwnd: j.hwnd });
  const id = ++animSeq;
  const pronto = esperarPronto(id);
  await tocar(f, ic, "min", id);
  // a janela de verdade só some quando a animação já está na tela (sem piscar)
  await pronto;
  invoke("dock_sem_anim", { hwnd: j.hwnd, minimizar: true }).catch(() => {});
}
async function restaurarComAnim(it: Item, j: Janela) {
  const f = await invoke<Foto | null>("dock_foto_guardada", { hwnd: j.hwnd }).catch(() => null);
  const ic = retIcone(it);
  if (!f || !ic) return invoke("dock_focar", { hwnd: j.hwnd });
  const id = ++animSeq;
  const pronto = esperarPronto(id);
  await tocar(f, ic, "max", id);
  await pronto;
  await wait(400);
  invoke("dock_sem_anim", { hwnd: j.hwnd, minimizar: false }).catch(() => {});
}
// uma janela minimizou fora do dock (botão dela, teclado): escorre para o ícone do app dela
listen<{ hwnd: number; img: string; r: [number, number, number, number]; para?: string }>("janela-min", async ({ payload: p }) => {
  // o aviso é só para o dock da tela onde a janela estava (os outros docks também o recebem)
  if (p.para && p.para !== EU) return;
  let it = lista.find((i) => i.js.some((j) => j.hwnd === p.hwnd));
  if (!it) { janelas = await invoke<Janela[]>("dock_janelas").catch(() => janelas); desenhar(); it = lista.find((i) => i.js.some((j) => j.hwnd === p.hwnd)); }
  const ic = it && retIcone(it);
  if (ic) tocar({ img: p.img, r: p.r }, ic, "min");
});
$("#barra").addEventListener("click", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".it");
  const it = el && acha(el.dataset.k!);
  if (it) clicar(it);
});
// botão do meio: abre outra janela do app
$("#barra").addEventListener("auxclick", (e) => {
  if (e.button !== 1) return;
  const el = (e.target as HTMLElement).closest<HTMLElement>(".it");
  const it = el && acha(el.dataset.k!);
  if (it && it.id && it.tipo !== "especial") abrirApp(it);
});

/* ---------- menu do botão direito ---------- */
type Op = { t: string; f: () => void; perigo?: boolean } | "-";
let paraIcone: Item | null = null;
/** abre o menu ao lado do dock, na altura (ou na largura) do ponto clicado */
function abrirMenu(ops: Op[], x: number, y: number) {
  fecharPrevia();
  const m = $("#menu");
  m.innerHTML = ops.map((o, i) => (o === "-" ? `<hr>` : `<button data-i="${i}" class="${o.perigo ? "perigo" : ""}">${esc(o.t)}</button>`)).join("");
  m.hidden = false;
  m.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]"); if (!b) return; const o = ops[+b.dataset.i!]; fecharMenu(); if (o !== "-") o.f(); };
  const r = m.getBoundingClientRect(), b = barra().getBoundingClientRect();
  const vert = (v: number) => Math.max(8, Math.min(innerHeight - r.height - 8, v - r.height / 2)) + "px";
  if (lado() === "esquerda") { m.style.left = b.right + 12 + "px"; m.style.top = vert(y); }
  else if (lado() === "direita") { m.style.left = Math.max(8, b.left - r.width - 12) + "px"; m.style.top = vert(y); }
  else { m.style.left = Math.max(8, Math.min(innerWidth - r.width - 8, x - r.width / 2)) + "px"; m.style.top = Math.max(8, b.top - r.height - 12) + "px"; }
  mostrarNome(null);
  // com o menu aberto os ícones voltam ao tamanho normal, como no Mac
  mouseX = null; aplicarZoom();
  area();
}
function fecharMenu() { const m = $("#menu"); if (m.hidden) return; m.hidden = true; area(); }
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharMenu(); });
document.addEventListener("mousedown", (e) => { if (!(e.target as HTMLElement).closest("#menu")) fecharMenu(); });

function fixar(it: Item, sim: boolean) {
  if (sim) { if (!fixos.some((f) => f.app === it.app)) fixos.push({ nome: it.nome, id: it.id, app: it.app }); }
  else fixos = fixos.filter((f) => f.app !== it.app);
  gravarFixosDock(fixos);
  emit("dock-fixos").catch(() => {});
  desenhar(true);
}
function menuDoDock(): Op[] {
  return [
    { t: "Menu Iniciar", f: () => invoke("dock_atalho", { qual: "" }) },
    { t: "Wi-Fi, som e bateria", f: () => invoke("dock_atalho", { qual: "a" }) },
    { t: "Notificações", f: () => invoke("dock_atalho", { qual: "n" }) },
    { t: "Mostrar a área de trabalho", f: () => invoke("dock_atalho", { qual: "d" }) },
    "-",
    { t: "Ajustes do dock…", f: () => invoke("abrir_ajustes", { secao: "dock" }) },
    { t: "Desligar o dock (volta a barra do Windows)", f: () => { cfg = lerCfg(); cfg.dockOn = false; gravarCfg(cfg); emit("cfg", { recarregar: false }).catch(() => {}); } },
  ];
}
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const el = (e.target as HTMLElement).closest<HTMLElement>(".it");
  const it = el && acha(el.dataset.k!);
  if (!it) {
    if ((e.target as HTMLElement).closest("#barra")) abrirMenu(menuDoDock(), e.clientX, e.clientY);
    return;
  }
  paraIcone = it;
  const ops: Op[] = [];
  if (it.js.length) {
    for (const j of it.js.slice(0, 8)) ops.push({ t: (j.ativa ? "✓ " : "") + (j.titulo.length > 46 ? j.titulo.slice(0, 45) + "…" : j.titulo), f: () => (j.minimizada ? restaurarComAnim(it, j) : invoke("dock_focar", { hwnd: j.hwnd })) });
    ops.push("-");
  }
  if (it.k === "lixeira") ops.push({ t: "Abrir a Lixeira", f: () => clicar(it) });
  else if (it.k === "downloads") { ops.push({ t: "Mostrar os mais novos", f: () => abrirPilha(it) }); ops.push({ t: `Abrir no ${arquivosExe ? "Arquivos" : "Explorador"}`, f: () => abrirDownloads() }); }
  else if (it.k === "launchpad") ops.push({ t: "Abrir o Launchpad", f: () => clicar(it) });
  else if (it.k === "jetpeeky") { ops.push({ t: "Abrir o painel", f: () => clicar(it) }); ops.push({ t: "Ajustes do JetPeeky…", f: () => invoke("abrir_ajustes", { secao: null }) }); }
  else if (it.id) ops.push({ t: it.js.length ? "Nova janela" : "Abrir", f: () => abrirApp(it) });
  if (it.tipo === "fixo") ops.push({ t: "Remover do Dock", f: () => fixar(it, false) });
  if (it.tipo === "aberto") ops.push({ t: "Manter no Dock", f: () => fixar(it, true) });
  ops.push("-");
  ops.push({ t: "Trocar ícone…", f: () => { paraIcone = it; $<HTMLInputElement>("#arquivo").click(); } });
  if (meusIcones[chaveIcone(it)]) ops.push({ t: "Usar o ícone original", f: () => { delete meusIcones[chaveIcone(it)]; gravarIconesDock(meusIcones); emit("dock-icones").catch(() => {}); desenhar(true); } });
  if (it.js.length) { ops.push("-"); ops.push({ t: it.js.length > 1 ? `Fechar as ${it.js.length} janelas` : "Fechar", perigo: true, f: () => it.js.forEach((j) => invoke("dock_fechar", { hwnd: j.hwnd })) }); }
  const r = el!.getBoundingClientRect();
  abrirMenu(ops, r.left + r.width / 2, r.top + r.height / 2);
});

/* ---------- trocar ícone: a imagem vira um quadrado de 256 px guardado no PC ---------- */
$<HTMLInputElement>("#arquivo").addEventListener("change", async (e) => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0];
  inp.value = "";
  if (!f || !paraIcone) return;
  const it = paraIcone;
  const src = await new Promise<string>((ok, erro) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = erro; r.readAsDataURL(f); }).catch(() => "");
  if (!src) return;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = c.height = 256;
    const g = c.getContext("2d")!;
    const k = Math.min(256 / img.width, 256 / img.height);
    const w = img.width * k, h = img.height * k;
    g.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
    meusIcones[chaveIcone(it)] = c.toDataURL("image/png");
    if (!gravarIconesDock(meusIcones)) { delete meusIcones[chaveIcone(it)]; return; }
    emit("dock-icones").catch(() => {});
    desenhar(true);
  };
  img.src = src;
});

/* ---------- arrastar para reordenar os fixos ---------- */
let arrastando: string | null = null;
$("#barra").addEventListener("dragstart", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".it.fixo");
  if (!el) return e.preventDefault();
  arrastando = el.dataset.k!;
  el.classList.add("arrastando");
  fecharPrevia(arrastando);
  e.dataTransfer?.setData("text/plain", arrastando);
});
$("#barra").addEventListener("dragover", (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".it.fixo");
  if (!arrastando || !el || el.dataset.k === arrastando) return;
  e.preventDefault();
  const de = fixos.findIndex((f) => "f:" + f.app === arrastando), para = fixos.findIndex((f) => "f:" + f.app === el.dataset.k);
  if (de < 0 || para < 0) return;
  const [m] = fixos.splice(de, 1);
  fixos.splice(para, 0, m);
  desenhar(true);
});
$("#barra").addEventListener("dragend", () => { if (!arrastando) return; arrastando = null; gravarFixosDock(fixos); emit("dock-fixos").catch(() => {}); desenhar(true); });

/* ---------- arrastar a linha do meio (para dentro ou para a borda da tela) muda o tamanho do dock ---------- */
let redim: { x: number; y: number; tam: number } | null = null;
$("#barra").addEventListener("mousedown", (e) => {
  if (!(e.target as HTMLElement).closest(".sep") || e.button !== 0) return;
  e.preventDefault();
  fecharPrevia();
  redim = { x: e.clientX, y: e.clientY, tam: Number(cfg.dockTam) || 50 };
  mouseX = null; aplicarZoom(); mostrarNome(null);
  document.body.classList.add("redim");
});
document.addEventListener("mousemove", (e) => {
  if (!redim) return;
  // puxar para dentro da tela aumenta; para a borda, diminui
  const d = lado() === "esquerda" ? e.clientX - redim.x : lado() === "direita" ? redim.x - e.clientX : redim.y - e.clientY;
  const novo = Math.round(Math.max(36, Math.min(80, redim.tam + d * 0.7)));
  if (novo === cfg.dockTam) return;
  cfg.dockTam = novo;
  base = null;
  desenhar(true);
});
document.addEventListener("mouseup", () => {
  if (!redim) return;
  redim = null;
  document.body.classList.remove("redim");
  const c = lerCfg(); c.dockTam = cfg.dockTam; gravarCfg(c);
  emit("cfg", { recarregar: false }).catch(() => {});
});

/* ---------- configurações vindas dos Ajustes ---------- */
/* ---------- pilha de Downloads (como no Mac) ----------
   Clicar em Downloads abre uma grade com os arquivos que chegaram por último, em cima do ícone (ou ao lado,
   com o dock num lado da tela). Clicar num arquivo abre ele; botão direito mostra ele na pasta. Fecha ao
   clicar de novo em Downloads, ao abrir algo ou quando o mouse fica longe dela por um instante. */
type Arq = { nome: string; caminho: string; pasta: boolean; em: number };
let pilhaArqs: Arq[] = [], pastaDownloads = "";
const miniaturas = new Map<string, string | null>();
async function abrirDownloads() {
  fecharPilha();
  if (pastaDownloads) abrirPasta(cfg, pastaDownloads);
  else { const p = await invoke<string | null>("dock_pasta", { qual: "downloads" }).catch(() => null); if (p) abrirPasta(cfg, p); }
}
async function abrirPilha(it: Item) {
  fecharMenu();
  fecharPrevia();
  pastaDownloads ||= (await invoke<string | null>("dock_pasta", { qual: "downloads" }).catch(() => null)) ?? "";
  if (!pastaDownloads) return;
  pilhaArqs = await invoke<Arq[]>("dock_recentes", { pasta: pastaDownloads, n: 30 }).catch(() => []);
  pilha = true;
  revelado = true;
  const el = $("#pilha");
  el.innerHTML = `<div class="pi-tit">Downloads</div>`
    + (pilhaArqs.length ? `<div class="pi-grade">${pilhaArqs.map((a, i) => `<button class="pi-it" data-i="${i}" title="${esc(a.nome)}"><span class="pi-img">${miniaturas.get(a.caminho) ? `<img src="${miniaturas.get(a.caminho)}" alt="">` : ""}</span><span class="pi-nome">${esc(a.nome)}</span></button>`).join("")}</div>` : `<div class="pi-vazio">A pasta Downloads está vazia</div>`)
    + `<button class="pi-pasta">Abrir no ${arquivosExe ? "Arquivos" : "Explorador"} ›</button>`;
  el.hidden = false;
  mostrarNome(null);
  posicionarPilha(it);
  desenhar();
  // miniaturas (fotos, PDFs, vídeos) ou o ícone de cada arquivo, aos poucos
  for (const [i, a] of pilhaArqs.entries()) {
    if (!pilha) break;
    if (!miniaturas.has(a.caminho)) miniaturas.set(a.caminho, await invoke<string | null>("dock_miniatura", { caminho: a.caminho, tam: 96 }).catch(() => null));
    const m = miniaturas.get(a.caminho), alvo = el.querySelector(`[data-i="${i}"] .pi-img`);
    if (m && alvo && !alvo.firstChild) alvo.innerHTML = `<img src="${m}" alt="">`;
  }
}
function posicionarPilha(it: Item) {
  const el = $("#pilha"), ic = document.querySelector<HTMLElement>(`#barra [data-k="${CSS.escape(it.k)}"] .ic`);
  if (!ic) return;
  const r = ic.getBoundingClientRect(), b = barra().getBoundingClientRect(), p = el.getBoundingClientRect();
  const meio = (v: number, tam: number, max: number) => Math.max(8, Math.min(max - tam - 8, v - tam / 2));
  if (lado() === "esquerda") { el.style.left = b.right + 14 + "px"; el.style.top = meio(r.top + r.height / 2, p.height, innerHeight) + "px"; }
  else if (lado() === "direita") { el.style.left = b.left - p.width - 14 + "px"; el.style.top = meio(r.top + r.height / 2, p.height, innerHeight) + "px"; }
  else { el.style.left = meio(r.left + r.width / 2, p.width, innerWidth) + "px"; el.style.top = Math.max(8, b.top - p.height - 14) + "px"; }
}
function fecharPilha() {
  if (!pilha) return;
  pilha = false;
  $("#pilha").hidden = true;
  desenhar();
}
$("#pilha").addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (t.closest(".pi-pasta")) return abrirDownloads();
  const b = t.closest<HTMLElement>("[data-i]");
  if (!b) return;
  const a = pilhaArqs[+b.dataset.i!];
  fecharPilha();
  if (a.pasta) abrirPasta(cfg, a.caminho);
  else invoke("dock_abrir", { id: a.caminho }).catch(() => {});
});
$("#pilha").addEventListener("contextmenu", (e) => {
  e.preventDefault();
  e.stopPropagation();
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
  if (!b) return;
  const a = pilhaArqs[+b.dataset.i!];
  fecharPilha();
  abrirPasta(cfg, a.caminho);
});
// longe da pilha e do dock por um instante: fecha
let longeDesde = 0;
setInterval(async () => {
  if (!pilha) return;
  const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
  if (!p) return;
  const r = $("#pilha").getBoundingClientRect(), [x, y] = p;
  const perto = (x >= r.left - 40 && x <= r.right + 40 && y >= r.top - 40 && y <= r.bottom + 40) || noDock(x, y, 20);
  const agora = Date.now();
  if (perto) longeDesde = 0;
  else if (!longeDesde) longeDesde = agora;
  else if (agora - longeDesde > 900) { longeDesde = 0; fecharPilha(); }
}, 120);

/* ---------- janelas do app ao passar o mouse ----------
   Parando o mouse num app aberto, as janelas dele aparecem em miniatura em cima do ícone (ou ao lado, com o dock
   num lado da tela). Clicar vai para a janela (a minimizada sai do ícone, com a animação); o × fecha ela. Passar
   para outro ícone troca as miniaturas; saindo de perto, some. As fotos se atualizam enquanto está aberto. */
let prev: { k: string; hs: number[] } | null = null;
/** ícone em que o mouse está parando, e o que foi clicado (não reabre até o mouse sair dele) */
let prevAlvo: string | null = null, prevT = 0, prevCalado: string | null = null, prevGen = 0;
const prevFotos = new Map<number, string>();
const janelasDe = (it: Item) => [...it.js].sort((a, b) => a.hwnd - b.hwnd);
function pensarPrevia(it: Item | null) {
  if (cfg.dockPrevia === false || pilha || arrastando || redim) return;
  const k = it?.k ?? null;
  if (k !== prevCalado) prevCalado = null;
  if (k === prevAlvo) return;
  prevAlvo = k;
  clearTimeout(prevT);
  // no vão entre dois ícones, espera um pouco antes de fechar; num app sem janela aberta, fecha
  if (!it || !it.js.length || prevCalado === k) { if (prev) prevT = window.setTimeout(() => fecharPrevia(), it ? 120 : 300); return; }
  if (prev?.k === k) return;
  prevT = window.setTimeout(() => { const x = prevAlvo && acha(prevAlvo); if (x && x.js.length) abrirPrevia(x); }, prev ? 130 : 380);
}
function abrirPrevia(it: Item) {
  if (!$("#menu").hidden || pilha || (escondivel() && !revelado)) return;
  prev = { k: it.k, hs: [] };
  prevGen++;
  desenharPrevia(it);
  mostrarNome(null);
  fotografarPrevia(prevGen);
}
function desenharPrevia(it: Item) {
  if (!prev) return;
  const js = janelasDe(it), el = $("#previa");
  prev.hs = js.map((j) => j.hwnd);
  const deitado = lado() === "baixo";
  // muitas janelas: miniaturas menores, para caberem
  const larg = deitado ? Math.round(Math.max(112, Math.min(204, (innerWidth - 60) / js.length - 10))) : 190;
  el.className = "previa" + (deitado ? "" : " em-pe");
  el.style.setProperty("--pw", larg + "px");
  el.innerHTML = `<div class="pv-tit"><b>${esc(it.nome)}</b>${js.length > 1 ? `<span>${js.length} janelas</span>` : ""}</div><div class="pv-js">${js.map((j) => {
    const f = prevFotos.get(j.hwnd);
    return `<div class="pv ${j.ativa ? "ativa" : ""} ${j.minimizada ? "min" : ""}" data-h="${j.hwnd}" title="${esc(j.titulo)}"><span class="pv-img">${f ? `<img src="${f}" alt="">` : htmlIcone(it)}</span><span class="pv-nome">${esc(j.titulo)}</span><button class="pv-x" aria-label="Fechar a janela">×</button></div>`;
  }).join("")}</div>`;
  el.hidden = false;
  posicionarPrevia(it);
  area();
}
function posicionarPrevia(it: Item) {
  const el = $("#previa"), ic = document.querySelector<HTMLElement>(`#barra [data-k="${CSS.escape(it.k)}"]`);
  if (!ic) return;
  const r = ic.getBoundingClientRect(), b = barra().getBoundingClientRect(), p = el.getBoundingClientRect(), S = Number(cfg.dockTam) || 50;
  // acima do ícone já ampliado
  const folga = (cfg.dockZoom ? S * ((Number(cfg.dockZoomMax) || 1.7) - 1) : 0) + 8;
  const meio = (v: number, tam: number, max: number) => Math.max(8, Math.min(max - tam - 8, v - tam / 2)) + "px";
  if (lado() === "esquerda") { el.style.left = b.right + folga + "px"; el.style.top = meio(r.top + r.height / 2, p.height, innerHeight); }
  else if (lado() === "direita") { el.style.left = Math.max(4, b.left - p.width - folga) + "px"; el.style.top = meio(r.top + r.height / 2, p.height, innerHeight); }
  else { el.style.left = meio(r.left + r.width / 2, p.width, innerWidth); el.style.top = Math.max(4, b.top - p.height - folga) + "px"; }
}
/** tira as fotos das janelas e repete enquanto a prévia estiver aberta */
async function fotografarPrevia(g: number) {
  while (prev && g === prevGen) {
    for (const h of [...prev.hs]) {
      const f = await invoke<Foto | null>("dock_previa", { hwnd: h }).catch(() => null);
      if (!prev || g !== prevGen) return;
      if (!f || prevFotos.get(h) === f.img) continue;
      prevFotos.set(h, f.img);
      const c = $("#previa").querySelector(`[data-h="${h}"] .pv-img`);
      const im = c?.querySelector<HTMLImageElement>(":scope > img");
      if (im) im.src = f.img; else if (c) c.innerHTML = `<img src="${f.img}" alt="">`;
    }
    await wait(1200);
  }
}
/** `calar`: o ícone clicado, para a prévia não abrir de novo com o mouse parado nele */
function fecharPrevia(calar?: string) {
  clearTimeout(prevT);
  prevAlvo = calar ?? null;
  prevCalado = calar ?? null;
  if (!prev) return;
  prev = null; prevGen++;
  $("#previa").hidden = true;
  // fotos só das janelas que ainda existem
  const vivas = new Set(janelas.map((j) => j.hwnd));
  for (const h of prevFotos.keys()) if (!vivas.has(h)) prevFotos.delete(h);
  area();
}
/** janela abriu, fechou ou mudou de nome com a prévia aberta */
function conferirPrevia() {
  if (!prev) return;
  const it = acha(prev.k);
  if (!it || !it.js.length) return fecharPrevia();
  const js = janelasDe(it);
  if (js.map((j) => j.hwnd).join() !== prev.hs.join()) return desenharPrevia(it);
  for (const j of js) {
    const c = $("#previa").querySelector<HTMLElement>(`[data-h="${j.hwnd}"]`);
    if (!c) continue;
    c.classList.toggle("ativa", j.ativa); c.classList.toggle("min", j.minimizada);
    const n = c.querySelector(".pv-nome")!;
    if (n.textContent !== j.titulo) { n.textContent = j.titulo; c.title = j.titulo; }
  }
}
function fecharJanela(h: number) {
  invoke("dock_fechar", { hwnd: h }).catch(() => {});
  // some da prévia na hora; se o app perguntar algo e não fechar, ela volta sozinha
  $("#previa").querySelector(`[data-h="${h}"]`)?.classList.add("saindo");
  setTimeout(() => $("#previa").querySelector(`[data-h="${h}"]`)?.classList.remove("saindo"), 2500);
}
$("#previa").addEventListener("click", (e) => {
  const c = (e.target as HTMLElement).closest<HTMLElement>("[data-h]");
  const it = prev && acha(prev.k);
  if (!c || !it) return;
  const h = +c.dataset.h!, j = it.js.find((x) => x.hwnd === h);
  if (!j) return;
  if ((e.target as HTMLElement).closest(".pv-x")) return fecharJanela(h);
  fecharPrevia(it.k);
  if (j.minimizada) restaurarComAnim(it, j);
  else invoke("dock_focar", { hwnd: h }).catch(() => {});
});
$("#previa").addEventListener("auxclick", (e) => {
  const c = (e.target as HTMLElement).closest<HTMLElement>("[data-h]");
  if (c && e.button === 1) fecharJanela(+c.dataset.h!);
});
// longe do dock e das miniaturas por um instante: fecha (o mouse fora da área do dock não manda evento)
let prevLonge = 0;
setInterval(async () => {
  if (!prev) { prevLonge = 0; return; }
  const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
  if (!p || !prev) return;
  const [x, y] = p, r = $("#previa").getBoundingClientRect(), b = barra().getBoundingClientRect();
  const nela = x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12;
  // o caminho entre o ícone e as miniaturas também conta como perto
  const ic = document.querySelector(`#barra [data-k="${CSS.escape(prev.k)}"]`)?.getBoundingClientRect();
  const caminho = !!ic && (deLado() ? y >= ic.top - 30 && y <= ic.bottom + 30 && x >= Math.min(r.left, b.left) && x <= Math.max(r.right, b.right) : x >= ic.left - 30 && x <= ic.right + 30 && y >= r.top && y <= b.bottom + 12);
  const noIcones = x >= b.left && x <= b.right && y >= b.top && y <= b.bottom + 12;
  if (nela || (caminho && prevAlvo == null)) { clearTimeout(prevT); prevAlvo = prev.k; }
  if (nela || caminho || noIcones) prevLonge = 0;
  else if (!prevLonge) prevLonge = Date.now();
  else if (Date.now() - prevLonge > 260) fecharPrevia();
}, 90);

listen("cfg", () => { cfg = lerCfg(); if (cfg.dockPrevia === false) fecharPrevia(); base = null; acharArquivos(); desenhar(true); });
listen("dock-icones", () => { meusIcones = lerIconesDock(); desenhar(true); });
listen("dock-fixos", () => { fixos = lerFixosDock() ?? fixos; desenhar(true); });

/* ---------- início ---------- */
(async () => {
  // primeira vez: os fixos do dock são os apps fixados hoje na barra de tarefas do Windows
  if (lerFixosDock() == null) {
    fixos = await invoke<DockApp[]>("dock_fixados").catch(() => []);
    gravarFixosDock(fixos);
  }
  desenhar(true);
  acharArquivos();
  laco();
  lacoBorda();
  lacoCobre();
})();
