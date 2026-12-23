-- 聊聊基地 v1.3.0：後台「重置狀態」（整份貼上 Run 就好）
-- ============================================================
-- 用途：管理員在後台會員分頁對單一會員重置狀態
-- （帳號卡住、被鎖、狀態異常、房間進不去時用）。
-- 保留資產：金幣、背包道具、已擁有史萊姆、暱稱、
-- 造型、留言簿、身分證數字（pin_hash／pin_cipher）、
-- 核准與管理員身分，一律不動。
-- 只清狀態：fail_count、locked_until、daily_lock_count、
-- daily_lock_date、admin_locked、status 回 online、
-- room_locked 解除、room_guests 中該會員 owner／guest
-- 殘留全刪，並嘗試刪除 auth.sessions 撤銷登入工作
-- 階段（已發出的 access token 到期前仍有效；撤不到
-- 時後端誠實回 sessions_revoked=false，前端明講
-- 下次登入生效）。重置自己不撤自己的 session。
-- 安全：RPC 開頭驗 admin_actor_letter（後端 is_admin），
-- 非管理員一律 not_admin 且不做任何事；request_id
-- 防連點重送；成功寫 admin_audit_log（健康分頁
-- 管理操作紀錄查得到）。
-- 這份做什麼（冪等，可重跑，不刪資產資料）：
--   * 新增 admin_reset_member_state RPC（與
--     backend-canonical v11 B22 逐字同步）。
--   * 權限：authenticated 可呼叫（函數內驗管理員），
--     anon／public 不能呼叫。
-- 前置：B21 後台工具（assets/admin-tools.sql）已跑
-- （用到 admin_claim_operation／admin_finish_operation
-- ／admin_log／admin_actor_letter）。
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整份貼上
-- → Run（不要只貼一部分）。跑完看尾巴驗證結果截圖
-- 給明希（4 列全 ✅、members 筆數與跑之前相同）。
-- 順序：先跑這份 SQL，再推送 v1.3.0 前端；前端先上
-- 也不會壞（按重置狀態會明講尚未啟用），但 SQL 跑完
-- 前重置狀態不算啟用。Edge Function 不用改。
-- ============================================================

-- 管理員：重置單一會員狀態（v1.3.0，B22）。
-- 保留資產：coins／items／owned_slimes／nickname／
-- avatar（造型）／留言簿（room_guestbook）／pin_hash／
-- pin_cipher／approved／is_admin 一律不動。
-- 只清狀態：fail_count、locked_until、daily_lock_count、
-- daily_lock_date、admin_locked、status 回 'online'、
-- room_locked 解除、room_guests 中該會員 owner／guest
-- 殘留全刪，並嘗試刪除 auth.sessions 撤銷登入工作
-- 階段（refresh token 隨 session 失效；已發出的
-- access token 到期前仍有效，撤不到時回
-- sessions_revoked=false，前端明講下次登入生效，
-- 不假裝已踢下線）。重置自己時不撤自己的 session，
-- 免得管理員操作到一半被登出。
-- 後端驗 admin_actor_letter（is_admin），request_id
-- 防連點重送，成功寫 admin_audit_log。
create or replace function public.admin_reset_member_state(
  p_letter text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_letter text := upper(btrim(coalesce(p_letter, '')));
  v_claim jsonb;
  v_result jsonb;
  r public.members%rowtype;
  v_guests int := 0;
  v_sessions int := 0;
  v_revoked boolean := false;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'reset_member_state');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'reset_member_state'
       or v_claim->>'target' <> v_letter then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  select * into r from public.members
   where letter = v_letter::char(1)
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  update public.members
     set fail_count = 0,
         locked_until = null,
         daily_lock_count = 0,
         daily_lock_date = null,
         admin_locked = false,
         status = 'online',
         room_locked = false
   where letter = v_letter::char(1)
   returning * into r;
  delete from public.room_guests
   where owner_letter = v_letter::char(1)
      or guest_letter = v_letter::char(1);
  get diagnostics v_guests = row_count;
  if r.auth_uid is not null
     and v_letter::char(1) <> v_actor then
    begin
      delete from auth.sessions where user_id = r.auth_uid;
      get diagnostics v_sessions = row_count;
      v_revoked := true;
    exception when others then
      /* auth schema 權限或結構不如預期：狀態照樣
         重置完成，誠實回未強制登出，不整筆失敗 */
      v_sessions := 0;
      v_revoked := false;
    end;
  end if;
  v_result := jsonb_build_object(
    'ok', true, 'letter', r.letter, 'nickname', r.nickname,
    'room_guests_cleared', v_guests,
    'sessions_revoked', v_revoked,
    'sessions_cleared', v_sessions);
  perform public.admin_log(v_actor, 'reset_member_state',
    v_letter, jsonb_build_object(
      'nickname', r.nickname,
      'room_guests_cleared', v_guests,
      'sessions_revoked', v_revoked,
      'sessions_cleared', v_sessions));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'reset_member_state',
    v_letter, v_result);
  return v_result;
end;
$$;

-- B22 權限：authenticated 可呼叫（函數內驗管理員）
revoke execute on function public.admin_reset_member_state(text, text)
  from public, anon;
grant execute on function public.admin_reset_member_state(text, text)
  to authenticated;

-- 尾巴驗證（唯讀）：4 列全 ✅ 才算啟用
select "檢查", "結果" from (values
  ('重置狀態函數存在',
    case when exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname = 'admin_reset_member_state')
      then '✅' else '⚠️ 函數沒建好' end),
  ('anon 不能呼叫重置狀態',
    case when has_function_privilege('anon',
           'public.admin_reset_member_state(text,text)',
           'execute')
      then '⚠️ anon 能呼叫重置狀態' else '✅' end),
  ('authenticated 可呼叫（函數內驗管理員）',
    case when has_function_privilege('authenticated',
           'public.admin_reset_member_state(text,text)',
           'execute')
      then '✅' else '⚠️ 缺 grant（後台會叫不動）' end),
  ('members 筆數（跑前後應相同）',
    (select count(*)::text from public.members))
) as v("檢查", "結果");
