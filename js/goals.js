// =====================================================
// ULA FACTORY — раздел «Мои цели» (файл 72): личные цели 5 лет → год → месяц → неделя со стратегией, доски задач
// как в Trello (основная «Мои задачи» + свои доски со своими списками, ★ отмеченные, недавние, шаблоны, поиск, архив),
// фокус дня (до трёх дел с любой доски), таймер фокуса, итог недели, календарь сроков, ежедневное напоминание через
// календарь телефона (.ics, сервер не нужен). На Главной — карточка «Фокус дня».
//
// Всё личное: строки видит только их владелец (правила доступа в базе, файл 72). Кабинет, заказы и деньги
// раздел не трогает. Без файла 72 в базе раздел показывает понятное сообщение, остальной сайт работает как раньше.
// Минуты в фокусе прибавляет только функция базы my_focus_add() — сайт их не пишет напрямую.
// Удаление карточки, цели или доски можно отменить 8 секунд («Вернуть»); доска сначала уходит в архив.
// «Квадрат» (главная цель → 8 направлений → 64 действия) — в js/goalsquare.js: лежит в тех же досках, списках и задачах.
// На «Сегодня» сверху — игра «Путь к цели» (js/hero.js): её двигают эти же дела.
// Подключается после app.js и goalsquare.js. ULA.goals: open(), home()
// =====================================================
(function (U) {
  "use strict";
  var c = U.core, K = U.boardkit;
  var $ = c.$, esc = c.esc, toast = c.toast, state = c.state;

  var HZ = ["5y", "year", "month", "week"];
  var LEVEL = { "5y": 4, year: 3, month: 2, week: 1 };
  var COLS = ["inbox", "plan", "doing", "done"];
  var COLORS = ["red", "green", "orange", "blue", "purple", "pink", "teal", "gray"];
  var LBL = ["green", "yellow", "orange", "red", "purple", "blue", "teal", "pink"], LBL_MAX = 6;   // цвета меток (файл 79)
  var TPL = [["buy", "red"], ["trip", "orange"], ["goal", "green"], ["kanban", "blue"], ["day", "orange"], ["study", "purple"], ["kaizen", "teal"], ["year", "red"]];
  var FOCUS_MAX = 3, UNDO_MS = 8000;
  var S = { goals: [], tasks: [], boards: [], lists: [], days: {}, doneOld: 0, hist: [], loaded: false, loading: false, missing: false, view: "today", board: null, q: "", compose: null,
    goalFilter: "", calMonth: null, calSel: null, calDir: "", dlg: null, uid: null, bound: false, ext: false,
    auto: false, flt: "", attn: "", more: {}, from: {}, spawn: {} };   // auto — в базе запущен файл 111: повтор задач и отметка «список готового»
  // S.ext — в базе запущен файл 79: у карточек есть метки, начало и свой порядок. Без него доска работает как раньше.

  function db() { return c.db(); }
  var SQ = U.goalSquare({ S: S, esc: esc, toast: toast, db: db, t: function (k, v) { return t(k, v); }, today: today, touch: touch, byPos: byPos, saveRow: saveRow, saveTask: saveTask, deleteTask: deleteTask, deleteBoard: deleteBoard,
    fail: fail, render: function () { render(); }, checkBtn: function (x) { return checkBtn(x); }, dueChip: dueChip, toggleDone: toggleDone, setFocus: setFocus, openTask: openTask });
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function parseYmd(s) { var p = String(s).split("-").map(Number); return new Date(p[0], p[1] - 1, p[2]); }
  function today() { return ymd(new Date()); }
  function addDays(s, n) { var d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); }
  function daysBetween(a, b) { return Math.round((parseYmd(b) - parseYmd(a)) / 86400000); }
  // год пишем, только если он не текущий: «25 июня» / «25 июня 2035 г.»
  function fmtDay(s, short) {
    try { var dt = parseYmd(s), o = { day: "numeric", month: short ? "short" : "long" }; if (dt.getFullYear() !== new Date().getFullYear()) o.year = "numeric"; return dt.toLocaleDateString(c.locale(), o); } catch (e) { return s; }
  }
  function hz(h) { return t("gl_hz_" + h); }
  function areas() { return t("gl_areas").split("|"); }
  function byId(arr, id) { return id ? arr.filter(function (r) { return r.id === id; })[0] || null : null; }
  function goal(id) { return byId(S.goals, id); }
  function task(id) { return byId(S.tasks, id); }
  function brd(id) { return byId(S.boards, id); }
  function lst(id) { return byId(S.lists, id); }
  function boardLists(bid) { return S.lists.filter(function (l) { return l.board_id === bid; }).sort(function (a, b) { return (a.pos || 0) - (b.pos || 0) || String(a.created_at || "").localeCompare(String(b.created_at || "")); }); }
  function boardCards(bid) { return S.tasks.filter(function (x) { return bid === "main" ? !x.board_id : x.board_id === bid; }); }
  function byDue(a, b) { return String(a.due || "9999").localeCompare(String(b.due || "9999")) || String(a.created_at || "").localeCompare(String(b.created_at || "")); }
  // Порядок в списке как в Trello: свой (pos, меньше — выше). У старых карточек pos = 0 — они стоят по сроку, сделанные ниже.
  function byPos(a, b) { return (a.pos || 0) - (b.pos || 0) || (a.col === "done") - (b.col === "done") || byDue(a, b); }
  function inSlot(x, key) { return key.indexOf("l:") === 0 ? x.list_id === key.slice(2) : !x.board_id && x.col === key.slice(2); }
  function nextPos(key) { var m = 0; S.tasks.forEach(function (x) { if (inSlot(x, key)) m = Math.max(m, x.pos || 0); }); return Math.floor(m) + 1; }
  function touch() { try { return window.matchMedia("(hover: none) and (pointer: coarse)").matches; } catch (e) { return false; } }   // телефон: перетаскивания нет
  function lblColor(c) { return LBL.indexOf(c) === -1 ? "gray" : c; }
  function labelsOf(x) { return Array.isArray(x.labels) ? x.labels.filter(function (l) { return l && typeof l === "object"; }).slice(0, LBL_MAX) : []; }
  function focusList(d) { return S.tasks.filter(function (x) { return x.focus_date === d; }).sort(function (a, b) { return (a.focus_order || 0) - (b.focus_order || 0); }); }
  function dayMin(d) { return S.days[d] || 0; }
  function isMissing(e) { var m = String((e && e.message) || ""); return !!e && (e.code === "42P01" || e.code === "PGRST205" || e.code === "PGRST202" || /could not find the (table|function)|does not exist/i.test(m)); }
  function fail(e) {
    var m = String((e && e.message) || "");
    if (isMissing(e)) { S.missing = true; render(); return; }
    if (/focus_full/.test(m)) toast(t("gl_e_focus_full"), "error");
    else if (/bad_parent/.test(m)) toast(t("gl_e_parent"), "error");
    else if (/too_many_/.test(m)) toast(t("gl_e_limit"), "error");
    else if ((e && e.code === "23503") || /foreign key/i.test(m)) toast(t("gl_list_nonempty"), "error");
    else toast(t("gl_e_save"), "error");
  }

  // ---------- загрузка ----------
  async function load() {
    if (!db() || !state.me) return;
    S.loading = true;
    var since = new Date(Date.now() - 90 * 86400000).toISOString(), sinceDay = addDays(today(), -400);
    try {
      var r = await Promise.all([
        db().from("my_goals").select("*").order("created_at", { ascending: true }).limit(500),
        db().from("my_tasks").select("*").or("col.neq.done,done_at.gte." + since).order("created_at", { ascending: true }).limit(3000),
        db().from("my_focus_days").select("day, minutes").gte("day", sinceDay),
        db().from("my_boards").select("*").order("created_at", { ascending: true }).limit(100),
        db().from("my_lists").select("*").order("pos", { ascending: true }).limit(3000),
        db().from("my_tasks").select("id, pos, labels, start_date").limit(1),   // есть ли файл 79
        db().from("my_goals").select("id, metric, target").limit(1),              // есть ли файл 110: цель числом
        db().from("my_tasks").select("id", { count: "exact", head: true }).eq("col", "done")   // сколько дел сделано за всё время — шаги героя
        , db().from("my_tasks").select("id, title, col, goal_id, focus_min, labels, notes, done_at").eq("col", "done").lt("done_at", since).order("done_at", { ascending: false }).limit(1000)   // старые сделанные дела: рост по сферам
        , db().from("my_tasks").select("id, repeat").limit(1), db().from("my_lists").select("id, is_done").limit(1)   // есть ли файл 111
      ]);
      S.ext = !r[5].error; S.num = !r[6].error; S.auto = !r[9].error && !r[10].error;
      var err = r[0].error || r[1].error || r[2].error || r[3].error || r[4].error;
      if (err) { if (isMissing(err)) S.missing = true; else c.handleError(err); }
      else {
        S.missing = false;
        // у квадрата сделанные действия нужны все, а не только за последние 90 дней
        var sq = (r[4].data || []).filter(function (l) { return l.pos > SQ.BASE && l.pos <= SQ.BASE + 8; }).map(function (l) { return l.board_id; }).filter(function (k, i, a) { return a.indexOf(k) === i; });
        if (sq.length) {
          var old = await db().from("my_tasks").select("*").in("board_id", sq).eq("col", "done").limit(3000);
          if (old.error) c.handleError(old.error);
          (old.data || []).forEach(function (x) { if (!byId(r[1].data, x.id)) r[1].data.push(x); });
        }
        S.goals = r[0].data || []; S.tasks = r[1].data || []; S.boards = r[3].data || []; S.lists = r[4].data || []; S.days = {};
        (r[2].data || []).forEach(function (d) { S.days[d.day] = d.minutes; });
        S.hist = r[8].error ? [] : r[8].data || [];
        S.doneOld = Math.max(0, (r[7].error ? 0 : r[7].count || 0) - S.tasks.filter(function (x) { return x.col === "done"; }).length);
        if (S.board && S.board !== "main" && !brd(S.board)) S.board = null;
      }
    } catch (e) { c.handleError(e); }
    S.loading = false; S.loaded = true;
    render();
  }

  // ---------- запись ----------
  async function saveRow(table, key, id, patch, quiet) {
    var q = id ? db().from(table).update(patch).eq("id", id) : db().from(table).insert(patch);
    var res = await q.select().single();
    if (res.error) { fail(res.error); return null; }
    var data = res.data || Object.assign({ id: id }, patch);
    var o = byId(S[key], data.id); if (o) Object.assign(o, data); else S[key].push(data);
    if (!quiet) render();
    return data;
  }
  // ---------- «сделано» и список «Готово» — одно и то же ----------
  function doneList(bid) { return boardLists(bid).filter(K.isDone)[0] || null; }
  // отметили карточку — она сама уходит в «Готово»; сняли отметку — возвращается; положили в «Готово» — отмечается сделанной
  function sync(x, patch) {
    var old = x || {}, bid = "board_id" in patch ? patch.board_id : old.board_id; if (!bid || SQ.is(bid)) return patch;
    var was = old.col === "done", dl = doneList(bid), lid = patch.list_id || old.list_id, moved = !!patch.list_id && patch.list_id !== old.list_id, col = patch.col || old.col || "plan";
    if (!dl) return patch;
    var inDone = K.isDone(lst(lid)), before = !!x && K.isDone(lst(old.list_id));
    function go(l) { patch.list_id = l.id; if (S.ext) patch.pos = nextPos("l:" + l.id); }
    if (moved || !x) { if (inDone) patch.col = "done"; else if (before && was && col === "done") patch.col = "plan"; else if (col === "done" && !was && !inDone) { S.from[old.id] = lid; go(dl); } }
    else if (col === "done" && !was && !inDone) { S.from[old.id] = old.list_id; go(dl); }
    else if (col !== "done" && was && inDone) { var ls = boardLists(bid), b = lst(S.from[old.id]); if (!b || b.board_id !== bid || K.isDone(b)) b = ls.filter(function (l) { return !K.isDone(l); }).pop(); if (b) go(b); }
    return patch;
  }
  // повторяющуюся задачу сделали — следующая уже создана, с новым сроком и чистым чек-листом
  async function spawn(prev, x) {
    var d = K.nextDue(prev.due, prev.repeat, today()), gap = prev.due && prev.start_date ? daysBetween(prev.start_date, prev.due) : null;
    var n = { title: prev.title, col: "plan", due: d, goal_id: prev.goal_id || null, notes: prev.notes || null, checklist: (prev.checklist || []).map(function (i) { return { t: i.t, d: false }; }), repeat: prev.repeat, board_id: prev.board_id || null, list_id: prev.list_id || null };
    if (S.ext) { n.labels = prev.labels || []; n.start_date = gap === null ? null : addDays(d, -gap); n.pos = prev.pos || 0; }
    var res = await db().from("my_tasks").insert(n).select().single(); if (res.error) { fail(res.error); return; }
    S.tasks.push(res.data); S.spawn[x.id] = { id: res.data.id, rep: prev.repeat }; render();
    toast(t("gl_rep_next", { d: fmtDay(d) }));
  }
  // отметку сняли: созданная следом задача не нужна, повтор возвращается
  function unspawn(x, patch) {
    var sp = S.spawn[x.id]; if (!sp) return; delete S.spawn[x.id];
    var n = task(sp.id); if (!n || n.col === "done") return;
    patch.repeat = sp.rep; S.tasks = S.tasks.filter(function (y) { return y !== n; }); dbDelete("my_tasks", n.id, function () { S.tasks.push(n); });
  }
  async function saveTask(id, patch) {
    var x = id ? task(id) : null, prev = x ? Object.assign({}, x) : null, rep = null;
    patch = sync(x, patch);
    if (x && patch.col === "done" && x.col !== "done") { var rp = "repeat" in patch ? patch.repeat : x.repeat; if (rp) { rep = Object.assign({}, prev, patch, { repeat: rp, list_id: K.isDone(lst(prev.list_id)) ? patch.list_id : prev.list_id, pos: prev.pos, due: "due" in patch ? patch.due : prev.due }); patch.repeat = null; } }
    if (x && patch.col && patch.col !== "done" && x.col === "done") unspawn(x, patch);
    if (x) { Object.assign(x, patch); if (patch.col) x.done_at = patch.col === "done" ? x.done_at || new Date().toISOString() : null; render(); }   // время ставит база, здесь — чтобы счёт изменился сразу
    var q = id ? db().from("my_tasks").update(patch).eq("id", id) : db().from("my_tasks").insert(patch);
    var res = await q.select().single();
    if (res.error) { if (x) Object.assign(x, prev); fail(res.error); render(); return null; }
    var data = res.data || Object.assign({ id: id }, patch);
    if (x) Object.assign(x, data); else S.tasks.push(data);
    render();
    if (rep) await spawn(rep, x);
    return data;
  }
  function saveGoal(id, patch) { return saveRow("my_goals", "goals", id, patch); }
  function saveBoard(id, patch, quiet) { return saveRow("my_boards", "boards", id, patch, quiet); }
  function setCol(id, col) { return saveTask(id, { col: col }); }
  function withPos(row, key) { if (S.ext) row.pos = nextPos(key); return row; }
  // новый порядок списка: сразу на экране, потом одним запросом в базу (файл 79); не вышло — перечитываем доску
  async function applyOrder(ids) {
    ids.forEach(function (k, i) { var y = task(k); if (y) y.pos = i + 1; });
    render();
    var r = await db().rpc("my_tasks_order", { p_ids: ids });
    if (r.error) { fail(r.error); load(); }
  }
  // карточку перетащили: в другой список (или колонку) и/или на новое место
  async function dropCard(id, patch, ids) {
    var x = task(id); if (!x) return;
    var moved = Object.keys(patch).length > 0;
    if (!S.ext) { if (moved) saveTask(id, patch); return; }
    var cur = ids.map(task).filter(Boolean).sort(byPos).map(function (y) { return y.id; });
    if (!moved && cur.join() === ids.join()) return;
    var prev = Object.assign({}, x), want = Object.assign({}, patch);
    sync(x, patch);
    if (patch.col && patch.col !== x.col && (x.repeat || S.spawn[id])) { await saveTask(id, patch); return; }   // повтор создаёт следующую задачу
    if (want.list_id) patch.list_id = want.list_id;
    Object.assign(x, patch); if (patch.col) x.done_at = patch.col === "done" ? x.done_at || new Date().toISOString() : null;
    ids.forEach(function (k, i) { var y = task(k); if (y) y.pos = i + 1; });
    render();
    if (moved) {
      var res = await db().from("my_tasks").update(Object.assign({}, patch, { pos: ids.indexOf(id) + 1 })).eq("id", id).select().single();
      if (res.error) { Object.assign(x, prev); fail(res.error); load(); return; }
      if (res.data) Object.assign(x, res.data);
    }
    var r = await db().rpc("my_tasks_order", { p_ids: ids });
    if (r.error) { fail(r.error); load(); }
  }
  function toggleDone(id) { var x = task(id); if (x) return setCol(id, x.col === "done" ? "plan" : "done"); }
  function setFocus(id) {
    var d = today();
    if (focusList(d).filter(function (x) { return x.id !== id; }).length >= FOCUS_MAX) { toast(t("gl_e_focus_full"), "error"); return Promise.resolve(null); }
    var x = task(id), max = 0; focusList(d).forEach(function (y) { max = Math.max(max, y.focus_order || 0); });
    return saveTask(id, { focus_date: d, focus_order: max + 1, col: x && x.col === "inbox" ? "plan" : (x ? x.col : "plan") });
  }

  // ---------- удаление с «Вернуть» ----------
  // Строка сразу пропадает с экрана, а из базы удаляется через 8 секунд. «Вернуть» — и ничего не удаляется.
  var P = null;
  function undoBar() {
    var el = document.getElementById("gl-undo");
    if (!el) {
      el = document.createElement("div"); el.id = "gl-undo"; el.className = "gl-undo hidden"; el.setAttribute("role", "status");
      el.innerHTML = '<span></span><button type="button" class="btn btn-sm"></button>';
      el.querySelector("button").addEventListener("click", undoNow);
      document.body.appendChild(el);
    }
    return el;
  }
  function later(label, run, undo) {
    flush();
    P = { run: run, undo: undo, timer: setTimeout(flush, UNDO_MS) };
    var el = undoBar(); el.querySelector("span").textContent = label; el.querySelector("button").textContent = t("gl_undo"); el.classList.remove("hidden");
  }
  function flush() { if (!P) return; var p = P; P = null; clearTimeout(p.timer); undoBar().classList.add("hidden"); p.run(); }
  function undoNow() { if (!P) return; var p = P; P = null; clearTimeout(p.timer); undoBar().classList.add("hidden"); p.undo(); render(); toast(t("gl_restored")); }
  window.addEventListener("pagehide", flush);
  function dbDelete(table, id, restore) {
    db().from(table).delete().eq("id", id).then(function (r) { if (r.error) { restore(); fail(r.error); render(); } });
  }
  function deleteTask(id) {
    var x = task(id); if (!x) return;
    S.tasks = S.tasks.filter(function (y) { return y !== x; }); render();
    var back = function () { if (!task(x.id)) S.tasks.push(x); };
    later(t("gl_del_item", { name: x.title }), function () { dbDelete("my_tasks", x.id, back); }, back);
  }
  function deleteGoal(id) {
    var g = goal(id); if (!g) return;
    var kids = S.goals.filter(function (k) { return k.parent_id === id; }), ts = S.tasks.filter(function (x) { return x.goal_id === id; }), bs = S.boards.filter(function (b) { return b.goal_id === id; });
    S.goals = S.goals.filter(function (k) { return k !== g; });
    kids.forEach(function (k) { k.parent_id = null; }); ts.forEach(function (x) { x.goal_id = null; }); bs.forEach(function (b) { b.goal_id = null; });
    render();
    var back = function () { if (!goal(g.id)) S.goals.push(g); kids.forEach(function (k) { k.parent_id = g.id; }); ts.forEach(function (x) { x.goal_id = g.id; }); bs.forEach(function (b) { b.goal_id = g.id; }); };
    later(t("gl_del_item", { name: g.title }), function () { dbDelete("my_goals", g.id, back); }, back);
  }
  function deleteBoard(id) {
    var b = brd(id); if (!b) return;
    var ls = S.lists.filter(function (l) { return l.board_id === id; }), ts = S.tasks.filter(function (x) { return x.board_id === id; });
    S.boards = S.boards.filter(function (y) { return y !== b; }); S.lists = S.lists.filter(function (l) { return ls.indexOf(l) === -1; }); S.tasks = S.tasks.filter(function (x) { return ts.indexOf(x) === -1; });
    if (S.board === id) S.board = null;
    render();
    var back = function () { if (!brd(b.id)) { S.boards.push(b); S.lists = S.lists.concat(ls); S.tasks = S.tasks.concat(ts); } };
    later(t("gl_del_item", { name: b.title }), function () { dbDelete("my_boards", b.id, back); }, back);
  }

  // ---------- доски ----------
  // карточки пачкой: из вставленного текста или из шаблона
  async function addCards(rows) {
    if (!rows.length) return 0;
    var res = await db().from("my_tasks").insert(rows).select();
    if (res.error) { fail(res.error); return 0; }
    if (Array.isArray(res.data)) S.tasks = S.tasks.concat(res.data); else await load();
    return rows.length;
  }
  function cardRow(k, at) {
    var x = { title: k.title, col: k.done ? "done" : at.col || "plan", due: k.due || null, checklist: k.checklist || [], goal_id: at.goal || null, board_id: at.board || null, list_id: at.list || null };
    if (S.ext) { x.labels = k.labels || []; x.pos = at.pos; }
    if (S.auto) x.repeat = k.done ? null : k.repeat || null;
    return x;
  }
  function parseOpts(bid) { return { today: today(), repeat: S.auto, urgent: t("gl_urgent"), labels: boardLabels(bid).filter(function (l) { return l.n; }) }; }
  async function createBoard(row, tpl, plan) {
    var b = await saveBoard(null, Object.assign({ viewed_at: new Date().toISOString() }, row), true);
    if (!b) return null;
    var names = t(tpl ? "gl_tpl_" + tpl + "_lists" : "gl_tpl_empty_lists").split("|").filter(Boolean).slice(0, 30).map(function (n) { return n.trim().slice(0, 100); }), put = names.map(function () { return []; });
    if (plan && plan.heads) {   // в плане есть заголовки — они и становятся списками
      var first = names[0], last = names[names.length - 1]; names = []; put = [];
      plan.lists.forEach(function (l) { names.push(l.title || first); put.push(l.cards); });
      if (!names.some(function (n) { return K.isDone({ title: n }); })) { names.push(last); put.push([]); }
    } else if (plan && plan.cards) put[0] = plan.lists[0].cards;
    else if (tpl) t("gl_tpl_" + tpl + "_cards").split("|").forEach(function (cs, i) { if (put[i]) put[i] = cs.split(";").map(function (x) { return x.trim(); }).filter(Boolean).map(function (x) { return { title: x }; }); });
    var res = await db().from("my_lists").insert(names.map(function (n, i) { return { board_id: b.id, title: n, pos: i + 1 }; })).select();
    if (res.error) fail(res.error);
    else {
      if (Array.isArray(res.data) && res.data.length) S.lists = S.lists.concat(res.data); else await load();
      var ls = boardLists(b.id), rows = [], dl = doneList(b.id);
      put.forEach(function (cs, i) { cs.forEach(function (k, n) { var l = k.done && dl ? dl : ls[i], dn = K.isDone(l); if (l) rows.push(cardRow(dn ? Object.assign({}, k, { done: true }) : k, { board: b.id, list: l.id, goal: b.goal_id, pos: n + 1 })); }); });
      await addCards(rows);
    }
    openBoard(b.id);
    return b;
  }
  function openBoard(id) {
    if (SQ.is(id)) { S.board = null; SQ.show(id); return; }
    S.view = "boards"; S.board = id; S.q = ""; S.flt = "";
    var b = brd(id);
    if (b) { b.viewed_at = new Date().toISOString(); db().from("my_boards").update({ viewed_at: b.viewed_at }).eq("id", id).then(function () {}); }
    render(); window.scrollTo(0, 0);
  }
  async function addList(bid, title) {
    var max = 0; boardLists(bid).forEach(function (l) { max = Math.max(max, l.pos || 0); });
    return saveRow("my_lists", "lists", null, { board_id: bid, title: title.slice(0, 100), pos: max + 1 });
  }
  async function moveList(id, dir) {
    var l = lst(id); if (!l) return;
    var ls = boardLists(l.board_id), i = ls.indexOf(l), j = i + dir; if (j < 0 || j >= ls.length) return;
    var o = ls[j], a = l.pos || i + 1, b = o.pos || j + 1; if (a === b) b = a + dir;
    l.pos = b; o.pos = a; render();
    var r = await Promise.all([db().from("my_lists").update({ pos: b }).eq("id", l.id), db().from("my_lists").update({ pos: a }).eq("id", o.id)]);
    if (r[0].error || r[1].error) { fail(r[0].error || r[1].error); load(); }
  }
  async function deleteList(id) {
    var l = lst(id); if (!l) return;
    if (S.tasks.some(function (x) { return x.list_id === id; })) { toast(t("gl_list_nonempty"), "error"); return; }
    var res = await db().from("my_lists").delete().eq("id", id);
    if (res.error) { fail(res.error); return; }
    S.lists = S.lists.filter(function (y) { return y !== l; }); render();
  }

  // ---------- таймер ----------
  var TK = "ula_goals_timer", wake = null, audio = null, RING = 2 * Math.PI * 52;
  var T = (function () { try { var v = JSON.parse(localStorage.getItem(TK)); if (v && v.dur) return v; } catch (e) {} return { dur: 25, left: 1500, running: false, end: 0, taskId: null }; })();
  function saveTimer() { try { localStorage.setItem(TK, JSON.stringify(T)); } catch (e) {} }
  function remaining() { return T.running ? Math.max(0, Math.round((T.end - Date.now()) / 1000)) : T.left; }
  function mmss(s) { return pad(Math.floor(s / 60)) + ":" + pad(s % 60); }
  function ensureAudio() { try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); window.ULA.wakeSound(audio, function () { audio = null; }); } catch (e) { audio = null; } }
  function beep() {
    if (!audio) return;
    try { [0, 0.35, 0.7].forEach(function (s0) { var o = audio.createOscillator(), g = audio.createGain(), s = audio.currentTime + s0; o.frequency.value = 660; o.connect(g); g.connect(audio.destination); g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.25, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.25); o.start(s); o.stop(s + 0.3); }); } catch (e) {}
  }
  function lock(on) {
    if (on && navigator.wakeLock && navigator.wakeLock.request) navigator.wakeLock.request("screen").then(function (l) { wake = l; }).catch(function () {});
    if (!on && wake) { try { wake.release(); } catch (e) {} wake = null; }
  }
  function timerStart() { ensureAudio(); T.end = Date.now() + remaining() * 1000; T.running = true; saveTimer(); lock(true); render(); }
  function timerPause() { T.left = remaining(); T.running = false; saveTimer(); lock(false); render(); }
  async function timerDone(mins, early) {
    var taskId = T.taskId;
    T.running = false; T.left = T.dur * 60; T.end = 0; saveTimer(); lock(false);
    if (!early) beep();
    if (mins < 1) { toast(t("gl_t_short")); render(); return; }
    var d = today();
    var res = await db().rpc("my_focus_add", { p_task: taskId || null, p_minutes: Math.min(mins, 240), p_day: d });
    if (res.error) { fail(res.error); render(); return; }
    S.days[d] = (res.data && res.data.day_minutes) || (dayMin(d) + mins);
    var x = taskId && task(taskId); if (x && res.data && res.data.task_minutes != null) x.focus_min = res.data.task_minutes;
    toast(t(early ? "gl_t_credited" : "gl_t_done", { n: mins }));
    render();
  }
  setInterval(function () {
    if (!T.running) return;
    var r = remaining();
    if (r <= 0) { timerDone(T.dur, false); return; }
    var el = document.getElementById("gl-clock"); if (el) el.textContent = mmss(r);
    var f = document.getElementById("gl-ring"); if (f) f.setAttribute("stroke-dashoffset", (RING * (r / (T.dur * 60))).toFixed(1));
  }, 1000);

  // ---------- кусочки разметки ----------
  var CHECK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  function chain(goalId) {
    var out = [], g = goal(goalId), guard = 0;
    while (g && guard++ < 6) { out.push(g); g = goal(g.parent_id); }
    if (!out.length) return "";
    return '<span class="gl-chain" title="' + esc(out.map(function (x) { return hz(x.horizon) + ": " + x.title; }).join(" → ")) + '"><span><b>' + esc(hz(out[0].horizon)) + "</b> " + esc(out[0].title) + "</span></span>";
  }
  function way(x) { return SQ.trail(x) || chain(x.goal_id); }
  // срок карточки; с началом (файл 79) — «1 сент. — 25 июня», как в Trello
  function dueChip(x) {
    var d = today(), st = x.start_date;
    if (!x.due) return st ? '<span class="gl-chip">' + esc(t("gl_since", { d: fmtDay(st) })) + "</span>" : "";
    var pre = st && st !== x.due ? esc(fmtDay(st, true)) + " — " : "";
    if (x.col === "done") return '<span class="gl-chip ok">' + pre + esc(fmtDay(x.due, !!pre)) + "</span>";
    if (x.due < d) return '<span class="gl-chip late">' + esc(t("gl_late")) + " · " + pre + esc(fmtDay(x.due, !!pre)) + "</span>";
    if (x.due === d) return '<span class="gl-chip now">' + pre + esc(t("gl_today_chip")) + "</span>";
    if (x.due === addDays(d, 1)) return '<span class="gl-chip">' + pre + esc(t("gl_tomorrow")) + "</span>";
    return '<span class="gl-chip">' + pre + esc(fmtDay(x.due, !!pre)) + "</span>";
  }
  function goalChip(x) { var g = goal(x.goal_id); return g ? '<span class="gl-chip goal">' + esc(g.title) + "</span>" : ""; }
  function boardChip(x) { var b = x.board_id && brd(x.board_id); return b ? '<span class="gl-chip brd"><i class="gl-sw gl-c-' + esc(b.color) + '"></i>' + esc(b.title) + "</span>" : ""; }
  function scale(h) { var lv = LEVEL[h] || 0; return '<span class="gl-scale" aria-hidden="true">' + [1, 2, 3, 4].map(function (i) { return '<i class="' + (i <= lv ? "on" : "") + '"></i>'; }).join("") + "</span>"; }
  function checkBtn(x, sm) { return '<button type="button" class="gl-check' + (sm ? " sm" : "") + (x.col === "done" ? " on" : "") + '" data-gl="done" data-id="' + x.id + '" aria-label="' + esc(t("gl_mark_done")) + '" aria-pressed="' + (x.col === "done") + '">' + (x.col === "done" ? CHECK : "") + "</button>"; }
  function row(x, withFocus, inGoal) {
    var d = today();
    return "<li>" + checkBtn(x) + '<div class="gl-row-main"><button type="button" class="gl-t" data-gl="edit-task" data-id="' + x.id + '">' + esc(x.title) + '</button><div class="gl-chips">' + dueChip(x) + (SQ.is(x.board_id) ? SQ.chip(x) : boardChip(x)) + (inGoal ? "" : goalChip(x)) + "</div></div>" +
      (withFocus && x.focus_date !== d && x.col !== "done" ? '<button type="button" class="gl-ibtn" data-gl="focus" data-id="' + x.id + '" title="' + esc(t("gl_to_focus")) + '" aria-label="' + esc(t("gl_to_focus")) + '">★</button>' : "<span></span>") + "</li>";
  }
  function listBlock(title, arr, empty) {
    return '<div class="gl-panel"><div class="gl-ph"><h3>' + esc(title) + '</h3><span class="gl-meta">' + arr.length + "</span></div>" +
      (arr.length ? '<ul class="gl-list">' + arr.slice(0, 12).map(function (x) { return row(x, true); }).join("") + "</ul>" + (arr.length > 12 ? '<span class="gl-meta">' + esc(t("gl_more", { n: arr.length - 12 })) + "</span>" : "") : '<p class="gl-empty">' + esc(empty) + "</p>") + "</div>";
  }
  function goalOptions(sel, minLevel, exclude) {
    return HZ.filter(function (h) { return LEVEL[h] >= (minLevel || 0); }).map(function (h) {
      var gs = S.goals.filter(function (g) { return g.horizon === h && (g.status !== "done" || g.id === sel) && (!exclude || exclude.indexOf(g.id) === -1); });
      if (!gs.length) return "";
      return '<optgroup label="' + esc(hz(h)) + '">' + gs.map(function (g) { return '<option value="' + g.id + '"' + (g.id === sel ? " selected" : "") + ">" + esc(g.title) + "</option>"; }).join("") + "</optgroup>";
    }).join("");
  }

  // ---------- Сегодня ----------
  function timerHtml() {
    var r = remaining(), total = T.dur * 60, x = T.taskId && task(T.taskId);
    return '<div class="gl-ph"><h2>' + esc(t("gl_timer")) + '</h2><span class="gl-meta">' + esc(t(T.running ? "gl_t_running" : r < total ? "gl_t_paused" : "gl_t_ready")) + "</span></div>" +
      '<div class="gl-timer"><svg viewBox="0 0 120 120" class="gl-ring" aria-hidden="true"><circle cx="60" cy="60" r="52" class="bg"/><circle id="gl-ring" cx="60" cy="60" r="52" class="fg" stroke-dasharray="' + RING.toFixed(1) + '" stroke-dashoffset="' + (RING * (r / total)).toFixed(1) + '"/></svg><div class="gl-clock" id="gl-clock">' + mmss(r) + "</div></div>" +
      '<p class="gl-ttask">' + (x ? esc(t("gl_t_on")) + " <b>" + esc(x.title) + "</b>" : esc(t("gl_t_hint"))) + "</p>" +
      '<div class="gl-presets">' + [25, 50, 90].map(function (m) { return '<button type="button" class="gl-pre' + (T.dur === m ? " on" : "") + '" data-gl="preset" data-m="' + m + '"' + (T.running || r < total ? " disabled" : "") + ">" + esc(t("gl_min", { n: m })) + "</button>"; }).join("") + "</div>" +
      '<div class="gl-presets"><button type="button" class="btn btn-primary" data-gl="timer">' + esc(t(T.running ? "gl_t_pause" : r < total ? "gl_t_resume" : "gl_t_start")) + "</button>" +
      '<button type="button" class="btn" data-gl="timer-finish"' + (r >= total ? " disabled" : "") + ">" + esc(t("gl_t_finish")) + "</button></div>";
  }
  function doneOn(x, s) { return x.done_at && ymd(new Date(x.done_at)) === s; }
  function streak() {
    function active(s) { return dayMin(s) > 0 || S.tasks.some(function (x) { return doneOn(x, s); }); }
    var s = today(), n = 0; if (!active(s)) s = addDays(s, -1);
    while (n < 400 && active(s)) { n++; s = addDays(s, -1); }
    return n;
  }
  // последние 7 дней: минуты фокуса по дням (одна величина — один цвет), сделанное и достигнутые цели
  function weekHtml() {
    var d = today(), days = [];
    for (var i = 6; i >= 0; i--) days.push(addDays(d, -i));
    var mins = days.map(dayMin), max = Math.max(60, Math.max.apply(null, mins)), total = mins.reduce(function (a, b) { return a + b; }, 0);
    var done = S.tasks.filter(function (x) { return x.done_at && ymd(new Date(x.done_at)) >= days[0]; }).length;
    var gd = S.goals.filter(function (g) { return g.done_at && ymd(new Date(g.done_at)) >= days[0]; }).length;
    return '<div class="gl-panel gl-week"><div class="gl-ph"><h3>' + esc(t("gl_week")) + '</h3><span class="gl-meta">' + esc(t("gl_week_meta", { m: total, d: done, g: gd })) + "</span></div>" +
      '<div class="gl-wbars">' + days.map(function (s, k) {
        var lab = t("gl_week_bar", { d: fmtDay(s), n: mins[k] });
        return '<div class="gl-wb' + (s === d ? " now" : "") + '" title="' + esc(lab) + '" aria-label="' + esc(lab) + '" role="img"><span class="gl-wv">' + (mins[k] || "") + '</span><span class="gl-wcol"><i style="height:' + Math.round(mins[k] / max * 100) + '%"></i></span><small>' + esc(parseYmd(s).toLocaleDateString(c.locale(), { weekday: "short" })) + "</small></div>";
      }).join("") + "</div></div>";
  }
  function renderToday() {
    var d = today(), focus = focusList(d);
    var open = S.tasks.filter(function (x) { return x.col !== "done" && x.focus_date !== d; });
    var overdue = open.filter(function (x) { return x.due && x.due < d; }).sort(byDue);
    var dueToday = open.filter(function (x) { return x.due === d; });
    var doing = open.filter(function (x) { return x.col === "doing" && !(x.due && x.due <= d); });
    var doneToday = S.tasks.filter(function (x) { return doneOn(x, d); }).length;
    var slots = "";
    for (var i = 0; i < FOCUS_MAX; i++) {
      var x = focus[i];
      if (!x) { slots += '<li class="gl-slot empty"><span class="gl-n">' + (i + 1) + '</span><button type="button" class="gl-add-slot" data-gl="pick">' + esc(t("gl_pick_slot")) + "</button></li>"; continue; }
      slots += '<li class="gl-slot' + (x.col === "done" ? " is-done" : "") + '">' + checkBtn(x) +
        '<div class="gl-row-main"><button type="button" class="gl-st" data-gl="edit-task" data-id="' + x.id + '">' + esc(x.title) + "</button>" + (way(x) || '<span class="gl-meta">' + esc(t("gl_no_goal")) + "</span>") +
        ((boardChip(x) && !SQ.is(x.board_id)) || x.focus_min ? '<div class="gl-chips">' + (SQ.is(x.board_id) ? "" : boardChip(x)) + (x.focus_min ? '<span class="gl-chip">' + esc(t("gl_in_focus_min", { n: x.focus_min })) + "</span>" : "") + "</div>" : "") + "</div>" +
        '<div class="gl-acts">' + (x.col !== "done" ? '<button type="button" class="gl-ibtn play" data-gl="timer-task" data-id="' + x.id + '" title="' + esc(t("gl_timer_task")) + '" aria-label="' + esc(t("gl_timer_task")) + '">▶</button>' : "") +
        '<button type="button" class="gl-ibtn" data-gl="unfocus" data-id="' + x.id + '" title="' + esc(t("gl_unfocus")) + '" aria-label="' + esc(t("gl_unfocus")) + '">✕</button></div></li>';
    }
    var st = streak();
    // пустые блоки не показываем: на экране только то, что требует внимания
    var lists = [["gl_l_overdue", overdue], ["gl_l_today", dueToday], ["gl_l_doing", doing]].map(function (g) { return g[1].length ? listBlock(t(g[0]), g[1], "") : ""; }).join("");
    return heroHtml() + SQ.strip() + '<section class="gl-today"><div class="gl-panel"><div class="gl-ph"><h2>' + esc(t("gl_focus")) + '</h2><span class="gl-meta">' + esc(t("gl_focus_done", { n: focus.filter(function (y) { return y.col === "done"; }).length, m: Math.max(focus.length, FOCUS_MAX) })) + "</span></div>" +
      '<p class="gl-lede">' + esc(t("gl_focus_hint")) + '</p><ol class="gl-slots">' + slots + "</ol>" +
      (focus.length > FOCUS_MAX ? '<p class="gl-meta">' + esc(t("gl_more_focus", { list: focus.slice(FOCUS_MAX).map(function (y) { return y.title; }).join(", ") })) + "</p>" : "") +
      '</div><div class="gl-panel gl-tpanel">' + timerHtml() + "</div></section>" +
      '<form class="gl-panel gl-quick" data-gl-form="quick"><div class="gl-ph"><h3>' + esc(t("gl_quick")) + '</h3><span class="gl-meta">' + esc(t("gl_quick_hint")) + '</span></div><div class="gl-rowf"><input id="gl-quick" class="input" maxlength="200" autocomplete="off" placeholder="' + esc(t("gl_quick_ph")) + '"><button class="btn btn-primary" type="submit">' + esc(t("gl_quick_btn")) + "</button></div></form>" +
      (lists ? '<section class="gl-lists">' + lists + "</section>" : "") +
      '<section class="gl-stats"><div class="gl-stat"><b>' + dayMin(d) + "</b><span>" + esc(t("gl_s_min")) + '</span></div><div class="gl-stat"><b>' + doneToday + "</b><span>" + esc(t("gl_s_done")) + '</span></div><div class="gl-stat"><b>' + st + "</b><span>" + esc(t("gl_s_streak")) + "</span></div></section>" +
      weekHtml();
  }

  // ---------- Доски: главная страница досок ----------
  function mainBoard() { return { id: "main", title: t("gl_main_board"), color: "gray", main: true }; }
  // обложка — миниатюра самой доски: столбик на список, полоска на карточку (сделанные бледнее)
  function cover(color, cols) {
    return '<span class="gl-cover gl-c-' + esc(color) + '" aria-hidden="true">' + cols.slice(0, 5).map(function (cs) {
      return '<span class="gl-cvc">' + cs.slice(0, 4).map(function (dn) { return '<i' + (dn ? ' class="d"' : "") + "></i>"; }).join("") + "</span>"; }).join("") + "</span>";
  }
  function boardCover(b) {
    var isD = function (x) { return x.col === "done"; }, cs = boardCards(b.id);
    return cover(b.color, b.main ? COLS.map(function (k) { return cs.filter(function (x) { return x.col === k; }).map(isD); }) : boardLists(b.id).map(function (l) { return cs.filter(function (x) { return x.list_id === l.id; }).sort(byPos).map(isD); }));
  }
  function tile(b) {
    var cards = boardCards(b.id), left = cards.filter(function (x) { return x.col !== "done"; }), open = left.length, g = goal(b.goal_id), p = g ? progress(g) : null;
    var late = left.filter(function (x) { return K.bucket(x, today()) === "over"; }).length, nx = left.filter(function (x) { return x.due && x.due >= today(); }).sort(byDue)[0];
    var sign = late ? '<span class="gl-chip late">' + esc(t("gl_b_over")) + ": " + late + "</span>" : nx ? '<span class="gl-chip' + (nx.due === today() ? " now" : "") + '">' + esc(t("gl_b_next", { d: fmtDay(nx.due, true) })) + "</span>" : "";
    return '<article class="gl-btile"><button type="button" class="gl-bopen" data-gl="open-board" data-id="' + b.id + '">' + boardCover(b) +
      '<span class="gl-btitle">' + esc(b.title) + '</span><span class="gl-meta">' + esc(t("gl_b_count", { n: open, d: cards.length - open })) + "</span>" + (sign ? '<span class="gl-bsign">' + sign + "</span>" : "") +
      (g ? '<span class="gl-bgoal"><span class="gl-chip goal">' + esc(g.title) + '</span><span class="gl-bar"><span style="width:' + p.pct + '%"></span></span></span>' : "") + "</button>" +
      (b.main ? "" : '<button type="button" class="gl-bstar' + (b.starred ? " on" : "") + '" data-gl="star" data-id="' + b.id + '" aria-pressed="' + !!b.starred + '" title="' + esc(t(b.starred ? "gl_unstar" : "gl_star")) + '" aria-label="' + esc(t(b.starred ? "gl_unstar" : "gl_star")) + '">★</button>') + "</article>";
  }
  function bsec(title, inner, icon) { return '<section class="gl-bsec"><h2 class="gl-bsh">' + (icon || "") + esc(title) + '</h2><div class="gl-bgrid">' + inner + "</div></section>"; }
  function searchHtml() {
    var q = S.q.trim().toLowerCase();
    function has(s) { return String(s || "").toLowerCase().indexOf(q) !== -1; }
    var bs = S.boards.filter(function (b) { return has(b.title); });
    var cs = S.tasks.filter(function (x) { return has(x.title) || has(x.notes) || (x.checklist || []).some(function (i) { return has(i.t); }) || labelsOf(x).some(function (l) { return has(l.n); }); }).sort(function (a, b) { return (a.col === "done") - (b.col === "done") || byDue(a, b); });
    var gs = S.goals.filter(function (g) { return has(g.title) || has(g.why) || has(g.strategy); });
    if (!bs.length && !cs.length && !gs.length) return '<p class="gl-hzempty">' + esc(t("gl_sr_none")) + "</p>";
    var out = "";
    if (bs.length) out += bsec(t("gl_sr_boards"), bs.map(tile).join(""));
    if (cs.length) out += '<section class="gl-bsec"><h2 class="gl-bsh">' + esc(t("gl_sr_cards")) + ' <span class="gl-meta">' + cs.length + '</span></h2><div class="gl-panel"><ul class="gl-list">' + cs.slice(0, 40).map(function (x) {
      return "<li>" + checkBtn(x) + '<div class="gl-row-main"><button type="button" class="gl-t" data-gl="edit-task" data-id="' + x.id + '">' + esc(x.title) + '</button><div class="gl-chips">' + (boardChip(x) || '<span class="gl-chip brd">' + esc(t("gl_main_board")) + "</span>") + dueChip(x) + goalChip(x) + "</div></div><span></span></li>";
    }).join("") + "</ul></div></section>";
    if (gs.length) out += '<section class="gl-bsec"><h2 class="gl-bsh">' + esc(t("gl_sr_goals")) + '</h2><div class="gl-panel"><ul class="gl-list gl-glist">' + gs.map(function (g) {
      return '<li><span>' + scale(g.horizon) + '</span><div class="gl-row-main"><button type="button" class="gl-t" data-gl="edit-goal" data-id="' + g.id + '">' + esc(g.title) + (g.status === "done" ? " ✓" : "") + '</button><span class="gl-meta">' + esc(hz(g.horizon)) + "</span></div><span></span></li>";
    }).join("") + "</ul></div></section>";
    return out;
  }
  // что требует внимания на всех досках сразу
  var BKT = ["over", "today", "week"];
  function bname(k) { return t(k === "over" ? "gl_b_over" : k === "today" ? "gl_v_today" : "gl_b_week"); }
  function attn(k) { var d = today(); return S.tasks.filter(function (x) { return K.bucket(x, d) === k; }).sort(byDue); }
  function attnHtml() {
    if (!S.tasks.some(function (x) { return x.col !== "done"; })) return "";
    var by = {}; BKT.forEach(function (k) { by[k] = attn(k); });
    var any = BKT.some(function (k) { return by[k].length; }), sel = S.attn && by[S.attn].length ? S.attn : "", ls = sel ? by[sel] : [];
    return '<section class="gl-attn" aria-label="' + esc(t("gl_b_attn")) + '"><div class="gl-attn-n">' + BKT.map(function (k) {
      return '<button type="button" class="gl-an k-' + k + (by[k].length ? "" : " zero") + '" data-gl="attn" data-k="' + k + '" aria-expanded="' + (sel === k) + '"' + (by[k].length ? "" : " disabled") + "><b>" + by[k].length + "</b><span>" + esc(bname(k)) + "</span></button>"; }).join("") + "</div>" +
      (sel ? '<ul class="gl-list gl-attn-l">' + ls.slice(0, 20).map(function (x) { return row(x, true); }).join("") + "</ul>" + (ls.length > 20 ? '<p class="gl-meta">' + esc(t("gl_more", { n: ls.length - 20 })) + "</p>" : "") : any ? "" : '<p class="gl-meta gl-attn-ok">' + esc(t("gl_b_clear")) + "</p>") +
      '<div class="gl-attn-a"><button type="button" class="btn btn-primary btn-sm" data-gl="plan-day">' + U.icon("sun", 18) + esc(t("gl_b_planday")) + "</button>" +
      (by.over.length ? '<button type="button" class="btn btn-sm" data-gl="over-fix">' + esc(t("gl_b_overfix")) + "</button>" : "") + "</div></section>";
  }
  // просроченное — на сегодня одной кнопкой; 8 секунд можно вернуть
  function overFix() {
    var d = today(), ls = attn("over"), was = ls.map(function (x) { return x.due; }); if (!ls.length) return;
    ls.forEach(function (x) { x.due = d; }); S.attn = "today"; render();
    later(t("gl_b_moved_today", { n: ls.length }), function () {
      db().from("my_tasks").update({ due: d }).in("id", ls.map(function (x) { return x.id; })).then(function (r) { if (r.error) { fail(r.error); load(); } });
    }, function () { ls.forEach(function (x, i) { x.due = was[i]; }); });
  }
  // план дня: самое важное со всех досок — в фокус дня, не больше трёх
  async function planDay() {
    var d = today(), room = FOCUS_MAX - focusList(d).length; if (room <= 0) { toast(t("gl_e_focus_full"), "error"); S.view = "today"; render(); return; }
    var pick = K.dayPlan(S.tasks.filter(function (x) { return !x.board_id || (brd(x.board_id) && !brd(x.board_id).archived); }), d).slice(0, room), n = 0;
    if (!pick.length) { toast(t("gl_b_plan_none")); return; }
    for (var i = 0; i < pick.length; i++) if (await setFocus(pick[i].id)) n++;
    if (n) { S.view = "today"; S.board = null; render(); window.scrollTo(0, 0); toast(t("gl_b_planned", { n: focusList(d).length })); }
  }
  // отбор карточек внутри доски
  function fits(x) { var f = S.flt; if (!f) return true; if (f.indexOf("l:") === 0) return labelsOf(x).some(function (l) { return lblColor(l.c) + "|" + String(l.n || "").trim() === f.slice(2); }); return K.bucket(x, today()) === f; }
  function filterHtml(bid) {
    var cs = boardCards(bid), d = today(), o = BKT.map(function (k) { return [k, bname(k), cs.filter(function (x) { return K.bucket(x, d) === k; }).length, ""]; })
      .concat(boardLabels(bid === "main" ? "" : bid).filter(function (l) { return l.n; }).slice(0, 8).map(function (l) { var k = l.c + "|" + l.n; return ["l:" + k, l.n, cs.filter(function (x) { return x.col !== "done" && labelsOf(x).some(function (y) { return lblColor(y.c) + "|" + String(y.n || "").trim() === k; }); }).length, l.c]; }))
      .filter(function (q) { return q[2] || S.flt === q[0]; });
    if (S.flt && !o.some(function (q) { return q[0] === S.flt; })) S.flt = "";
    if (!o.length) return "";
    return '<div class="gl-flt" role="group" aria-label="' + esc(t("gl_b_filter")) + '">' + [["", t("gl_b_allcards"), "", ""]].concat(o).map(function (q) {
      return '<button type="button" class="gl-fb' + (BKT.indexOf(q[0]) === -1 ? "" : " k-" + q[0]) + '" data-gl="flt" data-k="' + esc(q[0]) + '" aria-pressed="' + (S.flt === q[0]) + '">' + (q[3] ? '<i class="gl-sw gl-c-' + q[3] + '"></i>' : "") + esc(q[1]) + (q[2] === "" ? "" : " <b>" + q[2] + "</b>") + "</button>"; }).join("") + "</div>";
  }
  function progHtml(bid) {
    var cs = boardCards(bid), dn = cs.filter(function (x) { return x.col === "done"; }).length, p = cs.length ? Math.round(dn * 100 / cs.length) : 0; if (!cs.length) return "";
    return '<div class="gl-bsub gl-prog"><span>' + esc(t("gl_b_progress", { d: dn, t: cs.length })) + '</span><span class="gl-bar"><span style="width:' + p + '%"></span></span><b>' + p + "%</b></div>";
  }
  function moreBtn(key, hid) { return hid > 0 || S.more[key] ? '<button type="button" class="gl-addc gl-moreb" data-gl="more" data-k="' + esc(key) + '">' + esc(S.more[key] ? t("gl_b_less") : t("gl_b_more", { n: hid })) + "</button>" : ""; }
  function renderBoardsHome() {
    var act = S.boards.filter(function (b) { return !b.archived && !SQ.is(b.id); }), arch = S.boards.filter(function (b) { return b.archived; });
    // каждая доска показана один раз: сначала отмеченные ★, потом недавно открытые
    act.sort(function (a, b) { return !!b.starred - !!a.starred || String(b.viewed_at || "").localeCompare(String(a.viewed_at || "")); });
    var html = '<div class="gl-search"><input id="gl-q" class="input" type="search" maxlength="100" autocomplete="off" data-gl-input="q" placeholder="' + esc(t("gl_b_search_ph")) + '" aria-label="' + esc(t("gl_b_search_ph")) + '" value="' + esc(S.q) + '"></div>';
    if (S.q.trim()) return html + searchHtml();
    html += attnHtml();
    html += bsec(t("gl_b_mine"), tile(mainBoard()) + act.map(tile).join("") + '<button type="button" class="gl-bnew" data-gl="new-board">' + U.icon("plus", 20) + esc(t("gl_b_new").replace(/^\+\s*/, "")) + "</button>");
    html += '<section class="gl-bsec"><h2 class="gl-bsh">' + esc(t("gl_b_templates")) + '</h2><p class="gl-meta">' + esc(t("gl_b_tpl_hint")) + '</p><div class="gl-bgrid gl-tplrow">' + TPL.map(function (p) {
      return '<button type="button" class="gl-tpl" data-gl="tpl" data-k="' + p[0] + '">' + cover(p[1], t("gl_tpl_" + p[0] + "_lists").split("|").map(function (_, i) { return [0, 0, 0, 0].slice(0, [3, 4, 2, 1, 2][i] || 1); })) + '<span class="gl-btitle">' + esc(t("gl_tpl_" + p[0])) + '</span><span class="gl-meta">' + esc(t("gl_tpl_" + p[0] + "_d")) + "</span></button>";
    }).join("") + "</div></section>";
    if (arch.length) html += '<details class="gl-arch"><summary>' + esc(t("gl_b_archive", { n: arch.length })) + '</summary><ul class="gl-list">' + arch.map(function (b) {
      return '<li><i class="gl-sw gl-c-' + esc(b.color) + '"></i><div class="gl-row-main"><button type="button" class="gl-t" data-gl="open-board" data-id="' + b.id + '">' + esc(b.title) + '</button></div><div class="gl-acts"><button type="button" class="btn btn-sm" data-gl="unarchive" data-id="' + b.id + '">' + esc(t("gl_b_restore")) + '</button><button type="button" class="btn btn-sm gl-danger" data-gl="board-delete" data-id="' + b.id + '">' + esc(t("gl_b_delete")) + "</button></div></li>";
    }).join("") + "</ul></details>";
    return html;
  }

  // ---------- Основная доска «Мои задачи» (колонки = статус) ----------
  function lblHtml(x) {
    var ls = labelsOf(x); if (!ls.length) return "";
    return '<div class="gl-lbls">' + ls.map(function (l) { var n = String(l.n || "").trim(); return '<span class="gl-lbl gl-c-' + lblColor(l.c) + (n ? "" : " bar") + '"' + (n ? "" : ' aria-hidden="true"') + ">" + esc(n) + "</span>"; }).join("") + "</div>";
  }
  // следующий список доски (или колонка «Моих задач»): на телефоне карточку не перетащишь — её двигает кнопка
  function nextOf(x) {
    if (x.board_id) { var ls = boardLists(x.board_id), l = ls[ls.indexOf(lst(x.list_id)) + 1]; return l ? { slot: "l:" + l.id, patch: { list_id: l.id }, name: l.title } : null; }
    var k = COLS[COLS.indexOf(x.col) + 1]; return k ? { slot: "c:" + k, patch: { col: k }, name: t("gl_c_" + k) } : null;
  }
  async function moveNext(id) {
    var x = task(id), n = x && nextOf(x); if (!n) return;
    if (S.ext) n.patch.pos = nextPos(n.slot);
    if (await saveTask(id, n.patch)) toast(t("gl_moved", { to: n.name }));
  }
  function card(x, withCheck) {
    var nx = touch() ? nextOf(x) : null, d = today(), ck = x.checklist || [], cd = ck.filter(function (i) { return i.d; }).length, nt = String(x.notes || "").trim();
    return '<article class="gl-card' + (x.col === "done" ? " is-done" : "") + '" draggable="' + !touch() + '" data-gl="edit-task" data-id="' + x.id + '" tabindex="0">' +
      (x.focus_date === d ? '<span class="gl-star" title="' + esc(t("gl_focus")) + '">★</span>' : "") + lblHtml(x) +
      '<div class="gl-ctr">' + (withCheck ? checkBtn(x, true) : "") + '<div class="gl-ct">' + esc(x.title) + '</div></div><div class="gl-chips">' + dueChip(x) + (x.repeat ? '<span class="gl-chip">↻ ' + esc(t("gl_rep_" + x.repeat)) + "</span>" : "") + goalChip(x) +
      (nt ? '<span class="gl-chip gl-ico" title="' + esc(t("gl_has_notes")) + '" aria-label="' + esc(t("gl_has_notes")) + '">≡</span>' : "") +
      (ck.length ? '<span class="gl-chip' + (cd === ck.length ? " ok" : "") + '">☑ ' + cd + "/" + ck.length + "</span>" : "") + (x.focus_min ? '<span class="gl-chip">' + esc(t("gl_min", { n: x.focus_min })) + "</span>" : "") + "</div>" +
      (nx ? '<button type="button" class="gl-next" data-gl="move-next" data-id="' + x.id + '" aria-label="' + esc(t("gl_move_to", { to: nx.name })) + '">' + esc(nx.name) + U.icon("chevron", 16) + "</button>" : "") + "</article>";
  }
  function boardHead(b) {
    var g = !b.main && goal(b.goal_id);
    return '<div class="gl-bhead"><button type="button" class="btn btn-sm gl-back" data-gl="home" aria-label="' + esc(t("gl_back").replace(/^←\s*/, "")) + '">' + U.icon("back", 20) + "<span>" + esc(t("gl_back").replace(/^←\s*/, "")) + '</span></button><i class="gl-sw lg gl-c-' + esc(b.color) + '"></i><h2 class="gl-bname">' + esc(b.title) + "</h2>" +
      (b.main ? "" : '<button type="button" class="gl-bstar inline' + (b.starred ? " on" : "") + '" data-gl="star" data-id="' + b.id + '" aria-pressed="' + !!b.starred + '" title="' + esc(t(b.starred ? "gl_unstar" : "gl_star")) + '" aria-label="' + esc(t(b.starred ? "gl_unstar" : "gl_star")) + '">★</button>') +
      '<span class="gl-sp"></span>' + (b.main ? "" : '<button type="button" class="btn btn-sm gl-bset" data-gl="edit-board" data-id="' + b.id + '" aria-label="' + esc(t("gl_board_settings")) + '">' + U.icon("edit", 18) + "<span>" + esc(t("gl_board_settings")) + "</span></button>") +
      '<button type="button" class="btn btn-primary btn-sm" data-gl="new-task" data-plus="bn_p_task" data-col="plan"' + (b.main ? "" : ' data-board="' + b.id + '"') + ">" + esc(t("gl_new_task")) + "</button></div>" +
      (g ? '<div class="gl-bsub"><span class="gl-chip goal">' + esc(g.title) + '</span><span class="gl-bar"><span style="width:' + progress(g).pct + '%"></span></span><b>' + progress(g).pct + "%</b></div>" : "") +
      (b.main && S.goals.length ? '<div class="gl-bsub"><select id="gl-filter" class="input" data-gl-change="filter" aria-label="' + esc(t("gl_all_goals")) + '"><option value="">' + esc(t("gl_all_goals")) + "</option>" + goalOptions(S.goalFilter) + "</select></div>" : "");
  }
  // «+ Добавить карточку» как в Trello: кнопка внизу списка, по нажатию — поле, которое растёт вниз по мере набора
  function composer(key) {
    if (S.compose !== key) return '<button type="button" class="gl-addc" data-gl="compose" data-k="' + esc(key) + '">' + esc(t("gl_add_card")) + "</button>";
    return '<form class="gl-addf" data-gl-form="addcard" data-k="' + esc(key) + '"><textarea id="' + composeId(key) + '" class="input gl-grow" rows="3" maxlength="20000" placeholder="' + esc(t("gl_add_card_ph")) + '" aria-label="' + esc(t("gl_add_card_ph")) + '"></textarea>' +
      '<div class="gl-addact"><button type="submit" class="btn btn-primary btn-sm">' + esc(t("gl_add_card_btn")) + '</button><button type="button" class="gl-x" data-gl="compose-close" title="' + esc(t("gl_cancel")) + '" aria-label="' + esc(t("gl_cancel")) + '">✕</button></div><p class="gl-meta gl-achint">' + esc(t("gl_ac_hint")) + "</p></form>";
  }
  function composeId(key) { return "gl-ac-" + String(key).replace(/[^A-Za-z0-9_-]/g, "_"); }
  function focusCompose() {
    setTimeout(function () { var el = S.compose && document.getElementById(composeId(S.compose)); if (!el) return; el.focus(); if (el.scrollIntoView) el.scrollIntoView({ block: "nearest" }); }, 30);
  }
  function grow(el) { el.style.height = "auto"; el.style.height = el.scrollHeight + 2 + "px"; }
  function renderMainBoard() {
    var gf = S.goalFilter, list = boardCards("main").filter(function (x) { return !gf || x.goal_id === gf; });
    var by = {}; COLS.forEach(function (k) { by[k] = []; });
    list.forEach(function (x) { (by[x.col] || by.inbox).push(x); });
    by.done.sort(function (a, b) { return String(b.done_at || "").localeCompare(String(a.done_at || "")); });
    ["inbox", "plan", "doing"].forEach(function (k) { by[k].sort(byPos); });
    return boardHead(mainBoard()) + filterHtml("main") +
      '<div class="gl-colswitch gl-lswitch">' + COLS.map(function (k, i) { return '<button type="button" data-gl="golist" data-id="c:' + k + '" aria-pressed="' + (i === 0) + '">' + esc(t("gl_c_" + k)) + " · " + by[k].length + "</button>"; }).join("") + "</div>" +
      '<div class="gl-canvas gl-bg-gray"><div class="gl-lrow gl-main">' + COLS.map(function (k) {
        var all = by[k], arr = all.filter(fits), lim = k === "done" && !S.more["c:done"] ? 5 : k === "done" ? 100 : arr.length, shown = arr.slice(0, lim);
        return '<section class="gl-col gl-lcol" data-col="' + k + '" data-slot="c:' + k + '"><div class="gl-colh"><h3>' + esc(t("gl_c_" + k)) + '</h3><span class="gl-meta">' + all.length + "</span></div>" +
          (k === "doing" && all.length > 3 ? '<div class="gl-colhint warn">' + esc(t("gl_wip", { n: all.length })) + "</div>" : k !== "done" ? '<div class="gl-colhint">' + esc(t("gl_h_" + k)) + "</div>" : "") + shown.map(function (x) { return card(x, true); }).join("") +
          (S.flt && !arr.length && all.length ? '<p class="gl-meta gl-nofit">' + esc(t("gl_b_nofit")) + "</p>" : "") + (k === "done" ? moreBtn("c:done", arr.length - shown.length) : "") +
          (k !== "done" ? composer("c:" + k) : "") + "</section>";
      }).join("") + '</div></div><p class="gl-meta gl-foot">' + esc(t(touch() ? "gl_drag_touch" : "gl_drag_mouse")) + "</p>";
  }

  // ---------- Своя доска (свои списки) ----------
  function renderCustomBoard(b) {
    var ls = boardLists(b.id);
    var html = boardHead(b);
    if (b.archived) html += '<div class="gl-banner"><span>' + esc(t("gl_b_in_archive")) + '</span><button type="button" class="btn btn-sm" data-gl="unarchive" data-id="' + b.id + '">' + esc(t("gl_b_restore")) + "</button></div>";
    html += progHtml(b.id) + filterHtml(b.id);
    if (ls.length > 1) html += '<div class="gl-colswitch gl-lswitch">' + ls.map(function (l, i) { return '<button type="button" data-gl="golist" data-id="l:' + l.id + '" aria-pressed="' + (i === 0) + '">' + esc(l.title) + " · " + S.tasks.filter(function (x) { return x.list_id === l.id; }).length + "</button>"; }).join("") + "</div>";
    html += '<div class="gl-canvas gl-bg-' + esc(b.color) + '"><div class="gl-lrow">' + ls.map(function (l) {
      var all = S.tasks.filter(function (x) { return x.list_id === l.id; }), dn = K.isDone(l), key = "l:" + l.id, cs = all.filter(fits).sort(dn ? function (a, b) { return String(b.done_at || "").localeCompare(String(a.done_at || "")) || byPos(a, b); } : byPos), shown = dn && !S.more[key] ? cs.slice(0, 5) : cs;
      return '<section class="gl-col gl-lcol' + (dn ? " is-donel" : "") + '" data-list="' + l.id + '" data-slot="' + key + '"><div class="gl-colh"><button type="button" class="gl-lt" data-gl="edit-list" data-id="' + l.id + '" title="' + esc(t("gl_list")) + '">' + (dn ? '<i class="gl-okd">' + CHECK + "</i>" : "") + esc(l.title) + '</button><span class="gl-meta">' + all.length + "</span></div>" +
        shown.map(function (x) { return card(x, true); }).join("") + (S.flt && !cs.length && all.length ? '<p class="gl-meta gl-nofit">' + esc(t("gl_b_nofit")) + "</p>" : "") + (dn ? moreBtn(key, cs.length - shown.length) : "") +
        composer("l:" + l.id) + "</section>";
    }).join("") +
      '<form class="gl-col gl-newlist" data-gl-form="addlist"><input id="gl-al" class="input" maxlength="100" autocomplete="off" placeholder="' + esc(t("gl_add_list_ph")) + '" aria-label="' + esc(t("gl_add_list_ph")) + '"><button type="submit" class="btn btn-sm">' + esc(t("gl_add")) + "</button></form></div></div>" +
      '<p class="gl-meta gl-foot">' + esc(t(touch() ? "gl_drag_touch" : "gl_drag_mouse")) + "</p>";
    return html;
  }
  function renderBoards() {
    if (S.board === "main") return renderMainBoard();
    var b = brd(S.board);
    return b ? renderCustomBoard(b) : renderBoardsHome();
  }

  // ---------- Цели ----------
  // цель числом (файл 110): сколько сделано, считаем по заказам кабинета с выбранного дня
  var METRICS = ["profit", "revenue", "paid", "orders"];
  function numbers(g) {
    if (!g.metric || !(c.num(g.target) > 0)) return null;
    if (!state.ws || g.metric_ws && g.metric_ws !== state.ws.id) return { away: true, sum: 0, target: c.num(g.target), pct: 0 };
    var sum = 0, own = g.metric !== "orders";
    (state.orders || []).forEach(function (o) {
      var d = String(o.order_date || "").slice(0, 10);
      if (o.status === "cancelled" || d < g.since || g.due && d > g.due || own && o.client_currency !== g.metric_cur) return;
      if (g.metric === "orders") sum++;
      else if (g.metric === "paid") sum += c.num(o.paid_amount);
      else if (o.profit_som != null) sum += c.num(g.metric === "profit" ? o.profit_som : o.total_som);
    });
    return { sum: sum, target: c.num(g.target), pct: Math.max(0, Math.min(100, Math.floor(sum / c.num(g.target) * 100))) };
  }
  function amount(g, n) { return g.metric === "orders" ? c.money(n) : c.cur(Math.round(n), g.metric_cur).replace(/&amp;/g, "&"); }
  function numText(g, p) {
    if (p.num.away) return t("gl_n_away");
    var left = p.num.target - p.num.sum, s = t("gl_n_of", { a: amount(g, p.num.sum), b: amount(g, p.num.target), m: t(g.metric === "orders" ? "gl_n_orders_w" : "gl_n_" + g.metric) });
    if (left > 0 && g.due && g.status !== "done") { var n = daysBetween(today(), g.due) + 1; if (n > 0) { var day = left / n >= 1 || n < 7; s += ". " + t(day ? "gl_n_pace" : "gl_n_pace_w", { s: amount(g, Math.ceil(day ? left / n : left / n * 7)) }); } }
    return s;
  }
  function progress(g) {
    var linked = S.tasks.filter(function (x) { return x.goal_id === g.id; }), kids = S.goals.filter(function (k) { return k.parent_id === g.id; });
    var dn = linked.filter(function (x) { return x.col === "done"; }).length + kids.filter(function (k) { return k.status === "done"; }).length, total = linked.length + kids.length;
    var nm = numbers(g);
    return { dn: dn, total: total, num: nm, pct: g.status === "done" ? 100 : nm ? nm.pct : total ? Math.round(dn / total * 100) : 0, linked: linked, kids: kids };
  }
  function stepText(g, p) { return p.num ? numText(g, p) : p.total ? t("gl_steps", { d: p.dn, t: p.total, p: p.pct }) : t("gl_no_steps"); }

  // ---------- гора: чем ближе цель, тем выше человек (js/scene3dview.js) ----------
  function climbers() { return S.goals.filter(function (g) { return g.status !== "done"; }).sort(byDue).slice(0, 8); }
  function peakGoal(list) { return byId(list, S.peak) || list.slice().sort(function (a, b) { return !!b.metric - !!a.metric || progress(b).pct - progress(a).pct; })[0] || null; }
  function peakHtml() {
    var list = climbers(), g = peakGoal(list), p = g && progress(g);
    if (!g && S.view === "today") return "";
    return '<section class="gl-peak" aria-label="' + esc(t("gl_peak")) + '"><div id="gl-peak3d"></div><div class="gl-peak-b">' + (g ? '<div class="gl-peak-t"><b>' + p.pct + "%</b><h2>" + esc(g.title) + "</h2></div><p>" + esc(stepText(g, p)) + "</p>" +
      (list.length > 1 ? '<div class="gl-peak-l">' + list.map(function (x) { return '<button type="button" class="chip' + (x.id === g.id ? " active" : "") + '" aria-pressed="' + (x.id === g.id) + '" data-gl="peak" data-id="' + x.id + '"><span>' + esc(x.title) + "</span> <b>" + progress(x).pct + "%</b></button>"; }).join("") + "</div>" : "") +
      '<div class="gl-gacts">' + (p.pct >= 100 ? '<button type="button" class="btn btn-primary" data-gl="goal-done" data-id="' + g.id + '">' + esc(t("gl_achieved")) + "</button>" : "") + (p.num || !S.num ? "" : '<button type="button" class="btn btn-sm" data-gl="edit-goal" data-id="' + g.id + '">' + esc(t("gl_n_set")) + "</button>") + "</div>"
      : "<h2>" + esc(t("gl_peak0")) + "</h2><p>" + esc(t("gl_peak0_d")) + '</p><div class="gl-gacts"><button type="button" class="btn btn-primary" data-gl="new-goal" data-h="year">' + esc(t("gl_goal_new")) + "</button></div>") + "</div></section>";
  }
  function peakFlat(pct) {
    var k = pct / 100, x = 60 + 140 * k, y = 170 - 140 * k;
    return '<svg class="gl-peak-svg" viewBox="0 0 400 190" aria-hidden="true"><path d="M40 180L200 24l160 156z" fill="#B9A99B"/><path d="M200 24l-48 47 22 10 26-12 24 14 24-12z" fill="#fff"/><path d="M60 170L200 30" stroke="#F6E7CF" stroke-width="6" stroke-linecap="round" stroke-dasharray="2 12"/><path d="M60 170L' + x + " " + y + '" stroke="#C8102E" stroke-width="6" stroke-linecap="round"/><circle cx="' + x + '" cy="' + y + '" r="10" fill="#C8102E" stroke="#fff" stroke-width="3"/><path d="M200 26V4h24l-6 6 6 6h-24" fill="#2C9A68"/></svg>';
  }
  function peakView() {
    var el = document.getElementById("gl-peak3d"); if (!el) return;
    var list = climbers(), g = peakGoal(list), pct = g ? progress(g).pct : 0;
    var ok = U.scene3d && U.scene3d.mount("peak", el, { goals: list.map(function (x) { return { id: x.id, title: x.title, pct: progress(x).pct }; }), sel: g && g.id, pick: function (id) { S.peak = id; render(); }, label: t("gl_peak") + (g ? ": " + g.title + ", " + pct + "%" : "") }, function () { el.innerHTML = peakFlat(pct); });
    if (!ok) el.innerHTML = peakFlat(pct);
  }
  // ---------- игра «Путь к цели» (js/hero.js): шаги героя — это сделанные дела, минуты фокуса и достигнутые цели ----------
  function heroHtml() { return U.hero ? U.hero.html() : ""; }
  function heroView() {
    if (!U.hero || !document.getElementById("hr")) return;
    var d = today(), f = focusList(d), dn = S.tasks.filter(function (x) { return x.col === "done"; }).length + S.doneOld, mins = 0, k;
    for (k in S.days) mins += S.days[k] || 0;
    U.hero.view({ uid: S.uid, quests: f.slice(0, FOCUS_MAX).map(function (x) { return { id: x.id, title: x.title, done: x.col === "done" }; }), life: { tasks: S.tasks.concat(S.hist.filter(function (h) { return !task(h.id); })), goals: S.goals, days: S.days, orders: state.ws ? state.orders : null },
      take: function (title, label) { if (focusList(d).length >= FOCUS_MAX) { toast(t("gl_e_focus_full"), "error"); return Promise.resolve(null); } return saveTask(null, withPos(Object.assign({ title: title, col: "plan", focus_date: d, focus_order: f.reduce(function (m, y) { return Math.max(m, y.focus_order || 0); }, 0) + 1 }, S.ext ? { labels: [label] } : {}), "c:plan")); },
      result: function (id, text) { var x = task(id); return x ? saveTask(id, { notes: U.growth.note(x.notes, text) }) : Promise.resolve(null); },
      steps: dn * 10 + mins + S.goals.filter(function (g) { return g.status === "done"; }).length * 50,
      doneToday: S.tasks.filter(function (x) { return doneOn(x, d); }).length, streak: streak(), camp: T.running, clock: mmss(remaining()), campTask: (T.taskId && task(T.taskId) || {}).title || "", dur: T.dur, touch: touch(), still: U.scene3d ? U.scene3d.kit.still() : true });
  }
  function goalSq(id) { return SQ.all().filter(function (b) { return b.goal_id === id; })[0] || null; }
  function goalCard(g) {
    var p = progress(g), parent = goal(g.parent_id), d = today(), lower = HZ[HZ.indexOf(g.horizon) + 1];
    var bs = S.boards.filter(function (b) { return b.goal_id === g.id && !b.archived && !SQ.is(b.id); }), sqb = goalSq(g.id);
    var dl = "";
    if (g.due) { var n = daysBetween(d, g.due); dl = n < 0 && g.status !== "done" ? '<span class="gl-chip late">' + esc(t("gl_overdue_goal")) + " · " + esc(fmtDay(g.due)) + "</span>" : '<span class="gl-chip">' + esc(t("gl_until", { d: fmtDay(g.due) })) + (g.status !== "done" && n >= 0 ? " · " + esc(t("gl_days_left", { n: n })) : "") + "</span>"; }
    var open = p.linked.filter(function (x) { return x.col !== "done"; }).slice(0, 4);
    return '<article class="gl-goal' + (g.status === "done" ? " is-done" : "") + '"><div class="gl-chips">' + (g.area ? '<span class="gl-chip goal">' + esc(g.area) + "</span>" : "") + dl + "</div>" +
      '<h3 class="gl-gt"><button type="button" data-gl="edit-goal" data-id="' + g.id + '">' + esc(g.title) + (g.status === "done" ? " ✓" : "") + "</button></h3>" + (parent ? '<div class="gl-meta">' + esc(t("gl_leads_to", { name: parent.title })) + "</div>" : "") +
      '<div><div class="gl-bar"><span style="width:' + p.pct + '%"></span></div><div class="gl-meta">' + esc(stepText(g, p)) + "</div></div>" +
      (g.why || g.strategy ? "<details><summary>" + esc(t("gl_why_strategy")) + "</summary>" + (g.why ? "<h4>" + esc(t("gl_why")) + '</h4><p class="gl-txt">' + esc(g.why) + "</p>" : "") + (g.strategy ? "<h4>" + esc(t("gl_strategy")) + '</h4><p class="gl-txt">' + esc(g.strategy) + "</p>" : "") + "</details>" : "") +
      (p.kids.length ? '<div class="gl-chips">' + p.kids.map(function (k) { return '<span class="gl-chip">' + esc(hz(k.horizon)) + ": " + esc(k.title) + (k.status === "done" ? " ✓" : "") + "</span>"; }).join("") + "</div>" : "") +
      (bs.length ? '<div class="gl-chips">' + bs.map(function (b) { return '<button type="button" class="gl-chip brd" data-gl="open-board" data-id="' + b.id + '"><i class="gl-sw gl-c-' + esc(b.color) + '"></i>' + esc(b.title) + "</button>"; }).join("") + "</div>" : "") +
      (open.length ? '<ul class="gl-list">' + open.map(function (x) { return row(x, true, true); }).join("") + "</ul>" : "") +
      '<div class="gl-gacts"><button type="button" class="btn btn-sm" data-gl="new-task" data-goal="' + g.id + '" data-col="plan">' + esc(t("gl_add_step")) + "</button>" +
      (g.status === "done" || !S.ext ? "" : '<button type="button" class="btn btn-sm gl-sqb" data-gl="goal-square" data-id="' + g.id + '">' + U.icon("grid", 16) + esc(t(sqb ? "sq_open" : "sq_split")) + "</button>") + '<span class="gl-sp"></span>' +
      '<details class="sq-more"><summary class="btn btn-sm" aria-label="' + esc(t("sq_more")) + '" title="' + esc(t("sq_more")) + '">' + U.icon("dots", 20) + '</summary><div class="sq-menu">' +
      '<button type="button" data-gl="goal-done" data-id="' + g.id + '">' + U.icon("check", 18) + esc(t(g.status === "done" ? "gl_reopen" : "gl_achieved")) + "</button>" +
      '<button type="button" data-gl="edit-goal" data-id="' + g.id + '">' + U.icon("edit", 18) + esc(t("gl_edit")) + "</button>" +
      (lower ? '<button type="button" data-gl="new-goal" data-h="' + lower + '" data-parent="' + g.id + '">' + U.icon("plus", 18) + esc(t("gl_add_" + lower)) + "</button>" : "") +
      (bs.length ? "" : '<button type="button" data-gl="new-board" data-goal="' + g.id + '">' + U.icon("board", 18) + esc(t("gl_board_for_goal").replace(/^\+\s*/, "")) + "</button>") +
      (g.due ? '<button type="button" data-gl="ics-goal" data-id="' + g.id + '">' + U.icon("calendar", 18) + esc(t("gl_ics_btn")) + "</button>" : "") + "</div></details></div></article>";
  }
  function renderGoals() {
    var html = peakHtml() + (SQ.all().length ? "" : SQ.strip());
    HZ.forEach(function (h) {
      var gs = S.goals.filter(function (g) { return g.horizon === h; }).sort(byDue), act = gs.filter(function (g) { return g.status !== "done"; }), dn = gs.filter(function (g) { return g.status === "done"; });
      html += '<section class="gl-hz' + (act.length ? "" : " none") + '"><div class="gl-hzh">' + scale(h) + "<h2>" + esc(hz(h)) + "</h2>" + (act.length ? '<span class="gl-meta">' + esc(t("gl_active", { n: act.length })) + "</span>" : "") + '<span class="gl-sp"></span><button type="button" class="btn btn-sm" data-gl="new-goal" data-h="' + h + '">+ ' + esc(t("gl_add_" + h)) + "</button></div>" +
        (act.length ? '<div class="gl-ggrid">' + act.map(goalCard).join("") + "</div>" : '<p class="gl-meta">' + esc(t("gl_hint_" + h)) + "</p>") +
        (dn.length ? '<details class="gl-arch"><summary>' + esc(t("gl_g_reached", { n: dn.length })) + '</summary><div class="gl-ggrid">' + dn.map(goalCard).join("") + "</div></details>" : "") + "</section>";
    });
    return html;
  }

  // ---------- Календарь ----------
  function renderCal() {
    if (!S.calMonth) { var n = new Date(); S.calMonth = new Date(n.getFullYear(), n.getMonth(), 1); }
    if (!S.calSel) S.calSel = today();
    var m = S.calMonth, d0 = today(), off = (m.getDay() + 6) % 7, dim = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
    var weeks = Math.ceil((off + dim) / 7), start = new Date(m.getFullYear(), m.getMonth(), 1 - off), dueBy = {}, goalBy = {};
    S.tasks.forEach(function (x) { if (x.due) (dueBy[x.due] = dueBy[x.due] || []).push(x); });
    S.goals.forEach(function (g) { if (g.due) (goalBy[g.due] = goalBy[g.due] || []).push(g); });
    var wd = "";
    for (var w = 0; w < 7; w++) { var dd = new Date(2024, 0, 1 + w); wd += '<div class="gl-wd">' + esc(dd.toLocaleDateString(c.locale(), { weekday: "short" })) + "</div>"; }
    var cells = "";
    for (var i = 0; i < weeks * 7; i++) {
      var day = new Date(start); day.setDate(start.getDate() + i); var s = ymd(day), ts = dueBy[s] || [], gs = goalBy[s] || [];
      var marks = ts.slice(0, 4).map(function (x) { return '<span class="gl-dot' + (x.col !== "done" && s < d0 ? " late" : "") + '"></span>'; }).join("") + gs.slice(0, 2).map(function () { return '<span class="gl-dia"></span>'; }).join("") + (dayMin(s) ? '<span class="gl-fbar"></span>' : "");
      var evs = gs.map(function (g) { return '<span class="gl-ev goal">' + esc(g.title) + "</span>"; }).concat(ts.slice().sort(function (a, b) { return (a.col === "done") - (b.col === "done"); }).map(function (x) { return '<span class="gl-ev' + (x.col === "done" ? " done" : s < d0 ? " late" : "") + '">' + esc(x.title) + "</span>"; }));
      if (evs.length > 2) evs = evs.slice(0, 2).concat('<span class="gl-evm">+' + (evs.length - 2) + "</span>");
      cells += '<button type="button" class="gl-day' + (i % 7 > 4 ? " we" : "") + (day.getMonth() !== m.getMonth() ? " out" : "") + (s === d0 ? " is-today" : "") + (s === S.calSel ? " sel" : "") + '" data-gl="calday" data-d="' + s + '" aria-label="' + esc(fmtDay(s) + (ts.length + gs.length ? ": " + gs.concat(ts).map(function (x) { return x.title; }).join(", ") : "")) + '"' + (s === S.calSel ? ' aria-current="date"' : "") + '><span class="gl-dn">' + day.getDate() + '</span><span class="gl-marks">' + marks + '</span><span class="gl-evs">' + evs.join("") + "</span></button>";
    }
    var sel = S.calSel, sT = (dueBy[sel] || []).slice().sort(function (a, b) { return (a.col === "done") - (b.col === "done"); }), sG = goalBy[sel] || [];
    var title = m.toLocaleDateString(c.locale(), { month: "long" }) + " " + m.getFullYear();
    // ближайшие сроки: просроченное и то, что впереди — чтобы не искать по клеткам
    var soon = S.tasks.filter(function (x) { return x.due && x.col !== "done" && x.due !== sel; }).sort(byDue).slice(0, 6);
    var remT = (function () { try { return localStorage.getItem("ula_goals_rem") || "08:00"; } catch (e) { return "08:00"; } })();
    return '<div class="gl-calwrap"><div class="gl-panel"><div class="gl-calnav"><h2>' + esc(title) + "</h2>" + (ymd(m).slice(0, 7) === d0.slice(0, 7) && sel === d0 ? "" : '<button type="button" class="btn btn-sm" data-gl="caltoday">' + esc(t("gl_v_today")) + "</button>") +
      '<button type="button" class="gl-ibtn gl-cala prev" data-gl="calprev" aria-label="' + esc(t("gl_cal_prev")) + '">' + U.icon("chevron", 20) + '</button><button type="button" class="gl-ibtn gl-cala" data-gl="calnext" aria-label="' + esc(t("gl_cal_next")) + '">' + U.icon("chevron", 20) + "</button></div>" +
      '<div class="gl-cal' + (S.calDir ? " " + S.calDir : "") + '">' + wd + cells + '</div><div class="gl-legend"><span><span class="gl-dot"></span>' + esc(t("gl_cal_task")) + '</span><span><span class="gl-dot late"></span>' + esc(t("gl_cal_late")) + '</span><span><span class="gl-dia"></span>' + esc(t("gl_cal_goal")) + '</span><span><span class="gl-fbar"></span>' + esc(t("gl_cal_focus")) + "</span></div></div>" +
      '<div class="gl-stack"><div class="gl-panel"><div class="gl-ph"><h2>' + esc(fmtDay(sel)) + "</h2></div>" +
      (sG.length ? "<div>" + sG.map(function (g) { return '<div class="gl-chain"><span><b>' + esc(hz(g.horizon)) + "</b> " + esc(g.title) + "</span></div>"; }).join("") + "</div>" : "") +
      (sT.length ? '<ul class="gl-list">' + sT.map(function (x) { return row(x, sel === d0); }).join("") + "</ul>" : '<p class="gl-empty">' + esc(t("gl_day_empty")) + "</p>") +
      (dayMin(sel) ? '<p class="gl-meta">' + esc(t("gl_day_focus", { n: dayMin(sel) })) + "</p>" : "") +
      '<div><button type="button" class="btn btn-sm" data-gl="new-task" data-due="' + sel + '" data-col="plan">' + esc(t("gl_day_add")) + "</button></div></div>" +
      (soon.length ? '<div class="gl-panel"><h2>' + esc(t("gl_soon")) + '</h2><ul class="gl-list">' + soon.map(function (x) { return row(x); }).join("") + "</ul></div>" : "") +
      '<details class="gl-panel gl-rem"><summary>' + U.icon("bell", 20) + "<span>" + esc(t("gl_rem_title")) + '</span></summary><p class="gl-lede">' + esc(t("gl_rem_hint")) + '</p><div class="gl-rowf"><label class="gl-tl" for="gl-rem">' + esc(t("gl_rem_time")) + ' <input id="gl-rem" class="input" type="time" value="' + esc(remT) + '"></label><button type="button" class="btn btn-primary" data-gl="ics-daily">' + esc(t("gl_rem_btn")) + "</button></div></details></div></div>";
  }

  // ---------- календарь телефона (.ics) ----------
  function icsText(s) { return String(s || "").replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;"); }
  function icsStamp() { return new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z"); }
  function icsDownload(name, lines) {
    var body = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//ULA Factory//Goals//RU", "CALSCALE:GREGORIAN", "METHOD:PUBLISH"].concat(lines, ["END:VCALENDAR"]).join("\r\n");
    var a = document.createElement("a");
    a.href = "data:text/calendar;charset=utf-8," + encodeURIComponent(body);
    a.download = name + ".ics";
    document.body.appendChild(a); a.click(); a.remove();
    toast(t("gl_rem_ok"));
  }
  function icsDaily() {
    var tm = (($("#gl-rem") || {}).value || "08:00").split(":"), now = new Date(), day = today();
    try { localStorage.setItem("ula_goals_rem", tm.join(":")); } catch (e) {}
    if (now.getHours() * 60 + now.getMinutes() >= Number(tm[0]) * 60 + Number(tm[1])) day = addDays(day, 1);
    icsDownload("ula-focus", ["BEGIN:VEVENT", "UID:ula-focus-" + Date.now() + "@ula.factory", "DTSTAMP:" + icsStamp(), "DTSTART:" + day.replace(/-/g, "") + "T" + pad(tm[0]) + pad(tm[1]) + "00", "DURATION:PT15M", "RRULE:FREQ=DAILY",
      "SUMMARY:" + icsText(t("gl_rem_summary")), "DESCRIPTION:" + icsText(t("gl_rem_desc")), "BEGIN:VALARM", "TRIGGER:PT0M", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(t("gl_rem_summary")), "END:VALARM", "END:VEVENT"]);
  }
  function icsDeadline(title, due, desc) {
    icsDownload("ula-deadline", ["BEGIN:VEVENT", "UID:ula-due-" + Date.now() + "@ula.factory", "DTSTAMP:" + icsStamp(), "DTSTART;VALUE=DATE:" + due.replace(/-/g, ""), "DTEND;VALUE=DATE:" + addDays(due, 1).replace(/-/g, ""),
      "SUMMARY:" + icsText(title), "DESCRIPTION:" + icsText(desc), "BEGIN:VALARM", "TRIGGER:-PT15H", "ACTION:DISPLAY", "DESCRIPTION:" + icsText(title), "END:VALARM", "END:VEVENT"]);
  }

  // ---------- окна ----------
  function dlg() {
    var d = document.getElementById("gl-dlg");
    if (!d) {
      d = document.createElement("dialog"); d.id = "gl-dlg"; d.className = "gl-dlg";
      d.innerHTML = '<form id="gl-form" novalidate></form>';
      document.body.appendChild(d); bindDialog(d);
    }
    return d;
  }
  function boardOptions(sel) {
    return '<option value="">' + esc(t("gl_main_board")) + "</option>" + S.boards.filter(function (b) { return b.id === sel || (!b.archived && !SQ.is(b.id)); }).map(function (b) { return '<option value="' + b.id + '"' + (b.id === sel ? " selected" : "") + ">" + esc(b.title) + "</option>"; }).join("");
  }
  function fillCols() {
    var bid = $("#glf-board").value, sel = $("#glf-col"), x = S.dlg.x, lab = $("#glf-col-l");
    if (!bid) {
      lab.textContent = t("gl_f_col");
      sel.innerHTML = COLS.map(function (k) { return '<option value="' + k + '"' + ((x.board_id ? "plan" : x.col) === k ? " selected" : "") + ">" + esc(t("gl_c_" + k)) + "</option>"; }).join("");
    } else {
      lab.textContent = t("gl_f_list");
      var ls = boardLists(bid), want = x.board_id === bid ? x.list_id : (S.dlg.list || "");
      sel.innerHTML = ls.map(function (l) { return '<option value="' + l.id + '"' + (l.id === want ? " selected" : "") + ">" + esc(l.title) + "</option>"; }).join("");
    }
    f_where();
    $("#glf-done-w").classList.toggle("hidden", !bid);
    fillPos();
  }
  // действие квадрата стоит на своём месте: доску, список и место в карточке не меняем
  function f_where() { var w = document.querySelector("#gl-dlg .gl-where"); if (w) w.classList.toggle("in-sq", SQ.is(S.dlg.x.board_id)); }
  // «Место в списке» — как «Переместить» в Trello: на телефоне карточку не перетащишь, а место выбрать можно
  function fillPos() {
    var w = document.getElementById("glf-pos-w"); if (!w) return;
    var bid = $("#glf-board").value, cv = $("#glf-col").value, slot = (bid ? "l:" : "c:") + cv;
    var hide = !cv || (!bid && cv === "done") || SQ.is(bid); w.classList.toggle("hidden", hide); if (hide) return;
    var all = S.tasks.filter(function (y) { return inSlot(y, slot); }).sort(byPos), me = S.dlg.id ? all.indexOf(task(S.dlg.id)) : -1;
    var n = all.length + (me === -1 ? 1 : 0), cur = me === -1 ? n : me + 1, o = "";
    for (var i = 1; i <= n; i++) o += '<option value="' + i + '"' + (i === cur ? " selected" : "") + ">" + i + (i === n && n > 1 ? " · " + esc(t("gl_pos_last")) : "") + "</option>";
    $("#glf-pos").innerHTML = o;
  }
  // метки уже есть на карточках этой доски — их можно поставить одним нажатием
  function boardLabels(bid) {
    var seen = {}, out = [];
    S.tasks.forEach(function (y) {
      if ((y.board_id || "") !== (bid || "")) return;
      labelsOf(y).forEach(function (l) { var c0 = lblColor(l.c), n = String(l.n || "").trim(), k = c0 + "|" + n; if (c0 !== "gray" && !seen[k]) { seen[k] = 1; out.push({ c: c0, n: n }); } });
    });
    return out.slice(0, 24);
  }
  function renderLabels() {
    var box = document.getElementById("glf-lbls"); if (!box) return;
    var cur = S.dlg.labels, key = function (l) { return l.c + "|" + l.n; }, have = cur.map(key), full = cur.length >= LBL_MAX;
    box.innerHTML = cur.map(function (l, k) {
      return '<button type="button" class="gl-lbl gl-c-' + l.c + '" data-gd="lbl-del" data-li="' + k + '" aria-label="' + esc(t("gl_lbl_remove", { name: l.n || t("gl_lbl_noname") })) + '">' + esc(l.n) + ' <span aria-hidden="true">✕</span></button>';
    }).join("") + (full ? "" : '<button type="button" class="gl-lbl-add" data-gd="lbl-new" aria-expanded="' + !!S.dlg.lnew + '">+ ' + esc(t("gl_lbl_add")) + "</button>");
    S.dlg.quick = full ? [] : boardLabels($("#glf-board").value).filter(function (l) { return have.indexOf(key(l)) === -1; });
    var q = document.getElementById("glf-lq");
    q.innerHTML = S.dlg.quick.length ? '<span class="gl-meta">' + esc(t("gl_lbl_quick")) + "</span>" + S.dlg.quick.map(function (l, k) { return '<button type="button" class="gl-lbl gl-c-' + l.c + (l.n ? "" : " bar") + '" data-gd="lbl-pick" data-li="' + k + '" aria-label="' + esc(l.n || t("gl_lbl_noname")) + '">' + esc(l.n) + "</button>"; }).join("") : "";
    q.classList.toggle("hidden", !S.dlg.quick.length);
    document.getElementById("glf-lnew").classList.toggle("hidden", full || !S.dlg.lnew);
  }
  function openTask(id, preset) {
    preset = preset || {};
    var pb = preset.board && brd(preset.board);
    var x = id ? task(id) : { col: preset.col || "inbox", goal_id: preset.goal || (pb && pb.goal_id) || null, due: preset.due || null, title: "", notes: "", checklist: [], board_id: pb ? pb.id : null, list_id: preset.list || null };
    if (!x) return;
    if (!x.list_id && pb) { var l0 = boardLists(pb.id)[0]; x.list_id = l0 ? l0.id : null; }
    var d = dlg(), f = d.querySelector("form");
    S.dlg = { kind: "task", id: id || null, x: x, list: x.list_id, check: (x.checklist || []).map(function (i) { return { t: i.t, d: !!i.d }; }),
      labels: labelsOf(x).filter(function (l) { return LBL.indexOf(l.c) !== -1; }).map(function (l) { return { c: l.c, n: String(l.n || "").trim().slice(0, 40) }; }), lnew: false, quick: [] };
    var due = '<label class="gl-fld"><span>' + esc(t("gl_f_due")) + '</span><input id="glf-due" class="input" type="date" value="' + esc(x.due || "") + '"></label>';
    var gsel = '<label class="gl-fld"><span>' + esc(t("gl_f_goal")) + '</span><select id="glf-goal" class="input"><option value="">' + esc(t("gl_f_nogoal")) + "</option>" + goalOptions(x.goal_id) + "</select></label>";
    // порядок полей — от частого к редкому: что сделать → сделано/фокус → сроки → метки → заметки → чек-лист → где лежит и цель.
    // Кнопки «Сохранить» и «Отмена» прилипают к низу окна — на телефоне не надо листать до конца.
    f.innerHTML = "<h2>" + esc(t(id ? "gl_task" : "gl_task_new")) + "</h2>" +
      '<label class="gl-fld"><span>' + esc(t("gl_f_title")) + '</span><textarea id="glf-title" class="input gl-grow" rows="1" maxlength="200">' + esc(x.title) + '</textarea></label>' +
      '<div class="gl-cbs">' +
      '<label class="gl-cb" id="glf-done-w"><input type="checkbox" id="glf-done"' + (x.col === "done" ? " checked" : "") + "> " + esc(t("gl_f_done")) + "</label>" +
      '<label class="gl-cb"><input type="checkbox" id="glf-focus"' + (x.focus_date === today() ? " checked" : "") + "> " + esc(t("gl_f_focus")) + "</label>" +
      '</div>' +
      (S.ext ? '<div class="gl-fr"><label class="gl-fld"><span>' + esc(t("gl_f_start")) + '</span><input id="glf-start" class="input" type="date" value="' + esc(x.start_date || "") + '"></label>' + due + "</div>" : '<div class="gl-fr">' + due + "</div>") +
      '<div class="gl-chips gl-qd">' + [["gl_v_today", today()], ["gl_qd_tom", addDays(today(), 1)], ["gl_in_week", addDays(today(), 7)], ["gl_no_due", ""]].map(function (q) { return '<button type="button" class="gl-qdb" data-gd="due" data-d="' + q[1] + '" aria-pressed="' + ((x.due || "") === q[1]) + '">' + esc(t(q[0])) + "</button>"; }).join("") + "</div>" +
      (S.auto && !SQ.is(x.board_id) ? '<label class="gl-fld"><span>' + esc(t("gl_rep")) + '</span><select id="glf-rep" class="input">' + ["", "day", "work", "week", "month"].map(function (k) { return '<option value="' + k + '"' + ((x.repeat || "") === k ? " selected" : "") + ">" + esc(t("gl_rep_" + (k || "no"))) + "</option>"; }).join("") + "</select></label>" : "") +
      '<details class="gl-more"' + (id ? " open" : "") + "><summary>" + esc(t("gl_more_fields")) + '</summary><div class="gl-morein">' +
      (S.ext ? '<div class="gl-fld"><span>' + esc(t("gl_f_labels")) + '</span><div id="glf-lbls" class="gl-lbls gl-lbled"></div><div id="glf-lq" class="gl-lbls gl-lq hidden"></div>' +
        '<div id="glf-lnew" class="gl-lnew hidden"><div class="gl-lsw" role="radiogroup" aria-label="' + esc(t("gl_b_color")) + '">' + LBL.map(function (k, i) { return '<label class="gl-swl"><input type="radio" name="glf-lc" value="' + k + '"' + (i === 0 ? " checked" : "") + '><i class="gl-sw lg gl-c-' + k + '"></i><span class="sr-only">' + esc(t("gl_lc_" + k)) + "</span></label>"; }).join("") + "</div>" +
        '<div class="gl-rowf"><input id="glf-lname" class="input" maxlength="40" autocomplete="off" placeholder="' + esc(t("gl_lbl_name_ph")) + '" aria-label="' + esc(t("gl_lbl_name_ph")) + '"><button type="button" class="btn btn-sm" data-gd="lbl-add">' + esc(t("gl_add")) + "</button></div></div></div>" : "") +
      '<label class="gl-fld"><span>' + esc(t("gl_f_notes")) + '</span><textarea id="glf-notes" class="input" rows="3" maxlength="4000">' + esc(x.notes || "") + "</textarea></label>" +
      '<div class="gl-fld"><span>' + esc(t("gl_f_check")) + '</span><div id="glf-cprog" class="gl-cprog hidden"></div><ul id="glf-check" class="gl-cl"></ul><div class="gl-rowf"><input id="glf-cnew" class="input" maxlength="300" autocomplete="off" placeholder="' + esc(t("gl_f_check_ph")) + '"><button type="button" class="btn btn-sm" data-gd="check-add">' + esc(t("gl_add")) + "</button></div></div>" +
      '<fieldset class="gl-where"><legend>' + esc(t("gl_f_where")) + '</legend>' +
      '<div class="gl-fr"><label class="gl-fld"><span>' + esc(t("gl_f_board")) + '</span><select id="glf-board" class="input">' + boardOptions(x.board_id) + "</select></label>" +
      '<label class="gl-fld"><span id="glf-col-l"></span><select id="glf-col" class="input"></select></label></div>' +
      (S.ext ? '<div class="gl-fr"><label class="gl-fld" id="glf-pos-w"><span>' + esc(t("gl_f_pos")) + '</span><select id="glf-pos" class="input"></select></label>' + gsel + "</div>" : gsel) + "</fieldset></div></details>" +
      (x.focus_min ? '<p class="gl-meta">' + esc(t("gl_f_total", { n: x.focus_min })) + "</p>" : "") +
      (id ? '<div class="gl-dextra"><button type="button" class="btn btn-sm gl-danger" data-gd="delete">' + esc(t("gl_delete")) + "</button>" + (x.due ? '<button type="button" class="btn btn-sm" data-gd="ics">' + esc(t("gl_ics_btn")) + "</button>" : "") + "</div>" : "") +
      '<p class="gl-msg" id="glf-msg"></p>' +
      '<div class="gl-dacts gl-dmain">' +
      '<span class="gl-sp"></span><button type="button" class="btn" data-gd="cancel">' + esc(t("gl_cancel")) + '</button><button type="submit" class="btn btn-primary">' + esc(t("gl_save")) + '</button></div>';
    fillCols(); renderCheck(); renderLabels(); d.showModal(); f.querySelectorAll(".gl-grow").forEach(grow);
    if (!id) setTimeout(function () { var i = document.getElementById("glf-title"); if (i) i.focus(); }, 30);
  }
  function renderCheck() {
    var ul = document.getElementById("glf-check"); if (!ul) return;
    var all = S.dlg.check.length, dn = S.dlg.check.filter(function (i) { return i.d; }).length, pct = all ? Math.round(dn * 100 / all) : 0, pg = document.getElementById("glf-cprog");
    pg.classList.toggle("hidden", !all); pg.classList.toggle("ok", all > 0 && dn === all);
    pg.innerHTML = '<span class="gl-meta">' + pct + '%</span><span class="gl-bar"><span style="width:' + pct + '%"></span></span>';
    ul.innerHTML = S.dlg.check.map(function (i, k) { return '<li class="' + (i.d ? "d" : "") + '"><label class="gl-cl-l"><input type="checkbox" data-ci="' + k + '"' + (i.d ? " checked" : "") + '><span>' + esc(i.t) + '</span></label><button type="button" class="gl-x" data-gd="check-del" data-ci="' + k + '" aria-label="' + esc(t("gl_delete")) + '">✕</button></li>'; }).join("");
  }
  function err(msg) { var m = $("#glf-msg"); m.textContent = msg; m.className = "gl-msg err"; }
  async function submitTask(d) {
    var title = $("#glf-title").value.replace(/\s+/g, " ").trim(), day = today();
    if (!title) { err(t("gl_need_title")); return; }
    var id = S.dlg.id, old = id ? task(id) : null, wantFocus = $("#glf-focus").checked, bid = $("#glf-board").value || null, cv = $("#glf-col").value;
    if (bid && !cv) { err(t("gl_no_lists")); return; }
    var pend = $("#glf-cnew").value.trim(); if (pend) S.dlg.check.push({ t: pend.slice(0, 300), d: false });
    var row0 = { title: title, due: $("#glf-due").value || null, goal_id: $("#glf-goal").value || null, notes: $("#glf-notes").value.trim() || null, checklist: S.dlg.check };
    if (bid) { row0.board_id = bid; row0.list_id = cv; row0.col = $("#glf-done").checked ? "done" : (old && old.board_id && old.col !== "done" ? old.col : "plan"); }
    else { row0.board_id = null; row0.list_id = null; row0.col = cv; }
    if ($("#glf-rep")) { row0.repeat = $("#glf-rep").value || null; if (row0.repeat && !row0.due) row0.due = today(); }
    var slot = (bid ? "l:" : "c:") + cv, want = null;
    if (S.ext) {
      row0.start_date = $("#glf-start").value || null;
      if (row0.start_date && row0.due && row0.start_date > row0.due) { err(t("gl_e_dates")); return; }
      var ln0 = $("#glf-lname").value.replace(/\s+/g, " ").trim().slice(0, 40);   // написал название метки, но не нажал «Добавить» — добавляем сами
      if (ln0 && S.dlg.lnew && S.dlg.labels.length < LBL_MAX) { var lc0 = d.querySelector('input[name="glf-lc"]:checked'); S.dlg.labels.push({ c: lc0 ? lc0.value : LBL[0], n: ln0 }); }
      row0.labels = S.dlg.labels.filter(function (l) { return LBL.indexOf(l.c) !== -1; }).slice(0, LBL_MAX).map(function (l) { return l.n ? { c: l.c, n: l.n } : { c: l.c }; });
      if (!old || !inSlot(old, slot)) row0.pos = nextPos(slot);   // в новый список — вниз, как в Trello
      if (!$("#glf-pos-w").classList.contains("hidden") && !K.isDone(bid && lst(cv))) want = Number($("#glf-pos").value) || null;
    }
    if (wantFocus && (!old || old.focus_date !== day)) {
      if (focusList(day).filter(function (y) { return y.id !== id; }).length >= FOCUS_MAX) { err(t("gl_e_focus_full")); return; }
      var max = 0; focusList(day).forEach(function (y) { max = Math.max(max, y.focus_order || 0); });
      row0.focus_date = day; row0.focus_order = max + 1;
    } else if (!wantFocus && old && old.focus_date === day) row0.focus_date = null;
    d.close();
    var res = await saveTask(id, row0);
    if (res && want && inSlot(res, slot)) {
      var cur = S.tasks.filter(function (y) { return inSlot(y, slot); }).sort(byPos).map(function (y) { return y.id; });
      var ids = cur.filter(function (k) { return k !== res.id; }); ids.splice(Math.min(want - 1, ids.length), 0, res.id);
      if (ids.join() !== cur.join()) applyOrder(ids);
    }
  }
  function descendants(id) { var out = [id], i = 0; while (i < out.length) { var cur = out[i++]; S.goals.forEach(function (g) { if (g.parent_id === cur && out.indexOf(g.id) === -1) out.push(g.id); }); } return out; }
  function fillParent(sel) {
    var h = $("#glg-h").value, ex = S.dlg.id ? descendants(S.dlg.id) : [];
    $("#glg-parent").innerHTML = '<option value="">' + esc(t(LEVEL[h] >= 4 ? "gl_g_top" : "gl_g_none")) + "</option>" + goalOptions(sel, LEVEL[h] + 1, ex);
  }
  function openGoal(id, preset) {
    preset = preset || {};
    var g = id ? goal(id) : { horizon: preset.h || "year", parent_id: preset.parent || null, title: "", area: "", due: null, why: "", strategy: "" };
    if (!g) return;
    var d = dlg(), f = d.querySelector("form");
    S.dlg = { kind: "goal", id: id || null };
    f.innerHTML = "<h2>" + esc(t(id ? "gl_goal" : "gl_goal_new")) + "</h2>" +
      '<label class="gl-fld"><span>' + esc(t("gl_g_title")) + '</span><input id="glg-title" class="input" maxlength="200" autocomplete="off" placeholder="' + esc(t("gl_g_ph")) + '" value="' + esc(g.title) + '"></label>' +
      '<div class="gl-fr"><label class="gl-fld"><span>' + esc(t("gl_g_hz")) + '</span><select id="glg-h" class="input">' + HZ.map(function (h) { return '<option value="' + h + '"' + (g.horizon === h ? " selected" : "") + ">" + esc(hz(h)) + "</option>"; }).join("") + "</select></label>" +
      '<label class="gl-fld"><span>' + esc(t("gl_f_due")) + '</span><input id="glg-due" class="input" type="date" value="' + esc(g.due || "") + '"></label></div>' +
      '<div class="gl-fr"><label class="gl-fld"><span>' + esc(t("gl_g_area")) + '</span><select id="glg-area" class="input"><option value="">' + esc(t("gl_g_noarea")) + "</option>" + areas().map(function (a) { return "<option" + (g.area === a ? " selected" : "") + ">" + esc(a) + "</option>"; }).join("") + "</select></label>" +
      '<label class="gl-fld"><span>' + esc(t("gl_g_parent")) + '</span><select id="glg-parent" class="input"></select></label></div>' +
      (S.num ? '<fieldset class="gl-num"><legend>' + esc(t("gl_n_title")) + '</legend><label class="gl-fld"><span>' + esc(t("gl_n_what")) + '</span><select id="glg-metric" class="input"><option value="">' + esc(t("gl_n_none")) + "</option>" + METRICS.map(function (m) { return '<option value="' + m + '"' + (g.metric === m ? " selected" : "") + ">" + esc(t(m === "orders" ? "gl_n_orders_w" : "gl_n_" + m)) + "</option>"; }).join("") + "</select></label>" +
        '<div id="glg-num" class="gl-fr' + (g.metric ? "" : " hidden") + '"><label class="gl-fld"><span>' + esc(t("gl_n_target")) + '</span><input id="glg-target" class="input" type="text" inputmode="decimal" autocomplete="off" value="' + (g.target ? esc(c.numStr(g.target)) : "") + '"></label>' +
        '<label class="gl-fld' + (g.metric === "orders" ? " hidden" : "") + '" id="glg-cur-w"><span>' + esc(t("gl_n_cur")) + '</span><select id="glg-cur" class="input"></select></label>' +
        '<label class="gl-fld"><span>' + esc(t("gl_n_since")) + '</span><input id="glg-since" class="input" type="date" value="' + esc(g.since || today().slice(0, 8) + "01") + '"></label></div></fieldset>' : "") +
      '<label class="gl-fld"><span>' + esc(t("gl_why")) + '</span><textarea id="glg-why" class="input" rows="2" maxlength="2000" placeholder="' + esc(t("gl_g_why_ph")) + '">' + esc(g.why || "") + "</textarea></label>" +
      '<label class="gl-fld"><span>' + esc(t("gl_g_strategy")) + '</span><textarea id="glg-strategy" class="input" rows="4" maxlength="4000" placeholder="' + esc(t("gl_g_strategy_ph")) + '">' + esc(g.strategy || "") + "</textarea></label>" +
      '<div class="gl-dacts">' + (id ? '<button type="button" class="btn gl-danger" data-gd="delete">' + esc(t("gl_delete")) + "</button>" : "") +
      '<span class="gl-sp"></span><button type="button" class="btn" data-gd="cancel">' + esc(t("gl_cancel")) + '</button><button type="submit" class="btn btn-primary">' + esc(t("gl_save")) + '</button></div><p class="gl-msg" id="glf-msg"></p>';
    fillParent(g.parent_id);
    if (S.num) {
      c.fillCurrencySelect($("#glg-cur"), g.metric_cur || (state.ws && state.ws.default_client_currency) || ((state.orders || [])[0] || {}).client_currency || "KGS");
      $("#glg-metric").addEventListener("change", function () { $("#glg-num").classList.toggle("hidden", !this.value); $("#glg-cur-w").classList.toggle("hidden", this.value === "orders"); });
    }
    d.showModal();
    if (!id) setTimeout(function () { var i = document.getElementById("glg-title"); if (i) i.focus(); }, 30);
  }
  async function submitGoal(d) {
    var title = $("#glg-title").value.trim();
    if (!title) { err(t("gl_g_need")); return; }
    var row0 = { title: title, horizon: $("#glg-h").value, due: $("#glg-due").value || null, area: $("#glg-area").value || null, parent_id: $("#glg-parent").value || null, why: $("#glg-why").value.trim() || null, strategy: $("#glg-strategy").value.trim() || null };
    if (S.num) {
      var m = $("#glg-metric").value, tg = c.parseNum($("#glg-target").value);
      if (m && !(tg > 0 && tg < 1e13)) { err(t("gl_n_need")); $("#glg-target").focus(); return; }
      var had = S.dlg.id && goal(S.dlg.id), keep = had && had.metric && had.metric_ws;
      Object.assign(row0, m ? { metric: m, target: tg, metric_cur: m === "orders" ? null : $("#glg-cur").value, metric_ws: keep || (state.ws && state.ws.id) || null, since: $("#glg-since").value || today() } : { metric: null, target: null, metric_cur: null, metric_ws: null, since: null });
    }
    var r = await saveGoal(S.dlg.id, row0);
    if (r) { if (r.metric) S.peak = r.id; d.close(); render(); }
  }
  function openBoardDlg(id, preset) {
    preset = preset || {};
    var b = id ? brd(id) : { title: preset.tpl ? t("gl_tpl_" + preset.tpl) : "", color: preset.color || "red", goal_id: preset.goal || null };
    if (!b) return;
    var d = dlg(), f = d.querySelector("form");
    S.dlg = { kind: "board", id: id || null };
    f.innerHTML = "<h2>" + esc(t(id ? "gl_board" : "gl_board_new")) + "</h2>" +
      '<label class="gl-fld"><span>' + esc(t("gl_b_title")) + '</span><input id="glb-title" class="input" maxlength="100" autocomplete="off" placeholder="' + esc(t("gl_b_title_ph")) + '" value="' + esc(b.title) + '"></label>' +
      (id || preset.tpl ? "" : '<label class="gl-fld gl-plan"><span>' + esc(t("gl_b_plan_l")) + '</span><textarea id="glb-plan" class="input" rows="5" maxlength="30000" placeholder="' + esc(t("gl_b_plan_ph")) + '"></textarea></label><p class="gl-meta gl-plan-got" id="glb-got" aria-live="polite">' + esc(t("gl_ac_hint")) + "</p>") +
      '<fieldset class="gl-fld gl-colors"><legend>' + esc(t("gl_b_color")) + "</legend><div>" + COLORS.map(function (k) { return '<label class="gl-swl"><input type="radio" name="glb-color" value="' + k + '"' + (b.color === k ? " checked" : "") + '><i class="gl-sw lg gl-c-' + k + '"></i><span class="sr-only">' + k + "</span></label>"; }).join("") + "</div></fieldset>" +
      '<label class="gl-fld"><span>' + esc(t("gl_b_goal")) + '</span><select id="glb-goal" class="input"><option value="">' + esc(t("gl_f_nogoal")) + "</option>" + goalOptions(b.goal_id) + "</select></label>" +
      (id ? "" : '<label class="gl-fld"><span>' + esc(t("gl_b_tpl")) + '</span><select id="glb-tpl" class="input"><option value="">' + esc(t("gl_b_tpl_empty")) + "</option>" + TPL.map(function (p) { return '<option value="' + p[0] + '"' + (preset.tpl === p[0] ? " selected" : "") + ">" + esc(t("gl_tpl_" + p[0])) + " — " + esc(t("gl_tpl_" + p[0] + "_lists").split("|").join(" · ")) + "</option>"; }).join("") + "</select></label>") +
      '<div class="gl-dacts">' + (id ? (b.archived ? '<button type="button" class="btn" data-gd="board-unarchive">' + esc(t("gl_b_restore")) + '</button><button type="button" class="btn gl-danger" data-gd="board-delete">' + esc(t("gl_b_delete")) + "</button>" : '<button type="button" class="btn" data-gd="board-archive">' + esc(t("gl_b_archive_btn")) + "</button>") : "") +
      '<span class="gl-sp"></span><button type="button" class="btn" data-gd="cancel">' + esc(t("gl_cancel")) + '</button><button type="submit" class="btn btn-primary">' + esc(t(id ? "gl_save" : "gl_b_create")) + '</button></div><p class="gl-msg" id="glf-msg"></p>';
    d.showModal();
    if (!id) setTimeout(function () { var i = document.getElementById("glb-title"); if (i) { i.focus(); i.select(); } }, 30);
  }
  async function submitBoard(d) {
    var title = $("#glb-title").value.trim();
    if (!title) { err(t("gl_b_need")); return; }
    var ck = d.querySelector('input[name="glb-color"]:checked');
    var row0 = { title: title, color: ck ? ck.value : "red", goal_id: $("#glb-goal").value || null };
    if (S.dlg.id) { var r = await saveBoard(S.dlg.id, row0); if (r) d.close(); return; }
    var tpl = $("#glb-tpl").value || null, plan = K.parse(($("#glb-plan") || {}).value, parseOpts(""));
    d.close();
    await createBoard(row0, tpl, plan.cards || plan.heads ? plan : null);
  }
  function openListDlg(id) {
    var l = lst(id); if (!l) return;
    var ls = boardLists(l.board_id), i = ls.indexOf(l), n = S.tasks.filter(function (x) { return x.list_id === id; }).length;
    var d = dlg(), f = d.querySelector("form");
    S.dlg = { kind: "list", id: id };
    f.innerHTML = "<h2>" + esc(t("gl_list")) + "</h2>" +
      '<label class="gl-fld"><span>' + esc(t("gl_list_title")) + '</span><input id="gll-title" class="input" maxlength="100" autocomplete="off" value="' + esc(l.title) + '"></label>' +
      '<div class="gl-rowf"><button type="button" class="btn btn-sm" data-gd="list-left"' + (i <= 0 ? " disabled" : "") + ">" + esc(t("gl_list_left")) + '</button><button type="button" class="btn btn-sm" data-gd="list-right"' + (i >= ls.length - 1 ? " disabled" : "") + ">" + esc(t("gl_list_right")) + "</button></div>" +
      (S.auto ? '<label class="gl-cb"><input type="checkbox" id="gll-done"' + (K.isDone(l) ? " checked" : "") + "> " + esc(t("gl_list_done")) + "</label>" : "") +
      (n ? '<p class="gl-meta">' + esc(t("gl_list_nonempty")) + "</p>" : "") +
      '<div class="gl-dacts"><button type="button" class="btn gl-danger" data-gd="list-delete"' + (n ? " disabled" : "") + ">" + esc(t("gl_list_delete")) + '</button><span class="gl-sp"></span><button type="button" class="btn" data-gd="cancel">' + esc(t("gl_cancel")) + '</button><button type="submit" class="btn btn-primary">' + esc(t("gl_save")) + '</button></div><p class="gl-msg" id="glf-msg"></p>';
    d.showModal();
  }
  async function submitList(d) {
    var title = $("#gll-title").value.trim();
    if (!title) { err(t("gl_b_need")); return; }
    var r = await saveRow("my_lists", "lists", S.dlg.id, Object.assign({ title: title }, $("#gll-done") ? { is_done: $("#gll-done").checked } : {}));
    if (r) d.close();
  }
  function openPicker() {
    var day = today();
    if (focusList(day).length >= FOCUS_MAX) { toast(t("gl_e_focus_full"), "error"); return; }
    var open = S.tasks.filter(function (x) { return x.col !== "done" && x.focus_date !== day; });
    var sqs = open.filter(function (x) { return SQ.is(x.board_id); }), sg = [];
    sqs.forEach(function (x) { var l = lst(x.list_id), g = sg.filter(function (y) { return y[2] === x.list_id; })[0]; if (!g) sg.push(g = [l && l.title !== SQ.NONE ? l.title : t("sq_title"), [], x.list_id, (l && l.pos) || 0]); g[1].push(x); });
    sg.sort(function (a, b) { return a[3] - b[3]; });
    var early = function (x) { return x.due && x.due <= day; };
    var plain = open.filter(function (x) { return !SQ.is(x.board_id); });
    var groups = [[t("gl_pick_g1"), open.filter(early)]].concat(["doing", "plan", "inbox"].map(function (k) { return [t("gl_c_" + k), plain.filter(function (x) { return x.col === k && !early(x); })]; }), sg.map(function (g) { return [g[0], g[1].filter(function (x) { return !early(x); })]; }));
    var d = dlg(), f = d.querySelector("form");
    S.dlg = { kind: "pick" };
    f.innerHTML = "<h2>" + esc(t("gl_pick_title")) + '</h2><p class="gl-lede">' + esc(t("gl_pick_hint")) + "</p>" +
      '<div class="gl-rowf"><input id="glp-new" class="input" maxlength="200" autocomplete="off" placeholder="' + esc(t("gl_pick_new")) + '"><button type="submit" class="btn btn-primary">' + esc(t("gl_to_focus")) + "</button></div>" +
      groups.map(function (g) { return g[1].length ? '<div class="gl-pg"><h4>' + esc(g[0]) + "</h4>" + (g[2] ? g[1] : g[1].sort(byDue)).map(function (x) { return '<button type="button" class="gl-pick" data-gd="pick" data-id="' + x.id + '"><b>' + esc(x.title) + "</b>" + way(x) + (boardChip(x) && !SQ.is(x.board_id) ? '<span class="gl-chips">' + boardChip(x) + "</span>" : "") + "</button>"; }).join("") + "</div>" : ""; }).join("") +
      (open.length ? "" : '<p class="gl-meta">' + esc(t("gl_pick_none")) + "</p>") +
      '<div class="gl-dacts"><span class="gl-sp"></span><button type="button" class="btn" data-gd="cancel">' + esc(t("gl_close")) + "</button></div>";
    d.showModal();
  }
  function armed(b, text) { if (b.hasAttribute("data-armed")) return true; b.setAttribute("data-armed", "1"); b.textContent = text; return false; }
  function qdPaint() { var v = ($("#glf-due") || {}).value || ""; document.querySelectorAll("#gl-dlg .gl-qdb").forEach(function (q) { q.setAttribute("aria-pressed", String(q.getAttribute("data-d") === v)); }); }
  function bindDialog(d) {
    var f = d.querySelector("form");
    f.addEventListener("input", function (e) { if (e.target.id === "glf-due") qdPaint();
      if (e.target.id === "glb-plan") { var p = K.parse(e.target.value, parseOpts("")), got = $("#glb-got"); got.textContent = p.cards || p.heads ? t("gl_b_plan_got", { l: p.heads || 1, c: p.cards }) : t("gl_ac_hint"); got.classList.toggle("ok", !!p.cards); } });
    f.addEventListener("submit", async function (e) {
      e.preventDefault(); if (!S.dlg) return;
      if (S.dlg.kind === "task") return submitTask(d);
      if (S.dlg.kind === "goal") return submitGoal(d);
      if (S.dlg.kind === "board") return submitBoard(d);
      if (S.dlg.kind === "list") return submitList(d);
      if (S.dlg.kind === "pick") {
        var v = $("#glp-new").value.trim(); if (!v) return;
        var day = today(), max = 0; focusList(day).forEach(function (y) { max = Math.max(max, y.focus_order || 0); });
        d.close(); await saveTask(null, withPos({ title: v.slice(0, 200), col: "plan", focus_date: day, focus_order: max + 1 }, "c:plan"));
      }
    });
    f.addEventListener("click", async function (e) {
      var b = e.target.closest("[data-gd]"); if (!b || !S.dlg) return;
      var a = b.getAttribute("data-gd"), id = S.dlg.id;
      if (a === "cancel") d.close();
      else if (a === "due") { $("#glf-due").value = b.getAttribute("data-d"); qdPaint(); }
      else if (a === "pick") { var r = await setFocus(b.getAttribute("data-id")); if (r) d.close(); }
      else if (a === "check-add") { var i = $("#glf-cnew"), v = i.value.trim(); if (v && S.dlg.check.length < 50) { S.dlg.check.push({ t: v.slice(0, 300), d: false }); i.value = ""; renderCheck(); i.focus(); } }
      else if (a === "check-del") { S.dlg.check.splice(Number(b.getAttribute("data-ci")), 1); renderCheck(); }
      else if (a === "lbl-new") { S.dlg.lnew = !S.dlg.lnew; renderLabels(); if (S.dlg.lnew) $("#glf-lname").focus(); }
      else if (a === "lbl-add") {
        var lc = f.querySelector('input[name="glf-lc"]:checked'), ln = $("#glf-lname").value.replace(/\s+/g, " ").trim().slice(0, 40), nl = { c: lc ? lc.value : LBL[0], n: ln };
        if (S.dlg.labels.length < LBL_MAX && !S.dlg.labels.some(function (l) { return l.c === nl.c && l.n === nl.n; })) S.dlg.labels.push(nl);
        $("#glf-lname").value = ""; S.dlg.lnew = false; renderLabels();
      }
      else if (a === "lbl-del") { S.dlg.labels.splice(Number(b.getAttribute("data-li")), 1); renderLabels(); }
      else if (a === "lbl-pick") { var qp = S.dlg.quick[Number(b.getAttribute("data-li"))]; if (qp && S.dlg.labels.length < LBL_MAX) S.dlg.labels.push({ c: qp.c, n: qp.n }); renderLabels(); }
      else if (a === "ics") { var x = task(id); if (x && x.due) icsDeadline(x.title, x.due, x.notes || ""); }
      else if (a === "delete") { if (!armed(b, t("gl_delete_sure"))) return; d.close(); if (S.dlg.kind === "goal") deleteGoal(id); else deleteTask(id); }
      else if (a === "board-archive") { d.close(); if (await saveBoard(id, { archived: true, starred: false }, true)) { S.board = null; render(); toast(t("gl_b_archived")); } }
      else if (a === "board-unarchive") { d.close(); saveBoard(id, { archived: false }); }
      else if (a === "board-delete") { if (!armed(b, t("gl_b_delete_sure"))) return; d.close(); deleteBoard(id); }
      else if (a === "list-left" || a === "list-right") { await moveList(id, a === "list-left" ? -1 : 1); openListDlg(id); }
      else if (a === "list-delete") { if (!armed(b, t("gl_delete_sure"))) return; d.close(); deleteList(id); }
    });
    f.addEventListener("change", function (e) {
      var el = e.target;
      if (el.hasAttribute("data-ci") && el.type === "checkbox") { S.dlg.check[Number(el.getAttribute("data-ci"))].d = el.checked; renderCheck(); }
      if (el.id === "glg-h") fillParent($("#glg-parent").value);
      if (el.id === "glf-board") { S.dlg.list = null; fillCols(); renderLabels(); }
      if (el.id === "glf-col") fillPos();
    });
    f.addEventListener("keydown", function (e) {
      if (e.key !== "Enter" || e.isComposing || e.keyCode === 229) return;
      var gd = e.target.id === "glf-cnew" ? "check-add" : e.target.id === "glf-lname" ? "lbl-add" : null;
      if (gd) { e.preventDefault(); var b = f.querySelector('[data-gd="' + gd + '"]'); if (b) b.click(); }
    });
  }

  // ---------- Главная платформы: «Фокус дня» ----------
  function homeRender() {
    var el = document.getElementById("home-focus"); if (!el) return;
    if (S.missing || !S.loaded || !state.me) { el.innerHTML = ""; return; }
    var f = focusList(today()).slice(0, FOCUS_MAX), dn = f.filter(function (x) { return x.col === "done"; }).length;
    el.innerHTML = '<section class="gl-home" aria-labelledby="gl-home-h"><div class="gl-ph"><h2 id="gl-home-h" class="home-h"><span class="gl-bsi">★</span>' + esc(t("gl_home_title")) + "</h2>" +
      (f.length ? '<span class="gl-meta">' + esc(t("gl_focus_done", { n: dn, m: Math.max(f.length, FOCUS_MAX) })) + "</span>" : "") + "</div>" +
      (f.length ? '<ul class="gl-list">' + f.map(function (x) { return "<li>" + checkBtn(x) + '<div class="gl-row-main"><span class="gl-t' + (x.col === "done" ? " is-done" : "") + '">' + esc(x.title) + "</span>" + way(x) + "</div><span></span></li>"; }).join("") + "</ul>" : '<p class="gl-empty">' + esc(t("gl_home_empty")) + "</p>") +
      '<div><button type="button" class="btn btn-sm" data-go-tab="goals">' + esc(t(f.length ? "gl_home_open" : "gl_home_pick")) + "</button></div></section>";
  }
  var homeBound = false;
  async function home() {
    var el = document.getElementById("home-focus"); if (!el || !db() || !state.me) return;
    if (!homeBound) {
      homeBound = true;
      el.addEventListener("click", function (e) { var b = e.target.closest('[data-gl="done"]'); if (b) toggleDone(b.getAttribute("data-id")); });
    }
    if (state.me.id !== S.uid) { S.uid = state.me.id; S.loaded = false; S.goals = []; S.tasks = []; S.boards = []; S.lists = []; S.days = {}; S.doneOld = 0; S.hist = []; SQ.reset(); }
    homeRender();
    if (!S.loading) await load();
  }

  // ---------- отрисовка и события ----------
  var VIEWS = [["today", "sun"], ["square", "grid"], ["goals", "target"], ["boards", "board"], ["calendar", "calendar"]], shown = null;
  function render() {
    homeRender(); if (S.dragOff) S.dragOff();
    var nav = $("#gl-nav"), body = $("#gl-body"); if (!nav || !body || state.tab !== "goals") return;
    if (nav.getAttribute("data-v") !== S.view + "|" + t("gl_v_today")) {
      nav.setAttribute("data-v", S.view + "|" + t("gl_v_today"));
      nav.innerHTML = VIEWS.map(function (v) { return '<button type="button" class="gl-tab" data-gl="view" data-v="' + v[0] + '" aria-pressed="' + (S.view === v[0]) + '">' + U.icon(v[1], 20) + "<span>" + esc(t("gl_v_" + v[0])) + "</span></button>"; }).join("");
    }
    var ae = document.activeElement, keep = null;
    if (ae && ae.id && body.contains(ae) && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) keep = { id: ae.id, v: ae.value };
    var row0 = body.querySelector(".gl-lrow"), left = row0 && shown === "boards|" + S.board ? row0.scrollLeft : 0, sw0 = body.querySelector(".gl-colswitch"), sl = sw0 ? sw0.scrollLeft : 0;
    if (S.missing) body.innerHTML = '<p class="state-box">' + esc(t("gl_missing")) + "</p>";
    else if (!S.loaded) body.innerHTML = '<p class="state-box">' + esc(t("loading")) + "</p>";
    else body.innerHTML = (T.running && S.view !== "today" ? '<button type="button" class="gl-tmini" data-gl="view" data-v="today">' + U.icon("clock", 18) + '<b id="gl-clock">' + mmss(remaining()) + "</b><span>" + esc((T.taskId && task(T.taskId) || {}).title || t("gl_timer")) + "</span></button>" : "") + (S.view === "boards" ? renderBoards() : S.view === "square" ? SQ.render() : S.view === "goals" ? renderGoals() : S.view === "calendar" ? renderCal() : renderToday());
    S.calDir = ""; peakView(); heroView();
    if (keep) { var el = document.getElementById(keep.id); if (el) { el.value = keep.v; el.focus(); } }
    body.querySelectorAll(".gl-grow").forEach(grow);
    $("#tab-goals").classList.toggle("in-board", S.view === "boards" && !!S.board); body.classList.toggle("gl-board-on", S.view === "boards" && !!S.board);
    // после отметки или переноса доска остаётся там, куда её прокрутили
    var lr = body.querySelector(".gl-lrow"), sw = body.querySelector(".gl-colswitch"); if (sw) sw.scrollLeft = sl;
    if (lr) { lr.scrollLeft = left; lr.addEventListener("scroll", function () { listPaint(lr); }, { passive: true }); listPaint(lr); }
    // плавно появляется только новый экран; отметки и правки внутри него не «моргают»
    var key = S.view === "boards" ? "boards|" + S.board : S.view;
    if (S.loaded && shown !== key) { shown = key; body.classList.remove("gl-in"); void body.offsetWidth; body.classList.add("gl-in"); }
  }
  // какой список сейчас перед глазами — такая вкладка и выделена (телефон)
  function listPaint(lr) {
    var bs = document.querySelectorAll("#gl-body .gl-lswitch button"); if (!bs.length || !bs[0].offsetParent) return;
    var cols = lr.querySelectorAll(".gl-lcol"), best = 0, end = lr.scrollLeft + lr.clientWidth >= lr.scrollWidth - 4;
    cols.forEach(function (k, i) { if (k.offsetLeft - cols[0].offsetLeft <= lr.scrollLeft + lr.clientWidth * .4) best = i; });
    if (end && lr.scrollLeft > 0 && best < cols.length - 1 && cols[cols.length - 1].offsetLeft - lr.offsetLeft < lr.scrollLeft + lr.clientWidth * .5) best = cols.length - 1;
    bs.forEach(function (b, i) {
      if (b.getAttribute("aria-pressed") === String(i === best)) return;
      b.setAttribute("aria-pressed", String(i === best));
      if (i === best) b.parentNode.scrollLeft = b.offsetLeft - b.parentNode.offsetLeft - 24;
    });
  }
  // поле карточки: одна строка или сразу много; сроки, метки и повтор берутся из текста
  async function addFrom(k, raw) {
    var l = k.indexOf("l:") === 0 ? lst(k.slice(2)) : null, b = l && brd(l.board_id), p = K.parse(raw, parseOpts(l ? l.board_id : "")), pos = nextPos(k), cs = [];
    p.lists.forEach(function (g) { if (g.title && !g.cards.length) g.cards = [{ title: g.title }]; cs = cs.concat(g.cards); });
    var rows = cs.map(function (x, i) { var at = l ? { board: l.board_id, list: l.id, goal: b && b.goal_id, pos: pos + i } : { col: k.slice(2), goal: S.goalFilter, pos: pos + i }; return cardRow(l && K.isDone(l) ? Object.assign({}, x, { done: true }) : x, at); });
    S.flt = "";
    var n = await addCards(rows); render(); focusCompose();   // поле остаётся открытым для следующей карточки
    if (n > 1) toast(t("gl_ac_got", { n: n }));
  }
  function calGo(n) { S.calMonth = new Date(S.calMonth.getFullYear(), S.calMonth.getMonth() + n, 1); S.calDir = n < 0 ? "from-l" : "from-r"; render(); }
  function bind() {
    if (S.bound) return; S.bound = true;
    // поле карточки растёт вниз по мере набора; Enter — добавить (Shift+Enter не нужен: в названии одна строка), Esc — закрыть
    document.addEventListener("input", function (e) { if (e.target.classList && e.target.classList.contains("gl-grow")) grow(e.target); });
    document.addEventListener("keydown", function (e) {
      var el = e.target; if (!el.classList || !el.classList.contains("gl-grow")) return;
      if (e.isComposing || e.keyCode === 229) return;   // китайский ввод: Enter выбирает иероглиф
      if (e.key === "Enter") { e.preventDefault(); var f = el.form; if (f && f.getAttribute("data-gl-form")) f.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); else if (f && f.requestSubmit) f.requestSubmit(); }
      else if (e.key === "Escape" && el.form && el.form.getAttribute("data-gl-form") === "addcard") { e.preventDefault(); S.compose = null; render(); }
    });
    var root = $("#tab-goals"); if (!root) return;
    root.addEventListener("keydown", SQ.keydown);
    // календарь листается пальцем
    var tx = null;
    root.addEventListener("touchstart", function (e) { tx = e.touches.length === 1 && e.target.closest(".gl-cal") ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }, { passive: true });
    root.addEventListener("touchend", function (e) { if (!tx) return; var p = e.changedTouches[0], dx = p.clientX - tx.x, dy = p.clientY - tx.y; tx = null; if (Math.abs(dx) > 56 && Math.abs(dx) > Math.abs(dy) * 1.6) calGo(dx > 0 ? -1 : 1); }, { passive: true });
    root.addEventListener("click", function (e) {
      var q = e.target.closest("[data-sq]"); if (q && root.contains(q)) { SQ.click(q); return; }
      var hb = e.target.closest("[data-hr]"); if (hb && root.contains(hb)) { U.hero.click(hb); return; }
      var b = e.target.closest("[data-gl]"); if (!b || !root.contains(b)) return;
      var a = b.getAttribute("data-gl"), id = b.getAttribute("data-id"), x;
      if (a === "view") { var v = b.getAttribute("data-v"); if (v === "boards" && S.view === "boards") S.board = null; S.view = v; render(); }
      else if (a === "goal-square") { var gq = goal(id), sb = goalSq(id); if (sb) SQ.show(sb.id); else if (gq) SQ.create(gq.title, gq.id); }
      else if (a === "compose") { S.compose = b.getAttribute("data-k"); render(); focusCompose(); }
      else if (a === "compose-close") { S.compose = null; render(); }
      else if (a === "pick") openPicker();
      else if (a === "done") toggleDone(id);
      else if (a === "focus") setFocus(id).then(function (r) { if (r) toast(t("gl_focused")); });
      else if (a === "unfocus") saveTask(id, { focus_date: null });
      else if (a === "timer-task") { if (T.running && T.taskId !== id) { T.left = remaining(); T.running = false; } T.taskId = id; saveTimer(); timerStart(); }
      else if (a === "preset") { T.dur = Number(b.getAttribute("data-m")); T.left = T.dur * 60; saveTimer(); render(); }
      else if (a === "timer") { if (T.running) timerPause(); else timerStart(); }
      else if (a === "timer-finish") timerDone(Math.floor((T.dur * 60 - remaining()) / 60), true);
      else if (a === "edit-task") openTask(id);
      else if (a === "new-task") openTask(null, { col: b.getAttribute("data-col"), goal: b.getAttribute("data-goal") || (S.board === "main" ? S.goalFilter : "") || null, due: b.getAttribute("data-due"), board: b.getAttribute("data-board") });
      else if (a === "edit-goal") openGoal(id);
      else if (a === "new-goal") openGoal(null, { h: b.getAttribute("data-h"), parent: b.getAttribute("data-parent") });
      else if (a === "peak") { S.peak = id; render(); }
      else if (a === "goal-done") { var g = goal(id); if (g) saveGoal(id, { status: g.status === "done" ? "active" : "done" }); }
      else if (a === "ics-goal") { var gg = goal(id); if (gg && gg.due) icsDeadline(t("gl_hz_" + gg.horizon) + ": " + gg.title, gg.due, [gg.why, gg.strategy].filter(Boolean).join("\n\n")); }
      else if (a === "attn") { var ak = b.getAttribute("data-k"); S.attn = S.attn === ak ? "" : ak; render(); }
      else if (a === "over-fix") overFix();
      else if (a === "plan-day") { b.disabled = true; planDay().then(function () { b.disabled = false; }); }
      else if (a === "flt") { S.flt = b.getAttribute("data-k"); render(); }
      else if (a === "more") { var mk = b.getAttribute("data-k"); S.more[mk] = !S.more[mk]; render(); }
      else if (a === "move-next") moveNext(id);
      else if (a === "golist") { var gl = root.querySelector('.gl-lcol[data-slot="' + id + '"]'), lr = gl && gl.parentNode; if (lr) b.parentNode.querySelectorAll("button").forEach(function (o) { o.setAttribute("aria-pressed", String(o === b)); }); if (lr) lr.scrollTo({ left: gl.offsetLeft - lr.querySelector(".gl-lcol").offsetLeft, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
      else if (a === "home") { S.board = null; render(); }
      else if (a === "open-board") openBoard(id);
      else if (a === "new-board") openBoardDlg(null, { goal: b.getAttribute("data-goal") });
      else if (a === "tpl") { var k = b.getAttribute("data-k"), p = TPL.filter(function (z) { return z[0] === k; })[0]; openBoardDlg(null, { tpl: k, color: p && p[1] }); }
      else if (a === "edit-board") openBoardDlg(id);
      else if (a === "star") { x = brd(id); if (x) saveBoard(id, { starred: !x.starred }); }
      else if (a === "unarchive") saveBoard(id, { archived: false });
      else if (a === "board-delete") { if (armed(b, t("gl_b_delete_sure"))) deleteBoard(id); }
      else if (a === "edit-list") openListDlg(id);
      else if (a === "calday") { S.calSel = b.getAttribute("data-d"); var dd = parseYmd(S.calSel); if (dd.getMonth() !== S.calMonth.getMonth()) S.calMonth = new Date(dd.getFullYear(), dd.getMonth(), 1); render(); }
      else if (a === "calprev" || a === "calnext") calGo(a === "calprev" ? -1 : 1);
      else if (a === "caltoday") { var n = new Date(); S.calMonth = new Date(n.getFullYear(), n.getMonth(), 1); S.calSel = today(); render(); }
      else if (a === "ics-daily") icsDaily();
    });
    root.addEventListener("change", function (e) { if (e.target.getAttribute("data-gl-change") === "square") { SQ.show(e.target.value); return; } if (e.target.getAttribute("data-gl-change") === "filter") { S.goalFilter = e.target.value; render(); } });
    root.addEventListener("input", function (e) { if (e.target.getAttribute("data-gl-input") === "q") { S.q = e.target.value; render(); } });
    root.addEventListener("submit", function (e) {
      if (e.target.getAttribute("data-hr-form")) { e.preventDefault(); U.hero.submit(e.target); return; }
      var kind = e.target.getAttribute("data-gl-form"); if (!kind) return; e.preventDefault();
      var i = e.target.querySelector("input, textarea"), raw = i.value, v = raw.replace(/\s+/g, " ").trim(); if (!v) { i.focus(); return; } i.value = "";
      if (i.classList.contains("gl-grow")) grow(i);
      if (kind === "square") SQ.create(v, null);
      else if (kind === "quick") saveTask(null, withPos({ title: v.slice(0, 200), col: "inbox" }, "c:inbox")).then(function (r) { if (r) toast(t("gl_quick_ok")); });
      else if (kind === "addcard") addFrom(e.target.getAttribute("data-k") || "", raw);
      else if (kind === "addlist" && S.board && S.board !== "main") addList(S.board, v);
    });
    root.addEventListener("keydown", function (e) { if (e.key === "Enter" && e.target.classList && e.target.classList.contains("gl-card")) { e.preventDefault(); openTask(e.target.getAttribute("data-id")); } });
    // Перетаскивание как в Trello: полоска показывает, куда встанет карточка — в другой список и на любое место
    function dropZone(e) { return e.target.closest && e.target.closest(".gl-col[data-col], .gl-col[data-list]"); }
    function marker() { var m = document.getElementById("gl-dropm"); if (!m) { m = document.createElement("div"); m.id = "gl-dropm"; m.className = "gl-dropm"; m.setAttribute("aria-hidden", "true"); } return m; }
    function unmark() { var m = document.getElementById("gl-dropm"); if (m) m.remove(); root.querySelectorAll(".gl-col.over").forEach(function (z) { z.classList.remove("over"); }); }
    function ordered(col) { return !S.flt && col.getAttribute("data-col") !== "done" && !K.isDone(lst(col.getAttribute("data-list"))); }   // «Сделано» на основной доске идёт по времени
    function place(col, y) {
      var m = marker(); if (!ordered(col)) { m.remove(); return; }
      var cards = [].slice.call(col.querySelectorAll(".gl-card:not(.dragging)")), before = null;
      for (var i = 0; i < cards.length; i++) { var r = cards[i].getBoundingClientRect(); if (y < r.top + r.height / 2) { before = cards[i]; break; } }
      var ref = before || (cards.length ? cards[cards.length - 1].nextSibling : col.querySelector(".gl-addc, .gl-addf"));
      if (ref === m) return;
      if (ref) col.insertBefore(m, ref); else col.appendChild(m);
    }
    root.addEventListener("dragstart", function (e) { var k = e.target.closest && e.target.closest(".gl-card"); if (!k) return; e.dataTransfer.setData("text/plain", k.getAttribute("data-id")); e.dataTransfer.effectAllowed = "move"; setTimeout(function () { k.classList.add("dragging"); }, 0); });
    root.addEventListener("dragend", function (e) { var k = e.target.closest && e.target.closest(".gl-card"); if (k) k.classList.remove("dragging"); unmark(); });
    root.addEventListener("dragover", function (e) {
      var col = dropZone(e); if (!col) return; e.preventDefault();
      root.querySelectorAll(".gl-col.over").forEach(function (z) { if (z !== col) z.classList.remove("over"); }); col.classList.add("over");
      if (S.ext) place(col, e.clientY);
    });
    root.addEventListener("drop", function (e) { var col = dropZone(e); if (!col) return; e.preventDefault(); dropOn(col, e.dataTransfer.getData("text/plain")); });
    function dropOn(col, id) {
      var x = task(id), lid = col.getAttribute("data-list"), ck = col.getAttribute("data-col"), m = document.getElementById("gl-dropm"), ids = [], patch = {};
      if (x && m && m.parentNode === col) [].forEach.call(col.children, function (k) { if (k === m) ids.push(id); else if (k.classList.contains("gl-card") && k.getAttribute("data-id") !== id) ids.push(k.getAttribute("data-id")); });
      unmark(); if (!x) return;
      if (lid) { var l = lst(lid); if (!l) return; if (x.list_id !== lid) { patch.board_id = l.board_id; patch.list_id = lid; } }
      else if (x.col !== ck) patch.col = ck;
      if (!ids.length || !ordered(col)) { if (Object.keys(patch).length) saveTask(id, S.ext ? withPos(patch, lid ? "l:" + lid : "c:" + ck) : patch); return; }
      dropCard(id, patch, ids);
    }
    // Палец: подержать карточку — и вести. У края доска сама листается к соседнему списку
    var D = null;
    function dragStop() { document.querySelectorAll(".gl-ghost").forEach(function (g) { g.remove(); }); if (!D) return; clearTimeout(D.timer); cancelAnimationFrame(D.raf); if (D.ghost) D.ghost.remove(); if (D.el) D.el.classList.remove("dragging"); if (D.row) D.row.classList.remove("drag"); document.documentElement.classList.remove("gl-dragging"); D = null; }
    function dragMove() {
      D.ghost.style.transform = "translate(" + (D.x - D.dx) + "px," + (D.y - D.dy) + "px) rotate(2deg)";
      var at = document.elementFromPoint(D.x, D.y), col = at && at.closest && at.closest(".gl-col[data-col], .gl-col[data-list]");
      if (col === D.col && !col) return;
      if (col !== D.col) { root.querySelectorAll(".gl-col.over").forEach(function (z) { z.classList.remove("over"); }); if (col) col.classList.add("over"); else unmark(); D.col = col; }
      if (col && S.ext) place(col, D.y);
    }
    function dragEdge() {
      if (!D || !D.on) return; var w = window.innerWidth, h = window.innerHeight, sx = D.x < 46 ? -1 : D.x > w - 46 ? 1 : 0, sy = D.y < 130 ? -8 : D.y > h - 120 ? 8 : 0;
      // у края — по одному списку с паузой: легко остановиться на нужном
      if (sx && D.row && Date.now() > (D.next || 0)) { var one = D.row.querySelector(".gl-lcol"); D.next = Date.now() + 750; if (one) D.row.scrollBy({ left: sx * (one.offsetWidth + 12), behavior: "smooth" }); }
      if (!sx) D.next = 0; if (sy) window.scrollBy(0, sy); if (sx || sy) dragMove();
      D.raf = requestAnimationFrame(dragEdge);
    }
    root.addEventListener("touchstart", function (e) {
      dragStop(); var k = e.touches.length === 1 && e.target.closest(".gl-board-on .gl-card"); if (!k || e.target.closest(".gl-check, .gl-next")) return;
      var p = e.touches[0]; k.addEventListener("touchend", dragEnd); k.addEventListener("touchcancel", dragOff); D = { el: k, id: k.getAttribute("data-id"), x: p.clientX, y: p.clientY, x0: p.clientX, y0: p.clientY, on: false };
      D.timer = setTimeout(function () {
        if (!D || !document.contains(k)) return; var r = k.getBoundingClientRect(), g = k.cloneNode(true);
        g.className += " gl-ghost"; g.removeAttribute("data-gl"); g.style.width = r.width + "px"; document.body.appendChild(g);
        D.on = true; D.ghost = g; D.dx = D.x0 - r.left; D.dy = D.y0 - r.top; D.row = k.closest(".gl-lrow"); D.row.classList.add("drag"); k.classList.add("dragging"); document.documentElement.classList.add("gl-dragging");
        try { if (navigator.userActivation && navigator.userActivation.hasBeenActive) navigator.vibrate(12); } catch (_) { /* не везде есть */ }
        dragMove(); dragEdge();
      }, 280);
    }, { passive: true });
    root.addEventListener("touchmove", function (e) {
      if (!D) return; var p = e.touches[0]; D.x = p.clientX; D.y = p.clientY;
      if (!D.on) { if (Math.abs(D.x - D.x0) > 9 || Math.abs(D.y - D.y0) > 9) dragStop(); return; }   // это прокрутка, а не перенос
      if (e.cancelable) e.preventDefault(); dragMove();
    }, { passive: false });
    function dragEnd(e) { if (!D) return; if (!D.on) { dragStop(); return; } if (e.cancelable) e.preventDefault(); var col = D.col, id = D.id; dragStop(); if (col) dropOn(col, id); else unmark(); }
    function dragOff() { dragStop(); unmark(); }
    S.dragOff = function () { if (D) dragOff(); };   // экран перерисовали или ушли из раздела — поднятая карточка не должна остаться поверх
    window.addEventListener("hashchange", S.dragOff); window.addEventListener("blur", S.dragOff); document.addEventListener("visibilitychange", S.dragOff);
    root.addEventListener("contextmenu", function (e) { if (D) e.preventDefault(); });
  }

  function open() {
    bind();
    var uid = state.me && state.me.id;
    if (uid !== S.uid) { S.uid = uid; S.loaded = false; S.goals = []; S.tasks = []; S.boards = []; S.lists = []; S.days = {}; S.doneOld = 0; S.hist = []; S.board = null; SQ.reset(); shown = null; }   // другой человек на том же устройстве
    render();
    if (!S.loading) load();
  }

  U.goals = { open: open, home: home, rerender: render };
})(window.ULA);
