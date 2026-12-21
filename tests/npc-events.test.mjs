/* s138 NPC 自動測試（s168 機率改定同步）：出現種子一致性、
   時段窗口、機率表、每人一次、圖鑑／市集／召喚池安全、台詞庫。
   執行：node tests/npc-events.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");

/* 載入 app-npc.js 純判定段（document 未定義時不啟動 tick） */
const src = read("assets/app-npc.js")
  + "\n;globalThis.__npc={NPC_APPEARANCE,"
  + "NPC_MUDE_REWARDS,NPC_LAOLAI_GAMBLE,NPC_DIALOGUE,"
  + "npcTaipeiParts,npcMudeWindow,npcLaolaiWindow,"
  + "npcEventKey,npcHash32,npcRoll10000,npcAppears,"
  + "npcLine,npcChooseHost,isNpcChar};";
const ctx = vm.createContext({ console });
vm.runInContext(src, ctx);
const N = ctx.__npc;
assert.ok(N, "app-npc 純判定載入");

const taipei = (y, mo, d, h, mi, s = 0) =>
  Date.UTC(y, mo - 1, d, h, mi, s) - 8 * 3600 * 1000;

/* --- FNV-1a 已知向量（與 assets/npc.sql npc_hash32 同步） --- */
assert.equal(N.npcHash32(""), 2166136261);
assert.equal(N.npcHash32("a"), 3826002220);
assert.equal(N.npcHash32("foobar"), 3214735720);
const npcSql = read("assets/backend-canonical.sql");
assert.match(npcSql, /2166136261/);
assert.match(npcSql, /16777619/);
assert.match(npcSql, /4294967295/);

/* --- 種子一致性：同一事件所有人算出同一結果 --- */
const roomA = "11111111-1111-4111-8111-111111111111";
const roomB = "22222222-2222-4222-8222-222222222222";
const keyA = N.npcEventKey("mude", taipei(2026, 12, 20, 0, 30), roomA);
assert.equal(keyA, "mude:20261220-0030:" + roomA);
for (let i = 0; i < 50; i++) {
  assert.equal(N.npcRoll10000(keyA), N.npcRoll10000(keyA));
  assert.equal(N.npcAppears("mude", keyA),
    N.npcRoll10000(keyA) < 2000);
}
/* 不同房間各自擲：樣本中結果有出現也有不出現 */
let seenYes = 0, seenNo = 0;
for (let i = 0; i < 400; i++) {
  const uid = "00000000-0000-4000-8000-"
    + String(i).padStart(12, "0");
  const k = N.npcEventKey("mude", taipei(2026, 12, 20, 0, 30), uid);
  if (N.npcAppears("mude", k)) seenYes++; else seenNo++;
}
assert.ok(seenYes > 40 && seenYes < 130,
  "姆德 20% 分布合理：" + seenYes + "/400");
assert.ok(seenNo > 0, "不是每間房都出現");
let laolaiYes = 0;
for (let d = 1; d <= 400; d++) {
  const k = N.npcEventKey("laolai",
    taipei(2026, 1, 1, 0, 0) + d * 30 * 60 * 1000, null);
  assert.match(k, /^laolai:\d{8}-\d{4}:hall$/);
  if (N.npcAppears("laolai", k)) laolaiYes++;
}
assert.ok(laolaiYes > 55 && laolaiYes < 155,
  "老萊 25% 分布合理：" + laolaiYes + "/400");
assert.equal(N.NPC_APPEARANCE.mude.chance, 20);
assert.equal(N.NPC_APPEARANCE.laolai.chance, 25);
assert.equal(N.NPC_APPEARANCE.mude.activeMs, 4 * 60 * 1000);
assert.equal(N.NPC_APPEARANCE.laolai.activeMs, 3 * 60 * 1000);

/* --- 姆德冬夜窗口：四景第 4 格前 4 分鐘（s168） --- */
/* 台北 00:30 是冬夜格（slot 3），00:20 夏夜、00:40 夏日 */
let w = N.npcMudeWindow(taipei(2026, 12, 20, 0, 30, 0));
assert.ok(w && w.start === taipei(2026, 12, 20, 0, 30));
assert.equal(w.end - w.start, 4 * 60 * 1000);
assert.ok(N.npcMudeWindow(taipei(2026, 12, 20, 0, 33, 59)));
assert.equal(N.npcMudeWindow(taipei(2026, 12, 20, 0, 34, 0)), null);
assert.equal(N.npcMudeWindow(taipei(2026, 12, 20, 0, 29, 59)), null);
assert.equal(N.npcMudeWindow(taipei(2026, 12, 20, 0, 20)), null);
assert.equal(N.npcMudeWindow(taipei(2026, 12, 20, 0, 40)), null);
/* 01:10 也是冬夜格（slot 7 % 4 = 3） */
assert.ok(N.npcMudeWindow(taipei(2026, 12, 20, 1, 12)));
/* 台北時間換算：UTC 16:32 = 台北隔日 00:32（冬夜） */
assert.ok(N.npcMudeWindow(Date.UTC(2026, 11, 19, 16, 32)));
assert.equal(JSON.stringify(
  (() => { const p = N.npcTaipeiParts(
      Date.UTC(2026, 11, 19, 16, 32));
    return [p.day, p.hour, p.minute]; })()),
  JSON.stringify([20, 0, 32]));

