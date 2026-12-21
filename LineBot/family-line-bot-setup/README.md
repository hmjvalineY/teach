# 家庭 LINE 管家設定教學（family-line-bot-setup）

一步一步用 LINE 官方帳號＋Cloudflare Workers 免費方案架好「家庭 LINE 管家」：拍收據記帳、問 AI 查帳、帳本網頁。共 14 步。

教學者功能、檔案結構、`steps.js` 的寫法見 [../README.md](../README.md)。

## 原始專案與重新打包

原始程式：`H:\03_軟體開發與專案\生活應用程式開發專案\家庭LINE管家`（`worker/` 資料夾）。程式更新後：

```powershell
node tools/build-bundle.mjs "H:\03_軟體開發與專案\生活應用程式開發專案\家庭LINE管家"
node tools/check.mjs <截圖輸出資料夾>
```

`build-bundle.mjs` 會：

- 只收需要的檔案：不收 `.dev.vars`（本機密鑰）、`node_modules`、`.wrangler`、開發用截圖腳本。
- 把作者自己的 D1／KV ID、workers.dev 網址、模型設定換成 `{{參數}}`；註解裡的學校主機名稱改成「舊版」。
- `admin.mjs` 的 `richmenu` 改成直接上傳附上的選單圖（要重畫才加 `--render`，需要 Python＋Pillow）。
- 輸出前檢查沒有作者的私人資料（網址、ID、LINE 帳號、群組 ID）；有的話會停下來，不寫檔。
- 原始程式改到替換點時也會停下來，提醒你更新替換規則。

## 驗證紀錄

2026-12-21：`check.mjs` 18 項全過；下載的 zip 解壓後 `npm ci`、`npm test`（89 項全過）、`npm run typecheck`、`wrangler deploy --dry-run`（D1、KV、AI 綁定正確）都通過。
