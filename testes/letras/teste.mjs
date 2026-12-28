// A letra que aparece tem que ser da música que está tocando: confere título, artista e duração.
// Os registros são do LRCLIB (só nome, artista e duração). Rodar: node testes/letras/teste.mjs
import { build } from "esbuild";
const { outputFiles: [f] } = await build({ entryPoints: ["src/ilha/letras.ts"], bundle: true, format: "esm", write: false });
const { leituras, confere, escolher, mesmoArtista, mesmoTitulo, procurar } = await import("data:text/javascript;base64," + Buffer.from(f.text).toString("base64"));

let falhas = 0;
const ok = (n, c, x) => { if (!c) falhas++; console.log(c ? "OK   " : "FALHA", n, c ? "" : JSON.stringify(x)); };
const R = (trackName, artistName, duration, k = "s") => ({ trackName, artistName, duration, instrumental: k === "i", syncedLyrics: k === "s" ? `[00:01.00]${trackName}/${artistName}/${duration}` : null, plainLyrics: k === "i" ? null : "texto" });
const HELLO = [R("Hello", "Howard Hello", 628.2, "p"), R("Hello - Ular Berbisa", "Hello", 214), R("Hello World", "Hello World", 144.4, "p"), R("Hello (Live)", "Hello Adele Tribute", 294), R("Hello, Dolly!", "Bette Midler ; Hello, Dolly! Ensemble", 401), R("HELLO HELLO HELLO", "Aoi Eir", 245), R("Hello Hello Hello", "Remi Wolf", 172)];
const INFIEL = [R("Infiel", "Marília Mendonça", 201), R("Infiel (Ao Vivo)", "Marilia Mendonça", 202), R("Infiel (Ao Vivo)", "Marília Mendonça", 209), R("Infiel", "Marília Mendonça", 202), R("Infiel (Ao Vivo)", "Marília Mendonça", 210)];
const EVID = [R("Evidências", "Chitãozinho e Xororó", 302), R("Evidencias", "Chitãozinho E Xororó", 324), R("Evidências", "Chitãozinho e Xororó", 342), R("Evidências", "Chitãozinho E Xororó", 280), R("Evidências", "Chitaozinho e Xororo", 302)];
const DRAGAO = [R("How To Train Your Dragon", "Samuel Kim", 212, "i"), R("How To Train Your Dragon - Epic Version", "Samuel Kim", 213, "i"), R("How To Train Your Dragon", "Kim, Samuel", 213, "i"), R("How To Train Your Dragon (Epic Version)", "Samuel Kim", 341.8, "i"), R("How to Train Your Dragon Theme", "Samuel Kim", 180, "i")];
const RISE = [R("Rise Up", "Burning Spear", 228), R("Rise Up", "Burning Spear", 187), R("Rise Up", "Burning Spear", 227.8), R("Burning Spear - Rise Up", "afrorules", 228)];
const M = (titulo, artista, dur, album = "") => ({ titulo, artista, dur, album });
const ve = (m, l) => { const ls = leituras(m), e = escolher(l.filter((r) => confere(r, ls)), m); return e.st === "ok" ? (e.sync ? e.linhas[0].s : "sem tempo") : e.st; };
const caso = (n, m, l, esp) => { const v = ve(m, l); ok(n, v === esp, [v, esp]); };

