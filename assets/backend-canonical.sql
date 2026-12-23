-- ============================================================
-- 聊聊基地：後端權威總冊 backend-canonical.sql
-- 版本：backend-canonical v11（2026-12-23，對應前端 v1.3.0）
-- v11 新增：後台重置狀態（B22，v1.3.0）：管理員對
-- 單一會員重置狀態，保留資產（金幣／背包／已擁有
-- 史萊姆／暱稱／造型／留言簿／數字），只清登入鎖定
-- 計數、status 回 online、room_locked 解除、
-- room_guests 殘留，並嘗試撤銷 auth sessions 強制
-- 登出（撤不到誠實回 sessions_revoked=false）；
-- 後端驗 is_admin、request_id 防連點、寫 audit。
-- 增量小段 assets/reset-state.sql 同步（整份跑一次）。
-- 同版前端另有畫面動作按鈕＋可自訂按鍵（純前端、
-- 不動後端）。
-- v10 新增：後台工具（B21，v1.2.0）：會員最後登入＋
-- 在線標示、派發金幣／消耗品給單人與全員禮物、後台
-- 建立／停用兌換序號、重設身分證數字、公告欄（登入
-- 顯示一次）、管理操作紀錄查詢；admin RPC 後端驗
-- is_admin，派發寫 wallet_ledger＋audit，request_id
-- 防連點重複（不存序號明碼／新數字）。增量小段
-- assets/admin-tools.sql 同步（整份跑一次）。
-- v9 新增：活動閘門（B20，v1.1.3）：members 加
-- last_seen_at／is_test_account，login_member 成功寫
-- 活動時間，touch_presence 進大廳背景打卡（1 小時節流、
-- 只更新自己），activity_gate(p_days) 只回彙總
-- {active_members,last_activity_at,should_run} 不回
-- 英文／暱稱，測試帳號不計入，查不到 fail-open 照常
-- 深度檢查。增量小段 assets/activity-gate.sql 同步
-- （整份跑一次，尾巴驗證含 activity_gate(7) 回傳）。
-- v8 新增：刪除舊預設殘留八列（s172 使用者定版）：
-- 布丁／蜂蜜史萊姆兩隻＋舊六種道具（烤棉花糖／熱可可／
-- 泡泡水／星星糖／焦糖布丁／幸運四葉草，皆早已下架）
-- 種子列刪除，B10 加 delete 清既有目錄八列（只刪這八列，
-- 不動 23–32、召喚券、金幣罐與其他目錄）。增量小段
-- assets/remove-pudding-honey-s172.sql 同步（發布後整段
-- 跑一次，尾巴驗證 2 列 ✅）。
-- v7 新增：市集消耗品一次買多數量（s171 使用者定版）：
-- buy_shop_item 加 p_qty（消耗品 1–9999，後端一次扣
-- 總價 price×p_qty、入帳 p_qty 個，金幣不足／單格超
-- 9999 不扣款；造型 p_qty 必須為 1、每帳號限購 1 不
-- 變）。舊兩參數簽名保留為 wrapper（買 1 個），舊前端
-- 與 s171 SQL 跑完前的單買照常。增量小段
-- assets/shop-multi-buy-s171.sql 同步（發布後整段跑一次）。
-- v6 新增：召喚券再改定（s170 使用者定版，取代 v4
-- 舊版限未擁有抽選）：95% 原身型／5% 裝扮型、型內上架中
-- 全部角色（含已擁有）平均隨機；未擁有開通、已擁有
-- 折算市集物價 price 金幣入帳；一型無上架 fallback
-- 另一型，兩型皆無上架不消耗。增量小段同步。
-- v5 新增：序號種子 GOLD5（B9 段尾，金幣 9999、
-- per_member 每帳號一次，照 NEWCHAT 機制；增量小段
-- assets/slime-23-32-catalog-s170.sql 同步，發布後整段
-- 跑一次就含 GOLD5，重跑不重置已兌換紀錄）。
-- v4 新增：召喚券機率改定（s170 使用者定版）：先擲
-- 95% 原身型（11–20）／5% 裝扮型（23–32）選型，
-- 型內平均隨機；抽選限未擁有且 active（後已改版），一型無可抽改抽
-- 另一型，兩型皆無不消耗。目錄加 slime_type 欄位
-- （original／dressed），取代舊價格反比權重。增量小段
-- assets/slime-23-32-catalog-s170.sql 同步（目錄＋型別
-- ＋use_item 一次跑完）。
-- v3 新增：B10 市集目錄加 23–32 自然界・元素・概念型
-- 十隻（預設下架 active=false、價格 100 金幣佔位，
-- 使用者自己在管理員後台上架改價；增量小段
-- assets/slime-23-32-catalog-s170.sql，內容與 B10 同步）。
-- v2 新增：B17 管理員後台、B18 備份、B19 監控
-- （規格見 assets/正規化總冊.md v2 第 7、12、13、14 類）。
--
-- 這是後端唯一的權威 SQL。以前 20 多份 SQL 貼來貼去、
-- 同一函數多處定義、grant 漏給（2026-12-21 送訊息
-- 42501：my_member_letter 少給 authenticated EXECUTE）
-- 就是這樣來的。從現在起：
--   * 改後端只改這一份，改完版本號 +1（v2、v3…），
--     整份重跑就是最新狀態，不再貼便利貼。
--   * 舊 SQL 全部封存在 assets/archive/，只供查歷史，
--     不要再跑任何一份舊的（跑了可能把新定義蓋回舊版、
--     或把 anon 權限加回來）。
--   * Edge Function member-auth（assets/member-auth.ts）
--     不是 SQL，不在本檔；改它照舊整份貼回後台 Deploy。
--
-- 用法（照順序，不要整份一次 Run）：
--   第一段「盤點段」：只複製 A 段貼到 Supabase SQL
--     Editor → Run → 截圖給明希。全部唯讀 SELECT，
--     不改任何資料。明希看完確認沒有意外（例如多出
--     不認識的函數／政策、register_member 雜湊狀態）
--     之後，才跑第二段。
--   第二段「整理段」：複製 B＋C 段整段貼上 → Run。
--     可重複執行（冪等）：函數 create or replace、
--     表 create if not exists、政策 drop 後重建、
--     grant／revoke 最後統一重申。不刪會員、聊天、
--     金幣、背包、造型、留言、擺放、序號與兌換紀錄。
--   跑完看最後 C 段驗證結果截圖給明希，再登入實測：
--     送訊息、歷史、進出個人房、上鎖、請離。
--
-- 整理段會做的、需要先知道的四件事（都不是刪資料）：
--   1. 市集商品目錄同步成 B10 的價格與上下架狀態
--      （後台手動改過的價格會被同步回檔案值；要改價
--      改本檔 B10 再重跑，並同步前端顯示價）。
--   2. 聊天清理只建函數＋每日 03:17 排程（保留 30 天、
--      上限 5000 則，既有政策），不會立刻刪任何訊息。
--   3. 新增管理員／備份／監控的表、函數與三個排程
--      （清理 03:17、備份 03:37、健康檢查每 10 分鐘）；
--      管理員預設無人，B＋C 跑完截圖確認後，再跑
--      B17 段尾註解的「第 3 段」指定自己（填英文一行）。
--   4. register_member 的通關密語雜湊：線上已有真雜湊
--      時自動沿用不覆蓋；全新安裝是佔位字串，申請
--      功能要照 README 填入 SHA-256 雜湊後重跑。
--
-- 收斂對照（舊檔 → 本檔段落；未收錄的寫明原因）：
--   supabase-setup.sql（根目錄與 assets 各一份，相同）→ B1
--   members-setup.sql → B2（register 最終版在 B7）
--   pin-cloud.sql → B3；login-lock.sql → B4
--   security-upgrade.sql → B5；security-lock.sql → B6
--   coins-security.sql → B7；placement-hall.sql → B8
--   placement-cloud.sql → 不收錄（已被 B8 取代）
--   redeem-codes.sql → B9
--   redeem-code-newchat.sql → 不收錄（一次性活動序號
--     資料，不是後端定義；已建立的不受影響）
--   shop.sql → B10；item-use.sql → B11；tree.sql → B12
--   npc.sql → B13；guestbook.sql → B14
--   room-kick.sql → B15（room-lock.sql／
--     room-channel-security.sql 與它同一套 s150 定義，
--     不重複收錄）
--   messages-cleanup.sql → B16（拿掉立刻清理那一行）
--   B17 管理員後台／B18 備份／B19 監控 → s162 新增，
--     無舊檔來源（2026-12-21 使用者授權三項全做）
--   B20 活動閘門 → v1.1.3 新增，增量小段
--     assets/activity-gate.sql（整份跑一次）
--   B21 後台工具 → v1.2.0 新增，增量小段
--     assets/admin-tools.sql（整份跑一次）
--   B22 後台重置狀態 → v1.3.0 新增，增量小段
--     assets/reset-state.sql（整份跑一次）
--   account-rescue.sql → 不收錄（診斷與一次性修復；
--     修復 D 的判定函數／政策權威版已在 B5＋B6＋C）
--   同名函數多處定義時，段落順序即最新版勝出，
--   最終版來源：get_my_member／is_approved_member／
--   上鎖請離全套 = B15；register／login／update_member／
--   update_my_member = B7；get_my_wallet = B10；
--   guestbook_resolve／delete_guestbook = B15 同步版；
--   my_member_letter = B5（C 段再重申 grant）。
-- ============================================================

-- ============================================================
-- A 段：盤點（唯讀，先跑這段、截圖給明希，不要跑 B 段）
-- 一次回傳一張表：表格／欄位／函數版本與權限／政策／
-- 表格權限／即時推播／排程／資料量。任何一列出現
-- 「⚠️」都先停下來給明希看，不要自己跑整理段。
-- ============================================================
with
tbl as (
  select '1-表格' as sec, c.relname as name,
    'RLS=' || c.relrowsecurity::text
    || '，欄位 ' || (select count(*) from pg_attribute a
        where a.attrelid = c.oid and a.attnum > 0
          and not a.attisdropped)::text || ' 個' as result
  from pg_class c
  where c.relnamespace = 'public'::regnamespace
    and c.relkind = 'r'
),
fn as (
  select '2-函數' as sec,
    p.proname || '(' || pg_get_function_identity_arguments(p.oid)
      || ')' as name,
    'security_definer=' || p.prosecdef::text
    || '，可執行：'
    || coalesce((select string_agg(distinct g, '、')
          from (select case when acl.grantee = 0 then 'public'
                  else pg_get_userbyid(acl.grantee) end as g
                from aclexplode(p.proacl) acl
                where acl.privilege_type = 'EXECUTE') s), '（無）')
    || case when count(*) over (partition by p.proname) > 1
         then ' ⚠️ 同名多版本' else '' end as result
  from pg_proc p
  where p.pronamespace = 'public'::regnamespace
),
pol as (
  select '3-政策' as sec,
    schemaname || '.' || tablename || ' / ' || policyname as name,
    'cmd=' || cmd || '，roles='
    || array_to_string(roles, ',') as result
  from pg_policies
  where schemaname in ('public', 'realtime')
),
tgrant as (
  select '4-表格權限' as sec, table_name as name,
    string_agg(distinct grantee || ':' || privilege_type, '、'
      order by grantee || ':' || privilege_type) as result
  from information_schema.role_table_grants
  where table_schema = 'public'
    and grantee in ('anon', 'authenticated', 'service_role')
  group by table_name
),
pub as (
  select '5-即時推播' as sec, tablename as name,
    '欄位清單=' || coalesce(array_to_string(attnames, ','), '全部')
      as result
  from pg_publication_tables
  where pubname = 'supabase_realtime'
),
misc as (
  select '6-其他' as sec, 'register_member 通關密語雜湊' as name,
    case
      when not exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname = 'register_member')
        then '⚠️ 函數不存在'
      when exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname = 'register_member'
              and pg_get_functiondef(oid) like
                '%REPLACE_WITH_SHA256_HEX_OF_PASSPHRASE%')
        then '⚠️ 還是佔位字串（申請功能未啟用）'
      else '已填真雜湊（整理段會沿用，不覆蓋）' end as result
  union all
  select '6-其他', 'pg_cron 擴充',
    case when exists (select 1 from pg_extension
            where extname = 'pg_cron')
      then '已啟用' else '未啟用（清理排程會跳過，不中斷）' end
  union all
  select '6-其他', 'members 筆數',
    (select count(*)::text from public.members)
  union all
  select '6-其他', 'messages 筆數',
    (select count(*)::text from public.messages)
)
select sec as "項目", name as "名稱", result as "結果"
from (select * from tbl union all select * from fn
      union all select * from pol union all select * from tgrant
      union all select * from pub union all select * from misc) all_rows
order by sec, name;

-- ============================================================
-- B 段：整理（盤點截圖給明希確認後，才整段複製 B＋C 跑）
-- ============================================================

-- ------------------------------------------------------------
-- B1 聊天紀錄表 messages（源：supabase-setup.sql，已拿掉 anon 政策）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：Supabase 建表（免費方案即可，不用綁卡）
-- 用法：Supabase 專案左側「SQL Editor」→ 貼上整份 → 按 Run。
-- 只需執行一次；重複執行也安全（不會刪掉既有聊天紀錄）。
-- ============================================================
-- ⚠️ 資安升級後注意：這份會把 anon 讀寫 messages 的政策加回來。
-- 平常不要重跑；若因復原而重跑，修好後務必再重跑
-- security-upgrade.sql 與 security-lock.sql 重新鎖定。

-- 聊天紀錄＋狀態通知都存在這張表
create table if not exists public.messages (
  id         bigint generated always as identity primary key,
  msg_id     text unique,                 -- 前端產生的去重編號
  client_id  text not null,               -- 發話者的瀏覽器識別碼
  name       text not null,               -- 暱稱
  text       text not null default '',    -- 訊息內容
  kind       text not null default 'chat'
             check (kind in ('chat', 'sticker', 'status')),
  sticker    text,                        -- 貼圖編號（kind=sticker 時）
  status     text,                        -- 狀態編號（kind=status 時）
  color      text,                        -- 頭像顏色（衣服色）
  created_at timestamptz not null default now()
);

create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

-- 開啟 Row Level Security，只給 anon（網頁用的公開金鑰）讀＋新增。
-- 沒有 update / delete 權限：網頁端改不了、刪不了別人的紀錄；
-- 要清理紀錄請登入 Supabase 後台的 Table Editor 操作。
alter table public.messages enable row level security;

drop policy if exists "anon can read messages" on public.messages;

drop policy if exists "anon can insert messages" on public.messages;

-- Realtime：新訊息即時推給所有在線的人（已加入時自動跳過）
do $$
begin
  alter publication supabase_realtime add table public.messages;
exception
  when duplicate_object then null;
end $$;

-- ------------------------------------------------------------
-- B2 身分證會員表與基礎 RPC（源：members-setup.sql）
-- ------------------------------------------------------------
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
  last_seen_at timestamptz,                          -- 最後真人活動（B20 活動閘門）
  is_test_account boolean not null default false,    -- 測試帳號不計入活動閘門（B20）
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
-- register_member 最終版在 B7（coins-security），此處不重複定義。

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

-- ------------------------------------------------------------
-- B3 4 個數字加密存雲端 pin_cipher（源：pin-cloud.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：4 個數字加密存雲端（pin_cipher）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--   把整份貼上 → 按 Run。只需執行一次；重複執行也安全，
--   不會刪掉既有會員、聊天紀錄或已存的密文。
--
-- 為什麼需要這一欄：
--   個人資料卡要整組顯示身分證（英文＋4 個數字），換裝置、
--   自動登入時也要看得到。4 個數字是密碼，資料庫原本只存
--   bcrypt 雜湊（pin_hash，只能驗證、還原不出數字），
--   所以另外加 pin_cipher：Edge Function「member-auth」
--   在登入／申請成功時，用伺服器 secret key 衍生的金鑰
--   以 AES-GCM 加密後存進來；資料庫裡只有密文，沒有明碼。
--   之後本人已登入時，前端經 member-auth 的 my_pin 動作
--   （函數先驗通行證、只認 auth.uid 綁定的那一張身分證）
--   解密取回，只顯示在自己的個人資料卡，不廣播給任何人。
--
-- 順序（照 README「4 個數字加密存雲端」一節）：
--   1. 先跑這份 SQL 加欄位。
--   2. 再把新版 assets/member-auth.ts 整份貼回 Edge
--      Functions 的 member-auth 重新 Deploy（Verify JWT
--      維持關閉，函數自己驗通行證）。
--   3. 更新網站後，每個人下次手動打身分證登入（或申請）
--      成功時，數字就加密存進雲端；之後自動登入、換裝置
--      登入，個人資料卡都直接整組顯示。
--   還沒手動登入過的人 pin_cipher 是空的（null），
--   個人資料卡暫時顯示圓點，手動登入一次就補上了。
--
-- 安全邊界：
--   * pin_cipher 只有 Edge Function（service_role）能讀寫；
--     anon / authenticated 直接讀 members 的權限本來就已
--     撤銷，這裡再確認一次，密文不會被前端直接撈走。
--   * 加密金鑰由專案 secret key 在函數內衍生，不存在
--     資料庫、不寫在任何檔案裡。secret key 若輪替，
--     舊密文會解不開，下次手動登入成功時函數會用新金鑰
--     重新加密存回，自動修復，不用人工處理。
--   * 管理員幫人重設數字（members-setup.sql 檔尾備忘）後，
--     pin_cipher 還是舊數字的密文；他下次用新數字手動
--     登入成功時會自動覆寫成新數字的密文。在那之前，
--     自動登入的個人資料卡可能顯示舊數字——重設時可順手
--     把 pin_cipher 一起清掉（見檔尾備忘）。
-- ============================================================

-- members 加密文欄位（格式 v1.<iv>.<密文>，base64；
-- 長度上限只是防呆，正常值約 40 字）
alter table public.members
  add column if not exists pin_cipher text
    check (pin_cipher is null
           or char_length(pin_cipher) between 1 and 200);

-- 只有 Edge Function（service_role）能碰 members；
-- anon / authenticated 一律不能直接讀寫（再確認一次，
-- 與 security-lock.sql 相同，單獨重跑這份也完整）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ============================================================
-- 管理員備忘（不用執行，需要時才用）：
-- 幫人重設 4 個數字時，順手清掉舊密文，避免自動登入
-- 顯示舊數字（把 K 換成他的英文、1234 換成新數字）：
--
--   update public.members
--      set pin_hash = extensions.crypt('1234', extensions.gen_salt('bf', 8)),
--          pin_cipher = null,
--          fail_count = 0, locked_until = null,
--          daily_lock_count = 0, daily_lock_date = null,
--          admin_locked = false
--    where letter = 'K';
-- （鎖定狀態一併清掉，含管理員鎖定；只解鎖不重設數字
--   用 select public.unlock_member('K'); 見 login-lock.sql）
--
-- 他下次用新數字手動登入成功，pin_cipher 會自動補上。
-- ============================================================

