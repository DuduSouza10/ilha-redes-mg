import "@fontsource-variable/inter";
import "./launchpad.css";
import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { lerCfg, lerIconesDock, gravarIconesDock, lerFixosDock, gravarFixosDock, lerOcultosLp, gravarOcultosLp, type DockApp } from "../comum/config";

/* Launchpad: todos os apps do Windows numa grade de tela cheia, em páginas, com busca.
   Clique abre o app; Esc, clique fora ou trocar de janela fecha. */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const win = getCurrentWindow();

let apps: DockApp[] = [];
let meusIcones = lerIconesDock();
const icones = new Map<string, string | null>();
let pagina = 0, porPagina = 35, cols = 7;
let filtrados: DockApp[] = [];
let ocultos = new Set(lerOcultosLp());
let editando = false;

async function carregarApps() {
  const l = await invoke<DockApp[]>("dock_apps").catch(() => [] as DockApp[]);
  if (l.length) apps = l;
}

function medir() {
  const W = innerWidth, H = innerHeight;
  cols = Math.max(4, Math.min(8, Math.floor((W - 160) / 150)));
  const rows = Math.max(3, Math.min(5, Math.floor((H - 230) / 150)));
  porPagina = cols * rows;
  document.documentElement.style.setProperty("--cols", String(cols));
}

function desenhar() {
  const q = norm($<HTMLInputElement>("#q").value.trim());
  const visiveis = apps.filter((a) => !ocultos.has(a.app));
  filtrados = q ? visiveis.filter((a) => norm(a.nome).includes(q)) : visiveis;
  const n = Math.max(1, Math.ceil(filtrados.length / porPagina));
  pagina = Math.min(pagina, n - 1);
  const pags: string[] = [];
  for (let p = 0; p < n; p++) {
    const fatia = filtrados.slice(p * porPagina, (p + 1) * porPagina);
    pags.push(`<div class="pg">${fatia.map((a, i) => `<button class="app" data-i="${p * porPagina + i}" title="${esc(a.nome)}"><span class="ic">${htmlIcone(a)}<i class="tirar" data-tirar="${p * porPagina + i}" title="Remover do Launchpad">×</i></span><span class="nm">${esc(a.nome)}</span></button>`).join("")}</div>`);
  }
  $("#paginas").innerHTML = filtrados.length ? pags.join("") : `<div class="vazio">${apps.length ? "Nenhum app encontrado" : "Carregando os apps…"}</div>`;
  $("#pontos").innerHTML = n > 1 ? Array.from({ length: n }, (_, i) => `<button class="${i === pagina ? "on" : ""}" data-p="${i}" aria-label="Página ${i + 1}"></button>`).join("") : "";
  irPara(pagina, false);
}
function htmlIcone(a: DockApp) {
  const proprio = meusIcones[a.app];
  if (proprio) return `<img class="proprio" src="${proprio}" alt="" draggable="false">`;
  const src = icones.get(a.id);
  return src ? `<img src="${src}" alt="" draggable="false">` : `<b>${esc(a.nome.slice(0, 1).toUpperCase())}</b>`;
}
/* ícones só da página aberta e das vizinhas (o resto chega quando for preciso) */
async function carregarIcones() {
  const de = Math.max(0, (pagina - 1) * porPagina), ate = (pagina + 2) * porPagina;
  for (let i = de; i < Math.min(ate, filtrados.length); i++) {
    const a = filtrados[i];
    if (icones.has(a.id) || meusIcones[a.app]) continue;
    icones.set(a.id, null);
    const src = await invoke<string | null>("dock_icone", { id: a.id, tam: 128 }).catch(() => null);
    if (src) icones.set(a.id, src); else icones.delete(a.id); // não veio: tenta de novo na próxima vez que abrir
    if (src) document.querySelectorAll<HTMLElement>(`.app[data-i="${i}"] .ic`).forEach((e) => (e.innerHTML = `<img src="${src}" alt="" draggable="false">`));
  }
}
function irPara(p: number, animar = true) {
  const n = $("#paginas").children.length;
  pagina = Math.max(0, Math.min(n - 1, p));
  const el = $("#paginas");
  el.style.transition = animar ? "transform .45s cubic-bezier(.3,.9,.3,1)" : "none";
  el.style.transform = `translateX(${-pagina * 100}vw)`;
  document.querySelectorAll<HTMLElement>("#pontos button").forEach((b, i) => b.classList.toggle("on", i === pagina));
  carregarIcones();
}

