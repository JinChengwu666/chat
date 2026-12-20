/* 聊聊基地 — app-chat.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= chat ================= */
let messages=ONLINE?[]:store.get("msgs",[]);
const msgsEl=$("#msgs");
/* s146 房內對話：同一面板／輸入框依場景切換。大廳顯示
   大廳聊天（4 小時窗）；進自己房／參觀他人房切成該房
   房內對話，只呈現自己這次在房間期間收到的談話——
   進房空白（不載入進房前別人聊的）、離房清空、再進
   房重新空白；回大廳恢復大廳紀錄不被污染。房內訊息
   走 s141 房私有頻道 broadcast，不寫資料庫、不進大廳
   聊天（app-net roomchat）。messages 永遠是目前畫面
   那一份；在大廳時 hallMessages=null，在房內時它暫存
   大廳紀錄（大廳新訊息照常進暫存＋未讀／通知）。 */
/* s146 pure:start（tests/room-chat.test.mjs 抽測） */
function roomChatAccept(myRoom,msgRoom){
  return !!myRoom&&myRoom!=="hall"&&msgRoom===myRoom;
}
/* s146 pure:end */
let hallMessages=null, roomChatKey=null;
function chatRoomKey(){
  return (typeof inPersonalRoom==="function"
    &&inPersonalRoom()
    &&typeof sceneRoomValue==="function")
    ?sceneRoomValue():null;
}
function syncChatTitle(){
  const t=$("#chatTitle"); if(!t) return;
  const people=chars.filter(c=>!c.npcSlime);
  if(roomChatKey){
    const n=people.filter(c=>c.isMe||c.inMyScene).length;
    t.textContent="房內對話("+n+")";
  }else t.textContent="大廳聊天室("+people.length+")";
  syncRoomChatNotice();
  const inp=$("#chatInput");
  if(inp) inp.placeholder=roomChatKey
    ?"在房內說點什麼…只給同房的人看":"說點什麼吧…";
}
/* s149 房內對話提醒固定列：固定在面板標題下方、訊息
   捲動區上方（#roomChatNotice 在 #msgs 之外），訊息再多
   也不捲走、不遮訊息；回大廳隱藏。浮動 PiP 整個 #app
   一起搬移，提醒同步。不進 messages 陣列（不計未讀、
   不寫 DB、不廣播、不進重載快照）。 */
const ROOM_CHAT_NOTICE=
  "提醒：出房間則無法留存對話紀錄，也看不到進房前對話紀錄。";
function syncRoomChatNotice(){
  const el=$("#roomChatNotice"); if(!el) return;
  el.textContent=ROOM_CHAT_NOTICE;
  el.hidden=!roomChatKey;
}
function rerenderChat(){
  syncRoomChatNotice();
  if(!msgsEl) return;
  msgsEl.innerHTML="";
  messages.forEach(m=>renderMsg(m,{noScroll:true}));
  msgsEl.scrollTop=msgsEl.scrollHeight;
}
/* 場景切換時同步聊天內容：由 app-room syncRoomChrome
   呼叫（進房／參觀／回大廳／被上鎖請回／登出重置都
   經過那裡）。同房重複呼叫只更新標題，不清紀錄。 */
function syncChatScene(){
  const key=chatRoomKey();
  if(key===roomChatKey){ syncChatTitle(); return; }
  if(key){
    if(!roomChatKey) hallMessages=messages;
    roomChatKey=key; messages=[]; /* 進房空白 */
  }else{
    roomChatKey=null;
    messages=(hallMessages||[])
      .filter(m=>chatMsgVisibleAt(m&&m.t,Date.now()));
    hallMessages=null; /* 房內紀錄離房清空 */
  }
  rerenderChat(); syncChatTitle(); refreshUnreadBadge();
}
/* s145 聊天呈現窗：面板只呈現最近 4 小時內的訊息。
   只改呈現、不刪資料庫（30 天／5000 則清理不變）。
   以訊息 t（created_at）與本機現在比較；2 分鐘容差
   吸收前後端時鐘小誤差，不誤刪剛送的訊息。沒有
   時間戳（自己剛送出、created_at 尚未回填）一律保留。 */
const CHAT_WINDOW_MS=4*60*60*1000;
const CHAT_WINDOW_SKEW_MS=2*60*1000;
function chatMsgVisibleAt(t,now){
  if(typeof t!=="number"||!isFinite(t)) return true;
  return t>=now-CHAT_WINDOW_MS-CHAT_WINDOW_SKEW_MS;
}
function chatWindowCutoffISO(now){
  return new Date(now-CHAT_WINDOW_MS-CHAT_WINDOW_SKEW_MS)
    .toISOString();
}
/* 畫面上已顯示的訊息超過 4 小時自動消失：同步移除
   messages 陣列與 DOM 節點。捲動不跳：在底部維持
   底部；往上看歷史時補償上方被移除的高度。 */
function pruneChatWindow(now){
  now=isFinite(now)?now:Date.now();
  const before=messages.length;
  messages=messages.filter(m=>chatMsgVisibleAt(m&&m.t,now));
  if(hallMessages) hallMessages=hallMessages
    .filter(m=>chatMsgVisibleAt(m&&m.t,now));
  let removedH=0, removed=0;
  if(msgsEl){
    const prevTop=msgsEl.scrollTop;
    const atBottom=msgsEl.scrollHeight-prevTop
      -msgsEl.clientHeight<60;
    Array.from(msgsEl.children).forEach(div=>{
      if(chatMsgVisibleAt(div._chatT,now)) return;
      if(div.offsetTop+div.offsetHeight<=prevTop)
        removedH+=div.offsetHeight;
      div.remove(); removed++;
    });
    if(removed){
      if(atBottom) msgsEl.scrollTop=msgsEl.scrollHeight;
      else if(removedH)
        msgsEl.scrollTop=Math.max(0,prevTop-removedH);
    }
  }
  if(removed||messages.length!==before) saveChatSnapshot();
  return removed;
}
/* 每 60 秒檢查一次（不每秒重繪）；切回分頁立刻檢查，
   背景期間到期的訊息回來就消失、不重播。 */
setInterval(()=>pruneChatWindow(),60000);
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden) pruneChatWindow();
});
messages=messages.filter(m=>chatMsgVisibleAt(m&&m.t,Date.now()));
/* Unread count for the collapsed 「聊天」pill: only other people's
   live chat/sticker messages count (never my own, never system or
   status notices, never history loaded on entry). Each one bumps
   the badge and replays the pill's bounce; opening the panel (or
   leaving the hall) clears it. */
let unreadCount=0, roomUnread=0, unreadBumpTimer=0; /* s146 大廳／房內未讀分開計 */
/* ================= 重載保留聊天（不閃不跳） =================
   重新整理／新版自動更新重載前，把聊天內容（最近 100
   則）、捲動位置、輸入草稿（含游標）與聊天面板開合
   存同分頁 sessionStorage，綁身分證 letter；新頁首繪
   就原樣畫回來，後端歷史載入時以 msg_id 去重合併
   （app-net loadHistory），不重複、不跳捲動。登出／
   被踢／驗證失敗回入口就清除，不留給下一個人。 */
