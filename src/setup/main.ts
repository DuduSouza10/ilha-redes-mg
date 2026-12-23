import { getCurrentWindow } from "@tauri-apps/api/window";
import { emitTo } from "@tauri-apps/api/event";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { entrar, eu, sair, pode } from "../redes/cliente";
import type { Perfil } from "../redes/site/types";
import type { Chave } from "../redes/indicadores";
import { lerCfg, gravarCfg, ACC, ATALHOS, NOMES, CORES, LOOKS, type Cfg } from "../comum/config";

import { precisaEscolher, usarDaConta, usarDestePc, mudouAquiJa, assinatura } from "../comum/conta";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const tela = $("#tela");
const CHS: Chave[] = ["sla", "semmov", "entregas", "backlog", "coletas"];
const DESC: Record<Chave, string> = {
  sla: "Progresso assinado de hoje, por base, RM e supervisor",
  semmov: "Pacotes parados pela base da última bipagem",
  entregas: "Entregas das bases e franquias nos últimos 7 dias",
  backlog: "Pacotes retidos há 1 a 7 dias, igual ao Status da assinatura do JMS",
  coletas: "Dropoff e pickup que ainda não foram coletados",
};

let passo = 0, perfil: Perfil | null = null, erro = "", ocupado = false, auto = true;
/** a conta já tem configurações de outro PC e este ainda não escolheu */
let escolher = false, assinAntes = "";
const cfg: Cfg = lerCfg();

function marcar() {
  document.querySelectorAll<HTMLElement>("#passos li").forEach((li) => {
    const p = +li.dataset.p!;
    li.classList.toggle("on", p === passo); li.classList.toggle("ok", p < passo);
  });
}
function render() {
  marcar();
  document.documentElement.style.setProperty("--acc", cfg.acc);
  tela.innerHTML = `<div class="pg">${(passo === 2 && escolher ? outroPc : [boas, login, voce, indicadores, aparencia, pronto][passo])()}</div>`;
  tela.scrollTop = 0;
  const f = tela.querySelector<HTMLInputElement>("input"); f?.focus();
}

const boas = () => `
 <h1>Os indicadores do Redes <em>no topo da sua tela</em></h1>
 <p class="lead">A ilha fica fixa no alto do Windows, mostra SLA, backlog e o que mais o seu cargo pode ver, e se abre quando você pergunta alguma coisa.</p>
 <div class="demo"><div class="isl"><i></i>Redes<span>SLA 96,4%</span></div></div>
 <div class="acoes"><button class="btn" data-ir="1">Começar</button></div>`;

const login = () => `
 <h1>Entre com a sua conta do Redes</h1>
 <p class="lead">Use o mesmo usuário e senha do site. A ilha só mostra os indicadores que o seu cargo pode ver.</p>
 ${erro ? `<div class="erro">${esc(erro)}</div>` : ""}
 <form id="fl">
  <label for="u">Usuário</label><input type="text" id="u" autocomplete="username" spellcheck="false" autocapitalize="none" value="${esc(($("#u") as HTMLInputElement | null)?.value ?? "")}">
  <label for="s">Senha</label><input type="password" id="s" autocomplete="current-password">
  <p class="dica">A sessão fica guardada no Gerenciador de Credenciais do Windows. Ainda não tem conta? Cadastre-se no site do Redes e peça a aprovação do Dev.</p>
  <div class="acoes"><button class="bt2" type="button" data-ir="0">Voltar</button><button class="btn" id="be" ${ocupado ? "disabled" : ""}>${ocupado ? '<span class="spin"></span>Entrando…' : "Entrar"}</button></div>
 </form>`;

const outroPc = () => `
 <h1>Você já usa o JetPeeky em outro PC</h1>
 <p class="lead">Quer trazer as suas configurações para este? São a aparência, os widgets, o dock, a barra de menus e os ícones que você trocou.</p>
 ${erro ? `<div class="erro">${esc(erro)}</div>` : ""}
 <div class="lista">
  <button class="it" data-prefs="conta" ${ocupado ? "disabled" : ""}><span><b>Usar as minhas configurações</b><small>Fica igual ao outro PC, e o que você mudar em um vale nos dois</small></span></button>
  <button class="it" data-prefs="pc" ${ocupado ? "disabled" : ""}><span><b>Começar do zero neste PC</b><small>Este PC fica com as configurações dele. As do outro continuam guardadas na sua conta</small></span></button>
 </div>
 <p class="dica">Dá para trocar quando quiser em Ajustes, Conta.</p>`;

