import "@fontsource-variable/inter";
import "./menubar.css";
import { invoke } from "@tauri-apps/api/core";
import { listen, emitTo } from "@tauri-apps/api/event";
import { lerCfg } from "../comum/config";
import MAOMAO from "../ilha/maomao.png";
import { arquivos, abrirPastaDe } from "../comum/arquivos";
import { abrirPainel, fecharPainel, painelAberto, configurarPaineis, type Tipo } from "./paineis";

/* Barra de menus no alto da tela, como a do Mac.
   Esquerda: o menu do JetPeeky (sobre o PC, ajustes, suspender, reiniciar, desligar), o nome do app da frente
   em negrito e os menus dele. Apps com a barra de menus clássica do Windows mostram os menus de verdade
   (Arquivo, Editar…, lidos do próprio app); os outros ganham menus padrão que mandam os atalhos de teclado
   para o app (Ctrl+Z, Ctrl+C, F11…). Direita: bateria, Wi-Fi e som, busca, central de controle, data e hora.
   A janela é transparente e não pega o foco: o app da frente continua na frente enquanto se usa o menu. */

type Frente = { hwnd: number; nome: string; app: string; id: string; area: boolean; menus: string[]; max: boolean };
type ItemApp = { t: string; atalho: string; id: number; sep: boolean; ativo: boolean; marcado: boolean; sub: ItemApp[] };
type Janela = { hwnd: number; titulo: string; app: string; id: string; nome: string; ativa: boolean; minimizada: boolean };
/** item de menu da barra: ação, atalho mostrado, submenu */
type Item = { t: string; atalho?: string; f?: () => void; ativo?: boolean; marcado?: boolean; sub?: Item[] | (() => Promise<Item[]>) } | "-";
type Menu = { titulo: string; negrito?: boolean; logo?: boolean; itens: () => Item[] | Promise<Item[]> };

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let cfg = lerCfg();
let fr: Frente = { hwnd: 0, nome: "Explorador", app: "", id: "", area: true, menus: [], max: false };
let bateria: [number, boolean] | null = null;
/** ligado pelo cabo e/ou pelo Wi-Fi (null: ainda não perguntou ao Windows) */
let conexao: { cabo: boolean; wifi: boolean } | null = null;
function htmlRede() {
  const c = conexao;
  const cabo = !!c?.cabo, wifi = c ? c.wifi : navigator.onLine;
  const tit = cabo && wifi ? "Rede: cabo (Wi-Fi também ligado)" : cabo ? "Rede: cabo" : wifi ? "Wi-Fi" : "Sem rede";
  // no cabo, o ícone do cabo toma o lugar do Wi-Fi (um só, como no Mac)
  const ic = cabo ? IC.cabo : wifi ? IC.wifi : IC.semRede;
  return `<button class="st rede" data-st="rede" title="${tit}">${ic}</button>`;
}
/** o Arquivos (explorador no estilo do Finder), se estiver instalado: as pastas abrem nele */
let arquivosExe: string | null = null;
const pastaDe = (qual: string) => () => abrirPastaDe(cfg, qual);

/* ---------- ações ---------- */
const teclas = (combo: string) => () => invoke("menu_teclas", { hwnd: fr.hwnd, combo }).catch(() => {});
const janela = (acao: string) => () => invoke("menu_janela", { hwnd: fr.hwnd, acao }).catch(() => {});
const abrir = (id: string) => () => invoke("dock_abrir", { id }).catch(() => {});
const atalhoWin = (qual: string) => () => invoke("dock_atalho", { qual }).catch(() => {});
const janelasDoApp = async () => (await invoke<Janela[]>("dock_janelas").catch(() => [] as Janela[])).filter((j) => j.app === fr.app);

function confirmar(titulo: string, texto: string, botao: string, f: () => void) {
  const a = $("#aviso");
  a.innerHTML = `<img src="${MAOMAO}" alt=""><b>${esc(titulo)}</b><p>${esc(texto)}</p><div><button data-r="0">Cancelar</button><button data-r="1" class="pri">${esc(botao)}</button></div>`;
  a.hidden = false;
  a.onclick = (e) => { const b = (e.target as HTMLElement).closest<HTMLElement>("[data-r]"); if (!b) return; a.hidden = true; area(); if (b.dataset.r === "1") f(); };
  area();
}

