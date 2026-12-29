// =====================================================
// ULA FACTORY — «Помощник ULA»: голосовой ИИ-помощник байера и клиента (полноэкранная сцена #modal-jarvis).
//
// Как выглядит: тёмный экран, живой красный шар (js/jarvisorb.js), приветствие по имени, под шаром — что вы сказали
// и что ответил помощник. Если вопрос про цифры, справа выезжает панель с плитками и графиками (js/jarvisviews.js;
// цифры считает сайт по заказам кабинета, ИИ только выбирает панель).
//
// Как с ним говорить:
//   • сказать «Ула, …» — помощник слушает, пока открыт экран (кнопка с ухом включает и выключает);
//   • нажать микрофон и сказать; • написать текстом.
// Спросили голосом — отвечает голосом (кнопка с динамиком — озвучивать всегда).
// Команды: «открой долги», «покажи заказы в пути», «создай заказ Айбеку: кроссовки, 40 пар», «напомни Нурлану о долге».
// Помощник открывает нужное место сам; всё, что записывает, вы подтверждаете в обычной форме («Сохранить», «Отправить»).
// У клиента (кнопка 助 на его странице): «где мой заказ», «сколько осталось оплатить», «когда привезут».
// Сервер — supabase/functions/jarvis (Google Gemini). Телефоны и адреса клиентов туда не уходят.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, state = c.state;

  var J = {
    mode: "", kind: "", token: "", log: [], busy: false, bound: false, timer: null,
    rec: null, recOn: false, ptt: false, armed: false, armT: null, speaking: false, speakNext: false, interim: "",
    audio: null, view: "", viewStatus: ""
  };
  var VOICE_KEY = "ula_jv_voice", WAKE_KEY = "ula_jv_wake";
  var SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var WAKE_RE = /^\s*(ула|ulа|ula|юла|улла|uła|оула|乌拉|ula\s*factory)[\s,.!?:-]*/i;

  function lang() { return typeof getLang === "function" ? getLang() : "ru"; }
  function speechLang() { return { ru: "ru-RU", en: "en-US", zh: "zh-CN", vi: "vi-VN" }[lang()] || "ru-RU"; }
  function flag(k, def) { try { var v = localStorage.getItem(k); return v == null ? def : v === "1"; } catch (e) { return def; } }
  function setFlag(k, on) { try { localStorage.setItem(k, on ? "1" : "0"); } catch (e) { /* ignore */ } }
  function voiceOn() { return flag(VOICE_KEY, false); }
  // слово «Ула»: сами микрофон не просим — включается после первого нажатия на микрофон (на iPhone — только по кнопке с ухом)
  function wakeOn() { return !!SR && flag(WAKE_KEY, false); }
  function isOpen() { var m = $("#modal-jarvis"); return !!m && m.classList.contains("open"); }

  // ---------- когда показывать кнопку ----------
  function sync() {
    var b = $("#jv-btn");
    if (b) b.classList.toggle("hidden", !(state.me && state.ws));
  }
  function client(kind, token) {
    J.mode = "client"; J.kind = kind === "cabinet" ? "cabinet" : "order"; J.token = token;
    var f = $("#jv-fab");
    if (f) f.classList.remove("hidden");
  }

  // ---------- приветствие ----------
  function firstName() {
    var n = J.mode === "client"
      ? ((state.client && state.client.client && state.client.client.name) || (U.clientCab && U.clientCab() && U.clientCab().name) || "")
      : ((state.me && state.me.full_name) || "");
    return String(n).trim().split(/\s+/)[0] || "";
  }
  function greet() {
    var h = new Date().getHours();
    var k = h >= 5 && h < 12 ? "jv_g_morning" : h >= 12 && h < 17 ? "jv_g_day" : h >= 17 && h < 23 ? "jv_g_evening" : "jv_g_night";
    var name = firstName();
    $("#jv-greet").textContent = t(k) + (name ? ", " + name : "");
    $("#jv-date").textContent = new Date().toLocaleDateString(c.locale(), { weekday: "long", day: "numeric", month: "long" }) +
      (J.mode === "client" ? "" : state.ws && state.ws.name ? " · " + state.ws.name : "");
  }

  // ---------- состояние: шар, подпись, подсказка ----------
  function setState(s) {
    J.st = s;
    if (U.orb) U.orb.state(s === "wake" ? "idle" : s);
    var key = { idle: "jv_st_idle", wake: "jv_st_wake", listen: "jv_st_listen", think: "jv_st_think", speak: "jv_st_speak" }[s] || "jv_st_idle";
    var el = $("#jv-state");
    if (el) { el.textContent = t(key); el.className = "jv-st-" + s; }
    var mic = $("#jv-mic");
    if (mic) { var on = s === "listen"; mic.classList.toggle("on", on); mic.setAttribute("aria-pressed", String(on)); }
  }
  function paintToggles() {
    var v = $("#jv-voice"), w = $("#jv-wake"), h = $("#jv-hint");
    if (v) { v.classList.toggle("on", voiceOn()); v.setAttribute("aria-pressed", String(voiceOn())); v.classList.toggle("hidden", !window.speechSynthesis); }
    if (w) { w.classList.toggle("on", wakeOn()); w.setAttribute("aria-pressed", String(wakeOn())); w.classList.toggle("hidden", !SR); }
    if (h) h.textContent = t(wakeOn() ? "jv_hint_wake" : SR ? "jv_hint_mic" : "jv_hint_type");
    var mic = $("#jv-mic");
    if (mic) mic.classList.toggle("hidden", !SR);
  }

  // ---------- окно ----------
  function open() {
    if (J.mode !== "client") J.mode = "buyer";
    bind();
    $("#jv-title").textContent = t(J.mode === "client" ? "jv_title_client" : "jv_title");
    greet();
    paintToggles();
    c.openModal("modal-jarvis");
    document.body.classList.add("jv-on");
    if (U.orb) U.orb.mount($("#jv-orb-cv"));
    render();
    setState("idle");
    if (wakeOn()) startRec();
    setTimeout(function () { if (U.orb) U.orb.resize(); var i = $("#jv-input"); if (i && window.matchMedia("(pointer: fine)").matches) i.focus(); }, 80);
  }
  function onClosed() {
    document.body.classList.remove("jv-on");
    stopRec(); stopAudio();
    clearTimeout(J.timer); clearTimeout(J.armT);
    J.ptt = false; J.armed = false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    if (U.orb) U.orb.stop();
  }

  // **жирный**, пункты «- » и переносы строк; HTML от ИИ не принимаем
  function md(s) {
    var lines = esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^#{1,6}\s*/gm, "").split("\n");
    return lines.map(function (l, i) {
      var li = /^\s*[-•*]\s+(.+)$/.exec(l);
      if (li) return '<span class="jv-li">' + li[1] + "</span>";
      return l + (i < lines.length - 1 && !/^\s*[-•*]\s+/.test(lines[i + 1] || "") ? "<br>" : "");
    }).join("");
  }
  function tabName(tab) {
    var b = document.querySelector('.tab[data-tab="' + tab + '"] span[data-i18n]');
    return b ? b.textContent : tab;
  }
  function actLabel(a) {
    if (a.type === "open_tab") return t("jv_a_tab", { x: tabName(a.tab) });
    if (a.type === "filter_orders") return t("jv_a_filter", { x: a.status === "active" ? t("filter_active") : a.status === "all" ? t("filter_all") : t("status_" + a.status) });
    if (a.type === "open_order") return t("jv_a_order", { x: a.order_number });
    if (a.type === "open_client") return t("jv_a_client", { x: a.client_name });
    if (a.type === "new_order") return t("jv_a_new", { x: [a.client_name, a.product].filter(Boolean).join(" · ") || "—" });
    if (a.type === "remind_debt") return t("jv_a_remind", { x: a.client_name });
    if (a.type === "open_chat") return t("jv_a_chat");
    return "";
  }
  function actHtml(m, i) {
    if (!m.action) return "";
    return '<div class="jv-act' + (m.done ? " done" : m.cancel ? " off" : " run") + '"><span>' + esc(actLabel(m.action)) + "</span>" +
      (m.done || m.cancel ? '<button type="button" class="jv-act-btn" data-jv-run="' + i + '">' + esc(t("jv_again")) + "</button>"
        : '<button type="button" class="jv-act-btn" data-jv-stop="' + i + '">' + esc(t("jv_stop")) + "</button><i></i>") + "</div>";
  }

  // короткая сводка при открытии — считается здесь, без ИИ: в работе, в пути, сколько должны
  function brief() {
    var list = state.orders || [];
    if (!list.length) return "";
    var act = 0, go = 0, debt = {}, n = {};
    list.forEach(function (o) {
      if (o.status === "cancelled") return;
      if (o.status !== "delivered") act++;
      if (o.status === "in_transit") go++;
      var cu = o.client_currency || "KGS";
      n[cu] = (n[cu] || 0) + 1;
      if (o.client_price != null && c.num(o.balance_som) > 0) debt[cu] = (debt[cu] || 0) + c.num(o.balance_som);
    });
    var cur = Object.keys(n).sort(function (a, b) { return n[b] - n[a]; })[0] || "KGS";
    return t("jv_brief", { a: act, w: go }) + (debt[cur] ? " " + t("jv_brief_debt", { d: c.cur(Math.round(debt[cur]), cur) }) : "") + " " + t("jv_brief_ask");
  }

  function render() {
    var lastQ = null, lastA = null, li = -1;
    for (var i = J.log.length - 1; i >= 0; i--) {
      if (!lastA && J.log[i].role === "model") { lastA = J.log[i]; li = i; }
      if (!lastQ && J.log[i].role === "user") lastQ = J.log[i];
      if (lastA && lastQ) break;
    }
    $("#jv-said").textContent = J.interim || (lastQ ? lastQ.text : "");
    $("#jv-cap").innerHTML = J.busy ? '<span class="jv-dots"><i></i><i></i><i></i></span>'
      : lastA ? '<span class="' + (lastA.error ? "jv-err" : "") + '">' + md(lastA.text) + "</span>" +
        (lastA.error && lastA.retry ? ' <button type="button" class="jv-act-btn" data-jv-retry="' + li + '">' + esc(t("jv_retry")) + "</button>" : "")
      : esc(J.mode === "client" ? t("jv_hello_client") : brief() || t("jv_hello"));
    $("#jv-act").innerHTML = lastA && !J.busy ? actHtml(lastA, li) : "";
    // вся переписка (кнопка с облачком)
    $("#jv-log").innerHTML = J.log.map(function (m, k) {
      return '<div class="jv-msg ' + (m.role === "user" ? "jv-me" : "jv-bot") + (m.error ? " jv-err" : "") + '">' + (m.role === "user" ? esc(m.text) : md(m.text)) + actHtml(m, k) + "</div>";
    }).join("");
    var asked = J.log.some(function (m) { return m.role === "user"; });
    var keys = J.mode === "client" ? ["jv_c1", "jv_c2", "jv_c3"] : ["jv_s1", "jv_s2", "jv_s3", "jv_s4", "jv_s5"];
    $("#jv-chips").innerHTML = asked || J.busy ? "" : keys.map(function (k) { return '<button type="button" class="jv-chip" data-jv-ask="' + esc(t(k)) + '">' + esc(t(k)) + "</button>"; }).join("");
    $("#jv-send").disabled = J.busy;
  }

  function showView(view, status) {
    var box = $("#jv-view"), html = view && U.jarvisViews ? U.jarvisViews.html(view, status) : "";
    J.view = html ? view : ""; J.viewStatus = status || "";
    $("#jv-stage").classList.toggle("has-view", !!html);
    box.classList.toggle("hidden", !html);
    box.innerHTML = html ? '<button type="button" class="jvv-close" data-jv-viewclose data-i18n-title="close" title="' + esc(t("close")) + '">×</button>' + html : "";
    setTimeout(function () { if (U.orb) U.orb.resize(); }, 420);
  }

  // ---------- вопрос ----------
  async function ask(text, byVoice) {
    text = String(text || "").trim();
    if (!text || J.busy) return;
    if (byVoice) J.speakNext = true;
    J.interim = ""; J.ptt = false; J.armed = false;
    var history = J.log.filter(function (m) { return !m.error; }).slice(-6).map(function (m) { return { role: m.role, text: m.text }; });
    J.log.push({ role: "user", text: text });
    J.busy = true;
    $("#jv-input").value = ""; grow();
    setState("think");
    render();
    var body = { mode: J.mode, question: text, history: history, lang: lang() };
    if (J.mode === "client") { body.kind = J.kind; body.token = J.token; } else body.ws = state.ws && state.ws.id;
    var msg, data = {};
    try {
      var res = await c.db().functions.invoke("jarvis", { body: body });
      data = res.data || {};
      if (res.error || data.error) {
        var code = data.error || "";
        try { if (res.error && res.error.context) code = (await res.error.context.json()).error || code; } catch (e) { /* ответ не JSON */ }
        throw new Error(code || (res.error && res.error.message) || "ai_failed");
      }
      msg = { role: "model", text: String(data.answer || "—"), action: data.action || null };
    } catch (err) {
      var m = String(err && err.message || "");
      var key = /too_many/.test(m) ? "jv_e_many" : /rate_limited/.test(m) ? "jv_e_busy" : /login/.test(m) ? "jv_e_login"
        : /no_api_key|not found|404|Failed to send|FunctionsRelayError|FunctionsFetchError/i.test(m) ? "jv_e_off" : "jv_e";
      msg = { role: "model", text: t(key), error: true, retry: key !== "jv_e_off" && key !== "jv_e_login", q: text };
      data = {};
    }
    J.busy = false;
    J.log.push(msg);
    if (data.view) showView(data.view, data.view_status);
    render();
    if (!msg.error && (J.speakNext || voiceOn())) speak(msg.text); else setState(wakeOn() ? "wake" : "idle");
    J.speakNext = false;
    if (msg.action) schedule(J.log.length - 1);
  }

  // ---------- действие: через секунду с небольшим, можно отменить ----------
  function schedule(i) { clearTimeout(J.timer); J.timer = setTimeout(function () { run(i); }, J.speaking ? 2600 : 1400); }
  function run(i) {
    var m = J.log[i];
    if (!m || !m.action || m.cancel) return;
    var ok = doAction(m.action);
    m.done = ok !== false;
    if (!m.done) { m.cancel = true; J.log.push({ role: "model", text: t("jv_a_fail"), error: true }); }
    render();
  }

  function norm(s) { return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[^\p{L}\p{N}]+/gu, " ").trim(); }
  function findByName(list, name, get) {
    var q = norm(name);
    if (!q) return null;
    var exact = list.filter(function (x) { return norm(get(x)) === q; });
    if (exact.length === 1) return exact[0];
    var part = list.filter(function (x) { var v = norm(get(x)); return v.indexOf(q) === 0 || (" " + v).indexOf(" " + q) !== -1; });
    return part.length === 1 ? part[0] : null;
  }
  function leave() { c.closeModal("modal-jarvis"); }

  function doAction(a) {
    if (a.type === "open_chat") { var cc = $("#cc-btn"); if (!cc) return false; leave(); cc.click(); return true; }
    if (!state.ws) return false;
    if (a.type === "open_tab") {
      if (!document.querySelector('.tab[data-tab="' + a.tab + '"]')) return false;
      leave(); c.switchTab(a.tab); return true;
    }
    if (a.type === "filter_orders") {
      leave(); c.switchTab("orders");
      var chip = document.querySelector('#chips [data-status="' + a.status + '"]');
      if (chip) chip.click();
      return true;
    }
    if (a.type === "open_order") {
      var q = norm(a.order_number).replace(/\s/g, ""), qd = q.replace(/\D/g, "");
      var list = state.orders || [];
      var o = list.filter(function (x) { return norm(x.order_number).replace(/\s/g, "") === q; })[0] ||
        (qd ? list.filter(function (x) { return String(x.order_number || "").replace(/\D/g, "") === qd; })[0] : null);
      if (!o) return false;
      leave(); c.openDetail(o.id); return true;
    }
    if (a.type === "open_client") {
      var cl = findByName(state.clients || [], a.client_name, function (x) { return x.name; });
      leave();
      if (cl && U.clientcard) { U.clientcard.open(cl.id); return true; }
      c.switchTab("clients");
      var s = $("#clients-search");
      if (s) { s.value = a.client_name; s.dispatchEvent(new Event("input", { bubbles: true })); }
      return true;
    }
    if (a.type === "new_order") {
      leave();
      c.openOrderForm(null);
      var who = a.client_name ? findByName(state.clients || [], a.client_name, function (x) { return x.name; }) : null;
      if (who) c.setPickedClient(who.id);
      else if (a.client_name) { var cn = $("#f-client_name"); if (cn) { cn.value = a.client_name; cn.dispatchEvent(new Event("input", { bubbles: true })); } }
      var put = function (id, v) { var el = $("#f-" + id); if (el && v != null && v !== "") { el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true })); } };
      put("product_ru", a.product); put("quantity", a.quantity); put("client_price", a.client_price);
      c.toast(t("jv_new_check"), "ok");
      return true;
    }
    if (a.type === "remind_debt") {
      if (!(U.debts && U.debts.remindName)) return false;
      leave(); c.switchTab("debts");
      return U.debts.remindName(a.client_name);
    }
    return false;
  }

  // ---------- голос: ответ ----------
  function pickVoice() {
    var vs = window.speechSynthesis.getVoices() || [], l = speechLang().slice(0, 2);
    var mine = vs.filter(function (v) { return String(v.lang || "").toLowerCase().indexOf(l) === 0; });
    return mine.filter(function (v) { return /google|milena|yuri|premium|enhanced|natural/i.test(v.name); })[0] || mine[0] || null;
  }
  function speak(text) {
    if (!window.speechSynthesis) { setState(wakeOn() ? "wake" : "idle"); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text).replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/gm, "").slice(0, 900));
      u.lang = speechLang(); u.rate = 1.03;
      var v = pickVoice(); if (v) u.voice = v;
      u.onstart = function () { J.speaking = true; pauseRec(); setState("speak"); };
      u.onboundary = function () { if (U.orb) U.orb.pulse(); };
      u.onend = u.onerror = function () { J.speaking = false; if (isOpen()) { setState(wakeOn() ? "wake" : "idle"); if (wakeOn()) startRec(); } };
      window.speechSynthesis.speak(u);
    } catch (e) { J.speaking = false; setState("idle"); }
  }

  // ---------- голос: слушаем ----------
  // одно распознавание на всё: «Ула, …» (если включено), кнопка микрофона, «Да?» после «Ула»
  function startRec() {
    if (!SR || J.recOn || J.speaking || !isOpen()) return;
    var r = new SR();
    r.lang = speechLang(); r.interimResults = true; r.continuous = !IOS; r.maxAlternatives = 1;
    r.onresult = function (e) {
      // микрофон разрешили и он работает — с этого раза можно звать словом «Ула» (один раз, если вы его не выключали)
      if (J.ptt && !IOS) { try { if (localStorage.getItem(WAKE_KEY) == null) { setFlag(WAKE_KEY, true); paintToggles(); c.toast(t("jv_wake_on"), "ok"); } } catch (x) { /* ignore */ } }
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var txt = e.results[i][0].transcript, fin = e.results[i].isFinal;
        var cmd = J.ptt || J.armed;
        var m = WAKE_RE.exec(txt);
        if (!cmd && m) {   // «Ула …» — дальше команда
          var rest = txt.slice(m[0].length).trim();
          if (!fin) { J.interim = rest || txt; render(); setState("listen"); continue; }
          if (rest.length > 1) { J.interim = ""; ask(rest, true); }
          else arm();
          continue;
        }
        if (cmd) {
          J.interim = txt; render();
          if (fin && txt.trim()) { J.interim = ""; ask(txt.trim(), true); }
        }
      }
    };
    r.onerror = function (e) {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { setFlag(WAKE_KEY, false); paintToggles(); c.toast(t("jv_mic_denied"), "error"); J.ptt = false; setState("idle"); }
    };
    r.onend = function () {
      J.recOn = false; J.rec = null;
      if (!isOpen() || J.speaking || J.busy) return;
      if (wakeOn() || J.ptt || J.armed) setTimeout(startRec, 250);
      else setState("idle");
    };
    J.rec = r;
    try { r.start(); J.recOn = true; startAudio(); } catch (e) { J.recOn = false; J.rec = null; }
    if (!J.ptt && !J.armed) setState(wakeOn() ? "wake" : "idle");
  }
  function stopRec() { if (J.rec) { try { J.rec.onend = null; J.rec.stop(); } catch (e) { /* уже остановлено */ } } J.rec = null; J.recOn = false; }
  function pauseRec() { stopRec(); }
  function arm() {   // сказали только «Ула» — отвечаем «Да?» и ждём команду
    J.armed = true; setState("listen");
    J.log.push({ role: "model", text: t("jv_yes"), hello: true }); render();
    if (window.speechSynthesis) speakShort(t("jv_yes"));
    clearTimeout(J.armT);
    J.armT = setTimeout(function () { J.armed = false; if (!J.busy) setState(wakeOn() ? "wake" : "idle"); }, 9000);
  }
  function speakShort(s) {
    try { var u = new SpeechSynthesisUtterance(s); u.lang = speechLang(); var v = pickVoice(); if (v) u.voice = v;
      u.onstart = function () { J.speaking = true; pauseRec(); }; u.onend = function () { J.speaking = false; startRec(); }; window.speechSynthesis.speak(u); } catch (e) { /* ignore */ }
  }
  function micTap() {
    if (!SR) return;
    if (J.ptt) { J.ptt = false; if (!wakeOn()) stopRec(); setState(wakeOn() ? "wake" : "idle"); return; }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    J.speaking = false; J.ptt = true;
    setState("listen");
    if (!J.recOn) startRec();
  }

  // громкость микрофона — чтобы шар «слышал» (не на iPhone: там микрофон занимает распознавание)
  function startAudio() {
    if (J.audio || IOS || !navigator.mediaDevices || !window.AudioContext) return;
    J.audio = { pending: true };
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (st) {
      if (!isOpen()) { st.getTracks().forEach(function (x) { x.stop(); }); J.audio = null; return; }
      var ac = new AudioContext(), an = ac.createAnalyser(); an.fftSize = 512;
      ac.createMediaStreamSource(st).connect(an);
      var buf = new Uint8Array(an.fftSize);
      J.audio = { st: st, ac: ac, an: an, iv: setInterval(function () {
        an.getByteTimeDomainData(buf);
        var s = 0; for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; s += v * v; }
        var lvl = Math.min(1, Math.sqrt(s / buf.length) * 6);
        if (U.orb && (J.st === "listen" || J.st === "wake")) U.orb.level(J.st === "listen" ? lvl : lvl * 0.4);
      }, 60) };
    }).catch(function () { J.audio = null; });
  }
  function stopAudio() {
    var a = J.audio; J.audio = null;
    if (!a || a.pending) return;
    clearInterval(a.iv);
    try { a.st.getTracks().forEach(function (x) { x.stop(); }); a.ac.close(); } catch (e) { /* ignore */ }
  }

  function grow() {
    var ta = $("#jv-input");
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(120, ta.scrollHeight) + "px";
  }

  function bind() {
    if (J.bound) return;
    J.bound = true;
    $("#jv-form").addEventListener("submit", function (e) { e.preventDefault(); ask($("#jv-input").value); });
    var ta = $("#jv-input");
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); ask(ta.value); }
    });
    $("#jv-mic").addEventListener("click", micTap);
    $("#jv-voice").addEventListener("click", function () {
      var on = !voiceOn(); setFlag(VOICE_KEY, on);
      if (!on && window.speechSynthesis) window.speechSynthesis.cancel();
      paintToggles(); c.toast(t(on ? "jv_voice_on" : "jv_voice_off"), "ok");
    });
    $("#jv-wake").addEventListener("click", function () {
      var on = !wakeOn(); setFlag(WAKE_KEY, on); paintToggles();
      if (on) startRec(); else { stopRec(); J.ptt = false; J.armed = false; setState("idle"); }
      c.toast(t(on ? "jv_wake_on" : "jv_wake_off"), "ok");
    });
    $("#jv-hist").addEventListener("click", function () {
      var log = $("#jv-log"), on = log.classList.toggle("hidden") === false;
      this.classList.toggle("on", on); this.setAttribute("aria-pressed", String(on));
      $("#jv-stage").classList.toggle("show-log", on);
      if (on) log.scrollTop = log.scrollHeight;
    });
    $("#modal-jarvis").addEventListener("click", function (e) {
      var q = e.target.closest("[data-jv-ask]");
      if (q) { ask(q.getAttribute("data-jv-ask")); return; }
      if (e.target.closest("[data-jv-viewclose]")) { showView(""); return; }
      var od = e.target.closest("[data-jv-order]");
      if (od) { leave(); c.openDetail(od.getAttribute("data-jv-order")); return; }
      var st = e.target.closest("[data-jv-stop]");
      if (st) { var m = J.log[Number(st.getAttribute("data-jv-stop"))]; clearTimeout(J.timer); if (m) m.cancel = true; render(); return; }
      var rn = e.target.closest("[data-jv-run]");
      if (rn) { var k = Number(rn.getAttribute("data-jv-run")), mm = J.log[k]; if (mm) { mm.cancel = false; mm.done = false; run(k); } return; }
      var rt = e.target.closest("[data-jv-retry]");
      if (rt) { var em = J.log[Number(rt.getAttribute("data-jv-retry"))]; if (em) { J.log.splice(J.log.indexOf(em) - 1, 2); ask(em.q); } }
    });
    new MutationObserver(function () { if (!isOpen()) onClosed(); })
      .observe($("#modal-jarvis"), { attributes: true, attributeFilter: ["class"] });
    if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function () { /* голоса подгружаются позже — pickVoice возьмёт их сам */ };
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest("#jv-btn")) { J.mode = "buyer"; open(); }
    else if (e.target.closest("#jv-fab")) { J.mode = "client"; open(); }
  });

  U.jarvis = { sync: sync, client: client, open: open };
})(window.ULA);
