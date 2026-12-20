/* 聊聊基地 — app-friends.js（s151 好友系統）
   在線夥伴名單按「加好友」送出邀請，對方接受才成為
   好友（可拒絕）；單一名單（s152）：一人只出現一列
   不分區，好友名字旁加「好友」標籤，離線好友同列
   灰階顯示並保留參觀／留言入口，待處理邀請也在
   同一名單。好友離線且房間沒上鎖時，好友
   可進他的個人房在留言簿留言；非好友離線不能進、
   上鎖時好友也不能新進入（已在房內者依 s150 留下）。
   權威全在後端 assets/friends.sql：邀請／接受／拒絕／
   解除／好友判定／離線房進入與留言簿權限都由 RPC
   定案，身分只認通行證，不公開身分證英數。邀請提示
   靠每 15 秒重抓名單＋開名單重抓，不廣播好友關係，
   房外的人不知道誰跟誰是好友。SQL 未跑只提示未啟用，
   不假裝邀請成功；在線參觀／上鎖／請離照 s150 行為。
   房主在線心跳：每 30 秒 touch_presence，後端 90 秒
   內有心跳視為在線（離線房判定用），關分頁／登出
   盡力送離線標記。 */
"use strict";

/* s151 pure:start（tests/friends.test.mjs 抽測） */
/* 我與某 uid 的關係：friend 已是好友／incoming 對方
   邀請我待處理／outgoing 我已邀請待對方接受／none */
function friendRelationOf(friends,incoming,outgoing,uid){
  if(!uid) return "none";
  const has=list=>(list||[]).some(p=>p&&(p.uid===uid||p===uid));
  if(has(friends)) return "friend";
  if(has(incoming)) return "incoming";
  if(has(outgoing)) return "outgoing";
  return "none";
}
/* 好友列參觀鈕文字：參觀中／參觀房間。上鎖圖示只給
   房主自己看，好友名單不顯示鎖定，點了才由後端
   告知上鎖進不來（離線好友未上鎖可進去留言）。 */
function friendVisitLabel(state){
  state=state||{};
  if(state.visiting) return "參觀中";
  return "參觀房間";
}
/* 好友名單排序：在線在前，再依暱稱 */
function sortFriendList(list,onlineUids){
  const online=new Set(onlineUids||[]);
  return (list||[]).slice().sort((a,b)=>{
    const d=(online.has(b.uid)?1:0)-(online.has(a.uid)?1:0);
    if(d) return d;
    return String(a.nickname||"").localeCompare(
      String(b.nickname||""),"zh-Hant");
  });
}
/* s151 pure:end */
/* s152 pure:start（tests/room-occupants.test.mjs 抽測）
   名單去重：一人只出現一列。在線的人已在在線夥伴列
   （好友有標示、邀請可接受／拒絕、已邀請有等待
   標示），好友區只列不在線的人（離線好友去留言、
   離線邀請待處理），同一人不重複出現兩個狀態。 */
function dedupeNotOnline(list,onlineUids){
  const online=new Set(onlineUids||[]);
  const seen=new Set();
  return (list||[]).filter(p=>{
    if(!p||!p.uid||online.has(p.uid)||seen.has(p.uid))
      return false;
    seen.add(p.uid);
    return true;
  });
}
/* s152 pure:end */

const friendState={backend:null, /* null 未確認 true 可用 false SQL 未跑 */
  friends:[],incoming:[],outgoing:[],loaded:false,
  busy:new Set(),confirmRemoveUid:null,confirmRemoveAt:0};
let friendFetchInFlight=null,friendPollTimer=null;
let presenceTouchTimer=null,friendLetter=null;
let friendPagehideWired=false;

function friendRelation(uid){
  return friendRelationOf(friendState.friends,
    friendState.incoming,friendState.outgoing,uid);
}
function friendPerson(uid){
  return friendState.friends.find(p=>p.uid===uid)
    ||friendState.incoming.find(p=>p.uid===uid)
    ||friendState.outgoing.find(p=>p.uid===uid)||null;
}
function friendOnlineChar(uid){
  return chars.find(c=>c.remote&&!c.npcSlime&&c.uid===uid)||null;
}
const FRIEND_NOT_ENABLED="好友系統尚未啟用，請管理員跑 "
  +"assets/friends.sql，跑完就能加好友。";
