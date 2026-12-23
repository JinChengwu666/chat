/* 聊聊基地 — app-actions.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= animation & actions ================= */
function setExpression(c,expr,ms){
  c.expr=expr; c.exprT=(ms||1600)/1000;
  if(c.isMe&&ONLINE&&Net&&expr!=="normal")
    Net.sendExpr(expr,ms);
  /* matching head-side effects, throttled per character */
  if(FX_FOR[expr]&&c.fxCool<=0){ spawnFx(c,expr); c.fxCool=.55; }
}
/* Z／X／C／V 判定專用表情（app-slime slimeExprFor 讀取）：
   平常只用開心臉、不眨眼，表情只在判定時切換，時間到
   自動回開心臉；face2 是第二段（X 被踹 surprised 飛出
   →落地 dizzy、V 甩出 dizzy）。被抓（V／拖曳）期間由
   grabbed 狀態顯示 surprised 掙扎，放下即回開心臉，
   不走這裡。 */
function setAtkFace(c,face,sec,face2,sec2){
  c.atkFace=face; c.atkFaceT=sec;
  c.atkFace2=face2||null; c.atkFace2T=sec2||0;
}
/* 肢體動作（坐下／跳舞／拍手／鞠躬…，s66 起由
   app-pixel 骨骼驅動）：貼圖、待機小動作共用入口。
   sync=true 時（我的待機小動作）廣播給同場景的人，
   大家即時看到同一個動作；貼圖動作已隨貼圖廣播，
   不重複送。 */
function setGesture(c,name,ms,sync){
  c.gesture=name; c.gestureT=(ms||1800)/1000;
  c.gestureDur=c.gestureT;
  if(sync&&c.isMe&&ONLINE&&Net&&Net.sendGesture)
    Net.sendGesture(name,ms||1800);
}
/* Walk to a floor destination. A target on or inside furniture is
   normalised to the nearest clean floor spot beside it — characters
   never climb, step or hop onto an object to get there. If the character
   is standing on a surface the user placed them on, the route first
   crosses that surface, drops off its edge, then stays on the floor. */
function walkTo(c,x,z){
  if(c.isMe&&atkChase&&!chasePathing) cancelChase();
  /* a fresh walk order from me (floor / furniture click) ends following;
     follow's own repaths and the path watchdog set followPathing */
  if(c.isMe&&followTarget&&!followPathing&&!chasePathing) cancelFollow(false);
  const goal=nearestFloorSpot(x,z);
  if(Math.abs(c.pos.y-supportAt(c.pos.x,c.pos.z).h)<.05
     &&Math.hypot(goal.x-c.pos.x,goal.z-c.pos.z)<.14){
    c.path=null; c.target=null; c.state="idle";
    return goal;
  }
  const path=findPath(c,goal.x,goal.z);
  if(path&&path.length){
    c.path=path;
    c.target=path[path.length-1];
    c.state="walk";
  }else{
    c.path=null; c.target=null; c.state="idle";
    /* 追打中無路徑不冒這句蓋掉「別跑！」：chasePath
       有直線接近保底，真的走不到由追打揮空提示 */
    if(c.isMe&&!followPathing&&!chasePathing)
      showBubble(c,"那裡走不過去啦",1400);
  }
  return goal;
}
/* Clicking a piece of furniture walks to the nearest standable floor
   beside it (or stops before it) — it never climbs on top. Standing on
   furniture happens only by grabbing a character and dropping them there. */
function walkBesideSurface(c,sf,x,z){
  const goal=walkTo(c,x,z);
  if(c.isMe&&goal) showMarker(goal.x,goal.z,0);
  return goal;
}
/* Legacy name kept for the verification handle: it walks beside the
   surface now, it does not stand on it. */
const goStand=walkBesideSurface;
/* ---------- follow a character ----------
   Keep ~1.15 units from the target on clean floor (A* routing avoids
   furniture), repathing as they move — including while they are grabbed,
   placed on furniture or knocked flying, so I trail to the new spot.
   Stops when I press arrows / joystick, click the floor, attack, grab
   myself, or toggle it off in the right-click menu. */
const FOLLOW_DIST=1.15;
function followGoalFor(t){
  let dx=me.pos.x-t.pos.x, dz=me.pos.z-t.pos.z;
  const d=Math.hypot(dx,dz);
  if(d<.01){ dx=1; dz=0; } else { dx/=d; dz/=d; }
  const base=Math.atan2(dz,dx);
  for(const r of [FOLLOW_DIST,1.45,1.8])
    for(const off of [0,.55,-.55,1.1,-1.1,1.7,-1.7,Math.PI]){
      const x=t.pos.x+Math.cos(base+off)*r, z=t.pos.z+Math.sin(base+off)*r;
      if(isFloorSpot(x,z)) return {x,z};
    }
  return nearestFloorSpot(t.pos.x+dx*FOLLOW_DIST,t.pos.z+dz*FOLLOW_DIST);
}
function startFollow(c){
  if(!c||c.isMe||c.npcSlime||!charVisibleInScene(c)) return; /* 同場景才能跟隨；NPC 不跟隨 */
  followTarget=c; followRepath=0;
  showBubble(me,"跟著"+c.name+"走～",1500);
  updateFollow(0);
  if(ONLINE&&Net) Net.sendPos(true); /* 同步跟隨目標 */
}
function cancelFollow(stop){
  if(!followTarget) return;
  followTarget=null;
  if(ONLINE&&Net) Net.sendPos(true);
  if(stop!==false){
    me.path=null; me.target=null;
    if(me.state==="walk") me.state="idle";
  }
}
function updateFollow(dt){
  const t=followTarget;
  if(!t) return;
  if(meInputVector()){ cancelFollow(false); return; } /* I take over */
  if(me.grabbed||me.hop||me.falling||me.atkT>0||atkChase) return;
  const dist=Math.hypot(t.pos.x-me.pos.x,t.pos.z-me.pos.z);
  const settled=!t.grabbed&&!t.thrownBy&&!t.flyingThrow;
  if(settled&&dist<=FOLLOW_DIST+.18){
    if(me.path){ me.path=null; me.target=null; me.state="idle"; }
    faceToward(me,t);
    return;
  }
  followRepath-=dt;
  if(followRepath>0&&me.path) return;
  followRepath=.35;
  const goal=followGoalFor(t);
  if(me.path&&me.target&&Math.hypot(me.target.x-goal.x,me.target.z-goal.z)<.25)
    return; /* already heading to about the right spot */
  followPathing=true;
  walkTo(me,goal.x,goal.z);
  followPathing=false;
}
function hopOnto(c,tx,tz,ty){
  const d=Math.hypot(tx-c.pos.x,tz-c.pos.z);
  startHop(c,tx,tz,ty,Math.max(.5,(ty-c.pos.y)*.55+d*.18),clamp(.42+d*.16,.45,.9));
}
function startHop(c,tx,tz,ty,arc,dur){
  if(Math.abs((tx-c.pos.x)-(tz-c.pos.z))>.05)
    c.face=(tx-c.pos.x)-(tz-c.pos.z)>0?1:-1;
  c.hop={t:0,dur:dur||.45,fx:c.pos.x,fz:c.pos.z,fy:c.pos.y,tx,tz,ty,arc:arc||.5};
  c.falling=false; c.vy=0;
}
function landChar(c,impact){
  burstFx(c,"land",impact);
  c.surface=supportAt(c.pos.x,c.pos.z);
  if(isGroundSup(c.surface)){
    c.placedOn=null; /* back on the ground: avoidance resumes */
  }else if(c.dropFromGrab){
    c.placedOn=c.surface; /* the one allowed way up: grabbed and placed */
  }else if(c.placedOn!==c.surface){
    /* Safety net: a jump / fall / fight must never settle on furniture.
       Hop straight back down to the nearest clean floor spot. */
    const p=nearestFloorSpot(c.pos.x,c.pos.z);
    c.placedOn=null;
    if(impact>.45) squash(c);
    startHop(c,p.x,p.z,supportAt(p.x,p.z).h,.45,.5);
    return;
  }
  if(impact>1.2){ squash(c); if(!c.flyingThrow&&!c.kicked) SFX.drop(); }
  else if(impact>.45) squash(c);
  if(c.flyingThrow&&isGroundSup(c.surface)){
    if(!c.throwBounced){
      /* first touchdown: roll / bounce forward once, dust everywhere */
      c.throwBounced=true; SFX.thud();
      burstFx(c,"land",2.2);
      const a=rand(0,Math.PI*2);
      const land=findLanding(c.pos.x,c.pos.z,Math.cos(a),Math.sin(a),.85,.4);
      c.spin=0; tween(c,{spin:Math.PI*2},.42,"power1.out",()=>{ c.spin=0; });
      startHop(c,land.x,land.z,supportAt(land.x,land.z).h,.34,.42);
      showBubble(c,pick(["哎喲喂呀！","骨頭要散了…"]),1400,"dizzy");
      return;
    }
    c.flyingThrow=false; c.throwSettleAt=0; c.hurtT=.9; c.hurtKind="throw";
    setExpression(c,"dizzy",1900); spawnFx(c,"dizzy");
    setAtkFace(c,"dizzy",1.9);
    showBubble(c,pick(["頭好暈…星星在轉","再也不敢了啦…","飛好遠…"]),1900,"dizzy");
    floatEmoji(c,"💫");
  }
  if(c.kicked){ c.kicked=false; SFX.thud(); burstFx(c,"land",1.4);
    setExpression(c,"dizzy",1400); /* X 被踹落地：暈眩 */
    setAtkFace(c,"dizzy",1.5); }
  if(c.dropFromGrab&&impact>2.4){
    setExpression(c,"dizzy",1400);
    showBubble(c,pick(["哎喲！","頭好暈…","落地啦！","再丟一次嘛"]),1600,"dizzy");
  } else if(c.dropFromGrab&&impact>1.5){
    setExpression(c,"pain",900);
  } else if(c.dropFromGrab&&!isGroundSup(c.surface)){
    setExpression(c,"happy",1000);
    showBubble(c,pick(["站上"+c.surface.name+"啦！","這裡視野真好","穩穩站好～"]),1600,"happy");
  } else if(c.dropFromGrab){
    /* set down after struggling: panting, dizzy stars, last sweat drops */
    setExpression(c,"dizzy",900);
    spawnFx(c,"dizzy");
    for(let i=0;i<3;i++) spawnParticle(c,"sweat",
      {dx:rand(-.55,.55),dy:rand(1.9,2.2),vx:rand(-.35,.35),vy:rand(.05,.25),
       dur:rand(.6,.95),s:rand(.85,1.15)});
    showBubble(c,pick(["呼…喘口氣","嚇死我了…","頭好暈…"]),1300,"dizzy");
  } else if(!c.dropFromGrab&&impact>2.2&&c.fightT<=0){
    setExpression(c,"pain",800);
  }
}
/* screen direction -> world direction (iso) */
function screenToWorld(sx,sy){
  return {x:sx/(2*ISO_X)+sy/(2*ISO_Y),
          z:sy/(2*ISO_Y)-sx/(2*ISO_X)};
}
function worldToScreenDir(dx,dz){
  return {x:(dx-dz)*ISO_X, y:(dx+dz)*ISO_Y};
}
/* Jumping and fighting never land on furniture: a forward hop picks the
   best clean floor landing (rotating around an obstacle ahead instead of
   onto it), hopping down from a placed surface picks a floor landing,
   and with no clean floor landing the hop stays in place. Fight hops are
   in place, so they land where they started. */
function jump(c,inPlace){
  if(c.grabbed||c.hop||c.falling||c.thrownBy) return;
  if(c.isMe&&(c.atkT>0||atkChase)) return;
  burstFx(c,"takeoff");
  if(c.isMe&&ONLINE&&Net) Net.sendJump();
  const sup=supportAt(c.pos.x,c.pos.z);
  const onPlaced=onPlacedSurface(c);
  SFX.boing(); if(c.fightT<=0) setExpression(c,"happy",900);
  if(inPlace){ startHop(c,c.pos.x,c.pos.z,sup.h,.7,.55); return; }
  const input=c.isMe?meInputVector():null;
  let dir=null;
  if(input&&Math.hypot(input.x,input.y)>.1){
    const m=Math.hypot(input.x,input.y);
    dir=screenToWorld(input.x/m,input.y/m);
  }else if(Math.hypot(c.kbVel.x,c.kbVel.z)>.6){
    dir={x:c.kbVel.x,z:c.kbVel.z};
  }
  c.path=null; c.target=null; c.state="idle";
  const floorLanding=(baseAng,rots,dMax,dMin,dPref)=>{
    let best=null;
    for(const rot of rots){
      const dx=Math.cos(baseAng+rot), dz=Math.sin(baseAng+rot);
      for(let d=dMax;d>=dMin;d-=.11){
        const tx=clamp(c.pos.x+dx*d,-worldLimit(),worldLimit());
        const tz=clamp(c.pos.z+dz*d,-worldLimit(),worldLimit());
        if(!isFloorSpot(tx,tz)) continue;
        const score=-Math.abs(rot)*1.4-Math.abs(d-dPref);
        if(!best||score>best.score) best={tx,tz,score};
      }
    }
    return best;
  };
  if(dir){
    const m=Math.hypot(dir.x,dir.z); dir={x:dir.x/m,z:dir.z/m};
    const best=floorLanding(Math.atan2(dir.z,dir.x),
      [0,.4,-.4,.8,-.8,1.2,-1.2],onPlaced?1.7:1.15,.55,onPlaced?1.15:.95);
    if(best){ hopOnto(c,best.tx,best.tz,
      supportAt(best.tx,best.tz).h); return; }
    startHop(c,c.pos.x,c.pos.z,sup.h,.7,.55);
    return;
  }
  if(onPlaced){
    /* no direction held: hop down to the floor toward the facing side */
    let fx=c.faceX, fy=c.faceY;
    if(Math.hypot(fx,fy)<.2){ fx=0; fy=1; }
    const m=Math.hypot(fx,fy);
    const d2=screenToWorld(fx/m,fy/m);
    const best=floorLanding(Math.atan2(d2.z,d2.x),
      [0,.6,-.6,1.2,-1.2,Math.PI],1.9,.65,1.1);
    if(best){ hopOnto(c,best.tx,best.tz,
      supportAt(best.tx,best.tz).h); return; }
  }
  startHop(c,c.pos.x,c.pos.z,sup.h,.7,.55);
}
function squash(c){
  c.sx=1.16; c.sy=.82;
  tween(c,{sx:1,sy:1},.45,"elastic.out(1,.45)");
}
function wave(c){
  c.waveT=1.6; setExpression(c,"love",1600); burstFx(c,"wave"); /* 揮手：愛心眼 */
  if(c.isMe&&ONLINE&&Net) Net.sendWave();
}
function fightPair(a,b){
  [a,b].forEach((c,i)=>{ c.fightT=1.5; setExpression(c,"fight",1500); burstFx(c,"fight");
    showBubble(c,pick(["嘿嘿！","看招！","哈哈別鬧啦","接招！"]),1600,"fight");
    floatEmoji(c,pick(["💫","⭐","💢","✨"]));
    c.spin=0;
    tween(c,{spin:Math.PI*2},.8,"back.out(1.4)",()=>{ c.spin=0; });
    setTimeout(()=>jump(c,true),i*160);
  });
  SFX.fight();
}

/* ================= keyboard attacks: Z slap / X kick / C poop / V throw ====
   Every attack auto-targets the nearest other character (no mouse picking,
   no facing requirement); I turn to face them. Melee attacks that start out
   of range first run up to the target along a real floor path — never a
   teleport — and whiff if they still cannot reach. Poop is thrown in an
   arc that homes onto the target's head. V grabs the target by both hands,
   lifts them, swings them one full circle around me and lets go. A global
   lock (chase / animation / cooldown) keeps mashed keys from overlapping. */
const ATK={
  slap:{range:1.08,dur:.52,cool:.74},
  kick:{range:1.18,dur:.62,cool:.88},
  poop:{range:99,dur:.58,cool:.85},
  throw:{range:1.02,dur:2.08,cool:2.35},
};
const projectiles=[]; /* poop in flight: {t,dur,sx,sy,sz,arc,target} */
let atkChase=null;    /* {kind,target,t,repath} running up to a far target */
let victimThrow=null; /* online: a real person is swinging ME (V throw) */
let chasePathing=false;
let pendingAttack=null; /* 攻擊動畫／冷卻／追打中先按的下一招（s130）：
   V 還沒收完就按 Z/X/C/V 不再被吞掉，等我空下來自動接續；
   指定目標（右鍵）沿用那個人，鍵盤則執行當下重新找最近的人 */
