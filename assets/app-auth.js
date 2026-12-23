/* 聊聊基地 — app-auth.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= 聊聊身分證 + entry =================
   入口兩個方式：身分證登入 / 申請身分證，所有人都要有身分證。
   身分證 = 1 個大寫英文（全大廳唯一，只發 26 張）+ 4 個數字（就是密碼）。
   後端是 Supabase members 表 + security definer RPC（見
   assets/members-setup.sql）；pin_hash 永遠不離開後端，
   數字另以 AES-GCM 密文存 pin_cipher（pin-cloud.sql），
   只有本人登入後經 member-auth 解密取回顯示。
   資安升級後登入／申請只經 Edge Function「member-auth」
   驗證並取得 Auth session，聊天與私有頻道只放行已核准
   會員；函數暫時連不上時提示稍後重試，不退回舊路徑。
   members 未建表（RPC 404）時入口顯示「身分證系統尚未
   啟用，請聯絡管理員」，不提供其他進入方式。
   登入鎖定（後端計數，見 assets/login-lock.sql）：錯 5 次
   鎖 10 分鐘自動解；同一台北曆日累計鎖達 3 次改管理員
   鎖定（error=admin_locked），不自動解，登入頁只提示
   聯絡管理員解鎖，不顯示次數／時間等細節。 */
const RANDOM_NAMES=[
  /* 可愛暱稱 */
  "小葵","阿哲","咪咪","小熊","奶茶","布丁","糰子","麻糬","小雨","晴天",
  "月亮","星星","雲朵","泡泡","糖糖","果果","柚子","檸檬","草莓","藍莓",
  "桃子","櫻桃","小鹿","小兔","貓貓","狗狗","企鵝","海豹","水獺","樹懶",
  "小樹","花花","葉子","雪球","火鍋","壽司","飯糰","珍珠","豆花","仙草",
  /* 真名感 */
  "陳小明","林小華","王大同","李美玲","張志豪","劉佳穎","楊子軒","黃雅婷",
  "周建宏","吳欣怡","徐國強","孫麗娜","胡文傑","朱小芬","高翔宇","何佳琪",
  "郭子豪","羅美娟","梁志偉","宋雅文","鄭天宇","謝欣妍","韓小龍","唐美玉",
  "馮建國","于小雪","董志強","蕭雅雯","程子墨","曹美玲","袁天翔","鄧小琪",
];
/* 隨機中文名：避開大廳正在用的名字與目前欄位的值 */
function randomName(avoid){
  const used=new Set(chars.map(c=>c.name));
  if(avoid) used.add(avoid);
  const pool=RANDOM_NAMES.filter(n=>!used.has(n));
  return pick(pool.length?pool:RANDOM_NAMES);
}
/* ---- 目前 client session 的 access token（s155）----
   只認 sbClient 目前裝著的 session：insert／select 走
   client、RPC 走這裡，兩邊必須是同一張通行證，驗證
   的身分才等於送出的身分。舊版 client 沒 session 時
   退回 authSession 變數裡的殘值——那張 token 可能已
   被註銷或屬於別的帳號，RPC 驗的是它、insert 用的
   卻是 anon／別的 session，驗證與送出身分分家，
   正是 42501 查不到兇手的原因。getSession 順便把
   authSession 同步成 client 的真相，不再兩份各說各話。 */
async function currentAccessToken(){
  if(!sbClient) return null;
  try{
    const {data}=await sbClient.auth.getSession();
    if(data&&data.session){
      authSession=data.session;
      return data.session.access_token;
    }
  }catch(e){}
  return null;
}
/* ---- Supabase RPC（PostgREST）---- */
async function rpc(fn,args,useAuth){
  if(!ONLINE){ const e=new Error("offline"); e.code="OFFLINE"; throw e; }
  const headers={apikey:CONFIG.supabase.anonKey,
    "Content-Type":"application/json"};
  if(useAuth){
    /* 用通行證呼叫（例如 update_my_member）：身分由後端
       從 JWT 的 auth.uid() 判斷，不送 4 個數字 */
    const token=await currentAccessToken();
    if(token) headers.Authorization="Bearer "+token;
  }
  const res=await fetch(CONFIG.supabase.url+"/rest/v1/rpc/"+fn,{
    method:"POST",headers,
    body:JSON.stringify(args||{})});
  let data=null;
  try{ data=await res.json(); }catch(_){ /* 非 JSON 回應 */ }
  if(!res.ok){
    const e=new Error((data&&data.message)||("HTTP "+res.status));
    e.status=res.status; e.code=data&&data.code;
    throw e;
  }
  return data;
}
/* ---- Edge Function member-auth（資安升級）----
   回傳函數的 JSON（ok true/false 都是正常回應，憑證
   錯誤與鎖定計數都由函數判定）；連不上／逾時／伺服器
   錯誤時 throw，呼叫端提示稍後重試，不退回舊路徑。 */
async function memberAuth(payload,useAuth){
  if(!ONLINE){ const e=new Error("offline"); e.code="OFFLINE"; throw e; }
  const headers={apikey:CONFIG.supabase.anonKey,
    "Content-Type":"application/json"};
  if(useAuth){
    /* my_pin 用：帶通行證，函數自己驗證、只認 auth.uid
       綁定的那一張身分證，拿不到別人的數字 */
    const token=await currentAccessToken();
    if(token) headers.Authorization="Bearer "+token;
  }
  const ctrl=("AbortController" in window)?new AbortController():null;
  const timer=ctrl?setTimeout(()=>ctrl.abort(),20000):null;
  let res;
  try{
    res=await fetch(CONFIG.supabase.url+"/functions/v1/member-auth",{
      method:"POST",headers,
      body:JSON.stringify(payload),
      signal:ctrl?ctrl.signal:undefined});
  }finally{ if(timer) clearTimeout(timer); }
  let data=null;
  try{ data=await res.json(); }catch(_){ /* 非 JSON 回應 */ }
  if(data&&typeof data.ok==="boolean"&&res.status<500) return data;
  const e=new Error("member-auth unavailable (HTTP "+res.status+")");
  e.status=res.status; e.code="FN_UNAVAILABLE";
  throw e;
}
/* ---- 4 個數字從雲端取回（本人限定，跨裝置）----
   數字加密存在 members.pin_cipher（登入／申請成功時
   member-auth 以伺服器金鑰 AES-GCM 加密存入）；自動
   登入／換裝置時本機沒有數字，經 member-auth 的 my_pin
   解密取回，只放記憶體供個人資料卡整組顯示，不存本機、
   不廣播。雲端還沒存過（還沒手動登入過）或後端還沒
   更新（pin-cloud.sql／新版函數未部署）時保持圓點，
   下次手動打身分證登入成功就會補上，不跳錯誤打擾。 */
