// =====================================================
// ULA FACTORY — КАРГО: ДОСТАВКА ДО ДВЕРИ И ФОТО ПОСЫЛКИ. База — migration_105_cargo_delivery.sql.
// Заявку пишет клиент на своей странице; сотрудник жмёт «Беру», везёт и вручает — деньги попадают в его кассу.
// Запускает js/cargo.js: U.cargoDelivery(api) → { view, banner, fee, snap, photos, upload, act }.
// =====================================================
(function (U) {
  "use strict";
  U.cargoDelivery = function (A) {
    var c = U.core, $ = c.$, esc = c.esc, toast = c.toast, btn = A.btn, sum = A.sum, BUCKET = "cargo-photos", MAX = 3;
    var L = null, busy = false;
    function I(n, s) { return U.icon(n, s || 20); }

    // ---------- доставка ----------
    async function view() {
      $("#cg-main").innerHTML = '<div class="page-head"><h1 class="page-title">' + esc(t("cdv_title")) + '</h1></div><div id="dl"><p class="muted">' + esc(t("loading")) + "</p></div>";
      await load();
    }
    async function load() {
      try { L = await A.call("cargo_deliveries"); } catch (e) { return A.fail(e); }
      if ($("#dl")) list();
    }
    function list() {
      var g = { "new": [], out: [], done: [] };
      L.forEach(function (d) { g[d.status].push(d); });
      $("#dl").innerHTML = (!g["new"].length && !g.out.length ? '<div class="cg-empty">' + I("truck", 34) + "<b>" + esc(t("cdv_none")) + "</b><p>" + esc(t(A.on() ? "cdv_none_h" : "cdv_off_h")) + "</p>" + (A.on() || !A.owner() ? "" : btn("settings", t("cg_settings"), "btn-primary")) + "</div>" : "") +
        block("cdv_new", g["new"]) + block("cdv_out", g.out) +
        (g.done.length ? '<details class="cg-day cm-hist"><summary>' + esc(t("cdv_done")) + "</summary>" + g.done.map(function (d) {
          return '<div class="cm-row"><span><b>' + esc(d.name) + "</b><small>" + esc([d.address, A.time(d.done_at), d.courier].filter(Boolean).join(", ")) + "</small></span><strong>" + esc(sum(d.fee)) + "</strong></div>";
        }).join("") + "</details>" : "");
    }
    function block(k, l) {
      return l.length ? '<section class="cdl-g"><h2>' + esc(t(k)) + " <span>" + l.length + '</span></h2><div class="cdl-l">' + l.map(card).join("") + "</div></section>" : "";
    }
    function card(d) {
      var tel = String(d.phone || "").replace(/[^\d+]/g, "");
      return '<article class="cdl-card' + (d.status === "out" ? " on" : "") + '"><h3>' + esc(d.address) + "</h3>" + (d.note ? '<p class="cdl-note">' + esc(d.note) + "</p>" : "") +
        '<p class="cdl-who"><b>' + esc(d.name) + "</b><span>" + esc([d.code, d.courier].filter(Boolean).join(", ")) + "</span></p>" +
        '<div class="cdl-n"><p><small>' + esc(t("cdv_parcels")) + "</small><b>" + d.n + "</b></p><p><small>" + esc(t("cg_cells")) + "</small><b>" + esc(d.cells.join(", ") || "—") + "</b></p><p><small>" + esc(t("cdv_take_money")) + "</small><b>" + esc(sum(d.due)) + "</b></p></div>" +
        '<div class="cdl-go">' + (tel ? '<a class="btn btn-ghost btn-sm" href="tel:' + esc(tel) + '">' + I("phone", 18) + "<span>" + esc(t("cdv_call")) + "</span></a>" : "") +
          '<a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(d.address) + '">' + I("map", 18) + "<span>" + esc(t("cdv_map")) + "</span></a></div>" +
        '<div class="cdl-act">' + (d.status === "new" ? btn("dl-take", t("cdv_take"), "btn-primary", "truck", d.id) + btn("dl-cancel", t("cdv_cancel"), "btn-ghost", "", d.id)
          : btn("issue", t("cdv_give"), "btn-primary", "check", d.client_id) + btn("dl-back", t("cdv_back"), "btn-ghost", "", d.id)) + "</div></article>";
    }
    async function set(id, what) {
      if (busy) return;
      busy = true;
      try { await A.call("cargo_delivery_set", { p_id: id, p_do: what }); toast(t("cdv_ok_" + what), "ok"); }
      catch (e) { A.fail(e); }
      busy = false;
      await load(); A.refresh();
    }
    // строка над сканером: новые заявки и то, что уже везём
    function banner() {
      var h = A.home().deliveries || {}, n = h["new"] || 0, o = h.out || 0;
      if (!n && !o) return "";
      return '<button type="button" class="cdl-ban' + (n ? " new" : "") + '" data-cg="delivery">' + I("truck", 24) + "<span><b>" + esc(n ? t("cdv_ban_new", { n: n }) : t("cdv_ban_out", { n: o })) + "</b>" + (n && o ? "<small>" + esc(t("cdv_ban_out", { n: o })) + "</small>" : "") + "</span>" + I("chevron", 20) + "</button>";
    }
    // доставка в сумме выдачи — только когда посылки уже везёт курьер
    function fee(cl) { return cl.delivery && cl.delivery.status === "out" ? +cl.delivery.fee || 0 : 0; }
    function line(cl) {
      var d = cl.delivery;
      if (!d) return "";
      return '<p class="cdl-line">' + I("truck", 18) + "<span>" + esc(d.status === "out" ? t("cdv_line_out", { n: sum(d.fee), a: d.address }) : t("cdv_line_new", { a: d.address })) + "</span></p>";
    }

    // ---------- фото ----------
    function url(p) { return c.db().storage.from(BUCKET).getPublicUrl(p).data.publicUrl; }
    function thumb(p) { return url(p.replace(/_m\.(webp|jpg)$/, "_t.jpg")); }
    function snap(p, cls) {
      if ((p.photos || []).length >= MAX) return "";
      return '<label class="btn btn-ghost cg-snap ' + (cls || "") + '">' + I("camera", 18) + "<span>" + esc(t("ph_add")) + '</span><input type="file" accept="image/*" capture="environment" data-cg-snap="' + esc(p.id) + '"></label>';
    }
    function photos(p, edit) {
      var l = p.photos || [];
      if (!l.length) return "";
      return '<div class="cg-photos">' + l.map(function (x, i) {
        return '<span><button type="button" data-ph="' + esc(l.join("|")) + '" data-i="' + i + '" aria-label="' + esc(t("ph_open", { n: i + 1 })) + '"><img src="' + esc(thumb(x)) + '" alt="" loading="lazy" width="96" height="96"></button>' +
          (edit && A.owner() ? '<button type="button" class="cg-ph-x" data-cg="ph-del" data-id="' + esc(p.id + "|" + x) + '" aria-label="' + esc(t("ph_del")) + '">' + I("x", 16) + "</button>" : "") + "</span>";
      }).join("") + "</div>";
    }
    function hex() { var a = new Uint8Array(16); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ("0" + x.toString(16)).slice(-2); }).join(""); }
    // одно фото в хранилище: большое и маленькое; возвращает путь большого
    async function put(file) {
      var main = await c.shrinkImage(file, 1400, 260 * 1024), small = await c.shrinkImage(file, 320, 28 * 1024, true);
      if (!/^image\/(webp|jpeg)$/.test(main.type)) { toast(t("ph_bad"), "error"); return null; }
      var name = A.ws() + "/" + hex(), path = name + "_m." + (main.type === "image/webp" ? "webp" : "jpg"), st = c.db().storage.from(BUCKET);
      var up = await st.upload(path, main, { contentType: main.type, upsert: false });
      if (up.error) throw up.error;
      var u2 = await st.upload(name + "_t.jpg", small && small.type === "image/jpeg" ? small : main, { contentType: "image/jpeg", upsert: false });
      if (u2.error) throw u2.error;
      return path;
    }
    async function upload(id, file, quiet) {
      if (!file || busy) return null;
      busy = true;
      if (!quiet) toast(t("ph_up"));
      try {
        var path = await put(file);
        if (!path) return null;
        var p = await A.call("cargo_parcel_photo", { p_id: id, p_path: path });
        if (!quiet) toast(t("ph_ok"), "ok");
        return p;
      } catch (e) { A.fail(e); return null; }
      finally { busy = false; }
    }
    async function del(x) {
      var id = x.split("|")[0], path = x.split("|")[1];
      if (!window.confirm(t("ph_del_q"))) return;
      try {
        await A.call("cargo_parcel_photo", { p_id: id, p_path: path, p_add: false });
        c.db().storage.from(BUCKET).remove([path, path.replace(/_m\.(webp|jpg)$/, "_t.jpg")]);
        A.parcel(id);
      } catch (e) { A.fail(e); }
    }

    return { view: view, banner: banner, fee: fee, line: line, snap: snap, photos: photos, upload: upload, put: put, url: url,
      act: { delivery: function () { A.closeSheet(); A.go("delivery"); }, "dl-take": function (id) { set(id, "take"); }, "dl-back": function (id) { set(id, "back"); },
        "dl-cancel": function (id) { if (window.confirm(t("cdv_cancel_q"))) set(id, "cancel"); }, "ph-del": del } };
  };

  // просмотр фото: у карго и на странице клиента
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-ph]");
    if (!b) return;
    var st = U.core.db().storage.from("cargo-photos");
    U.core.openLightbox(b.getAttribute("data-ph").split("|").map(function (p) { return st.getPublicUrl(p).data.publicUrl; }), +b.getAttribute("data-i"));
  });
})(window.ULA);
