/* 聊聊基地 — app-core.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= CONFIG（上線前改這裡） =================
   入口只有兩種方式：身分證登入／申請身分證，所有人都要有
     身分證，暱稱／造型／狀態都存資料庫。後端見 members-setup.sql。
   通關密語只在後端驗證（members-setup.sql 的 v_pass_hash），
     前端不放密語也不放雜湊，避免被離線猜測。要換密語：
     算出新密語的 SHA-256（小寫 hex）換掉 SQL 裡的
     v_pass_hash 並重跑，再把新密語告訴要進來的人
     （不要寫在網頁畫面上）。
   supabase.url / anonKey：Supabase 專案的 Project URL 與
     publishable key（公開金鑰，可以放在前端；secret /
     service_role key 絕對不要放進來）。兩格都填 = 真人連線
     模式：Presence 在線名單／狀態／造型、Broadcast 同步
     位置朝向／聊天泡泡／貼圖／表情／ZXCV 互動／抓放／
     跟隨目標、messages 表存聊天紀錄與狀態通知（最近 100 則）。
     任一空白 = 本機 demo 模式（假人物陪聊，不連任何後端）。
   資安升級後：登入／申請只經 Edge Function「member-auth」
     驗證身分證、拿到 Auth session（通行證），聊天紀錄與
     私有即時頻道只放行已核准會員，沒登入的人拿公開金鑰
     讀不到；沒有通行證就進不了大廳，也沒有舊路徑可退。
     通關密語送出申請時由後端驗證（並計入猜錯鎖定），
     前端不作任何預檢。鎖定步驟見 assets/README.md。 */
const CONFIG = {
  supabase: { url: "https://yogskwovfuusroplggvu.supabase.co", anonKey: "sb_publishable_xRA5hK_54psAMuk8m0j8pA_Wn_CowNs" },
};
const ONLINE = !!(CONFIG.supabase.url && CONFIG.supabase.anonKey);
let Net = null; /* Supabase 即時連線模組，定義在下方，ONLINE 時啟用 */
const BackendAdapter = {
  mode: ONLINE ? "supabase" : "local-simulation",
  client:null,
  async connect(){ if(ONLINE&&Net) return Net.connect(); return null; },
  send(){}, onMessage(){}, presence(){}
};
/* Lazy module loader: heavy optional modules load after entering the lobby,
   so the first screen stays fast. All files are local (assets/), no CDN. */
const _moduleCache={};
function loadModule(src){
  if(_moduleCache[src]) return _moduleCache[src];
  _moduleCache[src]=new Promise(resolve=>{
    const s=document.createElement("script"); s.src=src;
    s.onload=()=>resolve(true); s.onerror=()=>resolve(false);
    document.head.appendChild(s);
  });
  return _moduleCache[src];
}
const MODULES={ gsap:"bundled", lucide:"bundled", confetti:"bundled",
  tone:"lazy", nipplejs:"lazy", supabase:"packaged (loads only when configured)" };

/* ---- Supabase client（全站共用一個，含 Auth session）----
   4 個數字存雲端但加密（members.pin_cipher，member-auth
   以伺服器金鑰 AES-GCM 加密，見 assets/pin-cloud.sql），
   本機不存明碼：登入後經 member-auth 解密取回、只放
   記憶體供個人資料卡整組顯示，不進 presence/broadcast/
   聊天訊息。登入狀態（通行證
   access/refresh token＋暱稱／造型／狀態快照）依「記住我」
   存兩個地方之一，重新整理／強制更新都直接回
   原所在房間（大廳／個人房／參觀房）、
   背景驗證通行證，不出現跳轉頁面：
   勾記住我 → localStorage，關閉瀏覽器後下次開啟還在；
   沒勾 → sessionStorage，只限同一個分頁，關閉分頁／
   瀏覽器就清除，下次開啟要重新登入。
   登出／通行證失效時兩種都清掉；被同身分證的新登入
   踢下線時保留贏家的記住我（見 clearSavedLoginForKick）。
   authSession 是 member-auth 函數發的通行證。 */