let myPinFetch=null;
async function fetchMyPinFromCloud(){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||validPin(myIdentity.pin)) return;
  if(myPinFetch) return myPinFetch;
  const letter=myIdentity.letter;
  myPinFetch=(async()=>{
    try{
      const r=await memberAuth({action:"my_pin"},true);
      /* s155：session 若是別人的，my_pin 回的是別人的
         數字——套上去救援會拿別人的數字登我的帳號，
         bad_pin 計入鎖定。回傳英文對不上就不收。 */
      const pin=(r&&r.ok&&r.letter===letter)
        ?validPin(r.pin):null;
      /* 取回期間已登出／換人就不要套上去 */
      if(pin&&myIdentity.kind==="member"
         &&myIdentity.letter===letter){
        myIdentity.pin=pin;
        if($("#profileOverlay").classList.contains("show"))
          renderProfile();
      }
    }catch(e){ /* 保持圓點，開個人資料時會再試 */ }
    finally{ myPinFetch=null; }
  })();
  return myPinFetch;
}
/* ---- s153／s154 帳號自動救援：重新綁定 ----
   通行證被註銷、或 members.auth_uid 綁定與手上通行證
   對不上時，讀歷史被 RLS 擋成空清單、寫訊息被拒
   （42501），人卻還在大廳（殭屍狀態），只續期救不
   回來：續期換到的還是同一個未核准 uid。用記憶體裡
   的身分證靜默重跑一次 member-auth login，後端
   bindAndSignIn 重新綁定 auth_uid、核准並發新通行證，
   等於幫使用者做他被要求手動做的那次登入。數字不存
   本機、不寫 log。uid 換了（綁到新 Auth 帳號）就拆
   即時連線以新身分重連，presence／房頻道一起對齊。
   s154 補三個斷點（s153 實測仍 42501）：
   1. 自動登入時數字不在記憶體、要從雲端取回，但取回
      本身要綁定正常（my_pin 認 auth_uid），綁定壞了
      就永遠拿不到、救援永遠不跑。救援前先等一次取回
      再判斷，至少數字已在雲端且綁定還能驗時救得到；
      拿不到就回 false，由呼叫端誠實回登入口手動重綁，
      不留在大廳無限跳 42501。
   2. 15 秒冷卻的成功快取會讓送出救援的最後一段變
      空轉（歷史補載剛救援過、送出又被拒時直接回上次
      結果不重登）。force=true（送出／補載的最後一段）
      繞過成功快取真重登；憑證錯誤／鎖定類失敗 60 秒
      內不重打，避免救援自己觸發登入鎖定；3 秒內的
      重複呼叫仍回上次結果，同一串救援不連打兩次。
   3. 救援登入成功不等於綁定修好（後端函數未更新、
      別的分頁又改綁都會假成功）：裝上新通行證後向
      後端驗綁定對得上才算成功（s155 起走
      get_my_member，見 myBindingOk）。 */
let authRescuePromise=null, authRescueLastAt=0,
  authRescueLastOk=false, authRescueLastErr="";
/* 後端眼中我綁的是不是我這張身分證：true 對上、
   false 對不上（session uid 沒綁這張／未核准／綁的
   是別人）、null 問不到（網路錯誤，不拿來踢人）。
   s155 改用 get_my_member 驗，不再用 my_member_letter：
   2026-12-21 診斷三實測 my_member_letter 的 EXECUTE
   只給 postgres／service_role、沒給 authenticated，
   前端每次呼叫都吃 42501 被當成「問不到」，救援驗證
   與回登入口判定全變空轉（殭屍狀態真兇之一）。
   get_my_member 診斷三確認 authenticated 有 EXECUTE，
   且只認 auth.uid 綁定＋approved、回傳 letter，
   正好是綁定驗證要的答案；token 走
   currentAccessToken，與 insert 同一張 session。 */
async function myBindingOk(){
  if(!ONLINE||myIdentity.kind!=="member") return null;
  try{
    const r=await rpc("get_my_member",{},true);
    if(r&&r.ok) return r.letter===myIdentity.letter;
    if(r&&r.ok===false) return false; /* not_approved */
    return null;
  }catch(e){
    /* 後端還沒建 get_my_member（舊版）：不擋，交給
       session 帳號信箱核對與 insert 政策把關 */
    return rpcNotEnabled(e)?true:null;
  }
}
/* ---- s155 送出前身分閘門 ----
   診斷一（4 帳號綁定＋核准全正常）與診斷三（函數／
   政策單一版本）證明後端判定沒壞，42501 是前端送出
   時手上的 session 不是綁定帳號。送訊息前先向後端
   確認目前 session 綁的就是我這張身分證，確認了才
   insert；身分不對先救援重新綁定、再驗一次，驗過
   才送，驗不過回 false 由呼叫端回登入口手動登入，
   不再先送被拒、跳 42501 才猜。驗證結果以 access
   token 為鍵快取 5 分鐘：同一張通行證身分不會變，
   連續聊天不每則多打一支 RPC；token 一換（續期／
   救援／換帳號）立刻重驗。後端問不到（網路）時退回
   本地核對：session 帳號信箱對得上且 token 還活著
   才放行，insert 政策仍是最後把關。 */
