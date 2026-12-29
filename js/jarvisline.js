// =====================================================
// ULA FACTORY — живая линия «Помощника ULA»: узкая полоса внизу любого раздела, пока большое окно закрыто.
//
// Линия волной повторяет звук: слушает — двигается от вашего голоса, отвечает — от голоса помощника,
// думает — по ней бежит волна, ждёт — почти ровная. Под линией — что он услышал или ответил.
// Нажать на линию — сказать (или перебить), «развернуть» — большое окно, «×» — замолчать и убрать.
// Поверх открытого заказа линия ничего не закрывает: окна сайта приподнимаются (style.css, body.jv-line-on).
// Что показывать, решает js/jarvis.js. ULA.jvline.show(handlers) · .hide() · .on() · .paint({st,state,text,err,more}) · .level(0…1) · .pulse()
// =====================================================
(function (U) {
  "use strict";
  var L = { el: null, cv: null, ctx: null, on: false, st: "idle", raf: 0, last: 0, t: 0, lv: 0, target: 0, w: 0, h: 0, dpr: 1, h1: null };
  var still = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function build() {
    if (L.el) return;
    var d = document.createElement("section");
    d.id = "jv-line"; d.className = "jv-line hidden";
    d.innerHTML = '<button type="button" class="jvl-main"><canvas aria-hidden="true"></canvas>' +
      '<span class="jvl-row"><b class="jvl-st"></b><span class="jvl-text" aria-live="polite"></span></span></button>' +
      '<button type="button" class="jvl-more"></button><button type="button" class="jvl-x"><span aria-hidden="true">×</span></button>';
    document.body.appendChild(d);
    L.el = d; L.cv = d.querySelector("canvas"); L.ctx = L.cv.getContext("2d");
    d.querySelector(".jvl-main").addEventListener("click", function () { if (L.h1) L.h1.tap(); });
    d.querySelector(".jvl-more").addEventListener("click", function () { if (L.h1) L.h1.more(); });
    d.querySelector(".jvl-x").addEventListener("click", function () { if (L.h1) L.h1.close(); });
    window.addEventListener("resize", function () { if (L.on) { size(); if (still) draw(); } });
  }
  function size() {
    var r = L.cv.getBoundingClientRect();
    L.dpr = Math.min(2, window.devicePixelRatio || 1);
    L.w = Math.max(1, r.width); L.h = Math.max(1, r.height);
    L.cv.width = Math.round(L.w * L.dpr); L.cv.height = Math.round(L.h * L.dpr);
    var cs = getComputedStyle(L.el);
    L.red = cs.getPropertyValue("--jvl-a").trim() || "#c8102e"; L.green = cs.getPropertyValue("--jvl-b").trim() || "#1f8a5b";
  }
  // одна волна: к краям сходит на нет, поэтому линия не обрывается
  function wave(color, width, amp, freq, phase, alpha) {
    var c = L.ctx, mid = L.h / 2;
    c.beginPath();
    for (var x = 0; x <= L.w; x += 3) {
      var k = x / L.w, edge = Math.pow(Math.sin(Math.PI * k), 1.5);
      // думает: по линии бежит один бугорок
      if (L.st === "think") { var p = (L.t * 0.55) % 1.3 - 0.15; edge *= Math.exp(-Math.pow((k - p) / 0.12, 2)); }
      var y = mid + Math.sin(k * freq + phase) * Math.cos(k * freq * 0.37 - phase * 0.6) * amp * edge;
      if (x) c.lineTo(x, y); else c.moveTo(x, y);
    }
    c.strokeStyle = color; c.lineWidth = width; c.globalAlpha = alpha; c.lineCap = "round"; c.stroke(); c.globalAlpha = 1;
  }
  function draw() {
    var c = L.ctx, top = L.h / 2 - 2;
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0); c.clearRect(0, 0, L.w, L.h);
    var a = L.st === "think" ? top * 0.8 : Math.min(top, 1 + L.lv * top * 1.15);
    wave(L.green, 1.5, a * 0.7, 21, -L.t * 5.2, 0.55);
    wave(L.red, 1.5, a * 0.85, 13, L.t * 4.1 + 1, 0.4);
    wave(L.red, 2.6, a, 16, L.t * 6.4, 1);
  }
  function frame(now) {
    L.raf = 0;
    if (!L.on) return;
    var quiet = L.st === "idle" || L.st === "wake" || L.st === "mic";
    if (!(quiet && L.last && now - L.last < 32)) {
      var dt = Math.min(0.05, (now - (L.last || now)) / 1000); L.last = now;
      L.t += dt * (quiet ? 0.35 : 1);
      L.lv += (L.target - L.lv) * (L.target > L.lv ? 0.5 : 0.16);   // на голос — сразу, затихает плавно
      if (L.st === "speak") L.target *= 0.94;   // голос браузера громкость не сообщает: каждое слово — толчок, потом спад
      draw();
    }
    if (!still) L.raf = requestAnimationFrame(frame);
  }
  function show(handlers) {
    build(); L.h1 = handlers;
    if (L.on) return;
    L.on = true; L.lv = L.target = 0; L.last = 0;
    L.el.classList.remove("hidden"); document.body.classList.add("jv-line-on");
    size();
    cancelAnimationFrame(L.raf); L.raf = requestAnimationFrame(frame);
  }
  function hide() {
    if (!L.on) return;
    L.on = false; cancelAnimationFrame(L.raf); L.raf = 0;
    L.el.classList.add("hidden"); document.body.classList.remove("jv-line-on");
  }
  function paint(o) {
    if (!L.on) return;
    if (L.st !== o.st) { L.st = o.st; L.target = 0; }
    L.el.setAttribute("data-st", o.st);
    L.el.querySelector(".jvl-st").textContent = o.state;
    var tx = L.el.querySelector(".jvl-text");
    if (tx.textContent !== o.text) tx.textContent = o.text;
    tx.classList.toggle("err", !!o.err);
    var main = L.el.querySelector(".jvl-main"), more = L.el.querySelector(".jvl-more"), x = L.el.querySelector(".jvl-x");
    main.title = o.tapName; more.textContent = o.moreName; x.title = o.closeName; x.setAttribute("aria-label", o.closeName);
    if (still) { L.t = 1; draw(); }
  }
  function level(v) {
    L.target = Math.max(0, Math.min(1, v || 0));
    if (still && L.on) { L.lv = L.target; draw(); }   // «уменьшить движение»: волна не бежит, меняется только высота
  }

  U.jvline = { show: show, hide: hide, on: function () { return L.on; }, paint: paint, level: level,
    pulse: function () { level(Math.max(L.target, 0.75)); }, amp: function () { return L.lv; } };
})(window.ULA);
