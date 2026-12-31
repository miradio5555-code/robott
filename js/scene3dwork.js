// =====================================================
// ULA FACTORY — 3D-сцены для работы: стеллаж пункта выдачи и зал склада в Китае. Рисует js/gl3.js, основа — js/scene3d.js.
//
// rack — стеллаж: { cells, row, name, boxes: { ячейка: { n, cls: ok|mid|old } }, need: { ячейка: 1 }, done: { ячейка: 1 }, pick(n), label }.
//        fly: { n, key } — новая посылка: коробка перелетает в ячейку n (один раз на key).
//        Нужная ячейка горит, камера подъезжает к ней. Не больше 8 рядов: длиннее — вызывающий показывает обычную таблицу.
// hub  — ворота по городам: { bays: [{ id, name, n }], label }; hit(id) — коробка едет по ленте и прыгает к своему городу.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, K = U.scene3d.kit, M = G.M, mix = G.mix, sin = Math.sin, cos = Math.cos;
  var RED = "#C8102E", DRED = "#8E0E20", WHITE = "#F7F2EC", DARK = "#3A3234", GREEN = "#2C9A68", AMBER = "#E0A030", CARD = "#C99A63";
  function el(cls, role) { var b = document.createElement("div"); b.className = "w3 " + cls; b.setAttribute("role", role); return b; }
  function font(w, px) { return w + " " + px + "px Geologica, system-ui, sans-serif"; }
  function fonts(fn) { if (document.fonts && document.fonts.load) document.fonts.load(font(800, 40)).then(fn, function () { /* останется системный шрифт */ }); }
  function theme(v) { new MutationObserver(function () { v.wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); }
  function put(b, v, p, up) { var q = v.spot(p), h = (b._w = b._w || b.offsetWidth) / 2 + 4; b.style.transform = "translate(" + K.clamp(q[0], h, v.el.clientWidth - h).toFixed(1) + "px," + K.clamp(q[1], up, v.el.clientHeight - 6).toFixed(1) + "px) translate(-50%,-100%)"; }
  function carton(m, x, y, z, s, tape, body) { m.box(x, y, z, s, s * .8, s, body || CARD, .014); m.box(x, y + .001, z, s * .24, s * .803, s * 1.008, tape, .004); }
  K.el = el; K.font = font; K.fonts = fonts; K.theme = theme; K.put = put; K.carton = carton;   // нужны и js/scene3dload.js, js/scene3dview.js

  // =====================================================
  // СТЕЛЛАЖ
  // =====================================================
  var CH = .95, UP = .22;
  function makeRack() {
    var s = { yaw: -.22, pitch: .2, min: .02, max: .75, look: [0, 1, 0], w: 0 }, box = el("w3-rack", "img"), D = null, g = {}, T = null, R = { key: "" }, tags = document.createElement("div"), pull = 0, fly = null;
    var v = G.view({ radius: 8, build: function (v) {
        var m = new G.Mesh(); m.quad([-9, 0, -5], [-9, 0, 5], [9, 0, 5], [9, 0, -5], "#FFFFFF", 0, [0, 1, 0]); g.floor = v.geo(m, [-1, -1, -1, 1, 1, 1, -1, -1, 1, 1, 1, -1]);
        m = new G.Mesh(); m.box(0, 0, 0, .94, CH - .1, .012, RED, 0); g.on = v.geo(m); m = new G.Mesh(); m.box(0, 0, 0, .94, CH - .1, .012, GREEN, 0); g.off = v.geo(m);
        m = new G.Mesh(); [[0, 0, .98, .05], [0, CH - .08, .98, .05]].forEach(function (q) { m.box(0, q[1], 0, q[2], q[3], .06, RED, .012, .9); }); [-.47, .47].forEach(function (x) { m.box(x, 0, 0, .05, CH - .03, .06, RED, .012, .9); }); g.frame = v.geo(m);
        g.hot = [1, 2, 3, 4].map(function (n) { var m = new G.Mesh(); pile(m, 0, 0, 0, n, RED, "#D9A468"); return v.geo(m); });
        g.one = g.hot[0]; v.sun = G.norm([-.3, .36, .95]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), k = mv ? 1 - Math.pow(.012, dt) : 1, list = [], W = R.cols, H = R.rows * CH + UP + .55, keys = R.need, tw = W + .9, th = H, to = [0, H / 2 - .1, 0];
        v.night = K.night(); s.turn(dt); s.yaw = K.clamp(s.yaw, -.8, .8); pull += ((keys.length ? 1 : 0) - pull) * k;
        if (keys.length) {
          var c = keys.map(at), lo = Math.min.apply(0, c.map(function (q) { return q[0]; })), hi = Math.max.apply(0, c.map(function (q) { return q[0]; })), a = Math.min.apply(0, c.map(function (q) { return q[1]; })), b = Math.max.apply(0, c.map(function (q) { return q[1]; }));
          tw = Math.min(tw, Math.max(4.6, hi - lo + 3)); th = Math.min(th, b - a + 2.5); to = [K.clamp((lo + hi) / 2, -(W + .9 - tw) / 2, (W + .9 - tw) / 2), K.clamp((a + b) / 2 + .35, th / 2 - .1, Math.max(th / 2 - .1, H - th / 2)), 0];
        }
        v.fov = .5; var dist = Math.max(tw / (.51 * v.asp), th / .47) + 1.3; if (!s.w) { s.w = dist; s.look = to.slice(); }
        s.w += (dist - s.w) * k; for (var i = 0; i < 3; i++) s.look[i] += (to[i] - s.look[i]) * k;
        v.live = mv && keys.length > 0 && !v.weak; v.busy = Math.abs(dist - s.w) + Math.abs(to[0] - s.look[0]) + Math.abs(to[1] - s.look[1]) > .01 || s.vy !== 0;
        v.to = s.look; v.eye = [v.to[0] + sin(s.yaw) * cos(s.pitch) * s.w, v.to[1] + sin(s.pitch) * s.w, cos(s.yaw) * cos(s.pitch) * s.w];
        list.push({ g: R.body }, { g: R.lips, mode: 1, tex: T }); if (R.load) list.push({ g: R.load });
        R.done.forEach(function (n) { var p = at(n); list.push({ g: g.off, m: M.move(p[0], p[1], -.38) }); });
        keys.forEach(function (n) {
          var p = at(n), w = mv ? .5 + .5 * sin(t * 4.2) : 1, q = D.boxes[n], hop = mv ? Math.abs(sin(t * 4.2)) * .03 : 0;
          var cnt = Math.max(1, q && q.n || 1), here = fly && fly.n === n;
          if (here) {   // коробка от сканера летит по дуге и встаёт на место
            if (fly.t0 == null) fly.t0 = t + .45;   // камера успевает подъехать
            var u = mv ? (t - fly.t0) / 1.15 : 1;
            if (u >= 1) fly = here = null; else { var e = u < 0 ? 0 : u * u * (3 - 2 * u); list.push({ g: g.one, m: M.all(M.move(p[0] + (1 - e) * 1.5, p[1] - (1 - e) * .5 + sin(e * Math.PI) * .75, .3 + (1 - e) * 2.3), M.ry((1 - e) * 2.4), M.rz((1 - e) * .3)) }); cnt--; v.busy = true; }
          }
          list.push({ g: g.on, m: M.move(p[0], p[1], -.38) }); if (cnt) list.push({ g: g.hot[Math.min(4, cnt) - 1], m: M.move(p[0], p[1] + hop, .3 * pull) }); list.push( { g: g.frame, m: M.all(M.move(p[0], p[1] + CH / 2, .42), M.size(1 + w * .06), M.move(0, -CH / 2, 0)), noShadow: true });
        });
        list.push({ g: g.floor, mode: 3, m: M.move(0, .002, 0) });
        return list;
      },
      after: function (v) { [].forEach.call(tags.children, function (b) { var p = at(b._n); put(b, v, [p[0], p[1] - .3, .45], 34); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function pile(m, x, y, z, n, tape, body) {
      if (n === 1) carton(m, x, y, z, .56, tape, body);
      else for (var i = 0; i < Math.min(4, n); i++) carton(m, x + (n === 3 && i === 2 ? 0 : i % 2 ? .22 : -.22), y + (i > 1 ? .33 : 0), z + (K.hash(i, n) - .5) * .06, .41, tape, body);
    }
    function at(n) { var r = Math.floor((n - 1) / R.cols), c = (n - 1) % R.cols; return [c - (R.cols - 1) / 2, UP + (R.rows - 1 - r) * CH, 0]; }   // первый ряд — верхний, как в таблице
    function art() {
      var H = R.lh, W = 2048, cv = document.createElement("canvas"), x = cv.getContext("2d"), cw = W / R.cols, i;
      cv.width = W; cv.height = H * R.rows + 150; x.textAlign = "center"; x.textBaseline = "middle"; x.fillStyle = "#FFFDF9"; x.fillRect(0, 0, W, cv.height);
      for (i = 0; i < R.top; i++) { var y = Math.floor(i / R.cols) * H, cx = (i % R.cols + .5) * cw; x.fillStyle = i % 2 ? "#FFFDF9" : "#F6ECE5"; x.fillRect(cx - cw / 2, y, cw + 1, H); x.fillStyle = "#221B1C"; x.font = font(800, Math.round(H * .84)); x.fillText(String(i + 1), cx, y + H / 2 + 2); }
      x.fillStyle = RED; x.fillRect(0, H * R.rows, W, 150); x.fillStyle = "#FFFFFF"; x.font = font(700, 84); x.fillText(K.fit(x, R.name || "ULA", Math.min(R.cols, 5.6) * 326 * .92), W / 2, H * R.rows + 80);
      return cv;
    }
    function build() {   // каркас: меняется, только когда у пункта другие ряды или название
      var m = new G.Mesh(), W = R.cols, H = UP + R.rows * CH, i; v.free(R.body); v.free(R.lips);
      m.box(0, UP - .02, -.41, W, H - UP, .02, "#EFE3DA", 0);
      for (i = 0; i <= W; i += W > 6 ? Math.ceil(W / 3) : W) [.37, -.37].forEach(function (z) { m.box(Math.min(i, W) - W / 2 + (i ? i >= W ? .04 : 0 : -.04), 0, z, .08, H + .06, .08, RED, .012); });
      if ((W > 6 ? W % Math.ceil(W / 3) : 0)) [.37, -.37].forEach(function (z) { m.box(W / 2 + .04, 0, z, .08, H + .06, .08, RED, .012); });
      for (i = 0; i <= R.rows; i++) m.box(0, UP + i * CH - .06, 0, W + .06, .055, .84, i === R.rows ? "#E9DCCB" : "#D9BE97", .01);
      m.box(0, H + .02, .3, Math.min(W, 5.6) + .12, .5, .08, DRED, .02);
      // тележка с коробками рядом: пол и масштаб
      m.at(M.all(M.move(W / 2 + .95, 0, .55), M.ry(-.4)), function () { m.box(0, .12, 0, .9, .05, .62, DARK, .015); [[-.35, .24], [.35, .24], [-.35, -.24], [.35, -.24]].forEach(function (q) { m.ball(q[0], .07, q[1], .07, "#2A2426", 1, 10); }); m.box(-.44, .15, 0, .04, .85, .5, RED, .012); carton(m, .02, .17, 0, .5, GREEN); carton(m, .05, .57, .02, .34, AMBER); });
      R.body = v.geo(m);
      var L = new G.Mesh(), uv = [], TH = R.lh * R.rows + 150;
      function pic(x0, x1, y0, y1, z, u0, u1, a, b) { L.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], "#FFFFFF", 0, [0, 0, 1]); uv.push(u0, 1 - b, u1, 1 - b, u1, 1 - a, u0, 1 - b, u1, 1 - a, u0, 1 - a); }
      for (i = 0; i < R.rows; i++) { var y = UP + (R.rows - 1 - i) * CH; pic(-W / 2, W / 2, y - .2, y + .03, .432, 0, 1, i * R.lh / TH, (i + 1) * R.lh / TH); }
      var hw = Math.min(W, 5.6) / 2; pic(-hw, hw, H + .04, H + .5, .343, .5 - hw * .159, .5 + hw * .159, R.lh * R.rows / TH, 1);
      R.lips = v.geo(L, uv); T = v.tex(art(), T);
      var key = R.key; fonts(function () { if (R.key === key) { v.tex(art(), T); v.wake(); } });
    }
    s.wake = v.wake; K.spin(v.el, s); theme(v);
    s.tap = function (x, y) {
      var best = null, d = 1e9;
      for (var n = 1; n <= R.top; n++) { var p = at(n), q = v.spot([p[0], p[1] + CH * .4, .3]), r = Math.hypot(q[0] - x, q[1] - y); if (r < d) { d = r; best = n; } }
      if (best && d < 60 && D.boxes[best] && D.pick) D.pick(best);
    };
    tags.className = "w3-tags"; tags.setAttribute("aria-hidden", "true"); box.appendChild(v.el); box.appendChild(tags);
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var keys = Object.keys(d.need || {}).map(Number), done = Object.keys(d.done || {}).map(Number).filter(function (n) { return keys.indexOf(n) < 0; });
        var top = Math.max.apply(0, [d.cells || 40].concat(Object.keys(d.boxes).map(Number), keys, done)), cols = Math.max(1, d.row || 10), rows = Math.ceil(top / cols), key = [cols, rows, top, d.name].join("|");
        if (rows > 8 || cols > 20) throw new Error("стеллаж слишком большой для 3D");
        D = { boxes: d.boxes, pick: d.pick, back: fail }; box.setAttribute("aria-label", d.label || "");
        if (key !== R.key) { R.key = key; R.cols = cols; R.lh = Math.max(24, Math.round(2048 / cols * .23)); R.rows = rows; R.top = top; R.name = d.name; build(); s.w = 0; box.style.aspectRatio = (cols + .9) + "/" + (rows * CH + 1.1); }
        if (d.fly && d.fly.key !== R.flew) { R.flew = d.fly.key; fly = keys.indexOf(d.fly.n) >= 0 ? { n: d.fly.n } : null; }
        R.need = keys; R.done = done;
        var m = new G.Mesh(), dim = keys.length > 0;
        Object.keys(d.boxes).forEach(function (n) { var b = d.boxes[n], p; if (!b.n || keys.indexOf(+n) >= 0) return; p = at(+n); var c = { mid: AMBER, old: RED }[b.cls] || GREEN; pile(m, p[0], p[1], p[2], b.n, dim ? "#E3D8CC" : c, dim ? "#DCCBB6" : CARD); });
        v.free(R.load); R.load = m.p.length ? v.geo(m) : null;
        tags.textContent = ""; keys.forEach(function (n) { var b = document.createElement("span"), x = document.createElement("b"); b.className = "rd-stop w3-cell"; b._n = n; x.textContent = n; b.appendChild(x); tags.appendChild(b); });
        v.wake();
      }
    };
  }

  // =====================================================
  // ЗАЛ СКЛАДА В КИТАЕ
  // =====================================================
  var BW = 2.15, BELT = 1.75, PILE = 27;
  function makeHub() {
    var s = { yaw: -.16, pitch: .46, min: .2, max: 1 }, box = el("w3-hub", "group"), D = null, g = {}, piles = {}, fly = [], away = [], glow = {}, tags = document.createElement("div"), N = 0, now = 0;
    var v = G.view({ radius: 9, build: function (v) {
        var m = new G.Mesh(); m.quad([-11, 0, -7], [-11, 0, 7], [11, 0, 7], [11, 0, -7], "#FFFFFF", 0, [0, 1, 0]); g.floor = v.geo(m, [-1, -1, -1, 1, 1, 1, -1, -1, 1, 1, 1, -1]);
        m = new G.Mesh(); carton(m, 0, 0, 0, .5, RED); g.box = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, .05, .012, .74, "#6B5F61", 0); g.bar = v.geo(m);
        m = new G.Mesh(); zone(m, RED, .9); g.zone = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, 1.36, .05, 1.36, "#B98F5E", .012); [-.5, 0, .5].forEach(function (x) { m.box(x, -.1, 0, .14, .1, 1.3, "#9C7547", .008); }); g.pallet = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, 1.44, 1.6, .05, "#D8D0C8", .01); for (var i = 1; i < 6; i++) m.box(0, i * .27, .02, 1.4, .02, .03, "#BDB3AA", 0); g.door = v.geo(m);
        v.sun = G.norm([-.5, .85, .55]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), list = [], i; now = t; v.night = K.night(); s.turn(dt); s.yaw = K.clamp(s.yaw, -.9, .9);
        fly = fly.filter(function (f) { if (f.t0 == null) f.t0 = t; return t - f.t0 < f.T; }); away = away.filter(function (f) { if (f.t0 == null) f.t0 = t; return t - f.t0 < 1.7; });
        v.live = mv && !v.weak; v.busy = fly.length > 0 || away.length > 0 || s.vy !== 0;
        var W = N * BW, a = s.yaw + (mv && !s.used ? sin(t * .25) * .07 : 0), p = s.pitch; v.fov = .5; var dist = Math.max((W + 1.5) / (.51 * v.asp), 4.9 / .51) + 1.4;
        v.to = [0, .75, -.35]; v.eye = [sin(a) * cos(p) * dist, v.to[1] + sin(p) * dist, v.to[2] + cos(a) * cos(p) * dist];
        list.push({ g: g.hall });
        for (i = 0; i < Math.floor(W / .42); i++) list.push({ g: g.bar, m: M.move(-W / 2 + ((i * .42 + (mv ? t * .5 : 0)) % W), .505, BELT), noShadow: true });
        for (i = D.bays.length; i < N; i++) list.push({ g: g.door, m: M.move(bx(i), .02, -2.36) }, { g: g.pallet, m: M.move(bx(i), .11, -.75) });
        D.bays.forEach(function (b, i) {
          var x = bx(i), out = away.filter(function (f) { return f.id === b.id; })[0], n = Math.max(0, b.n - fly.filter(function (f) { return f.id === b.id && f.add; }).length), hot = glow[b.id] && t - glow[b.id] < 4 && t >= glow[b.id];
          list.push({ g: g.pallet, m: M.move(x, .11, -.75) }); if (n) list.push({ g: stack(n), m: M.move(x, .16, -.75) });
          var up = out ? K.soft(0, .3, t - out.t0) * K.soft(1.7, 1.35, t - out.t0) : 0;
          list.push({ g: g.door, m: M.move(x, .02 + up * 1.35, -2.36) });
          if (out) list.push({ g: stack(out.n), m: M.move(x, .16, -.75 - K.soft(.25, 1.35, t - out.t0) * 3) });
          if (hot) list.push({ g: g.zone, m: M.all(M.move(x, .012, -.75), M.size(1 + .03 * sin(t * 7))), noShadow: true });
        });
        fly.forEach(function (f) {
          var i = idx(f.id); if (i < 0) return; var u = (t - f.t0) / f.T, x1 = bx(i), x0 = -W / 2 - .3, q = K.clamp(u / .6, 0, 1), w = K.soft(.6, 1, u), h = .16 + Math.min(3, Math.floor((D.bays[i].n - 1) / 9) + 1) * .3;
          list.push({ g: g.box, m: M.all(M.move(x0 + (x1 - x0) * q, .52 + (h - .52) * w + sin(w * Math.PI) * 1.15, BELT + (-.75 - BELT) * w), M.ry(w * 1.57), M.size(1 - .2 * w)) });
          if (u > .55 && !(glow[f.id] > f.t0)) glow[f.id] = t;
        });
        list.push({ g: g.floor, mode: 3, m: M.move(0, -.118, 0) });
        return list;
      },
      after: function (v) { [].forEach.call(tags.children, function (b) { put(b, v, [bx(b._i), 2.2, -2.2], 44); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function bx(i) { return (i - (N - 1) / 2) * BW; }
    function idx(id) { for (var i = 0; i < D.bays.length; i++) if (D.bays[i].id === id) return i; return -1; }
    function zone(m, col, gl) { [[0, .86, 1.8, .09], [0, -.86, 1.8, .09]].forEach(function (q) { m.box(q[0], 0, q[1], q[2], .012, q[3], col, 0, gl); }); [-.86, .86].forEach(function (x) { m.box(x, 0, 0, .09, .012, 1.8, col, 0, gl); }); }
    function stack(n) {   // горка из n коробок: дальше 27 выглядит так же, число — на подписи
      n = Math.min(PILE, n); if (piles[n]) return piles[n];
      var m = new G.Mesh(); for (var k = 0; k < n; k++) { var c = k % 9, y = Math.floor(k / 9); m.at(M.all(M.move((c % 3 - 1) * .43 + (K.hash(k, 2) - .5) * .04, y * .33, (Math.floor(c / 3) - 1) * .43 + (K.hash(2, k) - .5) * .04), M.ry((K.hash(k, k) - .5) * .16)), function () { carton(m, 0, 0, 0, .4, [RED, "#E7CDA2", GREEN, "#E7CDA2"][k % 4], mix(CARD, "#B98650", K.hash(k, 5))); }); }
      return piles[n] = v.geo(m);
    }
    function hall() {
      var m = new G.Mesh(), W = N * BW + .8, i, x; v.free(g.hall);
      m.box(0, -.12, -.1, W, .12, 5.2, "#E9DFD6", .03);
      m.box(0, 1.72, -2.45, W, .5, .16, WHITE, .02); m.box(0, 2.2, -2.45, W + .06, .1, .22, RED, .02);
      for (i = 0; i <= N; i++) m.box((i - N / 2) * BW, 0, -2.45, i && i < N ? BW - 1.44 : (BW - 1.44) / 2 + .4, 1.74, .16, WHITE, .015);
      for (i = 0; i < N; i++) {
        x = bx(i); m.box(x, 0, -2.75, 1.44, 1.7, .03, "#4A3F41", 0); zone(at(m, x), "#D9A9A2", 0);
        [-.78, .78].forEach(function (q) { m.box(x + q, 0, -2.3, .1, .55, .14, AMBER, .015); });
        m.at(M.all(M.move(x, 1.72, -2.16), M.rx(.5)), function () { m.box(0, 0, 0, 1.5, .04, .46, RED, .01); });
      }
      // лента: рама, ножки, бортики, стол со сканером
      m.box(0, .4, BELT, W - .8, .1, .8, DARK, .02); [-.42, .42].forEach(function (z) { m.box(0, .47, BELT + z, W - .8, .09, .05, RED, .012); });
      for (i = 0; i <= N; i++) [-.33, .33].forEach(function (z) { m.box((i - N / 2) * BW * .96, 0, BELT + z, .07, .4, .07, "#7B6F70", .01); });
      m.at(M.move(-W / 2 + .3, 0, BELT), function () { m.box(0, .5, -.48, .07, 1, .07, DARK, .01); m.box(0, .5, .48, .07, 1, .07, DARK, .01); m.box(0, 1.46, 0, .16, .12, 1.06, RED, .03); m.box(0, 1.44, 0, .05, .03, .8, "#FF7A7A", 0, 1); });
      g.hall = v.geo(m);
    }
    function at(m, x) { return { box: function (a, b, c, d, e, f, col, r, gl) { m.box(a + x, b + .004, c - .75, d, e, f, col, r, gl); } }; }
    s.wake = v.wake; K.spin(v.el, s); theme(v);
    tags.className = "w3-tags"; box.appendChild(v.el); box.appendChild(tags);
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var had = D ? D.bays : [], bays = d.bays.slice(0, d.max || 6), n = Math.max(3, bays.length), sig = JSON.stringify(bays);
        if (D && D.sig === sig && n === N) { D.back = fail; return; }
        had.forEach(function (o) { var b = bays.filter(function (x) { return x.id === o.id; })[0]; if (b && o.n && !b.n) away.push({ id: o.id, n: o.n }); });   // город отправили — коробки уезжают в ворота
        D = { bays: bays, sig: sig, back: fail }; if (n !== N) { N = n; hall(); }
        box.setAttribute("aria-label", d.label || ""); tags.textContent = "";
        bays.forEach(function (b, i) {
          var q = document.createElement("button"), x = document.createElement("b"), y = document.createElement("span");
          q.type = "button"; q._i = i; q.className = "rd-stop" + (b.n ? "" : " none"); q.disabled = !b.n; q.setAttribute("data-cg", "hub-list"); q.setAttribute("data-id", b.id); x.textContent = b.n; y.textContent = b.name; q.appendChild(x); q.appendChild(y); tags.appendChild(q);
        });
        v.wake();
      },
      hit: function (id, add) { if (idx(id) < 0) return; if (K.still()) { glow[id] = now + .01; v.wake(); return; } fly.push({ id: id, add: !!add, T: 1.5 }); if (fly.length > 6) fly.shift(); v.wake(); }
    };
  }

  U.scene3d.add("rack", makeRack); U.scene3d.add("hub", makeHub);
})(window.ULA);