/* v1.0.0 預覽 pure:start（tests/attack-keys-chase.test.mjs 抽測；
   v1.3.0 擴充自訂按鍵，tests/action-dock-keys.test.mjs 抽測）
   鍵盤 Z/X/V 無效、C 有效、右鍵指定有效（使用者回報，
   換電腦登同帳號鍵盤有效）：四鍵判定與追打保底。
   attackKindForKey：以 e.code（實體鍵位）對目前綁定表
   判定，CapsLock 大寫、注音輸入法（e.key 是ㄈㄌㄏㄒ
   或 Process、e.code 仍是 KeyZ 等）四鍵一致
   （v1.2.3：焦點在輸入框時四鍵是打字、不走此判定，
   空聊天框也一樣，見下方 keydown isTyping 分支）。
   v1.3.0 可自訂按鍵（繞過擴充功能攔 Z/X/V）：綁定存
   自己瀏覽器（store atkKeys），預設仍 Z/X/C/V；改綁後
   舊鍵不再觸發（e.code 有值就只認綁定表，不回頭認
   字元），只有 e.code 缺失時才用 e.key 字元／注音
   對回「仍綁預設鍵」的那一招。保留鍵（Esc／Enter／
   空白／方向鍵／Tab／Backspace／Delete／F1–F12／
   修飾鍵）不能綁，避免跟偽裝、跳躍、移動、打字打架；
   綁到另一招的鍵＝兩招交換，不會出現兩招同鍵。
   pausedDecision：動畫進度與真實時間差太多時分兩種——
   單一幀間隔就跳超過 2.5 秒＝視窗被隱藏凍結，回來
   收掉不重播（s130）；幀間隔小但累積差超過 2.5 秒＝
   低 FPS 電腦 dt 被上限截斷、遊戲時間比真實時間慢，
   舊版會把追打／出招靜默取消（近距 Z/X/V 追不到就
   沒反應、遠距 C 不用追所以正常），改為把 startedAt
   對齊目前進度、照常推進不取消。 */
const ATK_KINDS=["slap","kick","poop","throw"];
const ATK_DEFAULT_KEYS={slap:"KeyZ",kick:"KeyX",
  poop:"KeyC",throw:"KeyV"};
const ATK_PUNCT_LABELS={Minus:"-",Equal:"=",
  BracketLeft:"[",BracketRight:"]",Semicolon:";",
  Quote:"'",Comma:",",Period:".",Slash:"/",
  Backslash:"\\",Backquote:"`"};
function isBindableAtkCode(code){
  return /^(Key[A-Z]|Digit[0-9]|Numpad[0-9])$/
      .test(String(code||""))
    ||Object.prototype.hasOwnProperty.call(
      ATK_PUNCT_LABELS,code);
}
function atkKeyLabel(code){
  const c=String(code||"");
  if(/^Key[A-Z]$/.test(c)) return c.slice(3);
  if(/^Digit[0-9]$/.test(c)) return c.slice(5);
  if(/^Numpad[0-9]$/.test(c)) return "Num"+c.slice(6);
  return ATK_PUNCT_LABELS[c]||c||"?";
}
/* 存下的綁定正規化：只收可綁且不重複的鍵，缺的招
   補預設鍵（預設被別招占走時依序補沒人用的字母鍵），
   保證四招永遠各有一顆不同的鍵，壞資料不弄壞出招 */
function normalizeAtkKeys(saved){
  const out={},used=new Set();
  const src=(saved&&typeof saved==="object")?saved:{};
  for(const kind of ATK_KINDS){
    const code=src[kind];
    if(isBindableAtkCode(code)&&!used.has(code)){
      out[kind]=code; used.add(code);
    }
  }
  for(const kind of ATK_KINDS){
    if(out[kind]) continue;
    let code=ATK_DEFAULT_KEYS[kind];
    if(used.has(code))
      code="QWERTYUIOPASDFGHJKLZXCVBNM".split("")
        .map(ch=>"Key"+ch).find(c=>!used.has(c));
    out[kind]=code; used.add(code);
  }
  return out;
}
function rebindAtkKey(binds,kind,code){
  if(!ATK_KINDS.includes(kind)
     ||!isBindableAtkCode(code)) return null;
  const next=normalizeAtkKeys(binds);
  const other=ATK_KINDS.find(k=>k!==kind&&next[k]===code);
  if(other) next[other]=next[kind]; /* 撞鍵＝交換 */
  next[kind]=code;
  return next;
}
function attackKindForKey(code,key,binds){
  const table=normalizeAtkKeys(binds||ATK_DEFAULT_KEYS);
  if(code){
    const hit=ATK_KINDS.find(k=>table[k]===code);
    return hit||null;
  }
  const kind={z:"slap",x:"kick",c:"poop",v:"throw",
    "ㄈ":"slap","ㄌ":"kick","ㄏ":"poop","ㄒ":"throw"}
    [String(key||"").toLowerCase()]||null;
  /* 改綁過的招不認舊字元，免得換了鍵舊鍵還能打 */
  return kind&&table[kind]===ATK_DEFAULT_KEYS[kind]
    ?kind:null;
}
function pausedDecision(startedAt,progressSec,now,lastWall){
  if(!startedAt) return "ok";
  if(now-startedAt-(progressSec||0)*1000<=2500) return "ok";
  if(lastWall&&now-lastWall>2500) return "cancel";
  return "resync";
}
/* v1.0.0 預覽 pure:end */
/* v1.3.0 畫面動作按鈕＋可自訂按鍵：朋友一般視窗
   Z/X/V 被擴充功能攔截、無痕正常、帳號查核正常，
   永久解法是滑鼠點按鈕出招（完全繞過鍵盤）＋誰的
   鍵被攔就換一顆。按鈕與鍵盤共用 tryAttack（自動
   鎖最近的人、追打、冷卻、排隊、廣播全同一套），
   不另寫一套出招邏輯。綁定存自己瀏覽器 localStorage
   （store atkKeys），換電腦要重設、不進帳號資料。 */
let atkKeys=normalizeAtkKeys(
  typeof store!=="undefined"?store.get("atkKeys",null):null);
let atkRebindKind=null; /* 鍵盤圖裡正在改按鍵的那招 */
const ATK_LABELS={slap:"巴頭",kick:"踹人",
  poop:"丟大便",throw:"抓起來甩"};
function syncAtkKeyLabels(){
  if(typeof $$!=="function") return;
  $$("[data-atk-keycap]").forEach(el=>{
    el.textContent=atkKeyLabel(atkKeys[el.dataset.atkKeycap]);
  });
  $$("#actionDock [data-atk]").forEach(b=>{
    const kind=b.dataset.atk;
    b.title=ATK_LABELS[kind]+"：打最近的人（按鍵 "
      +atkKeyLabel(atkKeys[kind])+"）";
    b.setAttribute("aria-label",ATK_LABELS[kind]
      +"，打最近的人，按鍵 "+atkKeyLabel(atkKeys[kind]));
  });
  syncAtkRebindUi();
}
function syncAtkRebindUi(){
  if(typeof $$!=="function") return;
  $$("[data-atk-rebind]").forEach(b=>{
    const kind=b.dataset.atkRebind;
    const listening=atkRebindKind===kind;
    b.classList.toggle("listening",listening);
    b.setAttribute("aria-pressed",listening?"true":"false");
    const label=b.querySelector(".atk-rebind-label");
    /* 鍵帽永遠顯示目前綁定（改綁當下就變新鍵），
       正在改的那招靠 .listening 高亮＋提示列引導 */
    if(label) label.textContent=atkKeyLabel(atkKeys[kind]);
    const desc="改「"+ATK_LABELS[kind]+"」的按鍵，目前 "
      +atkKeyLabel(atkKeys[kind]);
    b.title=desc; b.setAttribute("aria-label",desc);
  });
  syncVKeyboard();
}
function setAtkRebindHint(msg){
  const el=$("#atkRebindHint");
  if(el) el.textContent=msg;
}
function saveAtkKeys(){
  if(typeof store!=="undefined") store.set("atkKeys",atkKeys);
  syncAtkKeyLabels();
}
/* v1.4.0 按鍵鍵盤圖（使用者定版）：「按鍵」開一張
   完整鍵盤圖，自己點鍵位設定動作綁定；原本的操作
   說明獨立成「說明」入口。流程：點上方招式→點鍵盤
   圖上的鍵（或直接按實體鍵盤，含數字鍵盤）→立刻
   生效，右下四顆動作按鈕右上角鍵帽、右鍵選單鍵帽、
   說明四招列鍵帽全部走 syncAtkKeyLabels 即時跟著
   變。沒先選招式時點已綁的鍵＝選那招來改；點沒綁
   的鍵先提示選招式。灰色保留鍵不能綁、點了講原因。
   綁定規則（可綁範圍／撞鍵交換／存自己瀏覽器）與
   v1.3.0 完全同一套，只換操作介面。 */
const ATK_VKEY_RESERVED={
  Escape:"Esc 保留給偽裝（Esc 往返），不能綁。",
  Backspace:"⌫ 保留給打字刪字，不能綁。",
  Tab:"Tab 保留給切換焦點，不能綁。",
  CapsLock:"Caps 保留給大小寫切換，不能綁。",
  Enter:"Enter 保留給回到聊天框打字，不能綁。",
  ShiftLeft:"Shift 保留給打字，不能綁。",
  ShiftRight:"Shift 保留給打字，不能綁。",
  ControlLeft:"Ctrl 保留給系統快捷鍵，不能綁。",
  ControlRight:"Ctrl 保留給系統快捷鍵，不能綁。",
  AltLeft:"Alt 保留給系統快捷鍵，不能綁。",
  AltRight:"Alt 保留給系統快捷鍵，不能綁。",
  Space:"空白鍵保留給跳躍，不能綁。",
  ArrowLeft:"方向鍵保留給走動，不能綁。",
  ArrowUp:"方向鍵保留給走動，不能綁。",
  ArrowDown:"方向鍵保留給走動，不能綁。",
  ArrowRight:"方向鍵保留給走動，不能綁。"};
/* 每格 [code, 顯示字, 寬度倍率]；寬度對齊真鍵盤比例 */
const ATK_VKEY_ROWS=[
  [["Escape","Esc",1.2],["Backquote","`",1],
   ["Digit1","1",1],["Digit2","2",1],["Digit3","3",1],
   ["Digit4","4",1],["Digit5","5",1],["Digit6","6",1],
   ["Digit7","7",1],["Digit8","8",1],["Digit9","9",1],
   ["Digit0","0",1],["Minus","-",1],["Equal","=",1],
   ["Backspace","⌫",1.6]],
  [["Tab","Tab",1.5],
   ["KeyQ","Q",1],["KeyW","W",1],["KeyE","E",1],
   ["KeyR","R",1],["KeyT","T",1],["KeyY","Y",1],
   ["KeyU","U",1],["KeyI","I",1],["KeyO","O",1],
   ["KeyP","P",1],["BracketLeft","[",1],
   ["BracketRight","]",1],["Backslash","\\",1.5]],
  [["CapsLock","Caps",1.8],
   ["KeyA","A",1],["KeyS","S",1],["KeyD","D",1],
   ["KeyF","F",1],["KeyG","G",1],["KeyH","H",1],
   ["KeyJ","J",1],["KeyK","K",1],["KeyL","L",1],
   ["Semicolon",";",1],["Quote","'",1],
   ["Enter","Enter",2.2]],
  [["ShiftLeft","Shift",2.4],
   ["KeyZ","Z",1],["KeyX","X",1],["KeyC","C",1],
   ["KeyV","V",1],["KeyB","B",1],["KeyN","N",1],
   ["KeyM","M",1],["Comma",",",1],["Period",".",1],
   ["Slash","/",1],["ShiftRight","Shift",2.4]],
  [["ControlLeft","Ctrl",1.4],["AltLeft","Alt",1.4],
   ["Space","空白（跳躍）",6],
   ["AltRight","Alt",1.4],["ControlRight","Ctrl",1.4],
   ["ArrowLeft","←",1],["ArrowUp","↑",1],
   ["ArrowDown","↓",1],["ArrowRight","→",1]]];
function buildVKeyboard(){
  const box=$("#vKeyboard");
  if(!box||box.childElementCount) return;
  ATK_VKEY_ROWS.forEach(row=>{
    const r=document.createElement("div");
    r.className="vkb-row";
    row.forEach(([code,label,w])=>{
      const b=document.createElement("button");
      b.type="button"; b.className="vkey";
      b.dataset.vkey=code; b.style.flexGrow=w;
      const main=document.createElement("span");
      main.className="vkey-main"; main.textContent=label;
      const act=document.createElement("span");
      act.className="vkey-act"; act.setAttribute("aria-hidden","true");
      b.append(main,act);
      if(ATK_VKEY_RESERVED[code]){
        b.classList.add("reserved");
        b.setAttribute("aria-disabled","true");
        b.title=ATK_VKEY_RESERVED[code];
        b.setAttribute("aria-label",label+"，"
          +ATK_VKEY_RESERVED[code]);
      }
      b.onclick=e=>{
        e.stopPropagation();
        onVKeyClick(code,label);
      };
      r.appendChild(b);
    });
    box.appendChild(r);
  });
  syncVKeyboard();
}
function syncVKeyboard(){
  if(typeof $$!=="function") return;
  $$("#vKeyboard .vkey").forEach(b=>{
    const code=b.dataset.vkey;
    const kind=ATK_KINDS.find(k=>atkKeys[k]===code)||null;
    b.classList.toggle("bound",!!kind);
    b.classList.toggle("editing",
      !!kind&&atkRebindKind===kind);
    const act=b.querySelector(".vkey-act");
    if(act) act.textContent=kind?ATK_LABELS[kind]:"";
    if(!ATK_VKEY_RESERVED[code]){
      const main=b.querySelector(".vkey-main");
      const name=main?main.textContent:atkKeyLabel(code);
      const desc=kind
        ?name+" 目前綁「"+ATK_LABELS[kind]+"」"
        :name+" 尚未綁定";
      b.title=desc; b.setAttribute("aria-label",desc);
    }
  });
}
/* 改綁成功共用路徑：鍵盤圖點鍵與實體鍵盤都走這裡，
   saveAtkKeys→syncAtkKeyLabels 即時同步右下動作按鈕
   鍵帽、右鍵選單鍵帽、說明鍵帽、招式列與鍵盤圖 */
function assignAtkKey(kind,code){
  const next=rebindAtkKey(atkKeys,kind,code);
  if(!next) return false;
  const swapped=ATK_KINDS.find(
    k=>k!==kind&&atkKeys[k]===code);
  atkKeys=next; atkRebindKind=null;
  saveAtkKeys();
  setAtkRebindHint("「"+ATK_LABELS[kind]+"」已換成 "
    +atkKeyLabel(atkKeys[kind])+"，立刻生效"
    +(swapped?"；「"+ATK_LABELS[swapped]+"」換到 "
      +atkKeyLabel(atkKeys[swapped])+"。":"。"));
  SFX.pop();
  return true;
}
function cancelAtkRebind(){
  if(!atkRebindKind) return;
  atkRebindKind=null; syncAtkRebindUi();
}
function onVKeyClick(code,label){
  if(ATK_VKEY_RESERVED[code]){
    setAtkRebindHint(ATK_VKEY_RESERVED[code]
      +(atkRebindKind?"換一顆鍵試試。":""));
    SFX.err(); return;
  }
  if(atkRebindKind){
    assignAtkKey(atkRebindKind,code);
    return;
  }
  const kind=ATK_KINDS.find(k=>atkKeys[k]===code);
  if(kind){
    atkRebindKind=kind; syncAtkRebindUi();
    setAtkRebindHint("正在改「"+ATK_LABELS[kind]
      +"」（目前 "+atkKeyLabel(atkKeys[kind])
      +"）：點鍵盤圖上想換的鍵，或直接按實體鍵盤"
      +"（Esc 取消；點到另一招的鍵會交換）。");
    SFX.pop(); return;
  }
  setAtkRebindHint("先點上方要改的招式，再點 "
    +label+" 就能把那招換到這顆鍵。");
}
buildVKeyboard();
if(typeof $$==="function") $$("#actionDock [data-atk]").forEach(b=>{
  /* 按下不讓場景收到 pointerdown（不拖曳、不走路） */
  b.addEventListener("pointerdown",e=>e.stopPropagation());
  b.onclick=e=>{
    e.preventDefault();
    ac(); tryAttack(b.dataset.atk);
    syncActionDock();
    /* 焦點還給場景：之後空白跳躍／方向鍵／自訂鍵
       直接有效，空白鍵也不會誤按這顆按鈕 */
    try{ sceneEl.focus({preventScroll:true}); }catch(err){}
  };
});
if(typeof $$==="function") $$("[data-atk-rebind]").forEach(b=>{
  b.onclick=e=>{
    e.stopPropagation();
    const kind=b.dataset.atkRebind;
    atkRebindKind=atkRebindKind===kind?null:kind;
    setAtkRebindHint(atkRebindKind
      ?"正在改「"+ATK_LABELS[kind]+"」（目前 "
        +atkKeyLabel(atkKeys[kind])
        +"）：點鍵盤圖上想換的鍵，或直接按實體鍵盤"
        +"（Esc 取消；點到另一招的鍵會交換）。"
      :"先點上方要改的招式，再點鍵盤圖上想換的鍵；"
        +"也可以直接按實體鍵盤。設定存在自己瀏覽器。");
    syncAtkRebindUi();
  };
});
const atkKeysResetBtn=$("#atkKeysReset");
if(atkKeysResetBtn) atkKeysResetBtn.onclick=e=>{
  e.stopPropagation();
  atkKeys={...ATK_DEFAULT_KEYS};
  atkRebindKind=null;
  saveAtkKeys();
  setAtkRebindHint("已還原預設 Z／X／C／V。");
  SFX.pop();
};
onDocument("click",e=>{
  /* 點鍵盤圖面板以外的地方，取消等待按新鍵
     （面板內點鍵位／招式／還原都由各自處理） */
  if(atkRebindKind&&!(e.target.closest
     &&e.target.closest("#keysPanel"))){
    atkRebindKind=null; syncAtkRebindUi();
  }
});
/* 冷卻／出招／追打中按鈕變灰，排隊中的下一招亮框；
   只在狀態改變時動 DOM，不每幀重畫 */