function friendErrToast(e){
  if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e)){
    friendState.backend=false;
    connToast(FRIEND_NOT_ENABLED,"warn",6200);
  }else{
    connToast("好友系統連不上伺服器，請稍後再試一次","warn",4200);
  }
  SFX.err();
}
/* 向後端重抓好友名單（登入／邀請事件／開名單／每分鐘
   輪詢）。新邀請到達跳提示＋名單徽章；登入時已有
   待處理邀請也提醒一次。 */
async function refreshFriends(opts){
  opts=opts||{};
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function") return null;
  if(friendFetchInFlight) return friendFetchInFlight;
  const letter=myIdentity.letter;
  friendFetchInFlight=(async()=>{
    try{
      const r=await rpc("get_friends",{},true);
      if(myIdentity.letter!==letter) return null;
      if(!r||!r.ok) throw new Error((r&&r.error)||"friends failed");
      const prevIncoming=new Set(
        friendState.incoming.map(p=>p.uid));
      const prevFriends=new Set(
        friendState.friends.map(p=>p.uid));
      const wasLoaded=friendState.loaded;
      friendState.backend=true;
      friendState.friends=Array.isArray(r.friends)?r.friends:[];
      friendState.incoming=Array.isArray(r.incoming)?r.incoming:[];
      friendState.outgoing=Array.isArray(r.outgoing)?r.outgoing:[];
      friendState.loaded=true;
      /* 被解除好友且我正在對方房間：核對還能不能留下
         （離線／上鎖就回大廳，在線未上鎖照常參觀） */
      if(wasLoaded&&typeof isVisitingRoom==="function"
         &&isVisitingRoom()){
        const ownerUid=currentRoomOwnerUid();
        if(ownerUid&&prevFriends.has(ownerUid)
           &&!friendState.friends.some(p=>p.uid===ownerUid)
           &&typeof verifyVisitLock==="function")
          verifyVisitLock(ownerUid,visitOwnerName);
      }
      const newInvites=friendState.incoming
        .filter(p=>!prevIncoming.has(p.uid));
      if(wasLoaded&&newInvites.length){
        const n=newInvites[0];
        connToast((n.nickname||"夥伴")
          +" 想加你好友，點左上角名單接受或拒絕 💌",null,6200);
        showBubble(me,"有人想加我好友 💌",2600);
        SFX.pop();
      }else if(!wasLoaded&&friendState.incoming.length){
        connToast("你有 "+friendState.incoming.length
          +" 個好友邀請待處理，點左上角名單看看 💌",null,6200);
      }
      if(wasLoaded){
        const added=friendState.friends
          .filter(p=>!prevFriends.has(p.uid));
        if(added.length)
          connToast((added[0].nickname||"夥伴")
            +" 接受了你的好友邀請，現在是好友了 🎉",null,5200);
      }
      if(typeof renderOnline==="function") renderOnline();
      else renderFriends();
      /* SQL 剛跑完自動啟用：心跳立刻補上，房主在線
         判定不用等下一輪 */
      touchPresence(true);
      return r;
    }catch(e){
      if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e)){
        if(friendState.backend!==false){
          friendState.backend=false;
          renderFriends();
        }
      }
      return null;
    }finally{ friendFetchInFlight=null; }
  })();
  return friendFetchInFlight;
}
/* 在線心跳：後端靠它判房主在線／離線（90 秒窗），
   參觀中順便續期 admitted 登記（上鎖留人不中斷）。
   SQL 未跑就停送，輪詢 get_friends 成功後自動恢復。 */
async function touchPresence(online){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||typeof rpc!=="function"||friendState.backend===false)
    return;
  try{
    await rpc("touch_presence",{
      p_online:online!==false,
      p_visit_owner_uid:(typeof isVisitingRoom==="function"
        &&isVisitingRoom())?currentRoomOwnerUid():null},true);
  }catch(e){
    if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e))
      friendState.backend=false;
  }
}
/* 關分頁／登出盡力標離線：fetch keepalive 帶通行證，
   送不到就等後端 90 秒心跳過期自動判定離線。 */
