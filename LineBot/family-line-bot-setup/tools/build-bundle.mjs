#!/usr/bin/env node
// 把「家庭 LINE 管家」的程式打包成 source-bundle.js，讓教學網頁在瀏覽器裡產生 zip。
//
//   node tools/build-bundle.mjs <家庭LINE管家專案資料夾>
//
// 做三件事：
//   1. 只收需要的檔案（不收 .dev.vars、node_modules、.wrangler、開發用截圖腳本）。
//   2. 把作者自己的設定（D1／KV 的 ID、workers.dev 子網域…）換成 {{參數}}，網頁再依學員填的值換回去。
//   3. 檢查輸出裡沒有作者的私人資料；有就停下來，不寫檔。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) {
  console.error("用法：node tools/build-bundle.mjs <家庭LINE管家專案資料夾>");
  process.exit(1);
}
const worker = join(src, "worker");

// 收進 zip 的檔案（相對於專案資料夾）
const INCLUDE_DIRS = ["worker/src", "worker/test", "worker/migrations"];
const INCLUDE_FILES = [
  "worker/package.json", "worker/package-lock.json", "worker/tsconfig.json", "worker/vitest.config.ts",
  "worker/.gitignore", "worker/wrangler.jsonc", "worker/scripts/admin.mjs", "worker/scripts/richmenu.py",
  "design/richmenu/current/menu.png", "design/richmenu/current/layout.json",
];
const BINARY = /\.(png|jpg|jpeg|gif|webp)$/i;

function walk(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}

const paths = [
  ...INCLUDE_DIRS.flatMap((d) => walk(join(src, d)).map((p) => relative(src, p).split(sep).join("/"))),
  ...INCLUDE_FILES,
].sort();

/** 一定要換到的字串：換不到（原始程式改過了）就停下來，免得悄悄漏掉。 */
function must(text, from, to, file, { all = false } = {}) {
  const hit = typeof from === "string" ? text.includes(from) : from.test(text);
  if (!hit) throw new Error(`${file}：找不到要替換的內容 ${from}`);
  if (typeof from === "string") return all ? text.split(from).join(to) : text.replace(from, to);
  return text.replace(from, to);
}

const RICHMENU_OLD = `    const r = spawnSync(py, [join(here, "richmenu.py"), out], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }`;
const RICHMENU_NEW = `    // 教學版：已附上畫好的 menu.png，直接上傳；要自己重畫（需要 Python 與 Pillow）才加 --render
    if (rest[0] === "--render" || rest[0] === "--render-only" || !existsSync(join(out, "menu.png"))) {
      const r = spawnSync(py, [join(here, "richmenu.py"), out], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
      if (r.status !== 0) { console.error(r.stderr || r.stdout); process.exit(1); }
    }`;


