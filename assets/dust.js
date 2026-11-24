/* Dust in the sunbeam: a live version of the render's dust (tools/hero-concepts.py, DUST=1).
   Motes drift through the room's air in 3D, seen through the render's own camera (scene.json, written by the same
   script with EXPORT=). Each is drawn only while a beam lights it: the sun through the window, or the kick from the
   right. So a mote fades in as it drifts into a shaft and out as it leaves, and nothing is ever drawn dark. A quick
   cursor stirs the air a little; a slow one leaves it alone.

   One script for two pages. The element with data-dust holds the picture (data-dust-img) and the canvas
   (data-dust-canvas); data-dust is where scene.json is. With data-dust-lab it is the test page (lab/dust/): its panel,
   its saved tweaks, and it chooses the picture itself. Without, it is the site's hero: the tuning below, the picture
   the browser chose from its <picture> (the dust follows it, -tall or -wide, and its object-position), a pause button
   (data-dust-pause), and no work while the hero is off screen.

   A second canvas (data-dust-front), above the hero's words (data-dust-words), takes the motes nearer the lens than
   the words' plane, which stands in line with the Canary's screen (FRONT). So some of the dust drifts in front of the
   words and the rest behind them, as if they hung in the room's air. The motes behind are fainter across the words
   (VEIL), so they do not crowd them. Without a front canvas, every mote is drawn behind.

   Kept light: the motes are drawn with WebGL, every mote on a canvas in one call (a 2D canvas, one call a mote, where
   the browser has no WebGL, or with ?dust2d in the address to compare); the frame rate drops to 30 while the air is
   calm (the drift is slow), and is full only for a moment after a stir; the room's swirls are worked out for a
   quarter of the motes each frame, as they change slowly; and the front canvas covers only the words. */
