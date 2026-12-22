/* 聊聊基地 — app-npc.js（s138，載入順序見 index.html，勿調換）
   No.21 怪盜姆德／No.22 乞丐老萊：種類 NPC，不能選造型、
   不進市集與召喚池；圖鑑遇過才解鎖 CG 與故事，未遇黑剪影。
   出現判定以台北時間為全員共同時鐘（與後端同一套 FNV-1a
   種子，backend-canonical.sql B13／npc-rates-s168.sql）：
   s168 改定——姆德在每個冬夜時段前 4 分鐘、每間有人在的
   個人房各擲 20%（房間上鎖也進得去，鎖只擋玩家參觀）；
   老萊在每小時 :00／:30 後 3 分鐘、擲 25% 出現在大廳。
   位置與台詞由同場景第一人主持廣播，主持離開自動交接；
   抓獲禮物、賭博輸贏、每人每次限一次一律後端 RPC 定案，
   SQL 未跑只提示、不發獎、不扣款、不假裝成功。
   NPC 不做 Z/X/C/V 攻擊、抓取與跟隨，右鍵只有抓獲／賭博。 */
"use strict";

/* ---------- 純判定（自動測試直接載這份檔驗證） ---------- */
const NPC_TAIPEI_OFFSET_MS=8*60*60*1000;
/* s168：姆德出現 4 分鐘、老萊出現 3 分鐘（後端同值） */
const NPC_APPEARANCE={
  mude:{chance:20,activeMs:4*60*1000,action:"抓獲"},
  laolai:{chance:25,activeMs:3*60*1000,action:"賭博"},
};
/* 姆德道歉禮物機率表（總和 100%，後端 npc.sql 同一份） */
const NPC_MUDE_REWARDS=[
  {type:"item",item_id:"summon-ticket",name:"史萊姆召喚券",
   icon:"ticket",qty:1,chance:10},
  {type:"coins",coins:3,chance:20},
  {type:"coins",coins:50,chance:5},
  {type:"coins",coins:30,chance:10},
  {type:"coins",coins:20,chance:20},
  {type:"item",item_id:"coin-jar-small",name:"小型金幣罐",
   icon:"jar",qty:1,chance:35},
];
/* 老萊賭博（總和 100%）：90% 輸扣 10、10% 贏加 50 */
const NPC_LAOLAI_GAMBLE=[
  {won:false,coin_delta:-10,chance:90},
  {won:true,coin_delta:50,chance:10},
];
const NPC_DIALOGUE={
  mude:{
    appear:[
      "今晚的月色真適合偷東西。",
      "噓，別告訴房主。",
      "我只是路過借個暖。",
      "窗縫沒關好，我就順路進來看看。",
      "別緊張，我偷的是安靜，不是你的東西。",
      "壁爐的火不錯，借我烤一下圍巾。",
    ],
    locked:[
      "鎖得住人，鎖不住我。",
      "門鎖得越牢，越像在邀請我檢查窗戶。",
      "放心，鎖我沒碰，我走的是月光那條路。",
      "這間房鎖著，代表主人很珍惜安穩呢。",
      "鎖孔我不撬，怪盜也是有禮貌的。",
    ],
    wander:[
      "棉被角摺得不錯，給你九分。",
      "這裡的暖氣，值得我多待一會兒。",
      "我只看看，真的只看看。",
      "噓，雪落在窗外，別吵醒它。",
      "紅圍巾配月光，今晚的我特別帥。",
      "房主的枕頭看起來很好睡……不行，忍住。",
    ],
    caught:[
      "哇，被抓到了！手腳很快嘛。",
      "等一下，我可以解釋——雖然解釋聽起來很像狡辯。",
      "好吧，這次是你贏了。",
      "眼罩都差點被你嚇歪了。",
      "怪盜守則第一條：被正面抓到，就要認帳。",
    ],
    apology:[
      "對不起啦，這個道歉禮物收下，別生氣。",
      "驚嚇費我付，這份歉意請你收好。",
      "我借了暖，也該留下謝禮。",
      "這是我道歉袋裡的心意，收下就和解。",
      "下次我會先敲窗……大概吧。",
    ],
    disappear:[
      "霜氣要散了，我先告辭。",
      "下次不會被你抓到了。",
      "月亮在催我了，晚安。",
      "記得把窗縫關好，雖然我還是進得來。",
      "今晚的安靜我帶走一點點，謝謝招待。",
    ],
  },
  laolai:{
    appear:[
      "行行好，賭一把翻身。",
      "老萊我今天手氣旺。",
      "輸了別怪我，贏了分我一點。",
      "整點鐘聲一響，老萊就來討生活啦。",
      "門口燈下坐一會兒，運氣會自己走過來。",
      "來來來，十枚金幣，賭個今晚的好心情。",
    ],
    wander:[
      "這碗還沒滿，我的心也還沒滿。",
      "補丁越多，故事越多，別小看老萊。",
      "骰子聲真好聽，像金幣在唱歌。",
      "誰贏了記得分我一點，說好的喔。",
      "大廳真暖，比街角好多了。",
      "我不是貪心，我是還沒翻身成功。",
    ],
    invite:[
      "來賭一把？十枚金幣，贏了五十。",
      "老萊開局，輸贏先說清，絕不賴帳。",
      "手氣旺的時候不賭，什麼時候賭？",
      "一把定輸贏，痛快一點嘛。",
      "行行好，陪老萊賭這一把。",
      "贏了你翻身，輸了當請我喝茶。",
    ],
    win:[
      "哎呀，你手氣真旺，老萊認輸！",
      "五十枚拿去，說好的，老萊不賴帳。",
      "這把是你贏，補丁裡的幸運金幣都給你。",
      "翻身啦翻身啦，記得請我喝茶。",
      "老萊輸得心服口服，今晚你最旺。",
    ],
    lose:[
      "嘿嘿，十枚歸老萊，謝謝你請喝茶。",
      "輸了別怪我，剛剛說好的喔。",
      "老萊手氣旺，沒騙你吧？",
      "這十枚我收下，今晚有熱湯喝了。",
      "別灰心，運氣這種東西，下次就輪到你。",
    ],
    noMoney:[
      "沒本錢還想翻身？",
      "金幣不夠十枚，老萊不賒帳。",
      "先去賺點本錢，再來找老萊賭。",
      "賒帳害人，這規矩老萊年輕時學乖了。",
      "口袋空空就先坐下喝口茶，別硬賭。",
    ],
    disappear:[
      "鐘聲催人，老萊先去下一站討生活。",
      "碗收好、拐杖拿好，改天再賭。",
      "門口燈要換班了，我也該走啦。",
      "下次整點見，記得帶本錢。",
      "老萊告辭，祝你今晚手氣旺。",
    ],
  },
};

