# LINE 翻譯小幫手設定教學（line-translate-bot-setup）

一步一步用 LINE 官方帳號＋Cloudflare Workers 免費方案架好「LINE 翻譯小幫手」：群組裡中文與印尼文等 7 種語言自動互譯，每個群組各自設定，稱謂規則可依群組情境自訂。共 14 步。

教學者功能、檔案結構、`steps.js` 的寫法見 [../README.md](../README.md)。

## 原始專案與重新打包

原始程式：`H:\03_軟體開發與專案\Line翻譯助理\line-translate-bot`。程式更新後：

```powershell
node tools/build-bundle.mjs "H:\03_軟體開發與專案\Line翻譯助理\line-translate-bot"
node tools/check.mjs <截圖輸出資料夾>
```

`build-bundle.mjs` 會：

- 只收 `src/`、`test/`、`assets/`、`README.md`、`package*.json`、`wrangler.jsonc`、`.gitignore`、`.gitattributes`；不收 `.git`、`node_modules`、`.wrangler`、`.dev.vars`，也不收上一層的 `帳號說明.txt`。
- 把 `wrangler.jsonc` 的 Worker 名稱、KV ID、預設語言、預設模型、**管理者 LINE user ID**，以及 README 裡的 workers.dev 網址換成 `{{參數}}`。
- 輸出前檢查沒有作者的私人資料（網址、KV ID、任何 LINE user／群組 ID）；有的話會停下來，不寫檔。

## 這份教學特別的地方

- **管理者 ID**：要先部署、在一對一聊天傳 `/myid` 才知道。教學第 9 步讓學員把回覆整段貼上，網頁自動抓出 ID、更新 `wrangler.jsonc`，再重新部署。可以先空著（檔案裡是空字串，沒有人能改設定）。
- **圖文選單**：管理者在一對一聊天傳 `/安裝選單`，由 Worker 自己呼叫 LINE API 安裝，不用另外執行指令。
- **客製化**（第 11 步）：說明 `ID_ADDRESS_RULES`、`ZH_KINSHIP_RULES` 兩段稱謂規則，適合當提示工程的教材。

## 驗證紀錄

2026-12-21：`check.mjs` 20 項全過（含 KV ID、子網域、管理者 ID 的自動擷取，頭像下載，講者視窗同步）；
下載的 zip 解壓後 `npm ci`、`npm test`（26 項全過）、`wrangler deploy --dry-run`（KV、AI、三個變數綁定正確）都通過。