(() => {
  'use strict';

  const hero = document.querySelector('[data-dust]');
  if (!hero) return;
  const LAB = hero.hasAttribute('data-dust-lab');
  const BASE = hero.dataset.dust || '';
  const img = hero.querySelector('[data-dust-img]');
  const cv = hero.querySelector('[data-dust-canvas]');
  const cvF = hero.querySelector('[data-dust-front]');
  const words = hero.querySelector('[data-dust-words]');
  const read = document.getElementById('read');
  const note = document.getElementById('note');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let inView = true;                         // the site's hero: drawn only while on screen

  // The tuning chosen on 22 November; the panel's sliders start here and remember any change in this browser.
  const DEFAULTS = { density: 1.45, stir: 1.85, glow: 1.3 };
  // render: round 6 (he went back to it on 23 November, after trying a more photographic version) at 1024 samples or
  // at 4096 with a stricter noise threshold, for a cleaner reflection in the table. Same camera, so the same dust.
  const opt = { ...DEFAULTS, render: '4096', frame: 'auto', ref: false, unlit: false, geo: false, paused: false };
  const SAVE_KEY = 'canary-dust';
  if (LAB) {
    try { Object.assign(opt, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* private window */ }
  }
  opt.render = opt.render === '1024' || opt.render === 'round6' ? '1024' : '4096';
  function save() {
    if (!LAB) return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ density: opt.density, stir: opt.stir, glow: opt.glow, render: opt.render }));
    } catch (e) { /* not kept */ }
  }
  const RENDER_FILE = { 4096: 'scene-4096-', 1024: 'scene-' };

  // ---- the dust, as the render has it ----
  const DENSITY = 125000;           // motes per cubic metre (the render: 150 000 in about 1.2 cubic metres)
  const R_MAX = 0.0005;             // the biggest mote's radius, metres; most are far smaller
  const BOX = { x0: -0.72, x1: 0.32, y0: -0.86, y1: 0.30, z0: 0.002, z1: 1.0 };   // the room's air
  const NEAR = 0.12;                // nothing this close to the lens
  const MARGIN = 0.05;              // metres round the beams where motes keep drifting, unseen, ready to drift in
  const GAIN = 4.0;                 // a sunlit mote, against the white of the page (matched by eye to the render)
  const KICK_GAIN = 0.55;           // the kick on a mote, against the sun
  const FADE_IN = 1.6;              // seconds: a mote that has just been placed appears gently
  // The words' plane, as a fraction of the distance from the lens to the Canary's screen (where the lens focuses):
  // motes nearer than this are drawn in front of the words. 1: in line with the screen (his choice, 23 November).
  // data-dust-plane on the hero can change it.
  const FRONT = parseFloat(hero.dataset.dustPlane || '1');
  // Behind the words the dust is this faint, out to the first fraction of the hero's width (its height, in the tall
  // frame, where the words sit at the top), and full strength from the second.
  const VEIL = { faint: 0.3, wide: [0.22, 0.48], tall: [0.20, 0.50] };
  const WORDS_MARGIN = 24;          // CSS px round the words where a near mote is drawn over them
  const FRONT_PAD = 96;             // and the front canvas's room beyond that, for the biggest blurred discs

  // ---- the frame rate ----
  const FPS_CALM = 30;              // the drift is slow: 30 frames a second look the same, for half the work
  const FPS_STIR = 60;              // a quick cursor gets the full rate
  const STIR_HOLD = 2;              // seconds at the full rate after the last stir, while the stirred air settles

  // ---- the air ----
  const DRIFT = [0.0012, 0.0006, 0.0010];   // m/s: a slow drift, rising a little in the warm light
  const SETTLE = 0.0025;                    // m/s: the biggest motes sink this fast
  const JITTER = 0.0015;                    // m/s: each mote's own wander

  // ---- the stir ----
  const SPEED_FROM = 150, SPEED_TO = 2550;  // CSS px/s: below the first nothing moves; the effect is full at the second
  const DRAG = 0.06;                        // a mote right on the cursor's path takes this much of its speed
  const ASIDE = 0.03;                       // and is pushed aside this much
  const DEPTH = 0.025;                      // and a touch toward or away from the lens
  const SETTLE_BACK = 0.9;                  // seconds for the stirred air to calm down

  let S = null;                             // the scene: window, sun, kick, the Canary as a box
  let C = null;                             // the camera of the frame in use
  let frameKey = '';
  let dpr = 1, cw = 0, ch = 0, sc = 1, ox = 0, oy = 0;
  let N = 0;
  let px, py, pz, vx, vy, vz, jx, jy, jz, rr, ee, age, tw, tf, ta, sx, sy, sd, ang, spin, op, sk, bk, fwx, fwy, fwz;
  let t = 0, last = 0, raf = 0, fps = 60, drawn = 0, shown = 0, inFront = 0, tick = 0, lively = -1;
  // where the words are, in CSS px within the hero: near motes inside `route` go on the front canvas
  const fr = { route: [0, 0, 0, 0] };
  let veilKey = 'wide';
  const still = () => reduce.matches || (!LAB && (opt.paused || !inView));

  // ---- small helpers ----
  const sstep = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const gauss = () => (Math.random() + Math.random() + Math.random() + Math.random() - 2) * 1.732;
  // a table of them, read from a fresh random place each frame: the wander needs three a mote a frame
  const GN = 1 << 16, GT = new Float32Array(GN);
  for (let i = 0; i < GN; i++) GT[i] = gauss();
  let gi = 0;
  function mulberry(a) {
    return () => {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let q = Math.imul(a ^ (a >>> 15), 1 | a);
      q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q;
      return ((q ^ (q >>> 14)) >>> 0) / 4294967296;
    };
  }
  function unit(rnd) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    return [s * Math.cos(a), s * Math.sin(a), z];
  }

  // The room's air currents: a few slow, wide swirls (each divergence-free, so the dust neither bunches nor thins).
  const MODES = (() => {
    const rnd = mulberry(11), out = [];
    for (let i = 0; i < 6; i++) {
      const k = unit(rnd), e0 = unit(rnd);
      const kd = e0[0] * k[0] + e0[1] * k[1] + e0[2] * k[2];
      let e = [e0[0] - k[0] * kd, e0[1] - k[1] * kd, e0[2] - k[2] * kd];
      const en = Math.hypot(e[0], e[1], e[2]); e = e.map((v) => v / en);
      const f = [k[1] * e[2] - k[2] * e[1], k[2] * e[0] - k[0] * e[2], k[0] * e[1] - k[1] * e[0]];
      const kk = (2 * Math.PI) / (0.25 + 0.5 * rnd());
      out.push({ kx: k[0] * kk, ky: k[1] * kk, kz: k[2] * kk, fx: f[0], fy: f[1], fz: f[2],
                 u: 0.003 + 0.004 * rnd(), w: 0.05 + 0.15 * rnd(), p: rnd() * Math.PI * 2 });
    }
    return out;
  })();

  // ---- the scene ----
  function prep(s) {
    const d = s.sun.dir, n = Math.hypot(d[0], d[1], d[2]);
    const w = s.window, M = s.device.matrix;
    return {
      raw: s,
      toSun: [-d[0] / n, -d[1] / n, -d[2] / n],
      win: { x: w.x, y0: w.y0, y1: w.y1, z0: w.z0, z1: w.z1, ym: (w.y0 + w.y1) / 2, zm: (w.z0 + w.z1) / 2, hb: w.bar / 2 },
      tanHalf: Math.tan((s.sun.angle * Math.PI) / 360),          // half the sun's width: the soft edge of a shaft
      dev: {
        R: [[M[0][0], M[0][1], M[0][2]], [M[1][0], M[1][1], M[1][2]], [M[2][0], M[2][1], M[2][2]]],
        t: [M[0][3], M[1][3], M[2][3]],
        h: s.device.size.map((v) => v / 2 + 0.001),
      },
      kicks: s.kicks.map((k) => {
        const cosH = Math.cos(k.half);
        return { loc: k.loc, axis: k.axis, cosH, blend: (1 - cosH) * k.blend, near: Math.cos(k.half + 0.07),
                 I: k.watts / (4 * Math.PI) / s.sun.strength };
      }),
    };
  }

  function camera(c) {
    const M = c.matrix, W = c.res[0], H = c.res[1], big = Math.max(W, H);
    const f = c.lens / 1000, fstop = c.fstop || 1e6;
    // Which way the sensor spans the picture, as Blender's sensor fit has it: AUTO, the long side; VERTICAL, the
    // height (the 2.4:1 hero keeps the 16:9 frame's vertical view that way); HORIZONTAL, the width.
    const [span, across] = c.fit === 'VERTICAL' ? [c.sensor_h, H] : c.fit === 'HORIZONTAL' ? [c.sensor, W] : [c.sensor, big];
    return {
      t: [M[0][3], M[1][3], M[2][3]],
      right: [M[0][0], M[1][0], M[2][0]], up: [M[0][1], M[1][1], M[2][1]], back: [M[0][2], M[1][2], M[2][2]],
      W, H, fpx: (c.lens / span) * across,
      shx: -c.shift[0] * big, shy: c.shift[1] * big,
      focus: c.focus,
      coc: ((f * f) / (fstop * (c.focus - f)) / (span / 1000)) * across,   // blur diameter, render px, per |d−s|/d
    };
  }

  const P3 = [0, 0, 0];
  function project(x, y, z) {               // into P3: render px across, render px down, depth in metres
    const dx = x - C.t[0], dy = y - C.t[1], dz = z - C.t[2];
    const d = -(dx * C.back[0] + dy * C.back[1] + dz * C.back[2]);
    P3[2] = d;
    if (d <= 1e-4) return false;
    P3[0] = C.W / 2 + ((dx * C.right[0] + dy * C.right[1] + dz * C.right[2]) / d) * C.fpx + C.shx;
    P3[1] = C.H / 2 - ((dx * C.up[0] + dy * C.up[1] + dz * C.up[2]) / d) * C.fpx + C.shy;
    return true;
  }
  function inFrame() {
    const m = 0.04;
    return P3[2] > NEAR && P3[0] > -m * C.W && P3[0] < (1 + m) * C.W && P3[1] > -m * C.H && P3[1] < (1 + m) * C.H;
  }

  // Whether a line from (x,y,z), direction (dx,dy,dz), meets the Canary within len.
  function hitsDevice(x, y, z, dx, dy, dz, len) {
    const D = S.dev, R = D.R;
    const qx = x - D.t[0], qy = y - D.t[1], qz = z - D.t[2];
    let lo = 0, hi = len;
    for (let i = 0; i < 3; i++) {
      const o = qx * R[0][i] + qy * R[1][i] + qz * R[2][i];
      const d = dx * R[0][i] + dy * R[1][i] + dz * R[2][i];
      const h = D.h[i];
      if (Math.abs(d) < 1e-9) { if (o < -h || o > h) return false; continue; }
      let a = (-h - o) / d, b = (h - o) / d;
      if (a > b) { const s = a; a = b; b = s; }
      if (a > lo) lo = a;
      if (b < hi) hi = b;
      if (lo > hi) return false;
    }
    return true;
  }
  function insideDevice(x, y, z) {
    const D = S.dev, R = D.R;
    const qx = x - D.t[0], qy = y - D.t[1], qz = z - D.t[2];
    for (let i = 0; i < 3; i++) {
      const o = qx * R[0][i] + qy * R[1][i] + qz * R[2][i];
      if (o < -D.h[i] || o > D.h[i]) return false;
    }
    return true;
  }

  // How much sun gets through the window to (x,y,z), measured where its line to the sun crosses the plane x = wx.
  function pane(x, y, z, wx) {
    const w = S.win, s = S.toSun;
    const tt = (wx - x) / s[0];
    if (tt <= 0) return 0;
    const qy = y + s[1] * tt, qz = z + s[2] * tt;
    const soft = Math.max(0.0015, tt * S.tanHalf), k = 0.5 / soft;
    const a = sstep((Math.min(qy - w.y0, w.y1 - qy) + soft) * k);
    if (a === 0) return 0;
    const b = sstep((Math.min(qz - w.z0, w.z1 - qz) + soft) * k);
    if (b === 0) return 0;
    return a * b * (1 - sstep((w.hb + soft - Math.abs(qy - w.ym)) * k)) * (1 - sstep((w.hb + soft - Math.abs(qz - w.zm)) * k));
  }
  function sunLight(x, y, z) {               // the wall is 5 cm thick: the light must clear both its faces
    const a = pane(x, y, z, S.win.x + 0.025);
    if (a === 0) return 0;
    const b = pane(x, y, z, S.win.x - 0.025);
    if (b === 0) return 0;
    const s = S.toSun;
    return hitsDevice(x, y, z, s[0], s[1], s[2], 3) ? 0 : Math.min(a, b);
  }
  function kickLight(x, y, z) {
    let L = 0;
    for (const k of S.kicks) {
      const dx = k.loc[0] - x, dy = k.loc[1] - y, dz = k.loc[2] - z, n = Math.hypot(dx, dy, dz);
      const m = sstep((-(dx * k.axis[0] + dy * k.axis[1] + dz * k.axis[2]) / n - k.cosH) / k.blend);
      if (m === 0 || hitsDevice(x, y, z, dx / n, dy / n, dz / n, n)) continue;
      L += (m * k.I) / (n * n);
    }
    return L * KICK_GAIN;
  }
  // Near enough a beam to be worth keeping (motes farther out could never be seen, so they are not simulated).
  function nearLight(x, y, z) {
    const w = S.win, s = S.toSun;
    const tt = (w.x - x) / s[0];
    if (tt > 0) {
      const qy = y + s[1] * tt, qz = z + s[2] * tt;
      if (qy > w.y0 - MARGIN && qy < w.y1 + MARGIN && qz > w.z0 - MARGIN && qz < w.z1 + MARGIN) return true;
    }
    for (const k of S.kicks) {
      const dx = x - k.loc[0], dy = y - k.loc[1], dz = z - k.loc[2];
      if ((dx * k.axis[0] + dy * k.axis[1] + dz * k.axis[2]) / Math.hypot(dx, dy, dz) > k.near) return true;
    }
    return false;
  }
  function inAir(x, y, z) {
    return x > BOX.x0 && x < BOX.x1 && y > BOX.y0 && y < BOX.y1 && z > BOX.z0 && z < BOX.z1 && !insideDevice(x, y, z);
  }
  function keep(x, y, z) {
    return inAir(x, y, z) && nearLight(x, y, z) && project(x, y, z) && inFrame();
  }

  // ---- the motes ----
  function seed() {
    let hit = 0;
    const tries = 40000;
    for (let i = 0; i < tries; i++) {
      if (keep(BOX.x0 + Math.random() * (BOX.x1 - BOX.x0), BOX.y0 + Math.random() * (BOX.y1 - BOX.y0),
               BOX.z0 + Math.random() * (BOX.z1 - BOX.z0))) hit++;
    }
    const vol = (BOX.x1 - BOX.x0) * (BOX.y1 - BOX.y0) * (BOX.z1 - BOX.z0) * (hit / tries);
    N = Math.max(1, Math.round(DENSITY * vol * opt.density));
    const F = () => new Float32Array(N);
    px = F(); py = F(); pz = F(); vx = F(); vy = F(); vz = F(); jx = F(); jy = F(); jz = F();
    rr = F(); ee = F(); age = F(); tw = F(); tf = F(); ta = F(); sx = F(); sy = F(); sd = F();
    ang = F(); spin = F(); op = F(); sk = new Uint8Array(N); bk = new Uint8Array(N); fwx = F(); fwy = F(); fwz = F();
    for (let i = 0; i < N; i++) place(i, true);
  }
  // The room's swirls where mote i is now. They change over tens of centimetres and seconds, so each mote's is
  // worked out every fourth frame (and when it is placed) and kept in between.
  function flow(i) {
    const x = px[i], y = py[i], z = pz[i];
    let ux = 0, uy = 0, uz = 0;
    for (let m = 0; m < MODES.length; m++) {
      const o = MODES[m], c = Math.cos(o.kx * x + o.ky * y + o.kz * z + o.w * t + o.p) * o.u;
      ux += c * o.fx; uy += c * o.fy; uz += c * o.fz;
    }
    fwx[i] = ux; fwy[i] = uy; fwz[i] = uz;
  }
  function place(i, settled) {
    let x, y, z, n = 0;
    do {
      x = BOX.x0 + Math.random() * (BOX.x1 - BOX.x0);
      y = BOX.y0 + Math.random() * (BOX.y1 - BOX.y0);
      z = BOX.z0 + Math.random() * (BOX.z1 - BOX.z0);
    } while (!keep(x, y, z) && ++n < 400);
    px[i] = x; py[i] = y; pz[i] = z;
    flow(i);
    sx[i] = ox + P3[0] * sc; sy[i] = oy + P3[1] * sc; sd[i] = P3[2];
    vx[i] = vy[i] = vz[i] = jx[i] = jy[i] = jz[i] = ee[i] = 0;
    age[i] = settled ? FADE_IN : 0;
    rr[i] = R_MAX * (0.06 + 0.94 * Math.pow(Math.random(), 6));       // 0.03 to 0.5 mm, mostly the small end
    tw[i] = Math.random() * Math.PI * 2;
    tf[i] = 0.6 + 2.2 * Math.random();
    ta[i] = Math.random() < 0.4 ? 0.2 + 0.35 * Math.random() : 0;     // some are flakes that glint as they turn
    // its look: which grain, cluster or fibre it is in focus, which blurred disc it makes, its tint, how it turns
    const tint = Math.random();
    const tn = tint < 0.6 ? 0 : tint < 0.9 ? 1 : 2;                   // pale warm, golden, near white
    sk[i] = tn * SPECKS_PER_TINT + Math.floor(Math.random() * SPECKS_PER_TINT);
    bk[i] = tn * DISCS_PER_TINT + Math.floor(Math.random() * DISCS_PER_TINT);
    ang[i] = Math.random() * Math.PI * 2;
    spin[i] = (Math.random() - 0.5) * 0.9;                            // rad/s, as it tumbles
    op[i] = 0.75 + 0.25 * Math.random();
  }

  // ---- the cursor ----
  // The cursor's speed comes from the pointer events' own times, so a slow or uneven frame rate cannot inflate it.
  const ptr = { x: 0, y: 0, lx: 0, ly: 0, t: 0, has: false, moved: false, vx: 0, vy: 0 };
  const trace = [];                            // recent [cursor px/s, stir], for checking
  hero.addEventListener('pointermove', (e) => {
    const r = hero.getBoundingClientRect();
    const x = e.clientX - r.left, y = e.clientY - r.top, now = e.timeStamp;
    const gap = (now - ptr.t) / 1000;
    if (!ptr.has || gap > 0.1) {               // a new movement: no speed yet
      ptr.lx = ptr.x = x; ptr.ly = ptr.y = y; ptr.t = now; ptr.vx = ptr.vy = 0; ptr.has = true;
      return;
    }
    if (gap > 0) {
      const a = 1 - Math.exp(-gap / 0.04);     // smoothed over about 40 ms
      ptr.vx += ((x - ptr.x) / gap - ptr.vx) * a;
      ptr.vy += ((y - ptr.y) / gap - ptr.vy) * a;
    }
    ptr.x = x; ptr.y = y; ptr.t = now; ptr.moved = true;
  }, { passive: true });
  hero.addEventListener('pointerleave', () => { ptr.has = false; ptr.moved = false; });
  hero.addEventListener('pointercancel', () => { ptr.has = false; ptr.moved = false; });

  function sweep() {
    if (!ptr.has || !ptr.moved) return null;
    const ax = ptr.lx, ay = ptr.ly, bx = ptr.x, by = ptr.y;
    ptr.lx = bx; ptr.ly = by; ptr.moved = false;
    const speed = Math.hypot(ptr.vx, ptr.vy);
    const s = Math.pow(sstep((speed - SPEED_FROM) / (SPEED_TO - SPEED_FROM)), 1.3) * opt.stir;
    trace.push([Math.round(speed), +s.toFixed(4)]);
    if (trace.length > 400) trace.shift();
    if (s < 0.002) return null;
    const R = Math.max(40, Math.min(110, 0.07 * Math.min(cw, ch)));
    const dx = bx - ax, dy = by - ay;
    return { ax, ay, dx, dy, len2: dx * dx + dy * dy, vx: ptr.vx, vy: ptr.vy, speed, s, R2: R * R };
  }

  // ---- one step of the air ----
  function step(dt) {
    const st = sweep();
    if (st) lively = t + STIR_HOLD;
    const calm = Math.exp(-dt / SETTLE_BACK), ecalm = Math.exp(-dt / 2), jk = Math.exp(-dt);
    const jsig = Math.sqrt(1 - jk * jk);
    const cr = C.right, cu = C.up, cb = C.back;
    const phase = tick++ & 3, GM = GN - 1;
    gi = (Math.random() * GN) | 0;
    for (let i = 0; i < N; i++) {
      const x = px[i], y = py[i], z = pz[i];
      const big = rr[i] / R_MAX;
      if ((i & 3) === phase) flow(i);
      const ux = DRIFT[0] + fwx[i], uy = DRIFT[1] + fwy[i], uz = DRIFT[2] - SETTLE * big * big + fwz[i];
      const js = (JITTER + 0.012 * ee[i]) * jsig;
      jx[i] = jx[i] * jk + js * GT[gi = (gi + 1) & GM];
      jy[i] = jy[i] * jk + js * GT[gi = (gi + 1) & GM];
      jz[i] = jz[i] * jk + js * GT[gi = (gi + 1) & GM];
      if (st && sd[i] > NEAR) {
        // how far the mote sits, on screen, from the cursor's path this frame
        const qx = sx[i] - st.ax, qy = sy[i] - st.ay;
        let h = st.len2 > 0 ? (qx * st.dx + qy * st.dy) / st.len2 : 0;
        h = h < 0 ? 0 : h > 1 ? 1 : h;
        const ex = qx - h * st.dx, ey = qy - h * st.dy, d2 = ex * ex + ey * ey;
        if (d2 < 4 * st.R2) {
          const f = Math.exp(-d2 / st.R2) * st.s;
          const wpp = sd[i] / (C.fpx * sc);                  // metres per CSS pixel at the mote's depth
          const el = Math.sqrt(d2) + 1;
          const gx = st.vx * DRAG + (ex / el) * st.speed * ASIDE;   // CSS px/s, across and down the screen
          const gy = st.vy * DRAG + (ey / el) * st.speed * ASIDE;
          const gz = (ta[i] > 0 ? 1 : -1) * (tw[i] > Math.PI ? 1 : -1) * st.speed * DEPTH;
          const tx = (gx * cr[0] - gy * cu[0] + gz * cb[0]) * wpp;
          const ty = (gx * cr[1] - gy * cu[1] + gz * cb[1]) * wpp;
          const tz = (gx * cr[2] - gy * cu[2] + gz * cb[2]) * wpp;
          const k = Math.min(1, f * 10 * dt);
          vx[i] += (tx - vx[i]) * k; vy[i] += (ty - vy[i]) * k; vz[i] += (tz - vz[i]) * k;
          ee[i] = Math.min(2, ee[i] + f * 6 * dt);
        }
      }
      vx[i] *= calm; vy[i] *= calm; vz[i] *= calm; ee[i] *= ecalm;
      const nx = x + (ux + vx[i] + jx[i]) * dt, ny = y + (uy + vy[i] + jy[i]) * dt, nz = z + (uz + vz[i] + jz[i]) * dt;
      age[i] += dt;
      ang[i] += (spin[i] * (1 + 3 * ee[i])) * dt;                    // stirred motes tumble faster
      if (!inAir(nx, ny, nz) || !nearLight(nx, ny, nz)) { place(i, false); continue; }
      px[i] = nx; py[i] = ny; pz[i] = nz;
    }
  }

  // ---- drawing ----
  // Real dust is not round. In focus a mote is a fuzzy grain, a few specks stuck together, or a fibre; out of focus
  // it is a soft disc shaped by the lens's aperture blades, a little uneven inside. Each shape is drawn once, in
  // three tints, and stamped with the mote's own turn and size. `norm` keeps every shape's total light the same,
  // so a shape changes the look, never the brightness.
  const TINTS = ['255, 238, 214', '255, 222, 176', '250, 246, 238'];
  const SPECKS_PER_TINT = 10, DISCS_PER_TINT = 8;
  const SPECK_PX = 48, SPECK_CORE = 3.2;     // a speck's canvas, and the radius in it that stands for the mote's R
  const DISC_PX = 96, DISC_R = 30;           // a disc's canvas, and its radius in it
  function canvas(n) { const c = document.createElement('canvas'); c.width = c.height = n; return c; }
  function lightIn(c) {                      // the sum of a stamp's alpha, in canvas pixels
    const a = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let s = 0;
    for (let i = 3; i < a.length; i += 4) s += a[i];
    return s / 255;
  }
  function blob(g, x, y, r, a, tint, stretch = 1, rot = 0) {
    g.save();
    g.translate(x, y); g.rotate(rot); g.scale(stretch, 1);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, r);
    gr.addColorStop(0, `rgba(${tint}, ${a})`);
    gr.addColorStop(0.35, `rgba(${tint}, ${a * 0.6})`);
    gr.addColorStop(1, `rgba(${tint}, 0)`);
    g.fillStyle = gr;
    g.fillRect(-r, -r, 2 * r, 2 * r);
    g.restore();
  }
  function speck(rnd, tint) {
    const c = canvas(SPECK_PX), g = c.getContext('2d'), m = SPECK_PX / 2;
    g.globalCompositeOperation = 'lighter';
    const kind = rnd();
    if (kind < 0.5) {                        // a grain: one lump, often not round, sometimes with a smaller one beside
      blob(g, m, m, 3.4 + rnd() * 1.6, 0.9, tint, 1 + rnd() * 0.9, rnd() * Math.PI);
      if (rnd() < 0.5) blob(g, m + (rnd() - 0.5) * 7, m + (rnd() - 0.5) * 7, 2 + rnd() * 1.5, 0.6, tint);
    } else if (kind < 0.86) {                // a cluster: a few specks stuck together
      const n = 3 + Math.floor(rnd() * 3);
      for (let i = 0; i < n; i++) blob(g, m + (rnd() - 0.5) * 10, m + (rnd() - 0.5) * 10, 2 + rnd() * 2, 0.45 + 0.45 * rnd(), tint);
    } else {                                 // a fibre: a short, thin streak, nearly straight, fading at its ends
      const len = 7 + rnd() * 9, bend = (rnd() - 0.5) * 2, n = 11;
      for (let i = 0; i < n; i++) {
        const u = i / (n - 1) - 0.5;
        blob(g, m + u * len, m + bend * (1 - 4 * u * u), 1.7, 0.6 * (1 - 2.4 * u * u) * (0.8 + 0.2 * rnd()), tint);
      }
    }
    return { c, norm: (Math.PI * SPECK_CORE * SPECK_CORE) / lightIn(c) };
  }
  // Two of each disc, the same shape: a soft one for small blur (a lens shows no blade edges there) and a crisper
  // one for big blur, where the aperture's blades show.
  function disc(seed, tint, crisp) {
    const rnd = mulberry(seed);
    const c = canvas(DISC_PX), g = c.getContext('2d'), m = DISC_PX / 2;
    const sides = [0, 0, 6, 7, 7, 8, 9][Math.floor(rnd() * 7)];  // 0: round
    const turn = rnd() * Math.PI, oval = 0.82 + 0.18 * rnd();
    const soft = crisp ? 1.6 + rnd() * 2.2 : 6 + rnd() * 2.5;
    // The shape is cast as a blurred shadow from off the canvas: a soft edge that every browser draws the same.
    const off = DISC_PX * 2;
    g.shadowColor = `rgba(${tint}, 1)`;
    g.shadowBlur = soft * 2;
    g.shadowOffsetX = off;
    g.beginPath();
    if (sides) {
      for (let i = 0; i <= sides; i++) {
        const a = turn + (i / sides) * Math.PI * 2;
        const X = m - off + Math.cos(a) * DISC_R, Y = m + Math.sin(a) * DISC_R * oval;
        if (i) g.lineTo(X, Y); else g.moveTo(X, Y);
      }
    } else {
      g.ellipse(m - off, m, DISC_R, DISC_R * oval, 0, 0, Math.PI * 2);
    }
    g.fillStyle = '#000';
    g.fill();
    g.shadowColor = 'transparent'; g.shadowBlur = 0; g.shadowOffsetX = 0;
    // inside: brighter at the rim or at the middle, and a few faint blotches (the lens's own dust and rings)
    g.globalCompositeOperation = 'destination-out';
    const rim = rnd() < 0.55, gr = g.createRadialGradient(m, m, 0, m, m, DISC_R);
    if (rim) {
      gr.addColorStop(0, 'rgba(0,0,0,0.38)'); gr.addColorStop(0.7, 'rgba(0,0,0,0.18)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.6, 'rgba(0,0,0,0.12)'); gr.addColorStop(1, 'rgba(0,0,0,0.3)');
    }
    g.fillStyle = gr;
    g.fillRect(0, 0, DISC_PX, DISC_PX);
    for (let i = 0, n = 2 + Math.floor(rnd() * 4); i < n; i++) {
      const a = rnd() * Math.PI * 2, d = rnd() * DISC_R * 0.7, r = 4 + rnd() * 9;
      const X = m + Math.cos(a) * d, Y = m + Math.sin(a) * d, b = g.createRadialGradient(X, Y, 0, X, Y, r);
      b.addColorStop(0, `rgba(0,0,0,${0.08 + rnd() * 0.14})`); b.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = b;
      g.fillRect(X - r, Y - r, 2 * r, 2 * r);
    }
    return { c, norm: (Math.PI * DISC_R * DISC_R) / lightIn(c) };
  }
  const SPECKS = [], DISCS = [];
  {
    const rnd = mulberry(23);
    for (const tint of TINTS) {
      for (let i = 0; i < SPECKS_PER_TINT; i++) SPECKS.push(speck(rnd, tint));
      for (let i = 0; i < DISCS_PER_TINT; i++) {
        const seed = 1000 + Math.floor(rnd() * 1e6);
        DISCS.push({ soft: disc(seed, tint, false), crisp: disc(seed, tint, true) });
      }
    }
  }
  // All the shapes on one canvas, a little apart: WebGL draws every mote from it in one call.
  const ATLAS = (() => {
    const all = [...SPECKS, ...DISCS.flatMap((d) => [d.soft, d.crisp])];
    const W = 1024, GAP = 4;
    let x = GAP, y = GAP, row = 0;
    for (const s of all) {
      const n = s.c.width;
      if (x + n + GAP > W) { x = GAP; y += row + GAP; row = 0; }
      s.x = x; s.y = y; s.n = n;
      x += n + GAP; row = Math.max(row, n);
    }
    const a = canvas(W);
    a.height = y + row + GAP;
    const g = a.getContext('2d');
    for (const s of all) g.drawImage(s.c, s.x, s.y);
    return a;
  })();
  // ---- the canvases ----
  // Each canvas is a surface. With WebGL, a stamp is nine numbers in a list, and the whole list is drawn in one call,
  // each mote a little square of the atlas, turned and stretched on the graphics card. Without, the 2D canvas stamps
  // them one by one. Both add the light up ('lighter'), so the picture is the same.
  const FORCE_2D = /[?&]dust2d\b/.test(location.search);
  const VS = `#version 300 es
in vec2 corner;
in vec4 pos;      // centre x, y; length, width (CSS px)
in vec2 turn;     // angle, alpha
in vec3 cell;     // the shape's corner in the atlas, and its size (atlas px)
uniform vec2 view, atlas;
out vec2 uv;
out float alpha;
void main() {
  float c = cos(turn.x), s = sin(turn.x);
  vec2 q = corner * pos.zw;
  vec2 p = pos.xy + vec2(c * q.x - s * q.y, s * q.x + c * q.y);
  gl_Position = vec4(p.x / view.x * 2.0 - 1.0, 1.0 - p.y / view.y * 2.0, 0.0, 1.0);
  uv = (cell.xy + (corner + 0.5) * cell.z) / atlas;
  alpha = turn.y;
}`;
  const FS = `#version 300 es
precision highp float;
uniform sampler2D tex;
in vec2 uv;
in float alpha;
out vec4 color;
void main() { color = texture(tex, uv) * alpha; }`;
  const STRIDE = 9;

  function glSurface(canvas) {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false,
                                             stencil: false, failIfMajorPerformanceCaveat: true });
    if (!gl) return null;
    let prog, vao, ibuf, uView, cap = 0, data = new Float32Array(4096 * STRIDE);
    function init() {
      const shader = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
      prog = gl.createProgram();
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return false;
      gl.useProgram(prog);
      vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const quad = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-0.5, -0.5, 0.5, -0.5, -0.5, 0.5, 0.5, 0.5]), gl.STATIC_DRAW);
      const at = (name) => gl.getAttribLocation(prog, name);
      gl.enableVertexAttribArray(at('corner'));
      gl.vertexAttribPointer(at('corner'), 2, gl.FLOAT, false, 0, 0);
      ibuf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, ibuf);
      cap = data.length / STRIDE;
      gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
      for (const [name, size, off] of [['pos', 4, 0], ['turn', 2, 4], ['cell', 3, 6]]) {
        gl.enableVertexAttribArray(at(name));
        gl.vertexAttribPointer(at(name), size, gl.FLOAT, false, STRIDE * 4, off * 4);
        gl.vertexAttribDivisor(at(name), 1);
      }
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, ATLAS);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.uniform1i(gl.getUniformLocation(prog, 'tex'), 0);
      gl.uniform2f(gl.getUniformLocation(prog, 'atlas'), ATLAS.width, ATLAS.height);
      uView = gl.getUniformLocation(prog, 'view');
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE);
      return true;
    }
    if (!init()) { console.warn('dust: WebGL shaders failed', gl.getProgramInfoLog(prog)); return null; }
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
    canvas.addEventListener('webglcontextrestored', () => { init(); draw(); });
    let n = 0, clip = null;
    const me = {
      canvas, o: [0, 0], w: 1, h: 1,
      resize(w, h) { me.w = w; me.h = h; canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr)); },
      begin(c) { n = 0; clip = c; },
      stamp(sh, x, y, w, h, a, alpha) {
        if (alpha < 0.004) return;
        if ((n + 1) * STRIDE > data.length) { const d = new Float32Array(data.length * 2); d.set(data); data = d; }
        const j = n++ * STRIDE;
        data[j] = x - me.o[0]; data[j + 1] = y - me.o[1]; data[j + 2] = w; data[j + 3] = h;
        data[j + 4] = a; data[j + 5] = alpha > 1 ? 1 : alpha;
        data[j + 6] = sh.x; data[j + 7] = sh.y; data[j + 8] = sh.n;
      },
      end() {
        if (gl.isContextLost()) return;
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.disable(gl.SCISSOR_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        if (!clip || !n) return;
        // only over the picture, never the bars round a fitted frame
        const x0 = Math.round((clip[0] - me.o[0]) * dpr), x1 = Math.round((clip[0] + clip[2] - me.o[0]) * dpr);
        const y0 = Math.round((clip[1] - me.o[1]) * dpr), y1 = Math.round((clip[1] + clip[3] - me.o[1]) * dpr);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(x0, canvas.height - y1, Math.max(0, x1 - x0), Math.max(0, y1 - y0));
        gl.useProgram(prog);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, ibuf);
        if (data.length / STRIDE > cap) { cap = data.length / STRIDE; gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW); }
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, n * STRIDE);
        gl.uniform2f(uView, me.w, me.h);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      },
    };
    return me;
  }
  function flatSurface(canvas) {
    const g = canvas.getContext('2d');
    let clip = null;
    const me = {
      canvas, g, o: [0, 0], w: 1, h: 1,
      resize(w, h) { me.w = w; me.h = h; canvas.width = Math.max(1, Math.round(w * dpr)); canvas.height = Math.max(1, Math.round(h * dpr)); },
      begin(c) {
        clip = c;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
        g.clearRect(0, 0, canvas.width, canvas.height);
        if (!clip) return;
        g.save();
        g.setTransform(dpr, 0, 0, dpr, -dpr * me.o[0], -dpr * me.o[1]);
        g.beginPath();
        g.rect(clip[0], clip[1], clip[2], clip[3]);    // only over the picture, never the bars round a fitted frame
        g.clip();
        g.globalCompositeOperation = 'lighter';
      },
      // shape sh centred at (x, y), w across its own length and h across its width, turned by a (x, y: CSS px in the hero)
      stamp(sh, x, y, w, h, a, alpha) {
        if (alpha < 0.004) return;
        const c = Math.cos(a), sn = Math.sin(a);
        g.setTransform(dpr * c * w, dpr * sn * w, -dpr * sn * h, dpr * c * h, dpr * (x - me.o[0]), dpr * (y - me.o[1]));
        g.globalAlpha = alpha > 1 ? 1 : alpha;
        g.drawImage(ATLAS, sh.x, sh.y, sh.n, sh.n, -0.5, -0.5, 1, 1);
      },
      end() {
        if (!clip) return;
        g.restore();
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = 1;
      },
    };
    return me;
  }
  // WebGL if it works on this canvas; if it fails after taking the canvas, a fresh copy of the canvas gets the 2D one
  function surface(canvas) {
    if (!FORCE_2D) {
      try {
        const s = glSurface(canvas);
        if (s) return s;
      } catch (e) { console.warn('dust: WebGL failed, drawing in 2D', e); }
      if (canvas.getContext('2d') === null) {
        const fresh = canvas.cloneNode(false);
        canvas.replaceWith(fresh);
        canvas = fresh;
      }
    }
    return flatSurface(canvas);
  }
  const main = surface(cv);
  const front = cvF ? surface(cvF) : null;
  const surfaces = front ? [main, front] : [main];

  // the lab's overlays (the unseen motes, the scene's outlines) are lines and dots: a 2D canvas, over WebGL's
  let over2d = null;
  function overlay() {
    if (main.g) return main.g;
    if (!over2d) {
      const c = document.createElement('canvas');
      c.setAttribute('aria-hidden', 'true');
      main.canvas.after(c);
      over2d = c.getContext('2d');
      sizeOverlay();
    }
    return over2d;
  }
  function sizeOverlay() {
    if (over2d) { over2d.canvas.width = Math.round(cw * dpr); over2d.canvas.height = Math.round(ch * dpr); }
  }

  // how much of a mote behind the words shows, at (X, Y)
  function veil(X, Y) {
    if (LAB || !front) return 1;
    const [a, b] = VEIL[veilKey], u = veilKey === 'tall' ? Y / ch : X / cw;
    return u <= a ? VEIL.faint : u >= b ? 1 : VEIL.faint + ((1 - VEIL.faint) * (u - a)) / (b - a);
  }
  function draw() {
    drawn = 0; inFront = 0;
    const on = !opt.ref && C;
    const clip = on ? [ox, oy, C.W * sc, C.H * sc] : null;
    for (const f of surfaces) f.begin(clip);
    if (on) motes();
    for (const f of surfaces) f.end();
    shown = drawn;
    if (over2d) { over2d.setTransform(1, 0, 0, 1, 0, 0); over2d.clearRect(0, 0, over2d.canvas.width, over2d.canvas.height); }
    if (on && (opt.unlit || opt.geo)) {
      const g = overlay();
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (opt.unlit) {                          // where the unseen motes are: the air kept moving round the beams
        g.fillStyle = 'rgba(120, 200, 255, 0.45)';
        for (let i = 0; i < N; i++) if (sd[i] > NEAR) g.fillRect(sx[i] - 0.75, sy[i] - 0.75, 1.5, 1.5);
      }
      if (opt.geo) geometry(g);
    }
  }
  function motes() {
    const gain = GAIN * opt.glow, k = C.fpx * sc, cam = C.t, plane = C.focus * FRONT;
    const [rx0, ry0, rx1, ry1] = fr.route;
    for (let i = 0; i < N; i++) {
      const x = px[i], y = py[i], z = pz[i];
      if (!project(x, y, z) || !inFrame()) { place(i, false); continue; }
      const d = P3[2], X = ox + P3[0] * sc, Y = oy + P3[1] * sc;
      const mdx = X - sx[i], mdy = Y - sy[i];                         // how far it moved on screen since last frame
      sx[i] = X; sy[i] = Y; sd[i] = d;
      const L = sunLight(x, y, z) + kickLight(x, y, z);
      if (L < 0.003) continue;
      const rp = (rr[i] * k) / d;                                     // the mote itself, CSS px
      const blur = 0.5 * C.coc * (Math.abs(d - C.focus) / d) * sc;   // its blur, CSS px
      const R = Math.sqrt(rp * rp + blur * blur + 0.36);             // never sharper than a fuzzy 0.6 px
      let I = (L * gain * rp * rp) / (R * R);
      I *= (1 + ta[i] * Math.sin(tw[i] + tf[i] * t)) * sstep(age[i] / FADE_IN) * op[i];
      if (I * R * R < 0.0025) continue;
      const tcx = cam[0] - x, tcy = cam[1] - y, tcz = cam[2] - z, tl = Math.hypot(tcx, tcy, tcz);
      if (hitsDevice(x, y, z, tcx / tl, tcy / tl, tcz / tl, tl)) continue;   // behind the Canary
      const tone = 1 - Math.exp(-1.3 * I);
      const m = sstep((blur - 1.0) / 2.5);                            // 0: a speck in focus, 1: a blurred disc
      // a quick mote smears a little, as it would over a film camera's half-frame shutter
      let smear = age[i] > 0.1 ? Math.hypot(mdx, mdy) * 0.5 : 0;
      if (smear > 14) smear = 14;
      const moving = smear > 0.6, ma = moving ? Math.atan2(mdy, mdx) : 0;
      // In front of the words' plane: full strength, and over the words when near them. Behind it: under the
      // words, and fainter across them.
      const near = front && d < plane;
      const out = near && X > rx0 && X < rx1 && Y > ry0 && Y < ry1 ? front : main;
      const lit = near ? tone : tone * veil(X, Y);
      if (near) inFront++;
      if (m < 1) {
        const sp = SPECKS[sk[i]], base = (SPECK_PX * R) / SPECK_CORE;
        // it tumbles: its length shortens and lengthens as it turns toward and away from the lens
        const len = base * (0.45 + 0.55 * Math.abs(Math.cos(tw[i] * 0.7 + tf[i] * 0.35 * t)));
        if (moving) out.stamp(sp, X, Y, len + smear * 2, base, ma, (1 - m) * lit * sp.norm * len / (len + smear * 2));
        else out.stamp(sp, X, Y, len, base, ang[i], (1 - m) * lit * sp.norm);
      }
      if (m > 0) {
        const pair = DISCS[bk[i]], base = (DISC_PX * R) / DISC_R;
        // toward the picture's edges a lens clips its blur into a cat's eye, long across the radius
        const rx = X - (ox + (C.W * sc) / 2), ry = Y - (oy + (C.H * sc) / 2);
        const rho = Math.hypot(rx, ry) / (0.5 * Math.hypot(C.W * sc, C.H * sc));
        const squeeze = 1 - 0.32 * rho * rho;
        const a = moving ? ma : Math.atan2(ry, rx) + Math.PI / 2;
        const w = moving ? base + smear * 2 : base, keepLight = base / w;
        const crisp = sstep((R - 5) / 9);                             // blade edges only on big blur
        if (crisp < 1) out.stamp(pair.soft, X, Y, w, base * squeeze, a, m * (1 - crisp) * lit * pair.soft.norm * keepLight);
        if (crisp > 0) out.stamp(pair.crisp, X, Y, w, base * squeeze, a, m * crisp * lit * pair.crisp.norm * keepLight);
      }
      drawn++;
    }
  }

  function line(g, pts) {                       // world points, joined on screen
    g.beginPath();
    let on = false;
    for (const p of pts) {
      if (!project(p[0], p[1], p[2])) { on = false; continue; }
      const X = ox + P3[0] * sc, Y = oy + P3[1] * sc;
      if (on) g.lineTo(X, Y); else g.moveTo(X, Y);
      on = true;
    }
    g.stroke();
  }
  function geometry(g) {
    g.lineWidth = 1.5;
    g.strokeStyle = '#FFD21E';
    const D = S.dev, h = D.h, R = D.R;
    const corner = (a, b, c) => {
      const l = [a * h[0], b * h[1], c * h[2]];
      return [0, 1, 2].map((r) => R[r][0] * l[0] + R[r][1] * l[1] + R[r][2] * l[2] + D.t[r]);
    };
    for (const a of [-1, 1]) for (const b of [-1, 1]) {
      line(g, [corner(a, b, -1), corner(a, b, 1)]);
      line(g, [corner(a, -1, b), corner(a, 1, b)]);
      line(g, [corner(-1, a, b), corner(1, a, b)]);
    }
    const w = S.win;
    g.strokeStyle = '#78C8FF';
    for (const x of [w.x - 0.025, w.x + 0.025]) {
      line(g, [[x, w.y0, w.z0], [x, w.y1, w.z0], [x, w.y1, w.z1], [x, w.y0, w.z1], [x, w.y0, w.z0]]);
    }
    for (const k of S.kicks) {
      line(g, [k.loc, [k.loc[0] + k.axis[0] * 0.8, k.loc[1] + k.axis[1] * 0.8, k.loc[2] + k.axis[2] * 0.8]]);
    }
  }

  // ---- layout and the loop ----
  // the picture's object-position as fractions (percentages and keywords, which is all the site uses)
  function objectPosition(el) {
    const words = { left: 0, top: 0, center: 0.5, right: 1, bottom: 1 };
    const v = getComputedStyle(el).objectPosition.split(/\s+/).map((t) => (t in words ? words[t] : parseFloat(t) / 100));
    return [isFinite(v[0]) ? v[0] : 0.5, isFinite(v[1]) ? v[1] : 0.5];
  }
  // The front canvas covers the words' text (its lines, not the full width of their blocks) and a margin, in the hero.
  function placeFront(hr) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const range = document.createRange();
    for (const el of words ? words.children : []) {
      range.selectNodeContents(el);
      const b = range.getBoundingClientRect();
      if (!b.width) continue;
      x0 = Math.min(x0, b.left); y0 = Math.min(y0, b.top); x1 = Math.max(x1, b.right); y1 = Math.max(y1, b.bottom);
    }
    if (x0 === Infinity) { x0 = x1 = hr.left; y0 = y1 = hr.top; }
    const m = WORDS_MARGIN, p = WORDS_MARGIN + FRONT_PAD;
    fr.route = [x0 - hr.left - m, y0 - hr.top - m, x1 - hr.left + m, y1 - hr.top + m];
    const bx0 = Math.max(0, Math.floor(x0 - hr.left - p)), by0 = Math.max(0, Math.floor(y0 - hr.top - p));
    const bx1 = Math.min(cw, Math.ceil(x1 - hr.left + p)), by1 = Math.min(ch, Math.ceil(y1 - hr.top + p));
    front.o = [bx0, by0];
    Object.assign(front.canvas.style, { left: bx0 + 'px', top: by0 + 'px', width: (bx1 - bx0) + 'px', height: (by1 - by0) + 'px' });
    front.resize(bx1 - bx0, by1 - by0);
  }
  function layout() {
    if (!S) return;
    const r = hero.getBoundingClientRect();
    cw = r.width; ch = r.height;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    main.resize(cw, ch);
    sizeOverlay();
    if (front) placeFront(r);
    let key, fit, pos = [0.5, 0.5];
    if (LAB) {
      key = opt.frame === 'auto' ? (ch > cw ? 'tall' : 'wide') : opt.frame;
      fit = opt.frame === 'auto' ? 'cover' : 'contain';
      hero.dataset.fit = fit;
      const src = (opt.ref ? 'ref-' : RENDER_FILE[opt.render]) + key + '.webp';
      if (!img.getAttribute('src').endsWith(src)) img.setAttribute('src', src);
    } else {
      key = /-tall\./.test(img.currentSrc || img.src) ? 'tall' : 'wide';
      fit = 'cover';
      pos = objectPosition(img);
    }
    veilKey = key;
    const fresh = key !== frameKey;
    if (fresh) { frameKey = key; C = camera(S.raw.cams[key]); }
    sc = fit === 'cover' ? Math.max(cw / C.W, ch / C.H) : Math.min(cw / C.W, ch / C.H);
    ox = (cw - C.W * sc) * pos[0]; oy = (ch - C.H * sc) * pos[1];
    if (fresh || !px) seed();
    if (still()) draw();
  }

  const cost = { step: 0, draw: 0 };          // ms a frame, smoothed (for checking by hand)
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = now - last;
    // 30 frames a second while calm, the full rate (up to 60) for a moment after a stir; a frame that comes too soon
    // is skipped, and the screen keeps the last one. (2 ms of slack for the display's own timing.)
    if (last && gap < 1000 / (t < lively ? FPS_STIR : FPS_CALM) - 2) return;
    let dt = last ? gap / 1000 : 1 / 60;
    last = now;
    if (dt > 0.05) dt = 0.05;
    if (dt > 0) fps = fps * 0.95 + (1 / dt) * 0.05;
    const t0 = performance.now();
    if (!opt.paused) { t += dt; step(dt); }
    const t1 = performance.now();
    draw();
    const t2 = performance.now();
    cost.step += (t1 - t0 - cost.step) * 0.05; cost.draw += (t2 - t1 - cost.draw) * 0.05;
  }
  function run() {
    cancelAnimationFrame(raf);
    last = 0;
    if (still()) {
      if (note && reduce.matches) {
        note.innerHTML = '<b>Reduced motion is on</b>, so the dust holds still and the cursor leaves it alone.';
      }
      draw();
    } else {
      raf = requestAnimationFrame(frame);
    }
  }
  reduce.addEventListener('change', run);

  if (read) setInterval(() => {
    if (!S) return;
    read.textContent = opt.ref ? "render's dust" : `${shown} lit · ${Math.round(fps)} fps`;
    read.title = `${shown} motes lit, ${N} drifting near the beams, ${Math.round(fps)} frames a second`;
  }, 500);

  // ---- the site's hero: a pause button, and no work while it is off screen ----
  if (!LAB) {
    const pause = hero.querySelector('[data-dust-pause]');
    if (pause) {
      const label = pause.querySelector('[data-dust-pause-label]');
      pause.hidden = false;
      pause.addEventListener('click', () => {
        opt.paused = !opt.paused;
        pause.setAttribute('aria-pressed', String(opt.paused));
        if (label) label.textContent = opt.paused ? 'Play the dust' : 'Pause the dust';
        run();
      });
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((en) => {
        const was = inView;
        inView = en[0].isIntersecting;
        if (inView !== was && S) run();
      }).observe(hero);
    }
    img.addEventListener('load', layout);    // the browser chose the other picture: the dust follows it
  }

  // ---- the controls (the test page only) ----
  if (LAB) {
  const sliders = {};
  function slider(id, key, after) {
    const el = document.getElementById(id), out = document.getElementById(id + '-out');
    const show = () => { el.value = opt[key]; out.textContent = opt[key].toFixed(2) + '×'; };
    show();
    el.addEventListener('input', () => {
      opt[key] = parseFloat(el.value);
      show();
      save();
      if (after) after();
      if (still()) draw();
    });
    sliders[key] = { show, after };
  }
  let reseed = 0;
  const reseedSoon = () => { clearTimeout(reseed); reseed = setTimeout(() => { if (S) seed(); if (still()) draw(); }, 150); };
  slider('density', 'density', reseedSoon);
  slider('stir', 'stir');
  slider('glow', 'glow');
  document.getElementById('reset').addEventListener('click', () => {
    const reseedNeeded = opt.density !== DEFAULTS.density;
    Object.assign(opt, DEFAULTS);
    Object.values(sliders).forEach((s) => s.show());
    save();
    if (reseedNeeded) reseedSoon();
    if (still()) draw();
  });
  // back to the page the panel was opened from, when there is one on this site
  try {
    const ref = new URL(document.referrer);
    if (ref.origin === location.origin && !ref.pathname.includes('/lab/')) document.getElementById('back').href = ref.href;
  } catch (e) { /* no referrer: the home page */ }
  document.querySelectorAll('[data-frame]').forEach((b) => b.addEventListener('click', () => {
    opt.frame = b.dataset.frame;
    document.querySelectorAll('[data-frame]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
    layout();
  }));
  // which render: the buttons, or R from the keyboard so the cursor can stay still
  const renderButtons = document.querySelectorAll('[data-render]');
  function setRender(r) {
    opt.render = r;
    renderButtons.forEach((o) => o.setAttribute('aria-pressed', String(o.dataset.render === r)));
    save();
    layout();
  }
  renderButtons.forEach((b) => b.addEventListener('click', () => setRender(b.dataset.render)));
  setRender(opt.render);
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'r' && e.key !== 'R') return;
    const t = e.target;
    if (e.ctrlKey || e.metaKey || e.altKey || (t.closest && t.closest('input, textarea, select'))) return;
    setRender(opt.render === '4096' ? '1024' : '4096');
  });
  // both renders in both frames load up front, so switching never flashes
  Object.values(RENDER_FILE).forEach((p) => ['wide', 'tall'].forEach((k) => { new Image().src = p + k + '.webp'; }));
  function toggle(id, key, after) {
    const b = document.getElementById(id);
    b.addEventListener('click', () => {
      opt[key] = !opt[key];
      b.setAttribute('aria-pressed', String(opt[key]));
      if (after) after();
      if (still()) draw();
    });
  }
  toggle('ref', 'ref', layout);
  toggle('unlit', 'unlit');
  toggle('geo', 'geo');
  toggle('pause', 'paused');
  }

  // for checking by hand in the console: where the motes are on screen, and how fast they move; how many are lit and
  // in front of the words; whether WebGL draws them; and what a frame costs (bench: n steps, then n draws, ms each)
  window.dustLab = {
    opt, trace, gl: !main.g,
    motes: () => ({ N, sx, sy, sd, vx, vy, vz, ee }),
    lit: () => ({ shown, inFront }),
    cost: () => ({ N, fps: Math.round(fps), step: +cost.step.toFixed(2), draw: +cost.draw.toFixed(2) }),
    bench(n = 120) {
      const a = performance.now();
      for (let k = 0; k < n; k++) { t += 1 / 60; step(1 / 60); }
      const b = performance.now();
      for (let k = 0; k < n; k++) draw();
      const c = performance.now();
      return { step: +((b - a) / n).toFixed(3), draw: +((c - b) / n).toFixed(3) };
    },
  };

  const ro = new ResizeObserver(layout);
  ro.observe(hero);
  if (words) ro.observe(words);                 // the words can reflow without the hero changing size
  if (document.fonts) document.fonts.ready.then(layout);
  fetch(BASE + 'scene.json')
    .then((r) => r.json())
    .then((s) => { S = prep(s); layout(); run(); })
    .catch(() => { if (note) note.textContent = 'scene.json did not load: open this page from the local server.'; });
})();
