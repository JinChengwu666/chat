/* 聊聊基地 — app-float.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= 浮動（子母畫面，獨佔 PiP） =================
   像 YouTube 子母畫面：把整個大廳節點（#app＋造型/離開/
   個人資料面板＋人物選單＋Excel 偽裝）搬進 Document
   Picture-in-Picture 永遠置頂小視窗，桌面 Chrome/Edge
   支援；切分頁、切程式都還在。搬移的是同一批節點、
   同一份 JS 狀態與同一條 Supabase 連線，所以不重登、
   不斷線、不重複連線，也不會觸發同身分證重複登入踢人。
   原分頁留 Google 新分頁偽裝；回原頁靠關閉小視窗
   （打叉／標題列的回分頁鈕）或點新分頁搜尋框下的「返回」按鈕。不支援子母畫面
   的瀏覽器改用一般小彈出視窗備援（同樣搬移節點），
   只是不會永遠置頂；連彈出視窗都被擋時才顯示說明。
   浮動 460×640：場景＋聊天完整顯示，可自由拉大小
   （拉到寬或高 <320 會彈回 460×640）。

   尺寸避免方法（真實 Chrome 實測 resizeTo 對子母畫面
   會被忽略，不能只靠開窗後校正）：requestWindow 加
   preferInitialWindowPlacement:true（Chrome 130+ 官方
   參數），叫瀏覽器不要還原上次記住的位置與大小，
   每次都用要求的 460×640 開；代價是位置也不記住。
   輔助校正仍保留：開窗後由小視窗自己呼叫 resizeTo
   （__hallSelfResize），rAF／100／300／600／1200ms
   重試、1800ms 落點檢查，達標就停、最多 6 次；
   resizeTo 是 outer 尺寸，與 inner 差用實測校正
   （offset 學習）。兜底：仍被鎖在矮尺寸時 CSS 切
   緊湊聊天版並提示拖曳邊緣拉大，強制器停止拉扯。
   開窗／搬移失敗就把大廳完整搬回原頁並關掉空白
   小視窗，絕不留空白。 */
const FLOAT_W=460, FLOAT_H=640;
let floatMoved=[], floatChatWasOpen=false, floatOpening=false,
    floatPosTimer=0, floatPosWin=null;

/* ---------- 尺寸強制器（浮動專用） ----------
   force(win)：開啟當下強制到 460×640 inner 尺寸。
     立即檢查＋rAF＋100/300/600/1200ms 重試，達標即停，
     最多 resizeTo 6 次，1800ms 落點檢查判定是否鎖死。
   onResize(win)：常駐守衛，回應 resize 事件。寬或高
     <320 就彈回 460×640，320 以上自由拉。彈回後排一次
     60ms 落點補檢查（offset 未學準時修正標題列差），
     連續彈回有上限（60 次），達標或靜置 5 秒重置，
     瀏覽器拒絕調整時不會無限拉扯。
   offset 校正：resizeTo 給的是 outer 尺寸，目標是
     inner 尺寸，兩者差（標題列等）先用 outer-inner
     實測估計，之後每次 resizeTo 的實際結果再回頭
     修正 offset（pending 記錄送出的尺寸，inner 真的
     變了才學習），最多兩次就收斂到正確 inner 尺寸。
   cancel()：清掉全部計時器／rAF 與狀態，回原頁呼叫。 */
