// =====================================================
// ULA FACTORY — АДРЕС СКЛАДА В КИТАЕ ДЛЯ КЛИЕНТА (файл 107): карго пишет только адрес, код и имя подставляются сами.
// Имя — латиницей: его читают на складе в Китае. U.cnAddr.make({ raw, phone, code, name }) → { who, phone, addr, all }.
// =====================================================
(function (U) {
  "use strict";
  var A = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "j", з: "z", и: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "ts", ч: "ch", ш: "sh", щ: "sh", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
    ң: "n", ө: "o", ү: "u", қ: "q", ғ: "g", ұ: "u", ә: "a", і: "i", һ: "h", ў: "u", ҳ: "h", ҷ: "j", ӣ: "i", ӯ: "u" };
  function latin(s) { return String(s || "").toLowerCase().split("").map(function (x) { return A[x] === undefined ? x : A[x]; }).join("").replace(/\s+/g, " ").trim().toUpperCase(); }
  function make(o) {
    var name = latin(o.name), who = name && name !== o.code ? o.code + " " + name : o.code, raw = String(o.raw || "").trim();
    if (!raw) return null;
    if (raw.indexOf("{code}") < 0) raw += " {code}";
    var own = raw.indexOf("{name}") >= 0, addr = raw.split("{code}").join(own ? o.code : who).split("{name}").join(name);
    return { who: who, phone: o.phone || "", addr: addr, all: ["收货人：" + who, o.phone ? "手机：" + o.phone : "", "地址：" + addr].filter(Boolean).join("\n") };
  }
  // строки «Получатель / Телефон / Адрес», у каждой своя кнопка «Скопировать»: в китайском магазине это три разных поля
  function html(a) {
    var esc = U.core.esc;
    return '<dl class="cn-a">' + [["cn_who", a.who], ["cn_ph", a.phone], ["cn_addr", a.addr]].filter(function (x) { return x[1]; }).map(function (x) {
      return "<div><dt>" + esc(t(x[0])) + '</dt><dd lang="zh">' + esc(x[1]) + '</dd><button type="button" class="icon-btn" data-cn="' + esc(x[1]) + '" aria-label="' + esc(t("cg_copy") + ": " + t(x[0])) + '">' + U.icon("copy", 18) + "</button></div>";
    }).join("") + '</dl><button type="button" class="btn btn-primary" data-cn="' + esc(a.all) + '">' + U.icon("copy", 18) + "<span>" + esc(t("cn_all")) + "</span></button>";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-cn]");
    if (b) U.core.copyText(b.getAttribute("data-cn")).then(function (ok) { if (ok) U.core.toast(t("cg_copied"), "ok"); });
  });
  U.cnAddr = { make: make, html: html, latin: latin };
})(window.ULA);