let boundVerifiedToken=null, boundVerifiedAt=0;
async function ensureBoundSessionForSend(){
  if(!ONLINE||myIdentity.kind!=="member") return false;
  if(typeof ensureFreshAuth==="function")
    await ensureFreshAuth(false).catch(()=>false);
  const localOk=()=>!!authSession
    &&sessionLetter(authSession)===myIdentity.letter
    &&authTokenAlive();
  if(localOk()&&boundVerifiedToken===authSession.access_token
      &&Date.now()-boundVerifiedAt<300000)
    return true;
  let ok=await myBindingOk().catch(()=>null);
  if(ok===true&&authSession){
    boundVerifiedToken=authSession.access_token;
    boundVerifiedAt=Date.now();
    return true;
  }
  if(ok===null&&localOk()) return true;
  /* 身分不對（或本地也對不上）：先講一聲再救援，
     不讓人按了送出沒反應（s154 實測第一下無回饋） */
  connToast("登入身分確認中，稍等一下…","warn",5200);
  if(await rescueAuthBinding(true).catch(()=>false)){
    ok=await myBindingOk().catch(()=>null);
    if(ok!==false&&localOk()){
      boundVerifiedToken=authSession.access_token;
      boundVerifiedAt=Date.now();
      return true;
    }
  }
  return false;
}
async function rescueAuthBinding(force){
  if(!ONLINE||myIdentity.kind!=="member"
    ||!/^[A-Z]$/.test(myIdentity.letter||"")) return false;
  if(authRescuePromise) return authRescuePromise;
  const elapsed=Date.now()-authRescueLastAt;
  if(elapsed<15000&&!force) return authRescueLastOk;
  if(force&&elapsed<3000) return authRescueLastOk;
  if(/bad_pin|locked|admin_locked/.test(authRescueLastErr)
      &&elapsed<60000) return false;
  if(!validPin(myIdentity.pin)){
    /* 數字還沒取回：等雲端取回一次再判斷（取回失敗
       就真的沒數字可救援，呼叫端回登入口手動登入） */
    await fetchMyPinFromCloud().catch(()=>{});
    if(myIdentity.kind!=="member"
      ||!validPin(myIdentity.pin)) return false;
    if(authRescuePromise) return authRescuePromise;
  }
  authRescueLastAt=Date.now();
  const letter=myIdentity.letter, pin=myIdentity.pin;
  const prevUid=myIdentity.uid||null;
  authRescuePromise=(async()=>{
    let ok=false;
    authHealing=true; /* 救援期間 SIGNED_OUT 先不踢人 */
    try{
      const r=await memberAuth({action:"login",letter,pin});
      if(!r||!r.ok){
        authRescueLastErr=(r&&r.error)||"login_failed";
        return false;
      }
      if(myIdentity.kind!=="member"
        ||myIdentity.letter!==letter) return false;
      if(!await applyAuthSession(r.session,letter)){
        authRescueLastErr="session_failed";
        return false;
      }
      myIdentity.auth=true;
      myIdentity.uid=(authSession&&authSession.user
        &&authSession.user.id)||prevUid;
      me.uid=myIdentity.uid;
      updateSavedSession(authSession);
      /* 驗綁定：後端認的英文對不上就不算救回 */
      if(await myBindingOk()===false){
        authRescueLastErr="binding_mismatch";
        return false;
      }
      authRescueLastErr="";
      ok=true;
      if(prevUid&&myIdentity.uid&&myIdentity.uid!==prevUid
          &&entered&&ONLINE&&Net){
        /* 身分換了：舊頻道授權是舊 uid，拆掉重連 */
        try{ await Net.disconnect(); }catch(e){}
        if(entered) Net.connect();
      }
      return true;
    }catch(e){
      authRescueLastErr=(e&&e.code)||"unavailable";
      return false;
    }
    finally{
      authRescueLastOk=ok;
      authRescuePromise=null;
      authHealing=false;
    }
  })();
  return authRescuePromise;
}
/* members 表 / RPC 還沒建立（尚未貼 members-setup.sql） */
function rpcNotEnabled(e){
  return !!e&&(e.status===404||e.code==="PGRST202"
    ||/could not find the function/i.test(e.message||""));
}
let memberSystemReady=null; /* null=未確認 true=可用 false=尚未啟用 */
let autoLoginPending=false; /* 存下的登入背景驗證進行中 */
function entryNote(msg){
  const el=$("#entryNote"); if(!el) return;
  if(msg){ el.textContent=msg; el.classList.add("show"); }
  else el.classList.remove("show");
}
function entryFail(msg){
  const err=$("#entryErr");
  err.textContent=msg; err.classList.add("show");
  const card=$("#entryCard");
  card.classList.remove("shake"); void card.offsetWidth;
  card.classList.add("shake"); SFX.err();
}
function entryClearErr(){ $("#entryErr").classList.remove("show"); }
const NOT_ENABLED_MSG="身分證系統尚未啟用，請聯絡管理員處理，暫時無法進入大廳。";
async function checkMemberSystem(){
  if(memberSystemReady===true) return true;
  if(!ONLINE){ memberSystemReady=false; entryNote(NOT_ENABLED_MSG);
    return false; }
  try{
    await rpc("available_letters",{});
    memberSystemReady=true;
    /* 只清掉「尚未啟用」提示，不要蓋掉登出／被踢／驗證失敗
       之類剛寫好的入口提示 */
    const noteEl=$("#entryNote");
    if(noteEl&&noteEl.textContent===NOT_ENABLED_MSG) entryNote("");
    return true;
  }catch(e){
    if(rpcNotEnabled(e)){ memberSystemReady=false;
      entryNote(NOT_ENABLED_MSG); }
    /* 網路錯誤先不下結論，操作時再提示 */
    return false;
  }
}
/* ---- 身分證資料同步（造型/暱稱/狀態綁身分證）---- */
let syncTimer=null, syncWarned=false;
function syncMemberProfile(){
  /* 背景驗證期間改的暱稱／造型／狀態先記著，驗證成功後
     再同步，不要被後端舊資料蓋掉 */
  if(provisionalHall){ provisionalDirty=true; return; }
  /* 只靠通行證同步：身分由後端從 JWT 判斷，不送 4 個數字 */
  if(myIdentity.kind!=="member"||!myIdentity.auth) return;
  updateSavedProfile(); /* 本機快照跟著更新 */
  clearTimeout(syncTimer);
  syncTimer=setTimeout(async ()=>{
    if(myIdentity.kind!=="member"||!myIdentity.auth) return;
    try{
      const r=await rpc("update_my_member",{
        p_nickname:me.name,p_avatar:avatarPayload(),p_status:myStatus},true);
      if(r&&r.ok) syncWarned=false;
      else throw new Error((r&&r.error)||"sync failed");
    }catch(e){
      if(!syncWarned){ syncWarned=true;
        connToast("身分證資料同步失敗，造型可能沒存回去","warn",5200); }
    }
  },700);
}
/* 登入成功：把身分證裡的暱稱/造型/狀態套回來 */
function cleanLookGlobal(l){ return normalizeLook(l); }
function applyMemberProfile(data){
  if(data.avatar&&Object.keys(data.avatar).length){
    myLook=cleanLookGlobal(data.avatar); me.look=myLook;
    rebuildLook(me);
  }
  myStatus=normStatus(data.status||"online"); me.status=myStatus;
  refreshStatusBtn();
  /* 背包金幣／物品跟著會員資料回來（後端專用欄位
     members.coins / members.items；avatar.coins/items
     只剩舊快照相容，後端已不再接受前端寫入） */
  const av=data.avatar||{};
  setBackpackData(data.coins!=null?data.coins:av.coins,
    data.items!=null?data.items:av.items,data.owned_slimes);
  /* s135 單人房上鎖狀態跟著會員資料回來（後端有帶才套，
     本機 pending 未推上後端時不被舊值蓋掉） */
  if(typeof data.room_epoch==="number")
    noteRoomEpoch(myIdentity.uid,data.room_epoch);
  if(typeof data.room_locked==="boolean"&&!roomLockPending)
    applyMyRoomLock(data.room_locked,{});
}
/* ---- 入口畫面狀態 ---- */
let regAvailable=[], regLetter=null, pendingIdentity=null;
function showEntryTab(tab){
  $$(".entry-tab").forEach(b=>{
    const on=b.dataset.tab===tab;
    b.classList.toggle("sel",on);
    b.setAttribute("aria-selected",on?"true":"false");
  });
  $("#loginPanel").classList.toggle("show",tab==="login");
  $("#registerPanel").classList.toggle("show",tab==="register");
  entryClearErr();
}
function refreshEntry(){
  pendingIdentity=null; regLetter=null; regAvailable=[];
  $("#idCardView").classList.remove("show");
  $("#entryMain").style.display="";
  $("#regStep1").style.display="";
  $("#regStep2").style.display="none";
  $("#idInput").value=""; $("#regPinInput").value="";
  $("#regPassInput").value="";
  /* 申請暱稱欄預填隨機中文名（避開大廳正在用的名字） */
  $("#regNickInput").value=randomName();
  entryClearErr();
  if(memberSystemReady===false) entryNote(NOT_ENABLED_MSG);
  showEntryTab("login");
  checkMemberSystem();
}
/* ---- v1.1.3 活動閘門打卡（背景、失敗靜默）----
   enterLobby 成功後呼叫 touch_presence 一次，後端只
   更新自己、超過 1 小時才寫 last_seen_at，供每週
   深度檢查判斷過去 7 天有沒有真人使用（測試帳號
   不計入）。SQL 未跑／連不上／未核准一律靜默，
   不擋畫面、不跳提示；閘門查不到時深度檢查
   fail-open 照常跑、不誤跳。即時路徑（presence／
   房頻道／進出房）完全不動，這不是在線心跳。 */
