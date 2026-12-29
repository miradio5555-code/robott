// =====================================================
// ULA FACTORY — задачи команды (файл 68): списки «Мне», «На проверке», «Поставил я», «Все»; карточка задачи
// (чек-лист, действия по статусу, причина, комментарии, история); форма новой задачи и правки.
//
// Какие кнопки показать, подсказывает сама база (task_get → can: edit / work / review / assign_others);
// она же проверяет каждое действие ещё раз. Общие помощники и данные команды — ULA.teamwork (js/teamwork.js).
// Подключается после js/teamwork.js.
// =====================================================
(function (U) {
  "use strict";
  var c = U.core;
  var $ = c.$, esc = c.esc, toast = c.toast;
  var OPEN = ["todo", "in_progress", "blocked", "submitted"];
  var S = { list: [], scope: "mine", cur: null, pending: null, seq: 0, who: "", kind: "", q: "", draft: "", board: false };
  try { S.board = localStorage.getItem("ula_tw_board") === "1"; } catch (e) { /* режим инкогнито */ }

  function W() { return U.teamwork; }
  function db() { return c.db(); }
  function closed(x) { return x.status === "done" || x.status === "cancelled"; }
  function overdue(x) { return !!x.due_at && !closed(x) && x.status !== "submitted" && new Date(x.due_at) < new Date(); }
  function num(x) { return t("tw_task_no", { n: x.number }); }

  function pill(st) { return '<span class="tw-st tw-st-' + st + '">' + esc(t("tw_st_" + st)) + "</span>"; }
  function prio(p) { return p === "normal" ? "" : '<span class="tw-prio tw-prio-' + p + '">' + esc(t("tw_pr_" + p)) + "</span>"; }
  function due(x) {
    if (!x.due_at) return "";
    return '<span class="' + (overdue(x) ? "tw-overdue" : "") + '">' + esc(t(overdue(x) ? "tw_due_over" : "tw_due", { d: c.fmtTime(x.due_at) })) + "</span>";
  }

  // ---------- Список ----------
  // одно нажатие прямо на карточке: следующий шаг моей задачи или «Принять» для проверяющего; остальное — в окне задачи.
  // Право на шаг ещё раз проверяет база.
  function step(x, scope) {
    if (scope === "review") return x.status === "submitted" ? ["@approve", "tw_act_approve"] : null;
    if (x.assignee_id !== W().meId()) return null;
    if (x.status === "todo") return ["in_progress", "tw_act_start"];
    if (x.status === "blocked") return ["in_progress", "tw_act_resume"];
    if (x.status === "in_progress" && x.items_done >= x.items_total) return x.reviewer_id ? ["submitted", "tw_act_submit"] : ["done", "tw_act_done"];
    return null;
  }
  function dueChip(x) {
    if (!x.due_at) return "";
    return '<span class="tw-duec' + (overdue(x) ? " late" : "") + '">' + U.icon("clock", 14) + esc(overdue(x) ? t("tw_due_over", { d: c.fmtTime(x.due_at) }) : c.fmtTime(x.due_at)) + "</span>";
  }
  function card(x, scope) {
    var go = typeof scope === "string" ? step(x, scope) : null, who = x.assignee_id ? W().nameOf(x.assignee_id) : t("tw_unassigned");
    var pct = x.items_total ? Math.round(100 * x.items_done / x.items_total) : 0;
    return '<article class="tw-task' + (overdue(x) ? " is-overdue" : "") + (closed(x) ? " is-closed" : "") + '" data-task="' + esc(x.id) + '">' +
      '<div class="tw-task-top"><span class="tw-num">' + esc(num(x)) + "</span>" + pill(x.status) + prio(x.priority) +
        (x.order_number ? '<span class="tw-tag">' + esc(x.order_number) + "</span>" : "") + "</div>" +
      '<button type="button" class="tw-task-title">' + esc(x.title) + "</button>" +
      (x.items_total ? '<div class="tw-prog"><span class="tw-bar"><i style="width:' + pct + '%"></i></span><span>' + esc(t("tw_items_n", { a: x.items_done, b: x.items_total })) + "</span></div>" : "") +
      '<div class="tw-task-foot"><span class="tw-who">' + W().ava(x.assignee_id, 26) + "<span>" + esc(who) + "</span></span>" + dueChip(x) +
        (x.comments ? '<span class="tw-duec" title="' + esc(t("tw_comments_n", { n: x.comments })) + '">' + U.icon("message", 14) + '<span class="sr-only">' + esc(t("tw_comments_n", { n: "" })) + "</span>" + esc(x.comments) + "</span>" : "") +
        (go ? '<button type="button" class="tw-go" data-tw-go="' + go[0] + '" data-id="' + esc(x.id) + '">' + esc(t(go[1])) + "</button>" : "") + "</div></article>";
  }

  var EMPTY = { mine: "tw_empty_mine", review: "tw_empty_review", created: "tw_empty_created", all: "tw_empty_all" };
  // быстрые отборы из «Обзора»: просрочено, препятствие, без исполнителя
  var KINDS = { overdue: ["tw_at_overdue", overdue], blocked: ["tw_at_blocked", function (x) { return x.status === "blocked"; }],
    unassigned: ["tw_at_unassigned", function (x) { return !x.assignee_id && !closed(x); }] };

  // список делится по срокам: сначала просроченное, потом сегодня, ближайшая неделя и остальное
  function groups(list) {
    var end = new Date(); end.setHours(23, 59, 59, 999);
    var week = new Date(end.getTime() + 7 * 864e5), g = { late: [], today: [], week: [], later: [], none: [] };
    list.forEach(function (x) {
      var d = x.due_at && new Date(x.due_at);
      g[!d ? "none" : overdue(x) ? "late" : d <= end ? "today" : d <= week ? "week" : "later"].push(x);
    });
    return ["late", "today", "week", "later", "none"].filter(function (k) { return g[k].length; }).map(function (k) { return [k, g[k]]; });
  }
  function visible() {
    var q = S.q.trim().toLowerCase(), k = KINDS[S.kind];
    return S.list.filter(function (x) {
      return (!S.who || x.assignee_id === S.who) && (!k || k[1](x)) &&
        (!q || (num(x) + " " + x.title + " " + (x.order_number || "") + " " + (x.assignee_id ? W().nameOf(x.assignee_id) : "")).toLowerCase().indexOf(q) !== -1);
    });
  }
  function listHtml() {
    var list = visible(), open = list.filter(function (x) { return !closed(x); }), done = list.filter(closed);
    var one = function (x) { return card(x, S.scope); };
    var html;
    if (!open.length) html = S.q || S.who || S.kind ? '<div class="state-box"><p>' + esc(t("tw_none_found")) + '</p><button type="button" class="btn btn-sm" data-tw-clear>' + esc(t("tw_show_all")) + "</button></div>" : W().emptyBox(EMPTY[S.scope]);
    else if (S.board && S.scope !== "review") html = '<div class="tw-board">' + OPEN.map(function (st) {
      var col = open.filter(function (x) { return x.status === st; });
      return '<section class="tw-col tw-col-' + st + '"><h3>' + esc(t("tw_st_" + st)) + " <b>" + col.length + "</b></h3>" + (col.length ? col.map(one).join("") : '<p class="tw-col-none">' + esc(t("tw_col_none")) + "</p>") + "</section>";
    }).join("") + "</div>";
    else html = groups(open).map(function (g) {
      return '<section class="tw-group tw-group-' + g[0] + '"><h3>' + esc(t("tw_gr_" + g[0])) + " <b>" + g[1].length + '</b></h3><div class="tw-list">' + g[1].map(one).join("") + "</div></section>";
    }).join("");
    return html + (done.length ? '<details class="tw-closed"><summary>' + esc(t("tw_closed_n", { n: done.length })) + '</summary><div class="tw-list">' + done.map(one).join("") + "</div></details>" : "");
  }

  function draw(el) {
    var w = W(), ae = document.activeElement, keep = ae && el.contains(ae) && ae.id ? ae.id : "";
    var people = S.scope === "all" || S.scope === "created" ? w.active().filter(function (m) { return S.list.some(function (x) { return x.assignee_id === m.user_id && !closed(x); }); }) : [];
    if (S.who && !people.some(function (m) { return m.user_id === S.who; })) S.who = "";
    if (S.scope !== "all") S.kind = "";
    var target = S.who && w.can("tasks.create") ? S.who : w.meId();
    el.innerHTML =
      (S.scope === "review" ? "" : '<form class="tw-quick" data-tw-quick><input id="tw-quick-in" type="text" maxlength="200" autocomplete="off" value="' + esc(S.draft) + '" placeholder="' + esc(target === w.meId() ? t("tw_quick_me") : t("tw_quick_for", { n: w.nameOf(target) })) + '" aria-label="' + esc(t("tw_f_task_title")) + '">' +
        '<button type="submit" class="btn btn-sm">' + esc(t("tw_add")) + '</button><button type="button" class="btn btn-sm btn-primary" id="tw-new-task" data-plus="bn_p_task">' + esc("+ " + t("tw_task_new")) + "</button></form>") +
      (S.list.length ? '<div class="tw-filter"><label class="tw-find">' + U.icon("search", 18) + '<input id="tw-find-in" type="search" value="' + esc(S.q) + '" placeholder="' + esc(t("tw_find")) + '" aria-label="' + esc(t("tw_find")) + '"></label>' +
        (S.scope === "review" ? "" : '<div class="tw-seg" role="group" aria-label="' + esc(t("tw_layout")) + '">' +
          '<button type="button" data-tw-board="0" aria-pressed="' + !S.board + '">' + U.icon("select", 18) + "<span>" + esc(t("tw_as_list")) + "</span></button>" +
          '<button type="button" data-tw-board="1" aria-pressed="' + S.board + '">' + U.icon("board", 18) + "<span>" + esc(t("tw_as_board")) + "</span></button></div>") + "</div>" : "") +
      (people.length > 1 ? '<div class="tw-whos">' + people.map(function (m) {
        var mine = S.list.filter(function (x) { return x.assignee_id === m.user_id && !closed(x); }), late = mine.some(overdue);
        return '<button type="button" class="tw-whob" data-tw-who="' + esc(m.user_id) + '" aria-pressed="' + (S.who === m.user_id) + '">' + w.ava(m.user_id, 28) + "<span>" + esc((m.full_name || t("tw_no_name")).split(" ")[0]) + '</span><b class="' + (late ? "late" : "") + '">' + mine.length + "</b></button>";
      }).join("") + "</div>" : "") +
      (S.kind ? '<div><button type="button" class="tw-kind" data-tw-clear>' + esc(t(KINDS[S.kind][0])) + U.icon("x", 16) + '<span class="sr-only">' + esc(t("tw_show_all")) + "</span></button></div>" : "") +
      '<div id="tw-tlist" class="tw-tlist">' + listHtml() + "</div>";
    if (keep) { var f = document.getElementById(keep); if (f) { f.focus(); if (f.setSelectionRange) { try { f.setSelectionRange(f.value.length, f.value.length); } catch (e) { /* search */ } } } }
  }
  function redraw() { draw($("#tw-body")); }
  function show(kind) { S.kind = KINDS[kind] ? kind : ""; S.who = ""; S.q = ""; }

  async function quickAdd(form) {
    var i = form.querySelector("input"), title = i.value.replace(/\s+/g, " ").trim(), w = W();
    if (!title) { i.focus(); return; }
    var b = form.querySelector('[type="submit"]'); if (b.disabled) return; b.disabled = true;
    var r = await db().rpc("task_create", { p_ws: w.ws().id, p_title: title, p_description: null, p_assignee: S.who && w.can("tasks.create") ? S.who : w.meId(), p_reviewer: null,
      p_due: null, p_priority: "normal", p_department: w.ov().me.department_id || null, p_items: [] });
    b.disabled = false;
    if (r.error) { w.fail(r.error); return; }
    S.draft = ""; i.value = "";
    toast(t("tw_task_created"), "ok");
    w.refreshCounts(); w.rerender();
  }
  async function go(b) {
    var what = b.getAttribute("data-tw-go"), id = b.getAttribute("data-id");
    if (b.disabled) return; b.disabled = true;
    var r = what === "@approve" ? await db().rpc("task_review", { p_id: id, p_approve: true, p_note: null }) : await db().rpc("task_set_status", { p_id: id, p_status: what, p_note: null });
    if (r.error) { b.disabled = false; W().fail(r.error); return; }
    toast(t("tw_saved_status"), "ok");
    W().refreshCounts(); W().rerender();
  }

  async function renderList(scope, el) {
    if (S.scope !== scope) { S.list = []; S.who = ""; S.q = ""; }   // другой список — чужих карточек на экране не оставляем
    S.scope = scope;
    var my = ++S.seq;
    if (!S.list.length && !el.querySelector("#tw-tlist")) el.innerHTML = '<p class="muted">' + esc(t("loading")) + "</p>";
    var r = await db().rpc("task_list", { p_ws: W().ws().id, p_scope: scope });
    if (my !== S.seq) return;   // пока ждали, открыли другой список
    if (r.error) { el.innerHTML = ""; W().fail(r.error); return; }
    S.list = r.data || [];
    if (W().view() === scope) draw(el);
  }

  // ---------- Карточка задачи ----------
  async function openTask(id) {
    S.pending = null;
    $("#tw-task-title").textContent = t("loading");
    $("#tw-task-body").innerHTML = "";
    c.openModal("modal-tw-task");
    await loadTask(id);
  }

  async function loadTask(id) {
    var r = await db().rpc("task_get", { p_id: id });
    if (r.error) { c.closeModal("modal-tw-task"); W().fail(r.error); return; }
    S.cur = r.data;
    drawTask();
  }

  // действия: [что сделать, ключ текста, вид кнопки, нужна ли причина: "need" | "opt" | ""]
  function actions(x) {
    var a = [], can = x.can || {}, st = x.status;
    var itemsOk = x.items_done >= x.items_total;
    if (can.work) {
      if (st === "todo") a.push(["in_progress", "tw_act_start", "primary", ""]);
      if (st === "blocked") a.push(["in_progress", "tw_act_resume", "primary", ""]);
      if (st === "todo" || st === "in_progress") {
        a.push([x.reviewer_id ? "submitted" : "done", x.reviewer_id ? "tw_act_submit" : "tw_act_done", st === "in_progress" ? "primary" : "", "", !itemsOk]);
        a.push(["blocked", "tw_act_block", "", "need"]);
      }
      if (st === "submitted") a.push(["in_progress", "tw_act_withdraw", "", ""]);
    } else if (can.edit && (st === "todo" || st === "in_progress") && !x.reviewer_id) {
      a.push(["done", "tw_act_done", "", "", !itemsOk]);
    }
    if (can.review) {
      a.push(["@approve", "tw_act_approve", "primary", ""]);
      a.push(["@reject", "tw_act_reject", "", "need"]);
    }
    if (can.edit) {
      if (OPEN.indexOf(st) !== -1) { a.push(["@edit", "tw_act_edit", "", ""]); a.push(["cancelled", "tw_act_cancel", "danger", "opt"]); }
      if (st === "cancelled") a.push(["todo", "tw_act_restore", "", ""]);
      if (st === "done") a.push(["in_progress", "tw_act_reopen", "", "need"]);
    }
    return a;
  }

  // путь задачи: новая → в работе → на проверке (если есть проверяющий) → выполнена
  function pathHtml(x) {
    if (x.status === "cancelled") return "";
    var way = ["todo", "in_progress"].concat(x.reviewer_id || x.status === "submitted" ? ["submitted"] : [], ["done"]);
    var at = way.indexOf(x.status === "blocked" ? "in_progress" : x.status);
    return '<ol class="tw-path">' + way.map(function (st, i) {
      var me = i === at, name = me && x.status === "blocked" ? "blocked" : st;
      return '<li class="' + (i < at || x.status === "done" ? "past" : me ? "now" + (name === "blocked" ? " stop" : "") : "") + '"' + (me ? ' aria-current="step"' : "") + "><i></i><span>" + esc(t("tw_st_" + name)) + "</span></li>";
    }).join("") + "</ol>";
  }
  function person(id, none) { return id ? '<span class="tw-who">' + W().ava(id, 26) + "<span>" + esc(W().nameOf(id)) + "</span></span>" : esc(none); }

  function metaRow(label, value) {
    return '<div class="tw-meta-row"><dt>' + esc(label) + "</dt><dd>" + value + "</dd></div>";
  }

  function eventText(e) {
    var who = e.actor || t("tw_no_name");
    switch (e.kind) {
      case "created": return t("tw_ev_created", { who: who });
      case "status": return t("tw_ev_status", { who: who, a: t("tw_st_" + e.from), b: t("tw_st_" + e.to) });
      case "review": return t(e.to === "done" ? "tw_ev_approved" : "tw_ev_rejected", { who: who });
      case "assigned": return t("tw_ev_assigned", { who: who, n: e.to ? W().nameOf(e.to) : t("tw_unassigned") });
      case "reviewer": return t("tw_ev_reviewer", { who: who, n: e.to ? W().nameOf(e.to) : t("tw_nobody") });
      case "handover": return t(e.note === "reviewer" ? "tw_ev_handover_r" : "tw_ev_handover", { a: e.from ? W().nameOf(e.from) : "—", b: e.to ? W().nameOf(e.to) : t("tw_unassigned") });
      case "edited": return t("tw_ev_edited", { who: who });
      case "item": return t("tw_ev_item_" + e.to, { who: who, x: e.note || "" });
    }
    return e.kind;
  }

  function drawTask() {
    var x = S.cur, can = x.can || {};
    var editableItems = (can.work || can.edit) && ["todo", "in_progress", "blocked"].indexOf(x.status) !== -1;
    $("#tw-task-title").textContent = num(x) + " · " + x.title;

    var acts = actions(x).map(function (a) {
      var cls = a[2] === "primary" ? " btn-primary" : a[2] === "danger" ? " btn-danger" : "";
      return '<button type="button" class="btn btn-sm' + cls + '" data-tw-act="' + a[0] + '" data-note="' + a[3] + '"' + (a[4] ? " disabled" : "") + ">" + esc(t(a[1])) + "</button>";
    }).join("");
    var blockedByItems = actions(x).some(function (a) { return a[4]; });

    var items = (x.items || []).map(function (i) {
      return '<li class="tw-item' + (i.done ? " done" : "") + '"><label class="check"><input type="checkbox" data-tw-item="' + esc(i.id) + '"' +
        (i.done ? " checked" : "") + (editableItems ? "" : " disabled") + "><span>" + esc(i.text) + "</span></label>" +
        (can.edit && editableItems ? '<button type="button" class="icon-btn" data-tw-item-del="' + esc(i.id) + '" aria-label="' + esc(t("tw_delete")) + '">×</button>' : "") + "</li>";
    }).join("");

    var comments = (x.comment_list || []).map(function (m) {
      return '<div class="tw-comment' + (m.author_id === W().meId() ? " mine" : "") + '"><div class="muted">' + esc(m.author || t("tw_no_name")) + " · " + esc(c.fmtTime(m.at)) + "</div>" +
        '<div class="tw-comment-body">' + esc(m.body) + "</div></div>";
    }).join("");

    var events = (x.events || []).slice().reverse().map(function (e) {
      return '<li><span class="muted">' + esc(c.fmtTime(e.at)) + "</span> " + esc(eventText(e)) +
        (e.note && e.kind !== "item" && e.kind !== "handover" && e.kind !== "edited" ? ' <span class="tw-note">«' + esc(e.note) + "»</span>" : "") + "</li>";
    }).join("");

    $("#tw-task-body").innerHTML =
      pathHtml(x) + (x.status === "cancelled" || prio(x.priority) ? '<div class="tw-task-top">' + (x.status === "cancelled" ? pill(x.status) : "") + prio(x.priority) + "</div>" : "") +
      '<dl class="tw-meta">' +
        metaRow(t("tw_f_assignee"), person(x.assignee_id, t("tw_unassigned"))) +
        metaRow(t("tw_f_reviewer"), person(x.reviewer_id, t("tw_no_review"))) +
        (x.due_at ? metaRow(t("tw_f_due"), '<span class="' + (overdue(x) ? "tw-overdue" : "") + '">' + esc(c.fmtTime(x.due_at)) + "</span>") : "") +
        (x.department_id ? metaRow(t("tw_f_dept"), esc(W().deptName(x.department_id))) : "") +
        metaRow(t("tw_f_author"), esc(W().nameOf(x.created_by) + " · " + c.fmtTime(x.created_at))) +
        (x.order_id ? metaRow(t("to_f_order"), '<button type="button" class="link-btn" data-tw-order="' + esc(x.order_id) + '">' + esc(x.order_number || "—") + "</button>") : "") +
      "</dl>" +
      (x.description ? '<p class="tw-desc">' + esc(x.description) + "</p>" : "") +
      ((x.items || []).length || editableItems ?
        '<h3 class="b-sub">' + esc(t("tw_checklist")) + (x.items_total ? " " + esc(t("tw_items_n", { a: x.items_done, b: x.items_total })) : "") + "</h3>" +
        (x.items_total ? '<div class="tw-bar big"><i style="width:' + Math.round(100 * x.items_done / x.items_total) + '%"></i></div>' : "") +
        '<ul class="tw-items">' + items + "</ul>" +
        (editableItems && (can.edit || can.work) ? '<div class="tw-add-row"><input id="tw-item-new" type="text" maxlength="300" placeholder="' + esc(t("tw_item_add")) + '" aria-label="' + esc(t("tw_item_add")) + '" data-skip-autofocus><button type="button" class="btn btn-sm" data-tw-item-add>' + esc(t("tw_add")) + "</button></div>" : "") : "") +
      '<h3 class="b-sub">' + esc(t("tw_comments")) + "</h3>" +
      '<div class="tw-comments">' + (comments || '<p class="muted">' + esc(t("tw_no_comments")) + "</p>") + "</div>" +
      '<div class="tw-add-row tw-comment-new"><textarea id="tw-comment-text" rows="2" maxlength="4000" data-skip-autofocus placeholder="' + esc(t("tw_comment_ph")) + '" aria-label="' + esc(t("tw_comment_ph")) + '"></textarea>' +
        '<button type="button" class="btn btn-sm" data-tw-comment>' + esc(t("tw_send")) + "</button></div>" +
      '<p class="fine-print">' + esc(t("tw_internal_note")) + "</p>" +
      (events ? '<details class="tw-history"><summary>' + esc(t("tw_history")) + '</summary><ul class="tw-events">' + events + "</ul></details>" : "") +
      (acts ? '<div class="tw-dock">' +
      '<div id="tw-reason" class="tw-reason hidden"><label class="field"><span id="tw-reason-label"></span>' +
        '<textarea id="tw-reason-text" rows="2" maxlength="1000"></textarea></label>' +
        '<div class="tw-actions"><button type="button" class="btn btn-sm btn-ghost" data-tw-reason-cancel>' + esc(t("cancel")) + "</button>" +
        '<button type="button" class="btn btn-sm btn-primary" data-tw-reason-ok>' + esc(t("tw_confirm")) + "</button></div></div>" +
        '<div id="tw-acts" class="tw-actions">' + acts + "</div>" + (blockedByItems ? '<p class="field-hint">' + esc(t("tw_items_first")) + "</p>" : "") + "</div>" : "");
  }

  // после действия: свежая карточка, список и значки
  async function after() {
    await loadTask(S.cur.id);
    W().refreshCounts();
    W().rerender();
  }

  async function act(what, note) {
    var x = S.cur, r;
    if (what === "@approve") r = await db().rpc("task_review", { p_id: x.id, p_approve: true, p_note: note || null });
    else if (what === "@reject") r = await db().rpc("task_review", { p_id: x.id, p_approve: false, p_note: note });
    else r = await db().rpc("task_set_status", { p_id: x.id, p_status: what, p_note: note || null });
    if (r.error) { W().fail(r.error); return false; }
    toast(t("tw_saved_status"), "ok");
    await after();
    return true;
  }

  function askReason(what, need) {
    S.pending = { what: what, need: need === "need" };
    $("#tw-reason-label").textContent = t(need === "need" ? "tw_reason" : "tw_reason_opt");
    $("#tw-reason-text").value = "";
    $("#tw-reason").classList.remove("hidden"); $("#tw-acts").classList.add("hidden");
    $("#tw-reason-text").focus();
  }

  // ---------- Форма задачи ----------
  function localInput(iso) {
    if (!iso) return "";
    var d = new Date(iso), p = function (n) { return String(n).padStart(2, "0"); };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  // срок одним нажатием — к концу рабочего дня
  function dueAt(n) { var d = new Date(); d.setDate(d.getDate() + n); d.setHours(18, 0, 0, 0); if (d < new Date()) d.setHours(23, 59, 0, 0); return localInput(d.toISOString()); }

  // preset: { title, assignee } — из быстрой строки или с карточки сотрудника
  function openForm(x, preset) {
    preset = preset || {};
    var w = W(), me = w.meId();
    var others = x ? x.can && x.can.assign_others : w.can("tasks.create");
    var assignees = others ? w.memberOpts([], t("tw_unassigned")) : w.memberOpts([]).filter(function (o) { return o[0] === me; });
    if (x && x.assignee_id && !assignees.some(function (o) { return o[0] === x.assignee_id; })) assignees.push([x.assignee_id, w.nameOf(x.assignee_id)]);
    var prios = ["low", "normal", "high", "urgent"].map(function (p) { return [p, t("tw_pr_" + p)]; });
    w.openForm(t(x ? "tw_task_edit" : "tw_task_new"),
      w.field(t("tw_f_task_title"), '<input name="title" type="text" maxlength="200" required value="' + esc(x ? x.title : preset.title || "") + '">') +
      '<div class="grid-2">' +
        w.field(t("tw_f_assignee"), w.select("assignee", assignees, x ? x.assignee_id : preset.assignee || me)) +
        w.field(t("tw_f_due"), '<input name="due" type="datetime-local" value="' + esc(localInput(x && x.due_at)) + '">') +
      "</div>" +
      '<div class="gl-chips gl-qd tw-qd">' + [["gl_v_today", dueAt(0)], ["gl_qd_tom", dueAt(1)], ["gl_in_week", dueAt(7)], ["gl_no_due", ""]].map(function (q) {
        return '<button type="button" class="gl-qdb" data-tw-qd="' + q[1] + '" aria-pressed="' + ((x && x.due_at ? localInput(x.due_at) : "") === q[1]) + '">' + esc(t(q[0])) + "</button>"; }).join("") + "</div>" +
      '<fieldset class="tw-prios"><legend>' + esc(t("tw_f_priority")) + "</legend>" + prios.map(function (o) {
        return '<label><input type="radio" name="priority" value="' + o[0] + '"' + ((x ? x.priority : "normal") === o[0] ? " checked" : "") + "><span>" + esc(o[1]) + "</span></label>"; }).join("") + "</fieldset>" +
      '<details class="gl-more"' + (x ? " open" : "") + "><summary>" + esc(t("tw_more_fields")) + '</summary><div class="gl-morein">' +
      w.field(t("tw_f_desc"), '<textarea name="desc" rows="3" maxlength="4000">' + esc(x ? x.description || "" : "") + "</textarea>") +
      w.field(t("tw_f_reviewer"), w.select("reviewer", w.memberOpts([], t("tw_no_review")), x ? x.reviewer_id : "")) +
      w.field(t("tw_f_dept"), w.select("dept", w.deptOpts([]), x ? x.department_id : (w.ov().me.department_id || ""))) +
      (x ? "" : w.field(t("tw_checklist"), '<textarea name="items" rows="3" maxlength="6000"></textarea>', t("tw_f_items_hint"))) + "</div></details>" +
      (others ? "" : '<p class="field-hint">' + esc(t("tw_only_self")) + "</p>"),
      async function (get) {
        var title = get("title");
        if (!title) { w.formError(t("tw_e_name")); return false; }
        var assignee = get("assignee") || null, reviewer = get("reviewer") || null;
        if (reviewer && reviewer === assignee) { w.formError(t("tw_e_reviewer")); return false; }
        var dueVal = get("due") ? new Date(get("due")).toISOString() : null;
        var r;
        if (!x) {
          var items = get("items").split(/\n+/).map(function (s) { return s.trim(); }).filter(Boolean);
          r = await db().rpc("task_create", { p_ws: w.ws().id, p_title: title, p_description: get("desc") || null, p_assignee: assignee, p_reviewer: reviewer,
            p_due: dueVal, p_priority: get("priority"), p_department: get("dept") || null, p_items: items });
          if (!w.ok(r)) return false;
          toast(t("tw_task_created"), "ok");
          S.draft = "";
          W().refreshCounts();
          W().rerender();
          return true;
        }
        r = await db().rpc("task_update", { p_id: x.id, p_title: title, p_description: get("desc") || null, p_due: dueVal, p_priority: get("priority"), p_department: get("dept") || null });
        if (!w.ok(r)) return false;
        if (assignee !== (x.assignee_id || null) || reviewer !== (x.reviewer_id || null)) {
          r = await db().rpc("task_assign", { p_id: x.id, p_assignee: assignee, p_reviewer: reviewer });
          if (!w.ok(r)) return false;
        }
        toast(t("s_saved"), "ok");
        await after();
        return true;
      }, x ? "s_save" : "tw_task_create");
  }

  // ---------- События карточки ----------
  function bind() {
    var tab = $("#tab-team");
    tab.addEventListener("submit", function (e) { var f = e.target.closest("[data-tw-quick]"); if (f) { e.preventDefault(); quickAdd(f); } });
    tab.addEventListener("input", function (e) {
      if (e.target.id === "tw-quick-in") S.draft = e.target.value;
      else if (e.target.id === "tw-find-in") { S.q = e.target.value; $("#tw-tlist").innerHTML = listHtml(); }
    });
    tab.addEventListener("click", function (e) {
      var b;
      if ((b = e.target.closest("[data-tw-who]"))) { var u = b.getAttribute("data-tw-who"); S.who = S.who === u ? "" : u; redraw(); }
      else if ((b = e.target.closest("[data-tw-board]"))) { S.board = b.getAttribute("data-tw-board") === "1"; try { localStorage.setItem("ula_tw_board", S.board ? "1" : "0"); } catch (er) { /* */ } redraw(); }
      else if (e.target.closest("[data-tw-clear]")) { show(""); redraw(); }
    });
    var form = $("#tw-form"), paint = function () { var i = form.querySelector('[name="due"]'); if (i) form.querySelectorAll("[data-tw-qd]").forEach(function (q) { q.setAttribute("aria-pressed", String(q.getAttribute("data-tw-qd") === i.value)); }); };
    form.addEventListener("click", function (e) { var q = e.target.closest("[data-tw-qd]"); if (q) { form.querySelector('[name="due"]').value = q.getAttribute("data-tw-qd"); paint(); } });
    form.addEventListener("input", function (e) { if (e.target.name === "due") paint(); });
    $("#modal-tw-task").addEventListener("click", async function (e) {
      var b;
      if ((b = e.target.closest("[data-tw-act]"))) {
        var what = b.getAttribute("data-tw-act"), need = b.getAttribute("data-note");
        if (what === "@edit") return openForm(S.cur);
        if (need) return askReason(what, need);
        b.disabled = true;
        await act(what, null);
        return;
      }
      if (e.target.closest("[data-tw-reason-cancel]")) { S.pending = null; $("#tw-reason").classList.add("hidden"); $("#tw-acts").classList.remove("hidden"); return; }
      if ((b = e.target.closest("[data-tw-reason-ok]"))) {
        var note = $("#tw-reason-text").value.trim();
        if (S.pending.need && note.length < 2) { toast(t("tw_e_note"), "error"); $("#tw-reason-text").focus(); return; }
        b.disabled = true;
        if (!(await act(S.pending.what, note))) b.disabled = false;
        return;
      }
      if ((b = e.target.closest("[data-tw-item-del]"))) {
        var rd = await db().rpc("task_item_delete", { p_item: b.getAttribute("data-tw-item-del") });
        if (rd.error) W().fail(rd.error); else after();
        return;
      }
      if (e.target.closest("[data-tw-item-add]")) {
        var txt = $("#tw-item-new").value.trim();
        if (!txt) return;
        var ra = await db().rpc("task_item_add", { p_task: S.cur.id, p_text: txt });
        if (ra.error) W().fail(ra.error); else after();
        return;
      }
      if ((b = e.target.closest("[data-tw-comment]"))) {
        var body = $("#tw-comment-text").value.trim();
        if (!body) return;
        b.disabled = true;
        var rc = await db().rpc("task_comment_add", { p_task: S.cur.id, p_body: body });
        b.disabled = false;
        if (rc.error) { W().fail(rc.error); return; }
        after();
      }
    });
    $("#modal-tw-task").addEventListener("change", async function (e) {
      var box = e.target.closest("[data-tw-item]");
      if (!box) return;
      box.disabled = true;
      var r = await db().rpc("task_item_toggle", { p_item: box.getAttribute("data-tw-item"), p_done: box.checked });
      if (r.error) { box.checked = !box.checked; box.disabled = false; W().fail(r.error); return; }
      after();
    });
    $("#modal-tw-task").addEventListener("keydown", function (e) {
      if (e.key === "Enter" && e.target.id === "tw-item-new") { e.preventDefault(); $("[data-tw-item-add]").click(); }
    });
  }

  // для «Люди»: все задачи кабинета (нужно право видеть все задачи) и вид карточки
  async function loadAll() {
    var r = await db().rpc("task_list", { p_ws: W().ws().id, p_scope: "all" });
    if (r.error) throw r.error;
    return r.data || [];
  }
  U.teamtasks = { bind: bind, renderList: renderList, openTask: openTask, openForm: openForm,
    draft: function () { return S.draft; }, go: go, show: show, loadAll: loadAll, card: card, closed: closed, overdue: overdue };
})(window.ULA);
