/* 聊聊基地 — app-room.js（個人房＋參觀，載入順序見 index.html，勿調換）
   大廳工具列「個人房」→ 切到自己的個人房（溫馨臥室／書房，
   同專案扁平等角畫風、原創家具），可點地板走動、方向鍵、
   碰撞避家具、縮放／平移／雙擊回預設完整入鏡，名字與狀態
   泡泡保留；工具列「返回大廳」回大廳並恢復大廳位置、視角
   與聊天面板開合狀態。
   參觀：在線名單點別人的「參觀」→ 進他的個人房走動（presence
   room 值指向房主 uid），房主與其他訪客都在同一間看得到、
   位置即時同步；訪客不能動家具（app-place.js 擋），房主
   擺放中的拖曳過程即時廣播給訪客看。房間右前方留了一塊
   空地（圓毯）給之後擴充（寵物／生命樹／商城尚未做）。
   房間結構：
   - 房間狀態以 owner 為單位、整份可序列化（純資料、無函數）：
     createPersonalRoomState(ownerUid) 回傳 {version, ownerUid,
     layout, spawn, rug, items:[{id,kind,x,z,w,d,h,depth,
     surfaces,extraSolids,...}]}；碰撞面／實體／家具繪製都由
     這份資料衍生（kind 對應 ROOM_DRAWERS 的繪製函數），之後
     訪客同步只要把 owner 的這份狀態傳過來重建，不用重寫房間。
   - presence 的 room 欄位用通用值：大廳 "hall"、個人房
     "room:<ownerUid>"（訪客也指向房主 uid）。別人在個人房
     時大廳看不到他的角色（仍算在線，在線名單標示「個人房」
     ／「參觀中」並給「參觀」按鈕）；同一個 room 值的人
     互相看得到、位置廣播只在同場景之間處理。
   進個人房不中斷聊天連線與通知：只是隱藏大廳聊天面板與
   輸入列（未讀／系統通知照常，未讀數掛在「返回大廳」上），
   造型／背包／個人資料／通知鈴鐺／Esc 偽裝在房內照常可用。
   浮動 PiP 在個人房顯示個人房內容（無大廳聊天），回原頁
   路徑不變。
   所在房間存同分頁 sessionStorage（綁身分證 letter/uid）：
   重新整理與自動更新重載都留在原房間（自己房／參觀房，
   含站的位置），不跳回大廳；登出／被踢清除，換一張
   身分證登入不還原別人的場景。 */
"use strict";

