// v281 · Inflación semanal en supermercados a partir de precios publicados online (experimental).
//
// Una vez por día (desde las 10 h de Argentina) el cron releva los precios de una canasta fija de ~240 productos por
// cadena (Carrefour, Jumbo, Día y ChangoMás) en sus tiendas online, pidiendo los productos por código de barras (EAN)
// al buscador público VTEX de cada cadena (50 EAN por pedido). Con esos precios arma un índice diario encadenado:
//   · cada producto: precio de hoy ÷ precio del relevamiento anterior (mismo producto, misma cadena);
//   · variedad (p. ej. "Fideos secos"): media geométrica de esos cocientes (Jevons, como el INDEC);
//   · clase del IPC (p. ej. 01.1.1 Pan y cereales): media geométrica de sus variedades;
//   · total y divisiones: promedio de los índices de clase con los ponderadores del IPC GBA (Laspeyres).
// Se usa el precio efectivo de góndola online (incluye ofertas generales, no las de medios de pago).
import { CHAINS, CLASSES, DIVISIONS, VARIETIES, BASKET } from './weekly-basket.mjs';

const TZ = 'America/Argentina/Buenos_Aires';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const K_INDEX = 'wkinf:index', K_DAY = d => `wkinf:prices:${d}`, K_DONE = d => `wkinf:done:${d}`;
const START_HOUR = 10, FINAL_HOUR = 20; // se intenta desde las 10; a las 20 se cierra el día con las cadenas que respondieron
const DAY_TTL = 86400 * 400;

const todayAR = (t = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(t));
const hourAR = (t = Date.now()) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date(t))) % 24;
const kvGet = async (env, k) => { try { return await env.MACRO_STORE.get(k, 'json'); } catch { return null; } };
const kvPut = (env, k, v, o) => env.MACRO_STORE.put(k, JSON.stringify(v), o);
const round = (x, n = 4) => x == null || !isFinite(x) ? null : Math.round(x * 10 ** n) / 10 ** n;

// ---------------------------------------------------------------- relevamiento
function pickPrice(product, ean) {
  const items = product?.items || [];
  const it = items.find(i => String(i.ean) === ean) || (items.length === 1 ? items[0] : null);
  if (!it) return null;
  for (const s of it.sellers || []) {
    const o = s.commertialOffer || {};
    const p = Number(o.Price);
    if (p > 0 && Number(o.AvailableQuantity) > 0) return p / (Number(it.unitMultiplier) > 0 ? Number(it.unitMultiplier) : 1);
  }
  return null;
}

async function fetchChain(chain, eans) {
  const base = CHAINS[chain].base, out = {}, errors = [];
  const batches = [];
  for (let i = 0; i < eans.length; i += 50) batches.push(eans.slice(i, i + 50));
  let ok = 0;
  await Promise.all(batches.map(async b => {
    const url = `${base}/api/catalog_system/pub/products/search?${b.map(e => `fq=alternateIds_Ean:${e}`).join('&')}&_from=0&_to=49`;
    try {
      const r = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json', 'accept-language': 'es-AR,es;q=0.9' }, cf: { cacheTtl: 0 } });
      if (!r.ok && r.status !== 206) { errors.push(`HTTP ${r.status}`); return; }
      const j = await r.json();
      if (!Array.isArray(j)) { errors.push('respuesta inesperada'); return; }
      ok++;
      const want = new Set(b);
      for (const p of j) for (const it of p.items || []) {
        const e = String(it.ean || '');
        if (want.has(e) && out[e] == null) { const v = pickPrice(p, e); if (v) out[e] = round(v, 2); }
      }
    } catch (e) { errors.push(String(e?.message || e).slice(0, 80)); }
  }));
  return { prices: out, ok: ok > 0 && ok >= batches.length / 2, batches: batches.length, okBatches: ok, errors: [...new Set(errors)].slice(0, 3) };
}

// ---------------------------------------------------------------- índice
const VAR_CLASS = VARIETIES.map(v => v[0]);
const EAN_VAR = Object.fromEntries(Object.entries(BASKET).map(([c, L]) => [c, Object.fromEntries(L.map(([e, v]) => [e, v]))]));
const geo = a => a.length ? Math.exp(a.reduce((s, x) => s + Math.log(x), 0) / a.length) : null;

