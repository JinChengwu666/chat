-- ============================================================
-- 聊聊基地：道具使用（史萊姆召喚券／小型金幣罐）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天
--       紀錄，背包物品、金幣、已買造型都不會被清掉。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、wallet_ledger 帳本）與 assets/shop.sql
--    （shop_catalog 目錄、members.owned_slimes），再跑
--    這份，最後推送新版前端。先推前端也沒關係：背包
--    使用道具會自動切「預覽模擬」（本機示範揭曉動畫，
--    不消耗真道具、不開通真造型、不入真金幣，重新
--    整理還原，畫面有標示），補跑這份 SQL 後立刻變
--    真使用，不必再推一次前端。
--
-- 做什麼：新增 use_item(物品id) 後端交易（authenticated）
--   身分只認通行證 auth.uid()，鎖會員列後在同一個交易
--   內驗持有量 → 消耗 1 個 → 後端抽獎 → 發放，一次
--   完成。抽獎在後端跑、前端只負責揭曉動畫：改前端、
--   偽造請求、連點、兩台裝置同時用同一張券，都抽不
--   到想要的結果、也消耗不了第二次。
--
--   1. 史萊姆召喚券（summon-ticket）：
--      從 shop_catalog 裡「上架中、且這帳號尚未擁有」
--      的造型史萊姆隨機召喚一隻，權重 = 1 / 價格
--      （越便宜機率越高、越貴越低；商城只留 11–20
--      定價表十隻，例：90 金幣約 11.2%、120 金幣約
--      8.4%，以全未擁有十隻計）。
--      召喚到就寫進 owned_slimes（圖鑑變已認識、商城
--      消失），消耗 1 張券。全部都擁有了就回
--      all_owned 且不消耗券。
--   2. 小型金幣罐（coin-jar-small）：
--      開出 5–25 金幣，權重 = 0.8 ^ |金額 - 10|
--      （離 10 越近機率越高、越遠越低；例：10 約
--      13.3%、9 與 11 各約 10.6%、5 與 15 各約
--      4.3%、20 約 1.4%、25 約 0.5%），消耗 1 個、
--      金幣直接入帳。期望值約 11.4 金幣，低於售價
--      12（s118 主人定版，前端 SHOP_ITEMS 同步 12），
--      反覆買開不會刷錢。
--
--   每次使用寫進 wallet_ledger 帳本（kind = use_item，
--   item_qty = -1，金幣罐另記 coin_delta = 開出金額）。
-- ============================================================

-- 帳本 kind 放行道具使用（保留既有種類，重跑舊 SQL
-- 也不會把 use_item 擋掉：shop.sql／redeem-codes.sql
-- 的清單已同步含 use_item）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- use_item：道具使用單一交易
--   回傳 {ok, coins, items, owned_slimes, used_item,
--         granted_slime / granted_coins}
--   或 {ok:false, error}，error 對照前端訊息：
--   all_owned 商城史萊姆全擁有了（不消耗券）／
--   insufficient_item 背包沒有這個道具／
--   not_usable 不是可使用道具／not_approved 未登入
-- ------------------------------------------------------------
create or replace function public.use_item(p_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_items jsonb := '[]'::jsonb;
  e jsonb;
  v_found boolean := false;
  v_slime text;
  v_slime_name text;
  v_slime_price bigint;
  v_coins int := 0;
begin
  if p_item_id not in ('summon-ticket', 'coin-jar-small') then
    return jsonb_build_object('ok', false, 'error', 'not_usable');
  end if;

  -- 鎖會員列：連點／兩台裝置同時用同一張，只成功一次
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  -- 先算好消耗 1 個後的背包（沒有就不動任何東西）
  for e in select value from jsonb_array_elements(r.items) loop
    if e->>'id' = p_item_id and not v_found then
      v_found := true;
      if coalesce((e->>'qty')::int, 0) < 1 then
        return jsonb_build_object(
          'ok', false, 'error', 'insufficient_item',
          'coins', r.coins, 'items', r.items,
          'owned_slimes', r.owned_slimes);
      end if;
      if (e->>'qty')::int > 1 then
        v_items := v_items || jsonb_build_array(jsonb_set(
          e, '{qty}', to_jsonb((e->>'qty')::int - 1)));
      end if;
    else
      v_items := v_items || jsonb_build_array(e);
    end if;
  end loop;
  if not v_found then
    return jsonb_build_object(
      'ok', false, 'error', 'insufficient_item',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;
  v_items := public.clean_wallet_items(v_items);

  if p_item_id = 'summon-ticket' then
    -- 召喚池：上架中且尚未擁有的造型史萊姆；
    -- 權重 1/價格，用指數競賽抽（-ln(隨機數)×價格
    -- 最小者中獎，機率正比於 1/價格），後端抽、
    -- 前端改不了。全擁有了不消耗券直接退回。
    select c.item_id, c.name, c.price
      into v_slime, v_slime_name, v_slime_price
      from public.shop_catalog c
     where c.kind = 'slime' and c.active
       and not (r.owned_slimes @> jsonb_build_array(c.item_id))
     order by -ln(1 - random()) * c.price
     limit 1;
    if v_slime is null then
      return jsonb_build_object(
        'ok', false, 'error', 'all_owned',
        'coins', r.coins, 'items', r.items,
        'owned_slimes', r.owned_slimes);
    end if;

    update public.members
       set items = v_items,
           owned_slimes = owned_slimes || jsonb_build_array(v_slime)
     where letter = r.letter
     returning * into r;

    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'use_item', 0, r.coins,
            p_item_id, -1,
            '使用史萊姆召喚券：召喚' || v_slime_name);

    return jsonb_build_object(
      'ok', true, 'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes,
      'used_item', p_item_id,
      'granted_slime', v_slime,
      'granted_slime_price', v_slime_price);
  end if;

  -- 小型金幣罐：5–25 金幣，權重 0.8^|金額-10|，
  -- 同樣用指數競賽在後端抽（機率正比於權重）。
  select v into v_coins
    from generate_series(5, 25) as v
   order by -ln(1 - random()) / power(0.8, abs(v - 10))
   limit 1;

  update public.members
     set items = v_items,
         coins = least(coins + v_coins, 999999999)
   where letter = r.letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after,
     item_id, item_qty, reason)
  values (r.letter, 'use_item', v_coins, r.coins,
          p_item_id, -1,
          '開啟小型金幣罐：+' || v_coins || ' 金幣');

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes,
    'used_item', p_item_id,
    'granted_coins', v_coins);
end;
$$;

revoke execute on function public.use_item(text)
  from public, anon;
grant execute on function public.use_item(text)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   查使用紀錄：  select * from public.wallet_ledger
--                   where kind = 'use_item'
--                   order by created_at desc;
--   查召喚池：    select item_id, name, price
--                   from public.shop_catalog
--                   where kind = 'slime' and active
--                   order by price;
-- ------------------------------------------------------------