let sbClient=null, sbClientPromise=null, authSession=null;
const REMEMBER_KEY="lobby_remember"; /* localStorage：記住我 */
const SESSION_KEY="lobby_session";   /* sessionStorage：同分頁 */
let savedLoginStore=null; /* "local" | "session" | null：這次登入存哪 */
function savedLoginStorage(kind){
  return kind==="session"?sessionStorage:localStorage;
}
function validPin(pin){ return /^[0-9]{4}$/.test(pin||"")?pin:null; }
function readSavedLoginFrom(kind){
  try{
    const key=kind==="session"?SESSION_KEY:REMEMBER_KEY;
    const v=JSON.parse(savedLoginStorage(kind).getItem(key)||"null");
    if(!(v&&v.refresh_token&&/^[A-Z]$/.test(v.letter||""))) return null;
    /* 舊版快照曾存 4 個數字明碼：數字已改加密存雲端，
       讀到就刪掉並寫回，本機不再留明碼 */
    if("pin" in v){ delete v.pin; writeSavedLogin(v,kind); }
    return Object.assign(v,{store:kind});
  }catch(e){ return null; }
}
/* 先看同分頁的（這個分頁自己的登入），再看記住我的 */
function readSavedLogin(){
  return readSavedLoginFrom("session")||readSavedLoginFrom("local");
}
/* 目前這次登入的那一份（續期／快照更新只動它，不碰另一種） */
function readCurrentSavedLogin(){
  return savedLoginStore?readSavedLoginFrom(savedLoginStore)
    :readSavedLogin();
}
function writeSavedLogin(v,kind){
  try{
    const key=kind==="session"?SESSION_KEY:REMEMBER_KEY;
    const data=Object.assign({},v); delete data.store;
    savedLoginStorage(kind).setItem(key,JSON.stringify(data));
  }catch(e){}
}
function clearSavedLogin(){
  savedLoginStore=null;
  try{ localStorage.removeItem(REMEMBER_KEY); }catch(e){}
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  clearTabClaim(); clearKickedFlag();
}
/* ---- 同一張身分證只能一處登入：分頁主張（claim）----
   每個分頁進大廳時主張一個登入時間 myIdentity.loginAt，
   後主張的踢掉先主張的（presence／kick 廣播／同瀏覽器
   storage 事件三路判定，見 app-net.js 與下方監聽）。
   主張時間來源：手動登入／申請用後端 server_time；
   自動登入（記住我）分兩種——
   * 同分頁重新整理／自動更新重載：sessionStorage 的
     分頁主張還在，沿用舊主張時間，不會把別處較新的
     登入踢下線（重載不是新登入）。
   * 新分頁／新裝置開啟（sessionStorage 是空的）：用
     get_my_member 的 server_time 當新主張，踢掉先前
     那個分頁。舊版自動登入沿用存下的舊 loginAt、兩邊
     一樣大誰都踢不掉誰，就是雙分頁能同時在線的 bug。
   複製分頁會連 sessionStorage 一起複製、主張時間相同，
   用 SESSION_ID（開頭是載入時間）決勝：較晚開的贏，
   兩邊算出同一個結果，不會互踢或雙留。 */
const TAB_CLAIM_KEY="lobby_tab_claim"; /* sessionStorage：本分頁主張 */
const KICKED_KEY="lobby_kicked";       /* sessionStorage：本分頁被踢 */
function readTabClaim(){
  try{
    const v=JSON.parse(sessionStorage.getItem(TAB_CLAIM_KEY)||"null");
    return (v&&/^[A-Z]$/.test(v.letter||"")&&v.claimAt>0)?v:null;
  }catch(e){ return null; }
}
function writeTabClaim(letter,at){
  try{ sessionStorage.setItem(TAB_CLAIM_KEY,
    JSON.stringify({letter,claimAt:at})); }catch(e){}
}
function clearTabClaim(){
  try{ sessionStorage.removeItem(TAB_CLAIM_KEY); }catch(e){}
}
function readKickedFlag(){
  try{
    const v=JSON.parse(sessionStorage.getItem(KICKED_KEY)||"null");
    return (v&&/^[A-Z]$/.test(v.letter||""))?v:null;
  }catch(e){ return null; }
}
function clearKickedFlag(){
  try{ sessionStorage.removeItem(KICKED_KEY); }catch(e){}
}
/* 對方的主張是否贏過我：主張時間較晚者贏；相同（複製
   分頁／同秒登入）比 SESSION_ID，較晚載入的贏。at 為
   null 是舊版 kick 廣播沒帶時間，視為新登入。 */
function claimWins(at,session){
  if(at==null) return true;
  const mine=myIdentity.loginAt||0;
  if(at!==mine) return at>mine;
  return !!session&&session>SESSION_ID;
}
/* 進大廳時把主張蓋進存下的登入（claimAt／claimSession）：
   同瀏覽器的舊分頁靠 storage 事件立刻知道被踢（背景
   分頁即時頻道被節流也擋不住），被踢方也靠它分辨
   localStorage 那份是贏家的、不可以清掉。主張比存下的
   舊（我是輸家、等著被踢）就不蓋，免得蓋掉贏家的章。 */
function stampSavedClaim(){
  if(myIdentity.kind!=="member") return;
  const cur=readCurrentSavedLogin();
  if(!cur||cur.letter!==myIdentity.letter) return;
  const at=myIdentity.loginAt||0;
  const prevAt=cur.claimAt||cur.loginAt||0;
  if(at<prevAt) return;
  if(at===prevAt&&cur.claimSession
     &&cur.claimSession>SESSION_ID) return;
  cur.claimAt=at; cur.claimSession=SESSION_ID; cur.loginAt=at;
  writeSavedLogin(cur,cur.store);
}
/* 被踢下線時清存下登入：同分頁那份（sessionStorage）
   一律清；localStorage 那份若已蓋上贏家的章就保留，
   贏家重新整理還能自動登入（舊版被踢方把贏家的
   記住我一起清掉，贏家一重新整理就被登出）。
   另外在同分頁留被踢旗標：被踢分頁重新整理／自動
   更新重載時停在登入口提示，不自動登入回去搶
   （手動登入成功會清旗標，並以新主張踢回對方）。 */