function createSizeEnforcer(mode,targetW,targetH){
  const FORCE_DELAYS=[100,300,600,1200,1800]; /* 最後一次是落點檢查：重試用完仍不符就判定鎖死 */
  const FORCE_MAX=6, GUARD_MAX=60;
  const st={win:null,timers:[],raf:0,forcing:false,tries:0,
    offsetW:null,offsetH:null,pendingW:0,pendingH:0,
    sentInnerW:0,sentInnerH:0,snapping:false,locked:false,
    guardCount:0,guardTimer:0,guardResetTimer:0};
  const valid=win=>!!win&&!win.closed&&win===st.win
    &&win===floatWin&&floatMode===mode;
  const matches=win=>Math.abs(win.innerWidth-targetW)<=2
    &&Math.abs(win.innerHeight-targetH)<=2;
  function learnOffset(win){
    /* 送出 resizeTo 後 inner 真的變了，才用結果修正
       offset；還沒生效（inner 未變）就保留 pending，
       等下一次檢查再學，不拿舊尺寸亂校正。寬高分開學。 */
    if(st.pendingW&&win.innerWidth!==st.sentInnerW){
      st.offsetW=clamp(st.pendingW-win.innerWidth,-20,160);
      st.pendingW=0;
    }
    if(st.pendingH&&win.innerHeight!==st.sentInnerH){
      st.offsetH=clamp(st.pendingH-win.innerHeight,-20,200);
      st.pendingH=0;
    }
  }
  function resizeOnce(win){
    if(st.offsetW==null)
      st.offsetW=clamp((win.outerWidth||win.innerWidth)-win.innerWidth,0,80);
    if(st.offsetH==null)
      st.offsetH=clamp((win.outerHeight||win.innerHeight)-win.innerHeight,0,120);
    const reqW=Math.max(200,Math.round(targetW+st.offsetW));
    const reqH=Math.max(80,Math.round(targetH+st.offsetH));
    st.pendingW=reqW; st.pendingH=reqH;
    st.sentInnerW=win.innerWidth; st.sentInnerH=win.innerHeight;
    st.snapping=true;
    /* 由小視窗自己呼叫 resizeTo（setup 時掛的
       __hallSelfResize，this＝小視窗）：opener 跨文件
       呼叫在真實 Chrome 曾被忽略；沒有 helper 時
       （一般彈出視窗剛開）退回直接呼叫，兩者都試。 */
    try{
      if(typeof win.__hallSelfResize==="function")
        win.__hallSelfResize(reqW,reqH);
      else win.resizeTo(reqW,reqH);
    }catch(e){ try{ win.resizeTo(reqW,reqH); }catch(_){} }
    st.snapping=false; /* 立即解除：下一個 resize 事件照樣處理 */
    try{ resizeScene(); }catch(e){}
  }
  function stopForce(){
    st.forcing=false;
    st.timers.forEach(clearTimeout); st.timers=[];
    if(st.raf&&st.win){
      try{ st.win.cancelAnimationFrame(st.raf); }catch(e){}
    }
    st.raf=0;
    if(st.win&&!st.win.closed) learnOffset(st.win);
    else st.pendingW=st.pendingH=0;
  }
  function attempt(win){
    if(!st.forcing) return;
    if(!valid(win)){ stopForce(); return; }
    learnOffset(win);
    if(matches(win)){ st.locked=false; stopForce(); return; }
    if(st.tries>=FORCE_MAX){
      /* 重試用完仍不符＝瀏覽器鎖死尺寸（resizeTo 被
         忽略）：標記 locked，常駐守衛不再拉扯；浮動
         被鎖矮時 CSS 已切緊湊聊天版，提示可手動拖
         曳邊緣拉大（使用者拖曳永遠有效）。 */
      st.locked=true; stopForce();
      if(win.innerHeight<320||win.innerWidth<300){
        try{ connToast("視窗大小被瀏覽器鎖住了：可拖曳小視窗邊緣拉大，聊天與輸入都能照常使用"); }catch(e){}
      }
      return;
    }
    st.tries++;
    resizeOnce(win);
    if(matches(win)){ st.locked=false; stopForce(); }
  }
  function force(win){
    if(!win||win.closed||win!==floatWin||floatMode!==mode) return;
    cancel(); /* 先清自己舊狀態（舊視窗／舊計時器）再開始 */
    st.win=win; st.forcing=true; st.tries=0;
    attempt(win); /* 立即：開窗當下就校正，不等第一幀 */
    if(!st.forcing) return; /* 已達標，不排任何計時器 */
    try{
      st.raf=win.requestAnimationFrame(()=>{ st.raf=0; attempt(win); });
    }catch(e){}
    FORCE_DELAYS.forEach(ms=>
      st.timers.push(setTimeout(()=>attempt(win),ms)));
  }
  const needsSnap=win=>(win.innerWidth<320||win.innerHeight<320);
    /* 被壓扁才彈回，夠大自由拉 */
  function guardSnap(win,chain){
    if(st.guardCount>=GUARD_MAX) return; /* 上限：不無限彈回 */
    st.guardCount++;
    if(st.guardResetTimer) clearTimeout(st.guardResetTimer);
    st.guardResetTimer=setTimeout(()=>{
      st.guardResetTimer=0; st.guardCount=0; },5000);
    resizeOnce(win);
    /* 落點補檢查（只排一個、拖曳中不斷延後）：offset
       還沒學準時第一次彈回可能差一個標題列高度，60ms
       後確認落點精確達標、學 offset，未達標再彈回，
       一條鏈最多補 3 次；總次數受 GUARD_MAX 上限，
       瀏覽器夾住尺寸時不會無限拉扯 */
    if(st.guardTimer) clearTimeout(st.guardTimer);
    st.guardTimer=setTimeout(()=>{
      st.guardTimer=0;
      if(st.forcing||!valid(win)) return;
      learnOffset(win);
      if(matches(win)){ st.guardCount=0; return; }
      if((chain||0)<3) guardSnap(win,(chain||0)+1);
    },60);
  }
  function onResize(win){
    if(st.snapping||st.forcing||!valid(win)) return;
    learnOffset(win);
    if(st.locked){
      /* 已確認瀏覽器鎖死：不拉扯；使用者手動拉到
         合格尺寸後自動解鎖、守衛恢復。 */
      if(!needsSnap(win)){ st.locked=false; st.guardCount=0; }
      return;
    }
    if(!needsSnap(win)){ st.guardCount=0; return; }
    guardSnap(win);
  }
  function cancel(){
    stopForce();
    if(st.guardTimer) clearTimeout(st.guardTimer);
    if(st.guardResetTimer) clearTimeout(st.guardResetTimer);
    st.guardTimer=0; st.guardResetTimer=0;
    st.guardCount=0; st.tries=0; st.locked=false;
    st.offsetW=st.offsetH=null; st.pendingW=st.pendingH=0;
    st.snapping=false; st.win=null;
  }
  return {force,onResize,cancel};
}
const floatSizeEnforcer=createSizeEnforcer("float",FLOAT_W,FLOAT_H);

