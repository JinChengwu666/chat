/* 聊聊基地 — app-place.js（圖片家具擺放，載入順序見 index.html）
   權限（使用者定案）：
   - 大廳：每個人都可以擺，共用同一份擺設；拖曳／轉向過程
     即時廣播給所有人，家具旁顯示「暱稱 正在擺沙發」標示
     （類似抓取對方，大家都知道誰正在擺哪件），按「確定」
     存雲端（需貼 assets/placement-hall.sql 開放大廳寫入）。
     按確定先把待保存寫進本機、雲端寫入後再讀回驗證真的
     存進去才報成功；寫入失敗／按完立刻重新整理中斷寫入
     都不還原、不丟掉——這台先保留、重新整理後自動重試
     補存，並明講錯誤碼與「大家還看不到」，不假裝存好。
   - 個人房：只有自己能擺；大家可以參觀（在線名單「參觀」），
     參觀時主人擺放中的拖曳過程也即時看到；訪客不能動家具。
   操作：
   - 平常右鍵點家具或地板 → 選單選「擺放」進入擺放模式
     （手機長按代替右鍵；右鍵點人物仍是人物選單）。
   - 擺放模式中左鍵直接拖放圖片家具（大廳：沙發／茶几／
     扶手椅，個人房：床），拖曳時半透明預覽＋佔地框，綠色
     可放、紅色撞到其他家具或牆；轉方向只用選中家具旁跟隨
     的浮動按鈕（左轉／右轉／確定，四方向），右鍵不轉向。
   - 雲端同步（placement-hall.sql）：大廳一份、個人房綁
     身分證 uid 各一份存 Supabase room_placements，按「確定」
     寫入後經私有頻道廣播，其他人即時更新；換電腦登入同一
     張身分證讀回同一份。SQL 沒貼／連不上時個人房退回本機
     保存並提示；廣播與資料表都不帶身分證英文，暱稱標示
     取 presence（不信廣播 payload 自稱）。
   - 首繪快取：上次已知（雲端讀到／廣播收到／自己按確定）
     的擺放另存本機 place_preview_v1，重新整理首繪直接用
     它畫，不先閃預設原狀再跳雲端那份；它只是預覽，雲端
     仍是唯一正式紀錄，登入讀到雲端後一律以雲端校正
     （別人後來改的、或雲端已無此列，都會蓋掉快取）。
   - 「取消」只還原自己這次動過的家具（不蓋掉別人同時的
     擺放）；「還原預設」把這間房圖片家具放回原始位置
     （按確定才保存）。
   碰撞／支撐／深度排序都由 item 資料衍生，移動或旋轉後整組
   重建 SURFACES／SOLIDS／FURNITURE，人物立刻照新佔地走動。 */
"use strict";

const PLACE_STORE_KEY="place_trial_v1";
const PLACE_NAMES={"img-sofa":"沙發","img-table":"茶几",
  "img-chair":"扶手椅","img-bed":"床"};
let placeMode=false, placeDrag=null, placeSel=null, placeSnapshot=null;
let placePan=null, placeLongPress=null;
let placeTouched=new Set();   /* 這次擺放動過的家具 id（取消只還原這些） */
let placeLiveTimer=null, placeLiveLastAt=0;
/* 別人正在擺的家具：senderId → {name,scope,ownerUid,itemId,
   x,z,rot,phase,at}，畫面顯示暱稱標示＋半透明預覽；
   心跳 1.5 秒、逾 5 秒沒更新就消失（對方離開／關分頁）。 */
const remotePlaceHolds={};

