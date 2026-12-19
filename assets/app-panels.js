/* 聊聊基地 — app-panels.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* style panel + live preview.
   The preview reuses drawChar itself (same flat-vector person, same
   hair / skin / outfit / accessory drawing) on its own canvas, with
   the scene globals ctx/S/ox/oy swapped in for the duration of the
   call and restored after — so what you see is exactly the character
   in the hall, full body, updating the instant an option changes. */
const previewChar={id:"me",look:myLook,pos:{x:-0.4,y:0,z:3.5},
  faceX:0,faceY:1,face:1,phase:1.3,walkPhase:0,legSwing:0,armSwing:0,
  bob:0,tilt:0,spin:0,sx:1,sy:1,turnT:0,moving:false,grabbed:false,
  grabSpeed:0,waveT:0,fightT:0,atkKind:null,atkElapsed:0,atkDur:1,
  atkDirX:1,atkDirY:0,atkHitDone:false,thrownBy:null,thrownDirX:1,
  flyingThrow:false,expr:"normal",blinkT:2.2,talkT:0,falling:false,
  vy:0,poopT:0,fx:[]};
let previewView="front", previewExprT=0, stylePreviewRAF=0, previewLast=0;
let styleSavedView=null;
const PREVIEW_VIEWS={
  front:{faceX:0,faceY:1,label:"正面"},
  side:{faceX:1,faceY:0,label:"側面"},
  back:{faceX:0,faceY:-1,label:"背面"},
  sideL:{faceX:-1,faceY:0,label:"側面"},
};
const PREVIEW_ORDER=["front","side","back","sideL"];
function setPreviewView(v,instant){
  previewView=v;
  const d=PREVIEW_VIEWS[v];
  previewChar.faceX=d.faceX; previewChar.faceY=d.faceY;
  previewChar.face=d.faceX<0?-1:1;
  if(!instant&&!reducedMotion) previewChar.turnT=.09;
  $$(".preview-view-btn").forEach(b=>{
    const on=b.dataset.view===v||(v==="sideL"&&b.dataset.view==="side");
    b.classList.toggle("sel",on);
    b.setAttribute("aria-pressed",on?"true":"false");
  });
  const lbl=$("#previewViewLabel"); if(lbl) lbl.textContent=d.label;
}
function updatePreviewSummary(){
  const nm=$("#previewName"); if(nm) nm.textContent=me.name||"我";
}
function previewHappy(){ previewChar.expr="happy"; previewExprT=.9; }
function drawStylePreview(now){
  const cv=$("#stylePreview"); if(!cv) return;
  const dpr=Math.min(devicePixelRatio||1,2);
  const w=cv.clientWidth||222, h=cv.clientHeight||348;
  if(cv.width!==Math.round(w*dpr)||cv.height!==Math.round(h*dpr)){
    cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr);
  }
  const pctx=cv.getContext("2d");
  pctx.setTransform(dpr,0,0,dpr,0,0);
  pctx.clearRect(0,0,w,h);
  /* soft floor shadow under the feet */
  pctx.beginPath();
  pctx.ellipse(w/2,h-30,w*.34,15,0,0,Math.PI*2);
  pctx.fillStyle="rgba(64,38,14,.26)"; pctx.fill();
  previewChar.look=myLook;
  previewChar.bob=reducedMotion?0:Math.sin(now/480)*.014;
  const u=Math.min(w*.58,(h-54)/2.32); /* character unit, px */
  const savedCtx=ctx, savedS=S, savedOx=ox, savedOy=oy,
        savedTilt=viewTilt;
  ctx=pctx; S=u/CHAR_SCALE; viewTilt=1; /* 造型預覽固定預設視角 */
  const feetY=h-28;
  ox=w/2-(previewChar.pos.x-previewChar.pos.z)*0.866*S;
  oy=feetY-(previewChar.pos.x+previewChar.pos.z)*0.5*S;
  try{ drawChar(previewChar); }
  finally{ ctx=savedCtx; S=savedS; ox=savedOx; oy=savedOy;
    viewTilt=savedTilt; }
}
function stylePreviewLoop(){
  if(!$("#styleOverlay").classList.contains("show")){ stylePreviewRAF=0; return; }
  const now=performance.now();
  const dt=previewLast?Math.min(.05,(now-previewLast)/1000):0;
  previewLast=now;
  previewChar.blinkT-=dt;
  if(previewChar.blinkT<-.13) previewChar.blinkT=rand(1.8,4.2);
  if(previewChar.turnT>0) previewChar.turnT=Math.max(0,previewChar.turnT-dt);
  if(previewExprT>0){ previewExprT-=dt;
    if(previewExprT<=0) previewChar.expr="normal"; }
  drawStylePreview(now);
  stylePreviewRAF=appWin().requestAnimationFrame(stylePreviewLoop);
}
function openStylePanel(){
  buildStylePanel();
  updatePreviewSummary();
  setPreviewView("front",true);
  previewChar.expr="normal"; previewExprT=0;
  const ov=$("#styleOverlay");
  ov.classList.add("show");
  refreshIcons();
  if(!stylePreviewRAF){ previewLast=0;
    stylePreviewRAF=appWin().requestAnimationFrame(stylePreviewLoop); }
  /* face the viewer, then pan the hall so my character stands in the
     uncovered area left of the panel — never behind it. The previous
     view is restored on close. (Phones: the preview is pinned on
     top of the panel instead, so no pan is needed.) */
  setFacing(me,0,1);
  if(appWin().innerWidth>820&&sceneOK){
    if(!styleSavedView) styleSavedView={zoom:zoom,panX:pan.x,panY:pan.y,manual:viewManual};
    viewManual=true; /* 面板開著時的平移不被 resize 拉回，關閉時還原 */
    appWin().requestAnimationFrame(()=>{
      if(!ov.classList.contains("show")) return;
      const card=ov.querySelector(".style-card"); if(!card) return;
      const r=card.getBoundingClientRect();
      const visibleW=Math.max(180,r.left-16);
      const targetX=visibleW/2;
      const targetFeetY=Math.min(appWin().innerHeight-140,
        Math.max(300,appWin().innerHeight*.74));
      const cur=P(me.pos.x,me.pos.y,me.pos.z);
      const cp=clampPanValues(pan.x+(targetX-cur[0]),
        pan.y+(targetFeetY-cur[1]),0);
      animateView(zoom,cp.x,cp.y,520);
    });
  }
  SFX.pop();
}
function closeStylePanel(){
  const ov=$("#styleOverlay");
  if(!ov.classList.contains("show")) return;
  ov.classList.remove("show");
  appWin().cancelAnimationFrame(stylePreviewRAF); stylePreviewRAF=0;
  if(styleSavedView){
    const v=styleSavedView; styleSavedView=null;
    viewManual=!!v.manual; /* 原本是預設 fit 就回到自動 fit */
    animateView(v.zoom,v.panX,v.panY,460);
  }
}
$$(".preview-view-btn").forEach(b=>b.onclick=()=>{
  setPreviewView(b.dataset.view); SFX.pop();
});
/* drag the preview person sideways to turn front/side/back */
(function(){
  const cv=$("#stylePreview"); if(!cv) return;
  let drag=null;
  cv.addEventListener("pointerdown",e=>{
    drag={x:e.clientX,acc:0};
    try{ cv.setPointerCapture(e.pointerId); }catch(_){}
  });
  cv.addEventListener("pointermove",e=>{
    if(!drag) return;
    drag.acc+=e.clientX-drag.x; drag.x=e.clientX;
    while(Math.abs(drag.acc)>=42){
      const step=drag.acc>0?1:-1;
      drag.acc-=step*42;
      const i=PREVIEW_ORDER.indexOf(previewView);
      setPreviewView(PREVIEW_ORDER[(i+step+PREVIEW_ORDER.length)
        %PREVIEW_ORDER.length]);
    }
  });
  const end=()=>{ drag=null; };
  cv.addEventListener("pointerup",end);
  cv.addEventListener("pointercancel",end);
})();
function buildStylePanel(){
  updatePreviewSummary();
  /* 分類清楚、整欄可捲動：頭髮／臉部／上衣／下身／鞋子／配件 */
  const sections=[
    {title:"頭髮",groups:[
      {key:"hair",title:"髮型",type:"name",items:HAIR_STYLES},
      {key:"hairColor",title:"髮色",type:"color",items:HAIR_COLORS},
    ]},
    {title:"臉部",groups:[
      {key:"skin",title:"膚色",type:"color",items:SKINS},
      {key:"eyeColor",title:"眼睛顏色",type:"color",items:EYE_COLORS},
      {key:"blush",title:"腮紅",type:"name",items:["關閉","開啟"]},
    ]},
    {title:"上衣",groups:[
      {key:"top",title:"上衣款式",type:"name",items:TOP_STYLES},
      {key:"outfit",title:"上衣顏色",type:"color",items:OUTFITS},
    ]},
    {title:"下身",groups:[
      {key:"bottom",title:"下身款式",type:"name",items:BOTTOM_STYLES},
      {key:"bottomColor",title:"下身顏色",type:"color",items:BOTTOM_COLORS},
    ]},
    {title:"鞋子",groups:[
      {key:"shoe",title:"鞋子款式",type:"name",items:SHOE_STYLES},
      {key:"shoeColor",title:"鞋子顏色",type:"color",items:SHOE_COLORS},
    ]},
    {title:"配件",groups:[
      {key:"acc",title:"配件",type:"name",items:ACCESSORIES},
    ]},
  ];
  const NUM_KEYS=["hair","blush","top","bottom","shoe","acc"];
  $("#styleOpts").innerHTML=sections.map(sec=>
    '<div class="opt-section"><h3>'+sec.title+"</h3>"+
    sec.groups.map(g=>
    '<div class="opt-group"><h3>'+g.title+'</h3><div class="opts">'+
    g.items.map((it,i)=>{
      const val=g.type==="color"?it:i;
      const sel=String(myLook[g.key])===String(val)?" sel":"";
      return g.type==="color"
        ? '<button class="swatch'+sel+'" data-k="'+g.key+'" data-v="'+val+'" style="background:'+it+'" aria-label="'+g.title+" "+it+'" aria-pressed="'+(sel?"true":"false")+'"></button>'
        : '<button class="opt'+sel+'" data-k="'+g.key+'" data-v="'+val+'" aria-pressed="'+(sel?"true":"false")+'">'+it+"</button>";
    }).join("")+"</div></div>").join("")+"</div>").join("");
  $$("#styleOpts [data-k]").forEach(b=>b.onclick=()=>{
    const k=b.dataset.k;
    myLook[k]=NUM_KEYS.includes(k)?parseInt(b.dataset.v,10):b.dataset.v;
    /* 棒球帽髮型與漁夫帽配件不要疊在一起 */
    if(k==="acc"&&myLook.acc===6&&myLook.hair===4) myLook.hair=0;
    if(k==="hair"&&myLook.hair===4&&myLook.acc===6) myLook.acc=0;
    me.look=myLook;
    rebuildLook(me); buildStylePanel(); renderOnline(); SFX.pop();
    syncMemberProfile(); /* 身分證登入者：造型存回身分證 */
    if(ONLINE&&Net) Net.trackPresence();
    setExpression(me,"happy",900); floatEmoji(me,"✨");
    previewHappy(); /* preview redraws every frame from myLook */
  });
}
$("#styleBtn").onclick=()=>openStylePanel();
$("#randomLook").onclick=()=>{
  myLook={hair:Math.floor(rand(0,HAIR_STYLES.length)),hairColor:pick(HAIR_COLORS),
    skin:pick(SKINS),eyeColor:pick(EYE_COLORS),blush:Math.random()<.8?1:0,
    top:Math.floor(rand(0,TOP_STYLES.length)),outfit:pick(OUTFITS),
    bottom:Math.floor(rand(0,BOTTOM_STYLES.length)),
    bottomColor:pick(BOTTOM_COLORS),
    shoe:Math.floor(rand(0,SHOE_STYLES.length)),shoeColor:pick(SHOE_COLORS),
    acc:Math.floor(rand(0,ACCESSORIES.length))};
  if(myLook.hair===4&&myLook.acc===6) myLook.acc=0;
  me.look=myLook;
  rebuildLook(me); buildStylePanel(); renderOnline(); SFX.boing(); confettiBurst(30);
  syncMemberProfile();
  if(ONLINE&&Net) Net.trackPresence();
  previewHappy();
};
$$("[data-close]").forEach(b=>b.onclick=()=>{
  if(b.dataset.close==="styleOverlay") closeStylePanel();
  else if(b.dataset.close==="backpackOverlay") closeBackpack();
  else $("#"+b.dataset.close).classList.remove("show");
  SFX.pop();
});
$$(".overlay").forEach(o=>o.addEventListener("pointerdown",e=>{
  if(e.target!==o||o.id==="entryOverlay") return;
  if(o.id==="styleOverlay") closeStylePanel();
  else o.classList.remove("show");
}));

