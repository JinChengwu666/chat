# 大廳聊天室 — 上線步驟（GitHub Pages + Supabase，全部免費）

一間可以走動、聊天、打鬧的客廳。網頁放 GitHub Pages，聊天與多人同步用
Supabase 免費方案。不用綁卡、不用買網域。

> s92（2026-12-20）：造型面板文字清理——拿掉面板說明文字（「選一隻元素史萊姆，點了就立刻換上…暱稱請到『個人資料』修改」）、選擇列表每隻只顯示屬性名（水／火／葉…，不帶「史萊姆」）、預覽標籤拿掉「待機動畫＋元素特效」。版本戳 `20261220s92`（bin-data 場景素材未變）。
>
> s91（2026-12-20）：史萊姆素材改放 GitHub 同站——單主體版素材（sprites／animations／expressions-core／manifest.json version 5，十隻）放進 repo 的 `assets/slime/`（推送工具只收文字檔，圖檔比照 bin-data 以 base64 文字 `.txt` 存放、網頁解碼），網頁改抓同站 `assets/slime/manifest.json`，不再抓 Supabase slime-assets（空間快用完再搬 Supabase）；s90 按鍵修復與表情規則一併在公開版。版本戳 `20261220s91`（bin-data 場景素材未變）。
>
> s90（2026-12-20）：修按鍵沒反應（要先移動史萊姆按鍵才有反應）：聊天框是空的時候 Z／X／C／V、方向鍵、空白鍵直接當遊戲鍵（送出訊息後焦點留在空輸入框，不再被打字判定吃掉；框裡有字或注音組字中照常打字），按 Enter 回到聊天框；進大廳（含自動登入 quiet、重新整理直達大廳首繪）就聚焦場景；空白鍵跳躍／Backspace 停下不再要求焦點正好在場景上（按鈕聚焦時空白鍵照常按按鈕）；面板關掉後焦點還給場景、隱藏輸入框不算打字。表情定版：平常只用開心臉、移除待機眨眼，表情只在 Z／X／C／V 判定時切換（攻擊者開心得意＋動作；Z 被巴 dizzy 壓扁、X 被踹 surprised 飛出落地 dizzy、C 被丟中 angry、V 被抓 surprised 掙扎甩出 dizzy），睡覺 sleep、揮手 heart 保留；抓取／放下保留（V 抓起甩出、拖曳抓史萊姆放上桌椅，被抓 surprised 掙扎、放下回開心臉）。版本戳 `20261220s90`（bin-data 場景素材未變）。
>
> s89（2026-12-20）：史萊姆本體維持資料庫高畫質圖片（Supabase slime-assets 清單抓圖，十隻 idle／hop 動畫＋七表情），特效圖拿掉不再載入，改程式粒子呈現元素特效：水滴泡泡上飄、火苗火星跳動、葉子花瓣飄落、羽毛＋光圈、紫霧漂移、土石環繞、雪花落下、電光閃爍、花瓣螢火、星塵旋轉；待機淡淡、開心（揮手／愛心眼／跳舞歡呼）爆發、被打（受擊／暈眩／生氣／被抓）散開。版本戳 `20261220s89`（bin-data 場景素材未變）。
>
> s84（2026-12-20）：s83 七隻預覽驗收後微調去平滑貼紙感（只動像素量化階距、筆觸密度、描邊寬度，不重寫角色系統）：像素格約 2.6 顯示像素一格、最近鄰貼回成階梯邊（縮放 250% 格寬不變、邊緣銳利），色階量化 Q 18→26、對角光階收 4 階、漸層停點過渡放寬讓色階跟形體走；身體／衣服短筆觸加密加寬；深棕描邊加寬約兩成。七隻 id、look v:2、四方向表情動作 Z/X/C/V、手腳一體小擺動、即時同步、八景四季輪換、登入聊天背包個人房全不變。預覽 `~/workspace/liao-liao-character-objects/preview-s83-seven-creatures.png`（正面／側面／背面＋貓咪 250% 放大＋14 色色盤對照）。版本戳 `20261220s84`（bin-data 場景素材未變）。打包版本更新，未登入、未推送，等使用者看預覽確認。
>
> s83（2026-12-20）：七隻角色修像像素參考風格（原創不複製角色與搭配）：每隻衣服＋圍巾＋帽子／頭飾小物件穿身上（貓咪貝雷帽、兔子蝴蝶結、小熊／小企鵝毛帽、青蛙小芽、倉鼠橡實帽、小鴨子水手帽，衣服正面各有小圖案、袖口跟著小手），腮紅明顯、眼睛雙高光、深棕描邊清楚、色階筆觸（短筆畫紋理）、腳下彩色圓影（圍巾色外圈＋自身主色內圈）。不要網格、不要平滑貼紙感、不要單色大色塊、不要裸身。色盤 PALETTE、程式光影＋四季陰影、手腳一體小擺動、表情動作同步全保留，縮放 250% 高清晰。版本戳 `20261220s83`（bin-data 場景素材未變）。打包版本更新，未登入、未推送。