function markPresenceOffline(){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth
     ||friendState.backend===false) return;
  const token=authSession&&authSession.access_token;
  if(!token) return;
  try{
    fetch(CONFIG.supabase.url+"/rest/v1/rpc/touch_presence",{
      method:"POST",keepalive:true,
      headers:{apikey:CONFIG.supabase.anonKey,
        "Content-Type":"application/json",
        Authorization:"Bearer "+token},
      body:JSON.stringify({p_online:false,
        p_visit_owner_uid:null})}).catch(()=>{});
  }catch(e){}
}
function initFriends(){
  if(myIdentity.kind!=="member"||!myIdentity.auth) return;
  if(friendLetter!==myIdentity.letter){
    friendLetter=myIdentity.letter;
    friendState.friends=[]; friendState.incoming=[];
    friendState.outgoing=[]; friendState.loaded=false;
    friendState.backend=null;
    friendState.confirmRemoveUid=null;
  }
  refreshFriends();
  touchPresence(true);
  if(!friendPollTimer)
    friendPollTimer=setInterval(()=>{
      if(!entered) return;
      refreshFriends();
    },15000); /* 邀請提示靠輪詢，不廣播好友關係 */
  if(!presenceTouchTimer)
    presenceTouchTimer=setInterval(()=>{
      if(!entered) return;
      touchPresence(true);
    },30000);
  if(!friendPagehideWired){
    friendPagehideWired=true;
    window.addEventListener("pagehide",()=>{
      if(entered) markPresenceOffline();
    });
    document.addEventListener("visibilitychange",()=>{
      if(!document.hidden&&entered){
        touchPresence(true);
        refreshFriends();
      }
    });
  }
  renderFriends();
}
/* 登出／被踢／換身分：好友名單與徽章清掉，不留給
   下一個登入的人（app-room resetPersonalRoom 呼叫） */
function resetFriendsState(){
  friendState.friends=[]; friendState.incoming=[];
  friendState.outgoing=[]; friendState.loaded=false;
  friendState.confirmRemoveUid=null;
  friendLetter=null;
  renderFriends();
}
async function sendFriendRequest(uid,name){
  if(!uid||friendState.busy.has(uid)) return;
  friendState.busy.add(uid); renderFriends();
  if(typeof renderOnline==="function") renderOnline();
  try{
    const r=await rpc("send_friend_request",
      {p_target_uid:uid},true);
    if(!r||!r.ok) throw new Error((r&&r.error)||"request failed");
    friendState.backend=true;
    if(r.state==="accepted"){
      connToast("你和"+(name||"夥伴")+"已經是好友了 🎉",null,4200);
    }else if(r.direction==="incoming"){
      connToast((name||"夥伴")
        +" 已經邀請你了，在名單裡接受就能成為好友 💌",null,5200);
    }else{
      connToast("好友邀請送出了，等"+(name||"夥伴")
        +"接受 💌",null,4200);
    }
    SFX.pop();
    await refreshFriends();
  }catch(e){ friendErrToast(e); }
  finally{
    friendState.busy.delete(uid);
    if(typeof renderOnline==="function") renderOnline();
    else renderFriends();
  }
}
async function respondFriendRequest(uid,accept,name){
  if(!uid||friendState.busy.has(uid)) return;
  friendState.busy.add(uid); renderFriends();
  try{
    const r=await rpc("respond_friend_request",
      {p_from_uid:uid,p_accept:!!accept},true);
    if(!r||!r.ok){
      if(r&&r.error==="not_found")
        connToast("這個邀請已經處理過了",null,4200);
      else throw new Error((r&&r.error)||"respond failed");
    }else if(accept){
      connToast("和"+(name||"夥伴")
        +"成為好友了 🎉 他離線時也能去他房間留言",null,5200);
      SFX.pop();
    }else{
      connToast("已拒絕"+(name||"夥伴")+"的好友邀請",null,4200);
      SFX.pop();
    }
    await refreshFriends();
  }catch(e){ friendErrToast(e); }
  finally{
    friendState.busy.delete(uid);
    if(typeof renderOnline==="function") renderOnline();
    else renderFriends();
  }
}
/* 解除好友／取消邀請（mode remove／cancel）：解除要
   兩段確認（按鈕先變「確定解除？」），不跳系統對話框 */
