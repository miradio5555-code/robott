// =====================================================
// ULA FACTORY — «слышу / тишина»: когда человек начал и закончил говорить (для js/jarvis.js и js/jarvisear.js).
//
//   var v = ULA.vad.make();
//   v.feed(rms, ms) → { start: true|false, talk: true|false }   // громкость куска звука и его длина
//   v.noise()                                                    // шум комнаты сейчас
//   ULA.vad.endMs(текст, сколько_говорил_мс)                     // сколько тишины ждать, чтобы считать фразу законченной
//
// Шум комнаты — самый тихий момент за последние 3 секунды: в речи всегда есть просветы между словами, поэтому
// порог сам опускается в тихой комнате (слышно шёпот) и поднимается, когда включили вентилятор или телевизор.
// Раньше порог в шуме «застревал», и запись шла до предела — 30 секунд.
// =====================================================
(function (root) {
  "use strict";
  var WIN_MS = 3000, STEP_MS = 250;
  function rmsOf(data) {
    var s = 0;
    for (var i = 0; i < data.length; i++) s += data[i] * data[i];
    return Math.sqrt(s / Math.max(1, data.length));
  }
  function make() {
    var bins = [], cur = null, curMs = 0, smooth = 0, peak = 0;
    function noise() {
      var m = cur;
      for (var i = 0; i < bins.length; i++) if (m == null || bins[i] < m) m = bins[i];
      return m || 0;
    }
    return {
      noise: noise,
      feed: function (rms, ms) {
        // сглаживаем, чтобы один случайно тихий кусочек не сбил уровень шума
        smooth = smooth ? smooth * 0.6 + rms * 0.4 : rms;
        cur = cur == null ? smooth : Math.min(cur, smooth);
        curMs += ms;
        if (curMs >= STEP_MS) { bins.push(cur); cur = null; curMs = 0; while (bins.length * STEP_MS > WIN_MS) bins.shift(); }
        var n = noise();
        // человек уже говорит — помним, насколько громко: фон намного тише голоса речью не считаем
        peak = Math.max(rms, peak * Math.pow(0.5, ms / 4000));
        var start = Math.min(0.05, Math.max(0.004, n * 2.4)), keep = Math.max(Math.min(0.04, Math.max(0.0028, n * 1.5)), Math.min(peak * 0.07, 0.02));
        return { start: rms > start, talk: rms > keep };
      },
      reset: function () { peak = 0; }
    };
  }
  // Фраза оборвалась на «и», «для», «на»… — человек думает, ждём дольше.
  var HANG = /(^|\s)(и|а|но|или|в|во|на|за|с|со|к|ко|у|о|об|от|до|из|по|для|что|чтобы|если|когда|как|это|ну|э+|эм+|мне|его|ему|and|or|the|a|to|for|of|in|on|with|和|给|把|và|cho|của)$/i;
  function endMs(text, talkMs) {
    var s = String(text || "").toLowerCase().replace(/ё/g, "е").trim();
    if (s && HANG.test(s)) return 2300;
    return talkMs > 4000 ? 1700 : 1400;
  }
  var api = { make: make, rms: rmsOf, endMs: endMs };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.vad = api;
})(typeof window !== "undefined" ? (window.ULA = window.ULA || {}) : null);
