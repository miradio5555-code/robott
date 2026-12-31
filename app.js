// =====================================================
// ULA FACTORY — основная логика
// Работает вместе с Supabase (база, вход, фото).
// =====================================================
(function () {
  "use strict";

  var STATUSES = [
    "new", "awaiting_payment", "purchasing", "china_warehouse",
    "in_transit", "arrived", "delivered", "cancelled"
  ];
  var BUCKET = "order-photos";
  var PAGE_SIZE = 60;

  // Общий объект для частей сайта в отдельных файлах (js/fx.js, js/support.js)
  var ULA = window.ULA = window.ULA || {};

  var db = null;            // клиент Supabase
  var mode = "admin";       // "admin" или "client"
  var state = {
    orders: [],
    status: "all",
    q: "",
    from: "",
    to: "",
    limit: PAGE_SIZE,
    loading: false,
    detailId: null,
    statusId: null,
    linkOrderId: null,
    client: null,
    clientState: "loading", // loading | ok | notfound | error

    // кабинет: открытая вкладка
    tab: "home",

    // кто вошёл и какой кабинет открыт
    me: null,               // { id, email, role: "admin"|"buyer", name }
    myWs: null,             // мой кабинет
    ws: null,               // кабинет, который сейчас на экране (админ может открыть чужой)
    readOnly: false,        // true — смотрим чужой кабинет, менять нельзя
    buyers: [],             // для админа: список кабинетов
    invites: [],            // для админа: действующие приглашения
    clients: [],
    clientsQ: "",
    clientsAll: false,
    clientsLoading: false,
    suppliers: [],
    suppliersQ: "",
    suppliersLoading: false,
    suppliersKind: "all",
    suppliersRole: "",
    contactsV2: true,
    ctFormKind: "supplier",
    ctPhotos: false,
    ctUrls: {},
    ctForm: { keep: [], add: [], removed: [] },
    supplierEditing: null
  };

  var form = { editing: null, existing: [], removed: [], pending: [], saving: false, clientId: null, snapshot: null };
  var lb = { urls: [], i: 0 };
  var toastTimer = null;

  // ---------- Помощники ----------
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function safeUrl(u) {
    u = String(u || "").trim();
    return /^https?:\/\//i.test(u) ? u : "";
  }

  function num(v) {
    var n = Number(v);
    return isFinite(n) ? n : 0;
  }

  function locale() { return { ru: "ru-RU", en: "en-GB", zh: "zh-CN", vi: "vi-VN" }[getLang()] || "ru-RU"; }

  function money(n) {
    return num(n).toLocaleString(locale(), { maximumFractionDigits: 2 });
  }

  function parseNum(v) {
    var n = Number(String(v == null ? "" : v).replace(/\s/g, "").replace(",", "."));
    return isFinite(n) && n > 0 ? n : 0;
  }

  function numStr(v) {
    var n = num(v);
    return n === 0 ? "" : String(n);
  }

  function pad(n) { return (n < 10 ? "0" : "") + n; }

  // ---------- Валюты ----------
  // Байер сам выбирает валюту закупки и валюту для клиента.
  // Названия валют браузер переводит сам (Intl), поэтому список легко дополнить кодом.
  var CURRENCIES = ["CNY", "USD", "EUR", "KGS", "KZT", "UZS", "RUB", "TJS", "TRY", "AED", "AZN", "GEL", "AMD", "BYN", "MNT"];

  function curName(code) {
    try { return new Intl.DisplayNames([locale()], { type: "currency" }).of(code); } catch (e) { return code; }
  }

  // ---------- Страны ----------
  // Страна байера (workspaces.country): по ней админ сортирует байеров; обмен сом → юань через ULA доступен только кабинетам из Кыргызстана.
  // ZZ — «другая страна». Названия стран браузер переводит сам (Intl).
  var COUNTRIES = ["KG", "KZ", "UZ", "TJ", "RU", "CN", "TR", "AE", "AZ", "GE", "AM", "BY", "MN", "TM", "UA", "ID", "VN", "MY", "TH", "IN", "PK", "AF", "KR", "JP", "DE", "PL", "US", "ZZ"];

  function countryName(code) {
    if (!code) return "";
    if (code === "ZZ") return t("country_other");
    if (code === "KG") return t("country_kg");   // браузер пишет «Киргизия», а нужно «Кыргызстан»
    try { return new Intl.DisplayNames([locale()], { type: "region" }).of(code); } catch (e) { return code; }
  }
  function countryFlag(code) {
    if (!/^[A-Z]{2}$/.test(code || "") || code === "ZZ") return "🌍";
    return String.fromCodePoint(127397 + code.charCodeAt(0), 127397 + code.charCodeAt(1));
  }
  function fillCountrySelect(sel, value) {
    sel.innerHTML = '<option value="">' + esc(t("country_pick")) + "</option>" + COUNTRIES.map(function (c) {
      return '<option value="' + c + '">' + countryFlag(c) + " " + esc(countryName(c)) + "</option>";
    }).join("");
    sel.value = COUNTRIES.indexOf(value) === -1 ? "" : value;
  }
  // догадка по коду телефона; +7 (Казахстан и Россия) не угадываем
  var PHONE_COUNTRY = { "996": "KG", "998": "UZ", "992": "TJ", "993": "TM", "994": "AZ", "995": "GE", "374": "AM", "375": "BY", "380": "UA", "976": "MN", "971": "AE", "86": "CN", "90": "TR", "62": "ID", "84": "VN", "60": "MY", "66": "TH", "91": "IN", "92": "PK", "93": "AF", "82": "KR", "81": "JP" };
  function countryByPhone(phone) {
    var d = String(phone || "").replace(/\D/g, "");
    for (var n = 3; n >= 2; n--) if (PHONE_COUNTRY[d.slice(0, n)]) return PHONE_COUNTRY[d.slice(0, n)];
    return "";
  }

  // Валюта закупки у поставщика — только юань или доллар
  var PURCHASE_CURRENCIES = ["CNY", "USD"];

  // Валюта доставки: доллар, юань или валюта клиента
  function deliveryCurrencies(clientCur) {
    return PURCHASE_CURRENCIES.indexOf(clientCur) === -1 ? ["USD", "CNY", clientCur] : ["USD", "CNY"];
  }

  function fillCurrencySelect(sel, value, base) {
    base = base || CURRENCIES;
    var list = base.indexOf(value) === -1 && /^[A-Z]{3}$/.test(value || "") ? base.concat([value]) : base;
    sel.innerHTML = list.map(function (c) {
      return '<option value="' + c + '">' + c + " — " + esc(curName(c)) + "</option>";
    }).join("");
    sel.value = value || list[0];
  }

  // Сумма с кодом валюты: «12 500 KGS»
  function cur(n, code) { return money(n) + " " + esc(code || ""); }

  // Доставка: «120 USD ≈ 10 440 KGS» (или просто «3 500 KGS», если валюта одна)
  function deliveryText(o) {
    var dc = o.delivery_currency || o.client_currency;
    if (dc === o.client_currency) return cur(o.delivery_som != null ? o.delivery_som : o.delivery_cost, o.client_currency);
    return cur(o.delivery_cost, dc) + " ≈ " + cur(o.delivery_som, o.client_currency);
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function fmtDate(s) {
    if (!s) return "";
    var p = String(s).slice(0, 10).split("-");
    if (p.length !== 3) return esc(s);
    if (getLang() === "zh") return p[0] + "-" + p[1] + "-" + p[2];
    if (getLang() === "en" || getLang() === "vi") return p[2] + "/" + p[1] + "/" + p[0];
    return p[2] + "." + p[1] + "." + p[0];
  }

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function toast(msg, kind) {
    var el = $("#toast");
    el.textContent = msg;
    el.className = "toast show " + (kind || "");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.className = "toast"; }, 3200);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallbackCopy(text); });
    }
    return Promise.resolve(fallbackCopy(text));
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      var ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch (e) {
      return false;
    }
  }

  function handleError(err) {
    console.error(err);
    var msg = String((err && err.message) || "");
    if (ULA.guest && ULA.guest.fromError(err)) return;   // гостевой кабинет (файл 94): окно «Сохраните кабинет»
    if (ULA.plans && ULA.plans.fromError(err)) return;   // лимит тарифа (файл 87): окно «Тарифы», не «ошибка»
    if (ULA.support) ULA.support.rememberError(msg || (err && err.code) || "error");
    if (err && err.code === "23505") toast(t("dup_number"), "error");
    else if (err && (err.status === 401 || err.code === "42501" || /JWT|not authenticated/i.test(msg))) toast(t("error_session"), "error");
    else toast(t("error_generic"), "error");
  }

  function isStaff() { return !!state.myRole && state.myRole === "staff"; }

  // Живое появление: класс снимаем и ставим заново — анимация в style.css проигрывается ещё раз
  // кнопка «создать» открытого раздела (data-plus) — её нажимает «+» нижнего меню
  function plusTarget() {
    var tab = document.getElementById("tab-" + state.tab);
    var b = tab && tab.querySelector("[data-plus]");
    if (b && !b.disabled && !b.closest(".hidden")) return { key: b.getAttribute("data-plus"), run: function () { b.click(); } };
    // в «Команде» задача создаётся с любой вкладки, даже когда открыт «Обзор»
    if (state.tab === "team" && ULA.teamtasks && !state.readOnly) return { key: "bn_p_task", run: function () { ULA.teamtasks.openForm(null); } };
    return null;
  }
  function plusSync() {
    var bn = document.getElementById("bn-plus"); if (!bn) return;
    var b = plusTarget(), key = b ? b.key : "bn_new";
    var span = bn.querySelector("[data-i18n]");
    if (span && span.getAttribute("data-i18n") !== key) { span.setAttribute("data-i18n", key); span.textContent = t(key); }
    bn.setAttribute("aria-label", t(key));
    document.body.classList.toggle("bn-plus-on", !bn.classList.contains("hidden"));
  }

  function playIn(el, cls) {
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
    // потом убрать класс, иначе карточки «прыгали» бы при каждом поиске и фильтре
    clearTimeout(el._inTimer);
    el._inTimer = setTimeout(function () { el.classList.remove(cls); }, 1400);
  }
  var shownView = "", shownTab = "", homeSeen = false;

  function showView(name) {
    var boot = document.getElementById("boot");
    if (boot) boot.parentNode.removeChild(boot); // страница ожила — убрать «Загрузка…»
    var html = document.documentElement, early = html.classList.contains("pre-home");   // главная уже была видна (js/head.js)
    html.classList.remove("pre-home");
    // приезд грузовика — один раз за открытие страницы; дальше главная появляется обычным коротким движением
    if (name === "home" && !homeSeen && !early) { html.classList.add("arrive"); shownView = name; }
    if (name === "home") homeSeen = true;
    if (name !== "home") html.classList.remove("arrive"); else setTimeout(function () { html.classList.remove("arrive"); }, 2600);
    if (early && name === "home") {
      shownView = name;   // второй раз не «выезжает»
      if (html.getAttribute("data-pre") === "find") setTimeout(function () { var f = document.querySelector("#lp-track-form button"); if (f) f.click(); }, 0);
    }
    ["config", "home", "biz", "login", "join", "admin", "client", "request", "shop", "cargo", "cargopub", "start"].forEach(function (v) {
      $("#view-" + v).classList.toggle("hidden", v !== name);
    });
    if (name !== shownView) {
      shownView = name;
      shownTab = "";
      if (document.querySelector("#intro.play-on")) {
        // ещё идёт заставка — блоки выедут, когда она откроется
        document.addEventListener("ula-intro-done", function () {
          if (shownView !== name) return;
          playIn($("#view-" + name), "view-in");
          if (name === "admin" && state.tab) playIn($("#tab-" + state.tab), "tab-in");
        }, { once: true });
      } else playIn($("#view-" + name), "view-in");
    }
    // уже входил на этом устройстве — в следующий раз сразу форма входа, без главной (js/home.js)
    if (name === "admin" && ULA.home) ULA.home.rememberSignedIn();
    // пришёл по приглашению помощника — подсказать, что делать
    if (name === "login" && ULA.team) $("#login-team-note").classList.toggle("hidden", !ULA.team.pendingCode());
    if (name === "login") fillLogin();
  }

  function photoUrl(path) {
    return db.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  function sortedPhotos(o) {
    return (o.order_photos || []).slice().sort(function (a, b) {
      return String(a.created_at).localeCompare(String(b.created_at));
    });
  }

  function photoUrls(o) {
    return sortedPhotos(o).map(function (p) { return photoUrl(p.storage_path); });
  }
  // Клиенты, подписанные на заказ в Telegram, получают новый статус от СЕРВЕРА: смена статуса и сообщение попадают в очередь
  // в одной транзакции, отправляет обработчик order-notify-worker (файл 53), сайт для этого не нужен.
  // Прежний вызов из браузера остался только как запасной путь для базы, где файла 53 ещё нет: при наличии очереди
  // сайт ничего не отправляет (а старая функция telegram-notify при очереди тоже ничего не отправляет — дублей нет).
  var queueProbe = null;
  function hasNotifyQueue() {
    if (!queueProbe) queueProbe = Promise.resolve(db.rpc("notify_queue_enabled")).then(function (r) { return !r.error && r.data === true; }).catch(function () { return false; });
    return queueProbe;
  }
  function tgNotify(ids) {
    var list = (ids || []).filter(function (id) {
      var o = state.orders.filter(function (x) { return x.id === id; })[0];
      return o && o.tg_subs && o.tg_subs.length;
    });
    if (!list.length || !db || state.readOnly) return;
    hasNotifyQueue().then(function (queued) {
      if (queued) return;   // очередь есть: сообщение уже поставлено сервером вместе со статусом
      return db.functions.invoke("telegram-notify", { body: { action: "order_status", ids: list } }).then(function (res) {
        var n = res && res.data && res.data.sent;
        if (n > 0) toast(t("tgc_sent", { n: n }), "ok");
      });
    }).catch(function () { /* не получилось — байер всё равно может написать вручную */ });
  }

  // маленькие копии для карточек и превью (у старых фото — само фото)
  function photoThumbs(o) {
    return sortedPhotos(o).map(function (p) { return thumbUrl(p.storage_path); });
  }

  function clientUrl(o) {
    if (!o || !o.public_token) return "";
    var base = location.origin + location.pathname.replace(/index\.html$/, "");
    return base + "?order=" + o.public_token;
  }

  // ---------- Тема: светлая / тёмная / авто ----------
  function getTheme() {
    try { var th = localStorage.getItem("cc_theme"); return th === "light" || th === "dark" ? th : "auto"; }
    catch (e) { return "auto"; }
  }

  function applyTheme(th) {
    // тема ставится в js/head.js: на странице всегда html[data-theme="light|dark"], «Авто» следит за системой
    if (window.ULA_THEME) { window.ULA_THEME.set(th); return; }
    try { localStorage.setItem("cc_theme", th); } catch (e) { /* ignore */ }
  }

  // ---------- Вход через Google ----------
  // Кнопку показываем, только если Google включён в настройках Supabase
  // Кнопка стоит сразу, по прошлому ответу Supabase: ответ идёт 1–3 секунды, и поля под кнопкой прыгали бы вниз
  async function showGoogleIfEnabled(url, key) {
    var KEY = "ula_google_on", was = "1";
    try { was = localStorage.getItem(KEY) || "1"; } catch (e) { /* ignore */ }
    if (was === "1" && !isApp()) $$("[data-oauth]").forEach(function (el) { el.classList.remove("hidden"); });
    try {
      var r = await fetch(url.replace(/\/$/, "") + "/auth/v1/settings", { headers: { apikey: key } });
      var j = await r.json();
      // в приложении iPhone Google не пускает (вход внутри приложений запрещён) — кнопку не показываем
      var on = !!(j && j.external && j.external.google) && !isApp();
      $$("[data-oauth]").forEach(function (el) { el.classList.toggle("hidden", !on); });
      try { if (j && j.external) localStorage.setItem(KEY, j.external.google ? "1" : "0"); } catch (e) { /* ignore */ }
    } catch (e) { /* нет сети — остаётся прошлый ответ */ }
  }

  // глазок «показать пароль» — у каждого поля пароля на странице (кнопки в разметке и добавленные здесь)
  var EYE_SVG = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>';
  function addPwEyes(root) {
    Array.prototype.forEach.call((root || document).querySelectorAll('input[type="password"]'), function (inp) {
      if (inp.closest(".pw-wrap")) return;
      var wrap = document.createElement("span");
      wrap.className = "pw-wrap";
      inp.parentNode.insertBefore(wrap, inp);
      wrap.appendChild(inp);
      var b = document.createElement("button");
      b.type = "button";
      b.className = "pw-eye";
      b.setAttribute("data-pw-eye", "");
      b.setAttribute("data-i18n-title", "pw_show");
      b.title = t("pw_show");
      b.setAttribute("aria-label", t("pw_show"));
      b.innerHTML = EYE_SVG;
      wrap.appendChild(b);
    });
  }
  addPwEyes();
  document.addEventListener("click", function (e) {
    var b = e.target.closest("[data-pw-eye]");
    if (!b) return;
    e.preventDefault();
    var inp = b.parentNode.querySelector("input");
    var show = inp.type === "password";
    inp.type = show ? "text" : "password";
    b.classList.toggle("on", show);
    b.setAttribute("aria-pressed", show ? "true" : "false");
    b.setAttribute("data-i18n-title", show ? "pw_hide" : "pw_show");
    b.title = t(show ? "pw_hide" : "pw_show");
    b.setAttribute("aria-label", b.title);
    inp.focus();
  });

  // «Запомнить меня»: почта последнего входа остаётся на этом устройстве и после выхода (пароль хранит браузер)
  var LOGIN_KEY = "ula_login_email";
  function rememberedEmail() { try { return localStorage.getItem(LOGIN_KEY) || ""; } catch (e) { return ""; } }
  function fillLogin() {
    var em = $("#login-email"), pw = $("#login-password"), saved = rememberedEmail();
    if (!em || em.value || !saved) return;
    em.value = saved;
    // на компьютере курсор сразу в пароль; на телефоне клавиатуру сами не открываем
    if (pw && window.matchMedia && window.matchMedia("(pointer: fine)").matches) setTimeout(function () { try { pw.focus({ preventScroll: true }); } catch (x) { /* ignore */ } }, 50);
  }
  function saveLogin(email, password) {
    var on = !$("#login-remember") || $("#login-remember").checked;
    try { if (on && email) localStorage.setItem(LOGIN_KEY, email); else localStorage.removeItem(LOGIN_KEY); } catch (e) { /* ignore */ }
    // форма не перезагружает страницу — явно предлагаем браузеру сохранить пароль (Chrome, Edge, Android)
    if (on && window.PasswordCredential && navigator.credentials && navigator.credentials.store) {
      try { navigator.credentials.store(new window.PasswordCredential({ id: email, password: password })).catch(function () {}); } catch (e) { /* ignore */ }
    }
  }

  async function signInWithGoogle(e) {
    ULA.cargoPub.markGoogle(!!(e && e.target.closest("#view-join")));
    var res = await db.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname }
    });
    if (res.error) toast(t("google_failed"), "error");
  }

  // ---------- Запуск ----------
  var APP_VERSION = "20270101j"; // та же версия, что в ?v= у файлов
  var started = false;
  document.addEventListener("DOMContentLoaded", init);

  function init() {
    if (started) return;
    started = true;
    applyI18n();
    setCurrency();
    bindCommon();

    var cfg = window.CARGO_CONFIG || {};
    var url = String(cfg.SUPABASE_URL || "").trim();
    var key = String(cfg.SUPABASE_ANON_KEY || "").trim();
    var urlOk = /^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\/?$/i.test(url);

    if (!urlOk || key.length < 20 || key.indexOf("ВСТАВЬТЕ") !== -1) {
      showView("config");
      return;
    }

    // Ссылка-приглашение помощника (?team=КОД): запоминаем код, он примется после входа
    ULA.team.captureFromUrl();

    // Страница клиента работает без библиотеки supabase.js —
    // так она открывается и на старых телефонах, и во встроенных браузерах WhatsApp / Telegram.
    var clientToken = new URLSearchParams(location.search).get("order");
    if (clientToken) {
      db = miniClient(url, key);
      mode = "client";
      ULA.client.init(clientToken);
      return;
    }

    // Общая ссылка клиента (?c=ТОКЕН): все его заказы в одном месте
    var cabToken = new URLSearchParams(location.search).get("c");
    if (cabToken) {
      db = miniClient(url, key);
      mode = "client";
      ULA.client.initCabinet(cabToken);
      return;
    }

    // Витрина байера для клиента (?shop=ТОКЕН): без входа и без библиотеки supabase.js
    var shopToken = new URLSearchParams(location.search).get("shop");
    if (shopToken) {
      db = miniClient(url, key);
      mode = "shop";
      ULA.shop.initPublic(shopToken);
      return;
    }

    // Статус заявки на обмен для клиента (?xr=НОМЕР): что происходит и сколько ждать
    var xrId = new URLSearchParams(location.search).get("xr");
    if (xrId) {
      db = miniClient(url, key);
      mode = "fx";
      ULA.exchange.initStatus(xrId);
      return;
    }

    // Обмен сом → юань для клиента байера (?fx=ТОКЕН): курс, заявка, скриншот оплаты
    var fxToken = new URLSearchParams(location.search).get("fx");
    if (fxToken) {
      db = miniClient(url, key);
      mode = "fx";
      ULA.exchange.initPage(fxToken);
      return;
    }

    // «Мои посылки» (?my=1): всё, чьи ссылки человек открывал, на одном экране — js/clienthub.js
    // Клиент с аккаунтом и так видит их после входа — открываем его кабинет
    if (new URLSearchParams(location.search).has("my")) {
      if (ULA.my.hasAccount()) { location.replace(location.pathname + "#/"); return; }
      db = miniClient(url, key);
      mode = "cargopub";
      ULA.my.init();
      return;
    }

    // Карго (файл 95): ?k=ТОКЕН — страница клиента карго, ?cargo=КОД — клиент записывается сам
    var cargoToken = new URLSearchParams(location.search).get("k"), cargoCode = new URLSearchParams(location.search).get("cargo");
    if (cargoToken || cargoCode) {
      db = miniClient(url, key);
      mode = "cargopub";
      if (cargoToken) ULA.cargoPub.initClient(cargoToken); else ULA.cargoPub.initJoin(cargoCode);
      return;
    }

    // Страница заявки для клиента (?request=ТОКЕН): тоже без библиотеки supabase.js
    var requestToken = new URLSearchParams(location.search).get("request");
    if (requestToken) {
      db = miniClient(url, key);
      mode = "request";
      ULA.requests.init(requestToken);
      return;
    }

    if (!window.supabase || !window.supabase.createClient) {
      $("#config-text").textContent = t("lib_missing");
      showView("config");
      return;
    }

    // ошибка входа, которую Supabase вернул в адресе (Google не пустил, ссылка из письма устарела…)
    var authErr = readAuthError();
    // passkey — вход по Face ID / отпечатку (бета Supabase, js/passkey.js)
    db = window.supabase.createClient(url, key, { auth: { experimental: { passkey: true } } });
    $$("[data-google]").forEach(function (b) { b.addEventListener("click", signInWithGoogle); });

    // Какая страница открыта:
    //   ?order=ТОКЕН     — страница клиента
    //   #/join           — регистрация клиента; ?as=buyer, ?as=cargo — байера и карго (js/cargoclient.js)
    //   #/join/КОД       — регистрация байера по приглашению
    //   #/login          — форма входа (без входа и без #/login гость видит главную, js/home.js)
    //   иначе            — вход и кабинет
    var token = new URLSearchParams(location.search).get("order");
    var join = location.hash.match(/^#\/join(?:\/([a-f0-9]{32}))?$/i);
    // переход «Регистрация» ↔ «Вход» перерисовываем перезагрузкой.
    // ВАЖНО: не перезагружать, когда библиотека входа сама очищает адрес после Google или ссылки из письма
    // (иначе вход через Google и «Забыли пароль» терялись и снова показывался вход).
    window.addEventListener("hashchange", function (e) {
      var wasJoin = String(e.oldURL || "").indexOf("#/join") !== -1;
      // с регистрации на вход или главную (#/login, #/) — тоже перезагрузкой: форма регистрации живёт отдельно
      if (/^#\/join/.test(location.hash) || (wasJoin && /^(#\/(login)?)?$/.test(location.hash))) location.reload();
    });
    showGoogleIfEnabled(url, key);

    if (token) {
      mode = "client";
      ULA.client.init(token);
    } else if (join) {
      mode = "join";
      initJoin(join[1] ? join[1].toLowerCase() : null);
    } else {
      mode = "admin";
      initAdmin(!!authErr).then(function () { if (authErr) setLoginError(authErr); });
    }
  }

  // ?error=…&error_description=… или #error=… в адресе после входа через Google / ссылки из письма
  function readAuthError() {
    var raw = (location.hash || "").replace(/^#/, "") + "&" + (location.search || "").replace(/^\?/, "");
    var p = new URLSearchParams(raw);
    var code = p.get("error_code") || "", err = p.get("error") || "", desc = p.get("error_description") || "";
    if (!err && !code) return "";
    history.replaceState(null, "", location.pathname);
    if (/otp_expired|expired/i.test(code + " " + desc)) return t("auth_err_expired");
    if (/exchange external code|provider/i.test(desc)) return t("auth_err_google");
    return t("auth_err_generic") + (desc ? " (" + desc.replace(/\+/g, " ").slice(0, 120) + ")" : "");
  }

  function setCurrency() { /* валюта теперь своя у каждого заказа */ }

  // Маленький «клиент» базы для страницы клиента: только вызов функций (rpc) и ссылки на фото.
  // Обычные запросы через интернет (fetch), без новых возможностей браузера.
  function miniClient(url, key) {
    var base = url.replace(/\/$/, "");
    return {
      rpc: function (name, args) {
        return fetch(base + "/rest/v1/rpc/" + name, {
          method: "POST",
          headers: { apikey: key, "Content-Type": "application/json" },
          body: JSON.stringify(args || {})
        }).then(function (r) {
          return r.text().then(function (txt) {
            var d = null;
            try { d = txt ? JSON.parse(txt) : null; } catch (e) { d = { message: txt }; }
            return r.ok ? { data: d, error: null } : { data: null, error: d || { message: "HTTP " + r.status } };
          });
        });
      },
      // как в supabase.js: functions.invoke(имя, { body }) — нужно странице заявки, чтобы сообщить байеру в Telegram
      functions: {
        invoke: function (name, opts) {
          return fetch(base + "/functions/v1/" + name, {
            method: "POST",
            headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": "application/json" },
            body: JSON.stringify((opts && opts.body) || {})
          }).then(function (r) {
            return r.json().catch(function () { return null; }).then(function (d) { return { data: d, error: r.ok ? null : { message: "HTTP " + r.status } }; });
          });
        }
      },
      storage: {
        from: function (bucket) {
          return {
            getPublicUrl: function (path) {
              return { data: { publicUrl: base + "/storage/v1/object/public/" + bucket + "/" + path } };
            },
            // загрузка файла (скриншот оплаты обмена); права проверяет база
            upload: function (path, blob, opts) {
              return fetch(base + "/storage/v1/object/" + bucket + "/" + path, {
                method: "POST",
                headers: { apikey: key, Authorization: "Bearer " + key, "Content-Type": (opts && opts.contentType) || blob.type || "application/octet-stream", "x-upsert": "false" },
                body: blob
              }).then(function (r) {
                return r.json().catch(function () { return null; }).then(function (d) { return { data: r.ok ? d : null, error: r.ok ? null : (d || { message: "HTTP " + r.status }) }; });
              });
            }
          };
        }
      }
    };
  }

  // ---------- Общие обработчики ----------
  function bindCommon() {
    // переключатель языка
    document.addEventListener("click", function (e) {
      var b = e.target.closest("[data-lang]");
      if (!b) return;
      setLang(b.getAttribute("data-lang"), onLangChange);
    });

    // закрытие окон
    document.addEventListener("click", function (e) {
      var c = e.target.closest("[data-close]");
      if (c) {
        var m = c.closest(".modal");
        if (m) requestClose(m.id);
      }
    });

    document.addEventListener("keydown", function (e) {
      if (e.key === "Tab") {
        var openM = $$(".modal.open");
        var top = openM[openM.length - 1];
        if (top && !$("#lightbox").classList.contains("open")) {
          var fs = focusables(top);
          if (fs.length) {
            var first = fs[0], last = fs[fs.length - 1], a = document.activeElement;
            if (!top.contains(a)) { e.preventDefault(); first.focus(); }
            else if (e.shiftKey && a === first) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && a === last) { e.preventDefault(); first.focus(); }
          }
        }
        return;
      }
      if (e.key === "Escape") {
        if ($("#lightbox").classList.contains("open")) { closeLightbox(); return; }
        var open = $$(".modal.open").filter(function (m) { return m.id !== "modal-onboard"; });
        if (open.length) requestClose(open[open.length - 1].id);
      } else if ($("#lightbox").classList.contains("open")) {
        if (e.key === "ArrowLeft") lbStep(-1);
        if (e.key === "ArrowRight") lbStep(1);
      }
    });

    // просмотр фото
    $("#lightbox").addEventListener("click", function (e) {
      if (e.target.closest("[data-lb-prev]")) return lbStep(-1);
      if (e.target.closest("[data-lb-next]")) return lbStep(1);
      if (e.target.closest("[data-lb-close]") || e.target.id === "lightbox") closeLightbox();
    });
    var touchX = null;
    $("#lightbox").addEventListener("touchstart", function (e) { touchX = e.changedTouches[0].clientX; }, { passive: true });
    $("#lightbox").addEventListener("touchend", function (e) {
      if (touchX === null) return;
      var dx = e.changedTouches[0].clientX - touchX;
      touchX = null;
      if (Math.abs(dx) > 50) lbStep(dx < 0 ? 1 : -1);
    }, { passive: true });
  }

  function onLangChange() {
    setCurrency();
    if (mode === "client") {
      ULA.client.render();
      return;
    }
    if (ULA.passkey) ULA.passkey.renderLogin();
    if (ULA.home) ULA.home.onLang();   // курс юаня на главной: числа и даты в формате нового языка
    if (mode === "request") {
      ULA.requests.render();
      return;
    }
    if (mode === "shop") {
      ULA.shop.renderPublic();
      return;
    }
    if (mode === "fx") {
      ULA.exchange.renderPage();
      return;
    }
    if (mode === "cargopub") {
      if (ULA.my.active()) ULA.my.render(); else ULA.cargoPub.render();
      return;
    }
    if (!$("#view-cargo").classList.contains("hidden")) {
      ULA.cargo.onLang();
      return;
    }
    applySimpleMode();
    if (!$("#view-admin").classList.contains("hidden")) {
      updateSectionMenuLabel();
      renderAll();
      renderClients();
      renderSuppliers();
      renderBuyers();
      renderWarehouse();
      if (state.tab === "business" && ULA.business) ULA.business.open();
      if (state.tab === "quote") ULA.quote.render();
      renderWsBanner();
      if ($("#modal-detail").classList.contains("open")) renderDetail();
      if ($("#modal-status").classList.contains("open")) renderStatusList();
      if ($("#modal-order").classList.contains("open")) {
        fillStatusSelect($("#f-status").value);
        fillCurrencySelect($("#f-purchase_currency"), $("#f-purchase_currency").value, PURCHASE_CURRENCIES);
        fillCurrencySelect($("#f-client_currency"), $("#f-client_currency").value);
        fillCurrencySelect($("#f-delivery_currency"), $("#f-delivery_currency").value, deliveryCurrencies($("#f-client_currency").value));
        $("#order-form-title").textContent = t(form.editing ? "edit_order" : "new_order");
        updateCalc();
      }
    }
  }

  // ---------- Окна ----------
  function updateScrollLock() {
    var any = $$(".modal.open").length > 0 || $("#lightbox").classList.contains("open");
    document.body.classList.toggle("no-scroll", any);
  }

  // Фокус в окнах: при открытии уходит внутрь окна, Tab не выходит за окно, при закрытии возвращается на кнопку, открывшую его
  var modalOpeners = {};
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
  function focusables(m) {
    return $$(FOCUSABLE, m).filter(function (e) { return e.offsetParent !== null && !e.closest("[data-close].modal-backdrop"); });
  }
  function openModal(id) {
    var m = $("#" + id);
    var ae = document.activeElement;
    if (!m.classList.contains("open") && ae && ae !== document.body && !m.contains(ae)) modalOpeners[id] = ae;
    clearTimeout(m._bye); m.classList.remove("closing");
    m.classList.add("open");
    m.setAttribute("aria-hidden", "false");
    armBack();
    var sheet = m.querySelector(".modal-sheet") || m;
    sheet.setAttribute("role", "dialog");
    sheet.setAttribute("aria-modal", "true");
    var head = sheet.querySelector("h1, h2, h3");
    if (head && !sheet.getAttribute("aria-label")) { if (!head.id) head.id = id + "-title"; sheet.setAttribute("aria-labelledby", head.id); }
    updateScrollLock();
    setTimeout(function () {
      if (!m.classList.contains("open") || m.contains(document.activeElement)) return;
      // первым получает фокус поле ввода, а не кнопка закрытия или быстрые шаблоны (data-skip-autofocus)
      var f = focusables(m).filter(function (e) { return !e.hasAttribute("data-close") && !e.readOnly && !e.closest("[data-skip-autofocus]"); })[0] || focusables(m)[0];
      // кнопка, а не поле: фокус на само окно — иначе первая кнопка (например, «Внешний вид» в настройках)
      // открывается обведённой рамкой, как будто выбрана
      if (!f || !/^(INPUT|TEXTAREA|SELECT)$/.test(f.tagName)) { sheet.setAttribute("tabindex", "-1"); f = sheet; }
      try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }, 30);
  }

  function closeModal(id) {
    var m = $("#" + id);
    // окно уезжает, а не пропадает; нажатия уже проходят сквозь него
    if (m.classList.contains("open") && !ULA.motion.still()) {
      clearTimeout(m._bye); m.classList.add("closing");
      m._bye = setTimeout(function () { m.classList.remove("closing"); }, 200);
    }
    m.classList.remove("open");
    m.setAttribute("aria-hidden", "true");
    if (id === "modal-detail") state.detailId = null;
    $$("[data-jv-typed]", m).forEach(function (e) { e.removeAttribute("data-jv-typed"); });   // пометка помощника «здесь вписано своё» (js/jarvis.js)
    if (id === "modal-order") releasePending();
    updateScrollLock();
    var back = modalOpeners[id];
    delete modalOpeners[id];
    if (back && document.body.contains(back) && back.offsetParent !== null && !$$(".modal.open").length) {
      try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function openLightbox(urls, i) {
    if (!urls.length) return;
    lb.urls = urls;
    lb.i = Math.max(0, Math.min(i, urls.length - 1));
    lbShow();
    $("#lightbox").classList.add("open");
    $("#lightbox").setAttribute("aria-hidden", "false");
    armBack();
    updateScrollLock();
  }

  function closeLightbox() {
    $("#lightbox").classList.remove("open");
    $("#lightbox").setAttribute("aria-hidden", "true");
    $("#lb-img").removeAttribute("src");
    updateScrollLock();
  }

  function lbShow() {
    $("#lb-img").src = lb.urls[lb.i];
    $("#lb-count").textContent = lb.urls.length > 1 ? (lb.i + 1) + " / " + lb.urls.length : "";
    $$(".lb-nav").forEach(function (b) { b.style.display = lb.urls.length > 1 ? "" : "none"; });
  }

  function lbStep(d) {
    if (lb.urls.length < 2) return;
    lb.i = (lb.i + d + lb.urls.length) % lb.urls.length;
    lbShow();
  }

  // =====================================================
  //  АДМИНКА
  // =====================================================
  var adminBound = false;
  var adminEntryUserId = "";
  var adminEntryPromise = null;

  // Google сообщает о входе отдельным событием; объединяем его с обычной проверкой сессии.
  function enterAdminOnce(user) {
    if (!user || !user.id) return Promise.resolve();
    if (adminEntryUserId === user.id) return adminEntryPromise || Promise.resolve();
    adminEntryUserId = user.id;
    var promise = enterAdmin(user);
    adminEntryPromise = promise;
    function clearEntry() {
      if (adminEntryUserId === user.id && adminEntryPromise === promise) adminEntryPromise = null;
    }
    promise.then(clearEntry, clearEntry);
    return promise;
  }

  // loginFirst — показать форму входа, а не главную (например, нужно показать ошибку входа)
  async function initAdmin(loginFirst) {
    bindAdminUI();
    var recovering = false;
    // Перешли по ссылке «забыли пароль» из письма: сначала новый пароль, потом вход
    async function recover(session) {
      if (recovering) return;
      recovering = true;
      showView("login");
      await ULA.recovery.newPassword();
      recovering = false;
      await enterAdminOnce(session.user);
    }
    db.auth.onAuthStateChange(function (event, session) {
      if (event === "SIGNED_OUT" && mode === "admin") {
        if (ULA.inbox) ULA.inbox.clear();
        adminEntryUserId = "";
        adminEntryPromise = null;
        state.orders = [];
        ULA.my.signedOut();
        showView("login");
      } else if (event === "PASSWORD_RECOVERY" && session) {
        // Сначала покажем форму нового пароля, а код MFA спросим при сохранении.
        recover(session);
      } else if (event === "SIGNED_IN" && session && session.user && mode === "admin") {
        if (ULA.recovery.isRecoveryLink()) {
          // Ссылка восстановления — не обычный вход в кабинет.
          recover(session);
        } else {
          // Откладываем запросы к базе, чтобы не блокировать обработчик Supabase Auth.
          setTimeout(function () {
            enterAdminOnce(session.user).catch(function (err) { console.error("Не удалось открыть кабинет после входа", err); });
          }, 0);
        }
      }
    });
    var res = await db.auth.getSession();
    var session = res && res.data && res.data.session;
    if (session && ULA.recovery.isRecoveryLink()) recover(session);
    else if (session && !recovering) await enterAdminOnce(session.user);
    else if (!session) {
      ULA.my.signedOut();
      // гость: главная страница (что это и для кого) или сразу вход — решает js/home.js
      if (!loginFirst && ULA.home && ULA.home.showGuest()) return;
      showView("login"); ULA.passkey.onLoginView(); ULA.signup.onLogin();
    }
  }

  // После входа: узнаём роль (админ / байер) и кабинет пользователя
  async function enterAdmin(user) {
    // включён вход с кодом — сначала просим код (без него базе нельзя доверять, что это тот же человек)
    if (!(await ULA.mfa.gate())) { showView("login"); return; }
    var PROFILE = "role, full_name, phone, is_active", clientAsk = ULA.my.whoami();   // клиент? (файл 96) — спрашиваем одновременно
    var prof = await db.from("profiles").select(PROFILE).eq("user_id", user.id).maybeSingle();
    var p = prof.data;

    // Профиля нет (кабинет при регистрации не создался) — создаём сейчас.
    // Регистрация свободная: любой вошедший получает свой кабинет байера.
    var meta = user.user_metadata || {};
    // Клиент: ни профиля байера, ни рабочего кабинета — сразу его посылки
    var client = await clientAsk;
    if (!client && !prof.error && !p && meta.account_type === "client") client = await ULA.my.open();
    if (client && !client.error && ULA.team.pendingCode()) {   // клиента позвали в команду байера
      await ULA.my.leave();
      prof = await db.from("profiles").select(PROFILE).eq("user_id", user.id).maybeSingle();
      p = prof.data;
      client = null;
    }
    if (client && client.error && !p) {   // нет связи: кабинет байера вместо кабинета клиента не создаём
      showView("login");
      setLoginError(t("cg_e_net"));
      return;
    }
    if (client && !client.error) {
      state.me = { id: user.id, email: user.email, role: "client", name: client.name || "" };
      setLoginError("");
      await ULA.my.enter(client);
      if (ULA.cabinets.wanted()) ULA.my.toWork("cargo");   // регистрировался как карго, а почта — клиента
      return;
    }
    if (!client) ULA.my.signedOut();   // в этот браузер вошёл байер или карго — отметка прошлого клиента не нужна
    if (!prof.error && !p) {
      var name = meta.full_name || meta.name || null;
      var cl = meta.invite_code
        ? await db.rpc("claim_invite", { p_code: meta.invite_code, p_full_name: name, p_ws_name: meta.workspace_name || null, p_phone: meta.phone || null })
        : { error: true };
      if (cl.error) {
        cl = await db.rpc("register_me", { p_full_name: name, p_ws_name: meta.workspace_name || null, p_phone: meta.phone || null });
      }
      if (!cl.error) {
        prof = await db.from("profiles").select(PROFILE).eq("user_id", user.id).maybeSingle();
        p = prof.data;
      }
    }

    if (prof.error || !p || !p.is_active) {
      await db.auth.signOut();
      showView("login");
      setLoginError(t(p && !p.is_active ? "account_blocked" : "no_access"));
      return;
    }

    // Пришёл по приглашению помощника — вступаем в команду до выбора кабинета
    var teamMsg = "";
    if (p.role === "buyer") {
      var tj = await ULA.team.acceptPending();
      if (tj === "ok") teamMsg = "tm_joined";
      else if (tj !== "none") teamMsg = tj;
    }

    // кабинет карго (файл 95) — своё приложение, остальной сайт ему не нужен. Спрашиваем одновременно с кабинетами, чтобы вход не стал дольше
    var cargoAsk = ULA.cargoPub.whoami(user).catch(function () { return null; });
    var memSel = "role, created_at, deactivated_at, workspace:workspaces(kind, " + WS_FIELDS + ")";
    var mem = await db.from("workspace_members").select(memSel).eq("user_id", user.id).order("created_at");
    if (mem.error) {   // база без файла 67: колонки deactivated_at ещё нет
      mem = await db.from("workspace_members").select("role, created_at, workspace:workspaces(" + WS_FIELDS + ")").eq("user_id", user.id).order("created_at");
    }
    var cargoMe = await cargoAsk;
    var allRows = mem.data || [];
    // отключённый сотрудник (файл 67): строка участия осталась для истории, но кабинета у него больше нет.
    // Кабинет карго — отдельное приложение, среди кабинетов байера его нет (файл 100: на одной почте могут быть оба)
    var memRows = allRows.filter(function (m) { return !m.deactivated_at && m.workspace && m.workspace.kind !== "cargo"; });
    if (ULA.cabinets.choose({ user: user.id, buyer: memRows.length || p.role === "admin", cargo: cargoMe }) === "cargo") {
      state.me = { id: user.id, email: user.email, role: p.role, name: p.full_name || "" };
      if (ULA.home) ULA.home.rememberSignedIn();
      await ULA.cargo.start(cargoMe);
      if (teamMsg) toast(t(teamMsg), teamMsg === "tm_joined" ? "ok" : "error");
      return;
    }
    var revoked = !memRows.length && allRows.some(function (m) { return !!m.deactivated_at; });
    var memRow = memRows.filter(function (m) { return m.role === "staff"; })[0] || memRows[0] || null;
    var myWs = memRow ? memRow.workspace : null;
    state.myRole = memRow ? memRow.role : null;
    state.ownRole = state.myRole;   // роль в своём кабинете; в режиме правки чужого myRole временно «owner»
    document.body.classList.toggle("is-staff", state.myRole === "staff");

    // файл 69: сотрудник без права «все заказы» не видит кабинет напрямую — работает только в разделе «Команда»
    var limitedWs = null;
    if (!myWs && p.role !== "admin" && !revoked) {
      var tw = await db.rpc("my_team_workspaces");
      limitedWs = !tw.error && (tw.data || []).filter(function (w) { return !w.full; })[0] || null;
      if (limitedWs) { myWs = { id: limitedWs.id, name: limitedWs.name, order_prefix: limitedWs.order_prefix }; state.myRole = "staff"; state.ownRole = "staff"; }
    }
    state.limited = !!limitedWs;
    document.body.classList.toggle("is-limited", state.limited);
    if (state.limited) document.body.classList.add("is-staff");

    // у байера обязательно должен быть кабинет; админ может работать и без своего
    if (!myWs && p.role !== "admin") {
      await db.auth.signOut();
      showView("login");
      setLoginError(t(revoked ? "tw_access_revoked" : "no_access"));
      return;
    }

    state.me = { id: user.id, email: user.email, role: p.role, name: p.full_name || "", phone: p.phone || "",
      // вход через Google без пароля: текущего пароля нет, проверять нечего
      hasPassword: ((user.app_metadata && user.app_metadata.providers) || ["email"]).indexOf("email") !== -1 };
    state.myWs = myWs;
    if (ULA.guest) ULA.guest.afterEnter(user).catch(function (e) { console.warn("guest", e); });   // файл 94
    document.body.classList.toggle("is-admin", p.role === "admin");
    setLoginError("");
    showView("admin");

    ULA.support.startPolling();
    ULA.mfa.refresh();   // для администратора: напоминание «включите вход с кодом»
    if (state.limited) await openLimited(myWs);
    else if (myWs) await openWorkspace(myWs);
    else switchTab("buyers");
    // ссылка из Telegram «Ответить: …#/support» — сразу открыть поддержку
    if (location.hash === "#/support") {
      history.replaceState(null, "", location.pathname + location.search);
      if (p.role === "admin") switchTab("support"); else ULA.support.open(null, null);
    }
    // ссылка из Telegram «Ошибка на сайте … #/buyers» — открыть раздел «Байеры» со списком ошибок
    if (location.hash === "#/buyers" && p.role === "admin") {
      history.replaceState(null, "", location.pathname + location.search);
      switchTab("buyers");
    }

    if (teamMsg) toast(t(teamMsg), teamMsg === "tm_joined" ? "ok" : "error");

    // нет телефона (например, вход через Google) — попросить указать
    // и нет данных компании (адрес склада) — тоже обязательно заполнить
    var canCargo = (state.ownRole === "owner" || p.role === "admin") && !user.is_anonymous, wantCargo = canCargo && ULA.cabinets.wanted();
    ULA.cabinets.menu(canCargo);
    if (wantCargo) ULA.cabinets.offer();   // пришёл открыть карго на этой же почте — остальное подождёт
    else if (p.role === "buyer" && needsOnboard()) openOnboard();

    // новому байеру один раз показываем обучение по шагам (сотруднику только со своими заказами — нет: там другие разделы)
    if (!state.limited && !wantCargo) ULA.tour.maybeStart();
    // устройство — для поддержки; окно «уведомления и местоположение» — после обучения
    if (ULA.device) ULA.device.afterLogin();
    if (!state.limited) warmFactoryMap();
  }

  // «Карта фабрик» — отдельная страница (factory-map/). Пока сайт свободен, её файлы (≈0,6 МБ) заранее кладём в память
  // телефона (sw.js хранит всё с ?v=), — тогда карта открывается сразу. Один раз на версию; при экономии трафика — нет.
  // Данные карты (фабрики) сюда не попадают: их страница карты берёт из базы при открытии.
  function warmFactoryMap() {
    var c = navigator.connection;
    if (c && (c.saveData || /2g/.test(c.effectiveType || ""))) return;
    try { if (localStorage.getItem("ula_fmap_warm") === APP_VERSION) return; } catch (e) { /* ignore */ }
    var run = function () {
      var base = new URL("factory-map/", location.href);
      fetch(base.href, { cache: "no-cache" }).then(function (r) { return r.ok ? r.text() : ""; }).then(function (html) {
        var urls = [], m, re = /(?:src|href)="([^"]+\?v=[^"]+)"/g;
        while ((m = re.exec(html))) urls.push(new URL(m[1], base).href);
        if (!urls.length) return;
        return Promise.all(urls.map(function (u) {
          return fetch(u).then(function (r) { if (!r.ok) throw new Error(u); return r.arrayBuffer(); });
        })).then(function () {
          try { localStorage.setItem("ula_fmap_warm", APP_VERSION); } catch (e) { /* ignore */ }
        });
      }).catch(function () { /* нет сети — карта просто загрузится при открытии */ });
    };
    setTimeout(function () {
      if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 8000 }); else run();
    }, 3000);
  }

  // ---------- Завершение регистрации: телефон обязателен ----------
  function needsOnboard() {
    return !state.me.phone || (state.myRole === "owner" && state.myWs && !state.myWs.warehouse_address);
  }

  function openOnboard() {
    var ownWs = state.myRole === "owner" && !!state.myWs;
    $("#o-phone").value = state.me.phone || "";
    $("#o-phone-field").classList.toggle("hidden", !!state.me.phone);
    $("#onboard-form .to-client").classList.toggle("hidden", !ownWs || state.me.role !== "buyer" || (ULA.guest && ULA.guest.on()));
    $("#o-ws").closest(".field").classList.toggle("hidden", !ownWs);
    $("#o-address").closest(".field").classList.toggle("hidden", !ownWs);
    $("#o-contacts").closest(".field").classList.toggle("hidden", !ownWs);
    $("#o-ws").value = state.myWs ? state.myWs.name : "";
    $("#o-address").value = (state.myWs && state.myWs.warehouse_address) || "";
    $("#o-contacts").value = (state.myWs && state.myWs.warehouse_contacts) || "";
    setFormError("#onboard-error", "");
    openModal("modal-onboard");
    (state.me.phone && ownWs ? $("#o-ws") : $("#o-phone")).focus();
  }

  async function saveOnboard(e) {
    e.preventDefault();
    var phone = cleanPhone($("#o-phone").value);
    if (!/^\+?\d{9,15}$/.test(phone)) { setFormError("#onboard-error", t("e_phone")); $("#o-phone").focus(); return; }
    var ownWs = state.myRole === "owner" && !!state.myWs;
    var wsName = $("#o-ws").value.trim();
    var address = $("#o-address").value.trim();
    if (ownWs && !wsName) { setFormError("#onboard-error", t("e_ws_name")); $("#o-ws").focus(); return; }
    if (ownWs && !address) { setFormError("#onboard-error", t("e_ob_addr")); $("#o-address").focus(); return; }
    var btn = $("#onboard-save");
    btn.disabled = true;
    try {
      var res = await db.from("profiles").update({ phone: phone }).eq("user_id", state.me.id);
      if (res.error) throw res.error;
      state.me.phone = phone;
      if (ownWs) {
        var w = await db.from("workspaces").update({
          name: wsName, warehouse_address: address, warehouse_contacts: $("#o-contacts").value.trim() || null
        }).eq("id", state.myWs.id).select(WS_FIELDS).single();
        if (w.error) throw w.error;
        state.myWs = w.data;
        if (state.ws && state.ws.id === w.data.id) { state.ws = w.data; renderWsBanner(); renderWarehouse(); }
      }
      closeModal("modal-onboard");
      toast(t("s_saved"), "ok");
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  }

  function setFormError(sel, msg) {
    var el = $(sel);
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
  }

  var WS_FIELDS = "id, name, order_prefix, warehouse_address, warehouse_contacts, logo_path, fx_on, fx_tiers, fx_note, fx_updated_at, fx_eta, " +
    "default_purchase_currency, default_client_currency, default_delivery_currency, default_delivery_tariff, custom_rates, request_token, profit_goals";

  // Открыть кабинет. Свой — можно менять. Чужой (только админ) — смотреть, а в режиме правки — менять как владелец.
  async function openWorkspace(ws) {
    state.ws = ws;
    var mine = !!(state.myWs && state.myWs.id === ws.id);
    state.adminEdit = await ULA.adminEdit.check(ws, mine);   // до какого времени включена правка (файл 48)
    state.readOnly = !mine && !state.adminEdit;
    state.myRole = state.adminEdit ? "owner" : state.ownRole;
    document.body.classList.toggle("readonly", state.readOnly);
    state.orders = [];
    state.clients = [];
    state.q = ""; state.status = "all"; state.from = ""; state.to = ""; state.limit = PAGE_SIZE; state.hintFilter = null;
    $("#search").value = ""; $("#date-from").value = ""; $("#date-to").value = "";
    renderWsBanner();
    renderWarehouse();
    if (ULA.chat) ULA.chat.prime(ws);   // «Чаты» в меню сразу (как было в прошлый раз), база уточнит
    switchTab("home");
    if (ULA.fx && ULA.fx.load) ULA.fx.load(false).catch(function () { /* курс на сегодня — для новых заказов */ });
    await Promise.all([loadOrders(), loadSuppliers(), loadCountry(ws)]);
    ULA.board.load();           // новости и курс ULA на главной
    if (ULA.plans) ULA.plans.load(ws);   // тариф и счётчик заказов месяца (файл 87)
    ULA.exchange.loadCount();   // значок новых заявок на обмен в меню
    if (ULA.daily) { await Promise.all([ULA.daily.loadPrefs(), ULA.daily.loadModules()]); ULA.daily.resetToday(); }   // файл 55: режим из профиля, модули кабинета
    decideSimple();
    applySimpleMode();
    if (ULA.daily) { ULA.daily.applyModules(); ULA.daily.render(); }
    if (ULA.notifyq) ULA.notifyq.refresh();   // ошибки уведомлений клиентам — строкой в «Сегодня» (только владелец, файл 57)
    if (ULA.tracking) ULA.tracking.loadDefaults();   // обычный срок доставки кабинета (файл 65)
    ULA.shipments.load(true).then(applyOptionalTabs);   // названия партий для меток на карточках заказов; показать «Партии», если они есть
    ULA.live.watch(ws.id);      // новое в кабинете появляется само (файл 49)
    if (ULA.teamwork) ULA.teamwork.start(ws);   // раздел «Команда»: задачи и уведомления (файлы 67–68)
    if (ULA.chat) ULA.chat.start(ws).then(function (changed) { if (changed) switchTab(state.tab); });   // «Чаты» (файл 93): меню и нижняя панель
  }

  // Сотрудник только со своими заказами (файл 69): заказы, клиенты и деньги кабинета ему закрыты базой,
  // поэтому из кабинета загружается только раздел «Команда» (задачи, свои заказы, уведомления).
  async function openLimited(ws) {
    state.ws = ws;
    state.readOnly = false; state.adminEdit = null;
    state.orders = []; state.clients = [];
    document.body.classList.remove("readonly");
    renderWsBanner();
    if (ULA.teamwork) await ULA.teamwork.start(ws);
    if (ULA.chat) await ULA.chat.start(ws);   // «Чаты» есть и у сотрудника только со своими заказами
    switchTab("team");
  }

  // Валюта клиента по умолчанию в базе — сом. Новому кабинету из другой страны ставим местную валюту,
  // пока в нём нет заказов (у кого уже есть заказы — ничего не меняем).
  var COUNTRY_CUR = { KZ: "KZT", UZ: "UZS", TJ: "TJS", RU: "RUB", CN: "CNY", TR: "TRY", AE: "AED", AZ: "AZN", GE: "GEL", AM: "AMD", BY: "BYN", MN: "MNT" };
  async function localCurrency(ws, country) {
    var cur = COUNTRY_CUR[country];
    if (!cur || ws.default_client_currency !== "KGS") return;
    try {
      var n = await db.from("orders").select("id", { count: "exact", head: true }).eq("workspace_id", ws.id);
      if (n.error || n.count) return;
      var r = await db.from("workspaces").update({ default_client_currency: cur }).eq("id", ws.id);
      if (!r.error) ws.default_client_currency = cur;
    } catch (e) { /* не важно */ }
  }

  // страна кабинета; если не указана, свой кабинет берёт её из анкеты регистрации или по коду телефона
  async function loadCountry(ws) {
    try {
      var r = await db.from("workspaces").select("country").eq("id", ws.id).maybeSingle();
      state.countryOk = !r.error;
      if (r.error || !r.data) return;
      ws.country = r.data.country || null;
      if (ws.country || state.readOnly || state.myRole !== "owner") return;
      var u = (await db.auth.getUser()).data.user, meta = (u && u.user_metadata) || {};
      var guess = COUNTRIES.indexOf(String(meta.country || "").toUpperCase()) !== -1 ? String(meta.country).toUpperCase() : countryByPhone(state.me && state.me.phone);
      if (guess && !(await db.from("workspaces").update({ country: guess }).eq("id", ws.id)).error) {
        ws.country = guess;
        await localCurrency(ws, guess);
      }
    } catch (e) { /* не важно: без страны сайт работает */ }
  }

  function renderWsBanner() {
    var on = !!((state.readOnly || state.adminEdit) && state.ws);
    $("#ws-banner").classList.toggle("hidden", !on);
    // назад: в свой кабинет, а у админа без своего кабинета — к списку байеров
    $("#ws-back").classList.toggle("hidden", !state.myWs && !(state.me && state.me.role === "admin"));
    $("#ws-back").textContent = t(state.myWs ? "back_to_mine" : "nav_buyers");
    if (on) $("#ws-banner-text").textContent = t("readonly_banner", { n: state.ws.name });
    ULA.adminEdit.banner();
  }

  function setLoginError(msg) {
    var el = $("#login-error");
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
  }

  function bindAdminUI() {
    if (adminBound) return;
    adminBound = true;

    // вход
    $("#login-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      var btn = $("#login-btn");
      btn.disabled = true;
      btn.textContent = t("logging_in");
      setLoginError("");
      try {
        var cTok = await ULA.captcha.get("cf-login");
        var res = await db.auth.signInWithPassword({
          email: $("#login-email").value.trim(),
          password: $("#login-password").value,
          options: cTok ? { captchaToken: cTok } : undefined
        });
        if (res.error && /not.confirmed/i.test((res.error.code || "") + " " + res.error.message)) ULA.signup.unconfirmed($("#login-email").value.trim(), function (u) { return enterAdminOnce(u); });
        else if (res.error) setLoginError(/captcha/i.test(res.error.message || "") ? t("captcha_err") : t("login_error"));
        else { saveLogin($("#login-email").value.trim(), $("#login-password").value); await enterAdminOnce(res.data.user); }
      } catch (err) {
        console.error(err);
        setLoginError(/captcha/i.test(String(err && err.message)) ? t("captcha_err") : t("error_generic"));
      } finally {
        btn.disabled = false;
        btn.textContent = t("login_btn");
      }
    });

    $("#logout-btn").addEventListener("click", async function () {
      if (ULA.guest && !ULA.guest.beforeLogout()) return;   // гость: после выхода кабинет не открыть
      closeSectionMenu();
      if (ULA.memory) ULA.memory.clear();   // подсказки полей этого человека не остаются следующему
      await db.auth.signOut();
      state.orders = [];
      state.clients = [];
      ULA.support.stopPolling();
      ULA.live.watch(null);
      if (ULA.teamwork) ULA.teamwork.stop();
      state.me = null; state.myWs = null; state.ws = null;
      document.body.classList.remove("is-admin", "readonly", "is-limited", "is-guest");
      state.limited = false;
      switchTab("orders");
      $("#login-password").value = "";
      showView("login");
      ULA.passkey.onLoginView();   // Face ID на экране входа предлагается сам
    });

    // склад
    // Копируем адрес вместе с контактами — сразу готово для отправки клиенту
    $("#wh-copy").addEventListener("click", async function () {
      var w = state.ws || {};
      var text = [w.warehouse_address, w.warehouse_contacts].filter(Boolean).join("\n");
      var ok = text ? await copyText(text) : false;
      toast(ok ? t("copied") : t("error_generic"), ok ? "ok" : "error");
    });
    // 💡 помощник: свернуть / развернуть, кнопки в подсказках
    // значки у разделов меню (группы «Главное», «Деньги», «Инструменты» всегда раскрыты)
    $$(".section-menu .tab-ico[data-ico]").forEach(function (i) { i.innerHTML = ULA.icon(i.getAttribute("data-ico"), 19); });
    $$("#bottom-nav .bn-ico[data-ico]").forEach(function (i) { i.innerHTML = ULA.icon(i.getAttribute("data-ico"), 24); });
    $$("#tab-home .ha-ico[data-ico]").forEach(function (i) { i.innerHTML = ULA.icon(i.getAttribute("data-ico"), 22); });

    // Главная: «Новый заказ» и «Ссылка для заявок» — те же кнопки, что на странице заказов; плитки и «Все заказы» открывают разделы
    $("#home-new").addEventListener("click", function () { openOrderForm(null); });
    $("#home-link").addEventListener("click", function () { $("#req-link-btn").click(); });
    $("#tab-home").addEventListener("click", function (e) {
      var g = e.target.closest("[data-go-tab]");
      if (g) switchTab(g.getAttribute("data-go-tab"));
    });

    // склад: на телефоне свёрнут в одну строку, нажатие на заголовок раскрывает контакты
    $("#wh-title").addEventListener("click", function () { $("#tab-home .warehouse").classList.toggle("open"); });
    $("#as-toggle").addEventListener("click", function () {
      var box = $("#assistant");
      var collapsed = !box.classList.contains("collapsed");
      box.classList.toggle("collapsed", collapsed);
      $("#as-toggle").setAttribute("aria-expanded", String(!collapsed));
      try { localStorage.setItem("cc_as_collapsed", collapsed ? "1" : ""); } catch (e) { /* ignore */ }
    });
    try {
      var asc = localStorage.getItem("cc_as_collapsed");
      if (asc === null || asc === "1") { $("#assistant").classList.add("collapsed"); $("#as-toggle").setAttribute("aria-expanded", "false"); }
    } catch (e) { /* ignore */ }
    $("#as-list").addEventListener("click", onHintClick);
    $("#hint-filter-clear").addEventListener("click", function () { setHintFilter(null); });

    // 🤖 ИИ-помощник (только админ)
    $("#ai-form").addEventListener("submit", function (e) { e.preventDefault(); askAi($("#ai-input").value); });
    $("#ai-input").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); askAi($("#ai-input").value); }
    });
    $("#ai-examples").addEventListener("click", function (e) {
      var b = e.target.closest("[data-ai-ex]");
      if (b) askAi(t(b.getAttribute("data-ai-ex")));
    });

    // 💱 раздел «Курс» — js/fx.js
    ULA.fx.bind();
    ULA.quote.bind();
    ULA.shipments.bind();
    ULA.requests.bind();
    ULA.team.bind();
    if (ULA.teamwork) { ULA.teamwork.bind(); ULA.teamtasks.bind(); if (ULA.teamorders) ULA.teamorders.bind(); if (ULA.teamops) ULA.teamops.bind(); if (ULA.teamreports) ULA.teamreports.bind(); }
    ULA.debts.bind();
    ULA.report.bind();
    ULA.analytics.bind();
    ULA.business.bind();
    ULA.inbox.bind();
    ULA.bulk.bind();
    ULA.onboarding.bind();
    ULA.tgws.bind();
    ULA.mfa.bind();
    ULA.passkey.bind();
    ULA.recovery.bind();
    ULA.tour.bind();
    ULA.shop.bind();
    ULA.broadcast.bind();
    ULA.tools.bind();
    ULA.expenses.bind();
    ULA.exchange.bind();
    ULA.board.bind();
    if (ULA.buyercard) ULA.buyercard.bind();
    ULA.importer.bind();
    $("#vol-menu").addEventListener("click", closeSectionMenu);
    $("#import-menu").addEventListener("click", closeSectionMenu);
    // пустой кабинет: кнопка «Загрузить из Excel» прямо в подсказке
    $("#empty").addEventListener("click", function (e) { if (e.target.closest("[data-import-open]")) ULA.importer.open(); });
    $("#refresh-menu-btn").addEventListener("click", function () { closeSectionMenu(); $("#refresh-btn").click(); });
    $("#simple-btn").addEventListener("click", function (e) {
      e.stopPropagation();   // меню не закрываем: пусть сразу видно, что появилось
      setSimple(!isSimple());
      toast(t(isSimple() ? "sm_on" : "sm_off"), "ok");
    });
    $("#s-simple").addEventListener("change", function (e) { setSimple(e.target.checked); });
    bindInstall();
    // видео-инструкция: ссылка из config.js (VIDEO_URL); нет ссылки — нет пункта
    var video = safeUrl((window.CARGO_CONFIG || {}).VIDEO_URL || "");
    if (video) { $("#video-btn").href = video; $("#video-btn").classList.remove("hidden"); }
    $("#video-btn").addEventListener("click", closeSectionMenu);

    // ↻ обновить данные открытой вкладки
    $("#refresh-btn").addEventListener("click", refreshData);

    // 💬 техподдержка — js/support.js
    ULA.support.bind();
    ULA.notify.bind();

    // ⚙️ настройки; «Изменить» у склада открывает их сразу на разделе склада
    $("#settings-btn").addEventListener("click", function () { closeSectionMenu(); openSettings(); });
    $("#wh-edit").addEventListener("click", function () { openSettings("s-warehouse"); });
    $("#logo-pick").addEventListener("click", function () { $("#logo-file").click(); });
    $("#logo-file").addEventListener("change", function () { uploadLogo(this.files && this.files[0]); });
    $("#logo-remove").addEventListener("click", async function () {
      setLogoError("");
      try { await setLogo(null); toast(t("s_saved"), "ok"); } catch (err) { console.error(err); setLogoError(t("error_generic")); }
    });
    $(".warehouse").addEventListener("click", function (e) {
      if (e.target.closest("[data-act='wh-add']")) openSettings("s-warehouse");
    });
    // тема и язык меняются сразу, без кнопки «Сохранить»
    $("#settings-form").addEventListener("change", function (e) {
      if (e.target.name === "theme") applyTheme(e.target.value);
      if (e.target.name === "s-lang") setLang(e.target.value, onLangChange);
    });
    $("#onboard-form").addEventListener("submit", saveOnboard);
    $("[data-to-client]").addEventListener("click", function () { ULA.my.fromWork(this); });
    $("[data-onboard-logout]").addEventListener("click", function () { $("#logout-btn").click(); closeModal("modal-onboard"); });
    $("#settings-form").addEventListener("submit", saveSettings);
    ["shipments", "suppliers"].forEach(function (k) {
      $("#s-show-" + k).addEventListener("change", function (e) {
        try { localStorage.setItem("ula_show_" + k, e.target.checked ? "1" : "0"); } catch (err) { /* без хранилища — не страшно */ }
        applyOptionalTabs();
        refreshMenuGroups();
        if (!e.target.checked && state.tab === k) switchTab("orders");
      });
    });
    // «Забыли текущий пароль?» в настройках: письмо со ссылкой уходит на вашу почту
    $("#p-forgot").addEventListener("click", async function (e) {
      e.preventDefault();
      if (!state.me || !state.me.email) return;
      try {
        var fTok = await ULA.captcha.get("cf-settings");
        var fr = await db.auth.resetPasswordForEmail(state.me.email, { redirectTo: location.origin + location.pathname, captchaToken: fTok || undefined });
        if (fr.error && /rate|seconds|limit/i.test(fr.error.message || "")) { toast(t("reset_wait"), "error"); return; }
        if (fr.error) { console.warn("reset", fr.error.message); toast(t(/captcha/i.test(fr.error.message || "") ? "captcha_err" : "error_generic"), "error"); return; }
        toast(t("reset_sent", { e: state.me.email }), "ok");
      } catch (err) {
        console.error(err);
        toast(t("error_generic"), "error");
      }
    });
    $("#r-back").addEventListener("click", function () { switchTab("analytics"); });
    // в настройках: валюта клиента изменилась — обновить список валют доставки
    $("#s-def-client").addEventListener("change", function () {
      var dSel = $("#s-def-delivery");
      var list = deliveryCurrencies($("#s-def-client").value);
      fillCurrencySelect(dSel, list.indexOf(dSel.value) !== -1 ? dSel.value : "USD", list);
    });
    $("#s-prefix").addEventListener("input", function (e) {
      var v = e.target.value.toUpperCase().replace(/[^A-Z]/g, "");
      if (v !== e.target.value) e.target.value = v;
    });

    // админ: вернуться из чужого кабинета в свой
    $("#ws-back").addEventListener("click", function () {
      if (state.myWs) { openWorkspace(state.myWs); return; }
      switchTab("buyers");
    });
    ULA.adminEdit.bind();   // режим правки чужого кабинета и журнал

    // админ: приглашения и кабинеты
    $("#invite-create").addEventListener("click", createInvite);
    $("#invite-copy").addEventListener("click", async function () {
      var ok = await copyText($("#invite-link").value);
      toast(ok ? t("copied") : t("error_generic"), ok ? "ok" : "error");
    });
    $("#invite-link").addEventListener("focus", function (e) { e.target.select(); });
    $("#invites").addEventListener("click", function (e) {
      var b = e.target.closest("[data-invite-del]");
      if (b) deleteInvite(b.getAttribute("data-invite-del"));
    });
    $("#buyers-countries").addEventListener("click", function (e) {
      var b = e.target.closest("[data-bc]");
      if (!b) return;
      var k = b.getAttribute("data-bc");
      state.buyersCountry = k === "*" ? null : k;
      renderBuyers();
    });
    $("#buyers-filter").addEventListener("click", function (e) {
      var b = e.target.closest("[data-bcf]");
      if (!b || !ULA.buyercard) return;
      ULA.buyercard.setFilter(b.getAttribute("data-bcf"));
      renderBuyers();
    });
    $("#buyers").addEventListener("click", function (e) {
      var o = e.target.closest("[data-ws-open]");
      var bl = e.target.closest("[data-ws-block]");
      if (o) { openWorkspaceById(o.getAttribute("data-ws-open")); return; }
      if (bl) { toggleBuyer(bl.getAttribute("data-ws-block")); return; }
      if (e.target.closest("a")) return;   // телефон в строке — звонок, а не карточка
      var card = e.target.closest("[data-bc-open]");
      if (card && ULA.buyercard) ULA.buyercard.open(card.getAttribute("data-bc-open"));
    });
    $("#buyers").addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("article[data-bc-open]")) { e.preventDefault(); ULA.buyercard.open(e.target.getAttribute("data-bc-open")); }
    });
    $("#buyers-search").addEventListener("input", function (e) { state.buyersQ = e.target.value; renderBuyers(); });
    if (ULA.adminhub) ULA.adminhub.bind();
    ULA.admincargo.bind();

    // поиск и фильтры
    $("#search").addEventListener("input", function (e) { state.q = e.target.value; state.limit = PAGE_SIZE; renderOrders(); });
    $("#date-from").addEventListener("change", function (e) { state.from = e.target.value; state.limit = PAGE_SIZE; renderOrders(); });
    $("#date-to").addEventListener("change", function (e) { state.to = e.target.value; state.limit = PAGE_SIZE; renderOrders(); });
    $("#reset-filters").addEventListener("click", function () {
      state.q = ""; state.from = ""; state.to = ""; state.status = "all"; state.limit = PAGE_SIZE; state.hintFilter = null;
      renderHintFilter();
      $("#search").value = ""; $("#date-from").value = ""; $("#date-to").value = "";
      renderChips(); renderOrders();
    });
    $("#chips").addEventListener("click", function (e) {
      var b = e.target.closest("[data-status]");
      if (!b) return;
      state.status = b.getAttribute("data-status");
      state.limit = PAGE_SIZE;
      renderChips();
      renderOrders();
      centerChip(true);
    });

    // Открываем одно меню со всеми разделами кабинета.
    var sectionMenu = $("#section-menu");
    var sectionMenuBtn = $("#section-menu-btn");
    initMenuAccordion();
    sectionMenuBtn.addEventListener("click", function () {
      var open = sectionMenuBtn.getAttribute("aria-expanded") !== "true";
      sectionMenu.classList.toggle("hidden", !open);
      if (open) openMenuGroupOf(state.tab);
      sectionMenuBtn.setAttribute("aria-expanded", String(open));
      if (open) armBack();
    });
    // Закрыть: нажатие мимо меню (в т. ч. по затемнению под шторкой — оно часть .section-menu-wrap,
    // поэтому проверяем само меню и кнопку), кнопка «×» в шапке шторки, смахивание шторки вниз.
    document.addEventListener("click", function (e) {
      if (e.target.closest("#sheet-close") || !e.target.closest("#section-menu, #section-menu-btn")) closeSectionMenu();
    });
    (function () {
      var y0 = null, dy = 0;
      sectionMenu.addEventListener("touchstart", function (e) {
        // тянуть можно за шапку или когда список прокручен в самый верх
        y0 = (e.target.closest(".sheet-head") || sectionMenu.scrollTop <= 0) ? e.touches[0].clientY : null; dy = 0;
      }, { passive: true });
      sectionMenu.addEventListener("touchmove", function (e) {
        if (y0 === null) return;
        dy = e.touches[0].clientY - y0;
        if (dy > 0) { sectionMenu.style.transform = "translateY(" + dy + "px)"; sectionMenu.style.transition = "none"; }
      }, { passive: true });
      sectionMenu.addEventListener("touchend", function () {
        if (y0 === null) return;
        sectionMenu.style.transition = ""; sectionMenu.style.transform = "";
        if (dy > 80) closeSectionMenu();
        y0 = null; dy = 0;
      });
    })();
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") closeSectionMenu();
    });

    // Разделы кабинета
    $$(".tab[data-tab]").forEach(function (b) {
      b.addEventListener("click", function () { switchTab(b.getAttribute("data-tab")); });
    });
    // «Ещё» в нижнем меню открывает полный список разделов
    $("#bn-more").addEventListener("click", function (e) {
      e.stopPropagation();
      window.scrollTo(0, 0);
      $("#section-menu-btn").click();
    });

    // клиенты: поиск, выгрузка, клик по номеру заказа
    $("#clients-search").addEventListener("input", function (e) { state.clientsQ = e.target.value; renderClients(); });
    var nbtn = $("#clients-nocard-btn");
    if (nbtn) nbtn.addEventListener("click", function () { state.clientsAll = !state.clientsAll; renderClients(); });
    $("#clients-export").addEventListener("click", exportClientsCsv);
    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-tools]");
      $$("[data-tools]").forEach(function (x) {
        var box = document.getElementById(x.getAttribute("data-tools")), on = x === b && !box.classList.contains("tools-open");
        if (on) box.style.top = Math.round(x.getBoundingClientRect().bottom - x.closest("main").getBoundingClientRect().top + 6) + "px";
        box.classList.toggle("tools-open", on);
        x.setAttribute("aria-expanded", String(on));
      });
    });
    document.addEventListener("keydown", function (e) {
      var o = e.key === "Escape" && document.querySelector(".tools-open");
      if (o) { var x = document.querySelector('[data-tools="' + o.id + '"]'); x.click(); x.focus(); }
    });
    $("#clients").addEventListener("click", function (e) {
      var b = e.target.closest("[data-order-id]");
      if (b) { openDetail(b.getAttribute("data-order-id")); return; }
      // кнопки и ссылки в строке («Исправить», «Баланс», телефон) работают сами — карточку не открываем
      if (e.target.closest("a, input, label, button:not([data-client-card])")) return;
      var cc = e.target.closest("[data-client-card]");
      if (cc && ULA.clientcard) ULA.clientcard.open(cc.getAttribute("data-client-card"));
    });
    $("#clients").addEventListener("keydown", function (e) {
      if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches("article[data-client-card]") && ULA.clientcard) { e.preventDefault(); ULA.clientcard.open(e.target.getAttribute("data-client-card")); }
    });

    // Поставщики: поиск, добавление, изменение и удаление.
    $("#suppliers-search").addEventListener("input", function (e) { state.suppliersQ = e.target.value; renderSuppliers(); });
    $("#supplier-add").addEventListener("click", function () { openSupplierForm(null); });
    $("#supplier-form").addEventListener("submit", saveSupplier);
    $("#f-supplier").addEventListener("change", function () {
      var name = $("#f-supplier").value.trim().toLowerCase();
      var supplier = state.suppliers.filter(function (item) { return item.name.toLowerCase() === name; })[0];
      if (!supplier) return;
      if (supplier.wechat) $("#f-supplier_wechat").value = supplier.wechat;
      if (supplier.supplier_link) $("#f-supplier_link").value = supplier.supplier_link;
    });
    $("#tab-suppliers").addEventListener("click", onContactsClick);
    $("#supplier-save-more").addEventListener("click", function () { saveSupplier(null, true); });
    $("#sp-paste").addEventListener("input", onContactPaste);
    $("#sp-photo-input").addEventListener("change", function (e) { ctAddPhotoFiles(e.target.files); e.target.value = ""; });
    $("#sp-photos").addEventListener("click", function (e) { var b = e.target.closest("[data-ph-del]"); if (b) ctDelFormPhoto(b.getAttribute("data-ph-del")); });
    // картинку можно вставить из буфера (скриншот визитки, QR-код) прямо в форму
    $("#supplier-form").addEventListener("paste", function (e) {
      if (!state.ctPhotos) return;
      var files = e.clipboardData && e.clipboardData.files;
      if (files && files.length && Array.prototype.some.call(files, isImageFile)) { e.preventDefault(); ctAddPhotoFiles(files); }
    });
    $("#sp-wechat").addEventListener("input", ctCheckDup);
    $("#sp-kind").addEventListener("click", function (e) { var b = e.target.closest("[data-k]"); if (b) ctSetKind(b.getAttribute("data-k")); });
    $("#sp-dup").addEventListener("click", function (e) { var b = e.target.closest("[data-ct-open]"); if (b) openSupplierForm(b.getAttribute("data-ct-open"), true); });

    // список заказов и карточка
    $("#orders").addEventListener("click", onOrdersClick);
    document.addEventListener("click", function (e) {
      $$(".card-more[open]").forEach(function (d) {
        if (!d.contains(e.target) || e.target.closest(".card-more-menu")) d.removeAttribute("open");
      });
    });

    // «Даты»: показать / спрятать фильтр по датам
    $("#dates-toggle").addEventListener("click", function () {
      var box = $("#date-filters"), open = box.classList.contains("hidden");
      box.classList.toggle("hidden", !open);
      this.setAttribute("aria-expanded", String(open));
    });
    $("#detail-body").addEventListener("click", onOrdersClick);

    // новый заказ
    $("#new-order").addEventListener("click", function () { openOrderForm(null); });
    $("#tpl-row").addEventListener("click", function (e) {
      var b = e.target.closest("[data-tpl]");
      if (b) applyTemplate(b.getAttribute("data-tpl"));
    });
    $("#f-supplier_link").addEventListener("input", onSupplierLinkInput);
    // «+» в разделе «Контакты» добавляет контакт, в остальных — заказ
    $("#fab").addEventListener("click", function () { if (state.tab === "suppliers") openSupplierForm(null); else openOrderForm(null); });
    // «+» внизу создаёт то, что нужно в открытом разделе: кнопка раздела помечена data-plus (задача, контакт, чат…),
    // иначе — новый заказ. На телефоне сами кнопки разделов спрятаны, чтобы не было двух «+» (style.css → «УМНАЯ +»).
    // «Байеры» у администратора: кнопка в шапке ведёт к приглашению ниже списка
    var bInv = document.getElementById("b-invite-open");
    if (bInv) bInv.addEventListener("click", function () {
      var box = document.getElementById("b-invite-box"), inp = document.getElementById("invite-note");
      if (box) box.scrollIntoView({ block: "start", behavior: "smooth" });
      if (inp) setTimeout(function () { inp.focus({ preventScroll: true }); }, 350);
    });
    $("#bn-plus").addEventListener("click", function () {
      var b = plusTarget();
      if (b) b.run(); else openOrderForm(null);
    });
    // ряды кнопок с прокруткой вбок: класс sx-r — справа есть ещё, sx-l — слева (край тает, см. style.css)
    var SX = ".chips, .clients-actions, .mh-bar, #tab-orders .head-actions, .gl-nav, .ct-chips, .buyers-countries, .gl-colswitch, .sp-draft, .lp-tabs";
    function scrollHint(el) {
      var more = el.scrollWidth > el.clientWidth + 2;
      el.classList.toggle("sx-r", more && el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
      el.classList.toggle("sx-l", more && el.scrollLeft > 2);
    }
    function scrollHints() { $$(SX).forEach(scrollHint); }
    document.addEventListener("scroll", function (e) { var el = e.target; if (el && el.matches && el.matches(SX)) scrollHint(el); }, true);
    window.addEventListener("resize", scrollHints);
    var plusRaf = 0;
    new MutationObserver(function () { if (!plusRaf) plusRaf = requestAnimationFrame(function () { plusRaf = 0; plusSync(); scrollHints(); }); })
      .observe(document.getElementById("view-admin") || document.body, { childList: true, subtree: true });

    // форма
    $("#order-form").addEventListener("submit", saveOrder);
    $("#f-more").addEventListener("click", function () {
      if ($("#order-form").classList.contains("form-quick")) { saveQuickPref(false); setFormQuick(false); return; }
      var short = !$("#order-form").classList.contains("form-short");
      try { localStorage.setItem("ula_form_full", short ? "0" : "1"); } catch (e) { /* ignore */ }
      setFormShort(short);
    });
    $("#f-quick").addEventListener("click", function () {
      var on = !$("#order-form").classList.contains("form-quick");
      saveQuickPref(on);
      setFormQuick(on);
    });
    // несохранённые изменения, выбор клиента, снятие пометок ошибок
    $("#f-unsaved-keep").addEventListener("click", function () { $("#f-unsaved").classList.add("hidden"); });
    $("#f-unsaved-drop").addEventListener("click", function () { $("#f-unsaved").classList.add("hidden"); form.snapshot = null; closeModal("modal-order"); });
    $("#f-status").addEventListener("change", applyFormStage);
    $("#order-form").addEventListener("input", function (e) { clearFieldError(e.target); });
    $("#f-client_name").addEventListener("input", function () { if (!form.clientId) renderClientPick(); });
    $("#f-client_name").addEventListener("blur", function () { setTimeout(function () { $("#f-client-results").classList.add("hidden"); }, 200); });
    $("#f-client-clear").addEventListener("click", function () { setPickedClient(null); });
    $("#f-client-results").addEventListener("click", function (e) {
      var b = e.target.closest("[data-pick]");
      if (b) setPickedClient(b.getAttribute("data-pick"));
    });
    window.addEventListener("beforeunload", function (e) {
      if ($("#modal-order").classList.contains("open") && formDirty()) { e.preventDefault(); e.returnValue = ""; }
    });
    $("#f-purchase_currency").addEventListener("change", onCurrencyChange);
    $("#f-client_currency").addEventListener("change", onCurrencyChange);
    $("#f-delivery_currency").addEventListener("change", onDeliveryCurrencyChange);
    // наценка в % → цена для клиента = себестоимость × (1 + %)
    $("#f-markup").addEventListener("input", function () {
      var m = $("#f-markup").value.trim();
      var cost = currentCost();
      if (m !== "" && cost > 0) $("#f-client_price").value = String(Math.round(cost * (1 + parseNum(m) / 100)));
      updateCalc();
    });
    // цену вписали вручную → показать, какая это наценка
    $("#f-client_price").addEventListener("input", function () {
      var cost = currentCost(), cp = parseNum($("#f-client_price").value);
      $("#f-markup").value = cost > 0 && cp > 0 ? String(Math.round((cp / cost - 1) * 1000) / 10) : "";
      updateCalc();
    });
    // вес или тариф поменялись — сумма доставки = вес × тариф
    ["weight_kg", "delivery_tariff"].forEach(function (id) {
      $("#f-" + id).addEventListener("input", function () {
        var w = parseNum($("#f-weight_kg").value), tr = parseNum($("#f-delivery_tariff").value);
        if (tr > 0) $("#f-delivery_cost").value = String(Math.round(w * tr * 100) / 100);
        updateCalc();
      });
    });
    ["quantity", "unit_price_cny", "exchange_rate", "delivery_cost", "delivery_rate", "paid_amount"].forEach(function (id) {
      $("#f-" + id).addEventListener("input", updateCalc);
    });
    $("#f-photos").addEventListener("change", function (e) {
      Array.prototype.slice.call(e.target.files).forEach(function (file) {
        if (file.type && file.type.indexOf("image/") === 0) {
          form.pending.push({ file: file, preview: URL.createObjectURL(file) });
        }
      });
      e.target.value = "";
      renderPhotoPreviews();
    });
    $("#photo-previews").addEventListener("click", function (e) {
      var ex = e.target.closest("[data-rm-existing]");
      var pe = e.target.closest("[data-rm-pending]");
      if (ex) {
        var id = ex.getAttribute("data-rm-existing");
        var found = form.existing.filter(function (p) { return p.id === id; })[0];
        if (found) {
          form.removed.push(found);
          form.existing = form.existing.filter(function (p) { return p.id !== id; });
        }
      } else if (pe) {
        var idx = Number(pe.getAttribute("data-rm-pending"));
        URL.revokeObjectURL(form.pending[idx].preview);
        form.pending.splice(idx, 1);
      } else {
        return;
      }
      renderPhotoPreviews();
    });

    // статус
    $("#status-list").addEventListener("click", function (e) {
      var b = e.target.closest("[data-status]");
      if (b && state.statusId) setStatus(state.statusId, b.getAttribute("data-status"));
    });

    // ссылка клиенту
    $("#link-copy").addEventListener("click", async function () {
      var ok = await copyText($("#link-input").value);
      toast(ok ? t("copied") : t("error_generic"), ok ? "ok" : "error");
    });
    $("#link-rotate").addEventListener("click", rotateClientLink);
    $("#link-revoke").addEventListener("click", revokeClientLink);
    $("#cab-create").addEventListener("click", function () { cabAction("create"); });
    $("#cab-revoke").addEventListener("click", function () { cabAction("revoke"); });
    $("#cab-copy").addEventListener("click", async function () {
      if (await copyText($("#cab-input").value)) toast(t("copied"), "ok");
    });
    $("#link-input").addEventListener("focus", function (e) { e.target.select(); });
  }

  // ---------- Загрузка заказов ----------
  async function loadOrders(silent) {
    state.loading = true;
    if (silent !== true) $("#loading").classList.remove("hidden");
    var rows = [];
    var wallet = ULA.wallet ? ULA.wallet.load() : null;   // балансы клиентов (файл 50) — параллельно с заказами
    var dlTasks = ULA.deadlines ? ULA.deadlines.load() : null;   // задачи по срокам (файл 54)
    try {
      for (var from = 0; ; from += 1000) {
        var res = await db.from("orders")
          .select("*, order_photos(id, storage_path, created_at), status_history:order_status_history(event_type, new_status, paid_total, created_at), client:clients(id, name, phone, telegram, city, address, pickup_point), tg_subs:order_tg_subs(chat_id)")
          .eq("workspace_id", state.ws.id)
          .order("order_date", { ascending: false })
          .order("created_at", { ascending: false })
          .range(from, from + 999);
        if (res.error) throw res.error;
        rows = rows.concat(res.data);
        if (res.data.length < 1000) break;
      }
      state.orders = rows;
    } catch (err) {
      handleError(err);
    }
    if (wallet) await wallet;
    if (dlTasks) await dlTasks;
    state.loading = false;
    state.loadedAt = Date.now();   // живое обновление не перезагружает то, что только что загрузили
    $("#loading").classList.add("hidden");
    renderAll();
  }

  // ---------- Отрисовка админки ----------
  // Под названием сайта в шапке: название открытого кабинета
  function renderBrandWs() {
    var el = $("#brand-ws");
    if (el) el.textContent = (state.ws && state.ws.name) || "";
  }

  function renderAll() {
    renderBrandWs();
    renderSummary();
    renderAssistant();
    if (ULA.game) ULA.game.sync();       // игра: уровень, значки, заполненность (до «Сегодня» — там серия дней)
    if (ULA.daily) ULA.daily.render();   // «Сегодня»
    if (ULA.board) ULA.board.refresh();  // блок «Пригласите друга» зависит от числа заказов
    renderChips();
    renderOrders();
    if (ULA.shipments) ULA.shipments.refresh();   // список партий (если открыт)
    if (ULA.debts) ULA.debts.refresh();   // список должников и красная цифра у «Долги»
    if (ULA.report) ULA.report.refresh(); // отчёт по прибыли (если открыт)
    if (ULA.analytics) ULA.analytics.refresh(); // дашборд (если открыт)
    if (ULA.onboarding) ULA.onboarding.refresh(); // подсказка «Начните с 4 шагов»
  }

  // Блок «Склад в Китае». Адрес хранится в настройках кабинета.
  // Контакты: каждая строка «имя телефон» → кнопка-звонок.
  function renderWarehouse() {
    var w = state.ws || {};
    var has = !!w.warehouse_address;
    $("#wh-address").textContent = has ? w.warehouse_address : "";
    $("#wh-copy").classList.toggle("hidden", !has);
    $("#wh-edit").classList.toggle("hidden", !has);
    var contacts = String(w.warehouse_contacts || "").split(/\n+/).map(function (line) {
      line = line.trim();
      var m = line.match(/^(.*?)[\s:,-]*(\+?[\d][\d\s()-]{4,})$/);
      return m ? { name: m[1].trim(), phone: m[2].replace(/[\s()-]/g, "") } : (line ? { name: line, phone: "" } : null);
    }).filter(Boolean);
    $("#wh-contacts").innerHTML = has ? contacts.map(function (c) {
      return c.phone
        ? '<a class="contact" href="tel:' + esc(c.phone) + '"><span lang="zh-CN">' + esc(c.name) + "</span> " + esc(c.phone) + "</a>"
        : '<span class="contact">' + esc(c.name) + "</span>";
    }).join("") : (
      '<p class="warehouse-empty">' + esc(t("wh_empty")) + "</p>" +
      (state.readOnly ? "" : '<button type="button" class="btn btn-light" data-act="wh-add">' + esc(t("wh_add")) + "</button>")
    );
  }

  // ---------- Настройки кабинета ----------
  // Кабинет можно менять, только если открыт свой (а не чужой — у админа)
  function canEditWs() {
    return !!(state.myWs && state.ws && state.myWs.id === state.ws.id);
  }

  function openSettings(scrollTo) {
    // разделы меню
    var ot = optionalTabs();
    $("#s-show-shipments").checked = ot.shipments;
    $("#s-simple").checked = isSimple();
    $("#s-show-suppliers").checked = ot.suppliers;
    // внешний вид
    $$('input[name="theme"]').forEach(function (r) { r.checked = r.value === getTheme(); });
    $$('input[name="s-lang"]').forEach(function (r) { r.checked = r.value === getLang(); });
    // профиль
    $("#p-name").value = (state.me && state.me.name) || "";
    $("#p-phone").value = state.me && state.me.phone ? fmtPhone(state.me.phone) : "";
    $("#p-password").value = "";
    $("#p-current").value = "";
    $("#p-current-error").classList.add("hidden");
    $("#p-password2").value = "";
    $("#p-current-wrap").classList.toggle("hidden", !(state.me && state.me.hasPassword));
    // разделы кабинета — только для своего кабинета
    var ws = canEditWs();
    $$("[data-ws-section]").forEach(function (el) { el.classList.toggle("hidden", !ws); });
    setSettingsError("");
    ULA.mfa.refresh();
    ULA.passkey.refresh();
    if (ws) { fillWsSettings(state.ws); ULA.tgws.refresh(); if (ULA.notifyq) ULA.notifyq.refresh(); if (ULA.deadlines) ULA.deadlines.refreshSettings(); if (ULA.daily) ULA.daily.refreshSettings(); if (ULA.tracking) ULA.tracking.refreshSettings(); }
    openModal("modal-settings");
    var body = $("#settings-form .modal-body");
    var target = scrollTo && document.getElementById(scrollTo);
    settingsAccordion(target && target.closest(".s-section"));
    if (body) body.scrollTop = target ? target.offsetTop - 12 : 0;
  }

  // Настройки по шагам: каждый блок свёрнут в строку-заголовок, открыт один за раз.
  // Если настройки открыли «на нужном месте» (из профиля, подсказки) — сразу раскрыт этот блок.
  var SETTINGS_ICONS = { s_sec_profile: "id", s_sec_look: "sun", mfa_title: "shield", s_sec_workspace: "store", tz_title: "clock", logo_title: "camera",
    warehouse_title: "factory", s_sec_money: "swap", tk_def_title: "truck", cab_contact_set: "message", tgw_title: "send", nq_title: "bell", rm_title: "wallet", pk_title: "lock" };
  function settingsAccordion(openSec) {
    var body = $("#settings-form .modal-body");
    if (!body) return;
    body.classList.add("s-acc");
    settingsGroups(body);
    $$(".s-section", body).forEach(function (s) {
      var h = s.querySelector(":scope > h3");
      if (!h) { s.classList.add("open"); return; }
      if (!h.hasAttribute("data-s-toggle")) {
        h.setAttribute("data-s-toggle", "");
        h.setAttribute("role", "button");
        h.setAttribute("tabindex", "0");
        var kEl = h.hasAttribute("data-i18n") ? h : h.querySelector("[data-i18n]");
        var ic = s.id === "s-passkey" ? "lock" : SETTINGS_ICONS[kEl ? kEl.getAttribute("data-i18n") : ""];
        if (ic) s.setAttribute("data-s-ico", "");
        if (ic) h.insertAdjacentHTML("beforebegin", '<span class="s-ico" aria-hidden="true">' + ULA.icon(ic, 20) + "</span>");
        var toggle = function (e) {
          if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
          e.preventDefault();
          var was = s.classList.contains("open");
          $$(".s-section.open", body).forEach(function (x) { setSettingsSec(x, false); });
          setSettingsSec(s, !was);
          if (!was) h.scrollIntoView({ block: "nearest", behavior: "smooth" });
        };
        h.addEventListener("click", toggle);
        h.addEventListener("keydown", toggle);
      }
      setSettingsSec(s, s === openSec);
    });
  }
  // 13 блоков одним списком тяжело читать — раскладываем по трём группам (один раз; блоки только переносятся,
  // их поля и обработчики остаются те же). Группа без видимых блоков прячется сама (style.css → .s-grp).
  var SETTINGS_GROUPS = [
    ["s_grp_me", ["s_sec_profile", "s_sec_look", "#s-passkey", "#s-mfa"]],
    ["s_grp_ws", ["s_sec_workspace", "#tz-section", "#s-logo", "#s-warehouse", "s_sec_money", "#tk-def-section"]],
    ["s_grp_clients", ["#cc-section", "tgw_title", "#nq-section", "#rm-section"]]
  ];
  function settingsGroups(body) {
    if (body.querySelector(".s-grp")) return;
    var find = function (k) {
      if (k.charAt(0) === "#") { var el = body.querySelector(k); return el && el.classList.contains("s-section") ? el : null; }
      var h = body.querySelector('.s-section > h3[data-i18n="' + k + '"]');
      return h && h.parentElement;
    };
    var first = body.querySelector(".s-section");
    if (!first) return;
    var parent = first.parentNode;
    SETTINGS_GROUPS.forEach(function (g) {
      var box = document.createElement("div");
      box.className = "s-grp";
      var h = document.createElement("p");
      h.className = "s-grp-h"; h.setAttribute("data-i18n", g[0]); h.textContent = t(g[0]);
      box.appendChild(h);
      g[1].map(find).filter(Boolean).forEach(function (sec) { box.appendChild(sec); });
      parent.insertBefore(box, parent.querySelector(":scope > .s-section"));
    });
    // порядок групп: «Вы», «Кабинет», «Клиенты» — сверху, остальные блоки (если появятся новые) — ниже
    var grps = body.querySelectorAll(".s-grp"), anchor = grps[0];
    for (var i = 1; i < grps.length; i++) { anchor.after(grps[i]); anchor = grps[i]; }
  }
  function setSettingsSec(s, open) {
    s.classList.toggle("open", open);
    var h = s.querySelector(":scope > h3");
    if (h) h.setAttribute("aria-expanded", String(open));
  }

  function fillWsSettings(w) {
    $("#s-name").value = w.name || "";
    $("#s-prefix").value = w.order_prefix || "CN";
    $("#s-address").value = w.warehouse_address || "";
    $("#s-contacts").value = w.warehouse_contacts || "";
    fillCurrencySelect($("#s-def-purchase"), w.default_purchase_currency || "CNY", PURCHASE_CURRENCIES);
    fillCurrencySelect($("#s-def-client"), w.default_client_currency || "KGS");
    fillCurrencySelect($("#s-def-delivery"), w.default_delivery_currency || "USD", deliveryCurrencies(w.default_client_currency || "KGS"));
    $("#s-def-tariff").value = numStr(w.default_delivery_tariff);
    renderLogo();
  }

  // ---------- Логотип кабинета ----------
  function renderLogo() {
    var path = state.ws && state.ws.logo_path;
    $("#logo-preview").innerHTML = path
      ? '<img src="' + esc(db.storage.from("logos").getPublicUrl(path).data.publicUrl) + '" alt="">'
      : "";
    $("#logo-remove").classList.toggle("hidden", !path);
    $("#logo-pick").textContent = t(path ? "logo_change" : "logo_upload");
  }

  function setLogoError(msg) {
    var el = $("#logo-error");
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
  }

  async function setLogo(path) {
    var old = state.ws.logo_path;
    var res = await db.from("workspaces").update({ logo_path: path }).eq("id", state.ws.id).select(WS_FIELDS).single();
    if (res.error) throw res.error;
    state.ws = res.data;
    if (state.myWs && state.myWs.id === res.data.id) state.myWs = res.data;
    if (old && old !== path) db.storage.from("logos").remove([old]);   // старый файл больше не нужен
    renderLogo();
    if (ULA.profile) ULA.profile.changed();
  }

  async function uploadLogo(file) {
    setLogoError("");
    if (!file || !/^image\/(png|jpeg|webp)$/.test(file.type)) { setLogoError(t("logo_err_type")); return; }
    var btn = $("#logo-pick");
    btn.disabled = true;
    try {
      var blob = await shrinkImage(file, 320, 80 * 1024);
      if (blob.size > 1024 * 1024) { setLogoError(t("logo_err_size")); return; }
      var ext = blob.type === "image/webp" ? "webp" : blob.type === "image/png" ? "png" : "jpg";
      var path = state.ws.id + "/" + uid() + "." + ext;
      var up = await db.storage.from("logos").upload(path, blob, { contentType: blob.type || "image/jpeg", upsert: false });
      if (up.error) throw up.error;
      try { await setLogo(path); }
      catch (err) { await db.storage.from("logos").remove([path]); throw err; }
      toast(t("s_saved"), "ok");
    } catch (err) {
      console.error(err);
      setLogoError(t("error_generic"));
    } finally {
      btn.disabled = false;
      $("#logo-file").value = "";
    }
  }

  function setSettingsError(msg) {
    var el = $("#settings-error");
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
    // ошибка внизу окна на телефоне не видна — показываем ещё и всплывающим сообщением
    if (msg) toast(msg, "error");
    var pe = $("#p-current-error");
    if (pe) pe.classList.add("hidden");
  }

  // Ошибка прямо под полем «Текущий пароль» (видно сразу)
  function setCurrentPasswordError(key) {
    var el = $("#p-current-error");
    el.textContent = t(key);
    el.classList.remove("hidden");
    toast(t(key), "error");
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    $("#p-current").focus();
  }

  async function saveSettings(e) {
    e.preventDefault();
    var btn = $("#settings-save");

    // 1) профиль: имя, телефон, пароль
    var pName = $("#p-name").value.trim();
    var pPhone = cleanPhone($("#p-phone").value);
    var pPass = $("#p-password").value;
    if (pPhone && !/^\+?\d{9,15}$/.test(pPhone)) { setSettingsError(t("e_phone")); $("#p-phone").focus(); return; }
    if (!pPhone && state.me.role === "buyer") { setSettingsError(t("e_phone")); $("#p-phone").focus(); return; }
    if (pPass && pPass.length < 8) { setSettingsError(t("e_password")); $("#p-password").focus(); return; }
    if (pPass && pPass !== $("#p-password2").value) { setSettingsError(t("e_password_match")); $("#p-password2").focus(); return; }
    // смена пароля только при вводе текущего пароля (если кто-то получит ваш открытый телефон, пароль он не сменит)
    var pCurrent = $("#p-current").value;
    if (pPass && state.me.hasPassword && !pCurrent) { setCurrentPasswordError("e_current_password"); return; }

    btn.disabled = true;
    try {
      if (pPass && state.me.hasPassword) {
        // Текущий пароль проверяем в отдельном временном «входе», чтобы не сбросить вашу сессию
        // (иначе при включённом входе с кодом пришлось бы вводить код ещё раз).
        var sTok = await ULA.captcha.get("cf-settings");
        var cfg = window.CARGO_CONFIG || {};
        var tmp = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY,
          { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
        var chk = await tmp.auth.signInWithPassword({ email: state.me.email, password: pCurrent, options: sTok ? { captchaToken: sTok } : undefined });
        try { await tmp.auth.signOut({ scope: "local" }); } catch (e) { /* ignore */ }
        if (chk.error) { btn.disabled = false; setCurrentPasswordError("e_current_wrong"); return; }
      }
      if (pName !== state.me.name || pPhone !== state.me.phone) {
        var pr = await db.from("profiles").update({ full_name: pName || null, phone: pPhone || null }).eq("user_id", state.me.id);
        if (pr.error) throw pr.error;
        state.me.name = pName;
        state.me.phone = pPhone;
      }
      if (pPass) {
        var pw = await ULA.mfa.updatePassword(pPass);
        if (pw.error && pw.error.message === "cancelled") { btn.disabled = false; return; }
        if (pw.error) throw pw.error;
        toast(t("password_changed"), "ok");
      }
    } catch (err) {
      btn.disabled = false;
      handleError(err);
      return;
    }

    // 2) кабинет — только свой
    if (!canEditWs()) {
      btn.disabled = false;
      closeModal("modal-settings");
      if (!pPass) toast(t("s_saved"), "ok");
      return;
    }
    btn.disabled = false;
    var v = {
      name: $("#s-name").value.trim(),
      order_prefix: $("#s-prefix").value.trim().toUpperCase(),
      warehouse_address: $("#s-address").value.trim() || null,
      warehouse_contacts: $("#s-contacts").value.trim() || null,
      default_purchase_currency: $("#s-def-purchase").value,
      default_client_currency: $("#s-def-client").value,
      default_delivery_currency: $("#s-def-delivery").value,
      default_delivery_tariff: parseNum($("#s-def-tariff").value)
    };
    if (!v.name) { setSettingsError(t("e_ws_name")); $("#s-name").focus(); return; }
    if (!/^[A-Z]{1,5}$/.test(v.order_prefix)) { setSettingsError(t("e_prefix")); $("#s-prefix").focus(); return; }

    btn.disabled = true;
    try {
      var res = await db.from("workspaces").update(v).eq("id", state.ws.id).select(WS_FIELDS).single();
      if (res.error) throw res.error;
      state.ws = res.data;
      if (state.myWs && state.myWs.id === res.data.id) state.myWs = res.data;
      closeModal("modal-settings");
      renderWarehouse();
      toast(t("s_saved"), "ok");
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  }

  function renderSummary() {
    var active = state.orders.filter(function (o) { return o.status !== "cancelled"; });
    // Разные валюты не складываем: считаем каждую отдельно
    var total = {}, paid = {}, debt = {}, profit = {};
    active.forEach(function (o) {
      var c = o.client_currency || "KGS";
      total[c] = (total[c] || 0) + num(o.total_som);
      paid[c] = (paid[c] || 0) + num(o.paid_amount);
      debt[c] = (debt[c] || 0) + Math.max(0, num(o.balance_som));
      // прибыль считаем только по заказам, где указана цена для клиента
      if (o.profit_som != null) profit[c] = (profit[c] || 0) + num(o.profit_som);
    });
    function lines(map) {
      var codes = Object.keys(map);
      if (!codes.length) return "0";
      return codes.map(function (c) {
        return '<span class="' + (map[c] ? "" : "zero") + '">' + money(map[c]) + " <small>" + esc(c) + "</small></span>";
      }).join("<br>");
    }
    $("#sum-orders").textContent = money(state.orders.length);
    $("#home-all-orders").textContent = t("home_all_orders", { n: money(state.orders.length) });
    $("#sum-total").innerHTML = lines(total);
    $("#sum-paid").innerHTML = lines(paid);
    $("#sum-debt").innerHTML = lines(debt);
    $("#sum-profit").innerHTML = lines(profit);
    // минус — не «оплачено»: зелёным показываем только настоящую прибыль
    var loss = Object.keys(profit).some(function (k) { return num(profit[k]) < 0; });
    $("#sum-profit").classList.toggle("paid", !loss);
    $("#sum-profit").classList.toggle("debt", loss);
  }

  // Заказ закрыт: выдан клиенту и долга нет. На главном экране («В работе») его не показываем,
  // он лежит в «Выданы». Выданный, но не оплаченный заказ остаётся на виду — чтобы не забыть про деньги.
  function isDone(o) {
    return o.status === "delivered" && !(num(o.total_som) > 0 && num(o.balance_som) > 0);
  }
  // Прятать закрытые, только когда байер ничего не ищет и не фильтрует
  function hidesDone() {
    return state.status === "all" && !state.q.trim() && !state.hintFilter && !state.from && !state.to;
  }

  // Значки статусов для круглых кнопок-фильтров
  var CHIP_ICONS = {
    all: '<circle cx="6" cy="6" r="1.6"/><circle cx="12" cy="6" r="1.6"/><circle cx="18" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/><circle cx="6" cy="18" r="1.6"/><circle cx="12" cy="18" r="1.6"/><circle cx="18" cy="18" r="1.6"/>',
    "new": '<path d="M12 4v16M4 12h16"/>',
    awaiting_payment: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/>',
    purchasing: '<path d="M5 8h14l-1 12H6L5 8z"/><path d="M9 8a3 3 0 0 1 6 0"/>',
    china_warehouse: '<path d="M3 10l9-6 9 6v10H3z"/><path d="M8 20v-6h8v6"/>',
    in_transit: '<path d="M2 7h12v9H2zM14 10h4l3 3v3h-7"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
    arrived: '<path d="M3 7l9-4 9 4v10l-9 4-9-4z"/><path d="M3 7l9 4 9-4M12 11v10"/>',
    delivered: '<path d="M5 12l5 5 9-10"/>',
    cancelled: '<path d="M6 6l12 12M18 6L6 18"/>'
  };

  function renderChips() {
    var counts = {}, active = 0;
    STATUSES.forEach(function (s) { counts[s] = 0; });
    state.orders.forEach(function (o) {
      if (counts[o.status] !== undefined) counts[o.status]++;
      if (!isDone(o)) active++;
    });
    var items = [["all", active]].concat(STATUSES.map(function (s) { return [s, counts[s]]; }));
    var box = $("#chips");
    var cur = 0;
    items.forEach(function (it, i) { if (it[0] === state.status) cur = i; });
    box.classList.add("chips-ico");
    // Кнопки уже есть — меняем их на месте, чтобы переход был плавным
    if (box.children.length !== items.length) {
      box.innerHTML = items.map(function (it) {
        var key = it[0];
        return '<button type="button" class="chip chip-' + key + " st-" + key + '" data-status="' + key + '" role="tab">' +
          '<span class="ci"><svg viewBox="0 0 24 24" aria-hidden="true">' + CHIP_ICONS[key] + "</svg><b></b></span>" +
          '<span class="cl">' + esc(t(key === "all" ? "filter_active" : "filter_" + key)) + "</span></button>";
      }).join("");
    }
    items.forEach(function (it, i) {
      var b = box.children[i], on = i === cur;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", String(on));
      b.style.setProperty("--d", Math.min(Math.abs(i - cur), 3));
      b.querySelector("b").textContent = it[1];
      b.classList.toggle("zero", !it[1] && !on);
    });
  }
  function centerChip(smooth) {
    var b = $("#chips .chip.active");
    if (!b) return;
    var box = $("#chips");
    var left = b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2;
    var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ left: Math.max(0, left), behavior: smooth && !calm ? "smooth" : "auto" });
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var qDigits = q.replace(/\D/g, "");
    var hint = state.hintFilter && HINT_FILTERS[state.hintFilter];
    var hideDone = hidesDone();
    return state.orders.filter(function (o) {
      if (hideDone && isDone(o)) return false;
      if (hint && !hint(o)) return false;
      if (state.status !== "all" && o.status !== state.status) return false;
      if (state.from && o.order_date < state.from) return false;
      if (state.to && o.order_date > state.to) return false;
      if (!q) return true;
      var c = o.client || {};
      var hay = [o.order_number, o.client_name, o.client_phone, o.client_wechat, o.product_ru, o.product_zh, o.supplier, o.supplier_wechat, o.supplier_link, o.tracking_number,
        c.name, c.phone, c.telegram, c.city]
        .filter(Boolean).join(" ").toLowerCase();
      if (hay.indexOf(q) !== -1) return true;
      var phones = String(o.client_phone || "") + " " + String(c.phone || "");
      if (qDigits.length >= 3 && phones.replace(/\D/g, "").indexOf(qDigits) !== -1) return true;
      return false;
    });
  }

  function renderOrders() {
    // точка на кнопке «Даты», если выбран период
    $("#dates-dot").classList.toggle("hidden", !(state.from || state.to));
    var box = $("#orders");
    var empty = $("#empty");
    if (state.loading) return;

    if (!state.orders.length) {
      box.innerHTML = "";
      empty.innerHTML = "<strong>" + esc(t("empty_title")) + "</strong><br>" + esc(t("empty_text")) +
        (state.readOnly ? "" : '<br><button type="button" class="btn empty-import" data-import-open>' + esc(t("im_empty_btn")) + "</button>");
      empty.classList.remove("hidden");
      return;
    }
    var list = filtered();
    // сколько выданных и оплаченных убрано с главного экрана — ссылка, чтобы их открыть
    var done = hidesDone() ? state.orders.filter(isDone).length : 0;
    var doneLink = done ? '<button type="button" class="done-link" data-act="show-done">' + ULA.icon("check", 16) +
      "<span>" + esc(t("done_hidden", { n: done })) + "</span><b>→</b></button>" : "";
    if (!list.length) {
      box.innerHTML = done ? doneLink : "";
      empty.innerHTML = done ? "<strong>" + esc(t("done_all_title")) + "</strong><br>" + esc(t("done_all_text")) : esc(t("nothing_found"));
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    var shown = list.slice(0, state.limit);
    box.innerHTML = (ULA.game ? ULA.game.ordersSummaryHtml() : "") + shown.map(cardHtml).join("") +
      (list.length > shown.length
        ? '<button type="button" class="btn btn-block more" data-act="more">' + esc(t("show_more")) + " (" + (list.length - shown.length) + ")</button>"
        : "") + doneLink;
  }

  function specsHtml(o) {
    return '<dl class="specs">' +
      "<div><dt>" + t("l_qty") + "</dt><dd>" + money(o.quantity) + " " + t("pcs") + "</dd></div>" +
      "<div><dt>" + t("l_price") + "</dt><dd>" + cur(o.unit_price_cny, o.purchase_currency) + "</dd></div>" +
      "<div><dt>" + t("l_rate") + "</dt><dd>" + (o.purchase_currency === o.client_currency ? "—"
        : "1 " + esc(o.purchase_currency) + " = " + cur(o.exchange_rate, o.client_currency)) + "</dd></div>" +
      // неизвестное показываем прочерком, а не «0 кг»
      "<div><dt>" + t("l_weight") + "</dt><dd>" + (num(o.weight_kg) > 0 ? money(o.weight_kg) + " " + t("kg") : '<span class="muted">—</span>') + "</dd></div>" +
      "</dl>";
  }

  // Деньги в карточке (видит только байер).
  // full = true — в подробной карточке ещё товар и доставка отдельно.
  function moneyHtml(o, full) {
    var c = o.client_currency;
    var bal = num(o.balance_som);
    var hasPrice = o.profit_som != null;
    var pr = num(o.profit_som);
    return '<dl class="money">' +
      (full ? "<div><dt>" + t("l_goods_som") + "</dt><dd>" + cur(o.goods_som, c) + "</dd></div>" +
              "<div><dt>" + t("l_delivery") + "</dt><dd>" + deliveryText(o) + "</dd></div>" : "") +
      '<div class="money-cost"><dt>' + t("l_cost") + "</dt><dd>" + cur(o.cost_som, c) + "</dd></div>" +
      '<div class="money-total"><dt>' + t("l_client_price") + "</dt><dd>" + (o.client_price == null ? '<span class="flag-missing">' + esc(t("ca_price_unknown")) + "</span>" : cur(o.total_som, c)) + "</dd></div>" +
      '<div class="money-profit owner-only' + (pr < 0 ? " loss" : "") + '"><dt>' + t("l_profit") + "</dt><dd>" +
        (hasPrice ? cur(pr, c) : '<span class="flag-missing">' + esc(t("no_price")) + "</span>") +
        (hasPrice && full ? '<small class="fin-approx">' + esc(t("fin_approx_short")) + "</small>" : "") + "</dd></div>" +
      "<div><dt>" + t("l_paid") + "</dt><dd>" + cur(o.paid_amount, c) + "</dd></div>" +
      '<div class="money-balance ' + (bal > 0 ? "owe" : "clear") + '"><dt>' + t("l_balance") + "</dt><dd>" + cur(bal, c) + "</dd></div>" +
      "</dl>";
  }

  function thumbsHtml(urls, max, smalls) {
    var shown = max ? urls.slice(0, max) : urls;
    var html = shown.map(function (u, i) {
      return '<button type="button" class="thumb" data-act="photo" data-i="' + i + '"><img src="' + esc((smalls && smalls[i]) || u) + '" loading="lazy" alt=""></button>';
    }).join("");
    if (max && urls.length > max) {
      html += '<button type="button" class="thumb thumb-more" data-act="open">+' + (urls.length - max) + "</button>";
    }
    return html;
  }

  // Короткая карточка заказа. Первый уровень: товар, статус, следующий шаг, остаток к оплате (с валютой), срок доставки и ОДНА
  // главная кнопка, зависящая от реального состояния заказа. Фото, история, расчёты, прибыль и служебное — под «Подробнее».
  // Неизвестную цену и срок называем прямо («Цена не указана», «Срок доставки не задан»), нулём не подменяем.
  function nextStatus(o) {
    var flow = STATUSES.filter(function (s) { return s !== "cancelled"; });
    var i = flow.indexOf(o.status);
    return i >= 0 && i < flow.length - 1 ? flow[i + 1] : null;
  }
  // что сейчас главное по этому заказу: { act, label }
  function primaryAction(o) {
    if (state.readOnly) return { act: "open", label: t("open") };
    if (o.source === "request" && o.status === "new") return { act: "quote", label: t("rq_calc") };
    if (!isActive(o)) return { act: "open", label: t("open") };
    var priced = o.client_price != null;
    if (!priced && o.status !== "new") return { act: "edit", label: t("td_btn_price") };
    if (priced && num(o.balance_som) > 0 && (o.status === "awaiting_payment" || o.status === "arrived")) return { act: "pay", label: t("ca_pay") };
    if (o.status === "china_warehouse" && !(num(o.weight_kg) > 0)) return { act: "weight", label: t("td_btn_weight") };
    if (o.status === "in_transit" && !o.tracking_number) return { act: "track", label: t("td_btn_track") };
    var nx = nextStatus(o);
    return nx ? { act: "status", label: t("ca_next", { s: t("status_" + nx) }) } : { act: "open", label: t("open") };
  }

  // почему следующий шаг именно такой — строка над кнопкой в окне заказа
  var NEXT_WHY = { quote: "nw_quote", edit: "nw_edit", pay: "nw_pay", weight: "nw_weight", track: "nw_track", status: "nw_status" };

  // остаток к оплате и срок — одной строкой каждый
  function factsHtml(o) {
    var c = o.client_currency, bal = num(o.balance_som), rows = [];
    if (o.status === "cancelled") return "";   // отменённому заказу цена и срок уже не важны
    // база считает «к оплате» по себестоимости, пока цена для клиента не названа; суммой к оплате это не показываем
    if (o.client_price == null) rows.push('<span class="flag-missing">' + esc(t("ca_price_unknown")) + "</span>");
    else if (bal > 0) rows.push('<span class="pay-owe">' + esc(t("ca_left", { s: cur(bal, c) })) + "</span>");
    else rows.push('<span class="pay-ok">' + ULA.icon("check", 14) + esc(t("pay_full")) + "</span>");
    if (isActive(o)) {
      var eta = ULA.deadlines ? ULA.deadlines.etaText(o) : "";
      if (eta) rows.push('<span class="ca-eta">' + esc(t("ca_eta", { d: eta })) + "</span>");
      else if (ULA.deadlines && ULA.deadlines.ready()) rows.push('<span class="ca-eta none">' + esc(t("ca_eta_none")) + "</span>");
    }
    return '<div class="card-facts">' + rows.join("") + "</div>";
  }

  function cardHtml(o) {
    var urls = photoThumbs(o);
    var photo = urls.length
      ? '<button type="button" class="card-photo" data-act="photo" data-i="0"><img src="' + esc(urls[0]) + '" loading="lazy" alt="">' +
        (urls.length > 1 ? "<span>+" + (urls.length - 1) + "</span>" : "") + "</button>"
      : '<div class="card-photo card-photo-empty" aria-hidden="true">' + ULA.icon("package", 24) + "</div>";
    var pa = primaryAction(o);
    // подсказка говорит о том же, что и кнопка под ней (раньше рядом стояли два разных «следующих шага»)
    var step = pa.act !== "status" && NEXT_WHY[pa.act] ? '<p class="card-step">' + esc(t(NEXT_WHY[pa.act])) + "</p>" : "";
    return '' +
      '<article class="card st-' + o.status + (ULA.bulk && ULA.bulk.has(o.id) ? " selected" : "") + '" data-id="' + esc(o.id) + '">' +
        '<div class="card-top">' +
          '<label class="sel-box"><input type="checkbox" data-sel="' + esc(o.id) + '"' + (ULA.bulk && ULA.bulk.has(o.id) ? " checked" : "") + '><span></span></label>' +
          '<span class="order-no">№ ' + esc(o.order_number) + "</span>" +
          (ULA.game ? ULA.game.ringHtml(o) : "") +
          '<span class="pill pill-dot st-' + o.status + '">' + esc(t("status_" + o.status)) + "</span>" +
        "</div>" +
        '<div class="card-main" data-act="open">' + photo +
          '<div class="card-info">' +
            "<h3>" + esc(o.product_ru) + "</h3>" +
            '<div class="card-sub"><span>' + esc(o.client_name) + "</span>" + placeHtml(o) + reqTag(o) +
              '<span class="card-date">' + fmtDate(o.order_date) + "</span></div>" +
          "</div>" +
        "</div>" +
        factsHtml(o) + '<div class="card-road">' + step + progressHtml(o) + "</div>" +   // путь заказа виден сразу (вид «Печать и путь»)
        '<div class="card-actions">' +
          // делать нечего (завершён, отменён, только просмотр) — спокойная кнопка, а не красная/чёрная
          '<button type="button" class="btn ' + (pa.act === "open" ? "card-open-btn" : "btn-primary") + '" data-act="' + pa.act + '"' + (pa.act === "open" ? "" : " data-write") + ">" + esc(pa.label) + "</button>" +
          '<details class="card-more-info">' +
            '<summary class="btn card-more-btn" title="' + esc(t("ca_details")) + '">' + ULA.icon("dots", 20) + '<span class="sr-only">' + esc(t("ca_details")) + "</span></summary>" +
            '<div class="card-more-body">' +
              payHtml(o) +
              '<div class="card-sub">' + shipTag(o) + trackTag(o) + tgTag(o) + "</div>" +
              fillWarnHtml(o) +
              cardHistoryHtml(o) +
              (o.admin_comment ? '<p class="note owner-only">' + esc(o.admin_comment) + "</p>" : "") +
              '<div class="card-more-menu">' +
                '<button type="button" class="menu-action" data-act="open">' + t("open") + "</button>" +
                '<button type="button" class="menu-action" data-act="notify" data-write>' + t("client_notify") + "</button>" +
                '<button type="button" class="menu-action" data-act="link">' + t("client_link") + "</button>" +
                '<button type="button" class="menu-action" data-act="invoice">' + t("inv_btn") + "</button>" +
                '<button type="button" class="menu-action" data-act="labels">' + t("lb_btn") + "</button>" +
                '<button type="button" class="menu-action" data-act="edit" data-write>' + t("edit") + "</button>" +
                '<button type="button" class="menu-action" data-act="status" data-write>' + t("change_status") + "</button>" +
                '<button type="button" class="menu-action menu-logout owner-only" data-act="delete" data-write>' + t("remove") + "</button>" +
              "</div>" +
            "</div>" +
          "</details>" +
        "</div>" +
      "</article>";
  }

  // Оплата в карточке: сумма, полоска «сколько оплачено», остаток и прибыль одной строкой
  function payHtml(o) {
    var c = o.client_currency, total = num(o.total_som), paid = num(o.paid_amount), bal = num(o.balance_som);
    if (!(total > 0)) {
      return '<div class="card-pay none"><span class="flag-missing">' + esc(t("no_price")) + "</span>" +
        (paid > 0 ? '<span class="pay-paid">' + esc(t("l_paid")) + " " + cur(paid, c) + "</span>" : "") + "</div>";
    }
    var pct = Math.max(0, Math.min(100, Math.round(paid / total * 100)));
    var pr = num(o.profit_som);
    return '<div class="card-pay">' +
      '<div class="pay-line"><b>' + cur(total, c) + "</b>" +
        (bal > 0 ? '<span class="pay-owe">' + esc(t("pay_owe", { s: cur(bal, c) })) + "</span>"
                 : '<span class="pay-ok">' + ULA.icon("check", 14) + esc(t("pay_full")) + "</span>") + "</div>" +
      '<div class="dt-pay' + (pct >= 100 ? " full" : "") + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="pay-meta"><span>' + esc(t("l_paid")) + " " + cur(paid, c) + "</span>" +
        (o.profit_som != null ? '<span class="owner-only pay-profit' + (pr < 0 ? " loss" : "") + '">' + esc(t("l_profit")) + " " + cur(pr, c) + "</span>" : "") +
      "</div></div>";
  }

  // ---------- Данные клиента в карточке заказа ----------
  var CLOSED = ["delivered", "cancelled"]; // завершённые заказы

  // В строке под номером заказа: город клиента или красная пометка «Нет адреса»
  // Метка «📥 Заявка»: заказ создал клиент по ссылке, ещё не обработан
  function reqTag(o) {
    return o.source === "request" && o.status === "new" ? '<span class="batch-tag req-tag">' + ULA.icon("inbox", 13) + esc(t("rq_tag")) + "</span>" : "";
  }

  // Заявка от клиента: какие важные поля байер ещё не заполнил (сохранять можно и без них — только напоминаем)
  function missingFields(o) {
    if (!o || o.source !== "request" || CLOSED.indexOf(o.status) >= 0) return [];
    var m = [];
    if (!(num(o.unit_price_cny) > 0)) m.push("rq_m_buy");
    if (!(num(o.client_price) > 0)) m.push("rq_m_sell");
    if (!o.supplier && !o.supplier_link) m.push("rq_m_supplier");
    if (!(num(o.weight_kg) > 0)) m.push("rq_m_weight");
    return m;
  }
  function missingText(m) { return m.map(function (k) { return t(k); }).join(", "); }
  function fillWarnHtml(o) {
    var m = missingFields(o);
    if (!m.length) return "";
    return '<button type="button" class="rq-fill" data-act="edit" data-write>' +
      '<span class="rq-fill-ico" aria-hidden="true">!</span>' +
      '<span class="rq-fill-txt">' + esc(t("rq_fill", { f: missingText(m) })) + "</span>" +
      '<b class="rq-fill-btn">' + esc(t("rq_fill_btn")) + "</b></button>";
  }

  // Метка «📦 Партия» на карточке заказа
  // Полоска-шкала: на каком шаге заказ (Новый → … → Выдан). У отменённого шкалы нет.
  function progressHtml(o) {
    var flow = STATUSES.filter(function (s) { return s !== "cancelled"; });
    var i = flow.indexOf(o.status);
    if (i === -1) return "";
    return '<div class="card-progress st-' + o.status + '" role="img" aria-label="' + esc(t("progress_step", { a: i + 1, b: flow.length })) + '">' +
      flow.map(function (s, k) { return '<i class="' + (k < i ? "done" : k === i ? "now" : "") + '"></i>'; }).join("") +
      '<span>' + esc(t("progress_step", { a: i + 1, b: flow.length })) + "</span></div>";
  }

  // клиент подписан на этот заказ в Telegram — статусы он получает сам
  function tgTag(o) {
    return o.tg_subs && o.tg_subs.length ? '<span class="batch-tag tg-tag" title="' + esc(t("tgc_tag_title")) + '">' + ULA.icon("send", 12) + 'Telegram</span>' : "";
  }

  function trackTag(o) {
    return o.tracking_number ? '<span class="batch-tag track-tag">' + ULA.icon("truck", 13) + esc(t("trk_short")) + "</span>" : "";
  }

  function shipTag(o) {
    if (!o.shipment_id) return "";
    var n = ULA.shipments ? ULA.shipments.name(o.shipment_id) : "";
    return '<span class="batch-tag">' + ULA.icon("truck", 13) + esc(n || t("sh_tag_short")) + "</span>";
  }

  function placeHtml(o) {
    if (o.client) return '<span class="card-place">' + esc(o.client.city) + "</span>";
    if (CLOSED.indexOf(o.status) !== -1) return "";
    return '<span class="flag-missing">' + esc(t("no_delivery_data")) + "</span>";
  }

  function telegramLink(tg) {
    // логин уже проверен базой: только латиница, цифры и _
    return '<a href="https://t.me/' + encodeURIComponent(tg) + '" target="_blank" rel="noopener">@' + esc(tg) + "</a>";
  }

  // Красивый вид номера: +996555123456 → +996 555 123 456
  function fmtPhone(phone) {
    var p = String(phone || "");
    var m;
    if ((m = p.match(/^\+996(\d{3})(\d{3})(\d{3})$/))) return "+996 " + m[1] + " " + m[2] + " " + m[3];
    if ((m = p.match(/^\+7(\d{3})(\d{3})(\d{2})(\d{2})$/))) return "+7 " + m[1] + " " + m[2] + "-" + m[3] + "-" + m[4];
    if ((m = p.match(/^\+86(\d{3})(\d{4})(\d{4})$/))) return "+86 " + m[1] + " " + m[2] + " " + m[3];
    return p;
  }

  function phoneLink(phone) {
    return '<a href="tel:' + esc(phone) + '">' + esc(fmtPhone(phone)) + "</a>";
  }

  // Блок «Данные клиента для доставки» в подробной карточке
  function clientBoxHtml(c) {
    if (!c) {
      return '<div class="client-box empty"><h4>' + esc(t("cb_title")) + "</h4><p>" + esc(t("cb_empty")) + "</p></div>";
    }
    return '<div class="client-box"><h4>' + esc(t("cb_title")) + '</h4><dl class="info">' +
      "<div><dt>" + t("l_name") + "</dt><dd>" + esc(c.name) + "</dd></div>" +
      "<div><dt>" + t("l_phone") + "</dt><dd>" + phoneLink(c.phone) + "</dd></div>" +
      (c.telegram ? "<div><dt>" + t("l_telegram") + "</dt><dd>" + telegramLink(c.telegram) + "</dd></div>" : "") +
      "<div><dt>" + t("l_city") + "</dt><dd>" + esc(c.city) + "</dd></div>" +
      (c.address ? "<div><dt>" + t("l_address") + "</dt><dd>" + esc(c.address) + "</dd></div>" : "") +
      (c.pickup_point ? "<div><dt>" + t("l_pickup") + "</dt><dd>" + esc(c.pickup_point) + "</dd></div>" : "") +
      "</dl></div>";
  }

  // =====================================================
  //  ВКЛАДКА «КЛИЕНТЫ»
  // =====================================================
  // ---------- «Назад» ----------
  // В кабинете нет своих адресов у разделов, поэтому кнопка «назад» телефона (Android), жест «назад» (iPhone в браузере)
  // и стрелка браузера раньше просто уводили с сайта. Теперь одно «назад» делает один шаг, как в приложении:
  // закрывает фото → окно → меню «Ещё» → открытый чат на телефоне → возвращает в прошлый раздел → на главный раздел.
  // Как: пока есть куда вернуться, в истории браузера лежит одна наша запись (pushState без смены адреса).
  // Нажали «назад» — браузер её снимает, мы делаем шаг и, если ещё есть куда, кладём запись снова.
  // Закрыли окно крестиком — запись остаётся; тогда следующее «назад» само уходит дальше (history.back()).
  var backNav = { armed: false, busy: false, tabs: [] };
  function backRoot() {
    if (state.limited) return "team";
    if (state.me && state.me.role === "admin" && !state.ws) return "buyers";
    return "home";
  }
  function backOpenModals() { return $$(".modal.open").filter(function (m) { return m.id !== "modal-onboard"; }); }
  function backMenuOpen() { var m = $("#section-menu"); return !!m && !m.classList.contains("hidden"); }
  function canGoBack() {
    if (!state.me || shownView !== "admin") return false;
    return $("#lightbox").classList.contains("open") || backOpenModals().length > 0 || backMenuOpen() ||
      !!(ULA.chat && ULA.chat.canBack && ULA.chat.canBack()) || !!(ULA.inbox && ULA.inbox.canBack && ULA.inbox.canBack()) || backNav.tabs.length > 0 || (!!state.tab && state.tab !== backRoot());
  }
  function armBack() {
    if (backNav.armed || !canGoBack()) return;
    try { history.pushState({ ulaBack: 1 }, ""); backNav.armed = true; } catch (e) { /* без истории — как раньше */ }
  }
  function goBack() {
    if ($("#lightbox").classList.contains("open")) { closeLightbox(); return true; }
    var open = backOpenModals();
    if (open.length) { requestClose(open[open.length - 1].id); return true; }
    if (backMenuOpen()) { closeSectionMenu(); return true; }
    if (ULA.chat && ULA.chat.canBack && ULA.chat.canBack()) { ULA.chat.back(); return true; }
    if (ULA.inbox && ULA.inbox.canBack && ULA.inbox.canBack()) { ULA.inbox.back(); return true; }   // диалог WhatsApp на телефоне
    var to = null;
    while (backNav.tabs.length && !to) { var t0 = backNav.tabs.pop(); if (t0 !== state.tab) to = t0; }
    if (!to && state.tab && state.tab !== backRoot()) to = backRoot();
    if (!to) return false;
    backNav.busy = true;
    try { switchTab(to); } finally { backNav.busy = false; }
    window.scrollTo(0, 0);
    return true;
  }
  window.addEventListener("popstate", function () {
    if (!backNav.armed) return;
    backNav.armed = false;
    if (!state.me || shownView !== "admin") return;
    if (goBack()) armBack();
    else history.back();   // наша запись была лишней (окно закрыли крестиком) — уйти туда, куда человек и хотел
  });
  // кнопка «назад» на экране (например, в чате) — тот же шаг, что и кнопка телефона
  function stepBack() { if (backNav.armed) history.back(); else goBack(); }

  function switchTab(name) {
    if (name === "exchange" && ULA.guest && ULA.guest.on()) { ULA.guest.offer("fx"); return; }   // обмен — после сохранения кабинета (файл 94)
    if (ULA.plans && ULA.plans.locked(name)) { ULA.plans.offer("pro_" + name); return; }   // раздел только на Pro (файл 87)
    var isAdmin = state.me && state.me.role === "admin";
    var chatOn = !!(ULA.chat && ULA.chat.isOn());
    if (state.limited && name !== "profile" && !(name === "chats" && chatOn)) name = "team";   // файл 69: сотрудник только со своими заказами (и «Чаты», файл 93)
    if (shownTab === "chats" && name !== "chats" && ULA.chat) ULA.chat.onLeave();
    state.tab = name === "home" || name === "inbox" || name === "clients" || name === "shop" || name === "expenses" || name === "shipments" || name === "debts" || name === "report" || name === "analytics" || name === "suppliers" || name === "quote" || name === "exchange" || name === "profile" || (name === "goals" && !!ULA.goals) || (name === "chats" && chatOn) || (name === "team" && ULA.teamwork && ULA.teamwork.isOn()) || ((name === "buyers" || name === "cargos" || name === "support" || name === "business") && isAdmin) ? name : "orders";
    if (!state.ws && state.tab !== "buyers" && state.tab !== "cargos" && state.tab !== "quote" && state.tab !== "exchange" && state.tab !== "support" && state.tab !== "business" && state.tab !== "goals") state.tab = isAdmin ? "buyers" : "orders";
    $("#tab-home").classList.toggle("hidden", state.tab !== "home");
    $("#tab-orders").classList.toggle("hidden", state.tab !== "orders");
    $("#tab-clients").classList.toggle("hidden", state.tab !== "clients");
    $("#tab-shop").classList.toggle("hidden", state.tab !== "shop");
    $("#tab-shipments").classList.toggle("hidden", state.tab !== "shipments");
    $("#tab-debts").classList.toggle("hidden", state.tab !== "debts");
    $("#tab-report").classList.toggle("hidden", state.tab !== "report");
    $("#tab-analytics").classList.toggle("hidden", state.tab !== "analytics");
    $("#tab-business").classList.toggle("hidden", state.tab !== "business");
    $("#tab-expenses").classList.toggle("hidden", state.tab !== "expenses");
    $("#tab-suppliers").classList.toggle("hidden", state.tab !== "suppliers");
    $("#tab-buyers").classList.toggle("hidden", state.tab !== "buyers");
    $("#tab-cargos").classList.toggle("hidden", state.tab !== "cargos");
    $("#tab-quote").classList.toggle("hidden", state.tab !== "quote");
    $("#tab-exchange").classList.toggle("hidden", state.tab !== "exchange");
    $("#tab-support").classList.toggle("hidden", state.tab !== "support");
    $("#tab-inbox").classList.toggle("hidden", state.tab !== "inbox");
    $("#tab-profile").classList.toggle("hidden", state.tab !== "profile");
    $("#tab-team").classList.toggle("hidden", state.tab !== "team");
    $("#tab-goals").classList.toggle("hidden", state.tab !== "goals");
    $("#tab-chats").classList.toggle("hidden", state.tab !== "chats");
    if (state.tab !== shownTab) {
      // «Назад» (кнопка телефона, жест, браузер) вернёт в прошлый раздел — см. «Назад» ниже
      if (shownTab && !backNav.busy) { backNav.tabs.push(shownTab); if (backNav.tabs.length > 20) backNav.tabs.shift(); }
      var pane = $("#tab-" + state.tab), left = ULA.motion.way($("#bottom-nav"), shownTab, state.tab, backNav.busy) === "l";
      pane.classList.toggle("from-l", !!shownTab && left); pane.classList.toggle("from-r", !!shownTab && !left);
      shownTab = state.tab; playIn(pane, "tab-in");
      plusSync();
      armBack();
    }
    $("#fab").classList.toggle("hidden", state.tab !== "orders" && state.tab !== "suppliers");
    // нижнее меню: у байера — Сегодня, Заказы, «+», Сообщения (Клиенты, Долги, Витрина — в «Ещё»); у админа — Главная, Байеры, «+», Поддержка (Обмен — в «Ещё»)
    // «plus» — круглая «+» посередине (новый заказ): есть, когда открыт свой кабинет. Порядок кнопок — как в списке.
    // админ в кабинете байера видит его разделы (Заказы, Клиенты), «Байеры» — чтобы вернуться к списку
    var plus = !!state.ws && !state.readOnly && !state.limited;
    var foreign = !!state.ws && !(state.myWs && state.myWs.id === state.ws.id);
    var bnTabs = state.limited ? (chatOn ? ["team", "chats", "profile"] : ["team", "profile"]) : !isAdmin ? ["home", "orders", "plus", chatOn ? "chats" : "inbox"]
      : foreign ? (plus ? ["orders", "clients", "plus", "buyers"] : ["home", "orders", "clients", "buyers"])
      : plus ? ["home", "buyers", "plus", "support"] : state.ws ? ["home", "buyers", "support", "exchange"] : ["buyers", "support", "exchange", "quote"];
    $$("#bottom-nav [data-tab]").forEach(function (b) {
      var i = bnTabs.indexOf(b.getAttribute("data-tab"));
      b.classList.toggle("hidden", i === -1);
      b.style.order = i;
    });
    $("#bn-plus").style.order = bnTabs.indexOf("plus");
    $("#bn-more").style.order = 9;
    $("#bn-plus").classList.toggle("hidden", !plus);
    plusSync();
    $("#bottom-nav").classList.toggle("has-plus", plus);
    setTimeout(function () { ULA.motion.glide($("#bottom-nav")); }, 0);   // подложка едет, когда отмечен новый раздел
    // в «Ещё» на телефоне не повторяем то, что уже есть на нижней панели
    $$(".section-menu .tab[data-tab]").forEach(function (b) {
      b.classList.toggle("in-bn", bnTabs.indexOf(b.getAttribute("data-tab")) !== -1);
    });
    refreshMenuGroups();
    $$(".tab").forEach(function (b) {
      // «Отчёт» открывается из «Аналитики», в меню подсвечиваем «Аналитику».
      // «Сообщения» (WhatsApp) при включённых «Чатах» — часть «Чатов»: подсвечиваем «Чаты»
      var on = b.getAttribute("data-tab") === (state.tab === "report" ? "analytics" : state.tab === "inbox" && chatOn ? "chats" : state.tab);
      b.classList.toggle("active", on);
      if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
    });
    closeSectionMenu();
    if (state.tab !== "orders" && ULA.bulk && ULA.bulk.isOn()) ULA.bulk.off();
    window.scrollTo(0, 0);
    if (state.tab === "clients" && db && state.ws) loadClients();
    if (state.tab === "suppliers" && db && state.ws) loadSuppliers();
    if (state.tab === "buyers" && db) loadBuyers();
    if (state.tab === "cargos") ULA.admincargo.open().catch(handleError);
    if (state.tab === "quote") ULA.quote.open();
    if (state.tab === "profile") ULA.profile.open();
    if (state.tab === "team" && ULA.teamwork) ULA.teamwork.open();
    if (state.tab === "goals" && ULA.goals && db) ULA.goals.open();
    if (state.tab === "chats" && ULA.chat) ULA.chat.open();
    if (state.tab === "home" && ULA.goals && db) ULA.goals.home();   // «Фокус дня» на Главной
    if (ULA.profile) ULA.profile.refreshCard();
    if (state.tab === "exchange" && db) ULA.exchange.open();
    if (ULA.jarvis) ULA.jarvis.sync();   // кнопка «Помощник ULA» в шапке (js/jarvis.js)
    if (state.tab === "shop" && db && state.ws) ULA.shop.open();
    if (state.tab === "shipments") { ULA.shipments.open(); ULA.cargoPub.openLinks(); }
    if (state.tab === "debts") ULA.debts.open();
    if (state.tab === "report") ULA.report.open();
    if (state.tab === "analytics") ULA.analytics.open();
    if (state.tab === "business") ULA.business.open();
    if (ULA.inbox) ULA.inbox.fit();
    if (state.tab === "inbox") ULA.inbox.open().catch(handleError);
    if (state.tab === "home") ULA.inbox.welcome().catch(handleError);
    if (state.tab === "expenses" && db && state.ws) ULA.expenses.open();
    if (state.tab === "support" && db) ULA.support.loadThreads();
    updateSectionMenuLabel();
  }

  // Подпись на кнопке меню = название открытого раздела
  function updateSectionMenuLabel() {
    var label = $("#section-menu-label"), active = $(".section-menu .tab.active");
    // название раздела без красной цифры (она лежит в отдельном <span>)
    var name = active && (active.querySelector(document.body.classList.contains("is-admin") ? "[data-i18n]" : "[data-i18n]:not(.nav-for-admin)") || active);
    if (label) label.textContent = name ? name.textContent.trim() : t("nav_menu");
    // значок открытого раздела в цвете его группы (Главное — синий, Деньги — зелёный, Ещё — фиолетовый)
    var ico = $("#section-menu-ico");
    if (ico && ULA.icon) {
      var tab = state.tab === "report" ? "analytics" : state.tab;
      var ICONS = { home: "home", exchange: "swap", orders: "package", clients: "users", shop: "store", debts: "wallet", analytics: "chart", expenses: "receipt", quote: "calc",
        suppliers: "factory", shipments: "truck", buyers: "id", cargos: "truck", business: "pie", inbox: "message", support: "lifebuoy", profile: "id", goals: "target", chats: "message" };
      ico.innerHTML = ULA.icon(ICONS[tab] || "package", 17);
      ico.className = "section-menu-ico g-" + ((active && active.getAttribute("data-group")) || "main");
    }
  }

  // Необязательные разделы меню («Партии», «Поставщики»): по умолчанию «Партии» спрятаны, пока ими не пользуются
  function optionalTabs() {
    function stored(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
    var hasShipments = !!(ULA.shipments && ULA.shipments.count && ULA.shipments.count() > 0);
    var sh = stored("ula_show_shipments");
    return { shipments: sh === "1" || (sh === null && (hasShipments || (ULA.shipload && ULA.shipload.ready().length > 1))), suppliers: stored("ula_show_suppliers") !== "0" };
  }
  // ---------- Установить на телефон (как приложение) ----------
  // Android/Chrome: браузер сам предлагает установку — показываем его окно по нашей кнопке.
  // iPhone: такого окна нет — показываем, куда нажать («Поделиться» → «На экран Домой»).
  // Уже установлено (открыто с иконки) — кнопки нет.
  var installEvt = null;
  window.addEventListener("beforeinstallprompt", function (e) { e.preventDefault(); installEvt = e; updateInstallBtn(); });
  window.addEventListener("appinstalled", function () { installEvt = null; updateInstallBtn(); toast(t("pwa_done"), "ok"); });
  function isStandalone() {
    return (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) || window.navigator.standalone === true;
  }
  function isIOS() {
    var ua = navigator.userAgent || "";
    return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  }
  // открыто в приложении ULA Factory (iPhone, mobile/) — оно дописывает метку в строку браузера
  function isApp() { return /ULAFactoryApp/.test(navigator.userAgent || ""); }
  function isPhone() { return (navigator.maxTouchPoints || 0) > 0 || /Android|iPhone|iPad/.test(navigator.userAgent || ""); }
  function updateInstallBtn() {
    var b = $("#install-btn");
    if (b) b.classList.toggle("hidden", isStandalone() || !(installEvt || isPhone()));
  }
  function bindInstall() {
    updateInstallBtn();
    $("#install-btn").addEventListener("click", async function () {
      closeSectionMenu();
      if (installEvt) {
        installEvt.prompt();
        try { await installEvt.userChoice; } catch (e) { /* ignore */ }
        installEvt = null;
        updateInstallBtn();
        return;
      }
      var steps = isIOS() ? ["pwa_ios1", "pwa_ios2", "pwa_ios3"] : ["pwa_and1", "pwa_and2", "pwa_and3"];
      $("#pwa-steps").innerHTML = steps.map(function (k) { return "<li>" + esc(t(k)) + "</li>"; }).join("");
      openModal("modal-install");
    });
  }

  // ---------- Простой режим ----------
  // Новичку в меню только главное: Заказы, Клиенты, Витрина, Долги. На странице заказов
  // «Что сделать сегодня» стоит первым и раскрыт, лишние кнопки (Выбрать, Из Excel) спрятаны. Остальное — кнопкой «Показать все разделы»
  // в меню или галочкой в настройках. Решение запоминается для каждого человека на этом устройстве.
  // Кто уже работает (15+ заказов), у того меню не меняется. У админа простого режима нет.
  // Выбор хранится в профиле (файл 55) и действует на всех устройствах; в браузере остаётся копия на случай, если базы нет.
  // Решение «по числу заказов» принимается ОДИН раз, только пока ничего не выбрано, и явный выбор не заменяет.
  var SIMPLE_TABS = ["home", "chats", "inbox", "orders", "clients", "team", "goals", "shop", "debts", "profile"];   // team — задачи команды (файлы 67–68), без них пункт скрыт
  function simpleKey() { return "ula_simple_" + ((state.me && state.me.id) || ""); }
  function isSimple() {
    if (!state.me || state.me.role === "admin") return false;
    var p = ULA.daily && ULA.daily.prefs();
    if (p && p.ready && p.simple !== null && p.simple !== undefined) return !!p.simple;
    try { return localStorage.getItem(simpleKey()) === "1"; } catch (e) { return false; }
  }
  function setSimple(on) {
    try { localStorage.setItem(simpleKey(), on ? "1" : "0"); } catch (e) { /* без хранилища — не страшно */ }
    if (ULA.daily) ULA.daily.savePrefs(on, true);   // явный выбор человека
    var p = ULA.daily && ULA.daily.prefs();
    if (p && p.ready) { p.simple = !!on; p.explicit = true; }
    applySimpleMode();
  }
  function decideSimple() {
    if (!state.me || state.me.role === "admin" || state.readOnly) return;
    var p = ULA.daily && ULA.daily.prefs();
    var auto = state.orders.length < 15;
    try {
      if (p && p.ready) {
        if (p.simple === null || p.simple === undefined) {
          ULA.daily.savePrefs(auto, false);   // только в пустой профиль, как «по умолчанию», а не как выбор
          p.simple = auto; p.explicit = false;
        }
        localStorage.setItem(simpleKey(), p.simple ? "1" : "0");
      } else if (localStorage.getItem(simpleKey()) === null) localStorage.setItem(simpleKey(), auto ? "1" : "0");
    } catch (e) { /* ignore */ }
  }
  function applySimpleMode() {
    var on = isSimple();
    document.body.classList.toggle("simple-mode", on);
    $$(".section-menu .tab").forEach(function (b) {
      var tab = b.getAttribute("data-tab");
      // выключенный обмен с незавершёнными сделками или спорами остаётся в меню и в простом режиме
      var held = tab === "exchange" && ULA.daily && ULA.daily.exchangeHeld();
      b.classList.toggle("simple-hidden", on && !held && SIMPLE_TABS.indexOf(tab) === -1);
    });
    if (ULA.daily) ULA.daily.applyModules();
    refreshMenuGroups();
    var btn = $("#simple-btn");
    if (btn) {
      btn.classList.toggle("hidden", !state.me || state.me.role === "admin");
      btn.querySelector("span").textContent = t(on ? "sm_show_all" : "sm_simple");
    }
    var cb = $("#s-simple");
    if (cb) cb.checked = on;
    var as = $("#assistant");
    if (as) {
      var asc = null;
      try { asc = localStorage.getItem("cc_as_collapsed"); } catch (e) { /* ignore */ }
      if (asc === null) { as.classList.toggle("collapsed", !on); $("#as-toggle").setAttribute("aria-expanded", String(on)); }
    }
    if (on && SIMPLE_TABS.indexOf(state.tab) === -1 && state.tab !== "report" && !(state.tab === "exchange" && ULA.daily && ULA.daily.exchangeHeld())) switchTab("home");
  }

  // Заголовок группы прячем, если в ней не осталось видимых разделов (простой режим, права, выключенные модули).
  // mg-bn — все её разделы уже на нижней панели телефона: тогда группа не нужна только в «Ещё» на телефоне.
  function refreshMenuGroups() {
    var bn = $$(".section-menu .tab.in-bn"), folded = $$(".section-menu .tab.mg-hidden");
    bn.forEach(function (b) { b.classList.toggle("in-bn", false); });
    folded.forEach(function (b) { b.classList.remove("mg-hidden"); });   // свёрнутая группа — не пустая
    var vis = {};
    $$(".section-menu .tab[data-group]").forEach(function (b) {
      if (b.classList.contains("menu-profile") || getComputedStyle(b).display === "none") return;
      var k = b.getAttribute("data-group");
      vis[k] = vis[k] || { all: 0, bn: 0 };
      vis[k].all++;
      if (bn.indexOf(b) !== -1) vis[k].bn++;
    });
    bn.forEach(function (b) { b.classList.toggle("in-bn", true); });
    folded.forEach(function (b) { b.classList.add("mg-hidden"); });
    $$("[data-group-toggle]").forEach(function (g) {
      var v = vis[g.getAttribute("data-group-toggle")];
      g.classList.toggle("simple-hidden", !v);
      g.classList.toggle("mg-bn", !!v && v.bn === v.all);
    });
  }

  // Все группы меню раскрыты: разделы видны сразу, ничего не прячется под заголовком.
  // Заголовки групп — просто подписи (Работа, Китай, Деньги, Ещё, Инструменты).
  function openMenuGroupOf() { /* группы больше не сворачиваются */ }
  function initMenuAccordion() {
    $$("[data-group-toggle]").forEach(function (g) { g.classList.toggle("closed", false); });
  }

  function applyOptionalTabs() {
    var o = optionalTabs();
    var a = $('.section-menu .tab[data-tab="shipments"]'), b = $('.section-menu .tab[data-tab="suppliers"]');
    if (a) a.classList.toggle("hidden", !o.shipments);
    if (b) b.classList.toggle("hidden", !o.suppliers);
  }

  function closeSectionMenu() {
    var menu = $("#section-menu"), button = $("#section-menu-btn");
    if (!menu || !button) return;
    menu.classList.add("hidden");
    button.setAttribute("aria-expanded", "false");
  }

  // Загружаем всех клиентов вместе с номерами их заказов
  async function loadClients() {
    state.clientsLoading = true;
    $("#clients-loading").classList.remove("hidden");
    var rows = [];
    try {
      for (var from = 0; ; from += 1000) {
        // файл 52: тут и «клиенты без адреса» (их создаёт каждый заказ); в списке их прячет фильтр, но поиск и правка работают
        var res = await db.from("clients")
          .select("id, name, phone, telegram, city, address, pickup_point, created_at, orders(id, order_number, status, order_date)")
          .eq("workspace_id", state.ws.id)
          .order("created_at", { ascending: false }).range(from, from + 999);
        if (res.error) throw res.error;
        rows = rows.concat(res.data);
        if (res.data.length < 1000) break;
      }
      state.clients = rows;
    } catch (err) {
      handleError(err);
    }
    state.clientsLoading = false;
    $("#clients-loading").classList.add("hidden");
    renderClients();
    if (ULA.clientlinks) ULA.clientlinks.refreshBadge();   // «Совпадения (N)» (файл 52)
  }

  // Поиск по имени, телефону (можно вводить только цифры) и Telegram
  function filteredClients() {
    var q = state.clientsQ.trim().toLowerCase();
    if (!q) {
      if (state.clientsAll) return state.clients;
      var withCard = state.clients.filter(function (c) { return !!c.city; });
      // ни у кого ещё нет адреса — показываем всех, а не пустой экран «Ничего не найдено»
      return withCard.length ? withCard : state.clients;
    }
    var qDigits = q.replace(/\D/g, "");
    return state.clients.filter(function (c) {   // поиск идёт по всем клиентам, в том числе без адреса
      if (String(c.name).toLowerCase().indexOf(q) !== -1) return true;
      if (c.telegram && c.telegram.toLowerCase().indexOf(q.replace(/^@/, "")) !== -1) return true;
      return qDigits.length >= 3 && String(c.phone || "").replace(/\D/g, "").indexOf(qDigits) !== -1;
    });
  }

  function renderClients() {
    var box = $("#clients");
    var empty = $("#clients-empty");
    if (state.clientsLoading) return;
    var nb = $("#clients-nocard-btn");
    if (nb) {
      var nStub = state.clients.filter(function (c) { return !c.city; }).length;
      nb.classList.toggle("hidden", !nStub || nStub === state.clients.length);   // у всех нет адреса — кнопка не нужна
      nb.querySelector("span").textContent = t(state.clientsAll ? "cl_hide_nocard" : "cl_show_nocard", { n: nStub });
    }

    if (!state.clients.length) {
      box.innerHTML = "";
      $("#clients-count").textContent = "";
      empty.innerHTML = "<strong>" + esc(t("clients_empty_title")) + "</strong><br>" + esc(t("clients_empty_text"));
      empty.classList.remove("hidden");
      return;
    }
    var list = filteredClients();
    $("#clients-count").textContent = t("clients_count", { n: list.length });
    if (!list.length) {
      box.innerHTML = "";
      empty.textContent = t("nothing_found");
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    // долг клиента — тем же расчётом, что раздел «Долги» (только заказы с ценой для клиента, по валютам)
    clientDebts = {};
    if (ULA.debts && ULA.debts._collect) ULA.debts._collect().forEach(function (g) { if (g.clientId) clientDebts[g.clientId] = g; });
    box.innerHTML = list.map(clientRowHtml).join("");
  }

  // =====================================================
  //  КОНТАКТЫ WeChat (раньше «Поставщики», файл 91): тип, «чем занимается», фильтры, быстрое добавление.
  //  База без файла 91 — работаем по-старому (state.contactsV2 = false): новых полей нет, они спрятаны.
  // =====================================================
  var CT_KINDS = ["supplier", "shop", "cargo", "warehouse", "agent", "person", "other"];
  var CT_OLD_COLS = "id, name, contact_person, phone, wechat, supplier_link, city, category, address, notes, created_at";
  function wxKey(v) { return String(v || "").trim().toLowerCase(); }
  function ctKindOf(s) { return CT_KINDS.indexOf(s.kind) === -1 ? "supplier" : s.kind; }
  function ctRoleKey(v) { return String(v || "").trim().toLowerCase(); }
  function ctWhen(s) { return s.updated_at || s.created_at || ""; }

  async function loadSuppliers() {
    state.suppliersLoading = true;
    $("#suppliers-loading").classList.remove("hidden");
    try {
      var sel = function (cols) { return db.from("suppliers").select(cols).eq("workspace_id", state.ws.id).order("name", { ascending: true }); };
      var isCol = function (er) { return !!er && (er.code === "42703" || /column/i.test(er.message || "")); };
      var v2cols = CT_OLD_COLS + ", kind, role, met_at, is_friend, source, updated_at";
      var res = await sel(v2cols + ", photos");
      state.ctPhotos = state.contactsV2 = !res.error;
      if (isCol(res.error)) { res = await sel(v2cols); state.contactsV2 = !res.error; }   // файл 92 ещё не запущен
      if (isCol(res.error)) res = await sel(CT_OLD_COLS);                                   // файл 91 ещё не запущен
      if (res.error) throw res.error;
      state.suppliers = res.data || [];
      if (state.ctPhotos) await ctSignThumbs();
    } catch (err) {
      handleError(err);
    }
    state.suppliersLoading = false;
    $("#suppliers-loading").classList.add("hidden");
    $("#supplier-options").innerHTML = state.suppliers.map(function (s) {
      return '<option value="' + esc(s.name) + '"></option>';
    }).join("");
    ctToggleV2();
    renderSuppliers();
  }
  function ctToggleV2() {
    $$(".ct-v2").forEach(function (el) { el.classList.toggle("hidden", !state.contactsV2); });
    $$(".ct-ph").forEach(function (el) { el.classList.toggle("hidden", !state.ctPhotos); });
  }

  // ---------- фото контактов (файл 92): закрытое хранилище, временные ссылки на час ----------
  var CT_BUCKET = "contact-photos", CT_MAX_PHOTOS = 3;
  function ctPhotosOf(s) { return state.ctPhotos && s && Array.isArray(s.photos) ? s.photos : []; }
  function ctUrl(p) { var x = state.ctUrls[p]; return x && Date.now() - x.at < 50 * 60 * 1000 ? x.u : ""; }
  async function ctSign(paths) {
    var need = paths.filter(function (p, i) { return p && !ctUrl(p) && paths.indexOf(p) === i; });
    if (!need.length) return;
    try {
      var r = await db.storage.from(CT_BUCKET).createSignedUrls(need, 3600);
      (r.data || []).forEach(function (x) { if (x && x.signedUrl && !x.error) state.ctUrls[x.path] = { u: x.signedUrl, at: Date.now() }; });
    } catch (e) { console.warn("contact photos", e); }
  }
  // для списка — маленькие копии; если маленькой нет, берём само фото
  async function ctSignThumbs() {
    var firsts = state.suppliers.map(function (s) { return ctPhotosOf(s)[0]; }).filter(Boolean);
    await ctSign(firsts.map(function (p) { return thumbPath(p) || p; }));
    var missed = firsts.filter(function (p) { return !ctUrl(thumbPath(p) || p); });
    if (missed.length) await ctSign(missed);
  }
  function ctThumbUrl(p) { return ctUrl(thumbPath(p) || p) || ctUrl(p); }
  async function ctUploadPhoto(file) {
    var main = await shrinkImage(file, 1200, 200 * 1024);
    var small = await shrinkImage(file, 240, 20 * 1024, true);
    var type = main && main.type;
    if (type !== "image/webp" && type !== "image/jpeg") throw { ctPhoto: true };
    var base = state.ws.id + "/" + String(uid()).replace(/-/g, "").toLowerCase().slice(0, 32);
    var path = base + "_m." + (type === "image/webp" ? "webp" : "jpg");
    var up = await db.storage.from(CT_BUCKET).upload(path, main, { contentType: type, upsert: false });
    if (up.error) throw up.error;
    if (small && small.type === "image/jpeg") {
      var upT = await db.storage.from(CT_BUCKET).upload(base + "_t.jpg", small, { contentType: "image/jpeg", upsert: false });
      if (upT.error) console.warn("contact thumb", upT.error);   // без маленькой копии фото всё равно работает
    }
    return path;
  }
  function ctRemovePhotos(paths) {
    if (!paths.length) return;
    Promise.resolve(db.storage.from(CT_BUCKET).remove(withThumbs(paths))).catch(function () { /* не мешает работе */ });
  }
  async function ctOpenPhotos(s) {
    var ps = ctPhotosOf(s);
    if (!ps.length) return;
    await ctSign(ps);
    var urls = ps.map(function (p) { return ctUrl(p) || ctThumbUrl(p); }).filter(Boolean);
    if (urls.length) openLightbox(urls, 0); else toast(t("error_generic"), "error");
  }
  function ctInitials(name) {
    var first = function (x) { var m = /[\p{L}\p{N}]/u.exec(x); return m ? m[0] : ""; };
    var w = String(name || "").split(/\s+/).map(first).filter(Boolean);
    return ((w[0] || "?") + (w[1] || "")).toUpperCase();
  }
  function ctAvaHtml(s) {
    var ps = ctPhotosOf(s), u = ps.length ? ctThumbUrl(ps[0]) : "";
    if (u) return '<button type="button" class="ct-ava" data-ct-photos="' + esc(s.id) + '" title="' + esc(t("ct_photo_open")) + '"><img src="' + esc(u) + '" alt="" loading="lazy">' +
      (ps.length > 1 ? '<span class="ct-ava-n">' + ps.length + "</span>" : "") + "</button>";
    return '<span class="ct-ava ct-ava-txt' + (state.contactsV2 ? " ct-k-" + ctKindOf(s) : "") + '" aria-hidden="true">' + esc(ctInitials(s.name)) + "</span>";
  }

  // «Чем занимается»: свои варианты (по частоте) + подсказки по умолчанию
  function ctRoles() {
    var seen = {}, out = [];
    state.suppliers.forEach(function (s) {
      var k = ctRoleKey(s.role);
      if (!k) return;
      if (!seen[k]) { seen[k] = { name: s.role.trim(), n: 0 }; out.push(seen[k]); }
      seen[k].n++;
    });
    return out.sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); });
  }

  function ctOrdersOf(s) {
    var wx = wxKey(s.wechat), nm = wxKey(s.name);
    return (state.orders || []).filter(function (o) {
      return wx ? wxKey(o.supplier_wechat) === wx : !!nm && wxKey(o.supplier) === nm;
    });
  }

  function ctChipsHtml(items, active, attr) {
    return items.map(function (c) {
      return '<button type="button" class="chip' + (c.key === active ? " active" : "") + '" ' + attr + '="' + esc(c.key) + '" aria-pressed="' + (c.key === active) + '">' +
        esc(c.label) + " <b>" + c.n + "</b></button>";
    }).join("");
  }

  function renderSuppliers() {
    var box = $("#suppliers");
    var empty = $("#suppliers-empty");
    if (state.suppliersLoading) return;
    var all = state.suppliers;
    var kind = state.suppliersKind || "all", role = state.suppliersRole || "";
    // фильтр «Кто это»: только типы, которые есть; «Чем занимается» — самые частые
    var kindCount = {};
    all.forEach(function (s) { var k = ctKindOf(s); kindCount[k] = (kindCount[k] || 0) + 1; });
    if (kind !== "all" && !kindCount[kind]) kind = state.suppliersKind = "all";
    var kindsBox = $("#ct-kinds"), rolesBox = $("#ct-roles");
    var kinds = [{ key: "all", label: t("ct_all"), n: all.length }].concat(CT_KINDS.filter(function (k) { return kindCount[k]; })
      .map(function (k) { return { key: k, label: t("ct_kind_" + k), n: kindCount[k] }; }));
    kindsBox.innerHTML = state.contactsV2 && kinds.length > 2 ? ctChipsHtml(kinds, kind, "data-ct-kind") : "";
    kindsBox.classList.toggle("hidden", !kindsBox.innerHTML);
    var roles = ctRoles().filter(function (r) { return kind === "all" || all.some(function (s) { return ctKindOf(s) === kind && ctRoleKey(s.role) === ctRoleKey(r.name); }); });
    if (role && !roles.some(function (r) { return ctRoleKey(r.name) === role; })) role = state.suppliersRole = "";
    rolesBox.innerHTML = state.contactsV2 && roles.length ? ctChipsHtml(roles.slice(0, 16).map(function (r) { return { key: ctRoleKey(r.name), label: r.name, n: r.n }; }), role, "data-ct-role") : "";
    rolesBox.classList.toggle("hidden", !rolesBox.innerHTML);
    $("#ct-role-options").innerHTML = ctRoles().map(function (r) { return r.name; })
      .concat(String(t("ct_roles_default")).split("|")).filter(function (v, i, arr) {
        return v && arr.map(ctRoleKey).indexOf(ctRoleKey(v)) === i;
      }).map(function (v) { return '<option value="' + esc(v) + '"></option>'; }).join("");

    var q = state.suppliersQ.trim().toLowerCase(), q2 = q.replace(/\s+/g, "");
    var list = all.filter(function (s) {
      if (kind !== "all" && ctKindOf(s) !== kind) return false;
      if (role && ctRoleKey(s.role) !== role) return false;
      if (!q) return true;
      var hay = [s.name, s.contact_person, s.phone, s.wechat, s.city, s.category, s.role, s.met_at, s.address, s.notes, s.supplier_link,
        state.contactsV2 ? t("ct_kind_" + ctKindOf(s)) : ""].filter(Boolean).join(" ").toLowerCase();
      // каждое слово где угодно («гуанчжоу водитель», «aigul gz»), или запрос без пробелов («138 0013» = «1380013»)
      return q.split(/\s+/).every(function (w) { return hay.indexOf(w) !== -1; }) || (q2 && hay.replace(/\s+/g, "").indexOf(q2) !== -1);
    }).sort(function (a, b) { return ctWhen(b) < ctWhen(a) ? -1 : ctWhen(b) > ctWhen(a) ? 1 : 0; });
    $("#suppliers-count").textContent = all.length ? t("suppliers_count", { n: list.length }) : "";
    if (!all.length) {
      box.innerHTML = "";
      empty.innerHTML = "<strong>" + esc(t("suppliers_empty_title")) + "</strong><br>" + esc(t("suppliers_empty_text"));
      empty.classList.remove("hidden");
      return;
    }
    if (!list.length) {
      box.innerHTML = "";
      empty.textContent = t("nothing_found");
      empty.classList.remove("hidden");
      return;
    }
    empty.classList.add("hidden");
    box.innerHTML = list.map(ctRowHtml).join("");
  }

  function ctRowHtml(s) {
    var link = safeUrl(s.supplier_link), v2 = state.contactsV2, n = ctOrdersOf(s).length;
    var sub = [v2 ? s.role : "", s.category, s.city].filter(Boolean).join(" · ");
    return '<article class="client-row supplier-row ct-row" data-ct-id="' + esc(s.id) + '"><div class="ct-head">' + ctAvaHtml(s) + '<div class="ct-head-t"><div class="client-row-name">' + esc(s.name) +
      (v2 ? ' <span class="ct-kind ct-k-' + ctKindOf(s) + '">' + esc(t("ct_kind_" + ctKindOf(s))) + "</span>" : "") +
      '</div><div class="client-row-date">' + esc(sub || "—") + "</div>" +
      (v2 && s.source === "order" ? '<div class="fine-print">' + esc(t("ct_from_order")) + "</div>" : "") + "</div></div>" +
      '<div class="client-row-contacts">' +
        (s.wechat ? '<button type="button" class="btn btn-sm ct-copy" data-ct-copy="' + esc(s.id) + '" title="' + esc(t("ct_copy")) + '">' +
          '<span class="ct-copy-l">WeChat</span><b data-raw>' + esc(s.wechat) + '</b><span class="ct-copy-i" aria-hidden="true">⧉</span></button>' : "") +
        (v2 && s.wechat ? '<button type="button" class="ct-friend' + (s.is_friend ? " on" : "") + '" data-write data-ct-friend="' + esc(s.id) + '" aria-pressed="' + !!s.is_friend + '">' +
          esc(t(s.is_friend ? "ct_friend_on" : "ct_friend_off")) + "</button>" : "") +
        (s.contact_person ? "<span>" + esc(s.contact_person) + "</span>" : "") +
        (s.phone ? phoneLink(s.phone) : "") + "</div>" +
      '<div class="client-row-place">' + (v2 && s.met_at ? "<span>" + esc(t("ct_met_show", { v: s.met_at })) + "</span>" : "") +
        (s.address ? "<span>" + esc(s.address) + "</span>" : "") +
        (link ? '<a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(t("l_link")) + "</a>" : "") +
        (s.notes ? '<p class="fine-print">' + esc(s.notes) + "</p>" : "") + "</div>" +
      '<div class="client-row-orders">' +
        (n ? '<button type="button" class="btn" data-ct-orders="' + esc(s.id) + '">' + esc(t("ct_orders", { n: n })) + "</button>" : "") +
        '<button type="button" class="btn" data-write data-supplier-edit="' + esc(s.id) + '">' + esc(t("edit")) + "</button>" +
        '<button type="button" class="btn btn-danger owner-only" data-write data-supplier-delete="' + esc(s.id) + '">' + esc(t("remove")) + "</button></div></article>";
  }

  function onContactsClick(e) {
    var b;
    if ((b = e.target.closest("[data-ct-kind]"))) { state.suppliersKind = b.getAttribute("data-ct-kind"); state.suppliersRole = ""; return renderSuppliers(); }
    if ((b = e.target.closest("[data-ct-role]"))) { var r = b.getAttribute("data-ct-role"); state.suppliersRole = state.suppliersRole === r ? "" : r; return renderSuppliers(); }
    var id = (b = e.target.closest("[data-ct-photos], [data-ct-copy], [data-ct-friend], [data-ct-orders], [data-supplier-edit], [data-supplier-delete]")) &&
      (b.getAttribute("data-ct-photos") || b.getAttribute("data-ct-copy") || b.getAttribute("data-ct-friend") || b.getAttribute("data-ct-orders") || b.getAttribute("data-supplier-edit") || b.getAttribute("data-supplier-delete"));
    if (!id) return;
    var s = state.suppliers.filter(function (x) { return x.id === id; })[0];
    if (!s) return;
    if (b.hasAttribute("data-ct-photos")) return ctOpenPhotos(s);
    if (b.hasAttribute("data-ct-copy")) return copyText(s.wechat).then(function (okc) { toast(t(okc ? "ct_copied" : "error_generic"), okc ? "ok" : "error"); });
    if (b.hasAttribute("data-ct-friend")) return toggleFriend(s);
    if (b.hasAttribute("data-ct-orders")) {
      switchTab("orders");
      state.q = s.wechat || s.name; state.limit = PAGE_SIZE;
      $("#search").value = state.q;
      return renderOrders();
    }
    if (b.hasAttribute("data-supplier-edit")) return openSupplierForm(id);
    if (b.hasAttribute("data-supplier-delete")) return deleteSupplier(id);
  }

  async function toggleFriend(s) {
    if (state.readOnly || !state.contactsV2) return;
    var was = !!s.is_friend;
    s.is_friend = !was; renderSuppliers();
    try {
      var res = await db.from("suppliers").update({ is_friend: !was, updated_at: new Date().toISOString() }).eq("id", s.id);
      if (res.error) throw res.error;
    } catch (err) {
      s.is_friend = was; renderSuppliers();
      handleError(err);
    }
  }

  // ---------- форма контакта ----------
  var CT_MORE = ["#sp-contact", "#sp-phone", "#sp-city", "#sp-category", "#sp-met", "#sp-link", "#sp-address", "#sp-notes"];
  function ctSetKind(k) {
    state.ctFormKind = CT_KINDS.indexOf(k) === -1 ? "supplier" : k;
    $$("#sp-kind [data-k]").forEach(function (b) {
      var on = b.getAttribute("data-k") === state.ctFormKind;
      b.classList.toggle("active", on); b.setAttribute("aria-pressed", String(on));
    });
  }

  function openSupplierForm(id, keep) {
    var s = id ? state.suppliers.filter(function (item) { return item.id === id; })[0] : null;
    state.supplierEditing = s || null;
    $("#supplier-form-title").textContent = t(s ? "edit" : "supplier_add");
    $("#sp-kind").innerHTML = CT_KINDS.map(function (k) {
      return '<button type="button" class="chip" data-k="' + k + '" aria-pressed="false">' + esc(t("ct_kind_" + k)) + "</button>";
    }).join("");
    var keepMet = keep && !s ? $("#sp-met").value : "";
    $("#sp-paste").value = "";
    $("#sp-name").value = s ? s.name || "" : "";
    $("#sp-contact").value = s ? s.contact_person || "" : "";
    $("#sp-phone").value = s ? s.phone || "" : "";
    $("#sp-wechat").value = s ? s.wechat || "" : "";
    $("#sp-city").value = s ? s.city || "" : "";
    $("#sp-category").value = s ? s.category || "" : "";
    $("#sp-link").value = s ? s.supplier_link || "" : "";
    $("#sp-address").value = s ? s.address || "" : "";
    $("#sp-notes").value = s ? s.notes || "" : "";
    $("#sp-role").value = s ? s.role || "" : (!keep && state.suppliersRole ? (ctRoles().filter(function (r) { return ctRoleKey(r.name) === state.suppliersRole; })[0] || {}).name || "" : "");
    $("#sp-met").value = s ? s.met_at || "" : keepMet;
    $("#sp-friend").checked = !!(s && s.is_friend);
    ctSetKind(s ? ctKindOf(s) : keep ? state.ctFormKind : state.suppliersKind && state.suppliersKind !== "all" ? state.suppliersKind : "supplier");
    $("#sp-more").open = !!s && CT_MORE.some(function (sel) { return $(sel).value.trim(); });
    $("#supplier-save-more").classList.toggle("hidden", !!s);
    ctFormPhotosReset(s);
    ctToggleV2();
    ctCheckDup();
    if (!keep) openModal("modal-supplier");
    setTimeout(function () { var f = $(s ? "#sp-name" : "#sp-wechat"); if (f && window.matchMedia("(pointer: fine)").matches) f.focus(); }, 60);
  }

  // фото в форме: keep — уже сохранённые пути, add — новые файлы (загрузятся при «Сохранить»), removed — убрать из хранилища
  function ctFormPhotosReset(s) {
    (state.ctForm.add || []).forEach(function (a) { try { URL.revokeObjectURL(a.url); } catch (e) { /* ignore */ } });
    state.ctForm = { keep: ctPhotosOf(s).slice(), add: [], removed: [] };
    ctRenderFormPhotos();
  }
  function ctRenderFormPhotos() {
    var f = state.ctForm, n = f.keep.length + f.add.length;
    var tile = function (src, key) {
      return '<div class="ct-ph-tile">' + (src ? '<img src="' + esc(src) + '" alt="">' : '<span class="ct-ph-empty" aria-hidden="true">…</span>') +
        '<button type="button" class="ct-ph-del" data-ph-del="' + key + '" title="' + esc(t("ct_photo_del")) + '" aria-label="' + esc(t("ct_photo_del")) + '">×</button></div>';
    };
    $("#sp-photos").innerHTML = f.keep.map(function (p, i) { return tile(ctThumbUrl(p), "k" + i); }).join("") +
      f.add.map(function (a, i) { return tile(a.url, "a" + i); }).join("") +
      (n < CT_MAX_PHOTOS ? '<label class="ct-ph-add" for="sp-photo-input"><span aria-hidden="true">+</span>' + esc(t("ct_photo_add")) + "</label>" : "");
  }
  function isImageFile(x) { return /^image[/]/.test((x && x.type) || ""); }
  function ctAddPhotoFiles(files) {
    var f = state.ctForm, room = CT_MAX_PHOTOS - f.keep.length - f.add.length, imgs = Array.prototype.filter.call(files || [], isImageFile);
    if (!imgs.length) return;
    if (imgs.length > room) toast(t("ct_photo_max"), "error");
    imgs.slice(0, Math.max(0, room)).forEach(function (file) { f.add.push({ file: file, url: URL.createObjectURL(file) }); });
    ctRenderFormPhotos();
  }
  function ctDelFormPhoto(key) {
    var f = state.ctForm, i = Number(key.slice(1));
    if (key[0] === "k") { f.removed = f.removed.concat(f.keep.splice(i, 1)); }
    else { var a = f.add.splice(i, 1)[0]; if (a) try { URL.revokeObjectURL(a.url); } catch (e) { /* ignore */ } }
    ctRenderFormPhotos();
  }

  function ctDupOf(wx) {
    var k = wxKey(wx), me = state.supplierEditing;
    return k ? state.suppliers.filter(function (s) { return wxKey(s.wechat) === k && (!me || me.id !== s.id); })[0] || null : null;
  }

  function ctCheckDup() {
    var d = ctDupOf($("#sp-wechat").value), box = $("#sp-dup");
    box.classList.toggle("hidden", !d);
    box.innerHTML = d ? esc(t("ct_dup", { name: d.name })) + ' <button type="button" class="link-btn" data-ct-open="' + esc(d.id) + '">' + esc(t("ct_open")) + "</button>" : "";
  }

  // Текст из WeChat (визитка, сообщение, подпись) → WeChat ID, телефон, ссылка, название
  function parseContactText(text) {
    var s = String(text || ""), out = {}, m;
    if ((m = /https?:\/\/[^\s，。,；;）)]+/i.exec(s))) out.link = m[0];
    var noLink = s.replace(/https?:\/\/\S+/gi, " ");
    if ((m = /(?:微信号?|微信|wechat(?:\s*id)?|weixin|vx|v信|wx|вичат|вейчат)\s*(?:id|号)?\s*[:：=]?\s*([a-zA-Z][-_a-zA-Z0-9]{5,19})/i.exec(noLink))) out.wechat = m[1];
    else if ((m = /^\s*([a-zA-Z][-_a-zA-Z0-9]{5,19})\s*$/.exec(noLink))) out.wechat = m[1];
    if ((m = /(?:\+?86[\s-]?)?(1[3-9]\d)[\s-]?(\d{4})[\s-]?(\d{4})(?!\d)/.exec(noLink))) out.phone = "+86 " + m[1] + " " + m[2] + " " + m[3];
    else if ((m = /\+\d[\d\s()-]{8,16}\d/.exec(noLink))) out.phone = m[0].trim();
    var line = noLink.split(/\n|\r/).map(function (l) { return l.trim(); }).filter(function (l) {
      return /有限公司|公司|工厂|厂|商行|贸易|factory|company|co\.|ltd|trading|ооо|фабрика/i.test(l);
    })[0];
    if (line) out.name = line.replace(/^(?:公司|名称|company|name|компания)\s*[:：]\s*/i, "").slice(0, 120);
    return out;
  }

  function onContactPaste() {
    var txt = $("#sp-paste").value, p = parseContactText(txt), got = [];
    var put = function (sel, val, word) { if (val && !$(sel).value.trim()) { $(sel).value = val; got.push(t(word)); } };
    put("#sp-wechat", p.wechat, "ct_w_wechat");
    put("#sp-phone", p.phone, "ct_w_phone");
    put("#sp-link", p.link, "ct_w_link");
    put("#sp-name", p.name, "ct_w_name");
    if (txt.trim() && !$("#sp-notes").value.trim()) $("#sp-notes").value = txt.trim().slice(0, 1000);
    if (p.phone || p.link) $("#sp-more").open = true;
    if (got.length) toast(t("ct_filled", { list: got.join(", ") }), "ok");
    ctCheckDup();
  }

  async function saveSupplier(e, more) {
    if (e && e.preventDefault) e.preventDefault();
    if (state.readOnly || !state.ws) return;
    var wx = $("#sp-wechat").value.trim(), name = $("#sp-name").value.trim(), person = $("#sp-contact").value.trim();
    if (!wx && !name) { toast(t("ct_need"), "error"); return $("#sp-wechat").focus(); }
    if (ctDupOf(wx)) { toast(t("ct_dup_block"), "error"); return $("#sp-wechat").focus(); }
    var record = {
      workspace_id: state.ws.id,
      name: (name || person || wx).slice(0, 120),
      contact_person: person || null,
      phone: $("#sp-phone").value.trim() || null,
      wechat: wx || null,
      supplier_link: $("#sp-link").value.trim() || null,
      city: $("#sp-city").value.trim() || null,
      category: $("#sp-category").value.trim() || null,
      address: $("#sp-address").value.trim() || null,
      notes: $("#sp-notes").value.trim() || null
    };
    if (state.contactsV2) {
      record.kind = state.ctFormKind || "supplier";
      record.role = $("#sp-role").value.trim() || null;
      record.met_at = $("#sp-met").value.trim() || null;
      record.is_friend = $("#sp-friend").checked;
      record.updated_at = new Date().toISOString();
    }
    var buttons = [$("#supplier-save"), $("#supplier-save-more")];
    buttons.forEach(function (b) { b.disabled = true; });
    var uploaded = [], form = state.ctForm;
    try {
      if (state.ctPhotos) {
        for (var pi = 0; pi < form.add.length; pi++) uploaded.push(await ctUploadPhoto(form.add[pi].file));
        record.photos = form.keep.concat(uploaded).slice(0, CT_MAX_PHOTOS);
      }
      var res = state.supplierEditing
        ? await db.from("suppliers").update(record).eq("id", state.supplierEditing.id)
        : await db.from("suppliers").insert(record);
      if (res.error) throw res.error;
      uploaded = [];
      ctRemovePhotos(form.removed || []);
      toast(t("supplier_saved"), "ok");
      await loadSuppliers();
      if (more) openSupplierForm(null, true);   // «Сохранить и ещё»: тип и «где познакомились» остаются
      else closeModal("modal-supplier");
    } catch (err) {
      ctRemovePhotos(uploaded);   // контакт не сохранился — загруженные фото не нужны
      if (err && err.ctPhoto) toast(t("ct_photo_bad"), "error"); else handleError(err);
    } finally {
      buttons.forEach(function (b) { b.disabled = false; });
    }
  }

  async function deleteSupplier(id) {
    if (state.readOnly) return;
    var s = state.suppliers.filter(function (item) { return item.id === id; })[0];
    if (!s || !window.confirm(t("supplier_confirm_delete", { name: s.name }))) return;
    try {
      var res = await db.from("suppliers").delete().eq("id", id);
      if (res.error) throw res.error;
      ctRemovePhotos(ctPhotosOf(s));
      toast(t("supplier_deleted"), "ok");
      await loadSuppliers();
    } catch (err) {
      handleError(err);
    }
  }

  var clientDebts = {};
  // сводка клиента: заказов всего и в работе, долг (красным — если просрочен, как в «Долгах»)
  // Строка клиента: имя и долг сверху, контакты и город одной строкой, ниже — заказы и две кнопки.
  // Нажатие на строку открывает карточку клиента (если есть js/clientcard.js).
  function clientRowHtml(c) {
    var orders = (c.orders || []).slice().sort(function (a, b) {
      return String(b.order_date).localeCompare(String(a.order_date));
    });
    var active = orders.filter(function (o) { return CLOSED.indexOf(o.status) === -1; }).length;
    var g = clientDebts[c.id];
    var debt = g ? Object.keys(g.totals).map(function (code) { return cur(g.totals[code], code); }).join(" + ") : "";
    var where = c.city ? esc(c.city) + (c.address ? ", " + esc(c.address) : c.pickup_point ? ", " + esc(c.pickup_point) : "") : esc(t("cl_nocard"));
    var card = !!ULA.clientcard;
    return '' +
      '<article class="client-row cl-row"' + (card ? ' data-client-card="' + esc(c.id) + '" tabindex="0" aria-label="' + esc(t("cc_open") + ": " + c.name) + '"' : "") + ">" +
        '<div class="cl-top"><b class="client-row-name">' + esc(c.name) + "</b>" +
          (debt ? '<span class="cl-debt-amt' + (g.overdue ? " bad" : "") + '"><small>' + esc(t("wl_debt")) + "</small>" + debt + "</span>" : "") + "</div>" +
        '<div class="cl-meta">' + (c.phone ? phoneLink(c.phone) : "") + (c.telegram ? telegramLink(c.telegram) : "") +
          (c.city || !card ? '<span class="' + (c.city ? "" : "muted") + '">' + where + "</span>" : "") +
          (orders.length ? "<span>" + esc(t("cl_sum", { n: orders.length, a: active })) + "</span>" : "") + "</div>" +
        '<div class="cl-foot"><div class="client-row-orders">' + orders.slice(0, 6).map(function (o) {
            return '<button type="button" class="order-tag st-' + esc(o.status) + '" data-order-id="' + esc(o.id) + '" title="' +
              esc(t("status_" + o.status)) + '"><span class="dot"></span>№ ' + esc(o.order_number) + "</button>";
          }).join("") + (orders.length > 6 ? '<span class="muted cl-more">+' + (orders.length - 6) + "</span>" : "") + "</div>" +
          // баланс виден, только когда он не нулевой; «Исправить» — внутри карточки клиента
          '<div class="cl-btns">' + (ULA.wallet ? ULA.wallet.chip(ULA.wallet.keyOf(c.id), c.name, true) : "") +
            (card ? '<i class="cl-go" aria-hidden="true">›</i>'
                  : '<button type="button" class="btn btn-light btn-sm" data-write data-client-edit="' + esc(c.id) + '">' + esc(t("cl_edit")) + "</button>") + "</div>" +
        "</div>" +
      "</article>";
  }

  // ---------- Выгрузка клиентов в CSV для Excel ----------
  // Разделитель «;» и метка UTF-8 в начале файла — так русский Excel
  // сразу раскладывает по колонкам и правильно показывает кириллицу и китайский.
  function csvCell(value, isPhone) {
    var s = String(value == null ? "" : value);
    if (isPhone && /^\+?\d+$/.test(s)) {
      // телефон как текст, иначе Excel съест «+» и превратит номер в 9,97E+11
      s = '="' + s + '"';
    } else if (/^[=+\-@\t\r]/.test(s)) {
      // защита: Excel не должен считать текст клиента формулой
      s = "'" + s;
    }
    return '"' + s.replace(/"/g, '""') + '"';
  }

  function exportClientsCsv() {
    var list = filteredClients();
    if (!list.length) { toast(t("export_empty"), "error"); return; }
    ULA.xlsx.download("ula-clients-" + todayISO() + ".xlsx", [{
      name: t("nav_clients"),
      title: (state.ws ? state.ws.name + " — " : "") + t("nav_clients"),
      subtitle: t("x_made", { d: fmtDate(todayISO()) }) + " · " + t("x_count", { n: list.length }),
      columns: [
        { h: t("l_name"), w: 26, type: "text" }, { h: t("l_phone"), w: 18, type: "text" },
        { h: t("l_telegram"), w: 18, type: "text" }, { h: t("l_city"), w: 18, type: "text" },
        { h: t("l_address"), w: 36, type: "text" }, { h: t("l_pickup"), w: 28, type: "text" },
        { h: t("l_orders"), w: 30, type: "text" }, { h: t("l_added"), w: 14, type: "date" }
      ],
      rows: list.map(function (c) {
        return [c.name, c.phone ? fmtPhone(c.phone) : "", c.telegram ? "@" + String(c.telegram).replace(/^@/, "") : "", c.city, c.address, c.pickup_point,
          (c.orders || []).map(function (o) { return o.order_number; }).join(", "), String(c.created_at || "").slice(0, 10)];
      }),
      total: null
    }]);
    toast(t("export_done"), "ok");
  }

  // =====================================================
  //  УМНЫЙ ПОМОЩНИК (бесплатный, без ИИ)
  //  Сам смотрит заказы и подсказывает, что требует внимания.
  // =====================================================
  function isActive(o) { return CLOSED.indexOf(o.status) === -1; }

  // Подсказки, которые можно «Показать» — это фильтры списка заказов
  var HINT_FILTERS = {
    requests: function (o) { return o.source === "request" && o.status === "new"; },
    no_price: function (o) { return isActive(o) && o.client_price == null; },
    no_address: function (o) { return isActive(o) && !o.client; },
    no_rate: function (o) {
      var goodsNoRate = o.purchase_currency !== o.client_currency && num(o.unit_price_cny) > 0 && num(o.exchange_rate) === 0;
      var dlvNoRate = o.delivery_currency && o.delivery_currency !== o.client_currency && num(o.delivery_cost) > 0 && num(o.delivery_rate) === 0;
      return isActive(o) && (goodsNoRate || dlvNoRate);
    }
  };

  function daysSince(d) { return Math.floor((Date.now() - new Date(d).getTime()) / 86400000); }

  function buildHints() {
    var list = state.orders;
    var hints = [];
    function add(level, text, action) { hints.push({ level: level, text: text, action: action }); }

    // нет адреса склада
    if (state.ws && !state.ws.warehouse_address && !state.readOnly) {
      add("warn", t("h_no_wh"), { type: "settings" });
    }
    // сроки оплаты и доставки, заявки и недостающие данные по каждому заказу — на экране «Сегодня» (js/daily.js), здесь их не повторяем
    // группы заказов
    // «без цены» и «без движения» уже есть в «Что сделать сегодня» (js/daily.js) — не повторяем
    var daily = !!ULA.daily;
    (daily ? ["no_address", "no_rate"] : ["no_price", "no_address", "no_rate"]).forEach(function (k) {
      var n = list.filter(HINT_FILTERS[k]).length;
      if (n) add(k === "no_rate" ? "bad" : "warn", t("h_" + k, { n: n }), { type: "filter", key: k });
    });
    // заказы в убытке
    list.filter(function (o) { return !isStaff() && o.profit_som != null && num(o.profit_som) < 0; }).slice(0, 3).forEach(function (o) {
      add("bad", t("h_loss", { num: o.order_number, sum: money(o.profit_som) + " " + (o.client_currency || "") }), { type: "order", id: o.id });
    });
    // клиент должен, а товар уже прибыл
    list.filter(function (o) { return (o.status === "arrived" || o.status === "delivered") && num(o.balance_som) > 0; })
      .sort(function (a, b) { return num(b.balance_som) - num(a.balance_som); }).slice(0, 3).forEach(function (o) {
        add("bad", t("h_debt", { name: (o.client && o.client.name) || o.client_name, sum: money(o.balance_som) + " " + (o.client_currency || ""), num: o.order_number }),
          { type: "order", id: o.id });
      });
    // «застрявшие» заказы: больше 10 дней без изменений
    if (!daily) list.filter(function (o) { return isActive(o) && o.updated_at && daysSince(o.updated_at) >= 10; })
      .sort(function (a, b) { return String(a.updated_at).localeCompare(String(b.updated_at)); }).slice(0, 3).forEach(function (o) {
        add("warn", t("h_stuck", { num: o.order_number, days: daysSince(o.updated_at) }), { type: "order", id: o.id });
      });
    // прибыль за текущий месяц (хорошая новость — в конце)
    var month = todayISO().slice(0, 7), profit = {};
    list.forEach(function (o) {
      if (!isStaff() && o.status !== "cancelled" && o.profit_som != null && String(o.order_date).slice(0, 7) === month) {
        var c = o.client_currency || "";
        profit[c] = (profit[c] || 0) + num(o.profit_som);
      }
    });
    var pCodes = Object.keys(profit);
    if (pCodes.length) {
      add("good", t("h_profit_month", { sum: pCodes.map(function (c) { return money(profit[c]) + " " + c; }).join(", ") }), null);
    }
    return hints;
  }

  function hintHtml(h, i) {
    var btn = "";
    if (h.action && h.action.type === "filter") btn = '<button type="button" class="btn" data-hint="' + i + '">' + esc(t("as_show")) + "</button>";
    else if (h.action) btn = '<button type="button" class="btn" data-hint="' + i + '">' + esc(t("as_open")) + "</button>";
    return '<div class="hint ' + h.level + '"><span class="hint-text">' + esc(h.text) + "</span>" + btn + "</div>";
  }

  var currentHints = [];
  function renderAssistant() {
    if (!state.ws) return;
    currentHints = buildHints();
    var problems = currentHints.filter(function (h) { return h.level !== "good"; }).length;
    $("#as-count").textContent = problems ? String(problems) : "";
    $("#as-list").innerHTML = currentHints.length
      ? currentHints.map(hintHtml).join("") + (problems ? "" : '<div class="hint-ok">' + esc(t("as_all_good")) + "</div>")
      : '<div class="hint-ok">' + esc(t("as_all_good")) + "</div>";
    renderHintFilter();
  }

  function onHintClick(e) {
    var b = e.target.closest("[data-hint]");
    if (!b) return;
    var h = currentHints[Number(b.getAttribute("data-hint"))];
    if (!h || !h.action) return;
    if (h.action.type === "filter") setHintFilter(h.action.key);
    else if (h.action.type === "order") openDetail(h.action.id);
    else if (h.action.type === "settings") openSettings("s-warehouse");
  }

  function setHintFilter(key) {
    if (key && state.tab !== "orders") switchTab("orders");
    state.hintFilter = key;
    state.status = "all";
    state.limit = PAGE_SIZE;
    renderChips();
    renderOrders();
    renderHintFilter();
    if (key) $("#orders").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderHintFilter() {
    var key = state.hintFilter;
    $("#hint-filter").classList.toggle("hidden", !key);
    if (key) {
      var n = state.orders.filter(HINT_FILTERS[key]).length;
      $("#hint-filter-text").textContent = t("as_filter", { t: t("h_" + key, { n: n }) });
    }
  }

  // Помощник администратора — по списку кабинетов
  function renderAdminAssistant() {
    var ws = state.buyers || [];
    var hints = [];
    var buyers = ws.filter(function (w) { return w.owner_role === "buyer"; });
    var fresh = buyers.filter(function (w) { return daysSince(w.created_at) <= 7; }).length;
    if (fresh) hints.push({ level: "good", text: t("ha_new", { n: fresh }) });
    buyers.filter(function (w) { return w.owner_active && Number(w.orders_count) === 0 && daysSince(w.created_at) >= 3; })
      .slice(0, 5).forEach(function (w) {
        hints.push({ level: "warn", text: t("ha_idle", { name: w.owner_name || w.owner_email || w.name, days: daysSince(w.created_at) }) });
      });
    var blocked = buyers.filter(function (w) { return !w.owner_active; }).length;
    if (blocked) hints.push({ level: "bad", text: t("ha_blocked", { n: blocked }) });
    var orders = ws.reduce(function (sum, w) { return sum + Number(w.orders_count || 0); }, 0);
    hints.push({ level: "info", text: t("ha_total", { n: ws.length, o: orders }) });
    $("#as-admin-list").innerHTML = hints.map(function (h) {
      return '<div class="hint ' + h.level + '"><span class="hint-text">' + esc(h.text) + "</span></div>";
    }).join("");
    if (ULA.deadlines) ULA.deadlines.adminJobs($("#as-admin-list"));   // состояние серверных задач (файл 54)
  }

  function fmtTime(s) {
    var d = new Date(s);
    return d.toLocaleString(locale(), { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  // ---------- ↻ Обновить данные ----------
  // Подтягивает свежие данные из базы, не перезагружая страницу.
  var refreshing = false;
  // silent === true — само (js/live.js): без крутилки, без «Обновлено», открытую карточку не трогаем, пока в ней печатают
  async function refreshData(silent) {
    silent = silent === true;
    if (refreshing) return;
    refreshing = true;
    var btn = $("#refresh-btn");
    if (!silent) { btn.classList.add("spinning"); btn.disabled = true; }
    try {
      if (state.ws) {
        // настройки кабинета тоже могли измениться (адрес склада, валюты)
        var w = await db.from("workspaces").select(WS_FIELDS).eq("id", state.ws.id).single();
        if (!w.error) {
          state.ws = w.data;
          if (state.myWs && state.myWs.id === w.data.id) state.myWs = w.data;
          renderWarehouse();
        }
      }
      if (state.tab === "quote") { await ULA.fx.load(true); ULA.quote.open(); }
      else if (state.tab === "shipments") { await loadOrders(); await ULA.shipments.load(false); }
      else if (state.tab === "support") { await ULA.support.loadThreads(); await ULA.support.checkUnread(); }
      else if (state.tab === "inbox") await ULA.inbox.load();
      else if (state.tab === "clients") await loadClients();
      else if (state.tab === "buyers") await loadBuyers();
      else if (state.tab === "cargos") await ULA.admincargo.open();
      else if (state.tab === "expenses") { await loadOrders(); await ULA.expenses.reload(); }
      else if (state.tab === "exchange") await ULA.exchange.open();
      else await loadOrders(silent);
      // открытая карточка заказа — перерисовать со свежими данными
      var det = $("#modal-detail");
      if (det.classList.contains("open") && !(silent && det.contains(document.activeElement) && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName))) renderDetail();
      if (!silent) toast(t("refreshed"), "ok");
    } catch (err) {
      if (!silent) handleError(err);
    }
    btn.classList.remove("spinning");
    btn.disabled = false;
    refreshing = false;
  }

  // =====================================================
  //  🤖 ИИ-ПОМОЩНИК АДМИНИСТРАТОРА
  //  Вопрос уходит в функцию Supabase «ai-assistant», она проверяет,
  //  что спрашивает админ, и обращается к Google Gemini.
  // =====================================================
  var ai = { history: [], busy: false };

  function renderAiExamples() {
    $("#ai-examples").innerHTML = ai.history.length ? "" : ["ai_ex1", "ai_ex2", "ai_ex3", "ai_ex4"].map(function (k) {
      return '<button type="button" class="chip" data-ai-ex="' + k + '">' + esc(t(k)) + "</button>";
    }).join("");
  }

  function renderAiLog() {
    $("#ai-log").innerHTML = ai.history.map(function (m) {
      // **жирный** от ИИ показываем жирным, «# » в начале строки убираем
      var html = m.role === "user" ? esc(m.text)
        : esc(m.text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/^#{1,6}\s*/gm, "");
      return '<div class="ai-msg ' + (m.role === "user" ? "ai-me" : "ai-bot") + (m.error ? " ai-error" : "") + '">' + html + "</div>";
    }).join("") + (ai.busy ? '<div class="ai-msg ai-bot ai-wait">' + esc(t("ai_thinking")) + "</div>" : "");
    var log = $("#ai-log");
    log.scrollTop = log.scrollHeight;
    renderAiExamples();
  }

  async function askAi(question) {
    question = String(question || "").trim();
    if (!question || ai.busy) return;
    var history = ai.history.filter(function (m) { return !m.error; }).map(function (m) { return { role: m.role, text: m.text }; });
    ai.history.push({ role: "user", text: question });
    ai.busy = true;
    $("#ai-input").value = "";
    $("#ai-send").disabled = true;
    renderAiLog();
    try {
      var res = await db.functions.invoke("ai-assistant", { body: { question: question, history: history, lang: getLang() } });
      var data = res.data || {};
      if (res.error || data.error) {
        var code = data.error || "";
        try { if (res.error && res.error.context) code = (await res.error.context.json()).error || code; } catch (e) { /* ignore */ }
        throw new Error(code || "ai_failed");
      }
      ai.history.push({ role: "model", text: data.answer });
    } catch (err) {
      console.error(err);
      var msg = /no_api_key|not found|404|Failed to send/i.test(err.message) ? "ai_err_key" : /rate_limited/.test(err.message) ? "ai_err_limit" : "ai_err";
      ai.history.push({ role: "model", text: t(msg), error: true });
    }
    ai.busy = false;
    $("#ai-send").disabled = false;
    renderAiLog();
  }

  // =====================================================
  //  ВКЛАДКА «БАЙЕРЫ» (только админ)
  // =====================================================
  async function loadBuyers() {
    if (!state.me || state.me.role !== "admin") return;
    $("#buyers-loading").classList.remove("hidden");
    try {
      var both = await Promise.all([db.rpc("admin_list_workspaces"), ULA.admincargo.load()]), ws = both[0];
      if (ws.error) throw ws.error;
      var cargoIds = (both[1] || []).map(function (x) { return x.id; });   // карго — в своём разделе (файл 101)
      state.buyers = (ws.data || []).filter(function (w) { return cargoIds.indexOf(w.id) === -1; });
      await ULA.my.adminList();   // обычные клиенты (файл 96) — отдельно от байеров
      // только действующие приглашения: не использованы и не просрочены
      var inv = await db.from("invites").select("id, code, note, created_at, expires_at")
        .is("used_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false });
      if (inv.error) throw inv.error;
      state.invites = inv.data || [];
      // оценка «здоровья», метки и когда заходили (файл 86, js/buyercard.js); без файла 86 — как раньше
      if (ULA.buyercard) await ULA.buyercard.loadOverview();
    } catch (err) {
      handleError(err);
    }
    $("#buyers-loading").classList.add("hidden");
    renderBuyers();
    if (ULA.adminhub) ULA.adminhub.load();   // пульт «Что требует внимания» (js/adminhub.js)
    if (ULA.errors) ULA.errors.load();   // ошибки у пользователей (js/errors.js)
  }

  function inviteUrl(code) {
    return location.origin + location.pathname.replace(/index\.html$/, "") + "#/join/" + code;
  }

  function renderBuyers() {
    if (!state.me || state.me.role !== "admin") return;
    renderAdminAssistant();
    renderAiLog();

    $("#invites").innerHTML = state.invites.length
      ? state.invites.map(function (i) {
          return '<div class="invite-item">' +
            "<div><b>" + esc(i.note || "—") + "</b>" +
            '<span class="muted"> · ' + esc(t("b_until", { d: fmtDate(i.expires_at) })) + "</span></div>" +
            '<button type="button" class="btn btn-ghost" data-invite-del="' + esc(i.id) + '">' + esc(t("b_delete_invite")) + "</button>" +
          "</div>";
        }).join("")
      : '<p class="muted">' + esc(t("b_invites_empty")) + "</p>";

    // фильтр по странам: «Все» и страны, где есть байеры (больше байеров — левее)
    var byC = {};
    state.buyers.forEach(function (w) { var k = w.country || ""; byC[k] = (byC[k] || 0) + 1; });
    var keys = Object.keys(byC).sort(function (a, b) { return byC[b] - byC[a] || (a ? 0 : 1) - (b ? 0 : 1) || a.localeCompare(b); });
    if (state.buyersCountry != null && !byC.hasOwnProperty(state.buyersCountry)) state.buyersCountry = null;
    var hasC = state.buyers.some(function (w) { return w.country; });
    $("#buyers-countries").classList.toggle("hidden", !hasC);
    $("#buyers-countries").innerHTML = hasC ? ['<button type="button" class="chip' + (state.buyersCountry == null ? " active" : "") + '" data-bc="*">' +
      esc(t("filter_all")) + ' <b>' + state.buyers.length + "</b></button>"].concat(keys.map(function (k) {
        return '<button type="button" class="chip' + (state.buyersCountry === k ? " active" : "") + '" data-bc="' + esc(k) + '">' +
          (k ? countryFlag(k) + " " + esc(countryName(k)) : esc(t("country_none"))) + ' <b>' + byC[k] + "</b></button>";
      })).join("") : "";
    var shown = state.buyersCountry == null ? state.buyers : state.buyers.filter(function (w) { return (w.country || "") === state.buyersCountry; });
    var bcard = ULA.buyercard;
    if (bcard) {
      var fh = bcard.filtersHtml(shown);
      $("#buyers-filter").classList.toggle("hidden", !fh);
      $("#buyers-filter").innerHTML = fh;
      shown = bcard.sortList(bcard.filterList(shown));
    }

    // поиск: название кабинета, имя, почта, телефон (по цифрам)
    var q = String(state.buyersQ || "").trim().toLowerCase(), qd = q.replace(/\D/g, "");
    if (q) shown = shown.filter(function (w) {
      var hay = [w.name, w.owner_name, w.owner_email].join(" ").toLowerCase();
      return hay.indexOf(q) !== -1 || (qd.length >= 3 && String(w.owner_phone || "").replace(/\D/g, "").indexOf(qd) !== -1);
    });
    var ready = bcard && bcard.ready();
    $("#buyers-count").textContent = t("b_shown", { n: shown.length, m: state.buyers.length });
    $("#buyers").innerHTML = shown.length ? shown.map(function (w) {
      var mine = state.myWs && state.myWs.id === w.id;
      var canBlock = !mine && w.owner_id && w.owner_role !== "admin";
      var bits = bcard ? bcard.rowBits(w) : null;
      var ini = ((w.owner_name || w.name || "?").trim().replace(/[^\p{L}\p{N}]/gu, "")[0] || "?").toUpperCase();
      return '<article class="buyer-row2' + (bits ? " bh-" + esc(bits.health) : "") + (w.owner_active ? "" : " is-off") + '"' +
          (ready ? ' data-bc-open="' + esc(w.id) + '" tabindex="0" aria-label="' + esc(t("bc_card") + ": " + w.name) + '"' : "") + ">" +
        '<span class="br-ava" aria-hidden="true">' + esc(ini) + "</span>" +
        '<div class="br-main">' +
          '<div class="br-top"><b class="br-name">' + (w.country ? '<span class="b-flag" title="' + esc(countryName(w.country)) + '">' + countryFlag(w.country) + "</span> " : "") + esc(w.name) + "</b>" +
            (mine ? '<span class="pill st-arrived">' + esc(t("b_you")) + "</span>" : !w.owner_active ? '<span class="pill st-cancelled">' + esc(t("b_blocked")) + "</span>" : bits ? bits.pill : "") +
            (bits ? bits.tags : "") + "</div>" +
          '<div class="br-sub">' + [w.owner_name, w.owner_email].filter(Boolean).map(esc).join(" · ") +
            (w.owner_phone ? " · " + phoneLink(w.owner_phone) : "") + "</div>" +
          (bits ? '<div class="br-why">' + esc(bits.seen) + (bits.why ? " · " + esc(bits.why) : "") + "</div>" : "") +
        "</div>" +
        '<div class="br-nums"><span><b>' + esc(String(w.orders_count || 0)) + "</b> " + esc(t("b_n_orders")) + "</span>" +
          "<span><b>" + esc(String(w.clients_count || 0)) + "</b> " + esc(t("b_n_clients")) + "</span>" +
          '<span class="muted">' + esc(t("b_since", { d: fmtDate(w.created_at) })) + "</span></div>" +
        '<div class="br-act">' +
          (ready ? '<button type="button" class="btn btn-primary btn-sm" data-bc-open="' + esc(w.id) + '">' + esc(t("bc_card")) + "</button>" : "") +
          '<button type="button" class="btn btn-sm" data-ws-open="' + esc(w.id) + '">' + esc(t("b_open")) + "</button>" +
          // без файла 86 карточки нет — блокировка остаётся в строке, как раньше
          (!ready && canBlock ? '<button type="button" class="btn btn-sm ' + (w.owner_active ? "btn-danger" : "") + '" data-ws-block="' + esc(w.id) + '">' +
            esc(t(w.owner_active ? "b_block" : "b_unblock")) + "</button>" : "") +
        "</div>" +
      "</article>";
    }).join("") : '<div class="state-box">' + esc(t(q ? "b_search_none" : "b_none")) + "</div>";
    if (ULA.adminhub) ULA.adminhub.render();
  }

  async function createInvite() {
    var btn = $("#invite-create");
    btn.disabled = true;
    try {
      var res = await db.rpc("admin_create_invite", { p_note: $("#invite-note").value.trim() || null });
      if (res.error) throw res.error;
      var url = inviteUrl(res.data);
      $("#invite-link").value = url;
      $("#invite-wa").href = "https://wa.me/?text=" + encodeURIComponent(t("b_wa_text") + " " + url);
      $("#invite-result").classList.remove("hidden");
      $("#invite-note").value = "";
      copyText(url).then(function (ok) { if (ok) toast(t("copied"), "ok"); });
      await loadBuyers();
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  }

  async function deleteInvite(id) {
    var res = await db.from("invites").delete().eq("id", id);
    if (res.error) { handleError(res.error); return; }
    $("#invite-result").classList.add("hidden");
    toast(t("b_invite_deleted"), "ok");
    await loadBuyers();
  }

  async function openWorkspaceById(id) {
    if (state.myWs && state.myWs.id === id) { await openWorkspace(state.myWs); return; }
    var res = await db.from("workspaces").select(WS_FIELDS).eq("id", id).single();
    if (res.error) { handleError(res.error); return; }
    await openWorkspace(res.data);
  }

  async function toggleBuyer(wsId) {
    var w = state.buyers.filter(function (x) { return x.id === wsId; })[0];
    if (!w || !w.owner_id) return false;
    if (w.owner_active && !window.confirm(t("b_confirm_block", { n: w.name }))) return false;
    var res = await db.rpc("admin_set_user_active", { p_user: w.owner_id, p_active: !w.owner_active });
    if (res.error) { handleError(res.error); return false; }
    toast(t(w.owner_active ? "b_blocked_ok" : "b_unblocked_ok", { n: w.name }), "ok");
    await loadBuyers();
    return true;
  }

  // =====================================================
  //  РЕГИСТРАЦИЯ БАЙЕРА ПО ПРИГЛАШЕНИЮ (#/join/КОД)
  // =====================================================
  // code = код приглашения или null (свободная регистрация)
  async function initJoin(code) {
    showView("join");
    // письмо уже отправлено, а телефон перезагрузил вкладку — сразу экран с кодом
    if (ULA.signup.resume(enterJoined)) return;
    var ok = !code;
    if (code) {
      try {
        var res = await db.rpc("check_invite", { p_code: code });
        ok = !res.error && res.data === true;
      } catch (err) {
        console.error(err);
      }
    }
    $("#join-checking").classList.add("hidden");
    $("#join-invalid").classList.toggle("hidden", ok);
    $("#join-form").classList.toggle("hidden", !ok);
    if (!ok) return;
    if (!code) ULA.cargoPub.bindJoin();   // «Байер» или «Карго»
    ULA.signup.bindForm(!!code || ULA.cargoPub.kind() !== "client");   // байеру и карго — два шага

    // страна: список на языке сайта; по коду телефона подставляем догадку, пока человек не выбрал сам
    var cSel = $("#join-country"), cPicked = false;
    fillCountrySelect(cSel, "");
    cSel.addEventListener("change", function () { cPicked = true; });
    $("#join-phone").addEventListener("input", function () {
      if (cPicked) return;
      var g = countryByPhone(cleanPhone(this.value));
      if (g) cSel.value = g;
    });

    $("#join-form").addEventListener("submit", async function (e) {
      e.preventDefault();
      var name = $("#join-name").value.trim();
      var phone = cleanPhone($("#join-phone").value);
      var wsName = $("#join-ws").value.trim();
      var country = $("#join-country").value;
      var email = $("#join-email").value.trim();
      var pass = $("#join-password").value;
      if (name.length < 2) return setJoinError(t("e_name"), "#join-name");
      // телефон обязателен: от 9 до 15 цифр, можно с + в начале
      if (!/^\+?\d{9,15}$/.test(phone)) return setJoinError(t("e_phone"), "#join-phone");
      var cargo = !code && ULA.cargoPub.kind() === "cargo";
      if (cargo && wsName.length < 2) return setJoinError(t("jk_e_ws"), "#join-ws");
      if (cargo && $("#join-city").value.trim().length < 2) return setJoinError(t("jk_e_city"), "#join-city");
      var client = !code && ULA.cargoPub.kind() === "client";   // клиенту — самая короткая форма
      if (!client && !country) return setJoinError(t("e_country"), "#join-country");
      if (ULA.signup.isFirst()) { setJoinError(""); ULA.signup.step(2); return; }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setJoinError(t("e_email"), "#join-email");
      if (pass.length < 8) return setJoinError(t("e_password"), "#join-password");
      setJoinError("");

      var btn = $("#join-btn");
      btn.disabled = true;
      btn.textContent = t("join_busy");
      try {
        // Код приглашения уходит вместе с регистрацией — база сама создаст кабинет
        var jTok = await ULA.captcha.get("cf-join");
        var refRaw = new URLSearchParams(location.search).get("ref") || "";
        var refCode = /^[A-Za-z0-9_-]{1,40}$/.test(refRaw) ? refRaw : "";
        var res = await db.auth.signUp({
          email: email,
          password: pass,
          options: {
            captchaToken: jTok || undefined,
            data: code
              ? { invite_code: code, full_name: name, workspace_name: wsName || name, phone: phone, country: country, ref: refCode || undefined }
              : Object.assign({ full_name: name, workspace_name: wsName || name, phone: phone, country: country, ref: refCode || undefined }, ULA.cargoPub.joinMeta()),
            emailRedirectTo: location.origin + location.pathname
          }
        });
        if (res.error) {
          if (/registered|exists/i.test(res.error.message)) ULA.signup.have(email);
          else setJoinError(ULA.signup.errText(res.error));
          return;
        }
        // адрес занят: Supabase отвечает «успешно», но письма не шлёт
        if (ULA.signup.taken(res)) { ULA.signup.have(email); return; }
        if (res.data && res.data.session) {
          // подтверждение почты выключено — сразу входим в кабинет
          await enterJoined();
        } else {
          ULA.signup.wait(email, 0, enterJoined);   // нужно подтвердить почту
        }
      } catch (err) {
        console.error(err);
        setJoinError(ULA.signup.errText(err));
      } finally {
        btn.disabled = false;
        btn.textContent = t("join_btn");
      }
    });
  }

  // почта подтверждена — открываем кабинет без перезагрузки
  async function enterJoined() {
    history.replaceState(null, "", location.pathname);
    mode = "admin";
    await initAdmin();
  }

  function setJoinError(msg, focusSel) {
    var el = $("#join-error");
    if (focusSel && ULA.signup.fieldErr(focusSel, msg)) msg = "";   // ошибка стоит у своего поля
    el.textContent = msg || "";
    el.classList.toggle("hidden", !msg);
  }

  // ---------- Клики по карточкам ----------
  function onOrdersClick(e) {
    var btn = e.target.closest("[data-act]");
    if (!btn) return;
    var act = btn.getAttribute("data-act");
    if (act === "more") {
      state.limit += PAGE_SIZE;
      renderOrders();
      return;
    }
    if (act === "show-done") {
      state.status = "delivered";
      state.limit = PAGE_SIZE;
      renderChips();
      renderOrders();
      window.scrollTo(0, $("#chips").getBoundingClientRect().top + window.scrollY - 80);
      return;
    }
    var holder = btn.closest("[data-id]");
    var o = holder && state.orders.filter(function (x) { return x.id === holder.getAttribute("data-id"); })[0];
    if (!o) return;
    if (act === "photo") {
      openLightbox(photoUrls(o), Number(btn.getAttribute("data-i")) || 0);
      return;
    }
    runAction(act, o);
  }

  function runAction(act, o) {
    if (state.readOnly && act !== "open" && act !== "link" && act !== "invoice" && act !== "labels") return;
    if (act === "open") openDetail(o.id);
    else if (act === "edit") { closeModal("modal-detail"); openOrderForm(o); }
    else if (act === "pay" || act === "weight" || act === "track") {
      // открыть форму сразу на нужном поле: поле показано, даже если форма короткая
      closeModal("modal-detail");
      openOrderForm(o);
      focusField(act === "pay" ? "paid_amount" : act === "weight" ? "weight_kg" : "tracking_number");
    }
    else if (act === "repeat") { closeModal("modal-detail"); openOrderRepeat(o); }
    else if (act === "status") openStatus(o);
    else if (act === "link") openLink(o);
    else if (act === "quote") ULA.quote.forOrder(o);
    else if (act === "notify") ULA.notify.open(o);
    else if (act === "invoice") ULA.tools.invoice([o]);
    else if (act === "labels") ULA.tools.labels([o]);
    else if (act === "delete") deleteOrder(o);
  }

  // ---------- Подробная карточка ----------
  function openDetail(id) {
    state.detailId = id;
    renderDetail();
    openModal("modal-detail");
  }

  function renderDetail() {
    var o = state.orders.filter(function (x) { return x.id === state.detailId; })[0];
    if (!o) { closeModal("modal-detail"); return; }
    var urls = photoUrls(o);
    var link = safeUrl(o.supplier_link);
    var phone = o.client_phone ? '<a href="tel:' + esc(o.client_phone) + '">' + esc(o.client_phone) + "</a>" : "—";

    $("#detail-title").textContent = t("detail_title", { n: o.order_number });
    // Сверху — где посылка сейчас и что сделать; расчёты, контакты и история свёрнуты (раскрытое остаётся раскрытым)
    var pa = primaryAction(o), was = {};
    $$("#detail-body details[data-fold]").forEach(function (d) { was[d.getAttribute("data-fold")] = d.open; });
    var same = $("#detail-body .detail") && $("#detail-body .detail").getAttribute("data-id") === String(o.id);
    function fold(k, title, html) {
      return !html ? "" : '<details class="dt-fold" data-fold="' + k + '"' + (same && was[k] ? " open" : "") + "><summary>" + esc(title) + "</summary>" + html + "</details>";
    }
    var road = ULA.road ? ULA.road.journeyHtml(o, t("status_" + o.status), photoThumbs(o)[0]) : "";
    $("#detail-body").innerHTML =
      '<div data-id="' + esc(o.id) + '" class="detail">' + road +
        '<div class="dt-head">' + (urls.length ? '<button type="button" class="dt-pic" data-act="photo" data-i="0"><img src="' + esc(photoThumbs(o)[0]) + '" alt=""></button>' : "") +
          '<div class="dt-name"><span class="pill st-' + o.status + '">' + esc(t("status_" + o.status)) + "</span>" +
            '<div class="card-product"><h3>' + esc(o.product_ru) + "</h3>" + (o.product_zh ? '<p lang="zh-CN">' + esc(o.product_zh) + "</p>" : "") + "</div>" +
            '<p class="muted">' + esc(o.client_name || "") + (o.client_name ? ", " : "") + fmtDate(o.order_date) + "</p></div></div>" +
        payBarHtml(o) +
        (pa.act !== "open" && NEXT_WHY[pa.act] ? '<p class="dt-why">' + esc(t(NEXT_WHY[pa.act])) + "</p>" : "") +
        (pa.act === "open" ? "" : '<button type="button" class="btn btn-primary dt-next" data-act="' + pa.act + '" data-write>' + esc(pa.label) + "</button>") +
        // что не заполнено — одним блоком: полоска с кнопками «+ поле» (js/game.js), а если её нет — прежнее напоминание по заявке
        ((ULA.game && ULA.game.detailHtml(o)) || fillWarnHtml(o)) +
        (urls.length > 1 ? '<div class="thumbs thumbs-large">' + thumbsHtml(urls, 0, photoThumbs(o)) + "</div>" : "") +
        fold("plan", t("rd_f_plan"), (ULA.deadlines ? ULA.deadlines.orderHtml(o) : "") +
        (ULA.tracking ? ULA.tracking.buyerHtml(o) : "")) +   // путь заказа для клиента (файл 64)
        (ULA.teamorders ? ULA.teamorders.detailHtml(o) : "") +   // команда заказа, этапы, задержки (файл 69)
        fold("money", t("rd_f_money"), specsHtml(o) + moneyHtml(o, true) + (ULA.wallet ? ULA.wallet.orderHtml(o) : "")) +
        fold("people", t("rd_f_people"), clientBoxHtml(o.client) +
        (ULA.clientlinks && ULA.clientlinks.deliveryHtml ? ULA.clientlinks.deliveryHtml(o) : "") +
        '<dl class="info">' +
          "<div><dt>" + t("f_client") + "</dt><dd>" + esc(o.client_name) + "</dd></div>" +
          (o.shipment_id ? "<div><dt>" + t("sh_tag") + "</dt><dd>" + esc((ULA.shipments && ULA.shipments.name(o.shipment_id)) || "—") + "</dd></div>" : "") +
          "<div><dt>" + t("l_phone") + "</dt><dd>" + phone + "</dd></div>" +
          "<div><dt>" + t("l_wechat") + "</dt><dd>" + esc(o.client_wechat || "—") + "</dd></div>" +
          "<div><dt>" + t("l_supplier") + "</dt><dd>" + esc(o.supplier || "—") + "</dd></div>" +
          (o.supplier_wechat ? "<div><dt>" + t("l_supplier_wechat") + "</dt><dd>" + esc(o.supplier_wechat) + "</dd></div>" : "") +
          (link ? "<div><dt>" + t("l_link") + '</dt><dd><a href="' + esc(link) + '" target="_blank" rel="noopener">' + esc(link) + "</a></dd></div>" : "") +
          (o.tracking_number ? "<div><dt>" + t("trk_title") + '</dt><dd class="trk-dd">' + esc(o.tracking_number) + "</dd></div>" : "") +
          (o.delivery_info ? "<div><dt>" + t("l_delivery_info") + "</dt><dd>" + esc(o.delivery_info) + "</dd></div>" : "") +
          (o.client_comment ? "<div><dt>" + t("l_comment_client") + "</dt><dd>" + esc(o.client_comment) + "</dd></div>" : "") +
          (o.admin_comment ? "<div><dt>" + t("l_comment_admin") + "</dt><dd>" + esc(o.admin_comment) + "</dd></div>" : "") +
        "</dl>") +
        fold("history", t("history_title"), statusHistoryHtml(o.status_history, o)) +
        '<div class="card-actions">' +
          '<button type="button" class="btn btn-primary" data-act="edit" data-write>' + t("edit") + "</button>" +
          '<button type="button" class="btn" data-act="status" data-write>' + t("change_status") + "</button>" +
          '<button type="button" class="btn" data-act="repeat" data-write>' + t("tpl_repeat") + "</button>" +
          '<button type="button" class="btn" data-act="notify" data-write>' + t("client_notify") + "</button>" +
          '<button type="button" class="btn" data-act="link">' + t("client_link") + "</button>" +
          '<button type="button" class="btn" data-act="invoice">' + t("inv_btn") + "</button>" +
          '<button type="button" class="btn" data-act="labels">' + t("lb_btn") + "</button>" +
          '<button type="button" class="btn btn-danger owner-only" data-act="delete" data-write>' + t("remove") + "</button>" +
        "</div>" +
      "</div>";
    if (road) ULA.road.mount($("#detail-body"));
  }

  // оплата одной полосой: зелёное — получено, остальное — долг клиента
  function payBarHtml(o) {
    if (o.status === "cancelled") return "";
    if (o.client_price == null) return '<div class="dt-pay none"><p><b>' + esc(t("ca_price_unknown")) + "</b></p></div>";
    var paid = num(o.paid_amount), left = Math.max(0, num(o.balance_som)), all = paid + left, c = o.client_currency;
    var p = all > 0 ? Math.min(100, Math.round(paid / all * 100)) : 100;
    return '<div class="dt-pay' + (left ? "" : " full") + '"><p><b>' + esc(left ? t("ca_left", { s: cur(left, c) }) : t("pay_full")) + "</b><span>" + esc(t("rd_paid", { a: cur(paid, c), b: cur(all, c) })) +
      '</span></p><i style="--p:' + p + '%"></i></div>';
  }

  // Здесь только история статусов, без внутренних заметок и расчётов.
  function historyEventText(item, order) {
    if (item.event_type === "payment") {
      return t("history_payment", { amount: cur(item.paid_total, order && order.client_currency) });
    }
    if (item.event_type === "address") return t("history_address");
    if (item.event_type === "stage") return ULA.tracking ? ULA.tracking.historyText(item) : t("tk_h_stage");   // файл 64
    return t("status_" + (item.new_status || item.status));
  }

  function cardHistoryHtml(order) {
    var items = order.status_history || [];
    // У старых заказов истории ещё нет, поэтому показываем их статус и дату обновления.
    if (!items.length) {
      if (!order.status || !order.updated_at) return "";
      return '<p class="card-history"><span class="card-history-label">' + esc(t("history_last")) +
        '</span><strong>' + esc(t("status_" + order.status)) + '</strong><time>' + esc(fmtTime(order.updated_at)) +
        '</time></p>';
    }
    var last = items.slice().sort(function (a, b) {
      return String(b.created_at).localeCompare(String(a.created_at));
    })[0];
    return '<p class="card-history"><span class="card-history-label">' + esc(t("history_last")) +
      '</span><strong>' + esc(historyEventText(last, order)) + '</strong><time>' + esc(fmtTime(last.created_at)) +
      '</time></p>';
  }

  function statusHistoryHtml(history, order) {
    var items = (history || []).slice().sort(function (a, b) {
      return String(a.created_at).localeCompare(String(b.created_at));
    });
    return '<section class="status-history"><h3>' + esc(t("history_title")) + '</h3>' +
      (items.length ? '<ol>' + items.map(function (item) {
        return '<li><span class="status-history-name">' + esc(historyEventText(item, order)) +
          '</span><time>' + esc(new Date(item.created_at).toLocaleString(locale())) + '</time></li>';
      }).join("") + '</ol>' : '<p class="muted">' + esc(t("history_empty")) + '</p>') + '</section>';
  }

  // ---------- Статус ----------
  function openStatus(o) {
    state.statusId = o.id;
    renderStatusList();
    openModal("modal-status");
  }

  function renderStatusList() {
    var o = state.orders.filter(function (x) { return x.id === state.statusId; })[0];
    if (!o) return;
    $("#status-list").innerHTML = STATUSES.map(function (s) {
      return '<button type="button" class="status-option st-' + s + (o.status === s ? " current" : "") + (nextStatus(o) === s ? " suggested" : "") +
        '" data-status="' + s + '"><span class="dot"></span>' + esc(t("status_" + s)) + "</button>";
    }).join("");
  }

  async function setStatus(id, status) {
    var prev = (state.orders.filter(function (x) { return x.id === id; })[0] || {}).status;
    var res = await db.from("orders").update({ status: status }).eq("id", id);
    if (res.error) { handleError(res.error); return; }
    var o = state.orders.filter(function (x) { return x.id === id; })[0];
    if (o) {
      o.status = status;
      var historyRes = await db.from("order_status_history")
        .select("event_type, new_status, paid_total, created_at").eq("order_id", id).order("created_at", { ascending: true });
      if (!historyRes.error) o.status_history = historyRes.data;
    }
    closeModal("modal-status");
    renderAll();
    if ($("#modal-detail").classList.contains("open")) renderDetail();
    toast(t("status_changed"), "ok");
    if (prev !== status) tgNotify([id]);
    // отменённый заказ не участвует в делёже партии: пересчитываем
    if (o && o.shipment_id && (status === "cancelled" || prev === "cancelled")) {
      await db.rpc("shipment_recalc", { p_shipment: o.shipment_id });
      await loadOrders();
    }
    // предлагаем сразу сообщить клиенту (можно отключить галочкой в самом окне)
    if (o && prev !== status && ULA.notify.autoEnabled()) ULA.notify.open(o, { afterStatus: true });
  }

  // ---------- Ссылка клиенту ----------
  function openLink(o, isNew) {
    state.linkOrderId = o.id;
    renderLinkModal(o);
    var nh = $("#link-new");
    if (nh) nh.classList.toggle("hidden", !isNew);
    openModal("modal-link");
    cabLoad(o);
    var url = clientUrl(o);
    if (url) copyText(url).then(function (ok) { if (ok) toast(t("copied"), "ok"); });
  }

  // Показываем только те кнопки ссылки, которые сейчас доступны.
  function renderLinkModal(o) {
    var url = clientUrl(o), active = !!url;
    $("#link-state").textContent = t(active ? "link_active" : "link_disabled");
    $("#link-input").value = url;
    $("#link-input").classList.toggle("hidden", !active);
    $("#link-active-controls").classList.toggle("hidden", !active);
    $("#link-rotate").textContent = t(active ? "link_rotate" : "link_create");
    $("#link-rotate").classList.toggle("hidden", state.readOnly);
    $("#link-revoke").classList.toggle("hidden", !active || state.readOnly);
    // есть телефон клиента — WhatsApp сразу открывает его чат, не нужно искать контакт
    var ph = String(o.client_phone || (o.client && o.client.phone) || "").replace(/\D/g, "");
    $("#link-wa").href = active
      ? "https://wa.me/" + (ph.length >= 9 ? ph : "") + "?text=" + encodeURIComponent(t("wa_text", { n: o.order_number }) + " " + url)
      : "#";
    $("#link-open").href = active ? url : "#";
  }

  // ---------- Общая ссылка клиента (все его заказы) ----------
  function cabUrl(token) {
    var base = location.origin + location.pathname.replace(/index\.html$/, "");
    return base + "?c=" + token;
  }

  function renderCabBox(token) {
    var url = token ? cabUrl(token) : "";
    $("#cab-input").value = url;
    $("#cab-input").classList.toggle("hidden", !token);
    $("#cab-copy").classList.toggle("hidden", !token);
    $("#cab-wa").classList.toggle("hidden", !token);
    $("#cab-wa").href = token ? "https://wa.me/?text=" + encodeURIComponent(t("lk_all_wa") + " " + url) : "#";
    $("#cab-create").classList.toggle("hidden", !!token || state.readOnly);
    $("#cab-revoke").classList.toggle("hidden", !token || state.readOnly);
  }

  async function cabLoad(o) {
    renderCabBox("");
    $("#cab-create").classList.add("hidden");
    try {
      var res = await db.rpc("client_cabinet", { p_order_id: o.id, p_action: "get" });
      if (res.error) throw res.error;
      if (state.linkOrderId === o.id) renderCabBox(res.data || "");
    } catch (err) {
      console.error(err);
      if (state.linkOrderId === o.id) renderCabBox("");
    }
  }

  async function cabAction(action) {
    var o = state.orders.find(function (x) { return x.id === state.linkOrderId; });
    if (!o || state.readOnly) return;
    if (action === "revoke" && !window.confirm(t("lk_all_confirm_revoke"))) return;
    var btn = $(action === "create" ? "#cab-create" : "#cab-revoke");
    btn.disabled = true;
    try {
      var res = await db.rpc("client_cabinet", { p_order_id: o.id, p_action: action });
      if (res.error) throw res.error;
      renderCabBox(res.data || "");
      if (action === "create") {
        await copyText(cabUrl(res.data));
        toast(t("lk_all_created"), "ok");
      } else {
        toast(t("lk_all_revoked"), "ok");
      }
    } catch (err) {
      handleError(err);
    } finally {
      btn.disabled = false;
    }
  }

  async function rotateClientLink() {
    var o = state.orders.find(function (x) { return x.id === state.linkOrderId; });
    if (!o || state.readOnly) return;
    if (o.public_token && !window.confirm(t("link_confirm_rotate", { n: o.order_number }))) return;
    var button = $("#link-rotate");
    button.disabled = true;
    try {
      var res = await db.rpc("rotate_client_link", { p_order_id: o.id });
      if (res.error) throw res.error;
      o.public_token = res.data;
      renderLinkModal(o);
      await copyText(clientUrl(o));
      toast(t("link_created"), "ok");
    } catch (err) {
      handleError(err);
    } finally {
      button.disabled = false;
    }
  }

  async function revokeClientLink() {
    var o = state.orders.find(function (x) { return x.id === state.linkOrderId; });
    if (!o || !o.public_token || state.readOnly) return;
    if (!window.confirm(t("link_confirm_revoke", { n: o.order_number }))) return;
    var button = $("#link-revoke");
    button.disabled = true;
    try {
      var res = await db.rpc("revoke_client_link", { p_order_id: o.id });
      if (res.error) throw res.error;
      o.public_token = null;
      renderLinkModal(o);
      toast(t("link_revoked"), "ok");
    } catch (err) {
      handleError(err);
    } finally {
      button.disabled = false;
    }
  }

  // ---------- Удаление ----------
  async function deleteOrder(o) {
    if (!window.confirm(t("confirm_delete", { n: o.order_number }))) return;
    try {
      var paths = (o.order_photos || []).map(function (p) { return p.storage_path; });
      if (paths.length) await db.storage.from(BUCKET).remove(withThumbs(paths));
      var res = await db.from("orders").delete().eq("id", o.id);
      if (res.error) throw res.error;
      closeModal("modal-detail");
      if (o.shipment_id) {
        // остальные заказы партии делят её доставку заново
        await db.rpc("shipment_recalc", { p_shipment: o.shipment_id });
        await loadOrders();
      } else {
        state.orders = state.orders.filter(function (x) { return x.id !== o.id; });
        renderAll();
      }
      toast(t("deleted"), "ok");
    } catch (err) {
      handleError(err);
    }
  }

  // ---------- Форма заказа ----------
  function fillStatusSelect(value) {
    $("#f-status").innerHTML = STATUSES.map(function (s) {
      return '<option value="' + s + '">' + esc(t("status_" + s)) + "</option>";
    }).join("");
    $("#f-status").value = value || "new";
  }

  function releasePending() {
    form.pending.forEach(function (p) { URL.revokeObjectURL(p.preview); });
    form.pending = [];
  }

  // Короткая форма: у нового заказа видно только главное (клиент, товар, цена, вес, оплата, фото).
  // Валюты, тариф, поставщик и прочее берутся из настроек и прячутся под «Показать все поля».
  // Выбор «показывать всё» запоминается на этом устройстве. Изменение заказа — всегда полная форма.
  function formFullPref() { try { return localStorage.getItem("ula_form_full") === "1"; } catch (e) { return false; } }
  function setFormShort(on) {
    if (!on) $("#order-form").classList.remove("form-quick");   // «все поля» — значит, и не быстрый заказ
    $("#order-form").classList.toggle("form-short", on);
    $("#f-more").textContent = t(on ? "f_more_show" : "f_more_hide");
    $("#f-more").classList.remove("hidden");   // короткий режим работает и при правке
  }

  // Быстрый заказ: у нового заказа видно только 3 поля — клиент, товар, цена для клиента. Юани, курс, доставка, фото и
  // остальное дополняются потом в полной форме (пустое подскажет «Сегодня»). Скрытые поля сохраняются со своими значениями
  // (количество 1, курс по умолчанию). Выбор запоминается на этом устройстве; по умолчанию включён.
  function formQuickPref() { try { return localStorage.getItem("ula_form_quick") !== "0"; } catch (e) { return true; } }
  function setFormQuick(on) {
    var f = $("#order-form");
    f.classList.toggle("form-quick", on);
    $("#f-quick").classList.toggle("active", on);
    $("#f-quick").setAttribute("aria-pressed", on ? "true" : "false");
    if (on) $("#f-more").textContent = t("f_quick_more");
    else setFormShort(f.classList.contains("form-short"));
  }
  function saveQuickPref(on) { try { localStorage.setItem("ula_form_quick", on ? "1" : "0"); } catch (e) { /* ignore */ } }

  // Поля по этапу работы: вес и трек-номер нужны не при первой заявке, а когда заказ дошёл до склада в Китае.
  // Скрытое поле остаётся в форме со своим значением: при сохранении оно НЕ стирается.
  var EARLY_STAGES = ["new", "awaiting_payment", "purchasing"];
  function applyFormStage() {
    var early = EARLY_STAGES.indexOf($("#f-status").value || "new") !== -1;
    $("#order-form").classList.toggle("stage-early", early);
  }

  // Ошибка в поле: поле показываем, даже если оно было спрятано в короткой форме
  function revealField(el) {
    if (!el) return;
    var f = $("#order-form");
    if (f.classList.contains("form-short") && el.closest(".adv")) setFormShort(false);
    if (el.closest(".stage-late")) f.classList.add("stage-all");
  }
  function clearFieldError(el) {
    if (!el || !el.classList || !el.classList.contains("invalid")) return;
    el.classList.remove("invalid");
    el.removeAttribute("aria-invalid");
    var p = el.parentNode && el.parentNode.querySelector(".field-err");
    if (p) p.remove();
  }
  function showFieldError(id, message) {
    var el = $("#f-" + id);
    if (!el) return;
    revealField(el);
    clearFieldError(el);
    el.classList.add("invalid");
    el.setAttribute("aria-invalid", "true");
    var p = document.createElement("p");
    p.className = "field-err";
    p.setAttribute("role", "alert");
    p.textContent = message;
    el.parentNode.appendChild(p);
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    el.scrollIntoView({ block: "center" });
  }
  function focusField(id) {
    var el = $("#f-" + id);
    if (!el) return;
    revealField(el);
    try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
    el.scrollIntoView({ block: "center" });
  }
  function fieldLabel(id) {
    var el = $("#f-" + id), lab = el && el.closest("label"), sp = lab && lab.querySelector("span");
    return sp ? sp.textContent : id;
  }
  var NUM_FIELDS = ["quantity", "unit_price_cny", "exchange_rate", "weight_kg", "delivery_cost", "delivery_tariff", "delivery_rate", "client_price", "paid_amount", "markup"];
  // первая ошибка формы или null. Числа: пусто или число ≥ 0 (раньше «abc» молча становилось нулём)
  function validateForm() {
    var v = function (id) { return $("#f-" + id).value.trim(); };
    if (!v("client_name")) return { id: "client_name", msg: t("req_client") };
    if (!v("product_ru")) return { id: "product_ru", msg: t("req_product") };
    for (var i = 0; i < NUM_FIELDS.length; i++) {
      var raw = v(NUM_FIELDS[i]);
      if (raw === "") continue;
      var n = Number(raw.replace(/\s/g, "").replace(",", "."));
      if (!isFinite(n) || n < 0) return { id: NUM_FIELDS[i], msg: t("f_err_num", { f: fieldLabel(NUM_FIELDS[i]) }) };
    }
    return null;
  }
  // ошибка из базы: если в ней названо поле формы — показать это поле
  function fieldFromError(err) {
    var txt = String((err && (err.message + " " + (err.details || "") + " " + (err.hint || ""))) || "");
    var keys = Object.keys(readForm());
    for (var i = 0; i < keys.length; i++) if (new RegExp("\\b" + keys[i] + "\\b").test(txt)) return keys[i];
    return null;
  }

  // несохранённые изменения: сравниваем форму с тем, что было при открытии
  function formSignature() {
    return JSON.stringify(readForm()) + "|" + (form.clientId || "") + "|" + form.pending.length + "|" + form.removed.length;
  }
  function formDirty() { return form.snapshot != null && form.snapshot !== formSignature(); }
  function requestClose(id) {
    if (id === "modal-order" && !form.saving && formDirty()) {
      $("#f-unsaved").classList.remove("hidden");
      $("#f-unsaved-keep").focus();
      return;
    }
    closeModal(id);
  }

  // ---------- Выбор клиента по постоянному номеру ----------
  function pickedClient() {
    if (!form.clientId) return null;
    var c = (state.clients || []).filter(function (x) { return x.id === form.clientId; })[0];
    if (!c && form.editing && form.editing.client && form.editing.client.id === form.clientId) c = form.editing.client;   // клиент заказа приходит вместе с заказом
    return c || null;
  }
  function setPickedClient(id) {
    form.clientId = id || null;
    var c = pickedClient();
    $("#f-client-chosen").classList.toggle("hidden", !c);
    $("#f-client_search").parentNode.classList.add("hidden");   // поиск — в самом поле «Клиент»
    $("#f-client-results").classList.add("hidden");
    $("#f-client_search").value = "";
    if (c) {
      $("#f-client-chosen-t").textContent = t("cp_chosen", { name: c.name || t("cp_noname"), info: clientInfo(c) });
      $("#f-client_name").value = c.name || $("#f-client_name").value;
      if (c.phone && !$("#f-client_phone").value.trim()) $("#f-client_phone").value = c.phone;
    }
    var dn = $("#f-client_name"); clearFieldError(dn);
  }
  // последний заказ клиента: по нему различаются люди с одинаковым именем и без телефона
  function lastOrderNo(c) {
    var os = (c.orders || []).slice().sort(function (x, y) { return String(y.order_date).localeCompare(String(x.order_date)) || String(y.order_number).localeCompare(String(x.order_number)); });
    return os.length ? t("cp_last", { n: os[0].order_number }) : "";
  }
  function clientInfo(c) {
    return [c.phone ? fmtPhone(c.phone) : t("cp_nophone"), c.city || (c.address ? "" : t("cp_noaddr")), c.orders ? t("cp_orders", { n: c.orders.length }) : "", lastOrderNo(c)].filter(Boolean).join(" · ");
  }
  async function renderClientPick() {
    var q = $("#f-client_name").value.trim().toLowerCase(), box = $("#f-client-results");
    if (q.length < 2) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    if (!q) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    if (!state.clients.length && !state.clientsLoading && db && state.ws) await loadClients();   // список клиентов ещё не открывали
    var digits = q.replace(/\D/g, "");
    var found = (state.clients || []).filter(function (c) {
      return String(c.name || "").toLowerCase().indexOf(q) !== -1 || (c.telegram && String(c.telegram).toLowerCase().indexOf(q.replace(/^@/, "")) !== -1) ||
        (digits.length >= 3 && String(c.phone || "").replace(/\D/g, "").indexOf(digits) !== -1);
    }).slice(0, 8);
    box.classList.remove("hidden");
    box.innerHTML = found.length
      ? found.map(function (c) { return '<button type="button" class="cp-item" role="option" data-pick="' + esc(c.id) + '"><b>' + esc(c.name || t("cp_noname")) + "</b><small>" + esc(clientInfo(c)) + "</small></button>"; }).join("")
      : "";
    if (!found.length) box.classList.add("hidden");   // не нашли — значит новый клиент, лишняя надпись не нужна
  }

  function openOrderForm(o) {
    if (!o && ULA.guest && !ULA.guest.canCreateOrder()) return;   // гость: не больше 5 заказов (файл 94)
    if (!o && ULA.plans && !ULA.plans.canCreate()) { ULA.plans.offer("limit"); return; }   // файл 87
    releasePending();
    form.editing = o || null;
    form.existing = o ? sortedPhotos(o) : [];
    form.removed = [];
    form.snapshot = null;
    $("#f-unsaved").classList.add("hidden");
    $("#order-form").classList.remove("stage-all");
    $$("#order-form .invalid").forEach(clearFieldError);

    var set = function (id, v) { $("#f-" + id).value = v == null ? "" : v; };
    // быстрые шаблоны — только для нового заказа; при правке существующего их нет
    $("#tpl-row").classList.toggle("hidden", !!o);
    setTemplateNote("");
    markTemplate("");
    $("#f-supplier_link").setAttribute("placeholder", "https://");
    $("#order-form-title").textContent = t(o ? "edit_order" : "new_order");
    setFormShort(!formFullPref());
    setFormQuick(!o && formQuickPref());
    fillStatusSelect(o ? o.status : "new");
    applyFormStage();

    if (o) {
      set("order_number", o.order_number);
      set("order_date", o.order_date);
      set("client_name", o.client_name);
      set("client_phone", o.client_phone);
      set("client_wechat", o.client_wechat);
      set("product_ru", o.product_ru);
      set("product_zh", o.product_zh);
      set("supplier", o.supplier);
      set("supplier_link", o.supplier_link);
      set("supplier_wechat", o.supplier_wechat);
      fillCurrencySelect($("#f-purchase_currency"), o.purchase_currency || "CNY", PURCHASE_CURRENCIES);
      fillCurrencySelect($("#f-client_currency"), o.client_currency || "KGS");
      fillCurrencySelect($("#f-delivery_currency"), o.delivery_currency || o.client_currency || "USD", deliveryCurrencies(o.client_currency || "KGS"));
      set("delivery_tariff", numStr(o.delivery_tariff));
      set("delivery_rate", numStr(o.delivery_rate));
      set("quantity", numStr(o.quantity));
      set("unit_price_cny", numStr(o.unit_price_cny));
      set("exchange_rate", numStr(o.exchange_rate));
      set("weight_kg", numStr(o.weight_kg));
      set("delivery_cost", numStr(o.delivery_cost));
      set("paid_amount", numStr(o.paid_amount));
      set("client_price", o.client_price == null ? "" : String(num(o.client_price)));
      set("markup", o.client_price != null && num(o.cost_som) > 0
        ? String(Math.round((num(o.client_price) / num(o.cost_som) - 1) * 1000) / 10) : "");
      set("tracking_number", o.tracking_number);
      set("delivery_info", o.delivery_info);
      set("client_comment", o.client_comment);
      set("admin_comment", o.admin_comment);
    } else {
      // валюты по умолчанию — из настроек кабинета
      var ws = state.ws || {};
      fillCurrencySelect($("#f-purchase_currency"), ws.default_purchase_currency || "CNY", PURCHASE_CURRENCIES);
      fillCurrencySelect($("#f-client_currency"), ws.default_client_currency || "KGS");
      fillCurrencySelect($("#f-delivery_currency"), ws.default_delivery_currency || "USD", deliveryCurrencies($("#f-client_currency").value));
      set("delivery_tariff", numStr(ws.default_delivery_tariff));
      set("order_number", ""); // номер выдаст база после сохранения
      set("order_date", todayISO());
      ["client_name", "client_phone", "client_wechat", "product_ru", "product_zh", "supplier",
        "supplier_link", "supplier_wechat", "unit_price_cny", "weight_kg", "tracking_number", "delivery_info", "client_comment", "admin_comment"
      ].forEach(function (id) { set(id, ""); });
      set("quantity", "1");
      set("exchange_rate", lastRateFor($("#f-purchase_currency").value, $("#f-client_currency").value));
      set("delivery_cost", "");
      set("delivery_rate", lastRateFor($("#f-delivery_currency").value, $("#f-client_currency").value));
      set("paid_amount", "");
      set("client_price", "");
      set("markup", "");
    }
    var sn = $("#f-ship-note");
    if (o && o.shipment_id) {
      sn.textContent = t("sh_order_note", { n: (ULA.shipments && ULA.shipments.name(o.shipment_id)) || "" });
      sn.classList.remove("hidden");
    } else sn.classList.add("hidden");
    updateCalc();
    renderPhotoPreviews();
    setPickedClient(o && o.client_id ? o.client_id : null);
    form.snapshot = formSignature();
    openModal("modal-order");
    if (!o) fillRatesWhenReady();
    var body = $("#order-form .modal-body");
    if (body) body.scrollTop = 0;
  }

  // ---------- Быстрые шаблоны (js/templates.js): только подставляют значения в обычную форму ----------
  function setTemplateNote(text) {
    var n = $("#tpl-note");
    n.textContent = text || "";
    n.classList.toggle("hidden", !text);
  }
  function markTemplate(kind) {
    form.template = kind || "";
    $$("#tpl-row [data-tpl]").forEach(function (b) {
      var on = b.getAttribute("data-tpl") === kind;
      b.classList.toggle("active", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  // «Заказ с 1688» / «Заказ с Taobao»: закупка в юанях, сегодняшний курс, название площадки в поставщике, поле ссылки
  function applyTemplate(kind, quiet) {
    if (form.editing || !ULA.templates) return;
    if (!quiet) setFormQuick(false);   // шаблон заполняет поставщика и курс — их видно
    var names = ULA.templates.kinds().map(function (k) { return ULA.templates.platform(k, {}).supplier; });
    var sup = $("#f-supplier"), link = $("#f-supplier_link");
    if (form.template === kind && !quiet) {   // повторное нажатие — снять шаблон
      if (names.indexOf(sup.value.trim()) !== -1) sup.value = "";
      link.setAttribute("placeholder", "https://");
      markTemplate("");
      setTemplateNote("");
      return;
    }
    var d = ULA.templates.platform(kind, { ws: state.ws, rate: lastRateFor });
    if (!d) return;
    fillCurrencySelect($("#f-purchase_currency"), d.purchase_currency, PURCHASE_CURRENCIES);
    if (d.exchange_rate) $("#f-exchange_rate").value = d.exchange_rate;
    if (!sup.value.trim() || names.indexOf(sup.value.trim()) !== -1) sup.value = d.supplier;   // свой поставщик не затирается
    link.setAttribute("placeholder", d.supplier_link_placeholder);
    markTemplate(kind);
    setTemplateNote(t("tpl_note_platform", { name: d.supplier }));
    updateCurrencyLabels();
    updateCalc();
    if (!quiet) focusField(link.value.trim() ? "product_ru" : "supplier_link");
  }
  // вставили ссылку на товар — площадка определяется сама
  function onSupplierLinkInput() {
    if (form.editing || !ULA.templates) return;
    var kind = ULA.templates.kindOfLink($("#f-supplier_link").value);
    if (kind && kind !== form.template) applyTemplate(kind, true);
  }

  // «Повторить заказ»: новый заказ тому же клиенту с тем же товаром. Что переносится, а что нет — js/templates.js.
  function openOrderRepeat(o) {
    if (!o || !ULA.templates || state.readOnly) return;
    var client = o.client_id ? ((state.clients || []).filter(function (x) { return x.id === o.client_id; })[0] || o.client || null) : null;
    var dl = ULA.clientlinks && ULA.clientlinks.deliveryOf ? ULA.clientlinks.deliveryOf(o.id) : null;
    var r = ULA.templates.repeat(o, { client: client, delivery: dl, rate: lastRateFor });
    var f = r.fields;
    openOrderForm(null);
    var set = function (id, v) { $("#f-" + id).value = v == null ? "" : String(v); };
    fillCurrencySelect($("#f-purchase_currency"), f.purchase_currency, PURCHASE_CURRENCIES);
    fillCurrencySelect($("#f-client_currency"), f.client_currency);
    fillCurrencySelect($("#f-delivery_currency"), f.delivery_currency, deliveryCurrencies(f.client_currency));
    ["client_name", "client_phone", "client_wechat", "product_ru", "product_zh", "supplier", "supplier_link", "supplier_wechat", "delivery_info"]
      .forEach(function (k) { set(k, f[k]); });
    set("quantity", numStr(f.quantity));
    set("unit_price_cny", f.unit_price_cny == null ? "" : numStr(f.unit_price_cny));
    set("delivery_tariff", f.delivery_tariff == null ? "" : numStr(f.delivery_tariff));
    set("exchange_rate", f.exchange_rate);
    set("delivery_rate", f.delivery_rate);
    setPickedClient(f.client_id || null);
    $("#tpl-row").classList.add("hidden");
    setFormShort(false);   // показываем все поля: человек должен видеть всё, что перенесено
    setTemplateNote(t("tpl_note_repeat", { n: r.from || "—" }) + (r.addressSkipped ? " " + t("tpl_note_addr") : ""));
    updateCurrencyLabels();
    updateCalc();
    form.snapshot = formSignature();   // перенесённое — исходное состояние формы: закрытие без правок ничего не спрашивает
    focusField("product_ru");
  }

  // Открыть форму нового заказа, уже заполненную из «Расчёта цены» (js/quote.js)
  function openOrderPrefill(d) {
    openOrderForm(null);
    setFormQuick(false);   // из «Расчёта» перенесено много цифр — показываем их
    var set = function (id, v) { $("#f-" + id).value = v == null || v === 0 ? "" : String(v); };
    fillCurrencySelect($("#f-purchase_currency"), d.purchase_currency, PURCHASE_CURRENCIES);
    fillCurrencySelect($("#f-client_currency"), d.client_currency);
    fillCurrencySelect($("#f-delivery_currency"), d.delivery_currency, deliveryCurrencies(d.client_currency));
    set("quantity", d.quantity);
    set("unit_price_cny", d.unit_price);
    set("exchange_rate", d.exchange_rate);
    set("weight_kg", d.weight);
    set("delivery_tariff", d.tariff);
    set("delivery_cost", d.delivery_cost);
    set("delivery_rate", d.delivery_rate);
    set("client_price", d.client_price);
    set("markup", d.markup);
    set("product_ru", d.product_ru);
    set("supplier_link", d.supplier_link);
    updateCalc();
  }

  // Цена из «Расчёта» для уже существующего заказа (заявки клиента): открываем заказ и подставляем цифры
  function openOrderApply(o, d) {
    openOrderForm(o);
    var set = function (id, v) { $("#f-" + id).value = v == null || v === 0 ? "" : String(v); };
    fillCurrencySelect($("#f-purchase_currency"), d.purchase_currency, PURCHASE_CURRENCIES);
    fillCurrencySelect($("#f-client_currency"), d.client_currency);
    fillCurrencySelect($("#f-delivery_currency"), d.delivery_currency, deliveryCurrencies(d.client_currency));
    set("quantity", d.quantity);
    set("unit_price_cny", d.unit_price);
    set("exchange_rate", d.exchange_rate);
    set("weight_kg", d.weight);
    set("delivery_tariff", d.tariff);
    set("delivery_cost", d.delivery_cost);
    set("delivery_rate", d.delivery_rate);
    set("client_price", d.client_price);
    set("markup", d.markup);
    if (o.status === "new") $("#f-status").value = "awaiting_payment";   // цена названа — ждём оплату
    updateCalc();
  }

  // Себестоимость по тому, что сейчас вписано в форме (в валюте клиента)
  function currentCost() {
    return parseNum($("#f-quantity").value) * parseNum($("#f-unit_price_cny").value) * parseNum($("#f-exchange_rate").value) +
      parseNum($("#f-delivery_cost").value) * parseNum($("#f-delivery_rate").value);
  }

  // Курс для нового заказа: сначала «Мой курс» байера, иначе последний введённый в заказе
  // Курс подставляется сам: 1) «Мой курс» байера (Настройки → Мои курсы); 2) рыночный на сегодня (open.er-api.com,
  // обновляется раз в день, в браузере хранится 6 часов); 3) последний введённый в заказе на этом устройстве.
  // rateSource возвращает и откуда курс — это пишется под полем курса.
  function rateSource(a, b) {
    if (a === b) return { value: "1", src: "same" };
    var mine = ULA.fx.myRate(a, b);
    if (mine != null) return { value: numStr(Math.round(mine * 10000) / 10000), src: "mine" };
    var m = ULA.fx.market(a, b);
    if (m) return { value: numStr(m >= 1 ? Math.round(m * 100) / 100 : Math.round(m * 10000) / 10000), src: "market" };
    var last = "";
    try { last = localStorage.getItem("cc_rate_" + a + "_" + b) || ""; } catch (e) { /* ignore */ }
    return { value: last, src: last ? "last" : "" };
  }
  function lastRateFor(a, b) { return rateSource(a, b).value; }

  // Подсказка под курсом заказа: откуда взят курс (свой / рыночный на сегодня / последний введённый)
  function updateRateHint() {
    var el = $("#rate-src");
    if (!el) return;
    var a = $("#f-purchase_currency").value, b = $("#f-client_currency").value, v = $("#f-exchange_rate").value.trim();
    var r = rateSource(a, b);
    var key = a === b || !v ? "" : (r.value && String(r.value) === v ? { mine: "f_rate_src_mine", market: "f_rate_src_market", last: "f_rate_src_last" }[r.src] || "" : "");
    el.textContent = key ? t(key) : "";
    el.classList.toggle("hidden", !key);
  }
  // Рыночный курс пришёл позже, чем открылась форма: подставить, если поле курса пустое
  function fillRatesWhenReady() {
    if (!ULA.fx || !ULA.fx.load) return;
    ULA.fx.load(false).then(function () {
      if (!$("#modal-order").classList.contains("open") || form.editing) return;
      var clean = !formDirty();
      var a = $("#f-purchase_currency").value, b = $("#f-client_currency").value;
      if (!$("#f-exchange_rate").value.trim()) $("#f-exchange_rate").value = lastRateFor(a, b);
      if (!$("#f-delivery_rate").value.trim()) $("#f-delivery_rate").value = lastRateFor($("#f-delivery_currency").value, b);
      updateCalc();
      if (clean) form.snapshot = formSignature();   // подставленный курс — не «несохранённая правка»
    }).catch(function () { /* без интернета — курс вводится руками */ });
  }

  // Подписи полей с кодом валюты: «Цена за единицу, CNY», «Курс: 1 CNY = ? KGS»
  function updateCurrencyLabels() {
    var a = $("#f-purchase_currency").value, b = $("#f-client_currency").value;
    var same = a === b;
    $("#lbl-price").textContent = t("f_price_cur", { c: a });
    $("#lbl-rate").textContent = same ? t("f_rate_same") : t("f_rate_cur", { a: a, b: b });
    $("#lbl-paid").textContent = t("f_paid_cur", { c: b });
    $("#lbl-client-price").textContent = t("f_client_price_cur", { c: b });
    var rate = $("#f-exchange_rate");
    rate.readOnly = same;
    if (same) rate.value = "1";

    // доставка
    var dc = $("#f-delivery_currency").value;
    var dSame = dc === b;
    $("#lbl-tariff").textContent = t("f_tariff_cur", { c: dc });
    $("#lbl-delivery").textContent = t("f_delivery_cur", { c: dc });
    $("#lbl-delivery-rate").textContent = dSame ? t("f_rate_same") : t("f_delivery_rate_cur", { a: dc, b: b });
    var dRate = $("#f-delivery_rate");
    dRate.readOnly = dSame;
    if (dSame) dRate.value = "1";
  }

  // Сменили валюту в заказе — обновить подписи и подставить знакомый курс
  function onCurrencyChange() {
    var a = $("#f-purchase_currency").value, b = $("#f-client_currency").value;
    $("#f-exchange_rate").value = lastRateFor(a, b);
    // список валют доставки зависит от валюты клиента
    var dSel = $("#f-delivery_currency");
    var dc = deliveryCurrencies(b).indexOf(dSel.value) !== -1 ? dSel.value : "USD";
    fillCurrencySelect(dSel, dc, deliveryCurrencies(b));
    $("#f-delivery_rate").value = lastRateFor(dc, b);
    updateCalc();
  }

  function onDeliveryCurrencyChange() {
    $("#f-delivery_rate").value = lastRateFor($("#f-delivery_currency").value, $("#f-client_currency").value);
    updateCalc();
  }

  function updateCalc() {
    updateCurrencyLabels();
    updateRateHint();
    var a = $("#f-purchase_currency").value, b = $("#f-client_currency").value;
    var q = parseNum($("#f-quantity").value);
    var p = parseNum($("#f-unit_price_cny").value);
    var r = parseNum($("#f-exchange_rate").value);
    var dc = $("#f-delivery_currency").value;
    var dAmount = parseNum($("#f-delivery_cost").value);   // в валюте доставки
    var dRate = parseNum($("#f-delivery_rate").value);
    var d = dAmount * dRate;                               // в валюте клиента
    var paid = parseNum($("#f-paid_amount").value);
    var goodsCny = q * p;
    var goodsSom = goodsCny * r;
    var cost = goodsSom + d;                                  // себестоимость
    var cp = $("#f-client_price").value.trim() ? parseNum($("#f-client_price").value) : null; // цена для клиента
    var total = cp != null ? cp : cost;                       // к оплате клиентом
    var profit = cp != null ? cp - cost : null;
    var bal = total - paid;
    $("#calc-goods-cny").textContent = money(q) + " × " + money(p) + " " + a + " = " + money(goodsCny) + " " + a;
    $("#calc-goods-som").textContent = a === b
      ? money(goodsSom) + " " + b
      : money(goodsCny) + " " + a + " × " + money(r) + " = " + money(goodsSom) + " " + b;
    $("#calc-delivery").textContent = dc === b
      ? money(d) + " " + b
      : money(dAmount) + " " + dc + " × " + money(dRate) + " = " + money(d) + " " + b;
    $("#calc-cost").textContent = money(cost) + " " + b;
    $("#calc-total").textContent = money(total) + " " + b;
    $("#calc-profit").textContent = profit == null ? "—"
      : money(profit) + " " + b + (cost > 0 ? " (" + money(Math.round(profit / cost * 1000) / 10) + "%)" : "");
    $(".calc-profit").classList.toggle("loss", profit != null && profit < 0);
    $("#calc-paid").textContent = money(paid) + " " + b;
    $("#calc-balance").textContent = money(bal) + " " + b;
    $(".calc-balance").classList.toggle("owe", bal > 0);
    $(".calc-balance").classList.toggle("clear", bal <= 0);
  }

  function renderPhotoPreviews() {
    var html = "";
    form.existing.forEach(function (p) {
      html += '<div class="pv"><img src="' + esc(thumbUrl(p.storage_path)) + '" alt="">' +
        '<button type="button" class="pv-x" data-rm-existing="' + esc(p.id) + '" aria-label="×">×</button></div>';
    });
    form.pending.forEach(function (p, i) {
      html += '<div class="pv"><img src="' + esc(p.preview) + '" alt="">' +
        '<button type="button" class="pv-x" data-rm-pending="' + i + '" aria-label="×">×</button></div>';
    });
    $("#photo-previews").innerHTML = html;
  }

  function readForm() {
    var val = function (id) { return $("#f-" + id).value.trim(); };
    var link = val("supplier_link");
    if (link && !/^https?:\/\//i.test(link)) link = "https://" + link;
    // номер заказа сюда не входит: его выдаёт база и он не меняется
    return {
      order_date: val("order_date") || todayISO(),
      status: val("status") || "new",
      client_name: val("client_name"),
      client_phone: val("client_phone") || null,
      client_wechat: val("client_wechat") || null,
      product_ru: val("product_ru"),
      product_zh: val("product_zh") || null,
      supplier: val("supplier") || null,
      supplier_link: link || null,
      supplier_wechat: val("supplier_wechat") || null,
      purchase_currency: $("#f-purchase_currency").value,
      client_currency: $("#f-client_currency").value,
      quantity: parseNum(val("quantity")),
      unit_price_cny: parseNum(val("unit_price_cny")),
      exchange_rate: parseNum(val("exchange_rate")),
      weight_kg: parseNum(val("weight_kg")),
      delivery_cost: parseNum(val("delivery_cost")),
      delivery_currency: $("#f-delivery_currency").value,
      delivery_tariff: parseNum(val("delivery_tariff")),
      delivery_rate: parseNum(val("delivery_rate")),
      client_price: val("client_price") ? parseNum(val("client_price")) : null,
      paid_amount: parseNum(val("paid_amount")),
      tracking_number: val("tracking_number").replace(/\s+/g, " ").slice(0, 100) || null,
      delivery_info: val("delivery_info") || null,
      client_comment: val("client_comment") || null,
      admin_comment: val("admin_comment") || null
    };
  }

  // ---------- Сжатие фото ----------
  // Фото с телефона (3–8 МБ) уменьшаем прямо в браузере, до загрузки:
  //   • заказ: до 1280 px и ~250 КБ, в WebP (если браузер умеет) — иначе JPEG;
  //   • маленькая копия для списков: 360 px, ~30 КБ, всегда JPEG («…_t.jpg» рядом с основным файлом).
  // Качество снижается по шагам, пока файл не станет меньше нужного размера. Данные о месте съёмки (EXIF) не сохраняются.
  var WEBP = (function () {
    try { return document.createElement("canvas").toDataURL("image/webp").indexOf("data:image/webp") === 0; } catch (e) { return false; }
  })();

  async function shrinkImage(file, maxSide, maxBytes, forceJpeg) {
    var QUALITY = [0.82, 0.74, 0.66, 0.58, 0.5];
    var best = null;
    try {
      var bmp = await createImageBitmap(file);
      var type = WEBP && !forceJpeg ? "image/webp" : "image/jpeg";
      var side = Math.min(maxSide, Math.max(bmp.width, bmp.height));
      for (var round = 0; round < 4; round++) {
        var scale = side / Math.max(bmp.width, bmp.height);
        var canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bmp.width * scale));
        canvas.height = Math.max(1, Math.round(bmp.height * scale));
        var g = canvas.getContext("2d");
        g.fillStyle = "#fff";                        // прозрачный PNG → белый фон, а не чёрный
        g.fillRect(0, 0, canvas.width, canvas.height);
        g.drawImage(bmp, 0, 0, canvas.width, canvas.height);
        for (var i = 0; i < QUALITY.length; i++) {
          var blob = await new Promise(function (resolve) { canvas.toBlob(resolve, type, QUALITY[i]); });
          if (!blob) continue;
          if (!best || blob.size < best.size) best = blob;
          if (blob.size <= maxBytes) return blob;
        }
        side = Math.round(side * 0.8);                // всё ещё большой — уменьшаем размер
      }
    } catch (e) {
      console.warn("Не удалось сжать фото, загружаем как есть", e);
    }
    return best && best.size < file.size ? best : (best || file);
  }

  // Маленькая копия есть только у фото, загруженных после сжатия (имя «…_m.webp/jpg»)
  function thumbPath(path) {
    return /_m\.(webp|jpg)$/.test(path || "") ? path.replace(/_m\.(webp|jpg)$/, "_t.jpg") : "";
  }
  function thumbUrl(path) { return photoUrl(thumbPath(path) || path); }
  function withThumbs(paths) {
    var all = [];
    paths.forEach(function (p) { all.push(p); var t = thumbPath(p); if (t) all.push(t); });
    return all;
  }

  async function uploadPhoto(orderId, file) {
    var blob = await shrinkImage(file, 1280, 260 * 1024);
    var small = await shrinkImage(file, 360, 32 * 1024, true);
    var type = blob.type || "image/jpeg";
    var name = orderId + "/" + uid();
    var path = name + "_m." + (type === "image/webp" ? "webp" : "jpg");
    if (type !== "image/webp" && type !== "image/jpeg") path = name + "." + (type.split("/")[1] || "jpg");   // не получилось сжать
    var up = await db.storage.from(BUCKET).upload(path, blob, { contentType: type, upsert: false });
    if (up.error) throw up.error;
    var tp = thumbPath(path);
    if (tp && small && small.type === "image/jpeg") {
      var upT = await db.storage.from(BUCKET).upload(tp, small, { contentType: "image/jpeg", upsert: false });
      if (upT.error) console.warn("thumb", upT.error);   // без маленькой копии фото всё равно работает
    }
    var ins = await db.from("order_photos").insert({ order_id: orderId, storage_path: path });
    if (ins.error) {
      await db.storage.from(BUCKET).remove(withThumbs([path]));
      throw ins.error;
    }
  }

  async function saveOrder(e) {
    e.preventDefault();
    if (form.saving) return;
    var bad = validateForm();
    if (bad) { showFieldError(bad.id, bad.msg); toast(bad.msg, "error"); return; }
    var v = readForm();
    // клиент: выбранный по постоянному номеру; не выбран — его определит база (по полному номеру телефона или создаст нового)
    if (form.clientId) v.client_id = form.clientId;
    var btn = $("#order-save");
    var quick = !form.editing && $("#order-form").classList.contains("form-quick");
    form.saving = true;
    btn.disabled = true;
    btn.textContent = t("saving");

    try {
      var orderId, statusChanged = false;
      if (form.editing) {
        var upd = await db.from("orders").update(v).eq("id", form.editing.id);
        if (upd.error) throw upd.error;
        orderId = form.editing.id;
        statusChanged = form.editing.status !== v.status;
      } else {
        v.workspace_id = state.ws.id;
        var ins = await db.from("orders").insert(v).select("id, order_number").single();
        if (ins.error) throw ins.error;
        orderId = ins.data.id;
      }
      if (v.exchange_rate > 0) {
        try { localStorage.setItem("cc_rate_" + v.purchase_currency + "_" + v.client_currency, String(v.exchange_rate)); } catch (err) { /* ignore */ }
      }
      if (v.delivery_rate > 0 && v.delivery_currency !== v.client_currency) {
        try { localStorage.setItem("cc_rate_" + v.delivery_currency + "_" + v.client_currency, String(v.delivery_rate)); } catch (err) { /* ignore */ }
      }

      if (form.removed.length) {
        await db.storage.from(BUCKET).remove(withThumbs(form.removed.map(function (p) { return p.storage_path; })));
        await db.from("order_photos").delete().in("id", form.removed.map(function (p) { return p.id; }));
      }

      var failed = 0;
      for (var i = 0; i < form.pending.length; i++) {
        try { await uploadPhoto(orderId, form.pending[i].file); }
        catch (err) { console.error(err); failed++; }
      }

      // заказ лежит в партии: вес или статус мог измениться — делим доставку партии заново
      var shipId = form.editing && form.editing.shipment_id;
      if (shipId) await db.rpc("shipment_recalc", { p_shipment: shipId });

      form.snapshot = null;
      closeModal("modal-order");
      if (failed) toast(t("photo_failed", { n: failed }), "error");
      else toast(form.editing ? t("saved") : t("saved") + ": № " + ins.data.order_number + (quick ? ". " + t("f_quick_saved") : ""), "ok");
      if (!form.editing && ULA.guest && ULA.guest.on()) ULA.guest.refresh();
      // заявка клиента: напомнить, что ещё пусто (не мешает сохранению)
      if (form.editing && form.editing.source === "request") {
        var left = missingFields(Object.assign({}, form.editing, v));
        if (left.length) setTimeout(function () { toast(t("rq_fill_left", { f: missingText(left) })); }, 1200);
      }
      var wasNew = !form.editing;
      await loadOrders();
      if (wasNew && ULA.plans) ULA.plans.load(state.ws);   // счётчик заказов месяца (файл 87)
      if (statusChanged) tgNotify([orderId]);   // клиенту в Telegram — новый статус
      // новый заказ: следующий шаг — отправить клиенту ссылку (на ней он подключит Telegram и дальше всё узнаёт сам)
      if (wasNew && !failed && !state.readOnly) {
        var fresh = state.orders.filter(function (x) { return x.id === orderId; })[0];
        if (fresh && clientUrl(fresh)) openLink(fresh, true);
      }
    } catch (err) {
      // ошибку в спрятанном поле не прячем: поле показывается и подсвечивается
      var bf = fieldFromError(err);
      if (bf) showFieldError(bf, String(err.message || t("error_generic")).slice(0, 160));
      else if ($("#order-form").classList.contains("form-short")) setFormShort(false);
      handleError(err);
    } finally {
      form.saving = false;
      btn.disabled = false;
      btn.textContent = t("save");
    }
  }

  function cleanPhone(v) {
    var p = String(v || "").replace(/[\s().\-]/g, "");
    if (p.indexOf("00") === 0) p = "+" + p.slice(2);
    return p;
  }

  // ---------- Помощники для частей сайта в отдельных файлах ----------
  ULA.buyersRender = function () { renderBuyers(); };
  ULA.buyersToggle = function (wsId) { return toggleBuyer(wsId); };   // js/buyercard.js: блокировка из карточки   // js/buyercard.js: перерисовать после сохранения меток
  ULA.core = {
    closeMenu: closeSectionMenu,
    $: $, $$: $$, esc: esc, toast: toast, handleError: handleError,
    money: money, numStr: numStr, parseNum: parseNum, locale: locale,
    curName: curName, fillCurrencySelect: fillCurrencySelect,
    countryName: countryName, countryByPhone: countryByPhone, countryFlag: countryFlag, fillCountrySelect: fillCountrySelect, COUNTRIES: COUNTRIES, openModal: openModal, openWorkspace: openWorkspace, enterAdmin: enterAdminOnce,
    fmtTime: fmtTime, state: state, WS_FIELDS: WS_FIELDS, APP_VERSION: APP_VERSION,
    num: num, cur: cur, fmtDate: fmtDate, fmtPhone: fmtPhone, cleanPhone: cleanPhone,
    photoUrl: photoUrl, thumbUrl: thumbUrl, photoThumbs: photoThumbs, shrinkImage: shrinkImage, openLightbox: openLightbox, showView: showView,
    clientUrl: clientUrl, copyText: copyText, closeModal: closeModal, uid: uid,
    loadClients: loadClients, renderClients: renderClients,
    switchTab: switchTab, openSettings: openSettings, getTheme: getTheme, applyTheme: applyTheme, deliveryCurrencies: deliveryCurrencies, PURCHASE_CURRENCIES: PURCHASE_CURRENCIES,
    lastRateFor: lastRateFor, rateSource: rateSource, openOrderPrefill: openOrderPrefill, openOrderApply: openOrderApply, openDetail: openDetail,
    openOrderForm: function (o) { openOrderForm(o || null); }, openOrderRepeat: openOrderRepeat, setPickedClient: setPickedClient,
    filteredOrders: function () { return filtered(); },
    tgNotify: tgNotify,
    openNotifyText: function (cfg) { ULA.notify.openText(cfg); },
    csvCell: csvCell, todayISO: todayISO, missingFields: missingFields, isApp: isApp, reloadOrders: loadOrders, refresh: refreshData, renderAll: renderAll,
    statusHistoryHtml: statusHistoryHtml, STATUSES: STATUSES, CLOSED: CLOSED, runAction: function (a, o) { runAction(a, o); },
    armBack: armBack, stepBack: stepBack,
    db: function () { return db; } // база появляется позже, при запуске
  };

})();
