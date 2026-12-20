/* 聊聊基地 — app-ui.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= UI actions ================= */
function hidePops(){
  $$(".pop").forEach(p=>p.classList.remove("show"));
  /* s142 離開參觀選單被點外面／Esc 關掉時，展開狀態跟著收 */
  const lb=$("#myRoomBtn");
  if(lb) lb.setAttribute("aria-expanded","false");
  /* 道具暗底面板的選取狀態也一起清掉（app-panels.js 定義） */
  if(typeof hideItemPop==="function") hideItemPop();
}
function placePop(pop,x,y){
  pop.classList.add("show");
  const w=pop.offsetWidth,h=pop.offsetHeight;
  const vw=appWin().innerWidth, vh=appWin().innerHeight;
  pop.style.left=clamp(x-w/2,8,Math.max(8,vw-w-8))+"px";
  pop.style.top=clamp(y-h-14,8,Math.max(8,vh-h-8))+"px";
}
onDocument("pointerdown",e=>{
  if(!e.target.closest(".pop")) hidePops();
});
/* s150 全站鎖右鍵：瀏覽器原生右鍵選單（上一頁、重新
   載入、另存新檔、檢查等）一律不出現，空白處、面板、
   輸入框都一樣。掛在 document 冒泡階段只 preventDefault、
   不 stopPropagation：場景右鍵（人物選單含跟隨／請離、
   NPC 抓獲／賭博、盆栽澆水、留言簿）與背包道具右鍵
   等遊戲自訂處理器先照常跑完開選單，之後才擋下原生
   選單，兩者不會同時跳出。onDocument 會同步掛到浮動
   子母畫面文件，浮動時一樣鎖。 */
onDocument("contextmenu",e=>{
  e.preventDefault();
});
function openPersonPop(c,x,y){
  selectedChar=c;
  const isNpc=!!c.npcSlime;
  $("#personName").textContent=isNpc?c.name+" · NPC"
    :c.isMe?c.name+"（我）":c.name+" · "+STATUS_TXT[c.status];
  const nb=$("#npcInteractBtn");
  if(nb){
    nb.style.display=isNpc?"":"none";
    if(isNpc&&typeof npcInteractionState==="function"){
      const st=npcInteractionState(c);
      $("#npcInteractLabel").textContent=st.label;
      nb.disabled=!!st.disabled;
    }
  }
  const fb=$("#followBtn");
  if(fb){
    fb.style.display=(c.isMe||isNpc)?"none":"";
    $("#followLabel").textContent=
      followTarget===c?"跟隨中（點選取消）":"跟隨";
  }
  /* s150 請離：只有房主在自己房間右鍵同房訪客才顯示，
     不能請離自己／NPC／不在房裡的人（app-room 判定） */
  const kb=$("#kickGuestBtn");
  if(kb){
    const showKick=typeof canKickGuest==="function"
      &&canKickGuest(c);
    kb.hidden=!showKick;
    kb.style.display=showKick?"":"none";
  }
  /* s151 好友：右鍵真人夥伴顯示加好友／接受邀請／
     解除好友（app-friends friendPopState 判定文字），
     自己與 NPC 不顯示；全站鎖右鍵不變，自訂選單照常 */
  const fbtn=$("#friendPopBtn");
  if(fbtn){
    const fst=(typeof friendPopState==="function")
      ?friendPopState(c):null;
    fbtn.hidden=!fst;
    fbtn.style.display=fst?"":"none";
    if(fst){
      fbtn.innerHTML='<i data-lucide="'+fst.icon+'"></i>'
        +'<span id="friendPopLabel">'+fst.label+"</span>";
      refreshIcons();
    }
  }
  const ag=$("#atkGrid");
  if(ag) ag.style.display=(c.isMe||isNpc)?"none":"";
  placePop($("#personPop"),x,y);
}
$$("#personPop [data-pact]").forEach(b=>b.onclick=()=>{
  const c=selectedChar; hidePops(); if(!c) return;
  const act=b.dataset.pact;
  if(act==="npc-interact"){
    if(typeof npcInteract==="function") npcInteract(c);
  }
  else if(act==="kick-guest"){
    if(typeof kickRoomGuest==="function") kickRoomGuest(c);
  }
  else if(act==="friend"){
    if(typeof friendPopAction==="function") friendPopAction(c);
  }
  else if(act.indexOf("atk-")===0){ tryAttack(act.slice(4),c); }
  else if(act==="follow"){
    if(followTarget===c){ cancelFollow(true);
      showBubble(me,"不跟了，休息一下",1300); }
    else startFollow(c);
    SFX.pop();
  }
});
$("#soundBtn").onclick=()=>{ soundOn=!soundOn; store.set("sound",soundOn);
  refreshSoundBtn(); if(soundOn){ ac(); SFX.pop(); } };
