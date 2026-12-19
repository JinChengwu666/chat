-- ============================================================
-- ⚠️ 已被 placement-hall.sql 取代（大廳全員擺放）：請改貼那份，
--    這份只留作舊版備份，不要再貼。
-- 大廳聊天室：家具擺放雲端保存＋即時同步（免費方案即可）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       把這整份貼上 → 按 Run。只需執行一次，
--       重複執行也安全（不會刪掉既有擺放）。
--
-- 一列一份擺設，只存家具座標與方向這種小資料
-- （一個人一份不到 1KB，26 人＋大廳全部幾十 KB）：
--   room_key = 'hall'          大廳共用擺設（所有人同一份）
--   room_key = 'room:<uid>'    個人房擺設（綁身分證的 uid）
-- 不存身分證英文，其他人讀到的只有 uid 與座標。
--
-- 權限：
--   * 已核准會員可以讀全部（大廳共用＋之後參觀別人個人房）。
--   * 只能寫自己個人房那一列（owner_uid 必須是登入者本人）。
--   * 大廳那列前端任何人都寫不進去（共用擺設不開放個人改，
--     避免 26 人互相覆蓋）；要改大廳共用擺設由管理員在
--     SQL Editor 手動 upsert 'hall' 那列，別人重新整理即看到。
-- 按「確定」保存後前端會經私有即時頻道廣播更新，
-- 其他人不用重新整理就即時看到同一份。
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

-- 寫：只能新增／更新自己個人房那列，大廳列寫不進去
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
--   select room_key, scope, updated_at
--     from public.room_placements;
-- 一開始是空的也正常：大廳用預設擺設，有人進個人房按
-- 「確定」保存後就會出現他那列（room:<uid>），
-- 其他人即時收到廣播、之後參觀也讀同一份。
--
-- 管理員改大廳共用擺設（範例，座標照家具 id 填）：
--   insert into public.room_placements
--     (room_key, scope, owner_uid, placement)
--   values ('hall', 'hall', null,
--     '{"sofa-main":{"x":2.8,"z":-7.7,"rot":2},
--       "coffee-main":{"x":2.8,"z":-6.0,"rot":0},
--       "armchair-pair-a":{"x":3.5,"z":2.4,"rot":0},
--       "armchair-pair-b":{"x":6.7,"z":2.4,"rot":2}}'::jsonb)
--   on conflict (room_key) do update
--     set placement = excluded.placement;
-- ============================================================
