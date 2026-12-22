/* 聊聊基地 — app-panels.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* style panel + live preview：史萊姆即時預覽
   （app-slime.js 同一套資料庫圖片素材，idle 動畫＋
   元素特效），換造型時愛心眼揮手。 */
const previewChar={id:"me",look:myLook,pos:{x:-0.4,y:0,z:3.5},
  faceX:0,faceY:1,face:1,phase:1.3,walkPhase:0,legSwing:0,armSwing:0,
  bob:0,tilt:0,spin:0,sx:1,sy:1,turnT:0,moving:false,grabbed:false,
  grabSpeed:0,waveT:0,fightT:0,atkKind:null,atkElapsed:0,atkDur:1,
  atkDirX:1,atkDirY:0,atkHitDone:false,thrownBy:null,thrownDirX:1,
  flyingThrow:false,expr:"normal",blinkT:2.2,talkT:0,falling:false,
  vy:0,poopT:0,fx:[]};
let previewView="front", previewExprT=0, stylePreviewRAF=0, previewLast=0;
let previewJumpT=0; /* 右邊史萊姆點一下跳起來的倒數 */
const PREVIEW_JUMP_DUR=.58;
let styleSavedView=null;
const PREVIEW_VIEWS={
  front:{faceX:0,faceY:1,label:"正面"},
  side:{faceX:1,faceY:0,label:"側面"},
  back:{faceX:0,faceY:-1,label:"背面"},
  sideL:{faceX:-1,faceY:0,label:"側面"},
};
const PREVIEW_ORDER=["front","side","back","sideL"];
function setPreviewView(v,instant){
  previewView=v;
  const d=PREVIEW_VIEWS[v];
  previewChar.faceX=d.faceX; previewChar.faceY=d.faceY;
  previewChar.face=d.faceX<0?-1:1;
  if(!instant&&!reducedMotion) previewChar.turnT=.09;
  $$(".preview-view-btn").forEach(b=>{
    const on=b.dataset.view===v||(v==="sideL"&&b.dataset.view==="side");
    b.classList.toggle("sel",on);
    b.setAttribute("aria-pressed",on?"true":"false");
  });
}
function updatePreviewSummary(){
  /* 名字白框已移除（s111），預覽只剩會動的史萊姆
     本體，這裡不再寫任何名字文字 */
}
function previewHappy(){
  previewChar.expr="love"; previewExprT=.9; /* 愛心眼 */
  previewChar.waveT=1.1; /* 換造型時開心揮手 */
}
let previewCanvas=null;
function drawStylePreview(now,dt){
  const el=$("#stylePreview"); if(!el) return;
  if(!previewCanvas||previewCanvas.parentNode!==el){
    previewCanvas=document.createElement("canvas");
    previewCanvas.width=666; previewCanvas.height=1044; /* s81 高清：預覽畫布 3 倍解析，縮放／高 DPI 不糊 */
    previewCanvas.style.width="100%";
    previewCanvas.style.height="100%";
    previewCanvas.style.display="block";
    el.style.backgroundImage="none";
    el.appendChild(previewCanvas);
  }
  /* 右側本體跟隨目前選取的圖鑑條目，不跟隨目前造型：
     已認識且本體素材已上架→畫該隻彩色本體；陌生人
     （未開通）→只畫該條目的黑剪影（與左側 CG 一致），
     絕不顯示目前造型、也不洩漏未開通真身；已認識但
     素材未上架→該隻顏色的剪影。切換條目每幀依
     styleSelId 重判，不殘留上一隻 */
  const sel=DEX_ENTRIES.find(x=>x.id===styleSelId)||null;
  const selKnown=!!sel&&dexUnlocked(sel);
  const selHasBody=selKnown&&!!slimeEntry(sel.id);
  previewChar.npcSlime=!!sel&&sel.kind==="npc";
  previewChar.look=selHasBody
    ?normalizeLook(Object.assign({},myLook,{slime:sel.id}),
        {allowNpc:sel.kind==="npc"})
    :myLook;
  previewChar._t=now/1000;
  const g=previewCanvas.getContext("2d");
  g.clearRect(0,0,666,1044);
  /* 跳躍：拋物線升降＋起跳伸長／落地壓扁，
     地面影子跟著縮小變淡 */
  let jumpH=0,sx=1,sy=1;
  if(previewJumpT>0){
    const pr=1-previewJumpT/PREVIEW_JUMP_DUR;
    jumpH=Math.sin(Math.PI*pr);
    sy=1+.1*Math.sin(2*Math.PI*pr); sx=1-(sy-1)*.7;
  }
  g.save();
  g.translate(333,933);
  g.fillStyle=pxShadowColor(
    selHasBody?slimeDef(previewChar.look).c:"#211a16",
    .3*(1-.5*jumpH));
  g.beginPath();
  g.ellipse(0,0,141*(1-.35*jumpH),36*(1-.35*jumpH),0,0,7);
  g.fill();
  g.translate(0,-jumpH*170);
  g.scale(sx,sy);
  if(sel&&!selHasBody){
    /* 剪影本體：與左側 CG／列表同一條 dexSilhouettePath
       輪廓，輕輕呼吸起伏；無臉、無特效、無真身顏色
       （陌生人純黑 #211a16） */
    const shape=sel.shape||[76,76,0], bot=50+shape[1]/2;
    const S=560, breathe=reducedMotion?1
      :1+.018*Math.sin(now/430);
    g.scale(2-breathe,breathe);
    g.translate(-S/2,-bot/100*S);
    g.scale(S/100,S/100);
    g.fillStyle=selKnown
      ?(sel.shopColor||(SLIMES[slimeIndex(sel.id)]||{}).c
        ||"#8a7a68")
      :"#211a16";
    g.fill(new Path2D(dexSilhouettePath(sel)));
  }else{
    slimeDrawChar(g,previewChar,dt||0.016,460);
  }
  g.restore();
}
function stylePreviewLoop(){
  if(!$("#styleOverlay").classList.contains("show")){ stylePreviewRAF=0; return; }
  const now=performance.now();
  const dt=previewLast?Math.min(.05,(now-previewLast)/1000):0;
  previewLast=now;
  if(previewChar.turnT>0) previewChar.turnT=Math.max(0,previewChar.turnT-dt);
  if(previewExprT>0){ previewExprT-=dt;
    if(previewExprT<=0) previewChar.expr="normal"; }
  if(previewChar.waveT>0)
    previewChar.waveT=Math.max(0,previewChar.waveT-dt);
  if(previewJumpT>0)
    previewJumpT=Math.max(0,previewJumpT-dt);
  drawStylePreview(now,dt);
  stylePreviewRAF=appWin().requestAnimationFrame(stylePreviewLoop);
}
function openStylePanel(){
  if(typeof npcFetchEncounters==="function")
    npcFetchEncounters(true); /* NPC 已遇過標記（不擋開面板、不鎖內容） */
  styleTab="dex";
  styleSelId=normalizeLook(myLook).slime;
  dexPreloadCg(); /* 背景預載十隻 CG，點選詳情多半已就緒 */
  buildStylePanel();
  /* 向後端對一次已買造型清單（別台裝置市集買的，
     這邊圖鑑也變已認識）；預覽模擬中不對 */
  if(!window.__shopSim&&typeof refreshWallet==="function")
    refreshWallet().then(()=>{
      if($("#styleOverlay").classList.contains("show"))
        buildStylePanel(true,true);
    });
  updatePreviewSummary();
  setPreviewView("front",true);
  previewChar.expr="normal"; previewExprT=0;
  const ov=$("#styleOverlay");
  ov.classList.add("show");
  refreshIcons();
  if(!stylePreviewRAF){ previewLast=0;
    stylePreviewRAF=appWin().requestAnimationFrame(stylePreviewLoop); }
  /* face the viewer, then pan the hall so my character stands in the
     uncovered area left of the panel — never behind it. The previous
     view is restored on close. (Phones: the preview is pinned on
     top of the panel instead, so no pan is needed.) */
  setFacing(me,0,1);
  if(appWin().innerWidth>820&&sceneOK){
    /* 記下是在哪個場景開的：切換場景後關面板，不把
       這個場景的視角還原到另一個場景 */
    if(!styleSavedView) styleSavedView={zoom:zoom,panX:pan.x,panY:pan.y,manual:viewManual,mode:roomMode};
    viewManual=true; /* 面板開著時的平移不被 resize 拉回，關閉時還原 */
    const openMode=roomMode;
    appWin().requestAnimationFrame(()=>{
      if(!ov.classList.contains("show")) return;
      if(roomMode!==openMode) return; /* 已切場景，不平移新場景 */
      const card=ov.querySelector(".style-card"); if(!card) return;
      const r=card.getBoundingClientRect();
      const visibleW=Math.max(180,r.left-16);
      const targetX=visibleW/2;
      const targetFeetY=Math.min(appWin().innerHeight-140,
        Math.max(300,appWin().innerHeight*.74));
      const cur=P(me.pos.x,me.pos.y,me.pos.z);
      const cp=clampPanValues(pan.x+(targetX-cur[0]),
        pan.y+(targetFeetY-cur[1]),0);
      animateView(zoom,cp.x,cp.y,520);
    });
  }
  SFX.pop();
}
function closeStylePanel(){
  const ov=$("#styleOverlay");
  if(!ov.classList.contains("show")) return;
  ov.classList.remove("show");
  dexStopParticles();
  appWin().cancelAnimationFrame(stylePreviewRAF); stylePreviewRAF=0;
  if(styleSavedView){
    const v=styleSavedView; styleSavedView=null;
    /* 開面板後切過場景：視角已由每場景儲存接手，
       不把舊場景視角動畫還原進現在的場景 */
    if(v.mode&&v.mode!==roomMode) return;
    viewManual=!!v.manual; /* 原本是預設 fit 就回到自動 fit */
    animateView(v.zoom,v.panX,v.panY,460);
  }
}
$$(".preview-view-btn").forEach(b=>b.onclick=()=>{
  setPreviewView(b.dataset.view); SFX.pop();
});
/* drag the preview person sideways to turn front/side/back */
(function(){
  const cv=$("#stylePreview"); if(!cv) return;
  let drag=null;
  cv.addEventListener("pointerdown",e=>{
    drag={x:e.clientX,acc:0,x0:e.clientX,y0:e.clientY,
      t0:performance.now()};
    try{ cv.setPointerCapture(e.pointerId); }catch(_){}
  });
  cv.addEventListener("pointermove",e=>{
    if(!drag) return;
    drag.acc+=e.clientX-drag.x; drag.x=e.clientX;
    while(Math.abs(drag.acc)>=42){
      const step=drag.acc>0?1:-1;
      drag.acc-=step*42;
      const i=PREVIEW_ORDER.indexOf(previewView);
      setPreviewView(PREVIEW_ORDER[(i+step+PREVIEW_ORDER.length)
        %PREVIEW_ORDER.length]);
    }
  });
  const end=e=>{
    /* 幾乎沒移動的短按＝點一下：跳起來＋愛心眼；
       拖曳轉向（移動夠遠）不觸發 */
    if(drag&&e&&Math.hypot(e.clientX-drag.x0,
        e.clientY-drag.y0)<7
        &&performance.now()-drag.t0<450){
      if(!reducedMotion&&previewJumpT<=0)
        previewJumpT=PREVIEW_JUMP_DUR;
      previewChar.expr="love"; previewExprT=.7;
      SFX.pop();
    }
    drag=null;
  };
  cv.addEventListener("pointerup",end);
  /* 取消（捲動接管等）只清拖曳，不誤觸跳躍 */
  cv.addEventListener("pointercancel",()=>{ drag=null; });
})();
/* 造型・圖鑑合一（預覽）：左列表（已開通＋未開通
   黑剪影）右詳情（CG＋種族背景／經歷）。點已開通
   直接換造型並看詳情；點未開通只看剪影封印與
   線索，不換造型。世界故事收在同一面板分頁。
   DEX_ENTRIES／WORLD_STORY 在下方圖鑑段定義，
   本段函式都是開面板後才呼叫。 */
let styleTab="dex", styleSelId=null, dexFilter="all";
/* 市集買到的造型史萊姆 id 集合（每帳號上限 1）：
   後端權威資料 members.owned_slimes（assets/shop.sql），
   登入／get_my_wallet／buy_shop_item 回傳時同步進來；
   前端改這個集合改不了後端，重新整理就以後端為準。
   角色種類 kind 三選一（見 DEX_ENTRIES 註解）：
   free 免費預設全員已認識、npc 圖鑑全顯示（沒遇過也看 CG／本體／故事，不寫怎麼遇到、讓玩家從故事推測，遇過加已遇過標記）且不能
   選造型、shop 市集買了才從陌生人變已認識。 */
let myOwnedSlimes=new Set(); /* 後端 owned_slimes（買過的商城造型 id） */
let myMetNpcs=new Set(); /* s138 後端 npc_encounters（遇過的 NPC id） */
function setNpcEncounters(list){
  myMetNpcs=new Set((Array.isArray(list)?list:[])
    .filter(id=>id==="mude"||id==="laolai"));
  if(typeof buildStylePanel==="function"
      &&document.querySelector("#styleOverlay.show"))
    buildStylePanel(true,true);
}
/* s139：NPC 圖鑑不鎖內容——沒遇過也直接顯示 CG、本體
   與完整故事（不加怎麼遇到欄位，讓玩家自己從故事推測），
   遇過只多「已遇過」標記；
   市集未買維持陌生人剪影規則不變 */
const dexUnlocked=e=>!!e.unlocked||myOwnedSlimes.has(e.id)
  ||e.kind==="npc";
let dexFlipIn=false; /* 換選一隻才播翻轉進場，
   CG 載入／同隻重畫不重播 */
function equipSlime(id){
  if(id==="mude"||id==="laolai") return; /* NPC 不能選造型 */
  myLook=normalizeLook(Object.assign({},myLook,
    {slime:id,v:CREATURE_LOOK_V}));
  me.look=myLook;
  rebuildLook(me); renderOnline();
  slimePreloadLook(myLook);
  syncMemberProfile(); /* 身分證登入者：造型存回身分證 */
  if(ONLINE&&Net) Net.trackPresence();
  setExpression(me,"love",900); floatEmoji(me,"✨");
  previewHappy(); /* preview redraws every frame from myLook */
}
function buildStylePanel(keepListScroll,keepDetailScroll){
  updatePreviewSummary();
  const listCol=$("#styleListCol"), detailCol=$("#styleDetailCol");
  const listScroll=keepListScroll&&listCol?listCol.scrollTop:0;
  const detailScroll=keepDetailScroll&&detailCol
    ?detailCol.scrollTop:0;
  $$(".style-tab").forEach(t=>{
    const on=t.dataset.styleTab===styleTab;
    t.classList.toggle("sel",on);
    t.setAttribute("aria-selected",on?"true":"false");
  });
  const main=$("#styleDexMain"), world=$("#styleWorld");
  if(styleTab==="world"){
    dexStopParticles();
    main.hidden=true; world.hidden=false;
    world.innerHTML='<p class="dex-world-lead">'
      +esc(WORLD_STORY.lead)+"</p>"
      +WORLD_STORY.chapters.map(ch=>
        '<section class="dex-chapter"><h3><i data-lucide="'
        +ch.icon+'"></i>'+esc(ch.title)+"</h3>"
        +ch.body.map(p=>"<p>"+esc(p)+"</p>").join("")
        +"</section>").join("")
      +'<div class="dex-world-foot">'+esc(WORLD_STORY.foot)
      +"</div>";
    refreshIcons();
    return;
  }
  main.hidden=false; world.hidden=true;
  const curId=normalizeLook(myLook).slime;
  if(!styleSelId
      ||!DEX_ENTRIES.some(e=>e.id===styleSelId))
    styleSelId=curId;
  const opened=DEX_ENTRIES.filter(dexUnlocked).length;
  const list=DEX_ENTRIES.filter(e=>
    dexFilter==="all"||(dexFilter==="open")===dexUnlocked(e));
  const notice=SlimeAssets.status==="ready"?""
    :'<div class="slime-notice" role="status">'
    +(SlimeAssets.status==="error"
      ?"史萊姆素材還沒上傳或暫時抓不到，先選好喜歡的，素材到齊會自動換上。"
      :"史萊姆素材載入中…")
    +'<button type="button" class="slime-retry" id="slimeRetry">重新抓取</button></div>';
  $("#styleOpts").innerHTML=
    '<div class="dex-progress">'
    +'<span class="dex-progress-txt">已認識 '+opened+" / "
    +DEX_ENTRIES.length+"</span>"
    +'<span class="dex-bar" role="progressbar" aria-valuenow="'
    +opened+'" aria-valuemin="0" aria-valuemax="'
    +DEX_ENTRIES.length+'"><i style="width:'
    +Math.round(opened/DEX_ENTRIES.length*100)
    +'%"></i></span></div>'
    +'<div class="dex-filters style-filters">'
    +[["all","全部"],["open","已認識"],["locked","陌生人"]]
      .map(f=>'<button type="button" class="dex-chip'
        +(dexFilter===f[0]?" sel":"")
        +'" data-dex-filter="'+f[0]
        +'" aria-pressed="'+(dexFilter===f[0])+'">'
        +f[1]+"</button>").join("")
    +"</div>"+notice
    +'<div class="dex-grid style-dex-grid">'
    +list.map(e=>{
      const def=SLIMES[slimeIndex(e.id)]||null;
      const un=dexUnlocked(e);
      const spr=un?dexSpriteUrl(e.id):null;
      return '<button type="button" class="dex-cell'
        +(un?"":" locked")
        +(styleSelId===e.id?" sel":"")
        +'" data-dex-id="'+e.id
        +'" aria-pressed="'+(styleSelId===e.id)+'"'
        +' aria-label="'+dexNoTxt(e)+" "
        +(e.kind==="npc"?"NPC，":"")
        +(un?esc(e.name):"陌生人")+'">'
        +(e.kind==="npc"
          ?'<span class="dex-npc">NPC</span>':"")
        +(e.kind!=="npc"&&un&&curId===e.id
          ?'<span class="dex-using">使用中</span>':"")
        +(un
          ?(spr?'<img src="'+spr+'" alt="" draggable="false"'
              +' loading="lazy" decoding="async"'
              +' onerror="this.remove()">'
            :'<span class="dex-dot" style="background:'
              +(def?def.c:"#ccc")
              +'" aria-hidden="true"></span>')
          :dexSilhouette(e))
        +'<span class="dex-no">'+dexNoTxt(e)+"</span>"
        +'<span class="dex-name">'
        +(un?esc(e.name):"？？？")+"</span></button>";
    }).join("")
    +"</div>";
  const retry=$("#slimeRetry");
  if(retry) retry.onclick=()=>{ SFX.pop();
    loadSlimeManifest(true); };
  $$("#styleOpts [data-dex-filter]").forEach(b=>b.onclick=()=>{
    dexFilter=b.dataset.dexFilter; SFX.pop();
    buildStylePanel(false,true);
  });
  $$("#styleOpts [data-dex-id]").forEach(b=>b.onclick=()=>{
    const e=DEX_ENTRIES.find(x=>x.id===b.dataset.dexId);
    if(!e) return;
    dexFlipIn=styleSelId!==e.id;
    styleSelId=e.id;
    /* 選了換造型：已認識點下即換（即時同步給所有人），
       陌生人只看封印、不換。市集買到但本體素材還沒
       上架的（slimeEntry 查不到）先認識、看故事，
       不換造型免得場景變佔位圖，素材到齊自動可換。 */
    if(e.kind!=="npc"&&dexUnlocked(e)&&slimeEntry(e.id)
        &&normalizeLook(myLook).slime!==e.id)
      equipSlime(e.id);
    SFX.pop();
    buildStylePanel(true,false);
  });
  renderStyleDetail();
  refreshIcons();
  if(listCol) listCol.scrollTop=listScroll;
  if(detailCol) detailCol.scrollTop=detailScroll;
}
function renderStyleDetail(){
  const box=$("#styleDetail"); if(!box) return;
  const e=DEX_ENTRIES.find(x=>x.id===styleSelId)
    ||DEX_ENTRIES[0];
  const def=SLIMES[slimeIndex(e.id)]||null;
  const cur=normalizeLook(myLook).slime===e.id;
  const un=dexUnlocked(e);
  let fig="";
  if(!un){
    fig=dexCardFrame(e,null,
      dexSilhouette(e)+'<span class="dex-state">陌生人</span>',
      "？？？","封印中・等它抵達大廳",true);
  }else{
    const cg=dexCgUrl(e), spr=dexSpriteUrl(e.id);
    if(e.cg){
      /* 乾淨情境照一張滿版、不加外框、不疊編號／
         星星／名牌，圖片保護（見 dexLayeredCard） */
      fig=dexLayeredCard(e,def,cg);
    }else{
      const art=(spr?'<img class="dex-cg-sprite" draggable="false" src="'
            +spr+'" alt="'+esc(e.name)+'">'
          :'<span class="dex-dot" style="background:'
            +(def?def.c:"#ccc")+'" aria-hidden="true"></span>')
          +'<span class="dex-cg-wait">CG 卡製作中</span>';
      fig=dexCardFrame(e,def,art,e.name,e.origin,false);
    }
  }
  const flipCls=dexFlipIn?" dex-detail-flip":"";
  dexFlipIn=false;
  /* 會動的史萊姆實體節點先收回保管區，重畫後搬到
     CG 右邊、性格描述下方的插槽（節點搬移保留
     已綁的拖曳監聽） */
  const holder=$("#styleActions");
  const live=document.querySelector(".style-live");
  if(live&&holder) holder.appendChild(live);
  /* 詳情分上半／下半：上半左 CG、右編號名稱＋
     性格描述＋放大會動的史萊姆（無名字白框、
     無漸層底框）；下半發源地以下全部文字全幅
     排在 CG 下方（陌生人無下半部，見下方） */
  box.innerHTML='<div class="dex-detail style-detail'+flipCls
    +'"><div class="dex-detail-top">'
    +'<div class="dex-detail-fig">'+fig+"</div>"
    +'<div class="dex-detail-main"><h3><span class="dex-no">'
    +dexNoTxt(e)+"</span>"
    +(un?esc(e.name):"？？？")
    +(e.kind==="npc"
      ?' <span class="dex-npc-badge">NPC</span>':"")
    +"</h3>"
    +(un
      ?'<span class="dex-trait">'+esc(e.trait)+"</span>":"")
    +'<div class="style-actions-slot" id="styleActionsSlot"></div>'
    +"</div></div>"
    /* 陌生人下半部整個淺色文字區塊已拿掉（s126）：
       封印文、線索、市集價格行與底框佔位全移除，
       所有陌生人一致，版面收齊不留空白；
       已認識詳情文字照常 */
    +(un
      ?'<div class="dex-detail-bottom">'
        +dexField("發源地",e.origin)
        +(e.job?dexField("職業",e.job):"")
        +dexField("種族背景",e.story)
        +dexField("經歷",e.life)
        +dexField("性格",e.personality||e.trait)
        +dexField("喜好",e.likes)
        +dexField("恐懼",e.fears)
        +dexField("與其他史萊姆的關係",e.relations)
        +"</div>"
      :"")
    +"</div>";
  const slot=$("#styleActionsSlot");
  if(slot&&live) slot.appendChild(live);
  /* 右側本體標籤跟隨選取條目：陌生人只說剪影，
     不洩漏名稱；已認識才報該隻名字 */
  const pv=$("#stylePreview");
  if(pv) pv.setAttribute("aria-label",un
    ?e.name+"全身預覽，拖曳可左右轉向，點一下跳起來"
    :"陌生人剪影預覽，點一下跳起來");
  dexBindTilt();
  if(un&&e.cg) dexStartParticles(e,def);
  else dexStopParticles();
}
$("#styleBtn").onclick=()=>openStylePanel();
/* ================= 造型・圖鑑資料：世界故事＋史萊姆圖鑑 =================
   世界「聊聊界」：大廳是世界的心臟、個人房是每隻
   史萊姆的小窩。每隻史萊姆一筆 DEX_ENTRIES：編號、
   名稱、發源地、種族背景、經歷、性格、喜好、
   恐懼、與其他史萊姆的關係；角色種類 kind 三選一：
   free＝免費預設開通（已開發十隻，全員已認識）、
   npc＝NPC 史萊姆（No.21 姆德／No.22 老萊，只在
   場景互動、不能變造型、不進市集與召喚池，圖鑑
   標 NPC 且遇過才解鎖，見 app-npc.js）、
   shop＝市集付費開通（price 為金幣價、每帳號上限 1，
   買後市集消失、圖鑑變已認識；沒寫 price 的尚未
   上架；listed:false＝預設下架（s170 起 23–32 新十隻，
   後端目錄未讀到時也不進市集／召喚池，使用者在
   管理員後台上架後以後端 active 為準）；市集新角色
   從 No.23 接著編）。已認識
   （unlocked、市集買到或遇過 NPC）顯示
   CG 卡（定版呈現：每隻只上一張乾淨 CG 情境照，
   擬人化像素風、參考經歷、滿版 1408×1760，
   情境照本身沒有星星／編號／名稱、不做其他圖；
   不加外框，情境照滿版貼齊四邊，卡面不疊編號／
   星星／名牌（名稱與編號在詳情文字欄呈現），
   只留程式呈現動效，十隻共用同一套。素材同站
   assets/slime/cg/*.webp.txt（base64 文字），
   換圖記得 cg 路徑加 ?v= 版本戳繞快取），未開通
   只顯示黑剪影＋編號＋線索，名稱與
   故事封印。新增史萊姆往清單加一筆、開通改
   unlocked:true 並補 cg 路徑即可。 */