-- ------------------------------------------------------------
-- B4 登入鎖定升級（源：login-lock.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：登入鎖定升級（當日鎖 3 次 → 管理員解鎖）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天紀錄，
--       也不會清掉任何人現有的鎖定狀態。
--
-- 規則（後端計數，前端改不了）：
--   * 4 個數字連續錯 5 次 → 鎖 10 分鐘，時間到自動解。
--   * 同一天（Asia/Taipei 台北曆日，不是滾動 24 小時）
--     累計鎖定達 3 次 → 改「管理員鎖定」，不自動解，
--     隔天也不解；登入頁只提示「請聯絡管理員解鎖」，
--     不顯示次數、時間等細節。
--   * 成功登入只清連續失敗次數；當日鎖定次數保留到隔日
--     （避免鎖 2 次→登入成功→再鎖 2 次永遠碰不到上限），
--     隔日自動重新計數（管理員鎖定除外，見上）。
--   * 管理員解鎖同時清失敗次數、10 分鐘鎖定、當日鎖定
--     次數與管理員鎖定，解鎖後當日重新計數。
--
-- 管理員解鎖（之後有人被鎖，在 SQL Editor 執行一行，
-- 把 K 換成對方的身分證英文；也可以直接對助理說
-- 「解鎖 K」，助理會把這行指令給你貼上執行）：
--
--   select public.unlock_member('K');
--
-- 回 {ok:true, letter:'K'} 就是解好了，請他重新登入；
-- 回 not_found 代表這個英文沒有身分證，確認英文再試。
-- 查看某人的鎖定狀態（管理員自己看，不要貼給同事）：
--   select letter, fail_count, locked_until,
--          daily_lock_count, daily_lock_date, admin_locked
--     from public.members where letter = 'K';
--
-- 部署順序（照 README「登入鎖定升級」一節）：
--   1. 先跑這份 SQL（加欄位＋換登入函數＋解鎖函數）。
--   2. 再更新 Edge Function member-auth
--      （assets/member-auth.ts 整份貼上重新 Deploy，
--       Verify JWT 維持關閉）。
--   3. 最後推送新版前端（index.html＋assets/app-*）。
-- 相容性：三步任一步先做都不會壞——
--   * 只跑 SQL、函數與前端還是舊版：管理員鎖定照樣生效，
--     只是登入頁暫時顯示一般錯誤訊息，更新後才顯示
--     「請聯絡管理員解鎖」。
--   * 先更新函數或前端、SQL 還沒跑：維持舊規則
--     （錯 5 次鎖 10 分鐘），登入照常，補跑 SQL 後
--     新規則立刻生效。
-- 前提：members 表與金幣欄位已存在（members-setup.sql、
-- coins-security.sql 已跑過的現行專案直接跑這份即可；
-- 全新專案照 README 順序建置，本檔的函數定義已同步進
-- members-setup.sql 與 coins-security.sql，重跑那兩份
-- 不會把新規則洗掉）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 鎖定計數欄位
-- ------------------------------------------------------------
alter table public.members
  add column if not exists daily_lock_count int not null default 0
    check (daily_lock_count >= 0),
  add column if not exists daily_lock_date date,
  add column if not exists admin_locked boolean not null default false;

-- members 本表維持不開放前端直接讀寫（重申一次）
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. login_member / update_member：同一套鎖定規則
--    （update_member 是舊版同步函數，一併套用，
--     避免拿它繞過登入鎖定亂猜數字）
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

-- ------------------------------------------------------------
-- 3. 執行權限：維持資安鎖定狀態，只有 Edge Function 的
--    service_role 能呼叫登入／同步函數，前端不能直接打；
--    unlock_member 更只有後端／管理員 SQL 能用。
-- ------------------------------------------------------------
revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
revoke execute on function public.update_member(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.update_member(text, text, text, jsonb, text)
  to service_role;

-- ============================================================
-- 跑完驗證（在 SQL Editor 逐句執行看結果）：
--   -- 欄位在、目前沒人被管理員鎖定（應回 0 列或既有狀態）：
--   select letter, daily_lock_count, daily_lock_date, admin_locked
--     from public.members where admin_locked;
--   -- 前端角色不應有解鎖權（應回 false）：
--   select has_function_privilege('authenticated',
--     'public.unlock_member(text)', 'execute');
--   select has_function_privilege('anon',
--     'public.unlock_member(text)', 'execute');
-- 之後照部署順序更新 member-auth 函數、推送新版前端，
-- 用自己的身分證登入一次確認正常即可（不用真的錯 15 次
-- 測試管理員鎖定；要測就用一張沒人用的英文申請測試帳號，
-- 錯 5 次鎖 10 分鐘、等解開再錯 5 次、第三輪錯滿 5 次
-- 應顯示請聯絡管理員，再跑 unlock_member 解開）。
-- ============================================================

-- ------------------------------------------------------------
-- B5 資安升級第 1 段：綁定／核准／判定函數／私有頻道（源：security-upgrade.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：資安升級（第 1 段，共 2 段）
-- 用法：Supabase 專案左側「SQL Editor」→ 貼上整份 → 按 Run。
-- 可重複執行，不會刪掉既有會員或聊天紀錄。
--
-- 這一段是「加法」：只新增欄位、函數與已核准會員的權限，
-- 不拿掉舊的 anon 權限，所以跑完之後網站照常運作。
-- 接著照 README 步驟：關閉公開註冊 → 建立 Edge Function
-- 「member-auth」→ 用身分證登入測試成功 → 最後才跑
-- security-lock.sql 把 anon 權限拿掉、並在後台關閉
-- Realtime 的「Allow public access to channels」。
--
-- 升級後的安全邊界：
-- * 沒登入的人拿公開 publishable key：讀不到 messages、
--   不能發訊息、不能加入私有即時頻道冒充在線／廣播。
-- * 只有「已核准會員」（members.approved = true 且
--   auth_uid 綁定登入者）能讀寫聊天與加入頻道。
-- * Auth 帳號只能由 Edge Function 在驗證身分證
--   （申請時再加通關密語）之後建立；直接 signUp 的人
--   未核准，讀不到任何東西（後台還會關閉公開註冊）。
-- ============================================================

-- ------------------------------------------------------------
-- members：綁定 Supabase Auth 帳號 + 核准旗標
-- 既有會員 approved 先維持 false，下次用身分證登入時
-- Edge Function 驗證 4 個數字後自動綁定並核准。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists auth_uid uuid,
  add column if not exists approved boolean not null default false;

create unique index if not exists members_auth_uid_key
  on public.members (auth_uid) where auth_uid is not null;

-- Edge Function（service_role）需要讀寫綁定欄位
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- messages：記錄發話者的身分證英文，插入政策會核對
-- 「member_letter 必須等於登入者自己的英文」，防止冒名。
-- 舊紀錄 member_letter 為 null，不受影響。
-- ------------------------------------------------------------
alter table public.messages
  add column if not exists member_letter char(1)
    check (member_letter is null or member_letter ~ '^[A-Z]$');

grant select, insert on table public.messages to authenticated;

-- ------------------------------------------------------------
-- auth_guard：申請身分證時通關密語猜錯的計數／鎖定
-- （登入的 4 個數字已有 members.fail_count 鎖定；
--  這裡補上通關密語那一側，連續猜錯 10 次鎖 10 分鐘）
-- 只有 Edge Function（service_role）能碰這張表。
-- ------------------------------------------------------------
create table if not exists public.auth_guard (
  id           int primary key check (id = 1),
  fail_count   int not null default 0,
  locked_until timestamptz
);
insert into public.auth_guard (id) values (1)
  on conflict (id) do nothing;
alter table public.auth_guard enable row level security;
revoke all on table public.auth_guard from anon, authenticated;
grant select, insert, update on table public.auth_guard to service_role;

-- ------------------------------------------------------------
-- 輔助函數：目前登入者是不是已核准會員／他的英文
-- security definer 讀 members（members 本身不開放直接讀寫）。
-- ------------------------------------------------------------
create or replace function public.is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
     where auth_uid = auth.uid() and approved
  );
$$;

create or replace function public.my_member_letter()
returns char(1)
language sql
stable
security definer
set search_path = public
as $$
  select letter from public.members
   where auth_uid = auth.uid() and approved;
$$;

revoke execute on function public.is_approved_member() from public, anon;
revoke execute on function public.my_member_letter() from public, anon;
grant execute on function public.is_approved_member()
  to authenticated, service_role;
grant execute on function public.my_member_letter()
  to authenticated, service_role;

-- ------------------------------------------------------------
-- update_my_member：登入後同步暱稱／造型／狀態
-- 身分由 auth.uid() 決定，不再需要把 4 個數字送上來，
-- 也改不了別人的資料。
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
         avatar = p_avatar - 'coins' - 'items',  -- 金幣／物品前端不能寫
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
-- Edge Function 用 service_role 呼叫既有的登入／申請 RPC
-- （pin 雜湊驗證、失敗鎖定、通關密語驗證都沿用原本邏輯）
-- ------------------------------------------------------------
grant execute on function public.login_member(text, text)
  to service_role;
grant execute on function public.register_member(text, text, text, text)
  to service_role;
grant execute on function public.available_letters() to authenticated;

-- ------------------------------------------------------------
-- messages：已核准會員才能讀／新增
-- （舊 anon 政策在這一段先保留，security-lock.sql 才拿掉；
--  沒有 update/delete 政策，登入者也改不了別人的紀錄）
-- ------------------------------------------------------------
drop policy if exists "approved members can read messages"
  on public.messages;
create policy "approved members can read messages"
  on public.messages for select to authenticated
  using (public.is_approved_member());

drop policy if exists "approved members can insert messages"
  on public.messages;
create policy "approved members can insert messages"
  on public.messages for insert to authenticated
  with check (
    public.is_approved_member()
    and member_letter = public.my_member_letter()
    and char_length(name) between 1 and 12
    and char_length(text) <= 200
    and char_length(client_id) between 1 and 64
    and kind in ('chat', 'sticker', 'status')
  );

-- ------------------------------------------------------------
-- Realtime 私有頻道：只有已核准會員能加入 lobby-room
-- select = 能接收（presence／broadcast），
-- insert = 能送出（自己的 presence／broadcast）。
-- 注意：不要對 realtime.messages 下 enable RLS，
-- Supabase 已經開好了，下了會報錯中斷整份 SQL。
-- 另外還要在後台 Realtime → Settings 關閉
-- 「Allow public access to channels」，私有頻道才強制生效
-- （放在最後一步，見 README）。
-- ------------------------------------------------------------
drop policy if exists "approved members can receive lobby"
  on realtime.messages;
create policy "approved members can receive lobby"
  on realtime.messages for select to authenticated
  using (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );

drop policy if exists "approved members can send lobby"
  on realtime.messages;
create policy "approved members can send lobby"
  on realtime.messages for insert to authenticated
  with check (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );

-- ------------------------------------------------------------
-- get_my_member：記住我自動登入時，用通行證拿回自己的
-- 暱稱／造型／狀態（不回傳英文以外的身分資料，英文只給
-- 本人前端顯示在個人資料卡，不公開給其他人）。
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
-- 英文不公開：即時推播 messages 時不帶 member_letter 欄位，
-- 其他人從即時訊息也拿不到發話者的英文（後端核對照常）。
-- ------------------------------------------------------------
do $$
begin
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime drop table public.messages;
  end if;
  -- id（主鍵）必須在清單內：清單要涵蓋 replica identity，
  -- 否則 messages 不能 DELETE／UPDATE（42P10），
  -- messages-cleanup.sql 的自動清理會失敗。
  alter publication supabase_realtime add table public.messages
    (id, msg_id, client_id, name, text, kind, sticker, status,
     color, created_at);
end $$;

-- ============================================================
-- 跑完這一段後，照 README 做：
-- 1. Authentication → Sign In / Providers → User Signups：
--    「Allow new users to sign up」關閉並 Save
--    （Email provider 本身保持開啟，登入還要用）。
-- 2. Edge Functions 建立 member-auth（貼 assets/member-auth.ts），
--    並把該函數的 Verify JWT 關閉。
-- 3. 回網站用身分證登入／申請一張測試：能進大廳、能聊天、
--    看得到在線名單，代表通行證流程通了。
-- 4. 最後跑 security-lock.sql，再到 Realtime → Settings
--    關閉「Allow public access to channels」。
-- ============================================================

-- ------------------------------------------------------------
-- B6 資安升級第 2 段：鎖定 anon（源：security-lock.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：資安升級（第 2 段：鎖定）
-- ⚠️ 先確認 security-upgrade.sql 已跑完、Edge Function
-- 「member-auth」已建立，而且網站能用身分證登入進大廳聊天，
-- 才跑這一份。跑完之後沒登入的人（anon）將：
--   * 讀不到 messages、不能新增訊息
--   * 不能直接呼叫 login_member / register_member /
--     update_member 繞過 Edge Function 猜數字或搶英文
-- 已核准會員不受影響，不需要再改前端。
-- 可重複執行，不會刪掉任何資料。
--
-- 跑完還差後台兩個開關（SQL 管不到，見 README）：
--   1. Authentication → Sign In / Providers → User Signups：
--      「Allow new users to sign up」關閉
--   2. Realtime → Settings：
--      「Allow public access to channels」關閉
--      （關閉當下所有連線會斷一次，重新整理登入即可）
-- ============================================================

-- messages：拿掉舊 anon 讀／新增政策與表格權限
drop policy if exists "anon can read messages" on public.messages;
drop policy if exists "anon can insert messages" on public.messages;
revoke select, insert, update, delete
  on table public.messages from anon;

-- 已核准會員的權限再確認一次（與 security-upgrade.sql 相同，
-- 單獨重跑這份也完整）
grant select, insert on table public.messages to authenticated;

drop policy if exists "approved members can read messages"
  on public.messages;
create policy "approved members can read messages"
  on public.messages for select to authenticated
  using (public.is_approved_member());

drop policy if exists "approved members can insert messages"
  on public.messages;
create policy "approved members can insert messages"
  on public.messages for insert to authenticated
  with check (
    public.is_approved_member()
    and member_letter = public.my_member_letter()
    and char_length(name) between 1 and 12
    and char_length(text) <= 200
    and char_length(client_id) between 1 and 64
    and kind in ('chat', 'sticker', 'status')
  );

-- 身分證 RPC：只留 Edge Function（service_role）能呼叫
-- available_letters 例外保留 anon：申請畫面登入前要抽英文，
-- 它只回傳還沒被申請走的英文，不含任何會員資料。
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

-- members / auth_guard 本來就不開放直接讀寫，再確認一次
revoke all on table public.members from anon, authenticated;
revoke all on table public.auth_guard from anon, authenticated;
grant select, update on table public.members to service_role;
grant select, insert, update on table public.auth_guard to service_role;

-- ============================================================
-- 鎖定後自我檢查（可選，在 SQL Editor 跑）：
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'public' and tablename = 'messages';
-- 應該只剩 approved members 的 select / insert 兩條，
-- roles 都是 {authenticated}，沒有 anon。
--
-- 萬一鎖定後進不去（例如函數還沒建好），暫時復原的方法：
-- 重跑 supabase-setup.sql 與 members-setup.sql 會把舊 anon
-- 權限加回來；修好函數後再重跑 security-upgrade.sql 與
-- 本檔重新鎖定。平常不要重跑那兩份舊 SQL，跑了等於解鎖。
-- ============================================================

-- ------------------------------------------------------------
-- B7 金幣／物品後端驗證與錢包 RPC（源：coins-security.sql）
-- ------------------------------------------------------------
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
-- register_member 保護包裝：線上已有真通關密語雜湊時沿用，
-- 不被檔案裡的佔位字串蓋掉（全新安裝才用佔位，跑完須照
-- README 把 SHA-256 雜湊填入再重跑本段）。
do $guard$
declare
  v_def text; v_hash text;
  v_sql text := $reg$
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
$reg$;
begin
  select pg_get_functiondef(p.oid) into v_def
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname = 'register_member'
   order by p.oid limit 1;
  v_hash := substring(coalesce(v_def, '') from
    'v_pass_hash constant text :=\s*''([0-9a-f]{64})''');
  if v_hash is not null then
    v_sql := replace(v_sql,
      'REPLACE_WITH_SHA256_HEX_OF_PASSPHRASE', v_hash);
  end if;
  execute v_sql;
end $guard$;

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
           daily_lock_date = v_today,
           last_seen_at = now()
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

-- ------------------------------------------------------------
-- B8 家具擺放雲端保存（源：placement-hall.sql，取代 placement-cloud.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：大廳全員擺放＋個人房雲端保存（免費方案即可）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       把這整份貼上 → 按 Run。只需執行一次，
--       重複執行也安全（不會刪掉既有擺放）。
--
-- 這份取代 placement-cloud.sql（舊版只開放自己個人房、
-- 大廳只能看）。已經跑過舊版的，再跑這份就好；
-- 沒跑過舊版的，只跑這份也完整。
--
-- 一列一份擺設，只存家具座標與方向這種小資料
-- （一個人一份不到 1KB，26 人＋大廳全部幾十 KB）：
--   room_key = 'hall'          大廳共用擺設（所有人同一份）
--   room_key = 'room:<uid>'    個人房擺設（綁身分證的 uid）
-- 不存身分證英文，其他人讀到的只有 uid 與座標。
--
-- 權限：
--   * 已核准會員可以讀全部（大廳共用＋參觀看房主那份）。
--   * 大廳那列：已核准會員每個人都可以寫（大家共用同一份，
--     誰按「確定」就以誰的為準，即時廣播給所有人）。
--   * 個人房那列：只能寫自己那一列（owner_uid 必須是
--     登入者本人），參觀的人動不了主人的家具。
--   * 前端刪不掉任何一列（沒有 delete 政策）。
-- 拖曳／轉向過程的即時顯示走私有即時頻道廣播，
-- 不寫資料庫；按「確定」才寫入這一列。
-- 前提：security-upgrade.sql 已跑過（is_approved_member 存在）。
-- ============================================================

create table if not exists public.room_placements (
  room_key   text primary key
             check (room_key = 'hall'
                    or room_key ~ '^room:[0-9a-f-]{36}$'),
  scope      text not null check (scope in ('hall', 'room')),
  owner_uid  uuid,   -- 個人房房主（大廳為 null）；不存身分證英文
  placement  jsonb not null default '{}'::jsonb
             check (jsonb_typeof(placement) = 'object'
                    and pg_column_size(placement) <= 4000),
  updated_by uuid,
  updated_at timestamptz not null default now(),
  check ((scope = 'hall' and room_key = 'hall' and owner_uid is null)
      or (scope = 'room' and owner_uid is not null
          and room_key = 'room:' || owner_uid::text))
);

alter table public.room_placements enable row level security;
revoke all on table public.room_placements from anon;
grant select, insert, update
  on table public.room_placements to authenticated;

-- 讀：已核准會員全可讀（大廳同一份、參觀看房主那份）
drop policy if exists "approved members can read placements"
  on public.room_placements;
create policy "approved members can read placements"
  on public.room_placements for select to authenticated
  using (public.is_approved_member());

