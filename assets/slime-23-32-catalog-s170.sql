-- 聊聊基地 s170：23–32 目錄＋召喚券機率改定（只跑這一段就好）
-- ============================================================
-- 風／雨／霧／晨光／黃昏／夢境／記憶／時間／聲音／影子
-- 十隻自然界・元素・概念型史萊姆進站：圖鑑先有編號與
-- 剪影，市集預設下架（active=false）、價格 100 金幣
-- 只是佔位，上架與改價由主人在管理員後台自己操作。
-- 下架期間：市集看不到、buy_shop_item 買不到、召喚券
-- 召喚池只抽 active 也抽不到。
--
-- 召喚券機率（s170 主人定版，取代舊價格反比權重）：
-- 先擲 95% 原身型（11–20）／5% 裝扮型（23–32）選型，
-- 型內從上架中全部角色（含已擁有）平均隨機抽一隻；
-- 未擁有直接開通，已擁有折算該隻市集物價 × 1.5 金幣入帳（無條件進位）；
-- 某一型沒有上架角色改抽另一型；兩型都沒有上架不消耗券。
-- 1–10 免費預設與 21–22 NPC 不進召喚池。圖鑑不標類型，
-- 分型只存在目錄 slime_type 欄位（original／dressed）。
--
-- 這段做五件事（冪等，可重跑，不刪不改會員／金幣／背包／
-- 已買造型）：
--   1. shop_catalog 加 slime_type 欄位（沒有才加）。
--   2. 寫入 23–32 十列下架目錄（dressed）；重跑只同步
--      名稱／圖示／排序／上限／型別，不覆蓋 price 與
--      active，主人上架改價後重跑不會被打回下架。
--   3. 11–20 十列標 original（只改型別，不動價格上下架）。
--   4. 重建 use_item 召喚函數為 95/5 新機率（與
--      backend-canonical.sql v6 的 B11 同步）。
--   5. 新增序號 GOLD5（金幣 9999、per_member 每帳號
--      一次，照 NEWCHAT 機制；重跑回 code_taken，
--      不重置已兌換紀錄）。
--
-- ⚠️ 順序：先發布 s170 前端，再跑這段，兩者盡量同一
-- 時間。前端先上是安全的：新前端 listed:false 預設下架，
-- 後端目錄還沒有這十列時市集看不到、召喚抽不到；這段
-- 跑完目錄才有十列下架商品＋新召喚機率生效，主人之後
-- 在管理員後台上架改價，玩家重開市集就看得到。注意：
-- 這段跑完前，召喚券仍是舊價格反比機率。
--
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整段貼上 → Run。
-- 跑完看尾巴驗證：應回 4 列都 ✅，截圖給明希確認。
-- ============================================================

-- 1. 型別欄位
alter table public.shop_catalog
  add column if not exists slime_type text
    check (slime_type is null
           or slime_type in ('original', 'dressed'));

-- 2. 23–32 十列（裝扮型 dressed、預設下架、價格佔位）
insert into public.shop_catalog
  (kind, item_id, name, icon, price, limit_per_account, active, sort,
   slime_type)
values
  ('slime', 'wind', '風史萊姆', '🍃', 100, 1, false, 23, 'dressed'),
  ('slime', 'rain', '雨史萊姆', '🌧️', 100, 1, false, 24, 'dressed'),
  ('slime', 'fog', '霧史萊姆', '🌫️', 100, 1, false, 25, 'dressed'),
  ('slime', 'dawn', '晨光史萊姆', '🌅', 100, 1, false, 26, 'dressed'),
  ('slime', 'dusk', '黃昏史萊姆', '🌇', 100, 1, false, 27, 'dressed'),
  ('slime', 'dream', '夢境史萊姆', '💭', 100, 1, false, 28, 'dressed'),
  ('slime', 'memory', '記憶史萊姆', '📖', 100, 1, false, 29, 'dressed'),
  ('slime', 'time', '時間史萊姆', '⏳', 100, 1, false, 30, 'dressed'),
  ('slime', 'sound', '聲音史萊姆', '🔔', 100, 1, false, 31, 'dressed'),
  ('slime', 'shadow', '影子史萊姆', '🌑', 100, 1, false, 32, 'dressed')
on conflict (kind, item_id) do update
  set name = excluded.name,
      icon = excluded.icon,
      limit_per_account = excluded.limit_per_account,
      sort = excluded.sort,
      slime_type = excluded.slime_type;

-- 3. 11–20 標原身型（只改型別，價格與上下架不動）
update public.shop_catalog
   set slime_type = 'original'
 where kind = 'slime'
   and item_id in ('moon','sun','sakura','snow','rainbow',
                   'crystal','magma','steel','pearl','ruby');

