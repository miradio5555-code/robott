// =====================================================
// ULA FACTORY — 3D-сцена погрузки для раздела «Партии». Рисует js/gl3.js, основа — js/scene3d.js.
//
// load — машина с открытым кузовом: { items: [{ id, w, tag }], sign, label, none, pick(id) }.
//        Коробка = заказ: тяжелее — больше; жёлтая лента — вес не вписан. Новая коробка опускается краном в кузов,
//        лишняя улетает вверх. go(после) — машина уезжает, на её место встаёт пустая.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, K = U.scene3d.kit, M = G.M, sin = Math.sin, cos = Math.cos, PI = Math.PI;
  var RED = "#C8102E", DRED = "#8E0E20", WHITE = "#F7F2EC", DARK = "#3A3234", AMBER = "#E0A030", GLASS = "#4F6570", GREEN = "#2C9A68";
  var BL = 5.4, BWD = 2.0, Y0 = 1.0, X0 = -3.5, CELL = .1, MAX = 40;   // кузов: длина, ширина, высота пола, начало

  function size(w, n) { return (w > 0 ? K.clamp(.34 + .17 * Math.cbrt(w), .42, 1.0) : .5) * (n < 7 ? 1.4 : n < 15 ? 1.2 : 1); }   // заказов мало — коробки крупнее, кузов не кажется пустым
  // укладка: крупные вниз и к кабине, каждая следующая — туда, где ниже
  function pack(items) {
    var NX = Math.round(BL / CELL), NZ = Math.round(BWD / CELL), H = new Float32Array(NX * NZ), out = {};
    items.slice().sort(function (a, b) { return b.w - a.w || String(a.id).localeCompare(String(b.id)); }).forEach(function (o) {
      var s = size(o.w, items.length), n = Math.min(NZ, Math.ceil((s + .03) / CELL)), best = null;
      for (var x = NX - n; x >= 0; x--) for (var z = 0; z <= NZ - n; z++) {
        var top = 0; for (var i = 0; i < n; i++) for (var k = 0; k < n; k++) top = Math.max(top, H[(x + i) * NZ + z + k]);
        if (!best || top < best.y - .01) best = { x: x, z: z, y: top };
      }
      for (i = 0; i < n; i++) for (k = 0; k < n; k++) H[(best.x + i) * NZ + best.z + k] = best.y + s * .8;
      out[o.id] = { s: s, p: [X0 + (best.x + n / 2) * CELL, Y0 + best.y, -BWD / 2 + (best.z + n / 2) * CELL] };
    });
    return out;
  }

  function makeLoad() {
    var s = { yaw: -.5, pitch: .36, min: .1, max: 1.1 }, box = K.el("w3-load", "group"), D = null, g = {}, L = {}, gone = [], T = null, sel = null, trip = null, now = 0, truckX = 0;
    var tags = document.createElement("div"), note = document.createElement("p");
    var v = G.view({ radius: 9, build: function (v) {
        var m = new G.Mesh(), i; m.quad([-13, 0, -8], [-13, 0, 8], [13, 0, 8], [13, 0, -8], "#FFFFFF", 0, [0, 1, 0]); g.floor = v.geo(m, [-1, -1, -1, 1, 1, 1, -1, -1, 1, 1, 1, -1]);
        // склад за машиной: стена, ворота, козырёк
        m = new G.Mesh(); m.box(-.4, 0, -3.3, 11.6, 3.5, .3, "#F3E7DE", .02); m.box(-.4, 3.5, -3.3, 11.9, .22, .5, RED, .03); m.box(-.4, 0, -3.12, 11.6, .3, .1, "#D8C8BC", .01);
        [-4.2, -1.2, 1.8].forEach(function (x) { m.box(x, .3, -3.12, 2.1, 2.3, .08, "#D8D0C8", .01); for (i = 1; i < 7; i++) m.box(x, .3 + i * .32, -3.07, 2.04, .03, .04, "#B9AFA6", 0); m.box(x, 2.75, -2.75, 2.5, .1, .8, DRED, .02); m.box(x, 2.68, -3.05, .5, .06, .08, "#FFF1CF", 0, 1); });
        m.box(4.3, .3, -3.12, 1.0, 1.9, .08, DRED, .01); m.box(4.62, 1.1, -3.05, .06, .2, .05, "#E9DCCB", .01);
        [[-5.5, -2.3], [5.0, -2.4]].forEach(function (q, n) { K.carton(m, q[0], 0, q[1], .62, n ? GREEN : RED); K.carton(m, q[0] + .5, 0, q[1] + .3, .42, AMBER); });
        g.yard = v.geo(m);
        // машина: рама, борта, кабина
        m = new G.Mesh(); m.box(.15, .62, 0, 7.3, .16, .9, DARK, .02); m.box(X0 + BL / 2, .84, 0, BL + .16, .16, BWD + .16, "#B98F5E", .02);
        [-1, 1].forEach(function (k) {
          m.box(X0 + BL / 2, 1.0, k * (BWD / 2 + .06), BL + .16, .38, .07, RED, .015);
          for (i = 0; i <= 5; i++) m.box(X0 + i * BL / 5, .9, k * (BWD / 2 + .1), .07, .56, .05, DRED, .01);
          m.box(-1.9, .5, k * .95, 1.5, .1, .08, "#C9C2BB", .01); m.box(3.05, .74, k * .98, .5, .14, .1, DARK, .02);
        });
        m.box(X0 - .06, 1.0, 0, .07, .38, BWD + .16, RED, .015); [-.75, .75].forEach(function (z) { m.box(X0 - .11, .78, z, .05, .14, .3, "#FF5038", 0, 1); });
        m.box(X0 + BL + .06, 1.0, 0, .09, 1.35, BWD + .1, "#E7DCD2", .02);
        m.box(3.05, .74, 0, 1.55, 1.0, 2.0, RED, .14); m.box(2.95, 1.7, 0, 1.3, .95, 1.9, RED, .16); m.box(2.9, 2.62, 0, 1.0, .16, 1.6, WHITE, .06);
        m.box(3.58, 1.86, 0, .08, .62, 1.62, GLASS, .03, .25); [-1, 1].forEach(function (k) { m.box(3.05, 1.86, k * .945, .72, .56, .04, GLASS, .02, .25); m.box(3.84, 1.0, k * .68, .06, .2, .36, "#FFF6DD", .02, 1); m.box(3.62, 1.8, k * 1.16, .08, .42, .16, DARK, .02); m.box(2.78, 1.5, k * .99, .2, .05, .03, WHITE, .01); });
        m.box(3.84, .62, 0, .1, .2, 1.96, "#C9C2BB", .03); for (i = 0; i < 3; i++) m.box(3.84, 1.05 + i * .13, 0, .04, .06, .8, DRED, 0);
        g.truck = v.geo(m);
        m = new G.Mesh(); m.at(M.rx(PI / 2), function () { m.cyl(0, -.14, 0, .44, .44, .28, 22, "#2A2426", true); m.cyl(0, -.155, 0, .25, .25, .31, 14, "#D9D3CD", true); }); [0, 1, 2].forEach(function (q) { m.at(M.rz(q * PI / 3), function () { m.box(0, -.2, 0, .07, .4, .325, "#A79F98", .004); }); }); g.wheel = v.geo(m);
        m = new G.Mesh(); K.carton(m, 0, 0, 0, 1, RED); m.box(.26, .42, .5, .28, .2, .012, WHITE, 0); g.box = v.geo(m);
        m = new G.Mesh(); K.carton(m, 0, 0, 0, 1, AMBER); g.none = v.geo(m);
        m = new G.Mesh(); K.carton(m, 0, 0, 0, 1, WHITE, RED); g.sel = v.geo(m);
        m = new G.Mesh(); m.ball(0, 0, 0, 1, "#F3EDE8", 1, 10); g.puff = v.geo(m);
        // надпись на борту
        m = new G.Mesh(); m.quad([-1.6, 1.03, 0], [1.6, 1.03, 0], [1.6, 1.35, 0], [-1.6, 1.35, 0], "#FFFFFF", 0, [0, 0, 1]); g.sign = v.geo(m, [0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]);
        v.sun = G.norm([-.45, .8, .7]);
      },
      frame: function (v, t, dt) {
        var mv = !K.still(), list = [], a = s.yaw + (mv && !s.used ? sin(t * .25) * .08 : 0), p = s.pitch, k = mv ? 1 - Math.pow(.004, dt) : 1, moving = false; now = t;
        v.night = K.night(); s.turn(dt); s.yaw = K.clamp(s.yaw, -1.25, 1.25);
        if (trip) {
          if (trip.t0 == null) trip.t0 = t; var q = t - trip.t0; moving = true;
          if (q < 2.1) truckX = 1.9 * q * q;
          else if (!trip.mid) { trip.mid = true; L = {}; sel = null; paint(); if (trip.done) trip.done(); }
          if (q >= 2.1) { var u = Math.min(1, (q - 2.1) / 1.5); truckX = -11 * Math.pow(1 - u, 3); if (u === 1) { trip = null; truckX = 0; } }
        }
        var W = v.asp, dist = Math.max(9.6 / (.51 * W), 4.6 / .51) + 1.2; v.fov = .5;
        v.to = [.05, 1.42, 0]; v.eye = [sin(a) * cos(p) * dist, v.to[1] + sin(p) * dist, cos(a) * cos(p) * dist];
        var shake = mv && trip ? Math.abs(sin(t * 22)) * .015 : 0, base = M.move(truckX, shake, 0);
        list.push({ g: g.yard }, { g: g.truck, m: base }, { g: g.sign, mode: 1, tex: T, m: M.all(base, M.move(X0 + BL / 2, 0, BWD / 2 + .135)) });
        [[-2.7], [-1.72], [3.05]].forEach(function (w) { [-1, 1].forEach(function (z) { list.push({ g: g.wheel, m: M.all(M.move(truckX + w[0], .44, z * .84), M.rz(-truckX / .44)) }); }); });
        Object.keys(L).forEach(function (id) {
          var b = L[id]; if (b.t0 == null) b.t0 = t + b.wait; if (!mv) b.drop = 0;
          else if (t > b.t0 && b.drop > 0) { b.vy = (b.vy || 0) + 9 * dt; b.drop = Math.max(0, b.drop - b.vy * dt); }
          for (var i = 0; i < 3; i++) b.at[i] += (b.p[i] - b.at[i]) * k;
          if (b.drop > 0 || Math.abs(b.at[0] - b.p[0]) + Math.abs(b.at[1] - b.p[1]) + Math.abs(b.at[2] - b.p[2]) > .004) moving = true;
          var up = sel === id ? .1 + (mv ? Math.abs(sin(t * 3)) * .06 : 0) : 0;
          if (b.drop < 4.2 || !mv) list.push({ g: sel === id ? g.sel : b.none ? g.none : g.box, m: M.all(base, M.move(b.at[0], b.at[1] + b.drop + up, b.at[2]), M.size(b.s)) });
        });
        gone = gone.filter(function (b) { if (b.t0 == null) b.t0 = t; return mv && t - b.t0 < .6; });
        gone.forEach(function (b) { var u = (t - b.t0) / .6; list.push({ g: g.box, m: M.all(M.move(b.at[0] - u * .4, b.at[1] + u * u * 4, b.at[2] + u * .8), M.ry(u * 1.4), M.size(b.s * (1 - u * .5))), alpha: 1 - u, noShadow: true }); });
        if (trip && mv) for (var n = 0; n < 5; n++) { var e = (t * 1.3 + n / 5) % 1; list.push({ g: g.puff, m: M.all(M.move(truckX - 4 - e * 1.6, .5 + e * .7, .6), M.size(.1 + e * .3)), alpha: .6 * (1 - e), noShadow: true }); }
        list.push({ g: g.floor, mode: 3, m: M.move(0, .002, 0) });
        v.busy = moving || gone.length > 0 || s.vy !== 0; v.live = mv && !v.weak && (sel != null || !s.used);
        return list;
      },
      after: function (v) { var b = sel != null && L[sel]; [].forEach.call(tags.children, function (e) { if (b) K.put(e, v, [b.at[0] + truckX, b.at[1] + b.s * .8 + .25, b.at[2]], 34); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function art() {
      var cv = document.createElement("canvas"), x = cv.getContext("2d"); cv.width = 1280; cv.height = 128;
      x.fillStyle = RED; x.fillRect(0, 0, 1280, 128); x.fillStyle = "#FFFFFF"; x.textAlign = "center"; x.textBaseline = "middle"; x.font = K.font(800, 92); x.fillText(K.fit(x, D && D.sign || "ULA FACTORY", 1200), 640, 70); return cv;
    }
    function sign() { T = v.tex(art(), T); K.fonts(function () { v.tex(art(), T); v.wake(); }); }
    function paint() {
      tags.textContent = ""; var it = sel != null && D.items.filter(function (o) { return o.id === sel; })[0];
      if (it && L[sel]) { var e = document.createElement("span"); e.className = "rd-stop w3-one"; e.textContent = it.tag; tags.appendChild(e); }
      note.textContent = D.items.length || trip ? "" : D.none || "";
    }
    s.wake = v.wake; K.spin(v.el, s); K.theme(v);
    s.tap = function (x, y) {
      var best = null, d = 46; Object.keys(L).forEach(function (id) { var b = L[id], q = v.spot([b.at[0], b.at[1] + b.s * .45, b.at[2] + b.s * .3]), r = Math.hypot(q[0] - x, q[1] - y) + q[2] * .5; if (Math.hypot(q[0] - x, q[1] - y) < 46 && (best == null || r < d)) { d = r; best = id; } });
      sel = best === sel ? null : best; paint(); v.wake(); if (D.pick) D.pick(sel);
    };
    tags.className = "w3-tags"; note.className = "w3-hint"; box.appendChild(v.el); box.appendChild(tags); box.appendChild(note);
    return {
      el: box, view: v, s: s, boxes: function () { return L; },
      go: function (done) { if (K.still()) { L = {}; sel = null; paint(); v.wake(); if (done) done(); return; } trip = { done: done }; v.wake(); },
      set: function (d, fail) {
        var first = !D, old = D && D.sign; D = d; D.back = fail; box.setAttribute("aria-label", d.label || "");
        if (first || old !== d.sign) sign();
        if (trip && !trip.mid) return;   // уезжает: груз сменится, когда приедет пустая
        var items = d.items.slice(0, MAX), P = pack(items), n = 0, keep = {};
        items.forEach(function (o) { var q = P[o.id], b = L[o.id]; if (b) { b.p = q.p; b.s = q.s; b.none = !(o.w > 0); } else b = { p: q.p, at: q.p.slice(), s: q.s, none: !(o.w > 0), drop: K.still() ? 0 : 4.4, wait: Math.min(1.6, n++ * .09) }; keep[o.id] = b; });
        Object.keys(L).forEach(function (id) { if (!keep[id]) gone.push(L[id]); }); L = keep; if (sel != null && !L[sel]) sel = null;
        paint(); v.wake();
      }
    };
  }
  U.scene3d.add("load", makeLoad);
})(window.ULA);