/* my status is set from the status button in the composer (above) */

/* ---------- connection indicator ----------
   One shared setConnectionState() drives the scene title chip and the
   hidden online-list pill together: dot colour, pulse speed and wording
   always change as a set. Browser online/offline events feed it now; a
   future Supabase Realtime channel maps its status through the same call
   (BackendAdapter.onChannelStatus). */
const CONN_STATES={
  local:{dot:"conn-green",text:"本機 demo"},
  connecting:{dot:"conn-yellow",text:"連線中"},
  connected:{dot:"conn-green",text:"連線中"},
  reconnecting:{dot:"conn-yellow",text:"重新連線中"},
  interrupted:{dot:"conn-yellow",text:"連線中斷，重新連線中"},
  failed:{dot:"conn-red",text:"連線失敗"},
};
let connState="connecting", connToastTimer=null, connRecoverTimer=null;
function connToast(msg,kind,ms){
  const el=$("#connToast"); if(!el) return;
  el.textContent=msg;
  el.className="show"+(kind?" "+kind:"");
  clearTimeout(connToastTimer);
  connToastTimer=setTimeout(()=>{ el.classList.remove("show"); },ms||3600);
}
function setConnectionState(state,opts){
  if(!CONN_STATES[state]) return;
  const prev=connState; connState=state;
  const def=CONN_STATES[state];
  $$(".conn-dot").forEach(d=>{
    d.classList.remove("conn-green","conn-yellow","conn-red");
    d.classList.add(def.dot);
  });
  const chip=$(".chip");
  if(chip){ chip.dataset.conn=state;
    const t=chip.querySelector(".conn-txt"); if(t) t.textContent=def.text; }
  if(opts&&opts.toast) connToast(opts.toast,opts.kind,opts.ms);
  else if(state==="interrupted"&&prev!=="interrupted")
    connToast("連線中斷，重新連線中…","warn");
  else if(state==="failed"&&prev!=="failed")
    connToast("連線失敗，請檢查網路","err",5200);
  else if(state==="connected"&&(prev==="failed"||prev==="interrupted"||prev==="reconnecting"))
    connToast("連線已恢復");
}
BackendAdapter.setConnectionState=setConnectionState;
BackendAdapter.onChannelStatus=function(status){
  if(status==="SUBSCRIBED") setConnectionState("connected");
  else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT") setConnectionState("interrupted");
  else if(status==="CLOSED") setConnectionState("failed");
  else setConnectionState("connecting");
};
window.addEventListener("offline",()=>{
  if(!ONLINE) return; /* demo 不連後端，斷網也不算連線失敗 */
  clearTimeout(connRecoverTimer);
  setConnectionState("failed");
});
window.addEventListener("online",()=>{
  if(!ONLINE){ setConnectionState("local"); return; }
  setConnectionState("reconnecting");
  clearTimeout(connRecoverTimer);
  /* online mode: the Supabase channel itself reports SUBSCRIBED */
});
/* demo（未填 Supabase）顯示「本機 demo」綠燈，不誤報連線失敗；
   真人模式才由 channel 狀態驅動黃/綠/黃/紅 */