const WORLD_STORY={
  lead:"這裡是聊聊界——一個由話語、笑聲與果凍凝結而成的世界。大廳的暖爐從不熄滅，個人房的窗外四季輪轉，而每一隻史萊姆的身體裡，都裝著它出生那片土地的風景。",
  chapters:[
    {icon:"sparkles",title:"世界的誕生",body:[
      "很久以前，聊聊界只是一片安靜的霧。直到第一句「你好」在霧裡響起，聲音沒有散掉，反而凝成一顆顆透明的果凍——那就是最初的史萊姆。它們把聽見的情緒、看見的風景都收進身體裡：住在湖邊的變成水色，守著火種的染上橙紅，睡在星空下的把銀河裝進肚子。",
      "從此，聊聊界的每一寸土地都有了自己的史萊姆族群。身體裡的顏色與花紋，就是它們的故鄉地圖。"]},
    {icon:"flame",title:"大廳：世界的心臟",body:[
      "所有道路的交會處，蓋著一間大客廳，大家叫它大廳。壁爐裡的火種由火史萊姆一族世代守護，沙發、地毯與長桌是土史萊姆用陶土一點一點捏出來的。無論來自哪個族群，史萊姆們都喜歡擠在這裡聊天、打鬧、互相巴頭——因為只要大廳還熱鬧，聊聊界的心臟就還在跳。",
      "來到基地的旅人會領到一張身分證，選一隻已開通的史萊姆姿態住下。暱稱、造型與狀態都綁在那張證上，換到哪台電腦，回到大廳都還是同一個自己。"]},
    {icon:"house",title:"個人房：每隻史萊姆的小窩",body:[
      "大廳後方連著一條長長的走廊，走廊兩側是一間間小窩——那是個人房。每間小窩的門牌都綁著主人的身分證，裡面有拼布棉被、軟枕頭與一扇看得見四季的窗。累了就回小窩休息，想念大家了就推門回大廳；去別人的小窩作客，也是一種打招呼的方式。"]},
    {icon:"clock",title:"四季輪轉：世界的呼吸",body:[
      "聊聊界的時間走得比外面快：每十分鐘，世界就輕輕呼吸一次，景色依序換成夏日、夏夜、冬日、冬夜，全界同步，誰都不能偷跑。窗外的雪、壁爐的火、午後的陽光都跟著輪轉——所以在大廳待上一個下午，就像陪這個世界過完了一整年。"]},
    {icon:"book-open",title:"圖鑑與尚未抵達的族群",body:[
      "星空史萊姆負責編纂這本圖鑑。目前已有十個族群免費開通、旅人可以直接選它們的姿態；另外十個族群在市集裡等著被認識，用金幣就能把牠們接回大廳。編號 21 與 22 留給兩位只在特定時刻現身的訪客——他們不賣、不抽、不能變成造型，圖鑑裡看得到他們的故事，至於何時何地碰面，就靠旅人自己從故事裡推測了；23 到 32 號是自然界、元素與概念凝結的新族群，各自守著一份工作，剪影已經先抵達圖鑑，等市集開門那天再正式見面。更遠的地方還有許多族群正在路上：它們的身影先以黑剪影出現在圖鑑裡，名字與故事被星塵封印著。等它們抵達大廳的那天，剪影會染上顏色，封印的故事也會一頁一頁揭曉。"]},
  ],
  foot:"圖鑑收錄進度會隨著新族群開通慢慢增加。下一隻抵達大廳的，會是誰呢？",
};
const DEX_ENTRIES=[
 {no:1,id:"water",name:"水史萊姆",kind:"free",unlocked:true,trait:"溫和包容・天生的調解者",
  origin:"泉源湖・湖心泉眼",cg:"assets/slime/cg/water.webp.txt?v=20261220s103",stars:3,layered:true,
  story:"水族誕生在聊聊界最清澈的泉源湖。湖心泉眼日夜湧出帶著笑聲的泉水，第一隻水史萊姆就是在泉眼邊凝結成形的，身體裡至今還留著一小圈不停轉動的漩渦。",
  life:"它是第一隻抵達大廳的史萊姆，還幫忙把大廳的水杯一杯杯斟滿。後來每有新族群來到基地，都是它先遞上一杯水、聽對方把話說完，再慢慢介紹大家認識。",
  likes:"泡在溫水裡發呆、聽雨聲、幫大家倒茶",
  fears:"身體被曬到乾掉、大家吵架時被夾在中間",
  relations:"與冰史萊姆是同源的遠親；最照顧怕熱的火史萊姆，夏天總替它留一杯涼水。"},
 {no:2,id:"fire",name:"火史萊姆",kind:"free",unlocked:true,trait:"熱情直率・行動派",
  origin:"暖爐小屋・熔心山腳的壁爐邊",cg:"assets/slime/cg/fire.webp.txt?v=20261220s103",stars:3,layered:true,
  story:"火族守著聊聊界最古老的一顆火種，住在熔心山腳的暖爐小屋。屋裡的壁爐從世界誕生那天起就沒有熄過，大廳壁爐裡的火，正是從這裡分出去的。",
  life:"小時候它太興奮，把小屋的窗簾燒出一個洞，被長老罰守壁爐一整年。守著守著，它學會了控制火候，現在大廳冬天最暖的那個位置，都是它提前去烘熱的。",
  likes:"烤棉花糖、冬天窩在壁爐邊、熱鬧的聚會",
  fears:"被水潑到、火種熄滅、冷場",
  relations:"和水史萊姆是吵不散的好友；把冰史萊姆當需要保護的弟弟，總怕它融化。"},
 {no:3,id:"leaf",name:"葉史萊姆",kind:"free",unlocked:true,trait:"好奇心旺盛・樂天派",
  origin:"芽芽溪谷・林間小溪邊",cg:"assets/slime/cg/leaf.webp.txt?v=20261220s103",stars:3,layered:true,
  story:"葉族誕生在芽芽溪谷的林間小溪邊。春天第一片新芽落進溪水，與果凍凝在一起，長成了頭頂冒著小芽的葉史萊姆，身體裡封存著整片森林的綠。",
  life:"它曾沿著溪流一路漂流到大廳，途中收集了三十七種葉子。現在它負責照顧大廳的盆栽，每片新葉子冒出來，它都要拉著大家一起看。",
  likes:"曬太陽、收集形狀特別的葉子、下雨後的泥土味",
  fears:"被蟲咬、秋天掉光頭頂的芽、太久沒曬太陽",
  relations:"森林史萊姆是它的表親，兩隻常一起研究植物；和土史萊姆是種花搭檔。"},
 {no:4,id:"angel",name:"天使史萊姆",kind:"free",unlocked:true,trait:"溫柔體貼・有點迷糊",
  origin:"雲端宮殿・晨光雲海之上",cg:"assets/slime/cg/angel.webp.txt?v=20261220s103",stars:5,layered:true,
  story:"天使族住在聊聊界最高的雲端宮殿，晨光每天先照到它們的羽毛。傳說只要有人在大廳裡難過，雲端就會飄下一根羽毛，落在那個人肩上。",
  life:"它本來負責在雲端敲晨鐘，卻常常睡過頭，把晨光敲成午光。後來它自願下凡住進大廳，說這樣比較不會錯過大家需要安慰的時候。",
  likes:"羽毛枕頭、熱牛奶、聽別人說心事",
  fears:"打雷、翅膀被弄濕、有人哭卻找不到人安慰",
  relations:"和暗黑史萊姆是意外的知己，一個管白天、一個管夜晚；星空史萊姆常請它幫忙整理圖鑑。她的小本子裡有一頁寫著：門口老萊欠的不是錢，是有人陪他賭一把的熱鬧。"},
 {no:5,id:"dark",name:"暗黑史萊姆",kind:"free",unlocked:true,trait:"安靜害羞・外冷內熱",
  origin:"夜幕森林・影子井邊",cg:"assets/slime/cg/dark.webp.txt?v=20261220s103",stars:4,layered:true,
  story:"暗黑族誕生在夜幕森林深處的影子井。井裡收藏著聊聊界所有的影子與夢，暗黑史萊姆的身體因此染上深紫，還閃著一點一點的夢的碎片。",
  life:"它一度怕大家討厭黑暗，躲在森林裡不敢來大廳。直到天使史萊姆帶著一盞小燈去找它，說「沒有夜晚，星星就看不見了」，它才第一次走進大廳，坐在最角落的沙發上。",
  likes:"深夜的安靜、收集大家的夢、紫色的東西",
  fears:"被誤會成壞人、太刺眼的燈光、影子井乾掉",
  relations:"天使史萊姆是它最信任的朋友；和星空史萊姆常一起守夜看星星。影井邊還有個夜行的小親戚，總戴著眼罩在冬夜亂跑，他教過對方藏身，卻沒教會對方安靜。"},
 {no:6,id:"earth",name:"土史萊姆",kind:"free",unlocked:true,trait:"穩重可靠・慢工出細活",
  origin:"陶土高原・窯燒村",cg:"assets/slime/cg/earth.webp.txt?v=20261220s103",stars:3,layered:true,
  story:"土族住在陶土高原的窯燒村，全村的房子、杯子與花盆都是它們用身體的陶土捏出來的。大廳的地板與長桌，也出自土族工匠之手。",
  life:"它花了三年捏出一張不會搖晃的長桌，搬進大廳那天，全大廳的史萊姆都趴在桌上吃了一頓飯。它說自己不擅長說話，但桌子會替它招待大家。",
  likes:"捏陶、聞新燒好的陶器味、把東西修好",
  fears:"地震把作品震碎、被催促、雨天變得太軟",
  relations:"葉史萊姆的花盆都由它燒製；和雷電史萊姆一慢一快，卻意外合拍。高原茶攤邊有位奶茶棕的老鄰居，披肩上的補丁有一塊就是它縫的。"},
 {no:7,id:"ice",name:"冰史萊姆",kind:"free",unlocked:true,trait:"冷靜淡定・冷笑話高手",
  origin:"霜晶湖・冬眠冰窟",cg:"assets/slime/cg/ice.webp.txt?v=20261220s103",stars:4,layered:true,
  story:"冰族誕生在霜晶湖底的冬眠冰窟，湖面終年結著一層透明的冰，冰下封存著聊聊界最古老的冬天。冰史萊姆的身體裡，至今還飄著那年冬天的雪。",
  life:"它在大廳最受歡迎的時刻是夏天——大家排隊貼著它降溫，它就一邊冒冷氣一邊講冷笑話。冬天它反而最怕冷，總是第一個躲進個人房的棉被裡。",
  likes:"刨冰、冷笑話、把飲料冰到剛剛好",
  fears:"融化、被火史萊姆熱情擁抱太久、夏天停電",
  relations:"水史萊姆的遠親；火史萊姆總想保護它，它總說自己沒那麼脆弱。"},
 {no:8,id:"lightning",name:"雷電史萊姆",kind:"free",unlocked:true,trait:"急性子・精力充沛",
  origin:"雷鳴平原・避雷針塔",cg:"assets/slime/cg/lightning.webp.txt?v=20261220s103",stars:4,layered:true,
  story:"雷電族誕生在雷鳴平原最高的避雷針塔尖。每一道閃電劈下來，就有一隻雷電史萊姆在塔尖凝結成形，身體裡還留著劈啪作響的電光。",
  life:"它是聊聊界最快的信差，負責把大廳的消息送到各族群。有一次它跑太快，把「開飯了」聽成「開戰了」，嚇得全大廳躲進個人房——從此它學會先聽完再出發。",
  likes:"賽跑、閃電、把事情一口氣做完",
  fears:"被要求慢慢來、電池沒電、打雷時被當成避雷針",
  relations:"土史萊姆是它的煞車，總提醒它慢一點；和星空史萊姆比賽誰先數完星星。"},
 {no:9,id:"forest",name:"森林史萊姆",kind:"free",unlocked:true,trait:"沉穩療癒・植物學家",
  origin:"千年森・螢火樹洞",cg:"assets/slime/cg/forest.webp.txt?v=20261220s103",stars:4,layered:true,
  story:"森林族住在千年森最老的那棵樹的樹洞裡，夜裡螢火蟲會繞著它們飛。森林史萊姆身上的小花會隨心情開合，開心時整片身體都開滿花。",
  life:"它走遍聊聊界記錄每一種植物，筆記厚得能當枕頭。來到大廳後，它把窗邊佈置成小森林，讓想家的史萊姆可以坐在那裡聞聞樹的味道。",
  likes:"螢火蟲、雨後的森林、替植物取名字",
  fears:"森林火災、身上的花謝掉、太吵的地方",
  relations:"葉史萊姆的表親，負責教它認植物；暗黑史萊姆常去它的樹洞躲清靜。"},
 {no:10,id:"galaxy",name:"星空史萊姆",kind:"free",unlocked:true,trait:"博學浪漫・圖鑑編纂者",
  origin:"星塵天文台・銀河屋頂",cg:"assets/slime/cg/galaxy.webp.txt?v=20261220s103",stars:5,layered:true,
  story:"星空族誕生在星塵天文台的銀河屋頂上，身體裡裝著一整條銀河。聊聊界的夜空有幾顆星，它們的身體裡就閃著幾點光。",
  life:"它自願擔任圖鑑的編纂者，跑遍各族群記錄故事與發源地。未開通族群的剪影，就是它先用星塵描下來、等對方抵達再補上顏色的。",
  likes:"觀星、寫圖鑑、收集流星許的願",
  fears:"圖鑑被弄濕、星星被雲遮住太久、故事被遺忘",
  relations:"和暗黑史萊姆一起守夜；天使史萊姆是它的圖鑑助理，負責貼羽毛書籤。編號 21 與 22 它早早就留好了位置，只寫了「訪客」兩個字，說等大家親自遇見再補上名字。"},
];
DEX_ENTRIES.push(
 /* 11–20 市集史萊姆（s114 上架，登記表定版）：
    種類 shop、每帳號上限 1、s115 依主人定價表
    （月110／日115／櫻120／雪95／虹90／晶95／
    熔95／鋼90／珠100／紅105 金幣），
    CG 與本體七表情已入站，買後圖鑑變已認識、
    可換造型（靜態本體＋程式呼吸彈跳粒子）。 */
 {no:11,id:"moon",price:110,shopColor:"#8B7FD4",name:"月亮史萊姆",kind:"shop",unlocked:false,shape:[74,80,6],clue:"夜裡湖面上最亮的那個倒影，好像會自己移動。",
  trait:"安靜溫柔・夜貓子",origin:"月眠丘・守夜燈塔",cg:"assets/slime/cg/moon.webp.txt?v=20261220s114",stars:4,layered:true,
  story:"月族誕生於聊聊界第一個夜晚，身體裝著月光，世代輪流守夜，讓夜裡迷路的話語找到回家的路。",
  life:"它提著月燈巡邏了一整年，有次在霧裡聽見有人哭，循著聲音把對方帶回大廳，從此燈永遠多留一盞給晚歸的人。",
  likes:"熱牛奶、數星星、聽睡前故事",
  fears:"強光直射、被吵醒、燈熄掉",
  relations:"和星空史萊姆比賽誰先數完星星；暗黑史萊姆是它的夜班搭檔；和太陽史萊姆約好一起看日出。冬夜若看見窗邊有紅圍巾一閃，那是它替某位怪盜留的月光路標。"},
 {no:12,id:"sun",price:115,shopColor:"#F2B33D",name:"太陽史萊姆",kind:"shop",unlocked:false,shape:[80,78,0],clue:"向日葵鐘塔的鐘聲響起時，山丘那頭亮得睜不開眼。",
  trait:"元氣開朗・急性子",origin:"晨光坡・日出鐘塔",cg:"assets/slime/cg/sun.webp.txt?v=20261220s114",stars:4,layered:true,
  story:"太陽族是聊聊界第一道晨光凝成的，負責每天把雲朵推開，讓大廳的窗戶亮起來。",
  life:"它曾經睡過頭讓聊聊界多黑了半天，被大家笑了一年；從此它提前一小時起床，先去廚房幫火史萊姆熱早餐。",
  likes:"曬太陽、早餐、大家說早安",
  fears:"陰天太久、睡過頭、冷場",
  relations:"和月亮史萊姆交接班時總要擊掌；火史萊姆是它的早餐搭檔；和彩虹史萊姆比賽誰先叫醒大家。每到整點和半點，它總會往門口看一眼，說那是老萊該出現討生活的鐘聲。"},
 {no:13,id:"sakura",price:120,shopColor:"#F2A0B5",name:"櫻花史萊姆",kind:"shop",unlocked:false,shape:[76,74,-7],clue:"櫻吹雪的庭院裡，花瓣落下的地方有個粉紅色的影子。",
  trait:"浪漫隨和・愛分享",origin:"櫻吹谷・花瓣茶亭",cg:"assets/slime/cg/sakura.webp.txt?v=20261220s114",stars:3,layered:true,
  story:"櫻花族生於春風第一次吹過聊聊界的那天，花瓣落在誰身上，誰那天就會有好事。",
  life:"它在茶亭接花瓣泡茶，有次花瓣全被風吹進大廳，大家在花雨裡聊了一下午，它說那是最好的營業日。",
  likes:"花瓣茶、春風、野餐",
  fears:"花期太短、狂風、茶涼掉",
  relations:"葉史萊姆幫它收集落花；森林史萊姆的古樹是它最愛的茶亭屋頂；和珍珠史萊姆約好明年一起賞花。"},
 {no:14,id:"snow",price:95,shopColor:"#7FB8D9",name:"雪史萊姆",kind:"shop",unlocked:false,shape:[82,70,0],clue:"雪球村的雪人廣場上，有個雪人會自己滾來滾去。",
  trait:"靦腆體貼・慢熱",origin:"雪原驛站・暖湯小屋",cg:"assets/slime/cg/snow.webp.txt?v=20261220s114",stars:3,layered:true,
  story:"雪族是冬天第一場雪的結晶，身體裡藏著安靜的白色，說話總是輕輕的。",
  life:"它堆的小雪人曾經在大廳門口站了一整冬，每天給進門的人遞暖湯；雪人融化那天，它把圍巾收好說明年見。",
  likes:"暖湯、圍巾、安靜的雪夜",
  fears:"暖爐太近、被大聲喊、融化",
  relations:"冰史萊姆是它的冷笑話聽眾；火史萊姆總把暖湯熱好等它；和鋼鐵史萊姆一起堆過最大的雪人。它說冬夜的雪最適合藏腳印，所以某位戴小禮帽的訪客總挑她值班的夜晚出門。"},
 {no:15,id:"rainbow",price:90,shopColor:"#E88BB0",name:"彩虹史萊姆",kind:"shop",unlocked:false,shape:[78,76,5],clue:"雨停之後，彩虹橋的盡頭好像站著誰。",
  trait:"樂觀夢幻・愛驚喜",origin:"雨後橋・七色拱門",cg:"assets/slime/cg/rainbow.webp.txt?v=20261220s114",stars:5,layered:true,
  story:"彩虹族只在雨停的那一刻誕生，身體裡裝著七種顏色的約定，出現代表壞天氣結束了。",
  life:"它架的彩虹橋曾經讓迷路的雲朵回家，有次橋的一端落在個人房窗外，屋主一開窗就笑出來，它說那是它最得意的作品。",
  likes:"雨後、許願、大家抬頭看它",
  fears:"雨下不停、被當成幻覺、顏色變淡",
  relations:"水史萊姆下雨時它就在旁邊等放晴；太陽史萊姆是它的開場搭檔；和月亮史萊姆約好在橋的另一端見面。"},
 {no:16,id:"crystal",price:95,shopColor:"#4FB8A5",name:"水晶史萊姆",kind:"shop",unlocked:false,shape:[68,84,0],clue:"水晶洞窟深處，有塊水晶會隨著歌聲發亮。",
  trait:"通透敏銳・話不多",origin:"晶洞深處・透光礦道",cg:"assets/slime/cg/crystal.webp.txt?v=20261220s114",stars:4,layered:true,
  story:"水晶族在地底慢慢長大，身體透明能折射光，聽得見石頭說話。",
  life:"它擦亮礦道裡的水晶當路燈，有次燈光照出藏了很久的舊信，信的主人哭著笑說終於找到了。",
  likes:"擦亮自己、安靜礦道、折射彩光",
  fears:"被敲碎、灰塵、強烈震動",
  relations:"土史萊姆帶它認識每一條礦道；星空史萊姆說它像地底的星星；和紅寶石史萊姆一起守護最亮的那顆晶。"},
 {no:17,id:"magma",price:95,shopColor:"#C0392B",name:"熔岩史萊姆",kind:"shop",unlocked:false,shape:[84,68,-4],clue:"熔岩河的渡口邊，黑曜石上坐著一個慢慢流動的身影。",
  trait:"沉穩可靠・外熱內冷靜",origin:"熔心山腳・地底鍛造場",cg:"assets/slime/cg/magma.webp.txt?v=20261220s114",stars:4,layered:true,
  story:"熔岩族流淌在聊聊界地底，身體裡是慢慢流動的火，溫度高但性子沉穩。",
  life:"它在鍛造場修補大廳壁爐的鐵器，有次火候太旺把鍋子燒紅，火史萊姆在旁邊喊加油，它從此學會慢慢來。",
  likes:"鍛造、熱湯、慢慢流動",
  fears:"突然遇水、被催促、冷卻凝固",
  relations:"火史萊姆是它的鍛造學徒；土史萊姆供它最好的礦石；和雪史萊姆比賽誰的溫度先降下來。"},
 {no:18,id:"steel",price:90,shopColor:"#5D8AA8",name:"鋼鐵史萊姆",kind:"shop",unlocked:false,shape:[72,72,0],clue:"齒輪街的工坊裡，有個鐵灰色的身影在幫忙打鐵。",
  trait:"認真踏實・愛修理",origin:"鐵匠街・修繕工坊",cg:"assets/slime/cg/steel.webp.txt?v=20261220s114",stars:3,layered:true,
  story:"鋼鐵族是工坊裡第一塊被敲醒的鐵，身體硬邦邦，心卻最軟，見不得東西壞掉沒人修。",
  life:"它修理大廳門鉸鏈修了一整天，門開關不再吱呀叫那刻，它坐在門檻上笑說這是最好聽的聲音。",
  likes:"工具、修好的東西、整齊的工坊",
  fears:"生鏽、螺絲遺失、東西被丟棄",
  relations:"土史萊姆的農具都歸它保養；熔岩史萊姆供它好鋼材；和水晶史萊姆一起修過最難的鐘。門口那位老乞丐的破碗和拐杖尖，他修過不下十次，每次都收一聲謝謝當工錢。"},
 {no:19,id:"pearl",price:100,shopColor:"#D9B98A",name:"珍珠史萊姆",kind:"shop",unlocked:false,shape:[70,72,3],clue:"珍珠貝灣的退潮時分，貝殼裡閃著溫潤的光。",
  trait:"優雅溫潤・愛美",origin:"貝殼灣・珍珠門簾屋",cg:"assets/slime/cg/pearl.webp.txt?v=20261220s114",stars:4,layered:true,
  story:"珍珠族在海邊的貝殼裡睡了很久才醒來，身體帶著海的溫潤光澤，說話像海浪一樣柔。",
  life:"它撿珍珠串成門簾掛在大廳入口，風吹過時叮叮響，有人說那是聊聊基地最好聽的門鈴。",
  likes:"海浪聲、串珠、月光下的海",
  fears:"沙子磨傷、珍珠遺失、乾旱",
  relations:"水史萊姆帶它去最清澈的海灣；月亮史萊姆的月光是它最愛的照明；和櫻花史萊姆約好交換最圓的珍珠。"},
 {no:20,id:"ruby",price:105,shopColor:"#C0395A",name:"紅寶石史萊姆",kind:"shop",unlocked:false,shape:[66,80,-5],clue:"紅寶石礦坑的深處，有顆寶石在黑暗裡自己發光。",
  trait:"勇敢耀眼・領導氣質",origin:"紅晶礦坑・寶石燈塔",cg:"assets/slime/cg/ruby.webp.txt?v=20261220s114",stars:5,layered:true,
  story:"紅寶石族是礦坑最深處的紅色心跳，身體裡的光能照亮最黑的通道，世代守護地底的路。",
  life:"它提著寶石燈帶迷路的礦工回家，有次燈光照出一條沒人走過的新通道，通道盡頭開滿了地底的花。",
  likes:"照亮別人、探險、被需要的感覺",
  fears:"光被遮住、通道坍塌、孤單",
  relations:"水晶史萊姆是它的礦道搭檔；暗黑史萊姆說它的光不刺眼；和熔岩史萊姆一起守護礦坑最深處的秘密。"},
  /* 21–22 NPC（s138）：不能選造型、不進市集與召喚池；
     圖鑑標 NPC，沒遇過也直接顯示 CG、本體與完整故事（不寫怎麼遇到，讓玩家從故事推測），遇過加已遇過標記。 */
  {no:21,id:"mude",name:"怪盜姆德",stars:5,kind:"npc",
   unlocked:false,shape:[72,84,-4],clue:"冬夜的窗邊，紅圍巾與小禮帽的影子一閃而過。",
   trait:"狡黠又守信的冬夜訪客",
   origin:"夜幕森林・影井邊",
   story:"夜幕森林的影井邊住著一支「夜行族」：冬夜的霜氣與月光在井口凝結成深紫黑的身體，紅圍巾是族人走夜路的路標，免得在雪地裡迷失。夜行族相信，鎖上的門不是拒絕，而是主人把重要的東西託付給夜晚；他們的職責是替熟睡的人檢查窗縫、壁爐的火星與棉被的邊角。姆德把這份職責穿成了怪盜的行頭——眼罩、小禮帽、歪戴的帽簷，全是他自己挑的戲服。",
   life:"小時候姆德在雪夜裡迷了路，凍得身體都結了霜，是一間鎖著門的小木屋救了他：屋主聽見窗外細細的敲擊聲，開窗遞出一杯熱牛奶，還把他抱到壁爐邊烘圍巾。從那晚起他立下怪盜守則——專挑鎖著的房間巡夜，因為鎖得越牢，代表主人越珍惜安穩，也越容易忘記窗縫；他只「偷」一點被發現前的安靜、壁爐的暖和月光的影子，從不拿走任何東西。他的身體由冬夜霜氣凝成，在溫暖的房裡只能維持四分鐘，霜層一融就得回雪地重新凝結，所以冬夜一到他便準時出現在某間房裡，四分鐘後消失。若被主人或客人正面抓獲，守則規定必須認帳：他隨身帶著道歉袋，裡面有邀請新朋友進門的召喚券、零用金幣，和一點一點存滿的小型金幣罐，依驚嚇程度賠上一份，然後只對抓到他的人消失——其他還沒抓到他的人，仍有機會親手逮住這位怪盜。",
   personality:"狡黠、愛面子、嘴硬心軟，說話像在演舞台劇，卻比誰都守信。被抓到時先狡辯三句，第四句一定認帳道歉。",
   likes:"月光、鎖扣上的喀噠聲、熱牛奶、拼布棉被、紅圍巾、被誇身手好",
   fears:"被當成真的賊、強光照臉、圍巾勾到窗框、道歉袋空空、老萊提起舊債",
   relations:"與乞丐老萊是老搭檔也是舊債主，兩人一見面就鬥嘴；暗黑史萊姆是影子井邊的親戚，教他藏身卻嫌他太吵；月亮史萊姆替他在冬夜留月光路標；雪史萊姆值班的雪夜最適合藏腳印；星空史萊姆早早替他留了 21 號的位置。",
   encounter:"冬夜時段開始，每間有人在的個人房有 20% 機率出現 4 分鐘（房間上鎖也進得去）。右鍵點他選「抓獲」，每人每次出現限一次，他會留下道歉禮物後對你消失。",
   cg:"assets/slime/cg/mude.webp.txt?v=20261220s138",layered:true},
  {no:22,id:"laolai",name:"乞丐老萊",stars:4,kind:"npc",
   unlocked:false,shape:[82,72,3],clue:"大廳門口的燈下，破碗與骰子聲若隱若現。",
   trait:"可憐又狡猾的門口賭徒",
   origin:"陶土高原・茶攤門檻",
   story:"陶土高原的茶攤與大廳門檻邊，住著一支「守門檻族」：奶茶棕的身體吸飽了茶攤蒸氣、泥土與金幣的光澤，披肩上的每一塊補丁都是一次受人幫助的紀錄，鬍子紋是茶沫與歲月留下的痕跡。守門檻族相信門檻是命運轉彎的地方，他們替晚歸的人留一盞燈，也在門口聽遍所有人的運氣故事。老萊是這一族最出名的老面孔，破碗、拐杖、骰子盅從不離身。",
   life:"年輕時老萊是市集骰子攤的學徒，曾一夜贏下一罐金幣，夢想買件新披肩，卻貪心再賭，把金幣、披肩錢、連自己的碗都輸了個精光。攤主沒有趕他走，只教他兩條規矩：賭之前把輸贏說清楚，輸了絕不賴帳。從此老萊流浪到大廳門口討生活——每到整點與半點，鐘聲、換班與人潮經過門檻，他便有機會出來坐三分鐘，行乞兼邀人賭一把；來不來要看天氣、人潮，還有茶攤老闆今天有沒有趕他，所以四分之一機率見得到他。他開的局是十枚金幣：大多時候他贏走十枚當生活費，嘴上還裝可憐；偶爾他會把補丁裡藏的幸運金幣一次賠出五十枚，說那是還「好運債」。沒本錢的人他絕不賒帳，因為賒帳害人的教訓，他年輕時已經學乖了。",
   personality:"裝可憐又狡猾，嘴甜、愛面子、守信用。贏了你的十枚會裝得比你還可憐，賠出五十枚時反而得意洋洋。",
   likes:"熱茶、骰子聲、門口的燈、補丁、聽人說運氣故事、金幣的叮噹聲",
   fears:"賒帳欠債、被趕走、破碗摔碎、被所有人忽略、姆德拆穿他藏金幣的地方",
   relations:"與怪盜姆德是老搭檔也是舊債主，姆德的道歉袋有一半是被他逼出來的；土史萊姆替他縫過披肩補丁；鋼史萊姆修過他的破碗與拐杖尖，只收一聲謝謝；天使史萊姆在小本子上記著他欠的不是錢，是熱鬧；太陽史萊姆說整點與半點的鐘聲，就是老萊該出現的訊號。",
   encounter:"每小時整點與半點（:00／:30）有 25% 機率出現在大廳 3 分鐘。右鍵點他選「賭博」，每人每次出現限一次：90% 輸掉 10 金幣、10% 贏得 50 金幣；金幣不足 10 不能賭，他也不賒帳。",
   cg:"assets/slime/cg/laolai.webp.txt?v=20261220s138",layered:true},
 /* 23–32 自然界・元素・概念型（s170 進站、預設下架）：
    CG 與裝扮型本體七表情已入站，圖鑑先有編號與剪影，
    市集 listed:false 下架、價格 100 金幣佔位，使用者
    自己在管理員後台上架改價；下架期間買不到、召喚
    抽不到，未擁有只看剪影＋？？？。 */
 {no:23,id:"wind",price:100,listed:false,shopColor:"#2A9D8F",name:"風史萊姆",kind:"shop",unlocked:false,shape:[76,74,7],clue:"風鈴塔樓的鈴沒風也響，好像有人剛從高處經過。",
  trait:"自由爽朗・坐不住",job:"信使・引路人",origin:"風的驛站・信使站房與風鈴塔樓",cg:"assets/slime/cg/wind.webp.txt?v=20261222s175",stars:3,layered:true,
  story:"自然界元素族，第一陣穿過高原的風凝結而成，身體透明帶著流動紋，走到哪裡都像帶著一陣清風。",
  life:"她在風口替旅行者指路，把遠方的消息吹進基地；雷電信差跑的那條路線，是她先吹開的。",
  personality:"自由爽朗、坐不住，說話像風一樣快，笑聲先到、人後到。",
  likes:"高處、遠方消息、吹動風鈴",fears:"完全靜止的空氣",
  relations:"雷電史萊姆的前輩，路線是她吹開的；和聲音史萊姆是傳話搭檔。"},
 {no:24,id:"rain",price:100,listed:false,shopColor:"#5D8AA8",name:"雨史萊姆",kind:"shop",unlocked:false,shape:[74,78,-3],clue:"雨棚長廊下有人捧著熱湯，雨聲裡好像有人在陪你哭。",
  trait:"溫柔包容・愛哭也愛笑",job:"療癒師・聽雨人",origin:"雲下小鎮療癒所・雨棚長廊與橋屋",cg:"assets/slime/cg/rain.webp.txt?v=20261222s175",stars:3,layered:true,
  story:"自然界元素族，第一場讓人安心哭出來的雨凝結而成，身體帶著細細的雨絲紋。",
  life:"她在小鎮屋簷下陪人聽雨，把難過一點一點沖淡；雨停之後，她把天空交給彩虹。",
  personality:"溫柔包容、愛哭也愛笑，陪人難過時從不催人好起來。",
  likes:"屋簷雨聲、熱湯",fears:"乾旱、被嫌麻煩",
  relations:"水史萊姆的親戚；彩虹史萊姆的搭檔，雨停就換她上場。"},
 {no:25,id:"fog",price:100,listed:false,shopColor:"#9B8EC4",name:"霧史萊姆",kind:"shop",unlocked:false,shape:[84,68,0],clue:"湖畔霧鐘樓的鐘聲悶悶的，清晨的湖面白得像有人在鋪棉被。",
  trait:"安靜神秘・體貼",job:"守霧人・引夢前哨",origin:"霧之谷守霧塔・湖畔霧鐘樓",cg:"assets/slime/cg/fog.webp.txt?v=20261222s175",stars:3,layered:true,
  story:"自然界元素族，清晨湖面霧氣凝結而成，身體乳白半透明，邊緣總是輕輕散開。",
  life:"她在湖畔把太刺眼的清晨包柔，讓早起的人慢慢醒來；影子井口那層霧，是她留的。",
  personality:"安靜神秘、體貼，話不多，但總在你需要安靜的時候出現。",
  likes:"清晨、湖面、安靜",fears:"強風吹散自己",
  relations:"風史萊姆的冤家、暗黑史萊姆的鄰居、晨光史萊姆的搭檔。"},
 {no:26,id:"dawn",price:100,listed:false,shopColor:"#E8A93D",name:"晨光史萊姆",kind:"shop",unlocked:false,shape:[76,76,0],clue:"報曉鐘塔的鐘還沒敲，塔頂已經先亮起一小團奶金色的光。",
  trait:"元氣溫柔・守時",job:"報曉者・晨鐘守護",origin:"晨光坡報曉鐘塔・晨鐘樓",cg:"assets/slime/cg/dawn.webp.txt?v=20261222s175",stars:4,layered:true,
  story:"天象時刻族，世界第一道晨光凝結而成，身體奶金透明，像把日出前最溫柔的那一刻裝進了果凍裡。",
  life:"她每天在太陽交班前先亮起來，叫醒睡過頭的人；太陽的早餐，是她先熱的。",
  personality:"元氣溫柔、守時，叫人起床的聲音永遠比鬧鐘好聽。",
  likes:"日出、早餐香",fears:"睡過頭、陰天",
  relations:"太陽史萊姆的妹妹、月亮史萊姆交班的見證人、天使史萊姆的晨鐘搭檔。"},
 {no:27,id:"dusk",price:100,listed:false,shopColor:"#D96C5F",name:"黃昏史萊姆",kind:"shop",unlocked:false,shape:[78,74,-5],clue:"歸途驛站的燈塔剛亮，送行長廊盡頭有抹橘粉色的光在等晚歸的人。",
  trait:"溫柔感傷・可靠",job:"歸途嚮導・送行者",origin:"黃昏海岸歸途驛站・燈塔與送行長廊",cg:"assets/slime/cg/dusk.webp.txt?v=20261222s175",stars:4,layered:true,
  story:"天象時刻族，最後一道暖色夕光凝結而成，身體是橘粉漸層，像天空捨不得收走的那抹顏色。",
  life:"她在海岸送歸鳥回家，把晚歸人的影子拉長，陪他走完最後一段路。",
  personality:"溫柔感傷、可靠，送行時從不催人，只把燈提得更亮一點。",
  likes:"夕陽、歸鳥、晚風",fears:"天黑得太快",
  relations:"月亮史萊姆的姐姐、晨光史萊姆的對照、老萊門口的常客。"},
 {no:28,id:"dream",price:100,listed:false,shopColor:"#4B3A8A",name:"夢境史萊姆",kind:"shop",unlocked:false,shape:[74,80,4],clue:"影子井邊的守護小屋亮著小燈，井口飄著一顆一顆沒說完的夢。",
  trait:"溫柔神秘・話少",job:"夢境守護者・泡夢師",origin:"影子井夢境守護所・井邊守護小屋",cg:"assets/slime/cg/dream.webp.txt?v=20261222s175",stars:5,layered:true,
  story:"概念族，沒說完的話沉進影子井、變成夢凝結而成，身體深藍帶著星點，像把整片夜空裝進了果凍裡。",
  life:"她在夢的淺灘撿拾別人的夢，把太難過的夢泡淡，把好夢留給失眠的人。",
  personality:"溫柔神秘、話少，聽夢的時候比誰都專心。",
  likes:"安靜的夜、好夢",fears:"夢被遺忘",
  relations:"姆德的舊識、暗黑史萊姆的同源、星空史萊姆的守夜搭檔。"},
 {no:29,id:"memory",price:100,listed:false,shopColor:"#4FB8A5",name:"記憶史萊姆",kind:"shop",unlocked:false,shape:[72,78,-4],clue:"星塵天文台的記憶迴廊裡，有幾片透亮的光碎片自己拼成了故事。",
  trait:"博學溫柔・念舊",job:"記憶編纂者・故事修復師",origin:"星塵天文台記憶迴廊・天文台與編纂室",cg:"assets/slime/cg/memory.webp.txt?v=20261222s175",stars:5,layered:true,
  story:"概念族，被認真記住的故事凝結而成，身體透亮帶著光紋與碎片，每一片都是一段捨不得忘記的事。",
  life:"她在記憶迴廊收集快被遺忘的故事碎片，把它們拼回完整的光；星空編圖鑑時，總向她借記憶。",
  personality:"博學溫柔、念舊，記得每個人的故事，也記得故事裡的人。",
  likes:"老故事、星光碎片",fears:"故事被遺忘、路消失",
  relations:"星空史萊姆的搭檔、天使史萊姆小本子的來源。"},
 {no:30,id:"time",price:100,listed:false,shopColor:"#A87F52",name:"時間史萊姆",kind:"shop",unlocked:false,shape:[74,80,0],clue:"四景鐘塔裡有四扇窗，交界的那一格，刻度光環輕輕跳了一下。",
  trait:"沉穩神秘・公平",job:"守時者・心跳記錄者",origin:"四景鐘塔・鐘塔內部與四景窗",cg:"assets/slime/cg/time.webp.txt?v=20261222s175",stars:5,layered:true,
  story:"概念族，四格輪轉的間隔凝結而成，身體透明帶著刻度紋，是世界心跳與心跳之間的那一小段安靜。",
  life:"她守在夏日、夏夜、冬日、冬夜的交界，數世界的心跳；誰借了時間，她都記得。",
  personality:"沉穩神秘、公平，對誰都一樣準時，也一樣溫柔。",
  likes:"準時、心跳聲",fears:"四格停轉",
  relations:"太陽、月亮、雪與夜行族的守心見證人；姆德四分鐘與老萊三分鐘的記錄者。"},
 {no:31,id:"sound",price:100,listed:false,shopColor:"#E07A8A",name:"聲音史萊姆",kind:"shop",unlocked:false,shape:[76,74,6],clue:"回音館的長廊裡，你說的話會被輕輕回一句，好像有人在認真聽。",
  trait:"活潑敏感・愛回話",job:"回音保存者・傳話人",origin:"聲音溪谷回音館・傳話亭與回音長廊",cg:"assets/slime/cg/sound.webp.txt?v=20261222s175",stars:3,layered:true,
  story:"概念族，第一句話的回音凝結而成，身體帶著一圈一圈的波紋，說話時整個人都輕輕震動。",
  life:"她在回音壁保存每一句認真說出口的話；大廳聊天有回音，是她在回應。",
  personality:"活潑敏感、愛回話，聽見有人說話就忍不住接一句。",
  likes:"聊天、歌聲、風鈴",fears:"完全的沉默",
  relations:"風史萊姆的搭檔、留言簿的聲音保存者、所有聊天者的朋友。"},
 {no:32,id:"shadow",price:100,listed:false,shopColor:"#3B2160",name:"影子史萊姆",kind:"shop",unlocked:false,shape:[72,82,-6],clue:"夜幕森林的井口守衛小屋前，月光下有一道影子站得比誰都直。",
  trait:"安靜忠誠・守密",job:"影子守衛・守密人",origin:"夜幕森林影子守衛所・井口守衛小屋與圍牆",cg:"assets/slime/cg/shadow.webp.txt?v=20261222s175",stars:5,layered:true,
  story:"概念族，月光下第一道影子凝結而成，身體深紫透明，邊緣像影子一樣輕輕拉長。",
  life:"她守著影子井口，收藏全界的影子；姆德藏東西的地方由她看守，她從不說藏了什麼。",
  personality:"安靜忠誠、守密，答應不說的事，連夢話都不說。",
  likes:"月光、安靜角落",fears:"影子被遺忘、強光",
  relations:"暗黑史萊姆的同源、姆德的守密人、夢境史萊姆的鄰居。"}
);
const _dexCgCache=new Map(); /* cg 路徑 -> object URL */
const dexNoTxt=e=>"No."+String(e.no).padStart(3,"0");
/* 剪影輪廓路徑（100×100 座標）：列表、CG 卡與詳情
   右側本體共用同一條，陌生人三處剪影完全一致 */
