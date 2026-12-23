/* 聊聊基地 — app-update.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= 新版提醒更新 =================
   判定新版只看版本戳、不看檔案標頭：每約 5 秒先對
   index 發一次 HEAD 輕量檢查，標頭沒變就結束；
   標頭變了（或第一次檢查）才抓 index 內文，比對
   裡面 app-* 網址的 ?v= 版本戳與手上這頁載入的
   版本戳——伺服器版本戳不同才是真的有新版。
   ETag／Last-Modified／Content-Length 在 CDN 各節點
   與壓縮方式之間本來就會浮動，舊版拿任一 app-*
   檔標頭變化當新版會誤跳「有新版本」按鈕（s100
   修正）；現在標頭浮動但版本戳相同只更新基準、
   不跳提示。推送改版務必把 index 裡所有 ?v=
   一起換新（同一組，見 index.html 檔頭檔案地圖），
   版本戳同時負責繞過快取拿到新版 app-* 檔。
   請求帶 cache:"no-store"＋時間戳參數，GitHub
   Pages 的 max-age=600 快取擋不住檢查。先隔幾秒
   再抓一次內文確認版本戳仍是新版才成立（部署
   傳播中各節點版本不一時不誤刷）。檢查請求有
   10 秒逾時，網路卡住不會把 checking／candidate
   鎖死。檢查失敗（離線、抓不到版本戳）就安靜
   跳過，下次再試，絕不因檢查出錯誤跳提示。
   有新版不自動重新整理：確認後跳出提示按鈕
   「有新版本，點我重整更新」，玩家自己點了才重整
   （重載前保留聊天內容／捲動／草稿／人物位置／
   視角，刷完原樣還原、舊畫面截圖蓋到新頁載入
   完成才淡出，不閃不跳；浮動小視窗中點按鈕一樣
   重整、大廳回原分頁，再按浮動即可）。沒點就一直
   留著提醒、不打斷操作，背景分頁也不會自己刷。
   登入狀態本來就存在 localStorage／sessionStorage，
   刷完直接回原所在房間不用重登；造型等資料即時
   存雲端，不會丟。同一版本刷過一次就先停：版本
   戳＋時間＋次數記在 sessionStorage 與網址 ?_upd=
   參數，就算 CDN 還沒同步、刷完仍是舊版，也不會
   反覆跳提示；但若 10 分鐘後伺服器版本戳仍比
   手上這頁新（證明上次沒刷到新版），允許再試，
   同一版最多 3 次。
   v1.2.1：朋友回報一般視窗 Z/X/V 仍無效、無痕才可以
   ——無痕拿到的是新版，一般視窗卡在舊版頁面（瀏覽器
   快取／分頁還原的舊 index），新版提醒又被「同一版
   刷過 3 次永久不再提醒」擋住，人就一直停在舊版。
   改為永遠不永久封鎖：刷過只冷卻 2 分鐘，伺服器版本
   仍比手上這頁新就再跳提示按鈕（仍不自動重整）；
   第一次檢查提前到載入後 1.5 秒，bfcache 還原
   （pageshow persisted）強制立刻檢查，卡舊版的頁面
   一回前景就跳更新提示。升版號本身也讓舊頁面的
   防迴圈紀錄（舊版本戳）失效、重新跳提示。 */
