// =====================================================
// ULA FACTORY — регистрация: шаги, подсказки у полей, экран «Проверьте почту»
//
// 1) Байер и карго заполняют форму в два шага (о себе → почта и пароль), клиент — в один.
// 2) Ошибка стоит у своего поля; опечатку в почте (gmial.com) предлагаем исправить: из-за неё письмо не приходит.
// 3) После отправки — «Проверьте почту»: код из письма, «Отправить ещё раз» с отсчётом, «Другая почта».
//    Человек уходит за кодом в почту, и телефон может перезагрузить вкладку — экран восстанавливается (sessionStorage).
// 4) На этой почте уже есть кабинет: Supabase письма НЕ шлёт и отвечает «успешно» с пустым identities.
//    Показываем «Кабинет уже есть» → войти или сменить пароль.
// Подключается после app.js, captcha.js и recovery.js. Код в письме — supabase/templates/confirm_signup.html.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$, esc = c.esc;
  var KEY = "ula_join_wait", GO = "ula_join_login", WAIT = 60, KEEP = 3600e3;   // письмо живёт час (Email OTP expiration)
  var cur = null, timer = 0, busy = false, enter = null, bound = false;

  function read(k) { try { return JSON.parse(sessionStorage.getItem(k) || "null"); } catch (e) { return null; } }
  function write(k, v) { try { if (v) sessionStorage.setItem(k, JSON.stringify(v)); else sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  function label(el, k) { el.setAttribute("data-i18n", k); el.textContent = t(k); }

  // ---------- ошибки у полей ----------
  function fieldErr(sel, msg) {
    var inp = $(sel), box = inp && inp.closest(".field");
    if (!box) return false;
    var p = box.querySelector(".field-err");
    if (!p) { p = document.createElement("p"); p.className = "field-err"; p.id = inp.id + "-err"; p.setAttribute("role", "alert"); box.appendChild(p); }
    p.textContent = msg || "";
    p.hidden = !msg;
    if (msg) { inp.setAttribute("aria-invalid", "true"); inp.setAttribute("aria-describedby", p.id); inp.focus(); }
    else { inp.removeAttribute("aria-invalid"); inp.removeAttribute("aria-describedby"); }
    return true;
  }

  // ---------- опечатка в почте ----------
  var TYPO = { "gmial.com": "gmail.com", "gmai.com": "gmail.com", "gmail.ru": "gmail.com", "gmail.con": "gmail.com", "gmail.co": "gmail.com", "gamil.com": "gmail.com", "gnail.com": "gmail.com", "gmal.com": "gmail.com",
    "mail.con": "mail.ru", "mail.ry": "mail.ru", "mai.ru": "mail.ru", "maul.ru": "mail.ru", "yandex.con": "yandex.com", "yandx.ru": "yandex.ru", "yndex.ru": "yandex.ru",
    "iclod.com": "icloud.com", "icloud.con": "icloud.com", "icloud.ru": "icloud.com", "hotmial.com": "hotmail.com", "outlok.com": "outlook.com" };
  function suggest(email) {
    var m = /^([^\s@]+)@([^\s@]+)$/.exec(email), fix = m && TYPO[m[2].toLowerCase()];
    return fix ? m[1] + "@" + fix : "";
  }
  function showTypo() {
    var box = $("#join-typo"), s = suggest($("#join-email").value.trim());
    box.classList.toggle("hidden", !s);
    box.innerHTML = s ? esc(t("jn_typo")) + ' <button type="button" class="link-btn" data-fix="' + esc(s) + '">' + esc(s) + "</button>" : "";
  }
  function showPass() {
    var n = $("#join-password").value.length, el = $("#join-pass-hint");
    el.classList.toggle("ok", n >= 8);
    el.textContent = n >= 8 ? t("jn_pw_ok") : n ? t("jn_pw_more", { n: 8 - n }) : t("jn_pw_hint");
  }

  // ---------- шаги ----------
  // steps = false — вся форма сразу (клиент)
  function step(n) {
    var f = $("#join-form"), on = n > 0;
    f.classList.toggle("s1", n === 1); f.classList.toggle("s2", n === 2);
    $("#join-step").classList.toggle("hidden", !on);
    if (on) { $("#join-step-t").textContent = t("jn_step", { n: n }); $("#join-step").setAttribute("data-n", n); }
    label($("#join-btn"), n === 1 ? "jn_next" : "join_btn");
    if (n === 2) $("#join-email").focus();
    if (n) window.scrollTo(0, 0);
  }
  function isFirst() { return $("#join-form").classList.contains("s1"); }

  function bindForm(steps) {
    step(steps ? 1 : 0);
    showPass();
    $("#join-back").addEventListener("click", function () { step(1); });
    $("#join-password").addEventListener("input", showPass);
    $("#join-email").addEventListener("blur", showTypo);
    $("#join-typo").addEventListener("click", function (e) {
      var b = e.target.closest("[data-fix]");
      if (!b) return;
      $("#join-email").value = b.getAttribute("data-fix"); showTypo(); $("#join-password").focus();
    });
    $("#join-form").addEventListener("input", function (e) { if (e.target.id && e.target.getAttribute("aria-invalid")) fieldErr("#" + e.target.id, ""); });
    $("#join-form").addEventListener("change", function (e) { if (e.target.id && e.target.getAttribute("aria-invalid")) fieldErr("#" + e.target.id, ""); });
  }

  // ---------- что ответил Supabase ----------
  function errText(err) {
    var m = String((err && (err.code || "")) + " " + ((err && err.message) || ""));
    if (/captcha/i.test(m)) return t("captcha_err");
    if (/rate.?limit|security purposes|too many/i.test(m)) return t("jn_e_limit");
    if (/weak_password|pwned/i.test(m)) return t("jn_e_weak");
    if (/sending|smtp/i.test(m)) return t("jn_e_send");
    if (/email.*invalid|invalid.*email|email_address/i.test(m)) return t("e_email");
    if (/fetch|network/i.test(m)) return t("jn_e_net");
    return t("error_generic");
  }
  // адрес уже занят: письма не будет
  function taken(res) {
    var u = res.data && res.data.user;
    return !!(u && !res.data.session && Array.isArray(u.identities) && !u.identities.length);
  }

  // ---------- экраны после формы ----------
  function panel(id) {
    ["join-checking", "join-invalid", "join-form", "join-done", "join-have"].forEach(function (x) { $("#" + x).classList.toggle("hidden", x !== id); });
    $("#view-join").classList.toggle("is-after", id === "join-done" || id === "join-have");
    window.scrollTo(0, 0);
    var h = $("#" + id + " h1");
    if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  var BOX = [[/^(gmail|googlemail)\.com$/, "Gmail", "https://mail.google.com/mail/u/0/#search/ulafactory+in%3Aanywhere"], [/^(mail|inbox|bk|list|internet)\.ru$/, "Mail.ru", "https://e.mail.ru/inbox/"],
    [/^(yandex\.[a-z.]+|ya\.ru)$/, "Яндекс Почта", "https://mail.yandex.ru/"], [/^(outlook|hotmail|live)\.[a-z.]+$/, "Outlook", "https://outlook.live.com/mail/"],
    [/^(icloud|me)\.com$/, "iCloud", "https://www.icloud.com/mail/"], [/^(qq|foxmail)\.com$/, "QQ", "https://mail.qq.com/"], [/^163\.com$/, "163", "https://mail.163.com/"]];

  function wait(email, sentAt, onEnter) {
    if (onEnter) enter = onEnter;
    cur = { email: email, at: sentAt || Date.now() };
    write(KEY, cur);
    bindWait();
    $("#jd-mail").textContent = email;
    var dom = email.split("@")[1].toLowerCase(), b = BOX.filter(function (x) { return x[0].test(dom); })[0], a = $("#jd-open");
    a.classList.toggle("hidden", !b);
    if (b) { a.href = b[2]; a.textContent = t("jn_open", { n: b[1] }); }
    $("#jd-code").value = ""; note(""); fail("");
    panel("join-done");
    tick();
  }
  function fail(msg) { var e = $("#jd-error"); e.textContent = msg; e.classList.toggle("hidden", !msg); }
  function note(msg) { $("#jd-note").textContent = msg; }
  function tick() {
    clearTimeout(timer);
    if (!cur) return;
    var left = Math.ceil(WAIT - (Date.now() - cur.at) / 1000), b = $("#jd-again");
    b.disabled = left > 0;
    b.textContent = left > 0 ? t("jn_again_in", { n: left }) : t("jn_again");
    if (left > 0) timer = setTimeout(tick, 1000);
  }
  async function again() {
    if (busy || !cur) return;
    busy = true; $("#jd-again").disabled = true; fail(""); note("");
    try {
      var tok = await U.captcha.get("cf-verify");
      var r = await c.db().auth.resend({ type: "signup", email: cur.email, options: { captchaToken: tok || undefined, emailRedirectTo: location.origin + location.pathname } });
      if (r.error) { fail(errText(r.error)); $("#jd-again").disabled = false; return; }
      cur.at = Date.now(); write(KEY, cur);
      note(t("jn_sent_again"));
      tick();
    } catch (x) { fail(errText(x)); $("#jd-again").disabled = false; } finally { busy = false; }
  }
  async function check(e) {
    if (e) e.preventDefault();
    var code = $("#jd-code").value.replace(/\D/g, ""), btn = $("#jd-go");
    if (busy || !cur) return;
    if (code.length < 6) { fail(t("jn_e_short")); $("#jd-code").focus(); return; }
    busy = true; btn.disabled = true; fail("");
    try {
      var r = await c.db().auth.verifyOtp({ email: cur.email, token: code, type: "email" });
      if (r.error) {
        fail(/expired|invalid|otp/i.test((r.error.code || "") + r.error.message) ? t("jn_e_code") : errText(r.error));
        $("#jd-code").select();
        return;
      }
      await done(r.data);
    } catch (x) { fail(errText(x)); } finally { busy = false; btn.disabled = false; }
  }
  async function done(data) {
    if (!cur) return;
    clearTimeout(timer); cur = null; write(KEY, null);
    if (enter && data && data.session) await enter(data.session.user); else location.replace(location.pathname);
  }
  function bindWait() {
    if (bound) return;
    bound = true;
    $("#jd-form").addEventListener("submit", check);
    $("#jd-code").addEventListener("input", function () {
      var v = this.value.replace(/\D/g, "").slice(0, 8);
      if (v !== this.value) this.value = v;
      fail("");
      if (v.length === 8) check();   // код из письма — 8 цифр (Email OTP length)
    });
    $("#jd-again").addEventListener("click", again);
    $("#jd-change").addEventListener("click", function () {
      var m = cur && cur.email;
      cur = null; write(KEY, null); clearTimeout(timer);
      if (!enter || enter.fromLogin) { location.replace(location.pathname + "#/join"); return; }
      panel("join-form"); $("#join-email").value = m || ""; $("#join-email").focus();
    });
    // ссылку из письма открыли в соседней вкладке этого же браузера — входим и здесь
    c.db().auth.onAuthStateChange(function (ev, s) { if (ev === "SIGNED_IN" && s && cur && !busy) setTimeout(function () { done({ session: s }); }, 0); });
  }

  // на этой почте кабинет уже есть
  function have(email) {
    $("#jh-mail").textContent = email;
    // регистрировал карго: на этой же почте можно держать оба кабинета — после входа предложим (js/cabinets.js)
    var cargo = U.cargoPub.kind() === "cargo";
    U.cabinets.draft(cargo ? { name: $("#join-ws").value.trim(), city: $("#join-city").value.trim(), address: $("#join-address").value.trim(), phone: $("#join-phone").value.trim() } : null);
    label($("#join-have [data-have-h]"), cargo ? "cb_have_h" : "jn_have_h");
    panel("join-have");
    function go(reset) { return function () { write(GO, { email: email, reset: reset }); location.hash = "#/login"; }; }
    $("#jh-login").onclick = go(false);
    $("#jh-reset").onclick = go(true);
    $("#jh-other").onclick = function () { panel("join-form"); $("#join-email").value = ""; $("#join-email").focus(); U.cabinets.draft(null); };
  }

  // открыли #/join, а письмо уже ждём (телефон перезагрузил вкладку)
  function resume(onEnter) {
    var w = read(KEY);
    if (!w || !w.email || Date.now() - w.at > KEEP) { write(KEY, null); return false; }
    wait(w.email, w.at, onEnter);
    return true;
  }
  // экран входа: почта уже известна, просили сменить пароль
  function onLogin() {
    var g = read(GO);
    if (!g) return;
    write(GO, null);
    $("#login-email").value = g.email;
    if (g.reset) U.recovery.open(); else $("#login-password").focus();
  }
  // вход: почта не подтверждена → тот же экран с кодом. Прошлое письмо могло уйти давно, поэтому «ещё раз» доступно сразу
  function unconfirmed(email, onEnter) {
    onEnter.fromLogin = true;
    c.showView("join");
    wait(email, Date.now() - WAIT * 1000, onEnter);
  }

  U.signup = { bindForm: bindForm, step: step, isFirst: isFirst, fieldErr: fieldErr, errText: errText, taken: taken, wait: wait, have: have, resume: resume, onLogin: onLogin, unconfirmed: unconfirmed };
})(window.ULA);