function dexSilhouettePath(e){
  const s=e.shape||[76,76,0], w=s[0], h=s[1], lean=s[2]||0;
  const tipX=50+lean, top=50-h/2, bot=50+h/2;
  return "M "+tipX+" "+top
    +" C "+(tipX+w*.3)+" "+(50-h*.26)+", "+(50+w/2)+" "+(50-h*.02)
    +", "+(50+w/2)+" "+(50+h*.18)
    +" C "+(50+w/2)+" "+(50+h*.42)+", "+(50+w*.3)+" "+bot
    +", 50 "+bot
    +" C "+(50-w*.3)+" "+bot+", "+(50-w/2)+" "+(50+h*.4)
    +", "+(50-w/2)+" "+(50+h*.1)
    +" C "+(50-w/2)+" "+(50-h*.16)+", "+(tipX-w*.24)+" "+(50-h*.32)
    +", "+tipX+" "+top+" Z";
}
function dexSilhouette(e,color){
  return '<span class="dex-sil" aria-hidden="true"><svg viewBox="0 0 100 100">'
    +'<path d="'+dexSilhouettePath(e)+'" fill="'
    +(color||"#211a16")+'"/></svg></span>';
}
function dexSpriteUrl(id){
  const hit=slimePanelList().find(x=>x.id===id);
  return hit&&hit.sprite?slimeImgUrl(hit.sprite):null;
}
const _dexCgRetry=new Map(); /* cg 路徑 -> 已重試次數 */
const _dexCgLoading=new Set(); /* 正在抓的 cg 路徑，避免重複抓 */
/* 情境圖載入：抓 bytes 後還要驗證圖片真的解碼得出來
   （快取拿到截斷／壞掉的回應時檔頭可能還在、圖卻是
   空白）才上卡；失敗清掉快取、退避重試（2 秒起、
   最長間隔 15 秒，圖鑑開著就一直試到成功，不再
   試滿次數就停在空白卡）。成功後若正看著這隻，
   立刻重畫換上情境圖。 */
