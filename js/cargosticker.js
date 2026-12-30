// =====================================================
// ULA FACTORY — КАРГО: ЧТЕНИЕ НАКЛЕЙКИ. Фото → текст прямо на телефоне сотрудника (ocr/, scripts/fetch_ocr.sh),
// фото никуда не отправляется. Из текста берём всё, похожее на код клиента (OSH-101); чей это код, отвечает база
// (cargo_sticker, файл 108). Хозяина ставим сами, только если на наклейке читается и код, и имя; иначе спрашиваем.
// U.sticker = { read(фото) → текст, codes(текст) → ["OSH-101"], sure(текст, клиент), find(фото, спросить) → { list, sure } }
// =====================================================
(function (U) {
  "use strict";
  var DIR = "ocr/", worker = null, idle = null;

  function script() {
    return new Promise(function (ok, bad) {
      if (window.Tesseract) return ok();
      var s = document.createElement("script");
      s.src = DIR + "tesseract.min.js"; s.async = true; s.onload = function () { ok(); }; s.onerror = function () { s.remove(); bad(new Error("ocr_load")); };
      document.head.appendChild(s);
    });
  }
  function engine() {
    clearTimeout(idle);
    if (!worker) {
      var base = new URL(DIR, document.baseURI).href;
      worker = script().then(function () {
        return window.Tesseract.createWorker("eng", 1, { workerPath: base + "worker.min.js", workerBlobURL: false, corePath: base + "core.wasm.js", langPath: base.replace(/\/$/, ""), errorHandler: function () { /* ошибка придёт в промис */ } });
      }).then(async function (w) { await w.setParameters({ tessedit_pageseg_mode: "11", user_defined_dpi: "200" }); return w; });
      worker.catch(function () { worker = null; });
    }
    return worker;
  }
  // две минуты без работы — освобождаем память телефона
  function rest() { clearTimeout(idle); idle = setTimeout(function () { var w = worker; worker = null; if (w) w.then(function (x) { x.terminate(); }, function () { /* не запустился */ }); }, 120000); }

  // серый снимок с растянутым контрастом, при нужде повёрнутый
  function canvas(img, turn) {
    var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1.6, 1800 / Math.max(w, h)), side = turn % 180 !== 0;
    var cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
    w = Math.round(w * k); h = Math.round(h * k);
    cv.width = side ? h : w; cv.height = side ? w : h;
    cx.translate(cv.width / 2, cv.height / 2); cx.rotate(turn * Math.PI / 180); cx.drawImage(img, -w / 2, -h / 2, w, h);
    var im = cx.getImageData(0, 0, cv.width, cv.height), d = im.data, hist = new Uint32Array(256), i, g, n = d.length / 4;
    for (i = 0; i < d.length; i += 4) { g = (d[i] * 77 + d[i + 1] * 151 + d[i + 2] * 28) >> 8; d[i] = g; hist[g]++; }
    var lo = 0, hi = 255, a = 0;
    while (lo < 254 && (a += hist[lo]) < n * .02) lo++;
    for (a = 0; hi > lo + 1 && (a += hist[hi]) < n * .1;) hi--;
    for (i = 0; i < d.length; i += 4) { g = Math.max(0, Math.min(255, (d[i] - lo) * 255 / (hi - lo))); d[i] = d[i + 1] = d[i + 2] = g; }
    cx.setTransform(1, 0, 0, 1, 0, 0); cx.putImageData(im, 0, 0);
    return cv;
  }
  function picture(blob) {
    return new Promise(function (ok, bad) {
      var u = URL.createObjectURL(blob), i = new Image();
      i.onload = function () { URL.revokeObjectURL(u); ok(i); }; i.onerror = function () { URL.revokeObjectURL(u); bad(new Error("bad_photo")); };
      i.src = u;
    });
  }
  async function pass(img, turn) { var w = await engine(), r = await w.recognize(canvas(img, turn)); return r.data.text || ""; }
  async function read(blob) { try { return await pass(await picture(blob), 0); } finally { rest(); } }

  // «OSH-101», «0SH 1O1», «OSH101» → OSH-101; буквы вместо цифр в номере исправляем, букву в начале решает база
  var NUM = { O: 0, Q: 0, D: 0, I: 1, L: 1, Z: 2, S: 5, B: 8, G: 6 };
  function codes(text) {
    var out = [], up = String(text || "").toUpperCase().replace(/[–—−_]/g, "-");
    function add(a, b) {
      if (!/\d/.test(b) || !/[A-Z]/.test(a)) return;
      var c = a + "-" + b.replace(/[A-Z]/g, function (x) { return NUM[x]; });
      if (out.indexOf(c) < 0 && out.length < 40) out.push(c);
    }
    up.replace(/([A-Z0-9]{2,6}) ?[-.~] ?([0-9OQDILZSBG]{1,6})(?![A-Z0-9])/g, function (m, a, b) { add(a, b); return m; });
    up.replace(/(?:^|[^A-Z0-9])([A-Z0-9]{0,5}[A-Z]) ?(\d[0-9OQDILZSBG]{1,5})(?![A-Z0-9])/g, function (m, a, b) { if (a.length > 1) add(a, b); return m; });
    return out;
  }
  function flat(s) { return U.cnAddr.latin(s).toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/0/g, "O").replace(/1/g, "I").replace(/5/g, "S").replace(/8/g, "B"); }
  // имя клиента тоже есть на наклейке — тогда сомнений нет
  function sure(text, cl) {
    var all = flat(text);
    return String(cl.name || "").split(/\s+/).some(function (w) { var x = flat(w); return x.length >= 4 && all.indexOf(x) >= 0; });
  }
  // ask(коды) → Promise<список клиентов>; фото могли снять боком — поворачиваем, пока код не найдётся
  async function find(blob, ask) {
    try {
      var img = await picture(blob), seen = false;
      for (var i = 0; i < 4; i++) {
        var text = await pass(img, [0, 90, 270, 180][i]), l = codes(text);
        if (l.length) {
          seen = true;
          var list = await ask(l), good = list.filter(function (x) { return sure(text, x); });
          if (list.length) return { list: list, sure: good.length === 1 ? good[0] : null };
        }
      }
      return { list: [], sure: null, seen: seen };
    } finally { rest(); }
  }
  U.sticker = { read: read, codes: codes, sure: sure, find: find };
})(window.ULA);
