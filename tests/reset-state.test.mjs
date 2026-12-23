/* v1.3.0 後台重置狀態：保留資產、只清狀態。
   SQL 增量與總冊 B22 逐字一致、後端驗管理員、
   資產欄位不寫入、room_guests 殘留清除、auth
   sessions 撤銷誠實回報、audit＋request_id；
   前端兩段確認列保留／清除清單、SQL 未跑明講。
   執行：node tests/reset-state.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const admin = read("assets/app-admin.js");
const index = read("index.html");
const inc = read("assets/reset-state.sql");
const sql = read("assets/backend-canonical.sql");
const spec = read("assets/正規化總冊.md");
const log = read("assets/README.md");
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

function fnSegment(src) {
  const start = src.indexOf(
    "create or replace function public.admin_reset_member_state(");
  assert.ok(start >= 0, "admin_reset_member_state 存在");
  const end = src.indexOf("\n$$;", start);
  assert.ok(end > start, "函數段落完整");
  return src.slice(start, end + 4);
}
const fnInc = fnSegment(inc);
const fnSql = fnSegment(sql);
assert.equal(fnInc.trim(), fnSql.trim(),
  "增量與總冊 B22 函數逐字一致"); n++;
const fn = fnInc;

/* 後端驗管理員在任何寫入之前 */
ok(fn.indexOf("public.admin_actor_letter()")
   < fn.indexOf("update public.members"),
  "先驗管理員再寫入");
ok(fn.includes("'not_admin'"), "非管理員回 not_admin");
ok(fn.includes("admin_claim_operation")
  && fn.includes("admin_finish_operation")
  && fn.includes("'reset_member_state'"),
  "request_id 防連點");
ok(fn.includes("perform public.admin_log(v_actor, 'reset_member_state'"),
  "寫 audit 紀錄");

/* 只清狀態欄位 */
for (const frag of ["fail_count = 0", "locked_until = null",
    "daily_lock_count = 0", "daily_lock_date = null",
    "admin_locked = false", "status = 'online'",
    "room_locked = false"])
  ok(fn.includes(frag), `清除 ${frag}`);
ok(fn.includes("delete from public.room_guests")
  && fn.includes("owner_letter = v_letter::char(1)")
  && fn.includes("guest_letter = v_letter::char(1)"),
  "room_guests owner／guest 殘留全刪");

/* 資產欄位完全不寫入 */
const updateBlock = fn.slice(
  fn.indexOf("update public.members"),
  fn.indexOf("delete from public.room_guests"));
for (const asset of ["coins", "items", "owned_slimes",
    "nickname", "avatar", "pin_hash", "pin_cipher",
    "approved", "is_admin", "auth_uid"])
  ok(!new RegExp(asset + "\\s*=").test(updateBlock),
    `資產欄位 ${asset} 不寫入`);
ok(!fn.includes("room_guestbook"), "留言簿不動");
ok(!fn.includes("wallet_ledger"), "錢包帳本不動");

/* auth sessions：嘗試撤銷、失敗誠實回報、自己不撤自己 */
ok(fn.includes("delete from auth.sessions where user_id = r.auth_uid"),
  "撤銷 auth sessions");
ok(fn.includes("exception when others")
  && fn.includes("v_revoked := false"),
  "撤不到誠實回 sessions_revoked=false");
ok(fn.includes("v_letter::char(1) <> v_actor"),
  "重置自己不撤自己 session");
ok(fn.includes("'sessions_revoked', v_revoked")
  && fn.includes("'room_guests_cleared', v_guests"),
  "回傳清除結果");

/* 權限：anon 不能呼叫、authenticated 呼叫函數內驗管理員 */
for (const [name, src] of [["增量", inc], ["總冊", sql]]) {
  ok(src.includes(
    "revoke execute on function public.admin_reset_member_state(text, text)"),
    `${name} revoke anon`);
  ok(src.includes(
    "grant execute on function public.admin_reset_member_state(text, text)"),
    `${name} grant authenticated`);
}
ok(sql.includes("backend-canonical v11"), "後端總冊 v11");
ok(sql.includes("B22 後台重置狀態"), "總冊 B22 登記");
ok(inc.includes("尾巴驗證"), "增量尾巴驗證");

/* 前端：按鈕、保留／清除清單、兩段確認、未啟用明講 */
ok(admin.includes("data-admin-state-reset"), "會員列重置狀態鈕");
ok(admin.includes("adminStateResetHtml"), "重置確認卡");
for (const frag of ["保留不動", "清除重置", "金幣",
    "背包道具", "已擁有史萊姆", "留言簿留言",
    "登入失敗次數與鎖定", "個人房上鎖解除",
    "房間訪客名單中與他相關的殘留"])
  ok(admin.includes(frag), `清單含 ${frag}`);
ok(admin.includes('adminSetConfirm("resetState"'),
  "第二段確認");
ok(admin.includes('adminRpc("admin_reset_member_state"'),
  "呼叫後端 RPC");
ok(admin.includes("assets/reset-state.sql"),
  "SQL 未跑明講跑哪份");
ok(admin.includes("已撤銷登入工作階段")
  && admin.includes("下次登入生效"),
  "結果誠實明講 sessions 狀態");

/* audit 標籤與明細（純判定實跑） */
const pure = admin.match(
  /\/\* s163 pure:start[\s\S]*?\/\* s163 pure:end \*\//);
ok(pure, "純判定區塊存在");
const ctx = vm.createContext({ console, Intl, Date });
vm.runInContext(pure[0]
  + "\n;globalThis.__a={adminAuditLabel,adminAuditDetailText};",
  ctx);
assert.equal(ctx.__a.adminAuditLabel("reset_member_state"),
  "重置狀態"); n++;
const detail = ctx.__a.adminAuditDetailText({
  action: "reset_member_state",
  detail: { nickname: "小葵", room_guests_cleared: 3,
    sessions_revoked: true } });
ok(detail.includes("小葵") && detail.includes("房間殘留清除 3 筆")
  && detail.includes("已強制登出"), "紀錄明細含清除結果");

/* 文件登記 */
ok(spec.includes("正規化總冊 v12"), "正規化總冊 v12");
ok(spec.includes("B22") && spec.includes("reset-state.sql"),
  "總冊登記 B22 與增量");
ok(log.includes("v1.3.0") && log.includes("reset-state.sql")
  && log.includes("畫面動作按鈕"), "工作日誌 v1.3.0");
ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.4.3</div>'),
  "登入口 v1.4.3 小字");

console.log(`reset-state: ${n} 項通過`);
