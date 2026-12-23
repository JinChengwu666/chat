-- 聊聊基地 v1.1.3：活動閘門（整份貼上 Run 就好）
-- ============================================================
-- 用途：每週一深度檢查先查過去 7 天有沒有真人登入使用；
-- 七天無人就跳過整套檢查省 token。做法是記一個很小的
-- 最後活動時間，不影響即時同步（presence／房頻道／
-- 進出房完全不動）。
-- 這份做五件事（冪等，可重跑，不刪資料）：
--   1. members 加 last_seen_at／is_test_account 兩欄。
--   2. 用既有痕跡（聊天／帳本／留言簿／序號／NPC）
--      回填 last_seen_at，只填 null、不覆蓋新時間。
--   3. touch_presence()：進大廳背景打卡，只更新自己，
--      超過 1 小時才寫。
--   4. activity_gate(7)：只回彙總
--      {active_members,last_activity_at,should_run}，
--      不回任何英文／暱稱，測試帳號不計入。
--   5. login_member 成功時寫 last_seen_at=now()
--      （全文重申，與 backend-canonical v9 B7 同步）。
-- fail-open：閘門查不到／沒資料／未核准時 should_run
-- 一律 true，照常深度檢查、不誤跳。
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整份貼上
-- → Run（不要只貼一部分）。跑完看尾巴驗證結果截圖
-- 給明希。前端 v1.1.3 推送前後跑都可以：前端先上時
-- touch_presence 失敗會靜默不擋畫面；SQL 先跑時手動
-- 登入立刻開始記時間，自動登入等前端推送後補上。
-- 標記測試帳號（另外手動跑，不要寫進公開檔案）：
--   update public.members set is_test_account = true
--    where letter = '?';
-- 把引號內的 ? 換成測試帳號英文，只改那一列；跑完用
-- select count(*) from public.members
--  where is_test_account; 確認只有預期數量。
-- ============================================================

-- 活動欄位：last_seen_at 只記最後一次真人登入／進大廳
-- 的時間（不記行為內容）；is_test_account 只由管理員在
-- SQL Editor 手動標記，前端任何路徑都改不了。既有列
-- last_seen_at 先留 null，下面只用既有痕跡回填 null，
-- 不覆蓋之後登入／進大廳寫入的新時間，也不刪資料。
alter table public.members
  add column if not exists last_seen_at timestamptz,
  add column if not exists is_test_account boolean
    not null default false;

-- 回填：每人取既有活動痕跡的最大時間，只填 null。
-- 痕跡只用能歸到本人的紀錄：聊天、錢包帳本、留言簿、
-- 序號兌換、NPC 互動。重跑時已有時間不覆蓋（冪等）。
with traces as (
  select member_letter as letter, max(created_at) as seen_at
    from public.messages
   where member_letter is not null
   group by member_letter
  union all
  select letter, max(created_at)
    from public.wallet_ledger
   group by letter
  union all
  select author_letter, max(created_at)
    from public.room_guestbook
   group by author_letter
  union all
  select letter, max(redeemed_at)
    from public.redeem_redemptions
   group by letter
  union all
  select letter, max(created_at)
    from public.npc_interactions
   group by letter
), latest as (
  select letter, max(seen_at) as seen_at
    from traces
   group by letter
)
update public.members m
   set last_seen_at = latest.seen_at
  from latest
 where m.letter = latest.letter
   and m.last_seen_at is null
   and latest.seen_at is not null;

-- touch_presence()：進大廳後前端背景呼叫一次。
-- 身分只認 auth.uid() 綁定＋approved，只能更新自己；
-- last_seen_at 為 null 或超過 1 小時才寫，連續重新整理
-- 不會一直寫資料庫。回傳不帶英文／暱稱。
create or replace function public.touch_presence()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_seen timestamptz;
  v_updated boolean := false;
begin
  select letter, last_seen_at into v_letter, v_seen
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false,
      'error', 'not_approved');
  end if;
  if v_seen is null
     or v_seen < now() - interval '1 hour' then
    update public.members
       set last_seen_at = now()
     where letter = v_letter
     returning last_seen_at into v_seen;
    v_updated := true;
  end if;
  return jsonb_build_object(
    'ok', true, 'last_seen_at', v_seen,
    'updated', v_updated);
end;
$$;

revoke execute on function public.touch_presence()
  from public, anon;
grant execute on function public.touch_presence()
  to authenticated;