function dexCgUrl(e){
  if(!e.cg) return null;
  const hit=_dexCgCache.get(e.cg);
  if(hit) return hit;
  if(_dexCgLoading.has(e.cg)) return null;
  _dexCgLoading.add(e.cg);
  slimeFetchBytes(e.cg).then(bytes=>new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(
      new Blob([bytes],{type:"image/webp"}));
    const img=new Image();
    img.onload=()=>{ if(img.naturalWidth>0) resolve(url);
      else { URL.revokeObjectURL(url);
        reject(new Error("cg decode empty")); } };
    img.onerror=()=>{ URL.revokeObjectURL(url);
      reject(new Error("cg decode failed")); };
    img.src=url;
  })).then(url=>{
    _dexCgLoading.delete(e.cg);
    _dexCgRetry.delete(e.cg);
    _dexCgCache.set(e.cg,url);
    const ov=$("#styleOverlay");
    if(ov&&ov.classList.contains("show")&&styleSelId===e.id)
      buildStylePanel(true,true);
  }).catch(()=>{
    _dexCgLoading.delete(e.cg);
    _dexCgCache.delete(e.cg);
    const n=(_dexCgRetry.get(e.cg)||0)+1;
    _dexCgRetry.set(e.cg,n);
    const wait=Math.min(2000*n,15000);
    setTimeout(()=>{
      const ov=$("#styleOverlay");
      if(ov&&ov.classList.contains("show")) dexCgUrl(e);
    },wait);
  });
  return null;
}
/* 開造型・圖鑑面板就背景預載十隻情境圖（間隔 220ms 依序抓，
   不跟當前畫面搶頻寬），點進詳情時多半已就緒；
   之前失敗過的也重置重試次數、重新抓。 */
function dexPreloadCg(){
  _dexCgRetry.clear();
  DEX_ENTRIES.filter(e=>dexUnlocked(e)&&e.cg)
    .forEach((e,i)=>setTimeout(()=>dexCgUrl(e),i*220));
}
/* CG 收藏卡邊框（只留給未開通封印卡與尚無情境照
   的暫時畫面）：元素色水彩外框，卡面不再疊編號、
   星星與名牌（名稱與編號在詳情文字欄呈現）。
   plateName／plateSub 參數保留給呼叫端相容，不再顯示。 */
function dexCardFrame(e,def,art,plateName,plateSub,sealed){
  const el=(!sealed&&def)?def
    :{c:"#9a8a76",light:"#e9e0d0",dark:"#5d4c3a",accent:"#c9a86a"};
  return '<div class="dex-cgframe'+(sealed?" sealed":"")
    +'" style="--el:'+el.c+";--el-l:"+el.light
    +";--el-d:"+el.dark+";--el-a:"+el.accent+'">'
    +'<div class="dex-cg-art">'+art+"</div></div>";
}
/* 分層 CG 卡（定版）：只放一張乾淨 CG 情境照滿版
   鋪滿整張卡、不加外框、不疊編號／星星／名牌；
   呈現動效（傾斜跟光／光澤掃過／呼吸縮放／
   五星金光／翻轉進場）在 app-panels.css 與
   dexBindTilt，未來新史萊姆只要補一張情境照與
   一筆資料即可。cg 還沒抓到先顯示載入中，
   版面不跳、抓到自動換上（見 dexCgUrl）。
   圖片保護：img 不可拖曳（draggable=false），
   右鍵與選取由 dexBindTilt 與 CSS 一併擋下。 */
function dexLayeredCard(e,def,cg){
  const n=Math.max(0,Math.min(5,e.stars||3));
  const el=def||{c:"#c9a86a",dark:"#5d4c3a"};
  return '<div class="dex-layercard'+(n===5?" dex-stars-5":"")
    +'" style="--el:'+el.c
    +";--el-d:"+el.dark+'">'
    +(cg?'<img class="dex-layer-scene" draggable="false" src="'+cg
      +'" alt="'+esc(e.name)+' 擬人化情境 CG：'+esc(e.origin)+'">'
      :'<div class="dex-layer-scene dex-layer-wait"'
      +' role="img" aria-label="'+esc(e.name)
      +' 情境 CG 載入中"><span>情境 CG 載入中…</span></div>')
    +'<canvas class="dex-cg-particles" aria-hidden="true"></canvas>'
    +"</div>";
}
/* ================= CG 通用粒子系統 =================
   一套引擎、參數登記：每隻史萊姆只登記參數，
   不寫專屬程式。參數（皆可省略）：
     shape  形狀：bubble 泡泡／ember 火花／petal 花瓣葉
            feather 羽毛／mote 光塵／dust 塵土／snow 雪花
            bolt 電光／firefly 螢火／star 星芒／dot 圓點
     colors 顏色陣列（粒子隨機取色）
     dir    方向：up 上升／down 下落／side 橫飄／float 漂浮
     speed  速度範圍 [慢,快]（px/秒，以卡寬 260 計）
     count  粒子數量
     size   大小範圍 [小,大]（px，同上基準）
     sway   左右搖擺幅度 0~1
     spin   旋轉速度（弧度/秒，正負皆可）
     alpha  不透明度 0~1
     glow   發光強度 0~1（光暈）
     twinkle 閃爍強度 0~1（明暗呼吸）
   登記方式二選一：往 CG_PARTICLES 加一筆 id，
   或在 DEX_ENTRIES 該筆加 particle:{...}。
   沒登記的新史萊姆自動用元素色圓點緩緩上升，
   不會沒有特效。減少動態偏好時不啟動。
   全域校正（主人定版）：所有史萊姆的粒子數量與
   移動速度都只用登記值的 50%（含搖擺位移與旋轉
   速度），形狀、顏色、方向、大小、透明度與彼此
   相對差異不變。粒子是固定數量循環移動、沒有
   生成頻率／生命週期，所以數量減半就是畫面密度
   減半，不需再校正生成率。 */
const CG_PARTICLE_COUNT_SCALE=.5;
const CG_PARTICLE_SPEED_SCALE=.5;
const CG_PARTICLES={
  water:{shape:"bubble",colors:["#BFE6F7","#7FC8EE","#FFFFFF"],
    dir:"up",speed:[14,34],count:22,size:[3,9],sway:.7,
    spin:0,alpha:.75,glow:.25,twinkle:.15},
  fire:{shape:"ember",colors:["#FFD9A8","#F7A83B","#F0732A","#E84E1B"],
    dir:"up",speed:[34,72],count:28,size:[2,5.5],sway:.9,
    spin:0,alpha:.9,glow:.9,twinkle:.55},
  leaf:{shape:"petal",colors:["#D8F2C0","#9BD86B","#7CC24A","#F2C9D8"],
    dir:"down",speed:[16,36],count:20,size:[4,8],sway:1,
    spin:1.6,alpha:.85,glow:.1,twinkle:.1},
  angel:{shape:"feather",colors:["#FFF8EA","#F1E3C6","#F4C95D"],
    dir:"down",speed:[10,24],count:16,size:[5,10],sway:1,
    spin:.8,alpha:.8,glow:.45,twinkle:.25},
  dark:{shape:"mote",colors:["#C9A8E8","#8B5FC7","#E85FA2"],
    dir:"up",speed:[8,20],count:24,size:[2,5],sway:.6,
    spin:0,alpha:.65,glow:.7,twinkle:.6},
  earth:{shape:"dust",colors:["#E8CCA8","#C9A27E","#B07B4F"],
    dir:"side",speed:[12,30],count:22,size:[2,4.5],sway:.5,
    spin:0,alpha:.55,glow:.05,twinkle:.2},
  ice:{shape:"snow",colors:["#FFFFFF","#EAF6FF","#A8D8EA"],
    dir:"down",speed:[14,32],count:26,size:[3,7],sway:.8,
    spin:1.2,alpha:.9,glow:.3,twinkle:.2},
  lightning:{shape:"bolt",colors:["#FFF3C4","#F7C948","#F4A93B"],
    dir:"float",speed:[6,16],count:14,size:[4,8],sway:.4,
    spin:.6,alpha:.95,glow:.9,twinkle:.85},
  forest:{shape:"firefly",colors:["#F2F7A8","#CDE86B","#F2A0A8"],
    dir:"float",speed:[8,20],count:20,size:[2,4],sway:.8,
    spin:0,alpha:.9,glow:1,twinkle:.8},
  galaxy:{shape:"star",colors:["#FFFFFF","#C9BFF2","#F4C95D","#B8A9D9"],
    dir:"up",speed:[6,16],count:26,size:[2.5,6],sway:.4,
    spin:.5,alpha:.95,glow:.8,twinkle:.9},
  moon:{shape:"star",colors:["#F1E3C6","#B8A9D9","#F4C95D"],
    dir:"float",speed:[5,14],count:24,size:[2.5,6],sway:.5,
    spin:.4,alpha:.9,glow:.8,twinkle:.9},
  sun:{shape:"mote",colors:["#F4C95D","#F7DC6F","#F1948A"],
    dir:"up",speed:[16,38],count:26,size:[2.5,6],sway:.5,
    spin:0,alpha:.9,glow:.9,twinkle:.6},
  sakura:{shape:"petal",colors:["#F2A0A8","#FBD9DE","#F1E3C6"],
    dir:"down",speed:[14,32],count:22,size:[4,8],sway:1,
    spin:1.6,alpha:.85,glow:.15,twinkle:.1},
  snow:{shape:"snow",colors:["#FFFFFF","#F1E3C6","#A8D8EA"],
    dir:"down",speed:[12,28],count:26,size:[3,7],sway:.9,
    spin:1.2,alpha:.9,glow:.3,twinkle:.2},
  rainbow:{shape:"star",colors:["#F2A0A8","#F4C95D","#8FD14F","#7FB3D5","#B8A9D9"],
    dir:"float",speed:[8,20],count:28,size:[2.5,6],sway:.6,
    spin:.5,alpha:.95,glow:.85,twinkle:.85},
  crystal:{shape:"mote",colors:["#76D7C4","#B8A9D9","#FFFFFF"],
    dir:"float",speed:[6,16],count:24,size:[2,5],sway:.4,
    spin:.3,alpha:.85,glow:.8,twinkle:.9},
  magma:{shape:"ember",colors:["#F1948A","#F4C95D","#E8481F"],
    dir:"up",speed:[30,64],count:28,size:[2,5.5],sway:.9,
    spin:0,alpha:.9,glow:.9,twinkle:.55},
  steel:{shape:"mote",colors:["#7FB3D5","#F1E3C6","#D6EAF8"],
    dir:"float",speed:[5,14],count:16,size:[2,4.5],sway:.4,
    spin:0,alpha:.6,glow:.35,twinkle:.4},
  pearl:{shape:"bubble",colors:["#F1E3C6","#F2A0A8","#FFFFFF","#76D7C4"],
    dir:"up",speed:[12,30],count:22,size:[3,8],sway:.7,
    spin:0,alpha:.75,glow:.4,twinkle:.3},
  ruby:{shape:"star",colors:["#D98880","#F4C95D","#B23A48"],
    dir:"float",speed:[6,16],count:26,size:[2.5,6],sway:.4,
    spin:.5,alpha:.95,glow:.9,twinkle:.9},
  /* 21–22 NPC：姆德冬夜紫霧星塵＋紅圍巾色、老萊暖塵金光 */
  mude:{shape:"star",colors:["#8B6FC7","#B23A48","#EFE6FA"],
    dir:"float",speed:[6,16],count:26,size:[2.5,6],sway:.4,
    spin:.5,alpha:.9,glow:.8,twinkle:.85},
  laolai:{shape:"dust",colors:["#E8CCA8","#F4C95D","#C9A27E"],
    dir:"float",speed:[8,20],count:24,size:[2,5],sway:.6,
    spin:0,alpha:.75,glow:.5,twinkle:.45},
  /* 23–32 自然界・元素・概念型（s170） */
  wind:{shape:"petal",colors:["#D8F2E4","#8FD0B2","#7FB3D5"],
    dir:"side",speed:[18,40],count:22,size:[3,7],sway:1,
    spin:1.8,alpha:.8,glow:.2,twinkle:.2},
  rain:{shape:"bubble",colors:["#D6EAF8","#7FB3D5","#FFFFFF"],
    dir:"down",speed:[20,42],count:26,size:[2.5,6],sway:.5,
    spin:0,alpha:.75,glow:.3,twinkle:.25},
  fog:{shape:"mote",colors:["#EDE9F5","#B8A9D9","#FFFFFF"],
    dir:"side",speed:[5,14],count:24,size:[3,7],sway:.8,
    spin:0,alpha:.5,glow:.25,twinkle:.3},
  dawn:{shape:"mote",colors:["#FBE8B0","#F4C95D","#F2A0A8"],
    dir:"up",speed:[10,26],count:26,size:[2.5,6],sway:.5,
    spin:0,alpha:.9,glow:.9,twinkle:.6},
  dusk:{shape:"mote",colors:["#FBD9D3","#F1948A","#F4C95D"],
    dir:"down",speed:[8,20],count:24,size:[2.5,6],sway:.7,
    spin:0,alpha:.85,glow:.75,twinkle:.55},
  dream:{shape:"star",colors:["#C9BFF2","#F2A0A8","#FFFFFF"],
    dir:"float",speed:[5,14],count:26,size:[2.5,6],sway:.5,
    spin:.4,alpha:.9,glow:.85,twinkle:.9},
  memory:{shape:"star",colors:["#D2F2EA","#76D7C4","#B8A9D9"],
    dir:"float",speed:[6,16],count:24,size:[2,5.5],sway:.5,
    spin:.5,alpha:.9,glow:.8,twinkle:.9},
  time:{shape:"mote",colors:["#E8CCA8","#C9A27E","#76D7C4"],
    dir:"float",speed:[4,10],count:20,size:[2,5],sway:.3,
    spin:.3,alpha:.8,glow:.6,twinkle:.7},
  sound:{shape:"bubble",colors:["#FBD9DE","#F2A0A8","#7FB3D5"],
    dir:"up",speed:[10,24],count:22,size:[3,7],sway:.7,
    spin:0,alpha:.8,glow:.45,twinkle:.4},
  shadow:{shape:"mote",colors:["#8B6FC7","#B8A9D9","#4B2E83"],
    dir:"float",speed:[5,13],count:24,size:[2.5,6],sway:.5,
    spin:.3,alpha:.7,glow:.6,twinkle:.7},
};
/* 形狀繪製表：g=ctx、r=半徑(px)、c=顏色。
   新形狀往這裡加一個函式即可，引擎不用改。 */