/* leave */
$("#leaveBtn").onclick=()=>{ $("#leaveOverlay").classList.add("show"); SFX.pop(); };
function leaveToEntry(clear){
  resetPersonalRoom(); /* 登出／被踢：先回大廳狀態再離開 */
  if(typeof clearRoomScene==="function") clearRoomScene();
  $("#profileOverlay").classList.remove("show");
  $("#leaveOverlay").classList.remove("show");
  closeBackpack();
  cancelFollow(false);
  if(victimThrow){ victimThrow=null; me.grabbed=false; me.thrownBy=null; }
  me.grabbedByRemote=null; me.grabPos=null;
  if(ONLINE&&Net) Net.disconnect();
  if(clear){ ["nick","look","status","msgs","sound"].forEach(k=>store.del(k));
    messages=[]; msgsEl.innerHTML=""; myName=""; }
  entered=false;
  clearUnread();
  hideNotifyHelp(); clearNotifyUnread(); /* 離開大廳清標題未讀，鈴鐺偏好保留 */
  provisionalHall=false; provisionalDirty=false;
  savedLoginGen++; /* 背景驗證還在跑也取消，不要登出後又進大廳 */
  autoLoginPending=false;
  /* 身分證登入狀態清除，4 個數字不留在記憶體；登出／被踢／
     通行證失效都把兩種存下的登入（記住我＋同分頁）清掉，
     下次開啟要重新打身分證 */
  myIdentity={kind:"none",letter:null,pin:null,uid:null,loginAt:0,auth:false};
  clearSavedLogin();
  clearAuthSession(); /* 通行證一併註銷 */
  me.uid=null;
  myName=""; me.name="我";
  myLook={...DEFAULT_LOOK}; me.look=myLook; rebuildLook(me);
  myStatus="online"; me.status=myStatus; refreshStatusBtn();
  backpackPage=0; setBackpackData(0,[]); /* 背包不留給下一個人看 */
  resetRedeemUI(); /* 還沒兌換的序號也不留給下一個人 */
  renderOnline(); refreshLabels();
  $("#entryOverlay").classList.add("show");
  endHallBoot(); /* 背景驗證期間登出也要露出登入口 */
  refreshEntry();
}
function leave(clear){
  $("#leaveOverlay").classList.remove("show");
  SFX.pop();
  leaveToEntry(clear);
}
/* 同一張身分證在別處登入：這邊被踢下線，回到入口並提示 */
function kickedOut(){
  if(!entered||myIdentity.kind!=="member") return;
  leaveToEntry(false); /* 同時清掉存下的登入，不會自動登入回去搶 */
  entryNote("你的身分證已在另一個地方登入，這邊先下線了，請重新登入。");
  SFX.err();
}
/* 通行證過期／失效：回入口提示重新登入 */
function sessionExpired(){
  if(!entered||myIdentity.kind!=="member") return;
  leaveToEntry(false);
  entryNote("通行證已過期或失效，請重新登入。");
  SFX.err();
}
$("#logoutBtn").onclick=()=>leave(false);