function clearSavedLoginForKick(){
  const letter=myIdentity.letter;
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  const cur=readSavedLoginFrom("local");
  const winnerSaved=cur&&cur.letter===letter&&cur.claimSession
    &&cur.claimSession!==SESSION_ID
    &&claimWins(cur.claimAt||cur.loginAt||0,cur.claimSession);
  if(!winnerSaved)
    try{ localStorage.removeItem(REMEMBER_KEY); }catch(e){}
  savedLoginStore=null;
  clearTabClaim();
  try{ sessionStorage.setItem(KICKED_KEY,
    JSON.stringify({letter,at:Date.now()})); }catch(e){}
}
/* 同瀏覽器另一分頁主張了同一張身分證（蓋章寫入
   localStorage）：這邊立刻下線，不等即時頻道。自己
   寫入不會觸發自己的 storage 事件；不同身分證的
   登入互不干擾。 */
window.addEventListener("storage",e=>{
  if(e.key!==REMEMBER_KEY||!e.newValue) return;
  if(!entered||myIdentity.kind!=="member") return;
  let v=null;
  try{ v=JSON.parse(e.newValue); }catch(_){ return; }
  if(!v||v.letter!==myIdentity.letter||!v.claimSession
     ||v.claimSession===SESSION_ID) return;
  if(claimWins(v.claimAt||v.loginAt||0,v.claimSession)
     &&typeof kickedOut==="function") kickedOut();
});
/* 背景驗證結束：拿掉 <head> 掛上的 class。成功時大廳
   本來就在畫面上、登入口已關閉，不會閃；失敗時呼叫端
   先把登入口打開再拿掉 class，登入口才露出來。 */
function endHallBoot(){
  if(window.__hallBootTimer){
    clearTimeout(window.__hallBootTimer);
    window.__hallBootTimer=null;
  }
  document.documentElement.classList.remove("hall-boot");
  /* 浮動中小視窗文件也有一份 hall-boot，一併拿掉，
     否則被踢回登入口時小視窗裡的登入口會被藏住 */
  if(typeof floatWin!=="undefined"&&floatWin&&!floatWin.closed){
    try{ floatWin.document.documentElement.classList.remove("hall-boot"); }
    catch(e){}
  }
}
/* 登入／申請成功：存通行證 + 資料快照（不含 4 個數字，
   數字加密存在雲端、登入後取回只放記憶體；
   登出／通行證失效時 clearSavedLogin 一併清除；被踢時
   走 clearSavedLoginForKick，保留贏家的記住我）。
   remember=true 存 localStorage，false 存 sessionStorage；
   另一種舊的清掉，同一時間只留一份。 */
function saveSavedLogin(profile,remember){
  if(!authSession||!authSession.refresh_token) return false;
  const kind=remember?"local":"session";
  writeSavedLogin({v:1,letter:profile.letter,
    nickname:profile.nickname||"",avatar:profile.avatar||{},
    coins:profile.coins||0,items:profile.items||[],
    status:profile.status||"online",loginAt:profile.loginAt||0,
    access_token:authSession.access_token,
    refresh_token:authSession.refresh_token,
    expires_at:authSession.expires_at||0},kind);
  try{
    if(kind==="local") sessionStorage.removeItem(SESSION_KEY);
    else localStorage.removeItem(REMEMBER_KEY);
  }catch(e){}
  savedLoginStore=kind;
  return true;
}
/* 通行證自動續期時同步新 token，存下的登入才不會用到舊的 */
function updateSavedSession(session){
  if(!session||!session.refresh_token) return;
  const cur=readCurrentSavedLogin(); if(!cur) return;
  /* 同瀏覽器另一分頁登入了不同帳號、存下登入已換人：
     不把我的 token 蓋進對方的紀錄（letter 與 token
     混在一起會讓對方自動登入壞掉） */
  if(myIdentity.letter&&cur.letter!==myIdentity.letter) return;
  cur.access_token=session.access_token;
  cur.refresh_token=session.refresh_token;
  cur.expires_at=session.expires_at||0;
  writeSavedLogin(cur,cur.store);
}
function updateSavedProfile(){
  const cur=readCurrentSavedLogin(); if(!cur) return;
  if(myIdentity.letter&&cur.letter!==myIdentity.letter) return;
  cur.nickname=me.name; cur.avatar=avatarPayload(); cur.status=myStatus;
  cur.coins=myCoins; cur.items=myItems; /* 顯示快取，後端為準 */
  delete cur.pin; /* 數字加密存雲端，本機快照不留明碼 */
  writeSavedLogin(cur,cur.store);
}
async function getSbClient(){
  if(sbClient) return sbClient;
  if(!ONLINE) return null;
  if(!sbClientPromise) sbClientPromise=(async()=>{
    const ok=await loadModule("assets/supabase.min.js");
    if(!ok||!window.supabase) return null;
    sbClient=window.supabase.createClient(
      CONFIG.supabase.url,CONFIG.supabase.anonKey,
      {auth:{persistSession:false,autoRefreshToken:true,
        detectSessionInUrl:false,storageKey:"lobby-auth-main"}});
    /* 通行證自動續期時，同步給即時頻道，避免頻道被踢 */
    try{ sbClient.auth.onAuthStateChange((event,session)=>{
      authSession=session||null;
      if(session&&sbClient.realtime)
        try{ sbClient.realtime.setAuth(session.access_token); }catch(e){}
      if(event==="TOKEN_REFRESHED"||event==="SIGNED_IN")
        updateSavedSession(session);
      /* 通行證過期／被註銷（自己登出時 entered 已是 false，
         不會誤觸）：回入口提示重新登入，不要卡在大廳 */
      if(event==="SIGNED_OUT"&&typeof entered!=="undefined"&&entered)
        setTimeout(sessionExpired,0);
    }); }catch(e){}
    BackendAdapter.client=sbClient;
    return sbClient;
  })();
  return sbClientPromise;
}
/* 把 member-auth 發的 session 裝進 client（登入通行證） */
async function applyAuthSession(session){
  if(!session||!session.access_token||!session.refresh_token)
    return false;
  const client=await getSbClient();
  if(!client) return false;
  const {data,error}=await client.auth.setSession({
    access_token:session.access_token,
    refresh_token:session.refresh_token});
  if(error||!data||!data.session) return false;
  authSession=data.session;
  try{ client.realtime.setAuth(authSession.access_token); }catch(e){}
  return true;
}
async function clearAuthSession(){
  authSession=null;
  /* scope:"local" 只清這台的 session：預設 global 會把同一張
     身分證在別處的新登入也一起註銷，踢人邏輯就壞了 */
  if(sbClient){ try{ await sbClient.auth.signOut({scope:"local"}); }
    catch(e){} }
}