function touchActivityPresence(){
  if(!ONLINE) return;
  try{
    Promise.resolve(rpc("touch_presence",{},true))
      .catch(()=>{});
  }catch(e){ /* 背景打卡失敗不影響進大廳 */ }
}
function enterLobby(name,opts){
  const quiet=!!(opts&&opts.quiet);
  const identity=(opts&&opts.identity)||{};
  /* 沒有身分證與有效通行證就進不了大廳（用戶資料一律
     存資料庫）；自動登入以通行證為準，4 個數字登入後
     從雲端解密取回、只供個人資料卡顯示 */
  if(identity.kind!=="member"||!/^[A-Z]$/.test(identity.letter||"")
     ||!identity.auth||(ONLINE&&!authSession)){
    provisionalHall=false;
    $("#entryOverlay").classList.add("show");
    endHallBoot();
    entryFail("登入通行證建立失敗，請重新登入；一直失敗請聯絡管理員");
    return;
  }
  myIdentity={kind:"member",letter:identity.letter,
    pin:validPin(identity.pin),
    uid:(authSession&&authSession.user&&authSession.user.id)||null,
    loginAt:identity.loginAt||0,auth:!!identity.auth};
  me.uid=myIdentity.uid;
  me.name=name; myName=name;
  entered=true;
  /* 主張這張身分證的登入（同身分證只能一處，見
     app-core 分頁主張）：記在本分頁 sessionStorage
     （重新整理沿用、不搶別處的新登入），並蓋章進
     存下的登入讓同瀏覽器舊分頁立刻下線；連線後
     presence／kick 廣播再踢掉其他裝置的舊登入。
     手動登入進來也清掉本分頁的被踢旗標。 */
  writeTabClaim(identity.letter,myIdentity.loginAt);
  clearKickedFlag();
  stampSavedClaim();
  provisionalHall=false; /* 背景驗證完成，場景本來就在畫面上 */
  $("#entryOverlay").classList.remove("show");
  /* 重新整理／自動更新前所在房間：連線前先還原完成，
     presence 一開始就報正確房間，不先在大廳出現再消失 */
  if(typeof restoreRoomSceneAfterLogin==="function")
    restoreRoomSceneAfterLogin();
  /* s135 上鎖狀態：先讀本機快取（按鈕立刻正確），再向
     後端對帳（重登／換裝置還在；SQL 未跑維持本機） */
  loadRoomLockCache(identity.letter);
  fetchMyRoomLock();
  renderOnline(); refreshLabels();
  if(!quiet) ac();
  setTimeout(()=>{ initTone(); initJoystick(); },2800);
  BackendAdapter.connect();
  /* s162 管理員後台：登入後問後端是不是管理員
     （按鈕顯示＋異常輪詢，見 app-admin.js） */
  if(typeof initAdminState==="function") initAdminState();
  touchActivityPresence(); /* v1.1.3 背景打卡，不等待 */
  wave(me);
  if(!quiet){ confettiBurst(55); SFX.wave(); toneChime(); }
  showBubble(me,"我來啦 👋",2600);
  if(ONLINE){
    /* welcome + history arrive from the messages table (Net) */
    if(!quiet&&messages.length)
      addMsg("sys","","✨ "+name+" 回到大廳了",true);
  }else if(!messages.length){
    addMsg("sys","","🏠 歡迎來到大廳客廳，點地板可以走動，生物可以抓起來玩",true);
    setTimeout(()=>addMsg("npc1","小葵","歡迎歡迎！沙發還有位置，快來坐 🛋️"),700);
    setTimeout(()=>addMsg("npc3","咪咪","嗨～我是咪咪，造型在上方可以換生物喔"),1700);
  } else if(!quiet) {
    addMsg("sys","","✨ "+name+" 回到大廳了",true);
    setTimeout(()=>{ const c=pick(
      chars.filter(x=>!x.isMe&&!x.npcSlime));
      addMsg(c.id,c.name,pick(["回來啦！想你了","歡迎回來～","剛好在聊你呢哈哈"])); },900);
  }
  /* 進大廳就把焦點給場景（自動登入 quiet 也一樣），
     按鍵立刻有反應、不用先點地板移動史萊姆；聊天
     草稿還原聚焦中（框裡有字）就不搶 */
  setTimeout(()=>{
    const a=appDoc().activeElement;
    if(a&&a.id==="chatInput"&&a.value) return;
    try{ sceneEl.focus({preventScroll:true}); }catch(e){}
  },350);
}
function setBusy(btn,busy,label){
  if(!btn) return;
  btn.disabled=busy;
  if(label) btn.dataset.label=btn.innerHTML;
  if(busy&&label) btn.textContent=label;
  if(!busy&&btn.dataset.label){ btn.innerHTML=btn.dataset.label;
    refreshIcons(); }
}
/* ---- 頁籤切換 ---- */
$$(".entry-tab").forEach(b=>b.onclick=()=>{
  showEntryTab(b.dataset.tab); SFX.pop();
  const focusId={login:"#idInput",register:"#regPassInput"}[b.dataset.tab];
  const el=$(focusId); if(el) setTimeout(()=>el.focus(),60);
});
/* ---- 骰子隨機暱稱 ---- */
function wireDice(btnId,inputId){
  const btn=$(btnId), inp=$(inputId);
  if(!btn||!inp) return;
  btn.onclick=()=>{ inp.value=randomName(inp.value.trim());
    SFX.pop(); inp.focus(); };
}
wireDice("#regNickDice","#regNickInput");
$("#loginPanel").addEventListener("submit",async e=>{
  e.preventDefault();
  if(autoLoginPending) return; /* 自動登入中，先不要手動送出 */
  const raw=$("#idInput").value.replace(/[\s-]/g,"").toUpperCase();
  const m=/^([A-Z])([0-9]{4})$/.exec(raw);
  if(!m) return entryFail("身分證格式是 1 個英文＋4 個數字，例如 K4821");
  const btn=$("#loginBtn"); setBusy(btn,true,"登入中…");
  try{
    /* 只走 member-auth 函數：驗證身分證並取得通行證。
       函數暫時連不上就提示重試，不退回舊路徑。 */
    let r=null;
    try{ r=await memberAuth({action:"login",letter:m[1],pin:m[2]}); }
    catch(_){ return entryFail(
      "登入服務暫時連不上，請稍後再按一次登入；一直連不上請聯絡管理員"); }
    if(r&&r.ok){
      const authed=await applyAuthSession(r.session,m[1]);
      if(!authed) return entryFail(
        "登入通行證建立失敗，請稍後再試；一直失敗請聯絡管理員");
    }
    if(!r||!r.ok){
      if(r&&r.error==="admin_locked")
        return entryFail("這張身分證已鎖定，請聯絡管理員解鎖");
      if(r&&r.error==="locked")
        return entryFail("這張身分證暫時鎖定了，請約 "
          +(r.retry_minutes||10)+" 分鐘後再試");
      if(r&&r.error==="bad_pin")
        return entryFail("身分證或數字不正確"
          +(r.remaining!=null?"（再錯 "+r.remaining+" 次會暫時鎖定）":""));
      return entryFail("身分證或數字不正確，再確認看看");
    }
    memberSystemReady=true; entryNote(""); entryClearErr();
    applyMemberProfile(r);
    const nick=String(r.nickname||"大廳成員").slice(0,12);
    const loginAt=(r.server_time||0)*1000||Date.now();
    /* 存登入狀態：勾記住我存 localStorage（下次開啟自動
       登入），沒勾存 sessionStorage（同分頁重新整理直接回
       大廳，關閉分頁／瀏覽器就清除） */
    saveSavedLogin({letter:m[1],nickname:nick,
      avatar:avatarPayload(),coins:myCoins,items:myItems,
      owned_slimes:[...myOwnedSlimes],
      status:myStatus,loginAt},
      $("#rememberMe").checked);
    enterLobby(nick,{identity:{
      kind:"member",letter:m[1],pin:m[2],auth:true,loginAt}});
  }catch(err){
    entryFail("連不上身分證系統，請稍後再試；一直連不上請聯絡管理員");
  }finally{ setBusy(btn,false); }
});
/* ---- 申請身分證 ---- */
function drawRegLetter(except){
  const pool=regAvailable.filter(l=>l!==except);
  regLetter=pool.length?pick(pool):(regAvailable[0]||null);
  $("#regLetter").textContent=regLetter||"—";
  $("#regLetterTxt").textContent=regLetter||"—";
  $("#regRemain").textContent=regAvailable.length
    ? "還剩餘隨機英文可申請，申請完成才鎖定"
    : "26 張身分證已經全部發完了";
  $("#regRedraw").disabled=regAvailable.length<2;
  $("#regBtn").disabled=!regLetter;
}
async function loadRegLetters(){
  const r=await rpc("available_letters",{});
  regAvailable=(r&&Array.isArray(r.letters))
    ? r.letters.filter(l=>/^[A-Z]$/.test(l)) : [];
  memberSystemReady=true; entryNote("");
  drawRegLetter(null);
}
function randomPin(except){
  let p;
  do{ p=String(Math.floor(Math.random()*10000)).padStart(4,"0"); }
  while(p===except);
  return p;
}
$("#regRedraw").onclick=()=>{ drawRegLetter(regLetter); SFX.pop(); };
$("#regPinRedraw").onclick=()=>{
  $("#regPinInput").value=randomPin($("#regPinInput").value.trim());
  SFX.pop();
};
$("#registerPanel").addEventListener("submit",async e=>{
  e.preventDefault();
  /* 第一步：先填通關密語再抽英文；密語只在送出申請時
     由後端驗證（猜錯計入鎖定），前端不預檢、不存雜湊。 */
  if(getComputedStyle($("#regStep2")).display==="none"){
    if(!$("#regPassInput").value)
      return entryFail("請先輸入通關密語");
    const btn=$("#regStep1Btn"); setBusy(btn,true,"隨機跑一組中…");
    try{
      await loadRegLetters();
      /* 英文與數字都先隨機跑一組，申請者可換、可改數字 */
      $("#regPinInput").value=randomPin(null);
      entryClearErr();
      $("#regStep1").style.display="none";
      $("#regStep2").style.display="block";
      if(!regAvailable.length)
        entryFail("26 張身分證已經全部發完了，請聯絡管理員");
      else setTimeout(()=>$("#regPinInput").focus(),60);
    }catch(err){
      if(rpcNotEnabled(err)){ memberSystemReady=false;
        entryNote(NOT_ENABLED_MSG); entryFail(NOT_ENABLED_MSG); }
      else entryFail("連不上身分證系統，請稍後再試；一直連不上請聯絡管理員");
    }finally{ setBusy(btn,false); }
    return;
  }
  /* 第二步：隨機英文＋數字（可換、可改）＋暱稱，送出申請才鎖定英文 */
  const pin=$("#regPinInput").value.trim();
  const nick=$("#regNickInput").value.trim().slice(0,12);
  if(!regLetter) return entryFail("26 張身分證已經全部發完了，請聯絡管理員");
  if(!/^[0-9]{4}$/.test(pin))
    return entryFail("請輸入 4 個數字（這就是你的密碼）");
  if(!nick) return entryFail("請先取一個暱稱喔");
  const btn=$("#regBtn"); setBusy(btn,true,"申請中…");
  try{
    /* 只走 member-auth 函數：通關密語在後端再驗一次、
       建立身分證並取得通行證；函數暫時連不上就提示重試，
       不退回舊路徑。 */
    let r=null;
    try{ r=await memberAuth({action:"register",letter:regLetter,
      pin,nickname:nick,passphrase:$("#regPassInput").value}); }
    catch(_){ return entryFail(
      "申請服務暫時連不上，請稍後再按一次申請；一直連不上請聯絡管理員"); }
    if(r&&r.ok){
      const authed=await applyAuthSession(r.session,regLetter);
      if(!authed) return entryFail(
        "身分證已申請完成，但通行證建立失敗，請改用身分證登入");
    }
    if(!r||!r.ok){
      if(r&&r.error==="register_locked")
        return entryFail("通關密語猜錯太多次，申請暫時鎖定了，請約 "
          +(r.retry_minutes||10)+" 分鐘後再試");
      if(r&&r.error==="auth_setup_failed"){
        showEntryTab("login");
        $("#idInput").value=regLetter+pin;
        return entryFail("身分證已申請完成，請直接用這張身分證登入");
      }
      if(r&&r.error==="bad_passphrase"){
        $("#regStep2").style.display="none";
        $("#regStep1").style.display="";
        return entryFail("通關密語不正確，再想想看");
      }
      if(r&&r.error==="taken"){
        /* 英文剛被別人拿走：自動重抽一個，數字與暱稱保留 */
        const taken=regLetter;
        try{ await loadRegLetters(); }catch(_){
          regAvailable=regAvailable.filter(l=>l!==taken);
          drawRegLetter(null); }
        return entryFail("英文 "+taken+" 剛被拿走了，已幫你換成 "
          +(regLetter||"—")+"，確認後再按一次申請");
      }
      return entryFail("申請沒有成功，請確認數字與暱稱再試一次");
    }
    entryClearErr();
    pendingIdentity={kind:"member",letter:regLetter,pin,auth:true,
      loginAt:(r.server_time||0)*1000||Date.now(),nickname:nick};
    $("#idCardNo").textContent=regLetter+pin;
    $("#idCardNick").textContent=nick;
    $("#entryMain").style.display="none";
    $("#idCardView").classList.add("show");
    confettiBurst(45); SFX.wave();
  }catch(err){
    if(rpcNotEnabled(err)){ memberSystemReady=false;
      entryNote(NOT_ENABLED_MSG); entryFail(NOT_ENABLED_MSG); }
    else entryFail("連不上身分證系統，請稍後再試；一直連不上請聯絡管理員");
  }finally{ setBusy(btn,false); }
});
$("#idCardOk").onclick=()=>{
  if(!pendingIdentity) return;
  const p=pendingIdentity; pendingIdentity=null;
  /* 申請完成預設記住我（可取消勾選）；沒勾只存同分頁，
     關閉分頁／瀏覽器後下次開啟要重新登入 */
  if(p.auth)
    saveSavedLogin({letter:p.letter,nickname:p.nickname,
      avatar:avatarPayload(),coins:myCoins,items:myItems,
      status:myStatus,loginAt:p.loginAt},
      $("#rememberReg").checked);
  else clearSavedLogin();
  enterLobby(p.nickname,{identity:p});
  syncMemberProfile(); /* 目前造型/狀態立刻綁上新身分證 */
};
/* ---- 個人資料改暱稱：名字旁鉛筆就地編輯，儲存後大廳立刻
   更新，身分證登入者同步存回資料庫 ---- */
