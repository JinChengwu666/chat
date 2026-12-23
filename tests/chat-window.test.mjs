/* s145 聊天呈現窗自動測試：只呈現最近 4 小時、逾時 prune、
   載入歷史只抓 4 小時內（上限 100 則）、不刪資料庫。
   執行：node tests/chat-window.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const chat = read("assets/app-chat.js");
const net = read("assets/app-net.js");
const index = read("index.html");

/* --- 純判定：抽真檔常數與函數 --- */
const m = chat.match(
  /const CHAT_WINDOW_MS[\s\S]*?function chatWindowCutoffISO\(now\)\{[\s\S]*?\n\}/);
assert.ok(m, "app-chat 4 小時窗純判定存在");
const ctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__w={CHAT_WINDOW_MS,CHAT_WINDOW_SKEW_MS,"
  + "chatMsgVisibleAt,chatWindowCutoffISO};", ctx);
const W = ctx.__w;
const H = 60 * 60 * 1000, NOW = 1_700_000_000_000;
assert.equal(W.CHAT_WINDOW_MS, 4 * H, "呈現窗 4 小時");
assert.ok(W.CHAT_WINDOW_SKEW_MS > 0
  && W.CHAT_WINDOW_SKEW_MS <= 5 * 60 * 1000, "時鐘容差小");
/* 邊界：4 小時內顯示、超過（含容差）不顯示 */
assert.equal(W.chatMsgVisibleAt(NOW, NOW), true, "剛送出顯示");
assert.equal(W.chatMsgVisibleAt(NOW - 4 * H + 1000, NOW), true);
assert.equal(W.chatMsgVisibleAt(NOW - 4 * H
  - W.CHAT_WINDOW_SKEW_MS, NOW), true, "容差邊界保留");
assert.equal(W.chatMsgVisibleAt(NOW - 4 * H
  - W.CHAT_WINDOW_SKEW_MS - 1, NOW), false, "逾 4 小時消失");
assert.equal(W.chatMsgVisibleAt(NOW - 24 * H, NOW), false);
/* 未來時間（後端時鐘較快）與無時間戳（剛送出未回填）保留 */
assert.equal(W.chatMsgVisibleAt(NOW + 60 * 1000, NOW), true);
assert.equal(W.chatMsgVisibleAt(null, NOW), true, "無 t 不 prune");
assert.equal(W.chatMsgVisibleAt(undefined, NOW), true);
assert.equal(W.chatMsgVisibleAt(NaN, NOW), true);
/* 查詢下限 ISO = 現在 - 4 小時 - 容差 */
assert.equal(Date.parse(W.chatWindowCutoffISO(NOW)),
  NOW - 4 * H - W.CHAT_WINDOW_SKEW_MS);

/* --- 接線：prune 每 60 秒＋切回分頁立刻檢查 --- */
assert.match(chat, /function pruneChatWindow\(now\)/);
assert.match(chat, /setInterval\(\(\)=>pruneChatWindow\(\),60000\)/,
  "每 60 秒 prune，不每秒重繪");
assert.match(chat,
  /visibilitychange",\(\)=>\{\s*if\(!document\.hidden\) pruneChatWindow\(\);/,
  "切回分頁 prune");
assert.match(chat, /div\._chatT=isFinite\(m\.t\)\?m\.t:null/,
  "DOM 節點帶訊息時間供 prune");
assert.match(chat,
  /messages=messages\.filter\(m=>chatMsgVisibleAt\(m&&m\.t,now\)\)/,
  "prune 同步清 messages 陣列");
/* 重載快照存／還原都套 4 小時窗，不復活舊訊息 */
assert.match(chat,
  /msgs:\(roomChatKey\?\(hallMessages\|\|\[\]\):messages\)\s*\.filter\(m=>chatMsgVisibleAt\(m\.t,Date\.now\(\)\)\)/,
  "快照只存 4 小時內");
assert.match(chat,
  /\.filter\(m=>chatMsgVisibleAt\(m&&m\.t,Date\.now\(\)\)\)\s*\.slice\(-100\)/,
  "快照還原只留 4 小時內");

/* --- 載入歷史：只抓 4 小時內、仍上限 100 則 --- */
assert.match(net,
  /\.gte\("created_at",chatWindowCutoffISO\(Date\.now\(\)\)\)\s*\.order\("created_at",\{ascending:false\}\)\.limit\(100\)/,
  "loadHistory gte 4 小時＋limit 100");
assert.match(net, /pruneChatWindow\(\); \/\* 重連補載前/,
  "重連補載先 prune");
/* 即時／歷史列逾窗不畫；無 created_at 保留 */
assert.match(net,
  /if\(r\.created_at\s*&&!chatMsgVisibleAt\(new Date\(r\.created_at\)\.getTime\(\),\s*Date\.now\(\)\)\) return null;/,
  "renderRow 逾窗不呈現");
/* 只改呈現：沒有刪 messages 資料表的程式 */
assert.doesNotMatch(net + chat,
  /from\("messages"\)\s*\.delete/, "不刪資料庫訊息");

/* --- 版本戳 s152、無 s145 殘留 --- */
assert.match(index, /20261223v141/);
assert.doesNotMatch(index, /20261220s145/);
assert.match(read("assets/app-tree.js"), /20261221s154/);

console.log("chat-window: all passed");
