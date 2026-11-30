// Greek Study Tool – Oberfläche
(function () {
  'use strict';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = n => Number(n).toLocaleString('de-DE');
  const store = {
    get(k, d) { try { const v = localStorage.getItem('gst.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('gst.' + k, JSON.stringify(v)); } catch (e) { /* ignorieren */ } }
  };

  // ---------- Datenlader (JS-Dateien per <script>, funktioniert auch mit file://) ----------
  const GST = window.GST = { cache: new Map(), pending: new Map() };
  GST.put = (key, data) => {
    GST.cache.set(key, data);
    const p = GST.pending.get(key);
    if (p) { GST.pending.delete(key); p.resolve(data); }
  };
  GST.load = (path, key) => {
    key = key || path;
    if (GST.cache.has(key)) return Promise.resolve(GST.cache.get(key));
    if (GST.pending.has(key)) return GST.pending.get(key).promise;
    let resolve;
    const promise = new Promise(r => { resolve = r; });
    GST.pending.set(key, { resolve, promise });
    const s = document.createElement('script');
    s.src = 'data/' + path.split('/').map(encodeURIComponent).join('/') + '.js';
    const done = () => {
      s.remove();
      if (GST.pending.has(key)) { GST.pending.delete(key); GST.cache.set(key, null); resolve(null); }
    };
    s.onload = done; s.onerror = done;
    document.head.appendChild(s);
    return promise;
  };

  // ---------- Nachschlagen ----------
  async function morphRows(n) {
    const sh = await GST.load('morph/' + Greek.fileKey(n));
    return (sh && sh[n]) || [];
  }
  async function lexByNorm(n) {
    const sh = await GST.load('lex/' + Greek.fileKey(n));
    return (sh && sh[n]) || [];
  }
  async function lexEntries(lemma) {
    const all = await lexByNorm(Greek.norm(lemma));
    const ak = Greek.accKey(lemma);
    const exact = all.filter(e => Greek.accKey(e.l) === ak);
    return exact.length ? exact : all;
  }
  async function papeEntries(lemma) {
    const n = Greek.norm(lemma);
    const sh = await GST.load('pape/' + Greek.fileKey(n));
    const all = (sh && sh[n]) || [];
    const ak = Greek.accKey(lemma);
    const exact = all.filter(e => Greek.accKey(e[0]) === ak);
    return exact.length ? exact : all;
  }
  async function lsjEntries(lemma) {
    const n = Greek.norm(lemma);
    const sh = await GST.load('lsj/' + Greek.fileKey(n));
    const all = (sh && sh[n]) || [];
    const ak = Greek.accKey(lemma);
    const exact = all.filter(e => Greek.accKey(e[0]) === ak);
    return exact.length ? exact : all;
  }

  // Eingabe (griechisch, Beta-Code oder Umschrift) -> Suchschlüssel
  function parseInput(word, mode) {
    word = word.trim();
    if (!Greek.hasLatin(word)) return { display: word, norms: [Greek.norm(word)], greek: word };
    const useBeta = mode === 'beta' || (mode === 'auto' && /[()\/\\=|*+]/.test(word));
    if (useBeta) { const g = Greek.beta(word); return { display: g, norms: [Greek.norm(g)], greek: g }; }
    return { display: word, norms: Greek.translitCandidates(word), greek: null, translit: true };
  }

  async function analyze(word, ctx, mode) {
    const inp = parseInput(word, mode || 'auto');
    let rows = [];
    for (const n of inp.norms) rows.push(...(await morphRows(n)));
    // Elision (δʼ, ἀλλʼ …) und bewegliches ν
    // Bei Elision vor Spiritus asper wird der Endkonsonant behaucht (πράττονθʼ = πράττοντα, ἀφʼ = ἀπό): rückgängig machen
    const elided = [];
    if (!rows.length && inp.greek) {
      const n = inp.norms[0];
      if (/[’ʼ'᾽]$/.test(inp.greek)) {
        const bases = [n];
        const de = { θ: 'τ', φ: 'π', χ: 'κ' }[n.slice(-1)];
        if (de) bases.push(n.slice(0, -1) + de);
        for (const b of bases) for (const v of ['ε', 'α', 'ο', 'ι', 'αι']) elided.push(b + v);
        for (const e of elided) rows.push(...(await morphRows(e)));
      }
      if (!rows.length && n.endsWith('ν')) rows.push(...(await morphRows(n.slice(0, -1))));
    }
    const exactKey = inp.greek && Greek.hasAccents(inp.greek) ? Greek.accKey(inp.greek) : null;
    let items = rows.map(r => ({ form: r[0], lemma: r[1], tag: r[2], count: r[3] || 0, dial: r[4] || '',
      exact: exactKey ? Greek.accKey(r[0]) === exactKey : true }));
    // Form steht in keiner Formenliste: nach Regeln erschließen (Endungen, Augment, Steigerung, Präverbien)
    // und gegen das Wörterbuch prüfen. Nicht, wenn das Wort selbst ein Wörterbucheintrag ist.
    let guessed = false;
    if (!rows.length && window.MorphRules) {
      for (const n of (elided.length ? elided : inp.norms.slice(0, 6))) {
        if ((await lexByNorm(n)).length) continue;
        const gs = await MorphRules.guess(n, { lex: lexByNorm, morph: morphRows });
        for (const g of gs) items.push({ form: inp.greek || n, lemma: g.lemma, tag: g.tag, count: 0, dial: g.note, exact: true, guess: true, gscore: g.score });
      }
      guessed = items.length > 0;
    }
    if (ctx) {
      const cl = Greek.accKey(ctx.lemma);
      let hit = false;
      for (const it of items) if (Greek.accKey(it.lemma) === cl && it.tag === ctx.tag) { it.ctx = true; hit = true; }
      if (!hit) items.unshift({ form: ctx.form, lemma: ctx.lemma, tag: ctx.tag, count: 0, dial: '', exact: true, ctx: true });
    }
    const anyExact = items.some(i => i.exact);
    items.forEach(i => { i.primary = i.ctx || !anyExact || i.exact; });
    items.sort((a, b) => (b.ctx | 0) - (a.ctx | 0) || (b.primary | 0) - (a.primary | 0) || b.count - a.count);

    // nach Lemma gruppieren
    const groups = new Map();
    for (const it of items) {
      let g = groups.get(it.lemma);
      if (!g) { g = { lemma: it.lemma, analyses: [], ctx: false, primary: false, count: 0 }; groups.set(it.lemma, g); }
      const dup = g.analyses.find(a => a.tag === it.tag && Greek.accKey(a.form) === Greek.accKey(it.form));
      if (dup) { dup.count += it.count; dup.ctx = dup.ctx || it.ctx; if (!dup.dial) dup.dial = it.dial; continue; }
      g.analyses.push(it);
      g.ctx = g.ctx || !!it.ctx; g.primary = g.primary || it.primary; g.count += it.count;
    }
    const list = Array.from(groups.values());
    // weniger spezifische Bestimmungen (z. B. „Genitiv“) in spezifischere („Genitiv Singular maskulin“) aufgehen lassen
    const covers = (b, a) => a !== b && Greek.accKey(a.form) === Greek.accKey(b.form) &&
      [...a.tag].every((c, i) => c === '-' || c === b.tag[i]) && b.tag.replace(/-/g, '').length > a.tag.replace(/-/g, '').length;
    for (const g of list) {
      g.analyses = g.analyses.filter(a => {
        const b = g.analyses.find(x => covers(x, a));
        if (!b) return true;
        b.count += a.count; b.ctx = b.ctx || a.ctx; if (!b.dial) b.dial = a.dial;
        return false;
      });
    }
    list.sort((a, b) => (b.ctx | 0) - (a.ctx | 0) || (b.primary | 0) - (a.primary | 0) || b.count - a.count);
    await Promise.all(list.map(async g => { g.lex = await lexEntries(g.lemma); }));

    // Kein Formtreffer: vielleicht direkt ein Lexikoneintrag (Grundform, unflektierbar)
    let direct = [];
    if (!list.length) for (const n of inp.norms) direct.push(...(await lexByNorm(n)));
    return { input: word, display: inp.display, translit: inp.translit, groups: list, direct, ctx, guessed };
  }

  // ---------- Darstellung einer Analyse ----------
  const vocab = { list: store.get('vocab', []) };
  vocab.has = l => vocab.list.some(v => v.l === l);
  vocab.toggle = (l, g, p) => {
    if (vocab.has(l)) vocab.list = vocab.list.filter(v => v.l !== l);
    else vocab.list.unshift({ l, g, p, t: Date.now() });
    store.set('vocab', vocab.list);
    updateVocabCount();
  };
  function updateVocabCount() { $('#vocabCount').textContent = vocab.list.length || ''; }

  function mainGloss(lex) {
    for (const e of lex) { if (e.de && e.de.length) return e.de[0]; }
    for (const e of lex) { if (e.ps) return e.ps; }
    for (const e of lex) { if (e.en && e.en.length) return e.en[0]; }
    for (const e of lex) { if (e.s) return e.s; }
    return '';
  }

  function glossHtml(lex, opts) {
    opts = opts || {};
    if (!lex.length) return '<div class="gloss muted">Keine Übersetzung in den Wörterbüchern gefunden.</div>';
    let h = '<div class="gloss">';
    const heads = [...new Set(lex.map(e => e.h).filter(Boolean))];
    for (const hd of heads.slice(0, 2)) h += `<div class="head-line">${esc(hd)}</div>`;
    const de = [...new Set(lex.flatMap(e => e.de || []))];
    const en = [...new Set(lex.flatMap(e => e.en || []))];
    const lsjS = [...new Set(lex.map(e => e.s).filter(Boolean))];
    const pape = [...new Set(lex.map(e => e.ps).filter(Boolean))];
    const hasDe = de.length || pape.length;
    const maxDe = opts.full ? 50 : 6, maxEn = opts.full ? 50 : (hasDe ? 3 : 6);
    if (de.length) h += `<h4>Deutsch · Wiktionary</h4><ol>${de.slice(0, maxDe).map(g => `<li>${esc(g)}</li>`).join('')}</ol>`;
    if (pape.length && !opts.full) h += `<h4>Deutsch · Pape</h4><div>${esc(pape.join(' | '))}</div>`;
    if (en.length) h += `<h4>Englisch · Wiktionary</h4><ol>${en.slice(0, maxEn).map(g => `<li>${esc(g)}</li>`).join('')}</ol>`;
    if (lsjS.length && (opts.full || (!de.length && !en.length))) h += `<h4>Englisch · LSJ (Kurzfassung)</h4><div>${esc(lsjS.join(' | '))}</div>`;
    return h + '</div>';
  }

  function lemmaHeadHtml(lemma, lex, extraBadges) {
    const pos = [...new Set(lex.map(e => Greek.POS_WIKT[e.p] || e.p).filter(Boolean))].join(', ');
    const freq = Math.max(0, ...lex.map(e => e.f || 0));
    const hasDe = lex.some(e => (e.de && e.de.length) || e.ps);
    const on = vocab.has(lemma);
    return `<div class="lemma-head">
      <span class="lemma" data-lemma="${esc(lemma)}" title="Im Wörterbuch öffnen">${esc(lemma)}</span>
      ${pos ? `<span class="badge">${esc(pos)}</span>` : ''}
      ${extraBadges || ''}
      ${hasDe ? '<span class="badge de">DE</span>' : ''}
      ${freq ? `<span class="badge" title="Belege im annotierten Perseus-Korpus">${fmt(freq)}× belegt</span>` : ''}
      <button class="star ${on ? 'on' : ''}" data-star="${esc(lemma)}" data-gloss="${esc(mainGloss(lex))}" data-pos="${esc(pos)}" title="Zur Merkliste">${on ? '★' : '☆'}</button>
    </div>`;
  }

  function linksHtml(lemma, withLsj, withPape) {
    const u = encodeURIComponent(lemma);
    return `<div class="links">
      ${withPape ? `<button class="linkbtn" data-pape="${esc(lemma)}">Pape-Eintrag anzeigen</button>` : ''}
      ${withLsj ? `<button class="linkbtn" data-lsj="${esc(lemma)}">LSJ-Eintrag anzeigen</button>` : ''}
      <button class="linkbtn" data-lemma="${esc(lemma)}">Wörterbuch &amp; Formentabelle</button>
      <button class="linkbtn" data-gemoll="${esc(lemma)}">Im Gemoll anzeigen</button>
      <a href="https://en.wiktionary.org/wiki/${u}#Ancient_Greek" target="_blank" rel="noopener">Wiktionary</a>
      <a href="https://logeion.uchicago.edu/${u}" target="_blank" rel="noopener">Logeion</a>
    </div><div class="lsj-slot"></div>`;
  }

  function analysisLi(a) {
    const d = Greek.describe(a.tag);
    const meta = [];
    if (a.dial) meta.push(a.dial);
    if (a.count) meta.push(fmt(a.count) + '× im Korpus');
    if (a.guess) meta.push('erschlossen');
    return `<li class="${a.ctx ? 'context' : ''}">
      <span class="form">${esc(a.form)}</span>
      <span class="pos">${esc(d.pos)}</span>
      <span class="desc">${esc(d.text)}</span>
      ${d.short ? `<span class="abbr">(${esc(d.short)})</span>` : ''}
      ${meta.length ? `<span class="meta">${esc(meta.join(' · '))}</span>` : ''}
    </li>`;
  }

  function groupHtml(g) {
    const MAX = 6;
    const shown = g.analyses.filter(a => a.primary);
    const rest = g.analyses.filter(a => !a.primary);
    const first = shown.slice(0, MAX), more = shown.slice(MAX).concat(rest);
    const badges = g.ctx ? '<span class="badge ctx">im Kontext</span>' : '';
    return `<div class="lemma-block">
      ${lemmaHeadHtml(g.lemma, g.lex, badges)}
      <ul class="analyses">${first.map(analysisLi).join('')}</ul>
      ${more.length ? `<button class="more-toggle" data-more>+ ${more.length} weitere Bestimmung${more.length > 1 ? 'en' : ''}${rest.length ? ' (auch mit abweichendem Akzent)' : ''}</button><ul class="analyses" hidden>${more.map(analysisLi).join('')}</ul>` : ''}
      ${glossHtml(g.lex)}
      ${linksHtml(g.lemma, g.lex.some(e => e.x), g.lex.some(e => e.pa))}
    </div>`;
  }

  function resultHtml(res) {
    let h = `<h2 class="word-title">${esc(res.display)}</h2>`;
    if (res.translit) h += `<div class="sub">Umschrift – gesucht wurde nach allen passenden griechischen Schreibungen</div>`;
    if (res.ctx) h += `<div class="sub">Die im Text markierte Bestimmung stammt aus der Perseus-Treebank (manuell annotiert).</div>`;
    if (res.guessed) h += `<div class="sub guess-note">Diese Form steht in keiner Formenliste. Die Bestimmung wurde <b>nach Regeln erschlossen</b> (Endung, Augment, Steigerung, Präverb) und mit dem Wörterbuch abgeglichen – bitte am Kontext prüfen.</div>`;
    const prim = res.groups.filter(g => g.primary), sec = res.groups.filter(g => !g.primary);
    if (res.groups.length) {
      h += prim.map(groupHtml).join('');
      if (sec.length) {
        h += `<button class="more-toggle" data-more>+ ${sec.length} weitere Lemma${sec.length > 1 ? 'ta' : ''} mit gleicher Buchstabenfolge (anderer Akzent)</button><div hidden>${sec.map(groupHtml).join('')}</div>`;
      }
    } else if (res.direct.length) {
      const byLemma = new Map();
      res.direct.forEach(e => { if (!byLemma.has(e.l)) byLemma.set(e.l, []); byLemma.get(e.l).push(e); });
      h += '<div class="sub">Keine flektierte Form gefunden – passende Wörterbucheinträge:</div>';
      for (const [l, lex] of byLemma) h += `<div class="lemma-block">${lemmaHeadHtml(l, lex)}${glossHtml(lex)}${linksHtml(l, lex.some(e => e.x), lex.some(e => e.pa))}</div>`;
    } else {
      h += `<div class="empty">Keine Bestimmung gefunden.<br><small>Tipp: Schreibweise prüfen, ohne Akzente versuchen oder im Wörterbuch nach dem Wortanfang suchen.</small></div>`;
    }
    return h;
  }

  // Klicks innerhalb von Analysen (Lemma, LSJ, Stern, „mehr“)
  document.addEventListener('click', async ev => {
    const t = ev.target;
    if (t.closest('[data-more]')) {
      const b = t.closest('[data-more]');
      const next = b.nextElementSibling;
      if (next) { next.hidden = !next.hidden; b.textContent = next.hidden ? b.textContent.replace('−', '+') : b.textContent.replace('+', '−'); }
      return;
    }
    const star = t.closest('[data-star]');
    if (star) {
      vocab.toggle(star.dataset.star, star.dataset.gloss, star.dataset.pos);
      $$(`[data-star="${CSS.escape(star.dataset.star)}"]`).forEach(s => { const on = vocab.has(star.dataset.star); s.classList.toggle('on', on); s.textContent = on ? '★' : '☆'; });
      if (currentTab === 'vocab') renderVocab();
      return;
    }
    const dictBtn = t.closest('[data-lsj], [data-pape]');
    if (dictBtn) {
      const isPape = dictBtn.hasAttribute('data-pape');
      const name = isPape ? 'Pape' : 'LSJ';
      const slot = dictBtn.parentElement.nextElementSibling;
      const open = slot.dataset.showing === name;
      dictBtn.parentElement.querySelectorAll('[data-lsj], [data-pape]').forEach(b => { b.textContent = (b.hasAttribute('data-pape') ? 'Pape' : 'LSJ') + '-Eintrag anzeigen'; });
      if (open) { slot.innerHTML = ''; slot.dataset.showing = ''; return; }
      slot.dataset.showing = name;
      slot.innerHTML = `<div class="loading">${name} wird geladen …</div>`;
      const lemma = isPape ? dictBtn.dataset.pape : dictBtn.dataset.lsj;
      const e = await (isPape ? papeEntries(lemma) : lsjEntries(lemma));
      slot.innerHTML = e.length ? e.map(x => `<div class="${isPape ? 'lsj pape' : 'lsj'}">${x[1]}</div>`).join('') : `<div class="muted">Kein ${name}-Eintrag gefunden.</div>`;
      dictBtn.textContent = name + '-Eintrag ausblenden';
      return;
    }
    if (t.closest('[data-widen]')) { document.body.classList.toggle('panel-wide'); return; }
    const gmBtn = t.closest('[data-gemoll]');
    if (gmBtn) { openGemoll(gmBtn.dataset.gemoll); return; }
    const lem = t.closest('[data-lemma]');
    if (lem) { showDictEntry(lem.dataset.lemma); }
  });

  // ---------- Seitenfenster ----------
  function openPanel(title, html) {
    $('#panelTitle').textContent = title;
    $('#panelBody').innerHTML = html;
    $('#panelBody').scrollTop = 0;
    document.body.classList.add('panel-open');
    $('#panel').setAttribute('aria-hidden', 'false');
  }
  function closePanel() {
    document.body.classList.remove('panel-open', 'panel-tall');
    $('#panel').setAttribute('aria-hidden', 'true');
    $$('.w.sel, .w.same').forEach(w => w.classList.remove('sel', 'same'));
  }
  $('#panelClose').onclick = closePanel;
  document.addEventListener('change', e => {
    if (e.target.matches('[data-dialtoggle]')) e.target.closest('.paradigm').classList.toggle('show-dial', e.target.checked);
  });

  async function paradigmRows(lemma) {
    const n = Greek.norm(lemma);
    const sh = await GST.load('para/' + Greek.fileKey(n));
    const byLemma = (sh && sh[n]) || {};
    const ak = Greek.accKey(lemma);
    const key = Object.keys(byLemma).find(k => k === lemma) || Object.keys(byLemma).find(k => Greek.accKey(k) === ak);
    return key ? byLemma[key] : [];
  }

  async function showDictEntry(lemma) {
    openPanel('Wörterbuch', '<div class="loading">lädt …</div>');
    const [lex, lsj, pape, para] = await Promise.all([lexEntries(lemma), lsjEntries(lemma), papeEntries(lemma), paradigmRows(lemma)]);
    let h = '';
    if (!lex.length && !lsj.length && !pape.length) h = `<h2 class="word-title">${esc(lemma)}</h2><div class="empty">Kein Wörterbucheintrag gefunden.</div>` + Paradigm.html(para);
    else {
      h += `<h2 class="word-title">${esc(lemma)}</h2>`;
      h += `<div class="lemma-block">${lemmaHeadHtml(lemma, lex.length ? lex : [{ l: lemma }])}${glossHtml(lex, { full: true })}`;
      const u = encodeURIComponent(lemma);
      h += `<div class="links"><button class="linkbtn" data-gemoll="${esc(lemma)}"><b>Im Gemoll anzeigen</b></button><a href="https://en.wiktionary.org/wiki/${u}#Ancient_Greek" target="_blank" rel="noopener">Wiktionary</a><a href="https://logeion.uchicago.edu/${u}" target="_blank" rel="noopener">Logeion</a><a href="http://www.zeno.org/Pape-1880" target="_blank" rel="noopener">Pape bei Zeno.org</a></div></div>`;
      if (pape.length) h += `<details class="dict-src" open><summary>Pape · Handwörterbuch der griechischen Sprache (deutsch)</summary>${pape.map(x => `<div class="lsj pape">${x[1]}</div>`).join('')}</details>`;
      h += Paradigm.html(para);
      if (lsj.length) h += `<details class="dict-src"${pape.length ? '' : ' open'}><summary>Liddell–Scott–Jones (englisch)</summary>${lsj.map(x => `<div class="lsj">${x[1]}</div>`).join('')}</details>`;
    }
    $('#panelBody').innerHTML = h;
  }

  // ---------- Tabs ----------
  let currentTab = 'analyze';
  function showTab(name) {
    currentTab = name;
    $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    $$('.tab').forEach(s => s.classList.toggle('active', s.id === 'tab-' + name));
    store.set('tab', name);
    updateReadingMode();
    if (name === 'dict') initDict();
    if (name === 'gemoll') initGemoll();
    if (name === 'texts') initLibrary();
    if (name === 'vocab') renderVocab();
  }
  $$('.tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

  // Theme
  function applyTheme(t) { if (t) document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme; }
  applyTheme(store.get('theme', null));
  $('#themeBtn').onclick = () => {
    const dark = document.documentElement.dataset.theme ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    const t = dark ? 'light' : 'dark';
    applyTheme(t); store.set('theme', t);
  };

  // ---------- Tab: Bestimmen ----------
  const aInput = $('#analyzeInput');
  function updatePreview() {
    const v = aInput.value.trim();
    const mode = $('#inputMode').value;
    if (!v || !Greek.hasLatin(v)) { $('#inputPreview').textContent = ''; return; }
    const words = v.split(/\s+/).map(w => {
      const p = parseInput(w, mode);
      return p.greek || p.norms.slice(0, 3).join(' / ') + (p.norms.length > 3 ? ' …' : '');
    });
    $('#inputPreview').textContent = '→ ' + words.join('  ');
  }
  aInput.addEventListener('input', updatePreview);
  $('#inputMode').addEventListener('change', updatePreview);

  async function runAnalyze(text) {
    // bei lateinischer Eingabe (Beta-Code) keine Klammern/Zeichen als Trenner verwenden
    const splitter = Greek.hasLatin(text) ? /[\s,.;·:!?"“”]+/ : /[\s,.;·:!?()\[\]«»"“”]+/;
    const words = text.split(splitter).filter(Boolean).slice(0, 60);
    const chips = $('#analyzeWords');
    chips.innerHTML = words.length > 1 ? words.map((w, i) => `<button data-i="${i}">${esc(w)}</button>`).join('') : '';
    const out = $('#analyzeResult');
    const show = async i => {
      $$('#analyzeWords button').forEach(b => b.classList.toggle('active', +b.dataset.i === i));
      out.innerHTML = '<div class="loading">bestimme …</div>';
      const res = await analyze(words[i], null, $('#inputMode').value);
      out.innerHTML = `<div class="card">${resultHtml(res)}</div>`;
    };
    chips.onclick = e => { const b = e.target.closest('button'); if (b) show(+b.dataset.i); };
    if (words.length) show(0); else out.innerHTML = '';
    store.set('lastAnalyze', text);
  }
  $('#analyzeForm').onsubmit = e => { e.preventDefault(); runAnalyze(aInput.value); };
  $$('[data-ex]').forEach(a => a.onclick = e => { e.preventDefault(); aInput.value = a.dataset.ex; updatePreview(); runAnalyze(a.dataset.ex); });

  // ---------- Tab: Wörterbuch ----------
  const LETTERS = 'αβγδεζηθικλμνξοπρστυφχψω'.split('');
  const dict = { init: false, rows: [], shown: 0, letter: null };
  const dictNormCache = new Map();
  async function loadLetter(ch) {
    const k = Greek.fileKey(ch);
    const rows = (await GST.load('dict/' + k)) || [];
    if (!dictNormCache.has(k)) dictNormCache.set(k, rows.map(r => Greek.norm(r[0])));
    return { rows, norms: dictNormCache.get(k) };
  }
  function initDict() {
    if (dict.init) return;
    dict.init = true;
    $('#letters').innerHTML = LETTERS.map(l => `<button data-l="${l}">${l.toUpperCase()}</button>`).join('');
    $('#letters').onclick = e => { const b = e.target.closest('button'); if (b) { $('#dictInput').value = ''; showLetter(b.dataset.l); } };
    $('#dictDeOnly').onchange = $('#dictFreq').onchange = () => renderDictRows(dict.baseRows, dict.info);
    showLetter('α');
  }
  async function showLetter(l) {
    $$('#letters button').forEach(b => b.classList.toggle('active', b.dataset.l === l));
    $('#dictList').innerHTML = '<div class="loading">lädt …</div>';
    const { rows } = await loadLetter(l);
    renderDictRows(rows, `Buchstabe ${l.toUpperCase()}`);
  }
  function renderDictRows(rows, info) {
    dict.baseRows = rows; dict.info = info;
    let r = rows;
    if ($('#dictDeOnly').checked) r = r.filter(x => x[2]);
    if ($('#dictFreq').checked) r = r.slice().sort((a, b) => (b[3] || 0) - (a[3] || 0));
    dict.rows = r; dict.shown = 0;
    $('#dictInfo').textContent = `${info}: ${fmt(r.length)} Einträge`;
    $('#dictList').innerHTML = '';
    moreDictRows();
  }
  function moreDictRows() {
    const list = $('#dictList');
    const old = list.querySelector('.dict-more'); if (old) old.remove();
    const chunk = dict.rows.slice(dict.shown, dict.shown + 300);
    list.insertAdjacentHTML('beforeend', chunk.map(r => `<div class="dict-row" data-open="${esc(r[0])}">
      <span class="lemma">${esc(r[0])}</span><span class="gl">${r[2] ? '<span class="badge de">DE</span> ' : ''}${esc(r[1])}</span>
      <span class="fr">${r[3] ? fmt(r[3]) + '×' : ''}</span></div>`).join(''));
    dict.shown += chunk.length;
    if (!dict.rows.length) list.innerHTML = '<div class="empty">Keine Einträge gefunden.</div>';
    if (dict.shown < dict.rows.length) list.insertAdjacentHTML('beforeend', `<div class="dict-more"><button class="ghost">Weitere ${fmt(Math.min(300, dict.rows.length - dict.shown))} anzeigen</button></div>`);
  }
  $('#dictList').onclick = e => {
    if (e.target.closest('.dict-more')) { moreDictRows(); return; }
    const row = e.target.closest('[data-open]');
    if (row) {
      $$('.dict-row.active').forEach(x => x.classList.remove('active'));
      row.classList.add('active');
      showDictEntry(row.dataset.open);
    }
  };
  $('#dictForm').onsubmit = async e => {
    e.preventDefault();
    const q = $('#dictInput').value.trim();
    if (!q) return;
    $$('#letters button').forEach(b => b.classList.remove('active'));
    $('#dictList').innerHTML = '<div class="loading">suche …</div>';
    if ($('#dictMode').value === 'meaning') return searchMeaning(q);
    const inp = parseInput(q, 'auto');
    const res = [];
    const seen = new Set();
    for (const n of inp.norms) {
      if (!n) continue;
      const { rows, norms } = await loadLetter(n[0]);
      rows.forEach((r, i) => { if (norms[i].startsWith(n) && !seen.has(r[0])) { seen.add(r[0]); res.push(r); } });
    }
    // exakte Treffer nach vorn
    const ak = inp.greek ? Greek.accKey(inp.greek) : null;
    res.sort((a, b) => ((ak && Greek.accKey(b[0]) === ak) | 0) - ((ak && Greek.accKey(a[0]) === ak) | 0) ||
      (Greek.norm(a[0]).length - Greek.norm(b[0]).length) || (b[3] || 0) - (a[3] || 0));
    renderDictRows(res, `„${inp.display}“`);
  };

  let lexAll = null;
  async function searchMeaning(q) {
    if (!lexAll) {
      const stats = await GST.load('stats');
      const keys = (stats && stats.lexKeys) || [];
      let done = 0;
      const shards = await Promise.all(keys.map(k => GST.load('lex/' + k).then(s => {
        done++; if (done % 40 === 0) $('#dictList').innerHTML = `<div class="loading">Bedeutungen werden geladen … ${Math.round(done / keys.length * 100)} %</div>`;
        return s;
      })));
      lexAll = [];
      shards.forEach(sh => { if (sh) for (const k in sh) sh[k].forEach(e => lexAll.push(e)); });
    }
    const ql = q.toLowerCase();
    const wordRe = new RegExp('(^|[^\\p{L}])' + ql.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^\\p{L}])', 'iu');
    const hits = [];
    // Bewertung: exakte Bedeutung > Treffer in der ersten Bedeutung > Wort irgendwo > Teilstring
    const scoreList = (list, base) => {
      if (!list || !list.length) return 0;
      const parts = list.map(g => g.toLowerCase().split(/[;,:]\s*/).map(x => x.trim()));
      if (parts.some(p => p.includes(ql))) return base + 4;
      if (wordRe.test(list[0])) return base + 3;
      if (list.some(g => wordRe.test(g))) return base + 2;
      if (list.some(g => g.toLowerCase().includes(ql))) return base + 1;
      return 0;
    };
    for (const e of lexAll) {
      const score = scoreList(e.de, 30) || scoreList(e.ps ? e.ps.split(/;\s*/) : null, 20) || scoreList(e.en, 10) || (e.s && wordRe.test(e.s) ? 1 : 0);
      if (score) hits.push([e, score]);
    }
    hits.sort((a, b) => b[1] - a[1] || (b[0].f || 0) - (a[0].f || 0));
    const rows = hits.slice(0, 2000).map(([e]) => [e.l, (e.de && e.de[0]) || e.ps || (e.en && e.en[0]) || e.s || '', (e.de || e.ps) ? 1 : 0, e.f || 0]);
    renderDictRows(rows, `Bedeutung „${q}“`);
  }

  // ---------- Tab: Gemoll (Scan 1908) ----------
  const gm = { res: null, mode: 'crop', leaf: null, zoom: store.get('gemollZoom', 1), init: false };
  const GM_MARGIN = 36;   // Rand über/unter dem Eintrag (Bildpixel)
  const colName = c => c === 0 ? 'linke Spalte' : 'rechte Spalte';
  const pageImg = leaf => `data/gemoll/pages/${String(leaf).padStart(4, '0')}.webp`;

  // Eingabe (Griechisch, Beta-Code, Umschrift) -> bester Gemoll-Treffer
  async function gemollLookup(text) {
    const inp = parseInput(text, 'auto');
    if (inp.greek) return Gemoll.search(inp.greek);
    let best = null;
    for (const n of inp.norms.slice(0, 12)) {
      const r = await Gemoll.search(n);
      if (r && (!best || r.score > best.score)) best = r;
    }
    return best;
  }

  async function openGemoll(lemma) {
    closePanel();
    showTab('gemoll');
    $('#gemollInput').value = lemma;
    await runGemoll(lemma);
  }

  async function runGemoll(text) {
    text = (text || '').trim();
    if (!text) return;
    $('#gemollView').innerHTML = '<div class="loading">Gemoll wird durchsucht …</div>';
    try { await Gemoll.load(); }
    catch (e) {
      $('#gemollView').innerHTML = '<div class="empty">Die Gemoll-Daten fehlen (data/gemoll). Bitte build\\build_gemoll.ps1 ausführen.</div>';
      return;
    }
    const r = await gemollLookup(text);
    if (!r) { $('#gemollView').innerHTML = '<div class="empty">Bitte ein griechisches Wort eingeben.</div>'; return; }
    const inp = parseInput(text, 'auto');
    r.input = inp.greek || text;
    showGemollResult(r, r.sure ? 'crop' : 'page');
    store.set('gemollLast', text);
  }

  function showGemollResult(r, mode) {
    gm.res = r; gm.mode = mode; gm.leaf = r.leaf;
    renderGemoll(true);
  }

  // Anzeigebreite: Ausschnitt ~1,25-fach (Spalte ≈ 600 px im Bild), ganze Seite bis 1000 px – jeweils × Zoom
  function gmScale(baseWidth, maxW) {
    const avail = Math.max(280, $('#gemollView').clientWidth - 4);
    return Math.min(avail, maxW) / baseWidth * gm.zoom;
  }

  function renderGemoll(scrollToHit) {
    const r = gm.res; if (!r) return;
    const info = Gemoll.pageInfo(gm.leaf);
    $('#gemollBar').hidden = false;
    document.querySelectorAll('#gemollMode button').forEach(b => b.classList.toggle('on', b.dataset.mode === gm.mode));
    $('#gemollZoom').textContent = Math.round(gm.zoom * 100) + ' %';
    $('#gemollPrev').disabled = gm.leaf <= Gemoll.firstLeaf();
    $('#gemollNext').disabled = gm.leaf >= Gemoll.lastLeaf();
    const label = r.entry ? r.entry.label : '';
    const word = esc(r.sure ? (label || r.input || r.query) : (r.input || r.query));
    const tag = r.sure ? '<span class="tag sure">Eintrag gefunden</span>' : '<span class="tag guess">vermutete Stelle</span>';
    $('#gemollInfo').innerHTML = gm.leaf === r.leaf
      ? `<b>${word}</b> · Gemoll S. ${esc(r.page)}, ${colName(r.col)}${tag}`
      : r.parts.some(p => p.leaf === gm.leaf)
        ? `Gemoll S. ${esc(info.page)} · <b>${word}</b> (Fortsetzung)${tag}`
        : `Gemoll S. ${esc(info.page)}`;

    // Alternativen bei unsicherer Zuordnung
    const alt = $('#gemollAlt');
    if (!r.sure && r.candidates && r.candidates.length) {
      alt.hidden = false;
      alt.innerHTML = 'Andere mögliche Einträge: ' + r.candidates.map(c => `<button data-gm-ci="${c.ci}" data-gm-ei="${c.ei}" title="S. ${esc(c.page)}">${esc(c.label)}</button>`).join('');
    } else alt.hidden = true;

    const view = $('#gemollView');
    let h = '';
    if (!r.sure && gm.mode === 'page' && gm.leaf === r.leaf)
      h += `<div class="gm-note">Kein eindeutiger Treffer für „${esc(r.input || r.query)}“ – gezeigt wird die alphabetisch passende Stelle (orange markiert). Das gesuchte Wort steht dort oder in einem benachbarten Eintrag.</div>`;
    if (gm.mode === 'crop') {
      r.parts.forEach((p, i) => {
        const pinfo = Gemoll.pageInfo(p.leaf);
        const y0 = Math.max(0, p.y0 - GM_MARGIN), y1 = Math.min(pinfo.h, p.y1 + GM_MARGIN);
        const w = p.x1 - p.x0 + 20, k = gmScale(w, 760);
        h += `<div class="gm-cap">${i === 0 ? '' : 'Fortsetzung: '}S. ${esc(pinfo.page)}, ${colName(p.col)}</div>
          <div class="gm-part" style="width:${Math.round(w * k)}px;height:${Math.round((y1 - y0) * k)}px">
            <img src="${pageImg(p.leaf)}" alt="Gemoll S. ${esc(pinfo.page)}" style="width:${Math.round(1400 * k)}px;left:${Math.round(-(p.x0 - 10) * k)}px;top:${Math.round(-y0 * k)}px">
            <div class="gm-hl${r.sure ? '' : ' guess'}" style="top:${Math.round((p.y0 - y0) * k)}px;height:${Math.round((p.y1 - p.y0) * k)}px"></div>
          </div>`;
      });
    } else {
      const k = gmScale(1400, 1000);
      const hl = r.parts.filter(p => p.leaf === gm.leaf);
      h += `<div class="gm-page" id="gmPage" style="width:${Math.round(1400 * k)}px;height:${Math.round(info.h * k)}px">
        <img src="${pageImg(gm.leaf)}" alt="Gemoll S. ${esc(info.page)}" style="width:${Math.round(1400 * k)}px">
        ${hl.map((p, i) => `<div class="gm-hl${r.sure ? '' : ' guess'}" ${i === 0 ? 'id="gmHit"' : ''} style="left:${Math.round(p.x0 * k)}px;right:auto;width:${Math.round((p.x1 - p.x0) * k)}px;top:${Math.round(p.y0 * k)}px;height:${Math.round((p.y1 - p.y0) * k)}px"></div>`).join('')}
        ${!r.sure && hl.length && r.entry ? `<div class="gm-mark" style="top:${Math.round(r.entry.y * k)}px;left:${Math.round(hl[0].x0 * k)}px">vermutete Stelle</div>` : ''}
      </div>`;
    }
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1')
      h += `<div class="gm-dev"><a href="gemoll-eintraege.html#blatt=${gm.leaf}" target="_blank">Zuordnung auf dieser Seite korrigieren ↗</a></div>`;
    view.innerHTML = h;
    view.querySelectorAll('img').forEach(img => img.addEventListener('error', () => {
      img.closest('.gm-part, .gm-page').outerHTML = '<div class="empty">Seitenbild nicht verfügbar – offline? Im Dialog ⤓ das Paket „Gemoll-Scans“ laden.</div>';
    }));
    if (scrollToHit) {
      const hit = document.getElementById('gmHit');
      if (hit) setTimeout(() => hit.scrollIntoView({ block: 'center', behavior: 'smooth' }), 60);
      else $('#main').scrollTop = 0;
    }
  }

  function initGemoll() {
    if (gm.init) return;
    gm.init = true;
    $('#gemollForm').onsubmit = e => { e.preventDefault(); runGemoll($('#gemollInput').value); };
    $('#gemollMode').onclick = e => {
      const b = e.target.closest('button'); if (!b || !gm.res) return;
      gm.mode = b.dataset.mode;
      if (gm.mode === 'crop') gm.leaf = gm.res.leaf;
      renderGemoll(true);
    };
    const turn = d => {
      if (!gm.res) return;
      gm.leaf = Math.min(Gemoll.lastLeaf(), Math.max(Gemoll.firstLeaf(), gm.leaf + d));
      gm.mode = 'page'; renderGemoll(false); $('#main').scrollTop = 0;
    };
    $('#gemollPrev').onclick = () => turn(-1);
    $('#gemollNext').onclick = () => turn(1);
    const zoom = f => { gm.zoom = Math.min(3, Math.max(0.5, gm.zoom * f)); store.set('gemollZoom', gm.zoom); renderGemoll(false); };
    $('#gemollZoomIn').onclick = () => zoom(1.25);
    $('#gemollZoomOut').onclick = () => zoom(0.8);
    $('#gemollAlt').onclick = e => {
      const b = e.target.closest('[data-gm-ci]'); if (!b) return;
      showGemollResult(Gemoll.at(+b.dataset.gmCi, +b.dataset.gmEi), 'crop');
    };
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (currentTab === 'gemoll') renderGemoll(false); }, 200); });
    const last = store.get('gemollLast', '');
    if (last && !gm.res) { $('#gemollInput').value = last; runGemoll(last); }
  }

  // ---------- Tab: Texte ----------
  const lib = { init: false, index: null, cat: 'Alle' };
  async function initLibrary() {
    if (lib.init) return;
    lib.init = true;
    $('#workList').innerHTML = '<div class="loading">Bibliothek wird geladen …</div>';
    lib.index = await GST.load('texts/index', 'texts');
    if (!lib.index) { $('#workList').innerHTML = '<div class="empty">Keine Texte gefunden – bitte build.ps1 ausführen.</div>'; return; }
    $('#libFilter').oninput = renderLibrary;
    $('#libTbOnly').onchange = renderLibrary;
    $('#catList').onclick = e => { const b = e.target.closest('button'); if (b) { lib.cat = b.dataset.cat; renderLibrary(); $('#main').scrollTop = 0; } };
    $('#workList').onclick = e => { const w = e.target.closest('[data-work]'); if (w) openText(w.dataset.work); };
    renderLibrary();
    const last = store.get('lastText', null);
    if (last && store.get('readerOpen', false)) openText(last.id, last.page);
  }
  function filteredWorks() {
    const f = $('#libFilter').value.trim().toLowerCase();
    const tbOnly = $('#libTbOnly').checked;
    return lib.index.works.filter(w => (!tbOnly || w.tb) &&
      (!f || [w.a, w.ao, w.t, w.to, w.tlg].some(x => (x || '').toLowerCase().includes(f))));
  }
  function renderLibrary() {
    const works = filteredWorks();
    const counts = {};
    works.forEach(w => { counts[w.c] = (counts[w.c] || 0) + 1; });
    const cats = ['Alle'].concat(lib.index.cats.filter(c => counts[c]));
    if (!cats.includes(lib.cat)) lib.cat = 'Alle';
    $('#catList').innerHTML = cats.map(c => `<button data-cat="${esc(c)}" class="${c === lib.cat ? 'active' : ''}"><span>${esc(c)}</span><span class="n">${c === 'Alle' ? works.length : counts[c]}</span></button>`).join('');
    const shown = lib.cat === 'Alle' ? works : works.filter(w => w.c === lib.cat);
    let h = '';
    let cat = null, author = null;
    for (const w of shown) {
      if (w.c !== cat) {
        if (author) h += '</div></div>';
        author = null; cat = w.c;
        h += `<h2 class="cat-title">${esc(cat)}</h2>`;
      }
      if (w.a !== author) {
        if (author) h += '</div></div>';
        author = w.a;
        h += `<div class="author"><h3>${esc(w.a)}${w.ao && w.ao !== w.a ? `<small>${esc(w.ao)}</small>` : ''}</h3><div class="works">`;
      }
      h += `<button class="work" data-work="${esc(w.id)}"><b>${esc(w.t)}</b><span>${w.to && w.to !== w.t ? esc(w.to) + ' · ' : ''}${fmt(w.w)} Wörter${w.tb ? ` · <span class="tb" title="Jedes Wort ist von Hand bestimmt (${esc(w.src || 'Treebank')})">annotiert</span>` : ''}${w.src && !/^Perseus/.test(w.src) ? ' · ' + esc(w.src) : ''}</span></button>`;
    }
    if (author) h += '</div></div>';
    $('#workList').innerHTML = h || '<div class="empty">Keine Werke gefunden.</div>';
  }

  // Leser
  const reader = { data: null, pages: [], page: 0, tokens: [], meta: null };
  const MIN_PAGE = 1200, MAX_PAGE = 7000;

  function countWords(s) { return (s.match(/\S+/g) || []).length; }

  function buildUnits(data) {
    const units = [];
    if (data.tb) {
      for (const [ref, toks] of data.s) units.push({ ref, top: ref.split('.')[0], label: ref, toks, words: toks.filter(t => Array.isArray(t)).length });
    } else {
      for (const [ref, blocks] of data.s) {
        for (const b of blocks) {
          const label = b[0] === 'l' ? (ref ? ref + '.' : '') + b[1] : ref;
          const words = b[0] === 'l' ? countWords(b[2]) : b[0] === 'p' ? countWords(b[1]) : 0;
          units.push({ ref, top: ref.split('.')[0], label, block: b, words });
        }
      }
    }
    return units;
  }
  function paginate(units) {
    const pages = [];
    let cur = null;
    for (const u of units) {
      const last = cur && cur.units[cur.units.length - 1];
      const afterSpeaker = last && last.block && last.block[0] === 's';
      if (!cur || (!afterSpeaker && (cur.words >= MAX_PAGE || (u.top !== cur.top && cur.words >= MIN_PAGE)))) {
        cur = { units: [], words: 0, top: u.top };
        pages.push(cur);
      }
      cur.units.push(u); cur.words += u.words; cur.top = u.top;
    }
    pages.forEach(p => {
      const labs = p.units.map(u => u.label).filter(Boolean);
      const a = labs[0] || '', b = labs[labs.length - 1] || '';
      p.label = a === b ? (a || 'Text') : `${a} – ${b}`;
    });
    return pages;
  }

  async function openText(id, page) {
    const meta = lib.index && lib.index.works.find(w => w.id === id);
    if (!meta) return;
    $('#library').hidden = true;
    $('#reader').hidden = false;
    updateReadingMode();
    $('#rTitle').textContent = meta.t;
    $('#rAuthor').textContent = meta.a + (meta.to && meta.to !== meta.t ? ' · ' + meta.to : '');
    $('#rText').innerHTML = '<div class="loading">Text wird geladen …</div>';
    $('#rNote').textContent = '';
    if (reader.meta && reader.meta.id !== id) GST.cache.delete('text/' + reader.meta.id);
    const data = await GST.load((meta.dir || 'texts') + '/' + id, 'text/' + id);
    if (!data) { $('#rText').innerHTML = '<div class="empty">Text konnte nicht geladen werden.</div>'; return; }
    reader.data = data; reader.meta = meta;
    reader.pages = paginate(buildUnits(data));
    $('#pageSelect').innerHTML = reader.pages.map((p, i) => `<option value="${i}">${esc(p.label)}</option>`).join('');
    $('#rNote').innerHTML = (data.tb
      ? `Annotierter Text (${esc({ 'Perseus-Treebank': 'Perseus Ancient Greek Dependency Treebank', 'Gorman-Treebank': 'Gorman Trees, V. Gorman', 'SBLGNT': 'SBL Greek New Testament mit MorphGNT' }[meta.src] || meta.src || 'Treebank')}): Jedes Wort ist von Hand bestimmt – beim Klick erscheint die <b>kontextgenaue</b> Bestimmung.`
      : `Text aus ${esc(meta.src === 'First1KGreek' ? 'First1KGreek (Open Greek and Latin)' : 'Perseus canonical-greekLit')}. Beim Klick werden alle möglichen Bestimmungen der Wortform angezeigt.`) +
      ` · ${reader.pages.length} Abschnitt${reader.pages.length > 1 ? 'e' : ''} · ${fmt(meta.w)} Wörter`;
    store.set('readerOpen', true);
    showPage(Math.min(page || 0, reader.pages.length - 1));
  }

  function tokHtml(toks, startIdx) {
    let h = '', prev = null;
    toks.forEach((t, i) => {
      const s = Array.isArray(t) ? t[0] : t;
      const noSpaceBefore = /^[,.·;:!?)\]»’᾽]/.test(s) || prev === null || /[(\[«]$/.test(prev);
      if (!noSpaceBefore) h += ' ';
      if (Array.isArray(t)) { reader.tokens.push(t); h += `<span class="w" data-t="${reader.tokens.length - 1}">${esc(s)}</span>`; }
      else h += esc(s);
      prev = s;
    });
    return h;
  }
  const WORD_RE = /([\p{L}\p{M}᾽᾿’']+)/u;
  function textHtml(s) {
    return s.split(/\u0001([^\u0002]*)\u0002/).map((part, i) => {
      if (i % 2 === 1) return `<span class="ref">${esc(part)}</span>`;
      return part.split(WORD_RE).map((w, j) => (j % 2 === 1 && Greek.isGreek(w)) ? `<span class="w">${esc(w)}</span>` : esc(w)).join('');
    }).join('');
  }

  function showPage(i) {
    reader.page = i;
    reader.tokens = [];
    closePanel();
    const p = reader.pages[i];
    const verse = !!reader.data.v;
    let h = '';
    if (reader.data.tb) {
      if (verse) {
        p.units.forEach((u, k) => {
          const n = u.ref.split('.').pop();
          const show = k === 0 || /^\d+$/.test(n) && +n % 5 === 0;
          h += `<div class="line"><span class="ln">${show ? esc(u.ref) : ''}</span><span>${tokHtml(u.toks)}</span></div>`;
        });
      } else {
        let para = null;
        p.units.forEach(u => {
          const key = u.ref.split('.').slice(0, 2).join('.');
          if (key !== para) { if (para !== null) h += '</p>'; h += '<p>'; para = key; }
          h += `<span class="ref">${esc(u.ref)}</span>${tokHtml(u.toks)} `;
        });
        if (para !== null) h += '</p>';
      }
    } else {
      let lastRef = null;
      p.units.forEach((u, k) => {
        const b = u.block;
        if (b[0] === 'p' && u.ref !== lastRef && u.ref) h += `<span class="secref">${esc(u.ref)}</span>`;
        lastRef = u.ref;
        if (b[0] === 'l') {
          const n = b[1];
          const show = k === 0 || (/^\d+$/.test(n) && +n % 5 === 0);
          h += `<div class="line"><span class="ln">${show ? esc(n) : ''}</span><span>${textHtml(b[2])}</span></div>`;
        } else if (b[0] === 'p') h += `<p>${textHtml(b[1])}</p>`;
        else if (b[0] === 's') h += `<div class="spk">${esc(b[1])}</div>`;
        else if (b[0] === 'h') h += `<h3>${esc(b[1])}</h3>`;
      });
    }
    $('#rText').innerHTML = h;
    $('#pageSelect').value = String(i);
    ['#prevPage', '#prevPage2'].forEach(s => $(s).disabled = i === 0);
    ['#nextPage', '#nextPage2'].forEach(s => $(s).disabled = i >= reader.pages.length - 1);
    $('#main').scrollTop = 0;
    store.set('lastText', { id: reader.meta.id, page: i });
  }

  $('#pageSelect').onchange = e => showPage(+e.target.value);
  ['#prevPage', '#prevPage2'].forEach(s => $(s).onclick = () => reader.page > 0 && showPage(reader.page - 1));
  ['#nextPage', '#nextPage2'].forEach(s => $(s).onclick = () => reader.page < reader.pages.length - 1 && showPage(reader.page + 1));
  $('#backToLib').onclick = () => { $('#reader').hidden = true; $('#library').hidden = false; closePanel(); store.set('readerOpen', false); updateReadingMode(); };
  let fontSize = store.get('fontSize', 21);
  const applyFont = () => document.documentElement.style.setProperty('--reader-size', fontSize + 'px');
  applyFont();
  $('#fontPlus').onclick = () => { fontSize = Math.min(34, fontSize + 1); applyFont(); store.set('fontSize', fontSize); };
  $('#fontMinus').onclick = () => { fontSize = Math.max(14, fontSize - 1); applyFont(); store.set('fontSize', fontSize); };

  // Wort im Text angeklickt
  let clickSeq = 0;
  async function selectWord(el) {
    $$('.w.sel, .w.same').forEach(w => w.classList.remove('sel', 'same'));
    el.classList.add('sel');
    // Wort sichtbar halten (auch wenn die Leiste unten den Text teilweise verdeckt)
    const r = el.getBoundingClientRect();
    const panelTop = window.innerWidth <= 1024 ? window.innerHeight * 0.45 : window.innerHeight;
    if (r.top < 90 || r.bottom > panelTop - 20) el.scrollIntoView({ block: 'center' });
    const seq = ++clickSeq;
    let word, ctx = null;
    if (el.dataset.t != null) {
      const t = reader.tokens[+el.dataset.t];
      word = t[0]; ctx = { form: t[0], lemma: t[1], tag: t[2] };
      // gleiche Lemmata auf der Seite hervorheben
      $$('#rText .w[data-t]').forEach(w => { if (w !== el && reader.tokens[+w.dataset.t][1] === t[1]) w.classList.add('same'); });
    } else {
      word = el.textContent;
      const n = Greek.norm(word);
      $$('#rText .w').forEach(w => { if (w !== el && Greek.norm(w.textContent) === n) w.classList.add('same'); });
    }
    openPanel('Bestimmung', '<div class="loading">bestimme …</div>');
    const res = await analyze(word, ctx);
    if (seq !== clickSeq) return;
    $('#panelBody').innerHTML = resultHtml(res);
  }
  $('#rText').onclick = e => { const w = e.target.closest('.w'); if (w) selectWord(w); };

  function moveWord(dir) {
    const all = $$('#rText .w');
    const cur = all.findIndex(w => w.classList.contains('sel'));
    if (cur < 0) return false;
    const next = all[cur + dir];
    if (next) selectWord(next);
    return !!next;
  }
  function updateReadingMode() {
    document.body.classList.toggle('reading', currentTab === 'texts' && !$('#reader').hidden);
  }
  document.addEventListener('keydown', e => {
    if (e.target.matches('input, select, textarea')) return;
    if (e.key === 'Escape') closePanel();
    if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && currentTab === 'texts' && !$('#reader').hidden) {
      if (moveWord(e.key === 'ArrowRight' ? 1 : -1)) e.preventDefault();
    }
  });
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-wnav]');
    if (b) moveWord(+b.dataset.wnav);
  });
  $('#panelGrip').onclick = () => document.body.classList.toggle('panel-tall');
  // Wischen nach unten auf der Leiste schließt sie (iPad hochkant)
  (() => {
    let y0 = null;
    const head = $('#panel');
    head.addEventListener('touchstart', e => { if (e.target.closest('.panel-head, .grip')) y0 = e.touches[0].clientY; }, { passive: true });
    head.addEventListener('touchend', e => {
      if (y0 == null) return;
      const dy = e.changedTouches[0].clientY - y0; y0 = null;
      if (dy > 60) { if (document.body.classList.contains('panel-tall')) document.body.classList.remove('panel-tall'); else closePanel(); }
      else if (dy < -60) document.body.classList.add('panel-tall');
    }, { passive: true });
  })();

  // ---------- Tab: Merkliste ----------
  function renderVocab() {
    const l = vocab.list;
    $('#vocabList').innerHTML = l.length ? l.map(v => `<div class="dict-row" data-open="${esc(v.l)}">
      <span class="lemma">${esc(v.l)}</span><span class="gl">${esc(v.g || '')}</span>
      <span class="fr"><button class="ghost" data-remove="${esc(v.l)}" title="Entfernen">✕</button></span></div>`).join('')
      : '<div class="empty">Noch keine Wörter gemerkt.</div>';
  }
  $('#vocabList').onclick = e => {
    const rm = e.target.closest('[data-remove]');
    if (rm) { e.stopPropagation(); vocab.toggle(rm.dataset.remove); renderVocab(); return; }
    const row = e.target.closest('[data-open]');
    if (row) showDictEntry(row.dataset.open);
  };
  $('#vocabExport').onclick = () => {
    const txt = vocab.list.map(v => `${v.l}\t${v.p || ''}\t${v.g || ''}`).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain;charset=utf-8' }));
    a.download = 'merkliste.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  $('#vocabClear').onclick = () => { if (confirm('Merkliste wirklich leeren?')) { vocab.list = []; store.set('vocab', []); updateVocabCount(); renderVocab(); } };

  // ---------- Offline (Service Worker + Datenpakete) ----------
  const offline = { manifest: null, busy: false };
  const PACKS = [
    { id: 'lex', name: 'Bestimmung & Wörterbuch', desc: 'Formen, Bedeutungen, Pape, LSJ, Formentabellen', test: p => !/^data\/texts2?\//.test(p) && !p.startsWith('data/gemoll/pages/') },
    { id: 'texts', name: 'Texte: Perseus & annotierte Texte', desc: 'klassische Literatur, Treebanks, NT', test: p => p.startsWith('data/texts/') },
    { id: 'texts2', name: 'Texte: First1KGreek (optional)', desc: 'Kirchenväter, Kommentatoren, Fachliteratur', test: p => p.startsWith('data/texts2/') },
    { id: 'gemoll', name: 'Gemoll-Scans (optional)', desc: '819 Seitenbilder des Gemoll 1908', test: p => p.startsWith('data/gemoll/pages/') }
  ];
  const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const mb = n => (n / 1048576).toLocaleString('de-DE', { maximumFractionDigits: 0 }) + ' MB';

  async function initServiceWorker() {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
    try {
      offline.manifest = await (await fetch('data/manifest.json', { cache: 'no-cache' })).json();
      await navigator.serviceWorker.register('sw.js?v=' + offline.manifest.version);
    } catch (e) { console.warn('Service Worker nicht verfügbar', e); }
  }

  async function cachedSet() {
    const c = await caches.open('gst-data-' + offline.manifest.version);
    return new Set((await c.keys()).map(r => new URL(r.url).pathname.replace(/^.*?\/data\//, 'data/')));
  }

  async function renderOffline() {
    const intro = $('#offlineIntro'), packs = $('#offlinePacks');
    if (!('serviceWorker' in navigator) || location.protocol === 'file:' || !offline.manifest) {
      intro.textContent = 'Offline-Speicherung ist nur verfügbar, wenn die App über eine Web-Adresse (https) geöffnet wird.';
      packs.innerHTML = ''; return;
    }
    intro.innerHTML = (isStandalone() ? '' : '<b>Tipp fürs iPad:</b> Zuerst in Safari über <b>Teilen → Zum Home-Bildschirm</b> installieren und die Daten dann <i>in der installierten App</i> herunterladen – Safari und die Home-Bildschirm-App haben getrennte Speicher.<br><br>') +
      'Nachgeschlagene Wörter und geöffnete Texte werden automatisch gespeichert. Hier kannst du alles auf einmal laden, um die App komplett ohne Internet zu nutzen.';
    const have = await cachedSet();
    packs.innerHTML = PACKS.map(p => {
      const files = offline.manifest.files.filter(f => p.test(f[0]));
      const total = files.reduce((s, f) => s + f[1], 0);
      const done = files.filter(f => have.has(f[0]));
      const doneSize = done.reduce((s, f) => s + f[1], 0);
      const complete = done.length === files.length;
      return `<div class="pack" data-pack="${p.id}"><div class="pack-top"><div><b>${p.name}</b>
        <small>${p.desc} · ${mb(total)} · ${complete ? '✓ vollständig offline' : `${fmt(done.length)} von ${fmt(files.length)} Dateien gespeichert`}</small></div>
        ${complete ? '' : `<button class="primary" data-dl="${p.id}" ${offline.busy ? 'disabled' : ''}>Herunterladen</button>`}</div>
        <div class="bar"><i style="width:${total ? doneSize / total * 100 : 0}%"></i></div></div>`;
    }).join('');
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      const persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
      $('#offlineStorage').textContent = `Belegt: ${mb(est.usage || 0)} von verfügbar ${mb(est.quota || 0)}` + (persisted ? ' · dauerhaft gespeichert' : '');
    }
  }

  async function downloadPack(id) {
    if (offline.busy) return;
    offline.busy = true;
    const pack = PACKS.find(p => p.id === id);
    if (navigator.storage && navigator.storage.persist) { try { await navigator.storage.persist(); } catch (e) { /* optional */ } }
    const cache = await caches.open('gst-data-' + offline.manifest.version);
    const have = await cachedSet();
    const files = offline.manifest.files.filter(f => pack.test(f[0]));
    const todo = files.filter(f => !have.has(f[0]));
    const total = files.reduce((s, f) => s + f[1], 0);
    let done = files.filter(f => have.has(f[0])).reduce((s, f) => s + f[1], 0);
    const el = $(`[data-pack="${id}"]`);
    const btn = el.querySelector('button'); if (btn) { btn.disabled = true; btn.textContent = 'lädt …'; }
    let failed = 0, i = 0;
    const worker = async () => {
      while (i < todo.length) {
        const f = todo[i++];
        try { await cache.add(new Request(f[0], { cache: 'no-cache' })); done += f[1]; }
        catch (e) { failed++; }
        el.querySelector('.bar i').style.width = (done / total * 100) + '%';
        el.querySelector('small').textContent = `${pack.desc} · ${mb(done)} von ${mb(total)} geladen`;
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    offline.busy = false;
    await renderOffline();
    if (failed) alert(`${failed} Dateien konnten nicht geladen werden (Verbindung?). Einfach erneut auf „Herunterladen“ tippen.`);
  }

  $('#offlineBtn').onclick = () => { $('#offlineDlg').showModal(); renderOffline(); };
  $('#offlineDlg').addEventListener('click', e => {
    if (e.target.closest('[data-close]') || e.target === $('#offlineDlg')) $('#offlineDlg').close();
    const b = e.target.closest('[data-dl]');
    if (b) downloadPack(b.dataset.dl);
  });

  // ---------- Start ----------
  initServiceWorker();
  (async () => {
    updateVocabCount();
    const stats = await GST.load('stats');
    $('#stats').textContent = stats
      ? `${fmt(stats.lemmas)} Lemmata · ${fmt(stats.forms)} Formen · ${fmt(stats.texts)} Texte`
      : 'Daten fehlen – bitte build\\build.ps1 ausführen';
    const last = store.get('lastAnalyze', '');
    if (last) { aInput.value = last; updatePreview(); runAnalyze(last); }
    showTab(store.get('tab', 'analyze'));
  })();
})();
