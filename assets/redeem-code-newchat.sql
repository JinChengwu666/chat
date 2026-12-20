-- ============================================================
-- 聊聊基地：活動序號 NEWCHAT（主人 2026-12-20 定版）
-- 獎勵：金幣 200＋史萊姆召喚券 3 張＋小型金幣罐 3 個
-- 模式：per_member（每張身分證／每帳號各兌換一次，
--       同一帳號第二次兌換會被後端擋下顯示已兌換過）
-- 到期：不設到期日（主人未指定期限）
--
-- 用法（一步一步）：
--   1. 開 Supabase SQL Editor（專案 xiao-liao-liao）：
--      https://supabase.com/dashboard/project/yogskwovfuusroplggvu/sql/new
--   2. 按 New query，把這整份檔案貼上。
--   3. 按 Run。
--   4. 下方 Results 應回傳一列 jsonb，ok 為 true、
--      code 為 NEWCHAT、mode 為 per_member、
--      coins 為 200、items 含 summon-ticket x3 與
--      coin-jar-small x3，就是設定成功。
--   5. 回聊聊基地，登入後點「個人資料」→「兌換序號」
--      輸入 NEWCHAT（不分大小寫）→ 兌換，
--      金幣與道具直接進背包。
--
-- 前置：assets/redeem-codes.sql 必須已跑過（序號表與
-- create_redeem_code／redeem_code RPC 在那份）。
-- 若回傳 ok=false、error=code_taken，代表 NEWCHAT 已
-- 建立過（例如重跑這份），不會重複建立、也不會改掉
-- 原獎勵；要改獎勵先依 redeem-codes.sql 檔尾範例
-- 查 id 刪舊列再重跑。資料庫只存序號雜湊不存明碼。
-- ============================================================

select public.create_redeem_code(
  p_code  => 'NEWCHAT',
  p_mode  => 'per_member',
  p_coins => 200,
  p_items => '[
    {"id":"summon-ticket","name":"史萊姆召喚券","icon":"🎟️","qty":3},
    {"id":"coin-jar-small","name":"小型金幣罐","icon":"🏺","qty":3}
  ]'::jsonb,
  p_note  => 'NEWCHAT 活動序號：金幣200+召喚券3+金幣罐3，每帳號一次');