-- activity_gate(p_days)：每週深度檢查前的活動閘門。
-- 只給已核准會員呼叫（SQL Editor 的 postgres 本來就能
-- 直接查 members，驗證時一併放行看彙總；anon／未核准
-- 一律拿不到彙總）。只回彙總，不回任何英文／暱稱：
--   active_members   p_days 內有活動的真人數
--   last_activity_at 真人最後活動時間（不分窗口）
--   should_run       是否要跑深度檢查
-- 統計只算 approved 且 is_test_account=false，檢查用
-- 的測試帳號自己登入不會重置計時。fail-open：未核准、
-- 或完全沒有活動資料（last_activity_at 為 null）時
-- should_run=true，查不到就照常檢查、不誤跳；只有
-- 確定 p_days 內真人數為 0 且有舊活動時間才回 false。
create or replace function public.activity_gate(
  p_days int default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days int := least(365, greatest(1, coalesce(p_days, 7)));
  v_active int := 0;
  v_last timestamptz;
begin
  if session_user not in ('postgres', 'service_role')
     and not exists (
       select 1 from public.members
        where auth_uid = auth.uid() and approved) then
    return jsonb_build_object(
      'active_members', 0,
      'last_activity_at', null,
      'should_run', true);
  end if;
  select count(*) filter (
           where last_seen_at >=
             now() - make_interval(days => v_days))::int,
         max(last_seen_at)
    into v_active, v_last
    from public.members
   where approved and not is_test_account;
  return jsonb_build_object(
    'active_members', coalesce(v_active, 0),
    'last_activity_at', v_last,
    'should_run',
      coalesce(v_active, 0) > 0 or v_last is null);
end;
$$;

revoke execute on function public.activity_gate(int)
  from public, anon;
grant execute on function public.activity_gate(int)
  to authenticated;

-- login_member 全文重申（成功分支加 last_seen_at）：
-- 鎖定規則、回傳欄位與權限維持原樣，只有成功更新多
-- 寫一個活動時間；失敗／鎖定不寫。
create or replace function public.login_member(
  p_letter text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.members%rowtype;
  v_fails int;
  v_locks int;
  -- 「一天」以台北曆日計（Asia/Taipei），不是滾動 24 小時
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    -- 與數字錯誤同一個回應，不透露這個英文是否存在
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  -- 管理員鎖定：不自動解（隔天也不解），只能由管理員
  -- 執行 unlock_member 解鎖；回應不帶次數／時間等細節
  if r.admin_locked then
    return jsonb_build_object('ok', false, 'error', 'admin_locked');
  end if;

  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object(
      'ok', false, 'error', 'locked',
      'retry_minutes',
        greatest(1, ceil(extract(epoch from (r.locked_until - now()))
                         / 60)::int));
  end if;

  if crypt(p_pin, r.pin_hash) = r.pin_hash then
    -- 成功只清連續失敗次數；當日鎖定次數保留到隔日，
    -- 免得「鎖兩次→登入成功→再鎖兩次」永遠碰不到上限
    update public.members
       set fail_count = 0, locked_until = null,
           daily_lock_count = case
             when daily_lock_date = v_today then daily_lock_count
             else 0 end,
           daily_lock_date = v_today,
           last_seen_at = now()
     where letter = p_letter;
    return jsonb_build_object(
      'ok', true, 'letter', r.letter, 'nickname', r.nickname,
      'avatar', r.avatar, 'status', r.status,
      'coins', r.coins, 'items', r.items,
      'server_time', extract(epoch from now()));
  end if;

  v_fails := r.fail_count + 1;
  if v_fails >= 5 then
    -- 錯 5 次鎖一次；同一台北曆日累計鎖定次數 +1
    v_locks := (case when r.daily_lock_date = v_today
                     then r.daily_lock_count else 0 end) + 1;
    if v_locks >= 3 then
      -- 當日第 3 次鎖定：改管理員鎖定，不自動解
      update public.members
         set fail_count = 0, locked_until = null,
             daily_lock_count = v_locks,
             daily_lock_date = v_today,
             admin_locked = true
       where letter = p_letter;
      return jsonb_build_object(
        'ok', false, 'error', 'admin_locked');
    end if;
    update public.members
       set fail_count = 0,
           locked_until = now() + interval '10 minutes',
           daily_lock_count = v_locks,
           daily_lock_date = v_today
     where letter = p_letter;
    return jsonb_build_object(
      'ok', false, 'error', 'locked', 'retry_minutes', 10);
  end if;

  update public.members
     set fail_count = v_fails,
         daily_lock_count = case
           when daily_lock_date = v_today then daily_lock_count
           else 0 end,
         daily_lock_date = v_today
   where letter = p_letter;
  return jsonb_build_object(
    'ok', false, 'error', 'bad_pin',
    'remaining', 5 - v_fails);
end;
$$;

revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text)
  to service_role;

-- 驗證（唯讀）：欄位與函數存在、anon 不能呼叫、
-- authenticated 能呼叫，最後一列是 activity_gate(7)
-- 目前回傳的彙總（不含英文／暱稱）。
select "檢查", "結果" from (values
  ('欄位 last_seen_at',
    case when exists (select 1
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'members'
             and column_name = 'last_seen_at')
      then '✅' else '⚠️ 不存在' end),
  ('欄位 is_test_account',
    case when exists (select 1
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'members'
             and column_name = 'is_test_account')
      then '✅' else '⚠️ 不存在' end),
  ('函數 touch_presence',
    case when exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname = 'touch_presence')
      then '✅' else '⚠️ 不存在' end),
  ('函數 activity_gate',
    case when exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname = 'activity_gate')
      then '✅' else '⚠️ 不存在' end),
  ('anon 不能呼叫 activity_gate',
    case when has_function_privilege('anon',
      'public.activity_gate(int)', 'execute')
      then '⚠️ anon 能呼叫' else '✅' end),
  ('authenticated 能呼叫 touch_presence／activity_gate',
    case when has_function_privilege('authenticated',
           'public.touch_presence()', 'execute')
          and has_function_privilege('authenticated',
           'public.activity_gate(int)', 'execute')
      then '✅' else '⚠️ 缺 grant' end),
  ('activity_gate(7) 回傳',
    public.activity_gate(7)::text)
) as v("檢查", "結果");
