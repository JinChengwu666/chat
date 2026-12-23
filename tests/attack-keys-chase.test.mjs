/* v1.0.0 預覽（2026-12-23，未發布）：鍵盤 Z/X/V 無效、
   C 有效、右鍵指定有效修復測試。
   覆蓋：四鍵 e.code/e.key/CapsLock/注音判定一致、輸入框
   打字不觸發四鍵（v1.2.3：空聊天框也一樣，只有方向鍵
   與空白鍵在空框維持遊戲鍵）、射程外追打站位保底與
   無路徑直線接近、追打失敗揮空提示不靜默、低 FPS 不
   靜默取消追打、閒置回來第一次按鍵有效、C 遠距照常、
   鍵盤與右鍵路徑差異（range/maxT）不變、傷害/冷卻/
   射程數值不變。
   執行：node tests/attack-keys-chase.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const actions = read("assets/app-actions.js");
const index = read("index.html");

/* --- 純判定：抽出貨的 pure 段實跑 --- */
const pure = actions.slice(
  actions.indexOf("/* v1.0.0 預覽 pure:start"),
  actions.indexOf("/* v1.0.0 預覽 pure:end */"));
assert.ok(pure.includes("function attackKindForKey"),
  "pure 段存在");
const ctx = vm.createContext({});
vm.runInContext(pure
  + "\n;globalThis.__f={attackKindForKey,pausedDecision};",
  ctx);
const { attackKindForKey, pausedDecision } = ctx.__f;

/* 四鍵判定一致：e.code、e.key 小寫、大寫 CapsLock、
   注音 e.key、注音 Process＋e.code 都命中同一招 */
for (const [code, key, kind] of [
    ["KeyZ", "z", "slap"], ["KeyX", "x", "kick"],
    ["KeyC", "c", "poop"], ["KeyV", "v", "throw"],
    ["KeyZ", "Z", "slap"], ["KeyX", "X", "kick"],
    ["KeyC", "C", "poop"], ["KeyV", "V", "throw"],
    ["", "z", "slap"], ["", "X", "kick"],
    ["KeyZ", "ㄈ", "slap"], ["KeyX", "ㄌ", "kick"],
    ["KeyC", "ㄏ", "poop"], ["KeyV", "ㄒ", "throw"],
    ["KeyZ", "Process", "slap"],
    ["KeyX", "Process", "kick"],
    ["KeyC", "Process", "poop"],
    ["KeyV", "Process", "throw"],
    ["", "ㄈ", "slap"], ["", "ㄒ", "throw"]])
  assert.equal(attackKindForKey(code, key), kind,
    `判定 ${code}/${key} -> ${kind}`);
assert.equal(attackKindForKey("KeyA", "a"), null,
  "非四鍵不觸發");
assert.equal(attackKindForKey("", ""), null, "空事件不觸發");

/* 凍結 vs 低 FPS：單幀跳躍收掉、累積落後對齊續跑 */
assert.equal(pausedDecision(1000, 0.5, 2000, 1900), "ok",
  "正常推進不動");
assert.equal(pausedDecision(1000, 0.5, 20000, 1500),
  "cancel", "hidden 凍結回來收掉不重播");
assert.equal(pausedDecision(1000, 1.0, 6000, 5800),
  "resync", "低 FPS 累積落後不靜默取消、對齊續跑");
assert.equal(pausedDecision(0, 0, 99999, 1), "ok",
  "沒開始不判定");

/* --- 追打站位保底：抽 chaseGoalFor 實跑 --- */
const goalSrc = actions.match(
  /function chaseGoalFor\(t,range\)\{[\s\S]*?\n\}/);
assert.ok(goalSrc, "chaseGoalFor 存在");
/* 目標站在沙發上（x<0.55 是家具、不是乾淨地板），
   我在右邊地板：站位要在射程內且是乾淨地板 */
