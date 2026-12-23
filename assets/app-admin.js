/* 聊聊基地 — app-admin.js（s162 新增、s163 修健康即時更新、
   s164／s165 修非管理員看得到後台鈕、v1.2.0 後台工具：
   最後登入／在線、派發、全員禮物、序號、重設數字、
   公告、管理紀錄，載入順序見 index.html，勿調換；
   v1.3.0 會員分頁重置狀態） */
"use strict";
/* ================= 管理員後台（s162） =================
   市集上架／下架／改價、看會員、解鎖帳號、備份、
   健康監控，規格見 assets/正規化總冊.md v2 第 7、
   12、13、14 類，後端在 backend-canonical.sql
   B17（管理員）／B18（備份）／B19（監控）。
   權限後端驗證：每個 admin_* RPC 開頭驗
   is_admin_member()（auth.uid 綁定＋approved＋
   is_admin），非管理員一律回 not_admin；這裡隱藏
   按鈕只是介面，不是防線，偽造請求也過不了後端。
   s162 時 SQL 還沒跑（admin_whoami 不存在）會切
   本機預覽模擬給所有登入者看入口；s164 起後端
   已啟用、拿掉自動模擬：按鈕只認後端回的
   is_admin===true，非管理員／問不到／未啟用一律
   完全隱藏，模擬碼保留但不再自動開啟。
   異常通知：管理員登入後每 5 分鐘問一次
   admin_health_summary（分頁可見時），有異常亮
   紅點＋站內提示（s162 鈴鐺與系統通知已移除）；
   不寄 email、不註冊外部服務，人不在網站上
   不會收到推播。
   s163 修「備份完健康頁還說沒備份、按重新整理
   沒反應」：健康摘要讀的是 pg_cron 每 10 分鐘
   寫的紀錄，重讀同一筆當然不變。現在開健康
   分頁、按重新整理、備份／解鎖／改市集後都走
   admin_refresh_health 即時重跑檢查再回摘要；
   每 5 分鐘輪詢維持只讀摘要（不掩蓋排程停擺）。
   即時檢查 SQL（assets/admin-health-refresh.sql）
   未跑時退回摘要並明講可能落後，備份成功另把
   本機健康狀態的最後備份與備份警告即時對齊。
   重新整理鈕有處理中／已更新時間回饋，不再
   按了像沒按。
   s164 修「一般玩家有後台按鈕」：根因是 CSS
   .toolbtn{display:inline-flex} 蓋掉 [hidden] 的
   display:none，hidden 設了也照樣顯示（後端有擋、
   點了進不去，但不該看得到）。app-admin.css 補
   #adminBtn[hidden]{display:none!important}；
   同版拿掉 s162 的自動預覽模擬開啟（後端未啟用
   時所有登入者都看得到模擬入口），按鈕只給後端
   判定 is_admin===true 的管理員。
   s165 再硬化：s164 檢查仍不完全隱藏（只靠 CSS
   藏，樣式沒載入／快取舊檔／被蓋掉就露出來），
   改成確認管理員前按鈕根本不進 DOM——index.html
   不再有靜態 #adminBtn，syncAdminBtn 只在
   is_admin===true 後才建立按鈕，非管理員／未登入
   直接移除節點。CSS 隱藏規則保留當第二道。
   v1.2.0 後台工具（後端 B21、增量
   assets/admin-tools.sql）：會員最後登入（台北時間＋
   相對時間、最近登入排序）與目前在線（presence uid
   送後端對回英文，查不到只顯示最後登入不假裝）；
   派發金幣／消耗品給單人、全員禮物（approved 真人、
   排除測試帳號，確認顯示人數總量）、後台建立／停用
   兌換序號（明碼只顯示一次）、重設身分證數字（不進
   紀錄）、公告欄（玩家登入顯示一次、關閉寫已讀）、
   管理操作紀錄。派發等操作兩段確認＋request_id 防
   連點，後端驗 is_admin 並寫帳本／audit；SQL 未跑時
   新分頁明講尚未啟用、公告靜默不擋畫面。派發／公告
   後廣播 wallet-refresh／announcement-refresh 只觸發
   對方重讀後端，不信任廣播內容（偽造也只能觸發重讀）。
   v1.3.0 重置狀態（後端 B22、增量
   assets/reset-state.sql）：會員分頁對單一會員重置
   狀態，保留資產（金幣／背包道具／已擁有史萊姆／
   暱稱／造型／留言簿不動），只清登入鎖定計數、
   狀態回 online、個人房上鎖解除、room_guests 中
   該會員 owner／guest 殘留，並嘗試撤銷 auth
   sessions 強制登出（撤不到明講下次登入生效）。
   兩段確認先列保留／清除清單，後端驗 is_admin、
   request_id 防連點、寫 audit；SQL 未跑明講尚未
   啟用，不假裝成功。 */

/* s163 pure:start */
function adminPriceError(v){
  const n=Number(v);
  if(!Number.isInteger(n)||n<1||n>999999999) return "invalid";
  return null;
}
function adminFormatTime(iso){
  const d=new Date(iso);
  if(!iso||Number.isNaN(d.getTime())) return "—";
  try{
    const parts=new Intl.DateTimeFormat("zh-TW",{
      timeZone:"Asia/Taipei",year:"numeric",month:"2-digit",
      day:"2-digit",hour:"2-digit",minute:"2-digit",
      hour12:false}).formatToParts(d);
    const get=t=>parts.find(x=>x.type===t).value;
    return get("year")+"/"+get("month")+"/"+get("day")
      +" "+get("hour")+":"+get("minute");
  }catch(e){
    const p=n=>String(n).padStart(2,"0");
    return d.getFullYear()+"/"+p(d.getMonth()+1)+"/"+p(d.getDate())
      +" "+p(d.getHours())+":"+p(d.getMinutes());
  }
}
function adminRelativeTime(iso,nowMs){
  const t=new Date(iso).getTime();
  if(!iso||Number.isNaN(t)) return "尚無紀錄";
  const diff=Math.max(0,(nowMs||Date.now())-t);
  const min=Math.floor(diff/60000);
  if(min<1) return "剛剛";
  if(min<60) return min+" 分鐘前";
  const hr=Math.floor(min/60);
  if(hr<24) return hr+" 小時前";
  const day=Math.floor(hr/24);
  if(day<30) return day+" 天前";
  const mon=Math.floor(day/30);
  if(mon<12) return mon+" 個月前";
  return Math.floor(mon/12)+" 年前";
}
function adminSortMembers(members){
  return (Array.isArray(members)?members.slice():[]).sort((a,b)=>{
    const ta=a&&a.last_seen_at?new Date(a.last_seen_at).getTime():0;
    const tb=b&&b.last_seen_at?new Date(b.last_seen_at).getTime():0;
    if(tb!==ta) return tb-ta;
    return String(a&&a.letter||"").localeCompare(
      String(b&&b.letter||""));
  });
}
function adminEligibleMembers(members){
  return (Array.isArray(members)?members:[])
    .filter(m=>m&&m.approved&&!m.is_test_account);
}
function adminGrantError(kind,qty){
  const n=Number(qty);
  if(kind==="coin")
    return Number.isInteger(n)&&n>=1&&n<=999999999
      ?null:"invalid";
  if(kind==="item")
    return Number.isInteger(n)&&n>=1&&n<=9999
      ?null:"invalid";
  return "invalid";
}
function adminRewardText(kind,itemName,qty){
  const n=Number(qty)||0;
  return kind==="coin"
    ?"金幣 "+n.toLocaleString("zh-TW")
    :(itemName||"道具")+" ×"+n.toLocaleString("zh-TW");
}
function adminCodeStatus(code,nowMs){
  if(!code) return "active";
  if(code.disabled_at) return "disabled";
  if(code.mode==="once"&&code.used_at) return "used";
  if(code.expires_at
     &&new Date(code.expires_at).getTime()<=(nowMs||Date.now()))
    return "expired";
  return "active";
}
function adminAuditLabel(action){
  return {update_catalog:"改市集",unlock_member:"解鎖",
    run_backup:"手動備份",grant_member:"派發",
    grant_all:"全員禮物",create_redeem_code:"建立序號",
    disable_redeem_code:"停用序號",reset_pin:"重設數字",
    publish_announcement:"發布公告",
    unpublish_announcement:"下架公告",
    reset_member_state:"重置狀態"}[action]||action;
}
function adminAuditDetailText(a){
  const d=(a&&a.detail)||{};
  const parts=[];
  if(d.nickname) parts.push(String(d.nickname));
  if(a&&(a.action==="grant_member"
     ||a.action==="create_redeem_code"))
    parts.push(adminRewardText(d.kind,d.item_name||d.item_id,d.qty));
  if(a&&a.action==="grant_all"){
    parts.push(adminRewardText(d.kind,d.item_name||d.item_id,d.qty));
    if(d.succeeded!==undefined)
      parts.push("成功 "+d.succeeded+"/"+(d.eligible||0)+" 人");
    if(Array.isArray(d.skipped)&&d.skipped.length)
      parts.push("跳過 "+d.skipped.length+" 人");
  }
  if(d.mode) parts.push(d.mode==="per_member"?"每人一次":"全站一次");
  if(d.body) parts.push(String(d.body));
  if(d.note) parts.push("備註："+String(d.note));
  if(d.old_price!==undefined)
    parts.push(d.old_price+" → "+d.new_price);
  if(a&&a.action==="reset_member_state"){
    if(d.room_guests_cleared!==undefined)
      parts.push("房間殘留清除 "+d.room_guests_cleared+" 筆");
    parts.push(d.sessions_revoked
      ?"已強制登出":"未強制登出（下次登入生效）");
  }
  return parts.join("・");
}
function adminBackupFileName(iso){
  const d=new Date(iso||Date.now());
  const p=n=>String(n).padStart(2,"0");
  return "liaoliao-backup-"+d.getFullYear()+p(d.getMonth()+1)
    +p(d.getDate())+"-"+p(d.getHours())+p(d.getMinutes())+".json";
}
function adminAlertsOf(health){
  const a=health&&health.detail&&health.detail.alerts;
  return Array.isArray(a)?a:[];
}
function adminAlertKey(health){
  return (health&&health.status||"unknown")+"|"
    +adminAlertsOf(health).map(a=>a.code).join(",");
}
/* s163：備份剛成功時，把本機健康狀態即時對齊
   （後端紀錄要等下一次檢查才更新，不能讓健康頁
   繼續說沒備份）；只動備份相關警告與最後備份
   時間，其他異常照舊，狀態依剩餘警告重算。 */
