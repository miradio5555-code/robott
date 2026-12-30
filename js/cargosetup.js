// =====================================================
// ULA FACTORY — КАРГО: «ПОДКЛЮЧИТЬ СКАНЕР». Три способа с рисунком и шагами + живая проверка:
// сканируем код с экрана, с листа или любую коробку — программа говорит, что пришло и что поправить.
//   • код пришёл с Enter            → «Сканер работает»;
//   • код пришёл, Enter не было     → подсказка «включите Enter»;
//   • медленный Bluetooth-сканер    → программа сама подстраивает ожидание (cg_gap, js/cargoscan.js).
// Запускает js/cargo.js: U.cargoSetup(api). Пока окно открыто, коды идут сюда, посылки не трогаем.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, esc = c.esc, X = U.cargoScan;
  var BAR = "ULA-TEST-1", QR = "ULA-TEST-2", KINDS = ["usb", "bt", "cam"];
  function I(n, s) { return U.icon(n, s || 20); }
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function put(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }

  // ---------- рисунки ----------
  function bars(x, y, h, n) {
    var s = "", w = [2, 1, 3, 1, 2, 2, 1, 3, 1, 2, 1, 2, 3, 1], i, p = x;
    for (i = 0; i < n; i++) { s += '<rect x="' + p + '" y="' + y + '" width="' + w[i % w.length] + '" height="' + h + '"/>'; p += w[i % w.length] + 2; }
    return '<g class="ink">' + s + "</g>";
  }
  function box() {
    return '<ellipse class="sh" cx="66" cy="152" rx="56" ry="7"/><path class="b1" d="M14 72 66 58l52 14v66l-52 12-52-12z"/><path class="b2" d="M14 72 66 84v66l-52-12z"/><path class="b3" d="M14 72 66 58l52 14-52 12z"/><path class="b4" d="m36 66 52 12.5v14l-8-3.5v-9L28 68z"/>' +
      '<g transform="matrix(1 -.23 0 1 72 97)"><rect class="pp" width="40" height="36" rx="3"/>' + bars(5, 6, 17, 8) + '<rect class="ink" x="5" y="27" width="22" height="3" rx="1.5"/></g>';
  }
  function gun() {
    return '<path class="beam" d="M176 68 114 92v30z"/><path class="ray" d="M176 69 114 107"/><ellipse class="sh" cx="212" cy="152" rx="26" ry="5"/>' +
      '<g transform="rotate(-9 204 74)"><path class="g3" d="M203 82h27l11 58c1 7-3 11-9 11h-13c-6 0-9-4-9-9z"/><path class="g4" d="M206 88h9l6 58h-4c-4 0-6-3-6-7z"/><path class="g5" d="M198 88c-8 3-8 15 1 20l6 1-2-21z"/>' +
      '<path class="g1" d="M180 50c0-5 4-8 9-8h41c13 0 22 9 22 21s-9 23-22 23h-41c-5 0-9-3-9-8z"/><path class="g2" d="M186 46h43c10 0 16 5 18 12-16-5-40-6-63-4z"/><rect class="g6" x="173" y="49" width="13" height="31" rx="4"/><rect class="lens" x="175" y="54" width="5" height="21" rx="2.5"/><circle class="led" cx="232" cy="57" r="3.5"/></g>';
  }
  function draw(k) {
    var s;
    if (k === "cam") s = '<g transform="translate(62 0)">' + box() + '<path class="beam" d="M190 84 114 92v30z"/><g transform="rotate(7 220 84)"><rect class="d1" x="182" y="16" width="76" height="136" rx="13"/><rect class="d2" x="187" y="22" width="66" height="124" rx="8"/><rect class="pp" x="194" y="52" width="52" height="46" rx="4"/>' + bars(201, 60, 24, 10) +
      '<rect class="ink" x="201" y="89" width="24" height="3" rx="1.5"/><path class="fr" d="M192 60V50h10M238 50h10v10M248 90v10h-10M202 100h-10V90"/><path class="ray" d="M190 74h60"/><circle class="shot" cx="220" cy="126" r="9"/></g></g>';
    else {
      s = box() + gun();
      if (k === "usb") s += '<path class="cab" d="M224 152c4 16 40 14 46-6 3-11 8-16 18-16"/><ellipse class="sh" cx="318" cy="150" rx="52" ry="6"/><rect class="d1" x="280" y="66" width="82" height="58" rx="6"/><rect class="d2" x="285" y="71" width="72" height="48" rx="3"/><path class="d3" d="M272 126h98l6 14c1 3-1 5-4 5H270c-3 0-5-2-4-5z"/><rect class="usb" x="283" y="126" width="13" height="8" rx="2"/><circle class="okc" cx="321" cy="95" r="14"/><path class="okv" d="m315 95 5 5 8-9"/>';
      else s += '<g class="wv"><path d="M262 56c8 8 8 26 0 34"/><path d="M272 48c13 13 13 37 0 50"/><path d="M282 40c18 18 18 48 0 66"/></g><ellipse class="sh" cx="336" cy="152" rx="30" ry="5"/><rect class="d1" x="308" y="38" width="58" height="110" rx="11"/><rect class="d2" x="312" y="43" width="50" height="100" rx="7"/><circle class="okc" cx="337" cy="88" r="14"/><path class="okv" d="m331 88 5 5 8-9"/><rect class="ln" x="323" y="112" width="28" height="4" rx="2"/>';
    }
    return '<svg class="cs-art" viewBox="0 0 384 166" role="img" aria-label="' + esc(t("cs_k_" + k)) + '">' + s + "</svg>";
  }

  U.cargoSetup = function (A) {
    var kind = null, got = {}, st = { s: "wait" }, buf = "", last = 0, timer = 0, at = 0;
    function opened() { return !!document.getElementById("cs-live") && c.$("#modal-cargo").classList.contains("open"); }

    function section() {
      return '<section class="cg-setg" id="cg-s-scan"><h3>' + esc(t("cs_set")) + "</h3><p>" + esc(t(get("cg_hw") ? "cs_set_ok" : "cs_set_h")) + "</p>" + A.btn("scanner", t("cs_t"), "btn-ghost", "barcode") + "</section>";
    }
    // подсказка на пустом экране сканера, пока аппаратом ни разу не пользовались
    function hint() { return get("cg_hw") ? "" : '<p class="cs-hint">' + A.btn("scanner", t("cs_t"), "btn-ghost", "barcode") + "</p>"; }

    function open() {
      kind = kind || (A.coarse() ? "bt" : "usb"); got = {}; st = { s: "wait" };
      A.sheet(t("cs_t"), '<div class="cg-seg cs-kinds" role="group" aria-label="' + esc(t("cs_t")) + '">' + KINDS.map(function (k) { return '<button type="button" data-cg="scanner-kind" data-id="' + k + '">' + esc(t("cs_k_" + k)) + "</button>"; }).join("") + '</div><div id="cs-how"></div><div id="cs-live"></div>', "");
      how(); live();
      U.tools.loadQr().then(function () { if (opened()) live(); }).catch(function () { /* без QR проверим штрих-код */ });
    }
    function how() {
      var el = document.getElementById("cs-how"); if (!el) return;
      document.querySelectorAll(".cs-kinds button").forEach(function (b) { var on = b.getAttribute("data-id") === kind; b.classList.toggle("active", on); b.setAttribute("aria-pressed", on); });
      el.innerHTML = draw(kind) + '<ol class="cs-steps">' + [1, 2, 3].map(function (n) { return "<li>" + esc(t("cs_" + kind + n)) + "</li>"; }).join("") + "</ol>" +
        (kind === "cam" ? A.btn("scanner-cam", t("cs_cam_go"), "btn-primary btn-block", "camera") : '<p class="field-hint">' + esc(t("cs_" + kind + "_tip")) + "</p>");
      document.getElementById("cs-live").classList.toggle("hidden", kind === "cam");
    }
    function live() {
      var el = document.getElementById("cs-live"); if (!el) return;
      var ok = st.s === "ok", warn = st.s === "enter" || st.s === "slow";
      function card(id, svg, name) { return '<div class="cs-code' + (got[id] ? " ok" : "") + '"><div>' + svg + "</div><span>" + (got[id] ? I("check", 18) : "") + esc(name) + "</span></div>"; }
      var q = ""; try { q = U.tools.qrSvg(QR) || ""; } catch (e) { q = ""; }
      el.innerHTML = "<h3>" + esc(t("cs_try")) + '</h3><div class="cs-st ' + (ok ? "ok" : warn ? "warn" : "") + '" role="status">' + I(ok ? "check" : warn ? "alert" : "barcode", 26) + "<div><b>" + esc(t("cs_s_" + st.s)) + "</b><p>" +
        (ok && st.code !== BAR && st.code !== QR ? esc(t("cs_code", { n: st.code })) : esc(t("cs_s_" + st.s + "_h"))) + "</p></div></div>" +
        '<div class="cs-codes">' + card("bar", U.barcode.svg(BAR, { height: 40 }), t("cs_bar")) + (q ? card("qr", q, t("cs_qr")) : "") + "</div>" +
        (got.bar && !got.qr ? '<p class="field-hint">' + esc(t("cs_no_qr")) + "</p>" : "") +
        '<div class="cg-sheet-acts">' + A.btn("scanner-print", t("cs_print"), "btn-ghost btn-sm", "receipt") + (ok ? A.btn("print-cells", t("cg_print_cells"), "btn-ghost btn-sm", "receipt") : "") + "</div>" +
        '<details class="cs-help"><summary>' + esc(t("cs_help")) + I("chevron", 18) + "</summary><ul>" + [1, 2, 3, 4].map(function (n) { return "<li>" + esc(t("cs_help" + n)) + "</li>"; }).join("") + "</ul></details>";
    }

    // код от аппарата или весов-клавиатуры, пока окно открыто: показать и никуда не отправлять
    function take(code) {
      if (!opened()) return false;
      at = Date.now(); clearTimeout(timer); buf = "";
      var up = String(code).toUpperCase();
      if (up === QR) got.qr = true; else got.bar = true;
      st = { s: "ok", code: up }; X.beep("ok"); X.say(t("cs_s_ok")); live();
      return true;
    }
    document.addEventListener("keydown", function (e) {
      if (!opened() || kind === "cam") { buf = ""; return; }
      var now = Date.now();
      if (now - last > 700) buf = "";
      last = now;
      if (e.key === "Enter" || e.key === "Tab") {
        var b = buf; buf = ""; clearTimeout(timer);
        if (b.length >= 8) setTimeout(function () {   // js/cargoscan.js этот код не принял: буквы шли слишком медленно
          if (!opened() || Date.now() - at < 300) return;
          put("cg_gap", "500"); st = { s: "slow" }; X.beep("warn"); live();
        }, 0);
        return;
      }
      var ch = X.keyChar(e); if (!ch) return;
      buf += ch; clearTimeout(timer);
      timer = setTimeout(function () { if (buf.length >= 8 && opened()) { st = { s: "enter" }; X.beep("warn"); live(); } buf = ""; }, 900);
    }, true);

    async function print() {
      var w = null; try { w = window.open("", "_blank"); } catch (e) { w = null; }
      try { await U.tools.loadQr(); } catch (e) { /* напечатаем хотя бы штрих-код */ }
      var q = ""; try { q = U.tools.qrSvg(QR) || ""; } catch (e) { q = ""; }
      U.tools.printDoc(t("cs_t"), "body{margin:12mm;font:16px/1.4 system-ui,sans-serif;text-align:center}svg{display:block;margin:6mm auto 2mm}.a svg{width:80mm;height:26mm}.q svg{width:50mm;height:50mm}", "<h1>" + esc(t("cs_try")) + '</h1><div class="a">' + U.barcode.svg(BAR, { height: 40 }) + "<p>" + esc(t("cs_bar")) + '</p></div><div class="q">' + q + "<p>" + esc(t("cs_qr")) + "</p></div>", w);
    }
    return {
      section: section, hint: hint, take: take, used: function () { if (!get("cg_hw")) put("cg_hw", "1"); },
      act: { scanner: open, "scanner-kind": function (k) { kind = k; how(); }, "scanner-print": print, "scanner-cam": function () { A.closeSheet(); A.go("barcode"); if (!X.cameraOn()) A.camera(); } }
    };
  };
})(window.ULA);