/* ================= 房間狀態（owner 單位、可序列化） ================= */
function createPersonalRoomState(ownerUid){
  return {
    version:1,
    ownerUid:ownerUid||null,
    layout:"bedroom-study-v1",
    spawn:{x:0.25,z:2.95},
    rug:{x:0.1,z:0.15,w:5.7,d:4.9},
    items:[
      {id:"bed",kind:"bed",svg:"img-bed",x:-5.35,z:-3.55,w:2.3,d:3.9,h:0.78,depth:-8.9,rot:0,baseRot:0,
       material:"wood",color:"#c98a4b",
       colors:{blanket:"#8fc7a8",throw:"#f49a4e",pillow:"#fffaf0",pillow2:"#f8c9d4"},
       surfaces:[{name:"床",h:0.78}]},
      {id:"nightstand",kind:"nightstand",svg:"nightstand",x:-3.92,z:-5.95,w:0.8,d:0.9,
       h:0.72,depth:-9.87,rot:0,material:"wood",color:"#d29a58",surfaces:[{name:"床頭櫃",h:0.72}]},
      {id:"dresser",kind:"dresser",svg:"dresser",x:-2.2,z:-6.08,w:2.6,d:1.0,h:1.55,
       depth:-8.28,rot:0,material:"wood",color:"#d8a35f",surfaces:[{name:"梳妝櫃",h:1.55}]},
      {id:"bookshelf",kind:"bookshelf",svg:"room-bookshelf",x:-6.15,z:1.15,w:0.7,d:2.7,h:2.75,
       depth:-5.0,rot:0,material:"wood",color:"#c98a4b",surfaces:[{name:"書架頂部",h:2.75}]},
      {id:"reading-chair",kind:"readingChair",svg:"reading-chair",x:-4.75,z:3.85,w:1.3,d:1.3,
       h:1.25,depth:-0.9,rot:0,material:"fabric",
       colors:{body:"#f49a4e",cushion:"#ffb37a",back:"#ffc493"},
       surfaces:[
         {name:"扶手椅靠背",h:1.25,dx:-0.47,dz:0,w:0.36,d:1.3},
         {name:"扶手椅扶手",h:0.95,dx:0,dz:-0.52,w:1.3,d:0.26},
         {name:"扶手椅扶手",h:0.95,dx:0,dz:0.52,w:1.3,d:0.26},
         {name:"扶手椅座面",h:0.72,dx:0.12,dz:0,w:0.85,d:0.8}]},
      {id:"side-table",kind:"sideTable",svg:"side-table-glass",x:-3.35,z:2.75,w:0.84,d:0.84,
       h:0.64,depth:-0.6,rot:0,variant:"glass",
       surfaces:[{name:"邊几",shape:"disc",h:0.64,r:0.42}]},
      {id:"desk",kind:"desk",svg:"desk",x:2.9,z:-5.9,w:3.2,d:1.2,h:0.92,depth:-3.0,rot:0,
       material:"wood",color:"#d8a35f",
       surfaces:[{name:"書桌",h:0.92}]},
      {id:"desk-chair",kind:"deskChair",svg:"desk-chair",x:2.9,z:-4.45,w:1.0,d:1.1,
       h:1.05,depth:-1.55,rot:0,material:"fabric",
       colors:{body:"#f29a3e",cushion:"#ffb35c"},
       surfaces:[
         {name:"椅背",h:1.05,dx:0,dz:0.42,w:1.0,d:0.26},
         {name:"椅座",h:0.58,dx:0,dz:-0.08,w:0.92,d:0.78}]},
      {id:"floor-lamp",kind:"floorLamp",svg:"floor-lamp-pink",x:5.35,z:-4.95,w:0.52,d:0.52,
       h:1.9,depth:0.4,rot:0,surfaces:[],
       extraSolids:[{name:"落地燈",shape:"disc",h:1.9,r:0.26}]},
      {id:"plant-front-left",kind:"plant",x:-5.8,z:5.85,scale:1.2,
       pot:"#e08a5f",depth:0.05,rot:0,svg:"plant-pink",
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.62,r:0.27}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.35,r:0.46}]},
      {id:"plant-front-right",kind:"plant",x:5.85,z:5.75,scale:1.05,
       pot:"#9dbb8f",depth:11.6,rot:0,svg:"plant-lavender",
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.56,r:0.25}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.3,r:0.44}]},
      {id:"plant-desk-side",kind:"plant",x:5.85,z:-4.15,scale:0.95,
       pot:"#f2e3c2",depth:1.7,rot:0,svg:"plant-blue",
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.52,r:0.24}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.25,r:0.42}]},
      {id:"pouf-rose",kind:"pouf",x:1.65,z:3.85,color:"#f49a4e",depth:5.5,rot:0,svg:"pouf-pink",
       surfaces:[{name:"坐墩",shape:"disc",h:0.42,r:0.38}]},
      {id:"pouf-mint",kind:"pouf",x:-1.85,z:4.75,color:"#8fc79a",depth:2.9,rot:0,svg:"pouf-blue",
       surfaces:[{name:"坐墩",shape:"disc",h:0.42,r:0.38}]},
    ],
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
      f:()=>{ if(!drawFurnitureSVG(item)) ROOM_DRAWERS[item.kind](item); }});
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
  /* 與大廳同一套暖奶油底＋平台投影（參考圖） */
  const g=ctx.createRadialGradient(viewW/2,viewH*.3,60,
    viewW/2,viewH*.55,Math.max(viewW,viewH)*.85);
  g.addColorStop(0,"#fdf6e7"); g.addColorStop(.55,"#f7ead0");
  g.addColorStop(1,"#ecd9b8");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  const [px,py]=P(0,-ROOM.thick,0);
  const sg=ctx.createRadialGradient(px,py+ROOM.x*.42*S,10,px,py+ROOM.x*.42*S,ROOM.x*1.5*S);
  sg.addColorStop(0,"rgba(120,80,40,.20)"); sg.addColorStop(1,"rgba(120,80,40,0)");
  ctx.fillStyle=sg;
  ctx.beginPath(); ctx.ellipse(px,py+ROOM.x*.42*S,ROOM.x*1.5*S,ROOM.x*.5*S,0,0,Math.PI*2);
  ctx.fill();
  [[viewW*.8,viewH*.22,"rgba(170,215,245,.20)"],[viewW*.18,viewH*.3,"rgba(255,205,130,.16)"]]
  .forEach(([gx,gy,col])=>{
    const lg=ctx.createRadialGradient(gx,gy,4,gx,gy,Math.min(viewW,viewH)*.42);
    lg.addColorStop(0,col); lg.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=lg; ctx.fillRect(0,0,viewW,viewH);
  });
}
function drawRoomWalls(){
  const {x:X,z:Z,wall:H}=ROOM;
  const lg=ctx.createLinearGradient(0,P(0,H,0)[1],0,P(0,0,0)[1]);
  lg.addColorStop(0,"#fbeed3"); lg.addColorStop(1,"#f3dfba");
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,H,Z),P(-X,H,-Z)],lg);
  const rg=ctx.createLinearGradient(0,P(0,H,0)[1],0,P(0,0,0)[1]);
  rg.addColorStop(0,"#f6e3c2"); rg.addColorStop(1,"#ecd3a9");
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,H,-Z),P(-X,H,-Z)],rg);
  const [lx,ly]=P(-1.2,3.2,-2.4);
  const g=ctx.createRadialGradient(lx,ly,10,lx,ly,S*7);
  g.addColorStop(0,"rgba(255,205,150,.22)");
  g.addColorStop(1,"rgba(255,205,150,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,.24,Z),P(-X,.24,-Z)],"#c08a4a");
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,.24,-Z),P(-X,.24,-Z)],"#a9763e");
  seg(...P(-X,.24,Z),...P(-X,.24,-Z),Math.max(1.2,S*.03),"rgba(82,52,30,.45)");
  seg(...P(-X,.24,-Z),...P(X,.24,-Z),Math.max(1.2,S*.03),"rgba(82,52,30,.45)");
  seg(...P(-X,H,Z),...P(-X,H,-Z),Math.max(1.4,S*.035),"rgba(82,52,30,.5)");
  seg(...P(-X,H,-Z),...P(X,H,-Z),Math.max(1.4,S*.035),"rgba(82,52,30,.5)");
  seg(...P(-X,H,-Z),...P(-X,0,-Z),Math.max(1.2,S*.03),"rgba(82,52,30,.35)");
  /* 牆面線板框＋踢腳板高光（與大廳同語言） */
  const panel=(wall,z0,x0,w)=>{
    wall(z0,x0,.52,()=>{
      ctx.strokeStyle="rgba(175,130,80,.32)";
      ctx.lineWidth=Math.max(1,S*.024);
      ctx.beginPath(); ctx.roundRect(0,0,w,3.05,.06); ctx.stroke();
      ctx.strokeStyle="rgba(255,250,238,.5)";
      ctx.beginPath(); ctx.roundRect(.07,.07,w-.14,2.91,.05); ctx.stroke();
    });
  };
  panel(wallL,-X+.04,-6.1,2.9); panel(wallL,-X+.04,-2.8,2.9);
  panel(wallL,-X+.04,.5,2.9);   panel(wallL,-X+.04,3.8,2.5);
  panel(wallR,-Z+.04,-6.1,2.6); panel(wallR,-Z+.04,4.9,1.5);
  seg(...P(-X,.26,Z),...P(-X,.26,-Z),Math.max(1,S*.02),"rgba(255,240,210,.65)");
  seg(...P(-X,.26,-Z),...P(X,.26,-Z),Math.max(1,S*.02),"rgba(255,240,210,.55)");
  drawRoomWallDecor();
  drawRoomCeiling();
}
function drawRoomWallDecor(){
  /* 左牆：床頭上方兩幅小畫＋一串小燈泡 */
  wallL(-6.55,-4.95,2.25,()=>{
    wrect(0,0,1.05,1.3,"#a9763e",.03); wrect(.08,.08,.89,1.14,"#fdf3e0");
    const g=ctx.createLinearGradient(0,.08,0,1.22);
    g.addColorStop(0,"#f7c8c8"); g.addColorStop(1,"#f2a65a");
    ctx.fillStyle=g; ctx.fillRect(.08,.08,.89,1.14);
    wcirc(.52,.82,.2,"#fdf0d5");
    ctx.fillStyle="#7a5a8a"; ctx.beginPath(); ctx.moveTo(.08,.08);
    ctx.quadraticCurveTo(.45,.5,.97,.18); ctx.lineTo(.97,.08);
    ctx.closePath(); ctx.fill();
  });
  wallL(-6.55,-3.55,2.5,()=>{
    wrect(0,0,.8,.95,"#c9bce8",.03); wrect(.07,.07,.66,.81,"#eef4fb");
    wcirc(.4,.58,.16,"#eec25e");
    ctx.strokeStyle="#8fc7dd"; ctx.lineWidth=.045; ctx.lineCap="round";
    ctx.beginPath(); ctx.moveTo(.12,.28);
    ctx.quadraticCurveTo(.3,.42,.48,.28);
    ctx.quadraticCurveTo(.62,.16,.7,.3); ctx.stroke();
  });
  /* 小燈串：沿左牆垂三段，燈泡呼吸 */
  wallL(-6.52,-6.1,3.55,()=>{
    const cols=["#ffd166","#f2a0a8","#8fc7dd","#a8d8a8"];
    for(let segI=0;segI<3;segI++){
      const u0=segI*1.55, u1=u0+1.55;
      ctx.beginPath(); ctx.moveTo(u0,0);
      ctx.quadraticCurveTo((u0+u1)/2,-.42,u1,0);
      ctx.strokeStyle="rgba(110,80,60,.65)"; ctx.lineWidth=.025;
      ctx.stroke();
      for(let i=1;i<6;i++){
        const t=i/6, u=u0+(u1-u0)*t;
        const v=-.42*2*t*(1-t)*2*.5-.06;
        const tw=.65+.35*Math.sin(ambientT*2.2+segI*2+i*1.7);
        ctx.globalAlpha=.55+.45*tw;
        wcirc(u,v,.055,cols[(segI+i)%4]);
        ctx.globalAlpha=.18*tw;
        wcirc(u,v,.11,cols[(segI+i)%4]);
        ctx.globalAlpha=1;
      }
    }
  });
  /* 右牆：梳妝櫃上方層架（書＋小盆栽） */
  wallR(-6.52,-3.35,2.3,()=>{
    const cols=["#e2607a","#8fc7dd","#eec25e","#a8d8b8","#8a7fd6"];
    _seed=77; let u=.05;
    for(let i=0;i<8;i++){ const w=.09+srand()*.05,h=.4+srand()*.16;
      wrect(u,.07,w,h,cols[i%5],.015); u+=w+.02; }
    const sway=Math.sin(ambientT*1.5+2)*.02;
    wcirc(1.72+sway,.24,.11,"#3e9b6a");
    wcirc(1.62+sway,.35,.08,"#57b47e");
    wcirc(1.82+sway,.36,.07,"#57b47e");
    wrect(1.64,.07,.17,.15,"#f0a8bc",.02);
    wrect(-.05,0,2.05,.07,"#a9763e",.02);
  });
  /* 右牆：書桌上方拱形大窗，藍天城市＋奶油窗簾（參考圖） */
  wallR(-6.54,1.3,1.15,()=>{ drawArchedWindow(3.25,2.75,5,"#f6e7c8"); });
  /* 右牆：小三角旗串（梳妝櫃與窗之間） */
  wallR(-6.52,-0.85,3.3,()=>{
    ctx.beginPath(); ctx.moveTo(0,0);
    ctx.quadraticCurveTo(1.05,-.34,2.1,0);
    ctx.strokeStyle="rgba(110,80,60,.6)"; ctx.lineWidth=.022;
    ctx.stroke();
    const cols=["#f2a0a8","#ffd166","#8fc7dd","#a8d8a8","#c9bce8"];
    for(let i=0;i<5;i++){
      const t=(i+.5)/5, u=2.1*t, v=-.34*2*t*(1-t);
      const sway=Math.sin(ambientT*1.4+i)*.02;
      ctx.beginPath();
      ctx.moveTo(u-.13,v); ctx.lineTo(u+.13,v);
      ctx.lineTo(u+sway,v-.3); ctx.closePath();
      ctx.fillStyle=cols[i]; ctx.fill();
    }
  });
}
function drawRoomCeiling(){
  /* 一盞紙燈籠吊燈＋一盆垂吊植物，稀疏不擋人 */
  const pendant=(x,z,drop,ph,scale)=>{
    const [ax,ay]=P(x,4.55,z);
    ctx.save(); ctx.translate(ax,ay);
    ctx.rotate(Math.sin(ambientT*.72+ph)*.03);
    const u=S*(scale||1), top=drop*S;
    const breathe=.5+.5*Math.sin(ambientT*.85+ph*2.1);
    const gr=u*(1.5+.25*breathe);
    const g=ctx.createRadialGradient(0,top+.4*u,2,0,top+.4*u,gr);
    g.addColorStop(0,"rgba(255,205,140,"+(.32+.2*breathe)+")");
    g.addColorStop(1,"rgba(255,205,140,0)");
    ctx.fillStyle=g; ctx.fillRect(-gr,top+.4*u-gr,gr*2,gr*2);
    seg(0,0,0,top,Math.max(1.2,S*.026),"rgba(96,68,40,.75)");
    circ(0,0,Math.max(2,S*.05),"#9e6b34");
    ell(0,top+.42*u,.52*u,.44*u,0,"#f7d9b8");
    ell(0,top+.42*u,.52*u,.44*u,0,"rgba(255,240,210,.35)");
    ctx.strokeStyle="rgba(180,120,70,.45)"; ctx.lineWidth=Math.max(1,S*.022);
    [-.28,-.14,0,.14,.28].forEach(dy=>{
      ctx.beginPath();
      ctx.ellipse(0,top+(.42+dy)*u,.52*u*Math.cos(dy*2.2),.1*u,0,
        Math.PI*.08,Math.PI*.92);
      ctx.stroke();
    });
    circ(0,top+.42*u,.12*u*(0.94+0.1*breathe),"#fff3d0");
    ctx.restore();
  };
  pendant(-0.9,-2.7,0.85,1.3,1.05);
  const [hx,hy]=P(3.9,4.5,-5.2);
  ctx.save(); ctx.translate(hx,hy);
  ctx.rotate(Math.sin(ambientT*.8+3)*.035);
  seg(0,0,0,.55*S,Math.max(1.2,S*.026),"rgba(96,68,40,.75)");
  rrect(-.2*S,.55*S,.4*S,.3*S,.06*S,"#f0a8bc");
  circ(0,.5*S,.24*S,"#57b47e"); circ(-.2*S,.62*S,.16*S,"#3e9b6a");
  circ(.2*S,.64*S,.15*S,"#6cb87a");
  [[-.24,1.15],[0,1.35],[.24,1.05]].forEach(([dx,len],i)=>{
    const bend=Math.sin(ambientT*.9+i*2)*.05*S;
    ctx.beginPath(); ctx.moveTo(dx*S,.78*S);
    ctx.quadraticCurveTo(dx*S+bend,len*.72*S,dx*S+bend*1.6,len*S);
    ctx.strokeStyle="rgba(62,120,76,.85)";
    ctx.lineWidth=Math.max(1.2,S*.028); ctx.lineCap="round"; ctx.stroke();
    for(let j=1;j<=4;j++){
      const t=j/4;
      ell(dx*S+bend*1.6*t*t+(j%2?1:-1)*.09*S,
        (.78+(len-.78)*t)*S,.06*S,.1*S,(j%2?1:-1)*.7,
        j%2?"#4d9a63":"#6cb87a");
    }
  });
  ctx.restore();
}
function drawRoomFloor(){
  const {x:X,z:Z,thick:T}=ROOM;
  const pl=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pl.addColorStop(0,"#c98a4b"); pl.addColorStop(1,"#a9763e");
  poly([P(-X,0,Z),P(X,0,Z),P(X,-T,Z),P(-X,-T,Z)],pl);
  const pr=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pr.addColorStop(0,"#b57f42"); pr.addColorStop(1,"#8f5f2e");
  poly([P(X,0,-Z),P(X,0,Z),P(X,-T,Z),P(X,-T,-Z)],pr);
  [.35,.68].forEach(t=>{
    seg(...P(-X,-T*t,Z),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.35)");
    seg(...P(X,-T*t,-Z),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.4)");
  });
  seg(...P(-X,0,Z),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,-Z),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(-X,-T,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(X,-T,-Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(X,0,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  /* 平台奶油收邊＋側面木紋 */
  poly([P(-X,-.02,Z),P(X,-.02,Z),P(X,-.13,Z),P(-X,-.13,Z)],"#f7ecd4");
  poly([P(X,-.02,-Z),P(X,-.02,Z),P(X,-.13,Z),P(X,-.13,-Z)],"#eedcba");
  _seed=999;
  for(let i=0;i<11;i++){
    const x=-X+srand()*2*X, y=-.2-srand()*(T-.28);
    seg(...P(x,y,Z),...P(x+.7+srand()*.9,y,Z),Math.max(.8,S*.016),
        "rgba(110,69,37,.35)");
    const z=-Z+srand()*2*Z;
    seg(...P(X,y,z),...P(X,y,z+.7+srand()*.9),Math.max(.8,S*.016),
        "rgba(90,55,28,.38)");
  }
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  const fg=ctx.createLinearGradient(P(-X,0,-Z)[0],P(-X,0,-Z)[1],P(X,0,Z)[0],P(X,0,Z)[1]);
  fg.addColorStop(0,"#e2ac66"); fg.addColorStop(.55,"#dda45e"); fg.addColorStop(1,"#d29a58");
  poly(corners,fg);
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  for(let i=0;i<18;i++){ const z=-Z+i*(2*Z/18);
    if(i%2) poly([P(-X,0,z),P(X,0,z),P(X,0,z+2*Z/18),P(-X,0,z+2*Z/18)],
      "rgba(255,226,170,.18)");
    else poly([P(-X,0,z),P(X,0,z),P(X,0,z+2*Z/18),P(-X,0,z+2*Z/18)],
      "rgba(160,105,50,.07)");
    seg(...P(-X,0,z),...P(X,0,z),Math.max(1,S*.026),"rgba(130,84,40,.45)");
  }
  _seed=777;
  for(let i=0;i<18;i++){ const z=-Z+i*(2*Z/18);
    for(let j=0;j<5;j++){ const x=-X+((i*3.1+j*2.7)%(2*X));
      seg(...P(x,0,z),...P(x,0,z+2*Z/18),Math.max(1,S*.022),
        "rgba(130,84,40,.4)"); }
    for(let j=0;j<6;j++){ const x=-X+srand()*2*X, zz=z+srand()*(2*Z/18);
      const a=P(x,0,zz),b=P(x+.5+srand()*.8,0,zz);
      seg(a[0],a[1],b[0],b[1],Math.max(.8,S*.015),
        "rgba(150,100,52,.32)"); }
  }
  /* 拱窗窗光斜灑書桌前地板 */
  const sun=ctx.createLinearGradient(...P(2.9,0,-6.4),...P(2.9,0,-1.6));
  sun.addColorStop(0,"rgba(255,240,195,.4)"); sun.addColorStop(1,"rgba(255,240,195,0)");
  poly([P(1.5,0,-6.45),P(4.35,0,-6.45),P(5.2,0,-1.6),P(2.2,0,-1.6)],sun);
  const [cx,cy]=P(-.4,0,-.6);
  const breathe=.14+.03*Math.sin(ambientT*.6+1);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*7.4);
  g.addColorStop(0,"rgba(255,214,160,"+breathe+")");
  g.addColorStop(1,"rgba(255,214,160,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* 主地毯：編織菱格圖案（與大廳共用 drawWovenRug） */
  const r=(currentRoomState()||myRoomState).rug;
  drawWovenRug(r.x-r.w/2,r.x+r.w/2,r.z-r.d/2,r.z+r.d/2,99);
  /* 床邊長毯＋右前方圓毯：同圖案語言 */
  poly([P(-4.05,0,-5.5),P(-3.15,0,-5.5),P(-3.15,0,-1.9),P(-4.05,0,-1.9)],"#f7ecd4");
  poly([P(-3.92,0,-5.35),P(-3.28,0,-5.35),P(-3.28,0,-2.05),P(-3.92,0,-2.05)],
    "rgba(143,199,221,.55)");
  const [qx,qy]=P(4.15,0,3.9);
  ell(qx,qy,1.55*1.225*S,1.55*.707*S,0,"#f7ecd4");
  ell(qx,qy,1.2*1.225*S,1.2*.707*S,0,"rgba(143,199,154,.55)");
  ell(qx,qy,.82*1.225*S,.82*.707*S,0,"rgba(244,154,78,.45)");
  ctx.beginPath(); ctx.ellipse(qx,qy,1.55*1.225*S,1.55*.707*S,0,0,Math.PI*2);
  ctx.strokeStyle="rgba(82,52,30,.4)"; ctx.lineWidth=Math.max(1.2,S*.03); ctx.stroke();
  if(markerObj.alpha>0){
    const [mx,my]=P(markerObj.x,markerObj.y||0,markerObj.z);
    const rr=(.34+Math.sin(elapsed*8)*.045)*S;
    ctx.globalAlpha=markerObj.alpha;
    ctx.beginPath(); ctx.ellipse(mx,my,rr*1.225,rr*.707,0,0,Math.PI*2);
    ctx.strokeStyle="#ffd166"; ctx.lineWidth=Math.max(2,S*.05); ctx.stroke();
    ctx.globalAlpha=1;
  }
}

/* 家具繪製：kind → 整件插圖，吃房間狀態裡的 item 資料
   （rot 四方向、material／color 與大廳同一套系統）。
   之後商城／開放參觀新增 kind，在這裡加繪製即可。 */
const ROOM_DRAWERS={
  bed(it){
    /* 整件床：淺木床架＋床頭／床尾板，床墊、被子、枕頭全部
       收在床架邊界內、互相咬合（局部座標 u 橫向、v 床頭(-)→床尾(+)） */
    const {x,z,w,d,rot}=it, col=it.colors;
    const [fw,fd]=rotSize(w,d,rot);
    groundShadow(x,z,fw,fd);
    localBox(x,z,rot,0,0,w,d,.42,it.color,"wood");                    /* 床架 */
    localBox(x,z,rot,0,0,w-.14,d-.14,.36,"#fffaf0","fabric",.42);    /* 床墊 */
    localBox(x,z,rot,0,-d/2+.14,w,.28,1.5,shade(it.color,.92),"wood"); /* 床頭板 */
    localBox(x,z,rot,0,d/2-.1,w,.2,.88,shade(it.color,.92),"wood");    /* 床尾板 */
    /* 被子靠床尾六成、摺邊壓在頭端；芥末黃毯巾橫搭床尾 */
    localBox(x,z,rot,0,d*.155,w-.1,d*.565,.18,col.blanket,"fabric",.72);
    localBox(x,z,rot,0,-d*.1,w-.1,.32,.09,"#fffaf0","fabric",.84);
    localBox(x,z,rot,0,d*.38,w-.16,.5,.07,col.throw,"fabric",.9);
    /* 枕頭兩顆貼著床頭板、底面落在床墊上（.78） */
    localBox(x,z,rot,-w*.24,-d/2+.7,w*.42,.76,.2,col.pillow,"fabric",.78);
    localBox(x,z,rot,w*.24,-d/2+.7,w*.42,.76,.2,col.pillow2,"fabric",.78);
    /* 小熊玩偶坐在右枕上（枕面 .98），腳下接觸陰影 */
    const [bx,by]=localPoint(x,z,rot,w*.26,-d/2+.78,.98);
    ell(bx,by+.3*S,.2*S,.07*S,0,"rgba(160,110,90,.25)");
    circ(bx-.16*S,by-.34*S,.11*S,"#d9a06b");
    circ(bx+.16*S,by-.34*S,.11*S,"#d9a06b");
    circ(bx-.16*S,by-.34*S,.055*S,"#f2ddc0");
    circ(bx+.16*S,by-.34*S,.055*S,"#f2ddc0");
    circ(bx,by-.22*S,.2*S,"#e3b183");
    ell(bx,by+.08*S,.2*S,.24*S,0,"#e3b183");
    ell(bx,by+.1*S,.12*S,.15*S,0,"#f7e8d0");
    circ(bx-.07*S,by-.24*S,.028*S,"#4a3520");
    circ(bx+.07*S,by-.24*S,.028*S,"#4a3520");
    ell(bx,by-.15*S,.07*S,.05*S,0,"#f7e8d0");
    circ(bx,by-.17*S,.025*S,"#8a5a3c");
  },
  nightstand(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.08,.1,()=>{
      wrect(0,0,it.w-.16,.42,"#c08a4a",.02);
      wcirc((it.w-.16)/2,.21,.035,"#9e6b34");
    });
    /* 藤編小檯燈在櫃面右前角、底座落在櫃面 */
    const [lx,ly]=P(it.x+.17,it.h,it.z+.16);
    ell(lx,ly,.15*S,.055*S,0,"#6e4525");
    seg(lx,ly-.02*S,lx,ly-.42*S,.045*S,"#c08a4a");
    const breathe=.5+.5*Math.sin(ambientT*.9+2);
    const gr=S*(1.05+.25*breathe);
    const g=ctx.createRadialGradient(lx,ly-.55*S,3,lx,ly-.55*S,gr);
    g.addColorStop(0,"rgba(255,214,140,"+(.32+.2*breathe)+")");
    g.addColorStop(1,"rgba(255,214,140,0)");
    ctx.fillStyle=g; ctx.fillRect(lx-gr,ly-.55*S-gr,gr*2,gr*2);
    poly([[lx-.2*S,ly-.42*S],[lx+.2*S,ly-.42*S],
          [lx+.28*S,ly-.72*S],[lx-.28*S,ly-.72*S]],"#dba45f");
    ctx.strokeStyle="rgba(150,105,55,.45)"; ctx.lineWidth=Math.max(1,S*.016);
    [.5,.6].forEach(yy=>{ ctx.beginPath();
      ctx.ellipse(lx,ly-yy*S,.24*S,.05*S,0,Math.PI*.08,Math.PI*.92); ctx.stroke(); });
    ell(lx,ly-.72*S,.28*S,.07*S,0,"#fdf0d5");
  },
  dresser(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.12,.14,()=>{
      for(let rI=0;rI<2;rI++) for(let cI=0;cI<3;cI++){
        wrect(cI*.8,rI*.62,.68,.5,"#c98a4b",.02);
        wcirc(cI*.8+.34,rI*.62+.25,.035,"#9e6b34");
      }
    });
    const [vx,vy]=P(it.x-.85,it.h,it.z);
    rrect(vx-.07*S,vy-.3*S,.14*S,.3*S,.04*S,"#8fc7dd");
    ell(vx-.02*S,vy-.2*S,.035*S,.1*S,-.3,"rgba(255,255,255,.5)");
    const sway=Math.sin(ambientT*1.7)*.02*S;
    circ(vx+sway,vy-.42*S,.1*S,"#f0a8bc");
    circ(vx-.12*S+sway,vy-.34*S,.08*S,"#f8c9d4");
    circ(vx+.12*S+sway,vy-.34*S,.08*S,"#e58aa5");
    circ(vx+sway,vy-.42*S,.04*S,"#eec25e");
    const [fx,fy]=P(it.x+.15,it.h,it.z-.1);
    ctx.save(); ctx.translate(fx,fy); ctx.rotate(-.06);
    rrect(-.22*S,-.52*S,.44*S,.52*S,.03*S,"#a9763e");
    rrect(-.17*S,-.47*S,.34*S,.42*S,.02*S,"#fdf0f3");
    circ(0,-.3*S,.09*S,"#f2b183");
    poly([[-.17*S,-.47*S],[-.02*S,-.47*S],[-.1*S,-.05*S],[-.17*S,-.05*S]],
      "rgba(255,255,255,.35)");                                /* 相框玻璃反光 */
    ctx.restore();
    const [tx,ty]=P(it.x+.9,it.h,it.z+.08);
    rrect(tx-.28*S,ty-.16*S,.56*S,.16*S,.05*S,"#a8d8b8");
    rrect(tx-.24*S,ty-.3*S,.48*S,.14*S,.05*S,"#f8c9d4");
  },
  bookshelf(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallL(it.x+it.w/2+.01,it.z-it.d/2+.08,.12,()=>{
      wrect(0,0,it.d-.16,it.h-.24,"#9e6b34",.03);
      [.14,.95,1.76].forEach((base,row)=>{
        bookRow(.08,it.d-.4,base,2025+row*13,BOOK_COLS);
        wrect(.04,base-.07,it.d-.24,.07,"#c98a4b",.02);
      });
    });
    const [px,py]=P(it.x,it.h,it.z-.8);
    const sway=Math.sin(ambientT*1.4+1)*.02*S;
    rrect(px-.14*S,py-.24*S,.28*S,.24*S,.04*S,"#f0a8bc");
    circ(px+sway,py-.37*S,.17*S,"#6cb87a");
    circ(px-.15*S+sway,py-.29*S,.12*S,"#4d9a63");
    circ(px+.15*S+sway,py-.29*S,.12*S,"#4d9a63");
  },
  readingChair(it){
    /* 粉紅整件扶手椅（與大廳同一套畫法）：連體殼身、座墊嵌入、
       靠墊平貼，沒有浮起椅背或凸出座墊；尺寸同碰撞面 */
    drawOnePieceArmchair(it.x,it.z,it.rot,it.colors,
      {uBack:-.65,uFront:.65,halfD:.65,backH:1.25,armH:.95,seatH:.72});
  },
  sideTable(it){ /* 玻璃邊几＋金屬腳（glass／metal 材質） */
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.42*S,.16*S,0,"rgba(90,64,36,.16)");
    ell(bx,by-.02*S,.28*S,.1*S,0,"#6e4525");
    ell(bx-.08*S,by-.04*S,.11*S,.04*S,-.3,"rgba(255,255,255,.6)");
    seg(bx,by-.04*S,bx,by-.6*S,.075*S,"#c08a4a");
    seg(bx-.013*S,by-.04*S,bx-.013*S,by-.6*S,.02*S,"rgba(255,255,255,.7)");
    ell(bx,by-.62*S,.46*S,.18*S,0,"rgba(150,200,218,.48)");
    ell(bx,by-.65*S,.44*S,.17*S,0,"rgba(205,235,245,.52)");
    poly([[bx-.32*S,by-.76*S],[bx-.05*S,by-.8*S],[bx+.2*S,by-.56*S],[bx-.02*S,by-.53*S]],
      "rgba(255,255,255,.4)");
    ctx.beginPath(); ctx.ellipse(bx,by-.64*S,.45*S,.175*S,0,0,Math.PI*2);
    ctx.strokeStyle="rgba(255,255,255,.85)"; ctx.lineWidth=Math.max(1.2,S*.026); ctx.stroke();
    rrect(bx-.26*S,by-.74*S,.34*S,.09*S,.02*S,"#8fc7dd");
    rrect(bx+.1*S,by-.84*S,.2*S,.19*S,.05*S,"#fffaf0");
    drawSteam(bx+.2*S,by-.86*S,.65,.3);
  },
  desk(it){
    /* 淺木桌面＋金屬腳＋木抽屜櫃，整件組裝（局部座標同床） */
    const {x,z,w,d,h,rot}=it;
    const [fw,fd]=rotSize(w,d,rot);
    groundShadow(x,z,fw,fd);
    [[-w/2+.16,-d/2+.16],[w/2-.16,-d/2+.16],[-w/2+.16,d/2-.16]]
      .forEach(([u,v])=>localBox(x,z,rot,u,v,.1,.1,h-.12,"#c08a4a","metal",0));
    localBox(x,z,rot,w/2-.55,0,1.0,d-.14,h-.12,"#c98a4b","wood");
    wallR(z+d/2-.06,x+w/2-1.0,.12,()=>{
      wrect(.08,.34,.84,.3,"#c08a4a",.02);
      wrect(.08,0,.84,.3,"#c08a4a",.02);
      wcirc(.5,.49,.032,"#9e6b34"); wcirc(.5,.15,.032,"#9e6b34");
    });
    localBox(x,z,rot,0,0,w,d,.12,it.color,"wood",h-.12);
    const prop=(u,v)=>localPoint(x,z,rot,u,v,h);
    const [lx,ly]=prop(-.25,-.18);
    ell(lx,ly+.02*S,.52*S,.14*S,0,"rgba(90,64,36,.16)");
    ctx.save(); ctx.translate(lx,ly); ctx.rotate(-.04);
    rrect(-.5*S,-.78*S,1.0*S,.68*S,.06*S,"#5a4632");
    rrect(-.44*S,-.72*S,.88*S,.56*S,.04*S,"#eef6fb");
    rrect(-.44*S,-.72*S,.88*S,.13*S,.04*S,"#8fc7dd");
    [.42,.3,.36,.22].forEach((lw,i)=>
      rrect(-.36*S,(-.5+i*.11)*S,lw*S,.05*S,.02*S,"#c3d6e2"));
    circ(.3*S,-.34*S,.07*S,"#f0a8bc");
    poly([[-.4*S,-.72*S],[-.12*S,-.72*S],[-.3*S,-.16*S],[-.44*S,-.16*S]],
      "rgba(255,255,255,.32)");                                /* 螢幕玻璃反光 */
    poly([[-.55*S,0],[.55*S,0],[.42*S,.13*S],[-.42*S,.13*S]],"#6e4525");
    ctx.restore();
    const [bx,by]=prop(-1.25,.15);
    rrect(bx-.3*S,by-.1*S,.6*S,.1*S,.03*S,"#a8d8b8");
    rrect(bx-.26*S,by-.2*S,.52*S,.1*S,.03*S,"#f0a8bc");
    rrect(bx-.22*S,by-.29*S,.44*S,.09*S,.03*S,"#8fc7dd");
    const [mx,my]=prop(.55,.28);
    rrect(mx-.12*S,my-.22*S,.24*S,.22*S,.05*S,"#f8c9d4");
    ctx.beginPath(); ctx.arc(mx+.16*S,my-.11*S,.085*S,-1.2,1.2);
    ctx.strokeStyle="#f8c9d4"; ctx.lineWidth=.04*S; ctx.stroke();
    drawSteam(mx,my-.24*S,.7,.55);
    const [px,py]=prop(1.05,-.32);
    rrect(px-.11*S,py-.26*S,.22*S,.26*S,.04*S,"#eec25e");
    seg(px-.05*S,py-.24*S,px-.12*S,py-.48*S,.035*S,"#e58aa5");
    seg(px+.03*S,py-.24*S,px+.05*S,py-.52*S,.035*S,"#6fa8bc");
    seg(px+.08*S,py-.24*S,px+.16*S,py-.44*S,.035*S,"#6cb87a");
    /* 藤編桌燈（左端，暖光） */
    const [dx,dy]=prop(-1.42,-.35);
    ell(dx,dy,.16*S,.06*S,0,"#6e4525");
    seg(dx,dy,dx+.22*S,dy-.62*S,.042*S,"#c08a4a");
    const breathe=.5+.5*Math.sin(ambientT*.85+4);
    const gr=S*(1.15+.25*breathe);
    const g=ctx.createRadialGradient(dx+.3*S,dy-.7*S,3,dx+.3*S,dy-.7*S,gr);
    g.addColorStop(0,"rgba(255,214,140,"+(.28+.18*breathe)+")");
    g.addColorStop(1,"rgba(255,214,140,0)");
    ctx.fillStyle=g; ctx.fillRect(dx+.3*S-gr,dy-.7*S-gr,gr*2,gr*2);
    poly([[dx+.08*S,dy-.58*S],[dx+.52*S,dy-.58*S],
          [dx+.42*S,dy-.88*S],[dx+.18*S,dy-.88*S]],"#dba45f");
    ctx.strokeStyle="rgba(150,105,55,.45)"; ctx.lineWidth=Math.max(1,S*.016);
    [.66,.76].forEach(yy=>{ ctx.beginPath();
      ctx.ellipse(dx+.3*S,dy-yy*S,.2*S,.045*S,0,Math.PI*.08,Math.PI*.92); ctx.stroke(); });
    ell(dx+.3*S,dy-.58*S,.22*S,.06*S,0,"#fdf0d5");
  },
  deskChair(it){
    /* 芥末黃整件殼椅＋金屬底座（與大廳同一套畫法） */
    drawOnePieceDeskChair(it.x,it.z,it.rot,it.colors);
  },
  floorLamp(it){ drawFloorLamp(it.x,it.z,1,"#ffcf8a"); },
  plant(it){ plant(it.x,it.z,it.scale||1,it.pot||"#f0a8bc"); },
  pouf(it){ pouf(it.x,it.z,it.color||"#f0a8bc"); },
};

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
    /* 套回自己本機／雲端那份擺放（換裝置／換身分證都正確） */
    if(typeof placeApplyOwnLocal==="function") placeApplyOwnLocal();
    if(typeof placeApplyOwnCached==="function") placeApplyOwnCached();
    roomScene=buildRoomScene(myRoomState);
    roomSaved=null;
  }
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
