/* 聊聊基地 — app-place.js（圖片家具試用擺放，載入順序見 index.html）
   操作（使用者定案）：
   - 平常右鍵點家具或地板 → 選單選「擺放」進入擺放模式
     （手機長按代替右鍵；右鍵點人物仍是人物選單）。
   - 擺放模式中左鍵直接拖放圖片家具（大廳：沙發／茶几／扶手椅，
     個人房：床），拖曳時半透明預覽＋佔地框，綠色可放、紅色
     撞到其他家具或牆；轉方向只用選中家具旁跟隨的浮動按鈕
     （左轉／右轉／確定，四方向：正面／正面鏡像／背面／
     背面鏡像，佔地長寬互換），右鍵與長按不轉向。
   - 雲端同步（assets/placement-cloud.sql）：個人房擺放綁身分證
     uid 存 Supabase room_placements，按「確定」寫入後經私有
     頻道廣播，其他人即時更新快取（參觀時套用同一份），換
     電腦登入同一張身分證也讀回同一份。大廳是共用擺設：
     所有人讀同一份、即時看到更新，但不開放個人改（避免
     26 人互相覆蓋），雲端啟用後大廳只能看不能擺。
     SQL 還沒貼／連不上時退回本機保存（localStorage）並提示，
     不假裝已同步；廣播與資料表都不帶身分證英文。
   - 「取消」回到進模式前的位置；「還原預設」把這間房的圖片
     家具放回原始位置（按確定才保存）。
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
/* ---------- 雲端擺放（Supabase room_placements） ----------
   一列一份擺設：room_key "hall"（大廳共用）或
   "room:<ownerUid>"（個人房）。只存家具 id → x/z/rot 小資料，
   不帶身分證英文；uid 本來就在 presence 裡作內部識別。
   讀：已核准會員全可讀（大廳共用＋之後參觀）。
   寫：RLS 只放行自己的個人房那列，大廳列前端寫不進去。 */
let placeCloudReady=false;      /* 資料表可讀＝雲端同步啟用 */
let placeCloudWarned=false;
const placeCloudCache={hall:null,rooms:{}}; /* {placement,at} */
let placePendingCloud=null;     /* 擺放中收到更新，先擱著 */
function placeClean(scope,raw){
  if(!raw||typeof raw!=="object") return null;
  const ids=Object.keys(PLACE_DEFAULTS[scope]||{});
  const lim=scope==="hall"?8.6:6.6, out={};
  ids.forEach(id=>{
    const v=raw[id]; if(!v||typeof v!=="object") return;
    const x=parseFloat(v.x), z=parseFloat(v.z);
    if(!isFinite(x)||!isFinite(z)) return;
    out[id]={x:clamp(x,-lim,lim),z:clamp(z,-lim,lim),
      rot:((Math.round(parseFloat(v.rot)||0)%4)+4)%4};
  });
  return Object.keys(out).length?out:null;
}
function placeCacheGet(scope,ownerUid){
  return scope==="hall"?placeCloudCache.hall
    :placeCloudCache.rooms[ownerUid]||null;
}
/* 套用一份雲端／廣播擺放。at 用來擋舊訊息蓋新擺放；
   別人個人房只進快取（參觀功能套用 placeCachedRoomPlacement），
   大廳與自己個人房立刻套到場景。自己正在擺放同一間時擱著，
   取消後才套用，按確定則以自己這次保存為準。 */
