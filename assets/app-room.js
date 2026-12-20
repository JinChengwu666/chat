/* 聊聊基地 — app-room.js（單人房＋參觀，載入順序見 index.html，勿調換）
   大廳工具列「個人房」→ 切到自己的單人房：單人房 3D 場景（Three.js 建模，家具固定）＋隱形碰撞資料，
   與大廳同一套走動／碰撞／尋路／人物圖層。
   參觀：在線名單點別人的「參觀」→ 進他的個人房走動，
   所有人的單人房都是同一張場景圖。
   presence 只廣播兩種粗狀態："hall"（大廳）／"room"
   （個人房，自己房與參觀別人房一樣），不帶房主識別、
   上鎖狀態與 epoch，房外的人（改版客戶端也一樣）
   分不出誰在自己房、誰去參觀、去誰的房間；
   房內成員彼此由私有房頻道 presence／位置事件辨認
   （c.inMyScene）。s150 上鎖留人＋請離；s155 好友
   已拿掉，房主離線不能新進他的房間留言、上鎖不能
   新進，進房經後端 enter_room_visit 核對（s157
   先切畫面、核對背景化，被拒回大廳，房頻道與
   留言簿仍由後端授權把關），見 enterVisitRoom。房內成員判定只靠房頻道 presence
   ＋watchdog 對帳（app-net），不靠大廳 presence、
   好友輪詢或位置事件多層過濾。進個人房
   不中斷聊天連線與通知。所在房間存同分頁 sessionStorage，
   重新整理留在原房間。 */
"use strict";

/* ================= 房間狀態（owner 單位、可序列化） ================= */
function createPersonalRoomState(ownerUid){
  return {
    version:2,
    ownerUid:ownerUid||null,
    layout:"three-3d-v1",
    spawn:{x:2.4,z:2.4},
    items:[],
  };
}
let myRoomState=createPersonalRoomState(null);
function serializePersonalRoomState(){
  return JSON.parse(JSON.stringify(myRoomState));
}

/* 場景組：大廳／單人房各一份固定的碰撞面／實體清單，
   切換時把 SURFACES／SOLIDS 的內容整組換掉（陣列本身是
   const，只換內容），3D 模型由 drawScene 依所在房間切換。 */
function buildSceneSet(items,dims){
  return {surfaces:items.flatMap(itemSurfaces),
    solids:items.flatMap(itemSolids),dims};
}
/* 像素風大廳／單人房：碰撞／支撐面與 app-pixel.js 的
   家具資料同一份，畫面與走動永遠一致。 */
const HALL_SCENE=buildSceneSet(HALL_ITEMS,HALL_ROOM);
const ROOM_SCENE=buildSceneSet(ROOM_ITEMS,PERSONAL_ROOM);
let roomScene=ROOM_SCENE;
function applySceneSet(set){
  ROOM=set.dims;
  SURFACES.length=0; SURFACES.push(...set.surfaces);
  SOLIDS.length=0; SOLIDS.push(...set.solids);
  if(sceneOK) drawScene(); /* 切換 3D 模型顯示 */
}

/* ================= 模式與 presence 通用值 ================= */
let roomMode="hall"; /* "hall" | "room"（自己房）| "visit"（參觀別人房） */
let hallSaved=null;  /* 進房前的大廳位置／視角／聊天開合 */
let roomSaved=null;  /* 自己房內位置／視角（同一次登入內記住） */
/* ---------- 每場景各自記住縮放與平移 ----------
   大廳／自己房／參觀房各一份視角（zoom／pan／manual），
   切換時先存離開的那份、再套進去的那份，互不影響；
   沒存過的場景套預設 fit（zoom=1、pan=0，上下緣貼邊）。
   同分頁 sessionStorage 保存，重新整理後三份都還在；
   關分頁就清。 */
const SCENE_VIEWS_KEY="lobby_scene_views_v1";
let sceneViews={hall:null,room:null,visit:null};
function validSceneView(v){
  return !!(v&&isFinite(v.zoom)&&isFinite(v.panX)
    &&isFinite(v.panY));
}
try{
  const savedViews=JSON.parse(
    sessionStorage.getItem(SCENE_VIEWS_KEY)||"null");
  if(savedViews) for(const mode of ["hall","room","visit"])
    if(validSceneView(savedViews[mode]))
      sceneViews[mode]=savedViews[mode];
}catch(e){}
function persistSceneViews(){
  try{ sessionStorage.setItem(SCENE_VIEWS_KEY,
    JSON.stringify(sceneViews)); }catch(e){}
}
function rememberSceneView(mode){
  sceneViews[mode||roomMode]=snapshotView();
  persistSceneViews();
}
function sceneViewFor(mode){
  return validSceneView(sceneViews[mode])
    ?sceneViews[mode]:null;
}
let visitRoomState=null, visitScene=null, visitOwnerName="";
/* ---------- 所在房間保留（重新整理／自動更新重載） ----------
   同分頁 sessionStorage：刷新與自動更新 location.replace
   都在同一分頁，紀錄還在；關分頁就清。綁 letter/uid，
   背景驗證期間先用 letter 對上就還原畫面（不閃大廳），
   登入完成再核 uid；對不上就清除、不還原別人的場景。 */
const ROOM_SCENE_KEY="lobby_room_scene_v1";
function readRoomScene(){
  try{
    const v=JSON.parse(sessionStorage.getItem(ROOM_SCENE_KEY)
      ||"null");
    if(!v||["hall","room","visit"].indexOf(v.mode)<0) return null;
    if(v.mode==="visit"&&!/^[0-9a-f-]{36}$/i.test(v.ownerUid||""))
      return null;
    return v;
  }catch(e){ return null; }
}
function saveRoomScene(opts){
  try{
    const prev=readRoomScene()||{};
    /* 連續刷新防護：目前畫面是大廳、但紀錄是個人房／
       參觀房時，非本人主動離開（opts.intentional）不准
       把紀錄覆寫成大廳。會發生在：第二次刷新搶在房間
       還原跑完前（roomMode 還是初始大廳就 pagehide）、
       或背景登入未完成／失敗被退回大廳狀態後刷新——
       以前這兩種都會清掉房間紀錄、跳回大廳回不去。
       保留原紀錄，下次載入照常還原；換了另一張身分證
       （letter 不同）才寫大廳，不還原別人的場景。 */
    if(roomMode==="hall"&&prev.mode&&prev.mode!=="hall"
       &&!(opts&&opts.intentional)
       &&!(myIdentity.letter&&prev.letter
            &&myIdentity.letter!==prev.letter))
      return;
    /* 目前場景的視角同步進每場景儲存（上面的防護 return
       時不存，避免還原未完成的大廳預設視角蓋掉記住的） */
    rememberSceneView(roomMode);
    const v={mode:roomMode,
      letter:myIdentity.letter||prev.letter||null,
      uid:myIdentity.uid||prev.uid||null,
      ownerUid:roomMode==="visit"?currentRoomOwnerUid():null,
      ownerName:roomMode==="visit"?visitOwnerName:null,
      /* 人物位置（含站家具的高度與朝向）＋視角縮放平移
         一起存：重新整理／自動更新重載後原位還原，
         快照淡出時人物與場景不跳位 */
      pos:{x:+me.pos.x.toFixed(2),y:+me.pos.y.toFixed(2),
        z:+me.pos.z.toFixed(2),
        faceX:+(me.faceX||0).toFixed(2),
        faceY:+(me.faceY===undefined?1:me.faceY).toFixed(2)},
      view:snapshotView(),
      at:Date.now()};
    sessionStorage.setItem(ROOM_SCENE_KEY,JSON.stringify(v));
  }catch(e){}
}
function clearRoomScene(){
  try{ sessionStorage.removeItem(ROOM_SCENE_KEY); }catch(e){}
}
/* 刷新／重載前把站的位置也記下（進出房間時另有保存） */
window.addEventListener("pagehide",saveRoomScene);
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) saveRoomScene();
});
/* inPersonalRoom＝不在大廳（自己房或參觀中）：隱藏聊天
   等既有判斷照這個語意走；攻擊／抓人 s136 起改認
   charVisibleInScene 同場景，房內同房的人也能互動。
   要分辨自己房／參觀用 inOwnRoom／isVisitingRoom。 */
function inPersonalRoom(){ return roomMode!=="hall"; }
function inOwnRoom(){ return roomMode==="room"; }
function isVisitingRoom(){ return roomMode==="visit"; }
function currentRoomState(){
  return roomMode==="visit"?visitRoomState:myRoomState;
}
function currentRoomOwnerUid(){
  if(roomMode==="visit")
    return visitRoomState?visitRoomState.ownerUid:null;
  if(roomMode==="room")
    return myRoomState.ownerUid||myIdentity.uid||null;
  return null;
}
/* 內部場景值（只在本機與私有房頻道 payload 用，房外
   看不到）：大廳 "hall"、個人房 "room:<ownerUid>"。 */
