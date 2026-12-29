// «Слышу / тишина» помощника (js/jarvisvad.js): тихий голос, шумная комната, внезапный шум, паузы посреди фразы.
import { createRequire } from "node:module";
import assert from "node:assert";
const { make, endMs } = createRequire(import.meta.url)("../js/jarvisvad.js");
const MS = 43;
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
// речь: слоги с просветами до уровня шума каждые ~0,4 с
const talk = (level, noise, ms) => Array.from({ length: Math.round(ms / MS) }, (_, i) => noise * (0.9 + rnd() * 0.2) + (i % 9 < 7 ? level * (0.5 + rnd() * 0.5) : 0));
const quiet = (noise, ms) => Array.from({ length: Math.round(ms / MS) }, () => noise * (0.9 + rnd() * 0.2));
// возвращает, через сколько мс после конца речи фраза считается законченной (null — не началась, Infinity — не закончилась)
function run(before, speech, after, end = 1400) {
  const v = make(); let started = false, sil = 0, on = 0, t = 0, late = 0;
  const all = [...before, ...speech, ...after], sEnd = (before.length + speech.length) * MS;
  for (const x of all) {
    const f = v.feed(x, MS); t += MS;
    if (!started) { on = f.start ? on + MS : 0; if (on >= 100) { started = true; late = t - before.length * MS; } continue; }
    sil = f.talk ? 0 : sil + MS;
    if (sil >= end) return { late, end: t - sEnd };
  }
  return started ? { late, end: Infinity } : null;
}
const ok = (name, fn) => { fn(); console.log("   ✓ " + name); };
ok("обычный голос в тихой комнате", () => { const r = run(quiet(0.001, 1000), talk(0.08, 0.001, 2500), quiet(0.001, 4000)); assert(r.late < 300 && r.end > 1000 && r.end < 1900, JSON.stringify(r)); });
ok("тихий голос", () => { const r = run(quiet(0.0008, 1000), talk(0.009, 0.0008, 2500), quiet(0.0008, 4000)); assert(r && r.late < 500 && r.end < 1900, JSON.stringify(r)); });
ok("шумная комната с первой секунды", () => { const r = run(quiet(0.02, 600), talk(0.12, 0.02, 2500), quiet(0.02, 4000)); assert(r && r.end > 900 && r.end < 1900, JSON.stringify(r)); });
ok("говорит сразу, без тишины в начале", () => { const r = run([], talk(0.08, 0.002, 2500), quiet(0.002, 4000)); assert(r && r.late < 300 && r.end < 1900, JSON.stringify(r)); });
ok("вентилятор включился посреди фразы — запись всё равно заканчивается", () => { const r = run(quiet(0.001, 1000), talk(0.08, 0.001, 1500), quiet(0.008, 9000)); assert(r && r.end < 6000, JSON.stringify(r)); });
ok("один шум без речи запись не начинает", () => assert.equal(run(quiet(0.015, 6000), [], []), null));
ok("пауза 0,9 с посреди фразы не обрывает", () => { const r = run(quiet(0.002, 800), [...talk(0.08, 0.002, 1500), ...quiet(0.002, 900), ...talk(0.08, 0.002, 1500)], quiet(0.002, 4000)); assert(r.end > 0, JSON.stringify(r)); });
ok("сколько ждать после фразы", () => {
  assert.equal(endMs("ула кто мне должен", 1500), 1400);
  assert.equal(endMs("создай заказ айбеку на", 1500), 2300);
  assert.equal(endMs("", 1500), 1400);
  assert.equal(endMs("покажи все заказы которые пришли вчера", 5000), 1700);
});
console.log("Помощник: слышу/тишина — ок");