function adminHealthAfterBackup(health,iso){
  if(!health||!iso) return health;
  const t=new Date(iso).getTime();
  if(Number.isNaN(t)) return health;
  const d=health.detail||(health.detail={});
  const prev=d.last_backup_at
    ?new Date(d.last_backup_at).getTime():0;
  if(prev>=t) return health;
  d.last_backup_at=iso;
  if(Array.isArray(d.alerts)){
    d.alerts=d.alerts.filter(a=>
      a.code!=="no_backup"&&a.code!=="backup_stale");
    health.status=d.alerts.some(a=>a.level==="fail")
      ?"fail":d.alerts.length?"warn":"ok";
  }
  return health;
}
/* s163 pure:end */

let adminState={known:false,isAdmin:false,sim:false,letter:null};
let adminTab="catalog", adminPending=false;
let adminCatalog=[], adminMembers=[];
let adminBackup=null, adminHealth=null;
let adminHealthTimer=null, adminLastAlertKey="";
let adminFreshMissing=false; /* s163 即時檢查 SQL 未跑 */
let adminUnlockConfirm=null; /* 待確認解鎖的英文 */
let adminSimSnapshots=[];
/* v1.2.0 後台工具狀態 */
let adminOnlineLetters=new Set();
let adminCodes=[], adminAnnouncements=[], adminAudit=null;
let adminConfirm=null; /* 兩段確認 {type,summary,requestId,payload} */
let adminCreatedCode=null; /* 剛建立序號明碼，只放記憶體 */
let adminResetLetter=null;
let adminStateResetLetter=null; /* v1.3.0 待重置狀態的英文 */
let adminGrantForm={letter:"",kind:"coin",
  item_id:"summon-ticket",qty:100,note:""};
let adminGrantAllForm={kind:"coin",
  item_id:"summon-ticket",qty:100,note:""};
let adminCodeForm={code:"",mode:"per_member",kind:"coin",
  item_id:"summon-ticket",qty:100,note:"",expires:"",for_letter:""};
let adminAnnounceForm={body:""};
let announcementCurrent=null;
let announcementDismissed=new Set();
let announcementCheckAt=0, announcementChecking=false;
let walletRefreshAt=0;

function adminSimCatalog(){
  /* B10 目錄預設值（SQL 未跑時的預覽示範） */
  const slime=(id,name,icon,price,active,sort)=>
    ({kind:"slime",item_id:id,name,icon,price,active,
      limit_per_account:1,sort});
  const item=(id,name,icon,price,active,sort)=>
    ({kind:"item",item_id:id,name,icon,price,active,
      limit_per_account:null,sort});
  return [
    slime("moon","月亮史萊姆","moon",110,true,11),
    slime("sun","太陽史萊姆","sun",115,true,12),
    slime("sakura","櫻花史萊姆","sakura",120,true,13),
    slime("snow","雪史萊姆","snow",95,true,14),
    slime("rainbow","彩虹史萊姆","rainbow",90,true,15),
    slime("crystal","水晶史萊姆","crystal",95,true,16),
    slime("magma","熔岩史萊姆","magma",95,true,17),
    slime("steel","鋼鐵史萊姆","steel",90,true,18),
    slime("pearl","珍珠史萊姆","pearl",100,true,19),
    slime("ruby","紅寶石史萊姆","ruby",105,true,20),
    item("summon-ticket","史萊姆召喚券","ticket",80,true,1),
    item("coin-jar-small","小型金幣罐","jar",12,true,2),
  ];
}
function setAdminStatus(msg,kind){
  const el=$("#adminStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className="admin-status"+(msg?" show "+(kind||"info"):"");
}
function syncAdminBtn(){
  /* s165：確認管理員前按鈕不進 DOM（不靠 hidden／
     CSS 藏）；非管理員把節點整個移除，未登入與
     一般玩家畫面上完全沒有後台鈕 */
  let b=$("#adminBtn");
  if(!adminState.isAdmin){ if(b) b.remove(); return; }
  if(!b){
    const doc=appDoc();
    b=doc.createElement("button");
    b.className="toolbtn"; b.id="adminBtn";
    b.title="管理員後台：市集／會員／派發／序號／公告／備份／健康";
    b.setAttribute("aria-label","管理員後台");
    b.innerHTML='<i data-lucide="shield-check"></i>'
      +'<span class="tl">後台</span>'
      +'<span id="adminBadge" role="status"'
      +' aria-label="" hidden></span>';
    b.onclick=()=>openAdmin();
    const room=$("#roomBtn");
    if(room&&room.parentNode)
      room.parentNode.insertBefore(b,room);
    else{
      const box=$(".toolbox");
      if(!box) return;
      box.appendChild(b);
    }
    refreshIcons();
  }
  b.hidden=false;
  const alerts=adminAlertsOf(adminHealth);
  const badge=$("#adminBadge");
  if(badge){
    badge.hidden=!alerts.length;
    badge.textContent=alerts.length?String(alerts.length):"";
  }
  b.title=alerts.length
    ?"管理員後台：有 "+alerts.length+" 個異常待處理"
    :"管理員後台：市集／會員／派發／序號／公告／備份／健康";
}
function resetAdminState(){
  adminState={known:false,isAdmin:false,sim:false,letter:null};
  adminCatalog=[]; adminMembers=[];
  adminBackup=null; adminHealth=null;
  adminLastAlertKey=""; adminUnlockConfirm=null;
  adminFreshMissing=false;
  adminSimSnapshots=[];
  adminOnlineLetters=new Set();
  adminCodes=[]; adminAnnouncements=[]; adminAudit=null;
  adminConfirm=null; adminCreatedCode=null;
  adminResetLetter=null; adminStateResetLetter=null;
  announcementCurrent=null;
  announcementDismissed=new Set();
  const ann=$("#announcementOverlay");
  if(ann) ann.classList.remove("show");
  clearInterval(adminHealthTimer); adminHealthTimer=null;
  const ov=$("#adminOverlay");
  if(ov) ov.classList.remove("show");
  syncAdminBtn();
}
async function adminRpc(fn,args){
  const letter=myIdentity.letter;
  try{
    const r=await rpc(fn,args||{},true);
    if(myIdentity.kind!=="member"||myIdentity.letter!==letter)
      return {ok:false,error:"identity_changed"};
    return r||{ok:false,error:"server_error"};
  }catch(e){
    return {ok:false,
      error:rpcNotEnabled(e)?"not_enabled":"offline"};
  }
}
function adminErrText(error){
  const msgs={
    not_admin:"這個帳號不是管理員，後端已拒絕這次操作。",
    not_approved:"登入狀態已失效，請重新登入。",
    not_enabled:"管理員後台後端尚未啟用（SQL 未跑）。",
    invalid:"輸入不正確，請檢查後再試。",
    not_found:"找不到這筆資料，重新整理後台看看。",
    no_backup:"還沒有備份，先按「立即備份」做一份。",
    offline:"連不上伺服器，請稍後再試。",
    backpack_full:"對方背包格子不夠，沒有派發。",
    overflow:"對方已達上限（金幣或單格數量），沒有派發。",
    not_approved_target:"這位會員尚未核准，不能派發。",
    code_taken:"這組自訂序號已經存在（用過的也算），換一組文字。",
    invalid_code:"序號文字不正確（正規化後 1–64 字）。",
    empty:"獎勵不能是空的。",
    request_conflict:"這次操作編號已用在別的操作，請重新確認一次。",
  };
  return msgs[error]||"操作失敗，請稍後再試。";
}
/* 登入後問一次身分：後端判定 is_admin===true 才顯示
   按鈕並開始異常輪詢；非管理員、後端未啟用、連不上
   一律不顯示（s164 拿掉 s162 自動預覽模擬開啟，
   一般玩家完全看不到後台入口） */
async function initAdminState(){
  resetAdminState();
  if(myIdentity.kind!=="member"||!myIdentity.auth) return;
  checkAnnouncement(true); /* v1.2.0 公告：登入顯示一次 */
  const letter=myIdentity.letter;
  const r=await adminRpc("admin_whoami",{});
  if(myIdentity.kind!=="member"||myIdentity.letter!==letter)
    return;
  if(r&&r.ok){
    adminState={known:true,isAdmin:r.is_admin===true,
      sim:false,letter};
  }else{
    return; /* 問不到先不顯示，開個人資料或重登再問 */
  }
  syncAdminBtn();
  if(adminState.isAdmin&&!adminState.sim){
    checkAdminHealth(true);
    clearInterval(adminHealthTimer);
    adminHealthTimer=setInterval(()=>{
      if(appDoc().visibilityState==="visible")
        checkAdminHealth(true);
    },5*60*1000);
  }
}
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="visible"
     &&adminState.isAdmin&&!adminState.sim)
    checkAdminHealth(true);
});
/* fresh=true（s163）：先叫後端即時重跑健康檢查
   再回摘要，備份／解鎖完立刻反映；即時檢查 SQL
   未跑（not_enabled）退回只讀摘要並記住，本次
   登入不再重問，重新整理時明講可能落後。
   輪詢 fresh=false 只讀摘要，不掩蓋排程停擺。 */
async function checkAdminHealth(notify,fresh){
  if(!adminState.isAdmin||adminState.sim) return null;
  let r=null;
  if(fresh&&!adminFreshMissing){
    r=await adminRpc("admin_refresh_health",{});
    if(r&&r.error==="not_enabled"){
      adminFreshMissing=true; r=null;
    }
  }
  if(!r) r=await adminRpc("admin_health_summary",{});
  if(!r||!r.ok) return r||null;
  adminHealth=r;
  syncAdminBtn();
  const alerts=adminAlertsOf(r);
  const key=adminAlertKey(r);
  if(notify&&alerts.length&&key!==adminLastAlertKey){
    const first=alerts[0].message||"有異常待處理";
    connToast("⚠️ 管理員注意："+first
      +(alerts.length>1?"（共 "+alerts.length+" 個）":""),
      "warn",8000);
    SFX.err();
  }
  adminLastAlertKey=key;
  if($("#adminOverlay").classList.contains("show")
     &&adminTab==="health") renderAdmin();
  return r;
}

