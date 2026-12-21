#!/usr/bin/env node
// 端對端檢查：開一個只服務本資料夾的小伺服器，用無視窗 Edge 實際操作教學頁並截圖。
//   node tools/check.mjs <輸出資料夾>
// 會檢查：沒有 JS 錯誤、各步驟都能顯示、貼上輸出能抓到 KV ID／子網域／管理者 ID、zip 與頭像下載、程式碼導讀都找得到、講者視窗同步換頁。
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";

// 服務整個 LineBot 資料夾（教學頁會用到 ../common/）
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PAGE = "line-translate-bot-setup/index.html";
const out = process.argv[2];
if (!out) { console.error("用法：node tools/check.mjs <輸出資料夾>"); process.exit(1); }
mkdirSync(out, { recursive: true });
const dl = join(out, "download");
mkdirSync(dl, { recursive: true });

const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };
const server = createServer((req, res) => {
  const p = normalize(join(root, decodeURIComponent(new URL(req.url, "http://x").pathname)));
  if (!p.startsWith(root) || !existsSync(p) || statSync(p).isDirectory()) {
    const idx = join(p, "index.html");
    if (p.startsWith(root) && existsSync(idx)) { res.writeHead(200, { "content-type": TYPES[".html"] }); res.end(readFileSync(idx)); return; }
    res.writeHead(404); res.end(); return;
  }
  res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" });
  res.end(readFileSync(p));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const base = `http://127.0.0.1:${server.address().port}/`;

const port = 9300 + Math.floor(Math.random() * 500);
const edge = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const profile = mkdtempSync(join(tmpdir(), "edge-cdp-"));
const proc = spawn(edge, ["--headless=new", "--disable-gpu", "--no-first-run", "--hide-scrollbars",
  `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const errors = [];
const results = [];
const ok = (name, cond, detail = "") => { results.push(`${cond ? "✓" : "✗"} ${name}${detail ? "：" + detail : ""}`); if (!cond) process.exitCode = 1; };

async function connect(wsUrl, label) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  let id = 0;
  const pending = new Map();
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errors.push(`${label}: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") errors.push(`${label}: console.error ${m.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/favicon|tokens\.css/.test(m.params.entry.url ?? "")) errors.push(`${label}: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  });
  const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  await send("Runtime.enable");
  await send("Log.enable");
  await send("Page.enable");
  const js = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(`${expr.slice(0, 60)}… → ${r.result.exceptionDetails.exception?.description}`);
    return r.result?.result?.value;
  };
  const shot = async (name, full = false) => {
    let clip;
    if (full) {
      const m = await send("Page.getLayoutMetrics");
      clip = { x: 0, y: 0, width: m.result.cssContentSize.width, height: Math.min(m.result.cssContentSize.height, 6000), scale: 1 };
    }
    const s = await send("Page.captureScreenshot", { format: "png", ...(full ? { clip, captureBeyondViewport: true } : {}) });
    writeFileSync(join(out, name + ".png"), Buffer.from(s.result.data, "base64"));
  };
  return { ws, send, js, shot };
}

try {
  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page"); } catch { await sleep(200); }
  }
  const A = await connect(target.webSocketDebuggerUrl, "教學頁");
  await A.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 860, deviceScaleFactor: 1, mobile: false });
  await A.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dl });
  await A.send("Page.navigate", { url: base + PAGE });
  await sleep(1500);

  ok("bundle 載入", await A.js("window.TUTORIAL_BUNDLE.files.length >= 10"));
  ok("步驟數", (await A.js("document.querySelectorAll('#steps li').length")) === 14);
  await A.shot("0-開始");
  for (let i = 0; i < 14; i++) {
    await A.js(`location.hash = '#step-${i}'`);
    await sleep(250);
    if (!(await A.js("document.querySelector('#step h2').textContent"))) ok(`第 ${i} 步顯示`, false);
  }
  ok("每一步都能顯示", true);

  // 第 2 步：預設值下載 zip
  await A.js("location.hash = '#step-2'");
  await sleep(300);
  await A.shot("2-下載程式");
  await A.js("document.querySelector('[data-zip] button').click()");
  let zip;
  for (let i = 0; i < 30 && !zip; i++) { await sleep(300); zip = readdirSync(dl).find((f) => f.endsWith(".zip")); }
  ok("zip 下載", !!zip, zip);
  if (zip) { writeFileSync(join(dl, "first-" + zip), readFileSync(join(dl, zip))); rmSync(join(dl, zip)); }

  // 第 4 步：KV
  await A.js("location.hash = '#step-4'");
  await sleep(300);
  const sample = `🌀 Creating namespace with title "translate-settings"
✨ Success!
{
  "kv_namespaces": [
    {
      "binding": "translate_settings",
      "id": "5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f"
    }
  ]
}`;
  await A.js(`(() => { const ta = document.querySelector('[data-paste="ids"] textarea'); ta.value = ${JSON.stringify(sample)}; document.querySelector('[data-paste="ids"] button').click(); })()`);
  await sleep(300);
  let p = await A.js("JSON.parse(localStorage.getItem('ltb.params'))");
  ok("抓到 KV ID", p.KV_ID === "5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f", p.KV_ID);
  ok("沒有誤填 D1", !("D1_ID" in p));
  ok("wrangler.jsonc 代入 KV ID", (await A.js("document.querySelector('[data-gen] pre.code').textContent")).includes('"id": "5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f"'));
  await A.js("document.querySelector('[data-gen]').scrollIntoView()");
  await A.shot("4-KV");

  // 第 5 步：網址
  await A.js("location.hash = '#step-5'");
  await sleep(300);
  await A.js(`(() => { const ta = document.querySelector('[data-paste="url"] textarea'); ta.value = 'Deployed line-translate-bot triggers (0.9 sec)\\n  https://line-translate-bot.chen-home.workers.dev'; document.querySelector('[data-paste="url"] button').click(); })()`);
  await sleep(300);
  ok("抓到子網域", (await A.js("JSON.parse(localStorage.getItem('ltb.params')).SUBDOMAIN")) === "chen-home");

  // 第 9 步：管理者 ID
  await A.js("location.hash = '#step-9'");
  await sleep(300);
  const emptyOwner = await A.js("document.querySelector('[data-gen] pre.code').textContent");
  ok("管理者 ID 空白時畫面標示（空白）", emptyOwner.includes('"OWNER_USER_IDS": "（空白）"'));
  await A.js(`(() => { const ta = document.querySelector('[data-paste="owner"] textarea'); ta.value = '你的 LINE user ID：\\nUaaaabbbbccccddddeeeeffff00001111\\n\\n把它加到 OWNER_USER_IDS'; document.querySelector('[data-paste="owner"] button').click(); })()`);
  await sleep(300);
  p = await A.js("JSON.parse(localStorage.getItem('ltb.params'))");
  ok("抓到管理者 ID", p.OWNER_USER_IDS === "Uaaaabbbbccccddddeeeeffff00001111", p.OWNER_USER_IDS);
  ok("設定檔代入管理者 ID", (await A.js("document.querySelector('[data-gen] pre.code').textContent")).includes('"OWNER_USER_IDS": "Uaaaabbbbccccddddeeeeffff00001111"'));
  await A.js("document.querySelector('[data-paste=\"owner\"]').scrollIntoView()");
  await A.shot("9-管理者", true);

  // 填好後再下載 zip
  await A.js("location.hash = '#step-2'");
  await sleep(300);
  await A.js("document.querySelector('[data-zip] button').click()");
  let zip2;
  for (let i = 0; i < 30 && !zip2; i++) { await sleep(300); zip2 = readdirSync(dl).find((f) => f.endsWith(".zip") && !f.startsWith("first-")); }
  ok("填好後的 zip", !!zip2, zip2);

  // 第 6 步：頭像下載
  await A.js("location.hash = '#step-6'");
  await sleep(300);
  await A.js("document.querySelector('[data-download] button').click()");
  let png;
  for (let i = 0; i < 20 && !png; i++) { await sleep(300); png = readdirSync(dl).find((f) => f === "avatar.png"); }
  ok("頭像下載", !!png);

  // 第 11、12 步：導讀
  let broken = 0, tours = 0;
  for (const s of [11, 12]) {
    await A.js(`location.hash = '#step-${s}'`);
    await sleep(500);
    tours += await A.js("document.querySelectorAll('.tour').length");
    broken += await A.js("document.querySelectorAll('.tour .note').length");
  }
  ok("程式碼導讀都找得到", tours === 9 && broken === 0, `${tours} 段，${broken} 段找不到`);
  await A.js("document.querySelector('.tour').scrollIntoView()");
  await A.shot("12-程式碼導讀");

  // 教學者模式、講者視窗
  await A.js("location.hash = '#step-9'");
  await sleep(300);
  await A.send("Input.dispatchKeyEvent", { type: "keyDown", key: "t", text: "t" });
  await A.send("Input.dispatchKeyEvent", { type: "keyUp", key: "t" });
  await sleep(300);
  ok("教學者模式", await A.js("document.body.classList.contains('teacher')"));
  await A.send("Target.createTarget", { url: base + PAGE + "?view=presenter" });
  await sleep(500);
  const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === "page" && t.url.includes("presenter"));
  if (list.length) {
    const B = await connect(list[0].webSocketDebuggerUrl, "講者視窗");
    await sleep(800);
    ok("講者視窗顯示目前步驟", (await B.js("document.getElementById('p-title').textContent")) === (await A.js("document.querySelector('#step h2').textContent")));
    await B.js("document.getElementById('p-next-btn').click()");
    await sleep(600);
    ok("講者視窗換頁同步到教學頁", (await A.js("location.hash")) === "#step-10");
    B.ws.close();
  } else ok("講者視窗開啟", false);

  // 兩份教學的設定互不干擾
  ok("跟家庭管家教學的設定分開存", (await A.js("localStorage.getItem('lbt.params')")) === null);

  await A.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await A.js("document.body.classList.remove('teacher')");
  await A.js("location.hash = '#step-9'");
  await sleep(500);
  ok("手機沒有橫向溢出", (await A.js("document.documentElement.scrollWidth")) <= 390);
  await A.shot("9-手機");

  ok("沒有 JS 錯誤", errors.length === 0, errors.join(" | "));
  A.ws.close();
} finally {
  proc.kill();
  server.close();
  console.log(results.join("\n"));
}