function npcTaipeiParts(ms){
  const d=new Date(ms+NPC_TAIPEI_OFFSET_MS);
  return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,
    day:d.getUTCDate(),hour:d.getUTCHours(),
    minute:d.getUTCMinutes(),second:d.getUTCSeconds(),
    ms:d.getUTCMilliseconds()};
}
function npcTaipeiStartEpoch(p,minute){
  return Date.UTC(p.year,p.month-1,p.day,p.hour,minute,0,0)
    -NPC_TAIPEI_OFFSET_MS;
}
function npcStartStamp(startMs){
  const p=npcTaipeiParts(startMs);
  const pad=n=>String(n).padStart(2,"0");
  return p.year+pad(p.month)+pad(p.day)+"-"
    +pad(p.hour)+pad(p.minute);
}
/* 冬夜＝四景輪換第 4 格（夏日→夏夜→冬日→冬夜，每 10 分鐘）；
   只在該時段前 4 分鐘活躍，時段開始即擲一次。 */
function npcMudeWindow(ms){
  const p=npcTaipeiParts(ms);
  const slotStartMinute=Math.floor(p.minute/10)*10;
  const slotIndex=Math.floor((p.hour*60+p.minute)/10)%4;
  if(slotIndex!==3) return null;
  const start=npcTaipeiStartEpoch(p,slotStartMinute);
  const active=NPC_APPEARANCE.mude.activeMs;
  if(ms<start||ms>=start+active) return null;
  return {start,end:start+active,scene:"winter-night"};
}
/* 老萊：每小時 :00／:30 開始，前 3 分鐘活躍。 */
function npcLaolaiWindow(ms){
  const p=npcTaipeiParts(ms);
  const slotStartMinute=p.minute<30?0:30;
  const start=npcTaipeiStartEpoch(p,slotStartMinute);
  const active=NPC_APPEARANCE.laolai.activeMs;
  if(ms<start||ms>=start+active) return null;
  return {start,end:start+active,scene:"hall"};
}
function npcEventKey(npcId,startMs,roomOwnerUid){
  return npcId+":"+npcStartStamp(startMs)+":"
    +(npcId==="mude"?String(roomOwnerUid||""): "hall");
}
/* FNV-1a 32-bit，與 assets/npc.sql 的 npc_hash32 完全相同；
   輸入全為 ASCII（id／時間戳／uuid），逐字元即逐 byte。 */
