-- ============================================================
-- 大廳聊天室：兌換序號（自訂或隨機，一次性／每人一次）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天紀錄，
--       已產生的序號與兌換紀錄不會被清掉。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、clean_wallet_items、wallet_ledger 帳本都在
--    那份），再跑這份，最後推送新版前端。先推前端也沒
--    關係：個人資料的兌換區會顯示「尚未啟用」，補跑這份
--    SQL 後立刻就能用，不必再推一次前端。
--
-- 做什麼：
-- 1. redeem_codes 序號表：只存序號的 SHA-256 雜湊，不存
--    明碼——後台被看光也拿不到還沒用的序號；代價是序號
--    弄丟找不回來，只能作廢重發一組（見檔尾範例）。
-- 2. create_redeem_code(...) 產生序號（僅 service_role，
--    也就是管理員在 SQL Editor 執行）：
--    * 序號文字可自訂任意文字（含中文），不強制格式；
--      不給 p_code 就由系統隨機產生 12 碼。
--    * 兩種模式，產生時用 p_mode 選：
--        'once'       一次性：全站只能領一次，誰先兌換
--                     誰拿走，之後所有人都不能再用。
--        'per_member' 每人一次：每張身分證各領一次，
--                     適合節日／活動序號全員發放。
--    * 可綁金幣＋物品、可設到期天數、可指定只有某個
--      英文能兌換（for_letter）。
--    * 好記的自訂序號別人也猜得到：私人用途（搬背包、
--      補償）建議用隨機產生，或自訂難猜的文字並指定
--      for_letter；公開活動序號用 per_member＋到期天數。
-- 3. redeem_code(序號) 兌換（authenticated，個人資料卡
--    呼叫）：不分大小寫、忽略空白與連字號；身分只認
--    通行證 auth.uid()，前端指定不了別人；序號列與
--    會員列都鎖列後在同一個交易內驗證、入帳、記錄
--    兌換——兩個人同時搶同一組一次性序號只有一個
--    成功，同一人重複兌換 per_member 序號也會被擋。
--    背包滿／金幣達上限時不消耗兌換資格，清出空間後
--    還能再兌換。
-- 4. 防猜：同一人 1 小時內兌換失敗 10 次就暫停兌換
--    （redeem_attempts 紀錄，成功／失敗／被擋都留痕）。
-- 5. 入帳寫進 wallet_ledger 帳本（kind = redeem_coins /
--    redeem_item），跟 grant/spend 同一本帳可查；
--    redeem_redemptions 記每組序號被誰領過。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 序號表＋兌換紀錄表（前端角色完全碰不到）
-- ------------------------------------------------------------
create table if not exists public.redeem_codes (
  id         bigint generated always as identity primary key,
  code_hash  text not null unique
               check (code_hash ~ '^[0-9a-f]{64}$'),
  mode       text not null default 'once'
               check (mode in ('once', 'per_member')),
  coins      bigint not null default 0
               check (coins between 0 and 999999999),
  items      jsonb not null default '[]'::jsonb
               check (jsonb_typeof(items) = 'array'),
  note       text not null default '',
  for_letter char(1) check (for_letter ~ '^[A-Z]$'),
  expires_at timestamptz,
  used_by    char(1) check (used_by ~ '^[A-Z]$'),
  used_at    timestamptz,
  created_at timestamptz not null default now()
);
-- 舊版已建表時補 mode 欄位（舊序號一律視為一次性）
alter table public.redeem_codes
  add column if not exists mode text not null default 'once'
    check (mode in ('once', 'per_member'));
alter table public.redeem_codes enable row level security;
revoke all on table public.redeem_codes from anon, authenticated;
grant select, insert, update, delete
  on table public.redeem_codes to service_role;