/* ================= utils / storage ================= */
/* 浮動（子母畫面）時大廳節點搬到另一個視窗文件，查詢要
   同時找原分頁與浮動視窗，否則搬過去後所有 $("#...") 都
   找不到。floatWin 由下方浮動邏輯維護；沒浮動時行為與
   原本完全相同。appDoc/appWin 是大廳目前所在的文件/視窗，
   焦點、可見性、視窗尺寸、rAF 都要以它為準（原分頁切走
   後 rAF 與計時器會被節流，浮動視窗的才持續跑）。 */
let floatWin=null, floatKind=null; /* "pip" | "popup" | null */
let floatMode=null; /* "float" 浮動大廳 | null；通知鈴鐺是系統通知總開關 */
const $ = s => document.querySelector(s)
  || (floatWin&&!floatWin.closed ? floatWin.document.querySelector(s) : null);
const $$ = s => {
  const a=[...document.querySelectorAll(s)];
  if(floatWin&&!floatWin.closed)
    a.push(...floatWin.document.querySelectorAll(s));
  return a;
};
const appDoc=()=>{ const a=$("#app"); return a?a.ownerDocument:document; };
const appWin=()=>appDoc().defaultView||window;
/* 掛在 document 上的處理器（鍵盤、點外面關選單等）：事件
   只會冒泡到節點所在的文件，所以登記一份清單，浮動開啟
   時把同一批處理器也掛到浮動文件，兩邊行為一致。 */
const docListeners=[];
function onDocument(type,fn,opts){
  docListeners.push({type,fn,opts});
  document.addEventListener(type,fn,opts);
  if(floatWin&&!floatWin.closed)
    floatWin.document.addEventListener(type,fn,opts);
}
/* Lucide 圖示：createIcons 只掃自己文件，浮動視窗另外載入
   一份 lucide 後兩邊都掃，搬過去後新產生的圖示（狀態、
   音效、在線名單）才不會變空白。 */
