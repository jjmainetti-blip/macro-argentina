// v264 · Principales preocupaciones de los argentinos (Series históricas).
// Ipsos «What Worries the World» (mensual) + Latinobarómetro (anual). La base va embebida en worries-history.mjs;
// el job busca los informes Argentina de Ipsos posteriores a la base y lee el ranking de los 18 temas del mes.
import { WORRIES_IPSOS_BASE, WORRIES_LB, expandMonthly } from './worries-history.mjs';

const IPSOS_DOCS = 'https://www.ipsos.com/sites/default/files/ct/news/documents/';
const MON3 = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const WORRY_KEYS = [
  ['desempleo', /desempleo|desocupaci|unemployment/i], ['pobreza', /pobreza|poverty/i], ['inseguridad', /crimen|delito|delincuencia|crime/i],
  ['inflacion', /inflaci|inflation/i], ['corrupcion', /corrupci|corruption/i], ['educacion', /educaci|education/i],
  ['salud', /atenci.n\s*m.dica|salud|sanidad|healthcare/i], ['impuestos', /impuestos|taxes/i], ['declive', /declive moral|moral decline/i],
  ['inmigracion', /inmigraci|immigration/i], ['credito', /cr.dito|credit/i], ['extremismo', /extremismo|extremism/i],
  ['programas', /programas sociales|social programmes/i], ['terrorismo', /terrorismo|terrorism/i], ['clima', /cambio\s*clim|climate/i],
  ['ambiente', /medio\s*ambiente|environment/i], ['covid', /coronavirus|covid/i], ['conflicto', /conflicto militar|military conflict/i]
];
const ymAdd = (ym, n) => { const [y, m] = ym.split('-').map(Number), t = y * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };

