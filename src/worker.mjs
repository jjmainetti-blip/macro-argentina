import macroData, { GROUPS, freshnessReport, latestReleaseFor, cardsSeen, birthExtension } from './api/macro-data.mjs';
import { pickCronGroup } from './api/freshness.mjs';
import calendarData, { saveCardStatus } from './api/calendar-data.mjs';
import marketsData, { latestMarketsBody, xTokenShape } from './api/markets.mjs';
import { homeWithMarkets } from './api/markets-html.mjs';
import reservesData, { imfBackfill } from './api/reserves.mjs';
import tradeMonthly from './api/trade-monthly.mjs';
import cementMonthly from './api/cement-monthly.mjs';
import uvaLoans from './api/uva-loans.mjs';
import fxConverter from './api/fx-converter.mjs';
import { accountApi, runReminders, remindersStatus, currentUser, isAdmin } from './api/account.mjs';
import weeklyInflation, { weeklyPricesTick } from './api/weekly-inflation.mjs';
import { digestTick, checkAlerts, digestStatus, checkReleases } from './api/digest.mjs';
import { indecXStatus } from './api/indec-x.mjs';
import { arcaXStatus } from './api/arca-x.mjs';
import { countHit, flushStats } from './api/stats.mjs';

const jsonHeaders = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin'
};

