-- ============================================================
-- 聊聊基地：商城（金幣購買造型史萊姆／消耗品）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天
--       紀錄，已買的造型與背包物品不會被清掉；重跑會把
--       商品目錄同步成這份檔案裡的價格與上下架狀態。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、clean_wallet_items、wallet_ledger 帳本都在
--    那份），再跑這份，最後推送新版前端。先推前端也沒
--    關係：商城會自動切「預覽模擬」（試玩金幣、本機示範、
--    不扣真金幣），補跑這份 SQL 後立刻變真交易，
--    不必再推一次前端。
--
-- 角色種類（kind）三選一，開發新角色照這張表登記：
--   free  免費預設開通：已開發十隻，全員已認識，
--         不進商城（前端圖鑑 DEX_ENTRIES kind:"free"）。
--   npc   NPC 史萊姆：只在場景互動、不能變造型，
--         不進圖鑑與商城（前端 app-core NPC_DEFS）。
--   shop  商城付費開通：本表 shop_catalog kind='slime'，
--         每帳號上限 1，買後從該帳號商城消失、圖鑑變
--         已認識；別人沒買的商城還看得到。
--
-- 做什麼：
-- 1. members 新增 owned_slimes（已買造型 id 陣列），
--    前端只能讀、不能寫（跟 coins/items 同規格）。
-- 2. shop_catalog 商品目錄（後端權威價格）：前端顯示
--    的價格只是參考，購買一律以這張表為準，前端改
--    價格或偽造請求都買不到便宜。改價／上下架改這份
--    檔案重跑，或直接在 SQL Editor update 這張表
--    （記得前端 app-panels.js 的顯示價格也要跟著改）。
-- 3. buy_shop_item(種類, 商品id) 購買（authenticated）：
--    身分只認通行證 auth.uid()；鎖會員列後在同一個
--    交易內驗目錄、上限（造型上限 1、背包 30 格、
--    單格 9999）、餘額，扣款＋發貨一次完成——連點、
--    兩台裝置同時買同一隻造型也只會成功一次。
--    消耗品可買無數次，進背包同 id 疊數量。
-- 4. get_my_wallet 回傳加上 owned_slimes（開商城／
--    圖鑑時前端對帳，別台裝置買的也同步消失）。
-- 5. 購買寫進 wallet_ledger 帳本（kind = buy_shop）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 已買造型欄位
-- ------------------------------------------------------------
alter table public.members
  add column if not exists owned_slimes jsonb not null default '[]'::jsonb
    check (jsonb_typeof(owned_slimes) = 'array');

-- ------------------------------------------------------------
-- 2. 商品目錄（前端角色完全碰不到，只有後端交易讀它）
--    kind: slime = 造型史萊姆（上限 1）／item = 消耗品
--    （limit_per_account null = 可買無數次）
-- ------------------------------------------------------------
create table if not exists public.shop_catalog (
  kind              text not null check (kind in ('slime', 'item')),
  item_id           text not null check (item_id ~ '^[a-z0-9-]{1,40}$'),
  name              text not null,
  icon              text not null default '🎁',
  price             bigint not null check (price between 1 and 999999999),
  limit_per_account int check (limit_per_account is null
                               or limit_per_account >= 1),
  active            boolean not null default true,
  sort              int not null default 0,
  primary key (kind, item_id)
);
alter table public.shop_catalog enable row level security;
revoke all on table public.shop_catalog from anon, authenticated;
grant select, insert, update, delete
  on table public.shop_catalog to service_role;

-- 上架清單（預覽定價，正式上線前可改；前端顯示價在
-- app-panels.js：造型 price 欄＋SHOP_ITEMS，兩邊要一致）
insert into public.shop_catalog
  (kind, item_id, name, icon, price, limit_per_account, active, sort)
values
  -- 造型史萊姆 11–20（s114 上架；s115 依主人定價表
  -- 110/115/120/95/90/95/95/90/100/105）
  ('slime', 'moon',     '月亮史萊姆',   '🌙',  110, 1, true, 11),
  ('slime', 'sun',      '太陽史萊姆',   '☀️',  115, 1, true, 12),
  ('slime', 'sakura',   '櫻花史萊姆',   '🌸',  120, 1, true, 13),
  ('slime', 'snow',     '雪史萊姆',     '❄️',  95, 1, true, 14),
  ('slime', 'rainbow',  '彩虹史萊姆',   '🌈', 90, 1, true, 15),
  ('slime', 'crystal',  '水晶史萊姆',   '🔮',  95, 1, true, 16),
  ('slime', 'magma',    '熔岩史萊姆',   '🌋',  95, 1, true, 17),
  ('slime', 'steel',    '鋼鐵史萊姆',   '⚙️',  90, 1, true, 18),
  ('slime', 'pearl',    '珍珠史萊姆',   '🦪',  100, 1, true, 19),
  ('slime', 'ruby',     '紅寶石史萊姆', '♦️', 105, 1, true, 20),
  -- 舊商城布丁／蜂蜜下架（s119 主人定版：商城只留
  -- 11–20 定價表十隻；重跑這份會同步 active=false，
  -- 買不到、召喚券也抽不到）。s138 編號 21／22 是
  -- NPC 怪盜姆德／乞丐老萊，不進 shop_catalog；
  -- 未上架市集族群改從 23 號接著編（布丁 23、蜂蜜 32）
  ('slime', 'pudding',  '布丁史萊姆',   '🍮',  400, 1, false, 23),
  ('slime', 'honey',    '蜂蜜史萊姆',   '🍯',  450, 1, false, 32),
  -- 消耗品先兩個（s114）：可買無數次、背包疊數量
  ('item', 'summon-ticket',  '史萊姆召喚券', '🎟️', 80, null, true, 1),
  ('item', 'coin-jar-small', '小型金幣罐',   '🏺',  12, null, true, 2),
  -- 舊消耗品先下架（重跑這份會同步 active=false）
  ('item', 'marshmallow',  '烤棉花糖',   '🍡',  30, null, false, 11),
  ('item', 'hot-cocoa',    '熱可可',     '☕',  40, null, false, 12),
  ('item', 'bubble-water', '泡泡水',     '🫧',  35, null, false, 13),
  ('item', 'star-candy',   '星星糖',     '⭐',  50, null, false, 14),
  ('item', 'pudding-cup',  '焦糖布丁',   '🍮',  60, null, false, 15),
  ('item', 'lucky-clover', '幸運四葉草', '🍀', 120, null, false, 16)