/* ---- 個人資料：自己的身分證卡，整組英數直接顯示 ---- */
const PROF_NICK_HINT="點名字旁的鉛筆可以修改暱稱";
const PROF_NICK_EDIT_HINT="Enter 或按「儲存」確認，Esc 取消；儲存後大廳立刻顯示新暱稱，並存回身分證（資料庫）";
function updateProfNickSave(){
  const inp=$("#profNickInput"), btn=$("#profNickSave");
  if(!inp||!btn) return;
  const name=inp.value.trim().slice(0,12);
  btn.disabled=!name||name===me.name;
}
function renderProfile(){
  const letter=myIdentity.letter||"?", pin=validPin(myIdentity.pin);
  /* 預設整組英數直接顯示；數字還沒從雲端取回（或雲端
     還沒存過）時先遮罩，取回後自動刷新成整組 */
  $("#profNo").textContent=letter+(pin||"••••");
  $("#profBadge").textContent=letter;
  $("#profNick").textContent=me.name;
  const nickInp=$("#profNickInput");
  if(nickInp&&nickInp.dataset.dirty!=="1") nickInp.value=me.name||"";
  updateProfNickSave();
}
$("#profileBtn").onclick=()=>{
  if(!inHall()||myIdentity.kind!=="member") return;
  const nickInp=$("#profNickInput");
  if(nickInp) delete nickInp.dataset.dirty; /* 未儲存的修改不保留 */
  $("#profNickEditor").hidden=true; $("#profNickBtn").hidden=false;
  $("#profNickHint").textContent=PROF_NICK_HINT;
  resetRedeemUI(); /* 序號輸入與結果不留到下次打開 */
  renderProfile();
  $("#profileOverlay").classList.add("show"); SFX.pop();
  fetchMyPinFromCloud(); /* 數字還沒取回就向雲端拿（本人限定） */
};
/* ---- 背包：金幣 + 物品格（每頁 15 格、共 2 頁）----
   金幣與物品存在後端專用欄位 members.coins / members.items
   （assets/coins-security.sql），登入／get_my_member 時
   跟著會員資料回來，換裝置登入還在。前端沒有任何直接
   寫入路徑：avatar 只帶造型（後端 update_my_member 也會
   剝除 coins/items 兩鍵），改本機 myCoins/myItems 或
   偽造同步請求都改不了後端餘額。增加金幣／發物品只有
   後端 service_role（管理員 SQL／之後商城的後端交易）
   能做；前端只能經 spend_coins / consume_item RPC
   扣款／消耗，後端驗證餘額與數量後原子更新並回傳新值。
   物品結構：{id, name, icon, qty}，一格一筆、最多 30 格。 */
