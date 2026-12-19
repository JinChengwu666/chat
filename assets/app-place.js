/* 聊聊基地 — app-place.js（圖片家具試用擺放，載入順序見 index.html）
   操作（使用者定案）：
   - 平常右鍵點家具或地板 → 選單選「擺放」進入擺放模式
     （手機長按代替右鍵；右鍵點人物仍是人物選單）。
   - 擺放模式中左鍵直接拖放圖片家具（大廳：沙發／茶几／扶手椅，
     個人房：床），拖曳時半透明預覽＋佔地框，綠色可放、紅色
     撞到其他家具或牆；右鍵點家具轉方向（四方向：正面／正面
     鏡像／背面／背面鏡像，佔地長寬互換）。
   - 按「確定」結束並保存到這台裝置（localStorage，只影響自己
     看到的畫面，不同步給別人）；「取消」回到進模式前的位置；
     「還原預設」把這間房的圖片家具放回原始位置（按確定才保存）。
   碰撞／支撐／深度排序都由 item 資料衍生，移動或旋轉後整組
   重建 SURFACES／SOLIDS／FURNITURE，人物立刻照新佔地走動。 */
"use strict";

const PLACE_STORE_KEY="place_trial_v1";
const PLACE_NAMES={"img-sofa":"沙發","img-table":"茶几",
  "img-chair":"扶手椅","img-bed":"床"};
let placeMode=false, placeDrag=null, placeSel=null, placeSnapshot=null;
let placePan=null, placeLongPress=null;

function placeSceneKey(){ return inPersonalRoom()?"room":"hall"; }
function placeAllItems(){
  return inPersonalRoom()?myRoomState.items:HALL_ITEMS;
}
function placeMovable(items){
  return (items||placeAllItems()).filter(
    it=>(it.svg||"").indexOf("img-")===0);
}
/* 原始位置（還原預設用）：script 載入當下、套用保存值之前抓 */
const PLACE_DEFAULTS={
  hall:Object.fromEntries(placeMovable(HALL_ITEMS)
    .map(it=>[it.id,{x:it.x,z:it.z,rot:it.rot||0}])),
  room:Object.fromEntries(placeMovable(myRoomState.items)
    .map(it=>[it.id,{x:it.x,z:it.z,rot:it.rot||0}])),
};
function placeSnapshotOf(items){
  return Object.fromEntries(placeMovable(items)
    .map(it=>[it.id,{x:it.x,z:it.z,rot:it.rot||0}]));
}
function placeApplyTo(items,saved){
  if(!saved) return;
  placeMovable(items).forEach(it=>{
    const s=saved[it.id]; if(!s) return;
    if(isFinite(s.x)) it.x=s.x;
    if(isFinite(s.z)) it.z=s.z;
    if(isFinite(s.rot)) it.rot=((s.rot%4)+4)%4;
    if(it.depth!==undefined) it.depth=it.x+it.z;
  });
}
/* 移動／旋轉後重建目前場景的碰撞／支撐／繪製清單 */
function placeRebuild(){
  HALL_SCENE.surfaces=HALL_ITEMS.flatMap(itemSurfaces);
  HALL_SCENE.solids=HALL_ITEMS.flatMap(itemSolids);
  HALL_SCENE.furniture=HALL_ITEMS.map(it=>({d:itemDepth(it),
    rect:itemRect(it),h:it.h,
    f:()=>{ if(!drawFurnitureSVG(it)) HALL_DRAWERS[it.kind](it); }}));
  roomScene=buildRoomScene(myRoomState);
  applySceneSet(inPersonalRoom()?roomScene:HALL_SCENE);
  /* 被家具壓住的人（自己／NPC）移到旁邊的空地板，不穿進佔地 */
  chars.filter(c=>charVisibleInScene(c)&&!c.remote&&!c.grabbed)
    .forEach(c=>{
      if(c.pos.y<=.05&&floorBlockedAt(c.pos.x,c.pos.z)){
        const p=nearestFloorSpot(c.pos.x,c.pos.z);
        c.pos.x=p.x; c.pos.z=p.z; c.path=null; c.target=null;
        c.surface=supportAt(p.x,p.z);
      }
    });
}
/* 候選位置可不可以放：不出房間、不與其他家具佔地重疊 */
function placeValid(item,x,z,rot){
  const [fw,fd]=rotSize(item.w,item.d,rot);
  const r={x0:x-fw/2,x1:x+fw/2,z0:z-fd/2,z1:z+fd/2};
  if(r.x0<-ROOM.x+.02||r.x1>ROOM.x-.02
     ||r.z0<-ROOM.z+.02||r.z1>ROOM.z-.02) return false;
  const shrink=.03;
  return placeAllItems().every(other=>{
    if(other===item) return true;
    const o=itemRect(other);
    return r.x1-shrink<=o.x0||r.x0+shrink>=o.x1
        ||r.z1-shrink<=o.z0||r.z0+shrink>=o.z1;
  });
}
function placeCommit(item,x,z,rot){
  item.x=x; item.z=z; item.rot=((rot%4)+4)%4;
  if(item.depth!==undefined) item.depth=item.x+item.z;
  placeRebuild();
}
/* 點到哪件可擺放家具：先比 sprite 畫面範圍（前面的優先），
   再比佔地範圍（點地板上家具腳邊也算） */
