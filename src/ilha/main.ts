import { getCurrentWindow, currentMonitor, LogicalSize, LogicalPosition } from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { getVersion } from "@tauri-apps/api/app";
import { register, unregisterAll } from "@tauri-apps/plugin-global-shortcut";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { openUrl } from "@tauri-apps/plugin-opener";
import { enable, disable, isEnabled } from "@tauri-apps/plugin-autostart";
import { eu, sair, pode } from "../redes/cliente";
import { lerFoto, total, grupos, porBase, desc, CHAVES, type Chave, type Foto, type Ind } from "../redes/indicadores";
import { situacaoDe, type Rastreio } from "../redes/site/rastreio";
import type { Perfil } from "../redes/site/types";
import { lerCfg, gravarCfg, PADRAO, LOOKS, ACC, EASE, ZOOM, CORES, SITE, type Cfg } from "../comum/config";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const isl = $("#isl");
const win = getCurrentWindow();
const RM_ = matchMedia("(prefers-reduced-motion: reduce)");
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const pad = (n: number) => String(n).padStart(2, "0");
const hm = (d: Date) => pad(d.getHours()) + ":" + pad(d.getMinutes());
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const FMT = {
  pct: (v: number | null) => (v == null ? "—" : v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%"),
  int: (v: number | null) => (v == null ? "—" : Math.round(v).toLocaleString("pt-BR")),
};
const fmt = (i: Ind, v: number | null) => FMT[i.f](v);
const ha = (iso: string | null) => {
  if (!iso) return "";
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  return m < 1 ? "Atualizado agora" : m < 60 ? `Atualizado há ${m} min` : `Atualizado às ${hm(new Date(iso))}`;
};

const IC: Record<string, string> = {
  sla: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="8" cy="8" r="6"/><circle cx="8" cy="8" r="2.4"/></svg>',
  semmov: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9"><rect x="2.5" y="3.5" width="11" height="9.5" rx="2"/><path d="M6.5 6.5v3.5M9.5 6.5v3.5"/></svg>',
  entregas: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M1.5 4h8v6.5h-8zM9.5 6.5h3l2 2.2v1.8h-5"/><circle cx="4.5" cy="12" r="1.4"/><circle cx="11.5" cy="12" r="1.4"/></svg>',
  backlog: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 5l6-3 6 3-6 3zM2 8l6 3 6-3M2 11l6 3 6-3"/></svg>',
  coletas: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 7h10v6.5H3zM8 1.5v7M5.5 4L8 1.5 10.5 4"/></svg>',
  pkg: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 5l6-3 6 3v6l-6 3-6-3zM2 5l6 3 6-3M8 8v6"/></svg>',
  bell: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 7a4 4 0 0 1 8 0v3l1.5 2h-11L4 10zM6.5 14h3"/></svg>',
  up: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5"/></svg>',
};
const FXC = ["#7be0a0", "#c8e86a", "#ffd166", "#ffb347", "#ff7f50", "#ff5a4e"];
/* início (em dias) de cada faixa, para "acima de N dias" */
const FXMIN: Partial<Record<Chave, number[]>> = { backlog: [0, 6, 8, 11, 16], semmov: [0, 2, 3, 4, 8, 15] };

/* ---------- estado ---------- */
let cfg: Cfg = lerCfg();
let perfil: Perfil | null = null;
let foto: Foto | null = null;
let carregando = false;
let S = "idle", rid = 0, autoT = 0, slot = 0, live = 0, curInd = "";
let tab = "inicio", pi: Chave = "sla", pg: "base" | "rm" | "sup" = "base", prm = "", psup = "", pq = "", dd: string | null = null;
let hist: any[] = [], last: any = null, navBack = false;
let atualizacao: Update | null = null;
const log: [string, string][] = [["mx", 'Oi! Pergunte algo como "SLA por RM" ou "backlog acima de 10 dias".']];
type Lembrete = { t: string; em: number; d: boolean; avisado?: boolean };
let rems: Lembrete[] = [];
try { rems = JSON.parse(localStorage.getItem("ilha-lembretes") || "[]"); } catch { rems = []; }
const salvarRems = () => { try { localStorage.setItem("ilha-lembretes", JSON.stringify(rems)); } catch { /* sem espaço */ } };
const quando = (ms: number) => { const d = new Date(ms), h = new Date(); const amanha = new Date(h.getTime() + 864e5); return (d.toDateString() === h.toDateString() ? "hoje " : d.toDateString() === amanha.toDateString() ? "amanhã " : d.toLocaleDateString("pt-BR") + " ") + hm(d); };

const inds = () => CHAVES.filter((k) => foto?.inds[k]).map((k) => foto!.inds[k]!) as Ind[];
const ind = (k: Chave) => foto?.inds[k] as Ind | undefined;

/* ---------- aparência e janela ---------- */
function applyCfg() {
  const r = document.documentElement.style;
  r.setProperty("--acc", cfg.acc); r.setProperty("--ez", EASE[cfg.ease][0]); r.setProperty("--dur", EASE[cfg.ease][1]);
  isl.dataset.look = cfg.look; isl.dataset.pos = cfg.pos; (isl.style as any).zoom = String(ZOOM[cfg.size]);
  CORES.sla = cfg.acc;
}

const M = 22;
let cur = { w: 0, h: 0 }, encolher = 0;
async function janela(w: number, h: number) {
  const k = ZOOM[cfg.size];
  const W = Math.ceil(w * k + 2 * M), H = Math.ceil(h * k + 2 * M);
  const aplicar = async (ww: number, hh: number) => {
    const mon = await currentMonitor();
    if (!mon) return;
    const s = mon.scaleFactor, wa = (mon as any).workArea ?? { position: mon.position, size: mon.size };
    const ax = wa.position.x / s, ay = wa.position.y / s, aw = wa.size.width / s, ah = wa.size.height / s;
    const x = cfg.pos === "left" ? ax + 6 : cfg.pos === "right" ? ax + aw - ww - 6 : ax + (aw - ww) / 2;
    const y = cfg.pos === "bottom" ? ay + ah - hh - 6 : ay;
    await win.setSize(new LogicalSize(ww, hh));
    await win.setPosition(new LogicalPosition(Math.round(x), Math.round(y)));
    cur = { w: ww, h: hh };
  };
  clearTimeout(encolher);
  // cresce a janela antes da animação e só encolhe depois que ela termina
  if (W > cur.w || H > cur.h) await aplicar(Math.max(W, cur.w), Math.max(H, cur.h));
  if (W !== cur.w || H !== cur.h) encolher = window.setTimeout(() => aplicar(W, H), 720);
}

function dims(s: string): [number, number, number] {
  const sw = (screen.availWidth - 40) / ZOOM[cfg.size], sh = (screen.availHeight - 60) / ZOOM[cfg.size];
  const m: Record<string, [number, number, number]> = {
    idle: [226, 38, 19], listen: [460, 50, 25], think: [270, 50, 25], reply: [480, 50, 25],
    ind: [470, 300, 30], sum: [Math.max(300, inds().length * 116 + 32), 176, 30], fx: [480, 236, 30],
    pkg: [470, 250, 30], alert: [460, 100, 28], upd: [460, 112, 28], rem: [440, 100, 28],
    panel: [920, Math.min(600, sh), 30],
  };
  const v = m[s] ?? m.idle;
  return [Math.min(v[0], sw), v[1], v[2]];
}
function go(s: string, view?: string) {
  S = s; clearTimeout(autoT); isl.dataset.s = s;
  if (s !== "alert") isl.classList.remove("bad");
  const [w, h, r] = dims(s);
  janela(w, h);
  isl.style.width = w + "px"; isl.style.height = h + "px"; isl.style.borderRadius = r + "px";
  isl.classList.remove("pop"); void isl.offsetWidth; isl.classList.add("pop");
  if (s === "panel") panel();
  if (s === "idle") idle(true);
  const v = view || s;
  document.querySelectorAll<HTMLElement>("#isl>.v").forEach((e) => e.classList.toggle("on", e.dataset.v === v));
  countUp(isl.querySelector(".v.on"));
  if (s === "listen") setTimeout(() => { win.setFocus(); $<HTMLInputElement>("#q").focus(); }, 60);
}
function dyn(s: string, html: string) { slot ^= 1; const el = isl.querySelector(`[data-v=d${slot}]`)!; el.innerHTML = html; go(s, "d" + slot); }
function later(ms: number) { autoT = window.setTimeout(() => (isl.matches(":hover") ? later(1500) : go("idle")), ms); }
function say(m: string, ms = 4200) { log.push(["mx", m]); $("#rp").textContent = m; go("reply"); later(ms); }

/* ---------- efeitos ---------- */
function countUp(root: Element | null) {
  root?.querySelectorAll<HTMLElement>("[data-cu]").forEach((el) => {
    const to = +el.dataset.cu!, f = FMT[(el.dataset.f as "pct" | "int") || "int"];
    if (RM_.matches || !isFinite(to)) { el.textContent = isFinite(to) ? f(to) : "—"; return; }
    const t0 = performance.now(), d = 1000;
    const step = (t: number) => { const p = Math.min(1, (t - t0) / d), e = 1 - (1 - p) ** 3; el.textContent = f(to * e); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
function burst(col?: string) {
  if (RM_.matches) return;
  const r = isl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  for (let i = 0; i < 14; i++) {
    const p = document.createElement("i"), a = Math.random() * Math.PI * 2, d = 18 + Math.random() * 26, sz = 3 + Math.random() * 4;
    p.style.cssText = `position:fixed;left:${cx + Math.cos(a) * r.width * .35}px;top:${cy + Math.sin(a) * r.height * .35}px;width:${sz}px;height:${sz}px;border-radius:50%;background:${i % 3 ? col || cfg.acc : "#fff"};pointer-events:none;z-index:9`;
    document.body.appendChild(p);
    p.animate([{ transform: "translate(-50%,-50%) scale(1)", opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px),calc(-50% + ${Math.sin(a) * d}px)) scale(0)`, opacity: 0 }], { duration: 700 + Math.random() * 400, easing: "cubic-bezier(.2,.8,.3,1)" }).onfinish = () => p.remove();
  }
}
function spark(v: number[], h: number, col: string, meta?: number | null) {
  if (!v || v.length < 2) return "";
  const mn = Math.min(...v, meta ?? Infinity), mx = Math.max(...v, meta ?? -Infinity), rg = mx - mn || 1;
  const y = (x: number) => (h - 4 - ((x - mn) / rg) * (h - 10)).toFixed(1);
  const pts = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(1)},${y(x)}`);
  const id = "g" + Math.random().toString(36).slice(2, 7);
  return `<svg class="spk" viewBox="0 0 100 ${h}" preserveAspectRatio="none" style="height:${h}px"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>${meta != null ? `<line x1="0" x2="100" y1="${y(meta)}" y2="${y(meta)}" stroke="currentColor" stroke-opacity=".35" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>` : ""}<path class="ar" d="M0,${h} L${pts.join(" L")} L100,${h}Z" fill="url(#${id})"/><path class="ln" d="M${pts.join(" L")}" stroke="${col}" vector-effect="non-scaling-stroke"/></svg>`;
}
function eixo(r: string[]) {
  if (r.length < 2) return "";
  const n = Math.min(5, r.length), idx = [...new Set(Array.from({ length: n }, (_, i) => Math.round((i * (r.length - 1)) / (n - 1))))];
  return `<div class="row sb mu" style="font-size:10.5px;margin-top:2px">${idx.map((i) => `<span>${esc(r[i])}</span>`).join("")}</div>`;
}
const baixo = (i: Ind, v: number | null) => i.meta != null && v != null && v < i.meta;

/* ---------- ilha parada ---------- */
function idle(reset?: boolean) {
  const r = $("#idr"); if (reset) live = 0;
  $(".v[data-v=idle] .dot").classList.toggle("off", !foto);
  const opts: string[] = [`<span class="rot mu">${hm(new Date())}</span>`];
  const s = ind("sla"), b = ind("backlog"), m = ind("semmov");
  if (s) { const v = total(s); opts.push(`<span class="rot"><span style="width:7px;height:7px;border-radius:50%;background:${baixo(s, v) ? "var(--red)" : "var(--acc)"}"></span><small class="mu">SLA</small><b style="font-size:12.5px">${fmt(s, v)}</b></span>`); }
  if (b) opts.push(`<span class="rot"><small class="mu">Backlog</small><b style="font-size:12.5px">${fmt(b, total(b))}</b></span>`);
  if (m) opts.push(`<span class="rot"><small class="mu">Parados</small><b style="font-size:12.5px">${fmt(m, total(m))}</b></span>`);
  if (atualizacao) opts.push(`<span class="rot" style="color:var(--acc)"><small>Atualização</small></span>`);
  r.innerHTML = opts[live % opts.length];
}
setInterval(() => { if (S === "idle") { live++; idle(); } }, 4500);

/* ---------- cards ---------- */
function semAcesso(k: string) {
  if (foto?.erros[k as Chave]) return say("Não consegui ler esse indicador agora. Tento de novo na próxima atualização.");
  return say(perfil && !pode(perfil, k) ? "Seu cargo no Redes não tem acesso a esse indicador." : "Esse indicador está desligado nas configurações da ilha.");
}
function indCard(k: Chave, g: "rm" | "sup" | null, base: string | null) {
  const I = ind(k); if (!I) return semAcesso(k);
  curInd = k;
  let val: number | null, scope: string, tag: string, label: string, rows: { n: string; v: number | null }[];
  const bs = porBase(I).sort(desc);
  if (base) {
    const b = bs.find((x) => x.nome === base)!; val = b.v;
    scope = [b.nome, b.tipo, b.rm && "RM " + b.rm].filter(Boolean).join(" · ");
    tag = `<span class="tag">${bs.indexOf(b) + 1}º de ${bs.length}</span>`;
    label = "Outros indicadores da base";
    rows = inds().filter((x) => x.key !== k).map((x) => { const l = x.linhas.find((y) => y.nome === base); return { n: x.nome, v: l ? x.val(l.s) : null, x } as any; });
  } else {
    val = total(I);
    if (g) {
      rows = grupos(I, g).sort(desc).slice(0, 4).map((r) => ({ n: r.nome, v: r.v }));
      scope = g === "rm" ? "Regional MG · por RM" : "Regional MG · por supervisor";
      label = (g === "rm" ? "Ranking por RM" : "Ranking por supervisor") + " (maior → menor)";
    } else {
      scope = `Regional MG · ${I.periodo}`;
      if (I.meta != null) { rows = bs.filter((b) => baixo(I, b.v)).slice(0, 3).map((b) => ({ n: b.nome, v: b.v })); label = "Abaixo da meta (maior → menor)"; }
      else { rows = bs.slice(0, 3).map((b) => ({ n: b.nome, v: b.v })); label = "Ranking por base (maior → menor)"; }
    }
    tag = I.meta != null ? `<span class="tag ${baixo(I, val) ? "no" : "ok"}">${baixo(I, val) ? "Abaixo da meta" : "Na meta"}</span>` : `<span class="tag">${esc(I.u)}</span>`;
  }
  const mx = Math.max(...rows.map((r) => r.v ?? 0), 1);
  const linha = (r: any, i: number) => {
    const X: Ind = r.x ?? I, lo = baixo(X, r.v), w = X.f === "pct" ? r.v ?? 0 : r.x ? 100 : ((r.v ?? 0) / mx) * 100;
    return `<div class="lr st" style="--d:${4 + i}"><span class="ell">${esc(r.n)}</span><span class="mb"><b style="width:${Math.max(4, Math.min(100, w))}%;background:${lo ? "var(--red)" : CORES[X.key]}"></b></span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(X, r.v)}</b></div>`;
  };
  const se = I.serie;
  dyn("ind", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row" style="gap:10px"><span class="ico" style="background:${CORES[k]}">${IC[k]}</span><span style="line-height:1.25"><b>${esc(I.nome)}</b><br><small class="mu ell" style="display:block;max-width:250px">${esc(scope)}</small></span></span>${tag}</div>
  <div class="row st" style="--d:1;align-items:end;gap:12px;margin:12px 0 6px"><span class="big" data-cu="${val ?? NaN}" data-f="${I.f}">—</span>${I.meta != null ? `<span class="mu" style="font-size:12px;padding-bottom:4px">meta ${FMT.pct(I.meta)}</span>` : `<span class="mu" style="font-size:12px;padding-bottom:4px">${esc(I.u)}</span>`}</div>
  <div class="st" style="--d:2">${se && !base ? spark(se.v, 44, CORES[k], I.meta) + eixo(se.rotulos) : ""}</div>
  <div class="st" style="--d:3;margin-top:8px"><small class="mu">${label}</small>${rows.map(linha).join("") || '<div class="mu" style="font-size:12px;padding:4px 0">Todas as bases estão na meta.</div>'}</div>
  <div class="row sb st" style="--d:8;margin-top:8px"><small class="mu">${esc(ha(I.atualizado) || I.periodo)}</small><button class="btn" data-go="panel" data-tab="ind" data-ind="${k}" ${base ? `data-dd="${esc(base)}"` : ""}>Detalhar</button></div>
 </div>`);
  log.push(["mx", `${I.nome}${base ? " em " + base : ""}: ${fmt(I, val)}.`]);
  later(10000);
}
function sumCard() {
  const L = inds(); if (!L.length) return say(foto ? "Nenhum indicador disponível para o seu cargo." : "Ainda estou carregando os indicadores…");
  curInd = "sum";
  dyn("sum", `<div style="padding:14px 16px">
  <div class="row sb st"><b>Resumo · Regional MG</b><small class="mu">${esc(ha(new Date(foto!.em).toISOString()))}</small></div>
  <div class="sv" style="margin-top:10px">${L.map((I, i) => { const v = total(I); return `<button class="st" style="--d:${i + 1}" data-go="${I.key}"><span class="ico" style="width:22px;height:22px;border-radius:7px;background:${CORES[I.key]}">${IC[I.key]}</span><b data-cu="${v ?? NaN}" data-f="${I.f}" style="${baixo(I, v) ? "color:#ff8a80" : ""}">—</b><small class="mu ell" style="display:block">${esc(I.nome)}</small></button>`; }).join("")}</div>
  <div class="row sb st" style="--d:7;margin-top:10px"><small class="mu">Toque num indicador para ver o detalhe</small><button class="bt2" data-go="panel" data-tab="ind">Abrir painel</button></div>
 </div>`);
  log.push(["mx", "Resumo dos indicadores da regional."]);
  later(10000);
}
function faixaCard(k: Chave, n: number) {
  const I = ind(k); if (!I || !I.faixas) return semAcesso(k);
  curInd = k;
  const tot = I.faixas.de(I.soma(I.linhas.map((l) => l.s)));
  const all = tot.reduce((a, c) => a + c, 0) || 1;
  const mins = FXMIN[k] ?? tot.map((_, i) => i);
  let from = 0; mins.forEach((m, i) => { if (n >= m && n > 0) from = Math.min(i + (n > m ? 1 : 0), mins.length - 1); });
  if (k === "coletas") from = 0;
  const sel = tot.slice(from).reduce((a, c) => a + c, 0);
  const cor = (i: number) => FXC[Math.round((i / Math.max(1, tot.length - 1)) * (FXC.length - 1))];
  const worst = porBase(I).map((b) => ({ n: b.nome, v: I.faixas!.de(b.s).slice(from).reduce((a, c) => a + c, 0) })).sort(desc).slice(0, 3);
  dyn("fx", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row"><span class="ico" style="background:${CORES[k]}">${IC[k]}</span><span style="line-height:1.25"><b>${esc(I.nome)}</b><br><small class="mu">${n ? "Acima de " + n + " dias" : "Por faixa"} · ${esc(I.periodo)}</small></span></span><span class="tag">${FMT.int(all)} no total</span></div>
  <div class="row st" style="--d:1;align-items:end;gap:10px;margin:12px 0 8px"><span class="big" data-cu="${sel}">0</span><span class="mu" style="padding-bottom:4px">${esc(I.u)}${n ? " acima de " + n + " dias" : ""}</span></div>
  <div class="stk st" style="--d:2">${tot.map((v, i) => `<i style="width:${(v / all) * 100}%;background:${cor(i)};opacity:${i >= from ? 1 : 0.3};animation-delay:${0.4 + i * 0.08}s"></i>`).join("")}</div>
  <div class="row st" style="--d:3;gap:10px;flex-wrap:wrap;margin:6px 0 8px">${I.faixas.rotulos.map((l, i) => `<small class="row" style="gap:4px;opacity:${i >= from ? 1 : 0.5}"><i style="width:8px;height:8px;border-radius:2px;background:${cor(i)}"></i>${esc(l)}</small>`).join("")}</div>
  <div class="st" style="--d:4">${worst.map((w, i) => `<div class="lr st" style="--d:${5 + i}"><span class="ell">${esc(w.n)}</span><span class="mb"><b style="width:${((w.v ?? 0) / Math.max(1, worst[0].v ?? 1)) * 100}%;background:${cor(Math.max(from, tot.length - 2))}"></b></span><b>${FMT.int(w.v)}</b></div>`).join("")}</div>
 </div>`);
  log.push(["mx", `${I.nome}${n ? " acima de " + n + " dias" : ""}: ${FMT.int(sel)}.`]);
  later(10000);
}
const COR_SIT: Record<string, string> = { "Entregue": "#b8f34a", "Em rota de entrega": "#4de8ff", "Em trânsito": "#ffd166", "Retido na base": "#ff9f43", "Problemático": "#ff5a4e", "Devolução": "#b18cff", "Não encontrado": "#8d93a0" };
function pkgCard(id: string) {
  if (!perfil || !pode(perfil, "rastreio")) return say("Seu cargo no Redes não tem acesso ao Status do Pacote.");
  const r = foto?.rastreio?.find((x) => x.pedido.toUpperCase() === id.toUpperCase());
  if (!r) { log.push(["mx", `O pacote ${id} não está nas suas consultas.`]); return say(`${id} não está nas suas consultas. Consulte primeiro no site do Redes.`, 6000); }
  const sit = situacaoDe(r), c = COR_SIT[sit] ?? "#ffd166";
  const ev = (r.linhas ?? []).slice(0, 4);
  dyn("pkg", `<div style="padding:14px 16px">
  <div class="row sb st"><span class="row"><span class="ico" style="background:${c}">${IC.pkg}</span><span style="line-height:1.25"><b>${esc(r.pedido)}</b><br><small class="mu">Último registro do POD</small></span></span><button class="ib" data-copy="${esc(r.pedido)}" aria-label="Copiar ID"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="5" y="5" width="9" height="9" rx="2"/><path d="M11 5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h2"/></svg></button></div>
  <div class="st" style="--d:1;margin:12px 0 4px;font-size:16px;font-weight:700;color:${c}">${esc(sit)}</div>
  <div class="st mu" style="--d:2;font-size:12.5px;margin-bottom:8px">${esc([r.operacao, r.base].filter(Boolean).join(" · "))}</div>
  <div class="tl st" style="--d:3">${ev.map((e) => `<div class="row sb"><span class="ell">${esc([e.operacao, e.base].filter(Boolean).join(" · "))}</span><small class="mu" style="flex:none">${esc(e.quando ? new Date(e.quando).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}</small></div>`).join("") || '<div class="mu">Sem histórico salvo.</div>'}</div>
 </div>`);
  log.push(["mx", `Pacote ${r.pedido}: ${sit}.`]);
  later(10000);
}
function alertCard(t: string, s: string, verde = false, k?: Chave, base?: string) {
  dyn("alert", `<div class="row" style="height:100%;padding:0 14px;gap:12px">
  <span class="ico st" style="background:${verde ? "var(--acc)" : "var(--red)"};color:${verde ? "#111" : "#fff"};width:40px;height:40px;border-radius:12px">${IC.bell}</span>
  <div class="st" style="--d:1;flex:1;line-height:1.3"><b>${esc(t)}</b><br><small class="mu">${esc(s)}</small></div>
  <div class="row st" style="--d:2;gap:6px"><button class="bt2" data-go="idle">Dispensar</button>${k ? `<button class="btn" data-go="${k}" ${base ? `data-base="${esc(base)}"` : ""}>Ver</button>` : ""}</div>
 </div>`);
  if (!verde) isl.classList.add("bad");
  log.push(["mx", t + ". " + s]);
  later(12000);
}
function updCard() {
  if (!atualizacao) return;
  dyn("upd", `<div style="padding:13px 15px">
  <div class="row st" style="gap:12px"><span class="ico" style="background:var(--acc);width:38px;height:38px;border-radius:12px">${IC.up}</span><div style="flex:1;line-height:1.3"><b>Nova versão ${esc(atualizacao.version)}</b><br><small class="mu ell" style="display:block" id="unote">${esc(atualizacao.body || "Melhorias e correções")}</small></div><button class="btn" data-act="instalar" id="ubtn">Atualizar</button></div>
  <div class="bar st" style="--d:1;margin-top:10px"><b id="ubar"></b></div>
 </div>`);
  later(15000);
}

/* ---------- comandos ---------- */
function acharBase(l: string) {
  const nomes = [...new Set(inds().flatMap((i) => i.linhas.map((x) => x.nome)))].sort((a, b) => b.length - a.length);
  return nomes.find((n) => n.length > 2 && l.includes(norm(n))) ?? null;
}
async function run(t: string) {
  t = t.trim(); if (!t) return;
  const id = ++rid; log.push(["me", t]);
  const l = norm(t);
  go("think");
  if (!foto && carregando) { for (let i = 0; i < 40 && !foto; i++) await wait(250); }
  await wait(450); if (id !== rid) return;
  const g = /\brm\b|regional manager/.test(l) ? "rm" : /supervisor/.test(l) ? "sup" : null;
  const base = acharBase(l);
  const n = +((l.match(/(\d+)\s*dias?/) || [])[1] ?? 0);
  const pid = t.match(/\b[a-z]{2,3}\d{8,}\b/i) || t.match(/\b\d{12,}\b/);
  if (/lembr/.test(l)) return rem(t);
  if (pid || /pacote|rastre/.test(l)) return pid ? pkgCard(pid[0].toUpperCase()) : (tab = "pkg", go("panel"));
  if (/resumo|indicadores|como (esta|estao|anda)/.test(l)) return sumCard();
  if (/atualiz(a|e)\b|recarreg/.test(l) && !/versao/.test(l)) { say("Atualizando os indicadores…"); await atualizar(); return say("Indicadores atualizados."); }
  if (/versao|atualizac/.test(l)) return verificarVersao(true);
  const k: Chave | null = /sla/.test(l) ? "sla" : /movimenta|parad/.test(l) ? "semmov" : /entreg/.test(l) ? "entregas" : /backlog|retid/.test(l) ? "backlog" : /colet/.test(l) ? "coletas" : null;
  if (k && (n || /faixa/.test(l)) && !g && !base && FXMIN[k]) return faixaCard(k, n);
  if (k) return indCard(k, g, base);
  if (base) return indCard((ind("sla") ? "sla" : inds()[0]?.key) as Chave, null, base);
  const tm = (Object.keys(LOOKS) as Cfg["look"][]).find((x) => l.includes(x));
  if (/tema|estilo|visual|aparencia/.test(l) && tm) { cfg.look = tm; gravarCfg(cfg); applyCfg(); burst(); return say(`Pronto, estilo ${LOOKS[tm]} aplicado.`); }
  if (/site|abrir o redes/.test(l)) { openUrl(SITE); return say("Abrindo o site do Redes MG."); }
  if (/painel|abr(e|a|ir)/.test(l)) return (tab = "inicio", go("panel"));
  say('Ainda não sei fazer isso. Tente: "SLA por RM" ou "backlog acima de 10 dias".');
}
async function rem(t: string) {
  let x = t.replace(/^.*?lembr\w*\s*(?:de\s+|que\s+)?/i, "").trim(), em: number;
  const nm = t.match(/em\s+(\d+)\s*min/i), nh = t.match(/em\s+(\d+)\s*h/i), as = t.match(/(?:as|às)\s+(\d{1,2})(?:[:h](\d{2}))?/i);
  if (nm) { em = Date.now() + +nm[1] * 60000; x = x.replace(/\s*em\s+\d+\s*min\w*/i, ""); }
  else if (nh) { em = Date.now() + +nh[1] * 3600000; x = x.replace(/\s*em\s+\d+\s*h\w*/i, ""); }
  else {
    const d = new Date(); if (/amanh/i.test(t)) d.setDate(d.getDate() + 1);
    if (as) d.setHours(+as[1], +(as[2] ?? 0), 0, 0); else if (/amanh/i.test(t)) d.setHours(9, 0, 0, 0); else d.setTime(Date.now() + 3600000);
    em = d.getTime(); x = x.replace(/\s*amanh[ãa]\s*/i, " ").replace(/\s*(?:as|às)\s+\d{1,2}(?:[:h]\d{2})?/i, "");
  }
  x = x.trim() || "Lembrete"; x = x[0].toUpperCase() + x.slice(1);
  rems.unshift({ t: x, em, d: false }); salvarRems();
  say(`Combinado! Vou te lembrar de "${x}" ${quando(em)}.`, 4500); burst();
}
setInterval(() => {
  const r = rems.find((x) => !x.d && !x.avisado && x.em <= Date.now());
  if (!r) return;
  r.avisado = true; salvarRems();
  alertCard("Lembrete", r.t, true);
}, 20000);

/* ---------- painel ---------- */
const TABS: [string, string][] = [["inicio", "Início"], ["ind", "Indicadores"], ["pkg", "Pacotes"], ["lembretes", "Lembretes"], ["conversa", "Conversa"], ["look", "Aparência"], ["conta", "Conta"]];
const snap = () => ({ tab, pi, pg, prm, psup, dd });
function track() { const s = snap(); if (last && !navBack && JSON.stringify(s) !== JSON.stringify(last)) { hist.push(last); if (hist.length > 30) hist.shift(); } last = s; navBack = false; }
function back() { if (!hist.length) return; ({ tab, pi, pg, prm, psup, dd } = hist.pop()); navBack = true; panel(); }
function header() {
  const c = [TABS.find((x) => x[0] === tab)![1]];
  if (tab === "ind" && ind(pi)) { c.push(ind(pi)!.nome); if (dd) c.push(dd); else if (pg !== "base") c.push(pg === "rm" ? "Por RM" : "Por supervisor"); }
  return `<div class="nav">${hist.length ? `<button class="bk" data-act="back" title="Voltar (Alt+←)"><svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 3 5 8l5 5"/></svg>Voltar</button>` : ""}<span class="cr">${c.map((x, i) => (i === c.length - 1 ? `<b>${esc(x)}</b>` : esc(x))).join(" › ")}</span></div>`;
}
function panel() {
  track();
  const pend = rems.filter((r) => !r.d).length, nm = perfil?.nome?.split(" ")[0] ?? "Você";
  $("#pv").innerHTML = `<div class="pn"><nav class="side"><div class="me"><span>${esc(nm[0] ?? "R")}</span><div style="line-height:1.25"><b class="ell" style="display:block">${esc(nm)}</b><small class="mu ell" style="display:block">${esc(perfil?.cargos?.[0] ?? perfil?.cargo ?? "")}</small></div></div>${TABS.map(([k, n]) => `<button class="tab ${k === tab ? "on" : ""}" data-tab="${k}">${n}${k === "lembretes" && pend ? `<em class="tag" style="font-style:normal">${pend}</em>` : ""}${k === "conta" && atualizacao ? `<em class="tag ok" style="font-style:normal">nova</em>` : ""}</button>`).join("")}<div style="flex:1"></div><button class="tab" data-go="idle">Recolher</button></nav><div class="pm" id="pm">${header()}${view()}</div></div>`;
  countUp($("#pm"));
}
function repm() { const pm = document.querySelector<HTMLElement>("#pm"); if (!pm) return panel(); track(); pm.innerHTML = header() + view(); pm.style.animation = "none"; void pm.offsetWidth; pm.style.animation = ""; countUp(pm); }
function view(): string {
  if (tab === "inicio") return vInicio();
  if (tab === "ind") return dd ? vDrill() : vInd();
  if (tab === "pkg") return vPkg();
  if (tab === "lembretes") return `<h2>Lembretes</h2><p class="sub">A ilha te avisa na hora</p><form class="pin" id="rf"><input id="ri" placeholder='Ex.: "revisar o backlog amanhã às 10h"' aria-label="Novo lembrete"><button class="btn">Criar</button></form><div class="chips">${["em 10 min", "em 30 min", "em 1 h", "amanhã às 9h"].map((c) => `<button class="chip" data-when="${c}">${c}</button>`).join("")}</div>${rems.map((r, i) => `<div class="li"><button class="ck ${r.d ? "y" : ""}" data-rck="${i}" aria-label="Concluir">${r.d ? "✓" : ""}</button><span class="${r.d ? "done" : ""}" style="flex:1">${esc(r.t)}<br><small class="mu">${esc(quando(r.em))}</small></span><button class="ib" data-rdel="${i}" aria-label="Apagar">✕</button></div>`).join("") || '<div class="vazio">Nenhum lembrete.</div>'}`;
  if (tab === "conversa") return `<h2>Conversa</h2><p class="sub">Histórico desde que a ilha abriu</p>${log.map(([w, m]) => `<div class="msg ${w === "me" ? "me" : "mx"}">${esc(m)}</div>`).join("")}`;
  if (tab === "look") return vLook();
  if (tab === "conta") return vConta();
  return "";
}
function vInicio() {
  const h = new Date().getHours(), gr = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const L = inds();
  const err = foto ? Object.keys(foto.erros) : [];
  return `<h2>${gr}${perfil ? ", " + esc(perfil.nome.split(" ")[0]) : ""}</h2><p class="sub">Regional MG · ${foto ? esc(ha(new Date(foto.em).toISOString())) : carregando ? "carregando…" : "sem dados ainda"}</p>
  ${L.length ? `<div class="g5">${L.map((I) => { const v = total(I); return `<button class="cd" data-tab="ind" data-ind="${I.key}"><span class="row sb"><small class="mu">${esc(I.nome)}</small><span class="ico" style="width:22px;height:22px;border-radius:7px;background:${CORES[I.key]}">${IC[I.key]}</span></span><div class="big" style="font-size:24px;margin:6px 0 4px;${baixo(I, v) ? "color:#ff8a80" : ""}" data-cu="${v ?? NaN}" data-f="${I.f}">—</div>${I.serie ? spark(I.serie.v, 26, CORES[I.key]) : `<small class="mu">${esc(I.periodo)}</small>`}</button>`; }).join("")}</div>` : `<div class="vazio">${carregando ? "Carregando os indicadores…" : "Nenhum indicador disponível para o seu cargo."}</div>`}
  ${err.length ? `<p class="sub" style="margin-top:10px;color:#ff8a80">Não consegui ler: ${err.map((k) => esc(ind(k as Chave)?.nome ?? k)).join(", ")}.</p>` : ""}
  <div class="row" style="margin:14px 0 4px;gap:8px"><button class="bt2" data-act="refresh">Atualizar agora</button><button class="bt2" data-act="site">Abrir o site</button></div>
  <p class="sub" style="margin:16px 0 8px">Experimente perguntar</p><div class="chips">${["Resumo dos indicadores", "SLA por RM", "SLA por supervisor", "Sem movimentação acima de 8 dias", "Backlog acima de 10 dias", "Coletas pendentes", "Me lembra de revisar o backlog em 30 min"].map((c) => `<button class="chip" data-say="${esc(c)}">${esc(c)}</button>`).join("")}</div>`;
}
function rowsFor() {
  const I = ind(pi)!;
  if (pg === "base") {
    let l = porBase(I).map((b) => ({ n: b.nome, v: b.v, sub: [b.rm && "RM " + b.rm, b.sup].filter(Boolean).join(" · "), rm: b.rm, sup: b.sup, base: b.nome }));
    if (prm) l = l.filter((r) => r.rm === prm);
    if (psup) l = l.filter((r) => r.sup === psup);
    if (pq) l = l.filter((r) => norm(r.n).includes(norm(pq)));
    return l.sort(desc);
  }
  let l = grupos(I, pg).map((r) => ({ n: r.nome, v: r.v, sub: `${r.n} unidade${r.n === 1 ? "" : "s"}`, g: r.nome }));
  if (pg === "sup" && prm) { const ok = new Set(I.linhas.filter((x) => x.rm === prm).map((x) => x.sup)); l = l.filter((r) => ok.has(r.g)); }
  if (pq) l = l.filter((r) => norm(r.n).includes(norm(pq)));
  return l.sort(desc);
}
function rk() {
  const I = ind(pi)!, l = rowsFor() as any[], mx = Math.max(...l.map((r) => r.v ?? 0), 1);
  const lo0 = I.meta != null ? Math.max(0, Math.min(...l.map((r) => r.v ?? 100), I.meta) - 5) : 0;
  return l.map((r, i) => {
    const w = I.f === "pct" ? (((r.v ?? lo0) - lo0) / (100 - lo0)) * 100 : ((r.v ?? 0) / mx) * 100, lo = baixo(I, r.v);
    const attr = r.base ? `data-dd="${esc(r.base)}"` : pg === "rm" ? `data-frm="${esc(r.g)}"` : `data-fsup="${esc(r.g)}"`;
    return `<button class="hb" ${attr}><em>${i + 1}º</em><span style="line-height:1.25"><span class="ell" style="display:block">${esc(r.n)}</span>${r.sub ? `<small class="mu ell" style="display:block">${esc(r.sub)}</small>` : ""}</span><span class="tr"><b class="${lo ? "lo" : ""}" style="width:${Math.max(2, Math.min(100, w))}%;background:${lo ? "" : CORES[I.key]};animation-delay:${Math.min(i, 20) * 0.03}s"></b>${I.meta != null ? `<i style="left:${((I.meta - lo0) / (100 - lo0)) * 100}%"></i>` : ""}</span><b style="color:${lo ? "#ff8a80" : "inherit"}">${fmt(I, r.v)}</b></button>`;
  }).join("") || '<div class="vazio">Nada encontrado com esses filtros.</div>';
}
function vInd() {
  const L = inds(); if (!L.length) return `<div class="vazio">${carregando ? "Carregando…" : "Nenhum indicador disponível para o seu cargo."}</div>`;
  if (!ind(pi)) pi = L[0].key;
  const I = ind(pi)!, v = total(I);
  const rms = [...new Set(I.linhas.map((x) => x.rm).filter(Boolean))].sort();
  return `<div class="seg">${L.map((x) => `<button class="${x.key === pi ? "on" : ""}" data-pind="${x.key}">${esc(x.nome)}</button>`).join("")}</div>
 <div class="row" style="align-items:end;gap:12px;flex-wrap:wrap"><span class="ico" style="background:${CORES[pi]}">${IC[pi]}</span><span class="big" data-cu="${v ?? NaN}" data-f="${I.f}" style="${baixo(I, v) ? "color:#ff8a80" : ""}">—</span><span class="mu" style="font-size:12px;padding-bottom:4px">${I.meta != null ? "meta " + FMT.pct(I.meta) + " · " : esc(I.u) + " · "}${esc(I.periodo)}${I.atualizado ? " · " + esc(ha(I.atualizado)) : ""}</span></div>
 ${I.serie ? `<div style="margin-top:10px">${spark(I.serie.v, 64, CORES[pi], I.meta)}${eixo(I.serie.rotulos)}</div>` : ""}
 <div class="ctr"><div class="seg" style="margin:0">${([["base", "Por base"], ["rm", "Por RM"], ["sup", "Por supervisor"]] as const).map(([k, n]) => `<button class="${k === pg ? "on" : ""}" data-pg="${k}">${n}</button>`).join("")}</div>
 ${pg !== "rm" ? `<select id="frm" aria-label="Filtrar RM"><option value="">Todos os RMs</option>${rms.map((r) => `<option value="${esc(r)}" ${prm === r ? "selected" : ""}>RM ${esc(r)}</option>`).join("")}</select>` : ""}
 <input id="fbusca" placeholder="Buscar…" value="${esc(pq)}" style="flex:1;min-width:120px" aria-label="Buscar">
 ${psup ? `<button class="chip" data-fsup="">Supervisor: ${esc(psup)} ✕</button>` : ""}</div>
 <small class="mu">Ranking do maior para o menor${pg === "base" ? " · toque numa base para detalhar" : ""}</small>
 <div id="rk" style="margin-top:6px">${rk()}</div>`;
}
function vDrill() {
  const L = inds(), b = L.flatMap((I) => I.linhas).find((x) => x.nome === dd);
  if (!b) { dd = null; return vInd(); }
  return `${hist.length ? "" : '<button class="bt2" data-dd="" style="margin-bottom:12px">← Voltar à lista</button>'}
 <h2>${esc(b.nome)}</h2><p class="sub">${esc([b.tipo, b.rm && "RM " + b.rm, b.sup && "Supervisor " + b.sup].filter(Boolean).join(" · "))}</p>
 <div class="g5">${L.map((I) => { const l = I.linhas.find((x) => x.nome === dd); const v = l ? I.val(l.s) : null; const bs = porBase(I).sort(desc); const r = l ? bs.findIndex((x) => x.nome === dd) + 1 : 0; return `<button class="cd" data-pind="${I.key}" data-dd=""><span class="row sb"><small class="mu">${esc(I.nome)}</small><span class="ico" style="width:22px;height:22px;border-radius:7px;background:${CORES[I.key]}">${IC[I.key]}</span></span><div class="big" style="font-size:24px;margin:6px 0 2px;${baixo(I, v) ? "color:#ff8a80" : ""}" data-cu="${v ?? NaN}" data-f="${I.f}">—</div><small class="mu">${r ? `${r}º de ${bs.length}` : "sem dados"}</small></button>`; }).join("")}</div>
 ${L.filter((I) => I.faixas).map((I) => { const l = I.linhas.find((x) => x.nome === dd); if (!l) return ""; const f = I.faixas!.de(l.s), t = f.reduce((a, c) => a + c, 0); if (!t) return ""; const cor = (i: number) => FXC[Math.round((i / Math.max(1, f.length - 1)) * (FXC.length - 1))]; return `<h3 style="margin:16px 0 6px">${esc(I.nome)} por faixa · ${FMT.int(t)}</h3><div class="stk">${f.map((v, i) => `<i style="width:${(v / t) * 100}%;background:${cor(i)};animation-delay:${0.2 + i * 0.08}s"></i>`).join("")}</div><div class="row" style="gap:10px;flex-wrap:wrap;margin-top:6px">${I.faixas!.rotulos.map((r, i) => `<small class="row" style="gap:4px"><i style="width:8px;height:8px;border-radius:2px;background:${cor(i)}"></i>${esc(r)}: ${FMT.int(f[i])}</small>`).join("")}</div>`; }).join("")}
 <div class="row" style="margin-top:14px;gap:8px"><button class="btn" data-act="ddsay">Mostrar na ilha</button><button class="bt2" data-copy="${esc(`${b.nome} — ` + L.map((I) => { const l = I.linhas.find((x) => x.nome === dd); return `${I.nome} ${fmt(I, l ? I.val(l.s) : null)}`; }).join(" · "))}">Copiar resumo</button></div>`;
}
function vPkg() {
  if (!perfil || !pode(perfil, "rastreio")) return `<h2>Status do pacote</h2><div class="vazio">Seu cargo no Redes não tem acesso ao Status do Pacote.</div>`;
  const rs = (foto?.rastreio ?? []) as Rastreio[];
  const f = pq ? rs.filter((r) => r.pedido.toLowerCase().includes(pq.toLowerCase())) : rs;
  return `<h2>Status do pacote</h2><p class="sub">Os pacotes que você consultou no site (só você vê). Para consultar novos, use o site.</p>
 <div class="ctr" style="margin-top:0"><input id="fbusca" placeholder="Buscar ID…" value="${esc(pq)}" style="flex:1" aria-label="Buscar ID"><button class="bt2" data-act="pkcopy">Copiar IDs</button><button class="bt2" data-act="site-pkg">Consultar no site</button></div>
 <div id="rk">${f.slice(0, 200).map((r) => { const s = situacaoDe(r); return `<button class="li" style="width:100%;text-align:left" data-say="status do pacote ${esc(r.pedido)}"><span style="width:9px;height:9px;border-radius:50%;background:${COR_SIT[s] ?? "#ffd166"};flex:none"></span><span style="flex:1;line-height:1.35"><b>${esc(r.pedido)}</b><br><small class="mu">${esc([s, r.base].filter(Boolean).join(" · "))}</small></span><small class="mu">${esc(r.bipado_em ? new Date(r.bipado_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "")}</small></button>`; }).join("") || '<div class="vazio">Nenhum pacote consultado.</div>'}</div>`;
}
function vLook() {
  const opt = (key: keyof Cfg, list: [string, string, string?][]) => `<div class="opt">${list.map(([v, n, pv]) => `<button class="${cfg[key] === v ? "on" : ""}" data-cfg="${key}:${v}">${pv || ""}${n}</button>`).join("")}</div>`;
  return `<h2>Aparência</h2><p class="sub">Muda na hora e fica salvo</p>
 <h3>Estilo da ilha</h3>${opt("look", [["grafite", "Grafite", '<span class="pv" style="background:#050506;box-shadow:0 0 0 1px #333"></span>'], ["vidro", "Vidro", '<span class="pv" style="background:linear-gradient(rgba(255,255,255,.25),rgba(255,255,255,.25)),linear-gradient(90deg,#8a4f9c,#e07a8a);box-shadow:inset 0 0 0 1px rgba(255,255,255,.5)"></span>'], ["neon", "Neon", `<span class="pv" style="background:#050506;box-shadow:0 0 0 1.5px ${cfg.acc},0 0 10px ${cfg.acc}"></span>`], ["aurora", "Aurora", '<span class="pv" style="background:linear-gradient(90deg,#ff6bb5,#b18cff,#4de8ff,#b8f34a)"></span>'], ["claro", "Claro", '<span class="pv" style="background:#fbfbfd;box-shadow:0 0 0 1px #ccc"></span>']])}
 <h3>Cor de destaque</h3><div class="sw">${ACC.map((c) => `<button class="${cfg.acc === c ? "on" : ""}" data-cfg="acc:${c}" style="background:${c}" aria-label="Cor ${c}"></button>`).join("")}</div>
 <h3>Tamanho</h3>${opt("size", [["c", "Compacta"], ["n", "Normal"], ["g", "Grande"]])}
 <h3>Posição na tela</h3>${opt("pos", [["center", "Topo, centro"], ["left", "Topo, esquerda"], ["right", "Topo, direita"], ["bottom", "Embaixo"]])}
 <h3>Animação</h3>${opt("ease", [["suave", "Suave"], ["elastica", "Elástica"], ["rapida", "Rápida"]])}
 <button class="bt2" data-act="reset">Restaurar padrão</button>`;
}
let autoOn: boolean | null = null, versao = "";
function vConta() {
  if (autoOn === null) isEnabled().then((v) => { autoOn = v; if (tab === "conta") repm(); }).catch(() => { autoOn = false; });
  return `<h2>Conta e app</h2><p class="sub">Conectado ao Redes MG</p>
 <div class="cd" style="margin-bottom:12px"><b>${esc(perfil?.nome ?? "")}</b><br><small class="mu">@${esc(perfil?.usuario ?? "")} · ${esc((perfil?.cargos?.length ? perfil.cargos : [perfil?.cargo ?? ""]).join(", "))}</small></div>
 <div class="li"><span style="flex:1">Iniciar com o Windows</span><button class="ck ${autoOn ? "y" : ""}" data-act="autostart" aria-label="Iniciar com o Windows">${autoOn ? "✓" : ""}</button></div>
 <div class="li"><span style="flex:1">Alertas na ilha (meta do SLA, backlog acima de 15 dias)</span><button class="ck ${cfg.alertas ? "y" : ""}" data-act="alertas" aria-label="Alertas">${cfg.alertas ? "✓" : ""}</button></div>
 <div class="li"><span style="flex:1">Versão ${esc(versao)}${atualizacao ? ` · <b style="color:var(--acc)">${esc(atualizacao.version)} disponível</b>` : ""}</span><button class="bt2" data-act="${atualizacao ? "mostrar-upd" : "versao"}">${atualizacao ? "Atualizar" : "Verificar atualizações"}</button></div>
 <div class="row" style="gap:8px;margin-top:14px;flex-wrap:wrap"><button class="bt2" data-act="setup">Configurações</button><button class="bt2" data-act="site">Abrir o site</button><button class="bt2" data-act="sair" style="color:#ff8a80">Sair da conta</button></div>`;
}

/* ---------- eventos ---------- */
function act(e: Event): boolean {
  const el = (e.target as HTMLElement).closest<HTMLElement>("[data-go],[data-act],[data-tab],[data-say],[data-rck],[data-rdel],[data-copy],[data-when],[data-pind],[data-pg],[data-dd],[data-frm],[data-fsup],[data-cfg]");
  if (!el) return false;
  const d = el.dataset;
  if (d.go) {
    rid++;
    const g = d.go;
    if ((CHAVES as string[]).includes(g)) indCard(g as Chave, null, d.base ?? null);
    else if (g === "panel") { if (d.tab) tab = d.tab; if (d.ind) { pi = d.ind as Chave; dd = d.dd ?? null; } go("panel"); }
    else go(g);
    return true;
  }
  if (d.tab) { tab = d.tab; if (d.ind) { pi = d.ind as Chave; dd = null; } S === "panel" ? panel() : go("panel"); return true; }
  if (d.pind) { pi = d.pind as Chave; if (d.dd != null) dd = null; repm(); return true; }
  if (d.dd != null) { dd = d.dd || null; repm(); return true; }
  if (d.pg) { pg = d.pg as typeof pg; psup = ""; repm(); return true; }
  if (d.frm != null) { pg = "base"; prm = d.frm; psup = ""; repm(); return true; }
  if (d.fsup != null) { pg = "base"; psup = d.fsup; repm(); return true; }
  if (d.cfg) { const [k, v] = d.cfg.split(":"); (cfg as any)[k] = v; gravarCfg(cfg); applyCfg(); cur = { w: 0, h: 0 }; go("panel"); return true; }
  if (d.act) { acao(d.act, el); return true; }
  if (d.say) { run(d.say); return true; }
  if (d.rck) { const r = rems[+d.rck]; r.d = !r.d; salvarRems(); if (r.d) burst(); repm(); return true; }
  if (d.rdel) { rems.splice(+d.rdel, 1); salvarRems(); repm(); return true; }
  if (d.copy) { copiar(d.copy, el); return true; }
  if (d.when) { const i = $<HTMLInputElement>("#ri"); rem(`lembrar de ${i.value.trim() || "Lembrete"} ${d.when}`).then(() => { tab = "lembretes"; }); return true; }
  return false;
}
async function acao(a: string, el: HTMLElement) {
  if (a === "back") back();
  if (a === "refresh") { await atualizar(); repm(); }
  if (a === "site") openUrl(SITE);
  if (a === "site-pkg") openUrl(SITE + "/indicadores/rastreio");
  if (a === "pkcopy") copiar(((foto?.rastreio ?? []) as Rastreio[]).map((r) => r.pedido).join("\n"), el);
  if (a === "ddsay") { const b = dd; rid++; indCard(pi, null, b); }
  if (a === "reset") { cfg = { ...PADRAO, ativos: cfg.ativos, atalho: cfg.atalho, configurado: true }; gravarCfg(cfg); applyCfg(); cur = { w: 0, h: 0 }; go("panel"); }
  if (a === "autostart") { try { autoOn ? await disable() : await enable(); autoOn = await isEnabled(); } catch { /* sem permissão */ } repm(); }
  if (a === "alertas") { cfg.alertas = !cfg.alertas; gravarCfg(cfg); repm(); }
  if (a === "versao") verificarVersao(true);
  if (a === "mostrar-upd") updCard();
  if (a === "instalar") instalar();
  if (a === "setup") invoke("abrir_setup");
  if (a === "sair") { await sair(); perfil = null; foto = null; await win.hide(); invoke("abrir_setup"); }
}
function copiar(text: string, el: HTMLElement) {
  navigator.clipboard?.writeText(text).catch(() => {});
  const s = el.querySelector("small"); if (s) s.textContent = "copiado ✓"; else el.animate([{ transform: "scale(1.2)" }, { transform: "scale(1)" }], { duration: 300 });
}
isl.addEventListener("click", (e) => { if (!act(e) && S === "idle") { rid++; go("listen"); } });
isl.addEventListener("submit", (e) => {
  e.preventDefault();
  const f = e.target as HTMLElement;
  if (f.id === "fq") { const q = $<HTMLInputElement>("#q"); const v = q.value; q.value = ""; run(v); }
  if (f.id === "rf") { const v = $<HTMLInputElement>("#ri").value.trim(); if (v) rem("lembrar de " + v).then(() => { tab = "lembretes"; }); }
});
isl.addEventListener("input", (e) => { const t = e.target as HTMLInputElement; if (t.id === "fbusca") { pq = t.value; const r = document.querySelector("#rk"); if (r) r.innerHTML = tab === "pkg" ? (vPkg().split('<div id="rk">')[1] ?? "").replace(/<\/div>$/, "") : rk(); } });
isl.addEventListener("change", (e) => { const t = e.target as HTMLSelectElement; if (t.id === "frm") { prm = t.value; psup = ""; repm(); } });
addEventListener("keydown", (e) => {
  if (S === "panel" && ((e.altKey && e.key === "ArrowLeft") || (e.key === "Backspace" && !/INPUT|TEXTAREA|SELECT/.test((document.activeElement as HTMLElement)?.tagName)))) { e.preventDefault(); back(); }
  if (e.key === "Escape") { rid++; go("idle"); }
});
addEventListener("mouseup", (e) => { if (e.button === 3 && S === "panel") { e.preventDefault(); back(); } });
win.onFocusChanged(({ payload: focado }) => { if (!focado && (S === "panel" || S === "listen")) setTimeout(() => { if (S === "panel" || S === "listen") go("idle"); }, 200); });

/* ---------- dados ---------- */
async function atualizar() {
  if (!perfil || carregando) return;
  carregando = true;
  try {
    const nova = await lerFoto(perfil, cfg.ativos);
    const velha = foto; foto = nova;
    if (velha && cfg.alertas) alertas(velha, nova);
  } catch { /* sem internet: mantém a última leitura */ }
  carregando = false;
  if (S === "idle") idle();
  if (S === "panel" && !/lembretes/.test(tab) && !(document.activeElement instanceof HTMLInputElement)) repm();
}
function alertas(a: Foto, b: Foto) {
  const sa = a.inds.sla, sb = b.inds.sla;
  if (sa && sb && sb.meta != null) { const va = total(sa), vb = total(sb); if (va != null && vb != null && va >= sb.meta && vb < sb.meta) return alertCard("SLA abaixo da meta", `Regional em ${FMT.pct(vb)} · meta ${FMT.pct(sb.meta)}`, false, "sla"); }
  for (const k of ["backlog", "semmov"] as Chave[]) {
    const ia = a.inds[k], ib = b.inds[k]; if (!ia?.faixas || !ib?.faixas) continue;
    const ult = (I: Ind, s: any) => { const f = I.faixas!.de(s); return f[f.length - 1]; };
    const pa = new Map(ia.linhas.map((l) => [l.nome, ult(ia, l.s)]));
    const piora = ib.linhas.map((l) => ({ n: l.nome, d: ult(ib, l.s) - (pa.get(l.nome) ?? 0) })).sort((x, y) => y.d - x.d)[0];
    if (piora && piora.d >= 10) return alertCard(k === "backlog" ? "Backlog acima de 15 dias subiu" : "Pacotes parados há 15 dias ou mais subiram", `${piora.n}: +${piora.d} desde a última leitura`, false, k, piora.n);
  }
}
let loop = 0;
function agendar() { clearInterval(loop); loop = window.setInterval(atualizar, Math.max(2, cfg.intervalo) * 60000); }

/* ---------- atualização do app ---------- */
async function verificarVersao(avisar: boolean) {
  try {
    atualizacao = await check();
    if (atualizacao) updCard(); else if (avisar) say(`Você já está na versão mais nova (${versao}).`);
  } catch { if (avisar) say("Não consegui verificar atualizações agora."); }
}
async function instalar() {
  if (!atualizacao) return;
  const btn = document.querySelector<HTMLButtonElement>("#ubtn"), bar = document.querySelector<HTMLElement>("#ubar");
  if (btn) { btn.disabled = true; btn.textContent = "Baixando…"; }
  clearTimeout(autoT);
  let total_ = 0, baixado = 0;
  try {
    await atualizacao.downloadAndInstall((ev) => {
      if (ev.event === "Started") total_ = ev.data.contentLength ?? 0;
      if (ev.event === "Progress") { baixado += ev.data.chunkLength; if (bar && total_) bar.style.width = Math.min(100, (baixado / total_) * 100) + "%"; }
      if (ev.event === "Finished" && btn) btn.textContent = "Instalando…";
    });
    await relaunch();
  } catch { if (btn) { btn.disabled = false; btn.textContent = "Tentar de novo"; } }
}

/* ---------- início ---------- */
async function atalho() {
  try { await unregisterAll(); await register(cfg.atalho, (e) => { if (e.state !== "Pressed") return; if (!perfil) { invoke("abrir_setup"); return; } win.show(); rid++; go("listen"); }); } catch { /* atalho em uso por outro programa */ }
}
async function iniciar() {
  cfg = lerCfg(); applyCfg();
  versao = await getVersion().catch(() => "");
  const p = await eu();
  if (p === null || !cfg.configurado) { await win.hide(); await invoke("abrir_setup"); return; }
  if (p !== "offline") perfil = p;
  $("#nm").textContent = perfil?.nome?.split(" ")[0] ?? "Redes";
  cur = { w: 0, h: 0 }; go("idle");
  await win.show();
  await atalho();
  agendar();
  atualizar();
  setTimeout(() => verificarVersao(false), 8000);
  setInterval(() => verificarVersao(false), 4 * 3600000);
}
listen<string>("bandeja", ({ payload }) => {
  win.show();
  if (payload === "painel") { rid++; tab = "inicio"; go("panel"); win.setFocus(); }
  if (payload === "config") invoke("abrir_setup");
  if (payload === "atualizar") verificarVersao(true);
  if (payload === "sair") acao("sair", document.body);
});
listen("abrir-painel", () => { win.show(); rid++; go("panel"); win.setFocus(); });
listen("configurado", () => { iniciar(); });
iniciar();