/* ---------- abrir e fechar ---------- */
async function abrir(foto?: string | null) {
  document.documentElement.dataset.tema = lerCfg().dockTema === "claro" ? "claro" : "escuro";
  meusIcones = lerIconesDock();
  ocultos = new Set(lerOcultosLp());
  sairDaEdicao();
  // fundo: a foto da tela tirada na hora de abrir, desfocada (como o Launchpad do Mac)
  const f = $("#fundo");
  f.style.backgroundImage = foto ? `url("${foto}")` : "";
  f.classList.toggle("sem-foto", !foto);
  $<HTMLInputElement>("#q").value = "";
  pagina = 0;
  medir();
  desenhar();
  const lp = $("#lp");
  lp.classList.remove("fechando"); lp.classList.remove("entra"); void lp.offsetWidth; lp.classList.add("entra");
  setTimeout(() => $<HTMLInputElement>("#q").focus(), 60);
  // a lista de apps é refeita em segundo plano (app instalado ou removido aparece na próxima vez)
  const antes = apps.length;
  await carregarApps();
  if (apps.length !== antes) desenhar();
}
let fechando = false;
async function fechar() {
  if (fechando) return;
  fechando = true;
  fecharMenu();
  $("#lp").classList.add("fechando");
  await new Promise((r) => setTimeout(r, 180));
  await invoke("dock_launchpad", { abrir: false }).catch(() => {});
  fechando = false;
}
function abrirApp(a: DockApp) {
  invoke("dock_abrir", { id: a.id }).catch(() => {});
  fechar();
}

/* ---------- eventos ---------- */
$("#q").addEventListener("input", () => { pagina = 0; desenhar(); });
$("#q").addEventListener("keydown", (e) => { if (e.key === "Enter" && filtrados[0]) abrirApp(filtrados[0]); });
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") { if (!$("#menu").hidden) fecharMenu(); else if (editando) sairDaEdicao(); else if ($<HTMLInputElement>("#q").value) { $<HTMLInputElement>("#q").value = ""; desenhar(); } else fechar(); }
  if (e.key === "ArrowRight" && document.activeElement !== $("#q")) irPara(pagina + 1);
  if (e.key === "ArrowLeft" && document.activeElement !== $("#q")) irPara(pagina - 1);
  if (e.key.length === 1 && document.activeElement !== $("#q") && !e.ctrlKey && !e.altKey) $<HTMLInputElement>("#q").focus();
});
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  if (arrastou) { arrastou = false; return; }
  if (t.closest("#menu")) return;
  fecharMenu();
  const x = t.closest<HTMLElement>("[data-tirar]");
  if (x && editando) return tirar(filtrados[+x.dataset.tirar!]);
  const a = t.closest<HTMLElement>(".app");
  if (editando) { if (!a) sairDaEdicao(); return; }
  if (a) return abrirApp(filtrados[+a.dataset.i!]);
  const p = t.closest<HTMLElement>("#pontos [data-p]");
  if (p) return irPara(+p.dataset.p!);
  // clique fora dos ícones e da busca fecha, como no Mac
  if (!t.closest(".busca") && !t.closest("#pontos")) fechar();
});
let rodaT = 0;
document.addEventListener("wheel", (e) => {
  if (Date.now() - rodaT < 450) return;
  const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  if (Math.abs(d) < 8) return;
  rodaT = Date.now();
  irPara(pagina + (d > 0 ? 1 : -1));
}, { passive: true });
// arrastar para os lados troca de página
let arrX: number | null = null, arrastou = false;
document.addEventListener("mousedown", (e) => { if (e.button === 0 && !(e.target as HTMLElement).closest(".busca,#menu")) arrX = e.clientX; });
document.addEventListener("mouseup", (e) => { if (arrX == null) return; const d = e.clientX - arrX; arrX = null; if (Math.abs(d) > 80) { arrastou = true; irPara(pagina + (d < 0 ? 1 : -1)); } }, true);
addEventListener("resize", () => { medir(); desenhar(); });
win.onFocusChanged(({ payload: foco }) => { if (!foco) fechar(); });

