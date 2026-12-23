-- 聊聊基地 v1.2.0：後台工具（整份貼上 Run 就好）
-- ============================================================
-- 用途：管理員後台新增七項（使用者 2026-12-23 批准全部
-- 建議；禁言／踢下線／封鎖先不用，本檔不做）：
--   1. 會員分頁顯示最後登入時間（台北時間＋相對時間）、
--      依最近登入排序，目前在線標示。
--   2. 派發金幣／消耗品給單一會員。
--   3. 全員禮物（approved 真人，排除測試帳號）。
--   4. 後台建立兌換序號（自訂／隨機、全站一次／每人
--      一次）、列出狀態、停用。
--   5. 管理員重設身分證 4 位數字（解鎖保留）。
--   6. 公告欄：發布／下架，玩家登入顯示一次。
--   7. 管理操作紀錄查詢。
-- 這份做什麼（冪等，可重跑，不刪資料）：
--   * redeem_codes 加 disabled_at／disabled_by，
--     redeem_code 全文重申加停用檢查（與總冊 B9 同步）。
--   * admin_list_members 全文重申回 last_seen_at／
--     is_test_account 並依最近登入排序（與總冊 B17 同步）。
--   * B21 全段：announcements／announcement_reads／
--     admin_operations 三表與派發／序號／重設／公告／
--     紀錄 RPC（與 backend-canonical v10 B21 同步）。
--   * backup_table_list 全文重申加三張新表（備份 19 表，
--     與總冊 B18 同步）。
-- 安全：所有 admin_* 後端驗 is_admin，非管理員一律
-- not_admin；派發寫 wallet_ledger＋admin_audit_log，
-- request_id 防連點重複；序號明碼只在建立回傳出現
-- 一次，重設新數字不進紀錄／帳本／回傳。
-- Edge Function member-auth 不用改、不用重新部署：
-- 重設後下次手動登入會同步 Auth 衍生密碼並重新加密
-- pin_cipher。已登入的舊 session 不會被踢下線。
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整份貼上
-- → Run（不要只貼一部分）。跑完看尾巴驗證結果截圖
-- 給明希。順序：先跑這份 SQL，再推送 v1.2.0 前端；
-- 前端先上也不會壞（新分頁顯示尚未啟用、公告靜默），
-- 但 SQL 跑完前新功能不算啟用。
-- ============================================================

-- 序號停用欄位（既有表補欄；B21 段也會再申一次）
alter table public.redeem_codes
  add column if not exists disabled_at timestamptz,
  add column if not exists disabled_by char(1)
    check (disabled_by ~ '^[A-Z]$');

