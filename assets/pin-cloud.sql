-- ============================================================
-- 大廳聊天室：4 個數字加密存雲端（pin_cipher）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--   把整份貼上 → 按 Run。只需執行一次；重複執行也安全，
--   不會刪掉既有會員、聊天紀錄或已存的密文。
--
-- 為什麼需要這一欄：
--   個人資料卡要整組顯示身分證（英文＋4 個數字），換裝置、
--   自動登入時也要看得到。4 個數字是密碼，資料庫原本只存
--   bcrypt 雜湊（pin_hash，只能驗證、還原不出數字），
--   所以另外加 pin_cipher：Edge Function「member-auth」
--   在登入／申請成功時，用伺服器 secret key 衍生的金鑰
--   以 AES-GCM 加密後存進來；資料庫裡只有密文，沒有明碼。
--   之後本人已登入時，前端經 member-auth 的 my_pin 動作
--   （函數先驗通行證、只認 auth.uid 綁定的那一張身分證）
--   解密取回，只顯示在自己的個人資料卡，不廣播給任何人。
--
-- 順序（照 README「4 個數字加密存雲端」一節）：
--   1. 先跑這份 SQL 加欄位。
--   2. 再把新版 assets/member-auth.ts 整份貼回 Edge
--      Functions 的 member-auth 重新 Deploy（Verify JWT
--      維持關閉，函數自己驗通行證）。
--   3. 更新網站後，每個人下次手動打身分證登入（或申請）
--      成功時，數字就加密存進雲端；之後自動登入、換裝置
--      登入，個人資料卡都直接整組顯示。
--   還沒手動登入過的人 pin_cipher 是空的（null），
--   個人資料卡暫時顯示圓點，手動登入一次就補上了。
--
-- 安全邊界：
--   * pin_cipher 只有 Edge Function（service_role）能讀寫；
--     anon / authenticated 直接讀 members 的權限本來就已
--     撤銷，這裡再確認一次，密文不會被前端直接撈走。
--   * 加密金鑰由專案 secret key 在函數內衍生，不存在
--     資料庫、不寫在任何檔案裡。secret key 若輪替，
--     舊密文會解不開，下次手動登入成功時函數會用新金鑰
--     重新加密存回，自動修復，不用人工處理。
--   * 管理員幫人重設數字（members-setup.sql 檔尾備忘）後，
--     pin_cipher 還是舊數字的密文；他下次用新數字手動
--     登入成功時會自動覆寫成新數字的密文。在那之前，
--     自動登入的個人資料卡可能顯示舊數字——重設時可順手
--     把 pin_cipher 一起清掉（見檔尾備忘）。
-- ============================================================

-- members 加密文欄位（格式 v1.<iv>.<密文>，base64；
-- 長度上限只是防呆，正常值約 40 字）
alter table public.members
  add column if not exists pin_cipher text
    check (pin_cipher is null
           or char_length(pin_cipher) between 1 and 200);

-- 只有 Edge Function（service_role）能碰 members；
-- anon / authenticated 一律不能直接讀寫（再確認一次，
-- 與 security-lock.sql 相同，單獨重跑這份也完整）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ============================================================
-- 管理員備忘（不用執行，需要時才用）：
-- 幫人重設 4 個數字時，順手清掉舊密文，避免自動登入
-- 顯示舊數字（把 K 換成他的英文、1234 換成新數字）：
--
--   update public.members
--      set pin_hash = extensions.crypt('1234', extensions.gen_salt('bf', 8)),
--          pin_cipher = null,
--          fail_count = 0, locked_until = null,
--          daily_lock_count = 0, daily_lock_date = null,
--          admin_locked = false
--    where letter = 'K';
-- （鎖定狀態一併清掉，含管理員鎖定；只解鎖不重設數字
--   用 select public.unlock_member('K'); 見 login-lock.sql）
--
-- 他下次用新數字手動登入成功，pin_cipher 會自動補上。
-- ============================================================
