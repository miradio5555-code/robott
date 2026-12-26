// =====================================================
// СВОДКА РАЗБОРА ИНТЕРФЕЙСА: node tests/browser/ui_report.mjs файл.json [ещё.json]
// Файлы делает проверка экранов: node tests/browser/smoke.mjs --only=390 --audit=файл.json
// По каждому экрану: сколько разных размеров шрифта, текст мельче 12 px, слабый контраст (ниже WCAG AA),
// эмодзи вместо значков в кнопках, поля мельче 16 px на телефоне (iPhone увеличивает страницу), обрезанный текст.
// Не считаются: логотип, скрытые подписи для экранного диктора, картинки-значки (role=img) и текст сообщений людей.
// =====================================================
import fs from "node:fs";
const files = process.argv.slice(2);
if (!files.length) { console.log("Нужен файл: node tests/browser/ui_report.mjs файл.json"); process.exit(2); }
const rows = files.flatMap((f) => JSON.parse(fs.readFileSync(f, "utf8")));
const uniq = (a) => [...new Set(a)];
const total = { tiny: 0, low: 0, emoji: 0, inputs: 0, trunc: 0 };
const allSizes = {}, allWeights = {}, lowAll = {}, emojiAll = {}, tinyAll = {};
console.log("экран".padEnd(44) + " шир  разм  <12px  контр  эмодзи  поля<16  обрез  кнопок");
for (const r of rows) {
  Object.entries(r.sizes).forEach(([k, v]) => (allSizes[k] = (allSizes[k] || 0) + v));
  Object.entries(r.weights).forEach(([k, v]) => (allWeights[k] = (allWeights[k] || 0) + v));
  uniq(r.lowContrast).forEach((x) => (lowAll[x.replace(/ [\d.]+:1.*/, "")] = (lowAll[x.replace(/ [\d.]+:1.*/, "")] || x)));
  uniq(r.emoji).forEach((x) => (emojiAll[x] = (emojiAll[x] || 0) + 1));
  uniq(r.tinyText).forEach((x) => (tinyAll[x.replace(/ «.*/, "")] = x));
  total.tiny += uniq(r.tinyText).length; total.low += uniq(r.lowContrast).length; total.emoji += uniq(r.emoji).length; total.inputs += uniq(r.inputsSmall).length; total.trunc += r.truncated;
  console.log(r.name.slice(0, 43).padEnd(44) + " " + r.vp.padEnd(4) + " " + String(Object.keys(r.sizes).length).padStart(4) + "  " + String(uniq(r.tinyText).length).padStart(5) + "  " + String(uniq(r.lowContrast).length).padStart(5) + "  " + String(uniq(r.emoji).length).padStart(6) + "  " + String(uniq(r.inputsSmall).length).padStart(7) + "  " + String(r.truncated).padStart(5) + "  " + String(r.buttons).padStart(6));
}
const top = (o, n = 40) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n);
console.log("\nРазмеры шрифта (px × сколько элементов):", top(allSizes).map(([k, v]) => k + "×" + v).join("  "));
console.log("Жирность:", top(allWeights).map(([k, v]) => k + "×" + v).join("  "));
console.log("\nСлабый контраст (" + Object.keys(lowAll).length + " мест):\n  " + Object.values(lowAll).slice(0, 40).join("\n  "));
console.log("\nТекст мельче 12 px (" + Object.keys(tinyAll).length + " мест):\n  " + Object.values(tinyAll).slice(0, 30).join("\n  "));
console.log("\nЭмодзи в кнопках и заголовках (" + Object.keys(emojiAll).length + "):\n  " + top(emojiAll, 50).map(([k, v]) => k + " ×" + v).join("\n  "));
console.log("\nПоля мельче 16 px на телефоне:", uniq(rows.flatMap((r) => r.inputsSmall)).join(", ") || "нет");
console.log("\nИтого:", JSON.stringify(total));