/* ---------- tirar apps do Launchpad ----------
   Botão direito › Remover do Launchpad, ou segure o clique num ícone: os ícones tremem com um × (como no Mac).
   O app continua instalado; volta pelos Ajustes › Dock › Mostrar todos. */
function tirar(a: DockApp) {
  ocultos.add(a.app);
  gravarOcultosLp([...ocultos]);
  desenhar();
}
function entrarNaEdicao() { editando = true; $("#lp").classList.add("editando"); }
function sairDaEdicao() { editando = false; $("#lp").classList.remove("editando"); }
let segurarT = 0;
document.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || !(e.target as HTMLElement).closest(".app")) return;
  clearTimeout(segurarT);
  segurarT = window.setTimeout(() => { entrarNaEdicao(); arrastou = true; }, 650);
});
document.addEventListener("mouseup", () => clearTimeout(segurarT));
listen("lp-ocultos", () => { ocultos = new Set(lerOcultosLp()); desenhar(); });

/* ---------- botão direito: manter no dock e trocar ícone ---------- */
let alvo: DockApp | null = null;
function fecharMenu() { $("#menu").hidden = true; }
document.addEventListener("contextmenu", (e) => {
  e.preventDefault();
  const el = (e.target as HTMLElement).closest<HTMLElement>(".app");
  if (!el) return;
  alvo = filtrados[+el.dataset.i!];
  const fixos = lerFixosDock() ?? [];
  const fixo = fixos.some((f) => f.app === alvo!.app);
  const ops: [string, () => void][] = [
    ["Abrir", () => abrirApp(alvo!)],
    [fixo ? "Remover do Dock" : "Manter no Dock", () => {
      const l = lerFixosDock() ?? [];
      gravarFixosDock(fixo ? l.filter((f) => f.app !== alvo!.app) : [...l, alvo!]);
      emit("dock-fixos").catch(() => {});
    }],
    ["Trocar ícone…", () => $<HTMLInputElement>("#arquivo").click()],
    ["Remover do Launchpad", () => tirar(alvo!)],
  ];
  if (meusIcones[alvo.app]) ops.push(["Usar o ícone original", () => { delete meusIcones[alvo!.app]; gravarIconesDock(meusIcones); emit("dock-icones").catch(() => {}); desenhar(); }]);
  const m = $("#menu");
  m.innerHTML = ops.map(([t], i) => `<button data-o="${i}">${esc(t)}</button>`).join("");
  m.hidden = false;
  m.style.left = Math.min(innerWidth - 240, e.clientX) + "px";
  m.style.top = Math.min(innerHeight - m.offsetHeight - 10, e.clientY) + "px";
  m.onclick = (ev) => { const b = (ev.target as HTMLElement).closest<HTMLElement>("[data-o]"); if (!b) return; fecharMenu(); ops[+b.dataset.o!][1](); };
});
$<HTMLInputElement>("#arquivo").addEventListener("change", (e) => {
  const inp = e.target as HTMLInputElement, f = inp.files?.[0];
  inp.value = "";
  if (!f || !alvo) return;
  const a = alvo, r = new FileReader();
  r.onload = () => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas"); c.width = c.height = 256;
      const k = Math.min(256 / img.width, 256 / img.height), w = img.width * k, h = img.height * k;
      c.getContext("2d")!.drawImage(img, (256 - w) / 2, (256 - h) / 2, w, h);
      meusIcones[a.app] = c.toDataURL("image/png");
      if (!gravarIconesDock(meusIcones)) { delete meusIcones[a.app]; return; }
      emit("dock-icones").catch(() => {});
      desenhar();
    };
    img.src = String(r.result);
  };
  r.readAsDataURL(f);
});
listen("dock-icones", () => { meusIcones = lerIconesDock(); desenhar(); });

/* ---------- início ---------- */
listen<string | null>("launchpad-abrir", ({ payload }) => abrir(payload));
listen("launchpad-fechar", () => fechar());
medir();
carregarApps().then(() => { desenhar(); abrir(); });
