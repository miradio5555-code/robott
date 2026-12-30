// =====================================================
// ULA FACTORY — живая линия «Помощника ULA»: прозрачная красная волна во всю ширину экрана
// внизу любого раздела, пока большое окно закрыто. Сама волна нажатий не ловит — страница под ней работает.
//
// Линия волной повторяет звук: слушает — двигается от вашего голоса, отвечает — от голоса помощника,
// думает — по ней бежит волна, ждёт — почти ровная. Под линией — что он услышал или ответил.
// Нажать на подпись — сказать (или перебить), «развернуть» — большое окно, «×» — замолчать и убрать.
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
    d.innerHTML = '<canvas aria-hidden="true"></canvas><div class="jvl-row"><button type="button" class="jvl-main"><b class="jvl-st"></b><span class="jvl-text" aria-live="polite"></span></button>' +
      '<button type="button" class="jvl-more"></button><button type="button" class="jvl-x"><span aria-hidden="true">×</span></button></div>';
    document.body.appendChild(d);
    L.el = d; L.cv = d.querySelector("canvas"); L.ctx = L.cv.getContext("2d");
    d.querySelector(".jvl-main").addEventListener("click", function () { if (L.h1) L.h1.tap(); });
    d.querySelector(".jvl-more").addEventListener("click", function () { if (L.h1) L.h1.more(); });
    d.querySelector(".jvl-x").addEventListener("click", function () { if (L.h1) L.h1.close(); });
    window.addEventListener("resize", function () { if (L.on) { size(); if (still) draw(); } });
  }
  function size() {
    var r = L.cv.getBoundingClientRect();
    L.dpr = Math.min(1.5, window.devicePixelRatio || 1);
    L.w = Math.max(1, r.width); L.h = Math.max(1, r.height);
    L.cv.width = Math.round(L.w * L.dpr); L.cv.height = Math.round(L.h * L.dpr);
    L.wide = Math.max(0.62, Math.min(1.5, L.w / 900));   // на телефоне волн меньше, чтобы не рябило
    var g = L.paint = L.ctx.createLinearGradient(0, 0, L.w, 0);
    [[0, "rgba(200,12,32,0)"], [0.12, "rgba(200,12,32,.55)"], [0.32, "#d3122b"], [0.5, "#ff3b4e"], [0.68, "#d3122b"], [0.88, "rgba(200,12,32,.55)"], [1, "rgba(200,12,32,0)"]].forEach(function (x) { g.addColorStop(x[0], x[1]); });
    var h = L.core = L.ctx.createLinearGradient(0, 0, L.w, 0);
    [[0.1, "rgba(255,255,255,0)"], [0.5, "rgba(255,225,228,1)"], [0.9, "rgba(255,255,255,0)"]].forEach(function (x) { h.addColorStop(x[0], x[1]); });
  }
  // Высота волны в точке k (0…1): сумма синусов разной длины — рисунок не повторяется, как у живого голоса.
  // К краям экрана волна плавно сходит на нет.
  function curve(k, i, amp) {
    var t = L.t, edge = Math.pow(Math.max(0, Math.sin(Math.PI * k)), 1.35);
    // думает: свет собирается в бугорок и плывёт слева направо
    if (L.st === "think") { var p = (L.t * 0.42) % 1.4 - 0.2; edge *= 0.12 + Math.exp(-Math.pow((k - p) / 0.13, 2)); }
    return amp * edge * (Math.sin(k * (7 + i * 1.9) * L.wide + t * (1.9 + i * 0.35) + i * 1.7) * 0.6 +
      Math.sin(k * (13 - i * 1.3) * L.wide - t * (2.6 - i * 0.3) + i * 2.3) * 0.4);
  }
  // лента: прозрачная красная ткань между двумя кривыми, ярче к середине экрана
  function ribbon(i, amp, alpha) {
    var c = L.ctx, mid = L.h * 0.56, x, S = 6;
    c.beginPath();
    for (x = 0; x <= L.w + S; x += S) c.lineTo(x, mid + curve(x / L.w, i, amp));
    for (x = L.w + S; x >= 0; x -= S) c.lineTo(x, mid + curve(x / L.w, i + 0.55, amp * 0.55) + 1);
    c.closePath();
    c.globalAlpha = alpha; c.fillStyle = L.paint; c.fill();
  }
  function strand(i, amp, width, alpha, style) {
    var c = L.ctx, mid = L.h * 0.56;
    c.beginPath();
    for (var x = 0; x <= L.w + 5; x += 5) c.lineTo(x, mid + curve(x / L.w, i, amp));
    c.globalAlpha = alpha; c.lineWidth = width; c.strokeStyle = style; c.lineJoin = "round"; c.stroke();
  }
  function draw() {
    var c = L.ctx, top = L.h * 0.42;
    c.setTransform(L.dpr, 0, 0, L.dpr, 0, 0); c.clearRect(0, 0, L.w, L.h);
    // в покое линия тихо дышит, от голоса поднимается во всю высоту
    var a = L.st === "think" ? top * 0.75 : top * Math.min(1, 0.13 + 0.03 * Math.sin(L.t * 1.6) + L.lv * 0.95), on = Math.min(1, 0.55 + L.lv);
    for (var i = 3; i >= 0; i--) ribbon(i, a * (1 - i * 0.1), 0.2 * on + 0.06);
    for (i = 3; i > 0; i--) strand(i, a * (1 - i * 0.1), 1.2, 0.5, L.paint);
    // сердцевина: мягкое свечение из нескольких широких прозрачных линий и тонкая яркая нить
    strand(0, a, 16, 0.07 + L.lv * 0.05, L.paint); strand(0, a, 8, 0.14 + L.lv * 0.08, L.paint);
    strand(0, a, 3, 0.95, L.paint); strand(0, a, 1, 0.75, L.core);
    c.globalAlpha = 1;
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
