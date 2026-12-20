-- ============================================================
-- 聊聊基地：盆栽果樹經濟（s139）
--
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員、聊天、
--       金幣、背包、造型、NPC 紀錄、既有盆栽進度與機會。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、wallet_ledger 帳本）與 assets/shop.sql
--    （members.owned_slimes），再跑這份，最後推送 s139
--    前端。先推前端也沒關係：盆栽照常顯示，但澆水只提示
--    「盆栽後端尚未啟用」，不扣機會、不發金幣；補跑這份
--    SQL 後立刻變真互動，不必再推一次前端。
--
-- 規則（前端 assets/app-tree.js 同一套）：
-- 1. 每位會員個人房一盆盆栽，預設種子。五階段：
--    種子→幼苗→幼樹→大樹→果樹，每澆兩次進一階。
-- 2. 果樹每次澆水獨立 20% 落果：枯萎回種子，金幣給
--    「澆水的人」（不是樹主人），權重表（合計 110）：
--    1金幣25／3金幣20／7金幣15／9金幣15／13金幣13／
--    16金幣12／21金幣10，後端擲骰入帳並寫帳本。
-- 3. 每人可澆自己或別人的樹。澆水機會上限累積 5 次，
--    每 10 分鐘累積 1 次，離線也累積：後端以錨點時間
--    結算（查詢／澆水時計算），前端計時改不了。
-- 4. 防作弊：身分只認通行證 auth.uid()；機會扣除、階段
--    推進、落果擲骰、獎勵入帳同一交易完成。後端無法
--    證明玩家物理站在該房（presence 是前端即時系統），
--    但沒機會、偽造次數都拿不到獎勵。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 樹狀態與澆水機會（前端角色完全碰不到表本身）
-- ------------------------------------------------------------
create table if not exists public.member_trees (
  letter      char(1) primary key
              check (letter ~ '^[A-Z]$'),
  stage       int not null default 1 check (stage between 1 and 5),
  water_count int not null default 0 check (water_count between 0 and 1),
  updated_at  timestamptz not null default now()
);
alter table public.member_trees enable row level security;
revoke all on table public.member_trees from anon, authenticated;
grant select, insert, update on table public.member_trees
  to service_role;

