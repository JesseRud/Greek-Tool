// Griechisch-Hilfsfunktionen: Normalisierung (identisch zu build/Builder.cs), Beta-Code, Umschrift, Bestimmung
(function (global) {
  'use strict';

  const SPACING = /['’ʼ΄΅᾽᾿῀῁῍-῏῝-῟῭-`´῾´`]/g;

  // Suchschlüssel: ohne Akzente, Hauchzeichen, Iota subscriptum; klein; σ statt ς
  function norm(s) {
    return s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(SPACING, '')
      .toLowerCase().replace(/[ςϲ]/g, 'σ').replace(/ϐ/g, 'β').replace(/ϑ/g, 'θ').replace(/ϕ/g, 'φ');
  }

  // Vergleichsschlüssel mit Akzenten (Gravis = Akut, ohne Längenzeichen)
  function accKey(s) {
    return s.normalize('NFD').replace(/[̄̆]/g, '').replace(/̀/g, '́').replace(SPACING, '')
      .toLowerCase().replace(/[ςϲ]/g, 'σ').normalize('NFC');
  }

  function hasAccents(s) {
    return /[̀-ͯ]/.test(s.normalize('NFD'));
  }

  const GREEK = 'αβγδεζηθικλμνξοπρστυφχψωϝ';
  const LATIN = 'abgdezhqiklmncoprstufxywv';

  function fileKey(n) {
    let k = '';
    for (let i = 0; i < Math.min(2, n.length); i++) {
      const j = GREEK.indexOf(n[i]);
      k += j >= 0 ? LATIN[j] : '_';
    }
    return k || '_';
  }

  function isGreek(s) { return /[Ͱ-Ͽἀ-῿]/.test(s); }
  function hasLatin(s) { return /[A-Za-z]/.test(s); }

  // ---------- Beta-Code -> Unicode ----------
  const BL = {}; for (let i = 0; i < LATIN.length; i++) BL[LATIN[i]] = GREEK[i];
  const COMB = { ')': '̓', '(': '̔', '/': '́', '\\': '̀', '=': '͂', '+': '̈', '|': 'ͅ' };
  const DIA = ')(/\\=+|';

  function beta(b) {
    let out = '', i = 0;
    while (i < b.length) {
      const c = b[i];
      if (c === '*') {
        i++; let dia = '';
        while (i < b.length && DIA.includes(b[i])) dia += b[i++];
        const l = (b[i] || '').toLowerCase();
        if (BL[l]) { out += BL[l].toUpperCase(); i++; for (const d of dia) out += COMB[d]; }
        continue;
      }
      const lc = c.toLowerCase();
      if (BL[lc]) {
        let g = BL[lc];
        if (lc === 's') {
          let j = i + 1;
          while (j < b.length && (DIA.includes(b[j]) || b[j] === '^' || b[j] === '_')) j++;
          if (j >= b.length || !/[A-Za-z]/.test(b[j])) g = 'ς';
        }
        // Großbuchstabe direkt eingegeben (z. B. "Lo/gos")
        out += (c !== lc) ? g.toUpperCase() : g;
        i++; continue;
      }
      if (COMB[c]) { out += COMB[c]; i++; continue; }
      if (c === '^' || c === '_') { i++; continue; }
      out += c; i++;
    }
    return out.normalize('NFC');
  }

  // ---------- Umschrift (logos, anthropos, psychē) -> Kandidaten ----------
  // e/o sind mehrdeutig (ε/η, ο/ω) – daher werden Varianten erzeugt.
  function translitCandidates(s) {
    s = s.toLowerCase().normalize('NFD').replace(/[́̀̂͂]/g, m => m === '̂' ? '̄' : '')
      .normalize('NFC');
    const rules = [
      ['rh', ['ρ']], ['th', ['θ']], ['ph', ['φ']], ['ch', ['χ']], ['kh', ['χ']], ['ps', ['ψ']], ['ks', ['ξ']],
      ['ou', ['ου']], ['ē', ['η']], ['ō', ['ω']], ['ā', ['α']], ['ī', ['ι']], ['ū', ['υ']], ['ȳ', ['υ']],
      ['e', ['ε', 'η']], ['o', ['ο', 'ω']], ['a', ['α']], ['b', ['β']], ['g', ['γ']], ['d', ['δ']],
      ['z', ['ζ']], ['i', ['ι']], ['k', ['κ']], ['c', ['κ']], ['l', ['λ']], ['m', ['μ']], ['n', ['ν']],
      ['x', ['ξ']], ['p', ['π']], ['r', ['ρ']], ['s', ['σ']], ['t', ['τ']], ['y', ['υ']], ['u', ['υ']],
      ['f', ['φ']], ['q', ['θ']], ['w', ['ω']], ['h', ['']], ['j', ['ι']], ['v', ['β']]
    ];
    let cands = [''];
    let i = 0;
    while (i < s.length) {
      let matched = false;
      for (const [lat, gr] of rules) {
        if (s.startsWith(lat, i)) {
          const next = [];
          for (const c of cands) for (const g of gr) next.push(c + g);
          cands = next.slice(0, 64);
          i += lat.length; matched = true; break;
        }
      }
      if (!matched) { cands = cands.map(c => c + s[i]); i++; }
    }
    // "gg", "gk", "gch" -> Nasal-γ bleibt γ; nichts weiter zu tun
    return [...new Set(cands.map(norm))];
  }

  // ---------- Bestimmung (AGDT-Postag, 9 Stellen) auf Deutsch ----------
  const POS = { n: 'Substantiv', v: 'Verb', a: 'Adjektiv', d: 'Adverb', l: 'Artikel', g: 'Partikel', c: 'Konjunktion',
    r: 'Präposition', p: 'Pronomen', m: 'Numerale', i: 'Interjektion', e: 'Interjektion', u: 'Satzzeichen', x: 'unbestimmt' };
  const PERSON = { 1: '1. Person', 2: '2. Person', 3: '3. Person' };
  const NUMBER = { s: 'Singular', p: 'Plural', d: 'Dual' };
  const TENSE = { p: 'Präsens', i: 'Imperfekt', r: 'Perfekt', l: 'Plusquamperfekt', t: 'Futur II', f: 'Futur', a: 'Aorist' };
  const MOOD = { i: 'Indikativ', s: 'Konjunktiv', o: 'Optativ', n: 'Infinitiv', m: 'Imperativ', p: 'Partizip' };
  const VOICE = { a: 'Aktiv', m: 'Medium', p: 'Passiv', e: 'Medium/Passiv' };
  const GENDER = { m: 'maskulin', f: 'feminin', n: 'neutrum' };
  const CASE = { n: 'Nominativ', g: 'Genitiv', d: 'Dativ', a: 'Akkusativ', v: 'Vokativ', l: 'Lokativ' };
  const DEGREE = { c: 'Komparativ', s: 'Superlativ' };

  const ABBR = {
    '1. Person': '1.', '2. Person': '2.', '3. Person': '3.', Singular: 'Sg.', Plural: 'Pl.', Dual: 'Du.',
    Präsens: 'Präs.', Imperfekt: 'Impf.', Perfekt: 'Perf.', Plusquamperfekt: 'Plqpf.', 'Futur II': 'Fut. II', Futur: 'Fut.',
    Aorist: 'Aor.', Indikativ: 'Ind.', Konjunktiv: 'Konj.', Optativ: 'Opt.', Infinitiv: 'Inf.', Imperativ: 'Imp.',
    Partizip: 'Part.', Aktiv: 'Akt.', Medium: 'Med.', Passiv: 'Pass.', 'Medium/Passiv': 'M./P.', maskulin: 'm.',
    feminin: 'f.', neutrum: 'n.', Nominativ: 'Nom.', Genitiv: 'Gen.', Dativ: 'Dat.', Akkusativ: 'Akk.', Vokativ: 'Vok.',
    Lokativ: 'Lok.', Komparativ: 'Komp.', Superlativ: 'Superl.'
  };

  function describe(tag) {
    tag = (tag || '').padEnd(9, '-');
    const [pos, per, num, ten, moo, voi, gen, cas, deg] = tag;
    const parts = [];
    const add = (map, k) => { if (map[k]) parts.push(map[k]); };
    let posName = POS[pos] || '';
    if (pos === 'v' && moo === 'p') posName = 'Partizip';
    else if (pos === 'v' && moo === 'n') posName = 'Infinitiv';
    if (pos === 'v') {
      if (moo === 'p') {
        add(TENSE, ten); add(VOICE, voi);
        const nominal = []; if (CASE[cas]) nominal.push(CASE[cas]); if (NUMBER[num]) nominal.push(NUMBER[num]); if (GENDER[gen]) nominal.push(GENDER[gen]);
        return finish(posName, parts, nominal);
      }
      if (moo === 'n') { add(TENSE, ten); add(VOICE, voi); return finish(posName, parts, []); }
      add(PERSON, per); add(NUMBER, num); add(MOOD, moo); add(TENSE, ten); add(VOICE, voi);
      return finish(posName, parts, []);
    }
    add(CASE, cas); add(NUMBER, num); add(GENDER, gen); add(DEGREE, deg);
    if (pos === 'd' && DEGREE[deg]) { parts.length = 0; parts.push(DEGREE[deg]); }
    return finish(posName, parts, []);
  }

  function finish(posName, parts, nominal) {
    const long = parts.join(' ') + (nominal.length ? (parts.length ? ' · ' : '') + nominal.join(' ') : '');
    const short = parts.concat(nominal).map(p => ABBR[p] || p).join(' ');
    return { pos: posName, text: long, short };
  }

  const POS_WIKT = { noun: 'Substantiv', name: 'Eigenname', verb: 'Verb', adj: 'Adjektiv', adv: 'Adverb', pron: 'Pronomen',
    det: 'Artikel/Determinativ', article: 'Artikel', num: 'Numerale', prep: 'Präposition', postp: 'Postposition',
    conj: 'Konjunktion', particle: 'Partikel', intj: 'Interjektion', suffix: 'Suffix', prefix: 'Präfix', phrase: 'Wendung',
    proverb: 'Sprichwort', character: 'Buchstabe', contraction: 'Krasis/Kontraktion' };

  global.Greek = { norm, accKey, hasAccents, fileKey, isGreek, hasLatin, beta, translitCandidates, describe, POS_WIKT };
})(window);