setConnectionState(!ONLINE?"local"
  :(navigator.onLine===false?"failed":"connecting"));
/* chat panel collapse / expand (floating overlay over the full-bleed hall) */
function setChatOpen(open){
  const app=$("#app");
  app.classList.toggle("chat-collapsed",!open);
  const t=$("#chatToggle");
  t.classList.toggle("on",open);
  t.setAttribute("aria-expanded",open?"true":"false");
  if(open) clearUnread();
  computeView._m=null; /* re-measure overlays for the new layout */
  const from=chatOpen, to=open?1:0, t0=performance.now();
  appWin().cancelAnimationFrame(setChatOpen._raf);
  (function step(){
    const p=clamp((performance.now()-t0)/450,0,1), e=1-Math.pow(1-p,2);
    chatOpen=from+(to-from)*e;
    if(p<1) setChatOpen._raf=appWin().requestAnimationFrame(step);
  })();
}
$("#chatToggle").onclick=()=>{
  const opening=$("#app").classList.contains("chat-collapsed");
  setChatOpen(opening); SFX.pop(); /* 開聊天不影響鈴鐺開關 */
};
$("#chatCollapse").onclick=()=>{ setChatOpen(false); SFX.pop(); };
/* 浮動子母畫面：拖曳聊天面板上緣把手調整高度。往上拖面板
   變高、往下拖變矮，夾在合理上下限內（至少留上方大廳與
   工具列的空間）；每次移動即時清量測快取並 computeView，
   大廳重新 fit 到面板上方剩餘空間。把手只在浮動窄視窗
   顯示（CSS 控制），拖曳不碰輸入列與收合按鈕；鍵盤
   上下鍵也能微調。高度存在 --float-chat-h，拉寬成右側
   面板或回原頁都不受影響，回到窄浮動時維持調整後高度。 */
(function(){
  const handle=$("#chatResizeHandle"), chatEl=$("#chat");
  if(!handle||!chatEl) return;
  const MIN_H=170;
  const maxH=()=>Math.max(MIN_H,(wrap.clientHeight||640)-266);
  /* 266 = 面板底部到輸入列約 76 + 上方大廳至少約 190 */
  function setChatHeight(h){
    const nearBottom=msgsEl
      &&msgsEl.scrollHeight-msgsEl.scrollTop-msgsEl.clientHeight<60;
    chatEl.style.setProperty("--float-chat-h",
      Math.round(clamp(h,MIN_H,maxH()))+"px");
    computeView._m=null; /* 面板高度變了，立刻重新量測 fit */
    computeView();
    if(nearBottom) msgsEl.scrollTop=msgsEl.scrollHeight;
  }
  let drag=null;
  handle.addEventListener("pointerdown",e=>{
    if(e.button!==0&&e.pointerType==="mouse") return;
    e.preventDefault(); e.stopPropagation();
    drag={id:e.pointerId,startY:e.clientY,startH:chatEl.offsetHeight};
    try{ handle.setPointerCapture(e.pointerId); }catch(_){}
  });
  handle.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id) return;
    e.preventDefault();
    setChatHeight(drag.startH+(drag.startY-e.clientY));
  });
  const end=e=>{
    if(drag&&e.pointerId===drag.id) drag=null;
  };
  handle.addEventListener("pointerup",end);
  handle.addEventListener("pointercancel",end);
  handle.addEventListener("keydown",e=>{
    if(e.key!=="ArrowUp"&&e.key!=="ArrowDown") return;
    e.preventDefault(); e.stopPropagation();
    setChatHeight(chatEl.offsetHeight+(e.key==="ArrowUp"?16:-16));
  });
})();
/* 「浮動」與通知鈴鐺互不影響：浮動 PiP 內沒有鈴鐺
   （回原頁靠關閉小視窗，或原分頁偽裝頁的「返回」），鈴鐺開著也能進浮動。 */