/* ---------- 後台面板 ---------- */
function openAdmin(){
  if(!adminState.isAdmin) return;
  adminUnlockConfirm=null;
  adminConfirm=null;
  adminStateResetLetter=null;
  setAdminStatus("");
  renderAdmin();
  $("#adminOverlay").classList.add("show");
  SFX.pop();
  loadAdminTab(adminTab);
}
/* opts.announce（s163 重新整理鈕）：完成後在狀態列
   明講已更新時間，成功失敗都有回饋，不再按了
   像沒按。健康分頁每次載入都即時重查（fresh）。 */
async function loadAdminTab(tab,opts){
  if(adminPending) return false;
  if(adminState.sim){
    if(tab==="catalog"&&!adminCatalog.length)
      adminCatalog=adminSimCatalog();
    if(tab==="members"||tab==="grant")
      adminMembers=[{letter:myIdentity.letter||"?",
        nickname:me.name||"我",approved:true,is_admin:true,
        coins:myCoins,item_count:myItems.length,
        owned_count:myOwnedSlimes.size,status:myStatus,
        admin_locked:false,locked_until:null,fail_count:0,
        daily_lock_count:0,room_locked:false,
        last_seen_at:new Date().toISOString(),
        is_test_account:false,created_at:null}];
    if(tab==="grant"&&!adminCatalog.length)
      adminCatalog=adminSimCatalog();
    if(tab==="codes"){ adminCodes=[];
      if(!adminCatalog.length) adminCatalog=adminSimCatalog(); }
    if(tab==="announce") adminAnnouncements=[];
    if(tab==="backup")
      adminBackup={snapshots:adminSimSnapshots,jobs:null};
    if(tab==="health"){
      const last=adminSimSnapshots[0];
      adminHealth={status:"warn",
        checked_at:new Date().toISOString(),
        detail:{alerts:[{code:"sim",level:"warn",
          message:"預覽模擬：SQL 跑完後這裡顯示真實健康檢查"}],
          last_backup_at:last?last.taken_at:null},
        recent:[],audit:[]};
      adminAudit=[];
    }
    renderAdmin();
    if(opts&&opts.announce)
      setAdminStatus("已更新 "+adminNowClock()
        +"（預覽模擬）","ok");
    return true;
  }
  adminPending=true; renderAdmin();
  let r=null;
  const needCatalog=async()=>{
    const c=await adminRpc("admin_list_catalog",{});
    if(c&&c.ok) adminCatalog=c.items||[];
    return c;
  };
  const needMembers=async()=>{
    const m=await adminRpc("admin_list_members",{});
    if(m&&m.ok){
      adminMembers=adminSortMembers(m.members||[]);
      /* 在線標示：presence uid 送後端對回英文；
         查不到（SQL 未跑／連不上）只標自己，
         其他人只顯示最後登入、不假裝在線 */
      adminOnlineLetters=new Set(
        myIdentity.letter?[myIdentity.letter]:[]);
      const uids=[];
      if(myIdentity.uid) uids.push(myIdentity.uid);
      (typeof chars!=="undefined"?chars:[])
        .filter(c=>c.remote&&c.uid)
        .forEach(c=>uids.push(c.uid));
      const on=await adminRpc("admin_online_letters",
        {p_uids:[...new Set(uids)].slice(0,100)});
      if(on&&on.ok&&Array.isArray(on.letters))
        adminOnlineLetters=new Set(on.letters);
    }
    return m;
  };
  if(tab==="catalog") r=await needCatalog();
  else if(tab==="members") r=await needMembers();
  else if(tab==="grant"){
    r=await needMembers();
    if(r&&r.ok) r=await needCatalog();
  }else if(tab==="codes"){
    r=await adminRpc("admin_list_redeem_codes",{});
    if(r&&r.ok){
      adminCodes=r.codes||[];
      r=await needCatalog();
      if(r&&r.ok&&!adminMembers.length){
        const m=await adminRpc("admin_list_members",{});
        if(m&&m.ok)
          adminMembers=adminSortMembers(m.members||[]);
      }
    }
  }else if(tab==="announce"){
    r=await adminRpc("admin_list_announcements",{});
    if(r&&r.ok) adminAnnouncements=r.announcements||[];
  }else if(tab==="backup") r=await adminRpc("admin_backup_status",{});
  else if(tab==="health"){
    r=await checkAdminHealth(false,true);
    if(r&&r.ok){
      const a=await adminRpc("admin_list_audit",{p_limit:50});
      adminAudit=(a&&a.ok&&Array.isArray(a.audit))
        ?a.audit:(r.audit||[]);
    }
  }
  adminPending=false;
  if(r&&r.ok){
    if(tab==="backup") adminBackup=r;
    if(opts&&opts.announce){
      if(tab==="health"&&adminFreshMissing)
        setAdminStatus("已更新 "+adminNowClock()
          +"，但即時健康檢查尚未啟用（SQL 未跑），"
          +"狀態可能落後最多 10 分鐘。","warn");
      else
        setAdminStatus("已更新 "+adminNowClock(),"ok");
    }else setAdminStatus("");
  }else if(r){
    setAdminStatus(r.error==="not_enabled"
      &&["grant","codes","announce"].includes(tab)
      ?"後台新功能尚未啟用，請先在 Supabase SQL Editor "
        +"整份跑 assets/admin-tools.sql。"
      :adminErrText(r.error),"err");
  }
  renderAdmin();
  return !!(r&&r.ok);
}
function adminNowClock(){
  const d=new Date(),p=n=>String(n).padStart(2,"0");
  return p(d.getHours())+":"+p(d.getMinutes())
    +":"+p(d.getSeconds());
}
function adminSimNote(){
  return adminState.sim
    ?'<div class="admin-sim-note">預覽模擬中：管理員後台'
      +"後端（backend-canonical v2 的 B17–B19）尚未啟用，"
      +"這裡的操作只改本頁示範、不寫資料庫，重新整理還原。"
      +"SQL 分段跑完並指定管理員後，自動變成真後台。</div>"
    :"";
}
function renderAdmin(){
  const body=$("#adminBody"); if(!body) return;
  $$("[data-admin-tab]").forEach(b=>{
    const on=b.dataset.adminTab===adminTab;
    b.classList.toggle("sel",on);
    b.setAttribute("aria-selected",on?"true":"false");
  });
  const note=$("#adminSimNote");
  if(note) note.innerHTML=adminSimNote();
  if(adminTab==="catalog") body.innerHTML=adminCatalogHtml();
  else if(adminTab==="members") body.innerHTML=adminMembersHtml();
  else if(adminTab==="grant") body.innerHTML=adminGrantHtml();
  else if(adminTab==="codes") body.innerHTML=adminCodesHtml();
  else if(adminTab==="announce") body.innerHTML=adminAnnounceHtml();
  else if(adminTab==="backup") body.innerHTML=adminBackupHtml();
  else body.innerHTML=adminHealthHtml();
  bindAdminBody();
  refreshIcons();
}
function adminCatalogHtml(){
  if(adminPending&&!adminCatalog.length)
    return '<div class="admin-empty">載入目錄中…</div>';
  if(!adminCatalog.length)
    return '<div class="admin-empty">目錄是空的。</div>';
  const group=(kind,title)=>{
    const rows=adminCatalog.filter(x=>x.kind===kind);
    if(!rows.length) return "";
    return '<h3 class="admin-group">'+title+"</h3>"
      +rows.map(x=>{
        const key=x.kind+":"+x.item_id;
        return '<div class="admin-row'+(x.active?"":" off")+'">'
          +'<span class="admin-ico" aria-hidden="true">'
          +itemIconSvg(x.icon||x.item_id)+"</span>"
          +'<span class="admin-main"><span class="admin-name">'
          +esc(String(x.name||x.item_id))+"</span>"
          +'<span class="admin-sub">'+esc(String(x.item_id))
          +(x.limit_per_account?"・每人限購 "+x.limit_per_account
            :"・不限次")
          +(x.active?"・上架中":"・已下架")+"</span></span>"
          +'<label class="admin-price">'+itemIconSvg("coin")+' '
          +'<input type="number" min="1" max="999999999" step="1"'
          +' inputmode="numeric" value="'+x.price+'"'
          +' data-admin-price="'+key+'" aria-label="'
          +esc(String(x.name||x.item_id))+'價格"></label>'
          +'<button type="button" class="admin-btn"'
          +' data-admin-save="'+key+'"'
          +(adminPending?" disabled":"")+">改價</button>"
          +'<button type="button" class="admin-btn ghost"'
          +' data-admin-toggle="'+key+'"'
          +(adminPending?" disabled":"")+">"
          +(x.active?"下架":"上架")+"</button></div>";
      }).join("");
  };
  return '<p class="admin-hint">改價或上下架後，玩家重開'
    +"市集立刻看到新價格與架上商品；已買的人不受影響。</p>"
    +group("slime","造型史萊姆")+group("item","消耗品");
}
function adminConfirmHtml(type){
  if(!adminConfirm||adminConfirm.type!==type) return "";
  return '<div class="admin-confirm" role="alertdialog"'
    +' aria-label="確認操作"><p>'+esc(adminConfirm.summary)
    +'</p><div class="admin-actions">'
    +'<button type="button" class="admin-btn danger"'
    +' data-admin-confirm="1"'
    +(adminPending?" disabled":"")+">確認，照這樣做</button>"
    +'<button type="button" class="admin-btn ghost"'
    +' data-admin-cancel-confirm="1">取消</button>'
    +"</div></div>";
}
function adminResetHtml(){
  if(!adminResetLetter) return "";
  const m=adminMembers.find(x=>x.letter===adminResetLetter);
  if(!m) return "";
  return '<div class="admin-form-card">'
    +'<h3 class="admin-group">重設身分證數字：'
    +esc(String(m.nickname||""))+"（"+esc(String(m.letter))
    +"）</h3>"
    +'<p class="admin-hint">新數字由你設定、親口告訴對方；'
    +"系統不顯示、不寫進操作紀錄。重設後舊數字立刻失效，"
    +"鎖定一併解除；對方已登入的畫面不會被踢下線，"
    +"下次登入用新數字。</p>"
    +'<div class="admin-form-grid">'
    +'<label class="admin-field"><span>新數字（4 位）</span>'
    +'<input id="resetPin1" maxlength="4" inputmode="numeric"'
    +' autocomplete="off" placeholder="••••"></label>'
    +'<label class="admin-field"><span>再打一次確認</span>'
    +'<input id="resetPin2" maxlength="4" inputmode="numeric"'
    +' autocomplete="off" placeholder="••••"></label>'
    +"</div>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn"'
    +' id="adminResetPrepare"'
    +(adminPending?" disabled":"")+">重設數字</button>"
    +'<button type="button" class="admin-btn ghost"'
    +' id="adminResetCancel">取消</button></div>'
    +adminConfirmHtml("reset")
    +"</div>";
}
/* v1.3.0 重置狀態確認卡：先把保留什麼、清什麼
   一項一項列清楚，管理員看完按「重置狀態」進
   第二段確認（adminConfirm），確認才呼叫後端 */
