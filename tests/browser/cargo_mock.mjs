// Модель карго для стенда (сценарии cargo, cargonew, страницы ?k= и ?cargo=). Настоящие правила — migration_95_cargo.sql и tests/cargo_checks.sql.
const H = 3600e3, D = 24 * H;
const ago = (ms) => new Date(Date.now() - ms).toISOString();
export const CARGO_TOKEN = "c".repeat(32);
let seq = 100;
const ok = (data) => ({ data, error: null });
const err = (message) => ({ error: { message, code: "P0001" } });

export function cargoSeed(scn) {
  const empty = scn === "cargonew";
  const c = { name: "Ош Экспресс Карго",
    profile: { code: "OSH724", prefix: "OSH", tariff: empty ? 0 : 280, currency: "KGS", free_days: 7, cn_address: empty ? "" : "广东省广州市白云区石井街道 88号", cn_phone: "138 0000 1234", listed: true, phone: "+996 555 010203", tell_transit: true, pay_link: "https://pay.example.com/osh", pay_name: "Токтогул уулу Азамат", self_signup: true, remind: true, remind_debt: true, store_fee: empty ? 0 : 20, tariff_air: empty ? 0 : 650, vol_div: empty ? 0 : 6000, issue_pin: false, delivery: !empty, delivery_fee: empty ? 0 : 150 },
    points: [{ id: "pt1", name: "Ош, Масалиева", city: "Ош", address: "пр. Масалиева, 42", hours: "9:00–19:00", phone: "+996 555 010203", cells: 40 }],
    clients: [], trips: [], parcels: [], issues: [], buyers: empty ? [] : ["Байер Нурай"], links: [] };
  if (scn === "cargohub") c.hub = { asks: [{ id: "w3", name: "Нарын Карго", city: "Нарын" }], codes: { "OSH-101": ["w1", "Ош Экспресс Карго", "Ош"], "JAL-101": ["w2", "Жалал-Абад Карго", "Джалал-Абад"], "OSH-104": ["w1", "Ош Экспресс Карго", "Ош"] },
    list: [["YT900000001", "OSH-101", 2.5], ["YT900000002", "OSH-104", 7], ["YT900000003", "JAL-101", 1.4], ["YT900000004", null, null]].map((x, i) => ({ id: "h" + i, track: x[0], code: x[1], weight: x[2], status: "cn" })) };
  if (empty) return c;
  c.points.push({ id: "pt2", name: "Джалал-Абад", city: "Джалал-Абад", address: "ул. Ленина, 7", hours: "10:00–18:00", phone: null, cells: 20 });
  [["Айбек Токтосунов", "996555111222"], ["Гульнара Асанова", "996700333444"], ["Нурлан Сыдыков", "996777555666"], ["Мээрим Жолдошева", "996505777888"], ["Бакыт Орозов", null, "Байер Нурай"], ["Салтанат Эркинова", "996550999000"], ["Тимур Абдыкадыров с очень длинной фамилией", "996551223344"]]
    .forEach((x, i) => c.clients.push({ id: "cl" + i, code: "OSH-" + (101 + i), name: x[0], phone: x[1], note: i === 1 ? "Просит звонить после обеда" : null, token: i ? String(i).repeat(32) : CARGO_TOKEN, point_id: "pt1", buyer: x[2] || null, self: i === 3, tg: i === 0, debt: i === 2 ? 1450 : 0, created_at: ago(30 * D) }));
  c.clients[3].coming = ago(-12 * 60e3); c.clients[6].coming = ago(60e3);
  c.trips = [{ id: "tr1", name: "Рейс 12 января", point_id: "pt1", eta: ago(-6 * D).slice(0, 10), status: "open", sent_at: null, arrived_at: null },
    { id: "tr2", name: "Фура Гуанчжоу — Ош", point_id: "pt1", eta: ago(-2 * D).slice(0, 10), status: "sent", sent_at: ago(9 * D), arrived_at: null },
    { id: "tr3", name: "Рейс 14 декабря", point_id: "pt1", eta: ago(5 * D).slice(0, 10), status: "arrived", sent_at: ago(16 * D), arrived_at: ago(4 * D) }];
  const goods = ["Кроссовки, 12 пар", "Чехлы для телефонов", "Детские куртки", "Посуда", "Автозапчасти", "Ткань", null];
  const add = (i, status, client, o = {}) => c.parcels.push(Object.assign({ id: "p" + i, track: "YT75123456" + (78900 + i * 7), status, shelf: null, weight: status === "expected" ? null : 1.2 + (i % 9) * 0.7, price: null, title: goods[i % 7], claimed: false, point_id: "pt1", trip_id: null, client_id: client == null ? null : "cl" + client,
    created_at: ago(20 * D), cn_at: status === "expected" ? null : ago(14 * D), sent_at: /transit|arrived|issued/.test(status) ? ago(9 * D) : null, arrived_at: null, issued_at: null, told_at: null }, o));
  let i = 0;
  const cell = [3, 7, 12, 4, 21, 9, 15];
  [0, 0, 1, 2, 2, 2, 3, 4, 5, 6, 6].forEach((k, n) => add(++i, "arrived", k, { shelf: cell[k], arrived_at: ago((n % 5) * 2 * D + H), trip_id: "tr3", told_at: k && k !== 2 && k !== 3 ? null : ago(H) }));
  add(++i, "arrived", null, { arrived_at: ago(3 * H) }); add(++i, "arrived", null, { arrived_at: ago(26 * H) });
  [0, 1, 3, 4, 5, null].forEach((k) => add(++i, "transit", k, { trip_id: "tr2" }));
  [0, 2, 6].forEach((k) => add(++i, "cn", k, { trip_id: "tr1" }));
  add(++i, "expected", 0, { claimed: true }); add(++i, "expected", 3);
  [0, 1, 2, 5].forEach((k) => add(++i, "issued", k, { arrived_at: ago(12 * D), issued_at: ago(2 * H) }));
  c.issues.push({ at: ago(2 * H), client: "cl0", n: 1, due: 840, paid: 840 }, { at: ago(5 * D), client: "cl2", n: 2, due: 1450, paid: 0 });
  c.dl = [["cl1", "new", "Ош, ул. Курманжан Датка, 118, кв. 24", "Домофон 24, после 18:00"], ["cl4", "out", "Ош, мкр. Анар, 7", null]].map((x, i) => ({ id: "dl" + i, client_id: x[0], status: x[1], address: x[2], note: x[3], phone: "+996 700 333 444", fee: 150, at: ago(2 * H) }));
  return c;
}