function sceneRoomValue(){
  if(!inPersonalRoom()) return "hall";
  return "room:"+(currentRoomOwnerUid()||MY_ID);
}
/* presence 廣播給所有人的粗狀態：只有大廳／個人房
   兩種，自己房與參觀別人房都一樣，不帶參觀的房主
   識別與房間 id，改版客戶端也推不出配對
   （s151 隱藏參觀去向）。 */
function presenceRoomValue(){
  return inPersonalRoom()?"room":"hall";
}
/* 在個人房時 presence 的 x/z 報大廳保存位置：別人（與舊版）
   看到的是我離開大廳前的位置，角色本身由 room 值隱藏；
   回大廳時 sendPos 會立刻同步真正位置。 */
function presenceXY(){
  if(inPersonalRoom()&&hallSaved)
    return {x:hallSaved.pos.x,z:hallSaved.pos.z};
  return {x:me.pos.x,z:me.pos.z};
}
/* 這個角色現在該不該畫在場景裡：我在大廳不畫在個人房的
   人；我在自己房／參觀時，畫自己＋房內成員（inMyScene，
   由私有房頻道 presence／位置事件辨認，房外的人不
   知道誰跟誰同房；s138 NPC 老萊在大廳、姆德在該間
   個人房，見下方 npcSlime 判斷）。 */
function charVisibleInScene(c){
  /* s138 NPC：老萊只在大廳、姆德只在該間個人房；
     姆德被抓後只對抓到的人隱藏（npcHiddenForMe），
     其他同房的人照常看得到。房間上鎖不擋姆德。 */
  if(c&&c.npcSlime)
    return !c.npcHiddenForMe
      &&c.npcSceneValue===sceneRoomValue();
  if(!inPersonalRoom()) return !c.inRoom;
  return !!c.isMe||(!!c.remote&&!!c.inMyScene);
}

/* ================= 單人房上鎖留人＋請離（s135／s150） ====
   房主在自己個人房按上鎖／解鎖（#roomLockBtn，只在自己
   房顯示）。s150 起上鎖只阻止新的訪客進入：已經在房內
   的訪客全部留下來，繼續聊天互動、不中斷同步；別人
   參觀鈕不顯示上鎖（上鎖圖示只給房主自己看）、
   點了才顯示「房間已鎖定」
   進不來（enterVisitRoom 統一擋，所有進房路徑都走它，
   後端 admitted 名單上的人例外、刷新也留在原房間）。
   房主在自己房間右鍵訪客選「請離」，只有那位訪客被
   送回大廳並看到提示，其他人留在房間不受影響；被
   請離者上鎖期間不能再進，房主解鎖後可正常參觀。
   保存與授權：後端 members.room_locked＋room_guests
   名單（assets/room-kick.sql，set_my_room_locked／
   kick_room_guest 只認通行證 auth.uid()，別人改不了；
   上鎖／請離換頻道 epoch，留下的人換新頻道、被請離
   與不在名單上的人加入不了，改版客戶端也偷聽不到）。
   room-kick.sql 還沒跑時優雅降級：上鎖狀態存本機＋
   presence 即時同步照常擋新訪客、房內的人留下（舊
   後端上鎖換 epoch 時 app-net 釘住舊頻道不中斷同步），
   請離走廣播通知誠實訪客回大廳並提示後端未啟用；
   補跑 SQL 後登入時自動把本機狀態推上後端。 */
let myRoomLocked=false;
/* s141 房頻道 epoch：上鎖／請離時後端 +1，topic 跟著
   換；留下的人（房主＋admitted 訪客）換新頻道繼續
   同步，不在名單上的人收不到新事件（授權即時失效）。
   自己的 epoch 由 RPC／get_my_member 帶回，別人的只在
   我進房核對（enter_room_visit／get_room_locked）時
   帶回，不經 presence 廣播。 */
let myRoomEpoch=0;
const knownRoomEpochs=new Map(); /* ownerUid -> epoch */
function roomEpochFor(ownerUid){
  if(!ownerUid) return undefined;
  if(myIdentity.uid&&ownerUid===myIdentity.uid)
    return myRoomEpoch;
  if(knownRoomEpochs.has(ownerUid))
    return knownRoomEpochs.get(ownerUid);
  const c=chars.find(x=>x.remote&&x.uid===ownerUid);
  return c&&typeof c.roomEpoch==="number"
    ?c.roomEpoch:undefined;
}
function noteRoomEpoch(ownerUid,epoch){
  if(ownerUid&&typeof epoch==="number"&&isFinite(epoch)
     &&epoch>=0){
    const e=Math.floor(epoch);
    const prev=knownRoomEpochs.get(ownerUid);
    if(prev!==undefined&&e<prev) return; /* epoch 只進不退 */
    knownRoomEpochs.set(ownerUid,e);
    if(myIdentity.uid&&ownerUid===myIdentity.uid
       &&e>myRoomEpoch)
      myRoomEpoch=e;
  }
}
let roomLockBackend=null; /* null 未確認／true 可用／false SQL 未跑 */
let roomLockBusy=false;
let roomLockPending=false; /* 本機改了、還沒推上後端 */
const knownRoomLocks=new Map(); /* ownerUid -> bool（presence／後端核對） */
/* s150 pure:start（tests/room-kick.test.mjs 抽測）
   請離對象判定：只有房主在自己房間、對同房的真人訪客
   才成立（不能請離自己／NPC／不在房裡的人）。
   進房／留房判定：後端 allowed 有答案就照後端（admitted
   留下、kicked／locked 回大廳）；舊後端沒 allowed 欄位
   時，上鎖前已在房內的人留下、之後才想進來的人擋下。 */
function roomKickTargetOk(ctx){
  return !!(ctx&&ctx.inOwnRoom&&ctx.remote&&!ctx.isMe
    &&!ctx.isNpc&&ctx.uid&&ctx.inMyRoom);
}
function roomAccessDecision(ctx){
  ctx=ctx||{};
  if(ctx.allowed===true) return "stay";
  if(ctx.allowed===false){
    if(ctx.access==="kicked") return "leave-kicked";
    /* s155 房主離線：不能新進入離線房留言 */
    if(ctx.access==="offline") return "leave-offline";
    return "leave-locked";
  }
  if(ctx.locked&&!ctx.wasInside) return "leave-locked";
  return "stay";
}
/* s150 pure:end */
let visitStayAllowed=false; /* 上鎖前已在房內／後端 admitted */
let roomKickBusy=false;
let visitAccessToken=0;
let pendingVisitAccessOwner=null; /* s157 背景進房核對中
   的房主：房頻道 epoch 等這支 RPC 帶回，不另打
   get_room_locked 重複等待（app-net 讀取） */
function roomLockCacheKey(letter){
  return "lobby_room_locked_"+letter;
}
function saveRoomLockCache(){
  const letter=myIdentity&&myIdentity.letter;
  if(!letter) return;
  try{ localStorage.setItem(roomLockCacheKey(letter),
    JSON.stringify({locked:!!myRoomLocked,
      pending:!!roomLockPending})); }catch(e){}
}
function loadRoomLockCache(letter){
  if(!letter) return;
  try{
    const v=JSON.parse(
      localStorage.getItem(roomLockCacheKey(letter))||"null");
    if(v&&typeof v.locked==="boolean"){
      myRoomLocked=v.locked;
      roomLockPending=!!v.pending;
    }
  }catch(e){}
  syncRoomLockBtn();
}
/* 某間房現在鎖不鎖：自己看 myRoomLocked；別人的上鎖
   狀態不廣播（上鎖圖示只給房主自己看），只有我親自
   向後端核對過（進房／參觀中）才知道，沒核對過回
   undefined，點參觀才由後端告知鎖定進不來。 */
