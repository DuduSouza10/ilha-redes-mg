import type { Chave } from "../redes/indicadores";

/* Preferências da ilha. As duas janelas (ilha e configuração) têm a mesma origem,
   então leem e gravam o mesmo localStorage. */

export type Cfg = {
  look: "grafite" | "vidro" | "neon" | "aurora" | "claro";
  acc: string;
  size: "c" | "n" | "g";
  pos: "center" | "left" | "right" | "bottom";
  ease: "suave" | "elastica" | "rapida";
  ativos: Chave[];
  atalho: string;
  alertas: boolean;
  /** minutos entre leituras do Redes */
  intervalo: number;
  configurado: boolean;
  /** como a ilha chama a pessoa */
  apelido: string;
  /** mostrar o que está tocando no Windows */
  player: boolean;
  /** tamanho da ilha (0,8 a 1,3) */
  escala: number;
  /** sensibilidade das barras do visualizer */
  vizSens: number;
  barra: boolean;
  banner: boolean;
  bannerSeg: number;
  /** segundos que a ilha fica aberta sem você mexer, antes de recolher sozinha */
  fechaSeg: number;
  capaGira: boolean;
  /** o que a ilha parada mostra, em rodízio */
  parada: string[];
  /** notch colado no topo ou pílula flutuante */
  forma: "notch" | "pilula";
  /** a ilha "dorme" depois de um tempo sem nada acontecendo */
  dormir: boolean;
  /** visualizer e detalhes com as cores da capa do álbum */
  corAlbum: boolean;
  /** em qual monitor a ilha abre: "principal", o número do monitor ("0", "1"…) ou "todos" */
  monitor: string;
  /** mostra na ilha as notificações dos outros apps do Windows */
  notifs: boolean;
  /** esconde os balões do canto do Windows (as notificações ficam só na ilha) */
  semBalao: boolean;
  /** depois de quantos segundos sem atividade a carinha dorme */
  dormirSeg: number;
  /** estilo dos olhinhos da carinha */
  olhos: "pilula" | "redondos" | "fofos" | "pixel" | "anime" | "piscadinha";
  /** como fica a bolinha do canto */
  bolinha: "maomao" | "anel" | "rosto" | "orbe" | "numero" | "ponto";
  /** onde a bolinha (o Maomao recolhido) fica na tela */
  bolPos: "canto" | "cantoEsq" | "dir" | "esq" | "topo";
  /** os olhinhos seguem o mouse */
  olhosSeguem: boolean;
  /** de quem são os dados que aparecem nos cards: a regional inteira, uma RM, um supervisor ou uma base */
  escopo: { tipo: "geral" | "rm" | "sup" | "base"; nome: string };
  /** largura só do notch fechado, de 0.6 (mais estreito) a 1; painel e cards não mudam */
  largura: number;
  /** segunda bolinha ao lado do notch quando tem música */
  satOn: boolean;
  satEstilo: "anel" | "pilula" | "numero" | "rosto" | "ponto";
  /** o que ela mostra: rodízio ou um indicador fixo */
  satInd: "rodizio" | "sla" | "backlog" | "semmov" | "entregas" | "coletas";
  /** largura da segunda bolinha (1 = normal); mais larga ela vira uma pílula */
  satLarg: number;
  /** dock no estilo do Mac no lugar da barra de tarefas do Windows (que fica escondida) */
  dockOn: boolean;
  /** tamanho dos ícones do dock (px) */
  dockTam: number;
  /** tema do dock: escuro ou claro */
  dockTema: "escuro" | "claro";
  /** a tecla Windows sozinha abre o Launchpad (no lugar do Menu Iniciar) */
  dockTeclaWin: boolean;
  /** reservar a faixa do dock embaixo (as janelas maximizadas param acima dele); desligado, o dock flutua por cima */
  dockReserva: boolean;
  /** ocultar o dock automaticamente: aparece quando o mouse encosta na borda de baixo */
  dockAuto: boolean;
  /** zoom nos ícones ao passar o mouse */
  dockZoom: boolean;
  /** quanto o ícone cresce no zoom (1.2 a 2.2) */
  dockZoomMax: number;
  /** passar o mouse num app aberto mostra as janelas dele */
  dockPrevia: boolean;
  /** borda da tela onde fica o dock */
  dockLado: "baixo" | "esquerda" | "direita";
  /** em que tela fica o dock: "principal", "todas" ou o nome de uma tela */
  dockTela: string;
  /** esconder o dock quando a janela da frente encosta nele (volta pela borda da tela ou quando ela sai) */
  dockIntel: boolean;
  /** quem abre pastas pelo dock e pela barra de menus: o Arquivos (se estiver instalado) ou o Explorador do Windows */
  dockExplorador: "arquivos" | "windows";
  /** não perturbe: nenhuma notificação aparece (nem no canto do Windows, nem na ilha); elas continuam chegando */
  naoPerturbe: boolean;
  /** barra de menus no alto da tela, como no Mac */
  menuOn: boolean;
  /** as janelas maximizadas começam abaixo da barra de menus */
  menuReserva: boolean;
  /** em que tela fica a barra de menus: "principal", "todas" ou o nome de uma tela */
  menuTela: string;
  /** ícones dos apps (os que ficam recolhidos perto do relógio do Windows) na barra de menus */
  menuApps: boolean;
  /** esconder a barra de menus e mostrar quando o mouse encosta no alto da tela */
  menuAuto: boolean;
  /** mantém a extensão do Chrome (Coletor JMS) atualizada sozinha */
  extAuto: boolean;
  /** pasta onde a extensão foi extraída (a que foi carregada no Chrome) */
  extPasta: string;
};

