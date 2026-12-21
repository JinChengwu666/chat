-- ============================================================
-- 聊聊基地：帳號脫鉤後端診斷與修復（s154 送訊息 42501 專用）
-- 2026-12-21 建立。前端救援（s152～s154）仍失敗、送訊息被
-- 後端權限拒絕（42501）時，用這份查後端真相，不再猜前端。
--
-- 背景（一句話）：能不能讀寫聊天，後端只看兩件事——
--   members.auth_uid 有沒有綁到你通行證的 uid，
--   以及 members.approved 是不是 true
-- （is_approved_member()／my_member_letter() 判定）。
-- 登入信箱固定是 member-<英文小寫>@example.com，
-- 由 member-auth 在驗證身分證後建立並綁定。
--
-- ============================================================
-- 操作步驟（照順序，不要整份一次 Run）
-- ============================================================
-- 1. Supabase 後台左側「SQL Editor」→「New query」。
-- 2. 只複製下面「診斷一」那一段貼上 → 按 Run → 截圖結果。
-- 3. 清空編輯器，只複製「診斷二」貼上 → Run → 截圖。
-- 4. 清空編輯器，只複製「診斷三」貼上 → Run → 截圖。
--    （SQL Editor 一次只顯示最後一段的結果，所以要分開跑，
--      每段各截一張圖。任何一段跳錯誤，也把錯誤畫面截圖。）
-- 5. 把三張截圖傳給明希，等明希確認是哪一種壞法、
--    指定跑哪一個修復段之後，才跑修復段。
--    ⚠️ 診斷結果還沒確認前，不要跑任何修復段，
--       更不要整份檔案一次貼上 Run。
-- 6. 修復段跑完，把結果截圖傳給明希，再照指示關掉所有
--    分頁與子母畫面、只留一個視窗，手動打身分證登入，
--    送一則訊息驗收。
--
-- 安全保證：
-- * 診斷一～三全部是唯讀 SELECT，不改任何資料。
-- * 修復段只改 members 的綁定（auth_uid）／核准
--   （approved）／登入鎖定，或（修復 D）重申判定函數與
--   messages 政策的權威定義。不刪會員、不刪聊天訊息，
--   不動暱稱、造型、金幣、物品、4 個數字。
-- * 修復 A／B／C／E 裡的 '?' 是佔位符：沒換成明希指定的
--   英文就 Run 會回傳 0 列、什麼都不改，不會誤修別人。
-- * 診斷截圖會出現大家的身分證英文（平常不公開），
--   只傳給明希，不要貼到公開的地方。
-- ============================================================


-- ============================================================
-- 診斷一：所有 members 的綁定總表（唯讀）
-- 看每個英文：approved 開沒開、auth_uid 有沒有綁、
-- 綁的 Auth 帳號還存不存在、登入信箱帳號存不存在、
-- 兩者是不是同一個。最後一欄「判讀」直接寫壞法與對應修復。
-- uid 只顯示前 8 碼，夠比對是不是同一個，不用整串。
-- ============================================================
select
  m.letter                              as "英文",
  m.nickname                            as "暱稱",
  m.approved                            as "approved核准",
  (m.auth_uid is not null)              as "有綁auth_uid",
  left(m.auth_uid::text, 8)             as "綁定uid前8碼",
  (b.id is not null)                    as "綁定的Auth帳號存在",
  case
    when b.email is null then null
    when lower(b.email) ~ '^member-[a-z]@example\.com$'
      then lower(b.email)
    else '(非會員信箱，已隱藏)'
  end                                   as "綁定帳號的信箱",
  (e.id is not null)                    as "登入信箱帳號存在",
  left(e.id::text, 8)                   as "登入帳號uid前8碼",
  (m.auth_uid is not null
     and e.id is not null
     and m.auth_uid = e.id)             as "綁定與登入帳號一致",
  m.admin_locked                        as "管理員鎖定",
  (m.locked_until is not null
     and m.locked_until > now())        as "登入鎖定中",
  (case
     when m.auth_uid is null and e.id is not null
       then '⚠️ auth_uid 是空的，但登入帳號還在 → 修復 B 重新綁定'
     when m.auth_uid is null and e.id is null
       then '⚠️ 沒綁定、也沒有登入帳號 → 修復 C 後手動登入重建'
     when b.id is null and e.id is not null
       then '⚠️ 綁定懸空（指向不存在的 Auth 帳號），登入帳號還在 → 修復 B 改綁'
     when b.id is null and e.id is null
       then '⚠️ 綁定懸空且沒有登入帳號 → 修復 C 後手動登入重建'
     when e.id is not null and m.auth_uid <> e.id
       then '⚠️ 綁定的帳號與登入信箱帳號不是同一個 → 修復 B 改綁（若回 0 列截圖給明希）'
     when e.id is null
       then '⚠️ 綁定的帳號信箱不是 member-<英文>@example.com → 截圖給明希判斷'
     when not m.approved
       then '⚠️ 綁定正確，但 approved 被關掉 → 修復 A 只開核准'
     else '✅ 正常（綁定一致＋已核准）'
   end)
  || (case when m.admin_locked
        then '；另有管理員鎖定，手動登入也會被擋 → 修復 E 解鎖'
        else '' end)                    as "判讀"
