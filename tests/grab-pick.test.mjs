/* s160 抓取主體判定測試：判定區放大涵蓋全身體、人物
   優先於場景拖曳、按下鎖定不改判平移、場景拖曳保留。
   執行：node tests/grab-pick.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const actions = read("assets/app-actions.js");
const index = read("index.html");

/* --- 純判定：把出貨的 pickChar 原文抽出來跑 --- */
const m = actions.match(/function pickChar\(e,forGrab\)\{[\s\S]*?\n\}/);
assert.ok(m, "pickChar 存在");
const S = 42; /* 桌面預設 fit 的典型值 */
/* 腳底投影：人物 A 在 (200,300)、B 在 (260,300) */
const feet = { A: [200, 300], B: [260, 300], NPC: [200, 300] };
const mk = (id, extra = {}) =>
  ({ id, pos: { x: 0, y: 0, z: 0 }, ...extra });
const chars = [mk("A"), mk("B", { pos: { x: 0, y: 0, z: 2 } })];
const ctx = vm.createContext({
  sceneOK: true,
  sceneEl: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
  chars,
  charVisibleInScene: () => true,
  S,
  P: (x, y, z) => feet[chars.find(c => c.pos.z === z && z === 2)
    ? "B" : "A"],
});
vm.runInContext(m[0] + "\n;globalThis.__pick=pickChar;", ctx);
const pick = (x, y, forGrab) =>
  ctx.__pick({ clientX: x, clientY: y }, forGrab);

/* 身體中心（腳底上 .72S）抓得到 */
assert.equal(pick(200, 300 - 0.72 * S, true)?.id, "A");
/* 頭頂（腳底上 1.44S，舊判定 1.06S 涵蓋不到）抓得到 */
assert.equal(pick(200, 300 - 1.44 * S, true)?.id, "A",
  "點頭頂不再落空變拖場景");
/* 身體邊緣外一點（半寬 .35S 外、判定 rx .62S 內）抓得到 */
assert.equal(pick(200 + 0.5 * S, 300 - 0.72 * S, true)?.id, "A");
/* 腳下名牌上緣抓得到 */
assert.equal(pick(200, 300 + 0.15 * S, true)?.id, "A");
/* 離人物夠遠：不抓人，拖曳平移場景照舊 */
assert.equal(pick(200, 300 - 2.2 * S, true), null);
assert.equal(pick(60, 300 - 0.72 * S, true), null);
/* 重疊區取最近者 */
assert.equal(pick(245, 300 - 0.72 * S, true)?.id, "B");

/* NPC／被甩中：抓取候選排除（不擋後方可抓的人），
   右鍵選單判定（forGrab=false）照常點得到 */
chars.length = 0;
chars.push(mk("NPC", { npcSlime: true }), mk("A"));
ctx.P = () => feet.A;
assert.equal(pick(200, 300 - 0.72 * S, true)?.id, "A",
  "NPC 在前面不擋住後方可抓的人");
chars.length = 0;
chars.push(mk("NPC", { npcSlime: true }));
assert.equal(pick(200, 300 - 0.72 * S, true), null,
  "只按到 NPC 時拖曳平移場景");
assert.equal(pick(200, 300 - 0.72 * S, false)?.id, "NPC",
  "NPC 右鍵選單照常");

/* --- 接線：按下鎖定、拖曳不改判、場景拖曳保留 --- */
assert.match(actions, /pickChar\(e,true\)/,
  "按下用抓取候選判定");
assert.match(actions, /grabThreshold:e\.pointerType==="touch"\?7:4/,
  "抓取門檻比平移略小");
assert.match(actions, /const pendingLimit=\(d\.char&&d\.button===0\)/,
  "鎖到人物走抓取門檻、沒鎖到走平移門檻");
assert.match(actions, /d\.mode="pan";\s*\n\s*viewManual=true;/,
  "沒按到人物仍平移場景");
assert.match(actions, /e\.button===1\|\|onBook\?null:pickChar\(e,true\)/,
  "中鍵／留言簿熱區不抓人、拖曳平移保留");
assert.ok(!/20261221s167/.test(index), "舊版號已全換");
assert.ok((index.match(/20261223v140/g) || []).length >= 28,
  "版號 s169 全站一致");

console.log("grab-pick.test.mjs 全過");
