-- ============================================================
-- 大廳聊天室：「聊聊身分證」會員系統（免費方案即可，不用綁卡）
-- 用法：Supabase 專案左側「SQL Editor」→ 貼上整份 → 按 Run。
-- 只需執行一次；重複執行也安全（不會刪掉既有會員）。
--
-- 身分證格式：1 個大寫英文 + 4 個數字，例如 K4821。
-- 英文全大廳唯一、只發 26 張（A-Z 一人一個）；4 個數字就是密碼，
-- 資料庫只存 bcrypt 雜湊（pin_hash）驗證用，永遠不存明文；
-- 個人資料卡整組顯示用的數字另外以 AES-GCM 密文存 pin_cipher
-- （見 assets/pin-cloud.sql），只有本人登入後經 member-auth
-- 解密取回，不回傳給其他任何人。
-- members 表不開放 anon 直接讀寫，前端只能呼叫下面 4 個 RPC 函數。
-- ============================================================
-- ⚠️ 資安升級後注意：這份會把 login/register/update 的 anon
-- 執行權限加回來。平常不要重跑；換通關密語而重跑之後，
-- 務必再重跑 security-upgrade.sql 與 security-lock.sql 重新鎖定。

-- pgcrypto：提供 crypt() / gen_salt() 做密碼雜湊
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.members (
  letter       char(1) primary key
               check (letter ~ '^[A-Z]$'),          -- 身分證英文，全大廳唯一
  pin_hash     text not null,                        -- 4 位數字的 bcrypt 雜湊
  pin_cipher   text                                  -- 4 位數字的 AES-GCM 密文（member-auth 寫入）
               check (pin_cipher is null
                      or char_length(pin_cipher) between 1 and 200),
  nickname     text not null default '大廳成員'
               check (char_length(nickname) between 1 and 12),
  avatar       jsonb not null default '{}'::jsonb,   -- 造型（髮型/顏色/配件）
  coins        bigint not null default 0             -- 金幣（後端權威，前端不能直接寫）
               check (coins between 0 and 999999999),
  items        jsonb not null default '[]'::jsonb    -- 物品（後端權威）
               check (jsonb_typeof(items) = 'array'),
  status       text not null default 'online'
               check (status in ('online','welcome','away',
                                 'meeting','working','dnd')),
  fail_count   int not null default 0,               -- 連續登入失敗次數
  locked_until timestamptz,                          -- 鎖定到何時（防亂猜）
  daily_lock_count int not null default 0            -- 當日（台北曆日）累計鎖定次數
               check (daily_lock_count >= 0),
  daily_lock_date date,                              -- 上面次數所屬的台北日期
  admin_locked boolean not null default false,       -- 管理員鎖定（當日鎖 3 次，不自動解）
  created_at   timestamptz not null default now()
);

-- 既有 members 表補上 pin_cipher（新表上面已含；見 pin-cloud.sql）
alter table public.members
  add column if not exists pin_cipher text
    check (pin_cipher is null
           or char_length(pin_cipher) between 1 and 200);

-- 既有 members 表補上金幣／物品專用欄位（新表上面已含；
-- 遷移舊 avatar 內金幣與錢包 RPC 見 coins-security.sql）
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

-- 開啟 RLS 且不建立任何 policy：anon 無法直接 select/insert/update，
-- pin_hash 不會外洩，也不能亂改別人的資料。只能走下面的 RPC。
alter table public.members enable row level security;
revoke all on table public.members from anon, authenticated;

-- ------------------------------------------------------------
-- available_letters()：回傳還沒被申請走的英文清單
-- ------------------------------------------------------------
create or replace function public.available_letters()
returns jsonb
language sql
security definer
set search_path = public, extensions
as $$
  select jsonb_build_object(
    'ok', true,
    'letters', coalesce(
      (select jsonb_agg(l order by l)
         from unnest(string_to_array(
                'A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T,U,V,W,X,Y,Z', ','
              )) as l
        where not exists (select 1 from public.members m
                           where m.letter = l)),
      '[]'::jsonb)
  );
$$;