/* ---------- menus ---------- */
function menuLogo(): Item[] {
  const sis = (acao: string) => () => invoke("menu_sistema", { acao }).catch(() => {});
  return [
    { t: "Sobre este PC", f: abrir("ms-settings:about") },
    "-",
    { t: "Configurações do Windows…", f: abrir("ms-settings:") },
    { t: "Ajustes do JetPeeky…", f: () => invoke("abrir_ajustes", { secao: "dock" }).catch(() => {}) },
    { t: "Microsoft Store…", f: abrir("ms-windows-store:") },
    { t: "Procurar atualização do JetPeeky", f: () => emitTo("ilha", "bandeja", "atualizar").catch(() => {}) },
    "-",
    { t: "Itens recentes", sub: [{ t: "Documentos", f: pastaDe("documentos") }, { t: "Downloads", f: pastaDe("downloads") }, { t: "Recentes", f: abrir("shell:Recent") }] },
    "-",
    { t: "Forçar encerrar…", atalho: "Ctrl+Shift+Esc", f: abrir("taskmgr.exe") },
    "-",
    { t: "Suspender", f: sis("suspender") },
    { t: "Reiniciar…", f: () => confirmar("Reiniciar o computador agora?", "Os apps abertos vão fechar. Salve o que estiver fazendo antes.", "Reiniciar", sis("reiniciar")) },
    { t: "Desligar…", f: () => confirmar("Desligar o computador agora?", "Os apps abertos vão fechar. Salve o que estiver fazendo antes.", "Desligar", sis("desligar")) },
    "-",
    { t: "Bloquear tela", atalho: "Win+L", f: sis("bloquear") },
    { t: "Sair da conta do Windows…", f: () => confirmar("Sair da conta do Windows agora?", "Os apps abertos vão fechar.", "Sair", sis("sair")) },
  ];
}

function menuApp(): Item[] {
  const n = fr.nome || "app";
  const itens: Item[] = [
    { t: "Nova janela", f: fr.id ? abrir(fr.id) : undefined, ativo: !!fr.id },
    "-",
    { t: `Ocultar ${n}`, atalho: "Win+↓", f: async () => { for (const j of await janelasDoApp()) invoke("dock_minimizar", { hwnd: j.hwnd }).catch(() => {}); }, ativo: !fr.area },
    { t: "Ocultar os outros", f: async () => { for (const j of await invoke<Janela[]>("dock_janelas").catch(() => [] as Janela[])) if (j.app !== fr.app && !j.minimizada) invoke("dock_minimizar", { hwnd: j.hwnd }).catch(() => {}); } },
    { t: "Mostrar tudo", f: async () => { for (const j of await invoke<Janela[]>("dock_janelas").catch(() => [] as Janela[])) if (j.minimizada) invoke("dock_sem_anim", { hwnd: j.hwnd, minimizar: false }).catch(() => {}); } },
  ];
  if (!fr.area) itens.push("-", { t: `Encerrar ${n}`, atalho: "Alt+F4", f: async () => { for (const j of await janelasDoApp()) invoke("dock_fechar", { hwnd: j.hwnd }).catch(() => {}); } });
  return itens;
}

async function menuJanela(): Promise<Item[]> {
  const js = await janelasDoApp();
  return [
    { t: "Minimizar", atalho: "Win+↓", f: janela("min"), ativo: !fr.area },
    { t: fr.max ? "Restaurar tamanho" : "Zoom", f: janela("zoom"), ativo: !fr.area },
    { t: "Encaixar à esquerda", atalho: "Win+←", f: teclas("win+left"), ativo: !fr.area },
    { t: "Encaixar à direita", atalho: "Win+→", f: teclas("win+right"), ativo: !fr.area },
    "-",
    { t: "Trazer tudo para a frente", f: async () => { for (const j of js) await invoke("dock_focar", { hwnd: j.hwnd }).catch(() => {}); }, ativo: js.length > 0 },
    ...(js.length ? ["-" as const, ...js.slice(0, 12).map((j): Item => ({ t: j.titulo.length > 52 ? j.titulo.slice(0, 51) + "…" : j.titulo, marcado: j.ativa, f: () => invoke("dock_focar", { hwnd: j.hwnd }).catch(() => {}) }))] : []),
  ];
}

