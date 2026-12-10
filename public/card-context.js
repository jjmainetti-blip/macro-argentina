// v271 · Contexto del último dato de cada tarjeta de «Pulso económico» («el más bajo en 15 meses», «acumula 3 subas
// consecutivas», «cortó una racha de 5 bajas»…). Misma lógica en el navegador (leyenda de la tarjeta) y en el Worker
// (asunto y cuerpo del mail de dato nuevo). S = fuentes fusionadas, mismo formato que /api/macro-data.
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const f1 = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
const num = v => v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v);
const sg = v => { const x = Math.round(v * 10) / 10; return `${x > 0 ? '+' : x < 0 ? '−' : ''}${f1.format(Math.abs(x))}`; };
const shiftYm = (ym, n) => { let [y, m] = ym.split('-').map(Number); m += n; while (m < 1) { m += 12; y--; } while (m > 12) { m -= 12; y++; } return `${y}-${String(m).padStart(2, '0')}`; };
const ORD = ['', '', 'segundo', 'tercer', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno', 'décimo'];

// Períodos: AAAA-MM, AAAA-Qn, AAAA-Sn → índice lineal (para saber si son consecutivos) y nombre.
function pIndex(p) {
  let m = String(p).match(/^(\d{4})-(\d{2})$/); if (m) return { i: +m[1] * 12 + +m[2] - 1, unit: ['mes', 'meses'] };
  m = String(p).match(/^(\d{4})-Q([1-4])$/); if (m) return { i: +m[1] * 4 + +m[2] - 1, unit: ['trimestre', 'trimestres'] };
  m = String(p).match(/^(\d{4})-S([12])$/); if (m) return { i: +m[1] * 2 + +m[2] - 1, unit: ['semestre', 'semestres'] };
  return null;
}
export function periodName(p, withYear = true) {
  let m = String(p).match(/^(\d{4})-(\d{2})$/); if (m) return `${MESES[+m[2] - 1]}${withYear ? ` ${m[1]}` : ''}`;
  m = String(p).match(/^(\d{4})-Q([1-4])$/); if (m) return `${m[2]}.º trimestre${withYear ? ` de ${m[1]}` : ''}`;
  m = String(p).match(/^(\d{4})-S([12])$/); if (m) return `${m[2]}.º semestre${withYear ? ` de ${m[1]}` : ''}`;
  return String(p);
}
const sinceName = p => /^\d{4}-\d{2}$/.test(p) ? periodName(p) : `el ${periodName(p)}`;
// Serie consecutiva (sin huecos) que termina en p, de la más vieja a la más nueva.
function runTo(map, p) {
  const ks = Object.keys(map || {}).filter(k => pIndex(k) && num(map[k]) !== null && k <= p).sort((a, b) => pIndex(a).i - pIndex(b).i);
  const out = [];
  for (let j = ks.length - 1; j >= 0; j--) { if (out.length && pIndex(out[0][0]).i - pIndex(ks[j]).i !== 1) break; out.unshift([ks[j], num(map[ks[j]])]); }
  return out.length && out.at(-1)[0] === p ? out : [];
}

function ipcIdx(S) { return Object.fromEntries((S.ipc?.monthly || []).map(r => [String(r.date).slice(0, 7), num(r.index)]).filter(([, v]) => v > 0)); }
const yoyFromLevels = L => Object.fromEntries(Object.keys(L).filter(k => L[shiftYm(k, -12)] > 0).map(k => [k, Math.round((L[k] / L[shiftYm(k, -12)] - 1) * 1000) / 10]));
const momFromLevels = L => Object.fromEntries(Object.keys(L).filter(k => L[shiftYm(k, -1)] > 0).map(k => [k, Math.round((L[k] / L[shiftYm(k, -1)] - 1) * 1000) / 10]));
const pick = (o, f) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k, num(f(v))]).filter(([, v]) => v !== null));

