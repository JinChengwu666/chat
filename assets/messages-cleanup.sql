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

-- 立刻先清一次（不想立刻刪就把這行註解掉）
select public.cleanup_messages();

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
