/* Ícones próprios do dock (desenhos originais do JetPeeky, no formato de quadrado arredondado).
   Os apps do Windows usam o ícone deles; qualquer ícone pode ser trocado pela pessoa (botão direito › Trocar ícone). */

const url = (svg: string) => "data:image/svg+xml;utf8," + encodeURIComponent(svg);
const caixa = (defs: string, fundo: string, corpo: string) =>
  url(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><defs>${defs}<linearGradient id="brilho" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".35"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><rect x="4" y="4" width="92" height="92" rx="21" fill="${fundo}"/>${corpo}<rect x="4" y="4" width="92" height="92" rx="21" fill="url(#brilho)"/><rect x="4.5" y="4.5" width="91" height="91" rx="20.5" fill="none" stroke="#fff" stroke-opacity=".18"/></svg>`);

/** Explorador de Arquivos: pasta clara sobre azul */
export const EXPLORADOR = caixa(
  `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fd0ff"/><stop offset="1" stop-color="#1877f2"/></linearGradient><linearGradient id="p" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf6"/><stop offset="1" stop-color="#e9e3d2"/></linearGradient>`,
  "url(#f)",
  `<path d="M22 34a5 5 0 0 1 5-5h15l6 6h25a5 5 0 0 1 5 5v4H22z" fill="#d9d1bb"/><rect x="22" y="40" width="56" height="34" rx="5" fill="url(#p)"/><rect x="22" y="40" width="56" height="5" rx="2.5" fill="#fff" opacity=".7"/>`,
);

/** Launchpad: grade de 9 quadradinhos claros sobre azul-noite */
export const LAUNCHPAD = caixa(
  `<linearGradient id="f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2b2f4a"/><stop offset="1" stop-color="#11131f"/></linearGradient>`,
  "url(#f)",
  [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => `<rect x="${24 + c * 19}" y="${24 + r * 19}" width="14" height="14" rx="4" fill="${["#ff6b6b", "#ffb84d", "#ffe066", "#5fe08a", "#4dd4e8", "#5a9bff", "#8f7bff", "#d77bff", "#ff7bb5"][r * 3 + c]}"/>`)).join(""),
);

/** Downloads: seta para baixo entrando na bandeja */
export const DOWNLOADS = caixa(
  `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7ee0ff"/><stop offset="1" stop-color="#2a8cf0"/></linearGradient>`,
  "url(#f)",
  `<path d="M50 22v32" stroke="#fff" stroke-width="8" stroke-linecap="round"/><path d="M35 42l15 15 15-15" fill="none" stroke="#fff" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/><path d="M26 62v8a6 6 0 0 0 6 6h36a6 6 0 0 0 6-6v-8" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" opacity=".9"/>`,
);

/** Lixeira: cesto com tampa sobre cinza claro */
export const LIXEIRA = caixa(
  `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f3f5"/><stop offset="1" stop-color="#b9bdc6"/></linearGradient>`,
  "url(#f)",
  `<rect x="28" y="27" width="44" height="7" rx="3.5" fill="#6b717c"/><rect x="43" y="21" width="14" height="6" rx="3" fill="#6b717c"/><path d="M32 37h36l-3.5 37a4 4 0 0 1-4 3.6H39.5a4 4 0 0 1-4-3.6z" fill="#8a909b"/><path d="M42 44v26M50 44v26M58 44v26" stroke="#e8eaee" stroke-width="3" stroke-linecap="round"/>`,
);

/** Lixeira com coisas dentro */
export const LIXEIRA_CHEIA = caixa(
  `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f2f3f5"/><stop offset="1" stop-color="#b9bdc6"/></linearGradient>`,
  "url(#f)",
  `<path d="M36 33l8-9 10 6 8-7 6 10z" fill="#fff" stroke="#c4c8cf"/><rect x="28" y="31" width="44" height="7" rx="3.5" fill="#6b717c"/><path d="M32 40h36l-3.3 34a4 4 0 0 1-4 3.6H39.3a4 4 0 0 1-4-3.6z" fill="#8a909b"/><path d="M42 47v24M50 47v24M58 47v24" stroke="#e8eaee" stroke-width="3" stroke-linecap="round"/>`,
);

/** fundo dos ícones do JetPeeky (o Maomao vai por cima) */
export const JETPEEKY_FUNDO = `linear-gradient(160deg,#ffd9e6,#ffb3cc)`;
