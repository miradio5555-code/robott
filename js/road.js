// =====================================================
// ULA FACTORY — «Живая дорога»: один нарисованный мир для главного экрана, окна заказа и страницы клиента.
//
// Рынок (заявки) → фабрика (закупка) → склад в Китае → перевал (в пути) → Бишкек (прибыл).
// Всё в мире — настоящие данные: гора коробок растёт вместе с числом заказов на этапе, машин на перевале столько,
// сколько заказов в пути (не больше четырёх), труба дымит только в рабочие часы Китая, окна светятся вечером.
// Нажали на место — камера подлетает к нему, под картой появляются посылки; нажали на посылку — открывается заказ,
// и камера в нём продолжает полёт с того же места.
//
// ULA.road: home(el, data) — дорога на главном; journeyHtml(o) + mount(root) — путь одной посылки; pos(o) — место 0…4
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, t = U.t || window.t;
  var STOPS = ["new", "purchasing", "china_warehouse", "in_transit", "arrived"];
  // две раскладки одного мира: широкая (компьютер, путь посылки) и высокая (телефон, главный экран)
  var WIDE = { id: "w", w: 1200, h: 430, k: 1, s: [[140, 318], [385, 290], [630, 324], [872, 262], [1080, 312]],
    path: "M-60 352C40 356 60 330 140 334S290 300 385 306S530 346 630 340S770 262 872 276S1000 336 1080 328S1210 300 1290 304" };
  var TALL = { id: "t", w: 390, h: 530, y: 36, k: .74, s: [[104, 178], [296, 214], [98, 330], [296, 372], [236, 512]],
    path: "M-40 196C20 200 50 186 104 192C180 206 230 214 296 228C410 252 380 298 280 306C200 312 150 328 98 344C10 366 50 412 150 404C210 398 240 382 296 386C404 396 392 470 300 494C240 508 190 526 128 530C70 534 20 530 -40 536" };
  var still = function () { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  function f(n) { return Math.round(n * 10) / 10; }
  function poly(cls, p) { return '<path class="' + cls + '" d="M' + p.map(function (q) { return f(q[0]) + " " + f(q[1]); }).join("L") + 'Z"/>'; }
  function add(a, b, k) { return [a[0] + b[0] * (k == null ? 1 : k), a[1] + b[1] * (k == null ? 1 : k)]; }
  var L = [-.87, -.5], R = [.87, -.5];   // изометрия: оси влево-вверх и вправо-вверх

  // коробка: p — ближний нижний угол, w — влево, d — вправо, h — высота; m — материал (классы граней)
  function box(p, w, d, h, m) {
    var a = p, l = add(p, L, w), r = add(p, R, d), up = [0, -h], b = add(l, R, d);
    return poly(m + " f1", [a, l, add(l, up), add(a, up)]) + poly(m + " f2", [a, r, add(r, up), add(a, up)]) +
      poly(m + " f0", [add(a, up), add(l, up), add(b, up), add(r, up)]);
  }
  function gable(p, w, d, h, r, m) {   // двускатная крыша, конёк вдоль правой оси
    var a = add(p, [0, -h]), l = add(a, L, w), m1 = add(add(a, L, w / 2), [0, -r]), m2 = add(m1, R, d);
    return poly(m + " f1", [l, m1, m2, add(l, R, d)]) + poly("wall f1", [a, m1, l]) + poly(m + " f0", [add(a, [1, 2]), add(add(a, R, d), [1, 2]), m2, m1]);
  }
  function pane(p, axis, u, v, w, h, cls) {   // окно или ворота на грани
    var a = add(add(p, axis, u), [0, -v]), b = add(a, axis, w);
    return poly(cls, [a, b, add(b, [0, -h]), add(a, [0, -h])]);
  }
  function tree(x, y, s) { return '<g class="tree" transform="translate(' + x + " " + y + ") scale(" + s + ')"><ellipse class="shade" cx="3" cy="0" rx="11" ry="4"/><path class="tr1" d="M0-40L-10-2Q-5 1 0 1Z"/><path class="tr2" d="M0-40L10-2Q5 1 0 1Z"/></g>'; }
  function peak(x, y, w, h) {
    var a = [x, y - h], l = [x - w, y], r = [x + w * 1.05, y], b = [x + w * .16, y + 4], q = .34;
    function on(p, k) { return [a[0] + (p[0] - a[0]) * k, a[1] + (p[1] - a[1]) * k]; }
    return poly("mt1", [a, l, b]) + poly("mt2", [a, b, r]) +
      poly("sn1", [a, on(l, q), on(l, q * .72).map(function (v, i) { return v + (i ? 16 : 9); }), on(b, q * 1.25)]) +
      poly("sn2", [a, on(b, q * 1.25), on(r, q * .7).map(function (v, i) { return v + (i ? 15 : -7); }), on(r, q * .95)]);
  }
  // гора коробок: до шести — по одной на заказ, дальше растёт всё медленнее
  function pile(x, y, n, s) {
    var k = n <= 6 ? n : Math.min(21, Math.round(6 + Math.log(n / 6) / Math.LN2 * 2.6)), rows = Math.ceil((Math.sqrt(8 * k + 1) - 1) / 2), h = "", i = 0;
    for (var lv = 0; i < k && rows > 0; lv++, rows--) for (var j = 0; j < rows && i < k; j++, i++)
      h += '<g class="bx" style="--i:' + i + '">' + crate([x + (j - (rows - 1) / 2) * 19 * s, y - lv * 13 * s], s) + "</g>";
    return h;
  }
  function crate(p, s) {
    var w = 10 * s, h = 12 * s, a = add(p, [0, -h]);
    return box(p, w, w, h, "crate") + poly("tape", [add(a, L, w * .38), add(a, L, w * .62), add(add(a, L, w * .62), R, w), add(add(a, L, w * .38), R, w)]);
  }
  function truck(hot) {
    return '<g class="truck' + (hot ? " hot" : "") + '"><ellipse class="shade" cx="2" cy="3" rx="30" ry="5"/><rect class="tk1" x="-29" y="-24" width="37" height="22" rx="2"/><rect class="tk3" x="-29" y="-15" width="37" height="4"/>' +
      '<path class="tk2" d="M10-18h10l8 8v8H10Z"/><path class="glass" d="M13-15h6l5 6H13Z"/><circle class="wh" cx="-19" cy="0" r="4.6"/><circle class="wh" cx="-6" cy="0" r="4.6"/><circle class="wh" cx="19" cy="0" r="4.6"/></g>';
  }

  // ---------- места ----------
  var HOUSE = [
    function () {   // рынок: лоток с полосатым навесом
      var p = [6, 0], h = box(p, 62, 46, 34, "wall") + pane(p, L, 8, 8, 46, 18, "glass") + pane(p, R, 10, 0, 16, 24, "door"), a = add(p, [0, -34]);
      for (var i = 0; i < 6; i++) {
        var u = 62 / 6, e1 = add(a, L, u * i), e2 = add(a, L, u * (i + 1));
        h += poly(i % 2 ? "awn2" : "awn1", [add(e1, [-9, 12]), add(e2, [-9, 12]), add(add(e2, R, 46), [0, -14]), add(add(e1, R, 46), [0, -14])]);
      }
      return h + poly("roof f2", [add(a, [-9, 12]), add(a, R, 46), add(add(a, R, 46), [0, -14])]);
    },
    function (on) {   // фабрика: пилообразная крыша и труба
      var p = [-4, 0], w = 58, d = 34, h = "";
      h += '<g transform="translate(-40 -58)">' + box([0, 0], 11, 11, 66, "brick") + (on ? '<g class="smoke"><circle r="7" cy="-80"/><circle r="9" cy="-80"/><circle r="6" cy="-80"/></g>' : "") + "</g>";
      for (var i = 2; i >= 0; i--) {
        var q = add(p, R, d * i), e = add(add(p, R, d * (i + 1)), [0, -34]), a = add(q, [0, -34]), top = add(a, [0, -20]);
        h += box(q, w, d, 34, "wall") + pane(q, R, 9, 10, 15, 13, "glass") +
          poly("roof f0", [top, e, add(e, L, w), add(top, L, w)]) + poly("roof f2", [a, top, e]) + poly("glass", [a, add(a, L, w), add(top, L, w), top]);
      }
      return h + pane(p, L, 12, 0, 26, 24, "door");
    },
    function () {   // склад: ангар, ворота, контейнеры
      var p = [-14, 0], h = box([84, -16], 26, 52, 24, "red") + box([84, -40], 26, 52, 22, "green") + box([96, 4], 24, 46, 22, "steel");
      h += box(p, 78, 74, 36, "wall") + gable(p, 78, 74, 36, 22, "roof") + pane(p, L, 10, 0, 26, 27, "door") + pane(p, L, 44, 0, 26, 27, "door");
      return h + pane(p, R, 12, 14, 12, 11, "glass") + pane(p, R, 32, 14, 12, 11, "glass") + pane(p, R, 52, 14, 12, 11, "glass");
    },
    function () { return ""; },
    function () {   // Бишкек: дома и юрта
      function flat(p, w, d, h, m) {
        var s = box(p, w, d, h, m);
        for (var y = 12; y < h - 10; y += 17) { for (var i = 0; i * 13 + 6 < w - 6; i++) s += pane(p, L, i * 13 + 5, y, 7, 9, "glass"); for (var j = 0; j * 13 + 6 < d - 6; j++) s += pane(p, R, j * 13 + 5, y, 7, 9, "glass"); }
        return s;
      }
      return flat([44, -30], 32, 34, 92, "wall") + flat([88, -14], 28, 32, 62, "red") + box([-8, -20], 34, 40, 34, "wall") + gable([-8, -20], 34, 40, 34, 14, "green") + pane([-8, -20], L, 10, 0, 14, 20, "door") +
        '<g transform="translate(-6 10)"><ellipse class="shade" cx="4" cy="2" rx="38" ry="10"/><path class="yu1" d="M-32-22v20a32 9 0 0 0 64 0v-20Z"/><path class="yu2" d="M6-22v26c14-1 26-4 26-8v-18Z"/>' +
        '<path class="yu3" d="M-34-22C-26-42-12-50 0-50s26 8 34 28a34 9 0 0 1-68 0Z"/><path class="yub" d="M-32-15a32 9 0 0 0 64 0v-6a34 9 0 0 1-64 0Z"/><path class="door" d="M-7 6v-19h14V6Z"/><ellipse class="yub" cx="0" cy="-49" rx="8" ry="2.6"/></g>';
    }
  ];

  function hourIn(tz) { try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(new Date())); } catch (e) { return 12; } }
  function cnWorks() {
    var h = hourIn("Asia/Shanghai"), d = ""; try { d = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", weekday: "short" }).format(new Date()); } catch (e) { /* без дня */ }
    return d !== "Sun" && h >= 9 && h < 18;
  }

  // ---------- мир ----------
  // o: { n: [5 чисел], trucks, one: доля пути 0…1 (одна посылка), id }
  function world(W, o) {
    var k = W.k, s = W.s, tall = W.id === "t", cn = hourIn("Asia/Shanghai"), kg = hourIn("Asia/Bishkek"), move = !still(), id = "rd-p-" + W.id + (o.one != null ? "1" : "");
    function eve(h) { return h < 8 || h >= 18 ? " eve" : ""; }
    var pass = s[3], h = '<rect class="sky" x="-1500" y="-1500" width="4200" height="3400"/>';
    h += '<circle class="sun" cx="' + (tall ? 330 : 700) + '" cy="' + (tall ? 92 : 78) + '" r="' + (tall ? 20 : 30) + '"/>';
    // дальние холмы и земля
    h += tall ? '<path class="hill" d="M-600 150C-100 120 40 150 130 128S300 132 390 116S800 110 1000 130V900H-600Z"/><path class="land" d="M-600 176C-60 172 60 150 200 160S360 150 460 158S900 150 1000 160V1500H-600Z"/>'
      : '<path class="hill" d="M-1500 230C-200 240 40 200 210 214S420 170 560 196S760 214 900 190S1100 214 1260 196S2000 220 2700 210V1200H-1500Z"/><path class="land" d="M-1500 262C-200 260 60 238 260 244S540 262 700 240S1040 228 1300 250S2200 250 2700 250V1900H-1500Z"/>';
    var far = tall ? [[240, 366, 44, 70], [354, 368, 50, 82], [298, 362, 60, 108]] : [[742, 262, 70, 104], [1000, 262, 74, 112], [806, 258, 84, 158], [938, 256, 90, 176], [872, 262, 72, 128]];
    h += far.map(function (m) { return peak(m[0], m[1], m[2], m[3]); }).join("");
    // дорога
    h += '<path class="rd-edge" d="' + W.path + '" stroke-width="' + f(34 * k) + '"/><path class="rd-bed" d="' + W.path + '" stroke-width="' + f(28 * k) + '"/><path class="rd-dash" id="' + id + '" d="' + W.path + '" stroke-width="' + f(2.4 * k) + '"/>';
    if (o.one != null) h += '<path class="rd-done" d="' + W.path + '" stroke-width="' + f(5 * k) + '"/>';
    var trees = tall ? [[30, 172, .6], [180, 184, .55], [214, 196, .5], [20, 262, .7], [44, 272, .55], [368, 330, .5], [214, 356, .6], [230, 362, .5], [366, 536, .7], [30, 482, .8], [54, 492, .6], [100, 474, .65], [120, 482, .5], [18, 300, .5]]
      : [[28, 316, .9], [50, 306, .7], [250, 306, .8], [272, 298, .65], [498, 316, .75], [520, 322, .9], [728, 306, .8], [752, 296, .65], [966, 300, .7], [986, 312, .9], [1188, 300, .8], [330, 392, 1.2], [360, 404, 1], [780, 396, 1.2], [812, 410, .95], [60, 404, 1.1], [1130, 404, 1.15], [560, 408, .9]];
    trees.sort(function (a, b) { return a[1] - b[1]; });
    h += trees.filter(function (q) { return tall || q[1] < 330; }).map(function (q) { return tree(q[0], q[1], q[2]); }).join("");
    HOUSE.forEach(function (fn, i) {
      var p = s[i], on = o.one != null || (o.n && o.n[i]);
      h += '<g class="place p' + i + (on ? "" : " idle") + eve(i < 3 ? cn : kg) + '" transform="translate(' + p[0] + " " + (p[1] - 6 * k) + ") scale(" + k + ')">' + fn(cnWorks()) + "</g>";
    });
    if (o.n) o.n.forEach(function (n, i) { if (i !== 3 && n) h += '<g class="pile">' + pile(s[i][0] - (i === 4 ? -58 : 50) * k, s[i][1] + 14 * k, n, k * 1.05) + "</g>"; });
    // машины: каждая — заказы в пути; едут от склада до Бишкека
    var a = tall ? .43 : .47, b = tall ? .84 : .9;
    for (var i = 0; i < (o.trucks || 0); i++) {
      var from = a + (b - a) * (i + .5) / o.trucks;
      h += '<g class="ride" data-at="' + f(from * 100) / 100 + '" data-a="' + a + '" data-b="' + b + '"' + (move ? ' data-move="1"' : "") + "><g transform=\"scale(" + f(k * 10) / 10 + ')">' + truck() + "</g></g>";
    }
    h += trees.filter(function (q) { return !tall && q[1] >= 330; }).map(function (q) { return tree(q[0], q[1], q[2]); }).join("");
    if (o.one != null) h += '<g class="me" data-one="' + o.one + '">' + (o.drive ? truck(true) : '<circle class="ring" r="20" cy="-10"/>' + '<g transform="scale(1.9)">' + crate([0, 2], 1) + "</g>") + '<g class="pin"><path d="M0-34C-5-43-13-49-13-58a13 13 0 0 1 26 0c0 9-8 15-13 24Z"/><circle cy="-58" r="5"/></g></g>';
    return h;
  }

  // ---------- камера ----------
  function vb(el, w, h, cx, cy, z) {   // окно мира шириной w/z вокруг точки, с пропорциями рамки
    var r = el.clientWidth / Math.max(1, el.clientHeight), vw = w / z, vh = vw / r;
    return [cx - vw / 2, cy - vh / 2, vw, vh];
  }
  function fly(svg, to, ms, tick, done) {
    var from = svg._v || to, t0 = 0;
    cancelAnimationFrame(svg._f || 0);
    function set(v) { svg._v = v; svg.setAttribute("viewBox", v.map(f).join(" ")); if (tick) tick(v); }
    if (still() || !ms) { set(to); if (done) done(); return; }
    svg._f = requestAnimationFrame(function step(now) {
      if (!svg.isConnected) return;
      if (!t0) t0 = now;
      var u = Math.min(1, (now - t0) / ms), e = u < .5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      set(from.map(function (q, i) { return q + (to[i] - q) * e; }));
      if (u < 1) svg._f = requestAnimationFrame(step); else if (done) done();
    });
  }
  // машины едут только пока карту видно
  function drive(svg) {
    var path = svg.querySelector(".rd-dash"), len = path.getTotalLength(), list = [].slice.call(svg.querySelectorAll(".ride")), seen = true, last = 0;
    list.forEach(function (g) { g._p = Number(g.dataset.at); put(g); });
    function put(g) {
      var q = path.getPointAtLength(len * g._p), n = path.getPointAtLength(len * Math.min(1, g._p + .004));
      var a = Number(g.dataset.a), b = Number(g.dataset.b), edge = Math.min(1, (g._p - a) / .03, (b - g._p) / .03);
      g.setAttribute("transform", "translate(" + f(q.x) + " " + f(q.y + 2) + ")" + (n.x < q.x ? " scale(-1 1)" : ""));
      g.style.opacity = Math.max(0, edge);
    }
    if (!list.length || !list[0].dataset.move) return;
    if (window.IntersectionObserver) new IntersectionObserver(function (e) { seen = e[e.length - 1].isIntersecting; }).observe(svg);
    requestAnimationFrame(function step(now) {
      if (!svg.isConnected) return;
      var dt = last ? Math.min(60, now - last) : 0; last = now;
      if (seen && !document.hidden) list.forEach(function (g) { g._p += dt * .0000125; if (g._p >= Number(g.dataset.b)) g._p = Number(g.dataset.a); put(g); });
      requestAnimationFrame(step);
    });
  }

  // ---------- главный экран ----------
  var H = { sel: null, data: null, el: null, W: null, sig: "" }, lastCam = null;
  function home(el, d) {
    H.el = el; H.data = d;
    var W = el.clientWidth && el.clientWidth < 620 ? TALL : WIDE, sig = W.id + d.n.join() + document.documentElement.lang + cnWorks();
    if (H.sel != null && !d.n[H.sel]) H.sel = null;
    if (sig === H.sig && el.querySelector(".rd-svg")) { el.querySelector(".rd-top").innerHTML = d.top; el.querySelector(".hr-note").innerHTML = d.note; shelf(); return; }
    H.sig = sig; H.W = W;
    el.innerHTML = '<div class="rd-scene rd-' + W.id + '" style="aspect-ratio:' + W.w + "/" + W.h + '">' +
        '<svg class="rd-svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false" viewBox="0 ' + (W.y || 0) + " " + W.w + " " + W.h + '">' + world(W, { n: d.n, trucks: Math.min(4, d.n[3]) }) + "</svg>" +
        '<div class="hr-shores rd-top">' + d.top + "</div>" +
        STOPS.map(function (k, i) {
          return '<button type="button" class="rd-stop' + (d.n[i] ? "" : " none") + '" data-rd-stop="' + i + '" aria-pressed="false" aria-label="' + esc(t("hr_s_" + k) + ": " + d.n[i]) + '"><b>' + d.n[i] + "</b><span>" + esc(t("hr_s_" + k)) + "</span></button>";
        }).join("") +
        '<button type="button" class="rd-back hidden" data-rd-back>' + esc(t("rd_whole")) + "</button></div>" +
      '<div class="rd-shelf" aria-live="polite"></div><p class="hr-note">' + d.note + "</p>";
    var svg = el.querySelector(".rd-svg");
    svg._v = null; aim(0); drive(svg); shelf();
  }
  // таблички у мест держатся за мир, пока камера летит
  var TOP = { w: [92, 112, 104, 190, 132], t: [62, 78, 74, 96, 100] };
  function labels(v) {
    if (!H.el) return;
    [].forEach.call(H.el.querySelectorAll(".rd-stop"), function (b, i) {
      var p = H.W.s[i], x = (p[0] + (i === 4 ? 14 * H.W.k : 0) - v[0]) / v[2] * 100, y = (p[1] - TOP[H.W.id][i] - v[1]) / v[3] * 100;
      b.style.left = x.toFixed(2) + "%"; b.style.top = y.toFixed(2) + "%";
      b.classList.toggle("off", H.sel != null && H.sel !== i);
    });
  }
  function aim(ms) {
    var sc = H.el.querySelector(".rd-scene"), svg = H.el.querySelector(".rd-svg"), W = H.W, to = [0, W.y || 0, W.w, W.h];
    if (!sc.clientWidth) { labels(to); return; }
    if (H.sel != null) { var p = W.s[H.sel]; to = vb(sc, W.w, W.h, p[0] + 10, p[1] - (H.sel === 3 ? 60 : 40) * W.k, W.id === "t" ? 1.7 : 2.3); }
    if (W === WIDE) lastCam = to;
    fly(svg, to, ms, labels);
  }
  function select(i) {
    H.sel = H.sel === i ? null : i;
    shelf(true); aim(750);   // сначала полка: на телефоне она меняет высоту карты
  }
  function thumb(o) {
    var ph = o.photos && o.photos[0];
    return ph ? '<img src="' + esc(c.thumbUrl(ph)) + '" alt="" loading="lazy">' : '<svg viewBox="-14 -26 28 30" aria-hidden="true">' + crate([0, 0], 1.15) + "</svg>";
  }
  function shelf(fresh) {
    var el = H.el.querySelector(".rd-shelf"), i = H.sel;
    H.el.querySelector(".rd-back").classList.toggle("hidden", i == null);
    H.el.querySelector(".rd-scene").classList.toggle("near", i != null);
    [].forEach.call(H.el.querySelectorAll(".rd-stop"), function (b, k) { b.setAttribute("aria-pressed", String(k === i)); });
    if (i == null) { el.innerHTML = ""; el.classList.remove("open"); return; }
    var k = STOPS[i], list = H.data.orders(k), row = el.querySelector(".rd-row"), left = row && !fresh ? row.scrollLeft : 0;
    el.innerHTML = '<div class="rd-row' + (fresh ? " fresh" : "") + '">' + list.slice(0, 12).map(function (o, n) {
      var bal = c.num(o.balance_som), eta = U.deadlines ? U.deadlines.etaText(o) : "";
      return '<button type="button" class="rd-parcel" style="--i:' + n + '" data-rd-order="' + esc(o.id) + '"><span class="rd-pic">' + thumb(o) + "</span><span class=\"rd-tx\"><b>" + esc(o.product_ru || o.order_number) + "</b><span>" + esc(o.client_name || o.order_number) + "</span>" +
        (o.client_price != null && bal > 0 ? '<em class="owe">' + esc(t("rd_owe", { s: c.cur(bal, o.client_currency) })) + "</em>" : eta ? "<em>" + esc(t("ca_eta", { d: eta })) + "</em>" : "<em>" + esc(o.order_number) + "</em>") + "</span></button>";
    }).join("") + "</div>" + '<button type="button" class="rd-all" data-hr-status="' + k + '">' + esc(t("rd_all", { n: list.length })) + "</button>";
    el.classList.add("open"); el.firstChild.scrollLeft = left;
  }
  window.addEventListener("resize", function () {
    if (!H.el || !H.el.isConnected || !H.data || H.el.classList.contains("hidden")) return;
    if ((H.el.clientWidth < 620 ? TALL : WIDE) !== H.W && H.el.clientWidth) { H.sig = ""; home(H.el, H.data); } else if (H.sel != null) aim(0);
  });

  // ---------- путь одной посылки ----------
  // место на дороге: статус (или этап из js/tracking.js) → доля длины пути
  var AT = [.142, .333, .52, .7, .868];
  function pos(o) {
    var i = STOPS.indexOf(o.status === "awaiting_payment" ? "new" : o.status === "delivered" ? "arrived" : o.status);
    if (i < 0) return null;
    var at = AT[i];
    if (i === 3) { var tr = U.tracking && U.tracking.transit ? U.tracking.transit(o).p : .5; at = AT[2] + .05 + (AT[4] - AT[2] - .1) * tr; }
    return { i: i, at: at, drive: i === 3 };
  }
  function journeyHtml(o, title) {
    var p = pos(o);
    if (!p) return "";
    return '<div class="rd-journey" data-at="' + p.at.toFixed(4) + '" data-key="' + esc(o.order_number || "") + '"><svg class="rd-svg" preserveAspectRatio="xMidYMid slice" role="img" aria-label="' + esc(t("rd_aria", { s: title || t("status_" + o.status) })) + '" viewBox="0 0 1200 430">' +
      world(WIDE, { one: p.at, drive: p.drive }) + "</svg>" + '<button type="button" class="rd-back" data-rd-whole aria-pressed="false">' + esc(t("rd_whole")) + "</button></div>";
  }
  var shown = {};   // путь уже показан — при перерисовке камера не летит заново
  function mount(root) {
    [].forEach.call((root || document).querySelectorAll(".rd-journey:not(.on)"), function (el) {
      var svg = el.querySelector("svg"), path = svg.querySelector(".rd-dash"), me = svg.querySelector(".me"), len = path.getTotalLength(), at = Number(el.dataset.at);
      el.classList.add("on");
      var q = path.getPointAtLength(len * at), done = svg.querySelector(".rd-done"), key = el.dataset.key + at, again = shown[key];
      shown[key] = 1;
      me.setAttribute("transform", "translate(" + f(q.x) + " " + f(q.y + 4) + ")");
      done.style.strokeDasharray = f(len * at) + " " + f(len);
      el._near = function () { var z = el.clientWidth < 520 ? 3.1 : 1.95; return vb(el, 1200, 430, Math.max(600 / z, Math.min(1200 - 600 / z, q.x + 20)), q.y - 46, z); };
      el._whole = function () { return vb(el, 1200, 430, 600, 236, 1); };
      if (!el.clientWidth) { requestAnimationFrame(function () { if (el.isConnected) start(); }); } else start();
      function start() {
        svg._v = again ? el._near() : lastCam && root && root.id === "detail-body" ? lastCam : el._whole();
        fly(svg, svg._v, 0);
        if (!again) fly(svg, el._near(), 1500);
      }
    });
  }
  document.addEventListener("click", function (e) {
    var q = function (s) { return e.target.closest && e.target.closest(s); }, b;
    if ((b = q("[data-rd-stop]"))) select(Number(b.getAttribute("data-rd-stop")));
    else if (q("[data-rd-back]")) select(H.sel);
    else if ((b = q("[data-rd-order]"))) c.openDetail(b.getAttribute("data-rd-order"));
    else if ((b = q("[data-rd-whole]"))) {
      var el = b.closest(".rd-journey"), whole = b.getAttribute("aria-pressed") !== "true";
      b.setAttribute("aria-pressed", String(whole)); b.textContent = t(whole ? "rd_near" : "rd_whole");
      fly(el.querySelector("svg"), whole ? el._whole() : el._near(), 900);
    }
  });

  U.road = { home: home, journeyHtml: journeyHtml, mount: mount, pos: pos, STOPS: STOPS };
})(window.ULA);
