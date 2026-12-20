-- ============================================================
-- 聊聊基地：NPC 史萊姆（s138）
-- No.21 怪盜姆德／No.22 乞丐老萊
--
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員、聊天、
--       金幣、背包、已買造型、既有 NPC 遇見／互動紀錄。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、clean_wallet_items、wallet_ledger 帳本）與
--    assets/shop.sql（members.owned_slimes），再跑這份，
--    最後推送 s138 前端。先推前端也沒關係：NPC 會照常
--    出現走動說話，但互動只提示「NPC 後端尚未啟用」，
--    不發獎、不扣款、不解鎖圖鑑；補跑這份 SQL 後立刻
--    變真互動，不必再推一次前端。
--
-- 規則（前端 assets/app-npc.js 同一套，台北時間為準）：
-- 1. 怪盜姆德：每個冬夜時段（四景輪換第 4 格）開始，
--    每間個人房以「時間種子＋房主 uid」擲 35%，中了在
--    該房出現 6 分鐘。房間上鎖也進得去（鎖只擋玩家
--    參觀，不擋怪盜）。右鍵「抓獲」每人每次出現限
--    一次，後端抽道歉禮物：
--      史萊姆召喚券 ×1 10%／金幣 ×3 15%／金幣 ×50 10%／
--      金幣 ×30 15%／金幣 ×20 20%／小型金幣罐 ×1 30%
--    背包滿／單格達上限時不算抓獲，清出空間可再抓。
-- 2. 乞丐老萊：每小時 :00／:30 以時間種子擲 50%，
--    中了在大廳出現 6 分鐘。右鍵「賭博」每人每次出現
--    限一次：80% 輸扣 10 金幣、20% 贏加 50 金幣；
--    金幣不足 10 不可賭、不扣款、不算已賭。
-- 3. 遇過才解鎖圖鑑：mark_npc_encounter 驗證出現窗口
--    與種子後記錄遇見；interact_npc 也會一併記錄。
-- 4. 防作弊邊界：身分只認通行證 auth.uid()；後端驗證
--    台北時間窗口、出現種子、房主存在、每人一次，
--    獎勵／扣款／入帳在同一交易完成並寫 wallet_ledger。
--    目前 presence 是前端即時系統，後端無法證明玩家
--    物理上站在該房／大廳；但不在正確窗口、該房／該
--    時段沒擲中、或已領過，都拿不到第二次。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 遇見與互動紀錄（前端角色完全碰不到表本身）
-- ------------------------------------------------------------
create table if not exists public.npc_encounters (
  letter          char(1) not null check (letter ~ '^[A-Z]$'),
  npc_id          text not null check (npc_id in ('mude', 'laolai')),
  first_event_key text not null,
  first_seen_at   timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  primary key (letter, npc_id)
);
alter table public.npc_encounters enable row level security;
revoke all on table public.npc_encounters from anon, authenticated;
grant select, insert, update on table public.npc_encounters
  to service_role;

create table if not exists public.npc_interactions (
  letter         char(1) not null check (letter ~ '^[A-Z]$'),
  npc_id         text not null check (npc_id in ('mude', 'laolai')),
  event_key      text not null,
  room_owner_uid uuid,
  result         jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  primary key (letter, npc_id, event_key)
);
create index if not exists npc_interactions_created_idx
  on public.npc_interactions (created_at desc);
alter table public.npc_interactions enable row level security;
revoke all on table public.npc_interactions from anon, authenticated;
grant select, insert on table public.npc_interactions
  to service_role;

-- 帳本 kind 放行 NPC 獎勵／賭博（保留既有種類；
-- shop.sql／item-use.sql／redeem-codes.sql 重跑清單
-- 已同步含這兩種，不會把 NPC 帳本擋掉）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- 2. 出現種子：FNV-1a 32-bit，與前端 npcHash32 完全相同
--    輸入全為 ASCII（npc id／時間戳／uuid／hall）。
-- ------------------------------------------------------------
create or replace function public.npc_hash32(p_text text)
returns bigint
language plpgsql
immutable
set search_path = public
as $$
declare
  v_h bigint := 2166136261;
  v_i int;