const CHAT_SNAP_KEY="lobby_chat_snapshot_v1";
let chatSnapRestored=null; /* {scrollTop,atBottom,draftFocused,sel} */
function saveChatSnapshot(){
  try{
    if(!ONLINE||!inHall()||!myIdentity.letter) return;
    const inp=$("#chatInput");
    const atBottom=msgsEl.scrollHeight-msgsEl.scrollTop
      -msgsEl.clientHeight<60;
    sessionStorage.setItem(CHAT_SNAP_KEY,JSON.stringify({
      letter:myIdentity.letter,at:Date.now(),
      msgs:(roomChatKey?(hallMessages||[]):messages)
        .filter(m=>chatMsgVisibleAt(m.t,Date.now()))
        .slice().sort((a,b)=>(a.t||0)-(b.t||0))
        .slice(-100).map(m=>({
        from:m.from,name:m.name,text:m.text,t:m.t,
        sys:!!m.sys,sysKind:m.sysKind||null,
        status:m.status||null,sticker:m.sticker||null,
        color:m.color||null,msg_id:m.msg_id||null,
        actorId:m.actorId||null})),
      scrollTop:Math.round(msgsEl.scrollTop),atBottom,
      chatOpen:!$("#app").classList.contains("chat-collapsed"),
      draft:inp?inp.value:"",
      draftSel:inp?[inp.selectionStart,inp.selectionEnd]:null,
      draftFocused:!!(inp
        &&appDoc().activeElement===inp)}));
  }catch(e){}
}
function clearChatSnapshot(){
  chatSnapRestored=null;
  try{ sessionStorage.removeItem(CHAT_SNAP_KEY); }catch(e){}
}
/* 首繪還原：letter 對上才還原；面板開合與草稿先套上，
   訊息由 app-init 接著畫、捲動位置畫完再套 */
function restoreChatSnapshot(letter){
  if(!ONLINE||!letter) return false;
  try{
    const s=JSON.parse(
      sessionStorage.getItem(CHAT_SNAP_KEY)||"null");
    if(!s) return false;
    if(s.letter!==letter){ clearChatSnapshot(); return false; }
    messages=(Array.isArray(s.msgs)?s.msgs:[])
      .filter(m=>chatMsgVisibleAt(m&&m.t,Date.now()))
      .slice(-100);
    chatSnapRestored={
      scrollTop:+s.scrollTop||0,atBottom:!!s.atBottom,
      draftFocused:!!s.draftFocused,
      sel:Array.isArray(s.draftSel)?s.draftSel:null};
    if(s.chatOpen===false){
      $("#app").classList.add("chat-collapsed");
      chatOpen=0;
      const t=$("#chatToggle");
      if(t){ t.classList.remove("on");
        t.setAttribute("aria-expanded","false"); }
    }
    const inp=$("#chatInput");
    if(inp&&s.draft) inp.value=String(s.draft).slice(0,120);
    return true;
  }catch(e){ return false; }
}
/* 訊息畫完後套捲動位置：在底部就維持底部，往上看
   歷史就回到原位置，不跳 */
function applyChatScrollRestore(){
  if(chatSnapRestored&&!chatSnapRestored.atBottom)
    msgsEl.scrollTop=chatSnapRestored.scrollTop;
  else msgsEl.scrollTop=msgsEl.scrollHeight;
}
/* 草稿游標／焦點還原：桌機（精準指標）才自動聚焦，
   手機不跳鍵盤；場景還原可能搶焦點，所以最後才套 */
function restoreDraftFocus(){
  if(!chatSnapRestored||!chatSnapRestored.draftFocused) return;
  const inp=$("#chatInput");
  if(!inp||!inp.value) return;
  if(window.matchMedia
    &&!matchMedia("(pointer:fine)").matches) return;
  try{
    inp.focus({preventScroll:true});
    const sel=chatSnapRestored.sel;
    if(sel&&isFinite(sel[0])&&isFinite(sel[1]))
      inp.setSelectionRange(
        Math.min(sel[0],inp.value.length),
        Math.min(sel[1],inp.value.length));
  }catch(e){}
}
/* 草稿與捲動即時保存（節流）：就算分頁被系統回收，
   回來也還在；重載前 pagehide 還會再存一次 */
(function(){
  let timer=0;
  const queue=()=>{
    if(timer) return;
    timer=setTimeout(()=>{ timer=0; saveChatSnapshot(); },300);
  };
  const inp=$("#chatInput");
  if(inp) inp.addEventListener("input",queue);
  if(msgsEl) msgsEl.addEventListener("scroll",queue,
    {passive:true});
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden) saveChatSnapshot();
  });
})();
/* ================= 系統通知（鈴鐺總開關） =================
   工具列鈴鐺是系統通知總開關：預設開啟、長亮，偏好
   存在 localStorage（lobby_notify），使用者按一下關閉
   （灰暗不亮）就記住，之後完全不跳系統通知——包括
   切離分頁時也不跳，標題未讀也不累計；再按一下重新
   開啟。開啟時，他人新訊息／貼圖／狀態在兩種情況跳
   系統通知（暱稱＋內容）並在分頁標題累計未讀數：
   (1) 人在前景但聊天面板收起；(2) 大廳分頁不在前景
   （切到其他分頁、或視窗失去焦點），不管聊天開沒開。
   人在前景且聊天開著看得到，不跳。切到其他分頁或
   視窗失焦時，分頁標題與圖示先偽裝成 Excel 試算表
   （偽裝優先：期間新訊息不把標題改成未讀，系統通知
   照常）；回到大廳分頁恢復原標題與圖示並清標題未讀。
   點通知聚焦回大廳並開聊天，鈴鐺維持開啟。
   自己的訊息不通知，歷史載入不通知。浮動 PiP 開著
   時小視窗就在眼前，不另跳系統通知（未讀走浮動視窗
   標題＋聊天鈕徽章），鈴鐺與浮動互不影響。
   通知權限已允許才跳系統通知；未允許只累計標題未讀
   ＋音效。教學談話視窗在使用者把鈴鐺由關轉開時出現
   （預設開啟不主動跳出打擾）：第一次未設定先說明、
   按按鈕才請求權限；已被封鎖教去網站設定改允許。
   教學視窗可關閉，關閉後鈴鐺維持開啟；瀏覽器不支援
   通知同樣退回標題未讀＋音效。 */