const ctx2 = vm.createContext({
  me: { pos: { x: 3, y: 0, z: 0 } },
  isFloorSpot: (x, z) => x >= 0.55,
});
vm.runInContext(goalSrc[0]
  + "\n;globalThis.__goal=chaseGoalFor;", ctx2);
const tSofa = { pos: { x: 0, y: 0.55, z: 0 } };
for (const range of [1.08, 1.18, 1.02]) {
  const g = ctx2.__goal(tSofa, range);
  assert.ok(g.x >= 0.55, "站位是乾淨地板（家具外）");
  assert.ok(Math.hypot(g.x - tSofa.pos.x,
    g.z - tSofa.pos.z) <= range,
    "站位在近距射程 " + range + " 內、到得了就打得到");
}
/* 空曠地板：站位朝我方向 .8 處 */
const ctx3 = vm.createContext({
  me: { pos: { x: 3, y: 0, z: 0 } },
  isFloorSpot: () => true,
});
vm.runInContext(goalSrc[0]
  + "\n;globalThis.__goal=chaseGoalFor;", ctx3);
const gOpen = ctx3.__goal({ pos: { x: 0, y: 0, z: 0 } }, 1.08);
assert.ok(gOpen.x >= 0.8 && gOpen.x <= 1.08
  && Math.abs(gOpen.z) < 0.01,
  "空曠時站位朝我方向、射程內離我最近");

/* --- 追打無路徑保底：抽 chasePath 實跑 --- */
const chaseSrc = actions.match(
  /function chasePath\(\)\{[\s\S]*?\n\}/);
assert.ok(chaseSrc, "chasePath 存在");
function runChase(walkSetsPath) {
  const me = { pos: { x: 3, y: 0, z: 0 }, path: null,
    target: null, state: "idle" };
  const c = vm.createContext({
    me,
    atkChase: { kind: "slap", range: 1.08,
      target: { pos: { x: 0, y: 0, z: 0 } } },
    ATK: { slap: { range: 1.08 } },
    chaseGoalFor: () => ({ x: 0.8, z: 0 }),
    chasePathing: false,
    walkTo: (c2, x, z) => {
      if (walkSetsPath) {
        c2.path = [{ x, z }]; c2.target = c2.path[0];
        c2.state = "walk";
      } else { c2.path = null; c2.target = null; }
    },
  });
  vm.runInContext(chaseSrc[0] + "\n;chasePath();", c);
  return me;
}
const meNoPath = runChase(false);
assert.ok(meNoPath.path && meNoPath.path.length === 1,
  "A* 無路徑改直線接近保底、不靜默放棄");
assert.ok(meNoPath.path[0].x < 3 && meNoPath.path[0].x > 0,
  "直線接近朝目標方向小步");
const mePath = runChase(true);
assert.deepEqual([mePath.path[0].x, mePath.path[0].z],
  [0.8, 0], "有路徑照常用 A* 站位");

/* --- 接線守門 --- */
/* 鍵盤 v1.2.3：焦點在輸入框時 Z/X/C/V 是打字、不出招
   （空聊天框也一樣）；空框只剩方向鍵/空白鍵是遊戲鍵 */
assert.ok(actions.includes(
  "const gameKey=chatEmpty&&(ARROW_KEYS.includes(e.key)\n"
  + "      ||e.key===\" \");"),
  "空聊天框只有方向鍵/空白鍵是遊戲鍵");
assert.ok(!actions.includes(
  "||attackKindForKey(e.code,e.key))"),
  "輸入框打字不觸發 Z/X/C/V（空框/注音第一字也不出招）");
assert.ok(actions.includes(
  "const chatEmpty=a&&a.id===\"chatInput\"&&!a.value"
  + "&&!e.isComposing"),
  "框裡有字或組字中不搶鍵");
assert.ok(actions.includes(
  "const atkKey=attackKindForKey(e.code,e.key,atkKeys);"),
  "一般按鍵四鍵同一判定");
