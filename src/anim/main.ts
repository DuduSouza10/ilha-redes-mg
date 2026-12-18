import { listen } from "@tauri-apps/api/event";

/* Animação das janelas no estilo do Mac (efeito "gênio"): a janela escorre para dentro do ícone do dock ao
   minimizar e sai dele ao restaurar. Desenhada em fatias horizontais numa camada transparente por cima de tudo;
   a parte de baixo da janela chega primeiro ao ícone e o resto vem atrás, estreitando como um funil. */

type R = [number, number, number, number];
type Dados = { img: string; janela: R; icone: R; tipo: "min" | "max"; lado?: "baixo" | "esquerda" | "direita" };

const cv = document.getElementById("c") as HTMLCanvasElement;
const g = cv.getContext("2d")!;
const FATIAS = 140;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const limita = (t: number) => Math.max(0, Math.min(1, t));

function medir() {
  const d = devicePixelRatio || 1;
  cv.width = Math.round(innerWidth * d);
  cv.height = Math.round(innerHeight * d);
  g.setTransform(d, 0, 0, d, 0, 0);
}

/** p = 0: janela inteira; p = 1: dentro do ícone. Com o dock embaixo, a janela vai em fatias deitadas
    (a base chega primeiro); com o dock num lado, em fatias em pé (o lado mais perto do dock chega primeiro) */
function quadro(img: HTMLImageElement, J: R, I: R, p: number, lado: Dados["lado"]) {
  g.clearRect(0, 0, innerWidth, innerHeight);
  const emPe = lado === "esquerda" || lado === "direita";
  const pontos: { a: number; l: number; r: number }[] = [];
  for (let i = 0; i <= FATIAS; i++) {
    const v = i / FATIAS; // 0 = topo (ou esquerda) da janela, 1 = base (ou direita)
    const atraso = lado === "esquerda" ? v : 1 - v; // o lado mais perto do dock vai primeiro
    const q = suave(limita(p * 1.75 - atraso * 0.75));
    const lat = suave(limita(p * 1.35 - atraso * 0.35)); // estreita um pouco antes de andar, como o funil do Mac
    if (emPe) pontos.push({ a: lerp(J[0] + v * J[2], I[0] + v * I[2], q), l: lerp(J[1], I[1], lat), r: lerp(J[1] + J[3], I[1] + I[3], lat) });
    else pontos.push({ a: lerp(J[1] + v * J[3], I[1] + v * I[3], q), l: lerp(J[0], I[0], lat), r: lerp(J[0] + J[2], I[0] + I[2], lat) });
  }
  g.globalAlpha = p > 0.85 ? 1 - (p - 0.85) / 0.15 * 0.9 : 1;
  const tam = (emPe ? img.naturalWidth : img.naturalHeight) / FATIAS;
  for (let i = 0; i < FATIAS; i++) {
    const a = pontos[i], b = pontos[i + 1];
    const d = b.a - a.a;
    if (d <= 0.05) continue;
    const l = (a.l + b.l) / 2, r = (a.r + b.r) / 2;
    if (emPe) g.drawImage(img, i * tam, 0, tam + 0.6, img.naturalHeight, a.a, l, d + 0.6, r - l);
    else g.drawImage(img, 0, i * tam, img.naturalWidth, tam + 0.6, l, a.a, r - l, d + 0.6);
  }
  g.globalAlpha = 1;
}

let fila = Promise.resolve();
async function tocar(d: Dados) {
  const img = new Image();
  img.src = d.img;
  try { await img.decode(); } catch { return; }
  medir();
  const dur = d.tipo === "min" ? 460 : 400;
  const t0 = performance.now();
  await new Promise<void>((fim) => {
    const passo = () => {
      const t = limita((performance.now() - t0) / dur);
      quadro(img, d.janela, d.icone, d.tipo === "min" ? t : 1 - t, d.lado);
      if (t < 1) setTimeout(passo, 8);
      else fim();
    };
    passo();
  });
  // um quadro com a janela inteira (ao restaurar) segura até ela aparecer de verdade
  setTimeout(() => g.clearRect(0, 0, innerWidth, innerHeight), d.tipo === "max" ? 140 : 0);
}
listen<Dados>("genie", ({ payload }) => { fila = fila.then(() => tocar(payload)); });
addEventListener("resize", medir);
medir();
