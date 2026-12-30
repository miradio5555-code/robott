// =====================================================
// ULA FACTORY — КАРГО: ОПЛАТА ПО QR (файл 108). Деньги идут сразу в банк карго, сайт их не проводит.
// Владелец: ссылка или картинка QR своего банка в настройках. Клиент: сумма, «Оплатить», «Я оплатил».
// Сотрудник: сверяет с банком и жмёт «Деньги пришли» — долг закрыт. Запускает js/cargo.js: U.cargoPay(api);
// карточка на странице клиента — U.payCard (js/cargoclient.js).
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, toast = c.toast;
  function I(n, s) { return U.icon(n, s || 20); }
  function pic(p) { return c.db().storage.from("cargo-photos").getPublicUrl(p).data.publicUrl; }
  function okLink(s) { return /^https:\/\/[^\s"<>]{4,500}$/.test(s); }

  U.cargoPay = function (A) {
    var qr = null, busy = false;   // qr — картинка в открытых настройках
    function list() { return A.home().pays || []; }
    function of(id) { return list().filter(function (x) { return x.client_id === id; })[0]; }

    // ---------- настройки ----------
    function settings() {
      var p = A.prof(), dis = A.owner() ? "" : " disabled";
      qr = p.pay_qr || null;
      return '<section class="cg-setg"><h3>' + esc(t("cpy_set")) + "</h3><p>" + esc(t("cpy_set_h")) + "</p>" +
        A.field("cg-s-paylink", t("cpy_link"), p.pay_link, 'type="url" inputmode="url" maxlength="500" placeholder="https://"' + dis) + A.field("cg-s-payname", t("cpy_name"), p.pay_name, 'maxlength="120"' + dis, t("cpy_name_h")) +
        '<div id="cpy-qr" class="cpy-qr">' + qrHtml() + "</div></section>";
    }
    function qrHtml() {
      return (qr ? '<img src="' + esc(pic(qr)) + '" alt="' + esc(t("cpy_qr")) + '" width="132" height="132">' : "") + (A.owner() ? '<label class="btn btn-ghost cg-snap">' + I("camera", 18) + "<span>" + esc(t(qr ? "cpy_qr_new" : "cpy_qr_add")) + '</span><input type="file" accept="image/*" id="cpy-file"></label>' + (qr ? A.btn("pay-qr-del", t("remove"), "btn-ghost", "trash") : "") : "");
    }
    document.addEventListener("change", async function (e) {
      if (e.target.id !== "cpy-file" || !e.target.files[0]) return;
      try { var p = await A.put(e.target.files[0]); if (p) { qr = p; c.$("#cpy-qr").innerHTML = qrHtml(); toast(t("cpy_qr_ok"), "ok"); } } catch (x) { A.fail(x); }
    });
    function check() { var l = A.val("cg-s-paylink"); if (!l || okLink(l)) return true; toast(t("cg_e_bad_link"), "error"); return false; }
    async function save() {
      var p = A.prof(), l = A.val("cg-s-paylink"), n = A.val("cg-s-payname");
      if (l === (p.pay_link || "") && n === (p.pay_name || "") && qr === (p.pay_qr || null)) return;
      await A.call("cargo_pay_setup", { p_link: l || null, p_name: n || null, p_qr: qr });
    }

    // ---------- проверка оплат ----------
    function banner() {
      var n = list().length;
      return n ? '<button type="button" class="cdl-ban new" data-cg="pays">' + I("wallet", 24) + "<span><b>" + esc(t("cpy_ban", { n: n })) + "</b><small>" + esc(t("cpy_ban_h")) + "</small></span>" + I("chevron", 20) + "</button>" : "";
    }
    function row(x) {
      return '<article class="cpy-row" data-id="' + esc(x.id) + '"><p class="cpy-who"><span><b>' + esc(x.name) + "</b><small>" + esc([x.code, A.time(x.at)].join(", ")) + "</small>" + (x.sender ? "<small>" + esc(t("cpy_from", { n: x.sender })) + "</small>" : "") + "</span></p>" +
        '<label class="cg-paid"><span>' + esc(t("cpy_came")) + '</span><input type="text" inputmode="decimal" autocomplete="off" value="' + esc(String(x.amount)) + '"></label>' +
        '<div class="cg-acts">' + A.btn("pay-yes", t("cpy_yes"), "btn-primary", "check", x.id) + A.btn("pay-no", t("cpy_no"), "btn-ghost", "", x.id) + "</div></article>";
    }
    function open() {
      A.sheet(t("cpy_check"), list().length ? '<p class="muted">' + esc(t("cpy_check_h")) + "</p>" + list().map(row).join("") : '<p class="muted">' + esc(t("cpy_none")) + "</p>", "");
    }
    async function decide(id, ok) {
      if (busy) return;
      var x = list().filter(function (q) { return q.id === id; })[0], el = document.querySelector('.cpy-row[data-id="' + id + '"] input'), n = el ? c.parseNum(el.value) : null;
      if (ok && !(n > 0)) return toast(t("cg_e_bad_payment"), "error");
      if (!ok && !window.confirm(t("cpy_no_q"))) return;
      busy = true;
      try {
        var cl = await A.call("cargo_pay_decide", { p_id: id, p_ok: ok, p_amount: ok ? n : null });
        toast(t(ok ? "cpy_yes_ok" : "cpy_no_ok", { n: x ? x.name : "" }), "ok");
        await A.reload(cl);
      } catch (e) { A.fail(e); await A.reload(null); }
      busy = false;
      if (list().length) open(); else A.closeSheet();
    }
    // строка в выдаче: этот клиент пишет, что уже заплатил
    function line(cl) {
      var x = of(cl.id);
      return (x ? '<p class="cdl-line cpy-line">' + I("wallet", 18) + "<span>" + esc(t("cpy_line", { n: A.sum(x.amount) })) + "</span>" + A.btn("pays", t("cpy_look"), "btn-ghost btn-sm") + "</p>" : "") +
        (cl.debt < 0 ? '<p class="cdl-line cpy-pre">' + I("check", 18) + "<span>" + esc(t("cpy_pre", { n: A.sum(-cl.debt) })) + "</span></p>" : "");
    }
    return { settings: settings, check: check, save: save, banner: banner, line: line,
      act: { pays: open, "pay-yes": function (id) { decide(id, true); }, "pay-no": function (id) { decide(id, false); }, "pay-qr-del": function () { qr = null; c.$("#cpy-qr").innerHTML = qrHtml(); } } };
  };

  // =====================================================
  //  КАРТОЧКА ОПЛАТЫ У КЛИЕНТА
  // =====================================================
  // o: { info — ответ cargo_pay_info, sum(n), open — показать «Я оплатил», qr — показать QR }
  function card(o) {
    var d = o.info, x = d && d.claim, on = d && (d.link || d.qr);
    if (!d) return "";
    if (x && x.status === "new") return '<section class="cp-card cp-pay wait">' + I("clock", 28) + "<div><h2>" + esc(t("cpy_c_wait", { n: o.sum(x.amount) })) + "</h2><p>" + esc(t("cpy_c_wait_h")) + '</p><button type="button" class="btn btn-ghost btn-sm" data-cp="pay-off">' + esc(t("cpy_c_off")) + "</button></div></section>";
    var last = x ? '<p class="cp-pay-l ' + x.status + '">' + I(x.status === "ok" ? "check" : "alert", 20) + "<span>" + esc(t(x.status === "ok" ? "cpy_c_ok" : "cpy_c_no", { n: o.sum(x.amount) })) + "</span></p>" : "";
    if (!on || !(d.owe > 0)) return last ? '<section class="cp-card cp-pay">' + last + "</section>" : "";
    var host = ""; try { host = d.link ? new URL(d.link).hostname.replace(/^www\./, "") : ""; } catch (e) { /* без подписи */ }
    return '<section class="cp-card cp-pay">' + last + '<h2>' + esc(t("cpy_c_t")) + '</h2><p class="cp-pay-n"><b>' + esc(o.sum(d.owe)) + '</b><button type="button" class="icon-btn" data-cp="pay-copy" aria-label="' + esc(t("cpy_c_copy")) + '">' + I("copy", 20) + "</button></p>" +
      (d.name ? "<p>" + esc(t("cpy_c_to", { n: d.name })) + "</p>" : "") +
      '<div class="cp-pay-a">' + (d.link ? '<a class="btn btn-primary" target="_blank" rel="noopener noreferrer" href="' + esc(d.link) + '" data-cp="pay-go">' + I("wallet", 18) + "<span>" + esc(t("cpy_c_go")) + "</span></a>" : "") +
        (d.qr && !o.qr ? '<button type="button" class="btn ' + (d.link ? "btn-ghost" : "btn-primary") + '" data-cp="pay-qr">' + I("qr", 18) + "<span>" + esc(t("cpy_c_qr")) + "</span></button>" : "") + "</div>" + (host ? '<p class="fine-print">' + esc(t("cpy_c_host", { n: host })) + "</p>" : "") +
      (d.qr && o.qr ? '<div class="cp-pay-qr"><a href="' + esc(pic(d.qr)) + '" target="_blank" rel="noopener"><img src="' + esc(pic(d.qr)) + '" alt="' + esc(t("cpy_qr")) + '" width="240" height="240"></a><p>' + esc(t("cpy_c_qr_h")) + "</p></div>" : "") +
      (o.open ? '<form id="cp-pay-f" novalidate><label class="field"><span>' + esc(t("cpy_c_sum")) + '</span><input id="cp-pay-s" type="text" inputmode="decimal" autocomplete="off" value="' + esc(String(d.owe)) + '"></label><label class="field"><span>' + esc(t("cpy_c_from")) + '</span><input id="cp-pay-w" type="text" autocomplete="name" maxlength="80" placeholder="' + esc(t("cpy_c_from_ph")) + '"></label><button type="submit" class="btn btn-primary btn-block">' + esc(t("cpy_c_send")) + "</button></form>"
        : '<button type="button" class="btn btn-ghost btn-block" data-cp="pay-done">' + I("check", 18) + "<span>" + esc(t("cpy_c_done")) + "</span></button>") + "</section>";
  }
  U.payCard = card;
})(window.ULA);