const pipSupported=()=>!!(window.documentPictureInPicture
  &&typeof documentPictureInPicture.requestWindow==="function");
/* 浮動鈕標籤永遠是「浮動」：進了小視窗由 CSS 藏起
   （PiP 內沒有通知鈴鐺，回原頁靠關閉小視窗或原分頁的「返回」），搬回
   原頁再顯示。這裡只同步 on 狀態。 */
function setFloatBtnLabel(){
  const b=$("#floatBtn"); if(!b) return;
  b.classList.toggle("on",!!floatWin);
}
/* 原分頁佔位是 Google 新分頁偽裝（靜態版面、無文案要換）；
   這裡只同步標題／圖示成「新分頁」。呼叫時 floatWin 已設定，
   syncTabTitle 會優先套用新分頁偽裝。 */
function syncPipPlaceholder(){
  syncTabTitle();
}
function showFloatHelp(text,offerPopup){
  $("#floatHelpText").textContent=text;
  $("#floatPopupBtn").style.display=offerPopup?"":"none";
  $("#floatHelpOverlay").classList.add("show");
  SFX.pop();
}
function hideFloatHelp(){ $("#floatHelpOverlay").classList.remove("show"); }
/* 子母畫面標題列底色：小視窗文件同步暖白 theme-color 與
   color-scheme: light，讓瀏覽器有機會把標題列畫成淺色、
   與面板相符（最終仍由瀏覽器／系統決定，網頁不能強制）。 */
function syncFloatTheme(doc){
  try{
    doc.documentElement.style.colorScheme="light";
    [["theme-color",palMix(PALETTE.cream,PALETTE.snowWhite,0.55)],["color-scheme","light"]].forEach(([name,content])=>{
      let m=doc.head.querySelector('meta[name="'+name+'"]');
      if(!m){ m=doc.createElement("meta"); m.name=name; doc.head.appendChild(m); }
      m.content=content;
    });
  }catch(e){}
}
/* 狀態清理集中一處：回原頁／開啟失敗都走這裡。取消尺寸
   強制器（含全部計時器）、停位置廣播、清模式、收新分頁偽裝、
   還原浮動鈕狀態。不搬 DOM（呼叫端先搬回）。 */
