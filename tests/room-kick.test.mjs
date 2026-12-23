/* s150 上鎖留人＋房主請離＋全站鎖右鍵自動測試。
   執行：node tests/room-kick.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const room = read("assets/app-room.js");
const net = read("assets/app-net.js");
const ui = read("assets/app-ui.js");
const chat = read("assets/app-chat.js");
const actions = read("assets/app-actions.js");
const panels = read("assets/app-panels.js");
const index = read("index.html");

/* --- 純判定：請離對象／留房決定（app-room s150 pure） --- */
const pure = room.match(
  /\/\* s150 pure:start[\s\S]*?\/\* s150 pure:end \*\//);
assert.ok(pure, "app-room s150 pure 區塊存在");
const ctx = vm.createContext({ console });
vm.runInContext(pure[0]
  + "\n;globalThis.__rk={roomKickTargetOk,roomAccessDecision};",
  ctx);
const K = ctx.__rk;
const guest = { inOwnRoom: true, remote: true, isMe: false,
  isNpc: false, uid: "u1", inMyRoom: true };
assert.equal(K.roomKickTargetOk(guest), true, "房主可請離同房訪客");
assert.equal(K.roomKickTargetOk({ ...guest, isMe: true }), false,
  "不能請離自己");
assert.equal(K.roomKickTargetOk({ ...guest, isNpc: true }), false,
  "不能請離 NPC");
assert.equal(K.roomKickTargetOk({ ...guest, inOwnRoom: false }),
  false, "不在自己房間不能請離");
assert.equal(K.roomKickTargetOk({ ...guest, inMyRoom: false }),
  false, "不在房裡的人不能請離");
assert.equal(K.roomKickTargetOk({ ...guest, remote: false }), false);
assert.equal(K.roomKickTargetOk({ ...guest, uid: null }), false);
assert.equal(K.roomKickTargetOk(null), false);

/* 後端 allowed 有答案就照後端 */
assert.equal(K.roomAccessDecision(
  { allowed: true, access: "admitted", locked: true }),
  "stay", "admitted 訪客上鎖後留下");
assert.equal(K.roomAccessDecision(
  { allowed: true, access: "open", locked: false }), "stay");
assert.equal(K.roomAccessDecision(
  { allowed: false, access: "kicked", locked: true }),
  "leave-kicked", "被請離者回大廳");
assert.equal(K.roomAccessDecision(
  { allowed: false, access: "kicked", locked: false }),
  "leave-kicked", "未上鎖被請離也先擋下，解鎖後可再進");
assert.equal(K.roomAccessDecision(
  { allowed: false, access: "locked", locked: true,
    wasInside: true }),
  "leave-locked", "不在名單上的人上鎖後進不來");
/* 舊後端沒 allowed：上鎖前已在房內留下，新訪客擋下 */
assert.equal(K.roomAccessDecision(
  { locked: true, wasInside: true }), "stay",
  "舊後端上鎖不趕房內訪客");
assert.equal(K.roomAccessDecision(
  { locked: true, wasInside: false }), "leave-locked",
  "舊後端上鎖擋新訪客");
assert.equal(K.roomAccessDecision(
  { locked: false, wasInside: false }), "stay");

/* --- 上鎖留人前端接線 --- */
assert.ok(room.includes("房內的訪客可以繼續留下來"),
  "房主上鎖提示房內訪客留下");
assert.ok(!room.includes("房內的訪客已請回大廳"),
  "不再有上鎖全請回大廳文案");
assert.ok(room.includes("visitorUidsInMyRoom()"),
  "上鎖送出在房訪客清單登記 admitted");
assert.ok(room.includes(
  '{p_locked:target,p_guest_uids:guestUids}'),
  "上鎖 RPC 帶訪客清單");
assert.ok(room.includes(
  'return rpc("set_my_room_locked",{p_locked:target},true)'),
  "舊後端退回舊簽名，鎖照常存");
assert.ok(room.includes("onVisitRoomLockTransition"),
  "訪客收到上鎖留下提示");
assert.ok(room.includes("你可以繼續留在房間"),
  "訪客上鎖提示可以留下來");
assert.ok(!net.includes("leaveLockedVisitRoom(c.name)"),
  "presence／廣播上鎖不再趕訪客回大廳");
assert.ok(net.includes("noteRoomLockTransition(c.roomLocked)"),
  "presence 上鎖轉換走留人路徑");
assert.ok(net.includes("pinCurrentRoomChannel"),
  "舊後端上鎖釘住原頻道不中斷同步");
assert.ok(net.includes("effectiveRoomEpoch"),
  "頻道 epoch 考量釘住狀態");
assert.ok(net.includes("noteSecureVersion2"),
  "新後端解除釘住換新頻道");
assert.ok(!net.includes("排隊事件改走舊共用"),
  "資安未啟用房內事件不改走共用頻道外流");
assert.ok(net.includes("暫停同步，不會外流"),
  "未啟用提示房內同步暫停");
assert.ok(chat.includes("enterVisitRoom(c.uid,c.name)"),
  "參觀鈕交給 enterVisitRoom 核對 admitted");
assert.ok(room.includes("opts.accessAllowed"),
  "admitted 訪客刷新放行留在原房間");
assert.ok(room.includes("房間已鎖定，暫時不能參觀"),
  "新訪客點參觀顯示已鎖定進不來");

/* --- 請離前端接線 --- */
assert.ok(index.includes('id="kickGuestBtn"'), "請離按鈕存在");
assert.ok(index.includes('data-pact="kick-guest"'));
assert.ok(index.includes("<span>請離</span>"), "按鈕文字定版請離");
assert.ok(ui.includes("canKickGuest(c)"),
  "只有房主對同房訪客顯示請離");
assert.ok(ui.includes('act==="kick-guest"'), "請離點擊接線");
assert.ok(room.includes('rpc("kick_room_guest"'),
  "請離先走後端 RPC，不是前端假踢");
assert.ok(room.includes("p_guest_uids:remaining"),
  "留下的人清單一起登記 admitted");
assert.ok(room.includes("sendRoomKick(c.uid,epoch)"),
  "後端成功才廣播通知被請離者");
assert.ok(room.includes("後端尚未啟用 backend-canonical.sql 整理段"),
  "SQL 未跑明講降級，不假裝安全請離");
assert.ok(net.includes('event:"roomkick"'),
  "roomkick 廣播註冊在大廳頻道");
assert.ok(net.includes('leaveVisitRoom("kicked",c.name)'),
  "被請離者回大廳");
assert.ok(room.includes("請你先回大廳休息"),
  "被請離者看到房主請離提示");
assert.ok(net.includes("syncRoomChannel();\n  }\n  function onPos"),
  "其他人留在房間換新頻道繼續同步");
assert.ok(room.includes('rpc("leave_room_visit"'),
  "主動離開移除 admitted，上鎖後不能走回來");

/* --- 全站鎖右鍵，自訂右鍵照常 --- */
assert.ok(ui.includes('onDocument("contextmenu",e=>{\n'
  + "  e.preventDefault();\n});"),
  "全站 contextmenu preventDefault（浮動文件同步掛）");
assert.ok(!ui.includes('onDocument("contextmenu",e=>{\n'
  + "  e.preventDefault(); e.stopPropagation();"),
  "不 stopPropagation，自訂右鍵先跑完");
assert.ok(actions.includes('sceneEl.addEventListener("contextmenu"'),
  "場景右鍵處理器保留");
assert.ok(actions.includes("openPersonPop(c,e.clientX,e.clientY)"),
  "右鍵人物開自訂選單（跟隨／請離）");
assert.ok(actions.includes("openTreePop(e.clientX,e.clientY)"),
  "右鍵盆栽查看資訊保留（s167 澆水改左鍵）");
assert.ok(actions.includes("openGuestbook()"),
  "右鍵留言簿保留");
assert.ok(ui.includes('$("#npcInteractLabel")'),
  "NPC 右鍵抓獲／賭博選單保留");
assert.ok(panels.includes(
  '$("#backpackOverlay").addEventListener("contextmenu"'),
  "背包道具右鍵保留");
assert.ok(panels.includes("openItemPop(slot.dataset.bpUse,x,y)"),
  "道具右鍵開暗底面板保留");

/* --- SQL：名單授權＋請離換鑰匙 --- */
const sql = read("assets/backend-canonical.sql");
for (const frag of [
  "create table if not exists public.room_guests",
  "state in ('admitted', 'kicked')",
  "kick_room_guest",
  "leave_room_visit",
  "room_seed_guests",
  "g.state = 'kicked'",
  "g.state = 'admitted'",
  "delete from public.room_guests\n     where owner_letter = v_letter and state = 'kicked'",
  "set room_epoch = room_epoch + 1",
  "'version', 2",
  "'allowed', v_access in ('owner', 'admitted', 'open')",
  "drop function if exists public.set_my_room_locked(boolean)",
  "p_guest_uids uuid[] default null",
  "revoke all on table public.room_guests from anon, authenticated",
]) assert.ok(sql.includes(frag), "room-kick.sql 含 " + frag);
/* 請離只能請離自己房間的人：身分只認 auth.uid() */
assert.ok(sql.includes(
  "where auth_uid = auth.uid() and approved\n   for update"),
  "房主身分只認通行證");
assert.ok(sql.includes("v_guest = v_letter"),
  "後端擋請離自己");
/* 同步檔不回退 */
for (const f of ["assets/backend-canonical.sql"]) {
  const t = read(f);
  assert.ok(t.includes("kick_room_guest"), f + " 同步請離");
  assert.ok(t.includes("room_guests"), f + " 同步名單表");
  assert.ok(t.includes("p_guest_uids uuid[] default null"),
    f + " 同步上鎖新簽名");
}
const gb = read("assets/backend-canonical.sql");
assert.ok(gb.includes("v_state is distinct from 'admitted'"),
  "留言簿 admitted 訪客上鎖房內可讀寫");
assert.ok(gb.includes("create table if not exists public.room_guests"),
  "留言簿 SQL 自建名單表，不依賴執行順序");

/* --- 版本戳 --- */
assert.ok(index.includes("20261223v113"), "版本戳 s169");
assert.ok(!index.includes("20261220s149"), "無 s149 殘留");
assert.ok(read("assets/app-tree.js").includes("20261221s154"));

console.log("room-kick: all passed");