let atkDockState="";
function syncActionDock(){
  const busy=!!(me.atkT>0||atkChase||me.atkCool>0);
  const queued=pendingAttack?pendingAttack.kind:"";
  const state=(busy?"busy":"")+"|"+queued;
  if(state===atkDockState) return;
  atkDockState=state;
  if(typeof $$!=="function") return;
  $$("#actionDock [data-atk]").forEach(b=>{
    b.classList.toggle("cooling",busy);
    b.classList.toggle("queued",b.dataset.atk===queued);
  });
}
syncAtkKeyLabels();
let lastAtkWall=0; /* updateAttacks 上一幀真實時間，判凍結用 */
function settleExpiredThrow(c){
  /* s130 根源修復：真人被 V 丟出後，位置由對方廣播驅動
     （stepWorld 的 remote 分支先於 hop），本機 hop 永遠
     不會跑到 landChar，flyingThrow 以前就永遠不清，
     之後按什麼互動鍵都判定「附近沒人」。改以期限清掉：
     飛行 .9 秒＋落地彈跳 .42 秒過了就視為已落地 */
  if(c&&c.flyingThrow&&c.throwSettleAt&&Date.now()>=c.throwSettleAt){
    c.flyingThrow=false; c.throwSettleAt=0;
    if(c.remote){ c.hop=null; c.spin=0; c.falling=false; }
  }
}
function charBusy(c){
  if(!c) return false;
  settleExpiredThrow(c);
  return !!(c.grabbed||c.thrownBy||c.flyingThrow);
}
function nearestTarget(includeBusy){
  /* s136：同場景的人都能打——大廳打大廳的人（含 NPC）、
     自己房／參觀房打同房的房主與訪客；不同場景（別間房、
     大廳對房內）由 charVisibleInScene 擋掉，打不到 */
  let best=null,bd=Infinity,busyBest=null,busyBd=Infinity;
  for(const c of chars){
    if(c.isMe||c.npcSlime||!charVisibleInScene(c)) continue; /* NPC 不做 Z/X/C/V 攻擊互動 */
    const d=Math.hypot(c.pos.x-me.pos.x,c.pos.z-me.pos.z);
    if(charBusy(c)){ /* 被抓／被甩／飛行中：先記下當備選 */
      if(d<busyBd){ busyBd=d; busyBest=c; }
      continue;
    }
    if(d<bd){ bd=d; best=c; }
  }
  /* 有站穩的人先打站穩的；只剩忙著的人時（例如剛被我
     V 丟出去還在飛）回傳他，呼叫端追過去等他落地，
     不再誤報附近沒人（s130） */
  return best||(includeBusy?busyBest:null);
}
/* ---------- s130／s133：真的沒在看時，舊互動直接丟棄 ----------
   A 切到別的分頁（hidden）／開著 Excel 偽裝時，B 對 A 的
   Z/X/C/V 不播放、不排隊、不提示；回來只看目前位置與
   狀態，不重播早就結束的動作（回來時 clearTransientVisuals
   清瞬時狀態、act 過期自動收掉、凍結送達的舊事件靠下方
   時間窗口丟棄）。
   s133 修根源：s130 誤用通知判定 hallAway()（視窗沒焦點
   ＝離開）又加 90 秒沒操作＝閒置，結果大廳明明看得到、
   只是焦點在別的視窗（攻擊者那窗／旁邊工作視窗／第二
   螢幕），或盯著畫面看超過 90 秒沒碰滑鼠鍵盤，被害者與
   旁觀者就把四個鍵的廣播全丟棄、完全沒反應，只有攻擊者
   本機先播的動畫看得到。看得到畫面就即時播放：失焦但
   可見、長時間沒操作都照常，動作即時播完也不會在回來
   時重播。 */
function hallNotWatching(){
  /* 只認真的看不到大廳：分頁被切走／最小化／鎖屏（hidden）
     或 Excel 偽裝蓋著。浮動小視窗開著看浮動文件本身，
     原分頁切走不算。焦點與閒置時間不參與判定（s133／s134）：
     視窗放旁邊看、盯著畫面久沒操作，都即時播放。 */
  if(appDoc().hidden) return true;
  if(typeof excelOpen==="function"&&excelOpen()) return true;
  return false;
}
/* ---------- s134：互動事件硬化 ----------
   判定成功只產生一個事件物件 {evtId,seq,session,kind,
   targetId,at}，攻擊者本機與被害者／旁觀者都走同一個
   播放入口 playAttackEvent（角色不同、路徑同一條），
   不再本機一套、遠端一套對不上。evtId 全域唯一供去重；
   seq 是每攻擊者（同 session）單調遞增序號，接收端靠
   seq 判斷新舊、不靠兩台電腦的時鐘猜逾時。丟棄條件
   只留 hidden／Excel 偽裝；時間窗口僅作寬鬆後備，
   防凍結數分鐘後才送達的舊事件在回來時重播。 */
let myAttackSeq=0;
const seenAttackEvtIds=new Set();
const lastAttackSeqBySender=new Map();
function makeAttackEvent(kind,target,whiff){
  const seq=++myAttackSeq;
  return {evtId:SESSION_ID+":"+seq+":"
      +Math.random().toString(36).slice(2,8),
    seq,session:SESSION_ID,kind,
    targetId:target?target.id:null,
    at:Date.now(),whiff:!!whiff};
}
function rememberAttackEvtId(id){
  if(!id) return;
  seenAttackEvtIds.add(id);
  if(seenAttackEvtIds.size>240)
    seenAttackEvtIds.delete(seenAttackEvtIds.values().next().value);
}
/* 接收端閘門：回傳 true＝丟棄不播。evtId／seq 先登記
   再判 hidden／過期——hidden 期間丟掉的事件回來後
   重送也不會補播（已登記），新序號照常播放。
   舊版廣播只有 atkId、沒有 seq：照舊以 atkId 去重。 */
function attackEventGate(p){
  if(!p||!ATK[p.kind]) return true;
  const id=p.evtId||p.atkId||null;
  if(id&&seenAttackEvtIds.has(id)) return true;
  rememberAttackEvtId(id);
  const seq=+p.seq;
  if(isFinite(seq)&&seq>0){
    const key=String(p.from||p.fromUid||"")
      +"|"+String(p.session||"legacy");
    if(seq<=(lastAttackSeqBySender.get(key)||0)) return true;
    lastAttackSeqBySender.set(key,seq);
    if(lastAttackSeqBySender.size>64)
      lastAttackSeqBySender.delete(
        lastAttackSeqBySender.keys().next().value);
  }
  return attackEventStale(p);
}
/* 命中時刻複查（不重跑去重／序號，閘門已登記）：
   命中延遲期間切走／偽裝就丟棄不補播；時間窗口
   動畫時長＋10 秒，時鐘差幾秒不會誤殺即時廣播 */
function attackEventStale(p){
  if(!p||!ATK[p.kind]) return true;
  if(hallNotWatching()) return true;
  const at=+p.at;
  if(isFinite(at)&&at>0
    &&Date.now()-at>ATK[p.kind].dur*1000+10000) return true;
  return false;
}
/* 動畫進度（dt 累計）與真實時間差太多＝中途被隱藏凍結過，
   回來時這段早就該結束了，直接收掉不續播 */
function pausedTooLong(startedAt,progressSec){
  return !!startedAt
    &&Date.now()-startedAt-(progressSec||0)*1000>2500;
}
function settleStaleVictimThrow(){
  victimThrow=null; me.grabbed=false; me.thrownBy=null;
  me.flyingThrow=false; me.throwSettleAt=0;
  me.hop=null; me.spin=0; me.placedOn=null;
  me.pos.y=supportAt(me.pos.x,me.pos.z).h;
  if(ONLINE&&Net) Net.sendPos(true); /* 同步目前位置給大家 */
}
function clearTransientVisuals(){
  /* 切走一段時間回來：泡泡／表情／受擊／揮手等瞬時狀態
     都是過去式，清掉只留目前位置與狀態，不重播舊動作 */
  chars.forEach(c=>{
    c.act=null; c.hurtT=0; c.hurtVisualT=0; c.struggleT=0;
    c.atkFace=null; c.atkFaceT=0; c.atkFace2=null; c.atkFace2T=0;
    c.poopT=0; c.waveT=0; c.fightT=0; c.jumpVisualT=0;
    c.gestureT=0;
    if(c.expr&&c.expr!=="normal"){ c.expr="normal"; c.exprT=0; }
    if(c.bubbleEl){ clearTimeout(c.bubbleTimer);
      c.bubbleEl.classList.remove("show"); }
    c.hop=null; /* 凍結中的跳躍／被踹飛行不續播 */
    if(c.remote) c.falling=false;
    settleExpiredThrow(c);
  });
  if(me.falling||me.hop){
    me.falling=false; me.hop=null; me.spin=0;
    me.flyingThrow=false; me.throwSettleAt=0;
    if(!me.grabbed) me.pos.y=supportAt(me.pos.x,me.pos.z).h;
  }
  projectiles.length=0;
}
let hallAwaySince=0;
function noteHallAway(){
  if(floatWin&&!floatWin.closed) return; /* 浮動中原頁切走不算 */
  if(!hallAwaySince) hallAwaySince=Date.now();
}
function noteHallBack(){
  const awayMs=hallAwaySince?Date.now()-hallAwaySince:0;
  hallAwaySince=0;
  if(awayMs>2500) clearTransientVisuals();
}
document.addEventListener("visibilitychange",()=>{
  if(document.hidden) noteHallAway(); else noteHallBack();
});
window.addEventListener("blur",noteHallAway);
window.addEventListener("focus",noteHallBack);
window.addEventListener("pageshow",noteHallBack);
/* turn c toward t (screen-space heading), remember the screen direction
   for attack poses, return the world distance */
function faceToward(c,t,instant){
  const dx=t.pos.x-c.pos.x, dz=t.pos.z-c.pos.z;
  const sd=worldToScreenDir(dx,dz), sx=sd.x, sy=sd.y, m=Math.hypot(sx,sy)||1;
  c.atkDirX=sx/m; c.atkDirY=sy/m;
  if(instant){
    const sector=Math.round(Math.atan2(sy/m,sx/m)/(Math.PI/4));
    let qx=Math.cos(sector*Math.PI/4), qy=Math.sin(sector*Math.PI/4);
    if(Math.abs(qx)<.01)qx=0; if(Math.abs(qy)<.01)qy=0;
    c.faceX=qx; c.faceY=qy; if(Math.abs(qx)>.25)c.face=qx>0?1:-1;
  }else setFacing(c,sx/m,sy/m);
  return Math.hypot(dx,dz);
}
function findLanding(fx,fz,dirX,dirZ,dMax,dMin){
  let best=null;
  for(const rot of [0,.35,-.35,.7,-.7,1.1,-1.1]){
    const cs=Math.cos(rot), sn=Math.sin(rot);
    const ux=dirX*cs-dirZ*sn, uz=dirX*sn+dirZ*cs;
    for(let d=dMax;d>=dMin;d-=.12){
      const x=clamp(fx+ux*d,-worldLimit(),worldLimit()), z=clamp(fz+uz*d,-worldLimit(),worldLimit());
      if(!isFloorSpot(x,z)) continue;
      const score=-Math.abs(rot)*1.6-Math.abs(d-dMax*.85);
      if(!best||score>best.score) best={x,z,score};
    }
  }
  return best||nearestFloorSpot(fx+dirX*dMin,fz+dirZ*dMin);
}
/* v1.0.0 預覽：追打站位保底。舊版只往目標朝我方向
   .8 處走，目標站在沙發／桌子邊或家具環裡時，
   nearestFloorSpot 把站位推到家具外，離目標超過
   近距射程（1.02–1.18），人到了也打不到、最後揮空；
   右鍵指定射程 1.3 較寬、C 遠距不用站位，所以只有
   鍵盤近距看起來無效。改為繞目標一圈找「乾淨地板
   且在射程內」離我最近的站位，找不到才退回舊站位。 */
function chaseGoalFor(t,range){
  const base=Math.atan2(me.pos.z-t.pos.z,me.pos.x-t.pos.x);
  let best=null,bd=Infinity;
  for(const r of [.8,.95,range*.92])
    for(const off of [0,.45,-.45,.9,-.9,1.35,-1.35,
        1.8,-1.8,2.4,-2.4,Math.PI]){
      const x=t.pos.x+Math.cos(base+off)*r;
      const z=t.pos.z+Math.sin(base+off)*r;
      if(Math.hypot(x-t.pos.x,z-t.pos.z)>range*.98) continue;
      if(!isFloorSpot(x,z)) continue;
      const d=Math.hypot(x-me.pos.x,z-me.pos.z);
      if(d<bd){ bd=d; best={x,z}; }
    }
  if(best) return best;
  let dx=me.pos.x-t.pos.x, dz=me.pos.z-t.pos.z;
  const d=Math.hypot(dx,dz)||1; dx/=d; dz/=d;
  return {x:t.pos.x+dx*.8,z:t.pos.z+dz*.8};
}
function chasePath(){
  if(!atkChase) return;
  const t=atkChase.target;
  const range=atkChase.range||ATK[atkChase.kind].range;
  const goal=chaseGoalFor(t,range);
  chasePathing=true;
  walkTo(me,goal.x,goal.z);
  chasePathing=false;
  /* v1.0.0 預覽：A* 無路徑（我站在家具環裡、位置被
     還原到奇怪的地方）時改直線小步接近到射程邊緣，
     tryMove 的碰撞判定照常擋家具、不穿牆；真的走
     不到，追打逾時／無路徑揮空提示照常觸發，
     不靜默吞鍵。 */
  const dist=Math.hypot(t.pos.x-me.pos.x,t.pos.z-me.pos.z);
  if(!me.path&&dist>range){
    const step=Math.min(dist-range*.85,2.2);
    const ux=(t.pos.x-me.pos.x)/(dist||1);
    const uz=(t.pos.z-me.pos.z)/(dist||1);
    me.path=[{x:me.pos.x+ux*step,z:me.pos.z+uz*step}];
    me.target=me.path[0]; me.state="walk";
  }
}
function cancelChase(keepPending){
  /* 追打被取消（改走路／被抓／進房）時，先按好的下一招
     一併取消，不事後突然自己打出去；追打本身失敗
     （目標離開／一直忙著）則保留下一招接續嘗試 */
  if(!keepPending) pendingAttack=null;
  if(!atkChase) return;
  atkChase=null; me.speed=ME_WALK_SPEED; me.path=null; me.target=null; me.state="idle";
}
function cancelAttack(){
  cancelChase(); me.act=null;
  const t=me.atkTarget;
  if(t&&t.thrownBy===me){ t.thrownBy=null; t.grabbed=false;
    /* 真人位置由對方廣播，不在本機跑掉落（會留殘留旗標） */
    if(t.remote){ t.falling=false; t.hop=null; }
    else dropChar(t,false); }
  me.atkKind=null; me.atkTarget=null; me.atkT=0; me.atkPhase=null;
  me.atkEvt=null;
}
/* Keyboard Z/X/C/V auto-targets the nearest person (poop throws from
   afar). The right-click menu passes a forced target instead: I walk
   right up beside that exact person first — poop included — then act. */
function tryAttack(kind,forced){
  /* s136：個人房內也能互動攻擊（自己房與參觀他人房都可），
     只認同場景的人；右鍵指定到不同場景的人直接擋掉 */
  if(forced&&(forced.npcSlime||!charVisibleInScene(forced)))
    return false; /* NPC 不做 Z/X/C/V 攻擊互動 */
  cancelFollow(false); /* attacking ends following */
  if(!inHall()||excelOpen()||$(".overlay.show")) return false;
  if(me.grabbed) return false; /* 被抓著有掙扎泡泡，不另提示 */
  /* 同場景只要還有人（包含剛被 V 丟出去還在飛的）就
     有目標；真的沒人才顯示附近沒人（s130） */
  const target=forced||nearestTarget(true);
  if(!target){ showBubble(me,"附近沒人可以打啦",1300); return false; }
  if(target.isMe) return false;
  if(me.atkT>0||atkChase||me.atkCool>0||me.hop||me.falling){
    /* 我還在出招／追打／冷卻（例如 V 還沒收完）：先記下
       這一招，空下來自動接續，不吞鍵也不誤報沒人。
       v1.0.0 預覽：跳躍／掉落中（閒置回來第一下常
       遇到 hop/falling 還沒清）也排隊接續並冒泡，
       舊版直接 return，按了完全沒反應、要先點地板
       移動才恢復。 */
    pendingAttack={kind,target:forced?target:null,
      forced:!!forced,expires:Date.now()+8000};
    if(me.hop||me.falling)
      showBubble(me,"等我站穩啦",1100);
    return true;
  }
  const dist=faceToward(me,target);
  const range=forced?1.3:ATK[kind].range;
  if(charBusy(target)||dist>range){
    /* 對方被丟遠／還在飛／被抓著：追過去等他落地站穩
       再出手，不因距離或飛行狀態直接放棄 */
    atkChase={kind,target,t:0,repath:.4,range,
      maxT:forced?9:4.5,forced:!!forced,
      startedAt:Date.now(),waitT:0};
    me.speed=ME_CHASE_SPEED;
    showBubble(me,pick(["別跑！","站住！","看招！"]),1100);
    chasePath();
    return true;
  }
  startAttack(kind,target,false);
  return true;
}
function startAttack(kind,target,whiff){
  /* 判定成功產生單一事件物件，本機也走統一播放入口；
     揮空（whiff）是本機事件、不廣播 */
  playAttackEvent(makeAttackEvent(kind,target,whiff),
    {role:"attacker",attacker:me,target});
}
/* s134 統一播放入口：攻擊者／被害者／旁觀者同一條路，
   只差 role。遠端事件先過 attackEventGate（evtId 去重、
   seq 判新舊、hidden／偽裝丟棄），攻擊者本機登記
   自己的 evtId 防回音重播。回傳是否已播放。 */
