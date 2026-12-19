-- ============================================================
-- 大廳聊天室：登入鎖定升級（當日鎖 3 次 → 管理員解鎖）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天紀錄，
--       也不會清掉任何人現有的鎖定狀態。
--
-- 規則（後端計數，前端改不了）：
--   * 4 個數字連續錯 5 次 → 鎖 10 分鐘，時間到自動解。
--   * 同一天（Asia/Taipei 台北曆日，不是滾動 24 小時）
--     累計鎖定達 3 次 → 改「管理員鎖定」，不自動解，
--     隔天也不解；登入頁只提示「請聯絡管理員解鎖」，
--     不顯示次數、時間等細節。
--   * 成功登入只清連續失敗次數；當日鎖定次數保留到隔日
--     （避免鎖 2 次→登入成功→再鎖 2 次永遠碰不到上限），
--     隔日自動重新計數（管理員鎖定除外，見上）。
--   * 管理員解鎖同時清失敗次數、10 分鐘鎖定、當日鎖定
--     次數與管理員鎖定，解鎖後當日重新計數。
--
-- 管理員解鎖（之後有人被鎖，在 SQL Editor 執行一行，
-- 把 K 換成對方的身分證英文；也可以直接對助理說
-- 「解鎖 K」，助理會把這行指令給你貼上執行）：
--
--   select public.unlock_member('K');
--
-- 回 {ok:true, letter:'K'} 就是解好了，請他重新登入；
-- 回 not_found 代表這個英文沒有身分證，確認英文再試。
-- 查看某人的鎖定狀態（管理員自己看，不要貼給同事）：
--   select letter, fail_count, locked_until,
--          daily_lock_count, daily_lock_date, admin_locked
--     from public.members where letter = 'K';
--
-- 部署順序（照 README「登入鎖定升級」一節）：
--   1. 先跑這份 SQL（加欄位＋換登入函數＋解鎖函數）。
--   2. 再更新 Edge Function member-auth
--      （assets/member-auth.ts 整份貼上重新 Deploy，
--       Verify JWT 維持關閉）。
--   3. 最後推送新版前端（index.html＋assets/app-*）。
-- 相容性：三步任一步先做都不會壞——
--   * 只跑 SQL、函數與前端還是舊版：管理員鎖定照樣生效，
--     只是登入頁暫時顯示一般錯誤訊息，更新後才顯示
--     「請聯絡管理員解鎖」。
--   * 先更新函數或前端、SQL 還沒跑：維持舊規則
--     （錯 5 次鎖 10 分鐘），登入照常，補跑 SQL 後
--     新規則立刻生效。
-- 前提：members 表與金幣欄位已存在（members-setup.sql、
-- coins-security.sql 已跑過的現行專案直接跑這份即可；
-- 全新專案照 README 順序建置，本檔的函數定義已同步進
-- members-setup.sql 與 coins-security.sql，重跑那兩份
-- 不會把新規則洗掉）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 鎖定計數欄位
-- ------------------------------------------------------------
alter table public.members
  add column if not exists daily_lock_count int not null default 0
    check (daily_lock_count >= 0),
  add column if not exists daily_lock_date date,
  add column if not exists admin_locked boolean not null default false;

-- members 本表維持不開放前端直接讀寫（重申一次）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. login_member / update_member：同一套鎖定規則
--    （update_member 是舊版同步函數，一併套用，
--     避免拿它繞過登入鎖定亂猜數字）
-- ------------------------------------------------------------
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
           daily_lock_date = v_today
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

create or replace function public.update_member(
  p_letter text, p_pin text, p_nickname text,
  p_avatar jsonb, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.members%rowtype;
  v_nick text := btrim(coalesce(p_nickname, ''));
  v_fails int;
  v_locks int;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_pin is null or p_pin !~ '^[0-9]{4}$'
     or char_length(v_nick) not between 1 and 12
     or p_status not in ('online','welcome','away',
                         'meeting','working','dnd')
     or p_avatar is null
     or jsonb_typeof(p_avatar) <> 'object'
     or pg_column_size(p_avatar) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  -- 與 login_member 同一套鎖定規則，避免拿這個函數繞過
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

  if crypt(p_pin, r.pin_hash) <> r.pin_hash then
    v_fails := r.fail_count + 1;
    if v_fails >= 5 then
      v_locks := (case when r.daily_lock_date = v_today
                       then r.daily_lock_count else 0 end) + 1;
      if v_locks >= 3 then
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
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  update public.members
     set nickname = v_nick,
         avatar = p_avatar - 'coins' - 'items',  -- 金幣／物品前端不能寫
         status = p_status,
         fail_count = 0, locked_until = null,
         daily_lock_count = case
           when daily_lock_date = v_today then daily_lock_count
           else 0 end,
         daily_lock_date = v_today
   where letter = p_letter;
  return jsonb_build_object('ok', true);
end;
$$;

-- ------------------------------------------------------------
-- unlock_member(英文)：管理員解鎖（僅後端／SQL Editor）
-- 一次清掉連續失敗次數、10 分鐘鎖定、當日鎖定次數與
-- 管理員鎖定；解鎖後當日重新計數。前端任何角色都不能呼叫。
-- 管理員在 SQL Editor 執行一行（把 K 換成對方英文）：
--   select public.unlock_member('K');
-- ------------------------------------------------------------
create or replace function public.unlock_member(p_letter text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter text := upper(btrim(coalesce(p_letter, '')));
begin
  if v_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.members
     set fail_count = 0,
         locked_until = null,
         daily_lock_count = 0,
         daily_lock_date = null,
         admin_locked = false
   where letter = v_letter;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'letter', v_letter);
end;
$$;

revoke execute on function public.unlock_member(text)
  from public, anon, authenticated;
grant execute on function public.unlock_member(text)
  to service_role;

-- ------------------------------------------------------------
-- 3. 執行權限：維持資安鎖定狀態，只有 Edge Function 的
--    service_role 能呼叫登入／同步函數，前端不能直接打；
--    unlock_member 更只有後端／管理員 SQL 能用。
-- ------------------------------------------------------------
revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
revoke execute on function public.update_member(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.update_member(text, text, text, jsonb, text)
  to service_role;

-- ============================================================
-- 跑完驗證（在 SQL Editor 逐句執行看結果）：
--   -- 欄位在、目前沒人被管理員鎖定（應回 0 列或既有狀態）：
--   select letter, daily_lock_count, daily_lock_date, admin_locked
--     from public.members where admin_locked;
--   -- 前端角色不應有解鎖權（應回 false）：
--   select has_function_privilege('authenticated',
--     'public.unlock_member(text)', 'execute');
--   select has_function_privilege('anon',
--     'public.unlock_member(text)', 'execute');
-- 之後照部署順序更新 member-auth 函數、推送新版前端，
-- 用自己的身分證登入一次確認正常即可（不用真的錯 15 次
-- 測試管理員鎖定；要測就用一張沒人用的英文申請測試帳號，
-- 錯 5 次鎖 10 分鐘、等解開再錯 5 次、第三輪錯滿 5 次
-- 應顯示請聯絡管理員，再跑 unlock_member 解開）。
-- ============================================================
