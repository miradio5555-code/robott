// =====================================================
// ULA FACTORY — герой игры «Путь к цели» (раздел «Мои цели»): тело, лицо, одежда, спутники и движения. Всё собрано из кода.
// Герой общий для всех стран: путешественник с рюкзаком. Цвет кожи, волосы и одежду человек выбирает сам.
//
// U.heroKit.make(v) → { draw(список, где, вид, движение), friend(список, где, кто, t, ход, лежит) }
//   где — матрица; вид — { hat, coat, skin 0…4, hair 0…3, girl, grow 0…1 (ребёнок → взрослый), traits [черты от настоящих дел] }; лицом герой смотрит вдоль +z, ноги на y = 0, рост около 1,9.
// U.heroKit.pose(имя, t, ход) → углы суставов: idle, run, strike, cheer, sit, jump, wave. U.heroKit.blend(из, в, доля).
// Одежда: HATS, COATS, FRIENDS. Рисует js/gl3.js, мир — js/heroworld.js, правила игры — js/hero.js.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, M = G.M, sin = Math.sin, cos = Math.cos, PI = Math.PI;
  var RED = "#C8102E", WHITE = "#FAF6F0", GOLD = "#E2AE45", BOOT = "#F4EFE9", PANT = "#6B6460";
  var HATS = ["none", "cap", "straw", "beanie", "phones", "crown"], FRIENDS = ["", "panda", "leopard", "dragon"];
  var SKINS = ["#F7D3B5", "#EDBE95", "#CF9668", "#9C6644", "#6B432E"], HAIRS = ["#2B211F", "#6B4128", "#D9A95B", "#A9482B"];
  // куртка: цвет, отделка, шарф
  var COATS = { red: ["#D2233C", "#FAF6F0", "#F0B843"], green: ["#2F9468", "#FAF6F0", "#D2233C"], white: ["#F6F0E8", "#D2233C", "#D2233C"], black: ["#454043", "#F0B843", "#D2233C"] };

  // ---------- гладкие формы ----------
  function face(m, P, N, C, glow) {   // треугольник со своей нормалью и цветом в каждой точке; порядок точек — наружу
    var a = P[0], b = P[1], d = P[2], u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    var f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], s = 0;
    for (var i = 0; i < 3; i++) s += f[i] * (N[0][i] + N[1][i] + N[2][i]);
    (s < 0 ? [0, 2, 1] : [0, 1, 2]).forEach(function (k) { m.v(P[k], N[k], C[k], glow); });
  }
  // тело вращения: L — [[высота, радиус, цвет?], …] снизу вверх; kx, kz — сплюснуть
  function lathe(m, L, seg, col, kx, kz, glow) {
    kx = kx || 1; kz = kz || 1; col = G.rgb(col);
    var N = L.map(function (p, i) { var a = L[Math.max(0, i - 1)], b = L[Math.min(L.length - 1, i + 1)], y = b[0] - a[0], r = b[1] - a[1], l = Math.hypot(y, r) || 1; return [y / l, -r / l]; });
    function at(i, j) { var a = j / seg * 2 * PI; return { p: [sin(a) * L[i][1] * kx, L[i][0], cos(a) * L[i][1] * kz], n: G.norm([sin(a) * N[i][0] / kx, N[i][1], cos(a) * N[i][0] / kz]) }; }
    for (var i = 0; i < L.length - 1; i++) for (var j = 0; j < seg; j++) {
      var a = at(i, j), b = at(i, j + 1), d = at(i + 1, j + 1), e = at(i + 1, j), c = L[i][2] ? G.rgb(L[i][2]) : col;
      if (L[i][1] > 0) face(m, [a.p, b.p, d.p], [a.n, b.n, d.n], [c, c, c], glow);
      if (L[i + 1][1] > 0) face(m, [a.p, d.p, e.p], [a.n, d.n, e.n], [c, c, c], glow);
    }
    return m;
  }
  function egg(m, x, y, z, rx, ry, rz, col, seg, turn) { m.at(M.all(M.move(x, y, z), turn || M.id(), M.size(rx, ry, rz)), function () { m.ball(0, 0, 0, 1, col, 1, seg || 14); }); return m; }
  function limb(m, len, r0, r1, col) { return lathe(m, [[-len - r1, 0], [-len - r1 * .7, r1 * .72], [-len, r1], [-len * .5, (r0 + r1) / 2 * 1.04], [0, r0], [r0 * .7, r0 * .72], [r0, 0]], 14, col); }

  // ---------- головные уборы: начало — середина головы ----------
  var HAT = {
    none: function (m) { m.box(0, .3, 0, .001, .001, .001, RED, 0); },
    cap: function (m) {   // кепка с козырьком
      lathe(m, [[.07, .284], [.12, .29], [.2, .27], [.29, .19], [.335, .08], [.345, 0]], 26, RED); lathe(m, [[.065, .287], [.075, .296], [.105, .296], [.115, .288]], 26, "#9C1226"); egg(m, 0, .348, 0, .025, .014, .025, WHITE, 8);
      for (var i = -6; i < 6; i++) { var a = i / 6 * 1.05, b = (i + 1) / 6 * 1.05, y = function (q) { return .085 - cos(q) * .012; }; function P(q, r, d) { return [sin(q) * (r === 1 ? .285 : .33), (r === 1 ? .09 : .055) + d, cos(q) * (r === 1 ? .275 : .3) + (r === 1 ? 0 : .2 * cos(q * 1.1))]; } m.quad(P(a, 1, .012), P(b, 1, .012), P(b, 2, .012), P(a, 2, .012), RED, 0, [0, 1, .15]); m.quad(P(a, 1, -.008), P(b, 1, -.008), P(b, 2, -.008), P(a, 2, -.008), "#9C1226", 0, [0, -1, 0]); m.quad(P(a, 2, -.008), P(b, 2, -.008), P(b, 2, .012), P(a, 2, .012), WHITE, 0, [sin(a), 0, cos(a)]); }
      m.at(M.all(M.move(0, .19, .268), M.rx(-.45)), function () { m.cyl(0, -.045, 0, .001, .001, .001, 4, WHITE); m.box(0, -.045, 0, .1, .09, .014, WHITE, .01); m.box(0, -.025, .008, .05, .05, .01, RED, .006); });
    },
    straw: function (m) {   // соломенная шляпа с лентой
      lathe(m, [[.085, .29], [.17, .27], [.27, .23], [.315, .14], [.33, 0]], 28, "#E9C987"); lathe(m, [[.075, .3], [.1, .297], [.15, .284], [.165, .27]], 28, RED);
      lathe(m, [[.07, .2], [.045, .3], [.03, .42], [.05, .5], [.062, .5], [.052, .42], [.075, .3], [.09, .2]], 32, "#E3C07A"); [.34, .42, .49].forEach(function (r, i) { lathe(m, [[[.058, .046, .058][i], r - .006], [[.066, .054, .066][i], r], [[.06, .048, .06][i], r + .006]], 32, "#C79C55"); });
      egg(m, .27, .125, .09, .045, .03, .045, WHITE, 8); egg(m, .285, .125, .09, .02, .02, .02, GOLD, 6);
    },
    beanie: function (m) {   // вязаная шапка с помпоном
      for (var i = 0; i < 22; i++) { var a = i / 22 * 2 * PI; egg(m, sin(a) * .277, .085, cos(a) * .268, .044, .062, .04, i % 2 ? WHITE : "#EFE4D8", 8); }
      lathe(m, [[.1, .28], [.2, .265], [.3, .19], [.36, .08], [.375, 0]], 26, "#2F9468"); lathe(m, [[.19, .268], [.2, .276], [.235, .258], [.245, .243]], 26, WHITE);
      for (i = 0; i < 16; i++) { a = i * 2.4; var r = Math.sqrt(1 - Math.pow(1 - (i + .5) / 8, 2)); egg(m, sin(a) * r * .06, .43 + (1 - (i + .5) / 8) * .06, cos(a) * r * .06, .042, .042, .042, i % 3 ? WHITE : "#EFE4D8", 6); }
    },
    phones: function (m) {
      for (var i = 0; i < 18; i++) { var a = -PI / 2 + i / 17 * PI; m.at(M.all(M.move(sin(a) * .315, .02 + cos(a) * .325, -.01), M.rz(-a)), function () { m.box(0, -.014, 0, .068, .034, .07, "#454043", .012); }); }
      [-1, 1].forEach(function (s) { m.at(M.all(M.move(s * .29, 0, -.01), M.rz(PI / 2)), function () { m.cyl(0, -.045, 0, .105, .105, .09, 22, RED, true); m.cyl(0, s < 0 ? .045 : -.06, 0, .062, .062, .015, 18, WHITE, true); }); });
    },
    crown: function (m) {
      lathe(m, [[.13, .272], [.14, .285], [.19, .285], [.2, .272]], 26, GOLD);
      for (var i = 0; i < 9; i++) m.at(M.ry(i / 9 * 2 * PI), function () { m.at(M.all(M.move(0, .19, .272), M.rx(.14)), function () { m.cyl(0, 0, 0, .085, 0, .15, 4, "#EDBE58"); egg(m, 0, .16, 0, .024, .024, .024, i % 2 ? RED : WHITE, 8); }); egg(m, 0, .165, .285, .02, .022, .012, i % 2 ? "#2F9468" : RED, 8); });
    }
  };

  // ---------- тело ----------
  function build(v) {
    var g = { hat: {}, coat: {} }, m, geo = function (fn) { var x = new G.Mesh(); fn(x); return v.geo(x); };
    HATS.forEach(function (k) { g.hat[k] = geo(HAT[k]); });
    Object.keys(COATS).forEach(function (k) {
      var c = COATS[k], o = g.coat[k] = {};
      o.body = geo(function (m) {
        lathe(m, [[-.12, .19], [-.1, .212, c[1]], [-.055, .216], [-.05, .222], [.05, .218], [.16, .208], [.28, .207], [.39, .192], [.45, .15], [.5, .085], [.52, 0]], 28, c[0], 1, .82);
        [.045, .165, .285].forEach(function (y) { lathe(m, [[y - .008, .211 - y * .03], [y, .205 - y * .03], [y + .008, .211 - y * .03]], 28, G.mix(c[0], "#000000", .16), 1, .82); });   // стёжка
        for (var i = 0; i < 11; i++) { var y = -.09 + i * .047, r = (y < .3 ? .215 - Math.max(0, y) * .03 : .207 - (y - .3) * .16) * .82; m.box(0, y, r, .034, .036, .014, i % 2 ? c[1] : G.mix(c[1], "#000000", .1), .004); }   // молния
        [-1, 1].forEach(function (s) { m.at(M.all(M.move(s * .115, .03, .152), M.ry(s * .62)), function () { m.box(0, 0, 0, .085, .014, .016, c[1], .005); }); });
        m.at(M.all(M.move(.115, .26, .145), M.ry(.6)), function () { m.box(0, 0, 0, .075, .055, .014, c[1], .008); m.box(0, .013, .004, .03, .028, .014, c[2], .006); });   // нашивка
        lathe(m, [[.4, .13], [.415, .168], [.455, .182], [.5, .168], [.535, .125], [.54, .09]], 24, c[2], 1, .9);   // шарф
        for (i = 0; i < 9; i++) { var a = i * .7; egg(m, sin(a) * .15, .465 + (i % 2) * .025, cos(a) * .135, .052, .034, .045, G.mix(c[2], i % 2 ? "#FFFFFF" : "#000000", .08), 8); }
        m.at(M.all(M.move(.075, .44, .15), M.rx(-.1), M.rz(.12)), function () { m.box(0, -.2, 0, .085, .22, .03, c[2], .012); m.box(0, -.165, .001, .087, .03, .032, c[1], .004); for (var q = -2; q < 3; q++) m.box(q * .018, -.235, 0, .009, .04, .012, c[2], .002); });
      });
      o.arm = geo(function (m) { limb(m, .2, .084, .068, c[0]); });
      o.fore = geo(function (m) { limb(m, .15, .068, .062, c[0]); lathe(m, [[-.19, .055], [-.185, .068], [-.14, .07], [-.135, .062]], 14, c[1]); });
    });
    g.thigh = geo(function (m) { limb(m, .25, .092, .075, PANT); });
    g.shin = geo(function (m) { limb(m, .16, .075, .066, PANT); lathe(m, [[-.2, .066], [-.19, .074], [-.155, .074], [-.145, .066]], 14, "#837B76"); lathe(m, [[-.27, .07], [-.21, .066], [-.19, .05]], 12, RED); egg(m, 0, -.252, .05, .078, .062, .132, RED, 16); egg(m, 0, -.262, .135, .062, .045, .052, BOOT, 12); m.box(0, -.316, .048, .142, .036, .265, BOOT, .014); [0, .035, .07].forEach(function (z) { m.box(0, -.2 - z * .28, .06 + z, .07, .012, .014, BOOT, .004); }); });
    g.hand = SKINS.map(function (SKIN) { return geo(function (m) { egg(m, 0, -.225, .005, .052, .06, .047, SKIN, 12); egg(m, 0, -.21, .045, .019, .031, .019, SKIN, 8); }); });
    g.head = SKINS.map(function (SKIN, k) { return geo(function (m) {
      egg(m, 0, 0, 0, .262, .262, .25, SKIN, 34);
      m.cyl(0, -.32, 0, .075, .075, .12, 14, SKIN, true);
      [-1, 1].forEach(function (s) { egg(m, s * .258, -.02, 0, .035, .055, .045, SKIN, 10); egg(m, s * .15, -.085, .2, .042, .026, .02, G.mix(SKIN, "#E8544A", k > 2 ? .2 : .38), 10, M.ry(s * .6)); });
      egg(m, 0, -.045, .252, .026, .024, .026, G.mix(SKIN, "#B5542F", .16), 10);
    }); });
    g.hair = HAIRS.map(function (HAIR) { return geo(function (m) {
      egg(m, 0, .035, -.035, .28, .27, .264, HAIR, 26);
      for (var i = -4; i <= 4; i++) m.at(M.all(M.move(i * .054, .165 - i * i * .006, .2 - Math.abs(i) * .02), M.rz(-.35 - i * .05), M.rx(.25)), function () { egg(m, 0, 0, 0, .046, .062, .04, G.mix(HAIR, "#FFFFFF", (i + 4) % 3 * .035), 9); });
      [-1, 1].forEach(function (s) { egg(m, s * .245, .02, .06, .03, .075, .045, HAIR, 8); }); egg(m, .02, .29, -.02, .1, .04, .09, HAIR, 10); egg(m, -.06, .305, .02, .04, .03, .05, HAIR, 8);
    }); });
    g.eyes = geo(function (m) { [-1, 1].forEach(function (s) { egg(m, s * .094, 0, .232, .029, .043, .018, "#2A1B18", 14); egg(m, s * .094 + .01, .015, .247, .0095, .012, .006, "#FFFFFF", 8); }); });
    g.brows = HAIRS.map(function (HAIR) { return geo(function (m) { [-1, 1].forEach(function (s) { m.at(M.all(M.move(s * .096, 0, .236), M.ry(s * .35), M.rz(-s * .12)), function () { m.box(0, 0, 0, .075, .017, .016, G.mix(HAIR, "#000000", .2), .006); }); }); }); });
    g.smile = geo(function (m) { for (var i = -4; i <= 4; i++) egg(m, i * .0135, -.146 + i * i * .0018, .222 - Math.abs(i) * .0022, .0095, .0075, .008, "#9A3A34", 6); });
    g.laugh = geo(function (m) { egg(m, 0, -.143, .212, .056, .04, .02, "#7E2028", 16); egg(m, 0, -.124, .222, .044, .012, .014, "#FFFFFF", 12); });
    g.braids = HAIRS.map(function (HAIR) { return geo(function (m) { egg(m, 0, .1, -.29, .06, .06, .05, RED, 10); for (var i = 0; i < 7; i++) egg(m, Math.sin(i * .9) * .012, .075 - i * .058, -.335 - Math.sin(i / 6 * PI) * .06, .088 - i * .008, .062, .075 - i * .007, G.mix(HAIR, "#FFFFFF", i % 2 * .05), 10); [-1, 1].forEach(function (s) { egg(m, s * .262, .0, .07, .034, .13, .05, HAIR, 9); egg(m, s * .272, -.09, .01, .013, .02, .013, GOLD, 8); }); }); });
    // черты, которые даёт настоящая жизнь: очки, повязка, сердце, кошелёк, флажок, плащ
    g.trait = {
      glasses: geo(function (m) { [-1, 1].forEach(function (s) { for (var i = 0; i < 16; i++) { var a = i / 16 * 2 * PI, b = (i + 1) / 16 * 2 * PI, R = .066, w = .009; m.quad([s * .094 + cos(a) * R, sin(a) * R + .018, .262], [s * .094 + cos(b) * R, sin(b) * R + .018, .262], [s * .094 + cos(b) * (R + w), sin(b) * (R + w) + .018, .262], [s * .094 + cos(a) * (R + w), sin(a) * (R + w) + .018, .262], "#3B3134", 0, [0, 0, 1]); m.quad([s * .094 + cos(a) * (R + w), sin(a) * (R + w) + .018, .262], [s * .094 + cos(b) * (R + w), sin(b) * (R + w) + .018, .262], [s * .094 + cos(b) * (R + w), sin(b) * (R + w) + .018, .244], [s * .094 + cos(a) * (R + w), sin(a) * (R + w) + .018, .244], "#3B3134", 0, [cos(a), sin(a), 0]); } m.at(M.all(M.move(s * .165, .02, .25), M.ry(s * 1.18)), function () { m.box(0, 0, -.0, .01, .012, .01, "#3B3134", 0); m.box(s * .1, 0, 0, .2, .013, .01, "#3B3134", .002); }); }); m.box(0, .022, .257, .042, .01, .01, "#3B3134", .002); }),
      band: geo(function (m) { lathe(m, [[-.125, .066], [-.12, .074], [-.075, .075], [-.07, .067]], 16, WHITE); lathe(m, [[-.107, .0755], [-.104, .077], [-.09, .077], [-.087, .0755]], 16, RED); }),
      heart: geo(function (m) { m.at(M.all(M.move(-.105, .295, .168), M.ry(-.52)), function () { [-1, 1].forEach(function (s) { egg(m, s * .019, .012, 0, .026, .026, .014, "#F0405A", 10); }); m.at(M.rz(PI / 4), function () { m.box(0, -.03, 0, .042, .042, .022, "#F0405A", .006); }); }); }),
      pouch: geo(function (m) { m.box(0, .0, 0, .001, .001, .001, GOLD, 0); m.at(M.move(-.15, .02, .12), function () { egg(m, 0, -.045, 0, .062, .066, .045, "#A5683A", 14); lathe(m, [[.0, .03], [.02, .024], [.04, .036]], 10, "#8A5230"); lathe(m, [[.012, .029], [.018, .032], [.026, .029]], 10, GOLD); m.at(M.all(M.move(0, -.04, .045), M.rx(PI / 2)), function () { m.cyl(0, -.005, 0, .026, .026, .012, 14, GOLD, true); }); }); }),
      flag: geo(function (m) { m.cyl(.12, .3, -.36, .011, .009, .78, 7, "#5B4230", true); egg(m, .12, 1.09, -.36, .02, .02, .02, GOLD, 8); for (var i = 0; i < 6; i++) { var P = function (q, y) { return [.12, y - q * .012, -.37 - q * .062 + 0 * y]; }, c = RED; [1, -1].forEach(function (s) { m.quad([.12 + s * .004 + sin(i * .9) * .02, .82, -.37 - i * .062], [.12 + s * .004 + sin(i * .9 + .9) * .02, .82, -.432 - i * .062], [.12 + s * .004 + sin(i * .9 + .9) * .02, 1.05, -.432 - i * .062], [.12 + s * .004 + sin(i * .9) * .02, 1.05, -.37 - i * .062], c, 0, [s, 0, 0]); }); } }),
      cape: geo(function (m) { for (var i = 0; i < 8; i++) for (var j = 0; j < 7; j++) { var P = function (u, w) { var a = (u / 8 - .5) * (1.5 + w * .05), r = .2 + w * .035 + sin(u * 1.7) * .012 * w / 3; return [sin(a) * r * 1.12, .44 - w * .098, -cos(a) * r - .012 - w * .03]; }, A = P(i, j), B = P(i + 1, j), C = P(i + 1, j + 1), E = P(i, j + 1), n = [sin((i / 8 - .44) * 1.5), .15, -1]; m.quad(A, B, C, E, j === 6 ? GOLD : "#8E1B4A", 0, n); m.quad(A, B, C, E, "#6B1438", 0, [-n[0], -.1, 1]); } })
    };
    // рюкзак: карман, коврик сверху, фляга, посылка на ремне
    g.pack = geo(function (m) {
      m.box(0, -.04, -.275, .34, .42, .2, "#8C6B4F", .07); m.box(0, .28, -.28, .35, .12, .215, "#7A5A40", .05); m.box(0, .02, -.385, .24, .19, .07, "#A5825F", .03); m.box(0, .17, -.4, .25, .05, .06, "#7A5A40", .015);
      [-.09, .09].forEach(function (x) { m.box(x, .1, -.425, .024, .15, .02, "#5B4230", .005); m.box(x, .13, -.437, .036, .036, .012, GOLD, .006); });
      m.at(M.all(M.move(-.25, .47, -.28), M.rz(-PI / 2)), function () { m.cyl(0, 0, 0, .078, .078, .5, 20, "#2F9468", true); m.cyl(0, -.004, 0, .05, .05, .508, 16, "#8CC4A6", true); m.cyl(0, -.008, 0, .022, .022, .516, 12, "#2F9468", true); [.1, .37].forEach(function (y) { m.cyl(0, y, 0, .083, .083, .03, 20, "#5B4230", true); }); });
      m.cyl(-.215, -.03, -.27, .045, .045, .16, 14, "#F0B843", true); m.cyl(-.215, .13, -.27, .026, .026, .045, 12, WHITE, true);
      m.box(.225, -.03, -.27, .1, .13, .14, "#D3A36C", .012); m.box(.225, -.03, -.27, .103, .132, .03, RED, .002);
      [-1, 1].forEach(function (s) { m.at(M.move(s * .115, .2, .02), function () { m.box(0, -.02, .148, .034, .22, .012, "#5B4230", .004); m.box(0, .2, -.03, .036, .018, .28, "#5B4230", .006); }); });
    });
    // зонт: купол из восьми клиньев, ручка — в руке героя
    g.brolly = geo(function (m) { for (var i = 0; i < 8; i++) for (var j = 0; j < 4; j++) { var P = function (a, r) { return [sin(a) * r * .82, .98 - Math.pow(r, 2.2) * .3 - (1 - Math.abs(Math.cos(4 * a))) * r * r * .05 * -1, cos(a) * r * .82]; }, a = i / 8 * 2 * PI, b = (i + 1) / 8 * 2 * PI, c = i % 2 ? WHITE : RED, r0 = j / 4, r1 = (j + 1) / 4; m.quad(P(a, r1), P(b, r1), P(b, r0 + .001), P(a, r0 + .001), c, 0, [sin((a + b) / 2) * r1 * .7, 1, cos((a + b) / 2) * r1 * .7]); m.quad(P(a, r1).map(low), P(b, r1).map(low), P(b, r0 + .001).map(low), P(a, r0 + .001).map(low), G.mix(c, "#5A2A2A", .3), 0, [0, -1, 0]); } function low(q, i) { return i === 1 ? q - .012 : q; } m.cyl(0, -.12, 0, .013, .013, 1.14, 8, "#5B4230", true); egg(m, 0, 1.04, 0, .02, .03, .02, GOLD, 8); egg(m, 0, -.13, .02, .02, .02, .04, "#5B4230", 8); });
    return g;
  }

  // ---------- движения: углы суставов ----------
  // y — подъём тела, lean — наклон вперёд, twist/roll — поворот и крен, tL kL — бедро и колено, aL eL sL — плечо, локоть, в сторону, hp hy — голова
  function base() { return { y: 0, lean: 0, twist: 0, roll: 0, tL: 0, tR: 0, kL: .05, kR: .05, aL: .06, aR: .06, eL: -.25, eR: -.25, sL: .16, sR: .16, hp: 0, hy: 0, joy: 0 }; }
  function pose(name, t, go) {
    var p = base(), a, b, k;
    if (name === "run") {
      a = go; b = sin(a);
      p.y = Math.abs(cos(a)) * .075 - .035; p.lean = .2; p.twist = b * .16; p.roll = cos(a) * .03;
      p.tL = -b * .92 - .16; p.tR = b * .92 - .16; p.kL = .35 + Math.max(0, cos(a)) * 1.15; p.kR = .35 + Math.max(0, -cos(a)) * 1.15;
      p.aL = b * .95; p.aR = -b * .95; p.eL = p.eR = -1.25; p.sL = p.sR = .2; p.hp = -.1; p.hy = -b * .1;
    } else if (name === "strike") {   // замах → прыжок → удар двумя руками; t — секунды с начала
      if (t < .3) { k = t / .3; p.y = -.14 * k; p.lean = -.18 * k; p.tL = p.tR = -.55 * k; p.kL = p.kR = 1.1 * k; p.aL = p.aR = -2.9 * k; p.eL = p.eR = -.5; p.hp = -.15; }
      else if (t < .5) { k = (t - .3) / .2; p.y = .42 * sin(k * PI * .75); p.lean = -.25 + .75 * k; p.tL = -.9; p.tR = .3; p.kL = 1.2; p.kR = .9; p.aL = p.aR = -3 + 2 * k; p.eL = p.eR = -.2; p.joy = 1; }
      else { k = Math.min(1, (t - .5) / .45); p.y = -.16 * (1 - k); p.lean = .55 * (1 - k); p.tL = -.8 * (1 - k); p.tR = .1; p.kL = 1 * (1 - k); p.kR = .5 * (1 - k); p.aL = p.aR = -.9 * (1 - k); p.eL = p.eR = -.2; p.joy = 1; }
    } else if (name === "cheer") {
      a = Math.abs(sin(t * 5.2)); p.y = a * .3; p.tL = p.tR = -a * .35; p.kL = p.kR = .1 + a * .7; p.aL = -2.75 + sin(t * 10) * .18; p.aR = -2.75 - sin(t * 10) * .18; p.sL = p.sR = .42; p.eL = p.eR = -.3; p.hp = -.16; p.joy = 1; p.twist = sin(t * 2.6) * .25;
    } else if (name === "jump") {
      k = Math.min(1, t / .75); p.y = sin(k * PI) * .55; p.tL = -.7 * sin(k * PI); p.tR = .35 * sin(k * PI); p.kL = p.kR = .1 + .9 * sin(k * PI); p.aL = -2.2 * sin(k * PI); p.aR = -1.6 * sin(k * PI); p.sL = p.sR = .5; p.joy = 1;
    } else if (name === "wave") {
      p.aR = -2.7; p.sR = .35 + sin(t * 9) * .3; p.eR = -.35; p.roll = .05; p.hy = -.12; p.joy = 1; p.y = sin(t * 2) * .006;
    } else if (name === "sit") {   // у костра: читает и покачивается
      p.y = -.36 + sin(t * 1.5) * .008; p.lean = .1; p.tL = p.tR = -1.5; p.kL = 1.42; p.kR = 1.34; p.aL = p.aR = -.82; p.eL = p.eR = -.95; p.sL = p.sR = .02; p.hp = .2 + sin(t * .5) * .03; p.hy = sin(t * .35) * .08;
    } else {
      p.y = sin(t * 2) * .009; p.lean = sin(t * 2) * .012; p.aL = .05 + sin(t * 2) * .03; p.aR = .05 - sin(t * 2) * .03; p.sL = p.sR = .15 + sin(t * 2) * .012;
      p.hy = sin(t * .7) * .16 + sin(t * .31) * .2; p.hp = sin(t * .9) * .035; p.twist = sin(t * .5) * .05;
    }
    return p;
  }
  function blend(a, b, k) { var o = {}; for (var i in b) o[i] = a[i] + (b[i] - a[i]) * k; return o; }

  // ---------- спутники ----------
  function pets(v) {
    var g = {}, geo = function (fn) { var x = new G.Mesh(); fn(x); return v.geo(x); };
    g.panda = geo(function (m) {
      var w = "#FBF8F4", b = "#3A3234";
      egg(m, 0, .32, -.02, .21, .2, .28, w, 20); egg(m, 0, .36, .12, .215, .175, .13, b, 16); egg(m, 0, .56, .24, .215, .19, .18, w, 22); egg(m, 0, .5, .39, .085, .06, .055, "#FFFFFF", 12);
      egg(m, 0, .53, .44, .028, .019, .016, b, 8); egg(m, 0, .34, -.29, .05, .05, .04, w, 8);
      [-1, 1].forEach(function (s) { egg(m, s * .155, .72, .18, .07, .068, .04, b, 12); m.at(M.all(M.move(s * .088, .575, .385), M.rz(s * .55)), function () { egg(m, 0, 0, 0, .042, .056, .026, b, 12); }); egg(m, s * .084, .583, .41, .015, .018, .01, "#FFFFFF", 8); egg(m, s * .15, .49, .345, .032, .018, .015, "#F0A79B", 8); });
      m.at(M.all(M.move(.0, .4, .3), M.rz(.0)), function () { lathe(m, [[-.02, .16], [0, .185], [.03, .185], [.05, .16]], 18, RED, 1, .8); });
    });
    g.pandaLeg = geo(function (m) { limb(m, .15, .078, .068, "#3A3234"); egg(m, 0, -.185, .02, .075, .045, .085, "#3A3234", 10); });
    g.cat = geo(function (m) {
      var c = "#EFEAE4", d = "#5E5452", i;
      egg(m, 0, .3, -.02, .15, .15, .27, c, 18); egg(m, 0, .3, .13, .125, .15, .13, "#FBF8F4", 14); egg(m, 0, .5, .24, .165, .15, .15, c, 20); egg(m, 0, .455, .36, .08, .055, .055, "#FFFFFF", 12);
      egg(m, 0, .485, .412, .022, .016, .014, "#C46A66", 8);
      [-1, 1].forEach(function (s) { egg(m, s * .115, .635, .2, .05, .055, .03, c, 10); egg(m, s * .115, .632, .222, .028, .034, .018, "#E8B5AE", 8); egg(m, s * .07, .53, .378, .023, .03, .014, "#26343A", 12); egg(m, s * .07 + .007, .54, .39, .007, .008, .005, "#FFFFFF", 6); });
      for (i = 0; i < 26; i++) { var a = i * 2.4, z = -.24 + (i % 9) * .045, r = .15 * Math.sqrt(Math.max(.1, 1 - Math.pow((z + .02) / .27, 2))); if (cos(a) < -.35) continue; egg(m, sin(a) * r, .3 + cos(a) * r, z, .024, .024, .024, d, 6); }
      for (i = 0; i < 7; i++) egg(m, sin(i * 1.7) * .1, .61 + cos(i * 2.1) * .02, .2 + cos(i * 1.7) * .05, .018, .014, .018, d, 6);
      lathe(m, [[.36, .12], [.37, .135], [.395, .135], [.405, .12]], 18, RED, 1, 1);
    });
    g.catLeg = geo(function (m) { limb(m, .16, .055, .045, "#EFEAE4"); egg(m, 0, -.19, .02, .052, .035, .065, "#FFFFFF", 10); });
    g.catTail = geo(function (m) { egg(m, 0, 0, 0, .046, .046, .062, "#EFEAE4", 10); lathe(m, [[-.012, .046], [0, .05], [.012, .046]], 10, "#5E5452"); });
    g.drSeg = geo(function (m) { egg(m, 0, 0, 0, .105, .1, .1, RED, 14); egg(m, 0, -.03, .0, .08, .08, .085, "#F6C95F", 12); m.at(M.move(0, .09, 0), function () { m.cyl(0, 0, 0, .035, 0, .09, 5, GOLD); }); });
    g.drHead = geo(function (m) {
      egg(m, 0, 0, 0, .155, .14, .16, RED, 18); egg(m, 0, -.035, .14, .11, .075, .1, "#E0303F", 14); egg(m, 0, -.085, .11, .095, .04, .1, "#F6C95F", 12);
      [-1, 1].forEach(function (s) { egg(m, s * .075, .085, .09, .045, .05, .035, "#FFFFFF", 12); egg(m, s * .078, .087, .118, .022, .028, .014, "#2A1B18", 10); egg(m, s * .045, .0, .225, .016, .013, .013, "#7E0E1C", 6); m.at(M.all(M.move(s * .07, .11, -.04), M.rx(-.6), M.rz(-s * .3)), function () { m.cyl(0, 0, 0, .022, .006, .19, 7, GOLD, true); }); m.at(M.all(M.move(s * .1, -.03, .18), M.rz(-s * 1.2), M.rx(-.5)), function () { m.cyl(0, 0, 0, .009, .002, .24, 5, GOLD, true); }); });
      for (var i = 0; i < 7; i++) { var a = -1.2 + i * .4; egg(m, sin(a) * .13, cos(a) * .1, -.12, .04, .055, .05, GOLD, 8); }
    });
    return g;
  }

  function make(v) {
    var g = build(v), pg = null;
    function draw(list, at, look, p, t, wet) {
      var c = g.coat[look.coat] || g.coat.red, HIP = .63, blink = (t % 3.7) < .12 ? .12 : 1, sk = g.head[look.skin] ? look.skin : 1, hr = g.hair[look.hair] ? look.hair : 0;
      if (p.joy > .5) blink = Math.min(blink, .55);
      function add(geo, m) { list.push({ g: geo, m: m }); }
      var gw = look.grow == null ? 1 : look.grow, big = 1.24 - .24 * gw, tr = look.traits || []; at = M.mul(at, M.size(.66 + .36 * gw + .03 * gw * gw, .64 + .4 * gw, .66 + .36 * gw + .03 * gw * gw));   // ребёнок ниже, и голова у него больше
      var hip = M.all(at, M.move(0, HIP + p.y, 0), M.ry(p.twist), M.rz(p.roll)), top = M.all(hip, M.rx(p.lean));
      add(c.body, top); add(g.pack, M.mul(top, M.move(0, sin(t * 9) * .004, 0)));
      [["L", 1], ["R", -1]].forEach(function (q) {
        var s = q[1], um = wet > .02 && q[0] === "R", leg = M.all(hip, M.move(s * .095, -.03, 0), M.rx(p["t" + q[0]]));
        var arm = M.all(top, M.move(s * .21, .385, 0), M.rz(s * p["s" + q[0]]), M.rx(um ? p.aR + (-.75 - p.aR) * wet : p["a" + q[0]])), fore = M.all(arm, M.move(0, -.205, 0), M.rx(um ? p.eR + (-1.5 - p.eR) * wet : p["e" + q[0]]));
        add(g.thigh, leg); add(g.shin, M.all(leg, M.move(0, -.265, 0), M.rx(p["k" + q[0]])));
        add(c.arm, arm); add(c.fore, fore); add(g.hand[sk], fore); if (tr.indexOf("band") >= 0) add(g.trait.band, fore);
        if (um) { var h = M.mul(fore, M.move(0, -.24, .02)); add(g.brolly, M.all(M.move(h[12], h[13], h[14]), M.rz(-.1 + sin(t * 1.3) * .03), M.rx(-.08), M.size(.25 + .75 * wet, .7 + .3 * wet, .25 + .75 * wet))); }
      });
      var hd = M.all(top, M.move(0, .76, .015), M.ry(p.hy - p.twist * .6), M.rx(p.hp - p.lean * .6), M.move(0, (big - 1) * .24, 0), M.size(big));
      ["heart", "pouch", "flag"].forEach(function (k) { if (tr.indexOf(k) >= 0) add(g.trait[k], top); }); if (tr.indexOf("cape") >= 0) add(g.trait.cape, M.all(top, M.move(0, 0, -.17), M.rx(sin(t * 3) * .03 + p.lean * .5))); if (tr.indexOf("glasses") >= 0) add(g.trait.glasses, hd);
      add(g.head[sk], hd); add(g.hair[hr], hd); if (look.hat && look.hat !== "none") add(g.hat[look.hat] || g.hat.cap, hd);
      add(g.eyes, M.all(hd, M.move(0, .02, 0), M.size(1, blink, 1))); add(g.brows[hr], M.mul(hd, M.move(0, p.joy > .5 ? .102 : .088, 0))); add(p.joy > .5 ? g.laugh : g.smile, hd);
      if (look.girl) add(g.braids[hr], M.mul(hd, M.rx(sin(t * 7) * .02)));
    }
    // go — шаг в радианах (0 — стоит), rest — лежит у костра
    function friend(list, at, who, t, go, rest) {
      if (!who) return;
      if (!pg) pg = pets(v);
      function add(geo, m) { list.push({ g: geo, m: m }); }
      var b = go ? Math.abs(sin(go)) * .035 : sin(t * 1.8) * .006, i;
      if (who === "panda") {
        var c = M.all(at, M.move(0, (rest ? -.12 : .01) + b, 0), M.rz(go ? sin(go * .9) * .07 : 0)); add(pg.panda, c);
        [[1, 1, 0], [-1, 1, PI], [1, -1, PI], [-1, -1, 0]].forEach(function (q) { add(pg.pandaLeg, M.all(c, M.move(q[0] * .13, .23, q[1] * .16 - .02), M.rx(rest ? -q[1] * 1.3 : go ? sin(go + q[2]) * .6 : 0))); });
      } else if (who === "leopard") {
        var k = M.mul(at, M.move(0, (rest ? -.13 : 0) + b, 0)); add(pg.cat, k);
        [[1, 1, 0], [-1, 1, PI], [1, -1, PI], [-1, -1, 0]].forEach(function (q) { add(pg.catLeg, M.all(k, M.move(q[0] * .085, .225, q[1] * .15 - .02), M.rx(rest ? -q[1] * 1.3 : go ? sin(go * 1.2 + q[2]) * .75 : 0))); });
        for (i = 0; i < 8; i++) { var u = i / 7; add(pg.catTail, M.all(k, M.move(sin(t * 2.2 + u * 2) * .1 * u, .34 + u * u * .32, -.28 - u * .24), M.rx(-u * 1.1))); }
      } else {   // дракон летит волной
        for (i = 0; i < 10; i++) {
          var w = t * 2.6 - i * .55, y = 1.75 + sin(w) * .16 + (rest ? -.5 : 0), x = cos(w * .5) * .14, z = .1 - i * .15, s = i ? 1 - i * .075 : 1;
          add(i ? pg.drSeg : pg.drHead, M.all(at, M.move(x, y, z), M.rx(-cos(w) * .5), M.size(s)));
        }
      }
    }
    return { draw: draw, friend: friend };
  }

  U.heroKit = { make: make, pose: pose, blend: blend, lathe: lathe, egg: egg, face: face, HATS: HATS, COATS: Object.keys(COATS), FRIENDS: FRIENDS, SKINS: SKINS, HAIRS: HAIRS };
})(window.ULA);
