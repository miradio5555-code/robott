var photoMem = {};
// Поддельный клиент Supabase для проверки сайта (см. tests/browser/server.mjs). Только для проверок.
// Страница клиента ходит по адресу из config.js (настоящая база) — в проверках все такие запросы уходят на сам стенд.
(function () {
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var u = typeof input === "string" ? input : (input && input.url) || "";
    if (/^https:\/\/[a-z0-9-]+\.supabase\.(co|in)\//i.test(u)) { init = Object.assign({}, init); init.headers = Object.assign({}, init.headers, { "x-stand-q": location.search }); return realFetch(u.replace(/^https:\/\/[^/]+/i, location.origin), init); }
    return realFetch(input, init);
  };
})();
(function () {
  var scn = new URLSearchParams(location.search).get("scn") || "veteran";
  function call(body) {
    body.scn = scn;
    return fetch("/__api", { method: "POST", body: JSON.stringify(body) }).then(function (r) { return r.json(); });
  }
  function Q(table) {
    var q = { op: "q", table: table, filters: [], orders: [], select: "*" }, p = null;
    var b = {
      select: function (cols, opt) { q.select = cols; if (opt && opt.count) q.count = true; if (opt && opt.head) q.head = true; return b; },
      insert: function (payload) { q.method = "insert"; q.payload = payload; return b; },
      update: function (payload) { q.method = "update"; q.payload = payload; return b; },
      upsert: function (payload) { q.method = "insert"; q.payload = payload; return b; },
      delete: function () { q.method = "delete"; return b; },
      eq: function (c, v) { q.filters.push({ op: "eq", col: c, val: v }); return b; },
      neq: function (c, v) { q.filters.push({ op: "neq", col: c, val: v }); return b; },
      in: function (c, v) { q.filters.push({ op: "in", col: c, val: v }); return b; },
      is: function (c, v) { q.filters.push({ op: "is", col: c, val: v }); return b; },
      gte: function (c, v) { q.filters.push({ op: "gte", col: c, val: v }); return b; },
      lte: function (c, v) { q.filters.push({ op: "lte", col: c, val: v }); return b; },
      gt: function (c, v) { q.filters.push({ op: "gt", col: c, val: v }); return b; },
      lt: function (c, v) { q.filters.push({ op: "lt", col: c, val: v }); return b; },
      or: function () { return b; }, not: function () { return b; }, ilike: function () { return b; }, like: function () { return b; }, contains: function () { return b; },
      order: function (c, o) { q.orders.push({ col: c, asc: !(o && o.ascending === false) }); return b; },
      range: function (a, z) { q.range = [a, z]; return b; },
      limit: function (n) { q.limit = n; return b; },
      single: function () { q.single = true; return b; },
      maybeSingle: function () { q.maybe = true; return b; },
      then: function (ok, bad) { if (!p) p = call(q); return p.then(ok, bad); },
      catch: function (f) { return b.then(null, f); }
    };
    return b;
  }
  // обучение по шагам и окно разрешений мешают экрану: по умолчанию считаем их пройденными (?tour=1 — показать обучение)
  try {
    var qs = new URLSearchParams(location.search), uidx = scn === "staff" || scn === "teamstaff" ? "u-staff" : "u-owner";
    if (!qs.get("tour")) { localStorage.setItem("ula_tour_done_" + uidx, "1"); localStorage.setItem("ula_perm_later", String(Date.now())); }
    if (qs.get("clear")) { localStorage.removeItem("ula_simple_" + uidx); localStorage.removeItem("ula_form_full"); }
  } catch (e) { /* ignore */ }
  // служебный кэш сайта (sw.js) в проверках только мешает: старые файлы вместо свежих
  try {
    if (navigator.serviceWorker) navigator.serviceWorker.getRegistrations().then(function (rs) { rs.forEach(function (r) { r.unregister(); }); });
    if (window.caches) caches.keys().then(function (ks) { ks.forEach(function (k) { caches.delete(k); }); });
  } catch (e) { /* ignore */ }
  var listeners = [];
  var user = { id: scn === "staff" || scn === "teamstaff" ? "u-staff" : "u-owner", email: "test@example.test", user_metadata: { full_name: "Тест" }, app_metadata: { providers: ["email"] } };
  // anon — гостевой кабинет без регистрации (файл 94): анонимный пользователь без почты
  if (scn === "anon") user = { id: "u-owner", email: null, is_anonymous: true, user_metadata: {}, app_metadata: { providers: ["anonymous"] } };
  if (scn === "client" || scn === "clientnew") user = { id: "u-client", email: "client@example.test", user_metadata: { full_name: "Айгуль", account_type: "client" }, app_metadata: { providers: ["email"] } };   // файл 96
  // капча Cloudflare на localhost не работает (ошибка 110200) — на стенде её нет, как без TURNSTILE_SITE_KEY
  if (window.CARGO_CONFIG) window.CARGO_CONFIG.TURNSTILE_SITE_KEY = "";
  // guestfx — гость, на главной ссылка обмена ULA (config.js → EXCHANGE_LINK): курс для клиентов и заявка без регистрации
  if (scn === "guestfx" && window.CARGO_CONFIG) window.CARGO_CONFIG.EXCHANGE_LINK = "https://ulafactory.com/?fx=" + "e".repeat(32);
  var session = scn === "loggedout" || scn === "nofx" || scn === "guestfx" ? null : { user: user, access_token: "fake" };   // nofx — гость, курса ULA нет
  var chan = { on: function () { return chan; }, subscribe: function () { return chan; }, unsubscribe: function () {} };
  var client = {
    from: Q,
    rpc: function (name, args) { return call({ op: "rpc", name: name, args: args || {} }); },
    auth: {
      getSession: function () { return Promise.resolve({ data: { session: session }, error: null }); },
      getUser: function () { return Promise.resolve({ data: { user: user }, error: null }); },
      onAuthStateChange: function (cb) { listeners.push(cb); return { data: { subscription: { unsubscribe: function () {} } } }; },
      // регистрация: подтверждение почты выключено — сразу вход; кем стал человек, решает «база» (__signup)
      signUp: function (o) {
        window.__mail = (window.__mail || 0) + 1;
        if (/^old@/.test(o.email)) return Promise.resolve({ data: { user: { id: "x", email: o.email, identities: [] }, session: null }, error: null });   // занято: письма нет
        if (/^new@/.test(o.email)) { window.__signup = o.options.data; return Promise.resolve({ data: { user: { id: "u-client", email: o.email, identities: [{}] }, session: null }, error: null }); }
        user = { id: "u-client", email: o.email, user_metadata: o.options.data, app_metadata: { providers: ["email"] } };
        session = { user: user, access_token: "fake" };
        window.__signup = o.options.data;
        return call({ op: "rpc", name: "__signup", args: o.options.data }).then(function () { return { data: { user: user, session: session }, error: null }; });
      },
      signOut: function () { session = null; return Promise.resolve({ error: null }); },
      resend: function (o) { window.__resent = o.email; return Promise.resolve({ data: {}, error: null }); },
      verifyOtp: function (o) {
        if (o.token !== "12345678") return Promise.resolve({ data: {}, error: { code: "otp_expired", message: "Token has expired or is invalid" } });
        user = { id: "u-client", email: o.email, user_metadata: window.__signup || { full_name: "Айгуль", account_type: "client" }, app_metadata: { providers: ["email"] } };
        session = { user: user, access_token: "fake" };
        return call({ op: "rpc", name: "__signup", args: user.user_metadata }).then(function () { return { data: { user: user, session: session }, error: null }; });
      },
      signInWithPassword: function (o) { if (/^wait@/.test(o.email)) return Promise.resolve({ data: {}, error: { code: "email_not_confirmed", message: "Email not confirmed" } }); return Promise.resolve({ data: null, error: { message: "fake" } }); },
      // «Попробовать без регистрации»: вход анонимным гостем — как настоящий Supabase, сообщаем SIGNED_IN
      signInAnonymously: function () {
        user = { id: "u-owner", email: null, is_anonymous: true, user_metadata: {}, app_metadata: { providers: ["anonymous"] } };
        session = { user: user, access_token: "fake" };
        setTimeout(function () { listeners.forEach(function (cb) { cb("SIGNED_IN", session); }); }, 0);
        return call({ op: "rpc", name: "__signup", args: {} }).then(function () { return { data: { session: session, user: user }, error: null }; });   // гость — не клиент
      },
      // сохранить гостевой кабинет: на стенде подтверждение почты включено — письмо «отправлено», гость остаётся гостем
      updateUser: function (attrs) {
        if (attrs && attrs.password) { user.user_metadata.guest_pw = null; return Promise.resolve({ data: { user: user }, error: null }); }
        return Promise.resolve({ data: { user: Object.assign({}, user, { new_email: attrs && attrs.email }) }, error: null });
      },
      mfa: { listFactors: function () { return Promise.resolve({ data: { totp: [] }, error: null }); }, getAuthenticatorAssuranceLevel: function () { return Promise.resolve({ data: { currentLevel: "aal1", nextLevel: "aal1" }, error: null }); } }
    },
    storage: { from: function () { return {
      // загруженные на стенде фото живут в памяти вкладки: по ним выдаются «временные ссылки» (фото мест в карте фабрик)
      upload: function (p, blob) { try { if (blob instanceof Blob) photoMem[p] = URL.createObjectURL(blob); } catch (e) { /* ignore */ } return Promise.resolve({ data: { path: p }, error: null }); }, remove: function () { return Promise.resolve({ data: [], error: null }); },
      getPublicUrl: function (p) { return { data: { publicUrl: photoMem[p] || "/img/" + p } }; }, createSignedUrl: function () { return Promise.resolve({ data: { signedUrl: "" }, error: null }); },
        createSignedUrls: function (ps) { return Promise.resolve({ data: (ps || []).filter(function (p) { return photoMem[p]; }).map(function (p) { return { path: p, signedUrl: photoMem[p], error: null }; }), error: null }); } }; } },
    // «Помощник ULA» (supabase/functions/jarvis): на стенде отвечаем заготовкой, чтобы проверить окно и действия
    functions: { invoke: function (name, opt) {
      if (name !== "jarvis") return Promise.resolve({ data: null, error: null });
      if (opt && opt.body && opt.body.check === true) return Promise.resolve({ data: { ok: true }, error: null });   // тариф VIP: на стенде есть
      var q = String((opt && opt.body && opt.body.question) || "").toLowerCase();
      window.__jvScreen = opt && opt.body && opt.body.screen;   // что сайт рассказал об экране — проверяет smoke
      var scrList = (window.__jvScreen && window.__jvScreen.list) || [];
      var out = /открой (этот|первый)/.test(q) || (opt && opt.body && opt.body.audio) ? { answer: "Открываю заказ " + (scrList[0] || "") + ".", heard: "открой первый заказ", action: { type: "open_order", order_number: scrList[0] || "CN-2" } }
        : /долг|долж/.test(q) ? { answer: "Больше всех должен **Клиент 35**: 5 050 KGS, просрочено 405 дн.\n- Клиент 27 — 4 970 KGS\n- Клиент 19 — 4 890 KGS", action: { type: "open_tab", tab: "debts" }, view: "debts" }
        : /пути/.test(q) ? { answer: "В пути **52** заказа. Показываю их.", action: { type: "filter_orders", status: "in_transit" }, view: "pipeline" }
        : /три дела/.test(q) ? { answer: "Дела по заказу. Проверьте и подтвердите.", action: null, actions: [{ type: "fill_order", order_number: "CN-2", field: "payment", value: 500 }, { type: "fill_order", order_number: "CN-2", field: "weight", value: 12.5 },
            { type: "add_expense", category: "transport", value: 300, text: "такси" }, { type: "fill_order", order_number: null, client_name: "Клиент 3", field: "payment", value: 700, miss: true, options: ["CN-3", "CN-4"] }, { type: "message_client", client_name: "Клиент 1", text: "Здравствуйте! Оплату получили." }] }
        : /принёс/.test(q) ? { answer: "Вписываю оплату — проверьте и сохраните.", action: { type: "fill_order", order_number: "CN-2", field: "payment", value: 500 } }
        : /статус/.test(q) ? { answer: "Открываю статус заказа.", action: { type: "change_status", order_number: "CN-2", status: "arrived" } }
        : /расход/.test(q) ? { answer: "Вписываю расход.", action: { type: "add_expense", category: "transport", value: 500, text: "такси" } }
        : /напиши клиенту/.test(q) ? { answer: "Подготовил сообщение.", draft: "Здравствуйте! Ваш товар приехал.", action: { type: "message_client", client_name: "Клиент 1", text: "Здравствуйте! Ваш товар приехал." } }
        : /китайском/.test(q) ? { answer: "Письмо поставщику готово.", draft: "您好！请问可以先寄一个样品吗？\n\nПеревод: Здравствуйте! Можно ли сначала прислать образец?", action: null }
        : /создай/.test(q) ? { answer: "Открываю новый заказ — проверьте и нажмите «Сохранить».", action: { type: "new_order", client_name: "Клиент 1", product: "Кроссовки", quantity: 40, client_price: null } }
        : /где/.test(q) ? { answer: "Ваш заказ **№ CAB-1** отправлен из Китая и едет к вам.", action: null, view: "order" }
        : { answer: "Прибыль за этот месяц — около 599 тысяч сомов. Это больше, чем в прошлом месяце.", action: null, view: "profit" };
      if (window.__jvAudio && opt && opt.body && opt.body.tts) { out.audio = window.__jvAudio; out.audio_mime = "audio/mpeg"; }   // «живой голос»
      return new Promise(function (res) { setTimeout(function () { res({ data: out, error: null }); }, 400); });
    } },
    channel: function () { return chan; }, removeChannel: function () {}
  };
  window.supabase = { createClient: function () { return client; } };
  window.__fakeScn = scn;
})();