function npcHash32(text){
  let h=2166136261;
  const s=String(text||"");
  for(let i=0;i<s.length;i++){
    h^=s.charCodeAt(i)&255;
    h=Math.imul(h,16777619);
  }
  return h>>>0;
}
function npcRoll10000(eventKey){
  return npcHash32(eventKey)%10000;
}
function npcAppears(npcId,eventKey){
  const def=NPC_APPEARANCE[npcId];
  if(!def) return false;
  return npcRoll10000(eventKey)<def.chance*100;
}
function npcLine(npcId,category,seedText){
  const bank=(NPC_DIALOGUE[npcId]||{})[category]||[];
  if(!bank.length) return "";
  return bank[npcHash32(seedText||category)%bank.length];
}
/* 主持者：同場景在場者的 uid 排序第一位；全員算出同一個，
   主持離開後下一位自然接手。 */
function npcChooseHost(uids,myUid){
  const list=[...new Set((uids||[]).filter(Boolean).map(String))]
    .sort();
  if(!list.length) return myUid||null;
  return list[0];
}
const isNpcChar=c=>!!(c&&c.npcSlime);

/* ---------- 執行期 ---------- */
const NPC_DEFS_RUNTIME={
  mude:{id:"mude",name:"怪盜姆德",center:[-1.8,-1.6],
    expr:"smug"},
  laolai:{id:"laolai",name:"乞丐老萊",center:[0.7,2.5],
    expr:"plead"},
};
const npcRuntime={mude:null,laolai:null};
const npcCompletedEvents=new Set(); /* 本次出現已互動（每人一次） */
const npcPendingEvents=new Set();
let npcBackendEnabled=null; /* null 未確認／true 可用／false SQL 未跑 */
let npcBackendWarned=false;
let npcEncounterFetchFor=null;
let npcEncounterFetchPending=false;
let npcLastTickAt=0;

