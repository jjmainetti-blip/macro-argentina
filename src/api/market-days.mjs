// v163 · Días hábiles bursátiles en Argentina. Los fines de semana y feriados no hay rueda: el último dato de Merval,
// MEP, riesgo país y BNA corresponde al cierre del último día hábil, aunque la fuente lo publique con la fecha de hoy.
// Feriados nacionales y días no laborables con fines turísticos (BYMA no opera). Las fechas fijas valen para cualquier año.
const FIXED = ['01-01', '03-24', '04-02', '05-01', '05-25', '06-20', '07-09', '12-08', '12-25'];
const MOVABLE = new Set([
  // 2025
  '2025-03-03', '2025-03-04', '2025-04-18', '2025-05-02', '2025-06-16', '2025-08-15', '2025-08-17', '2025-11-21', '2025-11-24',
  // 2026
  '2026-02-16', '2026-02-17', '2026-03-23', '2026-04-03', '2026-06-15', '2026-07-10', '2026-08-17', '2026-10-12', '2026-11-23', '2026-12-07',
]);
export function isBusinessDay(d) {
  d = String(d || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  const w = new Date(d + 'T12:00:00Z').getUTCDay();
  return w !== 0 && w !== 6 && !FIXED.includes(d.slice(5)) && !MOVABLE.has(d);
}
export function lastBusinessDay(d) {
  d = String(d || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = new Date(d + 'T12:00:00Z');
  for (let i = 0; i < 15 && !isBusinessDay(t.toISOString().slice(0, 10)); i++) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
// v267 · El riesgo país (EMBI de JP Morgan) se calcula con los bonos argentinos en dólares que operan en Nueva York:
// hay dato los días hábiles del mercado de bonos de EE.UU. (calendario SIFMA), aunque en la Argentina sea feriado.
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
function nthWeekday(y, m, wd, n) { // n-ésimo día de la semana wd (0=dom) del mes m; n=-1: el último
  if (n > 0) { const f = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); return ymd(y, m, 1 + (wd - f + 7) % 7 + 7 * (n - 1)); }
  const last = new Date(Date.UTC(y, m, 0)), l = last.getUTCDay(); return ymd(y, m, last.getUTCDate() - (l - wd + 7) % 7);
}
function observed(y, m, d) { const w = new Date(Date.UTC(y, m - 1, d)).getUTCDay(), t = new Date(Date.UTC(y, m - 1, d + (w === 0 ? 1 : w === 6 ? -1 : 0))); return t.toISOString().slice(0, 10); }
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = (h + l - 7 * m + 114) % 31 + 1; return Date.UTC(y, mo - 1, da); }
const US_CACHE = new Map();
function usHolidays(y) {
  if (US_CACHE.has(y)) return US_CACHE.get(y);
  const nyd = new Date(Date.UTC(y, 0, 1)).getUTCDay() === 0 ? ymd(y, 1, 2) : ymd(y, 1, 1); // si cae sábado no se adelanta
  const set = new Set([nyd, nthWeekday(y, 1, 1, 3), nthWeekday(y, 2, 1, 3), new Date(easter(y) - 2 * 864e5).toISOString().slice(0, 10),
    nthWeekday(y, 5, 1, -1), observed(y, 6, 19), observed(y, 7, 4), nthWeekday(y, 9, 1, 1), nthWeekday(y, 10, 1, 2), observed(y, 11, 11),
    nthWeekday(y, 11, 4, 4), observed(y, 12, 25)]);
  US_CACHE.set(y, set); return set;
}
export function isUsBondDay(d) {
  d = String(d || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return true;
  const w = new Date(d + 'T12:00:00Z').getUTCDay();
  return w !== 0 && w !== 6 && !usHolidays(Number(d.slice(0, 4))).has(d);
}
// Calendario de cada activo: riesgo país → EE.UU.; el resto (Merval, dólares, BNA) → Argentina.
export const isMarketDay = (d, asset) => asset === 'risk' ? isUsBondDay(d) : isBusinessDay(d);
export function lastMarketDay(d, asset) {
  d = String(d || '').slice(0, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return d;
  const t = new Date(d + 'T12:00:00Z');
  for (let i = 0; i < 15 && !isMarketDay(t.toISOString().slice(0, 10), asset); i++) t.setUTCDate(t.getUTCDate() - 1);
  return t.toISOString().slice(0, 10);
}
// Si el dato viene fechado en un día sin rueda, se lo fecha en el último día hábil (el cierre que realmente es).
export function closeDay(x, asset) {
  if (!x?.date) return x;
  const d = String(x.date).slice(0, 10), c = lastMarketDay(d, asset);
  return c === d ? x : { ...x, date: c, closed: true };
}
