// Gemoll (1908): Suche im Scan – Seite per binärer Suche über die Spaltengrenzen, Eintrag per unscharfem Abgleich
// Daten: data/gemoll/entries.js  [leaf, spalte, x0, x1, y0, y1, fortsetzung, von, bis, [[norm, anzeige, y, konf, flags], …]]
(function (global) {
  'use strict';
  let cols = null, pages = null, loading = null;

  function load() {
    if (cols) return Promise.resolve();
    if (loading) return loading;
    loading = Promise.all([GST.load('gemoll/entries'), GST.load('gemoll/pages')]).then(([e, p]) => {
      if (!e || !p) throw new Error('Gemoll-Daten fehlen');
      pages = new Map(p.map(r => [r[0], { leaf: r[0], page: r[1], w: r[4], h: r[5] }]));
      cols = e.cols.map(c => ({
        leaf: c[0], col: c[1], x0: c[2], x1: c[3], y0: c[4], y1: c[5], cont: !!c[6], von: c[7], bis: c[8],
        entries: c[9].map(x => ({ n: x[0], label: x[1], y: x[2], conf: x[3], flags: x[4], raw: x[5] || '' }))
      }));
      // Sortierschlüssel je Spalte: Kopf „von“, sonst erster sicherer Eintrag
      for (const c of cols) {
        const firstKnown = c.entries.find(x => x.n && x.conf >= 90);
        c.key = c.von || (firstKnown ? firstKnown.n : '');
      }
      // Ausreißer entfernen: ein Schlüssel muss zwischen seinen Nachbarn liegen (sonst vom Vorgänger übernehmen),
      // damit ein einzelner OCR-Fehler die binäre Suche nicht aus der Bahn wirft
      const near = (i, d) => { for (let k = i + d; k >= 0 && k < cols.length; k += d) if (cols[k].key) return cols[k].key; return null; };
      const fix = cols.map((c, i) => {
        if (!c.key) return true;
        const p = near(i, -1), n = near(i, 1), p2 = p && near(cols.findIndex(x => x.key === p), -1);
        const badLow = p && c.key < p && (!p2 || c.key < p2);
        const badHigh = n && c.key > n && (!p || p <= n);
        return badLow || badHigh;
      });
      let prev = '';
      cols.forEach((c, i) => { if (fix[i]) c.key = prev; prev = c.key; });
    });
    return loading;
  }

  // Schreibvarianten angleichen (Gemoll vs. LSJ/Pape)
  function variants(n) {
    const v = new Set([n]);
    const add = s => { if (s && s.length > 1) v.add(s); };
    add(n.replace(/ττ/g, 'σσ')); add(n.replace(/σσ/g, 'ττ'));
    add(n.replace(/ρρ/g, 'ρσ')); add(n.replace(/ρσ/g, 'ρρ'));
    add(n.replace(/^ξυν/, 'συν')); add(n.replace(/^συν/, 'ξυν'));
    add(n.replace(/^ξυμ/, 'συμ')); add(n.replace(/^συμ/, 'ξυμ'));
    add(n.replace(/γιγν/g, 'γιν')); add(n.replace(/γιν(?=[ωοε])/g, 'γιγν'));
    add(n.replace(/[1-9]$/, ''));
    return [...v];
  }

  // typische OCR-Verwechslungen (bewusst eng, damit echte Nachbarwörter nicht verwechselt werden)
  const CONF = ['κχ', 'οω', 'ηι', 'πτ', 'ζξ'];
  const confusable = (a, b) => CONF.some(p => (p[0] === a && p[1] === b) || (p[0] === b && p[1] === a));
  function wlev(a, b) {
    const d = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) {
        const t = d[j];
        const sub = a[i - 1] === b[j - 1] ? 0 : (confusable(a[i - 1], b[j - 1]) ? 0.35 : 1);
        d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + sub);
        prev = t;
      }
    }
    return d[b.length];
  }
  function similarity(q, n) {
    if (!n) return 0;
    let best = 0;
    for (const v of variants(q)) {
      if (v === n) return 1;
      let s = 1 - wlev(v, n) / Math.max(v.length, n.length);
      // gleicher Wortanfang, nur Endung verschieden (z. B. Nebenform): leicht aufwerten
      if (v.length >= 5 && n.length >= 5 && v.slice(0, 5) === n.slice(0, 5)) s = Math.max(s, 0.8 - Math.abs(v.length - n.length) * 0.03);
      best = Math.max(best, s);
    }
    return best;
  }

  // Ausschnitt eines Eintrags: vom Eintragsbeginn bis zum nächsten Eintrag, ggf. über Spalten-/Seitenende hinaus
  // Ist ein nicht zugeordneter Eintrag vermutlich gar kein Eintragsbeginn (z. B. nicht eingerückter Unterabschnitt
  // in einem langen Artikel)? Dann passt sein OCR-Text alphabetisch nicht zwischen die Nachbarn.
  function isJunk(c, j, curN) {
    const e = c.entries[j];
    if (!(e.flags & 2)) return false;
    const raw = e.raw || Greek.norm(e.label || '').replace(/[^α-ω]/g, '');
    if (raw.length < 3) return true;
    const nextSure = c.entries.slice(j + 1).find(x => x.n && !(x.flags & 2));
    const lo = (curN || '').slice(0, 2), hi = nextSure ? nextSure.n.slice(0, 2) : (c.bis || '').slice(0, 2);
    return (lo && raw.slice(0, 2) < lo) || (hi && raw.slice(0, 2) > hi);
  }

  function extent(ci, ei) {
    const c = cols[ci], parts = [];
    const e = c.entries[ei];
    let nj = ei + 1;
    while (nj < c.entries.length && isJunk(c, nj, e.n)) nj++;
    const next = c.entries[nj];
    parts.push({ leaf: c.leaf, col: c.col, x0: c.x0, x1: c.x1, y0: e.y - 6, y1: next ? next.y - 2 : c.y1 });
    if (!next) {
      // läuft der Eintrag in die nächste Spalte/Seite weiter?
      const nc = cols[ci + 1];
      if (nc && nc.cont) {
        const first = nc.entries[0];
        parts.push({ leaf: nc.leaf, col: nc.col, x0: nc.x0, x1: nc.x1, y0: nc.y0, y1: first ? first.y - 2 : nc.y1, continued: true });
      }
    }
    return parts;
  }

  // Suche: liefert { leaf, page, parts:[…], entry, sure, score, candidates }
  async function search(query) {
    await load();
    const q = Greek.norm(query).replace(/[^α-ω]/g, '');
    if (!q) return null;
    // 1. Spalte per binärer Suche über die Sortierschlüssel
    let lo = 0, hi = cols.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cols[mid].key <= q) lo = mid; else hi = mid - 1;
    }
    const around = [];
    for (let k = Math.max(0, lo - 2); k <= Math.min(cols.length - 1, lo + 2); k++) around.push(k);
    // 2. bester Eintrag in den umliegenden Spalten
    let best = null;
    const cands = [];
    for (const ci of around) {
      const c = cols[ci];
      c.entries.forEach((e, ei) => {
        if (!e.n && !e.raw) return;
        let s = Math.max(similarity(q, e.n), e.raw ? similarity(q, e.raw) - 0.02 : 0);
        s -= Math.abs(ci - lo) * 0.02;             // Spalten nahe der Suchposition bevorzugen
        if ((e.flags & 1) && s > 0.9) s += 0.05;    // von Hand bestätigte Einträge
        cands.push({ ci, ei, s });
        if (!best || s > best.s) best = { ci, ei, s };
      });
    }
    cands.sort((a, b) => b.s - a.s);
    const sure = best && best.s >= 0.86;
    let ci, ei, span = 1;
    if (sure) { ci = best.ci; ei = best.ei; }
    else {
      // 3. kein guter Treffer: alphabetisch passende Stelle. Das gesuchte Wort steht dann meist im Eintrag
      //    NACH dem letzten Eintrag <= Suchwort (dessen Lemma die OCR nicht lesen konnte) – beide zeigen.
      ci = lo; const c = cols[ci];
      ei = -1;
      c.entries.forEach((e, i) => { if (e.n && e.conf >= 70 && e.n <= q) ei = i; });
      if (ei < 0) ei = c.entries.length ? 0 : -1;
      else if (ei + 1 < c.entries.length) span = 2;
    }
    const c = cols[ci];
    let parts;
    if (ei < 0) parts = [{ leaf: c.leaf, col: c.col, x0: c.x0, x1: c.x1, y0: c.y0, y1: c.y1 }];
    else {
      parts = extent(ci, ei + span - 1);
      parts[0].y0 = c.entries[ei].y - 6;          // Bereich ab dem Vorgänger-Eintrag
      if (span === 2) ei = ei + 1;                 // vermuteter Eintrag = der folgende
    }
    const seen = new Set();
    return {
      query: q, sure, score: best ? best.s : 0, leaf: c.leaf, page: pages.get(c.leaf).page, col: c.col,
      entry: ei >= 0 ? c.entries[ei] : null, parts, ci, ei,
      candidates: cands.filter(x => {
        const k = x.ci + '|' + x.ei;
        if (seen.has(k) || (x.ci === ci && x.ei === ei) || !cols[x.ci].entries[x.ei].n) return false;
        seen.add(k); return true;
      }).slice(0, 4).map(x => ({ label: cols[x.ci].entries[x.ei].label, leaf: cols[x.ci].leaf, page: pages.get(cols[x.ci].leaf).page, ci: x.ci, ei: x.ei, s: +x.s.toFixed(2) }))
    };
  }

  // bestimmten Eintrag öffnen (z. B. einen Alternativ-Kandidaten)
  function at(ci, ei) {
    const c = cols[ci];
    return { query: '', sure: true, score: 1, leaf: c.leaf, page: pages.get(c.leaf).page, col: c.col, entry: c.entries[ei], parts: extent(ci, ei), ci, ei, candidates: [] };
  }

  global.Gemoll = { load, search, at, pageInfo: leaf => pages && pages.get(leaf), columns: () => cols, extent, similarity, firstLeaf: () => cols && cols[0].leaf, lastLeaf: () => cols && cols[cols.length - 1].leaf };
})(window);
