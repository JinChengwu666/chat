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
     Z/X/C/V attacks, grab/drop and the follow target. s66 骨骼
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
   - 上鎖（s135）：presence 帶 roomLocked，別人參觀鈕即時
     變鎖定；房主上鎖另廣播 roomlock，在房訪客收到就溫和
     請回大廳並提示（app-room leaveLockedVisitRoom）。
   Connection lamp: yellow connecting, green connected, yellow
   reconnecting/interrupted, red failed — driven by channel status.
   斷線自動重連（s106 預覽）：頻道錯誤／逾時／被關閉時以
   指數退避重建頻道（1→2→4→8→15→30 秒封頂＋抖動），
   網路恢復／切回分頁時立刻重試；恢復後重新 track
   presence（暱稱／狀態／造型／所在房）、補同步在線名單、
   強制送一次位置與表情、補載斷線期間漏掉的聊天訊息。 */
Net=(function(){
  let client=null, channel=null, subscribed=false, intentionalClose=false;
  let channelState=null; /* connecting／subscribed／dropped */
  let reconnectTimer=null, reconnectAttempt=0, connectInFlight=null;
  let needsResync=false, everSubscribed=false;
  let historyLoaded=false, historyLoading=false, posTimer=null, firstSync=true;
  let lastPosSent=0, lastSentKey="", lastExpr="", lastExprAt=0;
  let insertWarned=false, greeted=false;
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
    const mine=presenceRoomValue();
    const theirs=(p&&typeof p.room==="string"&&p.room)
      ?p.room:(c.roomValue||"hall");
    return theirs===mine?c:null;
  };
  /* presence 不帶英文與數字：只用不公開的 uid 內部識別。
     room 用通用值：大廳 "hall"、個人房 "room:<ownerUid>"
     （之後開放參觀時訪客的 room 指向房主 uid）。
     在個人房時 x/z 報大廳保存位置，角色由 room 值隱藏。 */
  function presencePayload(){
    const xy=presenceXY();
    return {id:myNetId(),name:me.name,
      status:myStatus,look:myLook,x:xy.x,z:xy.z,
      room:presenceRoomValue(),
      roomLocked:!!myRoomLocked,
      uid:myIdentity.kind==="member"?myIdentity.uid:null,
      session:SESSION_ID,loginAt:myIdentity.loginAt||0};
  }
  /* 個人房隱私：房內沒有其他人時，泡泡／貼圖／表情／
     emoji／揮手／跳躍／抓人／攻擊／位置一律不送上共用
     頻道，獨處的內容不外流；有人同房（參觀）才送，房間
     本來就開放所有成員參觀；上鎖後訪客已被請出，獨處
     內容一樣不外流。攻擊本來就要有同房目標才成立，
     這裡再擋一層保底。 */
  const ROOM_PRIVATE_EVENTS={pos:1,bubble:1,sticker:1,emoji:1,
    expr:1,wave:1,jump:1,grab:1,gesture:1,attack:1,
    npc:1,"npc-action":1,tree:1};
  function othersInMyRoom(){
    const mine=presenceRoomValue();
    return chars.some(c=>c.remote&&!c.npcSlime
      &&c.roomValue===mine); /* 姆德不算同房真人，獨處不外流 */
  }
  function send(event,payload){
    if(!channel||!subscribed) return;
    if(ROOM_PRIVATE_EVENTS[event]&&inPersonalRoom()
      &&!othersInMyRoom()) return;
    try{ channel.send({type:"broadcast",event,
      payload:Object.assign({from:myNetId(),
        fromUid:myIdentity.uid||null},payload||{})}); }catch(e){}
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
    const roomValue=(typeof p.room==="string"&&p.room)?p.room:"hall";
    const inRoom=roomValue.indexOf("room:")===0;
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
      c.netFace={x:0,y:1}; c.netMoving=false; c.followId=null;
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
    c.roomLocked=!!p.roomLocked;
    knownRoomLocks.set(p.uid,c.roomLocked);
    /* 正在參觀的房間被房主上鎖（presence 即時同步）：
       溫和請回大廳並提示；延後一拍避開 presence sync
       迴圈中切場景。roomlock 廣播是另一條即時路徑。 */
    if(c.roomLocked&&isVisitingRoom()
       &&currentRoomOwnerUid()===p.uid)
      setTimeout(()=>leaveLockedVisitRoom(c.name),0);
    c.roomValue=roomValue;
    c.roomOwner=inRoom?roomValue.slice(5):null;
    c.inRoom=inRoom;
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
    cancelFollow(false); cancelChase();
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
  /* 房主上鎖廣播：只認房主本人（sender uid＝我正在參觀
     的房主）且 locked=true 才請回大廳；解鎖不用動作，
     參觀鈕靠 presence roomLocked 即時恢復。 */
  function onRoomLock(p){
    const c=senderOf(p); if(!c||!p||!p.locked) return;
    if(!isVisitingRoom()
       ||currentRoomOwnerUid()!==c.uid) return;
    c.roomLocked=true; knownRoomLocks.set(c.uid,true);
    leaveLockedVisitRoom(c.name);
  }
  function onPos(p){
    const c=senderSameScene(p); if(!c) return;
    c.netPos={x:clampNum(p.x,-hallLimit(.25),hallLimit(.25),c.pos.x),
      y:clampNum(p.y,0,3.2,0),z:clampNum(p.z,-hallLimit(.25),hallLimit(.25),c.pos.z)};
    c.netFace={x:clampNum(p.fx,-1,1,0),y:clampNum(p.fy,-1,1,1)};
    c.netMoving=!!p.moving;
    c.followId=p.followId||null; /* 他跟隨的目標 */
    if(p.grab&&p.grab.id){ /* 他抓著某人：被抓者掙扎給大家看 */
      const held=chars.find(x=>x.id===p.grab.id);
      if(held&&held!==me) held.struggleT=0.35;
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
      endGrabbedBy();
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
    if(!p||p.room!==presenceRoomValue()) return;
    if(typeof npcReceiveState==="function") npcReceiveState(p);
  }
  function onNpcAction(p){
    if(!p||p.room!==presenceRoomValue()) return;
    if(typeof npcReceiveAction==="function") npcReceiveAction(p);
  }
  /* 後登入者廣播 kick：同身分證的先前登入者收到就下線（只帶不公開 uid） */
  /* s139 盆栽：同房澆水／階段／落果同步（不帶獎勵金額） */
  function onTree(p){
    if(!p||p.room!==presenceRoomValue()) return;
    if(typeof treeReceive==="function") treeReceive(p);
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
    const m=rowToMsg(r);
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
    /* 重載快照已畫出的訊息先登記去重，歷史合併不重複 */
    messages.forEach(m=>{
      if(m.msg_id) seenMsgIds.add(m.msg_id);
    });
    try{
      const {data,error}=await client.from("messages")
        .select("msg_id,client_id,name,text,kind,sticker,status,color,created_at")
        .order("created_at",{ascending:false}).limit(100);
      if(error) throw error;
      const rows=(data||[]).slice().reverse(); /* 最近 100 則 */
      historyLoaded=true;
      if(!rows.length){
        if(!messages.length)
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
      const existingT=messages.map(m=>m.t).filter(isFinite);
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
      messages.sort((a,b)=>(a.t||0)-(b.t||0));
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
      room:presenceRoomValue(),
      x:+me.pos.x.toFixed(3),y:+me.pos.y.toFixed(3),
      z:+me.pos.z.toFixed(3),
      fx:+me.faceX.toFixed(2),fy:+me.faceY.toFixed(2),
      moving:!!me.moving,
      followId:followTarget?followTarget.id:null,
      grab:held?{id:held.id,x:+held.pos.x.toFixed(3),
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
    send("expr",{expr,ms:ms||1600,room:presenceRoomValue()});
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
      return;
    }
    if(resetBackoff) reconnectAttempt=0;
    clearReconnectTimer();
    connect();
  }
  async function teardownChannel(){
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
    if(connectInFlight) return connectInFlight;
    connectInFlight=(async()=>{
      /* 重載快照已畫出的訊息先登記去重，即時回音不重複 */
      messages.forEach(m=>{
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
      ch
        .on("presence",{event:"sync"},()=>{
          if(channel===ch) syncPresence(); })
        .on("broadcast",{event:"pos"},({payload})=>onPos(payload))
        .on("broadcast",{event:"bubble"},({payload})=>onBubble(payload))
        .on("broadcast",{event:"sticker"},({payload})=>onSticker(payload))
        .on("broadcast",{event:"expr"},({payload})=>onExpr(payload))
        .on("broadcast",{event:"emoji"},({payload})=>onEmoji(payload))
        .on("broadcast",{event:"wave"},({payload})=>onWave(payload))
        .on("broadcast",{event:"jump"},({payload})=>onJump(payload))
        .on("broadcast",{event:"gesture"},({payload})=>onGesture(payload))
        .on("broadcast",{event:"attack"},({payload})=>onAttack(payload))
        .on("broadcast",{event:"grab"},({payload})=>onGrab(payload))
        .on("broadcast",{event:"kick"},({payload})=>onKick(payload))
        .on("broadcast",{event:"roomlock"},({payload})=>onRoomLock(payload))
        .on("broadcast",{event:"npc"},({payload})=>onNpcState(payload))
        .on("broadcast",{event:"npc-action"},({payload})=>onNpcAction(payload))
        .on("broadcast",{event:"tree"},({payload})=>onTree(payload))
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
    if(posTimer){ clearInterval(posTimer); posTimer=null; }
    chars.filter(c=>c.remote).slice().forEach(removeChar);
    firstSync=true; historyLoaded=false; lastSentKey=""; greeted=false;
    await teardownChannel();
    renderOnline(); refreshLabels();
  }
  return {connect,disconnect,trackPresence,insertMsg,sendPos,sendExpr,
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
        mood:mood||null,ms:ms||4200,room:presenceRoomValue()}); },
    sendSticker:id=>{
      send("sticker",{sticker:id,room:presenceRoomValue()}); },
    sendEmoji:emo=>{
      send("emoji",{emo:String(emo).slice(0,4),
        room:presenceRoomValue()}); },
    sendWave:()=>send("wave",{room:presenceRoomValue()}),
    sendGesture:(gesture,ms)=>send("gesture",
      {gesture,ms:ms||1900,room:presenceRoomValue()}),
    sendJump:()=>send("jump",{room:presenceRoomValue()}),
    /* s134：送出判定成功時產生的單一事件物件（evtId／
       seq／session 見 app-actions makeAttackEvent）；
       atkId 同值保留給舊版接收端去重，版本過渡期相容。
       s136：個人房內也送、帶場景 room 值，接收端只認
       同場景（獨處時 ROOM_PRIVATE_EVENTS 擋下不外流）。 */
    sendAttackEvent:evt=>{ if(evt)
      send("attack",{kind:evt.kind,targetId:evt.targetId,
        evtId:evt.evtId,atkId:evt.evtId,
        seq:evt.seq,session:evt.session,at:evt.at,
        room:presenceRoomValue()}); },
    /* s135 上鎖／解鎖廣播：在房訪客即時收到上鎖請回大廳；
       不在 ROOM_PRIVATE_EVENTS 裡，獨處上鎖也送得出去
       （別人靠 presence 更新參觀鈕）。 */
    sendRoomLock:locked=>{
      send("roomlock",{locked:!!locked,
        room:presenceRoomValue()}); },
    sendGrab:(c,phase)=>{
      send("grab",{targetId:c.id,phase,x:c.pos.x,z:c.pos.z,
        room:presenceRoomValue()}); },
    /* s138 NPC：主持者廣播位置／朝向／台詞，互動者廣播
       抓獲道歉／賭博結果台詞；都帶場景 room 值，同場景
       的人即時看到，獨處個人房由 ROOM_PRIVATE_EVENTS
       擋下不外流。獎勵金額不廣播，只播台詞。 */
    sendNpcState:payload=>{ if(payload)
      send("npc",Object.assign({},payload,
        {room:payload.room||presenceRoomValue()})); },
    sendNpcAction:payload=>{ if(payload)
      send("npc-action",Object.assign({},payload,
        {room:payload.room||presenceRoomValue()})); },
    /* s139 盆栽澆水同步：階段／落果給同房看，金額不廣播；
       獨處個人房由 ROOM_PRIVATE_EVENTS 擋下不外流 */
    sendTree:payload=>{ if(payload)
      send("tree",Object.assign({},payload,
        {room:payload.room||presenceRoomValue()})); }};
})();
/* 切回分頁／視窗取得焦點／從快取還原時校正人數：
   背景期間 presence sync 本來就照常更新數字，這裡只是
   補上瀏覽器凍結分頁時可能漏掉的那一次。 */
document.addEventListener("visibilitychange",()=>{
  if(!document.hidden&&Net) Net.resyncPresence();
});
window.addEventListener("focus",()=>{ if(Net) Net.resyncPresence(); });
window.addEventListener("pageshow",()=>{ if(Net) Net.resyncPresence(); });
/* 網路恢復立刻重連（退避歸零），不等退避計時器 */
window.addEventListener("online",()=>{ if(Net) Net.retryNow(true); });

