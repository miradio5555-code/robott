// =====================================================
// ULA FACTORY — главная страница: новости платформы и курс ULA на сегодня.
//
// На вкладке «Главная» байер видит:
//   • новости, которые опубликовал админ (за последние 30 дней). «Понятно» прячет новость у этого человека;
//   • карточку «Курс юаня» (только тем, кому обмен нужен — её рисует exchange.js).
// Админ видит те же новости с кнопкой «Удалить» и форму «Опубликовать новость»;
// новость можно сразу разослать в Telegram всем байерам, у которых подключён бот.
// Файл 86: новость можно отправить только байерам с меткой (метки ставятся в карточке байера) и отметить
// «Важное». «Понятно» записывается в базу — админ видит у каждой новости «Прочитали N из M» и список, кто нет.
// Вынесено из app.js. Общие помощники — из window.ULA.core. Подключается после exchange.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast, state = c.state;

  var DAYS = 30;
  var bd = { news: [], rate: "", busy: false, stats: {}, tags: [], readers: {}, open: {} };

  function isAdmin() { return !!(state.me && state.me.role === "admin"); }
  function seenKey() { return "ula_news_seen_" + ((state.me && state.me.id) || ""); }
  function seen() { try { return JSON.parse(localStorage.getItem(seenKey()) || "[]"); } catch (e) { return []; } }
  function markSeen(id) {
    var list = seen();
    if (list.indexOf(id) === -1) list.push(id);
    try { localStorage.setItem(seenKey(), JSON.stringify(list.slice(-50))); } catch (e) { /* ignore */ }
  }

  async function load() {
    if (!state.me || !c.db()) return;
    var since = new Date(Date.now() - DAYS * 86400000).toISOString();
    var q = function (cols) {
      return c.db().from("platform_news").select(cols).gte("created_at", since).order("created_at", { ascending: false }).limit(20);
    };
    var res = await q("id, body, created_at, audience_tag, important");
    if (res.error) res = await q("id, body, created_at");   // файл 86 ещё не запущен
    bd.news = res.error ? [] : (res.data || []);
    if (isAdmin()) await loadAdmin();
    try { bd.rate = await U.exchange.homeRate(); } catch (e) { bd.rate = ""; }
    render();
  }

  // Админ: сколько прочитали каждую новость и какие метки есть у байеров (файл 86; без него — пусто)
  async function loadAdmin() {
    bd.stats = {};
    var st = await c.db().rpc("admin_news_stats");
    if (!st.error) (st.data || []).forEach(function (x) { bd.stats[x.news_id] = x; });
    var tg = await c.db().rpc("admin_buyer_tags");
    bd.tags = tg.error ? [] : (tg.data || []);
  }

  async function toggleReaders(id) {
    if (bd.open[id]) { bd.open[id] = false; render(); return; }
    bd.open[id] = true;
    if (!bd.readers[id]) {
      var r = await c.db().rpc("admin_news_readers", { p_id: id });
      bd.readers[id] = r.error ? [] : (r.data || []);
    }
    render();
  }

  function readersHtml(id) {
    var list = bd.readers[id];
    if (!bd.open[id] || !list) return "";
    if (!list.length) return '<p class="fine-print">' + esc(t("board_news_nobody")) + "</p>";
    return '<ul class="bd-readers">' + list.map(function (r) {
      return "<li" + (r.read_at ? "" : ' class="no"') + "><span>" + esc(r.ws_name || r.owner_name || "—") + "</span>" +
        '<span class="muted">' + esc(r.read_at ? c.fmtDate(r.read_at) : t("board_news_unread")) + "</span></li>";
    }).join("") + "</ul>";
  }

  function adminMetaHtml(n) {
    var st = bd.stats[n.id];
    var who = n.audience_tag ? t("board_news_for_tag", { tag: n.audience_tag }) : t("board_news_for_all");
    return '<p class="bd-meta">' + esc(who) +
      (st ? ' · <button type="button" class="link-btn" data-board="readers" data-id="' + n.id + '" aria-expanded="' + (bd.open[n.id] ? "true" : "false") + '">' +
        esc(t("board_news_reads", { n: st.reads, m: st.audience })) + "</button>" : "") +
      "</p>" + readersHtml(n.id);
  }

  // Ссылка для приглашения друга-байера: в ней записан кабинет того, кто пригласил
  function inviteUrl() {
    return location.origin + location.pathname + "?ref=w" + String(state.myWs.id).replace(/-/g, "") + "#/join";
  }
  function inviteHtml() {
    return '<div class="bd-card bd-invite"><span class="bd-ico" aria-hidden="true">' + U.icon("users", 18) + "</span>" +
      '<div class="bd-main"><h3>' + esc(t("ref_inv_t")) + '</h3><p class="bd-text">' + esc(t("ref_inv_b")) + "</p>" +
      '<div class="bd-actions"><button type="button" class="btn btn-sm" data-board="refcopy">' + esc(t("ref_inv_copy")) + "</button>" +
      '<a class="btn btn-sm btn-ghost" target="_blank" rel="noopener" href="https://wa.me/?text=' + encodeURIComponent(t("ref_inv_wa_text", { url: inviteUrl() })) + '">' + esc(t("ref_inv_wa")) + "</a></div></div></div>";
  }

  // Положить карточку на её место на главной (пустое место прячем)
  function fill(box, html) {
    box.classList.toggle("hidden", !html);
    box.innerHTML = html;
  }

  function render() {
    var box = $("#home-news"), rateBox = $("#home-rate"), invBox = $("#home-invite");
    if (!box) return;
    var admin = isAdmin(), mine = seen();
    var list = bd.news.filter(function (n) { return admin || mine.indexOf(n.id) === -1; });
    var html = list.map(function (n) {
      return '<div class="bd-card bd-news' + (n.important ? " bd-important" : "") + '"><span class="bd-ico" aria-hidden="true">' + U.icon("bell", 18) + "</span>" +
        '<div class="bd-main"><h3>' + esc(t(n.important ? "board_news_important" : "board_news_title")) + " <span>" + esc(c.fmtDate(n.created_at)) + "</span></h3>" +
        '<p class="bd-text">' + esc(n.body) + "</p>" +
        (admin ? adminMetaHtml(n) : "") +
        (admin ? '<button type="button" class="btn btn-ghost btn-sm" data-board="del" data-id="' + n.id + '">' + esc(t("board_news_del")) + "</button>"
               : '<button type="button" class="btn btn-sm" data-board="ok" data-id="' + n.id + '">' + esc(t("board_news_ok")) + "</button>") +
        "</div></div>";
    }).join("");
    var adminBox = admin ? $("#b-news") : null;
    if (admin) {
      // у администратора новости — в разделе «Байеры»: сверху форма, ниже опубликованные и кто прочитал
      html = '<div class="bd-post bd-post-on">' +
        '<textarea id="bd-text" rows="3" maxlength="1000" placeholder="' + esc(t("board_news_ph")) + '"></textarea>' +
        (bd.tags.length ? '<label class="field bd-aud"><span>' + esc(t("board_news_aud")) + '</span><select id="bd-aud"><option value="">' + esc(t("board_news_for_all")) + "</option>" +
          bd.tags.map(function (tg) { return '<option value="' + esc(tg) + '">#' + esc(tg) + "</option>"; }).join("") + "</select></label>" : "") +
        '<label class="check-line"><input id="bd-imp" type="checkbox"> <span>' + esc(t("board_news_imp")) + "</span></label>" +
        '<label class="check-line"><input id="bd-tg" type="checkbox" checked> <span>' + esc(t("board_news_tg")) + "</span></label>" +
        '<button type="button" class="btn btn-primary" data-board="post">' + esc(t("board_news_post")) + "</button></div>" +
        (html ? '<h3 class="b-sub">' + esc(t("b_news_list")) + "</h3>" + html : '<p class="muted">' + esc(t("b_news_empty")) + "</p>");
    }
    var keep = $("#bd-text") ? $("#bd-text").value : "";
    var keepAud = $("#bd-aud") ? $("#bd-aud").value : "", keepImp = $("#bd-imp") ? $("#bd-imp").checked : false;
    var rcOpen = !!rateBox.querySelector(".rc-more[open]");
    var cny = $("#rc-cny") ? $("#rc-cny").value : "";
    if (adminBox) { adminBox.innerHTML = html; fill(box, ""); } else fill(box, html);
    fill(rateBox, bd.rate);
    // «Пригласите друга» — только опытному байеру (10+ заказов): новичку главная нужна для работы, а не для рекламы
    var seasoned = (state.orders || []).length >= 10;
    fill(invBox, !admin && seasoned && state.myWs && state.myWs.id && state.myRole !== "staff" ? inviteHtml() : "");
    if ($("#bd-text")) $("#bd-text").value = keep;
    if ($("#bd-aud")) $("#bd-aud").value = keepAud;
    if ($("#bd-imp")) $("#bd-imp").checked = keepImp;
    if (rcOpen && rateBox.querySelector(".rc-more")) rateBox.querySelector(".rc-more").open = true;
    if (cny && $("#rc-cny")) { $("#rc-cny").value = cny; U.exchange.homeCalc(); }
  }

  // Опубликовать новость (админ); tg — разослать байерам в Telegram; tag — только байерам с меткой; important — «Важное».
  // Возвращает true, если новость сохранена.
  async function publish(body, tg, tag, important) {
    var args = { p_body: body };
    if (tag || important) { args.p_tag = tag || null; args.p_important = !!important; }   // без них работает и до файла 86
    var res = await c.db().rpc("admin_post_news", args);
    if (res.error) { toast(t("board_news_err"), "error"); return false; }
    if (tg && res.data) {
      try {
        var r = await c.db().functions.invoke("telegram-notify", { body: { action: "news_broadcast", news_id: res.data } });
        if (r.data && r.data.ok && r.data.sent) toast(t("board_news_sent_tg", { n: r.data.sent }), "ok");
      } catch (e) { /* Telegram не обязателен: новость на сайте уже есть */ }
    }
    await load();
    return true;
  }

  async function post() {
    var ta = $("#bd-text"), body = ta.value.trim();
    if (!body || bd.busy) return;
    bd.busy = true;
    var ok = await publish(body, $("#bd-tg") && $("#bd-tg").checked, $("#bd-aud") ? $("#bd-aud").value : "", $("#bd-imp") && $("#bd-imp").checked);
    bd.busy = false;
    if (!ok) return;
    ta.value = "";
    toast(t("board_news_posted"), "ok");
  }

  async function del(id) {
    if (!window.confirm(t("board_news_del_q"))) return;
    var res = await c.db().rpc("admin_delete_news", { p_id: id });
    if (res.error) { toast(t("board_news_err"), "error"); return; }
    await load();
  }

  function bind() {
    var box = $("#tab-home");
    var nb = $("#b-news-box");
    if (nb) nb.addEventListener("click", onClick);
    box.addEventListener("input", function (e) { if (e.target.id === "rc-cny") U.exchange.homeCalc(); });
    box.addEventListener("click", function (e) {
      if (U.exchange.homeClick(e)) return;   // карточка курса: график 7/30 дней, «Обменять»
      onClick(e);
    });
  }
  function onClick(e) {
    {
      var b = e.target.closest("[data-board]");
      if (!b) return;
      var a = b.getAttribute("data-board"), id = Number(b.getAttribute("data-id"));
      if (a === "ok") {
        markSeen(id); render();
        c.db().rpc("news_mark_read", { p_id: id }).then(function () { /* до файла 86 функции нет — не страшно */ });
      }
      else if (a === "readers") toggleReaders(id);
      else if (a === "post") post();
      else if (a === "del") del(id);
      else if (a === "refcopy") c.copyText(inviteUrl()).then(function (ok) { if (ok) toast(t("ref_inv_copied"), "ok"); });
    }
  }

  U.board = { bind: bind, load: load, refresh: render, publish: publish };
})(window.ULA);