-- ------------------------------------------------------------
-- register_member(letter, pin, nickname, passphrase)：申請身分證
-- 通關密語在後端再驗一次（只比對 SHA-256 雜湊，SQL 裡沒有明文），
-- 避免有人拿公開金鑰直接呼叫 RPC 搶走 26 個英文。
-- ⚠️ v_pass_hash 只存在後端（前端不放密語雜湊，避免離線猜測）；
--    之後換通關密語時，改這裡並重跑這份 SQL 即可。
-- 成功回 {ok:true,...}；英文剛被拿走回 {ok:false,error:'taken'}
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
    -- 兩人同時申請同一個英文：先完成的人拿走，後者收到 taken
    return jsonb_build_object('ok', false, 'error', 'taken');
  end;

  return jsonb_build_object(
    'ok', true, 'letter', p_letter, 'nickname', v_nick,
    'coins', 0, 'items', '[]'::jsonb,
    'server_time', extract(epoch from now()));
end;
$$;

-- ------------------------------------------------------------
-- login_member(letter, pin)：身分證登入
-- 連續失敗 5 次鎖定 10 分鐘自動解（後端計數，防亂猜 4 位數）；
-- 同一台北曆日累計鎖定達 3 次改管理員鎖定，不自動解，
-- 須管理員執行 unlock_member(英文) 解鎖（見下方與
-- assets/login-lock.sql）。成功登入只清失敗次數，
-- 當日鎖定次數保留到隔日。
-- 成功回傳 nickname / avatar / status，絕不回傳 pin_hash。
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- update_member(letter, pin, nickname, avatar, status)：
-- 驗證 4 位數字後，把暱稱／造型／狀態存回身分證。
-- 失敗一樣計數鎖定（同一套規則，含當日 3 次管理員鎖定），
-- 避免拿這個函數繞過登入鎖定亂猜數字。
-- ------------------------------------------------------------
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

-- ------------------------------------------------------------
-- unlock_member(英文)：管理員解鎖（僅後端／SQL Editor）
-- 一次清掉連續失敗次數、10 分鐘鎖定、當日鎖定次數與
-- 管理員鎖定；解鎖後當日重新計數。前端任何角色都不能呼叫。
-- 管理員在 SQL Editor 執行一行（把 K 換成對方英文）：
--   select public.unlock_member('K');
-- ------------------------------------------------------------
create or replace function public.unlock_member(p_letter text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter text := upper(btrim(coalesce(p_letter, '')));
begin
  if v_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  update public.members
     set fail_count = 0,
         locked_until = null,
         daily_lock_count = 0,
         daily_lock_date = null,
         admin_locked = false
   where letter = v_letter;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  return jsonb_build_object('ok', true, 'letter', v_letter);
end;
$$;

revoke execute on function public.unlock_member(text)
  from public, anon, authenticated;
grant execute on function public.unlock_member(text)
  to service_role;

-- 若曾跑過舊版 3 參數 register_member，先移除，避免繞過密語驗證
drop function if exists public.register_member(text, text, text);

-- 只開放這 4 個 RPC 給 anon（網頁公開金鑰）執行
revoke execute on function public.available_letters() from public;
revoke execute on function public.register_member(text, text, text, text) from public;
revoke execute on function public.login_member(text, text) from public;
revoke execute on function public.update_member(text, text, text, jsonb, text) from public;

grant execute on function public.available_letters() to anon;
grant execute on function public.register_member(text, text, text, text) to anon;
grant execute on function public.login_member(text, text) to anon;
grant execute on function public.update_member(text, text, text, jsonb, text) to anon;

-- ============================================================
-- 管理員備忘（不用執行，需要時才用）：
-- 有人忘記 4 位數字時，在 SQL Editor 執行下面這句幫他重設
-- （把 K 換成他的英文、1234 換成新的 4 位數字，再告訴他）：
--
--   update public.members
--      set pin_hash = extensions.crypt('1234', extensions.gen_salt('bf', 8)),
--          pin_cipher = null,
--          fail_count = 0, locked_until = null,
--          daily_lock_count = 0, daily_lock_date = null,
--          admin_locked = false
--    where letter = 'K';
-- （pin_cipher 清掉舊密文，他下次用新數字登入會自動補上新密文；
--   鎖定狀態一併清掉，含管理員鎖定）
--
-- 只解鎖、不重設數字（當日鎖 3 次被管理員鎖定時）：
--   select public.unlock_member('K');
--
-- 要回收一張身分證（英文釋出給別人申請）：
--   delete from public.members where letter = 'K';
-- ============================================================
