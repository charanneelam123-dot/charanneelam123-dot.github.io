/* Ask my portfolio: retrieval only, over a/ask-index.json.
   Keyword search (BM25) works at once. When the reader focuses the box or taps a suggestion, a small
   sentence-embedding model (all-MiniLM-L6-v2, 8-bit) loads in the browser through Transformers.js and the
   search becomes hybrid: meaning (cosine similarity) plus keywords. Nothing is generated: every answer is a
   passage from facts.md and the site text, shown word for word. The question never leaves the device. */
(function (root) {
  'use strict';

  var MIN_SCORE = 2.2;     /* BM25: below this the best passage is not a real answer */
  var REL_CUT = 0.45;      /* BM25: extra passages must score at least this share of the best one */
  var MAX_HITS = 3;
  var K1 = 1.2, B = 0.75, SYN_W = 0.6;
  /* hybrid: cosine similarity is the main signal, BM25 (scaled 0..1 against the best passage) adds a little */
  var SEM_MIN = 0.45;      /* best similarity needed to answer when every word of the question is known */
  var SEM_STRICT = 0.57;   /* ...when the question has a word the notes never use (java, rust, bloomberg) */
  var SEM_FLOOR = 0.2;     /* a keyword match alone is not enough if the meaning is this far off ("what is 2+2") */
  var BM_W = 0.2;         /* weight of the keyword score in the fused score */
  var FUSE_GAP = 0.15;     /* extra passages must be within this of the best fused score */
  var SEM_EXTRA = 0.4;     /* and at least this similar on their own */
  var MAILTO = 'mailto:ncharan1199@gmail.com';

  /* ---------- pure search (also usable from node) ---------- */
  function stem(w) {
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  function words(text) {
    var out = [];
    String(text).toLowerCase().replace(/[‘’]/g, "'").replace(/[a-z0-9][a-z0-9.'\/-]*[a-z0-9]|[a-z0-9]/g, function (m) {
      m = m.replace(/'s$/, '');
      var parts = m.split(/[.'\/-]+/).filter(Boolean);
      if (parts.length > 1) { out.push(parts.join('')); }
      for (var i = 0; i < parts.length; i++) out.push(parts[i]);
      return m;
    });
    return out;
  }
  function tokens(text, stop) {
    var w = words(text), out = [];
    for (var i = 0; i < w.length; i++) if (!stop[w[i]]) out.push(stem(w[i]));
    return out;
  }

  function buildIndex(data) {
    var stop = {}, syn = {}, decline = {};
    var phrases = (data.declinePhrases || []).map(function (r) { return new RegExp(r, 'i'); });
    (data.stopwords || []).forEach(function (s) { stop[s] = 1; });
    (data.decline || []).forEach(function (s) { decline[stem(s)] = 1; });
    Object.keys(data.synonyms || {}).forEach(function (k) {
      syn[stem(k)] = data.synonyms[k].map(stem);
    });
    var docs = [], df = {}, total = 0;
    data.passages.forEach(function (p) {
      var t = tokens(p.text + ' ' + p.source + ' ' + (p.keywords || []).join(' '), stop);
      var tf = {};
      t.forEach(function (x) { tf[x] = (tf[x] || 0) + 1; });
      Object.keys(tf).forEach(function (x) { df[x] = (df[x] || 0) + 1; });
      docs.push({ p: p, tf: tf, len: t.length, vecs: null });
      total += t.length;
    });
    return { docs: docs, df: df, avg: total / Math.max(1, docs.length), n: docs.length, stop: stop, syn: syn, decline: decline, phrases: phrases, nvec: 0, model: null };
  }

  /* ask-vectors.json: { model, dim, passages: { id: [[384 numbers], ...] } }; view 0 is the passage text,
     the rest are retrieval questions written for that passage. Returns false if the file does not fit the index. */
  function attachVectors(idx, v) {
    if (!v || !v.passages) return false;
    var dim = v.dim || 384, n = 0, i;
    for (i = 0; i < idx.docs.length; i++) {
      var list = v.passages[idx.docs[i].p.id];
      if (!list || !list.length || list[0].length !== dim) return false;
    }
    idx.docs.forEach(function (d) {
      d.vecs = v.passages[d.p.id].map(function (a) { return Float32Array.from(a); });
      n += d.vecs.length;
    });
    idx.nvec = n;
    idx.dim = dim;
    idx.model = v.model || '';
    return true;
  }

  function expand(q, idx) {
    var base = tokens(q, idx.stop), w = {};
    base.forEach(function (t) { w[t] = 1; });
    base.forEach(function (t) {
      (idx.syn[t] || []).forEach(function (s) { if (!w[s]) w[s] = SYN_W; });
    });
    return w;
  }

  function known(idx, t) {
    if (idx.df[t]) return true;
    var s = idx.syn[t] || [];
    for (var i = 0; i < s.length; i++) if (idx.df[s[i]]) return true;
    return false;
  }

  function bm25(idx, qw) {
    var terms = Object.keys(qw);
    return idx.docs.map(function (d) {
      var s = 0;
      terms.forEach(function (t) {
        var f = d.tf[t];
        if (!f) return;
        var idf = Math.log(1 + (idx.n - idx.df[t] + 0.5) / (idx.df[t] + 0.5));
        s += qw[t] * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / idx.avg));
      });
      return s;
    });
  }

  function dot(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  /* qvec: optional normalized query embedding (384 numbers). Without it (model not ready, failed, or node
     tests of the keyword path) the search is BM25 only, exactly as before. */
  function search(idx, q, qvec) {
    var qw = expand(q, idx), terms = Object.keys(qw);
    var asked = tokens(q, idx.stop), unknown = 0, i;
    var semantic = !!(qvec && idx.nvec && qvec.length === idx.dim);
    var res = { ok: false, best: 0, hits: [], terms: terms, mode: semantic ? 'hybrid' : 'keyword', why: '', ranked: [], unknown: 0 };
    for (i = 0; i < idx.phrases.length; i++) if (idx.phrases[i].test(q)) { res.why = 'decline'; return res; }
    for (i = 0; i < asked.length; i++) {
      /* a topic the notes deliberately leave out */
      if (idx.decline[asked[i]]) { res.why = 'decline'; return res; }
      if (!known(idx, asked[i])) unknown++;
    }
    res.unknown = unknown;
    var kw = bm25(idx, qw), kwBest = Math.max.apply(null, kw.concat(0));
    /* half or more of the question is about words the notes never use */
    var kwUnknown = asked.length && unknown / asked.length >= 0.5;
    var kwOk = !kwUnknown && kwBest >= MIN_SCORE;

    if (!semantic) {
      if (kwUnknown) { res.why = 'unknown'; return res; }
      var scored = [];
      idx.docs.forEach(function (d, j) { if (kw[j] > 0) scored.push({ p: d.p, score: kw[j], bm: kw[j] }); });
      scored.sort(function (a, b) { return b.score - a.score; });
      res.best = kwBest;
      res.ranked = scored.slice(0, 5);
      if (kwBest < MIN_SCORE) { res.why = 'low'; return res; }
      res.ok = true;
      res.hits = scored.filter(function (h) { return h.score >= kwBest * REL_CUT; }).slice(0, MAX_HITS);
      return res;
    }

    /* hybrid: similarity of the question to each passage = its closest view; fused with BM25 */
    var all = idx.docs.map(function (d, j) {
      var sim = -1;
      for (var k = 0; k < d.vecs.length; k++) { var c = dot(qvec, d.vecs[k]); if (c > sim) sim = c; }
      var bmN = kwUnknown || !kwBest ? 0 : kw[j] / kwBest;
      return { p: d.p, sim: sim, bm: kw[j], score: sim + BM_W * bmN };
    });
    all.sort(function (a, b) { return b.score - a.score; });
    res.ranked = all.slice(0, 5);
    var topSim = Math.max.apply(null, all.map(function (h) { return h.sim; }));
    res.best = topSim;
    res.need = unknown ? SEM_STRICT : SEM_MIN;
    if (!(topSim >= res.need || (kwOk && topSim >= SEM_FLOOR))) { res.why = unknown ? 'unknown' : 'low'; return res; }
    var top = all[0].score;
    res.ok = true;
    res.hits = all.filter(function (h, j) {
      return j === 0 || (h.score >= top - FUSE_GAP && (h.sim >= SEM_EXTRA || h.bm >= kwBest * REL_CUT && kwOk));
    }).slice(0, MAX_HITS);
    return res;
  }

  var api = { buildIndex: buildIndex, attachVectors: attachVectors, search: search, tokens: tokens, MIN_SCORE: MIN_SCORE, SEM_MIN: SEM_MIN, SEM_STRICT: SEM_STRICT };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.AskPortfolio = api;

  /* ---------- UI ---------- */
  var doc = root.document;
  var me = doc.currentScript;
  var base = me && me.src ? me.src : root.location.href;
  var INDEX_URL = new URL('ask-index.json', base).href;
  var VECTORS_URL = new URL('ask-vectors.json', base).href;
  var SITE_ROOT = new URL('../', base).href;
  /* pinned build; the model files come from the Hugging Face hub and stay in the browser cache */
  var TJS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
  var MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
  var MODEL_MB = 23;
  var MODEL_BYTES = 23.7e6;  /* model_quantized.onnx + tokenizer + configs */
  var CHIPS = ['Has he built RAG systems?', 'What agent frameworks?', 'How does he evaluate LLMs?', 'Can he make things faster?'];

  var idxPromise = null, uid = 0;
  function loadIndex() {
    if (!idxPromise) {
      idxPromise = fetch(INDEX_URL, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(buildIndex);
      idxPromise.catch(function () { idxPromise = null; });
    }
    return idxPromise;
  }

  /* ---- the in-browser model: loaded once, only after the reader shows intent ---- */
  var ai = { state: 'idle', embed: null, promise: null, listeners: [], pct: 0 };
  function aiEmit() { ai.listeners.forEach(function (f) { f(ai); }); }
  function canRunModel() {
    if (typeof WebAssembly !== 'object' || typeof Promise !== 'function' || !root.fetch) return false;
    var c = root.navigator && root.navigator.connection;
    if (c && c.saveData) return false;
    return true;
  }
  /* import() kept out of the parse path so very old browsers still get keyword search */
  var dynImport = null;
  try { dynImport = new Function('u', 'return import(u)'); } catch (e) { dynImport = null; }

  function loadModel() {
    if (ai.promise) return ai.promise;
    if (!dynImport || !canRunModel()) {
      ai.state = 'off';
      aiEmit();
      ai.promise = Promise.reject(new Error('off'));
      ai.promise.catch(function () {});
      return ai.promise;
    }
    ai.state = 'loading';
    aiEmit();
    var files = {};
    var vecs = fetch(VECTORS_URL, { credentials: 'same-origin' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    var model = dynImport(TJS_URL).then(function (T) {
      T.env.allowLocalModels = false;
      return T.pipeline('feature-extraction', MODEL_ID, {
        dtype: 'q8',
        device: 'wasm',
        progress_callback: function (e) {
          if (!e || !e.file) return;
          if (e.status === 'progress' && e.total) files[e.file] = [e.loaded, e.total];
          else if (e.status === 'done' && files[e.file]) files[e.file][0] = files[e.file][1];
          else return;
          var l = 0, t = 0;
          Object.keys(files).forEach(function (k) { l += files[k][0]; t += files[k][1]; });
          /* files arrive one by one; measure against the known size so the number never jumps back */
          var pct = Math.min(100, Math.floor(l / Math.max(t, MODEL_BYTES) * 100));
          if (pct !== ai.pct) { ai.pct = pct; aiEmit(); }
        }
      });
    });
    ai.promise = Promise.all([model, vecs, loadIndex()]).then(function (r) {
      if (!attachVectors(r[2], r[1])) throw new Error('vectors do not match the index');
      ai.embed = function (q) {
        return r[0](q, { pooling: 'mean', normalize: true }).then(function (t) { return Array.prototype.slice.call(t.data); });
      };
      /* first inference compiles the graph; do it now so the reader's first question is quick */
      return ai.embed('warm up');
    }).then(function () {
      ai.state = 'ready';
      aiEmit();
    }, function (err) {
      ai.state = 'failed';
      ai.err = err;
      aiEmit();
      throw err;
    });
    ai.promise.catch(function () {});
    return ai.promise;
  }

  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  /* wrap words whose stem is a query term in <mark>; built with text nodes only */
  function highlight(node, text, idx, terms) {
    var set = {};
    terms.forEach(function (t) { set[t] = 1; });
    var re = /[A-Za-z0-9][A-Za-z0-9.\/-]*[A-Za-z0-9]|[A-Za-z0-9]/g, last = 0, m;
    while ((m = re.exec(text))) {
      var tk = tokens(m[0].replace(/\.$/, ''), idx.stop), hit = false;
      for (var i = 0; i < tk.length; i++) if (set[tk[i]]) { hit = true; break; }
      if (!hit) continue;
      node.appendChild(doc.createTextNode(text.slice(last, m.index)));
      node.appendChild(el('mark', 'ask-hit', m[0]));
      last = m.index + m[0].length;
    }
    node.appendChild(doc.createTextNode(text.slice(last)));
  }

  function mailtoHref() {
    var a = doc.querySelector('#contact a[href^="mailto:"]');
    return a ? a.getAttribute('href') : MAILTO;
  }

  function f2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

  /* "How this answer was found": the real pipeline for this query, with the real numbers */
  function explain(q, idx, res, info) {
    var det = el('details', 'ask-how');
    det.appendChild(el('summary', 'ask-how-sum', 'How this answer was found'));
    var steps = el('ol', 'ask-steps');
    function step(label, body) {
      var li = el('li', 'ask-step');
      li.appendChild(el('span', 'ask-step-k', label));
      if (typeof body === 'string') li.appendChild(el('span', 'ask-step-v', body));
      else li.appendChild(body);
      steps.appendChild(li);
      return li;
    }
    step('Your question', '"' + q + '"');
    var shownIds = {};
    res.hits.forEach(function (h) { shownIds[h.p.id] = 1; });

    if (res.mode === 'hybrid') {
      var nums = info.qvec.slice(0, 4).map(function (x) { return x.toFixed(3); }).join(', ');
      step('Embedded', 'into ' + info.qvec.length + ' numbers on your device in ' + Math.max(1, Math.round(info.ms)) + ' ms by ' + idx.model.split('/').pop() + ': [' + nums + ', ...]');
      step('Compared', 'with ' + idx.n + ' passages from his notes (' + idx.nvec + ' stored vectors: each passage plus a few example questions for it), by cosine similarity, plus a keyword score');
    } else {
      step('Keyword search', info.why || 'The AI model is not loaded, so this used BM25 keyword search over ' + idx.n + ' passages.');
    }

    var bars = el('ol', 'ask-bars');
    res.ranked.forEach(function (h) {
      var li = el('li', 'ask-bar' + (shownIds[h.p.id] ? ' is-shown' : ''));
      var name = el('span', 'ask-bar-name', h.p.source);
      var track = el('span', 'ask-bar-track');
      var fill = el('span', 'ask-bar-fill');
      var v = res.mode === 'hybrid' ? h.sim : h.score / (res.ranked[0].score || 1);
      fill.style.width = Math.max(2, Math.min(100, v * 100)).toFixed(1) + '%';
      track.appendChild(fill);
      var val = el('span', 'ask-bar-val', res.mode === 'hybrid' ? f2(h.sim) : f2(h.score));
      li.appendChild(name);
      li.appendChild(track);
      li.appendChild(val);
      bars.appendChild(li);
    });
    if (res.ranked.length) {
      var top = step(res.mode === 'hybrid' ? 'Top matches by meaning plus keywords (similarity, 0 to 1)' : 'Top matches, BM25 score', bars);
      top.classList.add('ask-step-bars');
    }

    if (res.ok) {
      step('Shown', res.hits.length + (res.hits.length === 1 ? ' passage' : ' passages') + ' (red), word for word, with sources. No text was generated.');
    } else if (res.why === 'decline') {
      step('Not answered', 'This topic is not in his notes on purpose, so nothing was searched.');
    } else if (res.mode === 'hybrid') {
      step('Not answered', 'Best similarity ' + f2(res.best) + ' is below the ' + f2(res.need) + ' needed' + (res.unknown ? ' when a word is not in his notes' : '') + ', so no passage is shown.');
    } else {
      step('Not answered', res.why === 'unknown' ? 'Most words in the question are not in his notes.' : 'Best keyword score ' + f2(res.best) + ' is below ' + f2(MIN_SCORE) + '.');
    }
    det.appendChild(steps);
    return det;
  }

  function mount(host) {
    if (host.getAttribute('data-ask-ready')) return;
    host.setAttribute('data-ask-ready', '1');
    var id = 'ask-q-' + (++uid);

    var wrap = el('div', 'ask-wrap');
    var form = el('form', 'ask-form');
    form.setAttribute('role', 'search');
    form.setAttribute('novalidate', '');
    var label = el('label', 'ask-label', 'Ask about his work');
    label.setAttribute('for', id);
    var row = el('div', 'ask-row');
    var input = el('input', 'ask-input');
    input.id = id;
    input.type = 'text';
    input.name = 'q';
    input.autocomplete = 'off';
    input.setAttribute('enterkeyhint', 'search');
    input.setAttribute('spellcheck', 'false');
    input.placeholder = 'Ask in your own words';
    var go = el('button', 'ask-go', 'Ask');
    go.type = 'submit';
    row.appendChild(input);
    row.appendChild(go);
    var status = el('p', 'ask-ai', 'AI search: a ' + MODEL_MB + ' MB model loads in your browser when you click the box.');
    status.id = id + '-ai';
    input.setAttribute('aria-describedby', status.id);
    var meter = el('span', 'ask-ai-meter');
    var meterFill = el('span', 'ask-ai-meter-fill');
    meter.appendChild(meterFill);
    meter.setAttribute('aria-hidden', 'true');
    var srStatus = el('span', 'ask-sr');
    srStatus.setAttribute('role', 'status');
    form.appendChild(label);
    form.appendChild(row);
    form.appendChild(status);
    form.appendChild(meter);
    form.appendChild(srStatus);

    var chips = el('div', 'ask-chips');
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Suggested questions');
    CHIPS.forEach(function (c) {
      var b = el('button', 'ask-chip', c);
      b.type = 'button';
      b.addEventListener('click', function () { loadModel(); input.value = c; run(c); });
      chips.appendChild(b);
    });

    var out = el('div', 'ask-out');
    out.setAttribute('aria-live', 'polite');
    var note = el('p', 'ask-note', 'Answers are quoted from his notes on this site. Nothing is generated.');

    wrap.appendChild(form);
    wrap.appendChild(chips);
    wrap.appendChild(out);
    wrap.appendChild(note);
    host.appendChild(wrap);

    function paint(s) {
      wrap.setAttribute('data-ai', s.state);
      if (s.state === 'loading') {
        status.textContent = s.pct < 100
          ? 'AI search: loading a ' + MODEL_MB + ' MB model in your browser... ' + s.pct + '%'
          : 'AI search: starting the model on your device...';
        meterFill.style.transform = 'scaleX(' + (s.pct / 100) + ')';
        if (!srStatus.textContent) srStatus.textContent = 'Loading the AI search model. Keyword search works meanwhile.';
      } else if (s.state === 'ready') {
        status.textContent = 'AI search ready: runs on your device, your question is not sent anywhere.';
        srStatus.textContent = 'AI search ready.';
      } else if (s.state === 'failed' || s.state === 'off') {
        status.textContent = s.state === 'off'
          ? 'AI search is off in this browser. Using keyword search.'
          : 'AI search could not load. Using keyword search.';
        srStatus.textContent = status.textContent;
      }
    }
    ai.listeners.push(paint);
    if (ai.state !== 'idle') paint(ai);

    var runId = 0, lastQ = '', lastMode = '';
    function clearOut() { while (out.firstChild) out.removeChild(out.firstChild); }

    function render(q, idx, res, info) {
      clearOut();
      lastMode = res.mode;
      if (!res.ok) {
        var fb = el('div', 'ask-fallback');
        fb.appendChild(el('p', 'ask-fb-text', "I don't have that in my notes. Email me and I'll answer directly."));
        var a = el('a', 'ask-fb-link', 'Email me');
        a.href = mailtoHref();
        fb.appendChild(a);
        out.appendChild(fb);
        out.appendChild(explain(q, idx, res, info));
        return;
      }
      var head = el('p', 'ask-head', (res.hits.length === 1 ? 'From his notes: 1 passage' : 'From his notes: ' + res.hits.length + ' passages') + (res.mode === 'hybrid' ? ', found by AI search' : ', found by keyword'));
      out.appendChild(head);
      var list = el('ol', 'ask-list');
      res.hits.forEach(function (h) {
        var li = el('li', 'ask-item');
        var t = el('p', 'ask-text');
        highlight(t, h.p.text, idx, res.terms);
        var meta = el('p', 'ask-meta');
        meta.appendChild(el('span', 'ask-src', h.p.source));
        var a = el('a', 'ask-more', 'Read more');
        a.href = new URL(h.p.url, SITE_ROOT).href;
        var sr = el('span', 'ask-sr', ', ' + h.p.source);
        a.appendChild(sr);
        meta.appendChild(a);
        li.appendChild(t);
        li.appendChild(meta);
        list.appendChild(li);
      });
      out.appendChild(list);
      out.appendChild(explain(q, idx, res, info));
    }

    function run(q) {
      q = (q || '').trim();
      var my = ++runId;
      lastQ = q;
      if (!q) { clearOut(); return; }
      /* labor line only if the index really takes longer than 300 ms to arrive */
      var slow = setTimeout(function () {
        if (my !== runId) return;
        clearOut();
        out.appendChild(el('p', 'ask-wait', 'Searching his notes...'));
      }, 300);
      loadIndex().then(function (idx) {
        if (ai.state !== 'ready') {
          clearTimeout(slow);
          if (my !== runId) return;
          var loading = ai.state === 'loading', kres = search(idx, q);
          if (loading && !kres.ok && kres.why !== 'decline') {
            /* keywords found nothing; the meaning search may: wait for it instead of saying no */
            clearOut();
            lastMode = 'wait';
            out.appendChild(el('p', 'ask-wait', 'No keyword match. The AI search answers as soon as the model is ready.'));
            return;
          }
          var why = loading ? 'The AI model is still loading, so this used BM25 keyword search over ' + idx.n + ' passages. It updates when the model is ready.' : null;
          render(q, idx, kres, { why: why });
          return;
        }
        var t0 = root.performance ? root.performance.now() : Date.now();
        return ai.embed(q).then(function (v) {
          clearTimeout(slow);
          if (my !== runId) return;
          var ms = (root.performance ? root.performance.now() : Date.now()) - t0;
          render(q, idx, search(idx, q, v), { qvec: v, ms: ms });
        }, function () {
          clearTimeout(slow);
          if (my !== runId) return;
          render(q, idx, search(idx, q), {});
        });
      }, function () {
        clearTimeout(slow);
        if (my !== runId) return;
        clearOut();
        out.appendChild(el('p', 'ask-fb-text', 'The notes did not load. Please try again.'));
      });
    }

    /* when the model finishes loading, upgrade a keyword answer still on screen */
    ai.listeners.push(function (s) {
      if (!lastQ || input.value.trim() !== lastQ) return;
      if ((s.state === 'ready' && lastMode !== 'hybrid') || ((s.state === 'failed' || s.state === 'off') && lastMode === 'wait')) run(lastQ);
    });

    form.addEventListener('submit', function (e) { e.preventDefault(); run(input.value); });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { e.preventDefault(); input.value = ''; runId++; lastQ = ''; clearOut(); }
    });
    /* warm the index and start the model only when the reader shows intent */
    input.addEventListener('focus', function () { loadIndex(); loadModel(); }, { once: true });
  }

  function init() {
    var host = doc.getElementById('ask');
    if (host) mount(host);
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
