// tests/avatar3d.test.mjs — 驗證 Blender 2.5D 立體人偶 GLB 與 Three.js 資源完整性
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { defaultAvatar, renderAvatar } from "../js/avatar.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const check = (ok, label) => {
  console.log(`  ${ok ? "✅" : "❌"} ${label}`);
  if (!ok) failures++;
};

console.log("=== Three.js Vendor & SW 快取 ===");
const requiredFiles = [
  "vendor/three/three.module.min.js",
  "vendor/three/addons/loaders/GLTFLoader.js",
  "vendor/three/addons/utils/BufferGeometryUtils.js",
  "js/avatar3d.js",
  "assets/models/hero_avatar.glb",
];
for (const f of requiredFiles) {
  check(existsSync(join(ROOT, f)), `檔案存在：${f}`);
}

const sw = readFileSync(join(ROOT, "sw.js"), "utf8");
for (const f of requiredFiles) {
  check(sw.includes(`'./${f}'`), `sw.js 快取清單包含 ./${f}`);
}

console.log("=== GLB 2.5D 立體人偶結構驗證 ===");
const glbPath = join(ROOT, "assets/models/hero_avatar.glb");
const buf = readFileSync(glbPath);
const magic = buf.toString("ascii", 0, 4);
const version = buf.readUInt32LE(4);
const fileSize = statSync(glbPath).size;
check(magic === "glTF" && version === 2, `合法 GLB v2 檔頭（size=${(fileSize / 1024).toFixed(1)} KB）`);
check(fileSize > 50_000 && fileSize < 5_000_000, "GLB 檔案大小在合理範圍（50 KB ~ 5 MB）");

const jsonLen = buf.readUInt32LE(12);
const jsonType = buf.toString("ascii", 16, 20);
check(jsonType === "JSON", "GLB 第一個 chunk 為 JSON");
const gltf = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
const nodeNames = new Set((gltf.nodes || []).map((n) => n.name));

const expectedNodes = [
  "AvatarRoot",
  "BodyPivot",
  "HeadPivot",
  "Layer_BackpackBack",
  "Layer_HairBack",
  "Layer_Body",
  "Layer_Shoes",
  "Layer_Bottom",
  "Layer_Top",
  "Layer_BackpackFront",
  "Layer_Head",
  "Layer_HairFront",
  "Layer_Hat",
  "Layer_Acc",
];
for (const n of expectedNodes) {
  check(nodeNames.has(n), `立體圖層／樞紐存在：${n}`);
}

console.log("=== renderAvatar 3D 屬性 ===");
const html = renderAvatar(defaultAvatar(), { size: 200, grade: 6, interactive: true });
check(html.includes('data-avatar-3d="1"'), "renderAvatar 輸出 data-avatar-3d");
check(html.includes('data-avatar-grade="6"'), "renderAvatar 輸出 data-avatar-grade");
check(html.includes('data-avatar-interactive="1"'), "renderAvatar 支援 interactive 屬性");

console.log(failures ? `\n${failures} 項失敗` : "\n全部通過");
process.exit(failures ? 1 : 0);