function roomLockedFor(ownerUid){
  if(!ownerUid) return undefined;
  if(myIdentity.uid&&ownerUid===myIdentity.uid)
    return myRoomLocked;
  return knownRoomLocks.has(ownerUid)
    ?knownRoomLocks.get(ownerUid):undefined;
}
function syncRoomLockBtn(){
  const b=$("#roomLockBtn"); if(!b) return;
  b.hidden=!inOwnRoom();
  b.style.display=inOwnRoom()?"":"none";
  b.classList.toggle("locked",myRoomLocked);
  b.setAttribute("aria-pressed",myRoomLocked?"true":"false");
  b.title=myRoomLocked
    ?"個人房已鎖定，新的訪客不能進來，房內的人可以留下來；點按解鎖"
    :"上鎖後新的訪客不能進來，房內的人可以留下來";
  b.setAttribute("aria-label",myRoomLocked
    ?"個人房已鎖定，點按解鎖":"上鎖個人房，新的訪客不能進來");
  b.innerHTML='<i data-lucide="'
    +(myRoomLocked?"lock":"lock-open")+'"></i>'
    +'<span class="tl">'
    +(myRoomLocked?"已鎖定・解鎖":"上鎖")+"</span>";
  refreshIcons();
}
/* s142 離開參觀鈕：只在參觀他人房時顯示，自己房
   （有上鎖鈕）與大廳（工具列有個人房鈕）不顯示；
   不在參觀時離開選單一併關閉（切場景／登出重置）。 */
function closeVisitLeavePop(){
  const pop=$("#visitLeavePop");
  if(pop) pop.classList.remove("show");
  const b=$("#myRoomBtn");
  if(b) b.setAttribute("aria-expanded","false");
}
function syncMyRoomBtn(){
  const b=$("#myRoomBtn"); if(!b) return;
  b.hidden=!isVisitingRoom();
  b.style.display=isVisitingRoom()?"":"none";
  if(!isVisitingRoom()) closeVisitLeavePop();
}
/* 套用自己的鎖定狀態：按鈕、在線名單、presence 一起更新，
   別人畫面的參觀鈕立刻跟著變。 */
function applyMyRoomLock(locked,opts){
  opts=opts||{};
  myRoomLocked=!!locked;
  /* s157 解鎖後被請離者可合法再進房：解除請離
     抑制，他再進來主體照常出現 */
  if(!myRoomLocked&&ONLINE&&Net
     &&typeof Net.clearKickedRoomSuppressions==="function")
    Net.clearKickedRoomSuppressions();
  if(myIdentity.uid)
    knownRoomLocks.set(myIdentity.uid,myRoomLocked);
  saveRoomLockCache();
  syncRoomLockBtn();
  if(typeof renderOnline==="function") renderOnline();
  if(ONLINE&&Net&&entered){
    if(opts.broadcast&&typeof Net.sendRoomLock==="function")
      Net.sendRoomLock(myRoomLocked,myRoomEpoch);
    Net.trackPresence();
    /* s150：上鎖 epoch 已換，房主與 admitted 訪客換新
       topic 繼續同步（舊後端由 app-net 釘住舊頻道）；
       解鎖 epoch 不變，sync 會發現 topic 相同不重連 */
    if(typeof Net.syncRoomChannel==="function")
      Net.syncRoomChannel();
  }
}
function visitorsInMyRoom(){
  return chars.filter(c=>c.remote&&!c.npcSlime
    &&c.inMyScene); /* 姆德不是訪客，上鎖不趕他 */
}
function visitorUidsInMyRoom(exceptUid){
  /* s155 單一來源：上鎖 admitted 名單只認房頻道
     presence 名單（人物標記由它衍生，不再兩邊拼湊）；
     本機 demo 無 Net 時才退回人物標記 */
  const uids=new Set(
    ONLINE&&Net&&typeof Net.roomOccupantUids==="function"
      ?Net.roomOccupantUids()
      :visitorsInMyRoom().map(c=>c.uid));
  return Array.from(uids).filter(u=>u&&u!==exceptUid
    &&u!==myIdentity.uid);
}
/* 右鍵選單「請離」顯示判定（app-ui openPersonPop 用）：
   只有房主在自己房間、對同房真人訪客才顯示。 */
function canKickGuest(c){
  return roomKickTargetOk({inOwnRoom:inOwnRoom(),
    remote:!!(c&&c.remote),isMe:!!(c&&c.isMe),
    isNpc:!!(c&&c.npcSlime),uid:c&&c.uid,
    inMyRoom:!!(c&&c.inMyScene)});
}
/* 上鎖 RPC：新後端多送在房訪客清單（admitted 登記）；
   舊後端不認新參數（404）就退回舊簽名，鎖照常存。 */
async function callSetRoomLocked(target,guestUids){
  try{
    const r=await rpc("set_my_room_locked",
      {p_locked:target,p_guest_uids:guestUids},true);
    /* 新簽名成功＝room-kick.sql 已啟用，解除舊頻道釘住 */
    if(r&&r.ok&&ONLINE&&Net
       &&typeof Net.noteSecureVersion2==="function")
      Net.noteSecureVersion2();
    return r;
  }catch(e){
    if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e))
      return rpc("set_my_room_locked",{p_locked:target},true);
    throw e;
  }
}
/* 房主請離訪客（s150，s156 優化延遲，s157 即時
   消失）：點下先即時廣播 roomkick 到目前房頻道，
   被請離者立刻回大廳並看到提示，不等後端；房主
   畫面同一刻移出他的主體（不等 presence 掉線／
   換 epoch 寬限，s156 殘影留很久甚至不離開就是
   缺這步），廣播再補送兩次防漏接；
   kick_room_guest 改背景確認，
   成功後把他移出名單並換 epoch，再用新 epoch 廣播
   一次給留下的人換新頻道（被請離者若漏收第一則，
   第二則也會送他回大廳；已回大廳的人不在房頻道，
   不會重複收到）。後端失敗只提示房主，不把已回
   大廳的人拉回房間；上鎖擋新進的規則不變。後端
   還沒跑 room-kick.sql 時明講未啟用，不假裝安全。 */
function kickRoomGuest(c){
  const timingT0=performance.now();
  if(!canKickGuest(c)||roomKickBusy) return;
  roomKickBusy=true;
  const targetUid=c.uid;
  const ownerUid=myIdentity.uid;
  const name=c.name||"訪客";
  const remaining=visitorUidsInMyRoom(targetUid);
  const broadcastEpoch=myRoomEpoch;
  const broadcast=epoch=>{
    if(ONLINE&&Net&&entered
       &&typeof Net.sendRoomKick==="function")
      Net.sendRoomKick(targetUid,epoch);
  };
  /* 第一則先送目前（舊 epoch）房頻道，房內的人都在
     那裡，被請離者不用等 RPC 就回大廳；不走大廳頻道，
     房外的人不知道誰被請離。 */
  broadcast(myRoomEpoch);
  /* s157 房主畫面立刻移出被請離者主體，並抑制舊
     頻道 presence 殘留把他加回；留下的人收到廣播
     也同樣立刻移出（app-net onRoomKick） */
  if(ONLINE&&Net&&typeof Net.forgetRoomOccupant==="function")
    Net.forgetRoomOccupant(targetUid);
  roomTiming("kick-broadcast-and-ghost-gone",
    performance.now()-timingT0);
  /* 廣播補送兩次防漏接：還在自己房、epoch 未換
     （RPC 未完成）才補送舊頻道；RPC 完成後的新
     epoch 廣播是另一則，兩邊都不漏 */
  [450,1200].forEach(ms=>setTimeout(()=>{
    if(entered&&inOwnRoom()&&myIdentity.uid===ownerUid
       &&myRoomEpoch===broadcastEpoch)
      broadcast(broadcastEpoch);
  },ms));
  SFX.pop();
  showBubble(me,"請"+name+"先回大廳休息 👋",2200);
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function"){
    connToast("已先請離"+name+"回大廳；"
      +"後端尚未啟用 room-kick.sql，改版客戶端可能仍"
      +"聽得到房內活動，請管理員跑該檔","warn",6200);
    roomKickBusy=false;
    return;
  }
  connToast("已請離"+name+"回大廳",null,3200);
  /* RPC 背景確認，不阻塞畫面；busy 保留到確認完成，
     避免同時請離第二人讓 admitted 名單互相覆蓋。 */
  let request;
  try{
    request=rpc("kick_room_guest",
      {p_guest_uid:targetUid,p_guest_uids:remaining},true);
  }catch(e){ request=Promise.reject(e); }
  const kickRpcT0=performance.now();
  Promise.resolve(request).then(r=>{
    roomTiming("kick-rpc",performance.now()-kickRpcT0);
    if(!r||!r.ok) throw new Error((r&&r.error)||"kick failed");
    const stillInOwnRoom=entered&&inOwnRoom()
      &&myIdentity.uid===ownerUid;
    /* 確認廣播先送目前房頻道再換 epoch：留下的人收到
       新 epoch 換頻道繼續同步，被請離者加入不了。房主
       已離房就不送，避免 roomkick 漏進大廳頻道，留下
       的人靠 watchdog 對帳換頻道。 */
    if(stillInOwnRoom) broadcast(r.room_epoch);
    noteRoomEpoch(ownerUid,r.room_epoch);
    if(ONLINE&&Net
       &&typeof Net.noteSecureVersion2==="function")
      Net.noteSecureVersion2();
    if(stillInOwnRoom&&ONLINE&&Net){
      Net.trackPresence();
      if(typeof Net.syncRoomChannel==="function")
        Net.syncRoomChannel();
    }
  }).catch(e=>{
    /* 後端失敗：人已回大廳，不還原；只警告房主後端
       沒登記成功。已登出／換帳號就不跳提示給別人。 */
    if(myIdentity.uid!==ownerUid) return;
    if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e))
      connToast("已先請離"+name+"回大廳；"
        +"後端尚未啟用 room-kick.sql，改版客戶端可能仍"
        +"聽得到房內活動，請管理員跑該檔","warn",6200);
    else
      connToast("已先請離"+name+"回大廳，但後端確認失敗；"
        +(myRoomLocked
          ?"房間上鎖仍會擋新的訪客進來"
          :"房間未上鎖，他可能還能再參觀，再進來時請再請離一次"),
        "warn",6200);
    SFX.err();
  }).finally(()=>{ roomKickBusy=false; });
}
/* 訪客主動離開參觀房：通知後端移除 admitted 登記，
   上鎖後不能再走回來（kicked 登記後端會保留）。
   重新整理不走這裡，admitted 還在、留在原房間；
   舊後端沒有這支 RPC 就靜靜略過。 */
