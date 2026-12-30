// Проверка js/clienthub.js: что понимает поле «Добавить» и где коробки стоят на дороге.   node tests/clienthub_test.mjs (входит в npm run check)
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const noop = () => {};
const w = { ULA: { core: { $: noop, $$: () => [], esc: String, toast: noop } } };
vm.runInNewContext(fs.readFileSync(new URL("../js/clienthub.js", import.meta.url), "utf8"), { window: w, document: { addEventListener: noop }, localStorage: { getItem: () => null, setItem: noop }, Date, Math, String, JSON });
const { _parse: parse, _place: place } = w.ULA.my, T = "a".repeat(32), eq = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
eq(parse("https://ulafactory.com/?k=" + T), { k: "k", t: T });
eq(parse("  ulafactory.com/?x=1&c=" + T + "#top "), { k: "c", t: T });
eq(parse("https://ulafactory.com/?cargo=osh724"), { cargo: "OSH724" });
eq(parse("osh 724"), { cargo: "OSH724" });
eq(parse("CARGO-OSH724"), { cargo: "OSH724" });
eq(parse(T), { any: T });
for (const bad of ["", "a", "https://evil.example/", "?k=short", "привет", "javascript:alert(1)"]) eq(parse(bad), null);
const now = Date.now(), d = (n) => new Date(now + n * 864e5).toISOString();
const p = place([{ stage: 0 }, { stage: 1 }, { stage: 2, from: d(-1), eta: d(30).slice(0, 10) }, { stage: 2, from: d(-30), eta: d(1).slice(0, 10) }, { stage: 3 }]);
eq(p.n, [1, 0, 1, 2, 1]);
assert.ok(p.trucks.length === 2 && p.trucks[0] < p.trucks[1] && p.trucks[1] < 1, "чем ближе срок, тем дальше машина");
eq(place([{ stage: 4 }, { stage: 3 }]).n, [0, 0, 0, 0, 1]);   // забранные на дороге не стоят
eq(place(Array(9).fill({ stage: 2 })).trucks, [.5]);   // без дат — одна машина посередине
console.log("Мои посылки: проверки пройдены");