from public.members m
left join auth.users b
  on b.id = m.auth_uid
left join auth.users e
  on lower(e.email) =
     'member-' || lower(m.letter::text) || '@example.com'
order by m.letter;


-- ============================================================
-- 診斷二：auth.users 對照表（唯讀）
-- 看每個登入帳號：信箱、綁到哪個英文、有沒有被停用／刪除、
-- 最後登入時間。抓「孤兒帳號」（沒綁任何人）與
-- 「綁錯英文」（信箱是 A、卻綁在 B 身上，會讓重新綁定
-- 撞唯一索引失敗）。非會員信箱會隱藏，只標示存在。
-- ============================================================
select
  case
    when lower(u.email) ~ '^member-[a-z]@example\.com$'
      then lower(u.email)
    else '(非會員信箱，已隱藏)'
  end                                   as "登入信箱",
  left(u.id::text, 8)                   as "uid前8碼",
  upper(substring(lower(u.email)
          from '^member-([a-z])@example\.com$'))
                                        as "信箱對應英文",
  (select m.letter from public.members m
    where m.auth_uid = u.id)            as "目前綁到的英文",
  u.raw_app_meta_data ->> 'lobby_letter' as "帳號標記英文",
  (u.email_confirmed_at is not null)    as "信箱已確認",
  (u.banned_until is not null
     and u.banned_until > now())        as "被停用中",
  (u.deleted_at is not null)            as "已被刪除標記",
  u.last_sign_in_at                     as "最後登入時間",
  u.created_at                          as "建立時間",
  case
    when lower(u.email) !~ '^member-[a-z]@example\.com$'
      then '⚠️ 非會員信箱的 Auth 帳號 → 截圖給明希判斷'
    when (select m.letter from public.members m
           where m.auth_uid = u.id) is null
      then '⚠️ 孤兒帳號：沒綁到任何身分證 → 對應英文跑修復 B 綁回'
    when (select m.letter from public.members m
           where m.auth_uid = u.id)
         <> upper(substring(lower(u.email)
                    from '^member-([a-z])@example\.com$'))
      then '⚠️ 綁錯英文：信箱與綁定對不上 → 截圖給明希，不要自己改別人的'
    when u.deleted_at is not null
         or (u.banned_until is not null and u.banned_until > now())
      then '⚠️ 帳號被刪除標記或停用中 → 截圖給明希判斷'
    else '✅ 正常'
  end                                   as "判讀"
from auth.users u
order by lower(u.email);


