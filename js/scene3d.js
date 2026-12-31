// =====================================================
// ULA FACTORY — 3D-сцены для клиента. Рисует js/gl3.js, всё собрано из кода.
//
// road(el, d)   — остров с дорогой: рынок → фабрика → склад в Китае → перевал → пункт выдачи. Данные те же, что у U.road.parcels:
//                 { n: [5 чисел], trucks: [доли пути 0…1], names: [5 подписей или null], label }.
// parcel(el, d) — коробка клиента: { code, name, track, open, label }. Крутится пальцем, по нажатию открывается.
// Обе вернут false, если 3D на устройстве нет, — тогда вызывающий показывает прежнюю картинку.
// Каждая сцена одна на страницу: при перерисовке раздела холст переезжает на новое место, а не строится заново.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, M = G.M, mix = G.mix, PI = Math.PI, sin = Math.sin, cos = Math.cos;
  var still = function () { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } };
  var night = function () { return document.documentElement.getAttribute("data-theme") === "dark" ? 1 : 0; };
  function clamp(x, a, b) { return Math.max(a, Math.min(b, x)); }
  function soft(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  var seed = 7; function rnd() { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }
  function hash(x, y) { var s = sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
  function noise(x, y) { var i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j; u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; }
  function lerp3(a, b, k) { return [0, 1, 2].map(function (i) { return a[i] + (b[i] - a[i]) * k; }); }
  var RED = "#C8102E", DRED = "#8E0E20", WHITE = "#F7F2EC", CREAM = "#EFE3D3", STONE = "#CFC4B8", DARK = "#3A3234", GLASS = "#6F8790", LAMP = "#FFD48A", GREEN = "#2C9A68", WOOD = "#A8794C", CARD = "#C99A63";

  // ---------- вращение пальцем: общее для обеих сцен ----------
  function spin(cv, s) {   // s: { yaw, pitch, min, max, zoom, tap(x, y), wake() }
    var P = {}, moved = 0, gap = 0;
    cv.style.touchAction = "pan-y";
    s.vy = 0;
    cv.addEventListener("pointerdown", function (e) { if (e.button) return; P[e.pointerId] = [e.clientX, e.clientY]; moved = 0; gap = 0; s.held = true; s.vy = 0; s.used = true; try { cv.setPointerCapture(e.pointerId); } catch (er) { /* старый браузер */ } s.wake(); });
    cv.addEventListener("pointermove", function (e) {
      var a = P[e.pointerId]; if (!a) return;
      var dx = e.clientX - a[0], dy = e.clientY - a[1], ids = Object.keys(P);
      a[0] = e.clientX; a[1] = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (ids.length > 1) { var d = Math.hypot(P[ids[0]][0] - P[ids[1]][0], P[ids[0]][1] - P[ids[1]][1]); if (gap && s.zoom) s.zoom(d / gap); gap = d; s.wake(); return; }
      s.yaw -= dx * .008; s.vy = -dx * .008; s.pitch = clamp(s.pitch + (e.pointerType === "touch" ? 0 : dy * .005), s.min, s.max); s.wake();
    });
    function up(e) { if (!P[e.pointerId]) return; delete P[e.pointerId]; if (Object.keys(P).length) return; s.held = false; if (e.type === "pointerup" && moved < 8 && s.tap) { var r = cv.getBoundingClientRect(); s.tap(e.clientX - r.left, e.clientY - r.top); } s.wake(); }
    cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
    s.turn = function (dt) { if (!s.held) { s.yaw += s.vy; s.vy *= Math.pow(.04, dt); if (Math.abs(s.vy) < .0004) s.vy = 0; } };
    s.key = function (e) { var k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!k) return; e.preventDefault(); s.used = true; s.vy = k * .05; if (still()) { s.yaw += k * .3; s.vy = 0; } s.wake(); };
  }

  // =====================================================
  // ОСТРОВ С ДОРОГОЙ
  // =====================================================
  var HALF = 8, WAY = [[-4.6, 9.2], [-4.6, 7.9], [-4.35, 6.2], [-4.5, 4.4], [-4.3, 2.4], [-4.45, .6], [-4.2, -1.2], [-3.3, -2.9], [-1.7, -3.9], [0, -4.0], [1.2, -3.1], [2.3, -2.7], [3.6, -3.3], [4.7, -2.5], [4.6, -1], [3.6, .3], [3.3, 1.8], [4.1, 3.3], [4.6, 4.9], [4.6, 7.9], [4.6, 9.2]];
  var STOP = [[-4.4, 5.5], [-4.35, 2.3], [-4.3, -.8], null, [4.6, 4.9]], TAG = [[-6.1, 2.1, 5.4], [-6.3, 2.9, 2.2], [-6, 2.2, -1.3], [.1, 2.7, -3.9], [6.45, 2.2, 5.35]];
  var PEAK = [[-6.4, -6.5, 2.9, 1.7], [-3.7, -6.7, 4.3, 1.9], [-.7, -6.9, 5.2, 2.0], [2.4, -6.6, 4.0, 1.8], [5.4, -6.6, 3.3, 1.8], [7.2, -4.4, 2.2, 1.3], [.1, -1.55, 1.9, 1.15], [-7.4, -4.4, 2.0, 1.2], [1.4, -.9, 1.1, .8]];
  var LINE = null, AT = null;
  function way() {
    if (LINE) return LINE;
    LINE = []; var d = 0;
    for (var i = 0; i < WAY.length - 1; i++) {
      var a = WAY[i - 1] || WAY[i], b = WAY[i], q = WAY[i + 1], e = WAY[i + 2] || q;
      for (var k = 0; k < 14; k++) {
        var u = k / 14, p = [0, 1].map(function (j) { return .5 * (2 * b[j] + (q[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * q[j] - e[j]) * u * u + (3 * b[j] - a[j] - 3 * q[j] + e[j]) * u * u * u); });
        if (LINE.length) d += Math.hypot(p[0] - LINE[LINE.length - 1][0], p[1] - LINE[LINE.length - 1][1]);
        LINE.push([p[0], 0, p[1], d]);
      }
    }
    AT = STOP.map(function (s) { return s && LINE.reduce(function (m, q) { var r = Math.hypot(q[0] - s[0], q[2] - s[1]); return r < m[0] ? [r, q[3]] : m; }, [99, 0])[1]; });
    var A = AT[2] + 1, B = AT[4] - 2.4, mid = LINE.reduce(function (m, q) { var r = Math.hypot(q[0] + .3, q[2] + 4); return r < m[0] ? [r, q[3]] : m; }, [99, 0])[1];
    LINE.forEach(function (q) { q[1] = .06 + 1.35 * soft(A, mid, q[3]) * (1 - soft(mid + .8, B, q[3])); });
    return LINE;
  }
  function on(d) {
    var L = way(), a = 0, b = L.length - 1;
    while (b - a > 1) { var m = (a + b) >> 1; if (L[m][3] <= d) a = m; else b = m; }
    var k = clamp((d - L[a][3]) / (L[b][3] - L[a][3]), 0, 1), p = lerp3(L[a], L[b], k), x = L[b][0] - L[a][0], y = L[b][1] - L[a][1], z = L[b][2] - L[a][2];
    return { p: p, yaw: Math.atan2(-z, x), tilt: Math.atan2(y, Math.hypot(x, z)) };
  }
  function near(x, z) { var L = way(), m = 1e9, y = 0; for (var i = 0; i < L.length; i++) { var a = L[i][0] - x, b = L[i][2] - z, r = a * a + b * b; if (r < m) { m = r; y = L[i][1]; } } return [Math.sqrt(m), y]; }
  function lake(x, z) { var a = Math.hypot((x + .35) / 1.25, z - 3.2) + (noise(x * 1.3, z * 1.3) - .5) * .5, s = Math.abs(x + .2 - sin(z * .9) * .28); return Math.min(a / 1.85, z > 4.2 ? s / .52 : 9, z < 3 && z > -.6 ? Math.abs(x + .15 + sin(z * 2.2) * .22) / .3 : 9); }
  function land(x, z) {
    var h = 0;
    PEAK.forEach(function (p) { var r = Math.hypot(x - p[0], z - p[1]) / p[3]; if (r < 2.4) h += p[2] * Math.exp(-r * r * 1.05) * (.52 + .34 * (1 - Math.abs(noise(x * .95 + 9, z * .95) * 2 - 1)) + .13 * (1 - Math.abs(noise(x * 2.3, z * 2.3 + 4) * 2 - 1))); });
    h += (noise(x * .8, z * .8) - .4) * .16;
    var n = near(x, z); h = n[1] - .05 + (h - n[1] + .05) * soft(.42, 1.25, n[0]);
    var w = lake(x, z); if (w < 1.35 && n[0] > .5) h = h * soft(.95, 1.35, w) - .42 * (1 - soft(.75, 1.15, w));
    return h;
  }

  function ground(m) {
    var N = 118, S = HALF * 2 / N, H = [], i, j;
    function edge(x, z) {   // скруглённые углы острова
      var r = 1.7, a = Math.abs(x) - (HALF - r), b = Math.abs(z) - (HALF - r); if (a > 0 && b > 0) { var l = Math.hypot(a, b); if (l > r) { a *= r / l; b *= r / l; return [(HALF - r + a) * Math.sign(x), (HALF - r + b) * Math.sign(z)]; } } return [x, z];
    }
    for (j = 0; j <= N; j++) for (i = 0; i <= N; i++) {
      var jx = i && i < N ? (hash(i, j) - .5) * S * .5 : 0, jz = j && j < N ? (hash(j, i + 50) - .5) * S * .5 : 0, e = edge(-HALF + i * S + jx, -HALF + j * S + jz);
      H.push([e[0], land(e[0], e[1]), e[1]]);
    }
    function P(i, j) { return H[j * (N + 1) + i]; }
    function tone(a, b, d) {
      var x = (a[0] + b[0] + d[0]) / 3, y = (a[1] + b[1] + d[1]) / 3, z = (a[2] + b[2] + d[2]) / 3, n = G.norm([(b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])]), up = Math.abs(n[1]);
      var g = mix("#8FB46A", "#6E9A55", noise(x * 1.1, z * 1.1)); g = mix(g, "#C6BE7C", soft(.55, .9, noise(x * .7 + 30, z * .7)) * .55);
      var rock = mix("#A89A8E", "#80736B", noise(x * 2.4, y * 3 + z * 2.4)), k = Math.max(soft(.82, .62, up), soft(1.5, 2.3, y));
      g = mix(g, rock, k);
      g = mix(g, "#FBFAF8", soft(1.95, 2.45, y + (noise(x * 2, z * 2) - .5) * .9) * soft(.2, .42, up));
      if (y < -.03) g = mix("#D9C79C", "#7FA39A", soft(-.12, -.38, y));
      return mix(g, "#FFFFFF", (hash(x * 9, z * 9) - .5) * .07);
    }
    for (j = 0; j < N; j++) for (i = 0; i < N; i++) {
      var a = P(i, j), b = P(i, j + 1), d = P(i + 1, j + 1), e = P(i + 1, j);
      if ((i + j) % 2) { m.tri(a, b, d, tone(a, b, d)); m.tri(a, d, e, tone(a, d, e)); } else { m.tri(a, b, e, tone(a, b, e)); m.tri(b, d, e, tone(b, d, e)); }
    }
    // срез острова: трава, глина, камень
    var ring = [];
    for (i = 0; i < N; i++) ring.push(P(i, N)); for (j = N; j > 0; j--) ring.push(P(N, j)); for (i = N; i > 0; i--) ring.push(P(i, 0)); for (j = 0; j < N; j++) ring.push(P(0, j));
    for (i = 0; i < ring.length; i++) {
      var p = ring[i], q = ring[(i + 1) % ring.length], n = G.norm([q[2] - p[2], 0, p[0] - q[0]]), wob = function (s, y) { return y - .1 + (noise((s[0] + s[2]) * 1.4 + 40, y * 3) - .5) * .16; }; if (n[0] * p[0] + n[2] * p[2] < 0) n = [-n[0], 0, -n[2]];
      var lv = [[0, "#7E9F59"], [-.14, "#B98A5E"], [-.55, "#9C6F4B"], [-.95, "#80604A"]], pp = p, qq = q;
      for (var k = 1; k <= 4; k++) {
        var base = k < 4 ? lv[k][0] : -1.45, inn = k === 4 ? .97 : k === 3 ? .99 : 1, p2 = k < 4 ? [p[0], Math.min(pp[1] - .03, k === 1 ? p[1] - .14 : wob(p, base)), p[2]] : [p[0] * inn, base, p[2] * inn], q2 = k < 4 ? [q[0], Math.min(qq[1] - .03, k === 1 ? q[1] - .14 : wob(q, base)), q[2]] : [q[0] * inn, base, q[2] * inn];
        m.quad(pp, qq, q2, p2, lv[k - 1][1], 0, n); pp = p2; qq = q2;
      }
      m.tri([0, -1.45, 0], pp, qq, "#6B5142", 0, [0, -1, 0]);
    }
  }
  function roadway(m) {
    var L = way().filter(function (q) { return Math.abs(q[2]) <= HALF; }), i;
    function side(i, w, y) { var a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], x = b[0] - a[0], z = b[2] - a[2], l = Math.hypot(x, z) || 1; return [L[i][0] - z / l * w, L[i][1] + y, clamp(L[i][2] + x / l * w, -HALF, HALF)]; }
    function strip(a, b, y, col, dash) { for (i = 0; i < L.length - 1; i++) { if (dash && i % 6 > 2) continue; m.quad(side(i, a, y), side(i, b, y), side(i + 1, b, y), side(i + 1, a, y), col, 0, [0, 1, 0]); } }
    strip(-.44, .44, .012, "#B9A894"); strip(-.36, .36, .03, "#5E5557"); strip(-.33, -.305, .038, "#EDE6DC"); strip(.305, .33, .038, "#EDE6DC"); strip(-.018, .018, .038, "#F6EFE2", true);
    for (i = 0; i < L.length - 1; i += 3) if (L[i][1] > .5) [-1, 1].forEach(function (s) {   // отбойник на перевале
      var a = side(i, .43 * s, .02), b = side(Math.min(L.length - 1, i + 3), .43 * s, .02); m.box(a[0], a[1], a[2], .035, .17, .035, "#D8D2CC", 0);
      m.quad([a[0], a[1] + .1, a[2]], [b[0], b[1] + .1, b[2]], [b[0], b[1] + .17, b[2]], [a[0], a[1] + .17, a[2]], RED, 0); m.quad([a[0], a[1] + .1, a[2]], [a[0], a[1] + .17, a[2]], [b[0], b[1] + .17, b[2]], [b[0], b[1] + .1, b[2]], RED, 0);
    });
    way().forEach(function (q, i) { if (i % 26 !== 9 || Math.abs(q[2]) > 7.6 || q[1] > .4) return; m.at(M.all(M.move(q[0], q[1], q[2]), M.ry(on(q[3]).yaw)), function () { m.cyl(0, 0, .56, .022, .016, .95, 6, "#4A4042"); m.box(0, .93, .44, .05, .03, .28, "#4A4042", .005); m.box(0, .9, .34, .06, .03, .1, "#FFF3D6", 0, 1); }); });
  }

  // ---------- дома ----------
  function windows(m, x, y, z, w, h, cols, rows, dz, lit) {   // окна на стене, смотрящей вдоль +z
    var sx = w / cols, sy = h / rows;
    for (var i = 0; i < cols; i++) for (var j = 0; j < rows; j++) {
      var cx = x - w / 2 + sx * (i + .5), cy = y + sy * j + sy * .22;
      m.box(cx, cy - .02, z, sx * .66, sy * .66, .03, WHITE, .004); m.box(cx, cy, z + .012, sx * .52, sy * .56, .03, GLASS, .003, hash(i + x * 7, j + z * 5 + y) > (lit || .35) ? .9 : 0);
    }
  }
  function market(m) {   // торговый ряд с изогнутой крышей и фонариками
    m.box(0, 0, 0, 1.5, .1, 2.2, STONE, .03); m.box(-.15, .1, 0, 1.0, .85, 2.0, "#E9D8C2", .02);
    [-.98, -.33, .33, .98].forEach(function (z) { m.cyl(.5, .1, z, .05, .05, .85, 8, RED, true); });
    m.box(.05, .93, 0, 1.45, .07, 2.25, DRED, .02);
    for (var i = 0; i < 9; i++) { var a = i / 9, b = (i + 1) / 9, X = function (k) { return .86 * (1 - k); }, Y = function (k) { return 1.0 + .5 * Math.pow(k, .62) * k + .22 * k + (k < .12 ? .05 * (1 - k / .12) : 0); }; [-1, 1].forEach(function (s) { m.quad([X(a) * s + .05, Y(a), 1.24 - .3 * a], [X(b) * s + .05, Y(b), 1.24 - .3 * b], [X(b) * s + .05, Y(b), -1.24 + .3 * b], [X(a) * s + .05, Y(a), -1.24 + .3 * a], i % 2 ? "#5B4A48" : "#6B5653", 0, [s * .55, .83, 0]); m.quad([X(a) * s + .05, Y(a), 1.24 - .3 * a], [X(b) * s + .05, Y(b), 1.24 - .3 * b], [.05, Y(b), 1.24 - .3 * b], [.05, Y(a), 1.24 - .3 * a], DRED, 0, [0, 0, 1]); m.quad([X(a) * s + .05, Y(a), -1.24 + .3 * a], [X(b) * s + .05, Y(b), -1.24 + .3 * b], [.05, Y(b), -1.24 + .3 * b], [.05, Y(a), -1.24 + .3 * a], DRED, 0, [0, 0, -1]); }); }
    m.box(.05, 1.68, 0, .1, .1, 1.95, "#C9A24D", .03); [-.98, .98].forEach(function (z) { m.ball(.05, 1.83, z, .08, "#C9A24D"); });
    [-.65, 0, .65].forEach(function (z, i) { m.box(.37, .12, z, .04, .55, .5, "#7A4A33", .01); m.box(.4, .3, z, .03, .3, .4, LAMP, .01, .9); m.box(.66, .1, z, .34, .2, .46, WOOD, .02); for (var k = 0; k < 6; k++) m.ball(.58 + (k % 2) * .15, .35, z - .16 + Math.floor(k / 2) * .16, .066, [["#D9482B", "#E8A13A", "#6DA34D"][i]][0], 1, 7); });
    [-.65, 0, .65].forEach(function (z) { m.cyl(.62, .78, z, .012, .012, .16, 4, "#C9A24D"); m.ball(.62, .7, z, .1, RED, .85, 10); m.cyl(.62, .6, z, .05, .05, .03, 8, "#C9A24D"); });
  }
  function factory(m) {   // цех с пилообразной крышей и трубой
    m.box(0, 0, 0, 1.9, .06, 2.1, STONE, .02); m.box(-.05, .06, 0, 1.6, .95, 1.9, WHITE, .02); m.box(-.05, .06, 0, 1.63, .16, 1.93, "#B9AEA6", .02);
    [-.63, 0, .63].forEach(function (z) { var a = -.85, b = .75, w = .315; m.quad([a, 1.0, z - w], [b, 1.0, z - w], [b, 1.42, z - w], [a, 1.42, z - w], GLASS, .8, [0, 0, -1]); m.quad([a, 1.42, z - w], [b, 1.42, z - w], [b, 1.0, z + w], [a, 1.0, z + w], RED, 0, [0, .83, .55]); [a, b].forEach(function (x) { m.tri([x, 1.0, z - w], [x, 1.42, z - w], [x, 1.0, z + w], WHITE, 0, [x < 0 ? -1 : 1, 0, 0]); }); for (var k = 0; k <= 5; k++) m.box(a + (b - a) * k / 5, 1.0, z - w - .012, .03, .4, .02, WHITE, 0); });
    m.at(M.all(M.move(.76, .06, 0), M.ry(PI / 2)), function () { windows(m, -.52, .36, 0, .7, .42, 3, 1, 0, .1); m.box(.42, 0, 0, .62, .62, .04, "#8D8A88", .01); for (var k = 1; k < 6; k++) m.box(.42, k * .1, .02, .6, .012, .03, "#76716F", 0); m.box(.42, .64, .1, .74, .04, .24, RED, .01); });
    m.cyl(-.55, .9, -1.12, .17, .12, 1.75, 14, "#B5563F", true); m.cyl(-.55, 2.3, -1.12, .135, .13, .12, 14, WHITE, true); m.cyl(-.55, 2.55, -1.12, .13, .13, .12, 14, WHITE, true); m.box(-.55, 0, -1.12, .5, .95, .5, "#A84D38", .02);
  }
  function depot(m) {   // склад в Китае: доки, контейнеры, кран
    m.box(.05, 0, 0, 2.3, .05, 3.0, "#BDB2A8", .02); m.box(-.3, .05, -.1, 1.45, 1.0, 2.5, WHITE, .02); m.box(-.3, .85, -.1, 1.48, .2, 2.53, RED, .02);
    m.roof(-.3, 1.05, -.1, 0, 0, 0, RED);
    m.at(M.all(M.move(-.3, 1.05, -.1), M.ry(PI / 2)), function () { m.roof(0, 0, 0, 2.5, .34, 1.45, "#D9D2CB", .06); for (var i = -5; i <= 5; i++) { m.quad([i * .23 - .012, .012, .79], [i * .23 + .012, .012, .79], [i * .23 + .012, .355, 0], [i * .23 - .012, .355, 0], "#BDB4AC", 0, [0, .9, .4]); } });
    [-.95, -.35, .25, .8].forEach(function (z, i) { m.box(.43, .22, z, .04, .52, .42, i === 1 ? "#4A3A34" : "#A7A19C", .01, i === 1 ? .35 : 0); if (i !== 1) for (var k = 1; k < 5; k++) m.box(.452, .22 + k * .1, z, .02, .012, .4, "#8D8783", 0); m.box(.5, .05, z, .2, .16, .46, "#8A817B", .01); m.box(.55, .78, z, .28, .03, .5, WHITE, .008); m.box(.49, .1, z - .25, .1, .1, .04, "#E8B23A", 0); m.box(.49, .1, z + .25, .1, .1, .04, "#E8B23A", 0); });
    var col = [RED, WHITE, "#3E8E6B", DRED, RED, "#D8A441"];   // контейнеры
    [[-.55, 1.62, 0], [-.55, 1.62, 1], [-.05, 1.62, 0], [.45, 1.62, 0], [-.05, 1.62, 1], [-.55, 1.62, 2]].forEach(function (p, i) { box40(m, p[0], .05 + p[2] * .36, p[1], col[i], true); });
    m.cyl(-1.05, 0, 1.75, .06, .05, 2.2, 8, "#E8B23A", true); m.box(-.5, 2.15, 1.75, 1.9, .07, .08, "#E8B23A", .01); m.box(-1.32, 2.0, 1.75, .3, .2, .2, "#8A817B", .02); m.box(.1, 1.75, 1.75, .012, .42, .012, DARK, 0);
  }
  function box40(m, x, y, z, col, turn) { var w = turn ? .42 : 1, d = turn ? 1 : .42, k; m.box(x, y, z, w, .34, d, col, .012); var rib = mix(col, "#000000", .16); for (k = -4; k <= 4; k++) if (turn) { m.box(x + w / 2, y + .03, z + k * .105, .012, .28, .035, rib, 0); m.box(x - w / 2, y + .03, z + k * .105, .012, .28, .035, rib, 0); } else { m.box(x + k * .105, y + .03, z + d / 2, .035, .28, .012, rib, 0); m.box(x + k * .105, y + .03, z - d / 2, .035, .28, .012, rib, 0); } }
  function shop(m) {   // пункт выдачи: витрина с полками, маркиза, вывеска; фасад смотрит на −x
    m.box(0, 0, 0, 2.0, .08, 2.5, STONE, .03); m.box(.15, .08, 0, 1.5, 1.25, 2.1, WHITE, .02); m.box(.15, 1.3, 0, 1.62, .1, 2.22, RED, .02); m.box(.15, 1.4, 0, 1.4, .05, 2.0, "#B9AEA6", .01); m.box(.5, 1.45, .5, .4, .2, .3, "#A7A19C", .02);
    m.at(M.all(M.move(-.6, .08, 0), M.ry(-PI / 2)), function () {
      m.box(.42, .12, 0, 1.0, .72, .03, "#5A4238", .01, .5);
      for (var i = 0; i < 3; i++) for (var j = 0; j < 5; j++) m.box(.02 + j * .2, .17 + i * .23, .015, .12 + hash(i, j) * .05, .11 + hash(j, i) * .05, .05, mix(CARD, "#E5C08F", hash(i * 3, j)), .006, .45);
      for (i = 0; i < 3; i++) m.box(.42, .14 + i * .23, .02, .98, .02, .06, WOOD, 0, .3);
      m.box(-.56, 0, .0, .56, .9, .04, WHITE, .01); m.box(-.56, .04, .015, .46, .8, .04, GLASS, .01, .8); m.box(-.4, .4, .05, .02, .14, .02, "#C9A24D", 0);
      for (i = 0; i < 10; i++) m.quad([-.98 + i * .196, 1.02, .02], [-.98 + (i + 1) * .196, 1.02, .02], [-.98 + (i + 1) * .196, .84, .42], [-.98 + i * .196, .84, .42], i % 2 ? WHITE : RED, 0, [0, .9, .4]);
      for (i = 0; i < 10; i++) { m.quad([-.98 + i * .196, .84, .42], [-.98 + (i + 1) * .196, .84, .42], [-.98 + (i + 1) * .196, .76, .42], [-.98 + i * .196, .76, .42], i % 2 ? WHITE : RED, 0, [0, 0, 1]); m.quad([-.98 + i * .196, .83, .41], [-.98 + (i + 1) * .196, .83, .41], [-.98 + (i + 1) * .196, 1.0, .02], [-.98 + i * .196, 1.0, .02], "#D8CBC2", 0, [0, -.9, -.4]); }
    });
    [-1.0, 1.0].forEach(function (z) { m.box(-.82, .08, z, .26, .2, .26, "#8A5A3C", .02); m.ball(-.82, .42, z, .19, "#5C9150", 1, 8, true); });
  }
  function house(m, x, z, w, d, fl, col, turn) {
    var y = Math.max(0, land(x, z)) - .04, h = fl * .42 + .1;
    m.at(M.all(M.move(x, y, z), M.ry(turn || 0)), function () {
      m.box(0, 0, 0, w, h, d, col, .02); m.box(0, h, 0, w + .06, .07, d + .06, "#C9BDB2", .015); m.box(0, h + .07, 0, w - .1, .05, d - .1, "#A89D95", .01); m.box(w * .2, h + .1, -d * .1, .22, .2, .18, "#D8D0C8", .01);
      [0, PI / 2, PI, -PI / 2].forEach(function (a, i) { var ww = i % 2 ? d : w, dd = i % 2 ? w : d; m.at(M.ry(a), function () { windows(m, 0, .1, dd / 2, ww * .86, h - .1, Math.max(2, Math.round(ww / .34)), fl, 0, .45); if (fl > 2 && !(i % 2)) for (var k = 1; k < fl; k++) m.box(ww * .22, .1 + k * .42 - .02, dd / 2 + .07, ww * .3, .12, .12, mix(col, "#FFFFFF", .4), .01); }); });
    });
  }
  function pine(m, x, z, s) { var y = land(x, z) - .03, g = mix("#3F7A4C", "#5B9455", hash(x, z)); m.cyl(x, y, z, .05 * s, .04 * s, .2 * s, 5, "#7A5538"); [[.30, .42, .14], [.235, .38, .36], [.16, .36, .57]].forEach(function (k, i) { m.cyl(x, y + k[2] * s, z, k[0] * s, 0, k[1] * s, 8, mix(g, "#FFFFFF", i * .06)); }); }
  function leaf(m, x, z, s) { var y = land(x, z) - .02, g = mix("#7FA94E", "#A9B94F", hash(z, x)); m.cyl(x, y, z, .04 * s, .03 * s, .3 * s, 5, "#E9E1D6"); m.ball(x, y + .47 * s, z, .23 * s, g, 1.1, 7, true); m.ball(x + .12 * s, y + .36 * s, z + .06 * s, .15 * s, mix(g, "#3F7A4C", .2), 1, 6, true); }
  function yurt(m, x, z) { var y = land(x, z) - .02; m.cyl(x, y, z, .4, .4, .3, 20, "#F4EEE4", true); m.cyl(x, y + .06, z, .408, .408, .05, 20, RED, true); m.cyl(x, y + .24, z, .41, .41, .04, 20, RED, true); m.cyl(x, y + .3, z, .43, .1, .26, 20, "#EFE6D8", true); m.cyl(x, y + .55, z, .1, .09, .05, 12, WOOD, true); m.at(M.all(M.move(x, y, z), M.ry(-.5)), function () { m.box(0, 0, .39, .17, .26, .04, "#B5452F", .01); m.box(0, .02, .41, .11, .2, .02, "#E0A84A", 0, .5); }); }
  function sheep(m, x, z, a) { var y = land(x, z); m.at(M.all(M.move(x, y, z), M.ry(a)), function () { m.ball(0, .13, 0, .09, "#FBF7F0", .85, 8, true); m.ball(.1, .16, 0, .045, DARK, 1, 6); [[-.04, -.03], [.04, -.03], [-.04, .03], [.04, .03]].forEach(function (q) { m.cyl(q[0], 0, q[1], .012, .012, .08, 4, DARK); }); }); }

  function truckMesh(col) {   // едет вдоль +x
    var m = new G.Mesh(); col = col || RED;
    m.box(-.02, .1, 0, 1.02, .05, .2, DARK, .01);
    m.box(-.17, .155, 0, .72, .4, .33, WHITE, .02); m.box(-.17, .2, 0, .728, .13, .338, col, .012); for (var k = -3; k <= 3; k++) [-1, 1].forEach(function (s) { m.box(-.17 + k * .1, .35, s * .166, .02, .18, .008, "#E2D9CF", 0); });
    m.box(.38, .12, 0, .27, .22, .32, col, .035); m.box(.355, .33, 0, .2, .17, .3, col, .035); m.box(.445, .345, 0, .03, .12, .26, "#4F6570", .012, .25); [-1, 1].forEach(function (s) { m.box(.37, .35, s * .146, .11, .1, .015, "#4F6570", .005, .25); m.box(.505, .17, s * .115, .02, .045, .06, "#FFF6DD", .005, 1); m.box(-.535, .2, s * .13, .012, .05, .04, "#FF5038", 0, 1); m.box(.45, .4, s * .19, .02, .07, .04, DARK, .005); });
    m.box(.35, .5, 0, .16, .05, .24, WHITE, .02); m.box(.5, .1, 0, .03, .07, .3, "#C9C2BB", .01);
    return m;
  }
  function wheelMesh() { var m = new G.Mesh(); m.at(M.rx(PI / 2), function () { m.cyl(0, -.03, 0, .083, .083, .06, 14, "#2E2829", true); m.cyl(0, -.034, 0, .045, .045, .068, 8, "#D9D3CD"); }); m.box(0, -.03, 0, .07, .06, .071, "#B9B2AB", .004); return m; }
  function crate(m, x, y, z, s, a) { m.at(M.all(M.move(x, y, z), M.ry(a || 0)), function () { m.box(0, 0, 0, s, s * .8, s, CARD, .012); m.box(0, .001, 0, s * .2, s * .803, s * 1.006, "#E7CDA2", .004); m.box(s * .24, s * .45, s * .5, s * .26, s * .2, .008, WHITE, 0); }); }
  function pinMesh() { var m = new G.Mesh(), i; m.ball(0, .56, 0, .2, RED, 1, 18); m.cyl(0, 0, 0, 0, .172, .47, 18, RED, true); m.at(M.move(0, .56, 0), function () { for (i = 0; i < 2; i++) m.at(M.ry(i * PI), function () { m.at(M.all(M.move(0, 0, .185), M.rx(PI / 2)), function () { m.cyl(0, 0, 0, .085, .085, .025, 16, WHITE, true); }); }); }); return m; }

  function makeRoad() {
    var s = { yaw: .5, pitch: .6, min: .3, max: 1.1, z: 1, zTo: 1, look: [0, .1, .1], lookTo: [0, .1, .1], sel: null }, box = document.createElement("div"), D = null, g = {}, puffs = [], clouds = [];
    box.className = "w3 w3-road"; box.tabIndex = 0; box.setAttribute("role", "group");
    var v = G.view({
      radius: 12.5,
      build: function (v) {
        way(); seed = 7;
        var m = new G.Mesh(), i, x, z; ground(m); roadway(m);
        m.at(M.move(-6.15, .02, 5.4), market); m.at(M.move(-6.35, .02, 2.25), factory); m.at(M.move(-6.2, .02, -1.35), depot);
        m.at(M.all(M.move(6.45, .02, 5.35), M.ry(1.15)), shop);
        house(m, 6.7, 2.2, 1.15, 1.1, 5, "#F1E4D6"); house(m, 5.45, .75, 1.0, .9, 3, "#E9C9BC", .2); house(m, 7.0, .45, .95, 1.1, 4, "#F6EFE6"); house(m, 6.5, -1.4, 1.2, .8, 2, "#EAD9C4", -.15); house(m, 7.1, 3.55, .9, .8, 3, "#F1D8CE"); house(m, 2.55, 5.6, .95, .85, 2, "#F4EBDF", .25); house(m, 2.75, 7.0, 1.1, .8, 3, "#EED9C8");
        yurt(m, 1.75, 1.2); yurt(m, 2.35, .15); [[1.2, 2.0], [1.45, 2.35], [2.2, 2.3], [2.45, 1.55], [1.95, 2.8], [.95, 1.35]].forEach(function (q) { sheep(m, q[0], q[1], hash(q[0], q[1]) * 6); });
        for (i = 0; i < 900 && i < 900; i++) {   // лес: не на дороге, не в воде и не в домах
          x = rnd() * 15.4 - 7.7; z = rnd() * 15.4 - 7.7; if (Math.hypot(Math.max(0, Math.abs(x) - 6.3), Math.max(0, Math.abs(z) - 6.3)) > 1.4) continue;
          var n = near(x, z)[0], y = land(x, z); if (n < .75 || lake(x, z) < 1.3 || y < -.05 || y > 2.1) continue;
          if (x < -4.9 && z > -3.1 || x > 5.1 && z > -2.1 || x > 1.8 && z > 4.9 && x < 3.5 || x > .7 && x < 3 && z > -.3 && z < 3) continue;
          var wood = z < -1.5 || Math.abs(x) < 3.2; if (!wood && rnd() > .3) continue; if (noise(x * .9 + 5, z * .9) < .36) continue;
          if (z > 1 && rnd() > .45) leaf(m, x, z, .75 + rnd() * .45); else pine(m, x, z, .7 + rnd() * .7);
        }
        for (i = 0; i < 70; i++) { x = rnd() * 15 - 7.5; z = rnd() * 15 - 7.5; if (near(x, z)[0] > .6 && lake(x, z) > .95 && land(x, z) > -.2 && Math.abs(x) < 4) m.ball(x, land(x, z), z, .05 + rnd() * .12, mix("#B5AAA0", "#8A7F78", rnd()), .7, 6, true); }
        g.world = v.geo(m); var w = new G.Mesh(), a;
        for (a = -14; a < 14; a++) for (i = 0; i < 32; i++) { x = -2.8 + a * .0 + (a + 14) * .2; z = -.6 + i * .27; var c = [[x, z], [x, z + .27], [x + .2, z + .27], [x + .2, z]]; if (z + .27 > HALF + .1 || !c.some(function (q) { return lake(q[0], q[1]) < 1.35; })) continue; w.quad([c[0][0], -.1, c[0][1]], [c[1][0], -.1, Math.min(HALF, c[1][1])], [c[2][0], -.1, Math.min(HALF, c[2][1])], [c[3][0], -.1, c[3][1]], "#5FA3A6"); }
        g.water = v.geo(w); g.truck = v.geo(truckMesh()); g.wheel = v.geo(wheelMesh()); g.pin = v.geo(pinMesh());
        var p = new G.Mesh(); p.ball(0, 0, 0, 1, "#F3EDE8", 1, 10); g.puff = v.geo(p);
        var cl = new G.Mesh(); [[0, 0, 0, .55], [.55, -.06, .1, .4], [-.55, -.08, -.05, .42], [.15, .2, -.1, .4], [-.95, -.16, .05, .25], [1, -.16, 0, .24]].forEach(function (q) { cl.ball(q[0], q[1], q[2], q[3], "#FFFFFF", .72, 14); }); g.cloud = v.geo(cl);
        var f = new G.Mesh(); f.box(.3, 0, 0, .6, .36, .02, RED, 0); f.ball(.3, .18, .0, .09, WHITE, 1, 12); g.flag = v.geo(f); var pl = new G.Mesh(); pl.cyl(0, 0, 0, .03, .02, 1.5, 8, "#D8D2CC", true); pl.ball(0, 1.52, 0, .045, "#C9A24D"); g.pole = v.geo(pl);
        clouds = [[-3, 4.6, -4.6, .95], [3.6, 5.1, -5.6, 1.1], [6.2, 4.3, -2, .7]];
        for (i = 0; i < 6; i++) puffs.push(i / 6);
      },
      frame: function (v, t, dt) {
        var W = v.asp, move = !still(), list = [];
        v.live = move && !v.weak; v.night = night(); s.turn(dt);
        if (!s.held && !s.used && move) s.sway = sin(t * .22) * .16; else s.sway = (s.sway || 0) * Math.pow(.02, dt);
        var k = move ? 1 - Math.pow(.012, dt) : 1; s.z += (s.zTo - s.z) * k; s.look = lerp3(s.look, s.lookTo, k); v.busy = Math.abs(s.zTo - s.z) > .002 || Math.abs(s.vy) > 0;
        v.fov = .5; var dist = Math.max(21.4 / (.51 * W), 29.5) / s.z, a = s.yaw + (s.sway || 0), p = s.pitch;
        v.to = s.look; v.eye = [v.to[0] + sin(a) * cos(p) * dist, v.to[1] + sin(p) * dist, v.to[2] + cos(a) * cos(p) * dist];
        list.push({ g: g.world }); if (D.cargo) list.push({ g: D.cargo });
        if (move) D.trucks.forEach(function (x) { x.d += dt * .42 * (x.auto ? 1 : 0); if (x.d > AT[4] - .9) x.d = AT[2] + .9; });
        D.trucks.forEach(function (x, i) {
          var d = x.d + (move ? sin(t * .7 + i) * .12 : 0), q = on(d), m = M.all(M.move(q.p[0], q.p[1] + .035, q.p[2]), M.ry(q.yaw), M.rz(q.tilt), M.move(0, move ? Math.abs(sin(t * 9 + i)) * .006 : 0, .17), M.size(1.02));
          x.at = q.p; list.push({ g: g.truck, m: m });
          [[.36, .165], [.36, -.165], [-.3, .165], [-.3, -.165], [-.44, .165], [-.44, -.165]].forEach(function (w) { list.push({ g: g.wheel, m: M.all(m, M.move(w[0], .083, w[1]), M.rz(move ? -t * 7 : 0)) }); });
          list.push({ g: g.pin, m: M.all(M.move(q.p[0], q.p[1] + .82 + (move ? Math.abs(sin(t * 2.4)) * .12 : 0), q.p[2]), M.ry(a), M.size(1.05)) });
        });
        if (D.n[4]) list.push({ g: g.pin, m: M.all(M.move(5.75, .15 + (move ? Math.abs(sin(t * 2.4)) * .16 : 0), 6.95), M.ry(a), M.size(1.3)) });
        list.push({ g: g.pole, m: M.move(7.5, .02, 6.6) }); var wv = move ? sin(t * 3) * .18 : .1; list.push({ g: g.flag, m: M.all(M.move(7.52, 1.08, 6.6), [1, wv * .35, wv, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) });
        list.push({ g: g.water, mode: 2, alpha: .84 });
        if (works()) puffs.forEach(function (o, i) { var u = (o + (move ? t * .11 : 0)) % 1; list.push({ g: g.puff, m: M.all(M.move(-6.9 + u * .9 + sin(i) * .05, 2.75 + u * 1.9, 1.13 - u * .3), M.size(.09 + u * .27)), alpha: .75 * (1 - u) * soft(0, .12, u), noShadow: true }); });
        clouds.forEach(function (c, i) { var x = ((c[0] + 9 + (move ? t * .09 * (i + 2) / 2 : 0)) % 18) - 9; list.push({ g: g.cloud, m: M.all(M.move(x, c[1] + sin(t * .4 + i) * .06, c[2]), M.size(c[3])), alpha: .93 * soft(9, 7.4, Math.abs(x)) }); });
        return list;
      },
      after: function (v) {   // подписи держатся за места
        var cw = v.el.clientWidth, ch = v.el.clientHeight;
        var top = 46 + (s.sel == null ? D.head : 0), list = D.tags.map(function (b) {   // head — место под часы городов над островом
          var i = b._i, tr = i === 3 && D.trucks[0], p = v.spot(tr ? [tr.at[0], tr.at[1] + 1.75, tr.at[2]] : TAG[i]), half = (b._w = b._w || b.offsetWidth) / 2 + 6;
          return { b: b, h: half, x: clamp(p[0], half, cw - half), y: clamp(p[1], top, ch - 8), z: p[2] };
        });
        function near(o, q) { return Math.abs(o.x - q.x) < o.h + q.h - 6 && Math.abs(o.y - q.y) < 47.5; }
        if (s.sel == null) {   // подписи не налезают друг на друга: сначала раздвигаем вверх, а упёрлись в верх — обратно вниз
          list.sort(function (a, b) { return b.y - a.y; }).forEach(function (q, i) { for (var n = 0; n < i; n++) if (near(list[n], q)) q.y = list[n].y - 48; });
          list.sort(function (a, b) { return a.y - b.y; }).forEach(function (q, i) { q.y = Math.max(top, q.y); for (var n = 0; n < i; n++) if (near(list[n], q)) q.y = list[n].y + 48; });
        }
        list.forEach(function (q) { q.b.style.transform = "translate(" + q.x.toFixed(1) + "px," + q.y.toFixed(1) + "px) translate(-50%,-100%)"; q.b.style.zIndex = String(100 - Math.round(q.z)); });
      },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function works() { var h = 12; try { h = +new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Shanghai", hour: "2-digit", hourCycle: "h23" }).format(new Date()); } catch (e) { /* считаем, что день */ } return h >= 9 && h < 18; }
    function go(i) {
      s.sel = i === s.sel ? null : i; s.used = true;
      var p = s.sel == null ? null : i === 3 && D.trucks[0] ? D.trucks[0].at : [TAG[i][0], .4, TAG[i][2]];
      s.lookTo = p ? [p[0], p[1] + .3, p[2]] : [0, .1, .1]; s.zTo = p ? 2.5 : 1; draw(); v.wake(); if (D.pick) D.pick(s.sel);
    }
    function draw() { D.tags.forEach(function (b) { b.setAttribute("aria-pressed", String(s.sel === b._i)); b.classList.toggle("off", s.sel != null && s.sel !== b._i); }); back.classList.toggle("hidden", s.sel == null && s.zTo <= 1.01); }
    s.wake = v.wake; s.zoom = function (k) { s.z = s.zTo = clamp(s.zTo * k, 1, 3.2); draw(); }; spin(v.el, s);
    v.el.addEventListener("dblclick", function () { s.zTo = s.zTo > 1.3 ? 1 : 1.8; if (s.zTo === 1) { s.sel = null; s.lookTo = [0, .1, .1]; } draw(); v.wake(); });
    box.addEventListener("keydown", function (e) { if (e.target === box) s.key(e); if (e.key === "Escape" && s.sel != null) go(s.sel); });
    var tags = document.createElement("div"), back = document.createElement("button"); tags.className = "w3-tags"; back.type = "button"; back.className = "rd-back hidden";
    back.addEventListener("click", function () { var had = s.sel != null; s.sel = null; s.zTo = 1; s.lookTo = [0, .1, .1]; draw(); v.wake(); if (had && D.pick) D.pick(null); });
    box.appendChild(v.el); box.appendChild(tags); box.appendChild(back);
    new MutationObserver(function () { v.wake(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
    return {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var sig = JSON.stringify([d.n, d.trucks.map(function (k) { return Math.round(k * 50); }), d.names]); if (D && D.sig === sig) { D.back = fail; D.pick = d.pick; return; }   // те же данные — камера остаётся, где была
        var m = new G.Mesh(), spot = [[-5.05, .05, 6.55], [-5.05, .05, 3.35], [-4.95, .06, .35], null, [6.75, .03, 7.0]];
        spot.forEach(function (p, i) { if (!p) return; var n = Math.min(12, d.n[i]), z = 0; for (var k = 0; k < n; k++) { var c = k < 6 ? k : k < 10 ? k - 6 : k - 10, L = k < 6 ? 0 : k < 10 ? 1 : 2, w = L ? 2 : 3; crate(m, p[0] + (Math.floor(c / w) - .5) * .3 + (hash(k, i) - .5) * .04, p[1] + L * .225, p[2] + (c % w - (w - 1) / 2) * .3, .28, (hash(i, k) - .5) * .35); z++; } });
        var old = D && D.cargo; D = { sig: sig, n: d.n, head: d.head || 0, cargo: m.p.length ? v.geo(m) : null, back: fail, pick: d.pick, tags: [], trucks: d.trucks.slice(0, 4).map(function (k) { return { d: AT[2] + .9 + (AT[4] - AT[2] - 1.8) * k, at: [0, 0, 0] }; }) };
        if (old) v.free(old);
        s.sel = null; s.lookTo = [0, .1, .1]; s.zTo = 1;
        box.setAttribute("aria-label", d.label || ""); back.textContent = window.t("rd_whole"); tags.textContent = "";
        d.names.forEach(function (n, i) {
          if (!n) return; var b = document.createElement("button"), x;
          b.type = "button"; b._i = i; b.className = "rd-stop" + (d.n[i] ? i === 4 ? " ok" : "" : " none"); b.setAttribute("aria-pressed", "false");
          if (d.n[i]) { x = document.createElement("b"); x.textContent = d.n[i]; b.appendChild(x); } x = document.createElement("span"); x.textContent = n; b.appendChild(x);
          b.addEventListener("click", function () { go(i); }); tags.appendChild(b); D.tags.push(b);
        });
        draw(); v.wake();
      }
    };
  }

  // =====================================================
  // КОРОБКА КЛИЕНТА
  // =====================================================
  var BW = 2.3, BH = 1.5, BD = 1.7;
  function art(d) {   // рисунок на картоне: 4 стенки в ряд, 1024 на стенку
    var W = 1024, H = 668, cv = document.createElement("canvas"), g, i, k; cv.width = 2048; cv.height = 1336; g = cv.getContext("2d");
    [[0, 0], [W, 0], [0, H], [W, H]].forEach(function (o, n) {
      g.save(); g.translate(o[0], o[1]); g.beginPath(); g.rect(0, 0, W, H); g.clip();
      var gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#D3A46C"); gr.addColorStop(1, "#BD8C55"); g.fillStyle = gr; g.fillRect(0, 0, W, H);
      for (i = 0; i < 1500; i++) { g.fillStyle = "rgba(" + (hash(i, n) > .5 ? "255,235,200" : "90,55,25") + "," + (.03 + hash(n, i) * .06) + ")"; g.fillRect(hash(i, n + 3) * W, hash(i, n + 9) * H, 6 + hash(i, n + 5) * 46, 1.4); }
      for (i = 0; i < W; i += 14) { g.fillStyle = "rgba(110,70,35,.05)"; g.fillRect(i, 0, 5, H); }
      g.fillStyle = "rgba(240,222,186,.62)"; if (n < 2) { g.fillRect(W / 2 - 62, 0, 124, 120); g.fillStyle = "rgba(255,255,255,.18)"; g.fillRect(W / 2 - 62, 0, 7, 120); }
      if (n === 0) {   // наклейка с кодом клиента
        g.translate(150, 158); g.rotate(-.018); g.shadowColor = "rgba(70,35,10,.35)"; g.shadowBlur = 16; g.shadowOffsetY = 6; g.fillStyle = "#FFFDF9"; round(g, 0, 0, 724, 424, 16); g.fill(); g.shadowColor = "transparent";
        g.fillStyle = "#C8102E"; round(g, 0, 0, 724, 86, 16); g.fill(); g.fillRect(0, 50, 724, 36); g.fillStyle = "#FFF"; g.font = "800 42px Geologica, system-ui, sans-serif"; g.textBaseline = "middle"; g.fillText("ULA", 34, 46); g.font = "600 30px Geologica, system-ui, sans-serif"; g.textAlign = "right"; g.fillText(fit(g, d.cargo || "FACTORY", 480), 690, 46); g.textAlign = "left";
        g.fillStyle = "#221B1C"; var f = 150; do { g.font = "800 " + f + "px Geologica, system-ui, sans-serif"; f -= 6; } while (g.measureText(d.code).width > 656 && f > 40); g.fillText(d.code, 32, 182);
        g.font = "500 36px Geologica, system-ui, sans-serif"; g.fillStyle = "#5C5052"; g.fillText(fit(g, d.name || "", 650), 34, 282);
        var x = 34; for (i = 0; x < 690; i++) { k = 3 + Math.floor(hash(i * 3, d.code.length + d.code.charCodeAt(d.code.length - 1)) * 4) * 2; g.fillStyle = i % 2 ? "#FFFDF9" : "#221B1C"; g.fillRect(x, 320, Math.min(k, 690 - x), 78); x += k; }
      } else if (n === 1) { sign(g, 250, 330); g.fillStyle = "rgba(122,62,28,.85)"; g.font = "800 128px Geologica, system-ui, sans-serif"; g.textAlign = "center"; g.fillText("ULA", 650, 390); g.font = "600 40px Geologica, system-ui, sans-serif"; g.fillText("FACTORY", 650, 480); g.textAlign = "left"; }
      else if (n === 2) { g.fillStyle = "rgba(122,62,28,.85)"; g.font = "800 190px Geologica, system-ui, sans-serif"; g.textAlign = "center"; g.fillText("ULA", 512, 400); g.textAlign = "left"; }
      else { sign(g, 380, 350); sign(g, 640, 350); }
      g.restore();
    });
    return cv;
  }
  function fit(g, s, w) { while (s.length > 3 && g.measureText(s).width > w) s = s.slice(0, -2).trim() + "…"; return s; }
  function round(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
  function sign(g, x, y) { g.save(); g.translate(x, y); g.strokeStyle = g.fillStyle = "rgba(122,62,28,.85)"; g.lineWidth = 9; round(g, -95, -110, 190, 220, 14); g.stroke(); [-42, 42].forEach(function (q) { g.fillRect(q - 9, -40, 18, 100); g.beginPath(); g.moveTo(q - 38, -30); g.lineTo(q, -84); g.lineTo(q + 38, -30); g.closePath(); g.fill(); }); g.fillRect(-70, 74, 140, 12); g.restore(); }

  function makePack() {
    var s = { yaw: -.5, pitch: .42, min: .12, max: 1.0 }, box = document.createElement("div"), D = {}, g = {}, open = 0, to = 0, bits = [], boom = -9, T = null, clock = 0;
    box.className = "w3 w3-box"; box.tabIndex = 0; box.setAttribute("role", "button");
    var v = G.view({
      radius: 4,
      build: function (v) {
        var m = new G.Mesh(), uv = [], w = BW / 2, h = BH, d = BD / 2;
        [[[-w, d], [w, d], 0], [[w, d], [w, -d], 1], [[w, -d], [-w, -d], 2], [[-w, -d], [-w, d], 3]].forEach(function (f) {
          var a = [f[0][0], 0, f[0][1]], b = [f[1][0], 0, f[1][1]], e = [b[0], h, b[2]], q = [a[0], h, a[2]], n = G.norm([f[1][1] - f[0][1], 0, f[0][0] - f[1][0]]), u = f[2] % 2 * .5, t = f[2] < 2 ? .5 : 0; if (n[0] * a[0] + n[2] * a[2] < 0) n = [-n[0], 0, -n[2]];
          m.quad(a, b, e, q, "#FFFFFF", 0, n); uv.push(u, t, u + .5, t, u + .5, t + .5, u, t, u + .5, t + .5, u, t + .5);
        });
        g.side = v.geo(m, uv);
        m = new G.Mesh(); [[-w, d, w, d], [w, d, w, -d], [w, -d, -w, -d], [-w, -d, -w, d]].forEach(function (f) { var k = .965; m.quad([f[0] * k, .06, f[1] * k], [f[2] * k, .06, f[3] * k], [f[2] * k, h, f[3] * k], [f[0] * k, h, f[1] * k], "#A87848", 0, G.norm([-(f[0] + f[2]), 0, -(f[1] + f[3])])); m.quad([f[0], h, f[1]], [f[2], h, f[3]], [f[2] * k, h, f[3] * k], [f[0] * k, h, f[1] * k], "#E2BC87", 0, [0, 1, 0]); }); m.quad([-w, .06, -d], [w, .06, -d], [w, .06, d], [-w, .06, d], "#8F6338", 0, [0, 1, 0]); m.quad([-w, 0, -d], [w, 0, -d], [w, 0, d], [-w, 0, d], CARD, 0, [0, -1, 0]); g.in = v.geo(m);
        function flap(L, W, tape) { var m = new G.Mesh(); m.box(0, -.012, W / 2, L, .024, W, "#CFA069", .006); if (tape) { m.box(0, -.013, W / 2, .28, .0265, W + .004, "#EAD5AC", 0); } return v.geo(m); }
        g.long = flap(BW - .02, BD / 2 - .006, true); g.short = flap(BD - .06, BW * .33);
        m = new G.Mesh(); seed = 11; for (var i = 0; i < 95; i++) { var x = (rnd() - .5) * (BW - .45), z = (rnd() - .5) * (BD - .4); m.at(M.all(M.move(x, .86 + rnd() * .2, z), M.ry(rnd() * 6), M.rx(rnd() * 2 - 1), M.rz(rnd() * 2 - 1)), function () { m.box(0, 0, 0, .42, .02, .3, mix("#FFFFFF", "#F4CFCF", rnd()), 0); }); } g.tissue = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, 1.25, .5, .85, WHITE, .035); m.box(0, .4, 0, 1.3, .16, .9, RED, .03); m.box(0, -.002, 0, .16, .57, .912, RED, .01); m.box(0, .39, 0, .165, .18, .915, "#F7F2EC", .01); m.box(0, .012, 0, 1.262, .4, .16, RED, .01); m.box(0, .395, 0, 1.31, .17, .16, "#F7F2EC", .01);
        [-1, 1].forEach(function (q) { m.at(M.all(M.move(q * .17, .66, 0), M.rz(q * .5)), function () { m.ball(0, 0, 0, .19, "#F7F2EC", .55, 14); }); }); m.ball(0, .62, 0, .09, "#EDE3DA", 1, 12); g.gift = v.geo(m);
        g.bit = ["#C8102E", "#2C9A68", "#F2C76A", "#FFFFFF"].map(function (c) { var m = new G.Mesh(); m.box(0, 0, 0, .1, .012, .06, c, 0); return v.geo(m); });
        m = new G.Mesh(); m.quad([-3.6, 0, -3.6], [-3.6, 0, 3.6], [3.6, 0, 3.6], [3.6, 0, -3.6], "#FFFFFF", 0, [0, 1, 0]); var fu = []; for (i = 0; i < 6; i++) fu.push(m.p[i * 3] / 3.6, m.p[i * 3 + 2] / 3.6); g.floor = v.geo(m, fu);
        v.sun = G.norm([-.72, .85, .3]);
      },
      frame: function (v, t, dt) {
        var mv = !still(); clock = t; v.night = 0; s.turn(dt);
        if (mv) { open += (to - open) * (1 - Math.pow(.02, dt)); if (Math.abs(to - open) < .001) open = to; } else open = to;
        v.live = mv && !v.weak; v.busy = open !== to || s.vy !== 0 || t - boom < 3.5;
        var idle = mv && !s.held && !s.used ? sin(t * .6) * .22 : 0; s.off = (s.off || 0) + (idle - (s.off || 0)) * .06;
        var asp = v.asp, dist = asp < 1 ? 9 / asp : asp < 1.5 ? 8.4 : 7.6, p = s.pitch + open * .16; dist *= 1 + open * .16; v.fov = .5; v.to = [0, .72 + open * .42, 0]; v.eye = [sin(s.yaw + s.off) * cos(p) * dist, v.to[1] + sin(p) * dist, cos(s.yaw + s.off) * cos(p) * dist];
        var hop = mv && D.open && to < .5 ? Math.max(0, sin(t * 2.2)) * Math.max(0, sin(t * 11)) * .05 : 0, B = M.move(0, hop, 0), w = BW / 2, d = BD / 2, a = soft(.0, .6, open) * 2.15, b = soft(.35, 1, open) * 2.0;
        var list = [{ g: g.side, m: B, mode: 1, tex: T, caster: 1 }, { g: g.in, m: B }];
        [[0, d, 0], [PI, d, 0]].forEach(function (q) { list.push({ g: g.long, m: M.all(B, M.ry(q[0]), M.move(0, BH + .014, d), M.rx(a), M.ry(PI)) }); });
        [PI / 2, -PI / 2].forEach(function (q) { list.push({ g: g.short, m: M.all(B, M.ry(q), M.move(0, BH - .014, w), M.rx(b), M.ry(PI)) }); });
        if (open > .02) { list.push({ g: g.tissue, m: B }); var up = soft(.45, 1, open); list.push({ g: g.gift, m: M.all(B, M.move(0, .52 + up * 1.0 + (mv ? sin(t * 1.7) * .035 * up : 0), 0), M.ry(.25 + (mv ? sin(t * .5) * .3 * up : 0)), M.rz(up * .07), M.size(.96)) }); }
        if (t - boom < 3.5) bits.forEach(function (q) { var u = t - boom, y = 1.6 + q.v[1] * u - 2.6 * u * u; if (y < .01) y = .01; list.push({ g: g.bit[q.c], m: M.all(M.move(q.v[0] * u * .8, y, q.v[2] * u * .8), M.ry(q.r * u * 3), M.rx(y > .02 ? q.r * u * 7 : 0)), alpha: soft(3.5, 2.6, u), noShadow: true }); });
        list.push({ g: g.floor, mode: 3, m: M.move(0, .002, 0) });
        return list;
      },
      lost: function () { if (D.back) D.back(); }
    });
    if (!v) return null;
    var hint = document.createElement("p"); hint.className = "w3-hint"; hint.setAttribute("aria-hidden", "true"); box.appendChild(v.el); box.appendChild(hint);
    function say() { hint.textContent = window.t(to ? "w3_close" : D.open ? "w3_open" : "w3_turn"); box.setAttribute("aria-label", (D.label || "") + (D.open ? ". " + hint.textContent : "")); if (D.open) box.setAttribute("aria-expanded", String(to > .5)); else box.removeAttribute("aria-expanded"); }
    function toggle() {
      s.used = true;
      if (!D.open) { s.vy = .16; if (still()) s.yaw += .8; v.wake(); return; }   // ещё в пути: коробка просто поворачивается
      to = to ? 0 : 1; if (to && !still()) { boom = clock + .35; bits = []; for (var i = 0; i < 54; i++) { var a = Math.random() * 6.28, r = .5 + Math.random() * 1.3; bits.push({ v: [cos(a) * r, 2.3 + Math.random() * 1.7, sin(a) * r], c: i % 4, r: Math.random() * 4 - 2 }); } }
      say(); v.wake();
    }
    s.wake = v.wake; s.tap = toggle; spin(v.el, s);
    box.addEventListener("keydown", function (e) { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } else s.key(e); });
    return {
      el: box, view: v, s: s, toggle: toggle,
      set: function (d, fail) {
        var key = [d.code, d.name, d.cargo].join("|"), same = D.key === key; if (!same || D.open !== d.open) { to = 0; }
        D = { key: key, open: !!d.open, label: d.label, back: fail };
        if (!same) { T = v.tex(art(d), T); if (document.fonts && document.fonts.load) document.fonts.load("800 40px Geologica").then(function () { if (D.key === key) { v.tex(art(d), T); v.wake(); } }, function () { /* шрифт не пришёл */ }); }
        say(); v.wake();
      }
    };
  }

  var made = {}, make = { road: makeRoad, parcel: makePack };
  function mount(kind, el, d, fail) {
    if (!G.ok()) return false;
    try {
      var x = made[kind] = made[kind] || make[kind]();
      if (!x) return false;
      x.set(d, function () { made[kind] = null; if (fail) fail(); });
      if (x.el.parentNode !== el) { el.textContent = ""; el.appendChild(x.el); x.view.draw(); }
      x.view.wake();
      return true;
    } catch (e) { console.warn("3D", e); return false; }
  }
  U.scene3d = {
    road: function (el, d, fail) { return mount("road", el, d, fail); }, parcel: function (el, d, fail) { return mount("parcel", el, d, fail); },
    mount: mount, add: function (kind, fn) { make[kind] = fn; }, get: function () { return made; },
    kit: { still: still, night: night, clamp: clamp, soft: soft, hash: hash, spin: spin, round: round, fit: fit, crate: crate }
  };
})(window.ULA);
