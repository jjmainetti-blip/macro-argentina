// v128 · Fuentes en vivo para tarjetas que antes dependían sólo de la línea de base incluida en el sitio.
// Cada función devuelve el mismo formato que usa el frontend y nunca inventa meses: si la fuente no
// responde, el handler conserva el último snapshot guardado (KV) o la línea de base.
import { one as cementMonth } from './cement-monthly.mjs';
import { indecApiEnabled, povertyApi, agrees } from './indec-api.mjs';

const UA_BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
const SERIES = 'https://apis.datos.gob.ar/series/api/series/';
const MONTHS = { enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8, septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12 };
const ym = (y, m) => `${y}-${String(m).padStart(2, '0')}`;
const num = s => Number(String(s).replace(/\./g, '').replace(',', '.'));

async function fetchWithTimeout(url, opts = {}, ms = 20000) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try {
    const r = await fetch(url, { ...opts, signal: c.signal, headers: { 'user-agent': UA_BROWSER, 'accept-language': 'es-AR,es;q=.9', ...(opts.headers || {}) } });
    if (!r.ok) throw new Error(`${r.status} ${url}`);
    return r;
  } finally { clearTimeout(t); }
}
async function seriesMap(id, start) {
  const end = new Date(); end.setUTCFullYear(end.getUTCFullYear() + 1);
  const url = `${SERIES}?ids=${encodeURIComponent(id)}&start_date=${start}&end_date=${end.toISOString().slice(0, 10)}&limit=1000&sort=desc&format=json&metadata=none`;
  const j = await (await fetchWithTimeout(url, { headers: { accept: 'application/json' } })).json();
  const out = {};
  for (const [d, v] of j.data || []) if (v !== null && Number.isFinite(Number(v))) out[String(d).slice(0, 7)] = Number(v);
  return out;
}

