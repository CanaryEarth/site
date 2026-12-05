/* Voxel test (lab only, user 2026-12-05: "a corner dissolving into pixels to emphasize the simulation aspect ... a
   cubic-pixel dispersion would be best"; "hundreds seems like too many"; "I'm not sure the bottom right corner is
   the best spot either"). A canvas over the scanner demo, inside its rectangle (the stage clips it), cuts a lattice
   of square cells around one corner or a chosen spot. Cells near it lift off as cubes and drift away in 3D, seen
   through the scanner world's own camera (scan.json: the vanishing point just above the frame, camera height 1),
   so they show their tops as the scene's objects do. The cells they leave stay empty a while, then fill again, so
   the corner keeps dissolving without ever being gone. Every setting is in the panel and in the address (#...). */
(function(){
  "use strict";
  var root = document.querySelector("[data-scan]"), stage = root.querySelector(".scan-stage");
  var cv = document.createElement("canvas"), ctx = cv.getContext("2d");
  cv.className = "vx-canvas"; cv.setAttribute("aria-hidden", "true"); stage.appendChild(cv);

  // his pick, locked into the home page (assets/scan.js, VX) on 5 December: Reset comes back here
  var DEFAULTS = { c:"tl", px:0.85, py:0.85, n:5, s:12, r:110, l:3, d:0.1, dr:0.45, t:0.6, k:"solid", h:"page", g:1, la:0.1 };
  var KEYS = { c:"s", px:"f", py:"f", n:"f", s:"f", r:"f", l:"f", d:"f", dr:"f", t:"f", k:"s", h:"s", g:"f", la:"f" };
  var S = read();
  function read(){
    var o = Object.assign({}, DEFAULTS);
    location.hash.replace(/^#/, "").split("&").forEach(function(kv){
      var p = kv.split("="), k = p[0], v = decodeURIComponent(p[1] || "");
      if(KEYS[k] === "f" && isFinite(parseFloat(v))) o[k] = parseFloat(v);
      if(KEYS[k] === "s" && v) o[k] = v;
    });
    return o;
  }
  function write(){
    var h = Object.keys(KEYS).map(function(k){ return k + "=" + (typeof S[k] === "number" ? +S[k].toFixed(3) : S[k]); }).join("&");
    history.replaceState(null, "", "#" + h);
  }

  /* ---------- the camera: as assets/scan.js lays out the stage ---------- */
  var dev = null, cam = { W:0, H:0, vx:0, vy:0, F:1, dpr:1 }, Z0 = 1;
  fetch(root.getAttribute("data-scan")).then(function(r){ return r.json(); }).then(function(c){ dev = c.device; rebuild(); });
  function camera(){
    var W = stage.clientWidth, H = stage.clientHeight, narrow = H > W;
    var dw = W * (narrow ? 0.52 : 0.31), dh = dw * dev.size[1] / dev.size[0], left = (W - dw) / 2, top = H - dh * 0.94;
    cam.W = W; cam.H = H; cam.vx = left + dev.horizon[0] * dw; cam.vy = top + dev.horizon[1] * dh; cam.F = H - cam.vy;
    cam.dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * cam.dpr); cv.height = Math.round(H * cam.dpr);
  }
  // sizes are at the 480 px desktop stage and scale with it, as on the home page
  function K(){ return cam.W / 480; }
  function project(X, Y, Z){ return [cam.vx + cam.F * X / Z, cam.vy + cam.F * Y / Z]; }

  /* ---------- the cells round the corner or spot ---------- */
  var cells = [], cubes = [], acc = 0, origin = [0, 0];
  function rebuild(){
    if(!dev) return;
    camera();
    cells = []; cubes = []; acc = 0;
    var W = cam.W, H = cam.H, s = S.s * K(), R = S.r * K(), i, j;
    if(S.c === "spot"){
      origin = [S.px * W, S.py * H];
      var n = Math.ceil(R / s) + 1;
      for(i = -n; i <= n; i++) for(j = -n; j <= n; j++) add(origin[0] + (i - 0.5) * s, origin[1] + (j - 0.5) * s);
    } else {
      var right = S.c[1] === "r", bottom = S.c[0] === "b";
      origin = [right ? W : 0, bottom ? H : 0];
      for(i = 0; i * s < R + s; i++) for(j = 0; j * s < R + s; j++){
        add(right ? W - (i + 1) * s : i * s, bottom ? H - (j + 1) * s : j * s);
      }
    }
    function add(x, y){
      if(x < 0 || y < 0 || x + s > W + 0.01 || y + s > H + 0.01) return;
      var d = Math.hypot(x + s / 2 - origin[0], y + s / 2 - origin[1]);
      if(d < R) cells.push({ x:x, y:y, w:1 - d / R, empty:false, back:0, fill:1 });
    }
  }
  if("ResizeObserver" in window) new ResizeObserver(function(){ rebuild(); }).observe(stage);

  /* ---------- a cube leaves its cell ---------- */
  function launch(now){
    var sum = 0, i, c;
    for(i = 0; i < cells.length; i++){ c = cells[i]; if(!c.empty) sum += c.w * c.w; }
    if(sum <= 0) return;
    var pick = Math.random() * sum;
    for(i = 0; i < cells.length; i++){ c = cells[i]; if(c.empty) continue; pick -= c.w * c.w; if(pick <= 0) break; }
    if(!c || c.empty) return;
    var s = S.s * K(), life = S.l * (0.75 + Math.random() * 0.5);
    if(S.h !== "none"){ c.empty = true; c.fill = 0; c.back = now + life * 1000 * (0.35 + 1.5 * c.w * c.w) * (0.7 + Math.random() * 0.6); }
    var cx = c.x + s / 2, cy = c.y + s / 2, a = s * Z0 / cam.F;
    // away from the corner (or spot), spread a little; in px at the picture plane, turned into world units
    var ux = cx - origin[0], uy = cy - origin[1];
    if(S.c !== "spot"){ ux = cam.W / 2 - origin[0]; uy = cam.H / 2 - origin[1]; }
    var ul = Math.hypot(ux, uy) || 1, ang = Math.atan2(uy / ul, ux / ul) + (Math.random() - 0.5) * 1.1;
    var reach = S.dr * S.r * K() * (0.4 + Math.random() * 0.9);
    var ax = Math.random() - 0.5, ay = Math.random() - 0.5, az = Math.random() - 0.5, al = Math.hypot(ax, ay, az) || 1;
    var dz = S.d >= 0 ? S.d * 0.9 : S.d * 0.45;
    cubes.push({
      X:(cx - cam.vx) * Z0 / cam.F, Y:(cy - cam.vy) * Z0 / cam.F, Z:Z0 + a / 2, a:a,
      dX:Math.cos(ang) * reach * Z0 / cam.F, dY:(Math.sin(ang) * reach - reach * 0.25) * Z0 / cam.F, dZ:dz * (0.7 + Math.random() * 0.6),
      axis:[ax / al, ay / al, az / al], spin:S.t * Math.PI * (0.6 + Math.random() * 0.8) * (Math.random() < 0.5 ? -1 : 1),
      born:now, life:life * 1000
    });
  }

  /* ---------- drawing ---------- */
  var FACES = [[0, 2, 6, 4, -1, 0, 0], [1, 3, 7, 5, 1, 0, 0], [0, 1, 5, 4, 0, -1, 0], [2, 3, 7, 6, 0, 1, 0], [0, 1, 3, 2, 0, 0, -1], [4, 5, 7, 6, 0, 0, 1]];
  var LIGHT = (function(){ var v = [-0.35, -1, -0.6], l = Math.hypot(v[0], v[1], v[2]); return v.map(function(x){ return x / l; }); })();
  var CYAN = "127, 233, 255";
  function rot(v, k, th){                                    // Rodrigues: v turned th about unit axis k
    var c = Math.cos(th), s = Math.sin(th), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2];
    return [v[0] * c + (k[1] * v[2] - k[2] * v[1]) * s + k[0] * d * (1 - c),
            v[1] * c + (k[2] * v[0] - k[0] * v[2]) * s + k[1] * d * (1 - c),
            v[2] * c + (k[0] * v[1] - k[1] * v[0]) * s + k[2] * d * (1 - c)];
  }
  function drawCube(q, now){
    var t = Math.min(1, (now - q.born) / q.life), e = Math.pow(t, 1.5);
    var X = q.X + q.dX * e, Y = q.Y + q.dY * e, Z = q.Z + q.dZ * e;
    if(Z < 0.2) return;
    var th = q.spin * Math.pow(t, 1.3), h = q.a / 2 * (1 - 0.35 * Math.max(0, (t - 0.6) / 0.4));
    var alpha = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
    var V = [], P = [], i;
    for(i = 0; i < 8; i++){
      var v = rot([i & 1 ? h : -h, i & 2 ? h : -h, i & 4 ? h : -h], q.axis, th);
      V.push([X + v[0], Y + v[1], Z + v[2]]);
      P.push(project(V[i][0], V[i][1], V[i][2]));
    }
    ctx.globalAlpha = alpha;
    FACES.forEach(function(f){
      var n = rot([f[4], f[5], f[6]], q.axis, th);
      var fc = [0, 0, 0];
      for(var k = 0; k < 4; k++){ fc[0] += V[f[k]][0] / 4; fc[1] += V[f[k]][1] / 4; fc[2] += V[f[k]][2] / 4; }
      if(n[0] * fc[0] + n[1] * fc[1] + n[2] * fc[2] >= 0) return;       // facing away
      var lit = Math.max(0, n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]);
      ctx.beginPath();
      ctx.moveTo(P[f[0]][0], P[f[0]][1]);
      for(k = 1; k < 4; k++) ctx.lineTo(P[f[k]][0], P[f[k]][1]);
      ctx.closePath();
      face(lit);
    });
    ctx.globalAlpha = 1;
  }
  function face(lit){
    var g = S.g;
    if(S.k === "line"){
      var b = 9 + 10 * lit;
      ctx.fillStyle = "rgb(" + Math.round(b * 0.9) + "," + Math.round(b * 1.6) + "," + Math.round(b * 1.9) + ")";
      ctx.fill();
      ctx.shadowBlur = 6 * g; ctx.shadowColor = "rgba(" + CYAN + ", .7)";
      ctx.strokeStyle = "rgba(" + CYAN + ", " + (0.55 + 0.45 * lit) + ")"; ctx.lineWidth = 1;
      ctx.stroke(); ctx.shadowBlur = 0;
    } else if(S.k === "glass"){
      ctx.fillStyle = "rgba(" + CYAN + ", " + (0.05 + 0.16 * lit) + ")"; ctx.fill();
      ctx.shadowBlur = 8 * g; ctx.shadowColor = "rgba(" + CYAN + ", .8)";
      ctx.strokeStyle = "rgba(" + CYAN + ", .95)"; ctx.lineWidth = 1; ctx.stroke(); ctx.shadowBlur = 0;
    } else if(S.k === "solid"){
      var m = 0.35 + 0.65 * lit;
      ctx.fillStyle = "rgb(" + Math.round(40 * m) + "," + Math.round(86 * m) + "," + Math.round(96 * m) + ")"; ctx.fill();
      if(g > 0){ ctx.strokeStyle = "rgba(" + CYAN + ", " + (0.25 * g * lit) + ")"; ctx.lineWidth = 1; ctx.stroke(); }
    } else {                                                            // paper: the e-paper's own grey and ink
      var p = 150 + 80 * lit;
      ctx.fillStyle = "rgb(" + Math.round(p) + "," + Math.round(p + 1) + "," + Math.round(p - 3) + ")"; ctx.fill();
      ctx.strokeStyle = "rgba(30, 31, 32, .55)"; ctx.lineWidth = 1; ctx.stroke();
    }
  }

  var page = getComputedStyle(document.querySelector(".vx-page")).backgroundColor;
  function frame(real){
    var dt = last ? Math.min(0.05, (real - last) / 1000) : 0; last = real;
    if(paused) dt = 0;
    vt += dt * 1000; var now = vt;
    if(!dev || !cam.W){ return; }
    acc += dt * S.n / S.l;
    while(acc >= 1){ acc -= 1; launch(now); }
    cubes = cubes.filter(function(q){ return now - q.born < q.life; });
    ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
    ctx.clearRect(0, 0, cam.W, cam.H);
    var s = S.s * K();
    // the empty cells: unrendered (void) or cut through to the page; they fade back in when refilled
    cells.forEach(function(c){
      if(c.empty && now > c.back){ c.empty = false; }
      c.fill = c.empty ? 0 : Math.min(1, c.fill + dt / 0.35);
      var hole = 1 - c.fill;
      if(hole > 0 && S.h !== "none"){
        ctx.globalAlpha = hole;
        ctx.fillStyle = S.h === "page" ? page : "rgb(4, 6, 7)";
        ctx.fillRect(c.x, c.y, s, s);
        ctx.globalAlpha = 1;
      }
      var la = S.la * (S.h === "void" && hole > 0.5 ? 0.9 : c.w);
      if(la > 0.01){
        ctx.strokeStyle = "rgba(" + CYAN + ", " + (la * 0.5).toFixed(3) + ")"; ctx.lineWidth = 1 / cam.dpr;
        ctx.strokeRect(c.x + 0.5 / cam.dpr, c.y + 0.5 / cam.dpr, s - 1 / cam.dpr, s - 1 / cam.dpr);
      }
    });
    cubes.sort(function(a, b){ return b.Z + b.dZ * 0.5 - (a.Z + a.dZ * 0.5); });
    cubes.forEach(function(q){ drawCube(q, now); });
    readout();
  }
  var last = 0, vt = 0, paused = false;
  function loop(now){ frame(now); requestAnimationFrame(loop); }
  requestAnimationFrame(loop);

  /* ---------- the panel ---------- */
  var panel = document.getElementById("panel"), out = document.getElementById("read");
  var NAMES = { tl:"top left", tr:"top right", bl:"bottom left", br:"bottom right", spot:"spot" };
  function readout(){
    out.textContent = NAMES[S.c] + " · " + Math.round(S.n) + " cubes · " + Math.round(S.s) + " px · " + cubes.length + " now";
  }
  function sync(){
    panel.querySelectorAll("input[type=range]").forEach(function(inp){
      inp.value = S[inp.id]; var o = document.getElementById(inp.id + "-out"); if(o) o.textContent = fmt(inp.id, S[inp.id]);
    });
    panel.querySelectorAll("[data-set]").forEach(function(b){
      var p = b.getAttribute("data-set").split("="); b.setAttribute("aria-pressed", String(S[p[0]] === p[1]));
    });
    document.getElementById("place").setAttribute("aria-pressed", String(cv.classList.contains("placing")));
    document.getElementById("pause").setAttribute("aria-pressed", String(paused));
  }
  function fmt(k, v){
    if(k === "n") return Math.round(v);
    if(k === "s" || k === "r") return Math.round(v) + " px";
    if(k === "l") return v.toFixed(1) + " s";
    if(k === "d") return (v > 0 ? "+" : "") + v.toFixed(2);
    return v.toFixed(2);
  }
  panel.addEventListener("input", function(e){
    var id = e.target.id; if(!(id in KEYS)) return;
    S[id] = parseFloat(e.target.value); write(); sync();
    if(id === "s" || id === "r") rebuild();
  });
  panel.addEventListener("click", function(e){
    var b = e.target.closest("button"); if(!b) return;
    if(b.hasAttribute("data-set")){
      var p = b.getAttribute("data-set").split("="); S[p[0]] = p[1]; write();
      if(p[0] === "c") rebuild();
    } else if(b.id === "place"){ cv.classList.toggle("placing"); }
    else if(b.id === "pause"){ paused = !paused; }
    else if(b.id === "burst"){ for(var i = 0; i < Math.max(4, S.n / 2); i++) launch(vt); }
    else if(b.id === "reset"){ S = Object.assign({}, DEFAULTS); write(); rebuild(); }
    else if(b.hasAttribute("data-frame")){
      document.body.classList.toggle("vx-phone", b.getAttribute("data-frame") === "phone");
      panel.querySelectorAll("[data-frame]").forEach(function(x){ x.setAttribute("aria-pressed", String(x === b)); });
    }
    sync();
  });
  cv.addEventListener("click", function(e){
    if(!cv.classList.contains("placing")) return;
    var r = cv.getBoundingClientRect();
    S.px = (e.clientX - r.left) / r.width; S.py = (e.clientY - r.top) / r.height; S.c = "spot";
    cv.classList.remove("placing"); write(); rebuild(); sync();
  });
  sync();
})();