function refreshIcons(){
  if(window.lucide) lucide.createIcons();
  if(floatWin&&!floatWin.closed&&floatWin.lucide){
    try{ floatWin.lucide.createIcons(); }catch(e){}
  }
}
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const rand = (a,b)=>a+Math.random()*(b-a);
const pick = arr => arr[Math.floor(Math.random()*arr.length)];
const esc = s => s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const store = {
  get(k,d){ try{ const v=localStorage.getItem("lobby_"+k); return v==null?d:JSON.parse(v);}catch(e){return d;} },
  set(k,v){ try{ localStorage.setItem("lobby_"+k,JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem("lobby_"+k); }catch(e){} }
};
/* stable per-browser identity for Supabase presence / message dedupe */
const MY_ID=(()=>{ let id=store.get("clientId","");
  if(!id){ id="u"+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
    store.set("clientId",id); }
  return id; })();
/* 網路人物識別（presence id／broadcast from／messages
   client_id／遠端人物 id）一律用帳號 uid 衍生，不用
   MY_ID：MY_ID 是同瀏覽器共用的 localStorage 值，
   同一瀏覽器兩個分頁登入不同帳號時兩邊 MY_ID 相同，
   對方會被 upsertRemote 當成自己濾掉、大廳互看不到
   （在線人數也只剩 1）。uid 本來就隨 presence／room
   值送給所有成員，用它衍生不新增揭露；還沒拿到 uid
   （背景驗證中）才退回 MY_ID，連線建立時已是 uid 版。
   myIdentity 定義在下方，呼叫時才讀，不受順序影響。 */
function myNetId(){
  return (typeof myIdentity!=="undefined"&&myIdentity
    &&myIdentity.uid)?"m"+myIdentity.uid:MY_ID;
}
/* 攻擊／抓人目標是不是我：新版目標 id 是 myNetId()；
   舊版分頁送的是 MY_ID，一併認（過渡期，兩邊都更新
   後自然只剩 myNetId）。 */
function isMyNetId(id){ return id===myNetId()||id===MY_ID; }
/* 聊天訊息是不是我送的：只認 myNetId()／本機 "me"，
   不認 MY_ID——同瀏覽器另一帳號的舊版訊息 client_id
   也是 MY_ID，認了會把對方訊息當自己的（不通知、
   不計未讀）。自己訊息的即時回音另有 msg_id 去重。 */
function isMyClientId(id){ return id==="me"||id===myNetId(); }
const newMsgId=()=>MY_ID+"-"+Date.now().toString(36)
  +Math.random().toString(36).slice(2,8);
function tween(obj,to,dur,ease,onDone){
  /* 浮動中改用浮動視窗的 rAF 手動補間：GSAP 的 ticker 綁在
     原分頁，原分頁切走後會停，人物旋轉/縮放會凍住。 */
  if(window.gsap&&!floatWin){ gsap.to(obj,{...to,duration:dur,ease:ease||"power2.out",onComplete:onDone}); return; }
  const from={}, t0=performance.now();
  for(const k in to) from[k]=obj[k];
  (function step(){ const t=performance.now();
    const p=clamp((t-t0)/(dur*1000),0,1), e=1-Math.pow(1-p,3);
    for(const k in to) obj[k]=from[k]+(to[k]-from[k])*e;
    if(p<1) appWin().requestAnimationFrame(step); else if(onDone) onDone();
  })();
}
function confettiBurst(n){
  if(!window.confetti) return;
  confetti({particleCount:n||45,spread:65,startVelocity:32,origin:{y:.55},
    colors:["#ef8f3c","#f2a0a8","#7dbb6a","#ffd166","#8ecae6"],disableForReducedMotion:true});
}
refreshIcons();

/* ================= sound (Web Audio) ================= */
let audioCtx=null, soundOn=store.get("sound",true);
function ac(){ if(!audioCtx){ try{ audioCtx=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
  if(audioCtx && audioCtx.state==="suspended") audioCtx.resume(); return audioCtx; }
function tone(f0,f1,dur,type,vol,delay){
  if(!soundOn) return; const c=ac(); if(!c) return;
  const t=c.currentTime+(delay||0), o=c.createOscillator(), g=c.createGain();
  o.type=type||"sine"; o.frequency.setValueAtTime(f0,t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30,f1),t+dur);
  g.gain.setValueAtTime(vol||.12,t); g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t+dur+.02);
}
const SFX={
  pop(){tone(520,880,.09,"sine",.1)},
  send(){tone(660,990,.1,"triangle",.1)},
  recv(){tone(880,660,.12,"triangle",.07)},
  squeak(){tone(900,1500,.16,"sine",.11);tone(1200,1700,.12,"sine",.07,.07)},
  drop(){tone(220,70,.18,"sine",.16)},
  boing(){tone(300,900,.22,"triangle",.12)},
  wave(){[523,659,784].forEach((f,i)=>tone(f,f,.16,"triangle",.09,i*.09))},
  fight(){[0,.12,.24].forEach((d,i)=>tone(500+i*160,900+i*160,.1,"square",.045,d))},
  err(){tone(200,140,.2,"square",.06)},
  whoosh(){noiseBurst(.16,1400,.1);tone(700,240,.16,"sine",.05)},
  slap(){noiseBurst(.07,2600,.16);tone(320,90,.12,"triangle",.16)},
  kick(){noiseBurst(.12,900,.14);tone(160,55,.22,"sine",.22);tone(500,180,.14,"triangle",.07,.02)},
  poopThrow(){tone(420,980,.28,"sine",.09);noiseBurst(.2,1100,.05,.05)},
  splat(){tone(240,60,.2,"sine",.2);noiseBurst(.14,500,.15);tone(520,180,.16,"triangle",.08,.03)},
  grab(){tone(300,620,.14,"triangle",.12);noiseBurst(.1,800,.07)},
  spinWhoosh(){noiseBurst(.3,1600,.09);tone(500,1100,.3,"sine",.045)},
  throwRelease(){noiseBurst(.34,1800,.13);tone(900,300,.34,"sine",.08)},
  thud(){tone(140,50,.24,"sine",.22);noiseBurst(.16,420,.13)},
};
function noiseBurst(dur,freq,vol,delay){
  if(!soundOn) return; const c=ac(); if(!c) return;
  const t=c.currentTime+(delay||0), n=Math.max(1,Math.floor(c.sampleRate*dur));
  const buf=c.createBuffer(1,n,c.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
  const src=c.createBufferSource(); src.buffer=buf;
  const f=c.createBiquadFilter(); f.type="bandpass"; f.frequency.value=freq||1000; f.Q.value=.8;
  const g=c.createGain(); g.gain.setValueAtTime(vol||.1,t);
  g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
function refreshSoundBtn(){
  const b=$("#soundBtn"); b.classList.toggle("on",soundOn);
  b.innerHTML='<i data-lucide="'+(soundOn?"volume-2":"volume-x")+'"></i>音效';
  refreshIcons();
}
/* ================= characters data ================= */
/* 造型（s72 全面改版，s77 家具配色色票：暖木／青沙發／紅毯／芥末黃抱枕同色系，鮮豔明亮不螢光不灰暗，史萊姆柔和葉綠）：舊人物刪除，角色全換成程式
   繪製的生物——圓滾滾一顆身體、沒有手腳接點，靠
   彈跳／擠壓／伸展做流暢動態（繪製在 app-pixel.js
   生物段）。「我的造型」只留生物選擇＋配件，髮型／
   髮色／膚色／眼睛／腮紅／上衣／下身／鞋子等舊
   選項全部刪除。look 只存 {creature, acc}，outfit
   是生物主色（聊天頭像色／訊息色相容欄位，由
   normalizeLook 依生物重算，不接受外部指定）。
   配件索引沿用舊版（0 無、1 圓框眼鏡、2 蝴蝶結、
   3 星星髮夾、4 耳機、5 小花、6 漁夫帽、7 髮帶），
   舊存檔的配件直接保留；舊人物存檔沒有 creature
   欄位，依舊髮型／上衣／配件 deterministic 轉成
   一隻生物，登入即是生物、不再出現舊人物。 */
const CREATURES=[
 {name:"史萊姆",kind:"slime",c:"#86c06c",light:"#cfe3a8",dark:"#4e7d4a",belly:"#eef3d0",accent:"#5da271"},
 {name:"毛球小精靈",kind:"fluff",c:"#f0b4bc",light:"#ffe9e4",dark:"#c07a84",belly:"#fff3e2",accent:"#e88a96"},
 {name:"貓耳糰子",kind:"catear",c:"#f7dfae",light:"#fff3d6",dark:"#b9854e",belly:"#fff6e0",accent:"#e89a92"},
 {name:"幽靈小夥伴",kind:"ghost",c:"#f6efe4",light:"#fffaf0",dark:"#b09a84",belly:"#fffaf0",accent:"#7fb5ad"},
 {name:"小企鵝",kind:"penguin",c:"#2f5f63",light:"#5f979c",dark:"#1f4247",belly:"#fdf0d8",accent:"#e8a33d"},
 {name:"小熊貓",kind:"redpanda",c:"#cf7a45",light:"#eda96e",dark:"#96522a",belly:"#fde8c8",accent:"#7a4a2c"},
 {name:"小狐狸",kind:"fox",c:"#e8934a",light:"#f7bd7e",dark:"#a86428",belly:"#fdf0d8",accent:"#8a5a30"},
 {name:"小章魚",kind:"octopus",c:"#ee9a92",light:"#fbc9bc",dark:"#c96a5e",belly:"#fde4d8",accent:"#c95d4a"},
 {name:"小機器人",kind:"robot",c:"#6fb3a6",light:"#cfe8dd",dark:"#3d7a6e",belly:"#f2f7e8",accent:"#e8b44a"},
 {name:"小蘑菇人",kind:"mushroom",c:"#f7dfae",light:"#fff3d6",dark:"#b9854e",belly:"#fff6e0",accent:"#c24e3e"},
 {name:"小雪人",kind:"snowman",c:"#f7f3ea",light:"#fffdf6",dark:"#7fa3a8",belly:"#fffdf6",accent:"#d97a4a"},
 {name:"小火焰精靈",kind:"flame",c:"#e8823f",light:"#f2c063",dark:"#c2542e",belly:"#f7dd9a",accent:"#d96a35"},
 {name:"小水滴",kind:"droplet",c:"#4a9aa8",light:"#a8d4d8",dark:"#2f6e7a",belly:"#e2f0e8",accent:"#2e8b84"},
 {name:"小星星精靈",kind:"star",c:"#e8b44a",light:"#f7dd9a",dark:"#b97f2e",belly:"#fbf0c8",accent:"#d97a4a"},
 {name:"貓咪",kind:"cat",c:"#bfa08c",light:"#ecdcc8",dark:"#8a6a52",belly:"#fdf0e0",accent:"#e89a92"},
 {name:"狗狗",kind:"dog",c:"#dda15e",light:"#f2d29a",dark:"#a87338",belly:"#fdf0d8",accent:"#9a6a3a"},
 {name:"兔子",kind:"rabbit",c:"#fbe9e4",light:"#fffaf2",dark:"#c98a8a",belly:"#fffaf2",accent:"#e89a92"},
 {name:"倉鼠",kind:"hamster",c:"#eab154",light:"#f7d894",dark:"#b98534",belly:"#fbf0d0",accent:"#e89a92"},
];
const ACCESSORIES=["無配件","圓框眼鏡","蝴蝶結","星星髮夾","耳機","小花",
  "漁夫帽","髮帶"];
/* 統一清洗造型：登入載入、其他人的 presence、舊存檔都走這裡。
   只認 creature＋acc；舊人物存檔（hair/top 等欄位）轉成生物，
   配件索引不變。outfit 一律重算為生物主色。 */
function normalizeLook(l){
  l=(l&&typeof l==="object")?l:{};
  const idx=(v,n,d)=>{ const x=parseInt(v,10);
    return isFinite(x)?clamp(x,0,n-1):d; };
  let creature=idx(l.creature,CREATURES.length,-1);
  if(creature<0){
    /* 舊人物存檔：依舊欄位固定對應一隻生物（同一人
       每次登入都是同一隻），沒有舊欄位就預設史萊姆 */
    const h=parseInt(l.hair,10), t=parseInt(l.top,10),
      a=parseInt(l.acc,10);
    creature=(isFinite(h)||isFinite(t))
      ? Math.abs((isFinite(h)?h:0)*7+(isFinite(t)?t:0)*3
          +(isFinite(a)?a:0))%CREATURES.length
      : 0;
  }
  return {creature,acc:idx(l.acc,ACCESSORIES.length,0),
    outfit:CREATURES[creature].c};
}
const STATUS_DEFS={
  online:{label:"上線中",color:"#43b581",icon:null,emoji:"🟢"},
  welcome:{label:"閒出屁來",color:"#e2607a",icon:null,emoji:"🍵"},
  away:{label:"暫離",color:"#9aa3a8",icon:null,emoji:"🪑"},
  meeting:{label:"開會",color:"#8a7fd6",icon:null,emoji:"📝"},
  working:{label:"工作中",color:"#ef8f3c",icon:null,emoji:"⌨️"},
  dnd:{label:"勿擾",color:"#d64541",icon:null,emoji:"🔕"},
};
const STATUS_TXT={}; for(const k in STATUS_DEFS) STATUS_TXT[k]=STATUS_DEFS[k].label;
/* older saved values map onto the new six */
const STATUS_ALIAS={chat:"welcome",busy:"working"};
const normStatus=v=>STATUS_DEFS[v]?v:(STATUS_ALIAS[v]||"online");
/* 狀態改名（會議→開會，key 不變）不回寫舊通知歷史：
   歷史通知顯示時優先用儲存文字裡當時的狀態名，
   沒有儲存名才用目前 label（新通知自然是新名） */
function storedStatusLabel(m,d){
  const hit=/切換為「(?:\S+\s+)?([^」]+)」/.exec(String((m&&m.text)||""));
  return hit?hit[1]:d.label;
}
/* Status glyph for button / menu: 上線中 is a single glossy green
   ball (.online-ball); every other status follows 閒出屁來 🍵 — a coloured dot
   plus the full-colour emoji (📝🪑🔕), no line icons. 工作中 still
   means a keyboard, but the grey flat ⌨️ emoji was hard to see, so
   it is a hand-drawn colourful keyboard (inline SVG: pink
   #ff8fab base, white keycaps) shown everywhere the glyph appears —
   menu, status button, online list, character badge, speech
   bubble and status-change notice. Stored notice text may keep
   the ⌨️ character; it is swapped for this SVG at display time. */
const KEYBOARD_SVG='<svg viewBox="0 0 36 24" aria-hidden="true" focusable="false">'
  +'<rect x="1.2" y="2.2" width="33.6" height="19.6" rx="4.5" fill="#ff8fab" stroke="#d94f70" stroke-width="1.6"/>'
  +'<rect x="4.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="10.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="16.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="22.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="28.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="4.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="10.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'<rect x="16.2" y="11.6" width="10.4" height="4.4" rx="1.6" fill="#ffffff"/>'
  +'<rect x="28.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="#ffffff"/>'
  +'</svg>';
function statusGlyphHTML(key){
  if(key==="online")
    return '<span class="sico online-ball" aria-hidden="true"></span>';
  if(key==="working")
    return '<span class="sico kb-ico" aria-hidden="true">'+KEYBOARD_SVG+'</span>';
  return '<span class="sico emoji-ico" aria-hidden="true">'
    +STATUS_DEFS[key].emoji+'</span>';
}
/* display-time swap for text records that still carry the old
   glyphs (🎧→📝, 💤→🪑, 💼/⌨️→彩色鍵盤); input must already be escaped */
function statusTextHTML(escaped){
  return escaped.replace(/🎧/g,"📝").replace(/💤/g,"🪑")
    .replace(/🟢/g,statusGlyphHTML("online"))
    .replace(/💼|⌨️?/g,statusGlyphHTML("working"));
}
function statusIconHTML(key){
  const s=STATUS_DEFS[key];
  /* 上線中：單顆綠色圓球，不再加實心點＋同心圓 */
  if(key==="online") return statusGlyphHTML(key);
  return '<span class="sdot" style="background:'+s.color+'"></span>'
    +statusGlyphHTML(key);
}
const NPC_DEFS=[
 {id:"npc1",name:"小葵",status:"welcome", pos:[-5.2,-2.9], look:{creature:9,acc:5}},
 {id:"npc2",name:"阿哲",status:"online",pos:[3.4,-1.3],look:{creature:8,acc:4}},
 {id:"npc3",name:"咪咪",status:"online",pos:[3.1,1.42], look:{creature:2,acc:2}},
 {id:"npc4",name:"老陳",status:"working",  pos:[-5.6,1.8],look:{creature:10,acc:1}},
];
/* 用戶資料一律以資料庫（身分證）為準，不再讀本機舊資料；
   順手清掉舊版留在這台電腦的暱稱／造型／狀態。 */
["nick","look","status"].forEach(k=>store.del(k));
const DEFAULT_LOOK={creature:0,acc:0,outfit:CREATURES[0].c};
let myLook = {...DEFAULT_LOOK};
let myName = "";
let myStatus = "online";
/* 背包：金幣 + 物品 [{id,name,icon,qty}]，每頁 15 格、共 2 頁。
   金幣／物品是後端權威資料（members.coins / members.items，
   見 assets/coins-security.sql）：前端只能讀（登入／
   get_my_member 回傳）與經後端驗證扣款／消耗（spendCoins／
   consumeItem），不能直接寫入或增加——增加金幣／發物品
   只有後端（service_role）能做。myCoins/myItems 只是
   後端數值的本機顯示副本；登入快照裡的也只是顯示快取，
   背景驗證完成後一律以後端回傳為準。 */
let myCoins=0;
let myItems=[];
const BACKPACK_PAGES=2, BACKPACK_PER_PAGE=15;
let entered=false;
/* 重新整理直達大廳：有存下的登入狀態時，先用快照把大廳
   畫出來（provisionalHall），通行證在背景驗證，成功才
   entered=true 連線補上聊天／在線，失敗才回登入口。
   這段期間可以走動、換造型／狀態（驗證成功後同步），
   但聊天訊息要等連線完成才送得出去。 */
let provisionalHall=false;
let provisionalDirty=false; /* 背景驗證期間改過暱稱／造型／狀態 */
let savedLoginGen=0; /* 登出時 +1，取消還在跑的背景驗證 */
const inHall=()=>entered||provisionalHall;
/* 聊聊身分證身分：member = 已用身分證登入。英文與 4 個數字
   都不公開：只在自己的個人資料卡整組顯示，pin 加密存
   雲端（pin_cipher）、登入後取回只放記憶體；兩者都不進 presence/broadcast/聊天訊息，內部識別改用
   不公開的 uid（Auth 使用者編號）與 client_id。
   none = 尚未登入（入口畫面，進不了大廳）。 */
let myIdentity={kind:"none",letter:null,pin:null,uid:null,loginAt:0,auth:false};
/* per-tab session id（同身分證重複登入踢下線用，client_id 比對） */
const SESSION_ID="s"+Date.now().toString(36)
  +Math.random().toString(36).slice(2,10);

/* my movement is 1.3x the original speeds (click-to-walk, arrow keys /
   joystick, and attack chase alike); other characters keep the old base
   speed and still never walk around on their own */
const WALK_SPEED=2.1, ME_WALK_SPEED=WALK_SPEED*1.3;
const ME_KEY_SPEED=2.7*1.3, ME_CHASE_SPEED=4.4*1.3;
const chars=[]; // {id,name,isMe,status,look,group,parts,target,state,...}
function makeChar(def,isMe){
  const c={...def,isMe:!!isMe,state:"idle",target:null,speed:isMe?ME_WALK_SPEED:WALK_SPEED,phase:rand(0,6),walkPhase:0,
    waveT:0,fightT:0,grabbed:false,grabSpeed:0,expr:"normal",exprT:0,blinkT:rand(1,4),bubbleTimer:null,
    atkKind:null,atkTarget:null,atkT:0,atkDur:0,atkElapsed:0,atkCool:0,atkHitDone:false,atkWhiff:false,
    atkDirX:1,atkDirY:0,atkPhase:null,atkAngle0:0,atkAngle:0,atkSpinDir:1,
    hurtT:0,hurtKind:null,hurtExpr2:null,poopT:0,knockT:0,knockVel:{x:0,z:0},
    thrownBy:null,thrownDirX:1,flyingThrow:false,throwBounced:false,kicked:false,
    talkT:0,fx:[],fxCool:0,fxTick:0,bumpCool:0,
    vy:0,hop:null,falling:false,surface:null,placedOn:null,dropTargetY:null,dropFromGrab:false,
    faceX:0,faceY:1,turnT:0,path:null,blockT:0,kbVel:{x:0,z:0},
    home:def.pos?def.pos.slice():[0,1.6],
    sx:1,sy:1,spin:0,tilt:0,bob:0,moving:false,legSwing:0,armSwing:0,face:1};
  c.look=normalizeLook(def.look); /* 生物造型統一清洗（舊存檔轉生物） */
  c.pos={x:c.home[0],y:0,z:c.home[1]};
  chars.push(c); return c;
}
const me = makeChar({id:"me",name:myName||"我",status:myStatus,pos:[1.8,1.8],look:myLook},true);
me.uid=null; /* 內部識別（不公開顯示） */
if(!ONLINE) NPC_DEFS.forEach(d=>makeChar(d,false)); /* 真人模式只顯示真人 */
const charById=id=>chars.find(c=>c.id===id);