begin
  for v_i in 1..length(coalesce(p_text, '')) loop
    v_h := ((v_h # ascii(substr(p_text, v_i, 1))) * 16777619)
      & 4294967295;
  end loop;
  return v_h;
end;
$$;

revoke execute on function public.npc_hash32(text)
  from public, anon, authenticated;
grant execute on function public.npc_hash32(text)
  to service_role;

-- ------------------------------------------------------------
-- 3. 事件驗證：台北時間窗口＋event_key＋出現種子＋房主存在
--    回傳 null＝通過；否則回傳錯誤碼給前端顯示。
--    姆德不查 room_locked：上鎖房間他照樣進得去。
-- ------------------------------------------------------------
create or replace function public.npc_event_error(
  p_npc_id text, p_event_key text, p_room_owner_uid uuid)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_now timestamp := now() at time zone 'Asia/Taipei';
  v_start timestamp;
  v_slot int;
  v_expected text;
  v_chance int;
begin
  if p_npc_id = 'mude' then
    if p_room_owner_uid is null then
      return 'invalid';
    end if;
    if not exists (select 1 from public.members
                    where auth_uid = p_room_owner_uid
                      and approved) then
      return 'invalid';
    end if;
    v_slot := floor((extract(hour from v_now) * 60
      + extract(minute from v_now)) / 10)::int % 4;
    if v_slot <> 3 then
      return 'not_active';
    end if;
    v_start := date_trunc('hour', v_now)
      + floor(extract(minute from v_now) / 10)::int
        * interval '10 minutes';
    v_chance := 35;
    v_expected := 'mude:'
      || to_char(v_start, 'YYYYMMDD-HH24MI')
      || ':' || p_room_owner_uid::text;
  elsif p_npc_id = 'laolai' then
    if p_room_owner_uid is not null then
      return 'invalid';
    end if;
    v_start := date_trunc('hour', v_now)
      + case when extract(minute from v_now) < 30
             then interval '0 minutes'
             else interval '30 minutes' end;
    v_chance := 50;
    v_expected := 'laolai:'
      || to_char(v_start, 'YYYYMMDD-HH24MI') || ':hall';
  else
    return 'invalid';
  end if;

  if v_now < v_start or v_now >= v_start + interval '6 minutes' then
    return 'not_active';
  end if;
  if coalesce(p_event_key, '') <> v_expected then
    return 'not_active';
  end if;
  if (public.npc_hash32(v_expected) % 10000) >= v_chance * 100 then
    return 'not_appearing';
  end if;
  return null;
end;
$$;

revoke execute on function public.npc_event_error(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.npc_event_error(text, text, uuid)
  to service_role;

-- ------------------------------------------------------------
-- 4. get_my_npc_encounters：圖鑑解鎖清單＋最近互動
--    recent_interactions 讓重新整理後也知道本次出現
--    已抓／已賭（姆德不再對該玩家出現）。
-- ------------------------------------------------------------
create or replace function public.get_my_npc_encounters()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_letter char(1);
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  return jsonb_build_object(
    'ok', true,
    'encounters', coalesce((
      select jsonb_agg(npc_id order by npc_id)
        from public.npc_encounters where letter = v_letter),
      '[]'::jsonb),
    'recent_interactions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'npc_id', npc_id, 'event_key', event_key)
             order by created_at desc)
        from public.npc_interactions
       where letter = v_letter
         and created_at > now() - interval '15 minutes'),
      '[]'::jsonb));
end;
$$;

