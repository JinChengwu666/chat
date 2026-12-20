/* 聊聊基地 — app-guestbook.js（s147 單人房留言簿）
   點個人房書桌上的書（自己房／參觀他人房都有，四景
   同一熱區）開留言簿：每間房一本、留言永存資料庫、
   最新在最上面，每則顯示留言者暱稱與系統時間
   「2026/12/21  02:20」（台北時間，資料庫 created_at
   為準）。後端 assets/guestbook.sql 定案（s155 好友
   已拿掉）：房主在線未上鎖的參觀訪客、上鎖房房主與
   admitted 房內訪客能讀寫，房主離線不能新進留言、
   暱稱以 members
   為準、200 字上限、
   5 秒防刷、房主／留言者可刪。SQL 未跑只提示
   「留言簿尚未啟用」，不假裝留言成功。 */
"use strict";

/* s147 pure:start */
/* 系統時間格式（使用者定版）：2026/12/21  02:20
   年/月/日，月日兩位補零，兩個空格，24 小時制 HH:MM。
   輸入資料庫 created_at（ISO），以台北時間（UTC+8，
   無夏令）換算，不用留言者本機時區。 */
function formatGuestbookTime(iso){
  const t=Date.parse(iso);
  if(!isFinite(t)) return "";
  const d=new Date(t+8*60*60*1000);
  const p=n=>String(n).padStart(2,"0");
  return d.getUTCFullYear()+"/"+p(d.getUTCMonth()+1)+"/"
    +p(d.getUTCDate())+"  "+p(d.getUTCHours())+":"
    +p(d.getUTCMinutes());
}
/* 最新在上：created_at 新→舊，同秒以 id 大→小 */
function sortGuestbookEntries(entries){
  return (entries||[]).slice().sort((a,b)=>{
    const dt=Date.parse(b.created_at)-Date.parse(a.created_at);
    if(dt) return dt;
    return (b.id||0)-(a.id||0);
  });
}
const GUESTBOOK_MAX_LEN=200;
function guestbookBodyError(text){
  const body=String(text==null?"":text).trim();
  if(!body) return "empty";
  if(body.length>GUESTBOOK_MAX_LEN) return "too_long";
  return null;
}
/* 書本熱區在個人房底圖上的比例矩形 [fx,fy,fw,fh]
   （書桌上攤開的筆記本，四景同一幾何；略放大好點） */
const GUESTBOOK_BOOK_RECT=[0.752,0.505,0.078,0.048];
/* s147 pure:end */

const guestbookState={ownerUid:null,entries:[],hasMore:false,
  loading:false,posting:false,backendEnabled:null,
  lastPostAt:0};
const GUESTBOOK_COOLDOWN_MS=5000;
const GUESTBOOK_PAGE=100;