-- 大廳寫：已核准會員每個人都可以新增／更新大廳那列
-- （updated_by 必須是本人，留紀錄是誰最後擺的）
drop policy if exists "members can insert hall placement"
  on public.room_placements;
create policy "members can insert hall placement"
  on public.room_placements for insert to authenticated
  with check (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
    and owner_uid is null
    and updated_by = auth.uid()
  );

drop policy if exists "members can update hall placement"
  on public.room_placements;
create policy "members can update hall placement"
  on public.room_placements for update to authenticated
  using (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
  )
  with check (
    public.is_approved_member()
    and scope = 'hall'
    and room_key = 'hall'
    and owner_uid is null
    and updated_by = auth.uid()
  );

-- 個人房寫：只能新增／更新自己那一列
drop policy if exists "members can insert own room placement"
  on public.room_placements;
create policy "members can insert own room placement"
  on public.room_placements for insert to authenticated
  with check (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
    and room_key = 'room:' || auth.uid()::text
    and (updated_by is null or updated_by = auth.uid())
  );

drop policy if exists "members can update own room placement"
  on public.room_placements;
create policy "members can update own room placement"
  on public.room_placements for update to authenticated
  using (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
  )
  with check (
    public.is_approved_member()
    and scope = 'room'
    and owner_uid = auth.uid()
    and room_key = 'room:' || auth.uid()::text
    and (updated_by is null or updated_by = auth.uid())
  );
-- 沒有 delete 政策：前端刪不掉任何人的擺放。

-- updated_at 由後端蓋章（前端用它擋舊訊息蓋新擺放）
create or replace function public.touch_room_placement()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists room_placements_touch
  on public.room_placements;
create trigger room_placements_touch
  before insert or update on public.room_placements
  for each row execute function public.touch_room_placement();

-- ============================================================
-- 跑完後自我檢查（可選，在 SQL Editor 跑）：
--   select policyname, cmd from pg_policies
--     where tablename = 'room_placements';
--   （應看到 read 1 條＋hall insert/update＋own room
--     insert/update 共 5 條；少了 hall 那兩條代表這份
--     沒跑完，大廳按確定會被擋、前端提示 42501，
--     把這整份再 Run 一次即可，不會刪既有擺放。）
--   select room_key, scope, updated_at
--     from public.room_placements;
-- 一開始是空的也正常：大廳用預設擺設，有人在大廳或
-- 個人房按「確定」保存後就會出現對應那一列，
-- 其他人即時收到廣播、不用重新整理就看到同一份。
-- ============================================================

-- ------------------------------------------------------------
-- B9 兌換序號（源：redeem-codes.sql）
-- ------------------------------------------------------------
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
  disabled_at timestamptz,  -- v1.2.0 後台停用（B21）
  disabled_by char(1) check (disabled_by ~ '^[A-Z]$'),
  created_at timestamptz not null default now()
);
-- 舊版已建表時補 mode 欄位（舊序號一律視為一次性）
alter table public.redeem_codes
  add column if not exists mode text not null default 'once'
    check (mode in ('once', 'per_member'));
-- v1.2.0 後台停用序號（B21；既有表補欄）
alter table public.redeem_codes
  add column if not exists disabled_at timestamptz,
  add column if not exists disabled_by char(1)
    check (disabled_by ~ '^[A-Z]$');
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

-- ------------------------------------------------------------
-- 序號種子：GOLD5（s170 使用者定版，照 NEWCHAT 機制）
-- 獎勵金幣 9999、per_member 每帳號限兌換一次、不設到期。
-- 冪等：重跑回 code_taken，不重複建立、不改獎勵，
-- 已兌換紀錄（redeem_redemptions）完全不動。
-- ------------------------------------------------------------
select public.create_redeem_code(
  p_code  => 'GOLD5',
  p_mode  => 'per_member',
  p_coins => 9999,
  p_note  => 'GOLD5 活動序號：金幣9999，每帳號一次');

-- ------------------------------------------------------------
-- B10 市集（源：shop.sql；含商品目錄同步，見檔頭警告）
-- ------------------------------------------------------------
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
-- 3. buy_shop_item(種類, 商品id, 數量) 購買（authenticated）：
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
  -- 召喚分型（s170）：original＝原身型（11–20）、
  -- dressed＝裝扮型（23–32）；道具與舊下架列為 null，
  -- 不進召喚池。圖鑑不標類型，這欄只給後端抽選用。
  slime_type        text check (slime_type is null
                               or slime_type in ('original', 'dressed')),
  primary key (kind, item_id)
);
-- 既有表補欄（重跑總冊冪等）
alter table public.shop_catalog
  add column if not exists slime_type text
    check (slime_type is null
           or slime_type in ('original', 'dressed'));
alter table public.shop_catalog enable row level security;
revoke all on table public.shop_catalog from anon, authenticated;
grant select, insert, update, delete
  on table public.shop_catalog to service_role;

-- 上架清單（預覽定價，正式上線前可改；前端顯示價在
-- app-panels.js：造型 price 欄＋SHOP_ITEMS，兩邊要一致）
insert into public.shop_catalog
  (kind, item_id, name, icon, price, limit_per_account, active, sort,
   slime_type)
values
  -- 造型史萊姆 11–20（原身型 original）（s114 上架；s115 依主人定價表
  -- 110/115/120/95/90/95/95/90/100/105）
  ('slime', 'moon',     '月亮史萊姆',   '🌙',  110, 1, true, 11, 'original'),
  ('slime', 'sun',      '太陽史萊姆',   '☀️',  115, 1, true, 12, 'original'),
  ('slime', 'sakura',   '櫻花史萊姆',   '🌸',  120, 1, true, 13, 'original'),
  ('slime', 'snow',     '雪史萊姆',     '❄️',  95, 1, true, 14, 'original'),
  ('slime', 'rainbow',  '彩虹史萊姆',   '🌈', 90, 1, true, 15, 'original'),
  ('slime', 'crystal',  '水晶史萊姆',   '🔮',  95, 1, true, 16, 'original'),
  ('slime', 'magma',    '熔岩史萊姆',   '🌋',  95, 1, true, 17, 'original'),
  ('slime', 'steel',    '鋼鐵史萊姆',   '⚙️',  90, 1, true, 18, 'original'),
  ('slime', 'pearl',    '珍珠史萊姆',   '🦪',  100, 1, true, 19, 'original'),
  ('slime', 'ruby',     '紅寶石史萊姆', '♦️', 105, 1, true, 20, 'original'),
  -- s172：布丁／蜂蜜史萊姆種子列已刪除（使用者定版，
  -- 不再是預設資料；既有目錄列由下方 delete 清除）。
  -- s138 編號 21／22 是 NPC 怪盜姆德／乞丐老萊，
  -- 不進 shop_catalog。s170 起 23–32 為自然界・
  -- 元素・概念型十隻（下方第二段 insert，預設下架）。
  -- 消耗品先兩個（s114）：可買無數次、背包疊數量
  ('item', 'summon-ticket',  '史萊姆召喚券', '🎟️', 80, null, true, 1, null),
  ('item', 'coin-jar-small', '小型金幣罐',   '🏺',  12, null, true, 2, null),
  -- s172：舊六種道具種子列已刪除（烤棉花糖／熱可可／
  -- 泡泡水／星星糖／焦糖布丁／幸運四葉草，使用者
  -- 定版；既有目錄列由下方 delete 清除）
on conflict (kind, item_id) do update
  set name = excluded.name,
      icon = excluded.icon,
      price = excluded.price,
      limit_per_account = excluded.limit_per_account,
      active = excluded.active,
      sort = excluded.sort,
      slime_type = excluded.slime_type;

-- s172 刪除舊預設殘留八列（布丁／蜂蜜史萊姆＋舊六種
-- 道具；只刪這八列，不動其他目錄；冪等，重跑無副作用。
-- 增量小段 assets/remove-pudding-honey-s172.sql 同步）
delete from public.shop_catalog
where (kind = 'slime' and item_id in ('pudding', 'honey'))
   or (kind = 'item' and item_id in ('marshmallow', 'hot-cocoa',
       'bubble-water', 'star-candy', 'pudding-cup', 'lucky-clover'));

-- 23–32 自然界・元素・概念型（s170 進站、預設下架）：
-- 價格 100 金幣只是佔位，使用者自己在管理員後台
-- 上架改價。重跑總冊只同步名稱／圖示／排序／上限，
-- 不覆蓋 price 與 active，使用者上架改價後重跑
-- 總冊不會被打回下架（與上方舊目錄同步規則不同，
-- 是刻意的）。下架期間 buy_shop_item 買不到、
-- use_item 召喚池只抽 active 也抽不到。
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
-- 4. buy_shop_item：商城購買單一交易（s171 加 p_qty：
--    消耗品一次買多數量、一次扣總價入帳 N 個；造型
--    p_qty 必須為 1。舊兩參數 wrapper 見函數後）
--    回傳 {ok, coins, items, owned_slimes, granted_*}
--    或 {ok:false, error}，error 對照前端訊息：
--    insufficient 金幣不足／already_owned 造型已買過／
--    backpack_full 背包滿／overflow 單格達上限／
--    not_found 商品不存在或已下架／not_approved 未登入
-- ------------------------------------------------------------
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

revoke execute on function public.get_my_wallet()
  from public, anon;
revoke execute on function public.buy_shop_item(text, text)
  from public, anon;
revoke execute on function public.buy_shop_item(text, text, int)
  from public, anon;
grant execute on function public.get_my_wallet()
  to authenticated;
grant execute on function public.buy_shop_item(text, text)
  to authenticated;
grant execute on function public.buy_shop_item(text, text, int)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢／操作（在 SQL Editor 執行）：
--   看目錄：        select * from public.shop_catalog order by kind, sort;
--   改價：          update public.shop_catalog set price = 500
--                     where kind = 'slime' and item_id = 'moon';
--                   （前端 app-panels.js 顯示價記得同步改）
--   下架：          update public.shop_catalog set active = false
--                     where kind = 'item' and item_id = 'coin-jar-small';
--   查購買紀錄：    select * from public.wallet_ledger
--                     where kind = 'buy_shop' order by created_at desc;
--   查誰買了什麼：  select letter, owned_slimes from public.members;
--   退款退造型（慎用）：先 grant_coins 退金幣，再
--                   update public.members
--                      set owned_slimes = owned_slimes - 'moon'
--                    where letter = 'K';
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- B11 道具使用（源：item-use.sql）
-- ------------------------------------------------------------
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
--   1. 史萊姆召喚券（summon-ticket，s170 機率改定）：
--      先擲型別：95% 原身型（11–20，slime_type=
--      'original'）、5% 裝扮型（23–32，'dressed'），
--      型內從上架中全部角色（含已擁有）平均隨機抽一隻
--      （價格不影響機率）。某一型沒有上架角色改抽另一
--      型；兩型都沒有上架就回 all_owned（沿用舊錯誤碼）
--      且不消耗券。1–10 免費預設與 21–22 NPC 不在目錄、
--      不進召喚池。下架角色抽不到，上架才進池。
--      抽到未擁有寫進 owned_slimes 開通；抽到已擁有
--      折算該隻市集物價 price × 1.5 金幣入帳（無條件進位取整）。消耗 1 張券。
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
--   all_owned 兩型皆無上架角色（不消耗券）／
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

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   查使用紀錄：  select * from public.wallet_ledger
--                   where kind = 'use_item'
--                   order by created_at desc;
--   查召喚池：    select item_id, name, slime_type, price
--                   from public.shop_catalog
--                   where kind = 'slime' and active
--                     and slime_type is not null
--                   order by slime_type, sort;
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- B12 生命樹（源：tree.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 聊聊基地：盆栽果樹經濟（s139）
--
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員、聊天、
--       金幣、背包、造型、NPC 紀錄、既有盆栽進度與機會。
--
-- ⚠️ 順序：先跑過 assets/coins-security.sql（金幣／物品
--    專用欄位、wallet_ledger 帳本）與 assets/shop.sql
--    （members.owned_slimes），再跑這份，最後推送 s139
--    前端。先推前端也沒關係：盆栽照常顯示，但澆水只提示
--    「盆栽後端尚未啟用」，不扣機會、不發金幣；補跑這份
--    SQL 後立刻變真互動，不必再推一次前端。
--
-- 規則（前端 assets/app-tree.js 同一套）：
-- 1. 每位會員個人房一盆盆栽，預設種子。五階段：
--    種子→幼苗→幼樹→大樹→果樹，每澆兩次進一階。
-- 2. 果樹每次澆水獨立 20% 落果：枯萎回種子，金幣給
--    「澆水的人」（不是樹主人），權重表（合計 110）：
--    1金幣25／3金幣20／7金幣15／9金幣15／13金幣13／
--    16金幣12／21金幣10，後端擲骰入帳並寫帳本。
-- 3. 每人可澆自己或別人的樹。澆水機會上限累積 5 次，
--    每 10 分鐘累積 1 次，離線也累積：後端以錨點時間
--    結算（查詢／澆水時計算），前端計時改不了。
-- 4. 防作弊：身分只認通行證 auth.uid()；機會扣除、階段
--    推進、落果擲骰、獎勵入帳同一交易完成。後端無法
--    證明玩家物理站在該房（presence 是前端即時系統），
--    但沒機會、偽造次數都拿不到獎勵。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 樹狀態與澆水機會（前端角色完全碰不到表本身）
-- ------------------------------------------------------------
create table if not exists public.member_trees (
  letter      char(1) primary key
              check (letter ~ '^[A-Z]$'),
  stage       int not null default 1 check (stage between 1 and 5),
  water_count int not null default 0 check (water_count between 0 and 1),
  updated_at  timestamptz not null default now()
);
alter table public.member_trees enable row level security;
revoke all on table public.member_trees from anon, authenticated;
grant select, insert, update on table public.member_trees
  to service_role;

