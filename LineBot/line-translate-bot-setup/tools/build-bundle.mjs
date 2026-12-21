#!/usr/bin/env node
// 把「LINE 翻譯小幫手」的程式打包成 source-bundle.js，讓教學網頁在瀏覽器裡產生 zip。
//
//   node tools/build-bundle.mjs <line-translate-bot 資料夾>
//
// 做三件事：
//   1. 只收需要的檔案（不收 .git、node_modules、.wrangler、.dev.vars）。
//   2. 把作者自己的設定（KV ID、管理者 LINE user ID、workers.dev 子網域、預設語言與模型）換成 {{參數}}。
//   3. 檢查輸出裡沒有作者的私人資料；有就停下來，不寫檔。
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = process.argv[2];
if (!src) {
  console.error("用法：node tools/build-bundle.mjs <line-translate-bot 資料夾>");
  process.exit(1);
}

const INCLUDE_DIRS = ["src", "test", "assets"];
const INCLUDE_FILES = ["README.md", "package.json", "package-lock.json", "wrangler.jsonc", ".gitignore", ".gitattributes"];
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

function must(text, from, to, file) {
  const hit = typeof from === "string" ? text.includes(from) : from.test(text);
  if (!hit) throw new Error(`${file}：找不到要替換的內容 ${from}`);
  return typeof from === "string" ? text.split(from).join(to) : text.replace(from, to);
}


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
  switch (path) {
    case "wrangler.jsonc":
      remember((text.match(/"binding": "SETTINGS", "id": "([0-9a-f]{32})"/) || [])[1]);
      for (const id of ((text.match(/"OWNER_USER_IDS": "([^"]*)"/) || [])[1] || "").split(",")) remember(id.trim());
      text = must(text, `"name": "line-translate-bot"`, `"name": "{{WORKER_NAME}}"`, path);
      text = must(text, /"binding": "SETTINGS", "id": "[0-9a-f]{32}"/, `"binding": "SETTINGS", "id": "{{KV_ID}}"`, path);
      text = must(text, /"FOREIGN_LANG": "[a-z]+"/, `"FOREIGN_LANG": "{{FOREIGN_LANG}}"`, path);
      text = must(text, /"DEFAULT_MODEL": "[a-z0-9]+"/, `"DEFAULT_MODEL": "{{DEFAULT_MODEL}}"`, path);
      text = must(text, /"OWNER_USER_IDS": "[^"]*"/, `"OWNER_USER_IDS": "{{OWNER_USER_IDS}}"`, path);
      break;
    case "README.md":
      for (const m of text.matchAll(/https:\/\/line-translate-bot\.([a-z0-9-]+)\.workers\.dev/g)) remember(m[1] + ".workers.dev");
      text = must(text, /https:\/\/line-translate-bot\.[a-z0-9-]+\.workers\.dev/, "https://{{WORKER_NAME}}.{{SUBDOMAIN}}.workers.dev", path);
      break;
  }
  return text;
}

// 一般性的檢查：任何 LINE user／群組 ID、寫在檔案裡的密鑰
const GENERIC = [/\b[UCR][0-9a-f]{32}\b/, /LINE_CHANNEL_SECRET\s*=\s*\S/, /LINE_CHANNEL_ACCESS_TOKEN\s*=\s*\S/];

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

const testCount = files.filter((f) => f.path.startsWith("test/") && f.path.endsWith(".test.js"))
  .reduce((n, f) => n + (f.text.match(/^\s*test\(/gm) ?? []).length, 0);
const bundle = { builtAt: new Date().toISOString().slice(0, 10), testCount, files };
const out = join(here, "..", "source-bundle.js");
writeFileSync(out, "// 由 tools/build-bundle.mjs 產生，請勿手動修改。\nwindow.TUTORIAL_BUNDLE = " + JSON.stringify(bundle) + ";\n", "utf8");
console.log(`已輸出 ${files.length} 個檔案（${testCount} 個測試）到 ${out}（${(statSync(out).size / 1024).toFixed(0)} KB）`);
