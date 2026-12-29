// =====================================================
// ULA FACTORY — живой шар «Помощника ULA» (canvas, без библиотек).
//
// Сфера из точек и волнистых «изолиний», красное свечение и тонкая орбита. Состояния:
//   idle — медленно дышит;  listen — растёт от громкости микрофона;  think — быстро закручивается;
//   speak — пульсирует на каждом слове ответа.
// ULA.orb.mount(canvas) · .state("idle"|"listen"|"think"|"speak") · .level(0…1) · .pulse() · .stop()
// Анимация идёт только пока окно открыто; при «уменьшить движение» — один неподвижный кадр.
// =====================================================
(function (U) {
  "use strict";
  var O = { cv: null, ctx: null, raf: 0, t: 0, st: "idle", lv: 0, target: 0, kick: 0, pts: null, w: 0, h: 0, dpr: 1, last: 0 };
  // точек меньше и цвета группами (8 оттенков) — в разы легче для слабых ноутбуков и телефонов
  var N = window.matchMedia && window.matchMedia("(max-width: 700px)").matches ? 700 : 1000, RINGS = 10, SHADES = 8;
  var BUCKETS = []; for (var b0 = 0; b0 < SHADES; b0++) BUCKETS.push([]);
  var COLORS = []; for (var c0 = 0; c0 < SHADES; c0++) { var f0 = (c0 + 0.5) / SHADES;
    COLORS.push("rgba(255," + Math.round(60 + 90 * f0) + "," + Math.round(70 + 60 * f0) + "," + (0.15 + f0 * 0.55).toFixed(2) + ")"); }
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function points() {
    var p = [], g = Math.PI * (3 - Math.sqrt(5));
    for (var i = 0; i < N; i++) {
      var y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), a = g * i;
      p.push([Math.cos(a) * r, y, Math.sin(a) * r, Math.random()]);
    }
    return p;
  }
  // гладкий «шум» из синусов — дешёвый и без библиотек
  function wob(x, y, z, t) {
    return Math.sin(x * 3.1 + t * 1.3) * Math.cos(y * 2.7 - t * 0.9) * 0.5 + Math.sin(z * 3.7 + y * 1.9 + t * 0.7) * 0.5;
  }

  function size() {
    if (!O.cv) return;
    var r = O.cv.getBoundingClientRect();
    O.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    O.w = Math.max(1, r.width); O.h = Math.max(1, r.height);
    O.cv.width = Math.round(O.w * O.dpr); O.cv.height = Math.round(O.h * O.dpr);
  }

  function frame(now) {
    // в покое — 30 кадров в секунду (глазу хватает, батарее легче), в работе — сколько даёт экран
    if (!still && O.st === "idle" && now && O.last && now - O.last < 30) { O.raf = requestAnimationFrame(frame); return; }
    var dt = Math.min(0.05, ((now || 0) - (O.last || now || 0)) / 1000); O.last = now || 0;
    var speed = O.st === "think" ? 2.4 : O.st === "listen" ? 1.4 : O.st === "speak" ? 1.2 : 0.6;
    O.t += dt * speed;
    O.lv += (O.target - O.lv) * (O.target > O.lv ? 0.45 : 0.14);   // на голос отзывается сразу, затихает плавно
    O.kick *= 0.9;
    var ctx = O.ctx, w = O.w, h = O.h, cx = w / 2, cy = h / 2;
    var base = Math.min(w, h) * 0.34;
    var energy = Math.min(1, O.lv + O.kick + (O.st === "speak" ? 0.18 + 0.12 * Math.sin(O.t * 6) : 0) + (O.st === "think" ? 0.15 : 0));
    var R = base * (1 + energy * 0.12 + Math.sin(O.t * 1.1) * 0.015);
    ctx.setTransform(O.dpr, 0, 0, O.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // свечение позади шара — круглое и целиком внутри холста (без квадратных краёв)
    var lim = Math.min(w, h) / 2;
    var glow = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, Math.min(lim, R * (1.4 + energy * 0.25)));
    glow.addColorStop(0, "rgba(255,30,55," + (0.42 + energy * 0.3) + ")");
    glow.addColorStop(0.55, "rgba(181,9,25,0.22)");
    glow.addColorStop(1, "rgba(181,9,25,0)");
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(cx, cy, lim, 0, Math.PI * 2); ctx.fill();
    // само тело шара: светлое ядро и тёмный край
    var body = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.25, R * 0.05, cx, cy, R * 1.02);
    body.addColorStop(0, "rgba(255,70,90," + (0.75 + energy * 0.2) + ")");
    body.addColorStop(0.55, "rgba(200,14,36,0.55)");
    body.addColorStop(0.92, "rgba(120,4,18,0.35)");
    body.addColorStop(1, "rgba(255,60,80,0.0)");
    ctx.fillStyle = body;
    ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2); ctx.fill();

    ctx.globalCompositeOperation = "lighter";
    var ry = O.t * 0.35, rx = 0.35 + Math.sin(O.t * 0.2) * 0.12;
    var cyR = Math.cos(ry), syR = Math.sin(ry), cxR = Math.cos(rx), sxR = Math.sin(rx);
    function proj(x, y, z) {
      var X = x * cyR + z * syR, Z = -x * syR + z * cyR;
      var Y = y * cxR - Z * sxR; Z = y * sxR + Z * cxR;
      var s = 2.6 / (2.6 - Z);
      return [cx + X * R * s, cy + Y * R * s, Z];
    }
    // точки: раскладываем по 8 оттенкам (ближе — ярче и крупнее) и рисуем каждый оттенок одним заходом
    for (var b = 0; b < SHADES; b++) BUCKETS[b].length = 0;
    for (var i = 0; i < O.pts.length; i++) {
      var p = O.pts[i], d = 1 + wob(p[0], p[1], p[2], O.t) * (0.05 + energy * 0.14);
      var q = proj(p[0] * d, p[1] * d, p[2] * d);
      var front = Math.max(0, Math.min(0.999, (q[2] + 1) / 2 * (0.8 + p[3] * 0.2)));
      BUCKETS[(front * SHADES) | 0].push(q[0], q[1]);
    }
    for (var s2 = 0; s2 < SHADES; s2++) {
      var arr = BUCKETS[s2], sz = 0.8 + ((s2 + 0.5) / SHADES) * 1.6, hs = sz / 2;
      if (!arr.length) continue;
      ctx.fillStyle = COLORS[s2];
      ctx.beginPath();
      for (var m = 0; m < arr.length; m += 2) ctx.rect(arr[m] - hs, arr[m + 1] - hs, sz, sz);
      ctx.fill();
    }
    // волнистые кольца-изолинии
    ctx.lineWidth = 1;
    for (var k = 0; k < RINGS; k++) {
      var lat = -0.8 + (k / (RINGS - 1)) * 1.6;
      ctx.beginPath();
      for (var j = 0; j <= 60; j++) {
        var a = (j / 60) * Math.PI * 2;
        var y0 = lat + Math.sin(a * 3 + O.t * 1.7 + k) * (0.08 + energy * 0.12);
        var rr = Math.sqrt(Math.max(0, 1 - y0 * y0)) * (1 + wob(Math.cos(a), y0, Math.sin(a), O.t) * 0.04);
        var pr = proj(Math.cos(a) * rr, y0, Math.sin(a) * rr);
        if (j) ctx.lineTo(pr[0], pr[1]); else ctx.moveTo(pr[0], pr[1]);
      }
      ctx.strokeStyle = "rgba(255,160,170," + (0.22 + energy * 0.3) + ")";
      ctx.stroke();
    }
    // слушает: вокруг шара кольцо, которое растёт от вашего голоса, — видно, что он вас слышит
    if (O.st === "listen") {
      ctx.beginPath(); ctx.arc(cx, cy, Math.min(lim - 2, R * (1.14 + O.lv * 0.22)), 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255," + (0.35 + O.lv * 0.6) + ")"; ctx.lineWidth = 1.5 + O.lv * 5; ctx.stroke();
    }
    // тонкая орбита
    ctx.beginPath();
    ctx.ellipse(cx, cy, R * 1.28, R * 0.42, -0.35 + Math.sin(O.t * 0.3) * 0.05, Math.PI * 0.05, Math.PI * 1.25);
    ctx.strokeStyle = "rgba(255,90,100,0.35)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.globalCompositeOperation = "source-over";
    if (!still) O.raf = requestAnimationFrame(frame);
  }

  function mount(cv) {
    if (!cv) return;
    O.cv = cv; O.ctx = cv.getContext("2d");
    if (!O.pts) O.pts = points();
    size();
    if (!O.onR) { O.onR = function () { size(); if (still) frame(0); }; window.addEventListener("resize", O.onR); }
    cancelAnimationFrame(O.raf);
    O.last = 0;
    O.raf = requestAnimationFrame(frame);
    if (still) frame(0);
  }
  function stop() { cancelAnimationFrame(O.raf); O.raf = 0; }

  U.orb = {
    mount: mount, stop: stop, resize: size,
    state: function (s) { O.st = s || "idle"; if (s !== "listen") O.target = 0; },
    level: function (v) { O.target = Math.max(0, Math.min(1, v || 0)); },
    pulse: function () { O.kick = Math.min(0.6, O.kick + 0.35); }
  };
})(window.ULA);