function cleanupFloatState(){
  floatSizeEnforcer.cancel();
  if(floatPosTimer&&floatPosWin){
    try{ floatPosWin.clearInterval(floatPosTimer); }catch(e){}
  }
  floatPosTimer=0; floatPosWin=null;
  floatMoved=[];
  floatMode=null;
  floatWin=null; floatKind=null;
  for(const k in keysDown) delete keysDown[k];
  const ph=$("#pipPlaceholder"); if(ph) ph.classList.remove("show");
  syncTabTitle(); /* 大廳回原頁：標題／圖示離開「新分頁」偽裝 */
  try{ setFloatBtnLabel(); }catch(e){}
}
/* 大廳節點完整搬回原分頁（不論節點現在在哪個文件，
   都依 floatMoved 記錄放回原位置） */
function moveHallBack(){
  floatMoved.forEach(({node,parent,next})=>{
    if(next&&next.parentNode===parent) parent.insertBefore(node,next);
    else parent.appendChild(node);
  });
}
/* 開啟失敗的兜底：大廳完整回原頁、清狀態、場景
   復活，絕不留空白大廳或空白小視窗（視窗由呼叫端關）。 */
function ensureHallBack(savedChatWasOpen){
  try{ moveHallBack(); }catch(e){}
  cleanupFloatState();
  if(savedChatWasOpen!=null){
    try{
      const chatNowOpen=!$("#app").classList.contains("chat-collapsed");
      if(!inPersonalRoom()&&chatNowOpen!==savedChatWasOpen)
        setChatOpen(savedChatWasOpen);
    }catch(e){}
  }
  try{ reviveScene(true); }catch(e){}
  [70,300].forEach(ms=>setTimeout(()=>{
    if(!floatWin) resizeScene(true); },ms));
}
/* 空白小視窗看門狗：setup 後檢查大廳真的在小視窗文件裡。
   若競態把大廳搬回原頁、卻留著開著的空白小視窗，就把
   空白視窗關掉（大廳已在原頁），或完整搬回並關閉；
   使用者自己關閉小視窗／按原分頁「返回」回大廳時視窗已關，不受影響；
   開窗中（floatOpening）DOM 暫時在原頁，也不誤判。 */
function watchFloatWindow(win){
  [800,2600].forEach(delay=>{
    setTimeout(()=>{
      try{
        if(!win||win.closed||floatOpening) return;
        if(win.document.querySelector("#app")) return; /* 大廳在，正常 */
        if(floatWin===win) restoreFloat(true);
        else win.close(); /* 孤兒空白視窗，直接關掉 */
      }catch(e){}
    },delay);
  });
}
/* 把大廳 DOM 搬進小視窗文件＋掛監聽。只做搬移與共用
   監聽，尺寸／場景復活／提示由 activateFloatMode 負責。
   搬移驗證失敗就丟出，讓呼叫端兜底搬回。 */