let pendingLeaveVisit=null; /* {ownerUid,promise} */
function notifyLeaveVisit(ownerUid){
  if(!ownerUid||!ONLINE||myIdentity.kind!=="member"
     ||!myIdentity.auth||typeof rpc!=="function") return;
  const promise=rpc("leave_room_visit",
    {p_owner_uid:ownerUid},true).catch(()=>{});
  pendingLeaveVisit={ownerUid,promise};
  promise.then(()=>{
    if(pendingLeaveVisit
       &&pendingLeaveVisit.promise===promise)
      pendingLeaveVisit=null;
  });
}
/* s155 在線心跳（原 app-friends 心跳簡化保留）：
   每 30 秒 touch_presence 只更新自己的 last_seen，
   後端靠它判房主在線（90 秒窗）——房主離線的房間
   不能新進留言。沒有好友輪詢、沒有 admitted 續期：
   admitted 由上鎖／請離當下的房頻道 presence 名單
   定案，不靠心跳續命。關分頁／登出盡力標離線，
   送不到就等 90 秒過期。SQL 未跑心跳靜默失敗、
   下一輪再試，不擋進大廳、不跳提示。 */
let presenceTouchTimer=null,presencePagehideWired=false;
async function touchPresence(online){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function") return;
  try{
    await rpc("touch_presence",{p_online:online!==false},true);
  }catch(e){ /* 後端未啟用／連不上：下一輪心跳再試 */ }
}
function markPresenceOffline(){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth)
    return;
  const token=authSession&&authSession.access_token;
  if(!token) return;
  try{
    fetch(CONFIG.supabase.url+"/rest/v1/rpc/touch_presence",{
      method:"POST",keepalive:true,
      headers:{apikey:CONFIG.supabase.anonKey,
        "Content-Type":"application/json",
        Authorization:"Bearer "+token},
      body:JSON.stringify({p_online:false})}).catch(()=>{});
  }catch(e){}
}
function initPresenceHeartbeat(){
  if(myIdentity.kind!=="member"||!myIdentity.auth) return;
  touchPresence(true);
  if(!presenceTouchTimer)
    presenceTouchTimer=setInterval(()=>{
      if(entered) touchPresence(true);
    },30000);
  if(!presencePagehideWired){
    presencePagehideWired=true;
    window.addEventListener("pagehide",()=>{
      if(entered) markPresenceOffline();
    });
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden&&entered) touchPresence(true);
    });
  }
}
async function toggleRoomLock(){
  if(!inOwnRoom()||roomLockBusy) return;
  const target=!myRoomLocked;
  const guestUids=target?visitorUidsInMyRoom():null;
  const hadVisitors=target&&guestUids.length>0;
  /* 舊後端上鎖會換 epoch 但不認 admitted 名單：先讓
     app-net 釘住目前頻道，房內的人不中斷同步；新後端
     探測確認後會解除釘住、換新頻道。解鎖解除釘住。 */
  if(ONLINE&&Net&&typeof Net.noteRoomLockTransition==="function")
    Net.noteRoomLockTransition(target);
  const done=()=>{
    applyMyRoomLock(target,{broadcast:true});
    if(target){
      SFX.pop();
      showBubble(me,"房間上鎖了 🔒",2000);
      connToast(hadVisitors
        ?"已上鎖，房內的訪客可以繼續留下來，新的訪客不能進來"
        :"已上鎖，新的訪客不能參觀你的個人房",null,4200);
    }else{
      SFX.pop();
      showBubble(me,"解鎖了，歡迎參觀 👋",2000);
      connToast("已解鎖，別人可以參觀你的個人房了",null,3600);
    }
  };
  /* 後端還沒啟用／還沒登入完成：先本機保存＋即時同步，
     登入後 fetchMyRoomLock 會把 pending 狀態推上後端 */
  if(roomLockBackend===false||!ONLINE
     ||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function"){
    roomLockPending=true; done(); return;
  }
  roomLockBusy=true; syncRoomLockBtn();
  const b=$("#roomLockBtn"); if(b) b.disabled=true;
  try{
    const r=await callSetRoomLocked(target,guestUids);
    if(!r||!r.ok) throw new Error((r&&r.error)||"lock failed");
    roomLockBackend=true; roomLockPending=false;
    /* 先套新 epoch，done() 裡 syncRoomChannel 才換對 topic */
    noteRoomEpoch(myIdentity.uid,r.room_epoch);
    done();
  }catch(e){
    if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e)){
      roomLockBackend=false; roomLockPending=true; done();
    }else{
      /* 解鎖沒存成功：房間仍上鎖，重新釘住目前頻道，
         房內的人同步不中斷 */
      if(!target&&ONLINE&&Net
         &&typeof Net.noteRoomLockTransition==="function")
        Net.noteRoomLockTransition(true);
      connToast("上鎖狀態沒存成功，請稍後再試一次","warn",4200);
      SFX.err();
    }
  }finally{
    roomLockBusy=false;
    const btn=$("#roomLockBtn"); if(btn) btn.disabled=false;
    syncRoomLockBtn();
  }
}
/* 登入完成後向後端拿自己的鎖定狀態（重整／重登／換裝置
   都還在）；本機有 pending（SQL 未跑期間改的）就推上去。
   後端未啟用就維持本機狀態，不跳錯誤打擾。 */
let roomLockFetch=null;
async function fetchMyRoomLock(){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function") return;
  if(roomLockFetch) return roomLockFetch;
  const letter=myIdentity.letter;
  roomLockFetch=(async()=>{
    try{
      if(roomLockPending){
        const r=await callSetRoomLocked(myRoomLocked,
          inOwnRoom()&&myRoomLocked
            ?visitorUidsInMyRoom():null);
        if(myIdentity.letter!==letter) return;
        if(r&&r.ok){
          roomLockBackend=true; roomLockPending=false;
          noteRoomEpoch(myIdentity.uid,r.room_epoch);
          applyMyRoomLock(myRoomLocked,{broadcast:true});
          return;
        }
        throw new Error((r&&r.error)||"lock failed");
      }
      const r=await rpc("get_my_room_locked",{},true);
      if(r&&r.ok&&typeof r.room_locked==="boolean"
         &&myIdentity.letter===letter){
        roomLockBackend=true;
        noteRoomEpoch(myIdentity.uid,r.room_epoch);
        if(r.room_locked!==myRoomLocked)
          applyMyRoomLock(r.room_locked,{});
        else{
          saveRoomLockCache();
          /* epoch 剛對到：presence 廣播正確 epoch、
             房頻道用正確 topic（狀態沒變也要同步） */
          if(ONLINE&&Net&&entered){
            Net.trackPresence();
            if(typeof Net.syncRoomChannel==="function")
              Net.syncRoomChannel();
          }
        }
      }
    }catch(e){
      if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e))
        roomLockBackend=false;
      /* 其他錯誤維持本機／presence 狀態，下次登入再對 */
    }finally{ roomLockFetch=null; }
  })();
  return roomLockFetch;
}
/* 進別人房後向後端核對一次我能不能留在這間房（s150／
   s155）：後端 allowed＝admitted／房主在線未上鎖／
   房主本人，留下；allowed=false＝被請離、上鎖且不在
   名單上、或房主離線，回大廳並明確提示。
   舊後端沒 allowed 欄位時：上鎖前已在房內的人留下
   （visitStayAllowed），刷新／還原才進到已上鎖房間的
   人回大廳。SQL 未跑就靠 presence 同判定。 */
