// =====================================================
// ULA FACTORY — формы шагами: «1 Клиент → 2 Товар → 3 Цена товара → …».
//
// Блок формы с классом .fstep — карточка с кружком-номером. Когда главное поле шага заполнено,
// кружок становится зелёной галочкой, а справа в заголовке появляется короткий итог шага
// (сумма, имя клиента, число заказов). Так сразу видно, что уже сделано и что осталось.
// Правила для каждой формы — ниже, в RULES. Значения формы сайт подставляет сам (без событий),
// поэтому, кроме ввода, следим за изменениями внутри формы (итоги расчёта меняются при каждом пересчёте).
// Подключается после app.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, parseNum = c.parseNum;

  function val(id) { var el = $("#" + id); return el ? String(el.value || "").trim() : ""; }
  function pos(id) { return (parseNum(val(id)) || 0) > 0; }
  function count(id, sel) { var el = $("#" + id); return el ? el.querySelectorAll(sel).length : 0; }

  // шаг → { done, sum }
  var RULES = {
    "order-form": {
      client: function () { return { done: !!val("f-client_name"), sum: val("f-client_name") }; },
      product: function () { return { done: !!val("f-product_ru"), sum: "" }; },
      // итог шага коротко: «240 CNY», «3 кг», «5 000 KGS»
      goods: function () {
        var d = pos("f-unit_price_cny");
        return { done: d, sum: d ? c.money((parseNum(val("f-quantity")) || 1) * parseNum(val("f-unit_price_cny"))) + " " + (val("f-purchase_currency") || "CNY") : "" };
      },
      delivery: function () {
        var w = pos("f-weight_kg");
        return { done: w || pos("f-delivery_cost"), sum: w ? c.money(parseNum(val("f-weight_kg"))) + " " + t("kg") : "" };
      },
      price: function () { var d = pos("f-client_price"); return { done: d, sum: d ? c.money(parseNum(val("f-client_price"))) + " " + val("f-client_currency") : "" }; },
      photos: function () { var n = count("photo-previews", ".pv"); return { done: n > 0, sum: n ? String(n) : "" }; }
    },
    "modal-shipment": {
      "sh-main": function () { return { done: !!val("sh-name"), sum: "" }; },
      "sh-cost": function () { var d = pos("sh-total") || (pos("sh-weight") && pos("sh-tariff")); return { done: d, sum: "" }; },
      "sh-orders": function () { var n = count("sh-orders", ".sh-order"); return { done: n > 0, sum: n ? String(n) : "" }; }
    },
    "product-form": {
      "pr-photo": function () { return { done: !!($("#pr-preview") && $("#pr-preview").querySelector("img")), sum: "" }; },
      "pr-main": function () { return { done: !!val("pr-title"), sum: pos("pr-price") ? val("pr-price") + " " + val("pr-currency") : "" }; },
      "pr-desc": function () { return { done: !!val("pr-desc"), sum: "" }; }
    }
  };

  function update(root, rules) {
    Array.prototype.forEach.call(root.querySelectorAll(".fstep[data-fs]"), function (st) {
      var fn = rules[st.getAttribute("data-fs")];
      if (!fn) return;
      var r = fn(), sum = st.querySelector("[data-fs-sum]");
      // записываем только перемены — иначе наблюдатель за формой будет срабатывать по кругу
      if (st.classList.contains("done") !== !!r.done) st.classList.toggle("done", !!r.done);
      if (sum && sum.textContent !== (r.sum || "")) sum.textContent = r.sum || "";
    });
  }

  // ---------- форма заказа: номера шагов подряд, «что осталось», Enter → следующее поле ----------
  function visible(el) { return !!(el && el.offsetParent); }

  // скрытые шаги (например «Доставка» до склада) не оставляют дыр в номерах: 1, 2, 3, 4…
  function renumber(root) {
    var nums = Array.prototype.filter.call(root.querySelectorAll(".fstep > .fstep-head > .fstep-num:not(.fstep-ico)"), visible);
    nums.forEach(function (n, i) { var s = String(i + 1); if (n.textContent !== s) n.textContent = s; });
  }

  // пустой расчёт (одни нули) не показываем — он появится, как только введена цена или оплата
  function calcVisibility() {
    var box = $("#order-form .calc");
    if (!box) return;
    var empty = !pos("f-unit_price_cny") && !pos("f-client_price") && !pos("f-paid_amount") && !pos("f-delivery_cost");
    if (box.classList.contains("calc-empty") !== empty) box.classList.toggle("calc-empty", empty);
  }

  // строка над кнопкой «Сохранить»: чего не хватает (нажатие — к полю) или «можно сохранять»
  var NEED = [
    { id: "f-client_name", label: "sec_client" },
    { id: "f-product_ru", label: "sec_product" }
  ];
  function readyLine() {
    var box = $("#f-ready");
    if (!box) return;
    var miss = NEED.filter(function (n) { return !val(n.id); });
    var key = (miss.map(function (n) { return n.id; }).join(",") || "ok") + "|" + t("f_ready_ok");
    if (box.getAttribute("data-k") === key) return;
    box.setAttribute("data-k", key);
    box.classList.toggle("ok", !miss.length);
    box.textContent = "";
    if (!miss.length) { box.textContent = t("f_ready_ok"); return; }
    box.appendChild(document.createTextNode(t("f_ready_need") + " "));
    miss.forEach(function (n, i) {
      if (i) box.appendChild(document.createTextNode(" · "));
      var b = document.createElement("button");
      b.type = "button";
      b.className = "f-ready-go";
      b.setAttribute("data-go", n.id);
      b.textContent = t(n.label);
      box.appendChild(b);
    });
  }
  function goField(id) {
    var el = $("#" + id);
    // клиента обычно ищут в списке — если поиск виден, ставим курсор туда
    if (id === "f-client_name" && visible($("#f-client_search"))) el = $("#f-client_search");
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
  }

  // Enter в поле не сохраняет заказ раньше времени, а переводит к следующему полю
  function nextField(root, from) {
    var all = Array.prototype.filter.call(root.querySelectorAll(".modal-body input:not([type=file]):not([type=checkbox]):not([type=radio]):not([readonly]), .modal-body select, .modal-body textarea"), function (el) {
      return visible(el) && !el.disabled;
    });
    var i = all.indexOf(from);
    return i >= 0 ? all[i + 1] || null : null;
  }

  function orderExtras() {
    var root = document.getElementById("order-form");
    if (!root) return;
    root.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest("[data-go]");
      if (b) { e.preventDefault(); goField(b.getAttribute("data-go")); }
    });
    root.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      var el = e.target;
      if (!el || el.tagName !== "INPUT" || el.type === "file" || el.type === "checkbox") return;
      // поиск клиента: Enter выбирает первого найденного
      if (el.id === "f-client_search" || (el.id === "f-client_name" && visible($("#f-client-results")) && $("#f-client-results .cp-item"))) {
        var first = $("#f-client-results .cp-item");
        e.preventDefault();
        if (first) first.click();
        return;
      }
      e.preventDefault();
      var nx = nextField(root, el);
      if (nx) nx.focus();
      else $("#order-save").focus();
    });
    Array.prototype.forEach.call(root.querySelectorAll(".modal-body input"), function (el) {
      if (!el.hasAttribute("enterkeyhint") && el.type !== "file") el.setAttribute("enterkeyhint", "next");
    });
  }

  function orderAfter(root) {
    renumber(root);
    calcVisibility();
    readyLine();
  }

  function watch(id, rules, after) {
    var root = document.getElementById(id);
    if (!root) return;
    var queued = false;
    function later() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(function () { queued = false; update(root, rules); if (after) after(root); });
    }
    root.addEventListener("input", later);
    root.addEventListener("change", later);
    new MutationObserver(later).observe(root, { subtree: true, childList: true, characterData: true });
    // окно открылось — значения уже подставлены
    var modal = root.closest(".modal");
    if (modal) new MutationObserver(later).observe(modal, { attributes: true, attributeFilter: ["class"] });
    later();
  }

  function init() {
    Array.prototype.forEach.call(document.querySelectorAll(".fstep-ico[data-ico]"), function (el) {
      el.innerHTML = U.icon(el.getAttribute("data-ico"), 18);
    });
    Object.keys(RULES).forEach(function (id) { watch(id, RULES[id], id === "order-form" ? orderAfter : null); });
    orderExtras();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})(window.ULA);
