-- ============================================================
-- 大廳聊天室：資安升級（第 2 段：鎖定）
-- ⚠️ 先確認 security-upgrade.sql 已跑完、Edge Function
-- 「member-auth」已建立，而且網站能用身分證登入進大廳聊天，
-- 才跑這一份。跑完之後沒登入的人（anon）將：
--   * 讀不到 messages、不能新增訊息
--   * 不能直接呼叫 login_member / register_member /
--     update_member 繞過 Edge Function 猜數字或搶英文
-- 已核准會員不受影響，不需要再改前端。
-- 可重複執行，不會刪掉任何資料。
--
-- 跑完還差後台兩個開關（SQL 管不到，見 README）：
--   1. Authentication → Sign In / Providers → User Signups：
--      「Allow new users to sign up」關閉
--   2. Realtime → Settings：
--      「Allow public access to channels」關閉
--      （關閉當下所有連線會斷一次，重新整理登入即可）
-- ============================================================

-- messages：拿掉舊 anon 讀／新增政策與表格權限
drop policy if exists "anon can read messages" on public.messages;
drop policy if exists "anon can insert messages" on public.messages;
revoke select, insert, update, delete
  on table public.messages from anon;

-- 已核准會員的權限再確認一次（與 security-upgrade.sql 相同，
-- 單獨重跑這份也完整）
grant select, insert on table public.messages to authenticated;

drop policy if exists "approved members can read messages"
  on public.messages;
create policy "approved members can read messages"
  on public.messages for select to authenticated
  using (public.is_approved_member());

drop policy if exists "approved members can insert messages"
  on public.messages;
create policy "approved members can insert messages"
  on public.messages for insert to authenticated
  with check (
    public.is_approved_member()
    and member_letter = public.my_member_letter()
    and char_length(name) between 1 and 12
    and char_length(text) <= 200
    and char_length(client_id) between 1 and 64
    and kind in ('chat', 'sticker', 'status')
  );

-- 身分證 RPC：只留 Edge Function（service_role）能呼叫
-- available_letters 例外保留 anon：申請畫面登入前要抽英文，
-- 它只回傳還沒被申請走的英文，不含任何會員資料。
revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
revoke execute on function public.register_member(text, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.update_member(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.register_member(text, text, text, text)
  to service_role;

-- members / auth_guard 本來就不開放直接讀寫，再確認一次
revoke all on table public.members from anon, authenticated;
revoke all on table public.auth_guard from anon, authenticated;
grant select, update on table public.members to service_role;
grant select, insert, update on table public.auth_guard to service_role;

-- ============================================================
-- 鎖定後自我檢查（可選，在 SQL Editor 跑）：
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'public' and tablename = 'messages';
-- 應該只剩 approved members 的 select / insert 兩條，
-- roles 都是 {authenticated}，沒有 anon。
--
-- 萬一鎖定後進不去（例如函數還沒建好），暫時復原的方法：
-- 重跑 supabase-setup.sql 與 members-setup.sql 會把舊 anon
-- 權限加回來；修好函數後再重跑 security-upgrade.sql 與
-- 本檔重新鎖定。平常不要重跑那兩份舊 SQL，跑了等於解鎖。
-- ============================================================