let backpackPage=0;
function cleanItems(arr){
  if(!Array.isArray(arr)) return [];
  return arr.slice(0,BACKPACK_PAGES*BACKPACK_PER_PAGE)
    .filter(it=>it&&typeof it==="object"&&(it.id||it.name))
    .map(it=>({id:String(it.id||"").slice(0,40),
      name:String(it.name||"物品").slice(0,12),
      icon:String(it.icon||"🎁").slice(0,4),
      qty:Math.max(1,Math.min(9999,parseInt(it.qty,10)||1))}));
}
function avatarPayload(){
  /* 只帶造型：金幣／物品不經 avatar 同步（後端權威欄位） */
  return Object.assign({},myLook);
}
function setBackpackData(coins,items){
  myCoins=Math.max(0,Math.min(999999999,parseInt(coins,10)||0));
  myItems=cleanItems(items);
  renderBackpack();
}
function syncBackpackTabs(){
  $$("#backpackTabs .bp-tab").forEach((b,i)=>{
    const on=i===backpackPage;
    b.classList.toggle("sel",on);
    b.setAttribute("aria-selected",on?"true":"false");
  });
  $$("#backpackTrack .bp-page").forEach((pg,i)=>{
    pg.setAttribute("aria-hidden",i===backpackPage?"false":"true");
  });
}
/* 換頁：滑軌動畫滑到該頁、頁籤同步；兩頁內容都已在軌道上，
   不必重繪。renderBackpack 只在資料變動時重建並直接定位。 */