async function verifyVisitLock(ownerUid,ownerName){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function") return;
  if(roomLockBackend===false){
    if(roomAccessDecision({locked:roomLockedFor(ownerUid),
         wasInside:visitStayAllowed})!=="stay"
       &&isVisitingRoom()&&currentRoomOwnerUid()===ownerUid)
      leaveVisitRoom("locked",ownerName);
    return;
  }
  try{
    const r=await rpc("get_room_locked",
      {p_owner_uid:ownerUid},true);
    if(r&&r.ok&&typeof r.room_locked==="boolean"){
      roomLockBackend=true;
      knownRoomLocks.set(ownerUid,r.room_locked);
      noteRoomEpoch(ownerUid,r.room_epoch);
      const decision=roomAccessDecision({
        allowed:typeof r.allowed==="boolean"?r.allowed:undefined,
        access:r.access,locked:r.room_locked,
        wasInside:visitStayAllowed});
      if(decision!=="stay"&&isVisitingRoom()
         &&currentRoomOwnerUid()===ownerUid){
        leaveVisitRoom(decision==="leave-kicked"?"kicked"
          :decision==="leave-offline"?"offline":"locked",
          ownerName);
        return;
      }
      if(r.allowed===true) visitStayAllowed=true;
      if(typeof renderOnline==="function") renderOnline();
      /* epoch 剛核對到（或換了）：房頻道用正確 topic 加入 */
      if(ONLINE&&Net&&entered
         &&typeof Net.syncRoomChannel==="function")
        Net.syncRoomChannel();
    }
  }catch(e){
    if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e)){
      roomLockBackend=false;
      if(roomAccessDecision({locked:roomLockedFor(ownerUid),
           wasInside:visitStayAllowed})!=="stay"
         &&isVisitingRoom()&&currentRoomOwnerUid()===ownerUid)
        leaveVisitRoom("locked",ownerName);
    }
  }
}
/* 正在參觀時房主上鎖／解鎖（roomlock 廣播與 presence
   兩條路徑都走這裡，提示去重）：上鎖不趕人，房內的人
   留下繼續互動，只擋新訪客；解鎖不用動作，參觀鈕靠
   presence 恢復。頻道釘住／換新由 app-net 處理。 */
let lastRoomLockToast={key:"",at:0};
function onVisitRoomLockTransition(locked,ownerName){
  if(!isVisitingRoom()) return;
  if(locked){
    visitStayAllowed=true;
    const key=currentRoomOwnerUid()+":locked";
    if(lastRoomLockToast.key===key
       &&Date.now()-lastRoomLockToast.at<4000) return;
    lastRoomLockToast={key,at:Date.now()};
    connToast((ownerName||visitOwnerName||"房主")
      +"把個人房上鎖了，你可以繼續留在房間，"
      +"新的訪客不能進來 🔒",null,5200);
    showBubble(me,"上鎖了，我可以留下來 🔒",2400);
    SFX.pop();
  }
  if(typeof renderOnline==="function") renderOnline();
}
/* 被請離／進到已上鎖房間／房主離線：回大廳＋
   明確提示，不默默踢 */
let leavingLockedVisit=false;
function leaveVisitRoom(reason,ownerName){
  if(!isVisitingRoom()||leavingLockedVisit) return;
  leavingLockedVisit=true;
  const name=ownerName||visitOwnerName||"房主";
  exitPersonalRoom();
  if(reason==="kicked"){
    connToast(name+"請你先回大廳休息；房間解鎖後"
      +"可以再參觀 👋",null,5600);
    showBubble(me,"被房主請離了，先回大廳 👋",2800);
  }else if(reason==="offline"){
    connToast(name+"目前離線，房主上線後才能參觀他的個人房，"
      +"你先回大廳休息 🌙",null,5600);
    showBubble(me,"房主離線，先回大廳 🌙",2600);
  }else{
    connToast(name+"的個人房已上鎖，你先回大廳休息 🔒",
      null,5200);
    showBubble(me,"房間上鎖了，先回大廳 🔒",2600);
  }
  SFX.pop();
  setTimeout(()=>{ leavingLockedVisit=false; },600);
}
function leaveLockedVisitRoom(ownerName){
  leaveVisitRoom("locked",ownerName);
}

/* ================= 進／出個人房 ================= */
function snapshotMe(){
  return {pos:{x:me.pos.x,y:me.pos.y,z:me.pos.z},
    faceX:me.faceX,faceY:me.faceY,face:me.face,
    placedOn:me.placedOn||null};
}
function restoreMe(s){
  me.pos.x=s.pos.x; me.pos.y=s.pos.y; me.pos.z=s.pos.z;
  me.faceX=s.faceX; me.faceY=s.faceY; me.face=s.face;
  me.placedOn=s.placedOn||null;
  me.path=null; me.target=null; me.state="idle";
  me.hop=null; me.falling=false; me.vy=0; me.grabbed=false;
  me.kbVel.x=0; me.kbVel.z=0;
  me.surface=supportAt(me.pos.x,me.pos.z);
}
function snapshotView(){
  return {zoom,panX:pan.x,panY:pan.y,manual:viewManual};
}
function applyView(v){
  /* 舊場景未跑完的視角動畫先取消，不准寫進新場景 */
  if(typeof cancelViewAnim==="function") cancelViewAnim();
  if(validSceneView(v)){
    zoom=clamp(v.zoom,.55,2.5); pan.x=v.panX; pan.y=v.panY;
    viewManual=!!v.manual; }
  else{ zoom=1; pan.x=0; pan.y=0; viewManual=false; }
  computeView._m=null; computeView._fit=null;
  computeView();
}
/* 切換前把大廳互動收乾淨：攻擊／抓人／被抓／被甩／
   飛行中的大便都不帶進個人房（也不帶回大廳）。 */
function clearMyInteractions(){
  cancelAttack();
  if(sceneDrag&&sceneDrag.mode==="grab"&&sceneDrag.char){
    const c=sceneDrag.char;
    c.grabbed=false; c.tilt=0;
    tween(c,{sx:1,sy:1},.25);
    dropChar(c,true);
    if(ONLINE&&Net&&c.remote) Net.sendGrab(c,"drop");
    sceneDrag=null;
    sceneEl.classList.remove("grabbing-char","panning");
  }
  if(victimThrow){ victimThrow=null; me.thrownBy=null; }
  me.grabbedByRemote=null; me.grabPos=null; me.grabbed=false;
  projectiles.length=0;
  me.path=null; me.target=null; me.state="idle";
  me.kbVel.x=0; me.kbVel.z=0;
  for(const k in keysDown) delete keysDown[k];
}
/* 快照前把自己安頓好：跳躍中就落到目的地、被抓／被甩
   就放到地板或原本站的家具上，保存的位置永遠是站穩的。 */
