-- 聊聊基地 s168：怪盜姆德／乞丐老萊機率改定（只跑這一段就好）
-- ============================================================
-- 新規則（使用者 2026-12-21 改定，前後端同步）：
--   怪盜姆德：每個冬夜時段開始，每間有人在的個人房各擲
--     20%，中了出現 4 分鐘，房間上鎖也進得去。每人每次
--     出現限抓一次，獎勵：召喚券 10%、金幣 3 枚 20%、
--     金幣 50 枚 5%、金幣 30 枚 10%、金幣 20 枚 20%、
--     小型金幣罐 35%。
--   乞丐老萊：每小時整點（:00）跟半點（:30）擲 25%，
--     中了在大廳出現 3 分鐘。每人每次出現限賭一次：
--     90% 輸扣 10 金幣、10% 贏加 50 金幣，
--     金幣不足 10 不能賭、不扣款、不算已賭。
-- 這段只重建兩支函數（冪等，可重跑，不刪不改任何正式
-- 資料，會員／金幣／背包／遇見與互動紀錄都不動）：
--   1. npc_event_error：出現機率與時長驗證
--      （姆德 20%／4 分鐘、老萊 25%／3 分鐘），s169 起
--      另驗抓獲／遇見標記者有權進該間房（房主，或沒被
--      請離且未上鎖／admitted 房內訪客），房外直接呼叫
--      RPC 領不到姆德獎勵（需 s150 room_guests 已啟用）。
--   2. interact_npc：抓獲獎勵表與賭博輸贏機率。
-- 函數內容與 backend-canonical.sql B13 完全相同，
-- 之後整份總冊重跑也會是同一套新規則。
--
-- ⚠️ 順序：先發布 s168 前端，再跑這段，兩者盡量同一
-- 時間。前端先上是安全的：新前端的出現窗口是舊後端的
-- 子集（20%⊂35%、4 分鐘⊂6 分鐘；25%⊂50%、3 分鐘⊂6
-- 分鐘），互動不會被擋，只是這段跑完前獎勵／輸贏仍是
-- 舊機率表。反過來先跑 SQL、舊前端還在線時，玩家可能
-- 看到 NPC 卻被後端回「沒有真的出現」，所以不要先跑。
--
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整段貼上 → Run。
-- 跑完看尾巴驗證：應回 2 列、兩列都 ✅，截圖給明希確認。
-- ============================================================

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
  v_active interval;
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
    -- s169 資安：姆德照樣進得了上鎖房，但抓獲／遇見
    -- 標記只認真的有權進這間房的人（與房頻道授權同一
    -- 條：房主，或沒被請離且未上鎖／已在房內名單）。
    -- 房外的人就算知道房主 uid 直接呼叫 RPC，也領不到
    -- 獎勵、解不了圖鑑。
    if not exists (
      select 1
        from public.members owner
        join public.members me
          on me.auth_uid = auth.uid() and me.approved
       where owner.auth_uid = p_room_owner_uid
         and owner.approved
         and (
           owner.auth_uid = auth.uid()
           or (
             not exists (
               select 1 from public.room_guests g
                where g.owner_letter = owner.letter
                  and g.guest_letter = me.letter
                  and g.state = 'kicked')
             and (
               not owner.room_locked
               or exists (
                 select 1 from public.room_guests g
                  where g.owner_letter = owner.letter
                    and g.guest_letter = me.letter
                    and g.state = 'admitted')
             )
           )
         )
    ) then
      return 'locked';
    end if;
    v_slot := floor((extract(hour from v_now) * 60
      + extract(minute from v_now)) / 10)::int % 4;
    if v_slot <> 3 then
      return 'not_active';
    end if;
    v_start := date_trunc('hour', v_now)
      + floor(extract(minute from v_now) / 10)::int
        * interval '10 minutes';
    v_chance := 20;
    v_active := interval '4 minutes';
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
    v_chance := 25;
    v_active := interval '3 minutes';
    v_expected := 'laolai:'
      || to_char(v_start, 'YYYYMMDD-HH24MI') || ':hall';
  else
    return 'invalid';
  end if;

  if v_now < v_start or v_now >= v_start + v_active then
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
    -- 道歉禮物機率表（總和 100%，s168：召喚券 10／
    -- 金幣 3 枚 20／50 枚 5／30 枚 10／20 枚 20／
    -- 小型金幣罐 35）
    v_roll := random() * 100;
    if v_roll < 10 then
      v_item_id := 'summon-ticket';
      v_item_name := '史萊姆召喚券';
      v_item_icon := '🎟️';
    elsif v_roll < 30 then
      v_coin_delta := 3;
    elsif v_roll < 35 then
      v_coin_delta := 50;
    elsif v_roll < 45 then
      v_coin_delta := 30;
    elsif v_roll < 65 then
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

    -- s168：90% 輸扣 10、10% 贏加 50
    v_won := random() < 0.10;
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

revoke execute on function public.npc_event_error(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.npc_event_error(text, text, uuid)
  to service_role;
revoke execute on function public.interact_npc(text, text, uuid)
  from public, anon;
grant execute on function public.interact_npc(text, text, uuid)
  to authenticated;

-- 唯讀驗證：兩列都 ✅ 才算同步完成
select 'npc_event_error 姆德20%/4分鐘 老萊25%/3分鐘＋房內授權' as "檢查",
  case when exists (
    select 1 from pg_proc
     where proname = 'npc_event_error'
       and prosrc like '%v_chance := 20%'
       and prosrc like '%v_chance := 25%'
       and prosrc like '%interval ''4 minutes''%'
       and prosrc like '%interval ''3 minutes''%'
       and prosrc like '%room_guests%'
       and prosrc like '%admitted%')
    then '✅' else '⚠️ 沒同步到，截圖給明希' end as "結果"
union all
select 'interact_npc 獎勵表與賭博90/10',
  case when exists (
    select 1 from pg_proc
     where proname = 'interact_npc'
       and prosrc like '%v_roll < 30%'
       and prosrc like '%v_roll < 35%'
       and prosrc like '%v_roll < 45%'
       and prosrc like '%v_roll < 65%'
       and prosrc like '%random() < 0.10%')
    then '✅' else '⚠️ 沒同步到，截圖給明希' end;