create table if not exists public.member_water (
  letter     char(1) primary key check (letter ~ '^[A-Z]$'),
  chances    int not null default 5 check (chances between 0 and 5),
  anchor_at  timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.member_water enable row level security;
revoke all on table public.member_water from anon, authenticated;
grant select, insert, update on table public.member_water
  to service_role;

-- 帳本 kind 放行落果獎勵（保留既有種類；shop.sql／
-- item-use.sql／redeem-codes.sql／npc.sql 重跑清單已同步）
alter table public.wallet_ledger
  drop constraint if exists wallet_ledger_kind_check;
alter table public.wallet_ledger
  add constraint wallet_ledger_kind_check check (kind in
    ('grant_coins', 'spend_coins', 'grant_item', 'consume_item',
     'redeem_coins', 'redeem_item', 'buy_shop', 'use_item',
     'npc_reward', 'npc_gamble', 'tree_fruit'));

-- ------------------------------------------------------------
-- 2. 機會結算（內部）：每滿 10 分鐘 +1、上限 5、離線也算。
--    滿格錨點歸到現在（花掉後重新計時）；未滿餘數保留。
--    回傳結算後 chances 與下次累積秒數（滿格 null）。
-- ------------------------------------------------------------
create or replace function public.tree_settle_water(
  p_letter char(1))
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  w public.member_water%rowtype;
  v_gained int;
  v_next int;
begin
  insert into public.member_water (letter) values (p_letter)
  on conflict (letter) do nothing;
  select * into w from public.member_water
   where letter = p_letter for update;

  if w.chances >= 5 then
    update public.member_water
       set anchor_at = now(), updated_at = now()
     where letter = p_letter returning * into w;
    return jsonb_build_object('chances', 5, 'next_in_sec', null);
  end if;

  v_gained := floor(extract(epoch from (now() - w.anchor_at))
                    / 600)::int;
  if v_gained < 0 then v_gained := 0; end if;
  v_next := least(5, w.chances + v_gained);

  if v_next >= 5 then
    update public.member_water
       set chances = 5, anchor_at = now(), updated_at = now()
     where letter = p_letter returning * into w;
    return jsonb_build_object('chances', 5, 'next_in_sec', null);
  end if;

  update public.member_water
     set chances = v_next,
         anchor_at = w.anchor_at
           + v_gained * interval '10 minutes',
         updated_at = now()
   where letter = p_letter returning * into w;

  return jsonb_build_object(
    'chances', w.chances,
    'next_in_sec', greatest(0, ceil(extract(epoch from
      (w.anchor_at + interval '10 minutes' - now())))::int));
end;
$$;
revoke execute on function public.tree_settle_water(char)
  from public, anon, authenticated;
grant execute on function public.tree_settle_water(char)
  to service_role;

-- ------------------------------------------------------------
-- 3. get_my_water：查自己澆水機會（先結算累積）
-- ------------------------------------------------------------
create or replace function public.get_my_water()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_settled jsonb;
begin
  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  v_settled := public.tree_settle_water(v_letter);
  return jsonb_build_object('ok', true,
    'chances', (v_settled->>'chances')::int,
    'next_in_sec', (v_settled->>'next_in_sec')::int);
end;
$$;

-- ------------------------------------------------------------
-- 4. get_tree_state：查某間個人房的盆栽階段（進房載入）
-- ------------------------------------------------------------
create or replace function public.get_tree_state(
  p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
  t public.member_trees%rowtype;
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  insert into public.member_trees (letter) values (v_owner)
  on conflict (letter) do nothing;
  select * into t from public.member_trees where letter = v_owner;
  return jsonb_build_object('ok', true,
    'stage', t.stage, 'water_count', t.water_count);
end;
$$;

-- ------------------------------------------------------------
-- 5. water_tree：澆水（自己或別人的樹），單一交易定案。
--    扣機會→推進階段／果樹 20% 落果→獎勵入帳給澆水者。
--    error：no_chances 機會用完／invalid 房主不存在／
--    not_approved 未登入。
-- ------------------------------------------------------------
create or replace function public.water_tree(
  p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.members%rowtype;
  v_owner char(1);
  t public.member_trees%rowtype;
  v_settled jsonb;
  v_chances int;
  v_stage int;
  v_count int;
  v_fruited boolean := false;
  v_stage_changed boolean := false;
  v_reward int := 0;
  v_roll double precision;
begin
  -- 鎖澆水者會員列：連點／兩台裝置同時澆，只扣一次機會
  select * into r from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', false, 'error', 'invalid',
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  v_settled := public.tree_settle_water(r.letter);
  v_chances := (v_settled->>'chances')::int;
  if v_chances <= 0 then
    return jsonb_build_object('ok', false, 'error', 'no_chances',
      'chances', 0,
      'next_in_sec', (v_settled->>'next_in_sec')::int,
      'coins', r.coins, 'items', r.items,
      'owned_slimes', r.owned_slimes);
  end if;

  -- 扣 1 次機會；原本滿格時錨點從現在起算（結算已歸錨）
  update public.member_water
     set chances = chances - 1, updated_at = now()
   where letter = r.letter;

  -- 鎖該棵樹：多人同時澆同一棵，依序推進不跳階
  insert into public.member_trees (letter) values (v_owner)
  on conflict (letter) do nothing;
  select * into t from public.member_trees
   where letter = v_owner for update;
  v_stage := t.stage;
  v_count := t.water_count;

  if v_stage = 5 then
    if random() < 0.20 then
      v_fruited := true;
      v_stage := 1;
      v_count := 0;
      v_stage_changed := true;
      -- 落果金幣權重（合計 110）：1:25 3:20 7:15 9:15
      -- 13:13 16:12 21:10
      v_roll := random() * 110;
      v_reward := case
        when v_roll < 25 then 1
        when v_roll < 45 then 3
        when v_roll < 60 then 7
        when v_roll < 75 then 9
        when v_roll < 88 then 13
        when v_roll < 100 then 16
        else 21 end;
    end if;
  else
    v_count := v_count + 1;
    if v_count >= 2 then
      v_stage := v_stage + 1;
      v_count := 0;
      v_stage_changed := true;
    end if;
  end if;

  update public.member_trees
     set stage = v_stage, water_count = v_count,
         updated_at = now()
   where letter = v_owner;

  if v_fruited then
    update public.members
       set coins = least(coins + v_reward, 999999999)
     where letter = r.letter
     returning * into r;
    insert into public.wallet_ledger
      (letter, kind, coin_delta, balance_after,
       item_id, item_qty, reason)
    values (r.letter, 'tree_fruit', v_reward, r.coins,
            null, null,
            '盆栽落果：獲得金幣 ×' || v_reward
            || case when v_owner = r.letter
                    then '（自己的樹）' else '（別人的樹）' end);
  end if;

  v_settled := public.tree_settle_water(r.letter);
  return jsonb_build_object(
    'ok', true,
    'stage', v_stage, 'water_count', v_count,
    'stage_changed', v_stage_changed,
    'fruited', v_fruited, 'reward_coins', v_reward,
    'chances', (v_settled->>'chances')::int,
    'next_in_sec', (v_settled->>'next_in_sec')::int,
    'coins', r.coins, 'items', r.items,
    'owned_slimes', r.owned_slimes);
end;
$$;

revoke execute on function public.get_my_water()
  from public, anon;
revoke execute on function public.get_tree_state(uuid)
  from public, anon;
revoke execute on function public.water_tree(uuid)
  from public, anon;
grant execute on function public.get_my_water()
  to authenticated;
grant execute on function public.get_tree_state(uuid)
  to authenticated;
grant execute on function public.water_tree(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   看各人樹階段： select * from public.member_trees;
--   看澆水機會：   select * from public.member_water;
--   看落果帳本：   select * from public.wallet_ledger
--                    where kind = 'tree_fruit'
--                    order by created_at desc;
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- B13 NPC 史萊姆（源：npc.sql）
-- ------------------------------------------------------------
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
-- 規則（前端 assets/app-npc.js 同一套，台北時間為準；
-- s168 改定機率／時長／獎勵，增量小段
-- assets/npc-rates-s168.sql 只重建 npc_event_error 與
-- interact_npc 兩支函數，跑那一小段即可同步）：
-- 1. 怪盜姆德：每個冬夜時段（四景輪換第 4 格）開始，
--    每間有人在的個人房以「時間種子＋房主 uid」各擲
--    20%，中了在該房出現 4 分鐘。房間上鎖也進得去
--    （鎖只擋玩家參觀，不擋怪盜）。右鍵「抓獲」每人
--    每次出現限一次，後端抽道歉禮物：
--      史萊姆召喚券 ×1 10%／金幣 ×3 20%／金幣 ×50 5%／
--      金幣 ×30 10%／金幣 ×20 20%／小型金幣罐 ×1 35%
--    背包滿／單格達上限時不算抓獲，清出空間可再抓。
-- 2. 乞丐老萊：每小時 :00／:30 以時間種子擲 25%，
--    中了在大廳出現 3 分鐘。右鍵「賭博」每人每次出現
--    限一次：90% 輸扣 10 金幣、10% 贏加 50 金幣；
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
--    姆德照樣進得了上鎖房（出現不擋），但 s169 起抓獲／
--    遇見標記驗呼叫者有權進這間房（房主，或沒被請離且
--    未上鎖／admitted 房內訪客，與房頻道授權同一條），
--    房外直接呼叫 RPC 領不到獎勵。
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

-- ------------------------------------------------------------
-- B14 單人房留言簿（源：guestbook.sql）
-- ------------------------------------------------------------
-- ============================================================
-- 聊聊基地：單人房留言簿（s147）
--
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員、聊天、
--       金幣、背包、造型、既有留言。
--
-- ⚠️ 需要使用者親手跑這份 SQL，留言簿才會啟用（留言
--    永存資料庫）。跑之前前端點書只提示「留言簿尚未
--    啟用」，不假裝留言成功；補跑這份後立刻可用，
--    不必再推一次前端。
--
-- 規則（前端 assets/app-guestbook.js 同一套）：
-- 1. 每位會員個人房一本留言簿（桌上的書），房主與
--    參觀的人都能留言，最新一則呈現在最上面。
-- 2. 每則留言時間以資料庫 created_at 為準（系統時間），
--    前端顯示「2026/12/21  02:20」（台北時間）。
-- 3. 上鎖房只有房主與上鎖前已在房內的 admitted 訪客
--    能讀寫留言簿（s150 上鎖留人，見 room-kick.sql）；
--    被房主請離（kicked）的人擋到解鎖為止；未上鎖房
--    已核准會員可讀寫。身分只認通行證 auth.uid()，
--    留言者暱稱以 members 為準，不信前端送的名字。
-- 4. 留言上限 200 字、空留言擋下、同一人連續留言
--    至少間隔 5 秒（後端防刷，前端冷卻只是提示）。
-- 5. 刪除：房主可刪自己房任一則，留言者可刪自己
--    寫的；後端再驗一次，別人刪不掉。
-- 6. 留言永存不自動清理；讀取先載最新 100 則，
--    往下捲再載更舊的（p_before_id 分頁）。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 留言表（前端角色完全碰不到表本身，只能走 RPC）
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false;

-- s150 房內訪客名單（與 room-kick.sql 同一定義，先跑
-- 本檔也建好表，留言簿權限函數才不會找不到表）
create table if not exists public.room_guests (
  owner_letter char(1) not null check (owner_letter ~ '^[A-Z]$'),
  guest_letter char(1) not null check (guest_letter ~ '^[A-Z]$'),
  state text not null check (state in ('admitted', 'kicked')),
  updated_at timestamptz not null default now(),
  primary key (owner_letter, guest_letter),
  check (owner_letter <> guest_letter)
);
alter table public.room_guests enable row level security;
revoke all on table public.room_guests from anon, authenticated;
grant select, insert, update, delete on table public.room_guests
  to service_role;

create table if not exists public.room_guestbook (
  id            bigint generated always as identity primary key,
  owner_letter  char(1) not null check (owner_letter ~ '^[A-Z]$'),
  author_letter char(1) not null check (author_letter ~ '^[A-Z]$'),
  body          text not null
                check (char_length(btrim(body)) between 1 and 200),
  created_at    timestamptz not null default now()
);
create index if not exists room_guestbook_owner_idx
  on public.room_guestbook (owner_letter, created_at desc, id desc);
create index if not exists room_guestbook_author_idx
  on public.room_guestbook (author_letter, created_at desc);
alter table public.room_guestbook enable row level security;
revoke all on table public.room_guestbook from anon, authenticated;
grant select, insert, delete on table public.room_guestbook
  to service_role;

-- ------------------------------------------------------------
-- 2. 內部：解析呼叫者與房主、驗上鎖權限。
--    回傳 err 非 null 時呼叫端直接回錯誤，不洩漏內容。
-- ------------------------------------------------------------
create or replace function public.guestbook_resolve(
  p_owner_uid uuid,
  out me_letter char(1),
  out owner_letter char(1),
  out owner_nickname text,
  out err text)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locked boolean;
  v_state text;
  v_owner char(1);
begin
  select letter into me_letter from public.members
   where auth_uid = auth.uid() and approved;
  if me_letter is null then
    err := 'not_approved'; return;
  end if;
  select letter, nickname, room_locked
    into owner_letter, owner_nickname, v_locked
    from public.members
   where auth_uid = p_owner_uid and approved;
  if owner_letter is null then
    err := 'invalid'; return;
  end if;
  -- s150：被請離者擋到解鎖；上鎖房只有房主與 admitted
  -- 房內訪客能讀寫留言簿
  v_owner := owner_letter;
  if me_letter <> v_owner then
    select state into v_state from public.room_guests
     where room_guests.owner_letter = v_owner
       and room_guests.guest_letter = me_letter;
    if v_state = 'kicked'
       or (v_locked and v_state is distinct from 'admitted') then
      err := 'locked'; return;
    end if;
  end if;
  err := null;
end;
$$;
revoke execute on function public.guestbook_resolve(uuid)
  from public, anon, authenticated;
grant execute on function public.guestbook_resolve(uuid)
  to service_role;

-- ------------------------------------------------------------
-- 3. get_guestbook：讀某間房留言簿（最新在上）。
--    p_before_id 為 null 載最新一頁；往下捲傳目前最舊
--    一則 id 載更舊的。has_more 表示還有更舊留言。
-- ------------------------------------------------------------
create or replace function public.get_guestbook(
  p_owner_uid uuid,
  p_before_id bigint default null,
  p_limit int default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  r record;
  v_limit int := least(100, greatest(1, coalesce(p_limit, 100)));
  v_entries jsonb;
  v_count int;
begin
  select * into r from public.guestbook_resolve(p_owner_uid);
  if r.err is not null then
    return jsonb_build_object('ok', false, 'error', r.err);
  end if;

  select coalesce(jsonb_agg(e order by e_created desc, e_id desc),
                  '[]'::jsonb), count(*)
    into v_entries, v_count
    from (
      select g.id as e_id, g.created_at as e_created,
             jsonb_build_object(
               'id', g.id,
               'author_nickname', a.nickname,
               'body', g.body,
               'created_at', g.created_at,
               'can_delete', r.me_letter = r.owner_letter
                             or r.me_letter = g.author_letter
             ) as e
        from public.room_guestbook g
        join public.members a on a.letter = g.author_letter
       where g.owner_letter = r.owner_letter
         and (p_before_id is null or g.id < p_before_id)
       order by g.created_at desc, g.id desc
       limit v_limit + 1
    ) s;

  -- 多抓一則判斷 has_more，呈現只給 v_limit 則
  if v_count > v_limit then
    v_entries := (
      select coalesce(jsonb_agg(e order by ord), '[]'::jsonb)
        from (
          select e, ord
            from jsonb_array_elements(v_entries)
              with ordinality as t(e, ord)
           limit v_limit
        ) t);
  end if;

  return jsonb_build_object(
    'ok', true,
    'owner_nickname', r.owner_nickname,
    'is_owner', r.me_letter = r.owner_letter,
    'entries', v_entries,
    'has_more', v_count > v_limit);
end;
$$;

-- ------------------------------------------------------------
-- 4. post_guestbook：留言（自己房或參觀的房）。
--    error：empty 空留言／too_long 超過 200 字／
--    too_fast 5 秒內連續留言／locked 房間上鎖／
--    invalid 房主不存在／not_approved 未登入。
-- ------------------------------------------------------------
create or replace function public.post_guestbook(
  p_owner_uid uuid,
  p_body text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  r record;
  v_body text := btrim(coalesce(p_body, ''));
  g public.room_guestbook%rowtype;
  v_nick text;
begin
  select * into r from public.guestbook_resolve(p_owner_uid);
  if r.err is not null then
    return jsonb_build_object('ok', false, 'error', r.err);
  end if;
  if char_length(v_body) < 1 then
    return jsonb_build_object('ok', false, 'error', 'empty');
  end if;
  if char_length(v_body) > 200 then
    return jsonb_build_object('ok', false, 'error', 'too_long');
  end if;

  -- 鎖留言者會員列：連點／兩台裝置同時送，防刷判定不漏
  perform 1 from public.members
   where letter = r.me_letter for update;
  if exists (
    select 1 from public.room_guestbook
     where author_letter = r.me_letter
       and created_at > now() - interval '5 seconds') then
    return jsonb_build_object('ok', false, 'error', 'too_fast');
  end if;

  insert into public.room_guestbook
    (owner_letter, author_letter, body)
  values (r.owner_letter, r.me_letter, v_body)
  returning * into g;

  select nickname into v_nick from public.members
   where letter = r.me_letter;
  return jsonb_build_object(
    'ok', true,
    'entry', jsonb_build_object(
      'id', g.id,
      'author_nickname', v_nick,
      'body', g.body,
      'created_at', g.created_at,
      'can_delete', true));
end;
$$;

-- ------------------------------------------------------------
-- 5. delete_guestbook：刪一則留言。
--    房主可刪自己房任一則；留言者可刪自己寫的。
--    上鎖房非房主且非 admitted 一律擋（讀寫權限
--    同一條，s150）；被請離者擋到解鎖。
-- ------------------------------------------------------------
create or replace function public.delete_guestbook(
  p_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  g public.room_guestbook%rowtype;
  v_locked boolean;
  v_state text;
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select * into g from public.room_guestbook where id = p_id;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select room_locked into v_locked from public.members
   where letter = g.owner_letter;
  if v_me <> g.owner_letter then
    select state into v_state from public.room_guests
     where owner_letter = g.owner_letter
       and guest_letter = v_me;
    if v_state = 'kicked'
       or (coalesce(v_locked, false)
           and v_state is distinct from 'admitted') then
      return jsonb_build_object('ok', false, 'error', 'locked');
    end if;
  end if;
  if v_me <> g.owner_letter and v_me <> g.author_letter then
    return jsonb_build_object('ok', false, 'error', 'forbidden');
  end if;
  delete from public.room_guestbook where id = p_id;
  return jsonb_build_object('ok', true, 'id', p_id);
end;
$$;

revoke execute on function public.get_guestbook(uuid, bigint, int)
  from public, anon;
revoke execute on function public.post_guestbook(uuid, text)
  from public, anon;
revoke execute on function public.delete_guestbook(bigint)
  from public, anon;
grant execute on function public.get_guestbook(uuid, bigint, int)
  to authenticated;
grant execute on function public.post_guestbook(uuid, text)
  to authenticated;
grant execute on function public.delete_guestbook(bigint)
  to authenticated;

-- ------------------------------------------------------------
-- 管理員常用查詢（在 SQL Editor 執行）：
--   看全部留言： select * from public.room_guestbook
--                 order by created_at desc;
-- ------------------------------------------------------------

-- ------------------------------------------------------------
-- B15 個人房私有頻道＋上鎖留人＋請離（源：room-kick.sql，含 room-lock／room-channel-security 同一套 s150 定義）
-- ------------------------------------------------------------
-- ============================================================
-- 聊聊基地：個人房上鎖留人＋房主請離訪客（s150）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天／
--       留言，既有上鎖狀態不會被清掉。
--
-- 前置：security-upgrade.sql、security-lock.sql、
--       room-lock.sql、room-channel-security.sql 已跑過
--       （members.auth_uid／approved／room_locked／
--       room_epoch、lobby-room 與房頻道私有政策已存在），
--       且後台 Realtime → Settings 的「Allow public access
--       to channels」已關閉。前端 s150 先上線也沒關係：
--       這份還沒跑時，上鎖照常只擋新訪客、房內的人留下
--       繼續互動，請離走廣播通知誠實訪客回大廳；但被請離
--       者若改版客戶端，仍可能留在舊頻道偷聽；若連
--       s141 房頻道 SQL 都沒跑過，房內活動暫停同步、
--       不外流共用頻道。跑完這份，玩家重新整理／重連
--       後請離即有後端授權把關，不必再推前端。
--
-- 新規則（取代 s135／s141「上鎖把訪客全請回大廳」）：
-- 1. 房主上鎖：已經在房內的訪客全部留下來，繼續聊天
--    互動；上鎖只阻止新的訪客進入。上鎖當下房主前端
--    把目前在房訪客 uid 清單一起送上來，後端把他們
--    登記為 admitted（房內訪客名單），並換頻道 epoch：
--    房主與 admitted 訪客換到新頻道繼續同步，不在名單
--    上的人（新訪客、事先偷偷訂閱未上鎖房頻道的人）
--    加入不了新頻道、聽不到也送不進去。
-- 2. 房主請離：房主在自己房間右鍵訪客選「請離」，
--    kick_room_guest 把該訪客登記為 kicked 並換 epoch，
--    留下的人換新頻道；被請離者就算改版客戶端不回
--    大廳，也加入不了新頻道，偷聽不到房內活動。
-- 3. 被請離者房間仍上鎖時不能再進；房主解鎖時後端
--    清掉 kicked 登記，之後可正常參觀。未上鎖時被
--    請離也一樣先擋下（不然請離完立刻走回來），
--    房主上鎖再解鎖即可放行。
-- 4. 訪客自己主動離開參觀房時前端呼叫 leave_room_visit
--    移除 admitted 登記：上鎖後不能再走回來；重新整理
--    ／斷線重連不算離開，admitted 還在，留在原房間。
-- 5. 留言簿：admitted 訪客在上鎖房內照常讀寫留言簿；
--    kicked 或不在名單上的人，上鎖房照舊讀寫不了。
--    （留言簿表存在時本檔一併更新其權限函數；還沒跑
--    guestbook.sql 也不會被這份誤啟用。）
--
-- 殘餘邊界（誠實揭露，與 s141 相同部分不重述）：
-- * 未上鎖的房間本來就開放所有已核准會員參觀，頻道
--   政策也放行未被請離的已核准會員；上鎖或請離才是
--   隱私邊界，兩者都會換 epoch 把不在名單上的人切掉。
-- * admitted 名單以房主上鎖／請離當下前端看到的在房
--   訪客為準：剛進房、presence 還沒同步到房主畫面就
--   遇到上鎖的人，可能不在名單上而被請回大廳，再請
--   房主解鎖重進即可。
-- ============================================================

-- ------------------------------------------------------------
-- 1. 房內訪客名單：admitted＝上鎖前已在房內、可留下；
--    kicked＝被房主請離、解鎖前不能再進。只存身分證
--    英文（內部識別），前端碰不到表本身，只能走 RPC，
--    RPC 只回狀態與 epoch，不回任何人的英文。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

create table if not exists public.room_guests (
  owner_letter char(1) not null check (owner_letter ~ '^[A-Z]$'),
  guest_letter char(1) not null check (guest_letter ~ '^[A-Z]$'),
  state text not null check (state in ('admitted', 'kicked')),
  updated_at timestamptz not null default now(),
  primary key (owner_letter, guest_letter),
  check (owner_letter <> guest_letter)
);
alter table public.room_guests enable row level security;
revoke all on table public.room_guests from anon, authenticated;
grant select, insert, update, delete on table public.room_guests
  to service_role;

revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. 內部：把房主送來的在房訪客 uid 清單登記為 admitted。
--    只登記已核准會員、排除房主本人、排除已被請離的人
--    （被請離者就算改版客戶端還站在房裡，presence 還在，
--    上鎖登記也不會把他放回名單）。
-- ------------------------------------------------------------
create or replace function public.room_seed_guests(
  p_owner_letter char(1),
  p_guest_uids uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_guest_uids is null then return; end if;
  insert into public.room_guests (owner_letter, guest_letter, state)
  select p_owner_letter, m.letter, 'admitted'
    from public.members m
   where m.auth_uid = any (p_guest_uids)
     and m.approved
     and m.letter <> p_owner_letter
     and not exists (
       select 1 from public.room_guests g
        where g.owner_letter = p_owner_letter
          and g.guest_letter = m.letter
          and g.state = 'kicked')
  on conflict (owner_letter, guest_letter)
  do update set state = 'admitted', updated_at = now();
end;
$$;
revoke execute on function public.room_seed_guests(char(1), uuid[])
  from public, anon, authenticated;
grant execute on function public.room_seed_guests(char(1), uuid[])
  to service_role;

-- ------------------------------------------------------------
-- 3. 頻道授權判定（s141 版升級）：topic 格式與 epoch
--    對上，且呼叫者是房主，或（沒被請離，且房間未上鎖
--    或本人是 admitted 房內訪客），才能加入房頻道。
-- ------------------------------------------------------------
create or replace function public.can_join_room_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE 保證先驗格式才 cast：Postgres 不保證 AND
  -- 評估順序，lobby-room 這種 topic 直接 cast 會 throw
  select case
    when p_topic ~ '^room:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:[0-9]{1,18}$'
    then exists (
      select 1
        from public.members owner
        join public.members me
          on me.auth_uid = auth.uid() and me.approved
       where owner.auth_uid = split_part(p_topic, ':', 2)::uuid
         and owner.approved
         and owner.room_epoch = split_part(p_topic, ':', 3)::bigint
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
    )
    else false
  end;
$$;
revoke execute on function public.can_join_room_channel(text)
  from public, anon;
grant execute on function public.can_join_room_channel(text)
  to authenticated, service_role;

-- 前端探測：version 2＝上鎖留人＋請離後端已啟用；
-- version 1（舊 room-channel-security.sql）前端會走
-- 相容路徑（上鎖不換頻道、請離只靠廣播）。
create or replace function public.room_channel_security_ready()
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (select 1 from public.members
                  where auth_uid = auth.uid() and approved)
    then jsonb_build_object('ok', true, 'version', 2,
                            'room_kick', true)
    else jsonb_build_object('ok', false, 'error', 'not_approved')
  end;
$$;
revoke execute on function public.room_channel_security_ready()
  from public, anon;
grant execute on function public.room_channel_security_ready()
  to authenticated;

create or replace function public.is_approved_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
     where auth_uid = auth.uid() and approved
  );
$$;
revoke execute on function public.is_approved_member()
  from public, anon;
grant execute on function public.is_approved_member()
  to authenticated, service_role;

-- 房頻道／大廳頻道政策重申一次（與 s141 相同，冪等；
-- 授權判定換成上面 can_join_room_channel 新版）
drop policy if exists "approved members can receive room"
  on realtime.messages;
create policy "approved members can receive room"
  on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and public.can_join_room_channel(realtime.topic())
  );
drop policy if exists "approved members can send room"
  on realtime.messages;
create policy "approved members can send room"
  on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and public.can_join_room_channel(realtime.topic())
  );
drop policy if exists "approved members can receive lobby"
  on realtime.messages;
create policy "approved members can receive lobby"
  on realtime.messages for select to authenticated
  using (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );
drop policy if exists "approved members can send lobby"
  on realtime.messages;
create policy "approved members can send lobby"
  on realtime.messages for insert to authenticated
  with check (
    realtime.topic() = 'lobby-room'
    and realtime.messages.extension in ('broadcast', 'presence')
    and public.is_approved_member()
  );

-- ------------------------------------------------------------
-- 4. 上鎖／解鎖自己的個人房（新簽名多 p_guest_uids：
--    上鎖當下在房訪客清單。舊前端只送 p_locked，靠
--    預設值 null 照常運作；舊簽名先 drop，避免一參數
--    呼叫變成 ambiguous）。
--    上鎖：epoch +1 換頻道，清單上的人登記 admitted
--    留下繼續同步；不在清單上的舊 admitted 登記清掉
--    （事先偷偷把自己登記進來的人也一併清掉）。
--    清單為 null（登入補推本機狀態等非在房情境）時
--    不動名單。解鎖：清掉 kicked 登記，被請離者可
--    再參觀；epoch 不換，新訪客加入同一頻道。
-- ------------------------------------------------------------
drop function if exists public.set_my_room_locked(boolean);
create or replace function public.set_my_room_locked(
  p_locked boolean,
  p_guest_uids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_epoch bigint;
begin
  if p_locked is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select letter into v_letter
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  if p_locked then
    if p_guest_uids is not null then
      -- 不在目前在房清單上的 admitted 登記清掉
      delete from public.room_guests g
       where g.owner_letter = v_letter
         and g.state = 'admitted'
         and not exists (
           select 1 from public.members m
            where m.letter = g.guest_letter
              and m.auth_uid = any (p_guest_uids));
      perform public.room_seed_guests(v_letter, p_guest_uids);
    end if;
  else
    -- 解鎖：被請離者恢復可參觀
    delete from public.room_guests
     where owner_letter = v_letter and state = 'kicked';
  end if;

  update public.members
     set room_epoch = room_epoch
           + case when p_locked and not room_locked then 1 else 0 end,
         room_locked = p_locked
   where letter = v_letter
  returning room_epoch into v_epoch;
  return jsonb_build_object(
    'ok', true, 'room_locked', p_locked, 'room_epoch', v_epoch);
end;
$$;
revoke execute on function public.set_my_room_locked(boolean, uuid[])
  from public, anon;
grant execute on function public.set_my_room_locked(boolean, uuid[])
  to authenticated;

-- ------------------------------------------------------------
-- 5. 請離訪客：只有房主本人能請離自己房間的人（身分
--    只認 auth.uid()，前端指定不了別人的房間）。
--    被請離者登記 kicked、epoch +1 換頻道，留下的人
--    （p_guest_uids 清單）登記 admitted 換新頻道繼續；
--    被請離者改版客戶端也加入不了新頻道。
-- ------------------------------------------------------------
create or replace function public.kick_room_guest(
  p_guest_uid uuid,
  p_guest_uids uuid[] default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_locked boolean;
  v_guest char(1);
  v_epoch bigint;
begin
  select letter, room_locked into v_letter, v_locked
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_guest_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select letter into v_guest from public.members
   where auth_uid = p_guest_uid and approved;
  if v_guest is null or v_guest = v_letter then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  insert into public.room_guests (owner_letter, guest_letter, state)
  values (v_letter, v_guest, 'kicked')
  on conflict (owner_letter, guest_letter)
  do update set state = 'kicked', updated_at = now();

  -- 留下的人登記 admitted（seed 會排除 kicked，含剛被請離者）
  perform public.room_seed_guests(v_letter, p_guest_uids);

  update public.members
     set room_epoch = room_epoch + 1
   where letter = v_letter
  returning room_epoch into v_epoch;
  return jsonb_build_object(
    'ok', true, 'room_locked', v_locked, 'room_epoch', v_epoch);
end;
$$;
revoke execute on function public.kick_room_guest(uuid, uuid[])
  from public, anon;
grant execute on function public.kick_room_guest(uuid, uuid[])
  to authenticated;

-- ------------------------------------------------------------
-- 6. 訪客主動離開參觀房：移除自己的 admitted 登記，
--    上鎖後不能再走回來。kicked 登記保留（被請離者
--    回大廳後仍擋到解鎖為止）。重新整理不呼叫這支，
--    admitted 還在、留在原房間。
-- ------------------------------------------------------------
create or replace function public.leave_room_visit(p_owner_uid uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  select letter into v_owner from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object('ok', true);
  end if;
  delete from public.room_guests
   where owner_letter = v_owner
     and guest_letter = v_me
     and state = 'admitted';
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function public.leave_room_visit(uuid)
  from public, anon;
grant execute on function public.leave_room_visit(uuid)
  to authenticated;

-- ------------------------------------------------------------
-- 7. 查詢：自己的鎖定狀態／某間房我能不能進。
--    get_room_locked 多回 allowed 與 access
--    （owner／admitted／open／locked／kicked），前端
--    進房與頻道被拒時靠它決定留下或回大廳。
-- ------------------------------------------------------------
create or replace function public.get_my_room_locked()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_locked boolean;
  v_epoch bigint;
begin
  select room_locked, room_epoch into v_locked, v_epoch
    from public.members
   where auth_uid = auth.uid() and approved;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  return jsonb_build_object(
    'ok', true, 'room_locked', v_locked, 'room_epoch', v_epoch);
end;
$$;
revoke execute on function public.get_my_room_locked()
  from public, anon;
grant execute on function public.get_my_room_locked()
  to authenticated;

create or replace function public.get_room_locked(p_owner_uid uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_me char(1);
  v_owner char(1);
  v_locked boolean;
  v_epoch bigint;
  v_state text;
  v_access text;
begin
  select letter into v_me from public.members
   where auth_uid = auth.uid() and approved;
  if v_me is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_owner_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select letter, room_locked, room_epoch
    into v_owner, v_locked, v_epoch
    from public.members
   where auth_uid = p_owner_uid and approved;
  if v_owner is null then
    return jsonb_build_object(
      'ok', true, 'room_locked', false, 'room_epoch', 0,
      'allowed', true, 'access', 'open');
  end if;

  select state into v_state from public.room_guests
   where owner_letter = v_owner and guest_letter = v_me;

  v_access := case
    when v_me = v_owner then 'owner'
    when v_state = 'kicked' then 'kicked'
    when v_locked and v_state is distinct from 'admitted'
      then 'locked'
    when v_locked then 'admitted'
    else 'open'
  end;
  return jsonb_build_object(
    'ok', true,
    'room_locked', v_locked,
    'room_epoch', v_epoch,
    'allowed', v_access in ('owner', 'admitted', 'open'),
    'access', v_access);
end;
$$;
revoke execute on function public.get_room_locked(uuid)
  from public, anon;
grant execute on function public.get_room_locked(uuid)
  to authenticated;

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
    'room_locked', r.room_locked,
    'room_epoch', r.room_epoch,
    'server_time', extract(epoch from now()));
end;
$$;
revoke execute on function public.get_my_member()
  from public, anon;
grant execute on function public.get_my_member()
  to authenticated;

-- ------------------------------------------------------------
-- 8. 留言簿權限同步（留言簿表存在才更新函數，沒跑
--    guestbook.sql 不會被誤啟用）：admitted 訪客在
--    上鎖房內照常讀寫；kicked 一律擋到解鎖為止。
-- ------------------------------------------------------------
do $$
begin
  if to_regclass('public.room_guestbook') is null then
    return;
  end if;

  execute $fn$
  create or replace function public.guestbook_resolve(
    p_owner_uid uuid,
    out me_letter char(1),
    out owner_letter char(1),
    out owner_nickname text,
    out err text)
  language plpgsql
  stable
  security definer
  set search_path = public
  as $body$
  declare
    v_locked boolean;
    v_state text;
    v_owner char(1);
  begin
    select letter into me_letter from public.members
     where auth_uid = auth.uid() and approved;
    if me_letter is null then
      err := 'not_approved'; return;
    end if;
    select letter, nickname, room_locked
      into owner_letter, owner_nickname, v_locked
      from public.members
     where auth_uid = p_owner_uid and approved;
    if owner_letter is null then
      err := 'invalid'; return;
    end if;
    v_owner := owner_letter;
    if me_letter <> v_owner then
      select state into v_state from public.room_guests
       where room_guests.owner_letter = v_owner
         and room_guests.guest_letter = me_letter;
      -- 被請離者擋到解鎖；上鎖房只有房主與 admitted
      -- 房內訪客能讀寫留言簿
      if v_state = 'kicked'
         or (v_locked and v_state is distinct from 'admitted') then
        err := 'locked'; return;
      end if;
    end if;
    err := null;
  end;
  $body$;
  $fn$;

  execute $fn$
  create or replace function public.delete_guestbook(p_id bigint)
  returns jsonb
  language plpgsql
  security definer
  set search_path = public
  as $body$
  declare
    v_me char(1);
    g public.room_guestbook%rowtype;
    v_locked boolean;
    v_state text;
  begin
    select letter into v_me from public.members
     where auth_uid = auth.uid() and approved;
    if v_me is null then
      return jsonb_build_object('ok', false, 'error', 'not_approved');
    end if;
    select * into g from public.room_guestbook where id = p_id;
    if not found then
      return jsonb_build_object('ok', false, 'error', 'invalid');
    end if;
    select room_locked into v_locked from public.members
     where letter = g.owner_letter;
    if v_me <> g.owner_letter then
      select state into v_state from public.room_guests
       where owner_letter = g.owner_letter
         and guest_letter = v_me;
      if v_state = 'kicked'
         or (coalesce(v_locked, false)
             and v_state is distinct from 'admitted') then
        return jsonb_build_object('ok', false, 'error', 'locked');
      end if;
    end if;
    if v_me <> g.owner_letter and v_me <> g.author_letter then
      return jsonb_build_object('ok', false, 'error', 'forbidden');
    end if;
    delete from public.room_guestbook where id = p_id;
    return jsonb_build_object('ok', true, 'id', p_id);
  end;
  $body$;
  $fn$;

  execute 'revoke execute on function '
    || 'public.guestbook_resolve(uuid) '
    || 'from public, anon, authenticated';
  execute 'grant execute on function '
    || 'public.guestbook_resolve(uuid) to service_role';
  execute 'revoke execute on function '
    || 'public.delete_guestbook(bigint) from public, anon';
  execute 'grant execute on function '
    || 'public.delete_guestbook(bigint) to authenticated';
end;
$$;

-- ------------------------------------------------------------
-- 驗證（跑完看最後結果，或在 SQL Editor 逐句執行）：
--   select proname from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and proname in ('kick_room_guest', 'leave_room_visit',
--        'can_join_room_channel',
--        'room_channel_security_ready');
--   應該回 4 列。
-- 之後實測：兩位訪客在房內，房主上鎖，兩人留下照常
-- 聊天、第三人參觀顯示已鎖定進不來；房主右鍵請離
-- 其中一位，他回大廳看到提示、另一位不受影響；
-- 被請離者上鎖期間進不來，房主解鎖後可再參觀。
--
-- 回滾（萬一出問題要暫退 s141 行為，整段取消註解跑；
-- 注意回滾後上鎖會回到把訪客全請回大廳的舊行為）：
--   -- 重跑舊版 room-channel-security.sql 前先確認
--   -- 那份已同步 s150，否則請用 git 歷史的 s141 版。
-- ------------------------------------------------------------
select proname from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('kick_room_guest', 'leave_room_visit',
     'can_join_room_channel', 'room_channel_security_ready')
 order by proname;

-- ------------------------------------------------------------
-- B16 聊天訊息自動清理函數與每日排程（源：messages-cleanup.sql，已拿掉立刻清理）
-- ------------------------------------------------------------
-- ============================================================
-- 大廳聊天室：聊天訊息自動清理（保留近 30 天、上限 5000 則）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行。
--
-- 做什麼：
-- 0. 修即時推播欄位清單：security-upgrade.sql 為了不公開
--    member_letter，把 messages 加入 supabase_realtime 時
--    用了欄位清單，但漏了主鍵 id。Postgres 規定清單必須
--    涵蓋 replica identity（預設＝主鍵），否則整張表
--    不能 DELETE／UPDATE（錯誤 42P10），清理會直接失敗。
--    這裡把 id 補進清單、member_letter 照樣不公開；
--    不要改 replica identity full——那會要求清單涵蓋
--    全部欄位（含 member_letter），一樣報錯又洩英文。
-- 1. 建立 cleanup_messages()：刪掉 30 天前的訊息；
--    若總數仍超過 5000 則，再刪最舊的到 5000 則為止。
--    （前端本來就只載入最近 100 則，清理不影響使用；
--     狀態通知 kind='status' 一併清理。）
-- 2. 用 pg_cron 排程每天台北時間凌晨 03:17 自動跑一次
--    （免費方案可用）。pg_cron 啟用不了時整份不會中斷，
--    會跳出提示，照檔尾說明改用後台排程或手動執行。
-- 3. 最後立刻先清一次，讓舊訊息馬上瘦身。
--    ⚠️ 這一步會真的刪掉 30 天前／超過上限的舊訊息，
--    刪了不能復原；想先看數量，把最後一行 select
--    改成註解，改跑檔尾的驗證查詢確認後再手動執行。
--
-- 執行權限：cleanup_messages 只開放 service_role 與
-- 排程（postgres），前端 anon/authenticated 都不能呼叫，
-- 沒人能靠它刪別人的聊天紀錄。
-- ============================================================

-- ------------------------------------------------------------
-- 0. 修 42P10：replica identity 維持預設（主鍵 id），
--    並把 id 補進即時推播欄位清單（member_letter 不公開）。
--    可重複執行：每次都先移除再以正確清單加回。
-- ------------------------------------------------------------
alter table public.messages replica identity default;

do $$
begin
  if not exists (select 1 from pg_publication
                  where pubname = 'supabase_realtime') then
    raise notice '找不到 supabase_realtime publication，跳過欄位清單修正。';
    return;
  end if;
  if exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime'
       and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime drop table public.messages;
  end if;
  alter publication supabase_realtime add table public.messages
    (id, msg_id, client_id, name, text, kind, sticker, status,
     color, created_at);
end $$;

create index if not exists messages_created_at_idx
  on public.messages (created_at desc);

create or replace function public.cleanup_messages(
  p_keep_days int default 30, p_max_rows int default 5000)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old int := 0;
  v_cap int := 0;
  v_left int := 0;
begin
  if p_keep_days is null or p_keep_days < 1 or p_keep_days > 3650
     or p_max_rows is null or p_max_rows < 100
     or p_max_rows > 1000000 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  delete from public.messages
   where created_at < now() - make_interval(days => p_keep_days);
  get diagnostics v_old = row_count;

  delete from public.messages
   where id in (
     select id from public.messages
      order by created_at desc, id desc
      offset p_max_rows
   );
  get diagnostics v_cap = row_count;

  select count(*) into v_left from public.messages;

  return jsonb_build_object(
    'ok', true,
    'deleted_old', v_old,
    'deleted_over_cap', v_cap,
    'remaining', v_left,
    'keep_days', p_keep_days,
    'max_rows', p_max_rows);
end;
$$;

revoke execute on function public.cleanup_messages(int, int)
  from public, anon, authenticated;
grant execute on function public.cleanup_messages(int, int)
  to service_role;

-- ------------------------------------------------------------
-- 每日排程（pg_cron）。19:17 UTC = 台北時間隔天 03:17。
-- 重跑會先移除同名舊排程再重建，不會重複排。
-- ------------------------------------------------------------
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron 啟用失敗（%），跳過自動排程；請照檔尾說明處理。',
      sqlerrm;
    return;
  end;

  if exists (select 1 from cron.job
              where jobname = 'lobby-cleanup-messages') then
    perform cron.unschedule('lobby-cleanup-messages');
  end if;
  perform cron.schedule(
    'lobby-cleanup-messages',
    '17 19 * * *',
    'select public.cleanup_messages()');
  raise notice '已排程：每天台北時間 03:17 自動清理訊息（保留 30 天、上限 5000 則）。';
exception when others then
  raise notice '排程建立失敗（%），清理函數已建好，可照檔尾說明手動排程。',
    sqlerrm;
end $$;

-- （總冊版拿掉立刻清理：只建函數與每日排程，不刪現有訊息）

-- ============================================================
-- 驗證（在 SQL Editor 逐句執行看結果）：
--   select count(*) as total, min(created_at) as oldest,
--          max(created_at) as newest from public.messages;
--   select jobname, schedule, command, active from cron.job
--    where jobname = 'lobby-cleanup-messages';
--   -- 最近排程執行結果：
--   select status, return_message, start_time
--     from cron.job_run_details
--    order by start_time desc limit 5;
--
-- pg_cron 啟用不了時的替代做法（擇一）：
-- A. 後台左側 Database → Extensions → 搜尋 pg_cron →
--    Enable，再重跑這份 SQL。
-- B. 後台左側 Database → Cron（若有）→ Create job →
--    名稱 lobby-cleanup-messages、排程 17 19 * * *、
--    指令 select public.cleanup_messages();
-- C. 不排程，想到時在 SQL Editor 手動執行：
--      select public.cleanup_messages();
-- 調整保留天數／上限：改排程指令參數即可，例如
--   select public.cleanup_messages(14, 3000);
-- ============================================================

-- ------------------------------------------------------------
-- B17 管理員後台（s162 新增；規格見正規化總冊第 7、14 類）
-- ------------------------------------------------------------
-- 做什麼：
-- 1. members 新增 is_admin（預設 false）。管理員只能由
--    SQL Editor 手動指定（本段最後的「第 3 段」註解），
--    前端任何路徑都改不了這個欄位。
-- 2. admin_* RPC：市集目錄上架／下架／改價、看會員清單、
--    解鎖帳號。每個函數開頭先驗 is_admin_member()
--    （auth.uid 綁定＋approved＋is_admin），非管理員
--    一律回 {ok:false,error:'not_admin'} 且不做任何事。
--    前端按鈕只對管理員顯示只是介面，防線在這裡。
-- 3. get_shop_catalog：已核准會員讀市集目錄（價格與
--    上下架），前端開市集顯示用，後台改價立刻反映。
-- 4. admin_audit_log：管理員操作全紀錄（誰、何時、改了
--    什麼、舊值→新值），前端表格權限全無，只能經
--    admin_health_summary 讀最近紀錄。
-- 會員清單不回 pin_hash／pin_cipher／auth_uid。
-- ------------------------------------------------------------
alter table public.members
  add column if not exists is_admin boolean not null default false;

create table if not exists public.admin_audit_log (
  id           bigint generated always as identity primary key,
  actor_letter char(1) check (actor_letter ~ '^[A-Z]$'),
  action       text not null,
  target       text not null default '',
  detail       jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists admin_audit_log_created_idx
  on public.admin_audit_log (created_at desc, id desc);
alter table public.admin_audit_log enable row level security;
revoke all on table public.admin_audit_log from anon, authenticated;
grant select, insert on table public.admin_audit_log to service_role;

-- 目前登入者是不是管理員（只認後端綁定，前端傳什麼都不算）
create or replace function public.is_admin_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.members
     where auth_uid = auth.uid() and approved and is_admin);
$$;

-- 管理員的英文（不是管理員回 null），admin_* 共用閘門
create or replace function public.admin_actor_letter()
returns char(1)
language sql
stable
security definer
set search_path = public
as $$
  select letter from public.members
   where auth_uid = auth.uid() and approved and is_admin;
$$;

-- 寫操作紀錄（內部用，前端角色不能直接呼叫灌紀錄）
create or replace function public.admin_log(
  p_actor char(1), p_action text, p_target text, p_detail jsonb)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.admin_audit_log
    (actor_letter, action, target, detail)
  values (p_actor, left(coalesce(p_action, ''), 60),
          left(coalesce(p_target, ''), 120),
          coalesce(p_detail, '{}'::jsonb));
$$;

-- 前端開站問一次：我是不是管理員（決定按鈕顯示與否）
create or replace function public.admin_whoami()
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
    'ok', true, 'is_admin', r.is_admin,
    'letter', r.letter, 'nickname', r.nickname);
end;
$$;

-- 市集目錄（玩家顯示用）：已核准會員可讀價格與上下架，
-- 購買仍由 buy_shop_item 在後端驗價，這裡只是顯示來源
create or replace function public.get_shop_catalog()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_approved_member() then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', kind, 'item_id', item_id, 'name', name,
             'icon', icon, 'price', price, 'active', active,
             'sort', sort, 'slime_type', slime_type)
           order by kind, sort, item_id)
      from public.shop_catalog), '[]'::jsonb));
end;
$$;

-- 管理員看全部目錄（含下架與限購設定）
create or replace function public.admin_list_catalog()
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
  return jsonb_build_object('ok', true, 'items', coalesce((
    select jsonb_agg(jsonb_build_object(
             'kind', kind, 'item_id', item_id, 'name', name,
             'icon', icon, 'price', price, 'active', active,
             'limit_per_account', limit_per_account, 'sort', sort,
             'slime_type', slime_type)
           order by kind, sort, item_id)
      from public.shop_catalog), '[]'::jsonb));
end;
$$;

-- 管理員改價／上架／下架：驗管理員、驗價格範圍，
-- 更新後寫操作紀錄（舊→新），回傳更新後那一列
create or replace function public.admin_update_catalog(
  p_kind text, p_item_id text, p_price bigint, p_active boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  c public.shop_catalog%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if p_kind not in ('slime', 'item')
     or coalesce(p_item_id, '') !~ '^[a-z0-9-]{1,40}$'
     or p_price is null or p_price < 1 or p_price > 999999999
     or p_active is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  select * into c from public.shop_catalog
   where kind = p_kind and item_id = p_item_id
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  update public.shop_catalog
     set price = p_price, active = p_active
   where kind = p_kind and item_id = p_item_id;
  perform public.admin_log(v_actor, 'update_catalog',
    p_kind || ':' || p_item_id,
    jsonb_build_object(
      'name', c.name,
      'old_price', c.price, 'new_price', p_price,
      'old_active', c.active, 'new_active', p_active));
  return jsonb_build_object('ok', true, 'item', jsonb_build_object(
    'kind', p_kind, 'item_id', p_item_id, 'name', c.name,
    'icon', c.icon, 'price', p_price, 'active', p_active,
    'limit_per_account', c.limit_per_account, 'sort', c.sort));
end;
$$;

-- 管理員看會員清單：不含 pin_hash／pin_cipher／auth_uid。
-- v1.2.0 加 last_seen_at／is_test_account，依最近登入
-- 排序（沒紀錄排最後）；在線標示走 B21
-- admin_online_letters 以 presence uid 對回英文。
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

-- 管理員解鎖帳號：驗管理員後走既有 unlock_member
-- （清失敗次數／10 分鐘鎖／當日次數／管理員鎖定），寫紀錄
create or replace function public.admin_unlock_member(p_letter text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  v_letter text := upper(btrim(coalesce(p_letter, '')));
  r jsonb;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  r := public.unlock_member(v_letter);
  if coalesce((r ->> 'ok')::boolean, false) then
    perform public.admin_log(v_actor, 'unlock_member',
      v_letter, '{}'::jsonb);
  end if;
  return r;
end;
$$;

revoke execute on function public.is_admin_member()
  from public, anon;
grant execute on function public.is_admin_member()
  to authenticated;
revoke execute on function public.admin_actor_letter()
  from public, anon, authenticated;
grant execute on function public.admin_actor_letter()
  to service_role;
revoke execute on function public.admin_log(char, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_log(char, text, text, jsonb)
  to service_role;
revoke execute on function public.admin_whoami()
  from public, anon;
grant execute on function public.admin_whoami()
  to authenticated;
revoke execute on function public.get_shop_catalog()
  from public, anon;
grant execute on function public.get_shop_catalog()
  to authenticated;
revoke execute on function public.admin_list_catalog()
  from public, anon;
grant execute on function public.admin_list_catalog()
  to authenticated;
revoke execute on function public.admin_update_catalog(text, text, bigint, boolean)
  from public, anon;
grant execute on function public.admin_update_catalog(text, text, bigint, boolean)
  to authenticated;
revoke execute on function public.admin_list_members()
  from public, anon;
grant execute on function public.admin_list_members()
  to authenticated;
revoke execute on function public.admin_unlock_member(text)
  from public, anon;
grant execute on function public.admin_unlock_member(text)
  to authenticated;

-- ============================================================
-- 第 3 段：指定管理員（B＋C 跑完、截圖給明希確認後才跑，
-- 不要跟 B＋C 一起 Run）。把 ? 換成你自己的身分證英文，
-- 取消註解跑這兩行；第二行應只回你自己一列。
--   update public.members set is_admin = true where letter = '?';
--   select letter, nickname, is_admin from public.members
--    where is_admin;
-- 取消管理員：update public.members set is_admin = false
--    where letter = 'X';（換成對方英文）
-- ============================================================

-- ------------------------------------------------------------
-- B18 備份（s162 新增；規格見正規化總冊第 12 類）
-- ------------------------------------------------------------
-- 做什麼：
-- 1. backup_snapshots／backup_tables：每日 pg_cron
--    台北 03:37 把 19 張資料表整表複製成 jsonb 快照
--    （每表筆數＋md5 校驗），只讀來源、絕不刪改正式
--    資料；快照保留最近 30 份，舊快照自動輪替刪除
--    （刪的是備份副本，不是正式資料）。
-- 2. 管理員後台：立即備份（admin_run_backup）、看狀態
--    （admin_backup_status）、下載整份 JSON
--    （admin_export_backup）。匯出含 pin_hash／
--    pin_cipher（還原必需），視同密碼檔私人保存。
-- 3. restore_backup（只給 service_role／SQL Editor，
--    前端呼叫不了）：只補回缺少的列，不覆蓋、不刪除，
--    補完校正 identity 序號。覆蓋式還原不做一鍵，
--    先匯出＋截圖確認再逐表手動（見總冊第 12 類）。
-- health_checks 不備份（監控紀錄可重建）。
-- ------------------------------------------------------------
create table if not exists public.backup_snapshots (
  id          bigint generated always as identity primary key,
  label       text not null default 'daily',
  taken_at    timestamptz not null default now(),
  table_count int not null default 0,
  total_rows  bigint not null default 0
);
create table if not exists public.backup_tables (
  snapshot_id bigint not null
              references public.backup_snapshots (id)
              on delete cascade,
  table_name  text not null,
  row_count   bigint not null default 0,
  checksum    text not null default '',
  rows        jsonb not null default '[]'::jsonb,
  primary key (snapshot_id, table_name)
);
alter table public.backup_snapshots enable row level security;
alter table public.backup_tables enable row level security;
revoke all on table public.backup_snapshots from anon, authenticated;
revoke all on table public.backup_tables from anon, authenticated;
grant select, insert, update, delete
  on table public.backup_snapshots to service_role;
grant select, insert, update, delete
  on table public.backup_tables to service_role;

-- 備份的表格清單（固定白名單，順序＝還原順序：
-- 被參照的表在前，如 redeem_codes 在 redeem_redemptions 前）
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

-- 做一份快照（排程與管理員手動共用；前端角色不能直接呼叫）
create or replace function public.run_backup(
  p_label text default 'daily', p_keep int default 30)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id bigint;
  v_tbl text;
  v_rows jsonb;
  v_total bigint := 0;
  v_tables jsonb := '[]'::jsonb;
begin
  if p_keep is null or p_keep < 1 or p_keep > 365 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  insert into public.backup_snapshots (label)
  values (left(coalesce(nullif(btrim(p_label), ''), 'daily'), 40))
  returning id into v_id;
  foreach v_tbl in array public.backup_table_list() loop
    if to_regclass('public.' || v_tbl) is null then
      continue;
    end if;
    execute format(
      'select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb)
         from public.%I t', v_tbl)
      into v_rows;
    insert into public.backup_tables
      (snapshot_id, table_name, row_count, checksum, rows)
    values (v_id, v_tbl, jsonb_array_length(v_rows),
            md5(v_rows::text), v_rows);
    v_total := v_total + jsonb_array_length(v_rows);
    v_tables := v_tables || jsonb_build_array(jsonb_build_object(
      'table_name', v_tbl,
      'row_count', jsonb_array_length(v_rows)));
  end loop;
  update public.backup_snapshots
     set table_count = jsonb_array_length(v_tables),
         total_rows = v_total
   where id = v_id;
  -- 輪替：只保留最近 p_keep 份快照（刪舊備份副本，
  -- 不碰任何正式資料表）
  delete from public.backup_snapshots
   where id in (select id from public.backup_snapshots
                 order by taken_at desc, id desc
                 offset p_keep);
  return jsonb_build_object(
    'ok', true, 'snapshot_id', v_id,
    'label', left(coalesce(nullif(btrim(p_label), ''), 'daily'), 40),
    'taken_at', now(), 'total_rows', v_total,
    'tables', v_tables);
end;
$$;

-- 還原：只補缺少的列（on conflict do nothing），
-- 不覆蓋現有資料、不刪任何東西。只給 SQL Editor 用。
-- 注意：還原前先跑總冊 B＋C 確認結構是同版本，
-- 快照之後新增的欄位在舊快照裡沒有值（會補 null，
-- not null 欄位可能擋下該表還原，先截圖給明希看）。
create or replace function public.restore_backup(p_snapshot_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tbl text;
  v_rows jsonb;
  v_inserted bigint;
  v_identity boolean;
  v_seq text;
  v_result jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.backup_snapshots
                  where id = p_snapshot_id) then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  foreach v_tbl in array public.backup_table_list() loop
    select rows into v_rows from public.backup_tables
     where snapshot_id = p_snapshot_id and table_name = v_tbl;
    if v_rows is null or jsonb_array_length(v_rows) = 0
       or to_regclass('public.' || v_tbl) is null then
      continue;
    end if;
    select exists (
      select 1 from pg_attribute a
       where a.attrelid = ('public.' || v_tbl)::regclass
         and a.attidentity in ('a', 'd'))
      into v_identity;
    execute format(
      'insert into public.%I %s
       select * from jsonb_populate_recordset(null::public.%I, $1)
       on conflict do nothing',
      v_tbl,
      case when v_identity then 'overriding system value' else '' end,
      v_tbl)
      using v_rows;
    get diagnostics v_inserted = row_count;
    v_seq := pg_get_serial_sequence('public.' || v_tbl, 'id');
    if v_seq is not null then
      execute format(
        'select setval(%L, coalesce(
           (select max(id) from public.%I), 1), true)',
        v_seq, v_tbl);
    end if;
    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'table_name', v_tbl, 'inserted', v_inserted));
  end loop;
  return jsonb_build_object(
    'ok', true, 'snapshot_id', p_snapshot_id, 'tables', v_result);
end;
$$;

-- 管理員：立即備份
create or replace function public.admin_run_backup()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  r jsonb;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  r := public.run_backup('manual', 30);
  if coalesce((r ->> 'ok')::boolean, false) then
    perform public.admin_log(v_actor, 'run_backup',
      coalesce(r ->> 'snapshot_id', ''), r);
    -- s163：備份完立刻重跑健康檢查，健康頁／紅點
    -- 不再停在備份前的「還沒有任何備份」舊紀錄
    -- （run_health_check 在 B19，呼叫時才解析）。
    perform public.run_health_check();
  end if;
  return r;
end;
$$;

-- 管理員：備份狀態（最近 10 份＋排程狀態）
create or replace function public.admin_backup_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_jobs jsonb := null;
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if to_regclass('cron.job') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
               'jobname', jobname, 'schedule', schedule,
               'active', active) order by jobname), '[]'::jsonb)
        from cron.job
       where jobname like 'lobby-%'
    $q$ into v_jobs;
  end if;
  return jsonb_build_object(
    'ok', true,
    'snapshots', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', id, 'label', label, 'taken_at', taken_at,
               'table_count', table_count, 'total_rows', total_rows)
             order by taken_at desc, id desc)
        from (select * from public.backup_snapshots
               order by taken_at desc, id desc limit 10) s),
      '[]'::jsonb),
    'jobs', v_jobs,
    'server_time', now());
