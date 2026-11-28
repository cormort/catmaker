// tests/sw.test.mjs — 檢查 sw.js 的離線快取清單是否涵蓋所有 JS 模組與單元對照表
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const swText = fs.readFileSync(path.join(root, "sw.js"), "utf8");
const jsFiles = fs.readdirSync(path.join(root, "js")).filter((f) => f.endsWith(".js"));

for (const file of jsFiles) {
  assert.ok(swText.includes(`'./js/${file}'`), `sw.js APP_SHELL 缺少 ./js/${file}`);
}
assert.ok(swText.includes("'./quizzes/units.json'"), "sw.js APP_SHELL 缺少 ./quizzes/units.json");
console.log(`sw ✅ (${jsFiles.length} 個 JS 模組與 units.json 皆已列入快取)`);