> s81（2026-12-20）：舊 18 種生物全部刪除，只留 7 隻原創像素生物（貓咪、兔子、小熊、青蛙、小企鵝、倉鼠、小鴨子；像素可愛風、造型原創不複製參考圖、無配件）。色盤 PALETTE、細筆畫同色系深描邊、色階紋理、程式光影＋四季陰影、手腳一體小擺動、表情動作同步保留；「我的造型」只選這 7 隻。舊存檔編號自動對應到最接近的一隻（look 帶 v:2 標記，不二次轉換）。生物渲染密度提高（離屏像素約 1:1 對顯示像素、上限 640），縮放 250% 也高清不模糊、邊緣銳利。版本戳 `20261220s81`（bin-data 場景素材未變）。
>
> s76（2026-12-20）：生物顏色調回鮮豔明亮可愛——濾鏡由降飽和
> （saturate .82＋sepia .16）改提飽和提亮（saturate 1.16、
> brightness 1.06、只留 sepia .03 一點暖色融入背景），18 種
> 色票主色／亮色／強調色全面提鮮。黑線去除、放大 1.4 倍、
> 手腳一體式小擺動保留。版本戳 `20261220s76`（bin-data 未變）。
>
> s75（2026-12-20）：生物周圍黑描邊去除——剪影八方向描邊拿掉，
> 改暖棕半透明柔和投影，部位邊線淡化變細；角色放大約 1.4 倍
> （全高約 0.96S→1.34S，名牌泡泡、狀態徽章、地面影、特效與
> 遮擋判定跟著等比，腳底原點不變）。手腳一體式小擺動保留。
> 版本戳 `20261220s75`（bin-data 素材未變，維持 s72 快取）。
>
> s74（2026-12-20）：18 種生物手腳改一體式小擺動——根部藏在身體裡
> （肢體先畫、身體蓋住根部，手掌壓著身體邊緣），手只在身體兩側
> 下半部小幅度上下擺，不大角度轉動、不舉到臉邊拚到臉上；走跑、
> 揮手、Z 打、X 踢、C 丟、V 抓、被抓掙扎等動作保留但幅度收斂，
> 小腳步幅與踢腳伸出也收斂。像素風、比例、色調不變。
> 版本戳 `20261220s74`（bin-data 素材未變，維持 s72 快取）。
>
> s73（2026-12-20）：18 種生物改高清像素風——同一套程式繪製先畫進
> 低解析離屏畫布再以最近鄰放大，像素格邊緣＋暖棕像素描邊與陰影；
> 全體色調降飽和加暖色，融入暖木像素背景。生物顯示尺寸減半
> （全高約 0.96S），名牌／泡泡／狀態徽章／配件／特效跟著縮放，
> 腳底原點與遮擋判定同步調整。動作、表情、配件與同步協定不變。
> 版本戳 `20261220s73`（bin-data 素材未變，維持 s72 快取）。
>
> s72（2026-12-20）：角色全面改版——舊人物刪除，換成 18 種程式繪製
> 生物（史萊姆、毛球小精靈、貓耳糰子、幽靈小夥伴、小企鵝、小熊貓、
> 小狐狸、小章魚、小機器人、小蘑菇人、小雪人、小火焰精靈、小水滴、
> 小星星精靈、貓咪、狗狗、兔子、倉鼠），彈跳擠壓伸展、四方向、
> 21 種表情、走跑揮手跳躍坐下與 Z/X/C/V 互動。「我的造型」只留
> 生物選擇＋配件（無配件、圓框眼鏡、蝴蝶結、星星髮夾、耳機、小花、
> 漁夫帽、髮帶），髮型髮色膚色眼睛腮紅上衣下身鞋子等舊選項全刪。
> 舊存檔自動轉成一隻生物並保留原配件；bin-data 已重打包（11 檔，
> 只剩場景＋遮擋，人物圖全刪）。版本戳 `20261220s72`。

## 檔案清單（上傳到儲存庫的全部檔案）

| 檔案 | 說明 |
| --- | --- |
| `index.html` | 網頁骨架與畫面 DOM（程式與樣式在 `assets/app-*`） |
| `assets/app-*.js` / `assets/app-*.css` | 拆檔後的程式與樣式（場景／聊天／登入／造型／浮動等，見下方檔案地圖） |
| `assets/` 整個資料夾 | 程式庫（Supabase、圖示、音效等，全部本機打包） |
| `supabase-setup.sql` | Supabase 建表指令（聊天紀錄，備份用，網站本身不會讀它） |
| `members-setup.sql` | 「聊聊身分證」建表指令（會員表＋RPC，備份用，網站本身不會讀它） |
| `assets/security-upgrade.sql` | 資安升級第 1 段 SQL（貼到 Supabase SQL Editor） |
| `assets/security-lock.sql` | 資安升級第 2 段 SQL（測試成功後才貼，鎖定 anon） |
| `assets/member-auth.ts` | 後端函數 member-auth（貼到 Supabase Edge Functions） |
| `assets/coins-security.sql` | 金幣／物品後端驗證（專用欄位＋錢包 RPC＋帳本，貼到 SQL Editor） |
| `assets/redeem-codes.sql` | 兌換序號（一次性序號表＋產生／兌換 RPC，貼到 SQL Editor） |
| `assets/messages-cleanup.sql` | 聊天訊息自動清理（保留 30 天、上限 5000 則、每日排程，貼到 SQL Editor） |
| `assets/pin-cloud.sql` | 4 個數字加密存雲端的加欄位 SQL（貼到 Supabase SQL Editor） |
| `assets/login-lock.sql` | 登入鎖定升級（當日鎖 3 次改管理員鎖定＋解鎖函數，貼到 SQL Editor） |
| `assets/placement-cloud.sql` | 家具擺放雲端保存＋即時同步（room_placements 表，貼到 SQL Editor） |
| `assets/placement-hall.sql` | 大廳全員擺放＋個人房雲端保存（取代 placement-cloud.sql，貼到 SQL Editor） |
| `assets/bin-data/pxart-*.txt` | 場景／遮擋圖片 base64 內嵌文字檔（生物程式繪製、無人物圖）（分批每檔 <800KB，app-pixel.js 抓取組回；不再放二進位圖檔） |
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
   請聯絡管理員處理」，暫時進不了大廳——所有人都要有身分證。）