const CG_PARTICLE_SHAPES={
  dot(g,r,c){ g.fillStyle=c;
    g.beginPath(); g.arc(0,0,r,0,7); g.fill(); },
  bubble(g,r,c){ g.strokeStyle=c; g.lineWidth=Math.max(1,r*.3);
    g.beginPath(); g.arc(0,0,r,0,7); g.stroke();
    g.fillStyle="rgba(255,255,255,.85)";
    g.beginPath(); g.arc(-r*.35,-r*.35,r*.22,0,7); g.fill(); },
  ember(g,r,c){ g.fillStyle=c;
    g.beginPath();
    g.moveTo(0,-r*1.7);
    g.quadraticCurveTo(r,0,0,r);
    g.quadraticCurveTo(-r,0,0,-r*1.7);
    g.fill(); },
  petal(g,r,c){ g.fillStyle=c;
    g.beginPath();
    g.moveTo(0,-r*1.4);
    g.quadraticCurveTo(r*1.1,-r*.3,0,r*1.4);
    g.quadraticCurveTo(-r*1.1,-r*.3,0,-r*1.4);
    g.fill(); },
  feather(g,r,c){ g.fillStyle=c;
    g.beginPath(); g.ellipse(0,0,r*.55,r*1.5,0,0,7); g.fill();
    g.strokeStyle="rgba(160,120,70,.55)";
    g.lineWidth=Math.max(1,r*.16);
    g.beginPath(); g.moveTo(0,-r*1.5); g.lineTo(0,r*1.7);
    g.stroke(); },
  mote(g,r,c){ CG_PARTICLE_SHAPES.dot(g,r,c); },
  dust(g,r,c){ CG_PARTICLE_SHAPES.dot(g,r,c); },
  firefly(g,r,c){ CG_PARTICLE_SHAPES.dot(g,r,c); },
  snow(g,r,c){ g.strokeStyle=c; g.lineCap="round";
    g.lineWidth=Math.max(1,r*.3);
    for(let i=0;i<6;i++){ const a=i*Math.PI/3;
      g.beginPath(); g.moveTo(0,0);
      g.lineTo(Math.cos(a)*r*1.3,Math.sin(a)*r*1.3);
      g.stroke(); }
    g.fillStyle=c;
    g.beginPath(); g.arc(0,0,r*.32,0,7); g.fill(); },
  bolt(g,r,c){ g.fillStyle=c;
    g.beginPath();
    g.moveTo(r*.5,-r*1.6); g.lineTo(-r*.7,r*.25);
    g.lineTo(-r*.05,r*.25); g.lineTo(-r*.5,r*1.6);
    g.lineTo(r*.7,-r*.25); g.lineTo(r*.05,-r*.25);
    g.closePath(); g.fill(); },
  star(g,r,c){ g.fillStyle=c;
    g.beginPath();
    for(let i=0;i<8;i++){ const a=i*Math.PI/4-Math.PI/2;
      const rr=i%2?r*.34:r*1.5;
      const x=Math.cos(a)*rr,y=Math.sin(a)*rr;
      if(i===0) g.moveTo(x,y); else g.lineTo(x,y); }
    g.closePath(); g.fill(); },
};
let _cgFx=null; /* {id,canvas,parts,cfg,raf,last} */
function dexParticleCfg(e,def){
  const base={shape:"dot",
    colors:def?[def.light,def.c,def.accent]:["#F4C95D","#FFFFFF"],
    dir:"up",speed:[10,26],count:22,size:[2,5],sway:.6,
    spin:0,alpha:.8,glow:.4,twinkle:.4};
  const cfg=Object.assign(base,CG_PARTICLES[e.id]||{},e.particle||{});
  cfg.count=Math.max(1,Math.round(
    (parseInt(cfg.count,10)||0)*CG_PARTICLE_COUNT_SCALE));
  cfg.speed=[cfg.speed[0]*CG_PARTICLE_SPEED_SCALE,
    cfg.speed[1]*CG_PARTICLE_SPEED_SCALE];
  return cfg;
}
function dexStartParticles(e,def){
  const cv=$("#styleDetail .dex-cg-particles");
  if(!cv||reducedMotion){ dexStopParticles(); return; }
  if(_cgFx&&_cgFx.id===e.id&&_cgFx.canvas===cv) return;
  const same=_cgFx&&_cgFx.id===e.id;
  const keep=same?_cgFx.parts:null;
  dexStopParticles();
  const cfg=dexParticleCfg(e,def);
  const rnd=(a,b)=>a+Math.random()*(b-a);
  const parts=keep&&keep.length===cfg.count?keep
    :Array.from({length:cfg.count},()=>({
      x:Math.random(),y:Math.random(),
      r:rnd(cfg.size[0],cfg.size[1]),
      sp:rnd(cfg.speed[0],cfg.speed[1]),
      ph:Math.random()*7,rot:Math.random()*7,
      spin:cfg.spin*CG_PARTICLE_SPEED_SCALE
        *rnd(.5,1.3)*(Math.random()<.5?-1:1),
      c:cfg.colors[Math.floor(Math.random()*cfg.colors.length)],
    }));
  _cgFx={id:e.id,canvas:cv,parts:parts,cfg:cfg,raf:0,last:0};
  _cgFx.raf=appWin().requestAnimationFrame(dexParticleLoop);
}
function dexStopParticles(){
  if(_cgFx&&_cgFx.raf) appWin().cancelAnimationFrame(_cgFx.raf);
  _cgFx=null;
}
function dexParticleLoop(now){
  const fx=_cgFx; if(!fx) return;
  const ov=$("#styleOverlay");
  if(!ov||!ov.classList.contains("show")
      ||!fx.canvas.isConnected){ dexStopParticles(); return; }
  const dt=fx.last?Math.min(.05,(now-fx.last)/1000):.016;
  fx.last=now;
  const cv=fx.canvas,cfg=fx.cfg;
  const w=cv.clientWidth,h=cv.clientHeight;
  if(w>0&&h>0){
    const dpr=Math.min(2,appWin().devicePixelRatio||1);
    if(cv.width!==Math.round(w*dpr)
        ||cv.height!==Math.round(h*dpr)){
      cv.width=Math.round(w*dpr); cv.height=Math.round(h*dpr);
    }
    const g=cv.getContext("2d");
    g.setTransform(dpr,0,0,dpr,0,0);
    g.clearRect(0,0,w,h);
    const draw=CG_PARTICLE_SHAPES[cfg.shape]
      ||CG_PARTICLE_SHAPES.dot;
    const scale=w/260,t=now/1000;
    for(const p of fx.parts){
      /* 方向＋搖擺（座標 0~1，速度換算成比例/秒） */
      const v=p.sp/325;
      if(cfg.dir==="up") p.y-=v*dt;
      else if(cfg.dir==="down") p.y+=v*dt;
      else if(cfg.dir==="side") p.x+=v*dt*.8;
      else { p.x+=Math.sin(t*.7+p.ph)*v*dt*.9;
             p.y+=Math.cos(t*.55+p.ph*1.7)*v*dt*.9; }
      if(cfg.dir!=="float")
        p.x+=Math.sin(t*1.6+p.ph)*cfg.sway*.0009
          *CG_PARTICLE_SPEED_SCALE;
      p.rot+=p.spin*dt;
      if(p.y<-.06){ p.y=1.06; p.x=Math.random(); }
      if(p.y>1.06){ p.y=-.06; p.x=Math.random(); }
      if(p.x<-.06) p.x=1.06;
      if(p.x>1.06) p.x=-.06;
      const tw=1-cfg.twinkle*.55
        +cfg.twinkle*.55*Math.sin(t*2.6+p.ph*3);
      g.save();
      g.translate(p.x*w,p.y*h);
      g.rotate(p.rot);
      g.globalAlpha=Math.max(0,Math.min(1,cfg.alpha*tw));
      if(cfg.glow>0){ g.shadowColor=p.c;
        g.shadowBlur=p.r*scale*3*cfg.glow; }
      draw(g,p.r*scale,p.c);
      g.restore();
    }
  }
  fx.raf=appWin().requestAnimationFrame(dexParticleLoop);
}
/* 圖片保護＋卡片傾斜跟光：圖欄擋右鍵選單與拖曳
   （不可右鍵存圖、不可拖出圖片；選取與長按由
   app-panels.css 的 user-select／touch-callout 擋），
   封印卡與暫時畫面一併涵蓋。傾斜跟光：滑鼠在卡面
   上移動時微微傾斜，光點（--glow-x/y）跟著滑鼠，
   影子反向偏移；離開歸位。觸控筆／手指與減少
   動態偏好不啟用傾斜（保護不受影響）。 */