function playAttackEvent(evt,ctx){
  if(!evt||!ATK[evt.kind]||!ctx) return false;
  const kind=evt.kind, a=ctx.attacker, t=ctx.target;
  if(ctx.role==="attacker"){
    rememberAttackEvtId(evt.evtId);
    const target=t, whiff=!!evt.whiff;
    atkChase=null; me.speed=ME_WALK_SPEED;
    me.path=null; me.target=null; me.state="idle";
    me.kbVel.x=0; me.kbVel.z=0; me.waveT=0; me.fightT=0;
    me.atkKind=kind; me.atkTarget=target; me.atkWhiff=whiff;
    me.atkEvt=evt;
    me.atkDur=ATK[kind].dur; me.atkT=ATK[kind].dur; me.atkElapsed=0;
    me.atkCool=ATK[kind].cool; me.atkHitDone=false; me.atkPhase=null;
    me.atkStartedAt=Date.now();
    /* 史萊姆動作狀態（app-slime slimeDrawChar 讀取）：蓄力—
       出手—收勢連續播放，搆不到的揮空也完整做完 */
    me.act={kind,start:elapsed,dur:whiff?0.45:ATK[kind].dur,
      at:Date.now()};
    faceToward(me,target);
    /* 攻擊者開心得意（Z／X／C／V 都一樣），動作走 me.act */
    setAtkFace(me,"happy",ATK[kind].dur+.6);
    setExpression(me,"smug",Math.round(ATK[kind].dur*1000));
    if(ONLINE&&Net&&!whiff) Net.sendAttackEvent(evt);
    if(whiff){ showBubble(me,"搆不到啦！",1200); SFX.whoosh(); return true; }
    if(kind==="slap"){ SFX.whoosh(); showBubble(me,"巴！",750); }
    else if(kind==="kick"){ SFX.whoosh(); showBubble(me,"踹！",750); }
    else if(kind==="poop"){ showBubble(me,pick(["看我的大便！","接招！"]),1000); }
    else if(kind==="throw"){
      me.atkPhase="lift";
      me.atkAngle0=Math.atan2(target.pos.z-me.pos.z,target.pos.x-me.pos.x);
      me.atkAngle=me.atkAngle0; me.atkSpinDir=1;
      target.thrownBy=me; target.grabbed=true; target.grabSpeed=14;
      target.throwSettleAt=0;
      target.path=null; target.target=null; target.state="idle";
      target.waveT=0; target.fightT=0; target.hop=null; target.falling=false;
      target.knockT=0; target.placedOn=null;
      setExpression(target,"scared",2400);
      showBubble(target,pick(["哇啊啊——放我下來！","不要抓我啦！","救命啊——"]),1900,"surprised");
      SFX.grab();
    }
    return true;
  }
  /* 被害者／旁觀者：閘門先行（人物還沒同步進場景也
     先登記，同一事件不重播），再播攻擊者動作 */
  if(attackEventGate(evt)) return false;
  if(!a||!t) return false;
  faceToward(a,t); setExpression(a,"smug",900);
  setAtkFace(a,"happy",ATK[kind].dur+.6);
  /* 攻擊者骨骼動作在所有畫面連續播放（Z 巴頭手臂
     揮擊／X 踹腿／C 丟擲／V 抓甩），時長與出手端一致 */
  a.act={kind,start:elapsed,dur:ATK[kind].dur,at:Date.now()};
  if(kind==="poop"){ poopRelease(t,a,evt,ctx.role); return true; }
  if(ctx.role==="third"){ /* 旁觀者也看到受害者反應與掙扎 */
    t.hurtKind=kind;
    if(kind==="throw"){ t.struggleT=1.7;
      setAtkFace(t,"surprised",1.7,"dizzy",1.6); }
    else if(kind==="slap")
      setTimeout(()=>playAttackHit(evt,a,t,"third"),220);
    else if(kind==="kick")
      setTimeout(()=>playAttackHit(evt,a,t,"third"),280);
    else t.hurtVisualT=0.85;
    return true;
  }
  /* 被害者：命中延遲與攻擊者動畫命中點對齊（Z 約
     220ms／X 約 280ms）；延遲期間切走／偽裝不補播 */
  if(kind==="slap") setTimeout(()=>{
    if(!attackEventStale(evt)) playAttackHit(evt,a,t,"victim"); },220);
  else if(kind==="kick") setTimeout(()=>{
    if(!attackEventStale(evt)) playAttackHit(evt,a,t,"victim"); },280);
  else if(kind==="throw"&&!victimThrow&&!me.grabbedByRemote)
    startVictimThrow(a);
  return true;
}
/* 命中統一入口：攻擊者時間軸、被害者／旁觀者延遲、
   大便飛行抵達都走這裡，依 role 播對應反應 */
function playAttackHit(evt,attacker,target,role){
  if(!evt||!target) return;
  /* 旁觀者的 Z／X 只播受害者視覺反應（位置由被害者
     廣播）；C 大便三邊都走 poopHit 丟中反應 */
  if(role==="third"&&(evt.kind==="slap"||evt.kind==="kick")){
    if(attackEventStale(evt)) return;
    if(evt.kind==="slap"){ target.hurtVisualT=0.85;
      setAtkFace(target,"dizzy",1.4); squash(target); }
    else{ target.hurtVisualT=0.9;
      setAtkFace(target,"surprised",.55,"dizzy",1.5); }
    return;
  }
  if(evt.kind==="slap") slapHit(target,attacker);
  else if(evt.kind==="kick") kickHit(target,attacker);
  else if(evt.kind==="poop") poopHit(target,attacker,role);
}
/* online V-throw victim side: I am lifted, swung one full circle
   around the attacker and let go; my own position broadcast shows
   the flight to everyone else */
function startVictimThrow(a){
  cancelFollow(false); cancelChase();
  victimThrow={attacker:a,t:0,spinSaid:false,startedAt:Date.now(),
    angle0:Math.atan2(me.pos.z-a.pos.z,me.pos.x-a.pos.x),angle:0};
  victimThrow.angle=victimThrow.angle0;
  me.thrownBy=a; me.grabbed=true; me.grabbedByRemote=null; me.grabSpeed=14;
  me.path=null; me.target=null; me.state="idle";
  me.waveT=0; me.fightT=0; me.hop=null; me.falling=false;
  me.knockT=0; me.placedOn=null;
  setExpression(me,"scared",2400);
  showBubble(me,pick(["哇啊啊——放我下來！","不要抓我啦！","救命啊——"]),1900,"surprised");
  SFX.grab();
}
function knockAway(t,power,dur,from){
  from=from||me;
  let dx=t.pos.x-from.pos.x, dz=t.pos.z-from.pos.z;
  const d=Math.hypot(dx,dz)||1;
  t.knockVel.x=dx/d*power; t.knockVel.z=dz/d*power; t.knockT=dur;
}
function slapHit(t,attacker){
  attacker=attacker||me;
  if(!t||t.grabbed) return;
  if(Math.hypot(t.pos.x-attacker.pos.x,t.pos.z-attacker.pos.z)>1.4){
    /* 出手射程 1.08、命中判定 1.4：目標在出手後跑開
       才會落空，攻擊者畫面明講揮空，不看似打中卻
       沒反應（v1.0.0 預覽） */
    if(attacker===me) showBubble(me,"搆不到啦！",1200);
    return; }
  if(attacker===me) faceToward(me,t); else faceToward(t,attacker);
  const dirX=attacker===me?me.atkDirX:
    ((t.pos.x-attacker.pos.x)-(t.pos.z-attacker.pos.z))*.866;
  SFX.slap();
  for(let i=0;i<4;i++) spawnParticle(t,i%2?"star":"impact",
    {dx:dirX*.5+rand(-.25,.25),dy:rand(1.7,2.1),vx:rand(-.4,.4),
     vy:rand(.2,.55),dur:rand(.45,.8),s:rand(.9,1.35),spin:rand(-3,3)});
  spawnParticle(t,"speed",{dx:dirX*.65,dy:1.85,vx:dirX*1.2,vy:0,
    dur:.3,s:1.15,alpha:.9});
  if(ONLINE&&t.remote){ /* 攻擊者畫面也要看到被巴者暈眩
       壓扁（s130 修：以前這裡提早 return 沒設表情，
       被害者一直開心臉）；位置由對方廣播，不代敲退 */
    t.hurtVisualT=.85; t.hurtKind="slap";
    setAtkFace(t,"dizzy",1.4); squash(t); return; }
  floatEmoji(t,pick(["💫","⭐","💢"]));
  t.hurtT=.78; t.hurtKind="slap"; t.hurtExpr2=null;
  setExpression(t,"dizzy",1400); /* Z 被巴頭：暈眩 */
  setAtkFace(t,"dizzy",1.4);
  showBubble(t,pick(["哎喲！我的頭！","巴我頭幹嘛啦！","好痛！你等著！","頭好暈…"]),1700,"pain");
  squash(t); knockAway(t,1.7,.3,attacker);
}
function kickHit(t,attacker){
  attacker=attacker||me;
  if(!t||t.grabbed) return;
  if(Math.hypot(t.pos.x-attacker.pos.x,t.pos.z-attacker.pos.z)>1.55){
    /* 出手射程 1.18、命中判定 1.55，落空明講（同 slap） */
    if(attacker===me) showBubble(me,"搆不到啦！",1200);
    return; }
  if(attacker===me) faceToward(me,t); else faceToward(t,attacker);
  SFX.kick();
  burstFx(t,"fight");
  for(let i=0;i<6;i++){ const dir=i%2?1:-1;
    spawnParticle(t,"dust",{dx:dir*rand(.1,.45),dy:rand(.03,.2),
      vx:dir*rand(.5,1),vy:rand(.1,.35),dur:rand(.5,.9),s:rand(.9,1.5),alpha:.8,grow:.9}); }
  if(ONLINE&&t.remote){ /* 同上：驚訝飛出、落地暈眩（s130） */
    t.hurtVisualT=.9; t.hurtKind="kick";
    setAtkFace(t,"surprised",.55,"dizzy",1.5); return; }
  floatEmoji(t,pick(["💢","💫","⭐"]));
  t.hurtT=.85; t.hurtKind="kick"; t.hurtExpr2="dizzy";
  setExpression(t,"surprised",850);
  setAtkFace(t,"surprised",.55,"dizzy",1.5); /* 飛出驚訝、落地暈眩 */
  showBubble(t,pick(["哇啊——！","飛出去了啦！","我的屁股！","踹我幹嘛！"]),1700,"surprised");
  let dx=t.pos.x-attacker.pos.x, dz=t.pos.z-attacker.pos.z;
  const d=Math.hypot(dx,dz)||1; dx/=d; dz/=d;
  t.path=null; t.target=null; t.state="idle"; t.placedOn=null;
  const land=findLanding(t.pos.x,t.pos.z,dx,dz,1.55,.7);
  t.kicked=true;
  startHop(t,land.x,land.z,0,.62,.52);
  t.spin=0; tween(t,{spin:Math.PI*2},.52,"power1.out",()=>{ t.spin=0; });
}
function poopRelease(t,from,evt,role){
  from=from||me;
  if(!t) return;
  const dist=Math.hypot(t.pos.x-from.pos.x,t.pos.z-from.pos.z);
  /* 大便帶著事件與角色飛行，抵達時走 playAttackHit
     統一命中入口（三邊反應一致） */
  projectiles.push({t:0,createdAt:Date.now(),
    dur:clamp(.42+dist*.13,.45,1.05),
    sx:from.pos.x+(from.atkDirX||0)*.3,sy:from.pos.y+0.85,sz:from.pos.z,
    arc:1.05+dist*.16,target:t,rot:rand(0,6),
    evt:evt||null,attacker:from,
    role:role||(from===me?"attacker":t===me?"victim":"third")});
  SFX.poopThrow();
}
function poopHit(t,attacker,role){
  if(!t) return;
  SFX.splat();
  for(let i=0;i<8;i++) spawnParticle(t,"splat",
    {dx:rand(-.45,.45),dy:rand(1.7,2.15),vx:rand(-.55,.55),vy:rand(-.1,.35),
     dur:rand(.45,.8),s:rand(.7,1.2)});
  for(let i=0;i<3;i++) spawnParticle(t,"stink",
    {dx:rand(-.4,.4),dy:2.15,vx:rand(-.1,.1),vy:rand(.4,.6),
     dur:rand(.9,1.3),s:rand(.9,1.2)});
  if(ONLINE&&t.remote){ t.poopT=3.6; t.hurtVisualT=.8;
    t.hurtKind="poop"; setAtkFace(t,"angry",1.9);
    setExpression(me,"smug",1800); /* 丟中得意 */
    return; }
  t.poopT=3.6; t.hurtT=.7; t.hurtKind="poop"; t.hurtExpr2=null;
  setExpression(t,"angry",1900);
  setAtkFace(t,"angry",1.9); /* C 被丟中：生氣 */
  showBubble(t,pick(["噁——！大便啦！","臭死了！！","你死定了！","我的頭——！"]),1900,"angry");
  floatEmoji(t,"🤢");
  if(t!==me) setExpression(me,"smug",1800); /* 丟中得意 */
  squash(t);
  if(!t.grabbed&&!t.hop) knockAway(t,.9,.25);
}
function throwRelease(t){
  const a=me.atkAngle, dir=me.atkSpinDir;
  /* tangential direction of travel at the moment of release */
  let dx=-Math.sin(a)*dir, dz=Math.cos(a)*dir;
  const land=findLanding(t.pos.x,t.pos.z,dx,dz,3.3,1.7);
  t.thrownBy=null; t.grabbed=false; t.flyingThrow=true; t.throwBounced=false;
  t.throwSettleAt=Date.now()+1600; /* 飛行＋彈跳的落地期限（s130） */
  t.path=null; t.target=null; t.state="idle";
  /* 真人位置由他自己廣播，本機不另跑 hop（跑了也不會被
     stepWorld 處理、還會留下永遠不清的飛行狀態）；
     NPC／本機角色照常 hop 落地 */
  if(!t.remote) startHop(t,land.x,land.z,0,1.6,.9);
  t.spin=0; tween(t,{spin:Math.PI*3},.9,"power1.in",()=>{ t.spin=0; });
  SFX.throwRelease();
  showBubble(t,"哇啊啊啊——！",1600,"scared");
  showBubble(me,"飛吧！",900);
  setExpression(me,"smug",1800); /* 丟出去得意 */
  setAtkFace(me,"happy",1.2);
  setAtkFace(t,"dizzy",2.4); /* V 甩出：暈眩（落地再刷新） */
  for(let i=0;i<5;i++) spawnParticle(t,"speed",
    {dx:rand(-.7,.7),dy:rand(.6,1.8),vx:rand(-.6,.6),vy:0,
     dur:rand(.25,.45),s:rand(.9,1.3),alpha:.85});
}
function projectilePos(pr,p){
  const t=pr.target;
  const tx=t.pos.x, tz=t.pos.z, ty=t.pos.y+1.05; /* 生物頭頂（減半後） */
  return {x:pr.sx+(tx-pr.sx)*p, z:pr.sz+(tz-pr.sz)*p,
          y:pr.sy+(ty-pr.sy)*p+Math.sin(p*Math.PI)*pr.arc};
}
function updateAttacks(dt){
  if(me.atkCool>0) me.atkCool=Math.max(0,me.atkCool-dt);
  syncActionDock(); /* v1.3.0 動作按鈕冷卻變灰同步 */
  /* s130 過期收尾：飛行期限到了清狀態；出招／被甩／追打
     中途被隱藏凍結太久的，回來直接收掉不續播舊動作。
     v1.0.0 預覽：低 FPS 電腦 dt 被上限截斷、遊戲時間
     累積落後真實時間也會觸發舊判定，把追打／出招
     靜默取消（近距 Z/X/V 追不到就沒反應、C 遠距
     正常）；pausedDecision 分辨單幀凍結跳躍（收掉）
     與低 FPS 累積落後（startedAt 對齊進度、照常
     推進）。凍結收掉追打時保留先按好的下一招，
     回來立刻接續，不用再按一次。 */
  const atkNow=Date.now(), atkLastWall=lastAtkWall;
  lastAtkWall=atkNow;
  chars.forEach(c=>{
    settleExpiredThrow(c);
    if(c.act&&c.act.at
      &&Date.now()-c.act.at>c.act.dur*1000+600) c.act=null;
  });
  if(victimThrow){
    const d=pausedDecision(victimThrow.startedAt,
      victimThrow.t,atkNow,atkLastWall);
    if(d==="cancel") settleStaleVictimThrow();
    else if(d==="resync")
      victimThrow.startedAt=atkNow-victimThrow.t*1000;
  }
  if(me.atkKind){
    const d=pausedDecision(me.atkStartedAt,me.atkElapsed,
      atkNow,atkLastWall);
    if(d==="cancel"){ const keepPending=pendingAttack;
      cancelAttack(); pendingAttack=keepPending;
      me.atkCool=0; }
    else if(d==="resync")
      me.atkStartedAt=atkNow-me.atkElapsed*1000;
  }
  if(atkChase){
    const d=pausedDecision(atkChase.startedAt,atkChase.t,
      atkNow,atkLastWall);
    if(d==="cancel") cancelChase(true);
    else if(d==="resync")
      atkChase.startedAt=atkNow-atkChase.t*1000;
  }
  /* online: someone is swinging me — lift, one full circle, release */
  if(victimThrow){
    const vt=victimThrow, a=vt.attacker;
    vt.t+=dt;
    const LIFT=.38, SPIN=1.22, e=vt.t;
    if(!a||chars.indexOf(a)<0){
      victimThrow=null; me.grabbed=false; me.thrownBy=null; dropChar(me,false);
    }else if(e<LIFT){
      const q=e/LIFT, ease=1-Math.pow(1-q,3);
      const gx=a.pos.x+Math.cos(vt.angle0)*.95;
      const gz=a.pos.z+Math.sin(vt.angle0)*.95;
      me.pos.x+=(gx-me.pos.x)*Math.min(1,dt*10);
      me.pos.z+=(gz-me.pos.z)*Math.min(1,dt*10);
      me.pos.y=a.pos.y+0.62*ease;
      faceToward(me,a,true);
    }else if(e<LIFT+SPIN){
      if(!vt.spinSaid){ vt.spinSaid=true; SFX.spinWhoosh();
        showBubble(me,"轉太快了啦——！",1300,"surprised"); }
      const sp=(e-LIFT)/SPIN;
      vt.angle=vt.angle0+Math.PI*2*Math.pow(sp,1.3);
      const r=.95+.3*sp;
      me.pos.x=clamp(a.pos.x+Math.cos(vt.angle)*r,-worldLimit(.3),worldLimit(.3));
      me.pos.z=clamp(a.pos.z+Math.sin(vt.angle)*r,-worldLimit(.3),worldLimit(.3));
      me.pos.y=a.pos.y+0.62+Math.sin(sp*Math.PI)*.12;
      me.grabSpeed=16+sp*16;
      const dx=me.pos.x-a.pos.x, dz=me.pos.z-a.pos.z;
      const sd=worldToScreenDir(dx,dz), sx=sd.x, sy=sd.y, m=Math.hypot(sx,sy)||1;
      me.thrownDirX=-sx/m; setFacing(me,sx/m,sy/m);
    }else{
      victimThrow=null; me.thrownBy=null; me.grabbed=false;
      me.flyingThrow=true; me.throwBounced=false;
      me.throwSettleAt=Date.now()+1600;
      const land=findLanding(me.pos.x,me.pos.z,
        -Math.sin(vt.angle),Math.cos(vt.angle),3.3,1.7);
      me.path=null; me.target=null; me.state="idle";
      startHop(me,land.x,land.z,0,1.6,.9);
      me.spin=0; tween(me,{spin:Math.PI*3},.9,"power1.in",()=>{ me.spin=0; });
      setAtkFace(me,"dizzy",2.4); /* 被甩出：暈眩 */
      SFX.throwRelease();
      showBubble(me,"哇啊啊啊——！",1600,"surprised");
    }
  }
  /* running up to a far melee target（s130：對方還在飛／
     被抓著時追過去等他站穩，不直接取消；鍵盤追打的
     目標離開就換最近的人，右鍵指定的不亂換） */
  if(atkChase){
    const kind=atkChase.kind;
    let target=atkChase.target;
    if(me.grabbed||meInputVector()){ cancelChase(); }
    else if(!target||chars.indexOf(target)<0
      ||!charVisibleInScene(target)||target.isMe){
      if(atkChase.forced){ cancelChase(true);
        showBubble(me,"他離開啦",1300); }
      else{
        const nt=nearestTarget(true);
        if(!nt){ cancelChase();
          showBubble(me,"附近沒人可以打啦",1300); }
        else{ atkChase.target=nt; atkChase.t=0;
          atkChase.waitT=0; atkChase.repath=0;
          atkChase.startedAt=Date.now(); chasePath(); }
      }
    }else{
      atkChase.t+=dt; atkChase.repath-=dt;
      const dist=faceToward(me,target);
      const range=atkChase.range||ATK[kind].range;
      if(charBusy(target)){
        atkChase.waitT=(atkChase.waitT||0)+dt;
        if(atkChase.waitT>4){
          /* 一直被抓著不放：鍵盤的換打站穩的人，
             沒得換／右鍵指定的才放棄 */
          const nt=atkChase.forced?null:nearestTarget();
          if(nt&&nt!==target){ atkChase.target=nt;
            atkChase.t=0; atkChase.waitT=0; atkChase.repath=0;
            atkChase.startedAt=Date.now(); chasePath(); }
          else{ cancelChase(true);
            showBubble(me,"他現在忙著啦",1300); }
        }else if(atkChase.repath<=0){
          atkChase.repath=.4; chasePath(); }
      }
      else if(dist<=range){ startAttack(kind,target,false); }
      else if(atkChase.t>(atkChase.maxT||4.5)+(atkChase.waitT||0)
        ||(!me.path&&atkChase.t>.7+(atkChase.waitT||0))){
        startAttack(kind,target,true); /* still cannot reach: clear whiff */
      }
      else if(atkChase.repath<=0){ atkChase.repath=.4; chasePath(); }
    }
  }
  /* attack animation timeline + hit moments */
  if(me.atkT>0&&me.atkKind){
    me.atkElapsed+=dt; me.atkT-=dt;
    const kind=me.atkKind, t=me.atkTarget;
    const p=clamp(me.atkElapsed/me.atkDur,0,1);
    if(t&&kind!=="throw") faceToward(me,t);
    if(kind==="slap"&&!me.atkHitDone&&p>=.42){ me.atkHitDone=true;
      playAttackHit(me.atkEvt,me,t,"attacker"); }
    else if(kind==="kick"&&!me.atkHitDone&&p>=.45){ me.atkHitDone=true;
      playAttackHit(me.atkEvt,me,t,"attacker"); }
    else if(kind==="poop"&&!me.atkHitDone&&p>=.4){ me.atkHitDone=true;
      poopRelease(t,me,me.atkEvt,"attacker"); }
    else if(kind==="throw"&&t&&!me.atkWhiff){
      const e=me.atkElapsed, LIFT=.38, SPIN=1.22;
      if(e<LIFT){ /* lift off the ground, hands locked together */
        const q=e/LIFT, ease=1-Math.pow(1-q,3);
        const gx=me.pos.x+Math.cos(me.atkAngle0)*.95;
        const gz=me.pos.z+Math.sin(me.atkAngle0)*.95;
        t.pos.x+=(gx-t.pos.x)*Math.min(1,dt*10);
        t.pos.z+=(gz-t.pos.z)*Math.min(1,dt*10);
        t.pos.y=me.pos.y+0.62*ease;
        faceToward(me,t,true);
      }else if(e<LIFT+SPIN){ /* one full circle, accelerating */
        if(me.atkPhase!=="spin"){ me.atkPhase="spin"; SFX.spinWhoosh();
          showBubble(t,"轉太快了啦——！",1300,"surprised"); }
        const sp=(e-LIFT)/SPIN;
        me.atkAngle=me.atkAngle0+me.atkSpinDir*Math.PI*2*Math.pow(sp,1.3);
        const r=.95+.3*sp;
        t.pos.x=clamp(me.pos.x+Math.cos(me.atkAngle)*r,-worldLimit(.3),worldLimit(.3));
        t.pos.z=clamp(me.pos.z+Math.sin(me.atkAngle)*r,-worldLimit(.3),worldLimit(.3));
        t.pos.y=me.pos.y+0.62+Math.sin(sp*Math.PI)*.12;
        t.grabSpeed=16+sp*16;
        faceToward(me,t,true);
        /* target faces outward, body stretched by centrifugal force */
        const dx=t.pos.x-me.pos.x, dz=t.pos.z-me.pos.z;
        const sd=worldToScreenDir(dx,dz), sx=sd.x, sy=sd.y, m=Math.hypot(sx,sy)||1;
        t.thrownDirX=-sx/m;
        setFacing(t,sx/m,sy/m);
        if(Math.random()<.75) spawnParticle(t,"speed",
          {dx:rand(-.75,.75),dy:rand(.5,1.9),vx:rand(-1.1,1.1),vy:0,
           dur:rand(.22,.4),s:rand(.9,1.35),alpha:.85});
      }else if(!me.atkHitDone){ /* full circle done: let go */
        me.atkHitDone=true; me.atkPhase="recover";
        throwRelease(t);
      }
    }
    if(me.atkT<=0){
      if(me.atkKind==="throw"&&me.atkTarget&&me.atkTarget.thrownBy===me)
        throwRelease(me.atkTarget); /* safety: never leave them held */
      me.atkKind=null; me.atkTarget=null; me.atkPhase=null; me.atkT=0;
      me.atkEvt=null;
    }
  }
  /* poop projectiles home onto the target's head；
     中途被隱藏凍結的大便回來不補丟（s130） */
  for(let i=projectiles.length-1;i>=0;i--){
    const pr=projectiles[i];
    if(pr.createdAt&&Date.now()-pr.createdAt-pr.t*1000>600){
      projectiles.splice(i,1); continue;
    }
    pr.t+=dt;
    if(pr.t>=pr.dur){ projectiles.splice(i,1);
      playAttackHit(pr.evt||{kind:"poop"},pr.attacker||me,
        pr.target,pr.role); }
  }
  /* 先按好的下一招：我空下來就接續（V→Z/X/C/V 都通） */
  if(pendingAttack){
    if(Date.now()>pendingAttack.expires){
      /* v1.0.0 預覽：排隊太久過期要講，不靜默吞鍵 */
      pendingAttack=null;
      showBubble(me,"剛剛那招沒打出去，再按一次",1500);
    }else if(me.grabbed||meInputVector()
      ||!inHall()||excelOpen()||$(".overlay.show")){
      pendingAttack=null;
    }else if(me.atkT<=0&&!atkChase&&me.atkCool<=0
      &&!me.hop&&!me.falling){
      const p=pendingAttack; pendingAttack=null;
      if(p.forced&&(!p.target||chars.indexOf(p.target)<0
        ||!charVisibleInScene(p.target))){
        /* 右鍵指定的人已離開：不亂打別人 */
      }else tryAttack(p.kind,p.forced?p.target:null);
    }
  }
}
let lastT=performance.now(), elapsed=0, lastRender=0;
/* 主迴圈排程：永遠用大廳所在視窗的 rAF。浮動時原分頁切走
   後它的 rAF 會停，改由浮動視窗驅動場景才不會凍住；搬移
   時 restartLoop 換一代，避免舊視窗未觸發的排程讓迴圈斷掉
   或重複跑兩條。時間一律 performance.now（跨視窗 rAF 時間
   戳原點不同，直接用會讓 dt 判斷錯亂）。 */