-- ============================================================
-- 診斷三：判定函數／政策／權限版本表（唯讀）
-- SQL 疊加多年，查 is_approved_member 等函數現在到底是
-- 哪一版：有沒有多個同名版本（overload）、是不是
-- security definer、定義指紋（md5）、執行權限給了誰；
-- 以及 messages 政策與表格權限有沒有漂移。
-- 綁定全正常卻還是 42501 時，兇手多半在這一段。
-- ============================================================
select "項目", "名稱", "結果"
from (
  -- 函數是否存在、有幾個同名版本
  select '1-函數數量' as "項目",
         v.proname as "名稱",
         count(p.oid)::text || ' 個版本'
           || case when count(p.oid) = 0 then ' ⚠️ 函數不存在'
                   when count(p.oid) > 1 then ' ⚠️ 同名多版本，呼叫可能選錯'
                   else '' end as "結果"
    from (values ('is_approved_member'), ('my_member_letter'),
                 ('get_my_member'), ('can_join_room_channel'),
                 ('room_channel_security_ready'),
                 ('login_member'), ('unlock_member')) as v(proname)
    left join pg_proc p
      on p.proname = v.proname
     and p.pronamespace = 'public'::regnamespace
   group by v.proname

  union all

  -- 每個函數的定義指紋與屬性
  select '2-函數定義',
         p.proname || '('
           || pg_get_function_identity_arguments(p.oid) || ')',
         'security_definer=' || p.prosecdef::text
           || '，volatile=' || p.provolatile::text
           || '，search_path='
           || coalesce(array_to_string(p.proconfig, ','), '(未設定)')
           || '，定義md5=' || md5(pg_get_functiondef(p.oid))
           || '，定義長度='
           || char_length(pg_get_functiondef(p.oid))::text
           || '，含auth_uid比對='
           || (pg_get_functiondef(p.oid)
                 like '%auth_uid = auth.uid()%')::text
           || '，含approved比對='
           || (pg_get_functiondef(p.oid)
                 like '%approved%')::text
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('is_approved_member', 'my_member_letter',
                       'get_my_member', 'can_join_room_channel',
                       'room_channel_security_ready',
                       'login_member', 'unlock_member')

  union all

  -- 兩個核心判定函數的定義全文（短，直接看是不是權威版）
  select '3-核心函數全文',
         p.proname || '('
           || pg_get_function_identity_arguments(p.oid) || ')',
         left(pg_get_functiondef(p.oid), 700)
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('is_approved_member', 'my_member_letter')

  union all

  -- 函數執行權限（authenticated 沒有 EXECUTE 也會 42501）
  select '4-函數執行權限',
         p.proname || '('
           || pg_get_function_identity_arguments(p.oid) || ')',
         coalesce(
           (select string_agg(
                     case when a.grantee = 0 then 'PUBLIC'
                          else r.rolname end
                     || '=' || a.privilege_type, '，')
              from aclexplode(p.proacl) a
              left join pg_roles r on r.oid = a.grantee),
           '(未設定，預設 PUBLIC 可執行)')
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('is_approved_member', 'my_member_letter',
                       'get_my_member', 'can_join_room_channel',
                       'room_channel_security_ready',
                       'login_member', 'unlock_member')

  union all

  -- messages 與即時頻道政策現況
  select '5-政策',
         schemaname || '.' || tablename || ' / ' || policyname,
         'cmd=' || cmd
           || '，roles=' || array_to_string(roles, ',')
           || '，using=' || coalesce(left(qual, 160), '-')
           || '，check=' || coalesce(left(with_check, 200), '-')
    from pg_policies
   where (schemaname = 'public' and tablename = 'messages')
      or (schemaname = 'realtime' and tablename = 'messages')

  union all

  -- 表格權限與 RLS 開關
  select '6-表格權限', 'public.messages',
         'RLS開啟='
           || (select relrowsecurity::text from pg_class
                where oid = 'public.messages'::regclass)
           || '，authenticated可select='
           || has_table_privilege('authenticated',
                                  'public.messages', 'select')::text
           || '，authenticated可insert='
           || has_table_privilege('authenticated',
                                  'public.messages', 'insert')::text
           || '，anon可select='
           || has_table_privilege('anon',
                                  'public.messages', 'select')::text
           || '，anon可insert='
           || has_table_privilege('anon',
                                  'public.messages', 'insert')::text

  union all

  select '6-表格權限', 'public.members',
         'RLS開啟='
           || (select relrowsecurity::text from pg_class
                where oid = 'public.members'::regclass)
           || '，anon可select='
           || has_table_privilege('anon',
                                  'public.members', 'select')::text
           || '，authenticated可select='
           || has_table_privilege('authenticated',
                                  'public.members', 'select')::text
           || '，綁定欄位='
           || coalesce(
                (select string_agg(column_name || ':' || data_type,
                                   '，' order by column_name)
                   from information_schema.columns
                  where table_schema = 'public'
                    and table_name = 'members'
                    and column_name in ('auth_uid', 'approved')),
                '⚠️ auth_uid/approved 欄位不存在')
           || '，auth_uid唯一索引='
           || exists (select 1 from pg_indexes
                       where schemaname = 'public'
                         and indexname = 'members_auth_uid_key')::text
) t
order by "項目", "名稱";


-- ============================================================
-- 修復段（診斷截圖經明希確認、指定後才跑；一次只跑一段）
-- 每段跑完把結果截圖傳給明希。回傳 0 列＝條件不符、
-- 什麼都沒改，把截圖傳給明希，不要自己改條件硬跑。
-- ============================================================

-- ------------------------------------------------------------
-- 修復 A：綁定正確、只是 approved 被關掉
-- （診斷一判讀「approved 被關掉」時跑）
-- 把 '?' 換成明希指定的英文（例如 'K'），整段複製 Run。
-- 只開核准，不動綁定與其他任何欄位。
-- ------------------------------------------------------------
update public.members m
   set approved = true
 where m.letter = '?'
   and m.auth_uid is not null
   and exists (select 1 from auth.users u where u.id = m.auth_uid)
   and exists (select 1 from auth.users u
                where u.id = m.auth_uid
                  and lower(u.email) =
                      'member-' || lower(m.letter::text)
                      || '@example.com')
returning m.letter as "英文", m.approved as "approved核准",
          left(m.auth_uid::text, 8) as "綁定uid前8碼";