5. 左側選單 **Project Settings → API**，複製兩個值：
   - **Project URL**（長得像 `https://xxxx.supabase.co`）
   - **anon public** key（一長串文字）
   - ⚠️ `service_role` key 千萬不要複製到任何網頁或給任何人。

## 第二步：把設定填進 assets/app-core.js

用記事本或 VS Code 開 `assets/app-core.js`，搜尋 `CONFIG`，改這幾格：

```js
const CONFIG = {
  supabase: { url: "", anonKey: "" },  // ← 填上一步複製的 URL 與 anon key
};
```

- 通關密語只在後端驗證：前端不放密語也不放雜湊（避免被離線猜測），
  申請身分證送出時後端驗證並計入猜錯鎖定。要換密語就把新密語的
  SHA-256（小寫 hex）填進 `members-setup.sql` 的 `v_pass_hash` 並重跑
  那份 SQL，再告訴朋友。
  目前的暫定密語請向大廳主人索取，上線前務必換掉。
- `url`、`anonKey` 兩格都填 = 真人連線模式（只顯示真人，假人物消失）；
  任一空白 = 本機 demo 模式（假人物陪聊，不連任何後端）。
- anon key 本來就是設計給前端公開用的，放在網頁裡沒問題；
  資料庫權限用 RLS 鎖定：完成資安升級後只有已核准會員能讀＋新增，
  網頁端刪改不了別人的紀錄。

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

之後要改密語或更新網頁：改好檔案後（記得換 `index.html` 裡的 `?v=` 版本戳，見檔案地圖）在儲存庫重新上傳覆蓋
（或直接在 GitHub 網頁上編輯 commit），Pages 會自動更新。

## 資安升級（鎖定聊天紀錄與即時頻道，全部免費）

升級前：沒登入的人只要懂一點技術，拿網頁裡的公開金鑰就能繞過入口
讀聊天紀錄、冒充發訊息、加入即時頻道。升級後：登入／申請身分證時
後端函數驗證身分證、發一張通行證（Auth session），聊天紀錄與私有
即時頻道只放行已核准會員；外人拿公開金鑰什麼都讀不到。
身分證格式與登入方式不變，同事無感，不用綁卡、不用提供任何金鑰。

照順序做，每一步做完網站都還能用：

1. **先更新網站**（新版 `index.html` 上線）。這時後端還沒升級，
   登入會自動用舊方式，功能照常。
2. **貼第一段 SQL**：Supabase 後台左側 **SQL Editor** → New query →
   把 `assets/security-upgrade.sql` 整份貼上 → **Run**。
   這段只新增欄位與已核准會員的權限，不拿掉舊權限，跑完照常運作，
   可重複執行、不刪資料。
3. **關閉公開註冊**：左側 **Authentication → Sign In / Providers** →
   找到 **User Signups** 區塊，把 **Allow new users to sign up**
   關閉 → **Save**。（Email provider 本身保持開啟，登入還要用；
   也不需要關 email 確認，帳號由函數建立時直接核准，不寄信。）
4. **建立後端函數**：左側 **Edge Functions** →
   **Deploy a new function → Via Editor** → 名稱填 `member-auth`
   （一字不差）→ 把編輯器裡的範例全選刪掉，貼上
   `assets/member-auth.ts` 整份 → **Deploy**。
   部署後點進 `member-auth` 函數，在 **Details / Settings** 把
   **Verify JWT** 關閉並 Save（登入時使用者還沒有通行證，
   函數自己驗身分證；不關的話所有登入都會被擋）。
   函數用的 secret key 是 Supabase 自動提供的環境變數，
   不用自己填、不要把任何金鑰貼給任何人。
5. **測試**：回網站重新整理，用身分證登入（或申請一張新的），
   確認能進大廳、看得到聊天紀錄、能發訊息、在線名單正常。
   這一步成功，代表通行證流程通了；不成功先不要做下一步，
   把畫面訊息告訴管理員（舊方式還在，不會被鎖在外面）。
6. **貼第二段 SQL 鎖定**：SQL Editor 開 New query，貼上
   `assets/security-lock.sql` 整份 → **Run**。
   這段拿掉沒登入者讀寫聊天、直接呼叫登入／申請函數的權限。
7. **關閉公開頻道**：左側 **Realtime → Settings**，把
   **Allow public access to channels** 關閉 → Save。
   關閉當下所有連線會斷一次，大家重新整理登入即可；
   之後即時頻道只放行已核准會員。
8. **最後驗證**：重新整理網站登入一次，聊天與在線名單正常，
   就完成了。之後沒登入的人讀不到聊天紀錄、不能冒充發訊息、
   不能加入頻道冒充在線。

注意事項：

- 順序不要顛倒：先測試成功（第 5 步）再鎖定（第 6、7 步）。
- 鎖定後不要重跑 `supabase-setup.sql` / `members-setup.sql`，
  那會把舊權限加回來（等於解鎖）。換通關密語需要重跑
  `members-setup.sql` 時，跑完務必再重跑 `security-upgrade.sql`
  與 `security-lock.sql`。
- 萬一鎖定後進不去：重跑 `supabase-setup.sql` 與
  `members-setup.sql` 可暫時復原舊權限，修好函數後再重跑
  升級兩段 SQL 重新鎖定，並確認 Realtime 公開頻道開關狀態。
