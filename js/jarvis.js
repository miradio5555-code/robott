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
    speaking: false, speakNext: false, interim: "", view: "", viewStatus: ""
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
    if (w) { w.classList.toggle("on", wakeOn()); w.setAttribute("aria-pressed", String(wakeOn())); w.classList.toggle("hidden", !CAN); }
    if (h) h.textContent = t(wakeOn() ? "jv_hint_wake" : CAN ? "jv_hint_mic" : "jv_hint_type");
    var mic = $("#jv-mic");
    if (mic) mic.classList.toggle("hidden", !CAN);
  }

  // ---------- окно ----------
  function open() {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed()) { offerVip(); return; }
    bind();
    $("#jv-title").textContent = t(J.mode === "client" ? "jv_title_client" : "jv_title");
    greet();
    paintToggles();
    c.openModal("modal-jarvis");
    document.body.classList.add("jv-on");
    if (U.orb) U.orb.mount($("#jv-orb-cv"));
    render();
    setState(wakeOn() && U.ear && U.ear.on() ? "wake" : "idle");
    setTimeout(function () { if (U.orb) U.orb.resize(); var i = $("#jv-input"); if (i && window.matchMedia("(pointer: fine)").matches) i.focus(); }, 80);
  }
  function onClosed() {
    document.body.classList.remove("jv-on");
    recStop();
    // окно закрыла сама команда («открой…») — ответ договариваем поверх нового экрана; закрыли вы — молчим
    if (!J.keepVoice) {
      stopVoice(); clearTimeout(J.timer);
      try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    }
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
    if (!m.action) return "";
    return '<div class="jv-act' + (m.done ? " done" : m.cancel ? " off" : " run") + '"><span>' + esc(actLabel(m.action)) + "</span>" +
      (m.done || m.cancel ? '<button type="button" class="jv-act-btn" data-jv-run="' + i + '">' + esc(t("jv_again")) + "</button>"
        : '<button type="button" class="jv-act-btn" data-jv-stop="' + i + '">' + esc(t("jv_stop")) + "</button><i></i>") + "</div>";
  }

  // готовый текст (письмо поставщику, сообщение клиенту): отдельной карточкой с кнопкой «Копировать»
  function draftHtml(m, i) {
    if (!m.draft) return "";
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
    $("#jv-said").textContent = J.interim || (lastQ ? lastQ.text : "");
    $("#jv-cap").innerHTML = J.busy ? '<span class="jv-dots"><i></i><i></i><i></i></span>'
      : lastA ? '<span class="' + (lastA.error ? "jv-err" : "") + '">' + md(lastA.text) + "</span>" +
        (lastA.error && lastA.retry ? ' <button type="button" class="jv-act-btn" data-jv-retry="' + li + '">' + esc(t("jv_retry")) + "</button>" : "")
      : esc(J.mode === "client" ? t("jv_hello_client") : brief() || t("jv_hello"));
    $("#jv-act").innerHTML = lastA && !J.busy ? draftHtml(lastA, li) + actHtml(lastA, li) : "";
    // вся переписка (кнопка с облачком)
    $("#jv-log").innerHTML = J.log.map(function (m, k) {
      return '<div class="jv-msg ' + (m.role === "user" ? "jv-me" : "jv-bot") + (m.error ? " jv-err" : "") + '">' + (m.role === "user" ? esc(m.text) : md(m.text)) + draftHtml(m, k) + actHtml(m, k) + "</div>";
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
  // audio — запись голоса (base64 WAV); wake — услышали без кнопки (сервер проверит, звали ли «Ула»)
  async function ask(text, byVoice, audio, wake) {
    text = String(text || "").trim();
    if ((!text && !audio) || J.busy) return;
    if (byVoice) J.speakNext = true;
    J.voiceTurn = !!audio;   // спросили голосом — после ответа сами послушаем следующий вопрос
    J.interim = "";
    var history = J.log.filter(function (m) { return !m.error && !m.voice; }).slice(-6).map(function (m) { return { role: m.role, text: m.text + (m.draft ? "\n" + m.draft : "") }; });
    var mine = { role: "user", text: text || t("jv_voice_msg"), voice: !!audio };
    if (!wake) J.log.push(mine);
    J.busy = true;
    if (!audio) { $("#jv-input").value = ""; grow(); }
    setState("think");
    render();
    var body = { mode: J.mode, question: text, history: history, lang: lang() };
    try { body.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { /* сервер возьмёт Бишкек */ }
    if (audio) { body.audio = audio; body.mime = "audio/wav"; body.wake = !!wake; }
    body.tts = !!(J.speakNext || voiceOn());   // попросить живой голос (ElevenLabs), если он подключён на сервере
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
      if (data.ignore) {   // говорили не с помощником — молча слушаем дальше
        J.busy = false; render(); setState(wakeOn() ? "wake" : "idle"); return;
      }
      if (audio) {
        mine.text = String(data.heard || "").trim() || t("jv_voice_msg"); mine.voice = false;
        if (wake) J.log.push(mine);
      }
      msg = { role: "model", text: String(data.answer || "—"), draft: J.mode === "client" ? "" : String(data.draft || ""), action: data.action || null };
    } catch (err) {
      var m = String(err && err.message || "");
      if (/plan_vip/.test(m)) { J.busy = false; J.log.pop(); render(); offerVip(); return; }
      var key = /too_many/.test(m) ? "jv_e_many" : /rate_limited/.test(m) ? "jv_e_busy" : /login/.test(m) ? "jv_e_login"
        : /no_api_key|not found|404|Failed to send|FunctionsRelayError|FunctionsFetchError/i.test(m) ? "jv_e_off" : "jv_e";
      if (wake) { J.busy = false; render(); setState("wake"); return; }   // без кнопки ошибки не показываем — просто слушаем дальше
      msg = { role: "model", text: t(key), error: true, retry: !audio && key !== "jv_e_off" && key !== "jv_e_login", q: text };
      data = {};
    }
    J.busy = false;
    J.log.push(msg);
    if (data.view) showView(data.view, data.view_status);
    render();
    if (!msg.error && (J.speakNext || voiceOn())) { if (data.audio) playVoice(data.audio, msg.text, data.audio_mime); else speak(msg.text); }
    else setState(wakeOn() ? "wake" : "idle");
    J.speakNext = false;
    if (msg.action) schedule(J.log.length - 1);
  }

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
    if (el && v != null && v !== "") { el.value = String(v); el.dispatchEvent(new Event("input", { bubbles: true })); }
  }
  function leave() { J.keepVoice = true; c.closeModal("modal-jarvis"); }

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
      leave(); c.runAction(a.tool, ot); return true;
    }
    if (a.type === "change_status") {
      var os = findOrder(a.order_number);
      if (!os || state.readOnly) return false;
      leave(); c.runAction("status", os);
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
  function stopVoice() {
    var p = J.player; J.player = null;
    if (p) { try { p.pause(); } catch (e) { /* ignore */ } }
    clearInterval(J.vIv);
  }
  function playVoice(b64, text, mime) {
    stopVoice();
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    var a = new Audio("data:" + (/^audio\/(mpeg|wav)$/.test(mime || "") ? mime : "audio/mpeg") + ";base64," + b64);
    J.player = a;
    var done = function () {
      clearInterval(J.vIv);
      if (J.player === a) J.player = null;
      setTimeout(function () { J.speaking = false; followUp(); }, 350);
      if (U.orb) U.orb.level(0);
      if (isOpen()) setState(wakeOn() ? "wake" : "idle");
    };
    a.onplay = function () { J.speaking = true; setState("speak"); };
    a.onended = done; a.onerror = done;
    try {
      if (AC) {
        J.vctx = J.vctx || new AC();
        var src = J.vctx.createMediaElementSource(a), an = J.vctx.createAnalyser();
        an.fftSize = 256; src.connect(an); an.connect(J.vctx.destination);
        var buf = new Uint8Array(an.fftSize);
        J.vIv = setInterval(function () {
          an.getByteTimeDomainData(buf);
          var sum = 0; for (var i = 0; i < buf.length; i++) { var v = (buf[i] - 128) / 128; sum += v * v; }
          if (U.orb) U.orb.level(Math.min(1, Math.sqrt(sum / buf.length) * 5));
        }, 50);
        J.vctx.resume();
      }
    } catch (e) { /* без анализа — просто играем */ }
    var p = a.play();
    if (p && p.catch) p.catch(function () { done(); speak(text); });   // браузер не дал играть — голос браузера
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
      u.onstart = function () { J.speaking = true; setState("speak"); };
      u.onboundary = function () { if (U.orb) U.orb.pulse(); };
      // пока говорит — не слушаем (иначе услышит сам себя); после — короткая пауза
      u.onend = u.onerror = function () { setTimeout(function () { J.speaking = false; followUp(); }, 450); if (isOpen()) setState(wakeOn() ? "wake" : "idle"); };
      window.speechSynthesis.speak(u);
    } catch (e) { J.speaking = false; setState("idle"); }
  }

  // ---------- голос: слушаем (свой микрофон, без распознавания браузера) ----------
  // Определяем начало и конец фразы по громкости, записываем её в WAV 16 кГц и отправляем в Gemini.
  // ptt — нажали микрофон (одна фраза); wake — слушаем без кнопки, сервер ответит только если звали «Ула».
  var R = { ctx: null, stream: null, proc: null, src: null, mode: "", pre: [], seg: null, segMs: 0, speechMs: 0, silenceMs: 0, floor: 0, waitMs: 0, starting: false };
  // разговор: ответили голосом на голосовой вопрос — 7 секунд слушаем следующий вопрос без «Ула» и без кнопки
  function followUp() {
    if (!J.voiceTurn || !isOpen() || J.busy || J.speaking || R.mode === "ptt" || R.starting) return;
    J.voiceTurn = false;
    recStart("ptt", true);
  }
  function recStart(mode, follow) {
    if (!CAN) return;
    R.mode = mode; R.follow = !!follow;
    R.seg = null; R.speechMs = 0; R.silenceMs = 0; R.waitMs = 0;
    if (mode === "ptt") setState("listen"); else if (!J.busy && !J.speaking) setState("wake");
    if (R.ctx) { try { R.ctx.resume(); } catch (e) { /* ignore */ } return; }
    if (R.starting) return;
    R.starting = true;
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
      if (!isOpen() || !R.ctx) { st.getTracks().forEach(function (x) { x.stop(); }); return; }
      R.stream = st;
      R.src = R.ctx.createMediaStreamSource(st);
      R.proc = R.ctx.createScriptProcessor(4096, 1, 1);
      R.proc.onaudioprocess = onChunk;
      R.src.connect(R.proc); R.proc.connect(R.ctx.destination);
    }).catch(function (err) {
      clearTimeout(hang);
      R.starting = false; recStop();
      c.toast(t(err && err.name === "NotAllowedError" ? "jv_mic_denied" : err && err.name === "NotReadableError" ? "jv_mic_hang" : "jv_mic_none"), "error");
      setState("idle");
    });
  }
  function recStop() {
    try { if (R.proc) { R.proc.onaudioprocess = null; R.proc.disconnect(); } if (R.src) R.src.disconnect(); } catch (e) { /* ignore */ }
    if (R.stream) R.stream.getTracks().forEach(function (x) { x.stop(); });
    if (R.ctx) { try { R.ctx.close(); } catch (e) { /* ignore */ } }
    R.ctx = R.stream = R.proc = R.src = null; R.mode = ""; R.follow = false; R.seg = null; R.pre = []; R.floor = 0;
  }
  // Когда фраза началась и закончилась — по громкости, с запасом, как в голосовом режиме ChatGPT:
  //   • начало — 0,1 с речи громче фона; из памяти берём ещё ~0,9 с ДО неё (первое слово не теряется);
  //   • тихая речь тоже считается: порог от шума комнаты, а продолжение фразы — с порогом ниже (гистерезис);
  //   • конец — 1,4 с тишины (1,7 с, если говорите дольше 4 с: на вдохе посреди мысли не обрываем); не больше 30 с.
  var PRE_S = 0.9, END_MS = 1400, END_LONG_MS = 1700, MAX_MS = 30000;
  function onChunk(e) {
    var data = e.inputBuffer.getChannelData(0), ms = data.length / R.ctx.sampleRate * 1000;
    var sum = 0;
    for (var i = 0; i < data.length; i++) sum += data[i] * data[i];
    var rms = Math.sqrt(sum / data.length);
    var listening = R.mode === "ptt" || R.mode === "wake";
    if (!listening || J.busy || J.speaking) { R.seg = null; R.speechMs = 0; if (U.orb) U.orb.level(0); return; }
    if (U.orb) U.orb.level(Math.min(1, rms * (R.mode === "ptt" ? 9 : 4)));
    var thr = Math.max(0.006, R.floor * 2.2);
    if (!R.seg) {
      var loud = rms > thr;
      if (!loud) R.floor = R.floor ? R.floor * 0.92 + rms * 0.08 : rms;   // привыкаем к тишине комнаты
      R.pre.push(new Float32Array(data));
      while (R.pre.length * ms > PRE_S * 1000 + ms) R.pre.shift();
      R.speechMs = loud ? R.speechMs + ms : 0;
      if (R.speechMs >= 100) { R.seg = R.pre.slice(); R.pre = []; R.segMs = R.seg.length * ms; R.silenceMs = 0; R.talkMs = 0; if (R.mode === "wake") setState("listen"); }
      else if (R.mode === "ptt" && (R.waitMs += ms) > (R.follow ? 7000 : 8000)) { var fw = R.follow; recStop(); if (!fw) c.toast(t("jv_noheard"), "error"); setState(wakeOn() ? "wake" : "idle"); }
      return;
    }
    R.seg.push(new Float32Array(data)); R.segMs += ms;
    var still = rms > thr * 0.6;   // фраза продолжается и на тихих слогах
    R.silenceMs = still ? 0 : R.silenceMs + ms;
    if (still) R.talkMs = (R.talkMs || 0) + ms;
    if (R.silenceMs >= (R.talkMs > 4000 ? END_LONG_MS : END_MS) || R.segMs >= MAX_MS) finish();
  }
  function finish() {
    var seg = R.seg, mode = R.mode;
    R.seg = null; R.speechMs = 0;
    // был только щелчок или стук (меньше четверти секунды речи) — не отправляем, слушаем дальше
    if (!seg || (R.talkMs || 0) < 250) { if (mode === "wake") setState("wake"); return; }
    var wav = toWav(seg, R.ctx.sampleRate);
    if (mode === "ptt") { R.mode = ""; recStop(); }
    ask("", true, wav, mode === "wake");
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
  function micTap() {
    if (!CAN) return;
    if (R.mode === "ptt") {   // второе нажатие — отправить то, что уже сказали
      if (R.seg) finish(); else { R.mode = ""; recStop(); setState(wakeOn() ? "wake" : "idle"); }
      return;
    }
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    stopVoice();   // перебили помощника — замолкает и слушает
    J.speaking = false;
    recStart("ptt");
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
    $("#jv-form").addEventListener("submit", function (e) { e.preventDefault(); J.voiceTurn = false; ask($("#jv-input").value); });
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
      if (q) { ask(q.getAttribute("data-jv-ask")); return; }
      if (e.target.closest("[data-jv-viewclose]")) { showView(""); return; }
      var od = e.target.closest("[data-jv-order]");
      if (od) { leave(); c.openDetail(od.getAttribute("data-jv-order")); return; }
      var st = e.target.closest("[data-jv-stop]");
      if (st) { var m = J.log[Number(st.getAttribute("data-jv-stop"))]; clearTimeout(J.timer); if (m) m.cancel = true; render(); return; }
      var rn = e.target.closest("[data-jv-run]");
      if (rn) { var k = Number(rn.getAttribute("data-jv-run")), mm = J.log[k]; if (mm) { mm.cancel = false; mm.done = false; run(k); } return; }
      var cp = e.target.closest("[data-jv-copy]");
      if (cp) { var dm = J.log[Number(cp.getAttribute("data-jv-copy"))]; if (dm) c.copyText(dm.draft).then(function (ok) { if (ok) c.toast(t("copied"), "ok"); }); return; }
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

  // услышали «Ула» (js/jarvisear.js): открыть окно (если закрыто), коротко пискнуть и слушать вопрос
  function wakeUp() {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed() || J.busy || R.mode === "ptt") return false;
    if (!isOpen()) open();
    if (!isOpen()) return false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    stopVoice(); J.speaking = false;
    recStart("ptt");
    return true;
  }
  // человек ещё говорит «Ула, …» — сразу показываем, что слушаем
  function wakeHint() {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed() || busy()) return false;
    clearTimeout(J.timer);
    if (!isOpen()) open();
    if (!isOpen()) return false;
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    stopVoice(); J.speaking = false; J.earHint = true;
    setState("listen");
    return true;
  }
  // это было не «Ула» — просто перестаём показывать «слушаю»
  function wakeCancel() { if (J.earHint && !J.busy && R.mode !== "ptt") setState("wake"); J.earHint = false; }
  // сказали только «Ула» — слушаем вопрос отдельно (своим микрофоном, как по кнопке)
  function wakeListen() { J.earHint = false; if (!J.busy && R.mode !== "ptt" && isOpen()) recStart("ptt"); }
  // «Ула, кто мне должен?» — вопрос из той же фразы: вырезанный звук сразу на сервер (без паузы и второго микрофона)
  function wakeAsk(seg, rate, text) {
    if (J.mode !== "client") J.mode = "buyer";
    if (!allowed() || J.busy) return false;
    var n = 0; seg.forEach(function (x) { n += x.length; });
    if (n < rate * 0.4) return false;
    if (!isOpen()) open();
    if (!isOpen()) return false;
    J.earHint = false; clearTimeout(J.timer);
    try { if (window.speechSynthesis) window.speechSynthesis.cancel(); } catch (e) { /* ignore */ }
    stopVoice(); J.speaking = false;   // перебили ответ — замолкаем
    ask("", true, toWav(seg, rate), false);
    return true;
  }
  // помощник думает или уже слушает вопрос — «Ула» не нужна. Пока он говорит, «Ула» перебивает его
  // (браузер вычитает из микрофона его собственный голос — echoCancellation)
  function busy() { return J.busy || R.mode === "ptt" || !!R.starting; }

  U.jarvis = { sync: sync, client: client, open: open, wakeUp: wakeUp, busy: busy, allowed: allowed, offerVip: offerVip,
    wakeHint: wakeHint, wakeCancel: wakeCancel, wakeListen: wakeListen, wakeAsk: wakeAsk,
    speaking: function () { return !!J.speaking; },
    thinking: function () { return J.busy || !!R.starting; },
    recording: function () { return R.mode === "ptt"; },
    // что «ухо» слышит прямо сейчас — показываем под шаром, пока вы говорите
    livePartial: function (text) {
      if (!isOpen() || J.busy) return;
      J.interim = String(text || "").trim();
      var el = $("#jv-said"); if (el) el.textContent = J.interim;
    },
    wakeFlag: function () { return wakeOn(); }, setWakeFlag: function (on) { setFlag(WAKE_KEY, on); paintToggles(); },
    state: function (s) { if (isOpen() && !J.busy && !J.speaking && R.mode !== "ptt") setState(s); } };
})(window.ULA);
