-- ============================================================
-- 聊聊基地：好友停用（s155）— 使用者親手跑這一份
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天／
--       留言／既有上鎖與訪客名單，也不刪 friendships
--       舊表資料（只是再也沒有函數讀它）。
--
-- ⚠️ 需要使用者親手跑這份 SQL，後端才會停用好友。
--    前端 s155 已先拿掉所有好友入口（加好友／邀請／
--    好友標籤／解除／離線好友列），名單只顯示在線的
--    人；但這份還沒跑之前，舊版客戶端或直接呼叫舊
--    RPC 仍可能用舊好友關係進離線房留言。跑完這份：
--    1. 好友 RPC 全部刪除：send_friend_request／
--       respond_friend_request／remove_friend／
--       get_friends／are_friends 都不存在，改版客戶端
--       也加不了好友、查不到好友名單。
--    2. room_access_state 拿掉好友分支：房主離線時
--       誰都不能新進他的個人房留言（進房 RPC、房頻道
--       授權、留言簿讀寫三處同一判定）；房主在線未
--       上鎖照舊開放參觀並可在留言簿留言。
--    3. 上鎖留人／請離保留：admitted 由上鎖／請離
--       當下的房頻道 presence 名單定案，不靠心跳續期；
--       上鎖沒送名單或請離清單外的人，舊 admitted
--       登記一併清掉，不留過期登記給人走回來。
--    4. 在線心跳 touch_presence 保留但簡化：只更新
--       自己的 last_seen 判房主在線（90 秒窗），不再
--       續期 admitted、沒有好友輪詢。舊版客戶端多送
--       的 p_visit_owner_uid 參數會被忽略（相容簽名）。
--    5. room_channel_security_ready 回 version 4、
--       friends=false。
--
-- 殘餘邊界（誠實揭露）：
-- * 跑這份當下已在別人房內的人不會被瞬間切斷同步
--   （上鎖留人同一哲學）：他離開後不能再新進，留言簿
--   與房頻道重新加入都依新規則擋下。
-- * 房主關分頁後若離線標記沒送達，90 秒內後端仍視為
--   在線，別人還能進未上鎖房；過期後自動擋下。
-- * 不要再跑舊版 friends.sql（s151 好友啟用版，已從
--   專案刪除）：那會把好友分支加回來。room-kick.sql／
--   room-channel-security.sql／room-lock.sql／
--   guestbook.sql 已同步 s155 定義，重跑不會復活好友。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 欄位與表：last_seen_at（房主在線心跳）、
--    room_guests（admitted／kicked 名單）。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'members'
       and column_name = 'last_seen_at') then
    alter table public.members
      add column last_seen_at timestamptz;
    update public.members set last_seen_at = now();
  end if;
  -- friendships 舊表保留資料但前端角色碰不到，
  -- 且下面所有函數都不再讀它
  if to_regclass('public.friendships') is not null then
    execute 'revoke all on table public.friendships '
      || 'from anon, authenticated';
  end if;
end;
$$;

create table if not exists public.room_guests (
  owner_letter char(1) not null check (owner_letter ~ '^[A-Z]$'),
  guest_letter char(1) not null check (guest_letter ~ '^[A-Z]$'),
  state text not null check (state in ('admitted', 'kicked')),
  updated_at timestamptz not null default now(),
  primary key (owner_letter, guest_letter),
  check (owner_letter <> guest_letter)
);
alter table public.room_guests enable row level security;
revoke all on table public.room_guests from anon, authenticated;
grant select, insert, update, delete on table public.room_guests
  to service_role;

revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. 唯一判定 room_access_state（無好友分支）＋
--    房頻道授權＋進房查詢。owner／admitted／open
--    放行；kicked／locked／offline 擋下。
-- ------------------------------------------------------------
create or replace function public.my_member_letter()
returns char(1)
language sql
stable
security definer
set search_path = public
as $$
  select letter from public.members
   where auth_uid = auth.uid() and approved;