let loopGen=0, loopScheduled=false, scenePausedSince=0;
function scheduleLoop(){
  if(loopScheduled) return;
  loopScheduled=true;
  const gen=loopGen;
  appWin().requestAnimationFrame(()=>{
    if(gen!==loopGen) return;
    loopScheduled=false;
    loop();
  });
}
function restartLoop(){
  loopGen++; loopScheduled=false;
  lastT=performance.now(); lastRender=0;
  scheduleLoop();
}
function loop(){
  scheduleLoop();
  const now=performance.now();
  // Boss key / hidden tab: scene animation fully stops (no step, no draw).
  // 浮動時看浮動文件是否可見，原分頁被切走不算隱藏。
  if(excelOpen()||appDoc().hidden){
    if(!scenePausedSince) scenePausedSince=now;
    lastT=now; return; }
  if(scenePausedSince){
    const pausedMs=now-scenePausedSince; scenePausedSince=0;
    /* 偽裝／隱藏一段時間回來：瞬時狀態全清，不重播舊動作 */
    if(pausedMs>2500) clearTransientVisuals();
  }
  const frameMs=isSmallScreen()?33:16;     // ~30fps on phones, 60fps desktop
  if(now-lastRender<frameMs) return;
  /* rAF 被隱藏凍結一段時間才恢復：瞬時狀態清掉不重播 */
  if(lastT&&now-lastT>2500) clearTransientVisuals();
  lastRender=now;
  const dt=Math.min(.08,(now-lastT)/1000); lastT=now; elapsed+=dt;
  if(!reducedMotion) ambientT+=dt;
  /* substep at ~60Hz so the faster movement still collides with and
     slides around furniture instead of tunnelling on a slow frame */
  try{
    const steps=Math.max(1,Math.ceil(dt/(1/60)));
    for(let i=0;i<steps;i++) stepWorld(dt/steps);
  }catch(e){ /* keep rendering */ }
  computeView();
  /* 繪製出錯也照常更新名牌：名牌位置跟場景座標（ox/oy/S）
     同步，平移縮放時必須跟著場景走，不能被繪製錯誤凍住 */
  try{ drawScene(); }catch(e){ /* keep labels following */ }
  updateLabels();
}
/* Move toward (nx,nz) under the floor-first gate (canMoveTo): blocked
   moves slide along the obstacle edge instead of climbing it; stepping
   off a placed surface's edge starts a fall to the floor. */