function setupFloatWindow(win,kind){
  floatWin=win; floatKind=kind; floatMode="float";
  const doc=win.document;
  /* 小視窗自己呼叫 resizeTo 的入口（尺寸強制器用）：
     this 綁小視窗本身，避免 opener 跨文件呼叫被忽略 */
  try{ win.__hallSelfResize=function(w,h){ this.resizeTo(w,h); }; }catch(e){}
  doc.documentElement.lang="zh-Hant";
  doc.documentElement.className=document.documentElement.className;
  if(doc.documentElement.classList.contains("hall-boot"))
    win.setTimeout(()=>doc.documentElement.classList.remove("hall-boot"),20000);
  /* 複製樣式到小視窗文件（它一開始是空白文件） */
  document.querySelectorAll('style,link[rel="stylesheet"],meta[name="viewport"],meta[name="theme-color"],meta[name="color-scheme"]')
    .forEach(n=>{
      const c=n.cloneNode(true);
      if(c.tagName==="LINK") c.href=new URL(n.getAttribute("href"),location.href).href;
      doc.head.appendChild(c);
    });
  syncFloatTheme(doc);
  /* 小視窗另外載入 lucide，搬過去後新產生的圖示才畫得出來 */
  try{
    const sc=doc.createElement("script");
    sc.src=new URL("assets/lucide.min.js",location.href).href;
    sc.onload=()=>refreshIcons();
    doc.head.appendChild(sc);
  }catch(e){}
  /* 收起不適合小視窗的面板 */
  hidePops(); closeOnline(); setStatusOpen(false);
  setStickerOpen(false); setHelpOpen(false);
  closeBackpack(); closeStylePanel();
  ["profileOverlay","leaveOverlay"].forEach(id=>{
    const o=$("#"+id); if(o) o.classList.remove("show");
  });
  const app=$("#app");
  floatChatWasOpen=!app.classList.contains("chat-collapsed");
  app.classList.remove("mini");
  app.style.left=app.style.top=app.style.right=app.style.bottom="";
  /* 記住每個節點原本的位置，搬回時原樣放回 */
  floatMoved=["#app","#entryOverlay","#styleOverlay","#leaveOverlay",
    "#profileOverlay","#personPop","#excel"]
    .map(sel=>$(sel)).filter(Boolean)
    .map(node=>({node,parent:node.parentNode,next:node.nextSibling}));
  const msgsScroll=msgsEl?msgsEl.scrollTop:0;
  floatMoved.forEach(({node})=>doc.body.appendChild(node));
  if(msgsEl) msgsEl.scrollTop=msgsScroll; /* 搬移保留聊天捲動位置 */
  if(!doc.querySelector("#app")) throw new Error("float DOM move failed");
  /* document 層級處理器（鍵盤 Esc/方向鍵、點外面關選單）
     也掛到小視窗文件，行為與原頁一致 */
  docListeners.forEach(l=>doc.addEventListener(l.type,l.fn,l.opts));
  /* F5 / Ctrl+R 在小視窗裡也重新整理大廳（與原頁一致） */
  let reloading=false;
  doc.addEventListener("keydown",e=>{
    const key=(e.key||"").toLowerCase();
    const isF5=(e.key==="F5"||e.code==="F5")&&!e.altKey&&!e.metaKey;
    const isReload=(e.ctrlKey||e.metaKey)&&!e.altKey&&key==="r";
    if(!isF5&&!isReload) return;
    e.preventDefault(); e.stopPropagation();
    if(reloading||e.repeat) return;
    reloading=true;
    /* 重載前保留最後畫面＋聊天／草稿／捲動＋人物位置：
       畫布在小視窗文件，明確傳入截圖，新頁 cover 覆蓋
       到載入完成才淡出，不閃 */
    try{ if(typeof saveChatSnapshot==="function")
      saveChatSnapshot(); }catch(err){}
    try{ if(typeof saveRoomScene==="function")
      saveRoomScene(); }catch(err){}
    try{ if(window.__captureReloadSnapshot)
      window.__captureReloadSnapshot(
        doc.querySelector(".scene-px")); }catch(err){}
    try{ location.reload(!!(e.shiftKey||(isF5&&e.ctrlKey))); }
    catch(err){ location.reload(); }
  },true);
  win.addEventListener("resize",()=>{
    floatSizeEnforcer.onResize(win);
    resizeScene();
  });
  win.addEventListener("blur",()=>{ for(const k in keysDown) delete keysDown[k]; });
  /* 關閉小視窗（含標題列 X／回分頁鈕）→ pagehide 當下立刻
     把節點搬回原分頁（子母文件還活著時搬，標準作法）。
     以前延遲等 win.closed 才搬，文件已銷毀節點跟著
     失效：回原頁 UI 與名字標籤都在、場景全白。萬一
     pagehide 後視窗還開著（假訊號），大廳已回原頁，
     把空白小視窗關掉，不留空白。 */
  win.addEventListener("pagehide",()=>{
    if(win!==floatWin) return;
    restoreFloat(false);
    setTimeout(()=>{
      try{
        if(win.closed||win===floatWin) return;
        if(!win.document.querySelector("#app")) win.close();
      }catch(e){}
    },450);
  });
  /* 位置廣播改由小視窗計時器驅動：原分頁切走後計時器被
     節流，只靠它別人會看到我凍住（sendPos 本身有去重，
     與原計時器並行不會重複送） */
  floatPosWin=win;
  floatPosTimer=win.setInterval(()=>{
    if(ONLINE&&entered&&Net) Net.sendPos(false);
  },100);
  /* 原分頁佔位 */
  syncPipPlaceholder();
  $("#pipPlaceholder").classList.add("show");
  setFloatBtnLabel();
  watchFloatWindow(win); /* 空白小視窗看門狗，絕不留空白 */
  try{ win.focus(); }catch(e){}
}
/* 關閉小視窗／點新分頁的「返回」按鈕：節點完整搬回原分頁、
   清狀態、場景復活。 */
