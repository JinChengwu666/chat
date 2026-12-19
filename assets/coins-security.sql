-- ============================================================
-- 大廳聊天室：金幣／物品後端驗證（防前端竄改）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天紀錄。
--
-- ⚠️ 順序：先跑這份 SQL，再推送新版前端（index.html＋
--    assets/app-*）。反過來先推前端，舊後端還把金幣存在
--    avatar 裡，新前端同步造型時會把舊金幣洗掉。
--    先跑 SQL、舊前端還在線上也沒關係：登入回傳已帶
--    coins/items，舊前端照常顯示正確餘額。
--
-- 做什麼：
-- 1. members 新增專用欄位 coins / items，把原本放在
--    avatar jsonb 裡的金幣／物品遷移過去，並把 avatar
--    裡的 coins/items 兩鍵清掉。
-- 2. update_my_member / update_member 之後一律剝除
--    avatar 裡的 coins/items：前端（或偽造請求）再也
--    不能靠同步造型改金幣／物品。
-- 3. 登入（login_member）、申請（register_member）、
--    自動登入（get_my_member）回傳帶上 coins/items，
--    前端只負責顯示。
-- 4. 錢包 RPC（身分一律由通行證 auth.uid() 決定）：
--    * get_my_wallet()            本人讀餘額（authenticated）
--    * spend_coins(金額, 原因)    本人扣款，後端驗餘額、
--                                 原子更新（authenticated）
--    * consume_item(物品id, 數量) 本人消耗物品，後端驗
--                                 持有量（authenticated）
--    * grant_coins(英文, 金額, 原因)  加金幣（僅 service_role）
--    * grant_item(英文, 物品, 原因)   發物品（僅 service_role）
--    加金幣／發物品不開放給前端任何角色——只要前端能呼叫
--    「增加」，懂的人就能自己加到滿。之後開商城，購買要
--    做成後端單一交易 RPC（驗餘額→扣款→發貨同一交易），
--    不要讓前端分兩步拼。
-- 5. wallet_ledger 帳本：每筆加／扣／發／消耗都留紀錄
--    （誰、多少、餘額、原因、時間），只有後端能讀寫。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 專用欄位
-- ------------------------------------------------------------
alter table public.members
  add column if not exists coins bigint not null default 0
    check (coins between 0 and 999999999),
  add column if not exists items jsonb not null default '[]'::jsonb
    check (jsonb_typeof(items) = 'array');

-- 登入鎖定計數（見 assets/login-lock.sql）：當日鎖定次數／
-- 計數日期（台北曆日）／管理員鎖定旗標
alter table public.members
  add column if not exists daily_lock_count int not null default 0
    check (daily_lock_count >= 0),
  add column if not exists daily_lock_date date,
  add column if not exists admin_locked boolean not null default false;

-- ------------------------------------------------------------
-- 物品清洗（與前端 cleanItems 同規格）：最多 30 格、
-- id ≤ 40 字、name ≤ 12 字、icon ≤ 4 字、qty 1..9999。
-- 後端寫入 items 前一律先過這裡，前端送什麼怪形狀都擋下。
-- ------------------------------------------------------------
create or replace function public.clean_wallet_items(p_items jsonb)
returns jsonb
language sql
immutable
set search_path = public
as $$
  select coalesce(jsonb_agg(cleaned order by ord), '[]'::jsonb)
  from (
    select ord,
      jsonb_build_object(
        'id',   left(coalesce(e->>'id', ''), 40),
        'name', left(coalesce(nullif(e->>'name', ''), '物品'), 12),
        'icon', left(coalesce(nullif(e->>'icon', ''), '🎁'), 4),
        'qty',  least(9999, greatest(1,
                  coalesce(nullif(regexp_replace(
                    coalesce(e->>'qty', ''), '[^0-9]', '', 'g'), '')::int, 1)))
      ) as cleaned
    from jsonb_array_elements(
           case when jsonb_typeof(p_items) = 'array'
                then p_items else '[]'::jsonb end
         ) with ordinality as t(e, ord)
    where jsonb_typeof(e) = 'object'
      and (coalesce(e->>'id', '') <> '' or coalesce(e->>'name', '') <> '')
    order by ord
    limit 30
  ) s;
