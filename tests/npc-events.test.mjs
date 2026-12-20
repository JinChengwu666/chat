/* s138 NPC 自動測試：出現種子一致性、時段窗口、機率表、
   每人一次、圖鑑／市集／召喚池安全、台詞庫。
   執行：node tests/npc-events.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");

/* 載入 app-npc.js 純判定段（document 未定義時不啟動 tick） */
const src = read("assets/app-npc.js")
  + "\n;globalThis.__npc={NPC_ACTIVE_MS,NPC_APPEARANCE,"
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
const npcSql = read("assets/npc.sql");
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
    N.npcRoll10000(keyA) < 3500);
}
/* 不同房間各自擲：樣本中結果有出現也有不出現 */
let seenYes = 0, seenNo = 0;
for (let i = 0; i < 400; i++) {
  const uid = "00000000-0000-4000-8000-"
    + String(i).padStart(12, "0");
  const k = N.npcEventKey("mude", taipei(2026, 12, 20, 0, 30), uid);
  if (N.npcAppears("mude", k)) seenYes++; else seenNo++;
}
assert.ok(seenYes > 80 && seenYes < 200,
  "姆德 35% 分布合理：" + seenYes + "/400");
assert.ok(seenNo > 0, "不是每間房都出現");
let laolaiYes = 0;
for (let d = 1; d <= 400; d++) {
  const k = N.npcEventKey("laolai",
    taipei(2026, 1, 1, 0, 0) + d * 30 * 60 * 1000, null);
  assert.match(k, /^laolai:\d{8}-\d{4}:hall$/);
  if (N.npcAppears("laolai", k)) laolaiYes++;
}
assert.ok(laolaiYes > 140 && laolaiYes < 260,
  "老萊 50% 分布合理：" + laolaiYes + "/400");
assert.equal(N.NPC_APPEARANCE.mude.chance, 35);
assert.equal(N.NPC_APPEARANCE.laolai.chance, 50);

/* --- 姆德冬夜窗口：四景第 4 格前 6 分鐘 --- */
/* 台北 00:30 是冬夜格（slot 3），00:20 夏夜、00:40 夏日 */
let w = N.npcMudeWindow(taipei(2026, 12, 20, 0, 30, 0));
assert.ok(w && w.start === taipei(2026, 12, 20, 0, 30));
assert.equal(w.end - w.start, 6 * 60 * 1000);
assert.ok(N.npcMudeWindow(taipei(2026, 12, 20, 0, 35, 59)));
assert.equal(N.npcMudeWindow(taipei(2026, 12, 20, 0, 36, 0)), null);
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

/* --- 老萊整點／半點窗口 --- */
w = N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 0, 0));
assert.ok(w && w.start === taipei(2026, 12, 20, 14, 0));
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 5, 59)));
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 6, 0)), null);
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 30)));
assert.ok(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 35, 59)));
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 36)), null);
assert.equal(N.npcLaolaiWindow(taipei(2026, 12, 20, 14, 15)), null);

/* --- 機率表總和 100% --- */
assert.equal(N.NPC_MUDE_REWARDS
  .reduce((a, r) => a + r.chance, 0), 100);
assert.equal(JSON.stringify(
  N.NPC_MUDE_REWARDS.map(r => r.chance)),
  JSON.stringify([10, 15, 10, 15, 20, 30]));
assert.equal(N.NPC_LAOLAI_GAMBLE
  .reduce((a, r) => a + r.chance, 0), 100);
assert.equal(JSON.stringify(N.NPC_LAOLAI_GAMBLE
  .map(r => [r.won, r.coin_delta, r.chance])),
  JSON.stringify([[false, -10, 80], [true, 50, 20]]));
/* 後端機率門檻與前端表一致 */
for (const t of ["v_roll < 10", "v_roll < 25", "v_roll < 35",
                 "v_roll < 50", "v_roll < 70",
                 "random() < 0.20", "r.coins < 10"])
  assert.ok(npcSql.includes(t), "npc.sql 含 " + t);

/* --- 每人每次限一次：後端主鍵＋already_done，前端完成集 --- */
assert.match(npcSql,
  /primary key \(letter, npc_id, event_key\)/);
assert.match(npcSql, /already_done/);
assert.match(npcSql, /for update/);
assert.match(npcSql, /auth\.uid\(\)/);
assert.match(npcSql, /Asia\/Taipei/);
/* 鎖房不擋姆德：後端不查 room_locked */
assert.ok(!/room_locked/.test(
  npcSql.split("npc_event_error")[1].split("$$;")[0]
    .replace(/--.*$/gm, "")),
  "npc_event_error 不以房間上鎖擋姆德");
const npcJs = read("assets/app-npc.js");
assert.match(npcJs, /npcCompletedEvents/);
assert.match(npcJs, /鎖得住人，鎖不住我/);
assert.match(npcJs, /npc\.sql/); /* SQL 未跑降級提示 */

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
assert.match(panels, /\{no:23,id:"pudding"/);
assert.match(panels, /\{no:32,id:"honey"/);
assert.match(panels,
  /e\.kind==="shop"&&e\.price&&!myOwnedSlimes\.has\(e\.id\)/);
assert.match(panels,
  /DEX_ENTRIES\.filter\(x=>x\.kind==="shop"&&x\.price\)/);
assert.match(panels, /if\(id==="mude"\|\|id==="laolai"\) return/);
assert.match(panels, /e\.kind!=="npc"&&dexUnlocked\(e\)/);
assert.match(panels, /myMetNpcs/);
const shopSql = read("assets/shop.sql");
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

/* --- 素材清單：22 隻，NPC 本體＋七表情檔案存在 --- */
const manifest = JSON.parse(read("assets/slime/manifest.json"));
assert.equal(manifest.characters.length, 22);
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