function goBackpackPage(p){
  const next=Math.max(0,Math.min(BACKPACK_PAGES-1,p));
  const changed=next!==backpackPage;
  backpackPage=next;
  syncBackpackTabs();
  const track=$("#backpackTrack");
  if(track){
    track.classList.add("anim");
    track.style.transform="translateX("+(-backpackPage*100)+"%)";
  }
  return changed;
}
function renderBackpack(){
  if(backpackPage<0||backpackPage>=BACKPACK_PAGES) backpackPage=0;
  const bal=$("#coinBalance"); if(!bal) return;
  bal.textContent=myCoins.toLocaleString("zh-TW");
  const used=$("#backpackUsed");
  if(used) used.textContent="已用 "+myItems.length+" / "
    +(BACKPACK_PAGES*BACKPACK_PER_PAGE)+" 格";
  syncBackpackTabs();
  const track=$("#backpackTrack"); if(!track) return;
  let html="";
  for(let pg=0;pg<BACKPACK_PAGES;pg++){
    html+='<div class="bp-page"><div class="bp-grid">';
    for(let i=0;i<BACKPACK_PER_PAGE;i++){
      const it=myItems[pg*BACKPACK_PER_PAGE+i];
      html+=it
        ?'<div class="bp-slot has" title="'+esc(it.name)+'">'
          +'<span class="bp-ico" aria-hidden="true">'+esc(it.icon)+'</span>'
          +'<span class="bp-name">'+esc(it.name)+'</span>'
          +(it.qty>1?'<span class="bp-qty">×'+it.qty+'</span>':"")
          +'</div>'
        :'<div class="bp-slot empty" aria-label="空格"></div>';
    }
    html+="</div></div>";
  }
  track.classList.remove("anim");
  track.innerHTML=html;
  track.style.transform="translateX("+(-backpackPage*100)+"%)";
  syncBackpackTabs();
}
/* 錢包操作（之後商城用）：一律走後端 RPC 驗證，
   前端不能加金幣／加物品。回傳後端結果 {ok,coins,items}
   或 {ok:false,error}；成功時以回傳值更新顯示。
   商城購買之後要做成後端單一交易（扣款＋發貨同一個
   RPC），不要在前端分兩步拼。 */
