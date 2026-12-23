/* v1.1.3 活動閘門：七天無人跳過深度檢查。
   SQL 欄位／回填／打卡節流／閘門彙總與 fail-open、
   增量與 backend-canonical 一致、前端 enterLobby
   背景打卡失敗靜默、即時路徑未接打卡。
   執行：node tests/activity-gate.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const inc = read("assets/activity-gate.sql");
const sql = read("assets/backend-canonical.sql");
const auth = read("assets/app-auth.js");
const index = read("index.html");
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

/* --- 欄位與回填 --- */
for (const [src, label] of [[inc, "增量"], [sql, "總冊"]]) {
  ok(/add column if not exists last_seen_at timestamptz/
    .test(src), label + " last_seen_at 欄位");
  ok(/add column if not exists is_test_account boolean\s+not null default false/
    .test(src), label + " is_test_account 預設 false");
  for (const trace of ["public.messages", "public.wallet_ledger",
      "public.room_guestbook", "public.redeem_redemptions",
      "public.npc_interactions"])
    ok(src.includes("from " + trace),
      label + " 回填痕跡 " + trace);
  ok(/m\.last_seen_at is null/.test(src),
    label + " 回填只填 null");
  const gateSection = label === "總冊"
    ? src.slice(src.indexOf("-- B20 活動閘門（v1.1.3 新增"),
        src.indexOf("-- C 段：權限與政策統一重申"))
    : src;
  ok(!/delete from public\.(members|messages|wallet_ledger)/
    .test(gateSection),
    label + " 活動閘門不刪資料");
}

/* --- touch_presence：只更新自己、1 小時節流 --- */
const touchInc = fnSegment(inc, "touch_presence()",
  "-- activity_gate(p_days)");
const touchSql = fnSegment(sql, "touch_presence()",
  "-- activity_gate(p_days)");
assert.equal(touchInc, touchSql,
  "增量與總冊 touch_presence 逐字一致"); n++;
ok(/where auth_uid = auth\.uid\(\) and approved/.test(touchInc),
  "打卡只認 auth.uid 綁定＋approved");
ok(/v_seen is null\s+or v_seen < now\(\) - interval '1 hour'/
  .test(touchInc), "null 或超過 1 小時才寫");
ok(/update public\.members\s+set last_seen_at = now\(\)\s+where letter = v_letter/
  .test(touchInc), "只更新自己那一列");
ok(!/'letter'|'nickname'/.test(touchInc),
  "打卡回傳不帶英文／暱稱");

/* --- activity_gate：只回彙總、排除測試帳號、fail-open --- */
const gateInc = fnSegment(inc, "activity_gate(",
  "-- login_member 全文重申");
const gateSql = fnSegment(sql, "activity_gate(",
  "\n-- ------------------------------------------------------------\n-- B21 後台工具");
assert.equal(gateInc.trim(), gateSql.trim(),
  "增量與總冊 activity_gate 逐字一致"); n++;
ok(/p_days int default 7/.test(gateInc), "預設查 7 天");
ok(/where approved and not is_test_account/.test(gateInc),
  "統計排除未核准與測試帳號");
ok(/last_seen_at >=\s+now\(\) - make_interval\(days => v_days\)/
  .test(gateInc), "窗口內才算活躍");
for (const key of ["'active_members'", "'last_activity_at'",
    "'should_run'"])
  ok(gateInc.includes(key), "彙總欄位 " + key);
ok(!/'letter'|'nickname'|'ok'|'error'/.test(gateInc),
  "閘門只回三個彙總欄位、不洩漏英文暱稱");
ok(/'should_run', true/.test(gateInc),
  "未核准 fail-open 照常檢查");
ok(/coalesce\(v_active, 0\) > 0 or v_last is null/
  .test(gateInc), "沒活動資料 fail-open、不誤跳");
for (const [src, label] of [[inc, "增量"], [sql, "總冊"]]) {
  ok(/revoke execute on function public\.touch_presence\(\)\s+from public, anon;/.test(src),
    label + " anon 不能打卡");
  ok(/grant execute on function public\.touch_presence\(\)\s+to authenticated;/.test(src),
    label + " authenticated 能打卡");
  ok(/revoke execute on function public\.activity_gate\(int\)\s+from public, anon;/.test(src),
    label + " anon 不能呼叫閘門");
  ok(/grant execute on function public\.activity_gate\(int\)\s+to authenticated;/.test(src),
    label + " authenticated 能呼叫閘門");
}
ok(inc.includes("public.activity_gate(7)::text"),
  "增量尾巴驗證 activity_gate(7) 回傳");