function pickPlaceItem(e){
  if(!sceneOK) return null;
  const rect=sceneEl.getBoundingClientRect();
  const px=e.clientX-rect.left, py=e.clientY-rect.top;
  const items=placeMovable().slice()
    .sort((a,b)=>(b.x+b.z)-(a.x+a.z));
  for(const it of items){
    const sel=furnitureSvgKey(it);
    const meta=sel&&FURN_SVG_META[sel.key];
    if(meta){
      const [cx,cy]=P(it.x,0,it.z);
      const sc=(it.scale||1)*S;
      if(px>=cx-meta.ax*sc&&px<=cx+(meta.w-meta.ax)*sc
         &&py>=cy-meta.ay*sc&&py<=cy+(meta.h-meta.ay)*sc)
        return it;
    }
  }
  const pt=floorPoint(e,0);
  if(pt) for(const it of items){
    const r=itemRect(it);
    if(pt.x>=r.x0&&pt.x<=r.x1&&pt.z>=r.z0&&pt.z<=r.z1) return it;
  }
  return null;
}
/* ---------- 進／出擺放模式 ---------- */
function enterPlaceMode(item){
  if(placeMode||!inHall()) return;
  hidePops();
  placeMode=true;
  placeSel=item||null;
  placeSnapshot=placeSnapshotOf(placeAllItems());
  $("#placeBar").hidden=false;
  sceneEl.classList.add("placing");
  connToast(inPersonalRoom()
    ?"擺放模式：左鍵拖曳床移動，右鍵點床轉方向，好了按「確定」"
    :"擺放模式：左鍵拖曳沙發／茶几／扶手椅，右鍵點家具轉方向，好了按「確定」");
  SFX.pop();
}
function exitPlaceMode(save){
  if(!placeMode) return;
  if(save){
    const all=store.get(PLACE_STORE_KEY,{})||{};
    all[placeSceneKey()]=placeSnapshotOf(placeAllItems());
    store.set(PLACE_STORE_KEY,all);
    connToast("擺放已保存（只存在這台裝置）");
  }else{
    placeApplyTo(placeAllItems(),placeSnapshot);
    placeRebuild();
  }
  placeMode=false; placeDrag=null; placeSel=null; placeSnapshot=null;
  $("#placeBar").hidden=true;
  sceneEl.classList.remove("placing");
  SFX.pop();
}
function rotatePlaceItem(item){
  const rot=((item.rot||0)+1)%4;
  if(placeValid(item,item.x,item.z,rot)){
    placeSel=item;
    placeCommit(item,item.x,item.z,rot);
    SFX.pop();
  }else{
    connToast("轉過去會撞到旁邊的家具，先挪開一點再轉","warn");
    SFX.pop();
  }
}
$("#placeConfirm").onclick=()=>exitPlaceMode(true);
$("#placeCancel").onclick=()=>exitPlaceMode(false);
$("#placeReset").onclick=()=>{
  placeApplyTo(placeAllItems(),PLACE_DEFAULTS[placeSceneKey()]);
  placeRebuild();
  connToast("已還原預設位置，按「確定」保存");
  SFX.pop();
};
let placeMenuItem=null;
$("#placeStartBtn").onclick=()=>enterPlaceMode(placeMenuItem);
function openPlaceMenu(item,x,y){
  placeMenuItem=item;
  $("#placePopName").textContent=item
    ?(PLACE_NAMES[item.svg]||"家具")+"（圖片家具）":"場景家具";
  placePop($("#placePop"),x,y);
}
/* ---------- 場景指標：右鍵選單／拖放／右鍵旋轉 ----------
   用 capture 攔在 app-actions.js 的處理器之前；擺放模式外
   右鍵點人物不攔（照舊開人物選單）。 */
