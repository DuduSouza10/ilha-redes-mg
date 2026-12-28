/* Letra sincronizada (LRCLIB): o que procurar e, principalmente, conferir se o que voltou é a mesma música.
   A busca do LRCLIB casa palavras soltas em qualquer campo: nada do que ela devolve vale sem passar em `confere`. */

export type Linha = { t: number; s: string };
export type Letra = { st: "busca" } | { st: "nada" } | { st: "inst" } | { st: "ok"; sync: boolean; linhas: Linha[] };
export type Lrc = { trackName?: string; artistName?: string; duration?: number; instrumental?: boolean; syncedLyrics?: string | null; plainLyrics?: string | null };
export type Tocando = { titulo: string; artista: string; album?: string; dur: number };
/** um jeito de ler o que está tocando: título e artista */
export type Par = { t: string; a: string };

const TIRA = "official|oficial|video|vídeo|videoclipe|clipe|clip|lyrics?|letra|legendado|tradu[cç][aã]o|audio|áudio|visuali[sz]er|hd|hq|4k|mv|m/v|remaster(?:ed|izado)?|explicit|prod";
/** outra gravação da mesma música: o tempo das linhas muda */
const VERSAO = /\b(remix|acoustic|acustic[oa]|ao vivo|live|unplugged|instrumental|karaoke|cover|sped up|speed up|slowed|nightcore|epic|orchestral|piano|demo|extended|edit|version|versao|mix|session|sessions|reverb)\b/g;

/** minúsculas, sem acento e sem pontuação */
export const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['’`´]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const colado = (s: string) => norm(s).replace(/ /g, "");

/** tira do título o que não é nome: "(Official Video)", "[4K]", "(feat. Fulano)", "| Álbum" */
function limparTitulo(t: string) {
  return t
    .replace(new RegExp(`\\s*[([][^)\\]]*(?<![\\p{L}])(?:${TIRA})(?![\\p{L}])[^)\\]]*[)\\]]`, "giu"), "")
    .replace(/\s*[([](?:feat\b\.?|ft\b\.?|part\.\s|with\b|com\b)[^)\]]*[)\]]/gi, "")
    .replace(/\s+(?:feat|ft)\.?\s+.*$/i, "")
    .replace(/\s+[-–—]\s+(?:\d{4}\s+)?remaster\w*.*$/i, "")
    .replace(/\s+[|•]\s+.*$/, "")
    .trim();
}
const limparArtista = (a: string) => a.replace(/\s*-\s*Topic$/i, "").replace(/\s*VEVO$/i, "").trim();

/** as leituras possíveis do que está tocando. Com álbum (Spotify, YouTube Music…) o artista é certo e só vale ele;
    sem álbum costuma ser vídeo, e o nome vem no título: "Artista - Música" ou "Música - Artista" */
export function leituras(m: Tocando): Par[] {
  const a = limparArtista(m.artista), t = limparTitulo(m.titulo) || m.titulo.trim();
  const out: Par[] = [];
  const por = (p: Par) => { if (p.t && p.a && !out.some((x) => x.t === p.t && x.a === p.a)) out.push(p); };
  const segs = t.split(/\s+[-–—]\s+/).map((x) => x.trim()).filter(Boolean);
  const partes = segs.length > 1 ? [segs[0], segs.slice(1).join(" - ")] : t.match(/^(.+?):\s+(.+)$/)?.slice(1);
  if (partes && !m.album && !/^(ao vivo|live|ac[uú]stico|acoustic|remix)\b/i.test(partes[1])) {
    const dois = (x: string, y: string) => {
      // o canal é o próprio artista: tira o nome dele do título
      if (a && mesmoArtista(x, a)) por({ t: y, a });
      else if (a && mesmoArtista(y, a)) por({ t: x, a });
      else { por({ t: y, a: x }); por({ t: x, a: y }); }
    };
    // "Artista - Música - Vídeo Oficial do DVD": o que vem depois do segundo traço é enfeite
    if (segs.length > 2) dois(segs[0], segs[1]);
    else dois(partes[0], partes[1]);
  }
  por({ t, a });
  return out;
}

/** "Fulano & Beltrano feat. Sicrano" -> cada nome, colado e sem acento */
function nomes(a: string) {
  const inteiro = colado(a);
  const cada = a.split(/\s*(?:,|;|\/|&|\+|\bfeat\b\.?|\bft\b\.?|\bpart\b\.?|\bcom\b|\band\b|\be\b|\by\b|\bx\b|\bvs\b\.?)\s*/i).map(colado);
  // "The Beatles" = "Beatles"; canal "SamuelKimMusic" = "Samuel Kim"
  const enxuto = (s: string) => s.replace(/^(the|mc|dj)(?=.{3})/, "").replace(/(?<=.{3})(official|oficial|music|musica|channel|canal|vevo|tv|band|banda)$/, "");
  const virado = a.match(/^([^,&;/]+),\s*([^,&;/]+)$/); // "Kim, Samuel"
  return [...new Set([inteiro, ...cada, ...(virado ? [colado(virado[2] + virado[1])] : [])].map(enxuto))].filter((s) => s.length > 1);
}
/** algum artista em comum */
export function mesmoArtista(a: string, b: string) {
  const x = nomes(a), y = new Set(nomes(b));
  return x.some((n) => y.has(n));
}

