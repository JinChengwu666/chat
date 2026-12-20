-- ============================================================
-- 聊聊基地：單人房上鎖留人＋請離（s135，s141 加
-- room_epoch，s150 上鎖留人／房主請離，s151 同步好友／離線房判定）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天
--       紀錄，既有上鎖狀態不會被清掉。
--
-- 本檔只含上鎖／請離 RPC 與訪客名單表，與
-- assets/room-kick.sql／friends.sql 同一套定義（s151 同步），重跑
-- 不會把邏輯蓋回舊版。房頻道授權政策在
-- room-channel-security.sql／room-kick.sql；要讓請離
-- 對改版客戶端也有效，請跑 room-kick.sql 整份。
--
-- 規則重點（詳見 room-kick.sql 檔頭）：
-- 1. 房主上鎖：房內訪客登記 admitted 留下繼續互動，
--    只阻止新訪客進入；解鎖清掉 kicked 登記。
-- 2. 房主請離（kick_room_guest）：被請離者登記 kicked
--    並換 epoch，解鎖前不能再進；留下的人不受影響。
-- 3. 訪客主動離開（leave_room_visit）移除 admitted，
--    上鎖後不能再走回來；重新整理不算離開。
-- 4. 身分只認通行證 auth.uid()，別人改不了你的鎖、
--    請離不了你房間的人；RPC 不回任何人的身分證英文。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 房內訪客名單：admitted＝上鎖前已在房內、可留下；
--    kicked＝被房主請離、解鎖前不能再進。只存身分證
--    英文（內部識別），前端碰不到表本身，只能走 RPC，
--    RPC 只回狀態與 epoch，不回任何人的英文。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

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
-- 2. 內部：把房主送來的在房訪客 uid 清單登記為 admitted。
--    只登記已核准會員、排除房主本人、排除已被請離的人
--    （被請離者就算改版客戶端還站在房裡，presence 還在，
--    上鎖登記也不會把他放回名單）。
-- s151 同步（friends.sql）：好友表＋在線心跳＋
-- room_access_state 唯一判定，重跑本檔不回退好友／
-- 離線房規則。規則見 friends.sql 檔頭。
-- ------------------------------------------------------------
-- 1. 欄位與表：last_seen_at（房主在線心跳）、
--    friendships（好友關係，只存身分證英文內部識別，
--    前端碰不到表本身，只能走 RPC）、room_guests
--    （s150 名單，先跑本檔也建好）。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

do $$
begin
  -- 首次加 last_seen_at 才把全員設為當下在線（給舊版
  -- 客戶端 90 秒更新緩衝）；重跑不重置，避免把已離線
  -- 的人誤判在線。admitted 登記同理只在首次續期。
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'members'
       and column_name = 'last_seen_at') then
    alter table public.members
      add column last_seen_at timestamptz;
    update public.members set last_seen_at = now();
    if to_regclass('public.room_guests') is not null then
      update public.room_guests set updated_at = now()
       where state = 'admitted';
    end if;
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

create table if not exists public.friendships (
  letter_a char(1) not null check (letter_a ~ '^[A-Z]$'),
  letter_b char(1) not null check (letter_b ~ '^[A-Z]$'),
  requested_by char(1) not null check (requested_by ~ '^[A-Z]$'),
  state text not null check (state in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (letter_a, letter_b),
  check (letter_a < letter_b),
  check (requested_by = letter_a or requested_by = letter_b)
);
alter table public.friendships enable row level security;
revoke all on table public.friendships from anon, authenticated;
grant select, insert, update, delete on table public.friendships
  to service_role;

revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. 內部判定：我是誰／是不是好友／某間房我能不能進。
--    room_access_state 是進房、房頻道、留言簿共用的
--    唯一判定，改版客戶端繞不過：
--    owner    房主本人
--    kicked   被請離，擋到解鎖（好友也一樣）
--    locked   上鎖且不在 admitted 名單（好友也不能新進）
--    admitted 上鎖前已在房內，留下（登記 10 分鐘有效，
--             在房心跳續期）
--    friend   未上鎖的好友（房主在線／離線都能進）
--    open     未上鎖且房主在線（心跳 90 秒內），開放參觀
--    offline  未上鎖但房主離線且非好友，不能新進入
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

create or replace function public.are_friends(
  p_a char(1), p_b char(1))
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.friendships f
     where f.letter_a = least(p_a, p_b)
       and f.letter_b = greatest(p_a, p_b)
       and f.state = 'accepted');
$$;
revoke execute on function public.are_friends(char(1), char(1))
  from public, anon, authenticated;
grant execute on function public.are_friends(char(1), char(1))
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
  v_updated timestamptz;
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
  select state, updated_at into v_state, v_updated
    from public.room_guests
   where owner_letter = p_owner_letter
     and guest_letter = p_me_letter;
  if v_state = 'kicked' then
    return 'kicked';
  end if;
  if v_locked then
    if v_state = 'admitted'
       and v_updated > now() - interval '10 minutes' then
      return 'admitted';
    end if;
    return 'locked';
  end if;
  if public.are_friends(p_owner_letter, p_me_letter) then
    return 'friend';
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
-- 4. 上鎖／解鎖自己的個人房（新簽名多 p_guest_uids：
--    上鎖當下在房訪客清單。舊前端只送 p_locked，靠
--    預設值 null 照常運作；舊簽名先 drop，避免一參數
--    呼叫變成 ambiguous）。
--    上鎖：epoch +1 換頻道，清單上的人登記 admitted
--    留下繼續同步；不在清單上的舊 admitted 登記清掉
--    （事先偷偷把自己登記進來的人也一併清掉）。
--    清單為 null（登入補推本機狀態等非在房情境）時
--    不動名單。解鎖：清掉 kicked 登記，被請離者可
--    再參觀；epoch 不換，新訪客加入同一頻道。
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
    if p_guest_uids is not null then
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
-- 5. 請離訪客：只有房主本人能請離自己房間的人（身分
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
-- 6. 訪客主動離開參觀房：移除自己的 admitted 登記，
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
-- 7. 查詢：自己的鎖定狀態／某間房我能不能進。
--    get_room_locked 多回 allowed 與 access
--    （owner／admitted／open／locked／kicked），前端
--    進房與頻道被拒時靠它決定留下或回大廳。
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
    'allowed', v_access in ('owner', 'admitted', 'friend', 'open'),
    'access', v_access,
    'is_friend', public.are_friends(v_owner, v_me),
    'owner_online', v_last_seen is not null
      and v_last_seen > now() - interval '90 seconds');
end;
$$;
revoke execute on function public.get_room_locked(uuid)
  from public, anon;
grant execute on function public.get_room_locked(uuid)
  to authenticated;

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