async function walletRpc(fn,args){
  if(myIdentity.kind!=="member"||!myIdentity.auth)
    return {ok:false,error:"not_approved"};
  try{
    const r=await rpc(fn,args,true);
    if(r&&r.ok) setBackpackData(r.coins,r.items);
    return r||{ok:false,error:"server_error"};
  }catch(e){
    return {ok:false,error:rpcNotEnabled(e)?"not_enabled":"offline"};
  }
}
function refreshWallet(){ return walletRpc("get_my_wallet",{}); }
function spendCoins(amount,reason){
  return walletRpc("spend_coins",
    {p_amount:parseInt(amount,10)||0,
     p_reason:String(reason||"").slice(0,60)});
}
function consumeItem(itemId,qty){
  return walletRpc("consume_item",
    {p_item_id:String(itemId||"").slice(0,40),
     p_qty:parseInt(qty,10)||0});
}
/* ---- 兌換序號（個人資料卡）----
   序號由管理員在後端產生（assets/redeem-codes.sql 的
   create_redeem_code），可自訂任意文字（含中文）或
   系統隨機產生，綁金幣＋物品；分「一次性」（全站
   只能領一次）與「每人一次」（每張身分證各領一次）
   兩種，管理員產生時選。這裡只把輸入原樣送給
   redeem_code RPC，後端正規化（不分大小寫、忽略
   空白與連字號）後以通行證認人、鎖列驗證、入帳，
   回傳新餘額與這次拿到的東西；後端另有失敗次數
   上限防猜。 */