function tryMove(c,nx,nz,dt){
  const attempt=(x,z)=>{
    if(!canMoveTo(c,x,z)) return false;
    c.pos.x=x; c.pos.z=z;
    const sup=supportAt(x,z);
    if(sup.h<c.pos.y-STEP_UP){ c.falling=true; c.vy=0; c.dropTargetY=null; }
    else{
      c.pos.y+=(sup.h-c.pos.y)*Math.min(1,dt*16);
      if(Math.abs(sup.h-c.pos.y)<.012) c.pos.y=sup.h;
      if(isGroundSup(sup)&&Math.abs(c.pos.y-sup.h)<.02)
        c.placedOn=null;
    }
    return true;
  };
  if(attempt(nx,nz)) return true;
  if(Math.abs(nx-c.pos.x)>.0001&&attempt(nx,c.pos.z)) return true;
  if(Math.abs(nz-c.pos.z)>.0001&&attempt(c.pos.x,nz)) return true;
  return false;
}
function stepWorld(dt){
  updateAttacks(dt);
  updateFollow(dt);
  chars.forEach(c=>{
    let moving=false;
    const prevX=c.pos.x, prevZ=c.pos.z;
    const input=c.isMe?meInputVector():null;
    if(c.grabbed){
      if(c.isMe&&c.grabbedByRemote&&c.grabPos){
        /* a real person is carrying me: follow their hand */
        const k=Math.min(1,dt*14);
        c.pos.x+=(c.grabPos.x-c.pos.x)*k;
        c.pos.z+=(c.grabPos.z-c.pos.z)*k;
        c.pos.y+=(c.grabPos.y-c.pos.y)*k;
        moving=true;
      }
      /* otherwise position is driven by the pointer / throw timeline */
    }else if(c.remote&&c.netPos){
      /* v1.0.0 預覽懸空保險絲：閒置客戶端心跳一直送
         懸空 y、或凍結不再送心跳時，netPos.y 持續
         高於 support 就降回落點高度（判定在 app-net
         hoverFuseY，跳躍／丟飛／擊飛／被抓不誤降） */
      if(!c.npcSlime&&typeof hoverFuseY==="function")
        c.netPos.y=hoverFuseY(c,c.netPos.x,c.netPos.y,
          c.netPos.z,supportAt(c.netPos.x,c.netPos.z).h,
          remoteHoverBusy(c,Date.now())||!!c.netMoving,
          Date.now());
      /* real person: ease toward their broadcast position/facing */
      const k=Math.min(1,dt*12);
      const dx=c.netPos.x-c.pos.x, dz=c.netPos.z-c.pos.z;
      c.pos.x+=dx*k; c.pos.z+=dz*k;
      c.pos.y+=(c.netPos.y-c.pos.y)*Math.min(1,dt*10);
      if(Math.abs(dx)<.004) c.pos.x=c.netPos.x;
      if(Math.abs(dz)<.004) c.pos.z=c.netPos.z;
      moving=!!c.netMoving||Math.hypot(dx,dz)>.06;
      if(!moving&&c.netFace){ c.faceX=c.netFace.x; c.faceY=c.netFace.y;
        if(Math.abs(c.faceX)>.25) c.face=c.faceX>0?1:-1; }
    }else if(c.hop){
      const h=c.hop; h.t+=dt/h.dur;
      const t=clamp(h.t,0,1);
      c.pos.x=h.fx+(h.tx-h.fx)*t;
      c.pos.z=h.fz+(h.tz-h.fz)*t;
      c.pos.y=h.fy+(h.ty-h.fy)*t+Math.sin(t*Math.PI)*h.arc;
      moving=true;
      if(t>=1){
        c.pos.x=h.tx; c.pos.z=h.tz; c.pos.y=h.ty; c.hop=null;
        landChar(c,Math.abs(h.ty-h.fy)+h.arc*.35);
        if(c.target&&Math.hypot(c.target.x-c.pos.x,c.target.z-c.pos.z)<.1) c.target=null;
      }
    }else if(c.falling){
      const prevY=c.pos.y;
      c.vy-=16*dt; c.pos.y+=c.vy*dt;
      let vx=0, vz=0;
      if(input){
        const w=screenToWorld(input.x,input.y);
        vx=w.x*ME_KEY_SPEED; vz=w.z*ME_KEY_SPEED;
        c.kbVel.x=vx; c.kbVel.z=vz;
      }else if(c.path&&c.path.length){
        const wp=c.path[0];
        const dx=wp.x-c.pos.x, dz=wp.z-c.pos.z, d=Math.hypot(dx,dz);
        if(d>.05){ vx=dx/d*c.speed; vz=dz/d*c.speed; }
      }
      if(vx||vz){
        /* Steering a fall (arrow keys / path) may not drift onto another
           piece of furniture: only the floor, or back onto the surface
           the user placed them on while still level with it. A grab-drop
           is exempt — landing on the surface below is the placement. */
        const tryFallMove=(nx,nz)=>{
          const sup=supportAt(nx,nz);
          if(!c.dropFromGrab&&!isGroundSup(sup)
             &&!(sup===c.placedOn&&c.pos.y>=sup.h-.02)) return false;
          if(collidesSide(nx,nz,c.pos.y)) return false;
          c.pos.x=nx; c.pos.z=nz; moving=true; return true;
        };
        const nx=c.pos.x+vx*dt, nz=c.pos.z+vz*dt;
        if(!tryFallMove(nx,nz)&&!tryFallMove(nx,c.pos.z)) tryFallMove(c.pos.x,nz);
      }
      const sup=supportAt(c.pos.x,c.pos.z);
      const landY=(prevY>=sup.h-.001||sup.h===c.dropTargetY)
        ?sup.h:terrainSurface(c.pos.x,c.pos.z).h;
      if(c.pos.y<=landY){
        c.pos.y=landY;
        const impact=-c.vy;
        c.falling=false; c.vy=0; c.dropTargetY=null;
        landChar(c,impact);
        c.dropFromGrab=false;
      }
    }else if(c.knockT>0&&!c.grabbed){
      /* knocked back by a slap / poop hit: slide, decay, then stop for good */
      c.knockT-=dt;
      moving=tryMove(c,c.pos.x+c.knockVel.x*dt,c.pos.z+c.knockVel.z*dt,dt);
      const decay=Math.exp(-dt*5.5);
      c.knockVel.x*=decay; c.knockVel.z*=decay;
      if(!moving) c.knockT=0;
    }else if(c.isMe&&c.atkT>0){
      /* rooted while an attack animation plays out */
    }else if(c.isMe&&(input||Math.hypot(c.kbVel.x,c.kbVel.z)>.05)){
      /* keyboard / joystick: continuous velocity, smooth start & stop,
         independent of the OS key-repeat rate */
      if(input){ c.path=null; c.target=null; }
      const w=input?screenToWorld(input.x,input.y):{x:0,z:0};
      const desX=w.x*ME_KEY_SPEED, desZ=w.z*ME_KEY_SPEED;
      const k=Math.min(1,dt*11);
      c.kbVel.x+=(desX-c.kbVel.x)*k;
      c.kbVel.z+=(desZ-c.kbVel.z)*k;
      if(Math.hypot(c.kbVel.x,c.kbVel.z)>.04){
        moving=tryMove(c,c.pos.x+c.kbVel.x*dt,c.pos.z+c.kbVel.z*dt,dt);
        if(!moving){ c.kbVel.x*=.55; c.kbVel.z*=.55; }
      }
    }else if(c.path&&c.path.length){
      const wp=c.path[0];
      const dx=wp.x-c.pos.x, dz=wp.z-c.pos.z, d=Math.hypot(dx,dz);
      if(d<.12){
        c.path.shift(); c.blockT=0;
        if(!c.path.length){
          c.path=null; c.target=null; c.state="idle";
        }
      }else{
        const step=Math.min(c.speed*dt,d);
        moving=tryMove(c,c.pos.x+dx/d*step,c.pos.z+dz/d*step,dt);
        if(moving) c.blockT=0;
        else{
          c.blockT+=dt;
          if(c.blockT>.35){ c.blockT=0; c.path.shift();
            if(!c.path.length){ c.path=null; c.target=null; c.state="idle"; } }
        }
        /* progress watchdog: if another character or a corner keeps us
           from reaching the waypoint, replan instead of pushing forever */
        if(c._wp!==wp){ c._wp=wp; c.wpBest=d; c.wpT=0; }
        else if(d<c.wpBest-.05){ c.wpBest=d; c.wpT=0; }
        else{
          c.wpT=(c.wpT||0)+dt;
          if(c.wpT>1.4){
            c.wpT=0; c._wp=null;
            if(c.target){ followPathing=true;
              /* v1.0.0 預覽：追打中路徑卡住重規劃時要帶
                 chasePathing，舊版 walkTo 會把 atkChase
                 靜默取消，人走到目標旁邊卻不出手 */
              const wasChase=chasePathing;
              if(c.isMe&&atkChase) chasePathing=true;
              walkTo(c,c.target.x,c.target.z);
              chasePathing=wasChase; followPathing=false; }
          }
        }
      }
    }else{
      const sup=supportAt(c.pos.x,c.pos.z);
      if(c.pos.y>sup.h+.03){ c.falling=true; c.vy=0; c.dropTargetY=null; }
      else if(!isGroundSup(sup)&&c.placedOn!==sup){
        /* never snap up onto furniture: settle beside it */
        const p=nearestFloorSpot(c.pos.x,c.pos.z);
        c.pos.x=p.x; c.pos.z=p.z;
        c.pos.y=supportAt(p.x,p.z).h; c.placedOn=null;
      }
      else if(c.pos.y<sup.h) c.pos.y=sup.h;
      if(isGroundSup(supportAt(c.pos.x,c.pos.z))) c.placedOn=null;
    }
    /* facing swaps instantly to the new frame (see setFacing), kept when
       idle. Holding a direction key / joystick turns the character that
       way at once, even if furniture blocks the step or velocity is still
       reversing; click-to-walk and simulated characters face their actual
       movement direction. */
    const mdx=c.pos.x-prevX, mdz=c.pos.z-prevZ;
    const msd=worldToScreenDir(mdx,mdz), msx=msd.x, msy=msd.y, mlen=Math.hypot(msx,msy);
    if(c.isMe&&c.atkT>0){ /* heading locked onto the attack target */ }
    else if(c.isMe&&input) setFacing(c,input.x,input.y);
    else if(mlen>.0008) setFacing(c,msx/mlen,msy/mlen);
    if(c.turnT>0) c.turnT=Math.max(0,c.turnT-dt);
    c.surface=supportAt(c.pos.x,c.pos.z);
    c.moving=moving;
    if(!moving) c.groundSpeed=0;
    /* stride frequency follows the actual ground speed, so the faster
       walk / chase steps quicker instead of sliding: my 1.3x speeds step
       ~1.3x as fast (capped so the chase legs stay readable), everyone
       else keeps the original cadence. Phase accumulates, so speeding
       up or stopping never snaps the legs to a new pose. */
    if(moving){
      const groundSpeed=dt>0?Math.hypot(mdx,mdz)/dt:0;
      c.groundSpeed=groundSpeed; /* 奔跑姿勢判斷（app-pixel） */
      const cadence=c.isMe?clamp(11*groundSpeed/WALK_SPEED,8,20):11;
      c.walkPhase=(c.walkPhase||0)+dt*cadence;
    }
    const t=moving?(c.walkPhase||0):elapsed*2.2+c.phase;
    c.legSwing=moving?Math.sin(t):0;
    c.armSwing=moving?Math.sin(t):Math.sin(t)*.25;
    if(c.grabbed) c.grabSpeed=(c.grabSpeed||0)*Math.exp(-dt*2.6);
    const strug=c.grabbed?clamp(.62+(c.grabSpeed||0)*.045,.62,1.85):1;
    c.bob=c.grabbed?Math.sin(elapsed*(11+strug*4)+c.phase)*.035*strug
      :((!c.hop&&!c.falling)
      ? (moving?Math.abs(Math.sin(t))*.07:(reducedMotion?0:Math.sin(t)*.018)) : 0);
    c.tilt=c.grabbed?Math.sin(elapsed*(9+strug*4)+c.phase)*.08*strug
       :(moving?c.faceX*.015:(reducedMotion?0:Math.sin(elapsed*1.6+c.phase)*.02));
    if(c.thrownBy){ /* stretched outward by centrifugal force */
      const dx=c.pos.x-c.thrownBy.pos.x, dz=c.pos.z-c.thrownBy.pos.z;
      c.tilt=clamp(worldToScreenDir(dx,dz).x*.85,-1.0,1.0);
      c.bob=0;
    }else if(c.hurtT>0&&!c.hop){ /* head-shaking recoil */
      c.tilt+=Math.sin(elapsed*36+c.phase)*.16*Math.min(1,c.hurtT*2);
      c.bob+=Math.abs(Math.sin(elapsed*18+c.phase))*.03;
    }
    if(c.waveT>0) c.waveT-=dt;
    if(c.fightT>0){ c.fightT-=dt;
      if(c.fightT<=0&&!c.grabbed) setExpression(c,"dizzy",950); /* post-scuffle stars */
    }
    if(c.talkT>0) c.talkT-=dt;
    if(c.fxCool>0) c.fxCool-=dt;
    /* action-linked particles, ticked ~7x/s and capped per character:
       grabbed = sweat flying + exclaims, walking = foot dust + speed
       lines, fighting = impact stars, waving = hearts/notes, angry =
       steam, crying = tears, dizzy = orbiting stars, idle = rare
       Zzz / sparkle. All spawn beside the head or at the feet, never
       over the face or the name. */
    c.fxTick-=dt;
    if(c.fxTick<=0){
      c.fxTick=.15;
      if(c.grabbed){
        const nSweat=(c.grabSpeed||0)>14?3:2;
        for(let i=0;i<nSweat;i++) spawnParticle(c,"sweat",
          {dx:rand(-.6,.6),dy:rand(1.88,2.28),vx:rand(-.55,.55),
           vy:rand(-.05,.25),dur:rand(.55,.95),s:rand(.85,1.3)});
        if(Math.random()<.3) spawnParticle(c,"exclaim",
          {dx:(Math.random()<.5?-1:1)*rand(.55,.7),dy:rand(2.05,2.3),
           vy:.35,dur:.9,s:rand(.95,1.2)});
        if(Math.random()<.35){ const dir=Math.random()<.5?-1:1;
          spawnParticle(c,"speed",{dx:dir*rand(.55,.78),dy:rand(.9,1.7),
            vx:dir*rand(.8,1.3),vy:0,dur:rand(.25,.42),s:rand(.9,1.3),alpha:.85}); }
      }else if(c.fightT>0){
        spawnParticle(c,"impact",{dx:rand(-.65,.65),dy:rand(1,1.65),
          vx:rand(-.35,.35),vy:rand(.1,.4),dur:rand(.35,.65),
          s:rand(.85,1.35),spin:rand(-3,3)});
        const dir=Math.random()<.5?-1:1;
        spawnParticle(c,"speed",{dx:dir*rand(.5,.75),dy:rand(.75,1.5),
          vx:dir*rand(.8,1.25),vy:0,dur:rand(.25,.42),s:rand(.9,1.3),alpha:.85});
      }else if(c.waveT>0){
        if(Math.random()<.75) spawnParticle(c,Math.random()<.55?"heart":"note",
          {dx:rand(-.62,.62),dy:rand(1.95,2.25),vx:rand(-.15,.15),
           vy:rand(.35,.55),dur:rand(.9,1.4),s:rand(.85,1.1)});
      }else if(moving&&!c.hop&&!c.falling){
        spawnParticle(c,"dust",{dx:-c.faceX*.3+rand(-.16,.16),dy:rand(.02,.1),
          vx:-c.faceX*rand(.25,.55),vy:rand(.06,.2),dur:rand(.45,.8),
          s:rand(.7,1.15),alpha:.7,grow:.8});
        if(Math.random()<.4){ const dir=c.faceX>=0?-1:1;
          spawnParticle(c,"speed",{dx:dir*rand(.45,.65),dy:rand(.45,1.15),
            vx:dir*rand(.7,1.1),vy:0,dur:rand(.25,.4),s:rand(.8,1.15),alpha:.75}); }
      }else if(c.poopT>0){
        spawnParticle(c,"stink",{dx:rand(-.42,.42),dy:rand(2.05,2.25),
          vx:rand(-.12,.12),vy:rand(.38,.58),dur:rand(.9,1.35),s:rand(.85,1.2),alpha:.9});
        if(Math.random()<.4) spawnParticle(c,"splat",
          {dx:rand(-.3,.3),dy:rand(1.55,1.85),vx:rand(-.15,.15),vy:-.25,
           dur:rand(.4,.7),s:rand(.55,.85)});
      }else if(c.expr==="angry"){
        spawnParticle(c,"steam",{dx:(Math.random()<.5?-1:1)*rand(.42,.58),
          dy:rand(1.95,2.15),vx:rand(-.12,.12),vy:rand(.4,.65),
          dur:rand(.7,1.1),s:rand(.9,1.3),alpha:.9,grow:.7});
      }else if(c.expr==="cry"){
        spawnParticle(c,"tear",{dx:(Math.random()<.5?-1:1)*rand(.3,.48),
          dy:rand(1.55,1.8),vx:rand(-.2,.2),vy:rand(-.15,.1),
          dur:rand(.6,.95),s:rand(.9,1.2)});
      }else if(c.expr==="shy"){
        if(Math.random()<.6) spawnParticle(c,"heart",
          {dx:rand(-.6,.6),dy:rand(1.9,2.2),vy:rand(.3,.5),
           dur:rand(.9,1.3),s:rand(.75,1)});
      }else if(c.expr==="dizzy"){
        const a=elapsed*5.2+c.phase;
        spawnParticle(c,"star",{dx:Math.cos(a)*.46,dy:2.24+Math.sin(a)*.07,
          vx:-Math.sin(a)*.5,vy:.05,dur:.55,s:rand(.85,1.1),spin:2.4});
      }else if(!moving&&Math.random()<.035){
        spawnParticle(c,Math.random()<.5?"zzz":"sparkle",
          {dx:rand(.42,.62)*(Math.random()<.5?-1:1),dy:rand(2.02,2.24),
           vy:rand(.22,.38),dur:rand(1.1,1.6),s:rand(.8,1.05),alpha:.9});
      }
    }
    if(c.bumpCool>0) c.bumpCool-=dt;
    if(c.struggleT>0) c.struggleT-=dt;
    if(c.hurtVisualT>0) c.hurtVisualT-=dt;
    if(c.jumpVisualT>0) c.jumpVisualT-=dt;
    if(c.hurtT>0){ c.hurtT-=dt;
      if(c.hurtT<=0&&c.hurtExpr2){ setExpression(c,c.hurtExpr2,1100); c.hurtExpr2=null; } }
    if(c.poopT>0) c.poopT-=dt;
    if(c.atkFaceT>0){ c.atkFaceT-=dt;
      if(c.atkFaceT<=0){
        if(c.atkFace2){ c.atkFace=c.atkFace2; c.atkFaceT=c.atkFace2T;
          c.atkFace2=null; c.atkFace2T=0; }
        else c.atkFace=null;
      } }
    if(c.fx&&c.fx.length){
      c.fx.forEach(p=>p.t+=dt);
      c.fx=c.fx.filter(p=>p.t<p.dur);
    }
    if(c.exprT>0){ c.exprT-=dt; if(c.exprT<=0) setExpression(c,"normal"); }
    /* 待機肢體小動作：站著沒事時伸懶腰／盤腿坐／跳舞／攤手… */
    if(c.gestureT>0) c.gestureT-=dt;
    const idleStill=!moving&&!c.grabbed&&!c.thrownBy&&!c.flyingThrow
      &&!c.hop&&!c.falling&&!c.atkKind&&c.waveT<=0&&c.fightT<=0
      &&c.talkT<=0&&(!c.expr||c.expr==="normal")&&c.pos.y<.05
      &&!c.remote; /* 真人的待機動作由他自己廣播，不代演 */
    if(idleStill&&c.gestureT<=0){
      c.idleT=(c.idleT===undefined?rand(3,9):c.idleT)-dt;
      if(c.idleT<=0){
        c.idleT=rand(7,15);
        const pool=reducedMotion?["sit","bow","shrug"]
          :["stretch","sit","dance","clap","shrug","bow","cheer"];
        const gname=pool[Math.floor(Math.random()*pool.length)];
        setGesture(c,gname,gname==="sit"?3600:gname==="dance"?2600:1900,true);
        if(gname==="dance") spawnFx(c,"happy");
        if(gname==="sit"&&Math.random()<.5) spawnFx(c,"sleepy");
      }
    }else if(moving){ c.idleT=rand(4,9); c.idleSleepT=0; }
    /* 閒置太久打瞌睡睡著：站著不動累計約 35 秒，
       睡著表情＋點頭＋Zzz，移動／說話就醒 */
    if(!c.remote&&!moving&&!c.grabbed&&!c.thrownBy
      &&!c.flyingThrow&&!c.hop&&!c.falling&&!c.atkKind
      &&c.waveT<=0&&c.fightT<=0&&c.talkT<=0
      &&c.pos.y<.05){
      c.idleSleepT=(c.idleSleepT||0)+dt;
      if(c.idleSleepT>35&&(!c.expr||c.expr==="normal")){
        c.idleSleepT=0;
        setExpression(c,"sleepy",7000);
        spawnFx(c,"sleepy");
      }
    }else if(moving||c.talkT>0||c.atkKind) c.idleSleepT=0;
  });
  separateChars();
}
/* characters softly push each other apart instead of fully overlapping */
function separateChars(){
  for(let i=0;i<chars.length;i++) for(let j=i+1;j<chars.length;j++){
    const a=chars[i], b=chars[j];
    if(!charVisibleInScene(a)||!charVisibleInScene(b)) continue;
    if(a.grabbed||b.grabbed||a.hop||b.hop||a.thrownBy||b.thrownBy
       ||a.flyingThrow||b.flyingThrow) continue;
    if(Math.abs(a.pos.y-b.pos.y)>.85) continue;
    let dx=b.pos.x-a.pos.x, dz=b.pos.z-a.pos.z;
    let d=Math.hypot(dx,dz);
    if(d>=.6) continue;
    if(d<.001){ dx=Math.cos(a.phase); dz=Math.sin(a.phase); d=1; }
    const push=(.6-d)/2, ux=dx/d, uz=dz/d;
    const ax=a.pos.x-ux*push, az=a.pos.z-uz*push;
    const bx=b.pos.x+ux*push, bz=b.pos.z+uz*push;
    if(!a.remote&&!a.npcSlime&&canMoveTo(a,ax,az)){
      a.pos.x=ax; a.pos.z=az; }
    if(!b.remote&&!b.npcSlime&&canMoveTo(b,bx,bz)){
      b.pos.x=bx; b.pos.z=bz; }
    /* a real bump (deep overlap while someone is moving) hurts a little */
    if(d<.34&&(a.moving||b.moving)){
      [a,b].forEach(c=>{
        if(!c.remote&&!c.npcSlime&&c.bumpCool<=0
            &&c.fightT<=0&&!c.grabbed){
          c.bumpCool=2.6; setExpression(c,"pain",750);
        }
      });
    }
  }
}
function showMarker(x,z,y){
  markerObj.x=x; markerObj.z=z; markerObj.y=y||0; markerObj.alpha=.95;
  tween(markerObj,{alpha:0},1.1,"power2.out");
}

