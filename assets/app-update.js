/* 聊聊基地 — app-update.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= 新版自動更新 =================
   拆檔後檢查多檔：每約 5 秒對 index 與全部 assets/app-*
   樣式／程式檔各發一次 HEAD 輕量檢查（只拿標頭、不下載
   內文、不碰 Supabase；HEAD 拿不到版本標頭時退回 GET
   只讀標頭、立刻取消內文），任一檔的 ETag／Last-Modified／
   Content-Length 與載入時基準不同就是有新版——只改某個
   app-* 檔、沒動 index 也偵測得到。第一次檢查另外 GET
   一次 index 內文，比對裡面的 ?v= 版本戳與手上這頁載入
   的版本戳：瀏覽器快取拿到舊 index、伺服器已是新版時，
   靠版本戳不同立刻判定有新版（不把新版標頭誤記為基準）。
   推送改版時務必把 index 裡所有 ?v= 一起換新（見
   index.html 檔頭檔案地圖），版本戳同時負責繞過快取
   拿到新版 app-* 檔。請求帶
   cache:"no-store"＋時間戳參數，GitHub Pages 的
   max-age=600 快取擋不住檢查。先隔幾秒再確認一次仍是
   新版才成立（部署傳播中各節點版本不一時不誤刷；確認
   只要求「仍比載入版新」，不要求指紋逐字相同，避免
   CDN 各節點 ETag 寫法不同就永遠確認失敗）。檢查請求
   有 10 秒逾時，網路卡住不會把 checking／candidate
   鎖死到永遠不再檢查。
   有新版不立刻刷：等到安全時機——輸入框沒有未送出
   文字、造型／背包／個人資料／教學等面板與選單都
   關著、Excel 偽裝沒開、沒在移動／抓人／拖曳／跟隨
   ——且閒置滿 3 秒、安全狀態持續 0.5 秒，提示 0.5 秒後
   自動重新整理。鈴鐺通知開著不擋更新（偏好有存，刷完
   照舊）；浮動小視窗開著也不永久擋：改成閒置滿 60 秒
   才刷（刷完小視窗會關、大廳回原分頁，再按浮動即可），
   浮動視窗裡的操作一樣算活動、不會誤判閒置。
   背景分頁：遊戲迴圈在分頁隱藏時完全凍結，人物可能
   卡在走路／跟隨／攻擊狀態永遠不清，所以分頁隱藏時
   移動類狀態不擋更新（人不在這頁操作、位置本來就
   不存檔）；面板開著、聊天打到一半、Excel 偽裝仍擋。
   系統／他人訊息不產生任何使用者事件，不會重置
   閒置計時。背景計時器被 Chrome 節流到約
   每分鐘一次也沒關係：所有判定都用時間戳、任一個
   計時器醒來都會順手補做過期的檢查，隱藏中確認安全
   就直接刷、不等提示延遲。
   登入狀態本來就存在 localStorage／sessionStorage，
   刷完直接回原所在房間（大廳／個人房／參觀房）
   不用重登；造型等資料即時存雲端，
   不會丟。同一版本刷過一次就先停：指紋＋時間＋次數
   記在 sessionStorage 與網址 ?_upd= 參數（見 <head>），
   就算 CDN 還沒同步、刷完仍是舊版，也不會迴圈重刷；
   但若 10 分鐘後伺服器版本仍比手上這頁新（證明上次
   沒刷到新版），允許再試，同一版最多 3 次。檢查失敗
   （離線、標頭缺失）就安靜跳過，下次檢查再試，絕不因
   檢查出錯而誤刷。 */