-- 4. use_item 新機率（與 backend-canonical v6 B11 同步）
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
  v_type text;
  v_dup boolean := false;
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
    -- 召喚池（s170 改定）：先擲 95% 原身型／5% 裝扮型
    -- 選型，型內從上架中全部角色（含已擁有）平均隨機
    -- 抽一隻，後端抽、前端改不了。該型無上架角色改抽
    -- 另一型；兩型皆無上架不消耗券退回（下方 all_owned，
    -- 沿用舊錯誤碼，前端文案已改）。抽到未擁有直接開通，
    -- 已擁有折算該隻市集物價 price × 1.5 金幣入帳（無條件進位取整）。
    v_type := case when random() < 0.95
                   then 'original' else 'dressed' end;
    select c.item_id, c.name, c.price
      into v_slime, v_slime_name, v_slime_price
      from public.shop_catalog c
     where c.kind = 'slime' and c.active
       and c.slime_type = v_type
     order by random()
     limit 1;
    if v_slime is null then
      select c.item_id, c.name, c.price
        into v_slime, v_slime_name, v_slime_price
        from public.shop_catalog c
       where c.kind = 'slime' and c.active
         and c.slime_type = case v_type
                              when 'original' then 'dressed'
                              else 'original' end
       order by random()
       limit 1;
    end if;
    if v_slime is null then
      return jsonb_build_object(
        'ok', false, 'error', 'all_owned',
        'coins', r.coins, 'items', r.items,
        'owned_slimes', r.owned_slimes);
    end if;

    v_dup := r.owned_slimes @> jsonb_build_array(v_slime);
    v_coins := case when v_dup
                    then ceil(coalesce(v_slime_price, 0) * 1.5)::int else 0 end;

    update public.members
       set items = v_items,
           coins = least(coins + v_coins, 999999999),
           owned_slimes = case when v_dup then owned_slimes
             else owned_slimes || jsonb_build_array(v_slime) end
     where letter = r.letter
     returning * into r;

    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'use_item', v_coins, r.coins,
            p_item_id, -1,
            '使用史萊姆召喚券：召喚' || v_slime_name
            || case when v_dup
                 then '（已擁有，折算市集價×1.5 +'
                      || v_coins || ' 金幣）' else '' end);

    return jsonb_build_object(
      'ok', true, 'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes,
      'used_item', p_item_id,
      'granted_slime', v_slime,
      'granted_slime_price', v_slime_price,
      'duplicate', v_dup,
      'granted_coins', v_coins);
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

-- 5. 序號 GOLD5（與 backend-canonical v6 B9 種子同步；
--    已建立過回 code_taken，兌換紀錄不動）
select public.create_redeem_code(
  p_code  => 'GOLD5',
  p_mode  => 'per_member',
  p_coins => 9999,
  p_note  => 'GOLD5 活動序號：金幣9999，每帳號一次');

-- 唯讀驗證（4 列都應 ✅；上下架與價格以主人後台設定
-- 為準，不驗 active/price，上架後重跑也不誤報）
select '23-32 目錄十列齊全（dressed）' as "檢查",
  case when (select count(*) from public.shop_catalog
              where kind = 'slime' and slime_type = 'dressed'
                and item_id in ('wind','rain','fog','dawn',
                  'dusk','dream','memory','time','sound',
                  'shadow')
                and sort between 23 and 32) = 10
    then '✅' else '⚠️ 沒寫齊，截圖給明希' end as "結果"
union all
select '11-20 原身型十列（original）',
  case when (select count(*) from public.shop_catalog
              where kind = 'slime' and slime_type = 'original'
                and item_id in ('moon','sun','sakura','snow',
                  'rainbow','crystal','magma','steel',
                  'pearl','ruby')) = 10
    then '✅' else '⚠️ 型別沒標齊，截圖給明希' end
union all
select 'use_item 召喚 95/5＋已擁有折算市集價',
  case when exists (
      select 1 from pg_proc p
       join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'use_item'
        and pg_get_functiondef(p.oid) like '%random() < 0.95%'
        and pg_get_functiondef(p.oid) like '%slime_type%'
        and pg_get_functiondef(p.oid) like '%duplicate%')
    then '✅' else '⚠️ 函數沒更新，截圖給明希' end
union all
select '序號 GOLD5 存在（9999 金幣、每帳號一次）',
  case when exists (
      select 1 from public.redeem_codes
       where code_hash = encode(
               extensions.digest('GOLD5', 'sha256'), 'hex')
         and mode = 'per_member' and coins = 9999)
    then '✅' else '⚠️ GOLD5 沒建立，截圖給明希' end;