// Métricas de cada tarjeta. kind: 'rate' (nivel de una tasa: inflación, desocupación…), 'level' (nivel: puntos, %, US$)
// o 'change' (variación: los signos marcan subas y bajas). g: género del sujeto (para «el más bajo»/«la más baja»).
// up: qué dirección es «más» (para los extremos de 'level'/'rate' alcanza con alto/bajo).
const P = v => `${f1.format(v)}%`, PS = v => `${sg(v)}%`;
export const CONTEXT_METRICS = {
  ipc: [
    { subj: 'La inflación', g: 'f', kind: 'rate', fmt: P, noun: 'el dato', get: S => Object.fromEntries((S.ipc?.monthly || []).map(r => [String(r.date).slice(0, 7), num(r.value)]).filter(([, v]) => v !== null)) },
    { subj: 'La inflación interanual', g: 'f', kind: 'rate', fmt: P, get: S => yoyFromLevels(ipcIdx(S)), short: true },
  ],
  ipcCaba: [{ subj: 'La inflación porteña', g: 'f', kind: 'rate', fmt: P, get: S => S.ipcCaba?.history }],
  wages: [{ subj: 'El salario registrado', g: 'm', kind: 'change', fmt: v => `${PS(v)} real`, get: S => { const T = S.wages?.monthly?.total || {}, I = ipcIdx(S); return Object.fromEntries(Object.keys(T).filter(k => num(T[k]) > 0 && num(T[shiftYm(k, -1)]) > 0 && I[k] && I[shiftYm(k, -1)]).map(k => [k, Math.round(((T[k] / T[shiftYm(k, -1)]) / (I[k] / I[shiftYm(k, -1)]) - 1) * 1000) / 10])); } }],
  emae: [{ subj: 'La actividad (EMAE)', g: 'f', kind: 'change', fmt: v => `${PS(v)} mensual s.e.`, get: S => S.emaeHistorical?.monthlySaMom }],
  ipi: [{ subj: 'El IPI manufacturero', g: 'm', kind: 'change', fmt: v => `${PS(v)} mensual s.e.`, get: S => S.industryHistorical?.monthlySaMom }],
  isac: [{ subj: 'La construcción (ISAC)', g: 'f', kind: 'change', fmt: v => `${PS(v)} mensual s.e.`, get: S => S.isacHistorical?.monthlySaMom }],
  arca: [{ subj: 'La recaudación', g: 'f', kind: 'rate', fmt: v => `${PS(v)} interanual`, get: S => ({ ...(S.arca?.history || {}), ...(S.arca?.latest?.ym && num(S.arca.latest.yoy) !== null ? { [S.arca.latest.ym]: S.arca.latest.yoy } : {}) }), growth: true }],
  icg: [{ subj: 'La confianza en el gobierno', g: 'f', kind: 'level', fmt: v => `${f1.format(v)} puntos`, get: S => S.icg?.history }],
  icc: [{ subj: 'La confianza del consumidor', g: 'f', kind: 'level', fmt: v => `${f1.format(v)} puntos`, get: S => S.icc?.history }],
  autos: [{ subj: 'Los patentamientos', g: 'mp', kind: 'change', fmt: v => `${PS(v)} interanual`, get: S => yoyFromLevels({ ...(S.activityPulse?.autos?.history?.['Patentamientos (unidades)'] || {}), ...(S.autos?.history?.['Patentamientos (unidades)'] || {}) }) }],
  came: [{ subj: 'Las ventas minoristas pyme', g: 'fp', kind: 'change', fmt: v => `${PS(v)} interanual`, get: S => S.came?.monthlyYoy }],
  super: [{ subj: 'Las ventas en supermercados', g: 'fp', kind: 'change', fmt: v => `${PS(v)} interanual`, get: S => S.supermarkets?.monthlyYoy }],
  scentia: [{ subj: 'El consumo masivo', g: 'm', kind: 'change', fmt: v => `${PS(v)} interanual`, get: S => S.scentia?.monthlyYoy }],
  capacity: [{ subj: 'El uso de la capacidad instalada', g: 'm', kind: 'level', fmt: P, get: S => S.capacity?.monthly }],
  cement: [{ subj: 'Los despachos de cemento', g: 'mp', kind: 'change', fmt: v => `${PS(v)} interanual`, get: S => S.cement?.monthlyYoy }],
  credit: [{ subj: 'El crédito al sector privado', g: 'm', kind: 'change', fmt: v => `${PS(v)} real mensual`, get: S => S.creditHistorical?.monthlySaRealMom }],
  mortgage: [{ subj: 'El crédito hipotecario', g: 'm', kind: 'level', fmt: v => `US$ ${f0.format(v)} M`, get: S => S.mortgageFlows?.monthlyTotalUsdConst || S.mortgageFlows?.monthlyTotalUsd }],
  arrears: [{ subj: 'La mora bancaria', g: 'f', kind: 'rate', fmt: P, get: S => S.arrearsHistorical?.monthlyTotal }],
  trade: [{ subj: 'El saldo comercial', g: 'm', kind: 'level', fmt: v => `US$ ${f0.format(v)} M`, get: S => S.tradeHistorical?.monthlyBalance }],
  ila: [{ subj: 'El Índice Líder', g: 'm', kind: 'change', fmt: v => `${PS(v)} mensual`, get: S => pick(S.ilaHistorical?.monthly, r => r?.mom) }],
  iga: [{ subj: 'El IGA-OJF', g: 'm', kind: 'change', fmt: v => `${PS(v)} mensual s.e.`, get: S => pick(S.igaHistorical?.monthly, r => r?.momSa) }],
  bop: [{ subj: 'La cuenta corriente', g: 'f', kind: 'level', fmt: v => `US$ ${f0.format(v)} M`, get: S => S.bopHistorical?.quarterly?.CA }],
  poverty: [{ subj: 'La pobreza', g: 'f', kind: 'rate', fmt: P, get: S => S.poverty?.semesters }],
};

