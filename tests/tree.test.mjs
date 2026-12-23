/* s139 盆栽果樹自動測試：階段推進、果樹 20% 邊界、權重表、
   機會累積上限與 10 分鐘結算、NPC 圖鑑全顯示、後端 SQL 同步。
   執行：node tests/tree.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");

const src = read("assets/app-tree.js")
  + "\n;globalThis.__tree={TREE_STAGES,TREE_POS,TREE_WATER_MAX,"
  + "TREE_WATER_INTERVAL_MS,TREE_FRUIT_CHANCE,TREE_REWARDS,"
  + "TREE_REWARD_TOTAL,treeAdvance,treeRewardCoins,treeAccrue,"
  + "treeStageName,treeFormatCountdown,treeWaterText};";
const ctx = vm.createContext({ console });
vm.runInContext(src, ctx);
const T = ctx.__tree;
assert.ok(T, "app-tree 純判定載入");

/* --- 五階段、每澆兩次進一階 --- */
assert.equal(JSON.stringify(T.TREE_STAGES.map(s => s.name)),
  JSON.stringify(["種子", "幼苗", "幼樹", "大樹", "果樹"]));
let st = { stage: 1, count: 0 };
const seq = [];
for (let i = 0; i < 8; i++) {
  st = T.treeAdvance(st.stage, st.count, 0.99);
  seq.push(st.stage + "/" + st.count);
  assert.equal(st.fruited, false);
}
assert.equal(JSON.stringify(seq), JSON.stringify(
  ["1/1", "2/0", "2/1", "3/0", "3/1", "4/0", "4/1", "5/0"]));

/* --- 果樹 20% 邊界：<0.20 落果回種子，>=0.20 維持果樹 --- */
assert.equal(T.TREE_FRUIT_CHANCE, 0.20);
const adv = (a,b,c) => JSON.stringify(T.treeAdvance(a,b,c));
assert.equal(adv(5,0,0), '{"stage":1,"count":0,"fruited":true}');
assert.equal(adv(5,0,0.1999), '{"stage":1,"count":0,"fruited":true}');
assert.equal(adv(5,0,0.20), '{"stage":5,"count":0,"fruited":false}');
assert.equal(adv(5,0,0.999), '{"stage":5,"count":0,"fruited":false}');
/* 非果樹 roll 不影響推進 */
assert.equal(adv(2,1,0), '{"stage":3,"count":0,"fruited":false}');

/* --- 落果權重表（合計 110）邊界 --- */
assert.equal(T.TREE_REWARD_TOTAL, 110);
assert.equal(JSON.stringify(T.TREE_REWARDS.map(r=>[r.coins,r.weight])),
  JSON.stringify([[1,25],[3,20],[7,15],[9,15],[13,13],[16,12],[21,10]]));
const bounds = [[0, 1], [24.99, 1], [25, 3], [44.99, 3], [45, 7],
  [59.99, 7], [60, 9], [74.99, 9], [75, 13], [87.99, 13],
  [88, 16], [99.99, 16], [100, 21], [109.99, 21]];
for (const [roll, coins] of bounds)
  assert.equal(T.treeRewardCoins(roll), coins, "roll " + roll);
/* 期望值約 8.15 金幣 */
const ev = T.TREE_REWARDS.reduce(
  (a, r) => a + r.coins * r.weight, 0) / 110;
assert.ok(Math.abs(ev - 896 / 110) < 1e-9);

