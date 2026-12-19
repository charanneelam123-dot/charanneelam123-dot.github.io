/* The animated 3D character in the hero. Draws a/avatar-3d.webp on a canvas, then repaints both eyes every
   frame so the character blinks now and then. It does not follow the cursor.
   Eye geometry is measured in the 768px source image. Under reduced motion it stays a still picture. */
(function () {
  'use strict';
  var box = document.getElementById('avatar-in');
  if (!box) return;
  var REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var SRC = 768;
  /* sclera ellipse (cx, cy, rx, ry) and iris circle (x, y, r), in source pixels */
  var EYES = [
    { s: [263, 319, 32, 19], i: [271, 318.5, 20.5] },
    { s: [407, 312.5, 39, 19], i: [406.5, 311, 21] }
  ];
  var REACH_X = 10, REACH_Y = 4.5;

  var img = new Image();
  img.decoding = 'async';
  img.src = 'a/avatar-3d.webp';
  img.onload = start;

  var cv, ctx, scale = 1;
  function start() {
    cv = document.createElement('canvas');
    cv.className = 'avatar-cv';
    cv.setAttribute('role', 'img');
    cv.setAttribute('aria-label', 'A 3D cartoon of Charan Neelam');
    ctx = cv.getContext('2d');
    var old = document.getElementById('avatar-img');
    if (old) old.replaceWith(cv); else box.prepend(cv);
    document.getElementById('avatar').classList.add('cut');
    size();
    /* the avatar also docks small beside the chat, so redraw at whatever size its box becomes */
    if (window.ResizeObserver) new ResizeObserver(size).observe(box); else window.addEventListener('resize', size);
    if (REDUCED) { draw(0, 0, 0); return; }
    draw(0, 0, 0);
    requestAnimationFrame(loop);
  }
  function size() {
    var r = box.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
    var px = Math.max(64, Math.round(r.width * dpr));
    if (px === cv.width) return;
    cv.width = cv.height = px;
    scale = px / SRC;
    draw(0, 0, 0);
  }

  function ellipse(c, cx, cy, rx, ry) { c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); }

  function draw(gx, gy, lid) {
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, SRC, SRC);
    ctx.drawImage(img, 0, 0, SRC, SRC);
    EYES.forEach(function (e) {
      var cx = e.s[0], cy = e.s[1], rx = e.s[2], ry = e.s[3], ix = e.i[0], iy = e.i[1], r = e.i[2];
      ctx.save();
      ellipse(ctx, cx, cy, rx, ry); ctx.clip();
      /* fresh eye white */
      var g = ctx.createRadialGradient(cx, cy + 3, 2, cx, cy, rx);
      g.addColorStop(0, '#f6f2ef'); g.addColorStop(.75, '#e9e2de'); g.addColorStop(1, '#c9bcb6');
      ctx.fillStyle = g; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      /* iris, cut from the picture itself and moved */
      var dx = gx * REACH_X, dy = gy * REACH_Y;
      ctx.save();
      ctx.beginPath(); ctx.arc(ix + dx, iy + dy, r, 0, Math.PI * 2); ctx.clip();
      ctx.drawImage(img, ix - r, iy - r, r * 2, r * 2, ix + dx - r, iy + dy - r, r * 2, r * 2);
      ctx.restore();
      /* the upper lid's soft shadow over everything */
      var s = ctx.createLinearGradient(0, cy - ry, 0, cy - ry * 0.1);
      s.addColorStop(0, 'rgba(50,22,12,.55)'); s.addColorStop(1, 'rgba(50,22,12,0)');
      ctx.fillStyle = s; ctx.fillRect(cx - rx, cy - ry, rx * 2, ry * 2);
      /* blink: the lid slides down */
      if (lid > 0.01) {
        var h = ry * 2 * lid + 1;
        var l = ctx.createLinearGradient(0, cy - ry, 0, cy - ry + h);
        l.addColorStop(0, '#93553d'); l.addColorStop(1, '#c27d5d');
        ctx.fillStyle = l; ctx.fillRect(cx - rx - 2, cy - ry - 2, rx * 2 + 4, h + 2);
        ctx.fillStyle = '#26120c'; ctx.fillRect(cx - rx - 2, cy - ry + h - 2.5, rx * 2 + 4, 3);
      }
      ctx.restore();
    });
  }


  var nextBlink = performance.now() + 1800, blinkAt = -1, lastLid = 0;
  /* lets the page ask for a blink now (the greeting does a double blink) */
  window.AvatarBlink = function (twice) { blinkAt = -1; nextBlink = performance.now(); if (twice) setTimeout(function () { blinkAt = -1; nextBlink = performance.now(); }, 260); };
  window.AvatarTalk = function () {};
  function loop(now) {
    requestAnimationFrame(loop);
    if (document.hidden) return;
    var lid = 0;
    if (blinkAt < 0 && now > nextBlink) { blinkAt = now; }
    if (blinkAt >= 0) {
      var t = (now - blinkAt) / 170;                       /* close and open in about 170ms */
      lid = t < .45 ? t / .45 : Math.max(0, 1 - (t - .45) / .55);
      if (t >= 1) { blinkAt = -1; nextBlink = now + (Math.random() < .2 ? 220 : 2600 + Math.random() * 3200); }
    }
    if (lid > 0 || lastLid > 0) draw(0, 0, lid);   /* only repaint while blinking */
    lastLid = lid;
  }
})();