-- redeem_code 全文重申（與總冊 B9 同步，含停用檢查）
create or replace function public.redeem_code(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_code text := public.normalize_redeem_code(p_code);
  r public.members%rowtype;
  c public.redeem_codes%rowtype;
  v_fails int;
  v_oldest timestamptz;
  v_new_slots int;
  v_items jsonb;
  v_next jsonb;
  g jsonb;
  e jsonb;
  v_found boolean;
  v_reason text;
begin
  if v_code = '' or char_length(v_code) > 64 then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  /* 鎖自己的會員列：同一人的兌換序列化，防猜計數不會
     被平行請求繞過；入帳也跟 spend/grant 互斥。 */
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  delete from public.redeem_attempts
   where created_at < now() - interval '30 days';

  select count(*), min(created_at) into v_fails, v_oldest
    from public.redeem_attempts
   where letter = r.letter and result = 'fail'
     and created_at > now() - interval '1 hour';
  if v_fails >= 10 then
    return jsonb_build_object(
      'ok', false, 'error', 'rate_limited',
      'retry_minutes', greatest(1, ceil(extract(epoch from
        (v_oldest + interval '1 hour' - now())) / 60)::int));
  end if;

  /* 鎖序號列：兩人同時兌換同一組也序列化，一次性只有
     先鎖到的成功；per_member 同一人平行送兩次，第二次
     會看到自己已在 redeem_redemptions 裡。 */
  select * into c from public.redeem_codes
   where code_hash = encode(digest(v_code, 'sha256'), 'hex')
   for update;
  if not found
     or (c.for_letter is not null and c.for_letter <> r.letter) then
    insert into public.redeem_attempts (letter, result)
    values (r.letter, 'fail');
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  if c.disabled_at is not null then
    /* 停用是管理員狀態、不是猜錯，不計防猜失敗次數 */
    return jsonb_build_object('ok', false, 'error', 'disabled');
  end if;
  if (c.mode = 'once' and c.used_at is not null)
     or exists (select 1 from public.redeem_redemptions
                 where code_id = c.id and letter = r.letter) then
    insert into public.redeem_attempts (letter, result)
    values (r.letter, 'fail');
    return jsonb_build_object('ok', false, 'error', 'already_used');
  end if;
  if c.expires_at is not null and c.expires_at <= now() then
    insert into public.redeem_attempts (letter, result)
    values (r.letter, 'fail');
    return jsonb_build_object('ok', false, 'error', 'expired');
  end if;

  /* 入帳前先檢查容量：放不下就不消耗兌換資格，清出
     空間（或找管理員）後同一組還能再兌換。 */
  if r.coins + c.coins > 999999999 then
    insert into public.redeem_attempts (letter, result)
    values (r.letter, 'blocked');
    return jsonb_build_object(
      'ok', false, 'error', 'overflow',
      'coins', r.coins, 'items', r.items);
  end if;
  select count(distinct g2->>'id') into v_new_slots
    from jsonb_array_elements(c.items) g2
   where not exists (
     select 1 from jsonb_array_elements(r.items) e2
      where e2->>'id' = g2->>'id');
  if jsonb_array_length(r.items) + v_new_slots > 30 then
    insert into public.redeem_attempts (letter, result)
    values (r.letter, 'blocked');
    return jsonb_build_object(
      'ok', false, 'error', 'backpack_full',
      'coins', r.coins, 'items', r.items);
  end if;

  /* 物品併進背包：同 id 疊數量（上限 9999，與 grant_item
     同規格），新 id 佔新格（格數已在上面檢查過）。 */
  v_items := r.items;
  for g in select value from jsonb_array_elements(c.items) loop
    v_found := false;
    v_next := '[]'::jsonb;
    for e in select value from jsonb_array_elements(v_items) loop
      if e->>'id' = g->>'id' and not v_found then
        v_found := true;
        v_next := v_next || jsonb_build_array(jsonb_set(
          e, '{qty}', to_jsonb(least(9999,
            coalesce((e->>'qty')::int, 0) + (g->>'qty')::int))));
      else
        v_next := v_next || jsonb_build_array(e);
      end if;
    end loop;
    if not v_found then
      v_next := v_next || jsonb_build_array(g);
    end if;
    v_items := v_next;
  end loop;

  update public.members
     set coins = coins + c.coins, items = v_items
   where letter = r.letter
   returning * into r;

  insert into public.redeem_redemptions (code_id, letter)
  values (c.id, r.letter);
  if c.mode = 'once' then
    update public.redeem_codes
       set used_by = r.letter, used_at = now()
     where id = c.id;
  end if;

  v_reason := left('兌換序號'
    || case when c.note <> '' then '：' || c.note else '' end, 60);
  if c.coins > 0 then
    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after, reason)
    values (r.letter, 'redeem_coins', c.coins, r.coins, v_reason);
  end if;
  for g in select value from jsonb_array_elements(c.items) loop
    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'redeem_item', 0, r.coins,
            g->>'id', (g->>'qty')::int, v_reason);
  end loop;

  insert into public.redeem_attempts (letter, result)
  values (r.letter, 'success');

  return jsonb_build_object(
    'ok', true, 'coins', r.coins, 'items', r.items,
    'granted_coins', c.coins, 'granted_items', c.items,
    'mode', c.mode);
end;
$$;

revoke execute on function public.redeem_code(text)
  from public, anon;
grant execute on function public.redeem_code(text)
  to authenticated;

-- admin_list_members 全文重申（與總冊 B17 同步，
-- 含最後登入與排序）
create or replace function public.admin_list_members()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  return jsonb_build_object('ok', true, 'members', coalesce((
    select jsonb_agg(jsonb_build_object(
             'letter', letter, 'nickname', nickname,
             'approved', approved, 'is_admin', is_admin,
             'coins', coins,
             'item_count', jsonb_array_length(items),
             'owned_count', jsonb_array_length(owned_slimes),
             'status', status,
             'admin_locked', admin_locked,
             'locked_until', locked_until,
             'fail_count', fail_count,
             'daily_lock_count', daily_lock_count,
             'room_locked', room_locked,
             'last_seen_at', last_seen_at,
             'is_test_account', is_test_account,
             'created_at', created_at)
           order by last_seen_at desc nulls last, letter)
      from public.members), '[]'::jsonb));
end;
$$;

revoke execute on function public.admin_list_members()
  from public, anon;
grant execute on function public.admin_list_members()
  to authenticated;