on conflict (kind, item_id) do update
  set name = excluded.name,
      icon = excluded.icon,
      price = excluded.price,
      limit_per_account = excluded.limit_per_account,
      active = excluded.active,
      sort = excluded.sort;

-- 帳本 kind 放行商城購買（保留兌換序號與 s138 NPC 兩種，
-- 見 redeem-codes.sql；沒跑過那份也沒關係）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- 3. get_my_wallet：回傳帶 owned_slimes（取代
--    coins-security.sql 版，行為相同只多一個欄位）
-- ------------------------------------------------------------
create or replace function public.get_my_wallet()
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
    'ok', true, 'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes);
end;
$$;

-- ------------------------------------------------------------
-- 4. buy_shop_item：商城購買單一交易
--    回傳 {ok, coins, items, owned_slimes, granted_*}
--    或 {ok:false, error}，error 對照前端訊息：
--    insufficient 金幣不足／already_owned 造型已買過／
--    backpack_full 背包滿／overflow 單格達上限／
--    not_found 商品不存在或已下架／not_approved 未登入
-- ------------------------------------------------------------
create or replace function public.buy_shop_item(
  p_kind text, p_item_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  c public.shop_catalog%rowtype;
  v_items jsonb;
  v_owned jsonb;
  e jsonb;
  v_found boolean := false;
begin
  if p_kind not in ('slime', 'item')
     or coalesce(p_item_id, '') !~ '^[a-z0-9-]{1,40}$' then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  select * into c from public.shop_catalog
   where kind = p_kind and item_id = p_item_id and active;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  -- 鎖會員列：同時連點／兩台裝置買同一隻，只成功一次
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  -- 上限檢查（造型每帳號上限 1：買過就不再賣）
  if p_kind = 'slime'
     and r.owned_slimes @> jsonb_build_array(p_item_id) then
    return jsonb_build_object(
      'ok', false, 'error', 'already_owned',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  -- 消耗品先算好疊加後的背包（滿格／達上限不扣款）
  v_items := r.items;
  if p_kind = 'item' then
    v_items := '[]'::jsonb;
    for e in select value from jsonb_array_elements(r.items) loop
      if e->>'id' = p_item_id and not v_found then
        v_found := true;
        if coalesce((e->>'qty')::int, 0) >= 9999 then
          return jsonb_build_object(
            'ok', false, 'error', 'overflow',
            'coins', r.coins, 'items', r.items,
            'owned_slimes', r.owned_slimes);
        end if;
        v_items := v_items || jsonb_build_array(jsonb_set(
          e, '{qty}', to_jsonb(coalesce((e->>'qty')::int, 0) + 1)));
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
      v_items := v_items || jsonb_build_array(jsonb_build_object(
        'id', c.item_id, 'name', left(c.name, 12),
        'icon', left(c.icon, 4), 'qty', 1));
    end if;
    v_items := public.clean_wallet_items(v_items);
  end if;

  if r.coins < c.price then
    return jsonb_build_object(
      'ok', false, 'error', 'insufficient',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  v_owned := case when p_kind = 'slime'
    then r.owned_slimes || jsonb_build_array(p_item_id)
    else r.owned_slimes end;

  update public.members
     set coins = coins - c.price,
         items = v_items,
         owned_slimes = v_owned
   where letter = r.letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after,
     item_id, item_qty, reason)
  values (r.letter, 'buy_shop', -c.price, r.coins,
          c.item_id, 1, '商城購買：' || c.name);

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes,
    'granted_slime', case when p_kind = 'slime'
      then p_item_id else null end,
    'granted_item', case when p_kind = 'item'
      then p_item_id else null end);
end;
$$;

revoke execute on function public.get_my_wallet()
  from public, anon;
revoke execute on function public.buy_shop_item(text, text)
  from public, anon;
grant execute on function public.get_my_wallet()
  to authenticated;
grant execute on function public.buy_shop_item(text, text)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢／操作（在 SQL Editor 執行）：
--   看目錄：        select * from public.shop_catalog order by kind, sort;
--   改價：          update public.shop_catalog set price = 500
--                     where kind = 'slime' and item_id = 'moon';
--                   （前端 app-panels.js 顯示價記得同步改）
--   下架：          update public.shop_catalog set active = false
--                     where kind = 'item' and item_id = 'star-candy';
--   查購買紀錄：    select * from public.wallet_ledger
--                     where kind = 'buy_shop' order by created_at desc;
--   查誰買了什麼：  select letter, owned_slimes from public.members;
--   退款退造型（慎用）：先 grant_coins 退金幣，再
--                   update public.members
--                      set owned_slimes = owned_slimes - 'moon'
--                    where letter = 'K';
-- ------------------------------------------------------------
