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

  /* line drawings, 100 units to 0.45 camera heights, standing on (0, 0). Second pass (user, 26 November): the
     toaster has toast in it (it read as a factory), the range has its flames, knobs and oven window, the tree is a
     palm, its fronds drawn as leaves with a few cuts between the leaflets. */
  var ICON = {
    cigarette: '<ellipse cx="0" cy="-4" rx="34" ry="8"/><path d="M-30 -8 L-28 -14 L28 -14 L30 -8"/><g transform="rotate(-14 -20 -22)"><rect x="-30" y="-27" width="62" height="9" rx="3"/><line x1="-12" y1="-27" x2="-12" y2="-18"/><path d="M32 -27 L36 -27 L36 -18 L32 -18" stroke-width="3"/></g>',
    candle: '<ellipse cx="0" cy="-3" rx="22" ry="6"/><path d="M-12 -6 L-12 -58 M12 -6 L12 -58"/><ellipse cx="0" cy="-58" rx="12" ry="3.5"/><path d="M0 -60 L0 -68"/>',
    toaster: '<path d="M-21 -50 L-28 -50 Q-40 -50 -40 -38 L-40 -7 Q-40 -2 -35 -2 L35 -2 Q40 -2 40 -7 L40 -38 Q40 -50 28 -50 L21 -50 M-5 -50 L5 -50"/><path d="M-40 -13 L40 -13" stroke-opacity=".6"/><path d="M-21 -50 L-21 -61 C-25 -61 -26 -67 -23 -70 C-20 -75 -15 -74 -13 -73 C-11 -74 -6 -75 -3 -70 C0 -67 -1 -61 -5 -61 L-5 -50"/><path d="M5 -50 L5 -61 C1 -61 0 -67 3 -70 C6 -75 11 -74 13 -73 C15 -74 20 -75 23 -70 C26 -67 25 -61 21 -61 L21 -50"/><path d="M40 -32 L46 -32"/><rect x="45" y="-35.5" width="9" height="7" rx="2.5"/><circle cx="-24" cy="-28" r="5"/><path d="M-24 -28 L-21 -31"/>',
    bed: '<path d="M-60 -2 L-60 -46 M-60 -26 L60 -26 L60 -2 M-60 -12 L60 -12"/><rect x="-54" y="-38" width="22" height="10" rx="4"/><circle cx="-40" cy="-44" r="8"/><path d="M-30 -34 C-10 -44 30 -42 58 -30"/>',
    meeting: '<ellipse cx="0" cy="-30" rx="58" ry="10"/><path d="M-40 -26 L-40 -2 M40 -26 L40 -2"/><circle cx="-34" cy="-62" r="8"/><path d="M-48 -40 C-46 -52 -22 -52 -20 -40"/><circle cx="0" cy="-66" r="8"/><path d="M-14 -44 C-12 -56 12 -56 14 -44"/><circle cx="34" cy="-62" r="8"/><path d="M20 -40 C22 -52 46 -52 48 -40"/>',
    stove: '<rect x="-44" y="-80" width="88" height="78" rx="3"/><path d="M-44 -68 L44 -68"/><circle cx="-30" cy="-74" r="3.6"/><circle cx="-12" cy="-74" r="3.6"/><circle cx="12" cy="-74" r="3.6"/><circle cx="30" cy="-74" r="3.6"/><rect x="-36" y="-62" width="72" height="52" rx="3"/><path d="M-26 -55 L26 -55"/><rect x="-26" y="-48" width="52" height="28" rx="2" stroke-opacity=".7"/><path d="M-40 -80 L-40 -84 M-4 -80 L-4 -84 M4 -80 L4 -84 M40 -80 L40 -84" stroke-opacity=".7"/><path d="M-38 -86 L-38 -102 Q-38 -105 -35 -105 L-7 -105 Q-4 -105 -4 -102 L-4 -86 Z"/><path d="M-41 -105 L-1 -105 M-25 -105 Q-21 -111 -17 -105 M-38 -98 L-45 -98 M-4 -98 L3 -98"/><path d="M-31.6 -84 C-32.12 -87.15 -29.52 -88.9 -29 -91 C-28.48 -88.9 -25.88 -87.15 -26.4 -84 Q-29 -82 -31.6 -84 Z M-23.6 -84 C-24.12 -87.6 -21.52 -89.6 -21 -92 C-20.48 -89.6 -17.88 -87.6 -18.4 -84 Q-21 -82 -23.6 -84 Z M-15.6 -84 C-16.12 -87.15 -13.52 -88.9 -13 -91 C-12.48 -88.9 -9.88 -87.15 -10.4 -84 Q-13 -82 -15.6 -84 Z"/><path d="M8 -84 L36 -84"/><path d="M9.6 -85 C8.92 -89.5 12.32 -92 13 -95 C13.68 -92 17.08 -89.5 16.4 -85 Q13 -83 9.6 -85 Z M18.6 -85 C17.92 -90.85 21.32 -94.1 22 -98 C22.68 -94.1 26.08 -90.85 25.4 -85 Q22 -83 18.6 -85 Z M27.6 -85 C26.92 -89.5 30.32 -92 31 -95 C31.68 -92 35.08 -89.5 34.4 -85 Q31 -83 27.6 -85 Z"/>',
    // a palm: under 0.95 of a camera height all told, since anything taller crosses the horizon (the stage's top edge)
    tree: '<path d="M-8 0 C-6 -62 6 -118 38 -156"/><path d="M8 0 C10 -60 20 -112 50 -154"/><path d="M-7 -22 L1 -18 L9 -21 M-5 -43 L3 -38 L11 -41 M-2 -62 L6 -58 L14 -60 M2 -81 L10 -76 L17 -78 M8 -99 L15 -94 L22 -96 M14 -117 L21 -111 L28 -113 M22 -132 L28 -127 L35 -129" stroke-opacity=".7"/><path d="M44 -160 L37 -168 L30 -173 L21 -176 L13 -178 L4 -178 L-5 -177 L-13 -175 L-21 -170 L-28 -165 L-34 -158 L-39 -150 L-45 -144 L-45 -144 L-38 -149 L-29 -152 L-22 -154 L-14 -156 L-8 -157 L-1 -158 L5 -158 L12 -159 L19 -159 L26 -159 L34 -159 L44 -160 Z M44 -160 L42 -168 L40 -175 L36 -181 L33 -186 L29 -190 L24 -194 L20 -197 L15 -199 L10 -200 L5 -200 L1 -198 L-3 -198 L-3 -198 L1 -197 L3 -194 L6 -191 L9 -188 L12 -185 L15 -182 L18 -179 L22 -176 L27 -172 L31 -168 L37 -164 L44 -160 Z M44 -160 L46 -165 L46 -171 L47 -175 L47 -180 L46 -184 L46 -188 L45 -192 L44 -195 L42 -198 L40 -201 L38 -203 L37 -205 L37 -205 L37 -203 L36 -200 L36 -197 L35 -194 L35 -190 L35 -186 L36 -183 L37 -179 L38 -174 L39 -170 L41 -165 L44 -160 Z M44 -160 L50 -165 L54 -170 L57 -175 L61 -179 L63 -183 L66 -187 L67 -191 L69 -194 L70 -198 L71 -201 L72 -204 L74 -206 L74 -206 L71 -205 L68 -205 L64 -204 L60 -201 L57 -198 L54 -195 L51 -190 L49 -186 L47 -180 L45 -174 L44 -168 L44 -160 Z M44 -160 L54 -161 L62 -162 L69 -163 L76 -164 L82 -164 L88 -164 L93 -165 L99 -165 L106 -164 L113 -163 L121 -162 L127 -158 L127 -158 L122 -163 L117 -170 L110 -175 L104 -180 L96 -182 L88 -184 L80 -184 L72 -182 L64 -179 L56 -174 L50 -168 L44 -160 Z M44 -160 L50 -156 L55 -153 L59 -150 L64 -146 L69 -143 L74 -139 L80 -134 L86 -129 L92 -124 L98 -118 L106 -111 L111 -102 L111 -102 L107 -111 L104 -121 L100 -130 L95 -137 L90 -144 L84 -150 L78 -155 L72 -159 L65 -162 L58 -163 L51 -163 L44 -160 Z M44 -160 L37 -163 L30 -163 L23 -162 L16 -159 L10 -155 L4 -150 L-2 -144 L-7 -137 L-12 -130 L-16 -121 L-19 -111 L-23 -102 L-23 -102 L-18 -111 L-10 -118 L-4 -124 L2 -129 L8 -134 L14 -139 L19 -143 L24 -146 L29 -150 L33 -153 L38 -156 L44 -160 Z"/><path d="M30 -165 L21 -167 L13 -169 L4 -168 L-5 -167 L-13 -165 L-21 -161 L-29 -157 L-37 -151 M37 -170 L32 -175 L28 -181 L23 -185 L18 -189 L14 -192 L10 -194 L6 -196 L1 -197 M43 -169 L42 -174 L42 -179 L41 -184 L40 -188 L40 -192 L39 -196 L39 -199 L38 -202 M49 -170 L52 -176 L55 -182 L58 -187 L60 -192 L63 -196 L66 -199 L69 -202 L71 -204 M57 -167 L65 -170 L73 -173 L82 -174 L89 -174 L97 -173 L105 -171 L112 -168 L120 -163 M54 -158 L61 -156 L68 -153 L74 -148 L81 -143 L87 -137 L93 -130 L99 -122 L105 -113 M34 -158 L27 -156 L20 -153 L14 -148 L7 -143 L1 -137 L-5 -130 L-11 -122 L-17 -113 M12 -159 L9 -164 M-5 -177 L-7 -172 M-14 -156 L-19 -158 M-34 -158 L-34 -156 M22 -176 L23 -180 M24 -194 L20 -192 M9 -188 L9 -191 M5 -200 L4 -198 M37 -179 L39 -181 M46 -188 L43 -189 M35 -194 L37 -195 M40 -201 L39 -201 M49 -186 L53 -186 M66 -187 L64 -191 M60 -201 L63 -201 M71 -201 L71 -202 M72 -182 L76 -178 M88 -164 L91 -169 M104 -180 L105 -175 M113 -163 L115 -164 M72 -159 L72 -154 M74 -139 L79 -139 M95 -137 L95 -133 M98 -118 L101 -117 M24 -146 L19 -148 M4 -150 L4 -145 M2 -129 L-2 -129 M-16 -121 L-15 -118" stroke-opacity=".7"/><circle cx="38" cy="-150" r="5"/><circle cx="49" cy="-148" r="5"/>',
  };
  var SMOKE = { cigarette: [36, -32], candle: [0, -70], toaster: [-13, -76], bed: [-40, -54], meeting: [0, -76], stove: [22, -100] };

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
    g.items.forEach(function(it){ if(it.src.kind === "sun") svg.appendChild(it.g); });   // the sky in front of all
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
