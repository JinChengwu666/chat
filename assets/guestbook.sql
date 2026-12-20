-- ============================================================
-- 聊聊基地：單人房留言簿（s147，s151 同步好友離線留言）
--
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員、聊天、
--       金幣、背包、造型、既有留言。
--
-- ⚠️ 需要使用者親手跑這份 SQL，留言簿才會啟用（留言
--    永存資料庫）。跑之前前端點書只提示「留言簿尚未
--    啟用」，不假裝留言成功；補跑這份後立刻可用，
--    不必再推一次前端。
--
-- 規則（前端 assets/app-guestbook.js 同一套）：
-- 1. 每位會員個人房一本留言簿（桌上的書），房主與
--    參觀的人都能留言，最新一則呈現在最上面。
-- 2. 每則留言時間以資料庫 created_at 為準（系統時間），
--    前端顯示「2026/12/21  02:20」（台北時間）。
-- 3. 上鎖房只有房主與上鎖前已在房內的 admitted 訪客
--    能讀寫留言簿（s150 上鎖留人，好友也不能新進）；
--    被房主請離（kicked）的人擋到解鎖為止；未上鎖房
--    房主在線開放參觀留言、房主離線只有好友能進來
--    留言（s151，見 friends.sql room_access_state）。
--    身分只認通行證 auth.uid()，
--    留言者暱稱以 members 為準，不信前端送的名字。
-- 4. 留言上限 200 字、空留言擋下、同一人連續留言
--    至少間隔 5 秒（後端防刷，前端冷卻只是提示）。
-- 5. 刪除：房主可刪自己房任一則，留言者可刪自己
--    寫的；後端再驗一次，別人刪不掉。
-- 6. 留言永存不自動清理；讀取先載最新 100 則，
--    往下捲再載更舊的（p_before_id 分頁）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 留言表（前端角色完全碰不到表本身，只能走 RPC）
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false;

-- s150 房內訪客名單（與 room-kick.sql 同一定義，先跑
-- 本檔也建好表，留言簿權限函數才不會找不到表）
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


create table if not exists public.room_guestbook (
  id            bigint generated always as identity primary key,
  owner_letter  char(1) not null check (owner_letter ~ '^[A-Z]$'),
  author_letter char(1) not null check (author_letter ~ '^[A-Z]$'),
  body          text not null
                check (char_length(btrim(body)) between 1 and 200),
  created_at    timestamptz not null default now()
);
create index if not exists room_guestbook_owner_idx
  on public.room_guestbook (owner_letter, created_at desc, id desc);
create index if not exists room_guestbook_author_idx
  on public.room_guestbook (author_letter, created_at desc);
alter table public.room_guestbook enable row level security;
revoke all on table public.room_guestbook from anon, authenticated;
grant select, insert, delete on table public.room_guestbook
  to service_role;

-- ------------------------------------------------------------
-- 2. 內部：解析呼叫者與房主、驗上鎖權限。
--    回傳 err 非 null 時呼叫端直接回錯誤，不洩漏內容。
-- ------------------------------------------------------------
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
as $$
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
$$;
revoke execute on function public.guestbook_resolve(uuid)
  from public, anon, authenticated;
grant execute on function public.guestbook_resolve(uuid)
  to service_role;