$$;

revoke execute on function public.clean_wallet_items(jsonb)
  from public, anon, authenticated;
grant execute on function public.clean_wallet_items(jsonb)
  to service_role;

-- ------------------------------------------------------------
-- 2. 遷移舊資料：avatar.coins / avatar.items → 專用欄位
--    只在專用欄位還是預設值（0 / 空）時搬，重跑不會把
--    之後商城賺到的金幣蓋掉；搬完清掉 avatar 裡的兩鍵。
-- ------------------------------------------------------------
update public.members
   set coins = case
         when coins = 0
              and coalesce(avatar->>'coins', '') ~ '^[0-9]+$'
         then least(999999999, (avatar->>'coins')::bigint)
         else coins end,
       items = case
         when items = '[]'::jsonb
         then public.clean_wallet_items(avatar->'items')
         else items end,
       avatar = avatar - 'coins' - 'items'
 where avatar ? 'coins' or avatar ? 'items';

-- ------------------------------------------------------------
-- 3. 帳本 wallet_ledger（只有後端能碰）
-- ------------------------------------------------------------
create table if not exists public.wallet_ledger (
  id            bigint generated always as identity primary key,
  letter        char(1) not null check (letter ~ '^[A-Z]$'),
  kind          text not null check (kind in
                  ('grant_coins', 'spend_coins',
                   'grant_item', 'consume_item')),
  coin_delta    bigint not null default 0,
  balance_after bigint,
  item_id       text,
  item_qty      int,
  reason        text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists wallet_ledger_letter_idx
  on public.wallet_ledger (letter, created_at desc);
alter table public.wallet_ledger enable row level security;
revoke all on table public.wallet_ledger from anon, authenticated;
grant select, insert on table public.wallet_ledger to service_role;

-- members 本表維持不開放前端直接讀寫（重申一次，防舊 SQL 重跑）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 4. update_my_member：同步暱稱／造型／狀態，
--    avatar 裡的 coins/items 一律剝除（金幣改不了）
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
         avatar = p_avatar - 'coins' - 'items',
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
-- 5. get_my_member：自動登入拿回自己的資料，帶 coins/items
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
-- 6. login_member / register_member / update_member：
--    回傳帶 coins/items；update_member 同樣剝除兩鍵。
--    登入鎖定與 members-setup.sql／login-lock.sql 同一套：
--    錯 5 次鎖 10 分鐘自動解，同一台北曆日鎖達 3 次改
--    管理員鎖定（unlock_member 解鎖，定義在 login-lock.sql，
--    重跑本檔不會拿掉它）。
--    （邏輯與 members-setup.sql 相同，只加錢包欄位；
--     執行權限維持資安鎖定狀態：只有 Edge Function 的
--     service_role 能呼叫，前端不能直接打。）
-- ------------------------------------------------------------
create or replace function public.register_member(
  p_letter text, p_pin text, p_nickname text, p_passphrase text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_nick text := btrim(coalesce(p_nickname, ''));
  -- 執行前把下面換成通關密語的 SHA-256（小寫 hex）；不要把
  -- 真雜湊提交回公開專案（會被離線猜測），已部署的後端不受影響。
  v_pass_hash constant text :=
    'REPLACE_WITH_SHA256_HEX_OF_PASSPHRASE';
begin
  if encode(digest(coalesce(p_passphrase, ''), 'sha256'), 'hex')
       <> v_pass_hash then
    return jsonb_build_object('ok', false, 'error', 'bad_passphrase');
  end if;

  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_pin is null or p_pin !~ '^[0-9]{4}$'
     or char_length(v_nick) not between 1 and 12 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  begin
    insert into public.members (letter, pin_hash, nickname)
    values (p_letter, crypt(p_pin, gen_salt('bf', 8)), v_nick);
  exception when unique_violation then
    return jsonb_build_object('ok', false, 'error', 'taken');
  end;

  return jsonb_build_object(
    'ok', true, 'letter', p_letter, 'nickname', v_nick,
    'coins', 0, 'items', '[]'::jsonb,
    'server_time', extract(epoch from now()));
end;
$$;

create or replace function public.login_member(
  p_letter text, p_pin text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.members%rowtype;
  v_fails int;
  v_locks int;
  -- 「一天」以台北曆日計（Asia/Taipei），不是滾動 24 小時
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_pin is null or p_pin !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    -- 與數字錯誤同一個回應，不透露這個英文是否存在
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  -- 管理員鎖定：不自動解（隔天也不解），只能由管理員
  -- 執行 unlock_member 解鎖；回應不帶次數／時間等細節
  if r.admin_locked then
    return jsonb_build_object('ok', false, 'error', 'admin_locked');
  end if;

  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object(
      'ok', false, 'error', 'locked',
      'retry_minutes',
        greatest(1, ceil(extract(epoch from (r.locked_until - now()))
                         / 60)::int));
  end if;

  if crypt(p_pin, r.pin_hash) = r.pin_hash then
    -- 成功只清連續失敗次數；當日鎖定次數保留到隔日，
    -- 免得「鎖兩次→登入成功→再鎖兩次」永遠碰不到上限
    update public.members
       set fail_count = 0, locked_until = null,
           daily_lock_count = case
             when daily_lock_date = v_today then daily_lock_count
             else 0 end,
           daily_lock_date = v_today
     where letter = p_letter;
    return jsonb_build_object(
      'ok', true, 'letter', r.letter, 'nickname', r.nickname,
      'avatar', r.avatar, 'status', r.status,
      'coins', r.coins, 'items', r.items,
      'server_time', extract(epoch from now()));
  end if;

  v_fails := r.fail_count + 1;
  if v_fails >= 5 then
    -- 錯 5 次鎖一次；同一台北曆日累計鎖定次數 +1
    v_locks := (case when r.daily_lock_date = v_today
                     then r.daily_lock_count else 0 end) + 1;
    if v_locks >= 3 then
      -- 當日第 3 次鎖定：改管理員鎖定，不自動解
      update public.members
         set fail_count = 0, locked_until = null,
             daily_lock_count = v_locks,
             daily_lock_date = v_today,
             admin_locked = true
       where letter = p_letter;
      return jsonb_build_object(
        'ok', false, 'error', 'admin_locked');
    end if;
    update public.members
       set fail_count = 0,
           locked_until = now() + interval '10 minutes',
           daily_lock_count = v_locks,
           daily_lock_date = v_today
     where letter = p_letter;
    return jsonb_build_object(
      'ok', false, 'error', 'locked', 'retry_minutes', 10);
  end if;

  update public.members
     set fail_count = v_fails,
         daily_lock_count = case
           when daily_lock_date = v_today then daily_lock_count
           else 0 end,
         daily_lock_date = v_today
   where letter = p_letter;
  return jsonb_build_object(
    'ok', false, 'error', 'bad_pin',
    'remaining', 5 - v_fails);
end;
$$;

create or replace function public.update_member(
  p_letter text, p_pin text, p_nickname text,
  p_avatar jsonb, p_status text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  r public.members%rowtype;
  v_nick text := btrim(coalesce(p_nickname, ''));
  v_fails int;
  v_locks int;
  v_today date := (now() at time zone 'Asia/Taipei')::date;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_pin is null or p_pin !~ '^[0-9]{4}$'
     or char_length(v_nick) not between 1 and 12
     or p_status not in ('online','welcome','away',
                         'meeting','working','dnd')
     or p_avatar is null
     or jsonb_typeof(p_avatar) <> 'object'
     or pg_column_size(p_avatar) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  -- 與 login_member 同一套鎖定規則，避免拿這個函數繞過
  if r.admin_locked then
    return jsonb_build_object('ok', false, 'error', 'admin_locked');
  end if;

  if r.locked_until is not null and r.locked_until > now() then
    return jsonb_build_object(
      'ok', false, 'error', 'locked',
      'retry_minutes',
        greatest(1, ceil(extract(epoch from (r.locked_until - now()))
                         / 60)::int));
  end if;

  if crypt(p_pin, r.pin_hash) <> r.pin_hash then
    v_fails := r.fail_count + 1;
    if v_fails >= 5 then
      v_locks := (case when r.daily_lock_date = v_today
                       then r.daily_lock_count else 0 end) + 1;
      if v_locks >= 3 then
        update public.members
           set fail_count = 0, locked_until = null,
               daily_lock_count = v_locks,
               daily_lock_date = v_today,
               admin_locked = true
         where letter = p_letter;
        return jsonb_build_object(
          'ok', false, 'error', 'admin_locked');
      end if;
      update public.members
         set fail_count = 0,
             locked_until = now() + interval '10 minutes',
             daily_lock_count = v_locks,
             daily_lock_date = v_today
       where letter = p_letter;
      return jsonb_build_object(
        'ok', false, 'error', 'locked', 'retry_minutes', 10);
    end if;
    update public.members
       set fail_count = v_fails,
           daily_lock_count = case
             when daily_lock_date = v_today then daily_lock_count
             else 0 end,
           daily_lock_date = v_today
     where letter = p_letter;
    return jsonb_build_object('ok', false, 'error', 'bad_pin');
  end if;

  update public.members
     set nickname = v_nick,
         avatar = p_avatar - 'coins' - 'items',  -- 金幣／物品前端不能寫
         status = p_status,
         fail_count = 0, locked_until = null,
         daily_lock_count = case
           when daily_lock_date = v_today then daily_lock_count
           else 0 end,
         daily_lock_date = v_today
   where letter = p_letter;
  return jsonb_build_object('ok', true);
end;
$$;

revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
revoke execute on function public.register_member(text, text, text, text)
  from public, anon, authenticated;
revoke execute on function public.update_member(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.register_member(text, text, text, text)
  to service_role;
grant execute on function public.update_member(text, text, text, jsonb, text)
  to service_role;

-- ------------------------------------------------------------
-- 7. 錢包 RPC：本人讀／扣款／消耗（authenticated）
--    身分只認 auth.uid()，前端指定不了別人；扣款與消耗
--    都先鎖列再驗證，兩邊同時操作也不會扣成負數。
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
    'ok', true, 'coins', r.coins, 'items', r.items);
end;
$$;

create or replace function public.spend_coins(
  p_amount int, p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
begin
  if p_amount is null or p_amount < 1 or p_amount > 999999999 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if r.coins < p_amount then
    return jsonb_build_object(
      'ok', false, 'error', 'insufficient',
      'coins', r.coins, 'items', r.items);
  end if;

  update public.members
     set coins = coins - p_amount
   where letter = r.letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after, reason)
  values (r.letter, 'spend_coins', -p_amount, r.coins,
          left(coalesce(p_reason, ''), 60));

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items);
end;
$$;

create or replace function public.consume_item(
  p_item_id text, p_qty int)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_items jsonb := '[]'::jsonb;
  e jsonb;
  v_left int;
  v_found boolean := false;
begin
  if coalesce(p_item_id, '') = ''
     or p_qty is null or p_qty < 1 or p_qty > 9999 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  for e in select value from jsonb_array_elements(r.items) loop
    if e->>'id' = p_item_id and not v_found then
      v_found := true;
      if coalesce((e->>'qty')::int, 0) < p_qty then
        return jsonb_build_object(
          'ok', false, 'error', 'insufficient',
          'coins', r.coins, 'items', r.items);
      end if;
      v_left := (e->>'qty')::int - p_qty;
      if v_left > 0 then
        v_items := v_items || jsonb_build_array(
          jsonb_set(e, '{qty}', to_jsonb(v_left)));
      end if;
    else
      v_items := v_items || jsonb_build_array(e);
    end if;
  end loop;

  if not v_found then
    return jsonb_build_object(
      'ok', false, 'error', 'not_found',
      'coins', r.coins, 'items', r.items);
  end if;

  update public.members set items = v_items
   where letter = r.letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after, item_id, item_qty, reason)
  values (r.letter, 'consume_item', 0, r.coins,
          left(p_item_id, 40), -p_qty, '');

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items);
end;
$$;

revoke execute on function public.get_my_wallet()
  from public, anon;
revoke execute on function public.spend_coins(int, text)
  from public, anon;
revoke execute on function public.consume_item(text, int)
  from public, anon;
grant execute on function public.get_my_wallet()
  to authenticated;
grant execute on function public.spend_coins(int, text)
  to authenticated;
grant execute on function public.consume_item(text, int)
  to authenticated;

-- ------------------------------------------------------------
-- 8. 加金幣／發物品：僅 service_role（管理員 SQL 或之後
--    商城的後端交易）。前端角色一律沒有執行權。
--    管理員手動發放範例（在 SQL Editor 執行）：
--      select public.grant_coins('K', 100, '活動獎勵');
--      select public.grant_item('K',
--        '{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}'::jsonb,
--        '活動獎勵');
-- ------------------------------------------------------------
create or replace function public.grant_coins(
  p_letter text, p_amount int, p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$'
     or p_amount is null or p_amount < 1 or p_amount > 999999999 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if r.coins + p_amount > 999999999 then
    return jsonb_build_object(
      'ok', false, 'error', 'overflow', 'coins', r.coins);
  end if;

  update public.members set coins = coins + p_amount
   where letter = p_letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after, reason)
  values (r.letter, 'grant_coins', p_amount, r.coins,
          left(coalesce(p_reason, ''), 60));

  return jsonb_build_object(
    'ok', true, 'letter', r.letter,
    'coins', r.coins, 'items', r.items);
end;
$$;

create or replace function public.grant_item(
  p_letter text, p_item jsonb, p_reason text default '')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_new jsonb;
  v_items jsonb := '[]'::jsonb;
  e jsonb;
  v_found boolean := false;
begin
  if p_letter is null or p_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_new := public.clean_wallet_items(
    jsonb_build_array(coalesce(p_item, '{}'::jsonb)))->0;
  if v_new is null or coalesce(v_new->>'id', '') = '' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;

  for e in select value from jsonb_array_elements(r.items) loop
    if e->>'id' = v_new->>'id' and not v_found then
      v_found := true;
      v_items := v_items || jsonb_build_array(jsonb_set(
        e, '{qty}', to_jsonb(least(9999,
          coalesce((e->>'qty')::int, 0) + (v_new->>'qty')::int))));
    else
      v_items := v_items || jsonb_build_array(e);
    end if;
  end loop;

  if not v_found then
    if jsonb_array_length(r.items) >= 30 then
      return jsonb_build_object(
        'ok', false, 'error', 'backpack_full',
        'coins', r.coins, 'items', r.items);
    end if;
    v_items := v_items || jsonb_build_array(v_new);
  end if;

  update public.members set items = v_items
   where letter = p_letter
   returning * into r;

  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after, item_id, item_qty, reason)
  values (r.letter, 'grant_item', 0, r.coins,
          v_new->>'id', (v_new->>'qty')::int,
          left(coalesce(p_reason, ''), 60));

  return jsonb_build_object(
    'ok', true, 'letter', r.letter,
    'coins', r.coins, 'items', r.items);
end;
$$;

revoke execute on function public.grant_coins(text, int, text)
  from public, anon, authenticated;
revoke execute on function public.grant_item(text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.grant_coins(text, int, text)
  to service_role;
grant execute on function public.grant_item(text, jsonb, text)
  to service_role;

-- ============================================================
-- 跑完驗證（在 SQL Editor 逐句執行看結果）：
--   select letter, nickname, coins, items from public.members;
--   -- avatar 不應再有 coins/items 兩鍵：
--   select letter from public.members
--    where avatar ? 'coins' or avatar ? 'items';
--   -- 前端角色不應有 grant 執行權（應回 false）：
--   select has_function_privilege('authenticated',
--     'public.grant_coins(text,int,text)', 'execute');
-- 之後推送新版前端，登入確認背包金幣／物品還在；
-- 改造型或狀態後重新登入，餘額應保持不變。
-- 注意：不要重跑舊版 members-setup.sql / security-upgrade.sql
-- 的舊函數定義——本 repo 內兩份已同步更新為新版定義，
-- 重跑 repo 內版本安全；舊備份版本會把金幣寫入路徑打開。
-- ============================================================