/* Grab-drop placement: the one way onto furniture. A character the user
   grabbed and released over a table / chair / sofa falls onto that top and
   gains placedOn permission for that surface; released over the floor they
   land on the floor. A non-grab drop never settles on furniture. */
function dropChar(c,fromGrab){
  let sup=supportAt(c.pos.x,c.pos.z);
  if(!fromGrab&&!isGroundSup(sup)&&c.placedOn!==sup){
    const p=nearestFloorSpot(c.pos.x,c.pos.z);
    c.pos.x=p.x; c.pos.z=p.z; sup=supportAt(p.x,p.z);
  }
  if(collidesAt(c.pos.x,c.pos.z,sup.h)){
    outer:
    for(let r=.12;r<=.72;r+=.12)
      for(let i=0;i<12;i++){
        const a=i/12*Math.PI*2;
        const nx=clamp(c.pos.x+Math.cos(a)*r,-worldLimit(),worldLimit());
        const nz=clamp(c.pos.z+Math.sin(a)*r,-worldLimit(),worldLimit());
        const ns=supportAt(nx,nz);
        if(!fromGrab&&!isGroundSup(ns)&&ns!==c.placedOn) continue;
        if(!collidesAt(nx,nz,ns.h)){ c.pos.x=nx; c.pos.z=nz; sup=ns; break outer; }
      }
  }
  c.placedOn=isGroundSup(sup)?null:sup;
  c.path=null; c.target=null; c.state="idle";
  c.dropFromGrab=!!fromGrab;
  c.dropTargetY=sup.h;
  c.hop=null;
  if(c.pos.y<=sup.h+.02){
    c.pos.y=sup.h; c.falling=false; c.vy=0; c.dropTargetY=null;
    landChar(c,fromGrab?.8:0);
    c.dropFromGrab=false;
  }else{
    c.falling=true; c.vy=0;
  }
}
/* ================= pointer interaction ================= */
let selectedChar=null;
const activePointers=new Map();
let lastTap={t:0,x:0,y:0};
/* s160 抓取主體判定：人物優先於場景拖曳。
   身體實際範圍約腳底往上 1.44S、半寬 .35S（app-scene
   bTop／bHalf）；舊判定橢圓只涵蓋腳底上約 1.06S，點到
   頭頂／上半身邊緣會落空、被判成拖場景。新橢圓中心在
   腳底上 .72S、rx .62S、ry .92S，涵蓋全身體加四周餘裕
   與腳下名牌上緣，小畫面另給最小像素保底。判定區重疊
   時取正規化距離最近者，前排（z 大）小幅優先，不抓錯人。
   forGrab=true 時被甩中／NPC 不列入候選（拖曳改平移
   場景），但不擋住他後方可抓的人；右鍵選單與游標提示
   用 forGrab=false，NPC 照常可點。 */
function pickChar(e,forGrab){
  if(!sceneOK) return null;
  const r=sceneEl.getBoundingClientRect();
  const px=e.clientX-r.left, py=e.clientY-r.top;
  const rx=Math.max(0.62*S,30), ry=Math.max(0.92*S,42);
  let best=null, bestScore=Infinity;
  for(const c of chars){
    if(!charVisibleInScene(c)) continue;
    if(forGrab&&(c.thrownBy||c.flyingThrow||c.npcSlime)) continue;
    const q=P(c.pos.x,c.pos.y,c.pos.z);
    const dx=(px-q[0])/rx, dy=(py-(q[1]-0.72*S))/ry;
    const raw=dx*dx+dy*dy;
    if(raw>=1) continue;
    const score=raw-Math.min(0.04,Math.max(0,c.pos.z)*0.005);
    if(score<bestScore){ bestScore=score; best=c; }
  }
  return best;
}
function floorPoint(e,y){
  if(!sceneOK) return null;
  const r=sceneEl.getBoundingClientRect();
  /* 固定預設視角投影的逆運算（與 app-scene.js P() 對應） */
  const px=e.clientX-r.left,
    py=e.clientY-r.top+(y||0)*S*tiltHeightScale();
  const sx=(px-ox)/S, sy=(py-oy)/S;
  return {x:sx/(2*ISO_X)+sy/(2*ISO_Y),
          z:sy/(2*ISO_Y)-sx/(2*ISO_X)};
}
/* Which furniture surface (if any) is under this screen point? Test each
   top face at its own height, highest first, so clicking a tabletop,
   chair seat or sofa is recognised as clicking that piece — the character
   then walks to the floor beside it instead of climbing on. */
function pickSurface(e){
  if(!sceneOK) return null;
  const sorted=SURFACES.slice().sort((a,b)=>b.h-a.h);
  for(const sf of sorted){
    const pt=floorPoint(e,sf.h);
    if(pt&&insideSurface(sf,pt.x,pt.z)&&supportAt(pt.x,pt.z).h>=sf.h-.001)
      return {surface:sf,x:pt.x,z:pt.z};
  }
  return null;
}
function startGrab(c){
  if(c.isMe) cancelFollow(false); /* grabbing myself ends following */
  if(c.isMe&&(c.atkT>0||atkChase)) cancelAttack();
  if(atkChase&&atkChase.target===c) cancelChase();
  c.grabbed=true; c.grabSpeed=10; c.target=null; c.path=null; c.state="idle";
  c.falling=false; c.hop=null; c.vy=0;
  setExpression(c,"scared",2500);
  for(let i=0;i<5;i++) spawnParticle(c,"sweat",
    {dx:rand(-.58,.58),dy:rand(1.9,2.25),vx:rand(-.45,.45),vy:rand(.05,.3),
     dur:rand(.6,1),s:rand(.9,1.3)});
  spawnParticle(c,"exclaim",{dx:.62,dy:2.18,vy:.35,dur:1.1,s:1.15});
  showBubble(c,pick(["哇啊啊——","哇！被抓起來了","放我下來～","飛起來啦！"]),2200,"surprised");
  SFX.squeak(); toneSqueak();
  if(ONLINE&&Net&&c.remote) Net.sendGrab(c,"start");
  const gy=Math.max(0.55,supportAt(c.pos.x,c.pos.z).h+.3);
  tween(c.pos,{y:gy},.3,"back.out(2)");
  tween(c,{sx:1.07,sy:1.07},.25);
}
sceneEl.addEventListener("pointerdown",e=>{
  ac(); hidePops();
  const gTip=$("#guestbookTip"); if(gTip) gTip.hidden=true;
  const fTip=$("#fireplaceTip"); if(fTip) fTip.hidden=true;
  const bTip=$("#bookshelfTip"); if(bTip) bTip.hidden=true;
  try{ sceneEl.focus({preventScroll:true}); }catch(err){}
  if(e.button===2) return;
  if(e.button!==0&&e.button!==1) return;
  if(e.button===1) e.preventDefault();
  activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  try{ sceneEl.setPointerCapture(e.pointerId); }catch(err){}
  if(activePointers.size===2&&sceneDrag&&sceneDrag.mode!=="grab"){
    /* second finger: switch from tap/pan to pinch zoom + two-finger pan */
    const pts=[...activePointers.values()];
    viewManual=true; /* 捏合縮放／雙指平移：之後不強制拉回預設 */
    pinchState={
      d0:Math.max(24,Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y)),
      mx0:(pts[0].x+pts[1].x)/2, my0:(pts[0].y+pts[1].y)/2,
      z0:zoom, pan0:{x:pan.x,y:pan.y}
    };
    sceneDrag=null;
    sceneEl.classList.add("panning");
    return;
  }
  if(activePointers.size>1) return;
  /* s147 點書桌上的書開留言簿：不觸發走路／抓取，
     拖曳超過門檻改平移場景（pointermove 處理） */
  const onBook=e.button===0
    &&typeof guestbookHitTest==="function"&&guestbookHitTest(e);
  /* s160：按下當下鎖定抓取候選（放大後的人物判定區優先
     於場景拖曳）；中鍵與留言簿熱區照舊不抓人，沒按到
     人物才平移場景，場景拖曳保留。 */
  const c=e.button===1||onBook?null:pickChar(e,true);
  /* s167 左鍵點盆栽直接澆水：沒按到人物才算點盆栽
     （人物站在盆栽前照常抓人），拖曳超過門檻改平移 */
  const onTree=e.button===0&&!onBook&&!c
    &&typeof treeHitTest==="function"&&treeHitTest(e);
  /* v1.1.0 左鍵點大廳壁爐玩恐怖遊戲：沒按到人物
     才算點壁爐（史萊姆站在爐前照常抓人），拖曳
     超過門檻改平移、長按放開不開啟（endPointer） */
  const onFireplace=e.button===0&&!onBook&&!onTree&&!c
    &&typeof fireplaceHitTest==="function"&&fireplaceHitTest(e);
  /* v1.5.0 左鍵點大廳書櫃讀小說：沒按到人物才算
     點書櫃（史萊姆站在櫃前照常抓人），拖曳超過
     門檻改平移、長按放開不開啟（endPointer） */
  const onShelf=e.button===0&&!onBook&&!onTree&&!onFireplace&&!c
    &&typeof bookshelfHitTest==="function"&&bookshelfHitTest(e);
  const now=performance.now();
  const isDbl=e.detail===2||
    (now-lastTap.t<340&&Math.hypot(e.clientX-lastTap.x,e.clientY-lastTap.y)<42);
  sceneDrag={mode:onBook?"guestbook":onTree?"tree":onFireplace?"fireplace":onShelf?"bookshelf":"pending",char:c,startX:e.clientX,startY:e.clientY,startT:now,
    pan0:{x:pan.x,y:pan.y},id:e.pointerId,button:e.button,dbl:isDbl,
    refY:c?c.pos.y+0.52:0.52,
    threshold:e.pointerType==="touch"?9:6,
    grabThreshold:e.pointerType==="touch"?7:4};
});
sceneEl.addEventListener("pointermove",e=>{
  if(activePointers.has(e.pointerId))
    activePointers.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(pinchState&&activePointers.size>=2){
    const pts=[...activePointers.values()];
    const d=Math.max(24,Math.hypot(pts[0].x-pts[1].x,pts[0].y-pts[1].y));
    const mx=(pts[0].x+pts[1].x)/2, my=(pts[0].y+pts[1].y)/2;
    pan.x=pinchState.pan0.x+(mx-pinchState.mx0);
    pan.y=pinchState.pan0.y+(my-pinchState.my0);
    computeView();
    const r=sceneEl.getBoundingClientRect();
    setZoomAt(pinchState.z0*d/pinchState.d0,mx-r.left,my-r.top);
    return;
  }
  if(!sceneDrag||e.pointerId!==sceneDrag.id){
    if(e.pointerType==="mouse"&&e.buttons===0){
      const onBook=typeof guestbookHitTest==="function"
        &&guestbookHitTest(e);
      const onTree=typeof treeHitTest==="function"
        &&treeHitTest(e);
      const onFireplace=typeof fireplaceHitTest==="function"
        &&fireplaceHitTest(e);
      const onShelf=typeof bookshelfHitTest==="function"
        &&bookshelfHitTest(e);
      sceneEl.style.cursor=onBook||onTree||onFireplace||onShelf||pickChar(e)?"pointer":"grab";
      const tip=$("#guestbookTip");
      if(tip){
        tip.hidden=!onBook;
        if(onBook){
          const r=sceneEl.getBoundingClientRect();
          tip.style.left=(e.clientX-r.left)+"px";
          tip.style.top=(e.clientY-r.top)+"px";
        }
      }
      const fTip=$("#fireplaceTip");
      if(fTip){
        fTip.hidden=!onFireplace;
        if(onFireplace){
          const r=sceneEl.getBoundingClientRect();
          fTip.style.left=(e.clientX-r.left)+"px";
          fTip.style.top=(e.clientY-r.top)+"px";
        }
      }
      const bTip=$("#bookshelfTip");
      if(bTip){
        bTip.hidden=!onShelf;
        if(onShelf){
          const r=sceneEl.getBoundingClientRect();
          bTip.style.left=(e.clientX-r.left)+"px";
          bTip.style.top=(e.clientY-r.top)+"px";
        }
      }
    }
    return;
  }
  const d=sceneDrag;
  const dx=e.clientX-d.startX, dy=e.clientY-d.startY;
  const dist=Math.hypot(dx,dy);
  if((d.mode==="guestbook"||d.mode==="tree"||d.mode==="fireplace"||d.mode==="bookshelf")&&dist>d.threshold){
    d.mode="pan"; viewManual=true;
    sceneEl.classList.add("panning");
    appWin().cancelAnimationFrame(_viewAnim);
  }
  /* s160：候選已在按下時鎖定，拖曳不論速度／方向／距離
     一律抓人、永不改判平移場景（人物移動中也抓按下那
     隻）；抓取門檻比場景平移略小，按住拖曳反應更快。
     沒鎖到人物才進 pan，場景拖曳照舊。 */
  const pendingLimit=(d.char&&d.button===0)
    ?d.grabThreshold:d.threshold;
  if(d.mode==="pending"&&dist>pendingLimit){
    if(d.char&&d.button===0){
      d.mode="grab";
      sceneEl.classList.add("grabbing-char");
      startGrab(d.char);
    }else{
      d.mode="pan";
      viewManual=true; /* 拖曳平移：之後不強制拉回預設 */
      sceneEl.classList.add("panning");
      appWin().cancelAnimationFrame(_viewAnim);
    }
  }
  if(d.mode==="grab"&&d.char){
    if(d.lastX!==undefined){
      const mdx=e.clientX-d.lastX, mdy=e.clientY-d.lastY, ml=Math.hypot(mdx,mdy);
      if(ml>2) setFacing(d.char,mdx/ml,mdy/ml);
      d.char.grabSpeed=(d.char.grabSpeed||0)*.5+ml*.5; /* struggle intensity */
    }
    d.lastX=e.clientX; d.lastY=e.clientY;
    const pt=floorPoint(e,d.refY);
    if(pt){
      d.char.pos.x=clamp(pt.x,-worldLimit(.25),worldLimit(.25));
      d.char.pos.z=clamp(pt.z,-worldLimit(.25),worldLimit(.25));
      /* hover above whatever is underneath, so the drop target is clear */
      const gy=Math.max(0.55,supportAt(d.char.pos.x,d.char.pos.z).h+.3);
      d.char.pos.y+=(gy-d.char.pos.y)*.35;
    }
  }else if(d.mode==="pan"){
    const scale=dist>0?Math.max(0,dist-d.threshold)/dist:0;
    pan.x=d.pan0.x+dx*scale;
    pan.y=d.pan0.y+dy*scale;
    computeView();
  }
});
function endPointer(e,cancelled){
  activePointers.delete(e.pointerId);
  if(pinchState){
    if(activePointers.size<2){
      pinchState=null; sceneDrag=null;
      sceneEl.classList.remove("panning");
      springPan();
    }
    return;
  }
  if(!sceneDrag||e.pointerId!==sceneDrag.id) return;
  const d=sceneDrag; sceneDrag=null;
  sceneEl.classList.remove("panning","grabbing-char");
  if(d.mode==="grab"&&d.char){
    const c=d.char; c.grabbed=false; c.tilt=0;
    tween(c,{sx:1,sy:1},.25);
    dropChar(c,true);
    if(ONLINE&&Net&&c.remote) Net.sendGrab(c,"drop");
    lastTap={t:0,x:0,y:0};
    return;
  }
  if(d.mode==="pan"){
    springPan();
    lastTap={t:0,x:0,y:0};
    return;
  }
  if(cancelled) return;
  if(d.mode==="guestbook"){
    lastTap={t:0,x:0,y:0};
    if(typeof openGuestbook==="function") openGuestbook();
    return;
  }
  /* s167 左鍵輕點盆栽直接澆水＋灑水動畫（連點連澆，
     不當雙擊重置視角；機會不足由 treeWater 跳提示） */
  if(d.mode==="tree"){
    lastTap={t:0,x:0,y:0};
    if(typeof treeWater==="function") treeWater();
    return;
  }
  /* v1.1.0 點壁爐開恐怖遊戲：位移已由拖曳門檻把關
     （超過改平移），這裡再擋長按放開；雙擊第二下
     不當重置視角 */
  if(d.mode==="fireplace"){
    lastTap={t:0,x:0,y:0};
    const dist=Math.hypot(e.clientX-d.startX,e.clientY-d.startY);
    if(typeof fireplaceTapOk==="function"
       &&fireplaceTapOk(dist,performance.now()-(d.startT||0),d.threshold)
       &&typeof openHorrorGame==="function")
      openHorrorGame();
    return;
  }
  /* v1.5.0 點書櫃開小說閱讀面板：位移已由拖曳
     門檻把關（超過改平移），這裡再擋長按放開；
     雙擊第二下不當重置視角 */
  if(d.mode==="bookshelf"){
    lastTap={t:0,x:0,y:0};
    const dist=Math.hypot(e.clientX-d.startX,e.clientY-d.startY);
    if(typeof novelTapOk==="function"
       &&novelTapOk(dist,performance.now()-(d.startT||0),d.threshold)
       &&typeof openNovel==="function")
      openNovel();
    return;
  }
  /* a short tap that never crossed the drag threshold */
  if(d.dbl){
    lastTap={t:0,x:0,y:0};
    resetView(); SFX.pop();
    return;
  }
  lastTap={t:performance.now(),x:e.clientX,y:e.clientY};
  if(d.char){
    /* left tap on a character does nothing now: the person menu is
       right-click only (grabbing is still left-press-and-drag) */
    return;
  }
  const hit=pickSurface(e);
  if(hit){
    /* clicked furniture: walk to the nearest floor beside it, no climbing */
    walkBesideSurface(me,hit.surface,hit.x,hit.z);
    SFX.pop();
    return;
  }
  const pt=floorPoint(e,0);
  if(pt&&Math.abs(pt.x)<ROOM.x+.25&&Math.abs(pt.z)<ROOM.z+.25){
    const goal=walkTo(me,pt.x,pt.z);
    if(goal) showMarker(goal.x,goal.z,0);
    SFX.pop();
  }
}
sceneEl.addEventListener("pointerup",e=>endPointer(e,false));
sceneEl.addEventListener("pointercancel",e=>endPointer(e,true));
/* right-click a character opens the person menu (browser menu suppressed);
   right-clicking empty floor just closes any open pop */