let notifyOn=store.get("notify",true)!==false, notifyUnread=0; /* 預設開啟 */
const BASE_TITLE="聊聊基地";
/* 分頁標題偽裝：切到其他分頁（hidden）或視窗失焦
   （blur，例如點到別的視窗／程式）時，標題換成預算
   試算表檔名、favicon 換綠色試算表圖示，從分頁列看
   就像開著一份 Excel；回到大廳分頁（visible／focus）
   恢復原標題與原圖示。Excel 偽裝畫面開著時同樣套用。
   偽裝期間新訊息只累計未讀數、不改標題（偽裝優先，
   見 syncTabTitle），系統通知照常跳；回來時未讀照舊
   清掉。原圖示是 head 裡內嵌的聊字徽章 PNG
   （base64 data URI，透明底、無矩形框），回來時恢復它。
   例外：浮動中原分頁是 Google 新分頁偽裝，標題顯示
   「新分頁」、圖示換瀏覽器彩色圓圈，優先於 Excel 偽裝
   與未讀數（切走／失焦也不變）；大廳搬回原頁才恢復。 */
const DISGUISE_TITLE="2026_Q4_部門預算彙總.xlsx - Excel";
const NEWTAB_TITLE="新分頁";
const NEWTAB_ICON="data:image/svg+xml,"+encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
  +'<path d="M32 4a28 28 0 0 1 24.2 14H32Z" fill="#ea4335"/>'
  +'<path d="M56.2 18A28 28 0 0 1 32 60L20 39.2Z" fill="#fbbc05"/>'
  +'<path d="M32 60A28 28 0 0 1 7.8 18L20 39.2Z" fill="#34a853"/>'
  +'<circle cx="32" cy="32" r="13" fill="#fff"/>'
  +'<circle cx="32" cy="32" r="10.5" fill="#4285f4"/></svg>');
const DISGUISE_ICON="data:image/svg+xml,"+encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">'
  +'<rect width="64" height="64" rx="10" fill="#217346"/>'
  +'<rect x="13" y="13" width="38" height="38" rx="3" fill="#eaf6ee"/>'
  +'<path d="M25.7 13v38M38.3 13v38M13 25.7h38M13 38.3h38"'
  +' stroke="#217346" stroke-width="3"/></svg>');
const iconLink=document.querySelector('link[rel="icon"]');
const ORIG_ICON=iconLink?iconLink.getAttribute("href"):"";
let tabDisguised=false;
function syncTabTitle(){
  /* 浮動中原分頁＝Google 新分頁偽裝：標題「新分頁」優先於
     Excel 偽裝與未讀數，切走／失焦／聚焦都維持不變 */
  const ph=document.getElementById("pipPlaceholder");
  const floating=!!((floatWin&&!floatWin.closed)
    ||(ph&&ph.classList.contains("show")));
  const disguised=tabDisguised||excelOpen();
  document.title=floating?NEWTAB_TITLE
    :disguised?DISGUISE_TITLE
    :(notifyUnread>0
      ?"("+(notifyUnread>99?"99+":notifyUnread)+") ":"")+BASE_TITLE;
  if(iconLink){
    const href=floating?NEWTAB_ICON
      :disguised?DISGUISE_ICON:ORIG_ICON;
    if(href&&iconLink.getAttribute("href")!==href)
      iconLink.setAttribute("href",href);
  }
}
function setTabDisguise(on){
  tabDisguised=!!on;
  syncTabTitle();
}
function refreshNotifyUnread(){
  syncTabTitle(); /* 偽裝中標題維持 Excel，不露未讀 */
  const b=$("#miniBadge");
  if(b){
    b.textContent=notifyUnread>99?"99+":String(notifyUnread||"");
    b.classList.toggle("show",notifyUnread>0);
    b.setAttribute("aria-label",
      notifyUnread>0?"有 "+notifyUnread+" 則未讀訊息":"");
  }
}
function clearNotifyUnread(){
  if(!notifyUnread) return;
  notifyUnread=0; refreshNotifyUnread();
}
/* 大廳分頁不在前景：切到其他分頁（hidden）或視窗失去
   焦點（在別的視窗／程式逛網頁）。浮動 PiP 開著時大廳
   就在小視窗裡看得到，算在前景、不另跳通知。 */
function hallAway(){
  if(floatWin&&!floatWin.closed) return false;
  if(document.hidden) return true;
  return typeof document.hasFocus==="function"&&!document.hasFocus();
}
/* 現在該不該跳通知：鈴鐺關閉完全不跳（切離分頁也
   不跳）；不在大廳不跳；鈴鐺開啟時，分頁不在前景就
   跳（不管聊天有沒有收起），人在前景只有聊天收起
   時跳，聊天開著看得到不跳 */
function shouldNotify(isRoom){
  if(!notifyOn||!inHall()) return false;
  /* s146 房內訊息：面板開著看得到就不跳，收起或分頁
     不在前景才跳（跟大廳訊息同一規則） */
  if(isRoom) return hallAway()
    ||$("#app").classList.contains("chat-collapsed");
  /* 大廳訊息在個人房看不到（面板是房內對話）：比照
     聊天收起，照常跳通知 */
  if(inPersonalRoom()) return true;
  if(hallAway()) return true; /* 浮動 PiP 開著時 hallAway 為 false */
  return $("#app").classList.contains("chat-collapsed");
}
/* 切離大廳分頁／視窗失焦就偽裝標題與圖示；回到大廳
   分頁恢復原樣並清標題未讀（鈴鐺開關不變，之後的
   新訊息照常通知；聊天鈕的未讀徽章維持到開聊天才
   清，提醒還沒看的訊息）。先清未讀再解除偽裝，標題
   不會閃一下未讀數。 */
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) setTabDisguise(true);
  else{ clearNotifyUnread(); setTabDisguise(false); }
});
window.addEventListener("blur",()=>setTabDisguise(true));
window.addEventListener("focus",()=>{
  clearNotifyUnread(); setTabDisguise(false);
});
/* 在背景分頁開啟／還原時一開始就偽裝，不等第一次切換 */
setTabDisguise(document.hidden
  ||(typeof document.hasFocus==="function"&&!document.hasFocus()));
/* 通知內容：聊天「暱稱／內容」、貼圖「暱稱／[貼圖]」、
   狀態通知整句；進出大廳等一般系統訊息回 null 不通知 */
function notifyParts(m){
  if(!m) return null;
  if(m.sys){
    if(m.sysKind!=="status") return null;
    const d=m.status?STATUS_DEFS[normStatus(m.status)]:null;
    return {title:BASE_TITLE,
      body:(d&&m.name)
        ?m.name+"切換為「"+d.emoji+" "+storedStatusLabel(m,d)+"」"
        :String(m.text||"")};
  }
  return {title:String(m.name||"大廳成員"),
    body:m.sticker?"[貼圖]":String(m.text||"")};
}
/* 他人新訊息且該通知時（鈴鐺開啟，且聊天收起或分頁不在前景）：
   累計未讀＋標題＋系統通知；權限未允許或 Notification
   建構失敗（部分手機瀏覽器需 service worker）就退回
   音效提醒，不中斷模式。回傳是否已處理，呼叫端據此
   避免再播一次接收音效。 */
