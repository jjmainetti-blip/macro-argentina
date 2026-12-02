// v259 · Compartir el resultado de las calculadoras y del conversor de monedas por email, WhatsApp o Instagram.
// Cada herramienta, al calcular, publica un resumen corto con window.mdCalcShare(id, datos) (o null si no hay resultado):
//   { tool, lead, big, rows: [[etiqueta, valor], …], note, hash }
// v260: todos los canales comparten la misma imagen 4:5 con la estética del sitio (monto, resultado y tasa/porcentaje).
(function () {
  'use strict';
  const SITE = 'https://macrodatos.ar';
  const TOOLS = { fxcResult: 'fxConv', updateResult: 'updateCalc', uvaResult: 'uvaCalc', ccResult: 'currencyCalc' };
  const DATA = {};
  const ICON = { x: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h4.6l4.1 5.6L17.6 4H20l-6.2 7.2L20.4 20h-4.6l-4.4-6-5.2 6H4l6.5-7.5z" fill="currentColor"/></svg>', email: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="m4 7 8 6 8-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>', whatsapp: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 0 0-7.8 13.5L3 21l4.6-1.2A9 9 0 1 0 12 3z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M8.8 8.3c.2-.4.5-.4.8-.4h.5c.2 0 .4.1.5.4l.7 1.7c.1.2 0 .4-.1.6l-.5.6c-.1.1-.1.3 0 .5.6 1 1.5 1.9 2.5 2.4.2.1.4.1.5 0l.6-.7c.2-.2.4-.2.6-.1l1.6.8c.2.1.3.3.3.5 0 .8-.6 1.7-1.6 1.8-1.3.2-3-.4-4.6-2-1.6-1.6-2.3-3.3-2.1-4.6.1-.6.3-1.1.4-1.5z" fill="currentColor"/></svg>', instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.3" cy="6.7" r="1.2" fill="currentColor"/></svg>' };
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
  const touch = () => matchMedia('(pointer:coarse)').matches;
  const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };
  const plain = s => String(s ?? '').replace(/<sup>(.*?)<\/sup>/g, '^$1').replace(/\^(-?\d+)/g, (_, d) => [...d].map(c => SUP[c] || c).join('')).replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
  const today = () => { const d = new Date(); return `${d.getDate()} ${MES[d.getMonth()]} ${d.getFullYear()}`; };
  const urlOf = D => `${SITE}/#${D.hash || 'calculadoras'}`;

  // ── Imagen 1080×1350 (Instagram) ─────────────────────────────────────────────────────────────────────────
  const F = (w, px) => `${w} ${px}px Inter, -apple-system, "Segoe UI", Roboto, Arial, sans-serif`;
  let logoP = null;
  const loadLogo = () => logoP ||= new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = '/logo.svg?v=174'; });
  function wrap(ctx, t, maxW, maxLines) {
    const words = plain(t).split(' '), out = []; let line = '';
    for (const w of words) { const test = line ? `${line} ${w}` : w; if (ctx.measureText(test).width > maxW && line) { out.push(line); line = w; } else line = test; }
    if (line) out.push(line);
    if (out.length > maxLines) { out.length = maxLines; out[maxLines - 1] = out[maxLines - 1].replace(/\s*\S*$/, '') + '…'; }
    return out;
  }
  function fit(ctx, t, weight, max, min, maxW) { let s = max; ctx.font = F(weight, s); while (s > min && ctx.measureText(t).width > maxW) { s -= 4; ctx.font = F(weight, s); } return s; }
  function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  async function image(D) {
    try { await document.fonts?.load?.(F(800, 40)); } catch { }
    const W = 1080, H = 1350, P = 84, c = document.createElement('canvas'); c.width = W; c.height = H; const ctx = c.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = '#0b5bd3'; ctx.fillRect(0, 0, W, 12);
    const logo = await loadLogo(); let y = P;
    if (logo) ctx.drawImage(logo, P, y, 52, 52);
    ctx.textBaseline = 'middle'; ctx.fillStyle = '#071b35'; ctx.font = F(800, 30); ctx.fillText('MACRODATOS', P + (logo ? 68 : 0), y + 26);
    ctx.font = F(600, 26); ctx.fillStyle = '#63758b'; ctx.textAlign = 'right'; ctx.fillText(today(), W - P, y + 26); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    // Contenido centrado verticalmente entre el encabezado y el pie: primero se mide, después se dibuja.
    const top = y + 52 + 40, bottom = H - 150, maxW = W - 2 * P, rows = (D.rows || []).slice(0, 4), rh = 118;
    ctx.font = F(600, 42); const leadL = wrap(ctx, D.lead, maxW, 3);
    const big = plain(D.big), bs = fit(ctx, big, 800, 108, 52, maxW);
    ctx.font = F(500, 25); const noteL = D.note ? wrap(ctx, D.note, maxW, 2) : [];
    const hTool = 34, hLead = leadL.length * 58, hBig = bs + 30, hRows = rows.length ? 52 + rows.length * rh : 0, hNote = noteL.length ? 22 + noteL.length * 38 : 0;
    y = top + Math.max(0, (bottom - top - (hTool + 24 + hLead + hBig + hRows + hNote)) / 2);
    y += hTool; ctx.fillStyle = '#0b5bd3'; ctx.font = F(800, 30); ctx.fillText(D.tool.toUpperCase(), P, y); y += 24;
    ctx.fillStyle = '#40556e'; ctx.font = F(600, 42); for (const l of leadL) { y += 58; ctx.fillText(l, P, y); }
    y += hBig; ctx.font = F(800, bs); ctx.fillStyle = '#071b35'; ctx.fillText(big, P, y - 12);
    if (rows.length) {
      y += 40; const bh = rows.length * rh;
      ctx.fillStyle = '#f4f8fd'; rr(ctx, P, y, maxW, bh, 24); ctx.fill(); ctx.strokeStyle = '#dce6f1'; ctx.lineWidth = 2; ctx.stroke();
      rows.forEach(([k, v], i) => {
        const ry = y + i * rh;
        if (i) { ctx.strokeStyle = '#e3ebf4'; ctx.beginPath(); ctx.moveTo(P + 32, ry); ctx.lineTo(W - P - 32, ry); ctx.stroke(); }
        ctx.fillStyle = '#63758b'; ctx.font = F(600, 27); ctx.fillText(plain(k), P + 36, ry + 46);
        const val = plain(v); fit(ctx, val, 800, 40, 24, maxW - 72); ctx.fillStyle = '#071b35'; ctx.fillText(val, P + 36, ry + 94);
      });
      y += bh + 12;
    }
    if (noteL.length) { ctx.fillStyle = '#63758b'; ctx.font = F(500, 25); y += 22; for (const l of noteL) { y += 38; ctx.fillText(l, P, y); } }
    // Pie
    ctx.strokeStyle = '#dce6f1'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(P, H - 120); ctx.lineTo(W - P, H - 120); ctx.stroke();
    ctx.font = F(600, 26); ctx.fillStyle = '#63758b'; ctx.fillText('Calculadoras económicas de Argentina', P, H - 64);
    ctx.font = F(800, 34); ctx.fillStyle = '#0b5bd3'; ctx.textAlign = 'right'; ctx.fillText('macrodatos.ar', W - P, H - 62); ctx.textAlign = 'left';
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
    return { blob, name: `macrodatos-${D.hash || 'calculadora'}.png` };
  }
  function download(blob, name) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000); }

  let toastEl = null, toastT = null;
  function toast(html, ms = 6000) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.className = 'share-toast'; toastEl.setAttribute('role', 'status'); document.body.appendChild(toastEl); }
    toastEl.innerHTML = html; toastEl.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => toastEl.classList.remove('show'), ms);
  }

  // v260 · Todo se comparte como imagen. En el celular, con el menú del sistema (WhatsApp, Mail, X, Instagram…).
  // En la computadora no se puede adjuntar una imagen desde un enlace: se copia al portapapeles (o se descarga) y se
  // abre WhatsApp, X o el correo para pegarla, con una línea de texto y el enlace a la herramienta.
  const NET = { email: 'el correo', whatsapp: 'WhatsApp', x: 'X', instagram: 'Instagram' };
  async function share(id, net) {
    const D = DATA[id]; if (!D) return;
    const url = urlOf(D), line = `${D.tool}: ${plain(D.big)}`, caption = `${line}\nCalculalo en ${url.replace('https://', '')}`;
    const imgP = image(D);
    if (touch() && navigator.share) {
      const { blob, name } = await imgP, file = new File([blob], name, { type: 'image/png' });
      if (navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], text: caption }); } catch (e) { if (e?.name !== 'AbortError') throw e; } return; }
    }
    if (net === 'instagram') {
      const { blob, name } = await imgP; download(blob, name);
      try { await navigator.clipboard?.writeText?.(caption); } catch { }
      toast('Se descargó la imagen (formato Instagram 4:5). Subila desde la app o desde instagram.com; el texto quedó copiado para el epígrafe.', 8000); return;
    }
    // Se abre la pestaña ya (si no, el navegador la bloquea por esperar a la imagen) y se copia la imagen.
    const w = net === 'email' ? null : window.open('about:blank', '_blank');
    let copied = false;
    if (navigator.clipboard?.write && window.ClipboardItem) { try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': imgP.then(r => r.blob) })]); copied = true; } catch { copied = false; } }
    const r = await imgP; if (!copied) download(r.blob, r.name);
    const paste = copied ? 'pegala con Ctrl+V (⌘V en Mac)' : 'adjuntá la imagen que se descargó';
    const href = net === 'x' ? `https://x.com/intent/post?text=${encodeURIComponent(line)}&url=${encodeURIComponent(url)}`
      : net === 'whatsapp' ? `https://wa.me/?text=${encodeURIComponent(`${line} · ${url}`)}`
      : `mailto:?subject=${encodeURIComponent(`${D.tool} · Macrodatos`)}&body=${encodeURIComponent(`Te comparto este cálculo de Macrodatos (${copied ? 'pegá acá la imagen copiada' : 'adjuntá la imagen descargada'}).\n\n${url}`)}`;
    if (net === 'email') location.href = href; else if (w) { try { w.opener = null; } catch { } w.location.href = href; }
    const how = `${copied ? 'La imagen quedó copiada' : 'Se descargó la imagen'}: en ${NET[net]}, ${paste}.`;
    toast(net !== 'email' && !w ? `${how} <a href="${href}" target="_blank" rel="noopener">Abrir ${NET[net]}</a>` : how, 9000);
  }

  function bar(resultId) {
    const out = document.getElementById(resultId); if (!out || out.parentElement.querySelector(`.calc-share[data-for="${resultId}"]`)) return null;
    const el = document.createElement('div'); el.className = 'share-bar calc-share'; el.dataset.for = resultId; el.hidden = true;
    el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'Compartir el resultado');
    el.innerHTML = `<span>Compartir</span>${[['email', 'Email'], ['whatsapp', 'WhatsApp'], ['x', 'X'], ['instagram', 'Instagram']].map(([k, l]) => `<button type="button" data-share="${k}" title="Compartir la imagen del resultado por ${l}">${ICON[k]}<b>${l}</b></button>`).join('')}`;
    out.after(el);
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-share]'); if (!b || b.disabled) return;
      e.preventDefault(); b.disabled = true; b.classList.add('busy');
      try { await share(resultId, b.dataset.share); } catch (err) { toast(String(err?.message || err)); } finally { b.disabled = false; b.classList.remove('busy'); }
    });
    return el;
  }
  window.mdCalcShare = (resultId, D) => {
    if (D) DATA[resultId] = { hash: TOOLS[resultId], ...D }; else delete DATA[resultId];
    const el = document.querySelector(`.calc-share[data-for="${resultId}"]`) || bar(resultId); if (el) el.hidden = !D;
  };
  function init() { for (const id of Object.keys(TOOLS)) { const el = bar(id); if (el && DATA[id]) el.hidden = false; } }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
