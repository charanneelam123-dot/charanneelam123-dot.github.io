/* Match a job description: retrieval only, over a/ask-index.json (the same passages as the Ask box).
   The pasted text is split into requirement lines. Each line is compared with every passage by keywords (BM25)
   at once and, when the reader asks for a match, by meaning too: the same small model the Ask box uses
   (all-MiniLM-L6-v2, 8-bit, Transformers.js) embeds only the requirement lines in the browser and compares them
   with the passage vectors already stored in a/ask-vectors.json. Nothing is generated: each verdict quotes one
   passage word for word, or says the requirement is not claimed on this site. The text never leaves the device. */
(function (root) {
  'use strict';

  /* ---------- thresholds (tuned on test JDs; conservative on purpose) ---------- */
  var SEM_STRONG = 0.55;   /* similarity for "Evidence" (also needs a shared keyword and no unknown terms) */
  var SEM_PARTIAL = 0.47;  /* similarity for "Partial" */
  var SEM_KW_FLOOR = 0.36; /* a keyword match only counts as "Partial" if the meaning is at least this close */
  var BM_W = 0.05;         /* keywords only break near-ties when ranking passages in hybrid mode */
  var KW_SEM_FLOOR = 0.25; /* hybrid: a keyword verdict stands only if the meaning is at least this close */
  var KW_MIN = 2.2;       /* keyword mode: best BM25 score needed for any verdict */
  var KW_STRONG_COV = 0.67;/* keyword mode: share of the requirement's terms found in the passage for "Evidence" */
  var KW_PART_COV = 0.34;  /* ...and for "Partial" */
  var UNKNOWN_CUT = 0.5;   /* this share of terms the site never uses means "Not claimed" */
  var K1 = 1.2, B = 0.75, SYN_W = 0.6;
  var MAX_REQS = 40;
  var EXCLUDE = { contact: 1 };  /* contact details are not evidence of anything */

  /* words that say nothing about a skill; they neither count for nor against a requirement */
  var GENERIC = ('experience experienced year years yrs plus strong proficiency proficient knowledge understanding ability abilities skill skills ' +
    'work working worked team teams environment environments required requirement requirements preferred bonus nice hands hand ideally excellent ' +
    'deep proven track record familiarity including include includes etc related field fields equivalent similar demonstrated minimum least ' +
    'qualification qualifications responsibilities responsibility role candidate candidates ideal looking seeking join will would should must ' +
    'design designing designed develop developing developed development implement implementing implemented deliver delivering maintain maintaining ' +
    'own owning drive driving lead leading collaborate collaborating collaboration partner partnering create creating write writing improve improving ' +
    'optimize optimizing scalable scale scaling robust reliable reliability high quality grade end modern best practice practices solution solutions ' +
    'system systems service services application applications tool tools product products feature features customer customers stakeholder stakeholders ' +
    'cross functional engineer engineers engineering software technical technology technologies complex large new existing across within help ' +
    'ensure support supporting e.g eg i.e ie one two three four five six seven eight nine ten more least such various multiple variety ' +
    'fast paced paced dynamic passion passionate excited exciting opportunity opportunities day days level senior junior mid staff principal ' +
    'expertise expert advanced solid good great well other others real world based around hands on up set sets output outputs collection collections ' +
    'offline online reduce reducing raise raising tune tuning table tables job jobs end-to-end').split(/\s+/);

  /* boilerplate: whole sections and single lines that are not requirements */
  var SKIP_HEAD = /^(about\b|who we are|(our|the) (mission|story|values|culture|team|company)|benefits|perks|what we offer|we offer|compensation|salary|pay\b|equal (employment )?opportunity|eeo\b|diversity|accommodation|how to apply|location|work (location|arrangement)|why (join|you'll love)|life at|the company)/i;
  var KEEP_HEAD = /(requirement|qualification|responsibilit|what you('ll| will)|you (have|bring|will|are)|about you|about the role|the role|must.have|nice.to.have|preferred|bonus|skills|experience|key duties|duties|looking for|ideal candidate|day to day)/i;
  var SKIP_LINE = /(equal opportunity|equal employment|\beeo\b|affirmative action|race, |religion|sexual orientation|gender identity|national origin|protected veteran|veteran status|disabilit|reasonable accommodation|salary|compensation|\bpay range\b|base pay|\$\s?\d|\b\d{2,3}k\b|benefits|401\(?k|\bpto\b|paid time off|medical, dental|dental|vision insurance|health insurance|parental leave|stock options|\bequity\b|visa|sponsorship|relocat|\bapply\b|e-verify|background check|fully remote|remote.first|hybrid (role|schedule|work)|on-?site|days (a|per) week|headquartered|founded in|backed by|series [a-e]\b|our mission|we are an? |we're an? |join (us|our)|you('ll| will) join|is an equal)/i;
  /* site words a JD may phrase differently; only exact equivalents */
  var JD_SYN = { api: ['endpoint'], apis: ['endpoint'], terabyte: ['tb'], terabytes: ['tb'], llms: ['llm'] };
  var BLURB = /^(at [A-Z][\w&.-]*,? we\b|[A-Z][\w&.-]*( [A-Z][\w&.-]*)? (is|are) (a|an|the) )/;

  /* ---------- text helpers (same tokenizer as a/ask.js) ---------- */
  function stem(w) {
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) w = w.slice(0, -1);
    return w;
  }
  function words(text) {
    var out = [];
    String(text).toLowerCase().replace(/[‘’]/g, "'").replace(/[a-z0-9][a-z0-9.'\/+#-]*[a-z0-9+#]|[a-z0-9]/g, function (m) {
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

  /* ---------- 1. split the pasted text into requirement lines ---------- */
  function isHeader(line) {
    var t = line.replace(/[:\s]+$/, '');
    var n = t.split(/\s+/).length;
    if (n > 7) return false;
    if (/:\s*$/.test(line)) return true;
    if (SKIP_HEAD.test(t) || KEEP_HEAD.test(t)) return !/[,;]/.test(t) && !/[.!?]$/.test(t) && n <= 6;
    /* a title such as "Senior Machine Learning Engineer": every word capitalized, no punctuation */
    return !/[,;.!?()]/.test(t) && /^([A-Z0-9&/][\w&/+#-]*\s*)+$/.test(t) && n <= 6;
  }

  function splitRequirements(text) {
    var lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\t/g, ' ')
      .replace(/\s*[•·●▪◦■]\s*/g, '\n• ').split('\n');
    var out = [], seen = {}, skip = false;
    for (var i = 0; i < lines.length && out.length < MAX_REQS; i++) {
      var raw = lines[i].trim();
      if (!raw) continue;
      var bullet = /^([-*•–+>]|\d{1,2}[.)]|[a-z][.)])\s+/.test(raw);
      var line = raw.replace(/^([-*•–+>]|\d{1,2}[.)]|[a-z][.)])\s+/, '').trim();
      if (!line || !/[a-z]/i.test(line)) continue;
      /* the first line is usually the job title */
      if (!out.length && !seen.__title && !bullet && line.split(/\s+/).length <= 10 && !/[.!?]$/.test(line)) { seen.__title = 1; continue; }
      seen.__title = 1;
      if (!bullet && isHeader(line)) {
        var h = line.replace(/[:\s]+$/, '');
        if (SKIP_HEAD.test(h) && !KEEP_HEAD.test(h)) skip = true;
        else skip = false;
        continue;
      }
      if (skip) continue;
      /* a paragraph becomes sentences */
      var parts = line.length > 140 || /[.!?]\s+[A-Z]/.test(line)
        ? line.replace(/([.!?])\s+(?=[A-Z(])/g, '$1\n').split('\n') : [line];
      for (var j = 0; j < parts.length && out.length < MAX_REQS; j++) {
        var s = parts[j].trim();
        var n = s.split(/\s+/).length;
        if (SKIP_LINE.test(s) || BLURB.test(s)) continue;
        if (!bullet && n < 4 && !/,/.test(s)) continue;
        if (n < 1 || s.length > 400) continue;
        var key = s.toLowerCase();
        if (seen[key]) continue;
        seen[key] = 1;
        out.push(s);
      }
    }
    return out;
  }

  /* ---------- 2. index over the Ask passages ---------- */
  function buildIndex(data) {
    var stop = {}, syn = {}, generic = {};
    (data.stopwords || []).forEach(function (s) { stop[s] = 1; });
    GENERIC.forEach(function (g) { generic[stem(g)] = 1; });
    Object.keys(data.synonyms || {}).forEach(function (k) {
      syn[stem(k)] = data.synonyms[k].map(stem);
    });
    Object.keys(JD_SYN).forEach(function (k) { syn[stem(k)] = (syn[stem(k)] || []).concat(JD_SYN[k].map(stem)); });
    var docs = [], df = {}, total = 0;
    data.passages.forEach(function (p) {
      if (EXCLUDE[p.id]) return;
      var t = tokens(p.text + ' ' + p.source + ' ' + (p.keywords || []).join(' '), stop);
      var tf = {};
      t.forEach(function (x) { tf[x] = (tf[x] || 0) + 1; });
      Object.keys(tf).forEach(function (x) { df[x] = (df[x] || 0) + 1; });
      docs.push({ p: p, tf: tf, len: t.length, vecs: null });
      total += t.length;
    });
    /* earliest year in the dated work history, to check "N+ years" honestly */
    var first = null;
    data.passages.forEach(function (p) {
      if (p.source !== 'Experience') return;
      var m = /^(\d{4}) to /.exec(p.text);
      if (m && (first === null || +m[1] < first)) first = +m[1];
    });
    return { docs: docs, df: df, avg: total / Math.max(1, docs.length), n: docs.length, stop: stop, syn: syn, generic: generic, firstYear: first, nvec: 0, dim: 0 };
  }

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

  function known1(idx, t) {
    if (idx.df[t]) return true;
    var s = idx.syn[t] || [];
    for (var i = 0; i < s.length; i++) if (idx.df[s[i]]) return true;
    return false;
  }
  /* "deploying" is known if "deploy" is: plain English endings only */
  function known(idx, t) {
    if (known1(idx, t)) return true;
    var b = t.replace(/(ing|ed|er)$/, '');
    return b !== t && b.length > 2 && (known1(idx, b) || known1(idx, b + 'e'));
  }

  /* the requirement's skill words: tokens minus stopwords and generic JD words */
  /* a hyphenated or slashed word ("model-serving", "CI/CD") counts once: joined if the site uses the joined
     form, otherwise as its parts */
  function terms(idx, req) {
    var seen = {}, out = [];
    function add(t) {
      if (idx.stop[t]) return;
      t = stem(t);
      if (idx.generic[t] || /^\d+\+?$/.test(t) || t.length < 2 || seen[t]) return;
      seen[t] = 1;
      out.push(t);
    }
    String(req).toLowerCase().replace(/[‘’]/g, "'").replace(/[a-z0-9][a-z0-9.'\/+#-]*[a-z0-9+#]|[a-z0-9]/g, function (m) {
      m = m.replace(/'s$/, '');
      var parts = m.split(/[.'\/-]+/).filter(Boolean);
      if (parts.length > 1 && (known(idx, stem(parts.join(''))) || idx.generic[stem(parts.join(''))])) add(parts.join(''));
      else parts.forEach(add);
      return m;
    });
    return out;
  }

  function bm25(idx, ts) {
    var qw = {};
    ts.forEach(function (t) {
      qw[t] = 1;
      (idx.syn[t] || []).forEach(function (s) { if (!qw[s]) qw[s] = SYN_W; });
    });
    var keys = Object.keys(qw);
    return idx.docs.map(function (d) {
      var s = 0;
      keys.forEach(function (t) {
        var f = d.tf[t];
        if (!f) return;
        var idf = Math.log(1 + (idx.n - idx.df[t] + 0.5) / (idx.df[t] + 0.5));
        s += qw[t] * idf * (f * (K1 + 1)) / (f + K1 * (1 - B + B * d.len / idx.avg));
      });
      return s;
    });
  }

  /* how many of the requirement's terms the passage contains (directly or through a synonym) */
  function coverage(idx, d, ts) {
    var hit = [];
    ts.forEach(function (t) {
      if (d.tf[t]) { hit.push(t); return; }
      var s = idx.syn[t] || [];
      for (var i = 0; i < s.length; i++) if (d.tf[s[i]]) { hit.push(t); return; }
    });
    return hit;
  }

  function dot(a, b) {
    var s = 0;
    for (var i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  var RANK = { evidence: 2, partial: 1, none: 0 };
  function cap(v, max) { return RANK[v] > RANK[max] ? max : v; }

  /* ---------- 3. match one requirement ---------- */
  /* opts.year: current year (for "N+ years"); qvec: optional normalized embedding of the requirement */
  function matchOne(idx, req, qvec, opts) {
    opts = opts || {};
    var ts = terms(idx, req);
    var unknown = ts.filter(function (t) { return !known(idx, t); });
    var semantic = !!(qvec && idx.nvec && qvec.length === idx.dim);
    var r = { text: req, verdict: 'none', hit: null, sim: null, bm: 0, mode: semantic ? 'hybrid' : 'keyword', terms: ts, unknown: unknown, matched: [], note: '' };
    var uShare = ts.length ? unknown.length / ts.length : 0;

    var kw = bm25(idx, ts), kwBest = Math.max.apply(null, kw.concat(0));
    var rows = idx.docs.map(function (d, j) {
      var sim = null;
      if (semantic) {
        sim = -1;
        for (var k = 0; k < d.vecs.length; k++) { var c = dot(qvec, d.vecs[k]); if (c > sim) sim = c; }
      }
      var bmN = kwBest ? kw[j] / kwBest : 0;
      return { d: d, sim: sim, bm: kw[j], score: semantic ? sim + BM_W * bmN : kw[j] };
    });
    function judge(row) {
      var hit = coverage(idx, row.d, ts), cov = ts.length ? hit.length / ts.length : 0, v = 'none';
      var kwStrong = row.bm >= KW_MIN && cov >= KW_STRONG_COV;
      if (semantic) {
        if (row.sim >= SEM_STRONG && hit.length) v = 'evidence';
        else if (row.sim >= SEM_PARTIAL && kwStrong && ts.length >= 2) v = 'evidence';
        /* every specific word of the requirement is in the passage: the small model misses some acronyms (RAG) */
        else if (row.sim >= SEM_KW_FLOOR && cov === 1 && ts.length >= 2 && row.bm >= 2 * KW_MIN) v = 'evidence';
        else if (row.sim >= SEM_PARTIAL) v = 'partial';
        else if (row.sim >= SEM_KW_FLOOR && kwStrong) v = 'partial';
        /* the model must never demote what the words themselves prove: keep the keyword verdict when the
           meaning is not far off (the floor stops chance overlaps like "2+2" vs "Llama 3.2") */
        if (row.sim >= KW_SEM_FLOOR) {
          var kv = kwStrong ? 'evidence' : (row.bm >= KW_MIN && cov >= KW_PART_COV ? 'partial' : 'none');
          if (RANK[kv] > RANK[v]) v = kv;
        }
      } else {
        if (kwStrong) v = 'evidence';
        else if (row.bm >= KW_MIN && cov >= KW_PART_COV) v = 'partial';
      }
      return { row: row, v: v, hit: hit };
    }
    /* candidates: the closest passage by meaning (keywords break ties) and the best keyword passage */
    rows.sort(function (a, b) { return b.score - a.score; });
    var cands = [judge(rows[0])];
    if (semantic) {
      var byKw = rows.slice().sort(function (a, b) { return b.bm - a.bm; })[0];
      if (byKw !== rows[0]) cands.push(judge(byKw));
    }
    cands.sort(function (a, b) { return RANK[b.v] - RANK[a.v] || (b.row.sim || 0) - (a.row.sim || 0); });
    var best = cands[0], top = best.row, v = best.v;
    r.hit = top.d.p;
    r.sim = top.sim;
    r.bm = top.bm;
    r.matched = best.hit;
    /* honesty caps */
    if (!ts.length) v = cap(v, 'partial');           /* nothing specific to check against */
    if (uShare >= UNKNOWN_CUT) { v = 'none'; r.note = 'unknown'; }
    else if (unknown.length) { v = cap(v, 'partial'); r.note = 'some-unknown'; }

    /* "N+ years": the site gives dates, never a total; more years than the dates allow is not claimed */
    var y = /(\d{1,2})\s*\+?\s*(?:or more\s+)?(?:years?|yrs?)\b/i.exec(req);
    if (y && idx.firstYear) {
      var span = (opts.year || new Date().getFullYear()) - idx.firstYear;
      if (+y[1] > span) { v = 'none'; r.note = 'years'; }
      else { v = cap(v, 'partial'); r.note = r.note || 'years-dates'; }
    }
    r.verdict = v;
    if (v === 'none') r.hit = null;  /* never show a passage as if it supported a requirement it does not */
    return r;
  }

  function matchAll(idx, reqs, vecs, opts) {
    var rows = reqs.map(function (q, i) { return matchOne(idx, q, vecs ? vecs[i] : null, opts); });
    var withEv = rows.filter(function (r) { return r.verdict !== 'none'; }).length;
    return {
      rows: rows,
      total: rows.length,
      evidence: rows.filter(function (r) { return r.verdict === 'evidence'; }).length,
      partial: rows.filter(function (r) { return r.verdict === 'partial'; }).length,
      withEvidence: withEv,
      mode: vecs ? 'hybrid' : 'keyword'
    };
  }

  var api = {
    splitRequirements: splitRequirements, buildIndex: buildIndex, attachVectors: attachVectors,
    matchOne: matchOne, matchAll: matchAll, terms: terms,
    T: { SEM_STRONG: SEM_STRONG, SEM_PARTIAL: SEM_PARTIAL, SEM_KW_FLOOR: SEM_KW_FLOOR, KW_MIN: KW_MIN, KW_STRONG_COV: KW_STRONG_COV, KW_PART_COV: KW_PART_COV, UNKNOWN_CUT: UNKNOWN_CUT }
  };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }
  root.JDMatch = api;

  /* ---------- UI ---------- */
  var doc = root.document;
  var me = doc.currentScript;
  var base = me && me.src ? me.src : root.location.href;
  var INDEX_URL = new URL('ask-index.json', base).href;
  var VECTORS_URL = new URL('ask-vectors.json', base).href;
  var SITE_ROOT = new URL('../', base).href;
  /* same pinned build and model as the Ask box (a/ask.js); the browser cache is shared */
  var TJS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
  var MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
  var MODEL_MB = 23;
  var MODEL_BYTES = 23.7e6;
  var LABEL = { evidence: 'Evidence', partial: 'Partial', none: 'Not claimed on this site' };
  var SAMPLE = [
    'Machine Learning Engineer',
    '',
    'About the role',
    'You will build and run AI features that answer questions from internal documents.',
    '',
    'Requirements',
    '- Experience building retrieval-augmented generation (RAG) systems',
    '- Experience with agent frameworks such as LangGraph, including human-in-the-loop review',
    '- Strong Python skills and experience building REST APIs with FastAPI',
    '- Experience deploying services on Kubernetes',
    '- Experience evaluating LLM output quality',
    '- Experience with streaming data pipelines (Kafka, Spark)',
    '- Experience with computer vision models',
    '- 8+ years of professional software engineering experience',
    '',
    'Benefits',
    '- Health, dental and vision insurance',
    '',
    'We are an equal opportunity employer.'
  ].join('\n');

  var idxPromise = null;
  function loadIndex() {
    if (!idxPromise) {
      idxPromise = fetch(INDEX_URL, { credentials: 'same-origin' })
        .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(buildIndex);
      idxPromise.catch(function () { idxPromise = null; });
    }
    return idxPromise;
  }

  var ai = { state: 'idle', embed: null, promise: null, listeners: [], pct: 0 };
  function aiEmit() { ai.listeners.forEach(function (f) { f(ai); }); }
  function canRunModel() {
    if (typeof WebAssembly !== 'object' || typeof Promise !== 'function' || !root.fetch) return false;
    var c = root.navigator && root.navigator.connection;
    if (c && c.saveData) return false;
    return true;
  }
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
          var pct = Math.min(100, Math.floor(l / Math.max(t, MODEL_BYTES) * 100));
          if (pct !== ai.pct) { ai.pct = pct; aiEmit(); }
        }
      });
    });
    ai.promise = Promise.all([model, vecs, loadIndex()]).then(function (r) {
      if (!attachVectors(r[2], r[1])) throw new Error('vectors do not match the index');
      ai.embed = function (list) {
        return r[0](list, { pooling: 'mean', normalize: true }).then(function (t) {
          var dim = t.dims[t.dims.length - 1], out = [];
          for (var i = 0; i < list.length; i++) out.push(Array.prototype.slice.call(t.data, i * dim, (i + 1) * dim));
          return out;
        });
      };
      return ai.embed(['warm up']);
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
  function f2(x) { return (Math.round(x * 100) / 100).toFixed(2); }

  function init() {
    var form = doc.getElementById('jd-form');
    if (!form) return;
    var ta = doc.getElementById('jd-text');
    var status = doc.getElementById('jd-ai');
    var meterFill = doc.getElementById('jd-meter-fill');
    var wrap = doc.getElementById('jd-tool');
    var out = doc.getElementById('jd-out');
    var sampleBtn = doc.getElementById('jd-sample');
    var clearBtn = doc.getElementById('jd-clear');
    var runId = 0, lastText = '', lastMode = '';

    function paint(s) {
      wrap.setAttribute('data-ai', s.state);
      if (s.state === 'loading') {
        status.textContent = s.pct < 100
          ? 'AI matching: loading a ' + MODEL_MB + ' MB model in your browser... ' + s.pct + '%'
          : 'AI matching: starting the model on your device...';
        meterFill.style.transform = 'scaleX(' + (s.pct / 100) + ')';
      } else if (s.state === 'ready') {
        status.textContent = 'AI matching ready: runs on your device, the text is not sent anywhere.';
      } else if (s.state === 'failed') {
        status.textContent = 'AI matching could not load. Using keyword matching.';
      } else if (s.state === 'off') {
        status.textContent = 'AI matching is off in this browser. Using keyword matching.';
      }
    }
    ai.listeners.push(paint);

    function clearOut() { while (out.firstChild) out.removeChild(out.firstChild); }

    function render(res, idx) {
      clearOut();
      lastMode = res.mode;
      if (!res.total) {
        out.appendChild(el('p', 'jd-empty', 'No requirement lines found. Paste the requirements or responsibilities part of the posting.'));
        return;
      }
      var sum = el('div', 'jd-sum');
      var big = el('p', 'jd-sum-n');
      big.appendChild(el('strong', null, res.withEvidence + ' of ' + res.total));
      big.appendChild(doc.createTextNode(' requirements have evidence on this site'));
      sum.appendChild(big);
      sum.appendChild(el('p', 'jd-sum-d mono', res.evidence + ' evidence, ' + res.partial + ' partial, ' + (res.total - res.withEvidence) + ' not claimed. ' +
        (res.mode === 'hybrid' ? 'Matched by meaning plus keywords.' : (ai.state === 'loading' ? 'Keyword match for now; it updates when the AI model is ready.' : 'Keyword match.'))));
      out.appendChild(sum);

      var list = el('ol', 'jd-list');
      res.rows.forEach(function (r) {
        var li = el('li', 'jd-row is-' + r.verdict);
        var req = el('p', 'jd-req', r.text);
        var badge = el('p', 'jd-verdict mono', LABEL[r.verdict]);
        li.appendChild(badge);
        li.appendChild(req);
        if (r.hit) {
          var q = el('blockquote', 'jd-quote');
          q.appendChild(el('p', null, r.hit.text));
          li.appendChild(q);
          var meta = el('p', 'jd-meta mono');
          var a = el('a', 'jd-src', r.hit.source);
          a.href = new URL(r.hit.url, SITE_ROOT).href;
          meta.appendChild(a);
          meta.appendChild(el('span', 'jd-score', r.mode === 'hybrid' ? 'similarity ' + f2(r.sim) : 'keyword score ' + f2(r.bm)));
          li.appendChild(meta);
        }
        var why = '';
        if (r.note === 'years') why = 'The dated work history on this site starts in ' + idx.firstYear + '.';
        else if (r.note === 'years-dates') why = 'This site gives dates, not a total of years.';
        else if (r.unknown.length && r.verdict === 'none') why = 'Not mentioned on this site: ' + r.unknown.join(', ') + '.';
        else if (r.unknown.length) why = 'Not mentioned on this site: ' + r.unknown.join(', ') + '.';
        else if (r.verdict === 'none') why = 'No passage on this site is close enough.';
        if (why) li.appendChild(el('p', 'jd-why mono', why));
        list.appendChild(li);
      });
      out.appendChild(list);
    }

    function run(text) {
      text = (text || '').trim();
      var my = ++runId;
      lastText = text;
      if (!text) { clearOut(); out.appendChild(el('p', 'jd-empty', 'Paste a job description first.')); return; }
      var reqs = splitRequirements(text);
      loadIndex().then(function (idx) {
        if (my !== runId) return;
        if (ai.state !== 'ready' || !reqs.length) { render(matchAll(idx, reqs, null), idx); return; }
        return ai.embed(reqs).then(function (vecs) {
          if (my !== runId) return;
          render(matchAll(idx, reqs, vecs), idx);
        }, function () {
          if (my !== runId) return;
          render(matchAll(idx, reqs, null), idx);
        });
      }, function () {
        if (my !== runId) return;
        clearOut();
        out.appendChild(el('p', 'jd-empty', 'The site notes did not load. Please try again.'));
      });
    }

    /* when the model is ready, upgrade the keyword result on screen */
    ai.listeners.push(function (s) {
      if (s.state === 'ready' && lastText && lastMode === 'keyword' && ta.value.trim() === lastText) run(lastText);
    });

    form.addEventListener('submit', function (e) { e.preventDefault(); loadModel(); run(ta.value); });
    sampleBtn.addEventListener('click', function () { ta.value = SAMPLE; loadModel(); run(SAMPLE); });
    clearBtn.addEventListener('click', function () { ta.value = ''; runId++; lastText = ''; clearOut(); ta.focus(); });
    ta.addEventListener('paste', function () { loadIndex(); loadModel(); }, { once: true });
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init);
  else init();
})(typeof window !== 'undefined' ? window : this);