const EQ = (a, b) => Math.round(a * 10) === Math.round(b * 10);
// Hechos sobre el último valor de una serie: extremos, rachas, cortes de racha y valores repetidos.
export function analyze(series, p, kind) {
  const run = runTo(series, p); if (run.length < 4) return [];
  const v = run.at(-1)[1], unit = pIndex(p).unit, facts = [];
  const all = Object.entries(series).filter(([k, x]) => pIndex(k) && num(x) !== null && k < p).sort((a, b) => pIndex(a[0]).i - pIndex(b[0]).i);
  // Extremos: la última vez que la serie estuvo igual o más baja (o alta).
  for (const dir of ['low', 'high']) {
    const prev = [...all].reverse().find(([, x]) => dir === 'low' ? x <= v + 1e-9 : x >= v - 1e-9);
    const n = prev ? pIndex(p).i - pIndex(prev[0]).i : null;
    if (kind === 'change' && (dir === 'low' ? v >= 0 : v <= 0)) continue; // en variaciones: mayor suba / mayor caída
    if (prev && n >= (unit[0] === 'mes' ? 6 : 3)) facts.push({ t: 'ext', dir, n, since: prev[0], score: (n >= 12 || unit[0] !== 'mes' ? 100 : 50) + n });
    else if (prev && n >= 3) facts.push({ t: 'ext', dir, n, since: prev[0], score: 20 + n }); // menor prioridad: sólo si no hay nada mejor
    if (!prev && all.length >= 12) facts.push({ t: 'ext', dir, n: null, since: all[0][0], record: true, score: 200 });
  }
  if (kind === 'change') {
    // Rachas de signo: meses seguidos con variación positiva (subas) o negativa (bajas).
    const s = x => (Math.round(x * 10) > 0 ? 1 : Math.round(x * 10) < 0 ? -1 : 0), cur = s(v);
    let k = 0; for (let j = run.length - 1; j >= 0 && s(run[j][1]) === cur && cur; j--) k++;
    if (cur && k >= 3) facts.push({ t: 'streak', dir: cur > 0 ? 'up' : 'down', n: k, score: 60 + k * 5 });
    if (cur && k === 2) facts.push({ t: 'streak', dir: cur > 0 ? 'up' : 'down', n: 2, score: 30 });
    if (cur && k === 1) { let b = 0; for (let j = run.length - 2; j >= 0 && s(run[j][1]) === -cur; j--) b++; if (b >= 3) facts.push({ t: 'break', dir: cur > 0 ? 'down' : 'up', n: b, score: 58 + b * 5 }); else if (b >= 1) facts.push({ t: 'break', dir: cur > 0 ? 'down' : 'up', n: b, score: 25 }); }
  } else {
    // Rachas de movimiento del nivel: subió/bajó N veces seguidas, cortó una racha, o se repite el mismo valor.
    const mv = []; for (let j = 1; j < run.length; j++) mv.push(EQ(run[j][1], run[j - 1][1]) ? 0 : run[j][1] > run[j - 1][1] ? 1 : -1);
    const cur = mv.at(-1);
    if (cur) {
      let k = 0; for (let j = mv.length - 1; j >= 0 && mv[j] === cur; j--) k++;
      if (k >= 3) facts.push({ t: 'mstreak', dir: cur > 0 ? 'up' : 'down', n: k, score: 60 + k * 5 });
      if (k === 2) facts.push({ t: 'mstreak', dir: cur > 0 ? 'up' : 'down', n: 2, score: 30 });
      if (k === 1) { let b = 0; for (let j = mv.length - 2; j >= 0 && mv[j] === -cur; j--) b++; if (b >= 3) facts.push({ t: 'mbreak', dir: cur > 0 ? 'down' : 'up', n: b, score: 58 + b * 5 }); else if (b >= 1) facts.push({ t: 'mbreak', dir: cur > 0 ? 'down' : 'up', n: b, score: 25 }); }
    } else {
      let k = 1; for (let j = run.length - 2; j >= 0 && EQ(run[j][1], v); j--) k++;
      if (k >= 3) facts.push({ t: 'flat', n: k, score: 45 + k * 3 }); else facts.push({ t: 'flat', n: 2, score: 20 });
    }
  }
  return facts.sort((a, b) => b.score - a.score);
}