function adminStateResetHtml(){
  if(!adminStateResetLetter) return "";
  const m=adminMembers.find(
    x=>x.letter===adminStateResetLetter);
  if(!m) return "";
  const keep=["金幣 "+Number(m.coins||0).toLocaleString("zh-TW"),
    "背包道具 "+(m.item_count||0)+" 格",
    "已擁有史萊姆 "+(m.owned_count||0)+" 隻",
    "暱稱與造型","留言簿留言","身分證數字（密碼）"];
  const clear=["登入失敗次數與鎖定（fail_count／locked_until）",
    "當日鎖定次數與管理員鎖定",
    "在線狀態回到 online",
    "個人房上鎖解除",
    "房間訪客名單中與他相關的殘留（房主／訪客）",
    "登入工作階段（嘗試強制登出所有裝置）"];
  const list=(title,items,cls)=>'<div class="admin-reset-col '+cls+'">'
    +"<h4>"+title+"</h4><ul>"
    +items.map(x=>"<li>"+esc(x)+"</li>").join("")+"</ul></div>";
  return '<div class="admin-form-card">'
    +'<h3 class="admin-group">重置狀態：'
    +esc(String(m.nickname||""))+"（"+esc(String(m.letter))
    +"）</h3>"
    +'<p class="admin-hint">帳號卡住（被鎖、狀態異常、'
    +"房間進不去）時用：資產全部保留，只把狀態清回"
    +"剛登入的樣子。強制登出若撤不到已登入的畫面，"
    +"狀態會在對方下次登入時生效，結果會明講。</p>"
    +'<div class="admin-reset-cols">'
    +list("保留不動",keep,"keep")
    +list("清除重置",clear,"clear")
    +"</div>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn"'
    +' id="adminStateResetPrepare"'
    +(adminPending?" disabled":"")+">重置狀態</button>"
    +'<button type="button" class="admin-btn ghost"'
    +' id="adminStateResetCancel">取消</button></div>'
    +adminConfirmHtml("resetState")
    +"</div>";
}
function adminMembersHtml(){
  if(adminPending&&!adminMembers.length)
    return '<div class="admin-empty">載入會員中…</div>';
  if(!adminMembers.length)
    return '<div class="admin-empty">還沒有會員。</div>';
  const onlineCount=adminMembers
    .filter(m=>adminOnlineLetters.has(m.letter)).length;
  return '<p class="admin-hint">共 '+adminMembers.length
    +" 位會員，依最近登入排序；目前在線 "+onlineCount
    +" 人（綠色標示）。最後登入為台北時間；"
    +"在線查不到時只顯示最後登入。解鎖會清掉失敗次數"
    +"與鎖定，當日重新計數；重置狀態保留資產、只清"
    +"鎖定／狀態／房間殘留並嘗試強制登出。</p>"
    +adminResetHtml()
    +adminStateResetHtml()
    +adminMembers.map(m=>{
      const lockedUntil=m.locked_until
        &&new Date(m.locked_until)>new Date();
      const needUnlock=m.admin_locked||lockedUntil
        ||(m.fail_count||0)>0;
      const online=adminOnlineLetters.has(m.letter);
      const badges=[
        online?'<span class="admin-tag online">目前在線</span>':"",
        m.is_admin?'<span class="admin-tag admin">管理員</span>':"",
        m.is_test_account
          ?'<span class="admin-tag warn">測試帳號</span>':"",
        m.admin_locked
          ?'<span class="admin-tag bad">管理員鎖定</span>':"",
        lockedUntil&&!m.admin_locked
          ?'<span class="admin-tag warn">鎖定中</span>':"",
        !m.approved?'<span class="admin-tag warn">未核准</span>':"",
      ].join("");
      return '<div class="admin-row">'
        +'<span class="admin-letter" aria-hidden="true">'
        +esc(String(m.letter||"?"))+"</span>"
        +'<span class="admin-main"><span class="admin-name">'
        +esc(String(m.nickname||""))+badges+"</span>"
        +'<span class="admin-sub">最後登入 '
        +(m.last_seen_at
          ?adminFormatTime(m.last_seen_at)+"（"
            +adminRelativeTime(m.last_seen_at)+"）"
          :"尚無紀錄")
        +"</span>"
        +'<span class="admin-sub">'+itemIconSvg("coin")+' '
        +Number(m.coins||0).toLocaleString("zh-TW")
        +"・背包 "+(m.item_count||0)+" 格・造型 "
        +(m.owned_count||0)+" 隻"
        +(m.created_at?"・加入 "+adminFormatTime(m.created_at):"")
        +"</span></span>"
        +(needUnlock
          ?'<button type="button" class="admin-btn'
            +(adminUnlockConfirm===m.letter?" danger":"")+'"'
            +' data-admin-unlock="'+esc(String(m.letter))+'"'
            +(adminPending?" disabled":"")+">"
            +(adminUnlockConfirm===m.letter
              ?"確認解鎖":"解鎖")+"</button>"
          :'<span class="admin-ok">正常</span>')
        +'<button type="button" class="admin-btn ghost"'
        +' data-admin-reset="'+esc(String(m.letter))+'"'
        +(adminPending?" disabled":"")+">重設數字</button>"
        +'<button type="button" class="admin-btn ghost"'
        +' data-admin-state-reset="'+esc(String(m.letter))+'"'
        +(adminPending?" disabled":"")+">重置狀態</button>"
        +"</div>";
    }).join("");
}
function adminActiveItems(){
  return adminCatalog.filter(x=>x.kind==="item"&&x.active);
}
function adminItemName(itemId){
  const row=adminCatalog.find(
    x=>x.kind==="item"&&x.item_id===itemId);
  return row?row.name:itemId;
}
function adminKindField(id,value){
  return '<label class="admin-field"><span>派發種類</span>'
    +'<select id="'+id+'">'
    +'<option value="coin"'+(value==="coin"?" selected":"")
    +">金幣</option>"
    +'<option value="item"'+(value==="item"?" selected":"")
    +">消耗品</option></select></label>";
}
function adminItemField(id,value,kind){
  if(kind!=="item") return "";
  const items=adminActiveItems();
  return '<label class="admin-field"><span>消耗品</span>'
    +'<select id="'+id+'">'
    +(items.length
      ?items.map(x=>'<option value="'+esc(String(x.item_id))+'"'
        +(x.item_id===value?" selected":"")+">"
        +esc(String(x.name))+"</option>").join("")
      :'<option value="">（市集沒有上架中的消耗品）</option>')
    +"</select></label>";
}
function adminQtyField(id,value,kind){
  return '<label class="admin-field"><span>'
    +(kind==="coin"?"金幣數量":"數量")+"</span>"
    +'<input id="'+id+'" type="number" min="1" max="'
    +(kind==="coin"?"999999999":"9999")
    +'" step="1" inputmode="numeric" value="'
    +esc(String(value))+'"></label>';
}
function adminNoteField(id,value){
  return '<label class="admin-field"><span>備註（可空，寫進帳本）</span>'
    +'<input id="'+id+'" maxlength="60" value="'
    +esc(String(value||""))+'" placeholder="例如：聖誕禮物"></label>';
}
function adminGrantHtml(){
  const eligible=adminEligibleMembers(adminMembers);
  const approved=adminMembers.filter(m=>m.approved);
  if(!adminGrantForm.letter&&approved.length)
    adminGrantForm.letter=approved[0].letter;
  return '<div class="admin-form-card">'
    +'<h3 class="admin-group">派發給單一會員</h3>'
    +'<p class="admin-hint">選會員、金幣或市集消耗品、數量，'
    +"確認後直接進對方背包，後端寫帳本與操作紀錄；"
    +"連點不會重複派發。</p>"
    +'<div class="admin-form-grid">'
    +'<label class="admin-field"><span>會員</span>'
    +'<select id="grantLetter">'
    +approved.map(m=>'<option value="'+esc(String(m.letter))+'"'
      +(m.letter===adminGrantForm.letter?" selected":"")+">"
      +esc(String(m.nickname||""))+"（"+esc(String(m.letter))
      +"）</option>").join("")
    +"</select></label>"
    +adminKindField("grantKind",adminGrantForm.kind)
    +adminItemField("grantItem",adminGrantForm.item_id,
      adminGrantForm.kind)
    +adminQtyField("grantQty",adminGrantForm.qty,
      adminGrantForm.kind)
    +adminNoteField("grantNote",adminGrantForm.note)
    +"</div>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn primary"'
    +' id="adminGrantPrepare"'
    +(adminPending||!approved.length?" disabled":"")
    +">派發</button></div>"
    +adminConfirmHtml("grant")
    +"</div>"
    +'<div class="admin-form-card">'
    +'<h3 class="admin-group">全員禮物</h3>'
    +'<p class="admin-hint">一鍵派給所有已核准真人共 '
    +eligible.length+" 人（含你自己，排除測試帳號與"
    +"未核准）。背包滿或達上限的人會跳過並在結果列出，"
    +"其他人照常收到。</p>"
    +'<div class="admin-form-grid">'
    +adminKindField("grantAllKind",adminGrantAllForm.kind)
    +adminItemField("grantAllItem",adminGrantAllForm.item_id,
      adminGrantAllForm.kind)
    +adminQtyField("grantAllQty",adminGrantAllForm.qty,
      adminGrantAllForm.kind)
    +adminNoteField("grantAllNote",adminGrantAllForm.note)
    +"</div>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn primary"'
    +' id="adminGrantAllPrepare"'
    +(adminPending||!eligible.length?" disabled":"")
    +">派給全員（"+eligible.length+" 人）</button></div>"
    +adminConfirmHtml("grantAll")
    +"</div>";
}
function adminCodeRewardText(c){
  const parts=[];
  if(Number(c.coins)>0)
    parts.push("金幣 "+Number(c.coins).toLocaleString("zh-TW"));
  (Array.isArray(c.items)?c.items:[]).forEach(it=>{
    parts.push(String(it.name||it.id)+" ×"+(it.qty||1));
  });
  return parts.join("、")||"—";
}
function adminCodesHtml(){
  const created=adminCreatedCode
    ?'<div class="admin-created-code" role="status">'
      +'<p>序號建立成功，明碼只顯示這一次，請立刻抄下來'
      +"或複製給對方；關掉這裡就查不回來，只能停用重發。</p>"
      +'<div class="admin-code-row">'
      +'<input id="adminCreatedCodeText" readonly value="'
      +esc(String(adminCreatedCode.code))+'" aria-label="剛建立的序號">'
      +'<button type="button" class="admin-btn"'
      +' id="adminCopyCode">複製</button>'
      +'<button type="button" class="admin-btn ghost"'
      +' id="adminDismissCode">我抄好了</button></div></div>'
    :"";
  const list=adminCodes.length
    ?adminCodes.map(c=>{
      const status=adminCodeStatus(c);
      const statusTxt={active:"可用",used:"已領完",
        expired:"已到期",disabled:"已停用"}[status];
      return '<div class="admin-row'+(status==="active"?"":" off")+'">'
        +'<span class="admin-main"><span class="admin-name">'
        +"序號 #"+c.id+"・"+esc(adminCodeRewardText(c))
        +'<span class="admin-tag'
        +(status==="active"?" online":" warn")+'">'
        +statusTxt+"</span></span>"
        +'<span class="admin-sub">'
        +(c.mode==="per_member"?"每人一次":"全站一次")
        +"・已領 "+(c.claimed||0)+" 人"
        +(c.for_letter?"・指定 "+esc(String(c.for_letter)):"")
        +(c.note?"・"+esc(String(c.note)):"")
        +"・建立 "+adminFormatTime(c.created_at)
        +(c.expires_at?"・到期 "+adminFormatTime(c.expires_at):"")
        +(c.used_at?"・領取 "+adminFormatTime(c.used_at):"")
        +"</span></span>"
        +(status==="active"
          ?'<button type="button" class="admin-btn ghost"'
            +' data-admin-disable-code="'+c.id+'"'
            +(adminPending?" disabled":"")+">停用</button>"
          :"")
        +"</div>";
    }).join("")
    :'<div class="admin-empty">還沒有序號。</div>';
  return created
    +'<div class="admin-form-card">'
    +'<h3 class="admin-group">建立兌換序號</h3>'
    +'<p class="admin-hint">序號文字留空就隨機產生；'
    +"自訂可用中文。獎勵選金幣或市集消耗品；"
    +"全站一次是先領先得，每人一次是每張身分證各領一次。"
    +"資料庫只存雜湊，明碼只在建立時顯示一次。</p>"
    +'<div class="admin-form-grid">'
    +'<label class="admin-field"><span>序號文字（留空＝隨機）</span>'
    +'<input id="codeCode" maxlength="64" value="'
    +esc(String(adminCodeForm.code||""))
    +'" placeholder="例如：聖誕快樂"></label>'
    +'<label class="admin-field"><span>領取方式</span>'
    +'<select id="codeMode">'
    +'<option value="per_member"'
    +(adminCodeForm.mode==="per_member"?" selected":"")
    +">每人一次</option>"
    +'<option value="once"'
    +(adminCodeForm.mode==="once"?" selected":"")
    +">全站一次</option></select></label>"
    +adminKindField("codeKind",adminCodeForm.kind)
    +adminItemField("codeItem",adminCodeForm.item_id,
      adminCodeForm.kind)
    +adminQtyField("codeQty",adminCodeForm.qty,
      adminCodeForm.kind)
    +'<label class="admin-field"><span>到期天數（留空＝不過期）</span>'
    +'<input id="codeExpires" type="number" min="1" max="3650"'
    +' step="1" inputmode="numeric" value="'
    +esc(String(adminCodeForm.expires||""))+'"></label>'
    +'<label class="admin-field"><span>指定會員（可空）</span>'
    +'<select id="codeFor"><option value="">不限</option>'
    +adminMembers.filter(m=>m.approved).map(m=>
      '<option value="'+esc(String(m.letter))+'"'
      +(m.letter===adminCodeForm.for_letter?" selected":"")+">"
      +esc(String(m.nickname||""))+"（"+esc(String(m.letter))
      +"）</option>").join("")
    +"</select></label>"
    +adminNoteField("codeNote",adminCodeForm.note)
    +"</div>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn primary"'
    +' id="adminCodePrepare"'
    +(adminPending?" disabled":"")+">建立序號</button></div>"
    +adminConfirmHtml("createCode")
    +"</div>"
    +'<h3 class="admin-group">序號清單（最近 100 組）</h3>'
    +adminConfirmHtml("disableCode")
    +list;
}
function adminAnnounceHtml(){
  const list=adminAnnouncements.length
    ?adminAnnouncements.map(a=>
      '<div class="admin-row'+(a.active?"":" off")+'">'
      +'<span class="admin-main"><span class="admin-name">'
      +esc(String(a.body||""))
      +(a.active?'<span class="admin-tag online">目前公告</span>'
        :'<span class="admin-tag warn">已下架</span>')
      +'</span><span class="admin-sub">發布 '
      +adminFormatTime(a.created_at)+"・已讀 "
      +(a.read_count||0)+" 人"
      +(a.unpublished_at
        ?"・下架 "+adminFormatTime(a.unpublished_at):"")
      +"</span></span>"
      +(a.active
        ?'<button type="button" class="admin-btn ghost"'
          +' data-admin-unpublish="'+a.id+'"'
          +(adminPending?" disabled":"")+">下架</button>"
        :"")
      +"</div>").join("")
    :'<div class="admin-empty">還沒有公告。</div>';
  return '<div class="admin-form-card">'
    +'<h3 class="admin-group">發布公告</h3>'
    +'<p class="admin-hint">玩家登入時顯示一次，關閉後'
    +"不再重複跳；在線的人會立刻收到。發布新公告會"
    +"取代目前公告（舊的自動下架）。最多 200 字。</p>"
    +'<label class="admin-field"><span>公告內容</span>'
    +'<textarea id="announceBody" maxlength="200" rows="3"'
    +' placeholder="例如：本週五晚上大廳聚會，記得來喔">'
    +esc(String(adminAnnounceForm.body||""))
    +"</textarea></label>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn primary"'
    +' id="adminAnnouncePrepare"'
    +(adminPending?" disabled":"")+">發布公告</button></div>"
    +adminConfirmHtml("publish")
    +"</div>"
    +'<h3 class="admin-group">公告紀錄</h3>'
    +adminConfirmHtml("unpublish")
    +list;
}
function adminJobsHtml(jobs){
  if(!jobs)
    return '<p class="admin-hint">排程狀態讀不到'
      +"（pg_cron 可能未啟用，SQL 跑完後再看）。</p>";
  const names={"lobby-cleanup-messages":"訊息清理（每日 03:17）",
    "lobby-daily-backup":"每日備份（03:37）",
    "lobby-health-check":"健康檢查（每 10 分鐘）"};
  return Object.keys(names).map(name=>{
    const j=jobs.find(x=>x.jobname===name);
    return '<div class="admin-row"><span class="admin-main">'
      +'<span class="admin-name">'+names[name]+"</span>"
      +'<span class="admin-sub">'+name+"</span></span>"
      +(j&&j.active
        ?'<span class="admin-ok">啟用中</span>'
        :'<span class="admin-tag bad">未啟用</span>')
      +"</div>";
  }).join("");
}
function adminBackupHtml(){
  const snaps=(adminBackup&&adminBackup.snapshots)||[];
  return '<p class="admin-hint">每天台北 03:37 自動備份'
    +"（保留 30 份，只複製不刪正式資料）。建議每月下載"
    +"一份存自己電腦；匯出檔含會員密碼雜湊，視同密碼檔"
    +"私人保存，不要上傳或傳給任何人。</p>"
    +'<div class="admin-actions">'
    +'<button type="button" class="admin-btn primary"'
    +' id="adminBackupRun"'+(adminPending?" disabled":"")
    +">立即備份</button>"
    +'<button type="button" class="admin-btn"'
    +' id="adminBackupDownload"'
    +((adminPending||!snaps.length)?" disabled":"")
    +">下載最新備份 JSON</button></div>"
    +(snaps.length
      ?snaps.map(sn=>'<div class="admin-row">'
        +'<span class="admin-main"><span class="admin-name">'
        +adminFormatTime(sn.taken_at)
        +(sn.label==="manual"?"（手動）":"（自動）")+"</span>"
        +'<span class="admin-sub">'+(sn.table_count||0)
        +" 張表・共 "+Number(sn.total_rows||0)
        .toLocaleString("zh-TW")+" 列</span></span></div>")
        .join("")
      :'<div class="admin-empty">還沒有備份，按「立即備份」'
        +"做第一份。</div>")
    +'<h3 class="admin-group">排程</h3>'
    +adminJobsHtml(adminBackup&&adminBackup.jobs);
}
function adminHealthHtml(){
  const h=adminHealth;
  if(!h) return '<div class="admin-empty">'
    +(adminPending?"檢查中…":"尚無健康檢查資料。")+"</div>";
  const alerts=adminAlertsOf(h);
  const d=h.detail||{};
  const statusTxt={ok:"✅ 一切正常",warn:"⚠️ 有警告",
    fail:"🔴 有異常",unknown:"❔ 尚無檢查紀錄"}[h.status]
    ||h.status;
  const counts=[
    ["會員",d.members],["已核准",d.approved],
    ["管理員鎖定中",d.admin_locked],
    ["市集上架中",d.catalog_active],
    ["聊天訊息",d.messages],
  ].filter(x=>x[1]!==undefined&&x[1]!==null)
   .map(x=>'<span class="admin-count">'+x[0]+" <b>"
     +Number(x[1]).toLocaleString("zh-TW")+"</b></span>")
   .join("");
  const recent=(h.recent||[]).map(r=>
    '<span class="admin-dot '+esc(String(r.status))+'" title="'
    +adminFormatTime(r.checked_at)+" "+esc(String(r.status))
    +'"></span>').join("");
  const auditRows=Array.isArray(adminAudit)?adminAudit:(h.audit||[]);
  const audit=auditRows.map(a=>{
    const detail=adminAuditDetailText(a);
    return '<div class="admin-row"><span class="admin-main">'
      +'<span class="admin-name">'
      +esc(String(adminAuditLabel(a.action)))+" "
      +esc(String(a.target||""))+"</span>"
      +(detail?'<span class="admin-sub">'+esc(detail)+"</span>":"")
      +'<span class="admin-sub">'
      +adminFormatTime(a.created_at)+"・管理員 "
      +esc(String(a.actor_letter||"?"))+"</span></span></div>";
  }).join("");
  return '<div class="admin-health-head"><span class="admin-health-status '
    +esc(String(h.status))+'">'+statusTxt+"</span>"
    +'<span class="admin-sub">最後檢查 '
    +adminFormatTime(h.checked_at)
    +"・最後備份 "+adminFormatTime(d.last_backup_at)
    +"</span></div>"
    +(alerts.length
      ?alerts.map(a=>'<div class="admin-alert '
        +esc(String(a.level||"warn"))+'">'
        +esc(String(a.message||a.code||""))+"</div>").join("")
      :'<p class="admin-hint">目前沒有異常。健康檢查每 '
        +"10 分鐘自動跑，有異常會亮紅點並通知你。</p>")
    +(counts?'<div class="admin-counts">'+counts+"</div>":"")
    +(recent?'<p class="admin-hint">最近檢查（新→舊）：'
      +recent+"</p>":"")
    +'<h3 class="admin-group">排程</h3>'
    +adminJobsHtml(d.jobs)
    +'<h3 class="admin-group">管理操作紀錄（最近 50 筆）</h3>'
    +(audit||'<div class="admin-empty">還沒有操作紀錄。</div>');
}
function bindAdminBody(){
  $$("[data-admin-save]").forEach(b=>b.onclick=()=>{
    const [kind,id]=b.dataset.adminSave.split(":");
    const inp=$('[data-admin-price="'
      +b.dataset.adminSave+'"]');
    saveAdminCatalog(kind,id,inp?inp.value:null,null);
  });
  $$("[data-admin-toggle]").forEach(b=>b.onclick=()=>{
    const [kind,id]=b.dataset.adminToggle.split(":");
    const row=adminCatalog.find(
      x=>x.kind===kind&&x.item_id===id);
    if(row) saveAdminCatalog(kind,id,row.price,!row.active);
  });
  $$("[data-admin-unlock]").forEach(b=>b.onclick=()=>{
    const letter=b.dataset.adminUnlock;
    if(adminUnlockConfirm!==letter){
      adminUnlockConfirm=letter; renderAdmin(); return;
    }
    adminUnlockConfirm=null;
    unlockAdminMember(letter);
  });
  $$("[data-admin-reset]").forEach(b=>b.onclick=()=>{
    adminResetLetter=b.dataset.adminReset;
    adminConfirm=null;
    renderAdmin();
    const inp=$("#resetPin1");
    if(inp) inp.focus();
  });
  const resetCancel=$("#adminResetCancel");
  if(resetCancel) resetCancel.onclick=()=>{
    adminResetLetter=null; adminConfirm=null; renderAdmin();
  };
  const resetPrepare=$("#adminResetPrepare");
  if(resetPrepare) resetPrepare.onclick=adminPrepareReset;
  $$("[data-admin-state-reset]").forEach(b=>b.onclick=()=>{
    adminStateResetLetter=b.dataset.adminStateReset;
    adminResetLetter=null;
    adminConfirm=null;
    renderAdmin();
    const btn=$("#adminStateResetPrepare");
    if(btn) btn.focus();
  });
  const stateResetCancel=$("#adminStateResetCancel");
  if(stateResetCancel) stateResetCancel.onclick=()=>{
    adminStateResetLetter=null; adminConfirm=null;
    renderAdmin();
  };
  const stateResetPrepare=$("#adminStateResetPrepare");
  if(stateResetPrepare)
    stateResetPrepare.onclick=adminPrepareStateReset;
  ["resetPin1","resetPin2"].forEach(id=>{
    const el=$("#"+id);
    if(el) el.addEventListener("input",adminClearConfirmDom);
  });
  /* 派發／序號／公告表單：輸入即存狀態並取消待確認，
     種類切換重畫顯示道具選單 */
  const bindForm=(ids,onKind)=>{
    ids.forEach(id=>{
      const el=$("#"+id);
      if(!el) return;
      el.addEventListener("input",adminClearConfirmDom);
      el.addEventListener("change",()=>{
        adminClearConfirmDom();
        if(onKind&&id===onKind){
          if(id==="grantKind")
            adminGrantForm.kind=el.value;
          else if(id==="grantAllKind")
            adminGrantAllForm.kind=el.value;
          else if(id==="codeKind")
            adminCodeForm.kind=el.value;
          renderAdmin();
        }
      });
    });
  };
  bindForm(["grantLetter","grantKind","grantItem",
    "grantQty","grantNote"],"grantKind");
  bindForm(["grantAllKind","grantAllItem",
    "grantAllQty","grantAllNote"],"grantAllKind");
  bindForm(["codeCode","codeMode","codeKind","codeItem",
    "codeQty","codeExpires","codeFor","codeNote"],"codeKind");
  bindForm(["announceBody"],null);
  const grantPrepare=$("#adminGrantPrepare");
  if(grantPrepare)
    grantPrepare.onclick=()=>adminPrepareGrant(false);
  const grantAllPrepare=$("#adminGrantAllPrepare");
  if(grantAllPrepare)
    grantAllPrepare.onclick=()=>adminPrepareGrant(true);
  const codePrepare=$("#adminCodePrepare");
  if(codePrepare) codePrepare.onclick=adminPrepareCode;
  const announcePrepare=$("#adminAnnouncePrepare");
  if(announcePrepare)
    announcePrepare.onclick=adminPreparePublish;
  $$("[data-admin-disable-code]").forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.adminDisableCode);
    const c=adminCodes.find(x=>x.id===id);
    adminSetConfirm("disableCode",
      "確定停用序號 #"+id+"（"
      +(c?adminCodeRewardText(c):"")+"）？"
      +"還沒領的人之後領不到，已領到的不受影響。",
      {id});
  });
  $$("[data-admin-unpublish]").forEach(b=>b.onclick=()=>{
    const id=Number(b.dataset.adminUnpublish);
    const a=adminAnnouncements.find(x=>x.id===id);
    adminSetConfirm("unpublish",
      "確定下架公告「"+(a?a.body:"")+"」？"
      +"還沒看過的人之後不會再看到。",
      {id});
  });
  $$("[data-admin-confirm]").forEach(b=>b.onclick=
    adminExecuteConfirm);
  $$("[data-admin-cancel-confirm]").forEach(b=>b.onclick=()=>{
    adminConfirm=null; renderAdmin();
  });
  const copyBtn=$("#adminCopyCode");
  if(copyBtn) copyBtn.onclick=async()=>{
    const inp=$("#adminCreatedCodeText");
    if(!inp) return;
    inp.focus(); inp.select();
    try{
      await navigator.clipboard.writeText(inp.value);
      setAdminStatus("序號已複製。","ok");
    }catch(e){
      setAdminStatus("複製被瀏覽器擋下，序號已反白，"
        +"請按 Ctrl+C 複製。","warn");
    }
  };
  const dismissBtn=$("#adminDismissCode");
  if(dismissBtn) dismissBtn.onclick=()=>{
    adminCreatedCode=null; renderAdmin();
  };
  const run=$("#adminBackupRun");
  if(run) run.onclick=runAdminBackup;
  const dl=$("#adminBackupDownload");
  if(dl) dl.onclick=downloadAdminBackup;
}
function adminRequestId(){
  try{
    if(window.crypto&&crypto.randomUUID)
      return crypto.randomUUID();
  }catch(e){}
  return "req-"+Date.now().toString(36)+"-"
    +Math.random().toString(36).slice(2,12);
}
function adminClearConfirmDom(){
  adminConfirm=null;
  const box=$(".admin-confirm");
  if(box) box.remove();
}
function adminSetConfirm(type,summary,payload){
  adminConfirm={type,summary,payload,
    requestId:adminRequestId()};
  renderAdmin();
}
function adminFormValue(id){
  const el=$("#"+id);
  return el?el.value:"";
}
function adminReadGrantForm(all){
  const f=all?adminGrantAllForm:adminGrantForm;
  const pre=all?"grantAll":"grant";
  if(!all) f.letter=adminFormValue("grantLetter")||f.letter;
  f.kind=adminFormValue(pre+"Kind")||f.kind;
  if(f.kind==="item")
    f.item_id=adminFormValue(pre+"Item")||f.item_id;
  f.qty=Number(adminFormValue(pre+"Qty"))||0;
  f.note=adminFormValue(pre+"Note").slice(0,60);
  return f;
}
function adminPrepareGrant(all){
  if(adminPending) return;
  const f=adminReadGrantForm(all);
  if(adminGrantError(f.kind,f.qty)){
    setAdminStatus(f.kind==="coin"
      ?"金幣數量要是 1 到 999,999,999 的整數。"
      :"道具數量要是 1 到 9,999 的整數。","err");
    SFX.err(); return;
  }
  if(f.kind==="item"
     &&!adminActiveItems().some(x=>x.item_id===f.item_id)){
    setAdminStatus("市集沒有上架中的這個消耗品，"
      +"先到市集分頁上架。","err");
    SFX.err(); return;
  }
  const reward=adminRewardText(
    f.kind,adminItemName(f.item_id),f.qty);
  if(all){
    const eligible=adminEligibleMembers(adminMembers);
    if(!eligible.length){
      setAdminStatus("沒有可派發的已核准真人。","err");
      SFX.err(); return;
    }
    const total=f.qty*eligible.length;
    adminSetConfirm("grantAll",
      "確定派給全員 "+eligible.length+" 人，每人 "+reward
      +"，總共 "+(f.kind==="coin"
        ?"金幣 "+total.toLocaleString("zh-TW")
        :adminItemName(f.item_id)+" ×"
          +total.toLocaleString("zh-TW"))
      +"？含你自己，排除測試帳號；背包滿或達上限的人"
      +"會跳過並列出。",
      {kind:f.kind,item_id:f.kind==="item"?f.item_id:null,
       qty:f.qty,note:f.note});
    return;
  }
  const m=adminMembers.find(x=>x.letter===f.letter);
  if(!m||!m.approved){
    setAdminStatus("請先選一位已核准會員。","err");
    SFX.err(); return;
  }
  adminSetConfirm("grant",
    "確定派發 "+reward+" 給 "+m.nickname+"（"+m.letter
    +"）？會直接進對方背包並寫帳本。",
    {letter:f.letter,kind:f.kind,
     item_id:f.kind==="item"?f.item_id:null,
     qty:f.qty,note:f.note,nickname:m.nickname});
}
function adminPrepareReset(){
  if(adminPending||!adminResetLetter) return;
  const pin=adminFormValue("resetPin1");
  const pin2=adminFormValue("resetPin2");
  const m=adminMembers.find(x=>x.letter===adminResetLetter);
  if(!/^[0-9]{4}$/.test(pin)){
    setAdminStatus("新數字要是剛好 4 位數字。","err");
    SFX.err(); return;
  }
  if(pin!==pin2){
    setAdminStatus("兩次打的新數字不一樣，請再確認。","err");
    SFX.err(); return;
  }
  adminSetConfirm("reset",
    "確定重設 "+(m?m.nickname:"")+"（"+adminResetLetter
    +"）的身分證數字？舊數字立刻失效、鎖定解除；"
    +"新數字不會顯示在紀錄裡，請親口告訴對方。",
    {letter:adminResetLetter,pin,
     nickname:m?m.nickname:""});
}
function adminPrepareStateReset(){
  if(adminPending||!adminStateResetLetter) return;
  const m=adminMembers.find(
    x=>x.letter===adminStateResetLetter);
  adminSetConfirm("resetState",
    "確定重置 "+(m?m.nickname:"")+"（"+adminStateResetLetter
    +"）的狀態？金幣、背包道具、已擁有史萊姆、暱稱、"
    +"造型、留言簿與身分證數字全部保留；只清登入鎖定、"
    +"狀態回 online、個人房解鎖、房間訪客殘留，並嘗試"
    +"強制登出所有裝置。",
    {letter:adminStateResetLetter,
     nickname:m?m.nickname:""});
}
function adminPrepareCode(){
  if(adminPending) return;
  const f=adminCodeForm;
  f.code=adminFormValue("codeCode").trim();
  f.mode=adminFormValue("codeMode")||f.mode;
  f.kind=adminFormValue("codeKind")||f.kind;
  if(f.kind==="item")
    f.item_id=adminFormValue("codeItem")||f.item_id;
  f.qty=Number(adminFormValue("codeQty"))||0;
  f.expires=adminFormValue("codeExpires").trim();
  f.for_letter=adminFormValue("codeFor")||"";
  f.note=adminFormValue("codeNote").slice(0,60);
  if(adminGrantError(f.kind,f.qty)){
    setAdminStatus("獎勵數量不正確，請檢查。","err");
    SFX.err(); return;
  }
  if(f.kind==="item"
     &&!adminActiveItems().some(x=>x.item_id===f.item_id)){
    setAdminStatus("市集沒有上架中的這個消耗品。","err");
    SFX.err(); return;
  }
  const expires=f.expires?Number(f.expires):null;
  if(expires!==null
     &&(!Number.isInteger(expires)||expires<1||expires>3650)){
    setAdminStatus("到期天數要是 1 到 3650 的整數，"
      +"或留空不過期。","err");
    SFX.err(); return;
  }
  const reward=adminRewardText(
    f.kind,adminItemName(f.item_id),f.qty);
  adminSetConfirm("createCode",
    "確定建立序號："+(f.code?"自訂「"+f.code+"」":"隨機產生")
    +"、"+(f.mode==="per_member"?"每人一次":"全站一次")
    +"、獎勵 "+reward
    +(expires?"、"+expires+" 天後到期":"、不過期")
    +(f.for_letter?"、指定 "+f.for_letter:"")
    +"？明碼只在建立後顯示一次。",
    {code:f.code||null,mode:f.mode,kind:f.kind,
     item_id:f.kind==="item"?f.item_id:null,qty:f.qty,
     note:f.note,expires_days:expires,
     for_letter:f.for_letter||null});
}
function adminPreparePublish(){
  if(adminPending) return;
  const body=adminFormValue("announceBody").trim();
  adminAnnounceForm.body=body;
  if(!body||body.length>200){
    setAdminStatus("公告內容要是 1 到 200 字。","err");
    SFX.err(); return;
  }
  adminSetConfirm("publish",
    "確定發布公告「"+body+"」？在線的人會立刻看到，"
    +"其他人下次登入顯示一次；目前公告會被取代下架。",
    {body});
}
async function adminExecuteConfirm(){
  if(adminPending||!adminConfirm) return;
  const confirm=adminConfirm;
  const p=confirm.payload||{};
  if(adminState.sim){
    adminConfirm=null;
    setAdminStatus("預覽模擬：操作未寫資料庫。","ok");
    renderAdmin(); return;
  }
  adminPending=true; renderAdmin();
  let r=null;
  if(confirm.type==="grant")
    r=await adminRpc("admin_grant_member",{
      p_letter:p.letter,p_kind:p.kind,p_item_id:p.item_id,
      p_qty:p.qty,p_note:p.note,
      p_request_id:confirm.requestId});
  else if(confirm.type==="grantAll")
    r=await adminRpc("admin_grant_all",{
      p_kind:p.kind,p_item_id:p.item_id,p_qty:p.qty,
      p_note:p.note,p_request_id:confirm.requestId});
  else if(confirm.type==="reset")
    r=await adminRpc("admin_reset_pin",{
      p_letter:p.letter,p_pin:p.pin,
      p_request_id:confirm.requestId});
  else if(confirm.type==="resetState")
    r=await adminRpc("admin_reset_member_state",{
      p_letter:p.letter,
      p_request_id:confirm.requestId});
  else if(confirm.type==="createCode")
    r=await adminRpc("admin_create_redeem_code",{
      p_code:p.code,p_mode:p.mode,p_kind:p.kind,
      p_item_id:p.item_id,p_qty:p.qty,p_note:p.note,
      p_expires_days:p.expires_days,
      p_for_letter:p.for_letter,
      p_request_id:confirm.requestId});
  else if(confirm.type==="disableCode")
    r=await adminRpc("admin_disable_redeem_code",{
      p_id:p.id,p_request_id:confirm.requestId});
  else if(confirm.type==="publish")
    r=await adminRpc("admin_publish_announcement",{
      p_body:p.body,p_request_id:confirm.requestId});
  else if(confirm.type==="unpublish")
    r=await adminRpc("admin_unpublish_announcement",{
      p_id:p.id,p_request_id:confirm.requestId});
  adminPending=false;
  adminConfirm=null;
  if(!r||!r.ok){
    setAdminStatus(r&&r.error==="not_enabled"
      &&confirm.type==="resetState"
      ?"重置狀態尚未啟用，請先在 Supabase SQL Editor "
        +"整份跑 assets/reset-state.sql。"
      :adminErrText(r&&r.error),"err");
    SFX.err(); renderAdmin(); return;
  }
  SFX.pop();
  if(confirm.type==="grant"){
    setAdminStatus("已派發 "
      +adminRewardText(p.kind,adminItemName(p.item_id),p.qty)
      +" 給 "+(r.nickname||p.nickname||p.letter)+"。","ok");
    if(Net&&Net.sendWalletRefresh) Net.sendWalletRefresh();
    if(p.letter===myIdentity.letter
       &&typeof refreshWallet==="function") refreshWallet();
    await loadAdminTab("grant");
    setAdminStatus("已派發 "
      +adminRewardText(p.kind,adminItemName(p.item_id),p.qty)
      +" 給 "+(r.nickname||p.nickname||p.letter)+"。","ok");
  }else if(confirm.type==="grantAll"){
    const skipped=Array.isArray(r.skipped)?r.skipped:[];
    const msg="全員禮物完成：成功 "+(r.succeeded||0)
      +"/"+(r.eligible||0)+" 人"
      +(skipped.length
        ?"；跳過 "+skipped.map(x=>x.nickname||x.letter)
          .join("、")+"（背包滿或達上限）":"")+"。";
    if(Net&&Net.sendWalletRefresh) Net.sendWalletRefresh();
    if(typeof refreshWallet==="function") refreshWallet();
    await loadAdminTab("grant");
    setAdminStatus(msg,skipped.length?"warn":"ok");
  }else if(confirm.type==="reset"){
    adminResetLetter=null;
    await loadAdminTab("members");
    setAdminStatus("已重設 "+(r.nickname||p.nickname)
      +" 的身分證數字，舊數字已失效；請把新數字親口"
      +"告訴對方，下次登入用新數字。","ok");
  }else if(confirm.type==="resetState"){
    adminStateResetLetter=null;
    await loadAdminTab("members");
    setAdminStatus("已重置 "+(r.nickname||p.nickname)
      +" 的狀態，資產保留；房間殘留清除 "
      +(r.room_guests_cleared||0)+" 筆。"
      +(r.sessions_revoked
        ?"已撤銷登入工作階段，請他重新登入。"
        :"已登入的畫面不會被踢下線，狀態下次登入生效；"
          +"請他重新整理或重新登入。"),
      r.sessions_revoked?"ok":"warn");
  }else if(confirm.type==="createCode"){
    if(r.code) adminCreatedCode=r;
    await loadAdminTab("codes");
    setAdminStatus(r.code
      ?"序號建立成功，明碼在上方，只顯示這一次。"
      :"序號已建立（這次是重送確認，明碼不再顯示；"
        +"若沒抄到請停用重發）。","ok");
  }else if(confirm.type==="disableCode"){
    await loadAdminTab("codes");
    setAdminStatus("序號 #"+p.id+" 已停用，"
      +"已領到的人不受影響。","ok");
  }else if(confirm.type==="publish"){
    adminAnnounceForm.body="";
    if(Net&&Net.sendAnnouncementRefresh)
      Net.sendAnnouncementRefresh();
    await loadAdminTab("announce");
    setAdminStatus("公告已發布，在線的人立刻收到，"
      +"其他人下次登入顯示一次。","ok");
  }else if(confirm.type==="unpublish"){
    await loadAdminTab("announce");
    setAdminStatus("公告已下架。","ok");
  }
}
/* ---- 公告（玩家端）：登入顯示一次、關閉寫已讀 ---- */
async function checkAnnouncement(force){
  if(myIdentity.kind!=="member"||!myIdentity.auth) return;
  const now=Date.now();
  if(announcementChecking) return;
  if(!force&&now-announcementCheckAt<5000) return;
  announcementChecking=true;
  announcementCheckAt=now;
  const letter=myIdentity.letter;
  try{
    const r=await rpc("get_my_announcement",{},true);
    if(myIdentity.kind!=="member"
       ||myIdentity.letter!==letter) return;
    const a=r&&r.ok?r.announcement:null;
    if(!a||announcementDismissed.has(a.id)) return;
    announcementCurrent=a;
    const body=$("#announcementBody");
    const date=$("#announcementDate");
    const ov=$("#announcementOverlay");
    if(!body||!ov) return;
    body.textContent=String(a.body||"");
    if(date) date.textContent="發布於 "
      +adminFormatTime(a.created_at)+"（台北時間）";
    ov.classList.add("show");
    SFX.pop();
  }catch(e){
    /* SQL 未跑／連不上：靜默，不擋畫面 */
  }finally{
    announcementChecking=false;
  }
}
function closeAnnouncement(){
  const ov=$("#announcementOverlay");
  if(ov) ov.classList.remove("show");
  const a=announcementCurrent;
  announcementCurrent=null;
  if(!a) return;
  announcementDismissed.add(a.id);
  const letter=myIdentity.letter;
  Promise.resolve(rpc("ack_announcement",{p_id:a.id},true))
    .then(r=>{
      if(myIdentity.letter!==letter) return;
      if(!r||!r.ok)
        connToast("公告已關閉，但已讀紀錄沒存到，"
          +"下次登入可能再顯示一次。","warn",5200);
    })
    .catch(()=>{
      if(myIdentity.letter===letter)
        connToast("公告已關閉，但已讀紀錄沒存到，"
          +"下次登入可能再顯示一次。","warn",5200);
    });
}
function handleWalletRefreshBroadcast(){
  const now=Date.now();
  if(now-walletRefreshAt<5000) return;
  walletRefreshAt=now;
  if(typeof refreshWallet!=="function") return;
  refreshWallet().then(r=>{
    if(r&&r.ok&&typeof updateSavedProfile==="function")
      updateSavedProfile();
  }).catch(()=>{});
}
function handleAnnouncementBroadcast(){
  checkAnnouncement(false);
}
async function saveAdminCatalog(kind,id,price,active){
  if(adminPending) return;
  const row=adminCatalog.find(x=>x.kind===kind&&x.item_id===id);
  if(!row) return;
  const nextPrice=price===null?row.price:Number(price);
  const nextActive=active===null?row.active:!!active;
  if(adminPriceError(nextPrice)){
    setAdminStatus("價格要是 1 到 999,999,999 的整數。","err");
    SFX.err(); return;
  }
  if(nextPrice===row.price&&nextActive===row.active){
    setAdminStatus("沒有變更。","info"); return;
  }
  if(adminState.sim){
    row.price=nextPrice; row.active=nextActive;
    setAdminStatus("預覽模擬："+row.name+" 已"
      +(nextActive?"上架":"下架")+"、價格"
      +nextPrice.toLocaleString("zh-TW")
      +"（未寫資料庫）","ok");
    SFX.pop(); renderAdmin(); return;
  }
  adminPending=true; renderAdmin();
  const r=await adminRpc("admin_update_catalog",
    {p_kind:kind,p_item_id:id,p_price:nextPrice,
     p_active:nextActive});
  adminPending=false;
  if(r&&r.ok&&r.item){
    const i=adminCatalog.findIndex(
      x=>x.kind===kind&&x.item_id===id);
    if(i>=0) adminCatalog[i]=r.item;
    shopCatalog=null; /* 玩家市集下次開重讀後端目錄 */
    setAdminStatus(row.name+" 已更新："
      +(nextActive?"上架中":"已下架")+"、價格"
      +nextPrice.toLocaleString("zh-TW"),"ok");
    SFX.pop();
    checkAdminHealth(false,true); /* s163 健康即時對齊 */
  }else{
    setAdminStatus(adminErrText(r&&r.error),"err");
    SFX.err();
  }
  renderAdmin();
}
async function unlockAdminMember(letter){
  if(adminPending) return;
  if(adminState.sim){
    setAdminStatus("預覽模擬：已解鎖 "+letter
      +"（未寫資料庫）","ok");
    SFX.pop(); return;
  }
  adminPending=true; renderAdmin();
  const r=await adminRpc("admin_unlock_member",
    {p_letter:letter});
  adminPending=false;
  if(r&&r.ok){
    setAdminStatus("已解鎖 "+letter
      +"，請他重新登入。","ok");
    SFX.pop();
    loadAdminTab("members");
    checkAdminHealth(false,true); /* s163 即時重查 */
  }else{
    setAdminStatus(adminErrText(r&&r.error),"err");
    SFX.err(); renderAdmin();
  }
}
async function runAdminBackup(){
  if(adminPending) return;
  if(adminState.sim){
    const now=new Date().toISOString();
    adminSimSnapshots.unshift({id:Date.now(),label:"manual",
      taken_at:now,table_count:16,total_rows:0});
    adminBackup={snapshots:adminSimSnapshots,jobs:null};
    if(adminHealth){
      adminHealthAfterBackup(adminHealth,now);
      adminHealth.checked_at=now; syncAdminBtn();
    }
    setAdminStatus("預覽模擬：備份完成，健康狀態已更新"
      +"（未寫資料庫）","ok");
    SFX.pop(); renderAdmin(); return;
  }
  adminPending=true; renderAdmin();
  setAdminStatus("備份中…","info");
  const r=await adminRpc("admin_run_backup",{});
  adminPending=false;
  if(r&&r.ok){
    /* s163：備份完立刻即時重查健康，健康頁與紅點
       不再停在備份前的「還沒有任何備份」；即時檢查
       SQL 未跑時退回摘要，再把本機狀態對齊這次
       備份，警告照樣立刻消失。 */
    const doneAt=new Date().toISOString();
    SFX.pop();
    await loadAdminTab("backup");
    await checkAdminHealth(false,true);
    if(adminHealth){
      adminHealthAfterBackup(adminHealth,doneAt);
      adminLastAlertKey=adminAlertKey(adminHealth);
      syncAdminBtn();
      if(adminTab==="health") renderAdmin();
    }
    setAdminStatus("備份完成："+(r.tables||[]).length
      +" 張表、共 "+Number(r.total_rows||0)
      .toLocaleString("zh-TW")+" 列，健康狀態已更新。","ok");
  }else{
    setAdminStatus(adminErrText(r&&r.error),"err");
    SFX.err(); renderAdmin();
  }
}
async function downloadAdminBackup(){
  if(adminPending) return;
  let payload=null;
  if(adminState.sim){
    payload={ok:true,sim:true,
      note:"預覽模擬匯出，不是真備份",
      exported_at:new Date().toISOString(),
      snapshot:adminSimSnapshots[0]||null,
      tables:{shop_catalog:adminCatalog}};
  }else{
    adminPending=true; renderAdmin();
    setAdminStatus("準備下載中…","info");
    const r=await adminRpc("admin_export_backup",
      {p_snapshot_id:null});
    adminPending=false;
    if(!r||!r.ok){
      setAdminStatus(adminErrText(r&&r.error),"err");
      SFX.err(); renderAdmin(); return;
    }
    payload=r;
  }
  const takenAt=(payload.snapshot&&payload.snapshot.taken_at)
    ||payload.exported_at;
  const blob=new Blob([JSON.stringify(payload,null,2)],
    {type:"application/json"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");
  a.href=url; a.download=adminBackupFileName(takenAt);
  appDoc().body.appendChild(a); a.click(); a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),4000);
  setAdminStatus("已下載備份檔，請存私人位置，"
    +"不要上傳或傳給任何人。","ok");
  SFX.pop(); renderAdmin();
}
/* s165：後台鈕動態建立，點擊在 syncAdminBtn 建鈕時綁 */
$$("[data-admin-tab]").forEach(b=>b.onclick=()=>{
  adminTab=b.dataset.adminTab;
  adminUnlockConfirm=null;
  adminConfirm=null;
  adminStateResetLetter=null;
  setAdminStatus("");
  SFX.pop();
  renderAdmin();
  loadAdminTab(adminTab);
});
const adminRefreshBtn=$("#adminRefresh");
if(adminRefreshBtn) adminRefreshBtn.onclick=async()=>{
  /* s163：按下立刻有回饋（鈕變「重新整理中…」＋
     狀態列），完成明講已更新時間；健康分頁走
     即時重查，不是重讀 10 分鐘前的舊紀錄。 */
  if(adminRefreshBtn.disabled) return;
  if(adminPending){
    setAdminStatus("處理中，請稍等一下再重新整理。","info");
    return;
  }
  const oldText=adminRefreshBtn.textContent;
  adminRefreshBtn.disabled=true;
  adminRefreshBtn.textContent="重新整理中…";
  setAdminStatus("重新整理中…","info");
  try{
    await loadAdminTab(adminTab,{announce:true});
  }finally{
    adminRefreshBtn.disabled=false;
    adminRefreshBtn.textContent=oldText;
  }
};

/* v1.2.0 公告關閉：寫已讀，同一則不重複跳 */
const announcementCloseBtn=$("#announcementClose");
if(announcementCloseBtn)
  announcementCloseBtn.onclick=closeAnnouncement;
const announcementOverlayEl=$("#announcementOverlay");
if(announcementOverlayEl)
  announcementOverlayEl.addEventListener("pointerdown",e=>{
    if(e.target===announcementOverlayEl) closeAnnouncement();
  });