function restoreFloat(closeWindow){
  if(!floatWin) return;
  const win=floatWin;
  const msgsScroll=msgsEl?msgsEl.scrollTop:0;
  try{ moveHallBack(); }catch(e){}
  if(msgsEl) msgsEl.scrollTop=msgsScroll; /* 保留聊天捲動位置 */
  cleanupFloatState();
  /* 回原頁恢復進小視窗前的聊天開合狀態（小視窗中手動
     收合／預設展開都不影響原頁） */
  const chatNowOpen=!$("#app").classList.contains("chat-collapsed");
  /* 還在個人房就不動聊天開合（房內無聊天面板，
     回大廳時 exitPersonalRoom 處理） */
  if(!inPersonalRoom()&&chatNowOpen!==floatChatWasOpen)
    setChatOpen(floatChatWasOpen);
  /* 回原頁場景復活：依原頁尺寸同步重繪、重啟主迴圈、
     重新 fit 視角。版面還在沉澱時
     70/300ms 再強制 resize 重繪補上（期間若已重開小
     視窗就不插手）。 */
  reviveScene(true);
  [70,300].forEach(ms=>setTimeout(()=>{
    if(!floatWin) resizeScene(true); },ms));
  if(closeWindow&&!win.closed){ try{ win.close(); }catch(e){} }
  try{ window.focus(); }catch(e){}
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  SFX.pop();
}
/* 開窗：只開一次、絕不關掉重開。成功回傳視窗（DOM 已
   搬入），失敗回傳 null 並已兜底（大廳回原頁、空白視窗
   關掉、顯示說明）。後續由 enterFloatWindow activate。 */
function openPopupWindow(){
  const W=FLOAT_W, H=FLOAT_H;
  const left=Math.max(0,(window.screenX||0)+(window.outerWidth||W)-W-24);
  const top=Math.max(0,(window.screenY||0)+40);
  try{
    const win=window.open("","lobbyFloatWindow",
      "popup,width="+W+",height="+H
      +",left="+left+",top="+top);
    return (win&&!win.closed)?win:null;
  }catch(e){ return null; }
}
async function openSmallWindow(forcePopup){
  if(floatOpening||(floatWin&&!floatWin.closed)||!inHall()) return null;
  if(innerWidth<=820){
    showFloatHelp("浮動是桌面功能：請用電腦的 Chrome / Edge 開大廳，再按「浮動」，就會變成永遠置頂的小視窗。",
      false);
    return null;
  }
  floatOpening=true;
  const savedChatWasOpen=!$("#app").classList.contains("chat-collapsed");
  let win=null, kind=null;
  try{
    if(!forcePopup&&pipSupported()){
      kind="pip";
      /* preferInitialWindowPlacement:true 叫 Chrome 不要
         還原上次記住的位置與大小，每次用 460×640 開
         （舊版 Chrome 忽略此參數，activate 的強制校正
         與矮高度緊湊版面接手兜底）。 */
      win=await documentPictureInPicture.requestWindow({
        width:FLOAT_W,
        height:FLOAT_H,
        preferInitialWindowPlacement:true});
    }else{
      kind="popup";
      win=openPopupWindow();
      if(!win) throw new Error("popup blocked");
    }
    setupFloatWindow(win,kind);
    return win;
  }catch(e){
    /* 失敗兜底：大廳完整回原頁、空白小視窗關掉，不留空白 */
    try{
      if(win&&floatWin===win) restoreFloat(true);
      else{
        ensureHallBack(savedChatWasOpen);
        if(win&&!win.closed) win.close();
      }
    }catch(err){
      try{ ensureHallBack(savedChatWasOpen); }catch(_){}
    }
    showFloatHelp(kind==="pip"
      ?"子母畫面開啟失敗（可能被瀏覽器或內嵌環境擋下）。可以改用一般小視窗開啟，或用桌面版 Chrome / Edge 開大廳再按「浮動」。"
      :"這個瀏覽器不支援子母畫面，彈出視窗也被擋下了。請允許本站彈出視窗，或改用桌面版 Chrome / Edge 開大廳再按「浮動」，就會變成永遠置頂的小視窗。",
      kind==="pip");
    return null;
  }finally{ floatOpening=false; }
}

