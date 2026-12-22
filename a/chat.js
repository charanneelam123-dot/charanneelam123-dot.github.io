/* Ask Charan: chat front end over the same notes as the portfolio's Ask box (a/ask-index.json).
   Search comes from a/ask.js (window.AskPortfolio): BM25 at once, plus meaning search once a small
   embedding model has loaded in the browser. Nothing is generated: every reply is made of passages from
   the notes, streamed word by word. Only short connecting lines ("Here is what I did at Capital One") are
   written here, and they make no claims of their own. */
(function () {
  'use strict';
  var A = window.AskPortfolio;
  var doc = document;
  var $ = function (id) { return doc.getElementById(id); };
  var me = doc.currentScript;
  var base = me && me.src ? me.src : location.href;
  var INDEX_URL = new URL('ask-index.json', base).href;
  var VECTORS_URL = new URL('ask-vectors.json', base).href;
  var TJS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/dist/transformers.min.js';
  var MODEL_ID = 'Xenova/all-MiniLM-L6-v2';
  var MODEL_BYTES = 23.7e6;
  var EMAIL = 'ncharan1199@gmail.com';
  var FACE = 'a/me-face.jpg';
  var REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var GH = 'https://github.com/charanneelam123-dot/';

  var PROJECTS = [
    { name: 'RepoPilot', flagship: true, ids: ['rp-what', 'rp-result', 'rp-how'], how: 'rp-how', img: 'a/repopilot.jpg', demo: 'https://charanneelam123-dot.github.io/RepoPilot/', video: 'https://charanneelam123-dot.github.io/RepoPilot/walkthrough.mp4', code: GH + 'RepoPilot',
      blurb: 'An agent that fixes real Python bugs, then checks the fix with the same tests.', stats: [['98 of 105', 'bugs fixed and verified'], ['12', 'open-source projects']] },
    { name: 'AgentLab', ids: ['al-what', 'al-how'], img: 'a/agentlab.jpg', demo: 'agentlab/', code: GH + 'agentlab' },
    { name: 'Agentic Platform', ids: ['ap-what', 'ap-how', 'ap-refuse'], img: 'a/agentic.jpg', demo: 'https://enterprise-agentic-platform-s0cj.onrender.com', code: GH + 'enterprise-agentic-platform' },
    { name: 'Financial Document Intelligence', ids: ['fdi-what', 'fdi-how'], img: 'a/findoc.jpg', demo: 'https://financial-document-intelligence-o3k2.onrender.com', code: GH + 'financial-document-intelligence' },
    { name: 'Incident Room', ids: ['ir-what', 'ir-how'], img: 'a/incident.jpg', code: GH + 'incident-room' },
    { name: 'Real-Time Fraud Detection', ids: ['fr-what', 'fr-how'], img: 'a/fraud.jpg', demo: 'https://realtime-fraud-detection-iosi.onrender.com', code: GH + 'realtime-fraud-detection' },
    { name: 'LLM Evaluation and MLOps', ids: ['ev-what', 'ev-how'], img: 'a/llmeval.jpg', demo: 'https://llm-evaluation-mlops.onrender.com', code: GH + 'llm-evaluation-mlops' },
    { name: 'What Changed?', ids: ['wc-what'], img: 'a/changed.jpg', code: GH + 'what-changed' }
  ];
  var byName = {};
  PROJECTS.forEach(function (p) { byName[p.name] = p; });

  /* curated topics: fixed sets of passages, so the sidebar always gives a full answer */
  var TOPICS = [
    { label: 'About me', q: 'Tell me about yourself', lead: '', ids: ['who', 'cap-role', 'edu-ms'] },
    { label: 'Work at Capital One', q: 'What have you built at Capital One?', lead: 'Here\'s what I\'ve been working on at Capital One.', ids: ['cap-rag', 'cap-agents', 'cap-serving', 'cap-latency', 'cap-data'] },
    { label: 'Experience', q: 'Where have you worked?', lead: '', ids: ['cap-role', 'ximax', 'ximax-quality'] },
    { label: 'Skills', q: 'What are your skills?', lead: 'Here\'s my stack, grouped the way I actually use it.', ids: ['sk-rag', 'sk-agents', 'sk-backend', 'sk-data', 'sk-ml'] },
    { label: 'Retrieval benchmark', q: 'Tell me about your retrieval benchmark', lead: '', ids: ['bench', 'bench-result'] },
    { label: 'Education', q: 'Where did you study?', lead: '', ids: ['edu-ms', 'edu-btech'] },
    { label: 'Contact', q: 'How can I reach you?', lead: 'Happy to talk.', ids: ['contact'] },
    { label: 'Recruiter', q: 'Give me the recruiter summary', lead: 'Here\'s the short version.', ids: ['who', 'cap-rag', 'cap-serving', 'cap-latency', 'proj-count', 'contact'] }
  ];
  var STARTERS = [
    { b: 'Tell me about yourself', s: 'Role, focus and background' },
    { b: 'What have you built at Capital One?', s: 'RAG, agents and serving at scale' },
    { b: 'Show me your projects', s: 'Eight open-source builds' },
    { b: 'How do you evaluate LLMs?', s: 'Answer and citation, scored together' }
  ];
  var POOL = ['Tell me about RepoPilot', 'What are your skills?', 'Tell me about AgentLab', 'How do you evaluate LLMs?', 'Tell me about your retrieval benchmark', 'What have you built at Capital One?', 'Tell me about Incident Room', 'How can I reach you?'];

  /* ---------- data and model ---------- */
  var idxP = null, pass = {};
  function loadIndex() {
    if (!idxP) {
      idxP = fetch(INDEX_URL).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
        .then(function (d) { d.passages.forEach(function (p) { pass[p.id] = p; }); return A.buildIndex(d); });
      idxP.catch(function () { idxP = null; });
    }
    return idxP;
  }
  var ai = { state: 'idle', embed: null, p: null };
  var dynImport = null;
  try { dynImport = new Function('u', 'return import(u)'); } catch (e) {}
  function setAi(t, ok) { var s = $('ai-state'); if (s) s.textContent = 'Answers are quoted from my notes, never generated. ' + t + '.'; }
  function loadModel() {
    if (ai.p) return ai.p;
    var c = navigator.connection;
    if (!dynImport || typeof WebAssembly !== 'object' || (c && c.saveData)) { ai.p = Promise.reject(0); ai.p.catch(function () {}); return ai.p; }
    ai.state = 'loading';
    setAi('AI search is loading in your browser');
    var files = {};
    var vecs = fetch(VECTORS_URL).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); });
    var model = dynImport(TJS_URL).then(function (T) {
      T.env.allowLocalModels = false;
      return T.pipeline('feature-extraction', MODEL_ID, { dtype: 'q8', device: 'wasm', progress_callback: function (e) {
        if (!e || !e.file) return;
        if (e.status === 'progress' && e.total) files[e.file] = [e.loaded, e.total];
        else if (e.status === 'done' && files[e.file]) files[e.file][0] = files[e.file][1];
        else return;
        var l = 0, t = 0;
        Object.keys(files).forEach(function (k) { l += files[k][0]; t += files[k][1]; });
        setAi('AI search is loading in your browser, ' + Math.min(100, Math.floor(l / Math.max(t, MODEL_BYTES) * 100)) + '%');
      } });
    });
    ai.p = Promise.all([model, vecs, loadIndex()]).then(function (r) {
      if (!A.attachVectors(r[2], r[1])) throw new Error('vectors');
      ai.embed = function (q) { return r[0](q, { pooling: 'mean', normalize: true }).then(function (t) { return Array.prototype.slice.call(t.data); }); };
      return ai.embed('warm up');
    }).then(function () { ai.state = 'ready'; setAi('AI search is ready and runs in your browser', true); },
      function (e) { ai.state = 'failed'; setAi('Keyword search is ready'); throw e; });
    ai.p.catch(function () {});
    return ai.p;
  }

  /* ---------- answers ---------- */
  function norm(s) { return s.toLowerCase().replace(/[^a-z0-9?' ]+/g, ' ').replace(/\s+/g, ' ').trim(); }
  function textOf(id) { var p = pass[id]; return p ? (p.first || p.text) : ''; }
  function srcOf(id) { var p = pass[id]; return p ? { label: p.source, url: p.url } : null; }
  function projOf(id) { var p = pass[id]; return p && byName[p.source] ? byName[p.source] : null; }

  function fromIds(ids, lead) {
    var a = { paras: [], sources: [], cards: [], ids: ids.slice(), mode: 'notes' };
    if (lead) a.paras.push(lead);
    ids.forEach(function (id) { if (pass[id]) a.paras.push(textOf(id)); });
    addMeta(a, ids);
    return a;
  }
  function addMeta(a, ids) {
    var seen = {}, cards = {};
    ids.forEach(function (id) {
      var s = srcOf(id), pr = projOf(id);
      if (s && !seen[s.label]) { seen[s.label] = 1; a.sources.push(s); }
      if (pr && !cards[pr.name]) { cards[pr.name] = 1; a.cards.push(pr); }
    });
  }
  function projectsOverview() {
    var a = { paras: [textOf('proj-count'), 'Pick any one and I\'ll walk you through it.'], sources: [srcOf('proj-count')], cards: PROJECTS.slice(), ids: ['proj-count'], mode: 'notes' };
    a.follow = ['Tell me about RepoPilot', 'Tell me about Incident Room', 'Tell me about Agentic Platform'];
    return a;
  }
  function projectAnswer(pr) {
    var a = fromIds(pr.ids);
    a.follow = followFor(pr);
    return a;
  }
  function followFor(pr) {
    var i = PROJECTS.indexOf(pr), out = [];
    for (var k = 1; k < PROJECTS.length && out.length < 2; k++) {
      var c = 'Tell me about ' + PROJECTS[(i + k * 2) % PROJECTS.length].name;
      if (!asked[norm(c)] && out.indexOf(c) < 0) out.push(c);
    }
    if (!asked[norm('Show me your projects')]) out.push('Show me your projects');
    return out;
  }
  function small(q) {
    if (/^(hi+|hello|hey+|yo|hiya|good (morning|afternoon|evening))\b[ !.?]*$/.test(q))
      return { paras: ['Hi! I\'m Charan. Ask me anything about my work: retrieval and RAG, agents, evaluation, or any of my eight projects.'], follow: STARTERS.slice(0, 3).map(function (s) { return s.b; }) };
    if (/\b(resume|resumes|cv|curriculum vitae)\b/.test(q))
      return { paras: ['Sure, here\'s my resume as a PDF: resume.pdf'], follow: ['Give me the recruiter summary', 'How can I reach you?'] };
    if (/^(thanks|thank you|thx|ty|cheers)\b/.test(q))
      return { paras: ['You\'re welcome. If you\'d like to talk, my email is ' + EMAIL + '.'], follow: ['Show me your projects'] };
    if (/^sudo (hire|employ|recruit) (charan|him|you|me)\b/.test(q))
      return { paras: ['Permission granted. Running hire --now... done.', 'Next step is the easy part: email me at ' + EMAIL + ' and I\'ll take it from there.'], follow: ['Give me the recruiter summary', 'How can I reach you?'], fx: 'confetti' };
    if (/^sudo\b/.test(q))
      return { paras: ['Nice try. You\'re not in the sudoers file. This incident will be reported to... me, and I\'ll mostly find it funny.', 'Tip: there\'s one sudo command that works here.'], follow: ['Show me your projects'] };
    if (/^rm -rf|drop table|delete (everything|all)/.test(q))
      return { paras: ['My notes are read-only, so there\'s nothing to delete. They\'re also cited, so there\'s nothing to make up.'], follow: ['How do you evaluate LLMs?'] };
    if (/^(are|r) (you|u) (a |an )?(robot|bot|ai|human|real|chatgpt|gpt|llm)\b/.test(q))
      return { paras: ['Half and half. This chat runs on my own notes: every reply is quoted from them, nothing is generated. The human part is reachable at ' + EMAIL + '.'], follow: ['How does this chat work?', 'Tell me about yourself'] };
    if (/^(tell me a |got a |know any )?jokes?\b|^make me laugh/.test(q))
      return { paras: ['Why did the model break up with the training set? It said: "I need some space to generalize."', 'For something more serious, ask me how I keep a model from overfitting to its own benchmark.'], follow: ['How do you evaluate LLMs?'] };
    if (/^(bye|goodbye|see you)\b/.test(q))
      return { paras: ['Thanks for stopping by. Ask me anything else about my work any time.'] };
    return null;
  }
  function matchTopic(q) {
    /* spoken questions arrive without a question mark, so ignore it when matching */
    var bare = String(q).replace(/\?/g, '').trim();
    for (var i = 0; i < TOPICS.length; i++) if (norm(TOPICS[i].q).replace(/\?/g, '').trim() === bare) return TOPICS[i];
    return null;
  }
  function matchProject(q) {
    if (/\b(all|your|the)? ?projects\b|\bportfolio\b|\bwhat have you built\b(?!.*capital)/.test(q) && !/capital/.test(q)) {
      for (var j = 0; j < PROJECTS.length; j++) if (q.indexOf(norm(PROJECTS[j].name).replace(/\?/g, '')) >= 0) return PROJECTS[j];
      return 'all';
    }
    for (var i = 0; i < PROJECTS.length; i++) {
      var n = norm(PROJECTS[i].name).replace(/\?/g, '');
      if (q.indexOf(n) >= 0 && /^(tell me about|what is|whats|what's|show me|explain|describe)\b/.test(q)) return PROJECTS[i];
    }
    return null;
  }

  function answer(raw) {
    var q = norm(raw);
    var s = small(q);
    if (s) return Promise.resolve(Object.assign({ sources: [], cards: [], mode: 'chat' }, s));
    return loadIndex().then(function (idx) {
      /* where he lives or is from: the words are too common for keyword search, so match the question shape */
      if (/\bwhere\b.*\b(from|live|living|based|located|stay|staying|reside|grow up|grew up)\b|\b(hometown|home town|native|nationality|which (city|state|country)|what (city|state|country)|relocat|remote|open to moving|willing to move)\b|\b(are|is) (you|he|charan) (from|in) (india|the us|usa|america)\b/.test(q) && pass.where) {
        var w = fromIds(['where']); w.follow = nextFollow(''); return w;
      }
      var t = matchTopic(q);
      if (t) { var a = fromIds(t.ids, t.lead); if (t.tail) a.paras.push(t.tail); a.follow = nextFollow(t.q); return a; }
      var pr = matchProject(q);
      if (pr === 'all') return projectsOverview();
      if (pr) return projectAnswer(pr);
      var run = ai.state === 'ready'
        ? ai.embed(raw).then(function (v) { return A.search(idx, raw, v); }, function () { return A.search(idx, raw); })
        : Promise.resolve(A.search(idx, raw));
      return run.then(fromSearch);
    });
  }
  function fromSearch(res) {
    if (res.why === 'decline') {
      return { paras: ['I keep personal details out of my notes on purpose, so I\'ll pass on that one. Happy to talk about my work, though.'], sources: [], cards: [], mode: 'none', follow: ['Tell me about yourself', 'Show me your projects'] };
    }
    if (!res.ok || !res.hits.length) {
      var near = [];
      (res.ranked || []).slice(0, 3).forEach(function (h) {
        var pr = byName[h.p.source];
        var c = pr ? 'Tell me about ' + pr.name : null;
        if (c && near.indexOf(c) < 0 && !asked[norm(c)]) near.push(c);
      });
      return { paras: ['That isn\'t in my notes, so I\'d rather not guess. Ask me about my work, or email me at ' + EMAIL + ' and I\'ll answer directly.'], sources: [], cards: [], mode: 'none', follow: near.length ? near : nextFollow('') };
    }
    var ids = res.hits.map(function (h) { return h.p.id; });
    var a = { paras: ids.map(textOf), sources: [], cards: [], ids: ids, mode: res.mode };
    addMeta(a, ids);
    var pr = a.cards[0];
    a.follow = pr ? followFor(pr) : nextFollow('');
    return a;
  }
  var asked = {};
  function nextFollow(cur) {
    return POOL.filter(function (x) { return x !== cur && !asked[norm(x)]; }).slice(0, 3);
  }

  /* ---------- rendering ---------- */
  function el(tag, cls, text) { var n = doc.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  var thread = $('thread'), hello = $('hello'), input = $('composer-input'), form = $('composer'), send = $('send');
  var busy = false, stopNow = false, stick = true;

  thread.addEventListener('scroll', function () { stick = thread.scrollHeight - thread.scrollTop - thread.clientHeight < 80; }, { passive: true });
  /* the thread scrolls under the dock, so it needs the dock's height as bottom padding */
  (function () {
    var dk = doc.querySelector('.dock'); if (!dk || !window.ResizeObserver) return;
    new ResizeObserver(function () { $('app').style.setProperty('--dock-h', Math.ceil(dk.offsetHeight) + 'px'); }).observe(dk);
  })();
  function toBottom(force) { if (force || stick) thread.scrollTop = thread.scrollHeight; }

  /* split a paragraph into plain text, bold project names and links */
  var NAMES = PROJECTS.map(function (p) { return p.name; }).sort(function (a, b) { return b.length - a.length; });
  function segments(t) {
    var re = new RegExp('(' + [EMAIL.replace(/\./g, '\\.'), 'in/charanneelam', 'resume\\.pdf'].concat(NAMES.map(function (n) { return n.replace(/[?.]/g, '\\$&'); })).join('|') + ')', 'g');
    var out = [], last = 0, m;
    while ((m = re.exec(t))) {
      if (m.index > last) out.push({ k: 't', s: t.slice(last, m.index) });
      var s = m[0];
      if (s === EMAIL) out.push({ k: 'a', s: s, href: 'mailto:' + EMAIL });
      else if (s === 'in/charanneelam') out.push({ k: 'a', s: s, href: 'https://www.linkedin.com/in/charanneelam' });
      else if (s === 'resume.pdf') out.push({ k: 'a', s: s, href: 'resume.pdf', dl: true });
      else out.push({ k: 'b', s: s });
      last = m.index + s.length;
    }
    if (last < t.length) out.push({ k: 't', s: t.slice(last) });
    return out;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function stream(box, paras) {
    var caret = el('span', 'caret');
    var jobs = [];
    paras.forEach(function (t) {
      var p = el('p');
      segments(t).forEach(function (sg) {
        var n = sg.k === 'b' ? el('strong') : sg.k === 'a' ? el('a') : doc.createTextNode('');
        if (sg.k === 'a') { n.href = sg.href; if (sg.dl) n.setAttribute('download', 'Charan-Neelam-Resume.pdf'); if (/^https/.test(sg.href)) { n.target = '_blank'; n.rel = 'noopener'; } }
        jobs.push({ p: p, n: n, words: sg.s.match(/\S+\s*|\s+/g) || [] });
      });
      jobs.push({ p: p, end: true });
    });
    if (REDUCED) {
      jobs.forEach(function (j) { if (j.end) { box.appendChild(j.p); return; } if (j.n.nodeType === 3) j.n.textContent = j.words.join(''); else j.n.textContent = j.words.join(''); j.p.appendChild(j.n); });
      return Promise.resolve();
    }
    var i = 0, w = 0, cur = null;
    return new Promise(function (done) {
      function tick() {
        var n = stopNow ? 1e9 : 2;
        while (n-- > 0 && i < jobs.length) {
          var j = jobs[i];
          if (j.p !== cur) { cur = j.p; box.appendChild(cur); }
          if (j.end) { i++; w = 0; continue; }
          if (!j.n.parentNode) j.p.appendChild(j.n);
          if (w < j.words.length) {
            if (j.n.nodeType === 3) j.n.appendData(j.words[w]); else j.n.textContent += j.words[w];
            w++;
          }
          if (w >= j.words.length) { i++; w = 0; }
        }
        if (cur) cur.appendChild(caret);
        toBottom();
        if (i < jobs.length) setTimeout(tick, 34); else { caret.remove(); done(); }
      }
      tick();
    });
  }

  function addUser(q) {
    var m = el('div', 'msg user'); m.appendChild(el('div', 'bubble', q)); thread.appendChild(m);
  }
  function addBot() {
    var m = el('div', 'msg bot');
    var av = el('span', 'av-w'); var avi = el('img', 'av'); avi.src = FACE; avi.alt = ''; avi.width = 32; avi.height = 32; av.appendChild(avi);
    var body = el('div', 'body');
    body.appendChild(el('p', 'who', 'Charan'));
    var think = el('div', 'think'); var dots = el('span', 'dots'); dots.innerHTML = '<i></i><i></i><i></i>';
    var lab = el('span', '', 'Searching my notes');
    think.appendChild(dots); think.appendChild(lab);
    var bubble = el('div', 'bubble-b'); bubble.appendChild(think);
    body.appendChild(bubble);
    m.appendChild(av); m.appendChild(body); thread.appendChild(m);
    m.classList.add('thinking');
    return { m: m, body: body, bubble: bubble, think: think, lab: lab };
  }

  /* ---------- project sheet: the tapped card grows into a glass panel (one element, FLIP), and shrinks back on close ---------- */
  var sheetFrom = null;
  function techOf(text) {
    var m = /Built with ([^;]+?)(?:;|\.\s|\.$)/.exec(text || ''); if (!m) return [];
    return m[1].split(/,\s*|\s+and\s+/).map(function (s) { return s.trim(); }).filter(Boolean);
  }
  function statsOf(pr) {
    var w = el('div', 'p-stats');
    pr.stats.forEach(function (s) { var d = el('div'); d.appendChild(el('b', '', s[0])); d.appendChild(el('span', '', s[1])); w.appendChild(d); });
    return w;
  }
  function openSheet(pr, from) {
    var sh = $('sheet'), panel = $('sheet-panel'), body = $('sheet-body');
    var what = pass[pr.ids[0]], how = pass[pr.how || pr.ids[1]];
    var lead = what ? what.text.replace(/^[^:]+:\s*/, '').replace(/\s*Built with[\s\S]*$/, '') : '';
    var cap = function (s) { return s.charAt(0).toUpperCase() + s.slice(1); }; lead = cap(lead);
    $('sheet-img').src = pr.img; $('sheet-img').alt = 'Screenshot of ' + pr.name;
    body.innerHTML = ''; var wrap = el('div', 'sheet-in');
    if (pr.flagship) wrap.appendChild(el('span', 'flag', 'Flagship project'));
    var h = el('h2', '', pr.name); h.id = 'sheet-h'; wrap.appendChild(h);
    if (lead) wrap.appendChild(el('p', '', lead));
    if (pr.stats) {
      wrap.appendChild(statsOf(pr));
      var res = pass[pr.ids[1]]; if (res) wrap.appendChild(el('p', 'fine-print', res.text.replace(/^[^:]+:\s*/, '')));
    }
    if (how) { wrap.appendChild(el('div', 'lab', 'How it works')); wrap.appendChild(el('p', '', how.text)); }
    var tech = techOf(what && what.text);
    if (tech.length) { wrap.appendChild(el('div', 'lab', 'Built with')); var tw = el('div', 'sheet-tech'); tech.forEach(function (x) { tw.appendChild(el('span', '', cap(x))); }); wrap.appendChild(tw); }
    var acts = el('div', 'sheet-acts');
    if (pr.demo) { var d = el('a', 'main', 'Open the live demo ↗'); d.href = pr.demo; if (/^https/.test(pr.demo)) { d.target = '_blank'; d.rel = 'noopener'; } acts.appendChild(d); }
    var cd = el('a', pr.demo ? '' : 'main', 'View the code ↗'); cd.href = pr.code; cd.target = '_blank'; cd.rel = 'noopener'; acts.appendChild(cd);
    if (pr.video) { var vd = el('a', '', 'Watch the walkthrough ↗'); vd.href = pr.video; vd.target = '_blank'; vd.rel = 'noopener'; acts.appendChild(vd); }
    var ak = el('button', '', 'Ask about it'); ak.type = 'button';
    ak.addEventListener('click', function () { closeSheet(true); ask('Tell me about ' + pr.name); });
    acts.appendChild(ak); wrap.appendChild(acts); body.appendChild(wrap);
    sheetFrom = from; sh.hidden = false; sh.classList.remove('closing'); doc.body.style.overflow = 'hidden';
    panel.scrollTop = 0;
    if (!REDUCED && from && panel.animate) {
      var a = from.getBoundingClientRect(), b = panel.getBoundingClientRect();
      panel.animate([
        { transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + (a.width / b.width) + ',' + (a.height / b.height) + ')', opacity: .4 },
        { transform: 'none', opacity: 1 }
      ], { duration: 480, easing: 'cubic-bezier(.32,.72,0,1)' });
    }
    $('sheet-x').focus({ preventScroll: true });
  }
  function closeSheet(silent) {
    var sh = $('sheet'), panel = $('sheet-panel');
    if (sh.hidden) return;
    function done() { sh.hidden = true; sh.classList.remove('closing'); doc.body.style.overflow = ''; if (!silent && sheetFrom && sheetFrom.isConnected) sheetFrom.focus({ preventScroll: true }); }
    sh.classList.add('closing');
    if (!REDUCED && sheetFrom && sheetFrom.isConnected && panel.animate) {
      var a = sheetFrom.getBoundingClientRect(), b = panel.getBoundingClientRect();
      panel.animate([
        { transform: 'none', opacity: 1 },
        { transform: 'translate(' + (a.left - b.left) + 'px,' + (a.top - b.top) + 'px) scale(' + (a.width / b.width) + ',' + (a.height / b.height) + ')', opacity: 0 }
      ], { duration: 260, easing: 'cubic-bezier(.7,0,.84,0)' }).onfinish = done;
    } else done();
  }
  $('sheet-x').addEventListener('click', function () { closeSheet(); });
  $('sheet-scrim').addEventListener('click', function () { closeSheet(); });
  doc.addEventListener('keydown', function (e) {
    var sh = $('sheet'); if (sh.hidden) return;
    if (e.key === 'Escape') { e.preventDefault(); closeSheet(); }
    else if (e.key === 'Tab') {
      var f = Array.prototype.filter.call($('sheet-panel').querySelectorAll('button,a[href]'), function (n) { return n.offsetParent !== null; });
      if (!f.length) return; var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });

  function finish(b, a) {
    if (a.cards && a.cards.length) {
      var cards = el('div', 'cards');
      a.cards.forEach(function (pr) {
        /* cards stay inside this chat: a click asks about that project */
        var c = el('button', 'card'); c.type = 'button'; c.setAttribute('aria-haspopup', 'dialog');
        c.addEventListener('click', function () { openSheet(pr, c); });
        /* the grid gets an animated cover; a single project keeps its real screenshot */
        var img = a.cards.length > 1 && window.ProjectCover ? window.ProjectCover(pr.name) : null;
        if (!img) { img = el('img'); img.src = pr.img; img.alt = ''; img.loading = 'lazy'; img.width = 320; img.height = 180; }
        var d = el('div'), lead = pr.flagship && a.cards.length > 1;
        if (lead) { c.classList.add('lead'); d.appendChild(el('span', 'flag', 'Flagship project')); }
        d.appendChild(el('b', '', pr.name));
        if (lead) { d.appendChild(el('p', '', pr.blurb)); d.appendChild(statsOf(pr)); }
        if (a.cards.length > 1) { var meta = el('span', 'meta'); if (pr.demo) meta.appendChild(el('span', '', 'Live demo')); meta.appendChild(el('span', '', 'Code')); d.appendChild(meta); } c.appendChild(img); c.appendChild(d); cards.appendChild(c);
      });
      b.body.appendChild(cards);
      if (a.cards.length === 1) {
        var pr0 = a.cards[0], links = el('div', 'sources');
        [pr0.demo ? ['Open the live demo', pr0.demo] : null, ['View the code', pr0.code]].forEach(function (x) {
          if (!x) return; var l = el('a', 'src', x[0]); l.href = x[1]; if (/^https/.test(x[1])) { l.target = '_blank'; l.rel = 'noopener'; } links.appendChild(l);
        });
        b.body.appendChild(links);
      }
    }
    if (a.sources && a.sources.length && !(a.cards && a.cards.length)) {
      var s = el('div', 'sources');
      a.sources.forEach(function (x) { s.appendChild(el('span', 'src', 'From: ' + x.label)); });
      b.body.appendChild(s);
    }
    var tools = el('div', 'tools');
    var copy = el('button', 'tool'); copy.type = 'button';
    copy.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg><span>Copy</span>';
    copy.addEventListener('click', function () {
      var txt = a.paras.join('\n\n');
      (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(function () { copy.lastChild.textContent = 'Copied'; setTimeout(function () { copy.lastChild.textContent = 'Copy'; }, 1500); }, function () {});
    });
    tools.appendChild(copy);
    if (voice.ok) {
      var rd = el('button', 'tool'); rd.type = 'button';
      rd.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 8.5a5 5 0 0 1 0 7"/></svg><span>Read aloud</span>';
      rd.addEventListener('click', function () {
        if (rd.classList.contains('on')) { voice.stop(); return; }
        voice.say(a.paras.join('\n'), rd, a.lang);
      });
      tools.appendChild(rd);
    }
    var sh = el('button', 'tool'); sh.type = 'button';
    sh.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.5 13.5 15.5 17.5M15.5 6.5l-7 4"/><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/></svg><span>Share</span>';
    sh.addEventListener('click', function () {
      var url = location.origin + location.pathname + '?q=' + encodeURIComponent(b.q || '');
      var ok = function () { sh.lastChild.textContent = 'Link copied'; setTimeout(function () { sh.lastChild.textContent = 'Share'; }, 1600); };
      if (navigator.share && matchMedia('(pointer:coarse)').matches) navigator.share({ title: 'Charan Neelam', text: b.q, url: url }).catch(function () {});
      else if (navigator.clipboard) navigator.clipboard.writeText(url).then(ok, function () {});
    });
    tools.appendChild(sh);
    if (a.mode === 'hybrid' || a.mode === 'keyword') tools.appendChild(el('span', 'mode mono', a.mode === 'hybrid' ? 'Found by AI search' : 'Found by keyword'));
    else if (a.mode === 'notes') tools.appendChild(el('span', 'mode mono', 'Quoted from my notes'));
    b.body.appendChild(tools);
    setSuggest(a.follow);
    b.m.classList.add('done');
    if (a.note) {
      var nt = el('p', 'tr-note', a.note);
      if (a.offer) {
        /* a second download needs its own click, so offer it; after this the pack is saved and answers translate on their own */
        var tb = el('button', 'tr-go', 'Translate to ' + (LANG_NAME[a.offer] || a.offer)); tb.type = 'button';
        tb.addEventListener('click', function () {
          var lang = a.offer, box = b.bubble.querySelector('.text');
          tb.disabled = true; tb.textContent = 'Translating\u2026';
          translator('en', lang).then(function (T) {
            return Promise.all(a.paras.map(function (p) { return T.translate(p); }));
          }).then(function (ps) {
            var pe = box.querySelectorAll('p');
            ps.forEach(function (s, i) { if (pe[i]) pe[i].textContent = s; });
            box.lang = lang; a.paras = ps; a.lang = lang;
            nt.textContent = 'Translated from ' + (LANG_NAME[lang] || lang) + ' on your device. My notes are in English, so the wording is a machine translation of what they say.';
          }, function () { tb.disabled = false; tb.textContent = 'Couldn\u2019t translate. Try again'; });
        });
        nt.appendChild(doc.createTextNode(' ')); nt.appendChild(tb);
      }
      b.body.insertBefore(nt, b.body.querySelector('.tools'));
    }
    if (a.fx === 'confetti') confetti(b.m.querySelector('.av-w'));
    if (talkMode.on) voice.say(a.paras.join('\n'), null, a.lang, b.m, talkMode.again);
    else if (voice.on) voice.say(a.paras.join('\n'), null, a.lang, b.m);
    mailBtn();
    toBottom();
  }

  var talkMode = { on: false, again: function () {} };
  function setBusy(v) { busy = v; form.classList.toggle('busy', v); send.setAttribute('aria-label', v ? 'Stop' : 'Send'); send.disabled = !v && !input.value.trim(); }

  function ask(q) {
    q = String(q || '').trim();
    if (!q || busy) return;
    app.classList.add('chatting');
    asked[norm(q)] = 1;
    input.value = ''; grow();
    stopNow = false; stick = true;
    setBusy(true);
    addUser(q);
    voice.stop();
    var b = addBot(); b.q = q;
    toBottom(true);
    loadModel();
    var t0 = performance.now();
    var slow = setTimeout(function () { b.lab.textContent = 'Still searching my notes'; }, 2500);
    var lang = langOf(q);
    if (lang !== 'en') b.lab.textContent = 'Translating your question';
    translated(q, lang).then(function (a) {
      clearTimeout(slow);
      var spent = performance.now() - t0;
      return wait(Math.max(0, 420 - spent)).then(function () {
        b.think.remove();
        b.m.classList.remove('thinking'); b.m.classList.add('typing');
        var box = el('div', 'text'); b.bubble.appendChild(box);
        if (a.lang && a.lang !== 'en') box.lang = a.lang;
        return stream(box, a.paras).then(function () { b.m.classList.remove('typing'); finish(b, a); });
      });
    }, function () {
      clearTimeout(slow);
      b.think.remove(); b.m.classList.remove('thinking');
      var box = el('div', 'text'); b.bubble.appendChild(box);
      box.appendChild(el('p', '', 'My notes did not load. Please check your connection and try again.'));
      b.m.classList.add('done');
    }).then(function () { setBusy(false); if (talkMode.on) talkMode.settled(); else if (!matchMedia('(pointer:coarse)').matches) input.focus(); });
  }

  /* ---------- composer ---------- */
  function grow() { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 200) + 'px'; form.classList.toggle('typed', !!input.value.trim()); if (!busy) send.disabled = !input.value.trim(); }
  input.addEventListener('input', grow);
  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); ask(input.value); }
  });
  input.addEventListener('focus', function () { loadIndex(); loadModel(); }, { once: true });
  form.addEventListener('submit', function (e) { e.preventDefault(); if (busy) { stopNow = true; voice.stop(); return; } ask(input.value); });
  doc.addEventListener('keydown', function (e) {
    if (e.key === '/' && doc.activeElement !== input && !/INPUT|TEXTAREA/.test(doc.activeElement.tagName)) { e.preventDefault(); input.focus(); }
  });

  /* ---------- suggested questions under the box (like ChatGPT / Claude): openers first, then follow-ups that fit the last answer ---------- */
  var OPENERS = ['What have you built at Capital One?', 'Tell me about RepoPilot', 'Can a small model pick the right Python patch?', 'How do you evaluate LLMs?', 'What are your skills?', 'Tell me about your retrieval benchmark', 'Tell me about Incident Room'];
  var SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';
  function setSuggest(list) {
    var row = $('suggest'); if (!row) return;
    var qs = (list && list.length ? list.slice() : []);
    OPENERS.forEach(function (q) { if (qs.length < 4 && qs.indexOf(q) < 0 && !asked[norm(q)]) qs.push(q); });
    row.textContent = '';
    qs.slice(0, 4).forEach(function (q, i) {
      var c = el('button', 'sg'); c.type = 'button'; c.style.animationDelay = (i * 50) + 'ms';
      c.innerHTML = SPARK; c.appendChild(doc.createTextNode(q));
      c.addEventListener('click', function () { ask(q); });
      row.appendChild(c);
    });
    row.scrollLeft = 0;
  }

  /* ---------- voice: speak answers (speechSynthesis) and ask by voice (SpeechRecognition); both run in the browser ---------- */
  var voice = (function () {
    var ss = window.speechSynthesis, ok = !!(ss && window.SpeechSynthesisUtterance), btn = $('speak'), cur = null, pick = null;
    /* the most human-sounding voice the device has: neural "Natural"/"Online" voices (Edge, Windows 11),
       then enhanced Apple voices, then Google's, then the older Windows ones. A male voice, since it speaks as Charan. */
    function choose() {
      var vs = ok ? ss.getVoices() : []; if (!vs.length) return null;
      var en = vs.filter(function (v) { return /^en(-|_)(US|GB|IN|CA|AU)/i.test(v.lang) || /^en$/i.test(v.lang); });
      if (!en.length) en = vs.filter(function (v) { return /^en/i.test(v.lang); });
      var pref = [
        /(andrew|brian|christopher|guy|eric|roger|steffan|davis|ryan|prabhat).*(natural|online)/i,
        /(natural|online).*(andrew|brian|christopher|guy|eric|roger|steffan|davis|ryan|prabhat)/i,
        /(evan|nathan|aaron|tom|alex|daniel|rishi).*(premium|enhanced)/i,
        /\b(natural|online)\b/i,
        /(premium|enhanced)/i,
        /google uk english male/i, /google us english/i,
        /\b(aaron|alex|daniel|rishi|tom|evan|nathan)\b/i,
        /microsoft mark/i, /microsoft guy/i, /microsoft david/i
      ];
      for (var i = 0; i < pref.length; i++) { var m = en.filter(function (v) { return pref[i].test(v.name); })[0]; if (m) return m; }
      return en.filter(function (v) { return v.localService === false; })[0] || en[0] || vs[0];
    }
    if (ok) { pick = choose(); ss.onvoiceschanged = function () { pick = choose(); }; }

    /* say things the way a person would: no slashes, plus signs or unit symbols read out letter by letter */
    var SAY = [
      [/:\s*resume\.pdf\.?/g, '.'],
      [/https?:\/\/\S+/g, ''],
      [/ncharan1199@gmail\.com/g, 'n charan 11 99, at gmail dot com'],
      [/in\/charanneelam/g, 'Charan Neelam'],
      [/charanneelam123-dot/g, 'charan neelam 1 2 3 dash dot'],
      [/(\d+)K\+/g, 'more than $1 thousand'], [/(\d+)K\b/g, '$1 thousand'],
      [/(\d+)\+/g, 'more than $1'],
      [/(\d+(?:\.\d+)?) ms\b/g, '$1 milliseconds'], [/\bp95\b/g, '95th percentile'],
      [/(\d+) TB\b/g, '$1 terabyte'],
      [/(\d+) of (\d+)/g, '$1 out of $2'],
      [/\bRepoPilot\b/g, 'Repo Pilot'], [/\bGPT-6\.3\b/g, 'G P T 6 point 3'],
      [/\bAI\/ML\b/g, 'AI and ML'], [/\bCI\/CD\b/g, 'C I C D'],
      [/\bM\.S\./g, 'Master’s'], [/\bB\.Tech\b/g, 'B Tech'],
      [/\bRAG\b/g, 'rag'], [/\bLLMs\b/g, 'L L Ms'], [/\bLLM\b/g, 'L L M'],
      [/\bFastAPI\b/g, 'Fast API'], [/\bPySpark\b/g, 'Pie Spark'], [/\bSQLite\b/g, 'S Q Lite'],
      [/\bPostgreSQL\b/g, 'Postgres'], [/\bMongoDB\b/g, 'Mongo D B'], [/\bLangGraph\b/g, 'Lang Graph'],
      [/\bXGBoost\b/g, 'X G Boost'], [/\bMLflow\b/g, 'M L flow'], [/\bMLOps\b/g, 'M L Ops'], [/ --now\b/g, ' now'],
      [/\bTF-IDF\b/g, 'T F I D F'], [/\bBM25\b/g, 'B M 25'], [/\bLlama 3\.2\b/g, 'Llama 3 point 2'],
      [/\s*\(Wasmtime\)/g, ', using Wasmtime,'], [/\barXiv\b/g, 'archive'], [/\bXIMAX\b/g, 'Zy-max'],
      [/\bREST\b/g, 'rest'], [/\bF2\b/g, 'F 2'], [/\bUS\b/g, 'U S'],
      [/\s*\(([^)]*)\)/g, ', $1,'], [/:\s/g, ', '], [/;\s/g, '. '], [/\s+/g, ' ']
    ];
    function speakable(s) { SAY.forEach(function (r) { s = s.replace(r[0], r[1]); }); return s.trim(); }
    /* one utterance per sentence: natural pauses between them, and Chrome no longer cuts long answers off */
    function chunks(text) {
      var out = [];
      String(text).split(/\n+/).forEach(function (para) {
        speakable(para).split(/(?<=[.!?])\s+(?=[A-Z0-9"\u201c])/).forEach(function (sn) { sn = sn.trim(); if (sn) out.push(sn); });
      });
      return out;
    }
    function mark(b, v) { if (b) { b.classList.toggle('on', v); var s = b.querySelector('span'); if (s) s.textContent = v ? 'Stop reading' : 'Read aloud'; } if (btn) btn.classList.toggle('talking', v); }
    /* recorded voice: every fixed reply was recorded once with a natural voice (Kokoro, "Michael"), stored under a hash
       of its exact text. Paragraphs with a recording play it; anything else (translations) uses the device voice. */
    var clips = {}, VOICE_DIR = 'a/voice/';
    fetch(VOICE_DIR + 'index.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (d) {
      if (d && d.clips) d.clips.forEach(function (h) { clips[h] = 1; });
    }).catch(function () {});
    function hash(s) { var h = 0x811c9dc5; for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); }
    /* while an answer is read: its avatar moves with the loudness of the voice, and the paragraph being read is lit */
    var talk = (function () {
      var REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
      var msg = null, av = null, ac = null, an = null, buf = null, raf = 0, lvl = 0, sounding = false;
      function frame(now) {
        raf = requestAnimationFrame(frame);
        var v = 0;
        if (an) { an.getByteTimeDomainData(buf); var s = 0; for (var k = 0; k < buf.length; k++) { var d = (buf[k] - 128) / 128; s += d * d; } v = Math.min(1, Math.sqrt(s / buf.length) * 5); }
        /* no sound data (device voice, or the browser kept audio out of the analyser): a syllable-like flap instead */
        else if (sounding) v = Math.max(0, .45 + .35 * Math.sin(now / 95) * Math.sin(now / 37 + 1.3));
        lvl += (v - lvl) * (v > lvl ? .55 : .18);
        if (av) av.style.setProperty('--amp', lvl.toFixed(3));
      }
      return {
        start: function (m) {
          this.stop(); msg = m; if (!msg) return;
          av = msg.querySelector('.av-w'); msg.classList.add('speaking');
          if (!REDUCED && !raf) raf = requestAnimationFrame(frame);
        },
        para: function (p) {
          if (!msg) return;
          var ps = msg.querySelectorAll('.text p');
          Array.prototype.forEach.call(ps, function (el, k) { el.classList.toggle('reading', k === p); });
          var el = ps[p];
          if (el) { var r = el.getBoundingClientRect(), tr = thread.getBoundingClientRect(); if (r.top < tr.top + 8 || r.bottom > tr.bottom - 8) el.scrollIntoView({ block: 'center', behavior: REDUCED ? 'auto' : 'smooth' }); }
        },
        /* route recorded audio through an analyser; if the audio context isn't running, the clip plays untouched */
        listen: function (a) {
          an = null; sounding = false;
          a.addEventListener('playing', function () { sounding = true; });
          a.addEventListener('pause', function () { sounding = false; });
          a.addEventListener('ended', function () { sounding = false; });
          if (REDUCED || !msg) return;
          try {
            if (!ac) { var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; ac = new AC(); }
            if (ac.state !== 'running') { ac.resume(); if (ac.state !== 'running') return; }
            var src = ac.createMediaElementSource(a), x = ac.createAnalyser();
            x.fftSize = 512; buf = new Uint8Array(x.fftSize);
            src.connect(x); x.connect(ac.destination); an = x;
          } catch (e) { an = null; }
        },
        /* called from a tap, so the browser lets the audio context start (needed for the avatar to follow the voice later) */
        unlock: function () {
          if (REDUCED) return;
          try { if (!ac) { var AC = window.AudioContext || window.webkitAudioContext; if (AC) ac = new AC(); } if (ac && ac.state !== 'running') ac.resume(); } catch (e) {}
        },
        /* the device voice gives no sound data, so the avatar uses a gentle talking loop instead */
        tts: function (on) { sounding = on; if (msg) msg.classList.toggle('speaking-tts', on); },
        stop: function () {
          if (raf) { cancelAnimationFrame(raf); raf = 0; }
          an = null; lvl = 0; sounding = false;
          if (av) av.style.removeProperty('--amp');
          if (msg) { msg.classList.remove('speaking', 'speaking-tts'); Array.prototype.forEach.call(msg.querySelectorAll('.text p.reading'), function (el) { el.classList.remove('reading'); }); }
          msg = av = null;
        }
      };
    })();
    var run = 0, audio = null;
    function plan(text, lang) {
      var items = [];
      var n = 0;
      String(Array.isArray(text) ? text.join('\n') : text).split(/\n+/).forEach(function (para) {
        para = para.trim(); if (!para) return;
        var p = n++;
        if (lang && lang !== 'en') { items.push({ t: para, p: p }); return; }
        var h = hash(para);
        if (clips[h]) items.push({ a: VOICE_DIR + h + '.mp3', t: para, p: p });
        else chunks(para).forEach(function (sn) { items.push({ t: sn, said: true, p: p }); });
      });
      return items;
    }
    var api = {
      ok: ok || true, on: false, speakable: speakable,
      say: function (text, from, lang, msg, after) {
        api.stop();
        var id = ++run, items = plan(text, lang);
        cur = from || null; mark(cur, true);
        talk.start(msg || (from && from.closest('.msg')) || null);
        var i = 0;
        function done() { if (id === run) { mark(cur, false); cur = null; talk.stop(); if (after) after(); } }
        function tts(it) {
          if (!ok) { next(); return; }
          var u = new SpeechSynthesisUtterance(it.said ? it.t : (lang && lang !== 'en' ? it.t : speakable(it.t)));
          if (lang && lang !== 'en') u.lang = lang; else if (pick) { u.voice = pick; u.lang = pick.lang; }
          var natural = pick && /natural|online|premium|enhanced/i.test(pick.name);
          u.rate = natural ? 1 : 0.95; u.pitch = 1;
          u.onstart = function () { talk.tts(true); };
          u.onend = function () { talk.tts(false); setTimeout(next, 120); };
          u.onerror = done;
          ss.speak(u);
        }
        function next() {
          if (id !== run) return;
          if (i >= items.length) { done(); return; }
          var it = items[i++];
          talk.para(it.p);
          if (!it.a) { tts(it); return; }
          audio = new Audio(it.a); audio.preload = 'auto';
          talk.listen(audio);
          audio.onended = function () { setTimeout(next, 180); };
          /* a missing file fires both the error event and the play() rejection: speak it once. Pausing early is not a failure. */
          var fell = false, fall = function () { if (!fell && id === run) { fell = true; audio = null; tts(it); } };
          audio.onerror = fall;
          var pr = audio.play(); if (pr && pr.catch) pr.catch(function (e) { if (!e || e.name !== 'AbortError') fall(); });
        }
        next();
      },
      unlock: function () { talk.unlock(); },
      pause: function () { if (audio) audio.pause(); else if (ok) ss.pause(); },
      resume: function () { if (audio) { if (!audio.ended) audio.play().catch(function () {}); } else if (ok) ss.resume(); },
      /* how far through the recording we are, 0 to 1; null when there is no recording to measure */
      progress: function () { return audio && audio.duration ? audio.currentTime / audio.duration : null; },
      active: function () { return !!cur || !!audio && !audio.paused || (ok && (ss.speaking || ss.pending)); },
      stop: function () { run++; if (audio) { audio.pause(); audio = null; } if (ok && (ss.speaking || ss.pending)) ss.cancel(); if (ok && ss.paused) ss.resume(); mark(cur, false); cur = null; talk.stop(); }
    };
    if (!btn) return api;
    try { api.on = localStorage.getItem('voice-on') === '1'; } catch (e) {}
    function sync() { btn.setAttribute('aria-pressed', api.on ? 'true' : 'false'); btn.setAttribute('aria-label', api.on ? 'Stop reading answers aloud' : 'Read answers aloud'); btn.title = btn.getAttribute('aria-label'); }
    sync();
    btn.addEventListener('click', function () {
      api.on = !api.on; sync();
      try { localStorage.setItem('voice-on', api.on ? '1' : '0'); } catch (e) {}
      if (!api.on) api.stop();
      else { var last = thread.querySelector('.msg.bot.done:last-of-type .text'); if (last) api.say(Array.prototype.map.call(last.querySelectorAll('p'), function (p) { return p.textContent; }).join('\n'), null, last.lang || 'en', last.closest('.msg')); }
    });
    return api;
  })();

  (function () {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, mic = $('mic'), note = $('voice-note'), box = form.querySelector('.box');
    if (!SR || !mic) return;
    mic.hidden = false;
    var rec = null, live = false, base = '', said = '', ph = input.getAttribute('placeholder');
    function stopUI() { live = false; mic.classList.remove('on'); mic.setAttribute('aria-pressed', 'false'); mic.setAttribute('aria-label', 'Ask by voice'); box.classList.remove('listening'); input.setAttribute('placeholder', ph); }
    function start() {
      if (busy) return;
      voice.stop();
      rec = new SR(); rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      base = input.value ? input.value.replace(/\s*$/, ' ') : ''; said = '';
      rec.onresult = function (e) {
        var fin = '', tmp = '';
        for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript; else tmp += e.results[i][0].transcript; }
        said = (fin + tmp).trim(); input.value = base + said; grow();
      };
      rec.onerror = function (e) {
        note.textContent = e.error === 'not-allowed' || e.error === 'service-not-allowed' ? 'Microphone access is blocked. Allow it in your browser to ask by voice.' : e.error === 'no-speech' ? 'I didn’t hear anything. Tap the mic and try again.' : 'Voice input stopped. Try again or type your question.';
        setTimeout(function () { note.textContent = ''; }, 4500);
      };
      rec.onend = function () { var go = live && said; stopUI(); if (go) ask(input.value); };
      try { rec.start(); } catch (e) { return; }
      live = true; note.textContent = '';
      mic.classList.add('on'); mic.setAttribute('aria-pressed', 'true'); mic.setAttribute('aria-label', 'Stop listening');
      box.classList.add('listening'); input.setAttribute('placeholder', 'Listening…');
    }
    mic.addEventListener('click', function () { if (live && rec) { rec.stop(); } else start(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && live && rec) { said = ''; rec.abort(); } });
  })();

  /* ---------- hands-free voice chat: listen, answer out loud, listen again, until the visitor ends it ---------- */
  (function () {
    var SR = window.SpeechRecognition || window.webkitSpeechRecognition, btn = $('talk'), bar = $('talk-bar'), state = $('talk-state'), end = $('talk-end'), note = $('voice-note');
    if (!SR || !btn) return;
    btn.hidden = false; form.classList.add('can-talk');
    var rec = null, quiet = 0, said = '', speaking = false, ph = input.getAttribute('placeholder');
    function show(s, cls) { state.textContent = s; bar.className = 'talk-bar ' + (cls || ''); input.setAttribute('placeholder', cls === 'speak' ? 'Speaking… tap End to stop' : cls === 'think' ? 'Thinking…' : 'Listening…'); }
    function listen() {
      if (!talkMode.on || busy) return;
      voice.stop(); said = '';
      try { if (rec) rec.abort(); } catch (e) {}
      rec = new SR(); rec.lang = 'en-US'; rec.interimResults = true; rec.continuous = false; rec.maxAlternatives = 1;
      rec.onresult = function (e) {
        var s = ''; for (var i = 0; i < e.results.length; i++) s += e.results[i][0].transcript;
        said = s.trim(); input.value = said; grow(); show(said ? 'Hearing you…' : 'Listening…', 'hear');
      };
      rec.onerror = function (e) {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { stop('Microphone access is blocked. Allow it in your browser to talk with me.'); }
      };
      rec.onend = function () {
        rec = null;
        if (!talkMode.on) return;
        if (said) {
          quiet = 0;
          if (/^(stop|end|bye|goodbye|good bye|that'?s all|thanks,? that'?s all|exit|quit)\b[ .!]*$/i.test(said)) { input.value = ''; grow(); stop('Voice chat ended. Talk to you soon.'); return; }
          show('Thinking…', 'think'); speaking = true;
          ask(said);
          return;
        }
        quiet++;
        if (quiet >= 2) { stop('Voice chat paused because I didn’t hear anything. Tap the wave button to start again.'); return; }
        setTimeout(listen, 250);
      };
      try { rec.start(); } catch (e) { setTimeout(listen, 400); return; }
      show('Listening…', 'listen');
    }
    function start() {
      if (talkMode.on) return;
      voice.unlock();
      talkMode.on = true; quiet = 0;
      bar.hidden = false; btn.setAttribute('aria-pressed', 'true'); app.classList.add('talking-mode');
      note.textContent = '';
      listen();
    }
    function stop(msg) {
      if (!talkMode.on) return;
      talkMode.on = false; speaking = false;
      try { if (rec) rec.abort(); } catch (e) {}
      rec = null; voice.stop();
      bar.hidden = true; btn.setAttribute('aria-pressed', 'false'); app.classList.remove('talking-mode');
      input.setAttribute('placeholder', ph);
      if (msg) { note.textContent = msg; setTimeout(function () { if (note.textContent === msg) note.textContent = ''; }, 5000); }
    }
    talkMode.again = function () { speaking = false; if (talkMode.on) setTimeout(listen, 350); };
    /* the answer finished; if nothing is being read (it failed to load), go back to listening */
    talkMode.settled = function () { setTimeout(function () { if (talkMode.on && !voice.active()) { speaking = false; listen(); } else if (talkMode.on) show('Speaking…', 'speak'); }, 60); };
    btn.addEventListener('click', start);
    end.addEventListener('click', function () { stop(); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape' && talkMode.on) stop(); });
    input.addEventListener('keydown', function () { if (talkMode.on) stop(); });
    $('mic') && $('mic').addEventListener('click', function () { if (talkMode.on) stop(); }, true);
  })();

  setSuggest(null);

  /* ---------- other languages: detect the script (or common words), translate the question with the browser's
     built-in on-device Translator, answer from the English notes, translate the quoted answer back and say so ---------- */
  var LANG_NAME = { hi: 'Hindi', te: 'Telugu', ta: 'Tamil', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', bn: 'Bengali', gu: 'Gujarati', pa: 'Punjabi', ar: 'Arabic', zh: 'Chinese', ja: 'Japanese', ko: 'Korean', ru: 'Russian', es: 'Spanish', fr: 'French', de: 'German', pt: 'Portuguese' };
  function langOf(s) {
    if (/[ఀ-౿]/.test(s)) return 'te';
    if (/[஀-௿]/.test(s)) return 'ta';
    if (/[ಀ-೿]/.test(s)) return 'kn';
    if (/[ഀ-ൿ]/.test(s)) return 'ml';
    if (/[ঀ-৿]/.test(s)) return 'bn';
    if (/[઀-૿]/.test(s)) return 'gu';
    if (/[਀-੿]/.test(s)) return 'pa';
    if (/[ऀ-ॿ]/.test(s)) return 'hi';
    if (/[؀-ۿ]/.test(s)) return 'ar';
    if (/[぀-ヿ]/.test(s)) return 'ja';
    if (/[가-힯]/.test(s)) return 'ko';
    if (/[一-鿿]/.test(s)) return 'zh';
    if (/[Ѐ-ӿ]/.test(s)) return 'ru';
    var w = ' ' + s.toLowerCase().replace(/[¿?¡!.,]/g, ' ') + ' ';
    var hit = function (re) { return (w.match(re) || []).length; };
    var es = hit(/ (qué|que|dónde|donde|cómo|como|eres|tus|sobre|proyectos|trabajo|hola|cuál|cuáles|habilidades|experiencia|dime|vives|estás) /g);
    var fr = hit(/ (quels|quelles|où|êtes|vous|tes|vos|projets|travail|bonjour|compétences|parle|habites|es-tu) /g);
    var de = hit(/ (wo|wie|was|bist|sind|deine|ihre|projekte|arbeit|hallo|fähigkeiten|erzähl|wohnst|kommst) /g);
    var pt = hit(/ (onde|você|voce|seus|projetos|trabalho|olá|ola|habilidades|fala|mora) /g);
    var best = Math.max(es, fr, de, pt);
    if (best < 2 && !/[¿¡ñ]/.test(s)) return 'en';
    return es === best || /[¿¡ñ]/.test(s) ? 'es' : fr === best ? 'fr' : de === best ? 'de' : 'pt';
  }
  function within(p, ms) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no(new Error('timeout')); }, ms); })]); }
  function translator(from, to) {
    if (!('Translator' in window)) return Promise.reject(new Error('no translator'));
    /* create() must be called right away, inside the visitor's keypress or click, or Chrome won't download the
       language pack. A quick availability check runs alongside it so an unsupported pair (or a browser where the
       API never answers) falls back fast instead of leaving the chat waiting. */
    var made = within(Translator.create({ sourceLanguage: from, targetLanguage: to }), 30000);
    var check = within(Translator.availability({ sourceLanguage: from, targetLanguage: to }), 4000)
      .then(function (s) { if (s === 'unavailable') throw new Error('pair unavailable'); return new Promise(function () {}); });
    return Promise.race([made, check]);
  }
  function translated(q, lang) {
    if (lang === 'en') return answer(q);
    var name = LANG_NAME[lang] || 'that language';
    /* both translators start now, while the click still counts as a user gesture (needed if the model must download) */
    var tin = translator(lang, 'en'), tout = translator('en', lang);
    tout.catch(function () {});
    return tin.then(function (T) { return within(T.translate(q), 8000); }).then(function (en) {
      return answer(en).then(function (a) {
        return tout.then(function (T) {
          return within(Promise.all(a.paras.map(function (p) { return T.translate(p); })), 15000).then(function (ps) {
            a.paras = ps; a.lang = lang;
            a.note = 'Translated from ' + name + ' on your device. My notes are in English, so the wording is a machine translation of what they say.';
            return a;
          });
        }).catch(function (e) { try { console.info('Answer translation skipped:', e && (e.name + ' ' + e.message)); } catch (x) {} a.note = 'I understood your ' + name + ' question. My notes are in English, and translating the answer needs a one-time download.'; a.offer = lang; return a; });
      });
    }, function () {
      return { paras: ['I can see you asked in ' + name + '. This browser can’t translate on your device, so I can only answer in English here.', 'Ask me in English, or open this page in a recent version of Chrome, which can translate ' + name + ' for me.'], sources: [], cards: [], mode: 'none', follow: ['Tell me about yourself', 'Show me your projects'] };
    });
  }

  /* ---------- email this chat: turns the conversation into a short summary in the visitor's own mail app ---------- */
  function mailBtn() { var m = $('mail-chat'); if (m) m.hidden = !thread.querySelector('.msg.bot.done'); }
  (function () {
    var m = $('mail-chat'); if (!m) return;
    m.addEventListener('click', function () {
      var lines = ['A conversation with Charan Neelam’s portfolio chat (answers are quoted from his notes).', ''], n = 0;
      Array.prototype.forEach.call(thread.children, function (x) {
        if (x.classList.contains('user')) { lines.push('Q: ' + x.textContent.trim()); }
        else if (x.classList.contains('bot')) {
          var tx = x.querySelector('.text'); if (!tx) return;
          var s = Array.prototype.map.call(tx.querySelectorAll('p'), function (p) { return p.textContent.trim(); }).join(' ');
          if (s.length > 420) s = s.slice(0, 417).replace(/\s+\S*$/, '') + '...';
          lines.push('A: ' + s, ''); n++;
        }
      });
      lines.push('Contact: ' + EMAIL, 'LinkedIn: https://www.linkedin.com/in/charanneelam', 'Ask your own questions: ' + location.origin + location.pathname);
      var body = lines.join('\n');
      if (body.length > 1900) body = body.slice(0, 1850).replace(/\n[^\n]*$/, '') + '\n...\n\nThe full chat is longer: ' + location.origin + location.pathname;
      location.href = 'mailto:?subject=' + encodeURIComponent('Charan Neelam, AI/ML Engineer: ' + n + (n === 1 ? ' answer' : ' answers') + ' from his portfolio') + '&body=' + encodeURIComponent(body);
    });
  })();

  /* ---------- hidden extras: glass confetti, and the Konami code makes the avatar dance ---------- */
  function confetti(from) {
    if (REDUCED) return;
    var r = (from || doc.body).getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
    var cols = ['#9ec5ff', '#ffb8dc', '#ffd89a', '#a8f0d2', '#c9b6ff'];
    for (var i = 0; i < 26; i++) {
      var c = el('i', 'confetti'); c.style.left = x + 'px'; c.style.top = y + 'px'; c.style.background = cols[i % cols.length];
      doc.body.appendChild(c);
      var ang = Math.random() * Math.PI * 2, d = 70 + Math.random() * 110;
      c.animate([{ transform: 'translate(-50%,-50%) scale(.4)', opacity: 1 },
                 { transform: 'translate(' + (Math.cos(ang) * d - 5) + 'px,' + (Math.sin(ang) * d - 40) + 'px) scale(1) rotate(' + (Math.random() * 360) + 'deg)', opacity: 1, offset: .55 },
                 { transform: 'translate(' + (Math.cos(ang) * d * 1.15) + 'px,' + (Math.sin(ang) * d + 90) + 'px) scale(.8) rotate(' + (Math.random() * 720) + 'deg)', opacity: 0 }],
                { duration: 1300 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.3,1)' }).onfinish = (function (n) { return function () { n.remove(); }; })(c);
    }
  }
  (function () {
    var K = ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a'], i = 0;
    doc.addEventListener('keydown', function (e) {
      if (/INPUT|TEXTAREA/.test((doc.activeElement || {}).tagName || '')) return;
      var k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      i = k === K[i] ? i + 1 : (k === K[0] ? 1 : 0);
      if (i < K.length) return;
      i = 0;
      var t = app.classList.contains('chatting') ? thread.querySelector('.msg.bot:last-of-type .av-w') : $('avatar-in');
      if (!t) return;
      t.classList.remove('dance'); void t.offsetWidth; t.classList.add('dance');
      setTimeout(function () { t.classList.remove('dance'); }, 2600);
      confetti(t);
    });
    try { console.log('%cPsst. Try typing "sudo hire charan" in the chat, or the Konami code anywhere else.', 'color:#7c5cff;font-weight:600'); } catch (e) {}
  })();

  /* ---------- action pills and new chat ---------- */
  var app = $('app');
  Array.prototype.forEach.call(doc.querySelectorAll('[data-q]'), function (b) {
    b.addEventListener('click', function () { ask(b.getAttribute('data-q')); });
  });
  $('home').addEventListener('click', function (e) {
    if (!app.classList.contains('chatting')) return;
    e.preventDefault();
    if (busy) stopNow = true;
    while (thread.firstChild) thread.removeChild(thread.firstChild);
    app.classList.remove('chatting');
    asked = {};
    voice.stop(); setSuggest(null); mailBtn();
    history.replaceState(null, '', location.pathname);
    input.focus();
  });

  /* ---------- search (Ctrl/Cmd K): projects, topics and matching notes; picking one asks it in the chat ---------- */
  (function () {
    var spot = $('spot'), q = $('spot-q'), list = $('spot-list'), btn = $('search-btn');
    if (!spot) return;
    var MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    if (MAC) $('search-kbd').textContent = '⌘K';
    var ICON = {
      ask: '<svg viewBox="0 0 24 24"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
      play: '<svg viewBox="0 0 24 24"><path d="M8 5.5v13l10.5-6.5z"/></svg>',
      topic: '<svg viewBox="0 0 24 24"><path d="M4 6h16M4 12h16M4 18h10"/></svg>',
      note: '<svg viewBox="0 0 24 24"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/></svg>',
      /* project icons: a small glyph for what each one does, on a liquid-glass tile (no screenshots) */
      'p:RepoPilot': '<svg viewBox="0 0 24 24"><circle cx="6" cy="6" r="2.2"/><circle cx="6" cy="18" r="2.2"/><path d="M6 8.2v7.6M8.2 6H13a4 4 0 0 1 4 4v1"/><path d="M13.5 16.5l2.5 2.5 4.5-5"/></svg>',
      'p:AgentLab': '<svg viewBox="0 0 24 24"><path d="M8 8l-4 4 4 4M16 8l4 4-4 4"/><path d="M13.5 5l-3 14"/></svg>',
      'p:Agentic Platform': '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/><path d="M7 12h3M14 12h3"/><path d="M12 5v3M10.5 6.5L12 5l1.5 1.5"/></svg>',
      'p:Financial Document Intelligence': '<svg viewBox="0 0 24 24"><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/></svg>',
      'p:Incident Room': '<svg viewBox="0 0 24 24"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg>',
      'p:Real-Time Fraud Detection': '<svg viewBox="0 0 24 24"><path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/><path d="M12 8v5M12 16v.5"/></svg>',
      'p:LLM Evaluation and MLOps': '<svg viewBox="0 0 24 24"><path d="M4 7l2 2 3-3M4 15l2 2 3-3M12 8h8M12 16h8"/></svg>',
      'p:What Changed?': '<svg viewBox="0 0 24 24"><path d="M4 5h7v14H4zM13 5h7v14h-7z"/><path d="M6 10h3M15 10h3M15 13h3"/></svg>',
      link: '<svg viewBox="0 0 24 24"><path d="M9 19c-4 1.5-4-2-6-2.5m12 5v-3.5c0-1 .1-1.4-.5-2 2.8-.3 5.5-1.4 5.5-6a4.6 4.6 0 0 0-1.3-3.2 4.2 4.2 0 0 0-.1-3.2s-1-.3-3.4 1.3a11.6 11.6 0 0 0-6 0C6.8 2.8 5.8 3.1 5.8 3.1a4.2 4.2 0 0 0-.1 3.2A4.6 4.6 0 0 0 4.4 9.5c0 4.6 2.7 5.7 5.5 6-.6.6-.6 1.2-.5 2V21"/></svg>'
    };
    var BASE = [{ g: 'Quick', t: 'One-minute tour', s: 'My work, spoken with captions', run: function () { window.PlayTour(btn); }, ic: 'play' },
      { g: 'Quick', t: 'Recruiter summary', s: 'The short version of my work', q: 'Give me the recruiter summary', ic: 'ask' },
      { g: 'Quick', t: 'All projects', s: 'Eight open-source projects', q: 'Show me your projects', ic: 'ask' },
      { g: 'Quick', t: 'How to reach me', s: 'Email, LinkedIn and GitHub', q: 'How can I reach you?', ic: 'ask' }]
      .concat(PROJECTS.map(function (p) { return { g: 'Projects', t: p.name, s: p.demo ? 'Live demo and code' : 'Code on GitHub', q: 'Tell me about ' + p.name, ic: 'p:' + p.name, glass: 1 }; }))
      .concat(TOPICS.filter(function (x) { return x.label !== 'Recruiter' && x.label !== 'Contact'; })
        .map(function (x) { return { g: 'Topics', t: x.label, s: x.q, q: x.q, ic: 'topic' }; }))
      .concat([{ g: 'Links', t: 'GitHub', s: 'github.com/charanneelam123-dot', href: 'https://github.com/charanneelam123-dot', ic: 'link' }]);

    var items = [], sel = 0, opener = null;
    function norm(s) { return s.toLowerCase(); }
    function render(term) {
      var t = norm(term.trim());
      items = t ? BASE.filter(function (x) { return norm(x.t + ' ' + x.s).indexOf(t) >= 0; }) : BASE.slice();
      if (t.length > 1) {
        items.unshift({ g: 'Ask', t: 'Ask “' + term.trim() + '”', s: 'Answered from my notes', q: term.trim(), ic: 'ask' });
        if (idx) {
          var r = A.search(idx, term.trim());
          (r.ok ? r.hits : []).slice(0, 4).forEach(function (h) {
            var p = h.p; items.push({ g: 'From my notes', t: (p.text || '').replace(/\s+/g, ' ').slice(0, 90), s: p.source || '', q: p.ask || term.trim(), ic: 'note' });
          });
        }
      }
      sel = 0; draw();
    }
    function draw() {
      list.textContent = '';
      if (!items.length) { list.appendChild(el('li', 'spot-empty', 'Nothing matches. Press Enter to ask it anyway.')); return; }
      var last = '';
      items.forEach(function (x, i) {
        if (x.g !== last) { var g = el('li', 'spot-group', x.g); g.setAttribute('role', 'presentation'); list.appendChild(g); last = x.g; }
        var li = el('li', 'spot-item'); li.id = 'spot-o' + i; li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', i === sel ? 'true' : 'false');
        var ic = el('span', 'spot-ic' + (x.glass ? ' glass' : ''));
        if (x.img) { var im = el('img'); im.src = x.img; im.alt = ''; ic.appendChild(im); } else ic.innerHTML = ICON[x.ic] || ICON.ask;
        var tx = el('span', 'spot-tx'); tx.appendChild(el('b', '', x.t)); if (x.s) tx.appendChild(el('span', '', x.s));
        li.appendChild(ic); li.appendChild(tx); li.appendChild(el('span', 'spot-go', x.href ? 'Open ↗' : x.run ? 'Play' : 'Ask ↵'));
        li.addEventListener('mousemove', function () { if (sel !== i) { sel = i; mark(); } });
        li.addEventListener('click', function () { pick(i); });
        list.appendChild(li);
      });
      q.setAttribute('aria-activedescendant', 'spot-o' + sel);
    }
    function mark() {
      Array.prototype.forEach.call(list.querySelectorAll('.spot-item'), function (li, i) { li.setAttribute('aria-selected', i === sel ? 'true' : 'false'); });
      var cur = $('spot-o' + sel); if (cur) { cur.scrollIntoView({ block: 'nearest' }); q.setAttribute('aria-activedescendant', cur.id); }
    }
    function pick(i) {
      var x = items[i];
      if (!x) { var raw = q.value.trim(); if (raw) { close(true); ask(raw); } return; }
      if (x.run) { close(true); x.run(); return; }
      if (x.href) { window.open(x.href, '_blank', 'noopener'); close(); return; }
      close(true); ask(x.q);
    }
    function open() {
      opener = doc.activeElement; spot.hidden = false;
      var pr = spot.querySelector('.spot-panel').getBoundingClientRect(), br = btn.getBoundingClientRect();
      spot.style.setProperty('--ox', (br.left + br.width / 2 - pr.left) + 'px'); spot.style.setProperty('--oy', (br.top + br.height / 2 - pr.top) + 'px'); q.value = ''; render('');
      loadIndex().then(function (i) { idx = i; }, function () {});
      q.focus(); doc.body.style.overflow = 'hidden';
    }
    function close(silent) { spot.hidden = true; doc.body.style.overflow = ''; if (!silent && opener && opener.focus) opener.focus(); }
    var idx = null;
    btn.addEventListener('click', open);
    $('spot-scrim').addEventListener('click', function () { close(); });
    q.addEventListener('input', function () { render(q.value); });
    q.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { e.preventDefault(); if (items.length) { sel = (sel + 1) % items.length; mark(); } }
      else if (e.key === 'ArrowUp') { e.preventDefault(); if (items.length) { sel = (sel - 1 + items.length) % items.length; mark(); } }
      else if (e.key === 'Enter') { e.preventDefault(); pick(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'Tab') { e.preventDefault(); }
    });
    doc.addEventListener('keydown', function (e) {
      if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); spot.hidden ? open() : close(); }
    });
  })();

  /* liquid glass: the sheen sits where the pointer is over a glass surface, then drifts back to the top */
  (function () {
    var SEL = '.pill,.box,.act,.bubble-b,.card,.chip,.spot-panel', cur = null;
    doc.addEventListener('pointermove', function (e) {
      if (e.pointerType === 'touch') return;
      var g = e.target.closest && e.target.closest(SEL);
      if (cur && cur !== g) { cur.style.removeProperty('--lx'); cur.style.removeProperty('--ly'); }
      cur = g;
      if (!g) return;
      var r = g.getBoundingClientRect();
      g.style.setProperty('--lx', ((e.clientX - r.left) / r.width * 100).toFixed(1) + '%');
      g.style.setProperty('--ly', ((e.clientY - r.top) / r.height * 100).toFixed(1) + '%');
    }, { passive: true });
  })();

  /* liquid glass lens (Chromium): each glass surface bends what is behind it near its rim, like iOS 26.
     A displacement map is drawn per surface size (signed distance to the rounded rect, pushed inward
     near the edge) and used as an SVG filter inside backdrop-filter. Other browsers keep the frosted blur. */
  (function () {
    var chromium = !!(navigator.userAgentData && navigator.userAgentData.brands && navigator.userAgentData.brands.some(function (b) { return /Chromium/.test(b.brand); }));
    if (!chromium || REDUCED || matchMedia('(prefers-reduced-transparency: reduce)').matches) return;
    var NS = 'http://www.w3.org/2000/svg', svg = doc.createElementNS(NS, 'svg'), made = {};
    svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true');
    svg.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    doc.body.appendChild(svg);
    function filterFor(w, h, r) {
      var key = w + 'x' + h + 'r' + r; if (made[key]) return made[key];
      var c = doc.createElement('canvas'); c.width = w; c.height = h;
      var g = c.getContext('2d'), im = g.createImageData(w, h), d = im.data;
      var band = Math.max(8, Math.min(28, Math.min(w, h) * .42));
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
        /* signed distance to a rounded rect, and the inward normal */
        var px = x + .5 - w / 2, py = y + .5 - h / 2, qx = Math.abs(px) - (w / 2 - r), qy = Math.abs(py) - (h / 2 - r);
        var ox = Math.max(qx, 0), oy = Math.max(qy, 0), out = Math.hypot(ox, oy), sd = out + Math.min(Math.max(qx, qy), 0) - r;
        var nx, ny;
        if (out > 0) { nx = ox / out * Math.sign(px); ny = oy / out * Math.sign(py); }
        else if (qx > qy) { nx = Math.sign(px); ny = 0; } else { nx = 0; ny = Math.sign(py); }
        var t = Math.min(1, Math.max(0, 1 + sd / band)); t = t * t * (3 - 2 * t);
        var i = (y * w + x) * 4;
        d[i] = 128 + 127 * t * nx; d[i + 1] = 128 + 127 * t * ny; d[i + 2] = 128; d[i + 3] = 255;
      }
      g.putImageData(im, 0, 0);
      var id = 'lg' + Object.keys(made).length, f = doc.createElementNS(NS, 'filter');
      f.setAttribute('id', id); f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
      f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse'); f.setAttribute('color-interpolation-filters', 'sRGB');
      var fi = doc.createElementNS(NS, 'feImage');
      fi.setAttribute('href', c.toDataURL()); fi.setAttribute('x', '0'); fi.setAttribute('y', '0'); fi.setAttribute('width', w); fi.setAttribute('height', h);
      fi.setAttribute('preserveAspectRatio', 'none'); fi.setAttribute('result', 'map');
      var dm = doc.createElementNS(NS, 'feDisplacementMap');
      dm.setAttribute('in', 'SourceGraphic'); dm.setAttribute('in2', 'map'); dm.setAttribute('scale', Math.round(Math.min(90, band * 3.6)));
      dm.setAttribute('xChannelSelector', 'R'); dm.setAttribute('yChannelSelector', 'G');
      f.appendChild(fi); f.appendChild(dm); svg.appendChild(f);
      return (made[key] = id);
    }
    var REST = ' saturate(230%) brightness(1.04)';
    function apply(el) {
      var w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight);
      if (w < 8 || h < 8 || w * h > 700000) return;
      var r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, h / 2, w / 2);
      /* the ask box and search panel sit over scrolling text, and the lens lets some of it through unblurred, so they get
         plain heavy frost. Small glass is clearer, so it visibly bends what is behind it. */
      var v = (el.matches('.box,.spot-panel') ? 'blur(16px)' : 'url(#' + filterFor(w, h, Math.round(r)) + ') blur(6px)') + REST;
      el.style.backdropFilter = v; el.style.webkitBackdropFilter = v;
    }
    var ro = new ResizeObserver(function (es) { es.forEach(function (e) { apply(e.target); }); });
    function scan() { Array.prototype.forEach.call(doc.querySelectorAll('.pill,.box,.act,.chip,.spot-panel'), function (el) { if (!el.__lg) { el.__lg = 1; ro.observe(el); } }); }
    scan();
    new MutationObserver(scan).observe(doc.body, { childList: true, subtree: true });
    doc.documentElement.classList.add('lg-lens');
  })();

  /* liquid glass motion: glass leans toward the pointer, stretches a little along the way it moves,
     squashes when pressed and springs back with a small wobble (one spring per element, transform only) */
  (function () {
    if (REDUCED || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    var SEL = '.pill,.act,.send,.chip,.card,.box,.src', live = new Map(), raf = 0;
    doc.documentElement.classList.add('liquid');
    function st(el) {
      var s = live.get(el);
      if (!s) { s = { x: 0, y: 0, sx: 1, sy: 1, vx: 0, vy: 0, vsx: 0, vsy: 0, tx: 0, ty: 0, tsx: 1, tsy: 1, k: el.classList.contains('card') || el.classList.contains('box') ? .35 : 1 }; live.set(el, s); }
      return s;
    }
    function tick() {
      raf = 0; var busy = false;
      live.forEach(function (s, el) {
        /* stiffness .16, damping .72: settles in about 400ms with one small overshoot */
        s.vx = (s.vx + (s.tx - s.x) * .16) * .72; s.x += s.vx;
        s.vy = (s.vy + (s.ty - s.y) * .16) * .72; s.y += s.vy;
        s.vsx = (s.vsx + (s.tsx - s.sx) * .2) * .68; s.sx += s.vsx;
        s.vsy = (s.vsy + (s.tsy - s.sy) * .2) * .68; s.sy += s.vsy;
        var still = Math.abs(s.tx - s.x) + Math.abs(s.ty - s.y) + Math.abs(s.tsx - s.sx) + Math.abs(s.tsy - s.sy) + Math.abs(s.vx) + Math.abs(s.vy) < .02;
        if (still && s.tx === 0 && s.ty === 0 && s.tsx === 1 && s.tsy === 1) { el.style.transform = ''; live.delete(el); return; }
        el.style.transform = 'translate(' + s.x.toFixed(2) + 'px,' + s.y.toFixed(2) + 'px) scale(' + s.sx.toFixed(4) + ',' + s.sy.toFixed(4) + ')';
        if (!still) busy = true;
      });
      if (busy) raf = requestAnimationFrame(tick);
    }
    function go() { if (!raf) raf = requestAnimationFrame(tick); }
    var cur = null, lx = 0, ly = 0;
    doc.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var g = e.target.closest && e.target.closest(SEL);
      if (cur && cur !== g) { var o = st(cur); o.tx = o.ty = 0; o.tsx = o.tsy = 1; }
      cur = g;
      if (g) {
        var r = g.getBoundingClientRect(), s = st(g), dx = (e.clientX - r.left) / r.width - .5, dy = (e.clientY - r.top) / r.height - .5;
        var vx = Math.max(-1, Math.min(1, (e.clientX - lx) / 14)), vy = Math.max(-1, Math.min(1, (e.clientY - ly) / 14));
        s.tx = dx * 8 * s.k; s.ty = dy * 6 * s.k;
        if (!s.down) { s.tsx = 1 + (.025 + Math.abs(vx) * .03) * s.k; s.tsy = 1 + (.025 - Math.abs(vx) * .015 + Math.abs(vy) * .02) * s.k; }
      }
      lx = e.clientX; ly = e.clientY; go();
    }, { passive: true });
    doc.addEventListener('pointerdown', function (e) {
      var g = e.target.closest && e.target.closest(SEL); if (!g) return;
      var s = st(g); s.down = true; s.tsx = 1 + .05 * s.k; s.tsy = 1 - .07 * s.k; go();
    });
    doc.addEventListener('pointerup', function () {
      live.forEach(function (s) { if (s.down) { s.down = false; s.tsx = 1 + .02 * s.k; s.tsy = 1 + .02 * s.k; s.vsy += .05 * s.k; } }); go();
    });
    doc.addEventListener('pointerleave', function () { live.forEach(function (s) { s.tx = s.ty = 0; s.tsx = s.tsy = 1; }); go(); });
  })();

  /* tap the avatar: it hops, blinks twice and says hi in a glass bubble; the bubble offers one next step */
  (function () {
    var av = $('avatar'), g = $('greet'), hideT = 0;
    if (!av || !g) return;
    function hide() { if (g.hidden) return; g.classList.add('out'); setTimeout(function () { g.hidden = true; g.classList.remove('out'); }, 180); }
    function greet() {
      av.classList.remove('hop'); void av.offsetWidth; av.classList.add('hop');
      if (window.AvatarBlink) window.AvatarBlink(true);
      g.classList.remove('out'); g.hidden = false;
      clearTimeout(hideT); hideT = setTimeout(hide, 6000);
    }
    var hit = $('avatar-in');
    hit.addEventListener('click', greet);
    hit.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); greet(); } });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') hide(); });
    /* say hi once on its own, a moment after the page settles, unless the visitor has already started */
    setTimeout(function () { if (!$('app').classList.contains('chatting') && !REDUCED) greet(); }, 2200);
  })();

  /* ---------- one-minute tour: six short scenes, spoken in the recorded voice, with the same words as captions ---------- */
  (function () {
    var root = $('tour'), go = $('tour-go');
    if (!root || !go) return;
    var panel = $('tour-panel'), segs = $('tour-segs'), stage = $('tour-stage'), cap = $('tour-cap'), play = $('tour-play'), prev = $('tour-prev'), next = $('tour-next'), step = $('tour-step');
    function stat(at, big, small) { return '<div class="ts" data-at="' + at + '"><b>' + big + '</b><span>' + small + '</span></div>'; }
    function bar(at, label, val, w, hi) { return '<div class="tb' + (hi ? ' hi' : '') + '" data-at="' + at + '" style="--w:' + w + '%"><span>' + label + '</span><i></i><b>' + val + '</b></div>'; }
    /* data-at: how far into the line (0 to 1) each number is spoken, so it appears as it is said */
    var TOUR = [
      { line: 'Hi, I\'m Charan. I build AI systems that answer from real documents and show the source for each answer.',
        html: '<img class="t-me" src="a/avatar-3d.webp" alt="" width="320" height="320">' },
      { line: 'Since 2025 I\'ve been an AI/ML Engineer at Capital One. I built RAG over 100K+ documents there, and answers come back in under 2 seconds.',
        html: '<p class="t-h">Capital One</p><div class="t-stats">' + stat(.5, '100K+', 'documents') + stat(.82, '&lt; 2 s', 'per answer') + '</div>' },
      { line: 'My services there run at 5K+ requests per second, and I cut latency from 450 ms to 180 ms.',
        html: '<p class="t-h">Service latency</p><div class="t-bars">' + bar(.55, 'Before', '450 ms', 100) + bar(.78, 'After', '180 ms', 40, 1) + '</div><div class="t-note" data-at=".2">5K+ requests per second</div>' },
      { line: 'My flagship project is RepoPilot, an agent that fixes real Python bugs. I tested it on 105 bugs from 12 open-source projects, and 98 were fixed and verified.',
        html: '<p class="t-h">RepoPilot</p><div class="ts" data-at=".72"><b>98 of 105</b><span>real bugs fixed and verified</span></div><div class="t-meter" data-at=".72"><i></i></div><div class="t-note" data-at=".6">12 open-source Python projects</div>' },
      { line: 'In Incident Room, an agent investigates a simulated outage. Every finding cites a real log line or metric, and an operator approves the fix.',
        html: '<p class="t-h">Incident Room</p><ol class="t-flow"><li data-at=".12">Agent investigates</li><li data-at=".5">Finding cites a log line</li><li data-at=".8">Operator approves</li></ol>' },
      { line: 'That\'s the short version. Ask me anything, or take my resume with you.',
        html: '<p class="t-h">Where to next?</p><div class="sheet-acts t-end"><button type="button" class="main" data-tour="ask">Ask me something</button><button type="button" data-tour="projects">See my projects</button><a href="resume.pdf" download="Charan-Neelam-Resume.pdf">Download resume</a></div>' }
    ];
    TOUR.forEach(function () { segs.appendChild(el('i')); });
    var at = 0, token = 0, paused = false, waiting = false, ended = false, raf = 0, spent = 0, last = 0, shown = 0;
    function icon() {
      play.className = 'tour-c main ' + (ended ? 'again' : paused ? 'paused' : 'playing');
      play.setAttribute('aria-label', ended ? 'Play the tour again' : paused ? 'Play' : 'Pause');
    }
    /* used only when there is no recording to measure: about how long the line takes to say */
    function guess() { return TOUR[at].line.length * 62; }
    function paint(f) {
      shown = Math.max(shown, Math.min(1, f));
      Array.prototype.forEach.call(segs.children, function (s, k) { s.style.setProperty('--f', k < at ? 1 : k > at ? 0 : shown.toFixed(3)); });
      Array.prototype.forEach.call(stage.querySelectorAll('[data-at]'), function (n) { if (shown >= +n.getAttribute('data-at')) n.classList.add('in'); });
    }
    function tick(now) {
      raf = requestAnimationFrame(tick);
      if (!paused && !waiting) spent += Math.min(100, now - last);
      last = now;
      var p = voice.progress();
      paint(p === null ? Math.min(.97, spent / guess()) : p);
    }
    function halt() { cancelAnimationFrame(raf); raf = 0; }
    function scene(i) {
      at = i; shown = 0; spent = 0; waiting = false; ended = false; paused = false;
      var id = ++token, s = TOUR[i];
      stage.innerHTML = '<div class="t-scene">' + s.html + '</div>';
      cap.textContent = s.line; step.textContent = (i + 1) + ' of ' + TOUR.length;
      prev.disabled = i === 0; next.disabled = i === TOUR.length - 1;
      icon(); paint(0); halt(); last = performance.now(); raf = requestAnimationFrame(tick);
      voice.say(s.line, null, 'en', null, function () {
        if (id !== token) return;
        /* with no voice at all the line would end at once, so leave time to read it */
        setTimeout(function () {
          if (id !== token) return;
          paint(1); waiting = true;
          if (!paused) advance();
        }, spent < guess() * .4 ? guess() - spent : 250);
      });
    }
    function advance() {
      if (at < TOUR.length - 1) scene(at + 1);
      else { ended = true; halt(); paint(1); icon(); }
    }
    function toggle() {
      if (ended) { scene(0); return; }
      paused = !paused; icon();
      if (paused) voice.pause(); else if (waiting) advance(); else voice.resume();
    }
    function open(from) {
      opener = from || go; root.hidden = false; root.classList.remove('closing'); doc.body.style.overflow = 'hidden';
      voice.unlock(); scene(0); play.focus({ preventScroll: true });
    }
    var opener = null;
    function close(silent) {
      if (root.hidden || root.classList.contains('closing')) return;
      token++; halt(); voice.stop(); root.classList.add('closing');
      setTimeout(function () {
        root.hidden = true; root.classList.remove('closing'); stage.innerHTML = ''; doc.body.style.overflow = '';
        if (!silent && opener && opener.offsetParent) opener.focus({ preventScroll: true });
      }, REDUCED ? 0 : 150);
    }
    go.addEventListener('click', function () { open(go); });
    play.addEventListener('click', toggle);
    prev.addEventListener('click', function () { if (at) scene(at - 1); if (prev.disabled) play.focus(); });
    next.addEventListener('click', function () { if (at < TOUR.length - 1) scene(at + 1); if (next.disabled) play.focus(); });
    $('tour-x').addEventListener('click', function () { close(); });
    $('tour-scrim').addEventListener('click', function () { close(); });
    stage.addEventListener('click', function (e) {
      var b = e.target.closest('[data-tour]'); if (!b) return;
      close(true);
      if (b.getAttribute('data-tour') === 'projects') ask('Show me your projects'); else input.focus();
    });
    doc.addEventListener('keydown', function (e) {
      if (root.hidden) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); next.click(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); prev.click(); }
      else if (e.key === 'Tab') {
        var f = Array.prototype.filter.call(panel.querySelectorAll('button:not(:disabled),a[href]'), function (n) { return n.offsetParent !== null; });
        var a = f[0], z = f[f.length - 1];
        if (e.shiftKey && doc.activeElement === a) { e.preventDefault(); z.focus(); }
        else if (!e.shiftKey && doc.activeElement === z) { e.preventDefault(); a.focus(); }
      }
    });
    window.PlayTour = open;
  })();

  /* ?q= opens the chat with a question already asked */
  var pre = new URLSearchParams(location.search).get('q');
  if (pre) ask(pre.slice(0, 300));
  loadIndex();
})();
