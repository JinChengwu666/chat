-- ============================================================
-- 聊聊基地：好友系統＋離線好友進房留言（s151）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天／
--       留言／既有上鎖與訪客名單。
--
-- ⚠️ 需要使用者親手跑這份 SQL，好友系統才會啟用。
--    前端 s151 先上線也沒關係：這份還沒跑時，點「加好友」
--    只提示「好友系統尚未啟用，請管理員跑 friends.sql」，
--    不假裝邀請成功；參觀在線夥伴的房間、上鎖留人、請離、
--    留言簿都照 s150 行為。補跑這份後立刻可用，
--    不必再推一次前端。
--
-- 前置：security-upgrade.sql、security-lock.sql、
--       room-kick.sql（或 room-channel-security.sql）、
--       guestbook.sql 已跑過（members.auth_uid／approved／
--       room_locked／room_epoch、room_guests 名單、房頻道
--       私有政策、留言簿表已存在），且後台 Realtime →
--       Settings 的「Allow public access to channels」
--       已關閉。本檔也會自建缺的表／欄位，執行順序不
--       敏感；但留言簿表還沒建時，本檔不會誤啟用留言簿
--       （只在表存在時更新其權限函數）。
--
-- 新規則：
-- 1. 加好友要對方同意：在線夥伴送出邀請，對方接受才
--    成為好友，可拒絕；任一方可解除好友。邀請／接受／
--    拒絕／解除全走後端 RPC，身分只認通行證 auth.uid()，
--    改版客戶端不能自己把自己變成別人的好友。
-- 2. 好友名單（get_friends）回好友／待我處理的邀請／
--    我送出的邀請，含暱稱、造型、狀態、上鎖與 epoch，
--    前端再用 presence 標在線／離線。只回 uid（在線
--    presence 本來就帶的內部識別），永遠不回身分證
--    英文與數字。
-- 3. 離線房：房主沒上鎖下線，好友可進他的個人房，
--    在留言簿留言；非好友不能新進入（進房 RPC、房
--    頻道授權、留言簿讀寫三處同一套後端判定，改版
--    客戶端繞不過）。房主在線且未上鎖時照舊開放
--    已核准會員參觀。
-- 4. 上鎖房：好友也不能新進入，只有房主與上鎖前已在
--    房內的 admitted 訪客能留下（s150 不變）；被請離
--    （kicked）的人擋到解鎖為止，好友也一樣。
-- 5. 房主在線判定：前端每 30 秒 touch_presence 更新
--    members.last_seen_at，90 秒內有心跳視為在線；
--    關分頁／登出時前端盡力送離線標記，送不到就等
--    90 秒心跳過期。admitted 登記 10 分鐘有效，在房
--    訪客的心跳會續期；主動離開參觀房就移除登記，
--    之後依當下規則重新判定能不能再進。
--
-- 殘餘邊界（誠實揭露）：
-- * 已在房內的人不會因房主下線／解除好友被瞬間切斷
--    同步（與 s150 admitted 留人同一哲學）：他離開後
--    不能再進，留言簿與房頻道重新加入都依新規則擋下；
--    誠實客戶端收到解除好友通知會自己核對去留。
-- * 房主關分頁後若離線標記沒送達，90 秒內後端仍視為
--    在線，非好友還能進未上鎖房；過期後自動改為
--    只有好友能進。
-- * 本檔首次執行會把所有會員 last_seen_at 設為當下：
--    還停在舊版（s150 以前、不送心跳）的房主，90 秒後
--    會被視為離線，非好友參觀他的未上鎖房會被擋下，
--    他重新整理更新到 s151 後自動恢復。建議先發布
--    s151 前端、等大家更新後再跑本檔。
-- * 之後重跑 room-kick.sql／room-channel-security.sql／
--   room-lock.sql／guestbook.sql 已同步 s151 定義，
--   不會把好友／離線規則蓋回舊版；更舊的
--   coins-security.sql／security-upgrade.sql 不要重跑，
--   真的要跑，跑完再重跑本檔補回。
-- ============================================================

-- s151 sync:start（以下區塊同步到 room-kick.sql／
-- room-channel-security.sql／room-lock.sql／guestbook.sql，
-- 改這裡要一起改那四份，tests/friends.test.mjs 會守）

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
-- 3. 房頻道授權（s150 版升級）：topic 格式與 epoch 對上，
--    且 room_access_state 放行（房主／admitted／好友／
--    房主在線未上鎖），才能加入房頻道。離線非好友、
--    上鎖新訪客（含好友）、被請離者都加入不了，
--    改版客戶端也偷聽不到房內活動。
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

