/* Fluid cursor trail behind the chat page. A small stable-fluids simulation on WebGL2: moving the pointer
   pushes the fluid and drops a soft pastel tint that swirls, then fades back to white in about two seconds.
   When nothing moves the page is plain white. Pauses when the tab is hidden; off under reduced motion
   and on devices without float render targets. */
(function () {
  'use strict';
  var cv = document.getElementById('fluid');
  if (!cv || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var gl = cv.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) return;
  gl.getExtension('OES_texture_float_linear');

  var CFG = {
    SIM: 128,            /* velocity grid, short side */
    DYE: 512,            /* colour grid, short side */
    VEL_FADE: 0.985,     /* per frame at 60fps */
    DYE_FADE: 0.94,
    PRESSURE_ITER: 18,
    CURL: 12,
    SPLAT_R: 0.003,
    FORCE: 1800
  };

  /* ---------- shaders ---------- */
  var VS = '#version 300 es\nin vec2 p;out vec2 uv;out vec2 L;out vec2 Rr;out vec2 T;out vec2 B;uniform vec2 tx;' +
    'void main(){uv=p*.5+.5;L=uv-vec2(tx.x,0.);Rr=uv+vec2(tx.x,0.);T=uv+vec2(0.,tx.y);B=uv-vec2(0.,tx.y);gl_Position=vec4(p,0.,1.);}';
  var HEAD = '#version 300 es\nprecision highp float;precision highp sampler2D;in vec2 uv;in vec2 L;in vec2 Rr;in vec2 T;in vec2 B;out vec4 o;';
  var FS = {
    splat: HEAD + 'uniform sampler2D u;uniform float ar;uniform vec3 c;uniform vec2 pt;uniform float r;' +
      'void main(){vec2 d=uv-pt;d.x*=ar;vec3 s=exp(-dot(d,d)/r)*c;o=vec4(clamp(texture(u,uv).xyz+s,-800.,800.),1.);}',
    advect: HEAD + 'uniform sampler2D v;uniform sampler2D s;uniform vec2 vt;uniform float dt;uniform float fade;' +
      'void main(){vec2 q=uv-dt*texture(v,uv).xy*vt;o=fade*texture(s,q);o.a=1.;}',
    curl: HEAD + 'uniform sampler2D v;void main(){float l=texture(v,L).y,r=texture(v,Rr).y,t=texture(v,T).x,b=texture(v,B).x;o=vec4(.5*(r-l-t+b),0.,0.,1.);}',
    vort: HEAD + 'uniform sampler2D v;uniform sampler2D c;uniform float k;uniform float dt;' +
      'void main(){float l=texture(c,L).x,r=texture(c,Rr).x,t=texture(c,T).x,b=texture(c,B).x,m=texture(c,uv).x;' +
      'vec2 f=.5*vec2(abs(t)-abs(b),abs(r)-abs(l));f/=length(f)+1e-4;f*=k*m;f.y*=-1.;o=vec4(texture(v,uv).xy+f*dt,0.,1.);}',
    div: HEAD + 'uniform sampler2D v;void main(){float l=texture(v,L).x,r=texture(v,Rr).x,t=texture(v,T).y,b=texture(v,B).y;' +
      'vec2 c=texture(v,uv).xy;if(L.x<0.)l=-c.x;if(Rr.x>1.)r=-c.x;if(T.y>1.)t=-c.y;if(B.y<0.)b=-c.y;o=vec4(.5*(r-l+t-b),0.,0.,1.);}',
    pres: HEAD + 'uniform sampler2D p;uniform sampler2D d;void main(){float l=texture(p,L).x,r=texture(p,Rr).x,t=texture(p,T).x,b=texture(p,B).x;' +
      'o=vec4((l+r+b+t-texture(d,uv).x)*.25,0.,0.,1.);}',
    grad: HEAD + 'uniform sampler2D p;uniform sampler2D v;void main(){float l=texture(p,L).x,r=texture(p,Rr).x,t=texture(p,T).x,b=texture(p,B).x;' +
      'o=vec4(texture(v,uv).xy-vec2(r-l,t-b),0.,1.);}',
    scale: HEAD + 'uniform sampler2D u;uniform float k;void main(){o=vec4(texture(u,uv).xyz*k,1.);}',
    /* dye holds "ink": how far each channel is pulled down from white */
    show: HEAD + 'uniform sampler2D u;void main(){vec3 ink=max(texture(u,uv).rgb,0.);' +
      'float m=max(ink.r,max(ink.g,ink.b));vec3 pull=ink/max(m,1e-4)*(.24*(1.-exp(-m*4.)));float a=max(pull.r,max(pull.g,pull.b));o=vec4(vec3(a)-pull,a);}'
  };

  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  var P = {};
  try {
    var vsh = compile(gl.VERTEX_SHADER, VS);
    Object.keys(FS).forEach(function (k) {
      var pr = gl.createProgram();
      gl.attachShader(pr, vsh); gl.attachShader(pr, compile(gl.FRAGMENT_SHADER, FS[k]));
      gl.bindAttribLocation(pr, 0, 'p'); gl.linkProgram(pr);
      if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
      var u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < n; i++) { var nm = gl.getActiveUniform(pr, i).name; u[nm] = gl.getUniformLocation(pr, nm); }
      P[k] = { p: pr, u: u };
    });
  } catch (e) { console.warn('fluid off:', e.message); return; }

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  /* ---------- render targets ---------- */
  function target(w, h, ifmt, fmt) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, gl.HALF_FLOAT, null);
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    return { t: t, f: f, w: w, h: h };
  }
  function pair(w, h, ifmt, fmt) {
    return { r: target(w, h, ifmt, fmt), w: target(w, h, ifmt, fmt), swap: function () { var x = this.r; this.r = this.w; this.w = x; } };
  }
  function grid(n) {
    var W = Math.max(innerWidth, 1), H = Math.max(innerHeight, 1), ar = W / H;
    return ar >= 1 ? [Math.round(n * ar), n] : [n, Math.round(n / ar)];
  }
  var vel, dye, prs, dvg, crl, sw, sh, dw, dh;
  function build() {
    var s = grid(CFG.SIM), d = grid(CFG.DYE);
    sw = s[0]; sh = s[1]; dw = d[0]; dh = d[1];
    vel = pair(sw, sh, gl.RG16F, gl.RG);
    dye = pair(dw, dh, gl.RGBA16F, gl.RGBA);
    prs = pair(sw, sh, gl.R16F, gl.RED);
    dvg = target(sw, sh, gl.R16F, gl.RED);
    crl = target(sw, sh, gl.R16F, gl.RED);
  }
  function resize() {
    var dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    cv.width = Math.max(1, Math.round(innerWidth * dpr)); cv.height = Math.max(1, Math.round(innerHeight * dpr));
  }
  resize(); build();
  var rt; window.addEventListener('resize', function () { resize(); clearTimeout(rt); rt = setTimeout(build, 200); });

  /* bind a program and its output; texel size comes from the grid the inputs live on */
  function use(prog, out, tw, th, tex) {
    gl.useProgram(prog.p);
    if (prog.u.tx) gl.uniform2f(prog.u.tx, 1 / tw, 1 / th);
    var unit = 0;
    Object.keys(tex).forEach(function (name) {
      gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex[name]); gl.uniform1i(prog.u[name], unit++);
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, out ? out.f : null);
    gl.viewport(0, 0, out ? out.w : cv.width, out ? out.h : cv.height);
  }
  function draw() { gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }

  /* ---------- pointer ---------- */
  var hue = Math.random(), queue = [], last = null;
  /* holographic pastels the trail drifts through as you move: cyan, sky, lilac, pink, peach, lemon, mint */
  var PAL = [[.62,.93,1],[.68,.8,1],[.84,.74,1],[1,.74,.9],[1,.84,.7],[1,.96,.62],[.7,1,.86]];
  function ink() {
    hue = (hue + 0.006) % 1;
    var h = hue * PAL.length, i = Math.floor(h), f = h - i, a = PAL[i], b = PAL[(i + 1) % PAL.length];
    return a.map(function (v, j) { return (1 - (v + (b[j] - v) * f)) * 0.22; });   /* ink = pull from white */
  }
  window.addEventListener('pointermove', function (e) {
    var x = e.clientX / innerWidth, y = 1 - e.clientY / innerHeight;
    if (last) {
      var dx = x - last[0], dy = y - last[1];
      var m = Math.hypot(dx, dy);
      if (m > 0.08) { dx *= 0.08 / m; dy *= 0.08 / m; }
      if (m > 1e-4) queue.push([x, y, dx, dy]);
    }
    last = [x, y];
    kick();
  }, { passive: true });
  document.addEventListener('pointerleave', function () { last = null; });

  /* ---------- loop ---------- */
  var raf = 0, prev = 0, idle = 0;
  function kick() { idle = 0; if (!raf && !document.hidden) { prev = performance.now(); raf = requestAnimationFrame(step); } }
  function step(now) {
    raf = 0;
    var dt = Math.min(Math.max((now - prev) / 1000, 1 / 240), 1 / 30); prev = now;
    var k = dt * 60, ar = cv.width / cv.height;

    while (queue.length) {
      var s = queue.shift(), c = ink();
      use(P.splat, vel.w, sw, sh, { u: vel.r.t });
      gl.uniform1f(P.splat.u.ar, ar); gl.uniform2f(P.splat.u.pt, s[0], s[1]);
      gl.uniform3f(P.splat.u.c, s[2] * CFG.FORCE, s[3] * CFG.FORCE, 0); gl.uniform1f(P.splat.u.r, CFG.SPLAT_R);
      draw(); vel.swap();
      use(P.splat, dye.w, dw, dh, { u: dye.r.t });
      gl.uniform1f(P.splat.u.ar, ar); gl.uniform2f(P.splat.u.pt, s[0], s[1]);
      gl.uniform3f(P.splat.u.c, c[0], c[1], c[2]); gl.uniform1f(P.splat.u.r, CFG.SPLAT_R);
      draw(); dye.swap();
    }

    use(P.curl, crl, sw, sh, { v: vel.r.t }); draw();
    use(P.vort, vel.w, sw, sh, { v: vel.r.t, c: crl.t });
    gl.uniform1f(P.vort.u.k, CFG.CURL); gl.uniform1f(P.vort.u.dt, dt); draw(); vel.swap();
    use(P.div, dvg, sw, sh, { v: vel.r.t }); draw();
    use(P.scale, prs.w, sw, sh, { u: prs.r.t }); gl.uniform1f(P.scale.u.k, 0.8); draw(); prs.swap();
    for (var i = 0; i < CFG.PRESSURE_ITER; i++) { use(P.pres, prs.w, sw, sh, { p: prs.r.t, d: dvg.t }); draw(); prs.swap(); }
    use(P.grad, vel.w, sw, sh, { p: prs.r.t, v: vel.r.t }); draw(); vel.swap();
    use(P.advect, vel.w, sw, sh, { v: vel.r.t, s: vel.r.t });
    gl.uniform2f(P.advect.u.vt, 1 / sw, 1 / sh); gl.uniform1f(P.advect.u.dt, dt); gl.uniform1f(P.advect.u.fade, Math.pow(CFG.VEL_FADE, k)); draw(); vel.swap();
    use(P.advect, dye.w, dw, dh, { v: vel.r.t, s: dye.r.t });
    gl.uniform2f(P.advect.u.vt, 1 / sw, 1 / sh); gl.uniform1f(P.advect.u.dt, dt); gl.uniform1f(P.advect.u.fade, Math.pow(CFG.DYE_FADE, k)); draw(); dye.swap();

    use(P.show, null, dw, dh, { u: dye.r.t }); draw();

    /* run about 4 seconds after the last movement, then rest: the ink has faded to white by then */
    idle += dt;
    if (idle < 2.5) raf = requestAnimationFrame(step);
  }
  document.addEventListener('visibilitychange', function () { if (document.hidden && raf) { cancelAnimationFrame(raf); raf = 0; } });
})();