const EDITAR: () => Item[] = () => [
  { t: "Desfazer", atalho: "Ctrl+Z", f: teclas("ctrl+z") },
  { t: "Refazer", atalho: "Ctrl+Y", f: teclas("ctrl+y") },
  "-",
  { t: "Recortar", atalho: "Ctrl+X", f: teclas("ctrl+x") },
  { t: "Copiar", atalho: "Ctrl+C", f: teclas("ctrl+c") },
  { t: "Colar", atalho: "Ctrl+V", f: teclas("ctrl+v") },
  { t: "Selecionar tudo", atalho: "Ctrl+A", f: teclas("ctrl+a") },
  "-",
  { t: "Localizar…", atalho: "Ctrl+F", f: teclas("ctrl+f") },
  "-",
  { t: "Histórico da área de transferência", atalho: "Win+V", f: teclas("win+v") },
  { t: "Emoji e símbolos", atalho: "Win+.", f: teclas("win+.") },
];

/** menus padrão para apps sem a barra de menus clássica do Windows */
function menusPadrao(): Menu[] {
  if (fr.area) {
    // área de trabalho na frente: o Explorador, como o Finder do Mac
    return [
      { titulo: "Arquivo", itens: () => [arquivosExe ? { t: "Nova janela do Arquivos", f: abrir(arquivosExe) } : { t: "Nova janela do Explorador", atalho: "Win+E", f: teclas("win+e") }, "-", { t: "Mostrar a área de trabalho", atalho: "Win+D", f: atalhoWin("d") }] },
      { titulo: "Editar", itens: EDITAR },
      { titulo: "Ir", itens: () => [
        { t: "Este Computador", f: abrir("shell:MyComputerFolder") },
        { t: "Pasta pessoal", f: pastaDe("home") },
        { t: "Área de Trabalho", f: pastaDe("desktop") },
        { t: "Documentos", f: pastaDe("documentos") },
        { t: "Downloads", f: pastaDe("downloads") },
        { t: "Imagens", f: pastaDe("imagens") },
        { t: "Músicas", f: pastaDe("musicas") },
        { t: "Vídeos", f: pastaDe("videos") },
        "-",
        { t: "Lixeira", f: abrir("shell:RecycleBinFolder") },
        { t: "Rede", f: abrir("shell:NetworkPlacesFolder") },
      ] },
      { titulo: "Janela", itens: menuJanela },
      { titulo: "Ajuda", itens: () => [{ t: "Dicas do Windows", f: abrir("ms-settings:") }, { t: "Ajuda do JetPeeky", f: () => invoke("abrir_ajustes", { secao: "ajuda" }).catch(() => {}) }] },
    ];
  }
  return [
    { titulo: "Arquivo", itens: () => [
      { t: "Novo", atalho: "Ctrl+N", f: teclas("ctrl+n") },
      { t: "Abrir…", atalho: "Ctrl+O", f: teclas("ctrl+o") },
      "-",
      { t: "Salvar", atalho: "Ctrl+S", f: teclas("ctrl+s") },
      { t: "Salvar como…", atalho: "Ctrl+Shift+S", f: teclas("ctrl+shift+s") },
      "-",
      { t: "Imprimir…", atalho: "Ctrl+P", f: teclas("ctrl+p") },
      "-",
      { t: "Fechar janela", f: janela("fechar") },
    ] },
    { titulo: "Editar", itens: EDITAR },
    { titulo: "Visualizar", itens: () => [
      { t: "Tela cheia", atalho: "F11", f: teclas("f11") },
      "-",
      { t: "Aumentar zoom", atalho: "Ctrl+=", f: teclas("ctrl+=") },
      { t: "Diminuir zoom", atalho: "Ctrl+-", f: teclas("ctrl+-") },
      { t: "Tamanho real", atalho: "Ctrl+0", f: teclas("ctrl+0") },
      "-",
      { t: "Atualizar", atalho: "F5", f: teclas("f5") },
    ] },
    { titulo: "Janela", itens: menuJanela },
    { titulo: "Ajuda", itens: () => [{ t: `Ajuda do ${fr.nome || "app"}`, atalho: "F1", f: teclas("f1") }] },
  ];
}