-- ------------------------------------------------------------
-- B21 後台工具（v1.2.0 新增；總冊第 3、7、12、14 類）
-- ------------------------------------------------------------
-- 做什麼（使用者 2026-12-23 批准全部建議；禁言／踢下線／
-- 封鎖明說先不用，本段不做）：
-- 1. 會員最後登入：admin_list_members 回 last_seen_at／
--    is_test_account，依最近登入排序（函數在 B17）；
--    admin_online_letters 只把前端 presence 的 uid 對回
--    英文供管理員標「目前在線」，不回 auth_uid。
-- 2. 派發金幣／消耗品給單人與全員禮物：後端驗管理員、
--    鎖會員列、寫 wallet_ledger（grant_coins／grant_item）
--    與 admin_audit_log；全員只給 approved 且非測試帳號
--    （含管理員自己），背包滿／達上限者跳過並回報名單。
-- 3. 後台建立／停用兌換序號：沿用 B9 create_redeem_code
--    與 redeem_code（停用檢查在 B9 redeem_code）；
--    資料庫仍只存序號雜湊，明碼只在建立回傳出現一次，
--    操作紀錄與防重複表都不存明碼。
-- 4. 重設身分證數字：只改 pin_hash（bcrypt）、清
--    pin_cipher 與鎖定計數；新數字不進 audit／帳本／
--    防重複表。Edge Function 不用改：下次手動登入時
--    member-auth 會同步 Auth 衍生密碼並重新加密
--    pin_cipher。已登入的舊 session 不會被踢下線。
-- 5. 公告欄：同時只一則 active，發布取代舊公告；
--    玩家登入讀未讀公告、關閉寫 announcement_reads，
--    同一則不重複跳；後台可發布／下架、看已讀人數。
-- 6. 管理操作紀錄：admin_list_audit 查最近操作；
--    admin_operations 以（管理員，request_id）防連點／
--    重送重複派發，結果不存序號明碼與新數字。
-- 已上線環境只需跑 assets/admin-tools.sql 整份，
-- 不必重跑 B＋C。所有 admin_* 開頭驗 admin_actor_letter，
-- 非管理員一律 not_admin 且不做任何事。
-- ------------------------------------------------------------

-- 序號停用欄位（B9 建表已含；既有表在這裡補）
alter table public.redeem_codes
  add column if not exists disabled_at timestamptz,
  add column if not exists disabled_by char(1)
    check (disabled_by ~ '^[A-Z]$');

-- 公告：同時只允許一則 active（partial unique index）
create table if not exists public.announcements (
  id             bigint generated always as identity primary key,
  body           text not null
                 check (char_length(btrim(body)) between 1 and 200),
  active         boolean not null default true,
  created_by     char(1) check (created_by ~ '^[A-Z]$'),
  created_at     timestamptz not null default now(),
  unpublished_at timestamptz,
  unpublished_by char(1) check (unpublished_by ~ '^[A-Z]$')
);
create unique index if not exists announcements_one_active_idx
  on public.announcements (active) where active;
create index if not exists announcements_created_idx
  on public.announcements (created_at desc, id desc);
alter table public.announcements enable row level security;
revoke all on table public.announcements from anon, authenticated;
grant select, insert, update, delete
  on table public.announcements to service_role;

-- 公告已讀：每人每則只記一次，關閉後不重複跳
create table if not exists public.announcement_reads (
  announcement_id bigint not null
                  references public.announcements (id)
                  on delete cascade,
  letter          char(1) not null
                  references public.members (letter)
                  on delete cascade,
  read_at         timestamptz not null default now(),
  primary key (announcement_id, letter)
);
alter table public.announcement_reads enable row level security;
revoke all on table public.announcement_reads
  from anon, authenticated;
grant select, insert, delete
  on table public.announcement_reads to service_role;

-- 防連點／重送：同一管理員同一 request_id 只執行一次。
-- result 只存可公開給管理員的摘要：不存序號明碼、
-- 不存重設的新數字、不存 pin_hash／pin_cipher。
create table if not exists public.admin_operations (
  actor_letter char(1) not null check (actor_letter ~ '^[A-Z]$'),
  request_id   text not null
               check (request_id ~ '^[A-Za-z0-9-]{8,80}$'),
  action       text not null,
  target       text not null default '',
  result       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  primary key (actor_letter, request_id)
);
create index if not exists admin_operations_created_idx
  on public.admin_operations (created_at desc);
alter table public.admin_operations enable row level security;
revoke all on table public.admin_operations
  from anon, authenticated;
grant select, insert, delete
  on table public.admin_operations to service_role;