-- ------------------------------------------------------------
-- 4. 查詢某間房我能不能進（不登記 admitted）。
--    allowed 與 access 同 room_access_state；另回
--    is_friend／owner_online 給前端提示文案。
-- ------------------------------------------------------------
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

-- s151 sync:end

-- ------------------------------------------------------------
-- 5. 前端探測：version 3＝好友＋離線房後端已啟用
--    （version 2＝s150 請離、1＝s141 舊授權）。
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

-- 房頻道／大廳頻道政策重申一次（冪等；房頻道另放行
-- presence，房內成員彼此辨認、房外加入不了看不到，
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
-- 6. 好友邀請：送出（對方接受才成為好友）。
--    回 state：pending（direction outgoing＝我送的、
--    incoming＝對方先邀請我，請改按接受）、accepted
--    （本來就是好友）。自己邀請自己／對象不存在擋下。
-- ------------------------------------------------------------
create or replace function public.send_friend_request(
  p_target_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_target char(1);
  v_a char(1);
  v_b char(1);
  r public.friendships%rowtype;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_target_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter into v_target from public.members
   where auth_uid = p_target_uid and approved;
  if v_target is null or v_target = v_me then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_a := least(v_me, v_target);
  v_b := greatest(v_me, v_target);

  insert into public.friendships
    (letter_a, letter_b, requested_by, state)
  values (v_a, v_b, v_me, 'pending')
  on conflict (letter_a, letter_b) do nothing;

  select * into r from public.friendships
   where letter_a = v_a and letter_b = v_b
   for update;
  if not found then
    -- 對方剛拒絕／解除刪掉紀錄的競態：重新送出一次
    insert into public.friendships
      (letter_a, letter_b, requested_by, state)
    values (v_a, v_b, v_me, 'pending')
    on conflict (letter_a, letter_b) do nothing;
    select * into r from public.friendships
     where letter_a = v_a and letter_b = v_b
     for update;
  end if;
  return jsonb_build_object(
    'ok', true,
    'state', r.state,
    'direction', case
      when r.state = 'accepted' then 'friend'
      when r.requested_by = v_me then 'outgoing'
      else 'incoming' end);
end;
$$;
revoke execute on function public.send_friend_request(uuid)
  from public, anon;
grant execute on function public.send_friend_request(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 7. 回應邀請：只有被邀請的人能接受／拒絕（送出者
--    不能自己接受自己的邀請）。接受→accepted；
--    拒絕→刪除紀錄，之後可重新邀請。
-- ------------------------------------------------------------
create or replace function public.respond_friend_request(
  p_from_uid uuid, p_accept boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_from char(1);
  v_a char(1);
  v_b char(1);
  r public.friendships%rowtype;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_from_uid is null or p_accept is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter into v_from from public.members
   where auth_uid = p_from_uid and approved;
  if v_from is null or v_from = v_me then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_a := least(v_me, v_from);
  v_b := greatest(v_me, v_from);

  select * into r from public.friendships
   where letter_a = v_a and letter_b = v_b
   for update;
  if not found or r.state <> 'pending'
     or r.requested_by <> v_from then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  if p_accept then
    update public.friendships
       set state = 'accepted', updated_at = now()
     where letter_a = v_a and letter_b = v_b;
    return jsonb_build_object('ok', true, 'state', 'accepted');
  end if;
  delete from public.friendships
   where letter_a = v_a and letter_b = v_b;
  return jsonb_build_object('ok', true, 'state', 'rejected');
end;
$$;
revoke execute on function public.respond_friend_request(uuid, boolean)
  from public, anon;
grant execute on function public.respond_friend_request(uuid, boolean)
  to authenticated;

-- ------------------------------------------------------------
-- 8. 解除好友／取消邀請：刪掉這一對的關係紀錄。
--    accepted＝解除好友（任一方可），pending＝取消
--    我送出的邀請或拒絕對方的邀請。回 removed 表示
--    本來有沒有紀錄。解除後對方離線房立刻不能新進
--    （已在房內者依殘餘邊界留下到離開為止）。
-- ------------------------------------------------------------
create or replace function public.remove_friend(p_target_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_target char(1);
  v_count int;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_target_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter into v_target from public.members
   where auth_uid = p_target_uid and approved;
  if v_target is null or v_target = v_me then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  delete from public.friendships
   where letter_a = least(v_me, v_target)
     and letter_b = greatest(v_me, v_target);
  get diagnostics v_count = row_count;
  return jsonb_build_object(
    'ok', true, 'removed', v_count > 0);
end;
$$;
revoke execute on function public.remove_friend(uuid)
  from public, anon;
grant execute on function public.remove_friend(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 9. 好友名單：friends（已接受）／incoming（待我處理）
--    ／outgoing（我送出待接受）。只回 uid、暱稱、造型、
--    狀態、上鎖、epoch、owner_online（心跳提示），
--    不回身分證英文與數字，也不回上鎖狀態與 epoch
--    （上鎖只給房主自己看，點參觀才由 enter_room_visit
--    告知；epoch 進房時才給）。在線／離線以前端 presence
--    為準，owner_online 只是後端心跳的輔助。
-- ------------------------------------------------------------
create or replace function public.get_friends()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_friends jsonb;
  v_incoming jsonb;
  v_outgoing jsonb;
begin
  v_me := public.my_member_letter();
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  select
    coalesce(jsonb_agg(person order by nickname)
      filter (where state = 'accepted'), '[]'::jsonb),
    coalesce(jsonb_agg(person order by nickname)
      filter (where state = 'pending' and requested_by <> v_me),
      '[]'::jsonb),
    coalesce(jsonb_agg(person order by nickname)
      filter (where state = 'pending' and requested_by = v_me),
      '[]'::jsonb)
  into v_friends, v_incoming, v_outgoing
  from (
    select f.state, f.requested_by, m.nickname,
      jsonb_build_object(
        'uid', m.auth_uid,
        'nickname', m.nickname,
        'avatar', m.avatar,
        'status', m.status,
        'owner_online', m.last_seen_at is not null
          and m.last_seen_at > now() - interval '90 seconds'
      ) as person
      from public.friendships f
      join public.members m
        on m.letter = case when f.letter_a = v_me
                           then f.letter_b else f.letter_a end
       and m.approved
     where f.letter_a = v_me or f.letter_b = v_me
  ) s;

  return jsonb_build_object(
    'ok', true,
    'friends', v_friends,
    'incoming', v_incoming,
    'outgoing', v_outgoing);
end;
$$;
revoke execute on function public.get_friends()
  from public, anon;
grant execute on function public.get_friends()
  to authenticated;

-- ------------------------------------------------------------
-- 10. 在線心跳：前端每 30 秒呼叫（p_online=true），
--     關分頁／登出盡力送 p_online=false 立刻標離線。
--     正在參觀別人房時帶 p_visit_owner_uid，續期自己
--     的 admitted 登記（上鎖留人 10 分鐘窗不中斷）。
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
  v_owner char(1);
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
  if p_visit_owner_uid is not null then
    select letter into v_owner from public.members
     where auth_uid = p_visit_owner_uid and approved;
    if v_owner is not null and v_owner <> v_me then
      update public.room_guests
         set updated_at = now()
       where owner_letter = v_owner
         and guest_letter = v_me
         and state = 'admitted';
    end if;
  end if;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.touch_presence(boolean, uuid)
  from public, anon;
grant execute on function public.touch_presence(boolean, uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 11. 進房登記：前端點參觀先呼叫這支。後端依
--     room_access_state 定案能不能進（離線非好友、
--     上鎖新訪客、被請離都擋），能進就登記 admitted
--     （之後房主上鎖我留下、刷新留在原房間；主動
--     離開由 leave_room_visit 移除）。回傳同
--     get_room_locked。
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
  v_allowed := v_access in ('owner', 'admitted', 'friend', 'open');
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
    'is_friend', public.are_friends(v_owner, v_me),
    'owner_online', v_last_seen is not null
      and v_last_seen > now() - interval '90 seconds');
end;
$$;
revoke execute on function public.enter_room_visit(uuid)
  from public, anon;
grant execute on function public.enter_room_visit(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 12. 留言簿權限同步（留言簿表存在才更新函數，沒跑
--     guestbook.sql 不會被誤啟用）：與進房同一判定——
--     好友在離線未上鎖房可讀寫留言；非好友離線、
--     上鎖新訪客（含好友）、被請離者都擋下。
--     err：locked 上鎖／被請離、offline 房主離線非好友。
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
--      and proname in ('send_friend_request',
--        'respond_friend_request', 'remove_friend',
--        'get_friends', 'touch_presence', 'enter_room_visit',
--        'room_access_state');
--   應該回 7 列。
-- 之後實測：A 在線名單對 B 按加好友，B 收到邀請提示，
-- 接受後兩人好友名單互見；B 未上鎖下線，A 在好友名單
-- 按參觀房間進 B 房、在留言簿留言，B 上線回房看得到；
-- 非好友 C 在 B 離線時進不了 B 房；B 上鎖下線，
-- A（好友）也進不去，解鎖後才可以。
-- ------------------------------------------------------------
select proname from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('send_friend_request',
     'respond_friend_request', 'remove_friend',
     'get_friends', 'touch_presence', 'enter_room_visit',
     'room_access_state')
 order by proname;
