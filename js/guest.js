// =====================================================
// ULA FACTORY — гостевой кабинет: «Попробовать без регистрации» (файл 94).
//
// Кнопка [data-guest-start] (главная, вход) → капча → db.auth.signInAnonymously → база сама создаёт кабинет.
// В кабинете гостя: плашка «Гостевой кабинет · N из 5 заказов · удалится через … дней» и кнопка «Сохранить кабинет».
// Сохранить = указать имя, почту и пароль: updateUser({ email }) — письмо со ссылкой; после неё (или сразу, если
// подтверждение почты выключено) просим пароль. Все заказы и клиенты остаются — это тот же пользователь.
// Что гостю нельзя — решает база (ошибки guest_limit / guest_register); здесь только окно «Сохраните кабинет».
// U.guest: start(), on(), afterEnter(user), refresh(), offer(reason), fromError(err), canCreateOrder(), beforeLogout().
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, state = c.state;
  var G = { on: false, info: null, busy: false };

  function db() { return c.db(); }
  function on() { return G.on; }

  // ---------- вход без регистрации ----------
  async function start(btn) {
    if (G.busy) return;
    G.busy = true;
    if (btn) btn.disabled = true;
    try {
      var tok = U.captcha ? await U.captcha.get((btn && btn.getAttribute("data-cf")) || "cf-guest") : null;
      var res = await db().auth.signInAnonymously({ options: { captchaToken: tok || undefined, data: { workspace_name: t("guest_ws_name") } } });
      if (res.error) throw res.error;
      // дальше вход идёт как обычно: onAuthStateChange → enterAdmin → afterEnter
    } catch (e) {
      console.warn("guest start", e);
      var m = String((e && e.message) || e || "");
      c.toast(t(/captcha/i.test(m) ? "captcha_err" : /anonymous.*disabled|not enabled|signups not allowed/i.test(m) ? "guest_off" : "error_generic"), "error");
    } finally {
      G.busy = false;
      if (btn) btn.disabled = false;
    }
  }

  // ---------- после входа ----------
  async function afterEnter(user) {
    G.on = !!(user && user.is_anonymous);
    document.body.classList.toggle("is-guest", G.on);
    var meta = (user && user.user_metadata) || {};
    // гость подтвердил почту по ссылке из письма — осталось придумать пароль
    if (!G.on && meta.guest_pw) setTimeout(function () { openSave("password"); }, 400);
    if (!G.on) { G.info = null; renderStrip(); return; }
    db().rpc("guest_touch").then(function () {}, function () {});
    await refresh();
  }
  async function refresh() {
    if (!G.on) return;
    var r = await db().rpc("guest_status");
    G.info = r.error ? null : r.data;
    renderStrip();
  }
  function ordersN() { return G.info ? Number(G.info.orders) || 0 : (state.orders || []).length; }
  function limitN() { return G.info ? Number(G.info.limit) || 5 : 5; }
  function daysLeft() {
    if (!G.info || !G.info.delete_at) return 30;
    return Math.max(1, Math.ceil((new Date(G.info.delete_at) - Date.now()) / 864e5));
  }

  function renderStrip() {
    var box = $("#guest-strip");
    if (!G.on) { if (box) box.remove(); return; }
    if (!box) {
      box = document.createElement("div");
      box.id = "guest-strip";
      box.className = "guest-strip";
      // над всеми разделами — сразу под шапкой (и под плашкой кабинета #ws-banner)
      var view = document.getElementById("view-admin");
      if (!view) return;
      view.insertBefore(box, view.querySelector(":scope > main"));
    }
    var n = ordersN(), lim = limitN();
    box.innerHTML = '<div class="guest-strip-t"><b>' + esc(t("guest_strip_t")) + "</b><span>" +
      esc(t("guest_strip_s", { n: n, m: lim, d: daysLeft() })) + "</span></div>" +
      '<div class="guest-bar" aria-hidden="true"><i style="width:' + Math.min(100, Math.round(n / lim * 100)) + '%"></i></div>' +
      '<button type="button" class="btn btn-primary" data-guest-save>' + esc(t("guest_save_btn")) + "</button>";
  }

  // ---------- окно «Сохраните кабинет» ----------
  function build() {
    if ($("#modal-guest")) return;
    var m = document.createElement("div");
    m.id = "modal-guest"; m.className = "modal"; m.setAttribute("aria-hidden", "true");
    m.innerHTML = '<div class="modal-backdrop" data-close></div>' +
      '<form class="modal-sheet" id="guest-form" novalidate aria-labelledby="guest-title">' +
        '<div class="modal-head"><h2 id="guest-title"></h2><button class="icon-btn" type="button" data-close aria-label="' + esc(t("close")) + '">×</button></div>' +
        '<div class="modal-body"><p id="guest-why" class="guest-why"></p>' +
          '<div id="guest-step-mail">' +
            '<label class="field"><span>' + esc(t("guest_f_name")) + '</span><input id="guest-name" type="text" autocomplete="name" maxlength="120"></label>' +
            '<label class="field"><span>' + esc(t("guest_f_email")) + '</span><input id="guest-email" type="email" autocomplete="email" inputmode="email" required></label>' +
          "</div>" +
          '<div id="guest-step-pw" class="hidden">' +
            '<label class="field"><span>' + esc(t("guest_f_pw")) + '</span><input id="guest-pw" type="password" autocomplete="new-password" minlength="8"></label>' +
          "</div>" +
          '<p id="guest-sent" class="guest-sent hidden"></p>' +
          '<p id="guest-err" class="form-error hidden" role="alert"></p>' +
        "</div>" +
        '<div class="modal-foot"><button type="button" class="btn" data-close>' + esc(t("guest_later")) + '</button>' +
          '<button type="submit" class="btn btn-primary" id="guest-go"></button></div>' +
      "</form>";
    document.body.appendChild(m);
    $("#guest-form").addEventListener("submit", function (e) { e.preventDefault(); submit().catch(function (x) { showErr(x); }); });
  }
  var mode = "mail";
  function openSave(kind) {
    build();
    mode = kind === "password" ? "password" : "mail";
    $("#guest-title").textContent = t(mode === "password" ? "guest_pw_t" : "guest_save_t");
    $("#guest-why").textContent = t(mode === "password" ? "guest_pw_d" : "guest_why_" + (["limit", "link", "team", "fx"].indexOf(kind) !== -1 ? kind : "save"), { m: limitN() });
    $("#guest-step-mail").classList.toggle("hidden", mode === "password");
    $("#guest-step-pw").classList.toggle("hidden", mode !== "password");
    $("#guest-sent").classList.add("hidden");
    $("#guest-err").classList.add("hidden");
    $("#guest-go").textContent = t(mode === "password" ? "guest_pw_btn" : "guest_save_btn");
    $("#guest-go").disabled = false;
    if (mode === "mail" && state.me && state.me.name) $("#guest-name").value = state.me.name;
    c.openModal("modal-guest");
  }
  function showErr(e) {
    var m = String((e && e.message) || e || "");
    var box = $("#guest-err");
    box.textContent = t(/already|registered|exists/i.test(m) ? "guest_err_exists" : /password/i.test(m) ? "guest_err_pw" : /email/i.test(m) ? "guest_err_email" : "error_generic");
    box.classList.remove("hidden");
    $("#guest-go").disabled = false;
  }
  async function submit() {
    if (mode === "done") { c.closeModal("modal-guest"); return; }
    $("#guest-err").classList.add("hidden");
    if (mode === "password") {
      var pw = $("#guest-pw").value;
      if (pw.length < 8) return showErr("password");
      $("#guest-go").disabled = true;
      var r1 = await db().auth.updateUser({ password: pw, data: { guest_pw: null } });
      if (r1.error) return showErr(r1.error);
      c.closeModal("modal-guest");
      c.toast(t("guest_saved"), "ok");
      return;
    }
    var email = $("#guest-email").value.trim(), name = $("#guest-name").value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showErr("email");
    $("#guest-go").disabled = true;
    var r = await db().auth.updateUser({ email: email, data: { full_name: name || undefined, guest_pw: 1 } },
      { emailRedirectTo: location.origin + location.pathname });
    if (r.error) return showErr(r.error);
    if (name && state.me) db().from("profiles").update({ full_name: name }).eq("user_id", state.me.id).then(function () {}, function () {});
    var u = r.data && r.data.user;
    if (u && u.email === email && !u.is_anonymous) { openSave("password"); return; }   // подтверждение почты выключено — сразу пароль
    var sent = $("#guest-sent");
    sent.textContent = t("guest_sent", { email: email });
    sent.classList.remove("hidden");
    $("#guest-step-mail").classList.add("hidden");
    $("#guest-go").textContent = t("close");
    $("#guest-go").disabled = false;
    mode = "done";
  }

  // ---------- проверки ----------
  function offer(reason) { openSave(reason); return true; }
  // true — это ограничение гостя, окно уже показано
  function fromError(err) {
    var m = String((err && err.message) || "");
    if (/guest_limit/.test(m)) { refresh(); return offer("limit"); }
    if (/guest_register/.test(m)) return offer(String((err && err.hint) || "") || "save");
    return false;
  }
  function canCreateOrder() {
    if (!G.on) return true;
    if (ordersN() >= limitN()) { offer("limit"); return false; }
    return true;
  }
  // гость выходит — кабинет пропадёт: предупредить
  function beforeLogout() {
    if (!G.on) return true;
    return window.confirm(t("guest_logout_warn"));
  }

  // Кнопки «Попробовать без регистрации» видны, только если в Supabase Auth включён анонимный вход
  // (публичные настройки /auth/v1/settings → external.anonymous_users). Выключен — кнопок нет, ошибки человек не увидит.
  function checkEnabled() {
    var show = function (ok) { document.documentElement.classList.toggle("guest-ok", !!ok); };
    if (window.__fakeScn) { show(true); return; }   // тестовый стенд
    try { var c0 = sessionStorage.getItem("ula_guest_ok"); if (c0 != null) { show(c0 === "1"); return; } } catch (e) { /* без хранилища — спросим */ }
    var cfg = window.CARGO_CONFIG || {};
    if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY || !window.fetch) { show(false); return; }
    fetch(String(cfg.SUPABASE_URL).replace(/\/$/, "") + "/auth/v1/settings", { headers: { apikey: cfg.SUPABASE_ANON_KEY } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var ok = !!(d && d.external && d.external.anonymous_users);
        try { sessionStorage.setItem("ula_guest_ok", ok ? "1" : "0"); } catch (e) { /* ignore */ }
        show(ok);
      }, function () { show(false); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", checkEnabled); else checkEnabled();

  document.addEventListener("click", function (e) {
    var s = e.target.closest && e.target.closest("[data-guest-start]");
    if (s) { e.preventDefault(); start(s); return; }
    if (e.target.closest && e.target.closest("[data-guest-save]")) openSave("save");
  });

  U.guest = { start: start, on: on, afterEnter: afterEnter, refresh: refresh, offer: offer, fromError: fromError,
    canCreateOrder: canCreateOrder, beforeLogout: beforeLogout, renderStrip: renderStrip };
})(window.ULA = window.ULA || {});
