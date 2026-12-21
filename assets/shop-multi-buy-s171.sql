-- ============================================================
-- 聊聊基地 s171 增量小段：市集消耗品一次買多數量
-- 用法：先發布 s171 前端，再到 Supabase SQL Editor
--   https://supabase.com/dashboard/project/yogskwovfuusroplggvu/sql/new
--   整段全選複製貼上 → Run → 截圖給明希（尾巴驗證
--   應回 2 列都 ✅）。
-- 內容：buy_shop_item 加 p_qty（消耗品 1–9999，一次扣
--   總價 price×p_qty、入帳 p_qty 個；金幣不足／單格超
--   9999 不扣款；造型 p_qty 必須為 1、每帳號限購 1
--   不變）＋舊兩參數 wrapper（買 1 個照常）＋權限重申。
-- 冪等：可重複跑，不刪資料、不改目錄價格／上下架、
--   不動金幣／背包／已買造型。與 backend-canonical
--   v7 的 buy_shop_item 逐字一致。
-- SQL 跑完前：買 1 個照常（舊簽名），一次買多數量會
--   被前端擋下提示尚未啟用，不會扣款。
-- ============================================================

create or replace function public.buy_shop_item(
  p_kind text, p_item_id text, p_qty int)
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
  v_total bigint;
begin
  if p_kind not in ('slime', 'item')
     or coalesce(p_item_id, '') !~ '^[a-z0-9-]{1,40}$'
     or coalesce(p_qty, 0) < 1 or p_qty > 9999
     or (p_kind = 'slime' and p_qty <> 1) then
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
        if coalesce((e->>'qty')::int, 0) + p_qty > 9999 then
          return jsonb_build_object(
            'ok', false, 'error', 'overflow',
            'coins', r.coins, 'items', r.items,
            'owned_slimes', r.owned_slimes);
        end if;
        v_items := v_items || jsonb_build_array(jsonb_set(
          e, '{qty}', to_jsonb(coalesce((e->>'qty')::int, 0) + p_qty)));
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
        'icon', left(c.icon, 4), 'qty', p_qty));
    end if;
    v_items := public.clean_wallet_items(v_items);
  end if;

  v_total := c.price::bigint * p_qty;
  if r.coins < v_total then
    return jsonb_build_object(
      'ok', false, 'error', 'insufficient',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  v_owned := case when p_kind = 'slime'
    then r.owned_slimes || jsonb_build_array(p_item_id)
    else r.owned_slimes end;

  update public.members
     set coins = coins - v_total,
         items = v_items,
         owned_slimes = v_owned
   where letter = r.letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after,
     item_id, item_qty, reason)
  values (r.letter, 'buy_shop', -v_total, r.coins,
          c.item_id, p_qty,
          '商城購買：' || c.name
            || case when p_qty > 1
               then ' ×' || p_qty else '' end);

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes,
    'granted_slime', case when p_kind = 'slime'
      then p_item_id else null end,
    'granted_item', case when p_kind = 'item'
      then p_item_id else null end,
    'granted_qty', p_qty);
end;
$$;

-- 舊兩參數簽名 wrapper：舊前端／s171 SQL 跑完前買 1 個照常
create or replace function public.buy_shop_item(
  p_kind text, p_item_id text)
returns jsonb
language sql
security definer
set search_path = public
as $$ select public.buy_shop_item(p_kind, p_item_id, 1) $$;

revoke execute on function public.buy_shop_item(text, text)
  from public, anon;
revoke execute on function public.buy_shop_item(text, text, int)
  from public, anon;
grant execute on function public.buy_shop_item(text, text)
  to authenticated;
grant execute on function public.buy_shop_item(text, text, int)
  to authenticated;

-- 唯讀驗證（應回 2 列都 ✅）
select 'buy_shop_item 三參數版存在（p_qty 多數量）' as "檢查",
  case when exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'buy_shop_item'
      and pg_get_function_identity_arguments(p.oid)
        = 'p_kind text, p_item_id text, p_qty integer'
      and pg_get_functiondef(p.oid) like '%v_total%')
  then '✅' else '⚠️ 三參數版沒建立，截圖給明希' end as "結果"
union all
select 'buy_shop_item 舊兩參數 wrapper 存在（買1個照常）',
  case when exists (
    select 1 from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'buy_shop_item'
      and pg_get_function_identity_arguments(p.oid)
        = 'p_kind text, p_item_id text')
  then '✅' else '⚠️ wrapper 沒建立，截圖給明希' end;
