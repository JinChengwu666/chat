/* s141 私有房頻道自動測試：事件路由、接收守門、topic
   格式、SQL 授權政策與 epoch 同步。
   執行：node tests/room-channel.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");

/* --- 純判定：從 app-net.js 抽 s141 pure 區塊 --- */
const net = read("assets/app-net.js");
const pure = net.match(
  /\/\* s141 pure:start[\s\S]*?\/\* s141 pure:end \*\//);
assert.ok(pure, "app-net s141 pure 區塊存在");
const ctx = vm.createContext({ console });
vm.runInContext(pure[0]
  + "\n;globalThis.__rc={roomChannelTopic,roomEventRoute,"
  + "roomEventAccept};", ctx);
const R = ctx.__rc;
const UID = "123e4567-e89b-12d3-a456-426614174000";
const ROOM = "room:" + UID;

/* topic：room:<uid>:<epoch>，epoch 無效回 null */
assert.equal(R.roomChannelTopic(UID, 0), ROOM + ":0");
assert.equal(R.roomChannelTopic(UID, 3), ROOM + ":3");
assert.equal(R.roomChannelTopic(UID, 2.9), ROOM + ":2");
assert.equal(R.roomChannelTopic(UID, undefined), null);
assert.equal(R.roomChannelTopic(UID, -1), null);
assert.equal(R.roomChannelTopic(null, 0), null);
/* 上鎖 epoch+1 後 topic 必換（舊訂閱失效的關鍵） */
assert.notEqual(R.roomChannelTopic(UID, 1),
  R.roomChannelTopic(UID, 2));

/* 路由：大廳事件走大廳，房內事件資安啟用走房頻道 */
for (const ev of ["pos","bubble","sticker","expr","emoji",
    "wave","jump","gesture","attack","grab","npc",
    "npc-action","tree"]) {
  assert.equal(R.roomEventRoute(ev, "hall", true), "lobby", ev);
  assert.equal(R.roomEventRoute(ev, ROOM, true), "room", ev);
  /* SQL 未跑／探測中：排隊暫停同步，絕不走共用頻道外流 */
  assert.equal(R.roomEventRoute(ev, ROOM, false), "queue", ev);
  assert.equal(R.roomEventRoute(ev, ROOM, null), "queue", ev);
}
/* 全域通知永遠走大廳（請離、上鎖留人、單一登入踢人） */
assert.equal(R.roomEventRoute("kick", ROOM, true), "lobby");
assert.equal(R.roomEventRoute("roomlock", ROOM, true), "lobby");
assert.equal(R.roomEventRoute("roomkick", ROOM, true), "lobby");
assert.equal(R.roomEventRoute("pos", null, true), "lobby");

/* 接收守門：看我目前場景，資安啟用時房內只認房頻道 */
assert.equal(R.roomEventAccept("room", ROOM, true, ROOM), true);
assert.equal(R.roomEventAccept("lobby", ROOM, true, ROOM), false,
  "舊版／改版客戶端從共用頻道塞房內事件要丟棄");
assert.equal(R.roomEventAccept("lobby", null, true, ROOM), false,
  "不帶 room＋偽造 presence 的 lobby 注入上鎖房要丟棄");
assert.equal(R.roomEventAccept("room", "room:other", true, ROOM),
  false, "別間房的事件不收");
assert.equal(R.roomEventAccept("lobby", "hall", true, "hall"), true);
assert.equal(R.roomEventAccept("lobby", null, true, "hall"), true,
  "大廳舊版無 room 攻擊相容");
assert.equal(R.roomEventAccept("lobby", ROOM, true, "hall"), false);
assert.equal(R.roomEventAccept("room", "hall", true, "hall"), false);
/* 未啟用／探測中：共用頻道塞進來的房內事件一律丟棄，
   個人房只認私有房頻道（s150 安全收緊） */
assert.equal(R.roomEventAccept("lobby", ROOM, false, ROOM), false);
assert.equal(R.roomEventAccept("lobby", ROOM, null, ROOM), false);
assert.equal(R.roomEventAccept("room", ROOM, false, ROOM), true);
assert.equal(R.roomEventAccept("lobby", "hall", false, "hall"), true);

/* --- 前端接線斷言 --- */
assert.ok(net.includes('client.channel(topic,{config:{private:true'),
  "房頻道 private:true");
assert.ok(net.includes('registerBroadcastHandlers(ch,"room")'));
assert.ok(net.includes('registerBroadcastHandlers(ch,"lobby")'));
assert.ok(net.includes("room_channel_security_ready"),
  "SQL 未跑探測");
assert.ok(net.includes("個人房資安頻道尚未啟用"),
  "未啟用明確提示");
assert.ok(net.includes("secure===null"),
  "probe 不確定不 flush lobby");
assert.ok(!net.includes("探測 inconclusive"),
  "inconclusive 不外流舊註解已移除");
assert.ok(net.includes("roomEpoch:"), "presence 帶 epoch");
assert.ok(!net.includes('channel("room:'),
  "topic 不寫死，經 roomChannelTopic 組裝");
const room = read("assets/app-room.js");
assert.ok(room.includes("knownRoomEpochs"));
assert.ok(room.includes("Net.syncRoomChannel()"),
  "切場景／上鎖同步房頻道");
const index = read("index.html");
assert.ok(index.includes("20261222s178"), "版本戳 s152");
assert.ok(!index.includes("20261220s145"), "無 s145 殘留");

/* --- s142 離開參觀鈕＋二選一選單 --- */
assert.ok(index.includes('id="myRoomBtn"'), "離開參觀鈕存在");
assert.ok(index.includes('<span class="tl">離開</span>'),
  "按鈕文字定版「離開」");
assert.ok(index.includes('id="visitLeavePop"'), "離開選單存在");
assert.ok(index.includes('class="pop" id="visitLeavePop"'),
  "選單走既有 .pop（點外面／Esc 關閉）");
assert.ok(index.includes('data-leave="my-room">🏠 回我的房間'),
  "選項一：回我的房間");
assert.ok(index.includes('data-leave="hall">🛋️ 回大廳'),
  "選項二：回大廳");
assert.ok(index.includes('aria-haspopup="menu"')
  && index.includes('aria-controls="visitLeavePop"'),
  "按鈕宣告選單關係");
assert.ok(room.includes("function syncMyRoomBtn()"));
assert.ok(room.includes("b.hidden=!isVisitingRoom()"),
  "只在參觀他人房顯示，自己房／大廳不顯示");
assert.ok(room.includes("syncMyRoomBtn();"),
  "syncRoomChrome 同步顯示狀態");
assert.ok(room.includes("if(!isVisitingRoom()) closeVisitLeavePop();"),
  "不在參觀時選單一併關閉");
assert.ok(room.includes('$("#myRoomBtn").onclick'));
assert.ok(room.includes("if(!isVisitingRoom()) return;"),
  "非參觀狀態點擊不動作");
assert.ok(room.includes('placePop(pop,r.left+r.width/2,r.top)'),
  "選單開在按鈕上方");
assert.ok(room.includes('e.stopPropagation()'),
  "按鈕 pointerdown 擋冒泡，再點一次可收起選單");
assert.ok(room.includes('$$("#visitLeavePop [data-leave]")'),
  "選項點擊接線");
assert.ok(/dest==="my-room"\) enterPersonalRoom\(\)/.test(room),
  "回我的房間走既有 enterPersonalRoom 場景切換");
