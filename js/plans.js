// =====================================================
// ULA FACTORY — тарифы «Бесплатный», Pro и VIP (файл 87).
//
// Что делает:
//   • load(ws)        — узнаёт у базы тариф кабинета и сколько заказов уже в этом месяце (my_plan);
//   • плашка над заказами: на бесплатном с 25-го заказа «осталось N», после 30 — «лимит»;
//                          на платном — за 5 дней до конца «тариф заканчивается»;
//   • окно «Тарифы» (#modal-plans): три тарифа, цены из базы, переключатель «Помесячно / За год»
//     (цена за год — файл 88, price_year; без него переключателя нет), кнопка «Перейти» открывает чат поддержки
//     с готовым сообщением (платёжного сервиса пока нет: после оплаты тариф включает администратор);
//   • canCreate()     — можно ли создать новый заказ (иначе окно с предложением);
//   • locked(tab)     — разделы Pro на бесплатном: «Сообщения», «Отчёт», «Аналитика», «Витрина»;
//   • fromError(err)  — ошибки базы plan_limit / plan_team / plan_whatsapp → окно с предложением;
//   • adminHtml/adminBind — блок «Тариф» в карточке байера (js/buyercard.js): включить тариф до даты.
// Если файл 87 ещё не запущен — модуль молчит: ничего не закрыто, тарифов не видно.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast, state = c.state;

  var PRO_TABS = ["inbox", "report", "analytics", "shop"];
  var WARN_AT = 5;          // за сколько заказов до лимита показывать плашку
  var P = { on: false, info: null, ws: null, reason: "", period: "month" };

  function isAdmin() { return !!(state.me && state.me.role === "admin"); }
  function plan() { return (P.info && P.info.plan) || "free"; }
  function planName(code) { return t("pl_name_" + code); }
  function plans() { return (P.info && P.info.plans) || []; }
  function planOf(code) { return plans().filter(function (p) { return p.code === code; })[0] || null; }
  function ymd(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  // база хранит «до» как начало следующего дня; показываем последний день тарифа
  function lastDay(until) { return until ? ymd(new Date(new Date(until).getTime() - 1000)) : ""; }
  function missing(err) {
    var m = String((err && err.message) || "");
    return (err && (err.code === "PGRST202" || err.code === "42883")) || /my_plan/.test(m);
  }

  async function load(ws) {
    P.ws = ws || state.ws;
    if (!P.ws || !P.ws.id) { P.on = false; P.info = null; renderStrip(); return; }
    var id = P.ws.id;
    var r = await c.db().rpc("my_plan", { p_ws: id });
    if (!state.ws || state.ws.id !== id) return;            // пока грузилось, открыли другой кабинет
    if (r.error) { P.on = false; P.info = null; if (!missing(r.error)) console.warn(r.error); }
    else { P.on = true; P.info = r.data || null; }
    renderStrip();
    if (U.profile && U.profile.open && state.tab === "profile") U.profile.open();
  }

  // ---------- проверки ----------
  function canCreate() {
    if (!P.on || !P.info || isAdmin()) return true;
    return P.info.limit == null || (P.info.used || 0) < P.info.limit;
  }
  function locked(tab) {
    return P.on && !isAdmin() && plan() === "free" && PRO_TABS.indexOf(tab) !== -1;
  }
  // true — ошибка про тариф, окно уже показано
  function fromError(err) {
    var m = String((err && err.message) || "");
    var k = /plan_limit/.test(m) ? "limit" : /plan_team/.test(m) ? "team" : /plan_whatsapp/.test(m) ? "whatsapp" : "";
    if (!k) return false;
    if (k === "limit" && P.info) P.info.used = Math.max(P.info.used || 0, P.info.limit || 0);
    renderStrip();
    offer(k);
    return true;
  }

  // ---------- плашка над заказами ----------
  function stripHtml() {
    var i = P.info;
    if (!P.on || !i || isAdmin()) return "";
    if (i.plan === "free" && i.limit != null) {
      var left = i.limit - (i.used || 0);
      if (i.expired) return strip("warn", t("pl_strip_expired"), "pl_see");
      if (left <= 0) return strip("stop", t("pl_strip_full", { n: i.limit }), "pl_upgrade");
      if (left <= WARN_AT) return strip("warn", t("pl_strip_left", { n: left, limit: i.limit }), "pl_upgrade");
      return "";
    }
    if (i.until) {
      var days = Math.ceil((new Date(i.until) - Date.now()) / 86400000);
      if (days <= 5) return strip("warn", t("pl_strip_ends", { plan: planName(i.plan), d: c.fmtDate(lastDay(i.until)) }), "pl_extend");
    }
    return "";
  }
  function strip(kind, text, btn) {
    return '<div class="pl-strip pl-strip-' + kind + '" role="status"><span>' + esc(text) + "</span>" +
      '<button type="button" class="btn btn-sm btn-primary" data-plans-open>' + esc(t(btn)) + "</button></div>";
  }
  function renderStrip() {
    var host = $("#tab-orders");
    if (!host) return;
    var box = $("#plan-strip");
    if (!box) {
      box = document.createElement("div");
      box.id = "plan-strip";
      var head = host.querySelector(".page-head");
      host.insertBefore(box, head ? head.nextSibling : host.firstChild);
    }
    box.innerHTML = stripHtml();
  }

  // ---------- профиль: «Мой тариф» ----------
  function profileHtml() {
    if (!P.on || !P.info || !state.ws || isAdmin()) return "";
    var i = P.info;
    var sub = i.plan === "free" && i.limit != null
      ? t("pl_used", { n: i.used || 0, limit: i.limit })
      : i.until ? t("pl_until", { d: c.fmtDate(lastDay(i.until)) }) : t("pl_forever");
    return '<button type="button" class="pl-mine pl-' + esc(i.plan) + '" data-plans-open>' +
      '<span class="pl-mine-k">' + esc(t("pl_my")) + "</span>" +
      '<b>' + esc(planName(i.plan)) + "</b>" +
      '<span class="muted">' + esc(sub) + "</span>" +
      '<span class="pl-mine-go">' + esc(t(i.plan === "free" ? "pl_upgrade" : "pl_see")) + " →</span></button>";
  }

  // ---------- окно «Тарифы» ----------
  var FEATURES = {
    free: ["pl_f_orders30", "pl_f_clients", "pl_f_links", "pl_f_quote", "pl_f_teamchat", "pl_f_solo"],
    pro:  ["pl_f_unlimited", "pl_f_clientchat", "pl_f_whatsapp", "pl_f_reports", "pl_f_shop", "pl_f_helper1"],
    vip:  ["pl_f_allpro", "pl_f_jarvis", "pl_f_brand", "pl_f_team", "pl_f_priority", "pl_f_personal"]
  };
  // скидка за год в процентах (наибольшая среди тарифов); 0 — оплаты за год нет
  function yearOff() {
    return plans().reduce(function (m, p) {
      return p.price > 0 && p.price_year > 0 ? Math.max(m, Math.round((1 - p.price_year / (p.price * 12)) * 100)) : m;
    }, 0);
  }
  function isYear(p) { return P.period === "year" && p && p.price_year > 0; }
  function priceHtml(p) {
    if (!(p.price > 0)) return '<p class="pl-price"><b>' + esc(t("pl_free_price")) + "</b></p>";
    if (!isYear(p)) return '<p class="pl-price"><b>' + esc(c.money(p.price)) + "</b> " + esc(t("pl_per_month")) + "</p>";
    return '<p class="pl-price"><b>' + esc(c.money(p.price_year)) + "</b> " + esc(t("pl_per_year")) + "</p>" +
      '<p class="pl-year-sub">' + esc(t("pl_year_sub", { m: c.money(Math.round(p.price_year / 12)), s: c.money(p.price * 12 - p.price_year) })) + "</p>";
  }
  function periodHtml() {
    var off = yearOff();
    if (!off) return "";
    var b = function (k, label) {
      return '<button type="button" role="tab" aria-selected="' + (P.period === k) + '" class="pl-period-b' + (P.period === k ? " on" : "") +
        '" data-plans-period="' + k + '">' + label + "</button>";
    };
    return '<div class="pl-period" role="tablist">' + b("month", esc(t("pl_period_month"))) +
      b("year", esc(t("pl_period_year")) + ' <span class="pl-off">' + esc(t("pl_year_off", { p: off })) + "</span>") + "</div>";
  }
  // vars — цифры самого байера для первой строки окна, например { n: 14, sum: "552 000 сом" }
  function offer(reason, vars) {
    P.reason = reason || "";
    P.vars = vars || null;
    if (!P.on || !P.info) { if (reason) toast(t("pl_off_" + reason, vars || {}), "error"); return; }
    render();
    c.openModal("modal-plans");
  }
  function render() {
    var i = P.info || {}, cur = plan();
    var lead = P.reason ? t("pl_off_" + P.reason, Object.assign({ n: i.limit || 30 }, P.vars || {})) : "";
    var cards = ["free", "pro", "vip"].map(function (code) {
      var p = planOf(code) || { price: 0 };
      var mine = code === cur;
      var higher = ["free", "pro", "vip"].indexOf(code) > ["free", "pro", "vip"].indexOf(cur);
      var btn = mine
        ? (code === "free" ? '<span class="pl-current">' + esc(t("pl_current")) + "</span>"
           : '<button type="button" class="btn" data-plans-buy="' + code + '">' + esc(t("pl_extend")) + "</button>")
        : higher ? '<button type="button" class="btn btn-primary" data-plans-buy="' + code + '">' + esc(t("pl_go", { plan: planName(code) })) + "</button>" : "";
      return '<article class="pl-card pl-' + code + (mine ? " pl-is-mine" : "") + (code === "pro" ? " pl-best" : "") + '">' +
        (code === "pro" ? '<span class="pl-badge">' + esc(t("pl_popular")) + "</span>" : "") +
        "<h3>" + esc(planName(code)) + "</h3>" +
        priceHtml(p) +
        "<ul>" + FEATURES[code].map(function (k) { return "<li>" + esc(t(k, { n: (planOf("free") || {}).orders_month || 30 })) + "</li>"; }).join("") + "</ul>" +
        (mine && code !== "free" && i.until ? '<p class="muted pl-till">' + esc(t("pl_until", { d: c.fmtDate(lastDay(i.until)) })) + "</p>" : "") +
        btn + "</article>";
    }).join("");
    $("#plans-body").innerHTML =
      (lead ? '<p class="pl-lead">' + esc(lead) + "</p>" : "") +
      (cur === "free" && i.limit != null ? usageHtml(i) : "") +
      periodHtml() +
      '<div class="pl-cards">' + cards + "</div>" +
      '<p class="muted pl-how">' + esc(t("pl_how")) + "</p>";
  }
  function usageHtml(i) {
    var pct = Math.min(100, Math.round((i.used || 0) / Math.max(1, i.limit) * 100));
    return '<div class="pl-usage"><div class="pl-usage-t">' + esc(t("pl_used", { n: i.used || 0, limit: i.limit })) + "</div>" +
      '<div class="pl-bar' + (pct >= 100 ? " full" : pct >= 80 ? " warn" : "") + '"><i style="width:' + pct + '%"></i></div></div>';
  }
  // Платёжного сервиса пока нет: сообщение в поддержку, администратор присылает реквизиты и включает тариф
  function buy(code) {
    var p = planOf(code) || { price: 0 };
    c.closeModal("modal-plans");
    if (!U.support) return;
    U.support.open(null);
    var box = $("#support-text");
    if (box) {
      var year = isYear(p);
      box.value = t(year ? "pl_msg_year" : "pl_msg", { plan: planName(code), price: c.money(year ? p.price_year : p.price), ws: (state.ws && state.ws.name) || "" });
      try { box.dispatchEvent(new Event("input", { bubbles: true })); } catch (e) { /* высота поля — не главное */ }
    }
  }

  // ---------- карточка байера (администратор) ----------
  async function adminHtml(wsId) {
    var r = await c.db().rpc("my_plan", { p_ws: wsId });
    if (r.error) return "";
    var i = r.data || {}, until = lastDay(i.until);
    var opt = function (code) {
      var p = (i.plans || []).filter(function (x) { return x.code === code; })[0] || {};
      return '<option value="' + code + '"' + (i.plan === code ? " selected" : "") + ">" + esc(planName(code)) + (p.price ? " · " + esc(c.money(p.price)) : "") + "</option>";
    };
    return '<section class="bc-sec pl-admin" data-pl-ws="' + esc(wsId) + '"><h3>' + esc(t("pl_admin_h")) + "</h3>" +
      '<p class="muted">' + esc(planName(i.plan || "free")) +
        (i.plan === "free" && i.limit != null ? " · " + esc(t("pl_used", { n: i.used || 0, limit: i.limit })) : "") +
        (i.until ? " · " + esc(t("pl_until", { d: c.fmtDate(lastDay(i.until)) })) : "") +
        (i.expired ? " · " + esc(t("pl_admin_expired", { plan: planName(i.set_plan) })) : "") + "</p>" +
      '<div class="pl-admin-row">' +
        '<label class="field"><span>' + esc(t("pl_admin_plan")) + '</span><select id="pl-admin-plan">' + opt("free") + opt("pro") + opt("vip") + "</select></label>" +
        '<label class="field"><span>' + esc(t("pl_admin_until")) + '</span><input id="pl-admin-until" type="date" value="' + esc(until) + '"></label>' +
      "</div>" +
      '<div class="pl-admin-quick">' + [1, 3, 12].map(function (m) {
        return '<button type="button" class="chip" data-pl-months="' + m + '">' + esc(t("pl_admin_months", { n: m })) + "</button>";
      }).join("") + "</div>" +
      '<label class="field"><span>' + esc(t("pl_admin_note")) + '</span><input id="pl-admin-note" type="text" maxlength="200" autocomplete="off" placeholder="' + esc(t("pl_admin_note_ph")) + '"></label>' +
      '<button type="button" class="btn btn-primary" data-pl-save>' + esc(t("pl_admin_save")) + "</button>" +
      "</section>";
  }
  function adminBind(box, onSaved) {
    box.addEventListener("click", async function (e) {
      var sec = e.target.closest(".pl-admin");
      if (!sec) return;
      var m = e.target.closest("[data-pl-months]");
      if (m) {
        var d = new Date();
        d.setMonth(d.getMonth() + Number(m.getAttribute("data-pl-months")));
        $("#pl-admin-until").value = ymd(d);
        if ($("#pl-admin-plan").value === "free") $("#pl-admin-plan").value = "pro";
        return;
      }
      var s = e.target.closest("[data-pl-save]");
      if (!s) return;
      var code = $("#pl-admin-plan").value, until = $("#pl-admin-until").value || null;
      if (code !== "free" && !until && !window.confirm(t("pl_admin_forever_q"))) return;
      s.disabled = true;
      var r = await c.db().rpc("admin_set_plan", { p_ws: sec.getAttribute("data-pl-ws"), p_plan: code, p_until: code === "free" ? null : until, p_note: $("#pl-admin-note").value || null });
      s.disabled = false;
      if (r.error) {
        if (/invalid_until/.test(r.error.message || "")) toast(t("pl_admin_bad_date"), "error");
        else c.handleError(r.error);
        return;
      }
      toast(t("pl_admin_saved", { plan: planName(code) }), "ok");
      if (onSaved) onSaved();
    });
  }

  function bind() {
    document.addEventListener("click", function (e) {
      if (e.target.closest("[data-plans-open]")) { e.preventDefault(); offer(""); return; }
      var per = e.target.closest("[data-plans-period]");
      if (per) { P.period = per.getAttribute("data-plans-period"); render(); return; }
      var b = e.target.closest("[data-plans-buy]");
      if (b) buy(b.getAttribute("data-plans-buy"));
    });
  }
  bind();

  U.plans = {
    load: load, canCreate: canCreate, locked: locked, fromError: fromError, offer: offer,
    profileHtml: profileHtml, adminHtml: adminHtml, adminBind: adminBind,
    isOn: function () { return P.on; }, info: function () { return P.info; }
  };
})(window.ULA);
