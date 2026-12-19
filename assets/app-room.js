/* 聊聊基地 — app-room.js（單人房＋參觀，載入順序見 index.html，勿調換）
   大廳工具列「個人房」→ 切到自己的單人房：與大廳同一套
   F01–F65 新圖檔，個人房家具（F07–F11、F30–F37）＋部分
   大廳家具以固定種子隨機放置（randomRoomFItems），地板
   地板 F45–F48 與雙色牆紙 F61–F65 種子隨機挑選、地毯與壁掛隨機位置。
   舊家具／舊裝飾繪製已全數刪除，只剩 F 圖檔。
   參觀：在線名單點別人的「參觀」→ 進他的個人房走動，訪客
   不能動家具，房主擺放拖曳即時廣播給訪客看。
   房間狀態以 owner 為單位、整份可序列化；碰撞／支撐／繪製
   都由 items 資料衍生。presence room 值："hall"／
   "room:<ownerUid>"。進個人房不中斷聊天連線與通知。
   所在房間存同分頁 sessionStorage，重新整理留在原房間。 */
"use strict";

/* ================= 房間狀態（owner 單位、可序列化） ================= */
function createPersonalRoomState(ownerUid){
  return {
    version:2,
    ownerUid:ownerUid||null,
    layout:"f-random-v1",
    spawn:{x:0.25,z:2.95},
    items:randomRoomFItems(),
  };
}
let myRoomState=createPersonalRoomState(null);
function serializePersonalRoomState(){
  return JSON.parse(JSON.stringify(myRoomState));
}

/* 由房間狀態衍生碰撞面／實體／家具繪製清單。
   大廳與個人房共用同一套走動／碰撞／尋路／人物繪製，
   切換時把 SURFACES／SOLIDS／FURNITURE 的內容整組換掉
   （陣列本身是 const，只換內容），大廳邏輯不用改。 */
function buildRoomScene(state){
  const surfaces=[], solids=[], furniture=[];
  state.items.forEach(item=>{
    /* 支撐／碰撞由 app-scene.js 的 itemSurfaces/itemSolids 統一
       衍生：rot 四方向旋轉時中心偏移與長寬互換自動處理 */
    surfaces.push(...itemSurfaces(item));
    solids.push(...itemSolids(item));
    furniture.push({d:itemDepth(item),rect:itemRect(item),h:item.h,
      f:()=>{ drawF2Item(item); }});
  });
  return {surfaces,solids,furniture,dims:PERSONAL_ROOM};
}
const HALL_SCENE={surfaces:SURFACES.slice(),solids:SOLIDS.slice(),
  furniture:FURNITURE.slice(),dims:HALL_ROOM};
let roomScene=buildRoomScene(myRoomState);
function applySceneSet(set){
  /* 尺寸跟著場景一起換：大廳 17.16、個人房 13.2（佈置不變），
     碰撞／尋路／抓人丟人邊界／fit 平移縮放都讀 ROOM */
  ROOM=set.dims;
  SURFACES.length=0; SURFACES.push(...set.surfaces);
  SOLIDS.length=0; SOLIDS.push(...set.solids);
  FURNITURE.length=0; FURNITURE.push(...set.furniture);
}