sceneEl.addEventListener("contextmenu",e=>{
  if(!inHall()) return;
  if(placeMode){
    e.preventDefault(); e.stopPropagation();
    const it=pickPlaceItem(e);
    if(it) rotatePlaceItem(it);
    return;
  }
  if(pickChar(e)) return;            /* 人物選單照舊 */
  e.preventDefault(); e.stopPropagation();
  openPlaceMenu(pickPlaceItem(e),e.clientX,e.clientY);
  SFX.pop();
},true);
sceneEl.addEventListener("pointerdown",e=>{
  if(!inHall()) return;
  /* 手機長按代替右鍵 */
  if(e.pointerType==="touch"&&e.button===0){
    const sx=e.clientX, sy=e.clientY;
    clearTimeout(placeLongPress);
    placeLongPress=setTimeout(()=>{
      placeLongPress=null;
      const fake={clientX:sx,clientY:sy};
      if(placeMode){
        const it=pickPlaceItem(fake);
        if(it){ placeDrag=null; rotatePlaceItem(it); }
      }else if(!pickChar(fake)){
        openPlaceMenu(pickPlaceItem(fake),sx,sy);
      }
    },550);
  }
  if(!placeMode||e.button!==0) return;
  e.preventDefault(); e.stopPropagation();
  hidePops();
  const it=pickPlaceItem(e);
  if(it){
    placeSel=it;
    const pt=floorPoint(e,0)||{x:it.x,z:it.z};
    placeDrag={item:it,id:e.pointerId,
      offX:it.x-pt.x,offZ:it.z-pt.z,
      cand:{x:it.x,z:it.z,rot:it.rot||0},valid:true,moved:false};
  }else{
    placeSel=null;
    placePan={id:e.pointerId,startX:e.clientX,startY:e.clientY,
      pan0:{x:pan.x,y:pan.y}};
  }
  try{ sceneEl.setPointerCapture(e.pointerId); }catch(err){}
},true);
sceneEl.addEventListener("pointermove",e=>{
  if(placeLongPress&&e.pointerType==="touch") clearTimeout(placeLongPress);
  if(!placeMode) return;
  if(placeDrag&&e.pointerId===placeDrag.id){
    e.preventDefault(); e.stopPropagation();
    const pt=floorPoint(e,0); if(!pt) return;
    const it=placeDrag.item;
    const [fw,fd]=rotSize(it.w,it.d,placeDrag.cand.rot);
    const snap=v=>Math.round(v*10)/10;
    const x=clamp(snap(pt.x+placeDrag.offX),
      -ROOM.x+fw/2+.02,ROOM.x-fw/2-.02);
    const z=clamp(snap(pt.z+placeDrag.offZ),
      -ROOM.z+fd/2+.02,ROOM.z-fd/2-.02);
    if(x!==placeDrag.cand.x||z!==placeDrag.cand.z)
      placeDrag.moved=true;
    placeDrag.cand.x=x; placeDrag.cand.z=z;
    placeDrag.valid=placeValid(it,x,z,placeDrag.cand.rot);
  }else if(placePan&&e.pointerId===placePan.id){
    e.preventDefault(); e.stopPropagation();
    pan.x=placePan.pan0.x+(e.clientX-placePan.startX);
    pan.y=placePan.pan0.y+(e.clientY-placePan.startY);
    viewManual=true;
    computeView();
  }
},true);
function placePointerEnd(e){
  clearTimeout(placeLongPress); placeLongPress=null;
  if(!placeMode) return;
  if(placeDrag&&e.pointerId===placeDrag.id){
    e.preventDefault(); e.stopPropagation();
    const d=placeDrag; placeDrag=null;
    if(d.moved){
      if(d.valid){
        placeCommit(d.item,d.cand.x,d.cand.z,d.cand.rot);
        SFX.pop();
      }else{
        connToast("這裡放不下：撞到其他家具或牆","warn");
        SFX.pop();
      }
    }
  }else if(placePan&&e.pointerId===placePan.id){
    e.preventDefault(); e.stopPropagation();
    placePan=null;
    springPan();
  }
}
sceneEl.addEventListener("pointerup",placePointerEnd,true);
sceneEl.addEventListener("pointercancel",placePointerEnd,true);
/* 擺放模式按鍵：R 旋轉選取家具、Enter 確定、Esc 取消
   （攔下 Esc，不觸發偽裝） */