/** menus de verdade do app (barra de menus clássica do Windows), lidos na hora de abrir */
function doApp(i: ItemApp): Item {
  if (i.sep) return "-";
  return { t: i.t, atalho: i.atalho, ativo: i.ativo, marcado: i.marcado, sub: i.sub.length ? i.sub.map(doApp) : undefined, f: i.sub.length ? undefined : () => invoke("menu_comando", { hwnd: fr.hwnd, id: i.id }).catch(() => {}) };
}
function menusDoApp(): Menu[] {
  const h = fr.hwnd;
  const ms: Menu[] = fr.menus.map((t, i) => ({ titulo: t, itens: async () => (await invoke<ItemApp[]>("menu_itens", { hwnd: h, i }).catch(() => [] as ItemApp[])).map(doApp) }));
  if (!fr.menus.some((t) => /^(janela|window)$/i.test(t))) ms.splice(Math.max(0, ms.length - (/^(ajuda|help|\?)$/i.test(fr.menus.at(-1) ?? "") ? 1 : 0)), 0, { titulo: "Janela", itens: menuJanela });
  return ms;
}

function menus(): Menu[] {
  return [
    { titulo: "", logo: true, itens: menuLogo },
    { titulo: fr.area && arquivosExe ? "Arquivos" : fr.nome || "Explorador", negrito: true, itens: menuApp },
    ...(fr.menus.length ? menusDoApp() : menusPadrao()),
  ];
}

/* ---------- desenho da barra ---------- */
const SVG = (d: string, w = 16) => `<svg viewBox="0 0 16 16" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = {
  wifi: SVG('<path d="M1.8 6.2a9 9 0 0 1 12.4 0"/><path d="M4 8.5a5.8 5.8 0 0 1 8 0"/><path d="M6.2 10.8a2.6 2.6 0 0 1 3.6 0"/><circle cx="8" cy="13" r=".7" fill="currentColor"/>'),
  // cabo de rede: a tomada do cabo (conector RJ45), vista de frente
  cabo: SVG('<path d="M2.5 3.5h11v7.2h-2.6v2h-5.8v-2H2.5z"/><path d="M5.5 5.6v1.6M7.2 5.6v1.6M8.8 5.6v1.6M10.5 5.6v1.6"/>'),
  semRede: SVG('<path d="M1.8 6.2a9 9 0 0 1 12.4 0" opacity=".35"/><path d="M4 8.5a5.8 5.8 0 0 1 8 0" opacity=".35"/><circle cx="8" cy="13" r=".7" fill="currentColor"/><path d="M3 2.5l10 11"/>'),
  som: SVG('<path d="M2.5 6h2.3L8 3.3v9.4L4.8 10H2.5z" fill="currentColor" stroke="none"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8"/><path d="M12.4 3.8a6 6 0 0 1 0 8.4"/>'),
  busca: SVG('<circle cx="7" cy="7" r="4.3"/><path d="M10.2 10.2l3.6 3.6"/>'),
  central: SVG('<rect x="1.8" y="3" width="12.4" height="4.2" rx="2.1"/><circle cx="11.9" cy="5.1" r="1.1" fill="currentColor" stroke="none"/><rect x="1.8" y="8.8" width="12.4" height="4.2" rx="2.1"/><circle cx="4.1" cy="10.9" r="1.1" fill="currentColor" stroke="none"/>'),
};
function htmlBateria() {
  if (!bateria) return "";
  const [p, tomada] = bateria;
  const cor = p <= 20 && !tomada ? "#ff453a" : "currentColor";
  return `<button class="st" data-st="bat" title="Bateria: ${p}%${tomada ? " (na tomada)" : ""}"><span class="pct">${p}%</span><svg viewBox="0 0 26 13" width="25" height="12" aria-hidden="true"><rect x=".7" y=".7" width="21.6" height="11.6" rx="3.2" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.2"/><rect x="2.4" y="2.4" width="${Math.max(1, 18.2 * p / 100)}" height="8.2" rx="1.8" fill="${cor}"/><path d="M23.8 4.6v3.8" stroke="currentColor" stroke-opacity=".5" stroke-width="1.4" stroke-linecap="round"/>${tomada ? '<path d="M12.6 2.2l-3 4.6h2.6l-1 4 3.2-4.9h-2.6z" fill="var(--raio)" stroke="var(--raio-borda)" stroke-width=".6"/>' : ""}</svg></button>`;
}
function dataHora() {
  const d = new Date();
  const dia = d.toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replace(/,/g, "").replace(/\.(?=\s|$)/g, ".");
  const hora = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  return `${dia.charAt(0).toUpperCase() + dia.slice(1)}  ${hora}`;
}
let sigEsq = "";
let lista: Menu[] = [];
function desenhar() {
  document.documentElement.dataset.tema = cfg.dockTema === "claro" ? "claro" : "escuro";
  lista = menus();
  const sig = JSON.stringify([fr.nome, fr.area, fr.menus, aberto]);
  if (sig !== sigEsq) {
    sigEsq = sig;
    $("#esq").innerHTML = lista.map((m, i) => `<button class="tit ${m.negrito ? "neg" : ""} ${m.logo ? "logo" : ""} ${aberto === i ? "on" : ""}" data-m="${i}">${m.logo ? `<img src="${MAOMAO}" alt="JetPeeky">` : esc(m.titulo)}</button>`).join("");
  }
  $("#dir").innerHTML = htmlBateria()
    + htmlRede()
    + `<button class="st" data-st="som" title="Som">${IC.som}</button>`
    + `<button class="st" data-st="busca" title="Buscar apps">${IC.busca}</button>`
    + `<button class="st" data-st="central" title="Central de controle">${IC.central}</button>`
    + `<button class="st hora" data-st="hora" title="Notificações e calendário">${esc(dataHora())}</button>`;
  document.querySelectorAll<HTMLElement>("[data-st]").forEach((b) => b.classList.toggle("on", !!painelAberto() && painelDe(b.dataset.st!) === painelAberto()));
  $("#barra").classList.toggle("oculta", escondida());
  avisarNotch();
  area();
}