end;
$$;

-- 管理員：下載整份備份 JSON（不給 id 就用最新一份）。
-- ⚠️ 內容含 pin_hash／pin_cipher，視同密碼檔私人保存。
create or replace function public.admin_export_backup(
  p_snapshot_id bigint default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_actor char(1) := public.admin_actor_letter();
  s public.backup_snapshots%rowtype;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  select * into s from public.backup_snapshots
   where p_snapshot_id is null or id = p_snapshot_id
   order by taken_at desc, id desc
   limit 1;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'no_backup');
  end if;
  return jsonb_build_object(
    'ok', true,
    'exported_at', now(),
    'snapshot', jsonb_build_object(
      'id', s.id, 'label', s.label, 'taken_at', s.taken_at,
      'table_count', s.table_count, 'total_rows', s.total_rows),
    'tables', coalesce((
      select jsonb_object_agg(table_name, rows)
        from public.backup_tables
       where snapshot_id = s.id), '{}'::jsonb));
end;
$$;

revoke execute on function public.backup_table_list()
  from public, anon, authenticated;
grant execute on function public.backup_table_list()
  to service_role;
revoke execute on function public.run_backup(text, int)
  from public, anon, authenticated;
grant execute on function public.run_backup(text, int)
  to service_role;
revoke execute on function public.restore_backup(bigint)
  from public, anon, authenticated;