/* --- 老萊整點／半點窗口：前 3 分鐘（s168） --- */
w = N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 0, 0));
assert.ok(w && w.start === taipei(2026, 12, 20, 14, 0));
assert.equal(w.end - w.start, 3 * 60 * 1000);
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 2, 59)));
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 3, 0)), null);
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 30)));
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 32, 59)));
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 33)), null);
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 15)), null);

/* --- 機率表總和 100% --- */
assert.equal(N.NPC_MUDE_REWARDS
  .reduce((a, r) => a + r.chance, 0), 100);
assert.equal(JSON.stringify(
  N.NPC_MUDE_REWARDS.map(r => r.chance)),
  JSON.stringify([10, 20, 5, 10, 20, 35]));
assert.equal(N.NPC_LAOLAI_GAMBLE
  .reduce((a, r) => a + r.chance, 0), 100);
assert.equal(JSON.stringify(N.NPC_LAOLAI_GAMBLE
  .map(r => [r.won, r.coin_delta, r.chance])),
  JSON.stringify([[false, -10, 90], [true, 50, 10]]));
/* 後端機率門檻與前端表一致（s168 累積門檻
   10／30／35／45／65、賭博贏 10%） */
for (const t of ["v_roll < 10", "v_roll < 30", "v_roll < 35",
                 "v_roll < 45", "v_roll < 65",
                 "random() < 0.10", "r.coins < 10",
                 "v_chance := 20", "v_chance := 25",
                 "interval '4 minutes'",
                 "interval '3 minutes'"])
  assert.ok(npcSql.includes(t), "backend-canonical 含 " + t);
/* s168 小段 SQL：兩支函數與總冊 B13 內容完全一致，
   使用者只跑這一小段就與總冊同步 */
const ratesSql = read("assets/npc-rates-s168.sql");
const fnOf = (sql, name) => {
  const i = sql.indexOf(
    "create or replace function public." + name + "(");
  assert.ok(i >= 0, name + " 存在");
  return sql.slice(i, sql.indexOf("$$;", i) + 3);
};
for (const name of ["npc_event_error", "interact_npc"])
  assert.equal(fnOf(ratesSql, name), fnOf(npcSql, name),
    name + " 小段與總冊一致");
assert.match(ratesSql, /先發布 s168 前端，再跑這段/);
/* 圖鑑遇見說明同步新機率／時長 */
const panelsText = read("assets/app-panels.js");
assert.match(panelsText, /20% 機率出現 4 分鐘/);
assert.match(panelsText, /25% 機率出現在大廳 3 分鐘/);
assert.match(panelsText, /90% 輸掉 10 金幣、10% 贏得 50 金幣/);

/* --- 每人每次限一次：後端主鍵＋already_done，前端完成集 --- */
assert.match(npcSql,
  /primary key \(letter, npc_id, event_key\)/);
assert.match(npcSql, /already_done/);
assert.match(npcSql, /for update/);
assert.match(npcSql, /auth\.uid\(\)/);
assert.match(npcSql, /Asia\/Taipei/);
/* s169 資安：姆德照樣進上鎖房，但抓獲／遇見標記驗
   呼叫者有權進這間房（房主，或沒被請離且未上鎖／
   admitted 房內訪客），房外直接呼叫 RPC 領不到獎勵 */
const npcEventFn = fnOf(npcSql, "npc_event_error")
  .replace(/--.*$/gm, "");
assert.match(npcEventFn, /room_guests/,
  "s169 npc_event_error 查房內名單");
assert.match(npcEventFn, /state = 'kicked'/,
  "s169 被請離者不能抓姆德");
assert.match(npcEventFn, /not owner\.room_locked/,
  "s169 未上鎖房訪客照常可抓");
assert.match(npcEventFn, /state = 'admitted'/,
  "s169 上鎖房 admitted 房內訪客可抓");