function placeApplyCloud(scope,ownerUid,raw,at){
  const placement=placeClean(scope,raw);
  if(!placement) return false;
  const prev=placeCacheGet(scope,ownerUid);
  if(prev&&at&&prev.at&&at<prev.at) return false;
  const entry={placement,at:at||Date.now()};
  if(scope==="hall") placeCloudCache.hall=entry;
  else placeCloudCache.rooms[ownerUid]=entry;
  const mine=scope==="room"&&ownerUid
    &&myIdentity.uid&&ownerUid===myIdentity.uid;
  if(scope!=="hall"&&!mine) return true;   /* 參觀快取 */
  const scene=scope==="hall"?"hall":"room";
  /* 擺放中一律先擱著（不限同一間）：placeRebuild 會整組
     重建場景清單＋把被壓住的人挪位，擺到一半畫面跳一下
     就是閃爍來源。快取已更新，退出擺放才套用（見
     exitPlaceMode）；參觀快取不受影響。 */
  if(placeMode){
    placePendingCloud={scope,ownerUid,placement};
    return true;
  }
  placeApplyTo(scope==="hall"?HALL_ITEMS:myRoomState.items,placement);
  placeRebuild();
  return true;
}
/* 之後開放參觀：把房主的雲端擺放套到他的房間狀態 */
function placeCachedRoomPlacement(ownerUid){
  const e=placeCloudCache.rooms[ownerUid];
  return e?JSON.parse(JSON.stringify(e.placement)):null;
}
function placeApplyRoomPlacementTo(state,ownerUid){
  const placement=placeCachedRoomPlacement(ownerUid);
  if(placement&&state) placeApplyTo(state.items,placement);
  return !!placement;
}
/* 換身分證登入重建個人房後，套回自己那份雲端擺放 */
function placeApplyOwnCached(){
  const e=myIdentity.uid&&placeCloudCache.rooms[myIdentity.uid];
  if(e) placeApplyTo(myRoomState.items,e.placement);
}
function placeCloudMissing(e){
  return !!e&&(e.code==="42P01"||e.code==="PGRST205"
    ||/room_placements/.test(String(e.message||"")));
}
function placeWarnCloudOff(){
  if(placeCloudWarned) return;
  placeCloudWarned=true;
  connToast("擺放雲端同步尚未啟用：管理員需在 Supabase 貼 "
    +"placement-cloud.sql，目前擺放只存這台裝置","warn",6500);
}
/* 登入連上頻道後讀全部擺放（大廳 1 份＋每人個人房各 1 份，
   最多 27 列小資料）。大廳沒有雲端列＝共用預設，蓋掉本機
   試用擺放，所有人才會看到同一份；自己個人房沒有雲端列
   但本機有試用擺放時，第一次自動上傳成雲端那份。 */
async function loadCloudPlacements(client){
  if(!client||!authSession) return;
  try{
    const {data,error}=await client.from("room_placements")
      .select("room_key,scope,owner_uid,placement,updated_at");
    if(error) throw error;
    placeCloudReady=true;
    let hallRow=null, ownRow=null;
    (data||[]).forEach(r=>{
      const at=r.updated_at?new Date(r.updated_at).getTime():0;
      if(r.scope==="hall") hallRow=r;
      else if(r.scope==="room"&&r.owner_uid){
        if(myIdentity.uid&&r.owner_uid===myIdentity.uid) ownRow=r;
        placeApplyCloud("room",r.owner_uid,r.placement,at);
      }
    });
    if(hallRow) placeApplyCloud("hall",null,hallRow.placement,
      hallRow.updated_at?new Date(hallRow.updated_at).getTime():0);
    else{
      placeCloudCache.hall={placement:PLACE_DEFAULTS.hall,at:0};
      if(placeMode){
        /* 擺放中不重繪場景，退出擺放再套用共用預設 */
        placePendingCloud={scope:"hall",ownerUid:null,
          placement:PLACE_DEFAULTS.hall};
      }else{
        placeApplyTo(HALL_ITEMS,PLACE_DEFAULTS.hall);
        placeRebuild();
      }
    }
    if(!ownRow&&myIdentity.uid){
      const local=(store.get(PLACE_STORE_KEY,{})||{}).room;
      const cleaned=placeClean("room",local);
      if(cleaned) saveCloudPlacement(cleaned,true);
    }
  }catch(e){
    if(placeCloudMissing(e)){ placeCloudReady=false; placeWarnCloudOff(); }
  }
}
/* 按確定保存自己個人房：先寫雲端，成功才廣播給其他人
   即時更新；失敗只存本機並明講別人還看不到。 */
async function saveCloudPlacement(placement,migrating){
  const uid=myIdentity.uid;
  if(!ONLINE||!uid||!authSession) return false;
  const client=await getSbClient();
  if(!client) return false;
  try{
    const {data,error}=await client.from("room_placements")
      .upsert({room_key:"room:"+uid,scope:"room",owner_uid:uid,
        placement,updated_by:uid},{onConflict:"room_key"})
      .select("updated_at").single();
    if(error) throw error;
    placeCloudReady=true;
    const at=data&&data.updated_at
      ?new Date(data.updated_at).getTime():Date.now();
    placeCloudCache.rooms[uid]={placement,at};
    if(Net&&Net.sendPlacement)
      Net.sendPlacement({scope:"room",ownerUid:uid,placement,at});
    if(!migrating)
      connToast("擺放已保存到雲端，大家即時看到同一份");
    return true;
  }catch(e){
    if(placeCloudMissing(e)){ placeCloudReady=false; placeWarnCloudOff(); }
    else if(!migrating) connToast(
      "雲端保存失敗，擺放只存在這台裝置，別人還看不到","warn",5600);
    return false;
  }
}
/* 收到別人按確定後的廣播：只認房主本人送的自己個人房，
   大廳廣播一律不理（大廳只認資料庫那份，防有人亂改）。
   送出者身分由 app-net 用 presence uid 核對後傳入。 */