const primeiro = () => perfil?.nome?.split(" ")[0] ?? "";
const voce = () => `
 <div class="ola"><span>${esc((cfg.apelido || primeiro())[0] ?? "?")}</span><div><b>Olá, ${esc(perfil?.nome ?? "")}</b><br><small style="color:var(--mu)">@${esc(perfil?.usuario ?? "")} · ${esc((perfil?.cargos?.length ? perfil.cargos : [perfil?.cargo ?? ""]).join(", "))}</small></div><button class="bt2" style="margin-left:auto;padding:8px 12px;min-height:0" data-sair>Trocar conta</button></div>
 <h1>Como a ilha deve te chamar?</h1>
 <p class="lead">É assim que ela vai te cumprimentar e aparecer no topo da tela.</p>
 <form id="fn"><label for="ap">Seu nome</label><input type="text" id="ap" maxlength="24" autocomplete="off" value="${esc(cfg.apelido || primeiro())}"></form>
 <div class="demo"><div class="isl" style="animation:none;width:auto;padding-right:16px"><i></i><span id="prev" style="margin-left:0;color:#fff;font-weight:700">${esc(cfg.apelido || primeiro())}</span><span>${new Date().getHours() < 12 ? "Bom dia" : new Date().getHours() < 18 ? "Boa tarde" : "Boa noite"}!</span></div></div>
 <div class="acoes"><button class="btn" data-ir="3">Continuar</button></div>`;

const indicadores = () => {
  const lista = CHS.map((k) => {
    const ok = pode(perfil, k), on = ok && cfg.ativos.includes(k);
    return `<button class="it ${on ? "on" : ""}" data-k="${k}" ${ok ? "" : "disabled"}><span class="cor" style="background:${k === "sla" ? cfg.acc : CORES[k]}"></span><span><b>${NOMES[k]}</b><small>${ok ? DESC[k] : "Seu cargo não tem acesso"}</small></span><span class="ck">${on ? "✓" : ""}</span></button>`;
  }).join("");
  return `
 <h1>O que a ilha deve mostrar, ${esc(cfg.apelido || primeiro())}?</h1>
 <p class="lead">Escolha entre os indicadores que você tem acesso no Redes. Dá para mudar depois.</p>
 <div class="lista">${lista}</div>
 <div class="acoes"><button class="bt2" data-ir="2">Voltar</button><button class="btn" data-ir="4" ${CHS.some((k) => pode(perfil, k) && cfg.ativos.includes(k)) ? "" : "disabled"}>Continuar</button></div>`;
};