export const PADRAO: Cfg = {
  look: "grafite", acc: "#f5a524", size: "n", pos: "center", ease: "elastica",
  ativos: ["sla", "semmov", "entregas", "backlog", "coletas"],
  atalho: "CommandOrControl+Shift+Space", alertas: true, intervalo: 5, configurado: false, apelido: "", player: true,
  escala: 1, vizSens: 1, barra: true, banner: true, bannerSeg: 9, fechaSeg: 3, capaGira: true, parada: ["hora", "sla", "backlog", "semmov"], forma: "notch", dormir: true, corAlbum: true, monitor: "principal", notifs: true, semBalao: true, dormirSeg: 30, olhos: "pilula", bolinha: "maomao", bolPos: "canto", olhosSeguem: true, escopo: { tipo: "geral", nome: "" }, satOn: true, satEstilo: "anel", satInd: "rodizio", satLarg: 1, largura: 1, extAuto: true, extPasta: "", dockOn: false, dockTema: "escuro", dockTeclaWin: true, dockReserva: false, dockAuto: false, dockTam: 50, dockZoom: true, dockZoomMax: 1.7, dockPrevia: true, dockLado: "baixo", dockTela: "principal", dockIntel: true, dockExplorador: "arquivos", naoPerturbe: false, menuOn: false, menuReserva: true, menuTela: "todas", menuApps: true, menuAuto: false,
};

const CHAVE = "ilha-cfg";
export function lerCfg(): Cfg {
  let c: Cfg;
  try { c = { ...PADRAO, ...JSON.parse(localStorage.getItem(CHAVE) || "{}") }; } catch { c = { ...PADRAO }; }
  // JetPeeky: a bolinha passa a ser a cabeça do Maomao para todo mundo (uma vez; depois vale o que a pessoa escolher)
  if (!localStorage.getItem("jp-maomao")) { c.bolinha = "maomao"; try { localStorage.setItem("jp-maomao", "1"); localStorage.setItem(CHAVE, JSON.stringify(c)); } catch { /* sem armazenamento */ } }
  return c;
}
export function gravarCfg(c: Cfg) { try { localStorage.setItem(CHAVE, JSON.stringify(c)); } catch { /* sem espaço */ } }