/* ---------- ícones dos apps (os que o Windows deixa recolhidos perto do relógio) ----------
   Ficam à esquerda da bateria, como no Mac. O que não couber entre o notch e a bateria vai para a setinha.
   Clique, clique duplo, botão do meio e botão direito vão para o app, que abre o menu ou a janela dele. */
type IconeApp = { chave: string; img: string; dica: string; exe?: string };
let apps: IconeApp[] = [], appsAberto = false, notchAte = 0, sigApps = "";
const appHtml = (a: IconeApp) => `<button class="ap" data-ap="${esc(a.chave)}" title="${esc(a.dica)}" aria-label="${esc(a.dica)}"><img src="${a.img}" alt="" draggable="false"></button>`;
/** quantos ícones cabem entre o notch (ou os menus do app) e a bateria */
function cabem() {
  const dir = $("#dir").getBoundingClientRect(), esq = $("#esq").lastElementChild?.getBoundingClientRect();
  return Math.max(0, Math.floor((dir.left - Math.max(notchAte, esq?.right ?? 0) - 14) / 28));
}
function desenharApps() {
  const lista = cfg.menuApps === false ? [] : apps, n = cabem();
  const todos = lista.length <= n, nesta = todos ? lista : lista.slice(0, Math.max(0, n - 1)), resto = todos ? [] : lista.slice(nesta.length);
  if (!resto.length) appsAberto = false;
  const sig = JSON.stringify([nesta.map((a) => [a.chave, a.dica, a.img.length, a.img.slice(-40)]), resto.map((a) => [a.chave, a.dica, a.img.length, a.img.slice(-40)]), appsAberto]);
  if (sig === sigApps) return;
  sigApps = sig;
  $("#apps").innerHTML = (resto.length ? `<button class="ap mais ${appsAberto ? "on" : ""}" data-mais title="Mais ícones de apps"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 6l4.5 4.5L12.5 6"/></svg></button>` : "") + nesta.map(appHtml).join("");
  let g = document.querySelector<HTMLElement>("#apps-mais");
  if (!appsAberto) { g?.remove(); area(); return; }
  if (!g) { g = document.createElement("div"); g.id = "apps-mais"; g.className = "lista apps-mais"; g.dataset.nivel = "0"; document.body.append(g); }
  g.innerHTML = resto.map(appHtml).join("");
  g.style.setProperty("--col", String(Math.min(5, Math.max(1, resto.length))));
  const b = $("#apps [data-mais]").getBoundingClientRect(), r = g.getBoundingClientRect();
  g.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, b.left + b.width / 2 - r.width / 2)) + "px";
  g.style.top = b.bottom + 5 + "px";
  area();
}
function fecharApps() { if (!appsAberto) return; appsAberto = false; desenharApps(); }
const lerApps = async () => { apps = cfg.menuApps === false ? [] : await invoke<IconeApp[]>("bandeja_lista").catch(() => apps); desenharApps(); };
listen("icones-apps", lerApps);
const larguras: [number, number][] = [];
async function lacoNotch() {
  for (;;) {
    // com o notch aberto (card, painel) não vem nada: vale o tamanho dele fechado
    const v = await invoke<number | null>("menu_notch").catch(() => null);
    // a letra da música e o indicador mudam a largura do notch toda hora: vale a maior dos últimos 12 s,
    // para os ícones não ficarem entrando e saindo da setinha
    if (v != null) { larguras.push([Date.now(), v]); while (larguras[0][0] < Date.now() - 12000) larguras.shift(); notchAte = Math.max(...larguras.map((l) => l[1])); }
    desenharApps();
    await wait(600);
  }
}
/** o ícone do Segurança do Windows não atende o clique repassado (quem cuida dele é um componente interno do
    Windows): a janela dele é aberta direto, e o botão direito traz um menu nosso com as páginas principais */
