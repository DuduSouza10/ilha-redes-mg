import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";

/* Instalador da Ilha Redes MG: a tela é toda nossa; por baixo ele roda em silêncio o
   instalador padrão (NSIS) que vem embutido, para a desinstalação e a atualização
   automática continuarem funcionando. */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
type Info = { versao: string; instalado: boolean; pacote: boolean };

/* ---------- céu ---------- */
{
  const g = $("#estrelas") as unknown as SVGGElement;
  let h = "";
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 1600, y = Math.random() * 520, r = Math.random() * 1.6 + 0.3;
    h += `<circle cx="${x.toFixed(0)}" cy="${y.toFixed(0)}" r="${r.toFixed(1)}" opacity="${(0.3 + Math.random() * 0.7).toFixed(2)}" style="animation-delay:${(Math.random() * 3).toFixed(2)}s"/>`;
  }
  g.innerHTML = h;
  const camadas = [...document.querySelectorAll<SVGGElement>(".camada")];
  addEventListener("mousemove", (e) => {
    if (RM) return;
    const dx = e.clientX / innerWidth - 0.5, dy = e.clientY / innerHeight - 0.5;
    camadas.forEach((c) => { const p = +(c.dataset.p ?? 0); c.style.transform = `translate(${(-dx * p).toFixed(1)}px,${(-dy * p * 0.4).toFixed(1)}px)`; });
  });
}

/* ---------- ilha ---------- */
const ilha = $("#ilha");
const TAM: Record<string, [number, number, number]> = { a: [200, 40, 20], b: [380, 66, 24], c: [580, 88, 26], p: [500, 66, 24], ok: [340, 54, 27], x: [260, 50, 25] };
function ilhaEm(s: string) {
  const [w, h, r] = TAM[s];
  ilha.dataset.s = s;
  ilha.style.width = w + "px"; ilha.style.height = h + "px"; ilha.style.borderRadius = r + "px";
  document.querySelectorAll<HTMLElement>(".iv").forEach((v) => v.classList.toggle("on", v.dataset.v === s));
}
const pad = (n: number) => String(n).padStart(2, "0");
const relogio = () => { const d = new Date(); $("#hora").textContent = `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
relogio(); setInterval(relogio, 20000);
let demo = 0, demoT = 0;
function demonstrar() {
  const ciclo = ["a", "b", "a", "c"];
  ilhaEm(ciclo[demo++ % ciclo.length]);
  demoT = window.setTimeout(demonstrar, 2600);
}

/* ---------- telas ---------- */
function tela(t: string) { document.querySelectorAll<HTMLElement>(".tela").forEach((s) => s.classList.toggle("on", s.dataset.t === t)); }

$("#bopc").addEventListener("click", () => $("#opcoes").classList.toggle("on"));
$("#bmin").addEventListener("click", () => getCurrentWindow().minimize());
$("#bfec").addEventListener("click", () => getCurrentWindow().close());
$("#bfim").addEventListener("click", () => getCurrentWindow().close());
$("#bsair").addEventListener("click", () => getCurrentWindow().close());
$("#babrir").addEventListener("click", () => invoke("abrir"));
$("#binst").addEventListener("click", instalar);
$("#bnovo").addEventListener("click", instalar);

const ETAPAS: [number, string][] = [[0, "Preparando os arquivos…"], [18, "Copiando a ilha…"], [52, "Criando os atalhos…"], [78, "Registrando no Windows…"], [93, "Finalizando…"]];
const DICAS = [
  "A ilha fica fixa no topo da tela e se abre quando você clica nela.",
  "Use Ctrl + Shift + Espaço para perguntar sem tirar a mão do teclado.",
  "Ela só mostra os indicadores que o seu cargo vê no site do Redes.",
  "Quando sair uma versão nova, a própria ilha avisa e se atualiza.",
];

let pct = 0, alvo = 0, rodando = false;
function pintar() {
  const p = Math.round(pct);
  $("#barra").style.width = pct + "%";
  $("#pct").textContent = p + "%";
  $("#pct2").textContent = String(p);
  $("#etapa").textContent = [...ETAPAS].reverse().find(([m]) => p >= m)![1];
}
function animar() {
  if (!rodando) return;
  // anda sozinho até perto do fim enquanto o instalador trabalha; o resto vem quando ele termina
  alvo = Math.min(alvo + (alvo < 60 ? 0.9 : alvo < 85 ? 0.35 : 0.08), 94);
  pct += (alvo - pct) * 0.18;
  pintar();
  requestAnimationFrame(animar);
}

async function instalar() {
  clearTimeout(demoT);
  const atalho = $<HTMLInputElement>("#oatalho").checked, abrir = $<HTMLInputElement>("#oabrir").checked;
  pct = 0; alvo = 0; rodando = true; pintar();
  tela("inst"); ilhaEm("p"); animar();
  let d = 0; const dicaT = setInterval(() => { $("#dica").textContent = DICAS[++d % DICAS.length]; }, 3800);
  const inicio = Date.now();
  try {
    await invoke("instalar", { atalho });
    await wait(Math.max(0, 2500 - (Date.now() - inicio))); // dá tempo de ver a animação
    rodando = false;
    for (let i = 0; i <= 20; i++) { pct += (100 - pct) * 0.3; pintar(); await wait(30); }
    pct = 100; pintar();
    clearInterval(dicaT);
    ilhaEm("ok"); confete(); tela("fim");
    if (abrir) { await wait(2600); invoke("abrir"); }
  } catch (e) {
    rodando = false; clearInterval(dicaT);
    $("#msgerro").textContent = String(e || "") + " Tente de novo. Se continuar, feche a ilha pelo ícone perto do relógio e rode o instalador outra vez.";
    ilhaEm("x"); tela("erro");
  }
}

function confete() {
  if (RM) return;
  const r = ilha.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const cores = ["#b8f34a", "#4de8ff", "#ff9f43", "#ff6bb5", "#b18cff", "#ffffff"];
  for (let i = 0; i < 70; i++) {
    const p = document.createElement("i"), a = Math.random() * Math.PI * 2, v = 120 + Math.random() * 260, w = 4 + Math.random() * 6;
    p.className = "confete";
    p.style.cssText = `left:${cx}px;top:${cy}px;width:${w}px;height:${w * (0.5 + Math.random())}px;background:${cores[i % cores.length]}`;
    document.body.appendChild(p);
    const dx = Math.cos(a) * v, dy = Math.sin(a) * v * 0.6;
    p.animate([
      { transform: "translate(-50%,-50%) rotate(0)", opacity: 1 },
      { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy + 260}px)) rotate(${Math.random() * 720}deg)`, opacity: 0 },
    ], { duration: 1400 + Math.random() * 900, easing: "cubic-bezier(.15,.7,.35,1)" }).onfinish = () => p.remove();
  }
}

/* ---------- início ---------- */
(async () => {
  let info: Info = { versao: "", instalado: false, pacote: true };
  try { info = await invoke<Info>("info"); } catch { /* fora do app */ }
  document.querySelectorAll(".ver").forEach((e) => (e.textContent = info.versao ? "v" + info.versao : "—"));
  if (info.instalado) $("#tinst").textContent = "Atualizar a ilha";
  ilhaEm("a");
  demoT = window.setTimeout(demonstrar, 1600);
})();
