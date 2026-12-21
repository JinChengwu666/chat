-- ============================================================
-- 聊聊基地 s172 增量小段：刪除舊預設殘留八列
-- 用法：先發布 s172 前端，再到 Supabase SQL Editor
--   https://supabase.com/dashboard/project/yogskwovfuusroplggvu/sql/new
--   整段全選複製貼上 → Run → 截圖給明希（尾巴驗證
--   應回 2 列都 ✅）。
-- 內容：刪除市集目錄 shop_catalog 裡早已下架的舊預設
--   殘留八列——布丁史萊姆、蜂蜜史萊姆兩隻，加上舊六種
--   道具（烤棉花糖／熱可可／泡泡水／星星糖／焦糖布丁／
--   幸運四葉草）。只刪這八列，不動 23–32 十隻、史萊姆
--   召喚券、小型金幣罐與其他目錄，也不動金幣／背包／
--   已買造型／會員資料。
-- 冪等：可重複跑，八列已不存在時 delete 不刪任何列。
--   與 backend-canonical v8 B10 的 delete 語句逐字一致。
-- SQL 跑完前：八列仍是下架狀態，玩家市集看不到、買不到、
--   召喚抽不到，只有管理員後台目錄還列得到；跑完後
--   後台也清乾淨。
-- ============================================================

delete from public.shop_catalog
where (kind = 'slime' and item_id in ('pudding', 'honey'))
   or (kind = 'item' and item_id in ('marshmallow', 'hot-cocoa',
       'bubble-water', 'star-candy', 'pudding-cup', 'lucky-clover'));

-- 唯讀驗證（應回 2 列都 ✅）
select '舊預設殘留八列已刪除（布丁／蜂蜜史萊姆＋舊六種道具）' as "檢查",
  case when not exists (
    select 1 from public.shop_catalog
    where (kind = 'slime' and item_id in ('pudding', 'honey'))
       or (kind = 'item' and item_id in ('marshmallow', 'hot-cocoa',
           'bubble-water', 'star-candy', 'pudding-cup',
           'lucky-clover')))
  then '✅' else '⚠️ 八列還在，截圖給明希' end as "結果"
union all
select '23–32 十隻與召喚券／金幣罐目錄列還在（共 12 列）',
  case when (
    select count(*) from public.shop_catalog
    where (kind = 'slime' and item_id in ('wind', 'rain', 'fog',
             'dawn', 'dusk', 'dream', 'memory', 'time', 'sound',
             'shadow'))
       or (kind = 'item' and item_id in ('summon-ticket',
             'coin-jar-small'))) = 12
  then '✅' else '⚠️ 目錄列數不對，截圖給明希' end;