/* ================= 浮動模式 =================
   460×640 大廳＋聊天，只能從大廳進入；PiP 內沒有
   通知鈴鐺，回原頁靠關閉小視窗
   或新分頁偽裝的「返回」按鈕。 */
function activateFloatMode(win){
  floatMode="float";
  const doc=win.document;
  doc.title="聊聊基地 · 浮動";
  syncFloatTheme(doc);
  doc.body.className="float-mode";
  hidePops(); closeOnline(); setStatusOpen(false);
  setStickerOpen(false); setHelpOpen(false);
  syncPipPlaceholder();
  $("#pipPlaceholder").classList.add("show");
  setFloatBtnLabel();
  /* 聊天面板確保展開，大廳 fit 到面板上方可用區
     （在個人房不展開：小視窗顯示個人房、無大廳聊天） */
  if(!inPersonalRoom()
     &&$("#app").classList.contains("chat-collapsed")) setChatOpen(true);
  /* 強制 460×640（inner）：舊版 Chrome 還原上次矮尺寸
     時在這裡校正，rAF/100/300/600/1200ms 重試到達標 */
  floatSizeEnforcer.force(win);
  /* 場景復活：依小視窗尺寸重繪＋重新 fit；
     尺寸校正落地後 90ms 再強制 resize 補上 */
  reviveScene(true);
  win.setTimeout(()=>{
    if(win===floatWin&&floatMode==="float") resizeScene(true); },90);
  try{ win.focus(); }catch(e){}
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  connToast(floatKind==="pip"
    ?"已浮動：關閉小視窗，或回原分頁按「返回」，就回原頁"
    :"已開小視窗：不會永遠置頂，關閉就回原頁");
  SFX.pop();
}
async function enterFloatWindow(forcePopup){
  const win=await openSmallWindow(forcePopup);
  if(win) activateFloatMode(win);
}

/* 按鈕接線：「浮動」開 PiP；鈴鐺切換系統通知總開關
   （浮動小視窗內鈴鐺藏起，通知本來就不另跳）。兩者
   互不影響。 */
$("#floatBtn").onclick=()=>{
  if(floatWin&&!floatWin.closed) return;
  enterFloatWindow(false);
};
$("#miniBtn").onclick=()=>{
  if(floatWin&&!floatWin.closed) return;
  setNotifyOn(!notifyOn);
};
/* 教學視窗主按鈕：第一次請求權限／被拒後再檢查一次。
   ✕ 與「先這樣就好」走 data-close 通用關閉，
   點外面與 Esc 走通用 overlay 關閉——都只關視窗，
   鈴鐺維持開啟，標題未讀＋音效照常。 */
$("#notifyHelpPrimary").onclick=()=>onNotifyHelpPrimary();
$("#pipReturnBtn").onclick=()=>restoreFloat(true);
$("#floatHelpClose").onclick=()=>{ hideFloatHelp(); SFX.pop(); };
$("#floatPopupBtn").onclick=()=>{
  hideFloatHelp();
  enterFloatWindow(true);
};
$("#floatHelpOverlay").addEventListener("pointerdown",e=>{
  if(e.target===e.currentTarget) hideFloatHelp();
});
/* 浮動中按瀏覽器重整鈕：原分頁 pagehide 時畫布在小
   視窗文件，app-boot 的擷取找不到畫布會清掉截圖；
   這裡在它之後補截小視窗畫布，新頁 cover 覆蓋到
   載入完成才淡出。聊天／草稿／位置已由 app-boot
   pagehide 存好。 */
window.addEventListener("pagehide",()=>{
  try{
    if(floatWin&&!floatWin.closed
      &&window.__captureReloadSnapshot)
      window.__captureReloadSnapshot(
        floatWin.document.querySelector(".scene-px"));
  }catch(e){}
});

