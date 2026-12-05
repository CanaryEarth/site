/* The scanner demo ("More than a monitor"): the RevA on its end in scanner mode, tilted away as its holder sees it,
   walking through a dark world of line drawings while sources of pollution go by. The screen is the firmware's own
   scanner, frame by frame (tools/scanner-demo.py has tools/hero-pages/scanner_frames.c draw them); this file only
   shows them. It loops; a click on the screen moves to the next quantity, as a tap does on the device.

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
    if(over.complete && over.naturalWidth) fctx.drawImage(over, 0, 0);   // the tubes' bevel and shadow, from his picture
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
    voxBuild();
  }

  /* where a point X camera-heights to the side, z ahead and `up` above the floor lands (camera height 1) */
  function P(X, z, up){ return [L.vx + L.F * X / z, L.vy + L.F * (1 - (up || 0)) / z]; }
  function el(name, attrs, parent){
    var e = document.createElementNS(NS, name);
    for(var k in attrs) e.setAttribute(k, attrs[k]);
    if(parent) parent.appendChild(e);
    return e;
  }

  /* line drawings, 100 units to 0.45 camera heights, standing on (0, 0). Second pass (user, 26 November): the
     toaster has toast in it (it read as a factory), the range has its flames, knobs and oven window, the tree is a
     palm, its fronds drawn as leaves with a few cuts between the leaflets. Third pass (his, the same day): the
     toaster, the cigarette and the candle are turned to three quarters, seen from a little above, so they have depth.
     Those three were built as solids and projected; their dark fill lets the near parts hide the far ones. */
  var ICON = {
    cigarette: '<path d="M-35.0 -32.8 L-34.9 -34.2 L-34.5 -35.6 L-33.8 -36.9 L-32.7 -38.2 L-31.4 -39.5 L-29.7 -40.7 L-27.7 -41.9 L-25.5 -43.0 L-23.0 -43.9 L-20.3 -44.8 L-17.4 -45.5 L-14.4 -46.2 L-11.2 -46.7 L-7.9 -47.1 L-4.5 -47.3 L-1.1 -47.4 L2.4 -47.4 L5.8 -47.2 L9.1 -46.9 L12.4 -46.5 L15.5 -46.0 L18.5 -45.3 L21.4 -44.5 L24.0 -43.6 L26.4 -42.6 L28.5 -41.5 L30.3 -40.3 L31.9 -39.1 L33.2 -37.7 L34.1 -36.4 L34.7 -35.0 L35.0 -33.6 L35.0 -24.7 L34.9 -23.3 L34.5 -21.9 L33.8 -20.5 L32.7 -19.2 L31.4 -17.9 L29.7 -16.7 L27.7 -15.6 L25.5 -14.5 L23.0 -13.5 L20.3 -12.7 L17.4 -11.9 L14.4 -11.3 L11.2 -10.8 L7.9 -10.4 L4.5 -10.1 L1.1 -10.0 L-2.4 -10.0 L-5.8 -10.2 L-9.1 -10.5 L-12.4 -10.9 L-15.5 -11.5 L-18.5 -12.2 L-21.4 -13.0 L-24.0 -13.9 L-26.4 -14.9 L-28.5 -16.0 L-30.3 -17.2 L-31.9 -18.4 L-33.2 -19.7 L-34.1 -21.0 L-34.7 -22.4 L-35.0 -23.8 Z" fill="#091013"/><path d="M29.7 -25.7 L31.4 -26.9 L32.7 -28.2 L33.8 -29.5 L34.5 -30.9 L34.9 -32.2 L35.0 -33.6 L34.7 -35.0 L34.1 -36.4 L33.2 -37.8 L31.9 -39.1 L30.3 -40.3 L28.5 -41.5 L26.4 -42.6 L24.0 -43.6 L21.4 -44.5 L18.5 -45.3 L15.5 -46.0 L12.4 -46.5 L9.1 -46.9 L5.8 -47.2 L2.4 -47.4 L-1.1 -47.4 L-4.5 -47.3 L-7.9 -47.1 L-11.2 -46.7 L-14.4 -46.2 L-17.4 -45.5 L-20.3 -44.8 L-23.0 -43.9 L-25.5 -43.0 L-27.7 -41.9 L-29.7 -40.7 L-31.4 -39.5 L-32.7 -38.2 L-33.8 -36.9 L-34.5 -35.6 L-34.9 -34.2 L-35.0 -32.8 L-34.7 -31.4 L-34.1 -30.0 L-33.2 -28.7 L-31.9 -27.4 L-30.3 -26.1 L-28.5 -24.9 L-26.4 -23.8 L-24.0 -22.8 L-21.4 -21.9 L-18.5 -21.1 L-15.5 -20.4 L-12.4 -19.9 L-9.1 -19.5 L-5.8 -19.2 L-2.4 -19.0 L1.1 -19.0 L4.5 -19.1 L7.9 -19.3 L11.2 -19.7 L14.4 -20.2 L17.4 -20.9 L20.3 -21.6 L23.0 -22.5 L25.5 -23.4 L27.7 -24.5 Z"/><path d="M21.4 -27.8 L22.6 -28.7 L23.6 -29.6 L24.3 -30.5 L24.9 -31.5 L25.1 -32.5 L25.2 -33.5 L25.0 -34.5 L24.6 -35.5 L23.9 -36.5 L23.0 -37.4 L21.9 -38.3 L20.5 -39.2 L19.0 -39.9 L17.3 -40.7 L15.4 -41.3 L13.4 -41.9 L11.2 -42.4 L8.9 -42.8 L6.6 -43.1 L4.2 -43.3 L1.7 -43.4 L-0.8 -43.4 L-3.2 -43.4 L-5.7 -43.2 L-8.0 -42.9 L-10.4 -42.5 L-12.6 -42.1 L-14.6 -41.5 L-16.6 -40.9 L-18.4 -40.2 L-20.0 -39.5 L-21.4 -38.6 L-22.6 -37.8 L-23.6 -36.8 L-24.3 -35.9 L-24.9 -34.9 L-25.1 -33.9 L-25.2 -32.9 L-25.0 -31.9 L-24.6 -30.9 L-23.9 -29.9 L-23.0 -29.0 L-21.9 -28.1 L-20.5 -27.3 L-19.0 -26.5 L-17.3 -25.7 L-15.4 -25.1 L-13.4 -24.5 L-11.2 -24.0 L-8.9 -23.6 L-6.6 -23.3 L-4.2 -23.1 L-1.7 -23.0 L0.8 -23.0 L3.2 -23.0 L5.7 -23.2 L8.0 -23.5 L10.4 -23.9 L12.6 -24.3 L14.6 -24.9 L16.6 -25.5 L18.4 -26.2 L20.0 -26.9 Z"/><path d="M18.9 -25.4 L19.3 -26.1 L19.6 -26.9 L19.6 -27.7 L19.4 -28.5 L19.1 -29.2 L18.6 -30.0 L17.9 -30.7 L17.0 -31.4 L16.0 -32.1 L14.8 -32.7 L13.4 -33.3 L12.0 -33.8 L10.4 -34.2 L8.7 -34.6 L6.9 -34.9 L5.1 -35.1 L3.2 -35.3 L1.3 -35.4 L-0.6 -35.4 L-2.5 -35.4 L-4.4 -35.2 L-6.3 -35.0 L-8.1 -34.7 L-9.8 -34.4 L-11.4 -33.9 L-12.9 -33.5" stroke-opacity=".45"/><path d="M16.7 -22.5 L16.5 -24.1 L15.8 -25.5 L14.8 -26.6 L13.5 -27.4 L11.9 -27.8 L10.3 -27.8 L8.6 -27.4 L7.1 -26.6 L5.8 -25.4 L4.8 -24.0 L4.1 -22.5 L3.9 -20.9" stroke-opacity=".6"/><path d="M-8.0 -42.3 L-7.9 -43.3 L-7.6 -44.3 L-7.1 -45.3 L-6.4 -46.1 L-5.6 -46.9 L-4.7 -47.5 L-3.7 -47.9 L-2.7 -48.1 L-1.6 -48.2 L-0.6 -48.0 L0.3 -47.7 L1.1 -47.1 L1.8 -46.5 L32.0 -8.6 L32.5 -7.8 L32.8 -6.8 L32.9 -5.9 L32.8 -4.8 L32.5 -3.8 L32.0 -2.9 L31.4 -2.0 L30.6 -1.3 L29.7 -0.7 L28.7 -0.3 L27.6 -0.0 L26.6 0.0 L25.6 -0.2 L24.7 -0.5 L23.9 -1.0 L23.2 -1.7 L-7.1 -39.6 L-7.6 -40.4 L-7.9 -41.3 Z" fill="#091013"/><path d="M32.9 -5.9 L32.8 -6.8 L32.5 -7.8 L32.0 -8.6 L31.4 -9.3 L30.6 -9.8 L29.7 -10.2 L28.7 -10.3 L27.6 -10.3 L26.6 -10.0 L25.6 -9.6 L24.7 -9.0 L23.9 -8.3 L23.2 -7.4 L22.7 -6.5 L22.4 -5.5 L22.3 -4.5 L22.4 -3.5 L22.7 -2.5 L23.2 -1.7 L23.9 -1.0 L24.7 -0.5 L25.6 -0.2 L26.6 -0.0 L27.6 -0.0 L28.7 -0.3 L29.7 -0.7 L30.6 -1.3 L31.4 -2.0 L32.0 -2.9 L32.5 -3.8 L32.8 -4.8 Z"/><path d="M21.0 -22.3 L20.2 -22.8 L19.3 -23.1 L18.3 -23.3 L17.2 -23.3 L16.2 -23.0 L15.2 -22.6 L14.3 -22.0 L13.5 -21.3 L12.8 -20.4 L12.3 -19.5 L12.0 -18.5 L11.9 -17.4 L12.0 -16.5 L12.3 -15.5 L12.8 -14.7" stroke-opacity=".9"/><path d="M4.1 -43.4 L3.3 -43.9 L2.4 -44.2 L1.4 -44.4 L0.4 -44.4 L-0.7 -44.1 L-1.7 -43.7 L-2.6 -43.1 L-3.4 -42.4 L-4.1 -41.5 L-4.6 -40.5 L-4.9 -39.5 L-5.0 -38.5 L-4.9 -37.5 L-4.6 -36.6 L-4.1 -35.8" stroke-opacity=".7"/><path d="M16.4 -17.9 L17.6 -17.9" stroke-opacity=".55"/><path d="M20.7 -18.5 L21.8 -18.5" stroke-opacity=".55"/><path d="M19.2 -14.4 L20.4 -14.4" stroke-opacity=".55"/><path d="M23.5 -15.0 L24.6 -15.0" stroke-opacity=".55"/><path d="M22.1 -10.9 L23.2 -10.9" stroke-opacity=".55"/><path d="M26.3 -11.5 L27.4 -11.5" stroke-opacity=".55"/>',
    candle: '<path d="M-25.0 -13.1 L-24.9 -14.0 L-24.7 -15.0 L-24.1 -16.0 L-23.4 -17.0 L-22.4 -17.9 L-21.2 -18.8 L-19.8 -19.6 L-18.2 -20.3 L-16.4 -21.0 L-14.5 -21.6 L-12.5 -22.2 L-10.3 -22.6 L-8.0 -23.0 L-5.6 -23.3 L-3.2 -23.4 L-0.8 -23.5 L1.7 -23.5 L4.1 -23.4 L6.5 -23.2 L8.9 -22.9 L11.1 -22.5 L13.2 -22.0 L15.3 -21.4 L17.1 -20.8 L18.8 -20.0 L20.4 -19.3 L21.7 -18.4 L22.8 -17.5 L23.7 -16.6 L24.4 -15.6 L24.8 -14.7 L25.0 -13.7 L25.0 -10.5 L24.9 -9.5 L24.7 -8.5 L24.1 -7.5 L23.4 -6.6 L22.4 -5.6 L21.2 -4.8 L19.8 -4.0 L18.2 -3.2 L16.4 -2.5 L14.5 -1.9 L12.5 -1.3 L10.3 -0.9 L8.0 -0.5 L5.6 -0.3 L3.2 -0.1 L0.8 0.0 L-1.7 -0.0 L-4.1 -0.1 L-6.5 -0.3 L-8.9 -0.7 L-11.1 -1.1 L-13.2 -1.5 L-15.3 -2.1 L-17.1 -2.8 L-18.8 -3.5 L-20.4 -4.3 L-21.7 -5.1 L-22.8 -6.0 L-23.7 -6.9 L-24.4 -7.9 L-24.8 -8.9 L-25.0 -9.9 Z" fill="#091013"/><path d="M21.2 -8.0 L22.4 -8.8 L23.4 -9.8 L24.1 -10.7 L24.7 -11.7 L24.9 -12.7 L25.0 -13.7 L24.8 -14.7 L24.4 -15.6 L23.7 -16.6 L22.8 -17.5 L21.7 -18.4 L20.4 -19.3 L18.8 -20.0 L17.1 -20.8 L15.3 -21.4 L13.2 -22.0 L11.1 -22.5 L8.9 -22.9 L6.5 -23.2 L4.1 -23.4 L1.7 -23.5 L-0.8 -23.5 L-3.2 -23.4 L-5.6 -23.3 L-8.0 -23.0 L-10.3 -22.6 L-12.5 -22.2 L-14.5 -21.6 L-16.4 -21.0 L-18.2 -20.3 L-19.8 -19.6 L-21.2 -18.7 L-22.4 -17.9 L-23.4 -17.0 L-24.1 -16.0 L-24.7 -15.0 L-24.9 -14.0 L-25.0 -13.1 L-24.8 -12.1 L-24.4 -11.1 L-23.7 -10.1 L-22.8 -9.2 L-21.7 -8.3 L-20.4 -7.5 L-18.8 -6.7 L-17.1 -6.0 L-15.3 -5.3 L-13.2 -4.7 L-11.1 -4.3 L-8.9 -3.9 L-6.5 -3.5 L-4.1 -3.3 L-1.7 -3.2 L0.8 -3.2 L3.2 -3.3 L5.6 -3.5 L8.0 -3.7 L10.3 -4.1 L12.5 -4.5 L14.5 -5.1 L16.4 -5.7 L18.2 -6.4 L19.8 -7.2 Z"/><path d="M17.0 -9.1 L17.9 -9.7 L18.7 -10.5 L19.3 -11.2 L19.7 -12.0 L20.0 -12.8 L20.0 -13.6 L19.8 -14.4 L19.5 -15.2 L19.0 -16.0 L18.2 -16.7 L17.3 -17.4 L16.3 -18.1 L15.1 -18.7 L13.7 -19.3 L12.2 -19.8 L10.6 -20.3 L8.9 -20.6 L7.1 -21.0 L5.2 -21.2 L3.3 -21.4 L1.4 -21.5 L-0.6 -21.5 L-2.6 -21.4 L-4.5 -21.3 L-6.4 -21.1 L-8.2 -20.8 L-10.0 -20.4 L-11.6 -20.0 L-13.2 -19.5 L-14.6 -18.9 L-15.8 -18.3 L-17.0 -17.7 L-17.9 -17.0 L-18.7 -16.2 L-19.3 -15.5 L-19.7 -14.7 L-20.0 -13.9 L-20.0 -13.1 L-19.8 -12.3 L-19.5 -11.5 L-19.0 -10.8 L-18.2 -10.0 L-17.3 -9.3 L-16.3 -8.6 L-15.1 -8.0 L-13.7 -7.4 L-12.2 -6.9 L-10.6 -6.5 L-8.9 -6.1 L-7.1 -5.8 L-5.2 -5.5 L-3.3 -5.3 L-1.4 -5.2 L0.6 -5.2 L2.6 -5.3 L4.5 -5.4 L6.4 -5.7 L8.2 -5.9 L10.0 -6.3 L11.6 -6.7 L13.2 -7.2 L14.6 -7.8 L15.8 -8.4 Z" stroke-opacity=".45"/><path d="M-11.5 -56.0 L-11.3 -56.6 L-11.0 -57.2 L-10.5 -57.8 L-9.8 -58.3 L-8.9 -58.8 L-7.8 -59.3 L-6.7 -59.6 L-5.4 -60.0 L-4.0 -60.2 L-2.6 -60.4 L-1.1 -60.5 L0.4 -60.5 L1.9 -60.5 L3.4 -60.3 L4.8 -60.1 L6.1 -59.8 L7.3 -59.5 L8.4 -59.0 L9.4 -58.6 L10.2 -58.0 L10.8 -57.5 L11.2 -56.9 L11.4 -56.3 L11.5 -55.7 L11.5 -13.2 L11.3 -12.6 L11.0 -12.0 L10.5 -11.4 L9.8 -10.9 L8.9 -10.4 L7.8 -9.9 L6.7 -9.6 L5.4 -9.2 L4.0 -9.0 L2.6 -8.8 L1.1 -8.7 L-0.4 -8.7 L-1.9 -8.7 L-3.4 -8.9 L-4.8 -9.1 L-6.1 -9.4 L-7.3 -9.8 L-8.4 -10.2 L-9.4 -10.6 L-10.2 -11.2 L-10.8 -11.7 L-11.2 -12.3 L-11.4 -12.9 L-11.5 -13.5 Z" fill="#091013"/><path d="M9.8 -53.4 L10.5 -53.9 L11.0 -54.5 L11.3 -55.1 L11.5 -55.7 L11.4 -56.3 L11.2 -56.9 L10.8 -57.5 L10.2 -58.0 L9.4 -58.6 L8.4 -59.0 L7.3 -59.5 L6.1 -59.8 L4.8 -60.1 L3.4 -60.3 L1.9 -60.5 L0.4 -60.5 L-1.1 -60.5 L-2.6 -60.4 L-4.0 -60.2 L-5.4 -60.0 L-6.7 -59.6 L-7.8 -59.3 L-8.9 -58.8 L-9.8 -58.3 L-10.5 -57.8 L-11.0 -57.2 L-11.3 -56.6 L-11.5 -56.0 L-11.4 -55.4 L-11.2 -54.8 L-10.8 -54.2 L-10.2 -53.6 L-9.4 -53.1 L-8.4 -52.7 L-7.3 -52.2 L-6.1 -51.9 L-4.8 -51.6 L-3.4 -51.4 L-1.9 -51.2 L-0.4 -51.2 L1.1 -51.2 L2.6 -51.3 L4.0 -51.5 L5.4 -51.7 L6.7 -52.0 L7.8 -52.4 L8.9 -52.9 Z"/><path d="M7.0 -53.3 L7.6 -53.7 L7.9 -54.1 L8.2 -54.6 L8.3 -55.0 L8.3 -55.4 L8.1 -55.9 L7.8 -56.3 L7.3 -56.7 L6.8 -57.1 L6.1 -57.4 L5.3 -57.7 L4.4 -58.0 L3.4 -58.2 L2.4 -58.3 L1.4 -58.4 L0.3 -58.5 L-0.8 -58.5 L-1.9 -58.4 L-2.9 -58.3 L-3.9 -58.1 L-4.8 -57.9 L-5.7 -57.6 L-6.4 -57.3 L-7.0 -56.9 L-7.6 -56.5 L-7.9 -56.1 L-8.2 -55.7 L-8.3 -55.2 L-8.3 -54.8 L-8.1 -54.4 L-7.8 -53.9 L-7.3 -53.5 L-6.8 -53.2 L-6.1 -52.8 L-5.3 -52.5 L-4.4 -52.2 L-3.4 -52.0 L-2.4 -51.9 L-1.4 -51.8 L-0.3 -51.7 L0.8 -51.8 L1.9 -51.8 L2.9 -51.9 L3.9 -52.1 L4.8 -52.4 L5.7 -52.6 L6.4 -53.0 Z" stroke-opacity=".45"/><path d="M-10.0 -53.3 L-9.9 -47.1 L-9.8 -44.1 L-9.7 -41.9 L-9.6 -40.4 L-9.4 -39.5 L-9.3 -39.1 L-9.2 -39.3 L-9.0 -40.1 L-8.9 -41.5 L-8.8 -43.5 L-8.6 -46.4 L-8.5 -52.4"/><path d="M-1.7 -50.9 L-1.6 -47.7 L-1.4 -46.1 L-1.3 -45.0 L-1.1 -44.2 L-1.0 -43.7 L-0.8 -43.6 L-0.7 -43.7 L-0.5 -44.2 L-0.4 -45.0 L-0.2 -46.1 L-0.1 -47.6 L0.1 -50.9"/><path d="M0.0 -55.4 L0.3 -59.0 L-0.5 -62.4"/><path d="M-6.1 -59.9 L-6.4 -61.5 L-6.8 -63.9 L-7.1 -66.6 L-6.9 -69.0 L-6.1 -71.1 L-4.9 -73.2 L-3.5 -75.2 L-2.5 -77.1 L-1.8 -79.2 L-1.3 -81.4 L-0.9 -83.2 L-0.5 -83.9 L-0.1 -83.2 L0.3 -81.4 L0.8 -79.2 L1.5 -77.1 L2.5 -75.2 L3.9 -73.2 L5.1 -71.1 L5.9 -69.0 L6.1 -66.6 L6.0 -64.1 L5.6 -61.7 L5.1 -59.9 L4.5 -58.6 L3.7 -57.8 L2.8 -57.3 L2.0 -56.8 L1.3 -56.4 L0.7 -56.1 L0.1 -56.0 L-0.5 -55.9 L-1.1 -56.0 L-1.7 -56.1 L-2.4 -56.4 L-3.0 -56.8 L-3.8 -57.5 L-4.7 -58.4 L-5.5 -59.3 L-6.1 -59.9 Z" fill="#091013"/><path d="M-3.3 -60.9 L-3.4 -61.8 L-3.7 -63.1 L-3.8 -64.5 L-3.7 -65.8 L-3.3 -67.0 L-2.7 -68.1 L-2.0 -69.2 L-1.5 -70.2 L-1.2 -71.4 L-0.9 -72.5 L-0.7 -73.5 L-0.5 -73.9 L-0.3 -73.5 L-0.1 -72.5 L0.1 -71.4 L0.5 -70.2 L1.0 -69.2 L1.7 -68.1 L2.3 -67.0 L2.7 -65.8 L2.8 -64.5 L2.7 -63.2 L2.5 -61.9 L2.3 -60.9 L2.0 -60.2 L1.6 -59.8 L1.1 -59.6 L0.8 -59.3 L0.4 -59.1 L0.1 -59.0 L-0.2 -58.9 L-0.5 -58.9 L-0.8 -58.9 L-1.1 -59.0 L-1.4 -59.1 L-1.8 -59.3 L-2.2 -59.7 L-2.6 -60.1 L-3.0 -60.6 L-3.3 -60.9 Z" stroke-opacity=".6"/>',
    toaster: '<path d="M-24.8 -11.7 L-24.4 -12.1 L-24.3 -12.5 L-24.5 -12.9 L-25.1 -13.2 L-25.8 -13.5 L-26.7 -13.6 L-27.7 -13.7 L-28.7 -13.6 L-29.6 -13.4 L-30.2 -13.1 L-30.6 -12.7 L-30.7 -12.3 L-30.5 -11.9 L-29.9 -11.5 L-29.2 -11.3 L-28.3 -11.1 L-27.3 -11.1 L-26.3 -11.2 L-25.4 -11.4 Z" fill="#091013"/><path d="M18.3 -0.8 L18.6 -1.1 L18.7 -1.5 L18.5 -1.9 L18.0 -2.3 L17.2 -2.5 L16.3 -2.7 L15.3 -2.7 L14.3 -2.6 L13.5 -2.4 L12.8 -2.1 L12.4 -1.8 L12.4 -1.4 L12.6 -1.0 L13.1 -0.6 L13.9 -0.3 L14.8 -0.2 L15.8 -0.1 L16.7 -0.2 L17.6 -0.4 Z" fill="#091013"/><path d="M30.2 -8.5 L30.6 -8.9 L30.7 -9.3 L30.5 -9.7 L29.9 -10.1 L29.2 -10.3 L28.3 -10.5 L27.3 -10.5 L26.3 -10.4 L25.4 -10.2 L24.8 -9.9 L24.4 -9.5 L24.3 -9.1 L24.5 -8.7 L25.1 -8.4 L25.8 -8.1 L26.7 -8.0 L27.7 -7.9 L28.7 -8.0 L29.6 -8.2 Z" fill="#091013"/><path d="M-34.7 -47.5 L-34.7 -48.2 L-34.4 -48.8 L-31.5 -52.8 L-31.2 -53.3 L-30.6 -53.7 L-21.7 -59.5 L-21.0 -59.9 L-20.2 -60.2 L-19.2 -60.5 L-18.2 -60.7 L-17.1 -60.9 L-16.0 -60.9 L-14.8 -60.9 L-13.7 -60.8 L-12.6 -60.7 L-11.6 -60.5 L28.3 -50.3 L29.2 -50.1 L30.0 -49.7 L30.7 -49.4 L31.2 -48.9 L31.6 -48.5 L34.5 -44.5 L34.7 -43.8 L34.7 -10.3 L34.7 -9.7 L34.4 -9.0 L33.9 -8.4 L33.2 -7.8 L24.2 -2.0 L23.2 -1.4 L22.1 -1.0 L20.8 -0.6 L19.3 -0.3 L17.8 -0.1 L16.2 0.0 L14.5 -0.0 L12.9 -0.1 L11.4 -0.3 L10.0 -0.6 L-29.9 -10.8 L-31.2 -11.2 L-32.3 -11.6 L-33.3 -12.2 L-34.0 -12.8 L-34.5 -13.4 L-34.7 -14.0 Z" fill="#091013"/><path d="M11.6 -39.5 L12.6 -39.2 L13.7 -39.1 L14.8 -39.0 L16.0 -39.0 L17.1 -39.1 L18.2 -39.2 L19.2 -39.4 L20.2 -39.7 L21.0 -40.0 L21.7 -40.4 L30.6 -46.2 L31.2 -46.7 L31.5 -47.1 L31.7 -47.6 L31.7 -48.0 L31.6 -48.5 L31.2 -48.9 L30.7 -49.4 L30.0 -49.7 L29.2 -50.1 L28.3 -50.3 L-11.6 -60.5 L-12.6 -60.7 L-13.7 -60.8 L-14.8 -60.9 L-16.0 -60.9 L-17.1 -60.9 L-18.2 -60.7 L-19.2 -60.5 L-20.2 -60.2 L-21.0 -59.9 L-21.7 -59.5 L-30.6 -53.7 L-31.2 -53.3 L-31.5 -52.8 L-31.7 -52.4 L-31.7 -51.9 L-31.6 -51.4 L-31.2 -51.0 L-30.7 -50.6 L-30.0 -50.2 L-29.2 -49.9 L-28.3 -49.6 Z"/><path d="M-34.7 -20.0 L-34.5 -19.4 L-34.0 -18.8 L-33.3 -18.2 L-32.3 -17.6 L-31.2 -17.2 L-29.9 -16.8 L10.0 -6.6 L11.4 -6.3 L12.9 -6.1 L14.5 -6.0 L16.2 -6.0 L17.8 -6.1 L19.3 -6.3 L20.8 -6.6 L22.1 -7.0 L23.2 -7.4 L24.2 -8.0 L33.2 -13.8 L33.9 -14.4 L34.4 -15.0 L34.7 -15.7" stroke-opacity=".6"/><path d="M17.8 -7.8 L17.8 -32.7" stroke-opacity=".45"/><path d="M21.9 -46.6 L22.2 -46.5 L22.6 -46.5 L23.0 -46.5 L23.4 -46.5 L23.7 -46.5 L24.1 -46.5 L24.4 -46.6 L24.8 -46.7 L25.0 -46.8 L25.3 -46.9 L25.3 -46.9 L25.4 -47.1 L25.6 -47.2 L25.6 -47.4 L25.6 -47.5 L25.6 -47.7 L25.5 -47.8 L25.3 -48.0 L25.1 -48.1 L24.8 -48.2 L24.5 -48.3 L-14.4 -58.2 L-14.8 -58.3 L-15.1 -58.3 L-15.5 -58.3 L-15.9 -58.3 L-16.3 -58.3 L-16.6 -58.3 L-17.0 -58.2 L-17.3 -58.1 L-17.6 -58.0 L-17.8 -57.9 L-17.8 -57.9 L-18.0 -57.7 L-18.1 -57.6 L-18.1 -57.4 L-18.2 -57.3 L-18.1 -57.1 L-18.0 -57.0 L-17.8 -56.8 L-17.6 -56.7 L-17.3 -56.6 L-17.0 -56.5 Z" fill="#091013"/><path d="M-10.4 -56.9 L-10.3 -58.3 L-10.3 -60.3 L-10.2 -62.5 L-10.2 -64.7 L-10.4 -66.4 L-10.7 -67.5 L-11.1 -68.3 L-11.6 -69.0 L-12.0 -69.6 L-12.4 -70.3 L-12.6 -71.1 L-12.9 -72.0 L-13.1 -72.8 L-13.2 -73.6 L-13.2 -74.4 L-12.9 -75.1 L-12.6 -75.9 L-12.1 -76.6 L-11.5 -77.2 L-10.8 -77.6 L-9.8 -78.0 L-8.6 -78.2 L-7.3 -78.3 L-6.0 -78.3 L-4.8 -78.2 L-3.6 -77.9 L-2.4 -77.6 L-1.2 -77.1 L-0.2 -76.6 L0.8 -76.2 L1.6 -75.9 L2.2 -75.6 L2.8 -75.3 L3.4 -75.0 L4.0 -74.8 L4.6 -74.7 L5.1 -74.7 L5.7 -74.7 L6.4 -74.7 L7.2 -74.6 L8.1 -74.5 L9.2 -74.4 L10.4 -74.3 L11.6 -74.1 L12.8 -73.7 L14.0 -73.2 L15.3 -72.5 L16.6 -71.8 L17.8 -71.0 L18.7 -70.1 L19.5 -69.3 L20.1 -68.4 L20.6 -67.4 L20.9 -66.5 L21.1 -65.7 L21.2 -64.9 L21.1 -64.1 L20.9 -63.4 L20.6 -62.7 L20.3 -62.0 L20.0 -61.5 L19.5 -61.1 L19.0 -60.7 L18.6 -60.1 L18.3 -59.1 L18.2 -57.5 L18.2 -55.3 L18.2 -53.0 L18.3 -51.0 L18.3 -49.6 Z" fill="#091013"/><path d="M-12.5 -55.6 L-12.4 -56.9 L-12.4 -58.9 L-12.3 -61.2 L-12.3 -63.3 L-12.5 -65.0 L-12.7 -66.1 L-13.2 -67.0 L-13.6 -67.6 L-14.1 -68.2 L-14.4 -69.0 L-14.7 -69.8 L-15.0 -70.6 L-15.2 -71.4 L-15.3 -72.3 L-15.2 -73.0 L-15.0 -73.8 L-14.7 -74.5 L-14.2 -75.2 L-13.6 -75.8 L-12.9 -76.3 L-11.9 -76.6 L-10.7 -76.8 L-9.4 -76.9 L-8.1 -76.9 L-6.9 -76.8 L-5.7 -76.6 L-4.5 -76.2 L-3.3 -75.7 L-2.3 -75.3 L-1.3 -74.9 L-0.5 -74.5 L0.2 -74.2 L0.7 -73.9 L1.3 -73.7 L1.9 -73.5 L2.5 -73.4 L3.1 -73.3 L3.6 -73.3 L4.3 -73.3 L5.1 -73.3 L6.0 -73.2 L7.1 -73.1 L8.3 -72.9 L9.5 -72.7 L10.7 -72.4 L11.9 -71.8 L13.2 -71.2 L14.5 -70.4 L15.7 -69.6 L16.6 -68.8 L17.4 -67.9 L18.0 -67.0 L18.5 -66.1 L18.8 -65.2 L19.0 -64.3 L19.1 -63.5 L19.0 -62.7 L18.8 -62.0 L18.5 -61.3 L18.2 -60.6 L17.9 -60.1 L17.4 -59.7 L17.0 -59.3 L16.5 -58.7 L16.2 -57.7 L16.1 -56.1 L16.1 -54.0 L16.1 -51.7 L16.2 -49.7 L16.2 -48.3 Z" fill="#091013"/><path d="M-9.6 -64.0 L-9.8 -64.4 L-10.2 -65.0 L-10.5 -65.8 L-10.9 -66.5 L-11.2 -67.2 L-11.4 -67.9 L-11.6 -68.6 L-11.8 -69.3 L-11.9 -70.0 L-11.8 -70.6 L-11.6 -71.2 L-11.4 -71.8 L-11.0 -72.4 L-10.5 -72.9 L-9.9 -73.3 L-9.1 -73.6 L-8.2 -73.8 L-7.2 -73.9 L-6.1 -73.9 L-5.1 -73.8 L-4.2 -73.6 L-3.2 -73.3 L-2.3 -72.9 L-1.4 -72.6 L-0.7 -72.2 L-0.0 -72.0 L0.5 -71.7 L1.0 -71.5 L1.4 -71.3 L1.9 -71.1 L2.4 -71.0 L2.8 -71.0 L3.3 -71.0 L3.8 -71.0 L4.4 -70.9 L5.2 -70.9 L6.1 -70.8 L7.0 -70.7 L8.0 -70.5 L8.9 -70.2 L9.9 -69.8 L10.9 -69.3 L12.0 -68.6 L12.9 -68.0 L13.7 -67.3 L14.3 -66.6 L14.8 -65.9 L15.2 -65.1 L15.4 -64.3 L15.6 -63.6 L15.7 -63.0 L15.6 -62.3 L15.4 -61.7 L15.2 -61.1 L15.0 -60.6 L14.7 -60.0 L14.3 -59.4 L13.9 -58.9 L13.6 -58.5 L13.4 -58.1" stroke-opacity=".5"/><path d="M14.4 -41.7 L14.8 -41.7 L15.1 -41.6 L15.5 -41.6 L15.9 -41.6 L16.3 -41.6 L16.6 -41.7 L17.0 -41.7 L17.3 -41.8 L17.6 -41.9 L17.8 -42.1 L17.8 -42.1 L18.0 -42.2 L18.1 -42.3 L18.1 -42.5 L18.2 -42.7 L18.1 -42.8 L18.0 -43.0 L17.8 -43.1 L17.6 -43.2 L17.3 -43.3 L17.0 -43.4 L-21.9 -53.3 L-22.2 -53.4 L-22.6 -53.4 L-23.0 -53.5 L-23.4 -53.5 L-23.7 -53.4 L-24.1 -53.4 L-24.4 -53.3 L-24.8 -53.2 L-25.0 -53.1 L-25.3 -53.0 L-25.3 -53.0 L-25.4 -52.9 L-25.6 -52.7 L-25.6 -52.6 L-25.6 -52.4 L-25.6 -52.3 L-25.5 -52.1 L-25.3 -52.0 L-25.1 -51.8 L-24.8 -51.7 L-24.5 -51.6 Z" fill="#091013"/><path d="M-17.8 -52.1 L-17.8 -53.4 L-17.7 -55.4 L-17.7 -57.7 L-17.7 -59.8 L-17.8 -61.5 L-18.1 -62.6 L-18.5 -63.5 L-19.0 -64.1 L-19.5 -64.7 L-19.8 -65.4 L-20.1 -66.3 L-20.4 -67.1 L-20.6 -67.9 L-20.7 -68.8 L-20.6 -69.5 L-20.4 -70.3 L-20.1 -71.0 L-19.6 -71.7 L-19.0 -72.3 L-18.2 -72.8 L-17.3 -73.1 L-16.1 -73.3 L-14.8 -73.4 L-13.5 -73.4 L-12.3 -73.3 L-11.1 -73.1 L-9.9 -72.7 L-8.7 -72.2 L-7.6 -71.8 L-6.7 -71.4 L-5.9 -71.0 L-5.2 -70.7 L-4.6 -70.4 L-4.1 -70.2 L-3.5 -70.0 L-2.9 -69.9 L-2.3 -69.8 L-1.7 -69.8 L-1.1 -69.8 L-0.3 -69.8 L0.7 -69.7 L1.7 -69.6 L2.9 -69.4 L4.1 -69.2 L5.3 -68.9 L6.5 -68.3 L7.8 -67.7 L9.1 -66.9 L10.3 -66.1 L11.3 -65.3 L12.0 -64.4 L12.6 -63.5 L13.1 -62.6 L13.4 -61.7 L13.7 -60.8 L13.7 -60.0 L13.6 -59.2 L13.4 -58.5 L13.1 -57.8 L12.9 -57.1 L12.5 -56.6 L12.0 -56.2 L11.6 -55.8 L11.2 -55.2 L10.9 -54.2 L10.7 -52.6 L10.7 -50.5 L10.8 -48.2 L10.8 -46.2 L10.9 -44.8 Z" fill="#091013"/><path d="M-19.9 -50.7 L-19.9 -52.1 L-19.8 -54.1 L-19.8 -56.3 L-19.8 -58.5 L-19.9 -60.1 L-20.2 -61.3 L-20.6 -62.1 L-21.1 -62.8 L-21.6 -63.4 L-21.9 -64.1 L-22.2 -64.9 L-22.5 -65.7 L-22.7 -66.6 L-22.8 -67.4 L-22.7 -68.2 L-22.5 -68.9 L-22.2 -69.6 L-21.7 -70.3 L-21.1 -70.9 L-20.3 -71.4 L-19.4 -71.7 L-18.2 -71.9 L-16.9 -72.0 L-15.6 -72.0 L-14.3 -72.0 L-13.2 -71.7 L-12.0 -71.3 L-10.8 -70.9 L-9.7 -70.4 L-8.8 -70.0 L-8.0 -69.7 L-7.3 -69.4 L-6.7 -69.1 L-6.2 -68.8 L-5.6 -68.6 L-5.0 -68.5 L-4.4 -68.5 L-3.8 -68.5 L-3.2 -68.5 L-2.4 -68.4 L-1.4 -68.3 L-0.3 -68.2 L0.8 -68.1 L2.0 -67.9 L3.2 -67.5 L4.4 -67.0 L5.7 -66.3 L7.0 -65.5 L8.2 -64.7 L9.2 -63.9 L9.9 -63.1 L10.5 -62.2 L11.0 -61.2 L11.3 -60.3 L11.6 -59.4 L11.6 -58.6 L11.5 -57.9 L11.3 -57.2 L11.0 -56.5 L10.8 -55.8 L10.4 -55.3 L10.0 -54.9 L9.5 -54.5 L9.1 -53.8 L8.8 -52.9 L8.6 -51.2 L8.6 -49.1 L8.7 -46.8 L8.7 -44.8 L8.8 -43.4 Z" fill="#091013"/><path d="M-17.1 -59.1 L-17.3 -59.5 L-17.6 -60.2 L-18.0 -60.9 L-18.4 -61.6 L-18.7 -62.4 L-18.9 -63.0 L-19.1 -63.7 L-19.3 -64.4 L-19.3 -65.1 L-19.3 -65.7 L-19.1 -66.3 L-18.8 -67.0 L-18.5 -67.5 L-18.0 -68.1 L-17.4 -68.4 L-16.6 -68.7 L-15.7 -68.9 L-14.6 -69.0 L-13.6 -69.0 L-12.6 -68.9 L-11.7 -68.8 L-10.7 -68.4 L-9.8 -68.1 L-8.9 -67.7 L-8.1 -67.4 L-7.5 -67.1 L-7.0 -66.8 L-6.5 -66.6 L-6.1 -66.4 L-5.6 -66.2 L-5.1 -66.1 L-4.7 -66.1 L-4.2 -66.1 L-3.7 -66.1 L-3.0 -66.1 L-2.3 -66.0 L-1.4 -65.9 L-0.5 -65.8 L0.5 -65.7 L1.4 -65.4 L2.4 -64.9 L3.5 -64.4 L4.5 -63.8 L5.4 -63.1 L6.2 -62.4 L6.8 -61.7 L7.3 -61.0 L7.7 -60.2 L8.0 -59.5 L8.1 -58.8 L8.2 -58.1 L8.1 -57.5 L7.9 -56.9 L7.7 -56.3 L7.5 -55.7 L7.2 -55.1 L6.8 -54.6 L6.5 -54.0 L6.1 -53.6 L5.9 -53.3" stroke-opacity=".5"/><path d="M30.4 -17.2 L30.4 -36.9" stroke-opacity=".7"/><path d="M33.3 -26.0 L38.8 -29.6 L38.8 -34.3 L33.3 -30.7 Z" fill="#091013"/><path d="M27.7 -27.4 L33.3 -26.0 L33.3 -30.7 L27.7 -32.1 Z" fill="#091013"/><path d="M27.7 -32.1 L33.3 -30.7 L38.8 -34.3 L33.2 -35.7 Z" fill="#091013"/><path d="M26.5 -18.5 L27.0 -18.8 L27.5 -18.8 L27.9 -18.6 L28.2 -18.2 L28.5 -17.6 L28.7 -16.9 L28.7 -16.1 L28.7 -15.2 L28.5 -14.2 L28.2 -13.3 L27.9 -12.4 L27.5 -11.7 L27.0 -11.1 L26.5 -10.6 L25.9 -10.4 L25.5 -10.4 L25.0 -10.6 L24.7 -11.0 L24.4 -11.5 L24.2 -12.3 L24.2 -13.1 L24.2 -14.0 L24.4 -15.0 L24.7 -15.9 L25.0 -16.7 L25.5 -17.5 L25.9 -18.1 Z" fill="#091013"/><path d="M26.5 -14.6 L27.5 -18.2"/>',
    bed: '<path d="M-60 -2 L-60 -46 M-60 -26 L60 -26 L60 -2 M-60 -12 L60 -12"/><rect x="-54" y="-38" width="22" height="10" rx="4"/><circle cx="-40" cy="-44" r="8"/><path d="M-30 -34 C-10 -44 30 -42 58 -30"/>',
    meeting: '<ellipse cx="0" cy="-30" rx="58" ry="10"/><path d="M-40 -26 L-40 -2 M40 -26 L40 -2"/><circle cx="-34" cy="-62" r="8"/><path d="M-48 -40 C-46 -52 -22 -52 -20 -40"/><circle cx="0" cy="-66" r="8"/><path d="M-14 -44 C-12 -56 12 -56 14 -44"/><circle cx="34" cy="-62" r="8"/><path d="M20 -40 C22 -52 46 -52 48 -40"/>',
    stove: '<rect x="-44" y="-80" width="88" height="78" rx="3"/><path d="M-44 -68 L44 -68"/><circle cx="-30" cy="-74" r="3.6"/><circle cx="-12" cy="-74" r="3.6"/><circle cx="12" cy="-74" r="3.6"/><circle cx="30" cy="-74" r="3.6"/><rect x="-36" y="-62" width="72" height="52" rx="3"/><path d="M-26 -55 L26 -55"/><rect x="-26" y="-48" width="52" height="28" rx="2" stroke-opacity=".7"/><path d="M-40 -80 L-40 -84 M-4 -80 L-4 -84 M4 -80 L4 -84 M40 -80 L40 -84" stroke-opacity=".7"/><path d="M-38 -86 L-38 -102 Q-38 -105 -35 -105 L-7 -105 Q-4 -105 -4 -102 L-4 -86 Z"/><path d="M-41 -105 L-1 -105 M-25 -105 Q-21 -111 -17 -105 M-38 -98 L-45 -98 M-4 -98 L3 -98"/><path d="M-31.6 -84 C-32.12 -87.15 -29.52 -88.9 -29 -91 C-28.48 -88.9 -25.88 -87.15 -26.4 -84 Q-29 -82 -31.6 -84 Z M-23.6 -84 C-24.12 -87.6 -21.52 -89.6 -21 -92 C-20.48 -89.6 -17.88 -87.6 -18.4 -84 Q-21 -82 -23.6 -84 Z M-15.6 -84 C-16.12 -87.15 -13.52 -88.9 -13 -91 C-12.48 -88.9 -9.88 -87.15 -10.4 -84 Q-13 -82 -15.6 -84 Z"/><path d="M8 -84 L36 -84"/><path d="M9.6 -85 C8.92 -89.5 12.32 -92 13 -95 C13.68 -92 17.08 -89.5 16.4 -85 Q13 -83 9.6 -85 Z M18.6 -85 C17.92 -90.85 21.32 -94.1 22 -98 C22.68 -94.1 26.08 -90.85 25.4 -85 Q22 -83 18.6 -85 Z M27.6 -85 C26.92 -89.5 30.32 -92 31 -95 C31.68 -92 35.08 -89.5 34.4 -85 Q31 -83 27.6 -85 Z"/>',
    // a palm: under 0.95 of a camera height all told, since anything taller crosses the horizon (the stage's top edge)
    tree: '<path d="M-8 0 C-6 -62 6 -118 38 -156"/><path d="M8 0 C10 -60 20 -112 50 -154"/><path d="M-7 -22 L1 -18 L9 -21 M-5 -43 L3 -38 L11 -41 M-2 -62 L6 -58 L14 -60 M2 -81 L10 -76 L17 -78 M8 -99 L15 -94 L22 -96 M14 -117 L21 -111 L28 -113 M22 -132 L28 -127 L35 -129" stroke-opacity=".7"/><path d="M44 -160 L37 -168 L30 -173 L21 -176 L13 -178 L4 -178 L-5 -177 L-13 -175 L-21 -170 L-28 -165 L-34 -158 L-39 -150 L-45 -144 L-45 -144 L-38 -149 L-29 -152 L-22 -154 L-14 -156 L-8 -157 L-1 -158 L5 -158 L12 -159 L19 -159 L26 -159 L34 -159 L44 -160 Z M44 -160 L42 -168 L40 -175 L36 -181 L33 -186 L29 -190 L24 -194 L20 -197 L15 -199 L10 -200 L5 -200 L1 -198 L-3 -198 L-3 -198 L1 -197 L3 -194 L6 -191 L9 -188 L12 -185 L15 -182 L18 -179 L22 -176 L27 -172 L31 -168 L37 -164 L44 -160 Z M44 -160 L46 -165 L46 -171 L47 -175 L47 -180 L46 -184 L46 -188 L45 -192 L44 -195 L42 -198 L40 -201 L38 -203 L37 -205 L37 -205 L37 -203 L36 -200 L36 -197 L35 -194 L35 -190 L35 -186 L36 -183 L37 -179 L38 -174 L39 -170 L41 -165 L44 -160 Z M44 -160 L50 -165 L54 -170 L57 -175 L61 -179 L63 -183 L66 -187 L67 -191 L69 -194 L70 -198 L71 -201 L72 -204 L74 -206 L74 -206 L71 -205 L68 -205 L64 -204 L60 -201 L57 -198 L54 -195 L51 -190 L49 -186 L47 -180 L45 -174 L44 -168 L44 -160 Z M44 -160 L54 -161 L62 -162 L69 -163 L76 -164 L82 -164 L88 -164 L93 -165 L99 -165 L106 -164 L113 -163 L121 -162 L127 -158 L127 -158 L122 -163 L117 -170 L110 -175 L104 -180 L96 -182 L88 -184 L80 -184 L72 -182 L64 -179 L56 -174 L50 -168 L44 -160 Z M44 -160 L50 -156 L55 -153 L59 -150 L64 -146 L69 -143 L74 -139 L80 -134 L86 -129 L92 -124 L98 -118 L106 -111 L111 -102 L111 -102 L107 -111 L104 -121 L100 -130 L95 -137 L90 -144 L84 -150 L78 -155 L72 -159 L65 -162 L58 -163 L51 -163 L44 -160 Z M44 -160 L37 -163 L30 -163 L23 -162 L16 -159 L10 -155 L4 -150 L-2 -144 L-7 -137 L-12 -130 L-16 -121 L-19 -111 L-23 -102 L-23 -102 L-18 -111 L-10 -118 L-4 -124 L2 -129 L8 -134 L14 -139 L19 -143 L24 -146 L29 -150 L33 -153 L38 -156 L44 -160 Z"/><path d="M30 -165 L21 -167 L13 -169 L4 -168 L-5 -167 L-13 -165 L-21 -161 L-29 -157 L-37 -151 M37 -170 L32 -175 L28 -181 L23 -185 L18 -189 L14 -192 L10 -194 L6 -196 L1 -197 M43 -169 L42 -174 L42 -179 L41 -184 L40 -188 L40 -192 L39 -196 L39 -199 L38 -202 M49 -170 L52 -176 L55 -182 L58 -187 L60 -192 L63 -196 L66 -199 L69 -202 L71 -204 M57 -167 L65 -170 L73 -173 L82 -174 L89 -174 L97 -173 L105 -171 L112 -168 L120 -163 M54 -158 L61 -156 L68 -153 L74 -148 L81 -143 L87 -137 L93 -130 L99 -122 L105 -113 M34 -158 L27 -156 L20 -153 L14 -148 L7 -143 L1 -137 L-5 -130 L-11 -122 L-17 -113 M12 -159 L9 -164 M-5 -177 L-7 -172 M-14 -156 L-19 -158 M-34 -158 L-34 -156 M22 -176 L23 -180 M24 -194 L20 -192 M9 -188 L9 -191 M5 -200 L4 -198 M37 -179 L39 -181 M46 -188 L43 -189 M35 -194 L37 -195 M40 -201 L39 -201 M49 -186 L53 -186 M66 -187 L64 -191 M60 -201 L63 -201 M71 -201 L71 -202 M72 -182 L76 -178 M88 -164 L91 -169 M104 -180 L105 -175 M113 -163 L115 -164 M72 -159 L72 -154 M74 -139 L79 -139 M95 -137 L95 -133 M98 -118 L101 -117 M24 -146 L19 -148 M4 -150 L4 -145 M2 -129 L-2 -129 M-16 -121 L-15 -118" stroke-opacity=".7"/><circle cx="38" cy="-150" r="5"/><circle cx="49" cy="-148" r="5"/>',
  };
  var SMOKE = { cigarette: [-2.7,  -48.1], candle: [-0.5,  -87.4], toaster: [-0.8,  -72.5], bed: [-40, -54], meeting: [0, -76], stove: [22, -100] };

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
    g.floor = el("g", {}, svg);                                     // shadows on the floor, under everything standing
    g.world = el("g", {}, svg);
    g.items = [];
    var w = cfg.walks[order[cur]];
    w.sources.forEach(function(src){
      var it = { src: src, g: el("g", { "class": "scan-src", filter: "url(#scan-glow)" }, g.world) };
      if(ICON[src.kind]) it.g.innerHTML = ICON[src.kind];
      if(SMOKE[src.kind]) it.smoke = el("g", { "class": "scan-smoke", filter: "url(#scan-glow)" }, g.world);
      if(src.kind === "tree") it.shade = el("path", { "class": "scan-shade" }, g.floor);
      g.items.push(it);
    });
    ["sun", "cloud"].forEach(function(kind){                        // the sky in front of all, the cloud over the sun
      g.items.forEach(function(it){ if(it.src.kind === kind) svg.appendChild(it.g); });
    });
  }

  function ahead(w, src, t){
    var z = ((src.at * w.length + w.start - w.speed * t) % w.length + w.length) % w.length;
    return z > w.length / 2 ? z - w.length : z;
  }
  /* The UV walk's shade was worked out for a Canary at the camera, but in the picture it stands about this far
     ahead (the floor under its screen, in camera heights): the palm, its shadow and the house are drawn that much
     further on, so the reading falls as the shade reaches the Canary, not two seconds after it has gone by.
     (Particles and CO2 have their own `lag`, which the user has seen and kept.) */
  var AT_CANARY = 1.2;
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

  /* the sleeper's Zs, drifting slowly up above the breath and fading: two at a time, a new one every 2.88 s, so five
     to a loop and none jumps when it comes round ("too many and too fast", user, 26 November) */
  function zees(x0, y0, k, toward, t, h){
    var s = "";
    for(var i = 0; i < 2; i++){
      var p = (t * 5 / 28.8 + i / 2) % 1, z = (3.5 + 5 * p) * k;        // each grows as it rises
      var x = x0 + toward * (2 + 12 * p) * k, y = y0 - (16 + 44 * p) * k;
      s += '<path d="M' + (x - z).toFixed(1) + ' ' + (y - z).toFixed(1) + ' L' + (x + z).toFixed(1) + ' ' + (y - z).toFixed(1) +
        ' L' + (x - z).toFixed(1) + ' ' + (y + z).toFixed(1) + ' L' + (x + z).toFixed(1) + ' ' + (y + z).toFixed(1) +
        '" opacity="' + Math.sin(Math.PI * p).toFixed(2) + '"/>';
    }
    return s;
  }

  function sunAt(){ return { x: L.W * (L.narrow ? 0.8 : 0.84), y: L.H * 0.15, r: Math.max(10, L.H * 0.035) }; }

  /* a cloud drifting across the sun, left to right. It is over the sun exactly while the readings were made under it
     (the same soft window as a shade on the path, in metres of walk: its edge reaches the middle of the sun as the
     reading is halfway down), and it shows for a few seconds either side. */
  var PUFF = [[-2.5, 0.9], [0.85, -2.1, -0.35], [1.05, -0.6, -1.0], [1.3, 1.5, -0.55], [0.85, 2.5, 0.9]];
  function drawCloud(it, w, t, s){
    var sun = sunAt(), u = ahead(w, s, t) - (s.off || 0) + s.span / 2;   // metres from the middle of its pass
    var op = Math.max(0, Math.min(1, (7 - Math.abs(u)) / 2));
    if(!op){ it.g.setAttribute("visibility", "hidden"); return; }
    var r = sun.r, x = sun.x - u * 2.6 * r / (s.span / 2), y = sun.y + 0.25 * r, d = "";
    PUFF.forEach(function(p, i){
      d += i ? " A" + (p[0] * r).toFixed(1) + " " + (p[0] * r).toFixed(1) + " 0 0 1 " + (x + p[1] * r).toFixed(1) + " " + (y + p[2] * r).toFixed(1)
             : "M" + (x + p[0] * r).toFixed(1) + " " + (y + p[1] * r).toFixed(1);
    });
    if(!it.g.firstChild) it.g.innerHTML = '<path fill="rgb(9 16 19 / .85)"/>';
    it.g.firstChild.setAttribute("d", d + " Z");
    it.g.setAttribute("visibility", "visible");
    it.g.setAttribute("stroke", mix(0));
    it.g.setAttribute("stroke-width", 1.6);
    it.g.setAttribute("opacity", op);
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
    var uv = w.quantity === "UV-B", shade = 1, dz = uv ? AT_CANARY : 0;
    g.items.forEach(function(it){
      var s = it.src;
      if(s.kind === "sun") return;
      var zz = ahead(w, s, t) / 1.4 + dz;                          // metres to camera heights
      if(uv) shade *= 1 - s.cut * under(ahead(w, s, t) - (s.off || 0), s.span);
      var h = uv ? 0 : bump(w, ahead(w, s, t));
      if(s.kind === "cloud"){ drawCloud(it, w, t, s); return; }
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
        it.smoke.innerHTML = wisps(sx, sy, k, -s.lane, 2 + Math.round(h * 4), t, h) +    // the breath: carbon dioxide
          (s.kind === "bed" ? zees(sx, sy, k, -s.lane, t, h) : "");
      }
    });
    if(uv){
      var sun = g.items[0], v = shade, sa = sunAt(), sx = sa.x, sy = sa.y, r = sa.r;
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
      g.items.forEach(function(it){ if(it.shade) palmShade(it, w, t); });
    }
  }

  /* the palm's shadow: a crown of pointed fronds on the floor, as long down the path as the shade the readings
     were made with and centred on it, and the trunk's shadow running back to the foot of the tree. The sun is
     ahead, so the shadow falls towards the viewer. */
  var FROND = [[0, 1], [50, .82], [100, .95], [150, .8], [205, 1], [255, .88], [305, .84]];
  function palmShade(it, w, t){
    var s = it.src, a = ahead(w, s, t) / 1.4 + AT_CANARY, z0 = (ahead(w, s, t) - (s.off || 0)) / 1.4 + AT_CANARY, z1 = z0 + s.span / 1.4;
    if(z1 < 0.35 || z0 > w.length / 2 / 1.4){ it.shade.setAttribute("d", ""); return; }
    var zc = (z0 + z1) / 2, rz = (z1 - z0) / 2, xt = s.lane * L.lane, xc = xt - s.lane * 0.22, rx = 0.6, d = "";
    for(var i = 0; i < 112; i++){
      var ph = i / 112 * 2 * Math.PI, r = 0;
      FROND.forEach(function(f){
        var dd = Math.abs(((ph - f[0] * Math.PI / 180) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI);
        r = Math.max(r, f[1] * Math.pow(Math.max(0, 1 - dd / 0.42), 1.5));
      });
      r = 0.2 + 0.8 * r;
      var q = P(xc + rx * r * Math.cos(ph), Math.max(0.3, zc + rz * r * Math.sin(ph)));
      d += (i ? " L" : "M") + q[0].toFixed(1) + " " + q[1].toFixed(1);
    }
    var f0 = P(xt, Math.max(0.3, a)), f1 = P(xc, Math.max(0.3, zc));
    it.shade.setAttribute("d", d + " Z M" + f0[0].toFixed(1) + " " + f0[1].toFixed(1) + " L" + f1[0].toFixed(1) + " " + f1[1].toFixed(1));
  }

  /* a little house the path runs through, `span` long (it was a glass shelter; "make the windows more like windows",
     user, 26 November): a door in each end wall with a window either side, two windows down each side wall. Window
     glass stops UV-B, so the reading falls as you step in. The walls are solid, so they hide the floor's lines
     behind them; their tops are above eye level, out of sight, as a real room's would be. */
  var WALL = "rgb(9 16 19)", GLASS = "rgb(127 233 255 / .1)";
  function drawShelter(it, w, t, zz, s){
    var far = w.length / 2 / 1.4, NEAR = 0.35, zf = zz, zb = zz + s.span / 1.4;
    if(zb < NEAR || zf > far){ it.g.setAttribute("visibility", "hidden"); return; }
    // the doorway is taller than the Canary is held (1 camera height), so it passes through it, not the wall above
    var XW = 0.92, TOP = 1.6, DOOR = 0.27, DH = 1.3, html = "";
    function poly(pts){ return "M" + pts.map(function(p){ return p[0].toFixed(1) + " " + p[1].toFixed(1); }).join(" L") + " Z"; }
    function seg(a, b){ return "M" + a[0].toFixed(1) + " " + a[1].toFixed(1) + " L" + b[0].toFixed(1) + " " + b[1].toFixed(1); }
    // one wall: its outline with the windows cut out of it, then the glass, the bars and sill, two strokes of light
    function wall(outline, wins){
      var holes = "", bars = "", glints = "";
      wins.forEach(function(q){
        holes += poly([q(0, 0), q(1, 0), q(1, 1), q(0, 1)]);
        bars += seg(q(.5, 0), q(.5, 1)) + seg(q(0, .5), q(1, .5)) + seg(q(-.1, -.07), q(1.1, -.07));
        glints += seg(q(.1, .6), q(.28, .9)) + seg(q(.2, .58), q(.36, .82));
      });
      html += '<path d="' + poly(outline) + holes + '" fill="' + WALL + '" fill-rule="evenodd"/>';
      if(wins.length) html += '<path d="' + holes + '" fill="' + GLASS + '" stroke="none"/><path d="' + bars +
        '" stroke-opacity=".85"/><path d="' + glints + '" stroke-opacity=".5" stroke-width="1"/>';
    }
    function end(z){                                                 // an end wall across the path, at depth z
      if(z < NEAR || z > far) return;
      var p = function(X, up){ return P(X, z, up); }, wins = [[-0.77, -0.43], [0.43, 0.77]].map(function(x){
        return function(u, v){ return p(x[0] + (x[1] - x[0]) * u, 0.36 + 0.44 * v); };
      });
      wall([p(-XW, 0), p(-XW, TOP), p(XW, TOP), p(XW, 0), p(DOOR, 0), p(DOOR, DH), p(-DOOR, DH), p(-DOOR, 0)], wins);
    }
    function side(X){                                                // a side wall, from the near end to the far
      var z0 = Math.max(NEAR, zf), D = zb - zf, wins = [];
      [0.28, 0.72].forEach(function(c){
        var a = zf + D * c - 0.27, b = zf + D * c + 0.27;
        if(a > NEAR + 0.02) wins.push(function(u, v){ return P(X, a + (b - a) * u, 0.36 + 0.44 * v); });
      });
      wall([P(X, z0, 0), P(X, z0, TOP), P(X, zb, TOP), P(X, zb, 0)], wins);
    }
    end(zb); side(-XW); side(XW); end(zf);                           // far to near, so the near hides the far
    it.g.innerHTML = html;
    it.g.setAttribute("visibility", "visible");
    it.g.removeAttribute("transform");
    it.g.setAttribute("stroke", mix(0));
    it.g.setAttribute("stroke-width", 1.4);
    it.g.setAttribute("fill", "none");
    it.g.setAttribute("opacity", Math.min(1, (far - zz) / 2.5));
  }

  /* ---------- the corner breaking into cubes ---------- */
  /* (user, 5 December, after playing with lab/voxels/: "a corner dissolving into pixels to emphasize the simulation
     aspect", then "Ok, I love it! Lock these settings in.") Cells of a lattice in the top left corner lift off as
     cubes and drift into the scene, seen through the same camera as the drawings, so they show their tops as the
     drawings do; the page shows through where each one was until its cell fills again. His settings, at the 480 px
     desktop stage, scaling with it. It runs on this file's clock, so it stops off screen, and with reduced motion
     there is none: the corner stays whole. lab/voxels/ has every setting to try others. */
  var VX = { n: 5, size: 12, reach: 110, life: 3, depth: 0.1, drift: 0.45, tumble: 0.6, lattice: 0.1 };
  var VON = root.getAttribute("data-voxels") !== "off";               // the lab draws its own
  var vcv = document.createElement("canvas"), vctx = vcv.getContext("2d");
  vcv.className = "scan-voxels"; vcv.setAttribute("aria-hidden", "true");
  if(VON) stage.appendChild(vcv);
  var vcells = [], vcubes = [], vacc = 0, vt = 0, vdpr = 1, vk = 1, vpage = "", vpageAt = -1e9;
  var VFACES = [[0, 2, 6, 4, -1, 0, 0], [1, 3, 7, 5, 1, 0, 0], [0, 1, 5, 4, 0, -1, 0], [2, 3, 7, 6, 0, 1, 0], [0, 1, 3, 2, 0, 0, -1], [4, 5, 7, 6, 0, 0, 1]];
  var VLIGHT = [-0.35, -1, -0.6].map(function(x){ return x / Math.hypot(0.35, 1, 0.6); });

  function voxBuild(){
    if(!VON) return;
    vdpr = Math.min(2, window.devicePixelRatio || 1);
    vcv.width = Math.round(L.W * vdpr); vcv.height = Math.round(L.H * vdpr);
    vk = L.W / 480; vcells = []; vcubes = []; vacc = 0;
    var s = VX.size * vk, R = VX.reach * vk;
    for(var i = 0; i * s < R + s; i++) for(var j = 0; j * s < R + s; j++){
      var x = i * s, y = j * s, d = Math.hypot(x + s / 2, y + s / 2);
      if(x + s <= L.W + 0.01 && y + s <= L.H + 0.01 && d < R) vcells.push({ x: x, y: y, w: 1 - d / R, empty: false, back: 0, fill: 1 });
    }
    voxFrame(0);
  }
  /* the page's own colour, for the holes (re-read now and then: the palette can change under it) */
  function voxPage(){
    for(var e = root; e && e !== document.documentElement; e = e.parentElement){
      var b = getComputedStyle(e).backgroundColor;
      if(b && b !== "transparent" && !/,\s*0\)$/.test(b)) return b;
    }
    return getComputedStyle(document.body).backgroundColor;
  }
  /* a cube leaves a cell near the corner (the nearer, the likelier), its cell empty a while */
  function voxLaunch(now){
    var sum = 0, i, c;
    for(i = 0; i < vcells.length; i++){ c = vcells[i]; if(!c.empty) sum += c.w * c.w; }
    if(sum <= 0) return;
    var pick = Math.random() * sum;
    for(i = 0; i < vcells.length; i++){ c = vcells[i]; if(c.empty) continue; pick -= c.w * c.w; if(pick <= 0) break; }
    if(!c || c.empty) return;
    var s = VX.size * vk, life = VX.life * (0.75 + Math.random() * 0.5);
    c.empty = true; c.fill = 0; c.back = now + life * 1000 * (0.35 + 1.5 * c.w * c.w) * (0.7 + Math.random() * 0.6);
    var cx = c.x + s / 2, cy = c.y + s / 2, a = s / L.F;                 // its front face on its cell, 1 camera height off
    var ang = Math.atan2(L.H / 2, L.W / 2) + (Math.random() - 0.5) * 1.1, far = VX.drift * VX.reach * vk * (0.4 + Math.random() * 0.9);
    var ax = Math.random() - 0.5, ay = Math.random() - 0.5, az = Math.random() - 0.5, al = Math.hypot(ax, ay, az) || 1;
    vcubes.push({ X: (cx - L.vx) / L.F, Y: (cy - L.vy) / L.F, Z: 1 + a / 2, a: a,
      dX: Math.cos(ang) * far / L.F, dY: (Math.sin(ang) * far - far * 0.25) / L.F, dZ: VX.depth * 0.9 * (0.7 + Math.random() * 0.6),
      axis: [ax / al, ay / al, az / al], spin: VX.tumble * Math.PI * (0.6 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1),
      born: now, life: life * 1000 });
  }
  function voxTurn(v, k, th){                                        // v turned th about the unit axis k
    var c = Math.cos(th), s = Math.sin(th), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d * (1 - c),
            v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d * (1 - c),
            v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d * (1 - c)];
  }
  /* one cube: eased out of its cell, turning, shrinking and fading over its last 40%; only its near faces drawn,
     each lit from above and in front, dark teal with the faintest cyan edge */
  function voxCube(q, now){
    var t = Math.min(1, (now - q.born) / q.life), e = Math.pow(t, 1.5);
    var X = q.X + q.dX * e, Y = q.Y + q.dY * e, Z = q.Z + q.dZ * e;
    if(Z < 0.2) return;
    var th = q.spin * Math.pow(t, 1.3), h = q.a / 2 * (1 - 0.35 * Math.max(0, (t - 0.6) / 0.4)), V = [], Q = [], i;
    for(i = 0; i < 8; i++){
      var v = voxTurn([i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h], q.axis, th);
      V.push([X + v[0], Y + v[1], Z + v[2]]);
      Q.push([L.vx + L.F * V[i][0] / V[i][2], L.vy + L.F * V[i][1] / V[i][2]]);
    }
    vctx.globalAlpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    VFACES.forEach(function(f){
      var n = voxTurn([f[4], f[5], f[6]], q.axis, th), fc = [0, 0, 0], k;
      for(k = 0; k < 4; k++){ fc[0] += V[f[k]][0]; fc[1] += V[f[k]][1]; fc[2] += V[f[k]][2]; }
      if(n[0] * fc[0] + n[1] * fc[1] + n[2] * fc[2] >= 0) return;   // facing away
      var lit = Math.max(0, n[0] * VLIGHT[0] + n[1] * VLIGHT[1] + n[2] * VLIGHT[2]), m = 0.35 + 0.65 * lit;
      vctx.beginPath(); vctx.moveTo(Q[f[0]][0], Q[f[0]][1]);
      for(k = 1; k < 4; k++) vctx.lineTo(Q[f[k]][0], Q[f[k]][1]);
      vctx.closePath();
      vctx.fillStyle = "rgb(" + Math.round(40 * m) + "," + Math.round(86 * m) + "," + Math.round(96 * m) + ")"; vctx.fill();
      vctx.strokeStyle = "rgba(127, 233, 255, " + (0.25 * lit).toFixed(3) + ")"; vctx.lineWidth = 1; vctx.stroke();
    });
    vctx.globalAlpha = 1;
  }
  function voxFrame(dt){
    if(!vcells.length && !vcubes.length) return;
    vctx.setTransform(vdpr, 0, 0, vdpr, 0, 0);
    vctx.clearRect(0, 0, L.W, L.H);
    if(reduce.matches) return;
    vt += dt * 1000; var now = vt, s = VX.size * vk;
    vacc += dt * VX.n / VX.life;
    while(vacc >= 1){ vacc -= 1; voxLaunch(now); }
    vcubes = vcubes.filter(function(q){ return now - q.born < q.life; });
    if(now - vpageAt > 1000 || !vpage){ vpage = voxPage(); vpageAt = now; }
    vcells.forEach(function(c){
      if(c.empty && now > c.back) c.empty = false;
      c.fill = c.empty ? 0 : Math.min(1, c.fill + dt / 0.35);
      if(c.fill < 1){ vctx.globalAlpha = 1 - c.fill; vctx.fillStyle = vpage; vctx.fillRect(c.x, c.y, s, s); vctx.globalAlpha = 1; }
      var la = VX.lattice * c.w * 0.5;
      if(la > 0.005){
        vctx.strokeStyle = "rgba(127, 233, 255, " + la.toFixed(3) + ")"; vctx.lineWidth = 1 / vdpr;
        vctx.strokeRect(c.x + 0.5 / vdpr, c.y + 0.5 / vdpr, s - 1 / vdpr, s - 1 / vdpr);
      }
    });
    vcubes.sort(function(a, b){ return b.Z + b.dZ * 0.5 - (a.Z + a.dZ * 0.5); });
    vcubes.forEach(function(q){ voxCube(q, now); });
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
    var dt = lastTs !== null ? Math.min(0.1, (ts - lastTs) / 1000) : 0;
    clock += dt;
    lastTs = ts;
    var w = cfg.walks[order[cur]], T = w.frames / cfg.fps;
    if(clock >= T){ clock -= T; shown = -1; }
    draw(false);
    show();
    voxFrame(dt);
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
