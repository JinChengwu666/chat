-- ============================================================
-- 大廳聊天室：資安升級（第 1 段，共 2 段）
-- 用法：Supabase 專案左側「SQL Editor」→ 貼上整份 → 按 Run。
-- 可重複執行，不會刪掉既有會員或聊天紀錄。
--
-- 這一段是「加法」：只新增欄位、函數與已核准會員的權限，
-- 不拿掉舊的 anon 權限，所以跑完之後網站照常運作。
-- 接著照 README 步驟：關閉公開註冊 → 建立 Edge Function
-- 「member-auth」→ 用身分證登入測試成功 → 最後才跑
-- security-lock.sql 把 anon 權限拿掉、並在後台關閉
-- Realtime 的「Allow public access to channels」。
--
-- 升級後的安全邊界：
-- * 沒登入的人拿公開 publishable key：讀不到 messages、
--   不能發訊息、不能加入私有即時頻道冒充在線／廣播。
-- * 只有「已核准會員」（members.approved = true 且
--   auth_uid 綁定登入者）能讀寫聊天與加入頻道。
-- * Auth 帳號只能由 Edge Function 在驗證身分證
--   （申請時再加通關密語）之後建立；直接 signUp 的人
--   未核准，讀不到任何東西（後台還會關閉公開註冊）。
-- ============================================================

-- ------------------------------------------------------------
-- members：綁定 Supabase Auth 帳號 + 核准旗標
-- 既有會員 approved 先維持 false，下次用身分證登入時
-- Edge Function 驗證 4 個數字後自動綁定並核准。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists auth_uid uuid,
  add column if not exists approved boolean not null default false;

create unique index if not exists members_auth_uid_key
  on public.members (auth_uid) where auth_uid is not null;

-- Edge Function（service_role）需要讀寫綁定欄位
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- messages：記錄發話者的身分證英文，插入政策會核對
-- 「member_letter 必須等於登入者自己的英文」，防止冒名。
-- 舊紀錄 member_letter 為 null，不受影響。
-- ------------------------------------------------------------
alter table public.messages
  add column if not exists member_letter char(1)
    check (member_letter is null or member_letter ~ '^[A-Z]$');

grant select, insert on table public.messages to authenticated;

-- ------------------------------------------------------------
-- auth_guard：申請身分證時通關密語猜錯的計數／鎖定
-- （登入的 4 個數字已有 members.fail_count 鎖定；
--  這裡補上通關密語那一側，連續猜錯 10 次鎖 10 分鐘）
-- 只有 Edge Function（service_role）能碰這張表。
-- ------------------------------------------------------------
create table if not exists public.auth_guard (
  id           int primary key check (id = 1),
  fail_count   int not null default 0,
  locked_until timestamptz
);
insert into public.auth_guard (id) values (1)
  on conflict (id) do nothing;
alter table public.auth_guard enable row level security;
revoke all on table public.auth_guard from anon, authenticated;
grant select, insert, update on table public.auth_guard to service_role;

-- ------------------------------------------------------------
-- 輔助函數：目前登入者是不是已核准會員／他的英文
-- security definer 讀 members（members 本身不開放直接讀寫）。
-- ------------------------------------------------------------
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

revoke execute on function public.is_approved_member() from public, anon;
revoke execute on function public.my_member_letter() from public, anon;
grant execute on function public.is_approved_member()
  to authenticated, service_role;
grant execute on function public.my_member_letter()
  to authenticated, service_role;

-- ------------------------------------------------------------
-- update_my_member：登入後同步暱稱／造型／狀態
-- 身分由 auth.uid() 決定，不再需要把 4 個數字送上來，
-- 也改不了別人的資料。
-- ------------------------------------------------------------
create or replace function public.update_my_member(
  p_nickname text, p_avatar jsonb, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_letter char(1);
  v_nick text := btrim(coalesce(p_nickname, ''));
begin
  if char_length(v_nick) not between 1 and 12
     or p_status not in ('online','welcome','away',
                         'meeting','working','dnd')
     or p_avatar is null
     or jsonb_typeof(p_avatar) <> 'object'
     or pg_column_size(p_avatar) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  update public.members
     set nickname = v_nick,
         avatar = p_avatar - 'coins' - 'items',  -- 金幣／物品前端不能寫
         status = p_status
   where letter = v_letter;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.update_my_member(text, jsonb, text)
  from public, anon;
grant execute on function public.update_my_member(text, jsonb, text)
  to authenticated;

-- ------------------------------------------------------------
-- Edge Function 用 service_role 呼叫既有的登入／申請 RPC
-- （pin 雜湊驗證、失敗鎖定、通關密語驗證都沿用原本邏輯）
-- ------------------------------------------------------------
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.register_member(text, text, text, text)
  to service_role;
grant execute on function public.available_letters() to authenticated;

-- ------------------------------------------------------------
-- messages：已核准會員才能讀／新增
-- （舊 anon 政策在這一段先保留，security-lock.sql 才拿掉；
--  沒有 update/delete 政策，登入者也改不了別人的紀錄）
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- Realtime 私有頻道：只有已核准會員能加入 lobby-room
-- select = 能接收（presence／broadcast），
-- insert = 能送出（自己的 presence／broadcast）。
-- 注意：不要對 realtime.messages 下 enable RLS，
-- Supabase 已經開好了，下了會報錯中斷整份 SQL。
-- 另外還要在後台 Realtime → Settings 關閉
-- 「Allow public access to channels」，私有頻道才強制生效
-- （放在最後一步，見 README）。
-- ------------------------------------------------------------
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
-- get_my_member：記住我自動登入時，用通行證拿回自己的
-- 暱稱／造型／狀態（不回傳英文以外的身分資料，英文只給
-- 本人前端顯示在個人資料卡，不公開給其他人）。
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
    'server_time', extract(epoch from now()));
end;
$$;

revoke execute on function public.get_my_member()
  from public, anon;
grant execute on function public.get_my_member()
  to authenticated;

-- ------------------------------------------------------------
-- 英文不公開：即時推播 messages 時不帶 member_letter 欄位，
-- 其他人從即時訊息也拿不到發話者的英文（後端核對照常）。
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime drop table public.messages;
  end if;
  -- id（主鍵）必須在清單內：清單要涵蓋 replica identity，
  -- 否則 messages 不能 DELETE／UPDATE（42P10），
  -- messages-cleanup.sql 的自動清理會失敗。
  alter publication supabase_realtime add table public.messages
    (id, msg_id, client_id, name, text, kind, sticker, status,
     color, created_at);
end $$;

-- ============================================================
-- 跑完這一段後，照 README 做：
-- 1. Authentication → Sign In / Providers → User Signups：
--    「Allow new users to sign up」關閉並 Save
--    （Email provider 本身保持開啟，登入還要用）。
-- 2. Edge Functions 建立 member-auth（貼 assets/member-auth.ts），
--    並把該函數的 Verify JWT 關閉。
-- 3. 回網站用身分證登入／申請一張測試：能進大廳、能聊天、
--    看得到在線名單，代表通行證流程通了。
-- 4. 最後跑 security-lock.sql，再到 Realtime → Settings
--    關閉「Allow public access to channels」。
-- ============================================================