-- 誰領過哪組序號（per_member 靠這張擋同人重複領；
-- 一次性也記，方便查是誰領走的）
create table if not exists public.redeem_redemptions (
  code_id     bigint not null
                references public.redeem_codes (id)
                on delete cascade,
  letter      char(1) not null check (letter ~ '^[A-Z]$'),
  redeemed_at timestamptz not null default now(),
  primary key (code_id, letter)
);
alter table public.redeem_redemptions enable row level security;
revoke all on table public.redeem_redemptions
  from anon, authenticated;
grant select, insert, delete
  on table public.redeem_redemptions to service_role;

-- 兌換嘗試紀錄（防猜計數＋稽核，同樣只有後端能碰）
create table if not exists public.redeem_attempts (
  id         bigint generated always as identity primary key,
  letter     char(1) not null check (letter ~ '^[A-Z]$'),
  result     text not null check (result in
               ('success', 'fail', 'blocked')),
  created_at timestamptz not null default now()
);
create index if not exists redeem_attempts_letter_idx
  on public.redeem_attempts (letter, created_at desc);
alter table public.redeem_attempts enable row level security;
revoke all on table public.redeem_attempts from anon, authenticated;
grant select, insert, delete
  on table public.redeem_attempts to service_role;

-- 帳本 kind 放行兌換的兩種（coins-security.sql 建的約束）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- 序號正規化：建立與兌換共用同一套，保證比對一致。
-- 不分大小寫，忽略所有空白（半形／全形／不換行）與
-- 連字號（半形／全形），所以「聖誕 快樂」「WELCOME-2026」
-- 「welcome2026」怎麼打都對得上。
-- ------------------------------------------------------------
create or replace function public.normalize_redeem_code(p_code text)
returns text
language sql
immutable
set search_path = public
as $$
  select upper(replace(replace(replace(
    regexp_replace(coalesce(p_code, ''), '[[:space:]-]', '', 'g'),
    chr(12288), ''),   -- 全形空白
    chr(160), ''),     -- 不換行空白
    chr(65293), ''));  -- 全形連字號
$$;

revoke execute on function public.normalize_redeem_code(text)
  from public, anon, authenticated;
grant execute on function public.normalize_redeem_code(text)
  to service_role;

-- ------------------------------------------------------------
-- 2. 產生序號（僅 service_role：管理員在 SQL Editor 執行）
--    p_code 給了就用自訂文字（任意文字含中文，最多 64 字，
--    正規化後不能是空的）；不給就隨機產生 12 碼。
--    p_mode：'once'（預設，全站一次）或
--            'per_member'（每張身分證各一次）。
--    回傳的 code 只出現這一次，請立刻抄下來給對方；
--    資料庫只存雜湊，之後查不到明碼。同一組文字（正規化
--    後）不能重複建立，包含已經用過的——要重發先刪舊列。
--    範例見檔尾。
-- ------------------------------------------------------------
drop function if exists public.create_redeem_code(
  int, jsonb, text, int, text);
drop function if exists public.create_redeem_code(
  int, jsonb, text, int, text, text);

create or replace function public.create_redeem_code(
  p_coins int default 0,
  p_items jsonb default '[]'::jsonb,
  p_note text default '',
  p_expires_days int default null,
  p_for_letter text default null,
  p_code text default null,
  p_mode text default 'once')
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_items jsonb;
  v_for_text text;
  v_for char(1);
  v_mode text := lower(btrim(coalesce(p_mode, 'once')));
  v_expires timestamptz;
  v_code text;
  v_norm text;
  v_bytes bytea;
  v_id bigint;
  i int;
  attempt int;