function phrase(f, m, p) {
  const fem = /^f/.test(m.g), pl = /p$/.test(m.g), unit = pIndex(p).unit;
  const art = fem ? (pl ? 'las' : 'la') : (pl ? 'los' : 'el'), adj = (b, h) => `${art} ${f.dir === 'low' ? b : h}`;
  const nU = n => `${n} ${n === 1 ? unit[0] : unit[1]}`, since = s => sinceName(s), reg = pl ? 'registraron' : 'registró';
  const verb = pl ? 'acumulan' : 'acumula', cut = pl ? 'cortaron' : 'cortó', ser = pl ? 'son' : 'es', llevar = pl ? 'llevan' : 'lleva';
  if (f.t === 'ext') {
    if (m.kind === 'change') {
      const what = f.dir === 'high' ? 'la mayor suba' : 'la mayor caída';
      return f.record ? `${reg} ${what} de toda la serie (desde ${since(f.since)})` : `${reg} ${what} en ${nU(f.n)} (desde ${since(f.since)})`;
    }
    const w = fem ? (pl ? ['más bajas', 'más altas'] : ['más baja', 'más alta']) : (pl ? ['más bajos', 'más altos'] : ['más bajo', 'más alto']);
    const lvl = `${ser} ${adj(w[0], w[1])}`;
    return f.record ? `${lvl} de toda la serie (desde ${since(f.since)})` : `${lvl} en ${nU(f.n)} (desde ${since(f.since)})`;
  }
  if (f.t === 'streak') return f.n === 2 ? `${reg} la segunda ${f.dir === 'up' ? 'suba' : 'baja'} consecutiva` : `${verb} ${f.n} ${f.dir === 'up' ? 'subas' : 'bajas'} consecutivas`;
  if (f.t === 'break') return f.n >= 3 ? `${cut} una racha de ${f.n} ${f.dir === 'up' ? 'subas' : 'bajas'} consecutivas` : `${f.dir === 'down' ? (pl ? 'volvieron a crecer' : 'volvió a crecer') : (pl ? 'volvieron a caer' : 'volvió a caer')} tras ${f.n === 1 ? (f.dir === 'down' ? 'una baja' : 'una suba') : `${f.n} ${f.dir === 'down' ? 'bajas' : 'subas'}`}`;
  if (f.t === 'mstreak') return f.n <= 10 ? `${f.dir === 'up' ? (pl ? 'subieron' : 'subió') : (pl ? 'bajaron' : 'bajó')} por ${ORD[f.n]} ${unit[0]} consecutivo` : `${f.dir === 'up' ? (pl ? 'subieron' : 'subió') : (pl ? 'bajaron' : 'bajó')} ${f.n} ${unit[1]} seguidos`;
  if (f.t === 'mbreak') return `${f.dir === 'down' ? (pl ? 'volvieron a subir' : 'volvió a subir') : (pl ? 'volvieron a bajar' : 'volvió a bajar')} ${f.n >= 3 ? `después de ${f.n} ${f.dir === 'down' ? 'bajas' : 'subas'} seguidas` : `tras ${f.n === 1 ? (f.dir === 'down' ? 'una baja' : 'una suba') : `${f.n} ${f.dir === 'down' ? 'bajas' : 'subas'}`}`}`;
  if (f.t === 'flat') return f.n === 2 ? `${pl ? 'repitieron' : 'repitió'} el valor ${/^\d{4}-\d{2}$/.test(p) ? 'del mes' : 'del período'} anterior` : `${llevar} ${nU(f.n)} en el mismo nivel`;
  return '';
}