function settleMe(){
  if(me.hop){
    me.pos.x=me.hop.tx; me.pos.z=me.hop.tz; me.pos.y=me.hop.ty;
    me.hop=null;
  }
  dropChar(me,false);
  const sup=supportAt(me.pos.x,me.pos.z);
  me.pos.y=sup.h; me.falling=false; me.vy=0; me.dropTargetY=null;
  if(isGroundSup(sup)) me.placedOn=null;
  me.surface=sup;
}
function syncRoomBtn(){
  const b=$("#roomBtn"); if(!b) return;
  const inRoom=inPersonalRoom();
  b.innerHTML='<i data-lucide="'+(inRoom?"sofa":"house")+'"></i>'
    +'<span class="tl">'+(inRoom?"返回大廳":"個人房")+'</span>'
    +'<span id="roomBadge" role="status" aria-label=""></span>';
  b.title=inRoom?"返回大廳":"去我的個人房休息一下";
  b.setAttribute("aria-label",inRoom?"返回大廳":"個人房");
  refreshIcons();
  syncRoomBadge();
}
function syncRoomBadge(){
  const badge=$("#roomBadge"); if(!badge) return;
  const n=(typeof unreadCount!=="undefined")?unreadCount:0;
  const show=inPersonalRoom()&&n>0;
  badge.textContent=n>99?"99+":String(n||"");
  badge.classList.toggle("show",show);
  badge.setAttribute("aria-label",
    show?"大廳有 "+n+" 則未讀訊息":"");
}
function syncRoomChrome(){
  const inRoom=inPersonalRoom();
  const app=$("#app");
  if(app){
    app.classList.toggle("personal-room",inRoom);
    app.classList.toggle("visiting-room",isVisitingRoom());
  }
  const title=$(".chip-title");
  /* 個人房標題一律「聊聊基地-房主暱稱的個人房」：
     自己房用自己的暱稱、參觀用房主暱稱，不加「參觀」前綴 */
  if(title) title.textContent=isVisitingRoom()
    ?"聊聊基地-"+(visitOwnerName||"朋友")+"的個人房・"
    :inRoom?"聊聊基地-"+((typeof me!=="undefined"&&me.name)||"我")
      +"的個人房・"
    :"聊聊基地-大廳・";
  sceneEl.setAttribute("aria-label",isVisitingRoom()
    ?"個人房（參觀中）：點地面走動，方向鍵移動，"
      +"拖曳空白處移動房間，滾輪縮放，雙擊置中"
    :inRoom
    ?"個人房臥室：床、衣櫃、梳妝台與書桌，點地面走動，方向鍵移動，"
      +"抓起自己可放到床或桌上，拖曳空白處移動房間，滾輪縮放，雙擊置中"
    :"室內大廳：壁爐、書櫃、沙發與長桌，拖曳空白處移動大廳，點地面走動，抓起人物可放到沙發桌椅上，右鍵點人物開選單，滾輪縮放，雙擊置中。鍵盤攻擊自動鎖定最近的人：Z 巴頭、X 踹人、C 丟大便、V 抓起來甩一圈丟出去");
  syncRoomBtn();
  syncRoomLockBtn();
  syncMyRoomBtn();
  /* s146 聊天面板依場景切換大廳／房內對話 */
  if(typeof syncChatScene==="function") syncChatScene();
  /* s147 換場景關留言簿，不留上一間房的留言 */
  if(typeof syncGuestbookScene==="function") syncGuestbookScene();
  /* 浮動小視窗標題跟著房間走，未讀數由 refreshUnreadBadge 維護 */
  if(floatWin&&!floatWin.closed&&typeof refreshUnreadBadge==="function")
    refreshUnreadBadge();
}
/* 切換場景前收尾：關彈窗、收互動、安頓自己，並把離開的
   場景快照存好（大廳→hallSaved、自己房→roomSaved；
   參觀離開不存位置，hallSaved 保留原來那份）。 */
function leaveSceneSnapshot(){
  /* s150 離開參觀房（回大廳／回自己房／換房／被請離
     都走這裡）：通知後端移除 admitted 登記，上鎖後
     不能再走回來；kicked 登記後端保留到解鎖。 */
  if(isVisitingRoom()) notifyLeaveVisit(currentRoomOwnerUid());
  visitStayAllowed=false;
  hidePops(); closeOnline();
  if(typeof setStatusOpen==="function") setStatusOpen(false);
  if(typeof setStickerOpen==="function") setStickerOpen(false);
  if(typeof setHelpOpen==="function") setHelpOpen(false);
  clearMyInteractions();
  settleMe();
  /* 離開前先把這個場景的縮放平移存進它自己的那份，
     參觀房也存（回來參觀維持上次視角） */
  rememberSceneView(roomMode);
  if(roomMode==="hall")
    hallSaved=Object.assign(snapshotMe(),{
      view:snapshotView(),
      chatWasOpen:!$("#app").classList.contains("chat-collapsed")});
  else if(roomMode==="room")
    roomSaved=Object.assign(snapshotMe(),{view:snapshotView()});
}
/* 切換完成後的共通收尾：chrome、視角、名單、presence 與
   位置立刻同步（房內位置也廣播，同房的人馬上看到我）。 */
function finishSceneSwitch(view){
  syncRoomChrome();
  applyView(view||null);
  renderOnline(); refreshLabels(); updateLabels();
  if(ONLINE&&Net&&entered){
    /* s141：先切房頻道（進房加入／回大廳退出），
       sendPos 在頻道就緒前會排隊、就緒後補送 */
    if(typeof Net.syncRoomChannel==="function")
      Net.syncRoomChannel();
    Net.trackPresence();
    Net.sendPos(true);
  }
  SFX.pop();
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
}
function spawnInRoom(state,pos){
  const sp=state.spawn;
  const ok=pos&&isFinite(pos.x)&&isFinite(pos.z)
    &&Math.abs(pos.x)<PERSONAL_ROOM.x
    &&Math.abs(pos.z)<PERSONAL_ROOM.z;
  const sx0=ok?pos.x:sp.x, sz0=ok?pos.z:sp.z;
  restoreMe({pos:{x:sx0,y:pxTerrainH(sx0,sz0,true),z:sz0},
    faceX:ok&&isFinite(pos.faceX)?pos.faceX:0,
    faceY:ok&&isFinite(pos.faceY)?pos.faceY:1,
    face:1,placedOn:null});
  /* 重整前站家具上（床／桌）：高度對得上支撐面就原位
     還原，不被挪到地板 */
  const sup=supportAt(me.pos.x,me.pos.z);
  if(ok&&isFinite(pos.y)&&pos.y>0.05&&!isGroundSup(sup)
    &&Math.abs(sup.h-pos.y)<0.25){
    me.pos.y=sup.h; me.placedOn=sup; me.surface=sup;
    return;
  }
  /* 站的位置若被家具佔了，挪到旁邊空地板 */
  if(floorBlockedAt(me.pos.x,me.pos.z)){
    const p=nearestFloorSpot(me.pos.x,me.pos.z);
    me.pos.x=p.x; me.pos.z=p.z;
    me.pos.y=supportAt(p.x,p.z).h;
    me.surface=supportAt(p.x,p.z);
  }
}
/* 大廳位置／視角還原（重新整理／自動更新重載）：letter
   對上才還原，站家具上也原位，快照淡出不跳位 */
let hallPosRestored=false;
function restoreHallPos(v){
  if(!v||v.mode!=="hall"||!v.pos
    ||!isFinite(v.pos.x)||!isFinite(v.pos.z)) return false;
  if(Math.abs(v.pos.x)>=HALL_ROOM.x
    ||Math.abs(v.pos.z)>=HALL_ROOM.z) return false;
  restoreMe({pos:{x:v.pos.x,y:0,z:v.pos.z},
    faceX:isFinite(v.pos.faceX)?v.pos.faceX:0,
    faceY:isFinite(v.pos.faceY)?v.pos.faceY:1,
    face:1,placedOn:null});
  const sup=supportAt(me.pos.x,me.pos.z);
  if(isFinite(v.pos.y)&&v.pos.y>0.05&&!isGroundSup(sup)
    &&Math.abs(sup.h-v.pos.y)<0.25){
    me.pos.y=sup.h; me.placedOn=sup; me.surface=sup;
  }else if(floorBlockedAt(me.pos.x,me.pos.z)){
    const p=nearestFloorSpot(me.pos.x,me.pos.z);
    me.pos.x=p.x; me.pos.z=p.z;
    me.pos.y=supportAt(p.x,p.z).h;
    me.surface=supportAt(p.x,p.z);
  }else{
    me.pos.y=sup.h; me.surface=sup;
  }
  const hallView=validSceneView(v.view)?v.view
    :sceneViewFor("hall");
  if(hallView){
    sceneViews.hall=hallView; persistSceneViews();
    applyView(hallView); }
  hallPosRestored=true;
  return true;
}
/* opts.restore：重新整理／自動更新後還原所在房間，
   不跳泡泡提示；opts.pos 是刷新前站的位置 */
function enterPersonalRoom(opts){
  const timingT0=performance.now();
  opts=opts||{};
  if(inOwnRoom()||!inHall()) return false;
  leaveSceneSnapshot();
  /* owner 換了（換身分證登入）就重建自己的房間狀態；
     背景驗證中 uid 還沒到時保留既有 owner，不重建 */
  const uid=myIdentity.uid||myRoomState.ownerUid||null;
  if(myRoomState.ownerUid!==uid){
    myRoomState=createPersonalRoomState(uid);
    roomSaved=null;
  }
  roomScene=ROOM_SCENE;
  roomMode="room";
  visitRoomState=null; visitScene=null; visitOwnerName="";
  applySceneSet(roomScene);
  if(opts.pos) spawnInRoom(myRoomState,opts.pos);
  else if(roomSaved) restoreMe(roomSaved);
  else spawnInRoom(myRoomState);
  /* 套自己房記住的視角；從沒進過就預設上下緣貼邊，
     不沿用大廳當下的縮放平移 */
  if(validSceneView(opts.view)){
    sceneViews.room=opts.view; persistSceneViews(); }
  finishSceneSwitch(opts.view||sceneViewFor("room")
    ||(roomSaved?roomSaved.view:null));
  roomTiming("enter-own-room-scene",
    performance.now()-timingT0);
  saveRoomScene();
  if(!opts.restore) showBubble(me,"回自己的個人房休息一下 🛋️",2200);
  return true;
}
/* 參觀別人的個人房：同一張單人房場景圖，自由走動。
   s155 所有進房路徑（在線名單參觀鈕、回大廳再進房、
   重整還原）都先經後端 enter_room_visit 核對並登記
   admitted：房主在線未上鎖開放參觀並可在留言簿留言、
   房主離線不能新進、上鎖新訪客不能進、admitted
   房內訪客刷新留在原房間、被請離擋到解鎖。後端
   停用 SQL 未跑時退回 get_room_locked 判定；連那支
   也沒有就靠 presence 上鎖狀態（已知上鎖擋下、其餘
   照舊參觀），不假裝離線保護已啟用。首繪還原還沒
   登入（deferFetch）先進房畫面，登入後
   verifyVisitLock 再核對去留。 */