grant execute on function public.restore_backup(bigint)
  to service_role;
revoke execute on function public.admin_run_backup()
  from public, anon;
grant execute on function public.admin_run_backup()
  to authenticated;
revoke execute on function public.admin_backup_status()
  from public, anon;
grant execute on function public.admin_backup_status()
  to authenticated;
revoke execute on function public.admin_export_backup(bigint)
  from public, anon;
grant execute on function public.admin_export_backup(bigint)
  to authenticated;

-- 每日備份排程（pg_cron）。19:37 UTC = 台北隔天 03:37，
-- 在訊息清理 03:17 之後。重跑先移除同名舊排程再重建。
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron 啟用失敗（%），備份排程跳過；管理員後台仍可手動立即備份。',
      sqlerrm;
    return;
  end;
  if exists (select 1 from cron.job
              where jobname = 'lobby-daily-backup') then
    perform cron.unschedule('lobby-daily-backup');
  end if;
  perform cron.schedule(
    'lobby-daily-backup',
    '37 19 * * *',
    'select public.run_backup(''daily'', 30)');
  raise notice '已排程：每天台北時間 03:37 自動備份（保留 30 份）。';
exception when others then
  raise notice '備份排程建立失敗（%），備份函數已建好，可照 B16 檔尾說明手動排程。',
    sqlerrm;
end $$;