-- 防重複起手（內部用）：同 request_id 先 advisory lock
-- 序列化；已完成就回舊結果，呼叫端比對 action／target
-- 後直接回傳，不再執行第二次。request_id 不合格回 error。
create or replace function public.admin_claim_operation(
  p_actor char(1), p_request_id text, p_action text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req text := btrim(coalesce(p_request_id, ''));
  o public.admin_operations%rowtype;
begin
  if v_req !~ '^[A-Za-z0-9-]{8,80}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    p_actor::text || ':' || v_req, 0));
  select * into o from public.admin_operations
   where actor_letter = p_actor and request_id = v_req;
  if found then
    return jsonb_build_object(
      'duplicate', true, 'action', o.action,
      'target', o.target, 'result', o.result);
  end if;
  return null;
end;
$$;

-- 防重複收尾（內部用）：成功才登記；失敗不登記，
-- 同一 request_id 修正後還能重試。
create or replace function public.admin_finish_operation(
  p_actor char(1), p_request_id text, p_action text,
  p_target text, p_result jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_operations
    (actor_letter, request_id, action, target, result)
  values (p_actor, btrim(p_request_id), p_action,
          left(coalesce(p_target, ''), 120),
          coalesce(p_result, '{}'::jsonb))
  on conflict (actor_letter, request_id) do nothing;
$$;

-- 派發核心（內部用）：鎖會員列後同交易入帳＋寫帳本。
-- 金幣達上限／背包滿／單格超 9999 回 error 不入帳；
-- 道具只認市集上架中的消耗品（kind='item' and active）。
create or replace function public.admin_apply_grant(
  p_letter char(1), p_kind text, p_item_id text,
  p_qty bigint, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  c public.shop_catalog%rowtype;
  v_items jsonb;
  v_next jsonb;
  e jsonb;
  v_found boolean := false;
  v_reason text := left(
    case when btrim(coalesce(p_note, '')) = ''
         then '管理員派發'
         else '管理員派發：' || btrim(p_note) end, 60);
begin
  if p_kind is null or p_kind not in ('coin', 'item')
     or p_qty is null or p_qty < 1
     or (p_kind = 'coin' and p_qty > 999999999)
     or (p_kind = 'item' and p_qty > 9999) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_kind = 'item' then
    select * into c from public.shop_catalog
     where kind = 'item' and item_id = p_item_id and active;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
  end if;
  select * into r from public.members
   where letter = p_letter for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if not r.approved then
    return jsonb_build_object(
      'ok', false, 'error', 'not_approved_target');
  end if;
  if p_kind = 'coin' then
    if r.coins + p_qty > 999999999 then
      return jsonb_build_object(
        'ok', false, 'error', 'overflow',
        'letter', r.letter, 'nickname', r.nickname);
    end if;
    update public.members set coins = coins + p_qty
     where letter = r.letter returning * into r;
    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after, reason)
    values (r.letter, 'grant_coins', p_qty, r.coins, v_reason);
    return jsonb_build_object(
      'ok', true, 'letter', r.letter, 'nickname', r.nickname,
      'kind', 'coin', 'qty', p_qty, 'balance_after', r.coins);
  end if;
  v_next := '[]'::jsonb;
  for e in select value from jsonb_array_elements(r.items) loop
    if e->>'id' = c.item_id and not v_found then
      v_found := true;
      if coalesce((e->>'qty')::int, 0) + p_qty > 9999 then
        return jsonb_build_object(
          'ok', false, 'error', 'overflow',
          'letter', r.letter, 'nickname', r.nickname);
      end if;
      v_next := v_next || jsonb_build_array(jsonb_set(
        e, '{qty}', to_jsonb(
          coalesce((e->>'qty')::int, 0) + p_qty::int)));
    else
      v_next := v_next || jsonb_build_array(e);
    end if;
  end loop;
  if not v_found then
    if jsonb_array_length(r.items) >= 30 then
      return jsonb_build_object(
        'ok', false, 'error', 'backpack_full',
        'letter', r.letter, 'nickname', r.nickname);
    end if;
    v_next := v_next || jsonb_build_array(jsonb_build_object(
      'id', c.item_id, 'name', left(c.name, 12),
      'icon', left(c.icon, 4), 'qty', p_qty::int));
  end if;
  v_items := public.clean_wallet_items(v_next);
  update public.members set items = v_items
   where letter = r.letter returning * into r;
  insert into public.wallet_ledger
    (letter, kind, coin_delta, balance_after,
     item_id, item_qty, reason)
  values (r.letter, 'grant_item', 0, r.coins,
          c.item_id, p_qty::int, v_reason);
  return jsonb_build_object(
    'ok', true, 'letter', r.letter, 'nickname', r.nickname,
    'kind', 'item', 'item_id', c.item_id, 'item_name', c.name,
    'qty', p_qty, 'balance_after', r.coins);
end;
$$;

-- 管理員：在線標示。前端把 presence 看到的 uid 送來，
-- 後端只回對應英文（不回 auth_uid）；查不到就不標，
-- 前端只顯示最後登入，不假裝在線。
create or replace function public.admin_online_letters(
  p_uids jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_uids is null or jsonb_typeof(p_uids) <> 'array'
     or jsonb_array_length(p_uids) > 100 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  return jsonb_build_object('ok', true, 'letters', coalesce((
    select jsonb_agg(letter order by letter)
      from public.members
     where approved and auth_uid is not null
       and auth_uid::text in (
         select value #>> '{}'
           from jsonb_array_elements(p_uids)
          where value #>> '{}' ~
            '^[0-9a-fA-F-]{36}$')), '[]'::jsonb));
end;
$$;

-- 管理員：派發金幣／消耗品給單一會員（防連點）
create or replace function public.admin_grant_member(
  p_letter text, p_kind text, p_item_id text,
  p_qty bigint, p_note text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_letter text := upper(btrim(coalesce(p_letter, '')));
  v_claim jsonb;
  v_result jsonb;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_letter !~ '^[A-Z]$'
     or char_length(coalesce(p_note, '')) > 60 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'grant_member');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'grant_member'
       or v_claim->>'target' <> v_letter then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  v_result := public.admin_apply_grant(
    v_letter::char(1), p_kind, p_item_id, p_qty, p_note);
  if not coalesce((v_result->>'ok')::boolean, false) then
    return v_result;
  end if;
  perform public.admin_log(v_actor, 'grant_member', v_letter,
    jsonb_build_object(
      'nickname', v_result->>'nickname',
      'kind', p_kind, 'item_id', p_item_id,
      'item_name', v_result->>'item_name',
      'qty', p_qty, 'note', left(coalesce(p_note, ''), 60)));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'grant_member', v_letter, v_result);
  return v_result;
end;
$$;

-- 管理員：全員禮物。只給 approved 且非測試帳號（含
-- 管理員自己）；逐人入帳寫帳本，放不下的人跳過並
-- 回報，不因一人背包滿就全員都拿不到。
create or replace function public.admin_grant_all(
  p_kind text, p_item_id text, p_qty bigint,
  p_note text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_claim jsonb;
  v_result jsonb;
  v_one jsonb;
  v_eligible int := 0;
  v_done jsonb := '[]'::jsonb;
  v_skipped jsonb := '[]'::jsonb;
  m record;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_kind is null or p_kind not in ('coin', 'item')
     or p_qty is null or p_qty < 1
     or (p_kind = 'coin' and p_qty > 999999999)
     or (p_kind = 'item' and p_qty > 9999)
     or char_length(coalesce(p_note, '')) > 60 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_kind = 'item' and not exists (
       select 1 from public.shop_catalog
        where kind = 'item' and item_id = p_item_id and active) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'grant_all');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'grant_all'
       or v_claim->>'target' <> 'all' then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  for m in
    select letter, nickname from public.members
     where approved and not is_test_account
     order by letter
  loop
    v_eligible := v_eligible + 1;
    v_one := public.admin_apply_grant(
      m.letter, p_kind, p_item_id, p_qty, p_note);
    if coalesce((v_one->>'ok')::boolean, false) then
      v_done := v_done || jsonb_build_array(jsonb_build_object(
        'letter', m.letter, 'nickname', m.nickname));
    else
      v_skipped := v_skipped || jsonb_build_array(
        jsonb_build_object(
          'letter', m.letter, 'nickname', m.nickname,
          'error', v_one->>'error'));
    end if;
  end loop;
  v_result := jsonb_build_object(
    'ok', true, 'kind', p_kind, 'item_id', p_item_id,
    'qty', p_qty, 'eligible', v_eligible,
    'succeeded', jsonb_array_length(v_done),
    'done', v_done, 'skipped', v_skipped);
  perform public.admin_log(v_actor, 'grant_all', 'all',
    jsonb_build_object(
      'kind', p_kind, 'item_id', p_item_id, 'qty', p_qty,
      'eligible', v_eligible,
      'succeeded', jsonb_array_length(v_done),
      'skipped', v_skipped,
      'note', left(coalesce(p_note, ''), 60)));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'grant_all', 'all', v_result);
  return v_result;
end;
$$;

-- 管理員：重設身分證數字。只寫 pin_hash、清 pin_cipher
-- 與鎖定計數；新數字不進 audit／防重複表／回傳。
-- Edge Function 不用改：下次手動登入 member-auth 同步
-- Auth 衍生密碼並重新加密 pin_cipher。
create or replace function public.admin_reset_pin(
  p_letter text, p_pin text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_letter text := upper(btrim(coalesce(p_letter, '')));
  v_claim jsonb;
  v_result jsonb;
  r public.members%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_letter !~ '^[A-Z]$'
     or coalesce(p_pin, '') !~ '^[0-9]{4}$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'reset_pin');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'reset_pin'
       or v_claim->>'target' <> v_letter then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  update public.members
     set pin_hash = extensions.crypt(
           p_pin, extensions.gen_salt('bf', 8)),
         pin_cipher = null,
         fail_count = 0,
         locked_until = null,
         daily_lock_count = 0,
         daily_lock_date = null,
         admin_locked = false
   where letter = v_letter::char(1)
   returning * into r;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  v_result := jsonb_build_object(
    'ok', true, 'letter', r.letter, 'nickname', r.nickname);
  perform public.admin_log(v_actor, 'reset_pin', v_letter,
    jsonb_build_object('nickname', r.nickname));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'reset_pin', v_letter, v_result);
  return v_result;
end;
$$;

-- 管理員：建立兌換序號（自訂或隨機、金幣或消耗品、
-- 全站一次或每人一次）。沿用 B9 create_redeem_code；
-- 明碼只在這次回傳，audit／防重複表不存明碼。
create or replace function public.admin_create_redeem_code(
  p_code text, p_mode text, p_kind text, p_item_id text,
  p_qty bigint, p_note text, p_expires_days int,
  p_for_letter text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_mode text := lower(btrim(coalesce(p_mode, 'once')));
  v_code text := nullif(btrim(coalesce(p_code, '')), '');
  v_target text;
  v_claim jsonb;
  v_result jsonb;
  v_saved jsonb;
  c public.shop_catalog%rowtype;
  v_items jsonb := '[]'::jsonb;
  v_coins int := 0;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_mode not in ('once', 'per_member')
     or p_kind is null or p_kind not in ('coin', 'item')
     or p_qty is null or p_qty < 1
     or (p_kind = 'coin' and p_qty > 999999999)
     or (p_kind = 'item' and p_qty > 9999)
     or char_length(coalesce(p_note, '')) > 60
     or (p_expires_days is not null
         and (p_expires_days < 1 or p_expires_days > 3650)) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if p_kind = 'coin' then
    v_coins := p_qty::int;
  else
    select * into c from public.shop_catalog
     where kind = 'item' and item_id = p_item_id and active;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
    v_items := jsonb_build_array(jsonb_build_object(
      'id', c.item_id, 'name', left(c.name, 12),
      'icon', left(c.icon, 4), 'qty', p_qty::int));
  end if;
  v_target := v_mode || ':' || p_kind || ':'
    || coalesce(p_item_id, 'coins') || ':' || p_qty::text;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'create_redeem_code');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'create_redeem_code'
       or v_claim->>'target' <> v_target then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  v_result := public.create_redeem_code(
    p_coins => v_coins,
    p_items => v_items,
    p_note => left(coalesce(p_note, ''), 60),
    p_expires_days => p_expires_days,
    p_for_letter => nullif(
      upper(btrim(coalesce(p_for_letter, ''))), ''),
    p_code => v_code,
    p_mode => v_mode);
  if not coalesce((v_result->>'ok')::boolean, false) then
    return v_result;
  end if;
  perform public.admin_log(
    v_actor, 'create_redeem_code',
    'code:' || (v_result->>'id'),
    jsonb_build_object(
      'mode', v_mode, 'kind', p_kind, 'item_id', p_item_id,
      'qty', p_qty, 'note', left(coalesce(p_note, ''), 60),
      'for_letter', v_result->>'for_letter',
      'expires_at', v_result->>'expires_at'));
  v_saved := (v_result - 'code')
    || jsonb_build_object('code_hidden', true);
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'create_redeem_code',
    v_target, v_saved);
  return v_result;
