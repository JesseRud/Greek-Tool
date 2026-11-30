// Regelbasierte Formbestimmung als Rückfall, wenn eine Form nicht in den Formenlisten steht.
// Arbeitet auf normalisierten Formen (ohne Akzente, σ statt ς). Jeder Vorschlag wird gegen das
// Wörterbuch geprüft (Lemma muss existieren) und als „erschlossen“ gekennzeichnet.
(function (global) {
  'use strict';
  const isV = c => 'αεηιουω'.includes(c);
  const uniq = a => [...new Set(a)];

  // Bestimmung (AGDT, 9 Stellen): Wortart, Person, Numerus, Tempus, Modus, Diathese, Genus, Kasus, Steigerung
  const nomTag = (pos, f, deg) => (pos || '-') + '-' + f[0] + '---' + f[1] + f[2] + (deg || '-');   // f = Numerus, Genus, Kasus
  const finTag = (pn, tense, mood, voice) => 'v' + pn[0] + pn[1] + tense + mood + voice + '---';
  const partTag = (tense, voice, f) => 'v-' + f[0] + tense + 'p' + voice + f[1] + f[2] + '-';
  const infTag = (tense, voice) => 'v--' + tense + 'n' + voice + '---';

  // ---------- Nominalflexion ----------
  const OS_M = { οσ: ['smn'], ου: ['smg'], ω: ['smd'], ον: ['sma'], ε: ['smv'], οι: ['pmn'], ων: ['pmg'], οισ: ['pmd'], οισι: ['pmd'], οισιν: ['pmd'], ουσ: ['pma'], οιν: ['dmg', 'dmd'], οιο: ['smg'] };
  const ON_N = { ον: ['snn', 'sna'], ου: ['sng'], ω: ['snd'], α: ['pnn', 'pna'], ων: ['png'], οισ: ['pnd'], οισι: ['pnd'], οισιν: ['pnd'] };
  const E_F = { η: ['sfn', 'sfd'], ησ: ['sfg'], ην: ['sfa'], αι: ['pfn'], ων: ['pfg'], αισ: ['pfd'], αισι: ['pfd'], αισιν: ['pfd'], ασ: ['pfa'], ησι: ['pfd'], ησιν: ['pfd'] };
  const A_F = { α: ['sfn', 'sfd'], ασ: ['sfg', 'pfa'], ησ: ['sfg'], η: ['sfd'], αν: ['sfa'], αι: ['pfn'], ων: ['pfg'], αισ: ['pfd'], αισι: ['pfd'], αισιν: ['pfd'] };
  const DECL = [
    { lem: 'οσ', kind: 'any', forms: OS_M },
    { lem: 'ον', kind: 'n', forms: ON_N },
    { lem: 'η', kind: 'n', forms: E_F },
    { lem: 'α', kind: 'n', forms: A_F },
    { lem: 'ησ', kind: 'n', forms: { ησ: ['smn'], ου: ['smg'], η: ['smd'], ην: ['sma'], α: ['smv'], αι: ['pmn'], ων: ['pmg'], αισ: ['pmd'], ασ: ['pma'] } },
    { lem: 'ασ', kind: 'n', forms: { ασ: ['smn'], ου: ['smg'], α: ['smd', 'smv'], αν: ['sma'], αι: ['pmn'], ων: ['pmg'], αισ: ['pmd'] } },
    // Adjektive auf -ος: Femininum (-η/-α) und Neutrum
    { lem: 'οσ', kind: 'a', forms: Object.assign({}, E_F, { α: ['sfn', 'pnn', 'pna'], ασ: ['sfg', 'pfa'], αν: ['sfa'], ον: ['snn', 'sna'] }) },
    { lem: 'ισ', kind: 'n', forms: { ισ: ['sfn'], εωσ: ['sfg'], ει: ['sfd'], ιν: ['sfa'], ι: ['sfv'], εισ: ['pfn', 'pfa'], εων: ['pfg'], εσι: ['pfd'], εσιν: ['pfd'], ιοσ: ['sfg'], ιεσ: ['pfn'] } },
    { lem: 'ευσ', kind: 'n', forms: { ευσ: ['smn'], εωσ: ['smg'], ει: ['smd'], εα: ['sma'], ευ: ['smv'], εισ: ['pmn'], ησ: ['pmn'], εων: ['pmg'], ευσι: ['pmd'], ευσιν: ['pmd'], εασ: ['pma'], ηοσ: ['smg'], ηι: ['smd'], ηα: ['sma'], ηεσ: ['pmn'], ηων: ['pmg'], ηασ: ['pma'] } },
    { lem: 'μα', kind: 'n', forms: { ματοσ: ['sng'], ματι: ['snd'], ματα: ['pnn', 'pna'], ματων: ['png'], μασι: ['pnd'], μασιν: ['pnd'] } },
    { lem: 'οσ', kind: 'n', w: -2, forms: { ουσ: ['sng'], εοσ: ['sng'], ει: ['snd'], η: ['pnn', 'pna'], εα: ['pnn', 'pna'], ων: ['png'], εων: ['png'], εσι: ['pnd'], εσιν: ['pnd'], εσσι: ['pnd'] } },
    { lem: 'ησ', kind: 'a', forms: { εσ: ['snn', 'sna'], ουσ: ['smg', 'sfg', 'sng'], ει: ['smd', 'sfd', 'snd'], η: ['sma', 'sfa', 'pnn', 'pna'], εισ: ['pmn', 'pfn', 'pma', 'pfa'], ων: ['pmg', 'pfg', 'png'], εσι: ['pmd', 'pfd', 'pnd'], εσιν: ['pmd', 'pfd', 'pnd'], εοσ: ['smg'], εα: ['sma', 'pnn'], εεσ: ['pmn'], εων: ['pmg'] } },
    { lem: 'υσ', kind: 'a', forms: { εοσ: ['smg', 'sng'], ει: ['smd', 'snd'], υν: ['sma'], υ: ['snn', 'sna'], εισ: ['pmn', 'pma'], εων: ['pmg'], εσι: ['pmd'], εσιν: ['pmd'], εια: ['sfn'], ειασ: ['sfg'], ειαν: ['sfa'], εα: ['pnn', 'pna'] } },
    // kontrahierte Nomina/Adjektive (νοῦς, δύσνους, ἁπλοῦς; im Wörterbuch oft unkontrahiert -οος)
    { lem: 'ουσ', kind: 'any', forms: { ου: ['smg'], ω: ['smd'], ουν: ['sma', 'snn'], οι: ['pmn'], ων: ['pmg'], οισ: ['pmd'], ουσ: ['pma'], α: ['pnn', 'pna'], η: ['sfn'], ησ: ['sfg'], ην: ['sfa'], αι: ['pfn'] } },
    { lem: 'οοσ', kind: 'any', forms: { ουσ: ['smn', 'pma'], ου: ['smg'], ω: ['smd'], ουν: ['sma', 'snn'], οι: ['pmn'], ων: ['pmg'], οισ: ['pmd'], α: ['pnn', 'pna'] } },
    { lem: 'ων', kind: 'a', forms: { ονοσ: ['smg', 'sng'], ονι: ['smd'], ονα: ['sma', 'pnn', 'pna'], ον: ['snn', 'sna'], ονεσ: ['pmn', 'pfn'], ονων: ['pmg'], οσι: ['pmd'], οσιν: ['pmd'], ονασ: ['pma', 'pfa'] } }
  ];

  // 3. Deklination, Konsonantenstämme: Nominativ aus dem Stamm erschließen
  function nominatives(stem) {
    const r = [], end = k => stem.endsWith(k), cut = k => stem.slice(0, -k);
    if (end('κτ')) r.push(cut(2) + 'ξ');
    if (/[κγχ]$/.test(stem)) r.push(cut(1) + 'ξ');
    if (/[πβφ]$/.test(stem)) r.push(cut(1) + 'ψ');
    if (end('ματ')) r.push(cut(1));
    if (end('οντ')) r.push(cut(3) + 'ων', cut(3) + 'ουσ');
    if (end('αντ')) r.push(cut(3) + 'ασ');
    if (end('εντ')) r.push(cut(3) + 'εισ');
    if (/[τδθ]$/.test(stem)) r.push(cut(1) + 'σ', cut(1));
    if (end('ον')) r.push(cut(2) + 'ων');
    if (end('εν')) r.push(cut(2) + 'ην');
    if (end('ορ')) r.push(cut(2) + 'ωρ');
    if (end('ερ')) r.push(cut(2) + 'ηρ');
    if (end('ιν')) r.push(cut(2) + 'ισ');
    if (/[νρ]$/.test(stem)) r.push(stem);
    if (end('τρ')) r.push(cut(1) + 'ηρ');
    return r;
  }
  const CONS = { οσ: ['s-g'], ι: ['s-d'], α: ['s-a'], εσ: ['p-n'], ων: ['p-g'], ασ: ['p-a'], ε: ['d-n', 'd-a'], οιν: ['d-g', 'd-d'] };

  // Steigerung
  const COMP = { τεροσ: ['smn'], τερου: ['smg', 'sng'], τερω: ['smd', 'snd'], τερον: ['sma', 'snn', 'sna'], τερε: ['smv'], τεροι: ['pmn'], τερων: ['pmg', 'pfg', 'png'], τεροισ: ['pmd', 'pnd'], τερουσ: ['pma'], τερα: ['sfn', 'sfd', 'pnn', 'pna'], τερασ: ['sfg', 'pfa'], τεραν: ['sfa'], τεραι: ['pfn'], τεραισ: ['pfd'] };
  const SUPL = { τατοσ: ['smn'], τατου: ['smg', 'sng'], τατω: ['smd', 'snd'], τατον: ['sma', 'snn', 'sna'], τατε: ['smv'], τατοι: ['pmn'], τατων: ['pmg', 'pfg', 'png'], τατοισ: ['pmd', 'pnd'], τατουσ: ['pma'], τατη: ['sfn', 'sfd'], τατησ: ['sfg'], τατην: ['sfa'], ταται: ['pfn'], ταταισ: ['pfd'], τατασ: ['pfa'], τατα: ['pnn', 'pna'] };
  function positives(stem) {   // Stamm vor -τερος/-τατος -> mögliche Grundformen
    const r = [];
    if (stem.endsWith('ονεσ')) r.push(stem.slice(0, -4) + 'ων');
    if (stem.endsWith('εσ')) r.push(stem.slice(0, -2) + 'ησ');
    if (/[οω]$/.test(stem)) r.push(stem.slice(0, -1) + 'οσ');
    if (stem.endsWith('υ')) r.push(stem + 'σ');
    if (stem.endsWith('αι')) r.push(stem + 'οσ');
    r.push(stem + 'οσ');
    return uniq(r);
  }

  function nominalCandidates(n) {
    const out = [];
    const add = (lemma, tags, kind, elen, note) => { if (lemma.length > 1) out.push({ lemma, tags, kind, elen, note }); };
    for (const [table, deg, name] of [[COMP, 'c', 'Komparativ'], [SUPL, 's', 'Superlativ']])
      for (const e in table) if (n.endsWith(e) && n.length > e.length + 1)
        for (const p of positives(n.slice(0, -e.length))) add(p, table[e].map(f => nomTag('a', f, deg)), 'cmp', e.length + 3, name);
    if (n.endsWith('τερον')) for (const p of positives(n.slice(0, -5))) add(p, ['d-------c'], 'a', 7, 'Adverb');
    if (n.endsWith('τατα')) for (const p of positives(n.slice(0, -4))) add(p, ['d-------s'], 'a', 7, 'Adverb');
    if (n.endsWith('τερωσ')) for (const p of positives(n.slice(0, -5))) add(p, ['d-------c'], 'a', 8, 'Adverb');
    if (n.endsWith('τατωσ')) for (const p of positives(n.slice(0, -5))) add(p, ['d-------s'], 'a', 8, 'Adverb');
    if (n.endsWith('ωσ') && n.length > 4) {
      const s = n.slice(0, -2);
      [s + 'οσ', s + 'ησ', s.endsWith('ε') ? s.slice(0, -1) + 'υσ' : null, s.endsWith('ον') ? s.slice(0, -2) + 'ων' : null]
        .filter(Boolean).forEach(l => add(l, ['d--------'], 'a', 2, 'Adverb'));
    }
    for (const d of DECL)
      for (const e in d.forms) if (n.endsWith(e) && n.length > e.length)
        add(n.slice(0, -e.length) + d.lem, d.forms[e].map(f => [f, d.kind]), d.kind, e.length + (d.w || 0));
    for (const e in CONS) if (n.endsWith(e) && n.length > e.length + 1)
      for (const nom of nominatives(n.slice(0, -e.length))) add(nom, CONS[e].map(f => [f, 'any']), 'any', e.length);
    if (/(σι|σιν|ξι|ξιν|ψι|ψιν)$/.test(n)) {   // Dativ Plural der 3. Deklination
      const b = n.replace(/ν$/, ''), s = b.slice(0, -2);
      [b.slice(0, -1), s + 'ων', s + 'ην', s + 'ωρ', s + 'ηρ', s + 'σ', s + 'ασ']
        .forEach(l => add(l, [['p-d', 'any']], 'any', 2));
    }
    return out;
  }

  // ---------- Verbalflexion ----------
  const PN = { '1s': '1s', '2s': '2s', '3s': '3s', '1p': '1p', '2p': '2p', '3p': '3p', '2d': '2d', '3d': '3d' };
  const T = (str) => str.split(' ').map(x => x.split(':'));   // "ω:1s εισ:2s" -> [[ω,1s],…]
  // thematische Endungen (Präsens-/Futurstamm, Konj. aller Stämme)
  const IND_A = T('ω:1s εισ:2s ει:3s ομεν:1p ετε:2p ουσι:3p ουσιν:3p ετον:2d');
  const IND_M = T('ομαι:1s η:2s ει:2s εται:3s ομεθα:1p ομεσθα:1p εσθε:2p ονται:3p');
  const IPF_A = T('ον:1s ον:3p εσ:2s ε:3s εν:3s ομεν:1p ετε:2p');
  const IPF_M = T('ομην:1s ου:2s ετο:3s ομεθα:1p ομεσθα:1p εσθε:2p οντο:3p');
  const SBJ_A = T('ω:1s ησ:2s η:3s ωμεν:1p ητε:2p ωσι:3p ωσιν:3p');
  const SBJ_M = T('ωμαι:1s η:2s ηται:3s ωμεθα:1p ησθε:2p ωνται:3p');
  const OPT_A = T('οιμι:1s οισ:2s οι:3s οιμεν:1p οιτε:2p οιεν:3p');
  const OPT_M = T('οιμην:1s οιο:2s οιτο:3s οιμεθα:1p οισθε:2p οιντο:3p');
  const IMP_A = T('ε:2s ετω:3s ετε:2p οντων:3p');
  const IMP_M = T('ου:2s εσθω:3s εσθε:2p εσθων:3p');
  const decl3 = (m, f, nt) => [   // Partizip Aktiv: m = Stamm vor -ος (οντ), f = Femininstamm (ουσ), nt = Neutrum Nom.
    [m + 'οσ', 'smg sng'], [m + 'ι', 'smd snd'], [m + 'α', 'sma pnn pna'], [m + 'εσ', 'pmn'], [m + 'ων', 'pmg png'], [m + 'ασ', 'pma'],
    [m + 'ε', 'dmn dma'], [m + 'οιν', 'dmg dmd'],
    [f + 'α', 'sfn'], [f + 'ησ', 'sfg'], [f + 'η', 'sfd'], [f + 'αν', 'sfa'], [f + 'αι', 'pfn'], [f + 'ων', 'pfg'], [f + 'αισ', 'pfd'], [f + 'ασ', 'pfa'],
    [f + 'ι', 'pmd pnd'], [f + 'ιν', 'pmd pnd'], [nt, 'snn sna']
  ];
  const PART_ON = [['ων', 'smn']].concat(decl3('οντ', 'ουσ', 'ον'));
  const PART_AS = [['ασ', 'smn']].concat(decl3('αντ', 'ασ', 'αν'));
  const PART_EIS = [['εισ', 'smn']].concat(decl3('εντ', 'εισ', 'εν'));
  const PART_OS = [['ωσ', 'smn'], ['οτοσ', 'smg sng'], ['οτι', 'smd snd'], ['οτα', 'sma pnn pna'], ['οτεσ', 'pmn'], ['οτων', 'pmg png'], ['οσι', 'pmd'], ['οσιν', 'pmd'], ['οτασ', 'pma'],
    ['υια', 'sfn sfd'], ['υιασ', 'sfg pfa'], ['υιαν', 'sfa'], ['υιαι', 'pfn'], ['υιων', 'pfg'], ['υιαισ', 'pfd'], ['οσ', 'snn sna']];
  const MENOS = [['οσ', 'smn'], ['ου', 'smg sng'], ['ω', 'smd snd'], ['ον', 'sma snn sna'], ['ε', 'smv'], ['οι', 'pmn'], ['ων', 'pmg pfg png'], ['οισ', 'pmd pnd'], ['ουσ', 'pma'],
    ['η', 'sfn sfd'], ['ησ', 'sfg'], ['ην', 'sfa'], ['αι', 'pfn'], ['αισ', 'pfd'], ['αισι', 'pfd'], ['αισιν', 'pfd'], ['οισι', 'pmd pnd'], ['οισιν', 'pmd pnd'], ['ασ', 'pfa'], ['α', 'pnn pna']];
  const menos = pre => MENOS.map(([e, f]) => [pre + e, f]);

  const RULES = [];   // { end, tags[], cls, aug }
  const fin = (cls, table, tense, mood, voice, aug, pre) => table.forEach(([e, pn]) => RULES.push({ end: (pre || '') + e, tags: [finTag(pn, tense, mood, voice)], cls, aug: !!aug }));
  const part = (cls, table, tense, voice, pre) => table.forEach(([e, fs]) => RULES.push({ end: (pre || '') + e, tags: fs.split(' ').map(f => partTag(tense, voice, f)), cls, aug: false }));
  const inf = (cls, end, tense, voice) => RULES.push({ end, tags: [infTag(tense, voice)], cls, aug: false });

  // Präsensstamm
  fin('PRES', IND_A, 'p', 'i', 'a'); fin('PRES', IND_M, 'p', 'i', 'e');
  fin('PRES', IPF_A, 'i', 'i', 'a', true); fin('PRES', IPF_M, 'i', 'i', 'e', true);
  fin('PRES', SBJ_A, 'p', 's', 'a'); fin('PRES', SBJ_M, 'p', 's', 'e');
  fin('PRES', OPT_A, 'p', 'o', 'a'); fin('PRES', OPT_M, 'p', 'o', 'e');
  fin('PRES', IMP_A, 'p', 'm', 'a'); fin('PRES', IMP_M, 'p', 'm', 'e');
  inf('PRES', 'ειν', 'p', 'a'); inf('PRES', 'εσθαι', 'p', 'e');
  part('PRES', PART_ON, 'p', 'a'); part('PRES', menos('ομεν'), 'p', 'e');
  // Futur (sigmatischer Stamm + thematische Endungen)
  fin('SIG', IND_A, 'f', 'i', 'a'); fin('SIG', IND_M, 'f', 'i', 'm');
  fin('SIG', OPT_A, 'f', 'o', 'a'); fin('SIG', OPT_M, 'f', 'o', 'm');
  inf('SIG', 'ειν', 'f', 'a'); inf('SIG', 'εσθαι', 'f', 'm');
  part('SIG', PART_ON, 'f', 'a'); part('SIG', menos('ομεν'), 'f', 'm');
  // Aorist I
  fin('SIG', T('α:1s ασ:2s ε:3s εν:3s αμεν:1p ατε:2p αν:3p'), 'a', 'i', 'a', true);
  fin('SIG', T('αμην:1s ω:2s ατο:3s αμεθα:1p αμεσθα:1p ασθε:2p αντο:3p'), 'a', 'i', 'm', true);
  fin('SIG', SBJ_A, 'a', 's', 'a'); fin('SIG', SBJ_M, 'a', 's', 'm');
  fin('SIG', T('αιμι:1s αισ:2s ειασ:2s αι:3s ειε:3s ειεν:3s αιμεν:1p αιτε:2p αιεν:3p ειαν:3p'), 'a', 'o', 'a');
  fin('SIG', T('αιμην:1s αιο:2s αιτο:3s αιμεθα:1p αισθε:2p αιντο:3p'), 'a', 'o', 'm');
  fin('SIG', T('ον:2s ατω:3s ατε:2p αντων:3p'), 'a', 'm', 'a'); fin('SIG', T('αι:2s ασθω:3s ασθε:2p ασθων:3p'), 'a', 'm', 'm');
  inf('SIG', 'αι', 'a', 'a'); inf('SIG', 'ασθαι', 'a', 'm');
  part('SIG', PART_AS, 'a', 'a'); part('SIG', menos('αμεν'), 'a', 'm');
  // Liquid-Aorist (ohne σ: ἔμεινα, ἔστειλα, ἔκρινα, ἔτεινα, ἔφηνα)
  fin('LIQ', T('α:1s ασ:2s ε:3s εν:3s αμεν:1p ατε:2p αν:3p'), 'a', 'i', 'a', true);
  fin('LIQ', T('αμην:1s ω:2s ατο:3s αμεθα:1p ασθε:2p αντο:3p'), 'a', 'i', 'm', true);
  fin('LIQ', SBJ_A, 'a', 's', 'a'); fin('LIQ', SBJ_M, 'a', 's', 'm');
  fin('LIQ', T('αιμι:1s αισ:2s ειασ:2s αι:3s ειε:3s ειεν:3s αιμεν:1p αιτε:2p αιεν:3p ειαν:3p'), 'a', 'o', 'a');
  fin('LIQ', T('ον:2s ατω:3s ατε:2p αντων:3p'), 'a', 'm', 'a');
  inf('LIQ', 'αι', 'a', 'a'); inf('LIQ', 'ασθαι', 'a', 'm');
  part('LIQ', PART_AS, 'a', 'a'); part('LIQ', menos('αμεν'), 'a', 'm');
  // Aorist Passiv (-θη-) und Futur Passiv (-θησ-)
  fin('THE', T('ην:1s ησ:2s η:3s ημεν:1p ητε:2p ησαν:3p'), 'a', 'i', 'p', true);
  fin('THE', SBJ_A, 'a', 's', 'p');
  fin('THE', T('ειην:1s ειησ:2s ειη:3s ειμεν:1p ειημεν:1p ειτε:2p ειεν:3p'), 'a', 'o', 'p');
  fin('THE', T('ητι:2s ητω:3s ητε:2p εντων:3p'), 'a', 'm', 'p');
  inf('THE', 'ηναι', 'a', 'p'); part('THE', PART_EIS, 'a', 'p');
  fin('THE', IND_M, 'f', 'i', 'p', false, 'ησ'); inf('THE', 'ησεσθαι', 'f', 'p'); part('THE', menos('ησομεν'), 'f', 'p');
  // starker Aorist Passiv (ohne θ: ἐκλίνην, ἀπηλλάγην, ἐστράφην) und zugehöriges Futur (-ήσομαι)
  fin('PA2', T('ην:1s ησ:2s η:3s ημεν:1p ητε:2p ησαν:3p'), 'a', 'i', 'p', true);
  fin('PA2', T('ειην:1s ειησ:2s ειη:3s ειμεν:1p ειτε:2p ειεν:3p'), 'a', 'o', 'p');
  inf('PA2', 'ηναι', 'a', 'p'); part('PA2', PART_EIS, 'a', 'p');
  fin('PA2', IND_M, 'f', 'i', 'p', false, 'ησ'); inf('PA2', 'ησεσθαι', 'f', 'p');
  // Verbaladjektiv auf -τέος („muss … werden“)
  [['τεοσ', 'smn'], ['τεον', 'snn sna sma'], ['τεα', 'sfn pnn pna'], ['τεου', 'smg sng'], ['τεω', 'smd snd'], ['τεοι', 'pmn'], ['τεαι', 'pfn'],
    ['τεων', 'pmg pfg png'], ['τεοισ', 'pmd pnd'], ['τεουσ', 'pma'], ['τεασ', 'sfg pfa'], ['τεαν', 'sfa']]
    .forEach(([e, fs]) => RULES.push({ end: e, tags: fs.split(' ').map(f => nomTag('a', f)), cls: 'TEO', aug: false, note: 'Verbaladjektiv auf -τέος' }));
  // Perfekt
  fin('PFA', T('α:1s ασ:2s ε:3s εν:3s αμεν:1p ατε:2p ασι:3p ασιν:3p'), 'r', 'i', 'a');
  inf('PFA', 'εναι', 'r', 'a'); part('PFA', PART_OS, 'r', 'a');
  fin('PFM', T('μαι:1s σαι:2s ται:3s μεθα:1p σθε:2p νται:3p'), 'r', 'i', 'e');
  fin('PFM', T('μην:1s σο:2s το:3s μεθα:1p σθε:2p ντο:3p'), 'l', 'i', 'e', true);
  inf('PFM', 'σθαι', 'r', 'e'); part('PFM', menos('μεν'), 'r', 'e');
  // Verba contracta (Präsensstamm)
  const contr = (cls, a, m, ia, im, infA, infM, pa, pm) => {
    fin(cls, T(a), 'p', 'i', 'a'); fin(cls, T(m), 'p', 'i', 'e'); fin(cls, T(ia), 'i', 'i', 'a', true); fin(cls, T(im), 'i', 'i', 'e', true);
    inf(cls, infA, 'p', 'a'); inf(cls, infM, 'p', 'e');
    part(cls, [['ων', 'smn']].concat(decl3(pa + 'ντ', pa === 'ω' ? 'ωσ' : 'ουσ', pa === 'ω' ? 'ων' : 'ουν')), 'p', 'a'); part(cls, menos(pm + 'μεν'), 'p', 'e');
  };
  contr('CE', 'ω:1s εισ:2s ει:3s ουμεν:1p ειτε:2p ουσι:3p ουσιν:3p', 'ουμαι:1s η:2s ει:2s ειται:3s ουμεθα:1p εισθε:2p ουνται:3p',
    'ουν:1s ουν:3p εισ:2s ει:3s ουμεν:1p ειτε:2p', 'ουμην:1s ου:2s ειτο:3s ουμεθα:1p εισθε:2p ουντο:3p', 'ειν', 'εισθαι', 'ου', 'ου');
  contr('CA', 'ω:1s ασ:2s α:3s ωμεν:1p ατε:2p ωσι:3p ωσιν:3p', 'ωμαι:1s α:2s αται:3s ωμεθα:1p ασθε:2p ωνται:3p',
    'ων:1s ων:3p ασ:2s α:3s ωμεν:1p ατε:2p', 'ωμην:1s ω:2s ατο:3s ωμεθα:1p ασθε:2p ωντο:3p', 'αν', 'ασθαι', 'ω', 'ω');
  contr('CO', 'ω:1s οισ:2s οι:3s ουμεν:1p ουτε:2p ουσι:3p ουσιν:3p', 'ουμαι:1s οι:2s ουται:3s ουμεθα:1p ουσθε:2p ουνται:3p',
    'ουν:1s ουν:3p ουσ:2s ου:3s ουμεν:1p ουτε:2p', 'ουμην:1s ου:2s ουτο:3s ουμεθα:1p ουσθε:2p ουντο:3p', 'ουν', 'ουσθαι', 'ου', 'ου');

  // Verba contracta: Imperativ, Konjunktiv, Optativ
  fin('CE', T('ει:2s ειτω:3s ειτε:2p ουντων:3p'), 'p', 'm', 'a'); fin('CE', T('ου:2s εισθω:3s εισθε:2p εισθων:3p'), 'p', 'm', 'e');
  fin('CE', SBJ_A, 'p', 's', 'a'); fin('CE', SBJ_M, 'p', 's', 'e');
  fin('CE', T('οιην:1s οιησ:2s οιη:3s οιμεν:1p οιτε:2p οιεν:3p'), 'p', 'o', 'a'); fin('CE', OPT_M, 'p', 'o', 'e');
  fin('CA', T('α:2s ατω:3s ατε:2p ωντων:3p'), 'p', 'm', 'a'); fin('CA', T('ω:2s ασθω:3s ασθε:2p ασθων:3p'), 'p', 'm', 'e');
  fin('CA', T('ωην:1s ωησ:2s ωη:3s ωμεν:1p ωτε:2p ωεν:3p'), 'p', 'o', 'a'); fin('CA', T('ωμην:1s ωο:2s ωτο:3s ωμεθα:1p ωσθε:2p ωντο:3p'), 'p', 'o', 'e');
  fin('CO', T('ου:2s ουτω:3s ουτε:2p ουντων:3p'), 'p', 'm', 'a'); fin('CO', T('ου:2s ουσθω:3s ουσθε:2p ουσθων:3p'), 'p', 'm', 'e');
  fin('CO', T('οιην:1s οιησ:2s οιη:3s οιμεν:1p οιτε:2p οιεν:3p'), 'p', 'o', 'a'); fin('CO', OPT_M, 'p', 'o', 'e');

  // Stammrekonstruktion
  const unLong = s => {
    const r = [s];
    if (s.endsWith('η')) r.push(s.slice(0, -1) + 'ε', s.slice(0, -1) + 'α');
    if (s.endsWith('ω')) r.push(s.slice(0, -1) + 'ο');
    return r;
  };
  function unsig(S) {    // sigmatischer Stamm -> Verbalstämme
    const c = S.slice(-1), core = S.slice(0, -1);
    if (c === 'ψ') return ['π', 'β', 'φ', 'πτ'].map(x => core + x);
    if (c === 'ξ') return ['κ', 'γ', 'χ', 'σσ', 'ττ', 'ζ'].map(x => core + x);
    if (c === 'σ' && core.length && isV(core.slice(-1))) return unLong(core).concat(['ζ', 'δ', 'θ', 'τ'].map(x => core + x));
    return [];
  }
  function unTheta(S) {  // Stamm vor -θη-
    if (!S.endsWith('θ')) return [];
    const core = S.slice(0, -1), l = core.slice(-1), c1 = core.slice(0, -1);
    if (l === 'φ') return ['π', 'β', 'φ', 'πτ'].map(x => c1 + x);
    if (l === 'χ') return ['κ', 'γ', 'χ', 'σσ', 'ττ'].map(x => c1 + x);
    if (l === 'σ') return unLong(c1).concat(['ζ', 'δ', 'θ', 'τ'].map(x => c1 + x));
    if (isV(l)) return unLong(core);
    return [core];
  }
  function deaug(b) {    // Augment entfernen (leer = kein Augment erkennbar)
    const r = [], rest = b.slice(1);
    if (b.startsWith('ηυ')) r.push('αυ' + b.slice(2), 'ευ' + b.slice(2));
    if (b.startsWith('ει')) r.push('ε' + b.slice(2), 'ι' + b.slice(2), b);
    else if (b[0] === 'ε' && b.length > 1 && !isV(b[1])) { r.push(rest); if (b.startsWith('ερρ')) r.push(b.slice(2)); }
    if (b[0] === 'η') r.push('α' + rest, 'ε' + rest, 'αι' + rest, b);
    if (b[0] === 'ω') r.push('ο' + rest, 'οι' + rest, b);
    if (b[0] === 'ι' || b[0] === 'υ') r.push(b);
    return uniq(r);
  }
  function dered(b) {    // Reduplikation entfernen
    const r = [], asp = { π: 'φ', τ: 'θ', κ: 'χ' };
    if (b.length > 3 && !isV(b[0]) && b[1] === 'ε' && (b[2] === b[0] || asp[b[0]] === b[2])) r.push(b.slice(2));
    if (b[0] === 'ε' && b.length > 2 && !isV(b[1])) r.push(b.slice(1));
    if (b[0] === 'η') r.push('α' + b.slice(1), 'ε' + b.slice(1));
    if (b[0] === 'ω') r.push('ο' + b.slice(1));
    return r;
  }
  const verbLemmas = stems => uniq(stems.flatMap(s => s.length ? [s + 'ω', s + 'ομαι'] : []));
  // Liquid-Aoriststamm -> Präsensstämme (μειν→μεν, στειλ→στελλ, τειν→τειν, φην→φαιν, σφηλ→σφαλλ, κριν→κριν)
  function liquidPresents(S) {
    if (!/[λμνρ]$/.test(S)) return [];
    const r = [S], c = S.slice(-1), pre = S.slice(0, -1);
    if (c === 'λ') r.push(S + 'λ');
    if (pre.endsWith('ει')) { const p = pre.slice(0, -2) + 'ε'; r.push(p + c); if (c === 'λ') r.push(p + 'λλ'); }
    if (pre.endsWith('η')) { const p = pre.slice(0, -1); r.push(p + 'αι' + c, p + 'α' + c); if (c === 'λ') r.push(p + 'αλλ'); }
    if (pre.endsWith('α')) r.push(pre + 'ι' + c);
    return uniq(r);
  }

  // Stamm des starken Aorist Passiv -> Präsensstämme (αλλαγ→αλλασσ/αλλαττ, κλιν→κλιν, στραφ→στρεφ, κοπ→κοπτ)
  function strongStems(b) {
    const r = [b], c = b.slice(-1), pre = b.slice(0, -1);
    if ('γκχ'.includes(c)) r.push(pre + 'σσ', pre + 'ττ');
    if ('πβφ'.includes(c)) r.push(pre + 'πτ', pre + 'π', pre + 'φ');
    const i = b.lastIndexOf('α');
    if (i >= 0) r.slice().forEach(x => { const j = x.lastIndexOf('α'); if (j >= 0) r.push(x.slice(0, j) + 'ε' + x.slice(j + 1)); });
    return uniq(r);
  }
  // Stamm vor -τέος -> Verbalstämme (κρι→κριν, πρακ→πραττ, πεισ→πειθ, ποιη→ποιε)
  function unTau(b) {
    const c = b.slice(-1), pre = b.slice(0, -1);
    if (c === 'σ') return unLong(pre).concat(['ζ', 'δ', 'θ', 'τ'].map(x => pre + x));
    if (c === 'κ') return ['κ', 'γ', 'χ', 'σσ', 'ττ'].map(x => pre + x);
    if (c === 'π') return ['π', 'β', 'φ', 'πτ'].map(x => pre + x);
    if (isV(c)) return unLong(b).concat([b + 'ν', b + 'ζ']);
    return [b];
  }

  function verbCandidates(n) {
    const out = [];
    for (const r of RULES) {
      if (!n.endsWith(r.end) || n.length <= r.end.length) continue;
      const base = n.slice(0, -r.end.length);
      const bases = r.aug ? deaug(base) : [base];
      let lemmas = [];
      for (const b of bases) {
        if (!b) continue;
        if (r.cls === 'PRES') lemmas.push(...verbLemmas([b]));
        else if (r.cls === 'CE') lemmas.push(b + 'εω', b + 'εομαι');
        else if (r.cls === 'CA') lemmas.push(b + 'αω', b + 'αομαι');
        else if (r.cls === 'CO') lemmas.push(b + 'οω', b + 'οομαι');
        else if (r.cls === 'SIG') lemmas.push(...verbLemmas(unsig(b)));
        else if (r.cls === 'LIQ') lemmas.push(...verbLemmas(liquidPresents(b)));
        else if (r.cls === 'THE') lemmas.push(...verbLemmas(unTheta(b)));
        else if (r.cls === 'PA2') { if (!b.endsWith('θ')) lemmas.push(...verbLemmas(strongStems(b))); }
        else if (r.cls === 'TEO') lemmas.push(...verbLemmas(unTau(b)));
        else if (r.cls === 'PFA') { if (b.endsWith('κ')) dered(b.slice(0, -1)).forEach(x => lemmas.push(...verbLemmas(unLong(x)))); }
        else if (r.cls === 'PFM') { const pb = r.aug ? [b] : dered(b); pb.concat(r.aug ? dered(b) : []).forEach(x => lemmas.push(...verbLemmas(unLong(x)))); }
      }
      for (const lemma of uniq(lemmas)) out.push({ lemma, tags: r.tags, kind: 'v', elen: r.end.length + (r.aug ? 1 : 0), note: r.note });
    }
    return out;
  }

  // Partizip-Brücke: [Nominativ-Sg.-Endung, Tabelle der übrigen Formen]
  const BRIDGE = [
    ['ων', decl3('οντ', 'ουσ', 'ον')], ['ων', decl3('ουντ', 'ουσ', 'ουν')], ['ων', decl3('ωντ', 'ωσ', 'ων')],
    ['ασ', decl3('αντ', 'ασ', 'αν')], ['εισ', decl3('εντ', 'εισ', 'εν')], ['ουσ', decl3('οντ', 'ουσ', 'ον')],
    ['υσ', decl3('υντ', 'υσ', 'υν')], ['ωσ', PART_OS.slice(1)], ['μενοσ', menos('μεν').slice(1)],
    // kontrahiertes Partizip Perfekt (ἑστώς, ἑστῶτος; τεθνεώς)
    ['ωσ', [['ωτοσ', 'smg sng'], ['ωτι', 'smd snd'], ['ωτα', 'sma pnn pna'], ['ωτεσ', 'pmn'], ['ωτων', 'pmg png'], ['ωσι', 'pmd'], ['ωσιν', 'pmd'], ['ωτασ', 'pma'], ['ωσα', 'sfn'], ['ωσησ', 'sfg'], ['ωση', 'sfd'], ['ωσαν', 'sfa'], ['ωσαι', 'pfn']]]
  ];

  // ---------- Präverbien ----------
  const PREVERBS = [
    ['αμφι', 'αμφ'], ['ανα', 'αν'], ['αντι', 'αντ', 'ανθ'], ['απο', 'απ', 'αφ'], ['δια', 'δι'], ['εισ'], ['εκ', 'εξ'], ['εν', 'εμ', 'εγ', 'ελ'],
    ['επι', 'επ', 'εφ'], ['κατα', 'κατ', 'καθ'], ['μετα', 'μετ', 'μεθ'], ['παρα', 'παρ'], ['περι'], ['προ'], ['προσ'],
    ['συν', 'συμ', 'συγ', 'συλ', 'συρ', 'συσ', 'συ', 'ξυν', 'ξυμ'], ['υπερ'], ['υπο', 'υπ', 'υφ']
  ];

  const posOk = (kind, e, lemmaNorm) => {
    const p = e.p;
    if (kind === 'v') return p === 'verb' || (!p && /(ω|μαι|μι)$/.test(lemmaNorm));
    if (p === 'verb') return false;
    if (kind === 'cmp') return !p || ['adj', 'noun', 'adv', 'num', 'pron'].includes(p);   // Steigerung: auch substantivierte Adjektive (κύριος)
    if (kind === 'a') return ['adj', 'num', 'pron', 'det'].includes(p) || (!p && /(οσ|ησ|υσ|ων)$/.test(lemmaNorm));
    if (kind === 'n') return ['noun', 'name'].includes(p) || (!p && !/(ω|μαι)$/.test(lemmaNorm));
    return !p || !['adv', 'prep', 'conj', 'particle', 'intj'].includes(p);
  };
  const posChar = (e, kind) => e.p === 'adj' ? 'a' : (e.p === 'noun' || e.p === 'name') ? 'n' : e.p === 'pron' ? 'p' : e.p === 'num' ? 'm' : kind === 'a' ? 'a' : kind === 'n' ? 'n' : '-';

  // Hauptfunktion: liefert [{ lemma (Anzeige), tag, note, score }]
  async function guess(n, deps, depth) {
    depth = depth || 0;
    if (!n || n.length < 3) return [];
    const cands = nominalCandidates(n).concat(verbCandidates(n));
    const res = [], seen = new Set();
    // Wörterbuch-Abfrage; attisches -ττ- und gemeingriechisches -σσ- gelten als gleich (ταράττω = ταράσσω)
    const lexLookup = async l => {
      let e = await deps.lex(l);
      if (!e.length && l.includes('ττ')) e = await deps.lex(l.replace(/ττ/g, 'σσ'));
      if (!e.length && l.includes('σσ')) e = await deps.lex(l.replace(/σσ/g, 'ττ'));
      return e;
    };
    // Lexikon-Abgleich
    const lemmas = uniq(cands.map(c => c.lemma));
    const lex = new Map();
    await Promise.all(lemmas.map(async l => { lex.set(l, await lexLookup(l)); }));
    for (const c of cands) {
      const entries = (lex.get(c.lemma) || []).filter(e => posOk(c.kind, e, c.lemma));
      for (const e of entries) {
        for (const t of c.tags) {
          const tag = Array.isArray(t) ? nomTag(posChar(e, t[1]), t[0]) : t;
          const key = e.l + '|' + tag;
          if (seen.has(key)) continue;
          seen.add(key);
          res.push({ lemma: e.l, tag, note: c.note || '', score: c.elen * 2 + (e.f ? Math.min(4, Math.log10(e.f + 1) * 2) : 0) + (e.p ? 2 : 0) + (c.kind !== 'any' ? 1 : 0) });
        }
      }
    }
    // Nominativ-Brücke: die erschlossene Grundform ist kein Stichwort, steht aber als Form in den Listen
    // (ἥδιστε -> ἥδιστος = Superlativ von ἡδύς; ἡδίονος -> ἡδίων). Lemma und Steigerungsgrad von dort übernehmen.
    const nomCands = cands.filter(c => c.kind !== 'v' && !(lex.get(c.lemma) || []).length);
    const nomRows = new Map();
    await Promise.all(uniq(nomCands.map(c => c.lemma)).map(async l => { nomRows.set(l, await deps.morph(l)); }));
    for (const c of nomCands) {
      const rows = (nomRows.get(c.lemma) || []).filter(r => r[2][0] !== 'v' && r[2][7] === 'n' && r[2][2] === 's');
      for (const r of rows) for (const t of c.tags) {
        const tag = Array.isArray(t) ? nomTag(r[2][0], t[0], r[2][8]) : t;
        const key = r[1] + '|' + tag;
        if (seen.has(key)) continue;
        seen.add(key);
        res.push({ lemma: r[1], tag, note: c.note || '', score: c.elen * 2 + 3 + (r[2][8] !== '-' ? 1 : 0) + Math.min(3, (r[3] || 0) / 10) });
      }
    }
    // Partizip-Brücke: die Formenlisten kennen Partizipien meist nur im Nom. Sg. (τείνας, δραμών, λελυκώς).
    // Jede andere Partizipform auf diesen Nominativ zurückführen und dort Lemma/Tempus/Diathese übernehmen.
    for (const [nom, table] of BRIDGE) {
      for (const [e, fs] of table) {
        if (!n.endsWith(e) || n.length <= e.length + 1) continue;
        const rows = (await deps.morph(n.slice(0, -e.length) + nom)).filter(r => r[2][0] === 'v' && r[2][4] === 'p');
        for (const r of rows) for (const f of fs.split(' ')) {
          const tag = partTag(r[2][3], r[2][5], f), key = r[1] + '|' + tag;
          if (seen.has(key)) continue;
          seen.add(key);
          res.push({ lemma: r[1], tag, note: '', score: 14 + e.length + Math.min(3, (r[3] || 0) / 10) });
        }
      }
    }
    // Komposita: Präverb abtrennen, Rest über Formenliste oder Regeln bestimmen
    if (depth < 2) {
      for (const group of PREVERBS) for (const pv of group) {
        if (!n.startsWith(pv) || n.length < pv.length + 1) continue;
        const rest = n.slice(pv.length);
        // Grundverb aus der Formenliste (auch kurze Formen wie ᾖ in προσῇ; Perfektopräsentien wie ἔοικα, οἶδα)
        let parts = (await deps.morph(rest)).filter(r => r[2][0] === 'v' && /(ω|μαι|μι|α)$/.test(Greek.norm(r[1]))).map(r => ({ baseNorm: Greek.norm(r[1]), base: r[1], tag: r[2], score: 8 + Math.min(4, (r[3] || 0) / 5) }));
        if (!parts.length) parts = (await guess(rest, deps, depth + 1)).filter(g => g.tag[0] === 'v').map(g => ({ baseNorm: Greek.norm(g.lemma), base: g.lemma, tag: g.tag, score: g.score - 2 }));
        for (const p of parts) {
          // zusammengesetztes Lemma im Wörterbuch suchen (elidierte/assimilierte Form des Präverbs beachten)
          const joins = uniq([pv + p.baseNorm, group[0] + p.baseNorm].concat(group.slice(1).map(g => g + p.baseNorm)));
          let hit = null;
          for (const j of joins) { const es = (await lexLookup(j)).filter(e => posOk('v', e, j) || /α$/.test(j)); if (es.length) { hit = es[0]; break; } }
          const lemma = hit ? hit.l : p.base;
          const key = lemma + '|' + p.tag;
          if (seen.has(key)) continue;
          seen.add(key);
          res.push({ lemma, tag: p.tag, note: hit ? '' : 'Kompositum mit ' + group[0] + '-', score: p.score + pv.length + (hit ? 4 : 0) });
        }
      }
    }
    // augmentierte Schreibung ηὑ-/ηὐ- (ηὑρημένος neben εὑρημένος): auf ευ- zurückführen
    if (!res.length && depth === 0 && n.startsWith('ηυ')) {
      const alt = 'ευ' + n.slice(2);
      const rows = await deps.morph(alt);
      for (const r of rows.slice(0, 8)) res.push({ lemma: r[1], tag: r[2], note: 'mit Augment ηυ-', score: 6 + Math.min(3, (r[3] || 0) / 10) });
      if (!res.length) (await guess(alt, deps, 1)).forEach(g => res.push(Object.assign({}, g, { note: g.note || 'mit Augment ηυ-' })));
    }
    // angehängte Partikeln: ὁτῳοῦν = ὅτῳ + οὖν, ὅθενπερ = ὅθεν + περ
    if (!res.length && depth === 0) {
      for (const [suf, note] of [['ουν', '+ οὖν (verallgemeinernd: „… auch immer“)'], ['περ', '+ περ (verstärkend)'], ['γε', '+ γε']]) {
        if (!n.endsWith(suf) || n.length < suf.length + 2) continue;
        for (const r of (await deps.morph(n.slice(0, -suf.length))).slice(0, 6)) {
          const key = r[1] + '|' + r[2];
          if (seen.has(key)) continue;
          seen.add(key);
          res.push({ lemma: r[1], tag: r[2], note, score: 5 + Math.min(3, (r[3] || 0) / 10) });
        }
        if (res.length) break;
      }
    }
    // Krasis (τἀγαθά = τὰ ἀγαθά, κἀγώ = καὶ ἐγώ, τὠφθαλμώ = τὼ ὀφθαλμώ): nur wenn sonst nichts passt
    if (!res.length && depth === 0 && n.length > 3 && isV(n[1])) {
      const pre = { τ: 'Artikel', κ: 'καί', χ: 'καί', θ: 'Artikel' }[n[0]];
      if (pre) {
        const rests = uniq([n.slice(1), n[1] === 'ω' ? 'ο' + n.slice(2) : null, n[1] === 'α' ? 'ε' + n.slice(2) : null, n[1] === 'ου' ? 'ο' + n.slice(2) : null].filter(Boolean));
        for (const rest of rests) {
          for (const r of (await deps.morph(rest)).slice(0, 6)) {
            const key = r[1] + '|' + r[2];
            if (seen.has(key)) continue;
            seen.add(key);
            res.push({ lemma: r[1], tag: r[2], note: 'Krasis: ' + pre + ' + ' + r[0], score: 3 + Math.min(3, (r[3] || 0) / 10) });
          }
          if (res.length) break;
        }
      }
    }
    res.sort((a, b) => b.score - a.score);
    return res.slice(0, 12);
  }

  global.MorphRules = { guess };
})(window);