// 私人資料的檢查清單：不寫死在這裡（這個檔會公開），而是
//   1. 從原始專案的設定自動找出（ID、workers.dev 子網域…），
//   2. 加上本機的 tools/private-patterns.local.txt（每行一個正規表示式，不進 git）。
const privateLiterals = new Set();
const remember = (v) => { if (v && v.length >= 6) privateLiterals.add(v); };
function privatePatterns() {
  const pats = [...privateLiterals].map((v) => new RegExp(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"));
  const local = join(here, "private-patterns.local.txt");
  if (existsSync(local)) {
    for (const line of readFileSync(local, "utf8").split(/\r?\n/)) if (line.trim() && !line.startsWith("#")) pats.push(new RegExp(line.trim(), "i"));
  } else {
    console.warn("（提醒）沒有 tools/private-patterns.local.txt，只用自動找出的項目檢查私人資料");
  }
  return pats;
}

function transform(path, text) {
  if (text.includes("{{")) throw new Error(`${path} 本身就有 {{，會跟參數記號混在一起`);
  // 註解裡「移植自 ○○ 版」提到作者以前的主機名稱，改成中性的說法
  text = text.replace(/(移植自|沿用) [A-Za-z0-9.-]+ 版/g, "$1舊版");
  // 作者的 workers.dev 網址 → 參數
  for (const m of text.matchAll(/https:\/\/family-line-bot\.([a-z0-9-]+)\.workers\.dev/g)) remember(m[1] + ".workers.dev");
  text = text.replace(/https:\/\/family-line-bot\.[a-z0-9-]+\.workers\.dev/g, "https://{{WORKER_NAME}}.{{SUBDOMAIN}}.workers.dev");
  switch (path) {
    case "worker/wrangler.jsonc":
      remember((text.match(/"database_id": "([0-9a-f-]{36})"/) || [])[1]);
      remember((text.match(/"id": "([0-9a-f]{32})"/) || [])[1]);
      text = must(text, `"name": "family-line-bot"`, `"name": "{{WORKER_NAME}}"`, path);
      text = must(text, "family-line-bot.<帳號子網域>.workers.dev", "{{WORKER_NAME}}.{{SUBDOMAIN}}.workers.dev", path);
      text = must(text, `"database_name": "family-bot"`, `"database_name": "{{D1_NAME}}"`, path);
      text = must(text, /"database_id": "[0-9a-f-]{36}"/, `"database_id": "{{D1_ID}}"`, path);
      text = must(text, /"id": "[0-9a-f]{32}"/, `"id": "{{KV_ID}}"`, path);
      text = must(text, /"VISION_MODEL": "[^"]+"/, `"VISION_MODEL": "{{VISION_MODEL}}"`, path);
      text = must(text, /"CHAT_MODEL": "[^"]+"/, `"CHAT_MODEL": "{{CHAT_MODEL}}"`, path);
      break;
    case "worker/package.json":
      text = must(text, "migrations apply family-bot --remote", "migrations apply {{D1_NAME}} --remote", path);
      break;
    case "worker/scripts/admin.mjs":
      text = must(text, `const DB = "family-bot";`, `const DB = "{{D1_NAME}}";`, path);
      text = must(text, RICHMENU_OLD, RICHMENU_NEW, path);
      text = must(text, "richmenu [--render-only]  重畫「管家選單」並上線（--render-only 只畫圖到 ../design/richmenu/current/）",
        "richmenu [--render|--render-only]  上傳「管家選單」（--render 先重畫，--render-only 只畫圖不上傳；重畫要 Python＋Pillow）", path);
      text = must(text, "| richmenu [--render-only]", "| richmenu [--render|--render-only]", path);
      break;
  }
  return text;
}

// 一般性的檢查：任何 LINE user／群組 ID、寫在檔案裡的密鑰
const GENERIC = [/\b[UC][0-9a-f]{32}\b/, /LINE_CHANNEL_SECRET\s*=\s*\S/, /LINE_CHANNEL_ACCESS_TOKEN\s*=\s*\S/];

const files = [];
for (const path of paths) {
  const buf = readFileSync(join(src, path));
  if (BINARY.test(path)) files.push({ path, b64: buf.toString("base64") });
  else files.push({ path, text: transform(path, buf.toString("utf8")) });
}
// 全部轉換完（私人項目都收集到了）才檢查
const FORBIDDEN = [...GENERIC, ...privatePatterns()];
for (const f of files) {
  if (!f.text) continue;
  for (const re of FORBIDDEN) {
    const m = f.text.match(re);
    if (m) throw new Error(`${f.path} 含有不該公開的內容（符合 ${re}）`);
  }
}

const tests = files.filter((f) => f.path.startsWith("worker/test/") && f.path.endsWith(".test.ts"))
  .reduce((n, f) => n + (f.text.match(/^\s*(it|test)\(/gm) ?? []).length, 0);
const bundle = {
  builtAt: new Date().toISOString().slice(0, 10),
  testCount: tests,
  files,
};
const out = join(here, "..", "source-bundle.js");
writeFileSync(out, "// 由 tools/build-bundle.mjs 產生，請勿手動修改。\nwindow.TUTORIAL_BUNDLE = " + JSON.stringify(bundle) + ";\n", "utf8");
const size = statSync(out).size;
console.log(`已輸出 ${files.length} 個檔案（約 ${tests} 個測試）到 ${out}（${(size / 1024).toFixed(0)} KB）`);