-- ------------------------------------------------------------
-- 修復 B：重新綁定到登入信箱帳號並核准
-- （診斷一判讀 auth_uid 是空的／綁定懸空／綁定與登入
--   帳號不一致，且登入信箱帳號存在時跑）
-- 把 '?' 換成明希指定的英文，整段複製 Run。
-- 只改 auth_uid 與 approved；若該登入帳號目前綁在別人
-- 身上（診斷二「綁錯英文」），這段會回 0 列保護對方，
-- 截圖給明希處理，不要自己解綁別人的。
-- ------------------------------------------------------------
update public.members m
   set auth_uid = u.id,
       approved = true
  from auth.users u
 where m.letter = '?'
   and lower(u.email) =
       'member-' || lower(m.letter::text) || '@example.com'
   and u.deleted_at is null
   and (u.banned_until is null or u.banned_until <= now())
   and not exists (select 1 from public.members o
                    where o.auth_uid = u.id
                      and o.letter <> m.letter)
returning m.letter as "英文", m.approved as "approved核准",
          left(m.auth_uid::text, 8) as "綁定uid前8碼";

-- ------------------------------------------------------------
-- 修復 C：登入帳號已不存在，清掉懸空綁定後手動登入重建
-- （診斷一判讀「沒有登入帳號」時跑）
-- 把 '?' 換成明希指定的英文，整段複製 Run。
-- 只清 auth_uid 與 approved（身分證、暱稱、金幣、物品、
-- 聊天紀錄全保留）。跑完關掉所有分頁與子母畫面、只留
-- 一個視窗，手動打身分證登入：member-auth 會重建登入
-- 帳號、重新綁定並核准。SQL 本身建不了 Auth 帳號
-- （密碼由 member-auth 衍生），所以這段一定要接手動登入。
-- ------------------------------------------------------------
update public.members m
   set auth_uid = null,
       approved = false
 where m.letter = '?'
   and (m.auth_uid is null
        or not exists (select 1 from auth.users u
                        where u.id = m.auth_uid))
   and not exists (select 1 from auth.users u
                    where lower(u.email) =
                          'member-' || lower(m.letter::text)
                          || '@example.com'
                      and u.deleted_at is null)
returning m.letter as "英文", m.approved as "approved核准",
          m.auth_uid as "auth_uid（應為空）";

-- ------------------------------------------------------------
-- 修復 D：判定函數／messages 政策漂移時，重申權威定義
-- （只有診斷三顯示函數不存在／多版本／定義被改／
--   authenticated 缺執行或表格權限／政策不對，
--   且明希指定時才跑；綁定壞掉跑這段沒用）
-- ★ 2026-12-21 診斷實測：診斷一 4 帳號綁定核准全正常、
--   診斷三函數政策單一版本，但 my_member_letter() 的
--   EXECUTE 只給 postgres／service_role、缺
--   authenticated——messages insert 政策呼叫它，
--   很可能就是送訊息 42501 的直接原因。明希指定跑
--   這段（或至少 grant my_member_letter 那一行）。
-- 內容與 security-upgrade.sql＋security-lock.sql 的
-- 權威版一致，冪等可重跑，不刪資料、不動會員與訊息。
-- 整段複製 Run，最後會列出兩個核心函數的定義指紋，
-- 截圖傳給明希核對。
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

revoke execute on function public.is_approved_member()
  from public, anon;
revoke execute on function public.my_member_letter()
  from public, anon;
grant execute on function public.is_approved_member()
  to authenticated, service_role;
grant execute on function public.my_member_letter()
  to authenticated, service_role;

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

select p.proname as "函數",
       md5(pg_get_functiondef(p.oid)) as "定義md5",
       p.prosecdef as "security_definer"
  from pg_proc p
 where p.pronamespace = 'public'::regnamespace
   and p.proname in ('is_approved_member', 'my_member_letter')
 order by p.proname;

-- ------------------------------------------------------------
-- 修復 E：管理員鎖定解鎖
-- （診斷一顯示管理員鎖定時跑；鎖定中手動登入與前端
--   救援登入都會被擋，綁定修好也救不回來）
-- 把 '?' 換成明希指定的英文，整段複製 Run。
-- 回 {ok:true} 就是解好了，再手動登入驗收。
-- ------------------------------------------------------------
select public.unlock_member('?') as "解鎖結果";

-- ============================================================
-- 修復後驗收（每種修復都一樣）：
-- 1. 結果截圖傳給明希確認。
-- 2. 關掉所有分頁與子母畫面，只留一個視窗，
--    手動打身分證（英文＋4 個數字）登入。
-- 3. 確認聊天歷史回來、送一則訊息成功顯示。
-- 4. 若還是 42501：重跑診斷一截圖傳給明希，
--    不要連續亂跑其他修復段。
-- ============================================================
