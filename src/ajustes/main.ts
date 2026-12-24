import "@fontsource-variable/inter";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { emit, emitTo, listen } from "@tauri-apps/api/event";
import { availableMonitors, primaryMonitor, type Monitor } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { openUrl } from "@tauri-apps/plugin-opener";
import { eu, perfilGuardado, pode } from "../redes/cliente";
import type { Perfil } from "../redes/site/types";
import type { Chave } from "../redes/indicadores";
import { lerCfg, gravarCfg, PADRAO, ACC, ATALHOS, NOMES, LOOKS, SITE, OLHOS, BOLINHAS, BOLPOS, SATS, SAT_INDS, lerExtStatus, gravarFixosDock, gravarIconesDock, gravarOcultosLp, type DockApp, type Cfg } from "../comum/config";

import { modoConta, temGuardadasDoPc, usarDaConta, usarDestePc } from "../comum/conta";

/* Janela de configurações: cada mudança é salva na hora e avisada à ilha, que se ajusta sozinha. */

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const SV = (d: string) => `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;

const SECOES: [string, string, string][] = [
  ["geral", "Geral", SV('<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>')],
  ["aparencia", "Aparência", SV('<circle cx="8" cy="8" r="5.8"/><circle cx="6" cy="6.3" r=".8" fill="currentColor"/><circle cx="9.6" cy="5.8" r=".8" fill="currentColor"/><circle cx="10.6" cy="9.2" r=".8" fill="currentColor"/>')],
  ["dock", "Dock", SV('<rect x="1.5" y="9.5" width="13" height="4.5" rx="1.6"/><rect x="3.6" y="10.9" width="2" height="1.8" rx=".5" fill="currentColor"/><rect x="7" y="10.9" width="2" height="1.8" rx=".5" fill="currentColor"/><rect x="10.4" y="10.9" width="2" height="1.8" rx=".5" fill="currentColor"/><path d="M5 2.5h6M8 2.5v4.5M6 5l2 2 2-2"/>')],
  ["widgets", "Widgets", SV('<rect x="2" y="2" width="5" height="5" rx="1.3"/><rect x="9" y="2" width="5" height="5" rx="1.3"/><rect x="2" y="9" width="5" height="5" rx="1.3"/><rect x="9" y="9" width="5" height="5" rx="1.3"/>')],
  ["player", "Player", SV('<path d="M6 12V3.5l7-1.5V10.5"/><circle cx="4.5" cy="12" r="1.8"/><circle cx="11.5" cy="10.5" r="1.8"/>')],
  ["conta", "Conta", SV('<circle cx="8" cy="5.5" r="2.8"/><path d="M2.8 13.5a5.2 5.2 0 0 1 10.4 0"/>')],
  ["sobre", "Sobre", SV('<circle cx="8" cy="8" r="5.8"/><path d="M8 7.3v3.6M8 5.2v.1"/>')],
  ["ajuda", "Como usar", SV('<circle cx="8" cy="8" r="5.8"/><path d="M6.4 6.3a1.7 1.7 0 0 1 3.2.7c0 1.2-1.6 1.4-1.6 2.5M8 11.4v.1"/>')],
];
const CHS: Chave[] = ["sla", "semmov", "entregas", "backlog", "coletas"];
const PARADA: [string, string][] = [["hora", "Relógio"], ["sla", "SLA"], ["backlog", "Backlog"], ["semmov", "Parados"]];

let cfg: Cfg = lerCfg();
let sec = "geral", perfil: Perfil | null = null, auto: boolean | null = null, versao = "";
let mons: Monitor[] = [], primNome = "";

async function salvar(recarregar = false) {
  gravarCfg(cfg);
  document.documentElement.style.setProperty("--acc", cfg.acc);
  try { await emit("cfg", { recarregar }); } catch { /* ilha fechada */ }
}

/* ---------- peças das linhas ---------- */
const lin = (t: string, d: string, ctl: string, extra = "") => `<div class="lin ${extra}"><div class="tx"><b>${t}</b>${d ? `<small>${d}</small>` : ""}</div>${ctl}</div>`;
const sw = (k: keyof Cfg, t: string, d = "") => lin(t, d, `<button class="sw" role="switch" aria-checked="${!!cfg[k]}" data-sw="${k}" aria-label="${esc(t)}"></button>`);
const sl = (k: keyof Cfg, t: string, d: string, min: number, max: number, passo: number, f: (v: number) => string) => {
  const v = Number(cfg[k]); const p = ((v - min) / (max - min)) * 100;
  return lin(t, d, `<span class="sl"><input type="range" min="${min}" max="${max}" step="${passo}" value="${v}" data-sl="${k}" style="--p:${p}%" aria-label="${esc(t)}"><output>${f(v)}</output></span>`);
};
/* até 4 opções: controle segmentado; mais que isso: menu suspenso, como nos Ajustes do Mac */
const seg = (k: keyof Cfg, t: string, d: string, ops: [string, string][]) => ops.length > 4
  ? lin(t, d, `<span class="pop"><select data-sel="${k}" aria-label="${esc(t)}">${ops.map(([v, n]) => `<option value="${esc(v)}" ${String(cfg[k]) === v ? "selected" : ""}>${n}</option>`).join("")}</select></span>`)
  : lin(t, d, `<span class="seg">${ops.map(([v, n]) => `<button class="${String(cfg[k]) === v ? "on" : ""}" data-seg="${k}:${v}">${n}</button>`).join("")}</span>`);
const FMTS: Record<string, (v: number) => string> = {
  escala: (v) => Math.round(v * 100) + "%",
  largura: (v) => Math.round(v * 100) + "%",
  satLarg: (v) => Math.round(v * 100) + "%",
  vizSens: (v) => v.toFixed(1).replace(".", ","),
  bannerSeg: (v) => v + " s",
  fechaSeg: (v) => v + " s",
  intervalo: (v) => v + " min",
  dockTam: (v) => v + " px",
  dockZoomMax: (v) => "×" + v.toFixed(1).replace(".", ","),
  dormirSeg: (v) => (v < 60 ? v + " s" : Math.floor(v / 60) + " min" + (v % 60 ? " " + (v % 60) + " s" : "")),
};

/* ---------- seções ---------- */
function geral() {
  return `<div class="grupo">Você</div>
  ${lin("Como a ilha te chama", "Aparece na ilha e nas saudações", `<input type="text" id="apelido" maxlength="24" value="${esc(cfg.apelido)}" placeholder="${esc(perfil?.nome?.split(" ")[0] ?? "")}">`)}
  <div class="grupo">Sistema</div>
  ${lin("Iniciar com o Windows", "A ilha abre sozinha quando você liga o computador", `<button class="sw" role="switch" aria-checked="${!!auto}" data-auto aria-label="Iniciar com o Windows"></button>`)}
  ${seg("atalho", "Atalho para perguntar", "Abre a ilha pronta para digitar", ATALHOS.map(([v, n]) => [v, n.replace(/ \+ /g, "+")]))}
  ${sl("intervalo", "Atualizar indicadores a cada", "Quanto menor, mais leituras no Redes", 2, 30, 1, FMTS.intervalo)}
  ${sl("fechaSeg", "Recolher sozinha depois de", "Quanto tempo a ilha fica aberta sem você mexer (com o mouse em cima ela espera)", 2, 15, 1, FMTS.fechaSeg)}
  <div class="grupo">Alertas</div>
  ${sw("alertas", "Alertas na ilha", "Avisa quando o SLA cai abaixo da meta e quando o backlog de 7 dias sobe")}
  <div class="grupo">Notificações do Windows</div>
  ${sw("notifs", "Mostrar na ilha", "WhatsApp, Teams, Outlook e os outros apps aparecem no notch, com o ícone de quem mandou")}
  ${lin("Só na ilha", "Esconde os balões do canto do Windows. As notificações continuam chegando aqui e na central do Windows; desligando, tudo volta como era", `<button class="sw" role="switch" aria-checked="${cfg.semBalao}" data-sw="semBalao" aria-label="Só na ilha"></button>`, cfg.notifs ? "" : "off")}
  ${lin("Ajustes do Windows", "Notificações de cada app e o Não incomodar", `<button class="bt" data-acao="naoincomodar">Abrir</button>`)}`;
}
function aparencia() {
  return `<div class="grupo">Ilha</div>
  ${seg("forma", "Formato", "Notch colado no topo da tela ou pílula flutuante", [["notch", "Notch"], ["pilula", "Pílula"]])}
  ${seg("look", "Estilo", "", (Object.keys(LOOKS) as Cfg["look"][]).map((k) => [k, LOOKS[k]]))}
  ${sw("olhosSeguem", "Olhinhos seguem o mouse", "A carinha olha para onde o mouse está, em qualquer lugar da tela")}
  ${seg("bolinha", "Bolinha", "Como a ilha fica no canto depois de dois cliques", BOLINHAS.map(([v, n]) => [v, n]))}
  ${seg("bolPos", "Onde a bolinha fica", "Lugar da tela em que o Maomao fica recolhido", BOLPOS.map(([v, n]) => [v, n]))}
  ${sw("satOn", "Segunda bolinha com música", "Com música tocando, os indicadores aparecem numa bolinha separada ao lado do notch")}
  ${seg("satEstilo", "Estilo da segunda bolinha", "", SATS.map(([v, n]) => [v, n]))}
  ${sl("satLarg", "Largura da segunda bolinha", "Mais larga, ela vira pílula e mostra mais: o nome do indicador, depois a meta e quantas bases estão abaixo", 0.7, 4, 0.1, FMTS.satLarg)}
  ${seg("satInd", "O que ela mostra", "Rodízio passa pelos indicadores escolhidos em Widgets", SAT_INDS.map(([v, n]) => [v, n]))}
  ${lin("Cor de destaque", "Usada nos detalhes, gráficos e no visualizer", `<span class="cores">${ACC.map((c) => `<button class="${cfg.acc === c ? "on" : ""}" data-cor="${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}</span>`)}
  ${sl("escala", "Tamanho", "Do compacto ao grande", 0.8, 1.3, 0.05, FMTS.escala)}
  ${sl("largura", "Largura do notch", "Deixa só o notch fechado mais estreito; o painel e os cards não mudam", 0.6, 1, 0.05, FMTS.largura)}
  <div class="grupo">Monitor</div>
  ${seg("monitor", "Abrir em", mons.length > 1 ? "Escolha a tela da ilha, ou abra uma em cada monitor" : "Só um monitor conectado agora", [["principal", "Principal"], ...mons.map((m, i): [string, string] => [String(i), `Monitor ${i + 1}${m.name === primNome ? " ★" : ""}`]), ...(mons.length > 1 ? [["todos", "Todos"] as [string, string]] : [])])}
  <div class="grupo">Posição e movimento</div>
  ${seg("pos", "Posição na tela", "Dois cliques na ilha a transformam numa bolinha no canto", [["center", "Centro"], ["left", "Esquerda"], ["right", "Direita"], ["bottom", "Embaixo"]])}
  ${seg("ease", "Animação", "", [["suave", "Suave"], ["elastica", "Elástica"], ["rapida", "Rápida"]])}`;
}
function dock() {
  return `<div class="grupo">Dock</div>
  ${sw("dockOn", "Dock no lugar da barra de tarefas", "A barra do Windows fica escondida o tempo todo e o dock fica no lugar dela, como no Mac. Desligando, a barra volta.")}
  ${sw("dockIntel", "Esconder quando uma janela encostar", "Uma janela maximizada (ou que chega no dock) faz ele sair do caminho; ele volta quando o mouse encosta na borda da tela ou quando a janela sai de perto")}
  ${seg("dockExplorador", "Abrir pastas no", "O primeiro ícone do dock, a pilha de Downloads, a Lixeira e as pastas da barra de menus. O Arquivos só vale se estiver instalado neste PC", [["arquivos", "Arquivos"], ["windows", "Explorador do Windows"]])}
  ${seg("dockLado", "Posição na tela", "Em que borda da tela o dock fica", [["esquerda", "Esquerda"], ["baixo", "Embaixo"], ["direita", "Direita"]])}
  ${seg("dockTela", "Mostrar o dock em", mons.length > 1 ? "Na tela principal, numa tela escolhida ou em todas as telas (um dock em cada)" : "Só uma tela conectada agora", [["principal", "Principal"], ...(mons.length > 1 ? mons.map((m, i): [string, string] => [m.name || String(i), `Monitor ${i + 1}${m.name === primNome ? " ★" : ""}`]) : []), ...(mons.length > 1 ? [["todas", "Todas as telas"] as [string, string]] : [])])}
  ${seg("dockTema", "Tema", "Do dock, dos menus dele e do Launchpad", [["escuro", "Escuro"], ["claro", "Claro"]])}
  ${sw("dockTeclaWin", "Tecla Windows abre o Launchpad", "Apertada sozinha, abre (e fecha) o Launchpad no lugar do Menu Iniciar. Atalhos como Win+E e Win+D continuam iguais")}
  ${sw("dockReserva", "Janelas param acima do dock", "Ligado, as janelas maximizadas param antes do dock (fica uma faixa livre para ele). Desligado, elas vão até o fim da tela e o dock flutua por cima")}
  ${sw("dockAuto", "Ocultar e mostrar o dock automaticamente", "O dock some e aparece quando o mouse encosta na borda da tela onde ele fica; as janelas maximizadas usam a tela inteira")}
  <div class="grupo">Aparência</div>
  ${sl("dockTam", "Tamanho do dock", "Também dá para arrastar a linha do meio do dock", 36, 80, 2, FMTS.dockTam)}
  ${sw("dockZoom", "Aumentar os ícones perto do mouse", "Os ícones crescem quando o mouse passa por cima")}
  ${sl("dockZoomMax", "Tamanho no zoom", "Quanto o ícone cresce", 1.2, 2.2, 0.1, FMTS.dockZoomMax)}
  ${sw("dockPrevia", "Mostrar as janelas ao passar o mouse", "Parando o mouse num app aberto, aparecem as janelas dele em miniatura: clique para ir até uma ou feche pelo ×")}
  <div class="grupo">Apps e ícones</div>
  ${lin("Apps fixos", "Voltar para os mesmos apps fixados na barra de tarefas do Windows", `<button class="bt" data-acao="dockfixos">Refazer</button>`)}
  ${lin("Ícones trocados", "Voltar todos os ícones para os originais", `<button class="bt" data-acao="dockicones">Voltar</button>`)}
  ${lin("Apps tirados do Launchpad", "Mostrar de novo todos os apps que você tirou do Launchpad", `<button class="bt" data-acao="lpocultos">Mostrar todos</button>`)}
  <div class="grupo">Barra de menus</div>
  ${sw("menuOn", "Barra de menus no alto da tela", "Como a do Mac: o menu do JetPeeky (sobre o PC, suspender, reiniciar, desligar), o nome do app da frente e os menus dele, e à direita bateria, Wi-Fi, som, busca, data e hora. O notch do JetPeeky fica por cima dela")}
  ${seg("menuTela", "Mostrar a barra em", mons.length > 1 ? "Na tela principal, numa tela escolhida ou em todas as telas" : "Só uma tela conectada agora", [["principal", "Principal"], ...(mons.length > 1 ? mons.map((m, i): [string, string] => [m.name || String(i), `Monitor ${i + 1}${m.name === primNome ? " ★" : ""}`]) : []), ...(mons.length > 1 ? [["todas", "Todas as telas"] as [string, string]] : [])])}
  ${sw("menuApps", "Ícones dos apps na barra", "Os ícones que o Windows deixa recolhidos perto do relógio ficam à direita na barra. Clique, clique duplo e botão direito funcionam como lá")}
  ${sw("menuReserva", "Janelas começam abaixo da barra", "Ligado, as janelas maximizadas ficam abaixo da barra de menus. Desligado, a barra fica por cima delas")}
  <p class="nota">Apps com os menus clássicos do Windows (Arquivo, Editar…) mostram os menus de verdade deles na barra. Nos outros, a barra mostra menus padrão que mandam os atalhos de teclado para o app (Ctrl+Z, Ctrl+C, F11…).</p>
  <p class="nota">No dock: botão direito num ícone para manter no dock, remover, trocar o ícone ou fechar. Arraste os fixos para mudar a ordem. Botão direito no dock: Menu Iniciar, Wi-Fi e som, notificações. No Launchpad, botão direito num app para mantê-lo no dock ou tirá-lo da grade; segurando o clique, os ícones tremem e mostram o × para tirar.</p>
  <p class="nota">Os apps fixos do dock ficam salvos neste PC. O resto fica na sua conta do Redes e vale nos seus outros PCs, a não ser que você escolha “Só deste PC” em Conta.</p>`;
}
function widgets() {
  const ind = CHS.map((k) => { const ok = pode(perfil, k); return `<button class="tag ${ok && cfg.ativos.includes(k) ? "on" : ""}" data-ind="${k}" ${ok ? "" : "disabled title=\"Seu cargo não tem acesso\""}>${NOMES[k]}</button>`; }).join("");
  const par = PARADA.map(([k, n]) => `<button class="tag ${cfg.parada.includes(k) ? "on" : ""}" data-par="${k}">${n}</button>`).join("");
  return `<div class="grupo">Indicadores do Redes</div>
  <div class="lin" style="display:block"><div class="tx"><b>Mostrar na ilha</b><small>Só aparecem os que o seu cargo pode ver no site</small></div><div class="tags">${ind}</div></div>
  <div class="grupo">Ilha parada</div>
  ${sw("dormir", "Carinha dormindo", "Sem nada acontecendo, a ilha fecha os olhos; passe o mouse para acordar")}
  ${sl("dormirSeg", "Dormir depois de", "Tempo sem atividade até os olhinhos fecharem", 10, 300, 5, FMTS.dormirSeg)}
  <div class="lin" style="display:block"><div class="tx"><b>Informações em rodízio</b><small>O que passa no lado direito da ilha recolhida</small></div><div class="tags">${par}</div></div>`;
}
function player() {
  const off = cfg.player ? "" : "off";
  return `<div class="grupo">Player</div>
  ${sw("player", "Media player", "Mostra o que está tocando no Windows: Spotify, YouTube, qualquer player")}
  ${lin("Cores da capa do álbum", "O visualizer, a barra e a linha ondulada pegam as cores da música", `<button class="sw" role="switch" aria-checked="${cfg.corAlbum}" data-sw="corAlbum" aria-label="Cores da capa"></button>`, cfg.player ? "" : "off")}
  <div class="grupo">Detalhes</div>
  ${lin("Barra de progresso", "Linha do tempo com minuto e segundo", `<button class="sw" role="switch" aria-checked="${cfg.barra}" data-sw="barra" aria-label="Barra de progresso"></button>`, off)}
  ${lin("Banner ao trocar de música", "A ilha abre sozinha mostrando a capa e os controles", `<button class="sw" role="switch" aria-checked="${cfg.banner}" data-sw="banner" aria-label="Banner"></button>`, off)}
  <div class="${off}">${sl("vizSens", "Sensibilidade do visualizer", "Aumente se as barras ficarem baixas com o volume baixo", 0.5, 3, 0.1, FMTS.vizSens)}</div>
  ${lin("Capa girando na bolinha", "Quando a ilha está minimizada e tem música tocando", `<button class="sw" role="switch" aria-checked="${cfg.capaGira}" data-sw="capaGira" aria-label="Capa girando"></button>`, off)}`;
}
let prefsErro = "", prefsOcupado = false;
function conta() {
  const modo = modoConta();
  return `<div class="grupo">Redes MG</div>
  <div class="lin"><div class="tx"><b>${esc(perfil?.nome ?? "Sem conta")}</b><small>@${esc(perfil?.usuario ?? "")} · ${esc((perfil?.cargos?.length ? perfil.cargos : [perfil?.cargo ?? ""]).join(", "))}</small></div><button class="bt" data-acao="site">Abrir o site</button></div>
  <div class="grupo">Configurações neste PC</div>
  ${lin("Quais usar aqui", modo === "pc" ? "Este PC tem as suas próprias configurações. As da sua conta continuam guardadas, e você pode voltar para elas quando quiser" : modo === "conta" ? "Este PC usa as da sua conta: o que você muda aqui vale nos outros PCs, e o que muda neles vale aqui" : "Você ainda não escolheu neste PC", `<span class="seg"><button class="${modo === "conta" ? "on" : ""}" data-acao="prefsconta" ${prefsOcupado ? "disabled" : ""}>Da minha conta</button><button class="${modo === "pc" ? "on" : ""}" data-acao="prefspc" ${prefsOcupado ? "disabled" : ""}>Só deste PC</button></span>`)}
  ${prefsErro ? `<p class="nota" style="color:#ff8a80">${esc(prefsErro)}</p>` : ""}
  <p class="nota">${modo === "pc" ? "Ao voltar para as da conta, as deste PC ficam guardadas para você poder trocar de novo." : modo === "conta" ? (temGuardadasDoPc() ? "Você tem configurações só deste PC guardadas: escolhendo “Só deste PC”, elas voltam." : "Escolhendo “Só deste PC”, ele começa com as configurações de agora e para de acompanhar a conta.") : ""} Vale para aparência, widgets, player, dock, barra de menus, ícones trocados e Launchpad. A tela onde cada coisa aparece e os apps fixos do dock são sempre de cada PC.</p>
  <div class="grupo">Sessão</div>
  ${lin("Sair da conta", "A ilha some até você entrar de novo", `<button class="bt perigo" data-acao="sair">Sair</button>`)}`;
}
function sobre() {
  return `<div class="sobre"><span class="pill"><i></i></span><div><b style="font-size:16px">JetPeeky</b><br><small style="color:var(--mu)">Versão ${esc(versao)} · Developed by: Eduardo Rodrigues</small></div></div>
  ${lin("Atualizações", "Procura versões novas ao abrir e a cada 30 minutos, em segundo plano", `<button class="bt acc" data-acao="atualizar">Verificar agora</button>`)}
  ${lin("Restaurar configurações", modoConta() === "conta" ? "Volta aparência, widgets e player ao padrão, neste e nos outros PCs que usam as da sua conta" : "Volta aparência, widgets e player ao padrão neste PC", `<button class="bt" data-acao="padrao">Restaurar</button>`)}
  ${extensao()}`;
}
/* extensão do Chrome (Coletor JMS): o JetPeeky baixa a versão nova do site e copia por cima da pasta */
let extProcurando = false;
function extensao() {
  const st = lerExtStatus();
  const quando = st?.em ? new Date(st.em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
  const situacao = st?.erro ? `<span style="color:#ff453a">${esc(st.erro)}</span>`
    : st?.local ? `Na pasta: ${esc(st.local)}${st.site ? ` · no site: ${esc(st.site)}` : ""}${quando ? ` · conferido em ${esc(quando)}` : ""}`
    : "Ainda não conferida";
  const off = cfg.extAuto ? "" : "off";
  return `<div class="grupo">Extensão do Chrome</div>
  ${sw("extAuto", "Manter a extensão atualizada", "Quando sai versão nova da extensão Coletor JMS, o JetPeeky baixa e troca os arquivos na pasta dela, e a extensão se recarrega sozinha no Chrome (da versão 1.37 em diante)")}
  ${lin("Pasta da extensão", cfg.extPasta ? esc(cfg.extPasta) : "A pasta redes-mg-coletor que foi carregada no Chrome", `<span style="display:flex;gap:6px"><button class="bt" data-acao="extprocurar">${extProcurando ? "Procurando…" : "Procurar"}</button><button class="bt" data-acao="extescolher">Escolher…</button></span>`, off)}
  ${lin("Situação", situacao, `<button class="bt acc" data-acao="extagora">Atualizar agora</button>`, off)}`;
}
function ajuda() {
  const d = (k: string, t: string) => `<div class="lin dica"><kbd>${k}</kbd><div class="tx"><b>${t}</b></div></div>`;
  const at = ATALHOS.find((a) => a[0] === cfg.atalho)?.[1] ?? cfg.atalho;
  return `<div class="grupo">Atalhos</div>
  ${d("Clique", "Abre a ilha para perguntar")}${d("Rolar para baixo", "Com o mouse no notch, abre a tela inicial")}${d(at, "Abre a ilha de qualquer lugar")}${d("2 cliques", "Vira uma bolinha no canto inferior direito; um clique traz de volta")}${d("Esc", "Recolhe a ilha")}${d("Alt + ←", "Volta para a tela anterior do painel")}
  <div class="grupo">Perguntas que funcionam</div>
  ${["Resumo dos indicadores", "SLA por RM / por supervisor", "Sem movimentação em Contagem", "Backlog acima de 5 dias", "Status do pacote JT…", "O que está tocando? · pausa · próxima", "Me lembra de revisar o backlog em 30 min"].map((t) => `<div class="lin"><div class="tx"><b>“${esc(t)}”</b></div></div>`).join("")}`;
}
const TELAS: Record<string, () => string> = { geral, aparencia, dock, widgets, player, conta, sobre, ajuda };

function render() {
  const COR: Record<string, string> = { geral: "#8e8e93", aparencia: "#0a84ff", dock: "#64d2ff", widgets: "#5e5ce6", player: "#ff375f", conta: "#30d158", sobre: "#8e8e93", ajuda: "#ff9f0a" };
  $("#menu").innerHTML = SECOES.map(([k, n, ic]) => `<button class="${k === sec ? "on" : ""}" data-sec="${k}"><span class="ic" style="--tile:${COR[k]}">${ic}</span>${n}</button>`).join("");
  $("#titulo").textContent = SECOES.find((s) => s[0] === sec)![1];
  $("#cont").innerHTML = TELAS[sec]();
  $("#eu").innerHTML = perfil ? `<span>${esc((cfg.apelido || perfil.nome)[0]?.toUpperCase() ?? "R")}</span><div style="min-width:0"><b>${esc(cfg.apelido || perfil.nome.split(" ")[0])}</b><small>${esc(perfil.cargos?.[0] ?? perfil.cargo ?? "")}</small></div>` : "";
}

/* ---------- eventos ---------- */
document.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-sec],[data-sw],[data-seg],[data-cor],[data-ind],[data-par],[data-auto],[data-acao]");
  if (!el) return;
  const d = el.dataset;
  if (d.sec) { sec = d.sec; render(); $("#rol").scrollTop = 0; const c = $("#cont"); c.style.animation = "none"; void c.offsetWidth; c.style.animation = ""; return; }
  if (d.sw) { (cfg as any)[d.sw] = !(cfg as any)[d.sw]; await salvar(); render(); return; }
  if (d.seg) { const [k, ...v] = d.seg.split(":"); (cfg as any)[k] = v.join(":"); await salvar(); render(); return; }
  if (d.cor) { cfg.acc = d.cor; await salvar(); render(); return; }
  if (d.ind) { const k = d.ind as Chave; cfg.ativos = cfg.ativos.includes(k) ? cfg.ativos.filter((x) => x !== k) : [...cfg.ativos, k]; await salvar(true); render(); return; }
  if (d.par) { const k = d.par; cfg.parada = cfg.parada.includes(k) ? cfg.parada.filter((x) => x !== k) : [...cfg.parada, k]; await salvar(); render(); return; }
  if (d.auto != null) { try { auto ? await disable() : await enable(); auto = await isEnabled(); } catch { /* sem permissão */ } render(); return; }
  if (d.acao === "prefsconta" || d.acao === "prefspc") {
    const daConta = d.acao === "prefsconta";
    if (prefsOcupado || modoConta() === (daConta ? "conta" : "pc")) return;
    prefsOcupado = true; prefsErro = ""; render();
    prefsErro = (await (daConta ? usarDaConta() : usarDestePc()).catch(() => "Não deu certo agora. Tente de novo.")) ?? "";
    prefsOcupado = false; cfg = lerCfg();
    document.documentElement.style.setProperty("--acc", cfg.acc);
    render(); return;
  }
  if (d.acao === "site") openUrl(SITE).catch(() => { el.textContent = "Não abriu"; });
  if (d.acao === "dockfixos") { const l = await invoke<DockApp[]>("dock_fixados").catch(() => [] as DockApp[]); gravarFixosDock(l); await emit("dock-fixos").catch(() => {}); el.textContent = "Pronto"; setTimeout(() => (el.textContent = "Refazer"), 2000); }
  if (d.acao === "lpocultos") { gravarOcultosLp([]); await emit("lp-ocultos").catch(() => {}); el.textContent = "Pronto"; setTimeout(() => (el.textContent = "Mostrar todos"), 2000); }
  if (d.acao === "dockicones") { gravarIconesDock({}); await emit("dock-icones").catch(() => {}); el.textContent = "Pronto"; setTimeout(() => (el.textContent = "Voltar"), 2000); }
  if (d.acao === "naoincomodar") invoke("abrir_notif_windows").catch(() => {});
  if (d.acao === "atualizar") { await emitTo("ilha", "bandeja", "atualizar"); el.textContent = "Verificando…"; setTimeout(() => (el.textContent = "Verificar agora"), 3000); }
  if (d.acao === "extagora") { if (!cfg.extPasta) { el.textContent = "Escolha a pasta"; return; } await emitTo("ilha", "bandeja", "extensao"); el.textContent = "Conferindo…"; return; }
  if (d.acao === "extprocurar") {
    extProcurando = true; render();
    const achadas = await invoke<string[]>("ext_procurar").catch(() => [] as string[]);
    extProcurando = false;
    if (achadas.length) { cfg.extPasta = achadas[0]; await salvar(); }
    render();
    if (!achadas.length) { const b = document.querySelector<HTMLElement>('[data-acao="extprocurar"]'); if (b) b.textContent = "Não achei"; }
    return;
  }
  if (d.acao === "extescolher") {
    const p = await invoke<string | null>("ext_escolher").catch(() => null);
    if (p) {
      const v = await invoke<string | null>("ext_versao", { pasta: p }).catch(() => null);
      if (v) { cfg.extPasta = p; await salvar(); render(); }
      else { render(); const b = document.querySelector<HTMLElement>('[data-acao="extescolher"]'); if (b) b.textContent = "Não é a pasta da extensão"; }
    }
    return;
  }
  if (d.acao === "padrao") { cfg = { ...PADRAO, ativos: cfg.ativos, atalho: cfg.atalho, apelido: cfg.apelido, configurado: true, extAuto: cfg.extAuto, extPasta: cfg.extPasta }; await salvar(); render(); }
  if (d.acao === "sair") { await emitTo("ilha", "bandeja", "sair"); getCurrentWindow().close(); }
});
document.addEventListener("change", async (e) => {
  const t = e.target as HTMLSelectElement;
  if (t.dataset.sel) { (cfg as any)[t.dataset.sel] = t.value; await salvar(); render(); }
});
document.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.dataset.sl) {
    const k = t.dataset.sl, v = Number(t.value);
    (cfg as any)[k] = v;
    t.style.setProperty("--p", ((v - Number(t.min)) / (Number(t.max) - Number(t.min))) * 100 + "%");
    (t.nextElementSibling as HTMLElement).textContent = FMTS[k](v);
    salvar();
  }
  if (t.id === "apelido") { cfg.apelido = t.value.trim().slice(0, 24); salvar(); $("#eu").innerHTML = perfil ? `<span>${esc((cfg.apelido || perfil.nome)[0]?.toUpperCase() ?? "R")}</span><div style="min-width:0"><b>${esc(cfg.apelido || perfil.nome.split(" ")[0])}</b><small>${esc(perfil.cargos?.[0] ?? perfil.cargo ?? "")}</small></div>` : ""; }
});
$("#fecha").addEventListener("click", () => getCurrentWindow().close());
// chegaram configurações da conta (ou trocou entre as da conta e as deste PC): esta janela não pode salvar as velhas por cima
listen("conta-mudou", () => { cfg = lerCfg(); document.documentElement.style.setProperty("--acc", cfg.acc); if (!(document.activeElement instanceof HTMLInputElement)) render(); }).catch(() => {});
// a ilha terminou de conferir a extensão: mostra a situação nova
listen("ext-status", () => { cfg = lerCfg(); if (sec === "sobre") render(); }).catch(() => {});
addEventListener("keydown", (e) => { if (e.key === "Escape") getCurrentWindow().close(); });

(async () => {
  document.documentElement.style.setProperty("--acc", cfg.acc);
  const hash = location.hash.slice(1); if (TELAS[hash]) sec = hash;
  render();
  const [p, a, v, ms, pm] = await Promise.all([eu().catch(() => null), isEnabled().catch(() => false), getVersion().catch(() => ""), availableMonitors().catch(() => [] as Monitor[]), primaryMonitor().catch(() => null)]);
  perfil = p && p !== "offline" ? p : p === "offline" ? perfilGuardado() : null; auto = a; versao = v; mons = ms; primNome = pm?.name ?? "";
  render();
  // sem internet na abertura: tenta de novo até conseguir (não mostra "sem acesso" para quem tem)
  for (let i = 0; p === "offline" && i < 60; i++) {
    await new Promise((r) => setTimeout(r, 10000));
    const q = await eu().catch(() => "offline" as const);
    if (q !== "offline") { perfil = q; render(); break; }
  }
})();
