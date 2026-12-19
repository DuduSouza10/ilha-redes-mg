import { invoke } from "@tauri-apps/api/core";
import { listen, emit } from "@tauri-apps/api/event";
import { lerCfg, gravarCfg } from "../comum/config";

/* Painéis da barra de menus, como os do Mac: Wi-Fi, Som, Bateria, Central de Controle e a Central de
   Notificações (na data e hora). Tudo aqui mesmo, sem abrir as telas do Windows; só o "Configurações…"
   de cada painel leva para as Configurações do Windows, como o "Ajustes…" do Mac. */

type Rede = { nome: string; sinal: number; protegida: boolean; conectada: boolean; salva: boolean };
type Saida = { id: string; nome: string; atual: boolean };
type Som = { volume: number; mudo: boolean; saidas: Saida[] };
type Radios = { wifi: boolean | null; bluetooth: boolean | null };
type Bateria = { pct: number; tomada: boolean; minutos: number | null; economia: boolean };
type Notif = { id: number; app: string; nome: string; titulo: string; texto: string; icone: string | null; em: number };
type Midia = { titulo: string; artista: string; app: string; tocando: boolean; capa: string | null };
export type Tipo = "wifi" | "som" | "bat" | "central" | "notifs";

const $ = <T extends HTMLElement = HTMLElement>(s: string, r: ParentNode = document) => r.querySelector(s) as T;
const esc = (s: string) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const configuracoes = (uri: string) => () => { fecharPainel(); invoke("dock_abrir", { id: uri }).catch(() => {}); };

