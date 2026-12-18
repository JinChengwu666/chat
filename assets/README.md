# 大廳聊天室 — 上線步驟（GitHub Pages + Supabase，全部免費）

一間可以走動、聊天、打鬧的客廳。網頁放 GitHub Pages，聊天與多人同步用
Supabase 免費方案。不用綁卡、不用買網域。

## 檔案清單（上傳到儲存庫的全部檔案）

| 檔案 | 說明 |
| --- | --- |
| `index.html` | 網頁本體（含場景、人物、聊天、連線程式） |
| `assets/` 整個資料夾 | 程式庫（Supabase、圖示、音效等，全部本機打包） |
| `supabase-setup.sql` | Supabase 建表指令（備份用，網站本身不會讀它） |
| `README.md` | 本說明 |

## 第一步：申請 Supabase（免費）

1. 到 <https://supabase.com>，用你現有的 GitHub 帳號登入（不用另外註冊密碼）。
2. 按 **New project**：
   - Name 隨意，例如 `lobby-chat`
   - Database Password 自己設一組記下來（之後用不到，但建立時必填）
   - Region 選 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**，離台灣近、比較順
   - Plan 選 **Free**
3. 等專案建立完成（約 1～2 分鐘）。
4. 左側選單 **SQL Editor** → 把 `supabase-setup.sql` 整份貼上 → 按 **Run**。
   成功後會多出一張 `messages` 表（聊天紀錄＋狀態通知都存這裡）。
5. 左側選單 **Project Settings → API**，複製兩個值：
   - **Project URL**（長得像 `https://xxxx.supabase.co`）
   - **anon public** key（一長串文字）
   - ⚠️ `service_role` key 千萬不要複製到任何網頁或給任何人。

## 第二步：把設定填進 index.html

用記事本或 VS Code 開 `index.html`，搜尋 `CONFIG`，改這三格：

```js
const CONFIG = {
  requireEntry: true,
  passphraseHash: "…",           // ← 通關密語的 SHA-256 雜湊（不放明文）
  supabase: { url: "", anonKey: "" },  // ← 填上一步複製的 URL 與 anon key
};
```

- 通關密語只存 SHA-256 雜湊（`passphraseHash`），原始碼看不到明文；
  要換密語就把新密語的 SHA-256（小寫 hex）填進去，再告訴朋友。
  目前的暫定密語請向大廳主人索取，上線前務必換掉。
- `url`、`anonKey` 兩格都填 = 真人連線模式（只顯示真人，假人物消失）；
  任一空白 = 本機 demo 模式（假人物陪聊，不連任何後端）。
- anon key 本來就是設計給前端公開用的，放在網頁裡沒問題；
  資料庫權限已用 RLS 鎖成「只能讀＋新增」，網頁端刪改不了紀錄。

## 第三步：用現有 GitHub 開新儲存庫上線

1. 登入 GitHub → 右上 **+ → New repository**：
   - Repository name 隨意，例如 `lobby-chat`
   - 選 **Public**（免費帳號的 GitHub Pages 需要公開儲存庫）
   - 其他不用勾，按 **Create repository**
2. 在新儲存庫頁面按 **uploading an existing file**（或 Add file → Upload files），
   把 `index.html`、`assets` 資料夾、`supabase-setup.sql`、`README.md`
   全部拖進去 → 按 **Commit changes**。
   - 注意 `assets` 要整包上傳，裡面的檔案一個都不能少。
3. 儲存庫 **Settings → Pages**：
   - Source 選 **Deploy from a branch**
   - Branch 選 **main**、資料夾選 **/ (root)** → **Save**
4. 等 1～2 分鐘，網址就是：
   `https://你的GitHub帳號.github.io/儲存庫名/`
   把網址＋通關密語給朋友，就能一起進大廳。

之後要改密語或更新網頁：改好 `index.html` 後在儲存庫重新上傳覆蓋
（或直接在 GitHub 網頁上編輯 commit），Pages 會自動更新。

## 上線後自我測試（2 分鐘）

1. 用兩個不同的瀏覽器（或一個正常視窗＋一個無痕視窗）開網址。
2. 兩邊各取不同暱稱、輸入通關密語進入。
3. 確認：看得到對方人物、走動位置同步、聊天泡泡與紀錄即時出現、
   貼圖／表情／狀態切換同步、Z/X/C/V 互動與抓人放下都正常、
   右上角連線燈是綠色「連線中」。
4. 重新整理一邊：最近 100 則聊天紀錄還在。

## 注意事項

- **免費方案久未使用會暫停**：Supabase 免費專案閒置約一週會自動暫停，
  到 Supabase 後台按 **Restore** 即可恢復，資料不會不見。
- **通關密語是前端門檻，不是帳號系統**：知道網址的人理論上能繞過密語
  直接讀寫聊天紀錄（anon key 是公開的）。只把網址給朋友，
  不要在裡面聊敏感內容；想換密語就改 `CONFIG.passphraseHash` 重新上傳。
- **清理聊天紀錄**：登入 Supabase 後台 → Table Editor → `messages` 表，
  可以直接看／刪紀錄。
- 暱稱、造型、狀態會記在各自的瀏覽器裡，下次進來按「快速回大廳」即可。
