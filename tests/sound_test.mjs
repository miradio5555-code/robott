// js/sound.js: отказ iPhone включить звук не становится ошибкой страницы, а следующий звук заводится заново.
import fs from "node:fs";
import assert from "node:assert";
const w = {}; new Function("window", fs.readFileSync(new URL("../js/sound.js", import.meta.url), "utf8"))(w);
const wake = w.ULA.wakeSound; let bad = 0, failed = 0, calls = 0;
process.on("unhandledRejection", () => { bad++; });
wake(null); wake({ state: "running", resume() { calls++; } }); wake({ state: "closed", resume() { calls++; } });
assert.equal(calls, 0, "включённый и закрытый звук не трогаем");
wake({ state: "suspended", resume: () => Promise.reject(new Error("Failed to start the audio device")) }, () => { failed++; });
wake({ state: "interrupted", resume: () => Promise.reject(new Error("x")) });
wake({ state: "suspended", resume() { throw new Error("x"); } }, () => { failed++; });
wake({ state: "suspended", resume() {} });
await new Promise((r) => setTimeout(r, 20));
assert.equal(bad, 0, "отказ остался непойманным"); assert.equal(failed, 2);
for (const f of fs.readdirSync(new URL("../js/", import.meta.url))) if (f !== "sound.js" && f.endsWith(".js"))
  assert(!/\.resume\(\)/.test(fs.readFileSync(new URL("../js/" + f, import.meta.url), "utf8")), "js/" + f + ": включайте звук через U.wakeSound");
console.log("✅ Звук: отказ iPhone не ломает страницу");
