// =====================================================
// ULA FACTORY — КАРГО: сканер. Три способа ввести штрих-код:
//   1) аппарат (USB / Bluetooth) — работает как клавиатура: быстро «печатает» код и нажимает Enter;
//      раскладка клавиатуры не важна — берём физическую клавишу, а не букву;
//   2) камера телефона — BarcodeDetector браузера, а где его нет (iPhone) — свой чтец js/barcode.js;
//   3) набрать руками.
// Плюс звук («пик»), голос («Ячейка двенадцать») и очередь: пропал интернет — коды ждут на устройстве.
// =====================================================
(function (U) {
  "use strict";
  var KEYMAP = { Minus: "-", Equal: "=", Slash: "/", Period: ".", Comma: ",", Semicolon: ";", Space: " ", NumpadSubtract: "-", NumpadDecimal: ".", NumpadDivide: "/" };
  var SHIFT = { Slash: "?", Equal: "+", Minus: "_", Semicolon: ":", Digit7: "&" };

  // символ по физической клавише (аппарат при русской раскладке прислал бы «НЕ» вместо «YT»)
  function keyChar(e) {
    if (e.ctrlKey || e.metaKey || e.altKey || !e.key || e.key.length !== 1) return "";
    var k = e.code || "", m;
    if (!k) return e.key;   // часть Bluetooth-сканеров на Android код клавиши не сообщает
    if (e.shiftKey && SHIFT[k]) return SHIFT[k];
    if ((m = /^Key([A-Z])$/.exec(k))) return /[A-Za-z]/.test(e.key) ? e.key : e.shiftKey ? m[1] : m[1].toLowerCase();
    if ((m = /^(?:Digit|Numpad)(\d)$/.exec(k))) return m[1];
    return KEYMAP[k] || (e.key.charCodeAt(0) < 127 ? e.key : "");
  }

  // ---------- аппарат ----------
  // onCode(код). active() — сейчас можно ли принимать коды. Поля с data-scan принимают и код, и обычный ввод.
  function listen(active, onCode) {
    var buf = "", last = 0;
    function gap() { try { return +localStorage.getItem("cg_gap") || 120; } catch (e) { return 120; } }   // медленному Bluetooth-сканеру — больше (js/cargosetup.js)
    document.addEventListener("keydown", function (e) {
      if (!active()) { buf = ""; return; }
      var el = e.target, field = /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName || ""), scanField = field && el.hasAttribute("data-scan");
      var now = Date.now();
      if (now - last > gap()) buf = "";
      last = now;
      if (e.key === "Enter" || e.key === "Tab") {
        // серия быстрых нажатий, законченная Enter, — это аппарат; руками так не набрать
        if (buf.length >= 5 && (!field || scanField)) {
          var code = buf;
          buf = "";
          e.preventDefault(); e.stopPropagation();
          if (scanField) el.value = el.getAttribute("data-was") || "";
          onCode(code);
        }
        buf = "";
        return;
      }
      var ch = keyChar(e);
      if (!ch) { if (/^(Backspace|Delete|Arrow|Escape)/.test(e.key || "")) buf = ""; return; }   // правят руками — это не аппарат
      if (!buf && scanField) el.setAttribute("data-was", el.value);
      buf += ch;
      // в поле штрих-кода русская буква сразу заменяется на латинскую с той же клавиши
      // (кроме поля поиска по имени: data-free)
      if (scanField && ch !== e.key && el.setRangeText && !el.hasAttribute("data-free")) {
        e.preventDefault();
        el.setRangeText(ch, el.selectionStart, el.selectionEnd, "end");
      }
    }, true);
  }

  // ---------- звук и голос ----------
  var ac = null;
  function on(key) { try { return localStorage.getItem(key) !== "0"; } catch (e) { return true; } }
  function set(key, v) { try { localStorage.setItem(key, v ? "1" : "0"); } catch (e) { /* ignore */ } }

  function beep(kind) {
    if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) { try { navigator.vibrate(kind === "bad" ? [90, 60, 90] : 35); } catch (e) { /* ignore */ } }
    if (!on("cg_sound")) return;
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      window.ULA.wakeSound(ac, function () { ac = null; });
      var notes = kind === "bad" ? [[220, 0, .16], [170, .19, .24]] : kind === "warn" ? [[740, 0, .08], [740, .13, .08]] : [[1560, 0, .07]];
      notes.forEach(function (n) {
        var o = ac.createOscillator(), g = ac.createGain(), at = ac.currentTime + n[1];
        o.type = kind === "bad" ? "sawtooth" : "square"; o.frequency.value = n[0];
        g.gain.setValueAtTime(.0001, at); g.gain.exponentialRampToValueAtTime(.12, at + .008); g.gain.exponentialRampToValueAtTime(.0001, at + n[2]);
        o.connect(g); g.connect(ac.destination); o.start(at); o.stop(at + n[2] + .02);
      });
    } catch (e) { /* без звука тоже работает */ }
  }

  function say(text) {
    if (!on("cg_voice") || !window.speechSynthesis || !text) return;
    try {
      var u = new SpeechSynthesisUtterance(text);
      u.lang = { ru: "ru-RU", en: "en-US", zh: "zh-CN", vi: "vi-VN" }[getLang()] || "ru-RU";
      u.rate = 1.15;
      speechSynthesis.cancel();   // важна последняя посылка, а не очередь из старых
      speechSynthesis.speak(u);
    } catch (e) { /* ignore */ }
  }

  // ---------- камера ----------
  var cam = null;
  function stopCamera() {
    if (!cam) return;
    cam.dead = true;
    clearTimeout(cam.timer);
    if (cam.stream) cam.stream.getTracks().forEach(function (x) { x.stop(); });
    cam = null;
  }

  // video — элемент на странице; onCode(код); возвращает Promise: ошибка — "denied" | "none"
  async function startCamera(video, onCode) {
    stopCamera();
    var my = cam = { dead: false, seen: {} };
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { cam = null; throw new Error("none"); }
    try {
      my.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
    } catch (e) {
      if (cam === my) cam = null;
      throw new Error(/NotAllowed|Security/.test(e.name || "") ? "denied" : "none");
    }
    if (my.dead) { my.stream.getTracks().forEach(function (x) { x.stop(); }); return; }   // успели закрыть, пока спрашивали разрешение
    video.srcObject = my.stream;
    video.setAttribute("playsinline", "");
    video.muted = true;
    await video.play().catch(function () { /* начнётся само, когда появится кадр */ });
    var det = null;
    if (window.BarcodeDetector) {
      try {
        var have = await window.BarcodeDetector.getSupportedFormats();
        var want = ["code_128", "ean_13", "code_39", "itf", "qr_code"].filter(function (f) { return have.indexOf(f) !== -1; });
        if (want.indexOf("code_128") !== -1) det = new window.BarcodeDetector({ formats: want });
      } catch (e) { det = null; }
    }
    var cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
    async function tick() {
      if (my.dead) return;
      var code = null;
      if (video.readyState >= 2 && video.videoWidth) {
        try {
          if (det) { var r = await det.detect(video); code = r[0] && r[0].rawValue; }
          if (!code) {
            // середина кадра — там, где на экране рамка
            var vw = video.videoWidth, vh = video.videoHeight, sw = Math.round(vw * .92), sh = Math.round(Math.min(vh * .5, sw * .6)), k = Math.min(1, 1280 / sw);
            cv.width = Math.round(sw * k); cv.height = Math.round(sh * k);
            cx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, cv.width, cv.height);
            code = U.barcode.decode(cx.getImageData(0, 0, cv.width, cv.height));
          }
        } catch (e) { det = null; }
      }
      if (my.dead) return;
      var now = Date.now();
      if (code) {
        // камера видит код много раз подряд — считаем его одним «пик», пока он не исчезнет из кадра
        if (!my.seen[code] || now - my.seen[code] > 2500) onCode(code);
        my.seen[code] = now;
      }
      my.timer = setTimeout(tick, code ? 350 : 90);
    }
    tick();
  }

  // ---------- очередь без интернета ----------
  function qKey(ws) { return "cg_queue_" + ws; }
  function queue(ws) { try { return JSON.parse(localStorage.getItem(qKey(ws)) || "[]"); } catch (e) { return []; } }
  function saveQueue(ws, list) { try { localStorage.setItem(qKey(ws), JSON.stringify(list.slice(-2000))); return true; } catch (e) { return false; } }
  function isNetErr(err) {
    return navigator.onLine === false || /failed to fetch|load failed|networkerror|network request|timeout|timed out|aborted/i.test(String((err && (err.message || err)) || ""));
  }

  U.cargoScan = { listen: listen, beep: beep, say: say, on: on, set: set, startCamera: startCamera, stopCamera: stopCamera, cameraOn: function () { return !!cam; },
    queue: queue, saveQueue: saveQueue, isNetErr: isNetErr, keyChar: keyChar };
})(window.ULA);