function withHeaders(response) {
  const headers = new Headers(response.headers);
  for (const [k, v] of Object.entries(jsonHeaders)) headers.set(k, v);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// v203 · Caché en el edge con "stale-while-revalidate" para endpoints lentos (trade-monthly, status): responde al
// instante con la última copia y, si tiene más de `fresh` segundos, la renueva en segundo plano.
async function edgeSwr(ctx, key, fresh, keep, producer, maxStale = Infinity) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  if (!cache) return producer();
  const k = new Request(`https://macrodatos.ar/__swr/${key}`);
  const refresh = async () => { const r = await producer(); if (r.ok) { const h = new Headers(r.headers); h.set('cache-control', `max-age=${keep}`); h.set('x-swr-at', String(Date.now())); await cache.put(k, new Response(await r.clone().arrayBuffer(), { status: r.status, headers: h })); } return r; };
  let hit = null; try { hit = await cache.match(k); } catch { }
  if (!hit) return refresh();
  const age = (Date.now() - Number(hit.headers.get('x-swr-at') || 0)) / 1000;
  // v289: si la copia guardada es demasiado vieja (p. ej. de ayer), se espera la actualización en vez de mostrarla;
  // si la fuente no responde a tiempo, se sirve la copia vieja igual.
  if (age > maxStale) { try { const pr = refresh(); ctx?.waitUntil?.(pr.catch(() => { })); const r = await Promise.race([pr, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 8000))]); if (r?.ok) { const h = new Headers(r.headers); h.set('cache-control', 'no-cache'); h.set('x-swr-age', '0'); return new Response(r.body, { status: r.status, headers: h }); } } catch { } }
  else if (age > fresh && ctx?.waitUntil) ctx.waitUntil(refresh().catch(() => { }));
  const h = new Headers(hit.headers); h.set('cache-control', 'no-cache'); h.set('x-swr-age', String(Math.round(age)));
  return new Response(hit.body, { status: hit.status, headers: h });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/assets/duhalde.jpg') {
      const upstream = await fetch('https://www.casarosada.gob.ar/images/stories/galeriapresidentes/gallery/full/duhalde.jpg', { cf: { cacheTtl: 604800, cacheEverything: true } });
      if (!upstream.ok) return new Response('Image unavailable', { status: 502 });
      const headers = new Headers(upstream.headers);
      headers.set('cache-control', 'public, max-age=604800, stale-while-revalidate=2592000');
      headers.set('content-type', upstream.headers.get('content-type') || 'image/jpeg');
      return new Response(upstream.body, { status: 200, headers });
    }
    if (request.method === 'GET' && url.pathname === '/api/markets') {
      // v204: la serie intradiaria sólo viaja si se pide (?intraday=1); el sondeo de la portada recibe el registro chico.
      const r = await marketsData(request, ctx, env);
      if (r.ok) { try { const j = JSON.parse(await r.clone().text()); if (url.searchParams.get('intraday') === '1') { return withHeaders(new Response(JSON.stringify({ generatedAt: j.generatedAt, intraday: j.intraday || null, latest: j.latest }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })); } if (j.intraday) { delete j.intraday; return withHeaders(new Response(JSON.stringify(j), { status: r.status, headers: r.headers })); } } catch { } }
      return withHeaders(r);
    }
    // v160: reservas brutas y netas del BCRA (componentes documentados en public/reserves-components.json).
    if (request.method === 'GET' && url.pathname === '/api/reserves') {
      let comp = null; try { const r = await env.ASSETS.fetch(new Request(new URL('/reserves-components.json', request.url))); if (r.ok) comp = await r.json(); } catch { }
      return withHeaders(await reservesData(env, ctx, comp));
    }
    // v139: tasas de créditos hipotecarios UVA por banco (BCRA, Régimen de Transparencia).
    if (request.method === 'GET' && url.pathname === '/api/uva-loans') {
      return withHeaders(await uvaLoans(env, ctx));
    }
    // v226: conversor de monedas (pestaña Dólar): dólar BNA/MEP/blue/CCL y monedas contra el dólar. 5 min fresco.
    if (request.method === 'GET' && url.pathname === '/api/fx-converter') {
      return withHeaders(await edgeSwr(ctx, 'fx-converter', 300, 86400, () => fxConverter(), 900));
    }
    if (request.method === 'GET' && url.pathname === '/api/trade-monthly') {
      return withHeaders(await edgeSwr(ctx, 'trade-monthly', 3600, 86400 * 7, () => tradeMonthly()));
    }
    if (request.method === 'GET' && url.pathname === '/api/cement-monthly') {
      return withHeaders(await cementMonthly(request));
    }
    // v281 · inflación semanal en supermercados (precios online). ?run=1 releva ahora (sólo administrador).
    if (request.method === 'GET' && url.pathname === '/api/weekly-inflation') {
      let admin = false;
      if (url.searchParams.get('run') === '1') { try { const me = await currentUser(request, env); admin = !!me && isAdmin(env, me.user.email); } catch { } }
      return withHeaders(await weeklyInflation(env, request, ctx, { admin }));
    }
    if (request.method === 'GET' && url.pathname === '/api/macro-data') {
      return withHeaders(await macroData(env, ctx, request));
    }
    // v128: estado de actualización de cada tarjeta (último período, próximo esperado y fecha prevista).
    if (request.method === 'GET' && url.pathname === '/api/status') {
      if (url.searchParams.get('probe') === 'idecba') { const { probeIdecba } = await import('./api/live-sources.mjs'); return withHeaders(new Response(JSON.stringify(await probeIdecba(), null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } })); }
      return withHeaders(await edgeSwr(ctx, 'status', 120, 3600, async () => { // v203: copia en el edge, renovada cada 2 min
      const cards = await freshnessReport(env);
      let xbcra = null; try { const x = await env?.MACRO_STORE?.get?.('x:bcra', 'json'); if (x) xbcra = { tokenConfigured: !!env?.X_BEARER_TOKEN, lastCheck: x.lastCheck ? new Date(x.lastCheck).toISOString() : null, lastError: x.lastError || null, backoffUntil: x.backoffUntil ? new Date(x.backoffUntil).toISOString() : null, days: x.days || {}, lastRead: x.lastRead ?? null, aiConfigured: !!env?.AI, aiError: x.aiError || null, recent: x.recent || [] }; else xbcra = { tokenConfigured: !!env?.X_BEARER_TOKEN, lastCheck: null }; } catch { }
      // Diagnóstico: nombres (nunca valores) de variables que parecen el token, por si quedó con otro nombre.
      try { xbcra = { ...(xbcra || {}), tokenShape: env?.X_BEARER_TOKEN ? xTokenShape(env.X_BEARER_TOKEN) : null, similarVarNames: Object.keys(env || {}).filter(k => /x_|bearer|token|twitter/i.test(k) && typeof env[k] === 'string').map(k => JSON.stringify(k)) }; } catch { }
      return (new Response(JSON.stringify({ generatedAt: new Date().toISOString(), kv: !!env?.MACRO_STORE, xBcra: xbcra, xIndec: await indecXStatus(env), xArca: await arcaXStatus(env), reminders: await remindersStatus(env), digests: await digestStatus(env).catch(() => null), reserves: await (async () => { try { const p = await env?.MACRO_STORE?.get?.('imfpos:v1', 'json'); return p ? { imfMonths: Object.keys(p).filter(k => /^\d{4}-\d{2}$/.test(k)).length, imfError: p._err || null, current: p._cur || null } : null; } catch { return null; } })(), ipcCaba: await (async () => { try { const c = (await env?.MACRO_STORE?.get?.('macro:snapshot:v131:core', 'json'))?.sources?.ipcCaba; return c ? { source: c.source, last: Object.keys(c.history || {}).sort().at(-1), latest: c.latest || null, idecbaError: c.idecbaError || null, baseError: c.baseError || null, refreshError: c.refreshError || null } : null; } catch { return null; } })(), cards }, null, 1), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } }));
      }));
    }
    // v210: visitas (lo manda el navegador una vez por carga de página; sin cookies ni datos personales).
    if (request.method === 'POST' && url.pathname === '/api/hit') {
      const origin = request.headers.get('origin'), ua = request.headers.get('user-agent') || '';
      if ((!origin || origin === url.origin) && !/bot|crawl|spider|slurp|headless|lighthouse|preview/i.test(ua)) {
        let b = {}; try { b = await request.json(); } catch { }
        ctx.waitUntil(countHit(env, { first: !!b?.first, mobile: !!b?.mobile, logged: !!b?.logged }).catch(() => { }));
      }
      return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
    }
    // v164: cuentas, contratos y recordatorios por mail.
    if (url.pathname.startsWith('/api/account')) {
      const r = await accountApi(request, env, ctx, url); if (r) { ctx.waitUntil(flushStats(env).catch(() => { })); return r; }
    }
    // v212: datos nuevos para "La economía cuando naciste" (IPC, dólar, RIPTE y precios), renovados cada 6 horas.
    if (request.method === 'GET' && url.pathname === '/api/birth-update') {
      return withHeaders(await edgeSwr(ctx, 'birth-update', 6 * 3600, 30 * 86400, async () => new Response(JSON.stringify(await birthExtension(env)), { headers: { 'content-type': 'application/json; charset=utf-8' } })));
    }
    if (request.method === 'GET' && url.pathname === '/api/calendar-data') {
      return withHeaders(await calendarData(env));
    }
    if (url.pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ error: 'Not found' }), {
        status: 404,
        headers: { 'content-type': 'application/json; charset=utf-8', ...jsonHeaders }
      });
    }
    // v133: la portada lleva escritos los últimos valores de mercado (KV) para no mostrar datos viejos al abrir.
    if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      const [m, rel, seen] = await Promise.allSettled([latestMarketsBody(env), latestReleaseFor(env, ctx), cardsSeen(env)]);
      try { return withHeaders(await homeWithMarkets(request, env, m.value || null, rel.value || null, seen.value || null)); } catch { }
    }
    return withHeaders(await env.ASSETS.fetch(request));
  },

  // v128 · Revisión programada cada 5 minutos (dos Cron Triggers desfasados). Cada ejecución actualiza UN grupo de fuentes
  // (límite de 50 pedidos externos por invocación del plan gratuito). Prioriza los grupos con tarjetas cuyo
  // próximo dato ya debería estar publicado según el calendario: así se capturan ni bien salen.
  async scheduled(event, env, ctx) {
    // v164: recordatorios de contratos — una vez por día (08:47 hora argentina). Si esa ejecución se perdió, la
    // revisión de cada 5 minutos la hace más tarde ese mismo día (runReminders no repite si ya corrió).
    if (event.cron === '47 11 * * *') { ctx.waitUntil(runReminders(env).then(r => console.log(`recordatorios: ${JSON.stringify({ ...r, mails: undefined })}`)).then(() => flushStats(env, true)).catch(e => console.log(`recordatorios: error ${e?.message || e}`))); return; }
    // v176: los avisos se revisan cada hora (runReminders no repite dentro de la misma hora).
    ctx.waitUntil(runReminders(env).catch(() => { }).then(() => flushStats(env, true)).catch(() => { }));
    // v281 · relevamiento diario de precios de supermercados (una vez por día desde las 10; reintenta hasta las 20).
    ctx.waitUntil(weeklyPricesTick(env).then(r => { if (!r?.skipped) console.log(`inflación semanal: ${JSON.stringify({ date: r.date, closed: r.closed, total: r.row?.total, status: Object.fromEntries(Object.entries(r.status || {}).map(([c, v]) => [c, `${v.ok ? 'ok' : 'error'} ${v.priced}/${v.of}${v.errors?.length ? ' ' + v.errors.join('|') : ''}`])) })}`); }).catch(e => console.log(`inflación semanal: error ${e?.message || e}`)));
    const groups = Object.keys(GROUPS), tick = Math.floor((event.scheduledTime || Date.now()) / 300000);
    let statuses = [];
    try { statuses = await freshnessReport(env); ctx.waitUntil(saveCardStatus(env, statuses)); } catch { }
    const { group, reason } = pickCronGroup(statuses, groups, tick);
    // v133: en cada ejecución se renueva también el último dato de mercados (KV), aunque nadie esté mirando el sitio.
    // v160: completa de a poco la posición mensual de Argentina en el FMI (DEG y crédito) para las reservas netas.
    ctx.waitUntil(imfBackfill(env, 8).catch(e => console.log(`cron imf: ${e?.message || e}`)));
    // v166: después de actualizar los mercados se revisan las alertas de los usuarios; y si es la hora, los resúmenes.
    ctx.waitUntil(marketsData(null, ctx, env, { force: true }).catch(e => console.log(`cron markets: error ${e?.message || e}`))
      .then(() => checkAlerts(env)).then(r => { if (r?.sent || r?.errors?.length) console.log(`alertas: ${JSON.stringify(r)}`); })
      .then(() => digestTick(env)).then(r => { if (r?.length) console.log(`resúmenes: ${JSON.stringify(r)}`); })
      .then(() => checkReleases(env)).then(r => { if (r?.sent || r?.errors?.length || r?.init) console.log(`avisos de datos: ${JSON.stringify(r)}`); }) // v245
      .then(() => flushStats(env, true))
      .catch(e => console.log(`cron alertas/resúmenes: error ${e?.message || e}`)));
    ctx.waitUntil(macroData(env, ctx, new Request(`https://cron.invalid/api/macro-data?group=${group}`), { force: true })
      .then(r => r.json()).then(async j => { try { await latestReleaseFor(env, null, { force: true }); } catch { } return j; }).then(j => console.log(`cron ${group} (${reason}): guardado=${j.stored} esperando=${statuses.filter(s => s.state === 'esperando').map(s => s.key).join(',') || '—'}`))
      .catch(e => console.log(`cron ${group}: error ${e?.message || e}`)));
  }
};
