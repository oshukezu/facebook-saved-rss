# Facebook Saver（Obsidian 外掛）

把 Facebook 儲存項目匯入 Obsidian 整理：編輯書籤名、刪除、存成筆記，不用手動匯出匯入。

## 安裝
1. 把整個 `facebook-saver` 資料夾（manifest.json、main.js、styles.css）放進 vault 的 `.obsidian/plugins/facebook-saver/`
2. Obsidian 設定 → 第三方外掛 → 啟用 Facebook Saver
3. 左側 ribbon 的書籤圖示開啟整理介面

## 運作方式
- 外掛定期讀取 `bookmarks.json`（預設指向 GitHub repo 的 raw 網址，可在設定改）
- Facebook 有新儲存時，同步程式會把新項目加進 bookmarks.json，外掛下次同步就看得到
- 在介面按「存到 Obsidian」會直接在 vault 的 `Facebook Saved/` 建立 Markdown 筆記（含 frontmatter：標題、原文連結、儲存日期、分類）
- 在網頁 GUI 標記「存到 Obsidian」的項目，外掛同步時會自動建筆記（設定可關）
- 編輯/刪除預設只存在外掛本地；設定填入 fine-grained GitHub PAT（只給該 repo Contents 讀寫）後會同步回 bookmarks.json
