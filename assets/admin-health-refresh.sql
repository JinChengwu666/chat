-- 聊聊基地 s163：健康狀態即時更新（只跑這一段就好）
-- ============================================================
-- 症狀：按了立即備份，健康分頁還說「還沒有任何備份」，
-- 按重新整理也沒變。
-- 原因：健康分頁讀的是排程每 10 分鐘寫一次的檢查紀錄，
-- 備份完立刻看，看到的是備份前的舊紀錄，要等下一個
-- 10 分鐘排程才更新。
-- 這段做兩件事（冪等，可重跑，不刪不改任何正式資料）：
--   1. 新增 admin_refresh_health：管理員按重新整理／開
--      健康分頁時即時重跑健康檢查再回最新狀態。
--      權限同其他 admin_*，後端驗 is_admin，
--      非管理員呼叫一律回 not_admin。
--   2. 手動備份成功後自動重跑一次健康檢查，
--      健康頁與紅點立刻對齊新備份。
-- 跑法：Supabase → SQL Editor → 開新分頁 → 整段貼上 → Run。
-- 跑完不用改任何地方，截圖結果給明希確認即可。
-- ============================================================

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

revoke execute on function public.admin_refresh_health()
  from public, anon;
grant execute on function public.admin_refresh_health()
  to authenticated;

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
    perform public.run_health_check();
  end if;
  return r;
end;
$$;

revoke execute on function public.admin_run_backup()
  from public, anon;
grant execute on function public.admin_run_backup()
  to authenticated;

-- 驗證（唯讀）：應該看到 admin_refresh_health 與
-- admin_run_backup 兩列。
select proname
  from pg_proc
 where pronamespace = 'public'::regnamespace
   and proname in ('admin_refresh_health', 'admin_run_backup')
 order by proname;
