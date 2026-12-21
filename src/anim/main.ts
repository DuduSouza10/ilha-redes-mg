import { listen, emit } from "@tauri-apps/api/event";
import { getCurrentWindow as janelaAtual } from "@tauri-apps/api/window";
const EU = janelaAtual().label;

/* Animação das janelas no estilo do Mac (efeito "gênio"): a janela escorre para dentro do ícone do dock ao
   minimizar e sai dele ao restaurar. Desenhada em fatias numa camada transparente por cima de tudo; o lado da
   janela mais perto do dock chega primeiro ao ícone e o resto vem atrás, estreitando como um funil.
   Para não engasgar: a foto vira uma imagem pronta para a placa de vídeo antes de começar, cada quadro é
   desenhado no ritmo da tela (requestAnimationFrame) e só a parte que mudou é apagada. Quando o primeiro
   quadro está na tela, avisa o dock ("genie-pronto"): só então a janela de verdade é minimizada. */

type R = [number, number, number, number];
type Dados = { img: string; janela: R; icone: R; tipo: "min" | "max"; lado?: "baixo" | "esquerda" | "direita"; id?: number };

const cv = document.getElementById("c") as HTMLCanvasElement;
const g = cv.getContext("2d", { desynchronized: true, alpha: true })!;
const FATIAS = 96;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const suave = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const limita = (t: number) => Math.max(0, Math.min(1, t));
const quadroTela = () => new Promise<number>((r) => requestAnimationFrame(r));

function medir() {
  const d = devicePixelRatio || 1;
  const w = Math.round(innerWidth * d), h = Math.round(innerHeight * d);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
  g.setTransform(d, 0, 0, d, 0, 0);
  g.imageSmoothingQuality = "low";
}

/** retângulo desenhado no quadro anterior (só ele é apagado no próximo) */
let sujo: R | null = null;
function apagar() {
  if (sujo) g.clearRect(sujo[0] - 2, sujo[1] - 2, sujo[2] + 4, sujo[3] + 4);
  sujo = null;
}

/** p = 0: janela inteira; p = 1: dentro do ícone. Com o dock embaixo, a janela vai em fatias deitadas
    (a base chega primeiro); com o dock num lado, em fatias em pé (o lado mais perto do dock chega primeiro) */
const pts = new Float64Array((FATIAS + 1) * 3);
function quadro(img: ImageBitmap, J: R, I: R, p: number, lado: Dados["lado"]) {
  apagar();
  const emPe = lado === "esquerda" || lado === "direita";
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i <= FATIAS; i++) {
    const v = i / FATIAS; // 0 = topo (ou esquerda) da janela, 1 = base (ou direita)
    const atraso = lado === "esquerda" ? v : 1 - v; // o lado mais perto do dock vai primeiro
    const q = suave(limita(p * 1.75 - atraso * 0.75));
    const lat = suave(limita(p * 1.35 - atraso * 0.35)); // estreita um pouco antes de andar, como o funil do Mac
    const a = emPe ? lerp(J[0] + v * J[2], I[0] + v * I[2], q) : lerp(J[1] + v * J[3], I[1] + v * I[3], q);
    const l = emPe ? lerp(J[1], I[1], lat) : lerp(J[0], I[0], lat);
    const r = emPe ? lerp(J[1] + J[3], I[1] + I[3], lat) : lerp(J[0] + J[2], I[0] + I[2], lat);
    pts[i * 3] = a; pts[i * 3 + 1] = l; pts[i * 3 + 2] = r;
    if (emPe) { x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, l); y1 = Math.max(y1, r); }
    else { y0 = Math.min(y0, a); y1 = Math.max(y1, a); x0 = Math.min(x0, l); x1 = Math.max(x1, r); }
  }
  g.globalAlpha = p > 0.85 ? 1 - (p - 0.85) / 0.15 * 0.9 : 1;
  const tam = (emPe ? img.width : img.height) / FATIAS;
  for (let i = 0; i < FATIAS; i++) {
    const a = pts[i * 3], b = pts[(i + 1) * 3];
    const d = b - a;
    if (d <= 0.05) continue;
    const l = (pts[i * 3 + 1] + pts[(i + 1) * 3 + 1]) / 2, r = (pts[i * 3 + 2] + pts[(i + 1) * 3 + 2]) / 2;
    if (emPe) g.drawImage(img, i * tam, 0, tam + 0.6, img.height, a, l, d + 0.6, r - l);
    else g.drawImage(img, 0, i * tam, img.width, tam + 0.6, l, a, r - l, d + 0.6);
  }
  g.globalAlpha = 1;
  sujo = [x0, y0, x1 - x0, y1 - y0];
}

/** a foto pronta para desenhar, já no tamanho da janela na tela (não precisa reduzir a cada quadro) */
async function preparar(d: Dados): Promise<ImageBitmap | null> {
  const k = devicePixelRatio || 1;
  const w = Math.max(1, Math.round(Math.min(d.janela[2] * k, 1600)));
  const h = Math.max(1, Math.round(w * d.janela[3] / Math.max(1, d.janela[2])));
  const op: ImageBitmapOptions = { resizeWidth: w, resizeHeight: h, resizeQuality: "medium" };
  try {
    return await createImageBitmap(await (await fetch(d.img)).blob(), op);
  } catch {
    // formato que o caminho rápido não lê: passa por uma imagem comum antes
    try {
      const img = new Image();
      img.src = d.img;
      await img.decode();
      return await createImageBitmap(img, op);
    } catch {
      return null;
    }
  }
}

let fila = Promise.resolve();
async function tocar(d: Dados) {
  const img = await preparar(d);
  if (!img) { emit("genie-pronto", d.id ?? 0).catch(() => {}); return; }
  medir();
  const dur = d.tipo === "min" ? 480 : 420;
  // primeiro quadro na tela: o dock já pode minimizar a janela de verdade
  quadro(img, d.janela, d.icone, d.tipo === "min" ? 0 : 1, d.lado);
  await quadroTela();
  emit("genie-pronto", d.id ?? 0).catch(() => {});
  const t0 = performance.now();
  for (;;) {
    const agora = await quadroTela();
    const t = limita((agora - t0) / dur);
    quadro(img, d.janela, d.icone, d.tipo === "min" ? t : 1 - t, d.lado);
    if (t >= 1) break;
  }
  // um quadro com a janela inteira (ao restaurar) segura até ela aparecer de verdade
  if (d.tipo === "max") await new Promise((r) => setTimeout(r, 120));
  apagar();
  img.close();
}
listen<Dados & { para?: string }>("genie", ({ payload }) => {
  // só a camada da tela certa anima (as das outras telas também recebem o aviso)
  if (payload.para && payload.para !== EU) return; fila = fila.then(() => tocar(payload)); });
addEventListener("resize", medir);
medir();
