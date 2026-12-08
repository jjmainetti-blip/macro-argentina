// v269 · Índice CAC (Cámara Argentina de la Construcción). Base embebida + actualización mensual:
// 1) CAMARCO publica el último nivel general en su página de indicadores de costos (dato oficial, prevalece);
// 2) la API pública de ikiwi.net.ar replica la serie con materiales y mano de obra (y revisiones de meses previos).
import { CAC_BASE } from './cac-history.mjs';

const CAMARCO_URL = 'https://www.camarco.org.ar/indicadores/indicadores-de-costos/';
const IKIWI_URL = 'https://prestamos.ikiwi.net.ar/api/cacs';
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const UA = { 'user-agent': 'Mozilla/5.0 (macrodatos.ar)', accept: 'text/html,application/json' };
const numAR = s => Number(String(s).replace(/\./g, '').replace(',', '.'));

export function cacBaseMonthly() {
  const out = {}; let [y, m] = CAC_BASE.start.split('-').map(Number);
  CAC_BASE.general.forEach((g, i) => { out[`${y}-${String(m).padStart(2, '0')}`] = { general: g, materials: CAC_BASE.materials[i], labour: CAC_BASE.labour[i] }; if (++m > 12) { m = 1; y++; } });
  return out;
}
// «Indicador Arquitectura … Octubre 2026 … 23.884,2»
export function parseCamarco(html) {
  const t = String(html).replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const m = t.match(new RegExp(`Indicador Arquitectura[\\s\\S]{0,300}?(${MESES.join('|')})\\s+(\\d{4})[\\s\\S]{0,120}?(\\d{1,3}(?:\\.\\d{3})*,\\d)`, 'i'));
  if (!m) return null;
  const v = numAR(m[3]); if (!(v > 1000 && v < 1e7)) return null;
  return { ym: `${m[2]}-${String(MESES.indexOf(m[1].toLowerCase()) + 1).padStart(2, '0')}`, general: v };
}
async function edgeOnce(key, sec) {
  try {
    const c = globalThis.caches?.default; if (!c) return true;
    const k = new Request(`https://macrodatos.internal/${key}`); if (await c.match(k)) return false;
    await c.put(k, new Response('1', { headers: { 'cache-control': `max-age=${sec}` } })); return true;
  } catch { return true; }
}

export async function cacJob() {
  const monthly = cacBaseMonthly();
  const out = { status: 'ok', source: 'Cámara Argentina de la Construcción (Indicador CAMARCO de Arquitectura)', sourceUrl: CAMARCO_URL, base: 'dic-2014 = 100', monthly };
  // Como mucho una consulta cada 6 horas; el snapshot (fusión profunda) conserva los meses ya incorporados.
  if (!(await edgeOnce('cac-check', 21600))) return out;
  try {
    const r = await fetch(IKIWI_URL, { headers: UA, cf: { cacheTtl: 3600 } });
    if (r.ok) {
      const arr = await r.json();
      for (const x of Array.isArray(arr) ? arr : []) {
        const ym = String(x?.period || '').slice(0, 7), g = Number(x?.general), mt = Number(x?.materials), lb = Number(x?.labour_force);
        if (!/^\d{4}-\d{2}$/.test(ym) || !(g > 0)) continue;
        const prev = monthly[ym];
        // Sólo se aceptan meses nuevos o revisiones chicas (< 5%) de meses ya conocidos.
        if (prev && Math.abs(g / prev.general - 1) > 0.05) continue;
        monthly[ym] = { general: g, materials: mt > 0 ? mt : prev?.materials ?? null, labour: lb > 0 ? lb : prev?.labour ?? null };
      }
    }
  } catch { }
  try {
    const r = await fetch(CAMARCO_URL, { headers: UA });
    if (r.ok) {
      const c = parseCamarco(await r.text());
      if (c) { monthly[c.ym] = { ...(monthly[c.ym] || {}), general: c.general }; out.latestOfficial = c; }
    }
  } catch { }
  return out;
}