function guestbookHitTest(e){
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom())
    return false;
  if(typeof PX_MAPS==="undefined"||!PX_MAPS.courtyard)
    return false;
  const map=PX_MAPS.courtyard;
  const w=map.plateW*S, h=w*map.plateH/map.plateW;
  const x0=ox-w/2, y0=oy+(map.offY||0)*S-h/2;
  const r=sceneEl.getBoundingClientRect();
  const x=e.clientX-r.left, y=e.clientY-r.top;
  const b=GUESTBOOK_BOOK_RECT;
  return x>=x0+b[0]*w&&x<=x0+(b[0]+b[2])*w
    &&y>=y0+b[1]*h&&y<=y0+(b[1]+b[3])*h;
}
function guestbookOwnerName(){
  if(typeof isVisitingRoom==="function"&&isVisitingRoom())
    return visitOwnerName||"朋友";
  return (typeof me!=="undefined"&&me.name)||"我";
}
function guestbookSetStatus(msg,kind){
  const el=$("#guestbookStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className="guestbook-status"+(kind?" "+kind:"");
}
function guestbookSyncForm(){
  const input=$("#guestbookInput"), btn=$("#guestbookSend");
  if(!input||!btn) return;
  const cooling=Date.now()-guestbookState.lastPostAt
    <GUESTBOOK_COOLDOWN_MS;
  const disabled=guestbookState.posting||cooling
    ||guestbookState.backendEnabled===false;
  input.disabled=guestbookState.backendEnabled===false;
  btn.disabled=disabled;
  btn.textContent=guestbookState.posting?"留言中…"
    :cooling?"等一下…":"留言";
  const count=$("#guestbookCount");
  if(count) count.textContent=input.value.trim().length
    +" / "+GUESTBOOK_MAX_LEN;
}
function guestbookRender(){
  const list=$("#guestbookList"); if(!list) return;
  const keepScroll=list.scrollTop;
  list.textContent="";
  const entries=sortGuestbookEntries(guestbookState.entries);
  if(!entries.length){
    const empty=document.createElement("div");
    empty.className="guestbook-empty";
    empty.textContent=guestbookState.loading
      ?"載入留言中…":"還沒有留言，寫下第一句吧 📖";
    list.appendChild(empty);
  }
  entries.forEach(en=>{
    const row=document.createElement("article");
    row.className="guestbook-entry";
    const head=document.createElement("div");
    head.className="guestbook-entry-head";
    const name=document.createElement("span");
    name.className="guestbook-name";
    name.textContent=en.author_nickname||"夥伴";
    const time=document.createElement("time");
    time.className="guestbook-time";
    time.dateTime=en.created_at||"";
    time.textContent=formatGuestbookTime(en.created_at);
    head.append(name,time);
    if(en.can_delete){
      const del=document.createElement("button");
      del.type="button"; del.className="guestbook-del";
      del.textContent="刪除";
      del.setAttribute("aria-label","刪除這則留言");
      del.onclick=()=>guestbookDelete(en);
      head.appendChild(del);
    }
    const body=document.createElement("p");
    body.className="guestbook-body";
    body.textContent=en.body||"";
    row.append(head,body);
    list.appendChild(row);
  });
  if(keepScroll) list.scrollTop=keepScroll;
  const more=$("#guestbookMore");
  if(more){
    more.hidden=!guestbookState.hasMore;
    more.disabled=guestbookState.loading;
    more.textContent=guestbookState.loading
      ?"載入中…":"載入更舊的留言";
  }
}
async function guestbookLoad(more){
  const ownerUid=guestbookState.ownerUid;
  if(!ownerUid||guestbookState.loading) return;
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth){
    guestbookSetStatus("登入驗證完成後才能看留言簿。","warn");
    return;
  }
  guestbookState.loading=true; guestbookRender();
  try{
    const before=more&&guestbookState.entries.length
      ?Math.min(...guestbookState.entries.map(e=>e.id))
      :null;
    const r=await rpc("get_guestbook",
      {p_owner_uid:ownerUid,p_before_id:before,
       p_limit:GUESTBOOK_PAGE},true);
    if(guestbookState.ownerUid!==ownerUid) return;
    if(r&&r.ok){
      guestbookState.backendEnabled=true;
      guestbookState.entries=more
        ?guestbookState.entries.concat(r.entries||[])
        :(r.entries||[]);
      guestbookState.hasMore=!!r.has_more;
      if(r.owner_nickname)
        $("#guestbookTitle").textContent
          =r.owner_nickname+"的留言簿";
      guestbookSetStatus("");
    }else{
      guestbookSetStatus(guestbookErrText(r&&r.error),"warn");
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      guestbookState.backendEnabled=false;
      guestbookSetStatus("留言簿尚未啟用：請管理員跑 "
        +"assets/guestbook.sql，跑完就能留言。","warn");
    }else{
      guestbookSetStatus("留言簿連不上伺服器，請稍後再試。",
        "err");
    }
  }finally{
    guestbookState.loading=false;
    guestbookRender(); guestbookSyncForm();
  }
}
function guestbookErrText(err){
  return {
    locked:"房間已上鎖，只有房主與房內訪客能看這本留言簿 🔒",
    offline:"房主目前離線，房主上線後才能進來留言 🌙",
    invalid:"這間房找不到房主，先回大廳再進來試試。",
    not_approved:"登入狀態已失效，請重新登入。",
    empty:"先寫點什麼再留言吧。",
    too_long:"留言最多 "+GUESTBOOK_MAX_LEN+" 字，縮短一點。",
    too_fast:"留言太快了，等幾秒再寫下一則。",
    forbidden:"這則留言不是你寫的，刪不掉。",
  }[err]||"留言簿連不上伺服器，請稍後再試。";
}
async function guestbookPost(){
  const input=$("#guestbookInput"); if(!input) return;
  const ownerUid=guestbookState.ownerUid;
  if(!ownerUid||guestbookState.posting) return;
  const body=input.value.trim();
  const err=guestbookBodyError(body);
  if(err){ guestbookSetStatus(guestbookErrText(err),"warn");
    SFX.err(); return; }
  if(Date.now()-guestbookState.lastPostAt
     <GUESTBOOK_COOLDOWN_MS){
    guestbookSetStatus(guestbookErrText("too_fast"),"warn");
    return;
  }
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth){
    guestbookSetStatus("登入驗證完成後才能留言。","warn");
    return;
  }
  guestbookState.posting=true; guestbookSyncForm();
  try{
    const r=await rpc("post_guestbook",
      {p_owner_uid:ownerUid,p_body:body},true);
    if(r&&r.ok&&r.entry){
      guestbookState.backendEnabled=true;
      guestbookState.lastPostAt=Date.now();
      if(guestbookState.ownerUid===ownerUid){
        guestbookState.entries
          =[r.entry].concat(guestbookState.entries);
        input.value="";
        guestbookSetStatus("留言好了，永遠留在這本留言簿裡 📖");
        guestbookRender();
        const list=$("#guestbookList");
        if(list) list.scrollTop=0; /* 最新在最上面 */
      }
      SFX.pop();
      setTimeout(guestbookSyncForm,GUESTBOOK_COOLDOWN_MS+50);
    }else{
      guestbookSetStatus(guestbookErrText(r&&r.error),"warn");
      SFX.err();
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      guestbookState.backendEnabled=false;
      guestbookSetStatus("留言簿尚未啟用：請管理員跑 "
        +"assets/guestbook.sql，跑完就能留言。","warn");
    }else{
      guestbookSetStatus("留言連不上伺服器，請稍後再試；"
        +"沒有確認成功前，不會假裝留言好了。","err");
    }
  }finally{
    guestbookState.posting=false; guestbookSyncForm();
  }
}
async function guestbookDelete(entry){
  if(!entry||!entry.id) return;
  if(!window.confirm("刪除這則留言？刪了就找不回來了。"))
    return;
  try{
    const r=await rpc("delete_guestbook",{p_id:entry.id},true);
    if(r&&r.ok){
      guestbookState.entries=guestbookState.entries
        .filter(e=>e.id!==entry.id);
      guestbookSetStatus("留言已刪除。");
      guestbookRender(); SFX.pop();
    }else{
      guestbookSetStatus(guestbookErrText(r&&r.error),"warn");
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      guestbookState.backendEnabled=false;
      guestbookSetStatus("留言簿尚未啟用：請管理員跑 "
        +"assets/guestbook.sql。","warn");
      guestbookSyncForm();
    }else{
      guestbookSetStatus("刪除連不上伺服器，請稍後再試。","err");
    }
  }
}
function openGuestbook(){
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom())
    return;
  const ownerUid=currentRoomOwnerUid();
  if(!ownerUid){
    connToast("登入驗證完成後才能開留言簿。","warn",4200);
    return;
  }
  guestbookState.ownerUid=ownerUid;
  guestbookState.entries=[];
  guestbookState.hasMore=false;
  $("#guestbookTitle").textContent
    =guestbookOwnerName()+"的留言簿";
  guestbookSetStatus("");
  guestbookRender(); guestbookSyncForm();
  $("#guestbookOverlay").classList.add("show");
  SFX.pop();
  guestbookLoad(false);
  const input=$("#guestbookInput");
  if(input&&guestbookState.backendEnabled!==false)
    setTimeout(()=>{ try{ input.focus(); }catch(e){} },60);
}
function closeGuestbook(){
  const ov=$("#guestbookOverlay");
  if(ov) ov.classList.remove("show");
  guestbookState.ownerUid=null;
  guestbookState.entries=[];
  guestbookState.hasMore=false;
}
/* 場景切換（回大廳／換房／被請回／登出重置）時關掉，
   不讓上一間房的留言簿留在畫面上（app-room syncRoomChrome） */
function syncGuestbookScene(){
  const ov=$("#guestbookOverlay");
  if(!ov||!ov.classList.contains("show")) return;
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom()
     ||currentRoomOwnerUid()!==guestbookState.ownerUid)
    closeGuestbook();
}

if(typeof document!=="undefined"){
  const form=$("#guestbookForm");
  if(form) form.addEventListener("submit",e=>{
    e.preventDefault(); ac(); guestbookPost();
  });
  const input=$("#guestbookInput");
  if(input) input.addEventListener("input",guestbookSyncForm);
  const more=$("#guestbookMore");
  if(more) more.onclick=()=>guestbookLoad(true);
  const list=$("#guestbookList");
  if(list) list.addEventListener("scroll",()=>{
    if(guestbookState.hasMore&&!guestbookState.loading
       &&list.scrollHeight-list.scrollTop-list.clientHeight<160)
      guestbookLoad(true);
  });
  const ov=$("#guestbookOverlay");
  if(ov) ov.addEventListener("pointerdown",e=>{
    if(e.target===ov) closeGuestbook();
  });
}