- 4 個數字連續猜錯 5 次鎖 10 分鐘自動解、同一台北曆日鎖達
  3 次改管理員鎖定不自動解（後端計數，見「登入鎖定升級」）；申請時通關密語
  連續猜錯 10 次鎖 10 分鐘。Auth 帳號密碼由後端用專案 secret
  衍生，外人無法繞過函數直接登入 Auth 猜數字。
- 已核准會員之間仍是互相信任的小圈子：政策會核對發話者英文
  防冒名，但同事本人能看到全部聊天紀錄，這是聊天室本來的設計。

## 4 個數字加密存雲端（個人資料卡整組顯示、跨裝置）

暱稱、造型、狀態、背包本來就存在雲端（`members` 表）；這次把
4 個數字也存進雲端，但加密：登入／申請成功時，後端函數
`member-auth` 用專案 secret key 衍生的金鑰以 AES-GCM 加密，
存進 `members.pin_cipher`，資料庫裡只有密文、沒有明碼
（驗證用的 bcrypt 雜湊 `pin_hash` 照舊不變）。之後自動登入、
換裝置登入，個人資料卡都直接整組顯示；數字只經函數解密
回傳給已登入的本人（函數驗通行證、只認自己綁定的身分證），
不進 presence／broadcast／聊天訊息，大廳裡其他人看不到。
本機也不再存數字明碼（舊快照裡的會自動清除）。

照順序做，每一步做完網站都還能用：

1. **貼 SQL 加欄位**：Supabase 後台左側 **SQL Editor** →
   New query → 把 `assets/pin-cloud.sql` 整份貼上 → **Run**。
   只加 `pin_cipher` 欄位並確認權限，可重複執行、不刪資料。
2. **更新後端函數**：左側 **Edge Functions** → 點進
   `member-auth` → 把編輯器內容全選刪掉，貼上新版
   `assets/member-auth.ts` 整份 → **Deploy**。部署後確認
   **Details / Settings** 的 **Verify JWT** 維持關閉
   （函數自己驗身分證與通行證）。
3. **更新網站**：新版 `index.html`（與 `assets/`）上線。
4. **每個人手動登入一次**：用身分證打英文＋4 個數字登入
   （或新申請）成功的那一刻，數字就加密存進雲端。
   在那之前個人資料卡暫時顯示圓點（雲端還沒存過）；
   存過之後，自動登入、換電腦／手機登入都整組顯示。

注意事項：

- 順序不要顛倒：先跑 SQL、再部署函數。萬一先更新了函數，
  登入也不會壞，只是數字暫時存不進去，補跑 SQL 後
  下次手動登入自動補上。
- 加密金鑰由專案 secret key 在函數內衍生，不存在資料庫、
  不寫在任何檔案，不要把 secret key 貼給任何人。
  secret key 若輪替，舊密文解不開，下次手動登入成功會
  用新金鑰重新加密存回，自動修復。
- 管理員幫人重設數字時，順手把 `pin_cipher` 清掉
  （`assets/pin-cloud.sql` 檔尾有現成指令），避免自動
  登入顯示舊數字；他用新數字登入後會自動補上新密文。
- 忘記數字又已登出，還是只能找管理員重設；還登入著的
  人可以在個人資料卡直接看到整組。

## 登入鎖定升級（當日鎖 3 次 → 管理員解鎖）

4 個數字連續錯 5 次鎖 10 分鐘、時間到自動解；同一天
（Asia/Taipei 台北曆日）累計鎖定達 3 次，改「管理員
鎖定」，不自動解、隔天也不解，登入頁只顯示「這張
身分證已鎖定，請聯絡管理員解鎖」（不顯示次數等細節）。
成功登入只清連續失敗次數，當日鎖定次數保留到隔日
自動重新計數；計數全在後端，前端改不了。

啟用步驟（順序照這樣，每一步做完網站都還能用；
任一步先做也不會壞，只是新提示／新規則等補齊才完整）：

1. **先跑 SQL**：Supabase 後台左側 **SQL Editor** →
   New query → 貼上 `assets/login-lock.sql` 整份 →
   **Run**。它加當日鎖定計數欄位、換上新版登入函數、
   建立管理員解鎖函數 `unlock_member`。可重複執行，
   不刪資料、不清現有鎖定狀態。
2. **再更新後端函數**：左側 **Edge Functions** →
   點進 `member-auth` → 全選刪掉，貼上新版
   `assets/member-auth.ts` 整份 → **Deploy**。
   確認 **Details / Settings** 的 **Verify JWT**
   維持關閉。
3. **最後推送新版前端**（`index.html`＋`assets/app-*`，
   版本戳已換新）。推送後用自己的身分證登入一次確認
   正常即可，不用真的錯 15 次測試。
   （只跑 SQL、還沒更新函數／前端時，管理員鎖定已
   生效，只是登入頁暫時顯示一般錯誤訊息；先更新
   函數／前端、SQL 還沒跑時，維持舊規則照常登入，
   補跑 SQL 後新規則立刻生效。舊版函數在 SQL 未跑前
   不會壞。）

之後有人被管理員鎖定：同事會來找你，你只要對助理說
「解鎖 X」（X 是他的身分證英文），助理會給你一行指令；
你到 Supabase **SQL Editor** 貼上執行即可：

```sql
select public.unlock_member('X');
```

把 X 換成對方英文（例如 `select public.unlock_member('K');`）。
回 `{ok:true, ...}` 就是解好了，請他重新登入；解鎖
同時清失敗次數與當日鎖定次數，當日重新計數。回
`not_found` 代表這個英文沒有身分證，確認英文再試。
查看鎖定狀態（自己看就好，不要貼給同事）：
`select letter, fail_count, locked_until, daily_lock_count, daily_lock_date, admin_locked from public.members where letter = 'K';`
解鎖函數只有後端／管理員 SQL 能執行，前端任何角色
都呼叫不了，同事無法自己解鎖。

