// Prüfansicht für den Gemoll-Seitenindex (data/gemoll/seitenindex.csv)
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const FIELDS = ['sp1_von', 'sp1_bis', 'sp2_von', 'sp2_bis'];
  const ENTRY_BOX = { sp1_von: 'e0F', sp1_bis: 'e0L', sp2_von: 'e1F', sp2_bis: 'e1L' };
  const LABEL = { sp1_von: 'linke Spalte – erstes Lemma', sp1_bis: 'linke Spalte – letztes Lemma', sp2_von: 'rechte Spalte – erstes Lemma', sp2_bis: 'rechte Spalte – letztes Lemma' };
  const STORE = 'gst.gemollReview';
  let header = [], rows = [], filter = 'low', dirty = false;

  // ---------- CSV ----------
  function parseCsv(text) {
    text = text.replace(/^﻿/, '');
    const out = []; let row = [], field = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ';') { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') {
        if (c === '\r' && text[i + 1] === '\n') i++;
        row.push(field); field = '';
        if (row.length > 1 || row[0] !== '') out.push(row);
        row = [];
      } else field += c;
    }
    if (field !== '' || row.length) { row.push(field); out.push(row); }
    return out;
  }
  const csvField = s => /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;

  function toCsv() {
    const cols = header.includes('geprueft') ? header : header.concat(['geprueft']);
    const lines = [cols.join(';')];
    for (const r of rows) {
      r.erstes_lemma = r.sp1_von; r.letztes_lemma = r.sp2_bis;
      r.pruefung = r.warn.join(', ');
      r.geprueft = r.checked ? '1' : '';
      lines.push(cols.map(c => csvField(String(r[c] == null ? '' : r[c]))).join(';'));
    }
    return '﻿' + lines.join('\r\n') + '\r\n';
  }

  // ---------- Alphabet-Prüfung (live) ----------
  const N = s => Greek.norm(s || '').replace(/[^α-ω]/g, '');
  function seqValues() {
    const seq = [];
    rows.forEach((r, ri) => FIELDS.forEach((f, fi) => { const n = N(r[f]); if (n) seq.push({ ri, f, n }); }));
    return seq;
  }
  function recheck() {
    rows.forEach(r => { r.warn = []; r.warnField = {}; });
    const seq = seqValues();
    for (let k = 0; k < seq.length; k++) {
      const cur = seq[k].n;
      const p1 = seq[k - 1], p2 = seq[k - 2], n1 = seq[k + 1], n2 = seq[k + 2];
      const badPrev = p1 && cur < p1.n && (!p2 || cur < p2.n);
      const badNext = n1 && cur > n1.n && (!n2 || cur > n2.n);
      if (badPrev || badNext) {
        const r = rows[seq[k].ri];
        const msg = badPrev ? `kommt alphabetisch vor „${(p1.n)}“ (davor)` : `kommt alphabetisch nach „${n1.n}“ (danach)`;
        r.warn.push(seq[k].f + ' passt nicht ins Alphabet');
        r.warnField[seq[k].f] = msg;
      }
    }
    rows.forEach(r => FIELDS.forEach(f => { if (!N(r[f])) { r.warn.push(f + ' fehlt'); r.warnField[f] = 'leer'; } }));
  }

  // ---------- Filter & Darstellung ----------
  function visible(r) {
    if (filter === 'all') return true;
    if (filter === 'open') return !r.checked;
    if (filter === 'flag') return r.origFlag || r.warn.length > 0;
    return r.conf < 0.7 || r.origFlag || r.warn.length > 0;
  }

  function cropStyle(leaf, box, dispW) {
    const [x, y, w, h] = box;
    const k = dispW / w;
    return `width:${Math.round(dispW)}px;height:${Math.round(h * k)}px;background-image:url(data/gemoll/pages/${String(leaf).padStart(4, '0')}.webp);` +
      `background-size:${Math.round(1400 * k)}px auto;background-position:-${Math.round(x * k)}px -${Math.round(y * k)}px`;
  }

  function headBox(b) {
    if (!b.hL && !b.hR) return null;
    const bs = [b.hL, b.hR].filter(Boolean);
    const x = Math.min(...bs.map(v => v[0])) - 10, y = Math.min(...bs.map(v => v[1])) - 6;
    const r = Math.max(...bs.map(v => v[0] + v[2])) + 10, bt = Math.max(...bs.map(v => v[1] + v[3])) + 6;
    return [Math.max(0, x), Math.max(0, y), r - x, bt - y];
  }

  let io = null;
  function render() {
    const list = $('#list');
    const width = Math.max(560, Math.min(1140, list.clientWidth || window.innerWidth - 40)) - 30;
    const shown = rows.map((r, i) => [r, i]).filter(([r]) => visible(r));
    if (!shown.length) { list.innerHTML = '<div class="empty">Keine Seiten in dieser Auswahl.</div>'; updateProgress(); return; }
    const always = $('#showEntries').checked;
    list.innerHTML = shown.map(([r, i]) => {
      const b = (window.GEMOLL_BOXES || {})[r.blatt] || {};
      const hb = headBox(b);
      const prev = rows[i - 1], next = rows[i + 1];
      const field = (f) => {
        const eb = b[ENTRY_BOX[f]];
        const showE = always || !hb || r.warnField[f] || r.conf < 0.4;
        const ebox = eb ? [eb[0] - 4, eb[1] - 2, Math.round(eb[2] * 1.7), eb[3] + 4] : null;
        return `<div class="fld">
          <label><span>${LABEL[f]}</span><span title="Roh-OCR">${esc(r.ocrParts[FIELDS.indexOf(f)] || '')}</span></label>
          <input data-i="${i}" data-f="${f}" value="${esc(r[f])}" class="${r[f] !== r.orig[f] ? 'changed' : ''}" spellcheck="false" autocomplete="off">
          <div class="warn">${r.warnField[f] ? '⚠ ' + esc(r.warnField[f]) : ''}</div>
          ${ebox ? `<div class="crop ecrop" data-lazy style="${cropStyle(r.blatt, ebox, Math.min(width / 2 - 30, ebox[2] * 1.1))}" data-bg title="erste/letzte Eintragszeile der Spalte" ${showE ? '' : 'hidden'}></div>` : ''}
        </div>`;
      };
      return `<section class="rv-card ${r.checked ? 'checked' : ''}" data-i="${i}">
        <div class="rv-head"><b>S. ${esc(r.druckseite)}</b><span>Blatt ${esc(r.blatt)}</span>
          <span>Konfidenz ${r.conf.toFixed(2)}</span>
          ${r.warn.length ? `<span class="flag">⚠ ${esc(r.warn.join(', '))}</span>` : ''}
          <span class="spacer"></span>
          <span class="ctx">davor: ${esc(prev ? prev.sp2_bis : '—')} · danach: ${esc(next ? next.sp1_von : '—')}</span>
          <button class="linkbtn" data-toggle-entries="${i}">Eintragszeilen</button>
          <button class="linkbtn" data-page="${esc(r.blatt)}">Ganze Seite ↗</button>
          <label><input type="checkbox" data-check="${i}" ${r.checked ? 'checked' : ''}> geprüft</label>
        </div>
        ${hb ? `<div class="crop" data-lazy style="${cropStyle(r.blatt, hb, Math.min(width, hb[2] * 1.2))}"></div>` : '<div class="help">Kein Kolumnentitel erkannt – Eintragszeilen verwenden.</div>'}
        <div class="fields">
          <div class="colbox"><h4>Linke Spalte</h4>${field('sp1_von')}${field('sp1_bis')}</div>
          <div class="colbox"><h4>Rechte Spalte</h4>${field('sp2_von')}${field('sp2_bis')}</div>
        </div>
      </section>`;
    }).join('');
    // Bilder erst laden, wenn sichtbar
    if (io) io.disconnect();
    io = new IntersectionObserver(es => es.forEach(e => {
      if (e.isIntersecting) { e.target.style.backgroundImage = e.target.dataset.bgUrl; io.unobserve(e.target); }
    }), { rootMargin: '600px' });
    list.querySelectorAll('[data-lazy]').forEach(el => {
      el.dataset.bgUrl = el.style.backgroundImage; el.style.backgroundImage = 'none'; io.observe(el);
    });
    updateProgress();
  }

  function updateProgress() {
    const need = rows.filter(r => r.conf < 0.7 || r.origFlag || r.warn.length);
    const done = need.filter(r => r.checked).length;
    const flagged = rows.filter(r => r.warn.length).length;
    $('#progressText').textContent = `${done} von ${need.length} unsicheren Seiten geprüft · ${flagged} mit Warnung${dirty ? ' · ungespeichert' : ''}`;
    $('#progressBar').style.width = (need.length ? done / need.length * 100 : 100) + '%';
  }

  function refreshCard(i) {
    // Warnungen der Karte und ihrer Nachbarn aktualisieren, ohne neu zu rendern
    for (const j of [i - 1, i, i + 1]) {
      const card = document.querySelector(`.rv-card[data-i="${j}"]`);
      if (!card) continue;
      const r = rows[j];
      FIELDS.forEach(f => {
        const inp = card.querySelector(`input[data-f="${f}"]`);
        const w = inp && inp.parentElement.querySelector('.warn');
        if (w) w.textContent = r.warnField[f] ? '⚠ ' + r.warnField[f] : '';
        if (inp) inp.classList.toggle('changed', r[f] !== r.orig[f]);
      });
      const fl = card.querySelector('.rv-head .flag');
      if (fl) fl.textContent = r.warn.length ? '⚠ ' + r.warn.join(', ') : '';
    }
    updateProgress();
  }

  function saveLocal() {
    const edits = {};
    rows.forEach(r => {
      const ch = FIELDS.filter(f => r[f] !== r.orig[f]);
      if (ch.length || r.checked !== r.origChecked) edits[r.blatt] = { v: Object.fromEntries(FIELDS.map(f => [f, r[f]])), c: r.checked };
    });
    try { localStorage.setItem(STORE, JSON.stringify(edits)); } catch (e) { /* ohne Speicher weiter */ }
  }

  function toast(t) {
    const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
    setTimeout(() => d.remove(), 2500);
  }

  // ---------- Ereignisse ----------
  document.addEventListener('input', e => {
    const inp = e.target.closest('input[data-f]');
    if (!inp) return;
    const r = rows[+inp.dataset.i];
    r[inp.dataset.f] = inp.value.trim();
    dirty = true; recheck(); refreshCard(+inp.dataset.i); saveLocal();
  });
  document.addEventListener('focusout', e => {
    const inp = e.target.closest('input[data-f]');
    if (inp && Greek.hasLatin(inp.value)) { inp.value = Greek.beta(inp.value); inp.dispatchEvent(new Event('input', { bubbles: true })); }
  });
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); return; }
    const inp = e.target.closest('input[data-f]');
    if (!inp || e.key !== 'Enter') return;
    e.preventDefault();
    if (Greek.hasLatin(inp.value)) { inp.value = Greek.beta(inp.value); inp.dispatchEvent(new Event('input', { bubbles: true })); }
    const all = [...document.querySelectorAll('input[data-f]')];
    const idx = all.indexOf(inp);
    if (inp.dataset.f === 'sp2_bis') {
      const i = +inp.dataset.i; rows[i].checked = true; dirty = true; saveLocal();
      const card = inp.closest('.rv-card'); card.classList.add('checked'); card.querySelector('[data-check]').checked = true;
      updateProgress();
    }
    const next = all[idx + 1];
    if (next) { next.focus(); next.select(); next.scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  });
  document.addEventListener('change', e => {
    const cb = e.target.closest('[data-check]');
    if (!cb) return;
    const i = +cb.dataset.check; rows[i].checked = cb.checked; dirty = true; saveLocal();
    cb.closest('.rv-card').classList.toggle('checked', cb.checked); updateProgress();
  });
  document.addEventListener('click', e => {
    const f = e.target.closest('#filters button');
    if (f) { filter = f.dataset.f; document.querySelectorAll('#filters button').forEach(b => b.classList.toggle('on', b === f)); render(); return; }
    const t = e.target.closest('[data-toggle-entries]');
    if (t) { t.closest('.rv-card').querySelectorAll('.ecrop').forEach(c => { c.hidden = !c.hidden; if (!c.hidden && c.dataset.bgUrl) c.style.backgroundImage = c.dataset.bgUrl; }); return; }
    const p = e.target.closest('[data-page]');
    if (p) {
      const o = document.createElement('div'); o.className = 'overlay';
      o.innerHTML = `<img src="data/gemoll/pages/${String(p.dataset.page).padStart(4, '0')}.webp" alt="Seite"><button class="primary">Schließen</button>`;
      o.onclick = ev => { if (ev.target === o || ev.target.tagName === 'BUTTON') o.remove(); };
      document.body.appendChild(o);
    }
  });
  $('#showEntries').onchange = render;
  let lastW = 0, rt = null;
  window.addEventListener('resize', () => {
    clearTimeout(rt);
    rt = setTimeout(() => {
      const w = $('#list').clientWidth;
      if (Math.abs(w - lastW) > 40 && !document.activeElement.matches('input[data-f]')) { lastW = w; render(); }
    }, 250);
  });
  $('#exportBtn').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([toCsv()], { type: 'text/csv;charset=utf-8' }));
    a.download = 'seitenindex.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#saveBtn').onclick = save;
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  async function save() {
    try {
      const res = await fetch('api/gemoll/seitenindex', { method: 'POST', headers: { 'Content-Type': 'text/csv; charset=utf-8' }, body: toCsv() });
      if (!res.ok) throw new Error(res.status);
      rows.forEach(r => { FIELDS.forEach(f => { r.orig[f] = r[f]; }); r.origChecked = r.checked; });
      try { localStorage.removeItem(STORE); } catch (e) { /* egal */ }
      dirty = false; updateProgress(); toast('Gespeichert: data\\gemoll\\seitenindex.csv');
      document.querySelectorAll('input.changed').forEach(i => i.classList.remove('changed'));
    } catch (err) {
      toast('Speichern über den Server nicht möglich – bitte „CSV ⤓“ verwenden (Start.bat starten?)');
    }
  }

  // ---------- Start ----------
  (async () => {
    let text;
    try { text = await (await fetch('data/gemoll/seitenindex.csv', { cache: 'no-store' })).text(); }
    catch (e) { $('#list').innerHTML = '<div class="empty">seitenindex.csv nicht gefunden. Bitte über Start.bat (http://localhost:8765/gemoll-pruefung.html) öffnen.</div>'; return; }
    const data = parseCsv(text);
    header = data[0];
    rows = data.slice(1).map(cells => {
      const r = {}; header.forEach((h, i) => { r[h] = cells[i] == null ? '' : cells[i]; });
      r.conf = parseFloat(r.konfidenz) || 0;
      r.origFlag = !!r.pruefung;
      r.checked = r.geprueft === '1';
      r.origChecked = r.checked;
      r.ocrParts = (r.ocr_kopf || '').split(' | ');
      r.orig = Object.fromEntries(FIELDS.map(f => [f, r[f]]));
      return r;
    });
    // nicht gespeicherte Änderungen aus dem Browser übernehmen
    let edits = {};
    try { edits = JSON.parse(localStorage.getItem(STORE) || '{}'); } catch (e) { edits = {}; }
    let restored = 0;
    rows.forEach(r => { const ed = edits[r.blatt]; if (ed) { FIELDS.forEach(f => { r[f] = ed.v[f]; }); r.checked = ed.c; restored++; } });
    if (restored) { dirty = true; toast(`${restored} ungespeicherte Änderungen wiederhergestellt`); }
    recheck();
    render();
  })();
})();
