// =====================================================
// ULA FACTORY — ОБЩИЙ СКЛАД В КИТАЕ (вкладка «Склад» в приложении карго). База — migration_97_cargo_hub.sql.
// «Пик» трек-номера → город на весь экран и голосом. Неизвестно чья — впишите код с коробки (OSH-101 или 101) или отсканируйте его.
// «Отправить» увозит всё, что собрано для города: у карго появляется рейс, клиенты видят «в пути».
// Запускает js/cargo.js: U.cargoHub(api) → { load, on, view, scan, settings, act }.
// =====================================================
(function (U) {
  "use strict";
  U.cargoHub = function (A) {
    var c = U.core, X = U.cargoScan, $ = c.$, esc = c.esc, toast = c.toast, btn = A.btn;
    function I(n, s) { return U.icon(n, s || 20); }
    var H = null, cur = null, belt = [], seq = Promise.resolve(), timer = null, sending = null;

    function kg(n) { return n > 0 ? c.money(Math.round(n * 10) / 10) + "\u00a0" + t("kg") : ""; }
    function cargo(id) { return ((H && H.cargos) || []).filter(function (x) { return x.id === id; })[0] || {}; }
    async function load() {
      try { H = await A.call("cargo_hub_home"); } catch (e) { H = null; if (X.isNetErr(e)) throw e; }   // файла 97 ещё нет — вкладки просто нет
    }
    function soon() {
      clearTimeout(timer);
      timer = setTimeout(async function () { try { await load(); A.head(); side(); } catch (e) { /* в следующий раз */ } }, 700);
    }

    // ---------- экран ----------
    function view() {
      $("#cg-main").innerHTML = '<h1 class="sr-only">' + esc(t("cg_tab_hub")) + '</h1><div class="cg-desk"><section class="cg-machine" id="cg-machine">' + A.form(t("hb_ph")) + '<div class="cg-scale-w"></div>' +
        '<div class="cg-slot" aria-hidden="true"></div><div class="cg-stage" id="cg-stage" aria-live="polite"></div><div id="hb-3d" class="cg-3d"></div></section><aside class="cg-side" id="hb-side"></aside></div><section class="cg-belt hidden" id="hb-belt" aria-label="' + esc(t("cg_belt")) + '"></section>';
      stage(); side(); beltView();
      if (!A.coarse()) $("#cg-code").focus();
    }
    // 3D-зал: ворота по городам (js/scene3dwork.js); на телефоне — четыре самых полных
    function hall() {
      var el = $("#hb-3d"); if (!el || !H || !H.cargos) return;
      var l = H.cargos.filter(function (x) { return x.ok && !x.own || x.n > 0; }), max = el.clientWidth && el.clientWidth < 620 ? 4 : 6;
      var on = l.length && U.scene3d.mount("hub", el, { max: max, bays: l.map(function (x) { return { id: x.id, name: x.city || x.name, n: x.n }; }), label: t("hb_out") }, function () { el.textContent = ""; $("#cg-machine").classList.remove("has-3d"); });
      if (!on) el.textContent = "";
      $("#cg-machine").classList.toggle("has-3d", !!on);
    }
    var KIND = { ok: "ok", again: "warn", who: "warn", choose: "warn", no_code: "bad", taken: "bad", bad: "bad", client: "warn", error: "bad" };
    function stage() {
      var el = $("#cg-stage"), r = cur;
      if (!el || !$("#hb-side")) return;
      if (!r) {
        el.className = "cg-stage is-idle";
        el.innerHTML = '<div class="cg-idle"><b>' + esc(t("hb_idle")) + "</b><p>" + esc(t("hb_idle_h")) + "</p></div>";
        return;
      }
      var p = r.parcel || {}, k = KIND[r.result] || "bad", ask = /^(who|no_code)$/.test(r.result);
      el.className = "cg-stage is-" + k;
      var size = p.city ? " l" + (p.city.length > 11 ? 3 : p.city.length > 6 ? 2 : 1) : "";
      el.innerHTML = '<article class="hb-label"' + (r.seen ? "" : ' data-new="1"') + ">" +
        (p.city ? '<div class="hb-city' + size + '"><b>' + esc(p.city) + "</b><span>" + esc(p.code) + "<small>" + esc(p.cargo) + "</small></span></div>"
          : '<div class="hb-city hb-q">' + I(k === "bad" ? "x" : "alert", 44) + "<b>" + esc(t("hb_v_" + r.result)) + "</b></div>") +
        '<div class="hb-b">' + (p.city ? '<p class="cg-verdict">' + esc(t("hb_v_" + r.result)) + (r.result === "ok" && r.n ? " " + esc(t("hb_n_city", { n: r.n })) : "") + "</p>" : "") +
        (ask ? '<form class="hb-own" id="hb-own" autocomplete="off"><label for="hb-code">' + esc(t("hb_own")) + '</label><div><input id="hb-code" data-scan type="text" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="24" enterkeyhint="done" placeholder="OSH-101"><button class="btn btn-primary">' + esc(t("hb_own_ok")) + "</button></div><p>" + esc(t(r.result === "no_code" ? "hb_no_code_h" : "hb_who_h", { c: r.code || "" })) + "</p></form>" + '<label class="btn btn-ghost btn-block cg-snap hb-photo">' + I("camera", 20) + "<span>" + esc(t("cst_btn")) + '</span><input type="file" accept="image/*" capture="environment" id="hb-photo"></label>' : "") +
        (r.result === "choose" ? '<div class="hb-choose">' + r.list.map(function (x) { return '<button type="button" data-cg="hub-choose" data-id="' + esc(x.cargo_id + (r.photo ? "|" + x.code : "")) + '"><b>' + esc(x.city) + "</b><small>" + esc(x.code + ", " + (r.photo ? x.name + ", " : "") + x.cargo) + "</small></button>"; }).join("") + "</div>" : "") +
        (r.track ? '<div class="cg-code-bar">' + U.barcode.svg(r.track, { height: 40 }) + "<span>" + esc(r.track) + "</span></div>" : "") +
        (p.id && p.status === "cn" ? '<div class="hb-foot"><label class="cg-weigh">' + I("scale", 20) + '<input id="hb-weight" data-scan type="text" inputmode="decimal" autocomplete="off" maxlength="60" value="' + (p.weight != null ? esc(String(p.weight)) : "") + '" placeholder="0.0" aria-label="' + esc(t("cg_weight")) + '"><span>' + esc(t("kg")) + "</span></label>" + btn("hub-undo", t("cg_undo"), "btn-ghost", "back", p.id) + "</div>" : "") +
        "</div></article>";
      r.seen = true;
      if (!A.coarse() || ask) { var f = $(ask ? "#hb-code" : p.id && p.status === "cn" && p.weight == null ? "#hb-weight" : "#cg-code"); if (f) f.focus({ preventScroll: true }); }
    }
    function side() {
      var el = $("#hb-side");
      if (!el || !H || !H.cargos) return;
      hall();
      var ask = H.cargos.filter(function (x) { return !x.ok; }), on = H.cargos.filter(function (x) { return x.ok && !x.own || x.n > 0; });
      el.innerHTML = ask.map(function (x) {
        return '<div class="hb-ask"><b>' + esc(x.name) + "</b><p>" + esc(t("hb_ask", { c: x.city || "" })) + "</p>" + (A.owner() ? "<div>" + btn("hub-yes", t("hb_yes"), "btn-primary btn-sm", "", x.id) + btn("hub-no", t("hb_no"), "btn-ghost btn-sm", "", x.id) + "</div>" : "") + "</div>";
      }).join("") +
        (H.none ? '<button type="button" class="cg-need n-unknown" data-cg="hub-list" data-id="">' + I("alert", 20) + "<span>" + esc(t("hb_none")) + "</span><b>" + H.none + "</b></button>" : "") +
        '<div class="cg-day hb-out"><h2>' + esc(t("hb_out")) + "</h2>" + (on.length ? '<ul>' + on.map(function (x) {
          return '<li class="' + (x.n ? "" : "zero") + '"><button type="button" class="hb-city-row" data-cg="hub-list" data-id="' + esc(x.id) + '"' + (x.n ? "" : " disabled") + "><b>" + esc(x.city || x.name) + "</b><small>" + esc([x.name, x.country && x.city ? c.countryName(x.country) : "", kg(x.weight)].filter(Boolean).join(", ")) + "</small></button><strong>" + x.n + "</strong>" +
            (x.n ? btn("hub-send", t("hb_send"), "btn-primary btn-sm", "", x.id) : "") + "</li>";
        }).join("") + "</ul>" + (on.filter(function (x) { return x.n > 0; }).length > 1 ? btn("hub-send", t("hb_send_all"), "btn-ghost btn-block hb-all", "truck", "*") : "") : '<p class="muted">' + esc(t("hb_empty")) + "</p>") +
        '<p class="cg-cash"><span>' + esc(t("hb_today")) + "</span><b>" + H.today + "</b></p>" +
        '<p class="hb-inv">' + esc(t("hb_inv")) + ' <button type="button" class="hb-codeb" data-cg="copy-code">' + esc(A.code()) + I("copy", 16) + "</button></p></div>";
    }
    function beltView() {
      var el = $("#hb-belt");
      if (!el) return;
      el.classList.toggle("hidden", !belt.length);
      el.innerHTML = '<div class="cg-belt-in">' + belt.map(function (b) {
        var h = '<button type="button" class="cg-box hb-box k-' + b.kind + (b.fresh ? " new" : "") + '" data-cg="hub-belt" data-id="' + esc(b.track) + '"><b>' + esc(b.city || (b.kind === "wait" ? "…" : "?")) + "</b><span>" + esc(b.code || "") + "</span><small>" + esc(String(b.track).slice(-6)) + "</small></button>";
        b.fresh = false;
        return h;
      }).join("") + "</div>";
    }

    // ---------- «пик» ----------
    function scan(code) {
      var job = { track: String(code).trim(), kind: "wait", fresh: true };
      seq = seq.then(function () { return run(job, null, null, null, true); });
    }
    // «пик» следующей коробки не ждёт ответа по прошлой; всё идёт по порядку
    async function run(job, owner, cargoId, weight, fresh) {
      var r;
      try { r = await A.call("cargo_hub_scan", { p_code: job.track, p_owner: owner || null, p_cargo: cargoId || null, p_weight: weight == null ? null : weight }); }
      catch (e) { A.fail(e); X.beep("bad"); if (weight == null) { cur = { result: "error", track: job.track }; stage(); } return; }
      // отсканировали код клиента: это ответ на вопрос «чья коробка»
      if (r.result === "client" && cur && cur.track && /^(who|no_code|choose)$/.test(cur.result)) return run({ track: cur.track }, r.code);
      if (weight != null) { if (cur && cur.track === job.track && r.parcel) cur.parcel = r.parcel; toast(t("cg_saved"), "ok"); soon(); return; }
      var p = r.parcel;
      r.track = p ? p.track : r.result === "client" || r.result === "bad" ? "" : job.track;
      r.owner = owner;
      cur = r;
      var k = KIND[r.result] || "bad";
      X.beep(k);
      X.say(p && p.city && r.result !== "taken" ? p.city : t("hb_s_" + (r.result === "again" ? "ok" : r.result)));
      if (r.track && r.result !== "error") {
        belt = [{ track: r.track, kind: k, city: p && p.city, code: p && p.code, fresh: fresh }].concat(belt.filter(function (b) { return b.track !== r.track; })).slice(0, 40);
      }
      stage(); beltView(); soon();
      if (p && p.cargo_id && k !== "bad" && U.scene3d.get().hub) U.scene3d.get().hub.hit(p.cargo_id, false);
      if (p && p.status === "cn" && p.weight == null) U.scale.take();   // коробка уже стояла на весах
    }
    // вес с весов → коробка на экране
    function weigh(w, force) {
      var p = cur && cur.parcel;
      if (!p || !p.id || p.status !== "cn" || (p.weight != null && !force)) return false;
      p.weight = w;
      var i = $("#hb-weight"), tr = cur.track; if (i) i.value = String(w);
      X.beep("ok");
      seq = seq.then(function () { return run({ track: tr }, null, null, w); });
      return true;
    }
    // фото наклейки: код читает телефон, чей он — отвечает база
    async function photo(el) {
      var f = el.files[0], tr = cur && cur.track, sp = el.parentNode.querySelector("span");
      el.value = "";
      if (!f || !tr) return;
      sp.textContent = t("cst_read"); el.disabled = true;
      var r = null, bad = false;
      try { r = await U.sticker.find(f, function (l) { return A.call("cargo_sticker", { p_codes: l, p_hub: true }); }); } catch (e) { bad = true; console.warn("sticker", e); }
      if (!cur || cur.track !== tr) return;   // уже следующая коробка
      if (r && r.sure) { toast(t("cst_ok", { n: r.sure.code + " " + r.sure.name }), "ok"); return again(r.sure.code, r.sure.cargo_id); }
      X.beep("warn");
      if (r && r.list.length) { cur = Object.assign({}, cur, { result: "choose", photo: true, list: r.list }); toast(t("cst_maybe")); }
      else toast(t(bad ? "cst_bad" : r.seen ? "cst_none" : "cst_empty"), "error");
      stage();
    }
    function again(owner, cargoId) { var tr = cur && cur.track; if (tr) seq = seq.then(function () { return run({ track: tr }, owner, cargoId); }); }

    // ---------- окна ----------
    async function list(id) {
      try {
        var l = await A.call("cargo_hub_list", { p_cargo: id || null }), x = cargo(id);
        A.sheet(id ? x.city || x.name : t("hb_none"), (id ? "" : '<p class="cg-hint">' + esc(t("hb_none_h")) + "</p>") + l.map(function (p) {
          return '<button type="button" class="cg-item" data-cg="hub-belt" data-id="' + esc(p.track) + '"><span class="cg-item-c s-cn">' + I("factory", 20) + '</span><span class="cg-item-b"><b>' + esc(p.code || t("cg_owner_no")) + "</b><small>" + esc([p.track, kg(p.weight)].filter(Boolean).join(", ")) + "</small></span></button>";
        }).join(""), id && l.length ? btn("hub-send", t("hb_send_n", { n: l.length }), "btn-primary", "truck", id) : "");
      } catch (e) { A.fail(e); }
    }
    function all() { return H.cargos.reduce(function (a, x) { a.n += x.n; a.weight += +x.weight || 0; return a; }, { n: 0, weight: 0 }); }
    function sendSheet(id) {
      var x = id === "*" ? all() : cargo(id), d = new Date(), z = function (n) { return (n < 10 ? "0" : "") + n; };
      A.sheet(id === "*" ? t("hb_send_all") : t("hb_send_t", { c: x.city || x.name }), '<div class="hb-sum"><b>' + x.n + "</b><span>" + esc(t("hb_parcels")) + "</span>" + (x.weight > 0 ? "<b>" + esc(kg(x.weight)) + "</b>" : "") + "</div>" +
        A.field("hb-name", t("hb_trip"), t("hb_trip_d", { d: z(d.getDate()) + "." + z(d.getMonth() + 1) }), 'maxlength="80"') +
        '<label class="field"><span>' + esc(t("hb_eta")) + '</span><input id="hb-eta" type="date"></label><p class="cg-hint">' + esc(id === "*" ? t("hb_all_h") : t("hb_send_h", { c: x.name })) + "</p>",
        btn("hub-go", t("hb_send_n", { n: x.n }), "btn-primary", "truck", id));
    }
    async function go(id) {
      if (sending) return;
      sending = id;
      try {
        var ev = id === "*", arg = ev ? {} : { p_cargo: id };
        var r = await A.call(ev ? "cargo_hub_send_all" : "cargo_hub_send", Object.assign(arg, { p_name: A.val("hb-name"), p_eta: $("#hb-eta").value || null }));
        H = r.home; X.beep("ok"); toast(ev ? t("hb_all_ok", { n: r.n, c: r.cities }) : t("hb_sent", { n: r.n, c: cargo(id).city || "" }), "ok");
        cur = null; A.closeSheet(); A.head(); stage(); side();
      } catch (e) { A.fail(e); }
      sending = null;
    }
    async function set(name, args, msg, back) {
      try { H = await A.call(name, args); if (msg) toast(t(msg), "ok"); A.head(); if (back) A.settings(); else side(); return true; } catch (e) { A.fail(e); return false; }
    }

    // раздел в настройках: подключиться к складу или самому стать складом
    function settings() {
      if (!H) return "";
      var m = H.mine, dis = A.owner();
      return '<section class="cg-setg"><h3>' + esc(t("hb_set")) + "</h3>" +
        (H.hub ? "<p>" + esc(t("hb_set_on")) + '</p><p class="cg-bigcode"><b>' + esc(A.code()) + "</b>" + btn("copy-code", t("cg_copy"), "btn-ghost btn-sm", "copy") + "</p>" + (H.main ? '<p class="hb-mine ok">' + I("check", 20) + "<span><b>" + esc(t("hb_main")) + "</b><small>" + esc(t("hb_main_h")) + "</small></span></p>" : "") + (H.auto !== undefined ? '<label class="cg-check"><input type="checkbox" id="hb-auto"' + (H.auto ? " checked" : "") + (dis ? "" : " disabled") + "><span>" + esc(t("hb_auto")) + '</span></label><p class="field-hint">' + esc(t("hb_auto_h")) + "</p>" : "") + (dis ? btn("hub-off", t("hb_off"), "btn-ghost btn-sm") : "")
          : m ? '<p class="hb-mine ' + (m.ok ? "ok" : "") + '">' + I(m.ok ? "check" : "clock", 20) + "<span><b>" + esc(m.name) + "</b><small>" + esc(t(!m.ok ? "hb_mine_wait" : A.address() ? "hb_mine_addr" : "hb_mine_ok")) + "</small></span></p>" + (dis ? btn("hub-leave", t("hb_leave"), "btn-ghost btn-sm") : "")
          : "<p>" + esc(t("hb_set_h")) + "</p>" + (dis ? '<div class="hb-join">' + A.field("hb-hub", t("hb_code"), "", 'maxlength="12" autocapitalize="characters"') + btn("hub-join", t("hb_join"), "btn-primary") + "</div>" + btn("hub-on", t("hb_on"), "btn-ghost btn-sm", "factory") : "")) + "</section>";
    }

    document.addEventListener("submit", function (e) {
      if (e.target.id !== "hb-own") return;
      e.preventDefault();
      var v = $("#hb-code").value.trim();
      if (v) again(v);
    });
    document.addEventListener("change", function (e) {
      if (e.target.id === "hb-photo") return photo(e.target);
      if (e.target.id === "hb-auto") { var box = e.target; set("cargo_hub_auto", { p_on: box.checked }, "cg_saved").then(function (ok) { if (!ok) box.checked = !box.checked; }); return; }
      if (e.target.id !== "hb-weight" || !cur) return;
      var w = c.parseNum(e.target.value);
      if (!(w >= 0 && w <= 5000)) return toast(t("cg_e_bad_weight"), "error");
      var tr = cur.track;
      seq = seq.then(function () { return run({ track: tr }, null, null, w); });
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.id === "hb-weight") { e.preventDefault(); e.target.blur(); if (!A.coarse()) $("#cg-code").focus(); } });

    return {
      load: load, view: view, scan: scan, settings: settings, weigh: weigh,
      on: function () { return !!(H && H.hub); },
      linked: function () { return !!(H && H.mine && H.mine.ok); },
      asks: function () { return ((H && H.cargos) || []).some(function (x) { return !x.ok; }); },
      act: {
        "hub-choose": function (id) { var x = id.split("|"); again(x[1] || cur.owner, x[0]); },
        "hub-belt": function (tr) { A.closeSheet(); scan(tr); },
        "hub-list": list, "hub-send": sendSheet, "hub-go": go,
        "hub-undo": async function (id) { try { await A.call("cargo_hub_undo", { p_parcel: id }); belt = belt.filter(function (b) { return !cur || b.track !== cur.track; }); cur = null; toast(t("cg_undone"), "ok"); stage(); beltView(); soon(); } catch (e) { A.fail(e); } },
        "hub-yes": function (id) { set("cargo_hub_accept", { p_cargo: id, p_ok: true }, "hb_yes_ok"); },
        "hub-no": function (id) { set("cargo_hub_accept", { p_cargo: id, p_ok: false }); },
        "hub-join": function () { var v = A.val("hb-hub"); if (v) set("cargo_hub_join", { p_code: v }, "hb_join_ok", true); },
        "hub-leave": function () { if (window.confirm(t("hb_leave_q"))) set("cargo_hub_leave", {}, "", true); },
        "hub-on": function () { if (window.confirm(t("hb_on_q"))) set("cargo_hub_set", { p_on: true }, "", false).then(function (ok) { if (ok) { A.closeSheet(); A.go("hub"); } }); },
        "hub-off": function () { set("cargo_hub_set", { p_on: false }, "", false).then(function (ok) { if (ok) { A.closeSheet(); A.go("scan"); } }); }
      }
    };
  };
})(window.ULA);