## 拆檔後的檔案地圖（2026-12-19）

`index.html` 只留骨架與畫面 DOM；樣式與程式拆在 `assets/app-*`，
依 index 裡的順序載入、不可調換（傳統 script 共用全域作用域）：

| 檔案 | 內容 |
| --- | --- |
| `assets/app-boot.js` | 首繪前：直達大廳判斷／重新整理鍵／更新參數清理 |
| `assets/app-base.css` | 變數／場景／名牌泡泡 |
| `assets/app-chat.css` | 聊天／面板／偽裝／在線／輸入列 |
| `assets/app-style.css` | 造型面板／貼圖／按鍵說明 |
| `assets/app-auth.css` | 身分證入口／個人資料卡 |
| `assets/app-panels.css` | 背包／偽裝鍵 |
| `assets/app-float.css` | 浮動子母畫面／通知教學／鈴鐺 |
| `assets/app-room.css` | 個人房按鈕／房內隱藏聊天面板與輸入列 |
| `assets/app-core.js` | CONFIG／連線底層／工具／音效／造型資料／狀態 |
| `assets/app-scene.js` | 場景繪製／人物／標籤／表情 |
| `assets/app-actions.js` | 移動／攻擊／指標／鍵盤 |
| `assets/app-room.js` | 個人房（房間狀態／場景／進出／presence room 值） |
| `assets/app-chat.js` | 聊天／通知／貼圖／在線狀態 |
| `assets/app-ui.js` | UI 動作／連線燈／聊天面板開合 |
| `assets/app-float.js` | 浮動子母畫面 |
| `assets/app-panels.js` | 造型／離開／個人資料／兌換序號／背包／Excel 偽裝 |
| `assets/app-net.js` | Supabase 即時連線 |
| `assets/app-auth.js` | 身分證登入／申請／入口 |
| `assets/app-init.js` | 初始化 |
| `assets/app-update.js` | 新版自動更新（檢查 index＋全部 app-* 檔） |

改任何 `app-*` 檔後推送前，務必把 `index.html` 裡所有
`?v=` 版本戳一起換新（同一組字串）：自動更新靠它判斷
新版、也靠它繞過瀏覽器快取拿到新版檔案。只改單一
`app-*` 檔、沒換版本戳，線上的人要等下次換戳或手動
重新整理才會拿到新版。

## 大廳放大＋個人房（2026-12-19）

大廳邊長放大約三成（13.2 → 17.16，面積約 1.7 倍），人物與
家具尺寸不變：既有家具分散到新牆面，再加公共區擺件填補
（第二組扶手椅區、前方雙人沙發、中央長桌＋吧凳、公告板、
矮書架、大地毯、落地燈與盆栽），不放床／衣櫃／梳妝台等
個人房家具。碰撞、尋路、出生點、站家具、抓人丟人邊界、
預設完整入鏡、縮放平移與 PiP 都配合新大廳；新增家具都有
正確碰撞與可站支撐。扶手椅（大廳＋個人房）與書桌椅改為
一體成型椅身：連體圓潤扶手與椅背、座墊嵌入、無分離靠枕。

大廳上方工具列「個人房」進自己的房間（臥室／書房，尺寸與
佈置維持 13.2 不變，只有自己的角色，可走動／碰撞／縮放
平移），房內「返回大廳」恢復大廳位置、視角與聊天面板開合。
進個人房時別人在大廳看不到你的角色，但你仍算在線（在線
名單標示「個人房」），聊天連線與通知不中斷，房內先隱藏
大廳聊天面板與輸入列（未讀顯示在「返回大廳」按鈕上），
角色旁的狀態懸浮泡泡在房內也不顯示（名字保留，回大廳
恢復）；造型／背包／個人資料／通知鈴鐺／Esc 偽裝在房內
照常，浮動 PiP 在個人房顯示個人房內容。本版不開放參觀／
拜訪，也沒有寵物／生命樹／妖獸／商城，房間右前方留空地
給之後擴充。

預留的擴充結構：房間狀態以 owner 為單位、整份可序列化
（`app-room.js` 的 `createPersonalRoomState(ownerUid)`，
家具／碰撞面都由這份資料衍生）；presence 的 `room` 欄位
用通用值（大廳 `hall`、個人房 `room:<ownerUid>`），之後
加開放參觀與訪客同步時不用重寫房間。presence 是前端即時
中繼資料，**不需要新增 SQL 或後端設定**。注意：還沒更新
到新版的舊客戶端不認得 `room` 值，可能暫時看到停在大廳
原地不動的角色，自動更新／重新整理後就正常。

## 金幣／物品後端驗證（防前端竄改）

金幣與物品存在後端專用欄位 `members.coins` /
`members.items`，前端只能顯示與經後端驗證扣款／消耗，
不能直接寫入或增加；加金幣／發物品只有後端
（service_role）能做，每筆都進 `wallet_ledger` 帳本。

啟用步驟（順序不要顛倒）：

1. **先跑 SQL**：Supabase 後台左側 **SQL Editor** →
   New query → 貼上 `assets/coins-security.sql` 整份 →
   **Run**。它會加欄位、把舊 avatar 裡的金幣／物品
   遷移過去、封死前端寫入路徑、建立錢包 RPC 與帳本。
   可重複執行，不刪會員資料。
2. **再推送新版前端**（`index.html`＋`assets/app-*`）。
   反過來先推前端，舊後端還把金幣存在 avatar 裡，
   新前端同步造型時會把舊金幣洗掉。
