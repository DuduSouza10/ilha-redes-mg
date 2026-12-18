import "@fontsource-variable/inter";
import "./dock.css";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit, emitTo } from "@tauri-apps/api/event";
import { lerCfg, gravarCfg, lerIconesDock, gravarIconesDock, lerFixosDock, gravarFixosDock, type DockApp } from "../comum/config";
import { EXPLORADOR, LAUNCHPAD, DOWNLOADS, LIXEIRA } from "./icones";
import MAOMAO from "../ilha/maomao.png";
import MAOMAO_OLHOS from "../ilha/maomao-olhos.png";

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
const icones = new Map<string, string | null>();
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
/** chave do ícone trocado pela pessoa */
const chaveIcone = (it: Item) => (it.tipo === "especial" ? "especial:" + it.k : it.app);

/* ---------- itens ---------- */
function itens(): { esq: Item[]; dir: Item[] } {
  const porApp = new Map<string, Janela[]>();
  for (const j of janelas) porApp.set(j.app, [...(porApp.get(j.app) ?? []), j]);
  const esq = ESQ.map((e) => ({ ...e, js: e.app ? porApp.get(e.app) ?? [] : [] }));
  const usados = new Set([EXPLORER]);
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
  if (!it.id) return null;
  if (icones.has(it.id)) return icones.get(it.id)!;
  icones.set(it.id, null);
  const v = await invoke<string | null>("dock_icone", { id: it.id, tam: 128 }).catch(() => null);
  icones.set(it.id, v);
  return v;
}
function htmlIcone(it: Item) {
  const proprio = meusIcones[chaveIcone(it)];
  if (proprio) return `<span class="ic proprio"><img src="${proprio}" alt="" draggable="false"></span>`;
  if (it.k === "jetpeeky") return `<span class="ic jp"><img src="${MAOMAO}" alt="" draggable="false"><img class="jp-olhos" src="${MAOMAO_OLHOS}" alt="" draggable="false"></span>`;
  if (it.img) return `<span class="ic"><img src="${it.img}" alt="" draggable="false"></span>`;
  const src = icones.get(it.id);
  return `<span class="ic win">${src ? `<img src="${src}" alt="" draggable="false">` : `<b>${esc((it.nome || "?").slice(0, 1).toUpperCase())}</b>`}</span>`;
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
    // ícones do Windows chegam depois (um de cada vez, e ficam guardados)
    for (const it of lista) if (!it.img && it.id && !icones.has(it.id) && !meusIcones[chaveIcone(it)]) iconeDe(it).then((src) => { if (src) { const el = b.querySelector(`[data-k="${CSS.escape(it.k)}"] .ic.win`); if (el) el.innerHTML = `<img src="${src}" alt="" draggable="false">`; } });
    base = null;
  }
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
  $("#dock").classList.toggle("oculto", (!!cfg.dockAuto || telaCheia) && !revelado);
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
  const dentro = noDock(e.clientX, e.clientY);
  if ((!dentro && mouseX == null) || !$("#menu").hidden) return;
  mouseX = dentro ? (deLado() ? e.clientY : e.clientX) : null;
  aplicarZoom();
  const it = (e.target as HTMLElement).closest<HTMLElement>(".it");
  mostrarNome(it && dentro && $("#menu").hidden ? it : null);
});
document.addEventListener("mouseleave", () => { mouseX = null; base = null; aplicarZoom(); mostrarNome(null); });