begin
  if p_coins is null or p_coins < 0 or p_coins > 999999999
     or (p_expires_days is not null
         and (p_expires_days < 1 or p_expires_days > 3650))
     or v_mode not in ('once', 'per_member') then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  /* 物品過同一道清洗（最多 30 格、欄位長度、qty 範圍），
     且每件都要有 id（兌換時靠 id 併進背包） */
  v_items := public.clean_wallet_items(coalesce(p_items, '[]'::jsonb));
  if exists (select 1 from jsonb_array_elements(v_items) e
              where coalesce(e->>'id', '') = '') then
    return jsonb_build_object('ok', false, 'error', 'invalid_item');
  end if;
  if p_coins = 0 and jsonb_array_length(v_items) = 0 then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;

  /* 先用 text 驗證再轉 char(1)：直接指派會把 'GM' 截斷
     成 'G'，序號就指定給錯的人了 */
  v_for_text := nullif(upper(btrim(coalesce(p_for_letter, ''))), '');
  if v_for_text is not null then
    if v_for_text !~ '^[A-Z]$' then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    v_for := v_for_text::char(1);
    if not exists (select 1 from public.members where letter = v_for) then
      return jsonb_build_object('ok', false, 'error', 'not_found');
    end if;
  end if;

  v_expires := case when p_expires_days is null then null
                    else now() + make_interval(days => p_expires_days)
               end;

  /* 自訂序號：任意文字，正規化後 1..64 字 */
  if p_code is not null then
    v_norm := public.normalize_redeem_code(p_code);
    if v_norm = '' or char_length(v_norm) > 64 then
      return jsonb_build_object('ok', false, 'error', 'invalid_code');
    end if;
    begin
      insert into public.redeem_codes
        (code_hash, mode, coins, items, note, for_letter, expires_at)
      values (
        encode(digest(v_norm, 'sha256'), 'hex'),
        v_mode, p_coins, v_items, left(coalesce(p_note, ''), 60),
        v_for, v_expires)
      returning id into v_id;
    exception when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'code_taken');
    end;
    return jsonb_build_object(
      'ok', true, 'id', v_id, 'code', btrim(p_code), 'mode', v_mode,
      'coins', p_coins, 'items', v_items,
      'for_letter', v_for, 'expires_at', v_expires);
  end if;

  /* 隨機序號：12 碼、32 字元集（避開 I/O/0/1），隨機
     byte & 31 無偏。撞號（機率極低）就重抽，最多 20 次。
     顯示用空白分段，兌換時空白本來就會被忽略。 */
  for attempt in 1..20 loop
    v_code := '';
    v_bytes := gen_random_bytes(12);
    for i in 0..11 loop
      v_code := v_code
        || substr(v_alphabet, (get_byte(v_bytes, i) & 31) + 1, 1);
    end loop;
    begin
      insert into public.redeem_codes
        (code_hash, mode, coins, items, note, for_letter, expires_at)
      values (
        encode(digest(v_code, 'sha256'), 'hex'),
        v_mode, p_coins, v_items, left(coalesce(p_note, ''), 60),
        v_for, v_expires)
      returning id into v_id;
      return jsonb_build_object(
        'ok', true, 'id', v_id,
        'code', substr(v_code, 1, 4) || ' ' || substr(v_code, 5, 4)
                || ' ' || substr(v_code, 9, 4),
        'mode', v_mode,
        'coins', p_coins, 'items', v_items,
        'for_letter', v_for, 'expires_at', v_expires);
    exception when unique_violation then
      /* 撞號，重抽一組 */
    end;
  end loop;
  return jsonb_build_object('ok', false, 'error', 'generate_failed');
end;
$$;

