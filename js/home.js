// =====================================================
// ULA FACTORY — главная страница для гостя (#view-home в index.html, стили — блок «ГЛАВНАЯ» в style.css).
//
//   • Главная (#view-home) — для клиента: найти посылку по ссылке байера или коду карго, регистрация клиента (#/join).
//   • Байерам и карго — отдельная страница #/business (#view-biz): инструменты, экраны кабинета, гостевой вход.
//   • Сразу форма входа (без главной): адрес #/login или любой другой #/…, приглашение помощника,
//     приложение на главном экране телефона, и тот, кто уже входил на этом устройстве (ula_signed_in).
//   • «Я клиент»: человек вставляет ссылку от байера — открывается его заказ (?order=…) или кабинет (?c=…)
//     на этом же сайте. Секретная часть ссылки никуда не отправляется, чужие адреса не открываются.
//   • «Так выглядит кабинет»: вкладки с настоящими экранами (снимки — scripts/landing_shots.mjs).
//   • «Курс юаня сегодня»: курс ULA для всех без входа (функция public_fx, файл 75), калькулятор и график;
//     значок с курсом в шапке. Обновляется, когда человек возвращается на вкладку, и раз в 10 минут.
//   • «Остались вопросы?»: WhatsApp, Telegram и почта из config.js (CONTACT_WHATSAPP, CONTACT_TELEGRAM, CONTACT_EMAIL).
// ULA.home: showGuest() → true, если показана главная; rememberSignedIn(); onLang() — перерисовать курс
// =====================================================
(function (U) {
  "use strict";
  var SEEN_KEY = "ula_signed_in";

  function $(s) { return document.querySelector(s); }
  function shown(id) { var el = document.getElementById(id); return !!el && !el.classList.contains("hidden"); }

  function isApp() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
      navigator.standalone === true || !!window.Capacitor;
  }
  function signedInBefore() {
    try { return localStorage.getItem(SEEN_KEY) === "1"; } catch (e) { return false; }
  }
  // главная — только для «#», «#/» и якорей главной (#lp-…); любой другой #/… — это вход или раздел кабинета
  function isBiz(h) { return h === "#/business"; }
  function isHomeHash(h) { return h === "" || h === "#" || h === "#/" || isBiz(h) || /^#lp-[a-z]+$/.test(h); }

  function loginFirst() {
    if (!isHomeHash(location.hash)) return true;
    if (U.team && U.team.pendingCode && U.team.pendingCode()) return true;
    // явно открыл главную (#/) — показываем её даже вернувшемуся
    if (location.hash === "#/" || isBiz(location.hash)) return false;
    return isApp() || signedInBefore();
  }

  function showLogin() {
    U.core.showView("login");
    if (U.passkey && U.passkey.onLoginView) U.passkey.onLoginView();
    var f = $("#login-email");
    if (f && !f.value && window.matchMedia && window.matchMedia("(pointer: fine)").matches) f.focus({ preventScroll: true });
  }
  function showHome() {
    var biz = isBiz(location.hash);
    U.core.showView(biz ? "biz" : "home");
    window.scrollTo(0, 0);
    [].forEach.call(document.querySelectorAll("[data-year]"), function (e) { e.textContent = new Date().getFullYear(); });
    if (!biz) { loadRate(false); showRoad(); U.motion.steps($("#lp-start .lp-steps")); }
  }

  // ---------- первый экран: посылка едет по дороге, карточка примера меняется вместе с ней ----------
  var road = null, card = {};
  function days(n) {   // дата через n дней: «12 января»
    var d = new Date(); d.setDate(d.getDate() + n);
    try { return new Intl.DateTimeFormat({ ru: "ru-RU", en: "en-US", zh: "zh-CN", vi: "vi-VN" }[document.documentElement.lang] || "ru-RU", { day: "numeric", month: "long" }).format(d); } catch (e) { return d.getDate() + "." + (d.getMonth() + 1); }
  }
  function showRoad(again) {
    var el = document.getElementById("lp-world"), demo = document.getElementById("lp-demo");
    if (!el || !demo || !U.road || !U.road.tour || (road && !again)) return;
    var at = road ? road.at() : null, li = demo.querySelectorAll(".lp-route li");
    card = {};
    function put(id, v) { document.getElementById(id).textContent = v; }
    el.closest(".lp-hero").classList.add("has-road");
    road = U.road.tour(el, {
      at: at, hint: t("hc_drag"), label: t("hc_drag_l"),
      names: [t("hc_r_market"), t("hc_r_factory"), t("lp_demo_s2"), t("lp_demo_s3"), t("lp_demo_s4")],
      say: function () { return card.st + ". " + card.when; },
      go: function (i, p) {   // i — место 0…4, p — доля пути до Бишкека; true — на карточке что-то поменялось
        var left = [16, 13, 10][i]; if (i === 3) left = Math.max(1, Math.round(9 - 8 * p)); if (i === 4) left = 0;
        if (card.i === i && card.left === left) return false;
        var n = i < 2 ? 0 : i - 1, fresh = card.i !== i;
        card = { i: i, left: left, st: t(["hc_r_order", "lp_demo_s1", "lp_demo_s2", "lp_demo_status", "hc_r_here"][i]), when: i === 4 ? t("hc_r_take") : t("lp_demo_eta") + ": " + days(left) };
        put("lp-demo-st", card.st);
        put("lp-demo-eta-l", t(i === 4 ? "hc_r_take" : "lp_demo_eta")); put("lp-demo-eta", i === 4 ? t("hc_r_today") : days(left));
        put("lp-demo-code-l", t(i === 4 ? "hc_r_say" : "cp_code"));
        if (fresh) [].forEach.call(li, function (x, k) { x.className = i === 4 || (i > 0 && k < n) ? "done" : (i > 0 && k === n) || (!i && !k) ? "now" : ""; });
        demo.classList.toggle("here", i === 4);
        return true;
      }
    });
  }

  // ---------- «Я клиент»: ссылка от байера → страница заказа на этом сайте ----------
  var TOKEN = /^[A-Za-z0-9-]{16,64}$/;
  function trackUrl(raw) {
    var v = String(raw || "").trim();
    if (!v) return "";
    var kind = "", tok = "";
    if (TOKEN.test(v)) { kind = "order"; tok = v; } // прислали только код
    else {
      var q = "";
      try { q = new URL(/^[a-z]+:\/\//i.test(v) ? v : "https://" + v).search; } catch (e) { return ""; }
      var p = new URLSearchParams(q);
      if (p.get("order")) { kind = "order"; tok = p.get("order"); }
      else if (p.get("c")) { kind = "c"; tok = p.get("c"); }
      else if (p.get("k")) { kind = "k"; tok = p.get("k"); }
    }
    if (!kind || !TOKEN.test(tok)) return "";
    // всегда наш адрес: открываем только страницу заказа ULA Factory, а не сайт из вставленной ссылки
    return location.pathname.replace(/index\.html$/, "") + "?" + kind + "=" + encodeURIComponent(tok);
  }

  // ссылка — страница заказа или карго; короткий код с плаката — запись в карго
  function findUrl(raw) {
    var u = trackUrl(raw), p = u ? null : U.my._parse(raw);
    return u || (p && p.cargo ? "?cargo=" + encodeURIComponent(p.cargo) : "");
  }

  // ---------- вкладки «Так выглядит кабинет» ----------
  function bindTabs(view) {
    var tabs = Array.prototype.slice.call(view.querySelectorAll("[data-lp-tab]"));
    function select(btn, focus) {
      tabs.forEach(function (b) {
        var on = b === btn;
        b.setAttribute("aria-selected", on ? "true" : "false");
        b.tabIndex = on ? 0 : -1;
        var pane = document.getElementById(b.getAttribute("aria-controls"));
        if (pane) pane.hidden = !on;
      });
      if (focus) btn.focus();
    }
    tabs.forEach(function (b, i) {
      b.addEventListener("click", function () { select(b, false); });
      b.addEventListener("keydown", function (e) {
        var j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
        if (j === null) return;
        e.preventDefault();
        select(tabs[(j + tabs.length) % tabs.length], true);
      });
    });
  }

  // ---------- «Курс юаня сегодня»: курс для всех, без входа ----------
  // Есть ссылка обмена ULA (config.js → EXCHANGE_LINK): показываем курс для клиентов этой ссылки (get_shop),
  //   и «Обменять юани» сразу открывает заявку без регистрации (?fx=…&cny=сумма: реквизиты, скриншот, статус).
  // Нет ссылки или обмен по ней выключен — курс ULA для байеров (public_fx, файл 75), обмен после регистрации.
  // График и «дешевле / дороже» — по истории курса ULA (public_fx), только пока курс для клиентов с ним совпадает.
  // Курса нет или нет сети — блок и значок в шапке просто не показываются.
  var REFRESH = 10 * 60 * 1000;
  var fx = { data: null, at: 0, busy: false, days: 7, link: "" };

  // код ссылки обмена из config.js: можно вписать и всю ссылку, и только код после ?fx=
  function fxToken() {
    var m = String((window.CARGO_CONFIG || {}).EXCHANGE_LINK || "").toLowerCase().match(/[a-f0-9]{32}/);
    return m ? m[0] : "";
  }

  function n(v) { var x = Number(v); return isFinite(x) ? x : 0; }
  function loc() { return U.core && U.core.locale ? U.core.locale() : "ru-RU"; }
  function rateStr(r) { return n(r).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 4 }); }
  function moneyStr(v) { return n(v).toLocaleString(loc(), { maximumFractionDigits: 0 }); }
  function tiersOf(d) {
    return ((d && Array.isArray(d.tiers)) ? d.tiers : []).filter(function (x) { return x && n(x.rate) > 0; })
      .map(function (x) { return { from: n(x.from), rate: n(x.rate) }; }).sort(function (a, b) { return a.from - b.from; });
  }
  // ступень для суммы: самая крупная «от …», до которой сумма дотягивает; меньше минимума — null
  function tierFor(tiers, cny) {
    var r = null;
    tiers.forEach(function (x) { if (x.from <= cny) r = x; });
    return r;
  }
  function etaName(m) {
    if (m >= 1440) return t("fx_eta_d", { n: Math.round(m / 1440) });
    if (m >= 60) return t("fx_eta_h", { n: Math.round(m / 60 * 10) / 10 });
    return t("fx_eta_m", { n: m });
  }
  function sameDay(a, b) { return a.toDateString() === b.toDateString(); }

  // точки графика: курс первой ступени во времени (+ текущий курс «сейчас»)
  function points(d, days) {
    var now = Date.now(), from = now - days * 864e5, pts = [];
    (Array.isArray(d.hist) ? d.hist : []).forEach(function (h) {
      var r = n(h && h.r), at = new Date(h && h.at).getTime();
      if (!(r > 0) || !isFinite(at)) return;
      if (at < from) pts = [{ at: from, r: r }];   // курс на начало периода
      else pts.push({ at: at, r: r });
    });
    var cur = tiersOf(d)[0];
    if (cur) pts.push({ at: now, r: cur.rate });
    return { pts: pts, from: from, now: now };
  }
  // как изменился курс: прошлый курс первой ступени, отличный от нынешнего
  function prevRate(d) {
    var cur = tiersOf(d)[0], h = Array.isArray(d.hist) ? d.hist : [];
    if (!cur) return null;
    for (var i = h.length - 1; i >= 0; i--) { var r = n(h[i] && h[i].r); if (r > 0 && r !== cur.rate) return r; }
    return null;
  }

  function chartHtml(d) {
    var p = points(d, fx.days), pts = p.pts;
    var tabs = '<div class="lp-rate-days" role="group">' + [7, 30].map(function (k) {
      return '<button type="button" data-lp-days="' + k + '" aria-pressed="' + (fx.days === k) + '">' + esc(t("rc_days", { n: k })) + "</button>";
    }).join("") + "</div>";
    var moves = pts.filter(function (x, i) { return i > 0 && x.r !== pts[i - 1].r; }).length;
    if (pts.length < 2 || !moves) return tabs + '<p class="lp-rate-flat">' + esc(t("lp_rate_flat", { n: fx.days })) + "</p>";
    var rs = pts.map(function (x) { return x.r; }), lo = Math.min.apply(null, rs), hi = Math.max.apply(null, rs);
    var W = 320, H = 72, pad = 5, span = (hi - lo) || 1;
    var X = function (at) { return pad + (at - p.from) / (p.now - p.from) * (W - pad * 2); };
    var Y = function (r) { return pad + (hi - r) / span * (H - pad * 2); };
    // ступеньками: курс держится до следующего изменения
    var path = "M" + X(pts[0].at).toFixed(1) + " " + Y(pts[0].r).toFixed(1);
    for (var i = 1; i < pts.length; i++) path += " H" + X(pts[i].at).toFixed(1) + " V" + Y(pts[i].r).toFixed(1);
    var last = pts[pts.length - 1];
    return tabs +
      // точка «сейчас» — отдельным кружком поверх графика (svg растянут по ширине, круг в нём стал бы овалом)
      '<div class="lp-rate-plot" data-x="' + (X(last.at) / W * 100).toFixed(2) + '" data-y="' + (Y(last.r) / H * 100).toFixed(2) + '">' +
      '<svg viewBox="0 0 ' + W + " " + H + '" preserveAspectRatio="none" role="img" aria-label="' + esc(t("lp_rate_chart_a", { lo: rateStr(lo), hi: rateStr(hi) })) + '">' +
        '<path d="' + path + " V" + H + " H" + X(pts[0].at).toFixed(1) + ' Z" class="lp-rate-area"/>' +
        '<path d="' + path + '" class="lp-rate-line" vector-effect="non-scaling-stroke"/></svg><i class="lp-rate-dot" aria-hidden="true"></i></div>' +
      '<div class="lp-rate-range"><span>' + esc(t("rc_min", { n: rateStr(lo) })) + "</span><span>" + esc(t("rc_max", { n: rateStr(hi) })) + "</span></div>";
  }

  function drawChart() {
    var box = $("#lp-rate-chart");
    box.innerHTML = chartHtml(fx.data);
    var plot = box.querySelector(".lp-rate-plot"), dot = plot && plot.querySelector(".lp-rate-dot");
    if (dot) { dot.style.left = plot.getAttribute("data-x") + "%"; dot.style.top = plot.getAttribute("data-y") + "%"; }
  }

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }

  function renderRate() {
    var sec = $("#lp-rate"), chip = $("#lp-rate-chip"), d = fx.data, tiers = tiersOf(d);
    if (!sec) return;
    var on = tiers.length > 0;
    sec.classList.toggle("hidden", !on);
    if (chip) chip.classList.toggle("hidden", !on);
    if (!on) return;
    var main = tiers[0], upd = new Date(d.updated_at), fresh = isFinite(upd) && sameDay(upd, new Date());
    var prev = prevRate(d), dir = prev == null ? "" : main.rate < prev ? "down" : "up";

    $("#lp-rate-val").textContent = rateStr(main.rate);
    $("#lp-rate-live").classList.toggle("old", !fresh);
    // «сегодня» пишем, только если курс правда свежий (до трёх дней: выходные)
    var old = !isFinite(upd) || Date.now() - upd > 3 * 864e5;
    $("#lp-rate-h").textContent = t(old ? "lp_rate_h_old" : "lp_rate_h");
    $("#lp-rate-when").textContent = !isFinite(upd) ? "" : fresh
      ? t("lp_rate_today", { t: upd.toLocaleTimeString(loc(), { hour: "2-digit", minute: "2-digit" }) })
      : t("lp_rate_on", { d: U.core.fmtDate(d.updated_at) });

    var mv = $("#lp-rate-move");
    mv.className = "lp-rate-move" + (dir ? " " + dir : " hidden");
    if (dir) mv.innerHTML = '<span aria-hidden="true">' + (dir === "down" ? "▼" : "▲") + "</span> " +
      esc(t(dir === "down" ? "lp_rate_down" : "lp_rate_up", { n: rateStr(Math.abs(main.rate - prev)), was: rateStr(prev) }));

    $("#lp-rate-tiers").innerHTML = tiers.length > 1 ? tiers.map(function (x) {
      return '<span class="lp-tier" data-from="' + x.from + '"><small>' + esc(t("fx_from", { n: moneyStr(x.from) })) + "</small><b>" + esc(rateStr(x.rate)) + "</b></span>";
    }).join("") : "";
    drawChart();

    var inp = $("#lp-rate-cny");
    inp.placeholder = moneyStr(Math.max(main.from, 1000));
    $("#lp-rate-note").textContent = t(fx.link ? "lp_rate_note_fx" : "lp_rate_note") + (old ? " " + t("lp_rate_ask") : "");
    $("#lp-rate-eta").textContent = d.eta > 0 ? "⏱ " + t("fx_eta_usual", { n: etaName(n(d.eta)) }) : "";

    if (chip) {
      chip.querySelector(".lp-live").classList.toggle("old", !fresh);
      $("#lp-rate-chip-v").textContent = rateStr(main.rate);
      var di = $("#lp-rate-chip-d");
      di.textContent = dir === "down" ? "▼" : dir === "up" ? "▲" : "";
      di.className = dir;
      chip.setAttribute("aria-label", old ? t("lp_rate_h_old") + ": " + rateStr(main.rate) : t("lp_rate_chip_a", { n: rateStr(main.rate) }));
    }
    calcRate();
  }

  function calcRate() {
    var inp = $("#lp-rate-cny"), out = $("#lp-rate-som"), at = $("#lp-rate-at");
    if (!inp || !fx.data) return;
    var tiers = tiersOf(fx.data), cny = n(String(inp.value).replace(/[\s ]/g, "").replace(",", "."));
    var tier = cny > 0 ? tierFor(tiers, cny) : null;
    goLink(tier ? cny : 0);
    Array.prototype.forEach.call(document.querySelectorAll("#lp-rate-tiers .lp-tier"), function (el) {
      el.classList.toggle("on", !!tier && Number(el.getAttribute("data-from")) === tier.from);
    });
    out.classList.remove("lp-rate-min");
    if (!(cny > 0)) { out.textContent = "—"; at.textContent = t("lp_rate_hint"); return; }
    if (!tier) {
      out.textContent = t("fx_e_min", { n: moneyStr(tiers[0].from) });
      out.classList.add("lp-rate-min");
      at.textContent = "";
      return;
    }
    out.textContent = moneyStr(Math.round(cny * tier.rate)) + " " + t("fx_som_short");
    at.textContent = t("lp_rate_at", { r: rateStr(tier.rate) }) + (tiers.length > 1 ? " · " + t("fx_from", { n: moneyStr(tier.from) }) : "");
  }

  // «Обменять юани»: страница обмена с суммой из калькулятора или регистрация
  function goUrl(cny) {
    if (!fx.link) return "?as=buyer#/join";
    return location.pathname.replace(/index\.html$/, "") + "?fx=" + fx.link + (cny > 0 ? "&cny=" + Math.round(cny * 100) / 100 : "");
  }
  function goLink(cny) {
    var a = $("#lp-rate-go");
    if (a) a.setAttribute("href", goUrl(cny));
  }

  async function loadRate(force) {
    var db = U.core && U.core.db && U.core.db();
    if (!db || fx.busy || (!force && fx.data && Date.now() - fx.at < REFRESH)) return;
    fx.busy = true;
    var tok = fxToken();
    function call(name, args) { return Promise.resolve(db.rpc(name, args)).catch(function () { return { error: true }; }); }
    try {
      var rs = await Promise.all([call("public_fx"), tok ? call("get_shop", { p_token: tok }) : null]);
      var base = rs[0] && !rs[0].error && rs[0].data && typeof rs[0].data === "object" ? rs[0].data : null;
      var own = rs[1] && !rs[1].error && rs[1].data && rs[1].data.fx;
      if (own && tiersOf(own).length) {
        var b0 = tiersOf(base)[0], o0 = tiersOf(own)[0];
        fx.data = { tiers: own.tiers, eta: own.eta, updated_at: own.updated_at, hist: b0 && b0.rate === o0.rate ? base.hist : [] };
        fx.link = tok;
        fx.at = Date.now();
      } else if (!(rs[0] && rs[0].error) || (rs[1] && !rs[1].error)) {
        fx.data = base; fx.link = ""; fx.at = Date.now();
      }
    } catch (e) { /* нет сети — оставляем прежний курс */ }
    fx.busy = false;
    renderRate();
  }

  function bindRate() {
    var form = $("#lp-rate-form"), inp = $("#lp-rate-cny"), sec = $("#lp-rate");
    if (!form) return;
    // Enter в калькуляторе: есть ссылка обмена и сумма подходит — сразу к заявке
    form.addEventListener("submit", function (e) {
      e.preventDefault(); inp.blur();
      var a = $("#lp-rate-go");
      if (fx.link && a && /[?&]cny=/.test(a.getAttribute("href") || "")) location.href = a.getAttribute("href");
    });
    inp.addEventListener("input", function () {
      var v = inp.value.replace(/[^\d.,\s ]/g, "");
      if (v !== inp.value) inp.value = v;
      calcRate();
    });
    sec.addEventListener("click", function (e) {
      var b = e.target.closest("[data-lp-days]");
      if (!b || !fx.data) return;
      fx.days = Number(b.getAttribute("data-lp-days"));
      drawChart();
    });
    // вкладку держат открытой — свежий курс, когда к ней вернулись, и раз в 10 минут
    document.addEventListener("visibilitychange", function () { if (!document.hidden && shown("view-home")) loadRate(false); });
    setInterval(function () { if (!document.hidden && shown("view-home")) loadRate(true); }, REFRESH);
  }

  // ---------- связь с ULA Factory (config.js) ----------
  function bindContacts() {
    var c = window.CARGO_CONFIG || {};
    var wa = String(c.CONTACT_WHATSAPP || "").replace(/\D/g, "");
    var tg = String(c.CONTACT_TELEGRAM || "").replace(/^@/, "").trim();
    var mail = String(c.CONTACT_EMAIL || "").trim();
    function set(k, href) { document.querySelectorAll('[data-lp-c="' + k + '"]').forEach(function (a) { a.href = href; a.classList.remove("hidden"); }); }
    if (wa.length >= 8) set("wa", "https://wa.me/" + wa);
    if (/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(tg)) set("tg", "https://t.me/" + tg);
    if (/^[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}$/i.test(mail)) set("mail", "mailto:" + mail);
  }

  function bind() {
    var view = document.getElementById("view-home"), biz = document.getElementById("view-biz");
    if (!view) return;
    bindTabs(biz);
    bindContacts();
    bindRate();

    // плавный переход к разделам главной (без смены адреса: #… занят входом и кабинетом)
    [view, biz].forEach(function (v) { v.addEventListener("click", function (e) {
      var go = e.target.closest("[data-lp-go]");
      var top = e.target.closest("[data-lp-top]");
      if (!go && !top) return;
      e.preventDefault();
      var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (top) { window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" }); return; }
      var target = document.getElementById(go.getAttribute("data-lp-go"));
      if (!target) return;
      target.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
    }); });

    var form = $("#lp-track-form"), input = $("#lp-track-input"), err = $("#lp-track-error");
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var url = findUrl(input.value);
        err.classList.toggle("hidden", !!url || !input.value.trim());
        input.setAttribute("aria-invalid", url || !input.value.trim() ? "false" : "true");
        if (url) location.href = url;
        else input.focus();
      });
      input.addEventListener("input", function () {
        err.classList.add("hidden");
        input.removeAttribute("aria-invalid");
      });
    }

    // тень у шапки, когда страница прокручена
    var navs = document.querySelectorAll(".lp-nav");
    window.addEventListener("scroll", function () {
      navs.forEach(function (n) { n.classList.toggle("lp-nav-scrolled", window.scrollY > 8); });
    }, { passive: true });

    // главная ↔ вход без перезагрузки — только пока человек не вошёл (виден один из этих экранов)
    window.addEventListener("hashchange", function () {
      if (!shown("view-home") && !shown("view-biz") && !shown("view-login") && !shown("view-start")) return;
      var h = location.hash;
      if (h === "#/login" && !shown("view-login")) showLogin();
      else if (h === "#/" ? !shown("view-home") : isBiz(h) ? !shown("view-biz") : h === "" && !shown("view-home") && !shown("view-start")) showHome();
    });
  }

  U.home = {
    showGuest: function () {
      if (!document.getElementById("view-home")) return false;
      // приложение с экрана «Домой» или из магазина: клиенту — его посылки, новому человеку — «Кто вы?»
      if (isApp() && isHomeHash(location.hash) && !isBiz(location.hash) && !signedInBefore() && !(U.team && U.team.pendingCode && U.team.pendingCode())) {
        var role = "";
        try { role = localStorage.getItem("ula_role") || ""; } catch (e) { /* ignore */ }
        if (role === "client") location.replace("?my=1"); else U.core.showView("start");
        return true;
      }
      if (loginFirst()) return false;
      showHome();
      return true;
    },
    rememberSignedIn: function () {
      try { localStorage.setItem(SEEN_KEY, "1"); } catch (e) { /* ignore */ }
    },
    trackUrl: trackUrl,
    // курс юаня одной строкой — для кабинета клиента (js/clienthub.js): { rate, url } или null
    rate: async function () { await loadRate(false); var x = tiersOf(fx.data)[0]; return x ? { rate: rateStr(x.rate), url: fx.link ? goUrl(0) : "" } : null; },
    onLang: function () { if (fx.data) renderRate(); if (road) showRoad(true); }
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})(window.ULA = window.ULA || {});