-- ------------------------------------------------------------
-- B19 監控：健康檢查與異常（s162 新增；總冊第 13 類）
-- ------------------------------------------------------------
-- 做什麼：pg_cron 每 10 分鐘跑 run_health_check()，
-- 檢查會員／核准數、管理員鎖定中人數、市集上架數、
-- 最後備份新鮮度、三個排程是否存在且啟用，結果寫
-- health_checks（保留 30 天，只刪監控紀錄）。
-- 異常通知不寄 email、不註冊外部服務：管理員登入後
-- 前端每 5 分鐘問 admin_health_summary，有異常亮
-- 紅點＋站內提示（s162 鈴鐺與系統通知已移除）。人不在網站上
-- 不會收到推播，這是免費與個資紅線下的誠實邊界。
-- s163：摘要只讀排程紀錄會落後（備份完健康頁還說
-- 沒備份），新增 admin_refresh_health 給管理員即時
-- 重跑檢查；手動備份成功後也自動重跑一次。已上線
-- 環境只需跑 assets/admin-health-refresh.sql 一段。
-- ------------------------------------------------------------
create table if not exists public.health_checks (
  id         bigint generated always as identity primary key,
  checked_at timestamptz not null default now(),
  status     text not null check (status in ('ok', 'warn', 'fail')),
  detail     jsonb not null default '{}'::jsonb
);
create index if not exists health_checks_checked_idx
  on public.health_checks (checked_at desc, id desc);
alter table public.health_checks enable row level security;
revoke all on table public.health_checks from anon, authenticated;
grant select, insert, delete on table public.health_checks
  to service_role;

create or replace function public.run_health_check()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_members int;
  v_approved int;
  v_admin_locked int;
  v_locked_now int;
  v_catalog_active int;
  v_messages bigint;
  v_last_backup timestamptz;
  v_jobs jsonb := null;
  v_alerts jsonb := '[]'::jsonb;
  v_status text := 'ok';
  v_detail jsonb;
  v_job text;
begin
  select count(*), count(*) filter (where approved),
         count(*) filter (where admin_locked),
         count(*) filter (where locked_until > now())
    into v_members, v_approved, v_admin_locked, v_locked_now
    from public.members;
  select count(*) into v_catalog_active
    from public.shop_catalog where active;
  select count(*) into v_messages from public.messages;
  select max(taken_at) into v_last_backup
    from public.backup_snapshots;
  if to_regclass('cron.job') is not null then
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object(
               'jobname', jobname, 'schedule', schedule,
               'active', active) order by jobname), '[]'::jsonb)
        from cron.job
       where jobname like 'lobby-%'
    $q$ into v_jobs;
  end if;

  if v_members = 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'no_members', 'level', 'fail',
      'message', '會員表是空的，請立刻檢查資料庫'));
  end if;
  if v_members > 0 and v_approved = 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'no_approved', 'level', 'fail',
      'message', '沒有已核准會員，大家可能都進不了大廳'));
  end if;
  if v_admin_locked > 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'admin_locked', 'level', 'warn',
      'message', '有 ' || v_admin_locked
        || ' 位會員被管理員鎖定，等你到後台會員分頁解鎖'));
  end if;
  if v_catalog_active = 0 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'catalog_empty', 'level', 'warn',
      'message', '市集沒有任何上架商品'));
  end if;
  if v_last_backup is null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'no_backup', 'level', 'warn',
      'message', '還沒有任何備份，請到後台備份分頁按立即備份'));
  elsif v_last_backup < now() - interval '26 hours' then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'backup_stale', 'level', 'warn',
      'message', '最後備份已超過 26 小時，備份排程可能停了'));
  end if;
  if v_jobs is null then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'no_cron', 'level', 'warn',
      'message', 'pg_cron 未啟用，自動清理／備份／監控都不會跑'));
  else
    foreach v_job in array array[
      'lobby-cleanup-messages', 'lobby-daily-backup',
      'lobby-health-check'] loop
      if not exists (
        select 1 from jsonb_array_elements(v_jobs) j
         where j ->> 'jobname' = v_job
           and coalesce((j ->> 'active')::boolean, false)) then
        v_alerts := v_alerts || jsonb_build_array(
          jsonb_build_object(
            'code', 'job_missing', 'level', 'warn',
            'message', '排程 ' || v_job || ' 不存在或未啟用'));
      end if;
    end loop;
  end if;
  if v_messages >= 4900 then
    v_alerts := v_alerts || jsonb_build_array(jsonb_build_object(
      'code', 'messages_near_cap', 'level', 'warn',
      'message', '聊天訊息接近 5000 則上限，確認清理排程有在跑'));
  end if;

  if exists (select 1 from jsonb_array_elements(v_alerts) a
              where a ->> 'level' = 'fail') then
    v_status := 'fail';
  elsif jsonb_array_length(v_alerts) > 0 then
    v_status := 'warn';
  end if;
  v_detail := jsonb_build_object(
    'members', v_members, 'approved', v_approved,
    'admin_locked', v_admin_locked, 'locked_now', v_locked_now,
    'catalog_active', v_catalog_active, 'messages', v_messages,
    'last_backup_at', v_last_backup, 'jobs', v_jobs,
    'alerts', v_alerts);
  insert into public.health_checks (status, detail)
  values (v_status, v_detail);
  delete from public.health_checks
   where checked_at < now() - interval '30 days';
  return jsonb_build_object(
    'ok', true, 'status', v_status,
    'checked_at', now(), 'detail', v_detail);
end;
$$;

-- 管理員：健康摘要（前端紅點輪詢＋健康分頁共用）
create or replace function public.admin_health_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  h public.health_checks%rowtype;
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  select * into h from public.health_checks
   order by checked_at desc, id desc limit 1;
  return jsonb_build_object(
    'ok', true,
    'status', coalesce(h.status, 'unknown'),
    'checked_at', h.checked_at,
    'detail', coalesce(h.detail, '{}'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
               'checked_at', checked_at, 'status', status)
             order by checked_at desc, id desc)
        from (select * from public.health_checks
               order by checked_at desc, id desc limit 12) r),
      '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object(
               'actor_letter', actor_letter, 'action', action,
               'target', target, 'detail', detail,
               'created_at', created_at)
             order by created_at desc, id desc)
        from (select * from public.admin_audit_log
               order by created_at desc, id desc limit 20) a),
      '[]'::jsonb),
    'server_time', now());
end;
$$;

-- 管理員：即時健康檢查（s163）。健康摘要只讀
-- pg_cron 每 10 分鐘寫的紀錄，備份完立刻看健康
-- 頁會停在舊狀態；前端開健康分頁／按重新整理／
-- 備份解鎖後改呼叫這支，先即時重跑檢查再回摘要。
-- 權限同其他 admin_*：後端驗 is_admin，非管理員
-- 回 not_admin；run_health_check 本身仍不給前端。
create or replace function public.admin_refresh_health()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.admin_actor_letter() is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  perform public.run_health_check();
  return public.admin_health_summary();
end;
$$;

revoke execute on function public.run_health_check()
  from public, anon, authenticated;
grant execute on function public.run_health_check()
  to service_role;