// Variación de cada clase entre dos relevamientos (cociente Jevons de los productos presentes en ambos).
export function classRelatives(prev, cur) {
  const byVar = {};
  let n = 0;
  for (const chain of Object.keys(BASKET)) {
    const P = prev?.[chain] || {}, C = cur?.[chain] || {};
    for (const [e, v] of Object.entries(EAN_VAR[chain])) {
      const a = P[e], b = C[e];
      if (!(a > 0 && b > 0)) continue;
      const r = b / a;
      if (r > 3 || r < 1 / 3) continue; // cambio de presentación o error de carga
      (byVar[v] ||= []).push(r); n++;
    }
  }
  const byClass = {};
  for (const [v, rs] of Object.entries(byVar)) (byClass[VAR_CLASS[v]] ||= []).push(geo(rs));
  const rel = {};
  for (const c of Object.keys(CLASSES)) rel[c] = byClass[c]?.length ? geo(byClass[c]) : 1;
  return { rel, n, varieties: Object.keys(byVar).length };
}

export const aggregate = (cls, keys = Object.keys(CLASSES)) => {
  let s = 0, w = 0;
  for (const k of keys) { const wk = CLASSES[k][2]; s += wk * cls[k]; w += wk; }
  return s / w * 100;
};

function addDay(index, date, cur, prev) {
  const last = index.days[index.days.length - 1];
  const cls = {};
  let n = 0, varieties = 0;
  if (!last) for (const k of Object.keys(CLASSES)) cls[k] = 1;
  else {
    const R = classRelatives(prev, cur);
    n = R.n; varieties = R.varieties;
    for (const k of Object.keys(CLASSES)) cls[k] = last.cls[k] * R.rel[k];
  }
  const row = { d: date, cls: Object.fromEntries(Object.entries(cls).map(([k, v]) => [k, round(v, 6)])), total: round(aggregate(cls), 3), matched: n, varieties };
  for (const [k, [, keys]] of Object.entries(DIVISIONS)) row[k] = round(aggregate(cls, keys), 3);
  row.priced = Object.fromEntries(Object.entries(cur).filter(([c]) => CHAINS[c]).map(([c, m]) => [c, Object.keys(m || {}).length]));
  index.days = index.days.filter(x => x.d !== date).concat(row).sort((a, b) => a.d < b.d ? -1 : 1);
  return row;
}

// ---------------------------------------------------------------- cron
export async function weeklyPricesTick(env, { force = false, now = Date.now() } = {}) {
  const date = todayAR(now), hour = hourAR(now);
  if (!env?.MACRO_STORE) return { skipped: 'sin KV' };
  if (!force && hour < START_HOUR) return { skipped: 'antes de las 10' };
  if (!force && await env.MACRO_STORE.get(K_DONE(date))) return { skipped: 'hecho', date };
  const day = (await kvGet(env, K_DAY(date))) || { date, prices: {}, status: {} };
  const pending = Object.keys(CHAINS).filter(c => force || !day.status[c]?.ok);
  const results = await Promise.all(pending.map(async c => [c, await fetchChain(c, BASKET[c].map(x => x[0]))]));
  for (const [c, r] of results) {
    if (r.ok || !day.status[c]?.ok) {
      if (r.ok) day.prices[c] = r.prices;
      day.status[c] = { ok: r.ok, priced: Object.keys(r.prices).length, of: BASKET[c].length, batches: r.batches, okBatches: r.okBatches, errors: r.errors, at: new Date(now).toISOString() };
    }
  }
  await kvPut(env, K_DAY(date), day, { expirationTtl: DAY_TTL });
  const okChains = Object.keys(CHAINS).filter(c => day.status[c]?.ok);
  const closeNow = okChains.length === Object.keys(CHAINS).length || (hour >= FINAL_HOUR && okChains.length > 0) || (force && okChains.length > 0);
  let row = null;
  if (closeNow) {
    const index = (await kvGet(env, K_INDEX)) || { start: date, days: [], last: {} };
    // "last" guarda el último precio relevado de cada producto (con su fecha), para comparar contra el
    // relevamiento anterior aunque una cadena no haya respondido algún día.
    const prev = {};
    for (const c of Object.keys(CHAINS)) prev[c] = Object.fromEntries(Object.entries(index.last?.[c] || {}).map(([e, [p]]) => [e, p]));
    const cur = {};
    for (const c of okChains) cur[c] = day.prices[c];
    const lastDay = index.days[index.days.length - 1];
    if (lastDay?.d === date) { /* re-cálculo forzado del mismo día: no se vuelve a encadenar */ }
    else {
      row = addDay(index, date, cur, prev);
      index.last ||= {};
      for (const c of okChains) {
        index.last[c] ||= {};
        for (const [e, p] of Object.entries(cur[c])) index.last[c][e] = [p, date];
        // productos sin precio hace más de 21 días dejan de usarse como base
        for (const [e, [, d]] of Object.entries(index.last[c])) if ((Date.parse(date) - Date.parse(d)) / 864e5 > 21) delete index.last[c][e];
      }
      index.updated = new Date(now).toISOString();
      await kvPut(env, K_INDEX, index);
    }
    await env.MACRO_STORE.put(K_DONE(date), '1', { expirationTtl: 86400 * 3 });
  }
  return { date, hour, closed: closeNow, status: day.status, row };
}

