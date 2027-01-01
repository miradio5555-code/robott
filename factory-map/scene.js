// =====================================================
// «Карта фабрик»: объёмный Китай. Рисует js/gl3.js, картинок со стороны нет.
//
// U.fmapScene(el, o) → { set(d), fly(ll, then), home(), focus(точки), look(ll), mark(id), show(вкл) } или null, если 3D на устройстве нет.
//   home() встаёт над o.zone() — там, где города и фабрики, а не над всей страной: иначе города сжаты у моря и в них не попасть.
//   o: { geo — data/china-3d.json, names: {провинция: подпись}, anchors нет — считаются сами,
//        pick(вид, id) — нажали на провинцию или столбик, lost() — видеокарта отказала }
//   d: { on: {провинция: 1}, cols: [{ id, kind, ll: [широта, долгота], n, size 0…1, hot, title, sub }] }
// Пальцем: тянуть — двигать, двумя — ближе и поворот; мышь: колесо — ближе, правая кнопка — поворот.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, M = G.M, mix = G.mix, PI = Math.PI, sin = Math.sin, cos = Math.cos, K = .3, KX = K * .82, LIM = .42, TAN = Math.tan(.25);
  function X(lng) { return (lng - 104.2) * KX; }
  function Z(lat) { return -(lat - 36.2) * K; }
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function ease(k) { return k * k * (3 - 2 * k); }
  function hash(x, y) { var s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
  function noise(x, y) { var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; }

  // ---------- рельеф: настоящие горы Китая на своих местах (долгота, широта, высота, ширина в градусах по двум осям) ----------
  var HILLS = [[88, 33.2, .5, 10, 4.2], [98, 32, .34, 4, 3.6], [83, 42.4, .5, 6.5, 1], [88.5, 47.6, .3, 3.4, 1.1], [80, 36.2, .3, 4.5, 1.1], [99, 38.6, .34, 4.2, 1], [107.5, 33.9, .24, 4, .6], [100.5, 27.6, .34, 2.6, 2.6], [105, 26.3, .12, 4, 1.8],
    [113.4, 38, .16, 1.1, 2.8], [120.5, 48, .2, 1.7, 4], [127.6, 42.3, .18, 2.2, 1.5], [128.5, 48, .1, 2, 2], [117.2, 26.6, .15, 2, 1.8], [112, 24.9, .1, 4, .7], [110, 30.5, .14, 1.6, 1.8]];
  function high(x, y) {   // долгота, широта → высота над плитой
    var h = 0; HILLS.forEach(function (p) { var a = (x - p[0]) / p[3], b = (y - p[1]) / p[4], r = a * a + b * b; if (r < 5) h += p[2] * Math.exp(-r); });
    var k = clamp(h * 3, 0, 1); return h * (1 - .34 * k) + k * (Math.abs(noise(x * .75, y * .95) * 2 - 1) * .3 + noise(x * 1.9 + 5, y * 2.1) * .13) * clamp(h * 1.5, .1, .8);
  }
  var LOW = [214, 226, 205], MID = [236, 226, 208], ROCK = [205, 188, 174], SNOW = [252, 250, 247], ROSE = [240, 176, 168];
  function paint(h, on) { var c = h < .09 ? mix(LOW, MID, h / .09) : h < .32 ? mix(MID, ROCK, (h - .09) / .23) : mix(ROCK, SNOW, (h - .32) / .2); return on ? mix(c, ROSE, .72) : c; }

  function plate(list, on) {
    var m = new G.Mesh(), B = .16;
    function P(q) { return [X(q[0]), B + q[2], Z(q[1])]; }
    function pt(x, y) { return [x, y, high(x, y)]; }
    function top(q) { var e = .12, dx = (high(q[0] + e, q[1]) - high(q[0] - e, q[1])) / (2 * e * KX), dz = -(high(q[0], q[1] + e) - high(q[0], q[1] - e)) / (2 * e * K); m.v(P(q), G.norm([-dx, 1, -dz]), paint(q[2], on)); }
    function len(a, b) { return Math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * K); }
    function half(a, b) { return pt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); }
    function cut(a, b, c) {   // длинное ребро делится пополам: у соседей ребро общее, щелей не бывает
      var x = len(a, b), y = len(b, c), z = len(c, a), q;
      if (Math.max(x, y, z) <= LIM) { top(a); top(b); top(c); return; }
      if (x >= y && x >= z) { q = half(a, b); cut(a, q, c); cut(q, b, c); } else if (y >= z) { q = half(b, c); cut(a, b, q); cut(a, q, c); } else { q = half(c, a); cut(a, b, q); cut(q, b, c); }
    }
    function edge(a, b) {
      if (len(a, b) > LIM) { var q = half(a, b); edge(a, q); edge(q, b); return; }
      var A = P(a), D = P(b), n = G.norm([D[2] - A[2] === 0 ? 0 : -(D[2] - A[2]), 0, D[0] - A[0]]);
      m.quad([A[0], -.1, A[2]], [D[0], -.1, D[2]], D, A, on ? [178, 42, 48] : [196, 178, 164], 0, n);
      // белая граница: узкая лента внутри контура
      var w = .013, i = [-n[0] * w, .006, -n[2] * w]; m.quad([A[0], A[1] + .006, A[2]], [D[0], D[1] + .006, D[2]], [D[0] + i[0], D[1] + .006, D[2] + i[2]], [A[0] + i[0], A[1] + .006, A[2] + i[2]], [255, 255, 255], 0, [0, 1, 0]);
    }
    list.forEach(function (p) {
      function at(r, i) { return pt(r[i * 2] / 100, r[i * 2 + 1] / 100); }
      var f = p.f || p.r[0]; for (var i = 0; i < p.t.length; i += 3) cut(at(f, p.t[i]), at(f, p.t[i + 1]), at(f, p.t[i + 2]));
      p.r.forEach(function (r) { for (var i = 0, n = r.length / 2; i < n; i++) edge(at(r, i), at(r, (i + 1) % n)); });
    });
    return m;
  }
  function inside(list, x, y) {
    return list.some(function (p) { var c = false; p.r.forEach(function (r) { for (var i = 0, n = r.length, j = n - 2; i < n; j = i, i += 2) { var ay = r[i + 1] / 100, by = r[j + 1] / 100; if (ay > y !== by > y && x < (r[j] - r[i]) / 100 * (y - ay) / (by - ay) + r[i] / 100) c = !c; } }); return c; });
  }
  function middle(list) {   // середина самой большой части: острова подпись не смещают
    var best = null, top = 0; list.forEach(function (p) { var r = p.r[0], s = 0, x = 0, y = 0; for (var i = 0; i < r.length; i += 2) { var j = (i + 2) % r.length, k = r[i] * r[j + 1] - r[j] * r[i + 1]; s += k; x += (r[i] + r[j]) * k; y += (r[i + 1] + r[j + 1]) * k; } if (Math.abs(s) > top) { top = Math.abs(s); best = [y / (3 * s) / 100, x / (3 * s) / 100]; } }); return best;
  }

  U.fmapScene = function (el, o) {
    if (!G.ok()) return null;
    var kit = U.scene3d.kit, still = kit.still, keys = Object.keys(o.geo), P = {}, g = {}, cols = [], hover = null, born = -1, on = true, used = false, fly = null, clock = 0, aim = null, landed = false, sel = null;
    var c = { x: 0, z: .3, d: 0, yaw: 0, pitch: .98 }, to = { x: 0, z: .3, d: 0, yaw: 0, pitch: .98 }, fit = 20, vel = [0, 0];
    keys.forEach(function (k) { P[k] = { ll: middle(o.geo[k]), on: 0, lift: 0 }; });
    var tags = document.createElement("div"); tags.className = "m3-tags";

    // правая часть может быть под панелью: Китай ставим по середине свободного места
    // под строкой поиска карта не видна: опускаем Китай на половину её высоты
    function low() { var h = v.el.clientHeight || 1; return .3 - ((o.top || 0) - 20) / h * fit * TAN / sin(.98); }
    function near() { return Math.min(fit * .26, 5.6); }
    function free() { return Math.max(200, v.el.clientWidth - (o.right ? o.right() : 0)); }
    function base() { var h = v ? v.el.clientHeight : 0, a = h ? free() / h : 1.4; return Math.max(7.75 / (TAN * a) + 2.2, 5.1 / TAN * (h ? h / Math.max(120, h - (o.top || 0) - 34) : 1)); }
    var ROUTE = [[2.9, 5.3], [4.9, 5.3], [6.4, 3.7], [6.9, 1.6], [6.1, .1]], FEET = ROUTE.slice(1).reduce(function (a, p, i) { a.push(a[i] + Math.hypot(p[0] - ROUTE[i][0], p[1] - ROUTE[i][1])); return a; }, [0]);
    function sea(d) { var i = 0; while (i < FEET.length - 2 && FEET[i + 1] < d) i++; var k = (d - FEET[i]) / (FEET[i + 1] - FEET[i]), a = ROUTE[i], b = ROUTE[i + 1]; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, Math.atan2(-(b[1] - a[1]), b[0] - a[0])]; }

    var v = G.view({
      radius: 10,
      build: function (v) {
        keys.forEach(function (k) { P[k].g = v.geo(plate(o.geo[k], 0)); });
        var m = new G.Mesh(); m.cyl(0, -.12, 0, 26, 26, .12, 48, "#A9C9CC", true); g.sea = v.geo(m); m = new G.Mesh(); m.cyl(0, -.12, 0, 26, 26, .12, 48, "#4E6A70", true); g.dusk = v.geo(m);
        m = new G.Mesh(); m.cyl(0, 0, 0, .05, .05, 1, 14, "#C8102E", true); g.bar = v.geo(m);
        m = new G.Mesh(); m.cyl(0, 0, 0, .04, .04, 1, 14, "#E0A94E", true, .5); g.bar2 = v.geo(m);
        m = new G.Mesh(); m.cyl(0, 0, 0, .12, .1, .035, 20, "#FFFFFF", true); g.foot = v.geo(m);
        m = new G.Mesh(); m.ball(0, .05, 0, .085, "#F2C76A", 1, 14); m.c.forEach(function (x, i) { if (i % 4 === 3) m.c[i] = .8; }); g.ball = v.geo(m);
        // маленькая фабрика: корпус, пилообразная крыша, труба, окна (вечером светятся)
        m = new G.Mesh(); m.box(0, 0, 0, .34, .15, .22, "#FBF6F0", .012); m.box(0, 0, 0, .36, .03, .24, "#C8102E", .008);
        [-1, 0, 1].forEach(function (i) { var x = i * .11, w = .055, y = .15, h = .075, z = .11; m.quad([x - w, y, z], [x + w, y, z], [x + w, y + h, z], [x + w, y + h, z], "#FBF6F0", 0, [0, 0, 1]); m.quad([x - w, y, -z], [x + w, y, -z], [x + w, y + h, -z], [x + w, y + h, -z], "#FBF6F0", 0, [0, 0, -1]); m.quad([x - w, y, z], [x + w, y + h, z], [x + w, y + h, -z], [x - w, y, -z], "#C8102E", 0, G.norm([-h, 2 * w, 0])); m.quad([x + w, y, z], [x + w, y + h, z], [x + w, y + h, -z], [x + w, y, -z], "#6F8790", .7, [1, 0, 0]);
          m.box(x, .06, .111, .06, .045, .004, "#6F8790", 0, .9); });
        m.cyl(-.13, .1, -.05, .024, .018, .3, 10, "#8E0E20", true); m.cyl(-.13, .36, -.05, .025, .025, .02, 10, "#FBF6F0", true); g.plant = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, .42, .06, .12, "#8E0E20", .02); ["#F7F2EC", "#C8102E", "#2C9A68", "#F2C76A", "#F7F2EC"].forEach(function (q, i) { m.box(-.13 + i * .062, .06, 0, .054, .04 + (i % 3) * .022, .1, q, .004); }); m.box(.17, .06, 0, .04, .1, .09, "#FFFFFF", .006); g.ship = v.geo(m);
        m = new G.Mesh(); [[0, 0, .2], [.22, -.03, .15], [-.22, -.03, .16], [.05, .06, .15], [.38, -.06, .09]].forEach(function (q) { m.ball(q[0], q[1], .03 * q[0], q[2], "#FFFFFF", .6, 12); }); g.cloud = v.geo(m);
        v.sun = G.norm([-.6, .85, .42]); v.bend = [0, 13, 21];
      },
      frame: function (v, t, dt) {
        clock = t; v.night = kit.night(); if (born < 0) born = t;
        var mv = !still(), age = mv ? t - born : 9, f = base(), k;
        if (Math.abs(f - fit) > .01) { var r = to.d ? to.d / fit : 1; fit = f; to.d = fit * r; if (r > .99) { to.z = low(); if (age < .2) c.z = to.z; } c.d = c.d ? fit * (c.d / (to.d / r)) * r : 0; if (!c.d) c.d = mv ? fit * 1.25 : fit; if (landed && aim) focus(aim); }
        if (!landed && (age > .7 || !mv)) { landed = true; if (aim) { focus(aim); if (!mv) Object.assign(c, to); } }
        if (fly) { fly.k = Math.min(1, fly.k + dt / .55); k = ease(fly.k); ["x", "z", "d", "pitch", "yaw"].forEach(function (q) { c[q] = fly.a[q] + (fly.b[q] - fly.a[q]) * k; }); if (fly.k >= 1) { var done = fly.then; to = fly.b; fly = null; if (done) done(); } }
        else { if (!held && (vel[0] || vel[1])) { pan(vel[0], vel[1]); vel[0] *= Math.pow(.02, dt); vel[1] *= Math.pow(.02, dt); if (Math.hypot(vel[0], vel[1]) < .2) vel = [0, 0]; } k = mv ? 1 - Math.pow(.0009, dt) : 1; ["x", "z", "d", "pitch", "yaw"].forEach(function (q) { c[q] += (to[q] - c[q]) * k; }); }
        var sway = mv && !used ? sin(t * .35) * .06 : 0; o.sway = (o.sway || 0) + (sway - (o.sway || 0)) * .05;
        var yaw = c.yaw + o.sway, d = c.d || fit; v.fov = .5; var off = (v.el.clientWidth - free()) / 2 * 2 * d * TAN / (v.el.clientHeight || 1), ox = c.x + cos(yaw) * off, oz = c.z - sin(yaw) * off; v.to = [ox, .1, oz]; v.eye = [ox + sin(yaw) * cos(c.pitch) * d, .1 + sin(c.pitch) * d, oz + cos(yaw) * cos(c.pitch) * d];
        var busy = age < 1.6 || fly || vel[0] || vel[1] || Math.abs(to.d - c.d) > .01 || Math.abs(to.x - c.x) + Math.abs(to.z - c.z) > .004;
        var list = [{ g: v.night ? g.dusk : g.sea, m: M.move(0, 0, 0), mode: 2 }];
        keys.forEach(function (q) {
          var p = P[q], up = hover === q ? .13 : 0, a = clamp(age * 2.4 - (p.ll[1] - 74) / 70, 0, 1), y = -(1 - ease(a)) * 1.1; p.lift = mv ? p.lift + (up - p.lift) * (1 - Math.pow(.0004, dt)) : up; if (Math.abs(up - p.lift) > .003) busy = true;
          p.y = y + p.lift; list.push({ g: p.g, m: M.move(0, p.y, 0) });
        });
        cols.forEach(function (q, i) {
          if (age < .65 + i * .03) return; q.h += (q.to - q.h) * (mv ? 1 - Math.pow(.003, dt) : 1); if (Math.abs(q.to - q.h) > .004) busy = true;
          var z = clamp(d * TAN * 2 / (v.el.clientHeight || 1) * 104, .3, 1.9) * (sel === q.id ? 1.3 : 1), y = .16 + q.g + (P[q.prov] ? P[q.prov].lift : 0), h = Math.max(.02, q.h), W = M.move(q.x, y, q.z); q.y = y + h * z + (q.n ? .34 * z : .1);
          list.push({ g: g.foot, m: M.mul(W, M.size(z)) }); list.push({ g: q.n ? g.bar : g.bar2, m: M.mul(W, M.size(z, h * z, z)) });
          list.push(q.n ? { g: g.plant, m: M.all(W, M.move(0, h * z, 0), M.ry(-.35 - o.sway), M.size((.85 + q.size * .35) * z)) } : { g: g.ball, m: M.all(W, M.move(0, h * z, 0), M.size(z)) });
        });
        if (age > 1) { var L = FEET[FEET.length - 1]; [0, .37, .72].forEach(function (s, i) { var w = (s + (mv ? t * .012 : 0)) % 1, p = sea((i % 2 ? 1 - w : w) * L), e = Math.min(w, 1 - w) * 14; list.push({ g: g.ship, m: M.all(M.move(p[0], mv ? sin(t * 1.3 + i) * .008 : 0, p[1]), M.ry(p[2] + (i % 2 ? PI : 0)), M.size(clamp(e, 0, 1))) }); });
          [[-5.2, 1.5, -2.4], [-1.2, 1.7, -4.4], [5.6, 1.4, -4.6]].forEach(function (q, i) { list.push({ g: g.cloud, m: M.all(M.move(q[0] + (mv ? sin(t * .05 + i * 2) * .9 : 0), q[1], q[2]), M.size(1.15 - i * .12)) }); }); }
        v.live = on && mv && !v.weak; v.busy = on && !!busy; return list;
      },
      after: function () { place(); },
      lost: function () { if (o.lost) o.lost(); }
    });
    if (!v) return null;
    el.appendChild(v.el); el.appendChild(tags);

    // ---------- подписи: важные первыми; налезающие прячутся, пока не приблизят ----------
    var list = [];
    function px(p) { var m = v.vp, w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [((m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12]) / w * .5 + .5) * v.el.clientWidth, (.5 - (m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13]) / w * .5) * v.el.clientHeight]; }
    function make(cls, a, b, n, kind, id, label) {
      var e = document.createElement("button"); e.type = "button"; e.className = "m3-tag " + cls; e.setAttribute("aria-label", label || a);
      var s = document.createElement("b"); s.textContent = a; e.appendChild(s); if (b) { s = document.createElement("small"); s.textContent = b; e.appendChild(s); } if (n) { s = document.createElement("em"); s.textContent = n; e.appendChild(s); }
      e.onclick = function () { used = true; o.pick(kind, id); }; tags.appendChild(e); return e;
    }
    function names() {
      tags.textContent = ""; list = []; var busyProv = {}; cols.forEach(function (q) { busyProv[q.prov] = 1; });
      cols.forEach(function (q) { list.push({ e: make(q.n ? "hot" : "", q.title, q.sub, q.n, q.kind, q.id, [q.title, q.sub, q.n].filter(Boolean).join(", ")), col: q }); });
      keys.forEach(function (k) { if (!busyProv[k]) list.push({ e: make("prov", o.names[k] || k, "", 0, "province", k), k: k, at: [X(P[k].ll[1]), .2 + high(P[k].ll[1], P[k].ll[0]), Z(P[k].ll[0])] }); });
      list.forEach(function (q) { q.w = q.e.offsetWidth; q.hh = q.e.offsetHeight; }); paintSel();
    }
    function paintSel() { list.forEach(function (q) { q.e.classList.toggle('sel', !!q.col && q.col.id === sel); }); list.sort(function (a, b) { return (b.col && b.col.id === sel ? 1 : 0) - (a.col && a.col.id === sel ? 1 : 0); }); }
    function place() {
      if (!list.length) return; var W = free(), H = v.el.clientHeight, got = [], tool = o.tools ? o.tools() : null, show = still() || clock - born > .95;
      list.forEach(function (q) {
        var a = px(q.col ? [q.col.x, q.col.y || .3, q.col.z] : q.at), w = q.w / 2 + 3, h = q.hh / 2 + 2, x = 0, y = 0;
        // подпись над столбиком; занято — справа, слева или под ним
        var ok = show && (q.col ? [[0, -h - 1], [w + 14, 4], [-w - 14, 4], [0, h + 16], [w + 10, -h], [-w - 10, -h], [w + 10, h + 12], [-w - 10, h + 12]] : [[0, 0]]).some(function (s) {
          x = Math.round(a[0] + s[0]); y = Math.round(a[1] + s[1]);
          return x > w - 6 && x < W - w + 6 && y > h + (o.top || 0) && y < H - h && !(tool && x + w > tool[0] && x - w < tool[1] && y + h > tool[2] && y - h < tool[3]) && !got.some(function (b) { return Math.abs(b[0] - x) < b[2] + w && Math.abs(b[1] - y) < b[3] + h; });
        });
        if (ok && !q.col && W < 620 && cols.length > 2) ok = false;   // на телефоне хватает городов
        if (ok) got.push([x, y, w, h]); if (ok !== q.ok) { q.ok = ok; q.e.classList.toggle("off", !ok); q.e.tabIndex = ok ? 0 : -1; }
        if (ok && (q.x !== x || q.y !== y)) { q.x = x; q.y = y; q.e.style.transform = "translate(" + x + "px," + y + "px) translate(-50%,-50%)"; }
      });
    }

    // камера встаёт над этими местами: они помещаются между строкой поиска и нижней лентой
    function focus(pts, dist) {
      if (!pts.length) return; aim = pts; if (!landed) { v.wake(); return; }
      var H = v.el.clientHeight || 1, W = free(), T = o.top || 0, B = o.bottom ? o.bottom() : 0, side = W < 560 ? 52 : 128, k, n = { x: X(pts[0][1]), z: Z(pts[0][0]), d: dist || fit * .5 };
      // подбираем так, чтобы на экране поместились все точки с местом для подписей
      for (var step = 0; step < 14; step++) {
        var pitch = .98 - (1 - n.d / fit) * .12, sp = sin(pitch), cp = cos(pitch), l = 1e9, r = -1e9, t = 1e9, b = -1e9, m = 2 * n.d * TAN / H;
        pts.forEach(function (p) { var x = X(p[1]) - n.x, z = Z(p[0]) - n.z, far = n.d - z * cp, sx = W / 2 + x / (far * TAN) * H / 2, sy = H / 2 + z * sp / (far * TAN) * H / 2; l = Math.min(l, sx); r = Math.max(r, sx); t = Math.min(t, sy); b = Math.max(b, sy); });
        n.x += ((l + r) / 2 - W / 2) * m; n.z += ((t + b) / 2 - (T + 62 + H - B - 18) / 2) * m / sp;
        if (!dist) { k = Math.max((r - l) / Math.max(80, W - side * 2), (b - t) / Math.max(80, H - T - B - 80)); n.d = clamp(n.d * (k || .01), near(), fit); }
      }
      to.d = n.d; to.x = n.x; to.z = n.z; to.yaw = 0; to.pitch = .98 - (1 - to.d / fit) * .12; v.wake();
    }

    // ---------- палец, мышь, колесо ----------
    var F = {}, held = false, moved = 0, gap = 0, turn = 0, mark = 0;
    function ground(x, y) {   // точка экрана → точка на земле
      var W = v.el.clientWidth, H = v.el.clientHeight, f = G.norm([v.to[0] - v.eye[0], v.to[1] - v.eye[1], v.to[2] - v.eye[2]]), r = G.norm([-f[2], 0, f[0]]), u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      var a = (x / W * 2 - 1) * TAN * v.asp, b = (1 - y / H * 2) * TAN, q = [0, 1, 2].map(function (i) { return f[i] + r[i] * a + u[i] * b; }), k = (.24 - v.eye[1]) / q[1]; return k > 0 ? [v.eye[0] + q[0] * k, v.eye[2] + q[2] * k] : null;
    }
    function who(x, y) {
      var best = null, r = 34; cols.forEach(function (q) { if (!q.y) return; var a = px([q.x, q.y, q.z]), b = px([q.x, .2 + q.g, q.z]), k = clamp((y - a[1]) / ((b[1] - a[1]) || 1), 0, 1), d = Math.hypot(a[0] + (b[0] - a[0]) * k - x, a[1] + (b[1] - a[1]) * k - y); if (d < r) { r = d; best = [q.kind, q.id]; } }); if (best) return best;
      r = 96; cols.forEach(function (q) { var a = px([q.x, .2 + q.g, q.z]), d = Math.hypot(a[0] - x, a[1] - y); if (d < r) { r = d; best = [q.kind, q.id]; } }); if (best && ground(x, y)) return best;
      var p = ground(x, y); if (!p) return null; var lng = p[0] / KX + 104.2, lat = 36.2 - p[1] / K, k = keys.filter(function (q) { return inside(o.geo[q], lng, lat); }); return k.length ? ["province", k[k.length - 1]] : null;
    }
    function bound() { var z = 1 - to.d / fit; to.x = clamp(to.x, -7 * z - .4, 7 * z + .4); to.z = clamp(to.z, low() - 5.4 * z - .4, .3 + 5.4 * z + .4); }
    function pan(dx, dy) { aim = null; var s = 2 * to.d * TAN / v.el.clientHeight, a = c.yaw; dx *= s; dy *= s / Math.max(.5, sin(c.pitch)); to.x -= dx * cos(a) + dy * sin(a); to.z -= -dx * sin(a) + dy * cos(a); bound(); }
    function zoom(k, x, y) {
      used = true; var was = to.d, p = x == null ? null : ground(x, y); aim = null; to.d = clamp(to.d * k, near(), fit);
      if (p && k < 1) { var q = 1 - to.d / was; to.x += (p[0] - to.x) * q; to.z += (p[1] - to.z) * q; } bound(); to.pitch = .98 - (1 - to.d / fit) * .16; v.wake();
      if (k < 1 && was <= near() * 1.01 && Date.now() - mark > 900) { mark = Date.now(); var h = who(free() / 2, v.el.clientHeight / 2); if (h) o.pick(h[0], h[1]); }   // приблизили до упора — открываем улицы
    }
    var cv = v.el; cv.style.touchAction = "none";
    function xy(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function hov(k) { if (hover === k) return; hover = k; cv.style.cursor = k ? "pointer" : "grab"; v.wake(); }
    cv.addEventListener("pointerdown", function (e) { if (fly) return; F[e.pointerId] = [e.clientX, e.clientY, e.button === 2 || e.shiftKey]; if (Object.keys(F).length === 1) moved = 0; else moved = 99; gap = 0; held = true; vel = [0, 0]; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* старый браузер */ } });
    cv.addEventListener("pointermove", function (e) {
      var a = F[e.pointerId], q = xy(e); if (!a) { if (e.pointerType === "mouse" && on) { var h = who(q[0], q[1]); hov(h ? (h[0] === "province" ? h[1] : (cols.filter(function (z) { return z.id === h[1]; })[0] || {}).prov) : null); } return; }
      var dx = e.clientX - a[0], dy = e.clientY - a[1], ids = Object.keys(F); a[0] = e.clientX; a[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy); if (moved > 6) used = true;
      if (ids.length > 1) { var A = F[ids[0]], B = F[ids[1]], d = Math.hypot(A[0] - B[0], A[1] - B[1]), w = Math.atan2(A[1] - B[1], A[0] - B[0]); if (gap) { zoom(gap / d); var s = w - turn; if (Math.abs(s) < 1) to.yaw = clamp(to.yaw + s, -.9, .9); } gap = d; turn = w; return; }
      if (a[2]) { to.yaw = clamp(to.yaw - dx * .006, -.9, .9); to.pitch = clamp(to.pitch + dy * .004, .5, 1.35); } else if (moved > 6) { pan(dx, dy); vel = [dx * .55, dy * .55]; }
      v.wake();
    });
    function up(e) { if (!F[e.pointerId]) return; delete F[e.pointerId]; gap = 0; if (Object.keys(F).length) return; held = false; if (e.type === "pointerup" && moved < 8 && e.button !== 2) { var q = xy(e), h = who(q[0], q[1]); if (h) { used = true; o.pick(h[0], h[1]); } } if (still()) vel = [0, 0]; v.wake(); }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up); cv.addEventListener("pointerleave", function () { hov(null); });
    cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    el.addEventListener("wheel", function (e) { e.preventDefault(); var q = xy(e); zoom(Math.exp(clamp(e.deltaY, -80, 80) * .0035), q[0], q[1]); }, { passive: false });

    return {
      view: v, tags: tags, cam: function () { return { d: to.d / fit, x: to.x, z: to.z }; }, zoom: zoom, who: who,
      set: function (d) {
        keys.forEach(function (k) { var s = d.on[k] ? 1 : 0; if (s === P[k].on) return; P[k].on = s; v.free(P[k].g); P[k].g = v.geo(plate(o.geo[k], s)); });
        var old = {}; cols.forEach(function (q) { old[q.kind + q.id] = q.h; });
        cols = d.cols.map(function (q) { q.x = X(q.ll[1]); q.z = Z(q.ll[0]); q.g = high(q.ll[1], q.ll[0]); q.to = .16 + q.size * .75; q.h = old[q.kind + q.id] || 0; if (!q.prov) q.prov = keys.filter(function (k) { return inside(o.geo[k], q.ll[1], q.ll[0]); })[0]; return q; });
        names(); v.wake();
      },
      // к выбранному месту: камера ныряет, дальше показывают карту улиц
      fly: function (ll, then) { if (still() || !on) { if (then) then(); return; } hov(null); vel = [0, 0]; fly = { k: 0, a: Object.assign({}, c), b: { x: X(ll[1]), z: Z(ll[0]), d: near() * .8, yaw: 0, pitch: 1.2 }, then: then }; v.wake(); },
      // показать только эти места (найденные города): камера встаёт над ними
      focus: focus,
      // показать один город, не меняя приближения: листают ленту городов
      look: function (ll) { if (fly) return; used = true; landed = true; focus([ll], Math.min(to.d, near() * 2.1)); aim = null; },
      mark: function (id) { if (sel === id) return; sel = id; paintSel(); v.wake(); },
      home: function () { fly = null; vel = [0, 0]; var z = o.zone ? o.zone() : []; if (z.length) { focus(z); return; } aim = null; to = { x: 0, z: low(), d: fit, yaw: 0, pitch: .98 }; v.wake(); },
      show: function (s) { on = s; if (s) v.wake(); }, top: function (h) { o.top = h; }, wake: v.wake
    };
  };
})(window.ULA);