3. **驗證**：登入確認背包金幣／物品還在；改造型或
   狀態後重新登入，餘額保持不變。SQL Editor 查：
   `select letter, nickname, coins, items from public.members;`

管理員發金幣／物品（SQL Editor 執行，換成對方英文）：

```sql
select public.grant_coins('K', 100, '活動獎勵');
select public.grant_item('K',
  '{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}'::jsonb,
  '活動獎勵');
```

之後開商城：購買必須做成後端單一交易 RPC（驗餘額→
扣款→發貨同一交易），不要讓前端分兩步拼，更不要把
`grant_coins` / `grant_item` 開放給前端角色。

## 兌換序號（個人資料兌換，一次性）

管理員在後端產生一組序號（綁金幣＋物品），同事在
「個人資料」輸入兌換，獎勵直接進背包。發獎勵、
補償、把舊帳號背包搬給新帳號都用它。序號文字可
自訂任意文字（含中文），不給就由系統隨機產生；
兌換不分大小寫、空白與連字號可省略。兩種模式
產生時選：`once` 一次性（全站只能領一次）、
`per_member` 每人一次（每張身分證各領一次，活動
發放用）。資料庫只存雜湊不存明碼，兌換失敗
1 小時 10 次會暫停，防亂猜；好記的自訂序號容易
被猜，私人用途用隨機產生或指定只有某人能兌換。

啟用步驟（順序不要顛倒）：

1. **先確認金幣 SQL 已跑過**（上一節的
   `coins-security.sql`），再到 SQL Editor 貼上
   `assets/redeem-codes.sql` 整份 → **Run**。
   可重複執行，不刪序號與兌換紀錄。
2. **再推送新版前端**。先推也沒關係，兌換區會顯示
   「尚未啟用」，補跑 SQL 後立刻可用。
3. **驗證**：產生一組測試序號（下例），登入後到
   「個人資料」兌換，確認金幣／物品進背包；同一組
   再兌換一次應顯示「已經兌換過了」（per_member
   換另一個帳號還能領）。

管理員產生序號（SQL Editor 執行，回傳的 `code`
只出現這一次，抄下來給對方；弄丟只能作廢重發）：

```sql
-- 自訂中文序號，每人各領一次，7 天內有效（活動用）
select public.create_redeem_code(
  p_code => '聖誕快樂', p_mode => 'per_member',
  p_coins => 500, p_note => '聖誕活動', p_expires_days => 7);
-- 自訂序號，一次性（p_mode 不給就是 once）
select public.create_redeem_code(
  p_code => 'welcome2026', p_coins => 300, p_note => '新人禮');
-- 隨機序號（不給 p_code），金幣＋物品，
-- 指定只有 M 能兌換、永不過期
select public.create_redeem_code(
  p_coins => 1200,
  p_items => '[{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}]'::jsonb,
  p_note => '補償', p_for_letter => 'M');
```

把 G 的背包搬給新帳號 M（忘記 4 個數字、已創
新帳號時）：先查
`select letter, nickname, coins, items from public.members where letter = 'G';`
把查到的 `coins` / `items` 填進 `create_redeem_code`
並指定 `p_for_letter => 'M'`，序號給她兌換；她確認
成功後再清空 G，避免同一份資產兩邊都有：
`update public.members set coins = 0, items = '[]'::jsonb where letter = 'G';`
（序號只搬金幣與物品，暱稱／造型不含在內。）

查看序號狀態與已領人數（看不到明碼）：
`select c.id, c.mode, c.coins, c.note, c.for_letter, c.expires_at, c.used_by, count(r.letter) as claimed from public.redeem_codes c left join public.redeem_redemptions r on r.code_id = c.id group by c.id order by c.id desc;`
作廢序號（停止再領，已領到的人不受影響）：
`delete from public.redeem_codes where id = 123;`
（換成序號 id）。兌換入帳也寫進 `wallet_ledger`
（kind 為 `redeem_coins` / `redeem_item`）。
不要把 `create_redeem_code` 開放給前端角色——
前端能產生序號就等於能自己印金幣。

## 聊天訊息自動清理（保留 30 天、上限 5000 則）

1. Supabase 後台左側 **SQL Editor** → New query →
   貼上 `assets/messages-cleanup.sql` 整份 → **Run**。
   它會建立 `cleanup_messages()`、用 pg_cron 排程每天
   台北時間 03:17 自動清理，並立刻先清一次
   （⚠️ 30 天前／超過 5000 則的最舊訊息會被刪，
   不能復原；不想立刻刪就先把檔尾 `select` 註解掉）。
2. 驗證排程：`select jobname, schedule, active from cron.job;`
   若 pg_cron 啟用失敗，照 SQL 檔尾的替代做法處理
   （後台 Extensions 啟用 pg_cron 後重跑，或手動執行
   `select public.cleanup_messages();`）。
3. 前端本來就只載入最近 100 則，清理不影響使用；
   清理函數只開放後端，前端刪不了任何人的紀錄。

## 本機資料盤點（哪些在雲端、哪些只在本機）

