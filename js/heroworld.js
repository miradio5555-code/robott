// =====================================================
// ULA FACTORY — мир игры «Путь к цели» (раздел «Мои цели»): дорога из семи мест, каменные лентяи, сундук, костёр, забег.
//
// U.scene3d.mount("hero", блок, d, fail), где d:
//   region 0…6 — место пути; look { hat, coat, skin, hair, girl, pet } — одежда и спутник; quests [{ id, title, done }] — дела дня (до трёх);
//   camp — идёт таймер: герой у костра; show — гардероб: герой крупно, лицом к человеку; label — подпись; on(событие, данные): "hit" — камень разбит, "chest" — сундук открыт,
//   "tap" — нажали на героя, "coin" / "bump" / "over" — забег.
// Методы сцены: play() и stop() — забег; move(-1 | 1), jump() — управление; state() — что делает герой (для проверок);
// weather("clear" | "rain" | "bow") — погода вручную. Сама погода меняется по кругу: ясно → дождь (герой достаёт зонт) → радуга.
// Герой всегда в начале координат, под ним едет мир. Герой — js/herokit.js, правила — js/hero.js.
// =====================================================
(function (U) {
  "use strict";
  var G = U.gl3, K = U.scene3d.kit, H = U.heroKit, M = G.M, mix = G.mix, sin = Math.sin, cos = Math.cos, PI = Math.PI, egg = H.egg, lathe = H.lathe;
  var RED = "#C8102E", DRED = "#8E0E20", WHITE = "#F8F3EC", GOLD = "#E2AE45", WOOD = "#8A5A36", DARK = "#3A3032";
  var FALL = 7.5, LEN = 14, GAP = 6.5, LANE = 1.15;

  // ---------- мелочи пейзажа ----------
  function rnd(seed) { var i = 0; return function (a, b) { i++; var r = K.hash(seed * 7.13 + i * 3.7, i * 1.9 + seed); return a == null ? r : a + (b - a) * r; }; }
  function pine(m, x, z, k, snow) { m.cyl(x, 0, z, .11 * k, .08 * k, .5 * k, 7, "#7C5A40", true); for (var i = 0; i < 4; i++) { var y = (.35 + i * .48) * k, r = (.78 - i * .16) * k; m.cyl(x, y, z, r, r * .22, .72 * k, 9, mix("#2F6B4A", "#5B9366", i / 4 + .1)); if (snow) m.cyl(x, y + .3 * k, z, r * .66, r * .16, .46 * k, 9, "#F6F6F8"); } }
  function tree(m, x, z, k, c, c2) { m.cyl(x, 0, z, .12 * k, .07 * k, 1.1 * k, 7, "#7C5A40", true); [[0, 1.55, 0, .68], [.42, 1.3, .1, .46], [-.4, 1.35, -.12, .5], [.08, 1.95, -.1, .46]].forEach(function (q, i) { m.ball(x + q[0] * k, q[1] * k, z + q[2] * k, q[3] * k, i % 2 ? c2 || c : c, .9, 11, true); }); }
  function poplar(m, x, z, k) { m.cyl(x, 0, z, .08 * k, .06 * k, .5 * k, 6, "#8D7355", true); lathe2(m, x, z, k, [[.3, .1], [.8, .42], [1.8, .46], [2.9, .3], [3.6, 0]], "#7DA35E", 9); }
  function lathe2(m, x, z, k, L, c, seg, y) { m.at(M.all(M.move(x, y || 0, z), M.size(k)), function () { lathe(m, L, seg || 18, c); }); }
  function stone(m, x, z, r, c) { m.ball(x, r * .32, z, r, c || "#A89E97", .72, 7, true); }
  function tuft(m, x, z, k, c) { for (var i = -1; i < 2; i++) m.at(M.all(M.move(x + i * .06 * k, 0, z), M.rz(-i * .3)), function () { m.cyl(0, 0, 0, .035 * k, 0, .26 * k, 4, c); }); }
  function lamp(m, x, y, z, k) { m.at(M.all(M.move(x, y, z), M.size(k || 1)), function () { lathe(m, [[-.19, .05, GOLD], [-.17, .1], [-.09, .17], [0, .19], [.09, .17], [.17, .1, GOLD], [.19, .05, GOLD]], 14, RED, 1, 1, .7); m.cyl(0, -.42, 0, .02, .035, .22, 6, GOLD, true); m.cyl(0, .18, 0, .008, .008, .2, 4, DARK, true); }); }
  function pagodaRoof(m, x, y, z, w, d, h, c, up) {   // крыша с приподнятыми углами
    var n = 6, P = [], i, j, C = c || "#7E3A34"; up = up == null ? .22 : up;
    function pt(a, b) { var ax = Math.abs(a), bz = Math.abs(b), e = Math.max(ax, bz), lift = up * Math.pow(Math.min(ax, bz), 2) * Math.pow(e, 3); return [x + a * w / 2, y + h * Math.pow(1 - e, 1.5) + lift, z + b * d / 2]; }
    for (i = 0; i <= n; i++) { P[i] = []; for (j = 0; j <= n; j++) P[i][j] = pt(i / n * 2 - 1, j / n * 2 - 1); }
    for (i = 0; i < n; i++) for (j = 0; j < n; j++) { var k = mix(C, "#000000", (i + j) % 2 * .07); m.tri(P[i][j], P[i][j + 1], P[i + 1][j + 1], k); m.tri(P[i][j], P[i + 1][j + 1], P[i + 1][j], k); }
    m.box(x, y - .06, z, w * .9, .08, d * .9, DRED, .01);
  }
  function house(m, x, z, w, h, d, wall, roof, ry) {
    m.at(M.all(M.move(x, 0, z), M.ry(ry || 0)), function () {
      m.box(0, 0, 0, w, h, d, wall, .03); m.box(0, 0, 0, w + .1, .16, d + .1, "#B9AAA0", .02); pagodaRoof(m, 0, h + .02, 0, w + .9, d + .9, .75, roof);
      m.box(-w / 2 - .02, .16, 0, .06, 1.15, .62, DRED, .02); m.box(-w / 2 - .05, .7, .2, .04, .06, .06, GOLD, .01);
      [-1, 1].forEach(function (s) { m.box(-w / 2 - .02, .62, s * d * .32, .05, .55, .5, "#FFE0A3", .01, .9); m.box(-w / 2 - .05, .62, s * d * .32, .03, .55, .04, WOOD, .004); m.box(-w / 2 - .05, .87, s * d * .32, .03, .04, .5, WOOD, .004); lamp(m, -w / 2 - .34, h - .32, s * d * .5, .9); });
    });
  }
  function tent(m, x, z, k, ry, c) {   // палатка с входом к дороге
    m.at(M.all(M.move(x, 0, z), M.ry(ry || 0), M.size(k)), function () {
      m.quad([-1.2, 0, 1], [1.2, 0, 1], [1.05, 1.45, 0], [-1.05, 1.45, 0], c); m.quad([1.2, 0, -1], [-1.2, 0, -1], [-1.05, 1.45, 0], [1.05, 1.45, 0], mix(c, "#FFFFFF", .16)); m.tri([1.2, 0, 1], [1.2, 0, -1], [1.05, 1.45, 0], c, 0, [1, .1, 0]);
      m.tri([-1.2, 0, 1], [-1.05, 1.45, 0], [-1.2, 0, -1], "#6B4B3C", 0, [-1, .1, 0]); m.tri([-1.24, 0, 1], [-1.09, 1.45, 0], [-1.24, 0, .42], c, 0, [-1, .1, 0]); m.tri([-1.24, 0, -1], [-1.09, 1.45, 0], [-1.24, 0, -.42], mix(c, "#FFFFFF", .16), 0, [-1, .1, 0]); m.box(-1.0, .02, 0, .3, .08, .7, "#FFE0A3", .02, .9);
      m.at(M.all(M.move(0, 1.42, 0), M.rz(PI / 2)), function () { m.cyl(0, -1.2, 0, .03, .03, 2.4, 6, WOOD, true); }); [-1.12, 1.12].forEach(function (q) { m.cyl(q, 0, 0, .03, .03, 1.5, 6, WOOD, true); });
      [[-1.3, 1.5], [1.3, 1.5], [-1.3, -1.5], [1.3, -1.5]].forEach(function (q) { m.cyl(q[0], 0, q[1], .025, .015, .18, 5, DARK); });
    });
  }
  function peak(m, x, z, r, h, c, snow) { m.cyl(x, -.2, z, r, r * .42, h * .62, 8, c); m.cyl(x, h * .62 - .2, z, r * .43, 0, h * .4, 8, snow ? "#FFFFFF" : mix(c, "#FFFFFF", .15)); if (snow) for (var i = 0; i < 5; i++) { var a = i * 1.3 + x; m.cyl(x + sin(a) * r * .46, h * .4, z + cos(a) * r * .46, r * .16, 0, h * .27, 5, "#F4F2F4"); } }

  // ---------- семь мест: tall — вдоль дороги справа (x от 3), low — трава и мелочь у дороги ----------
  var PLACE = [
    { road: "#DCCBBB", side: "#B8AAA0", a: "#A9C48D", b: "#98B77E", hill: .5, tall: function (m, r, k) {   // портовый город: дома, контейнеры, кран, фонари
        if (k === 0) { house(m, 5.6, -3.2, 2.4, 1.9, 2.6, "#F3E4D4", "#7B4A42"); house(m, 6.1, 2.6, 2.8, 3.1, 2.8, "#EAD3BF", "#8E3B34"); }
        else if (k === 1) { [[4.9, -3.4, 0, RED], [4.9, -3.4, 1.06, "#2C8A62"], [5.2, .4, 0, "#E7DED4"], [5.2, .4, 1.06, RED], [5.0, .2, 2.12, "#D9A441"]].forEach(function (q) { m.at(M.move(q[0], q[2], q[1]), function () { m.box(0, 0, 0, 1.5, 1.04, 3.3, q[3], .03); for (var i = -7; i < 8; i++) m.box(-.76, .08, i * .21, .03, .88, .08, mix(q[3], "#000000", .13), .006); }); });
          m.box(8.4, 0, -1.6, .34, 6.2, .34, RED, .03); m.box(8.4, 0, 2.6, .34, 6.2, .34, RED, .03); m.box(7.0, 6.1, .5, 7.4, .34, .4, RED, .03); m.box(8.4, 4, .5, .24, .24, 4.4, DRED, .02); m.box(4.6, 5.75, .5, .7, .4, .7, DARK, .04); m.cyl(4.6, 3.3, .5, .02, .02, 2.5, 5, DARK, true); }
        else { house(m, 6, 0, 3.2, 2.4, 4.4, "#F6EBDD", "#5E7E63"); m.box(3.55, 0, 4.9, .9, .8, 1.7, WOOD, .03); m.box(3.55, 1.75, 4.9, 1.35, .08, 2.1, RED, .02); [-.9, .9].forEach(function (z) { m.box(3.0, 0, 4.9 + z, .06, 1.8, .06, WOOD, .01); }); for (var i = 0; i < 9; i++) m.ball(3.3 + (i % 3) * .22, .9, 4.4 + Math.floor(i / 3) * .4, .11, i % 2 ? "#E58B2E" : "#D93B3B", 1, 8); }
        [-5.6, 1.0].forEach(function (z) { m.box(2.55, 0, z, .09, 2.5, .09, DARK, .015); m.box(2.35, 2.42, z, .55, .07, .07, DARK, .015); lamp(m, 2.12, 2.05, z, 1.15); });
      } },
    { road: "#D8C4B2", side: "#A89684", a: "#A5C687", b: "#94B877", hill: .9, tall: function (m, r, k) {   // цветущий сад: беседка-башня, старая стена, деревья в цвету
        if (k === 0) { [0, 1, 2, 3].forEach(function (i) { var w = 2.9 - i * .5, y = i * 1.32; m.box(6.4, y, 0, w, 1.1, w, i % 2 ? "#F0DECB" : "#E8CDB6", .03); m.box(6.4 - w / 2 - .02, y + .25, 0, .05, .6, .5, "#FFE0A3", .01, .9); pagodaRoof(m, 6.4, y + 1.1, 0, w + 1.15, w + 1.15, .5, "#7E3A34", .3); }); m.cyl(6.4, 5.7, 0, .07, .01, 1, 8, GOLD, true); }
        else if (k === 1) { m.box(7, 0, 0, 1.5, 2.6, LEN, "#B39A87", .02); for (var i = 0; i < 12; i++) m.box(6.35, 2.6, -6.5 + i * 1.18, .22, .46, .7, "#A48A77", .02); for (i = 0; i < 26; i++) m.box(6.24, .25 + (i % 5) * .48, -6.4 + i * .5, .03, .13, .42, "#A08672", .006); [-3, 3].forEach(function (z) { lamp(m, 6.0, 2.1, z, 1.3); }); }
        else { tree(m, 4.6, -4.4, 1.25, "#F1A9B4", "#F7C7CD"); tree(m, 7, -1.2, 1.5, "#EE98A8", "#F7C7CD"); tree(m, 5.2, 3.6, 1.15, "#F7C7CD", "#EE98A8"); m.box(3.4, 0, .8, .5, .1, .5, "#B8ADA5", .02); m.box(3.4, .1, .8, .2, .9, .2, "#C9BEB5", .02); m.box(3.4, 1, .8, .42, .4, .42, "#FFE0A3", .03, .9); pagodaRoof(m, 3.4, 1.42, .8, .95, .95, .3, "#8C8179", .2); }
        for (var j = 0; j < 9; j++) egg(m, r(-6, 6), .012, r(-6.8, 6.8), .07, .012, .05, j % 2 ? "#F1A9B4" : "#F9D7DB", 6);
      } },
    { road: "#E9CE9C", side: "#D9B77F", a: "#EBCB8F", b: "#E2BE7F", hill: 2.2, tall: function (m, r, k) {   // пустыня: барханы, развалины, сухая трава
        if (k === 0) { m.box(5.8, 0, 0, 2.6, 1.5, 3.4, "#D8AD72", .06); m.box(5.8, 1.5, -.6, 1.7, 1.2, 2.0, "#CFA268", .05); m.box(5.8, 2.7, -.9, .9, .7, 1, "#C89A60", .05); m.box(4.47, .1, .4, .05, .9, .55, "#8A6236", .02); [-1.2, -.5, .9, 1.5].forEach(function (z) { m.box(4.6, 1.5, z, .3, .3, .35, "#CFA268", .03); }); }
        else if (k === 1) { [[4.4, -3, .9], [6.8, 1, 1.5], [5, 4.6, .7]].forEach(function (q) { lathe2(m, q[0], q[1], q[2], [[-.1, 1.0, "#C98F5C"], [.3, .8, "#DCAE78"], [.62, .7, "#C98F5C"], [.95, .82, "#E3BC8A"], [1.25, .66, "#C4875A"], [1.55, .6, "#DCAE78"], [1.85, .68, "#C98F5C"], [2.1, .34, "#DCAE78"], [2.2, 0]], "#CF9C66", 9); }); }
        else { [[4.2, -3.2], [6.2, .4], [4.6, 4.2]].forEach(function (q) { for (var i = 0; i < 9; i++) m.at(M.all(M.move(q[0], .1, q[1]), M.ry(i * .7), M.rx(.45 + i % 3 * .24)), function () { m.cyl(0, 0, 0, .025, .006, .75, 4, i % 2 ? "#8E9A5E" : "#A4A768"); }); }); m.at(M.all(M.move(5.4, 0, -.9), M.ry(.5)), function () { m.box(0, 0, 0, .08, 1.7, .08, WOOD, .01); m.box(-.03, 1.2, .2, .06, .36, .95, "#B98149", .02); }); }
      } },
    { road: "#E0C6A4", side: "#C4A17A", a: "#C9C48A", b: "#BCB87B", hill: 1.0, tall: function (m, r, k) {   // старый город: глиняные дома, кипарисы, лавки тканей
        if (k === 0) { [[5.4, -3.4, 2.2, 2.0, 2.8], [6.2, .2, 2.8, 3.0, 2.8], [5.3, 3.9, 2.1, 1.7, 2.8]].forEach(function (q, i) { m.box(q[0], 0, q[1], q[2], q[3], q[4], i % 2 ? "#D9AE82" : "#E3BD92", .08); m.box(q[0], q[3], q[1], q[2] + .12, .16, q[4] + .12, "#C99A6C", .03); m.box(q[0] - q[2] / 2 - .02, .05, q[1], .05, 1.15, .66, "#3E7F86", .02); m.cyl(q[0] - q[2] / 2 - .03, 1.2, q[1], .33, .33, .001, 12, "#3E7F86"); [-1, 1].forEach(function (s) { m.box(q[0] - q[2] / 2 - .02, .8, q[1] + s * .92, .05, .55, .36, "#FFE0A3", .02, .9); }); }); }
        else if (k === 1) { [-5, -2.6, -.2, 2.2, 4.6].forEach(function (z, i) { poplar(m, 4.8 + i % 2 * 1.2, z, 1 + i % 3 * .16); }); }
        else { [-2.6, 1.4].forEach(function (z, q) { m.box(4.0, 0, z - 1.2, .08, 1.8, .08, WOOD, .01); m.box(4.0, 0, z + 1.2, .08, 1.8, .08, WOOD, .01); m.box(4.0, 1.74, z, .07, .07, 2.6, WOOD, .01); [[-.6, RED, GOLD], [.6, q ? "#2F7A5A" : DRED, "#F6E3C5"]].forEach(function (c) { m.box(3.98, .42, z + c[0], .05, 1.34, .95, c[1], .01); m.box(3.95, .54, z + c[0], .02, 1.1, .74, c[2], .004); m.box(3.94, .66, z + c[0], .02, .86, .54, c[1], .004); m.at(M.all(M.move(3.925, 1.09, z + c[0]), M.rx(PI / 4)), function () { m.box(0, -.15, 0, .02, .3, .3, c[2], .004); }); }); }); poplar(m, 6.6, -4, 1.1); poplar(m, 6.9, 3.8, 1.2); }
      } },
    { road: "#D9D3D0", side: "#A79C96", a: "#EEF0F2", b: "#E2E6EA", hill: 1.6, tall: function (m, r, k) {   // перевал: снег, ели, пики
        if (k === 0) { peak(m, 8.4, -2, 3.2, 6.6, "#A3928B", 1); peak(m, 10.5, 3, 2.8, 5, "#B3A29A", 1); pine(m, 4.2, 3.6, 1.1, 1); pine(m, 5.4, 5.2, .8, 1); }
        else if (k === 1) { [[4, -5, 1.0], [5.6, -3, 1.4], [4.4, -.4, .85], [6.2, 1.6, 1.5], [4.1, 3.4, 1.1], [5.8, 5.4, 1.2]].forEach(function (q) { pine(m, q[0], q[1], q[2], 1); }); }
        else { peak(m, 9, .6, 3.4, 5.6, "#AA9890", 1); pine(m, 4.4, -4.8, 1.2, 1); m.cyl(4.1, 0, 1, .62, .4, .5, 8, "#A79C96"); m.cyl(4.1, .5, 1, .4, .22, .42, 7, "#B8ADA6"); m.cyl(4.1, .92, 1, .24, .08, .34, 6, "#A79C96"); m.cyl(4.1, 1.2, 1, .02, .02, 1.1, 5, WOOD, true); [RED, "#F3C24B", "#2F8A62", "#FFFFFF"].forEach(function (c, i) { m.box(3.86 - i * .02, 1.5 + i * .2, 1.0, .5, .15, .02, c, .003); }); }
      } },
    { road: "#D9C79E", side: "#B39F72", a: "#9CC97C", b: "#8ABB6B", hill: 1.3, tall: function (m, r, k) {   // озеро: палатки, лебедь, кони на лугу
        if (k === 0) { tent(m, 5.6, -2.8, 1.2, -.15, RED); tent(m, 6.4, 1.6, 1.05, .25, "#F0B843"); tent(m, 9.2, -.4, 1.1, .1, "#2F9468"); m.box(3.9, 0, 4.4, .5, .08, 1.7, WOOD, .02); [-.6, .6].forEach(function (q) { m.box(3.9, 0, 4.4 + q, .4, .36, .1, "#6B4630", .01); }); m.box(3.9, .36, 4.4, .42, .07, 1.6, WOOD, .02); tree(m, 8.4, 5, 1.5, "#7DB06C", "#6FA662"); }
        else if (k === 1) { [[4.6, -2.4, .3, "#8A5432"], [5.8, 1.2, -.9, "#5B3A28"], [4.4, 3.6, 1.1, "#D8C2A6"]].forEach(function (q) { horse(m, q[0], q[1], q[2], q[3]); }); }
        else { m.cyl(7.6, .02, 0, 3.6, 3.6, .03, 34, "#8CC3D6", true); m.cyl(7.6, .0, 0, 3.85, 3.85, .03, 34, "#E6D9B4", true); for (var i = 0; i < 12; i++) { var a = 2.2 + i * .17; tuft(m, 7.6 + cos(a) * 3.8, sin(a) * 3.8, 1.8, "#6C9A56"); } egg(m, 6, .12, .6, .16, .1, .24, "#FFFFFF", 10); egg(m, 6, .32, .82, .06, .07, .08, "#FFFFFF", 8); }
        for (var j = 0; j < 7; j++) { var x = r(2.4, 7), z = r(-6.6, 6.6); m.cyl(x, 0, z, .008, .008, .16, 4, "#5C8A48"); egg(m, x, .18, z, .045, .03, .045, j % 2 ? "#E4574E" : "#F6C945", 6); }
      } },
    { road: "#DED0C4", side: "#B3A398", a: "#A6CB8C", b: "#96BE7C", hill: .8, tall: function (m, r, k) {   // большой город: склад ULA, рынок, парк
        if (k === 0) { m.box(6.6, 0, 0, 4, 2.6, 7, WHITE, .05); m.box(6.6, 2.6, 0, 4.3, .26, 7.3, RED, .04); [-2.1, 0, 2.1].forEach(function (z) { m.box(4.57, 0, z, .06, 1.7, 1.5, "#D9D0C8", .02); for (var i = 1; i < 6; i++) m.box(4.53, i * .28, z, .03, .03, 1.46, "#BDB2A9", .004); m.box(4.42, 1.8, z, .34, .06, 1.7, RED, .01); }); m.box(4.55, 2.05, 0, .06, .4, 2.6, DRED, .01); [[3.7, -3.1, 0, .6], [3.75, -2.5, 0, .48], [3.72, -2.9, .6, .44]].forEach(function (q) { m.box(q[0], q[2], q[1], q[3], q[3], q[3], "#C99A63", .02); m.box(q[0], q[2], q[1], q[3] + .01, q[3] + .01, .09, RED, .002); }); }
        else if (k === 1) { [RED, "#2F8A62", GOLD].forEach(function (c, i) { var z = -4 + i * 4; m.box(4.7, 0, z, 1.1, .85, 2.6, WOOD, .03); [-1.3, 1.3].forEach(function (s) { m.box(4.15, 0, z + s, .07, 2.1, .07, WOOD, .01); m.box(5.3, 0, z + s, .07, 2.4, .07, WOOD, .01); }); for (var j = 0; j < 6; j++) m.quad([3.85, 2.0, z - 1.5 + j * .5], [3.85, 2.0, z - 1.0 + j * .5], [5.5, 2.5, z - 1.0 + j * .5], [5.5, 2.5, z - 1.5 + j * .5], j % 2 ? WHITE : c, 0, [-.29, .95, 0]); for (j = 0; j < 10; j++) m.ball(4.4 + j % 2 * .35, .95, z - .95 + Math.floor(j / 2) * .46, .14, ["#D93B3B", "#E58B2E", "#7DA35E"][(i + j) % 3], .9, 8); }); }
        else { tree(m, 4.6, -4, 1.3, "#6FA662", "#86B873"); tree(m, 6.6, 0, 1.6, "#7DB06C", "#6FA662"); tree(m, 4.8, 3.8, 1.2, "#86B873", "#6FA662"); }
        [-5.8, 1.2].forEach(function (z) { m.box(2.6, 0, z, .07, 2.6, .07, DARK, .01); m.ball(2.6, 2.7, z, .15, "#FFE9BE", 1, 12); });
      } }
  ];
  function horse(m, x, z, ry, c) { m.at(M.all(M.move(x, 0, z), M.ry(ry)), function () { var d = mix(c, "#000000", .45); egg(m, 0, .88, 0, .25, .28, .52, c, 16); m.at(M.all(M.move(0, 1.0, .4), M.rx(.55)), function () { lathe(m, [[0, .19], [.3, .13], [.55, .1]], 12, c); m.box(0, .02, -.12, .05, .56, .08, d, .02); }); egg(m, 0, 1.46, .8, .1, .11, .22, c, 12, M.rx(.5)); [-1, 1].forEach(function (s) { m.cyl(s * .06, 1.52, .66, .03, 0, .13, 5, c); [-.34, .34].forEach(function (q) { m.cyl(s * .14, 0, q, .045, .065, .72, 7, c, true); m.cyl(s * .14, 0, q, .055, .05, .09, 7, d, true); }); }); m.at(M.all(M.move(0, .98, -.5), M.rx(.35)), function () { m.cyl(0, -.6, 0, .02, .07, .6, 7, d, true); }); }); }

  function ground(P, seed) {
    var m = new G.Mesh(), X = [-26, -19, -14, -10, -7, -4.6, -2.7, -1.95, 1.95, 2.7, 4.6, 7, 10, 14, 19, 26], N = 10, i, j, r = rnd(seed);
    function h(x, z) { var a = Math.abs(x), k = K.soft(7, 22, a), w = z / LEN * 2 * PI; return P.hill * k * (1.5 + sin(w + x * .35) * .9 + sin(w * 2 + x * .8) * .45) - (a < 1.96 ? 0 : 0); }
    for (i = 0; i < X.length - 1; i++) for (j = 0; j < N; j++) {
      var z0 = -LEN / 2 + j * LEN / N, z1 = z0 + LEN / N, x0 = X[i], x1 = X[i + 1], mid = (x0 + x1) / 2, c = Math.abs(mid) < 1.95 ? mix(P.road, "#FFFFFF", K.hash(j, seed) * .1) : Math.abs(mid) < 2.7 ? mix(P.side, P.a, .35 + K.hash(i + j, seed) * .3) : mix(P.a, P.b, K.hash(i * 3 + j, seed));
      m.tri([x0, h(x0, z0), z0], [x0, h(x0, z1), z1], [x1, h(x1, z1), z1], c); m.tri([x0, h(x0, z0), z0], [x1, h(x1, z1), z1], [x1, h(x1, z0), z0], mix(c, "#FFFFFF", .04));
    }
    // камни мостовой и бордюр
    for (i = 0; i < 34; i++) { var x = r(-1.7, 1.7), z = r(-6.8, 6.8); m.at(M.all(M.move(x, .004, z), M.ry(r(0, 3))), function () { m.box(0, 0, 0, r(.2, .5), .014, r(.16, .34), mix(P.road, i % 2 ? "#FFFFFF" : P.side, .2 + r() * .18), .006); }); }
    for (i = 0; i < 14; i++) [-1, 1].forEach(function (s) { stone(m, s * (2.02 + r(0, .12)), -6.6 + i + r(-.2, .2), r(.09, .17), mix(P.side, "#FFFFFF", r(0, .4))); });
    for (i = 0; i < 20; i++) tuft(m, (i % 3 ? -1 : 1) * r(2.3, 6.4), r(-6.8, 6.8), r(.7, 1.4), mix(P.b, "#2F6B3E", .28));
    for (i = 0; i < 4; i++) stone(m, -r(2.8, 6), r(-6, 6), r(.14, .34), mix("#B5ABA4", P.b, .2));
    return m;
  }

  // ---------- каменный лентяй, сундук, костёр, ворота ----------
  function golem() {
    var m = new G.Mesh(), c = "#A3978F";
    m.ball(0, .62, 0, .78, c, .84, 9, true); m.ball(.34, 1.12, -.06, .36, "#B3A79F", .8, 7, true); m.ball(-.42, .96, .02, .34, "#978B84", .8, 7, true);
    [-1, 1].forEach(function (s) { m.ball(s * .84, .42, -.2, .25, "#8F837C", .95, 7, true); m.ball(s * .42, .12, -.32, .24, "#8F837C", .6, 7, true); });
    for (var i = 0; i < 9; i++) { var a = i * .7; egg(m, sin(a) * .34 + .06, 1.24 - Math.abs(sin(a * 1.4)) * .1, cos(a) * .26, .17, .07, .15, i % 2 ? "#7FA562" : "#94B973", 8); }
    m.cyl(.1, 1.3, 0, .012, .012, .22, 5, "#5C8A48"); egg(m, .1, 1.54, 0, .06, .045, .06, "#F6C945", 7);
    return m;
  }
  function chestLid(m) { for (var i = 0; i < 8; i++) { var a = i / 8 * PI, b = (i + 1) / 8 * PI, c = i % 2 ? RED : "#B50E29"; m.quad([-.62, sin(a) * .4, .4 - cos(a) * .4], [-.62, sin(b) * .4, .4 - cos(b) * .4], [.62, sin(b) * .4, .4 - cos(b) * .4], [.62, sin(a) * .4, .4 - cos(a) * .4], c); } [-.63, .63].forEach(function (x) { for (var i = 0; i < 8; i++) { var a = i / 8 * PI, b = (i + 1) / 8 * PI; m.tri([x, 0, .4], [x, sin(a) * .4, .4 - cos(a) * .4], [x, sin(b) * .4, .4 - cos(b) * .4], DRED, 0, [x > 0 ? 1 : -1, 0, 0]); } }); [-.4, .4].forEach(function (x) { for (var i = 0; i < 8; i++) { var a = (i + .5) / 8 * PI; m.at(M.all(M.move(x, sin(a) * .4, .4 - cos(a) * .4), M.rx(-(PI / 2 - a))), function () { m.box(0, -.01, 0, .1, .035, .17, GOLD, .008); }); } }); }

  function make() {
    var box = K.el ? K.el("w3-hero", "group") : null; if (!box) { box = document.createElement("div"); box.className = "w3 w3-hero"; box.setAttribute("role", "group"); }
    var s = { yaw: 0, pitch: 0, min: -.12, max: .5 }, D = null, g = { land: {}, tall: {} }, hero, tags, clock = 0;
    var z = 0, x = 0, y = 0, vy = 0, go = 0, spd = 0, st = "idle", at = 0, was = null, cur = H.pose("idle", 0, 0), rocks = [], hits = [], bits = [], chest = 0, open = 0, wet = 0, bow = 0, sky = null, fall = 0, regs = [], cam = null, shake = 0, fire = 0, R = null, dusk = 0;
    var v = G.view({ radius: 9, build: function (v) {
        var m, i; hero = H.make(v); g.rock = v.geo(golem());
        m = new G.Mesh(); [-1, 1].forEach(function (q) { egg(m, q * .23, 0, 0, .13, .15, .07, "#FFFFFF", 14); }); g.eye = v.geo(m);
        m = new G.Mesh(); [-1, 1].forEach(function (q) { egg(m, q * .22, -.015, -.055, .06, .075, .035, "#2A1B18", 12); egg(m, q * .22 - .02, .015, -.085, .017, .02, .01, "#FFFFFF", 6); }); g.iris = v.geo(m);
        m = new G.Mesh(); [-1, 1].forEach(function (q) { egg(m, q * .23, .02, -.012, .15, .155, .085, "#8F837C", 14); }); g.lid = v.geo(m);
        m = new G.Mesh(); m.at(M.rx(PI / 2), function () { m.cyl(0, -.03, 0, .1, .1, .05, 14, "#5A4A46", true); }); g.mouth = v.geo(m);
        g.bit = ["#A3978F", "#B9ADA5", GOLD, RED, "#7FA562", "#FFFFFF"].map(function (c, i) { var m = new G.Mesh(); if (i < 2) m.ball(0, 0, 0, .16, c, .85, 6, true); else if (i === 2) coin(m, .13); else m.box(0, -.03, 0, .11, .06, .015, c, .004); return v.geo(m); });
        m = new G.Mesh(); coin(m, .24); g.coin = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, 1.24, .56, .8, RED, .04); m.box(0, 0, 0, 1.3, .1, .86, GOLD, .02); m.box(0, .5, 0, 1.3, .08, .86, GOLD, .02); [-.4, .4].forEach(function (q) { m.box(q, 0, 0, .1, .57, .83, GOLD, .01); }); m.box(0, .34, -.42, .2, .24, .05, GOLD, .02); m.box(0, .4, -.45, .05, .1, .02, DARK, .005); m.box(0, .55, 0, 1.1, .02, .66, "#FFD877", 0, .9); for (i = 0; i < 16; i++) m.at(M.all(M.move(K.hash(i, 1) - .5, .58 + K.hash(i, 2) * .06, (K.hash(i, 3) - .5) * .56), M.rx(1.2 + K.hash(i, 4)), M.rz(K.hash(i, 5))), function () { coin(m, .1); }); g.chest = v.geo(m);
        m = new G.Mesh(); chestLid(m); g.lidc = v.geo(m);
        m = new G.Mesh(); for (i = 0; i < 9; i++) stone(m, sin(i * .698) * .5, cos(i * .698) * .5, .13, i % 2 ? "#A89E97" : "#8F857E"); for (i = 0; i < 4; i++) m.at(M.all(M.move(0, .08, 0), M.ry(i * PI / 4), M.rx(PI / 2 - .25)), function () { m.cyl(0, -.36, 0, .05, .06, .72, 8, i % 2 ? "#6B4630" : WOOD, true); }); g.camp = v.geo(m);
        g.fire = ["#FFE28A", "#FFB03B", "#F0592B"].map(function (c, i) { var m = new G.Mesh(), k = .5 + i * .25; lathe(m, [[0, .12], [.1, .22], [.24, .235], [.42, .165], [.62, .075], [.78, .02], [.84, 0]].map(function (q) { return [q[0] * k, q[1] * k]; }), 16, c, 1, 1, 1); return v.geo(m); });
        m = new G.Mesh(); [-1, 1].forEach(function (q) { m.box(q * 2.5, 0, 0, .32, 3.7, .32, RED, .03); m.box(q * 2.5, 0, 0, .5, .4, .5, "#B8ADA5", .04); m.box(q * 2.5, 3.3, 0, .42, .2, .42, GOLD, .02); lamp(m, q * 1.75, 2.75, 0, 1.4); }); m.box(0, 3.2, 0, 5.9, .24, .26, RED, .03); m.box(0, 3.62, 0, 5.4, .46, .2, DRED, .02); m.box(0, 3.7, 0, 1.9, .32, .24, GOLD, .02); pagodaRoof(m, 0, 4.14, 0, 7.2, 1.7, .7, "#5E7E63", .4); g.gate = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, .1, 1.9, .1, WOOD, .015); m.box(0, 1.2, -.06, 1.15, .5, .07, "#C9935A", .03); m.box(0, 1.25, -.1, 1.0, .4, .02, "#EBD2A8", .01); [[0, 0], [.09, .06], [-.09, .06], [.06, .13], [-.0, .2]].forEach(function (q) { egg(m, q[0], 1.36 + q[1], -.115, .035, .035, .012, RED, 8); }); g.sign = v.geo(m);
        m = new G.Mesh(); m.box(0, 0, 0, 1.9, .12, .12, WOOD, .02); m.box(0, .3, 0, 1.9, .14, .1, RED, .02); [-.85, .85].forEach(function (q) { m.box(q, -.0, 0, .12, .55, .2, WOOD, .02); }); g.bar = v.geo(m);
        m = new G.Mesh(); m.ball(0, .36, 0, .52, "#A3978F", .85, 8, true); egg(m, 0, .74, 0, .3, .1, .26, "#7FA562", 9); g.lump = v.geo(m);
        m = new G.Mesh(); m.cyl(0, 0, 0, .55, .55, .02, 26, "#FFFFFF", true); g.dust = v.geo(m);
        // дождь — тонкие штрихи, снег и лепестки — хлопья; всё одной фигурой, поэтому телефону не тяжело
        function flakes(n, fn) { var m = new G.Mesh(); for (var i = 0; i < n; i++) fn(m, (K.hash(i, 21) - .5) * 17, K.hash(i, 22) * FALL, K.hash(i, 23) * 19 - 7, i); return v.geo(m); }
        g.rain = flakes(300, function (m, x, y, z, i) { var l = .32 + K.hash(i, 4) * .22; m.at(M.all(M.move(x, y, z), M.rz(-.09)), function () { m.box(0, 0, 0, .017, l, .017, "#F2F8FC", 0); }); });
        g.snow = flakes(170, function (m, x, y, z, i) { m.ball(x, y, z, .022 + K.hash(i, 5) * .03, "#FFFFFF", 1, 5); });
        g.petal = flakes(70, function (m, x, y, z, i) { m.at(M.all(M.move(x, y, z), M.ry(i), M.rx(i * 1.3)), function () { egg(m, 0, 0, 0, .06, .012, .04, i % 2 ? "#F5A8B8" : "#FBD3DB", 6); }); });
        m = new G.Mesh(); for (i = 0; i < 18; i++) { var a = i / 18 * 2 * PI, b = (i + 1) / 18 * 2 * PI; m.quad([sin(a) * .8, 0, cos(a) * .8], [sin(b) * .8, 0, cos(b) * .8], [sin(b), 0, cos(b)], [sin(a), 0, cos(a)], "#FFFFFF", 0, [0, 1, 0]); } g.ripple = v.geo(m);
        m = new G.Mesh(); for (i = 0; i < 26; i++) { var q0 = i / 26 * 2 * PI, q1 = (i + 1) / 26 * 2 * PI, w0 = 1 + sin(q0 * 3) * .12 + sin(q0 * 2 + 1) * .1, w1 = 1 + sin(q1 * 3) * .12 + sin(q1 * 2 + 1) * .1; m.tri([0, 0, 0], [sin(q0) * w0, 0, cos(q0) * w0], [sin(q1) * w1, 0, cos(q1) * w1], "#9DB4C2", 0, [0, 1, 0]); } g.pool = v.geo(m);
        m = new G.Mesh(); ["#E4574E", "#F0913A", "#F6CF4C", "#6DB56B", "#5FA8C9", "#9A79BF"].forEach(function (c, k) { var r = 9 - k * .34; for (var i = 0; i < 40; i++) { var a = i / 40 * PI, b = (i + 1) / 40 * PI; m.quad([0, sin(a) * r, cos(a) * r], [0, sin(b) * r, cos(b) * r], [0, sin(b) * (r - .34), cos(b) * (r - .34)], [0, sin(a) * (r - .34), cos(a) * (r - .34)], c, 0, [-1, 0, 0]); } }); g.bow = v.geo(m);
        v.bend = [.0062, 17, 31]; v.sun = G.norm([-.62, .8, .1]);
      },
      frame: frame,
      after: function (v) { [].forEach.call(tags.children, function (b) { K.put(b, v, b._p, 30); }); },
      lost: function () { if (D && D.back) D.back(); }
    });
    if (!v) return null;
    function coin(m, r) { m.at(M.rx(PI / 2), function () { m.cyl(0, -r * .1, 0, r, r, r * .2, 20, GOLD, true); m.cyl(0, -r * .13, 0, r * .74, r * .74, r * .26, 4, "#F6D27A"); m.cyl(0, -r * .14, 0, r * .3, r * .3, r * .28, 4, "#B9812B"); }); }

    // ---------- какая земля под какой частью дороги ----------
    function placeAt(k) { var r = 0; regs.forEach(function (q) { if (k >= q[0]) r = q[1]; }); return r; }
    function land(list) {
      var a = Math.floor((z - 20) / LEN), b = Math.floor((z + 34) / LEN);
      for (var k = a; k <= b; k++) {
        var p = placeAt(k), q = ((k % 3) + 3) % 3, key = p + "|" + q, off = k * LEN + LEN / 2 - z;
        if (!g.land[key]) { g.land[key] = v.geo(ground(PLACE[p], p * 5 + q + 1)); var m = new G.Mesh(); PLACE[p].tall(m, rnd(p * 11 + q), q); g.tall[key] = v.geo(m); }
        list.push({ g: g.land[key], m: M.move(0, 0, off), noShadow: true }, { g: g.tall[key], m: M.move(0, 0, off) });
        if (R) { var q2 = (q + 1) % 3, k2 = p + "|" + q2; if (!g.tall[k2]) { var m2 = new G.Mesh(); PLACE[p].tall(m2, rnd(p * 11 + q2), q2); g.tall[k2] = v.geo(m2); } list.push({ g: g.tall[k2], m: M.all(M.move(-1.2, 0, off), M.ry(PI)) }); }
      }
      regs.slice(1).forEach(function (q) { var o = q[0] * LEN - z; if (o > -20 && o < 32) list.push({ g: g.gate, m: M.move(0, 0, o) }); });
    }
    function burst(p, n, kinds, pw) { for (var i = 0; i < n; i++) { var a = Math.random() * 6.28, r = Math.random() * pw; bits.push({ p: p.slice(), v: [cos(a) * r, 2.2 + Math.random() * pw * 1.3, sin(a) * r + pw * .3], c: kinds[i % kinds.length], a: Math.random() * 6, w: Math.random() * 12 - 6, t: 0, s: .7 + Math.random() * .7 }); } if (bits.length > 160) bits.splice(0, bits.length - 160); }
    function set(name) { if (st === name) return; was = cur; st = name; at = 0; }
    function say(e, x) { if (D && D.on) D.on(e, x); }

    // ---------- сюжет дня: подбежать, ударить, дальше ----------
    function story(dt) {
      var first = rocks[0], stand = first ? first.z - 2.5 : chest ? chest - 1.95 : z;
      if (D.camp) { spd = 0; set("sit"); return; }
      if (st === "sit") set("idle");
      if (st === "strike") {
        if (!first || first.hit !== true && hits.indexOf(first.id) < 0) { set("idle"); return; }
        if (at > .46 && first && !first.hit) { first.hit = true; shake = .3; burst([0, .8, first.z - z], 26, [0, 1, 0, 4], 3.1); burst([0, 1, first.z - z], 14, [2], 2.4); say("hit", first.id); }
        if (at > .95) { rocks.shift(); hits.shift(); set("cheer"); }
        return;
      }
      if (st === "cheer") { if (at > (rocks.length || chest && !open ? 1.1 : 2.6)) set("idle"); else return; }
      if (st === "jump" || st === "wave") { if (at > (st === "jump" ? .75 : 1.9)) set("idle"); else return; }
      if (hits.length) {   // это дело сделано — его камень становится первым
        var i = rocks.map(function (r) { return r.id; }).indexOf(hits[0]);
        if (i < 0) { hits.shift(); return; }
        if (i > 0) { var a = rocks[i], b = rocks[0], q = a.z; a.z = b.z; b.z = q; rocks[i] = b; rocks[0] = a; first = a; }
        stand = first.z - 1.35;
      }
      var left = stand - z;
      if (left > .04) { set("run"); spd = Math.min(5.4, spd + dt * 12, Math.max(1.2, left * 4)); z += Math.min(left, spd * dt); go += spd * dt * 2.35; }
      else { spd = 0; if (hits.length) set("strike"); else if (chest && !rocks.length && D.all && !open) { open = .001; set("cheer"); burst([0, .9, chest - z], 34, [2, 3, 5, 2], 2.6); say("chest"); } else set("idle"); }
    }

    // ---------- забег ----------
    function row(i) {   // что стоит в i-м ряду: препятствия и монеты по трём полосам
      if (R.rows[i]) return R.rows[i];
      var h = function (n) { return K.hash(i * 1.7 + R.seed, n * 2.3 + R.seed); }, o = { t: [0, 0, 0], c: [] }, a = Math.floor(h(1) * 3), b = h(2);
      if (i > 1) { if (b < .22) o.bar = true; else { o.t[a] = 1; if (h(3) < Math.min(.62, .15 + i * .012)) o.t[(a + 1 + Math.floor(h(4) * 2)) % 3] = 1; } }
      var f = [0, 1, 2].filter(function (l) { return !o.t[l]; }), l = f[Math.floor(h(5) * f.length)];
      if (h(6) < .8) for (var n = -2; n <= 2; n++) o.c.push({ l: l, z: n * .95, y: o.bar ? .7 + (1 - n * n / 4) * 1.05 : .62 });
      return R.rows[i] = o;
    }
    function race(dt) {
      if (R.wait > 0) { R.wait -= dt; set("idle"); return; }
      R.t += dt; spd = Math.min(14, 6.6 + R.t * .13); z += spd * dt; go += spd * dt * 1.95;
      var to = R.lane * LANE; x += (to - x) * (1 - Math.pow(.0006, dt));
      if (y > 0 || vy > 0) { vy -= 21 * dt; y = Math.max(0, y + vy * dt); if (!y) vy = 0; }
      if (R.safe > 0) R.safe -= dt;
      set(y > .02 ? "leap" : "run");
      var i0 = Math.floor((z - R.z0) / 9);
      for (var i = Math.max(0, i0 - 1); i <= i0 + 1; i++) {
        var o = row(i), rz = R.z0 + i * 9 + 9 - z;
        o.c.forEach(function (c) { if (!c.got && Math.abs(rz + c.z) < .55 && Math.abs((c.l - 1) * -LANE - x) < .62 && Math.abs(c.y - y - .75) < .95) { c.got = true; R.coins++; say("coin", R.coins); } });
        if (R.safe > 0 || Math.abs(rz) > .5) continue;
        if (o.bar && y < .42 || o.t.some(function (t, l) { return t && Math.abs((l - 1) * -LANE - x) < .72 && y < .7; })) {
          R.life--; R.safe = 1.3; shake = .35; burst([x, .7, .3], 12, [0, 1], 2.2); say("bump", R.life);
          if (R.life <= 0) { var end = { coins: R.coins, far: Math.round(z - R.z0) }; quit(); set("cheer"); say("over", end); return; }
        }
      }
    }
    function quit() { if (!R) return; R = null; x = y = vy = 0; spd = 0; v.el.style.touchAction = "pan-y"; box.classList.remove("is-run"); lay(); }
    function lay() {   // расставить дела дня впереди героя
      var un = D.quests.filter(function (q) { return !q.done; }); hits = []; open = D.all ? 1 : 0;
      rocks = un.map(function (q, i) { return { id: q.id, title: q.title, z: z + 2.5 + i * GAP }; });
      chest = D.quests.length ? z + (un.length ? 2.5 + un.length * GAP : 1.95) : 0;
    }

    function frame(v, t, dt) {
      var mv = !K.still() && (!v.weak || !!R), list = [];   // начатый забег не замирает
      if (!mv && hits.length) { var burstAll = D.all && !open; lay(); if (burstAll) say("chest"); }   // слабый телефон: без прыжков, сразу итог
      clock = t; at += dt; if (!mv) dt = 0;
      if (R) race(dt); else if (mv) story(dt); else { spd = 0; st = D.camp ? "sit" : D.all ? "cheer" : "idle"; at = .3; }
      // погода: в пустыне сухо, на перевале снег, в саду лепестки, в остальных местах по кругу — ясно, дождь, радуга
      var here = placeAt(Math.floor((z + 3) / LEN)), cyc = (t + 4) % 130, wx = sky || (cyc > 22 && cyc < 58 ? "rain" : cyc >= 58 && cyc < 82 ? "bow" : "clear");
      if (here === 2 || here === 4 || R || D.camp) wx = "clear";
      wet += ((wx === "rain" ? 1 : 0) - wet) * (mv ? 1 - Math.pow(.3, dt) : 1); bow += ((wx === "bow" ? 1 : 0) - bow) * (mv ? 1 - Math.pow(.4, dt) : 1);
      if (box.getAttribute("data-wx") !== wx) box.setAttribute("data-wx", wx);
      if (box.getAttribute("data-place") !== String(here)) box.setAttribute("data-place", here);
      dusk += ((D.camp && !R ? .82 : K.night() ? .8 : 0) - dusk) * (mv ? 1 - Math.pow(.12, dt) : 1); v.night = Math.max(dusk, wet * .34);
      if (open > 0 && open < 1) open = Math.min(1, open + dt * 1.8);
      land(list);
      // поза: мягкий переход из прошлой
      var nm = st === "leap" ? "jump" : st, want = H.pose(nm, st === "leap" ? .37 : at, go); if (st === "leap") want.y = 0;
      cur = was && at < .22 ? H.blend(was, want, at / .22) : want; if (at >= .22) was = null;
      var up = st === "sit" ? .06 : 0, look = D.look, face = st === "wave" || st === "jump" || st === "cheer" && !rocks.length ? -.95 : st === "sit" ? -.5 : D.show ? -1.13 : st === "idle" ? -.3 : 0;
      s.face = (s.face || 0) + (((R ? 0 : face) - (s.face || 0)) * (mv ? 1 - Math.pow(.004, dt) : 1));
      var lean = R ? (R.lane * LANE - x) * .22 : 0, hide = R && R.safe > 0 && sin(t * 34) > .3;
      if (!hide) hero.draw(list, M.all(M.move(x, y + up, 0), M.ry(s.face + lean), M.rz(-lean * .6)), look, cur, t, st === "idle" || st === "wave" ? wet : 0);
      if (st === "sit") { list.push({ g: g.lump, m: M.all(M.move(0, -.28, -.08), M.size(.9, .78, .9)) }); }
      if (look.pet && !(R && look.pet !== "dragon" && z - R.z0 < 0)) hero.friend(list, M.all(M.move(st === "sit" ? 1.25 : 1.12 + x * .3, 0, st === "sit" ? -.5 : -1.5), M.ry(st === "sit" ? -.7 : 0)), look.pet, t, spd > .3 ? go : 0, st === "sit");
      if (st === "sit") {
        fire = 1; list.push({ g: g.camp, m: M.move(-.25, 0, 1.45) });
        g.fire.forEach(function (f, i) { [[0, 0, 1], [-.15, .07, .62], [.14, -.05, .7], [.02, .14, .5]].forEach(function (q, j) { var k = q[2] * (1 + sin(t * (8 + j * 2.3) + j * 2) * .16), w = sin(t * (5 + j) + j) * .16; list.push({ g: f, m: M.all(M.move(-.25 + q[0], .1, 1.45 + q[1]), [1, 0, 0, 0, w, 1, w * .6, 0, 0, 0, 1, 0, 0, 0, 0, 1], M.size(q[2], k * 1.12, q[2])), alpha: [1, .72, .5][i], noShadow: true }); }); });
        if (mv && Math.random() < dt * 9) bits.push({ p: [-.25 + (Math.random() - .5) * .3, .7, 1.45], v: [(Math.random() - .5) * .4, 1.2 + Math.random(), 0], c: 2, a: 0, w: 4, t: .6, s: .22, up: 1 });
      }
      // лентяи: дремлют, пугаются, когда герой бежит на них
      if (!R) rocks.forEach(function (r, i) {
        if (r.hit) return; var o = r.z - z; if (o > 30) return;
        var scared = hits[0] === r.id ? 1 : 0, br = 1 + sin(t * 1.7 + i) * .022, sh = scared ? sin(t * 42) * .03 : 0, a = M.all(M.move(sh + (st === "sit" ? 1.6 : 0), 0, o + (st === "sit" ? 1.2 : 0)), M.ry(r.turn = (r.turn == null ? 1.2 : r.turn) + ((scared ? .55 : 1.2) - (r.turn == null ? 1.2 : r.turn)) * Math.min(1, dt * 7)), M.size(.88 * (1 + (1 - br) * .6), .88 * br, .88));
        list.push({ g: g.rock, m: a });
        var e = M.all(a, M.move(0, .74, -.71)); list.push({ g: g.eye, m: e }, { g: g.iris, m: M.all(e, M.move(sin(t * .8 + i) * .02, scared ? .02 : -.01, 0), M.size(scared ? .7 : 1)) });
        if (!scared) { var bl = (t + i) % 4.2 < .16 ? 0 : .085; list.push({ g: g.lid, m: M.all(e, M.move(0, bl, 0)) }); }
        list.push({ g: g.mouth, m: M.all(a, M.move(0, .4, -.76), M.size(scared ? 1.2 : .9 + sin(t * 1.7 + i) * .25, scared ? 1.3 : .55 + sin(t * 1.7 + i) * .25, 1)) });
        if (mv && !scared && i === 0 && st === "idle" && Math.random() < dt * .8) bits.push({ p: [.2, 1.5, o - .4], v: [.12, .55, 0], c: 5, a: .4, w: .6, t: 0, s: .7, up: 1 });
      });
      if (!R && chest) { var c = chest - z; if (c < 30) { var hop = open ? 0 : Math.max(0, sin(t * 3)) * (rocks.length ? 0 : .06); list.push({ g: g.chest, m: M.move(0, hop, c) }, { g: g.lidc, m: M.all(M.move(0, .58 + hop, c + .42), M.rx(K.soft(0, 1, open) * 1.75), M.move(0, 0, -.82)) }); if (open && mv && Math.random() < dt * 5) bits.push({ p: [(Math.random() - .5) * .9, .7, c], v: [0, 1.4 + Math.random(), 0], c: 2, a: 0, w: 5, t: .5, s: .4, up: 1 }); } }
      if (!R && !D.quests.length) list.push({ g: g.sign, m: M.all(M.move(.35, 0, 2.3), M.ry(.35)) });
      if (R) {
        var i0 = Math.floor((z - R.z0) / 9); for (var i = Math.max(0, i0 - 1); i < i0 + 5; i++) {
          var w = row(i), rz = R.z0 + i * 9 + 9 - z; if (rz < -5) continue;
          if (w.bar) { list.push({ g: g.bar, m: M.move(-.95, 0, rz) }, { g: g.bar, m: M.move(.95, 0, rz) }); }
          w.t.forEach(function (q, l) { if (q) list.push({ g: g.lump, m: M.all(M.move((l - 1) * -LANE, 0, rz), M.ry(i)) }); });
          w.c.forEach(function (q) { if (!q.got) list.push({ g: g.coin, m: M.all(M.move((q.l - 1) * -LANE, q.y + sin(t * 4 + q.z) * .04, rz + q.z), M.ry(t * 4 + q.z)) }); });
        }
      }
      if (spd > 2 && y === 0 && mv && Math.random() < dt * 16) bits.push({ p: [x + (Math.random() - .5) * .3, .06, -.2], v: [(Math.random() - .5) * .5, .5, -1], c: 9, a: 0, w: 0, t: .75, s: .25, up: 1 });
      bits = bits.filter(function (b) { b.t += dt; if (!b.up) b.v[1] -= 9.5 * dt; for (var i = 0; i < 3; i++) b.p[i] += b.v[i] * dt; b.p[2] -= spd * dt; b.a += b.w * dt; if (!b.up && b.p[1] < .08) { b.p[1] = .08; b.v = [b.v[0] * .6, Math.abs(b.v[1]) * .35, b.v[2] * .6]; b.w *= .5; } return b.t < (b.up ? 1.5 : 2.2); });
      bits.forEach(function (b) { var k = b.s * Math.min(1, ((b.up ? 1.5 : 2.2) - b.t) * 3); list.push(b.c === 9 ? { g: g.dust, m: M.all(M.move(b.p[0], b.p[1], b.p[2]), M.size(k * (1 + b.t))), alpha: .4 * (1.5 - b.t), noShadow: true } : { g: g.bit[b.c], m: M.all(M.move(b.p[0], b.p[1], b.p[2]), M.ry(b.a), M.rx(b.a * .7), M.size(k)), noShadow: true }); });

      // ---------- дождь, снег, лепестки ----------
      function drops(geo, sp, a, sway) { fall = (t * sp) % FALL; [0, FALL].forEach(function (o) { list.push({ g: geo, m: M.move(sway ? sin(t * .7) * .3 : 0, o - fall - .3, -(z * .6) % 2), alpha: a, noShadow: true }); }); }
      if (wet > .05) {
        [[-.9, 1.1, .62, .4], [1.05, 3.4, .5, .34], [.2, -1.6, .7, .42], [-3.3, 2.2, .8, .5]].forEach(function (q, i) { var o = q[1] + LEN * .5 - (((z + q[1]) % LEN) + LEN) % LEN; list.push({ g: g.pool, m: M.all(M.move(q[0], .024, o), M.ry(i), M.size(q[2], 1, q[3])), mode: 2, alpha: wet * .72, noShadow: true }); });
        for (var n = 0; n < 16; n++) { var ph = (t * 1.6 + n * .37) % 1, cy = Math.floor(t * 1.6 + n * .37); list.push({ g: g.ripple, m: M.all(M.move((K.hash(n, cy) - .5) * 7 - 1, .032, K.hash(cy, n) * 8 - 2), M.size(.04 + ph * .2)), alpha: wet * (1 - ph) * .6, noShadow: true }); }
        drops(g.rain, 11.5, wet * .72);
      }
      if (bow > .03) list.push({ g: g.bow, m: M.all(M.move(17, -1.6, 3), M.ry(-.12)), alpha: bow * .5, noShadow: true });
      if (here === 4) drops(g.snow, .85, .95, true); else if (here === 1 && wet < .3) drops(g.petal, .5, .95, true);

      // ---------- камера ----------
      s.turn(dt); if (!s.held && mv) { s.yaw *= Math.pow(.35, dt); s.pitch *= Math.pow(.35, dt); } s.yaw = K.clamp(s.yaw, -1.1, .75);
      var tall = v.asp < 1.15, d = (tall ? 8.4 / Math.max(.6, v.asp) : 8.6), a = -1.13 + s.yaw, e = .2 + s.pitch, tz = tall ? 1.35 : 1.5, ty = tall ? .62 : .95, c;
      if (st === "sit" && !R) { d *= .86; tz = .75; ty = .8; }
      if (D.show && !R) { d = tall ? 6.6 : 5.6; tz = 0; ty = .98; e = .06 + s.pitch; }
      else if (st === "cheer" && !rocks.length && !R || st === "wave") { d *= .84; tz = .7; }
      if (R) { var rd = tall ? 7.4 : 6.3; c = [x * .5, 3.5, -rd, x * .55, tall ? .7 : .1, 5]; } else c = [sin(a) * d * cos(e), ty + sin(e) * d, tz + cos(a) * d * cos(e), 0, ty, tz];
      cam = cam && mv ? cam.map(function (q, i) { return q + (c[i] - q) * (s.held ? 1 : 1 - Math.pow(R ? .01 : .04, dt)); }) : c;
      if (shake > 0) shake = Math.max(0, shake - dt); var j = shake * .22;
      v.fov = .5; v.eye = [cam[0] + sin(t * 71) * j, cam[1] + sin(t * 57) * j, cam[2]]; v.to = [cam[3], cam[4] + sin(t * 63) * j, cam[5]];
      var tg = tags.firstChild; if (tg) { var f = rocks[0], on = !!f && !f.hit && !R && !D.camp && !D.show && v.asp > 1.15; tg.hidden = !on; if (on) { tg._p = [0, 1.75, f.z - z]; if (tg._id !== f.id) { tg._id = f.id; tg.textContent = f.title; } } else tg._p = [0, 0, 0]; }
      v.live = mv; v.busy = false; return list;
    }

    // ---------- управление ----------
    s.wake = v.wake; K.spin(v.el, s); if (K.theme) K.theme(v); box.tabIndex = 0;
    var P0 = null;
    v.el.addEventListener("pointerdown", function (e) { P0 = [e.clientX, e.clientY]; });
    v.el.addEventListener("pointermove", function (e) { if (!R || !P0) return; s.yaw = s.pitch = s.vy = 0; var dx = e.clientX - P0[0], dy = e.clientY - P0[1]; if (Math.abs(dx) > 34) { api.move(dx > 0 ? 1 : -1); P0 = [e.clientX, e.clientY]; } else if (dy < -34) { api.jump(); P0 = [e.clientX, e.clientY]; } });
    ["pointerup", "pointercancel"].forEach(function (n) { v.el.addEventListener(n, function () { P0 = null; }); });
    s.tap = function () { if (R) api.jump(); else if (!D.camp && (st === "idle" || st === "wave")) { set(Math.random() < .5 ? "wave" : "jump"); at = 0; say("tap"); v.wake(); } };
    box.addEventListener("keydown", function (e) {
      if (e.target !== box) return;
      if (R) { var k = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (k) { e.preventDefault(); api.move(k); } else if (e.key === " " || e.key === "ArrowUp" || e.key === "Enter") { e.preventDefault(); api.jump(); } }
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); s.tap(); } else s.key(e);
    });
    box.appendChild(v.el); tags = document.createElement("div"); tags.className = "w3-tags"; tags.setAttribute("aria-hidden", "true"); box.appendChild(tags);
    var tg = document.createElement("span"); tg.className = "rd-stop w3-one hr-tag"; tg._p = [0, 0, 0]; tags.appendChild(tg);

    var api = {
      el: box, view: v, s: s,
      set: function (d, fail) {
        var old = D, un = d.quests.filter(function (q) { return !q.done; }); d.back = fail; d.all = d.quests.length > 0 && !un.length; D = d;
        if (!old) { regs = [[-1e9, d.region]]; lay(); }
        else if (old.region !== d.region) regs = [regs[regs.length - 1], [Math.floor((z + 9) / LEN) + 1, d.region]];
        if (old && !R) {
          var had = rocks.map(function (r) { return r.id; }), keep = K.still() || old.uid !== d.uid;
          var fell = d.quests.filter(function (q) { return q.done && had.indexOf(q.id) >= 0 && hits.indexOf(q.id) < 0 && !(rocks[0] && rocks[0].hit && rocks[0].id === q.id); }).map(function (q) { return q.id; });
          var live = un.map(function (q) { return q.id; }), extra = live.filter(function (k) { return had.indexOf(k) < 0; }), gone = had.filter(function (k) { return live.indexOf(k) < 0 && fell.indexOf(k) < 0 && hits.indexOf(k) < 0; });
          if (old.uid !== d.uid) regs = [[-1e9, d.region]];
          if (keep || (extra.length || gone.length) && !fell.length && !hits.length && st !== "strike") lay();
          else { hits = hits.filter(function (k) { return live.indexOf(k) < 0; }).concat(fell); }
          rocks.forEach(function (r) { un.forEach(function (q) { if (q.id === r.id && r.title !== q.title) { r.title = q.title; tg._id = null; } }); });
          if (!d.quests.length) chest = 0;
        }
        box.setAttribute("aria-label", d.label || ""); v.wake();
      },
      play: function () { if (K.still() || v.weak) return false; hits = []; R = { z0: z, rows: {}, seed: Math.floor(Math.random() * 900), lane: 0, coins: 0, life: 3, t: 0, safe: 0, wait: .9 }; x = y = vy = 0; bits = []; box.classList.add("is-run"); v.el.style.touchAction = "none"; v.wake(); box.focus({ preventScroll: true }); return true; },
      weather: function (k) { sky = k || null; v.wake(); },
      stop: function () { quit(); set("idle"); v.wake(); },
      // камера смотрит вперёд по дороге: правая сторона экрана — это минус x
      move: function (k) { if (R) R.lane = K.clamp(R.lane - k, -1, 1); }, jump: function () { if (R && y === 0) { vy = 7.4; y = .01; } },
      state: function () { return { st: st, rocks: rocks.length, hits: hits.length, open: open, run: !!R, coins: R ? R.coins : 0, life: R ? R.life : 0, z: z }; }
    };
    return api;
  }
  U.scene3d.add("hero", make);
})(window.ULA);
