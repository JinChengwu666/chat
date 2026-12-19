-- ============================================================
-- 大廳聊天室：大廳全員擺放＋個人房雲端保存（免費方案即可）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       把這整份貼上 → 按 Run。只需執行一次，
--       重複執行也安全（不會刪掉既有擺放）。
--
-- 這份取代 placement-cloud.sql（舊版只開放自己個人房、
-- 大廳只能看）。已經跑過舊版的，再跑這份就好；
-- 沒跑過舊版的，只跑這份也完整。
--
-- 一列一份擺設，只存家具座標與方向這種小資料
-- （一個人一份不到 1KB，26 人＋大廳全部幾十 KB）：
--   room_key = 'hall'          大廳共用擺設（所有人同一份）
--   room_key = 'room:<uid>'    個人房擺設（綁身分證的 uid）
-- 不存身分證英文，其他人讀到的只有 uid 與座標。
--
-- 權限：
--   * 已核准會員可以讀全部（大廳共用＋參觀看房主那份）。
--   * 大廳那列：已核准會員每個人都可以寫（大家共用同一份，
--     誰按「確定」就以誰的為準，即時廣播給所有人）。
--   * 個人房那列：只能寫自己那一列（owner_uid 必須是
--     登入者本人），參觀的人動不了主人的家具。
--   * 前端刪不掉任何一列（沒有 delete 政策）。
-- 拖曳／轉向過程的即時顯示走私有即時頻道廣播，
-- 不寫資料庫；按「確定」才寫入這一列。
-- 前提：security-upgrade.sql 已跑過（is_approved_member 存在）。
-- ============================================================

create table if not exists public.room_placements (
  room_key   text primary key
             check (room_key = 'hall'
                    or room_key ~ '^room:[0-9a-f-]{36}$'),
  scope      text not null check (scope in ('hall', 'room')),
  owner_uid  uuid,   -- 個人房房主（大廳為 null）；不存身分證英文
  placement  jsonb not null default '{}'::jsonb
             check (jsonb_typeof(placement) = 'object'
                    and pg_column_size(placement) <= 4000),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  check ((scope = 'hall' and room_key = 'hall' and owner_uid is null)
      or (scope = 'room' and owner_uid is not null
          and room_key = 'room:' || owner_uid::text))
);

alter table public.room_placements enable row level security;
revoke all on table public.room_placements from anon;
grant select, insert, update
  on table public.room_placements to authenticated;

-- 讀：已核准會員全可讀（大廳同一份、參觀看房主那份）
drop policy if exists "approved members can read placements"
  on public.room_placements;
create policy "approved members can read placements"
  on public.room_placements for select to authenticated
  using (public.is_approved_member());

-- 大廳寫：已核准會員每個人都可以新增／更新大廳那列
-- （updated_by 必須是本人，留紀錄是誰最後擺的）
drop policy if exists "members can insert hall placement"
  on public.room_placements;
create policy "members can insert hall placement"
  on public.room_placements for insert to authenticated
  with check (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
    and owner_uid is null
    and updated_by = auth.uid()
  );

drop policy if exists "members can update hall placement"
  on public.room_placements;
create policy "members can update hall placement"
  on public.room_placements for update to authenticated
  using (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
  )
  with check (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
    and owner_uid is null
    and updated_by = auth.uid()
  );

-- 個人房寫：只能新增／更新自己那一列
drop policy if exists "members can insert own room placement"
  on public.room_placements;
create policy "members can insert own room placement"
  on public.room_placements for insert to authenticated
  with check (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
    and room_key = 'room:' || auth.uid()::text
    and (updated_by is null or updated_by = auth.uid())
  );

drop policy if exists "members can update own room placement"
  on public.room_placements;
create policy "members can update own room placement"
  on public.room_placements for update to authenticated
  using (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
  )
  with check (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
    and room_key = 'room:' || auth.uid()::text
    and (updated_by is null or updated_by = auth.uid())
  );
-- 沒有 delete 政策：前端刪不掉任何人的擺放。

-- updated_at 由後端蓋章（前端用它擋舊訊息蓋新擺放）
create or replace function public.touch_room_placement()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists room_placements_touch
  on public.room_placements;
create trigger room_placements_touch
  before insert or update on public.room_placements
  for each row execute function public.touch_room_placement();

-- ============================================================
-- 跑完後自我檢查（可選，在 SQL Editor 跑）：
--   select policyname, cmd from pg_policies
--     where tablename = 'room_placements';
--   （應看到 read 1 條＋hall insert/update＋own room
--     insert/update 共 5 條；少了 hall 那兩條代表這份
--     沒跑完，大廳按確定會被擋、前端提示 42501，
--     把這整份再 Run 一次即可，不會刪既有擺放。）
--   select room_key, scope, updated_at
--     from public.room_placements;
-- 一開始是空的也正常：大廳用預設擺設，有人在大廳或
-- 個人房按「確定」保存後就會出現對應那一列，
-- 其他人即時收到廣播、不用重新整理就看到同一份。
-- ============================================================