(function(){
  if(!/^https?:$/.test(location.protocol)) return;
  const CHECK_MS=5000; /* 閒置時每 5 秒檢查一次新版本 */
  const CONFIRM_MS=1000;
  const FETCH_TIMEOUT_MS=10000, RETRY_AFTER_MS=120000;
  const INDEX_PATH=new URL(location.href).pathname;
  /* 手上這頁載入的版本戳集合（index 裡全部 app-*
     網址的 ?v=，排序後以逗號串接；正常只有一組） */
  const loadedVers=(()=>{ const vers=new Set();
    document.querySelectorAll(
      'script[src*="assets/app-"],link[rel="stylesheet"][href*="assets/app-"]')
      .forEach(n=>{
        const raw=n.getAttribute("src")||n.getAttribute("href")||"";
        const m=/[?&]v=([\w-]+)/.exec(raw);
        if(m) vers.add(m[1]);
      });
    return [...vers].sort().join(","); })();
  let baseIndexSig=null; /* index 標頭指紋基準（只用來
     決定要不要抓內文比版本戳，不用來判定新版） */
  let lastServerVer=""; /* 上次抓到的伺服器版本戳 */
  let pendingSig=null, candidateSig=null, candidateAt=0;
  let reloading=false, checking=false, lastCheck=0, promptBtn=null;
  /* 已嘗試過的版本：{sig,at,count}。舊版只存指紋字串
     的格式也讀得懂（視為很久以前試過 1 次）。 */
  let attempted={sig:"",at:0,count:0};
  const normSig=s=>String(s||"").split("-")[0];
  if(window.__updAttempted)
    attempted={sig:normSig(window.__updAttempted),at:Date.now(),count:1};
  try{
    const s=sessionStorage.getItem("lobby_autoupd_done");
    if(s){
      const v=JSON.parse(s);
      if(v&&v.sig) attempted={sig:normSig(v.sig),
        at:+v.at||0,count:+v.count||1};
      else if(typeof v==="string"&&v)
        attempted={sig:normSig(v),at:0,count:1};
    }
  }catch(e){}
  const hash=str=>{
    let h=5381;
    for(let i=0;i<str.length;i++) h=((h<<5)+h+str.charCodeAt(i))>>>0;
    return h.toString(36);
  };
  const floatOpen=()=>!!(floatWin&&!floatWin.closed);
  /* 人不在大廳畫面前：大廳所在文件（浮動時是小視窗文件）
     隱藏。浮動開著時原分頁切走不算離開。 */
  const away=()=>{ try{ return !!appDoc().hidden; }catch(e){
    return !!document.hidden; } };
  /* 單一檔案的標頭指紋；拿不到回 null（該檔這次不判定，
     不因單檔檢查失敗誤判有新版）。 */
  async function fetchHeadSig(path){
    const url=new URL(path,location.href);
    url.searchParams.set("_updchk",Date.now().toString(36));
    for(const method of ["HEAD","GET"]){
      const ctrl=("AbortController" in window)
        ?new AbortController():null;
      const timer=ctrl?setTimeout(()=>{ try{ctrl.abort();}catch(e){} },
        FETCH_TIMEOUT_MS):0;
      try{
        const r=await fetch(url.href,{method,cache:"no-store",
          credentials:"same-origin",
          signal:ctrl?ctrl.signal:undefined});
        if(timer) clearTimeout(timer);
        if(method==="GET"&&r.body){
          try{ r.body.cancel(); }catch(e){} /* 只讀標頭 */
        }
        if(!r.ok) continue;
        const et=r.headers.get("etag")||"";
        const lm=r.headers.get("last-modified")||"";
        const len=r.headers.get("content-length")||"";
        if(!et&&!lm) continue; /* 沒有版本標記就不猜 */
        return {sig:hash(et+"|"+lm+"|"+len),
          lmMs:Date.parse(lm)||0};
      }catch(e){
        if(timer) clearTimeout(timer);
        /* HEAD 失敗／逾時就退回 GET 再試一次 */
      }
    }
    return null;
  }
  /* 伺服器上 index 裡的版本戳集合（index 標頭變了
     才抓內文，不必每 5 秒下載整頁）。 */
  async function fetchServerVer(){
    const url=new URL(INDEX_PATH,location.href);
    url.searchParams.set("_updchk",Date.now().toString(36));
    const ctrl=("AbortController" in window)
      ?new AbortController():null;
    const timer=ctrl?setTimeout(()=>{ try{ctrl.abort();}catch(e){} },
      FETCH_TIMEOUT_MS):0;
    try{
      const r=await fetch(url.href,{cache:"no-store",
        credentials:"same-origin",
        signal:ctrl?ctrl.signal:undefined});
      if(!r.ok) return null;
      const text=await r.text();
      const vers=new Set();
      const re=/assets\/app-[\w-]+\.(?:js|css)\?v=([\w-]+)/g;
      let m; while((m=re.exec(text))) vers.add(m[1]);
      return vers.size?[...vers].sort().join(","):null;
    }catch(e){ return null; }
    finally{ if(timer) clearTimeout(timer); }
  }
  /* 一次完整檢查：先 HEAD index，標頭與基準相同就
     沿用上次的伺服器版本戳判定（不抓內文）；標頭
     變了／第一次／強制確認時抓內文比版本戳。
     changed 只在伺服器版本戳與手上這頁不同時成立，
     標頭浮動（CDN 節點／壓縮差異）不會誤報。
     抓不到版本戳回 null 安靜跳過。 */
  async function fetchState(forceBody){
    if(!loadedVers) return null;
    const head=await fetchHeadSig(INDEX_PATH);
    if(!forceBody&&head&&baseIndexSig
        &&head.sig===baseIndexSig&&lastServerVer)
      return {sig:lastServerVer,
        changed:lastServerVer!==loadedVers};
    const serverVer=await fetchServerVer();
    if(!serverVer) return null;
    lastServerVer=serverVer;
    if(head) baseIndexSig=head.sig;
    return {sig:serverVer,changed:serverVer!==loadedVers};
  }
  /* 這版刷過了嗎：刷過且還在冷卻期就先不重跳提示；
     冷卻過後伺服器仍比手上這頁新，代表上次沒拿到
     新版，再跳提示讓玩家自己點。永遠不永久封鎖
     （v1.2.1：舊版刷滿 3 次就不再提醒，一般視窗
     卡舊版的人永遠等不到提示、只能開無痕）。提示
     只跳按鈕、不自動重整，不會迴圈刷頁。 */
  function attemptBlocked(v){
    if(!attempted.sig||attempted.sig!==v.sig) return false;
    return Date.now()-attempted.at<RETRY_AFTER_MS;
  }
  async function check(){
    if(checking||pendingSig||reloading) return;
    if(candidateSig){
      /* 確認計時器被節流／遺失時，候選不能無限期擋住
         之後的檢查，過期就放掉重來。 */
      if(Date.now()-candidateAt<120000) return;
      candidateSig=null;
    }
    checking=true; lastCheck=Date.now();
    try{
      const v=await fetchState();
      if(!v||!v.changed) return;
      if(attemptBlocked(v)) return; /* 這版刷過了，不迴圈 */
      candidateSig=v.sig; candidateAt=Date.now();
      setTimeout(async()=>{
        try{
          /* 確認時強制重抓內文，不沿用標頭快取判定 */
          const v2=await fetchState(true);
          if(v2&&v2.changed&&!attemptBlocked(v2)){
            pendingSig=v2.sig; showUpdatePrompt();
          }
        }catch(e){}
        candidateSig=null;
      },CONFIRM_MS);
    }catch(e){}finally{ checking=false; }
  }
  /* 新版提示按鈕：跳出來提醒玩家自己點重整，絕不自動
     重新整理。掛在 #app 裡，浮動小視窗搬移時跟著走；
     沒點就一直留著，不打斷聊天與操作。 */
  function showUpdatePrompt(){
    if(promptBtn||reloading) return;
    const btn=document.createElement("button");
    btn.type="button"; btn.id="updatePromptBtn";
    btn.textContent="✨ 有新版本，點我重整更新";
    btn.setAttribute("aria-label","有新版本，點我重整更新");
    btn.style.cssText="position:fixed;left:50%;top:64px;"
      +"transform:translateX(-50%);z-index:9999;"
      +"padding:11px 20px;border-radius:999px;border:2px solid #fff;"
      +"background:#F0732A;color:#fff;font-size:15px;font-weight:900;"
      +"letter-spacing:.5px;cursor:pointer;white-space:nowrap;"
      +"box-shadow:0 8px 24px rgba(0,0,0,.28);"
      +"user-select:none;-webkit-user-select:none;"
      +"-webkit-tap-highlight-color:transparent";
    btn.onclick=()=>{ if(!reloading) doReload(); };
    (document.getElementById("app")||document.body).appendChild(btn);
    promptBtn=btn;
  }
  function doReload(){
    reloading=true;
    /* 重載前保留最後畫面＋聊天內容／捲動／草稿＋人物
       位置／視角／所在房間：新頁截圖蓋到素材與連線
       載入完成才淡出，內容原樣還原不閃不跳。浮動中
       畫布在小視窗，明確傳入截圖（新頁 cover 覆蓋）；
       背景分頁／還沒進大廳由 app-boot 擷取邏輯擋下。
       pagehide 也會再存一次當備援。 */
    try{ if(typeof saveChatSnapshot==="function")
      saveChatSnapshot(); }catch(e){}
    try{ if(typeof saveRoomScene==="function") saveRoomScene(); }
    catch(e){}
    try{
      if(window.__captureReloadSnapshot){
        if(floatOpen()&&!away())
          window.__captureReloadSnapshot(
            appDoc().querySelector(".scene-px"));
        else if(!away()) window.__captureReloadSnapshot();
        else sessionStorage.removeItem("lobby_upd_snapshot");
      }
    }catch(e){}
    const count=(attempted.sig===pendingSig?attempted.count:0)+1;
    try{ sessionStorage.setItem("lobby_autoupd_done",
      JSON.stringify({sig:pendingSig,at:Date.now(),count})); }
    catch(e){}
    const url=new URL(location.href);
    /* 繞過快取拿新版；每次帶不同尾巴，重試時也不會
       命中上次那個網址的 CDN 快取。 */
    url.searchParams.set("_upd",
      pendingSig+"-"+Date.now().toString(36));
    location.replace(url.href);
  }
  function tick(){
    /* 背景節流下任一個計時器醒來都順手補檢查，不靠
       單一 setInterval 準時。只檢查、只跳提示按鈕，
       永遠不自動重新整理。 */
    if(!pendingSig&&Date.now()-lastCheck>=CHECK_MS) check();
  }
  setTimeout(check,1500);
  setInterval(check,CHECK_MS);
  setInterval(tick,1000);
  document.addEventListener("visibilitychange",()=>{
    if(document.hidden) return;
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("focus",()=>{
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("pageshow",e=>{
    /* bfcache 還原的是舊頁面本體（可能已是舊版），
       不等間隔、立刻檢查，卡舊版馬上跳更新提示 */
    if(e.persisted||Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("online",()=>{
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
})();