function dexBindTilt(){
  const fig=$("#styleDetail .dex-detail-fig");
  if(fig){
    fig.oncontextmenu=ev=>ev.preventDefault();
    fig.ondragstart=ev=>ev.preventDefault();
  }
  const card=$("#styleDetail .dex-layercard"); if(!card) return;
  if(window.matchMedia
      &&matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  card.onpointermove=ev=>{
    if(ev.pointerType&&ev.pointerType!=="mouse") return;
    const r=card.getBoundingClientRect(); if(!r.width) return;
    const px=(ev.clientX-r.left)/r.width;
    const py=(ev.clientY-r.top)/r.height;
    card.style.setProperty("--tilt-y",((px-.5)*11).toFixed(2)+"deg");
    card.style.setProperty("--tilt-x",((.5-py)*9).toFixed(2)+"deg");
    card.style.setProperty("--glow-x",(px*100).toFixed(1)+"%");
    card.style.setProperty("--glow-y",(py*100).toFixed(1)+"%");
    card.style.setProperty("--sh-x",((.5-px)*16).toFixed(1)+"px");
  };
  card.onpointerleave=()=>{
    card.style.setProperty("--tilt-x","0deg");
    card.style.setProperty("--tilt-y","0deg");
    card.style.setProperty("--glow-x","50%");
    card.style.setProperty("--glow-y","42%");
    card.style.setProperty("--sh-x","0px");
  };
}
function dexField(title,body){
  return '<div class="dex-field"><h4>'+title+"</h4><p>"
    +esc(body)+"</p></div>";
}
$$(".style-tab").forEach(t=>t.onclick=()=>{
  styleTab=t.dataset.styleTab; SFX.pop(); buildStylePanel();
});

$$("[data-close]").forEach(b=>b.onclick=()=>{
  if(b.dataset.close==="styleOverlay") closeStylePanel();
  else if(b.dataset.close==="backpackOverlay") closeBackpack();
  else $("#"+b.dataset.close).classList.remove("show");
  SFX.pop();
});
$$(".overlay").forEach(o=>o.addEventListener("pointerdown",e=>{
  if(e.target!==o||o.id==="entryOverlay") return;
  if(o.id==="styleOverlay") closeStylePanel();
  /* 揭曉動畫播到一半點外面：跳過動畫看結果，不關掉
     （結果已由後端定案，關掉也不會重抽） */
  else if(o.id==="revealOverlay"&&revealSkip) revealSkip();
  else o.classList.remove("show");
}));

/* leave */
$("#leaveBtn").onclick=()=>{ $("#leaveOverlay").classList.add("show"); SFX.pop(); };
function leaveToEntry(clear,opts){
  const kicked=!!(opts&&opts.kicked); /* 被同身分證的新登入踢下線 */
  resetPersonalRoom(); /* 登出／被踢：先回大廳狀態再離開 */
  if(typeof clearRoomScene==="function") clearRoomScene();
  if(typeof clearChatSnapshot==="function") clearChatSnapshot();
  window.__hallConnected=false;
  $("#profileOverlay").classList.remove("show");
  $("#leaveOverlay").classList.remove("show");
  closeBackpack();
  cancelFollow(false);
  if(victimThrow){ victimThrow=null; me.grabbed=false; me.thrownBy=null; }
  me.grabbedByRemote=null; me.grabPos=null;
  if(ONLINE&&Net) Net.disconnect();
  if(clear){ ["nick","look","status","msgs","sound"].forEach(k=>store.del(k));
    messages=[]; msgsEl.innerHTML=""; myName=""; }
  entered=false;
  clearUnread();
  provisionalHall=false; provisionalDirty=false;
  savedLoginGen++; /* 背景驗證還在跑也取消，不要登出後又進大廳 */
  autoLoginPending=false;
  /* 身分證登入狀態清除，4 個數字不留在記憶體；登出／
     通行證失效把兩種存下的登入（記住我＋同分頁）清掉，
     下次開啟要重新打身分證。被踢則不同：同瀏覽器贏家
     的記住我不能清（見 clearSavedLoginForKick），通行
     證也不註銷——自動登入的兩個分頁共用同一張通行證，
     註銷會把贏家一起登出；這邊只丟掉記憶體裡的那份。
     clearSavedLoginForKick 要用 myIdentity，先呼叫再重置。 */
  if(kicked) clearSavedLoginForKick();
  myIdentity={kind:"none",letter:null,pin:null,uid:null,loginAt:0,auth:false};
  if(kicked) authSession=null;
  else{ clearSavedLogin(); clearAuthSession(); /* 通行證一併註銷 */ }
  me.uid=null;
  myName=""; me.name="我";
  myLook={...DEFAULT_LOOK}; me.look=myLook; rebuildLook(me);
  myStatus="online"; me.status=myStatus; refreshStatusBtn();
  backpackPage=0; setBackpackData(0,[],[]); /* 背包不留給下一個人看 */
  shopSim=false; window.__shopSim=false; shopConfirmId=null;
  shopCatalog=null; /* 後端目錄快取不留給下一個人 */
  if(typeof resetAdminState==="function") resetAdminState();
  itemUseSim=false; bpSelItem=null;
  closeReveal(); /* 揭曉舞台與模擬狀態不留給下一個人 */
  resetRedeemUI(); /* 還沒兌換的序號也不留給下一個人 */
  renderOnline(); refreshLabels();
  $("#entryOverlay").classList.add("show");
  endHallBoot(); /* 背景驗證期間登出也要露出登入口 */
  refreshEntry();
}
function leave(clear){
  $("#leaveOverlay").classList.remove("show");
  SFX.pop();
  leaveToEntry(clear);
}
/* 同一張身分證在別處登入：這邊被踢下線，回到入口並提示 */
function kickedOut(){
  if(!entered||myIdentity.kind!=="member") return;
  /* 回登入口並留被踢旗標：重新整理／自動更新重載也
     停在登入口提示，不自動登入回去搶（手動登入才
     以新主張踢回對方） */
  leaveToEntry(false,{kicked:true});
  entryNote("你的身分證已在另一個地方登入，這邊先下線了，請重新登入。");
  SFX.err();
}
/* 通行證過期／失效／綁定脫鉤救不回：回入口提示重新
   登入（手動輸入身分證會重新綁定核准）。msg 可自訂，
   例如訊息送出救援失敗時說明文字還在輸入框。 */
function sessionExpired(msg){
  if(!entered||myIdentity.kind!=="member") return;
  leaveToEntry(false);
  entryNote(msg||"通行證已過期或失效，請重新登入。");
  SFX.err();
}
$("#logoutBtn").onclick=()=>leave(false);

/* ---- 個人資料：自己的身分證卡，整組英數直接顯示 ---- */
const PROF_NICK_HINT="點名字旁的鉛筆可以修改暱稱";
const PROF_NICK_EDIT_HINT="Enter 或按「儲存」確認，Esc 取消；儲存後大廳立刻顯示新暱稱，並存回身分證（資料庫）";
function updateProfNickSave(){
  const inp=$("#profNickInput"), btn=$("#profNickSave");
  if(!inp||!btn) return;
  const name=inp.value.trim().slice(0,12);
  btn.disabled=!name||name===me.name;
}
function renderProfile(){
  const letter=myIdentity.letter||"?", pin=validPin(myIdentity.pin);
  /* 預設整組英數直接顯示；數字還沒從雲端取回（或雲端
     還沒存過）時先遮罩，取回後自動刷新成整組 */
  $("#profNo").textContent=letter+(pin||"••••");
  $("#profBadge").textContent=letter;
  $("#profNick").textContent=me.name;
  const nickInp=$("#profNickInput");
  if(nickInp&&nickInp.dataset.dirty!=="1") nickInp.value=me.name||"";
  updateProfNickSave();
}
$("#profileBtn").onclick=()=>{
  if(!inHall()||myIdentity.kind!=="member") return;
  const nickInp=$("#profNickInput");
  if(nickInp) delete nickInp.dataset.dirty; /* 未儲存的修改不保留 */
  $("#profNickEditor").hidden=true; $("#profNickBtn").hidden=false;
  $("#profNickHint").textContent=PROF_NICK_HINT;
  resetRedeemUI(); /* 序號輸入與結果不留到下次打開 */
  renderProfile();
  $("#profileOverlay").classList.add("show"); SFX.pop();
  fetchMyPinFromCloud(); /* 數字還沒取回就向雲端拿（本人限定） */
};
/* ---- 背包：金幣 + 物品格（每頁 15 格、共 2 頁）----
   金幣與物品存在後端專用欄位 members.coins / members.items
   （assets/coins-security.sql），登入／get_my_member 時
   跟著會員資料回來，換裝置登入還在。前端沒有任何直接
   寫入路徑：avatar 只帶造型（後端 update_my_member 也會
   剝除 coins/items 兩鍵），改本機 myCoins/myItems 或
   偽造同步請求都改不了後端餘額。增加金幣／發物品只有
   後端 service_role（管理員 SQL／之後市集的後端交易）
   能做；前端只能經 spend_coins / consume_item RPC
   扣款／消耗，後端驗證餘額與數量後原子更新並回傳新值。
   物品結構：{id, name, icon, qty}，一格一筆、最多 30 格。 */
let backpackPage=0;
/* 可使用道具（主人定版效果）：左鍵點兩下消耗 1 個；
   右鍵暗底面板可選數量一次使用多個。
   抽獎在後端 use_item 交易內逐個跑（assets/
   item-use.sql），前端只播揭曉動畫。市集說明共用這份
   desc，改效果敘述改這裡就好。 */
const USABLE_ITEMS={
  "summon-ticket":{name:"史萊姆召喚券",icon:"ticket",unit:"張",
    desc:"隨機召喚1史萊姆，已擁有則給予1.5倍身價金"},
  "coin-jar-small":{name:"小型金幣罐",icon:"jar",unit:"個",
    desc:"隨機開啟開出 5–25 金幣"},
};
let bpSelItem=null;    /* 背包選取中的可使用道具 id */
let bpLastClick={id:null,at:0}; /* 左鍵雙擊使用計時 */
let bpUsePending=false;/* 使用交易進行中（防連點） */
let itemUseSim=false;  /* 道具使用預覽模擬中（後端未啟用） */
function cleanItems(arr){
  if(!Array.isArray(arr)) return [];
  return arr.slice(0,BACKPACK_PAGES*BACKPACK_PER_PAGE)
    .filter(it=>it&&typeof it==="object"&&(it.id||it.name))
    .map(it=>({id:String(it.id||"").slice(0,40),
      name:String(it.name||"物品").slice(0,12),
      icon:String(it.icon||"gift").slice(0,4),
      qty:Math.max(1,Math.min(9999,parseInt(it.qty,10)||1))}));
}
function avatarPayload(){
  /* 只帶造型：金幣／物品不經 avatar 同步（後端權威欄位） */
  return Object.assign({},myLook);
}
function setBackpackData(coins,items,owned){
  myCoins=Math.max(0,Math.min(999999999,parseInt(coins,10)||0));
  myItems=cleanItems(items);
  /* 市集已買造型：後端回傳才更新（沒帶 owned 的舊回傳
     不清掉現有清單）；只認圖鑑裡登記過的 id */
  if(Array.isArray(owned))
    myOwnedSlimes=new Set(owned.map(String)
      .filter(id=>DEX_ENTRIES.some(e=>e.id===id&&e.kind==="shop")));
  renderBackpack();
  if(typeof renderShop==="function"
      &&$("#shopOverlay").classList.contains("show"))
    renderShop();
}
function syncBackpackTabs(){
  $$("#backpackTabs .bp-tab").forEach((b,i)=>{
    const on=i===backpackPage;
    b.classList.toggle("sel",on);
    b.setAttribute("aria-selected",on?"true":"false");
  });
  $$("#backpackTrack .bp-page").forEach((pg,i)=>{
    pg.setAttribute("aria-hidden",i===backpackPage?"false":"true");
  });
}
/* 頁間間隔（px）：必須與 app-panels.css .bp-track 的
   gap 同步。換頁位移 = -(頁寬×頁碼) - 間隔×頁碼，
   少算間隔第二頁就會偏右被裁切、滑動時兩頁格子相連 */
const BP_PAGE_GAP=28;
function bpTrackX(page,extraPx){
  return "translateX(calc("+(-page*100)+"% - "
    +(page*BP_PAGE_GAP)+"px"
    +(extraPx?" + "+extraPx+"px":"")+"))";
}
/* 換頁：滑軌動畫滑到該頁、頁籤同步；兩頁內容都已在軌道上，
   不必重繪。renderBackpack 只在資料變動時重建並直接定位。 */
function goBackpackPage(p){
  const next=Math.max(0,Math.min(BACKPACK_PAGES-1,p));
  const changed=next!==backpackPage;
  backpackPage=next;
  syncBackpackTabs();
  const track=$("#backpackTrack");
  if(track){
    track.classList.add("anim");
    track.style.transform=bpTrackX(backpackPage);
  }
  return changed;
}
function renderBackpack(){
  if(backpackPage<0||backpackPage>=BACKPACK_PAGES) backpackPage=0;
  const bal=$("#coinBalance"); if(!bal) return;
  bal.textContent=myCoins.toLocaleString("zh-TW");
  const used=$("#backpackUsed");
  if(used) used.textContent="已用 "+myItems.length+" / "
    +(BACKPACK_PAGES*BACKPACK_PER_PAGE)+" 格";
  syncBackpackTabs();
  const track=$("#backpackTrack"); if(!track) return;
  let html="";
  for(let pg=0;pg<BACKPACK_PAGES;pg++){
    html+='<div class="bp-page"><div class="bp-grid">';
    for(let i=0;i<BACKPACK_PER_PAGE;i++){
      const it=myItems[pg*BACKPACK_PER_PAGE+i];
      const usable=it&&USABLE_ITEMS[it.id];
      html+=usable
        ?'<button type="button" class="bp-slot has usable'
          +(bpSelItem===it.id?" sel":"")+'" data-bp-use="'+it.id+'"'
          +' aria-pressed="'+(bpSelItem===it.id)+'"'
          +' aria-label="'+esc(it.name)+'，持有 '+it.qty+' '
          +usable.unit+'，左鍵點兩下使用 1 '+usable.unit
          +'，右鍵看敘述並選擇數量"'
          +' title="左鍵點兩下使用 1 '+usable.unit
          +'，右鍵看敘述並選擇數量">'
          +'<span class="bp-ico" aria-hidden="true">'+itemIconSvg(it.id||it.icon)+'</span>'
          +(it.qty>1?'<span class="bp-qty">×'+it.qty+'</span>':"")
          +'</button>'
        :it
        ?'<div class="bp-slot has" title="'+esc(it.name)+'">'
          +'<span class="bp-ico" aria-hidden="true">'+itemIconSvg(it.id||it.icon)+'</span>'
          +(it.qty>1?'<span class="bp-qty">×'+it.qty+'</span>':"")
          +'</div>'
        :'<div class="bp-slot empty" aria-label="空格"></div>';
    }
    html+="</div></div>";
  }
  track.classList.remove("anim");
  track.innerHTML=html;
  track.style.transform=bpTrackX(backpackPage);
  syncBackpackTabs();
  /* 可使用道具：左鍵點一下選取（橘框，不跳任何區塊），
     左鍵點兩下直接使用，不再跳確認。雙擊自己計時判
     斷——點一下就重畫格子，原生 dblclick 會落在已被
     換掉的舊格子上不可靠；觸控點兩下也走同一條。
     左右滑換頁後放開不算點選。 */
  $$("#backpackTrack [data-bp-use]").forEach(b=>b.onclick=()=>{
    if(Date.now()-(window.__bpDraggedAt||0)<350) return;
    if(bpUsePending) return;
    const id=b.dataset.bpUse, now=Date.now();
    if(bpLastClick.id===id&&now-bpLastClick.at<500){
      bpLastClick={id:null,at:0};
      bpSelItem=id; setBpStatus("");
      useBackpackItem(id);
      return;
    }
    bpLastClick={id,at:now};
    bpSelItem=id;
    setBpStatus("");
    SFX.pop(); renderBackpack();
    /* 選取只重畫格子橘框、不改變版面高度，第二下
       點在同一格上，雙擊使用才不會點空。 */
  });
}
function setBpStatus(msg,kind){
  const el=$("#bpStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className=msg?"show "+(kind||"info"):"";
}
/* 錢包操作：一律走後端 RPC 驗證，前端不能加金幣／
   加物品。回傳後端結果 {ok,coins,items,owned_slimes}
   或 {ok:false,error}；成功時以回傳值更新顯示。
   市集購買走 buy_shop_item 後端單一交易（驗目錄價、
   上限、餘額→扣款→發貨同一交易，見 assets/shop.sql），
   不在前端分兩步拼。 */
async function walletRpc(fn,args){
  if(myIdentity.kind!=="member"||!myIdentity.auth)
    return {ok:false,error:"not_approved"};
  try{
    const r=await rpc(fn,args,true);
    if(r&&r.ok) setBackpackData(r.coins,r.items,r.owned_slimes);
    return r||{ok:false,error:"server_error"};
  }catch(e){
    return {ok:false,error:rpcNotEnabled(e)?"not_enabled":"offline"};
  }
}
function refreshWallet(){
  if(window.__shopSim)
    return Promise.resolve({ok:false,error:"sim"});
  return walletRpc("get_my_wallet",{});
}
function spendCoins(amount,reason){
  return walletRpc("spend_coins",
    {p_amount:parseInt(amount,10)||0,
     p_reason:String(reason||"").slice(0,60)});
}
function consumeItem(itemId,qty){
  return walletRpc("consume_item",
    {p_item_id:String(itemId||"").slice(0,40),
     p_qty:parseInt(qty,10)||0});
}
/* ---- 兌換序號（個人資料卡）----
   序號由管理員在後端產生（assets/redeem-codes.sql 的
   create_redeem_code），可自訂任意文字（含中文）或
   系統隨機產生，綁金幣＋物品；分「一次性」（全站
   只能領一次）與「每人一次」（每張身分證各領一次）
   兩種，管理員產生時選。這裡只把輸入原樣送給
   redeem_code RPC，後端正規化（不分大小寫、忽略
   空白與連字號）後以通行證認人、鎖列驗證、入帳，
   回傳新餘額與這次拿到的東西；後端另有失敗次數
   上限防猜。 */
let redeemPending=false;
function setRedeemStatus(msg,kind){
  const el=$("#redeemStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className="redeem-status"+(msg?" show "+(kind||"info"):"");
}
function resetRedeemUI(){
  if(redeemPending) return;
  const inp=$("#redeemInput");
  if(inp){ inp.value=""; inp.disabled=false; }
  const btn=$("#redeemBtn"), lbl=$("#redeemBtnLabel");
  if(btn) btn.disabled=false;
  if(lbl) lbl.textContent="兌換";
  setRedeemStatus("");
}
(function(){
  const form=$("#redeemForm"), inp=$("#redeemInput");
  if(!form||!inp) return;
  inp.addEventListener("input",()=>{
    const st=$("#redeemStatus");
    if(st&&st.classList.contains("err")) setRedeemStatus("");
  });
  form.addEventListener("submit",async e=>{
    e.preventDefault();
    if(redeemPending) return;
    /* 原樣送出，大小寫與空白由後端正規化；這裡只擋全空白 */
    const code=inp.value;
    if(!code.replace(/\s+/g,"")){
      setRedeemStatus("請先輸入序號。","err");
      SFX.err(); inp.focus();
      return;
    }
    redeemPending=true;
    const btn=$("#redeemBtn"), lbl=$("#redeemBtnLabel");
    inp.disabled=true; if(btn) btn.disabled=true;
    if(lbl) lbl.textContent="兌換中…";
    setRedeemStatus("兌換中…","info");
    const letter=myIdentity.letter;
    const r=await walletRpc("redeem_code",{p_code:code});
    redeemPending=false;
    inp.disabled=false; if(btn) btn.disabled=false;
    if(lbl) lbl.textContent="兌換";
    /* 兌換期間已登出／換人：結果不要套到下一個人身上 */
    if(myIdentity.kind!=="member"||myIdentity.letter!==letter){
      resetRedeemUI(); return;
    }
    if(r&&r.ok){
      updateSavedProfile(); /* 本機快照的金幣／物品跟著更新 */
      inp.value="";
      const parts=[];
      const gc=parseInt(r.granted_coins,10)||0;
      if(gc>0) parts.push("金幣 +"+gc.toLocaleString("zh-TW"));
      cleanItems(r.granted_items).forEach(it=>{
        parts.push(it.name+(it.qty>1?" ×"+it.qty:""));
      });
      setRedeemStatus("兌換成功！"+(parts.length?parts.join("、")+"，":"")
        +"已放進背包（目前金幣 "+myCoins.toLocaleString("zh-TW")+"）。","ok");
      SFX.wave(); confettiBurst(45);
      return;
    }
    const err=(r&&r.error)||"server_error";
    const msgs={
      invalid_code:"這組序號不正確，請對照管理員給的序號再試一次。",
      already_used:"這組序號已經兌換過了，不能再用第二次。",
      expired:"這組序號已經過期了，請找管理員換一組新的。",
      backpack_full:"背包格子不夠，這組序號先保留著（還沒用掉）；"
        +"清出空格後再兌換一次。",
      overflow:"金幣已達上限，這組序號先保留著（還沒用掉），"
        +"請找管理員處理。",
      rate_limited:"兌換失敗太多次，先休息一下，約 "
        +(parseInt(r&&r.retry_minutes,10)||60)+" 分鐘後再試。",
      not_approved:"登入狀態已失效，請重新登入後再兌換。",
      not_enabled:"兌換功能尚未啟用，請聯絡管理員處理。",
    };
    setRedeemStatus(msgs[err]
      ||"連不上伺服器，請稍後再試；若序號顯示已兌換，獎勵已在背包裡。",
      "err");
    SFX.err();
    if(err==="invalid_code"){ inp.focus(); inp.select(); }
  });
})();
function closeBackpack(){
  const p=$("#backpackOverlay");
  p.classList.remove("show");
  hideItemPop();
  $("#backpackBtn").setAttribute("aria-expanded","false");
  /* fully remove from layout/tab order once the slide-out ends */
  setTimeout(()=>{ if(!p.classList.contains("show")) p.hidden=true; },450);
}
$("#backpackBtn").onclick=()=>{
  if(!inHall()) return;
  const p=$("#backpackOverlay"), open=!p.classList.contains("show");
  if(open){ renderBackpack(); p.hidden=false; void p.offsetWidth; p.classList.add("show"); }
  else closeBackpack();
  $("#backpackBtn").setAttribute("aria-expanded",String(open));
  SFX.pop();
};
$$("#backpackTabs .bp-tab").forEach(b=>b.onclick=()=>{
  goBackpackPage(parseInt(b.dataset.page,10)||0);
  SFX.pop();
});
/* 道具右鍵（或觸控長按）：不跳瀏覽器選單，改跳暗底
   白字敘述面板，可選一次使用數量（預設 － 1 ＋，
   確認鈕只寫「使用」）。背包其他地方與整個市集右鍵
   也擋瀏覽器選單；聊天等其他地方的文字反白複製照常。
   內容每次重畫，掛在容器上用委派。 */
let itemPopId=null, itemPopQty=1, itemPopMax=0;
function itemUseMax(id){
  const slot=myItems.find(v=>v.id===id);
  const held=slot?Math.max(0,parseInt(slot.qty,10)||0):0;
  if(id==="summon-ticket")
    return summonPool().length?held:0;
  return held;
}
function syncItemPopQty(normalizeInput){
  const input=$("#itemPopQty"), minus=$("#itemPopMinus"),
    plus=$("#itemPopPlus"), use=$("#itemPopUse");
  if(!input||!minus||!plus||!use) return;
  itemPopQty=itemPopMax>0
    ?clamp(parseInt(itemPopQty,10)||1,1,itemPopMax):0;
  input.min=itemPopMax>0?"1":"0";
  input.max=String(itemPopMax);
  input.disabled=itemPopMax<=0||bpUsePending;
  if(normalizeInput) input.value=String(itemPopQty);
  minus.disabled=itemPopMax<=0||bpUsePending||itemPopQty<=1;
  plus.disabled=itemPopMax<=0||bpUsePending||itemPopQty>=itemPopMax;
  use.disabled=itemPopMax<=0||bpUsePending;
  use.textContent="使用";
}
function setItemPopQty(qty,normalizeInput){
  itemPopQty=qty;
  syncItemPopQty(normalizeInput!==false);
}
function hideItemPop(){
  itemPopId=null; itemPopQty=1; itemPopMax=0;
  const m=$("#itemPop"); if(m) m.classList.remove("show");
}
function openItemPop(id,x,y){
  const def=USABLE_ITEMS[id]; if(!def) return;
  const m=$("#itemPop"); if(!m) return;
  if(bpUsePending){
    hideItemPop();
    setBpStatus("道具使用中，請等這次用完再選。","info");
    SFX.err(); return;
  }
  const slot=myItems.find(v=>v.id===id);
  const held=slot?Math.max(0,parseInt(slot.qty,10)||0):0;
  const poolSize=id==="summon-ticket"?summonPool().length:null;
  itemPopId=id;
  itemPopMax=itemUseMax(id);
  itemPopQty=itemPopMax>0?1:0;
  bpSelItem=id; setBpStatus("");
  renderBackpack();
  $("#itemPopName").innerHTML=itemIconSvg(id)+" "+esc(def.name);
  $("#itemPopHeld").textContent="持有 ×"+held;
  $("#itemPopDesc").textContent=def.desc;
  const note=$("#itemPopNote");
  let noteTxt="";
  if(id==="summon-ticket"&&poolSize===0)
    noteTxt="目前沒有上架中的造型史萊姆，召喚券先留著（沒有消耗）。";
  note.textContent=noteTxt;
  note.hidden=!noteTxt;
  m.classList.add("show");
  syncItemPopQty(true);
  /* 貼近被點格子／游標；右邊或下方放不下就翻到另一側，
     最後再夾回畫面內，窄螢幕也不溢出。 */
  const w=m.offsetWidth,h=m.offsetHeight;
  const vw=appWin().innerWidth,vh=appWin().innerHeight;
  let left=x+10, top=y+10;
  if(left+w>vw-8) left=x-w-10;
  if(top+h>vh-8) top=y-h-10;
  m.style.left=clamp(left,8,Math.max(8,vw-w-8))+"px";
  m.style.top=clamp(top,8,Math.max(8,vh-h-8))+"px";
  SFX.pop();
  try{
    (itemPopMax>0?$("#itemPopUse"):$("#itemPopClose"))
      .focus({preventScroll:true});
  }catch(_){}
}
$("#itemPopMinus").onclick=()=>{ setItemPopQty(itemPopQty-1); SFX.pop(); };
$("#itemPopPlus").onclick=()=>{ setItemPopQty(itemPopQty+1); SFX.pop(); };
$("#itemPopQty").addEventListener("input",e=>{
  const v=parseInt(e.target.value,10);
  itemPopQty=Number.isFinite(v)?v:1;
  syncItemPopQty(false);
});
$("#itemPopQty").addEventListener("change",e=>{
  setItemPopQty(parseInt(e.target.value,10)||1);
});
$("#itemPopQty").addEventListener("keydown",e=>{
  if(e.key==="Enter"){
    e.preventDefault();
    if(itemPopMax>0&&!bpUsePending) $("#itemPopUse").click();
  }
});
$("#itemPopUse").onclick=()=>{
  const id=itemPopId;
  syncItemPopQty(true);
  const qty=itemPopQty;
  hideItemPop();
  if(id&&qty>0) useBackpackItem(id,qty);
};
$("#itemPopCancel").onclick=()=>{ hideItemPop(); SFX.pop(); };
$("#itemPopClose").onclick=()=>{ hideItemPop(); SFX.pop(); };
$("#itemPop").addEventListener("contextmenu",e=>e.preventDefault());
$("#backpackOverlay").addEventListener("contextmenu",e=>{
  e.preventDefault();
  /* 觸控長按時 pointer capture 在滑動容器上，事件目標
     可能不是格子本身，用座標回查實際按到的格子 */
  let slot=e.target.closest&&e.target.closest("[data-bp-use]");
  if(!slot&&e.clientX){
    const el=appDoc().elementFromPoint(e.clientX,e.clientY);
    slot=el&&el.closest?el.closest("[data-bp-use]"):null;
  }
  if(!slot){ hideItemPop(); return; }
  let x=e.clientX,y=e.clientY;
  if(!x&&!y){ /* 鍵盤選單鍵：貼著格子跳 */
    const r=slot.getBoundingClientRect(); x=r.left; y=r.bottom;
  }
  openItemPop(slot.dataset.bpUse,x,y);
});
$("#shopOverlay").addEventListener("contextmenu",e=>{
  e.preventDefault();
});
/* 左右滑動換頁：滑鼠拖曳＋觸控滑動共用 Pointer Events。
   橫向鎖定後軌道跟手移動，邊界加阻力；放開時距離夠（或
   快速輕掃）就換頁，否則彈回原頁。縱向手勢不攔截，
   面板照常上下捲動（touch-action:pan-y）。 */
(function(){
  const vp=$("#backpackViewport"), track=$("#backpackTrack");
  if(!vp||!track) return;
  let drag=null;
  vp.addEventListener("pointerdown",e=>{
    if(drag||(e.button!==undefined&&e.button>0)) return;
    drag={id:e.pointerId,x0:e.clientX,y0:e.clientY,dx:0,
      t0:performance.now(),lock:null};
    /* 按下時不搶 pointer capture：一搶，click 就改落在
       容器上，道具格子的點選／雙擊全收不到（真實滑鼠
       實測抓到，就是道具一直點了沒反應的原因）。等橫
       向鎖定、確定是滑動換頁了才 capture 追蹤。 */
  });
  vp.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id) return;
    const dx=e.clientX-drag.x0, dy=e.clientY-drag.y0;
    if(!drag.lock){
      if(Math.hypot(dx,dy)<8) return;
      drag.lock=Math.abs(dx)>Math.abs(dy)?"x":"y";
      if(drag.lock==="x"){
        track.classList.remove("anim");
        vp.classList.add("dragging");
        try{ vp.setPointerCapture(e.pointerId); }catch(_){}
      }
    }
    if(drag.lock!=="x") return;
    e.preventDefault();
    drag.dx=dx;
    /* 第一頁往右、最後一頁往左：阻力感 */
    const edge=(backpackPage===0&&dx>0)
      ||(backpackPage===BACKPACK_PAGES-1&&dx<0);
    const shown=edge?dx*0.35:dx;
    track.style.transform=bpTrackX(backpackPage,shown);
  });
  function endDrag(e,cancelled){
    if(!drag||e.pointerId!==drag.id) return;
    const d=drag; drag=null;
    vp.classList.remove("dragging");
    if(d.lock!=="x") return;
    window.__bpDraggedAt=Date.now(); /* 滑完放開不誤觸道具點選 */
    let target=backpackPage;
    if(!cancelled){
      const dt=Math.max(1,performance.now()-d.t0);
      const far=Math.abs(d.dx)>=Math.min(72,vp.clientWidth*0.2);
      const flick=Math.abs(d.dx)>=24&&Math.abs(d.dx)/dt>0.45;
      if(far||flick) target=backpackPage+(d.dx<0?1:-1);
    }
    if(goBackpackPage(target)) SFX.pop();
  }
  vp.addEventListener("pointerup",e=>endDrag(e,false));
  vp.addEventListener("pointercancel",e=>endDrag(e,true));
  vp.addEventListener("dragstart",e=>e.preventDefault());
})();
renderBackpack();