revoke execute on function public.create_redeem_code(
  int, jsonb, text, int, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_redeem_code(
  int, jsonb, text, int, text, text, text)
  to service_role;

-- ------------------------------------------------------------
-- 3. 兌換序號（authenticated：登入者在個人資料卡呼叫）
--    回傳 {ok, coins, items, granted_coins, granted_items}
--    或 {ok:false, error}：invalid_code / already_used /
--    expired / backpack_full / overflow / rate_limited /
--    not_approved。指定給別人的序號一律回 invalid_code，
--    不讓撿到序號的人確認這組是真的。
-- ------------------------------------------------------------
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

-- ============================================================
-- 管理員操作範例（在 SQL Editor 執行）
--
-- 產生序號（回傳的 code 抄下來給對方，只出現這一次；
-- 兌換不分大小寫、空白與連字號可省略）：
--   -- 自訂中文序號，每人各領一次，7 天內有效（活動用）：
--   select public.create_redeem_code(
--     p_code => '聖誕快樂', p_mode => 'per_member',
--     p_coins => 500, p_note => '聖誕活動', p_expires_days => 7);
--   -- 自訂序號，一次性（預設），任何人先兌換先拿：
--   select public.create_redeem_code(
--     p_code => 'welcome2026', p_coins => 300, p_note => '新人禮');
--   -- 隨機序號（不給 p_code），指定只有 M 能兌換、
--   -- 永不過期，金幣＋物品：
--   select public.create_redeem_code(
--     p_coins => 1200,
--     p_items => '[{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}]'::jsonb,
--     p_note => '補償', p_for_letter => 'M');
--   模式 p_mode 不給就是 'once'；'per_member' 是每張
--   身分證各領一次。好記的自訂序號容易被猜，私人用途
--   用隨機或指定 p_for_letter。
--
-- 把 G 的背包搬給新帳號 M（忘記數字、已創新帳號時）：
--   1. 先查 G 的背包：
--      select letter, nickname, coins, items
--        from public.members where letter = 'G';
--   2. 把查到的 coins / items 填進去產生序號，指定 M
--      （隨機序號，別用好猜的自訂文字）：
--      select public.create_redeem_code(
--        p_coins => 1234,               -- ← 換成 G 的 coins
--        p_items => '[...]'::jsonb,     -- ← 換成 G 的 items
--        p_note => 'G 背包搬移', p_for_letter => 'M');
--   3. 把 code 給她，她在個人資料兌換後背包就回來了
--      （序號只搬金幣與物品，暱稱／造型不含在內）。
--   4. 她確認兌換成功後，再清空 G，避免同一份資產
--      兩邊都有；她還沒兌換前先不要清：
--      update public.members
--         set coins = 0, items = '[]'::jsonb where letter = 'G';
--
-- 查看序號狀態（看不到序號明碼，只存雜湊；claimed 是
-- 已領人數，per_member 看這個就知道幾個人領過）：
--   select c.id, c.mode, c.coins, c.items, c.note,
--          c.for_letter, c.expires_at, c.used_by, c.used_at,
--          count(r.letter) as claimed, c.created_at
--     from public.redeem_codes c
--     left join public.redeem_redemptions r on r.code_id = c.id
--    group by c.id
--    order by c.id desc;
-- 誰領過某一組：
--   select letter, redeemed_at from public.redeem_redemptions
--    where code_id = 123 order by redeemed_at;  -- ← 換成序號 id
-- 作廢序號（一次性還沒被領、或 per_member 想停止再領；
-- 已領到的人不受影響）：
--   delete from public.redeem_codes where id = 123;  -- ← 換成序號 id
-- 兌換紀錄與帳本：
--   select * from public.redeem_attempts
--    order by created_at desc limit 50;
--   select * from public.wallet_ledger
--    where kind in ('redeem_coins', 'redeem_item')
--    order by created_at desc limit 50;
--
-- 跑完驗證（應依序回 false / true / false）：
--   select has_function_privilege('authenticated',
--     'public.create_redeem_code(int,jsonb,text,int,text,text,text)',
--     'execute');
--   select has_function_privilege('authenticated',
--     'public.redeem_code(text)', 'execute');
--   select has_function_privilege('anon',
--     'public.redeem_code(text)', 'execute');
-- 之後推送新版前端，登入後到「個人資料」兌換一組測試
-- 序號，確認金幣／物品進背包；一次性第二次兌換顯示
-- 已兌換過，per_member 換另一個帳號還能領、自己再領
-- 顯示已兌換過。注意：不要把 create_redeem_code 開放
-- 給 authenticated——前端能產生序號就等於能自己印金幣。
-- ============================================================