async function removeFriend(uid,name,mode){
  if(!uid||friendState.busy.has(uid)) return;
  if(mode!=="cancel"
     &&friendState.confirmRemoveUid!==uid){
    friendState.confirmRemoveUid=uid;
    friendState.confirmRemoveAt=Date.now();
    renderFriends();
    setTimeout(()=>{
      if(friendState.confirmRemoveUid===uid
         &&Date.now()-friendState.confirmRemoveAt>=5900){
        friendState.confirmRemoveUid=null;
        renderFriends();
      }
    },6000);
    return;
  }
  friendState.confirmRemoveUid=null;
  friendState.busy.add(uid); renderFriends();
  try{
    const r=await rpc("remove_friend",{p_target_uid:uid},true);
    if(!r||!r.ok) throw new Error((r&&r.error)||"remove failed");
    connToast(mode==="cancel"
      ?"已取消送給"+(name||"夥伴")+"的好友邀請"
      :"已解除和"+(name||"夥伴")+"的好友關係",null,4200);
    SFX.pop();
    await refreshFriends();
  }catch(e){ friendErrToast(e); }
  finally{
    friendState.busy.delete(uid);
    if(typeof renderOnline==="function") renderOnline();
    else renderFriends();
  }
}
/* 在線名單每人一顆好友鈕（app-chat renderOnline 產生
   按鈕、這裡處理點擊）：未加→送邀請、對方邀請我→
   接受、已邀請→提示等待、已是好友→提示（解除在
   名單離線列／右鍵選單）。 */
function friendButtonAction(c){
  if(!c||!c.uid) return;
  const rel=friendRelation(c.uid);
  if(rel==="friend"){
    connToast("你和"+c.name
      +"已經是好友了；他離線時名單上灰階顯示，"
      +"可去他房間留言，右鍵人物可解除好友",
      null,4600);
    SFX.pop(); return;
  }
  if(rel==="incoming"){
    respondFriendRequest(c.uid,true,c.name); return;
  }
  if(rel==="outgoing"){
    connToast("已邀請"+c.name+"，等他接受 💌",null,4200);
    SFX.pop(); return;
  }
  sendFriendRequest(c.uid,c.name);
}
/* 在線列拒絕邀請（s152 去重後邀請列只剩離線邀請者，
   在線邀請者的接受／拒絕都在在線夥伴列） */
function friendButtonReject(c){
  if(!c||!c.uid) return;
  if(friendRelation(c.uid)==="incoming")
    respondFriendRequest(c.uid,false,c.name);
}
/* 右鍵人物選單的好友鈕狀態（app-ui openPersonPop 用） */
function friendPopState(c){
  if(!c||c.isMe||c.npcSlime||!c.uid) return null;
  const rel=friendRelation(c.uid);
  if(rel==="friend")
    return {label:friendState.confirmRemoveUid===c.uid
      ?"確定解除好友？":"解除好友",icon:"user-x"};
  if(rel==="incoming")
    return {label:"接受好友邀請",icon:"user-check"};
  if(rel==="outgoing")
    return {label:"已邀請，等待接受",icon:"clock"};
  return {label:"加好友",icon:"user-plus"};
}
function friendPopAction(c){
  if(!c||!c.uid) return;
  if(friendRelation(c.uid)==="friend"){
    removeFriend(c.uid,c.name,"remove");
    /* 兩段確認：第一次點選單關閉後，在線名單好友列
       的解除鈕會顯示「確定解除？」，或再右鍵一次 */
    if(friendState.confirmRemoveUid===c.uid)
      connToast("再按一次解除好友，確定解除和"+c.name
        +"的好友關係",null,4600);
    return;
  }
  friendButtonAction(c);
}
/* 單一名單渲染（s152）：一人一列不重複、不分區。
   在線的人由 renderOnline 畫列（好友名字旁加「好友」
   標籤、邀請接受／拒絕、已邀請等待標示都在該列）；
   這裡把不在線的人補進同一名單：待處理邀請（接受／
   拒絕）、離線好友（灰階＋好友標籤＋參觀房間留言＋
   解除）、已送出邀請（取消）。列與在線列同用
   person-wrap／person-chip，名稱字體跟在線夥伴一樣大。
   renderOnline 每次重畫後呼叫這裡；重複呼叫先清掉
   上次補的列，不疊加。DOM 用 textContent 組，不拼
   HTML 塞暱稱，避免暱稱裡的符號破版。 */
