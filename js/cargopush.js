// =====================================================
// ULA FACTORY — УВЕДОМЛЕНИЯ НА ТЕЛЕФОН КЛИЕНТУ КАРГО (без аккаунта и без магазина приложений). База — migration_106_cargo_push.sql.
// Одна кнопка: телефон запоминается за клиентом по его секретной ссылке, сообщения шлёт order-notify-worker.
// Показывают js/cargoclient.js (страница ?k=) и js/clienthub.js («Мои посылки»): U.cargoPush.card(ссылки).
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, KEY = "ula_cargo_push", busy = false, synced = "";
  function esc(s) { return c.esc(s); }
  function saved() { try { return JSON.parse(localStorage.getItem(KEY) || "[]"); } catch (e) { return []; } }
  function save(l) { try { if (l.length) localStorage.setItem(KEY, JSON.stringify(l)); else localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }
  function state(tokens) {
    if (/ULAFactoryApp/.test(navigator.userAgent || "")) return "no";   // в приложении iPhone нужен другой способ (APNs)
    if (U.alerts.iosNoApp()) return "ios";
    if (!U.alerts.canPush()) return "no";
    if (Notification.permission === "denied") return "denied";
    var l = saved();
    return Notification.permission === "granted" && tokens.some(function (x) { return l.indexOf(x) >= 0; }) ? "on" : "off";
  }
  function card(tokens) {
    var s = tokens.length ? state(tokens) : "no", I = U.icon;
    if (s === "no") return "";
    if (s === "ios" && U.my.active()) s = "ioslink";   // «Мои посылки»: на экран «Домой» добавляют страницу карго, у неё свой адрес
    if (s === "ios") {
      // parcels.webmanifest без start_url: иконка на экране «Домой» откроет именно эту страницу (память Safari ей не видна)
      var l = document.querySelector('link[rel="manifest"]');
      if (l) l.setAttribute("href", "parcels.webmanifest");
    }
    if (s === "on") {
      sync(tokens);
      return '<section class="cp-card cp-tg cp-push on">' + I("check", 22) + "<p>" + esc(t("pu_on")) + '</p><button type="button" class="link-btn" data-cpush="off">' + esc(t("pu_off")) + "</button></section>";
    }
    return '<section class="cp-card cp-tg cp-push">' + I("bell", 22) + "<p><b>" + esc(t("pu_t")) + "</b>" + esc(t(s === "ios" ? "pu_ios" : s === "denied" ? "pu_denied" : "pu_h")) + "</p>" +
      (s === "ioslink" ? '<a class="btn btn-primary" href="./?k=' + esc(tokens[0]) + '">' + esc(t("pu_btn")) + "</a>" : "") +
      (s === "off" ? '<button type="button" class="btn btn-primary" data-cpush="on" data-k="' + esc(tokens.join(",")) + '">' + esc(t("pu_btn")) + "</button>" : "") + "</section>";
  }
  async function subscribe(tokens) {
    var db = c.db(), r = await db.rpc("push_public_key");
    if (r.error) throw r.error;
    if (!r.data) { await db.functions.invoke("push-notify", { body: { action: "init" } }); r = await db.rpc("push_public_key"); if (!r.data) throw new Error("no_key"); }
    var reg = await navigator.serviceWorker.ready, s = await reg.pushManager.getSubscription() || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: U.alerts.b64(r.data) });
    var j = s.toJSON(), done = [];
    for (var i = 0; i < tokens.length; i++) {
      var q = await db.rpc("cargo_push_on", { p_token: tokens[i], p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_lang: getLang() });
      if (!q.error) done.push(tokens[i]); else if (tokens.length === 1 || i === tokens.length - 1 && !done.length) throw q.error;
    }
    save(saved().filter(function (x) { return done.indexOf(x) < 0; }).concat(done));
  }
  // раз за посещение тихо обновляем подписку: адрес телефона мог смениться, могло добавиться новое карго
  function sync(tokens) {
    var k = tokens.join(",");
    if (synced === k || busy) return;
    synced = k;
    subscribe(tokens).catch(function (e) { console.warn("cargo push", e && e.message); });
  }
  async function turnOn(tokens) {
    if (busy) return;
    busy = true;
    try {
      var p = await Notification.requestPermission();
      if (p === "granted") { await subscribe(tokens); synced = tokens.join(","); c.toast(t("pu_done"), "ok"); }
      else c.toast(t("pu_denied"), "error");
    } catch (e) { console.warn("cargo push", e); c.toast(t("pu_e"), "error"); }
    busy = false;
    redraw();
  }
  async function turnOff() {
    if (busy) return;
    busy = true;
    try {
      var reg = await navigator.serviceWorker.ready, s = await reg.pushManager.getSubscription(), l = saved();
      // саму подписку браузера не снимаем: ею могут пользоваться уведомления сотрудника на этом же устройстве
      if (s) for (var i = 0; i < l.length; i++) { var q = await c.db().rpc("cargo_push_off", { p_token: l[i], p_endpoint: s.endpoint }); if (q.error) throw q.error; }
      save([]); synced = "";
      c.toast(t("pu_offed"), "ok");
    } catch (e) { console.warn("cargo push", e); c.toast(t("pu_e"), "error"); }
    busy = false;
    redraw();
  }
  function redraw() { if (U.my.active()) U.my.render(); else U.cargoPub.render(); }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-cpush]");
    if (!b) return;
    if (b.getAttribute("data-cpush") === "off") turnOff(); else turnOn(b.getAttribute("data-k").split(","));
  });
  U.cargoPush = { card: card };
})(window.ULA);
