// =====================================================
// ULA FACTORY — пульт администратора: «Что требует внимания» вверху раздела «Байеры».
//
// Шесть плиток в одном и том же порядке (чтобы рука запомнила):
//   Нужно внимание (байеры с красной и жёлтой оценкой) · Поддержка (ждут ответа) · Проверка обменников ·
//   Споры по обмену · Курс ULA (указан ли сегодня) · Байеры (всего и новые за неделю).
// Плитка с делом — красная, без дела — спокойная с галочкой. Нажатие ведёт туда, где это дело делают.
// Каждое число берётся отдельным запросом; если функции в базе нет (файл ещё не запущен) — плитка не показывается.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, state = c.state;

  var hub = { kyc: null, disputes: null, support: null, rate: null, at: 0 };

  function isAdmin() { return !!(state.me && state.me.role === "admin"); }
  function isToday(iso) { return !!iso && new Date(iso).toDateString() === new Date().toDateString(); }
  function daysSince(iso) { return iso ? Math.floor((Date.now() - new Date(iso).getTime()) / 86400000) : 9999; }

  async function load() {
    if (!isAdmin() || !c.db()) return;
    var db = c.db();
    var r = await Promise.all([
      db.rpc("admin_kyc_list"), db.rpc("admin_fx_disputes"), db.rpc("support_unread"),
      db.from("platform_fx").select("tiers, updated_at").eq("id", 1).maybeSingle()
    ].map(function (p) { return Promise.resolve(p).catch(function () { return { error: true }; }); }));
    hub.kyc = r[0].error ? null : (r[0].data || []).filter(function (k) { return k.status === "pending"; }).length;
    hub.disputes = r[1].error ? null : (r[1].data || []).filter(function (d) { return d.dispute === "open"; }).length;
    hub.support = r[2].error ? null : (Number(r[2].data) || 0);
    var p = r[3].error ? null : r[3].data;
    hub.rate = r[3].error ? null : !(p && Array.isArray(p.tiers) && p.tiers.length) ? "none" : isToday(p.updated_at) ? "ok" : "old";
    hub.at = Date.now();
    render();
  }

  function tile(key, label, value, sub, tone) {
    return '<button type="button" class="ap-tile ap-' + tone + '" data-pult="' + key + '">' +
      '<span class="ap-label">' + esc(label) + "</span>" +
      '<b class="ap-val">' + esc(String(value)) + "</b>" +
      '<span class="ap-sub">' + (tone === "calm" ? U.icon("check", 14) + " " : "") + esc(sub) + "</span>" +
      '<span class="ap-go" aria-hidden="true"></span></button>';
  }

  function render() {
    var box = $("#adm-pult");
    if (!box) return;
    if (!isAdmin()) { box.innerHTML = ""; return; }
    var buyers = (state.buyers || []).filter(function (w) { return w.owner_role !== "admin"; });
    var need = U.buyercard ? U.buyercard.needCount(buyers) : null;
    var fresh = buyers.filter(function (w) { return daysSince(w.created_at) <= 7; }).length;
    var tiles = [];
    if (need != null) tiles.push(tile("attention", t("ap_attention"), need, need ? t("ap_attention_sub", { n: need }) : t("ap_all_fine"), need ? "act" : "calm"));
    if (hub.support != null) tiles.push(tile("support", t("ap_support"), hub.support, hub.support ? t("ap_support_sub") : t("ap_support_none"), hub.support ? "act" : "calm"));
    if (hub.kyc != null) tiles.push(tile("kyc", t("ap_kyc"), hub.kyc, hub.kyc ? t("ap_kyc_sub") : t("ap_kyc_none"), hub.kyc ? "act" : "calm"));
    if (hub.disputes != null) tiles.push(tile("disputes", t("ap_disputes"), hub.disputes, hub.disputes ? t("ap_disputes_sub") : t("ap_disputes_none"), hub.disputes ? "act" : "calm"));
    if (hub.rate != null) tiles.push(tile("rate", t("ap_rate"), t("ap_rate_" + hub.rate), t("ap_rate_" + hub.rate + "_sub"), hub.rate === "ok" ? "calm" : hub.rate === "none" ? "act" : "warn"));
    tiles.push(tile("buyers", t("ap_buyers"), buyers.length, fresh ? t("ap_buyers_new", { n: fresh }) : t("ap_buyers_none"), "info"));
    var ak = U.admincargo.count();   // null — файл 101 ещё не запущен
    if (ak != null) tiles.push(tile("cargos", t("nav_cargos"), ak, U.admincargo.needCount() ? t("ak_need") + ": " + U.admincargo.needCount() : t("ap_all_fine"), "info"));
    var todo = tiles.filter(function (h) { return h.indexOf("ap-act") !== -1 || h.indexOf("ap-warn") !== -1; }).length;
    box.innerHTML = '<div class="ap-head"><h2>' + esc(t("ap_title")) + "</h2>" +
      '<span class="ap-state' + (todo ? "" : " ok") + '">' + esc(todo ? t("ap_todo", { n: todo }) : t("ap_calm")) + "</span></div>" +
      '<div class="ap-grid">' + tiles.join("") + "</div>";
  }

  function go(key) {
    if (key === "attention" || key === "buyers") {
      if (U.buyercard) U.buyercard.setFilter(key === "attention" ? "!" : "");
      if (key === "buyers") { state.buyersQ = ""; state.buyersCountry = null; var q = $("#buyers-search"); if (q) q.value = ""; }
      if (U.buyersRender) U.buyersRender();
      var list = $("#buyers-tools");
      if (list) list.scrollIntoView({ block: "start", behavior: "smooth" });
    } else if (key === "support" || key === "cargos") c.switchTab(key);
    else if (U.exchange && U.exchange.openAdmin) U.exchange.openAdmin(key === "rate" ? "rate" : key);
  }

  function bind() {
    var box = $("#adm-pult");
    if (!box) return;
    box.addEventListener("click", function (e) {
      var b = e.target.closest("[data-pult]");
      if (b) go(b.getAttribute("data-pult"));
    });
  }

  U.adminhub = { load: load, render: render, bind: bind };
})(window.ULA);