/** o nome sem o que vem entre parênteses nem a versão depois do traço */
const miolo = (t: string) => {
  const s = limparTitulo(t).replace(/\b(?:pt|parte)\b\.?(?=\s*(?:\d|[ivx]+\b))/gi, "part")
    .replace(/\s*[([](?!\s*(?:part|vol)\b)[^)\]]*[)\]]/gi, "").replace(/\s+[-–—]\s+(.*)$/, (tudo, r: string) => (norm(r).match(VERSAO) ? "" : tudo)).trim();
  return colado(s || t);
};
export function mesmoTitulo(a: string, b: string) {
  const x = miolo(a), y = miolo(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // uma letra trocada num nome comprido ainda é a mesma música; número diferente ("Parte 2") não
  if (x.replace(/\D/g, "") !== y.replace(/\D/g, "")) return false;
  return Math.min(x.length, y.length) >= 8 && distancia(x, y) <= 1;
}
function distancia(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return 9;
  let ant = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(ant[j] + 1, cur[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = cur;
  }
  return ant[b.length];
}
const versoes = (t: string) => {
  const v = new Set((norm(limparTitulo(t)).match(VERSAO) ?? []).map((x) => (x === "live" ? "ao vivo" : /^acustic/.test(x) ? "acoustic" : x === "versao" ? "version" : x)));
  if (v.size > 1) v.delete("version"); // "Epic Version" = "Epic"
  return [...v].sort().join("|");
};

/** é a mesma música? título E artista têm que bater com a mesma leitura do que está tocando */
export const confere = (r: Lrc, ls: Par[]) => ls.some((l) => mesmoTitulo(r.trackName ?? "", l.t) && mesmoArtista(r.artistName ?? "", l.a));

/** diferença de duração (s) que ainda mantém a letra no tempo */
const FOLGA = 6, FOLGA_VERSAO = 3;
/** escolhe entre os que já passaram em `confere`; a duração diz se os tempos servem para esta gravação */
export function escolher(achados: Lrc[], m: Tocando): Letra {
  const dif = (r: Lrc) => (m.dur > 0 && r.duration ? Math.abs(r.duration - m.dur) : 0);
  const v = versoes(m.titulo);
  const mesma = (r: Lrc) => versoes(r.trackName ?? "") === v;
  const serve = (r: Lrc) => dif(r) <= (mesma(r) ? FOLGA : FOLGA_VERSAO);
  const ordem = [...achados].sort((x, y) => +mesma(y) - +mesma(x) || dif(x) - dif(y));
  for (const r of ordem) {
    if (!serve(r) || !r.syncedLyrics) continue;
    const linhas = lerLrc(r.syncedLyrics);
    if (linhas.length) return { st: "ok", sync: true, linhas };
  }
  if (ordem.some((r) => serve(r) && r.instrumental) && !ordem.some((r) => serve(r) && r.plainLyrics)) return { st: "inst" };
  // a música é essa, mas a gravação é outra (clipe com introdução, ao vivo): a letra vai sem o tempo, que sairia errado
  const txt = ordem.find((r) => r.plainLyrics || r.syncedLyrics);
  if (!txt || /\b(instrumental|karaoke)\b/.test(v)) return { st: "nada" };
  const ls = txt.plainLyrics ? txt.plainLyrics.split(/\r?\n/).map((s) => s.trim()) : lerLrc(txt.syncedLyrics!).map((l) => l.s);
  return { st: "ok", sync: false, linhas: ls.map((s) => ({ t: -1, s })) };
}

export function lerLrc(txt: string) {
  const linhas: Linha[] = [];
  for (const l of txt.split(/\r?\n/)) {
    const tempos = [...l.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
    if (!tempos.length) continue;
    const s = l.replace(/\[[^\]]*\]/g, "").trim();
    for (const x of tempos) linhas.push({ t: Number(x[1]) * 60 + Number(x[2].replace(":", ".")), s });
  }
  return linhas.sort((a, b) => a.t - b.t);
}

const API = "https://lrclib.net/api";
/** procura no LRCLIB e devolve só o que é a mesma música. `falhou`: a rede não respondeu, vale tentar de novo */
export async function procurar(m: Tocando): Promise<{ achados: Lrc[]; falhou: boolean }> {
  let falhou = false;
  const pega = async (rota: string, q: Record<string, string>) => {
    try {
      const r = await fetch(`${API}/${rota}?${new URLSearchParams(q)}`);
      if (r.ok) return await r.json();
      if (r.status !== 404) falhou = true;
    } catch { falhou = true; }
    return null;
  };
  const ls = leituras(m), achados: Lrc[] = [];
  const juntar = (x: unknown) => { for (const r of (Array.isArray(x) ? x : x ? [x] : []) as Lrc[]) if (confere(r, ls)) achados.push(r); };
  const pronto = (inst: boolean) => { const e = escolher(achados, m); return (inst && e.st === "inst") || (e.st === "ok" && e.sync); };
  for (const l of ls) {
    if (m.dur > 0) juntar(await pega("get", { track_name: l.t, artist_name: l.a, ...(m.album ? { album_name: m.album } : {}), duration: String(Math.round(m.dur)) }));
    if (pronto(false)) break;
    juntar(await pega("search", { track_name: l.t, artist_name: l.a }));
    if (pronto(true)) break;
  }
  // o banco pode ter o nome escrito de outro jeito: busca solta, com a mesma conferência
  if (!achados.length && ls.length) juntar(await pega("search", { q: `${ls[0].a} ${ls[0].t}` }));
  return { achados, falhou };
}