const ehSeguranca = (a?: IconeApp) => !!a && (/securityhealth/i.test(a.exe ?? "") || /^(windows security|segurança do windows)/i.test(a.dica));
function clicarSeguranca(b: HTMLElement, botao: string) {
  const r = b.getBoundingClientRect();
  fecharApps();
  if (botao === "esq") return void abrir("windowsdefender:")();
  if (botao !== "dir") return;
  mostrarLista([
    { t: "Abrir Segurança do Windows", f: abrir("windowsdefender:") }, "-",
    { t: "Proteção contra vírus e ameaças", f: abrir("windowsdefender://threat") },
    { t: "Firewall e proteção de rede", f: abrir("windowsdefender://network/") },
    { t: "Histórico de proteção", f: abrir("windowsdefender://history/") },
  ], r.left, r.bottom + 1, 0);
  area();
}
function clicarApp(b: HTMLElement, botao: "esq" | "dir" | "duplo" | "meio") {
  if (ehSeguranca(apps.find((a) => a.chave === b.dataset.ap))) return clicarSeguranca(b, botao);
  const r = b.getBoundingClientRect();
  invoke("bandeja_clicar", { chave: b.dataset.ap, botao, r: [r.left, r.top, r.width, r.height] }).catch(() => {});
  // o app vai abrir o menu ou a janela dele: a gavetinha sai da frente (menos no clique simples, que pode virar duplo)
  if (botao !== "esq") fecharApps();
  else setTimeout(fecharApps, 450);
}
const botaoDeApp = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>("[data-ap]");
document.addEventListener("click", (e) => { const b = botaoDeApp(e); if (b) clicarApp(b, e.detail >= 2 ? "duplo" : "esq"); });
document.addEventListener("auxclick", (e) => { const b = botaoDeApp(e); if (b && e.button === 1) clicarApp(b, "meio"); });
document.addEventListener("contextmenu", (e) => { e.preventDefault(); const b = botaoDeApp(e); if (b) clicarApp(b, "dir"); });