function enterVisitRoom(ownerUid,ownerName,opts){
  const timingT0=performance.now();
  opts=opts||{};
  if(!inHall()||!ownerUid) return false;
  if(myIdentity.uid&&ownerUid===myIdentity.uid)
    return enterPersonalRoom(opts);
  if(isVisitingRoom()&&currentRoomOwnerUid()===ownerUid)
    return false;
  /* s157 進房即時呈現：場景先切換，enter_room_visit
     核對改背景確認，不等 RPC 才切畫面（舊版點參觀
     要等 1～2 次 RPC 往返才進房，比舊版久的主因）。
     安全性不降：所有人的單人房是同一張通用場景圖，
     房內成員／對話走私有房頻道、留言簿走後端 RPC，
     兩者都由後端授權把關，未核准加入不了、讀不到；
     核對被拒（上鎖／被請離／房主離線）立刻回大廳
     並提示。首繪還原 deferFetch 照舊登入後核對。 */
  let pendingAccess=false;
  if(!opts.accessAllowed&&!opts.deferFetch){
    const knownLocked=roomLockedFor(ownerUid)===true;
    const stillHere=()=>isVisitingRoom()
      &&currentRoomOwnerUid()===ownerUid;
    const denied=(access)=>{
      const msg=access==="kicked"
        ?"房主已請你離開，房間解鎖後才能再參觀 👋"
        :access==="offline"
        ?(ownerName||"房主")+"目前離線，房主上線後才能參觀他的個人房 🌙"
        :"房間已鎖定，暫時不能參觀 🔒";
      /* 已先進房畫面：回大廳再提示，不默默踢 */
      if(stillHere()) exitPersonalRoom();
      else if(opts.restore&&roomMode==="hall")
        saveRoomScene({intentional:true});
      if(opts.restore)
        setTimeout(()=>connToast(msg,null,4600),400);
      else{ connToast(msg,null,4600); SFX.err(); }
    };
    const confirmed=()=>{
      visitStayAllowed=true;
      if(ONLINE&&Net&&entered
         &&typeof Net.syncRoomChannel==="function")
        Net.syncRoomChannel();
      if(!opts.restore){
        const ownerHere=chars.some(c=>c.remote&&!c.npcSlime
          &&c.uid===ownerUid);
        connToast(ownerHere
          ?"參觀中：可以自由走動，點書桌上的書可留言 📖"
          :(ownerName||"房主")
            +"目前離線；離開後要等房主上線才能再進來 🌙");
      }
    };
    if(ONLINE&&myIdentity.kind==="member"&&myIdentity.auth
       &&typeof rpc==="function"&&roomLockBackend!==false){
      pendingAccess=true;
      pendingVisitAccessOwner=ownerUid;
      const token=++visitAccessToken;
      /* 剛主動離開這間房又立刻點參觀：核對仍等後端
         移除 admitted 完成（背景等，不擋畫面），
         不靠競態放行 */
      const waitLeave=(pendingLeaveVisit
        &&pendingLeaveVisit.ownerUid===ownerUid)
        ?pendingLeaveVisit.promise:Promise.resolve();
      const check=async()=>{
        const rpcT0=performance.now();
        try{
          const r=await rpc("enter_room_visit",
            {p_owner_uid:ownerUid},true);
          roomTiming("enter-visit-rpc",
            performance.now()-rpcT0);
          return r;
        }catch(e){
          if(typeof rpcNotEnabled==="function"
             &&rpcNotEnabled(e)){
            /* 後端停用 SQL 未跑：退回查詢判定
               （不登記 admitted，上鎖留人靠房主
               上鎖當下清單） */
            return rpc("get_room_locked",
              {p_owner_uid:ownerUid},true);
          }
          throw e;
        }
      };
      waitLeave.then(check).then(r=>{
        if(pendingVisitAccessOwner===ownerUid)
          pendingVisitAccessOwner=null;
        if(token!==visitAccessToken||!stillHere()) return;
        if(r&&r.ok){
          roomLockBackend=true;
          knownRoomLocks.set(ownerUid,!!r.room_locked);
          noteRoomEpoch(ownerUid,r.room_epoch);
          if(r.allowed===true){ confirmed(); return; }
          if(r.allowed===false){ denied(r.access); return; }
          /* 舊後端沒 allowed 欄位：已知上鎖擋下，
             未上鎖照舊參觀 */
          if(r.room_locked){ denied("locked"); return; }
          confirmed(); return;
        }
        if(knownLocked) denied("locked");
        else confirmed();
      }).catch(e=>{
        if(pendingVisitAccessOwner===ownerUid)
          pendingVisitAccessOwner=null;
        if(typeof rpcNotEnabled==="function"
           &&rpcNotEnabled(e))
          roomLockBackend=false;
        if(token!==visitAccessToken||!stillHere()) return;
        /* 後端連不上：已知上鎖不放行；其餘留在房間，
           房頻道／留言簿後端仍會把關，改版客戶端
           也偷不到房內內容 */
        if(knownLocked) denied("locked");
        else{ confirmed(); verifyVisitLock(ownerUid,ownerName); }
      });
    }else if(knownLocked){
      denied("locked"); return false;
    }
  }
  leaveSceneSnapshot();
  /* 未上鎖時進來＝上鎖前已在房內，之後房主上鎖我留下；
     背景核對中先不認定，核准後 confirmed 再定 */
  visitStayAllowed=!pendingAccess
    &&(opts.stayAllowed===true
      ||roomLockedFor(ownerUid)===false);
  visitRoomState=createPersonalRoomState(ownerUid);
  visitScene=ROOM_SCENE;
  visitOwnerName=ownerName||"";
  roomMode="visit";
  applySceneSet(visitScene);
  spawnInRoom(visitRoomState,opts.pos);
  if(validSceneView(opts.view)){
    sceneViews.visit=opts.view; persistSceneViews(); }
  finishSceneSwitch(opts.view||sceneViewFor("visit"));
  roomTiming("enter-visit-scene",
    performance.now()-timingT0,
    pendingAccess?"rpc-background":"no-rpc");
  saveRoomScene();
  /* s157 不重複核對：背景 enter_room_visit 已在核對
     （或 opts.accessAllowed 已核准），不再多打一次
     get_room_locked；deferFetch 還原登入後另行核對 */
  if(!pendingAccess&&!opts.accessAllowed)
    verifyVisitLock(ownerUid,visitOwnerName);
  if(!opts.restore){
    showBubble(me,"來參觀"+visitOwnerName+"的個人房 👋",2400);
    if(!pendingAccess){
      const ownerHere=chars.some(c=>c.remote&&!c.npcSlime
        &&c.uid===ownerUid);
      connToast(ownerHere
        ?"參觀中：可以自由走動，點書桌上的書可留言 📖"
        :visitOwnerName+"目前離線；離開後要等房主上線"
          +"才能再進來 🌙");
    }
  }
  return true;
}
/* 重新整理首繪還原：存下的登入 letter 對上就先進原房間
   畫面（背景驗證還沒完成，不連線、不抓雲端），驗證失敗
   returnToEntry 會回大廳；成功後 restoreRoomSceneAfterLogin
   再核 uid 並補齊狀態。 */
function restoreRoomSceneEarly(saved){
  const v=readRoomScene();
  if(!v||!saved||v.letter!==saved.letter) return false;
  if(v.mode==="hall") return restoreHallPos(v);
  if(v.mode==="room"){
    if(v.uid) myRoomState.ownerUid=v.uid;
    return enterPersonalRoom({restore:true,pos:v.pos,view:v.view});
  }
  return enterVisitRoom(v.ownerUid,v.ownerName,
    {restore:true,pos:v.pos,view:v.view,deferFetch:true});
}
/* 登入完成（enterLobby、連線前）核對並完成還原：身分
   對不上就清除紀錄回大廳；已在原房間就補 owner／抓房主
   擺放；手動登入（沒走首繪還原）就在這裡進原房間。
   連線在這之後建立，presence 一開始就報正確的房間。 */