// ---------- Patentamientos 0 km: comunicado mensual de ACARA (API pública de su sitio) ----------
// El artículo dice: "…vehículos patentados durante septiembre de 2026 ascendió a 49.814 unidades, … en
// septiembre de 2025 se habían registrado 56.241 unidades. Si la comparación es contra agosto, … 45.003 unidades."
export function parseAcaraArticle(text) {
  const t = String(text || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  if (/motoveh|maquinaria|tractor/i.test(t.slice(0, 300))) return null;
  const M = '(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)';
  const m = t.match(new RegExp(`patentad[oa]s?\\s+(?:durante|en)\\s+(?:el mes de\\s+)?${M}\\s+(?:de|del)\\s+(20\\d{2})[^.]{0,80}?([\\d.]{4,9})\\s+unidades`, 'i'));
  if (!m) return null;
  const mon = MONTHS[m[1].toLowerCase()], year = +m[2], units = num(m[3]);
  const out = { ym: ym(year, mon), units, history: { [ym(year, mon)]: units } };
  const py = t.match(new RegExp(`en\\s+${M}\\s+(?:de|del)\\s+(${year - 1})\\s+se\\s+habían\\s+(?:registrado|patentado)\\s+([\\d.]{4,9})`, 'i'));
  if (py && MONTHS[py[1].toLowerCase()] === mon) out.history[ym(year - 1, mon)] = num(py[3]);
  const prevMon = mon === 1 ? 12 : mon - 1, prevYear = mon === 1 ? year - 1 : year;
  const pm = t.match(new RegExp(`contra\\s+${M}[^.]{0,160}?([\\d.]{4,9})\\s+unidades`, 'i'));
  if (pm && MONTHS[pm[1].toLowerCase()] === prevMon) out.history[ym(prevYear, prevMon)] = num(pm[2]);
  return out;
}
export async function autosLive() {
  const j = await (await fetchWithTimeout('https://api.acara.org.ar/api/v1/views/index', { headers: { accept: 'application/json' } })).json();
  const arts = (j?.data?.articles || []).filter(a => /patent/i.test(`${a.title} ${a.content}`));
  let best = null;
  for (const a of arts) {
    const p = parseAcaraArticle(`${a.title}. ${a.content}`);
    if (p && (!best || p.ym > best.ym)) best = { ...p, published: a.date || null, title: a.title };
  }
  if (!best) throw new Error('ACARA: no se encontró el comunicado de patentamientos');
  const prev = best.history[`${+best.ym.slice(0, 4) - 1}${best.ym.slice(4)}`];
  return {
    status: 'ok', source: 'ACARA — comunicado mensual de patentamientos', sourceUrl: 'https://www.acara.org.ar/',
    history: { 'Patentamientos (unidades)': best.history },
    latest: { ym: best.ym, units: best.units, yoy: prev ? Math.round((best.units / prev - 1) * 1000) / 10 : null, published: best.published }
  };
}

// ---------- Inflación CABA (IPCBA, IDECBA) vía Datos Argentina ----------
export async function ipcCabaLive() {
  // v157 · Si Datos Argentina no responde (suele cortarse por tiempo), se parte de la serie del respaldo local y se
  // completa igual con el informe de IDECBA; antes, el error cortaba todo y el dato nuevo nunca llegaba.
  let lv = {}, history = {}, base = 'Datos Argentina', baseError = null;
  try {
    lv = await seriesMap('193.2_NIVEL_GENERAL_2021_0_13_2', '2020-12-01');
    const ks = Object.keys(lv).sort();
    // v170 · Datos Argentina a veces devuelve la serie con meses salteados: la variación sólo se calcula entre meses
    // consecutivos (antes, un hueco hacía que un mes mostrara la suba de dos, p. ej. 3,6% en vez de 1,8%).
    const nextYm = k => { const [y, m] = k.split('-').map(Number); return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`; };
    for (let i = 1; i < ks.length; i++) if (nextYm(ks[i - 1]) === ks[i]) history[ks[i]] = Math.round((lv[ks[i]] / lv[ks[i - 1]] - 1) * 1000) / 10;
    if (Object.keys(history).length < 24) throw new Error('IPCBA: serie incompleta');
    // Los meses del respaldo local (verificados contra los informes de IDECBA) tienen prioridad.
    const { BUNDLED_SOURCES } = await import('./bundled-history.mjs');
    for (const [k, v] of Object.entries(BUNDLED_SOURCES?.ipcCaba?.history || {})) if (Number.isFinite(Number(v))) history[k] = Number(v);
  } catch (e) {
    baseError = String(e?.message || e).slice(0, 120); base = 'respaldo local';
    const { BUNDLED_SOURCES } = await import('./bundled-history.mjs');
    history = { ...(BUNDLED_SOURCES?.ipcCaba?.history || {}) }; lv = {};
    let v = 100; for (const k of Object.keys(history).sort()) { v *= 1 + history[k] / 100; lv[k] = Math.round(v * 1e4) / 1e4; }
    if (Object.keys(history).length < 24) throw e;
  }
  const out = { status: 'ok', source: `IDECBA — IPCBA Nivel General (vía ${base})`, sourceUrl: 'https://www.estadisticaciudad.gob.ar/', history, index: lv, ...(baseError ? { baseError } : {}) };
  // v156 · Informe de resultados de IDECBA ("IPCBA. Ciudad de Buenos Aires. <Mes> de <Año>", PDF ir_AAAA_NNNN.pdf):
  // completa los meses que falten y da la fecha exacta de publicación (también del último mes ya cargado).
  try {
    const now = new Date(Date.now() - 3 * 3600e3), cur = ym(now.getUTCFullYear(), now.getUTCMonth() + 1);
    const shift = (k, d) => { const [y, m] = k.split('-').map(Number), t = y * 12 + m - 1 + d; return ym(Math.floor(t / 12), t % 12 + 1); };
    const last = Object.keys(history).sort().at(-1);
    for (let k = shift(cur, -2) < last ? last : shift(cur, -2); k < cur; k = shift(k, 1)) {
      const r = await ipcbaReport(k); if (!r) { if (!history[k]) break; continue; }
      const prev = shift(k, -1);
      // El informe oficial de IDECBA manda sobre cualquier otro cálculo del mes.
      if (history[k] !== r.mom) { history[k] = r.mom; if (lv[prev]) lv[k] = Math.round(lv[prev] * (1 + r.mom / 100) * 1e4) / 1e4; }
      out.latest = { ym: k, mom: r.mom, yoy: r.yoy, ytd: r.ytd, published: r.published, sourceUrl: r.pdf };
      out.source = `IDECBA — IPCBA Nivel General (informe de resultados; serie histórica vía ${base})`;
    }
  } catch (e) { out.idecbaError = String(e?.message || e).slice(0, 160); }
  if (!out.latest?.published && IPCBA_LAST_ERR.v) out.idecbaError = IPCBA_LAST_ERR.v;
  return out;
}
// Prueba de conexión con IDECBA (para /api/status?probe=idecba).
export async function probeIdecba() {
  const t0 = Date.now(), now = new Date(Date.now() - 3 * 3600e3), m = now.getUTCMonth() === 0 ? 12 : now.getUTCMonth(), y = now.getUTCMonth() === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear();
  try { const r = await ipcbaReportFetch(ym(y, m)); return { ok: !!r, ms: Date.now() - t0, result: r }; } catch (e) { return { ok: false, ms: Date.now() - t0, error: String(e?.message || e) }; }
}
// Memoria por isolate: el informe de un mes se descarga una sola vez cada 6 h.
const IPCBA_MEMO = new Map(), IPCBA_LAST_ERR = { v: null };
const MES_SLUG = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function parseIpcbaReport(text, mesName) {
  const t = String(text || '').replace(/\s+/g, ' ').replace(/ - /g, '');
  const m = t.match(new RegExp(`Durante el mes de ${mesName} el [ÍI]ndice de Precios al Consumidor de la Ciudad[^%]{0,160}?registr[óo] (?:un|una) (incremento|alza|suba|aumento|descenso|baja|ca[íi]da|variaci[óo]n) de (-?[\\d]+,\\d+) ?%`, 'i'));
  if (!m) return null;
  const mom = Number(m[2].replace(',', '.')) * (/descenso|baja|ca[íi]da/i.test(m[1]) ? -1 : 1);
  if (!Number.isFinite(mom) || Math.abs(mom) > 30) return null;
  const yoy = t.match(/interanual[^%]{0,60}?se ubic[óo] en (-?[\d.]+,\d+) ?%/i), ytd = t.match(/acumulando en los primeros[^%]{0,700}?(?:suba|alza|incremento) de (-?[\d.]+,\d+) ?%/i);
  const n = x => x ? Number(x[1].replace(/\./g, '').replace(',', '.')) : null;
  return { mom, yoy: n(yoy), ytd: n(ytd) };
}
async function ipcbaReport(period) {
  const hit = IPCBA_MEMO.get(period); if (hit && Date.now() - hit.at < (hit.v ? 6 * 3600e3 : 10 * 60e3)) { if (!hit.v && hit.err) IPCBA_LAST_ERR.v = hit.err; return hit.v; }
  let v = null, err = null; try { v = await ipcbaReportFetch(period); if (!v) err = 'informe sin el dato'; } catch (e) { err = String(e?.message || e).slice(0, 140); }
  IPCBA_MEMO.set(period, { at: Date.now(), v, err }); if (err) IPCBA_LAST_ERR.v = `${period}: ${err}`; return v;
}
async function ipcbaReportFetch(period) {
  const [y, m] = period.split('-').map(Number), mes = MES_SLUG[m - 1];
  // v270 · En dic-2026 IDECBA cambió el título y la dirección del informe («IPCBA. Índice de Precios al Consumidor.
  // Noviembre de 2026», …/ipcba-indice-de-precios-al-consumidor-noviembre-de-2026/) y la dirección vieja dejó de
  // responder. Ahora se busca la publicación por la API de WordPress del sitio y el PDF entre sus adjuntos; las páginas
  // HTML (nombre nuevo y viejo) quedan como respaldo.
  const site = 'https://www.estadisticaciudad.gob.ar/eyc';
  const isPdf = u => /\/wp-content\/uploads\/\d{4}\/\d{2}\/ir_\d{4}_\d+\.pdf$/i.test(u || '');
  let pdf = null, restErr = null;
  try {
    const r = await fetchWithTimeout(`${site}/wp-json/wp/v2/publicacion?search=${encodeURIComponent(`IPCBA ${mes} de ${y}`)}&_fields=id,slug,title&per_page=10`, {}, 15000);
    const list = await r.json();
    const want = new RegExp(`${mes}[\\s-]+de[\\s-]+${y}`, 'i');
    const hit = (Array.isArray(list) ? list : []).find(p => /ipcba/i.test(`${p?.slug} ${p?.title?.rendered}`) && (want.test(p?.title?.rendered || '') || want.test(p?.slug || '')) && !/incidencia|precios medios|aperturas|canasta/i.test(p?.title?.rendered || ''));
    if (!hit) return null; // todavía no se publicó
    const mr = await fetchWithTimeout(`${site}/wp-json/wp/v2/media?parent=${hit.id}&_fields=source_url,mime_type&per_page=20`, {}, 15000);
    const media = await mr.json();
    pdf = (Array.isArray(media) ? media : []).map(x => x?.source_url).find(isPdf) || null;
    if (!pdf) restErr = 'publicación sin PDF adjunto';
  } catch (e) { restErr = `API: ${e?.message || e}`; }
  if (!pdf) {
    for (const slug of [`ipcba-indice-de-precios-al-consumidor-${mes}-de-${y}`, `ipcba-ciudad-de-buenos-aires-${mes}-de-${y}`]) {
      let r; try { r = await fetchWithTimeout(`${site}/publicaciones/${slug}/`, {}, 20000); } catch (e) { if (/^404 /.test(String(e?.message))) continue; restErr = `${restErr ? restErr + ' · ' : ''}página: ${e?.message || e}`; continue; }
      const html = await r.text();
      pdf = (html.match(/https?:\/\/www\.estadisticaciudad\.gob\.ar\/eyc\/wp-content\/uploads\/\d{4}\/\d{2}\/ir_\d{4}_\d+\.pdf/) || [])[0] || null;
      if (pdf) break;
    }
    if (!pdf) { if (restErr) throw new Error(restErr); return null; }
  }
  let pr; try { pr = await fetchWithTimeout(pdf, {}, 40000); } catch (e) { throw new Error(`PDF: ${e?.message || e}`); }
  const { pdfText } = await import('./pdf-text.mjs');
  const x = parseIpcbaReport(await pdfText(await pr.arrayBuffer(), 400), mes); if (!x) throw new Error('no se encontró la variación mensual en el PDF');
  // Fecha de publicación: Last-Modified del PDF (momento en que IDECBA lo subió), en hora argentina.
  let pd = null; const lm = Date.parse(pr.headers.get('last-modified') || '');
  if (Number.isFinite(lm)) pd = new Date(lm - 3 * 3600e3).toISOString().slice(0, 10);
  return { ...x, pdf, published: pd };
}

// ---------- Pobreza (INDEC EPH, personas, total aglomerados) vía Datos Argentina ----------
// La serie fecha los semestres así: AAAA-07 = 1.er semestre de AAAA; AAAA-01 = 2.º semestre de AAAA-1.
export async function povertyLive() {
  const semesters = {}; let daErr = null;
  try {
    const raw = await seriesMap('64.2_POBLACION_NUA_0_0_34_74', '2016-01-01');
    for (const [k, v] of Object.entries(raw)) {
      const y = +k.slice(0, 4), m = +k.slice(5, 7);
      const key = m >= 7 ? `${y}-S1` : `${y - 1}-S2`;
      semesters[key] = Math.round((v <= 1 ? v * 100 : v) * 10) / 10;
    }
  } catch (e) { daErr = e; }
  // v239: API del INDEC (pobreza_eph, total de aglomerados): llega el mismo día del informe; Datos Argentina queda de control y respaldo.
  let indecApi = null, extra = {};
  if (indecApiEnabled()) try {
    const a = await povertyApi(), check = agrees(semesters, a.persons, 'pct'); indecApi = { used: false, check, diag: a.apiDiag };
    if (check.ok && Object.keys(a.persons).length) { Object.assign(semesters, a.persons); indecApi.used = true; extra = { households: a.households, indigencePersons: a.indigencePersons, indigenceHouseholds: a.indigenceHouseholds }; }
  } catch (e) { indecApi = { used: false, error: String(e?.message || e).slice(0, 120) }; }
  if (Object.keys(semesters).length < 8) throw daErr || new Error('Pobreza: serie incompleta');
  const via = indecApi?.used ? 'API INDEC' : 'Datos Argentina';
  return { status: 'ok', source: `INDEC — EPH, incidencia de la pobreza en personas (vía ${via})`, sourceUrl: indecApi?.used ? 'https://api.indec.gob.ar/' : 'https://www.indec.gob.ar/', semesters, ...extra, ...(indecApi ? { indecApi } : {}) };
}

// ---------- Despachos de cemento (AFCP) ----------
// Se revisan los últimos meses hacia adelante; cada página mensual de AFCP trae la variación interanual.
export async function cementLive() {
  const now = new Date(), monthly = {}; let latest = null;
  let y = now.getUTCFullYear(), m = now.getUTCMonth() + 1 - 3; if (m < 1) { m += 12; y--; }
  for (let i = 0; i < 4; i++) {
    try { const x = await cementMonth(y, m); if (x) { monthly[x.period] = x.yoy; if (!latest || x.period > latest.ym) latest = { ym: x.period, yoy: x.yoy, tons: x.tons ?? null, status: x.status, sourceUrl: x.sourceUrl }; } } catch { }
    m++; if (m === 13) { m = 1; y++; }
  }
  if (!Object.keys(monthly).length) throw new Error('AFCP: sin meses nuevos');
  return { status: 'ok', source: 'AFCP — Despacho Nacional de Cemento', sourceUrl: 'https://www.afcp.org.ar/despacho-mensual', monthlyYoy: monthly, ...(latest ? { latest } : {}) };
}

// ---------- v137 · Ventas minoristas pyme (CAME, Índice de Ventas Minoristas) ----------
// El comunicado mensual dice, por ejemplo: "En septiembre, las ventas minoristas pyme registraron una suba real del
// 0,3% interanual, mientras que cayeron un 1,2% respecto de agosto. En lo que va del año la retracción acumulada es
// del 2,1%." La fecha de publicación ("04 de Octubre 2026") fija el año del mes informado.
const CAME = 'https://www.redcame.org.ar';
const UP = /(suba|subieron|sube|aument|alza|increment|crec|mejor|repunt|avanz|expansi)/i, DOWN = /(ca[ií]d|cayeron|cae|baj|descen|retrac|retroce|disminu|merm|contrac)/i;
const signOf = (verb, v) => DOWN.test(verb) && !UP.test(verb) ? -v : v;
const lastVerb = s => [...String(s).matchAll(/[a-záéíóúñ]+/gi)].map(x => x[0]).filter(w => UP.test(w) || DOWN.test(w)).at(-1) || '';
const ACC = { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú', A: 'Á', E: 'É', I: 'Í', O: 'Ó', U: 'Ú' };
export function parseCameArticle(html) {
  const t = String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ')
    .replace(/&([aeiouAEIOU])acute;/g, (_, c) => ACC[c]).replace(/&ntilde;/g, 'ñ').replace(/&Ntilde;/g, 'Ñ').replace(/&uuml;/g, 'ü').replace(/&(nbsp|mdash|ndash|ldquo|rdquo|laquo|raquo);/g, ' ').replace(/&#\d+;/g, ' ').replace(/\s+/g, ' ');
  const M = '(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)';
  const head = t.match(new RegExp(`ventas minoristas pymes?\\s+(\\w+)\\s+(?:un\\s+)?([\\d.,]+)\\s*%\\s*(?:interanual|anual)\\s+en\\s+${M}`, 'i'));
  if (!head) return null;
  // Fecha de publicación: la primera "dd de Mes AAAA" después del título.
  const pub = t.slice(head.index).match(new RegExp(`(\\d{1,2})\\s+de\\s+${M}\\s+(20\\d{2})`, 'i'));
  if (!pub) return null;
  const mon = MONTHS[head[3].toLowerCase()], pm = MONTHS[pub[2].toLowerCase()], py = +pub[3];
  const year = mon > pm ? py - 1 : py;   // diciembre se publica en enero del año siguiente
  const out = { ym: ym(year, mon), yoy: signOf(head[1], num(head[2])), published: `${py}-${String(pm).padStart(2, '0')}-${String(+pub[1]).padStart(2, '0')}` };
  const prevName = Object.keys(MONTHS).filter(k => MONTHS[k] === (mon === 1 ? 12 : mon - 1)).join('|');
  const momRe = new RegExp(`(mes anterior|intermensual|(?:respecto|frente|en relaci[oó]n|contra)\\s+(?:de\\s+|a\\s+|al\\s+)?(?:mes de\\s+)?(?:${prevName})\\b)`, 'i');
  for (const sen of t.slice(head.index).split(/(?<=[.;])\s+/)) {
    if (/online|puntos porcentuales|rubro|sector/i.test(sen)) continue;
    const nums = [...sen.matchAll(/([\d.,]+)\s*%/g)].filter(x => !/^\s*%?\s*(?:interanual|anual)/i.test(sen.slice(x.index + x[0].length, x.index + x[0].length + 14)));
    const acc = sen.search(/acumul/i);
    const ph = sen.match(momRe);
    if (out.mom === undefined && ph) {
      const cand = nums.filter(x => acc < 0 || x.index < acc || ph.index > acc).sort((p, q) => Math.abs(p.index - ph.index) - Math.abs(q.index - ph.index))[0];
      if (cand) out.mom = signOf(lastVerb(sen.slice(Math.max(0, cand.index - 70), cand.index)) || lastVerb(sen.slice(0, ph.index)), num(cand[1]));
    }
    if (out.ytd === undefined && acc >= 0) {
      const cand = nums.find(x => x.index > acc) || nums.filter(x => x.index < acc).at(-1);
      if (cand) out.ytd = signOf(lastVerb(sen.slice(Math.max(0, Math.min(acc, cand.index) - 30), Math.max(acc, cand.index))), num(cand[1]));
    }
  }
  return Number.isFinite(out.yoy) ? out : null;
}
export async function cameLive() {
  const links = new Set();
  for (const p of ['/prensa', '/novedades']) {
    try {
      const html = await (await fetchWithTimeout(CAME + p, {}, 12000)).text();
      for (const m of html.matchAll(/href="((?:https?:\/\/(?:www\.)?redcame\.org\.ar)?\/(?:prensa|novedades)\/\d+\/las-ventas-minoristas-pymes?-[^"]*interanual[^"]*)"/gi)) links.add(m[1].startsWith('http') ? m[1] : CAME + m[1]);
    } catch { }
  }
  if (!links.size) throw new Error('CAME: no se encontró el comunicado de ventas minoristas');
  let best = null;
  for (const u of [...links].slice(0, 4)) {
    try { const p = parseCameArticle(await (await fetchWithTimeout(u, {}, 12000)).text()); if (p && (!best || p.ym > best.ym)) best = { ...p, url: u }; } catch { }
  }
  if (!best) throw new Error('CAME: no se pudo leer el comunicado');
  const monthlyYoy = { [best.ym]: best.yoy }, monthlySaMom = Number.isFinite(best.mom) ? { [best.ym]: best.mom } : {};
  return { status: 'ok', source: 'CAME — Índice de Ventas Minoristas Pyme', sourceUrl: best.url, monthlyYoy, monthlySaMom, latest: best };
}

// v169 · Consumo masivo de Scentia. La consultora no publica sus resultados en una página fija: se difunden por la
// prensa (≈ día 22 del mes siguiente). Se leen los títulos de Google Noticias y se toma la variación interanual del
// mes más reciente sólo si al menos dos medios distintos coinciden (así se descartan títulos con la variación mensual).
const MESES_SC = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
export function parseScentiaHeadlines(items) {
  const cands = new Map();
  for (const it of items) {
    const t = String(it.title || '').replace(/\s+/g, ' ');
    if (!/consumo masivo/i.test(t)) continue;
    let m = t.match(/consumo masivo\b.*?\b(cay[óo]|cae|baj[óo]|retrocedi[óo]|se contrajo|se hundi[óo]|se desplom[óo]|creci[óo]|crece|subi[óo]|aument[óo]|repunt[óo]|avanz[óo]|se recuper[óo])\s+(?:un\s+|el\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s*%(?:\s+interanual)?\s+(?:en|durante)\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)/i);
    // v250: "cerró octubre con una leve suba interanual del 0,9%"
    const m2 = !m && t.match(/consumo masivo\b.*?\b(?:cerr[óo]|termin[óo]|en)\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)\s+con\s+(?:una?\s+)?(?:leve\s+|fuerte\s+|nueva\s+)?(suba|alza|crecimiento|aumento|ca[íi]da|baja|retroceso|contracci[óo]n)\s+interanual\s+(?:de(?:l)?\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s*%/i);
    if (!m && !m2) continue;
    if (m2) { const neg2 = /ca[íi]da|baja|retroceso|contracci/i.test(m2[2]); m = [m2[0], neg2 ? 'cayó' : 'creció', m2[3], m2[1]]; }
    if (/mensual|respecto (?:al|del) mes anterior|contra (?:el mes|julio|junio)/i.test(t) && !/interanual/i.test(t)) continue;
    const neg = /cay|cae|baj|retroced|contrajo|hundi|desplom/i.test(m[1]);
    const v = (neg ? -1 : 1) * Number(m[2].replace(',', '.'));
    const mi = MESES_SC.indexOf(m[3].toLowerCase().replace('setiembre', 'septiembre'));
    const pub = new Date(it.pubDate || Date.now()); if (Number.isNaN(pub.getTime())) continue;
    let y = pub.getUTCFullYear(); if (mi > pub.getUTCMonth()) y--;
    const ym = `${y}-${String(mi + 1).padStart(2, '0')}`;
    // v290: el dato de un mes nunca se publica en ese mismo mes (Scentia informa el mes anterior).
    if (ym >= `${pub.getUTCFullYear()}-${String(pub.getUTCMonth() + 1).padStart(2, '0')}`) continue;
    const acc = t.match(/acumula(?:\s+una?)?\s+(baja|ca[íi]da|retroceso|contracci[óo]n|suba|alza|crecimiento|aumento)\s+(?:de(?:l)?\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s*%/i);
    const ytd = acc ? (/baja|ca[íi]da|retroceso|contracci/i.test(acc[1]) ? -1 : 1) * Number(acc[2].replace(',', '.')) : null;
    const key = `${ym}|${v}`, src = String(it.source || it.link || '').toLowerCase();
    const c = cands.get(key) || { ym, yoy: v, ytd: null, sources: new Set(), published: null, interanual: false };
    c.sources.add(src || t); if (ytd !== null) c.ytd = ytd; if (/interanual/i.test(t)) c.interanual = true;
    const pd = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(pub);
    if (!c.published || pd < c.published) c.published = pd;
    cands.set(key, c);
  }
  const ok = [...cands.values()].filter(c => c.sources.size >= 2 || (c.interanual && c.sources.size >= 1 && c.ytd !== null));
  ok.sort((a, b) => b.ym.localeCompare(a.ym) || b.sources.size - a.sources.size);
  // v250: el acumulado del año suele venir en otro título ("…acumula una caída del 2,3% en el año"): se toma el valor que
  // más se repite entre las notas publicadas hasta 4 días después del dato.
  for (const c of ok) {
    if (c.ytd !== null) continue;
    const votes = new Map();
    for (const it of items) {
      const t = String(it.title || ''); if (!/consumo masivo/i.test(t)) continue;
      const a = t.match(/acumula(?:\s+una?)?\s+(baja|ca[íi]da|retroceso|contracci[óo]n|suba|alza|crecimiento|aumento)\s+(?:de(?:l)?\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s*%\s+en\s+(?:el\s+)?(?:año|lo que va del año|\d{4})/i); if (!a) continue;
      const pd = new Date(it.pubDate || 0); if (Number.isNaN(pd.getTime())) continue;
      const d = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(pd);
      if (c.published && (d < c.published || d > new Date(Date.parse(c.published) + 4 * 864e5).toISOString().slice(0, 10))) continue;
      const v = (/baja|ca[íi]da|retroceso|contracci/i.test(a[1]) ? -1 : 1) * Number(a[2].replace(',', '.'));
      votes.set(v, (votes.get(v) || 0) + 1);
    }
    const best = [...votes.entries()].sort((x, y) => y[1] - x[1])[0]; if (best) c.ytd = best[0];
  }
  // v250: variación mensual ("…con una suba del 6,2% respecto a septiembre"), sólo si nombra el mes anterior al del dato.
  for (const c of ok) {
    const prev = MESES_SC[(Number(c.ym.slice(5)) + 10) % 12], votes = new Map();
    for (const it of items) {
      const t = String(it.title || ''); if (!/consumo masivo/i.test(t)) continue;
      const a = t.match(new RegExp(`(suba|alza|crecimiento|aumento|ca[íi]da|baja|retroceso|creci[óo]|subi[óo]|cay[óo]|baj[óo])\\s+(?:de(?:l)?\\s+|un\\s+)?(\\d{1,2}(?:[.,]\\d{1,2})?)\\s*%\\s+(?:respecto|frente|contra|en comparaci[óo]n)\\s+(?:a|al|de|del|con)?\\s*(?:mes de\\s+)?${prev}`, 'i'));
      if (!a) continue;
      const v = (/ca[íi]da|baja|retroceso|cay|baj/i.test(a[1]) ? -1 : 1) * Number(a[2].replace(',', '.'));
      votes.set(v, (votes.get(v) || 0) + 1);
    }
    const best = [...votes.entries()].sort((x, y) => y[1] - x[1])[0]; if (best) c.mom = best[0];
  }
  return ok;
}
export async function scentiaLive() {
  // v250: Google Noticias responde 503 a los servidores de Cloudflare; se suma el RSS de Bing Noticias (mismo tipo de títulos,
  // con medio y fecha). Se usan los dos cuando responden.
  const UA = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', accept: 'application/rss+xml,application/xml,text/xml' };
  const dec = s => String(s || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  const feeds = [
    { name: 'Google Noticias', url: 'https://news.google.com/rss/search?q=%22consumo+masivo%22+Scentia+when:60d&hl=es-419&gl=AR&ceid=AR:es-419', src: /<source[^>]*>([\s\S]*?)<\/source>/ },
    { name: 'Bing Noticias', url: 'https://www.bing.com/news/search?q=%22consumo+masivo%22+Scentia&format=rss&setlang=es-AR&cc=AR', src: /<News:Source>([\s\S]*?)<\/News:Source>/i },
  ];
  const items = [], errs = [];
  for (const f of feeds) {
    try {
      const r = await fetchWithTimeout(f.url, { headers: UA }, 12000); if (!r.ok) throw new Error(`${r.status}`);
      const xml = await r.text();
      for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) items.push({
        title: dec((m[1].match(/<title>([\s\S]*?)<\/title>/) || [])[1]).replace(/\s+-\s+[^-]+$/, ''),
        pubDate: dec((m[1].match(/<pubDate>([\s\S]*?)<\/pubDate>/) || [])[1]),
        source: dec((m[1].match(f.src) || [])[1]),
      });
    } catch (e) { errs.push(`${f.name}: ${String(e?.message || e).slice(0, 60)}`); }
  }
  if (!items.length) throw new Error(`Scentia: sin notas (${errs.join(' · ')})`);
  const found = parseScentiaHeadlines(items);
  if (!found.length) throw new Error('Scentia: no hay un dato confirmado por dos medios');
  const best = found[0];
  return { status: 'ok', source: 'Scentia — consumo masivo, total multicanal (unidades)', sourceUrl: 'https://www.bing.com/news/search?q=%22consumo+masivo%22+Scentia&setlang=es-AR&cc=AR', monthlyYoy: { [best.ym]: best.yoy }, ...(best.ytd !== null ? { ytd: { [best.ym]: best.ytd } } : {}), ...(Number.isFinite(best.mom) ? { monthlyMom: { [best.ym]: best.mom } } : {}), published: { [best.ym]: best.published }, latest: { ym: best.ym, published: best.published, sources: best.sources.size } };
}