function npcScenePeople(sceneValue){
  const people=[];
  chars.forEach(c=>{
    if(isNpcChar(c)) return;
    if(c.isMe){
      if(presenceRoomValue()===sceneValue)
        people.push({uid:myIdentity.uid||null,char:c});
      return;
    }
    if(!c.remote||!c.uid) return;
    const theirs=c.roomValue||(c.inRoom?"room:":"hall");
    if(theirs===sceneValue) people.push({uid:c.uid,char:c});
  });
  return people;
}
function npcHostUid(sceneValue){
  const people=npcScenePeople(sceneValue);
  return npcChooseHost(people.map(p=>p.uid),myIdentity.uid);
}
function npcAmHost(rt){
  const host=npcHostUid(rt.sceneValue);
  if(!myIdentity.uid) return true; /* demo／背景驗證中先本機主持 */
  if(host===myIdentity.uid) return true;
  /* 主持分頁被凍結／斷線但 presence 還在：狀態太久沒來，
     下一位暫時接手走動與說話；主持回來後以主持狀態為準。 */
  const now=Date.now();
  return now-rt.spawnedAt>2500
    &&now-(rt.lastStateAt||rt.spawnedAt)>4500;
}
function npcCurrentEvent(npcId,now){
  if(typeof inHall!=="function"||!inHall()) return null;
  if(npcId==="laolai"){
    if(inPersonalRoom()) return null;
    const win=npcLaolaiWindow(now);
    if(!win) return null;
    const eventKey=npcEventKey(npcId,win.start,null);
    if(!npcAppears(npcId,eventKey)) return null;
    return {...win,eventKey,sceneValue:"hall",roomOwnerUid:null};
  }
  if(!inPersonalRoom()) return null;
  const ownerUid=currentRoomOwnerUid();
  if(!ownerUid) return null;
  const win=npcMudeWindow(now);
  if(!win) return null;
  const eventKey=npcEventKey(npcId,win.start,ownerUid);
  if(!npcAppears(npcId,eventKey)) return null;
  return {...win,eventKey,sceneValue:"room:"+ownerUid,
    roomOwnerUid:ownerUid};
}
function npcSpawnPos(def,eventKey){
  const h=npcHash32(eventKey+":spawn");
  const ang=(h%628)/100, rad=.55+((h>>8)%70)/100;
  const x=def.center[0]+Math.cos(ang)*rad;
  const z=def.center[1]+Math.sin(ang)*rad*.72;
  return nearestFloorSpot(x,z);
}
function npcRemoveRuntime(npcId){
  const rt=npcRuntime[npcId];
  if(!rt) return;
  if(rt.char) removeChar(rt.char);
  npcRuntime[npcId]=null;
}
function npcSpawn(npcId,ev,now){
  const def=NPC_DEFS_RUNTIME[npcId];
  const pos=npcSpawnPos(def,ev.eventKey);
  const c=makeChar({id:"npc-"+npcId,kind:"npc-slime",
    name:def.name,status:"online",pos:[pos.x,pos.z],
    look:{slime:npcId}},false);
  c.npcSlime=true;
  c.npcId=npcId;
  c.npcEventKey=ev.eventKey;
  c.npcSceneValue=ev.sceneValue;
  c.npcRoomOwnerUid=ev.roomOwnerUid;
  c.npcHiddenForMe=false;
  c.remote=true; /* 位置由主持廣播驅動，步行系統平滑跟隨 */
  c.inRoom=npcId==="mude";
  c.roomValue=ev.sceneValue;
  c.roomOwner=ev.roomOwnerUid;
  c.speed=1.12;
  c.netPos={x:pos.x,y:0,z:pos.z};
  c.netFace={x:0,y:1};
  c.netMoving=false;
  makeLabel(c,chars.length);
  refreshLabels();
  if(typeof slimePreloadLook==="function")
    slimePreloadLook(c.look);
  const locked=npcId==="mude"
    &&typeof roomLockedFor==="function"
    &&roomLockedFor(ev.roomOwnerUid)===true;
  const rt={npcId,char:c,eventKey:ev.eventKey,
    sceneValue:ev.sceneValue,roomOwnerUid:ev.roomOwnerUid,
    start:ev.start,end:ev.end,spawnedAt:now,
    lastStateAt:0,lastBroadcastAt:0,
    nextWanderAt:now+1800,
    lineSeq:0,lineText:"",lineCategory:"",
    departLineShown:false,encounterAttemptAt:0,
    encounterDone:false,overrideUntil:0,lockedAtSpawn:locked};
  npcRuntime[npcId]=rt;
  /* 剛出現（或剛進場且還在開場半分鐘內）先說登場台詞；
     鎖房時姆德優先說鎖房專屬句。主持狀態到達後以主持為準。 */
  if(now-ev.start<30000){
    const cat=locked?"locked":"appear";
    rt.lineSeq=1; rt.lineCategory=cat;
    rt.lineText=locked
      ?NPC_DIALOGUE.mude.locked[0]
      :npcLine(npcId,cat,ev.eventKey+":"+cat);
    showBubble(c,rt.lineText,4200,def.expr);
    setExpression(c,def.expr,1800);
  }
  npcMarkEncounter(rt);
  return rt;
}
function npcEnsure(npcId,now){
  const ev=npcCurrentEvent(npcId,now);
  let rt=npcRuntime[npcId];
  if(!ev){
    if(rt) npcRemoveRuntime(npcId);
    return null;
  }
  if(npcId==="mude"&&npcCompletedEvents.has(ev.eventKey)){
    if(rt) npcRemoveRuntime(npcId);
    return null;
  }
  if(rt&&(!chars.includes(rt.char)
      ||rt.eventKey!==ev.eventKey
      ||rt.sceneValue!==ev.sceneValue)){
    npcRemoveRuntime(npcId);
    rt=null;
  }
  if(!rt) rt=npcSpawn(npcId,ev,now);
  return rt;
}
function npcHostLine(rt,now){
  const def=NPC_DEFS_RUNTIME[rt.npcId];
  const remain=rt.end-now;
  if(remain<=15000){
    if(!rt.departLineShown){
      rt.departLineShown=true;
      rt.lineSeq=999; rt.lineCategory="disappear";
      rt.lineText=npcLine(rt.npcId,"disappear",
        rt.eventKey+":disappear");
      if(now>=rt.overrideUntil)
        showBubble(rt.char,rt.lineText,4200,def.expr);
    }
    return;
  }
  const bucket=Math.floor((now-rt.start)/15000)+1;
  if(bucket<=rt.lineSeq) return;
  rt.lineSeq=bucket;
  if(bucket===1){
    const locked=rt.npcId==="mude"
      &&typeof roomLockedFor==="function"
      &&roomLockedFor(rt.roomOwnerUid)===true;
    rt.lineCategory=locked?"locked":"appear";
    rt.lineText=locked?NPC_DIALOGUE.mude.locked[0]
      :npcLine(rt.npcId,"appear",rt.eventKey+":appear");
  }else{
    rt.lineCategory=rt.npcId==="laolai"&&bucket%2===0
      ?"invite":"wander";
    rt.lineText=npcLine(rt.npcId,rt.lineCategory,
      rt.eventKey+":"+rt.lineCategory+":"+bucket);
  }
  if(now>=rt.overrideUntil){
    showBubble(rt.char,rt.lineText,4200,def.expr);
    setExpression(rt.char,def.expr,1500);
  }
}
function npcHostWander(rt,now){
  const c=rt.char;
  if(now<rt.nextWanderAt) return;
  if(c.path&&c.path.length) return;
  rt.nextWanderAt=now+4200+Math.random()*3800;
  const def=NPC_DEFS_RUNTIME[rt.npcId];
  for(let i=0;i<10;i++){
    const ang=Math.random()*Math.PI*2;
    const rad=.7+Math.random()*2.3;
    const x=def.center[0]+Math.cos(ang)*rad;
    const z=def.center[1]+Math.sin(ang)*rad*.74;
    if(!isFloorSpot(x,z)) continue;
    if(Math.hypot(x-c.pos.x,z-c.pos.z)<.8) continue;
    walkTo(c,x,z);
    return;
  }
  const p=nearestFloorSpot(def.center[0],def.center[1]);
  walkTo(c,p.x,p.z);
}
function npcBroadcastState(rt,now,force){
  if(!ONLINE||!Net||!Net.sendNpcState) return;
  if(!force&&now-rt.lastBroadcastAt<500) return;
  rt.lastBroadcastAt=now;
  const c=rt.char;
  Net.sendNpcState({
    npcId:rt.npcId,eventKey:rt.eventKey,room:rt.sceneValue,
    roomOwnerUid:rt.roomOwnerUid,
    x:+c.pos.x.toFixed(3),y:+c.pos.y.toFixed(3),
    z:+c.pos.z.toFixed(3),
    fx:+c.faceX.toFixed(2),fy:+c.faceY.toFixed(2),
    moving:!!c.moving,
    lineSeq:rt.lineSeq,lineText:rt.lineText,
    lineCategory:rt.lineCategory,
    expr:NPC_DEFS_RUNTIME[rt.npcId].expr,
  });
}
function npcTick(){
  const now=Date.now();
  npcLastTickAt=now;
  npcFetchEncounters(false);
  ["mude","laolai"].forEach(npcId=>{
    const rt=npcEnsure(npcId,now);
    if(!rt) return;
    if(!rt.encounterDone) npcMarkEncounter(rt);
    if(npcAmHost(rt)){
      rt.char.remote=false; /* 主持本機走路系統驅動 */
      npcHostLine(rt,now);
      npcHostWander(rt,now);
      npcBroadcastState(rt,now,false);
    }else{
      rt.char.remote=true; /* 非主持跟隨主持廣播位置 */
    }
  });
}
function npcReceiveState(p){
  if(!p||!NPC_DEFS_RUNTIME[p.npcId]) return;
  const now=Date.now();
  const ev=npcCurrentEvent(p.npcId,now);
  if(!ev||ev.eventKey!==p.eventKey
      ||ev.sceneValue!==p.room) return;
  const rt=npcEnsure(p.npcId,now);
  if(!rt) return;
  /* 只認主持者（或主持狀態已過期時的接手者），避免兩邊
     同時廣播時位置跳來跳去。 */
  const host=npcHostUid(rt.sceneValue);
  const senderUid=p.fromUid||null;
  const hostFresh=now-(rt.lastStateAt||0)<4500
    &&rt.lastStateFrom===host;
  if(senderUid&&host&&senderUid!==host&&hostFresh) return;
  if(senderUid&&myIdentity.uid&&senderUid===myIdentity.uid)
    return;
  rt.lastStateAt=now;
  rt.lastStateFrom=senderUid;
  const c=rt.char;
  c.remote=true;
  c.netPos={x:clamp(parseFloat(p.x)||c.pos.x,-12,12),
    y:clamp(parseFloat(p.y)||0,0,3),
    z:clamp(parseFloat(p.z)||c.pos.z,-12,12)};
  c.netFace={x:clamp(parseFloat(p.fx)||0,-1,1),
    y:clamp(parseFloat(p.fy)||1,-1,1)};
  c.netMoving=!!p.moving;
  const seq=parseInt(p.lineSeq,10)||0;
  if(seq>rt.lineSeq&&p.lineText){
    rt.lineSeq=seq;
    rt.lineText=String(p.lineText).slice(0,80);
    rt.lineCategory=String(p.lineCategory||"");
    if(now>=rt.overrideUntil){
      showBubble(c,rt.lineText,4200,p.expr||null);
      if(p.expr) setExpression(c,p.expr,1500);
    }
  }
}
function npcBroadcastAction(rt,action,line,expr){
  if(!ONLINE||!Net||!Net.sendNpcAction) return;
  Net.sendNpcAction({npcId:rt.npcId,eventKey:rt.eventKey,
    room:rt.sceneValue,roomOwnerUid:rt.roomOwnerUid,
    action,line:String(line||"").slice(0,80),expr:expr||null});
}
function npcReceiveAction(p){
  if(!p||!NPC_DEFS_RUNTIME[p.npcId]) return;
  const now=Date.now();
  const ev=npcCurrentEvent(p.npcId,now);
  if(!ev||ev.eventKey!==p.eventKey
      ||ev.sceneValue!==p.room) return;
  const rt=npcEnsure(p.npcId,now);
  if(!rt||!p.line) return;
  rt.overrideUntil=now+4200;
  showBubble(rt.char,String(p.line).slice(0,80),4200,p.expr||null);
  if(p.expr) setExpression(rt.char,p.expr,1800);
}