function restoreRoomSceneAfterLogin(){
  const v=readRoomScene();
  if(!v) return;
  if((v.letter&&v.letter!==myIdentity.letter)
     ||(v.uid&&myIdentity.uid&&v.uid!==myIdentity.uid)){
    clearRoomScene();
    if(inPersonalRoom()) resetPersonalRoom();
    return;
  }
  if(v.mode==="hall"){
    /* 首繪已還原就不重套（背景驗證期間可能已走動）；
       手動登入沒走首繪還原才在這裡補上位置／視角 */
    if(!hallPosRestored) restoreHallPos(v);
    return;
  }
  if(v.mode==="room"){
    if(inOwnRoom()){
      if(myIdentity.uid
         &&myRoomState.ownerUid!==myIdentity.uid){
        myRoomState.ownerUid=myIdentity.uid;
      }
      saveRoomScene();
    }else enterPersonalRoom({restore:true,pos:v.pos,view:v.view});
  }else if(v.mode==="visit"){
    if(myIdentity.uid&&v.ownerUid===myIdentity.uid){
      enterPersonalRoom({restore:true,pos:v.pos,view:v.view});
    }else if(isVisitingRoom()
             &&currentRoomOwnerUid()===v.ownerUid){
      saveRoomScene();
      /* 還原參觀房登入後補核對鎖定（進房時無 auth
         沒核到、房主離線 presence 也不會來） */
      verifyVisitLock(v.ownerUid,v.ownerName);
    }else{
      if(inPersonalRoom()) resetPersonalRoom();
      enterVisitRoom(v.ownerUid,v.ownerName,
        {restore:true,pos:v.pos,view:v.view});
    }
  }
}
function exitPersonalRoom(){
  const timingT0=performance.now();
  if(!inPersonalRoom()) return false;
  leaveSceneSnapshot();
  roomMode="hall";
  visitRoomState=null; visitScene=null; visitOwnerName="";
  applySceneSet(HALL_SCENE);
  if(hallSaved) restoreMe(hallSaved);
  /* 套大廳自己記住的視角（重整後 hallSaved 不在也還原
     得回來）；從沒調整過就預設上下緣貼邊 */
  const view=sceneViewFor("hall")
    ||(hallSaved?hallSaved.view:null);
  syncRoomChrome();
  applyView(view);
  /* 聊天面板恢復進房前的開合（class 從沒被動過，CSS 只是
     在房內隱藏）；浮動 PiP 裡回大廳則照 PiP 慣例展開聊天，
     回原頁時 restoreFloat 會再恢復進小視窗前的狀態。 */
  if(floatWin&&!floatWin.closed
     &&$("#app").classList.contains("chat-collapsed")
     &&typeof setChatOpen==="function") setChatOpen(true);
  if(!$("#app").classList.contains("chat-collapsed")
     &&typeof clearUnread==="function") clearUnread();
  hallSaved=null;
  saveRoomScene({intentional:true});
  /* 本人主動回大廳：刷新就留在大廳 */
  renderOnline(); refreshLabels(); updateLabels();
  if(ONLINE&&Net&&entered){
    if(typeof Net.syncRoomChannel==="function")
      Net.syncRoomChannel(); /* 回大廳：退出房頻道 */
    Net.trackPresence();
    Net.sendPos(true);
  }
  SFX.pop();
  roomTiming("exit-room-scene",performance.now()-timingT0);
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  return true;
}
/* 登出／被踢／通行證失效／背景驗證失敗：畫面房間狀態
   一律回到大廳。所在房間紀錄由呼叫端決定：登出／被踢
   清除（leaveToEntry），背景驗證失敗保留給同身分手動
   登入還原，換身分登入時核對不上自動清除。 */
function resetPersonalRoom(){
  if(isVisitingRoom()) notifyLeaveVisit(currentRoomOwnerUid());
  visitStayAllowed=false;
  visitRoomState=null; visitScene=null; visitOwnerName="";
  if(!inPersonalRoom()){
    hallSaved=null; roomSaved=null;
    if(typeof syncChatScene==="function") syncChatScene();
    return;
  }
  clearMyInteractions();
  roomMode="hall";
  applySceneSet(HALL_SCENE);
  if(hallSaved) restoreMe(hallSaved);
  hallSaved=null; roomSaved=null;
  myRoomLocked=false; roomLockPending=false;
  myRoomEpoch=0; knownRoomEpochs.clear();
  myRoomState=createPersonalRoomState(null);
  roomScene=ROOM_SCENE;
  syncRoomChrome();
  applyView(null);
}
/* 別人的 presence 粗狀態變了（大廳／個人房）：
   他不在我的場景了就收掉與他的互動（攻擊／
   抓人／被抓／被甩），角色由 charVisibleInScene 隱藏，
   在線名單只標粗狀態；他進來我的房間不用收，房頻道
   presence／位置事件會讓他出現。 */
function onRemoteRoomChange(c,prevValue){
  if(!c) return;
  if(isVisitingRoom()&&c.uid
     &&c.uid===currentRoomOwnerUid()
     &&prevValue!=="hall"&&c.roomValue==="hall")
    connToast("主人"+c.name+"回大廳了，你還可以繼續參觀個人房");
  if(charVisibleInScene(c)) return;
  /* s143：他離開我的場景，抓取權威釋放——我抓著他時
     直接清掉（沒送 drop，他回來 pos 要能套用）；他抓
     著別人時進寬限後恢復，不凍結被抓者位置 */
  if(c.grabAuth&&c.grabAuth.holderId===myNetId())
    c.grabAuth=null;
  chars.forEach(x=>{
    if(x.grabAuth&&x.grabAuth.holderId===c.id
      &&x.grabAuth.until===Infinity)
      x.grabAuth.until=Date.now()+4000;
  });
  if(atkChase&&atkChase.target===c) cancelChase();
  if(me.atkTarget===c) cancelAttack();
  if(sceneDrag&&sceneDrag.mode==="grab"&&sceneDrag.char===c){
    c.grabbed=false; c.tilt=0;
    tween(c,{sx:1,sy:1},.25);
    dropChar(c,true);
    sceneDrag=null;
    sceneEl.classList.remove("grabbing-char","panning");
  }
  if(victimThrow&&victimThrow.attacker===c){
    victimThrow=null; me.thrownBy=null; me.grabbed=false;
    dropChar(me,false);
  }
  if(me.grabbedByRemote===c.id){
    me.grabbedByRemote=null; me.grabbed=false; me.grabPos=null;
    dropChar(me,false);
  }
  for(let i=projectiles.length-1;i>=0;i--)
    if(projectiles[i].target===c) projectiles.splice(i,1);
  if(selectedChar===c){ selectedChar=null; hidePops(); }
}
$("#roomLockBtn").onclick=()=>{ ac(); toggleRoomLock(); };
/* s142：參觀中點「離開」開小選單，自己選回我的房間
   或回大廳。兩條都走既有場景切換（enterPersonalRoom／
   exitPersonalRoom：leaveSceneSnapshot 不覆蓋大廳快照、
   finishSceneSwitch／exit 同步 s141 房頻道退舊房＋
   presence＋位置，在線人數隨 presence 更新）。
   選單是既有 .pop：點選單外（app-ui pointerdown）或
   Esc（app-actions panelOpen）都會關閉；按鈕 pointerdown
   擋冒泡，免得點外面關閉先跑、click 又把選單重開，
   再點一次按鈕就能收起。 */
$("#myRoomBtn").addEventListener("pointerdown",e=>{
  e.stopPropagation();
});
$("#myRoomBtn").onclick=()=>{
  if(!isVisitingRoom()) return;
  const pop=$("#visitLeavePop"); if(!pop) return;
  ac();
  if(pop.classList.contains("show")){
    closeVisitLeavePop(); SFX.pop(); return;
  }
  hidePops();
  const r=$("#myRoomBtn").getBoundingClientRect();
  placePop(pop,r.left+r.width/2,r.top);
  $("#myRoomBtn").setAttribute("aria-expanded","true");
  SFX.pop();
};
$$("#visitLeavePop [data-leave]").forEach(b=>b.onclick=()=>{
  if(!isVisitingRoom()){ closeVisitLeavePop(); return; }
  const dest=b.dataset.leave;
  hidePops(); closeVisitLeavePop();
  ac();
  if(dest==="my-room") enterPersonalRoom();
  else if(dest==="hall") exitPersonalRoom();
});
$("#roomBtn").onclick=()=>{
  if(!inHall()) return;
  ac();
  if(inPersonalRoom()) exitPersonalRoom();
  else enterPersonalRoom();
};
syncRoomChrome();