export const OLHOS: [Cfg["olhos"], string][] = [["pilula", "Pílula"], ["redondos", "Redondos"], ["fofos", "Felizes"], ["pixel", "Pixel"], ["anime", "Brilhantes"], ["piscadinha", "Piscadinha"]];
export const SATS: [Cfg["satEstilo"], string][] = [["anel", "Anel"], ["pilula", "Pílula"], ["numero", "Só o número"], ["rosto", "Carinha"], ["ponto", "Pontinho"]];
export const SAT_INDS: [Cfg["satInd"], string][] = [["rodizio", "Rodízio"], ["sla", "SLA"], ["backlog", "Backlog"], ["semmov", "Sem mov."], ["entregas", "Entregas"], ["coletas", "Coletas"]];
export const BOLPOS: [Cfg["bolPos"], string][] = [["canto", "Canto inferior direito"], ["cantoEsq", "Canto inferior esquerdo"], ["dir", "Centro direita"], ["esq", "Centro esquerda"], ["topo", "Topo"]];
export const BOLINHAS: [Cfg["bolinha"], string][] = [["maomao", "Maomao"], ["anel", "Anel do SLA"], ["rosto", "Carinha"], ["orbe", "Orbe"], ["numero", "Só o número"], ["ponto", "Pontinho"]];
export const LOOKS: Record<Cfg["look"], string> = { grafite: "Grafite", vidro: "Vidro", neon: "Neon", aurora: "Aurora", claro: "Claro" };
export const ACC = ["#f5a524", "#b8f34a", "#4de8ff", "#ff6bb5", "#b18cff", "#f2f2f2"];
export const EASE: Record<Cfg["ease"], [string, string]> = {
  suave: ["cubic-bezier(.4,0,.2,1)", ".5s"], elastica: ["cubic-bezier(.3,1.45,.4,1)", ".65s"], rapida: ["cubic-bezier(.2,.9,.3,1)", ".3s"],
};
export const ZOOM: Record<Cfg["size"], number> = { c: 0.88, n: 1, g: 1.14 };
export const ATALHOS: [string, string][] = [
  ["CommandOrControl+Shift+Space", "Ctrl + Shift + Espaço"],
  ["Alt+Shift+M", "Alt + Shift + M"],
  ["CommandOrControl+Alt+I", "Ctrl + Alt + I"],
];
export const NOMES: Record<Chave, string> = { sla: "SLA atual", semmov: "Sem movimentação", entregas: "Entregas", backlog: "Backlog geral", coletas: "Coletas pendentes" };
/* cores do sistema da Apple (modo escuro), uma por indicador, como no app Saúde */
export const CORES: Record<Chave, string> = { sla: "#30d158", semmov: "#ff9f0a", entregas: "#0a84ff", backlog: "#bf5af2", coletas: "#ff375f" };
export const SITE = "https://redes-mg.vercel.app";

/* ---------- dock ---------- */
/** um app do dock: o que abre (id) e como casar com as janelas abertas (app) */
export type DockApp = { nome: string; id: string; app: string };
/** altura reservada embaixo da tela para o dock (a barra mais as margens) */
/** o dock só reserva espaço embaixo se a pessoa pedir (e nunca escondido automaticamente): sem reserva, as janelas usam a tela inteira e o dock flutua por cima */
export const dockAltura = (c: Cfg) => (c.dockAuto || !c.dockReserva ? 0 : Math.round((Number(c.dockTam) || 50) + 26));
/** apps fixos no dock, na ordem (guardados à parte); null = ainda não importou os fixados da barra do Windows */
export const lerFixosDock = (): DockApp[] | null => { try { return JSON.parse(localStorage.getItem("jp-dock-fixos") || "null"); } catch { return null; } };
export const gravarFixosDock = (l: DockApp[]) => { try { localStorage.setItem("jp-dock-fixos", JSON.stringify(l)); } catch { /* sem espaço */ } };
/** apps tirados do Launchpad (continuam instalados; só não aparecem na grade) */
export const lerOcultosLp = (): string[] => { try { return JSON.parse(localStorage.getItem("jp-lp-ocultos") || "[]"); } catch { return []; } };
export const gravarOcultosLp = (l: string[]) => { try { localStorage.setItem("jp-lp-ocultos", JSON.stringify(l)); } catch { /* sem espaço */ } };
/** ícones trocados pela pessoa (imagem própria por app), guardados à parte para não pesar as configurações */
export const lerIconesDock = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem("jp-dock-icones") || "{}"); } catch { return {}; } };
export const gravarIconesDock = (m: Record<string, string>) => { try { localStorage.setItem("jp-dock-icones", JSON.stringify(m)); return true; } catch { return false; } };

/* ---------- extensão do Chrome (Coletor JMS) ---------- */
export type ExtStatus = { em: number; local?: string | null; site?: string | null; erro?: string | null; atualizada?: string | null };
export const lerExtStatus = (): ExtStatus | null => { try { return JSON.parse(localStorage.getItem("jp-ext") || "null"); } catch { return null; } };
export const gravarExtStatus = (s: ExtStatus) => { try { localStorage.setItem("jp-ext", JSON.stringify(s)); } catch { /* sem espaço */ } };
/** a < b? (versões 1.2.3) */
export const versaoMenor = (a: string, b: string) => {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
  return false;
};