// ---------------------------------------------------------------- resumen para el sitio
const avg = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
const pct = (a, b) => a != null && b != null && b > 0 ? round((a / b - 1) * 100, 2) : null;
const addDays = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);

export function summarize(index) {
  const days = index?.days || [];
  if (!days.length) return { ready: false, days: [] };
  const last = days[days.length - 1], keys = ['total', ...Object.keys(DIVISIONS)];
  const at = d => days.filter(x => x.d <= d).pop();
  const window = (from, to) => days.filter(x => x.d > from && x.d <= to);
  const nDays = (Date.parse(last.d) - Date.parse(days[0].d)) / 864e5;
  const weekly = {};
  let method;
  if (nDays >= 14) {
    // semana = promedio de los últimos 7 días contra el promedio de los 7 anteriores
    const A = window(addDays(last.d, -7), last.d), B = window(addDays(last.d, -14), addDays(last.d, -7));
    for (const k of keys) weekly[k] = pct(avg(A.map(x => x[k])), avg(B.map(x => x[k])));
    method = 'avg7';
  } else if (nDays >= 7) {
    const b = at(addDays(last.d, -7));
    for (const k of keys) weekly[k] = pct(last[k], b?.[k]);
    method = 'p2p7';
  } else {
    for (const k of keys) weekly[k] = pct(last[k], days[0][k]);
    method = 'sinceStart';
  }
  // mes en curso: promedio del mes contra el promedio del mes anterior (si hay al menos 10 días del anterior);
  // si no, punta a punta contra el último dato del mes anterior (o el primero del mes).
  const ym = last.d.slice(0, 7), prevYm = addDays(ym + '-01', -1).slice(0, 7);
  const cur = days.filter(x => x.d.startsWith(ym)), pr = days.filter(x => x.d.startsWith(prevYm));
  const month = {};
  let monthMethod;
  if (pr.length >= 10) { for (const k of keys) month[k] = pct(avg(cur.map(x => x[k])), avg(pr.map(x => x[k]))); monthMethod = 'avg'; }
  else { const b = pr.length ? pr[pr.length - 1] : cur[0]; for (const k of keys) month[k] = pct(last[k], b[k]); monthMethod = pr.length ? 'p2p' : 'sinceMonthStart'; }
  const classes = Object.fromEntries(Object.entries(CLASSES).map(([k, [code, name, w]]) => {
    const b = nDays >= 7 ? at(addDays(last.d, -7)) : days[0];
    return [k, { code, name, w, weekly: pct(last.cls[k], b.cls[k]) }];
  }));
  return {
    ready: true, experimental: true, start: days[0].d, last: last.d, nDays: days.length, updated: index.updated,
    weekly, method, month, monthMethod, monthLabel: ym, classes,
    divisions: Object.fromEntries(Object.entries(DIVISIONS).map(([k, [name, ks]]) => [k, { name, w: round(ks.reduce((s, c) => s + CLASSES[c][2], 0), 2) }])),
    coverage: { matched: last.matched, varieties: last.varieties, priced: last.priced, basket: Object.fromEntries(Object.entries(BASKET).map(([c, L]) => [c, L.length])), chains: Object.fromEntries(Object.entries(CHAINS).map(([c, v]) => [c, v.name])) },
    weightShare: round(Object.values(CLASSES).reduce((s, c) => s + c[2], 0), 2),
    days: days.map(x => ({ d: x.d, total: x.total, alimentos: x.alimentos, bebidasAlc: x.bebidasAlc, limpieza: x.limpieza, cuidado: x.cuidado, matched: x.matched }))
  };
}

export default async function weeklyInflation(env, request, ctx, { admin = false } = {}) {
  const url = new URL(request.url);
  const headers = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=600' };
  if (url.searchParams.get('run') === '1') {
    if (!admin) return new Response(JSON.stringify({ error: 'No autorizado.' }), { status: 403, headers });
    const r = await weeklyPricesTick(env, { force: url.searchParams.get('force') === '1' });
    return new Response(JSON.stringify(r), { headers: { ...headers, 'cache-control': 'no-store' } });
  }
  const index = await kvGet(env, K_INDEX);
  const body = summarize(index);
  if (!body.ready) {
    const day = await kvGet(env, K_DAY(todayAR()));
    body.status = day?.status || null;
  }
  return new Response(JSON.stringify(body), { headers });
}