/* --- 機會累積：上限 5、每 10 分鐘 +1、離線也算、餘數保留 --- */
const MIN = 60 * 1000, T0 = 1_700_000_000_000;
assert.equal(T.TREE_WATER_MAX, 5);
assert.equal(T.TREE_WATER_INTERVAL_MS, 10 * MIN);
let a = T.treeAccrue(0, T0, T0);
assert.equal(a.chances,0); assert.equal(a.nextInMs,10*MIN);
a = T.treeAccrue(0, T0, T0 + 9 * MIN + 59 * 1000);
assert.equal(a.chances, 0);
assert.equal(a.nextInMs, 1000);
a = T.treeAccrue(0, T0, T0 + 10 * MIN);
assert.equal(a.chances,1); assert.equal(a.nextInMs,10*MIN);
/* 離線 35 分鐘：+3，餘 5 分鐘保留 */
a = T.treeAccrue(0, T0, T0 + 35 * MIN);
assert.equal(a.chances, 3);
assert.equal(a.nextInMs, 5 * MIN);
assert.equal(a.anchorMs, T0 + 30 * MIN);
/* 離線一整天也只到上限 5 */
a = T.treeAccrue(1, T0, T0 + 24 * 60 * MIN);
assert.equal(a.chances,5); assert.equal(a.nextInMs,null);
/* 已滿格不累積、錨點歸現在 */
a = T.treeAccrue(5, T0, T0 + 60 * MIN);
assert.equal(a.chances,5); assert.equal(a.anchorMs,T0+60*MIN);
assert.equal(a.nextInMs,null);
/* 時鐘倒退不扣機會 */
a = T.treeAccrue(2, T0, T0 - 5 * MIN);
assert.equal(a.chances, 2);

/* --- 後端 SQL 與前端同表同步 --- */
const sql = read("assets/backend-canonical.sql");
assert.match(sql, /random\(\) < 0\.20/);
assert.match(sql, /random\(\) \* 110/);
for (const [roll, coins] of [[25, 1], [45, 3], [60, 7], [75, 9],
    [88, 13], [100, 16]])
  assert.match(sql, new RegExp(
    "v_roll < " + roll + " then " + coins));
assert.match(sql, /else 21 end/);
assert.match(sql, /'tree_fruit'/);
assert.match(sql, /chances between 0 and 5/);
assert.match(sql, /interval '10 minutes'/);
for (const f of ["assets/backend-canonical.sql"])
  assert.match(read(f), /'tree_fruit'/, f + " 帳本 kind 同步");

/* --- 前端整合：右鍵、廣播不帶金額、獨處不外流 --- */
const treeJs = read("assets/app-tree.js");
assert.match(treeJs, /sway/);            /* 樹葉輕搖 */
assert.match(treeJs, /leaves/);          /* 落葉粒子 */
assert.match(treeJs, /fruitDropStart/);  /* 落果彈跳入土 */
assert.ok(!/sendTree\([^)]*reward/.test(treeJs),
  "廣播不帶獎勵金額");
assert.match(read("assets/app-net.js"), /tree:1/);
assert.match(read("assets/app-actions.js"), /treeHitTest/);
assert.match(read("index.html"), /20261223v150/);
assert.ok(!/20261221s167/.test(read("index.html")),
  "舊版本戳無殘留");
/* s167：左鍵點盆栽直接澆水＋灑水動畫，右鍵只查看資訊，
   機會不足有明確提示，同房廣播播同一套灑水動畫 */
const actionsJs = read("assets/app-actions.js");
assert.match(actionsJs, /onTree\?"tree"/,
  "s167 左鍵按下盆栽進 tree 模式");
assert.match(actionsJs, /d\.mode==="tree"[\s\S]{0,120}treeWater\(\)/,
  "s167 左鍵輕點盆栽直接澆水");
assert.match(actionsJs, /openTreePop\(e\.clientX,e\.clientY\)/,
  "s167 右鍵盆栽查看資訊保留");
assert.ok(!/treeWaterBtn/.test(read("index.html")),
  "s167 右鍵選單無澆水鈕");
assert.ok(!/treeWaterBtn|treeWaterLabel/.test(treeJs),
  "s167 澆水鈕接線已移除");
assert.match(treeJs, /canStart/, "s167 澆水壺灑水動畫");
assert.match(treeJs, /澆水機會不足：/,
  "s167 機會不足明確提示");
assert.match(treeJs, /treePlayWaterAnim\(false,false\)/,
  "s167 點下當下先播灑水動畫");
assert.match(treeJs, /treeStopWaterAnim\(\)/,
  "s167 澆水失敗收掉動畫不假裝成功");
/* s166：所有階段標題都不顯示（n/2）階段數——
   右鍵選單標題只到階段名、盆栽上方標籤只到階段名 */