// Frases de contexto del período p (o del último dato) de la tarjeta. Devuelve [] si no hay nada destacable.
export function cardContext(key, S = {}, p = null) {
  const out = [];
  for (const m of CONTEXT_METRICS[key] || []) {
    let series = {}; try { series = m.get(S) || {}; } catch { continue; }
    const pp = p && num(series[p]) !== null ? p : Object.keys(series).filter(k => pIndex(k) && num(series[k]) !== null).sort((a, b) => pIndex(a).i - pIndex(b).i).at(-1);
    if (!pp) continue;
    const facts = analyze(series, pp, m.kind); if (!facts.length) continue;
    const top = [facts[0]]; const second = facts.find(f => f !== facts[0] && f.t !== facts[0].t && f.score >= 60 && !(f.t === 'ext' && facts[0].t === 'ext')); if (second && top[0].score >= 60) top.push(second);
    const v = num(series[pp]), head = m.short ? `${m.subj} (${m.fmt(v)})` : `${m.subj} ${/^\d{4}-\d{2}$/.test(pp) ? 'de' : 'del'} ${periodName(pp, false)} (${m.fmt(v)})`;
    out.push(`${head} ${top.map(f => phrase(f, m, pp)).join(' y ')}`);
  }
  return out;
}
export const cardContextText = (key, S, p) => { const c = cardContext(key, S, p); return c.length ? `${c.join('. ')}.` : ''; };
if (typeof window !== 'undefined') { window.MacroCardContext = { cardContext, cardContextText, analyze, CONTEXT_METRICS }; try { if (typeof window.renderKpiCards === 'function' && window.kpiSourceCacheReady !== false) window.renderKpiCards(); } catch { } }