/* ---------- menus abertos ---------- */
let aberto: number | null = null;
let gen = 0;
async function abrirMenu(i: number) {
  const m = lista[i];
  if (!m) return;
  aberto = i;
  const g = ++gen;
  sigEsq = "";
  desenhar();
  const itens = await m.itens();
  if (g !== gen) return;
  const bt = document.querySelector<HTMLElement>(`[data-m="${i}"]`)!.getBoundingClientRect();
  $("#menus").innerHTML = "";
  mostrarLista(itens, bt.left - (m.logo ? 4 : 0), bt.bottom + 1, 0);
  area();
}
function fecharMenus() {
  if (aberto == null && !$("#menus").children.length) return;
  aberto = null; gen++;
  $("#menus").innerHTML = "";
  sigEsq = "";
  desenhar();
}
function mostrarLista(itens: Item[], x: number, y: number, nivel: number) {
  // um nível só por vez em cada profundidade
  document.querySelectorAll<HTMLElement>(".lista").forEach((l) => { if (Number(l.dataset.nivel) >= nivel) l.remove(); });
  const el = document.createElement("div");
  el.className = "lista";
  el.dataset.nivel = String(nivel);
  el.innerHTML = itens.map((it, i) => it === "-" ? "<hr>" : `<button data-i="${i}" class="${it.ativo === false || (!it.f && !it.sub) ? "des" : ""} ${it.sub ? "tem-sub" : ""}"><span class="ck">${it.marcado ? "✓" : ""}</span><span class="t">${esc(it.t)}</span>${it.atalho ? `<span class="at">${esc(it.atalho)}</span>` : ""}${it.sub ? '<span class="seta">›</span>' : ""}</button>`).join("");
  $("#menus").append(el);
  const r = el.getBoundingClientRect();
  el.style.left = Math.max(4, Math.min(innerWidth - r.width - 4, x)) + "px";
  el.style.top = Math.min(y, innerHeight - r.height - 4) + "px";
  el.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!b || b.classList.contains("des")) return;
    const it = itens[+b.dataset.i!];
    if (it === "-" || it.sub) return;
    fecharMenus();
    it.f?.();
  };
  el.onmouseover = async (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-i]");
    if (!b) return;
    el.querySelectorAll(".sel").forEach((s) => s.classList.remove("sel"));
    const it = itens[+b.dataset.i!];
    if (it === "-") return;
    if (it.sub && !b.classList.contains("des")) {
      b.classList.add("sel");
      const sub = typeof it.sub === "function" ? await it.sub() : it.sub;
      const rb = b.getBoundingClientRect();
      mostrarLista(sub, rb.right + 2, rb.top - 5, nivel + 1);
      area();
    } else {
      document.querySelectorAll<HTMLElement>(".lista").forEach((l) => { if (Number(l.dataset.nivel) > nivel) l.remove(); });
      area();
    }
  };
}

$("#barra").addEventListener("mousedown", (e) => {
  // o redesenho troca o botão clicado: o "clicou fora" do documento não pode ver este clique
  e.stopPropagation();
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-m]");
  if (t) { e.preventDefault(); fecharPainel(); const i = +t.dataset.m!; if (aberto === i) fecharMenus(); else abrirMenu(i); return; }
  const s = (e.target as HTMLElement).closest<HTMLElement>("[data-st]");
  fecharMenus();
  if ((e.target as HTMLElement).closest("[data-mais]")) { e.preventDefault(); fecharPainel(); appsAberto = !appsAberto; desenharApps(); return; }
  if (!(e.target as HTMLElement).closest("[data-ap]")) fecharApps();
  if (!s) { fecharPainel(); return; }
  const st = s.dataset.st;
  // os botões da direita abrem os painéis do próprio JetPeeky (como no Mac), não os do Windows
  const paineis: Record<string, Tipo> = { rede: "wifi", som: "som", bat: "bat", central: "central", hora: "notifs" };
  if (paineis[st!]) { abrirPainel(paineis[st!], s.getBoundingClientRect()); return; }
  fecharPainel();
  if (st === "busca") invoke("dock_launchpad", { abrir: true }).catch(() => {});
});
// com um menu aberto, passar por cima dos outros títulos troca de menu (como no Mac)
$("#barra").addEventListener("mouseover", (e) => {
  if (aberto == null) return;
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-m]");
  if (t && +t.dataset.m! !== aberto) abrirMenu(+t.dataset.m!);
});
document.addEventListener("mousedown", (e) => {
  const t = e.target as HTMLElement;
  if (!t.closest("#barra") && !t.closest(".lista") && !t.closest("#aviso")) { fecharMenus(); fecharApps(); }
  if (!t.closest("#barra") && !t.closest("#painel")) fecharPainel();
});
addEventListener("blur", () => { fecharMenus(); fecharPainel(); fecharApps(); });
configurarPaineis(() => { area(); $("#barra").classList.toggle("oculta", escondida()); document.querySelectorAll<HTMLElement>("[data-st]").forEach((b) => b.classList.toggle("on", painelDe(b.dataset.st!) === painelAberto())); });
const painelDe = (st: string) => ({ rede: "wifi", som: "som", bat: "bat", central: "central", hora: "notifs" } as Record<string, string>)[st] ?? null;

