-- ============================================================
-- 聊聊基地：個人房私有頻道資安大改（s141）
-- 用法：Supabase 專案左側「SQL Editor」→ New query →
--       貼上整份 → 按 Run。可重複執行，不刪會員／聊天
--       紀錄，既有上鎖狀態不會被清掉。
--
-- 前置：security-upgrade.sql、security-lock.sql、
--       room-lock.sql 已跑過（members.auth_uid／approved／
--       room_locked、lobby-room 私有頻道政策已存在），且
--       後台 Realtime → Settings 的「Allow public access
--       to channels」已關閉。前端 s141 先上線也沒關係：
--       這份還沒跑時前端探測不到 ready 函數，會提示
--       「個人房資安頻道尚未啟用」並暫走舊共用頻道；
--       跑完這份，玩家重新整理／重連後自動改走私有
--       房頻道，不必再推前端。反過來先跑 SQL、舊前端
--       還在線上也沒關係：大廳頻道政策不變，舊前端
--       照常運作（但舊前端的房內事件仍走共用頻道，
--       要等 s141 前端部署完成才算根治）。
--
-- 做什麼：
-- 1. 每間個人房一個私有頻道，topic 格式
--    room:<房主 auth_uid>:<room_epoch>。房內事件
--    （位置／泡泡／貼圖／表情／動作／攻擊／抓人／
--    NPC／盆栽）只走該房頻道，不再進共用 lobby-room；
--    大廳事件、presence 在線名單、聊天 messages、
--    kick／roomlock 通知維持 lobby-room 私有頻道。
-- 2. realtime.messages RLS 政策：只有「已核准會員」且
--    （本人是房主，或該房未上鎖）且 epoch 與後端
--    members.room_epoch 一致的人，能訂閱（select）與
--    廣播（insert）該房頻道。改過客戶端的人就算知道
--    topic，上鎖房也加入不了、聽不到、送不進去。
-- 3. room_epoch：房主每次「上鎖」時 +1，頻道 topic
--    跟著換。Supabase 授權政策在加入頻道時判定並
--    快取到連線結束，上鎖前已加入的訪客不會被伺服器
--    主動踢掉；換 topic 後房主與其他人都在新頻道，
--    留在舊頻道的改版客戶端收不到任何新事件，
--    等於授權即時失效。誠實訪客另有既有前端邏輯
--    溫和請回大廳。解鎖不換 epoch，新訪客用 presence
--    帶的 epoch 加入同一頻道，政策因未上鎖放行。
-- 4. room_channel_security_ready()：前端探測這份 SQL
--    跑了沒（只回已核准會員 ok:true）。函數不存在
--    （404）＝尚未啟用，前端提示＋暫走舊路徑不白屏。
-- 5. set_my_room_locked／get_my_room_locked／
--    get_room_locked／get_my_member 回傳加上
--    room_epoch（其餘行為與 room-lock.sql 版相同；
--    room-lock.sql 已同步更新成同一版，之後重跑
--    那份不會把 epoch 拿掉）。
--
-- ⚠️ 之後不要重跑舊版 coins-security.sql／
--    security-upgrade.sql：它們的 get_my_member 沒有
--    room_locked／room_epoch，重跑會覆蓋拿掉；真的
--    要重跑，跑完再重跑本檔補回。
--
-- 殘餘邊界（誠實揭露）：
-- * presence 在線名單仍走 lobby-room：所有已核准會員
--   看得到誰在線、暱稱／造型／狀態、誰在哪間房、
--   房間鎖不鎖與 epoch。這是參觀按鈕與在線人數的
--   必要資訊，不含房內活動內容；知道 epoch 也加入
--   不了上鎖房（政策擋）。
-- * 未上鎖的房間，本來就開放所有已核准會員參觀，
--   政策也放行所有已核准會員加入該房頻道——改版
--   客戶端可以不進房就訂閱未上鎖房的事件，與
--   「走進去參觀」看到的內容相同；上鎖才是隱私
--   邊界。若要未上鎖也只限實際在房的人，需要
--   伺服器中繼逐訊息驗證在房狀態，屬另一案。
-- * 廣播內容本身不驗證寄件者身分欄位（from／uid 是
--   前端自報）：同房的人理論上可冒充同房另一人的
--   泡泡／動作顯示；金幣／道具／獎勵全走後端 RPC
--   不受影響。這是既有邊界，本次不擴大處理。
-- ============================================================

-- ------------------------------------------------------------
-- 1. epoch 欄位（room_locked 防舊環境沒跑 room-lock.sql）
-- ------------------------------------------------------------
alter table public.members
  add column if not exists room_locked boolean not null default false,
  add column if not exists room_epoch bigint not null default 0;