function placeSceneKey(){
  return isVisitingRoom()?"visit":inOwnRoom()?"room":"hall";
}
function placeAllItems(){
  if(isVisitingRoom()) return visitRoomState.items;
  return inOwnRoom()?myRoomState.items:HALL_ITEMS;
}
/* 目前場景對應的雲端 scope／房主（大廳 ownerUid 為 null） */
function placeScope(){ return inPersonalRoom()?"room":"hall"; }
function placeOwnerUid(){
  return inPersonalRoom()?currentRoomOwnerUid():null;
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
   一列一份擺設：room_key "hall"（大廳共用，每個人都能寫，
   需 placement-hall.sql）或 "room:<ownerUid>"（個人房，
   只有房主能寫）。只存家具 id → x/z/rot 小資料，不帶
   身分證英文；uid 本來就在 presence 裡作內部識別。
   讀：已核准會員全可讀（大廳共用＋參觀看房主那份）。 */
let placeCloudReady=false;      /* 資料表可讀＝雲端同步啟用 */
let placeCloudWarned=false;
let placeSaving=0;              /* 雲端保存進行中（自動更新不重載） */
let placeLoadPromise=null;      /* 同時只跑一份雲端讀取 */
const placeCloudCache={hall:null,rooms:{}}; /* {placement,at} */
/* 待補存：按「確定」當下先寫本機，雲端讀回驗證成功才清。
   重新整理／自動更新中斷寫入、或 RLS 還沒開放寫入時，
   下次載入先套這份（畫面不恢復原狀）再自動重試補存；
   雲端已有比它更新的一份（別人後來存的）就丟掉待補存，
   不蓋掉大家共用的新擺放。 */
const PLACE_PENDING_KEY="place_pending_v1";
const PLACE_PENDING_MAX_AGE=7*24*3600*1000;
function placePendingGet(){
  const p=store.get(PLACE_PENDING_KEY,null);
  if(!p||(p.scope!=="hall"&&p.scope!=="room")
     ||!p.placement||!isFinite(p.at)) return null;
  if(Date.now()-p.at>PLACE_PENDING_MAX_AGE){
    store.del(PLACE_PENDING_KEY); return null;
  }
  const cleaned=placeClean(p.scope,p.placement);
  return cleaned?{scope:p.scope,placement:cleaned,
    at:p.at,uid:p.uid||null}:null;
}
function placePendingSet(scope,placement,at){
  store.set(PLACE_PENDING_KEY,{scope,placement,
    at:at||Date.now(),uid:myIdentity.uid||null});
}
function placePendingClear(scope,at){
  const p=store.get(PLACE_PENDING_KEY,null);
  if(p&&p.scope===scope&&(!at||p.at===at))
    store.del(PLACE_PENDING_KEY);
}
/* 首繪快取：最後已知擺放（大廳 1 份＋每間個人房各 1 份）
   存本機，開機首繪先套它，重新整理不閃預設原狀；雲端
   讀到後以雲端為準校正並回寫快取。只存家具 id → x/z/rot
   與時間，不帶身分證英文。舊的（at 較小）不准蓋新的，
   預設原狀（at=0）更不准蓋掉已知擺放；force 只給雲端
   寫入驗證成功時用伺服器時間校正本機時鐘偏差。 */
const PLACE_PREVIEW_KEY="place_preview_v1";
function placePreviewRead(){
  const raw=store.get(PLACE_PREVIEW_KEY,null);
  const out={hall:null,rooms:{},own:null};
  if(!raw||typeof raw!=="object") return out;
  const cleanEntry=(scope,e)=>{
    if(!e||typeof e!=="object") return null;
    const placement=placeClean(scope,e.placement);
    return placement?{placement,
      at:isFinite(e.at)?e.at:0}:null;
  };
  out.hall=cleanEntry("hall",raw.hall);
  if(raw.rooms&&typeof raw.rooms==="object")
    Object.keys(raw.rooms).slice(0,64).forEach(uid=>{
      const e=cleanEntry("room",raw.rooms[uid]);
      if(e) out.rooms[uid]=e;
    });
  /* own：這台上次登入的自己是誰（uid＋身分證英文），
     開機 uid 還沒驗證回來時靠它認出自己那份快取，
     個人房首繪跟大廳一樣直接套、不先閃預設 */
  if(raw.own&&typeof raw.own.uid==="string"&&raw.own.uid
     &&/^[A-Z]$/.test(raw.own.letter||""))
    out.own={uid:raw.own.uid,letter:raw.own.letter};
  return out;
}
function placeRememberOwn(uid,letter){
  if(!uid||!/^[A-Z]$/.test(letter||"")) return;
  const all=placePreviewRead();
  if(all.own&&all.own.uid===uid&&all.own.letter===letter)
    return;
  all.own={uid,letter};
  store.set(PLACE_PREVIEW_KEY,all);
}
function placePreviewSet(scope,ownerUid,placement,at,force){
  if(scope==="room"&&!ownerUid) return;
  const cleaned=placeClean(scope,placement);
  if(!cleaned) return;
  const all=placePreviewRead();
  const prev=scope==="hall"?all.hall:all.rooms[ownerUid];
  const when=isFinite(at)?at:0;
  if(prev&&!force&&prev.at>when) return;
  const entry={placement:cleaned,at:when};
  if(scope==="hall") all.hall=entry;
  else{
    all.rooms[ownerUid]=entry;
    if(myIdentity.uid&&ownerUid===myIdentity.uid
       &&/^[A-Z]$/.test(myIdentity.letter||""))
      all.own={uid:ownerUid,letter:myIdentity.letter};
  }
  store.set(PLACE_PREVIEW_KEY,all);
}
function placePreviewClear(scope,ownerUid){
  const all=placePreviewRead();
  if(scope==="hall") all.hall=null;
  else delete all.rooms[ownerUid];
  store.set(PLACE_PREVIEW_KEY,all);
}
function placeErrText(e){
  if(!e) return "未知錯誤";
  const code=e.code||e.status||"";
  const msg=String(e.message||e||"").slice(0,90);
  return (code?code+" ":"")+msg;
}
function placeSamePlacement(scope,a,b){
  const ca=placeClean(scope,a), cb=placeClean(scope,b);
  return !!ca&&!!cb&&JSON.stringify(ca)===JSON.stringify(cb);
}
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
/* 一份擺放要套到哪組 items：大廳、自己房、正在參觀的房；
   其他人的房只進快取（參觀時再套），回傳 null。 */
function placeTargetItems(scope,ownerUid){
  if(scope==="hall") return HALL_ITEMS;
  if(ownerUid&&myIdentity.uid&&ownerUid===myIdentity.uid)
    return myRoomState.items;
  if(isVisitingRoom()&&ownerUid
     &&ownerUid===currentRoomOwnerUid())
    return visitRoomState.items;
  return null;
}
/* 套用一份雲端／廣播擺放。at 用來擋舊訊息蓋新擺放。
   自己正在擺同一間時，保留自己動過／拖曳中的家具
   （別人同時擺的照常更新，不互相蓋掉）。 */
function placeApplyCloud(scope,ownerUid,raw,at){
  const placement=placeClean(scope,raw);
  if(!placement) return false;
  const prev=placeCacheGet(scope,ownerUid);
  /* at=0 是「雲端還沒這列、用預設」：已有任何一份（廣播／
     待補存／雲端列）時不准用預設蓋掉，預設的時間也不能
     記成現在，否則之後讀到真正的雲端列會被誤判成舊訊息
     擋下、大廳就永遠停在預設原狀。 */
  if(prev&&prev.at&&(!at||at<prev.at)) return false;
  const entry={placement,at:at||0};
  if(scope==="hall") placeCloudCache.hall=entry;
  else placeCloudCache.rooms[ownerUid]=entry;
  /* 回寫首繪快取：下次重新整理首繪就是這份，不閃預設 */
  placePreviewSet(scope,ownerUid,placement,at||0);
  const items=placeTargetItems(scope,ownerUid);
  if(!items) return true;   /* 參觀快取 */
  const sameScene=placeMode&&scope===placeScope()
    &&(scope==="hall"||ownerUid===placeOwnerUid());
  if(sameScene){
    const keep={};
    Object.keys(placement).forEach(id=>{
      if(!placeTouched.has(id)
         &&!(placeDrag&&placeDrag.item.id===id))
        keep[id]=placement[id];
    });
    placeApplyTo(items,keep);
  }else placeApplyTo(items,placement);
  placeRebuild();
  return true;
}
/* 參觀：把房主的雲端擺放套到他的房間狀態 */
function placeCachedRoomPlacement(ownerUid){
  let e=placeCloudCache.rooms[ownerUid];
  if(!e&&ownerUid){
    /* 記憶體沒有就讀本機首繪快取（進房首繪先套上次
       已知擺放，不先畫預設再等雲端換過來） */
    e=placePreviewRead().rooms[ownerUid]||null;
    if(e) placeCloudCache.rooms[ownerUid]=e;
  }
  return e?JSON.parse(JSON.stringify(e.placement)):null;
}
function placeApplyRoomPlacementTo(state,ownerUid){
  const placement=placeCachedRoomPlacement(ownerUid);
  if(placement&&state) placeApplyTo(state.items,placement);
  return !!placement;
}
/* 進個人房／登入還原前，套回自己上次已知擺放（首繪
   快取，跟大廳一樣）：本機舊保存 → 記憶體已知（雲端／
   廣播／即時拖曳）→ 本機首繪快取（比記憶體新才套，
   不蓋掉剛收到的即時擺放）→ 待補存（不比已知舊才套）。
   不管房間狀態是剛重建、owner 還沒驗證回來（uidHint
   用房間紀錄的 uid）、還是早就建好，都在畫出個人房
   之前套完，不得先畫預設再跳成擺好的樣子；雲端讀到
   後仍以雲端為準校正。回傳是否有套到任何一份。 */
function placeApplyOwnLastKnown(uidHint){
  const uid=uidHint||myIdentity.uid
    ||myRoomState.ownerUid||null;
  let applied=false, newestAt=-1;
  const saved=store.get(PLACE_STORE_KEY,{})||{};
  if(saved.room){
    placeApplyTo(myRoomState.items,saved.room);
    applied=true;
  }
  const mem=uid?placeCloudCache.rooms[uid]:null;
  if(mem){
    placeApplyTo(myRoomState.items,mem.placement);
    applied=true;
    newestAt=Math.max(newestAt,mem.at||0);
  }
  const prev=uid?placePreviewRead().rooms[uid]:null;
  if(prev){
    newestAt=Math.max(newestAt,prev.at||0);
    if(!mem||(prev.at||0)>(mem.at||0)){
      placeApplyTo(myRoomState.items,prev.placement);
      applied=true;
      placeCloudCache.rooms[uid]=prev;
    }
  }
  const pending=placePendingGet();
  if(pending&&pending.scope==="room"
     &&(!pending.uid||!uid||pending.uid===uid)
     &&pending.at>=newestAt){
    placeApplyTo(myRoomState.items,pending.placement);
    applied=true;
    if(uid) placeCloudCache.rooms[uid]=
      {placement:pending.placement,at:pending.at};
  }
  if(uid&&myIdentity.uid===uid)
    placeRememberOwn(uid,myIdentity.letter);
  return applied;
}
function placeApplyOwnCached(){
  placeApplyOwnLastKnown(myIdentity.uid);
}
function placeCloudMissing(e){
  return !!e&&(e.code==="42P01"||e.code==="PGRST205"
    ||/room_placements/.test(String(e.message||"")));
}
function placeWarnCloudOff(){
  if(placeCloudWarned) return;
  placeCloudWarned=true;
  connToast("保存失敗：雲端同步尚未啟用","warn",5200);
}
/* 登入後讀全部擺放（大廳 1 份＋每人個人房各 1 份，最多
   27 列小資料；頻道連上與進大廳各觸發一次，同時只跑一份，
   重連會再讀）。大廳沒有雲端列＝共用預設；自己個人房
   沒有雲端列但本機有舊擺放時，第一次自動上傳成雲端那份。
   本機有待補存（上次按確定沒寫進雲端）時：雲端已有更新
   的一份就丟掉待補存，否則套用待補存並立刻重試補存，
   重新整理不會恢復原狀。讀取失敗重試幾次，仍失敗明講
   錯誤碼（不再安靜吞掉、假裝是預設擺設）。 */
function loadCloudPlacements(client){
  if(!client||!authSession) return Promise.resolve(false);
  if(placeLoadPromise) return placeLoadPromise;
  placeLoadPromise=(async()=>{
    const loadStartedAt=Date.now();
    let lastErr=null;
    for(let attempt=0;attempt<3;attempt++){
      try{
        const {data,error}=await client.from("room_placements")
          .select("room_key,scope,owner_uid,placement,updated_at");
        if(error) throw error;
        placeCloudReady=true;
        let hallRow=null, ownRow=null;
        (data||[]).forEach(r=>{
          const at=r.updated_at
            ?new Date(r.updated_at).getTime():0;
          if(r.scope==="hall") hallRow=r;
          else if(r.scope==="room"&&r.owner_uid){
            if(myIdentity.uid&&r.owner_uid===myIdentity.uid)
              ownRow=r;
            placeApplyCloud("room",r.owner_uid,r.placement,at);
          }
        });
        const hallAt=hallRow&&hallRow.updated_at
          ?new Date(hallRow.updated_at).getTime():0;
        const ownAt=ownRow&&ownRow.updated_at
          ?new Date(ownRow.updated_at).getTime():0;
        const pending=placePendingGet();
        if(hallRow) placeApplyCloud("hall",null,
          hallRow.placement,hallAt);
        else if(!(pending&&pending.scope==="hall")){
          /* 雲端已無大廳列＝正式紀錄是預設：清掉首繪快取
             回預設，不讓舊快取永遠擋住校正；但讀取途中
             剛收到別人確認的廣播（at 比讀取開始新）不蓋 */
          const prev=placeCloudCache.hall;
          if(!prev||prev.at<=loadStartedAt){
            placeCloudCache.hall=null;
            placePreviewClear("hall",null);
            placeApplyCloud("hall",null,PLACE_DEFAULTS.hall,0);
          }
        }
        if(pending){
          const cloudRow=pending.scope==="hall"?hallRow:ownRow;
          const cloudAt=pending.scope==="hall"?hallAt:ownAt;
          const mine=pending.scope==="hall"
            ||!pending.uid||pending.uid===myIdentity.uid;
          if(!mine||(cloudRow&&cloudAt>pending.at+1000
             &&!placeSamePlacement(pending.scope,
               cloudRow.placement,pending.placement))){
            /* 雲端已有別人後來存的更新一份：以雲端為準 */
            placePendingClear(pending.scope,pending.at);
          }else if(cloudRow&&placeSamePlacement(pending.scope,
              cloudRow.placement,pending.placement)){
            placePendingClear(pending.scope,pending.at);
          }else{
            /* 雲端還沒這份：先套待補存，再重試寫入 */
            placeApplyCloud(pending.scope,
              pending.scope==="hall"?null:myIdentity.uid,
              pending.placement,pending.at);
            saveCloudPlacement(pending.placement,false,
              pending.scope,{retry:true,pendingAt:pending.at});
          }
        }
        if(!ownRow&&myIdentity.uid
           &&!(pending&&pending.scope==="room")){
          const local=(store.get(PLACE_STORE_KEY,{})||{}).room;
          const cleaned=placeClean("room",local);
          if(cleaned) saveCloudPlacement(cleaned,true,"room");
          else{
            /* 雲端已無自己那列、也無本機舊擺放可上傳：
               清掉首繪快取回預設（讀取途中剛收到的廣播
               除外），不讓舊快取永遠擋住雲端校正 */
            const prev=placeCloudCache.rooms[myIdentity.uid];
            if(prev&&prev.at<=loadStartedAt
               &&!placeSamePlacement("room",prev.placement,
                 PLACE_DEFAULTS.room)){
              delete placeCloudCache.rooms[myIdentity.uid];
              placePreviewClear("room",myIdentity.uid);
              placeApplyCloud("room",myIdentity.uid,
                PLACE_DEFAULTS.room,0);
            }
          }
        }
        return true;
      }catch(e){
        lastErr=e;
        if(placeCloudMissing(e)) break;
        await new Promise(r=>setTimeout(r,1200*(attempt+1)));
      }
    }
    placeCloudReady=false;
    if(placeCloudMissing(lastErr)) placeWarnCloudOff();
    else connToast("擺放讀取失敗（"+placeErrText(lastErr)+"）",
      "warn",5200);
    /* 待補存先套上，讀不到雲端也不恢復原狀 */
    const pending=placePendingGet();
    if(pending) placeApplyCloud(pending.scope,
      pending.scope==="hall"?null:myIdentity.uid,
      pending.placement,pending.at);
    setTimeout(()=>{ if(authSession)
      getSbClient().then(c=>c&&loadCloudPlacements(c)); },15000);
    return false;
  })().finally(()=>{ placeLoadPromise=null; });
  return placeLoadPromise;
}
/* 進參觀房時向雲端抓房主最新一份（快取可能還沒收到廣播） */
async function placeFetchRoomPlacement(ownerUid){
  if(!ONLINE||!ownerUid||!authSession) return;
  const client=await getSbClient();
  if(!client) return;
  const fetchStartedAt=Date.now();
  try{
    const {data,error}=await client.from("room_placements")
      .select("placement,updated_at")
      .eq("room_key","room:"+ownerUid).maybeSingle();
    if(error) throw error;
    placeCloudReady=true;
    if(data) placeApplyCloud("room",ownerUid,data.placement,
      data.updated_at?new Date(data.updated_at).getTime():0);
    else{
      /* 房主雲端已無此列＝預設：清掉首繪快取回預設
         （抓取途中剛收到房主確認的廣播除外） */
      const prev=placeCloudCache.rooms[ownerUid];
      if(prev&&prev.at<=fetchStartedAt
         &&!placeSamePlacement("room",prev.placement,
           PLACE_DEFAULTS.room)){
        delete placeCloudCache.rooms[ownerUid];
        placePreviewClear("room",ownerUid);
        placeApplyCloud("room",ownerUid,PLACE_DEFAULTS.room,0);
      }
    }
  }catch(e){
    if(placeCloudMissing(e)){ placeCloudReady=false; placeWarnCloudOff(); }
  }
}
/* 按確定保存：先寫本機待補存，再寫雲端，寫完讀回同一列
   核對內容真的存進去才算成功、才廣播給其他人即時更新
   （upsert 被 RLS 擋下時可能不報錯只回空結果，讀回核對
   才不會誤報成功）。失敗不還原擺放：待補存留在本機，
   重新整理先套這份並自動重試；明講錯誤碼，大家還看不到
   就直說。還沒登入驗證完（uid／通行證未到）也先留待補存，
   登入後讀雲端時自動補存。 */
async function saveCloudPlacement(placement,migrating,scope,opts){
  scope=scope||"room"; opts=opts||{};
  placement=placeClean(scope,placement)||placement;
  const pendingAt=opts.pendingAt||Date.now();
  if(!migrating) placePendingSet(scope,placement,pendingAt);
  const uid=myIdentity.uid;
  if(!ONLINE) return false;
  if(!uid||!authSession){
    if(!migrating) connToast("保存失敗：尚未連上，稍後自動重試",
      "warn",5200);
    return false;
  }
  const client=await getSbClient();
  if(!client){
    if(!migrating) connToast("保存失敗：尚未連上，稍後自動重試",
      "warn",5200);
    return false;
  }
  const row=scope==="hall"
    ?{room_key:"hall",scope:"hall",owner_uid:null,
      placement,updated_by:uid}
    :{room_key:"room:"+uid,scope:"room",owner_uid:uid,
      placement,updated_by:uid};
  placeSaving++;
  try{
    const {error}=await client.from("room_placements")
      .upsert(row,{onConflict:"room_key"});
    if(error) throw error;
    /* 讀回核對：列存在且內容一致才算真的存進雲端 */
    const {data:back,error:backErr}=await client
      .from("room_placements")
      .select("placement,updated_at")
      .eq("room_key",row.room_key).maybeSingle();
    if(backErr) throw backErr;
    if(!back||!placeSamePlacement(scope,back.placement,placement))
      throw {code:"VERIFY",
        message:"雲端讀回的擺放與剛保存的不一致"};
    placeCloudReady=true;
    placePendingClear(scope,pendingAt);
    const at=back.updated_at
      ?new Date(back.updated_at).getTime():Date.now();
    if(scope==="hall") placeCloudCache.hall={placement,at};
    else placeCloudCache.rooms[uid]={placement,at};
    /* 首繪快取以伺服器時間為準（force 校正本機時鐘）：
       待補存清掉後，重新整理靠這份首繪、不閃預設 */
    placePreviewSet(scope,scope==="hall"?null:uid,
      placement,at,true);
    if(Net&&Net.sendPlacement)
      Net.sendPlacement({scope,
        ownerUid:scope==="hall"?null:uid,placement,at});
    if(!migrating) connToast("保存完畢");
    return true;
  }catch(e){
    if(placeCloudMissing(e)){ placeCloudReady=false;
      placeWarnCloudOff(); }
    else if(!migrating) connToast(
      "保存失敗（"+placeErrText(e)+"）","warn",5200);
    return false;
  }finally{ placeSaving--; }
}
/* 收到別人按確定後的廣播：大廳任何已核准會員送的都算
   （共用擺設、大家都能擺）；個人房只認房主本人送的。
   送出者身分由 app-net 用 presence 核對後傳入。 */
function placeOnBroadcast(p,sender){
  const senderUid=sender&&sender.uid;
  if(!p||!senderUid) return;
  if(p.scope==="hall"){
    placeApplyCloud("hall",null,p.placement,
      parseFloat(p.at)||Date.now());
  }else if(p.scope==="room"&&p.ownerUid
           &&senderUid===p.ownerUid){
    placeApplyCloud("room",p.ownerUid,p.placement,
      parseFloat(p.at)||Date.now());
  }
}
/* ---------- 拖曳過程即時廣播（誰正在擺哪件） ----------
   phase：hold（選中／抓著）／drag（拖曳中，半透明預覽）／
   drop・rotate・reset（已放下，立刻套用到大家場景）／
   revert（取消還原）／end（離開擺放模式，標示消失）。
   暱稱不放 payload，接收端取 presence 的名字顯示。 */
function sendPlaceLive(phase,item,x,z,rot){
  if(!ONLINE||!Net||!Net.sendPlaceLive||!item) return;
  Net.sendPlaceLive({scope:placeScope(),
    ownerUid:placeOwnerUid(),itemId:item.id,
    x:+x.toFixed(2),z:+z.toFixed(2),rot:rot||0,phase});
}
function placeBroadcastCurrent(phase){
  const it=placeDrag?placeDrag.item:placeSel;
  if(!it) return;
  const c=placeDrag?placeDrag.cand:it;
  sendPlaceLive(phase,it,c.x,c.z,
    placeDrag?placeDrag.cand.rot:(it.rot||0));
}
function placeForgetSender(senderId){
  delete remotePlaceHolds[senderId];
}
function placeCacheMerge(scope,ownerUid,itemId,val){
  const prev=placeCacheGet(scope,ownerUid);
  const placement=Object.assign({},
    prev?prev.placement:PLACE_DEFAULTS[scope]);
  placement[itemId]=val;
  const entry={placement,at:Date.now()};
  if(scope==="hall") placeCloudCache.hall=entry;
  else placeCloudCache.rooms[ownerUid]=entry;
}
function placeOnLive(p,sender){
  if(!p||!sender||!sender.uid) return;
  const scope=p.scope==="hall"?"hall"
    :p.scope==="room"?"room":null;
  if(!scope) return;
  const ownerUid=scope==="room"?p.ownerUid:null;
  /* 個人房只有房主能擺：不是房主送的一律不理 */
  if(scope==="room"&&(!ownerUid||sender.uid!==ownerUid)) return;
  const phases=["hold","drag","drop","rotate","reset",
    "revert","end"];
  if(phases.indexOf(p.phase)<0) return;
  if(p.phase==="end"){ placeForgetSender(sender.id); return; }
  const cleaned=placeClean(scope,
    {[p.itemId]:{x:p.x,z:p.z,rot:p.rot}});
  if(!cleaned||!cleaned[p.itemId]) return;
  const val=cleaned[p.itemId];
  if(p.phase==="revert"){
    placeForgetSender(sender.id);
  }else{
    remotePlaceHolds[sender.id]={name:sender.name,scope,
      ownerUid,itemId:p.itemId,x:val.x,z:val.z,rot:val.rot,
      phase:p.phase,at:Date.now()};
  }
  /* 放下／轉向／還原：立刻套用到對應場景（我正在拖同一件
     時以我手上這件為準，不被拉走）；拖曳中只畫預覽。 */
  if(["drop","rotate","reset","revert"].indexOf(p.phase)>=0){
    placeCacheMerge(scope,ownerUid,p.itemId,val);
    const items=placeTargetItems(scope,ownerUid);
    const draggingMine=placeDrag&&placeDrag.item.id===p.itemId
      &&scope===placeScope()
      &&(scope==="hall"||ownerUid===placeOwnerUid());
    if(items&&!draggingMine){
      placeApplyTo(items,{[p.itemId]:val});
      placeRebuild();
    }
  }
}
/* 移動／旋轉後重建目前場景的碰撞／支撐／繪製清單 */
function placeRebuild(){
  HALL_SCENE.surfaces=HALL_ITEMS.flatMap(itemSurfaces);
  HALL_SCENE.solids=HALL_ITEMS.flatMap(itemSolids);
  HALL_SCENE.furniture=HALL_ITEMS.map(it=>({d:itemDepth(it),
    rect:itemRect(it),h:it.h,
    f:()=>{ if(!drawFurnitureSVG(it)) HALL_DRAWERS[it.kind](it); }}));
  roomScene=buildRoomScene(myRoomState);
  if(visitRoomState) visitScene=buildRoomScene(visitRoomState);
  applySceneSet(isVisitingRoom()?visitScene
    :inOwnRoom()?roomScene:HALL_SCENE);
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
  /* 參觀中不能動主人的家具（只有房主能擺自己的房） */
  if(isVisitingRoom()){
    SFX.pop();
    return;
  }
  hidePops();
  placeMode=true;
  placeTouched=new Set();
  /* 沒點家具就進來：先選第一件，浮動按鈕立刻出現在它旁邊 */
  placeSel=item||placeMovable()[0]||null;
  placeSnapshot=placeSnapshotOf(placeAllItems());
  $("#placeBar").hidden=false;
  sceneEl.classList.add("placing");
  SFX.pop();
  /* 即時標示：大家看到我正在擺哪件；心跳維持標示 */
  placeBroadcastCurrent("hold");
  clearInterval(placeLiveTimer);
  placeLiveTimer=setInterval(()=>{
    if(placeMode) placeBroadcastCurrent(placeDrag?"drag":"hold");
  },1500);
}
function exitPlaceMode(save){
  if(!placeMode) return;
  const scene=placeSceneKey();       /* hall | room */
  const scope=placeScope();
  const items=placeAllItems();
  const snapshot=placeSnapshot||{};
  const touched=[...placeTouched];
  clearInterval(placeLiveTimer); placeLiveTimer=null;
  if(save){
    const placement=placeSnapshotOf(items);
    placeBroadcastCurrent("end");
    /* 本機留自己個人房一份（離線退路／開機預覽）；大廳
       共用那份不存成常駐本機擺放。另寫首繪快取（只是
       下次重新整理首繪預覽，雲端驗證成功會以伺服器
       時間校正、雲端讀到更新的也會蓋掉），按確定後
       立刻重新整理首繪就是這份、不閃預設原狀。 */
    const all=store.get(PLACE_STORE_KEY,{})||{};
    if(scene==="room") all.room=placement;
    else delete all.hall;
    store.set(PLACE_STORE_KEY,all);
    placePreviewSet(scope,
      scope==="hall"?null:myIdentity.uid,placement,Date.now());
    if(ONLINE){
      /* 先寫待補存再送雲端（saveCloudPlacement 內）：按完
         立刻重新整理也不丟，失敗保留擺放自動重試，不還原 */
      connToast("擺放保存中......");
      saveCloudPlacement(placement,false,scope);
    }else{
      connToast("保存完畢");
    }
  }else{
    /* 取消只還原自己動過的，不蓋掉別人同時的擺放 */
    const revert={};
    touched.forEach(id=>{ if(snapshot[id])
      revert[id]=snapshot[id]; });
    placeApplyTo(items,revert);
    placeRebuild();
    touched.forEach(id=>{
      const it=items.find(x=>x.id===id);
      if(it&&snapshot[id]) sendPlaceLive("revert",it,
        snapshot[id].x,snapshot[id].z,snapshot[id].rot);
    });
    placeBroadcastCurrent("end");
  }
  placeMode=false; placeDrag=null; placeSel=null;
  placeSnapshot=null; placeTouched=new Set();
  $("#placeBar").hidden=true;
  syncPlaceTools();
  sceneEl.classList.remove("placing");
  SFX.pop();
}
function rotatePlaceItem(item,dir){
  const rot=(((item.rot||0)+(dir||1))%4+4)%4;
  if(placeValid(item,item.x,item.z,rot)){
    placeSel=item;
    placeTouched.add(item.id);
    placeCommit(item,item.x,item.z,rot);
    sendPlaceLive("rotate",item,item.x,item.z,rot);
    SFX.pop();
  }else{
    connToast("轉不過去：會撞到家具","warn");
    SFX.pop();
  }
}
$("#placeConfirm").onclick=()=>exitPlaceMode(true);
$("#placeCancel").onclick=()=>exitPlaceMode(false);
$("#placeReset").onclick=()=>{
  if(!placeMode) return;
  const items=placeAllItems();
  placeApplyTo(items,PLACE_DEFAULTS[placeScope()]);
  placeRebuild();
  placeMovable(items).forEach(it=>{
    placeTouched.add(it.id);
    sendPlaceLive("reset",it,it.x,it.z,it.rot||0);
  });
  placeBroadcastCurrent("hold");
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
    +(isVisitingRoom()?"・參觀中（主人的家具）"
      :inOwnRoom()?"・我的房間"
      :"・大廳共用（大家都能擺）");
  placePop($("#placePop"),x,y);
}
/* ---------- 場景指標：右鍵選單／右鍵拖曳高低視角／左鍵拖放 ----------
   用 capture 攔在 app-actions.js 的處理器之前。
   右鍵點按（沒拖曳）開選單：點人物開人物選單、點家具／
   地板開擺放選單（擺放模式中不開）。右鍵按住上下拖曳
   調擬真高低視角（viewTilt，見 app-scene.js）：往上拖
   視角變高、往下拖視角變低，鬆開保留、雙擊重置。
   contextmenu 在不同平台觸發時機不同（按下或放開），
   按下時先擱著選單、放開確認沒拖曳才開，不衝突。 */
let tiltDrag=null, tiltPendingMenu=null, tiltSuppressUntil=0;
let tiltHintShown=false;
function openRightMenu(x,y){
  if(placeMode) return;
  const fake={clientX:x,clientY:y};
  const c=pickChar(fake);
  if(c&&!(c.thrownBy||c.flyingThrow)){
    openPersonPop(c,x,y); wave(c);
  }else{
    openPlaceMenu(pickPlaceItem(fake),x,y);
  }
  SFX.pop();
}
sceneEl.addEventListener("contextmenu",e=>{
  if(!inHall()) return;
  e.preventDefault(); e.stopPropagation();
  if(tiltDrag){ tiltPendingMenu={x:e.clientX,y:e.clientY}; return; }
  if(Date.now()<tiltSuppressUntil) return;  /* 剛拖完視角 */
  openRightMenu(e.clientX,e.clientY);
},true);
sceneEl.addEventListener("pointerdown",e=>{
  if(!inHall()) return;
  /* 右鍵按住：準備拖曳調高低視角（點按放開仍開選單） */
  if(e.button===2){
    tiltDrag={id:e.pointerId,startY:e.clientY,
      startTilt:viewTilt,moved:false};
    tiltPendingMenu=null;
    try{ sceneEl.setPointerCapture(e.pointerId); }catch(err){}
    return;
  }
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
    /* 抓起家具就即時標示：大家知道誰正在擺哪件 */
    placeBroadcastCurrent("hold");
  }else{
    /* 拖空白處平移視角：保留選取，浮動按鈕繼續跟著家具 */
    placePan={id:e.pointerId,startX:e.clientX,startY:e.clientY,
      pan0:{x:pan.x,y:pan.y}};
  }
  try{ sceneEl.setPointerCapture(e.pointerId); }catch(err){}
},true);
sceneEl.addEventListener("pointermove",e=>{
  if(tiltDrag&&e.pointerId===tiltDrag.id){
    e.preventDefault(); e.stopPropagation();
    const dy=e.clientY-tiltDrag.startY;
    if(Math.abs(dy)>6){
      if(!tiltDrag.moved){
        tiltDrag.moved=true;
        hidePops();
        sceneEl.style.cursor="ns-resize";
        tiltHintShown=true;
      }
      /* 往上拖視角變高（地板拉高）、往下拖視角變低 */
      viewTilt=clamp(tiltDrag.startTilt-dy/550,
        VIEW_TILT_MIN,VIEW_TILT_MAX);
      viewManual=true;
      computeView();
    }
    return;
  }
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
    const changed=x!==placeDrag.cand.x||z!==placeDrag.cand.z;
    if(changed) placeDrag.moved=true;
    placeDrag.cand.x=x; placeDrag.cand.z=z;
    placeDrag.valid=placeValid(it,x,z,placeDrag.cand.rot);
    /* 拖曳過程即時廣播（節流約 70ms），大家同步看到預覽 */
    const now=Date.now();
    if(changed&&now-placeLiveLastAt>=70){
      placeLiveLastAt=now;
      placeBroadcastCurrent("drag");
    }
  }else if(placePan&&e.pointerId===placePan.id){
    e.preventDefault(); e.stopPropagation();
    pan.x=placePan.pan0.x+(e.clientX-placePan.startX);
    pan.y=placePan.pan0.y+(e.clientY-placePan.startY);
    viewManual=true;
    computeView();
  }
},true);
function placePointerEnd(e){
  if(tiltDrag&&e.pointerId===tiltDrag.id){
    e.preventDefault(); e.stopPropagation();
    const moved=tiltDrag.moved;
    tiltDrag=null;
    sceneEl.style.cursor="";
    if(moved){
      tiltSuppressUntil=Date.now()+450;
      tiltPendingMenu=null;
    }else if(tiltPendingMenu){
      const m=tiltPendingMenu; tiltPendingMenu=null;
      openRightMenu(m.x,m.y);
    }
    return;
  }
  clearTimeout(placeLongPress); placeLongPress=null;
  if(!placeMode) return;
  if(placeDrag&&e.pointerId===placeDrag.id){
    e.preventDefault(); e.stopPropagation();
    const d=placeDrag; placeDrag=null;
    if(d.moved){
      if(d.valid){
        placeTouched.add(d.item.id);
        placeCommit(d.item,d.cand.x,d.cand.z,d.cand.rot);
        sendPlaceLive("drop",d.item,d.cand.x,d.cand.z,
          d.cand.rot);
        SFX.pop();
      }else{
        connToast("這裡放不下","warn");
        SFX.pop();
        placeBroadcastCurrent("hold");
      }
    }else placeBroadcastCurrent("hold");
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
/* 「暱稱 正在擺沙發」標示牌：家具上方小藥丸，
   類似抓取對方時大家都知道誰被抓——誰在擺哪件一目了然 */
function drawPlaceTag(name,item,x,z,rot){
  const label=name+" 正在擺"+(PLACE_NAMES[item.svg]||"家具");
  const [cx,cy]=P(x,(item.h||1)+.62,z);
  ctx.save();
  ctx.font="900 13px 'PingFang TC','Microsoft JhengHei',sans-serif";
  const w=ctx.measureText(label).width+22, h=26;
  const px=clamp(cx,w/2+6,Math.max(w/2+6,viewW-w/2-6));
  const py=clamp(cy,44,Math.max(44,viewH-70));
  ctx.beginPath();
  ctx.roundRect(px-w/2,py-h/2,w,h,h/2);
  ctx.fillStyle="rgba(255,251,243,.95)"; ctx.fill();
  ctx.strokeStyle="rgba(226,96,122,.9)";
  ctx.lineWidth=1.6; ctx.stroke();
  ctx.fillStyle="#7a3a2e";
  ctx.textAlign="center"; ctx.textBaseline="middle";
  ctx.fillText(label,px,py+1);
  /* 小尾巴指向家具 */
  ctx.beginPath();
  ctx.moveTo(px-6,py+h/2-2); ctx.lineTo(px+6,py+h/2-2);
  ctx.lineTo(clamp(cx,px-10,px+10),py+h/2+8);
  ctx.closePath();
  ctx.fillStyle="rgba(255,251,243,.95)"; ctx.fill();
  ctx.restore();
}
function drawPlacementPreview(){
  /* 別人正在擺的（同場景才畫）：佔地框＋拖曳半透明預覽
     ＋暱稱標示；逾時或對方已離開就清掉 */
  const now=Date.now();
  Object.keys(remotePlaceHolds).forEach(id=>{
    const hold=remotePlaceHolds[id];
    if(now-hold.at>5000
       ||!chars.some(c=>c.id===id&&c.remote)){
      delete remotePlaceHolds[id]; return;
    }
    const relevant=hold.scope==="hall"
      ?!inPersonalRoom()
      :inPersonalRoom()
        &&hold.ownerUid===currentRoomOwnerUid();
    if(!relevant) return;
    const it=placeAllItems().find(x=>x.id===hold.itemId);
    if(!it) return;
    const [fw,fd]=rotSize(it.w,it.d,hold.rot);
    drawPlaceFootprint(hold.x,hold.z,fw,fd,
      "rgba(242,160,168,.30)","rgba(194,74,99,.95)");
    if(hold.phase==="drag"){
      ctx.save();
      ctx.globalAlpha=.68;
      drawFurnitureSVG({svg:it.svg,kind:it.kind,scale:it.scale,
        baseRot:it.baseRot,baseFlip:it.baseFlip,
        x:hold.x,z:hold.z,rot:hold.rot});
      ctx.restore();
    }
    drawPlaceTag(hold.name,it,hold.x,hold.z,hold.rot);
  });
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
    drawPlaceTag(me.name,it,d.cand.x,d.cand.z,d.cand.rot);
  }else if(placeSel){
    drawPlaceTag(me.name,placeSel,placeSel.x,placeSel.z,
      placeSel.rot||0);
  }
  syncPlaceTools();
}
/* 換身分證重建自己房間後，套回本機那份（雲端讀到後
   再以雲端為準覆蓋） */
function placeApplyOwnLocal(){
  const saved=store.get(PLACE_STORE_KEY,{})||{};
  placeApplyTo(myRoomState.items,saved.room);
  const pending=placePendingGet();
  if(pending&&pending.scope==="room")
    placeApplyTo(myRoomState.items,pending.placement);
}
/* ---------- 開機套用保存的擺放（首繪，不閃預設） ----------
   順序：本機舊保存 → 首繪快取（上次已知雲端／確認的
   擺放）→ 待補存（上次按確定還沒寫進雲端，且不比快取
   舊時）。全部在首繪前套完，記住帳號重新整理直接畫
   上次確認的狀態，不先閃預設原狀再跳雲端那份；登入後
   雲端讀到的一律再校正（更新的蓋掉、已無此列回預設）。 */
(function placeInit(){
  const saved=store.get(PLACE_STORE_KEY,null);
  let applied=false;
  if(saved){
    /* 大廳是共用那份：連線模式不套本機舊擺放（下面用
       首繪快取）；離線 demo 才用本機。自己房先套本機。 */
    if(!ONLINE) placeApplyTo(HALL_ITEMS,saved.hall);
    placeApplyTo(myRoomState.items,saved.room);
    applied=true;
  }
  const preview=placePreviewRead();
  if(preview.hall){
    placeCloudCache.hall=preview.hall;
    placeApplyTo(HALL_ITEMS,preview.hall.placement);
    applied=true;
  }
  /* 每間個人房快取先進記憶體：參觀／進自己房時直接套，
     不等雲端。自己那份跟大廳一樣開機就套進個人房狀態
     （不管重新整理前在大廳還是個人房）：uid 還沒驗證
     回來，先用房間紀錄／上次登入留下的 own 對身分證
     英文認人，對不上不套別人的房；之後進個人房首繪
     就是上次擺好的樣子，不先閃預設再跳。 */
  Object.keys(preview.rooms).forEach(uid=>{
    placeCloudCache.rooms[uid]=preview.rooms[uid];
  });
  const sceneRec=typeof readRoomScene==="function"
    ?readRoomScene():null;
  const savedLogin=typeof readSavedLogin==="function"
    ?readSavedLogin():null;
  const savedLetter=savedLogin&&savedLogin.letter;
  let ownUid=null;
  if(sceneRec&&sceneRec.uid&&sceneRec.letter&&savedLetter
     &&sceneRec.letter===savedLetter)
    ownUid=sceneRec.uid;
  else if(preview.own&&savedLetter
     &&preview.own.letter===savedLetter)
    ownUid=preview.own.uid;
  else if(sceneRec&&sceneRec.mode==="room"&&sceneRec.uid
     &&!(sceneRec.letter&&savedLetter))
    ownUid=sceneRec.uid; /* 舊紀錄無英文可對：刷新前就在自己房 */
  if(ownUid){
    if(!myRoomState.ownerUid) myRoomState.ownerUid=ownUid;
    if(preview.rooms[ownUid]){
      placeApplyTo(myRoomState.items,
        preview.rooms[ownUid].placement);
      applied=true;
    }
  }
  /* 待補存（上次按確定沒寫進雲端）：首繪就套上，重新
     整理不閃回原狀；但快取已有更新的一份（別人後來
     存的）時不套舊待補存，雲端讀到後也會丟掉它 */
  const pending=placePendingGet();
  if(pending&&pending.scope==="hall"
     &&(!preview.hall||pending.at>=preview.hall.at)){
    placeApplyTo(HALL_ITEMS,pending.placement);
    placeCloudCache.hall={placement:pending.placement,
      at:pending.at};
    applied=true;
  }else if(pending&&pending.scope==="room"
     &&(!pending.uid||!ownUid||pending.uid===ownUid)){
    const pUid=pending.uid||ownUid;
    const prevRoom=pUid?preview.rooms[pUid]:null;
    if(!prevRoom||pending.at>=prevRoom.at){
      placeApplyTo(myRoomState.items,pending.placement);
      if(pUid)
        placeCloudCache.rooms[pUid]={
          placement:pending.placement,at:pending.at};
      applied=true;
    }
  }
  if(applied) placeRebuild();
})();