assert.match(npcEventFn, /return 'locked'/,
  "s169 房外呼叫回 locked 不發獎");
assert.match(read("assets/npc-rates-s168.sql"),
  /room_guests/, "s169 小段 SQL 同步房內授權");
assert.match(read("assets/app-npc.js"), /err==="locked"/,
  "s169 前端 locked 明確提示不算抓獲");
const npcJs = read("assets/app-npc.js");
assert.match(npcJs, /npcCompletedEvents/);
assert.match(npcJs, /鎖得住人，鎖不住我/);
assert.match(npcJs, /backend-canonical\.sql/); /* SQL 未跑降級提示 */

/* --- 台詞庫：每類至少 5 句，含指定原句 --- */
for (const cat of ["appear", "locked", "wander", "caught",
                   "apology", "disappear"])
  assert.ok(N.NPC_DIALOGUE.mude[cat].length >= 5,
    "姆德台詞 " + cat);
for (const cat of ["appear", "wander", "invite", "win",
                   "lose", "noMoney", "disappear"])
  assert.ok(N.NPC_DIALOGUE.laolai[cat].length >= 5,
    "老萊台詞 " + cat);
assert.ok(N.NPC_DIALOGUE.mude.appear
  .includes("今晚的月色真適合偷東西。"));
assert.ok(N.NPC_DIALOGUE.mude.locked[0]
  .includes("鎖得住人，鎖不住我"));
assert.ok(N.NPC_DIALOGUE.laolai.appear
  .includes("行行好，賭一把翻身。"));
assert.ok(N.NPC_DIALOGUE.laolai.noMoney
  .includes("沒本錢還想翻身？"));

/* --- 主持者選舉：全員算出同一人，離開後下一位接手 --- */
assert.equal(N.npcChooseHost([roomB, roomA], roomB), roomA);
assert.equal(N.npcChooseHost([roomA, roomB], roomA), roomA);
assert.equal(N.npcChooseHost([roomB], roomB), roomB);
assert.equal(N.npcChooseHost([], roomA), roomA);
assert.equal(N.isNpcChar({ npcSlime: true }), true);
assert.equal(N.isNpcChar({}), false);

/* --- 圖鑑／市集／召喚池安全 --- */
const panels = read("assets/app-panels.js");
assert.match(panels, /\{no:21,id:"mude"[^}]*kind:"npc"/s);
assert.match(panels, /\{no:22,id:"laolai"[^}]*kind:"npc"/s);
assert.match(panels, /\{no:23,id:"wind",price:100,listed:false/);
assert.match(panels, /\{no:32,id:"shadow",price:100,listed:false/);
assert.match(panels,
  /const shopSlimes=\(\)=>DEX_ENTRIES\.filter\(e=>/);
assert.match(panels, /shopCatalogActive\("slime",e\.id\)/);
assert.match(panels, /if\(id==="mude"\|\|id==="laolai"\) return/);
assert.match(panels, /e\.kind!=="npc"&&dexUnlocked\(e\)/);
assert.match(panels, /myMetNpcs/);
const shopSql = read("assets/backend-canonical.sql");
assert.ok(!/'slime', 'mude'/.test(shopSql)
  && !/'slime', 'laolai'/.test(shopSql),
  "NPC 不進 shop_catalog");
const core = read("assets/app-core.js");
assert.match(core, /NPC_SLIME_IDS=new Set\(\["mude","laolai"\]\)/);
assert.match(core, /allowNpc/);
/* NPC 不做攻擊／跟隨／抓取 */
const actions = read("assets/app-actions.js");
assert.match(actions, /c\.npcSlime\|\|!charVisibleInScene\(c\)/);
assert.match(actions, /forced\.npcSlime/);
assert.match(actions, /c\.thrownBy\|\|c\.flyingThrow\|\|c\.npcSlime/);

/* --- 素材清單：32 隻（s170 加 23–32），NPC 本體＋七表情檔案存在 --- */
const manifest = JSON.parse(read("assets/slime/manifest.json"));
assert.equal(manifest.characters.length, 32);
for (const id of ["mude", "laolai"]) {
  const e = manifest.characters.find(c => c.id === id);
  assert.ok(e, id + " 在 manifest");
  assert.equal(e.expressions.length, 7);
  for (const p of [e.sprite, ...e.expressions]) {
    const f = "assets/slime/" + p.split("?")[0];
    assert.ok(readFileSync(new URL(f, root)).length > 1000,
      f + " 存在");
  }
  assert.ok(readFileSync(
    new URL("assets/slime/cg/" + id + ".webp.txt", root))
    .length > 100000, id + " CG 存在");
}

console.log("npc-events.test.mjs: all passed");