/* ================= 模式與 presence 通用值 ================= */
let roomMode="hall"; /* "hall" | "room"（自己房）| "visit"（參觀別人房） */
let hallSaved=null;  /* 進房前的大廳位置／視角／聊天開合 */
let roomSaved=null;  /* 自己房內位置／視角（同一次登入內記住） */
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
    const v={mode:roomMode,
      letter:myIdentity.letter||prev.letter||null,
      uid:myIdentity.uid||prev.uid||null,
      ownerUid:roomMode==="visit"?currentRoomOwnerUid():null,
      ownerName:roomMode==="visit"?visitOwnerName:null,
      pos:inPersonalRoom()
        ?{x:+me.pos.x.toFixed(2),z:+me.pos.z.toFixed(2)}:null,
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

/* ================= 個人房場景繪製（原創家具，扁平等角） ================= */
function drawRoomBackground(){
  /* 與大廳同一套中性鼠尾草灰底＋平台投影 */
  const g=ctx.createRadialGradient(viewW/2,viewH*.3,60,
    viewW/2,viewH*.55,Math.max(viewW,viewH)*.85);
  g.addColorStop(0,"#f4f6f0"); g.addColorStop(.55,"#e9ede6");
  g.addColorStop(1,"#d8dfd2");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  const [px,py]=P(0,-ROOM.thick,0);
  const sg=ctx.createRadialGradient(px,py+ROOM.x*.42*S,10,px,py+ROOM.x*.42*S,ROOM.x*1.5*S);
  sg.addColorStop(0,"rgba(70,85,95,.20)"); sg.addColorStop(1,"rgba(70,85,95,0)");
  ctx.fillStyle=sg;
  ctx.beginPath(); ctx.ellipse(px,py+ROOM.x*.42*S,ROOM.x*1.5*S,ROOM.x*.5*S,0,0,Math.PI*2);
  ctx.fill();
  [[viewW*.8,viewH*.22,"rgba(170,215,245,.18)"],[viewW*.18,viewH*.3,"rgba(255,240,205,.16)"]]
  .forEach(([gx,gy,col])=>{
    const lg=ctx.createRadialGradient(gx,gy,4,gx,gy,Math.min(viewW,viewH)*.42);
    lg.addColorStop(0,col); lg.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=lg; ctx.fillRect(0,0,viewW,viewH);
  });
}
function drawRoomWalls(){
  const {x:X,z:Z,wall:H}=ROOM;
  /* 牆體（厚度＋可換牆面）與大廳共用 drawWallShell */
  drawWallShell(()=>{
    const [lx,ly]=P(-1.2,3.2,-2.4);
    const g=ctx.createRadialGradient(lx,ly,10,lx,ly,S*7);
    g.addColorStop(0,"rgba(255,240,205,.20)");
    g.addColorStop(1,"rgba(255,240,205,0)");
    ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  });
  /* 護牆板板線已由雙色牆紙畫出（F62／F53） */
  drawRoomWallDecor();
}
function drawRoomWallDecor(){
  /* 壁掛只用 F54–F60 新圖檔，隨機位置（ROOM_WALL_ITEMS） */
  ROOM_WALL_ITEMS.forEach(it=>
    drawWallF2(it.side,it.pos,it.v0,it.w,it.h,it.f2));
}
function drawRoomFloor(){
  const {x:X,z:Z,thick:T}=ROOM;
  const pl=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pl.addColorStop(0,"#a98a68"); pl.addColorStop(1,"#8a6f52");
  poly([P(-X-WALL_THICK,0,Z),P(X,0,Z),P(X,-T,Z),P(-X-WALL_THICK,-T,Z)],pl);
  const pr=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pr.addColorStop(0,"#9a7c5c"); pr.addColorStop(1,"#7d6247");
  poly([P(X,0,-Z-WALL_THICK),P(X,0,Z),P(X,-T,Z),P(X,-T,-Z-WALL_THICK)],pr);
  [.35,.68].forEach(t=>{
    seg(...P(-X-WALL_THICK,-T*t,Z),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.35)");
    seg(...P(X,-T*t,-Z-WALL_THICK),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.4)");
  });
  seg(...P(-X-WALL_THICK,0,Z),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,-Z-WALL_THICK),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(-X-WALL_THICK,-T,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(X,-T,-Z-WALL_THICK),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(-X-WALL_THICK,0,Z),...P(-X-WALL_THICK,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,-Z-WALL_THICK),...P(X,-T,-Z-WALL_THICK),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  /* 平台奶油收邊＋側面木紋 */
  poly([P(-X-WALL_THICK,-.02,Z),P(X,-.02,Z),P(X,-.13,Z),P(-X-WALL_THICK,-.13,Z)],"#fbfaf6");
  poly([P(X,-.02,-Z-WALL_THICK),P(X,-.02,Z),P(X,-.13,Z),P(X,-.13,-Z-WALL_THICK)],"#eef0e4");
  _seed=999;
  for(let i=0;i<11;i++){
    const x=-X+srand()*2*X, y=-.2-srand()*(T-.28);
    seg(...P(x,y,Z),...P(x+.7+srand()*.9,y,Z),Math.max(.8,S*.016),
        "rgba(110,69,37,.35)");
    const z=-Z+srand()*2*Z;
    seg(...P(X,y,z),...P(X,y,z+.7+srand()*.9),Math.max(.8,S*.016),
        "rgba(90,55,28,.38)");
  }
  /* 地板整片換 F47 魚骨拼（tex 鋪滿，圖未載入用底色） */
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  poly(corners,"#c9a878");
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  drawFloorTex(ROOM_FLOOR_TEX,3.4);
  const fl=ctx.createLinearGradient(P(-X,0,-Z)[0],P(-X,0,-Z)[1],
                                    P(X,0,Z)[0],P(X,0,Z)[1]);
  fl.addColorStop(0,"rgba(255,246,223,.18)");
  fl.addColorStop(.55,"rgba(255,255,255,0)");
  fl.addColorStop(1,"rgba(65,84,108,.14)");
  poly(corners,fl);
  const [cx,cy]=P(-.4,0,-.6);
  const breathe=.14+.03*Math.sin(ambientT*.6+1);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*7.4);
  g.addColorStop(0,"rgba(255,240,205,"+breathe+")");
  g.addColorStop(1,"rgba(255,240,205,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* 地毯 F17／F41／F42 隨機位置，只用新圖檔 */
  ROOM_RUGS.forEach(rg=>drawRugF2(rg.f2,rg.x,rg.z,rg.w,rg.d));
  if(markerObj.alpha>0){
    const [mx,my]=P(markerObj.x,markerObj.y||0,markerObj.z);
    const rr=(.34+Math.sin(elapsed*8)*.045)*S;
    ctx.globalAlpha=markerObj.alpha;
    ctx.beginPath(); ctx.ellipse(mx,my,rr*1.225,rr*.707,0,0,Math.PI*2);
    ctx.strokeStyle="#ffd166"; ctx.lineWidth=Math.max(2,S*.05); ctx.stroke();
    ctx.globalAlpha=1;
  }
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
  if(v){ zoom=v.zoom; pan.x=v.panX; pan.y=v.panY;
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
  if(sup.h===0) me.placedOn=null;
  me.surface=sup;
}
function syncRoomBtn(){
  const b=$("#roomBtn"); if(!b) return;
  const inRoom=inPersonalRoom();
  b.innerHTML='<i data-lucide="'+(inRoom?"sofa":"bed-double")+'"></i>'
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
  if(title) title.textContent=isVisitingRoom()
    ?"聊聊基地-參觀・"+(visitOwnerName||"朋友")+"的房間・"
    :inRoom?"聊聊基地-個人房・":"聊聊基地-大廳・";
  sceneEl.setAttribute("aria-label",isVisitingRoom()
    ?"扁平向量等角個人房（參觀中）：點地板走動，方向鍵移動，"
      +"拖曳空白處移動房間，滾輪縮放，雙擊置中；參觀中不能動主人的家具"
    :inRoom
    ?"扁平向量等角個人房：臥室與書房，點地板走動，方向鍵移動，"
      +"抓起自己可放到床或書桌上，拖曳空白處移動房間，滾輪縮放，雙擊置中"
    :"扁平向量等角客廳：拖曳空白處移動大廳，點地板走動，抓起人物可放到桌椅上，右鍵點人物開選單，滾輪縮放，雙擊置中。鍵盤攻擊自動鎖定最近的人：Z 巴頭、X 踹人、C 丟大便、V 抓起來甩一圈丟出去");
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
  if(typeof placeMode!=="undefined"&&placeMode
     &&typeof exitPlaceMode==="function") exitPlaceMode(false);
  clearMyInteractions();
  settleMe();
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
  restoreMe({pos:{x:ok?pos.x:sp.x,y:0,z:ok?pos.z:sp.z},
    faceX:0,faceY:1,face:1,placedOn:null});
  /* 站的位置若被家具佔了，挪到旁邊空地板 */
  if(floorBlockedAt(me.pos.x,me.pos.z)){
    const p=nearestFloorSpot(me.pos.x,me.pos.z);
    me.pos.x=p.x; me.pos.z=p.z;
    me.surface=supportAt(p.x,p.z);
  }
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
  /* 進房首繪先套上次已知擺放快取（跟大廳一樣），
     不管房間剛重建、早就建好、或 uid 還在背景驗證
     （用房間紀錄的 uid 認快取）：畫出個人房之前套完，
     不得先畫預設狀態再跳成擺好的樣子。 */
  if(typeof placeApplyOwnLastKnown==="function")
    placeApplyOwnLastKnown(uid);
  roomScene=buildRoomScene(myRoomState);
  roomMode="room";
  visitRoomState=null; visitScene=null; visitOwnerName="";
  applySceneSet(roomScene);
  if(opts.pos) spawnInRoom(myRoomState,opts.pos);
  else if(roomSaved) restoreMe(roomSaved);
  else spawnInRoom(myRoomState);
  finishSceneSwitch(roomSaved?roomSaved.view:null);
  saveRoomScene();
  if(!opts.restore) showBubble(me,"回自己的房間休息一下 🛏️",2200);
  return true;
}
/* 參觀別人的個人房：房間狀態以房主為單位重建，套房主雲端
   擺放（快取先套、再向雲端抓最新一份）；只能走動，
   不能擺放（app-place.js 擋），主人擺放中即時看得到。 */
function enterVisitRoom(ownerUid,ownerName,opts){
  opts=opts||{};
  if(!inHall()||!ownerUid) return false;
  if(myIdentity.uid&&ownerUid===myIdentity.uid)
    return enterPersonalRoom(opts);
  if(isVisitingRoom()&&currentRoomOwnerUid()===ownerUid)
    return false;
  leaveSceneSnapshot();
  visitRoomState=createPersonalRoomState(ownerUid);
  if(typeof placeApplyRoomPlacementTo==="function")
    placeApplyRoomPlacementTo(visitRoomState,ownerUid);
  visitScene=buildRoomScene(visitRoomState);
  visitOwnerName=String(ownerName||"朋友").slice(0,12);
  roomMode="visit";
  applySceneSet(visitScene);
  spawnInRoom(visitRoomState,opts.pos);
  finishSceneSwitch(null);
  saveRoomScene();
  if(!opts.restore){
    showBubble(me,"來參觀"+visitOwnerName+"的房間 👋",2400);
    connToast("參觀中：可以自由走動，不能動主人的家具；"
      +"主人擺放時你會即時看到");
  }
  if(!opts.deferFetch
     &&typeof placeFetchRoomPlacement==="function")
    placeFetchRoomPlacement(ownerUid);
  return true;
}
/* 重新整理首繪還原：存下的登入 letter 對上就先進原房間
   畫面（背景驗證還沒完成，不連線、不抓雲端），驗證失敗
   returnToEntry 會回大廳；成功後 restoreRoomSceneAfterLogin
   再核 uid 並補抓擺放。 */
function restoreRoomSceneEarly(saved){
  const v=readRoomScene();
  if(!v||v.mode==="hall"||!saved||v.letter!==saved.letter)
    return false;
  if(v.mode==="room"){
    if(v.uid) myRoomState.ownerUid=v.uid;
    return enterPersonalRoom({restore:true,pos:v.pos});
  }
  return enterVisitRoom(v.ownerUid,v.ownerName,
    {restore:true,pos:v.pos,deferFetch:true});
}
/* 登入完成（enterLobby、連線前）核對並完成還原：身分
   對不上就清除紀錄回大廳；已在原房間就補 owner／抓房主
   擺放；手動登入（沒走首繪還原）就在這裡進原房間。
   連線在這之後建立，presence 一開始就報正確的房間。 */
function restoreRoomSceneAfterLogin(){
  const v=readRoomScene();
  if(!v||v.mode==="hall") return;
  if((v.letter&&v.letter!==myIdentity.letter)
     ||(v.uid&&myIdentity.uid&&v.uid!==myIdentity.uid)){
    clearRoomScene();
    if(inPersonalRoom()) resetPersonalRoom();
    return;
  }
  if(v.mode==="room"){
    if(inOwnRoom()){
      if(myIdentity.uid
         &&myRoomState.ownerUid!==myIdentity.uid){
        myRoomState.ownerUid=myIdentity.uid;
      }
      /* 首繪還原時 uid 還沒到、可能還沒套到自己快取：
         登入一完成立刻套上次擺放，不等雲端讀回才跳 */
      if(typeof placeApplyOwnLastKnown==="function"
         &&placeApplyOwnLastKnown(myIdentity.uid)
         &&typeof placeRebuild==="function")
        placeRebuild();
      saveRoomScene();
    }else enterPersonalRoom({restore:true,pos:v.pos});
  }else if(v.mode==="visit"){
    if(myIdentity.uid&&v.ownerUid===myIdentity.uid){
      enterPersonalRoom({restore:true,pos:v.pos});
    }else if(isVisitingRoom()
             &&currentRoomOwnerUid()===v.ownerUid){
      saveRoomScene();
      if(typeof placeFetchRoomPlacement==="function")
        placeFetchRoomPlacement(v.ownerUid);
    }else{
      if(inPersonalRoom()) resetPersonalRoom();
      enterVisitRoom(v.ownerUid,v.ownerName,
        {restore:true,pos:v.pos});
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
  const view=hallSaved?hallSaved.view:null;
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
  roomScene=buildRoomScene(myRoomState);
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
    connToast("主人"+c.name+"回大廳了，你還可以繼續參觀");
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
  /* 擺放模式中切換房間：先取消擺放（不保存），避免快照套錯房間 */
  if(typeof placeMode!=="undefined"&&placeMode) exitPlaceMode(false);
  if(inPersonalRoom()) exitPersonalRoom();
  else enterPersonalRoom();
};
syncRoomChrome();