assert.ok(/dest==="hall"\) exitPersonalRoom\(\)/.test(room),
  "回大廳走既有 exitPersonalRoom 場景切換");
const ui = read("assets/app-ui.js");
assert.ok(ui.includes('lb.setAttribute("aria-expanded","false")'),
  "hidePops（點外面／Esc）同步收起展開狀態");
const roomCss = read("assets/app-room.css");
assert.ok(roomCss.includes("#visitLeavePop .pbtn"),
  "選單選項樣式比照右鍵選單");
/* enterPersonalRoom 不擋參觀狀態（只擋已在自己房／未進大廳），
   finishSceneSwitch 同步房頻道＋presence，切換退舊房進自己房 */
assert.ok(room.includes("if(inOwnRoom()||!inHall()) return false;"));
assert.ok(room.includes("Net.syncRoomChannel();"));
assert.ok(room.includes("Net.trackPresence();"));

/* --- SQL 授權政策斷言 --- */
const sql = read("assets/backend-canonical.sql");
for (const frag of [
  "can_join_room_channel",
  "room_channel_security_ready",
  "room_epoch",
  "owner.auth_uid = auth.uid()",
  "g.state = 'kicked'",
  "g.state = 'admitted'",
  "not owner.room_locked",
  "kick_room_guest",
  "'version', 2",
  "owner.room_epoch = split_part(p_topic, ':', 3)::bigint",
  "me.auth_uid = auth.uid() and me.approved",
  '"approved members can receive room"',
  '"approved members can send room"',
  "on realtime.messages for select to authenticated",
  "on realtime.messages for insert to authenticated",
  "realtime.messages.extension = 'broadcast'",
  "case when p_locked and not room_locked then 1 else 0 end",
]) assert.ok(sql.includes(frag), "SQL 含 " + frag);
/* 房頻道政策不放 presence（在線名單維持大廳一份） */
const roomPolicies = sql.match(
  /create policy "approved members can (?:receive|send) room"[\s\S]*?\);/g);
assert.equal(roomPolicies.length, 2);
for (const pol of roomPolicies)
  assert.ok(!pol.includes("'presence'"), "房政策不放 presence");
/* topic 格式檢查擋亂塞 topic */
assert.ok(sql.includes(
  "'^room:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}:[0-9]{1,18}$'"));
assert.ok(sql.includes("select case"),
  "cast 前 CASE 驗格式，lobby topic 不 throw");
/* room-lock.sql 同步 epoch，重跑不回退 */
const lock = read("assets/backend-canonical.sql");
assert.ok(lock.includes("room_epoch"));
assert.ok(lock.includes(
  "case when p_locked and not room_locked then 1 else 0 end"));

console.log("room-channel: all passed");
