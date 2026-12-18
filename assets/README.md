# 大廳聊天室 — 上線步驟（GitHub Pages + Supabase，全部免費）

一間可以走動、聊天、打鬧的客廳。網頁放 GitHub Pages，聊天與多人同步用
Supabase 免費方案。不用綁卡、不用買網域。

## 檔案清單（上傳到儲存庫的全部檔案）

| 檔案 | 說明 |
| --- | --- |
| `index.html` | 網頁本體（含場景、人物、聊天、連線程式） |
| `assets/` 整個資料夾 | 程式庫（Supabase、圖示、音效等，全部本機打包） |
| `supabase-setup.sql` | Supabase 建表指令（聊天紀錄，備份用，網站本身不會讀它） |
| `members-setup.sql` | 「聊聊身分證」建表指令（會員表＋RPC，備份用，網站本身不會讀它） |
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
   再開一個新查詢，把 `members-setup.sql` 整份貼上 → 按 **Run**。
   成功後會多出一張 `members` 表（聊聊身分證）與 4 個 RPC 函數。
   兩份 SQL 都可重複執行，不會刪掉既有聊天紀錄或會員。
   （還沒跑 `members-setup.sql` 之前，入口會顯示「身分證系統尚未啟用，
   請先以訪客進入」，訪客流程照常可用。）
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
  注意 `members-setup.sql` 裡的 `v_pass_hash` 也要換成同一個雜湊並重跑
  那份 SQL（申請身分證時後端會再驗一次通關密語，防止直接呼叫 RPC
  搶走英文）。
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
   把 `index.html`、`assets` 資料夾、`supabase-setup.sql`、
   `members-setup.sql`、`README.md`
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
2. 一邊用「申請身分證」申請一張（通關密語→抽英文→自選 4 數字）進大廳，
   另一邊用訪客（暱稱＋通關密語）進入；確認名字旁一個秀英文徽章、
   一個標「訪客」。再用身分證登入一次，暱稱與造型應該還原。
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
- **聊聊身分證**：入口三個方式——身分證登入／申請身分證／訪客進入。
  身分證是 1 個大寫英文（全大廳唯一，只發 26 張）＋自己選的 4 個數字
  （數字就是密碼，資料庫只存 bcrypt 雜湊）。申請要先輸入通關密語，
  系統隨機抽一個未被使用的英文（可按「換一個」重抽，申請完成才鎖定）。
  大廳裡只公開英文（名字旁的橘色徽章），4 個數字永遠不顯示；訪客名字旁
  標「訪客」，造型不保存。身分證登入者的暱稱、造型、狀態會存回身分證，
  換電腦登入就還原；同一張身分證在別處登入，先前那個會被踢下線。
  連續登入失敗 5 次會鎖定 10 分鐘（後端計數，防亂猜 4 位數）。
- **忘記 4 個數字**：沒有 email 就沒辦法自己找回，只能找管理員。
  管理員在 Supabase SQL Editor 執行 `members-setup.sql` 檔尾備忘的
  update 指令幫他重設一組新數字，再告訴他即可。
- 訪客的暱稱、造型、狀態只記在各自的瀏覽器裡；身分證登入者則存在
  身分證裡，不受換電腦或清瀏覽器資料影響。