-- ------------------------------------------------------------
-- 5. mark_npc_encounter：看見 NPC 就記錄遇見（解鎖圖鑑）
-- ------------------------------------------------------------
create or replace function public.mark_npc_encounter(
  p_npc_id text, p_event_key text, p_room_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_err text;
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  v_err := public.npc_event_error(
    p_npc_id, p_event_key, p_room_owner_uid);
  if v_err is not null then
    return jsonb_build_object('ok', false, 'error', v_err);
  end if;

  insert into public.npc_encounters
    (letter, npc_id, first_event_key)
  values (v_letter, p_npc_id, p_event_key)
  on conflict (letter, npc_id) do update
    set last_seen_at = now();

  return jsonb_build_object(
    'ok', true,
    'encounters', coalesce((
      select jsonb_agg(npc_id order by npc_id)
        from public.npc_encounters where letter = v_letter),
      '[]'::jsonb));
end;
$$;

-- ------------------------------------------------------------
-- 6. interact_npc：抓獲姆德／跟老萊賭博，單一交易定案
--    回傳 {ok, coins, items, owned_slimes, encounters,
--          result} 或 {ok:false, error, ...}。
--    error：already_done 本次已互動／insufficient 金幣不足／
--    backpack_full 背包滿／overflow 單格上限／
--    not_active 不在窗口／not_appearing 本次沒擲中／
--    invalid 參數不對／not_approved 未登入。
-- ------------------------------------------------------------
create or replace function public.interact_npc(
  p_npc_id text, p_event_key text, p_room_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_err text;
  v_roll double precision;
  v_result jsonb;
  v_items jsonb;
  e jsonb;
  v_found boolean := false;
  v_item_id text;
  v_item_name text;
  v_item_icon text;
  v_coin_delta bigint := 0;
  v_won boolean;
begin
  -- 鎖會員列：連點／兩台裝置同時互動，只成功一次
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  v_err := public.npc_event_error(
    p_npc_id, p_event_key, p_room_owner_uid);
  if v_err is not null then
    return jsonb_build_object(
      'ok', false, 'error', v_err,
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  -- 看見並互動成功驗證窗口：先記遇見（之後失敗如背包滿、
  -- 金幣不足，圖鑑仍已解鎖，因為真的遇過了）
  insert into public.npc_encounters
    (letter, npc_id, first_event_key)
  values (r.letter, p_npc_id, p_event_key)
  on conflict (letter, npc_id) do update
    set last_seen_at = now();

  if exists (select 1 from public.npc_interactions
              where letter = r.letter
                and npc_id = p_npc_id
                and event_key = p_event_key) then
    return jsonb_build_object(
      'ok', false, 'error', 'already_done',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes,
      'encounters', coalesce((
        select jsonb_agg(npc_id order by npc_id)
          from public.npc_encounters where letter = r.letter),
        '[]'::jsonb));
  end if;

  if p_npc_id = 'mude' then
    -- 道歉禮物機率表（總和 100%）
    v_roll := random() * 100;
    if v_roll < 10 then
      v_item_id := 'summon-ticket';
      v_item_name := '史萊姆召喚券';
      v_item_icon := '🎟️';
    elsif v_roll < 25 then
      v_coin_delta := 3;
    elsif v_roll < 35 then
      v_coin_delta := 50;
    elsif v_roll < 50 then
      v_coin_delta := 30;
    elsif v_roll < 70 then
      v_coin_delta := 20;
    else
      v_item_id := 'coin-jar-small';
      v_item_name := '小型金幣罐';
      v_item_icon := '🏺';
    end if;

    v_items := r.items;
    if v_item_id is not null then
      v_items := '[]'::jsonb;
      for e in select value from jsonb_array_elements(r.items) loop
        if e->>'id' = v_item_id and not v_found then
          v_found := true;
          if coalesce((e->>'qty')::int, 0) >= 9999 then
            return jsonb_build_object(
              'ok', false, 'error', 'overflow',
              'coins', r.coins, 'items', r.items,
              'owned_slimes', r.owned_slimes);
          end if;
          v_items := v_items || jsonb_build_array(jsonb_set(
            e, '{qty}',
            to_jsonb(coalesce((e->>'qty')::int, 0) + 1)));
        else
          v_items := v_items || jsonb_build_array(e);
        end if;
      end loop;
      if not v_found then
        if jsonb_array_length(r.items) >= 30 then
          return jsonb_build_object(
            'ok', false, 'error', 'backpack_full',
            'coins', r.coins, 'items', r.items,
            'owned_slimes', r.owned_slimes);
        end if;
        v_items := v_items || jsonb_build_array(
          jsonb_build_object(
            'id', v_item_id, 'name', v_item_name,
            'icon', v_item_icon, 'qty', 1));
      end if;
      v_items := public.clean_wallet_items(v_items);
      v_result := jsonb_build_object(
        'type', 'item', 'item_id', v_item_id,
        'name', v_item_name, 'icon', v_item_icon, 'qty', 1);
    else
      v_result := jsonb_build_object(
        'type', 'coins', 'coins', v_coin_delta);
    end if;

    update public.members
       set coins = least(coins + v_coin_delta, 999999999),
           items = v_items
     where letter = r.letter
     returning * into r;

    insert into public.npc_interactions
      (letter, npc_id, event_key, room_owner_uid, result)
    values (r.letter, p_npc_id, p_event_key,
            p_room_owner_uid, v_result);

    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'npc_reward', v_coin_delta, r.coins,
            v_item_id,
            case when v_item_id is null then null else 1 end,
            '抓獲怪盜姆德道歉禮物：'
              || coalesce(v_item_name,
                          '金幣 ×' || v_coin_delta));

  else
    -- 乞丐老萊賭博：金幣不足不算已賭
    if r.coins < 10 then
      return jsonb_build_object(
        'ok', false, 'error', 'insufficient',
        'coins', r.coins, 'items', r.items,
        'owned_slimes', r.owned_slimes,
        'encounters', coalesce((
          select jsonb_agg(npc_id order by npc_id)
            from public.npc_encounters where letter = r.letter),
          '[]'::jsonb));
    end if;

    v_won := random() < 0.20;
    v_coin_delta := case when v_won then 50 else -10 end;
    v_result := jsonb_build_object(
      'type', 'gamble', 'won', v_won,
      'coin_delta', v_coin_delta);

    update public.members
       set coins = least(coins + v_coin_delta, 999999999)
     where letter = r.letter
     returning * into r;

    insert into public.npc_interactions
      (letter, npc_id, event_key, room_owner_uid, result)
    values (r.letter, p_npc_id, p_event_key,
            null, v_result);

    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'npc_gamble', v_coin_delta, r.coins,
            null, null,
            case when v_won
                 then '跟乞丐老萊賭博：贏得 50 金幣'
                 else '跟乞丐老萊賭博：輸掉 10 金幣' end);
  end if;

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes,
    'encounters', coalesce((
      select jsonb_agg(npc_id order by npc_id)
        from public.npc_encounters where letter = r.letter),
      '[]'::jsonb),
    'result', v_result);
end;
$$;

revoke execute on function public.get_my_npc_encounters()
  from public, anon;
revoke execute on function public.mark_npc_encounter(text, text, uuid)
  from public, anon;
revoke execute on function public.interact_npc(text, text, uuid)
  from public, anon;
grant execute on function public.get_my_npc_encounters()
  to authenticated;
grant execute on function public.mark_npc_encounter(text, text, uuid)
  to authenticated;
grant execute on function public.interact_npc(text, text, uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   看誰遇過誰： select * from public.npc_encounters
--                  order by last_seen_at desc;
--   看互動紀錄： select * from public.npc_interactions
--                  order by created_at desc limit 50;
--   看 NPC 帳本： select * from public.wallet_ledger
--                  where kind in ('npc_reward', 'npc_gamble')
--                  order by created_at desc;
-- ------------------------------------------------------------
