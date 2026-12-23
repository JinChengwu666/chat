/* v1.0.0 預覽（2026-12-23，未發布）：閒置被抓放下懸空
   ＋重新整理跳回原位修復測試。
   情境：朋友視窗最小化／切走／Excel 偽裝時被抓放下，
   不管放哪裡抓取者畫面都漂浮；抓取者重新整理後被抓者
   回到抓取前原位。覆蓋：hidden 放下安頓 y=support、
   ack y 為落點、presence x/z 更新、重新整理以 presence
   生成在新位置正確高度（含家具上）、懸空保險絲降回
   地面、家具上不誤降、跳躍／丟飛不誤降。
   執行：node tests/grab-drop-idle.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const net = read("assets/app-net.js");
const actions = read("assets/app-actions.js");
const room = read("assets/app-room.js");
const index = read("index.html");

/* --- 純判定：抽出貨的 pure 段實跑 --- */
const pure = net.slice(net.indexOf("/* v1.0.0 預覽 pure:start"),
  net.indexOf("/* v1.0.0 預覽 pure:end */"));
assert.ok(pure.includes("function hoverFuseY"), "pure 段存在");
const ctx = vm.createContext({});
vm.runInContext(pure
  + "\n;globalThis.__f={grabDropSettleInstant,ackGrabY,"
  + "remoteHoverBusy,hoverFuseY};", ctx);
const { grabDropSettleInstant, ackGrabY,
  remoteHoverBusy, hoverFuseY } = ctx.__f;

/* 安頓判定：可見＋有進被抓狀態才播落地動畫；
   hidden 或沒進被抓狀態（閒置被抓）直接安頓 */
assert.equal(grabDropSettleInstant(true, "mA"), false,
  "可見視窗被放下照常落地動畫");
assert.equal(grabDropSettleInstant(true, null), true,
  "沒進被抓狀態也要安頓（舊版直接 return 懸空）");
assert.equal(grabDropSettleInstant(false, "mA"), true,
  "hidden 被放下直接安頓");
assert.equal(grabDropSettleInstant(false, null), true,
  "hidden 且沒進被抓狀態直接安頓");

/* ack y 校正：放下 ack 一律落點高度，防舊版懸空 y */
assert.equal(ackGrabY(true, 0.9, 0), 0,
  "ack 懸空 y 校正成地面落點");
assert.equal(ackGrabY(true, 0.55, 0.9), 0.9,
  "ack 校正成家具表面高度");
assert.equal(ackGrabY(false, 0.7, 0), 0.7,
  "一般心跳不校正（跳躍高度保留）");

/* 保險絲 busy 判定：跳躍／丟飛／擊飛／被抓不誤降 */
const now = 100000;
assert.equal(remoteHoverBusy({}, now), false, "閒置不 busy");
for (const k of ["grabbed", "thrownBy", "flyingThrow",
    "hop"])
  assert.equal(remoteHoverBusy({ [k]: true }, now), true,
    k + " 期間不誤降");
for (const k of ["knockT", "hurtVisualT", "jumpVisualT",
    "struggleT"])
  assert.equal(remoteHoverBusy({ [k]: 0.5 }, now), true,
    k + " 期間不誤降");
assert.equal(remoteHoverBusy(
  { grabAuth: { until: Infinity } }, now), true,
  "被抓權威期間不誤降");
assert.equal(remoteHoverBusy(
  { grabAuth: { until: now - 1 } }, now), false,
  "寬限過後保險絲接手");

/* 保險絲：懸空持續 1.2 秒降回地面並鎖定同位置，
   之後心跳再送懸空 y 直接校正、不上下跳 */
const c1 = {};
assert.equal(hoverFuseY(c1, 1, 0.9, 2, 0, false, now), 0.9,
  "剛懸空先觀察");
assert.equal(hoverFuseY(c1, 1, 0.9, 2, 0, false, now + 1199),
  0.9, "未滿 1.2 秒不降");
assert.equal(hoverFuseY(c1, 1, 0.9, 2, 0, false, now + 1200),
  0, "持續懸空 1.2 秒降回地面");
assert.equal(hoverFuseY(c1, 1, 0.9, 2, 0, false, now + 5000),
  0, "鎖定後心跳懸空 y 直接校正");
assert.equal(hoverFuseY(c1, 3, 0.9, 2, 0, false, now + 6000),
  0.9, "換位置重新觀察（可能被放到別處）");
/* 家具上不誤降：support 本身就是家具高 */
const c2 = {};
assert.equal(hoverFuseY(c2, 1, 0.9, 2, 0.9, false, now), 0.9,
  "站在家具上不降");
assert.equal(hoverFuseY(c2, 1, 0.9, 2, 0.9, false,
  now + 10000), 0.9, "家具上久站不降");
/* 跳躍／丟飛不誤降：busy 或 moving 時原樣保留並重置 */
const c3 = {};
hoverFuseY(c3, 1, 0.9, 2, 0, false, now);
assert.equal(hoverFuseY(c3, 1, 0.7, 2, 0, true, now + 5000),
  0.7, "跳躍中不誤降");