create table if not exists public.member_water (
  letter     char(1) primary key check (letter ~ '^[A-Z]$'),
  chances    int not null default 5 check (chances between 0 and 5),
  anchor_at  timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_water enable row level security;
revoke all on table public.member_water from anon, authenticated;
grant select, insert, update on table public.member_water
  to service_role;

-- 帳本 kind 放行落果獎勵（保留既有種類；shop.sql／
-- item-use.sql／redeem-codes.sql／npc.sql 重跑清單已同步）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- 2. 機會結算（內部）：每滿 10 分鐘 +1、上限 5、離線也算。
--    滿格錨點歸到現在（花掉後重新計時）；未滿餘數保留。
--    回傳結算後 chances 與下次累積秒數（滿格 null）。
-- ------------------------------------------------------------
create or replace function public.tree_settle_water(
  p_letter char(1))
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.member_water%rowtype;
  v_gained int;
  v_next int;
begin
  insert into public.member_water (letter) values (p_letter)
  on conflict (letter) do nothing;
  select * into w from public.member_water
   where letter = p_letter for update;

  if w.chances >= 5 then
    update public.member_water
       set anchor_at = now(), updated_at = now()
     where letter = p_letter returning * into w;
    return jsonb_build_object('chances', 5, 'next_in_sec', null);
  end if;

  v_gained := floor(extract(epoch from (now() - w.anchor_at))
                    / 600)::int;
  if v_gained < 0 then v_gained := 0; end if;
  v_next := least(5, w.chances + v_gained);

  if v_next >= 5 then
    update public.member_water
       set chances = 5, anchor_at = now(), updated_at = now()
     where letter = p_letter returning * into w;
    return jsonb_build_object('chances', 5, 'next_in_sec', null);
  end if;

  update public.member_water
     set chances = v_next,
         anchor_at = w.anchor_at
           + v_gained * interval '10 minutes',
         updated_at = now()
   where letter = p_letter returning * into w;

  return jsonb_build_object(
    'chances', w.chances,
    'next_in_sec', greatest(0, ceil(extract(epoch from
      (w.anchor_at + interval '10 minutes' - now())))::int));
end;
$$;
revoke execute on function public.tree_settle_water(char)
  from public, anon, authenticated;
grant execute on function public.tree_settle_water(char)
  to service_role;

-- ------------------------------------------------------------
-- 3. get_my_water：查自己澆水機會（先結算累積）
-- ------------------------------------------------------------
create or replace function public.get_my_water()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_settled jsonb;
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  v_settled := public.tree_settle_water(v_letter);
  return jsonb_build_object('ok', true,
    'chances', (v_settled->>'chances')::int,
    'next_in_sec', (v_settled->>'next_in_sec')::int);
end;
$$;

-- ------------------------------------------------------------
-- 4. get_tree_state：查某間個人房的盆栽階段（進房載入）
-- ------------------------------------------------------------
create or replace function public.get_tree_state(
  p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
  t public.member_trees%rowtype;
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  insert into public.member_trees (letter) values (v_owner)
  on conflict (letter) do nothing;
  select * into t from public.member_trees where letter = v_owner;
  return jsonb_build_object('ok', true,
    'stage', t.stage, 'water_count', t.water_count);
end;
$$;

-- ------------------------------------------------------------
-- 5. water_tree：澆水（自己或別人的樹），單一交易定案。
--    扣機會→推進階段／果樹 20% 落果→獎勵入帳給澆水者。
--    error：no_chances 機會用完／invalid 房主不存在／
--    not_approved 未登入。
-- ------------------------------------------------------------
create or replace function public.water_tree(
  p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_owner char(1);
  t public.member_trees%rowtype;
  v_settled jsonb;
  v_chances int;
  v_stage int;
  v_count int;
  v_fruited boolean := false;
  v_stage_changed boolean := false;
  v_reward int := 0;
  v_roll double precision;
begin
  -- 鎖澆水者會員列：連點／兩台裝置同時澆，只扣一次機會
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'invalid',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  v_settled := public.tree_settle_water(r.letter);
  v_chances := (v_settled->>'chances')::int;
  if v_chances <= 0 then
    return jsonb_build_object('ok', false, 'error', 'no_chances',
      'chances', 0,
      'next_in_sec', (v_settled->>'next_in_sec')::int,
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  -- 扣 1 次機會；原本滿格時錨點從現在起算（結算已歸錨）
  update public.member_water
     set chances = chances - 1, updated_at = now()
   where letter = r.letter;

  -- 鎖該棵樹：多人同時澆同一棵，依序推進不跳階
  insert into public.member_trees (letter) values (v_owner)
  on conflict (letter) do nothing;
  select * into t from public.member_trees
   where letter = v_owner for update;
  v_stage := t.stage;
  v_count := t.water_count;

  if v_stage = 5 then
    if random() < 0.20 then
      v_fruited := true;
      v_stage := 1;
      v_count := 0;
      v_stage_changed := true;
      -- 落果金幣權重（合計 110）：1:25 3:20 7:15 9:15
      -- 13:13 16:12 21:10
      v_roll := random() * 110;
      v_reward := case
        when v_roll < 25 then 1
        when v_roll < 45 then 3
        when v_roll < 60 then 7
        when v_roll < 75 then 9
        when v_roll < 88 then 13
        when v_roll < 100 then 16
        else 21 end;
    end if;
  else
    v_count := v_count + 1;
    if v_count >= 2 then
      v_stage := v_stage + 1;
      v_count := 0;
      v_stage_changed := true;
    end if;
  end if;

  update public.member_trees
     set stage = v_stage, water_count = v_count,
         updated_at = now()
   where letter = v_owner;

  if v_fruited then
    update public.members
       set coins = least(coins + v_reward, 999999999)
     where letter = r.letter
     returning * into r;
    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'tree_fruit', v_reward, r.coins,
            null, null,
            '盆栽落果：獲得金幣 ×' || v_reward
            || case when v_owner = r.letter
                    then '（自己的樹）' else '（別人的樹）' end);
  end if;

  v_settled := public.tree_settle_water(r.letter);
  return jsonb_build_object(
    'ok', true,
    'stage', v_stage, 'water_count', v_count,
    'stage_changed', v_stage_changed,
    'fruited', v_fruited, 'reward_coins', v_reward,
    'chances', (v_settled->>'chances')::int,
    'next_in_sec', (v_settled->>'next_in_sec')::int,
    'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes);
end;
$$;

revoke execute on function public.get_my_water()
  from public, anon;
revoke execute on function public.get_tree_state(uuid)
  from public, anon;
revoke execute on function public.water_tree(uuid)
  from public, anon;
grant execute on function public.get_my_water()
  to authenticated;
grant execute on function public.get_tree_state(uuid)
  to authenticated;
grant execute on function public.water_tree(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   看各人樹階段： select * from public.member_trees;
--   看澆水機會：   select * from public.member_water;
--   看落果帳本：   select * from public.wallet_ledger
--                    where kind = 'tree_fruit'
--                    order by created_at desc;
-- ------------------------------------------------------------
