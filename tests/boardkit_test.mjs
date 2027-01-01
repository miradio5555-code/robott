// Доски «Мои цели»: разбор плана, сроки, повтор, план дня (js/boardkit.js)
import assert from "assert"; import fs from "fs";
(0, eval)(fs.readFileSync(new URL("../js/boardkit.js", import.meta.url), "utf8")); const K = globalThis.ULA.boardkit;
const o = { today: "2027-01-01", repeat: true, urgent: "Срочно", labels: [{ c: "blue", n: "Виза" }] }, L = (s) => K.line(s, o);   // пятница
const due = { "Оплатить счёт завтра": "2027-01-02", "Позвонить до понедельника": "2027-01-04", "Купить билет до 15.03": "2027-03-15", "Отчёт 20.02.2028": "2028-02-20", "Встреча через 3 дня": "2027-01-04", "Сдать 5 мая": "2027-05-05",
  "Call factory by friday": "2027-01-08", "Ship on May 9": "2027-05-09", "明天付款": "2027-01-02", "3月8日发货": "2027-03-08", "Gọi xưởng ngày mai": "2027-01-02", "Купить 20 маек 12.05 юаня": null, "Вес 1.5 кг": null, "Марта звонила": null, "Доставка 31.02": null };
for (const s in due) assert.equal(L(s).due, due[s], s);
assert.equal(L("Оплатить счёт завтра").title, "Оплатить счёт"); assert.equal(L("明天付款").title, "付款"); assert.equal(L("Завтра").title, "Завтра");
assert.deepEqual(L("Паспорт срочно #виза").labels, [{ c: "red", n: "Срочно" }, { c: "blue", n: "Виза" }]); assert.equal(L("Паспорт срочно #виза").title, "Паспорт");
let r = L("Отчёт каждый понедельник"); assert.deepEqual([r.title, r.repeat, r.due], ["Отчёт", "week", "2027-01-04"]);
assert.equal(L("Зарядка каждый день").repeat, "day"); assert.equal(K.line("Зарядка каждый день", { today: o.today }).title, "Зарядка каждый день");
const p = K.parse("Документы:\n- Паспорт до 15.03\n- Виза\n  - фото\n  [x] анкета\n\nПокупки：\n1. Чемодан\n2) Адаптер !\n[x] Сумка", o);
assert.deepEqual(p.lists.map((l) => [l.title, l.cards.map((c) => c.title)]), [["Документы", ["Паспорт", "Виза"]], ["Покупки", ["Чемодан", "Адаптер", "Сумка"]]]);
assert.deepEqual(p.lists[0].cards[1].checklist, [{ t: "фото", d: false }, { t: "анкета", d: true }]); assert.equal(p.lists[1].cards[2].done, true); assert.equal(p.lists[1].cards[1].labels[0].c, "red");
const q = K.parse("раз\nдва\nтри", o); assert.deepEqual([q.cards, q.heads, q.lists[0].title], [3, 0, null]);
for (const t of ["Готово", "Done", "完成", "Xong", "Сделано ✓"]) assert(K.isDone({ title: t }), t);
assert(!K.isDone({ title: "Готовлю" })); assert(!K.isDone({ title: "Готово", is_done: false })); assert(K.isDone({ title: "Архив", is_done: true }));
assert.equal(K.nextDue("2026-12-28", "week", "2027-01-01"), "2027-01-04"); assert.equal(K.nextDue("2026-12-01", "week", "2027-01-01"), "2027-01-05"); assert.equal(K.nextDue("2027-01-31", "month", "2027-01-31"), "2027-02-28");
assert.equal(K.nextDue(null, "day", "2027-01-01"), "2027-01-02"); assert.equal(K.nextDue("2027-01-01", "work", "2027-01-01"), "2027-01-04"); assert.equal(K.nextDue("2027-01-10", "week", "2027-01-01"), "2027-01-17");
const T = [{ id: "a", col: "plan" }, { id: "b", col: "plan", due: "2026-12-30" }, { id: "c", col: "doing", due: "2027-01-01" }, { id: "d", col: "plan", start_date: "2027-02-01" }, { id: "e", col: "done", due: "2026-12-01" }];
assert.deepEqual(K.dayPlan(T, "2027-01-01").map((x) => x.id), ["c", "b", "a"]);
console.log("✅ Доски: разбор плана, сроки, повтор и план дня — верно");