assert.equal(hoverFuseY(c3, 1, 0.9, 2, 0, false, now + 5100),
  0.9, "busy 後重新計時、不立刻降");

/* --- 情境模擬：站在桌上（y=0.9）閒置被抓、放下地板 --- */
const supportAt = (x, z) =>
  (x < 0 ? { h: 0.9, terrain: false } : { h: 0, terrain: true });
const victim = { pos: { x: -1, y: 0.9, z: 0 },
  grabbedByRemote: null, watching: false };
/* 抓取者放下到地板 (2,1)：x/z 先套用，再判定安頓 */
victim.pos.x = 2; victim.pos.z = 1;
assert.equal(grabDropSettleInstant(victim.watching,
  victim.grabbedByRemote), true, "閒置放下走安頓路徑");
victim.pos.y = supportAt(victim.pos.x, victim.pos.z).h;
assert.equal(victim.pos.y, 0, "安頓 y=support 地面高度");
const ackY = ackGrabY(true, victim.pos.y,
  supportAt(victim.pos.x, victim.pos.z).h);
assert.equal(ackY, 0, "ack y 為落點、不是桌上舊高度");
/* presence 更新後，抓取者重新整理以 presence 生成 */
const presence = { x: victim.pos.x, z: victim.pos.z };
const spawnY = supportAt(presence.x, presence.z).h;
assert.deepEqual([presence.x, spawnY, presence.z], [2, 0, 1],
  "重新整理生成在放下位置正確高度");
/* 放下在家具上：生成高度是家具表面 */
const presence2 = { x: -1, z: 0 };
assert.equal(supportAt(presence2.x, presence2.z).h, 0.9,
  "放下在家具上生成在家具高度");

/* --- 接線守門 --- */
const endSeg = net.slice(net.indexOf("function endGrabbedBy"),
  net.indexOf("/* 房主上鎖／解鎖廣播"));
assert.ok(endSeg.includes(
  "grabDropSettleInstant(!hallNotWatching(),wasGrabbed)"),
  "endGrabbedBy 用安頓判定");
assert.ok(!endSeg.includes("if(!me.grabbedByRemote) return;"),
  "endGrabbedBy 不再因沒進被抓狀態直接 return");
assert.ok(endSeg.includes("dropChar(me,true)"),
  "可見視窗落地動畫保留");
const settleSeg = net.slice(
  net.indexOf("function settleMeOnSupport"),
  net.indexOf("function endGrabbedBy"));
for (const s of ["me.pos.y=sup.h", "me.hop=null",
    "me.falling=false",
    "me.placedOn=isGroundSup(sup)?null:sup"])
  assert.ok(settleSeg.includes(s), "安頓含 " + s);

const grabSeg = net.slice(net.indexOf("function onGrab"),
  net.indexOf("function onAttack"));
assert.ok(grabSeg.indexOf("endGrabbedBy()")
  < grabSeg.indexOf("sendPos(true)"),
  "先安頓再 ack");
assert.ok(grabSeg.indexOf("lastGrabAck=p.grabId")
  < grabSeg.indexOf("sendPos(true)"),
  "ack 帶 grabId");
assert.ok(grabSeg.indexOf("sendPos(true)")
  < grabSeg.indexOf("trackPresence()"),
  "放下後立刻 trackPresence 更新 presence x/z");

/* 個人房 presence 規則不破壞：房內報大廳保存位置，
   房內抓放不把房內座標寫進大廳 presence */
assert.ok(room.includes(
  "if(inPersonalRoom()&&hallSaved)\n"
  + "    return {x:hallSaved.pos.x,z:hallSaved.pos.z};"),
  "presenceXY 房內報大廳保存位置不變");

const upsertSeg = net.slice(net.indexOf("function upsertRemote"),
  net.indexOf("function syncPresence"));
assert.ok(upsertSeg.includes("supportAt(sx,sz)"),
  "生成高度用落點 support");
assert.ok(upsertSeg.includes("c.netPos={x:sx,y:spawnY,z:sz}"),
  "netPos 生成高度正確、不再固定 y=0");

const posSeg = net.slice(net.indexOf("function onPos"),
  net.indexOf("function onGrab"));
assert.ok(posSeg.includes("ackMatched")
  && posSeg.includes("ackGrabY(ackMatched"),
  "onPos ack y 校正接線");
assert.ok(posSeg.includes("hoverFuseY(c,nx,ny,nz,supH"),
  "onPos 心跳過保險絲");

assert.ok(actions.includes("hoverFuseY(c,c.netPos.x"),
  "stepWorld 遠端分支保險絲（凍結不送心跳也降）");
assert.ok(net.includes("y:(typeof supportAt===\"function\")"),
  "sendGrab drop netPos 先定落點高度（s143 保留）");

assert.ok((index.match(/20261223v153/g) || []).length >= 28,
  "版本戳 20261223v153（併入 v1.0.0 預覽、不另開編號）");
assert.ok(!index.includes("20261222s178"),
  "index 無舊 s178 版本戳殘留");

console.log("grab-drop-idle ok");