function startProfNickEdit(){
  const inp=$("#profNickInput"); if(!inp) return;
  inp.value=me.name||""; delete inp.dataset.dirty;
  $("#profNickBtn").hidden=true; $("#profNickEditor").hidden=false;
  $("#profNickHint").textContent=PROF_NICK_EDIT_HINT;
  updateProfNickSave(); SFX.pop();
  inp.focus(); inp.select();
}
function endProfNickEdit(hint,refocus){
  const inp=$("#profNickInput");
  if(inp){ inp.value=me.name||""; delete inp.dataset.dirty; }
  $("#profNickEditor").hidden=true; $("#profNickBtn").hidden=false;
  $("#profNickHint").textContent=hint||PROF_NICK_HINT;
  updateProfNickSave();
  if(refocus) $("#profNickBtn").focus();
}
function commitProfileNick(){
  const inp=$("#profNickInput"); if(!inp) return;
  const name=inp.value.trim().slice(0,12);
  if(!name){
    $("#profNickHint").textContent="暱稱不能空白，輸入新暱稱或按 Esc 取消";
    inp.focus(); return;
  }
  if(name===me.name){ endProfNickEdit(PROF_NICK_HINT,true); return; }
  me.name=name; myName=name;
  if(typeof syncRoomChrome==="function") syncRoomChrome();
  renderOnline(); refreshLabels(); updatePreviewSummary(); renderProfile();
  if(ONLINE&&Net) Net.trackPresence();
  syncMemberProfile();
  endProfNickEdit("已儲存 ✓ 新暱稱已在大廳顯示，並會存回你的身分證（資料庫）",true);
  SFX.pop(); showBubble(me,"我是"+name+" 👋",1600);
}
(function(){
  const inp=$("#profNickInput"), dice=$("#profNickDice"),
    save=$("#profNickSave"), cancel=$("#profNickCancel"),
    editBtn=$("#profNickBtn");
  if(!inp) return;
  if(editBtn) editBtn.onclick=startProfNickEdit;
  inp.addEventListener("input",()=>{
    inp.dataset.dirty="1";
    $("#profNickHint").textContent=PROF_NICK_EDIT_HINT;
    updateProfNickSave();
  });
  inp.addEventListener("keydown",e=>{
    if(e.key==="Enter"&&!e.isComposing){
      e.preventDefault(); e.stopPropagation(); commitProfileNick();
    }else if(e.key==="Escape"){
      /* 只取消編輯，不要連個人資料卡一起關掉 */
      e.preventDefault(); e.stopPropagation();
      endProfNickEdit(PROF_NICK_HINT,true); SFX.pop();
    }
  });
  if(save) save.onclick=commitProfileNick;
  if(cancel) cancel.onclick=()=>{ endProfNickEdit(PROF_NICK_HINT,true); SFX.pop(); };
  if(dice) dice.onclick=()=>{
    inp.value=randomName(inp.value.trim());
    inp.dataset.dirty="1";
    $("#profNickHint").textContent=PROF_NICK_EDIT_HINT;
    updateProfNickSave(); SFX.pop(); inp.focus(); inp.select(); };
})();