revoke all on table public.members from anon, authenticated;
grant select, update on table public.members to service_role;

-- ------------------------------------------------------------
-- 2. 授權判定：目前登入者能不能加入某個房頻道 topic
--    security definer 讀 members（本表不開放直接讀寫）。
--    topic 格式不對、房主不存在／未核准、epoch 對不上、
--    呼叫者未核准、上鎖且非房主，全部回 false。
-- ------------------------------------------------------------
create or replace function public.can_join_room_channel(p_topic text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  -- CASE 保證先驗格式才 cast：Postgres 不保證 AND
  -- 評估順序，lobby-room 這種 topic 直接 cast 會 throw，
  -- 連大廳頻道授權都可能被打死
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
         and (owner.auth_uid = auth.uid() or not owner.room_locked)
    )
    else false
  end;
$$;

revoke execute on function public.can_join_room_channel(text)
  from public, anon;
grant execute on function public.can_join_room_channel(text)
  to authenticated, service_role;

-- ------------------------------------------------------------
-- 3. 前端探測：這份 SQL 啟用了沒
-- ------------------------------------------------------------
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
    then jsonb_build_object('ok', true, 'version', 1)
    else jsonb_build_object('ok', false, 'error', 'not_approved')
  end;
$$;

revoke execute on function public.room_channel_security_ready()
  from public, anon;
grant execute on function public.room_channel_security_ready()
  to authenticated;

-- 大廳政策用到的輔助函數重申一次（與
-- security-upgrade.sql 相同，冪等；防前置沒跑時
-- lobby policy 建立失敗被拿掉）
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

-- ------------------------------------------------------------
-- 4. 房頻道政策：select＝能接收、insert＝能廣播。
--    只放 broadcast（房頻道不 track presence，在線
--    名單維持 lobby-room 一份）。不要對
--    realtime.messages 下 enable RLS，Supabase 已開好。
-- ------------------------------------------------------------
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

-- 大廳頻道政策重申一次（與 security-upgrade.sql 相同，
-- 確保這份單獨重跑也完整；topic 只有 lobby-room）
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
-- 5. 上鎖／查詢 RPC：回傳加上 room_epoch；
--    上鎖（false→true）時 epoch +1 換頻道。
-- ------------------------------------------------------------
create or replace function public.set_my_room_locked(p_locked boolean)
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

  select letter into v_letter from public.members
   where auth_uid = auth.uid() and approved;
  if v_letter is null then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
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

revoke execute on function public.set_my_room_locked(boolean)
  from public, anon;
grant execute on function public.set_my_room_locked(boolean)
  to authenticated;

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
  v_locked boolean;
  v_epoch bigint;
begin
  if not exists (select 1 from public.members
                  where auth_uid = auth.uid() and approved) then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;
  if p_owner_uid is null then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;

  select room_locked, room_epoch into v_locked, v_epoch
    from public.members
   where auth_uid = p_owner_uid and approved;
  return jsonb_build_object(
    'ok', true,
    'room_locked', coalesce(v_locked, false),
    'room_epoch', coalesce(v_epoch, 0));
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
-- 驗證（跑完看最後結果，或在 SQL Editor 逐句執行）：
--   select policyname, cmd, roles from pg_policies
--    where schemaname = 'realtime' and tablename = 'messages'
--    order by policyname;
--   應該有 lobby receive/send＋room receive/send 共 4 條，
--   roles 都是 {authenticated}。
--   select proname from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and proname in ('can_join_room_channel',
--        'room_channel_security_ready');
--   應該回 2 列。
-- 之後實測：兩人同房互看動作正常；房主上鎖，訪客被
-- 請回大廳且參觀鈕變鎖定；解鎖後可再參觀。
--
-- 回滾（萬一房頻道出問題要暫退舊路徑，整段取消註解跑）：
--   drop policy if exists "approved members can receive room"
--     on realtime.messages;
--   drop policy if exists "approved members can send room"
--     on realtime.messages;
--   drop function if exists public.room_channel_security_ready();
--   drop function if exists public.can_join_room_channel(text);
--   -- room_epoch 欄位與 RPC 回傳保留無害，不必刪。
--   -- ready 函數拿掉後，前端探測不到就提示未啟用並
--   -- 暫走舊共用頻道（回到 s140 行為），修好後重跑
--   -- 本檔即可重新啟用。
-- ------------------------------------------------------------
select policyname, cmd, roles from pg_policies
 where schemaname = 'realtime' and tablename = 'messages'
 order by policyname;
