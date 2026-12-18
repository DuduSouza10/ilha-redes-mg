import { listen } from "@tauri-apps/api/event";

/* Animação das janelas no estilo do Mac (efeito "gênio"): a janela escorre para dentro do ícone do dock ao
   minimizar e sai dele ao restaurar. Desenhada em fatias horizontais numa camada transparente por cima de tudo;
   a parte de baixo da janela chega primeiro ao ícone e o resto vem atrás, estreitando como um funil. */

type R = [number, number, number, number];
type Dados = { img: string; janela: R; icone: R; tipo: "min" | "max" };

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

/** p = 0: janela inteira; p = 1: dentro do ícone */
function quadro(img: HTMLImageElement, J: R, I: R, p: number) {
  g.clearRect(0, 0, innerWidth, innerHeight);
  const pontos: { y: number; l: number; r: number }[] = [];
  for (let i = 0; i <= FATIAS; i++) {
    const v = i / FATIAS; // 0 = topo da janela, 1 = base (a base vai primeiro)
    const q = suave(limita(p * 1.75 - (1 - v) * 0.75));
    const lado = suave(limita(p * 1.35 - (1 - v) * 0.35)); // estreita um pouco antes de descer, como o funil do Mac
    pontos.push({
      y: lerp(J[1] + v * J[3], I[1] + v * I[3], q),
      l: lerp(J[0], I[0], lado),
      r: lerp(J[0] + J[2], I[0] + I[2], lado),
    });
  }
  g.globalAlpha = p > 0.85 ? 1 - (p - 0.85) / 0.15 * 0.9 : 1;
  const sh = img.naturalHeight / FATIAS;
  for (let i = 0; i < FATIAS; i++) {
    const a = pontos[i], b = pontos[i + 1];
    const h = b.y - a.y;
    if (h <= 0.05) continue;
    const l = (a.l + b.l) / 2, r = (a.r + b.r) / 2;
    g.drawImage(img, 0, i * sh, img.naturalWidth, sh + 0.6, l, a.y, r - l, h + 0.6);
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
      quadro(img, d.janela, d.icone, d.tipo === "min" ? t : 1 - t);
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
