// =====================================================
// ULA FACTORY — память полей: подсказки из того, что уже вводили на этом устройстве.
//
// Нажали на поле — под ним появляется список прежних значений (имя, телефон, Telegram,
// город, адрес, товар, поставщик…). Нажали на строку — поле заполнено. Если выбрали имя,
// пустые соседние поля (телефон, Telegram, город, адрес) заполняются тем, что вводили вместе с этим именем.
// Всё хранится только в браузере этого устройства (localStorage "ula_mem"), на сервер не уходит.
// При выходе из аккаунта память стирается (ULA.memory.clear в app.js).
//
// Поле не запоминается: пароли, коды, суммы и числа, поиск, ссылки, паспорт/документы,
// поля только для чтения и поля с атрибутом data-mem="off".
// Многострочные поля запоминаются, только если они в списке TEXTAREAS или у них есть data-mem="ключ".
// Подключается после app.js.
// =====================================================
(function (U) {
  "use strict";

  var KEY = "ula_mem";
  var PER_FIELD = 8;       // сколько значений помнить на одно поле
  var MAX_FIELDS = 80;     // сколько разных полей помнить
  var MAX_CARDS = 20;      // сколько наборов «имя + телефон + адрес»
  var MAX_LEN = 300;

  // одинаковые по смыслу поля на разных страницах делят одну память
  var GROUPS = {
    name: ["rq-name", "sp-name", "fxc-name", "cd-name", "kyc-name"],
    phone: ["rq-phone", "sp-phone", "fxc-phone", "cd-phone", "cc-phone"],
    tg: ["rq-telegram", "sp-telegram", "cd-telegram", "cc-tg"],
    city: ["cd-city"],
    place: ["cd-place"]
  };
  var CARD = ["name", "phone", "tg", "city", "place"];
  var TEXTAREAS = { "cd-place": 1 };
  var TYPES = { "": 1, text: 1, tel: 1, email: 1 };
  var SKIP_AC = { "new-password": 1, "current-password": 1, "one-time-code": 1 };
  var SKIP_ID = /pass|otp|code|pin|cvv|card|iban|doc|token|secret|captcha|website|search|link|track|url|qty|price|rate|amount|sum|cny|som/i;

  var GROUP_OF = {};
  Object.keys(GROUPS).forEach(function (g) { GROUPS[g].forEach(function (id) { GROUP_OF[id] = g; }); });

  function tr(k, fb) { try { var s = typeof t === "function" ? t(k) : ""; return s && s !== k ? s : fb; } catch (e) { return fb; } }

  // ---------- хранилище ----------
  function load() {
    try { var d = JSON.parse(localStorage.getItem(KEY) || "{}"); return d && typeof d === "object" ? d : {}; }
    catch (e) { return {}; }
  }
  function save(d) { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (e) { /* нет места или приватный режим — не страшно */ } }
  function norm(v) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim(); }
  function same(a, b) { return norm(a).toLowerCase() === norm(b).toLowerCase(); }

  // ---------- какие поля помним ----------
  function keyOf(el) {
    if (!el || !el.tagName) return "";
    var tag = el.tagName;
    if (tag !== "INPUT" && tag !== "TEXTAREA") return "";
    if (el.readOnly || el.disabled || el.hidden) return "";
    var mem = el.getAttribute("data-mem");
    if (mem === "off") return "";
    var id = (el.id || el.name || "").replace(/-\d+$/, "");   // rq-product-0 и rq-product-1 — одно поле
    if (!id) return "";
    if (mem) return "m:" + mem;
    if (GROUP_OF[id]) return "g:" + GROUP_OF[id];
    if (tag === "TEXTAREA") return TEXTAREAS[id] ? "f:" + id : "";
    if (!TYPES[(el.getAttribute("type") || "").toLowerCase()]) return "";
    if (el.hasAttribute("list") || el.getAttribute("role") === "combobox") return "";   // у поля уже свой список
    var im = (el.getAttribute("inputmode") || "").toLowerCase();
    if (im === "decimal" || im === "numeric" || im === "url") return "";
    if (SKIP_AC[(el.getAttribute("autocomplete") || "").toLowerCase()]) return "";
    if (SKIP_ID.test(id)) return "";
    if (el.closest && el.closest(".hp")) return "";                // ловушка для ботов
    return "f:" + id;
  }

  function remember(k, value) {
    var v = norm(value);
    if (!k || v.length < 2 || v.length > MAX_LEN) return;
    var d = load();
    var list = (d[k] || []).filter(function (x) { return !same(x, v); });
    list.unshift(v);
    d[k] = list.slice(0, PER_FIELD);
    // самые давние поля уходят первыми: ключи переставляем в конец
    var order = (d._o || []).filter(function (x) { return x !== k; });
    order.push(k);
    while (order.length > MAX_FIELDS) delete d[order.shift()];
    d._o = order;
    save(d);
  }

  function forget(k, value) {
    var d = load();
    if (!d[k]) return;
    d[k] = d[k].filter(function (x) { return !same(x, value); });
    if (k === "g:name" && d._c) d._c = d._c.filter(function (c) { return !same(c.name, value); });
    save(d);
  }

  // ---------- набор «имя + телефон + адрес» в одной форме ----------
  function scope(el) { return el.closest("form, .modal-sheet, .client-block, section, .card") || document.body; }
  function groupFields(root) {
    var out = {};
    Array.prototype.forEach.call(root.querySelectorAll("input[id], textarea[id]"), function (f) {
      var g = GROUP_OF[f.id];
      if (g && !out[g] && keyOf(f)) out[g] = f;
    });
    return out;
  }
  function rememberCard(el) {
    var fs = groupFields(scope(el));
    if (!fs.name || !norm(fs.name.value)) return;
    var card = {}, n = 0;
    CARD.forEach(function (g) { if (fs[g] && norm(fs[g].value)) { card[g] = norm(fs[g].value).slice(0, MAX_LEN); n++; } });
    if (n < 2) return;
    var d = load();
    var cards = (d._c || []).filter(function (c) { return !same(c.name, card.name); });
    var old = (d._c || []).filter(function (c) { return same(c.name, card.name); })[0] || {};
    CARD.forEach(function (g) { if (!card[g] && old[g]) card[g] = old[g]; });   // не теряем то, чего нет в этой форме
    cards.unshift(card);
    d._c = cards.slice(0, MAX_CARDS);
    save(d);
  }
  function fillFromCard(el, name) {
    var card = (load()._c || []).filter(function (c) { return same(c.name, name); })[0];
    if (!card) return;
    var fs = groupFields(scope(el));
    CARD.forEach(function (g) {
      var f = fs[g];
      if (g !== "name" && f && card[g] && !norm(f.value)) setValue(f, card[g]);
    });
  }

  function setValue(el, v) {
    el.value = v;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // ---------- всплывающий список ----------
  var pop = null, cur = null, items = [], active = -1, hideTimer = 0;

  function ensurePop() {
    if (pop) return pop;
    pop = document.createElement("div");
    pop.className = "mem-pop";
    pop.id = "mem-pop";
    pop.setAttribute("role", "listbox");
    pop.hidden = true;
    // нажатие внутри списка не должно снимать фокус с поля
    pop.addEventListener("mousedown", function (e) { e.preventDefault(); });
    pop.addEventListener("click", function (e) {
      var del = e.target.closest("[data-mem-del]");
      var it = e.target.closest("[data-mem-i]");
      if (del) {
        e.stopPropagation();
        forget(keyOf(cur), items[+del.getAttribute("data-mem-del")]);
        show(cur);
        return;
      }
      if (it) pick(+it.getAttribute("data-mem-i"));
    });
    document.body.appendChild(pop);
    return pop;
  }

  function matches(el) {
    var k = keyOf(el);
    if (!k) return [];
    var list = load()[k] || [];
    var q = norm(el.value).toLowerCase();
    return list.filter(function (v) {
      var lv = v.toLowerCase();
      return lv !== q && (!q || lv.indexOf(q) !== -1);
    });
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; });
  }

  function show(el) {
    items = matches(el);
    if (!items.length) { hide(); return; }
    ensurePop();
    cur = el;
    active = -1;
    // браузер показывает свой список поверх нашего — у этого поля его выключаем
    if (el.getAttribute("autocomplete") !== "off") {
      el.setAttribute("data-mem-ac", el.getAttribute("autocomplete") || "");
      el.setAttribute("autocomplete", "off");
    }
    var delLabel = tr("mem_forget", "Удалить подсказку");
    pop.innerHTML = '<div class="mem-pop-head">' + esc(tr("mem_title", "Вы вводили раньше")) + "</div>" +
      items.map(function (v, i) {
        return '<div class="mem-row"><button type="button" class="mem-item" role="option" id="mem-o' + i + '" data-mem-i="' + i + '">' + esc(v) + "</button>" +
          '<button type="button" class="mem-del" data-mem-del="' + i + '" aria-label="' + esc(delLabel + ": " + v) + '" title="' + esc(delLabel) + '">×</button></div>';
      }).join("");
    el.setAttribute("aria-controls", "mem-pop");
    el.setAttribute("aria-expanded", "true");
    pop.hidden = false;
    place();
  }

  function place() {
    if (!pop || pop.hidden || !cur) return;
    var r = cur.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > window.innerHeight) { hide(); return; }
    var vw = document.documentElement.clientWidth;
    var w = Math.max(r.width, 220);
    var left = Math.max(8, Math.min(r.left, vw - w - 8));
    pop.style.width = Math.min(w, vw - 16) + "px";
    pop.style.left = left + "px";
    // под полем, а если внизу мало места (клавиатура на телефоне) — над ним
    var h = pop.offsetHeight, below = window.innerHeight - r.bottom;
    pop.style.top = (below < h + 12 && r.top > h + 12 ? r.top - h - 4 : r.bottom + 4) + "px";
  }

  function hide() {
    if (cur) {
      cur.removeAttribute("aria-expanded");
      cur.removeAttribute("aria-activedescendant");
      if (cur.hasAttribute("data-mem-ac")) {
        var ac = cur.getAttribute("data-mem-ac");
        if (ac) cur.setAttribute("autocomplete", ac); else cur.removeAttribute("autocomplete");
        cur.removeAttribute("data-mem-ac");
      }
    }
    if (pop) pop.hidden = true;
    cur = null; items = []; active = -1;
  }

  function pick(i) {
    var el = cur, v = items[i];
    if (!el || v == null) return;
    var k = keyOf(el);
    hide();
    setValue(el, v);
    remember(k, v);   // выбранное поднимаем наверх
    if (k === "g:name") fillFromCard(el, v);
    el.focus();
  }

  function highlight(n) {
    var opts = pop.querySelectorAll(".mem-item");
    if (!opts.length) return;
    active = (n + opts.length) % opts.length;
    Array.prototype.forEach.call(opts, function (o, i) { o.classList.toggle("on", i === active); o.setAttribute("aria-selected", i === active ? "true" : "false"); });
    cur.setAttribute("aria-activedescendant", "mem-o" + active);
    opts[active].scrollIntoView({ block: "nearest" });
  }

  // ---------- события (делегирование: поля рисуются на лету) ----------
  document.addEventListener("focusin", function (e) {
    clearTimeout(hideTimer);
    if (keyOf(e.target)) show(e.target); else if (cur && e.target !== cur) hide();
  });
  document.addEventListener("click", function (e) {
    if (e.target === cur) return;
    if (keyOf(e.target) && document.activeElement === e.target && (!pop || pop.hidden)) show(e.target);
  });
  document.addEventListener("input", function (e) {
    if (e.isTrusted && keyOf(e.target) && document.activeElement === e.target) show(e.target);
  });
  document.addEventListener("focusout", function (e) {
    if (e.target === cur) hideTimer = setTimeout(hide, 150);
  });
  document.addEventListener("change", function (e) {
    var el = e.target, k = keyOf(el);
    if (!k) return;
    remember(k, el.value);
    if (GROUP_OF[el.id]) rememberCard(el);
  });
  document.addEventListener("keydown", function (e) {
    if (!cur || e.target !== cur || !pop || pop.hidden) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      highlight(active + (e.key === "ArrowDown" ? 1 : -1));
    } else if (e.key === "Enter" && active >= 0) {
      e.preventDefault();
      e.stopImmediatePropagation();   // не переходим на следующее поле и не отправляем форму
      pick(active);
    } else if (e.key === "Escape") {
      e.stopPropagation();            // закрываем только подсказки, а не окно
      hide();
    }
  }, true);
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);

  U.memory = {
    clear: function () { hide(); try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
    _keyOf: keyOf
  };
})(window.ULA = window.ULA || {});