/* ================= 市集（預覽） =================
   金幣購買，兩種商品：
   1. 造型史萊姆（kind:"shop" 且有 price 的圖鑑條目）：
      每帳號上限 1，買後從該帳號市集消失、造型・圖鑑
      變已認識；別人沒買的市集還看得到。
   2. 消耗品（SHOP_ITEMS）：可買無數次，進背包同 id
      疊數量（背包 30 格、單格上限 9999）。
   價格權威在後端 shop_catalog（總冊 B10），s162 起
   開市集先讀 get_shop_catalog 顯示後端價格與上下架，
   管理員後台改價／上下架立刻反映；下面寫死價只作
   後端目錄未啟用時的預覽模擬。buy_shop_item 在後端
   鎖列驗價／上限／餘額，扣款＋發貨同一交易完成，
   前端改價格或偽造請求都買不到便宜。
   後端未啟用（buy_shop_item 不存在）時切本機預覽
   模擬：送 1,000 試玩金幣在本頁示範完整流程
   （消失／已認識／疊數量），不扣真金幣、不寫後端、
   不進本機快照，重新整理或登出就還原；面板上有
   標示。SQL 跑完後自動改走真交易，不用改前端。 */
const SHOP_ITEMS=[
 {id:"summon-ticket",name:"史萊姆召喚券",icon:"ticket",price:80,
  desc:USABLE_ITEMS["summon-ticket"].desc},
 {id:"coin-jar-small",name:"小型金幣罐",icon:"jar",price:12,
  desc:USABLE_ITEMS["coin-jar-small"].desc},
];
let shopTab="slime", shopConfirmId=null, shopPending=false;
let shopQty={}; /* 消耗品一次買多數量（s171），每種各自記 */
let shopSim=false; /* 本機預覽模擬中（後端未啟用） */
/* s162 後端目錄覆蓋層：開市集讀 get_shop_catalog，
   價格／上下架以它為準（管理員後台改了立刻反映）；
   null＝還沒讀到或舊後端未啟用，用寫死價預覽 */
let shopCatalog=null;
function shopCatalogRow(kind,id){
  return shopCatalog?shopCatalog.get(kind+":"+id)||null:null;
}
function shopEffectivePrice(kind,id,fallback){
  const r=shopCatalogRow(kind,id);
  return r&&r.price>0?r.price:(fallback||0);
}
function shopCatalogActive(kind,id){
  if(!shopCatalog) return null; /* 未知，用舊規則 */
  const r=shopCatalogRow(kind,id);
  return !!(r&&r.active);
}
async function refreshShopCatalog(){
  if(shopSim||myIdentity.kind!=="member"||!myIdentity.auth)
    return false;
  try{
    const r=await rpc("get_shop_catalog",{},true);
    if(r&&r.ok&&Array.isArray(r.items)){
      shopCatalog=new Map(r.items.map(x=>[
        x.kind+":"+x.item_id,
        {kind:x.kind,id:x.item_id,
         name:String(x.name||""),icon:String(x.icon||"gift"),
         price:parseInt(x.price,10)||0,active:!!x.active,
         sort:parseInt(x.sort,10)||0}]));
      return true;
    }
  }catch(e){ /* 舊後端未啟用：維持寫死價，不打擾玩家 */ }
  return false;
}
/* 消耗品清單：讀到後端目錄就以它為準（含後台新上架的
   舊道具），說明文字用 USABLE_ITEMS、沒有就給通用句 */
function shopItemsList(){
  if(!shopCatalog) return SHOP_ITEMS;
  return [...shopCatalog.values()]
    .filter(r=>r.kind==="item"&&r.active)
    .sort((a,b)=>a.sort-b.sort)
    .map(r=>({id:r.id,name:r.name||r.id,icon:r.icon,
      price:r.price,
      desc:(USABLE_ITEMS[r.id]||{}).desc
        ||"市集消耗品，買了放進背包。"}));
}
/* 上架判定（s170）：讀到後端目錄以後端 active 為準
   （使用者在管理員後台上架後才出現）；還沒讀到時
   listed:false 的預設下架不進市集／召喚池／揭曉
   輪轉，寫死 price 只是佔位顯示價。 */
const shopListed=e=>{
  const active=shopCatalogActive("slime",e.id);
  return active===null?!!e.price&&e.listed!==false:active;
};
const shopSlimes=()=>DEX_ENTRIES.filter(e=>
  e.kind==="shop"&&!myOwnedSlimes.has(e.id)&&shopListed(e));
/* 召喚池（s170 改定）：上架中全部角色含已擁有，
   下架抽不到；已擁有抽到折算市集價金幣 */
const summonPool=()=>DEX_ENTRIES.filter(e=>
  e.kind==="shop"&&shopListed(e));
function setShopStatus(msg,kind){
  const el=$("#shopStatus"); if(!el) return;
  el.textContent=msg||"";
  el.className="shop-status"+(msg?" show "+(kind||"info"):"");
}
function shopCardSlime(e){
  /* 未買只隱藏編號與名稱（不顯示 ???、不寫揭曉句），
     性格與發源地敘述照常顯示（s116 主人定版） */
  const price=shopEffectivePrice("slime",e.id,e.price);
  const afford=myCoins>=price;
  const confirming=shopConfirmId==="slime:"+e.id;
  return '<article class="shop-card-item">'
    +'<span class="shop-badge">造型・每人限購 1 次</span>'
    +dexSilhouette(e,e.shopColor)
    +'<div class="shop-desc">'+esc(e.trait)
    +'<br>發源地：'+esc(e.origin)+'</div>'
    +(confirming
      ?'<div class="shop-confirm"><span>'+itemIconSvg("coin")+' '
        +price.toLocaleString("zh-TW")+" 認識它？</span>"
        +'<button type="button" class="shop-buy" data-shop-buy="slime:'
        +e.id+'"'+(shopPending?" disabled":"")+">確認購買</button>"
        +'<button type="button" class="shop-cancel" data-shop-cancel="1">再想想</button></div>'
      :'<button type="button" class="shop-buy" data-shop-confirm="slime:'
        +e.id+'"'+(afford?"":" disabled")+">"+itemIconSvg("coin")+" "
        +price.toLocaleString("zh-TW")
        +"</button>")
    +"</article>";
}
function shopItemQty(it){
  const owned=myItems.find(x=>x.id===it.id);
  const room=9999-(owned?owned.qty:0);
  const affordMax=it.price>0?Math.floor(myCoins/it.price):0;
  const max=Math.max(1,Math.min(room,affordMax||1));
  const qty=clamp(parseInt(shopQty[it.id],10)||1,1,max);
  shopQty[it.id]=qty;
  return {qty,max,total:it.price*qty};
}
function shopCardItem(it){
  const {qty,max,total}=shopItemQty(it);
  const afford=myCoins>=total&&qty<=max;
  const confirming=shopConfirmId==="item:"+it.id;
  const owned=myItems.find(x=>x.id===it.id);
  return '<article class="shop-card-item">'
    +'<span class="shop-badge item">消耗品・可重複買</span>'
    +'<span class="shop-ico" aria-hidden="true">'+itemIconSvg(it.id||it.icon)+"</span>"
    +'<div class="shop-name">'+esc(it.name)
    +(owned?'<span class="shop-owned">背包 ×'+owned.qty+"</span>":"")
    +"</div>"
    +'<div class="shop-desc">'+esc(it.desc)+"</div>"
    +'<div class="shop-qty" aria-label="購買數量">'
    +'<button type="button" data-shop-qty-minus="'+it.id+'"'
    +(qty<=1||shopPending?" disabled":"")+'>－</button>'
    +'<input type="number" inputmode="numeric" min="1" max="'+max
    +'" value="'+qty+'" data-shop-qty-input="'+it.id
    +'" aria-label="購買數量">'
    +'<button type="button" data-shop-qty-plus="'+it.id+'"'
    +(qty>=max||shopPending?" disabled":"")+'>＋</button></div>'
    +(confirming
      ?'<div class="shop-confirm"><span>'+itemIconSvg("coin")+' '
        +total.toLocaleString("zh-TW")+" 買 "+qty+" 個？</span>"
        +'<button type="button" class="shop-buy" data-shop-buy="item:'
        +it.id+'"'+(shopPending?" disabled":"")+">確認購買</button>"
        +'<button type="button" class="shop-cancel" data-shop-cancel="1">再想想</button></div>'
      :'<button type="button" class="shop-buy" data-shop-confirm="item:'
        +it.id+'"'+(afford?"":" disabled")+">"+itemIconSvg("coin")+" "
        +total.toLocaleString("zh-TW")
        +"</button>")
    +"</article>";
}
function renderShop(){
  const bal=$("#shopCoinBalance");
  if(bal) bal.textContent=myCoins.toLocaleString("zh-TW");
  $$("[data-shop-tab]").forEach(b=>{
    const on=b.dataset.shopTab===shopTab;
    b.classList.toggle("sel",on);
    b.setAttribute("aria-selected",on?"true":"false");
  });
  const note=$("#shopSimNote");
  if(note){
    note.hidden=!shopSim;
    if(shopSim) note.textContent="預覽模擬中：市集後端（shop.sql）"
      +"尚未啟用，先送你 1,000 試玩金幣在本頁示範——"
      +"不扣真金幣、不寫資料庫，重新整理就還原。";
  }
  const grid=$("#shopGrid"); if(!grid) return;
  if(shopTab==="slime"){
    const list=shopSlimes();
    grid.innerHTML=list.length?list.map(shopCardSlime).join("")
      :'<div class="shop-empty">架上的造型史萊姆都認識了 🎉<br>'
        +"新的族群抵達後會再上架。</div>";
  }else{
    const items=shopItemsList();
    grid.innerHTML=items.length?items.map(shopCardItem).join("")
      :'<div class="shop-empty">消耗品目前都下架了，'
        +"之後再來看看。</div>";
  }
  $$("#shopGrid [data-shop-confirm]").forEach(b=>b.onclick=()=>{
    shopConfirmId=b.dataset.shopConfirm; SFX.pop();
    setShopStatus(""); renderShop();
  });
  $$("#shopGrid [data-shop-cancel]").forEach(b=>b.onclick=()=>{
    shopConfirmId=null; SFX.pop(); renderShop();
  });
  $$("#shopGrid [data-shop-qty-minus]").forEach(b=>b.onclick=()=>{
    const id=b.dataset.shopQtyMinus;
    shopQty[id]=(parseInt(shopQty[id],10)||1)-1;
    shopConfirmId=null; SFX.pop(); renderShop();
  });
  $$("#shopGrid [data-shop-qty-plus]").forEach(b=>b.onclick=()=>{
    const id=b.dataset.shopQtyPlus;
    shopQty[id]=(parseInt(shopQty[id],10)||1)+1;
    shopConfirmId=null; SFX.pop(); renderShop();
  });
  $$("#shopGrid [data-shop-qty-input]").forEach(inp=>{
    inp.onchange=()=>{
      shopQty[inp.dataset.shopQtyInput]=
        parseInt(inp.value,10)||1;
      shopConfirmId=null; renderShop();
    };
  });
  $$("#shopGrid [data-shop-buy]").forEach(b=>b.onclick=()=>{
    const parts=b.dataset.shopBuy.split(":");
    buyShop(parts[0],parts[1],
      parts[0]==="item"?(parseInt(shopQty[parts[1]],10)||1):1);
  });
  refreshIcons();
}
/* 本機預覽模擬購買：規則與後端一致（上限 1／疊數量／
   背包格數），只是不寫後端。 */
function enterShopSim(){
  if(shopSim) return;
  shopSim=true; window.__shopSim=true;
  myCoins+=1000; /* 試玩金幣，只在本頁顯示 */
  renderBackpack();
}
function shopSimBuy(kind,id,qty){
  qty=kind==="item"?clamp(parseInt(qty,10)||1,1,9999):1;
  enterShopSim();
  if(kind==="slime"){
    const e=DEX_ENTRIES.find(x=>x.id===id);
    if(!e||myOwnedSlimes.has(id))
      return {ok:false,error:"already_owned"};
    const price=shopEffectivePrice("slime",id,e.price);
    if(myCoins<price) return {ok:false,error:"insufficient"};
    myCoins-=price; myOwnedSlimes.add(id);
    renderBackpack();
    return {ok:true,granted_slime:id};
  }
  const it=shopItemsList().find(x=>x.id===id);
  if(!it) return {ok:false,error:"not_found"};
  if(myCoins<it.price*qty) return {ok:false,error:"insufficient"};
  const slot=myItems.find(x=>x.id===id);
  if(!slot&&myItems.length>=BACKPACK_PAGES*BACKPACK_PER_PAGE)
    return {ok:false,error:"backpack_full"};
  if((slot?slot.qty:0)+qty>9999) return {ok:false,error:"overflow"};
  myCoins-=it.price*qty;
  if(slot) slot.qty+=qty;
  else myItems.push({id:it.id,name:it.name,icon:it.icon,qty});
  renderBackpack();
  return {ok:true,granted_item:it.id,granted_qty:qty};
}
async function buyShop(kind,id,qty){
  qty=kind==="item"?clamp(parseInt(qty,10)||1,1,9999):1;
  if(shopPending) return;
  shopPending=true; renderShop();
  setShopStatus("購買中…","info");
  const letter=myIdentity.letter;
  let r;
  if(shopSim){
    r=shopSimBuy(kind,id,qty);
  }else{
    /* 買 1 個走舊簽名（s171 SQL 跑完前也能買）；
       多數量走 p_qty 新簽名，後端一次扣總價入帳 N 個 */
    r=await walletRpc("buy_shop_item",qty>1
      ?{p_kind:kind,p_item_id:id,p_qty:qty}
      :{p_kind:kind,p_item_id:id});
    if(r&&!r.ok&&r.error==="not_enabled"&&qty>1)
      r={ok:false,error:"multi_not_enabled"};
    /* 後端未啟用：切預覽模擬示範，不假裝真買到 */
    else if(r&&!r.ok&&r.error==="not_enabled")
      r=shopSimBuy(kind,id,qty);
  }
  shopPending=false; shopConfirmId=null;
  if(myIdentity.kind!=="member"||myIdentity.letter!==letter)
    return; /* 購買期間登出／換人，結果不套到下一個人 */
  if(r&&r.ok){
    if(!shopSim) updateSavedProfile(); /* 快照跟著後端新值 */
    if(kind==="slime"){
      const e=DEX_ENTRIES.find(x=>x.id===id);
      setShopStatus("認識了"+(e?e.name:"新夥伴")
        +"！它已從市集消失，去「造型」圖鑑看它的故事吧。"
        +(shopSim?"（預覽模擬）":""),"ok");
      /* 購買揭曉動畫：剪影脈動後揭曉名字與故事 */
      openReveal({kind:"buy-slime",slimeId:id,
        simNote:shopSim?"預覽模擬：不扣真金幣、不寫資料庫，重新整理還原。":""});
    }else{
      const it=shopItemsList().find(x=>x.id===id);
      const slot=myItems.find(x=>x.id===id);
      setShopStatus("買到"+(it?it.name:"物品")+" ×"+qty
        +"，已放進背包"+(slot?"（目前 ×"+slot.qty+"）":"")+"。"
        +(shopSim?"（預覽模擬）":""),"ok");
      SFX.wave(); confettiBurst(45);
    }
  }else{
    const msgs={
      insufficient:"金幣不夠，先去賺一點再來吧。",
      already_owned:"這隻已經認識了，市集不會再賣第二次。",
      backpack_full:"背包格子滿了，清出空格再買。",
      overflow:"這個物品在背包已達上限。",
      not_found:"這個商品已下架，重新整理市集看看。",
      not_approved:"登入狀態已失效，請重新登入後再買。",
      multi_not_enabled:"一次買多數量尚未啟用，請聯絡管理員跑 s171 SQL，或先買 1 個。",
    };
    setShopStatus(msgs[(r&&r.error)]
      ||"連不上伺服器，請稍後再試；若金幣已扣，商品會在背包／圖鑑裡。",
      "err");
    SFX.err();
  }
  renderShop();
}
$("#shopBtn").onclick=()=>{
  if(!inHall()) return;
  shopConfirmId=null; setShopStatus("");
  renderShop();
  $("#shopOverlay").classList.add("show"); SFX.pop();
  /* 開市集向後端對一次餘額與已買清單（買過的造型
     在別台裝置也消失）；模擬中不對，免得洗掉示範。
     回傳沒有 owned_slimes＝shop.sql 還沒跑，市集後端
     未啟用：直接切預覽模擬送試玩金幣示範（不然金幣
     不夠的人連第一筆都買不了、看不到流程）。 */
  if(!shopSim){
    refreshShopCatalog().then(()=>renderShop());
    refreshWallet().then(r=>{
      if(r&&((r.ok&&!Array.isArray(r.owned_slimes))
          ||r.error==="not_enabled"))
        enterShopSim();
      renderShop();
    });
  }
};
$$("[data-shop-tab]").forEach(b=>b.onclick=()=>{
  shopTab=b.dataset.shopTab; shopConfirmId=null;
  SFX.pop(); setShopStatus(""); renderShop();
});

/* ================= 道具使用＋揭曉動畫 =================
   召喚券／金幣罐在背包點選使用：消耗與抽獎在後端
   use_item 單一交易完成（assets/item-use.sql：鎖列驗
   持有量→消耗 1 個→後端依權重抽→發放）。一次使用
   多個時前端依序呼叫既有 RPC N 次，每次都等後端定案
   才用下一個；中途失敗就停下，揭曉卡列出已成功的
   每一隻／每個金額與失敗原因，不假裝全成功。前端
   拿到全部結果才播揭曉動畫，改前端或連點都重抽不了。
   機率（後端 SQL 與本機模擬同一套，s170 改定）：
   召喚：先擲 95% 原身型（11–20）／5% 裝扮型
   （23–32）選型，型內上架中全部角色（含已擁有）
   平均隨機；未擁有開通、已擁有折算市集價×1.5金幣（無條件進位）；
   一型無上架改抽另一型，兩型皆無上架不消耗。圖鑑
   不標類型，分型只在這裡與後端目錄 slime_type。
   金幣罐：5–25 金幣權重 = 0.8^|金額-10|（離 10
   越遠越低）。
   後端未啟用（use_item 不存在）時切本機預覽模擬：
   同機率在本頁抽、揭曉動畫照播，但不消耗真道具、
   不開通真造型、不入真金幣、不進本機快照，重新
   整理還原，揭曉卡上有標示；SQL 跑完自動變真使用。
   購買造型成功也共用這座揭曉舞台。 */