/* ---------- ícones (desenhos próprios, no estilo dos do Mac) ---------- */
const SVG = (d: string, w = 16, extra = "") => `<svg viewBox="0 0 16 16" width="${w}" height="${w}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
function icWifi(sinal: number, w = 16) {
  const op = (n: number) => (sinal >= n ? 1 : 0.28);
  return SVG(`<path d="M1.8 6.2a9 9 0 0 1 12.4 0" opacity="${op(70)}"/><path d="M4 8.5a5.8 5.8 0 0 1 8 0" opacity="${op(40)}"/><path d="M6.2 10.8a2.6 2.6 0 0 1 3.6 0" opacity="${op(10)}"/><circle cx="8" cy="13" r=".8" fill="currentColor" stroke="none"/>`, w);
}
const IC = {
  cadeado: SVG('<rect x="4" y="7.2" width="8" height="6" rx="1.4" fill="currentColor" stroke="none"/><path d="M5.6 7.2V5.4a2.4 2.4 0 0 1 4.8 0v1.8"/>', 11),
  bt: SVG('<path d="M5 4.8l6 5.6-3 2.8V2.8l3 2.8-6 5.6"/>'),
  lua: SVG('<path d="M12.6 10.4A5.6 5.6 0 0 1 5.6 3.4a5.6 5.6 0 1 0 7 7z" fill="currentColor" stroke="none"/>'),
  captura: SVG('<path d="M2.5 5.5v-2a1 1 0 0 1 1-1h2M10.5 2.5h2a1 1 0 0 1 1 1v2M13.5 10.5v2a1 1 0 0 1-1 1h-2M5.5 13.5h-2a1 1 0 0 1-1-1v-2"/><circle cx="8" cy="8" r="2.2"/>'),
  sol: SVG('<circle cx="8" cy="8" r="2.6" fill="currentColor" stroke="none"/><path d="M8 1.6v1.3M8 13.1v1.3M1.6 8h1.3M13.1 8h1.3M3.5 3.5l.9.9M11.6 11.6l.9.9M3.5 12.5l.9-.9M11.6 4.4l.9-.9"/>', 14),
  som: SVG('<path d="M2.5 6h2.3L8 3.3v9.4L4.8 10H2.5z" fill="currentColor" stroke="none"/><path d="M10.6 5.6a3.4 3.4 0 0 1 0 4.8"/>', 14),
  mudo: SVG('<path d="M2.5 6h2.3L8 3.3v9.4L4.8 10H2.5z" fill="currentColor" stroke="none"/><path d="M10.5 6l3.5 4M14 6l-3.5 4"/>', 14),
  tela: SVG('<rect x="2" y="3" width="12" height="8.5" rx="1.3"/><path d="M6 14h4"/>', 14),
  fone: SVG('<path d="M3 10V8a5 5 0 0 1 10 0v2"/><rect x="2.4" y="9.6" width="2.8" height="4" rx="1" fill="currentColor" stroke="none"/><rect x="10.8" y="9.6" width="2.8" height="4" rx="1" fill="currentColor" stroke="none"/>', 14),
  ant: SVG('<path d="M7.5 4L3 8l4.5 4V4zM13 4L8.5 8 13 12V4z" fill="currentColor" stroke="none"/>', 18),
  prox: SVG('<path d="M8.5 4L13 8l-4.5 4V4zM3 4l4.5 4L3 12V4z" fill="currentColor" stroke="none"/>', 18),
  play: SVG('<path d="M5 3.2l8 4.8-8 4.8z" fill="currentColor" stroke="none"/>', 18),
  pausa: SVG('<rect x="4" y="3" width="2.8" height="10" rx=".8" fill="currentColor" stroke="none"/><rect x="9.2" y="3" width="2.8" height="10" rx=".8" fill="currentColor" stroke="none"/>', 18),
  nota: SVG('<path d="M6 12V3.5l7-1.5V10.5"/><circle cx="4.5" cy="12" r="1.6" fill="currentColor"/><circle cx="11.5" cy="10.5" r="1.6" fill="currentColor"/>', 20),
};
const chave = (on: boolean, data: string) => `<button class="p-chave ${on ? "on" : ""}" role="switch" aria-checked="${on}" ${data}><i></i></button>`;
function slider(nome: string, valor: number, icone: string, extra = "") {
  return `<div class="p-slider" data-sl="${nome}" style="--v:${valor}%"><span class="p-sl-ic" ${extra}>${icone}</span><input type="range" min="0" max="100" value="${valor}" aria-label="${nome}"></div>`;
}

/* ---------- abrir e fechar ---------- */
let atual: Tipo | null = null;
let aoMudar: () => void = () => {};
export const painelAberto = () => atual;
export function configurarPaineis(mudou: () => void) { aoMudar = mudou; }

function caixa(tipo: Tipo, ancora: DOMRect, largura: number) {
  let el = $("#painel");
  if (!el) { el = document.createElement("div"); el.id = "painel"; document.body.append(el); }
  el.className = `painel p-${tipo}`;
  el.style.width = largura + "px";
  // embaixo do botão, alinhado pela direita dele (como no Mac); a central de notificações fica no canto
  const dir = tipo === "notifs" ? 8 : Math.max(8, innerWidth - ancora.right - 6);
  el.style.right = Math.min(dir, innerWidth - largura - 8) + "px";
  el.style.top = "33px";
  return el;
}
export async function abrirPainel(tipo: Tipo, ancora: DOMRect) {
  if (atual === tipo) return fecharPainel();
  atual = tipo;
  gen++;
  if (tipo === "wifi") await pWifi(ancora);
  else if (tipo === "som") await pSom(ancora);
  else if (tipo === "bat") await pBat(ancora);
  else if (tipo === "central") await pCentral(ancora);
  else await pNotifs(ancora);
  aoMudar();
}
export function fecharPainel() {
  if (!atual) return;
  atual = null;
  gen++;
  $("#painel")?.remove();
  teclado(false);
  aoMudar();
}
let gen = 0;
let comTeclado = false;
function teclado(ligar: boolean) {
  if (comTeclado === ligar) return;
  comTeclado = ligar;
  invoke("menu_teclado", { ligar }).catch(() => {});
}
document.addEventListener("keydown", (e) => { if (e.key === "Escape") fecharPainel(); });

/* ---------- Wi-Fi ---------- */
let redes: Rede[] = [];
let radios: Radios = { wifi: null, bluetooth: null };
let senhaDe: string | null = null;
let conectando: string | null = null;
let erroWifi = "";
async function pWifi(ancora: DOMRect) {
  const g = gen;
  const el = caixa("wifi", ancora, 300);
  const desenhar = () => {
    if (g !== gen) return;
    const ligado = radios.wifi !== false;
    const conectada = redes.find((r) => r.conectada);
    const outras = redes.filter((r) => !r.conectada);
    const linha = (r: Rede) => `<div class="p-rede ${senhaDe === r.nome ? "aberta" : ""}" data-rede="${esc(r.nome)}"><button class="p-item" data-conectar="${esc(r.nome)}"><span class="p-circ ${r.conectada ? "azul" : ""}">${icWifi(r.sinal, 14)}</span><span class="p-t">${esc(r.nome)}</span>${conectando === r.nome ? '<span class="p-gira"></span>' : r.protegida ? `<span class="p-cad">${IC.cadeado}</span>` : ""}${r.conectada ? '<span class="p-sub p-desc" data-desconectar>Desconectar</span>' : ""}</button>${senhaDe === r.nome ? `<form class="p-senha" data-senha="${esc(r.nome)}"><input type="password" placeholder="Senha da rede" autocomplete="off" spellcheck="false"><button type="submit">Conectar</button></form>` : ""}</div>`;
    el.innerHTML = `<div class="p-cab"><b>Wi-Fi</b>${radios.wifi == null ? "" : chave(ligado, 'data-radio="wifi"')}</div>`
      + (ligado ? (conectada ? `<div class="p-sep"></div><div class="p-rot">Rede conectada</div>${linha(conectada)}` : "")
        + `<div class="p-sep"></div><div class="p-rot">${conectada ? "Outras redes" : "Redes disponíveis"}${redes.length ? "" : ' <span class="p-gira"></span>'}</div>`
        + (outras.length ? `<div class="p-lista">${outras.map(linha).join("")}</div>` : redes.length ? '<div class="p-vazio">Nenhuma outra rede por perto</div>' : '<div class="p-vazio">Procurando redes…</div>')
        : '<div class="p-vazio">O Wi-Fi está desligado</div>')
      + (erroWifi ? `<div class="p-erro">${esc(erroWifi)}</div>` : "")
      + `<div class="p-sep"></div><button class="p-item p-link" data-cfg="ms-settings:network-wifi">Configurações de Wi-Fi…</button>`;
    const inp = $<HTMLInputElement>(".p-senha input", el);
    if (inp) setTimeout(() => inp.focus(), 30);
    aoMudar();
  };
  el.onclick = async (e) => {
    const t = e.target as HTMLElement;
    const cfgB = t.closest<HTMLElement>("[data-cfg]");
    if (cfgB) return configuracoes(cfgB.dataset.cfg!)();
    const rd = t.closest<HTMLElement>("[data-radio]");
    if (rd) {
      const ligar = !rd.classList.contains("on");
      await invoke("painel_radio", { tipo: "wifi", ligar }).catch((x) => { erroWifi = String(x); });
      radios = await invoke<Radios>("painel_radios").catch(() => radios);
      if (ligar) { redes = []; desenhar(); await wait(2500); redes = await invoke<Rede[]>("painel_redes", { procurar: true }).catch(() => []); }
      return desenhar();
    }
    if (t.closest("[data-desconectar]")) { await invoke("painel_desconectar").catch(() => {}); await wait(1200); redes = await invoke<Rede[]>("painel_redes", { procurar: false }).catch(() => redes); return desenhar(); }
    if (t.closest(".p-senha")) return;
    const c = t.closest<HTMLElement>("[data-conectar]");
    if (!c) return;
    const r = redes.find((x) => x.nome === c.dataset.conectar);
    if (!r || r.conectada) return;
    erroWifi = "";
    if (r.protegida && !r.salva) { senhaDe = senhaDe === r.nome ? null : r.nome; teclado(!!senhaDe); return desenhar(); }
    await conectar(r.nome, null);
  };
  el.onsubmit = async (e) => {
    e.preventDefault();
    const f = (e.target as HTMLElement).closest<HTMLFormElement>("[data-senha]");
    const senha = $<HTMLInputElement>("input", f!)?.value ?? "";
    if (senha.length < 8) { erroWifi = "A senha do Wi-Fi tem pelo menos 8 caracteres"; return desenhar(); }
    await conectar(f!.dataset.senha!, senha);
  };
  const conectar = async (nome: string, senha: string | null) => {
    conectando = nome; senhaDe = null; teclado(false); desenhar();
    await invoke("painel_conectar", { nome, senha }).catch((x) => { erroWifi = String(x); });
    // dá um tempo para o Windows conectar e confere
    for (let i = 0; i < 8; i++) {
      await wait(1000);
      redes = await invoke<Rede[]>("painel_redes", { procurar: false }).catch(() => redes);
      if (redes.some((x) => x.nome === nome && x.conectada)) break;
    }
    if (!redes.some((x) => x.nome === nome && x.conectada) && !erroWifi) erroWifi = senha ? "Não conectou. Confira a senha e tente de novo." : "Não conectou nessa rede.";
    conectando = null; desenhar();
  };
  senhaDe = null; erroWifi = "";
  radios = await invoke<Radios>("painel_radios").catch(() => radios);
  redes = await invoke<Rede[]>("painel_redes", { procurar: true }).catch(() => []);
  desenhar();
  // a procura nova leva uns segundos: atualiza a lista quando chegar
  await wait(3000);
  if (g === gen && !senhaDe && !conectando) { redes = await invoke<Rede[]>("painel_redes", { procurar: false }).catch(() => redes); desenhar(); }
}

/* ---------- Som ---------- */
let som: Som = { volume: 0, mudo: false, saidas: [] };
let enviarVol = 0;
function ligarSliders(el: HTMLElement) {
  el.querySelectorAll<HTMLElement>(".p-slider").forEach((s) => {
    const inp = $<HTMLInputElement>("input", s);
    inp.oninput = () => {
      const v = +inp.value;
      s.style.setProperty("--v", v + "%");
      if (s.dataset.sl === "Som") {
        som.volume = v; som.mudo = false;
        clearTimeout(enviarVol);
        enviarVol = window.setTimeout(() => invoke("painel_volume", { v }).catch(() => {}), 40);
        $(".p-sl-ic", s).innerHTML = v === 0 ? IC.mudo : IC.som;
      } else if (s.dataset.sl === "Tela") {
        brilho = v;
        clearTimeout(enviarBrilho);
        enviarBrilho = window.setTimeout(() => invoke("painel_definir_brilho", { v }).catch(() => {}), 160);
      }
    };
  });
}
async function pSom(ancora: DOMRect) {
  const g = gen;
  const el = caixa("som", ancora, 300);
  const desenhar = () => {
    if (g !== gen) return;
    const v = som.mudo ? 0 : som.volume;
    el.innerHTML = `<div class="p-cab"><b>Som</b></div>${slider("Som", v, v === 0 ? IC.mudo : IC.som, 'data-mudo title="Sem som"')}`
      + (som.saidas.length ? `<div class="p-sep"></div><div class="p-rot">Saída</div>${som.saidas.map((s) => `<button class="p-item" data-saida="${esc(s.id)}"><span class="p-circ ${s.atual ? "azul" : ""}">${/fone|head|airpods|buds/i.test(s.nome) ? IC.fone : /monitor|display|hdmi|tv/i.test(s.nome) ? IC.tela : IC.som}</span><span class="p-t">${esc(s.nome)}</span></button>`).join("")}` : "")
      + `<div class="p-sep"></div><button class="p-item p-link" data-cfg="ms-settings:sound">Configurações de som…</button>`;
    ligarSliders(el);
    aoMudar();
  };
  el.onclick = async (e) => {
    const t = e.target as HTMLElement;
    const cfgB = t.closest<HTMLElement>("[data-cfg]");
    if (cfgB) return configuracoes(cfgB.dataset.cfg!)();
    if (t.closest("[data-mudo]")) { som.mudo = !som.mudo; await invoke("painel_mudo", { mudo: som.mudo }).catch(() => {}); return desenhar(); }
    const s = t.closest<HTMLElement>("[data-saida]");
    if (s) { await invoke("painel_saida", { id: s.dataset.saida }).catch(() => {}); som = await invoke<Som>("painel_som").catch(() => som); desenhar(); }
  };
  som = await invoke<Som>("painel_som").catch(() => som);
  desenhar();
}

/* ---------- Bateria ---------- */
async function pBat(ancora: DOMRect) {
  const el = caixa("bat", ancora, 280);
  const b = await invoke<Bateria | null>("painel_bateria").catch(() => null);
  const tempo = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);
  el.innerHTML = `<div class="p-cab"><b>Bateria</b><span class="p-grande">${b ? b.pct + "%" : "—"}</span></div>`
    + (b ? `<div class="p-linha">Fonte de energia: <b>${b.tomada ? "Adaptador de energia" : "Bateria"}</b></div>`
      + (b.minutos != null ? `<div class="p-linha">Tempo restante: <b>${tempo(b.minutos)}</b></div>` : b.tomada ? `<div class="p-linha">${b.pct >= 100 ? "Carregada" : "Carregando"}</div>` : "")
      + `<div class="p-linha">Economia de bateria: <b>${b.economia ? "ligada" : "desligada"}</b></div>` : '<div class="p-vazio">Este PC não tem bateria</div>')
    + `<div class="p-sep"></div><button class="p-item p-link" data-cfg="ms-settings:batterysaver">Configurações de bateria…</button>`;
  el.onclick = (e) => { const c = (e.target as HTMLElement).closest<HTMLElement>("[data-cfg]"); if (c) configuracoes(c.dataset.cfg!)(); };
}

/* ---------- Central de Controle ---------- */
let brilho: number | null = null;
let enviarBrilho = 0;
let midia: Midia | null = null;
listen<Midia>("midia", ({ payload }) => {
  midia = payload?.titulo ? { ...payload, capa: payload.capa ?? (midia?.titulo === payload.titulo ? midia.capa : null) } : null;
  if (atual === "central") { const m = $("#painel .p-midia"); if (m) m.outerHTML = htmlMidia(); }
});
function htmlMidia() {
  if (!midia) return `<div class="p-bloco p-midia vazia"><span class="p-capa">${IC.nota}</span><span class="p-mt"><b>Nada tocando</b></span></div>`;
  return `<div class="p-bloco p-midia"><span class="p-capa">${midia.capa ? `<img src="${midia.capa}" alt="">` : IC.nota}</span><span class="p-mt"><b>${esc(midia.titulo)}</b><small>${esc(midia.artista || midia.app)}</small></span><span class="p-ctrl"><button data-mid="anterior" aria-label="Anterior">${IC.ant}</button><button data-mid="tocar" aria-label="Tocar ou pausar">${midia.tocando ? IC.pausa : IC.play}</button><button data-mid="proxima" aria-label="Próxima">${IC.prox}</button></span></div>`;
}
async function pCentral(ancora: DOMRect) {
  const g = gen;
  const el = caixa("central", ancora, 330);
  let rede: Rede | undefined;
  const desenhar = () => {
    if (g !== gen) return;
    const cfg = lerCfg();
    const wifiOn = radios.wifi !== false, btOn = radios.bluetooth === true;
    el.innerHTML = `<div class="p-grade">
      <div class="p-bloco p-conex">
        <div class="p-tile"><button class="p-bola ${wifiOn ? "azul" : ""}" data-radio="wifi" aria-label="Wi-Fi">${icWifi(wifiOn ? 100 : 0, 15)}</button><button class="p-tt" data-abrir="wifi"><b>Wi-Fi</b><small>${wifiOn ? esc(rede?.nome ?? "Ligado") : "Desligado"}</small></button></div>
        <div class="p-tile"><button class="p-bola ${btOn ? "azul" : ""}" data-radio="bluetooth" aria-label="Bluetooth" ${radios.bluetooth == null ? "disabled" : ""}>${IC.bt}</button><span class="p-tt"><b>Bluetooth</b><small>${radios.bluetooth == null ? "Indisponível" : btOn ? "Ligado" : "Desligado"}</small></span></div>
      </div>
      <div class="p-col">
        <button class="p-bloco p-tile p-peq" data-np><span class="p-bola ${cfg.naoPerturbe ? "roxo" : ""}">${IC.lua}</span><span class="p-tt"><b>Não perturbe</b><small>${cfg.naoPerturbe ? "Ligado" : "Desligado"}</small></span></button>
        <button class="p-bloco p-tile p-peq" data-captura><span class="p-bola">${IC.captura}</span><span class="p-tt"><b>Capturar tela</b><small>Win+Shift+S</small></span></button>
      </div>
    </div>`
      + (brilho != null ? `<div class="p-bloco"><div class="p-bt">Tela</div>${slider("Tela", brilho, IC.sol)}</div>` : "")
      + `<div class="p-bloco"><div class="p-bt">Som</div>${slider("Som", som.mudo ? 0 : som.volume, som.mudo || som.volume === 0 ? IC.mudo : IC.som, 'data-mudo')}</div>`
      + htmlMidia();
    ligarSliders(el);
    aoMudar();
  };
  el.onclick = async (e) => {
    const t = e.target as HTMLElement;
    const rd = t.closest<HTMLElement>("[data-radio]");
    if (rd) {
      const tipo = rd.dataset.radio!;
      const ligar = !rd.classList.contains("azul");
      rd.classList.toggle("azul", ligar);
      await invoke("painel_radio", { tipo, ligar }).catch(() => {});
      radios = await invoke<Radios>("painel_radios").catch(() => radios);
      return desenhar();
    }
    if (t.closest("[data-abrir=wifi]")) { atual = null; return abrirPainel("wifi", ancora); }
    if (t.closest("[data-np]")) {
      const c = lerCfg(); c.naoPerturbe = !c.naoPerturbe; gravarCfg(c);
      await emit("cfg", { recarregar: false }).catch(() => {});
      return desenhar();
    }
    if (t.closest("[data-captura]")) { fecharPainel(); await wait(250); return invoke("menu_teclas", { hwnd: 0, combo: "win+shift+s" }).catch(() => {}); }
    if (t.closest("[data-mudo]")) { som.mudo = !som.mudo; await invoke("painel_mudo", { mudo: som.mudo }).catch(() => {}); return desenhar(); }
    const m = t.closest<HTMLElement>("[data-mid]");
    if (m) { await invoke("midia_controle", { acao: m.dataset.mid }).catch(() => {}); }
  };
  if (!midia) midia = await invoke<Midia | null>("midia_atual").catch(() => null);
  desenhar();
  const [r, s, b, rs] = await Promise.all([invoke<Radios>("painel_radios").catch(() => radios), invoke<Som>("painel_som").catch(() => som), invoke<number | null>("painel_brilho").catch(() => null), invoke<Rede[]>("painel_redes", { procurar: false }).catch(() => [] as Rede[])]);
  radios = r; som = s; brilho = b; rede = rs.find((x) => x.conectada);
  desenhar();
}

/* ---------- Central de Notificações (na data e hora) ---------- */
const LIMPO = "jp-notif-limpo";
function quando(ms: number) {
  if (!ms) return "";
  const d = Date.now() - ms;
  if (d < 60_000) return "agora";
  if (d < 3_600_000) return `há ${Math.floor(d / 60_000)} min`;
  const dt = new Date(ms), hoje = new Date();
  const hora = dt.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  if (dt.toDateString() === hoje.toDateString()) return hora;
  const ontem = new Date(hoje); ontem.setDate(hoje.getDate() - 1);
  if (dt.toDateString() === ontem.toDateString()) return "ontem";
  return dt.toLocaleDateString("pt-BR", { day: "numeric", month: "short" });
}
let mesVisto = 0;
function calendario() {
  const hoje = new Date();
  const base = new Date(hoje.getFullYear(), hoje.getMonth() + mesVisto, 1);
  const titulo = base.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const inicio = base.getDay(), dias = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  let cel = "";
  for (let i = 0; i < inicio; i++) cel += "<span></span>";
  for (let d = 1; d <= dias; d++) {
    const eHoje = mesVisto === 0 && d === hoje.getDate();
    cel += `<span class="${eHoje ? "hoje" : ""}">${d}</span>`;
  }
  return `<div class="p-bloco p-cal"><div class="p-cal-cab"><b>${titulo.charAt(0).toUpperCase() + titulo.slice(1)}</b><span><button data-mes="-1" aria-label="Mês anterior">‹</button><button data-mes="0" aria-label="Hoje">●</button><button data-mes="1" aria-label="Próximo mês">›</button></span></div><div class="p-cal-sem">${["D", "S", "T", "Q", "Q", "S", "S"].map((x) => `<span>${x}</span>`).join("")}</div><div class="p-cal-dias">${cel}</div></div>`;
}
async function pNotifs(ancora: DOMRect) {
  const g = gen;
  const el = caixa("notifs", ancora, 356);
  let lista: Notif[] = [];
  /** apps abertos (a pilha deles mostra todas) e se a lista inteira está à mostra */
  const abertos = new Set<string>();
  let tudo = false;
  const MOSTRA = 3;
  const cartao = (n: Notif, extra = "") => `<div class="p-notif ${extra}"><span class="p-nic">${n.icone ? `<img src="${n.icone}" alt="">` : `<i>${esc((n.nome || "?").charAt(0).toUpperCase())}</i>`}</span><span class="p-nt"><span class="p-napp"><b>${esc(n.nome)}</b><small>${esc(quando(n.em))}</small></span><b class="p-ntit">${esc(n.titulo)}</b>${n.texto ? `<span class="p-ntex">${esc(n.texto)}</span>` : ""}</span></div>`;
  const desenhar = () => {
    if (g !== gen) return;
    const limpo = Number(localStorage.getItem(LIMPO) || 0);
    const vis = lista.filter((n) => n.id > limpo);
    // como no Mac: as notificações do mesmo app ficam empilhadas (clicar abre a pilha)
    const grupos: { app: string; itens: Notif[] }[] = [];
    for (const n of vis) {
      const gr = grupos.find((x) => x.app === n.app);
      if (gr) gr.itens.push(n); else grupos.push({ app: n.app, itens: [n] });
    }
    const mostrar = tudo ? grupos : grupos.slice(0, MOSTRA);
    const html = mostrar.map((gr) => {
      const n = gr.itens[0], k = esc(gr.app);
      if (gr.itens.length === 1) return cartao(n);
      if (abertos.has(gr.app)) return `<div class="p-pilha aberta"><div class="p-pcab"><b>${esc(n.nome)}</b><button data-fechar="${k}">Mostrar menos</button></div>${gr.itens.slice(0, 12).map((x) => cartao(x)).join("")}</div>`;
      return `<button class="p-pilha" data-abrir="${k}">${cartao(n)}<span class="p-mais">+${gr.itens.length - 1} de ${esc(n.nome)}</span><i class="p-sombra"></i></button>`;
    }).join("");
    const hoje = new Date();
    el.innerHTML = `<div class="p-data">${esc(hoje.toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }))}</div>`
      + calendario()
      + `<div class="p-cab p-ncab"><b>Notificações</b>${vis.length ? '<button class="p-limpar" data-limpar>Limpar tudo</button>' : ""}</div>`
      + (vis.length ? `<div class="p-nlista">${html}</div>` : '<div class="p-vazio">Sem notificações novas</div>')
      + (grupos.length > MOSTRA ? `<button class="p-vermais" data-tudo>${tudo ? "Ver menos" : `Ver mais (${grupos.length - MOSTRA})`}</button>` : "");
    aoMudar();
  };
  el.onclick = (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-limpar]")) { localStorage.setItem(LIMPO, String(Math.max(0, ...lista.map((n) => n.id)))); abertos.clear(); tudo = false; return desenhar(); }
    const m = t.closest<HTMLElement>("[data-mes]");
    if (m) { mesVisto = m.dataset.mes === "0" ? 0 : mesVisto + Number(m.dataset.mes); return desenhar(); }
    const ab = t.closest<HTMLElement>("[data-abrir]");
    if (ab) { abertos.add(ab.dataset.abrir!); return desenhar(); }
    const fe = t.closest<HTMLElement>("[data-fechar]");
    if (fe) { abertos.delete(fe.dataset.fechar!); return desenhar(); }
    if (t.closest("[data-tudo]")) { tudo = !tudo; return desenhar(); }
  };
  mesVisto = 0;
  desenhar();
  lista = await invoke<Notif[]>("painel_notifs", { n: 40 }).catch(() => []);
  desenhar();
}
