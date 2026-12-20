/* 聊聊基地 — app-net.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= Supabase realtime (online mode) =================
   Only runs when CONFIG.supabase.url + anonKey are filled in.
   - Presence: who is online, with nickname / status / look,
     plus room ("hall" or "room:<ownerUid>"): in a personal
     room you stay online and chat keeps flowing, but your
     character is hidden from the hall (see app-room.js).
   - Broadcast: position + facing (10x/s), chat bubbles, stickers,
     expressions, emoji, wave/jump, idle gestures (sit/dance/…),
     Z/X/C/V attacks and grab/drop. s66 骨骼
     動作即時同步：攻擊者出手動作、被抓者掙扎、受害者反應
     在每個人的畫面都連續播放（act／struggleT／hurtVisualT），
     不是只有當事人看得到。The victim of an attack/grab settles
     the effect on their own screen and their position broadcast
     shows the result to everyone else.
   - Postgres `messages` table: chat log + status notices, latest
     100 rows loaded on entry, new rows pushed via Realtime.
   - 參觀：presence room 指向房主 uid 的人同房可見，位置
     廣播帶 room 值、只在同場景之間處理（大廳／自己房／
     參觀房互不干擾）。
   - 好友已拿掉（s155）：沒有加好友／邀請／好友
     輪詢，名單只顯示在線的人；房主離線、上鎖新訪客
     的房頻道授權由後端 room_access_state 把關
     （assets/friends-disable.sql），加入不了。
   - 隱藏參觀去向（s151）：presence 只廣播大廳／
     個人房兩種粗狀態（自己房與參觀一樣），不帶房主
     識別、上鎖與 epoch，改版客戶端也推不出配對；
     房內成員彼此由
     私有房頻道 presence／位置事件辨認。
   - 進出房即時（s157）：參觀先切畫面、進房核對
     背景化（app-room）；換房頻道拆除舊頻道先送
     presence leave 且最多等 250ms（舊版等滿
     1200ms 才加入新頻道，同房互見跟著慢）；舊
     頻道殘留事件以頻道身分守門丟棄；watchdog
     每 2 秒校正且不被 epoch 對帳 RPC 阻塞。
   - 請離即時消失（s157）：房主點請離的同一刻，房主
     畫面立刻把被請離者主體移出房間（不等他
     presence 掉線、更不等換 epoch 後 6 秒寬限），並
     在舊頻道期間抑制他的 presence 殘留把主體加回；
     換到新 epoch 頻道／解鎖／逾時就解除抑制，之後
     合法再進房照常出現。寬限校正計時器改綁目前
     頻道重排，watchdog 每 2 秒也主動校正過期寬限，
     殘影不會無限期留著。roomkick／roomlock 廣播
     payload 可偽造、只作觸發：被請離者與留下的人
     向後端確認 kicked／epoch 已換才離房或移出
     主體，偽造廣播不生效。
   - 同房互見自我修復（s154）：在個人房期間每 2 秒
     watchdog 校正房頻道——每 12 秒向後端對帳 epoch
     （錯過上鎖／請離／解鎖通知也換到正確頻道）、
     頻道 errored／未訂閱／topic 對不上就重建（重試
     不再 5 次停擺）、健康時重送 presence＋位置讓
     對方重新辨認；presence 名單暫時不完整時，最近
     收到房頻道事件的人先保留，不閃消失。
   - 同房互見修復（s152）：上鎖／請離換 epoch 的通知
     （roomlock／roomkick）一律送目前訂閱中的房頻道
     （房內成員都在那裡），不排進換 epoch 後的新頻道
     ——舊版上鎖先換 epoch 再送通知，通知被排進新
     頻道、訪客留在舊頻道收不到，兩邊 presence 同步
     把對方清掉，變成同房互看不到主體。換頻道加入
     新房頻道後 presence 寬限幾秒保留原同房成員，
     等對方換過來，不閃消失。
   - 上鎖留人＋請離（s150）：上鎖狀態不廣播給房外
     （上鎖圖示只給房主自己看，參觀鈕點了才知道
     鎖定）；房主上鎖／請離只廣播 roomlock／roomkick
     到私有房頻道，在房訪客留下繼續互動、只擋新
     訪客，被請離者回大廳、其他人換新頻道繼續同步。
   - 私有房頻道（s141 資安大改、s150 名單授權）：房內
     事件改走每房一個私有頻道 room:<房主uid>:<epoch>，
     後端 RLS 政策放行房主、未上鎖房的已核准會員，
     以及上鎖前已在房內的 admitted 訪客；上鎖／請離
     epoch+1 換 topic，不在名單上的人即時失效；大廳
     事件／presence／聊天／kick／roomlock／roomkick
     維持 lobby-room。room-kick.sql 未跑時 ready 回
     version 1（上鎖釘住舊頻道不中斷房內同步、請離
     只靠廣播）或探測不到（房內活動暫停同步、不外流
     共用頻道），提示未啟用不白屏，跑完重連自動
     啟用 version 2。詳見該 SQL 檔頭與殘餘邊界。
   Connection lamp: yellow connecting, green connected, yellow
   reconnecting/interrupted, red failed — driven by channel status.
   斷線自動重連（s106 預覽）：頻道錯誤／逾時／被關閉時以
   指數退避重建頻道（1→2→4→8→15→30 秒封頂＋抖動），
   網路恢復／切回分頁時立刻重試；恢復後重新 track
   presence（暱稱／狀態／造型／所在房）、補同步在線名單、
   強制送一次位置與表情、補載斷線期間漏掉的聊天訊息。 */
/* s141 pure:start（tests/room-channel.test.mjs 抽測） */
function roomChannelTopic(ownerUid,epoch){
  if(!ownerUid||typeof epoch!=="number"||!isFinite(epoch)
     ||epoch<0) return null;
  return "room:"+ownerUid+":"+Math.floor(epoch);
}
/* 事件路由：kick（同身分證新登入）走大廳；大廳場景
   走大廳；個人房場景（含 roomlock／roomkick）只走
   私有房頻道，房外的人不知道誰上鎖／請離誰。資安
   未啟用（SQL 未跑）或探測中一律排隊暫停同步，房內
   活動不外流到共用頻道，改版客戶端也偷聽不到。 */
function roomEventRoute(event,sceneValue,secure){
  if(event==="kick") return "lobby";
  if(!sceneValue||sceneValue==="hall") return "lobby";
  if(secure===true) return "room";
  return "queue";
}
/* 接收守門：資安啟用時，房內事件只認房頻道來的
   （舊版／改版客戶端從共用頻道塞進來的房內事件
   一律丟棄）；大廳事件只認大廳頻道。 */
function roomEventAccept(via,sceneValue,secure,myScene){
  /* 看我目前場景守門，不只看 payload：個人房只認私有
     房頻道來的事件，共用頻道塞進來的房內事件（舊版／
     改版客戶端、資安未啟用期間）一律丟棄；不帶 room
     欄位＋偽造 presence room 的 lobby 注入也丟棄
     （kick 不走這道門；roomlock／roomkick 只認房頻道） */
  if(myScene&&myScene!=="hall"){
    if(via!=="room") return false;
    return !sceneValue||sceneValue===myScene;
  }
  if(via!=="lobby") return false;
  return !sceneValue||sceneValue==="hall";
}
/* s141 pure:end */
/* s152 pure:start（tests/room-occupants.test.mjs 抽測）
   同房互見：上鎖／請離換 epoch 的通知（roomlock／
   roomkick）必須送目前訂閱中的房頻道——房內成員都在
   那裡等通知換頻道；若照一般事件排進換 epoch 後的
   新頻道，訪客留在舊頻道收不到，兩邊 presence 同步
   把對方清掉，同房互看不到主體（s151 bug）。一般房內
   事件照舊：topic 對上才送、對不上排隊等新頻道。
   換頻道後 presence 寬限：剛加入新房頻道時對方可能
   還沒換過來，原本同房的人先保留幾秒，等 presence／
   位置事件確認；寬限過了還不在名單上才清掉。 */
function roomSendTarget(event,currentTopic,expectedTopic,
    roomSubscribed){
  if((event==="roomlock"||event==="roomkick")
     &&roomSubscribed&&currentTopic)
    return "current";
  if(roomSubscribed&&currentTopic
     &&currentTopic===expectedTopic)
    return "current";
  return "queue";
}
function roomOccupantKept(inside,wasInScene,now,graceUntil){
  /* s155 房內成員只認房頻道 presence 名單：名單有他
     就是同房；換 epoch 頻道期間對方還沒換過來，
     原本同房的人寬限幾秒不閃消失，watchdog 每 2 秒
     重送 presence＋對帳校正。不再用位置事件保活、
     大廳 presence 或好友狀態多層過濾成員。 */
  if(inside) return true;
  return !!(wasInScene&&typeof graceUntil==="number"
    &&now<graceUntil);
}
/* s152 pure:end */
/* s143 pure:start（tests/attack-sync.test.mjs 抽測）
   抓取權威位置：被抓者分頁 hidden／縮小到工具列時，
   rAF 凍結、位置計時器被瀏覽器節流，他送出的 pos
   還是抓取前的舊座標。抓取期間與放下後等 ack 期間，
   被抓者自己的舊 pos 一律不套用（抓取者拖曳位置為準），
   否則放下瞬間 stepWorld 改朝 netPos 緩動，人會先跳回
   原本位置、等被抓者下一筆心跳才回到放下位置。
   auth={id,holderId,until}：until=Infinity＝還被抓著；
   放下後 until=放下時刻+寬限。被抓者處理完 drop 後
   在 pos 帶 ackGrab=grabId，收到才恢復套用他的 pos；
   舊版沒 ack 或 ack 遺失，寬限過後自動恢復，不凍結。 */