function placeOnBroadcast(p,senderUid){
  if(!p||p.scope!=="room"||!p.ownerUid) return;
  if(!senderUid||senderUid!==p.ownerUid) return;
  placeApplyCloud("room",p.ownerUid,p.placement,
    parseFloat(p.at)||Date.now());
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
  /* 大廳是共用擺設：雲端啟用後只能看不能改，所有人同一份；
     個人房才可以擺。雲端未啟用（SQL 未貼）先保留本機試用。 */
  if(!inPersonalRoom()&&placeCloudReady){
    connToast("大廳擺設是大家共用的同一份，目前只能看；"
      +"進個人房就可以自由擺放並即時同步給參觀的人","warn",5200);
    SFX.pop();
    return;
  }
  hidePops();
  placeMode=true;
  /* 沒點家具就進來：先選第一件，浮動按鈕立刻出現在它旁邊 */
  placeSel=item||placeMovable()[0]||null;
  placeSnapshot=placeSnapshotOf(placeAllItems());
  $("#placeBar").hidden=false;
  sceneEl.classList.add("placing");
  connToast(inPersonalRoom()
    ?"擺放模式：左鍵拖曳床，床旁按鈕左右轉向，好了按「確定」"
    :"擺放模式：左鍵拖曳家具，家具旁按鈕左右轉向，好了按「確定」");
  SFX.pop();
}
function exitPlaceMode(save){
  if(!placeMode) return;
  const scene=placeSceneKey();
  if(save){
    const placement=placeSnapshotOf(placeAllItems());
    /* 本機也留一份：離線／雲端未啟用時的退路與開機預覽 */
    const all=store.get(PLACE_STORE_KEY,{})||{};
    all[scene]=placement;
    store.set(PLACE_STORE_KEY,all);
    /* 擺放期間擱著的雲端更新：同一間以自己這次保存為準
       丟掉；另一間（例如在個人房擺放時大廳共用擺設更新）
       退出後補套用，不用等重新整理。 */
    if(placePendingCloud){
      const p=placePendingCloud; placePendingCloud=null;
      if(p.scope!==scene){
        placeApplyTo(p.scope==="hall"?HALL_ITEMS:myRoomState.items,
          p.placement);
        placeRebuild();
      }
    }
    if(scene==="room"&&ONLINE&&myIdentity.uid){
      connToast("擺放保存中…");
      saveCloudPlacement(placement,false);
    }else if(scene==="hall"&&placeCloudReady){
      /* 擺放中雲端剛啟用：大廳共用擺設不接受個人保存，
         回到共用那份 */
      const e=placeCloudCache.hall;
      if(e){ placeApplyTo(HALL_ITEMS,e.placement); placeRebuild(); }
      connToast("大廳擺設是大家共用的同一份，這次調整沒有保存；"
        +"個人房可以自由擺放","warn",5200);
    }else{
      connToast("擺放已保存（只存在這台裝置）");
    }
  }else{
    placeApplyTo(placeAllItems(),placeSnapshot);
    placeRebuild();
    /* 擺放期間別人／自己另一台裝置更新了這間，取消後套用 */
    if(placePendingCloud){
      const p=placePendingCloud; placePendingCloud=null;
      placeApplyTo(p.scope==="hall"?HALL_ITEMS:myRoomState.items,
        p.placement);
      placeRebuild();
    }
  }
  placeMode=false; placeDrag=null; placeSel=null; placeSnapshot=null;
  $("#placeBar").hidden=true;
  syncPlaceTools();
  sceneEl.classList.remove("placing");
  SFX.pop();
}
function rotatePlaceItem(item,dir){
  const rot=(((item.rot||0)+(dir||1))%4+4)%4;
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
/* ---------- 選中家具旁的浮動按鈕（左轉／右轉／確定） ----------
   DOM 按鈕疊在場景上，drawPlacementPreview 每幀呼叫
   syncPlaceTools 跟隨選中家具（拖曳中跟候選位置）；
   確定與下方擺放列的「確定」同一個保存流程（雲端同步）。 */
const placeToolsEl=$("#placeTools");
let placeToolsPos={x:-999,y:-999};
function syncPlaceTools(){
  if(!placeToolsEl) return;
  const it=placeMode?(placeDrag?placeDrag.item:placeSel):null;
  if(!it){ if(!placeToolsEl.hidden) placeToolsEl.hidden=true; return; }
  const x=placeDrag?placeDrag.cand.x:it.x;
  const z=placeDrag?placeDrag.cand.z:it.z;
  const [cx,cy]=P(x,(it.h||1)+.15,z);
  /* 夾在場景內：不被上緣工具列與下緣擺放列蓋住 */
  const px=clamp(cx,105,Math.max(105,viewW-105));
  const py=clamp(cy,64,Math.max(64,viewH-96));
  if(placeToolsEl.hidden) placeToolsEl.hidden=false;
  if(Math.abs(px-placeToolsPos.x)>.5
     ||Math.abs(py-placeToolsPos.y)>.5){
    placeToolsPos={x:px,y:py};
    placeToolsEl.style.left=px+"px";
    placeToolsEl.style.top=py+"px";
  }
}
function placeToolsRotate(dir){
  if(placeMode&&placeSel&&!placeDrag) rotatePlaceItem(placeSel,dir);
}
$("#placeRotL").onclick=()=>placeToolsRotate(-1);
$("#placeRotR").onclick=()=>placeToolsRotate(1);
$("#placeToolsConfirm").onclick=()=>exitPlaceMode(true);
/* 按鈕上的指標不要漏到場景（拖曳／長按／右鍵選單） */
["pointerdown","contextmenu"].forEach(ev=>
  placeToolsEl.addEventListener(ev,e=>e.stopPropagation()));
let placeMenuItem=null;
$("#placeStartBtn").onclick=()=>enterPlaceMode(placeMenuItem);
function openPlaceMenu(item,x,y){
  placeMenuItem=item;
  $("#placePopName").textContent=(item
    ?(PLACE_NAMES[item.svg]||"家具")+"（圖片家具）":"場景家具")
    +(!inPersonalRoom()&&placeCloudReady?"・大廳共用擺設":"");
  placePop($("#placePop"),x,y);
}
/* ---------- 場景指標：右鍵選單（進擺放）／左鍵拖放 ----------
   用 capture 攔在 app-actions.js 的處理器之前；擺放模式外
   右鍵點人物不攔（照舊開人物選單）。擺放模式中右鍵不轉向
   （轉向只用家具旁按鈕），只擋下瀏覽器選單。 */
sceneEl.addEventListener("contextmenu",e=>{
  if(!inHall()) return;
  if(placeMode){
    e.preventDefault(); e.stopPropagation();
    return;
  }
  if(pickChar(e)) return;            /* 人物選單照舊 */
  e.preventDefault(); e.stopPropagation();
  openPlaceMenu(pickPlaceItem(e),e.clientX,e.clientY);
  SFX.pop();
},true);
sceneEl.addEventListener("pointerdown",e=>{
  if(!inHall()) return;
  /* 手機長按代替右鍵開擺放選單（擺放模式中長按不轉向） */
  if(e.pointerType==="touch"&&e.button===0&&!placeMode){
    const sx=e.clientX, sy=e.clientY;
    clearTimeout(placeLongPress);
    placeLongPress=setTimeout(()=>{
      placeLongPress=null;
      const fake={clientX:sx,clientY:sy};
      if(!placeMode&&!pickChar(fake))
        openPlaceMenu(pickPlaceItem(fake),sx,sy);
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
    /* 拖空白處平移視角：保留選取，浮動按鈕繼續跟著家具 */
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
/* 擺放模式按鍵：Enter 確定、Esc 取消（攔下 Esc，不觸發偽裝）；
   轉方向只用家具旁按鈕，沒有鍵盤旋轉 */
onDocument("keydown",e=>{
  if(!placeMode||isTyping()) return;
  if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation();
    exitPlaceMode(false); }
  else if(e.key==="Enter"){ e.preventDefault(); e.stopPropagation();
    exitPlaceMode(true); }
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
  syncPlaceTools();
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
