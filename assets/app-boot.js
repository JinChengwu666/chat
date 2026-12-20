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
/* 重載前保留最後畫面（手動重新整理／瀏覽器重整鈕／
   新版自動更新共用）：把場景畫布（場景＋人物都在畫布上）
   截成 JPEG 存同分頁 sessionStorage，新頁解析時同步蓋回
   場景（index 內 #updSnapshot），等新頁場景素材載好且
   已畫出完整畫面才淡出，中間場景與人物不消失再出現。
   同時把聊天內容／捲動／輸入草稿（app-chat 的
   saveChatSnapshot）與人物位置／視角／所在房間
   （app-room 的 saveRoomScene）一起存下，新頁原樣還原
   不跳。登入口／Excel 偽裝／背景分頁不截（偽裝中絕不
   把大廳畫面存下來），並清掉舊截圖免得蓋錯畫面；
   浮動小視窗的畫布不在本文件，由 app-float 明確傳入。 */
(function(){
  var KEY="lobby_upd_snapshot", lastCap=0;
  window.__captureReloadSnapshot=function(explicitCanvas){
    try{
      var now=Date.now();
      if(now-lastCap<800) return true; /* F5 擷取後 pagehide 不重截 */
      var cv=explicitCanvas||document.querySelector(".scene-px");
      var doc=(cv&&cv.ownerDocument)||document;
      var entry=doc.getElementById("entryOverlay");
      var excel=doc.getElementById("excel");
      var pip=document.getElementById("pipPlaceholder");
      if(document.hidden||!cv||!cv.width||!cv.height
        ||(entry&&entry.classList.contains("show"))
        ||(excel&&excel.classList.contains("show"))
        ||(!explicitCanvas&&pip&&pip.classList.contains("show"))){
        sessionStorage.removeItem(KEY);
        return false;
      }
      var scale=Math.min(1,1600/cv.width);
      var c=document.createElement("canvas");
      c.width=Math.max(1,Math.round(cv.width*scale));
      c.height=Math.max(1,Math.round(cv.height*scale));
      c.getContext("2d").drawImage(cv,0,0,c.width,c.height);
      sessionStorage.setItem(KEY,JSON.stringify({
        img:c.toDataURL("image/jpeg",0.78),at:now,
        w:cv.clientWidth||window.innerWidth,
        h:cv.clientHeight||window.innerHeight}));
      lastCap=now;
      return true;
    }catch(e){ return false; }
  };
  /* 瀏覽器重整鈕／網址列重載／下拉重新整理都走 pagehide：
     擷取場景截圖＋聊天／草稿／捲動＋人物位置／視角 */
  window.addEventListener("pagehide",function(){
    try{ if(typeof saveChatSnapshot==="function")
      saveChatSnapshot(); }catch(e){}
    try{ if(typeof saveRoomScene==="function")
      saveRoomScene(); }catch(e){}
    window.__captureReloadSnapshot();
  });
  /* bfcache 還原不是重載、畫面本來就還在：清掉截圖，
     免得之後真的重載時蓋上過期畫面 */
  window.addEventListener("pageshow",function(e){
    if(e.persisted){
      try{ sessionStorage.removeItem(KEY); }catch(err){}
    }
  });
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
    /* 重載前先保留最後畫面＋聊天／草稿／捲動＋人物位置，
       新頁蓋上截圖等素材載好淡出，不閃（pagehide 也會
       再存一次當備援，截圖有去重不重截） */
    try{ if(typeof saveChatSnapshot==="function")
      saveChatSnapshot(); }catch(err){}
    try{ if(typeof saveRoomScene==="function")
      saveRoomScene(); }catch(err){}
    if(window.__captureReloadSnapshot)
      window.__captureReloadSnapshot();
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
/* 重載不閃（手動重新整理＋自動更新）：重載前截下的場景
   畫面存 sessionStorage，index 解析時同步蓋回場景
   （#updSnapshot，工具列／聊天／名牌照常在它上層先畫，
   聊天內容與草稿由 app-chat 快照還原）。這裡首繪前先掛
   html.upd-restore 深色底（防白閃），等新頁場景素材
   載好、畫布已實際畫出完整畫面（當前狀態底圖＋遮擋層
   ＋可見人物圖，app-pixel 的 sceneReady）、連線補上
   （他人人物 presence 同步，__hallConnected；等不到
   最多等 5 秒），至少保留 0.4 秒後才淡出截圖，露出
   同位置的即時場景；素材卡住最多保留 15 秒就淡出，
   不擋畫面。背景驗證失敗回登入口就立刻淡出，不把
   大廳截圖留在入口後面。截圖只在同分頁
   sessionStorage，淡出即清除。 */
(function(){
  var KEY="lobby_upd_snapshot";
  function fresh(){
    try{
      var s=JSON.parse(sessionStorage.getItem(KEY)||"null");
      return !!(s&&s.img&&String(s.img).indexOf("data:image/")===0
        &&Date.now()-s.at<60000);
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
    var el=document.getElementById("updSnapshot");
    if(!el){
      document.documentElement.classList.remove("upd-restore");
      return;
    }
    if(window.matchMedia
      &&matchMedia("(prefers-reduced-motion: reduce)").matches)
      el.style.transitionDuration="0s";
    el.style.opacity="0";
    setTimeout(function(){
      el.remove();
      document.documentElement.classList.remove("upd-restore");
    },550);
  }
  function poll(){
    var elapsed=Date.now()-started;
    var entry=document.getElementById("entryOverlay");
    if(entry&&entry.classList.contains("show")){ done(); return; }
    var ready=false;
    try{
      var px=window.__pixel;
      ready=!!(document.querySelector(".scene-px")&&px
        &&((px.sceneReady&&px.sceneReady())
          ||(px.assetsReady&&px.assetsReady())));
    }catch(e){}
    /* 連線補上才淡出，他人人物才不會先消失再出現；
       驗證／連線慢就最多等 5 秒，場景本身已載好 */
    var linked=!!window.__hallConnected||elapsed>5000;
    if((ready&&linked&&elapsed>400)
      ||elapsed>15000){ done(); return; }
    setTimeout(poll,120);
  }
  if(document.readyState==="loading")
    document.addEventListener("DOMContentLoaded",poll);
  else poll();
})();
