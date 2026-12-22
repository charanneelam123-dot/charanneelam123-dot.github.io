/* Animated liquid-glass project covers for the project grid. Coloured light drifts behind real glass
   (backdrop blur, bright rims) and each loop shows what the project does, using only facts from my notes.
   The screenshots stay inside, where one project opens on its own.
   Covers animate only while on screen, and hold a finished frame under reduced motion. */
(function () {
  function box(x, y, w, h) { return 'left:' + (x / 3.2) + '%;top:' + (y / 1.8) + '%;width:' + (w / 3.2) + '%;height:' + (h / 1.8) + '%;'; }
  function G(cls, x, y, w, h, inner, extra) { return '<div class="gl ' + cls + '" style="' + box(x, y, w, h) + (extra || '') + '">' + (inner || '') + '</div>'; }
  function Tx(x, y, s, cls, extra) { return '<span class="cv-t ' + (cls || '') + '" style="left:' + (x / 3.2) + '%;top:' + (y / 1.8) + '%;' + (extra || '') + '">' + s + '</span>'; }
  function lines(ws, mark) { return ws.map(function (w, i) { return '<i class="ln' + (mark && mark[i] ? ' ' + mark[i] : '') + '" style="width:' + w + '%"></i>'; }).join(''); }
  /* the same white base and soft wash as the page behind it, so the covers read as part of the portfolio */
  var WASH = ['rgba(170,205,255,.55)', 'rgba(255,196,226,.5)', 'rgba(255,224,170,.5)'];
  function blobs(a, b, c) { a = WASH[0]; b = WASH[1]; c = WASH[2]; return '<i class="cv-blob" style="--c:' + a + ';left:-18%;top:-30%"></i><i class="cv-blob b2" style="--c:' + b + ';left:48%;top:10%"></i><i class="cv-blob b3" style="--c:' + c + ';left:14%;top:52%"></i>'; }

  var SCENES = {
    /* one patch, and the same tests before and after it: red marks turn green once the edit lands */
    'RepoPilot': ['#f7f7f9', function () {
      var s = blobs();
      s += Tx(16, 12, 'Same tests, before and after the patch', 'h');
      var rows = '', W = [64, 82, 70, 74, 52, 60];
      for (var i = 0; i < 6; i++) rows += '<span class="row' + (i === 2 ? ' del' : i === 3 ? ' add' : '') + '"><u>' + (40 + (i > 2 ? i - 1 : i)) + '</u><i class="ln" style="width:' + W[i] + '%"></i></span>';
      s += G('pad pane', 14, 32, 146, 132, '<em class="hd">Patch</em>' + rows);
      s += G('plate', 172, 32, 134, 92);
      s += Tx(184, 41, 'Tests', 's b');
      for (var k = 0; k < 4; k++) {
        var y = 64 + k * 16, d = 'animation-delay:' + (k * .14) + 's';
        s += '<i class="ln rp-l" style="' + box(204, y - 2.5, 62 + (k * 23) % 34, 5) + '"></i>';
        s += '<i class="mark no rp-no" style="' + box(184, y - 6, 12, 12) + d + '">✕</i><i class="mark ok rp-ok" style="' + box(184, y - 6, 12, 12) + d + '">✓</i>';
      }
      s += G('pill rp-v', 172, 134, 134, 30, '98 of 105 verified');
      return s;
    }],
    'AgentLab': ['#f7f7f9', function () {
      var s = blobs('rgba(160,125,255,.75)', 'rgba(255,150,210,.6)', 'rgba(130,200,255,.6)');
      s += G('pad', 14, 18, 132, 144, '<b class="dots"><i></i><i></i><i></i></b>' + lines([78, 56, 86, 64, 90, 48, 70], [0, 0, 0, 0, 'bug']) + '<em>WASM sandbox, no network</em>');
      s += Tx(160, 16, 'Fixed, out of 10', 'h');
      [['Write from scratch', 0], ['First available edit', 2], ['Ranked candidate edits', 6]].forEach(function (r, i) {
        var y = 52 + i * 38;
        s += Tx(160, y - 15, r[0], 's') + Tx(304, y - 15, r[1], 'n', 'transform:translateX(-100%)');
        s += G('tube', 160, y, 144, 14, '<i class="liq' + (i === 2 ? ' hi' : '') + '" style="width:' + Math.max(7, r[1] * 10) + '%;animation-delay:' + (i * .3) + 's"></i>');
      });
      return s;
    }],
    'Agentic Platform': ['#f7f7f9', function () {
      var s = blobs('rgba(90,215,160,.7)', 'rgba(140,205,255,.6)', 'rgba(205,240,140,.6)');
      s += Tx(16, 12, 'Checkpoint, then wait for a person', 'h');
      s += G('rail', 34, 93, 256, 5);
      ['Plan', 'Agent', 'Tool', 'Review', 'Act once'].forEach(function (n, i) {
        var cx = 34 + i * 64;
        if (i === 3) s += '<i class="ring" style="' + box(cx - 25, 70, 50, 50) + '"></i>';
        s += G('orb' + (i === 4 ? ' act' : ''), cx - 17, 78, 34, 34, '<i></i>', 'border-radius:50%;');
        s += Tx(cx, 120, n, 's c' + (i === 3 ? ' b' : ''));
      });
      s += '<i class="drop" style="' + box(25, 86, 18, 18) + '"></i>';
      s += G('pill ok', 190, 38, 74, 22, '✓ Approved');
      return s;
    }],
    'Financial Document Intelligence': ['#f7f7f9', function () {
      var s = blobs('rgba(110,160,255,.7)', 'rgba(170,150,255,.55)', 'rgba(130,235,255,.55)');
      s += Tx(16, 12, 'Filter', 's b') + Tx(98, 12, 'Rerank', 's b') + Tx(206, 12, 'Answer with sources', 's b');
      for (var i = 0; i < 4; i++) s += G('doc' + (i % 2 ? ' off' : ''), 16, 32 + i * 33, 62, 27, lines([70, 46]));
      s += G('pass p1', 96, 48, 94, 20) + G('pass p2', 96, 76, 94, 20) + G('pass p3', 96, 104, 94, 20);
      s += G('pad', 206, 32, 100, 122, lines([86, 92, 62, 80, 70, 50]));
      s += G('chip cite', 266, 62, 28, 15, '[1]') + G('chip cite c2', 260, 112, 28, 15, '[2]');
      return s;
    }],
    'Incident Room': ['#f7f7f9', function () {
      var s = blobs('rgba(255,80,70,.55)', 'rgba(255,160,60,.45)', 'rgba(90,110,255,.5)');
      var L = '';
      for (var i = 0; i < 8; i++) L += '<i class="ln lg' + (i === 5 ? ' err' : '') + '" style="width:' + (48 + (i * 37) % 46) + '%;animation-delay:' + (i * .28) + 's"></i>';
      s += G('pad', 14, 16, 172, 148, '<em class="lab">logs</em>' + L);
      s += G('gauge', 196, 16, 110, 80, '<em class="lab">metric</em><svg viewBox="0 0 110 80" preserveAspectRatio="none"><polyline class="spike" points="8,62 22,60 34,61 46,58 58,59 68,22 78,54 90,56 102,55"/></svg>');
      s += G('pill fix', 196, 112, 110, 30, '✓ Fix approved');
      s += Tx(251, 148, 'by an operator', 's c');
      return s;
    }],
    'Real-Time Fraud Detection': ['#f7f7f9', function () {
      var s = blobs('rgba(255,160,100,.7)', 'rgba(255,130,160,.55)', 'rgba(255,210,100,.6)');
      s += Tx(16, 10, 'Time-ordered split', 'h');
      var P = [[3, 72], [9, 52], [15, 84], [21, 18], [27, 64], [33, 78], [38, 46], [44, 70], [50, 12], [56, 82], [62, 58], [68, 76], [73, 40], [79, 88], [85, 20], [91, 66], [97, 50]], beads = '';
      [0, 50].forEach(function (o) { P.forEach(function (p) { beads += '<i class="bead' + (p[1] < 28 ? ' hot' : '') + '" style="left:' + (o + p[0] / 2) + '%;top:' + p[1] + '%"></i>'; }); });
      s += G('plate', 16, 28, 288, 122, '<div class="flow">' + beads + '</div><i class="thr"></i><i class="split"></i>');
      s += Tx(304, 32, 'threshold set by F2', 's r hot', 'transform:translateX(-100%)');
      s += Tx(108, 156, 'train: earlier', 's c') + Tx(252, 156, 'test: later', 's c');
      return s;
    }],
    'LLM Evaluation and MLOps': ['#f7f7f9', function () {
      var s = blobs('rgba(255,200,90,.7)', 'rgba(255,165,100,.5)', 'rgba(190,235,130,.6)');
      s += Tx(16, 10, 'Answer and citation, scored together', 'h');
      s += G('plate', 14, 28, 292, 132);
      s += Tx(124, 33, 'Prompt A', 's c b') + Tx(236, 33, 'Prompt B', 's c b');
      [[110, 'answer'], [138, 'cite'], [222, 'answer'], [250, 'cite']].forEach(function (h) { s += Tx(h[0], 46, h[1], 'xs c'); });
      var A = [[1, 1], [1, 0], [1, 1], [0, 1], [1, 1]], B = [[1, 1], [1, 1], [0, 0], [1, 1], [1, 0]];
      for (var i = 0; i < 5; i++) {
        var y = 66 + i * 19;
        s += Tx(28, y - 4, 'Q' + (i + 1), 's');
        [[110, A[i][0]], [138, A[i][1]], [222, B[i][0]], [250, B[i][1]]].forEach(function (m, j) {
          s += '<i class="mark ' + (m[1] ? 'ok' : 'no') + '" style="' + box(m[0] - 7, y - 7, 14, 14) + 'animation-delay:' + (i * .32 + j * .06) + 's">' + (m[1] ? '✓' : '✕') + '</i>';
        });
      }
      return s;
    }],
    'What Changed?': ['#f7f7f9', function () {
      var s = blobs('rgba(255,140,175,.65)', 'rgba(255,195,130,.55)', 'rgba(195,160,255,.55)');
      [[14, 'Original', 'del'], [166, 'Edited', 'add']].forEach(function (p) {
        var rows = '';
        for (var i = 0; i < 7; i++) rows += '<span class="row' + (i === 3 ? ' ' + p[2] : '') + '"><u>' + (12 + i) + '</u><i class="ln" style="width:' + (i === 3 ? 78 : 50 + (i * 29) % 34) + '%"></i></span>';
        s += G('pad pane', p[0], 16, 140, 146, '<em class="hd">' + p[1] + '</em>' + rows);
      });
      s += '<i class="link" style="' + box(148, 88, 24, 3) + '"></i>';
      s += Tx(160, 166, 'same line numbers on both sides', 's c');
      return s;
    }]
  };

  var io = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) { e.target.classList.toggle('on', e.isIntersecting); });
  }) : null;

  window.ProjectCover = function (name) {
    var sc = SCENES[name]; if (!sc) return null;
    var d = document.createElement('div');
    d.className = 'cover cv-' + name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, '');
    d.setAttribute('aria-hidden', 'true'); d.style.background = sc[0];
    d.innerHTML = sc[1]();
    if (io) io.observe(d); else d.classList.add('on');
    return d;
  };
})();