function mostrarNome(el: HTMLElement | null) {
  const n = $("#nome");
  if (!el) { n.hidden = true; return; }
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
  const escondido = (cfg.dockAuto || telaCheia) && !revelado;
  if (!escondido) {
    rs.push(barra().getBoundingClientRect());
    document.querySelectorAll<HTMLElement>("#barra .ic").forEach((e) => rs.push(e.getBoundingClientRect()));
  }
  if (!$("#menu").hidden) rs.push($("#menu").getBoundingClientRect());
  rs = rs.filter((r) => r.width > 0 && r.height > 0);
  const x1 = Math.min(...rs.map((r) => r.left)), y1 = Math.min(...rs.map((r) => r.top)), x2 = Math.max(...rs.map((r) => r.right)), y2 = Math.max(...rs.map((r) => r.bottom));
  const a = rs.length ? { x: x1 - 4, y: y1 - 8, w: x2 - x1 + 8, h: y2 - y1 + 12 } : { x: 0, y: 0, w: 0, h: 0 };
  const k = JSON.stringify(a);
  if (k === areaAnt) return;
  areaAnt = k;
  invoke("ilha_area", a).catch(() => {});
}

/* ---------- ocultar automaticamente (como no Mac) ----------
   Escondido, o dock fica fora da tela e não pega cliques. Ele sobe quando o mouse encosta na borda de baixo
   e desce meio segundo depois que o mouse sai dele (com um menu aberto, fica). */
let revelado = false, saiuEm = 0;
async function lacoBorda() {
  for (;;) {
    // escondido (ocultar automático ou app em tela cheia): a borda de baixo traz o dock de volta
    if (!cfg.dockAuto && !telaCheia) { if (revelado) { revelado = false; desenhar(); } await wait(400); continue; }
    const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
    if (p) {
      const [x, y] = p;
      const naTela = x >= -1 && x <= innerWidth + 1 && y >= -1 && y <= innerHeight + 1;
      if (!revelado) {
        const borda = lado() === "esquerda" ? x <= 2 : lado() === "direita" ? x >= innerWidth - 2 : y >= innerHeight - 2;
        if (naTela && borda) { revelado = true; saiuEm = 0; desenhar(); }
      } else {
        const perto = naTela && noDock(x, y, 30);
        if (perto || !$("#menu").hidden) saiuEm = 0;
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
    await wait(700);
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
  if (it.k === "launchpad") return invoke("dock_launchpad", { abrir: true }).catch(() => {});
  if (it.k === "jetpeeky") return emitTo("ilha", "abrir-painel", null).catch(() => {});
  if (it.k === "downloads" || it.k === "lixeira") return invoke("dock_abrir", { id: it.id }).catch(() => {});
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
function tocar(f: Foto, ic: [number, number, number, number], tipo: "min" | "max") {
  return invoke("dock_anim", { img: f.img, janela: f.r, icone: ic, tipo, lado: lado() }).catch(() => {});
}
async function minimizarComAnim(it: Item, j: Janela) {
  const f = await invoke<Foto | null>("dock_foto_janela", { hwnd: j.hwnd }).catch(() => null);
  const ic = retIcone(it);
  if (!f || !ic) return invoke("dock_minimizar", { hwnd: j.hwnd });
  await tocar(f, ic, "min");
  await wait(30);
  invoke("dock_sem_anim", { hwnd: j.hwnd, minimizar: true }).catch(() => {});
}
async function restaurarComAnim(it: Item, j: Janela) {
  const f = await invoke<Foto | null>("dock_foto_guardada", { hwnd: j.hwnd }).catch(() => null);
  const ic = retIcone(it);
  if (!f || !ic) return invoke("dock_focar", { hwnd: j.hwnd });
  await tocar(f, ic, "max");
  await wait(390);
  invoke("dock_sem_anim", { hwnd: j.hwnd, minimizar: false }).catch(() => {});
}
// uma janela minimizou fora do dock (botão dela, teclado): escorre para o ícone do app dela
listen<{ hwnd: number; img: string; r: [number, number, number, number] }>("janela-min", async ({ payload: p }) => {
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
  else if (it.k === "downloads") ops.push({ t: "Abrir Downloads", f: () => clicar(it) });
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
listen("cfg", () => { cfg = lerCfg(); base = null; desenhar(true); });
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
  laco();
  lacoBorda();
})();
