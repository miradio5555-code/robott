// =====================================================
// ULA FACTORY — «Мои цели» → «Квадрат»: японский метод постановки целей (мандала 9×9, метод Харады).
// В центре — главная цель, вокруг 8 направлений, у каждого направления 8 действий: всего 64 шага.
//
// ГДЕ ЛЕЖАТ ДАННЫЕ. Новых таблиц нет (файлы 72 и 79): квадрат — это доска my_boards, направление — список my_lists
// с номером pos 9001…9008 (по этому номеру квадрат и отличается от обычной доски), действие — задача my_tasks
// с местом pos 1…8. Поэтому действие можно взять в «Фокус дня», запустить на него таймер, поставить срок и увидеть в календаре.
// Пустое направление хранится как «—»: базе нужно непустое название.
//
// Запись: клетка меняется на экране сразу, в базу уходит по очереди (у каждой клетки своя). Не сохранилось — клетка
// подсвечена, текст остаётся в ней, его можно сохранить ещё раз.
// Подключается перед goals.js, который вызывает ULA.goalSquare(ctx).
// =====================================================
(function (U) {
  "use strict";
  U.goalSquare = function (X) {
    var S = X.S, esc = X.esc, icon = U.icon;
    var BASE = 9000, NONE = "—", MAX = 48;
    var RING = [[0, 0], [0, 1], [0, 2], [1, 2], [2, 2], [2, 1], [2, 0], [1, 0]];   // номера 1…8 по часовой стрелке
    var Q = { id: null, sel: 1, cell: null, wait: {}, bad: {}, chain: {}, pop: null, make: false };

    // ---------- данные ----------
    function dirNo(l) { var n = (l && l.pos || 0) - BASE; return n >= 1 && n <= 8 ? n : 0; }
    function is(bid) { return !!bid && S.lists.some(function (l) { return l.board_id === bid && dirNo(l); }); }
    function all() { return S.boards.filter(function (b) { return !b.archived && is(b.id); }); }
    function cur() { var a = all(); return a.filter(function (b) { return b.id === Q.id; })[0] || a.slice().sort(function (x, y) { return String(y.viewed_at || "").localeCompare(String(x.viewed_at || "")); })[0] || null; }
    function dirList(b, k) { return S.lists.filter(function (l) { return l.board_id === b.id && dirNo(l) === k; })[0] || null; }
    // действия направления по местам 1…8; если место занято или не указано, задача встаёт на первое свободное
    function acts(b, k) {
      var l = dirList(b, k), out = [null, null, null, null, null, null, null, null], rest = [];
      if (!l) return out;
      S.tasks.filter(function (x) { return x.list_id === l.id; }).sort(X.byPos).forEach(function (x) { var p = x.pos; if (p >= 1 && p <= 8 && p === Math.floor(p) && !out[p - 1]) out[p - 1] = x; else rest.push(x); });
      rest.forEach(function (x) { var i = out.indexOf(null); if (i !== -1) out[i] = x; });
      return out;
    }
    function key(b, cell) { return b.id + "|" + cell; }
    function parse(cell) { var m = /^(m|d|a)(\d)?-?(\d)?$/.exec(cell); return { t: m[1], k: Number(m[2] || 0), n: Number(m[3] || 0) }; }
    function saved(b, cell) {
      var p = parse(cell);
      if (p.t === "m") return b.title;
      if (p.t === "d") { var l = dirList(b, p.k); return l && l.title !== NONE ? l.title : ""; }
      var x = acts(b, p.k)[p.n - 1]; return x ? x.title : "";
    }
    function val(b, cell) { var w = Q.wait[key(b, cell)]; return w == null ? saved(b, cell) : w; }
    function order() { var o = ["m"], k, n; for (k = 1; k <= 8; k++) o.push("d" + k); for (k = 1; k <= 8; k++) for (n = 1; n <= 8; n++) o.push("a" + k + "-" + n); return o; }
    function count(b) {
      var r = { d: 0, a: 0, done: 0, by: [] };
      for (var k = 1; k <= 8; k++) {
        var f = 0, dn = 0, xs = acts(b, k); if (val(b, "d" + k)) r.d++;
        for (var n = 1; n <= 8; n++) { if (val(b, "a" + k + "-" + n)) f++; if (xs[n - 1] && xs[n - 1].col === "done") dn++; }
        r.a += f; r.done += dn; r.by[k] = { f: f, dn: dn };
      }
      return r;
    }
    function nextEmpty(b) { return order().filter(function (cell) { return !val(b, cell); })[0] || null; }
    // метка направления у действия в общих списках
    function chip(x) { var l = S.lists.filter(function (y) { return y.id === x.list_id; })[0], k = dirNo(l); return k && l.title !== NONE ? '<span class="gl-chip brd sq-k' + k + '"><i class="gl-sw sq-sw"></i>' + esc(l.title) + "</span>" : ""; }
    // путь действия для «Фокуса дня»: направление → главная цель
    function trail(x) {
      if (!x || !is(x.board_id)) return "";
      var b = S.boards.filter(function (y) { return y.id === x.board_id; })[0], l = S.lists.filter(function (y) { return y.id === x.list_id; })[0]; if (!b) return "";
      return '<span class="gl-chain"><span>' + (l && l.title !== NONE ? esc(l.title) + "</span><i>→</i><span>" : "") + esc(b.title) + "</span></span>";
    }

    // ---------- запись ----------
    function commit(cell, text) {
      var b = cur(); if (!b) return;
      var was = val(b, cell), id = key(b, cell);
      // название длиннее 48 знаков могли дать в карточке задачи — его не обрезаем
      var v = String(text || "").replace(/\s+/g, " ").trim().slice(0, Math.max(MAX, was.length));
      if (v === was && !Q.bad[id]) return;
      if (cell === "m" && !v) { X.toast(X.t("sq_need_main"), "error"); return; }
      Q.wait[id] = v; delete Q.bad[id]; Q.pop = cell;
      Q.chain[id] = (Q.chain[id] || Promise.resolve()).then(function () { return write(b, cell, v, id); });
      X.render();
    }
    async function write(b, cell, v, id) {
      if (Q.wait[id] !== v) return;   // пока ждали очереди, написали новее — сохранит следующая запись
      var p = parse(cell), ok = null;
      try {
        if (p.t === "m") ok = await X.saveRow("my_boards", "boards", b.id, { title: v }, true);
        else if (p.t === "d") ok = await saveDir(b, p.k, v || NONE);
        else {
          var x = acts(b, p.k)[p.n - 1];
          if (x && v) ok = await X.saveTask(x.id, { title: v });
          else if (x) { X.deleteTask(x.id); ok = true; }
          else if (v) {
            var l = dirList(b, p.k) || await saveDir(b, p.k, NONE);
            if (l) ok = await X.saveTask(null, { title: v, col: "plan", board_id: b.id, list_id: l.id, goal_id: b.goal_id || null, pos: p.n });
          } else ok = true;
        }
      } catch (e) { ok = null; X.toast(X.t("gl_e_save"), "error"); }
      if (Q.wait[id] === v) { if (ok) delete Q.wait[id]; else Q.bad[id] = true; }
      X.render();
    }
    function saveDir(b, k, title) {
      var l = dirList(b, k);
      return l ? X.saveRow("my_lists", "lists", l.id, { title: title }, true) : X.saveRow("my_lists", "lists", null, { board_id: b.id, title: title, pos: BASE + k }, true);
    }
    var making = false;
    async function create(title, goalId) {
      title = String(title || "").replace(/\s+/g, " ").trim().slice(0, 100); if (!title || making) return;
      making = true;
      try {
        var b = await X.saveRow("my_boards", "boards", null, { title: title, color: "red", goal_id: goalId || null, viewed_at: new Date().toISOString() }, true);
        if (!b) return;
        var rows = RING.map(function (_, i) { return { board_id: b.id, title: NONE, pos: BASE + i + 1 }; });
        var r = await X.db().from("my_lists").insert(rows).select();
        if (r.error || !Array.isArray(r.data) || !r.data.length) {   // без направлений это была бы пустая доска — убираем её
          S.boards = S.boards.filter(function (y) { return y.id !== b.id; });
          await X.db().from("my_boards").delete().eq("id", b.id);
          X.fail(r.error || {}); X.render(); return;
        }
        S.lists = S.lists.concat(r.data);
        Q.id = b.id; Q.sel = 1; Q.make = false; S.view = "square"; X.render(); window.scrollTo(0, 0);
        openCell("d1");
      } finally { making = false; }
    }
    function show(id) {
      Q.id = id; Q.make = false; S.view = "square";
      var b = cur(); if (b) { b.viewed_at = new Date().toISOString(); X.db().from("my_boards").update({ viewed_at: b.viewed_at }).eq("id", b.id).then(function () {}); }
      X.render(); window.scrollTo(0, 0);
    }

    // ---------- экран ----------
    function label(b, cell) {
      var p = parse(cell);
      return p.t === "m" ? X.t("sq_main") : p.t === "d" ? X.t("sq_dir", { n: p.k }) : X.t("sq_act", { k: p.k, n: p.n });
    }
    function cellHtml(b, cell, r, col, xs) {
      var p = parse(cell), v = val(b, cell), x = p.t === "a" ? xs[p.k][p.n - 1] : null, done = x && x.col === "done", bad = Q.bad[key(b, cell)];
      var cls = "sq-c sq-" + p.t + (p.k ? " sq-k" + p.k : "") + (v ? " full" : "") + (done ? " done" : "") + (bad ? " bad" : "") + (Q.pop === cell ? " pop" : "") + (p.k === Q.sel ? " on" : "");
      var mark = p.t === "m" ? icon("target", 20) : p.t === "d" ? "<b>" + p.k + "</b>" : done ? icon("check", 16) : "<i></i>";
      return '<button type="button" class="' + cls + '" data-sq="cell" data-c="' + cell + '" data-r="' + r + '" data-col="' + col + '" aria-label="' + esc(label(b, cell) + ": " + (v || X.t("sq_empty")) + (done ? ", " + X.t("gl_f_done") : "")) + '"><span class="sq-m">' + mark + '</span><span class="sq-t">' + esc(v) + "</span></button>";
    }
    function gridHtml(b) {
      var xs = {}, html = ""; for (var k = 1; k <= 8; k++) xs[k] = acts(b, k);
      for (var br = 0; br < 3; br++) for (var bc = 0; bc < 3; bc++) {
        var no = 0; RING.forEach(function (q, i) { if (q[0] === br && q[1] === bc) no = i + 1; });
        html += '<div class="sq-b' + (no ? " sq-k" + no + (no === Q.sel ? " on" : "") : " sq-mid") + '">';
        for (var r = 0; r < 3; r++) for (var c = 0; c < 3; c++) {
          var pos = 0; RING.forEach(function (q, i) { if (q[0] === r && q[1] === c) pos = i + 1; });
          html += cellHtml(b, no ? (pos ? "a" + no + "-" + pos : "d" + no) : (pos ? "d" + pos : "m"), br * 3 + r, bc * 3 + c, xs);
        }
        html += "</div>";
      }
      return '<div class="sq-grid" role="group" aria-label="' + esc(X.t("sq_title")) + '">' + html + "</div>";
    }
    function meter(name, n, of, cls) {
      return '<div class="sq-meter ' + cls + '"><span>' + esc(name) + '</span><span class="gl-bar"><span style="width:' + Math.round(n / of * 100) + '%"></span></span><b>' + n + " / " + of + "</b></div>";
    }
    function dirPanel(b, c) {
      var k = Q.sel, xs = acts(b, k), d = X.today(), name = val(b, "d" + k), rows = "";
      for (var n = 1; n <= 8; n++) {
        var cell = "a" + k + "-" + n, v = val(b, cell), x = xs[n - 1];
        if (!v) { rows += '<li class="sq-add"><button type="button" data-sq="cell" data-c="' + cell + '"><span class="sq-plus">' + icon("plus", 16) + "</span>" + esc(X.t("sq_add_act", { n: n })) + "</button></li>"; continue; }
        rows += '<li class="' + (x && x.col === "done" ? "is-done" : "") + '">' + (x ? X.checkBtn(x) : '<span class="gl-check" aria-hidden="true"></span>') +
          '<div class="gl-row-main"><button type="button" class="gl-t" data-sq="cell" data-c="' + cell + '">' + esc(v) + "</button>" + (Q.bad[key(b, cell)] ? '<span class="sq-badmsg">' + esc(X.t("sq_unsaved")) + "</span>" : x && x.due ? '<div class="gl-chips">' + X.dueChip(x) + "</div>" : "") + "</div>" +
          (x && x.col !== "done" ? '<button type="button" class="gl-ibtn sq-star' + (x.focus_date === d ? " on" : "") + '" data-gl="' + (x.focus_date === d ? "unfocus" : "focus") + '" data-id="' + x.id + '" title="' + esc(X.t(x.focus_date === d ? "gl_unfocus" : "gl_to_focus")) + '" aria-label="' + esc(X.t(x.focus_date === d ? "gl_unfocus" : "gl_to_focus")) + '">★</button>' : "<span></span>") + "</li>";
      }
      var tabs = ""; for (var i = 1; i <= 8; i++) tabs += '<button type="button" class="sq-tab sq-k' + i + (c.by[i].f === 8 ? " full" : "") + '" data-sq="dir" data-k="' + i + '" aria-pressed="' + (i === k) + '" aria-label="' + esc(X.t("sq_dir", { n: i }) + (val(b, "d" + i) ? ": " + val(b, "d" + i) : "")) + '">' + i + "</button>";
      return '<section class="gl-panel sq-panel sq-k' + k + '"><div class="sq-tabs">' + tabs + '</div>' +
        '<div class="sq-ph"><button type="button" class="sq-name' + (name ? "" : " none") + '" data-sq="cell" data-c="d' + k + '">' + esc(name || X.t("sq_name_dir")) + icon("edit", 16) + '</button><span class="gl-meta">' + esc(X.t("sq_dir_done", { d: c.by[k].dn, n: c.by[k].f })) + "</span></div>" +
        '<ul class="gl-list sq-list">' + rows + "</ul></section>";
    }
    function intro() {
      var gs = S.goals.filter(function (g) { return g.status !== "done" && (g.horizon === "5y" || g.horizon === "year") && !all().some(function (b) { return b.goal_id === g.id; }); }).slice(0, 4);
      var mini = ""; for (var i = 0; i < 9; i++) { var no = 0; RING.forEach(function (q, j) { if (q[0] * 3 + q[1] === i) no = j + 1; }); mini += '<i class="' + (no ? "sq-k" + no : "main") + '">' + (no || icon("target", 22)) + "</i>"; }
      return '<section class="gl-panel sq-intro"><div class="sq-mini" aria-hidden="true">' + mini + '</div><div class="sq-start"><h2>' + esc(X.t("sq_intro_h")) + '</h2><p class="gl-lede">' + esc(X.t("sq_intro_p")) + "</p>" +
        '<form data-gl-form="square"><label class="gl-fld" for="sq-main"><span>' + esc(X.t("sq_main")) + '</span></label><div class="gl-rowf"><input id="sq-main" class="input" maxlength="' + MAX + '" autocomplete="off" enterkeyhint="go" placeholder="' + esc(X.t("sq_ph_m")) + '"><button type="submit" class="btn btn-primary">' + esc(X.t("sq_create")) + "</button></div></form>" +
        (gs.length ? '<div class="sq-from"><span class="gl-meta">' + esc(X.t("sq_from_goals")) + '</span><div class="gl-chips">' + gs.map(function (g) { return '<button type="button" class="sq-idea" data-sq="from-goal" data-id="' + g.id + '">' + esc(g.title) + "</button>"; }).join("") + "</div></div>" : "") +
        '<ol class="sq-steps">' + [1, 2, 3].map(function (n) { return "<li>" + esc(X.t("sq_step" + n)) + "</li>"; }).join("") + "</ol>" +
        (all().length ? '<div><button type="button" class="btn btn-sm" data-sq="make-cancel">' + esc(X.t("gl_cancel")) + "</button></div>" : "") + "</div></section>";
    }
    function render() {
      if (!S.ext) return '<p class="state-box">' + esc(X.t("gl_missing")) + "</p>";
      var b = cur(); if (!b || Q.make) return intro();
      var c = count(b), nx = nextEmpty(b), sqs = all();
      var html = '<div class="sq-head"><div class="sq-ttl">' + (sqs.length > 1 ? '<select class="input" id="sq-pick" data-gl-change="square" aria-label="' + esc(X.t("sq_title")) + '">' + sqs.map(function (y) { return '<option value="' + y.id + '"' + (y.id === b.id ? " selected" : "") + ">" + esc(y.title) + "</option>"; }).join("") + "</select>" : "<h2>" + esc(val(b, "m")) + "</h2>") + "</div>" +
        '<div class="sq-acts">' + (nx ? '<button type="button" class="btn btn-primary btn-sm" data-sq="cell" data-c="' + nx + '">' + esc(X.t(c.d + c.a ? "sq_go_on" : "sq_begin")) + "</button>" : '<button type="button" class="btn btn-primary btn-sm" data-gl="pick">' + esc(X.t("sq_pick_day")) + "</button>") +
        '<details class="sq-more"><summary class="btn btn-sm" aria-label="' + esc(X.t("sq_more")) + '" title="' + esc(X.t("sq_more")) + '">' + icon("dots", 20) + '</summary><div class="sq-menu"><button type="button" data-sq="pic">' + icon("download", 18) + esc(X.t("sq_pic")) + '</button><button type="button" data-sq="make">' + icon("plus", 18) + esc(X.t("sq_new")) + '</button><button type="button" class="gl-danger" data-sq="del">' + icon("trash", 18) + "<span>" + esc(X.t("sq_del")) + "</span></button></div></details></div></div>";
      html += gridHtml(b) + '<div class="sq-below"><section class="gl-panel sq-sum">' + meter(X.t("sq_m_dirs"), c.d, 8, "a") + meter(X.t("sq_m_acts"), c.a, 64, "b") + meter(X.t("sq_m_done"), c.done, 64, "c") + '<p class="gl-meta">' + esc(X.t("sq_tip")) + "</p></section>" + dirPanel(b, c) + "</div>";
      Q.pop = null;
      return html;
    }
    // полоска на «Сегодня»: главная цель и сколько из 64 шагов сделано
    function strip() {
      if (!S.ext) return ""; var b = cur(), c = b && count(b);
      return '<button type="button" class="sq-strip" data-gl="view" data-v="square"><span class="sq-dot9" aria-hidden="true">' + "<i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i>" + '</span><span class="sq-stxt"><b>' + esc(b ? b.title : X.t("sq_promo_h")) + '</b><span class="gl-meta">' + esc(b ? X.t("sq_strip", { d: c.done, n: c.a }) : X.t("sq_promo_p")) + "</span></span>" + icon("chevron", 18) + "</button>";
    }

    // ---------- окно клетки ----------
    function ed() {
      var d = document.getElementById("sq-ed"); if (d) return d;
      d = document.createElement("dialog"); d.id = "sq-ed"; d.className = "gl-dlg sq-ed";
      d.innerHTML = '<form novalidate><div class="sq-eh"><span id="sq-elabel"></span><span id="sq-ecount" class="gl-meta"></span></div><textarea id="sq-etext" class="input" rows="2" maxlength="' + MAX + '" enterkeyhint="next" aria-labelledby="sq-elabel" aria-describedby="sq-ehint"></textarea>' +
        '<p id="sq-ehint" class="gl-meta"></p><div id="sq-eideas" class="sq-ideas"></div><div id="sq-eacts" class="sq-eacts"></div>' +
        '<div class="sq-enav"><button type="button" class="btn" data-se="prev"></button><button type="button" class="btn" data-se="ok"></button><button type="submit" class="btn btn-primary"></button></div></form>';
      document.body.appendChild(d);
      var ta = d.querySelector("textarea");
      function step(n) { var o = order(), i = o.indexOf(Q.cell) + n, was = Q.cell, main = ta.value.trim(); if (was === "m" && !main) { X.toast(X.t("sq_need_main"), "error"); return; } if (i < 0) return; if (i >= o.length) { shut(); return; } commit(was, ta.value); fill(o[i], n); }
      d.querySelector("form").addEventListener("submit", function (e) { e.preventDefault(); step(1); });
      // Сохраняем в тот же миг, когда окно закрывают: событие close браузер присылает с задержкой,
      // и за это время человек мог уже открыть другую клетку. Само close — запасной путь.
      function save() {
        var cell = Q.cell; Q.cell = null; if (!cell) return; commit(cell, ta.value);
        var back = document.querySelector('.sq-c[data-c="' + cell + '"]'); if (back) back.focus({ preventScroll: true });
      }
      function shut() { d.close(); save(); }
      d.addEventListener("cancel", function (e) { e.preventDefault(); shut(); });
      d.addEventListener("close", function () { if (!d.open) save(); });
      d.addEventListener("click", function (e) {
        if (e.target === d) { shut(); return; }
        var h = e.target.closest("[data-se]"); if (!h) return; var a = h.getAttribute("data-se"), b = cur(), p = parse(Q.cell), x = p.t === "a" && b ? acts(b, p.k)[p.n - 1] : null;
        if (a === "prev") step(-1);
        else if (a === "ok") shut();
        else if (a === "idea") { ta.value = h.textContent; paint(); ta.focus(); }
        else if (a === "clear") { ta.value = ""; paint(); ta.focus(); }
        else if (!x) return;
        else if (a === "done") { X.toggleDone(x.id); eacts(); }
        else if (a === "focus") { (x.focus_date === X.today() ? X.saveTask(x.id, { focus_date: null }) : X.setFocus(x.id)).then(eacts); eacts(); }
        else if (a === "card") { shut(); X.openTask(x.id); }
      });
      ta.addEventListener("input", paint);
      ta.addEventListener("keydown", function (e) { if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); step(1); } });
      return d;
    }
    function paint() {
      var ta = document.getElementById("sq-etext"), b = cur(), p = parse(Q.cell); if (!b) return;
      document.getElementById("sq-ecount").textContent = ta.value.length + " / " + MAX;
      var ideas = document.getElementById("sq-eideas"), have = []; for (var k = 1; k <= 8; k++) if (k !== p.k) have.push(val(b, "d" + k).toLowerCase());
      ideas.innerHTML = p.t === "d" && !ta.value.trim() ? X.t("sq_ideas").split("|").filter(function (s) { return have.indexOf(s.toLowerCase()) === -1; }).map(function (s) { return '<button type="button" class="sq-idea" data-se="idea">' + esc(s) + "</button>"; }).join("") : "";
    }
    function eacts() {
      var box = document.getElementById("sq-eacts"), b = cur(); if (!box || !Q.cell || !b) return;
      var p = parse(Q.cell), x = p.t === "a" ? acts(b, p.k)[p.n - 1] : null, on = x && x.focus_date === X.today();
      box.innerHTML = !x ? "" : '<button type="button" class="btn btn-sm' + (x.col === "done" ? " on" : "") + '" data-se="done" aria-pressed="' + (x.col === "done") + '">' + icon("check", 16) + esc(X.t("gl_f_done")) + '</button><button type="button" class="btn btn-sm' + (on ? " on" : "") + '" data-se="focus" aria-pressed="' + !!on + '">★ ' + esc(X.t("sq_focus")) + '</button><button type="button" class="btn btn-sm" data-se="card">' + esc(X.t("sq_card")) + "</button>";
    }
    function fill(cell, dir) {
      var b = cur(), d = ed(), p = parse(cell), f = d.querySelector("form"), ta = document.getElementById("sq-etext"), o = order(), i = o.indexOf(cell);
      Q.cell = cell; if (p.k) Q.sel = p.k;
      d.className = "gl-dlg sq-ed" + (p.k ? " sq-k" + p.k : " sq-main");
      document.getElementById("sq-elabel").textContent = p.t === "a" ? (val(b, "d" + p.k) || X.t("sq_dir", { n: p.k })) + " · " + p.n : label(b, cell);
      ta.maxLength = Math.max(MAX, val(b, cell).length); ta.value = val(b, cell);
      ta.placeholder = X.t(p.t === "m" ? "sq_ph_m" : p.t === "d" ? "sq_ph_d" : "sq_ph_a");
      document.getElementById("sq-ehint").textContent = X.t(p.t === "m" ? "sq_h_m" : p.t === "d" ? "sq_h_d" : "sq_h_a");
      var bs = d.querySelectorAll(".sq-enav button"); bs[0].textContent = X.t("sq_prev"); bs[0].disabled = i === 0; bs[1].textContent = X.t("sq_ready"); bs[2].textContent = X.t(i === o.length - 1 ? "sq_finish" : "sq_next");
      paint(); eacts();
      if (dir && f.animate && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) ["#sq-elabel", "#sq-etext", "#sq-ehint"].forEach(function (q) { d.querySelector(q).animate([{ opacity: 0, transform: "translateX(" + dir * 18 + "px)" }, { opacity: 1, transform: "none" }], { duration: 180, easing: "cubic-bezier(.2,.8,.2,1)" }); });
      X.render();
    }
    function openCell(cell) { if (!cur()) return; fill(cell, 0); var d = ed(); if (!d.open) d.showModal(); var ta = document.getElementById("sq-etext"); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }

    // ---------- картинка: повесить на стену или поставить на экран телефона ----------
    function wrap(g, text, w, max) {
      var out = [], line = "";
      String(text).split(" ").forEach(function (word) {
        while (g.measureText(word).width > w) { var n = word.length; while (n > 1 && g.measureText(word.slice(0, n)).width > w) n--; if (line) { out.push(line); line = ""; } out.push(word.slice(0, n)); word = word.slice(n); }
        var tryLine = line ? line + " " + word : word; if (g.measureText(tryLine).width > w) { out.push(line); line = word; } else line = tryLine;
      });
      if (line) out.push(line);
      if (out.length > max) { out = out.slice(0, max); out[max - 1] = out[max - 1].replace(/.$/, "…"); }
      return out;
    }
    async function picture() {
      var b = cur(); if (!b) return;
      var W = 1800, pad = 40, gap = 6, big = 18, s = (W - pad * 2 - gap * 6 - big * 2) / 9, top = 150, H = top + W - pad + 50, cv = document.createElement("canvas"); cv.width = W; cv.height = H;
      var g = cv.getContext("2d"), col = ["", "#E5737A", "#E8935A", "#D9A93A", "#8DB255", "#4FA37A", "#4FA6A6", "#7FA9C9", "#B585B0"], font = getComputedStyle(document.body).fontFamily;
      g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, W, H); g.fillStyle = "#2A2321"; g.font = "700 54px " + font; g.textBaseline = "middle"; g.fillText(wrap(g, val(b, "m"), W - pad * 2 - 260, 1)[0] || "", pad, 80);
      g.font = "600 26px " + font; g.fillStyle = "#B50919"; g.textAlign = "right"; g.fillText("ULA FACTORY", W - pad, 80); g.textAlign = "center";
      function mix(hex, a) { return "#" + [1, 3, 5].map(function (i) { return Math.round(parseInt(hex.substr(i, 2), 16) * a + 255 * (1 - a)).toString(16).padStart(2, "0"); }).join(""); }
      document.querySelectorAll("#gl-body .sq-grid .sq-c").forEach(function (el) {
        var r = Number(el.dataset.r), c = Number(el.dataset.col), p = parse(el.dataset.c), v = val(b, el.dataset.c), done = el.classList.contains("done");
        var x = pad + c * (s + gap) + Math.floor(c / 3) * (big - gap), y = top + r * (s + gap) + Math.floor(r / 3) * (big - gap);
        g.fillStyle = p.t === "m" ? "#B50919" : mix(col[p.k], p.t === "d" ? .55 : done ? .4 : v ? .2 : .09);
        g.beginPath(); if (g.roundRect) g.roundRect(x, y, s, s, 18); else g.rect(x, y, s, s); g.fill();
        g.fillStyle = p.t === "m" ? "#FFFFFF" : "#2A2321"; var fs = p.t === "a" ? 23 : 26, face = function () { g.font = (p.t === "a" ? "500 " : "700 ") + fs + "px " + font; }; face();
        // длинное слово не рвём посередине: уменьшаем буквы, пока оно не поместится
        while (fs > 16 && v.split(" ").some(function (w) { return g.measureText(w).width > s - 20; })) { fs--; face(); }
        var ls = wrap(g, (done ? "✓ " : "") + (v || (p.t === "d" ? String(p.k) : "")), s - 20, 6); ls.forEach(function (ln, i) { g.fillText(ln, x + s / 2, y + s / 2 + (i - (ls.length - 1) / 2) * fs * 1.2); });
      });
      var blob = await new Promise(function (ok) { cv.toBlob(ok, "image/png"); }); if (!blob) { X.toast(X.t("gl_e_save"), "error"); return; }
      var file = null; try { file = new File([blob], "ula-goals.png", { type: "image/png" }); } catch (e) { /* старый браузер */ }
      if (X.touch() && file && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e && e.name === "AbortError") return; } }
      var a = document.createElement("a"), u = URL.createObjectURL(blob); a.href = u; a.download = "ula-goals.png"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 30000);
      X.toast(X.t("sq_pic_ok"));
    }

    // ---------- события ----------
    function click(el) {
      var a = el.getAttribute("data-sq"), b = cur();
      if (a === "cell") openCell(el.getAttribute("data-c"));
      else if (a === "dir") { Q.sel = Number(el.getAttribute("data-k")); X.render(); }
      else if (a === "make" || a === "make-cancel") { Q.make = a === "make"; X.render(); if (Q.make) { window.scrollTo(0, 0); var i = document.getElementById("sq-main"); if (i) i.focus(); } }
      else if (a === "from-goal") { var g = S.goals.filter(function (y) { return y.id === el.getAttribute("data-id"); })[0]; if (g) create(g.title, g.id); }
      else if (a === "pic") { el.closest("details").open = false; picture(); }
      else if (a === "del" && b) { if (!el.hasAttribute("data-armed")) { el.setAttribute("data-armed", "1"); el.querySelector("span").textContent = X.t("sq_del_sure"); return; } X.deleteBoard(b.id); }
    }
    // стрелки ходят по клеткам, как в таблице
    function keydown(e) {
      var m = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[e.key], el = e.target.closest && e.target.closest(".sq-c"); if (!m || !el) return;
      var to = document.querySelector('.sq-c[data-r="' + (Number(el.dataset.r) + m[0]) + '"][data-col="' + (Number(el.dataset.col) + m[1]) + '"]'); if (to) { e.preventDefault(); to.focus(); }
    }
    document.addEventListener("click", function (e) { document.querySelectorAll(".sq-more[open]").forEach(function (d) { if (!d.contains(e.target)) d.open = false; }); });
    function reset() { Q.id = null; Q.sel = 1; Q.wait = {}; Q.bad = {}; Q.chain = {}; Q.make = false; }
    return { is: is, all: all, render: render, strip: strip, trail: trail, chip: chip, click: click, keydown: keydown, create: create, show: show, reset: reset, NONE: NONE, BASE: BASE };
  };
})(window.ULA);