$$;
revoke execute on function public.my_member_letter()
  from public, anon, authenticated;
grant execute on function public.my_member_letter()
  to service_role;

create or replace function public.room_access_state(
  p_owner_letter char(1), p_me_letter char(1))
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locked boolean;
  v_last_seen timestamptz;
  v_state text;
begin
  if p_owner_letter is null or p_me_letter is null then
    return 'offline';
  end if;
  if p_me_letter = p_owner_letter then
    return 'owner';
  end if;
  select room_locked, last_seen_at into v_locked, v_last_seen
    from public.members
   where letter = p_owner_letter and approved;
  if not found then
    return 'offline';
  end if;
  select state into v_state
    from public.room_guests
   where owner_letter = p_owner_letter
     and guest_letter = p_me_letter;
  if v_state = 'kicked' then
    return 'kicked';
  end if;
  if v_locked then
    if v_state = 'admitted' then
      return 'admitted';
    end if;
    return 'locked';
  end if;
  if v_last_seen is not null
     and v_last_seen > now() - interval '90 seconds' then
    return 'open';
  end if;
  return 'offline';
end;
$$;
revoke execute on function public.room_access_state(char(1), char(1))
  from public, anon, authenticated;
grant execute on function public.room_access_state(char(1), char(1))
  to service_role;


-- ------------------------------------------------------------

create or replace function public.room_seed_guests(
  p_owner_letter char(1),
  p_guest_uids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_guest_uids is null then return; end if;
  insert into public.room_guests (owner_letter, guest_letter, state)
  select p_owner_letter, m.letter, 'admitted'
    from public.members m
   where m.auth_uid = any (p_guest_uids)
     and m.approved
     and m.letter <> p_owner_letter
     and not exists (
       select 1 from public.room_guests g
        where g.owner_letter = p_owner_letter
          and g.guest_letter = m.letter
          and g.state = 'kicked')
  on conflict (owner_letter, guest_letter)
  do update set state = 'admitted', updated_at = now();
end;
$$;
revoke execute on function public.room_seed_guests(char(1), uuid[])
  from public, anon, authenticated;
grant execute on function public.room_seed_guests(char(1), uuid[])
  to service_role;

-- ------------------------------------------------------------
-- 頻道授權判定（s141 版升級）：topic 格式與 epoch
--    對上，且呼叫者是房主，或（沒被請離，且房間未上鎖
--    或本人是 admitted 房內訪客），才能加入房頻道。
-- ------------------------------------------------------------

create or replace function public.can_join_room_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE 保證先驗格式才 cast：Postgres 不保證 AND
  -- 評估順序，lobby-room 這種 topic 直接 cast 會 throw
  select case
    when p_topic ~ '^room:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:[0-9]{1,18}$'
    then exists (
      select 1
        from public.members owner
        join public.members me
          on me.auth_uid = auth.uid() and me.approved
       where owner.auth_uid = split_part(p_topic, ':', 2)::uuid
         and owner.approved
         and owner.room_epoch = split_part(p_topic, ':', 3)::bigint
         and public.room_access_state(owner.letter, me.letter)
             in ('owner', 'admitted', 'open')
    )
    else false
  end;
$$;
revoke execute on function public.can_join_room_channel(text)
  from public, anon;
grant execute on function public.can_join_room_channel(text)
  to authenticated, service_role;

create or replace function public.get_room_locked(p_owner_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
  v_locked boolean;
  v_epoch bigint;
  v_last_seen timestamptz;
  v_access text;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_owner_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select letter, room_locked, room_epoch, last_seen_at
    into v_owner, v_locked, v_epoch, v_last_seen
    from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object(
      'ok', true, 'room_locked', false, 'room_epoch', 0,
      'allowed', true, 'access', 'open',
      'is_friend', false, 'owner_online', false);
  end if;

  v_access := public.room_access_state(v_owner, v_me);
  return jsonb_build_object(
    'ok', true,
    'room_locked', v_locked,
    'room_epoch', v_epoch,
    'allowed', v_access in ('owner', 'admitted', 'open'),
    'access', v_access,
    'is_friend', false,
    'owner_online', v_last_seen is not null
      and v_last_seen > now() - interval '90 seconds');
end;
$$;
revoke execute on function public.get_room_locked(uuid)
  from public, anon;
grant execute on function public.get_room_locked(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 3. 前端探測 version 4＋頻道政策（房頻道放行
--    presence，房內成員彼此辨認；房外加入不了）
-- ------------------------------------------------------------
create or replace function public.room_channel_security_ready()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.members
                  where auth_uid = auth.uid() and approved)
    then jsonb_build_object('ok', true, 'version', 4,
                            'room_kick', true, 'friends', false)
    else jsonb_build_object('ok', false, 'error', 'not_approved')
  end;
$$;
revoke execute on function public.room_channel_security_ready()
  from public, anon;
grant execute on function public.room_channel_security_ready()
  to authenticated;

create or replace function public.is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
     where auth_uid = auth.uid() and approved
  );
$$;
revoke execute on function public.is_approved_member()
  from public, anon;
grant execute on function public.is_approved_member()
  to authenticated, service_role;

drop policy if exists "approved members can receive room"
  on realtime.messages;
create policy "approved members can receive room"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.can_join_room_channel(realtime.topic())
  );