function renderFriends(){
  const badge=$("#friendBadge");
  const n=friendState.incoming.length;
  if(badge){
    badge.textContent=n>9?"9+":String(n||"");
    badge.classList.toggle("show",n>0);
    badge.setAttribute("aria-label",
      n?"有 "+n+" 個好友邀請待處理":"");
  }
  const wrap=$("#online");
  if(!wrap) return;
  wrap.querySelectorAll(".friend-extra-row")
    .forEach(el=>el.remove());
  if(!entered||myIdentity.kind!=="member") return;

  const mkBtn=(label,cls,fn,aria)=>{
    const b=document.createElement("button");
    b.type="button"; b.className=cls; b.textContent=label;
    if(aria) b.setAttribute("aria-label",aria);
    b.onclick=()=>{ ac(); fn(); };
    return b;
  };
  const noteRow=(text)=>{
    const note=document.createElement("div");
    note.className="friend-note friend-extra-row";
    note.textContent=text;
    wrap.appendChild(note);
  };
  /* 與在線列同一套 person-chip：名稱字體一樣大；
     離線灰階，名字旁可加好友標籤 */
  const personRow=(p,sub,isFriend)=>{
    const row=document.createElement("span");
    row.className="person-wrap friend-extra-row";
    const chip=document.createElement("span");
    chip.className="person-chip offline";
    const ava=document.createElement("span");
    ava.className="ava offline";
    const look=(typeof normalizeLook==="function")
      ?normalizeLook(p.avatar||{}):null;
    ava.style.background=(look&&look.outfit)||"#e8a2b4";
    ava.textContent=(p.nickname||"夥")[0];
    const nm=document.createElement("span");
    nm.className="person-name";
    nm.textContent=p.nickname||"夥伴";
    chip.append(ava,nm);
    if(isFriend){
      const tag=document.createElement("small");
      tag.className="friend-tag"; tag.textContent="好友";
      chip.appendChild(tag);
    }
    if(sub){
      const s=document.createElement("small");
      s.className="friend-sub"; s.textContent=sub;
      chip.appendChild(s);
    }
    row.appendChild(chip);
    return row;
  };

  if(friendState.backend===false){
    noteRow("好友系統尚未啟用，請管理員跑 "
      +"assets/friends.sql。");
    return;
  }
  if(!friendState.loaded) return;

  /* 去重：在線的人已在名單上，只補不在線的人 */
  const onlineUids=chars.filter(c=>c.remote&&!c.npcSlime&&c.uid)
    .map(c=>c.uid);
  dedupeNotOnline(friendState.incoming,onlineUids)
    .forEach(p=>{
      const row=personRow(p,"想加你好友",false);
      const busy=friendState.busy.has(p.uid);
      const ok=mkBtn("接受","friend-act accept",
        ()=>respondFriendRequest(p.uid,true,p.nickname),
        "接受"+(p.nickname||"夥伴")+"的好友邀請");
      const no=mkBtn("拒絕","friend-act",
        ()=>respondFriendRequest(p.uid,false,p.nickname),
        "拒絕"+(p.nickname||"夥伴")+"的好友邀請");
      ok.disabled=no.disabled=busy;
      row.append(ok,no);
      wrap.appendChild(row);
    });
  /* 離線好友：灰階列＋參觀房間（留言）＋解除好友。
     只顯示粗狀態，不顯示上鎖（上鎖圖示只給房主自己
     看，點參觀才知道鎖定進不來） */
  sortFriendList(dedupeNotOnline(friendState.friends,
    onlineUids),onlineUids).forEach(p=>{
    const visiting=typeof isVisitingRoom==="function"
      &&isVisitingRoom()&&currentRoomOwnerUid()===p.uid;
    const row=personRow(p,"離線・可去留言",true);
    const visit=mkBtn(
      friendVisitLabel({visiting}),
      "visit-btn",
      ()=>{
        closeOnline();
        if(typeof enterVisitRoom==="function")
          enterVisitRoom(p.uid,p.nickname||"夥伴");
      },
      "參觀"+(p.nickname||"夥伴")+"的個人房，在留言簿留言");
    const confirming=friendState.confirmRemoveUid===p.uid;
    const rm=mkBtn(confirming?"確定解除？":"解除",
      "friend-act"+(confirming?" danger":""),
      ()=>removeFriend(p.uid,p.nickname,"remove"),
      confirming?"確定解除和"+(p.nickname||"夥伴")+"的好友關係"
        :"解除和"+(p.nickname||"夥伴")+"的好友關係");
    rm.disabled=friendState.busy.has(p.uid);
    row.append(visit,rm);
    wrap.appendChild(row);
  });
  dedupeNotOnline(friendState.outgoing,onlineUids)
    .forEach(p=>{
      const row=personRow(p,"已邀請，等待接受",false);
      const cancel=mkBtn("取消邀請","friend-act",
        ()=>removeFriend(p.uid,p.nickname,"cancel"),
        "取消送給"+(p.nickname||"夥伴")+"的好友邀請");
      cancel.disabled=friendState.busy.has(p.uid);
      row.appendChild(cancel);
      wrap.appendChild(row);
    });
}