/* ---------- 圖鑑遇過解鎖 ---------- */
function npcApplyEncounterData(r){
  if(!r) return;
  if(Array.isArray(r.encounters)
      &&typeof setNpcEncounters==="function")
    setNpcEncounters(r.encounters);
  if(Array.isArray(r.recent_interactions)){
    r.recent_interactions.forEach(x=>{
      if(x&&x.event_key) npcCompletedEvents.add(x.event_key);
    });
    const rt=npcRuntime.mude;
    if(rt&&npcCompletedEvents.has(rt.eventKey))
      npcRemoveRuntime("mude");
  }
}
async function npcFetchEncounters(force){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth)
    return null;
  const who=myIdentity.letter||myIdentity.uid||"member";
  if(!force&&npcEncounterFetchFor===who) return null;
  if(npcEncounterFetchPending) return null;
  npcEncounterFetchPending=true;
  try{
    const r=await rpc("get_my_npc_encounters",{},true);
    if(r&&r.ok){
      npcBackendEnabled=true;
      npcEncounterFetchFor=who;
      npcApplyEncounterData(r);
      return r;
    }
    return r;
  }catch(e){
    if(rpcNotEnabled(e)){
      npcBackendEnabled=false;
      npcEncounterFetchFor=who;
    }
    return null;
  }finally{
    npcEncounterFetchPending=false;
  }
}
async function npcMarkEncounter(rt){
  if(!rt||rt.encounterDone) return;
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth)
    return;
  const now=Date.now();
  if(now-rt.encounterAttemptAt<30000) return;
  rt.encounterAttemptAt=now;
  try{
    const r=await rpc("mark_npc_encounter",{
      p_npc_id:rt.npcId,p_event_key:rt.eventKey,
      p_room_owner_uid:rt.roomOwnerUid},true);
    if(r&&r.ok){
      npcBackendEnabled=true;
      rt.encounterDone=true;
      npcApplyEncounterData(r);
      if(typeof buildStylePanel==="function"
          &&document.querySelector("#styleOverlay.show"))
        buildStylePanel(true,true);
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      npcBackendEnabled=false;
      rt.encounterDone=true; /* 本次不再重試，互動時明確提示 */
      npcWarnBackend();
    }
  }
}
function npcWarnBackend(){
  if(npcBackendWarned) return;
  npcBackendWarned=true;
  connToast("NPC 後端尚未啟用：請管理員跑 assets/backend-canonical.sql 整理段；"
    +"在那之前不會發獎、不會扣款，圖鑑也先不解鎖。",
    "warn",7200);
}