function noteNotifyActivity(m){
  if(!shouldNotify(!!(m&&m.roomChat))) return false;
  const parts=notifyParts(m);
  if(!parts||!parts.body) return false;
  notifyUnread++; refreshNotifyUnread();
  let shown=false;
  if("Notification" in window&&Notification.permission==="granted"){
    try{
      const n=new Notification(parts.title,
        {body:parts.body,tag:"hall-chat",renotify:true});
      n.onclick=()=>{
        try{ window.focus(); }catch(e){}
        clearNotifyUnread();
        if(!m.roomChat&&inPersonalRoom())
          exitPersonalRoom(); /* 大廳訊息先回大廳再開聊天 */
        setChatOpen(true);
        if(msgsEl) msgsEl.scrollTop=msgsEl.scrollHeight;
        try{ n.close(); }catch(e){}
      };
      shown=true;
    }catch(e){}
  }
  if(!shown){ try{ SFX.recv(); }catch(e){} }
  return true;
}
/* 教學談話視窗兩種版本：default＝第一次未設定，先說明
   再由主按鈕請求權限；denied＝已被封鎖，照步驟去網站
   設定改允許，主按鈕當場再檢查一次（鈴鐺維持開啟）。 */
let notifyHelpKind="default";
function showNotifyHelp(kind){
  notifyHelpKind=kind;
  const denied=kind==="denied";
  $("#notifyHelpTitleTxt").textContent=denied
    ?"通知被瀏覽器擋住了":"第一次開啟系統通知";
  $("#notifyHelpIntro").innerHTML=denied
    ?""
    :"開啟通知後，有新訊息會在螢幕角落跳出<b>系統通知</b>，點通知直接回大廳。第一次使用要先讓瀏覽器允許通知：";
  $("#notifyHelpSteps").innerHTML=(denied?[
      "點瀏覽器<b>網址列左邊的圖示</b>（在網址左邊，長得像滑桿或鎖頭）",
      "點「<b>網站設定</b>」",
      "找到「<b>通知</b>」，改成「<b>允許</b>」",
      "回到大廳，點下方「<b>設定好了，再試一次</b>」",
    ]:[
      "點下方「<b>好，開啟通知</b>」",
      "瀏覽器跳出詢問視窗時，按「<b>允許</b>」",
      "完成！鈴鐺<b>長亮就是開啟</b>，不想收到時按一下關閉就好",
    ]).map(s=>"<li><span>"+s+"</span></li>").join("");
  const primary=$("#notifyHelpPrimary");
  primary.textContent=denied?"設定好了，再試一次":"好，開啟通知";
  primary.disabled=false;
  const status=$("#notifyHelpStatus");
  status.textContent=""; status.classList.remove("show");
  $("#notifyHelpOverlay").classList.add("show");
  SFX.pop();
  primary.focus();
}
function hideNotifyHelp(){
  $("#notifyHelpOverlay").classList.remove("show");
}
function notifyHelpStatus(msg){
  const status=$("#notifyHelpStatus");
  status.textContent=msg; status.classList.add("show");
  const card=$("#notifyHelpOverlay .card");
  card.classList.remove("shake"); void card.offsetWidth;
  card.classList.add("shake");
}
async function onNotifyHelpPrimary(){
  if(!notifyOn){ hideNotifyHelp(); return; }
  if(notifyHelpKind==="denied"){
    /* 已去網站設定改好：當場檢查，允許就關窗慶祝，
       還沒改好留在視窗裡提醒，鈴鐺維持開啟 */
    if("Notification" in window&&Notification.permission==="granted"){
      hideNotifyHelp();
      connToast("通知已開啟：新訊息會跳系統通知，點通知回大廳；再按一次通知鈴鐺關閉");
      SFX.pop();
    }else{
      notifyHelpStatus("還沒允許喔：請照上面步驟，把「通知」改成「允許」再試一次。");
      SFX.pop();
    }
    return;
  }
  /* 第一次未設定：說明看完才請求，瀏覽器跳詢問視窗 */
  const primary=$("#notifyHelpPrimary");
  primary.disabled=true;
  let perm="unsupported";
  try{ perm=await Notification.requestPermission(); }
  catch(e){ perm=("Notification" in window)
    ?Notification.permission:"unsupported"; }
  if(!notifyOn){ hideNotifyHelp(); return; }
  if(perm==="granted"){
    hideNotifyHelp();
    connToast("通知已開啟：新訊息會跳系統通知，點通知回大廳；再按一次通知鈴鐺關閉");
    SFX.pop();
  }else if(perm==="denied"){
    /* 在詢問視窗按了封鎖：直接換成被拒教學版 */
    showNotifyHelp("denied");
  }else{
    primary.disabled=false;
    notifyHelpStatus("剛剛沒有按到「允許」：再按一次「好，開啟通知」，瀏覽器詢問時選「允許」。");
  }
}
/* 鈴鐺外觀同步：開啟長亮（.on）、關閉灰暗；tooltip／
   aria 標明目前狀態與按下去會怎樣 */
function syncNotifyBtn(){
  const b=$("#miniBtn"); if(!b) return;
  b.classList.toggle("on",notifyOn);
  b.setAttribute("aria-pressed",notifyOn?"true":"false");
  b.title=notifyOn
    ?"通知已開啟（長亮）：收起聊天或切離分頁時，新訊息跳系統通知提醒；再按一次關閉"
    :"通知已關閉：不會跳系統通知；按一下開啟";
  b.setAttribute("aria-label",notifyOn
    ?"通知已開啟，點按關閉":"通知已關閉，點按開啟");
}
syncNotifyBtn(); /* 依記住的偏好（預設開啟）先亮／暗好 */
/* 切換總開關並記住偏好。由關轉開時才檢查權限：已允許
   直接生效；第一次未設定／已被封鎖跳教學視窗；不支援
   退回標題未讀＋音效。關閉時清掉標題未讀與教學視窗，
   之後完全不跳系統通知。切換不收合／打開聊天面板。 */