assert.ok(!/treePopName"\)\.textContent=[^;]*\/2/.test(treeJs),
  "s166 選單標題不帶階段數");
assert.ok(!/const label=treeStageName\(stage\)\s*\+/.test(treeJs),
  "s166 階段標籤不帶階段數");
assert.match(read("index.html"), /盆栽.*澆水/);
/* v1.4.3 說明面板盆栽列指定措辭 */
assert.ok(read("index.html").includes(
  "個人房盆栽可澆水（每 10 分鐘 +1，上限5，離線可計，果樹落果得隨機金幣）"),
  "說明盆栽列文字");
/* s169：同房兩人看到不同階段修復——進房以房主後端狀態
   為準、未抓到不畫別間房的樹、在房定期校正、舊查詢
   不蓋新狀態（與 s168 NPC 機率改定合併同一預覽版） */
assert.match(treeJs, /TREE_RESYNC_MS=4000/,
  "s169 在房每 4 秒向後端校正房主樹狀態");
assert.match(treeJs,
  /treeState\.ownerUid!==currentRoomOwnerUid\(\)\) return;/,
  "s169 未抓到這間房狀態前不畫別間房的樹");
assert.match(treeJs, /treeStateSeq!==stateSeqAtStart/,
  "s169 查詢期間有新階段時舊回覆丟棄不蓋");
assert.match(treeJs, /seq!==treeFetchSeq/,
  "s169 換房舊查詢晚回來不套用");
assert.match(treeJs, /setInterval\(treeTick,250\)/,
  "s169 進房 250ms 內抓房主樹狀態");
assert.match(treeJs, /盆栽・"\s*\n?\s*\+\(ready\?treeStageName/,
  "s169 右鍵標題只認這間房已抓到的階段");
assert.match(treeJs, /"載入中"/,
  "s169 未抓到時右鍵標題顯示載入中不頂替");
assert.match(treeJs, /treeFetchRoomState\(true\); \/\* 回前景/,
  "s169 回前景立刻對齊房主的樹");
assert.ok(!/20261221s168/.test(read("index.html")),
  "s169 舊版本戳無殘留");

/* --- s139 NPC 圖鑑全顯示、不寫怎麼遇到，市集規則不變 --- */
const panels = read("assets/app-panels.js");
assert.match(panels, /e\.kind==="npc";/);
assert.ok(!/dexField\("怎麼遇到"/.test(panels),
  "不加怎麼遇到欄位，讓玩家從故事推測");
assert.match(panels, /已遇過/);
assert.ok(!/遇過才解鎖 CG/.test(panels), "NPC 不再遇過才解鎖");

/* --- s140 澆水機會定版文字與倒計時，底部晶片移除 --- */
assert.equal(T.treeWaterText(4, 334),
  "澆水機會 (4/5)  下次增加時間05:34 (離線可計)");
assert.equal(T.treeWaterText(0, 600),
  "澆水機會 (0/5)  下次增加時間10:00 (離線可計)");
assert.equal(T.treeWaterText(4, 9),
  "澆水機會 (4/5)  下次增加時間00:09 (離線可計)");
assert.equal(T.treeWaterText(4, 0),
  "澆水機會 (4/5)  下次增加時間00:00 (離線可計)");
assert.equal(T.treeWaterText(5, null),
  "澆水機會 (5/5) (離線可計)");
assert.equal(T.treeWaterText(5, 300),
  "澆水機會 (5/5) (離線可計)");
assert.equal(T.treeFormatCountdown(null), "--:--");
assert.equal(T.treeFormatCountdown(59.2), "01:00");
assert.ok(!/treeWaterChip/.test(read("index.html")),
  "底部澆水機會晶片已移除");
assert.ok(!/treeWaterChip/.test(read("assets/app-room.css")),
  "晶片 CSS 已移除");
assert.ok(!/treeWaterChip|treeSyncChip/.test(treeJs),
  "晶片 JS 已移除");
assert.match(treeJs, /treeSyncPopInfo/);
assert.match(treeJs, /classList\.contains\("show"\)/);

console.log("tree.test.mjs 全過");