let redeemPending=false;
function setRedeemStatus(msg,kind){
  const el=$("#redeemStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className="redeem-status"+(msg?" show "+(kind||"info"):"");
}
function resetRedeemUI(){
  if(redeemPending) return;
  const inp=$("#redeemInput");
  if(inp){ inp.value=""; inp.disabled=false; }
  const btn=$("#redeemBtn"), lbl=$("#redeemBtnLabel");
  if(btn) btn.disabled=false;
  if(lbl) lbl.textContent="兌換";
  setRedeemStatus("");
}
(function(){
  const form=$("#redeemForm"), inp=$("#redeemInput");
  if(!form||!inp) return;
  inp.addEventListener("input",()=>{
    const st=$("#redeemStatus");
    if(st&&st.classList.contains("err")) setRedeemStatus("");
  });
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    if(redeemPending) return;
    /* 原樣送出，大小寫與空白由後端正規化；這裡只擋全空白 */
    const code=inp.value;
    if(!code.replace(/\s+/g,"")){
      setRedeemStatus("請先輸入序號。","err");
      SFX.err(); inp.focus();
      return;
    }
    redeemPending=true;
    const btn=$("#redeemBtn"), lbl=$("#redeemBtnLabel");
    inp.disabled=true; if(btn) btn.disabled=true;
    if(lbl) lbl.textContent="兌換中…";
    setRedeemStatus("兌換中…","info");
    const letter=myIdentity.letter;
    const r=await walletRpc("redeem_code",{p_code:code});
    redeemPending=false;
    inp.disabled=false; if(btn) btn.disabled=false;
    if(lbl) lbl.textContent="兌換";
    /* 兌換期間已登出／換人：結果不要套到下一個人身上 */
    if(myIdentity.kind!=="member"||myIdentity.letter!==letter){
      resetRedeemUI(); return;
    }
    if(r&&r.ok){
      updateSavedProfile(); /* 本機快照的金幣／物品跟著更新 */
      inp.value="";
      const parts=[];
      const gc=parseInt(r.granted_coins,10)||0;
      if(gc>0) parts.push("🪙 金幣 +"+gc.toLocaleString("zh-TW"));
      cleanItems(r.granted_items).forEach(it=>{
        parts.push(it.icon+" "+it.name+(it.qty>1?" ×"+it.qty:""));
      });
      setRedeemStatus("兌換成功！"+(parts.length?parts.join("、")+"，":"")
        +"已放進背包（目前金幣 "+myCoins.toLocaleString("zh-TW")+"）。","ok");
      SFX.wave(); confettiBurst(45);
      return;
    }
    const err=(r&&r.error)||"server_error";
    const msgs={
      invalid_code:"這組序號不正確，請對照管理員給的序號再試一次。",
      already_used:"這組序號已經兌換過了，不能再用第二次。",
      expired:"這組序號已經過期了，請找管理員換一組新的。",
      backpack_full:"背包格子不夠，這組序號先保留著（還沒用掉）；"
        +"清出空格後再兌換一次。",
      overflow:"金幣已達上限，這組序號先保留著（還沒用掉），"
        +"請找管理員處理。",
      rate_limited:"兌換失敗太多次，先休息一下，約 "
        +(parseInt(r&&r.retry_minutes,10)||60)+" 分鐘後再試。",
      not_approved:"登入狀態已失效，請重新登入後再兌換。",
      not_enabled:"兌換功能尚未啟用，請聯絡管理員處理。",
    };
    setRedeemStatus(msgs[err]
      ||"連不上伺服器，請稍後再試；若序號顯示已兌換，獎勵已在背包裡。",
      "err");
    SFX.err();
    if(err==="invalid_code"){ inp.focus(); inp.select(); }
  });
})();
function closeBackpack(){
  const p=$("#backpackOverlay");
  p.classList.remove("show");
  $("#backpackBtn").setAttribute("aria-expanded","false");
  /* fully remove from layout/tab order once the slide-out ends */
  setTimeout(()=>{ if(!p.classList.contains("show")) p.hidden=true; },450);
}
$("#backpackBtn").onclick=()=>{
  if(!inHall()) return;
  const p=$("#backpackOverlay"), open=!p.classList.contains("show");
  if(open){ renderBackpack(); p.hidden=false; void p.offsetWidth; p.classList.add("show"); }
  else closeBackpack();
  $("#backpackBtn").setAttribute("aria-expanded",String(open));
  SFX.pop();
};
$$("#backpackTabs .bp-tab").forEach(b=>b.onclick=()=>{
  goBackpackPage(parseInt(b.dataset.page,10)||0);
  SFX.pop();
});
/* 左右滑動換頁：滑鼠拖曳＋觸控滑動共用 Pointer Events。
   橫向鎖定後軌道跟手移動，邊界加阻力；放開時距離夠（或
   快速輕掃）就換頁，否則彈回原頁。縱向手勢不攔截，
   面板照常上下捲動（touch-action:pan-y）。 */
