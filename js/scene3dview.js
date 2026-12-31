// =====================================================
// ULA FACTORY — 3D-сцены: путь одного заказа, прибыль по месяцам, гора целей. Рисует js/gl3.js, основа — js/scene3d.js.
//
// trip — пять остановок в ряд: { i: 0…4, p: доля пути (для i = 3), done, img: фото товара, names: [5], label, key }.
//        Коробка с фото товара стоит там, где заказ сейчас; пройденная дорога красная.
// bars — месяцы: { items: [{ key, name, rev, profit, tag }], sel, pick(key), label }. Светлый столб — выручка, красный — прибыль, тёмный — убыток.
// peak — гора: { goals: [{ id, title, pct }], sel, pick(id), label }. Флажок каждой цели стоит на тропе на своей высоте.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, K = U.scene3d.kit, M = G.M, mix = G.mix, sin = Math.sin, cos = Math.cos, PI = Math.PI;
  var RED = "#C8102E", DRED = "#8E0E20", WHITE = "#F7F2EC", CREAM = "#F0E3D6", DARK = "#3A3234", GREEN = "#2C9A68", AMBER = "#E0A030", CARD = "#C99A63", LEAF = "#6E9C6B";
  function floor(v, w, d) { var m = new G.Mesh(); m.quad([-w, 0, -d], [-w, 0, d], [w, 0, d], [w, 0, -d], "#FFFFFF", 0, [0, 1, 0]); return v.geo(m, [-1, -1, -1, 1, 1, 1, -1, -1, 1, 1, 1, -1]); }
  function tagBox(box) { var d = document.createElement("div"); d.className = "w3-tags"; box.appendChild(d); return d; }

  // =====================================================
  // ПУТЬ ЗАКАЗА
  // =====================================================
  var ST = 4.2;   // шаг между остановками
  function tree(m, x, z, k) { m.cyl(x, 0, z, .05 * k, .04 * k, .3 * k, 6, "#8A6242", true); m.ball(x, .55 * k, z, .34 * k, LEAF, 1.1, 10, true); }
  function makeTrip() {
    var s = { yaw: -.28, pitch: .3, min: .08, max: .9, x: null, w: 1 }, box = K.el("w3-trip", "group"), D = null, g = {}, T = null, all = false, tags, back = document.createElement("button"), pic = 0;
    var v = G.view({ radius: 9, build: function (v) {
        var m = new G.Mesh(), i, k; g.floor = floor(v, 16, 6);
        for (i = 0; i < 5; i++) { var x = (i - 2) * ST; m.cyl(x, 0, 0, 1.32, 1.26, .16, 40, WHITE, true); m.cyl(x, .16, 0, 1.12, 1.12, .02, 40, "#EADBD0", true); }
        // 0 — заявка: прилавок под полосатым навесом
        m.at(M.move(-2 * ST, 0, -1.75), function () { m.box(0, 0, 0, 1.9, .75, .7, "#E9D3C2", .03); m.box(0, .75, 0, 2.0, .08, .8, WHITE, .02); [-.95, .95].forEach(function (q) { m.box(q, 0, .35, .07, 1.75, .07, DARK, .01); }); for (k = 0; k < 7; k++) m.at(M.all(M.move(-.93 + k * .31, 1.86, .05), M.rx(.32)), function () { m.box(0, 0, 0, .31, .06, 1.2, k % 2 ? WHITE : RED, .01); }); K.carton(m, -.45, .83, 0, .36, RED); K.carton(m, .1, .83, .05, .28, AMBER); m.ball(.6, .98, 0, .16, GREEN, 1, 12); });
        // 1 — фабрика: пилообразная крыша и труба
        m.at(M.move(-ST, 0, -1.95), function () { m.box(0, 0, 0, 2.3, 1.25, 1.2, CREAM, .02); for (k = 0; k < 3; k++) { m.tri([-1.15 + k * .766, 1.25, .6], [-.384 + k * .766, 1.25, .6], [-1.15 + k * .766, 1.8, .6], DRED, 0, [0, 0, 1]); m.quad([-1.15 + k * .766, 1.8, .6], [-1.15 + k * .766, 1.8, -.6], [-.384 + k * .766, 1.25, -.6], [-.384 + k * .766, 1.25, .6], RED, 0, G.norm([.55, .766, 0])); m.box(-.77 + k * .766, .55, .6, .46, .4, .03, "#FFD48A", .01, .7); } m.cyl(.82, 0, -.3, .2, .15, 2.7, 16, WHITE, true); m.cyl(.82, 2.3, -.3, .172, .165, .2, 16, RED, true); });
        // 2 — склад в Китае: ворота и поддон
        m.at(M.move(0, 0, -1.95), function () { m.box(0, 0, 0, 2.4, 1.5, 1.2, WHITE, .02); m.box(0, 1.5, 0, 2.55, .16, 1.35, RED, .03); [-.6, .6].forEach(function (q) { m.box(q, 0, .61, .9, 1.05, .04, "#D8D0C8", .01); for (k = 1; k < 4; k++) m.box(q, k * .26, .64, .88, .02, .02, "#B9AFA6", 0); }); });
        K.carton(m, .95, .0, -.95, .4, GREEN); K.carton(m, -1.05, 0, -.9, .34, RED); K.carton(m, -1.05, .27, -.9, .26, AMBER);
        // 3 — перевал
        m.at(M.move(ST, 0, -2.35), function () { [[-1.0, 1.7, .95], [.15, 2.5, 1.25], [1.15, 1.5, .9]].forEach(function (q) { m.cyl(q[0], 0, 0, q[2], q[2] * .34, q[1] * .66, 7, "#B9A99B"); m.cyl(q[0], q[1] * .66, 0, q[2] * .345, 0, q[1] * .34, 7, "#FFFFFF"); }); }); tree(m, ST - 1.3, -1.2, 1); tree(m, ST + 1.4, -1.1, .8);
        // 4 — пункт выдачи: витрина и дверь
        m.at(M.move(2 * ST, 0, -1.95), function () { m.box(0, 0, 0, 2.2, 1.7, 1.2, "#F1D8CE", .03); m.box(0, 1.7, 0, 2.35, .14, 1.35, WHITE, .03); m.box(0, 1.24, .62, 2.0, .3, .08, RED, .02); m.box(-.45, .3, .6, .95, .8, .04, "#FFE3AE", .01, .55); m.box(.6, 0, .6, .6, 1.12, .05, DRED, .02); m.ball(.8, .55, .65, .04, "#F2D9A0", 1, 8); }); tree(m, 2 * ST + 1.5, -1.3, .9);
        g.world = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, .3, .03, .12, RED, .01); g.on = v.geo(m); m = new G.Mesh(); m.box(0, 0, 0, .3, .03, .12, "#D9CBC1", .01); g.off = v.geo(m);
        m = new G.Mesh(); m.cyl(0, 0, 0, 1.3, 1.3, .05, 48, RED, true, .6); g.ring = v.geo(m);
        // коробка: спереди наклейка с фото
        m = new G.Mesh(); m.box(0, 0, 0, 1.2, .94, .9, CARD, .03); m.box(0, .001, 0, .2, .944, .906, RED, .006); m.box(.605, .3, 0, .006, .34, .4, WHITE, 0); g.box = v.geo(m);
        m = new G.Mesh(); m.quad([-.36, .11, .462], [.36, .11, .462], [.36, .83, .462], [-.36, .83, .462], "#FFFFFF", 0, [0, 0, 1]); g.pic = v.geo(m, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
        m = new G.Mesh(); m.cyl(0, 0, 0, .2, .2, .06, 24, GREEN, true); g.dot = v.geo(m); m = new G.Mesh(); m.at(M.all(M.move(-.05, -.045, 0), M.rz(PI / 4)), function () { m.box(-.012, 0, 0, .05, .11, .03, WHITE, 0); }); m.at(M.all(M.move(-.045, -.075, 0), M.rz(-PI / 5)), function () { m.box(0, 0, 0, .05, .2, .03, WHITE, 0); }); g.tick = v.geo(m);
        // машина под коробкой на перевале
        m = new G.Mesh(); m.box(0, .3, 0, 2.5, .1, .5, DARK, .01); m.box(-.3, .4, 0, 1.7, .08, 1.1, "#B98F5E", .01); m.box(-.3, .44, .56, 1.7, .14, .04, RED, .01); m.box(-.3, .44, -.56, 1.7, .14, .04, RED, .01); m.box(.95, .3, 0, .66, .55, 1.05, RED, .08); m.box(.9, .82, 0, .54, .46, .98, RED, .08); m.box(1.165, .9, 0, .03, .3, .8, "#4F6570", .01, .25); [-1, 1].forEach(function (q) { m.box(.93, .9, q * .49, .32, .28, .02, "#4F6570", .01, .25); m.box(1.285, .42, q * .34, .02, .1, .18, "#FFF6DD", .01, 1); }); g.truck = v.geo(m);
        m = new G.Mesh(); m.at(M.rx(PI / 2), function () { m.cyl(0, -.07, 0, .22, .22, .14, 18, "#2A2426", true); m.cyl(0, -.08, 0, .12, .12, .16, 10, "#D9D3CD", true); }); m.box(0, -.1, 0, .05, .2, .165, "#A79F98", 0); g.wheel = v.geo(m);
        v.sun = G.norm([-.5, .85, .65]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), k = mv ? 1 - Math.pow(.05, dt) : 1, list = [], i, X = at(), drive = D.i === 3; v.night = K.night(); s.turn(dt); s.yaw = K.clamp(s.yaw, -1.1, 1.1);
        if (s.x == null) s.x = mv && D.fresh ? -2 * ST : X;
        s.x += (X - s.x) * k; var w = all ? 1 : 0; s.o = (s.o || 0) + (w - (s.o || 0)) * k;
        var bx = drive && Math.abs(X - s.x) > .4 ? s.x : s.x, go = Math.abs(X - s.x) > .02, asp = v.asp;
        var near = Math.max(4.7 / (.51 * asp), 3.5 / .51), far = 23.5 / (.51 * asp) + 3, dist = near + (far - near) * s.o, a = s.yaw + (mv && !s.used && !all ? sin(t * .4) * .1 : 0), p = s.pitch + s.o * .12; a *= 1 - s.o * .75;
        v.fov = .5; v.to = [s.x * (1 - s.o), 1.0 - s.o * .1, -.35]; v.eye = [v.to[0] + sin(a) * cos(p) * dist, v.to[1] + sin(p) * dist, v.to[2] + cos(a) * cos(p) * dist];
        v.busy = go || Math.abs(w - s.o) > .003 || s.vy !== 0; v.live = mv && !v.weak;
        list.push({ g: g.world }, { g: g.floor, mode: 3, m: M.move(0, .002, 0) });
        for (i = 0; i < 4; i++) for (var n = 0; n < 5; n++) { var x = (i - 2) * ST + 1.5 + n * .3; list.push({ g: x < s.x ? g.on : g.off, m: M.move(x, .01, 0), noShadow: true }); }
        list.push({ g: g.ring, m: M.all(M.move((Math.min(4, Math.max(0, D.i)) - 2) * ST, .0, 0), M.size(1.05)), noShadow: true });
        for (i = 0; i < 5; i++) if (i < D.i || D.done) { var q = M.all(M.move((i - 2) * ST - .78, .44, .72), M.ry(a), M.rx(-.5)); list.push({ g: g.dot, m: M.all(q, M.rx(PI / 2)) }, { g: g.tick, m: M.all(q, M.move(0, 0, .075)), noShadow: true }); }
        var lift = drive ? .48 : .18, bob = mv ? drive ? Math.abs(sin(t * 9)) * .012 : go ? Math.abs(sin(t * 7)) * .22 : 0 : 0, B = M.all(M.move(bx + (drive ? -.3 : 0), lift + bob, 0), M.ry(drive ? 0 : mv && !go ? sin(t * .7) * .12 : 0), M.size(drive ? .9 : 1.1));
        if (drive) { list.push({ g: g.truck, m: M.move(bx, bob, 0) }); [-.95, -.45, .85].forEach(function (z) { [-1, 1].forEach(function (y) { list.push({ g: g.wheel, m: M.all(M.move(bx + z, .22, y * .46), M.rz(mv ? -t * 6 : 0)) }); }); }); }
        list.push({ g: g.box, m: B }); if (T) list.push({ g: g.pic, m: B, mode: 1, tex: T });
        return list;
      },
      // на узком экране подписи не помещаются в ряд: остаётся только текущая остановка
      after: function (v) { [].forEach.call(tags.children, function (b) { var hide = v.asp < 2.2 && b._i !== Math.min(4, D.i); b.style.display = hide ? "none" : ""; if (!hide) K.put(b, v, [(b._i - 2) * ST, 2.9, -1.2], 36); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function at() { return D.i === 3 ? ST + (K.clamp(D.p, 0, 1) - .5) * 2.2 : (Math.min(4, Math.max(0, D.i)) - 2) * ST; }
    function label(img) {
      var cv = document.createElement("canvas"), x = cv.getContext("2d"), S = 512; cv.width = cv.height = S; x.fillStyle = "#FFFDF9"; x.fillRect(0, 0, S, S);
      if (img) { var r = Math.max(S / img.width, S / img.height) * .93, w = Math.min(img.width, S * .93 / r), h = Math.min(img.height, S * .93 / r); x.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, S * .035, S * .035, S * .93, S * .93); }
      else { x.fillStyle = RED; x.textAlign = "center"; x.textBaseline = "middle"; x.font = K.font(800, 150); x.fillText("ULA", S / 2, S * .42); x.fillStyle = "#4A3F40"; x.font = K.font(700, 58); x.fillText(K.fit(x, D.key || "", S * .86), S / 2, S * .7); }
      return cv;
    }
    function photo() {
      var my = ++pic; T = v.tex(label(), T); K.fonts(function () { if (my === pic && !D.seen) { v.tex(label(), T); v.wake(); } });
      if (!D.img) return;
      var im = new Image(); im.crossOrigin = "anonymous"; im.onload = function () { if (my !== pic) return; try { D.seen = true; v.tex(label(im), T); v.wake(); } catch (e) { /* фото чужого сайта: остаётся номер заказа */ } }; im.src = D.img;
    }
    function draw() { back.textContent = window.t("rd_whole"); back.setAttribute("aria-pressed", String(all)); tags.textContent = ""; if (all) D.names.forEach(function (n, i) { var b = document.createElement("span"); b.className = "rd-stop w3-one" + (i === D.i ? "" : " none"); b._i = i; b.textContent = n; tags.appendChild(b); }); }
    s.wake = v.wake; K.spin(v.el, s); K.theme(v); box.tabIndex = 0; box.addEventListener("keydown", function (e) { if (e.target === box) s.key(e); });
    s.tap = function () { all = !all; draw(); v.wake(); };
    back.type = "button"; back.className = "rd-back"; back.addEventListener("click", function () { all = !all; draw(); v.wake(); });
    box.appendChild(v.el); tags = tagBox(box); box.appendChild(back);
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var other = !D || D.key !== d.key || D.img !== d.img, was = D && D.key === d.key; D = Object.assign({}, d, { back: fail, seen: was && !other && D.seen });
        if (!was) { s.x = null; s.used = false; s.yaw = -.28; all = false; }
        if (other) photo(); box.setAttribute("aria-label", d.label || ""); draw(); v.wake();
      }
    };
  }

  // =====================================================
  // ПРИБЫЛЬ ПО МЕСЯЦАМ
  // =====================================================
  function makeBars() {
    var s = { yaw: -.16, pitch: .3, min: .08, max: .9 }, box = K.el("w3-bars", "group"), D = null, g = {}, H = [], T = null, tags, N = 0;
    var MAXH = 3.1, STEP = 1.15;
    var v = G.view({ radius: 8.5, build: function (v) {
        g.floor = floor(v, 12, 5);
        function col(c, glow) { var m = new G.Mesh(); m.box(0, 0, 0, 1, 1, 1, c, 0, glow); return v.geo(m); }
        g.rev = col("#F3E2D8"); g.revOn = col("#FFF7F0", .15); g.pro = col(RED); g.proOn = col("#E8203F", .35); g.neg = col(DARK); g.cap = col(GREEN, .3);
        v.sun = G.norm([-.55, .8, .6]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), k = mv ? 1 - Math.pow(.02, dt) : 1, list = [], go = false, W = N * STEP; v.night = K.night(); s.turn(dt); s.yaw = K.clamp(s.yaw, -.95, .95);
        var a = s.yaw, p = s.pitch, dist = Math.max((W + .9) / (.51 * v.asp), 4.9 / .51) + 1; v.fov = .5; v.to = [0, 1.45, 0]; v.eye = [sin(a) * cos(p) * dist, v.to[1] + sin(p) * dist, cos(a) * cos(p) * dist];
        list.push({ g: g.base }, { g: g.lip, mode: 1, tex: T }, { g: g.floor, mode: 3, m: M.move(0, .002, 0) });
        D.items.forEach(function (o, i) {
          var h = H[i], on = o.key === D.sel, x = X(i); ["r", "p"].forEach(function (q) { h[q] += (h[q + "To"] - h[q]) * k; if (Math.abs(h[q + "To"] - h[q]) > .004) go = true; });
          if (h.r > .01) list.push({ g: on ? g.revOn : g.rev, m: M.all(M.move(x - .2, .22, -.18), scale(.42, h.r, .5)) });
          if (h.p > .01) list.push({ g: o.profit < 0 ? g.neg : on ? g.proOn : g.pro, m: M.all(M.move(x + .2, .22, .1), scale(.42, h.p, .5)) });
          if (o.best && h.p > .05) list.push({ g: g.cap, m: M.all(M.move(x + .2, .22 + h.p, .1), scale(.46, .06, .54)) });
        });
        v.busy = go || s.vy !== 0; v.live = false; return list;
      },
      after: function (v) { [].forEach.call(tags.children, function (b) { var i = b._i; K.put(b, v, [X(i), .22 + Math.max(H[i].r, H[i].p) + .2, 0], 34); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function scale(x, y, z) { return [x, 0, 0, 0, 0, y, 0, 0, 0, 0, z, 0, 0, 0, 0, 1]; }
    function X(i) { return (i - (N - 1) / 2) * STEP; }
    function art() {
      var cv = document.createElement("canvas"), x = cv.getContext("2d"), cw = 2048 / N, fs = Math.min(104, cw * .34); cv.width = 2048; cv.height = Math.round(2048 / (N * STEP) * .44);
      x.fillStyle = "#FFFDF9"; x.fillRect(0, 0, 2048, cv.height); x.textAlign = "center"; x.textBaseline = "middle";
      D.items.forEach(function (o, i) { var on = o.key === D.sel; if (on) { x.fillStyle = RED; x.fillRect(i * cw, 0, cw, cv.height); } x.fillStyle = on ? "#FFFFFF" : "#3A3031"; x.font = K.font(700, fs); x.fillText(o.name, (i + .5) * cw, cv.height * .54); }); return cv;
    }
    function base() {
      var m = new G.Mesh(), W = N * STEP / 2, L = new G.Mesh(); v.free(g.base); v.free(g.lip); m.box(0, 0, 0, W * 2, .22, 1.9, "#EAD9CC", .03); g.base = v.geo(m);
      // подписи месяцев — на скошенной полке перед столбами
      L.quad([-W, .02, 1.36], [W, .02, 1.36], [W, .235, .96], [-W, .235, .96], "#FFFFFF", 0, G.norm([0, .88, .47])); g.lip = v.geo(L, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
    }
    s.wake = v.wake; K.spin(v.el, s); K.theme(v);
    s.tap = function (x, y) { var best = null, d = 1e9; D.items.forEach(function (o, i) { var q = v.spot([X(i), .22, .4]), r = Math.abs(q[0] - x); if (r < d) { d = r; best = o.key; } }); if (best && D.pick) D.pick(best); };
    box.appendChild(v.el); tags = tagBox(box); tags.setAttribute("aria-hidden", "true");
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var key = d.items.map(function (o) { return o.key; }).join(), same = D && D.sig === key; D = Object.assign({}, d, { sig: key, back: fail }); N = d.items.length;
        var max = d.items.reduce(function (m, o) { return Math.max(m, o.rev, Math.abs(o.profit)); }, 0) || 1;
        if (!same) { H = d.items.map(function () { return { r: 0, p: 0 }; }); base(); }
        d.items.forEach(function (o, i) { H[i].rTo = o.rev > 0 ? Math.max(.05, o.rev / max * MAXH) : 0; H[i].pTo = o.profit ? Math.max(.05, Math.abs(o.profit) / max * MAXH) : 0; });
        T = v.tex(art(), T); K.fonts(function () { if (D.sig === key) { v.tex(art(), T); v.wake(); } });
        tags.textContent = ""; d.items.forEach(function (o, i) { if (o.key !== d.sel || !o.tag) return; var b = document.createElement("span"); b.className = "rd-stop w3-one"; b._i = i; b.textContent = o.tag; tags.appendChild(b); });
        box.setAttribute("aria-label", d.label || ""); v.wake();
      }
    };
  }

  // =====================================================
  // ГОРА ЦЕЛЕЙ
  // =====================================================
  var RAD = 3.5, TOP = 4.3, TURN = 2.25;
  function land(r, a) { var k = 1 - r / RAD; if (k <= 0) return 0; var rid = .5 + .5 * sin(a * 3 + 1.2 + r * .6), nz = K.hash(Math.round(a * 8), Math.round(r * 6)); return TOP * (Math.pow(k, 1.22) * (.9 + .1 * k) + k * (1 - k) * ((rid - .5) * .24 + (nz - .5) * .07)); }
  function trail(u) { u = K.clamp(u, 0, 1); var a = .3 + u * TURN * 2 * PI, r = RAD * (.93 - .905 * Math.pow(u, .92)); return { p: [sin(a) * r, land(r, a), cos(a) * r], a: a, r: r }; }
  function makePeak() {
    var s = { yaw: .3, pitch: .3, min: .08, max: .95 }, box = K.el("w3-peak", "group"), D = null, g = {}, at = {}, tags, turn = null;
    var v = G.view({ radius: 5.6, build: function (v) {
        g.floor = floor(v, 8, 8); var m = new G.Mesh(), A = 72, R = 30, i, k, P = [];
        for (k = 0; k <= R; k++) { P[k] = []; for (i = 0; i <= A; i++) { var a = i % A / A * 2 * PI, r = RAD * (1 - k / R); P[k][i] = [sin(a) * r, land(r, a), cos(a) * r]; } }
        for (k = 0; k < R; k++) for (i = 0; i < A; i++) {
          var y = (P[k][i][1] + P[k + 1][i][1]) / 2 / TOP, n = K.hash(i, k), c = y > .66 + n * .08 ? mix("#FFFFFF", "#EFE9EA", n) : y > .3 + n * .1 ? mix("#C2AFA2", "#9F8D83", n) : mix("#83AB7C", "#6B9567", n);
          m.tri(P[k][i], P[k][i + 1], P[k + 1][i + 1], c); if (k < R - 1) m.tri(P[k][i], P[k + 1][i + 1], P[k + 1][i], c);
        }
        for (i = 0; i < 46; i++) { var u = i * 2.399, q = RAD * (.72 + .24 * K.hash(i, 3)), h = land(q, u), z = .5 + .5 * K.hash(i, 9); if (Math.abs(near(q, u)) < .2) continue; m.cyl(sin(u) * q, h - .05, cos(u) * q, .03, .02, .15 * z, 5, "#7C5A40", true); m.cyl(sin(u) * q, h + .08 * z, cos(u) * q, .16 * z, 0, .42 * z, 7, mix("#3F7A55", "#5B9366", K.hash(i, 1))); }
        g.hill = v.geo(m);
        g.path = path(v, 0, 1, "#F6E7CF", .012, .075); m = new G.Mesh(); m.cyl(0, 0, 0, .03, .022, .95, 8, "#D8D2CC", true); m.ball(0, .96, 0, .045, "#C9A24D", 1, 10); g.pole = v.geo(m);
        m = new G.Mesh(); m.box(.29, 0, 0, .56, .34, .02, RED, 0); g.flag = v.geo(m); m = new G.Mesh(); m.box(.29, 0, 0, .56, .34, .02, GREEN, .0, .15); g.win = v.geo(m);
        // альпинист: рюкзак, шапка, палка
        g.man = [RED, "#8D7F78"].map(function (c) { var m = new G.Mesh(); [-.05, .05].forEach(function (x) { m.box(x, 0, 0, .07, .15, .08, DARK, .01); }); m.cyl(0, .13, 0, .115, .09, .22, 14, c, true); m.ball(0, .43, 0, .09, "#EBC3A0", 1, 14); m.ball(0, .465, -.005, .092, c, .75, 14); m.ball(0, .56, 0, .03, WHITE, 1, 8); m.box(0, .16, -.13, .17, .2, .1, "#C99A63", .03); m.at(M.all(M.move(.16, 0, .05), M.rz(-.1)), function () { m.cyl(0, 0, 0, .012, .012, .42, 6, "#7C5A40", true); }); return v.geo(m); });
        v.sun = G.norm([-.6, .75, .5]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), k = mv ? 1 - Math.pow(.05, dt) : 1, list = [], go = false; v.night = K.night(); s.turn(dt);
        if (turn != null && !s.held) { var d = Math.atan2(sin(turn - s.yaw), cos(turn - s.yaw)); s.yaw += d * k; if (Math.abs(d) > .004) go = true; else turn = null; }
        var p = s.pitch, dist = Math.max(7.9 / (.51 * v.asp), 6.7 / .51); v.fov = .5; v.to = [0, 2.3, 0]; v.eye = [sin(s.yaw) * cos(p) * dist, v.to[1] + sin(p) * dist, cos(s.yaw) * cos(p) * dist];
        list.push({ g: g.hill }, { g: g.path, noShadow: true }, { g: g.floor, mode: 3, m: M.move(0, .002, 0) }); if (g.done) list.push({ g: g.done, noShadow: true });
        var w = mv ? sin(t * 3) * .2 : .1, wave = [1, w * .3, w, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], won = D.goals.some(function (o) { return o.id === D.sel && o.pct >= 100; }), S = [0, TOP - .04, 0];
        list.push({ g: g.pole, m: M.move(S[0], S[1], S[2]) }, { g: won ? g.win : g.flag, m: M.all(M.move(.02, S[1] + .58, 0), M.ry(s.yaw), wave) });
        D.goals.forEach(function (o) { var u = at[o.id], to = place(o); u = at[o.id] = u + (to - u) * k; if (Math.abs(to - u) > .002) go = true; var q = trail(u), on = o.id === D.sel; list.push({ g: g.man[on ? 0 : 1], m: M.all(M.move(q.p[0], q.p[1] + (mv && on ? Math.abs(sin(t * 2.6)) * .05 : 0), q.p[2]), M.ry(q.a + PI / 2), M.size(on ? 1.5 : 1.05)) }); });
        v.busy = go || s.vy !== 0; v.live = mv && !v.weak; return list;
      },
      after: function (v) { [].forEach.call(tags.children, function (b) { var q = trail(at[b._id]); K.put(b, v, [q.p[0], q.p[1] + .98, q.p[2]], 36); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function near(r, a) { var b = 9; for (var u = 0; u < 1; u += .01) { var q = trail(u), d = Math.hypot(q.p[0] - sin(a) * r, q.p[2] - cos(a) * r); if (d < b) b = d; } return b; }
    function place(o) { return .02 + .955 * K.clamp(o.pct, 0, 100) / 100; }
    function path(v, a, b, c, up, wide) {
      var m = new G.Mesh(), n = Math.max(2, Math.round((b - a) * 260)), i, L = [];
      for (i = 0; i <= n; i++) { var q = trail(a + (b - a) * i / n), w = [q.r - wide, q.r + wide].map(function (r) { return [sin(q.a) * r, Math.max(land(r, q.a), q.p[1] - .02) + up + .03, cos(q.a) * r]; }); L.push(w); }
      for (i = 0; i < n; i++) m.quad(L[i][0], L[i][1], L[i + 1][1], L[i + 1][0], c, .12, [0, 1, 0]); return v.geo(m);
    }
    s.wake = v.wake; K.spin(v.el, s); K.theme(v); box.tabIndex = 0; box.addEventListener("keydown", function (e) { if (e.target === box) s.key(e); });
    s.tap = function (x, y) { var best = null, d = 44; D.goals.forEach(function (o) { var q = trail(at[o.id]).p, z = v.spot([q[0], q[1] + .4, q[2]]), r = Math.hypot(z[0] - x, z[1] - y); if (r < d) { d = r; best = o.id; } }); if (best && D.pick) D.pick(best); };
    box.appendChild(v.el); tags = tagBox(box); tags.setAttribute("aria-hidden", "true");
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var sel = d.goals.filter(function (o) { return o.id === d.sel; })[0], key = sel ? sel.id + "|" + sel.pct : "", old = D && D.sig; D = Object.assign({}, d, { sig: key, back: fail });
        d.goals.forEach(function (o) { if (at[o.id] == null) at[o.id] = K.still() ? place(o) : .02; });
        if (old !== key) { v.free(g.done); g.done = sel && sel.pct > 0 ? path(v, 0, place(sel), RED, .03, .06) : null; turn = sel ? trail(place(sel)).a - .25 : null; s.vy = 0; }
        tags.textContent = ""; if (sel) { var b = document.createElement("span"); b.className = "rd-stop w3-one"; b._id = sel.id; b.textContent = sel.pct + "%"; tags.appendChild(b); }
        box.setAttribute("aria-label", d.label || ""); v.wake();
      }
    };
  }
  U.scene3d.add("trip", makeTrip); U.scene3d.add("bars", makeBars); U.scene3d.add("peak", makePeak);
})(window.ULA);