/* ---------- área clicável (o resto da janela deixa o clique passar) ---------- */
let areaAnt = "";
function area() {
  const rs: DOMRect[] = [];
  // a barra pega o clique só na altura dela (antes iam 4 px a mais, por cima do alto das janelas)
  let fundoBarra = 0;
  if (!escondida() || aberto != null) fundoBarra = $("#barra").getBoundingClientRect().bottom;
  document.querySelectorAll<HTMLElement>(".lista").forEach((l) => rs.push(l.getBoundingClientRect()));
  if (!$("#aviso").hidden) rs.push($("#aviso").getBoundingClientRect());
  const pn = document.getElementById("painel");
  if (pn) rs.push(pn.getBoundingClientRect());
  const ok = rs.filter((r) => r.width > 0 && r.height > 0);
  const h = Math.max(fundoBarra, ...ok.map((r) => r.bottom + 4));
  const a = h > 0 ? { x: 0, y: 0, w: innerWidth, h } : { x: 0, y: 0, w: 0, h: 0 };
  const k = JSON.stringify(a);
  if (k === areaAnt) return;
  areaAnt = k;
  invoke("ilha_area", a).catch(() => {});
}

/* ---------- esconder: em tela cheia (ou se a pessoa pedir) e voltar quando o mouse encosta no alto ---------- */
let telaCheia = false, revelada = false, saiuEm = 0;
/** a barra de menus fica sempre à mostra, menos com algo em tela cheia (vídeo em tela cheia, F11): aí ela
    some, junto com o notch, e volta quando o mouse encosta no alto da tela (como no Mac) */
const escondida = () => telaCheia && !revelada && aberto == null && !appsAberto && $("#aviso").hidden && !painelAberto();
let avisouOculta: boolean | null = null;
function avisarNotch() {
  const o = escondida();
  if (o === avisouOculta) return;
  avisouOculta = o;
  emitTo("ilha", "barra-oculta", o).catch(() => {});
}
async function lacoBorda() {
  for (;;) {
    // sem nada em tela cheia não há o que esconder (a barra fica à mostra)
    if (!telaCheia) { if (revelada) { revelada = false; desenhar(); } await wait(400); continue; }
    const p = await invoke<[number, number] | null>("cursor_pos").catch(() => null);
    if (p) {
      const [x, y] = p;
      const naTela = x >= 0 && x <= innerWidth && y >= -1;
      if (!revelada) { if (naTela && y <= 1) { revelada = true; saiuEm = 0; desenhar(); } }
      else if (naTela && y <= 30 || aberto != null || appsAberto || painelAberto()) saiuEm = 0;
      else if (!saiuEm) saiuEm = Date.now();
      else if (Date.now() - saiuEm > 450) { revelada = false; saiuEm = 0; desenhar(); }
    }
    await wait(revelada ? 90 : 60);
  }
}

/* ---------- o app da frente (confere sempre) ---------- */
async function laco() {
  for (;;) {
    // com um menu aberto, o app não muda (os itens agem nele)
    if (aberto == null) {
      const [f, tc] = await Promise.all([invoke<Frente | null>("menu_frente").catch(() => null), invoke<boolean>("dock_tela_cheia").catch(() => false)]);
      if (f) fr = f;
      telaCheia = tc;
      desenhar();
    }
    await wait(350);
  }
}
async function lacoStatus() {
  for (;;) {
    bateria = await invoke<[number, boolean] | null>("menu_bateria").catch(() => null);
    conexao = await invoke<{ cabo: boolean; wifi: boolean }>("menu_conexao").catch(() => conexao);
    desenhar();
    await wait(10000);
  }
}
setInterval(() => { if (aberto == null) desenhar(); }, 15000);
// cabo ligado ou tirado, Wi-Fi caiu: confere na hora
const conferirRede = async () => { conexao = await invoke<{ cabo: boolean; wifi: boolean }>("menu_conexao").catch(() => conexao); desenhar(); };
addEventListener("online", () => { desenhar(); conferirRede(); setTimeout(conferirRede, 3000); });
addEventListener("offline", () => { desenhar(); conferirRede(); });

const acharArquivos = async () => { arquivosExe = await arquivos(cfg); sigEsq = ""; desenhar(); };
listen("cfg", () => { cfg = lerCfg(); sigEsq = ""; acharArquivos(); lerApps(); });
acharArquivos();

desenhar();
laco();
lacoStatus();
lacoBorda();
lerApps();
lacoNotch();
// o aviso de mudança pode se perder (barra recém-criada): confere de vez em quando
setInterval(lerApps, 20000);