let revealTimer=null, revealCycle=null, revealSkip=null;
function closeReveal(){
  clearTimeout(revealTimer); clearInterval(revealCycle);
  revealTimer=revealCycle=revealSkip=null;
  const ov=$("#revealOverlay");
  if(ov) ov.classList.remove("show");
}
function weightedPick(list,weightFn){
  let total=0;
  const weights=list.map(x=>{ const w=weightFn(x); total+=w; return w; });
  let roll=Math.random()*total;
  for(let i=0;i<list.length;i++){
    roll-=weights[i];
    if(roll<=0) return list[i];
  }
  return list[list.length-1];
}
/* 召喚分型（s170）：11–20 原身型、23–32 裝扮型；
   先擲 95/5 選型、型內平均隨機，一型無上架 fallback
   另一型。pool 是上架中全部角色（summonPool，含已
   擁有），下架不在池裡。 */
const summonTypeOf=e=>e.no>=23&&e.no<=32?"dressed"
  :e.no>=11&&e.no<=20?"original":null;
function pickSummonSlime(pool){
  const typed=pool.filter(e=>summonTypeOf(e));
  if(!typed.length) return null;
  const want=Math.random()<0.95?"original":"dressed";
  const first=typed.filter(e=>summonTypeOf(e)===want);
  const list=first.length?first
    :typed.filter(e=>summonTypeOf(e)!==want);
  return list[Math.floor(Math.random()*list.length)];
}
/* 本機預覽模擬使用：規則與後端一致，只是不寫後端 */
function simUseItem(id){
  const slot=myItems.find(x=>x.id===id);
  if(!slot||slot.qty<1) return {ok:false,error:"insufficient_item"};
  if(id==="summon-ticket"){
    const pool=summonPool();
    const e=pickSummonSlime(pool);
    if(!e) return {ok:false,error:"all_owned"};
    slot.qty-=1;
    if(slot.qty<=0) myItems=myItems.filter(x=>x!==slot);
    const dup=myOwnedSlimes.has(e.id);
    const coins=dup?Math.ceil(
      shopEffectivePrice("slime",e.id,e.price)*1.5):0;
    if(dup) myCoins+=coins; else myOwnedSlimes.add(e.id);
    renderBackpack();
    return {ok:true,granted_slime:e.id,duplicate:dup,
      granted_coins:coins,granted_slime_price:
        shopEffectivePrice("slime",e.id,e.price)};
  }
  const vals=[]; for(let v=5;v<=25;v++) vals.push(v);
  const coins=weightedPick(vals,v=>Math.pow(0.8,Math.abs(v-10)));
  slot.qty-=1;
  if(slot.qty<=0) myItems=myItems.filter(x=>x!==slot);
  myCoins+=coins;
  renderBackpack();
  return {ok:true,granted_coins:coins};
}
function itemUseErrorText(error){
  const msgs={
    all_owned:"目前沒有上架中的造型史萊姆，召喚券先留著（沒有消耗）。",
    insufficient_item:"背包裡沒有足夠的這個道具了。",
    not_usable:"這個道具不能這樣使用。",
    not_approved:"登入狀態已失效，請重新登入後再使用。",
    not_enabled:"道具使用功能尚未啟用。",
  };
  return msgs[error]
    ||"連不上伺服器，請稍後再試；若道具已消耗，結果會在背包／圖鑑裡。";
}
/* 單次使用：後端 use_item 一次只處理 1 個，一次使用
   多個就由 useBackpackItem 依序呼叫這裡 N 次，不必
   新增 SQL。回應只套用到發起使用的同一張身分證，
   使用途中登出／換人不會把結果套到下一個人。 */
async function useItemOnce(id,letter){
  const sameUser=()=>myIdentity.kind==="member"
    &&myIdentity.letter===letter;
  if(shopSim||itemUseSim)
    return {r:simUseItem(id),sim:true};
  if(!sameUser()||!myIdentity.auth)
    return {r:{ok:false,error:"not_approved"},sim:false};
  try{
    const r=await rpc("use_item",{p_item_id:id},true);
    if(r&&Array.isArray(r.items)&&sameUser())
      setBackpackData(r.coins,r.items,r.owned_slimes);
    return {r:r||{ok:false,error:"server_error"},sim:false};
  }catch(e){
    /* 後端未啟用：切預覽模擬示範揭曉，不假裝真用掉 */
    if(rpcNotEnabled(e)&&sameUser()){
      itemUseSim=true;
      return {r:simUseItem(id),sim:true};
    }
    return {r:{ok:false,error:rpcNotEnabled(e)
      ?"not_enabled":"offline"},sim:false};
  }
}
async function useBackpackItem(id,qty){
  const def=USABLE_ITEMS[id];
  if(bpUsePending||!def) return;
  const requested=Math.max(1,parseInt(qty,10)||1);
  const max=itemUseMax(id);
  if(max<=0){
    setBpStatus(id==="summon-ticket"&&summonPool().length===0
      ?itemUseErrorText("all_owned")
      :itemUseErrorText("insufficient_item"),"err");
    SFX.err(); renderBackpack(); return;
  }
  const total=Math.min(requested,max);
  bpUsePending=true;
  hideItemPop();
  if(total>1)
    setBpStatus("使用中…已完成 0 / "+total+" "+def.unit,"info");
  const letter=myIdentity.letter;
  const results=[];
  let failure=null, sim=false;
  for(let i=0;i<total;i++){
    if(myIdentity.kind!=="member"||myIdentity.letter!==letter){
      failure={error:"identity_changed",at:i+1,unknown:false};
      break;
    }
    const once=await useItemOnce(id,letter);
    sim=sim||once.sim;
    if(myIdentity.kind!=="member"||myIdentity.letter!==letter){
      failure={error:"identity_changed",at:i+1,unknown:false};
      break;
    }
    const r=once.r;
    if(!r||!r.ok){
      const error=(r&&r.error)||"server_error";
      failure={error,at:i+1,
        unknown:!["all_owned","insufficient_item","not_usable",
          "not_approved","not_enabled"].includes(error)};
      break;
    }
    if(id==="summon-ticket"){
      if(!r.granted_slime){
        failure={error:"missing_result",at:i+1,unknown:true};
        break;
      }
      results.push({id:r.granted_slime,
        duplicate:!!r.duplicate,
        coins:parseInt(r.granted_coins,10)||0});
    }else{
      const coins=parseInt(r.granted_coins,10);
      if(!Number.isFinite(coins)){
        failure={error:"missing_result",at:i+1,unknown:true};
        break;
      }
      results.push(coins);
    }
    if(total>1&&i+1<total)
      setBpStatus("使用中…已完成 "+(i+1)+" / "+total
        +" "+def.unit,"info");
  }
  bpUsePending=false;
  if(myIdentity.kind!=="member"||myIdentity.letter!==letter)
    return; /* 使用期間登出／換人，結果不套到下一個人 */
  const remain=(myItems.find(x=>x.id===id)||{}).qty||0;
  if(!remain) bpSelItem=null;
  renderBackpack();
  if(results.length){
    if(!sim) updateSavedProfile(); /* 快照跟著後端新值 */
    setBpStatus("");
    const simNote=sim?"預覽模擬：道具使用後端（item-use.sql）尚未啟用，"
      +"這次不消耗真道具、不開通真造型、不入真金幣，重新整理還原。":"";
    let partialNote="";
    if(failure){
      const reason=failure.error==="missing_result"
        ?"伺服器沒有回傳這次結果，請看背包／圖鑑確認。"
        :itemUseErrorText(failure.error);
      partialNote="已成功 "+results.length+" / "+total+" "+def.unit
        +"；第 "+failure.at+" "+def.unit+"停止："+reason
        +(failure.unknown
          ?"這次是否已消耗請以背包／圖鑑為準。"
          :"其餘 "+(total-results.length)+" "+def.unit+"未使用。");
    }
    if(id==="summon-ticket")
      openReveal({kind:"summon",slimeId:results[0].id,
        slimeIds:results.map(x=>x.id),summonResults:results,
        itemId:id,remainQty:remain,
        requested:total,partialNote,simNote});
    else
      openReveal({kind:"coin-jar",coins:results.reduce((a,b)=>a+b,0),
        coinAmounts:results,itemId:id,remainQty:remain,
        requested:total,partialNote,simNote});
    return;
  }
  setBpStatus(itemUseErrorText(failure&&failure.error),"err");
  SFX.err();
}
/* 揭曉舞台：先播程式動畫（召喚剪影輪轉／購買剪影
   脈動／金幣罐搖晃），再揭曉結果（史萊姆彈出＋名字
   故事／金幣噴出＋數字跳動）。點舞台或外面跳過動畫
   直接看結果；結果已定案，跳過／關閉都不重抽。 */
function openReveal(opts){
  const ov=$("#revealOverlay"), stage=$("#revealStage");
  if(!ov||!stage) return;
  clearTimeout(revealTimer); clearInterval(revealCycle);
  const reduced=window.matchMedia
    &&matchMedia("(prefers-reduced-motion: reduce)").matches;
  const e=opts.slimeId
    ?DEX_ENTRIES.find(x=>x.id===opts.slimeId):null;
  const slimeIds=Array.isArray(opts.slimeIds)&&opts.slimeIds.length
    ?opts.slimeIds:(opts.slimeId?[opts.slimeId]:[]);
  const coinAmounts=Array.isArray(opts.coinAmounts)
    ?opts.coinAmounts:[];
  const summonResults=Array.isArray(opts.summonResults)
    ?opts.summonResults:[];
  const requested=Math.max(1,parseInt(opts.requested,10)||1);
  ov.classList.add("show");
  SFX.pop();
  /* ---- 動畫段 ---- */
  if(opts.kind==="coin-jar"){
    stage.innerHTML='<div class="reveal-roll">'
      +'<div class="reveal-jar" aria-hidden="true">'+itemIconSvg("jar")+'</div>'
      +'<div class="reveal-roll-txt">開罐中…'
      +(requested>1?"（"+requested+" 個）":"")+"</div></div>";
  }else if(opts.kind==="summon"){
    const pool=DEX_ENTRIES.filter(x=>x.kind==="shop"
      &&shopListed(x));
    let i=Math.floor(Math.random()*pool.length);
    stage.innerHTML='<div class="reveal-roll">'
      +'<div class="reveal-roll-art" id="revealRollArt"></div>'
      +'<div class="reveal-roll-txt">'+itemIconSvg("ticket")+' 召喚中…'
      +(requested>1?"（"+requested+" 張）":"")+"</div></div>";
    const art=$("#revealRollArt");
    const spin=()=>{
      const c=pool[i++%pool.length];
      if(art) art.innerHTML=dexSilhouette(c,c.shopColor);
    };
    spin();
    if(!reduced) revealCycle=setInterval(spin,90);
  }else{ /* buy-slime */
    stage.innerHTML='<div class="reveal-roll">'
      +'<div class="reveal-roll-art reveal-pulse">'
      +(e?dexSilhouette(e,e.shopColor):"")+"</div>"
      +'<div class="reveal-roll-txt">認識中…</div></div>';
  }
  /* ---- 揭曉段 ---- */
  let finished=false;
  const finish=()=>{
    if(finished) return;
    finished=true;
    clearTimeout(revealTimer); clearInterval(revealCycle);
    revealTimer=revealCycle=revealSkip=null;
    const simNote=opts.simNote
      ?'<div class="reveal-sim-note">'+esc(opts.simNote)+"</div>":"";
    const partialNote=opts.partialNote
      ?'<div class="reveal-partial-note">'
        +esc(opts.partialNote)+"</div>":"";
    const again=opts.itemId&&opts.remainQty>0&&!opts.partialNote
      &&(opts.kind!=="summon"||summonPool().length>0)
      ?'<button type="button" class="shop-buy" id="revealAgain">'
        +(opts.kind==="summon"?"再召喚一張":"再開一個")
        +"（剩 ×"+opts.remainQty+")</button>":"";
    if(opts.kind==="coin-jar"){
      let burst="";
      for(let i=0;i<14;i++){
        const dx=Math.round((Math.random()-0.5)*260);
        const dy=Math.round(-40-Math.random()*130);
        burst+='<span class="reveal-coin" style="--dx:'+dx
          +"px;--dy:"+dy+"px;--rot:"
          +Math.round((Math.random()-0.5)*360)
          +'deg;animation-delay:'+(i*35)+'ms">'+itemIconSvg("coin")+'</span>';
      }
      const coinList=(coinAmounts.length>1||opts.partialNote)
        ?'<div class="reveal-batch-list reveal-coin-list">'
          +coinAmounts.map((amount,i)=>
            '<span class="reveal-coin-item">第 '+(i+1)
            +" 個 +"+amount+"</span>").join("")
          +"</div>":"";
      stage.innerHTML='<div class="reveal-result">'
        +'<div class="reveal-burst" aria-hidden="true">'+burst
        +'<span class="reveal-jar-open">'+itemIconSvg("jar")+'</span></div>'
        +'<div class="reveal-title">'
        +(requested>1?"共開出 ":"開出 ")
        +'<span class="reveal-coins-num" id="revealCoinsNum">0</span>'
        +" 金幣！</div>"
        +coinList
        +'<div class="reveal-sub">'
        +(requested>1?"已開 "+coinAmounts.length+" 個，":"")
        +"目前金幣 "+myCoins.toLocaleString("zh-TW")
        +"，已入帳。</div>"
        +partialNote+simNote
        +'<div class="reveal-actions">'+again
        +'<button type="button" class="shop-cancel" id="revealClose">關閉</button>'
        +"</div></div>";
      /* 數字跳動：0 跳到開出金額 */
      const num=$("#revealCoinsNum"), target=opts.coins||0;
      if(reduced||!num){ if(num) num.textContent=target; }
      else{
        const t0=performance.now();
        const tick=t=>{
          const p=Math.min(1,(t-t0)/700);
          num.textContent=Math.round(target*(1-Math.pow(1-p,3)));
          if(p<1&&num.isConnected) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }
    }else if(opts.kind==="summon"
        &&(slimeIds.length>1||opts.partialNote)){
      const slimeList='<div class="reveal-batch-list '
        +'reveal-slime-grid">'
        +slimeIds.map((id,idx)=>{
          const entry=DEX_ENTRIES.find(x=>x.id===id);
          const dup=summonResults[idx]
            &&summonResults[idx].duplicate;
          const spr=entry?dexSpriteUrl(entry.id):null;
          return '<div class="reveal-slime-item">'
            +(spr?'<img src="'+spr+'" alt="" draggable="false">'
              :entry?dexSilhouette(entry,entry.shopColor)
              :'<span aria-hidden="true">'+itemIconSvg("ticket")+'</span>')
            +'<div class="reveal-slime-name">'
            +esc(entry?entry.name:"新夥伴")
            +(dup?"（已擁有，+"+summonResults[idx].coins
              +" 金幣）":"")+"</div></div>";
        }).join("")+"</div>";
      stage.innerHTML='<div class="reveal-result">'
        +'<div class="reveal-title">召喚成功！共 '
        +slimeIds.length+" 隻</div>"
        +slimeList
        +'<div class="reveal-sub">新抽到的已開通；已擁有的'
        +"已折算市集價×1.5金幣入帳。</div>"
        +partialNote+simNote
        +'<div class="reveal-actions">'+again
        +'<button type="button" class="shop-buy" id="revealDex">去造型・圖鑑</button>'
        +'<button type="button" class="shop-cancel" id="revealClose">關閉</button>'
        +"</div></div>";
      const dexBtn=$("#revealDex");
      if(dexBtn) dexBtn.onclick=()=>{
        closeReveal(); closeBackpack();
        $("#shopOverlay").classList.remove("show");
        openStylePanel();
        if(e){ styleSelId=e.id; buildStylePanel(true,false); }
      };
    }else{
      const spr=e?dexSpriteUrl(e.id):null;
      const dup1=opts.kind==="summon"&&summonResults[0]
        &&summonResults[0].duplicate;
      stage.innerHTML='<div class="reveal-result">'
        +'<div class="reveal-art">'
        +(spr?'<img src="'+spr+'" alt="" draggable="false">'
          :e?dexSilhouette(e,e.shopColor):"")
        +"</div>"
        +'<div class="reveal-title">'
        +(dup1?"抽到已擁有的夥伴！"
          :opts.kind==="summon"?"召喚成功！":"認識了新夥伴！")
        +"</div>"
        +'<div class="reveal-name">'+esc(e?e.name:"新夥伴")+"</div>"
        +(e?'<div class="reveal-sub">'+esc(e.trait)
          +"<br>發源地："+esc(e.origin)+"</div>":"")
        +(dup1
          ?'<div class="reveal-sub">已折算市集價×1.5 +'
            +summonResults[0].coins+" 金幣入帳，目前金幣 "
            +myCoins.toLocaleString("zh-TW")+"。</div>"
          :'<div class="reveal-sub">已開通，去「造型・圖鑑」'
            +"就能選它當造型、看它的故事。</div>")
        +partialNote+simNote
        +'<div class="reveal-actions">'+again
        +'<button type="button" class="shop-buy" id="revealDex">去造型・圖鑑</button>'
        +'<button type="button" class="shop-cancel" id="revealClose">關閉</button>'
        +"</div></div>";
      const dexBtn=$("#revealDex");
      if(dexBtn) dexBtn.onclick=()=>{
        closeReveal(); closeBackpack();
        $("#shopOverlay").classList.remove("show");
        openStylePanel();
        if(e){ styleSelId=e.id; buildStylePanel(true,false); }
      };
    }
    const againBtn=$("#revealAgain");
    if(againBtn) againBtn.onclick=()=>{
      closeReveal(); useBackpackItem(opts.itemId); };
    const closeBtn=$("#revealClose");
    if(closeBtn) closeBtn.onclick=()=>{ SFX.pop(); closeReveal(); };
    SFX.wave(); confettiBurst(60);
    refreshIcons();
  };
  revealSkip=finish;
  stage.onclick=()=>{ if(revealSkip) revealSkip(); };
  revealTimer=setTimeout(finish,
    reduced?60:opts.kind==="summon"?1500:1200);
}

/* ================= excel boss key ================= */
function buildExcel(){
  const rows=[["部門","一月","二月","三月","四月","五月","六月","合計"],
    ["營運部","128,400","131,200","129,800","135,600","138,100","140,300","803,400"],
    ["行銷部","86,500","92,300","88,900","95,400","97,200","99,800","560,100"],
    ["研發部","210,000","215,500","208,300","220,100","225,600","230,400","1,309,900"],
    ["人事部","54,200","53,800","55,100","54,600","56,300","55,900","329,900"],
    ["財務部","47,600","48,100","47,900","49,200","48,800","50,100","291,700"],
    ["客服部","63,300","65,700","62,400","66,800","68,100","67,500","393,800"],
    ["總務部","38,900","39,400","38,200","40,100","41,300","40,600","238,500"],
    ["小計","628,900","646,000","630,600","661,800","675,400","684,600","3,927,300"],
    ["預算上限","650,000","650,000","650,000","680,000","680,000","700,000","4,010,000"],
    ["剩餘額度","21,100","4,000","19,400","18,200","4,600","15,400","82,700"],
    ["執行率","96.8%","99.4%","97.0%","97.3%","99.3%","97.8%","97.9%"]];
  let html="<table><tr><th></th>"+"ABCDEFGH".split("").map(c=>"<th>"+c+"</th>").join("")+"</tr>";
  rows.forEach((r,i)=>{
    html+="<tr><th>"+(i+1)+"</th>"+r.map((v,j)=>
      '<td class="'+(j===0?"lbl":"")+(i===0?" head":"")+(i===2&&j===1?" sel":"")+'">'+v+"</td>").join("")+"</tr>";
  });
  for(let i=rows.length;i<26;i++)
    html+="<tr><th>"+(i+1)+"</th>"+"<td></td>".repeat(8)+"</tr>";
  $("#xlGrid").innerHTML=html+"</table>";
}
let excelReturnFocus=null;
function toggleExcel(on){
  const x=$("#excel");
  x.classList.toggle("show",on);
  x.setAttribute("aria-hidden",on?"false":"true");
  syncTabTitle(); /* 偽裝畫面開著時分頁標題／圖示也一起偽裝 */
  if(on){
    /* 記住進偽裝前的焦點（打字中／場景），Esc 返回時還原 */
    const a=appDoc().activeElement;
    excelReturnFocus=(a&&(/INPUT|TEXTAREA|SELECT/.test(a.tagName)
      ||a.isContentEditable||a.id==="scene"))?a:null;
    if(window.confetti&&confetti.reset) confetti.reset(); $("#xlExit").focus();
  }else if(excelReturnFocus&&excelReturnFocus.isConnected){
    excelReturnFocus.focus(); excelReturnFocus=null;
  }
}
$("#bossBtn").onclick=()=>toggleExcel(true);
$("#xlExit").onclick=()=>toggleExcel(false);