function setNotifyOn(on){
  notifyOn=on;
  store.set("notify",on);
  syncNotifyBtn();
  if(!on){
    hideNotifyHelp();
    clearNotifyUnread();
    connToast("通知已關閉：不會再跳系統通知，切離分頁也不跳");
    SFX.pop();
    return;
  }
  const perm=("Notification" in window)
    ?Notification.permission:"unsupported";
  if(perm==="granted"){
    connToast("通知已開啟：收起聊天或切離分頁時，新訊息會跳系統通知；再按一次通知鈴鐺關閉");
    SFX.pop();
  }else if(perm==="denied"||perm==="default"){
    showNotifyHelp(perm);
  }else{
    connToast("通知已開啟：這個瀏覽器不支援系統通知","warn",5200);
    SFX.pop();
  }
}
function refreshUnreadBadge(){
  const t=$("#chatToggle"); if(!t) return;
  const b=t.querySelector(".badge");
  const n=roomChatKey?roomUnread:unreadCount;
  t.classList.toggle("unread",n>0);
  if(b) b.textContent=n>99?"99+":String(n||"");
  const label=n>0
    ?"重新開啟聊天室，有 "+n+" 則未讀訊息":"重新開啟聊天室";
  t.setAttribute("aria-label",label); t.title=label;
  /* 浮動小視窗標題同步未讀數，聊天收合時也看得到；
     在個人房標題改「聊聊基地-房主暱稱的個人房」 */
  if(floatWin&&!floatWin.closed){
    try{ floatWin.document.title=(unreadCount>0
      ?"("+(unreadCount>99?"99+":unreadCount)+") ":"")
      +(inPersonalRoom()
        ?"聊聊基地-"+(isVisitingRoom()
          ?(visitOwnerName||"朋友")
          :((typeof me!=="undefined"&&me.name)||"我"))+"的個人房"
        :"聊聊基地 · 浮動");
    }catch(e){}
  }
  if(typeof syncRoomBadge==="function") syncRoomBadge();
}
function bumpUnread(isRoom){
  /* s146 房內訊息面板開著看得到，不累計未讀 */
  if(isRoom
     &&!$("#app").classList.contains("chat-collapsed")) return;
  /* 大廳訊息在個人房看不到：未讀照常累計，
     顯示在「返回大廳」按鈕上（syncRoomBadge） */
  if(!isRoom&&!inPersonalRoom()
     &&!$("#app").classList.contains("chat-collapsed")) return;
  if(isRoom) roomUnread++; else unreadCount++;
  refreshUnreadBadge();
  const t=$("#chatToggle");
  t.classList.remove("bump"); void t.offsetWidth; /* restart bounce */
  t.classList.add("bump");
  clearTimeout(unreadBumpTimer);
  unreadBumpTimer=setTimeout(()=>t.classList.remove("bump"),700);
}
function clearUnread(){
  /* 只清目前場景那一份：開房內面板不清大廳未讀 */
  if(roomChatKey) roomUnread=0; else unreadCount=0;
  clearTimeout(unreadBumpTimer);
  const t=$("#chatToggle"); if(t) t.classList.remove("bump");
  refreshUnreadBadge();
}
function avatarColor(c){ return c.look.outfit; }
function renderMsg(m,opts){
  opts=opts||{};
  /* 捲動不跳：本來在底部附近才跟著捲到底；往上看歷史
     時新訊息不把畫面拉走。自己送出的訊息強制到底，
     歷史合併（noScroll）由呼叫端統一還原捲動位置。 */
  const nearBottom=msgsEl.scrollHeight-msgsEl.scrollTop
    -msgsEl.clientHeight<60;
  const div=document.createElement("div");
  if(m.sys&&m.sysKind==="status"&&m.status&&STATUS_DEFS[normStatus(m.status)]){
    const time=new Date(m.t).toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit",hour12:false});
    /* 狀態通知一律顯示暱稱（含自己、當下與歷史紀錄）：
       用暱稱＋狀態重組文字，舊紀錄裡的「你切換為」也一併正規化 */
    const key=normStatus(m.status), d=STATUS_DEFS[key];
    /* 顯示時換圖示：工作中用彩色鍵盤 SVG，其餘 emoji；舊紀錄
       文字裡的 🎧/💼/⌨️ 也一併換掉（儲存文字可保留 ⌨️） */
    const body=m.name
      ?esc(m.name)+"切換為「"+statusGlyphHTML(key)+" "+esc(storedStatusLabel(m,d))+"」"
      :statusTextHTML(esc(String(m.text||"")));
    div.className="msg sys status-sys";
    div.innerHTML='<div class="txt">'+body+' <time>· '+time+"</time></div>";
  }
  else if(m.sys){ div.className="msg sys"; div.innerHTML='<div class="txt">'+esc(m.text)+"</div>"; }
  else{
    const c=charById(m.from)||me;
    /* MY_ID 是舊版 client_id（同瀏覽器共用）：只供舊
       歷史訊息的自己樣式，新訊息已改帳號識別 */
    const mine=m.from==="me"||m.from===myNetId()||m.from===MY_ID;
    const col=m.color||avatarColor(c);
    div.className="msg"+(mine?" me":"");
    const time=new Date(m.t).toLocaleTimeString("zh-TW",{hour:"2-digit",minute:"2-digit",hour12:false});
    let html=esc(m.text);
    chars.forEach(ch=>{ html=html.split("@"+esc(ch.name)).join('<span class="mention">@'+esc(ch.name)+"</span>"); });
    const stk=m.sticker?stickerById(m.sticker):null;
    const bodyHtml=stk
      ? '<div class="sticker-msg" style="--sb:'+stk.bg+'" role="img" aria-label="貼圖：'+stk.label+'">'
        +'<span class="se stk-'+stk.id+'">'+stk.emo+"</span></div>"
      : '<div class="txt">'+html+"</div>";
    div.innerHTML='<div class="ava" style="background:'+col+'">'+esc((m.name||"?")[0])+"</div>"+
      '<div class="body"><p class="who" style="--nc:'+col+'"><span class="who-name">'+esc(m.name)+'</span>'
      +'<span class="chat-ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="'+palAlpha(PALETTE.lavender,.35)+'" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg></span>'
      +"<time>· "+time+"</time></p>"+bodyHtml+"</div>";
  }
  div._chatT=isFinite(m.t)?m.t:null; /* s145 prune 依此判定 */
  msgsEl.appendChild(div);
  if(!opts.noScroll&&(opts.forceScroll||nearBottom))
    msgsEl.scrollTop=msgsEl.scrollHeight;
  return div;
}
function addMsg(from,name,text,sys,extra){
  const m=Object.assign({from,name,text,t:Date.now(),sys:!!sys},extra||{});
  /* s146 在房內時 addMsg 一律是大廳訊息（系統／狀態／
     進出通知）：進大廳暫存不畫在房內面板，未讀與通知
     照常，回大廳才看得到。房內談話走 addRoomMsg。 */
  if(roomChatKey){
    hallMessages=hallMessages||[];
    hallMessages.push(m);
    if(hallMessages.length>140)
      hallMessages=hallMessages.slice(-140);
    if((!sys&&!isMyClientId(from))
       ||(m.sysKind==="status"&&m.actorId
          &&!isMyClientId(m.actorId)))
      m._notified=noteNotifyActivity(m);
    if(!isMyClientId(from)&&!sys) bumpUnread();
    saveChatSnapshot();
    return m;
  }
  messages.push(m); if(messages.length>140) messages=messages.slice(-140);
  if(!ONLINE) store.set("msgs",messages);
  renderMsg(m,{forceScroll:isMyClientId(from)});
  saveChatSnapshot(); /* 重載保留聊天內容，隨時是最新 */
  /* 系統通知：他人聊天／貼圖與他人狀態通知
     （sysKind=status、actorId 不是我）在鈴鐺開啟且聊天收起或
     分頁不在前景時跳通知＋累計標題未讀；自己的訊息／
     狀態、進出大廳等系統訊息不算。歷史載入走
     renderMsg／renderRow(live=false)，不經這裡、不通知。
     _notified 讓呼叫端知道音效已由通知邏輯處理。 */
  if((!sys&&!isMyClientId(from))
     ||(m.sysKind==="status"&&m.actorId
        &&!isMyClientId(m.actorId)))
    m._notified=noteNotifyActivity(m);
  if(!isMyClientId(from)&&!sys) bumpUnread();
  const c=charById(from);
  /* 在個人房的人、或我正在個人房時，大廳泡泡不顯示
     （聊天紀錄與通知照常） */
  if(c&&!sys&&!c.inRoom&&!(inPersonalRoom()&&!c.isMe)){
    const stk=m.sticker?stickerById(m.sticker):null;
    if(stk) showSticker(c,stk);
    else showBubble(c,text);
  }
  return m;
}
/* s146 房內訊息進面板：只存在這次在房期間，離房清空。
   自己送的泡泡／貼圖由這裡觸發（broadcast 同房限定）；
   別人送的泡泡／貼圖走既有 bubble／sticker 事件，
   這裡只進紀錄不重複播泡泡。 */