end;
$$;

-- 管理員：序號清單與狀態（不回明碼／雜湊）
create or replace function public.admin_list_redeem_codes()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  return jsonb_build_object('ok', true, 'codes', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', c.id, 'mode', c.mode, 'coins', c.coins,
             'items', c.items, 'note', c.note,
             'for_letter', c.for_letter,
             'expires_at', c.expires_at,
             'used_by', c.used_by, 'used_at', c.used_at,
             'disabled_at', c.disabled_at,
             'created_at', c.created_at,
             'claimed', (select count(*)
                           from public.redeem_redemptions rr
                          where rr.code_id = c.id),
             'status', case
               when c.disabled_at is not null then 'disabled'
               when c.mode = 'once' and c.used_at is not null
                 then 'used'
               when c.expires_at is not null
                    and c.expires_at <= now() then 'expired'
               else 'active' end)
           order by c.id desc)
      from (select * from public.redeem_codes
             order by id desc limit 100) c), '[]'::jsonb));
end;
$$;

-- 管理員：停用序號（已領到的人不受影響）
create or replace function public.admin_disable_redeem_code(
  p_id bigint, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_target text := 'code:' || coalesce(p_id::text, '');
  v_claim jsonb;
  v_result jsonb;
  c public.redeem_codes%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_id is null or p_id < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'disable_redeem_code');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'disable_redeem_code'
       or v_claim->>'target' <> v_target then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  select * into c from public.redeem_codes
   where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if c.disabled_at is null then
    update public.redeem_codes
       set disabled_at = now(), disabled_by = v_actor
     where id = p_id returning * into c;
    perform public.admin_log(
      v_actor, 'disable_redeem_code', v_target,
      jsonb_build_object('note', c.note, 'mode', c.mode));
  end if;
  v_result := jsonb_build_object(
    'ok', true, 'id', c.id, 'status', 'disabled',
    'disabled_at', c.disabled_at);
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'disable_redeem_code',
    v_target, v_result);
  return v_result;
