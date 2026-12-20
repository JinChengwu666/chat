/* 聊聊基地 — app-room.js（單人房＋參觀，載入順序見 index.html，勿調換）
   大廳工具列「個人房」→ 切到自己的單人房：單人房 3D 場景（Three.js 建模，家具固定）＋隱形碰撞資料，
   與大廳同一套走動／碰撞／尋路／人物圖層。
   參觀：在線名單點別人的「參觀」→ 進他的個人房走動，
   所有人的單人房都是同一張場景圖。
   presence room 值："hall"／"room:<ownerUid>"。進個人房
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
/* inPersonalRoom＝不在大廳（自己房或參觀中）：隱藏聊天、
   擋大廳攻擊／抓人等既有判斷都照這個語意走；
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
/* presence 的 room 欄位：大廳 "hall"、個人房 "room:<ownerUid>"
   （參觀時指向房主）。uid 還沒拿到（背景驗證中／demo）先用
   自己的 client id，連線建立時 payload 會以當下 uid 重算。 */
function presenceRoomValue(){
  if(!inPersonalRoom()) return "hall";
  return "room:"+(currentRoomOwnerUid()||MY_ID);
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
   人；我在自己房／參觀時，畫自己＋同一個 room 值的人
   （房主與其他訪客互相看得到，NPC 只在大廳）。 */
function charVisibleInScene(c){
  if(!inPersonalRoom()) return !c.inRoom;
  return !!c.isMe
    ||(!!c.remote&&c.roomValue===presenceRoomValue());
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
/* 切換前把大廳互動收乾淨：跟隨／攻擊／抓人／被抓／被甩／
   飛行中的大便都不帶進個人房（也不帶回大廳）。 */
function clearMyInteractions(){
  cancelFollow(false);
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
  /* 浮動小視窗標題跟著房間走，未讀數由 refreshUnreadBadge 維護 */
  if(floatWin&&!floatWin.closed&&typeof refreshUnreadBadge==="function")
    refreshUnreadBadge();
}
/* 切換場景前收尾：關彈窗、收互動、安頓自己，並把離開的
   場景快照存好（大廳→hallSaved、自己房→roomSaved；
   參觀離開不存位置，hallSaved 保留原來那份）。 */
function leaveSceneSnapshot(){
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
  saveRoomScene();
  if(!opts.restore) showBubble(me,"回自己的個人房休息一下 🛋️",2200);
  return true;
}
/* 參觀別人的個人房：同一張單人房場景圖，自由走動。 */
function enterVisitRoom(ownerUid,ownerName,opts){
  opts=opts||{};
  if(!inHall()||!ownerUid) return false;
  if(myIdentity.uid&&ownerUid===myIdentity.uid)
    return enterPersonalRoom(opts);
  if(isVisitingRoom()&&currentRoomOwnerUid()===ownerUid)
    return false;
  leaveSceneSnapshot();
  visitRoomState=createPersonalRoomState(ownerUid);
  visitScene=ROOM_SCENE;
  roomMode="visit";
  applySceneSet(visitScene);
  spawnInRoom(visitRoomState,opts.pos);
  if(validSceneView(opts.view)){
    sceneViews.visit=opts.view; persistSceneViews(); }
  finishSceneSwitch(opts.view||sceneViewFor("visit"));
  saveRoomScene();
  if(!opts.restore){
    showBubble(me,"來參觀"+visitOwnerName+"的個人房 👋",2400);
    connToast("參觀中：可以自由走動；"
      +"房間裡的家具都固定好了");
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
    }else{
      if(inPersonalRoom()) resetPersonalRoom();
      enterVisitRoom(v.ownerUid,v.ownerName,
        {restore:true,pos:v.pos,view:v.view});
    }
  }
}
function exitPersonalRoom(){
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
    Net.trackPresence();
    Net.sendPos(true);
  }
  SFX.pop();
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  return true;
}
/* 登出／被踢／通行證失效／背景驗證失敗：畫面房間狀態
   一律回到大廳。所在房間紀錄由呼叫端決定：登出／被踢
   清除（leaveToEntry），背景驗證失敗保留給同身分手動
   登入還原，換身分登入時核對不上自動清除。 */
function resetPersonalRoom(){
  visitRoomState=null; visitScene=null; visitOwnerName="";
  if(!inPersonalRoom()){
    hallSaved=null; roomSaved=null;
    return;
  }
  clearMyInteractions();
  roomMode="hall";
  applySceneSet(HALL_SCENE);
  if(hallSaved) restoreMe(hallSaved);
  hallSaved=null; roomSaved=null;
  myRoomState=createPersonalRoomState(null);
  roomScene=ROOM_SCENE;
  syncRoomChrome();
  applyView(null);
}
/* 別人的 presence room 值變了：他不在我的場景了就收掉與
   他的互動（跟隨／攻擊／抓人／被抓／被甩），角色由
   charVisibleInScene 隱藏，在線名單照常標示；他進來我的
   房間（參觀）則不用收，位置廣播會讓他出現。 */
function onRemoteRoomChange(c,prevValue){
  if(!c) return;
  if(isVisitingRoom()&&c.uid
     &&c.uid===currentRoomOwnerUid()
     &&prevValue===presenceRoomValue()
     &&c.roomValue!==presenceRoomValue())
    connToast("主人"+c.name+"回大廳了，你還可以繼續參觀個人房");
  if(charVisibleInScene(c)) return;
  if(followTarget===c) cancelFollow(true);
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
$("#roomBtn").onclick=()=>{
  if(!inHall()) return;
  ac();
  if(inPersonalRoom()) exitPersonalRoom();
  else enterPersonalRoom();
};
syncRoomChrome();
