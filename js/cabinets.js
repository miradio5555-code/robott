// =====================================================
// ULA FACTORY — два кабинета на одной почте: байер и карго (файл 100)
//
// 1) Какой открыть при входе: который открывали в прошлый раз на этом устройстве (choose). Впервые — байер.
// 2) Перейти: у байера — кнопка в меню, у карго — в настройках (go). Страница открывается заново: у кабинетов нет общего состояния.
// 3) Второй кабинет: регистрировался как карго, а почта занята → анкета запоминается (draft), после входа окно «Кабинет карго»
//    уже заполнено (offer). То же окно — по кнопке в меню.
// Подключается после app.js. Клиентский аккаунт (файл 96) переходит в карго по-своему: js/clienthub.js, toWork("cargo").
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, $ = c.$;
  var DRAFT = "ula_cargo_draft", LAST = "ula_cabinet_", KEEP = 3600e3;
  var has = { buyer: false, cargo: false }, uid = "", busy = false;

  // ---------- «хочу карго»: анкета ждёт входа (в этой вкладке, не дольше часа) ----------
  function draft(d) { try { if (d) sessionStorage.setItem(DRAFT, JSON.stringify(Object.assign({ at: Date.now() }, d))); else sessionStorage.removeItem(DRAFT); } catch (e) { /* ignore */ } }
  function wanted() {
    try { var d = JSON.parse(sessionStorage.getItem(DRAFT) || "null"); return d && Date.now() - d.at < KEEP ? d : null; } catch (e) { return null; }
  }

  // ---------- какой кабинет открыть ----------
  function last() { try { return localStorage.getItem(LAST + uid) || ""; } catch (e) { return ""; } }
  function remember(k) { try { localStorage.setItem(LAST + uid, k); } catch (e) { /* ignore */ } }
  // ссылка на раздел байера (из Telegram или уведомления) открывает байера, что бы ни было в прошлый раз
  function buyerLink() { return /^#\/(?!$|home$|login$|join)/.test(location.hash); }
  // o: { user, buyer, cargo } — что есть у человека; ответ "buyer" или "cargo"
  function choose(o) {
    uid = o.user; has = { buyer: !!o.buyer, cargo: !!o.cargo };
    var k = !has.cargo ? "buyer" : !has.buyer || wanted() ? "cargo" : !buyerLink() && last() === "cargo" ? "cargo" : "buyer";
    if (k === "cargo") draft(null);
    if (has.cargo && has.buyer) remember(k);
    return k;
  }
  function go(k) {
    remember(k);
    location.replace(location.pathname + "#/");
    location.reload();
  }

  // ---------- кнопка в меню байера ----------
  function menu(canAdd) {
    var b = $("#cab-btn"), s = b.querySelector("span");
    b.classList.toggle("hidden", !has.cargo && !canAdd);
    s.setAttribute("data-i18n", has.cargo ? "cb_go_cargo" : "cb_add");
    s.textContent = t(has.cargo ? "cb_go_cargo" : "cb_add");
  }

  // ---------- окно «Кабинет карго» ----------
  function offer() {
    var d = wanted() || {}, me = c.state.me || {};
    draft(null);
    $("#cb-name").value = d.name || ""; $("#cb-city").value = d.city || "";
    $("#cb-address").value = d.address || ""; $("#cb-phone").value = d.phone || me.phone || "";
    fail("");
    c.openModal("modal-cabinet");
    if (window.matchMedia("(pointer: fine)").matches || !d.name) $("#cb-name").focus();
  }
  function fail(msg, sel) {
    $("#cb-error").textContent = msg; $("#cb-error").classList.toggle("hidden", !msg);
    if (sel) $(sel).focus();
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    var name = $("#cb-name").value.trim(), city = $("#cb-city").value.trim(), phone = c.cleanPhone($("#cb-phone").value), btn = $("#cb-save");
    if (name.length < 2) return fail(t("jk_e_ws"), "#cb-name");
    if (city.length < 2) return fail(t("jk_e_city"), "#cb-city");
    if (phone && !/^\+?\d{9,15}$/.test(phone)) return fail(t("e_phone"), "#cb-phone");
    fail(""); busy = true; btn.disabled = true;
    try {
      var r = await c.db().rpc("cargo_add", { p_name: name, p_city: city, p_address: $("#cb-address").value.trim() || null, p_phone: phone || null });
      if (r.error) throw r.error;
      go("cargo");
    } catch (x) {
      console.error(x);
      fail(t(/fetch|network/i.test(String(x && x.message)) ? "jn_e_net" : "error_generic"));
      busy = false; btn.disabled = false;
    }
  }

  $("#cab-btn").addEventListener("click", function () {
    c.closeMenu();
    if (has.cargo) go("cargo"); else offer();
  });
  $("#cb-form").addEventListener("submit", save);

  U.cabinets = { draft: draft, wanted: wanted, choose: choose, go: go, menu: menu, offer: offer, both: function () { return has.buyer && has.cargo; } };
})(window.ULA);