end;
$$;

-- 玩家：讀目前公告（未讀才回，登入顯示一次）
create or replace function public.get_my_announcement()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  a public.announcements%rowtype;
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object(
      'ok', false, 'error', 'not_approved');
  end if;
  select * into a from public.announcements
   where active
     and not exists (
       select 1 from public.announcement_reads r
        where r.announcement_id = announcements.id
          and r.letter = v_letter)
   order by created_at desc, id desc limit 1;
  if not found then
    return jsonb_build_object(
      'ok', true, 'announcement', null);
  end if;
  return jsonb_build_object('ok', true, 'announcement',
    jsonb_build_object(
      'id', a.id, 'body', a.body, 'created_at', a.created_at));
end;
$$;

-- 玩家：公告關閉寫已讀（同一則不重複跳）
create or replace function public.ack_announcement(p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object(
      'ok', false, 'error', 'not_approved');
  end if;
  if p_id is null or not exists (
       select 1 from public.announcements where id = p_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  insert into public.announcement_reads
    (announcement_id, letter)
  values (p_id, v_letter)
  on conflict (announcement_id, letter) do nothing;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

-- 管理員：公告清單（含已讀人數）
create or replace function public.admin_list_announcements()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  return jsonb_build_object(
    'ok', true, 'announcements', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', a.id, 'body', a.body, 'active', a.active,
             'created_by', a.created_by,
             'created_at', a.created_at,
             'unpublished_at', a.unpublished_at,
             'read_count', (select count(*)
                              from public.announcement_reads r
                             where r.announcement_id = a.id))
           order by a.id desc)
      from (select * from public.announcements
             order by id desc limit 30) a), '[]'::jsonb));
