/* s162 管理員後台／備份／監控、s163 健康即時更新、
   s164／s165 後台鈕只給管理員（確認前不進 DOM）
   自動測試：純判定、
   SQL 權限結構（admin_* 後端驗證、內部函數不給前端、
   備份不刪正式資料、排程）、前端接線與預覽模擬降級、
   市集改讀後端目錄。執行：node tests/admin-backup-health.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const admin = read("assets/app-admin.js");
const adminCss = read("assets/app-admin.css");
const panels = read("assets/app-panels.js");
const auth = read("assets/app-auth.js");
const index = read("index.html");
const sql = read("assets/backend-canonical.sql");
const spec = read("assets/正規化總冊.md");
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

/* --- 純判定 --- */
const m = admin.match(
  /\/\* s163 pure:start[\s\S]*?\/\* s163 pure:end \*\//);
ok(m, "s163 純判定存在");
const ctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__a={adminPriceError,adminFormatTime,"
  + "adminBackupFileName,adminAlertsOf,adminAlertKey,"
  + "adminHealthAfterBackup};", ctx);
const A = ctx.__a;
assert.equal(A.adminPriceError(110), null); n++;
assert.equal(A.adminPriceError("80"), null); n++;
assert.equal(A.adminPriceError(0), "invalid"); n++;
assert.equal(A.adminPriceError(-5), "invalid"); n++;
assert.equal(A.adminPriceError(1.5), "invalid"); n++;
assert.equal(A.adminPriceError(1000000000), "invalid"); n++;
assert.equal(A.adminPriceError("abc"), "invalid"); n++;
assert.equal(A.adminFormatTime("bad"), "—"); n++;
assert.equal(A.adminFormatTime(null), "—"); n++;
ok(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/
  .test(A.adminFormatTime("2026-12-21T13:05:00Z")), "時間格式");
ok(/^liaoliao-backup-\d{8}-\d{4}\.json$/
  .test(A.adminBackupFileName("2026-12-21T13:05:00Z")), "備份檔名");
assert.equal(JSON.stringify(
  A.adminAlertsOf({ detail: { alerts: [{ code: "x" }] } })),
  '[{"code":"x"}]'); n++;
assert.equal(A.adminAlertsOf(null).length, 0); n++;
assert.equal(
  A.adminAlertKey({ status: "warn",
    detail: { alerts: [{ code: "a" }, { code: "b" }] } }),
  "warn|a,b"); n++;

/* --- s163：備份完健康狀態即時對齊 --- */
{
  /* 使用者實況：22:20 檢查說沒備份，22:21 備份成功 */
  const h = { status: "warn", checked_at: "2026-12-21T14:20:00Z",
    detail: { last_backup_at: null,
      alerts: [{ code: "no_backup", level: "warn",
        message: "還沒有任何備份" }] } };
  A.adminHealthAfterBackup(h, "2026-12-21T14:21:00Z");
  assert.equal(h.detail.last_backup_at,
    "2026-12-21T14:21:00Z"); n++;
  assert.equal(h.detail.alerts.length, 0, "備份警告消失"); n++;
  assert.equal(h.status, "ok", "狀態回到正常"); n++;
  /* 其他異常不被備份洗掉 */
  const h2 = { status: "warn",
    detail: { last_backup_at: "2026-12-19T00:00:00Z",
      alerts: [{ code: "backup_stale", level: "warn" },
        { code: "admin_locked", level: "warn" }] } };
  A.adminHealthAfterBackup(h2, "2026-12-21T14:21:00Z");
  assert.equal(JSON.stringify(h2.detail.alerts.map(a => a.code)),
    '["admin_locked"]', "只清備份警告"); n++;
  assert.equal(h2.status, "warn"); n++;
  /* 已有更新的備份紀錄不倒退 */
  const h3 = { status: "ok",
    detail: { last_backup_at: "2026-12-21T15:00:00Z",
      alerts: [] } };
  A.adminHealthAfterBackup(h3, "2026-12-21T14:21:00Z");
  assert.equal(h3.detail.last_backup_at,
    "2026-12-21T15:00:00Z"); n++;
  assert.equal(A.adminHealthAfterBackup(null, "x"), null); n++;
}

/* --- 預覽模擬目錄與 B10 一致（12 筆，s172 刪舊八列） --- */
const sim = admin.match(
  /function adminSimCatalog\(\)\{[\s\S]*?\n\}/);
ok(sim, "模擬目錄存在");
const ctx2 = vm.createContext({ console });
vm.runInContext(sim[0]
  + "\n;globalThis.__c=adminSimCatalog();", ctx2);
assert.equal(ctx2.__c.length, 12, "模擬目錄 12 筆"); n++;
assert.equal(
  ctx2.__c.find(x => x.item_id === "moon").price, 110); n++;
for (const gone of ["pudding","honey","marshmallow","hot-cocoa",
    "bubble-water","star-candy","pudding-cup","lucky-clover"]) {
  assert.ok(!ctx2.__c.some(x => x.item_id === gone),
    `模擬目錄已刪 ${gone}`); n++;
}

/* --- SQL：管理員權限後端驗證 --- */
ok(sql.includes("backend-canonical v11"), "後端總冊 v5");
ok(/add column if not exists is_admin boolean not null default false/
  .test(sql), "is_admin 欄位預設 false");
for (const fn of ["admin_list_catalog", "admin_update_catalog",
  "admin_list_members", "admin_unlock_member",
  "admin_run_backup", "admin_backup_status",
  "admin_export_backup", "admin_health_summary",
  "admin_refresh_health"]) {
  const seg = sql.slice(sql.indexOf(
    "create or replace function public." + fn));
  ok(seg.slice(0, 900).includes("admin_actor_letter()"),
    fn + " 開頭驗管理員");
  ok(seg.slice(0, 900).includes("'not_admin'"),
    fn + " 非管理員回 not_admin");
}
ok(/where auth_uid = auth\.uid\(\) and approved and is_admin/
  .test(sql), "is_admin 判定只認後端綁定");
ok(!/admin_list_members[\s\S]{0,1600}pin_hash/.test(
  sql.slice(sql.indexOf("function public.admin_list_members"),
    sql.indexOf("function public.admin_list_members") + 1600)
    .replace(/--.*$/gm, "")),
  "會員清單不回 pin_hash");
ok(sql.includes("admin_audit_log"), "操作紀錄表");
ok(/perform public\.admin_log\(v_actor, 'update_catalog'/
  .test(sql), "改價寫操作紀錄");
ok(/perform public\.admin_log\(v_actor, 'unlock_member'/
  .test(sql), "解鎖寫操作紀錄");

/* --- SQL：內部函數不給前端 --- */
for (const fn of ["run_backup(text, int)",
  "restore_backup(bigint)", "run_health_check()",
  "admin_actor_letter()", "backup_table_list()"]) {
  ok(sql.includes("revoke execute on function public." + fn
    + "\n  from public, anon, authenticated"),
    fn + " 前端不能直接呼叫");
}
ok(sql.includes("revoke all on table public.backup_tables"
  + " from anon, authenticated"), "備份內容表前端碰不到");
ok(sql.includes("revoke all on table public.health_checks"
  + " from anon, authenticated"), "健康紀錄表前端碰不到");

/* --- SQL：備份不刪正式資料、排程、還原只補不覆蓋 --- */
const runBackup = sql.slice(
  sql.indexOf("function public.run_backup"),
  sql.indexOf("function public.restore_backup"));
ok(!/delete from public\.(members|messages|shop_catalog|wallet_ledger)/
  .test(runBackup), "備份不刪正式資料表");
ok(runBackup.includes("delete from public.backup_snapshots"),
  "只輪替舊快照");
ok(runBackup.includes("md5(v_rows::text)"), "每表 md5 校驗");
const restore = sql.slice(
  sql.indexOf("function public.restore_backup"),
  sql.indexOf("function public.admin_run_backup"));
ok(restore.includes("on conflict do nothing"),
  "還原只補缺少的列");
ok(!/delete from|update public\./.test(
  restore.replace(/--.*$/gm, "")),
  "還原不刪除不覆蓋");
ok(sql.includes("'lobby-daily-backup'"), "每日備份排程");
ok(sql.includes("'37 19 * * *'"), "備份台北 03:37");
ok(sql.includes("'lobby-health-check'"), "健康檢查排程");
ok(sql.includes("'*/10 * * * *'"), "健康檢查每 10 分鐘");
for (const t of ["members", "messages", "shop_catalog",
  "wallet_ledger", "room_guestbook", "admin_audit_log"]) {
  ok(sql.includes("'" + t + "'"), "備份清單含 " + t);
}

/* --- SQL：健康檢查項目 --- */
const health = sql.slice(
  sql.indexOf("function public.run_health_check"),
  sql.indexOf("function public.admin_health_summary"));
for (const code of ["no_members", "admin_locked",
  "catalog_empty", "backup_stale", "job_missing"]) {
  ok(health.includes("'" + code + "'"), "健康檢查含 " + code);
}
ok(health.includes("interval '26 hours'"), "備份過期門檻 26 小時");

/* --- s163 SQL：即時檢查＋備份後自動重查 --- */
{
  const refresh = sql.slice(
    sql.indexOf("function public.admin_refresh_health"),
    sql.indexOf("function public.admin_refresh_health") + 700);
  ok(refresh.includes("perform public.run_health_check()"),
    "即時檢查先重跑再回摘要");
  ok(refresh.includes("return public.admin_health_summary()"),
    "即時檢查回最新摘要");
  const runBk = sql.slice(
    sql.indexOf("function public.admin_run_backup"),
    sql.indexOf("function public.admin_backup_status"));
  ok(runBk.includes("perform public.run_health_check()"),
    "手動備份成功後自動重跑健康檢查");
  ok(sql.includes("grant execute on function "
    + "public.admin_refresh_health()\n  to authenticated"),
    "即時檢查只給 authenticated（函數內驗管理員）");
  const snippet = read("assets/admin-health-refresh.sql");
  ok(snippet.includes("admin_refresh_health")
    && snippet.includes("perform public.run_health_check()"),
    "s163 小段 SQL 可單獨跑");
  ok(!/delete from|drop table/i.test(
    snippet.replace(/--.*$/gm, "")),
    "s163 小段 SQL 不刪資料");
}
ok(sql.includes("第 3 段：指定管理員"), "指定管理員分段註解");
ok(sql.includes("where letter = '?'"),
  "指定管理員佔位符（不猜英文）");

/* --- 前端接線 --- */
ok(!index.includes('id="adminBtn"'),
  "s165 後台按鈕不在靜態 DOM（確認管理員前不存在）");
ok(index.includes('id="adminOverlay"'), "後台面板存在");
for (const tab of ["catalog", "members", "backup", "health"]) {
  ok(index.includes('data-admin-tab="' + tab + '"'),
    "分頁 " + tab);
}
ok(index.includes("assets/app-admin.js?v=20261223v150"),
  "app-admin 載入＋版本戳");
ok(index.includes("assets/app-admin.css?v=20261223v150"),
  "app-admin.css 載入＋版本戳");
ok(!index.includes("20261221s167"), "舊版本戳無殘留");
/* s164：一般玩家看不到後台鈕——.toolbtn 的 display
   會蓋掉 [hidden]，CSS 必須明寫隱藏；按鈕只認後端
   is_admin===true，後端未啟用不再自動開預覽模擬 */
ok(adminCss.includes("#adminBtn[hidden]{display:none!important}"),
  "後台鈕 hidden 不被 .toolbtn display 蓋掉");
ok(admin.includes("if(!adminState.isAdmin){ if(b) b.remove(); return; }"),
  "s165 非管理員移除後台鈕節點");
ok(admin.includes('b.id="adminBtn"')
  && admin.includes("insertBefore(b,room)"),
  "s165 確認管理員後才建立後台鈕");
ok(!admin.includes('$("#adminBtn").onclick'),
  "s165 不對不存在的靜態按鈕綁點擊");
ok(admin.includes("isAdmin:r.is_admin===true"),
  "管理員判定只認後端 is_admin===true");
ok(!admin.includes("isAdmin:true,sim:true"),
  "後端未啟用不再自動開預覽模擬入口");
/* s163 前端：重新整理即時重查＋有回饋、備份後同步 */
ok(admin.includes('adminRpc("admin_refresh_health"'),
  "健康即時重查走 admin_refresh_health");
ok(admin.includes("checkAdminHealth(false,true)"),
  "開健康分頁／備份／解鎖後即時重查");
ok(admin.includes("重新整理中…") && admin.includes("已更新 "),
  "重新整理鈕有處理中與已更新回饋");
ok(admin.includes("adminHealthAfterBackup(adminHealth,doneAt)"),
  "備份成功本機健康狀態即時對齊");
ok(admin.includes("adminFreshMissing"),
  "即時檢查 SQL 未跑退回摘要並明講落後");
ok(auth.includes("initAdminState"), "登入後問管理員身分");
ok(admin.includes('rpcNotEnabled(e)?"not_enabled"'),
  "後端未啟用判定");
ok(admin.includes("預覽模擬中"), "模擬明確標示");
ok(admin.includes("5*60*1000"), "異常輪詢每 5 分鐘");
ok(!admin.includes("new Notification"),
  "異常通知只用紅點＋站內提示（鈴鐺已移除）");
ok(!index.includes('id="miniBtn"'), "鈴鐺按鈕已移除");
ok(!index.includes("notifyHelpOverlay"), "通知教學視窗已移除");
const chat = read("assets/app-chat.js");
ok(!chat.includes("noteNotifyActivity")
  && !chat.includes("notifyOn"), "通知邏輯已移除");
ok(!chat.includes("setTabDisguise")
  && chat.includes("tabTitleFor")
  && chat.includes("DISGUISE_TITLE"),
  "v1.2.2 切走不再自動偽裝，手動 Esc 偽裝標題保留");
ok(admin.includes("admin_export_backup"), "下載備份走後端");
ok(!admin.includes("service_role"), "前端不碰 service_role");

/* --- 市集改讀後端目錄 --- */
ok(panels.includes('rpc("get_shop_catalog"'), "開市集讀後端目錄");
ok(panels.includes("shopEffectivePrice"), "顯示價以後端為準");
ok(panels.includes("shopCatalogActive"), "上下架以後端為準");
ok(sql.includes("function public.get_shop_catalog"),
  "後端目錄 RPC 存在");
const getCat = sql.slice(
  sql.indexOf("function public.get_shop_catalog"),
  sql.indexOf("function public.admin_list_catalog"));
ok(getCat.includes("is_approved_member"),
  "目錄只給已核准會員");

/* --- 規格文件同步 --- */
ok(spec.includes("正規化總冊 v12"), "總冊 v5");
ok(spec.includes("B17") && spec.includes("B18")
  && spec.includes("B19"), "總冊登記 B17–B19");

console.log("admin-backup-health: " + n + " 項通過");
