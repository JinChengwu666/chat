/* 聊聊基地 — app-init.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= init ================= */
buildExcel();
refreshSoundBtn();
/* 所有人都要用身分證登入（或申請一張），資料都在資料庫。
   有存下的登入狀態（記住我／同分頁）就直接呈現大廳、
   背景驗證，不出現登入口或任何跳轉頁面；沒有才顯示
   登入口。 */
const savedBoot=ONLINE?readSavedLogin():null;
/* 本分頁先前被同身分證的新登入踢下線：重新整理／
   自動更新重載停在登入口提示，不自動登入回去搶；
   要回來就手動打身分證（新主張踢掉對方）。 */
const kickedBoot=savedBoot?readKickedFlag():null;
/* 重載保留聊天：letter 對上且沒被踢，首繪就把聊天
   內容／捲動／草稿／面板開合原樣畫回來，不等後端
   歷史載入，聊天不閃不跳（歷史之後去重合併） */
if(savedBoot&&!(kickedBoot&&kickedBoot.letter===savedBoot.letter))
  restoreChatSnapshot(savedBoot.letter);
messages.forEach(m=>renderMsg(m,{noScroll:true}));
applyChatScrollRestore();
refreshNotifyUnread();
renderOnline();
refreshLabels();
if(savedBoot&&kickedBoot&&kickedBoot.letter===savedBoot.letter){
  endHallBoot();
  refreshEntry();
  $("#entryOverlay").classList.add("show");
  entryNote("你的身分證已在另一個地方登入，這邊先下線了，請重新登入。");
}else if(savedBoot){
  showProvisionalHall(savedBoot);
  trySavedLogin(savedBoot);
}else{
  endHallBoot(); /* 保險：<head> 誤判也露出登入口 */
  refreshEntry();
  $("#entryOverlay").classList.add("show");
}
/* 直達大廳時場景立刻建好（快照的自己一起畫出來）；
   登入口時維持首繪後再建，入口先可用。 */
if(provisionalHall){ initScene(); refreshLabels(); updateLabels(); }
else setTimeout(()=>{ initScene(); refreshLabels(); },40);
restoreDraftFocus(); /* 草稿焦點／游標最後套，不被場景搶走 */
/* small handle for manual verification of pan / zoom / support behaviour */
window.__lobby={chars,me,pan,supportAt,collidesAt,findPath,goStand,walkBesideSurface,walkTo,
  inPersonalRoom,enterPersonalRoom,exitPersonalRoom,enterVisitRoom,isVisitingRoom,
  toggleRoomLock,roomLockedFor,get myRoomLocked(){ return myRoomLocked; },
  get roomMode(){ return roomMode; },
  serializePersonalRoomState,presenceRoomValue,sceneRoomValue,
  tryAttack,nearestTarget,projectiles,get atkChase(){return atkChase;},setMyStatus,
  startFollow,cancelFollow,get followTarget(){return followTarget;},
  applyStatusChange,notifyStatusChange,
  nearestFloorSpot,isFloorSpot,floorBlockedAt,onPlacedSurface,dropChar,jump,resetView,setZoomAt,keysDown,
  get zoom(){return zoom;},get viewTilt(){return viewTilt;},get S(){return S;},get ox(){return ox;},get oy(){return oy;},
  project:(x,y,z)=>P(x,y,z),SURFACES,buildCharRig,ensureCharRig,
  get threeScene(){return threeScene;},get renderer(){return renderer;}};
onDocument("pointerdown",()=>ac(),{once:true});