caso("Spear nao e Burning Spear", M("Rise Up", "Spear", 145.5, "Rise Up"), RISE, "nada");
caso("nem sem a duracao", M("Rise Up", "Spear", 0), RISE, "nada");
caso("nem num video", M("Spear - Rise Up (Official Audio)", "Spear", 146), RISE, "nada");
caso("e o Burning Spear continua achando o dele", M("Rise Up", "Burning Spear", 227.8, "Freeman"), RISE, "Rise Up/Burning Spear/227.8");
caso("nada a ver: outro artista com o mesmo nome", M("Hello", "Adele", 295, "25"), HELLO, "nada");
caso("tributo nao e a cantora", M("Hello", "Adele", 294), HELLO, "nada");
caso("mesmo artista, outra musica", M("Supera", "Marília Mendonça", 201, "x"), INFIEL, "nada");
caso("mesma musica, outro artista", M("Infiel", "Fulano de Tal", 201, "x"), INFIEL, "nada");
caso("acha a certa", M("Infiel", "Marília Mendonça", 201, "x"), INFIEL, "Infiel/Marília Mendonça/201");
caso("ao vivo pega a ao vivo", M("Infiel - Ao Vivo", "Marília Mendonça", 210, "x"), INFIEL, "Infiel (Ao Vivo)/Marília Mendonça/210");
caso("video do YouTube, artista no titulo", M("Marília Mendonça - INFIEL (Vídeo Oficial)", "Som Livre", 203), INFIEL, "Infiel/Marília Mendonça/202");
caso("video com o canal do artista", M("Marília Mendonça - Infiel - Vídeo Oficial do DVD", "Marília Mendonça", 210), INFIEL, "Infiel (Ao Vivo)/Marília Mendonça/210");
caso("tres partes, canal da gravadora", M("Marília Mendonça - Infiel - DVD Realidade", "Som Livre", 202), INFIEL, "Infiel/Marília Mendonça/202");
caso("titulo ao contrario", M("Infiel - Marília Mendonça", "Letras BR", 201), INFIEL, "Infiel/Marília Mendonça/201");
caso("dupla escrita com & e sem acento", M("Evidências", "Chitãozinho & Xororó", 302, "x"), EVID, "Evidências/Chitãozinho e Xororó/302");
caso("a gravacao mais perto na duracao", M("Evidências", "Chitãozinho & Xororó", 325, "x"), EVID, "Evidencias/Chitãozinho E Xororó/324");
caso("clipe bem mais longo: letra sem tempo", M("Chitãozinho & Xororó - Evidências (Clipe)", "ChitaoeXororoVEVO", 390), EVID, "sem tempo");
caso("instrumental avisa que e instrumental", M("How To Train Your Dragon (Epic Version)", "Samuel Kim", 213, "x"), DRAGAO, "inst");
caso("podcast/reuniao nao puxa nada", M("Reunião semanal de resultados", "Microsoft Teams", 3600), [...HELLO, ...INFIEL], "nada");
caso("titulo sem artista nao arrisca", M("Hello", "", 214), HELLO, "nada");
caso("duracao desconhecida ainda acha", M("Infiel", "Marília Mendonça", 0), INFIEL, "Infiel/Marília Mendonça/201");
for (const [a, b, e] of [["Samuel Kim", "Kim, Samuel", 1], ["SamuelKimMusic", "Samuel Kim", 1], ["The Beatles", "Beatles", 1], ["Jorge & Mateus", "Jorge e Mateus", 1], ["Anitta, Luis Fonsi", "Luis Fonsi feat. Anitta", 1], ["Adele", "Hello Adele Tribute", 0], ["Queen", "Queens of the Stone Age", 0], ["Racionais MC's", "Racionais MCs", 1]]) ok(`artista: ${a} ${e ? "=" : "x"} ${b}`, mesmoArtista(a, b) === !!e);
for (const [a, b, e] of [["Bohemian Rhapsody - Remastered 2011", "Bohemian Rhapsody", 1], ["Another Brick in the Wall, Pt. 2", "Another Brick in the Wall, Part 2", 1], ["Another Brick in the Wall, Pt. 1", "Another Brick in the Wall, Pt. 2", 0], ["Song (Part 1)", "Song (Part 2)", 0], ["Halo (feat. X)", "Halo", 1], ["Hello", "Hello World", 0], ["Amor", "Amar", 0], ["Someone Like You [Official Video] [4K]", "Someone Like You", 1], ["Shallow - Live", "Shallow", 1], ["夜に駆ける", "夜に駆ける", 1], ["Ainda Bem", "Ainda Gosto Dela", 0]]) ok(`titulo: ${a} ${e ? "=" : "x"} ${b}`, mesmoTitulo(a, b) === !!e);

// busca inteira, com o banco respondendo o que nao tem nada a ver na busca solta
const pedidos = [];
const banco = (rotas) => { pedidos.length = 0; globalThis.fetch = async (u) => { const x = new URL(u); pedidos.push(x.pathname.split("/").pop() + (x.searchParams.has("q") ? "?q" : "")); const v = rotas(x); if (v === "cai") throw new Error("sem rede"); return { ok: v != null, status: v == null ? 404 : 200, json: async () => v }; }; };
banco((x) => x.pathname.endsWith("get") ? null : x.searchParams.has("q") ? HELLO : []);
let p = await procurar(M("Hello", "Adele", 295, "25")); ok("busca solta nao vale sem conferir", !p.achados.length && !p.falhou && pedidos.at(-1) === "search?q", [p, pedidos]);
banco((x) => x.pathname.endsWith("get") ? INFIEL[0] : []);
p = await procurar(M("Infiel", "Marília Mendonça", 201, "x")); ok("achou de primeira: um pedido so", p.achados.length === 1 && pedidos.length === 1, pedidos);
banco((x) => x.pathname.endsWith("get") ? HELLO[1] : INFIEL);
p = await procurar(M("Infiel", "Marília Mendonça", 201, "x")); ok("resposta errada do get e descartada", p.achados.every((r) => /Infiel/.test(r.trackName)) && p.achados.length === 5, p);
banco(() => "cai"); p = await procurar(M("Infiel", "Marília Mendonça", 201, "x")); ok("sem rede avisa que falhou", p.falhou && !p.achados.length);
console.log(falhas ? `${falhas} FALHA(S)` : "tudo certo"); process.exit(falhas ? 1 : 0);