function grabStalePosDecision(auth,ackGrab,now){
  if(!auth||!auth.id) return "accept";
  if(ackGrab&&ackGrab===auth.id) return "accept-clear";
  if(now>auth.until) return "accept-clear";
  return "ignore";
}
/* s143 pure:end */
Net=(function(){
  let client=null, channel=null, subscribed=false, intentionalClose=false;
  let channelState=null; /* connecting／subscribed／dropped */
  let reconnectTimer=null, reconnectAttempt=0, connectInFlight=null;
  let needsResync=false, everSubscribed=false;
  let historyLoaded=false, historyLoading=false, posTimer=null, firstSync=true;
  let lastPosSent=0, lastSentKey="", lastExpr="", lastExprAt=0;
  let insertWarned=false, greeted=false;
  /* s141 房頻道狀態：secureMode null 未探測／true 資安
     啟用／false SQL 未跑房內同步暫停。secureVersion：
     1＝s141 舊授權（上鎖換 epoch 且訪客進不了新頻道，
     上鎖時釘住舊頻道留人）、2＝s150 名單授權（上鎖／
     請離換新頻道，留下的人照常同步）。 */
  let secureMode=null, secureProbe=null, secureWarned=false;
  let secureVersion=0, secureProbeAt=0;
  let pinnedRoomOwner=null, pinnedRoomEpoch=null;
  let roomChannel=null, roomTopic=null, roomSubscribed=false;
  let roomChannelJoinedAt=0; /* s157 presence 計時基準 */
  let occupantOwnerUid=null; /* inMyScene 對應的房主 */
  /* s152 換頻道 presence 寬限截止時刻＋寬限後校正計時器 */
  let roomPresenceGraceUntil=0, roomPresenceRecheckTimer=null;
  /* s154 房頻道 presence 名單（uid 集合）：上鎖登記
     admitted 與獨處判定以它為準，不只靠人物標記 */
  const roomPresenceUids=new Set();
  /* s157 被請離者抑制名單 uid->{until,topic}：請離
     當下立刻移出主體；他還在舊頻道 presence 名單
     殘留期間不准把主體加回。換新 topic／解鎖／
     逾時解除，合法再進房不受影響。 */
  const kickedRoomSuppressions=new Map();
  let roomWatchTimer=null, roomEpochCheckAt=0;
  let roomSyncTriggerAt=0;
  let roomSyncToken=0, roomRetryTimer=null, roomRetryCount=0;
  let roomChannelState=null; /* joining／subscribed／errored */
  let roomSyncPromise=null, roomSyncKey=null;
  let probeNullAt=0, probeWarned=false;
  let roomFailWarned=false;
  /* s143 抓取權威：myGrabSeq 組 grabId；lastGrabAck 是
     我被放下後要在 pos 帶的 ack（處理完 drop 才設） */
  let myGrabSeq=0, lastGrabAck=null;
  const pendingRoomSends=[]; /* 頻道加入中先排隊，就緒補送 */
  const seenMsgIds=new Set();
  const EXPRS=["normal","happy","laugh","love","shy","surprised","angry",
    "cry","dizzy","pain","fight","think","sleepy","cool","plead",
    "scared","smug","eyeroll","tongue","pout","excited"];
  const clampNum=(v,a,b,d)=>{ v=parseFloat(v);
    return isFinite(v)?clamp(v,a,b):d; };
  const cleanColor=v=>/^#[0-9a-f]{6}$/i.test(v||"")?v:palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45);
  function cleanLook(l){ return normalizeLook(l); }
  /* 寄件者對應遠端人物：from 是寄件者的 myNetId()
     （="m"+uid，與遠端人物 id 相同）；fromUid 是保險，
     from 對不上時用 uid 找（版本過渡期）。 */
  const senderOf=p=>p?chars.find(x=>x.remote
    &&(x.id===p.from||(p.fromUid&&x.uid===p.fromUid))):null;
  /* 所有顯露變化（含 s136 起的 Z/X/C/V 攻擊）都看同場景
     （大廳／同一個人房）：同空間的人即時看到彼此的動作，
     不同場景互不干擾、也打不到。舊版攻擊廣播沒帶 room，
     senderSameScene 退回寄件者的 presence room 值判斷，
     大廳舊版照常互打、房內不會誤收大廳的攻擊。 */
  const senderSameScene=p=>{
    const c=senderOf(p);
    if(!c) return null;
    const mine=sceneRoomValue();
    if(p&&typeof p.room==="string"&&p.room)
      return p.room===mine?c:null;
    /* 舊版沒帶 room：大廳看 presence 粗狀態，房內只認
       已辨認的房內成員，不靠房主識別推配對 */
    if(mine==="hall") return c.inRoom?null:c;
    return c.inMyScene?c:null;
  };
  /* presence 不帶英文與數字：只用不公開的 uid 內部識別。
     room 只給大廳／個人房兩種粗狀態（自己房與參觀
     一樣），不帶參觀的房主識別、上鎖狀態與 epoch，
     房外的人推不出誰去誰的房間、誰的房間上鎖。
     在個人房時 x/z 報大廳保存
     位置，角色由粗狀態隱藏。 */
  function presencePayload(){
    const xy=presenceXY();
    return {id:myNetId(),name:me.name,
      status:myStatus,look:myLook,x:xy.x,z:xy.z,
      room:presenceRoomValue(),
      uid:myIdentity.kind==="member"?myIdentity.uid:null,
      session:SESSION_ID,loginAt:myIdentity.loginAt||0};
  }
  /* 個人房隱私：房內沒有其他人時，泡泡／貼圖／表情／
     emoji／揮手／跳躍／抓人／攻擊／位置一律不送上共用
     頻道，獨處的內容不外流；有人同房（參觀）才送，房間
     本來就開放所有成員參觀；上鎖後房內訪客留下來照常
     同步，獨處內容一樣不外流。攻擊本來就要有同房目標
     才成立，
     這裡再擋一層保底。 */
  const ROOM_PRIVATE_EVENTS={pos:1,bubble:1,sticker:1,emoji:1,
    expr:1,wave:1,jump:1,grab:1,gesture:1,attack:1,
    npc:1,"npc-action":1,tree:1,roomchat:1};
  function othersInMyRoom(){
    if(chars.some(c=>c.remote&&!c.npcSlime
      &&c.inMyScene)) return true; /* 姆德不算同房真人 */
    /* s154 人物標記還沒跟上時，房頻道 presence 名單
       有別人也算同房，房內對話不被獨處判定擋下 */
    for(const uid of roomPresenceUids)
      if(uid&&uid!==myIdentity.uid) return true;
    return false;
  }
  /* 目前該用的房頻道 epoch：舊後端（version<2）上鎖時
     釘住上鎖前的 epoch，房主與房內訪客留在原頻道不
     中斷同步，新訪客加入不了（epoch 對不上／已上鎖）；
     解鎖或探測到 version 2 就解除釘住換新頻道。 */
  function effectiveRoomEpoch(ownerUid){
    if(ownerUid&&pinnedRoomOwner===ownerUid
       &&typeof pinnedRoomEpoch==="number")
      return pinnedRoomEpoch;
    return (typeof roomEpochFor==="function")
      ?roomEpochFor(ownerUid):undefined;
  }
  function pinCurrentRoomChannel(){
    if(secureVersion>=2||!inPersonalRoom()) return;
    const owner=currentRoomOwnerUid();
    if(!owner||!roomTopic) return;
    const m=/:(\d+)$/.exec(roomTopic);
    if(m){ pinnedRoomOwner=owner;
      pinnedRoomEpoch=parseInt(m[1],10); }
  }
  function clearRoomPin(){
    pinnedRoomOwner=null; pinnedRoomEpoch=null;
  }
  /* 上鎖／解鎖轉換（房主 toggle 與訪客收到通知都呼叫）：
     上鎖先釘住目前頻道（新後端確認後 probe 會解除），
     解鎖解除釘住、回到目前 epoch 與新訪客同一頻道。 */
  function noteRoomLockTransition(locked){
    if(locked) pinCurrentRoomChannel();
    else clearRoomPin();
  }
  /* 確認後端已是 s150（探測 version 2、請離／上鎖新
     簽名 RPC 成功、或房主廣播帶 secure）：解除舊頻道
     釘住，換新 epoch 頻道，名單外的人切掉。 */
  function noteSecureVersion2(){
    if(secureVersion>=2) return;
    secureVersion=2; secureMode=true;
    const hadPin=pinnedRoomOwner!==null;
    clearRoomPin();
    /* s154 釘住舊頻道期間確認新後端：立刻換新 epoch
       頻道，不留在已被後端 epoch 淘汰的舊 topic 上
       互看不到（舊版清釘住後沒人觸發同步） */
    if(hadPin&&entered&&inPersonalRoom())
      syncRoomChannel();
  }
  function send(event,payload){
    if(!channel||!subscribed) return;
    /* 獨處時泡泡／聊天等內容不送；pos 例外：只走私有
       房頻道（房外加入不了），房內成員靠它互相辨認
       與同步位置，獨處送出也只有能進房的人收得到。 */
    if(event!=="pos"&&ROOM_PRIVATE_EVENTS[event]
      &&inPersonalRoom()&&!othersInMyRoom()) return;
    const full=Object.assign({from:myNetId(),
      fromUid:myIdentity.uid||null},payload||{});
    const scene=(typeof full.room==="string"&&full.room)
      ?full.room:sceneRoomValue();
    const route=roomEventRoute(event,scene,secureMode);
    if(route==="room"||route==="queue"){
      /* 房頻道加入中（切場景／上鎖換 epoch）：先排隊，
         就緒後補送；位置只留最新一筆，逾時丟棄不重播
         舊動作。頻道還沒開始加入就觸發一次同步。 */
      const expectedTopic=roomChannelTopic(
        currentRoomOwnerUid(),
        effectiveRoomEpoch(currentRoomOwnerUid()));
      /* s152 roomlock／roomkick 通知送目前房頻道（成員
         都在那裡），不排進換 epoch 後的新頻道，訪客才
         收得到換頻道通知、留在房內互看得到 */
      if(roomChannel&&roomSendTarget(event,roomTopic,
           expectedTopic,roomSubscribed)==="current"){
        try{ roomChannel.send({type:"broadcast",event,
          payload:full}); }catch(e){}
      }else{
        if(event==="pos"){
          const i=pendingRoomSends.findIndex(q=>q.event==="pos");
          if(i>=0) pendingRoomSends.splice(i,1);
        }
        pendingRoomSends.push({event,payload:full,at:Date.now()});
        if(pendingRoomSends.length>40)
          pendingRoomSends.splice(0,pendingRoomSends.length-40);
        /* s154 排隊就觸發同步校正（含頻道 errored／
           未訂閱但 topic 相同——舊版這種狀態位置永遠
           排隊、同房互看不到）；2 秒節流，同步本身
           有同 key 去重，不會重複建頻道 */
        if(Date.now()-roomSyncTriggerAt>2000){
          roomSyncTriggerAt=Date.now();
          syncRoomChannel();
        }
      }
      return;
    }
    try{ channel.send({type:"broadcast",event,
      payload:full}); }catch(e){}
  }
  /* ---------- s141 私有房頻道 ---------- */
  async function probeSecureMode(force){
    if(secureMode!==null&&!force) return secureMode;
    if(secureProbe) return secureProbe;
    if(!force&&Date.now()-probeNullAt<3000) return null;
    secureProbe=(async()=>{
      try{
        const r=await rpc("room_channel_security_ready",{},true);
        if(r&&r.ok){ secureMode=true; probeWarned=false;
          secureProbeAt=Date.now();
          const v=(typeof r.version==="number")?r.version:1;
          if(v>=2) noteSecureVersion2();
          /* version 4＝s155 好友停用後端；3＝舊好友版，
             前端行為相同（無好友入口），SQL 補跑後
             後端才擋離線進房 */
          secureVersion=Math.max(secureVersion,v);
          return true; }
        probeNullAt=Date.now();
        return null; /* 未核准等：不下結論，下次再探 */
      }catch(e){
        if(typeof rpcNotEnabled==="function"&&rpcNotEnabled(e)){
          secureMode=false;
          if(!secureWarned){ secureWarned=true;
            connToast("個人房資安頻道尚未啟用，請管理員跑 "
              +"room-channel-security.sql；啟用前房內活動"
              +"暫停同步，不會外流","warn",6200); }
          return false;
        }
        probeNullAt=Date.now();
        if(!probeWarned){ probeWarned=true;
          connToast("個人房資安頻道狀態確認中，房內活動"
            +"先暫停同步，確認後自動恢復","warn",5200); }
        return null; /* 不確定：事件排隊不外流，稍後重探 */
      }finally{ secureProbe=null; }
    })();
    return secureProbe;
  }
  async function teardownRoomChannel(){
    const ch=roomChannel;
    roomChannel=null; roomTopic=null; roomSubscribed=false;
    roomChannelState=null;
    if(roomRetryTimer){ clearTimeout(roomRetryTimer);
      roomRetryTimer=null; }
    if(!ch||!client) return;
    /* s157 先送 presence leave，房內的人立刻看到我
       離開；拆除最多等 250ms 就加入新頻道（舊版等
       滿 1200ms，進房／換 epoch 互見跟著慢一截）。
       舊頻道殘留事件由接收守門以頻道身分丟棄。 */
    const teardownT0=performance.now();
    try{ ch.untrack().catch(()=>{}); }catch(e){}
    try{ await Promise.race([client.removeChannel(ch),
      new Promise(r=>setTimeout(r,250))]); }catch(e){}
    roomTiming("room-channel-teardown",
      performance.now()-teardownT0);
  }
  function flushPendingRoomSends(){
    const now=Date.now();
    while(pendingRoomSends.length){
      const q=pendingRoomSends.shift();
      if(now-q.at>4000) continue; /* 舊動作不重播 */
      if(roomChannel&&roomSubscribed)
        try{ roomChannel.send({type:"broadcast",
          event:q.event,payload:q.payload}); }catch(e){}
    }
  }
  /* 依目前場景同步房頻道：大廳退出、進房加入該房、
     上鎖／請離換 epoch 時換 topic（舊後端上鎖釘住舊
     topic 留人）。epoch 不知道（參觀還原、presence
     未到）先向後端核對再加入；核對到我不在名單上
     （被請離／上鎖且非 admitted）才回大廳。 */
  function syncRoomChannel(){
    const owner=inPersonalRoom()?currentRoomOwnerUid():null;
    const key=(owner||"hall")+":"
      +(owner?String(effectiveRoomEpoch(owner)):"");
    if(roomSyncPromise&&roomSyncKey===key)
      return roomSyncPromise;
    roomSyncKey=key;
    roomSyncPromise=syncRoomChannelInner()
      .finally(()=>{ if(roomSyncKey===key){
        roomSyncPromise=null; roomSyncKey=null; } });
    return roomSyncPromise;
  }
  async function syncRoomChannelInner(){
    const token=++roomSyncToken;
    if(!client||!subscribed||!entered||intentionalClose)
      return;
    if(!inPersonalRoom()){
      pendingRoomSends.length=0;
      clearRoomPin();
      clearRoomOccupants();
      occupantOwnerUid=null;
      if(roomChannel) await teardownRoomChannel();
      return;
    }
    const secure=await probeSecureMode();
    if(token!==roomSyncToken) return;
    if(secure===null){
      /* 探測不確定（網路／權限暫時錯誤）：事件留在
         queue 不外流到共用頻道，3 秒後重探；逾時
         事件在 flush 時丟棄不重播 */
      if(!roomRetryTimer)
        roomRetryTimer=setTimeout(()=>{
          roomRetryTimer=null; syncRoomChannel(); },3200);
      return;
    }
    if(secure!==true){
      if(roomChannel) await teardownRoomChannel();
      /* 確認 SQL 未跑（404）：房內事件留在 queue 暫停
         同步，絕不改走共用頻道外流；SQL 跑完重連探測
         啟用後，近期事件才經私有房頻道補送，逾時丟棄 */
      return;
    }
    /* 舊後端 version 1 期間管理員可能已跑 room-kick.sql：
       每 20 秒背景重探一次，升級到 version 2 就解除
       釘住、換新頻道，不必等重新整理 */
    if(secureVersion<2&&Date.now()-secureProbeAt>20000)
      probeSecureMode(true).then(()=>{
        if(secureVersion>=2&&inPersonalRoom())
          syncRoomChannel();
      }).catch(()=>{});
    const ownerUid=currentRoomOwnerUid();
    if(!ownerUid) return;
    /* 換到不同房間：舊房成員標記清掉，不殘留到新房；
       同房換 epoch（上鎖／請離）保留，presence 同步
       後再校正，留下的人不閃爍消失。 */
    if(occupantOwnerUid!==ownerUid){
      clearRoomOccupants();
      occupantOwnerUid=ownerUid;
    }
    let epoch=effectiveRoomEpoch(ownerUid);
    if(epoch===undefined
       &&typeof pendingVisitAccessOwner!=="undefined"
       &&pendingVisitAccessOwner===ownerUid)
      return; /* s157 進房核對 RPC 背景進行中，epoch
         由它帶回後再 sync，不另打 get_room_locked
         重複等待；核對完成／失敗路徑都會再 sync */
    if(epoch===undefined){
      try{
        const r=await rpc("get_room_locked",
          {p_owner_uid:ownerUid},true);
        if(token!==roomSyncToken) return;
        if(r&&r.ok){
          noteRoomEpoch(ownerUid,r.room_epoch);
          knownRoomLocks.set(ownerUid,!!r.room_locked);
          epoch=effectiveRoomEpoch(ownerUid);
          const decision=(typeof roomAccessDecision==="function")
            ?roomAccessDecision({
              allowed:typeof r.allowed==="boolean"
                ?r.allowed:undefined,
              access:r.access,locked:r.room_locked,
              wasInside:typeof visitStayAllowed!=="undefined"
                &&visitStayAllowed})
            :"stay";
          if(decision!=="stay"&&isVisitingRoom()
             &&currentRoomOwnerUid()===ownerUid){
            leaveVisitRoom(decision==="leave-kicked"?"kicked"
              :decision==="leave-offline"?"offline":"locked",
              visitOwnerName);
            return;
          }
          if(r.allowed===true
             &&typeof visitStayAllowed!=="undefined")
            visitStayAllowed=true;
        }
      }catch(e){ /* 核對失敗：等下次進房核對再同步 */ }
      if(epoch===undefined) return;
    }
    const topic=roomChannelTopic(ownerUid,epoch);
    if(!topic) return;
    if(roomChannel&&roomTopic===topic
       &&roomChannelState!=="errored") return;
    if(roomChannel&&roomTopic===topic)
      roomRetryCount=0; /* errored 卡死：手動 sync 重建 */
    if(roomChannel) await teardownRoomChannel();
    if(token!==roomSyncToken||!inPersonalRoom()
       ||currentRoomOwnerUid()!==ownerUid) return;
    try{ client.realtime.setAuth(authSession.access_token); }
    catch(e){}
    /* 房頻道 presence：房內成員彼此辨認（inMyScene），
       只有能加入這間房頻道的人看得到，房外推不出
       配對。政策在 room-channel-security.sql
       （presence extension，s155 同步停用好友）。 */
    const joinT0=performance.now();
    const ch=client.channel(topic,{config:{private:true,
      presence:{key:myNetId()+":"+SESSION_ID},
      broadcast:{self:false}}});
    roomChannel=ch; roomTopic=topic; roomSubscribed=false;
    /* s157 已換到新 epoch 頻道：被請離者加入不了，
       舊頻道的抑制解除（主體已移出，寬限不會加回） */
    kickedRoomSuppressions.forEach((v,uid)=>{
      if(v.topic!==topic) kickedRoomSuppressions.delete(uid);
    });
    roomChannelState="joining";
    /* joining watchdog：subscribe 永不回也不 error 時
       視為失敗走重試，不讓 queue 無限等 */
    setTimeout(()=>{
      if(roomChannel===ch&&roomChannelState==="joining"){
        roomChannelState="errored"; roomSubscribed=false;
        if(inPersonalRoom()) syncRoomChannel();
      }
    },8000);
    registerBroadcastHandlers(ch,"room");
    ch.on("presence",{event:"sync"},()=>{
      if(roomChannel===ch) syncRoomPresence(ch);
    });
    ch.subscribe(async (status,err)=>{
      if(roomChannel!==ch) return;
      if(status==="SUBSCRIBED"){
        roomChannelJoinedAt=performance.now();
        roomTiming("room-channel-join",
          performance.now()-joinT0,topic);
        roomSubscribed=true; roomChannelState="subscribed";
        roomRetryCount=0;
        roomFailWarned=false;
        /* s152 剛換進（新 epoch）房頻道：同房的人可能
           還在換頻道路上，presence 寬限 6 秒先保留，
           對方加入後 presence／pos 會確認，寬限後校正 */
        roomPresenceGraceUntil=Date.now()+6000;
        flushPendingRoomSends();
        try{ await ch.track({uid:myIdentity.uid,
          session:SESSION_ID}); }catch(e){}
        lastSentKey=""; sendPos(true);
      }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"
          ||status==="CLOSED"){
        roomSubscribed=false; roomChannelState="errored";
        if(intentionalClose||!inPersonalRoom()) return;
        /* 授權類錯誤可能是管理員回滾了 SQL：重探一次，
           確認未啟用就走舊路徑，不卡死 */
        if(err&&/private|unauthor|permission|policy/i
             .test(String(err.message||err))){
          secureMode=null; probeNullAt=0;
          const sec=await probeSecureMode();
          if(roomChannel!==ch) return;
          if(sec===false){ syncRoomChannel(); return; }
        }
        /* 加入被拒：可能剛上鎖／被請離／epoch 換了。先向
           後端核對我還在不在名單上：不在（被請離或上鎖
           且非 admitted）回大廳並提示；在名單上但 epoch
           換了就換 topic 重加入；上鎖前已在房內的人不
           因上鎖被趕走。都不是才提示並有限次重試。 */
        let handled=false;
        try{
          const r=await rpc("get_room_locked",
            {p_owner_uid:ownerUid},true);
          if(roomChannel!==ch) return;
          if(r&&r.ok){
            noteRoomEpoch(ownerUid,r.room_epoch);
            knownRoomLocks.set(ownerUid,!!r.room_locked);
            const decision=(typeof roomAccessDecision
                ==="function")
              ?roomAccessDecision({
                allowed:typeof r.allowed==="boolean"
                  ?r.allowed:undefined,
                access:r.access,locked:r.room_locked,
                wasInside:typeof visitStayAllowed
                  !=="undefined"&&visitStayAllowed})
              :"stay";
            if(decision!=="stay"&&isVisitingRoom()
               &&currentRoomOwnerUid()===ownerUid){
              handled=true;
              leaveVisitRoom(decision==="leave-kicked"?"kicked"
                :decision==="leave-offline"?"offline":"locked",
                visitOwnerName);
              return;
            }
            if(roomChannelTopic(ownerUid,
                 effectiveRoomEpoch(ownerUid))!==topic){
              handled=true; syncRoomChannel(); return;
            }
          }
        }catch(e){}
        if(handled||roomChannel!==ch) return;
        if(!roomFailWarned){ roomFailWarned=true;
          connToast("個人房頻道連不上，房內活動暫時"
            +"同步不了，正在自動重連","warn",6200); }
        /* s154 重試不設次數上限（舊版 5 次後永久停擺，
           同房互看不到直到離房重進）；間隔封頂 10 秒，
           加入成功歸零，watchdog 也會定期校正 */
        if(!roomRetryTimer){
          roomRetryCount++;
          roomRetryTimer=setTimeout(()=>{
            roomRetryTimer=null;
            if(roomChannel===ch){
              roomChannel=null; roomTopic=null;
              roomChannelState=null;
              client.removeChannel(ch).catch(()=>{});
            }
            if(inPersonalRoom()) syncRoomChannel();
          },Math.min(2000*roomRetryCount,10000));
        }
      }
    });
  }
  /* 房內成員辨認（s155 單一來源）：房頻道 presence
     名單就是同房的人（房外加入不了頻道，看不到這份
     名單）；watchdog 定期重送 presence＋epoch 對帳
     校正漏人。不用大廳 presence、位置事件或好友
     狀態再過濾一層。 */
  function syncRoomPresence(ch){
    if(!inPersonalRoom()) return;
    const state=ch.presenceState()||{};
    const uids=new Set();
    Object.keys(state).forEach(key=>{
      (state[key]||[]).forEach(meta=>{
        if(meta&&meta.uid) uids.add(meta.uid);
      });
    });
    roomPresenceUids.clear();
    uids.forEach(uid=>roomPresenceUids.add(uid));
    let changed=false, keptByGrace=false, recheckAt=0;
    const now=Date.now();
    chars.forEach(c=>{
      if(!c.remote||c.npcSlime||!c.uid) return;
      /* s157 被請離者：舊頻道 presence 殘留不算同房，
         主體請離當下已移出，不被殘留加回；抑制逾時
         自動解除，之後合法再進房照常出現 */
      const sup=kickedRoomSuppressions.get(c.uid);
      if(sup&&now>=sup.until) kickedRoomSuppressions.delete(c.uid);
      const inside=uids.has(c.uid)
        &&!(sup&&now<sup.until);
      /* 換頻道寬限內原本同房的人先保留，等對方換進
         新頻道；寬限過了還不在 presence 名單上才清掉 */
      const kept=roomOccupantKept(inside,!!c.inMyScene,
        now,roomPresenceGraceUntil);
      if(kept&&!inside){ keptByGrace=true;
        recheckAt=Math.max(recheckAt,roomPresenceGraceUntil); }
      if(!!c.inMyScene!==kept){
        c.inMyScene=kept; changed=true;
        if(!kept&&typeof onRemoteRoomChange==="function")
          onRemoteRoomChange(c,c.roomValue);
      }
    });
    if(changed){ renderOnline(); refreshLabels();
      roomTiming("room-presence-members",
        roomChannelJoinedAt
          ?performance.now()-roomChannelJoinedAt:0,
        "since-join occupants="+uids.size); }
    /* 有人靠寬限保留：寬限結束再校正一次，真的離開
       的人不會無限期殘留。s157 計時器每次重排並綁
       目前頻道——舊版綁舊頻道，換 epoch 後計時器
       失效又沒人重排，殘影就一直留著不離開。 */
    if(keptByGrace){
      if(roomPresenceRecheckTimer)
        clearTimeout(roomPresenceRecheckTimer);
      roomPresenceRecheckTimer=setTimeout(()=>{
        roomPresenceRecheckTimer=null;
        if(roomChannel&&inPersonalRoom())
          syncRoomPresence(roomChannel);
      },Math.max(200,recheckAt-Date.now()+200));
    }
  }
  /* s157 請離當下立刻移出被請離者主體（房主與留下
     的人都呼叫）：不等 presence 掉線、不等換 epoch
     寬限；同時抑制舊頻道 presence 殘留加回。 */
  function forgetRoomOccupant(uid){
    if(!uid) return;
    kickedRoomSuppressions.set(uid,
      {until:Date.now()+15000,topic:roomTopic});
    roomPresenceUids.delete(uid);
    const c=chars.find(x=>x.remote&&x.uid===uid);
    if(c&&c.inMyScene){
      c.inMyScene=false;
      if(typeof onRemoteRoomChange==="function")
        onRemoteRoomChange(c,c.roomValue);
      renderOnline(); refreshLabels();
    }
  }
  function clearKickedRoomSuppressions(){
    kickedRoomSuppressions.clear();
  }
  function clearRoomOccupants(){
    kickedRoomSuppressions.clear();
    roomPresenceUids.clear();
    roomPresenceGraceUntil=0;
    if(roomPresenceRecheckTimer){
      clearTimeout(roomPresenceRecheckTimer);
      roomPresenceRecheckTimer=null;
    }
    chars.forEach(c=>{ if(c.remote) c.inMyScene=false; });
  }
  /* 兩條頻道共用同一組接收處理；via 供 s141 守門。
     kick 只註冊在大廳頻道；roomlock／roomkick 只註冊
     在房頻道，房外的人不知道誰上鎖／請離誰。 */
  function registerBroadcastHandlers(ch,via){
    /* s155 接收守門只判頻道與場景值；房內成員辨認
       只靠房頻道 presence（syncRoomPresence），
       位置／對話事件不再另外標記成員，避免多層判定
       互相打架。watchdog 重送 presence 校正漏人。 */
    const guard=p=>{
      /* s157 舊頻道殘留事件丟棄：拆除不等滿後，舊
         epoch 頻道可能還送來事件，只認目前頻道 */
      if(via==="room"&&roomChannel!==ch) return false;
      if(via==="lobby"&&channel!==ch) return false;
      return roomEventAccept(via,
        p&&typeof p.room==="string"&&p.room?p.room:null,
        secureMode===true,sceneRoomValue());
    };
    ch
      .on("broadcast",{event:"pos"},
        ({payload})=>{ if(guard(payload)) onPos(payload); })
      .on("broadcast",{event:"bubble"},
        ({payload})=>{ if(guard(payload)) onBubble(payload); })
      .on("broadcast",{event:"sticker"},
        ({payload})=>{ if(guard(payload)) onSticker(payload); })
      .on("broadcast",{event:"expr"},
        ({payload})=>{ if(guard(payload)) onExpr(payload); })
      .on("broadcast",{event:"emoji"},
        ({payload})=>{ if(guard(payload)) onEmoji(payload); })
      .on("broadcast",{event:"wave"},
        ({payload})=>{ if(guard(payload)) onWave(payload); })
      .on("broadcast",{event:"jump"},
        ({payload})=>{ if(guard(payload)) onJump(payload); })
      .on("broadcast",{event:"gesture"},
        ({payload})=>{ if(guard(payload)) onGesture(payload); })
      .on("broadcast",{event:"attack"},
        ({payload})=>{ if(guard(payload)) onAttack(payload); })
      .on("broadcast",{event:"grab"},
        ({payload})=>{ if(guard(payload)) onGrab(payload); })
      .on("broadcast",{event:"npc"},
        ({payload})=>{ if(guard(payload)) onNpcState(payload); })
      .on("broadcast",{event:"npc-action"},
        ({payload})=>{ if(guard(payload)) onNpcAction(payload); })
      .on("broadcast",{event:"tree"},
        ({payload})=>{ if(guard(payload)) onTree(payload); })
      .on("broadcast",{event:"roomchat"},
        ({payload})=>{ if(guard(payload)) onRoomChat(payload); });
    if(via==="lobby") ch
      .on("broadcast",{event:"kick"},
        ({payload})=>onKick(payload));
    if(via==="room") ch
      .on("broadcast",{event:"roomlock"},
        ({payload})=>onRoomLock(payload))
      .on("broadcast",{event:"roomkick"},
        ({payload})=>onRoomKick(payload));
  }
  async function trackPresence(){
    if(!channel||!subscribed) return;
    try{ await channel.track(presencePayload()); }catch(e){}
  }
  /* ---------- presence: real people in / out ---------- */
  function upsertRemote(p){
    if(!p) return null;
    /* 自己這一分頁的 presence 回音不建人物：用 session
       判定，不用 id——同瀏覽器不同帳號曾共用 MY_ID，
       用 id 判定會把對方當自己濾掉、互看不到。同帳號
       別處登入（uid 相同、session 不同）也不建重複
       人物，單一登入踢人邏輯會處理去留。 */
    if(p.session&&p.session===SESSION_ID) return null;
    /* 所有人都要有身分證：沒有 uid 的連線（舊版入口）不進大廳 */
    if(!p.uid||typeof p.uid!=="string"||p.uid.length<8) return null;
    if(myIdentity.uid&&p.uid===myIdentity.uid) return null;
    const name=String(p.name||"大廳成員").slice(0,12)||"大廳成員";
    /* presence 只認大廳／個人房兩種粗狀態（自己房與
       參觀一樣）。舊版客戶端還會送 room:<房主uid> 或
       visit，這裡只轉成個人房、不存房主識別，畫面與
       名單都不洩漏配對。 */
    const rawRoom=(typeof p.room==="string"&&p.room)?p.room:"hall";
    const roomValue=(rawRoom==="room"||rawRoom==="visit"
      ||rawRoom.indexOf("room:")===0)?"room":"hall";
    const inRoom=roomValue!=="hall";
    /* 遠端人物 id 用 uid 衍生（與對方 myNetId() 相同），
       不用對方送來的 id：舊版分頁送的是同瀏覽器共用
       的 MY_ID，拿來當 id 會跟自己／另一帳號撞號。 */
    const charId="m"+p.uid;
    let c=chars.find(x=>x.id===charId||(x.remote&&x.uid===p.uid));
    if(!c){
      const sx=clampNum(p.x,-hallLimit(.6),hallLimit(.6),rand(-4,4));
      const sz=clampNum(p.z,-hallLimit(.6),hallLimit(.6),rand(0,4));
      c=makeChar({id:charId,name,status:normStatus(p.status),
        pos:[sx,sz],look:cleanLook(p.look)},false);
      c.remote=true; c.netPos={x:sx,y:0,z:sz};
      /* 先載好他的判定表情圖，第一次被打就立刻切臉，
         不等圖載完才從開心臉換過去（s130） */
      if(typeof slimePreloadExpressions==="function")
        slimePreloadExpressions(c.look);
      c.netFace={x:0,y:1}; c.netMoving=false;
      makeLabel(c,chars.length);
      /* 第一次看到就在個人房：不假裝他剛進大廳 */
      if(!firstSync&&!inRoom)
        addMsg("sys","","✨ "+name+" 進來大廳了",true);
    }else{
      const prevSlime=c.look&&c.look.slime;
      c.name=name; c.look=cleanLook(p.look);
      c.status=normStatus(p.status); /* 通知文字走 messages 表 */
      if(prevSlime!==c.look.slime
        &&typeof slimePreloadExpressions==="function")
        slimePreloadExpressions(c.look);
    }
    const prevRoomValue=c.roomValue||"hall";
    c.uid=p.uid; c.session=p.session||null;
    /* 上鎖狀態與 epoch 不經 presence 廣播（只給房主
       自己與房內成員知道）；舊版送來的也忽略不存。 */
    c.roomValue=roomValue;
    c.inRoom=inRoom;
    c.visiting=false; /* 去向不公開，參觀與自己房一樣 */
    /* s155 大廳 presence 不清房內成員標記：inMyScene
       只由房頻道 presence 同步設定／清除，大廳粗狀態
       延遲不會把同房的人濾掉 */
    if(prevRoomValue!==roomValue) onRemoteRoomChange(c,prevRoomValue);
    return c;
  }
  function syncPresence(){
    if(!channel) return;
    const state=channel.presenceState()||{};
    const seen=new Set();
    Object.keys(state).forEach(key=>{
      (state[key]||[]).forEach(meta=>{
        /* 同一張身分證在別處登入（主張較晚，見 app-core
           claimWins）：先前這個下線。主張時間是後端
           server_time，不受兩台電腦時鐘差影響；主張
           相同（複製分頁）比 SESSION_ID，較晚開的贏。 */
        if(entered&&myIdentity.kind==="member"&&meta
          &&myIdentity.uid&&meta.uid===myIdentity.uid
          &&meta.session&&meta.session!==SESSION_ID
          &&claimWins(meta.loginAt||0,meta.session))
          setTimeout(kickedOut,0);
        const c=upsertRemote(meta); if(c) seen.add(c.id);
      });
    });
    chars.filter(c=>c.remote&&!c.npcSlime&&!seen.has(c.id))
      .forEach(c=>{
        /* s143：抓取者離線，他抓的人權威進寬限後恢復，
           不無限期忽略被抓者自己的 pos */
        chars.forEach(x=>{
          if(x.grabAuth&&x.grabAuth.holderId===c.id
            &&x.grabAuth.until===Infinity)
            x.grabAuth.until=Date.now()+4000;
        });
        if(me.grabbedByRemote===c.id){
          me.grabbedByRemote=null; me.grabbed=false;
          me.grabPos=null;
          dropChar(me,true);
        }
        if(victimThrow&&victimThrow.attacker===c){
          victimThrow=null; me.grabbed=false;
          me.thrownBy=null;
          dropChar(me,false);
        }
        if(!firstSync) addMsg("sys","",c.inRoom
          ?"👋 "+c.name+" 離開了"
          :"👋 "+c.name+" 離開大廳了",true);
        removeChar(c);
      });
    firstSync=false;
    renderOnline(); refreshLabels();
  }
  /* ---------- broadcast receivers ---------- */
  function startGrabbedBy(c){
    cancelChase();
    me.grabbedByRemote=c.id; me.grabbed=true; me.grabSpeed=10;
    me.path=null; me.target=null; me.state="idle";
    me.hop=null; me.falling=false;
    setExpression(me,"scared",2500);
    showBubble(me,pick(["哇啊啊——","哇！被抓起來了","放我下來～","飛起來啦！"]),
      2200,"surprised");
    SFX.squeak();
  }
  function endGrabbedBy(){
    if(!me.grabbedByRemote) return;
    me.grabbedByRemote=null; me.grabbed=false; me.tilt=0;
    /* 切走／偽裝期間被放下：靜靜站好，不補播掉落動畫（s130） */
    if(hallNotWatching()){
      me.hop=null; me.falling=false;
      me.pos.y=supportAt(me.pos.x,me.pos.z).h;
      return;
    }
    dropChar(me,true);
  }
  /* 房主上鎖／解鎖廣播（s150）：只走私有房頻道、只認
     房主本人（sender uid＝我正在參觀的房主），房外的
     人不知道誰上鎖。上鎖不趕人：房內訪客留下繼續
     互動（舊後端釘住原頻道、新後端換新頻道），只擋
     新訪客；解鎖解除釘住。 */
  /* s157 廣播不作身分證明：roomlock／roomkick 的
     payload（含 fromUid／epoch）是客戶端自填，房內
     訪客可偽造房主廣播踢人或假上鎖。收到通知只當
     「去後端確認」的觸發，後端 get_room_locked
     證實（kicked／epoch 已換／鎖定狀態）才離房或
     套用；偽造廣播後端查無此事，一律不生效。
     房主請離第一則廣播在後端登記完成前送出，
     確認會短間隔重試到登記完成，總延遲約一次
     RPC 往返；房主畫面主體移除不受影響、即時。
     後端 SQL 未啟用（降級模式）才退回信任廣播，
     與既有未啟用提示一致，不假裝安全。 */
  let roomTransitionVerifyToken=0;
  async function backendRoomState(ownerUid){
    const r=await rpc("get_room_locked",
      {p_owner_uid:ownerUid},true);
    if(!r||!r.ok) throw new Error("room state failed");
    return r;
  }
  function roomBackendUnavailable(e){
    return typeof rpcNotEnabled==="function"
      &&rpcNotEnabled(e);
  }
  function onRoomLock(p){
    if(!p||!isVisitingRoom()) return;
    const c=senderOf(p);
    const ownerUid=(c&&c.uid)||p.fromUid;
    if(!ownerUid||currentRoomOwnerUid()!==ownerUid) return;
    const apply=(locked,epoch)=>{
      if(!isVisitingRoom()
         ||currentRoomOwnerUid()!==ownerUid) return;
      knownRoomLocks.set(ownerUid,locked);
      if(typeof epoch==="number")
        noteRoomEpoch(ownerUid,epoch);
      if(p.secure) noteSecureVersion2();
      noteRoomLockTransition(locked);
      if(typeof onVisitRoomLockTransition==="function")
        onVisitRoomLockTransition(locked,
          (c&&c.name)||visitOwnerName);
      syncRoomChannel();
    };
    if(typeof rpc!=="function"||!myIdentity.auth){
      apply(!!p.locked,p.epoch); return;
    }
    backendRoomState(ownerUid).then(r=>{
      /* 只套後端證實的鎖定狀態與 epoch，不信 payload */
      apply(!!r.room_locked,r.room_epoch);
    }).catch(e=>{
      if(roomBackendUnavailable(e)) apply(!!p.locked,p.epoch);
      /* 其他失敗不套用，watchdog 對帳會校正 */
    });
  }
  /* 房主請離廣播（s150／s157 後端確認）：被請離的
     是我，後端證實 kicked 才回大廳；被請離的是
     別人，後端證實 epoch 已換才移出他的主體並
     換新頻道。偽造廣播兩者都不生效。 */
  function onRoomKick(p){
    if(!p||!p.targetUid||!isVisitingRoom()) return;
    const c=senderOf(p);
    const ownerUid=(c&&c.uid)||p.fromUid;
    if(!ownerUid||currentRoomOwnerUid()!==ownerUid) return;
    const ownerName=(c&&c.name)||visitOwnerName;
    const epochBefore=(typeof roomEpochFor==="function")
      ?roomEpochFor(ownerUid):undefined;
    const kickT0=performance.now();
    const leaveAsKicked=()=>{
      if(!isVisitingRoom()
         ||currentRoomOwnerUid()!==ownerUid) return;
      leaveVisitRoom("kicked",ownerName);
      roomTiming("kick-received-to-hall",
        performance.now()-kickT0);
    };
    const forgetTarget=()=>{
      if(!isVisitingRoom()
         ||currentRoomOwnerUid()!==ownerUid) return;
      forgetRoomOccupant(p.targetUid);
      syncRoomChannel();
    };
    if(typeof rpc!=="function"||!myIdentity.auth){
      if(p.targetUid===myIdentity.uid) leaveAsKicked();
      else forgetTarget();
      return;
    }
    const token=++roomTransitionVerifyToken;
    const delays=[0,500,1200,2500];
    const attempt=i=>{
      if(token!==roomTransitionVerifyToken
         ||!isVisitingRoom()
         ||currentRoomOwnerUid()!==ownerUid) return;
      backendRoomState(ownerUid).then(r=>{
        if(token!==roomTransitionVerifyToken) return;
        knownRoomLocks.set(ownerUid,!!r.room_locked);
        if(p.targetUid===myIdentity.uid){
          if(r.allowed===false&&r.access==="kicked"){
            noteRoomEpoch(ownerUid,r.room_epoch);
            leaveAsKicked(); return;
          }
        }else if(typeof r.room_epoch==="number"
            &&(epochBefore===undefined
              ||r.room_epoch>epochBefore)){
          noteRoomEpoch(ownerUid,r.room_epoch);
          forgetTarget(); return;
        }
        /* 後端還沒登記（房主 RPC 進行中）或偽造：
           短間隔重試，逾時不生效，watchdog 保底 */
        if(i+1<delays.length)
          setTimeout(()=>attempt(i+1),delays[i+1]);
      }).catch(e=>{
        if(roomBackendUnavailable(e)){
          if(p.targetUid===myIdentity.uid) leaveAsKicked();
          else forgetTarget();
          return;
        }
        if(i+1<delays.length)
          setTimeout(()=>attempt(i+1),delays[i+1]);
      });
    };
    attempt(0);
  }
  function onPos(p){
    const c=senderSameScene(p); if(!c) return;
    /* s143：寄件者正被抓／剛被放下等 ack 時，他自己的
       pos 是抓取前舊座標（hidden 節流更明顯），不套用，
       netPos 維持抓取者拖曳／放下位置，不跳回原位 */
    const stale=grabStalePosDecision(c.grabAuth,p.ackGrab,
      Date.now());
    if(stale==="accept-clear") c.grabAuth=null;
    if(stale!=="ignore"){
      c.netPos={x:clampNum(p.x,-hallLimit(.25),hallLimit(.25),c.pos.x),
        y:clampNum(p.y,0,3.2,0),z:clampNum(p.z,-hallLimit(.25),hallLimit(.25),c.pos.z)};
      c.netFace={x:clampNum(p.fx,-1,1,0),y:clampNum(p.fy,-1,1,1)};
      c.netMoving=!!p.moving;
    }else if(sceneDrag&&sceneDrag.mode==="grab"
      &&sceneDrag.char===c){
      /* 我正抓著他：netPos 跟著滑鼠拖曳位置走，放下瞬間
         緩動目標就是放下位置，不是他的舊原位 */
      c.netPos={x:c.pos.x,y:c.pos.y,z:c.pos.z};
    }
    if(p.grab&&p.grab.id){ /* 他抓著某人：被抓者掙扎給大家看 */
      const held=chars.find(x=>x.id===p.grab.id);
      if(held&&held!==me){
        held.struggleT=0.35;
        /* 旁觀者也以抓取者的拖曳座標為準：被抓者 hidden
           時他自己的 pos 停在原位，只靠他廣播會看到人
           沒被抓走、放下才瞬移 */
        held.grabAuth={id:p.grab.grabId
            ||(held.grabAuth&&held.grabAuth.id)
            ||("legacy:"+c.id),
          holderId:c.id,until:Infinity};
        held.netPos={x:clampNum(p.grab.x,-hallLimit(.25),
            hallLimit(.25),held.pos.x),
          y:clampNum(p.grab.y,0,3.2,held.pos.y),
          z:clampNum(p.grab.z,-hallLimit(.25),
            hallLimit(.25),held.pos.z)};
        held.netMoving=true;
      }
    }else{
      /* 抓取者 pos 不再帶 grab＝已放下：被他抓的人進入
         等 ack 寬限，被抓者舊 pos 在寬限內仍不套用 */
      chars.forEach(x=>{
        if(x.grabAuth&&x.grabAuth.holderId===c.id
          &&x.grabAuth.until===Infinity)
          x.grabAuth.until=Date.now()+4000;
      });
    }
    if(p.grab&&isMyNetId(p.grab.id)){
      me.grabPos={x:clampNum(p.grab.x,-hallLimit(.25),hallLimit(.25),me.pos.x),
        y:clampNum(p.grab.y,0,3.2,1),
        z:clampNum(p.grab.z,-hallLimit(.25),hallLimit(.25),me.pos.z)};
      /* 看不到大廳時不開始被抓動畫；回來時若還被抓著，
         下一筆位置廣播會同步目前狀態（s130／s133） */
      if(!me.grabbedByRemote&&!victimThrow&&!hallNotWatching())
        startGrabbedBy(c);
    }else if(me.grabbedByRemote===c.id&&!p.grab){
      endGrabbedBy(); /* 放下事件遺失時的保險 */
    }
  }
  function onGrab(p){
    if(!p||!isMyNetId(p.targetId)) return;
    const a=senderSameScene(p);
    if(p.phase==="start"&&a&&!victimThrow&&!me.grabbedByRemote
      &&!hallNotWatching())
      startGrabbedBy(a);
    else if(p.phase==="drop"){
      if(p.x!=null){
        me.pos.x=clampNum(p.x,-hallLimit(.25),hallLimit(.25),me.pos.x);
        me.pos.z=clampNum(p.z,-hallLimit(.25),hallLimit(.25),me.pos.z);
      }
      me.grabPos=null;
      endGrabbedBy();
      /* s143：drop 已處理、位置已是放下位置，立刻 ack＋
         強制送一次 pos。hidden 時位置計時器被節流到
         1 秒甚至更久，不主動送，抓取者那邊會先看到我
         跳回原位；回來時已站在放下位置，不重播被抓。 */
      if(p.grabId) lastGrabAck=p.grabId;
      sendPos(true);
    }
  }
  function onAttack(p){
    if(!p||!ATK[p.kind]) return;
    /* s134：接收端只負責把寄件者／目標對應到場景人物，
       播放與丟棄判定全走 app-actions 的統一入口
       playAttackEvent（evtId 去重、seq 判新舊、只認
       hidden／Excel 偽裝丟棄，失焦可見照常即時播放）。
       人物還沒同步進場景時 a／t 為 null，入口仍先登記
       事件，同一事件之後不重播。 */
    /* s136：攻擊與其他顯露變化一樣只認同場景——同房
       （自己房／參觀房）的攻擊三邊即時同步，大廳或別間
       房的攻擊不播；目標已離開我的場景也不在他身上
       播反應（免得回來時殘留表情）。 */
    const a=senderSameScene(p);
    let t=isMyNetId(p.targetId)?me:chars.find(x=>x.id===p.targetId);
    if(t&&t!==me&&!charVisibleInScene(t)) t=null;
    playAttackEvent(p,{role:t===me?"victim":"third",
      attacker:a,target:t||null});
  }
  function onBubble(p){
    const c=senderSameScene(p); if(!c||!p) return;
    showBubble(c,String(p.text||"").slice(0,120),
      clampNum(p.ms,600,8000,4200),
      EXPRS.indexOf(p.mood)>=0?p.mood:null);
  }
  function onSticker(p){
    const c=senderSameScene(p); if(!c||!p) return;
    const def=stickerById(p.sticker);
    if(def) showSticker(c,def);
  }
  function onExpr(p){
    const c=senderSameScene(p); if(!c||!p) return;
    if(EXPRS.indexOf(p.expr)>=0)
      setExpression(c,p.expr,clampNum(p.ms,300,4000,1600));
  }
  function onEmoji(p){
    const c=senderSameScene(p); if(!c||!p) return;
    floatEmoji(c,String(p.emo||"").slice(0,4));
  }
  function onWave(p){ const c=senderSameScene(p); if(c) wave(c); }
  /* s138 NPC 主持狀態／互動台詞：只處理同場景（大廳老萊、
     同一間個人房姆德），判定與播放走 app-npc。 */
  function onNpcState(p){
    if(!p||p.room!==sceneRoomValue()) return;
    if(typeof npcReceiveState==="function") npcReceiveState(p);
  }
  function onNpcAction(p){
    if(!p||p.room!==sceneRoomValue()) return;
    if(typeof npcReceiveAction==="function") npcReceiveAction(p);
  }
  /* 後登入者廣播 kick：同身分證的先前登入者收到就下線（只帶不公開 uid） */
  /* s139 盆栽：同房澆水／階段／落果同步（不帶獎勵金額） */
  function onTree(p){
    if(!p||p.room!==sceneRoomValue()) return;
    if(typeof treeReceive==="function") treeReceive(p);
  }
  /* s146 房內對話接收：只認同一個房間（room 值對上
     且寄件者同場景），大廳與別間房一律不收；不寫
     資料庫、只進這次在房期間的面板紀錄。寄件者
     名稱／顏色以 presence 人物為準（既有冒充邊界）。 */
  const seenRoomMsgIds=new Set();
  function onRoomChat(p){
    if(!p||!roomChatAccept(sceneRoomValue(),p.room)) return;
    const c=senderSameScene(p); if(!c) return;
    if(p.msg_id){
      if(seenRoomMsgIds.has(p.msg_id)) return;
      seenRoomMsgIds.add(p.msg_id);
      if(seenRoomMsgIds.size>300)
        seenRoomMsgIds.delete(seenRoomMsgIds.values().next().value);
    }
    const stk=p.sticker&&stickerById(p.sticker)
      ?p.sticker:null;
    addRoomMsg(c.id,c.name,
      String(p.text||"").slice(0,120),
      {sticker:stk,color:avatarColor(c),
       msg_id:p.msg_id||null});
  }
  function onKick(p){
    if(!p||!entered||myIdentity.kind!=="member") return;
    /* 只被主張較晚的登入踢（claimWins）：同分頁重新
       整理沿用舊主張，不會把別處較新的登入踢下線；
       新分頁／新裝置自動登入是新主張，會踢掉舊的；
       舊版沒帶 loginAt 視為新登入。 */
    if(myIdentity.uid&&p.uid===myIdentity.uid&&p.session
      &&p.session!==SESSION_ID
      &&claimWins(p.loginAt==null?null:p.loginAt,p.session))
      kickedOut();
  }
  function onJump(p){
    const c=senderSameScene(p); if(!c) return;
    setExpression(c,"happy",900); burstFx(c,"takeoff");
    c.jumpVisualT=0.55; /* 跳躍骨骼姿勢（張臂收腿）同步 */
  }
  const GESTURES=["sit","dance","clap","cheer","stretch",
    "bow","shrug"];
  function onGesture(p){
    const c=senderSameScene(p); if(!c||!p) return;
    if(GESTURES.indexOf(p.gesture)>=0)
      setGesture(c,p.gesture,clampNum(p.ms,600,6000,1900));
  }
  /* ---------- messages table ---------- */
  function rowToMsg(r){
    /* 狀態通知歷史紀錄也一律顯示暱稱，不把自己的換成「你」 */
    const text=String(r.text||"").slice(0,200);
    return {from:r.client_id,
      name:String(r.name||"大廳成員").slice(0,12),text,
      t:r.created_at?new Date(r.created_at).getTime():Date.now(),
      sys:r.kind==="status",
      sysKind:r.kind==="status"?"status":null,
      status:r.status||null,sticker:r.sticker||null,
      color:cleanColor(r.color),msg_id:r.msg_id||null};
  }
  function renderRow(r,live,opts){
    if(!r) return null;
    if(r.msg_id){
      if(seenMsgIds.has(r.msg_id)) return null;
      seenMsgIds.add(r.msg_id);
    }
    /* s145 呈現窗：超過 4 小時的訊息不畫（歷史與延遲
       到達的即時訊息都套用）；沒有 created_at 的保留，
       不誤刪剛送出尚未回填的訊息。 */
    if(r.created_at
      &&!chatMsgVisibleAt(new Date(r.created_at).getTime(),
        Date.now())) return null;
    const m=rowToMsg(r);
    /* s146 在房內收到大廳訊息（即時或補載）：進大廳
       暫存不畫在房內面板，未讀與通知照常，回大廳
       才看得到，不污染房內對話 */
    if(typeof roomChatKey!=="undefined"&&roomChatKey){
      hallMessages=hallMessages||[];
      hallMessages.push(m);
      if(hallMessages.length>140)
        hallMessages=hallMessages.slice(-140);
      const notified=(live&&!isMyClientId(m.from))
        ?noteNotifyActivity(m):false;
      if(live&&!isMyClientId(m.from)&&!m.sys){
        bumpUnread(); if(!notified) SFX.recv();
      }
      if(live) saveChatSnapshot();
      return null;
    }
    messages.push(m);
    if(messages.length>140) messages=messages.slice(-140);
    const div=renderMsg(m,opts);
    /* 線上即時訊息不經 addMsg：在這裡跳他人聊天／貼圖／
       狀態的系統通知（鈴鐺開啟且聊天收起或分頁不在前景時；
       m.sys 只在狀態通知時為真，自己的回音
       from===MY_ID 不通知）。通知已處理就不重播音效。 */
    const notified=(live&&!isMyClientId(m.from))
      ?noteNotifyActivity(m):false;
    if(live&&!isMyClientId(m.from)&&!m.sys){
      bumpUnread(); if(!notified) SFX.recv();
    }
    if(live) saveChatSnapshot(); /* 重載保留聊天，隨時最新 */
    return div;
  }
  async function loadHistory(force){
    /* 聊天紀錄只用通行證讀：沒有 Auth session 就不讀。
       force＝斷線恢復後補載：靠 msg_id 去重，只補進
       斷線期間漏掉的訊息，不重複顯示既有的。 */
    if(historyLoading||(historyLoaded&&!force)
      ||!client||!authSession) return;
    historyLoading=true;
    pruneChatWindow(); /* 重連補載前先清掉已逾 4 小時的 */
    /* 重載快照已畫出的訊息先登記去重，歷史合併不重複 */
    messages.forEach(m=>{
      if(m.msg_id) seenMsgIds.add(m.msg_id);
    });
    if(typeof hallMessages!=="undefined"&&hallMessages)
      hallMessages.forEach(m=>{
        if(m.msg_id) seenMsgIds.add(m.msg_id);
      });
    try{
      const {data,error}=await client.from("messages")
        .select("msg_id,client_id,name,text,kind,sticker,status,color,created_at")
        .gte("created_at",chatWindowCutoffISO(Date.now()))
        .order("created_at",{ascending:false}).limit(100);
      if(error) throw error;
      const rows=(data||[]).slice().reverse(); /* 最近 4 小時內、最多 100 則 */
      historyLoaded=true;
      if(!rows.length){
        if(!((typeof roomChatKey!=="undefined"&&roomChatKey)
             ?(hallMessages||[]).length:messages.length))
          addMsg("sys","",
            "🏠 歡迎來到大廳客廳，點地板可以走動，人物可以抓起來玩",true);
        return;
      }
      /* 與畫面上既有訊息（重載快照＋連線期間即時訊息）
         合併：比既有最早一則還舊的補在上方、比既有
         最新一則還新的（重載期間別人送的）接在下方，
         中間重疊的靠 msg_id 去重。捲動位置不跳：
         在底部維持底部，往上看歷史就補償上方新增
         高度，停在原來那則。 */
      const anchor=msgsEl.firstChild;
      const anchorTop=anchor?anchor.offsetTop:0;
      const prevTop=msgsEl.scrollTop;
      const atBottom=msgsEl.scrollHeight-prevTop
        -msgsEl.clientHeight<60;
      const existingT=((typeof roomChatKey!=="undefined"
        &&roomChatKey)?(hallMessages||[]):messages)
        .map(m=>m.t).filter(isFinite);
      const firstT=existingT.length
        ?Math.min.apply(null,existingT):Infinity;
      const prepend=[],append=[];
      rows.forEach(r=>{
        const t=r.created_at
          ?new Date(r.created_at).getTime():Date.now();
        const div=renderRow(r,false,{noScroll:true});
        if(!div) return;
        (t<firstT?prepend:append).push(div);
      });
      if(anchor) prepend.forEach(d=>
        msgsEl.insertBefore(d,anchor));
      /* append（重載期間的新訊息）已由 renderMsg 接在
         下方，順序正確；messages 陣列依時間排好，
         下次重載快照順序不亂 */
      if(typeof roomChatKey!=="undefined"&&roomChatKey
         &&hallMessages)
        hallMessages.sort((a,b)=>(a.t||0)-(b.t||0));
      else messages.sort((a,b)=>(a.t||0)-(b.t||0));
      if(atBottom) msgsEl.scrollTop=msgsEl.scrollHeight;
      else if(anchor)
        msgsEl.scrollTop=prevTop+(anchor.offsetTop-anchorTop);
      saveChatSnapshot();
    }catch(e){
      connToast(force&&historyLoaded
        ?"斷線期間的聊天訊息同步失敗，稍後會再試"
        :"聊天紀錄載入失敗，請稍後重新整理再試","warn",5200);
    }finally{ historyLoading=false; }
  }
  async function insertMsg(m){
    if(m.msg_id) seenMsgIds.add(m.msg_id); /* 自己的回音不重複顯示 */
    /* 訊息只用通行證寫：沒有 Auth session 就不送 */
    if(!client||!authSession) return;
    /* member_letter 只送給後端核對發話者身分（防冒名），
       不顯示、查詢也不撈它；後端政策要求它等於登入者
       自己的英文，缺了或不符都會被拒。 */
    const row={
      msg_id:m.msg_id||null,client_id:myNetId(),name:me.name,
      text:String(m.text||"").slice(0,200),kind:m.kind||"chat",
      sticker:m.sticker||null,status:m.status||null,
      color:myLook.outfit,member_letter:myIdentity.letter||null};
    try{
      const {error}=await client.from("messages").insert(row);
      if(error) throw error;
    }catch(e){
      if(!insertWarned){ insertWarned=true;
        connToast("訊息沒存進資料庫，請稍後再試；一直失敗請聯絡管理員","warn",5200); }
    }
  }
  /* ---------- position broadcast (10x/s + heartbeat) ---------- */
  function sendPos(force){
    /* 位置帶場景 room 值廣播：大廳、自己房、參觀房都送，
       接收端只處理同場景的（房內座標不會漏進大廳）。 */
    if(!channel||!subscribed||!entered) return;
    const held=(sceneDrag
      &&sceneDrag.mode==="grab"&&sceneDrag.char
      &&sceneDrag.char.remote)?sceneDrag.char:null;
    const payload={
      room:sceneRoomValue(),
      x:+me.pos.x.toFixed(3),y:+me.pos.y.toFixed(3),
      z:+me.pos.z.toFixed(3),
      fx:+me.faceX.toFixed(2),fy:+me.faceY.toFixed(2),
      moving:!!me.moving,
      ackGrab:lastGrabAck,
      grab:held?{id:held.id,
        grabId:held.grabAuth?held.grabAuth.id:null,
        x:+held.pos.x.toFixed(3),
        y:+held.pos.y.toFixed(3),z:+held.pos.z.toFixed(3)}:null};
    const key=JSON.stringify(payload), now=Date.now();
    if(!force&&key===lastSentKey&&now-lastPosSent<900) return;
    lastSentKey=key; lastPosSent=now;
    send("pos",payload);
  }
  function sendExpr(expr,ms){
    const now=Date.now();
    if(expr===lastExpr&&now-lastExprAt<600) return;
    lastExpr=expr; lastExprAt=now;
    send("expr",{expr,ms:ms||1600,room:sceneRoomValue()});
  }
  /* ---------- s154 房頻道 watchdog（同房互見自我修復） ----------
     以前同房看不到對方會永久卡住：錯過上鎖／請離換
     epoch 通知就留在舊 topic、頻道加入失敗重試 5 次
     後停擺、presence track 失敗名單漏人。現在在個人
     房期間每 2 秒校正一次：每 12 秒向後端對帳 epoch
     （只走 RPC，不廣播去向，房外仍推不出配對），
     頻道對不上／errored／未訂閱就重建，健康時重送
     presence＋位置讓對方重新辨認。被請離但錯過廣播
     時，對帳發現 kicked 就回大廳；上鎖／離線判定不
     在這裡趕人，交給頻道加入授權與既有進房核對。 */
  async function roomWatchTick(){
    if(!entered||intentionalClose||!inPersonalRoom()
       ||!channel||!subscribed) return;
    const owner=currentRoomOwnerUid();
    if(!owner) return;
    /* s157 epoch 對帳 RPC 背景跑，不阻塞下面的頻道
       健康校正／presence 重送（舊版 await RPC 才
       校正，RPC 慢時自我修復跟著慢） */
    if(Date.now()-roomEpochCheckAt>=12000
       &&myIdentity.auth&&typeof rpc==="function"){
      roomEpochCheckAt=Date.now();
      (async()=>{
      try{
        const r=await rpc("get_room_locked",
          {p_owner_uid:owner},true);
        if(!inPersonalRoom()
           ||currentRoomOwnerUid()!==owner) return;
        if(r&&r.ok){
          noteRoomEpoch(owner,r.room_epoch);
          knownRoomLocks.set(owner,!!r.room_locked);
          /* 自己房上鎖狀態被別處改掉也對帳回來（本機
             pending 未推上後端時不被舊值蓋掉） */
          if(owner===myIdentity.uid
             &&typeof r.room_locked==="boolean"
             &&r.room_locked!==myRoomLocked
             &&!roomLockPending
             &&typeof applyMyRoomLock==="function")
            applyMyRoomLock(r.room_locked,{});
          if(isVisitingRoom()&&r.allowed===false
             &&r.access==="kicked"){
            leaveVisitRoom("kicked",visitOwnerName);
            return;
          }
          /* epoch 對帳發現換了：立刻換正確頻道，
             不等下一輪 watchdog */
          if(roomTopic!==roomChannelTopic(owner,
               effectiveRoomEpoch(owner)))
            syncRoomChannel();
        }
      }catch(e){ /* 對帳失敗下輪再試，不中斷同步 */ }
      })();
    }
    if(!inPersonalRoom()||currentRoomOwnerUid()!==owner)
      return;
    const expected=roomChannelTopic(owner,
      effectiveRoomEpoch(owner));
    if(!roomChannel||roomTopic!==expected
       ||roomChannelState==="errored"||!roomSubscribed){
      roomRetryCount=0;
      syncRoomChannel();
      return;
    }
    /* s157 寬限已過就主動校正成員：presence sync
       事件漏接時，真的離開的人最多 4 秒內清掉，
       不留無限期殘影 */
    if(Date.now()>=roomPresenceGraceUntil)
      syncRoomPresence(roomChannel);
    try{ roomChannel.track({uid:myIdentity.uid,
      session:SESSION_ID}); }catch(e){}
    sendPos(true);
  }
  function ensureRoomWatchdog(){
    if(roomWatchTimer) return;
    /* s157 每 2 秒校正（舊版 4 秒）：頻道出錯／
       殘影清掉的自我修復延遲減半；epoch 對帳仍
       每 12 秒，不增加後端負擔 */
    roomWatchTimer=setInterval(()=>{ roomWatchTick(); },2000);
  }
  /* ---------- connect / disconnect / 自動重連 ---------- */
  function clearReconnectTimer(){
    if(reconnectTimer){ clearTimeout(reconnectTimer);
      reconnectTimer=null; }
  }
  /* 指數退避：1→2→4→8→15→30 秒封頂，再加一點抖動，
     多人同時斷線時不會同一秒一起擠回來。 */
  function scheduleReconnect(){
    if(intentionalClose||!entered||!ONLINE) return;
    needsResync=true; firstSync=true; subscribed=false;
    if(navigator.onLine===false){
      /* 離線時不空轉重試：等 online 事件立刻重連 */
      clearReconnectTimer();
      setConnectionState("failed");
      return;
    }
    setConnectionState("interrupted"); /* 黃燈：重連中 */
    if(reconnectTimer||connectInFlight) return;
    const base=reconnectAttempt<4
      ?1000*Math.pow(2,reconnectAttempt)
      :(reconnectAttempt===4?15000:30000);
    const delay=base+Math.random()*Math.min(1000,base*0.25);
    reconnectAttempt++;
    reconnectTimer=setTimeout(()=>{
      reconnectTimer=null; connect();
    },delay);
  }
  /* 立刻重試（網路恢復／切回分頁）：已連線就只做狀態
     校正；退避等待中就取消等待馬上連。 */
  function retryNow(resetBackoff){
    if(intentionalClose||!entered||!ONLINE) return;
    if(channel&&subscribed){
      trackPresence(); syncPresence(); sendPos(true);
      if(secureMode===false) secureMode=null;
      syncRoomChannel();
      return;
    }
    if(resetBackoff) reconnectAttempt=0;
    clearReconnectTimer();
    connect();
  }
  async function teardownChannel(){
    await teardownRoomChannel();
    const ch=channel; channel=null; channelState=null;
    subscribed=false;
    if(!ch) return;
    try{ await Promise.race([ch.untrack(),
      new Promise(r=>setTimeout(r,1200))]); }catch(e){}
    try{ if(client) await Promise.race([client.removeChannel(ch),
      new Promise(r=>setTimeout(r,1500))]); }catch(e){}
  }
  /* 恢復後同步狀態：presence 重新登記（暱稱／狀態／造型／
     所在房都在 payload 裡）、在線名單校正、位置與表情
     強制重送、補載漏掉的聊天。presence sync 事件本來
     就會在訂閱後觸發，這裡再延遲校正一次保險（名單
     還沒到齊時不跑，免得把大家誤判離線）。 */
  async function resyncAfterReconnect(ch,recovered){
    await trackPresence();
    if(myIdentity.kind==="member")
      send("kick",{uid:myIdentity.uid,session:SESSION_ID,
        loginAt:myIdentity.loginAt||0});
    loadHistory(recovered);
    /* s141：重連後重新探測資安啟用狀態並補加入房頻道
       （SQL 剛跑完、通行證續期都靠這裡生效） */
    if(secureMode!==true) secureMode=null;
    probeSecureMode().then(()=>syncRoomChannel());
    lastSentKey=""; lastExpr=""; lastExprAt=0;
    sendPos(true);
    if(me.expr&&me.expr!=="normal"&&me.exprT>0.2)
      sendExpr(me.expr,Math.round(me.exprT*1000));
    setTimeout(()=>{
      if(channel===ch&&subscribed
        &&Object.keys(ch.presenceState()||{}).length)
        syncPresence();
    },1200);
  }
  function connect(){
    if(!ONLINE) return Promise.resolve(null);
    /* 明確呼叫 connect（登入進大廳）就清 intentionalClose：
       登出後同頁重新登入不用重整也能連；退避重連路徑
       在 scheduleReconnect／retryNow 已先擋 */
    if(entered) intentionalClose=false;
    if(connectInFlight) return connectInFlight;
    connectInFlight=(async()=>{
      /* 重載快照已畫出的訊息先登記去重，即時回音不重複 */
      messages.forEach(m=>{
        if(m.msg_id) seenMsgIds.add(m.msg_id);
      });
      if(typeof hallMessages!=="undefined"&&hallMessages)
        hallMessages.forEach(m=>{
          if(m.msg_id) seenMsgIds.add(m.msg_id);
        });
      if(channel&&subscribed){
        clearReconnectTimer(); reconnectAttempt=0;
        await trackPresence(); return client;
      }
      if(channel&&channelState==="connecting") return client;
      /* 舊頻道已錯誤／逾時／被關閉：拆掉重建，不再卡在
         「channel 還在就直接返回」的連線失敗狀態 */
      if(channel) await teardownChannel();
      if(intentionalClose||!entered) return null;
      /* 只走私有頻道：沒有通行證就不加入任何頻道（不重試，
         通行證失效走 sessionExpired 回入口） */
      if(!myIdentity.auth||!authSession){
        setConnectionState("failed");
        connToast("登入通行證已失效，請登出後重新登入","err",5200);
        return null;
      }
      if(navigator.onLine===false){
        setConnectionState("failed");
        needsResync=true; /* online 事件會立刻重連 */
        return null;
      }
      setConnectionState(everSubscribed||needsResync
        ?"interrupted":"connecting");
      client=await getSbClient();
      if(!client){
        setConnectionState("failed");
        connToast("Supabase 程式載入失敗","err",5200);
        return null;
      }
      BackendAdapter.client=client;
      intentionalClose=false;
      /* 私有頻道：後端 realtime 政策只放行已核准會員，
         沒登入的人加入不了、也廣播不了。每次重連都用
         最新通行證（自動續期後 authSession 已更新）。 */
      try{ client.realtime.setAuth(authSession.access_token); }
      catch(e){}
      /* presence key＝帳號識別＋分頁 SESSION_ID：同瀏覽器
         兩個分頁（不同帳號或同帳號重複登入）key 都不同，
         不會被 presence 合併成一筆、一邊下線另一邊的
         在線狀態跟著亂。 */
      const ch=client.channel("lobby-room",{config:{
        private:true,presence:{key:myNetId()+":"+SESSION_ID},
        broadcast:{self:false}}});
      channel=ch; channelState="connecting";
      registerBroadcastHandlers(ch,"lobby");
      ch
        .on("presence",{event:"sync"},()=>{
          if(channel===ch) syncPresence(); })
        .on("postgres_changes",
          {event:"INSERT",schema:"public",table:"messages"},
          ({new:row})=>renderRow(row,true))
        .subscribe(async (status,err)=>{
          if(channel!==ch) return; /* 已拆掉的舊頻道不算 */
          if(status==="SUBSCRIBED"){
            const recovered=needsResync||everSubscribed;
            subscribed=true; channelState="subscribed";
            everSubscribed=true; needsResync=false;
            clearReconnectTimer(); reconnectAttempt=0;
            /* 重載快照淡出門檻：連線補上、presence 即將同步，
               app-boot 等到這裡才淡出，他人人物不閃 */
            window.__hallConnected=true;
            setConnectionState("connected"); /* 綠燈，恢復時跳提示 */
            await resyncAfterReconnect(ch,recovered);
            if(entered&&!greeted&&!inPersonalRoom()){ greeted=true;
              wave(me); showBubble(me,"我來啦 👋",2600); }
          }else if(status==="CHANNEL_ERROR"||status==="TIMED_OUT"
              ||status==="CLOSED"){
            subscribed=false; channelState="dropped";
            if(intentionalClose) return;
            /* 權限類錯誤只在第一輪提示，退避重試期間不洗版；
               通行證續期或網路恢復後有機會自己好起來 */
            if(reconnectAttempt===0&&err
              &&/private|unauthor|permission|policy/i
                .test(String(err.message||err)))
              connToast("即時頻道連不上，正在自動重連；"
                +"一直失敗請聯絡管理員","warn",6200);
            scheduleReconnect();
          }
        });
      if(!posTimer) posTimer=setInterval(()=>sendPos(false),100);
      ensureRoomWatchdog(); /* s154 同房互見自我修復 */
      return client;
    })();
    const done=connectInFlight;
    done.then(()=>{ if(connectInFlight===done)
      connectInFlight=null; },
      ()=>{ if(connectInFlight===done) connectInFlight=null; });
    return done;
  }
  async function disconnect(){
    intentionalClose=true; subscribed=false;
    clearReconnectTimer(); reconnectAttempt=0;
    needsResync=false; everSubscribed=false;
    secureMode=null; secureWarned=false;
    secureVersion=0; secureProbeAt=0; clearRoomPin();
    pendingRoomSends.length=0;
    if(posTimer){ clearInterval(posTimer); posTimer=null; }
    if(roomWatchTimer){ clearInterval(roomWatchTimer);
      roomWatchTimer=null; }
    clearRoomOccupants();
    chars.filter(c=>c.remote).slice().forEach(removeChar);
    firstSync=true; historyLoaded=false; lastSentKey=""; greeted=false;
    await teardownChannel();
    renderOnline(); refreshLabels();
  }
  return {connect,disconnect,trackPresence,insertMsg,sendPos,sendExpr,
    syncRoomChannel,noteRoomLockTransition,noteSecureVersion2,
    forgetRoomOccupant,clearKickedRoomSuppressions,
    /* s154 房頻道 presence 名單 uid（上鎖登記 admitted
       用，人物標記漏掉的人也算在房內） */
    roomOccupantUids:()=>Array.from(roomPresenceUids)
      .filter(uid=>uid&&uid!==myIdentity.uid),
    /* 回到分頁時主動重同步一次 presence：背景期間若被瀏覽器
       凍結而漏掉 sync 事件，人數立刻校正（未訂閱不跑，
       免得空名單誤判）。 */
    resyncPresence:()=>{ if(channel&&subscribed) syncPresence();
      else retryNow(false); },
    retryNow,
    /* 視覺／互動廣播帶場景 room 值送出：同場景（大廳／
       同一個人房）的人即時看到，攻擊也一樣（s136）。 */
    sendBubble:(text,mood,ms)=>{
      send("bubble",{text:String(text).slice(0,120),
        mood:mood||null,ms:ms||4200,room:sceneRoomValue()}); },
    sendSticker:id=>{
      send("sticker",{sticker:id,room:sceneRoomValue()}); },
    sendEmoji:emo=>{
      send("emoji",{emo:String(emo).slice(0,4),
        room:sceneRoomValue()}); },
    sendWave:()=>send("wave",{room:sceneRoomValue()}),
    sendGesture:(gesture,ms)=>send("gesture",
      {gesture,ms:ms||1900,room:sceneRoomValue()}),
    sendJump:()=>send("jump",{room:sceneRoomValue()}),
    /* s134：送出判定成功時產生的單一事件物件（evtId／
       seq／session 見 app-actions makeAttackEvent）；
       atkId 同值保留給舊版接收端去重，版本過渡期相容。
       s136：個人房內也送、帶場景 room 值，接收端只認
       同場景（獨處時 ROOM_PRIVATE_EVENTS 擋下不外流）。 */
    sendAttackEvent:evt=>{ if(evt)
      send("attack",{kind:evt.kind,targetId:evt.targetId,
        evtId:evt.evtId,atkId:evt.evtId,
        seq:evt.seq,session:evt.session,at:evt.at,
        room:sceneRoomValue()}); },
    /* s150 上鎖／解鎖廣播：只走私有房頻道，在房訪客
       即時收到上鎖、留下繼續互動（secure=true 表示
       後端名單授權已啟用，留下的人換新 epoch 頻道）；
       房外的人不知道誰上鎖，參觀鈕不顯示鎖定。 */
    sendRoomLock:(locked,epoch)=>{
      send("roomlock",{locked:!!locked,
        epoch:(typeof epoch==="number")?epoch:null,
        secure:secureVersion>=2,
        room:sceneRoomValue()}); },
    /* s150 請離廣播：只走私有房頻道（換 epoch 前的
       舊頻道），被請離者與房內的人收到、房外不知道
       誰被請離；之後換新頻道，留下的人繼續同步。 */
    sendRoomKick:(targetUid,epoch)=>{
      send("roomkick",{targetUid:targetUid||null,
        epoch:(typeof epoch==="number")?epoch:null,
        secure:secureVersion>=2,
        room:sceneRoomValue()}); },
    /* s143：start 組 grabId 並登記權威（until=Infinity，
       抓取期間被抓者舊 pos 不套用）；drop 沿用同一 id，
       netPos 先定在放下位置、進入等 ack 寬限（4 秒，
       舊版沒 ack 也自動恢復），被抓者 ack 後才恢復
       套用他自己的 pos。 */
    sendGrab:(c,phase)=>{
      if(phase==="start"||!c.grabAuth)
        c.grabAuth={id:SESSION_ID+":grab"+(++myGrabSeq),
          holderId:myNetId(),until:Infinity};
      if(phase==="drop"){
        c.grabAuth.until=Date.now()+4000;
        c.netPos={x:c.pos.x,
          y:(typeof supportAt==="function")
            ?supportAt(c.pos.x,c.pos.z).h:c.pos.y,
          z:c.pos.z};
        c.netMoving=false;
      }
      send("grab",{targetId:c.id,phase,
        grabId:c.grabAuth.id,x:c.pos.x,z:c.pos.z,
        room:sceneRoomValue()}); },
    /* s138 NPC：主持者廣播位置／朝向／台詞，互動者廣播
       抓獲道歉／賭博結果台詞；都帶場景 room 值，同場景
       的人即時看到，獨處個人房由 ROOM_PRIVATE_EVENTS
       擋下不外流。獎勵金額不廣播，只播台詞。 */
    sendNpcState:payload=>{ if(payload)
      send("npc",Object.assign({},payload,
        {room:payload.room||sceneRoomValue()})); },
    sendNpcAction:payload=>{ if(payload)
      send("npc-action",Object.assign({},payload,
        {room:payload.room||sceneRoomValue()})); },
    /* s139 盆栽澆水同步：階段／落果給同房看，金額不廣播；
       獨處個人房由 ROOM_PRIVATE_EVENTS 擋下不外流 */
    sendTree:payload=>{ if(payload)
      send("tree",Object.assign({},payload,
        {room:payload.room||sceneRoomValue()})); },
    /* s146 房內對話：走房私有頻道 broadcast（獨處由
       ROOM_PRIVATE_EVENTS 擋下不外流），不寫資料庫 */
    sendRoomChat:payload=>{ if(payload)
      send("roomchat",Object.assign({},payload,
        {room:sceneRoomValue(),at:Date.now()})); }};
})();
/* 切回分頁／視窗取得焦點／從快取還原時校正人數：
   背景期間 presence sync 本來就照常更新數字，這裡只是
   補上瀏覽器凍結分頁時可能漏掉的那一次。 */
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&Net){ Net.resyncPresence();
    /* s143：hidden 期間被抓／被放下，回來立刻送目前
       位置（已站在放下位置），不重播舊動作 */
    Net.sendPos(true); }
});
window.addEventListener("focus",()=>{ if(Net) Net.resyncPresence(); });
window.addEventListener("pageshow",()=>{ if(Net) Net.resyncPresence(); });
/* 網路恢復立刻重連（退避歸零），不等退避計時器 */
window.addEventListener("online",()=>{ if(Net) Net.retryNow(true); });