onDocument("keydown",e=>{
  if(!placeMode||isTyping()) return;
  if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation();
    exitPlaceMode(false); }
  else if(e.key==="Enter"){ e.preventDefault(); e.stopPropagation();
    exitPlaceMode(true); }
  else if((e.key==="r"||e.key==="R")&&placeSel){
    e.preventDefault(); e.stopPropagation();
    rotatePlaceItem(placeSel);
  }
},true);
/* ---------- 半透明預覽（drawScene 最後呼叫） ---------- */
function drawPlaceFootprint(x,z,w,d,fill,stroke){
  const pts=[P(x-w/2,0,z-d/2),P(x+w/2,0,z-d/2),
             P(x+w/2,0,z+d/2),P(x-w/2,0,z+d/2)];
  poly(pts,fill);
  ctx.beginPath();
  pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath();
  ctx.strokeStyle=stroke; ctx.lineWidth=Math.max(1.6,S*.045);
  ctx.stroke();
}
function drawPlacementPreview(){
  if(!placeMode) return;
  placeMovable().forEach(it=>{
    const [fw,fd]=rotSize(it.w,it.d,it.rot);
    const sel=it===placeSel&&!placeDrag;
    drawPlaceFootprint(it.x,it.z,fw,fd,
      sel?"rgba(255,209,102,.30)":"rgba(255,255,255,.14)",
      sel?"rgba(217,119,6,.95)":"rgba(150,110,60,.55)");
  });
  if(placeDrag){
    const d=placeDrag, it=d.item;
    const [fw,fd]=rotSize(it.w,it.d,d.cand.rot);
    drawPlaceFootprint(d.cand.x,d.cand.z,fw,fd,
      d.valid?"rgba(87,180,126,.32)":"rgba(226,96,122,.34)",
      d.valid?"rgba(46,139,87,.95)":"rgba(190,40,70,.95)");
    ctx.save();
    ctx.globalAlpha=.68;
    drawFurnitureSVG({svg:it.svg,kind:it.kind,scale:it.scale,
      baseRot:it.baseRot,baseFlip:it.baseFlip,
      x:d.cand.x,z:d.cand.z,rot:d.cand.rot});
    ctx.restore();
  }
}
/* ---------- 開機套用保存的擺放 ---------- */
(function placeInit(){
  const saved=store.get(PLACE_STORE_KEY,null);
  if(saved){
    placeApplyTo(HALL_ITEMS,saved.hall);
    placeApplyTo(myRoomState.items,saved.room);
    placeRebuild();
  }
})();