end;
$$;

-- 管理員：發布公告（取代目前公告，舊的自動下架）
create or replace function public.admin_publish_announcement(
  p_body text, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_body text := btrim(coalesce(p_body, ''));
  v_claim jsonb;
  v_result jsonb;
  a public.announcements%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if char_length(v_body) < 1 or char_length(v_body) > 200 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'publish_announcement');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'publish_announcement'
       or v_claim->>'target' <> 'announcement' then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'announcements:active', 0));
  update public.announcements
     set active = false, unpublished_at = now(),
         unpublished_by = v_actor
   where active;
  insert into public.announcements (body, active, created_by)
  values (v_body, true, v_actor)
  returning * into a;
  v_result := jsonb_build_object(
    'ok', true, 'id', a.id, 'body', a.body,
    'created_at', a.created_at);
  perform public.admin_log(
    v_actor, 'publish_announcement',
    'announcement:' || a.id::text,
    jsonb_build_object('body', v_body));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'publish_announcement',
    'announcement', v_result);
  return v_result;
end;
$$;

-- 管理員：下架公告
create or replace function public.admin_unpublish_announcement(
  p_id bigint, p_request_id text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_target text := 'announcement:' || coalesce(p_id::text, '');
  v_claim jsonb;
  v_result jsonb;
  a public.announcements%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_id is null or p_id < 1 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'unpublish_announcement');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'unpublish_announcement'
       or v_claim->>'target' <> v_target then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  perform pg_advisory_xact_lock(hashtextextended(
    'announcements:active', 0));
  select * into a from public.announcements
   where id = p_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  if a.active then
    update public.announcements
       set active = false, unpublished_at = now(),
           unpublished_by = v_actor
     where id = p_id returning * into a;
    perform public.admin_log(
      v_actor, 'unpublish_announcement', v_target,
      jsonb_build_object('body', a.body));
  end if;
  v_result := jsonb_build_object(
    'ok', true, 'id', a.id, 'active', false);
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'unpublish_announcement',
    v_target, v_result);
  return v_result;
end;
$$;

-- 管理員：操作紀錄（派發／全員禮物／序號／重設／公告
-- 與既有改市集／解鎖／備份；不含新數字與序號明碼）
create or replace function public.admin_list_audit(
  p_limit int default 50)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_limit int := least(100, greatest(1, coalesce(p_limit, 50)));
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  return jsonb_build_object('ok', true, 'audit', coalesce((
    select jsonb_agg(jsonb_build_object(
             'actor_letter', actor_letter, 'action', action,
             'target', target, 'detail', detail,
             'created_at', created_at)
           order by created_at desc, id desc)
      from (select * from public.admin_audit_log
             order by created_at desc, id desc
             limit v_limit) a), '[]'::jsonb));
end;
$$;

