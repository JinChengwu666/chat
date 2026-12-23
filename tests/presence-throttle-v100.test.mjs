/* v1.0.0 預覽（2026-12-23 夜裡，未發布）：連點換造型
   presence 節流＋登入口文字／角落版本小字。
   節流規格（使用者 2026-12-22 授權）：第一次立即送、
   400ms 內合併、停下送最後一次；進出房／上鎖即時
   不變（仍走 trackPresence 立即送）。
   執行：node tests/presence-throttle-v100.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const net = read("assets/app-net.js");
const panels = read("assets/app-panels.js");
const index = read("index.html");
const authCss = read("assets/app-auth.css");

/* --- 接線：只有 equipSlime 走節流版 --- */
const equip = panels.slice(panels.indexOf("function equipSlime"),
  panels.indexOf("function buildStylePanel"));
assert.ok(equip.includes("Net.trackPresenceThrottled()"),
  "equipSlime 走節流版 presence");
assert.ok(net.includes("trackPresenceThrottled,"),
  "Net 匯出 trackPresenceThrottled");
for (const f of ["assets/app-room.js", "assets/app-auth.js",
    "assets/app-chat.js"]) {
  const src = read(f);
  assert.ok(!src.includes("trackPresenceThrottled"),
    f + " 即時事件不走節流（進出房／上鎖／登入／狀態不變）");
  assert.ok(src.includes("trackPresence()"),
    f + " 仍立即送 presence");
}

/* --- 行為：抽出 app-net.js 節流段實跑計時 --- */
const seg = net.slice(net.indexOf("let presenceThrottleTimer"),
  net.indexOf("/* ---------- presence: real people"));
assert.ok(seg.includes("400-"), "節流窗口 400ms");
let look = "A";
const sent = [];
const channel = { track: async p => { sent.push(p.look); } };
const subscribed = true;
const presencePayload = () => ({ look });
const { trackPresence, trackPresenceThrottled } = new Function(
  "channel", "subscribed", "presencePayload",
  seg + "\nreturn {trackPresence, trackPresenceThrottled};"
)(channel, subscribed, presencePayload);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 第一次立即送 */
trackPresenceThrottled();
assert.deepEqual(sent, ["A"], "第一次換造型立即送");
/* 400ms 內連點合併、不逐次送 */
look = "B"; trackPresenceThrottled();
await sleep(60);
look = "C"; trackPresenceThrottled();
look = "D"; trackPresenceThrottled();
assert.deepEqual(sent, ["A"], "400ms 內連點合併、尚未補送");
/* 停下後窗口尾端補送最後一次 */
await sleep(500);
assert.deepEqual(sent, ["A", "D"], "停下補送最後造型 D");
/* 窗口過後下一次又是立即送 */
await sleep(450);
look = "E"; trackPresenceThrottled();
assert.deepEqual(sent, ["A", "D", "E"], "新一輪第一次立即送");
/* 即時事件（進出房／上鎖）立即送並取消待補送 */
look = "F"; trackPresenceThrottled(); /* 窗口內、待補送 */
await trackPresence(); /* 即時事件：payload 已含 F */
assert.deepEqual(sent, ["A", "D", "E", "F"],
  "即時事件立即送最新造型");
await sleep(500);
assert.deepEqual(sent, ["A", "D", "E", "F"],
  "待補送已取消、不重複送");
/* 即時事件後下一次換造型立即送（窗口已重置） */
look = "G"; trackPresenceThrottled();
assert.deepEqual(sent, ["A", "D", "E", "F", "G"],
  "即時事件後換造型立即送");

/* --- v1.0.0 登入口 --- */
assert.ok(index.includes(
  "第一次登入，將會載入所需資料，請耐心等待。"),
  "登入口說明文字改定版");
assert.ok(!index.includes("一間溫馨的小客廳"),
  "舊登入口說明已移除");
assert.ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.4.3</div>'),
  "登入口角落 v1.2.0 小字");
assert.ok(authCss.includes(".entry-version{position:absolute")
  && authCss.includes("pointer-events:none"),
  "角落小字絕對定位且不擋登入操作");
assert.ok((index.match(/20261223v143/g) || []).length >= 28,
  "版本戳 20261223v143（三段式 v1.2.0）");
assert.ok(!index.includes("20261222s178"),
  "index 無舊 s178 版本戳殘留");

console.log("presence-throttle-v100 ok");
