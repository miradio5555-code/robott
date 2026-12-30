// =====================================================
// ULA FACTORY — штрих-код Code 128: нарисовать (этикетки, страница клиента) и прочитать с камеры.
// Свой чтец нужен там, где в браузере нет BarcodeDetector (Safari на iPhone). Трек-номера китайских
// служб доставки печатают именно в Code 128. Тест: tests/barcode_test.mjs.
//   ULA.barcode.svg(текст, {height, label})   → строка SVG
//   ULA.barcode.decode(ImageData)              → текст или null
// =====================================================
(function (U) {
  "use strict";
  // ширины полос и пробелов для значений 0…106 (106 — «стоп»)
  var W = ("212222,222122,222221,121223,121322,131222,122213,122312,132212,221213,221312,231212,112232,122132,122231,113222,123122,123221,223211,221132," +
    "221231,213212,223112,312131,311222,321122,321221,312212,322112,322211,212123,212321,232121,111323,131123,131321,112313,132113,132311,211313," +
    "231113,231311,112133,112331,132131,113123,113321,133121,313121,211331,231131,213113,213311,213131,311123,311321,331121,312113,312311,332111," +
    "314111,221411,431111,111224,111422,121124,121421,141122,141221,112214,112412,122114,122411,142112,142211,241211,221114,413111,241112,134111," +
    "111242,121142,121241,114212,124112,124211,411212,421112,421211,212141,214121,412121,111143,111341,131141,114113,114311,411113,411311,113141," +
    "114131,311141,411131,211412,211214,211232,2331112").split(",");

  // значения символов: длинные ряды цифр — набором C (две цифры в одном знаке), остальное — набором B
  function values(text) {
    var s = String(text), out = [], set = "", i = 0;
    while (i < s.length) {
      var d = /^\d+/.exec(s.slice(i)), n = d ? d[0].length : 0;
      if (n >= 4 || (n >= 2 && n === s.length && n % 2 === 0)) {
        if (n % 2 && set !== "C") {   // нечётное число цифр: первую — набором B
          if (set !== "B") { out.push(set ? 100 : 104); set = "B"; }
          out.push(s.charCodeAt(i) - 32); i++; n--;
        }
        if (set !== "C") { out.push(set ? 99 : 105); set = "C"; }
        for (; n >= 2; n -= 2, i += 2) out.push(+s.substr(i, 2));
        continue;
      }
      var ch = s.charCodeAt(i);
      if (ch < 32 || ch > 126) return null;
      if (set !== "B") { out.push(set ? 100 : 104); set = "B"; }
      out.push(ch - 32); i++;
    }
    if (!out.length) return null;
    var sum = out[0];
    for (var k = 1; k < out.length; k++) sum += out[k] * k;
    out.push(sum % 103, 106);
    return out;
  }

  function modules(text) {
    var v = values(text);
    return v ? v.map(function (x) { return W[x]; }).join("") : null;
  }

  function svg(text, opt) {
    var m = modules(text), o = opt || {}, h = o.height || 60, x = 10, d = "";
    if (!m) return "";
    for (var i = 0; i < m.length; i++) {
      if (i % 2 === 0) d += "M" + x + " 0h" + m[i] + "v" + h + "h-" + m[i] + "z";
      x += +m[i];
    }
    return '<svg class="bc-svg" viewBox="0 0 ' + (x + 10) + " " + h + '" preserveAspectRatio="none" role="img" aria-label="' +
      String(o.label || text).replace(/[&<>"]/g, "") + '"><path fill="currentColor" d="' + d + '"/></svg>';
  }

  // ---------- чтение ----------
  // шесть полос подряд → значение символа (или -1)
  function match(runs, i, from) {
    var sum = 0, k;
    for (k = 0; k < 6; k++) sum += runs[i + k];
    // сравниваем и сами полосы, и пары «полоса + пробел»: пары не портит ни размытие, ни жирная печать
    var best = -1, b1 = 99, b2 = 99;
    for (var v = from || 0; v < 106; v++) {
      var err = 0;
      for (k = 0; k < 6 && err < b2; k++) {
        err += Math.abs(runs[i + k] * 11 / sum - +W[v][k]) * .5;
        if (k < 5) err += Math.abs((runs[i + k] + runs[i + k + 1]) * 11 / sum - +W[v][k] - +W[v][k + 1]);
      }
      if (err < b1) { b2 = b1; b1 = err; best = v; } else if (err < b2) b2 = err;
    }
    return b1 < 3.2 && b2 - b1 > .3 ? best : -1;
  }

  function text(vals) {
    var sum = vals[0], n = vals.length, i;
    for (i = 1; i < n - 1; i++) sum += vals[i] * i;
    if (n < 4 || sum % 103 !== vals[n - 1]) return null;
    var set = { 103: "A", 104: "B", 105: "C" }[vals[0]], out = "", once = "";
    for (i = 1; i < n - 1; i++) {
      var v = vals[i], s = once || set;
      once = "";
      if (s === "C") {
        if (v < 100) out += (v < 10 ? "0" : "") + v; else if (v === 100) set = "B"; else if (v === 101) set = "A";
        continue;
      }
      if (v < 96) out += String.fromCharCode(s === "A" && v >= 64 ? v - 64 : v + 32);
      else if (v === 98) once = s === "A" ? "B" : "A";
      else if (v === 99) set = "C";
      else if (v === 100 && s === "A") set = "B";
      else if (v === 101 && s === "B") set = "A";
    }
    return out || null;
  }

  // runs: чередование светлого и тёмного, runs[0] — светлое
  function fromRuns(runs) {
    for (var i = 1; i + 25 < runs.length; i += 2) {
      var sum = 0;
      for (var q = 0; q < 6; q++) sum += runs[i + q];
      if (runs[i - 1] < sum / 11 * 4) continue;   // перед кодом должно быть чистое поле
      var st = match(runs, i, 103);
      if (st < 0 || match(runs, i) !== st) continue;
      var vals = [st], p = i + 6;
      while (p + 6 < runs.length) {
        var w = 0;
        for (q = 0; q < 6; q++) w += runs[p + q];
        // «стоп»: 2331112 — семь полос, 13 модулей
        var w7 = w + runs[p + 6], off = 0;
        for (q = 0; q < 7; q++) off += Math.abs(runs[p + q] * 13 / w7 - +W[106][q]);
        if (off < 2.6) { var r = text(vals); if (r) return r; }
        if (w < sum * .6 || w > sum * 1.6) break;
        var v = match(runs, p);
        if (v < 0 || v > 102) break;
        vals.push(v);
        p += 6;
      }
    }
    return null;
  }

  // Края полос — там, где яркость меняется быстрее всего (а не там, где она пересекает порог):
  // такое место почти не сдвигается ни от размытия, ни от тени, ни от жирной печати.
  // wide — сглаженный вариант для размытых и зернистых кадров; узкий — для мелкого кода
  function line(lum) { return scan(lum, true) || scan(lum, false); }
  function scan(lum, wide) {
    var n = lum.length, i, lo = 255, hi = 0, g = new Float32Array(n), top = 0, near = [];
    for (i = 0; i < n; i++) { if (lum[i] < lo) lo = lum[i]; if (lum[i] > hi) hi = lum[i]; }
    if (hi - lo < 36) return null;
    for (i = 2; i < n - 2; i++) g[i] = wide ? (lum[i + 1] - lum[i - 1]) * 2 + lum[i + 2] - lum[i - 2] : lum[i + 1] - lum[i - 1];
    for (i = 0; i < n; i++) { var ab = Math.abs(g[i]); if (ab > top) top = ab; if (!(near[i >> 3] >= ab)) near[i >> 3] = ab; }
    var edges = [], win = Math.max(20, Math.round(n / 12)), loc = 0, min = top * .12;
    for (i = 1; i < n - 1; i++) {
      // порог — от самых резких краёв рядом
      if (i % 8 === 1) { loc = 0; for (var q = Math.max(0, (i - win) >> 3); q <= (Math.min(n - 1, i + win) >> 3); q++) if (near[q] > loc) loc = near[q]; }
      var m = Math.abs(g[i]);
      var sign = g[i] < 0 ? -1 : 1, l = g[i - 1] * sign, r = g[i + 1] * sign;
      if (m < min || m < loc * .2 || m < l || m <= r) continue;
      var den = l - 2 * m + r, at = i + (den ? (l - r) / (2 * den) : 0);
      var last = edges[edges.length - 1];
      if (last && last.s === sign) { if (m > last.m) { last.m = m; last.x = at; } } else edges.push({ x: at, m: m, s: sign });
    }
    if (edges.length && edges[0].s > 0) edges.shift();   // первый край — от светлого к тёмному
    var runs = [], from = 0;
    edges.forEach(function (e) { runs.push(Math.max(e.x - from, .1)); from = e.x; });
    runs.push(n - from);
    if (runs.length < 26) return null;
    var res = fromRuns(runs);
    if (res) return res;
    // вверх ногами
    var back = runs.slice().reverse();
    if (back.length % 2 === 0) back.unshift(1e3);
    return fromRuns(back);
  }

  function decode(img) {
    var w = img.width, h = img.height, d = img.data, lum, i, k, off, r;
    function px(x, y) { var p = (y * w + x) * 4; return d[p] * .3 + d[p + 1] * .59 + d[p + 2] * .11; }
    // строки от середины к краям, затем столбцы (код повёрнут набок)
    for (k = 0; k < 25; k++) {
      off = Math.round((k % 2 ? 1 : -1) * Math.ceil(k / 2) * h / 27);
      var y = Math.min(h - 4, Math.max(0, (h >> 1) + off));
      lum = new Float32Array(w);
      for (i = 0; i < w; i++) lum[i] = (px(i, y) + px(i, y + 1) + px(i, y + 2) + px(i, y + 3)) / 4;
      if ((r = line(lum))) return r;
    }
    for (k = 0; k < 15; k++) {
      off = Math.round((k % 2 ? 1 : -1) * Math.ceil(k / 2) * w / 17);
      var x = Math.min(w - 4, Math.max(0, (w >> 1) + off));
      lum = new Float32Array(h);
      for (i = 0; i < h; i++) lum[i] = (px(x, i) + px(x + 1, i) + px(x + 2, i) + px(x + 3, i)) / 4;
      if ((r = line(lum))) return r;
    }
    return null;
  }

  U.barcode = { svg: svg, modules: modules, decode: decode };
})(typeof window !== "undefined" ? (window.ULA = window.ULA || {}) : (globalThis.ULA = globalThis.ULA || {}));
