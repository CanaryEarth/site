/* The scanner demo ("More than a monitor"): the RevA on its end in scanner mode, tilted away as its holder sees it,
   walking through a dark world of line drawings while sources of pollution go by. The screen is the firmware's own
   scanner, frame by frame (tools/scanner-demo.py has tools/hero-pages/scanner_frames.c draw them); this file only
   shows them. It loops; a tap on the screen moves to the next quantity, as on the device.

   assets/scan/scan.json carries the device's screen corners and horizon (from the render) and the walks: how fast,
   how long, and where each source stands. The same numbers made the readings, so the drawings and the screen agree.
   The frames come as one bit a pixel, each XORed with the one before and gzipped; the hatching the firmware draws is
   turned into the grey it stands for, as tools/six-screens.py does for the Six things screens. The page is drawn
   480 x 800 off screen, then scaled down with the browser's best filter to about the size it shows at, so the
   perspective has next to no shrinking left to do: shrunk by the transform alone, the bitmap broke up (user,
   26 November). No pause button (his call): it stops off screen, and holds a still when motion is reduced. */
(function(){
  "use strict";
  var root = document.querySelector("[data-scan]");
  if(!root || !window.fetch || !("DecompressionStream" in window)) return;   // the still picture stays

  var stage = root.querySelector(".scan-stage"), svg = root.querySelector(".scan-world");
  var canvas = root.querySelector(".scan-screen"), dev = root.querySelector(".scan-device");
  var tap = root.querySelector(".scan-tap");
  var status = root.querySelector("[data-scan-status]");
  var ctx = canvas.getContext("2d"), full = document.createElement("canvas");
  full.width = 480; full.height = 800;
  var fctx = full.getContext("2d"), over = new Image();
  if(!ctx || !fctx) return;
  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  var base = root.getAttribute("data-scan").replace(/[^\/]*$/, "");
  var NS = "http://www.w3.org/2000/svg";

  var cfg, order, walks = {}, cur = 0;
  var clock = 0, lastTs = null, raf = 0, userPaused = reduce.matches, onScreen = false;
  var shown = -1, bits = new Uint8Array(48000);
  var L = {};                                   // the layout: stage size, device, vanishing point, floor scale

  /* ---------- frames ---------- */
  function load(name){
    var w = walks[name];
    if(w.ready) return w.ready;
    w.ready = fetch(base + name + ".bin").then(function(r){ return r.arrayBuffer(); }).then(function(buf){
      var b = new Uint8Array(buf);
      if(b[0] !== 0x1f || b[1] !== 0x8b){ return buf; }        // a server already undid the gzip
      return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    }).then(function(buf){ w.data = new Uint8Array(buf); return w; });
    return w.ready;
  }

  /* frame k of the current walk into `bits`: XOR forward from the last one shown, or from the first */
  function seek(w, k){
    var F = 48000, d = w.data, i, j;
    if(k === shown + 1 && shown >= 0){
      for(j = 0, i = k * F; j < F; j++, i++) bits[j] ^= d[i];
    } else {
      bits.set(d.subarray(0, F));
      for(var f = 1; f <= k; f++) for(j = 0, i = f * F; j < F; j++, i++) bits[j] ^= d[i];
    }
    shown = k;
  }

  /* the firmware's hatching turned into grey (tools/six-screens.py, greys()), then onto the canvas */
  var N = 480 * 800, A = new Float32Array(N), T1 = new Float32Array(N), T2 = new Float32Array(N);
  var T3 = new Float32Array(N), S = new Float64Array(481 * 801), img = ctx.createImageData(480, 800);
  var PAPER = [228, 229, 225], INK = [30, 31, 32];
  function boxMean(src, out, lo, hi){
    var x, y, W1 = 481;
    for(y = 0; y < 800; y++){
      var run = 0;
      for(x = 0; x < 480; x++){ run += src[y * 480 + x]; S[(y + 1) * W1 + x + 1] = S[y * W1 + x + 1] + run; }
    }
    for(y = 0; y < 800; y++){
      var y0 = Math.max(0, y + lo), y1 = Math.min(799, y + hi);
      for(x = 0; x < 480; x++){
        var x0 = Math.max(0, x + lo), x1 = Math.min(479, x + hi);
        var s = S[(y1 + 1) * W1 + x1 + 1] - S[y0 * W1 + x1 + 1] - S[(y1 + 1) * W1 + x0] + S[y0 * W1 + x0];
        out[y * 480 + x] = s / ((x1 - x0 + 1) * (y1 - y0 + 1));
      }
    }
  }
  var G = [0.00443, 0.05399, 0.24197, 0.39894, 0.24197, 0.05399, 0.00443];
  function gauss(src, tmp, out){
    var x, y, k, s;
    for(y = 0; y < 800; y++) for(x = 0; x < 480; x++){
      s = 0; for(k = -3; k <= 3; k++) s += G[k + 3] * src[y * 480 + Math.min(479, Math.max(0, x + k))];
      tmp[y * 480 + x] = s;
    }
    for(y = 0; y < 800; y++) for(x = 0; x < 480; x++){
      s = 0; for(k = -3; k <= 3; k++) s += G[k + 3] * tmp[Math.min(799, Math.max(0, y + k)) * 480 + x];
      out[y * 480 + x] = s;
    }
  }
  function paint(){
    var i, x, y;
    for(y = 0; y < 800; y++) for(x = 0; x < 480; x++){
      i = y * 480 + x;
      A[i] = (bits[y * 60 + (x >> 3)] >> (7 - (x & 7))) & 1 ? 0 : 1;    // 1 = paper
    }
    for(i = 0; i < N; i++){ T3[i] = (i % 480) ? Math.abs(A[i] - A[i - 1]) : 0; }
    boxMean(T3, T1, -3, 3);
    for(i = 0; i < N; i++){ T3[i] = i >= 480 ? Math.abs(A[i] - A[i - 480]) : 0; }
    boxMean(T3, T2, -3, 3);
    for(i = 0; i < N; i++){ var b = Math.max(T1[i], T2[i]); T3[i] = Math.min(1, Math.max(0, (b - 0.55) / 0.25)); }
    gauss(T3, T1, T2);                                                   // T2: how hatched each pixel is
    boxMean(A, T1, -2, 1);                                               // T1: the 4 x 4 mean
    var d = img.data;
    for(i = 0; i < N; i++){
      var h = T2[i], a = A[i] * (1 - h) + T1[i] * h, p = i * 4;
      d[p] = INK[0] + (PAPER[0] - INK[0]) * a; d[p + 1] = INK[1] + (PAPER[1] - INK[1]) * a;
      d[p + 2] = INK[2] + (PAPER[2] - INK[2]) * a; d[p + 3] = 255;
    }
    fctx.putImageData(img, 0, 0);
    if(over.complete && over.naturalWidth) fctx.drawImage(over, 0, 0);   // the tubes' surround, smoothed once
    blit();
  }
  /* the full page onto the on-screen canvas, at the size it is shown */
  function blit(){
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
  }

  /* ---------- the stage ---------- */
  /* matrix3d taking a w x h box onto four points: tl, tr, br, bl */
  function homography(w, h, P){
    var src = [[0, 0], [w, 0], [w, h], [0, h]], M = [], b = [], i, r, c, k;
    for(i = 0; i < 4; i++){
      var x = src[i][0], y = src[i][1], u = P[i][0], v = P[i][1];
      M.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
      M.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
    }
    for(c = 0; c < 8; c++){
      var m = c; for(r = c + 1; r < 8; r++) if(Math.abs(M[r][c]) > Math.abs(M[m][c])) m = r;
      var t = M[c]; M[c] = M[m]; M[m] = t; t = b[c]; b[c] = b[m]; b[m] = t;
      for(r = 0; r < 8; r++) if(r !== c){ var f = M[r][c] / M[c][c]; for(k = c; k < 8; k++) M[r][k] -= f * M[c][k]; b[r] -= f * b[c]; }
    }
    var h = b.map(function(v, i){ return v / M[i][i]; });
    return "matrix3d(" + [h[0], h[3], 0, h[6], h[1], h[4], 0, h[7], 0, 0, 1, 0, h[2], h[5], 0, 1].join(",") + ")";
  }

  function layout(){
    var W = stage.clientWidth, H = stage.clientHeight, narrow = H > W, D = cfg.device;   // the stage is 4:5 when narrow (site.css)
    var dw = W * (narrow ? 0.52 : 0.31), dh = dw * D.size[1] / D.size[0];
    var left = (W - dw) / 2, top = H - dh * 0.94;                       // its foot just off the bottom, as if held
    dev.style.width = dw + "px"; dev.style.left = left + "px"; dev.style.top = top + "px";
    if(!dev.srcset){
      dev.srcset = D.widths.map(function(w){ return "assets/img/scan/device-" + w + ".webp " + w + "w"; }).join(", ");
    }
    dev.sizes = Math.round(dw) + "px";
    var p = function(q){ return [left + q[0] * dw, top + q[1] * dh]; }, s = D.screen;
    var c = [p(s.tl), p(s.tr), p(s.br), p(s.bl)], cx = 0, cy = 0;
    c.forEach(function(q){ cx += q[0] / 4; cy += q[1] / 4; });
    // a hair beyond the hole, so no sliver of the stage shows between the picture and the case
    // the canvas at about the size the screen shows at, in device pixels (a little over, never more than the page)
    var dpr = window.devicePixelRatio || 1;
    var tall = Math.max(c[3][1] - c[0][1], c[2][1] - c[1][1]), wide = Math.max(c[2][0] - c[3][0], c[1][0] - c[0][0]);
    var sc = Math.min(1, 1.1 * dpr * Math.max(tall / 800, wide / 480));
    var cw = Math.max(60, Math.round(480 * sc)), ch = Math.round(cw * 800 / 480);
    if(canvas.width !== cw){ canvas.width = cw; canvas.height = ch; blit(); }
    canvas.style.width = cw / dpr + "px"; canvas.style.height = ch / dpr + "px";
    canvas.style.transform = homography(cw / dpr, ch / dpr,
      c.map(function(q){ return [cx + (q[0] - cx) * 1.012, cy + (q[1] - cy) * 1.008]; }));
    var xs = c.map(function(q){ return q[0]; }), ys = c.map(function(q){ return q[1]; });
    Object.assign(tap.style, { left: Math.min.apply(0, xs) + "px", top: Math.min.apply(0, ys) + "px",
      width: (Math.max.apply(0, xs) - Math.min.apply(0, xs)) + "px", height: (Math.max.apply(0, ys) - Math.min.apply(0, ys)) + "px" });
    var vx = left + D.horizon[0] * dw, vy = top + D.horizon[1] * dh;
    // the floor: 1 m ahead meets the bottom edge; sources stand this far either side of the path (in camera heights)
    // (the vanishing point is above the stage: the camera looks down on the Canary, as its holder does)
    L = { W: W, H: H, vx: vx, vy: vy, F: H - vy, lane: narrow ? 0.5 : 0.6, half: dw / 2, narrow: narrow };
    build();
    draw(true);
  }

  /* where a point X camera-heights to the side, z ahead and `up` above the floor lands (camera height 1) */
  function P(X, z, up){ return [L.vx + L.F * X / z, L.vy + L.F * (1 - (up || 0)) / z]; }
  function el(name, attrs, parent){
    var e = document.createElementNS(NS, name);
    for(var k in attrs) e.setAttribute(k, attrs[k]);
    if(parent) parent.appendChild(e);
    return e;
  }

  /* line drawings, 100 units to about 0.65 camera heights, standing on (0, 0) */
  var ICON = {
    cigarette: '<ellipse cx="0" cy="-4" rx="34" ry="8"/><path d="M-30 -8 L-28 -14 L28 -14 L30 -8"/><g transform="rotate(-14 -20 -22)"><rect x="-30" y="-27" width="62" height="9" rx="3"/><line x1="-12" y1="-27" x2="-12" y2="-18"/><path d="M32 -27 L36 -27 L36 -18 L32 -18" stroke-width="3"/></g>',
    candle: '<ellipse cx="0" cy="-3" rx="22" ry="6"/><path d="M-12 -6 L-12 -58 M12 -6 L12 -58"/><ellipse cx="0" cy="-58" rx="12" ry="3.5"/><path d="M0 -60 L0 -68"/>',
    toaster: '<rect x="-38" y="-46" width="76" height="44" rx="12"/><path d="M-24 -46 L-24 -58 L-6 -58 L-6 -46 M6 -46 L6 -58 L24 -58 L24 -46"/><path d="M38 -30 L46 -30"/>',
    bed: '<path d="M-60 -2 L-60 -46 M-60 -26 L60 -26 L60 -2 M-60 -12 L60 -12"/><rect x="-54" y="-38" width="22" height="10" rx="4"/><circle cx="-40" cy="-44" r="8"/><path d="M-30 -34 C-10 -44 30 -42 58 -30"/>',
    meeting: '<ellipse cx="0" cy="-30" rx="58" ry="10"/><path d="M-40 -26 L-40 -2 M40 -26 L40 -2"/><circle cx="-34" cy="-62" r="8"/><path d="M-48 -40 C-46 -52 -22 -52 -20 -40"/><circle cx="0" cy="-66" r="8"/><path d="M-14 -44 C-12 -56 12 -56 14 -44"/><circle cx="34" cy="-62" r="8"/><path d="M20 -40 C22 -52 46 -52 48 -40"/>',
    stove: '<rect x="-44" y="-40" width="88" height="38" rx="4"/><path d="M-44 -30 L44 -30"/><rect x="-30" y="-64" width="34" height="22" rx="3"/><path d="M-34 -64 L8 -64"/><path d="M14 -42 C10 -48 18 -50 16 -56 C22 -50 24 -46 20 -42 Z"/>',
    tree: '<path d="M0 0 L0 -150"/><path d="M0 -140 C-60 -150 -90 -200 -60 -240 C-40 -290 40 -300 70 -250 C130 -230 140 -170 90 -150 C60 -130 20 -132 0 -140 Z"/>',
  };
  var SMOKE = { cigarette: [36, -32], candle: [0, -70], toaster: [0, -62], bed: [-40, -54], meeting: [0, -76], stove: [-12, -66] };

  var g = {};
  function build(){
    svg.setAttribute("viewBox", "0 0 " + L.W + " " + L.H);
    svg.innerHTML = '<defs><filter id="scan-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="2.2" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
    g.grid = el("g", { "class": "scan-grid" }, svg);
    for(var k = -3; k <= 3; k++){                                   // lanes running to the vanishing point
      if(!k) continue;
      var X = k * L.lane * 0.62, a = P(X, 0.3), b = P(X, 80);
      el("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1] }, g.grid);
    }
    el("line", { x1: 0, y1: L.vy, x2: L.W, y2: L.vy, "class": "scan-horizon" }, g.grid);
    g.cross = [];
    for(var i = 0; i < 26; i++) g.cross.push(el("line", {}, g.grid));
    g.world = el("g", {}, svg);
    g.items = [];
    var w = cfg.walks[order[cur]];
    w.sources.forEach(function(src){
      var it = { src: src, g: el("g", { "class": "scan-src", filter: "url(#scan-glow)" }, g.world) };
      if(ICON[src.kind]) it.g.innerHTML = ICON[src.kind];
      if(SMOKE[src.kind]) it.smoke = el("g", { "class": "scan-smoke", filter: "url(#scan-glow)" }, g.world);
      g.items.push(it);
    });
  }

  function ahead(w, src, t){
    var z = ((src.at * w.length + w.start - w.speed * t) % w.length + w.length) % w.length;
    return z > w.length / 2 ? z - w.length : z;
  }
  function bump(w, z){ var d = z + w.lag, s = d > 0 ? w.rise : w.fall; return Math.exp(-d * d / (2 * s * s)); }
  function under(z, span){ var inside = Math.min(-z, span + z); return 1 / (1 + Math.exp(-inside / 0.175)); }
  function mix(h){                                                   // cyan to canary yellow
    var a = [127, 233, 255], b = [255, 210, 30];
    return "rgb(" + a.map(function(v, i){ return Math.round(v + (b[i] - v) * h); }).join(",") + ")";
  }
  function wisps(x0, y0, k, toward, n, t, h){
    var s = "";
    for(var i = 0; i < n; i++){
      var y = y0 - i * 8 * k, x1 = x0 + toward * (28 + i * 15) * k * (0.6 + h);
      var amp = (8 + i * 3) * k, ph = t * 1.6 + i * 0.9;
      s += '<path d="M' + x0 + ' ' + y + ' C' + (x0 + (x1 - x0) * 0.3) + ' ' + (y - amp * (2 + Math.sin(ph))) + ', ' +
        (x0 + (x1 - x0) * 0.65) + ' ' + (y + amp * (1.5 + Math.cos(ph))) + ', ' + x1 + ' ' + (y - amp * 1.2) + '" opacity="' + (0.6 - i * 0.07) + '"/>';
    }
    return s;
  }

  function draw(force){
    var w = cfg.walks[order[cur]], t = clock, i;
    // the floor's cross lines, a camera height apart, coming towards the viewer
    var off = (w.speed * t / 1.4) % 1;
    for(i = 0; i < g.cross.length; i++){
      var z = 0.6 + i - off;
      if(z < 0.35){ g.cross[i].setAttribute("visibility", "hidden"); continue; }
      var a = P(-8, z), b = P(8, z);
      g.cross[i].setAttribute("visibility", "visible");
      g.cross[i].setAttribute("x1", a[0]); g.cross[i].setAttribute("y1", a[1]);
      g.cross[i].setAttribute("x2", b[0]); g.cross[i].setAttribute("y2", b[1]);
      g.cross[i].setAttribute("stroke-opacity", Math.min(1, 2.4 / z));
    }
    var uv = w.quantity === "UV-B", shade = 1;
    g.items.forEach(function(it){
      var s = it.src;
      if(s.kind === "sun") return;
      var zz = ahead(w, s, t) / 1.4;                               // metres to camera heights
      if(uv) shade *= 1 - s.cut * under(ahead(w, s, t) - (s.off || 0), s.span);
      var h = uv ? 0 : bump(w, ahead(w, s, t));
      if(s.kind === "shelter"){ drawShelter(it, w, t, zz, s); return; }
      if(zz < 0.32 || zz > w.length / 2 / 1.4){ it.g.setAttribute("visibility", "hidden"); if(it.smoke) it.smoke.innerHTML = ""; return; }
      var X = s.lane * L.lane, q = P(X, zz), k = L.F * 0.45 / zz / 100;
      var fade = Math.min(1, (w.length / 2 / 1.4 - zz) / 2.5);
      it.g.setAttribute("visibility", "visible");
      it.g.setAttribute("transform", "translate(" + q[0] + "," + q[1] + ") scale(" + (s.lane > 0 ? -k : k) + "," + k + ")");
      it.g.setAttribute("stroke", mix(h));
      it.g.setAttribute("stroke-width", 2.2 / Math.sqrt(k));
      it.g.setAttribute("opacity", fade);
      if(it.smoke){
        var o = SMOKE[s.kind], sx = q[0] + (s.lane > 0 ? -o[0] : o[0]) * k, sy = q[1] + o[1] * k;
        it.smoke.setAttribute("stroke", mix(h));
        it.smoke.setAttribute("opacity", fade * (0.35 + 0.65 * h));
        it.smoke.innerHTML = wisps(sx, sy, k, -s.lane, 2 + Math.round(h * 4), t, h);
      }
    });
    if(uv){
      var sun = g.items[0], v = shade, sx = L.W * (L.narrow ? 0.8 : 0.84), sy = L.H * 0.15, r = Math.max(10, L.H * 0.035);
      sun.g.setAttribute("visibility", "visible");
      sun.g.setAttribute("transform", "translate(" + sx + "," + sy + ")");
      sun.g.setAttribute("stroke", mix(v));
      sun.g.setAttribute("opacity", 0.35 + 0.65 * v);
      if(!sun.g.firstChild || force){
        var rays = "";
        for(i = 0; i < 12; i++){ var an = i * Math.PI / 6; rays += '<line x1="' + Math.cos(an) * r * 1.5 + '" y1="' + Math.sin(an) * r * 1.5 + '" x2="' + Math.cos(an) * r * 2.1 + '" y2="' + Math.sin(an) * r * 2.1 + '"/>'; }
        sun.g.innerHTML = '<circle r="' + r + '"/>' + rays;
        sun.g.setAttribute("stroke-width", 1.6);
      }
      g.items.forEach(function(it){                                   // the tree's shade across the path
        if(it.src.kind !== "tree") return;
        var z0 = (ahead(w, it.src, t) - (it.src.off || 0)) / 1.4, z1 = z0 + it.src.span / 1.4;
        if(!it.shade) it.shade = el("path", { "class": "scan-shade" }, g.world);
        if(z1 < 0.35 || z0 > w.length / 2 / 1.4){ it.shade.setAttribute("d", ""); return; }
        var n = Math.max(0.35, z0), a = P(-0.9 * L.lane, n), b = P(0.9 * L.lane, n), c = P(0.9 * L.lane, z1), d = P(-0.9 * L.lane, z1);
        it.shade.setAttribute("d", "M" + a + " L" + b + " L" + c + " L" + d + " Z");
      });
    }
  }

  function drawShelter(it, w, t, zz, s){
    // a glass shelter over the path: glass walls either side, `span` long, a glint across each pane
    var z0 = Math.max(0.35, zz), z1 = zz + s.span / 1.4, X = L.lane * 1.15, hgt = 0.9, html = "";
    if(z1 < 0.35 || zz > w.length / 2 / 1.4){ it.g.setAttribute("visibility", "hidden"); return; }
    [-X, X].forEach(function(x){
      var a = P(x, z0), b = P(x, z0, hgt), c = P(x, z1, hgt), d = P(x, z1);
      html += '<path d="M' + a + ' L' + b + ' L' + c + ' L' + d + ' Z"/>';
      for(var k = 1; k < 5; k++){                                  // the panes, and a glint on each
        var zk = z0 + (z1 - z0) * k / 5;
        if(zk <= 0.35) continue;
        var p0 = P(x, zk), p1 = P(x, zk, hgt);
        html += '<path d="M' + p0 + ' L' + p1 + '" opacity=".6"/>';
      }
      for(var m = 0; m < 5; m++){
        var za = z0 + (z1 - z0) * (m + 0.25) / 5, zb = z0 + (z1 - z0) * (m + 0.6) / 5;
        var g1 = P(x, za, hgt * 0.25), g2 = P(x, zb, hgt * 0.75);
        html += '<path d="M' + g1 + ' L' + g2 + '" opacity=".4"/>';
      }
    });
    it.g.innerHTML = html;
    it.g.setAttribute("visibility", "visible");
    it.g.removeAttribute("transform");
    it.g.setAttribute("stroke", mix(0));
    it.g.setAttribute("stroke-width", 1.4);
    it.g.setAttribute("fill", "rgba(127,233,255,.05)");
    it.g.setAttribute("opacity", Math.min(1, (w.length / 2 / 1.4 - zz) / 2.5));
  }

  /* ---------- time ---------- */
  function frameAt(w){ return Math.floor(clock * cfg.fps) % w.frames; }
  function show(){
    var w = walks[order[cur]];
    if(!w.data) return;
    var k = frameAt(cfg.walks[order[cur]]);
    if(k !== shown){ seek(w, k); paint(); }
  }
  function tick(ts){
    raf = 0;
    if(lastTs !== null) clock += Math.min(0.1, (ts - lastTs) / 1000);
    lastTs = ts;
    var w = cfg.walks[order[cur]], T = w.frames / cfg.fps;
    if(clock >= T){ clock -= T; shown = -1; }
    draw(false);
    show();
    if(running()) raf = requestAnimationFrame(tick);
  }
  function running(){ return !userPaused && onScreen && walks[order[cur]].data; }
  function start(){ if(running() && !raf){ lastTs = null; raf = requestAnimationFrame(tick); } }
  function stop(){ if(raf){ cancelAnimationFrame(raf); raf = 0; } }

  function moment(){                                              // a telling still, for when it is not moving
    var w = cfg.walks[order[cur]];
    if(w.quantity === "UV-B") return 0;
    var s = w.sources[0];                                          // the first source, 1.8 m off and lit
    return ((s.at * w.length + w.start - 1.8) / w.speed) % (w.frames / cfg.fps);
  }

  function next(){
    stop();
    cur = (cur + 1) % order.length;
    var name = order[cur], w = cfg.walks[name];
    status.textContent = "Scanner showing " + (w.label === "UV" ? "UV" : w.label.toLowerCase()) + ".";
    shown = -1;
    clock = userPaused ? moment() : 0;
    build(); draw(true);
    load(name).then(function(){ show(); start(); });
    load(order[(cur + 1) % order.length]);                        // the one after, ready for the next tap
  }

  over.onload = function(){ if(cfg){ shown = -1; show(); } };     // it may arrive before or after the frames
  over.src = base + "surround.png";
  fetch(root.getAttribute("data-scan")).then(function(r){ return r.json(); }).then(function(c){
    cfg = c; order = c.order;
    order.forEach(function(n){ walks[n] = {}; });
    layout();
    if("ResizeObserver" in window) new ResizeObserver(function(){ layout(); show(); }).observe(stage);
    tap.addEventListener("click", next);
    if(userPaused) clock = moment();
    load(order[0]).then(function(){
      root.classList.add("is-live");
      draw(true); show(); start();
      load(order[1]);
    });
    if("IntersectionObserver" in window){
      new IntersectionObserver(function(en){ onScreen = en[0].isIntersecting; if(onScreen) start(); else stop(); },
        { threshold: 0.25 }).observe(stage);
    } else { onScreen = true; start(); }
  }).catch(function(){ /* the still picture stays */ });
})();