const aparencia = () => {
  const opt = (key: keyof Cfg, list: [string, string, string?][]) => `<div class="opt">${list.map(([v, n, pv]) => `<button class="${cfg[key] === v ? "on" : ""}" data-cfg="${key}:${v}">${pv || ""}${n}</button>`).join("")}</div>`;
  return `
 <h1>Do seu jeito</h1>
 <p class="lead">Tudo isso também fica na aba Aparência da ilha.</p>
 <label>Estilo</label>${opt("look", (Object.keys(LOOKS) as Cfg["look"][]).map((k) => [k, LOOKS[k], `<span class="pv" style="${{ grafite: "background:#050506;box-shadow:0 0 0 1px #333", vidro: "background:linear-gradient(rgba(255,255,255,.25),rgba(255,255,255,.25)),linear-gradient(90deg,#8a4f9c,#e07a8a)", neon: `background:#050506;box-shadow:0 0 0 1.5px ${cfg.acc},0 0 10px ${cfg.acc}`, aurora: "background:linear-gradient(90deg,#ff6bb5,#b18cff,#4de8ff,#b8f34a)", claro: "background:#fbfbfd" }[k]}"></span>`]))}
 <label>Cor de destaque</label><div class="sw">${ACC.map((c) => `<button class="${cfg.acc === c ? "on" : ""}" data-cfg="acc:${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}</div>
 <label>Posição na tela</label>${opt("pos", [["center", "Topo, centro"], ["left", "Topo, esquerda"], ["right", "Topo, direita"], ["bottom", "Embaixo"]])}
 <label>Atalho para perguntar</label>${opt("atalho", ATALHOS.map(([v, n]) => [v, n]))}
 <button class="it ${auto ? "on" : ""}" data-auto><span><b>Iniciar com o Windows</b><small>A ilha abre sozinha quando você liga o computador</small></span><span class="ck">${auto ? "✓" : ""}</span></button>
 <div class="acoes"><button class="bt2" data-ir="3">Voltar</button><button class="btn" data-ir="5">Continuar</button></div>`;
};

const pronto = () => `
 <h1>Tudo pronto, ${esc(cfg.apelido || primeiro())}!</h1>
 <p class="lead">A ilha vai aparecer no ${cfg.pos === "bottom" ? "pé" : "topo"} da tela. Clique nela ou use <kbd>${esc(ATALHOS.find((a) => a[0] === cfg.atalho)?.[1] ?? cfg.atalho)}</kbd> para perguntar. O ícone dela também fica perto do relógio do Windows.</p>
 <div class="demo"><div class="isl"><i></i>${esc(cfg.apelido || primeiro() || "Redes")}<span>pronto</span></div></div>
 <div class="acoes"><button class="bt2" data-ir="4">Voltar</button><button class="btn" data-fim>Abrir a ilha</button></div>`;

tela.addEventListener("click", async (e) => {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-ir],[data-k],[data-cfg],[data-auto],[data-fim],[data-sair],[data-prefs]");
  if (!el) return;
  const d = el.dataset;
  if (d.ir != null) { if (passo === 2 && !cfg.apelido) cfg.apelido = primeiro(); passo = +d.ir; erro = ""; render(); }
  if (d.k) { const k = d.k as Chave; cfg.ativos = cfg.ativos.includes(k) ? cfg.ativos.filter((x) => x !== k) : [...cfg.ativos, k]; render(); }
  if (d.cfg) { const [k, ...v] = d.cfg.split(":"); (cfg as any)[k] = v.join(":"); render(); }
  if (d.auto != null) { auto = !auto; render(); }
  if (d.prefs && !ocupado) {
    ocupado = true; erro = ""; render();
    const daConta = d.prefs === "conta";
    erro = (await (daConta ? usarDaConta() : usarDestePc()).catch(() => "Não deu certo agora. Tente de novo.")) ?? "";
    ocupado = false;
    if (!erro) { escolher = false; Object.assign(cfg, lerCfg()); assinAntes = daConta ? assinatura() : ""; passo = daConta ? 5 : 2; }
    render();
  }
  if (d.sair != null) { await sair(); perfil = null; passo = 1; escolher = false; render(); }
  if (d.fim != null) {
    cfg.configurado = true; gravarCfg(cfg);
    // trouxe as da conta e ainda mudou algo antes de terminar: guarda a mudança
    if (assinAntes && assinatura() !== assinAntes) await mudouAquiJa().catch(() => {});
    try { auto ? await enable() : await disable(); } catch { /* segue sem iniciar com o Windows */ }
    await emitTo("ilha", "configurado");
    await getCurrentWindow().close();
  }
});
tela.addEventListener("input", (e) => {
  const t = e.target as HTMLInputElement;
  if (t.id === "ap") { cfg.apelido = t.value.trim().slice(0, 24); const p = document.querySelector("#prev"); if (p) p.textContent = cfg.apelido || primeiro(); }
});
tela.addEventListener("submit", async (e) => {
  e.preventDefault();
  if ((e.target as HTMLElement).id === "fn") { passo = 3; render(); return; }
  if (ocupado) return;
  const u = $<HTMLInputElement>("#u").value, s = $<HTMLInputElement>("#s").value;
  if (!u.trim() || !s) { erro = "Preencha usuário e senha."; render(); return; }
  ocupado = true; erro = ""; render(); $<HTMLInputElement>("#u").value = u;
  const r = await entrar(u, s);
  ocupado = false;
  if (r.ok) { perfil = r.perfil; passo = 2; escolher = await precisaEscolher(r.perfil.usuario).catch(() => false); } else erro = r.erro;
  render();
  if (!r.ok) $<HTMLInputElement>("#u").value = u;
});

(async () => {
  try { auto = cfg.configurado ? await isEnabled() : true; } catch { auto = true; }
  const p = await eu();
  if (p && p !== "offline") { perfil = p; passo = 2; escolher = await precisaEscolher(p.usuario).catch(() => false); }
  render();
})();