function addRoomMsg(from,name,text,extra){
  const m=Object.assign({from,name,text,t:Date.now(),
    sys:false,roomChat:true},extra||{});
  messages.push(m);
  if(messages.length>140) messages=messages.slice(-140);
  renderMsg(m,{forceScroll:isMyClientId(from)});
  if(!isMyClientId(from)){
    m._notified=noteNotifyActivity(m);
    bumpUnread(true);
    if(!m._notified) SFX.recv();
  }else{
    const stk=m.sticker?stickerById(m.sticker):null;
    if(stk) showSticker(me,stk); else showBubble(me,text);
  }
  return m;
}
function renderOnline(){
  /* 人數先更新、再畫名單：presence sync 是事件驅動（不靠計時器、
     不看 document.hidden），切到背景分頁或閒置時有人進出，
     左上角與「大廳聊天室(N)」標題立刻跟著變，不等畫面其他部分。 */
  const people=chars.map((c,idx)=>({c,idx}))
    .filter(x=>!x.c.npcSlime); /* NPC 不算在線人數、不進名單 */
  $("#onlineCount").textContent=people.length;
  syncChatTitle(); /* 大廳／房內標題與人數依場景 */
  $("#online").innerHTML=people.map(({c,idx})=>{
    const key=normStatus(c.status), s=STATUS_DEFS[key];
    /* 上線中為單顆綠色圓球；其他狀態一律完整彩色圖案
       （🍵📝🪑🔕，工作中為彩色鍵盤） */
    const glyph=statusGlyphHTML(key);
    const inRoom=c.isMe?inPersonalRoom():!!c.inRoom;
    /* s151 隱藏參觀去向：名單只有大廳／個人房兩種
       狀態，自己房與參觀別人房都顯示個人房，不顯示
       去誰的房間；上鎖圖示只給房主自己看，參觀鈕
       點了才由後端告知鎖定進不來。 */
    const locked=c.isMe?!!myRoomLocked:false;
    const roomTag=!inRoom?(locked?"🔒 已鎖定":"")
      :locked?"個人房 🔒":"個人房";
    /* 真人（有 uid）可參觀他的個人房；用名單序號對應角色，
       不把 uid 寫進 DOM */
    const canVisit=!c.isMe&&c.remote&&!!c.uid
      &&!(myIdentity.uid&&c.uid===myIdentity.uid);
    const visitingThis=canVisit&&isVisitingRoom()
      &&currentRoomOwnerUid()===c.uid;
    /* s151 好友鈕：真人夥伴每人一顆，狀態依後端好友
       名單（app-friends friendRelation）——加好友／
       接受邀請／已邀請等待／已是好友；用名單序號
       對應角色，不把 uid 寫進 DOM */
    const rel=(canVisit&&typeof friendRelation==="function")
      ?friendRelation(c.uid):"none";
    /* s152 好友只在名字旁加「好友」標籤（見下方
       friendTag），不再另加按鈕、名單不重複列 */
    const friendBtn=!canVisit?""
      :rel==="friend"?""
      :rel==="incoming"
        ?'<button class="friend-btn accept" data-friend="'+idx
          +'" aria-label="接受'+esc(c.name)+'的好友邀請" title="接受好友邀請">接受</button>'
          +'<button class="friend-btn reject" data-friend-reject="'+idx
          +'" aria-label="拒絕'+esc(c.name)+'的好友邀請" title="拒絕好友邀請">拒絕</button>'
      :rel==="outgoing"
        ?'<button class="friend-btn waiting" data-friend="'+idx
          +'" aria-label="已邀請'+esc(c.name)+'，等待接受" title="已邀請，等待接受">'
          +'<i data-lucide="clock"></i></button>'
        :'<button class="friend-btn" data-friend="'+idx
          +'" aria-label="加'+esc(c.name)+'好友" title="加好友">'
          +'<i data-lucide="user-plus"></i></button>';
    return '<span class="person-wrap">'
    +'<button class="person-chip" data-mention="'+esc(c.name)+'" aria-label="@'+esc(c.name)+(roomTag?"，"+roomTag:"")+'">'
    +'<span class="ava" style="background:'+avatarColor(c)+'">'+esc(c.name[0])+"</span>"
    +'<span class="person-name">'+esc(c.name)+(c.isMe?"（我）":"")+"</span>"
    +(rel==="friend"?'<small class="friend-tag">好友</small>':"")
    +glyph+"<small>"+s.label+"</small>"
    +(roomTag?'<small class="room-tag">'+roomTag+"</small>":"")
    +"</button>"
    +(canVisit?'<button class="visit-btn" data-visit="'+idx
      +'" aria-label="參觀'+esc(c.name)+'的個人房">'
      +(visitingThis?"參觀中":"參觀")
      +"</button>":"")
    +friendBtn
    +"</span>";
  }).join("");
  refreshIcons();
  $$("#online [data-mention]").forEach(b=>b.onclick=()=>{
    const inp=$("#chatInput");
    inp.value=("@"+b.dataset.mention+" "+inp.value).slice(0,120);
    closeOnline(); inp.focus(); SFX.pop();
  });
  $$("#online [data-visit]").forEach(b=>b.onclick=()=>{
    const c=chars[parseInt(b.dataset.visit,10)];
    closeOnline();
    if(!c||!c.uid) return;
    ac();
    /* 交給 enterVisitRoom 向後端核對——房間上鎖或
       房主離線非好友，點了才顯示進不來；admitted
       房內訪客（刷新／重連）放行留在原房間。
       所有進房路徑同一道門。 */
    if(typeof enterVisitRoom==="function")
      enterVisitRoom(c.uid,c.name);
  });
  /* s151 好友鈕點擊：送邀請／接受／狀態提示走
     app-friends，後端定案後名單即時重畫 */
  $$("#online [data-friend]").forEach(b=>b.onclick=()=>{
    const c=chars[parseInt(b.dataset.friend,10)];
    if(!c||!c.uid) return;
    ac();
    if(typeof friendButtonAction==="function")
      friendButtonAction(c);
  });
  /* s152 在線列拒絕邀請（去重後邀請列只剩離線邀請者） */
  $$("#online [data-friend-reject]").forEach(b=>b.onclick=()=>{
    const c=chars[parseInt(b.dataset.friendReject,10)];
    if(!c||!c.uid) return;
    ac();
    if(typeof friendButtonReject==="function")
      friendButtonReject(c);
  });
  /* s152 單一名單：離線好友／邀請補進同一名單 */
  if(typeof renderFriends==="function") renderFriends();
  refreshLabels();
}
/* no typing indicator anywhere: neither chat text/dots nor a head bubble */
const REPLIES=[
 "哈哈真的假的","我懂我懂！","今天大廳好熱鬧喔","剛剛那句太好笑了 😂",
 "有人要一起喝下午茶嗎？","我剛換了新造型，你們看！","這裡的沙發超好坐的",
 "欸我剛剛被抓起來了啦","晚點要不要一起打鬧","說得好！","真的欸，我也這樣覺得",
 "窗邊的陽光好舒服 ☀️","我先去倒杯水，你們聊","這個話題我有興趣！",
];
const MENTION_REPLIES=["叫我嗎？我在！","欸欸，我在聽～","怎麼啦怎麼啦","收到！","哈哈被點名了"];
const AMBIENT=[
 ["npc1","今天天氣好好，窩在沙發上最舒服了 ☀️"],["npc2","有人聽到新的歌嗎？耳機借我聽一下"],
 ["npc3","我剛剛在書架找到一本好書 📚"],["npc4","年輕人就是有活力，我喝杯茶看你們玩"],
 ["npc1","沙發的抱枕越來越軟了"],["npc3","等一下來玩打鬧好不好？"],
 ["npc2","這間客廳的燈光真的很溫馨"],["npc4","預算表我先放一邊，聊聊天放鬆一下"],
];
let replyCooldown=false;
function npcReply(userText){
  if(ONLINE) return; /* 真人模式沒有假人物回話 */
  if(replyCooldown) return; replyCooldown=true;
  setTimeout(()=>replyCooldown=false,2500);
  const mentioned=chars.find(c=>!c.isMe&&!c.npcSlime
    &&userText.includes("@"+c.name));
  const c=mentioned||pick(chars.filter(x=>!x.isMe&&!x.npcSlime
    &&x.status!=="away"));
  if(!c) return;
  const delay=rand(900,2000);
  setTimeout(()=>{
    let text=mentioned?pick(MENTION_REPLIES):pick(REPLIES);
    if(/你好|嗨|哈囉|hi/i.test(userText)) text=pick(["嗨嗨！歡迎來大廳 👋","哈囉～坐啊坐啊","你好你好！"]);
    else if(/造型|生物|配件/.test(userText)) text="造型在上方「造型」可以換生物喔，我可愛嗎？";
    else if(/老闆|偽裝/.test(userText)) text="噓…偽裝在輸入框右邊外面那顆白色半透明圓鈕，按它或按 Esc 就變 Excel，再按 Esc 回來 🤫";
    else if(userText.includes("？")||userText.includes("?")) text=pick(["嗯…我覺得可以欸","好問題，我想想","當然好啊！","我投贊成票 🙋"]);
    const rm=addMsg(c.id,c.name,text); if(!rm._notified) SFX.recv();
    if(Math.random()<.4) wave(c);
  },450+delay);
}
function sendChat(text){
  text=text.trim().slice(0,120); if(!text) return false;
  /* 重新整理直達大廳、背景驗證還沒完成：先不送（文字留在
     輸入框），連線補上後再按一次送出，不假裝送成功 */
  if(ONLINE&&!entered) return false;
  const mid=ONLINE?newMsgId():null;
  /* s146 在房內：房內對話，只給同房的人看，走房頻道
     broadcast，不寫資料庫、不進大廳聊天 */
  if(roomChatKey){
    addRoomMsg("me",me.name,text,mid?{msg_id:mid}:null);
    SFX.send();
    if(ONLINE&&Net&&Net.sendRoomChat)
      Net.sendRoomChat({msg_id:mid,text});
    return true;
  }
  addMsg("me",me.name,text,false,mid?{msg_id:mid}:null); SFX.send();
  /* bubble reaches everyone via Broadcast (showBubble hook);
     the log line is stored in the messages table */
  if(ONLINE&&Net) Net.insertMsg({msg_id:mid,kind:"chat",text});
  else npcReply(text);
  return true;
}
$("#composer").addEventListener("submit",e=>{
  e.preventDefault();
  const inp=$("#chatInput");
  if(sendChat(inp.value)){ inp.value=""; saveChatSnapshot(); }
  inp.focus();
});
/* stickers: pick one and it sends immediately — big sticker in the
   log, big sticker bubble + expression over my head */
