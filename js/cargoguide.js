// =====================================================
// ULA FACTORY — «КАК ВСТАВИТЬ АДРЕС» для клиента карго: Taobao, Pinduoduo, 1688.
// Рисуем форму адреса из китайского приложения уже с данными клиента: какое поле куда. Каждое копируется нажатием.
// «Проверить по скриншоту» — код клиента ищет само устройство (js/cargosticker.js), картинка никуда не уходит.
// U.cnGuide.html(адрес, код, раскрыть?), region(адрес) → «省 市 区», tracks(текст) → все трек-номера из вставленного текста.
// =====================================================
(function (U) {
  "use strict";
  var APPS = { tb: ["Taobao", "我的淘宝"], pdd: ["Pinduoduo", "个人中心"], ali: ["1688", "我的"] };
  var app = "tb", res = null, open = null, data = null;   // res — итог проверки: { ok | other | none | busy | bad }
  function I(n, s) { return U.icon(n, s || 20); }

  // регион выбирают из списка, а не пишут: достаём его из начала адреса
  function region(addr) {
    var m = /^\s*([\u4e00-\u9fa5]{2,8}?(?:省|自治区)|(?:北京|上海|天津|重庆)市?)?\s*([\u4e00-\u9fa5]{2,8}?(?:自治州|地区|市))?\s*([\u4e00-\u9fa5]{1,8}?(?:区|县|市))?/.exec(String(addr || "")) || [];
    var l = [m[1], m[2], m[3]].filter(Boolean);
    return l.length > 1 ? l.join(" ") : "";
  }

  // вставили текст заказа целиком: берём трек-номера, а номера заказов и телефоны — нет
  function tracks(text) {
    var out = [];
    String(text || "").toUpperCase().replace(/(?:订单(?:编号|号)?|ORDER(?: ?(?:NO|ID|NUMBER))?|ЗАКАЗ[А-ЯЁ]*)[\s.:：№#]*\d+/g, " ").split(/[^A-Z0-9-]+/).forEach(function (w) {
      w = w.replace(/^-+|-+$/g, "");
      if (!/^[A-Z]{0,5}\d{8,17}(?:-\d+)*[A-Z]{0,3}$/.test(w) || w.replace(/-/g, "").length < 10 || /^\d{4}-\d/.test(w)) return;
      if (/^1[3-9]\d{9}$/.test(w) || /^\d{18,}$/.test(w)) return;
      if (out.indexOf(w) < 0) out.push(w);
    });
    return out;
  }
  // буквы и цифры, которые чтение с картинки путает
  function flat(s) { return String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/[OQD]/g, "0").replace(/[IL]/g, "1").replace(/Z/g, "2").replace(/S/g, "5").replace(/B/g, "8").replace(/G/g, "6"); }

  function phone(body, cls) { return '<div class="gd-ph ' + (cls || "") + '" lang="zh" aria-hidden="true"><i class="gd-cam"></i>' + body + "</div>"; }
  function line(w) { return '<i class="gd-l" style="width:' + w + '%"></i>'; }
  function step(n, art, text) { return '<li class="gd-s"><div class="gd-t"><b>' + n + "</b><p>" + text + "</p></div>" + art + "</li>"; }
  function zh(s) { return '<span class="gd-zh" lang="zh">' + s + "</span>"; }
  function body() {
    var esc = U.core.esc, a = data.a, me = APPS[app][1], reg = region(a.addr);
    var home = phone('<div class="gd-grid"><i></i><i></i><i></i><i></i></div><div class="gd-nav"><i></i><i></i><i></i><b>' + me + "</b></div>");
    var add = phone('<div class="gd-top">收货地址</div>' + line(82) + line(60) + line(74) + line(48) + '<div class="gd-btn">新增收货地址</div>');
    function row(label, val, pick) {
      if (!val) return "";
      return pick ? '<div class="gd-f"><span lang="zh">' + label + '</span><b lang="zh">' + esc(val) + '</b><em>' + esc(t("gd_pick")) + "</em></div>"
        : '<button type="button" class="gd-f" data-cn="' + esc(val) + '" aria-label="' + esc(t("cg_copy") + ": " + label) + '"><span lang="zh">' + label + '</span><b lang="zh">' + esc(val) + "</b>" + I("copy", 18) + "</button>";
    }
    return '<div class="cg-seg gd-apps" role="group" aria-label="' + esc(t("gd_t")) + '">' + Object.keys(APPS).map(function (k) { return '<button type="button" data-gd="' + k + '" aria-pressed="' + (k === app) + '" class="' + (k === app ? "active" : "") + '">' + APPS[k][0] + "</button>"; }).join("") + "</div>" +
      '<ol class="gd-steps">' + step(1, home, esc(t("gd_1", { a: APPS[app][0] })) + " " + zh(me)) + step(2, add, esc(t("gd_2")) + " " + zh("收货地址") + esc(t("gd_2b")) + " " + zh("新增收货地址")) +
      step(3, '<div class="gd-form">' + row("收货人", a.who) + row("手机号", a.phone) + row("所在地区", reg, true) + row("详细地址", a.addr) + '<div class="gd-btn" lang="zh" aria-hidden="true">保存</div></div>', esc(t("gd_3")) + " " + zh("保存")) + "</ol>" +
      '<p class="gd-warn">' + I("alert", 22) + "<span>" + esc(t("gd_code", { n: data.code })) + '</span></p><p class="field-hint">' + esc(t("gd_diff")) + "</p>" +
      '<div class="gd-check"><h3>' + esc(t("gd_chk")) + "</h3><p>" + esc(t("gd_chk_h")) + '</p><div id="gd-res" role="status">' + result() + '</div><label class="btn btn-ghost cg-snap">' + I("camera", 18) + "<span>" + esc(t(res && res !== "busy" ? "gd_chk_again" : "gd_chk_b")) + '</span><input type="file" id="gd-file" accept="image/*"' + (res === "busy" ? " disabled" : "") + "></label></div>";
  }
  function result() {
    if (!res) return "";
    return '<div class="cs-st ' + (res === "ok" ? "ok" : res === "busy" ? "" : "warn") + '">' + I(res === "ok" ? "check" : res === "busy" ? "clock" : "alert", 24) + "<div><b>" + U.core.esc(t("gd_r_" + res, { n: data.code })) + "</b>" + (res === "ok" ? "" : "<p>" + U.core.esc(t("gd_r_" + res + "_h")) + "</p>") + "</div></div>";
  }
  function html(a, code, first) {
    if (!a) return "";
    if (data && data.code !== code) { res = null; open = null; }
    data = { a: a, code: code };
    return '<details class="cp-card gd" id="gd"' + ((open === null ? first : open) ? " open" : "") + '><summary><span><b>' + U.core.esc(t("gd_t")) + "</b><small>Taobao, Pinduoduo, 1688</small></span>" + I("chevron", 20) + '</summary><div id="gd-b">' + body() + "</div></details>";
  }
  function redraw() { var el = document.getElementById("gd-b"); if (el) el.innerHTML = body(); }

  async function check(file) {
    var code = data.code;
    res = "busy"; redraw();
    try {
      var r = await U.sticker.find(file, function (l) { return Promise.resolve(l.some(function (x) { return flat(x) === flat(code); }) ? [{ name: "" }] : []); });
      res = r.list.length ? "ok" : r.seen ? "other" : "none";
    } catch (e) { console.warn("guide", e); res = "bad"; }
    redraw();
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-gd]");
    if (b) { app = b.getAttribute("data-gd"); redraw(); var f = document.querySelector('[data-gd="' + app + '"]'); if (f) f.focus({ preventScroll: true }); }
  });
  document.addEventListener("toggle", function (e) { if (e.target.id === "gd") open = e.target.open; }, true);
  document.addEventListener("change", function (e) { if (e.target.id === "gd-file" && e.target.files[0]) check(e.target.files[0]); });

  U.cnGuide = { html: html, region: region, tracks: tracks };
})(typeof window !== "undefined" ? (window.ULA = window.ULA || {}) : (globalThis.ULA = globalThis.ULA || {}));
