// =====================================================
// ULA FACTORY — «Помощник ULA»: голосовой ИИ-помощник байера и клиента (полноэкранная сцена #modal-jarvis).
//
// Как выглядит: тёмный экран, живой красный шар (js/jarvisorb.js), приветствие по имени, под шаром — что вы сказали
// и что ответил помощник. Если вопрос про цифры, справа выезжает панель с плитками и графиками (js/jarvisviews.js;
// цифры считает сайт по заказам кабинета, ИИ только выбирает панель).
//
// Как с ним говорить:
//   • сказать «Ула, …» — помощник слушает, пока открыт экран (кнопка с ухом включает и выключает);
//   • в любом разделе — живая линия внизу (js/jarvisline.js): после команды помощник продолжает слушать;
//   • нажать микрофон и сказать; • написать текстом.
// Спросили голосом — отвечает голосом (кнопка с динамиком — озвучивать всегда).
// Команды: «открой долги», «покажи заказы в пути», «создай заказ Айбеку: кроссовки, 40 пар», «напомни Нурлану о долге».
// Помощник открывает нужное место сам. Всё, что меняет данные, сначала показывает списком «было → станет»
// и записывает после одного нажатия или слова «да» (js/jarvisdo.js). Сообщения клиентам отправляете вы.
// У клиента (кнопка 助 на его странице): «где мой заказ», «сколько осталось оплатить», «когда привезут».
// Сервер — supabase/functions/jarvis (Google Gemini). Телефоны и адреса клиентов туда не уходят.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, state = c.state;

  var J = {
    mode: "", kind: "", token: "", log: [], busy: false, bound: false, timer: null,
    speaking: false, speakNext: false, interim: "", view: "", viewStatus: "",
    turn: 0, waitVoice: false, ctl: null, follow: []   // turn — номер вопроса: ответ на отменённый вопрос не показываем
  };
  var VOICE_KEY = "ula_jv_voice", WAKE_KEY = "ula_jv_wake";
  // голос пишем сами (микрофон → WAV) и отправляем в Gemini: встроенное распознавание речи браузера работает не везде
  var AC = window.AudioContext || window.webkitAudioContext || null;
  var CAN = !!(AC && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  function lang() { return typeof getLang === "function" ? getLang() : "ru"; }
  function speechLang() { return { ru: "ru-RU", en: "en-US", zh: "zh-CN", vi: "vi-VN" }[lang()] || "ru-RU"; }
  function flag(k, def) { try { var v = localStorage.getItem(k); return v == null ? def : v === "1"; } catch (e) { return def; } }
  function setFlag(k, on) { try { localStorage.setItem(k, on ? "1" : "0"); } catch (e) { /* ignore */ } }
  function voiceOn() { return flag(VOICE_KEY, true); }   // отвечает голосом по умолчанию; кнопка с динамиком выключает
  // слово «Ула»: сами микрофон не просим — включается после первого нажатия на микрофон (на iPhone — только по кнопке с ухом)
  function wakeOn() { return CAN && flag(WAKE_KEY, false); }
  // на связи: открыто большое окно или живая линия внизу раздела (js/jarvisline.js)
  function active() { return isOpen() || !!(U.jvline && U.jvline.on()); }
  function level(v) { if (U.orb) U.orb.level(v); if (U.jvline) U.jvline.level(v); }
  function isOpen() { var m = $("#modal-jarvis"); return !!m && m.classList.contains("open"); }

  // ---------- тариф: помощник только на VIP (администратор платформы — всегда) ----------
  function isAdmin() { return !!(state.me && state.me.role === "admin"); }
  function allowed() {
    if (J.mode === "client") return J.clientOk === true;
    if (isAdmin() || !U.plans || !U.plans.isOn()) return true;   // тарифов нет в базе — ничего не закрываем
    var i = U.plans.info();
    return !!(i && i.plan === "vip");
  }
  function offerVip() {
    if (isOpen()) c.closeModal("modal-jarvis");
    if (U.plans) U.plans.offer("jarvis"); else c.toast(t("pl_off_jarvis"), "error");
  }

  // ---------- когда показывать кнопку ----------
  function sync() {
    var b = $("#jv-btn");
    if (b) b.classList.toggle("hidden", !(state.me && state.ws));
    if (U.ear) { if (state.me && state.ws && allowed()) U.ear.arm(); else if (U.ear.on()) U.ear.stop(); }
  }
  function client(kind, token) {
    J.mode = "client"; J.kind = kind === "cabinet" ? "cabinet" : "order"; J.token = token;
    J.clientOk = false;
    c.db().functions.invoke("jarvis", { body: { mode: "client", kind: J.kind, token: token, check: true } }).then(function (r) {
      if (!r || r.error || !r.data || r.data.ok !== true) return;
      J.clientOk = true;
      var f = $("#jv-fab");
      if (f) f.classList.remove("hidden");
    }).catch(function () { /* нет связи — кнопку не показываем */ });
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
    var was = J.st;
    J.st = s;
    if (U.orb) U.orb.state(s === "wake" || s === "mic" ? "idle" : s);
    var key = { idle: "jv_st_idle", wake: "jv_st_wake", mic: "jv_st_mic", listen: "jv_st_listen", think: "jv_st_think", speak: "jv_st_speak" }[s] || "jv_st_idle";
    var el = $("#jv-state");
    if (el) { el.textContent = t(key); el.className = "jv-st-" + s; }
    var hear = s === "listen" || s === "mic", mic = $("#jv-mic"), stage = $("#jv-stage");
    if (mic) { mic.classList.toggle("on", hear); mic.setAttribute("aria-pressed", String(hear)); }
    if (stage) stage.setAttribute("data-st", s);
    paintHint(); paintSend();
    if (was !== s && (hear || was === "listen" || was === "mic")) render(); else paintLine();   // пока слушаем, вместо прошлого ответа — ваши слова
  }
  // что сделает нажатие на шар или микрофон прямо сейчас
  function paintHint() {
    var h = $("#jv-hint"), s = J.st, orb = $("#jv-orb"), k;
    if (!CAN) k = "jv_hint_type";
    else k = s === "listen" ? "jv_hint_send" : s === "mic" ? "jv_hint_wait" : s === "speak" || s === "think" ? "jv_hint_cut" : wakeOn() ? "jv_hint_wake" : "jv_hint_mic";
    if (h) h.textContent = t(k);
    if (orb) { orb.disabled = !CAN; orb.setAttribute("aria-label", t(CAN ? "jv_mic_t" : "jv_title") + ". " + t(k)); }
  }
  // правая кнопка: есть текст — «Отправить»; думает или говорит — «Стоп»; иначе её нет, остаётся микрофон
  function canStop() { return J.busy || J.speaking || J.waitVoice; }
  function paintSend() {
    var b = $("#jv-send"), i = $("#jv-input");
    if (!b || !i) return;
    var typed = !!i.value.trim(), stop = !typed && canStop(), name = t(stop ? "jv_stop_t" : "jv_send");
    b.classList.toggle("stop", stop);
    b.classList.toggle("hidden", !typed && !stop && CAN);
    b.title = name; b.querySelector(".sr-only").textContent = name;
  }
  function paintToggles() {
    var v = $("#jv-voice"), w = $("#jv-wake");
    if (v) { v.classList.toggle("on", voiceOn()); v.setAttribute("aria-pressed", String(voiceOn())); v.classList.toggle("hidden", !window.speechSynthesis); }
    if (w) { w.classList.toggle("on", wakeOn()); w.setAttribute("aria-pressed", String(wakeOn())); w.classList.toggle("hidden", !CAN); }
    paintHint();
    var mic = $("#jv-mic");
    if (mic) mic.classList.toggle("hidden", !CAN);
  }

  // ---------- живая линия: помощник работает поверх любого раздела, большое окно не нужно ----------
  function lineShow() {
    if (!U.jvline || isOpen()) return;
    bind();
    U.jvline.show({ tap: micTap, more: open, close: lineClose });
    paintLine();
  }
  function lineHide() { clearTimeout(J.lineT); if (U.jvline) U.jvline.hide(); }
  // «×»: замолчать, перестать слушать, не выполнять то, что ещё не выполнено
  function lineClose() {
    clearTimeout(J.timer); drop(); J.voiceTurn = false;
    if (R.mode === "ptt" || R.starting) recStop();
    if (U.ear) U.ear.cancel();
    setState(rest()); lineHide();
  }
  function paintLine() {
    if (!U.jvline || !U.jvline.on()) return;
    var s = J.st || "idle", hear = s === "listen" || s === "mic", m = null, q = null;
    for (var i = J.log.length - 1; i >= 0 && !m; i--) if (J.log[i].role === "model") m = J.log[i]; else q = q || J.log[i];
    var still = s === "idle" || s === "wake";
    var text = hear ? J.interim || t("jv_listening") : J.busy ? (q && !q.voice ? q.text : "") : m ? m.text.replace(/\*\*/g, "").replace(/\s*\n\s*[-•*]?\s*/g, " ") : t(wakeOn() ? "jv_hint_wake" : "jv_line_tap");
    U.jvline.paint({ st: s, state: t({ idle: "jv_st_idle", wake: "jv_st_wake", mic: "jv_st_mic", listen: "jv_st_listen", think: "jv_st_think", speak: "jv_st_speak" }[s] || "jv_st_idle"),
      text: text, err: !hear && !J.busy && m && m.error, tapName: t(s === "speak" || s === "think" ? "jv_line_cut" : "jv_line_tap"), moreName: t("jv_line_more"), closeName: t("jv_line_close") });
    // разговор закончился: даём дочитать ответ и убираем линию («Ула» её вернёт). «Ула» выключена — ждём нажатия дольше
    clearTimeout(J.lineT);
    if (still && !J.busy && !J.speaking && !J.waitVoice) J.lineT = setTimeout(lineHide, Math.max(wakeOn() ? 9000 : 30000, text.length * 70));
  }

  // ---------- окно ----------
  function open() {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed()) { offerVip(); return; }
    bind();
    $("#jv-title").textContent = t(J.mode === "client" ? "jv_title_client" : "jv_title");
    greet();
    paintToggles();
    fit();
    lineHide();
    c.openModal("modal-jarvis");
    document.body.classList.add("jv-on");
    if (U.orb) U.orb.mount($("#jv-orb-cv"));
    render();
    // развернули из линии посреди разговора — состояние не сбиваем
    setState(J.busy ? "think" : J.speaking || J.waitVoice ? "speak" : listening() ? "listen" : rest());
    setTimeout(function () { if (U.orb) U.orb.resize(); var i = $("#jv-input"); if (i && window.matchMedia("(pointer: fine)").matches) i.focus(); }, 80);
  }
  function onClosed() {
    document.body.classList.remove("jv-on");
    // окно закрыла сама команда («открой…») — ответ договариваем поверх нового экрана; закрыли вы — молчим
    if (!J.keepVoice) { recStop(); drop(); clearTimeout(J.timer); }
    if (U.ear) U.ear.cancel();
    J.keepVoice = false;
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
    if (a.type === "find_orders") return t("jv_a_find", { x: a.text });
    if (a.type === "fill_order") return t("jv_a_fill_" + a.field, { x: a.order_number, v: a.value == null ? "" : a.value });
    if (a.type === "change_status") return t("jv_a_status", { x: a.order_number, s: t("status_" + a.status) });
    if (a.type === "order_tool") return t("jv_a_t_" + a.tool, { x: a.order_number });
    if (a.type === "message_client") return t("jv_a_msg", { x: a.client_name });
    if (a.type === "add_expense") return t("jv_a_exp", { x: [t("ex_cat_" + a.category), a.value].filter(Boolean).join(" · ") });
    return "";
  }
  function actHtml(m, i) {
    if (m.steps) return U.jvdo.html(m, i);   // список дел: js/jarvisdo.js
    if (!m.action) return "";
    return '<div class="jv-act' + (m.done ? " done" : m.cancel ? " off" : " run") + '"><span>' + esc(actLabel(m.action)) + "</span>" +
      (m.done || m.cancel ? '<button type="button" class="jv-act-btn" data-jv-run="' + i + '">' + esc(t("jv_again")) + "</button>"
        : '<button type="button" class="jv-act-btn" data-jv-stop="' + i + '">' + esc(t("jv_stop")) + "</button><i></i>") + "</div>";
  }

  // готовый текст (письмо поставщику, сообщение клиенту): отдельной карточкой с кнопкой «Копировать»
  function draftHtml(m, i) {
    if (!m.draft || (m.steps && m.steps.some(function (s) { return s.a.type === "message_client"; }))) return "";
    return '<div class="jv-draft"><div>' + esc(m.draft).replace(/\n/g, "<br>") + "</div>" +
      '<button type="button" class="jv-act-btn" data-jv-copy="' + i + '">' + esc(t("copy")) + "</button></div>";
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
    var hear = J.st === "listen" || J.st === "mic";
    var asked = J.log.some(function (m) { return m.role === "user"; });
    var long = !hear && !J.busy && !!lastA && (lastA.text.length > 200 || lastA.text.split("\n").length > 3 || !!lastA.draft || !!lastA.steps);
    $("#jv-stage").classList.toggle("talked", asked || hear);
    $("#jv-stage").classList.toggle("long", long);
    $("#jv-said").textContent = hear ? "" : lastQ ? lastQ.text : "";
    $("#jv-cap").classList.toggle("live", hear);
    $("#jv-cap").innerHTML = hear ? esc(J.interim || t(J.st === "mic" ? "jv_st_mic" : "jv_listening"))
      : J.busy ? '<span class="jv-dots"><i></i><i></i><i></i></span>'
      : lastA ? '<span class="' + (lastA.error ? "jv-err" : "") + '">' + md(lastA.text) + "</span>" +
        (lastA.error && lastA.retry ? ' <button type="button" class="jv-act-btn" data-jv-retry="' + li + '">' + esc(t("jv_retry")) + "</button>" : "")
      : esc(J.mode === "client" ? t("jv_hello_client") : brief() || t("jv_hello"));
    $("#jv-act").innerHTML = lastA && !J.busy && !hear ? draftHtml(lastA, li) + actHtml(lastA, li) : "";
    // вся переписка (кнопка с облачком)
    $("#jv-log").innerHTML = J.log.map(function (m, k) {
      return '<div class="jv-msg ' + (m.role === "user" ? "jv-me" : "jv-bot") + (m.error ? " jv-err" : "") + '">' + (m.role === "user" ? esc(m.text) : md(m.text)) + draftHtml(m, k) + actHtml(m, k) + "</div>";
    }).join("");
    // подсказки: сначала — с чего начать, после ответа — что обычно спрашивают дальше; уже спрошенное не повторяем
    var keys = J.mode === "client" ? ["jv_c1", "jv_c2", "jv_c3"] : asked ? J.follow.concat(["jv_s2", "jv_s1", "jv_s3"]) : ["jv_s1", "jv_s2", "jv_s3", "jv_s4", "jv_s5"];
    var used = J.log.filter(function (m) { return m.role === "user"; }).map(function (m) { return norm(m.text); });
    keys = keys.filter(function (k, i) { return keys.indexOf(k) === i && used.indexOf(norm(t(k))) === -1; }).slice(0, asked ? 3 : 5);
    $("#jv-chips").innerHTML = J.busy || hear ? "" : keys.map(function (k) { return '<button type="button" class="jv-chip" data-jv-ask="' + esc(t(k)) + '">' + esc(t(k)) + "</button>"; }).join("");
    paintSend(); paintLine();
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
  // Что спросить дальше — по теме ответа (тему присылает сервер: какой скилл сработал).
  var NEXT = { debts: ["jv_f_debt", "jv_s4"], profit: ["jv_f_prev", "jv_f_best"], expense: ["jv_s3"], orders: ["jv_f_stuck", "jv_s4"], plan: ["jv_f_stuck", "jv_f_debt"], clients: ["jv_f_best", "jv_s1"],
    pipeline: ["jv_f_stuck"], overview: ["jv_f_stuck"] };
  // Запрос к серверу. Новый сервер отвечает частями (услышал → текст → голос), старый — одним ответом: понимаем оба.
  async function call(body, onPart, sig) {
    var res = await c.db().functions.invoke("jarvis", { body: body, signal: sig });
    var d = res.data || {};
    if (res.error || d.error) {
      var code = d.error || "";
      try { if (res.error && res.error.context && res.error.context.json) code = (await res.error.context.json()).error || code; } catch (e) { /* ответ не JSON */ }
      throw new Error(code || (res.error && res.error.message) || "ai_failed");
    }
    if (!d.body || typeof d.body.getReader !== "function") return d;
    var rd = d.body.getReader(), dec = new TextDecoder(), buf = "", last = null;
    for (;;) {
      var x;
      try { x = await rd.read(); } catch (e) { if (last) return last; throw new Error("Failed to send"); }   // связь оборвалась: текст уже есть — хватит и его
      if (x.done) break;
      buf += dec.decode(x.value, { stream: true });
      var parts = buf.split("\n\n"); buf = parts.pop();
      for (var i = 0; i < parts.length; i++) {
        var o; try { o = JSON.parse(parts[i].replace(/^data: ?/, "")); } catch (e) { continue; }
        if (o.t === "done") { if (o.error && !last) throw new Error(o.error); return o.error ? last : o; }
        if (o.t === "answer") last = o;
        onPart(o);
      }
    }
    if (last) return last;
    throw new Error("Failed to send");
  }
  var NET = /Failed to send|FunctionsFetchError|FunctionsRelayError|NetworkError|Load failed/i;

  // замолчать: голос сервера и голос браузера
  function hush() {
    stopVoice(); J.speaking = false; J.waitVoice = false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
  }
  // отменить вопрос, на который ещё нет ответа, и замолчать
  function drop() {
    J.turn++;
    if (J.ctl) { try { J.ctl.abort(); } catch (e) { /* ignore */ } J.ctl = null; }
    if (J.busy) { J.busy = false; var l = J.log[J.log.length - 1]; if (l && l.role === "user") J.log.pop(); }
    hush();
  }
  function stopAll() { drop(); J.voiceTurn = false; setState(rest()); render(); }
  function rest() { return wakeOn() && U.ear && U.ear.on() ? "wake" : "idle"; }

  // Что сейчас на экране: чтобы «открой этот заказ», «первый», «поставь ему вес» было понятно.
  // Только раздел, номера заказов и имя открытого клиента — без телефонов и адресов.
  function screen() {
    var num = function (id) { var o = (state.orders || []).filter(function (x) { return x.id === id; })[0]; return o ? o.order_number : ""; };
    var out = { tab: state.tab || "", order: state.detailId ? num(state.detailId) : "", client: "", list: [] };
    var cc = document.querySelector("#modal-clientcard.open"), box = cc || $("#tab-" + state.tab);
    if (cc && U.clientcard) { var cid = U.clientcard.current(), cl = (state.clients || []).filter(function (x) { return x.id === cid; })[0]; out.client = cl ? cl.name : ""; }
    if (box) Array.prototype.some.call(box.querySelectorAll("[data-id], [data-order-id]"), function (e) {
      var n = e.offsetParent ? num(e.getAttribute("data-order-id") || e.getAttribute("data-id")) : "";
      if (n && out.list.indexOf(n) === -1) out.list.push(n);
      return out.list.length >= 8;
    });
    return out;
  }
  // audio — запись голоса (base64 WAV); wake — услышали без кнопки (сервер проверит, звали ли «Ула»)
  async function ask(text, byVoice, audio, wake) {
    text = String(text || "").trim();
    if ((!text && !audio) || J.busy) return;
    hush();
    if (text && answered(text, !!byVoice)) { $("#jv-input").value = ""; grow(); return; }
    var turn = ++J.turn, mode = J.mode;
    var loud = !!byVoice || J.speakNext || voiceOn();
    J.speakNext = false;
    J.voiceTurn = !!audio;   // спросили голосом — после ответа сами послушаем следующий вопрос
    J.interim = "";
    var history = J.log.filter(function (m) { return !m.error && !m.voice; }).slice(-6).map(function (m) { return { role: m.role, text: m.text + (m.draft ? "\n" + m.draft : "") }; });
    var mine = { role: "user", text: text || t("jv_voice_msg"), voice: !!audio };
    if (!wake) J.log.push(mine);
    J.busy = true;
    if (!audio) { $("#jv-input").value = ""; grow(); }
    setState("think");
    render();
    var body = { mode: mode, question: text, history: history, lang: lang(), stream: true };
    try { body.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* сервер возьмёт Бишкек */ }
    if (audio) { body.audio = audio; body.mime = "audio/wav"; body.wake = !!wake; }
    body.tts = loud;   // попросить живой голос (ElevenLabs), если он подключён на сервере
    if (mode === "client") { body.kind = J.kind; body.token = J.token; } else { body.ws = state.ws && state.ws.id; body.screen = screen(); }

    var shown = false, ctl = J.ctl = typeof AbortController === "function" ? new AbortController() : null;
    function heard(h) {
      h = String(h || "").trim();
      if (!audio || !h) return;
      mine.text = h; mine.voice = false;
      if (wake && J.log.indexOf(mine) === -1) J.log.push(mine);
    }
    // текст готов: показываем сразу, голос догонит
    function show(d) {
      if (shown) return;
      shown = true; heard(d.heard);
      J.busy = false;
      J.follow = [].concat(NEXT[(d.skills || [])[0]] || [], NEXT[d.view] || []);
      var steps = mode === "buyer" && U.jvdo ? U.jvdo.take(d.actions || (d.action ? [d.action] : []), HOOKS) : null;
      J.log.push({ role: "model", text: String(d.answer || "—"), draft: mode === "client" ? "" : String(d.draft || ""), action: steps ? null : d.action || null, steps: steps });
      var i = J.log.length - 1;
      if (d.view) showView(d.view, d.view_status);
      J.waitVoice = loud;
      setState(loud ? "speak" : rest());
      render();
      if (steps && !isOpen()) open();   // список дел нужно увидеть и подтвердить
      if (J.log[i].action) schedule(i);
    }
    // сервер молчит: ответа нет 45 секунд — говорим об этом, а не «думаем» вечно; голос ждём не дольше 14 секунд
    var bell = null;
    function within(ms, p) {
      return Promise.race([p, new Promise(function (_, bad) { clearTimeout(bell); bell = setTimeout(function () { bad(new Error("jv_slow")); }, ms); })]);
    }
    var data = null;
    try {
      var late = null, voiceLate = new Promise(function (ok) { late = ok; });
      var go = function () {
        return call(body, function (o) {
          if (turn !== J.turn) return;
          if (o.t === "heard") {
            if (pending() && U.jvdo.reply(o.heard)) {   // сказали «да» — ИИ для этого не нужен
              J.turn++; J.busy = false; J.voiceTurn = false; J.log = J.log.filter(function (x) { return x !== mine; });
              if (ctl) { try { ctl.abort(); } catch (e) { /* ignore */ } }
              setState(rest()); answered(o.heard, true); return;
            }
            heard(o.heard); render();
          }
          if (o.t === "answer") { show(o); setTimeout(function () { late(o); }, 14000); }
        }, ctl && ctl.signal);
      };
      try { data = await within(45000, Promise.race([go(), voiceLate])); }
      catch (e1) {   // связь моргнула — один раз пробуем сами
        if (turn !== J.turn || shown || !NET.test(String(e1 && e1.message)) || navigator.onLine === false) throw e1;
        await new Promise(function (ok) { setTimeout(ok, 900); });
        if (turn !== J.turn) return;
        data = await within(45000, Promise.race([go(), voiceLate]));
      }
      clearTimeout(bell);
      if (turn !== J.turn) return;   // пока ждали, вопрос отменили или задали новый
      if (data.ignore) { J.busy = false; render(); setState(rest()); return; }   // говорили не с помощником — молча слушаем дальше
      show(data);
    } catch (err) {
      clearTimeout(bell);
      if (turn !== J.turn) return;
      var m = String(err && err.message || "");
      if (shown) data = {};   // текст уже на экране, не пришёл только голос
      else {
        J.busy = false;
        if (/plan_vip/.test(m)) { J.log.pop(); render(); offerVip(); return; }
        if (wake) { render(); setState(rest()); return; }   // без кнопки ошибки не показываем — просто слушаем дальше
        var key = /too_many/.test(m) ? "jv_e_many" : /rate_limited/.test(m) ? "jv_e_busy" : /login/.test(m) ? "jv_e_login"
          : /jv_slow/.test(m) ? "jv_e_slow" : NET.test(m) || navigator.onLine === false ? "jv_e_net" : /no_api_key|not found|404/i.test(m) ? "jv_e_off" : "jv_e";
        J.voiceTurn = false;
        J.log.push({ role: "model", text: t(key), error: true, retry: key !== "jv_e_off" && key !== "jv_e_login", q: text, audio: audio || "", byVoice: !!byVoice });
        setState(rest()); render();
        return;
      }
    }
    J.waitVoice = false;
    if (!loud) { setState(rest()); return; }
    var said = J.log.filter(function (x) { return x.role === "model" && !x.error; }).pop();
    if (data.audio) playVoice(data.audio, said ? said.text : "", data.audio_mime); else speak(said ? said.text : "");
  }

  // ---------- список дел (js/jarvisdo.js): показали, что изменится, — подтвердить нажатием или словом «да» ----------
  function lastModel() { for (var i = J.log.length - 1; i >= 0; i--) if (J.log[i].role === "model") return J.log[i]; return null; }
  function pending() { var m = J.mode === "buyer" && U.jvdo ? lastModel() : null; return U.jvdo && U.jvdo.waiting(m) ? m : null; }
  function oops(key) { J.log.push({ role: "model", text: t(key), error: true }); render(); }
  function doSteps(m) {
    // открыта форма заказа: её сохранение потом затёрло бы то, что записал помощник
    if (typed()) { oops("jv_a_unsaved"); return Promise.resolve(); }
    if (document.querySelector("#modal-order.open")) c.closeModal("modal-order");
    return U.jvdo.run(m);
  }
  function answered(text, aloud) {
    var m = pending(), r = m && U.jvdo.reply(text);
    if (!r) return false;
    if (r === "no") { m.cancel = true; m.text = t("jvd_no_ok"); render(); if (aloud) speak(m.text); return true; }
    doSteps(m).then(function () { if (aloud && m.text && !m.busy) speak(m.text); });
    return true;
  }
  var HOOKS = {
    findOrder: findOrder, findByName: findByName, label: actLabel, paint: function () { render(); },
    // «Изменить» и «Открыть»: обычная форма сайта, уже заполненная
    open: function (a) {
      if (typed()) { oops("jv_a_unsaved"); return; }
      var go = function () { if (doAction(a) === false) oops("jv_a_fail"); };
      if (a.client_name && !(state.clients || []).length && c.loadClients) Promise.resolve(c.loadClients()).then(go, go); else go();
    }
  };

  // ---------- действие: почти сразу (0,7 с — успеть нажать «Отмена»), голос при этом продолжает говорить ----------
  function schedule(i) { clearTimeout(J.timer); J.timer = setTimeout(function () { run(i); }, 700); }
  function run(i) {
    var m = J.log[i];
    if (!m || !m.action || m.cancel) return;
    // список клиентов сайт грузит только при входе в раздел — для этих действий он нужен сразу
    if (/^(open_client|message_client|new_order)$/.test(m.action.type) && m.action.client_name && !(state.clients || []).length && !m.loaded && c.loadClients) {
      m.loaded = true;
      var again = function () { run(i); };
      Promise.resolve(c.loadClients()).then(again, again);
      return;
    }
    // открыта форма, куда вы уже вписали своё: сами её не закрываем — иначе написанное пропадёт
    var unsaved = typed();
    m.done = !unsaved && doAction(m.action) !== false;
    if (!m.done) { m.cancel = true; J.log.push({ role: "model", text: t(unsaved ? "jv_a_unsaved" : "jv_a_fail"), error: true }); }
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
  // заказ по номеру: «CN-12» или просто «12», если такой один
  function findOrder(num) {
    var q = norm(num).replace(/\s/g, ""), qd = q.replace(/\D/g, ""), list = state.orders || [];
    var same = list.filter(function (x) { return norm(x.order_number).replace(/\s/g, "") === q; });
    if (same.length) return same[0];
    var d = qd ? list.filter(function (x) { return String(x.order_number || "").replace(/\D/g, "") === qd; }) : [];
    return d.length === 1 ? d[0] : null;
  }
  function put(id, v) {
    var el = $("#f-" + id);
    if (el && v != null && v !== "") { el.value = String(v); el.setAttribute("data-jv-typed", ""); el.dispatchEvent(new Event("input", { bubbles: true })); }
  }
  // Освобождаем экран для команды: большое окно сменяет линия, а окна сайта, которые закрыли бы новый раздел, закрываются.
  // keep — номер заказа (id), чью карточку оставить под новым окном.
  function leave(keep) {
    if (isOpen()) { J.keepVoice = true; c.closeModal("modal-jarvis"); }
    Array.prototype.forEach.call(document.querySelectorAll(".modal.open"), function (m) {
      if (m.id && !(m.id === "modal-detail" && keep && state.detailId === keep)) c.closeModal(m.id);
    });
    lineShow();
  }
  // есть ли в открытом окне то, что человек (или помощник за него) вписал и ещё не сохранил
  function typed() {
    return Array.prototype.some.call(document.querySelectorAll(".modal.open:not(#modal-jarvis) [data-jv-typed]"), function (e) { return !!String(e.value || "").trim() && e.offsetParent; });
  }
  document.addEventListener("input", function (e) {
    if (e.isTrusted && e.target.closest && e.target.closest(".modal") && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) && e.target.type !== "search") e.target.setAttribute("data-jv-typed", "");
  }, true);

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
      var o = findOrder(a.order_number);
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
      put("product_ru", a.product); put("quantity", a.quantity); put("client_price", a.client_price);
      c.toast(t("jv_new_check"), "ok");
      return true;
    }
    if (a.type === "find_orders") {
      leave(); c.switchTab("orders");
      var se = $("#search");
      if (!se) return false;
      se.value = a.text; se.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
    // ниже — то, что меняет данные: только открываем заполненную форму, сохраняет человек
    if (a.type === "order_tool") {
      var ot = findOrder(a.order_number);
      if (!ot || (state.readOnly && a.tool !== "invoice" && a.tool !== "labels" && a.tool !== "link")) return false;
      leave(ot.id); c.runAction(a.tool, ot); return true;
    }
    if (a.type === "change_status") {
      var os = findOrder(a.order_number);
      if (!os || state.readOnly) return false;
      leave(os.id); c.runAction("status", os);
      var want = document.querySelector('#status-list [data-status="' + a.status + '"]');
      if (want) {   // просят этот статус — подсвечиваем его, нажимает человек
        Array.prototype.forEach.call(document.querySelectorAll("#status-list .suggested"), function (b) { b.classList.remove("suggested"); });
        want.classList.add("suggested"); want.focus();
      }
      c.toast(t("jv_status_check", { s: t("status_" + a.status) }), "ok");
      return true;
    }
    if (a.type === "fill_order") {
      var of = findOrder(a.order_number);
      if (!of || state.readOnly) return false;
      leave();
      if (a.field === "price") { c.openOrderForm(of); put("client_price", a.value); }
      else {
        c.runAction(a.field === "payment" ? "pay" : a.field, of);   // форма сразу на нужном поле
        // «Оплачено» — сколько всего: прибавляем новый платёж к уже внесённому
        if (a.value != null) put(a.field === "payment" ? "paid_amount" : a.field === "weight" ? "weight_kg" : "tracking_number",
          a.field === "payment" ? c.numStr(c.num(of.paid_amount) + Number(a.value)) : a.field === "weight" ? c.numStr(a.value) : a.value);
      }
      c.toast(a.field === "payment" && a.value != null
        ? t("jv_pay_check", { a: c.cur(a.value, of.client_currency), b: c.cur(c.num(of.paid_amount) + Number(a.value), of.client_currency) })
        : t("jv_new_check"), "ok");
      return true;
    }
    if (a.type === "message_client") {
      var mc = findByName(state.clients || [], a.client_name, function (x) { return x.name; });
      if (!mc) {   // клиента нет в базе клиентов — берём имя и телефон из его заказа
        var mo = findByName((state.orders || []).filter(function (x, k, all) {
          return x.client_name && all.findIndex(function (y) { return norm(y.client_name) === norm(x.client_name); }) === k;
        }), a.client_name, function (x) { return x.client_name; });
        if (mo) mc = { id: mo.client_id, name: mo.client_name, phone: mo.client_phone };
      }
      if (!mc || state.readOnly) return false;
      var tgu = String(mc.telegram || "").replace(/^@/, ""), txt = a.text;
      leave();
      c.openNotifyText({ title: t("notify_title"), sub: mc.name, build: function () { return txt; },
        phone: /^\+\d{9,15}$/.test(c.cleanPhone(mc.phone)) ? c.cleanPhone(mc.phone) : "", tg: /^[A-Za-z0-9_]{3,32}$/.test(tgu) ? tgu : "",
        chat: mc.id && U.chat && U.chat.isOn() && U.chat.clientOn() ? function (x) { return U.chat.sendToClient(mc.id, x); } : null });
      return true;
    }
    if (a.type === "add_expense") {
      if (!U.expenses || !U.expenses.add || state.readOnly || state.myRole !== "owner") return false;
      leave(); c.switchTab("expenses"); U.expenses.add(a);
      c.toast(t("jv_exp_check"), "ok");
      return true;
    }
    if (a.type === "remind_debt") {
      if (!(U.debts && U.debts.remindName)) return false;
      leave(); c.switchTab("debts");
      return U.debts.remindName(a.client_name);
    }
    return false;
  }

  // ---------- голос: ответ живым голосом (mp3 с сервера, ElevenLabs) — шар двигается в такт голосу ----------
  // Один проигрыватель на всё время: iPhone разрешает звук только тому, который запустили нажатием (см. unlock).
  function player() {
    if (!J.el) { J.el = new Audio(); J.el.preload = "auto"; }
    if (!J.vctx && AC) { try { J.vctx = new AC(); } catch (e) { J.vctx = null; } }
    return J.el;
  }
  // первое нажатие (микрофон, шар, «Отправить»): тихо запускаем звук, чтобы потом браузер дал говорить
  function unlock() {
    var a = player();
    try { if (J.vctx) J.vctx.resume(); } catch (e) { /* ignore */ }
    if (J.unlocked || J.player) return;
    J.unlocked = true;
    a.src = "data:audio/wav;base64," + toWav([new Float32Array(1600)], 16000);
    var p = a.play(); if (p && p.catch) p.catch(function () { J.unlocked = false; });
  }
  // iPhone (Safari 16.4+): говорим — громкий динамик, даже если звонок выключен; перед микрофоном возвращаем обычный режим
  function session(type) {
    try { if (navigator.audioSession && navigator.audioSession.type !== type) navigator.audioSession.type = type; } catch (e) { /* нет — и не надо */ }
  }
  function micLive() { return !!R.stream || R.starting || !!(U.ear && U.ear.on()); }
  // громкость голоса — для шара; подключаем только к работающему звуку, иначе голос пропадёт.
  // На iPhone не подключаем совсем: микрофон усыпляет этот канал, и ответ «играет» без звука — шар двигаем сами
  function meter(a) {
    if (IOS) {
      clearInterval(J.vIv);
      J.vIv = setInterval(function () { level(a.paused ? 0 : .18 + Math.random() * .4); }, 110);
      return;
    }
    try {
      if (!J.vctx || J.vctx.state !== "running") return;
      if (!J.an) {
        J.an = J.vctx.createAnalyser(); J.an.fftSize = 256;
        J.vctx.createMediaElementSource(a).connect(J.an); J.an.connect(J.vctx.destination);
      }
    } catch (e) { /* без анализа — просто играем */ }
    if (!J.an) return;
    var buf = new Uint8Array(J.an.fftSize);
    clearInterval(J.vIv);
    J.vIv = setInterval(function () {
      J.an.getByteTimeDomainData(buf);
      var sum = 0; for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; sum += v * v; }
      level(Math.min(1, Math.sqrt(sum / buf.length) * 5));
    }, 50);
  }
  function playVoice(b64, text, mime) {
    hush();
    // звук уже идёт через канал шара, а канал уснул — берём новый проигрыватель, иначе ответ будет немым
    if (J.an && J.vctx && J.vctx.state !== "running") { J.el = null; J.an = null; try { J.vctx.close(); } catch (e) { /* ignore */ } J.vctx = null; }
    var a = player(), turn = J.turn, over = false;
    J.player = a;
    session(micLive() ? "play-and-record" : "playback");   // «Ула» слушает — микрофон не отключаем
    var done = function () {
      if (over) return;
      over = true; clearInterval(J.vIv);
      if (J.player === a && turn === J.turn) J.player = null;
      level(0);
      spoken(turn);
    };
    a.onplay = function () { if (turn !== J.turn) return; J.speaking = true; setState("speak"); };
    a.onended = done; a.onerror = done;
    a.src = "data:" + (/^audio\/(mpeg|wav)$/.test(mime || "") ? mime : "audio/mpeg") + ";base64," + b64;
    if (J.vctx && J.an) { try { J.vctx.resume(); } catch (e) { /* ignore */ } }
    meter(a);
    var other = function () { if (over || turn !== J.turn || J.player !== a) return; over = true; stopVoice(); speak(text); };   // браузер не дал играть — голос браузера
    var p = a.play();
    if (p && p.catch) p.catch(other);
    setTimeout(function () { if (!a.currentTime) other(); }, 3000);   // молчит три секунды — тоже
  }
  function stopVoice() {
    clearInterval(J.vIv);
    if (J.player) { J.player.onended = J.player.onerror = J.player.onplay = null; try { J.player.pause(); } catch (e) { /* ignore */ } J.player = null; }
    level(0);
  }
  // договорил (или не смог): короткая пауза, чтобы не услышать самого себя, и слушаем продолжение
  function spoken(turn) {
    if (turn !== J.turn) return;
    setTimeout(function () {
      if (turn !== J.turn) return;
      J.speaking = false;
      if (active() && !J.busy && J.st === "speak") setState(rest());
      followUp();
    }, 350);
  }

  // ---------- голос: ответ ----------
  function pickVoice() {
    var vs = window.speechSynthesis.getVoices() || [], l = speechLang().slice(0, 2);
    var mine = vs.filter(function (v) { return String(v.lang || "").toLowerCase().indexOf(l) === 0; });
    return mine.filter(function (v) { return /google|milena|yuri|premium|enhanced|natural/i.test(v.name); })[0] || mine[0] || null;
  }
  function speak(text) {
    var turn = J.turn;
    if (!window.speechSynthesis || !text) { spoken(turn); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text).replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/gm, "").slice(0, 900)), began = false, over = false;
      u.lang = speechLang(); u.rate = 1.03;
      var v = pickVoice(); if (v) u.voice = v;
      var done = function () { if (over) return; over = true; spoken(turn); };
      u.onstart = function () { began = true; if (turn !== J.turn) return; J.speaking = true; setState("speak"); };
      u.onboundary = function () { if (U.orb) U.orb.pulse(); if (U.jvline) U.jvline.pulse(); };
      u.onend = u.onerror = done;
      J.utter = u;   // держим ссылку: иначе Chrome может выбросить фразу и не сообщить, что договорил
      window.speechSynthesis.speak(u);
      setTimeout(function () { if (!began) done(); }, 4000);   // голоса на устройстве нет — не висим в «Говорю»
    } catch (e) { spoken(turn); }
  }

  // ---------- голос: слушаем (свой микрофон, без распознавания браузера) ----------
  // Определяем начало и конец фразы по громкости, записываем её в WAV 16 кГц и отправляем в Gemini.
  // ptt — нажали микрофон (одна фраза); wake — слушаем без кнопки, сервер ответит только если звали «Ула».
  var R = { ctx: null, stream: null, proc: null, src: null, mode: "", pre: [], seg: null, segMs: 0, speechMs: 0, silenceMs: 0, waitMs: 0, starting: false, vad: null, warm: null };
  // iPhone с включённым микрофоном играет голос тихо — там микрофон выключаем сразу; на остальных держим 25 секунд, чтобы следующий вопрос слышать без задержки
  var IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.platform || "") && navigator.maxTouchPoints > 1);
  // разговор: ответили голосом на голосовой вопрос — 7 секунд слушаем следующий вопрос без «Ула» и без кнопки
  function followUp() {
    if (!J.voiceTurn || !active() || J.busy || J.speaking || listening() || R.starting) return;
    J.voiceTurn = false;
    recStart("ptt", true);
  }
  function listening() { return R.mode === "ptt" || !!(U.ear && U.ear.capturing()); }
  function recStart(mode, follow) {
    if (!CAN) return;
    J.interim = "";
    // «Ула» включена — её микрофон уже слушает: берём звук оттуда, начинаем мгновенно и сразу видим слова
    if (mode === "ptt" && U.ear && U.ear.on()) { if (U.ear.listen(follow)) setState(U.ear.ready() ? "listen" : "mic"); return; }
    clearTimeout(R.warm);
    R.mode = mode; R.follow = !!follow;
    R.seg = null; R.pre = []; R.speechMs = 0; R.silenceMs = 0; R.waitMs = 0;
    if (R.vad) R.vad.reset();
    if (mode === "ptt") { setState("mic"); if (R.proc) heartbeat(); } else if (!J.busy && !J.speaking) setState("wake");   // пока микрофон включается — так и пишем, чтобы первое слово не пропало
    if (R.ctx) { try { R.ctx.resume(); } catch (e) { /* ignore */ } return; }
    if (R.starting) return;
    R.starting = true; session("auto");
    // контекст создаём сразу (внутри нажатия) — иначе iPhone не даст включить звук
    try { R.ctx = new AC(); R.ctx.resume(); } catch (e) { R.ctx = null; R.starting = false; return; }
    // микрофон не отвечает 8 секунд — обычно в настройках Mac/Windows браузеру не разрешён микрофон: говорим, где включить
    var hang = setTimeout(function () {
      if (!R.starting) return;
      R.starting = false; recStop(); setState("idle");
      c.toast(t("jv_mic_hang"), "error");
    }, 8000);
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (st) {
      clearTimeout(hang);
      if (!R.starting && !R.ctx) { st.getTracks().forEach(function (x) { x.stop(); }); return; }
      R.starting = false;
      if (!active() || !R.ctx) { st.getTracks().forEach(function (x) { x.stop(); }); return; }
      R.stream = st;
      // микрофон отключили или его забрала другая программа — не висим в «Слушаю»
      st.getTracks().forEach(function (x) { x.onended = function () { if (R.stream !== st) return; var on = R.mode; recStop(); if (on) { setState(rest()); c.toast(t("jv_mic_none"), "error"); } }; });
      R.vad = U.vad.make();
      R.src = R.ctx.createMediaStreamSource(st);
      R.proc = R.ctx.createScriptProcessor(2048, 1, 1);
      R.proc.onaudioprocess = onChunk;
      R.src.connect(R.proc); R.proc.connect(R.ctx.destination);
      if (R.ctx.state !== "running") { try { R.ctx.resume(); } catch (e) { /* ignore */ } }
      if (R.mode === "ptt") heartbeat();
    }).catch(function (err) {
      clearTimeout(hang);
      R.starting = false; recStop();
      c.toast(t(err && err.name === "NotAllowedError" ? "jv_mic_denied" : err && err.name === "NotReadableError" ? "jv_mic_hang" : "jv_mic_none"), "error");
      setState("idle");
    });
  }
  // «Говорите» показываем, только когда звук правда идёт. Нет звука 3 секунды — честно говорим, а не ждём вечно
  function heartbeat() {
    clearInterval(R.hb); var t0 = Date.now(), ctx = R.ctx; R.beat = 0;
    R.hb = setInterval(function () {
      if (R.ctx !== ctx || R.mode !== "ptt") { clearInterval(R.hb); return; }
      if (R.beat) { if (J.st === "mic") setState("listen"); if (Date.now() - R.beat < 3000) return; }
      else if (Date.now() - t0 < 3000) { try { if (ctx.state !== "running") ctx.resume(); } catch (e) { /* ignore */ } return; }
      recStop(); setState(rest()); c.toast(t("jv_mic_silent"), "error");
    }, 80);
  }
  function recStop() {
    clearInterval(R.hb); clearTimeout(R.warm); R.starting = false;
    try { if (R.proc) { R.proc.onaudioprocess = null; R.proc.disconnect(); } if (R.src) R.src.disconnect(); } catch (e) { /* ignore */ }
    if (R.stream) R.stream.getTracks().forEach(function (x) { x.stop(); });
    if (R.ctx) { try { R.ctx.close(); } catch (e) { /* ignore */ } }
    R.ctx = R.stream = R.proc = R.src = null; R.mode = ""; R.follow = false; R.seg = null; R.pre = []; R.vad = null;
  }
  // Когда фраза началась и закончилась (js/jarvisvad.js), с запасом, как в голосовом режиме ChatGPT:
  //   • начало — 0,1 с речи громче фона; из памяти берём ещё ~0,9 с ДО неё (первое слово не теряется);
  //   • порог сам подстраивается под шум комнаты: слышит тихий голос и не «залипает» рядом с вентилятором;
  //   • конец — 1,4 с тишины (1,7 с после длинной речи, 2,3 с, если фраза оборвалась на «и», «для», «на»…); не больше 30 с.
  var PRE_S = 0.9, MAX_MS = 30000;
  function onChunk(e) {
    R.beat = Date.now();
    var data = e.inputBuffer.getChannelData(0), ms = data.length / R.ctx.sampleRate * 1000;
    var rms = U.vad.rms(data), f = R.vad.feed(rms, ms);   // к шуму привыкаем всегда, даже когда не слушаем
    if (R.mode !== "ptt" || J.busy) { R.seg = null; R.speechMs = 0; return; }
    level(Math.min(1, rms * 9));
    if (!R.seg) {
      R.pre.push(new Float32Array(data));
      while (R.pre.length * ms > PRE_S * 1000 + ms) R.pre.shift();
      R.speechMs = f.start ? R.speechMs + ms : 0;
      if (R.speechMs >= 100) { R.seg = R.pre.slice(); R.pre = []; R.segMs = R.seg.length * ms; R.silenceMs = 0; R.talkMs = R.speechMs; }
      else if ((R.waitMs += ms) > (R.follow && isOpen() ? 7000 : R.follow ? 12000 : 8000)) { var fw = R.follow; recStop(); noSpeech(fw); }
      return;
    }
    R.seg.push(new Float32Array(data)); R.segMs += ms;
    R.silenceMs = f.talk ? 0 : R.silenceMs + ms;
    if (f.talk) R.talkMs += ms;
    if (R.silenceMs >= U.vad.endMs(J.interim, R.talkMs) || R.segMs >= MAX_MS) finish();
  }
  // ничего не сказали: после кнопки подскажем, а если просто ждали продолжения разговора — молча перестаём слушать
  function noSpeech(follow) {
    J.voiceTurn = false;
    setState(rest());
    if (!follow) c.toast(t("jv_noheard"), "error");
  }
  function finish() {
    var seg = R.seg;
    R.seg = null; R.speechMs = 0;
    // был только щелчок или стук (меньше четверти секунды речи) — не отправляем, слушаем дальше
    if (!seg || (R.talkMs || 0) < 250) return;
    var wav = toWav(seg, R.ctx.sampleRate);
    R.mode = "";
    if (IOS) recStop(); else { clearTimeout(R.warm); R.warm = setTimeout(recStop, 25000); }
    ask("", true, wav);
  }
  // Float32 → WAV 16 кГц моно 16 бит → base64
  function toWav(chunks, rate) {
    var n = 0; chunks.forEach(function (c2) { n += c2.length; });
    var all = new Float32Array(n), o = 0;
    chunks.forEach(function (c2) { all.set(c2, o); o += c2.length; });
    var ratio = rate / 16000, len = Math.floor(all.length / ratio), pcm = new Int16Array(len);
    for (var i = 0; i < len; i++) {
      var a = Math.floor(i * ratio), b = Math.min(all.length, Math.floor((i + 1) * ratio)), s = 0;
      for (var j = a; j < b; j++) s += all[j];
      var v = Math.max(-1, Math.min(1, s / Math.max(1, b - a)));
      pcm[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
    var buf = new ArrayBuffer(44 + pcm.length * 2), dv = new DataView(buf);
    var str = function (off, x) { for (var k = 0; k < x.length; k++) dv.setUint8(off + k, x.charCodeAt(k)); };
    str(0, "RIFF"); dv.setUint32(4, 36 + pcm.length * 2, true); str(8, "WAVE"); str(12, "fmt ");
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 16000, true);
    dv.setUint32(28, 32000, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); str(36, "data"); dv.setUint32(40, pcm.length * 2, true);
    new Int16Array(buf, 44).set(pcm);
    var bytes = new Uint8Array(buf), bin = "";
    for (var p = 0; p < bytes.length; p += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(p, p + 0x8000));
    return btoa(bin);
  }
  // микрофон и шар: «моя очередь говорить» — начать, отправить сразу (не ждать паузы) или перебить
  function micTap() {
    if (!CAN) return;
    unlock();
    if (U.ear && U.ear.capturing()) { if (U.ear.heard()) U.ear.send(); else { U.ear.cancel(); setState(rest()); } return; }
    if (R.mode === "ptt") {
      if (R.seg && R.talkMs >= 250) finish(); else { recStop(); setState(rest()); }
      return;
    }
    clearTimeout(J.timer);
    drop();
    recStart("ptt");
  }

  function grow() {
    var ta = $("#jv-input");
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(120, ta.scrollHeight) + "px";
    paintSend();
  }

  // «Отправить»: текст есть — спрашиваем (прошлый вопрос отменяем), пусто — это «Стоп»
  function send() {
    var v = $("#jv-input").value.trim();
    unlock();
    if (!v) { if (canStop()) stopAll(); return; }
    if (J.busy) drop();
    if (U.ear) U.ear.cancel();
    if (R.mode === "ptt") recStop();
    J.voiceTurn = false;
    ask(v);
  }
  // клавиатура телефона не должна закрывать строку ввода
  function fit() {
    var vv = window.visualViewport, st = $("#jv-stage");
    if (!vv || !st) return;
    var hid = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    st.style.bottom = hid > 60 ? hid + "px" : "";
    st.classList.toggle("kb", hid > 60);
    if (U.orb) U.orb.resize();
  }

  function bind() {
    if (J.bound) return;
    J.bound = true;
    $("#jv-form").addEventListener("submit", function (e) { e.preventDefault(); send(); });
    if (window.visualViewport) window.visualViewport.addEventListener("resize", function () { if (isOpen()) fit(); });
    window.addEventListener("offline", function () { if (active()) c.toast(t("jv_e_net"), "error"); });
    var ta = $("#jv-input");
    ta.addEventListener("input", grow);
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && window.matchMedia("(pointer: fine)").matches) { e.preventDefault(); send(); }
    });
    $("#jv-mic").addEventListener("click", micTap);
    $("#jv-orb").addEventListener("click", micTap);
    $("#jv-voice").addEventListener("click", function () {
      var on = !voiceOn(); setFlag(VOICE_KEY, on);
      if (!on && canStop() && !J.busy) stopAll();
      paintToggles(); c.toast(t(on ? "jv_voice_on" : "jv_voice_off"), "ok");
    });
    $("#jv-wake").addEventListener("click", function () {
      var on = !wakeOn(); setFlag(WAKE_KEY, on); paintToggles();
      if (!U.ear) return;
      if (on) U.ear.start(); else { U.ear.stop(); setState("idle"); c.toast(t("jv_wake_off"), "ok"); }
    });
    $("#jv-hist").addEventListener("click", function () {
      var log = $("#jv-log"), on = log.classList.toggle("hidden") === false;
      this.classList.toggle("on", on); this.setAttribute("aria-pressed", String(on));
      $("#jv-stage").classList.toggle("show-log", on);
      if (on) log.scrollTop = log.scrollHeight;
    });
    $("#modal-jarvis").addEventListener("click", function (e) {
      var q = e.target.closest("[data-jv-ask]");
      if (q) { unlock(); J.voiceTurn = false; ask(q.getAttribute("data-jv-ask")); return; }
      if (e.target.closest("[data-jv-viewclose]")) { showView(""); return; }
      var od = e.target.closest("[data-jv-order]");
      if (od) { leave(); c.openDetail(od.getAttribute("data-jv-order")); return; }
      var dj = e.target.closest("[data-jv-do]");
      if (dj) {
        unlock();
        var dp = dj.getAttribute("data-jv-do").split(":"), md0 = J.log[Number(dp[0])];
        if (md0 && md0.steps) { if (dp[2] === "all") doSteps(md0); else U.jvdo.click(md0, Number(dp[1]), dp[2], dp[3]); }
        return;
      }
      var st = e.target.closest("[data-jv-stop]");
      if (st) { var m = J.log[Number(st.getAttribute("data-jv-stop"))]; clearTimeout(J.timer); if (m) m.cancel = true; render(); return; }
      var rn = e.target.closest("[data-jv-run]");
      if (rn) { var k = Number(rn.getAttribute("data-jv-run")), mm = J.log[k]; if (mm) { mm.cancel = false; mm.done = false; run(k); } return; }
      var cp = e.target.closest("[data-jv-copy]");
      if (cp) { var dm = J.log[Number(cp.getAttribute("data-jv-copy"))]; if (dm) c.copyText(dm.draft).then(function (ok) { if (ok) c.toast(t("copied"), "ok"); }); return; }
      var rt = e.target.closest("[data-jv-retry]");
      if (rt) { var em = J.log[Number(rt.getAttribute("data-jv-retry"))]; if (em) { var at = J.log.indexOf(em), hasQ = at > 0 && J.log[at - 1].role === "user"; J.log.splice(hasQ ? at - 1 : at, hasQ ? 2 : 1); ask(em.q, em.byVoice, em.audio); } }
    });
    new MutationObserver(function () { if (!isOpen()) onClosed(); })
      .observe($("#modal-jarvis"), { attributes: true, attributeFilter: ["class"] });
    if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function () { /* голоса подгружаются позже — pickVoice возьмёт их сам */ };
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest("#jv-btn")) { J.mode = "buyer"; open(); }
    else if (e.target.closest("#jv-fab")) { J.mode = "client"; open(); }
  });

  // услышали «Ула» (js/jarvisear.js): открыть окно, если закрыто, замолчать и показать, что слушаем
  function wakeHint() {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed() || busy()) return false;
    clearTimeout(J.timer);
    if (!active()) lineShow();   // большое окно не открываем: раздел, где вы работаете, остаётся на экране
    if (!active()) return false;
    J.turn++; hush();
    J.interim = "";
    setState("listen");
    return true;
  }
  // это было не «Ула» или вопроса не сказали — просто перестаём показывать «слушаю»
  function wakeCancel() { if (!J.busy && R.mode !== "ptt" && J.st === "listen") setState(rest()); }
  // «Ула, кто мне должен?» — вопрос из той же фразы: вырезанный звук сразу на сервер (без паузы и второго микрофона)
  function wakeAsk(seg, rate, text) {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed() || J.busy) return false;
    var n = 0; seg.forEach(function (x) { n += x.length; });
    if (n < rate * 0.4) return false;
    if (!active()) lineShow();   // большое окно не открываем: раздел, где вы работаете, остаётся на экране
    if (!active()) return false;
    clearTimeout(J.timer);
    ask("", true, toWav(seg, rate));
    return true;
  }
  // помощник думает или уже слушает вопрос — «Ула» не нужна. Пока он говорит, «Ула» перебивает его
  // (браузер вычитает из микрофона его собственный голос — echoCancellation)
  function busy() { return J.busy || R.mode === "ptt" || !!R.starting; }

  U.jarvis = { sync: sync, client: client, open: open, busy: busy, allowed: allowed, offerVip: offerVip,
    wakeHint: wakeHint, wakeCancel: wakeCancel, wakeAsk: wakeAsk, noSpeech: noSpeech,
    level: function (rms) { if (J.st === "listen") level(Math.min(1, rms * 9)); },
    speaking: function () { return !!J.speaking; },
    thinking: function () { return J.busy || !!R.starting; },
    recording: function () { return R.mode === "ptt"; },
    earReady: function () { if (J.st === "mic" && !J.busy) setState("listen"); },
    earLost: function () { J.voiceTurn = false; if (!J.busy) setState("idle"); },
    // что «ухо» слышит прямо сейчас — показываем под шаром, пока вы говорите
    livePartial: function (text) {
      if (!active() || J.busy) return;
      J.interim = String(text || "").trim();
      var el = $("#jv-cap"); if (el && J.st === "listen") el.textContent = J.interim || t("jv_listening");
      paintLine();
    },
    lineOpen: function () { return !isOpen() && active(); },
    session: session, wakeFlag: function () { return wakeOn(); }, setWakeFlag: function (on) { setFlag(WAKE_KEY, on); paintToggles(); },
    state: function (s) { if (active() && !J.busy && !J.speaking && R.mode !== "ptt") setState(s); } };
})(window.ULA);
