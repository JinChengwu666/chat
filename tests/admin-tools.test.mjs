/* v1.2.0 後台工具：最後登入／在線、派發、全員禮物、
   序號建立停用、重設數字、公告、管理紀錄。
   純判定、SQL 權限與增量／總冊一致、前端接線。
   執行：node tests/admin-tools.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const admin = read("assets/app-admin.js");
const adminCss = read("assets/app-admin.css");
const net = read("assets/app-net.js");
const panels = read("assets/app-panels.js");
const floatJs = read("assets/app-float.js");
const index = read("index.html");
const inc = read("assets/admin-tools.sql");
const sql = read("assets/backend-canonical.sql");
const spec = read("assets/正規化總冊.md");
const log = read("assets/README.md");
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

function fnSegment(src, name, nextMarker) {
  const start = src.indexOf(
    "create or replace function public." + name);
  assert.ok(start >= 0, name + " 存在");
  const end = nextMarker
    ? src.indexOf(nextMarker, start) : src.length;
  assert.ok(end > start, name + " 段落完整");
  return src.slice(start, end);
}

/* --- 純判定 --- */
const pure = admin.match(
  /\/\* s163 pure:start[\s\S]*?\/\* s163 pure:end \*\//);
ok(pure, "純判定區塊存在");
const ctx = vm.createContext({ console, Intl, Date });
vm.runInContext(pure[0]
  + "\n;globalThis.__a={adminFormatTime,adminRelativeTime,"
  + "adminSortMembers,adminEligibleMembers,adminGrantError,"
  + "adminRewardText,adminCodeStatus,adminAuditLabel,"
  + "adminAuditDetailText};", ctx);
const A = ctx.__a;
assert.equal(A.adminFormatTime("2026-12-23T11:40:00Z"),
  "2026/12/23 19:40", "台北時間 UTC+8"); n++;
assert.equal(A.adminRelativeTime(
  "2026-12-23T11:39:30Z",
  new Date("2026-12-23T11:40:00Z").getTime()), "剛剛"); n++;
assert.equal(A.adminRelativeTime(
  "2026-12-23T11:05:00Z",
  new Date("2026-12-23T11:40:00Z").getTime()), "35 分鐘前"); n++;
assert.equal(A.adminRelativeTime(
  "2026-12-20T11:40:00Z",
  new Date("2026-12-23T11:40:00Z").getTime()), "3 天前"); n++;
assert.equal(A.adminRelativeTime(null), "尚無紀錄"); n++;
{
  const sorted = A.adminSortMembers([
    { letter: "B", last_seen_at: "2026-12-22T00:00:00Z" },
    { letter: "A", last_seen_at: null },
    { letter: "C", last_seen_at: "2026-12-23T00:00:00Z" },
  ]);
  assert.equal(sorted.map(m => m.letter).join(""), "CBA",
    "最近登入在前、無紀錄最後"); n++;
  const eligible = A.adminEligibleMembers([
    { letter: "A", approved: true, is_test_account: false },
    { letter: "B", approved: true, is_test_account: true },
    { letter: "C", approved: false, is_test_account: false },
  ]);
  assert.equal(eligible.map(m => m.letter).join(""), "A",
    "全員禮物排除測試與未核准"); n++;
}
assert.equal(A.adminGrantError("coin", 100), null); n++;
assert.equal(A.adminGrantError("coin", 0), "invalid"); n++;
assert.equal(A.adminGrantError("item", 9999), null); n++;
assert.equal(A.adminGrantError("item", 10000), "invalid"); n++;
assert.equal(A.adminRewardText("coin", null, 1000),
  "金幣 1,000"); n++;
assert.equal(A.adminRewardText("item", "史萊姆召喚券", 3),
  "史萊姆召喚券 ×3"); n++;
assert.equal(A.adminCodeStatus(
  { mode: "once", used_at: "2026-12-23T00:00:00Z" }), "used"); n++;
assert.equal(A.adminCodeStatus(
  { mode: "per_member", disabled_at: "2026-12-23T00:00:00Z" }),
  "disabled"); n++;
assert.equal(A.adminCodeStatus(
  { mode: "once",
    expires_at: "2026-12-22T00:00:00Z" },
  new Date("2026-12-23T00:00:00Z").getTime()), "expired"); n++;
assert.equal(A.adminAuditLabel("grant_all"), "全員禮物"); n++;
assert.equal(A.adminAuditLabel("reset_pin"), "重設數字"); n++;
ok(A.adminAuditDetailText({ action: "grant_all",
  detail: { kind: "coin", qty: 100, succeeded: 5,
    eligible: 6, skipped: [{ letter: "B" }] } })
  .includes("成功 5/6 人"), "紀錄明細含全員結果");
ok(!A.adminAuditDetailText({ action: "reset_pin",
  detail: { nickname: "小葵" } }).includes("1234"),
  "重設紀錄明細不含數字");

/* --- SQL：增量與總冊逐字一致 --- */
{
  const b21Inc = inc.slice(
    inc.indexOf("-- B21 後台工具（v1.2.0 新增"),
    inc.indexOf("-- backup_table_list 全文重申"));
  const b21Sql = sql.slice(
    sql.indexOf("-- B21 後台工具（v1.2.0 新增"),
    sql.indexOf("-- ------------------------------------------------------------\n-- B22 後台重置狀態"));
  assert.equal(b21Inc.trim(), b21Sql.trim(),
    "增量與總冊 B21 逐字一致"); n++;
  const redeemInc = fnSegment(inc, "redeem_code(p_code text)",
    "\nrevoke execute on function public.redeem_code(text)");
  const redeemSql = fnSegment(sql, "redeem_code(p_code text)",
    "\nrevoke execute on function public.redeem_code(text)");
  assert.equal(redeemInc.trim(), redeemSql.trim(),
    "增量與總冊 redeem_code 一致"); n++;
  const membersInc = fnSegment(inc, "admin_list_members()",
    "\nrevoke execute on function public.admin_list_members()");
  const membersSql = fnSegment(sql, "admin_list_members()",
    "\n-- 管理員解鎖帳號");
  assert.equal(membersInc.trim(), membersSql.trim(),
    "增量與總冊 admin_list_members 一致"); n++;
  const backupInc = fnSegment(inc, "backup_table_list()",
    "\nrevoke execute on function public.backup_table_list()");
  const backupSql = fnSegment(sql, "backup_table_list()",
    "\n-- 做一份快照");
  assert.equal(backupInc.trim(), backupSql.trim(),
    "增量與總冊 backup_table_list 一致"); n++;
}

/* --- SQL：admin RPC 後端驗管理員 --- */
for (const fn of ["admin_online_letters", "admin_grant_member",
  "admin_grant_all", "admin_reset_pin",
  "admin_create_redeem_code", "admin_list_redeem_codes",
  "admin_disable_redeem_code", "admin_list_announcements",
  "admin_publish_announcement",
  "admin_unpublish_announcement", "admin_list_audit"]) {
  const seg = fnSegment(inc, fn,
    fn === "admin_list_audit"
      ? "\nrevoke execute on function public.admin_list_audit"
      : "\n-- 管理員：").slice(0, 1400);
  ok(seg.includes("admin_actor_letter()"),
    fn + " 開頭驗管理員");
  ok(seg.includes("'not_admin'"), fn + " 非管理員回 not_admin");
}
for (const fn of ["get_my_announcement", "ack_announcement"]) {
  const seg = fnSegment(inc, fn, "\n-- ").slice(0, 900);
  ok(seg.includes("auth_uid = auth.uid() and approved"),
    fn + " 只認已核准本人");
}

/* --- SQL：最後登入／在線 --- */
{
  const members = fnSegment(inc, "admin_list_members()",
    "\nrevoke execute");
  ok(members.includes("'last_seen_at', last_seen_at"),
    "會員清單回最後登入");
  ok(members.includes("order by last_seen_at desc nulls last"),
    "會員依最近登入排序");
  ok(!/'pin_hash'|'pin_cipher'|'auth_uid'/.test(members),
    "會員清單不回雜湊密文 uid");
  const online = fnSegment(inc, "admin_online_letters",
    "\n-- 管理員：派發");
  ok(online.includes("'letters'"), "在線只回英文清單");
  ok(!online.includes("'auth_uid'"), "在線不回 auth_uid");
}

/* --- SQL：派發／全員禮物 --- */
{
  const apply = fnSegment(inc, "admin_apply_grant",
    "\n-- 管理員：在線標示");
  ok(apply.includes("'grant_coins'"), "派發金幣寫帳本");
  ok(apply.includes("'grant_item'"), "派發道具寫帳本");
  ok(apply.includes("kind = 'item' and item_id = p_item_id and active"),
    "道具只認上架中消耗品");
  ok(apply.includes("for update"), "派發鎖會員列");
  ok(apply.includes("'backpack_full'")
    && apply.includes("'overflow'"), "滿格上限不入帳");
  const all = fnSegment(inc, "admin_grant_all",
    "\n-- 管理員：重設");
  ok(all.includes("where approved and not is_test_account"),
    "全員排除測試與未核准");
  ok(all.includes("'skipped'"), "全員跳過名單回報");
  ok(inc.includes("admin_claim_operation")
    && inc.includes("pg_advisory_xact_lock"),
    "request_id 防連點序列化");
  ok(inc.includes("primary key (actor_letter, request_id)"),
    "防重複表主鍵");
  for (const act of ["grant_member", "grant_all",
      "create_redeem_code", "disable_redeem_code",
      "reset_pin", "publish_announcement",
      "unpublish_announcement"])
    ok(new RegExp("admin_log\\(\\s*v_actor, '"
      + act + "'").test(inc), act + " 寫操作紀錄");
}

/* --- SQL：序號 --- */
{
  const create = fnSegment(inc, "admin_create_redeem_code",
    "\n-- 管理員：序號清單");
  ok(create.includes("public.create_redeem_code("),
    "建立序號沿用 B9");
  ok(create.includes("v_saved := (v_result - 'code')"),
    "防重複表不存序號明碼");
  const list = fnSegment(inc, "admin_list_redeem_codes",
    "\n-- 管理員：停用序號");
  ok(!list.includes("code_hash"), "序號清單不回雜湊");
  ok(list.includes("'claimed'") && list.includes("'status'"),
    "序號清單含已領人數與狀態");
  const redeem = fnSegment(inc, "redeem_code(p_code text)",
    "\nrevoke execute");
  ok(redeem.includes("c.disabled_at is not null")
    && redeem.includes("'disabled'"), "停用序號不能兌換");
}

/* --- SQL：重設數字 --- */
{
  const reset = fnSegment(inc, "admin_reset_pin",
    "\n-- 管理員：建立兌換序號");
  ok(reset.includes("extensions.crypt(")
    && reset.includes("gen_salt('bf', 8)"),
    "重設寫 bcrypt pin_hash");
  ok(reset.includes("pin_cipher = null"), "重設清舊密文");
  ok(reset.includes("admin_locked = false"), "重設解除鎖定");
  const logPart = reset.slice(reset.indexOf("admin_log"));
  ok(!logPart.includes("p_pin"), "重設紀錄不含新數字");
  ok(!reset.includes("'pin',"), "重設回傳不含新數字");
}

/* --- SQL：公告 --- */
{
  ok(inc.includes("announcements_one_active_idx")
    && inc.includes("where active"), "公告同時只一則");
  ok(inc.includes("primary key (announcement_id, letter)"),
    "已讀每人每則一次");
  const get = fnSegment(inc, "get_my_announcement",
    "\n-- 玩家：公告關閉");
  ok(get.includes("not exists"), "只回未讀公告");
  const ack = fnSegment(inc, "ack_announcement",
    "\n-- 管理員：公告清單");
  ok(ack.includes("on conflict (announcement_id, letter) do nothing"),
    "關閉寫已讀冪等");
  const publish = fnSegment(inc, "admin_publish_announcement",
    "\n-- 管理員：下架公告");
  ok(publish.includes("set active = false"),
    "發布取代舊公告");
}

/* --- SQL：權限 --- */
for (const sig of [
  "admin_apply_grant(char, text, text, bigint, text)",
  "admin_claim_operation(char, text, text)",
  "admin_finish_operation(char, text, text, text, jsonb)"]) {
  ok(inc.includes("revoke execute on function public." + sig
    + "\n  from public, anon, authenticated"),
    sig + " 前端不能直接呼叫");
}
for (const sig of [
  "admin_grant_member(text, text, text, bigint, text, text)",
  "admin_reset_pin(text, text, text)",
  "get_my_announcement()"]) {
  ok(inc.includes("revoke execute on function public." + sig
    + "\n  from public, anon"),
    sig + " anon 不能呼叫");
  ok(inc.includes("grant execute on function public." + sig
    + "\n  to authenticated"),
    sig + " authenticated 可呼叫（函數內驗證）");
}
ok(!/delete from public\.(members|messages|wallet_ledger|redeem_codes)/
  .test(inc.replace(/--.*$/gm, "")), "增量 SQL 不刪資料");
ok(inc.includes("尾巴驗證"), "增量 SQL 尾巴驗證");
ok(inc.includes("Edge Function member-auth 不用改"),
  "增量 SQL 明講 Edge Function 不用部署");

/* --- 前端接線 --- */
for (const tab of ["catalog", "members", "grant", "codes",
    "announce", "backup", "health"])
  ok(index.includes('data-admin-tab="' + tab + '"'),
    "後台分頁 " + tab);
ok(index.includes('id="announcementOverlay"'), "公告覆蓋層");
ok(index.includes('id="announcementClose"'), "公告關閉鈕");
ok(admin.includes("最後登入 ") && admin.includes("目前在線"),
  "會員最後登入與在線標示");
ok(admin.includes('adminRpc("admin_online_letters"'),
  "在線標示走後端對回英文");
ok(admin.includes('adminRpc("admin_grant_member"')
  && admin.includes('adminRpc("admin_grant_all"'),
  "派發與全員禮物接線");
ok(admin.includes("總共 ") && admin.includes("eligible.length"),
  "全員確認顯示人數總量");
ok(admin.includes("adminRequestId()")
  && admin.includes("p_request_id:confirm.requestId"),
  "操作帶 request_id 防連點");
ok(admin.includes('adminRpc("admin_create_redeem_code"')
  && admin.includes("明碼只顯示這一次"),
  "序號建立與明碼一次提示");
ok(admin.includes('adminRpc("admin_disable_redeem_code"'),
  "序號停用接線");
ok(admin.includes('adminRpc("admin_reset_pin"')
  && admin.includes("兩次打的新數字不一樣"),
  "重設數字兩次確認");
ok(admin.includes('adminRpc("admin_publish_announcement"')
  && admin.includes('adminRpc("admin_unpublish_announcement"'),
  "公告發布下架接線");
ok(admin.includes('rpc("get_my_announcement"')
  && admin.includes('rpc("ack_announcement"'),
  "公告登入顯示與已讀接線");
ok(admin.includes("checkAnnouncement(true)"),
  "登入後查公告");
ok(admin.includes('adminRpc("admin_list_audit"'),
  "管理紀錄查詢接線");
ok(net.includes('"wallet-refresh"')
  && net.includes('"announcement-refresh"'),
  "派發公告廣播重讀");
ok(net.includes("handleWalletRefreshBroadcast")
  && net.includes("handleAnnouncementBroadcast"),
  "廣播接收只觸發重讀");
ok(panels.includes('disabled:"這組序號已被管理員停用'),
  "停用序號玩家提示");
ok(floatJs.includes('"#announcementOverlay"')
  && floatJs.includes('"#adminOverlay"'),
  "PiP 搬移含後台與公告");
ok(adminCss.includes(".admin-form-card")
  && adminCss.includes("#announcementBody"),
  "後台表單與公告樣式");
ok(!admin.includes("service_role"), "前端不碰 service_role");

/* --- 版本與文件 --- */
ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.4.0</div>'),
  "登入口 v1.2.0 小字");
ok((index.match(/20261223v140/g) || []).length >= 30,
  "版本戳 20261223v140 全站同步");
ok(!index.includes("20261223v113"), "index 無舊版本戳");
ok(sql.includes("backend-canonical v11"), "後端總冊 v10");
ok(sql.includes("B21 後台工具"), "總冊 B21 登記");
ok(spec.includes("正規化總冊 v12"), "正規化總冊 v11");
ok(spec.includes("admin-tools.sql"), "總冊登記增量 SQL");
ok(log.includes("v1.2.0") && log.includes("待發布")
  && log.includes("admin-tools.sql"), "工作日誌 v1.2.0 待發布");

console.log(`admin-tools: ${n} 項通過`);