// ---------- PDF: texto con posición (Tm/cm), sin dependencias ----------
async function inflate(bytes) {
  const ds = new DecompressionStream('deflate'), w = ds.writable.getWriter(), r = ds.readable.getReader();
  w.write(bytes).catch(() => { }); w.close().catch(() => { });
  const parts = []; let len = 0;
  try { for (;;) { const { done, value } = await r.read(); if (done) break; parts.push(value); len += value.length; } } catch { }
  const all = new Uint8Array(len); let o = 0; for (const p of parts) { all.set(p, o); o += p.length; }
  return new TextDecoder('latin1').decode(all);
}
async function* pdfStreams(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf), latin = new TextDecoder('latin1').decode(u8);
  let pos = 0;
  for (;;) {
    const s = latin.indexOf('stream', pos); if (s < 0) return;
    if (latin.slice(s - 3, s) === 'end') { pos = s + 6; continue; }
    const dict = latin.slice(latin.lastIndexOf('<<', s), s);
    let start = s + 6; if (latin[start] === '\r') start++; if (latin[start] === '\n') start++;
    const e = latin.indexOf('endstream', start); if (e < 0) return; pos = e + 9;
    if (!/FlateDecode/.test(dict) || /\/Subtype\s*\/Image|\/Length1/.test(dict)) continue;
    const L = dict.match(/\/Length\s+(\d+)(?!\s+\d+\s+R)/);
    let end = L ? Math.min(start + Number(L[1]), e) : e;
    if (!L) while (end > start && (u8[end - 1] === 10 || u8[end - 1] === 13)) end--;
    try { const t = await inflate(u8.subarray(start, end)); if (/T[jJ]/.test(t)) yield t; } catch { }
  }
}
const unesc = s => s.replace(/\\(\d{1,3}|.)/g, (_, c) => /^\d+$/.test(c) ? String.fromCharCode(parseInt(c, 8)) : ({ n: ' ', r: '', t: ' ' }[c] ?? c));
export function positionedText(c) {
  const out = [], re = /\[((?:\\.|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*Tj|(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(Tm|cm)\b|(?:^|\s)(q|Q|BT)(?=\s)/g;
  let m, tm = [1, 0, 0, 1, 0, 0], ctm = [1, 0, 0, 1, 0, 0]; const st = [];
  const at = () => [ctm[0] * tm[4] + ctm[2] * tm[5] + ctm[4], ctm[1] * tm[4] + ctm[3] * tm[5] + ctm[5]];
  while ((m = re.exec(c))) {
    if (m[1] != null) { const p = at(); out.push([p[0], p[1], [...m[1].matchAll(/\(((?:\\.|[^\\)])*)\)/g)].map(x => unesc(x[1])).join('')]); }
    else if (m[2] != null) { const p = at(); out.push([p[0], p[1], unesc(m[2])]); }
    else if (m[9]) { const M = m.slice(3, 9).map(Number); if (m[9] === 'Tm') tm = M; else ctm = [ctm[0] * M[0] + ctm[2] * M[1], ctm[1] * M[0] + ctm[3] * M[1], ctm[0] * M[2] + ctm[2] * M[3], ctm[1] * M[2] + ctm[3] * M[3], ctm[0] * M[4] + ctm[2] * M[5] + ctm[4], ctm[1] * M[4] + ctm[3] * M[5] + ctm[5]]; }
    else if (m[10] === 'q') st.push(ctm.slice()); else if (m[10] === 'Q') ctm = st.pop() || [1, 0, 0, 1, 0, 0]; else if (m[10] === 'BT') tm = [1, 0, 0, 1, 0, 0];
  }
  return out;
}
// Página «Preocupaciones de Argentina»: ranking de los 18 temas (nombre a la izquierda, % a la derecha, misma altura).
export function parseRanking(texts) {
  const all = texts.map(t => t[2]).join('');
  if (!/Preocupaci/i.test(all) || !/ARGENTINA|Argentina/.test(all) || /MUNDO|WORLD/.test(all.replace(/What Worries the World|Qu. preocupa al mundo|Lo que preocupa al mundo/gi, ''))) return null;
  const vals = texts.filter(t => /^\s*\d{1,3}\s*%\s*$/.test(t[2])), names = texts.filter(t => !/%/.test(t[2]) && /[a-záéíóú]/i.test(t[2]));
  if (vals.length < 12) return null;
  const out = {};
  for (const v of vals) {
    const row = names.filter(t => Math.abs(t[1] - v[1]) < 4 && t[0] < v[0]).sort((a, b) => a[0] - b[0]).map(t => t[2]).join('');
    const k = WORRY_KEYS.find(([, re]) => re.test(row));
    if (k && out[k[0]] === undefined) out[k[0]] = parseInt(v[2], 10);
  }
  return Object.keys(out).length >= 12 ? out : null;
}
export async function ipsosRanking(buf) {
  for await (const t of pdfStreams(buf)) { const r = parseRanking(positionedText(t)); if (r) return r; }
  return null;
}
// Nombres usados por Ipsos Argentina en 2025–2026 (el PDF sale en la carpeta del mes del dato o del siguiente).
export function ipsosCandidates(ym) {
  const [y, m] = ym.split('-').map(Number), mon = `${MON3[m - 1]}%20${String(y % 100).padStart(2, '0')}`, base = 'Argentina%20Report%20-%20What%20Worries%20the%20World%20';
  const out = [];
  for (const f of [ymAdd(ym, 1), ym]) for (const n of [`${mon}_ESP`, `${mon}%20-%20ESP`, `${mon}%20ESP`]) out.push(`${IPSOS_DOCS}${f}/${base}${n}.pdf`);
  return out;
}
const UA = { 'user-agent': 'Mozilla/5.0 (macrodatos.ar)' };
// 200 se guarda 30 días y 404 seis horas en la caché de Cloudflare: los reintentos no vuelven a golpear a Ipsos.
const CF = { cacheTtlByStatus: { '200-299': 2592000, '404': 21600, '500-599': 0 } };
async function edgeOnce(key, sec) {
  try {
    const c = globalThis.caches?.default; if (!c) return true;
    const k = new Request(`https://macrodatos.internal/${key}`); if (await c.match(k)) return false;
    await c.put(k, new Response('1', { headers: { 'cache-control': `max-age=${sec}` } })); return true;
  } catch { return true; }
}

export async function worriesJob(now = new Date()) {
  const monthly = {};
  for (const [k, c] of Object.entries(WORRIES_IPSOS_BASE)) monthly[k] = expandMonthly(c);
  const out = {
    status: 'ok', source: 'Ipsos — What Worries the World (Argentina) · Corporación Latinobarómetro',
    ipsos: { monthly, url: 'https://www.ipsos.com/es-ar', question: '¿Cuáles tres de los siguientes temas le resultan más preocupantes en su país?', topics: 18 },
    latinobarometro: { annual: WORRIES_LB, url: 'https://www.latinobarometro.org/analisis-online', question: 'En su opinión, ¿cuál considera Ud. que es el problema más importante en el país?' }
  };
  const lastBase = Object.values(monthly).map(m => Object.keys(m).sort().at(-1)).sort().at(-1);
  const prevYm = ymAdd(now.toISOString().slice(0, 7), -1);
  // Como mucho una búsqueda cada 6 horas; el snapshot (fusión profunda) conserva los meses encontrados antes.
  if (lastBase >= prevYm || !(await edgeOnce('worries-ipsos-check', 21600))) return out;
  const found = {};
  for (let ym = ymAdd(lastBase, 1), n = 0; ym <= prevYm && n < 4; ym = ymAdd(ym, 1), n++) {
    for (const u of ipsosCandidates(ym)) {
      try {
        const r = await fetch(u, { headers: UA, cf: CF }); if (!r.ok) continue;
        const R = await ipsosRanking(await r.arrayBuffer());
        if (R) { for (const [k, v] of Object.entries(R)) (monthly[k] ??= {})[ym] = v; found[ym] = u; }
        break;
      } catch { }
    }
  }
  if (Object.keys(found).length) out.ipsos.latestReports = found;
  return out;
}