/* ---- 重新整理直達大廳：快照先畫，通行證背景驗證 ----
   有存下的登入狀態（記住我 localStorage／同分頁
   sessionStorage）時，首繪就是大廳：先用快照的暱稱／
   造型／狀態畫自己與場景，聊天／在線等連線完成後補上，
   中間不出現登入口或載入頁。背景用存下的通行證還原
   session（過期會用 refresh token 續期），再向後端確認
   這張身分證仍核准；成功就留在大廳連線，失效／過期才
   清掉並回登入口提示，連不上網路則保留存下的登入、
   回入口手動登入，不卡住。 */
function showProvisionalHall(saved){
  provisionalHall=true; provisionalDirty=false;
  savedLoginStore=saved.store;
  myIdentity={kind:"member",letter:saved.letter,
    pin:null,uid:null, /* 數字驗證成功後從雲端取回 */
    loginAt:saved.loginAt||0,auth:false};
  applyMemberProfile({avatar:saved.avatar,status:saved.status,
    coins:saved.coins,items:saved.items,
    owned_slimes:saved.owned_slimes}); /* 快照顯示（含已買造型 s178），驗證後以後端為準 */
  const nick=String(saved.nickname||"大廳成員").slice(0,12)||"大廳成員";
  me.name=nick; myName=nick;
  $("#entryOverlay").classList.remove("show");
  /* 重新整理前在個人房／參觀房：首繪就留在原房間，
     不先閃大廳再跳回去（背景驗證失敗會回登入口） */
  loadRoomLockCache(saved.letter); /* 上鎖按鈕首繪就正確 */
  if(typeof restoreRoomSceneEarly==="function")
    restoreRoomSceneEarly(saved);
  renderOnline(); refreshLabels();
  /* 首繪直達大廳就先聚焦場景，背景驗證期間按鍵也有
     反應；聊天草稿焦點由 app-init 最後還原，不被搶 */
  try{ sceneEl.focus({preventScroll:true}); }catch(e){}
}
/* 背景驗證失敗／逾時：這時才回登入口並提示 */
function returnToEntry(msg){
  resetPersonalRoom(); /* 背景驗證失敗：房間狀態一併回大廳 */
  if(typeof clearChatSnapshot==="function") clearChatSnapshot();
  window.__hallConnected=false;
  provisionalHall=false; provisionalDirty=false;
  closeStylePanel(); closeBackpack();
  $$(".overlay.show").forEach(o=>{
    if(o.id!=="entryOverlay") o.classList.remove("show"); });
  hidePops(); setStatusOpen(false); setStickerOpen(false);
  setHelpOpen(false); closeOnline();
  cancelFollow(false); me.path=null; me.target=null; me.state="idle";
  myIdentity={kind:"none",letter:null,pin:null,uid:null,loginAt:0,auth:false};
  me.uid=null;
  myName=""; me.name="我";
  myLook={...DEFAULT_LOOK}; me.look=myLook; rebuildLook(me);
  myStatus="online"; me.status=myStatus; refreshStatusBtn();
  backpackPage=0; setBackpackData(0,[]);
  renderOnline(); refreshLabels();
  refreshEntry();
  $("#entryOverlay").classList.add("show");
  endHallBoot();
  if(msg) entryNote(msg);
}
async function trySavedLogin(saved){
  if(!saved||!ONLINE||entered){ endHallBoot(); return; }
  autoLoginPending=true;
  const gen=savedLoginGen;
  let cancelled=false, timedOut=false;
  const stale=()=>cancelled||gen!==savedLoginGen;
  /* 逾時就回登入口讓人手動登入，不要卡在大廳等一個
     沒回應的請求（登出取消時 gen 已變，不再動畫面） */
  const timer=setTimeout(()=>{
    cancelled=true; timedOut=true;
    if(!entered&&gen===savedLoginGen){
      autoLoginPending=false;
      returnToEntry("自動登入逾時，請手動登入。");
    }
  },12000);
  const fail=(msg,clear)=>{
    if(entered||gen!==savedLoginGen) return;
    if(clear) clearSavedLogin();
    returnToEntry(msg);
  };
  try{
    const client=await getSbClient();
    if(stale()) return; /* 逾時已回入口／已登出，不再動畫面 */
    if(!client) return fail("自動登入失敗，請手動登入。",false);
    const {data,error}=await client.auth.setSession({
      access_token:saved.access_token||"",
      refresh_token:saved.refresh_token});
    if(stale()) return;
    if(error||!data||!data.session){
      const bad=error&&(error.status===400||error.status===401
        ||error.status===403
        ||/refresh|invalid|expired|not.?found/i
          .test((error.code||"")+" "+(error.message||"")));
      return fail(bad?"存下的登入已失效，請重新登入。"
        :"自動登入連不上，請手動登入。",!!bad);
    }
    authSession=data.session;
    /* s155：存下紀錄的 letter 與 token 必須是同一人——
       session 帳號信箱不是綁定帳號 member-<英文> 就
       不進大廳（混合紀錄／別帳號殘留 session），清掉
       存下登入回入口手動登入重新綁定，不帶錯身分
       進大廳當殭屍。核對過才 setAuth／回寫 token。 */
    if(sessionLetter(data.session)!==saved.letter){
      authSession=null;
      try{ await client.auth.signOut({scope:"local"}); }
      catch(e){}
      return fail("存下的登入已失效，請重新登入。",true);
    }
    try{ client.realtime.setAuth(authSession.access_token); }catch(e){}
    updateSavedSession(authSession);
    /* 資料優先向後端拿最新（get_my_member，見
       security-upgrade.sql）；後端還沒建這個函數時，
       session 帳號已核對過，用本機快照進大廳 */
    let profile=null;
    try{
      const r=await rpc("get_my_member",{},true);
      if(r&&r.ok&&r.letter===saved.letter) profile=r;
      else return fail("存下的登入已失效，請重新登入。",true);
    }catch(e){
      if(!rpcNotEnabled(e))
        return fail("自動登入連不上，請手動登入。",false);
      profile={nickname:saved.nickname,avatar:saved.avatar,
        status:saved.status,coins:saved.coins,items:saved.items};
    }
    if(stale()||entered) return;
    memberSystemReady=true; entryNote(""); entryClearErr();
    /* 背景驗證期間改過暱稱／造型／狀態就保留改的，
       沒改才套後端最新資料；畫面一直都是大廳，不跳轉 */
    const dirty=provisionalDirty;
    if(!dirty){
      applyMemberProfile(profile);
      /* 造型面板正開著就跟著後端資料重畫選項 */
      if($("#styleOverlay").classList.contains("show")) buildStylePanel();
    }else{
      /* 暱稱／造型／狀態保留期間改的，但金幣／物品是
         後端權威資料，快照顯示值一律換成後端回傳 */
      const av=profile.avatar||{};
      setBackpackData(profile.coins!=null?profile.coins:av.coins,
        profile.items!=null?profile.items:av.items,
        profile.owned_slimes);
    }
    const nick=dirty?me.name
      :String(profile.nickname||saved.nickname||"大廳成員").slice(0,12);
    /* 主張時間（同身分證只能一處登入，見 app-core）：
       同分頁重新整理／自動更新重載沿用本分頁舊主張，
       不搶別處較新的登入；新分頁／新裝置開啟沒有
       本分頁主張，用後端 server_time 當新主張，進
       大廳後踢掉先前那個登入（舊版沿用存下的舊
       loginAt，雙分頁主張一樣大、誰都踢不掉誰）。 */
    const tabClaim=readTabClaim();
    const claimAt=(tabClaim&&tabClaim.letter===saved.letter)
      ?tabClaim.claimAt
      :((profile.server_time||0)*1000||Date.now());
    enterLobby(nick,{quiet:true,identity:{kind:"member",
      letter:saved.letter,pin:null,auth:true,
      loginAt:claimAt}});
    fetchMyPinFromCloud(); /* 個人資料卡整組顯示，跨裝置 */
    provisionalDirty=false;
    if(entered){
      /* 個人資料卡正開著就跟著最新暱稱刷新（未儲存的編輯不蓋掉） */
      if($("#profileOverlay").classList.contains("show")) renderProfile();
      updateSavedProfile(); /* 快照同步成最新資料 */
      if(dirty) syncMemberProfile(); /* 期間改的存回身分證 */
    }
  }catch(e){
    if(!stale()) fail("自動登入連不上，請手動登入。",false);
  }finally{
    clearTimeout(timer);
    /* 成功：大廳本來就在畫面上，拿掉 hall-boot 不會閃
       登入口；失敗：returnToEntry 已露出登入口並寫好提示。
       逾時已先回入口並開放手動登入，這裡不再動 pending，
       免得干擾使用者正在進行的手動登入；登出取消（gen
       已變）則完全不碰畫面與狀態。 */
    if(gen===savedLoginGen){
      endHallBoot();
      if(!timedOut) autoLoginPending=false;
    }
  }
}

