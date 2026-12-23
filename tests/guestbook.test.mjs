/* s147 留言簿自動測試：最新在上、系統時間格式
   2026/12/21  02:20、書本熱區接線、SQL 權限、
   未啟用降級。執行：node tests/guestbook.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const gb = read("assets/app-guestbook.js");
const actions = read("assets/app-actions.js");
const room = read("assets/app-room.js");
const css = read("assets/app-room.css");
const index = read("index.html");
const sql = read("assets/backend-canonical.sql");

/* --- 純判定：時間格式／排序／字數 --- */
const m = gb.match(
  /\/\* s147 pure:start[\s\S]*?\/\* s147 pure:end \*\//);
assert.ok(m, "s147 純判定存在");
const ctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__g={formatGuestbookTime,"
  + "sortGuestbookEntries,guestbookBodyError,"
  + "GUESTBOOK_BOOK_RECT,GUESTBOOK_MAX_LEN};", ctx);
const G = ctx.__g;
/* 台北時間 UTC+8：UTC 18:20 = 台北隔日 02:20 */
assert.equal(G.formatGuestbookTime("2026-12-20T18:20:00Z"),
  "2026/12/21  02:20", "定版格式：年/月/日 兩空格 HH:MM");
assert.equal(G.formatGuestbookTime("2026-01-05T00:05:00+08:00"),
  "2026/01/05  00:05", "月日補零、午夜 00 時");
assert.equal(G.formatGuestbookTime("2026-12-21T15:59:00+08:00"),
  "2026/12/21  15:59", "24 小時制");
assert.equal(G.formatGuestbookTime("bad"), "");
assert.equal(G.formatGuestbookTime(null), "");
const sorted = G.sortGuestbookEntries([
  { id: 1, created_at: "2026-12-20T10:00:00Z" },
  { id: 3, created_at: "2026-12-21T10:00:00Z" },
  { id: 2, created_at: "2026-12-21T10:00:00Z" },
]);
assert.deepEqual(sorted.map(e => e.id), [3, 2, 1],
  "最新在上，同秒 id 大者在上");
assert.equal(G.guestbookBodyError("  "), "empty");
assert.equal(G.guestbookBodyError(""), "empty");
assert.equal(G.guestbookBodyError("好"), null);
assert.equal(G.guestbookBodyError("x".repeat(200)), null);
assert.equal(G.guestbookBodyError("x".repeat(201)), "too_long");
assert.equal(G.GUESTBOOK_MAX_LEN, 200);
assert.equal(G.GUESTBOOK_BOOK_RECT.length, 4, "熱區比例矩形");

/* --- 熱區接線：點書開留言簿、不走路不抓取 --- */
assert.match(gb, /function guestbookHitTest\(e\)\{[\s\S]*?inPersonalRoom\(\)/,
  "熱區只在個人房");
assert.match(gb, /PX_MAPS\.courtyard/, "熱區對準個人房底圖");
assert.match(actions,
  /const onBook=e\.button===0\s*\n?\s*&&typeof guestbookHitTest==="function"&&guestbookHitTest\(e\);/,
  "左鍵點書判定");
assert.match(actions, /mode:onBook\?"guestbook":onTree\?"tree":onFireplace\?"fireplace":onShelf\?"bookshelf":"pending"/,
  "點書不進抓取／走路");
assert.match(actions,
  /if\(d\.mode==="guestbook"\)\{[\s\S]*?openGuestbook\(\)/,
  "短點書開留言簿");
assert.match(actions,
  /if\(\(d\.mode==="guestbook"\|\|d\.mode==="tree"\|\|d\.mode==="fireplace"\|\|d\.mode==="bookshelf"\)&&dist>d\.threshold\)\{\s*\n?\s*d\.mode="pan"/,
  "拖曳改平移不開留言簿");
assert.match(actions, /sceneEl\.style\.cursor=onBook\|\|onTree\|\|onFireplace\|\|onShelf\|\|pickChar\(e\)\?"pointer":"grab"/,
  "hover 書本 pointer 游標");
assert.match(index, /id="guestbookTip" hidden>📖 留言簿</,
  "hover 提示留言簿");
assert.match(room, /if\(typeof syncGuestbookScene==="function"\) syncGuestbookScene\(\);/,
  "換場景關留言簿");

/* --- 面板：標題／最新在上／送出置頂／分頁 --- */
assert.match(index, /id="guestbookOverlay"/);
assert.match(index, /id="guestbookTitle"/);
assert.match(index, /id="guestbookInput" maxlength="200"/);
assert.match(gb, /guestbookOwnerName\(\)\+"的留言簿"/,
  "標題含房主暱稱");
assert.match(gb, /r\.owner_nickname[\s\S]*?的留言簿/,
  "後端房主暱稱校正標題");
assert.match(gb, /sortGuestbookEntries\(guestbookState\.entries\)/,
  "列表最新在上呈現");
assert.match(gb, /\[r\.entry\]\.concat\(guestbookState\.entries\)/,
  "送出後立刻在最上面");
assert.match(gb, /p_before_id:before/, "往下捲分頁載更舊");
assert.match(gb, /GUESTBOOK_COOLDOWN_MS=5000/, "前端防刷冷卻");
assert.match(gb, /en\.can_delete/, "刪除鈕只在有權限時顯示");
assert.match(css, /\.guestbook-entry\{/, "留言卡樣式");
assert.match(css, /#guestbookTip\{/, "hover 提示樣式");

/* --- 未啟用降級：提示跑 SQL、不假裝成功 --- */
assert.match(gb, /rpcNotEnabled\(e\)[\s\S]*?留言簿尚未啟用：請管理員跑 /,
  "SQL 未跑提示未啟用");
assert.match(gb, /assets\/backend-canonical\.sql/);
assert.match(gb, /guestbookState\.backendEnabled===false/,
  "未啟用停用輸入與送出");

/* --- SQL：永存表＋權限＋防刷＋刪除 --- */
assert.match(sql, /create table if not exists public\.room_guestbook/);
assert.match(sql, /created_at\s+timestamptz not null default now\(\)/,
  "系統時間以資料庫 created_at 為準");
assert.match(sql, /char_length\(btrim\(body\)\) between 1 and 200/);
assert.match(sql, /enable row level security/);
assert.match(sql, /revoke all on table public\.room_guestbook from anon, authenticated/);
assert.match(sql, /auth_uid = auth\.uid\(\) and approved/,
  "只放行已核准會員");
assert.match(sql, /v_state = 'kicked'\s*\n?\s*or \(v_locked and v_state is distinct from 'admitted'\)/,
  "s150 上鎖房房主與 admitted 房內訪客能讀寫，被請離者擋下");
assert.match(sql, /order by g\.created_at desc, g\.id desc/,
  "後端最新在上");
assert.match(sql, /interval '5 seconds'/, "後端防刷 5 秒");
assert.match(sql, /'can_delete', r\.me_letter = r\.owner_letter\s*\n?\s*or r\.me_letter = g\.author_letter/,
  "房主／留言者可刪");
assert.match(sql, /if v_me <> g\.owner_letter and v_me <> g\.author_letter then/,
  "刪除後端再驗權限");
assert.match(sql, /grant execute on function public\.get_guestbook\(uuid, bigint, int\)\s*\n?\s*to authenticated/);
assert.match(sql, /grant execute on function public\.post_guestbook\(uuid, text\)\s*\n?\s*to authenticated/);
assert.match(sql, /grant execute on function public\.delete_guestbook\(bigint\)\s*\n?\s*to authenticated/);
assert.doesNotMatch(sql, /delete from public\.room_guestbook\s*\n?\s*where created_at/,
  "留言永存不自動清理");

/* --- 版本戳 --- */
assert.match(index, /20261223v150/);
assert.match(index, /app-guestbook\.js\?v=20261223v150/);
assert.doesNotMatch(index, /20261220s146/, "無 s146 版本戳殘留");
assert.match(read("assets/app-tree.js"), /20261221s154/);

console.log("guestbook tests passed");