function sendSticker(def){
  if(!def) return false;
  if(ONLINE&&!entered) return false; /* 背景驗證中，連線後再送 */
  const mid=ONLINE?newMsgId():null;
  /* s146 房內貼圖：同房才看得到，不寫資料庫 */
  if(roomChatKey){
    addRoomMsg("me",me.name,def.label,
      mid?{sticker:def.id,msg_id:mid}:{sticker:def.id});
    SFX.send();
    if(ONLINE&&Net&&Net.sendRoomChat)
      Net.sendRoomChat({msg_id:mid,sticker:def.id,
        text:def.label});
    return true;
  }
  addMsg("me",me.name,def.label,false,
    mid?{sticker:def.id,msg_id:mid}:{sticker:def.id});
  SFX.send();
  if(ONLINE&&Net)
    Net.insertMsg({msg_id:mid,kind:"sticker",sticker:def.id,text:def.label});
  else npcReply(def.label);
  return true;
}
function setStickerOpen(open){
  const panel=$("#stickerPanel"), wrap=$("#stickerWrap"), btn=$("#stickerBtn");
  if(!panel||!wrap||!btn) return;
  panel.classList.toggle("open",open);
  wrap.classList.toggle("open",open);
  btn.setAttribute("aria-expanded",open?"true":"false");
}
(function(){
  const grid=$("#stickerGrid"), btn=$("#stickerBtn"), panel=$("#stickerPanel");
  if(!grid||!btn||!panel) return;
  grid.innerHTML=STICKERS.map(s=>
    '<button type="button" class="sticker-opt" data-sticker="'+s.id+'" '
    +'style="--sb:'+s.bg+'" aria-label="送出貼圖：'+s.label+'">'
    +'<span class="se stk-'+s.id+'">'+s.emo+"</span></button>"
  ).join("");
  $$("#stickerGrid [data-sticker]").forEach(b=>b.onclick=e=>{
    e.stopPropagation();
    if(sendSticker(stickerById(b.dataset.sticker))){
      setStickerOpen(false);
      $("#chatInput").focus();
    }
  });
  btn.onclick=e=>{ e.stopPropagation();
    const open=!panel.classList.contains("open");
    if(open){ setStatusOpen(false); setHelpOpen(false); }
    setStickerOpen(open); SFX.pop(); };
  onDocument("click",e=>{
    if(!panel.contains(e.target)&&!btn.contains(e.target))
      setStickerOpen(false);
  });
})();
/* key help: button beside the input, white card above the composer;
   click outside / the button again / Esc closes it, input stays usable */