| 資料 | 位置 | 說明 |
| --- | --- | --- |
| 暱稱／造型／狀態／金幣／物品 | 雲端 `members` | 換裝置登入還在（金幣／物品在專用欄位 `coins`/`items`，前端不能直接改，見「金幣／物品後端驗證」） |
| 聊天紀錄 | 雲端 `messages` | 線上模式只存雲端 |
| 身分證英文／數字雜湊／數字密文 | 雲端 `members` | 數字只有密文 `pin_cipher`，本人登入才解密顯示 |
| 登入通行證＋暱稱造型快照（`lobby_remember`／`lobby_session`） | 本機 localStorage／sessionStorage | 勾「記住我」存前者、沒勾存後者（關分頁清除）；只是這台裝置的登入憑證＋開場快照，雲端才是正本，不含數字明碼 |
| 裝置識別碼（`lobby_clientId`） | 本機 localStorage | 分辨這台瀏覽器的連線用，本來就該每台不同，不存雲端 |
| 音效開關（`lobby_sound`） | 本機 localStorage | 唯一未存雲端的個人偏好，每台裝置各自記 |
| 本機聊天（`lobby_msgs`） | 本機 localStorage | 只有未連 Supabase 的 demo 模式才寫；線上模式不寫 |
| 舊版暱稱／造型／狀態（`lobby_nick` 等） | 本機 localStorage | 已改存雲端，載入時自動清除舊資料 |

Supabase 通行證本身不另存（`persistSession: false`），
只用上面那份登入快照還原；沒有用 cookie 或 IndexedDB。

## 上線後自我測試（2 分鐘）

1. 用兩個不同的瀏覽器（或一個正常視窗＋一個無痕視窗）開網址。
2. 兩邊各用「申請身分證」申請一張（通關密語→抽英文→自選 4 數字）
   進大廳，確認名字旁都秀英文徽章。離開後再用身分證登入一次，
   暱稱、造型與狀態應該從資料庫還原。
3. 確認：看得到對方人物、走動位置同步、聊天泡泡與紀錄即時出現、
   貼圖／表情／狀態切換同步、Z/X/C/V 互動與抓人放下都正常、
   右上角連線燈是綠色「連線中」。
4. 重新整理一邊：最近 100 則聊天紀錄還在。

## 注意事項

- **免費方案久未使用會暫停**：Supabase 免費專案閒置約一週會自動暫停，
  到 Supabase 後台按 **Restore** 即可恢復，資料不會不見。
- **通關密語＋身分證是帳號系統**：完成上面「資安升級」後，
  沒登入的人拿公開金鑰也讀不到聊天紀錄。升級完成前仍是前端門檻，
  網址只給朋友、不要聊敏感內容。想換密語：改 `members-setup.sql`
  的 `v_pass_hash` 重跑，再重跑升級兩段 SQL（前端沒有密語雜湊要改）。
- **清理聊天紀錄**：登入 Supabase 後台 → Table Editor → `messages` 表，
  可以直接看／刪紀錄。
- **聊聊身分證**：入口兩個方式——身分證登入／申請身分證，所有人都要有身分證。
  身分證是 1 個大寫英文（全大廳唯一，只發 26 張）＋自己選的 4 個數字
  （數字就是密碼，資料庫存 bcrypt 雜湊驗證＋AES-GCM 密文供本人顯示，沒有明碼）。申請要先輸入通關密語，
  系統隨機抽一個未被使用的英文（可按「換一個」重抽，申請完成才鎖定）。
  大廳裡只顯示暱稱，英文與 4 個數字只在自己的個人資料卡整組顯示（數字加密存雲端，見上面「4 個數字加密存雲端」）。
  暱稱、造型、狀態都存回身分證（資料庫），在家在公司登入都一樣；
  同一張身分證同時只能一處登入：後登入的（手動登入、或新分頁／新裝置
  用記住我自動登入）踢掉先前那個，先前那個回到登入口顯示「已在另一個
  地方登入」，同瀏覽器開兩個分頁也一樣；同分頁重新整理／自動更新重載
  沿用原主張、不算新登入，不會把別處的新登入踢掉，被踢的分頁重新整理
  也停在登入口、不自動登入搶回，要回來手動打身分證。
  連續登入失敗 5 次鎖定 10 分鐘自動解，同一台北曆日累計鎖達 3 次改管理員鎖定、須管理員解鎖（後端計數，防亂猜 4 位數，見「登入鎖定升級」）。
- **忘記 4 個數字**：沒有 email 就沒辦法自己找回，只能找管理員。
  管理員在 Supabase SQL Editor 執行 `members-setup.sql` 檔尾備忘的
  update 指令幫他重設一組新數字，再告訴他即可。
- 用戶資料（暱稱、造型、狀態）一律存在身分證（資料庫）裡，
  不受換電腦或清瀏覽器資料影響。

## 家具 SVG 素材＋隱形立體方塊架構（2026-12-19）

每件家具先畫成一整件 SVG 素材檔放在 `assets/furniture/`
（文字格式、每件約幾 KB，推送時一併推），網站載入後以錨點
（佔地中心地面點）貼到等角場景，不靠瀏覽器現場拼座標；
素材未載入或載入失敗時退回程式向量畫法，畫面永遠完整。
方向性家具（扶手椅／沙發／床／書桌／書桌椅／茶几／長桌）
備 rot0／rot2 兩份素材，rot1／rot3 水平翻轉共用。

每件家具底下有一份隱形立體方塊資料（大廳 `HALL_ITEMS`、
個人房 `createPersonalRoomState` 的 items）：佔地長寬 w/d、
高度 h、支撐／碰撞面 surfaces（局部座標）、深度錨點
depth（預設 x+z）、四方向旋轉 rot（0–3，每次 90°，佔地
長寬互換、支撐面跟著轉）。材質由 `MATERIALS` 統一表現
（wood 木紋／fabric 布料車線／metal 金屬高光／glass 半透明
反光／rattan 藤編織紋／ceramic 陶瓷光澤），窗戶與螢幕已
加玻璃反光。之後商城家具只要新增一筆資料＋一份 SVG 素材
（選材質與顏色），即可自由擺放與旋轉。

