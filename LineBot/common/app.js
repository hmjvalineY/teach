// LINE 機器人設定教學（共用引擎）：步驟切換、參數代入、產生檔案與 zip、程式碼導讀、教學者模式、講者視窗、畫筆。
// 使用者填的值只存在這個瀏覽器（localStorage），不會送到任何地方。畫面上的動態文字一律用 textContent 放入。
(function () {
  "use strict";

  // 每份教學的 steps.js 設定 window.TUTORIAL：title、storageKey、PARAMS、TOUR、STEPS、readme()、browserDefault
  const T = window.TUTORIAL;
  const { PARAMS, TOUR, STEPS } = T;
  const BUNDLE = window.TUTORIAL_BUNDLE || { files: [], testCount: 0 };
  const FILES = new Map(BUNDLE.files.map((f) => [f.path, f]));
  const KEY = (T.storageKey || "lbt") + ".";
  const PRESENTER = new URLSearchParams(location.search).get("view") === "presenter";
  const TPL = /\{\{(\w+)\}\}/g;

  // ───────────── 儲存
  const store = {
    get(k, d) { try { const v = localStorage.getItem(KEY + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(KEY + k, JSON.stringify(v)); } catch { /* 無痕模式等 */ } },
    del(k) { try { localStorage.removeItem(KEY + k); } catch { } },
  };
  let params = store.get("params", {});
  let checks = store.get("checks", {});
  let current = 0;

  // ───────────── 小工具
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  function el(tag, attrs = {}, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === "class") e.className = v;
      else if (k === "text") e.textContent = v;
      else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid != null) e.append(kid);
    return e;
  }

  let toastTimer;
  function toast(msg, kind = "") {
    const t = $("#toast");
    t.textContent = msg;
    t.className = "toast show " + kind;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (t.className = "toast"), 2600);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = el("textarea", { style: "position:fixed;left:-9999px" });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      document.execCommand("copy");
      ta.remove();
    }
  }

  function download(name, blob) {
    const a = el("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }

  // ───────────── 參數
  function value(k) {
    if (k === "TEST_COUNT") return String(BUNDLE.testCount || "");
    const p = PARAMS[k];
    if (!p) return "";
    const v = params[k];
    return v == null || v === "" ? p.def : v;
  }
  function valid(k) {
    const p = PARAMS[k];
    const v = value(k);
    if (!v) return !!p.optional;
    if (p.options) return p.options.some(([o]) => o === v);
    return !p.pattern || p.pattern.test(v);
  }
  const isDemo = (k) => PARAMS[k] && PARAMS[k].def === "" && value(k) === PARAMS[k].demo;
  const missingKeys = () => Object.keys(PARAMS).filter((k) => !valid(k));

  /** 檔案內容用：缺的參數放提示文字 */
  function fill(text) {
    return text.replace(TPL, (m, k) => {
      if (k === "TEST_COUNT") return value(k);
      if (!PARAMS[k]) return m;
      const p = PARAMS[k];
      return valid(k) ? value(k) : ("missing" in p ? p.missing : (p.def || k));
    });
  }

  function setParam(k, v) {
    params[k] = v.trim();
    store.set("params", params);
    refreshDynamic();
  }

  // ───────────── 語法上色（簡易版：註解、字串、關鍵字、數字）
  const KW = {
    ts: "async await break case catch class const continue default delete else export extends false finally for from function if import in instanceof interface let new null of return static switch this throw true try type typeof undefined var void while satisfies",
    py: "and as assert break class continue def del elif else except False finally for from global if import in is lambda None not or pass raise return True try while with yield",
    sql: "select from where insert into values update set delete create table index if not exists primary key integer text default null and or on order by desc asc limit join left references unique conflict do excluded returning",
  };
  const LANG_RULES = {
    ts: { comment: String.raw`\/\/[^\n]*|\/\*[\s\S]*?\*\/`, string: String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\x60(?:\\.|[^\x60\\])*\x60`, kw: KW.ts },
    py: { comment: String.raw`#[^\n]*`, string: String.raw`"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`, kw: KW.py },
    sql: { comment: String.raw`--[^\n]*`, string: String.raw`'(?:''|[^'])*'`, kw: KW.sql, ci: true },
    powershell: { comment: String.raw`#[^\n]*`, string: String.raw`"(?:[^"\n])*"`, kw: "" },
    text: null,
  };
  function langOf(path) {
    const ext = (path.match(/\.(\w+)$/) || [])[1] || "";
    return { ts: "ts", js: "ts", mjs: "ts", json: "ts", jsonc: "ts", py: "py", sql: "sql", ps1: "powershell" }[ext] || "text";
  }
  /** 回傳 [[class, text], ...] */
  function tokenize(text, lang) {
    const r = LANG_RULES[lang];
    if (!r) return [["", text]];
    const parts = [`(${r.comment})`, `(${r.string})`, String.raw`(\b\d+(?:\.\d+)?\b)`];
    if (r.kw) parts.push(`\\b(${r.kw.split(" ").join("|")})\\b`);
    const re = new RegExp(parts.join("|"), "g" + (r.ci ? "i" : ""));
    const out = [];
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push(["", text.slice(last, m.index)]);
      const cls = m[1] ? "c" : m[2] ? "s" : m[3] ? "n" : "k";
      out.push([cls, m[0]]);
      last = re.lastIndex;
    }
    if (last < text.length) out.push(["", text.slice(last)]);
    return out;
  }

  /** 把一段文字（可能含 {{參數}}）放進 parent：參數用醒目的底色標出 */
  function appendWithParams(parent, text) {
    const re = new RegExp(TPL.source, "g");
    let last = 0, m;
    while ((m = re.exec(text))) {
      if (m.index > last) parent.append(text.slice(last, m.index));
      const k = m[1];
      if (k === "TEST_COUNT") parent.append(value(k));
      else if (!PARAMS[k]) parent.append(m[0]);
      else if (valid(k) && value(k) === "") parent.append(el("span", { class: "p empty", title: PARAMS[k].label + "（目前空白）", text: "（空白）" }));
      else if (valid(k)) parent.append(el("span", { class: "p" + (isDemo(k) ? " demo" : ""), title: PARAMS[k].label, text: value(k) }));
      else parent.append(el("span", { class: "p missing", title: "還沒填：" + PARAMS[k].label, text: "‹" + PARAMS[k].label + "›" }));
      last = re.lastIndex;
    }
    if (last < text.length) parent.append(text.slice(last));
  }

  function codeView(text, lang, { startLine = 1, numbers = true } = {}) {
    const code = el("code");
    for (const [cls, t] of tokenize(text, lang)) {
      if (!cls) appendWithParams(code, t);
      else { const s = el("span", { class: "t-" + cls }); appendWithParams(s, t); code.append(s); }
    }
    const pre = el("pre", { class: "code" }, code);
    if (!numbers) return pre;
    const n = text.split("\n").length;
    const gutter = el("pre", { class: "gutter", "aria-hidden": "true",
      text: Array.from({ length: n }, (_, i) => i + startLine).join("\n") });
    return el("div", { class: "codewrap" }, gutter, pre);
  }

  // ───────────── 特殊標記的元件
  function renderCmd(pre) {
    if (!pre.dataset.src) pre.dataset.src = pre.textContent.replace(/^\n+|\s+$/g, "");
    const src = pre.dataset.src;
    const lang = pre.dataset.lang || "text";
    const box = pre.closest(".cmd") || (() => {
      const b = el("div", { class: "cmd" });
      pre.replaceWith(b);
      b.append(pre);
      return b;
    })();
    $$(".cmd-head", box).forEach((h) => h.remove());
    const label = { powershell: "PowerShell", text: "文字" }[lang] || lang;
    const head = el("div", { class: "cmd-head" }, el("span", { text: label }),
      el("button", { class: "mini", type: "button", text: "📋 複製", onclick: () => {
        const miss = (src.match(TPL) || []).map((m) => m.slice(2, -2)).filter((k) => PARAMS[k] && !valid(k));
        copyText(fill(src));
        toast(miss.length ? `已複製；注意還沒填：${miss.map((k) => PARAMS[k].label).join("、")}` : "已複製", miss.length ? "warn" : "ok");
      } }));
    box.prepend(head);
    pre.textContent = "";
    pre.className = "code";
    for (const [cls, t] of tokenize(src, lang)) {
      if (!cls) appendWithParams(pre, t);
      else { const s = el("span", { class: "t-" + cls }); appendWithParams(s, t); pre.append(s); }
    }
  }

  function renderInlineTpl(e) {
    if (!e.dataset.src) e.dataset.src = e.textContent;
    e.textContent = "";
    appendWithParams(e, e.dataset.src);
  }

  function renderHref(a) {
    if (!a.dataset.hrefSrc) a.dataset.hrefSrc = a.getAttribute("data-tpl-href");
    const src = a.dataset.hrefSrc;
    const ok = (src.match(TPL) || []).every((m) => valid(m.slice(2, -2)));
    if (ok) a.href = fill(src); else a.removeAttribute("href");
    a.classList.toggle("disabled", !ok);
  }

  function renderParams(box) {
    if (box.dataset.built) { syncParamInputs(box); return; }
    box.dataset.built = "1";
    box.classList.add("params");
    const keys = box.dataset.params.split(",");
    const basic = keys.filter((k) => !PARAMS[k].advanced);
    const adv = keys.filter((k) => PARAMS[k].advanced);
    const field = (k) => {
      const p = PARAMS[k];
      const id = "f-" + k + "-" + Math.random().toString(36).slice(2, 7);
      const input = p.options
        ? el("select", { id, "data-key": k }, p.options.map(([v, t]) => el("option", { value: v, text: t })))
        : el("input", { id, "data-key": k, type: "text", spellcheck: "false", autocomplete: "off",
          placeholder: p.placeholder || p.def });
      input.addEventListener("input", () => setParam(k, input.value));
      input.addEventListener("change", () => setParam(k, input.value));
      return el("div", { class: "field", "data-field": k },
        el("label", { for: id, text: p.label }),
        input,
        el("div", { class: "help", text: p.help }),
        el("div", { class: "status" }));
    };
    box.append(...basic.map(field));
    if (adv.length) box.append(el("details", { class: "adv" }, el("summary", { text: "進階設定（通常不用改）" }), ...adv.map(field)));
    syncParamInputs(box);
  }

  function syncParamInputs(box) {
    for (const f of $$("[data-field]", box)) {
      const k = f.dataset.field;
      const p = PARAMS[k];
      const input = $("[data-key]", f);
      const shown = p.options ? value(k) : (params[k] ?? "");
      if (document.activeElement !== input && input.value !== shown) input.value = shown;
      const st = $(".status", f);
      const raw = (params[k] ?? "").trim();
      f.classList.remove("ok", "bad", "empty");
      if (raw === "" && p.def) { st.textContent = `使用預設值：${p.def}`; f.classList.add("ok"); }
      else if (raw === "") { st.textContent = p.optional ? "可以先空著，之後再填" : "還沒填"; f.classList.add("empty"); }
      else if (valid(k)) { st.textContent = isDemo(k) ? "✓ 格式正確（這是示範值，不能真的部署）" : "✓ 格式正確"; f.classList.add("ok"); }
      else { st.textContent = "✗ 格式不對：" + p.help; f.classList.add("bad"); }
    }
  }

  function renderPaste(box) {
    if (box.dataset.built) return;
    box.dataset.built = "1";
    box.classList.add("paste");
    const kind = box.dataset.paste;
    const PH = {
      url: "把部署成功後印出的網址那一行貼在這裡",
      owner: "把機器人回覆的「你的 LINE user ID：U……」整段貼在這裡（有好幾位管理者可以一起貼）",
      ids: "把 d1 create、kv namespace create 印出來的內容貼在這裡（可以兩段一起貼）",
    };
    const ta = el("textarea", { rows: kind === "ids" ? "5" : "2", spellcheck: "false",
      placeholder: box.dataset.placeholder || PH[kind] || "" });
    const btn = el("button", { class: "btn", type: "button", text: kind === "url" ? "🔍 抓出子網域" : "🔍 抓出 ID", onclick: () => {
      const t = ta.value;
      const got = [];
      if (kind === "owner") {
        const ids = [...new Set(t.match(/\bU[0-9a-f]{32}\b/g) || [])];
        if (ids.length) { params.OWNER_USER_IDS = ids.join(","); got.push(`管理者 ID ${ids.length} 個`); }
      } else if (kind === "url") {
        const m = t.match(/https?:\/\/([a-z0-9-]+)\.([a-z0-9-]+)\.workers\.dev/i);
        if (m) {
          if (m[1].toLowerCase() !== value("WORKER_NAME")) { params.WORKER_NAME = m[1].toLowerCase(); got.push("Worker 名稱"); }
          params.SUBDOMAIN = m[2].toLowerCase(); got.push("子網域");
        }
      } else {
        const d1 = t.match(/"?database_id"?\s*[:=]\s*"([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})"/i)
          || t.match(/\b([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\b/i);
        if (d1 && PARAMS.D1_ID) { params.D1_ID = d1[1].toLowerCase(); got.push("D1 ID"); }
        const kv = t.match(/"?id"?\s*[:=]\s*"([0-9a-f]{32})"/i);
        if (kv) { params.KV_ID = kv[1].toLowerCase(); got.push("KV ID"); }
      }
      if (!got.length) { toast("沒有找到，請確認貼的是指令的輸出", "warn"); return; }
      store.set("params", params);
      ta.value = "";
      refreshDynamic();
      toast("已填入：" + got.join("、"), "ok");
    } });
    box.append(ta, btn, el("span", { class: "hint", text: "只在你的瀏覽器裡處理，不會送出。" }));
  }

  function renderGen(box) {
    const path = box.dataset.gen;
    const f = FILES.get(path);
    box.textContent = "";
    box.classList.add("gen");
    if (!f) { box.append(el("p", { class: "note warn", text: "找不到檔案：" + path })); return; }
    const name = path.split("/").pop();
    const miss = (f.text.match(TPL) || []).map((m) => m.slice(2, -2)).filter((k, i, a) => PARAMS[k] && !valid(k) && a.indexOf(k) === i);
    const collapsed = box.hasAttribute("data-collapsed");
    const head = el("div", { class: "gen-head" },
      el("span", { class: "gen-path", text: "📄 " + path }),
      el("span", { class: "gen-btns" },
        el("button", { class: "mini", type: "button", text: "📋 複製", onclick: () => { copyText(fill(f.text)); toast("已複製 " + name, miss.length ? "warn" : "ok"); } }),
        el("button", { class: "mini primary", type: "button", text: "⬇ 下載", onclick: () => {
          download(name, new Blob([fill(f.text)], { type: "text/plain;charset=utf-8" }));
          toast(miss.length ? `已下載；還沒填：${miss.map((k) => PARAMS[k].label).join("、")}` : "已下載 " + name, miss.length ? "warn" : "ok");
        } })));
    box.append(head);
    if (miss.length) box.append(el("div", { class: "gen-miss", text: "⚠ 還沒填：" + miss.map((k) => PARAMS[k].label).join("、") + "（檔案裡會先放提示文字）" }));
    const view = codeView(f.text, langOf(path));
    if (collapsed) {
      const lines = f.text.split("\n");
      const hits = lines.map((l, i) => (l.match(TPL) ? i : -1)).filter((i) => i >= 0);
      if (hits.length) {
        const ex = el("div", { class: "gen-excerpt" }, el("div", { class: "hint", text: "跟你的設定有關的幾行：" }));
        for (const i of hits) ex.append(codeView(lines[i], langOf(path), { startLine: i + 1 }));
        box.append(ex);
      }
      box.append(el("details", {}, el("summary", { text: `看完整檔案（${lines.length} 行）` }), view));
    } else {
      box.append(view);
    }
  }

  function zipEntries() {
    const enc = new TextEncoder();
    const root = value("WORKER_NAME") + "/";
    const entries = BUNDLE.files.filter((f) => !(T.readme && f.path === "README.md")).map((f) => ({
      path: root + f.path,
      data: f.b64 ? Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)) : enc.encode(fill(f.text)),
    }));
    if (T.readme) entries.unshift({ path: root + "README.md", data: enc.encode(readme()) });
    return entries;
  }

  function readme() {
    const here = /^https?:/.test(location.protocol) ? location.href.replace(/[#?].*$/, "") : "（教學網頁）";
    return T.readme ? T.readme({ value, valid, fill, PARAMS, here, date: new Date().toLocaleString("zh-TW") }) : "";
  }

  /** 下載 bundle 裡的單一檔案（例如頭像圖片） */
  function renderDownload(box) {
    if (box.dataset.built) return;
    box.dataset.built = "1";
    const f = FILES.get(box.dataset.download);
    if (!f) { box.append(el("span", { class: "note warn", text: "找不到檔案：" + box.dataset.download })); return; }
    const name = f.path.split("/").pop();
    box.append(el("button", { class: "btn", type: "button", text: "⬇ 下載 " + name, onclick: () => {
      const blob = f.b64 ? new Blob([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], { type: "image/png" })
        : new Blob([fill(f.text)], { type: "text/plain;charset=utf-8" });
      download(name, blob);
      toast("已下載 " + name, "ok");
    } }));
  }

  function renderZip(box) {
    box.textContent = "";
    box.classList.add("zipbox");
    const miss = missingKeys();
    const demo = Object.keys(PARAMS).filter(isDemo);
    const size = BUNDLE.files.reduce((n, f) => n + (f.b64 ? f.b64.length * 0.75 : f.text.length), 0);
    box.append(
      el("div", { class: "zip-main" },
        el("button", { class: "btn big primary", type: "button", text: "⬇ 下載完整程式（zip）", onclick: () => {
          const name = `${value("WORKER_NAME")}.zip`;
          download(name, window.makeZip(zipEntries()));
          toast(`已下載 ${name}`, "ok");
        } }),
        el("div", { class: "zip-info" },
          el("div", { text: `${BUNDLE.files.length + (T.readme && !FILES.has("README.md") ? 1 : 0)} 個檔案，約 ${Math.round(size / 1024)} KB；資料夾名稱：${value("WORKER_NAME")}` }),
          el("div", { class: "hint", text: `程式版本：${BUNDLE.builtAt || "未知"}，含 ${BUNDLE.testCount} 個自動測試` }))),
    );
    if (miss.length) box.append(el("div", { class: "zip-miss", text: "還沒填的設定會先放提示文字，之後再更新：" + miss.map((k) => PARAMS[k].label).join("、") }));
    if (demo.length) box.append(el("div", { class: "zip-demo", text: "⚠ 目前用的是示範值（" + demo.map((k) => PARAMS[k].label).join("、") + "），只能看，不能真的部署。" }));
  }

  function renderTour(box) {
    const t = TOUR[box.dataset.tour];
    box.textContent = "";
    box.classList.add("tour");
    if (!t) return;
    const f = FILES.get(t.file);
    const lines = f ? f.text.split("\n") : [];
    const i = lines.findIndex((l) => l.includes(t.from));
    box.append(el("h3", { text: t.title }));
    if (i < 0) { box.append(el("p", { class: "note warn", text: `找不到 ${t.file} 裡的這段程式（程式可能改版了）` })); return; }
    box.append(el("div", { class: "tour-file" },
      el("button", { class: "linklike", type: "button", text: `${t.file}：第 ${i + 1} 行`, onclick: () => openInBrowser(t.file, i + 1) })));
    box.append(codeView(lines.slice(i, i + t.lines).join("\n"), langOf(t.file), { startLine: i + 1 }));
    const ul = el("ul", { class: "points" });
    for (const p of t.points) { const li = el("li"); li.innerHTML = p; ul.append(li); } // points 是本檔案自己寫的靜態內容
    box.append(ul);
  }

  let browserFile = T.browserDefault || (BUNDLE.files[0] && BUNDLE.files[0].path);
  let browserLine = 0;
  function renderBrowser(box) {
    box.textContent = "";
    box.classList.add("browser");
    const list = el("div", { class: "b-list", role: "listbox", "aria-label": "檔案" });
    let lastDir = "";
    for (const f of BUNDLE.files) {
      const dir = f.path.slice(0, f.path.lastIndexOf("/"));
      if (dir !== lastDir) { list.append(el("div", { class: "b-dir", text: dir + "/" })); lastDir = dir; }
      list.append(el("button", { type: "button", class: "b-file" + (f.path === browserFile ? " on" : ""),
        text: f.path.slice(dir.length + 1), title: f.path,
        onclick: () => { browserFile = f.path; browserLine = 0; renderBrowser(box); } }));
    }
    const f = FILES.get(browserFile);
    const view = el("div", { class: "b-view" }, el("div", { class: "b-path", text: browserFile }));
    if (f && f.b64) view.append(el("img", { class: "shot", alt: browserFile, src: "data:image/png;base64," + f.b64 }));
    else if (f) view.append(codeView(f.text, langOf(browserFile)));
    box.append(list, view);
    if (browserLine) {
      const wrap = $(".codewrap", view);
      if (wrap) requestAnimationFrame(() => {
        const lh = parseFloat(getComputedStyle($(".gutter", wrap)).lineHeight) || 20;
        wrap.scrollTop = Math.max(0, (browserLine - 3) * lh);
        view.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  }
  function openInBrowser(file, line) {
    browserFile = file;
    browserLine = line;
    const b = $("[data-browser]");
    if (b) renderBrowser(b);
  }

  function renderChecks(root, stepIndex) {
    $$("ul.check", root).forEach((ul, u) => {
      $$(":scope > li", ul).forEach((li, n) => {
        if (li.dataset.built) return;
        li.dataset.built = "1";
        const id = `s${stepIndex}-${u}-${n}`;
        const cb = el("input", { type: "checkbox", id: "cb-" + id });
        cb.checked = !!checks[id];
        cb.addEventListener("change", () => {
          checks[id] = cb.checked;
          if (!cb.checked) delete checks[id];
          store.set("checks", checks);
          renderNav();
          broadcast({ type: "checks" });
        });
        const label = el("label", { for: "cb-" + id });
        while (li.firstChild) label.append(li.firstChild);
        li.append(cb, label);
      });
    });
  }

  function stepCheckIds(i) {
    const tmp = document.createElement("div");
    tmp.innerHTML = STEPS[i].body;
    const ids = [];
    $$("ul.check", tmp).forEach((ul, u) => $$(":scope > li", ul).forEach((li, n) => ids.push(`s${i}-${u}-${n}`)));
    return ids;
  }
  const CHECK_IDS = STEPS.map((_, i) => stepCheckIds(i));
  const stepDone = (i) => CHECK_IDS[i].length > 0 && CHECK_IDS[i].every((id) => checks[id]);

  /** 參數變了：重畫目前畫面上跟參數有關的部分 */
  function refreshDynamic(root = document) {
    $$("pre[data-tpl]", root).forEach(renderCmd);
    $$("code[data-tpl]", root).forEach(renderInlineTpl);
    $$("[data-tpl-href]", root).forEach(renderHref);
    $$("[data-params]", root).forEach(renderParams);
    $$("[data-paste]", root).forEach(renderPaste);
    $$("[data-gen]", root).forEach(renderGen);
    $$("[data-zip]", root).forEach(renderZip);
    $$("[data-download]", root).forEach(renderDownload);
    $$("[data-tour]", root).forEach(renderTour);
    $$("[data-browser]", root).forEach(renderBrowser);
    updateDemoBanner();
  }

  function updateDemoBanner() {
    const b = $("#demo-banner");
    if (!b) return;
    const demo = Object.keys(PARAMS).filter(isDemo);
    b.hidden = !demo.length;
  }

  // ───────────── 步驟切換
  function renderNav() {
    const nav = $("#steps");
    if (!nav) return;
    nav.textContent = "";
    STEPS.forEach((s, i) => {
      const done = stepDone(i);
      nav.append(el("li", {},
        el("a", { href: "#step-" + i, class: (i === current ? "on " : "") + (done ? "done" : ""), "aria-current": i === current ? "step" : null },
          el("span", { class: "num", text: done ? "✓" : String(i) }),
          el("span", { class: "ttl", text: s.title }),
          el("span", { class: "time", text: s.time }))));
    });
    const total = CHECK_IDS.flat().length;
    const got = CHECK_IDS.flat().filter((id) => checks[id]).length;
    const bar = $("#progress-bar");
    if (bar) { bar.style.width = (total ? (got / total) * 100 : 0) + "%"; bar.parentElement.title = `完成 ${got}／${total} 項`; }
    const pt = $("#progress-text");
    if (pt) pt.textContent = `${got}／${total}`;
  }

  function renderStep() {
    const s = STEPS[current];
    const main = $("#step");
    main.textContent = "";
    main.append(
      el("div", { class: "step-meta" },
        el("span", { class: "badge", text: current === 0 ? "開始" : `第 ${current} 步` }),
        el("span", { class: "of", text: `共 ${STEPS.length - 1} 步` }),
        el("span", { class: "time", text: "⏱ " + s.time })),
      el("h2", { id: "step-title", tabindex: "-1", text: s.title }),
      el("p", { class: "goal" }, el("b", { text: "目標：" }), s.goal));
    const body = el("div", { class: "step-body" });
    body.innerHTML = s.body; // 本檔案自己寫的靜態內容
    main.append(body);
    if (s.teacher) {
      const t = el("aside", { class: "teacher-note" }, el("div", { class: "tn-head", text: "🎓 教學者備註" }));
      const tb = el("div");
      tb.innerHTML = s.teacher;
      t.append(tb);
      main.append(t);
    }
    $$("[data-bundle-img]", main).forEach((img) => {
      const f = FILES.get(img.dataset.bundleImg);
      if (f && f.b64) img.src = "data:image/png;base64," + f.b64;
    });
    renderChecks(main, current);
    refreshDynamic(main);
    main.append(el("nav", { class: "pager" },
      current > 0 ? el("a", { class: "btn", href: "#step-" + (current - 1), text: "← " + STEPS[current - 1].title }) : el("span"),
      current < STEPS.length - 1 ? el("a", { class: "btn primary", href: "#step-" + (current + 1), text: STEPS[current + 1].title + " →" }) : el("span")));
    renderNav();
    clearPen();
  }

  function go(i, { fromRemote = false } = {}) {
    i = Math.max(0, Math.min(STEPS.length - 1, i));
    if (location.hash !== "#step-" + i) {
      history.replaceState(null, "", "#step-" + i);
    }
    if (i === current && $("#step").childElementCount) return;
    current = i;
    store.set("step", i);
    renderStep();
    window.scrollTo({ top: 0 });
    $("#step-title")?.focus({ preventScroll: true });
    document.body.classList.remove("nav-open");
    if (!fromRemote) broadcast({ type: "nav", step: i });
  }

  // ───────────── 教學者模式、講者視窗同步
  let channel = null;
  try { channel = new BroadcastChannel(KEY + "sync"); } catch { channel = null; }
  function broadcast(msg) {
    msg.at = Date.now();
    if (channel) channel.postMessage(msg);
    else store.set("sync", msg);
  }
  function onRemote(msg) {
    if (!msg) return;
    if (msg.type === "nav") {
      if (PRESENTER) presenterGo(msg.step, true);
      else go(msg.step, { fromRemote: true });
    } else if (msg.type === "checks") {
      checks = store.get("checks", {});
      if (!PRESENTER) { renderNav(); $$("ul.check input", $("#step")).forEach((cb) => (cb.checked = !!checks[cb.id.slice(3)])); }
    } else if (msg.type === "hello" && !PRESENTER) {
      broadcast({ type: "nav", step: current });
    }
  }
  if (channel) channel.onmessage = (e) => onRemote(e.data);
  window.addEventListener("storage", (e) => { if (e.key === KEY + "sync" && e.newValue) onRemote(JSON.parse(e.newValue)); });

  function setTeacher(on) {
    document.body.classList.toggle("teacher", on);
    store.set("teacher", on);
    $("#btn-teacher")?.setAttribute("aria-pressed", String(on));
    if (!on) setPen(false);
  }

  // 計時器
  let timerStart = 0, timerAcc = 0, timerTick = null;
  function timerText() {
    const ms = timerAcc + (timerStart ? Date.now() - timerStart : 0);
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
  }
  function timerToggle() {
    if (timerStart) { timerAcc += Date.now() - timerStart; timerStart = 0; clearInterval(timerTick); }
    else { timerStart = Date.now(); timerTick = setInterval(timerPaint, 500); }
    timerPaint();
  }
  function timerReset() { timerStart = 0; timerAcc = 0; clearInterval(timerTick); timerPaint(); }
  function timerPaint() {
    $$(".timer").forEach((t) => { t.textContent = "⏱ " + timerText(); t.classList.toggle("running", !!timerStart); });
  }

  // 字級
  let zoom = store.get("zoom", 1);
  function setZoom(z) {
    zoom = Math.max(0.8, Math.min(1.8, Math.round(z * 10) / 10));
    document.documentElement.style.setProperty("--zoom", zoom);
    store.set("zoom", zoom);
  }

  // 畫筆
  let penOn = false, drawing = false, penColor = "#e8590c";
  const canvas = () => $("#pen");
  function setPen(on) {
    penOn = on;
    document.body.classList.toggle("pen-on", on);
    $("#btn-pen")?.setAttribute("aria-pressed", String(on));
    if (on) sizeCanvas();
  }
  function sizeCanvas() {
    const c = canvas();
    if (!c) return;
    const r = window.devicePixelRatio || 1;
    if (c.width !== innerWidth * r || c.height !== innerHeight * r) {
      c.width = innerWidth * r;
      c.height = innerHeight * r;
      const g = c.getContext("2d");
      g.scale(r, r);
    }
  }
  function clearPen() {
    const c = canvas();
    if (!c) return;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
  }
  function initPen() {
    const c = canvas();
    if (!c) return;
    let last = null;
    c.addEventListener("pointerdown", (e) => { if (!penOn) return; drawing = true; last = [e.clientX, e.clientY]; c.setPointerCapture(e.pointerId); });
    c.addEventListener("pointermove", (e) => {
      if (!drawing) return;
      const g = c.getContext("2d");
      g.strokeStyle = penColor; g.lineWidth = 4; g.lineCap = "round"; g.lineJoin = "round";
      g.beginPath(); g.moveTo(last[0], last[1]); g.lineTo(e.clientX, e.clientY); g.stroke();
      last = [e.clientX, e.clientY];
    });
    const stop = () => { drawing = false; };
    c.addEventListener("pointerup", stop);
    c.addEventListener("pointercancel", stop);
    addEventListener("resize", () => { if (penOn) { sizeCanvas(); } });
  }

  function fillDemo() {
    for (const k of Object.keys(PARAMS)) if (!valid(k) || PARAMS[k].def === "") params[k] = PARAMS[k].demo;
    store.set("params", params);
    refreshDynamic();
    $$("[data-params]").forEach((b) => syncParamInputs(b));
    toast("已填入示範值：可以示範產生檔案，但不能真的部署", "warn");
  }
  function clearDemo() {
    for (const k of Object.keys(PARAMS)) if (isDemo(k)) delete params[k];
    store.set("params", params);
    refreshDynamic();
    toast("已清除示範值", "ok");
  }

  function fullscreen() {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast("這個瀏覽器不允許全螢幕", "warn"));
  }

  function openPresenter() {
    const u = new URL(location.href);
    u.search = "?view=presenter";
    u.hash = "";
    const w = window.open(u.href, "lbt-presenter", "width=900,height=700");
    if (!w) toast("瀏覽器擋住了彈出視窗，請允許後再試", "warn");
  }

  function toggleDialog(id) {
    const d = $("#" + id);
    if (!d) return;
    if (d.open) d.close(); else d.showModal();
  }

  // ───────────── 鍵盤
  function onKey(e) {
    const tag = (e.target.tagName || "").toLowerCase();
    if (["input", "textarea", "select"].includes(tag) || e.target.isContentEditable) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    const teacher = document.body.classList.contains("teacher");
    const next = () => (PRESENTER ? presenterGo(pCurrent + 1) : go(current + 1));
    const prev = () => (PRESENTER ? presenterGo(pCurrent - 1) : go(current - 1));
    if (k === "ArrowRight" || k === "PageDown") { e.preventDefault(); next(); }
    else if (k === "ArrowLeft" || k === "PageUp") { e.preventDefault(); prev(); }
    else if (k === "Escape" && penOn) setPen(false);
    else if (PRESENTER) {
      if (k === " ") { e.preventDefault(); timerToggle(); }
    }
    else if (k === "t" || k === "T") setTeacher(!teacher);
    else if (k === "s" || k === "S") document.body.classList.toggle("nav-hidden");
    else if (k === "?") toggleDialog("keys");
    else if (teacher && (k === "p" || k === "P")) setPen(!penOn);
    else if (teacher && (k === "c" || k === "C")) clearPen();
    else if (teacher && (k === "f" || k === "F")) fullscreen();
    else if (teacher && (k === "+" || k === "=")) setZoom(zoom + 0.1);
    else if (teacher && (k === "-" || k === "_")) setZoom(zoom - 0.1);
    else if (teacher && k === "0") setZoom(1);
  }

  // ───────────── 講者視窗
  let pCurrent = 0;
  function presenterGo(i, fromRemote = false) {
    pCurrent = Math.max(0, Math.min(STEPS.length - 1, i));
    const s = STEPS[pCurrent];
    $("#p-badge").textContent = pCurrent === 0 ? "開始" : `第 ${pCurrent} 步／共 ${STEPS.length - 1} 步`;
    $("#p-title").textContent = s.title;
    $("#p-goal").textContent = "目標：" + s.goal + "　（建議 " + s.time + "）";
    const notes = $("#p-notes");
    notes.innerHTML = s.teacher || "<p>（這一步沒有備註）</p>"; // 本檔案自己寫的靜態內容
    $$("code[data-tpl]", notes).forEach(renderInlineTpl);
    const tmp = document.createElement("div");
    tmp.innerHTML = s.body;
    const items = $$("ul.check > li", tmp).map((li) => li.textContent.trim());
    const ck = $("#p-checks");
    ck.textContent = "";
    for (const t of items) ck.append(el("li", { text: t }));
    $("#p-checks-wrap").hidden = !items.length;
    $("#p-next").textContent = pCurrent < STEPS.length - 1 ? `下一步：${STEPS[pCurrent + 1].title}` : "這是最後一步";
    if (!fromRemote) broadcast({ type: "nav", step: pCurrent });
  }

  function initPresenter() {
    document.body.classList.add("presenter");
    document.title = "講者視窗｜" + (T.title || document.title);
    $("#app").hidden = true;
    $("#presenter").hidden = false;
    $("#p-prev").addEventListener("click", () => presenterGo(pCurrent - 1));
    $("#p-next-btn").addEventListener("click", () => presenterGo(pCurrent + 1));
    $(".timer", $("#presenter")).addEventListener("click", timerToggle);
    $("#p-timer-reset").addEventListener("click", timerReset);
    presenterGo(store.get("step", 0), true);
    broadcast({ type: "hello" });
    timerPaint();
  }

  // ───────────── 啟動
  function init() {
    setZoom(zoom);
    document.addEventListener("keydown", onKey);
    if (PRESENTER) { initPresenter(); return; }
    if (!BUNDLE.files.length) {
      $("#step").append(el("p", { class: "note danger", text: "找不到 source-bundle.js，無法產生檔案。請確認它和 index.html 放在同一個資料夾。" }));
    }
    initPen();
    setTeacher(store.get("teacher", false));
    $("#btn-teacher").addEventListener("click", () => setTeacher(!document.body.classList.contains("teacher")));
    $("#btn-menu").addEventListener("click", () => document.body.classList.toggle("nav-open"));
    $("#btn-settings").addEventListener("click", () => toggleDialog("settings"));
    $("#btn-keys").addEventListener("click", () => toggleDialog("keys"));
    $$("[data-close]").forEach((b) => b.addEventListener("click", () => b.closest("dialog").close()));
    $("#clear-params").addEventListener("click", () => {
      if (!confirm("清除你在這個網頁填的所有名稱和 ID？（不影響已經下載的檔案和 Cloudflare 上的東西）")) return;
      params = {}; store.del("params");
      $$("[data-params]").forEach((b) => { delete b.dataset.built; b.textContent = ""; });
      refreshDynamic(); toast("已清除", "ok");
    });
    $("#clear-checks").addEventListener("click", () => {
      if (!confirm("清除所有步驟的勾選？")) return;
      checks = {}; store.del("checks"); renderStep(); toast("已清除", "ok");
    });
    $("#clear-demo").addEventListener("click", clearDemo);
    // 教學者工具列
    $("#t-prev").addEventListener("click", () => go(current - 1));
    $("#t-next").addEventListener("click", () => go(current + 1));
    $("#t-zoom-out").addEventListener("click", () => setZoom(zoom - 0.1));
    $("#t-zoom-in").addEventListener("click", () => setZoom(zoom + 0.1));
    $("#btn-pen").addEventListener("click", () => setPen(!penOn));
    $("#t-clear").addEventListener("click", clearPen);
    $$("[data-pen-color]").forEach((b) => b.addEventListener("click", () => { penColor = b.dataset.penColor; setPen(true); $$("[data-pen-color]").forEach((x) => x.classList.toggle("on", x === b)); }));
    $("#t-full").addEventListener("click", fullscreen);
    $("#t-presenter").addEventListener("click", openPresenter);
    $("#t-demo").addEventListener("click", fillDemo);
    $(".timer", $("#teacher-bar")).addEventListener("click", timerToggle);
    $(".timer", $("#teacher-bar")).addEventListener("dblclick", timerReset);
    $("#demo-banner button").addEventListener("click", clearDemo);

    addEventListener("hashchange", () => {
      const m = location.hash.match(/^#step-(\d+)$/);
      if (m) go(Number(m[1]));
    });
    const m = location.hash.match(/^#step-(\d+)$/);
    current = -1;
    go(m ? Number(m[1]) : store.get("step", 0), { fromRemote: true });
    timerPaint();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
