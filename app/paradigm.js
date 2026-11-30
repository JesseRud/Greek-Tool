// Konjugations- und Deklinationstabellen aus allen Formen eines Lemmas
// Zeile: [form, tag(9 Stellen AGDT), belegt(Anzahl), dialekt?]
(function (global) {
  'use strict';
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const CASES = [['n', 'Nominativ'], ['g', 'Genitiv'], ['d', 'Dativ'], ['a', 'Akkusativ'], ['v', 'Vokativ']];
  const NUMBERS = [['s', 'Singular'], ['d', 'Dual'], ['p', 'Plural']];
  const GENDERS = [['m', 'maskulin'], ['f', 'feminin'], ['n', 'neutrum']];
  const DEGREES = [['-', ''], ['c', 'Komparativ'], ['s', 'Superlativ']];
  const TENSES = [['p', 'Präsens'], ['i', 'Imperfekt'], ['f', 'Futur'], ['a', 'Aorist'], ['r', 'Perfekt'], ['l', 'Plusquamperfekt'], ['t', 'Futur II']];
  const VOICES = [['a', 'Aktiv'], ['e', 'Medium/Passiv'], ['m', 'Medium'], ['p', 'Passiv']];
  const MOODS = [['i', 'Indikativ'], ['s', 'Konjunktiv'], ['o', 'Optativ'], ['m', 'Imperativ']];
  const PERSONS = [['1s', '1. Sg.'], ['2s', '2. Sg.'], ['3s', '3. Sg.'], ['1d', '1. Du.'], ['2d', '2. Du.'], ['3d', '3. Du.'], ['1p', '1. Pl.'], ['2p', '2. Pl.'], ['3p', '3. Pl.']];

  // Formen einer Zelle: Hauptformen zuerst, Dialekt-/Nebenformen gekennzeichnet (per Schalter einblendbar)
  function cell(list) {
    if (!list || !list.length) return '<td class="nf">—</td>';
    const seen = new Map();
    for (const r of list) {
      const k = Greek.accKey(r.form);
      const prev = seen.get(k);
      if (!prev) seen.set(k, { form: r.form, count: r.count, dial: r.dial });
      else { prev.count += r.count; if (!r.dial) prev.dial = ''; }
    }
    const items = [...seen.values()].sort((a, b) => (!!a.dial - !!b.dial) || b.count - a.count);
    const main = items.filter(i => !i.dial), dial = items.filter(i => i.dial);
    const f = i => `<span class="pf${i.dial ? ' pd' : ''}" title="${esc(i.dial ? i.dial : (i.count ? i.count + '× im Korpus belegt' : ''))}">${esc(i.form)}${i.dial ? `<sup>${esc(abbrDial(i.dial))}</sup>` : ''}</span>`;
    return `<td class="${main.length ? '' : 'only-dial'}">${main.map(f).join('<br>')}${dial.length ? `<span class="pdw">${main.length ? '<br>' : ''}${dial.map(f).join('<br>')}</span>` : ''}</td>`;
  }
  function abbrDial(d) {
    return d.split(', ').map(x => ({ episch: 'ep.', homerisch: 'hom.', attisch: 'att.', dorisch: 'dor.', ionisch: 'ion.', äolisch: 'äol.',
      Koine: 'Koine', poetisch: 'poet.', kontrahiert: 'kontr.', 'ohne Augment': 'o. Aug.', apokopiert: 'apok.', Nebenform: 'Nf.',
      byzantinisch: 'byz.', lakonisch: 'lak.', böotisch: 'böot.', 'nur im Korpus belegt': 'bel.' }[x] || x)).join(' ');
  }
  function bucket(rows, keyFn) {
    const m = new Map();
    for (const r of rows) { const k = keyFn(r); if (k == null) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(r); }
    return m;
  }

  // ---------- Deklination ----------
  function declension(rows) {
    const pos = majority(rows.map(r => r.tag[0]));
    const withGender = pos !== 'n' && new Set(rows.map(r => r.tag[6]).filter(g => g !== '-')).size > 1;
    let h = '';
    for (const [deg, degName] of DEGREES) {
      const dr = rows.filter(r => (r.tag[8] === deg) || (deg === '-' && !'cs'.includes(r.tag[8])));
      if (!dr.length) continue;
      if (degName) h += `<h5>${degName}</h5>`;
      const nums = NUMBERS.filter(([n]) => dr.some(r => r.tag[2] === n));
      if (!withGender) {
        const b = bucket(dr, r => r.tag[7] + r.tag[2]);
        const cases = CASES.filter(([c]) => nums.some(([n]) => b.has(c + n)));
        h += `<table class="para"><thead><tr><th></th>${nums.map(([, n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>` +
          cases.map(([c, cn]) => `<tr><th>${cn}</th>${nums.map(([n]) => cell(b.get(c + n))).join('')}</tr>`).join('') + '</tbody></table>';
      } else {
        const gens = GENDERS.filter(([g]) => dr.some(r => r.tag[6] === g));
        for (const [n, nn] of nums) {
          const b = bucket(dr.filter(r => r.tag[2] === n), r => r.tag[7] + r.tag[6]);
          const cases = CASES.filter(([c]) => gens.some(([g]) => b.has(c + g)));
          if (!cases.length) continue;
          h += `<table class="para"><thead><tr><th>${nn}</th>${gens.map(([, g]) => `<th>${g}</th>`).join('')}</tr></thead><tbody>` +
            cases.map(([c, cn]) => `<tr><th>${cn}</th>${gens.map(([g]) => cell(b.get(c + g))).join('')}</tr>`).join('') + '</tbody></table>';
        }
      }
    }
    return h;
  }

  // ---------- Konjugation ----------
  function voiceKey(r) {
    const t = r.tag[3], v = r.tag[5];
    // im Präsens-/Perfektstamm sind Medium und Passiv formgleich
    if ('pirlt'.includes(t) && 'mpe'.includes(v)) return 'e';
    return v;
  }
  function conjugation(rows) {
    let h = '';
    const groups = bucket(rows, r => (r.tag[3] === '-' || r.tag[5] === '-') ? null : r.tag[3] + voiceKey(r));
    for (const [t, tn] of TENSES) for (const [v, vn] of VOICES) {
      const g = groups.get(t + v);
      if (!g) continue;
      const finite = g.filter(r => 'isom'.includes(r.tag[4]));
      const moods = MOODS.filter(([m]) => finite.some(r => r.tag[4] === m));
      const b = bucket(finite, r => r.tag[1] + r.tag[2] + '|' + r.tag[4]);
      const persons = PERSONS.filter(([p]) => moods.some(([m]) => b.has(p + '|' + m)));
      const inf = g.filter(r => r.tag[4] === 'n');
      const part = g.filter(r => r.tag[4] === 'p' && (r.tag[7] === 'n' || r.tag[7] === '-') && (r.tag[2] === 's' || r.tag[2] === '-'));
      if (!persons.length && !inf.length && !part.length) continue;
      h += `<details class="tgroup" ${t === 'p' || t === 'a' ? 'open' : ''}><summary>${tn} ${vn}</summary>`;
      if (persons.length) {
        h += `<table class="para"><thead><tr><th></th>${moods.map(([, m]) => `<th>${m}</th>`).join('')}</tr></thead><tbody>` +
          persons.map(([p, pn]) => `<tr><th>${pn}</th>${moods.map(([m]) => cell(b.get(p + '|' + m))).join('')}</tr>`).join('') + '</tbody></table>';
      }
      const extra = [];
      if (inf.length) extra.push(`<tr><th>Infinitiv</th>${cell(inf).replace('<td', '<td colspan="3"')}</tr>`);
      if (part.length) {
        const pb = bucket(part, r => r.tag[6] === '-' ? 'm' : r.tag[6]);
        extra.push(`<tr><th>Partizip<br><small>Nom. Sg.</small></th>${['m', 'f', 'n'].map(gg => cell(pb.get(gg))).join('')}</tr>`);
      }
      if (extra.length) h += `<table class="para nominal"><tbody>${extra.join('')}</tbody></table>`;
      h += '</details>';
    }
    return h;
  }

  // Zelle, in der eine Form in der Tabelle landet (für den Abgleich Treebank ↔ Wiktionary)
  function cellKey(r) {
    const t = r.tag;
    if (t[0] === 'v' && t[4] !== '-') return 'v' + t[3] + voiceKey(r) + t[4] + (t[4] === 'p' ? t[6] : t[1] + t[2]);
    return 'n' + t[7] + t[2] + (t[0] === 'n' ? '' : t[6]) + (t[8] === '-' ? '' : t[8]);
  }

  function majority(list) {
    const c = {}; let best = null;
    for (const x of list) { c[x] = (c[x] || 0) + 1; if (!best || c[x] > c[best]) best = x; }
    return best;
  }

  // Öffentlich: HTML für ein Lemma
  function html(rowsRaw) {
    if (!rowsRaw || !rowsRaw.length) return '';
    let rows = rowsRaw.map(r => ({ form: r[0], tag: (r[1] || '').padEnd(9, '-'), count: r[2] || 0, dial: r[3] || '', src: r[4] == null ? 2 : r[4] }))
      .filter(r => !/[̓’'ʼ᾽]$/.test(r.form.normalize('NFD')) && !/[()]/.test(r.form)); // elidierte Formen / „ἐστί(ν)“ weglassen
    // Formen, die nur in der Treebank stehen, obwohl Wiktionary für dieselbe Zelle Formen liefert,
    // sind oft Annotationsfehler oder Sonderformen -> als Nebenform („nur belegt“) führen
    const wiktCells = new Set(rows.filter(r => r.src & 2).map(r => cellKey(r)));
    const hasWikt = wiktCells.size > 0;
    rows.forEach(r => { if (!(r.src & 2) && !r.dial && wiktCells.has(cellKey(r))) r.dial = 'nur im Korpus belegt'; });
    const verbRows = rows.filter(r => r.tag[0] === 'v' && r.tag[4] !== '-');
    const nomRows = rows.filter(r => r.tag[0] !== 'v' && r.tag[7] !== '-');
    const isVerb = verbRows.length >= nomRows.length && verbRows.length > 0;
    const body = isVerb ? conjugation(verbRows) : declension(nomRows);
    if (!body) return '';
    const onlyAttested = !hasWikt;
    const hasDial = rows.some(r => r.dial);
    // gibt es gar keine Standardformen (z. B. rein homerische Verben), Nebenformen gleich zeigen
    const showDial = hasDial && !rows.some(r => !r.dial);
    return `<div class="paradigm${showDial ? ' show-dial' : ''}">
      <div class="para-head"><h4>${isVerb ? 'Konjugation' : 'Deklination'}</h4>
        ${hasDial ? `<label><input type="checkbox" data-dialtoggle ${showDial ? 'checked' : ''}> Dialekt- und Nebenformen</label>` : ''}
        <button class="linkbtn" data-widen title="Seitenfenster verbreitern">⤢ breiter</button></div>
      ${onlyAttested ? '<div class="sub">Keine vollständige Flexionstabelle verfügbar – gezeigt werden nur die im Perseus-Korpus belegten Formen.</div>' : ''}
      ${body}
      <div class="sub">Quelle: Wiktionary-Flexionstabellen und Perseus-Treebank. „—“ = keine Form verzeichnet.</div>
    </div>`;
  }

  global.Paradigm = { html };
})(window);