-- ------------------------------------------------------------
-- 3. get_guestbook：讀某間房留言簿（最新在上）。
--    p_before_id 為 null 載最新一頁；往下捲傳目前最舊
--    一則 id 載更舊的。has_more 表示還有更舊留言。
-- ------------------------------------------------------------
create or replace function public.get_guestbook(
  p_owner_uid uuid,
  p_before_id bigint default null,
  p_limit int default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_limit int := least(100, greatest(1, coalesce(p_limit, 100)));
  v_entries jsonb;
  v_count int;
begin
  select * into r from public.guestbook_resolve(p_owner_uid);
  if r.err is not null then
    return jsonb_build_object('ok', false, 'error', r.err);
  end if;

  select coalesce(jsonb_agg(e order by e_created desc, e_id desc),
                  '[]'::jsonb), count(*)
    into v_entries, v_count
    from (
      select g.id as e_id, g.created_at as e_created,
             jsonb_build_object(
               'id', g.id,
               'author_nickname', a.nickname,
               'body', g.body,
               'created_at', g.created_at,
               'can_delete', r.me_letter = r.owner_letter
                             or r.me_letter = g.author_letter
             ) as e
        from public.room_guestbook g
        join public.members a on a.letter = g.author_letter
       where g.owner_letter = r.owner_letter
         and (p_before_id is null or g.id < p_before_id)
       order by g.created_at desc, g.id desc
       limit v_limit + 1
    ) s;

  -- 多抓一則判斷 has_more，呈現只給 v_limit 則
  if v_count > v_limit then
    v_entries := (
      select coalesce(jsonb_agg(e order by ord), '[]'::jsonb)
        from (
          select e, ord
            from jsonb_array_elements(v_entries)
              with ordinality as t(e, ord)
           limit v_limit
        ) t);
  end if;

  return jsonb_build_object(
    'ok', true,
    'owner_nickname', r.owner_nickname,
    'is_owner', r.me_letter = r.owner_letter,
    'entries', v_entries,
    'has_more', v_count > v_limit);
end;
$$;

-- ------------------------------------------------------------
-- 4. post_guestbook：留言（自己房或參觀的房）。
--    error：empty 空留言／too_long 超過 200 字／
--    too_fast 5 秒內連續留言／locked 房間上鎖／
--    invalid 房主不存在／not_approved 未登入。
-- ------------------------------------------------------------
create or replace function public.post_guestbook(
  p_owner_uid uuid,
  p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_body text := btrim(coalesce(p_body, ''));
  g public.room_guestbook%rowtype;
  v_nick text;
begin
  select * into r from public.guestbook_resolve(p_owner_uid);
  if r.err is not null then
    return jsonb_build_object('ok', false, 'error', r.err);
  end if;
  if char_length(v_body) < 1 then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if char_length(v_body) > 200 then
    return jsonb_build_object('ok', false, 'error', 'too_long');
  end if;

  -- 鎖留言者會員列：連點／兩台裝置同時送，防刷判定不漏
  perform 1 from public.members
   where letter = r.me_letter for update;
  if exists (
    select 1 from public.room_guestbook
     where author_letter = r.me_letter
       and created_at > now() - interval '5 seconds') then
    return jsonb_build_object('ok', false, 'error', 'too_fast');
  end if;

  insert into public.room_guestbook
    (owner_letter, author_letter, body)
  values (r.owner_letter, r.me_letter, v_body)
  returning * into g;

  select nickname into v_nick from public.members
   where letter = r.me_letter;
  return jsonb_build_object(
    'ok', true,
    'entry', jsonb_build_object(
      'id', g.id,
      'author_nickname', v_nick,
      'body', g.body,
      'created_at', g.created_at,
      'can_delete', true));
end;
$$;

-- ------------------------------------------------------------
-- 5. delete_guestbook：刪一則留言。
--    房主可刪自己房任一則；留言者可刪自己寫的。
--    讀寫權限同一條 room_access_state（s151）：
--    上鎖新訪客、被請離者、離線非好友一律擋。
-- ------------------------------------------------------------
create or replace function public.delete_guestbook(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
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
$$;

revoke execute on function public.get_guestbook(uuid, bigint, int)
  from public, anon;
revoke execute on function public.post_guestbook(uuid, text)
  from public, anon;
revoke execute on function public.delete_guestbook(bigint)
  from public, anon;
grant execute on function public.get_guestbook(uuid, bigint, int)
  to authenticated;
grant execute on function public.post_guestbook(uuid, text)
  to authenticated;
grant execute on function public.delete_guestbook(bigint)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   看全部留言： select * from public.room_guestbook
--                 order by created_at desc;
-- ------------------------------------------------------------