/* ---------- 右鍵互動 ---------- */
function npcInteractionState(c){
  if(!isNpcChar(c)) return null;
  const label=c.npcId==="mude"?"抓獲":"賭博";
  if(npcPendingEvents.has(c.npcEventKey))
    return {label:"處理中…",disabled:true};
  if(npcCompletedEvents.has(c.npcEventKey))
    return {label:c.npcId==="mude"?"已抓獲":"已賭過",
      disabled:true};
  return {label,disabled:false};
}
function npcResultText(npcId,result){
  if(!result) return "";
  if(npcId==="mude"){
    if(result.type==="item")
      return "得到"+(result.name||"道歉禮物")+" ×"
        +(result.qty||1);
    return "得到金幣 ×"+(result.coins||0);
  }
  return result.won?"賭贏了，金幣 +50":"賭輸了，金幣 -10";
}
async function npcInteract(c){
  if(!isNpcChar(c)) return;
  const rt=npcRuntime[c.npcId];
  if(!rt||rt.char!==c) return;
  const now=Date.now();
  const ev=npcCurrentEvent(c.npcId,now);
  if(!ev||ev.eventKey!==rt.eventKey){
    connToast(c.name+"已經離開了，下次再遇見吧。","warn",4200);
    npcRemoveRuntime(c.npcId);
    return;
  }
  if(npcCompletedEvents.has(rt.eventKey)){
    connToast(c.npcId==="mude"
      ?"這次出現你已經抓獲過姆德了。"
      :"這次出現你已經跟老萊賭過了。","warn",4200);
    return;
  }
  if(npcPendingEvents.has(rt.eventKey)) return;
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth){
    connToast("登入驗證完成後才能互動；這次沒有發獎或扣款。",
      "warn",5200);
    return;
  }
  npcPendingEvents.add(rt.eventKey);
  try{
    const r=await rpc("interact_npc",{
      p_npc_id:rt.npcId,p_event_key:rt.eventKey,
      p_room_owner_uid:rt.roomOwnerUid},true);
    if(r&&r.ok){
      npcBackendEnabled=true;
      npcCompletedEvents.add(rt.eventKey);
      rt.encounterDone=true;
      if(typeof setBackpackData==="function")
        setBackpackData(r.coins,r.items,r.owned_slimes);
      npcApplyEncounterData(r);
      const result=r.result||{};
      const text=npcResultText(rt.npcId,result);
      if(rt.npcId==="mude"){
        const caught=npcLine("mude","caught",
          rt.eventKey+":caught:"+myIdentity.uid);
        const apology=npcLine("mude","apology",
          rt.eventKey+":apology:"+myIdentity.uid);
        rt.overrideUntil=Date.now()+5200;
        showBubble(c,caught,2400,"surprised");
        setExpression(c,"surprised",1800);
        npcBroadcastAction(rt,"caught",caught,"surprised");
        SFX.pop();
        setTimeout(()=>{
          if(npcRuntime.mude!==rt) return;
          showBubble(c,apology,3000,"plead");
          setExpression(c,"plead",2200);
          npcBroadcastAction(rt,"apology",apology,"plead");
        },1100);
        connToast("抓獲怪盜姆德！"+text+"，已放進背包／金幣。",
          null,6200);
        if(typeof confettiBurst==="function") confettiBurst(42);
        /* 道歉後只對抓到的人消失，其他人還可以抓。 */
        setTimeout(()=>{
          if(npcRuntime.mude===rt) npcRemoveRuntime("mude");
        },4300);
      }else{
        const cat=result.won?"win":"lose";
        const line=npcLine("laolai",cat,
          rt.eventKey+":"+cat+":"+myIdentity.uid);
        rt.overrideUntil=Date.now()+4600;
        showBubble(c,line,4200,result.won?"plead":"smug");
        setExpression(c,result.won?"plead":"smug",2000);
        npcBroadcastAction(rt,cat,line,
          result.won?"plead":"smug");
        connToast(text+"。目前金幣 "
          +Number(r.coins||0).toLocaleString("zh-TW")+"。",
          result.won?null:"warn",6200);
        if(result.won){
          SFX.wave();
          if(typeof confettiBurst==="function")
            confettiBurst(36);
        }else SFX.err();
      }
      return;
    }
    const err=r&&r.error;
    if(r&&(r.coins!=null||r.items))
      setBackpackData(r.coins,r.items,r.owned_slimes);
    npcApplyEncounterData(r);
    if(err==="already_done"){
      npcCompletedEvents.add(rt.eventKey);
      connToast(c.npcId==="mude"
        ?"這次出現你已經抓獲過姆德了。"
        :"這次出現你已經跟老萊賭過了。","warn",5200);
      if(c.npcId==="mude") npcRemoveRuntime("mude");
    }else if(err==="insufficient"){
      const line=npcLine("laolai","noMoney",
        rt.eventKey+":noMoney:"+myIdentity.uid);
      rt.overrideUntil=Date.now()+4200;
      showBubble(c,line,4200,"plead");
      npcBroadcastAction(rt,"no-money",line,"plead");
      connToast("金幣不足 10，不能跟老萊賭博；沒有扣款。",
        "warn",5600);
      SFX.err();
    }else if(err==="backpack_full"||err==="overflow"){
      const line="等一下，你的袋子裝不下我的道歉禮物啦。";
      rt.overrideUntil=Date.now()+4200;
      showBubble(c,line,4200,"surprised");
      npcBroadcastAction(rt,"backpack-full",line,"surprised");
      connToast(err==="overflow"
        ?"這個道具在背包已達上限，清出數量後再抓姆德；這次不算抓獲。"
        :"背包格子滿了，清出空格後再抓姆德；這次不算抓獲。",
        "warn",6400);
      SFX.err();
    }else if(err==="locked"){
      connToast("這間房已上鎖，或你不在房內，不能抓姆德；"
        +"這次不算抓獲。","warn",5600);
      SFX.err();
    }else if(err==="not_active"||err==="not_appearing"){
      connToast(c.name+"這次沒有真的出現，或已經離開了。",
        "warn",5200);
      npcRemoveRuntime(c.npcId);
    }else if(err==="not_approved"){
      connToast("登入狀態已失效，請重新登入後再互動。",
        "err",5600);
    }else{
      connToast("NPC 互動連不上伺服器，請稍後再試；"
        +"若金幣或背包已變動，以背包顯示為準。","err",6200);
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      npcBackendEnabled=false;
      npcWarnBackend();
      const line=c.npcId==="mude"
        ?"後端還沒開通，我先不交道歉禮物喔。"
        :"後端還沒開通，這把先不算。";
      rt.overrideUntil=Date.now()+4200;
      showBubble(c,line,4200,"plead");
    }else{
      connToast("NPC 互動連不上伺服器，請稍後再試；"
        +"這次沒有確認成功前，不會假裝發獎或扣款。",
        "err",6200);
    }
  }finally{
    npcPendingEvents.delete(rt.eventKey);
  }
}

if(typeof document!=="undefined"){
  setInterval(npcTick,250);
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden) npcTick();
  });
  window.addEventListener("focus",npcTick);
}
