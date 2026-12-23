/* s146 房內對話自動測試：進房空白、離房清空、同房收到、
   不同房／大廳不收到、不寫資料庫、大廳紀錄不被污染。
   執行：node tests/room-chat.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const chat = read("assets/app-chat.js");
const net = read("assets/app-net.js");
const room = read("assets/app-room.js");
const css = read("assets/app-room.css");
const index = read("index.html");

/* --- 純判定：只認同一個房間 --- */
const m = chat.match(
  /\/\* s146 pure:start[\s\S]*?\/\* s146 pure:end \*\//);
assert.ok(m, "roomChatAccept 純判定存在");
const ctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__r={roomChatAccept};", ctx);
const A = ctx.__r.roomChatAccept;
assert.equal(A("room:u1", "room:u1"), true, "同房收到");
assert.equal(A("room:u1", "room:u2"), false, "不同房不收到");
assert.equal(A("hall", "room:u1"), false, "大廳不收到房內");
assert.equal(A("room:u1", "hall"), false, "房內不收大廳標記");
assert.equal(A(null, "room:u1"), false);
assert.equal(A("room:u1", null), false);
assert.equal(A("room:u1", undefined), false);

/* --- 進房空白、離房清空、回大廳恢復 --- */
assert.match(chat, /if\(!roomChatKey\) hallMessages=messages;\s*roomChatKey=key; messages=\[\]; \/\* 進房空白 \*\//,
  "進房暫存大廳、房內空白");
assert.match(chat, /roomChatKey=null;\s*messages=\(hallMessages\|\|\[\]\)/,
  "離房恢復大廳紀錄");
assert.match(chat, /hallMessages=null; \/\* 房內紀錄離房清空 \*\//);
assert.match(room, /if\(typeof syncChatScene==="function"\) syncChatScene\(\);/,
  "場景切換同步聊天（進房／參觀／回大廳／請回／重置）");
/* 大廳訊息在房內進暫存不畫面板 */
assert.match(chat, /if\(roomChatKey\)\{\s*hallMessages=hallMessages\|\|\[\];/,
  "addMsg 在房內進大廳暫存");
assert.match(net, /if\(typeof roomChatKey!=="undefined"&&roomChatKey\)\{\s*hallMessages=hallMessages\|\|\[\];/,
  "renderRow 在房內進大廳暫存");
/* 快照只存大廳紀錄，房內談話不進重載快照 */
assert.match(chat,
  /msgs:\(roomChatKey\?\(hallMessages\|\|\[\]\):messages\)/,
  "快照不存房內訊息");

/* --- 送出：房內走 broadcast、不寫 DB；大廳照舊寫 DB --- */
assert.match(chat, /if\(roomChatKey\)\{\s*addRoomMsg\("me",me\.name,text/,
  "房內文字進房內面板");
assert.match(chat, /Net\.sendRoomChat\(\{msg_id:mid,text\}\)/);
assert.match(chat, /Net\.sendRoomChat\(\{msg_id:mid,sticker:def\.id,/,
  "房內貼圖走房內對話");
assert.match(net, /sendRoomChat:payload=>\{ if\(payload\)\s*send\("roomchat"/);
assert.match(net, /roomchat:1\}/, "roomchat 是房內私有事件（獨處不外流）");
/* sendChat／sendSticker 房內分支在 insertMsg 之前 return */
const sendChatBody = chat.slice(chat.indexOf("function sendChat"),
  chat.indexOf('$("#composer")'));
assert.ok(sendChatBody.indexOf("sendRoomChat")
  < sendChatBody.indexOf("insertMsg")
  && /sendRoomChat[\s\S]*?return true;/.test(sendChatBody),
  "房內送出不寫資料庫");
const sendStickerBody = chat.slice(
  chat.indexOf("function sendSticker"),
  chat.indexOf("function setStickerOpen"));
assert.ok(sendStickerBody.indexOf("sendRoomChat")
  < sendStickerBody.indexOf("insertMsg"),
  "房內貼圖不寫資料庫");

/* --- 接收：同房守門＋去重＋不寫 DB --- */
assert.match(net, /event:"roomchat"/, "roomchat 接收註冊");
assert.match(net,
  /if\(!p\|\|!roomChatAccept\(presenceRoomValue\(\),p\.room\)\) return;/,
  "接收只認同房");
assert.match(net, /const c=senderSameScene\(p\); if\(!c\) return;/,
  "寄件者須同場景");
assert.match(net, /seenRoomMsgIds\.has\(p\.msg_id\)/, "去重");
assert.doesNotMatch(net.slice(net.indexOf("function onRoomChat"),
  net.indexOf("function onKick")), /insertMsg|from\("messages"\)/,
  "接收不寫資料庫");

/* --- 面板房內顯示、標題可辨識 --- */
assert.doesNotMatch(css,
  /personal-room #chat[,\s][^}]*display:none/,
  "房內不隱藏聊天面板");
assert.doesNotMatch(css,
  /personal-room #composer\{display:none/,
  "房內不隱藏輸入列");
assert.match(chat, /t\.textContent="房內對話\("\+n\+"\)"/,
  "房內標題");
assert.match(chat, /在房內說點什麼…只給同房的人看/,
  "房內輸入提示");

/* --- s149 房內對話提醒固定列（不捲走） --- */
assert.ok(chat.includes(
  '"提醒：出房間則無法留存對話紀錄，也看不到進房前對話紀錄。"'),
  "提醒文字精確");
/* 固定列在 index：標題下方、#msgs 捲動區上方、預設隱藏 */
const noticeAt=index.indexOf('id="roomChatNotice"');
assert.ok(noticeAt>index.indexOf('id="chatTitle"')
  && noticeAt<index.indexOf('id="msgs"'),
  "提醒固定在標題下方、捲動區上方");
assert.match(index, /<div id="roomChatNotice" hidden><\/div>/,
  "大廳預設隱藏");
const rerenderBody = chat.slice(chat.indexOf("function rerenderChat"),
  chat.indexOf("function syncChatScene"));
assert.ok(rerenderBody.includes("syncRoomChatNotice();")
  && !rerenderBody.includes("renderRoomChatNotice"),
  "提醒不再畫進訊息列表、不會被捲走");
const noticeBody = chat.slice(
  chat.indexOf("function syncRoomChatNotice"),
  chat.indexOf("function rerenderChat"));
assert.match(noticeBody, /el\.hidden=!roomChatKey/,
  "只在房內顯示、回大廳隱藏");
assert.match(noticeBody, /el\.textContent=ROOM_CHAT_NOTICE/,
  "提醒文字填入固定列");
assert.doesNotMatch(noticeBody,
  /messages\.push|bumpUnread|insertMsg|sendRoomChat|saveChatSnapshot|msgsEl\.appendChild/,
  "提醒不進紀錄、不計未讀、不寫 DB、不廣播、不進捲動區");
const chatCss=read("assets/app-chat.css");
assert.match(chatCss, /#roomChatNotice\{flex:none/,
  "固定列 flex:none 不捲走不遮訊息");
assert.match(chatCss, /#roomChatNotice\[hidden\]\{display:none\}/,
  "隱藏時不佔位、版面不跳");

/* --- 版本戳 s152、無 s149 殘留 --- */
assert.match(index, /20261223v130/);
assert.doesNotMatch(index, /20261220s149/);
assert.match(read("assets/app-tree.js"), /20261221s154/);

console.log("room-chat: all passed");