sceneEl.addEventListener("contextmenu",e=>{
  e.preventDefault();
  const c=pickChar(e);
  if(c&&!(c.thrownBy||c.flyingThrow)){
    openPersonPop(c,e.clientX,e.clientY); SFX.pop();
    if(!c.npcSlime) wave(c); /* NPC 右鍵只有抓獲／賭博，不揮手 */
  }else if(typeof guestbookHitTest==="function"&&guestbookHitTest(e)){
    openGuestbook();
  }else if(typeof treeHitTest==="function"&&treeHitTest(e)){
    openTreePop(e.clientX,e.clientY); SFX.pop();
  }else if(typeof bookshelfHitTest==="function"&&bookshelfHitTest(e)){
    if(typeof openNovel==="function") openNovel();
  }else hidePops();
});
sceneEl.addEventListener("pointerleave",()=>{
  const gTip=$("#guestbookTip"); if(gTip) gTip.hidden=true;
  const fTip=$("#fireplaceTip"); if(fTip) fTip.hidden=true;
  const bTip=$("#bookshelfTip"); if(bTip) bTip.hidden=true;
});
sceneEl.addEventListener("dblclick",e=>{ e.preventDefault(); resetView(); });
/* wheel: zoom toward the cursor (chat panel keeps its own native scroll) */
sceneEl.addEventListener("wheel",e=>{
  e.preventDefault();
  const r=sceneEl.getBoundingClientRect();
  const factor=Math.exp(-e.deltaY*(e.deltaMode===1?.05:.0016));
  setZoomAt(zoom*factor,e.clientX-r.left,e.clientY-r.top);
},{passive:false});
$("#zoomIn").onclick=()=>{setZoomAt(zoom*1.18,viewBase.cx,viewBase.cy);SFX.pop();};
$("#zoomOut").onclick=()=>{setZoomAt(zoom/1.18,viewBase.cx,viewBase.cy);SFX.pop();};

/* ================= keyboard =================
   Held keys are tracked as state and consumed every animation frame in
   stepWorld (continuous velocity), so movement is smooth and independent
   of the OS key-repeat rate. While typing in an input, arrows keep their
   normal cursor behaviour. */
function isTyping(){ const a=appDoc().activeElement;
  if(!a||!(/INPUT|TEXTAREA|SELECT/.test(a.tagName)||a.isContentEditable))
    return false;
  /* 面板／入口關掉後焦點還留在隱藏的輸入框裡，不算打字：
     不然按鍵全被吃掉，要先點地板移動史萊姆才恢復 */
  if(a.getClientRects&&!a.getClientRects().length) return false;
  return true; }
const ARROW_KEYS=["ArrowLeft","ArrowRight","ArrowUp","ArrowDown"];
function meInputVector(){
  if(!inHall()||isTyping()||excelOpen()) return null;
  /* v1.1.0 遊戲開啟期間方向鍵只給遊戲，史萊姆不走 */
  if(typeof horrorGameOpen==="function"&&horrorGameOpen())
    return null;
  /* v1.5.0 閱讀小說期間方向鍵只捲正文／換章，
     史萊姆不走（overlay 守門之外再明擋一層） */
  if(typeof novelOpen==="function"&&novelOpen())
    return null;
  if($(".overlay.show")) return null;
  let sx=(keysDown.ArrowRight?1:0)-(keysDown.ArrowLeft?1:0);
  let sy=(keysDown.ArrowDown?1:0)-(keysDown.ArrowUp?1:0);
  if(!sx&&!sy&&joyVec){ sx=joyVec.x; sy=-joyVec.y; }
  const m=Math.hypot(sx,sy);
  if(m<.12) return null;
  if(m>1){ sx/=m; sy/=m; }          /* diagonal speed normalised */
  return {x:sx,y:sy};
}
onDocument("keydown",e=>{
  /* 浮動中原分頁是 Google 新分頁偽裝：在那邊打字搜尋／按 Esc
     都不該觸發大廳的攻擊、移動或 Excel 偽裝（那些只認小視窗
     文件裡的按鍵）；重新整理快捷鍵是另一支處理器，不受影響 */
  if(floatWin&&!floatWin.closed
     &&((e.target&&e.target.ownerDocument)||document)===document)
    return;
  /* v1.3.0 自訂按鍵等待中：下一顆鍵就是新綁定，
     不觸發出招／偽裝／打字；Esc 取消等待（不切
     偽裝），保留鍵不收、繼續等下一顆 */
  if(atkRebindKind){
    e.preventDefault();
    if(e.key==="Escape"){
      const keep=atkKeyLabel(atkKeys[atkRebindKind]);
      atkRebindKind=null; syncAtkRebindUi();
      setAtkRebindHint("已取消換鍵，維持 "+keep+"。");
      return;
    }
    if(e.repeat||e.isComposing) return;
    if(!assignAtkKey(atkRebindKind,e.code)){
      setAtkRebindHint("這顆鍵不能綁（Esc／Enter／空白／"
        +"方向鍵等保留給其他操作），換一顆試試。");
      SFX.err(); return;
    }
    return;
  }
  /* 偽裝只用 Esc 往返：偽裝中按 Esc 回大廳；大廳按 Esc 進偽裝，
     但有面板／選單開著時先關面板，下一次 Esc 才切偽裝。
     長按重複與輸入法組字中的 Esc 不觸發。 */
  if($("#excel").classList.contains("show")){
    if(e.key==="Escape"&&!e.repeat){ e.preventDefault(); toggleExcel(false); }
    return;
  }
  /* v1.1.0 恐怖遊戲開啟期間：Esc 老闆鍵優先——
     直接關遊戲（停聲音）＋切 Excel 偽裝，不先關
     面板、回來不自動重開；Z/X/C/V、方向鍵、空白
     鍵、Enter 全擋，焦點回到父頁面也不觸發史萊姆
     （iframe 聚焦時按鍵本來就只進遊戲） */
  if(typeof horrorGameOpen==="function"&&horrorGameOpen()){
    const ae=appDoc().activeElement;
    const act=horrorGameKeyAction(e.key,e.code,
      !!(ae&&/BUTTON|A/.test(ae.tagName)
         &&ae.closest&&ae.closest("#gameOverlay")));
    if(act==="excel"){
      if(e.repeat||e.isComposing) return;
      e.preventDefault();
      closeHorrorGame();
      toggleExcel(true);
    }else if(act==="block"){
      e.preventDefault();
      for(const k in keysDown) delete keysDown[k];
    }
    return;
  }
  /* v1.5.0 小說閱讀面板開啟期間：動作鍵（含自訂
     綁定）與 Enter 全擋不觸發攻擊／不跳聊天框，
     方向鍵捲正文、左右換章、空白下捲一頁；
     Esc 先關閱讀面板（落到下面一般面板邏輯），
     下一次 Esc 才切 Excel 偽裝 */
  if(typeof novelOpen==="function"&&novelOpen()
     &&typeof novelKeyAction==="function"){
    const ae=appDoc().activeElement;
    const act=novelKeyAction(e.key,
      !!(ae&&/BUTTON|A/.test(ae.tagName)
         &&ae.closest&&ae.closest("#novelOverlay")),
      !!attackKindForKey(e.code,e.key,atkKeys),
      typeof novelInReader==="function"&&novelInReader());
    if(act!=="close"&&act!=="pass"){
      e.preventDefault();
      for(const k in keysDown) delete keysDown[k];
      const body=$("#novelBody");
      const page=body?Math.max(240,body.clientHeight*0.85):480;
      if(act==="scroll-down") novelScrollBy(72);
      else if(act==="scroll-up") novelScrollBy(-72);
      else if(act==="page-down") novelScrollBy(page);
      else if(act==="page-up") novelScrollBy(-page);
      else if(act==="scroll-top"&&body) body.scrollTop=0;
      else if(act==="scroll-bottom"&&body)
        body.scrollTop=body.scrollHeight;
      else if(act==="prev"||act==="next"){
        const adj=novelAdjacent(novelChapters(),
          novelState.number,act==="prev"?-1:1);
        if(adj) novelGoChapter(adj.number);
      }
      return;
    }
    if(act==="pass") return;
    /* act==="close"：落到下面 Esc 一般面板邏輯 */
  }
  if(e.key==="Escape"){
    if(e.repeat||e.isComposing) return;
    /* 道具暗底敘述面板開著時，Esc 先只關它，背包留著 */
    const itemPop=$("#itemPop");
    if(itemPop&&itemPop.classList.contains("show")){
      e.preventDefault();
      if(typeof hideItemPop==="function") hideItemPop();
      else itemPop.classList.remove("show");
      return;
    }
    const panelOpen=!!$(
        ".pop.show,#onlineWrap.open,#statusWrap.open,#stickerPanel.open,"
        +"#keysPanel.open,#guidePanel.open,#backpackOverlay.show")
      ||$$(".overlay.show").some(o=>o.id!=="entryOverlay");
    if(panelOpen){
      e.preventDefault();
      hidePops(); closeOnline(); setStatusOpen(false);
      setStickerOpen(false); setHelpOpen(false); closeStylePanel(); closeBackpack();
      $$(".overlay.show").forEach(o=>{ if(o.id!=="entryOverlay") o.classList.remove("show"); });
      /* 焦點還給場景，關掉面板後按鍵立刻有反應 */
      try{ sceneEl.focus({preventScroll:true}); }catch(err){}
    }else if(inHall()){
      e.preventDefault(); toggleExcel(true);
    }
    return; }
  if(!inHall()) return;
  if(isTyping()){
    /* v1.2.3：焦點在輸入框時 Z／X／C／V 一律是打字、
       不出招——聊天框是空的也一樣（使用者回報：在輸入
       框打字會觸發動作 ZXCV；舊版空框四鍵當遊戲鍵，
       打第一個字就出招還被搶走焦點，注音ㄈㄌㄏㄒ同樣
       中招）。只有方向鍵與空白鍵在空聊天框維持遊戲鍵：
       送出訊息後焦點留在空輸入框，不用先點地板就能
       移動／跳躍；框裡有字或輸入法組字中全部照常
       打字不搶鍵。要出招先點場景把焦點移出輸入框。 */
    const a=appDoc().activeElement;
    const chatEmpty=a&&a.id==="chatInput"&&!a.value&&!e.isComposing
      &&!e.ctrlKey&&!e.metaKey&&!e.altKey;
    const gameKey=chatEmpty&&(ARROW_KEYS.includes(e.key)
      ||e.key===" ");
    if(!gameKey) return;
    try{ sceneEl.focus({preventScroll:true}); }catch(err){}
    /* 落到下面一般按鍵處理 */
  }
  if(e.key==="Enter"&&!$(".overlay.show")){
    /* 不在打字時按 Enter 回到聊天框（遊戲鍵把焦點
       帶到場景後，不用再用滑鼠點輸入框）；按鈕聚焦
       時 Enter 照常按按鈕 */
    const ae=appDoc().activeElement;
    if(!(ae&&/BUTTON|A/.test(ae.tagName))){
      const inp=$("#chatInput");
      if(inp){ e.preventDefault(); inp.focus(); return; }
    }
  }
  if(ARROW_KEYS.includes(e.key)){
    e.preventDefault();
    if(!keysDown[e.key]){
      keysDown[e.key]=true;
      me.path=null; me.target=null;
    }
    return;
  }
  const atkKey=attackKindForKey(e.code,e.key,atkKeys);
  if(atkKey&&!e.repeat&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.isComposing
     &&!$(".overlay.show")){
    e.preventDefault(); ac(); tryAttack(atkKey); return;
  }
  /* 空白鍵跳躍、Backspace／Delete 停下：不在打字、
     沒開面板就有效，不要求焦點正好在場景上（自動
     登入／點過工具列後焦點在 body／按鈕，以前空白鍵
     沒反應）；按鈕聚焦時空白鍵照常按按鈕 */
  const ae2=appDoc().activeElement;
  if(e.key===" "&&!$(".overlay.show")
     &&!(ae2&&/BUTTON|A/.test(ae2.tagName))){
    e.preventDefault();
    if(!e.repeat){ ac(); jump(me); }
  }
  else if((e.key==="Backspace"||e.key==="Delete")&&!$(".overlay.show")){
    e.preventDefault(); me.target=null; me.path=null;
    showBubble(me,"停下來休息一下",1500); }
});
onDocument("keyup",e=>{ delete keysDown[e.key]; });
window.addEventListener("blur",()=>{ for(const k in keysDown) delete keysDown[k]; });
/* v1.0.0 預覽：按著方向鍵切走／最小化，keyup 在別的
   視窗發生、回來 keysDown 卡住，meInputVector 一直
   有值，鍵盤近距追打每次都被當使用者接手靜默取消
   （C 遠距不用追所以正常）。切走就清掉，回來第一
   下 Z/X/V 就有效，不用先點地板恢復。 */
document.addEventListener("visibilitychange",()=>{
  if(document.hidden)
    for(const k in keysDown) delete keysDown[k];
});

/* Tone.js (lazy): richer squeak / chime when available, Web Audio fallback */
let toneSynth=null;
async function initTone(){
  const ok=await loadModule("assets/tone.min.js");
  if(!ok||!window.Tone) return;
  try{ await Tone.start();
    toneSynth=new Tone.Synth({oscillator:{type:"triangle"},
      envelope:{attack:.01,decay:.18,sustain:0,release:.25}}).toDestination();
    toneSynth.volume.value=-14;
    MODULES.tone="lazy-loaded ✓";
  }catch(e){}
}
function toneSqueak(){
  if(toneSynth&&soundOn){ try{
    toneSynth.triggerAttackRelease("A5","16n");
    toneSynth.triggerAttackRelease("E6","16n",Tone.now()+.09);
  }catch(e){} }
}
function toneChime(){
  if(toneSynth&&soundOn){ try{
    ["C5","E5","G5","C6"].forEach((n,i)=>toneSynth.triggerAttackRelease(n,"8n",Tone.now()+i*.1));
  }catch(e){} }
}

/* nipplejs joystick (lazy, touch / small screens) */
async function initJoystick(){
  if(!matchMedia("(pointer:coarse)").matches&&appWin().innerWidth>820) return;
  const ok=await loadModule("assets/nipplejs.min.js");
  if(!ok||!window.nipplejs) return;
  const zone=$("#joystick"); zone.classList.add("on");
  const joy=nipplejs.create({zone,mode:"static",position:{left:"52px",top:"52px"},
    color:"orange",size:88});
  joy.on("move",(evt,data)=>{ if(data&&data.vector) joyVec=data.vector; });
  joy.on("end",()=>{ joyVec=null; });
  MODULES.nipplejs="lazy-loaded ✓";
}