drop policy if exists "approved members can send room"
  on realtime.messages;
create policy "approved members can send room"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension in ('broadcast', 'presence')
    and public.can_join_room_channel(realtime.topic())
  );
drop policy if exists "approved members can receive lobby"
  on realtime.messages;
create policy "approved members can receive lobby"
  on realtime.messages for select to authenticated
  using (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );
drop policy if exists "approved members can send lobby"
  on realtime.messages;
create policy "approved members can send lobby"
  on realtime.messages for insert to authenticated
  with check (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );

-- ------------------------------------------------------------
-- 4. 在線心跳：只更新自己的 last_seen（90 秒窗判房主
--    在線）。p_visit_owner_uid 是舊版相容參數，忽略
--    不用——admitted 不靠心跳續期。
-- ------------------------------------------------------------
create or replace function public.touch_presence(
  p_online boolean default true,
  p_visit_owner_uid uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  update public.members
     set last_seen_at = case
       when coalesce(p_online, true) then now()
       else now() - interval '91 seconds' end
   where letter = v_me;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.touch_presence(boolean, uuid)
  from public, anon;
grant execute on function public.touch_presence(boolean, uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 5. 進房登記：依 room_access_state 定案（房主離線、
--    上鎖新訪客、被請離都擋），能進才登記 admitted。
-- ------------------------------------------------------------
create or replace function public.enter_room_visit(
  p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
  v_locked boolean;
  v_epoch bigint;
  v_last_seen timestamptz;
  v_access text;
  v_allowed boolean;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_owner_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter, room_locked, room_epoch, last_seen_at
    into v_owner, v_locked, v_epoch, v_last_seen
    from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  v_access := public.room_access_state(v_owner, v_me);
  v_allowed := v_access in ('owner', 'admitted', 'open');
  if v_allowed and v_me <> v_owner then
    insert into public.room_guests
      (owner_letter, guest_letter, state)
    values (v_owner, v_me, 'admitted')
    on conflict (owner_letter, guest_letter)
    do update set state = 'admitted', updated_at = now();
  end if;
  return jsonb_build_object(
    'ok', true,
    'room_locked', v_locked,
    'room_epoch', v_epoch,
    'allowed', v_allowed,
    'access', v_access,
    'is_friend', false,
    'owner_online', v_last_seen is not null
      and v_last_seen > now() - interval '90 seconds');
end;
$$;
revoke execute on function public.enter_room_visit(uuid)
  from public, anon;
grant execute on function public.enter_room_visit(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 6. 上鎖留人／請離／離開參觀（名單當下定案）
-- ------------------------------------------------------------
drop function if exists public.set_my_room_locked(boolean);
create or replace function public.set_my_room_locked(
  p_locked boolean,
  p_guest_uids uuid[] default null)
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

  select letter into v_letter
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  if p_locked then
    if p_guest_uids is null then
      -- s155 沒送在房清單＝沒人留下，舊 admitted 全清，
      -- 不靠心跳續期、也不留過期登記給人走回來
      delete from public.room_guests
       where owner_letter = v_letter and state = 'admitted';
    else
      -- 不在目前在房清單上的 admitted 登記清掉
      delete from public.room_guests g
       where g.owner_letter = v_letter
         and g.state = 'admitted'
         and not exists (
           select 1 from public.members m
            where m.letter = g.guest_letter
              and m.auth_uid = any (p_guest_uids));
      perform public.room_seed_guests(v_letter, p_guest_uids);
    end if;
  else
    -- 解鎖：被請離者恢復可參觀
    delete from public.room_guests
     where owner_letter = v_letter and state = 'kicked';
  end if;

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
revoke execute on function public.set_my_room_locked(boolean, uuid[])
  from public, anon;
grant execute on function public.set_my_room_locked(boolean, uuid[])
  to authenticated;

-- ------------------------------------------------------------
-- 請離訪客：只有房主本人能請離自己房間的人（身分
--    只認 auth.uid()，前端指定不了別人的房間）。
--    被請離者登記 kicked、epoch +1 換頻道，留下的人
--    （p_guest_uids 清單）登記 admitted 換新頻道繼續；
--    被請離者改版客戶端也加入不了新頻道。
-- ------------------------------------------------------------

create or replace function public.kick_room_guest(
  p_guest_uid uuid,
  p_guest_uids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_locked boolean;
  v_guest char(1);
  v_epoch bigint;
begin
  select letter, room_locked into v_letter, v_locked
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_guest_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter into v_guest from public.members
   where auth_uid = p_guest_uid and approved;
  if v_guest is null or v_guest = v_letter then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  insert into public.room_guests (owner_letter, guest_letter, state)
  values (v_letter, v_guest, 'kicked')
  on conflict (owner_letter, guest_letter)
  do update set state = 'kicked', updated_at = now();

  -- s155 不在留下清單上的舊 admitted 一併清掉，
  -- 名單只認這次請離當下的在房訪客
  delete from public.room_guests g
   where g.owner_letter = v_letter
     and g.state = 'admitted'
     and (p_guest_uids is null or not exists (
       select 1 from public.members m
        where m.letter = g.guest_letter
          and m.auth_uid = any (p_guest_uids)));
  -- 留下的人登記 admitted（seed 會排除 kicked，含剛被請離者）
  perform public.room_seed_guests(v_letter, p_guest_uids);

  update public.members
     set room_epoch = room_epoch + 1
   where letter = v_letter
  returning room_epoch into v_epoch;
  return jsonb_build_object(
    'ok', true, 'room_locked', v_locked, 'room_epoch', v_epoch);
end;
$$;
revoke execute on function public.kick_room_guest(uuid, uuid[])
  from public, anon;
grant execute on function public.kick_room_guest(uuid, uuid[])
  to authenticated;

-- ------------------------------------------------------------
-- 訪客主動離開參觀房：移除自己的 admitted 登記，
--    上鎖後不能再走回來。kicked 登記保留（被請離者
--    回大廳後仍擋到解鎖為止）。重新整理不呼叫這支，
--    admitted 還在、留在原房間。
-- ------------------------------------------------------------

create or replace function public.leave_room_visit(p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', true);
  end if;
  delete from public.room_guests
   where owner_letter = v_owner
     and guest_letter = v_me
     and state = 'admitted';
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.leave_room_visit(uuid)
  from public, anon;
grant execute on function public.leave_room_visit(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 7. 留言簿權限同步（表存在才更新）：房主離線、
--    上鎖新訪客、被請離者都擋；在線參觀可留言。
-- ------------------------------------------------------------
do $$
begin
  if to_regclass('public.room_guestbook') is null then
    return;
  end if;

  execute $fn$
  create or replace function public.guestbook_resolve(
    p_owner_uid uuid,
    out me_letter char(1),
    out owner_letter char(1),
    out owner_nickname text,
    out err text)
  language plpgsql
  stable
  security definer
  set search_path = public
  as $body$
  declare
    v_access text;
  begin
    me_letter := public.my_member_letter();
    if me_letter is null then
      err := 'not_approved'; return;
    end if;
    select letter, nickname
      into owner_letter, owner_nickname
      from public.members
     where auth_uid = p_owner_uid and approved;
    if owner_letter is null then
      err := 'invalid'; return;
    end if;
    v_access := public.room_access_state(owner_letter, me_letter);
    if v_access in ('locked', 'kicked') then
      err := 'locked'; return;
    end if;
    if v_access = 'offline' then
      err := 'offline'; return;
    end if;
    err := null;
  end;
  $body$;
  $fn$;

  execute $fn$
  create or replace function public.delete_guestbook(p_id bigint)
  returns jsonb
  language plpgsql
  security definer
  set search_path = public
  as $body$
  declare
    v_me char(1);
    g public.room_guestbook%rowtype;
    v_access text;
  begin
    v_me := public.my_member_letter();
    if v_me is null then
      return jsonb_build_object('ok', false, 'error', 'not_approved');
    end if;
    select * into g from public.room_guestbook where id = p_id;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    v_access := public.room_access_state(g.owner_letter, v_me);
    if v_access in ('locked', 'kicked') then
      return jsonb_build_object('ok', false, 'error', 'locked');
    end if;
    if v_access = 'offline' then
      return jsonb_build_object('ok', false, 'error', 'offline');
    end if;
    if v_me <> g.owner_letter and v_me <> g.author_letter then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    delete from public.room_guestbook where id = p_id;
    return jsonb_build_object('ok', true, 'id', p_id);
  end;
  $body$;
  $fn$;

  execute 'revoke execute on function '
    || 'public.guestbook_resolve(uuid) '
    || 'from public, anon, authenticated';
  execute 'grant execute on function '
    || 'public.guestbook_resolve(uuid) to service_role';
  execute 'revoke execute on function '
    || 'public.delete_guestbook(bigint) from public, anon';
  execute 'grant execute on function '
    || 'public.delete_guestbook(bigint) to authenticated';
end;
$$;

-- ------------------------------------------------------------
-- 8. 刪除好友 RPC：加好友／回應邀請／解除／好友名單／
--    好友判定全部不存在，舊客戶端呼叫只會得到 404。
--    （放在新定義之後：上面函數已不再引用 are_friends）
-- ------------------------------------------------------------
drop function if exists public.send_friend_request(uuid);
drop function if exists public.respond_friend_request(uuid, boolean);
drop function if exists public.remove_friend(uuid);
drop function if exists public.get_friends();
drop function if exists public.are_friends(char(1), char(1));

-- ------------------------------------------------------------
-- 驗證（跑完看最後結果）：
--   第一組查詢應該回 0 列（好友函數全刪）；
--   第二組應該回 1 列 version_4_friends_off = true。
-- 之後實測：名單只剩在線的人、沒有加好友入口；
-- 房主離線後別人進不了他的房間留言；房主在線未上鎖
-- 可參觀並在留言簿留言；上鎖後房內訪客留下、房外
-- 進不來；右鍵請離只有被請離者回大廳。
-- ------------------------------------------------------------
select proname from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('send_friend_request',
     'respond_friend_request', 'remove_friend',
     'get_friends', 'are_friends')
 order by proname;
select pg_get_functiondef(p.oid) like '%''version'', 4%'
       and pg_get_functiondef(p.oid) like '%''friends'', false%'
       as version_4_friends_off
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname = 'room_channel_security_ready';
