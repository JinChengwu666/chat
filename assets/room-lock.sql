-- ============================================================
-- 聊聊基地：單人房上鎖（s135，s141 加 room_epoch）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天
--       紀錄，既有上鎖狀態不會被清掉。
--
-- ⚠️ 需要使用者親手跑這份 SQL，上鎖狀態才會存進後端
--    （重整／重登／換裝置都在）。跑之前前端優雅降級：
--    狀態存玩家本機＋presence 即時同步照常擋參觀，
--    補跑這份後，玩家下次登入會自動把本機狀態推上後端，
--    不必再推一次前端。
--
-- 做什麼：
-- 1. members 新增 room_locked（個人房是否上鎖，預設 false）。
--    前端不能直接讀寫 members 表，只能走下面 RPC。
-- 2. set_my_room_locked(鎖不鎖)：房主上鎖／解鎖自己的房。
--    身分只認通行證 auth.uid()，前端指定不了別人，
--    別人改不了你的鎖。
-- 3. get_my_room_locked()：登入後拿回自己的上鎖狀態。
-- 4. get_room_locked(房主uid)：參觀前／進房後核對房主的
--    鎖定狀態（只回鎖不鎖，不回任何個人資料）。
--    三支都只開放已核准會員（authenticated＋approved）。
-- 5. get_my_member 回傳加上 room_locked（自動登入時
--    上鎖狀態跟著會員資料一起回來；其餘欄位與
--    coins-security.sql 版相同）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 上鎖欄位
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

-- members 本表維持不開放前端直接讀寫（重申一次，防舊 SQL 重跑）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. set_my_room_locked：上鎖／解鎖自己的個人房
-- ------------------------------------------------------------
create or replace function public.set_my_room_locked(p_locked boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_epoch bigint;
begin
  if p_locked is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  -- s141：上鎖（false→true）時 epoch +1，房頻道 topic
  -- 跟著換，上鎖前已加入舊頻道的訪客收不到新事件
  update public.members
     set room_epoch = room_epoch
           + case when p_locked and not room_locked then 1 else 0 end,
         room_locked = p_locked
   where letter = v_letter
  returning room_epoch into v_epoch;
  return jsonb_build_object(
    'ok', true, 'room_locked', p_locked, 'room_epoch', v_epoch);
end;
$$;

revoke execute on function public.set_my_room_locked(boolean)
  from public, anon;
grant execute on function public.set_my_room_locked(boolean)
  to authenticated;

-- ------------------------------------------------------------
-- 3. get_my_room_locked：拿回自己的上鎖狀態
-- ------------------------------------------------------------
create or replace function public.get_my_room_locked()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locked boolean;
  v_epoch bigint;
begin
  select room_locked, room_epoch into v_locked, v_epoch
    from public.members
   where auth_uid = auth.uid() and approved;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  return jsonb_build_object(
    'ok', true, 'room_locked', v_locked, 'room_epoch', v_epoch);
end;
$$;

revoke execute on function public.get_my_room_locked()
  from public, anon;
grant execute on function public.get_my_room_locked()
  to authenticated;

-- ------------------------------------------------------------
-- 4. get_room_locked：核對某位房主的房間鎖不鎖
--    呼叫者必須是已核准會員；只回鎖定狀態，
--    查無此人回 room_locked=false（前端靠 presence 擋）。
-- ------------------------------------------------------------
create or replace function public.get_room_locked(p_owner_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locked boolean;
  v_epoch bigint;
begin
  if not exists (select 1 from public.members
                  where auth_uid = auth.uid() and approved) then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_owner_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select room_locked, room_epoch into v_locked, v_epoch
    from public.members
   where auth_uid = p_owner_uid and approved;
  return jsonb_build_object(
    'ok', true,
    'room_locked', coalesce(v_locked, false),
    'room_epoch', coalesce(v_epoch, 0));
end;
$$;

revoke execute on function public.get_room_locked(uuid)
  from public, anon;
grant execute on function public.get_room_locked(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 5. get_my_member：回傳加上 room_locked
--    （與 coins-security.sql 版相同，只多 room_locked；
--     owned_slimes 走 get_my_wallet，不在這裡）
-- ------------------------------------------------------------
create or replace function public.get_my_member()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
begin
  select * into r from public.members
   where auth_uid = auth.uid() and approved;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  return jsonb_build_object(
    'ok', true, 'letter', r.letter, 'nickname', r.nickname,
    'avatar', r.avatar, 'status', r.status,
    'coins', r.coins, 'items', r.items,
    'room_locked', r.room_locked,
    'room_epoch', r.room_epoch,
    'server_time', extract(epoch from now()));
end;
$$;

revoke execute on function public.get_my_member()
  from public, anon;
grant execute on function public.get_my_member()
  to authenticated;