(function(){
  const vp=$("#backpackViewport"), track=$("#backpackTrack");
  if(!vp||!track) return;
  let drag=null;
  vp.addEventListener("pointerdown",e=>{
    if(drag||(e.button!==undefined&&e.button>0)) return;
    drag={id:e.pointerId,x0:e.clientX,y0:e.clientY,dx:0,
      t0:performance.now(),lock:null};
    try{ vp.setPointerCapture(e.pointerId); }catch(_){}
  });
  vp.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id) return;
    const dx=e.clientX-drag.x0, dy=e.clientY-drag.y0;
    if(!drag.lock){
      if(Math.hypot(dx,dy)<8) return;
      drag.lock=Math.abs(dx)>Math.abs(dy)?"x":"y";
      if(drag.lock==="x"){
        track.classList.remove("anim");
        vp.classList.add("dragging");
      }
    }
    if(drag.lock!=="x") return;
    e.preventDefault();
    drag.dx=dx;
    /* 第一頁往右、最後一頁往左：阻力感 */
    const edge=(backpackPage===0&&dx>0)
      ||(backpackPage===BACKPACK_PAGES-1&&dx<0);
    const shown=edge?dx*0.35:dx;
    track.style.transform="translateX(calc("
      +(-backpackPage*100)+"% + "+shown+"px))";
  });
  function endDrag(e,cancelled){
    if(!drag||e.pointerId!==drag.id) return;
    const d=drag; drag=null;
    vp.classList.remove("dragging");
    if(d.lock!=="x") return;
    let target=backpackPage;
    if(!cancelled){
      const dt=Math.max(1,performance.now()-d.t0);
      const far=Math.abs(d.dx)>=Math.min(72,vp.clientWidth*0.2);
      const flick=Math.abs(d.dx)>=24&&Math.abs(d.dx)/dt>0.45;
      if(far||flick) target=backpackPage+(d.dx<0?1:-1);
    }
    if(goBackpackPage(target)) SFX.pop();
  }
  vp.addEventListener("pointerup",e=>endDrag(e,false));
  vp.addEventListener("pointercancel",e=>endDrag(e,true));
  vp.addEventListener("dragstart",e=>e.preventDefault());
})();
renderBackpack();

/* ================= excel boss key ================= */
function buildExcel(){
  const rows=[["部門","一月","二月","三月","四月","五月","六月","合計"],
    ["營運部","128,400","131,200","129,800","135,600","138,100","140,300","803,400"],
    ["行銷部","86,500","92,300","88,900","95,400","97,200","99,800","560,100"],
    ["研發部","210,000","215,500","208,300","220,100","225,600","230,400","1,309,900"],
    ["人事部","54,200","53,800","55,100","54,600","56,300","55,900","329,900"],
    ["財務部","47,600","48,100","47,900","49,200","48,800","50,100","291,700"],
    ["客服部","63,300","65,700","62,400","66,800","68,100","67,500","393,800"],
    ["總務部","38,900","39,400","38,200","40,100","41,300","40,600","238,500"],
    ["小計","628,900","646,000","630,600","661,800","675,400","684,600","3,927,300"],
    ["預算上限","650,000","650,000","650,000","680,000","680,000","700,000","4,010,000"],
    ["剩餘額度","21,100","4,000","19,400","18,200","4,600","15,400","82,700"],
    ["執行率","96.8%","99.4%","97.0%","97.3%","99.3%","97.8%","97.9%"]];
  let html="<table><tr><th></th>"+"ABCDEFGH".split("").map(c=>"<th>"+c+"</th>").join("")+"</tr>";
  rows.forEach((r,i)=>{
    html+="<tr><th>"+(i+1)+"</th>"+r.map((v,j)=>
      '<td class="'+(j===0?"lbl":"")+(i===0?" head":"")+(i===2&&j===1?" sel":"")+'">'+v+"</td>").join("")+"</tr>";
  });
  for(let i=rows.length;i<26;i++)
    html+="<tr><th>"+(i+1)+"</th>"+"<td></td>".repeat(8)+"</tr>";
  $("#xlGrid").innerHTML=html+"</table>";
}
let excelReturnFocus=null;
function toggleExcel(on){
  const x=$("#excel");
  x.classList.toggle("show",on);
  x.setAttribute("aria-hidden",on?"false":"true");
  syncTabTitle(); /* 偽裝畫面開著時分頁標題／圖示也一起偽裝 */
  if(on){
    /* 記住進偽裝前的焦點（打字中／場景），Esc 返回時還原 */
    const a=appDoc().activeElement;
    excelReturnFocus=(a&&(/INPUT|TEXTAREA|SELECT/.test(a.tagName)
      ||a.isContentEditable||a.id==="scene"))?a:null;
    if(window.confetti&&confetti.reset) confetti.reset(); $("#xlExit").focus();
  }else if(excelReturnFocus&&excelReturnFocus.isConnected){
    excelReturnFocus.focus(); excelReturnFocus=null;
  }
}
$("#bossBtn").onclick=()=>toggleExcel(true);
$("#xlExit").onclick=()=>toggleExcel(false);

