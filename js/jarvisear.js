// =====================================================
// ULA FACTORY — «ухо» Помощника ULA: слышит слово «Ула», пока открыта вкладка сайта (окно помощника можно не открывать).
//
// Слово распознаётся ПРЯМО В БРАУЗЕРЕ (Vosk, voice/ — scripts/fetch_voice.sh): разговоры в комнате никуда
// не отправляются и лимиты ИИ не тратят. На сервер уходит только вопрос, сказанный после «Ула».
// Включается кнопкой с ухом в окне помощника (тариф VIP); в первый раз скачивается модель речи (~45 МБ,
// дальше берётся из памяти браузера). После перезагрузки страницы слушает снова — с первого нажатия
// в любом месте страницы (браузер не даёт включить звук без нажатия).
// Пока помощник говорит, думает или слушает вопрос — «Ула» не ловим (чтобы не услышал сам себя).
// ULA.ear.start() · .stop() · .on() · .loading()
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var AC = window.AudioContext || window.webkitAudioContext || null;
  var CAN = !!(AC && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.WebAssembly && window.Worker && window.fetch);
  // Модель распознаёт всю речь (так точнее, чем искать одно слово: проверено на записях), а «Ула» она пишет
  // по-разному — «ула», «улла», «мулла», «юла»… Засчитываем, если такое слово — первое или второе во фразе
  // («Ула, …», «Эй, Ула, …»): посреди обычного разговора помощник не просыпается.
  var WAKE = { "ула": 1, "улла": 1, "мулла": 1, "юла": 1, "уля": 1, "юля": 1, "аула": 1, "улу": 1, "ulа": 1 };
  var KEEP_S = 35;   // сколько секунд звука держим, чтобы вырезать вопрос после «Ула»
  var E = { on: false, loading: false, model: null, rec: null, ctx: null, stream: null, src: null, proc: null, last: 0, armed: false, pct: 0,
    rate: 48000, fed: 0, ring: [], ringStart: 0, hinted: 0, cap: null, vad: null, hot: false, beat: 0, miss: 0, fix: null, iv: 0, tok: 0 };

  function jv() { return U.jarvis || null; }
  function paint() {
    document.body.classList.toggle("jv-ear-on", E.on);
    document.body.classList.toggle("jv-ear-loading", E.loading);
    var w = document.getElementById("jv-wake");
    if (w) w.classList.toggle("loading", E.loading);
  }
  function loadScript(src) {
    return new Promise(function (ok, bad) {
      if (window.Vosk) return ok();
      var s = document.createElement("script");
      s.src = src; s.async = true; s.onload = function () { ok(); }; s.onerror = function () { bad(new Error("vosk_js")); };
      document.head.appendChild(s);
    });
  }
  // модель — частями (Cloudflare не отдаёт файлы больше 25 МБ); части хранятся в памяти браузера
  async function modelUrl() {
    var man = await fetch("voice/manifest.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw new Error("voice_manifest"); return r.json(); });
    var name = "vosk-" + man.v, cache = null;
    try {
      cache = await caches.open(name);
      (await caches.keys()).forEach(function (k) { if (k.indexOf("vosk-") === 0 && k !== name) caches.delete(k); });
    } catch (e) { cache = null; }
    var blobs = [], got = 0;
    for (var i = 0; i < man.parts.length; i++) {
      var url = "voice/" + man.parts[i] + "?" + man.v;
      var r = cache ? await cache.match(url) : null;
      if (!r) {
        r = await fetch(url);
        if (!r.ok) throw new Error("voice_part");
        if (cache) { try { await cache.put(url, r.clone()); } catch (e) { /* места нет — просто без памяти */ } }
      }
      var b = await r.blob();
      blobs.push(b); got += b.size;
      E.pct = Math.min(99, Math.round(got / man.size * 100));
      var w = document.getElementById("jv-wake");
      if (w) w.setAttribute("data-pct", E.pct + "%");
    }
    return URL.createObjectURL(new Blob(blobs, { type: "application/gzip" }));
  }
  function withTimeout(p, ms, code) {
    return Promise.race([p, new Promise(function (_, bad) { setTimeout(function () { bad(new Error(code)); }, ms); })]);
  }
  // короткий звук «слушаю»
  function chime() {
    try {
      var ctx = E.ctx; if (!ctx) return;
      var o = ctx.createOscillator(), g = ctx.createGain(), t0 = ctx.currentTime;
      o.type = "sine"; o.frequency.setValueAtTime(660, t0); o.frequency.setValueAtTime(990, t0 + 0.09);
      g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      o.connect(g); g.connect(ctx.destination); o.start(t0); o.stop(t0 + 0.24);
    } catch (e) { /* без звука */ }
  }
  function words(text) { return String(text || "").toLowerCase().replace(/ё/g, "е").split(/\s+/).filter(Boolean); }
  // обычно «Ула» — первое или второе слово фразы; пока помощник говорит, в начало фразы может попасть остаток
  // его голоса — тогда ищем во всей фразе
  function wakeAt(list) {
    var j = jv(), lim = j && j.speaking() ? list.length : Math.min(2, list.length);
    for (var i = 0; i < lim; i++) if (WAKE[list[i]]) return i;
    return -1;
  }
  // звук с момента at (секунды от начала слушания) до конца — для вопроса после «Ула»
  function cut(fromS, toS) {
    var a = Math.max(0, Math.round(fromS * E.rate) - E.ringStart), b = Math.round(toS * E.rate) - E.ringStart, out = [], pos = 0;
    E.ring.forEach(function (ch) {
      var s0 = Math.max(a, pos), s1 = Math.min(b, pos + ch.length);
      if (s1 > s0) out.push(ch.subarray(s0 - pos, s1 - pos));
      pos += ch.length;
    });
    return out;
  }
  // ---------- после «Ула»: дослушиваем фразу до паузы (как голосовой режим ChatGPT), потом отправляем ----------
  // Звук берём из памяти «уха» начиная со слова «Ула» — первое слово вопроса не теряется, второй микрофон не нужен.
  var CAP_MAX_MS = 30000, CAP_GIVEUP_MS = 6000;
  function capStart(fromS) {
    var j = jv();
    if (E.cap || !j || j.busy()) return;
    E.cap = { from: Math.max(0, fromS), silence: 0, talk: 0, total: 0, said: "", done: "", need: 600, giveup: CAP_GIVEUP_MS };
    E.last = Date.now(); if (E.vad) E.vad.reset();
    if (j.wakeHint()) chime(); else E.cap = null;
  }
  function capFeed(ch) {
    var C = E.cap, ms = ch.length / E.rate * 1000;
    C.total += ms;
    if (E.hot) { C.silence = 0; C.talk += ms; } else C.silence += ms;
    var j = jv();
    if (!j) { E.cap = null; return; }
    j.level(E.rms);
    // молчат 6 с после «Ула» — значит, вопроса нет
    if (C.talk < C.need && C.total > C.giveup) { E.cap = null; if (C.ptt) j.noSpeech(C.follow); else j.wakeCancel(); return; }
    if (C.talk >= C.need && (C.silence >= U.vad.endMs(C.said, C.talk) || C.total >= CAP_MAX_MS)) capSend();
  }
  function capSend() {
    var j = jv(), C = E.cap;
    if (!C) return;
    var seg = cut(C.from, E.fed / E.rate);
    E.cap = null;
    if (!j || !j.wakeAsk(seg, E.rate, C.said)) { if (j) j.wakeCancel(); }
  }
  // вопрос без «Ула»: нажали микрофон или шар, или помощник ждёт продолжения разговора.
  // Микрофон уже включён — слушаем сразу, второй не открываем (на iPhone два микрофона мешают друг другу)
  function listen(follow) {
    if (!E.on || E.cap) return false;
    var dead = !alive();
    if (E.vad) E.vad.reset();
    E.cap = { from: Math.max(0, E.fed / E.rate - (follow ? 0 : 0.3)), silence: 0, talk: 0, total: 0, said: "", done: "", need: 250, giveup: !follow ? 8000 : jv() && jv().lineOpen() ? 12000 : 7000, ptt: true, follow: !!follow };
    if (dead) revive();   // микрофон замолчал — включаем заново, пока идёт нажатие; вопрос ждёт
    return true;
  }
  // распознавание ещё идёт: «Ула» в начале — сразу открываем окно и слушаем; дальше показываем, что слышим
  function partial(text) {
    var j = jv();
    if (!E.on || !j) return;
    var list = words(text);
    if (E.cap) { E.cap.said = (E.cap.done + " " + (text || "")).trim(); j.livePartial(E.cap.said); return; }
    if (j.recording()) { E.recDone = E.recDone || ""; j.livePartial((E.recDone + " " + (text || "")).trim()); return; }
    E.recDone = "";
    if (j.busy()) return;
    if (wakeAt(list) === -1) return;
    capStart(E.fed / E.rate - 1.6);   // «Ула» прозвучало только что — берём звук с запасом
    j.livePartial(text);
  }
  // фраза закончилась паузой: если «Ула» не поймали по ходу — ловим здесь (точное время слова есть)
  function result(r) {
    var j = jv();
    if (!E.on || !j) return;
    // посреди вопроса была пауза — распознавание закончило кусок; копим куски, чтобы на экране была вся фраза
    if (E.cap) { if (r && r.text) { E.cap.done = (E.cap.done + " " + r.text).trim(); E.cap.said = E.cap.done; j.livePartial(E.cap.done); } return; }
    if (j.recording()) { if (r && r.text) { E.recDone = ((E.recDone || "") + " " + r.text).trim(); j.livePartial(E.recDone); } return; }
    E.recDone = "";
    if (j.busy()) return;
    var list = words(r && r.text), i = wakeAt(list);
    if (i === -1) return;
    var ws = (r && r.result) || [];
    capStart(ws[i] ? ws[i].start - 0.2 : E.fed / E.rate - 2.5);
  }

  function feed(data) {
    if (!E.on || !E.rec) return;
    E.beat = Date.now(); E.miss = 0;
    // помощник думает или записывает ваш вопрос своим микрофоном — сюда подаём тишину: так распознавание
    // не склеит ваш следующий «Ула, …» с прошлой фразой, а время слов не собьётся
    // пока помощник думает — тишина (фразы не склеятся); пока записывает вопрос по кнопке — настоящий звук,
    // чтобы показывать на экране, что он слышит
    var j = jv(), ch = j && j.thinking() && !E.cap ? new Float32Array(data.length) : new Float32Array(data);
    E.vad = E.vad || U.vad.make();
    E.rms = U.vad.rms(data);
    E.hot = E.vad.feed(E.rms, data.length / E.rate * 1000).talk;   // говорят или тишина (js/jarvisvad.js)
    E.ring.push(ch); E.fed += ch.length;
    if (E.cap) capFeed(ch);
    while (E.ring.length && E.fed - E.ringStart - E.ring[0].length > KEEP_S * E.rate) E.ringStart += E.ring.shift().length;
    try { E.rec.acceptWaveformFloat(ch, E.rate); } catch (e) { /* ignore */ }
  }

  // ---------- микрофон: включить, проверить, что звук правда идёт, и оживить ----------
  // iPhone усыпляет звук: после касания-прокрутки, блокировки экрана, звонка или другого приложения. Раньше «ухо»
  // считало себя включённым, и помощник вечно писал «Говорите…», а на сервер ничего не уходило.
  async function openMic() {
    if (E.ctx && E.ctx.state === "closed") E.ctx = null;
    if (jv()) jv().session("auto");
    E.ctx = E.ctx || new AC();
    try { E.ctx.resume(); } catch (e) { /* ignore */ }
    // микрофон: 8 секунд без ответа — обычно в настройках Mac/Windows браузеру не разрешён микрофон
    var tk = E.tok, st = await withTimeout(navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }), 8000, "mic_hang");
    if (tk !== E.tok) { st.getTracks().forEach(function (x) { x.stop(); }); return; }
    E.stream = st;
    if (E.ctx.state !== "running") { try { E.ctx.resume(); } catch (e) { /* ignore */ } }   // с разрешённым микрофоном iPhone включает звук и без нажатия
  }
  function wire() {
    try { if (E.rec) E.rec.remove(); } catch (e) { /* ignore */ }
    E.rate = E.ctx.sampleRate; E.fed = 0; E.ring = []; E.ringStart = 0;
    E.rec = new E.model.KaldiRecognizer(E.rate);
    E.rec.setWords(true);   // время каждого слова — чтобы вырезать вопрос после «Ула»
    E.rec.on("partialresult", function (m) { partial(m && m.result && m.result.partial); });
    E.rec.on("result", function (m) { result(m && m.result); });
    E.src = E.ctx.createMediaStreamSource(E.stream);
    E.proc = E.ctx.createScriptProcessor(4096, 1, 1);
    // звук идёт в распознавание всегда (иначе собьётся время слов); пока помощник сам говорит — ответы распознавания
    // не используем (result/partial смотрят j.busy())
    E.proc.onaudioprocess = function (ev) { feed(ev.inputBuffer.getChannelData(0)); };
    E.src.connect(E.proc); E.proc.connect(E.ctx.destination);
    E.beat = Date.now(); E.miss = 0;
  }
  function unwire() {
    try { if (E.proc) { E.proc.onaudioprocess = null; E.proc.disconnect(); } if (E.src) E.src.disconnect(); } catch (e) { /* ignore */ }
    if (E.stream) E.stream.getTracks().forEach(function (x) { x.stop(); });
    E.stream = E.src = E.proc = null;
  }
  function alive() {
    if (!E.on || !E.ctx || E.fix) return false;
    var tr = E.stream && E.stream.getTracks()[0];
    return E.ctx.state === "running" && !!tr && tr.readyState !== "ended" && !tr.muted && Date.now() - E.beat < 1500;
  }
  function revive() {
    if (E.fix) return E.fix;
    unwire();
    var old = E.ctx; E.ctx = null;
    try { if (old) old.close(); } catch (e) { /* ignore */ }
    E.fix = openMic().then(function () {
      if (!E.on) { unwire(); return; }
      wire();
      return new Promise(function (ok, bad) {   // верим только пришедшему звуку
        var t0 = Date.now(), b0 = E.beat, iv = setInterval(function () {
          if (E.beat > b0) { clearInterval(iv); ok(); } else if (Date.now() - t0 > 2500) { clearInterval(iv); bad(new Error("mic_silent")); }
        }, 60);
      });
    }).then(function () {
      E.fix = null; if (!E.on) return;
      if (E.cap) { E.cap.from = 0; E.cap.total = E.cap.talk = E.cap.silence = 0; }
      var j = jv(); if (j && E.cap) j.earReady();
    }).catch(function () {   // не вышло — не притворяемся, что слушаем: говорим и ждём следующего нажатия
      E.fix = null; var cap = E.cap, j = jv();
      stop(true);
      if (j && cap) { j.earLost(); c.toast(t("jv_mic_silent"), "error"); }
      arm();
    });
    return E.fix;
  }
  // раз в полторы секунды: звук идёт? Нет — сначала будим, не помогло — включаем микрофон заново
  function watch() {
    clearInterval(E.iv);
    E.iv = setInterval(check, 1500);
  }
  function check() {
    var j = jv();
    if (!E.on || E.fix || document.hidden || !E.ctx || !E.stream) return;
    if (alive()) { E.miss = 0; return; }
    if (j && (j.speaking() || j.recording())) return;   // голос ответа или другая запись — не мешаем
    if (E.miss++ < 1) { try { E.ctx.resume(); } catch (e) { /* ignore */ } return; }
    revive();
  }
  document.addEventListener("visibilitychange", function () { if (!document.hidden) { E.beat = Math.max(E.beat, Date.now() - 1000); check(); setTimeout(check, 700); } });

  async function start() {
    var j = jv();
    if (E.on || E.loading) return;
    if (!CAN) { c.toast(t("jv_ear_unsupported"), "error"); if (j) j.setWakeFlag(false); return; }
    if (j && !j.allowed()) { if (j) j.setWakeFlag(false); j.offerVip(); return; }
    E.loading = true; paint();
    var tok = ++E.tok, off = function () { return tok !== E.tok; };   // выключили, пока загружалось — не включаемся
    try {
      await openMic();
      if (off()) { return; }
      if (!E.model) {
        c.toast(t("jv_ear_loading"), "ok");
        await loadScript("voice/vosk.js");
        var url = await modelUrl();
        if (off()) { URL.revokeObjectURL(url); return; }
        var model = await window.Vosk.createModel(url);
        URL.revokeObjectURL(url);
        if (off()) { try { model.terminate(); } catch (e) { /* ignore */ } return; }
        E.model = model;
      }
      wire();
      E.on = true; E.loading = false; paint(); watch();
      if (j) { j.setWakeFlag(true); j.state("wake"); }
      c.toast(t("jv_wake_on"), "ok");
    } catch (err) {
      if (off()) return;
      var m = String(err && (err.name || err.message) || "");
      E.loading = false; stop(true);
      if (j) j.setWakeFlag(false);
      c.toast(t(/mic_hang|NotReadable/.test(m) ? "jv_mic_hang" : /NotAllowed/.test(m) ? "jv_mic_denied" : /NotFound/.test(m) ? "jv_mic_none" : "jv_ear_fail"), "error");
    }
    paint();
  }

  function stop(keepModel) {
    E.tok++; E.loading = false; clearInterval(E.iv); unwire();
    try { if (E.rec) E.rec.remove(); } catch (e) { /* ignore */ }
    E.rec = null;
    E.on = false; E.cap = null; E.vad = null;
    if (!keepModel && E.model) { try { E.model.terminate(); } catch (e) { /* ignore */ } E.model = null; }   // память браузера освобождаем
    paint();
  }

  // после перезагрузки: слушать снова с первого нажатия в странице (звук без нажатия браузер не включит)
  function arm() {
    if (E.armed || E.on) return;
    var j = jv();
    if (!j || !j.wakeFlag() || !j.allowed()) return;
    E.armed = true;
    var go = function (e) {
      var jj = jv();
      // нажали сам микрофон — он включается своим путём; второй одновременно на iPhone глушит первый
      if (jj && (jj.recording() || (e.target && e.target.closest && e.target.closest("#jv-mic, #jv-orb, .jv-line")))) return;
      document.removeEventListener("click", go, true); document.removeEventListener("keydown", go, true);
      E.armed = false;
      if (jj && jj.wakeFlag() && jj.allowed() && !E.on) start();
    };
    // именно click: начало касания (pointerdown) iPhone нажатием не считает и звук не включает
    document.addEventListener("click", go, true); document.addEventListener("keydown", go, true);
  }

  U.ear = { start: start, stop: function () { stop(false); }, arm: arm,
    listen: listen, ready: alive, send: capSend, capturing: function () { return !!E.cap; }, heard: function () { return !!E.cap && E.cap.talk >= E.cap.need; },
    cancel: function () { E.cap = null; },
    // для проверки без микрофона (тесты): подать звук как будто с микрофона
    _test: function (rate) { E.on = true; E.rate = rate; E.fed = 0; E.ring = []; E.ringStart = 0; E.cap = null; E.vad = null;
      E.rec = new E.model.KaldiRecognizer(rate); E.rec.setWords(true);
      E.rec.on("partialresult", function (m) { partial(m && m.result && m.result.partial); });
      E.rec.on("result", function (m) { result(m && m.result); }); return feed; },
    _model: function (m) { E.model = m; },
    on: function () { return E.on; }, loading: function () { return E.loading; }, supported: function () { return CAN; } };
})(window.ULA);