ok(inc.includes("where letter = '?'"),
  "測試帳號標記只給 ? 佔位、不寫死真號");
ok(!/where letter = '[A-Z]'/.test(inc),
  "增量檔沒有寫死任何身分證英文");

/* --- login_member 成功寫活動時間 --- */
const loginInc = fnSegment(inc, "login_member(",
  "\nrevoke execute on function public.login_member");
const b7 = sql.slice(sql.indexOf(
  "-- 6. login_member / register_member / update_member："));
const loginSql = fnSegment(b7, "login_member(",
  "\ncreate or replace function public.update_member(");
assert.equal(loginInc.trim(), loginSql.trim(),
  "增量與總冊 B7 login_member 全文一致"); n++;
ok(/daily_lock_date = v_today,\s+last_seen_at = now\(\)/
  .test(loginInc), "登入成功寫 last_seen_at");
assert.equal((loginInc.match(/last_seen_at = now\(\)/g) || [])
  .length, 1, "只有成功分支寫活動時間"); n++;
ok(/revoke execute on function public\.login_member\(text, text\)\s+from public, anon, authenticated;/.test(inc),
  "login_member 權限維持只有 service_role");

/* --- 前端：enterLobby 成功後背景打卡一次、失敗靜默 --- */
const helper = auth.match(
  /function touchActivityPresence\(\)\{[\s\S]*?\n\}/);
ok(helper, "touchActivityPresence 存在");
ok(auth.includes("fail-open"), "前端 fail-open 文案");
const enter = auth.slice(auth.indexOf("function enterLobby"),
  auth.indexOf("function setBusy"));
assert.equal((enter.match(/touchActivityPresence\(\);/g) || [])
  .length, 1, "enterLobby 只打卡一次"); n++;
ok(!/await\s+touchActivityPresence/.test(enter),
  "打卡不等待、不擋畫面");
for (const f of ["assets/app-net.js", "assets/app-room.js",
    "assets/app-chat.js"])
  ok(!read(f).includes("touch_presence"),
    f + " 即時路徑未接打卡");

async function runHelper(online, rpcImpl) {
  const calls = [];
  const ctx = vm.createContext({
    ONLINE: online,
    rpc: (...args) => { calls.push(args); return rpcImpl(); },
    Promise, console,
  });
  vm.runInContext(helper[0]
    + "\n;globalThis.__t=touchActivityPresence;", ctx);
  ctx.__t();
  await new Promise(r => setTimeout(r, 5));
  return calls;
}
assert.equal(JSON.stringify(
  await runHelper(true, async () => ({ ok: true }))),
  JSON.stringify([["touch_presence", {}, true]]),
  "打卡呼叫參數"); n++;
assert.equal(JSON.stringify(
  await runHelper(true, async () => {
    throw new Error("function missing");
  })),
  JSON.stringify([["touch_presence", {}, true]]),
  "SQL 未跑失敗靜默不拋錯"); n++;
assert.equal(JSON.stringify(
  await runHelper(false, async () => ({}))),
  "[]", "離線不打卡"); n++;

/* --- 版本與文件 --- */
ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.5.3</div>'),
  "登入口 v1.2.0 小字");
ok((index.match(/20261223v153/g) || []).length >= 30,
  "版本戳 20261223v153 全站同步");
ok(!index.includes("20261223v112"), "index 無舊版本戳");
ok(sql.includes("backend-canonical v11"), "後端總冊 v9");
ok(sql.includes("B20 活動閘門"), "總冊 B20 登記");
ok(spec.includes("正規化總冊 v12"), "正規化總冊 v11");
ok(spec.includes("activity_gate(7)") && spec.includes("fail-open"),
  "總冊閘門 fail-open 規則");
ok(log.includes("v1.1.3") && log.includes("待發布")
  && log.includes("fail-open"), "工作日誌 v1.1.3 待發布＋fail-open");

console.log(`activity-gate: ${n} 項通過`);
