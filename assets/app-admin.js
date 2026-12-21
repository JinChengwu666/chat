/* 聊聊基地 — app-admin.js（s162 新增、s163 修健康即時更新、
   s164／s165 修非管理員看得到後台鈕，載入順序見
   index.html，勿調換） */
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
   直接移除節點。CSS 隱藏規則保留當第二道。 */

/* s163 pure:start */
function adminPriceError(v){
  const n=Number(v);
  if(!Number.isInteger(n)||n<1||n>999999999) return "invalid";
  return null;
}
function adminFormatTime(iso){
  const d=new Date(iso);
  if(!iso||Number.isNaN(d.getTime())) return "—";
  const p=n=>String(n).padStart(2,"0");
  return d.getFullYear()+"/"+p(d.getMonth()+1)+"/"+p(d.getDate())
    +" "+p(d.getHours())+":"+p(d.getMinutes());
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

function adminSimCatalog(){
  /* B10 目錄預設值（SQL 未跑時的預覽示範） */
  const slime=(id,name,icon,price,active,sort)=>
    ({kind:"slime",item_id:id,name,icon,price,active,
      limit_per_account:1,sort});
  const item=(id,name,icon,price,active,sort)=>
    ({kind:"item",item_id:id,name,icon,price,active,
      limit_per_account:null,sort});
  return [
    slime("moon","月亮史萊姆","🌙",110,true,11),
    slime("sun","太陽史萊姆","☀️",115,true,12),
    slime("sakura","櫻花史萊姆","🌸",120,true,13),
    slime("snow","雪史萊姆","❄️",95,true,14),
    slime("rainbow","彩虹史萊姆","🌈",90,true,15),
    slime("crystal","水晶史萊姆","🔮",95,true,16),
    slime("magma","熔岩史萊姆","🌋",95,true,17),
    slime("steel","鋼鐵史萊姆","⚙️",90,true,18),
    slime("pearl","珍珠史萊姆","🦪",100,true,19),
    slime("ruby","紅寶石史萊姆","♦️",105,true,20),
    slime("pudding","布丁史萊姆","🍮",400,false,23),
    slime("honey","蜂蜜史萊姆","🍯",450,false,32),
    item("summon-ticket","史萊姆召喚券","🎟️",80,true,1),
    item("coin-jar-small","小型金幣罐","🏺",12,true,2),
    item("marshmallow","烤棉花糖","🍡",30,false,11),
    item("hot-cocoa","熱可可","☕",40,false,12),
    item("bubble-water","泡泡水","🫧",35,false,13),
    item("star-candy","星星糖","⭐",50,false,14),
    item("pudding-cup","焦糖布丁","🍮",60,false,15),
    item("lucky-clover","幸運四葉草","🍀",120,false,16),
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
    b.title="管理員後台：市集／會員／備份／健康";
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
    :"管理員後台：市集／會員／備份／健康";
}
function resetAdminState(){
  adminState={known:false,isAdmin:false,sim:false,letter:null};
  adminCatalog=[]; adminMembers=[];
  adminBackup=null; adminHealth=null;
  adminLastAlertKey=""; adminUnlockConfirm=null;
  adminFreshMissing=false;
  adminSimSnapshots=[];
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
    if(tab==="members")
      adminMembers=[{letter:myIdentity.letter||"?",
        nickname:me.name||"我",approved:true,is_admin:true,
        coins:myCoins,item_count:myItems.length,
        owned_count:myOwnedSlimes.size,status:myStatus,
        admin_locked:false,locked_until:null,fail_count:0,
        daily_lock_count:0,room_locked:false,created_at:null}];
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
    }
    renderAdmin();
    if(opts&&opts.announce)
      setAdminStatus("已更新 "+adminNowClock()
        +"（預覽模擬）","ok");
    return true;
  }
  adminPending=true; renderAdmin();
  let r=null;
  if(tab==="catalog") r=await adminRpc("admin_list_catalog",{});
  else if(tab==="members") r=await adminRpc("admin_list_members",{});
  else if(tab==="backup") r=await adminRpc("admin_backup_status",{});
  else if(tab==="health") r=await checkAdminHealth(false,true);
  adminPending=false;
  if(r&&r.ok){
    if(tab==="catalog") adminCatalog=r.items||[];
    else if(tab==="members") adminMembers=r.members||[];
    else if(tab==="backup") adminBackup=r;
    if(opts&&opts.announce){
      if(tab==="health"&&adminFreshMissing)
        setAdminStatus("已更新 "+adminNowClock()
          +"，但即時健康檢查尚未啟用（SQL 未跑），"
          +"狀態可能落後最多 10 分鐘。","warn");
      else
        setAdminStatus("已更新 "+adminNowClock(),"ok");
    }else setAdminStatus("");
  }else if(r){
    setAdminStatus(adminErrText(r.error),"err");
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
          +esc(String(x.icon||"🎁"))+"</span>"
          +'<span class="admin-main"><span class="admin-name">'
          +esc(String(x.name||x.item_id))+"</span>"
          +'<span class="admin-sub">'+esc(String(x.item_id))
          +(x.limit_per_account?"・每人限購 "+x.limit_per_account
            :"・不限次")
          +(x.active?"・上架中":"・已下架")+"</span></span>"
          +'<label class="admin-price">🪙 '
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
function adminMembersHtml(){
  if(adminPending&&!adminMembers.length)
    return '<div class="admin-empty">載入會員中…</div>';
  if(!adminMembers.length)
    return '<div class="admin-empty">還沒有會員。</div>';
  return '<p class="admin-hint">共 '+adminMembers.length
    +" 位會員。解鎖會清掉失敗次數與鎖定，當日重新計數。</p>"
    +adminMembers.map(m=>{
      const lockedUntil=m.locked_until
        &&new Date(m.locked_until)>new Date();
      const needUnlock=m.admin_locked||lockedUntil
        ||(m.fail_count||0)>0;
      const badges=[
        m.is_admin?'<span class="admin-tag admin">管理員</span>':"",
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
        +'<span class="admin-sub">🪙 '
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
        +"</div>";
    }).join("");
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
  const audit=(h.audit||[]).map(a=>{
    const act={update_catalog:"改市集",unlock_member:"解鎖",
      run_backup:"手動備份"}[a.action]||a.action;
    return '<div class="admin-row"><span class="admin-main">'
      +'<span class="admin-name">'+esc(String(act))+" "
      +esc(String(a.target||""))+"</span>"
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
    +(audit?'<h3 class="admin-group">管理員操作紀錄</h3>'+audit:"");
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
  const run=$("#adminBackupRun");
  if(run) run.onclick=runAdminBackup;
  const dl=$("#adminBackupDownload");
  if(dl) dl.onclick=downloadAdminBackup;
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
      +(nextActive?"上架":"下架")+"、價格 🪙 "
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
      +(nextActive?"上架中":"已下架")+"、🪙 "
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
