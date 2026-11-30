// Prüfansicht Gemoll-Einträge: erkannte Eintragsanfänge je Seite ansehen und korrigieren
// Korrekturen -> data/gemoll/eintraege_korrekturen.csv (blatt;spalte;y;aktion;lemma), angewendet beim Neubau (Etappe entries)
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // Datenlader (wie im Tool)
  if (!window.GST) {
    const GST = window.GST = { cache: new Map(), pending: new Map() };
    GST.put = (k, d) => { GST.cache.set(k, d); const p = GST.pending.get(k); if (p) { GST.pending.delete(k); p.resolve(d); } };
    GST.load = (path, key) => {
      key = key || path;
      if (GST.cache.has(key)) return Promise.resolve(GST.cache.get(key));
      if (GST.pending.has(key)) return GST.pending.get(key).promise;
      let resolve; const promise = new Promise(r => { resolve = r; });
      GST.pending.set(key, { resolve, promise });
      const s = document.createElement('script'); s.src = 'data/' + path + '.js?t=' + Date.now();
      s.onload = s.onerror = () => { s.remove(); if (GST.pending.has(key)) { GST.pending.delete(key); GST.cache.set(key, null); resolve(null); } };
      document.head.appendChild(s);
      return promise;
    };
  }

  let leaves = [], leafIdx = 0, selected = null, dirty = false;
  const corr = new Map();          // "leaf|spalte|y" -> {blatt, spalte, y, aktion, lemma}
  const ck = (leaf, col, y) => `${leaf}|${col}|${y}`;

  function toast(t, ms) { const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d); setTimeout(() => d.remove(), ms || 2500); }
  function setDirty(v) { dirty = v; updateStatus(); }
  function updateStatus() {
    const n = corr.size;
    const cols = Gemoll.columns() || [];
    const bad = cols.reduce((s, c) => s + c.entries.filter(e => e.flags & 2).length, 0);
    $('#status').textContent = `${n} Korrektur${n === 1 ? '' : 'en'}${dirty ? ' (ungespeichert)' : ''} · ${bad} nicht zugeordnete Einträge im Index`;
  }

  // ---------- Korrekturen laden/speichern ----------
  function parseCsv(text) {
    text = text.replace(/^﻿/, '');
    const lines = text.split(/\r?\n/).filter(l => l.trim());
    if (!lines.length) return [];
    const head = lines[0].split(';').map(h => h.trim());
    return lines.slice(1).map(l => {
      const cells = []; let f = '', q = false;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (q) { if (c === '"') { if (l[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; }
        else if (c === '"') q = true; else if (c === ';') { cells.push(f); f = ''; } else f += c;
      }
      cells.push(f);
      return Object.fromEntries(head.map((h, i) => [h, (cells[i] || '').trim()]));
    });
  }
  const csvField = s => /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  function toCsv() {
    const rows = [...corr.values()].sort((a, b) => a.blatt - b.blatt || a.spalte - b.spalte || a.y - b.y);
    return '﻿' + ['blatt;spalte;y;aktion;lemma'].concat(rows.map(r => [r.blatt, r.spalte, r.y, r.aktion, csvField(r.lemma || '')].join(';'))).join('\r\n') + '\r\n';
  }
  async function save() {
    const res = await fetch('api/gemoll/korrekturen', { method: 'POST', body: toCsv(), headers: { 'Content-Type': 'text/csv; charset=utf-8' } }).catch(() => null);
    if (!res || !res.ok) { toast('Speichern nicht möglich – läuft Start.bat?'); return false; }
    setDirty(false); toast('Gespeichert: data\\gemoll\\eintraege_korrekturen.csv'); return true;
  }
  async function apply() {
    if (!(await save())) return;
    toast('Index wird neu berechnet …', 60000);
    const res = await fetch('api/gemoll/rebuild', { method: 'POST' }).catch(() => null);
    const j = res && res.ok ? await res.json() : null;
    if (!j || !j.ok) { toast('Neuberechnung fehlgeschlagen' + (j ? ': ' + j.log.slice(-200) : '')); return; }
    const line = (j.log.split('\n').find(l => l.includes('Einträge:')) || '').replace(/^\[[^\]]+\]\s*/, '');
    location.hash = 'blatt=' + leaves[leafIdx];
    sessionStorage.setItem('gemollToast', 'Übernommen. ' + line);
    location.reload();
  }

  // ---------- Darstellung ----------
  function colsOf(leaf) { return Gemoll.columns().filter(c => c.leaf === leaf); }

  function status(e, c) {
    const k = corr.get(ck(c.leaf, c.col + 1, e.y));
    if (k && (k.aktion === 'loeschen')) return 'del';
    if (k || (e.flags & 1)) return 'hand';
    if (e.flags & 2) return 'bad';
    if (e.conf < 90 || (e.flags & 4)) return 'lex';
    return 'ok';
  }

  function render() {
    const leaf = leaves[leafIdx];
    const info = Gemoll.pageInfo(leaf);
    $('#pageInput').value = info.page;
    history.replaceState(null, '', '#blatt=' + leaf);
    const img = $('#pageImg');
    img.src = `data/gemoll/pages/${String(leaf).padStart(4, '0')}.webp`;
    const box = $('#pagebox');
    box.querySelectorAll('.mk').forEach(m => m.remove());
    const cols = colsOf(leaf);
    // neue Einträge aus Korrekturen (noch nicht im Index)
    const extra = [...corr.values()].filter(r => r.blatt === leaf && r.aktion === 'neu');
    const place = () => {
      const k = img.clientWidth / 1400;
      box.querySelectorAll('.mk').forEach(m => m.remove());
      cols.forEach(c => {
        c.entries.forEach((e, i) => {
          const m = document.createElement('div');
          m.className = 'mk ' + status(e, c) + (selected === `${c.col}|${e.y}` ? ' sel' : '');
          m.dataset.n = i + 1; m.dataset.sel = `${c.col}|${e.y}`;
          m.style.left = (c.x0 * k) + 'px'; m.style.top = ((e.y - 3) * k) + 'px'; m.style.width = ((c.x1 - c.x0) * k * 0.35) + 'px';
          m.title = e.label;
          box.appendChild(m);
        });
      });
      extra.forEach(r => {
        const c = cols.find(x => x.col === r.spalte - 1) || cols[0];
        const m = document.createElement('div');
        m.className = 'mk hand'; m.dataset.n = '+'; m.dataset.sel = `${r.spalte - 1}|${r.y}`;
        m.style.left = (c.x0 * k) + 'px'; m.style.top = ((r.y - 3) * k) + 'px'; m.style.width = ((c.x1 - c.x0) * k * 0.35) + 'px';
        m.title = r.lemma; box.appendChild(m);
      });
    };
    if (img.complete && img.naturalWidth) place(); else img.onload = place;
    window.onresize = place;

    // Liste
    $('#elist').innerHTML = cols.map(c => {
      const rows = c.entries.map((e, i) => ({ e, i }));
      const ex = extra.filter(r => r.spalte - 1 === c.col).map(r => ({ e: { y: r.y, label: r.lemma, conf: 100, flags: 1, isNew: true }, i: -1 }));
      const all = rows.concat(ex).sort((a, b) => a.e.y - b.e.y);
      return `<div class="colh">${c.col === 0 ? 'Linke' : 'Rechte'} Spalte · Kopf: ${esc(c.von || '?')} – ${esc(c.bis || '?')}${c.cont ? ' · beginnt mit Fortsetzung' : ''}</div>` +
        all.map(({ e, i }) => {
          const k = corr.get(ck(leaf, c.col + 1, e.y));
          const val = k && k.aktion !== 'loeschen' ? k.lemma : e.label;
          const del = k && k.aktion === 'loeschen';
          return `<div class="erow ${selected === `${c.col}|${e.y}` ? 'sel' : ''} ${del ? 'deleted' : ''}" data-sel="${c.col}|${e.y}">
            <span class="n">${e.isNew ? '+' : i + 1}</span>
            <input data-col="${c.col}" data-y="${e.y}" data-orig="${esc(e.label)}" data-new="${e.isNew ? 1 : ''}" value="${esc(val)}" class="${k ? 'changed' : ''}" spellcheck="false">
            <span class="c" title="Konfidenz">${e.isNew ? 'neu' : e.flags & 2 ? '?' : e.conf}</span>
            <button class="x" data-del="${c.col}|${e.y}" title="${e.isNew ? 'Neuen Eintrag verwerfen' : 'Falsch erkannt – löschen'}">✕</button>
          </div>`;
        }).join('');
    }).join('');
    updateStatus();
  }

  function select(sel, scroll) {
    selected = sel;
    document.querySelectorAll('.mk').forEach(m => m.classList.toggle('sel', m.dataset.sel === sel));
    document.querySelectorAll('.erow').forEach(r => r.classList.toggle('sel', r.dataset.sel === sel));
    if (scroll) {
      const row = document.querySelector(`.erow[data-sel="${sel}"]`);
      if (row) { row.scrollIntoView({ block: 'center' }); row.querySelector('input').focus(); }
    }
  }

  // ---------- Ereignisse ----------
  $('#pagebox').addEventListener('click', e => {
    const mk = e.target.closest('.mk');
    if (mk) { select(mk.dataset.sel, true); return; }
    // Klick in den Scan: fehlenden Eintrag an dieser Zeile hinzufügen
    const img = $('#pageImg'); const r = img.getBoundingClientRect(); const k = img.clientWidth / 1400;
    const x = (e.clientX - r.left) / k, y = Math.round((e.clientY - r.top) / k) - 12;
    const leaf = leaves[leafIdx];
    const c = colsOf(leaf).find(c => x >= c.x0 - 20 && x <= c.x1 + 20);
    if (!c) return;
    const lemma = prompt('Fehlender Eintrag an dieser Stelle – Lemma (Griechisch oder Beta-Code):');
    if (!lemma) return;
    const l = Greek.hasLatin(lemma) ? Greek.beta(lemma) : lemma.trim();
    corr.set(ck(leaf, c.col + 1, y), { blatt: leaf, spalte: c.col + 1, y, aktion: 'neu', lemma: l });
    setDirty(true); render(); select(`${c.col}|${y}`, true);
  });
  $('#elist').addEventListener('click', e => {
    const d = e.target.closest('[data-del]');
    if (d) {
      const [col, y] = d.dataset.del.split('|').map(Number);
      const leaf = leaves[leafIdx], key = ck(leaf, col + 1, y);
      const k = corr.get(key);
      if (k && (k.aktion === 'loeschen' || k.aktion === 'neu')) corr.delete(key);
      else corr.set(key, { blatt: leaf, spalte: col + 1, y, aktion: 'loeschen', lemma: '' });
      setDirty(true); render(); return;
    }
    const row = e.target.closest('.erow');
    if (row) select(row.dataset.sel, false);
  });
  $('#elist').addEventListener('change', e => {
    const inp = e.target.closest('input[data-y]');
    if (!inp) return;
    let v = inp.value.trim(); if (Greek.hasLatin(v)) { v = Greek.beta(v); inp.value = v; }
    const leaf = leaves[leafIdx], col = +inp.dataset.col, y = +inp.dataset.y, key = ck(leaf, col + 1, y);
    if (inp.dataset.new) { const k = corr.get(key); if (k) k.lemma = v; }
    else if (v === inp.dataset.orig) corr.delete(key);
    else corr.set(key, { blatt: leaf, spalte: col + 1, y, aktion: 'lemma', lemma: v });
    inp.classList.toggle('changed', corr.has(key));
    setDirty(true);
  });
  $('#elist').addEventListener('keydown', e => {
    if (e.key !== 'Enter') return;
    const all = [...document.querySelectorAll('#elist input')]; const i = all.indexOf(e.target);
    e.target.dispatchEvent(new Event('change', { bubbles: true }));
    if (all[i + 1]) { all[i + 1].focus(); all[i + 1].select(); }
  });
  const badCount = leaf => colsOf(leaf).reduce((s, c) => s + c.entries.filter(e => e.flags & 2).length, 0);
  function go(dir) {
    let i = leafIdx;
    do { i += dir; } while ($('#onlyBad').checked && i > 0 && i < leaves.length - 1 && badCount(leaves[i]) < 3);
    if (i >= 0 && i < leaves.length) { leafIdx = i; selected = null; render(); window.scrollTo(0, 0); }
  }
  $('#prev').onclick = () => go(-1);
  $('#next').onclick = () => go(1);
  $('#pageInput').onchange = () => {
    const i = leaves.findIndex(l => Gemoll.pageInfo(l).page === $('#pageInput').value.trim());
    if (i >= 0) { leafIdx = i; selected = null; render(); }
  };
  $('#lemmaInput').onchange = async () => {
    let q = $('#lemmaInput').value.trim(); if (!q) return;
    if (Greek.hasLatin(q)) q = Greek.beta(q);
    const r = await Gemoll.search(q);
    if (!r) return;
    leafIdx = leaves.indexOf(r.leaf); render();
    if (r.entry) select(`${r.col}|${r.entry.y}`, true);
    toast((r.sure ? 'Gefunden: ' : 'Vermutete Stelle: ') + (r.entry ? r.entry.label : '') + ' (S. ' + r.page + ')');
  };
  $('#saveBtn').onclick = save;
  $('#applyBtn').onclick = apply;
  document.addEventListener('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); }
    if (e.target.matches('input')) return;
    if (e.key === 'ArrowRight') go(1);
    if (e.key === 'ArrowLeft') go(-1);
  });
  window.addEventListener('beforeunload', e => { if (dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- Start ----------
  (async () => {
    try { await Gemoll.load(); }
    catch (e) { document.body.insertAdjacentHTML('beforeend', '<div class="toast">Gemoll-Daten fehlen – zuerst build_gemoll.ps1 -Stage entries ausführen.</div>'); return; }
    leaves = [...new Set(Gemoll.columns().map(c => c.leaf))];
    try {
      const t = await (await fetch('data/gemoll/eintraege_korrekturen.csv', { cache: 'no-store' })).text();
      if (!t.startsWith('<')) parseCsv(t).forEach(r => {
        const blatt = +r.blatt, spalte = +r.spalte, y = +r.y;
        if (blatt && spalte && !isNaN(y)) corr.set(ck(blatt, spalte, y), { blatt, spalte, y, aktion: r.aktion, lemma: r.lemma });
      });
    } catch (e) { /* noch keine Korrekturen */ }
    const m = location.hash.match(/blatt=(\d+)/);
    leafIdx = m ? Math.max(0, leaves.indexOf(+m[1])) : 0;
    render();
    const msg = sessionStorage.getItem('gemollToast'); if (msg) { sessionStorage.removeItem('gemollToast'); toast(msg, 5000); }
  })();
})();
