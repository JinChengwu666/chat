-- ============================================================
-- 聊聊基地：個人房上鎖留人＋房主請離訪客（s150，s151 同步好友／離線房判定）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天／
--       留言，既有上鎖狀態不會被清掉。
--
-- 前置：security-upgrade.sql、security-lock.sql、
--       room-lock.sql、room-channel-security.sql 已跑過
--       （members.auth_uid／approved／room_locked／
--       room_epoch、lobby-room 與房頻道私有政策已存在），
--       且後台 Realtime → Settings 的「Allow public access
--       to channels」已關閉。前端 s150 先上線也沒關係：
--       這份還沒跑時，上鎖照常只擋新訪客、房內的人留下
--       繼續互動，請離走廣播通知誠實訪客回大廳；但被請離
--       者若改版客戶端，仍可能留在舊頻道偷聽；若連
--       s141 房頻道 SQL 都沒跑過，房內活動暫停同步、
--       不外流共用頻道。跑完這份，玩家重新整理／重連
--       後請離即有後端授權把關，不必再推前端。
--
-- 新規則（取代 s135／s141「上鎖把訪客全請回大廳」）：
-- 1. 房主上鎖：已經在房內的訪客全部留下來，繼續聊天
--    互動；上鎖只阻止新的訪客進入。上鎖當下房主前端
--    把目前在房訪客 uid 清單一起送上來，後端把他們
--    登記為 admitted（房內訪客名單），並換頻道 epoch：
--    房主與 admitted 訪客換到新頻道繼續同步，不在名單
--    上的人（新訪客、事先偷偷訂閱未上鎖房頻道的人）
--    加入不了新頻道、聽不到也送不進去。
-- 2. 房主請離：房主在自己房間右鍵訪客選「請離」，
--    kick_room_guest 把該訪客登記為 kicked 並換 epoch，
--    留下的人換新頻道；被請離者就算改版客戶端不回
--    大廳，也加入不了新頻道，偷聽不到房內活動。
-- 3. 被請離者房間仍上鎖時不能再進；房主解鎖時後端
--    清掉 kicked 登記，之後可正常參觀。未上鎖時被
--    請離也一樣先擋下（不然請離完立刻走回來），
--    房主上鎖再解鎖即可放行。
-- 4. 訪客自己主動離開參觀房時前端呼叫 leave_room_visit
--    移除 admitted 登記：上鎖後不能再走回來；重新整理
--    ／斷線重連不算離開，admitted 還在，留在原房間。
-- 5. 留言簿：admitted 訪客在上鎖房內照常讀寫留言簿；
--    kicked 或不在名單上的人，上鎖房照舊讀寫不了。
--    （留言簿表存在時本檔一併更新其權限函數；還沒跑
--    guestbook.sql 也不會被這份誤啟用。）
--
-- 殘餘邊界（誠實揭露，與 s141 相同部分不重述）：
-- * 未上鎖的房間本來就開放所有已核准會員參觀，頻道
--   政策也放行未被請離的已核准會員；上鎖或請離才是
--   隱私邊界，兩者都會換 epoch 把不在名單上的人切掉。
-- * admitted 名單以房主上鎖／請離當下前端看到的在房
--   訪客為準：剛進房、presence 還沒同步到房主畫面就
--   遇到上鎖的人，可能不在名單上而被請回大廳，再請
--   房主解鎖重進即可。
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
-- 3. 頻道授權判定（s141 版升級）：topic 格式與 epoch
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
             in ('owner', 'admitted', 'friend', 'open')
    )
    else false
  end;
$$;
revoke execute on function public.can_join_room_channel(text)
  from public, anon;
grant execute on function public.can_join_room_channel(text)
  to authenticated, service_role;

-- 前端探測：version 3＝好友＋離線房後端已啟用（s151 同步）；
-- version 1（舊 room-channel-security.sql）前端會走
-- 相容路徑（上鎖不換頻道、請離只靠廣播）。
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
    then jsonb_build_object('ok', true, 'version', 3,
                            'room_kick', true, 'friends', true)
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

-- 房頻道／大廳頻道政策重申一次（與 s141 相同，冪等；
-- 授權判定換成上面 can_join_room_channel 新版）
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

-- ------------------------------------------------------------
-- 8. 留言簿權限同步（留言簿表存在才更新函數，沒跑
--    guestbook.sql 不會被誤啟用）：admitted 訪客在
--    上鎖房內照常讀寫；kicked 一律擋到解鎖為止。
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
-- 驗證（跑完看最後結果，或在 SQL Editor 逐句執行）：
--   select proname from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and proname in ('kick_room_guest', 'leave_room_visit',
--        'can_join_room_channel',
--        'room_channel_security_ready');
--   應該回 4 列。
-- 之後實測：兩位訪客在房內，房主上鎖，兩人留下照常
-- 聊天、第三人參觀顯示已鎖定進不來；房主右鍵請離
-- 其中一位，他回大廳看到提示、另一位不受影響；
-- 被請離者上鎖期間進不來，房主解鎖後可再參觀。
--
-- 回滾（萬一出問題要暫退 s141 行為，整段取消註解跑；
-- 注意回滾後上鎖會回到把訪客全請回大廳的舊行為）：
--   -- 重跑舊版 room-channel-security.sql 前先確認
--   -- 那份已同步 s150，否則請用 git 歷史的 s141 版。
-- ------------------------------------------------------------
select proname from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('kick_room_guest', 'leave_room_visit',
     'can_join_room_channel', 'room_channel_security_ready')
 order by proname;
