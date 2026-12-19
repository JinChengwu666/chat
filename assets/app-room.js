/* 聊聊基地 — app-room.js（個人房第一版，載入順序見 index.html，勿調換）
   大廳工具列「個人房」→ 切到自己的個人房（溫馨臥室／書房，
   同專案扁平等角畫風、原創家具），只有自己的角色，可點地板
   走動、方向鍵、碰撞避家具、縮放／平移／雙擊回預設完整入鏡，
   名字與狀態泡泡保留；工具列「返回大廳」回大廳並恢復大廳
   位置、視角與聊天面板開合狀態。

   本版不開放參觀／拜訪，也沒有寵物／生命樹／妖獸／商城，
   房間右前方留了一塊空地（圓毯）給之後擴充。為之後的開放
   參觀預留的結構：
   - 房間狀態以 owner 為單位、整份可序列化（純資料、無函數）：
     createPersonalRoomState(ownerUid) 回傳 {version, ownerUid,
     layout, spawn, rug, items:[{id,kind,x,z,w,d,h,depth,
     surfaces,extraSolids,...}]}；碰撞面／實體／家具繪製都由
     這份資料衍生（kind 對應 ROOM_DRAWERS 的繪製函數），之後
     訪客同步只要把 owner 的這份狀態傳過來重建，不用重寫房間。
   - presence 的 room 欄位用通用值：大廳 "hall"、個人房
     "room:<ownerUid>"。別人在個人房時大廳看不到他的角色
     （仍算在線，在線名單標示「個人房」）；之後開放參觀時
     訪客的 room 值指向房主 uid 即可分辨在哪間房。
   進個人房不中斷聊天連線與通知：只是隱藏大廳聊天面板與
   輸入列（未讀／系統通知照常，未讀數掛在「返回大廳」上），
   造型／背包／個人資料／通知鈴鐺／Esc 偽裝在房內照常可用。
   浮動 PiP 在個人房顯示個人房內容（無大廳聊天），回原頁
   路徑不變。 */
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
      {id:"bed",kind:"bed",x:-5.35,z:-3.7,w:2.3,d:3.9,h:0.78,depth:-9.05,
       surfaces:[{name:"床",h:0.78}]},
      {id:"nightstand",kind:"nightstand",x:-3.75,z:-5.55,w:0.95,d:0.95,
       h:0.72,depth:-9.3,surfaces:[{name:"床頭櫃",h:0.72}]},
      {id:"dresser",kind:"dresser",x:-3.4,z:-6.05,w:2.6,d:1.0,h:1.55,
       depth:-9.45,surfaces:[{name:"梳妝櫃",h:1.55}]},
      {id:"bookshelf",kind:"bookshelf",x:-6.15,z:1.15,w:0.7,d:2.7,h:2.75,
       depth:-5.0,surfaces:[{name:"書架頂部",h:2.75}]},
      {id:"reading-chair",kind:"readingChair",x:-4.75,z:3.85,w:1.3,d:1.3,
       h:1.25,depth:-0.9,
       surfaces:[
         {name:"扶手椅靠背",h:1.25,dx:-0.47,dz:0,w:0.36,d:1.3},
         {name:"扶手椅扶手",h:0.95,dx:0,dz:-0.52,w:1.3,d:0.26},
         {name:"扶手椅扶手",h:0.95,dx:0,dz:0.52,w:1.3,d:0.26},
         {name:"扶手椅座面",h:0.72,dx:0.12,dz:0,w:0.85,d:0.8}]},
      {id:"side-table",kind:"sideTable",x:-3.35,z:2.75,w:0.84,d:0.84,
       h:0.64,depth:-0.6,
       surfaces:[{name:"邊几",shape:"disc",h:0.64,r:0.42}]},
      {id:"desk",kind:"desk",x:2.9,z:-5.9,w:3.2,d:1.2,h:0.92,depth:-3.0,
       surfaces:[{name:"書桌",h:0.92}]},
      {id:"desk-chair",kind:"deskChair",x:2.9,z:-4.45,w:1.0,d:1.1,
       h:1.05,depth:-1.55,
       surfaces:[
         {name:"椅背",h:1.05,dx:0,dz:0.42,w:1.0,d:0.26},
         {name:"椅座",h:0.58,dx:0,dz:-0.08,w:0.92,d:0.78}]},
      {id:"floor-lamp",kind:"floorLamp",x:5.15,z:-5.75,w:0.52,d:0.52,
       h:1.9,depth:-0.6,surfaces:[],
       extraSolids:[{name:"落地燈",shape:"disc",h:1.9,r:0.26}]},
      {id:"plant-front-left",kind:"plant",x:-5.8,z:5.85,scale:1.2,
       pot:"#c96f4a",depth:0.05,
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.62,r:0.27}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.35,r:0.46}]},
      {id:"plant-front-right",kind:"plant",x:5.85,z:5.75,scale:1.05,
       pot:"#7a6fd0",depth:11.6,
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.56,r:0.25}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.3,r:0.44}]},
      {id:"plant-desk-side",kind:"plant",x:5.85,z:-4.15,scale:0.95,
       pot:"#2e7d8a",depth:1.7,
       surfaces:[{name:"盆栽盆緣",shape:"disc",h:0.52,r:0.24}],
       extraSolids:[{name:"盆栽",shape:"disc",h:1.25,r:0.42}]},
      {id:"pouf-rose",kind:"pouf",x:1.65,z:3.85,color:"#e8a0a8",depth:5.5,
       surfaces:[{name:"坐墩",shape:"disc",h:0.42,r:0.38}]},
      {id:"pouf-mint",kind:"pouf",x:-1.85,z:4.75,color:"#8ecae6",depth:2.9,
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
function roomSurfaceOf(item,sf){
  const cx=item.x+(sf.dx||0), cz=item.z+(sf.dz||0);
  if(sf.shape==="disc")
    return _disc(sf.name,sf.h,item.depth,cx,cz,sf.r);
  const w=sf.w||item.w, d=sf.d||item.d;
  return _rect(sf.name,sf.h,item.depth,
    cx-w/2,cx+w/2,cz-d/2,cz+d/2);
}
function buildRoomScene(state){
  const surfaces=[], solids=[], furniture=[];
  state.items.forEach(item=>{
    (item.surfaces||[]).forEach(sf=>{
      const s=roomSurfaceOf(item,sf);
      surfaces.push(s);
      if(sf.name!=="盆栽盆緣") solids.push(s);
    });
    (item.extraSolids||[]).forEach(sf=>
      solids.push(roomSurfaceOf(item,sf)));
    furniture.push({d:item.depth,f:()=>ROOM_DRAWERS[item.kind](item)});
  });
  return {surfaces,solids,furniture};
}
const HALL_SCENE={surfaces:SURFACES.slice(),solids:SOLIDS.slice(),
  furniture:FURNITURE.slice()};
let roomScene=buildRoomScene(myRoomState);
function applySceneSet(set){
  SURFACES.length=0; SURFACES.push(...set.surfaces);
  SOLIDS.length=0; SOLIDS.push(...set.solids);
  FURNITURE.length=0; FURNITURE.push(...set.furniture);
}

/* ================= 模式與 presence 通用值 ================= */
let roomMode="hall"; /* "hall" | "room"（自己的所在處） */
let hallSaved=null;  /* 進房前的大廳位置／視角／聊天開合 */
let roomSaved=null;  /* 房內位置／視角（同一次登入內記住） */
function inPersonalRoom(){ return roomMode==="room"; }
/* presence 的 room 欄位：大廳 "hall"、個人房 "room:<ownerUid>"。
   uid 還沒拿到（背景驗證中／demo）先用自己的 client id，
   連線建立時 payload 會以當下 uid 重算。 */
function presenceRoomValue(){
  if(!inPersonalRoom()) return "hall";
  const owner=myRoomState.ownerUid||myIdentity.uid||MY_ID;
  return "room:"+owner;
}
/* 在個人房時 presence 的 x/z 報大廳保存位置：別人（與舊版）
   看到的是我離開大廳前的位置，角色本身由 room 值隱藏；
   回大廳時 sendPos 會立刻同步真正位置。 */
function presenceXY(){
  if(inPersonalRoom()&&hallSaved)
    return {x:hallSaved.pos.x,z:hallSaved.pos.z};
  return {x:me.pos.x,z:me.pos.z};
}
/* 這個角色現在該不該畫在場景裡：我在個人房只畫自己；
   我在大廳時不畫在個人房的人（本版不開放參觀，
   之後訪客同步再放寬這裡）。 */
function charVisibleInScene(c){
  return inPersonalRoom()?!!c.isMe:!c.inRoom;
}

/* ================= 個人房場景繪製（原創家具，扁平等角） ================= */
function drawRoomBackground(){
  /* 臥室／書房的暖色底：蜜桃光暈 into 淡紫灰，與大廳的
     sage 綠區分，但同一個專案的淺色扁平語言 */
  const g=ctx.createRadialGradient(viewW/2,viewH*.14,60,
    viewW/2,viewH*.55,Math.max(viewW,viewH)*.85);
  g.addColorStop(0,"#fdf3e7"); g.addColorStop(.55,"#f3e6e4");
  g.addColorStop(1,"#e3d9e8");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  const horizon=viewH*.76;
  const wg=ctx.createLinearGradient(0,0,0,horizon);
  wg.addColorStop(0,"rgba(255,255,255,.42)");
  wg.addColorStop(1,"rgba(216,190,205,.16)");
  ctx.fillStyle=wg; ctx.fillRect(0,0,viewW,horizon);
  ctx.fillStyle="rgba(150,115,140,.06)";
  for(let x=46;x<viewW;x+=92) ctx.fillRect(x,0,2,horizon);
  ctx.fillStyle="rgba(214,182,158,.42)";
  ctx.fillRect(0,horizon,viewW,viewH-horizon);
  seg(0,horizon,viewW,horizon,3,"rgba(120,85,80,.16)");
  [viewW*.08,viewW*.92].forEach(gx=>{
    const sg=ctx.createRadialGradient(gx,viewH*.3,4,gx,viewH*.3,
      Math.min(viewW,viewH)*.34);
    sg.addColorStop(0,"rgba(255,196,150,.22)");
    sg.addColorStop(1,"rgba(255,196,150,0)");
    ctx.fillStyle=sg; ctx.fillRect(0,0,viewW,viewH);
  });
  _seed=4321;
  const starN=isSmallScreen()?30:58;
  for(let i=0;i<starN;i++){
    const x=srand()*viewW,y=srand()*viewH,r=srand()*1.6+.5;
    ctx.globalAlpha=(.04+srand()*.08)
      *(0.65+0.35*Math.sin(ambientT*1.2+i*2.11));
    circ(x,y,r,"#c2a3bb");
  }
  ctx.globalAlpha=1;
}
function drawRoomWalls(){
  const {x:X,z:Z,wall:H}=ROOM;
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,H,Z),P(-X,H,-Z)],"#e9cdc2"); /* 左牆蜜桃 */
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,H,-Z),P(-X,H,-Z)],"#dcc8de"); /* 右牆淡紫 */
  const [lx,ly]=P(-1.2,3.2,-2.4);
  const g=ctx.createRadialGradient(lx,ly,10,lx,ly,S*7);
  g.addColorStop(0,"rgba(255,205,150,.24)");
  g.addColorStop(1,"rgba(255,205,150,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,.22,Z),P(-X,.22,-Z)],"#c9a294");
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,.22,-Z),P(-X,.22,-Z)],"#b7a0bd");
  seg(...P(-X,H,Z),...P(-X,H,-Z),3,"rgba(255,255,255,.55)");
  seg(...P(-X,H,-Z),...P(X,H,-Z),3,"rgba(255,255,255,.45)");
  drawRoomWallDecor();
  drawRoomCeiling();
}
function drawRoomWallDecor(){
  /* 左牆：床頭上方兩幅小畫＋一串小燈泡 */
  wallL(-6.55,-4.95,2.25,()=>{
    wrect(0,0,1.05,1.3,"#8a5a33",.03); wrect(.08,.08,.89,1.14,"#fdf3e0");
    const g=ctx.createLinearGradient(0,.08,0,1.22);
    g.addColorStop(0,"#f7c8c8"); g.addColorStop(1,"#f2a65a");
    ctx.fillStyle=g; ctx.fillRect(.08,.08,.89,1.14);
    wcirc(.52,.82,.2,"#fdf0d5");
    ctx.fillStyle="#7a5a8a"; ctx.beginPath(); ctx.moveTo(.08,.08);
    ctx.quadraticCurveTo(.45,.5,.97,.18); ctx.lineTo(.97,.08);
    ctx.closePath(); ctx.fill();
  });
  wallL(-6.55,-3.55,2.5,()=>{
    wrect(0,0,.8,.95,"#7a5a8a",.03); wrect(.07,.07,.66,.81,"#eef4fb");
    wcirc(.4,.58,.16,"#f2c14e");
    ctx.strokeStyle="#5da9c4"; ctx.lineWidth=.045; ctx.lineCap="round";
    ctx.beginPath(); ctx.moveTo(.12,.28);
    ctx.quadraticCurveTo(.3,.42,.48,.28);
    ctx.quadraticCurveTo(.62,.16,.7,.3); ctx.stroke();
  });
  /* 小燈串：沿左牆垂三段，燈泡呼吸 */
  wallL(-6.52,-6.1,3.55,()=>{
    const cols=["#ffd166","#f2a0a8","#8ecae6","#a8d8a8"];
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
  wallR(-6.52,-4.55,2.3,()=>{
    const cols=["#e2607a","#5da9c4","#f2c14e","#7dbb6a","#8a7fd6"];
    _seed=77; let u=.05;
    for(let i=0;i<8;i++){ const w=.09+srand()*.05,h=.4+srand()*.16;
      wrect(u,.07,w,h,cols[i%5],.015); u+=w+.02; }
    const sway=Math.sin(ambientT*1.5+2)*.02;
    wcirc(1.72+sway,.24,.11,"#3e9b6a");
    wcirc(1.62+sway,.35,.08,"#57b47e");
    wcirc(1.82+sway,.36,.07,"#57b47e");
    wrect(1.64,.07,.17,.15,"#e8a0a8",.02);
    wrect(-.05,0,2.05,.07,"#8a5a33",.02);
  });
  /* 右牆：書桌上方大窗，傍晚天空＋窗簾 */
  wallR(-6.54,1.3,1.42,()=>{
    const W=3.25,H=2.3;
    wrect(-.1,-.08,W+.2,H+.16,"#f3e2cc",.04);
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,"#3a4a7a"); g.addColorStop(.55,"#8a6a9a");
    g.addColorStop(1,"#f2a65a");
    ctx.save(); ctx.beginPath(); ctx.rect(0,0,W,H); ctx.clip();
    ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
    _seed=31;
    for(let i=0;i<42;i++){
      const sx=srand()*W, sy=H*.45+srand()*H*.55;
      ctx.globalAlpha=(.3+srand()*.7)
        *(0.45+0.55*Math.abs(Math.sin(ambientT*(.7+(i%5)*.23)+i*1.91)));
      wcirc(sx,sy,.013+srand()*.018,"#fff6d8");
    }
    ctx.globalAlpha=1;
    const mx=W-.62+Math.sin(ambientT*.05)*.06;
    const my=H-.5+Math.cos(ambientT*.04)*.04;
    const mg=ctx.createRadialGradient(mx,my,.05,mx,my,.58);
    mg.addColorStop(0,"rgba(253,240,213,.42)");
    mg.addColorStop(1,"rgba(253,240,213,0)");
    ctx.fillStyle=mg; ctx.fillRect(mx-.58,my-.58,1.16,1.16);
    wcirc(mx,my,.22,"#fdf0d5"); wcirc(mx-.1,my+.06,.185,"#4a5585");
    ctx.fillStyle="rgba(58,48,92,.85)"; ctx.beginPath();
    ctx.moveTo(0,0); ctx.quadraticCurveTo(.9,.42,1.8,.16);
    ctx.quadraticCurveTo(2.6,.4,W,.12); ctx.lineTo(W,0);
    ctx.closePath(); ctx.fill();
    ctx.restore();
    wrect(W/2-.035,0,.07,H,"#f3e2cc");
    wrect(0,H/2-.03,W,.06,"#f3e2cc");
    [[-.16,0],[W-.18,2.4]].forEach(([u,ph])=>{
      const sway=Math.sin(ambientT*1.05+ph)*.04;
      ctx.beginPath();
      ctx.moveTo(u,H+.02); ctx.lineTo(u+.34,H+.02);
      ctx.quadraticCurveTo(u+.32+sway,H*.5,u+.3+sway*1.6,-.04);
      ctx.lineTo(u+.04+sway*1.6,-.04);
      ctx.quadraticCurveTo(u+.02+sway,H*.5,u,H+.02);
      ctx.closePath(); ctx.fillStyle="#a8c8b8"; ctx.fill();
      ctx.strokeStyle="rgba(0,0,0,.14)"; ctx.lineWidth=.06;
      ctx.lineCap="round";
      ctx.beginPath(); ctx.moveTo(u+.17,H);
      ctx.quadraticCurveTo(u+.17+sway,H*.5,u+.18+sway*1.6,0);
      ctx.stroke();
    });
    wrect(-.24,H+.06,W+.48,.07,"#8a5a33",.03);
    wcirc(-.24,H+.1,.07,"#a9743f"); wcirc(W+.24,H+.1,.07,"#a9743f");
    const sway=Math.sin(ambientT*1.6)*.018;
    wrect(W-.78,-.16,.24,.16,"#e2607a",.03);
    wcirc(W-.66+sway,.06,.11,"#3e9b6a");
    wcirc(W-.77+sway,.14,.08,"#57b47e");
    wcirc(W-.55+sway,.15,.08,"#57b47e");
  });
  /* 右牆：小三角旗串（梳妝櫃與窗之間） */
  wallR(-6.52,-1.9,3.3,()=>{
    ctx.beginPath(); ctx.moveTo(0,0);
    ctx.quadraticCurveTo(1.05,-.34,2.1,0);
    ctx.strokeStyle="rgba(110,80,60,.6)"; ctx.lineWidth=.022;
    ctx.stroke();
    const cols=["#f2a0a8","#ffd166","#8ecae6","#a8d8a8","#c9b8e8"];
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
    circ(0,0,Math.max(2,S*.05),"#8a5a33");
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
  rrect(-.2*S,.55*S,.4*S,.3*S,.06*S,"#c96f4a");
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
  poly([P(-X,0,Z),P(X,0,Z),P(X,-T,Z),P(-X,-T,Z)],"#a06a42");
  poly([P(X,0,-Z),P(X,0,Z),P(X,-T,Z),P(X,-T,-Z)],"#87552f");
  seg(...P(-X,-T,Z),...P(X,-T,Z),2,"rgba(0,0,0,.18)");
  seg(...P(X,-T,Z),...P(X,-T,-Z),2,"rgba(0,0,0,.22)");
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  poly(corners,"#dca96f");
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  for(let i=0;i<18;i++){ const z=-Z+i*(2*Z/18);
    if(i%2) poly([P(-X,0,z),P(X,0,z),P(X,0,z+2*Z/18),P(-X,0,z+2*Z/18)],
      "rgba(255,226,180,.12)");
    seg(...P(-X,0,z),...P(X,0,z),Math.max(1,S*.028),
      "rgba(130,82,40,.45)");
  }
  _seed=777;
  for(let i=0;i<18;i++){ const z=-Z+i*(2*Z/18);
    for(let j=0;j<5;j++){ const x=-X+((i*3.1+j*2.7)%(2*X));
      seg(...P(x,0,z),...P(x,0,z+2*Z/18),Math.max(1,S*.024),
        "rgba(130,82,40,.4)"); }
    for(let j=0;j<6;j++){ const x=-X+srand()*2*X, zz=z+srand()*(2*Z/18);
      const a=P(x,0,zz),b=P(x+.5+srand()*.8,0,zz);
      seg(a[0],a[1],b[0],b[1],Math.max(.8,S*.016),
        "rgba(160,102,52,.32)"); }
  }
  const [cx,cy]=P(-.4,0,-.6);
  const breathe=.16+.035*Math.sin(ambientT*.6+1);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*7.4);
  g.addColorStop(0,"rgba(255,214,160,"+breathe+")");
  g.addColorStop(1,"rgba(255,214,160,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* 主地毯（房間狀態 rug）：玫瑰邊＋奶油內＋小圓點 */
  const r=myRoomState.rug;
  const rugPoly=(inset,fill)=>poly([
    P(r.x-r.w/2+inset,0,r.z-r.d/2+inset),
    P(r.x+r.w/2-inset,0,r.z-r.d/2+inset),
    P(r.x+r.w/2-inset,0,r.z+r.d/2-inset),
    P(r.x-r.w/2+inset,0,r.z+r.d/2-inset)],fill);
  rugPoly(0,"#c97b8a"); rugPoly(.22,"#e3a3ad"); rugPoly(.45,"#f7e8d8");
  _seed=99;
  for(let i=0;i<26;i++){
    const x=r.x-r.w/2+.7+srand()*(r.w-1.4);
    const z=r.z-r.d/2+.7+srand()*(r.d-1.4);
    const [px,py]=P(x,0,z);
    ell(px,py,.09*S,.045*S,0,i%2?"rgba(201,123,138,.4)"
      :"rgba(125,187,106,.35)");
  }
  /* 床邊長毯＋右前方預留空地的圓毯（之後放寵物／生命樹） */
  poly([P(-4.05,0,-5.5),P(-3.15,0,-5.5),P(-3.15,0,-1.9),P(-4.05,0,-1.9)],
    "rgba(168,200,184,.75)");
  poly([P(-3.92,0,-5.35),P(-3.28,0,-5.35),P(-3.28,0,-2.05),P(-3.92,0,-2.05)],
    "rgba(220,238,226,.8)");
  const [qx,qy]=P(4.15,0,3.9);
  ell(qx,qy,1.55*1.225*S,1.55*.707*S,0,"#b8a8d8");
  ell(qx,qy,1.25*1.225*S,1.25*.707*S,0,"#cdbfe6");
  ell(qx,qy,.9*1.225*S,.9*.707*S,0,"#e6def5");
  if(markerObj.alpha>0){
    const [mx,my]=P(markerObj.x,markerObj.y||0,markerObj.z);
    const rr=(.34+Math.sin(elapsed*8)*.045)*S;
    ctx.globalAlpha=markerObj.alpha;
    ctx.beginPath(); ctx.ellipse(mx,my,rr*1.225,rr*.707,0,0,Math.PI*2);
    ctx.strokeStyle="#ffd166"; ctx.lineWidth=Math.max(2,S*.05); ctx.stroke();
    ctx.globalAlpha=1;
  }
}

/* 家具繪製：kind → 繪製函數，吃房間狀態裡的 item 資料。
   之後開放參觀／換家具時，新增 kind 在這裡加繪製即可。 */
const ROOM_DRAWERS={
  bed(it){
    const {x,z,w,d}=it;
    box(x,z,w,d,.42,"#a9743f","#8a5a33","#96653a");            /* 床架 */
    box(x,z-w*0+0.02,w-.14,d-.14,.36,"#fdf6e9","#f0e2cc","#e8d8bc",.42); /* 床墊 */
    box(x,z-d/2+.14,w,.28,1.5,"#96653a","#7c4f2a","#8a5a33");  /* 床頭板 */
    box(x,z+d/2-.1,w,.2,.88,"#96653a","#7c4f2a","#8a5a33");    /* 床尾板 */
    /* 被子：蓋住靠床尾的六成，薄荷綠＋摺邊 */
    box(x,z+d*.17,w-.1,d*.62,.2,"#8fd0b8","#6fb89a","#7cc2a6",.74);
    box(x,z-d*.12,w-.1,.34,.1,"#fdf6e9","#f0e2cc","#e8d8bc",.86);
    /* 枕頭兩顆 */
    box(x-w*.24,z-d/2+.72,w*.42,.78,.2,"#ffffff","#f0e6d8","#e8dcc8",.78);
    box(x+w*.24,z-d/2+.72,w*.42,.78,.2,"#fff3f6","#f3dbe2","#eccfd8",.78);
    /* 小熊玩偶靠在枕邊 */
    const [bx,by]=P(x+w*.3,.98,z-d/2+1.25);
    circ(bx-.16*S,by-.34*S,.11*S,"#c98a5e");
    circ(bx+.16*S,by-.34*S,.11*S,"#c98a5e");
    circ(bx,by-.22*S,.2*S,"#d9a06b");
    ell(bx,by+.08*S,.2*S,.24*S,0,"#d9a06b");
    ell(bx,by+.1*S,.12*S,.15*S,0,"#f2ddc0");
    circ(bx-.07*S,by-.24*S,.028*S,"#4a3520");
    circ(bx+.07*S,by-.24*S,.028*S,"#4a3520");
    ell(bx,by-.15*S,.07*S,.05*S,0,"#f2ddc0");
  },
  nightstand(it){
    box(it.x,it.z,it.w,it.d,it.h,"#b9834c","#96653a","#a9743f");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.08,.1,()=>{
      wrect(0,0,it.w-.16,.42,"#8a5a33",.02);
      wcirc((it.w-.16)/2,.21,.035,"#f2c14e");
    });
    /* 小檯燈（暖光呼吸）＋書＋馬克杯 */
    const [lx,ly]=P(it.x-.18,it.h,it.z-.15);
    seg(lx,ly,lx,ly-.42*S,.05*S,"#7c5a38");
    const breathe=.5+.5*Math.sin(ambientT*.9+2);
    const gr=S*(1.05+.25*breathe);
    const g=ctx.createRadialGradient(lx,ly-.55*S,3,lx,ly-.55*S,gr);
    g.addColorStop(0,"rgba(255,214,140,"+(.34+.22*breathe)+")");
    g.addColorStop(1,"rgba(255,214,140,0)");
    ctx.fillStyle=g; ctx.fillRect(lx-gr,ly-.55*S-gr,gr*2,gr*2);
    poly([[lx-.2*S,ly-.42*S],[lx+.2*S,ly-.42*S],
          [lx+.28*S,ly-.72*S],[lx-.28*S,ly-.72*S]],"#f2d492");
    ell(lx,ly-.72*S,.28*S,.07*S,0,"#fdf0d5");
    const [bx,by]=P(it.x+.24,it.h,it.z+.18);
    rrect(bx-.2*S,by-.09*S,.4*S,.09*S,.02*S,"#8a7fd6");
    rrect(bx-.17*S,by-.17*S,.34*S,.08*S,.02*S,"#e2607a");
  },
  dresser(it){
    box(it.x,it.z,it.w,it.d,it.h,"#c49a68","#a97c4c","#b3895a");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.12,.14,()=>{
      for(let rI=0;rI<2;rI++) for(let cI=0;cI<3;cI++){
        wrect(cI*.8,rI*.62,.68,.5,"#a97c4c",.02);
        wcirc(cI*.8+.34,rI*.62+.25,.035,"#f2c14e");
      }
    });
    /* 檯面：小花瓶＋相框＋摺好的毛巾 */
    const [vx,vy]=P(it.x-.85,it.h,it.z);
    rrect(vx-.07*S,vy-.3*S,.14*S,.3*S,.04*S,"#4fb3a9");
    const sway=Math.sin(ambientT*1.7)*.02*S;
    circ(vx+sway,vy-.42*S,.1*S,"#f2a0a8");
    circ(vx-.12*S+sway,vy-.34*S,.08*S,"#f7c4cc");
    circ(vx+.12*S+sway,vy-.34*S,.08*S,"#e2607a");
    circ(vx+sway,vy-.42*S,.04*S,"#f2c14e");
    const [fx,fy]=P(it.x+.15,it.h,it.z-.1);
    ctx.save(); ctx.translate(fx,fy); ctx.rotate(-.06);
    rrect(-.22*S,-.52*S,.44*S,.52*S,.03*S,"#8a5a33");
    rrect(-.17*S,-.47*S,.34*S,.42*S,.02*S,"#fdeef2");
    circ(0,-.3*S,.09*S,"#f2a65a");
    ctx.restore();
    const [tx,ty]=P(it.x+.9,it.h,it.z+.08);
    rrect(tx-.28*S,ty-.16*S,.56*S,.16*S,.05*S,"#a8d8c8");
    rrect(tx-.24*S,ty-.3*S,.48*S,.14*S,.05*S,"#f7c4cc");
  },
  bookshelf(it){
    box(it.x,it.z,it.w,it.d,it.h,"#a97c4c","#8a6238","#96653a");
    wallL(it.x+it.w/2+.01,it.z-it.d/2+.08,.12,()=>{
      wrect(0,0,it.d-.16,it.h-.24,"#7c5230",.03);
      const cols=["#e2607a","#5da9c4","#f2c14e","#7dbb6a",
        "#8a7fd6","#ef8f3c","#4fb3a9","#e8e0d0"];
      _seed=2025;
      [.14,.95,1.76].forEach(base=>{
        let u=.08;
        while(u<it.d-.4){ const w=.09+srand()*.07,h=.46+srand()*.18;
          if(srand()<.12){ u+=.16; continue; }
          wrect(u,base,w,h,cols[Math.floor(srand()*8)],.015);
          wrect(u,base+h-.09,w,.035,"rgba(255,255,255,.35)");
          u+=w+.022; }
        wrect(.04,base-.07,it.d-.24,.07,"#a97c4c",.02);
      });
    });
    const [px,py]=P(it.x,it.h,it.z-.8);
    const sway=Math.sin(ambientT*1.4+1)*.02*S;
    rrect(px-.14*S,py-.24*S,.28*S,.24*S,.04*S,"#e8a0a8");
    circ(px+sway,py-.37*S,.17*S,"#57b47e");
    circ(px-.15*S+sway,py-.29*S,.12*S,"#3e9b6a");
    circ(px+.15*S+sway,py-.29*S,.12*S,"#3e9b6a");
  },
  readingChair(it){
    const {x,z}=it;
    box(x-.47,z,.36,1.3,1.25,"#d98a9a","#c06a7c","#cc7a8a");
    box(x+.05,z,1.05,1.3,.5,"#e3a0ae","#d98a9a","#cc7a8a",.12);
    box(x,z-.52,1.3,.26,.85,"#d98a9a","#cc7a8a","#c06a7c",.1);
    box(x,z+.52,1.3,.26,.85,"#d98a9a","#d98a9a","#cc7a8a",.1);
    box(x+.12,z,.85,.8,.2,"#f0bcc6","#e3a0ae","#d98a9a",.52);
    const [px,py]=P(x-.18,1.02,z);
    ctx.save(); ctx.translate(px,py); ctx.rotate(.2);
    rrect(-.23*S,-.23*S,.46*S,.46*S,.13*S,"#f2c14e"); ctx.restore();
    /* 椅邊攤開的書 */
    const [fx,fy]=P(x+.28,.74,z+.18);
    poly([[fx-.3*S,fy-.03*S],[fx,fy-.09*S],[fx,fy+.07*S],
          [fx-.3*S,fy+.04*S]],"#fdf6e9");
    poly([[fx,fy-.09*S],[fx+.3*S,fy-.03*S],[fx+.3*S,fy+.04*S],
          [fx,fy+.07*S]],"#f7ecd4");
    seg(fx,fy-.09*S,fx,fy+.07*S,2,"rgba(90,70,50,.4)");
  },
  sideTable(it){
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.42*S,.16*S,0,"rgba(0,0,0,.2)");
    seg(bx,by,bx,by-.6*S,.08*S,"#7c4f2a");
    ell(bx,by-.62*S,.46*S,.18*S,0,"#b9834c");
    rrect(bx-.26*S,by-.74*S,.34*S,.09*S,.02*S,"#5da9c4");
    rrect(bx+.1*S,by-.84*S,.2*S,.19*S,.05*S,"#fdf6e9");
    drawSteam(bx+.2*S,by-.86*S,.65,.3);
  },
  desk(it){
    const {x,z,w,d,h}=it;
    [[x-w/2+.16,z-d/2+.16],[x+w/2-.16,z-d/2+.16],
     [x-w/2+.16,z+d/2-.16]].forEach(([lx,lz])=>
      box(lx,lz,.12,.12,h-.12,"#8a5a33","#7c4f2a","#8a5a33"));
    box(x+w/2-.55,z,1.0,d-.14,h-.14,"#b9834c","#96653a","#a9743f");
    wallR(z+d/2-.06,x+w/2-1.0,.12,()=>{
      wrect(.08,.34,.84,.3,"#96653a",.02);
      wrect(.08,0,.84,.3,"#96653a",.02);
      wcirc(.5,.49,.032,"#f2c14e"); wcirc(.5,.15,.032,"#f2c14e");
    });
    box(x,z,w,d,.12,"#d9a96b","#b9834c","#c49a68",h-.12);
    /* 筆電：螢幕亮著，寫著文件＋小愛心 */
    const [lx,ly]=P(x-.25,h,z-.18);
    ell(lx,ly+.02*S,.52*S,.14*S,0,"rgba(0,0,0,.16)");
    ctx.save(); ctx.translate(lx,ly); ctx.rotate(-.04);
    rrect(-.5*S,-.78*S,1.0*S,.68*S,.06*S,"#3a3f4a");
    rrect(-.44*S,-.72*S,.88*S,.56*S,.04*S,"#eaf4fb");
    rrect(-.44*S,-.72*S,.88*S,.13*S,.04*S,"#8ecae6");
    [.42,.3,.36,.22].forEach((lw,i)=>
      rrect(-.36*S,(-.5+i*.11)*S,lw*S,.05*S,.02*S,"#b8c8d8"));
    circ(.3*S,-.34*S,.07*S,"#f2a0a8");
    poly([[-.55*S,0],[.55*S,0],[.42*S,.13*S],[-.42*S,.13*S]],"#565d6b");
    ctx.restore();
    /* 書堆＋馬克杯＋筆筒 */
    const [bx,by]=P(x-1.25,h,z+.15);
    rrect(bx-.3*S,by-.1*S,.6*S,.1*S,.03*S,"#7dbb6a");
    rrect(bx-.26*S,by-.2*S,.52*S,.1*S,.03*S,"#e2607a");
    rrect(bx-.22*S,by-.29*S,.44*S,.09*S,.03*S,"#5da9c4");
    const [mx,my]=P(x+.55,h,z+.28);
    rrect(mx-.12*S,my-.22*S,.24*S,.22*S,.05*S,"#f2a0a8");
    ctx.beginPath(); ctx.arc(mx+.16*S,my-.11*S,.085*S,-1.2,1.2);
    ctx.strokeStyle="#f2a0a8"; ctx.lineWidth=.04*S; ctx.stroke();
    drawSteam(mx,my-.24*S,.7,.55);
    const [px,py]=P(x+1.05,h,z-.32);
    rrect(px-.11*S,py-.26*S,.22*S,.26*S,.04*S,"#f2c14e");
    seg(px-.05*S,py-.24*S,px-.12*S,py-.48*S,.035*S,"#e2607a");
    seg(px+.03*S,py-.24*S,px+.05*S,py-.52*S,.035*S,"#5da9c4");
    seg(px+.08*S,py-.24*S,px+.16*S,py-.44*S,.035*S,"#7dbb6a");
    /* 桌燈（左端，暖光） */
    const [dx,dy]=P(x-1.42,h,z-.35);
    ell(dx,dy,.16*S,.06*S,0,"#5a4632");
    seg(dx,dy,dx+.22*S,dy-.62*S,.045*S,"#7c5a38");
    const breathe=.5+.5*Math.sin(ambientT*.85+4);
    const gr=S*(1.15+.25*breathe);
    const g=ctx.createRadialGradient(dx+.3*S,dy-.7*S,3,dx+.3*S,dy-.7*S,gr);
    g.addColorStop(0,"rgba(255,214,140,"+(.3+.2*breathe)+")");
    g.addColorStop(1,"rgba(255,214,140,0)");
    ctx.fillStyle=g; ctx.fillRect(dx+.3*S-gr,dy-.7*S-gr,gr*2,gr*2);
    poly([[dx+.08*S,dy-.58*S],[dx+.52*S,dy-.58*S],
          [dx+.42*S,dy-.88*S],[dx+.18*S,dy-.88*S]],"#7dbb6a");
    ell(dx+.3*S,dy-.58*S,.22*S,.06*S,0,"#fdf0d5");
  },
  deskChair(it){
    const {x,z}=it;
    [[x-.36,z-.3],[x+.36,z-.3],[x-.36,z+.28],[x+.36,z+.28]]
      .forEach(([lx,lz])=>{
        const [px,py]=P(lx,0,lz);
        seg(px,py,px,py-.52*S,.05*S,"#6b4a35");
        circ(px,py,.045*S,"#4a3520");
      });
    box(x,z-.08,.92,.78,.14,"#8ecae6","#6aa8c8","#7ab8d4",.44);
    box(x,z+.42,1.0,.26,1.05,"#7ab8d4","#5da9c4","#6aa8c8");
    box(x,z+.42,.8,.14,.62,"#a8d4ea","#8ecae6","#7ab8d4",.34);
  },
  floorLamp(it){
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.32*S,.12*S,0,"rgba(0,0,0,.22)");
    ell(bx,by-.03*S,.28*S,.11*S,0,"#5a4632");
    seg(bx,by,bx,by-1.8*S,.055*S,"#7c5a38");
    const breathe=.5+.5*Math.sin(ambientT*.85+1);
    const gr=S*(1.5+.35*breathe);
    const g=ctx.createRadialGradient(bx,by-1.95*S,4,bx,by-1.95*S,gr);
    g.addColorStop(0,"rgba(255,205,150,"+(.32+.22*breathe)+")");
    g.addColorStop(1,"rgba(255,205,150,0)");
    ctx.fillStyle=g; ctx.fillRect(bx-gr,by-1.95*S-gr,gr*2,gr*2);
    poly([[bx-.3*S,by-1.7*S],[bx+.3*S,by-1.7*S],
          [bx+.43*S,by-2.24*S],[bx-.43*S,by-2.24*S]],"#f2c4ce");
    poly([[bx-.3*S,by-1.7*S],[bx,by-1.7*S],
          [bx,by-2.24*S],[bx-.43*S,by-2.24*S]],"#e8aebc");
    ell(bx,by-2.24*S,.43*S,.11*S,0,"#fdf0f3");
  },
  plant(it){ plant(it.x,it.z,it.scale||1,it.pot||"#c96f4a"); },
  pouf(it){ pouf(it.x,it.z,it.color||"#e8a0a8"); },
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
  if(app) app.classList.toggle("personal-room",inRoom);
  const title=$(".chip-title");
  if(title) title.textContent=inRoom?"聊聊基地-個人房・":"聊聊基地-大廳・";
  sceneEl.setAttribute("aria-label",inRoom
    ?"扁平向量等角個人房：臥室與書房，點地板走動，方向鍵移動，"
      +"抓起自己可放到床或書桌上，拖曳空白處移動房間，滾輪縮放，雙擊置中"
    :"扁平向量等角客廳：拖曳空白處移動大廳，點地板走動，抓起人物可放到桌椅上，右鍵點人物開選單，滾輪縮放，雙擊置中。鍵盤攻擊自動鎖定最近的人：Z 巴頭、X 踹人、C 丟大便、V 抓起來甩一圈丟出去");
  syncRoomBtn();
  /* 浮動小視窗標題跟著房間走，未讀數由 refreshUnreadBadge 維護 */
  if(floatWin&&!floatWin.closed&&typeof refreshUnreadBadge==="function")
    refreshUnreadBadge();
}
function enterPersonalRoom(){
  if(inPersonalRoom()||!inHall()) return false;
  hidePops(); closeOnline();
  if(typeof setStatusOpen==="function") setStatusOpen(false);
  if(typeof setStickerOpen==="function") setStickerOpen(false);
  if(typeof setHelpOpen==="function") setHelpOpen(false);
  clearMyInteractions();
  settleMe();
  hallSaved=Object.assign(snapshotMe(),{
    view:snapshotView(),
    chatWasOpen:!$("#app").classList.contains("chat-collapsed")});
  /* owner 換了（換身分證登入）就重建自己的房間狀態 */
  const uid=myIdentity.uid||null;
  if(myRoomState.ownerUid!==uid){
    myRoomState=createPersonalRoomState(uid);
    roomScene=buildRoomScene(myRoomState);
    roomSaved=null;
  }
  roomMode="room";
  applySceneSet(roomScene);
  if(roomSaved) restoreMe(roomSaved);
  else{
    const sp=myRoomState.spawn;
    restoreMe({pos:{x:sp.x,y:0,z:sp.z},
      faceX:0,faceY:1,face:1,placedOn:null});
  }
  syncRoomChrome();
  applyView(roomSaved?roomSaved.view:null);
  renderOnline(); refreshLabels(); updateLabels();
  if(ONLINE&&Net&&entered) Net.trackPresence();
  SFX.pop();
  showBubble(me,"回自己的房間休息一下 🛏️",2200);
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  return true;
}
function exitPersonalRoom(){
  if(!inPersonalRoom()) return false;
  hidePops(); closeOnline();
  clearMyInteractions();
  settleMe();
  roomSaved=Object.assign(snapshotMe(),{view:snapshotView()});
  roomMode="hall";
  applySceneSet(HALL_SCENE);
  if(hallSaved) restoreMe(hallSaved);
  syncRoomChrome();
  applyView(hallSaved?hallSaved.view:null);
  /* 聊天面板恢復進房前的開合（class 從沒被動過，CSS 只是
     在房內隱藏）；浮動 PiP 裡回大廳則照 PiP 慣例展開聊天，
     回原頁時 restoreFloat 會再恢復進小視窗前的狀態。 */
  if(floatWin&&!floatWin.closed
     &&$("#app").classList.contains("chat-collapsed")
     &&typeof setChatOpen==="function") setChatOpen(true);
  if(!$("#app").classList.contains("chat-collapsed")
     &&typeof clearUnread==="function") clearUnread();
  hallSaved=null;
  renderOnline(); refreshLabels(); updateLabels();
  if(ONLINE&&Net&&entered){
    Net.trackPresence();
    Net.sendPos(true);
  }
  SFX.pop();
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  return true;
}
/* 登出／被踢／通行證失效／背景驗證失敗：房間狀態一律
   回到大廳，下一個登入的人從大廳開始，不留在別人的房。 */
function resetPersonalRoom(){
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
/* 別人的 presence room 值變了（進／出個人房）：收掉與他的
   互動（跟隨／攻擊／抓人／被抓／被甩），角色由
   charVisibleInScene 隱藏，在線名單照常標示。 */
function onRemoteRoomChange(c){
  if(!c||!c.inRoom) return;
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