-- B21 權限：admin_*／公告玩家 RPC 給 authenticated
-- （函數內驗管理員／核准），內部函數前端不能直接呼叫
revoke execute on function public.admin_claim_operation(char, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_claim_operation(char, text, text)
  to service_role;
revoke execute on function public.admin_finish_operation(char, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_finish_operation(char, text, text, text, jsonb)
  to service_role;
revoke execute on function public.admin_apply_grant(char, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.admin_apply_grant(char, text, text, bigint, text)
  to service_role;
revoke execute on function public.admin_online_letters(jsonb)
  from public, anon;
grant execute on function public.admin_online_letters(jsonb)
  to authenticated;
revoke execute on function public.admin_grant_member(text, text, text, bigint, text, text)
  from public, anon;
grant execute on function public.admin_grant_member(text, text, text, bigint, text, text)
  to authenticated;
revoke execute on function public.admin_grant_all(text, text, bigint, text, text)
  from public, anon;
grant execute on function public.admin_grant_all(text, text, bigint, text, text)
  to authenticated;
revoke execute on function public.admin_reset_pin(text, text, text)
  from public, anon;
grant execute on function public.admin_reset_pin(text, text, text)
  to authenticated;
revoke execute on function public.admin_create_redeem_code(text, text, text, text, bigint, text, int, text, text)
  from public, anon;
grant execute on function public.admin_create_redeem_code(text, text, text, text, bigint, text, int, text, text)
  to authenticated;
revoke execute on function public.admin_list_redeem_codes()
  from public, anon;
grant execute on function public.admin_list_redeem_codes()
  to authenticated;
revoke execute on function public.admin_disable_redeem_code(bigint, text)
  from public, anon;
grant execute on function public.admin_disable_redeem_code(bigint, text)
  to authenticated;
revoke execute on function public.get_my_announcement()
  from public, anon;
grant execute on function public.get_my_announcement()
  to authenticated;
revoke execute on function public.ack_announcement(bigint)
  from public, anon;
grant execute on function public.ack_announcement(bigint)
  to authenticated;
revoke execute on function public.admin_list_announcements()
  from public, anon;
grant execute on function public.admin_list_announcements()
  to authenticated;
revoke execute on function public.admin_publish_announcement(text, text)
  from public, anon;
grant execute on function public.admin_publish_announcement(text, text)
  to authenticated;
revoke execute on function public.admin_unpublish_announcement(bigint, text)
  from public, anon;
grant execute on function public.admin_unpublish_announcement(bigint, text)
  to authenticated;
revoke execute on function public.admin_list_audit(int)
  from public, anon;
grant execute on function public.admin_list_audit(int)
  to authenticated;


-- backup_table_list 全文重申（與總冊 B18 同步，
-- 備份加公告／已讀／防重複三表，共 19 表）
create or replace function public.backup_table_list()
returns text[]
language sql
immutable
as $$
  select array[
    'members', 'auth_guard', 'shop_catalog', 'messages',
    'wallet_ledger', 'redeem_codes', 'redeem_redemptions',
    'redeem_attempts', 'room_placements', 'room_guests',
    'room_guestbook', 'member_trees', 'member_water',
    'npc_encounters', 'npc_interactions', 'admin_audit_log',
    'announcements', 'announcement_reads', 'admin_operations'];
$$;

revoke execute on function public.backup_table_list()
  from public, anon, authenticated;
grant execute on function public.backup_table_list()
  to service_role;

-- ============================================================
-- 尾巴驗證（截圖給明希）：每列都應是 ✅；
-- 出現 ⚠️ 先不要推送前端，截圖看哪一項沒定案。
-- ============================================================
select "檢查", "結果" from (values
  ('公告／已讀／防重複三表存在',
    case when to_regclass('public.announcements') is not null
          and to_regclass('public.announcement_reads') is not null
          and to_regclass('public.admin_operations') is not null
      then '✅' else '⚠️ 有表沒建好' end),
  ('序號停用欄位存在',
    case when exists (select 1
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'redeem_codes'
             and column_name in ('disabled_at', 'disabled_by')
           group by table_name having count(*) = 2)
      then '✅' else '⚠️ 停用欄位不存在' end),
  ('後台工具函數齊全',
    case when exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('admin_online_letters',
               'admin_grant_member', 'admin_grant_all',
               'admin_reset_pin', 'admin_create_redeem_code',
               'admin_list_redeem_codes',
               'admin_disable_redeem_code',
               'get_my_announcement', 'ack_announcement',
               'admin_list_announcements',
               'admin_publish_announcement',
               'admin_unpublish_announcement',
               'admin_list_audit')
           group by pronamespace having count(*) = 13)
      then '✅' else '⚠️ 有函數沒建好' end),
  ('anon 不能呼叫派發／重設／公告',
    case when has_function_privilege('anon',
           'public.admin_grant_member(text,text,text,bigint,text,text)',
           'execute')
          or has_function_privilege('anon',
           'public.admin_reset_pin(text,text,text)', 'execute')
          or has_function_privilege('anon',
           'public.get_my_announcement()', 'execute')
      then '⚠️ anon 能呼叫後台工具' else '✅' end),
  ('authenticated 不能繞過管理員驗證',
    case when has_function_privilege('authenticated',
           'public.admin_apply_grant(char,text,text,bigint,text)',
           'execute')
          or has_function_privilege('authenticated',
           'public.admin_claim_operation(char,text,text)',
           'execute')
          or has_function_privilege('authenticated',
           'public.create_redeem_code(int,jsonb,text,int,text,text,text)',
           'execute')
      then '⚠️ 前端能直接派發或建序號' else '✅' end),
  ('公告同時只一則 active（唯一索引）',
    case when exists (select 1 from pg_indexes
           where schemaname = 'public'
             and indexname = 'announcements_one_active_idx')
      then '✅' else '⚠️ 唯一索引不存在' end),
  ('備份清單含新三表（共 19 表）',
    case when public.backup_table_list() @>
           array['announcements', 'announcement_reads',
                 'admin_operations']
          and array_length(public.backup_table_list(), 1) = 19
      then '✅' else '⚠️ 備份清單未更新' end),
  ('目前公告則數（0 或 1）',
    (select count(*)::text from public.announcements
      where active)),
  ('members 筆數（跑前後應相同）',
    (select count(*)::text from public.members))
) as v("檢查", "結果");