export function cargoRpc(db, name, a) {
  if (!/^cargo_/.test(name) && !(db.cargo && /^team_/.test(name) && (/^cargo/.test(db.scn) || db.cargo.added))) return null;
  if (!db.cargo) db.cargo = cargoSeed(db.scn);
  const C = db.cargo, pr = C.profile, isApp = /^cargo/.test(db.scn);
  const cl = (id) => C.clients.find((x) => x.id === id);
  const due = (p) => p.status === "issued" ? 0 : Math.round((p.price ?? (p.weight || 0) * pr.tariff) * 100) / 100;
  const freeUntil = (p) => p.status === "arrived" && pr.store_fee > 0 && !p.no_storage ? new Date(+new Date(p.arrived_at) + pr.free_days * D).toLocaleDateString("sv") : null;
  const store = (p) => freeUntil(p) ? pr.store_fee * Math.max(0, Math.round((Date.now() - new Date(p.arrived_at)) / D) - pr.free_days) : 0;
  const lost = (p) => p.status === "transit" && !p.lost_ok && p.id === "p19";
  const byHand = (k) => !k.tg && !k.buyer && !k.rem && !tell().includes(k) && (k.debt > 0 || C.parcels.some((p) => p.client_id === k.id && p.status === "arrived" && Date.now() - new Date(p.arrived_at) > 3 * D));
  const P = (p) => { const k = cl(p.client_id); return Object.assign({}, p, { due: due(p) + store(p), storage: store(p), free_until: freeUntil(p), lost: lost(p), trip: (C.trips.find((x) => x.id === p.trip_id) || {}).name || null, client_code: k ? k.code : null, client_name: k ? k.name : null, buyer: k ? k.buyer : null }); };
  const DL = (id) => (C.dl || []).find((d) => d.client_id === id && /new|out/.test(d.status)) || null;
  const K = (k) => k && Object.assign({}, k, { delivery: DL(k.id), ready: C.parcels.filter((p) => p.client_id === k.id && p.status === "arrived").length, coming: C.parcels.filter((p) => p.client_id === k.id && /expected|cn|transit/.test(p.status)).length });
  const T = (x) => { const l = C.parcels.filter((p) => p.trip_id === x.id); return Object.assign({}, x, { n: l.length, done: l.filter((p) => /arrived|issued/.test(p.status)).length, unknown: l.filter((p) => !p.client_id).length, weight: Math.round(l.reduce((s, p) => s + (p.weight || 0), 0) * 10) / 10 }); };
  const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9-]/g, "");
  const place = (p) => {
    const mine = C.parcels.find((x) => x !== p && x.status === "arrived" && x.client_id === p.client_id && x.shelf);
    if (mine) return mine.shelf;
    for (let n = 1; ; n++) if (!C.parcels.some((x) => x.status === "arrived" && x.shelf === n)) return n;
  };
  const stale = (p) => p.status === "arrived" && Date.now() - new Date(p.arrived_at) > pr.free_days * D;
  const tell = () => C.clients.filter((k) => !k.tg && !k.buyer && C.parcels.some((p) => p.client_id === k.id && p.status === "arrived" && !p.told_at));
  const hubP = (p) => { const k = C.hub.codes[p.code] || []; return Object.assign({}, p, { cargo_id: k[0] || null, cargo: k[1] || null, city: k[2] || null }); };
  const hubHome = () => ({ hub: !!C.hub, auto: !!C.hubAuto, main: !!C.hub, mine: C.mine || null, today: C.hub ? 37 : null, none: C.hub ? C.hub.list.filter((p) => !p.code).length : null,
    cargos: C.hub ? C.hub.asks.map((x) => ({ id: x.id, name: x.name, city: x.city, country: "KG", ok: false, n: 0, weight: 0 })).concat([["w1", "Ош Экспресс Карго", "Ош"], ["w2", "Жалал-Абад Карго", "Джалал-Абад"], ["ws1", "Склад Гуанчжоу", "Гуанчжоу", true]].concat(C.hub.more || []).map((x) => { const l = C.hub.list.map(hubP).filter((p) => p.cargo_id === x[0]); return { id: x[0], name: x[1], city: x[2], ok: true, own: !!x[3], n: l.length, weight: l.reduce((s, p) => s + (p.weight || 0), 0) }; })) : null });
  const M = C.money || (C.money = { mine: 1450, staff: [{ user_id: "u-s", name: "Азамат, приёмка", cash: 8640, n: 11, since: ago(9 * H) }], closes: [{ id: "k1", name: "Азамат, приёмка", by: "Тест", expected: 12300, counted: 12250, n: 17, note: null, at: ago(D) }],
    costs: [{ id: "c1", kind: "freight", amount: 18500, note: null, spent_on: ago(H).slice(0, 10), trip_id: "tr2", trip: "Фура Гуанчжоу — Ош" }, { id: "c2", kind: "rent", amount: 12000, note: "Пункт на Масалиева", spent_on: ago(H).slice(0, 10), trip_id: null, trip: null }] });
  const cash = () => { const l = C.issues.filter((i) => i.method === "cash" && i.paid > 0 && !i.closed); return { me: { user_id: "u-owner", name: "Тест", cash: M.mine + l.reduce((s, i) => s + i.paid, 0), n: (M.mine ? 2 : 0) + l.length, since: ago(5 * H) }, staff: M.staff, closes: M.closes }; };
  const tripMoney = (x) => { const l = C.parcels.filter((p) => p.trip_id === x.id), income = l.reduce((s, p) => s + Math.round((p.weight || 0) * pr.tariff), 0), cost = M.costs.filter((q) => q.trip_id === x.id).reduce((s, q) => s + q.amount, 0); return { id: x.id, name: x.name, status: x.status, n: l.length, weight: l.reduce((s, p) => s + (p.weight || 0), 0), income, no_weight: l.filter((p) => !p.weight).length, cost, profit: income - cost }; };
  switch (name) {
    case "cargo_hub_home": return ok(hubHome());
    case "cargo_hub_set": if (a.p_on) C.hub = cargoSeed("cargohub").hub; else delete C.hub; return ok(hubHome());
    case "cargo_hub_join": if (norm(a.p_code) !== "HUB777") return err("no_hub"); C.mine = { name: "Склад Гуанчжоу", ok: false }; return ok(hubHome());
    case "cargo_hub_leave": C.mine = null; return ok(hubHome());
    case "cargo_hub_accept": { const x = C.hub.asks.find((q) => q.id === a.p_cargo); C.hub.asks = []; if (a.p_ok) C.hub.more = [[x.id, x.name, x.city]]; return ok(hubHome()); }
    case "cargo_hub_scan": {
      const tr = norm(a.p_code), own = norm(a.p_owner), h = C.hub;
      if (h.codes[tr]) return ok({ result: "client", code: tr });
      if (tr.length < 5) return ok({ result: "bad" });
      let hit = null;
      if (own) {
        const l = Object.keys(h.codes).filter((k) => (/^\d+$/.test(own) ? k.endsWith("-" + own) : norm(k).replace("-", "") === own.replace("-", "")) && (!a.p_cargo || h.codes[k][0] === a.p_cargo));
        if (!l.length) return ok({ result: "no_code", code: own });
        if (l.length > 1) return ok({ result: "choose", list: l.map((k) => ({ code: k, cargo_id: h.codes[k][0], cargo: h.codes[k][1], city: h.codes[k][2] })) });
        hit = l[0];
      }
      let p = h.list.find((x) => x.track === tr), was = !!p;
      if (p && p.code && hit && p.code !== hit) return ok({ result: "taken", parcel: hubP(p) });
      if (!p) h.list.unshift(p = { id: "h" + ++seq, track: tr, code: null, weight: null, status: "cn" });
      if (hit) { if (!p.code) was = false; p.code = hit; }
      if (a.p_weight != null) p.weight = a.p_weight;
      const j = hubP(p);
      return ok({ result: !p.code ? "who" : was ? "again" : "ok", parcel: j, n: h.list.map(hubP).filter((x) => x.cargo_id === j.cargo_id).length });
    }
    case "cargo_hub_undo": C.hub.list = C.hub.list.filter((p) => p.id !== a.p_parcel); return ok(null);
    case "cargo_hub_list": return ok(C.hub.list.map(hubP).filter((p) => p.cargo_id === (a.p_cargo || null)));
    case "cargo_hub_auto": C.hubAuto = a.p_on; if (a.p_on) C.hub.asks = []; return ok(hubHome());
    case "cargo_hub_send_all": { const l = C.hub.list.filter((p) => p.code), c = new Set(l.map((p) => hubP(p).cargo_id)).size; C.hub.list = C.hub.list.filter((p) => !p.code); return ok({ n: l.length, cities: c, home: hubHome() }); }
    case "cargo_hub_send": { const l = C.hub.list.filter((p) => hubP(p).cargo_id === a.p_cargo); C.hub.list = C.hub.list.filter((p) => !l.includes(p)); return ok({ n: l.length, home: hubHome() }); }
    case "cargo_find": {
      const q = String(a.p_q).toLowerCase(), d = q.replace(/\D/g, "");
      return ok(C.clients.map((k) => ({ k, l: C.parcels.filter((p) => p.client_id === k.id && p.status === "arrived") })).filter((x) => x.l.length && (x.k.name.toLowerCase().includes(q) || x.k.code.toLowerCase().includes(q) || (d.length > 2 && String(x.k.phone || "").endsWith(d)) || (q.length > 3 && x.l.some((p) => p.track.toLowerCase().endsWith(q)))))
        .map((x) => ({ id: x.k.id, name: x.k.name, code: x.k.code, phone: x.k.phone, n: x.l.length, elsewhere: 0, shelves: [...new Set(x.l.map((p) => p.shelf).filter(Boolean))], places: [...new Set(x.l.map((p) => p.place).filter(Boolean))] })));
    }
    case "cargo_place": { const p = C.parcels.find((x) => x.id === a.p_id); p.place = a.p_place; p.shelf = null; return ok(P(p)); }
    case "cargo_row_len": C.points.find((p) => p.id === a.p_id).row_len = a.p_n; return ok(null);
    case "cargo_add": db.cargo = Object.assign(cargoSeed("cargonew"), { name: a.p_name, added: true }); db.cargo.points[0].city = a.p_city; return ok("ws-cargo");   // файл 100
    case "cargo_me": return ok(isApp || C.added ? { ws: "ws1", name: C.name, logo: null, owner: true } : null);
    case "cargo_open": return err("has_own_data");
    case "cargo_home": {
      const counts = {}; C.parcels.forEach((p) => { counts[p.status] = (counts[p.status] || 0) + 1; });
      const today = new Date().toDateString(), is = (s) => s && new Date(s).toDateString() === today;
      if (!C.pays) C.pays = !C.clients.length ? [] : [["py1", "cl2", 1450, "Нурлан С."], ["py2", "cl1", 900, null]].map((x) => ({ id: x[0], client_id: x[1], code: cl(x[1]).code, name: cl(x[1]).name, amount: x[2], sender: x[3], at: ago(40 * 60e3) }));
      return ok({ pays: C.pays, name: C.name, owner: true, profile: pr, points: C.points, counts,
        today: { arrived: C.parcels.filter((p) => is(p.arrived_at)).length, issued: C.parcels.filter((p) => is(p.issued_at)).length, cash: C.issues.filter((i) => is(i.at)).reduce((s, i) => s + i.paid, 0),
          week: [6, 5, 4, 3, 2, 1, 0].map((d) => ({ d: ago(d * D).slice(0, 10), n: d ? (C.parcels.length ? [0, 8, 14, 5, 11, 19, 7][d] : 0) : C.parcels.filter((p) => is(p.arrived_at)).length })) },
        unknown: C.parcels.filter((p) => !p.client_id && p.status !== "issued").length, stale: C.parcels.filter(stale).length, tell: tell().length, lost: C.parcels.filter(lost).length, remind: C.clients.filter(byHand).length, debt: C.clients.reduce((s, k) => s + k.debt, 0), buyers: C.buyers, deliveries: { new: (C.dl || []).filter((d) => d.status === "new").length, out: (C.dl || []).filter((d) => d.status === "out").length }, coming: C.clients.filter((k) => k.coming && K(k).ready).map((k) => ({ id: k.id, name: k.name, code: k.code, at: k.coming, cells: C.parcels.filter((p) => p.client_id === k.id && p.status === "arrived").map((p) => ({ point: p.point_id, shelf: p.shelf })).slice(0, 1) })) });
    }
    case "cargo_scan": {
      const code = norm(a.p_code), k = C.clients.find((x) => x.code === code || (/[?&]k=([a-f0-9]{32})/.exec(a.p_code) || [])[1] === x.token);
      if (k) return ok({ result: "client", client: K(k) });
      if (code.length < 5) return ok({ result: "bad", track: code });
      let p = C.parcels.find((x) => x.track === code);
      const pack = (result, prev) => { const x = p && C.trips.find((t) => t.id === p.trip_id), t = x && T(x); return ok({ result, prev, track: code, parcel: p && P(p), client: p && p.client_id ? K(cl(p.client_id)) : null, trip: t && a.p_mode === "arrive" ? { id: t.id, name: t.name, total: t.n, done: t.done } : null }); };
      if (a.p_mode === "find" || a.p_mode === "issue") return p ? pack(p.status === "issued" ? "issued" : "ok", p.status) : pack("unknown");
      const to = { cn: "cn", send: "transit", arrive: "arrived" }[a.p_mode], ord = ["expected", "cn", "transit", "arrived", "issued"];
      if (p && p.status === "issued") return pack("issued");
      if (p && ord.indexOf(p.status) >= ord.indexOf(to)) return pack("again");
      const prev = p ? p.status : null;
      if (!p) { p = { id: "p" + ++seq, track: code, weight: null, price: null, title: null, claimed: false, client_id: null, trip_id: null, shelf: null, created_at: ago(0), cn_at: null, sent_at: null, arrived_at: null, issued_at: null, told_at: null, point_id: a.p_point }; C.parcels.push(p); }
      p.status = to; p[{ cn: "cn_at", transit: "sent_at", arrived: "arrived_at" }[to]] = ago(0);
      if (a.p_trip) p.trip_id = a.p_trip;
      if (to === "arrived") { p.point_id = a.p_point; if (p.client_id) p.shelf = place(p); }
      return pack("ok", prev);
    }
    case "cargo_undo": {
      const p = C.parcels.find((x) => x.id === a.p_parcel), back = { issued: "arrived", arrived: "transit", transit: "cn", cn: "expected" }[p.status];
      p.status = back; if (back !== "arrived") p.shelf = null;
      return ok({ deleted: false });
    }
    case "cargo_parcels_list": {
      const f = a.p_f || {}, q = String(f.q || "").toLowerCase();
      const l = C.parcels.filter((p) => { const k = cl(p.client_id) || {}; return (!f.status || p.status === f.status) && (!f.trip || p.trip_id === f.trip) && (!f.shelf || (p.shelf === f.shelf && p.status === "arrived")) && (!f.unknown || (!p.client_id && p.status !== "issued")) && (!f.stale || stale(p)) && (!f.lost || lost(p)) && (!q || [p.track, p.title, k.name, k.code, k.phone].join(" ").toLowerCase().includes(q)); });
      return ok({ total: l.length, rows: l.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 50)).map(P) });
    }
    case "cargo_parcel_get": { const p = C.parcels.find((x) => x.id === a.p_id); return p ? ok(Object.assign(P(p), { events: [{ kind: p.status, at: ago(H) }] })) : err("not_found"); }
    case "cargo_parcel_save": {
      const p = C.parcels.find((x) => x.id === a.p_id), d = a.p_data;
      if ("client_id" in d) { p.client_id = d.client_id; if (p.status === "arrived") p.shelf = place(p); }
      ["weight", "price"].forEach((k) => { if (k in d) p[k] = d[k] === "" ? null : Number(d[k]); });
      if ("title" in d) p.title = d.title || null;
      if (d.shelf) { p.shelf = Number(d.shelf); p.place = null; }
      return ok(P(p));
    }
    case "cargo_parcel_delete": C.parcels = C.parcels.filter((x) => x.id !== a.p_id); return ok(null);
    case "cargo_expect": {
      let added = 0, known = 0, bad = 0;
      a.p_rows.forEach((r) => { const tr = norm(r.track); if (tr.length < 5) return bad++; if (C.parcels.some((p) => p.track === tr)) return known++; added++;
        C.parcels.push({ id: "p" + ++seq, track: tr, status: "expected", weight: r.weight ? Number(String(r.weight).replace(",", ".")) : null, price: null, title: r.title || null, claimed: false, client_id: (C.clients.find((k) => k.code === norm(r.client)) || {}).id || null, trip_id: a.p_trip, shelf: null, created_at: ago(0), point_id: "pt1" }); });
      return ok({ added, known, bad });
    }
    case "cargo_shelves": {
      const by = {}, here = C.parcels.filter((p) => p.status === "arrived" && p.point_id === a.p_point);
      here.filter((p) => p.shelf).forEach((p) => { const u = by[p.shelf] || (by[p.shelf] = { shelf: p.shelf, n: 0, weight: 0, since: p.arrived_at, ids: new Set() }); u.n++; u.weight += p.weight || 0; u.ids.add(p.client_id); if (p.arrived_at < u.since) u.since = p.arrived_at; });
      return ok({ cells: (C.points.find((p) => p.id === a.p_point) || {}).cells || 40, free_days: pr.free_days, none: here.filter((p) => !p.shelf).length, used: Object.values(by).map((u) => { const k = cl([...u.ids][0]) || {}; return { shelf: u.shelf, n: u.n, weight: u.weight, since: u.since, clients: u.ids.size, client_name: k.name, client_code: k.code }; }) });
    }
    case "cargo_clients_list": {
      const q = String(a.p_q || "").toLowerCase(), t = tell();
      const l = C.clients.filter((k) => (!q || [k.name, k.code, k.phone].join(" ").toLowerCase().includes(q)) && (a.p_filter !== "debt" || k.debt > 0) && (a.p_filter !== "ready" || K(k).ready) && (a.p_filter !== "tell" || t.includes(k)) && (a.p_filter !== "remind" || byHand(k)));
      return ok({ total: l.length, rows: l.slice(a.p_offset || 0, (a.p_offset || 0) + (a.p_limit || 50)).map(K) });
    }
    case "cargo_client_get": { const k = cl(a.p_id); return k ? ok(Object.assign(K(k), { parcels: C.parcels.filter((p) => p.client_id === k.id).map(P), issues: C.issues.filter((i) => i.client === k.id) })) : err("not_found"); }
    case "cargo_client_save": {
      const d = a.p_data; let k = cl(a.p_id);
      if (!d.name) return err("bad_name");
      if (d.phone && C.clients.some((x) => x !== k && x.phone === d.phone)) return err("duplicate");
      if (!k) { k = { id: "cl" + ++seq, code: d.code || pr.prefix + "-" + (101 + C.clients.length), token: "f".repeat(32), point_id: "pt1", debt: 0, created_at: ago(0) }; C.clients.push(k); }
      Object.assign(k, { name: d.name, phone: d.phone || null, note: d.note || null, discount: d.discount || 0 });
      return ok(K(k));
    }
    case "cargo_issue": {
      if (pr.issue_pin && !cl(C.parcels.find((p) => a.p_ids.includes(p.id)).client_id).buyer && a.p_pin !== "skip" && a.p_pin !== "4071") return err(a.p_pin ? "pin_bad" : "pin_need");
      const l = C.parcels.filter((p) => a.p_ids.includes(p.id)), k = cl(l[0].client_id), dl = DL(k.id), sum = l.reduce((s, p) => s + due(p) + store(p), 0) + (dl && dl.status === "out" ? dl.fee : 0);
      if (dl && dl.status === "out") { dl.status = "done"; dl.done_at = ago(0); }
      l.forEach((p) => { p.status = "issued"; p.issued_at = ago(0); p.shelf = null; });
      k.debt = Math.max(0, k.debt + sum - a.p_paid); k.coming = null;
      C.issues.unshift({ at: ago(0), client: k.id, n: l.length, due: sum, paid: a.p_paid, method: a.p_method });
      return ok({ n: l.length, due: sum, client: K(k) });
    }
    case "cargo_pay": { const k = cl(a.p_client); k.debt = Math.max(0, k.debt - a.p_amount); C.issues.unshift({ at: ago(0), client: k.id, n: 0, due: 0, paid: a.p_amount, method: a.p_method }); return ok(K(k)); }
    // файл 108: наклейка и оплата по QR
    case "cargo_sticker": {
      const look = (x) => String(x).toUpperCase().replace(/[^A-Z0-9-]/g, "").replace(/[OQDILZSBG]/g, (q) => "000112586"["OQDILZSBG".indexOf(q)]), want = a.p_codes.map(look);
      return ok(a.p_hub ? Object.keys(C.hub.codes).filter((k) => want.includes(look(k))).map((k) => ({ id: k, code: k, name: k === "JAL-101" ? "Айбек Токтосунов" : "Гульнара Асанова", cargo_id: C.hub.codes[k][0], cargo: C.hub.codes[k][1], city: C.hub.codes[k][2] }))
        : C.clients.filter((k) => want.includes(look(k.code))).map((k) => ({ id: k.id, code: k.code, name: k.name, cargo_id: "ws1", cargo: C.name, city: "Ош" })));
    }
    case "cargo_pay_setup": if (a.p_link && !/^https:/.test(a.p_link)) return err("bad_link"); Object.assign(pr, { pay_link: a.p_link, pay_name: a.p_name, pay_qr: a.p_qr }); return ok(null);
    case "cargo_pay_info": case "cargo_pay_claim": {
      const k = C.clients.find((x) => x.token === a.p_token); if (!k) return ok(null);
      if (/claim/.test(name)) C.pay = a.p_amount == null ? null : { id: "py1", client_id: k.id, amount: a.p_amount, sender: a.p_sender, status: "new", at: ago(0) };
      return ok({ owe: k.debt + C.parcels.filter((p) => p.client_id === k.id && p.status === "arrived").reduce((s, p) => s + due(p) + store(p), 0), link: pr.pay_link || null, name: pr.pay_name || null, qr: pr.pay_qr || null, claim: C.pay && C.pay.client_id === k.id ? C.pay : null });
    }
    case "cargo_pay_decide": { const x = C.pays.find((q) => q.id === a.p_id), k = cl(x.client_id); C.pays = C.pays.filter((q) => q !== x); if (a.p_ok) k.debt -= a.p_amount; return ok(K(k)); }
    case "cargo_told": C.parcels.forEach((p) => { if (p.client_id === a.p_client && p.status === "arrived") p.told_at = ago(0); }); return ok(null);
    case "cargo_cash": return ok(cash());
    case "cargo_cash_close": { const x = a.p_user ? M.staff.find((q) => q.user_id === a.p_user) : cash().me; if (+x.cash !== a.p_expected) return err("cash_changed"); M.closes.unshift({ id: "k" + ++seq, name: x.name, by: a.p_user ? "Тест" : null, expected: x.cash, counted: a.p_counted, n: x.n, note: a.p_note || null, at: ago(0) });
      if (a.p_user) M.staff = M.staff.filter((q) => q !== x); else { M.mine = 0; C.issues.forEach((i) => { i.closed = true; }); } return ok(cash()); }
    case "cargo_cost_save": { if (!(a.p_data.amount > 0)) return err("bad_payment"); let x = M.costs.find((q) => q.id === a.p_id); if (!x) M.costs.unshift(x = { id: "c" + ++seq }); Object.assign(x, a.p_data, { trip_id: a.p_data.trip_id || null, trip: (C.trips.find((q) => q.id === a.p_data.trip_id) || {}).name || null }); return ok(x.id); }
    case "cargo_cost_delete": M.costs = M.costs.filter((q) => q.id !== a.p_id); return ok(null);
    case "cargo_trip_money": return ok(Object.assign(tripMoney(C.trips.find((x) => x.id === a.p_id)), { costs: M.costs.filter((q) => q.trip_id === a.p_id) }));
    case "cargo_report": { const m = String(a.p_month).slice(0, 7), costs = M.costs.filter((q) => q.spent_on.slice(0, 7) === m), cost = costs.reduce((s, q) => s + q.amount, 0), days = []; for (let d = 1; d <= 28; d++) if (d % 7) days.push({ d: m + "-" + String(d).padStart(2, "0"), due: 2000 + d * 731 % 6100, paid: 1800, n: 3 + d % 5 });
      const income = days.reduce((s, d) => s + d.due, 0); return ok({ month: m + "-01", income, cost, profit: income - cost, debt: C.clients.reduce((s, k) => s + k.debt, 0), storage: 340, days, costs, trips: C.trips.map(tripMoney), staff: [{ name: "Азамат, приёмка", n: 96, cash: 41200, transfer: 22500 }, { name: "Тест", n: 31, cash: 12800, transfer: 6400 }], n: 127, weight: 342.6, cash: 54000, transfer: 28900 }); }
    case "cargo_reminded": cl(a.p_client).rem = true; return ok(null);
    case "cargo_storage_free": C.parcels.forEach((p) => { if (a.p_ids.includes(p.id)) p.no_storage = a.p_free; }); return ok(null);
    case "cargo_lost_done": C.parcels.find((p) => p.id === a.p_id).lost_ok = true; return ok(null);
    case "cargo_trips_list": return ok(C.trips.map(T));
    case "cargo_trip_save": { const x = Object.assign({ id: "tr" + ++seq, status: "open", sent_at: null, arrived_at: null }, a.p_data); C.trips.unshift(x); return ok(x.id); }
    case "cargo_trip_go": { const x = C.trips.find((t) => t.id === a.p_id); x.status = a.p_to; x[a.p_to + "_at"] = ago(0); if (a.p_to === "sent") C.parcels.forEach((p) => { if (p.trip_id === x.id && p.status === "cn") { p.status = "transit"; p.sent_at = ago(0); } }); return ok(null); }
    case "cargo_trip_delete": C.trips = C.trips.filter((t) => t.id !== a.p_id); return ok(null);
    case "cargo_profile_save": { const d = Object.assign({}, a.p_data); C.name = d.name || C.name; delete d.name; Object.assign(pr, d); return ok(null); }
    case "cargo_point_save": { let p = C.points.find((x) => x.id === a.p_id); if (!p) C.points.push(p = { id: "pt" + ++seq }); Object.assign(p, a.p_data); return ok(p.id); }
    case "cargo_point_off": if (C.points.length < 2) return err("last_point"); C.points = C.points.filter((p) => p.id !== a.p_id); return ok(null);
    case "cargo_links_list": return ok(C.links);
    case "cargo_link_add": if (norm(a.p_code) !== pr.code) return err("not_found"); C.links = [{ id: "cg1", name: C.name, code: pr.code, phone: pr.phone, points: C.points, n: 3 }]; return ok(C.links);
    case "cargo_link_remove": C.links = []; return ok([]);
    case "cargo_public": return ok(norm(a.p_code) === pr.code ? { name: C.name, logo: null, phone: pr.phone, open: pr.self_signup, points: C.points } : null);
    case "cargo_join": return !a.p_name ? err("bad_name") : !a.p_phone ? err("bad_phone") : ok({ token: CARGO_TOKEN });
    case "cargo_push_on": return /^https:\/\/fcm/.test(a.p_endpoint) && a.p_p256dh && a.p_auth ? ok(null) : err("bad_push");
    case "cargo_push_off": return ok(null);
    case "cargo_deliveries": return ok((C.dl || []).filter((d) => d.status !== "cancel").map((d) => { const k = cl(d.client_id), l = C.parcels.filter((p) => p.client_id === k.id && p.status === "arrived");
      return Object.assign({}, d, { name: k.name, code: k.code, courier: d.status === "new" ? null : "Азамат", n: l.length, cells: l.map((p) => p.shelf).filter(Boolean), due: l.reduce((s, p) => s + due(p) + store(p), 0) + d.fee, debt: k.debt }); }));
    case "cargo_delivery_set": { const d = C.dl.find((x) => x.id === a.p_id); if ((a.p_do === "back") !== (d.status === "out")) return err("delivery_changed"); d.status = { take: "out", back: "new", cancel: "cancel" }[a.p_do]; return ok(null); }
    case "cargo_delivery_ask": { const k = C.clients.find((x) => x.token === a.p_token); let d = DL(k.id); if (!d) C.dl.push(d = { id: "dl" + ++seq, client_id: k.id, status: "new", fee: pr.delivery_fee, at: ago(0) }); Object.assign(d, { address: a.p_address, phone: a.p_phone, note: a.p_note }); return ok(d); }
    case "cargo_delivery_cancel": { const k = C.clients.find((x) => x.token === a.p_token); DL(k.id).status = "cancel"; return ok(null); }
    case "cargo_parcel_photo": { const p = C.parcels.find((x) => x.id === a.p_id); p.photos = (p.photos || []).filter((x) => x !== a.p_path); if (a.p_add !== false) p.photos.push(a.p_path); return ok(P(p)); }
    case "cargo_client_page": { const k = C.clients.find((x) => x.token === a.p_token); return ok(k ? { cargo: C.name, logo: null, phone: pr.phone, code: k.code, name: k.name, currency: pr.currency, tariff: pr.tariff, store_fee: pr.store_fee, pin: pr.issue_pin ? "4071" : null, delivery_on: pr.delivery, delivery_fee: pr.delivery_fee, delivery: DL(k.id), my_phone: k.phone, cn_raw: pr.cn_address, cn_phone: pr.cn_phone, cn_address: pr.cn_address && pr.cn_address + " " + k.code, tg: k.tg, debt: k.debt, coming: k.coming || null, points: C.points,
      parcels: C.parcels.filter((p) => p.client_id === k.id).map((p) => Object.assign(P(p), { eta: (C.trips.find((t) => t.id === p.trip_id) || {}).eta || null })) } : null); }
    case "cargo_client_add": { const k = C.clients.find((x) => x.token === a.p_token), tr = norm(a.p_track); if (tr.length < 5) return err("bad_track"); const p = C.parcels.find((x) => x.track === tr); if (p) { if (p.client_id && p.client_id !== k.id) return err("taken"); if (p.client_id) return ok("known"); p.client_id = k.id; return ok("found"); }
      C.parcels.push({ id: "p" + ++seq, track: tr, status: "expected", weight: null, price: null, title: a.p_title, claimed: true, client_id: k.id, created_at: ago(0), point_id: "pt1" }); return ok("added"); }
    case "cargo_coming": { const k = C.clients.find((x) => x.token === a.p_token); if (!k) return err("not_found"); if (!K(k).ready) return err("nothing"); k.coming = a.p_min == null ? null : ago(-a.p_min * 60e3); return ok(k.coming); }
    case "cargo_client_remove": C.parcels = C.parcels.filter((x) => x.id !== a.p_id); return ok(null);
    case "team_list": return ok({ members: [{ user_id: "u-owner", role: "owner", full_name: "Тест" }, { user_id: "u-s", role: "staff", full_name: "Азамат, приёмка" }], invites: [] });
    case "team_invite_create": return ok("abcd1234abcd1234");
    case "team_remove": return ok(null);
  }
  return null;
}