(function(){
  if(!/^https?:$/.test(location.protocol)) return;
  const CHECK_MS=5000, IDLE_MS=3000, FLOAT_IDLE_MS=60000, SAFE_MS=500;
  const CONFIRM_MS=1000, TOAST_MS=500;
  const FETCH_TIMEOUT_MS=10000, RETRY_AFTER_MS=600000, MAX_ATTEMPTS=3;
  /* 受檢查的檔案：index 本身＋頁面上所有 app-* 樣式／程式
     （從 DOM 讀，不寫死清單，之後增減檔案自動跟上）。 */
  const INDEX_PATH=new URL(location.href).pathname;
  const APP_FILES=(()=>{ const seen=new Set(),out=[];
    document.querySelectorAll(
      'script[src*="assets/app-"],link[rel="stylesheet"][href*="assets/app-"]')
      .forEach(n=>{
        const raw=n.getAttribute("src")||n.getAttribute("href")||"";
        try{ const p=new URL(raw,location.href).pathname;
          if(!seen.has(p)){ seen.add(p); out.push(p); } }catch(e){}
      });
    return out; })();
  /* 手上這頁載入的版本戳（index 裡 app-* 網址的 ?v=） */
  const loadedVer=(()=>{ const n=document.querySelector(
      'script[src*="assets/app-"]');
    const m=n&&/[?&]v=([\w-]+)/.exec(n.getAttribute("src")||"");
    return m?m[1]:""; })();
  let baseSigs=null; /* pathname -> 標頭指紋，第一次檢查建立 */
  let firstNewSig=null; /* 第一次檢查就發現新版時的指紋（快取，
     免得冷卻期間每 5 秒重抓 index 內文比版本戳） */
  const baseLM=Date.parse(document.lastModified||"")||0;
  let pendingSig=null, candidateSig=null, candidateAt=0, safeSince=0;
  let reloading=false, toastShown=false, checking=false, lastCheck=0;
  let lastActivity=Date.now(), composing=false;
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
  /* 活動只認真人事件；onDocument 讓浮動小視窗裡的操作
     也算。系統／他人訊息不產生這些事件，不影響閒置。
     滑鼠移動／拖曳一定要算：舊清單只有 pointerdown，
     拖曳場景或移滑鼠想位置時只在按下那一刻重置，之後
     全是 pointermove 不計，3 秒就被誤判閒置被自動更新
     重載閃一下。pointermove 涵蓋滑鼠／觸控／
     筆，mousemove／touchmove 當舊瀏覽器備援；移動事件
     很密，200ms 內只記一次就夠（閒置門檻 3 秒）。 */
  ["pointerdown","pointermove","pointerup","mousemove",
   "touchstart","touchmove","keydown","keyup","wheel",
   "contextmenu","input"]
    .forEach(t=>onDocument(t,()=>{
      const now=Date.now();
      if(now-lastActivity>200) lastActivity=now;
    },{capture:true,passive:true}));
  onDocument("compositionstart",
    ()=>{ composing=true; lastActivity=Date.now(); },true);
  onDocument("compositionend",
    ()=>{ composing=false; lastActivity=Date.now(); },true);
  /* 組字中切走分頁／視窗失焦，compositionend 可能永遠
     不來，composing 卡住會永久擋更新，離開時先清掉。 */
  window.addEventListener("blur",()=>{ composing=false; });
  function busy(){
    if(floatOpening) return true; /* 開窗搬移中，短暫 */
    if(excelOpen()) return true; /* 偽裝中絕不刷出大廳 */
    /* 造型／個人資料／教學…；登入口在已進大廳時若殘留
       show 只是舊狀態，不擋（還沒進大廳時照擋，保護
       輸入中的登入資料）。 */
    if($$(".overlay.show").some(o=>o.id!=="entryOverlay"||!inHall()))
      return true;
    if($("#backpackOverlay.show,#helpPanel.open,#stickerPanel.open,"
      +".pop.show,#onlineWrap.open,#statusWrap.open")) return true;
    const ci=$("#chatInput");
    if(ci&&ci.value) return true; /* 打到一半未送出 */
    if(composing) return true;
    /* 以下移動類狀態只在畫面可見時擋：分頁隱藏時遊戲
       迴圈凍結，這些狀態永遠不會自己清掉（走路走到
       一半切分頁、跟隨中、被甩中…），若照擋，背景
       就永遠等不到更新。鈴鐺通知與浮動小視窗不在
       這裡擋（浮動改用較長閒置，見 tick）。 */
    if(away()) return false;
    if(sceneDrag||pinchState||activePointers.size>0) return true;
    if(Object.keys(keysDown).length) return true;
    if(joyVec&&Math.hypot(joyVec.x,joyVec.y)>.12) return true;
    if(atkChase||victimThrow||followTarget) return true;
    if(me&&(me.moving||me.state==="walk"||me.grabbed||me.thrownBy
      ||me.hop||me.falling||me.atkT>0)) return true;
    if(chars.some(c=>c.thrownBy===me)) return true; /* 正在甩人 */
    return false;
  }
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
  /* 伺服器上 index 裡的版本戳（第一次檢查才抓內文；
     之後靠各檔標頭變化判定，不必每 5 秒下載整頁）。 */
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
  /* 一次完整檢查：index＋全部 app-* 標頭（平行抓）。
     回 {sig, changed, first}；全部抓不到回 null 安靜跳過。
     changed 只在「與基準不同」或「第一次檢查就發現伺服器
     版本戳／index 修改時間比手上這頁新」時成立。 */
  async function fetchState(){
    const paths=[INDEX_PATH,...APP_FILES];
    const heads=await Promise.all(paths.map(fetchHeadSig));
    const sigs={}; let any=false;
    paths.forEach((p,i)=>{ if(heads[i]){ sigs[p]=heads[i].sig;
      any=true; } });
    if(!any) return null;
    const sig=hash(paths.map(p=>p+"="+(sigs[p]||"?")).join("|"));
    if(baseSigs===null){
      if(firstNewSig) return {sig:firstNewSig,changed:true};
      /* 第一次檢查：先確認伺服器是不是已經比手上這頁新。
         版本戳不同（快取拿到舊 index）或 index 修改時間
         明顯較新，都算有新版，且不把新版記為基準；
         否則把這次標頭記為基準，之後任一檔變化即新版。 */
      const serverVer=await fetchServerVer();
      const idx=heads[0];
      const newerThanDoc=!!(idx&&baseLM&&idx.lmMs>baseLM+1000);
      const verDiff=!!(serverVer&&loadedVer
        &&serverVer.split(",").indexOf(loadedVer)<0);
      if(newerThanDoc||verDiff){
        firstNewSig=hash(sig+"|"+(serverVer||""));
        return {sig:firstNewSig,changed:true};
      }
      baseSigs=sigs;
      return {sig,changed:false};
    }
    const changed=paths.some(p=>sigs[p]&&baseSigs[p]
      &&sigs[p]!==baseSigs[p]);
    return {sig,changed};
  }
  /* 這版刷過了嗎：刷過且還在冷卻期、或已達次數上限，
     就不重刷；冷卻過後伺服器仍比手上這頁新，代表上次
     沒拿到新版，允許再試（有次數上限，不會迴圈）。 */
  function attemptBlocked(v){
    if(!attempted.sig||attempted.sig!==v.sig) return false;
    if(attempted.count>=MAX_ATTEMPTS) return true;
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
          const v2=await fetchState();
          if(v2&&v2.changed&&!attemptBlocked(v2)){
            pendingSig=v2.sig; safeSince=0; toastShown=false;
          }
        }catch(e){}
        candidateSig=null;
      },CONFIRM_MS);
    }catch(e){}finally{ checking=false; }
  }
  /* 重載前保留畫面：截場景畫布（縮到寬 1280 的 JPEG）
     存 sessionStorage，新頁蓋回原位等素材載好淡出。
     浮動中（畫布在小視窗、重載回原分頁尺寸不同）、
     背景分頁、還沒進大廳就不截，靠深色首繪防白閃。 */
  function captureSnapshot(){
    try{
      if(away()||floatOpen()) return;
      if(typeof inHall!=="function"||!inHall()) return;
      const cv=appDoc().querySelector(".scene-px");
      if(!cv||!cv.width||!cv.height) return;
      const scale=Math.min(1,1280/cv.width);
      const c=document.createElement("canvas");
      c.width=Math.max(1,Math.round(cv.width*scale));
      c.height=Math.max(1,Math.round(cv.height*scale));
      c.getContext("2d").drawImage(cv,0,0,c.width,c.height);
      sessionStorage.setItem("lobby_upd_snapshot",
        JSON.stringify({img:c.toDataURL("image/jpeg",0.72),
          at:Date.now()}));
    }catch(e){}
  }
  function doReload(){
    reloading=true;
    captureSnapshot();
    /* 記下所在房間（個人房／參觀房含位置）：重載後還原，
       不跳回大廳；pagehide 也會再記一次當備援 */
    try{ if(typeof saveRoomScene==="function") saveRoomScene(); }
    catch(e){}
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
  function idleEnough(now){
    if(away()) return true; /* 人不在這頁，閒置成立 */
    const need=floatOpen()?FLOAT_IDLE_MS:IDLE_MS;
    return now-lastActivity>=need;
  }
  function tick(){
    const now=Date.now();
    /* 背景節流下任一個計時器醒來都順手補檢查，不靠
       單一 setInterval 準時。 */
    if(!pendingSig&&now-lastCheck>=CHECK_MS) check();
    if(!pendingSig||reloading) return;
    if(busy()||!idleEnough(now)){
      safeSince=0; toastShown=false; return;
    }
    if(!safeSince){ safeSince=now; return; }
    if(now-safeSince<SAFE_MS||toastShown) return;
    toastShown=true;
    if(away()){ doReload(); return; } /* 沒人在看，直接刷 */
    try{ connToast("有新版本，正在自動更新…","",4000); }catch(e){}
    setTimeout(()=>{
      if(reloading||!pendingSig) return;
      /* 提示期間有任何操作就取消這次，等下一個安全時機 */
      if(busy()||!idleEnough(Date.now())){
        safeSince=0; toastShown=false; return;
      }
      doReload();
    },TOAST_MS);
  }
  setTimeout(check,4000);
  setInterval(check,CHECK_MS);
  /* 判定間隔要夠密，閒置 3 秒＋安全 0.5 秒才不會被
     計時器粒度拖長（背景被節流時靠時間戳判定）。 */
  setInterval(tick,250);
  document.addEventListener("visibilitychange",()=>{
    composing=false;
    if(document.hidden) return;
    lastActivity=Date.now(); /* 回到分頁先給幾秒，不馬上刷 */
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("focus",()=>{
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("pageshow",()=>{
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
  window.addEventListener("online",()=>{
    if(Date.now()-lastCheck>CHECK_MS) check();
  });
})();