revoke execute on function public.admin_finish_operation(char, text, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_finish_operation(char, text, text, text, jsonb)
  to service_role;
revoke execute on function public.admin_apply_grant(char, text, text, bigint, text)
  from public, anon, authenticated;
grant execute on function public.admin_apply_grant(char, text, text, bigint, text)
  to service_role;
revoke execute on function public.admin_health_summary()
  from public, anon;
grant execute on function public.admin_health_summary()
  to authenticated;
revoke execute on function public.admin_refresh_health()
  from public, anon;
grant execute on function public.admin_refresh_health()
  to authenticated;

-- 健康檢查排程：每 10 分鐘一次
do $$
begin
  begin
    create extension if not exists pg_cron;
  exception when others then
    raise notice 'pg_cron 啟用失敗（%），監控排程跳過；後台健康分頁會顯示無排程警告。',
      sqlerrm;
    return;
  end;
  if exists (select 1 from cron.job
              where jobname = 'lobby-health-check') then
    perform cron.unschedule('lobby-health-check');
  end if;
  perform cron.schedule(
    'lobby-health-check',
    '*/10 * * * *',
    'select public.run_health_check()');
  raise notice '已排程：每 10 分鐘健康檢查一次。';
exception when others then
  raise notice '監控排程建立失敗（%），健康檢查函數已建好，可照 B16 檔尾說明手動排程。',
    sqlerrm;
end $$;

-- ------------------------------------------------------------
-- B20 活動閘門（v1.1.3 新增；總冊第 3、13、14 類）
-- ------------------------------------------------------------
-- 做什麼：每週深度檢查前先查過去 7 天有沒有真人使用，
-- 七天無人就跳過整套檢查。login_member 成功（B7）與
-- 進大廳 touch_presence 都寫 members.last_seen_at；
-- activity_gate 只回彙總、不回英文／暱稱，測試帳號
-- is_test_account=true 不計入，查不到 fail-open
-- （should_run=true 照常檢查、不誤跳）。即時路徑
-- （presence／房頻道／進出房）完全不動。
-- 已上線環境只需跑 assets/activity-gate.sql 整份，
-- 不必重跑 B＋C；標記測試帳號另在 SQL Editor 手動跑
-- update ... set is_test_account=true where letter='?'
-- （引號內換測試帳號英文，不要寫進公開檔案）。
-- ------------------------------------------------------------
-- 活動欄位：last_seen_at 只記最後一次真人登入／進大廳
-- 的時間（不記行為內容）；is_test_account 只由管理員在
-- SQL Editor 手動標記，前端任何路徑都改不了。既有列
-- last_seen_at 先留 null，下面只用既有痕跡回填 null，
-- 不覆蓋之後登入／進大廳寫入的新時間，也不刪資料。
alter table public.members
  add column if not exists last_seen_at timestamptz,
  add column if not exists is_test_account boolean
    not null default false;

-- 回填：每人取既有活動痕跡的最大時間，只填 null。
-- 痕跡只用能歸到本人的紀錄：聊天、錢包帳本、留言簿、
-- 序號兌換、NPC 互動。重跑時已有時間不覆蓋（冪等）。
with traces as (
  select member_letter as letter, max(created_at) as seen_at
    from public.messages
   where member_letter is not null
   group by member_letter
  union all
  select letter, max(created_at)
    from public.wallet_ledger
   group by letter
  union all
  select author_letter, max(created_at)
    from public.room_guestbook
   group by author_letter
  union all
  select letter, max(redeemed_at)
    from public.redeem_redemptions
   group by letter
  union all
  select letter, max(created_at)
    from public.npc_interactions
   group by letter
), latest as (
  select letter, max(seen_at) as seen_at
    from traces
   group by letter
)
update public.members m
   set last_seen_at = latest.seen_at
  from latest
 where m.letter = latest.letter
   and m.last_seen_at is null
   and latest.seen_at is not null;

-- touch_presence()：進大廳後前端背景呼叫一次。
-- 身分只認 auth.uid() 綁定＋approved，只能更新自己；
-- last_seen_at 為 null 或超過 1 小時才寫，連續重新整理
-- 不會一直寫資料庫。回傳不帶英文／暱稱。
create or replace function public.touch_presence()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_letter char(1);
  v_seen timestamptz;
  v_updated boolean := false;
begin
  select letter, last_seen_at into v_letter, v_seen
    from public.members
   where auth_uid = auth.uid() and approved
   for update;
  if not found then
    return jsonb_build_object('ok', false,
      'error', 'not_approved');
  end if;
  if v_seen is null
     or v_seen < now() - interval '1 hour' then
    update public.members
       set last_seen_at = now()
     where letter = v_letter
     returning last_seen_at into v_seen;
    v_updated := true;
  end if;
  return jsonb_build_object(
    'ok', true, 'last_seen_at', v_seen,
    'updated', v_updated);
end;
$$;

revoke execute on function public.touch_presence()
  from public, anon;
grant execute on function public.touch_presence()
  to authenticated;

-- activity_gate(p_days)：每週深度檢查前的活動閘門。
-- 只給已核准會員呼叫（SQL Editor 的 postgres 本來就能
-- 直接查 members，驗證時一併放行看彙總；anon／未核准
-- 一律拿不到彙總）。只回彙總，不回任何英文／暱稱：
--   active_members   p_days 內有活動的真人數
--   last_activity_at 真人最後活動時間（不分窗口）
--   should_run       是否要跑深度檢查
-- 統計只算 approved 且 is_test_account=false，檢查用
-- 的測試帳號自己登入不會重置計時。fail-open：未核准、
-- 或完全沒有活動資料（last_activity_at 為 null）時
-- should_run=true，查不到就照常檢查、不誤跳；只有
-- 確定 p_days 內真人數為 0 且有舊活動時間才回 false。
create or replace function public.activity_gate(
  p_days int default 7)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_days int := least(365, greatest(1, coalesce(p_days, 7)));
  v_active int := 0;
  v_last timestamptz;
begin
  if session_user not in ('postgres', 'service_role')
     and not exists (
       select 1 from public.members
        where auth_uid = auth.uid() and approved) then
    return jsonb_build_object(
      'active_members', 0,
      'last_activity_at', null,
      'should_run', true);
  end if;
  select count(*) filter (
           where last_seen_at >=
             now() - make_interval(days => v_days))::int,
         max(last_seen_at)
    into v_active, v_last
    from public.members
   where approved and not is_test_account;
  return jsonb_build_object(
    'active_members', coalesce(v_active, 0),
    'last_activity_at', v_last,
    'should_run',
      coalesce(v_active, 0) > 0 or v_last is null);
end;
$$;

revoke execute on function public.activity_gate(int)
  from public, anon;
grant execute on function public.activity_gate(int)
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

-- ------------------------------------------------------------
-- B22 後台重置狀態（v1.3.0 新增；規格見正規化總冊
-- 第 7、14 類，增量 assets/reset-state.sql 同步）
-- ------------------------------------------------------------
-- 管理員：重置單一會員狀態（v1.3.0，B22）。
-- 保留資產：coins／items／owned_slimes／nickname／
-- avatar（造型）／留言簿（room_guestbook）／pin_hash／
-- pin_cipher／approved／is_admin 一律不動。
-- 只清狀態：fail_count、locked_until、daily_lock_count、
-- daily_lock_date、admin_locked、status 回 'online'、
-- room_locked 解除、room_guests 中該會員 owner／guest
-- 殘留全刪，並嘗試刪除 auth.sessions 撤銷登入工作
-- 階段（refresh token 隨 session 失效；已發出的
-- access token 到期前仍有效，撤不到時回
-- sessions_revoked=false，前端明講下次登入生效，
-- 不假裝已踢下線）。重置自己時不撤自己的 session，
-- 免得管理員操作到一半被登出。
-- 後端驗 admin_actor_letter（is_admin），request_id
-- 防連點重送，成功寫 admin_audit_log。
create or replace function public.admin_reset_member_state(
  p_letter text, p_request_id text)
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
  r public.members%rowtype;
  v_guests int := 0;
  v_sessions int := 0;
  v_revoked boolean := false;
begin
  if v_actor is null then
    return jsonb_build_object('ok', false, 'error', 'not_admin');
  end if;
  if v_letter !~ '^[A-Z]$' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  v_claim := public.admin_claim_operation(
    v_actor, p_request_id, 'reset_member_state');
  if v_claim is not null and v_claim ? 'error' then
    return v_claim;
  end if;
  if v_claim is not null then
    if v_claim->>'action' <> 'reset_member_state'
       or v_claim->>'target' <> v_letter then
      return jsonb_build_object(
        'ok', false, 'error', 'request_conflict');
    end if;
    return (v_claim->'result')
      || jsonb_build_object('duplicate', true);
  end if;
  select * into r from public.members
   where letter = v_letter::char(1)
   for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  update public.members
     set fail_count = 0,
         locked_until = null,
         daily_lock_count = 0,
         daily_lock_date = null,
         admin_locked = false,
         status = 'online',
         room_locked = false
   where letter = v_letter::char(1)
   returning * into r;
  delete from public.room_guests
   where owner_letter = v_letter::char(1)
      or guest_letter = v_letter::char(1);
  get diagnostics v_guests = row_count;
  if r.auth_uid is not null
     and v_letter::char(1) <> v_actor then
    begin
      delete from auth.sessions where user_id = r.auth_uid;
      get diagnostics v_sessions = row_count;
      v_revoked := true;
    exception when others then
      /* auth schema 權限或結構不如預期：狀態照樣
         重置完成，誠實回未強制登出，不整筆失敗 */
      v_sessions := 0;
      v_revoked := false;
    end;
  end if;
  v_result := jsonb_build_object(
    'ok', true, 'letter', r.letter, 'nickname', r.nickname,
    'room_guests_cleared', v_guests,
    'sessions_revoked', v_revoked,
    'sessions_cleared', v_sessions);
  perform public.admin_log(v_actor, 'reset_member_state',
    v_letter, jsonb_build_object(
      'nickname', r.nickname,
      'room_guests_cleared', v_guests,
      'sessions_revoked', v_revoked,
      'sessions_cleared', v_sessions));
  perform public.admin_finish_operation(
    v_actor, p_request_id, 'reset_member_state',
    v_letter, v_result);
  return v_result;
end;
$$;

-- B22 權限：authenticated 可呼叫（函數內驗管理員）
revoke execute on function public.admin_reset_member_state(text, text)
  from public, anon;
grant execute on function public.admin_reset_member_state(text, text)
  to authenticated;

-- ============================================================
-- C 段：權限與政策統一重申（整理段最後防線）
-- 不管前面哪一段漏給或多給，這裡把每個函數的 EXECUTE、
-- 每張表的權限、messages／realtime 政策一次定案。
-- 2026-12-21 的 42501 就是 my_member_letter 漏給
-- authenticated；以後改權限只改這一段。
-- ============================================================
-- 前端登入身分（authenticated）可呼叫的函數
revoke execute on function public.available_letters() from public, anon;
grant execute on function public.available_letters() to authenticated;
revoke execute on function public.is_approved_member() from public, anon;
grant execute on function public.is_approved_member() to authenticated;
revoke execute on function public.my_member_letter() from public, anon;
grant execute on function public.my_member_letter() to authenticated;
revoke execute on function public.can_join_room_channel(text) from public, anon;
grant execute on function public.can_join_room_channel(text) to authenticated;
revoke execute on function public.room_channel_security_ready() from public, anon;
grant execute on function public.room_channel_security_ready() to authenticated;
revoke execute on function public.get_my_member() from public, anon;
grant execute on function public.get_my_member() to authenticated;
revoke execute on function public.update_my_member(text, jsonb, text) from public, anon;
grant execute on function public.update_my_member(text, jsonb, text) to authenticated;
revoke execute on function public.get_my_wallet() from public, anon;
grant execute on function public.get_my_wallet() to authenticated;
revoke execute on function public.spend_coins(int, text) from public, anon;
grant execute on function public.spend_coins(int, text) to authenticated;
revoke execute on function public.consume_item(text, int) from public, anon;
grant execute on function public.consume_item(text, int) to authenticated;
revoke execute on function public.buy_shop_item(text, text) from public, anon;
grant execute on function public.buy_shop_item(text, text) to authenticated;
revoke execute on function public.buy_shop_item(text, text, int) from public, anon;
grant execute on function public.buy_shop_item(text, text, int) to authenticated;
revoke execute on function public.use_item(text) from public, anon;
grant execute on function public.use_item(text) to authenticated;
revoke execute on function public.redeem_code(text) from public, anon;
grant execute on function public.redeem_code(text) to authenticated;
revoke execute on function public.get_guestbook(uuid, bigint, int) from public, anon;
grant execute on function public.get_guestbook(uuid, bigint, int) to authenticated;
revoke execute on function public.post_guestbook(uuid, text) from public, anon;
grant execute on function public.post_guestbook(uuid, text) to authenticated;
revoke execute on function public.delete_guestbook(bigint) from public, anon;
grant execute on function public.delete_guestbook(bigint) to authenticated;
revoke execute on function public.set_my_room_locked(boolean, uuid[]) from public, anon;
grant execute on function public.set_my_room_locked(boolean, uuid[]) to authenticated;
revoke execute on function public.kick_room_guest(uuid, uuid[]) from public, anon;
grant execute on function public.kick_room_guest(uuid, uuid[]) to authenticated;
revoke execute on function public.leave_room_visit(uuid) from public, anon;
grant execute on function public.leave_room_visit(uuid) to authenticated;
revoke execute on function public.get_my_room_locked() from public, anon;
grant execute on function public.get_my_room_locked() to authenticated;
revoke execute on function public.get_room_locked(uuid) from public, anon;
grant execute on function public.get_room_locked(uuid) to authenticated;
revoke execute on function public.get_my_water() from public, anon;
grant execute on function public.get_my_water() to authenticated;
revoke execute on function public.get_tree_state(uuid) from public, anon;
grant execute on function public.get_tree_state(uuid) to authenticated;
revoke execute on function public.water_tree(uuid) from public, anon;
grant execute on function public.water_tree(uuid) to authenticated;
revoke execute on function public.get_my_npc_encounters() from public, anon;
grant execute on function public.get_my_npc_encounters() to authenticated;
revoke execute on function public.mark_npc_encounter(text, text, uuid) from public, anon;
grant execute on function public.mark_npc_encounter(text, text, uuid) to authenticated;
revoke execute on function public.interact_npc(text, text, uuid) from public, anon;
grant execute on function public.interact_npc(text, text, uuid) to authenticated;
-- B20 活動閘門：authenticated 可呼叫，函數內驗 approved；
-- activity_gate 只回彙總，anon 一律不能呼叫
revoke execute on function public.touch_presence() from public, anon;
grant execute on function public.touch_presence() to authenticated;
revoke execute on function public.activity_gate(int) from public, anon;
grant execute on function public.activity_gate(int) to authenticated;
-- B17–B19：admin_* 給 authenticated 呼叫，但函數內驗
-- is_admin，非管理員一律回 not_admin（防線在函數裡）
revoke execute on function public.is_admin_member() from public, anon;
grant execute on function public.is_admin_member() to authenticated;
revoke execute on function public.admin_whoami() from public, anon;
grant execute on function public.admin_whoami() to authenticated;
revoke execute on function public.get_shop_catalog() from public, anon;
grant execute on function public.get_shop_catalog() to authenticated;
revoke execute on function public.admin_list_catalog() from public, anon;
grant execute on function public.admin_list_catalog() to authenticated;
revoke execute on function public.admin_update_catalog(text, text, bigint, boolean) from public, anon;
grant execute on function public.admin_update_catalog(text, text, bigint, boolean) to authenticated;
revoke execute on function public.admin_list_members() from public, anon;
grant execute on function public.admin_list_members() to authenticated;
revoke execute on function public.admin_unlock_member(text) from public, anon;
grant execute on function public.admin_unlock_member(text) to authenticated;
revoke execute on function public.admin_run_backup() from public, anon;
grant execute on function public.admin_run_backup() to authenticated;
revoke execute on function public.admin_backup_status() from public, anon;
grant execute on function public.admin_backup_status() to authenticated;
revoke execute on function public.admin_export_backup(bigint) from public, anon;
grant execute on function public.admin_export_backup(bigint) to authenticated;
revoke execute on function public.admin_health_summary() from public, anon;
grant execute on function public.admin_health_summary() to authenticated;
revoke execute on function public.admin_refresh_health() from public, anon;
grant execute on function public.admin_refresh_health() to authenticated;
-- B21 後台工具：admin_*／公告玩家 RPC 給 authenticated
-- （函數內驗管理員／核准），內部函數不給前端
revoke execute on function public.admin_online_letters(jsonb) from public, anon;
grant execute on function public.admin_online_letters(jsonb) to authenticated;
revoke execute on function public.admin_grant_member(text, text, text, bigint, text, text) from public, anon;
grant execute on function public.admin_grant_member(text, text, text, bigint, text, text) to authenticated;
revoke execute on function public.admin_grant_all(text, text, bigint, text, text) from public, anon;
grant execute on function public.admin_grant_all(text, text, bigint, text, text) to authenticated;
revoke execute on function public.admin_reset_pin(text, text, text) from public, anon;
grant execute on function public.admin_reset_pin(text, text, text) to authenticated;
revoke execute on function public.admin_create_redeem_code(text, text, text, text, bigint, text, int, text, text) from public, anon;
grant execute on function public.admin_create_redeem_code(text, text, text, text, bigint, text, int, text, text) to authenticated;
revoke execute on function public.admin_list_redeem_codes() from public, anon;
grant execute on function public.admin_list_redeem_codes() to authenticated;
revoke execute on function public.admin_disable_redeem_code(bigint, text) from public, anon;
grant execute on function public.admin_disable_redeem_code(bigint, text) to authenticated;
revoke execute on function public.get_my_announcement() from public, anon;
grant execute on function public.get_my_announcement() to authenticated;
revoke execute on function public.ack_announcement(bigint) from public, anon;
grant execute on function public.ack_announcement(bigint) to authenticated;
revoke execute on function public.admin_list_announcements() from public, anon;
grant execute on function public.admin_list_announcements() to authenticated;
revoke execute on function public.admin_publish_announcement(text, text) from public, anon;
grant execute on function public.admin_publish_announcement(text, text) to authenticated;
revoke execute on function public.admin_unpublish_announcement(bigint, text) from public, anon;
grant execute on function public.admin_unpublish_announcement(bigint, text) to authenticated;
revoke execute on function public.admin_list_audit(int) from public, anon;
grant execute on function public.admin_list_audit(int) to authenticated;
-- B22 後台重置狀態：authenticated 可呼叫（函數內驗管理員）
revoke execute on function public.admin_reset_member_state(text, text) from public, anon;
grant execute on function public.admin_reset_member_state(text, text) to authenticated;

-- 判定函數政策裡也會呼叫，service_role 一併給
grant execute on function public.is_approved_member()
  to service_role;
grant execute on function public.my_member_letter()
  to service_role;
grant execute on function public.can_join_room_channel(text)
  to service_role;
-- 申請畫面登入前要抽英文：available_letters 例外給 anon
-- （只回還沒被申請走的英文，不含會員資料）
grant execute on function public.available_letters() to anon;

-- 只有後端（service_role／管理員 SQL）能呼叫的函數
revoke execute on function public.login_member(text, text)
  from public, anon, authenticated;
grant execute on function public.login_member(text, text) to service_role;
revoke execute on function public.register_member(text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.register_member(text, text, text, text) to service_role;
revoke execute on function public.update_member(text, text, text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.update_member(text, text, text, jsonb, text) to service_role;
revoke execute on function public.unlock_member(text)
  from public, anon, authenticated;
grant execute on function public.unlock_member(text) to service_role;
revoke execute on function public.clean_wallet_items(jsonb)
  from public, anon, authenticated;
grant execute on function public.clean_wallet_items(jsonb) to service_role;
revoke execute on function public.grant_coins(text, int, text)
  from public, anon, authenticated;
grant execute on function public.grant_coins(text, int, text) to service_role;
revoke execute on function public.grant_item(text, jsonb, text)
  from public, anon, authenticated;
grant execute on function public.grant_item(text, jsonb, text) to service_role;
revoke execute on function public.normalize_redeem_code(text)
  from public, anon, authenticated;
grant execute on function public.normalize_redeem_code(text) to service_role;
revoke execute on function public.create_redeem_code(int, jsonb, text, int, text, text, text)
  from public, anon, authenticated;
grant execute on function public.create_redeem_code(int, jsonb, text, int, text, text, text) to service_role;
revoke execute on function public.cleanup_messages(int, int)
  from public, anon, authenticated;
grant execute on function public.cleanup_messages(int, int) to service_role;
revoke execute on function public.room_seed_guests(char(1), uuid[])
  from public, anon, authenticated;
grant execute on function public.room_seed_guests(char(1), uuid[]) to service_role;
revoke execute on function public.guestbook_resolve(uuid)
  from public, anon, authenticated;
grant execute on function public.guestbook_resolve(uuid) to service_role;
revoke execute on function public.tree_settle_water(char)
  from public, anon, authenticated;
grant execute on function public.tree_settle_water(char) to service_role;
revoke execute on function public.npc_hash32(text)
  from public, anon, authenticated;
grant execute on function public.npc_hash32(text) to service_role;
revoke execute on function public.npc_event_error(text, text, uuid)
  from public, anon, authenticated;
grant execute on function public.npc_event_error(text, text, uuid) to service_role;
revoke execute on function public.touch_room_placement()
  from public, anon, authenticated;
grant execute on function public.touch_room_placement() to service_role;
-- B17–B19 內部函數：前端角色一律不能直接呼叫
revoke execute on function public.admin_actor_letter()
  from public, anon, authenticated;
grant execute on function public.admin_actor_letter() to service_role;
revoke execute on function public.admin_log(char, text, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.admin_log(char, text, text, jsonb)
  to service_role;
revoke execute on function public.backup_table_list()
  from public, anon, authenticated;
grant execute on function public.backup_table_list() to service_role;
revoke execute on function public.run_backup(text, int)
  from public, anon, authenticated;
grant execute on function public.run_backup(text, int) to service_role;
revoke execute on function public.restore_backup(bigint)
  from public, anon, authenticated;
grant execute on function public.restore_backup(bigint) to service_role;
revoke execute on function public.run_health_check()
  from public, anon, authenticated;
grant execute on function public.run_health_check() to service_role;
-- B21 內部函數：前端角色一律不能直接呼叫
revoke execute on function public.admin_claim_operation(char, text, text)
  from public, anon, authenticated;
grant execute on function public.admin_claim_operation(char, text, text)
  to service_role;

-- 表格權限定案：前端只碰 messages 與 room_placements，
-- 其餘一律走 RPC，表本身只有 service_role
revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;
revoke all on table public.auth_guard from anon, authenticated;
grant select, insert, update on table public.auth_guard
  to service_role;
revoke select, insert, update, delete
  on table public.messages from anon;
grant select, insert on table public.messages to authenticated;
revoke all on table public.room_placements from anon;
grant select, insert, update
  on table public.room_placements to authenticated;
revoke all on table public.wallet_ledger from anon, authenticated;
grant select, insert on table public.wallet_ledger to service_role;
revoke all on table public.shop_catalog from anon, authenticated;
grant select, insert, update, delete
  on table public.shop_catalog to service_role;
revoke all on table public.redeem_codes from anon, authenticated;
grant select, insert, update, delete
  on table public.redeem_codes to service_role;
revoke all on table public.redeem_redemptions
  from anon, authenticated;
grant select, insert, delete
  on table public.redeem_redemptions to service_role;
revoke all on table public.redeem_attempts from anon, authenticated;
grant select, insert, delete
  on table public.redeem_attempts to service_role;
revoke all on table public.room_guests from anon, authenticated;
grant select, insert, update, delete
  on table public.room_guests to service_role;
revoke all on table public.room_guestbook from anon, authenticated;
grant select, insert, delete
  on table public.room_guestbook to service_role;
revoke all on table public.member_trees from anon, authenticated;
grant select, insert, update
  on table public.member_trees to service_role;
revoke all on table public.member_water from anon, authenticated;
grant select, insert, update
  on table public.member_water to service_role;
revoke all on table public.npc_encounters from anon, authenticated;
grant select, insert, update
  on table public.npc_encounters to service_role;
revoke all on table public.npc_interactions
  from anon, authenticated;
grant select, insert
  on table public.npc_interactions to service_role;
revoke all on table public.admin_audit_log from anon, authenticated;
grant select, insert on table public.admin_audit_log to service_role;
revoke all on table public.backup_snapshots from anon, authenticated;
grant select, insert, update, delete
  on table public.backup_snapshots to service_role;
revoke all on table public.backup_tables from anon, authenticated;
grant select, insert, update, delete
  on table public.backup_tables to service_role;
revoke all on table public.health_checks from anon, authenticated;
grant select, insert, delete on table public.health_checks
  to service_role;
revoke all on table public.announcements
  from anon, authenticated;
grant select, insert, update, delete
  on table public.announcements to service_role;
revoke all on table public.announcement_reads
  from anon, authenticated;
grant select, insert, delete
  on table public.announcement_reads to service_role;
revoke all on table public.admin_operations
  from anon, authenticated;
grant select, insert, delete
  on table public.admin_operations to service_role;

-- messages 政策定案（拿掉任何 anon 政策）
drop policy if exists "anon can read messages" on public.messages;
drop policy if exists "anon can insert messages" on public.messages;
drop policy if exists "approved members can read messages"
  on public.messages;
create policy "approved members can read messages"
  on public.messages for select to authenticated
  using (public.is_approved_member());
drop policy if exists "approved members can insert messages"
  on public.messages;
create policy "approved members can insert messages"
  on public.messages for insert to authenticated
  with check (
    public.is_approved_member()
    and member_letter = public.my_member_letter()
    and char_length(name) between 1 and 12
    and char_length(text) <= 200
    and char_length(client_id) between 1 and 64
    and kind in ('chat', 'sticker', 'status')
  );

-- ============================================================
-- C 段驗證（整理段最後結果，截圖給明希）：
-- 每列都應是「✅」；出現「⚠️」先不要登入實測，
-- 截圖給明希看哪一項沒定案。
-- ============================================================
select "檢查", "結果" from (values
  ('版本', 'backend-canonical v11（2026-12-23）'),
  ('my_member_letter authenticated 可執行',
    case when has_function_privilege('authenticated',
      'public.my_member_letter()', 'execute')
      then '✅' else '⚠️ 缺 grant（42501 會再發生）' end),
  ('is_approved_member authenticated 可執行',
    case when has_function_privilege('authenticated',
      'public.is_approved_member()', 'execute')
      then '✅' else '⚠️ 缺 grant' end),
  ('anon 不能讀 messages',
    case when has_table_privilege('anon',
      'public.messages', 'select')
      then '⚠️ anon 還能讀' else '✅' end),
  ('anon 不能呼叫 login_member',
    case when has_function_privilege('anon',
      'public.login_member(text,text)', 'execute')
      then '⚠️ anon 能繞過 Edge Function' else '✅' end),
  ('authenticated 不能加金幣 grant_coins',
    case when has_function_privilege('authenticated',
      'public.grant_coins(text,int,text)', 'execute')
      then '⚠️ 前端能自己加金幣' else '✅' end),
  ('room_channel_security_ready 函數存在',
    case when exists (select 1 from pg_proc
            where pronamespace = 'public'::regnamespace
              and proname = 'room_channel_security_ready')
      then '✅（version 2，登入後前端探測）'
      else '⚠️ 函數不存在' end),
  ('管理員欄位 is_admin 存在',
    case when exists (select 1 from information_schema.columns
            where table_schema = 'public'
              and table_name = 'members'
              and column_name = 'is_admin')
      then '✅（預設無人是管理員，第 3 段再指定自己）'
      else '⚠️ is_admin 欄位不存在' end),
  ('anon 不能呼叫管理員後台 admin_list_members',
    case when has_function_privilege('anon',
      'public.admin_list_members()', 'execute')
      then '⚠️ anon 能呼叫後台' else '✅' end),
  ('authenticated 不能直接備份／還原',
    case when has_function_privilege('authenticated',
           'public.run_backup(text,int)', 'execute')
          or has_function_privilege('authenticated',
           'public.restore_backup(bigint)', 'execute')
      then '⚠️ 前端能直接備份或還原' else '✅' end),
  ('anon 不能讀備份內容',
    case when has_table_privilege('anon',
      'public.backup_tables', 'select')
      then '⚠️ anon 還能讀備份' else '✅' end),
  ('備份／監控表存在',
    case when to_regclass('public.backup_snapshots') is not null
          and to_regclass('public.health_checks') is not null
          and to_regclass('public.admin_audit_log') is not null
      then '✅' else '⚠️ 有表沒建好' end),
  ('活動閘門欄位與函數',
    case when exists (select 1
            from information_schema.columns
           where table_schema = 'public'
             and table_name = 'members'
             and column_name in
               ('last_seen_at', 'is_test_account')
           group by table_name
          having count(*) = 2)
          and exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname = 'touch_presence')
          and exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname = 'activity_gate')
          and not has_function_privilege('anon',
            'public.activity_gate(int)', 'execute')
      then '✅' else '⚠️ 活動閘門未定案' end),
  ('activity_gate(7) 回傳（只彙總）',
    public.activity_gate(7)::text),
  ('後台工具 B21 表與函數',
    case when to_regclass('public.announcements') is not null
          and to_regclass('public.announcement_reads') is not null
          and to_regclass('public.admin_operations') is not null
          and exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname in ('admin_grant_member',
               'admin_grant_all', 'admin_reset_pin',
               'admin_create_redeem_code',
               'admin_publish_announcement',
               'get_my_announcement', 'admin_list_audit')
           group by pronamespace having count(*) = 7)
      then '✅' else '⚠️ 後台工具未定案' end),
  ('anon 不能呼叫派發／公告',
    case when has_function_privilege('anon',
           'public.admin_grant_member(text,text,text,bigint,text,text)',
           'execute')
          or has_function_privilege('anon',
           'public.get_my_announcement()', 'execute')
      then '⚠️ anon 能呼叫後台工具' else '✅' end),
  ('authenticated 不能直接派發核心／建序號核心',
    case when has_function_privilege('authenticated',
           'public.admin_apply_grant(char,text,text,bigint,text)',
           'execute')
          or has_function_privilege('authenticated',
           'public.create_redeem_code(int,jsonb,text,int,text,text,text)',
           'execute')
      then '⚠️ 前端能繞過管理員驗證' else '✅' end),
  ('後台重置狀態 B22 函數與權限',
    case when exists (select 1 from pg_proc
           where pronamespace = 'public'::regnamespace
             and proname = 'admin_reset_member_state')
          and not has_function_privilege('anon',
            'public.admin_reset_member_state(text,text)',
            'execute')
          and has_function_privilege('authenticated',
            'public.admin_reset_member_state(text,text)',
            'execute')
      then '✅' else '⚠️ 重置狀態未定案' end),
  ('members 筆數（整理前後應相同）',
    (select count(*)::text from public.members)),
  ('messages 筆數（整理不會刪）',
    (select count(*)::text from public.messages))
) as v("檢查", "結果");