assert.ok(actions.includes(
  "if(atkKey&&!e.repeat&&!e.ctrlKey&&!e.metaKey"
  + "&&!e.altKey&&!e.isComposing"),
  "組字中/組合鍵不觸發攻擊");

/* 射程外追打有冒泡、失敗揮空提示不靜默 */
assert.ok(actions.includes(
  "showBubble(me,pick([\"別跑！\",\"站住！\",\"看招！\"]),1100)"),
  "射程外追打冒泡讓玩家知道有收到鍵");
assert.ok(actions.includes(
  "startAttack(kind,target,true); /* still cannot reach"),
  "追打逾時/無路徑揮空");
assert.ok(actions.includes(
  "if(whiff){ showBubble(me,\"搆不到啦！\",1200);"),
  "揮空有提示");
assert.ok(actions.includes("他離開啦"),
  "右鍵指定目標離開取消有提示");
assert.ok(actions.includes("剛剛那招沒打出去，再按一次"),
  "排隊過期有提示不靜默吞鍵");
assert.ok(actions.includes("等我站穩啦"),
  "跳躍/掉落中按鍵排隊並提示");

/* 命中判定落空明講（出手射程與命中距離不一致不裝打中） */
assert.equal((actions.match(/搆不到啦！/g) || []).length >= 3,
  true, "slap/kick 命中落空＋揮空都有提示");

/* 低 FPS / 閒置回來 */
assert.ok(actions.includes("pausedDecision(atkChase.startedAt"),
  "追打凍結/低 FPS 分辨接線");
assert.ok(actions.includes("atkChase.startedAt=atkNow-atkChase.t*1000"),
  "低 FPS 追打對齊續跑");
assert.ok(actions.includes("if(d===\"cancel\") cancelChase(true);"),
  "凍結收掉追打保留下一招");
assert.ok(actions.includes(
  "document.addEventListener(\"visibilitychange\",()=>{\n"
  + "  if(document.hidden)\n"
  + "    for(const k in keysDown) delete keysDown[k];"),
  "切走清除方向鍵、回來第一下有效");
assert.ok(actions.includes(
  "if(me.atkT>0||atkChase||me.atkCool>0||me.hop||me.falling){"),
  "hop/falling 按鍵排隊接續不吞鍵");
assert.ok(actions.includes(
  "&&!me.hop&&!me.falling){"),
  "pending 等站穩才執行、不被 hop/falling 取消");

/* 路徑卡住重規劃不靜默取消追打 */
assert.ok(actions.includes("if(c.isMe&&atkChase) chasePathing=true;"),
  "watchdog 重規劃帶 chasePathing");
assert.ok(actions.includes(
  "if(c.isMe&&!followPathing&&!chasePathing)"),
  "追打無路徑不冒走不過去蓋掉別跑");

/* 數值不變：射程/冷卻/C 遠距/鍵盤與右鍵差異 */
assert.ok(actions.includes("slap:{range:1.08,dur:.52,cool:.74}"),
  "Z 射程冷卻不變");
assert.ok(actions.includes("kick:{range:1.18,dur:.62,cool:.88}"),
  "X 射程冷卻不變");
assert.ok(actions.includes("poop:{range:99,dur:.58,cool:.85}"),
  "C 遠距特性不變");
assert.ok(actions.includes("throw:{range:1.02,dur:2.08,cool:2.35}"),
  "V 射程冷卻不變");
assert.ok(actions.includes(
  "const range=forced?1.3:ATK[kind].range;"),
  "右鍵射程 1.3、鍵盤用各招射程不變");
assert.ok(actions.includes("maxT:forced?9:4.5"),
  "右鍵追打 9 秒、鍵盤 4.5 秒不變");

assert.ok((index.match(/20261223v130/g) || []).length >= 28,
  "版本戳 20261223v130（併入 v1.0.0 預覽）");

console.log("attack-keys-chase ok");
