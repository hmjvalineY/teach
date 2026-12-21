# LINE 機器人 × Cloudflare 教學

一步一步教人用 **LINE 官方帳號＋Cloudflare Workers 免費方案** 架設 LINE 機器人。每份教學都能讓學員填參數產生設定檔、下載完整程式 zip，並有教學者模式。

- 學員填的值只存在自己的瀏覽器（localStorage，每份教學分開存），不會送到任何地方。網頁不會要 Channel secret 和 access token。
- 純靜態網頁，不需要建置。可以直接雙擊開啟，也放在 GitHub Pages：<https://hmjvaliney.github.io/teach/LineBot/>

## 結構

```
教學網頁區/
├─ index.html                       首頁「AI 與工具」區的「LINE 機器人教學」卡片 → LineBot/index.html
├─ nav-global.js、sitemap.xml        全站搜尋與網站地圖
└─ LineBot/
   ├─ index.html                    教學索引（專案卡片）
   ├─ common/                       所有教學共用：app.js（互動邏輯）、zip.js（產生 zip）、tutorial.css（樣式）
   ├─ family-line-bot-setup/        家庭 LINE 管家（拍收據記帳）
   └─ line-translate-bot-setup/     LINE 翻譯小幫手（群組自動翻譯）
```

每份教學資料夾裡：

| 檔案 | 內容 |
|---|---|
| `index.html` | 頁面骨架（標題不同，其餘相同） |
| `steps.js` | **教學內容**：每一步的說明、指令、教學者備註、參數定義、程式碼導讀，以及 `window.TUTORIAL` 的設定（標題、儲存代號…）。要改教學內容就改這個檔 |
| `source-bundle.js` | 打包好的程式碼（由 `tools/build-bundle.mjs` 產生，不要手改） |
| `tools/build-bundle.mjs` | 從原始專案產生 `source-bundle.js`：只收需要的檔案、把作者的 ID 換成 `{{參數}}`、發現私人資料就停下來 |
| `tools/private-patterns.local.txt` | **只在本機、不進 git**：打包時額外要擋的私人字串（每行一個正規表示式，例如官方帳號 ID、群組 ID）。原始專案設定裡的 ID、workers.dev 子網域會自動擋，不用寫在這裡。新電腦上沒有這個檔時，打包會提醒 |
| `tools/check.mjs` | 用無視窗 Edge 實際操作一遍並截圖 |
| `README.md` | 這份教學的原始專案位置與重新打包的指令 |

## 教學者怎麼用

| 功能 | 怎麼開 |
|---|---|
| 教學者模式（顯示每一步的講解重點、工具列） | 右上「🎓 教學者模式」或按 `T` |
| 換頁 | `←` `→`（簡報筆的翻頁鍵也可以） |
| 講者視窗：另開一個視窗看備註、計時，換頁會同步 | 工具列「🖥 講者視窗」（投影主畫面，自己看講者視窗） |
| 畫筆、清除 | `P`、`C`，或工具列的 ✏️ 🧽；`Esc` 結束畫筆 |
| 字放大／縮小 | `+` `-`，`0` 還原 |
| 全螢幕 | `F` |
| 示範值：填入假的 ID，不用真的帳號也能示範產生檔案 | 工具列「🧪 示範值」 |
| 隱藏步驟清單 | `S` |

講者視窗用 BroadcastChannel 同步，兩個視窗要是同一個瀏覽器、同一個網址來源。

## 新增一個專案的教學

1. 複製一份現有教學資料夾成 `LineBot/<名稱>-setup/`，改 `index.html` 的標題。
2. 改 `tools/build-bundle.mjs`：要收哪些檔案、哪些值換成 `{{參數}}`、哪些私人資料要擋。
3. 改 `steps.js`：參數、步驟內容、程式碼導讀；`window.TUTORIAL.storageKey` 要換一個沒用過的代號。
4. 改 `tools/check.mjs` 的檢查情境，跑過並看截圖。
5. `LineBot/index.html` 加一張卡片；`nav-global.js`、`sitemap.xml` 各加一行。

## `steps.js` 可以用的特殊標記

| 標記 | 作用 |
|---|---|
| `<pre data-tpl data-lang="powershell">指令 {{參數}}</pre>` | 指令區塊，代入參數、可複製 |
| `<code data-tpl>{{參數}}</code>`、`<a data-tpl-href="…{{參數}}…">` | 文字、連結中代入參數 |
| `<div data-params="A,B"></div>` | 參數表單 |
| `<div data-paste="ids｜url｜owner"></div>` | 貼上指令輸出或機器人回覆，自動抓 ID、子網域、管理者 ID |
| `<div data-gen="路徑"></div>`（可加 `data-collapsed`） | 依參數產生的檔案：預覽、複製、下載 |
| `<div data-zip></div>` | 下載完整程式 zip |
| `<div data-download="路徑"></div>`、`<img data-bundle-img="路徑">` | 下載、顯示 bundle 裡的單一檔案（例如頭像） |
| `<div data-tour="代號"></div>`、`<div data-browser></div>` | 程式碼導讀、全部程式碼瀏覽 |
| `<ul class="check">` | 完成清單（會記住勾選） |

參數可設 `optional: true`（可以空著）、`missing`（還沒填時檔案裡放的文字）、`options`（下拉選單）、`advanced: true`（收在進階設定）。
