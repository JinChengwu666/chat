/* 聊聊基地 — app-boot.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* 重新整理直接回大廳、不要任何跳轉頁面：頁面還沒畫出來前
   先看有沒有存下的登入狀態——勾「記住我」存在 localStorage
   （關閉瀏覽器後下次開啟還在），沒勾存在 sessionStorage
   （只限同一個分頁，關閉分頁／瀏覽器就清除）。有就掛上
   html.hall-boot 藏起登入口，首繪直接是大廳畫面（主程式
   用快照先畫自己與場景，聊天／在線連線完成後補上），
   通行證在背景驗證；驗證失敗／過期才回登入口提示。
   沒有存下的登入就照常直接顯示登入口。判斷條件與
   readSavedLogin() 相同。安全計時器是保險：主程式萬一
   沒跑起來，20 秒後自動拿掉 class 回到登入口。 */
(function(){
  function saved(store,key){
    try{
      var v=JSON.parse(store.getItem(key)||"null");
      return (v&&v.refresh_token&&/^[A-Z]$/.test(v.letter||""))
        ?v.letter:null;
    }catch(e){ return null; }
  }
  /* 本分頁被同身分證的新登入踢下線過（lobby_kicked）：
     不直達大廳，首繪就是登入口＋提示，不自動登入搶回 */
  var kickedLetter=null;
  try{
    var kv=JSON.parse(sessionStorage.getItem("lobby_kicked")||"null");
    if(kv&&/^[A-Z]$/.test(kv.letter||"")) kickedLetter=kv.letter;
  }catch(e){}
  var bootLetter=saved(sessionStorage,"lobby_session")
    ||saved(localStorage,"lobby_remember");
  if(bootLetter&&bootLetter!==kickedLetter){
    document.documentElement.classList.add("hall-boot");
    window.__hallBootTimer=setTimeout(function(){
      document.documentElement.classList.remove("hall-boot");
    },20000);
  }
})();
/* 重新整理快捷鍵明確接手：F5、Ctrl+R（Mac 為 Cmd+R）、Ctrl+Shift+R。
   原本沒有任何處理器攔截這些鍵，但在 PWA 獨立視窗／內嵌環境裡，
   瀏覽器不一定把 F5／Ctrl+R 綁成重新整理，按了會毫無反應。
   這段放在最前面、用捕獲階段註冊：不論在登入口、大廳、Excel
   偽裝畫面，或焦點在輸入框打字時，都能正常重新整理；
   其他按鍵（Z/X/C/V、方向鍵、空白、Esc 與一般打字）
   完全不碰，行為維持原樣。 */
(function(){
  var reloading=false;
  document.addEventListener("keydown",function(e){
    var key=(e.key||"").toLowerCase();
    var isF5=(e.key==="F5"||e.code==="F5")&&!e.altKey&&!e.metaKey;
    var isReloadCombo=(e.ctrlKey||e.metaKey)&&!e.altKey&&key==="r";
    if(!isF5&&!isReloadCombo) return;
    e.preventDefault();
    e.stopPropagation();
    if(reloading||e.repeat) return;
    reloading=true;
    /* Ctrl+Shift+R／Ctrl+F5 盡量繞過快取（不支援的瀏覽器會忽略參數、
       照常重新整理）；其餘一般重新整理。 */
    var hard=!!(e.shiftKey||(isF5&&e.ctrlKey));
    try{ location.reload(hard); }
    catch(err){ location.reload(); }
  },true);
})();
/* 新版自動更新刷進來時網址會帶 ?_upd=<版本指紋>（繞過瀏覽器
   快取、確保拿到新版 HTML）。先記下指紋供主程式防迴圈
   （同一版只刷一次），再把參數從網址列清掉，其他參數與
   #hash 原樣保留。 */
(function(){
  try{
    var u=new URL(location.href);
    var v=u.searchParams.get("_upd");
    if(v){
      window.__updAttempted=v;
      u.searchParams.delete("_upd");
      history.replaceState(null,"",u.pathname+u.search+u.hash);
    }
  }catch(e){}
})();
/* 自動更新重載不閃：app-update 重載前把場景畫布截圖存
   sessionStorage，index 解析時同步蓋回場景（#updSnapshot，
   工具列／聊天／名牌照常在它上層先畫）。這裡首繪前先掛
   html.upd-restore 深色底（防白閃），等場景素材全部載好
   且畫布已建、至少保留 0.4 秒後淡出截圖，露出同位置的
   即時場景；素材卡住最多保留 9 秒就淡出，不擋畫面。
   截圖只在同分頁 sessionStorage，淡出即清除。 */
(function(){
  var KEY="lobby_upd_snapshot";
  function fresh(){
    try{
      var s=JSON.parse(sessionStorage.getItem(KEY)||"null");
      return !!(s&&s.img&&Date.now()-s.at<60000);
    }catch(e){ return false; }
  }
  if(!fresh()){
    try{ sessionStorage.removeItem(KEY); }catch(e){}
    return;
  }
  document.documentElement.classList.add("upd-restore");
  var started=Date.now();
  function done(){
    try{ sessionStorage.removeItem(KEY); }catch(e){}
    document.documentElement.classList.remove("upd-restore");
    var el=document.getElementById("updSnapshot");
    if(!el) return;
    if(window.matchMedia
      &&matchMedia("(prefers-reduced-motion: reduce)").matches)
      el.style.transitionDuration="0s";
    el.style.opacity="0";
    setTimeout(function(){ el.remove(); },550);
  }
  function poll(){
    var ready=false;
    try{
      ready=!!(document.querySelector(".scene-px")
        &&window.__pixel&&window.__pixel.assetsReady
        &&window.__pixel.assetsReady());
    }catch(e){}
    if((ready&&Date.now()-started>400)
      ||Date.now()-started>9000){ done(); return; }
    setTimeout(poll,200);
  }
  if(document.readyState==="loading")
    document.addEventListener("DOMContentLoaded",poll);
  else poll();
})();