畫風定案為「乾淨現代向量遊戲風」：平滑形狀、柔和漸層、
明亮多色（粉紅／湖水藍／芥末黃／薰衣草紫／鼠尾草綠＋淺木
米色底），不要手繪感、紙紋、素描線；家具 SVG 素材與人物
都用此畫風，材質細節以乾淨向量方式表現。商城等使用者
看過這版覺得可以後才做。


## 家具擺放雲端同步（placement-hall.sql）

大廳是全員共用同一份擺設、每個人都可以擺；個人房只有
主人能擺、別人可以參觀。拖曳／轉向過程即時廣播並標示
誰正在擺哪件，按「確定」寫入雲端後再廣播保存結果，
參觀的人與換裝置登入都看到同一份。
只存座標小資料，不占容量、不帶身分證英文。

啟用步驟（只需一次，免費）：

1. Supabase 後台左側 **SQL Editor** → **New query**。
2. 把 `assets/placement-hall.sql` 整份貼上 → 按 **Run**
   （取代舊的 placement-cloud.sql）。可重複執行，
   不會刪掉既有擺放。
3. 回網站重新整理、用身分證登入，右鍵選「擺放」，
   拖好按「確定」；看到「大廳擺放已保存到雲端」就啟用成功
   （前端寫入後會讀回核對，真的存進去才報成功）。
   按確定先寫本機待補存：立刻重新整理中斷寫入、或雲端
   寫入失敗，都不還原擺放，這台先保留、重新整理後自動
   重試補存，並提示錯誤碼與「大家還看不到」；雲端已有
   別人後來存的更新一份時以雲端為準，不蓋掉共用擺放。
   所在房間（大廳／個人房／參觀房含站的位置）存同分頁，
   重新整理與自動更新重載都留在原房間，不跳回大廳；
   登出／被踢清除，換身分證登入不還原別人的場景。

## 即時遊戲原則（同空間即時看到彼此的顯露變化）

同場景（大廳／同一個人房）即時同步：移動與朝向、站上
家具的高度、跟隨目標、換裝、暱稱、狀態、聊天泡泡與
紀錄、貼圖、表情、飄字 emoji、揮手、跳躍、抓人與放下
（誰被抓、抓到哪）、打鬧（大廳限定，個人房停用）、
家具擺放拖曳過程與保存結果、進出大廳／個人房／參觀
（presence＋在線名單標示）。不同場景互不干擾：大廳看
不到房內的人與泡泡，房內也看不到大廳的。

只存雲端、不廣播（別人本來就看不到的私人資料）：
金幣、背包物品、身分證綁定的造型／狀態／暱稱備份
（顯露的當下另走 presence 即時同步，雲端只是換裝置
還原用）、聊天紀錄歷史。

只在本機（個人視角，不影響別人）：縮放／平移／右鍵
高低視角、Excel 偽裝、音效開關、未讀數、自動更新
閒置偵測。


## 家具驗收流程（新家具進正式場景前必跑）

每件新家具（圖片 sprite）先放進測試場景驗收，合格才進正式場景，
不要做好直接上線再靠使用者截圖發現怪：

1. 跑 `python3 assets/furniture-acceptance.py`（新家具先改腳本上方的
   META／佔地 w×d／sprite 路徑），產出四方向驗收截圖
   （範例 `assets/acceptance-bed.png`）：等角地板格線＋紅色碰撞框
   ＋人物比例尺，rot 0–3 全看。
2. 逐項檢查：透視軸（長短邊與地板兩軸 ±30° 平行、無近大遠小、
   無正面朝鏡頭的面）、比例（與人物／其他家具一致）、
   遮擋（枕頭／座面等關鍵部位不被靠背遮住）、
   碰撞框（紅框貼合腳位、四方向長寬互換正確）。
3. 不合格：重做圖或調錨點（ax/ay）／比例（w/h），再跑一次驗收。
4. 合格才把 meta 寫進 `assets/app-scene.js` 的 `FURN_SVG_META`、
   圖內嵌 `assets/app-furniture-img.js`，並在回報附驗收截圖路徑。


## 模型與高解析貼圖實測大小（2026-12-19 量測）

| 檔案 | 大小 |
| --- | --- |
| `assets/models/char.glb` | 5,032,304 bytes（5.0 MB） |
| `assets/models/hall.glb` | 9,766,372 bytes（9.8 MB） |
| `assets/models/room.glb` | 3,005,972 bytes（3.0 MB） |
| `assets/tex-hi/bark.png` | 15,444,988 bytes（15.4 MB） |
| `assets/tex-hi/fabric.png` | 9,270,947 bytes（9.3 MB） |
| `assets/tex-hi/grass.png` | 56,952,484 bytes（57.0 MB） |
| `assets/tex-hi/hair.png` | 3,749,695 bytes（3.7 MB） |
| `assets/tex-hi/leaf.png` | 10,832,930 bytes（10.8 MB） |
| `assets/tex-hi/pavement.png` | 33,624,989 bytes（33.6 MB） |
| `assets/tex-hi/road.png` | 34,887,015 bytes（34.9 MB） |
| `assets/tex-hi/roof.png` | 8,275,286 bytes（8.3 MB） |
| `assets/tex-hi/skin.png` | 1,783,877 bytes（1.8 MB） |
| `assets/tex-hi/stone.png` | 11,831,784 bytes（11.8 MB） |
| `assets/tex-hi/wall.png` | 3,457,147 bytes（3.5 MB） |
| `assets/tex-hi/wood.png` | 13,776,098 bytes（13.8 MB） |
| **合計** | **221,691,888 bytes（221.7 MB）** |