function setHelpOpen(open){
  const panel=$("#helpPanel"), wrap=$("#helpWrap"), btn=$("#helpBtn");
  if(!panel||!wrap||!btn) return;
  panel.classList.toggle("open",open);
  wrap.classList.toggle("open",open);
  btn.setAttribute("aria-expanded",open?"true":"false");
}
(function(){
  const btn=$("#helpBtn"), panel=$("#helpPanel"), close=$("#helpClose");
  if(!btn||!panel) return;
  btn.onclick=e=>{ e.stopPropagation();
    const open=!panel.classList.contains("open");
    if(open){ setStickerOpen(false); setStatusOpen(false); }
    setHelpOpen(open); SFX.pop(); };
  if(close) close.onclick=e=>{ e.stopPropagation(); setHelpOpen(false); };
  onDocument("click",e=>{
    if(!panel.contains(e.target)&&!btn.contains(e.target))
      setHelpOpen(false);
  });
})();
/* ---------- hidden online list + my-status button ---------- */
let onlinePinned=false;
function setOnlineOpen(open){
  const w=$("#onlineWrap"); if(!w) return;
  /* s151 開名單先向後端重抓好友／邀請，看到的是
     最新狀態（廣播與輪詢之外再保底一次） */
  if(open&&typeof refreshFriends==="function") refreshFriends();
  w.classList.toggle("open",open);
  $("#onlineToggle").setAttribute("aria-expanded",open?"true":"false");
}
function closeOnline(){ onlinePinned=false; setOnlineOpen(false); }
(function(){
  const wrap=$("#onlineWrap"), btn=$("#onlineToggle");
  if(!wrap||!btn) return;
  wrap.addEventListener("mouseenter",()=>setOnlineOpen(true));
  wrap.addEventListener("mouseleave",()=>{ if(!onlinePinned) setOnlineOpen(false); });
  btn.onclick=e=>{ e.stopPropagation();
    onlinePinned=!onlinePinned; setOnlineOpen(onlinePinned); SFX.pop(); };
  onDocument("click",e=>{
    if(!wrap.contains(e.target)) closeOnline();
  });
})();
function refreshStatusBtn(){
  const d=STATUS_DEFS[myStatus], btn=$("#statusBtn"); if(!btn) return;
  btn.innerHTML=statusIconHTML(myStatus)
    +'<span class="status-label">'+d.label+'</span>';
  btn.title="我的狀態："+d.label+"（點選變更）";
  btn.setAttribute("aria-label","我的狀態："+d.label+"，點選變更");
  const menu=$("#statusMenu");
  if(menu){
    menu.innerHTML=Object.keys(STATUS_DEFS).map(k=>{
      const s=STATUS_DEFS[k];
      return '<button type="button" role="menuitemradio" aria-checked="'+(k===myStatus)
        +'" class="status-opt'+(k===myStatus?" sel":"")+'" data-status="'+k+'">'
        +statusIconHTML(k)+s.label
        +'<span class="chk"><i data-lucide="check"></i></span></button>';
    }).join("");
    $$("#statusMenu .status-opt").forEach(b=>b.onclick=e=>{
      e.stopPropagation(); setMyStatus(b.dataset.status);
    });
  }
  refreshIcons();
}
function setStatusOpen(open){
  const w=$("#statusWrap"); if(!w) return;
  w.classList.toggle("open",open);
  $("#statusBtn").setAttribute("aria-expanded",open?"true":"false");
}
/* Status-change system notice: centred grey text in the chat log
   (「暱稱切換為「⌨️ 工作中」」), not a chat bubble. Everyone — including
   myself — is shown by nickname, never 「你」, so the live notice matches
   the history record. One shared path for my own switch, other
   characters, and a future Supabase presence update
   (BackendAdapter.onStatusChange). */
function notifyStatusChange(c,key,extra){
  if(!c||!STATUS_DEFS[key]) return null;
  const d=STATUS_DEFS[key];
  const m=addMsg("sys",c.name,c.name+"切換為「"+d.emoji+" "+d.label+"」",true,
    Object.assign({sysKind:"status",status:key,actorId:c.id},extra||{}));
  return m;
}
function applyStatusChange(c,key,extra){
  key=STATUS_DEFS[key]?key:STATUS_ALIAS[key];
  if(!c||!key) return false;
  if(normStatus(c.status)===key) return false; /* same status: no repeat notice */
  c.status=key;
  if(c.isMe){ myStatus=key; refreshStatusBtn(); }
  renderOnline(); /* online list text + name-tag icon */
  notifyStatusChange(c,key,extra);
  return true;
}
BackendAdapter.onStatusChange=function(id,key){
  return applyStatusChange(typeof id==="object"?id:charById(id),key);
};
function setMyStatus(key){
  if(!STATUS_DEFS[key]) return;
  const mid=ONLINE?newMsgId():null;
  const changed=applyStatusChange(me,key,mid?{msg_id:mid}:null);
  setStatusOpen(false); SFX.pop();
  if(changed){
    showBubble(me,STATUS_DEFS[key].emoji+" "+STATUS_DEFS[key].label,1600);
    syncMemberProfile(); /* 身分證登入者：狀態存回身分證 */
    if(ONLINE&&Net&&entered){
      Net.trackPresence(); /* 在線名單／名牌狀態即時更新 */
      Net.insertMsg({msg_id:mid,kind:"status",status:key,
        text:me.name+"切換為「"+STATUS_DEFS[key].emoji+" "
          +STATUS_DEFS[key].label+"」"});
    }
  }
}
(function(){
  const wrap=$("#statusWrap"), btn=$("#statusBtn");
  if(!wrap||!btn) return;
  btn.onclick=e=>{ e.stopPropagation();
    if(!wrap.classList.contains("open")){ setStickerOpen(false); setHelpOpen(false); }
    setStatusOpen(!wrap.classList.contains("open")); SFX.pop(); };
  onDocument("click",e=>{
    if(!wrap.contains(e.target)) setStatusOpen(false);
  });
  refreshStatusBtn();
})();
/* Simulated characters never walk around on their own: they stay exactly
   where they spawned, where the user put them down, or where an attack
   knocked / threw them. Only idle life remains — blinking, breathing,
   expressions and the occasional chat line below. */
setInterval(()=>{
  if(ONLINE||!entered||inPersonalRoom()||appDoc().hidden
     ||Math.random()<.45) return;
  const [id,text]=pick(AMBIENT); const c=charById(id);
  setTimeout(()=>{ const am=addMsg(id,c.name,text);
    if(!am._notified) SFX.recv(); },rand(1100,1900));
},26000);
