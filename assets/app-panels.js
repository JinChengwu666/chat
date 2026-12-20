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
  const nm=$("#previewName");
  if(nm) nm.textContent=(me.name||"我")+"・"
    +slimeDef(myLook).name;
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
  previewChar.look=myLook;
  previewChar._t=now/1000;
  const g=previewCanvas.getContext("2d");
  g.clearRect(0,0,666,1044);
  g.save();
  g.translate(333,933);
  g.fillStyle=pxShadowColor(slimeDef(myLook).c,.3);
  g.beginPath(); g.ellipse(0,0,141,36,0,0,7); g.fill();
  slimeDrawChar(g,previewChar,dt||0.016,460);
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
  drawStylePreview(now,dt);
  stylePreviewRAF=appWin().requestAnimationFrame(stylePreviewLoop);
}
function openStylePanel(){
  buildStylePanel();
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
    drag={x:e.clientX,acc:0};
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
  const end=()=>{ drag=null; };
  cv.addEventListener("pointerup",end);
  cv.addEventListener("pointercancel",end);
})();
function buildStylePanel(){
  updatePreviewSummary();
  /* 我的造型只選十隻元素史萊姆（s88 資料庫抓圖）。
     格子用清單的 sprite 單圖；素材未上傳／抓不到時
     顯示友善提示＋重試，十隻名稱照常可先選，look
     存 slime id 同步即時，素材一到自動換上不破圖。 */
  const cur=normalizeLook(myLook);
  const list=slimePanelList();
  const notice=SlimeAssets.status==="ready"?""
    :'<div class="slime-notice" role="status">'
    +(SlimeAssets.status==="error"
      ?"史萊姆素材還沒上傳或暫時抓不到，先選好喜歡的，素材到齊會自動換上。"
      :"史萊姆素材載入中…")
    +'<button type="button" class="slime-retry" id="slimeRetry">重新抓取</button></div>';
  $("#styleOpts").innerHTML=
    '<div class="opt-section"><h3>元素史萊姆</h3>'
    +notice
    +'<div class="creature-grid">'
    +list.map(cr=>{
      const thumb=cr.sprite?slimeImgUrl(cr.sprite):null;
      /* 選擇列表只顯示屬性（水／火／葉…），不帶「史萊姆」 */
      const label=cr.name.replace(/史萊姆$/,"");
      return '<button class="creature-opt'+(cur.slime===cr.id?" sel":"")
      +'" data-slime="'+cr.id
      +'" aria-pressed="'+(cur.slime===cr.id?"true":"false")
      +'" aria-label="'+label+'">'
      +(thumb
        ?'<img src="'+thumb+'" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
        :'<span class="slime-dot" style="background:'+cr.c+'" aria-hidden="true"></span>')
      +'<span>'+label+"</span></button>";}).join("")
    +"</div></div>";
  const retry=$("#slimeRetry");
  if(retry) retry.onclick=()=>{ SFX.pop();
    loadSlimeManifest(true); };
  $$("#styleOpts [data-slime]").forEach(b=>b.onclick=()=>{
    myLook=normalizeLook(Object.assign({},myLook,
      {slime:b.dataset.slime,v:CREATURE_LOOK_V}));
    me.look=myLook;
    rebuildLook(me); buildStylePanel(); renderOnline(); SFX.pop();
    slimePreloadLook(myLook);
    syncMemberProfile(); /* 身分證登入者：造型存回身分證 */
    if(ONLINE&&Net) Net.trackPresence();
    setExpression(me,"love",900); floatEmoji(me,"✨");
    previewHappy(); /* preview redraws every frame from myLook */
  });
}
$("#styleBtn").onclick=()=>openStylePanel();
$("#randomLook").onclick=()=>{
  /* 隨機換一隻史萊姆（不重複目前這隻），look 存
     slime id 同步 presence＋身分證，大家即時看到 */
  const pool=slimePanelList()
    .filter(cr=>cr.id!==normalizeLook(myLook).slime);
  const pickSlime=pool[Math.floor(rand(0,pool.length))];
  if(!pickSlime) return;
  myLook=normalizeLook(Object.assign({},myLook,{
    slime:pickSlime.id,v:CREATURE_LOOK_V}));
  me.look=myLook;
  rebuildLook(me); buildStylePanel(); renderOnline(); SFX.boing(); confettiBurst(30);
  slimePreloadLook(myLook);
  syncMemberProfile();
  if(ONLINE&&Net) Net.trackPresence();
  previewHappy();
};
/* ================= 圖鑑：世界故事＋史萊姆圖鑑 =================
   世界「聊聊界」：大廳是世界的心臟、個人房是每隻
   史萊姆的小窩。每隻史萊姆一筆 DEX_ENTRIES：編號、
   名稱、發源地、種族背景、經歷、性格、喜好、
   恐懼、與其他史萊姆的關係；已開通（unlocked）顯示
   CG 卡（定版呈現：每隻只上一張乾淨 CG 情境照，
   擬人化像素風、參考經歷、滿版 1408×1760，
   情境照本身沒有星星／編號／名稱、不做其他圖；
   不加外框，情境照滿版貼齊四邊，只疊共用
   整合層與編號：左上編號徽章、右上星星水平排列、
   下方名牌（名稱＋發源地），全部程式疊加、文字以
   本清單資料為準，十隻共用同一套。素材同站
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
      "星空史萊姆負責編纂這本圖鑑。目前已有十個族群與基地建立連結、正式開通，旅人可以選它們的姿態。更遠的地方還有許多族群正在路上：它們的身影先以黑剪影出現在圖鑑裡，名字與故事被星塵封印著。等它們抵達大廳的那天，剪影會染上顏色，封印的故事也會一頁一頁揭曉。"]},
  ],
  foot:"圖鑑收錄進度會隨著新族群開通慢慢增加。下一隻抵達大廳的，會是誰呢？",
};
const DEX_ENTRIES=[
 {no:1,id:"water",name:"水史萊姆",unlocked:true,trait:"溫和包容・天生的調解者",
  origin:"泉源湖・湖心泉眼",cg:"assets/slime/cg/water.webp.txt?v=20261220s102",stars:3,layered:true,
  story:"水族誕生在聊聊界最清澈的泉源湖。湖心泉眼日夜湧出帶著笑聲的泉水，第一隻水史萊姆就是在泉眼邊凝結成形的，身體裡至今還留著一小圈不停轉動的漩渦。",
  life:"它是第一隻抵達大廳的史萊姆，還幫忙把大廳的水杯一杯杯斟滿。後來每有新族群來到基地，都是它先遞上一杯水、聽對方把話說完，再慢慢介紹大家認識。",
  likes:"泡在溫水裡發呆、聽雨聲、幫大家倒茶",
  fears:"身體被曬到乾掉、大家吵架時被夾在中間",
  relations:"與冰史萊姆是同源的遠親；最照顧怕熱的火史萊姆，夏天總替它留一杯涼水。"},
 {no:2,id:"fire",name:"火史萊姆",unlocked:true,trait:"熱情直率・行動派",
  origin:"暖爐小屋・熔心山腳的壁爐邊",cg:"assets/slime/cg/fire.webp.txt?v=20261220s102",stars:3,layered:true,
  story:"火族守著聊聊界最古老的一顆火種，住在熔心山腳的暖爐小屋。屋裡的壁爐從世界誕生那天起就沒有熄過，大廳壁爐裡的火，正是從這裡分出去的。",
  life:"小時候它太興奮，把小屋的窗簾燒出一個洞，被長老罰守壁爐一整年。守著守著，它學會了控制火候，現在大廳冬天最暖的那個位置，都是它提前去烘熱的。",
  likes:"烤棉花糖、冬天窩在壁爐邊、熱鬧的聚會",
  fears:"被水潑到、火種熄滅、冷場",
  relations:"和水史萊姆是吵不散的好友；把冰史萊姆當需要保護的弟弟，總怕它融化。"},
 {no:3,id:"leaf",name:"葉史萊姆",unlocked:true,trait:"好奇心旺盛・樂天派",
  origin:"芽芽溪谷・林間小溪邊",cg:"assets/slime/cg/leaf.webp.txt?v=20261220s102",stars:3,layered:true,
  story:"葉族誕生在芽芽溪谷的林間小溪邊。春天第一片新芽落進溪水，與果凍凝在一起，長成了頭頂冒著小芽的葉史萊姆，身體裡封存著整片森林的綠。",
  life:"它曾沿著溪流一路漂流到大廳，途中收集了三十七種葉子。現在它負責照顧大廳的盆栽，每片新葉子冒出來，它都要拉著大家一起看。",
  likes:"曬太陽、收集形狀特別的葉子、下雨後的泥土味",
  fears:"被蟲咬、秋天掉光頭頂的芽、太久沒曬太陽",
  relations:"森林史萊姆是它的表親，兩隻常一起研究植物；和土史萊姆是種花搭檔。"},
 {no:4,id:"angel",name:"天使史萊姆",unlocked:true,trait:"溫柔體貼・有點迷糊",
  origin:"雲端宮殿・晨光雲海之上",cg:"assets/slime/cg/angel.webp.txt?v=20261220s102",stars:5,layered:true,
  story:"天使族住在聊聊界最高的雲端宮殿，晨光每天先照到它們的羽毛。傳說只要有人在大廳裡難過，雲端就會飄下一根羽毛，落在那個人肩上。",
  life:"它本來負責在雲端敲晨鐘，卻常常睡過頭，把晨光敲成午光。後來它自願下凡住進大廳，說這樣比較不會錯過大家需要安慰的時候。",
  likes:"羽毛枕頭、熱牛奶、聽別人說心事",
  fears:"打雷、翅膀被弄濕、有人哭卻找不到人安慰",
  relations:"和暗黑史萊姆是意外的知己，一個管白天、一個管夜晚；星空史萊姆常請它幫忙整理圖鑑。"},
 {no:5,id:"dark",name:"暗黑史萊姆",unlocked:true,trait:"安靜害羞・外冷內熱",
  origin:"夜幕森林・影子井邊",cg:"assets/slime/cg/dark.webp.txt?v=20261220s102",stars:4,layered:true,
  story:"暗黑族誕生在夜幕森林深處的影子井。井裡收藏著聊聊界所有的影子與夢，暗黑史萊姆的身體因此染上深紫，還閃著一點一點的夢的碎片。",
  life:"它一度怕大家討厭黑暗，躲在森林裡不敢來大廳。直到天使史萊姆帶著一盞小燈去找它，說「沒有夜晚，星星就看不見了」，它才第一次走進大廳，坐在最角落的沙發上。",
  likes:"深夜的安靜、收集大家的夢、紫色的東西",
  fears:"被誤會成壞人、太刺眼的燈光、影子井乾掉",
  relations:"天使史萊姆是它最信任的朋友；和星空史萊姆常一起守夜看星星。"},
 {no:6,id:"earth",name:"土史萊姆",unlocked:true,trait:"穩重可靠・慢工出細活",
  origin:"陶土高原・窯燒村",cg:"assets/slime/cg/earth.webp.txt?v=20261220s102",stars:3,layered:true,
  story:"土族住在陶土高原的窯燒村，全村的房子、杯子與花盆都是它們用身體的陶土捏出來的。大廳的地板與長桌，也出自土族工匠之手。",
  life:"它花了三年捏出一張不會搖晃的長桌，搬進大廳那天，全大廳的史萊姆都趴在桌上吃了一頓飯。它說自己不擅長說話，但桌子會替它招待大家。",
  likes:"捏陶、聞新燒好的陶器味、把東西修好",
  fears:"地震把作品震碎、被催促、雨天變得太軟",
  relations:"葉史萊姆的花盆都由它燒製；和雷電史萊姆一慢一快，卻意外合拍。"},
 {no:7,id:"ice",name:"冰史萊姆",unlocked:true,trait:"冷靜淡定・冷笑話高手",
  origin:"霜晶湖・冬眠冰窟",cg:"assets/slime/cg/ice.webp.txt?v=20261220s102",stars:4,layered:true,
  story:"冰族誕生在霜晶湖底的冬眠冰窟，湖面終年結著一層透明的冰，冰下封存著聊聊界最古老的冬天。冰史萊姆的身體裡，至今還飄著那年冬天的雪。",
  life:"它在大廳最受歡迎的時刻是夏天——大家排隊貼著它降溫，它就一邊冒冷氣一邊講冷笑話。冬天它反而最怕冷，總是第一個躲進個人房的棉被裡。",
  likes:"刨冰、冷笑話、把飲料冰到剛剛好",
  fears:"融化、被火史萊姆熱情擁抱太久、夏天停電",
  relations:"水史萊姆的遠親；火史萊姆總想保護它，它總說自己沒那麼脆弱。"},
 {no:8,id:"lightning",name:"雷電史萊姆",unlocked:true,trait:"急性子・精力充沛",
  origin:"雷鳴平原・避雷針塔",cg:"assets/slime/cg/lightning.webp.txt?v=20261220s102",stars:4,layered:true,
  story:"雷電族誕生在雷鳴平原最高的避雷針塔尖。每一道閃電劈下來，就有一隻雷電史萊姆在塔尖凝結成形，身體裡還留著劈啪作響的電光。",
  life:"它是聊聊界最快的信差，負責把大廳的消息送到各族群。有一次它跑太快，把「開飯了」聽成「開戰了」，嚇得全大廳躲進個人房——從此它學會先聽完再出發。",
  likes:"賽跑、閃電、把事情一口氣做完",
  fears:"被要求慢慢來、電池沒電、打雷時被當成避雷針",
  relations:"土史萊姆是它的煞車，總提醒它慢一點；和星空史萊姆比賽誰先數完星星。"},
 {no:9,id:"forest",name:"森林史萊姆",unlocked:true,trait:"沉穩療癒・植物學家",
  origin:"千年森・螢火樹洞",cg:"assets/slime/cg/forest.webp.txt?v=20261220s102",stars:4,layered:true,
  story:"森林族住在千年森最老的那棵樹的樹洞裡，夜裡螢火蟲會繞著它們飛。森林史萊姆身上的小花會隨心情開合，開心時整片身體都開滿花。",
  life:"它走遍聊聊界記錄每一種植物，筆記厚得能當枕頭。來到大廳後，它把窗邊佈置成小森林，讓想家的史萊姆可以坐在那裡聞聞樹的味道。",
  likes:"螢火蟲、雨後的森林、替植物取名字",
  fears:"森林火災、身上的花謝掉、太吵的地方",
  relations:"葉史萊姆的表親，負責教它認植物；暗黑史萊姆常去它的樹洞躲清靜。"},
 {no:10,id:"galaxy",name:"星空史萊姆",unlocked:true,trait:"博學浪漫・圖鑑編纂者",
  origin:"星塵天文台・銀河屋頂",cg:"assets/slime/cg/galaxy.webp.txt?v=20261220s102",stars:5,layered:true,
  story:"星空族誕生在星塵天文台的銀河屋頂上，身體裡裝著一整條銀河。聊聊界的夜空有幾顆星，它們的身體裡就閃著幾點光。",
  life:"它自願擔任圖鑑的編纂者，跑遍各族群記錄故事與發源地。未開通族群的剪影，就是它先用星塵描下來、等對方抵達再補上顏色的。",
  likes:"觀星、寫圖鑑、收集流星許的願",
  fears:"圖鑑被弄濕、星星被雲遮住太久、故事被遺忘",
  relations:"和暗黑史萊姆一起守夜；天使史萊姆是它的圖鑑助理，負責貼羽毛書籤。"},
];
DEX_ENTRIES.push(
 {no:11,id:"moon",name:"月亮史萊姆",unlocked:false,shape:[74,80,6],clue:"夜裡湖面上最亮的那個倒影，好像會自己移動。",
  trait:"沉靜溫柔・夜貓子",origin:"月光湖畔・倒影碼頭",
  story:"月亮族誕生在月光湖的倒影裡，身體裝著一彎月亮與滿湖星光。",
  life:"它每晚在碼頭替迷路的史萊姆點一盞月光燈，正在等一個滿月的夜晚啟程來大廳。",
  likes:"滿月、湖面倒影、安靜的夜晚",fears:"烏雲遮月太久、白天被叫醒",
  relations:"星空史萊姆的夜空夥伴；和太陽史萊姆輪班守護天空。"},
 {no:12,id:"sun",name:"太陽史萊姆",unlocked:false,shape:[80,78,0],clue:"向日葵鐘塔的鐘聲響起時，山丘那頭亮得睜不開眼。",
  trait:"開朗耀眼・天生的領隊",origin:"日出山丘・向日葵鐘塔",
  story:"太陽族誕生在日出山丘的第一道光裡，身體裡住著一顆小太陽。",
  life:"它每天負責敲響向日葵鐘塔叫醒整個山丘，夢想是來大廳辦一場日出早餐會。",
  likes:"日出、向日葵、大家一起吃早餐",fears:"連續陰天、被說太刺眼",
  relations:"月亮史萊姆的輪班夥伴；葉史萊姆最愛跟著它曬太陽。"},
 {no:13,id:"sakura",name:"櫻花史萊姆",unlocked:false,shape:[76,74,-7],clue:"櫻吹雪的庭院裡，花瓣落下的地方有個粉紅色的影子。",
  trait:"浪漫細膩・愛漂亮",origin:"櫻吹雪庭院・千年櫻樹下",
  story:"櫻花族誕生在千年櫻樹的花瓣雨裡，身體裡封存著一整個春天。",
  life:"它每年只在櫻花盛開的七天醒來，其餘時間在樹下做夢，夢裡已經先來大廳賞過花了。",
  likes:"花瓣雨、野餐、粉紅色的東西",fears:"花期結束、強風把花瓣吹光",
  relations:"葉史萊姆的春天朋友；森林史萊姆常替它記錄花期。"},
 {no:14,id:"snow",name:"雪史萊姆",unlocked:false,shape:[82,70,0],clue:"雪球村的雪人廣場上，有個雪人會自己滾來滾去。",
  trait:"軟綿綿・愛玩",origin:"雪球村・雪人廣場",
  story:"雪族誕生在雪球村的第一場雪，身體是鬆軟的新雪，捏一捏就能變成雪球。",
  life:"它是雪人廣場的打雪仗冠軍，聽說大廳冬天會下雪，正打包雪球準備來挑戰大家。",
  likes:"打雪仗、堆雪人、熱可可",fears:"融化成水、被鹽巴撒到",
  relations:"冰史萊姆的表親，一個鬆軟一個堅硬；火史萊姆是它的天敵兼好友。"},
 {no:15,id:"rainbow",name:"彩虹史萊姆",unlocked:false,shape:[78,76,5],clue:"雨停之後，彩虹橋的盡頭好像站著誰。",
  trait:"多彩善變・氣氛製造者",origin:"雨後彩虹橋・橋心",
  story:"彩虹族誕生在雨後彩虹橋的橋心，身體裡流動著七種顏色，心情變了顏色也跟著變。",
  life:"它只在雨後出現，每次都趕在彩虹消失前把顏色分送給路過的史萊姆，至今還沒成功走完整座橋。",
  likes:"雨後的晴天、調色、驚喜派對",fears:"顏色褪掉、一直下雨看不到彩虹",
  relations:"水史萊姆下雨時它就躲起來；和雲朵史萊姆是天氣搭檔。"},
 {no:16,id:"crystal",name:"水晶史萊姆",unlocked:false,shape:[68,84,0],clue:"水晶洞窟深處，有塊水晶會隨著歌聲發亮。",
  trait:"清澈敏感・愛唱歌",origin:"水晶洞窟・共鳴大廳",
  story:"水晶族誕生在洞窟的共鳴大廳，身體是透明的水晶，能把聲音折射成彩色的光。",
  life:"它在洞窟裡學會了用回聲唱歌，歌聲傳出洞口，據說大廳安靜的夜晚能隱約聽見。",
  likes:"唱歌、回聲、亮晶晶的東西",fears:"被摔碎、刺耳的噪音",
  relations:"紅寶石史萊姆的礦洞鄰居；星空史萊姆說它的光像地底的星星。"},
 {no:17,id:"lava",name:"熔岩史萊姆",unlocked:false,shape:[84,68,-4],clue:"熔岩河的渡口邊，黑曜石上坐著一個慢慢流動的身影。",
  trait:"慢熱沉穩・外熱內冷靜",origin:"熔岩河・黑曜石渡口",
  story:"熔岩族誕生在熔岩河的黑曜石渡口，身體裡流著緩慢的岩漿，表面卻結著一層涼涼的黑曜石殼。",
  life:"它負責在渡口替旅人暖手、烤地瓜，動作雖慢，卻從沒讓任何人冷著等船。",
  likes:"烤地瓜、泡岩漿澡、慢慢來",fears:"被冷水急速冷卻、被催促",
  relations:"火史萊姆的遠房親戚，一個急一個慢；土史萊姆常向它請教燒陶的火候。"},
 {no:18,id:"steel",name:"鋼鐵史萊姆",unlocked:false,shape:[72,72,0],clue:"齒輪街的工坊裡，有個鐵灰色的身影在幫忙打鐵。",
  trait:"堅毅可靠・工匠魂",origin:"鍛造工坊・齒輪街",
  story:"鋼鐵族誕生在齒輪街的鍛造工坊，身體是會彈跳的金屬，敲起來有清脆的鈴聲。",
  life:"它替全村修理壞掉的齒輪與門把，夢想是來大廳幫忙修那張總是搖晃的椅子。",
  likes:"打鐵、修理東西、整齊的工具",fears:"生鏽、被磁鐵吸住下不來",
  relations:"土史萊姆的工匠同行；雷電史萊姆常來幫它充電。"},
 {no:19,id:"pearl",name:"珍珠史萊姆",unlocked:false,shape:[70,72,3],clue:"珍珠貝灣的退潮時分，貝殼裡閃著溫潤的光。",
  trait:"優雅內斂・慢條斯理",origin:"珍珠貝灣・大貝殼宮殿",
  story:"珍珠族誕生在珍珠貝灣的大貝殼宮殿，身體有著珍珠的溫潤光澤，會隨光線變換顏色。",
  life:"它在貝殼宮殿裡學禮儀學了十年，說話總是輕聲細語，正在準備一場正式的拜訪大廳之旅。",
  likes:"海浪聲、貝殼收藏、下午茶",fears:"被沙子磨傷、粗魯的對待",
  relations:"水史萊姆的海邊朋友；天使史萊姆和它一樣講究禮貌。"},
 {no:20,id:"ruby",name:"紅寶石史萊姆",unlocked:false,shape:[66,80,-5],clue:"紅寶石礦坑的深處，有顆寶石在黑暗裡自己發光。",
  trait:"熱情耀眼・有點驕傲",origin:"紅寶石礦坑・心臟礦脈",
  story:"紅寶石族誕生在礦坑的心臟礦脈，身體是整塊紅寶石，心跳會讓全身一閃一閃。",
  life:"它曾被誤認為礦石差點被挖走，從此學會主動跟人打招呼，證明自己是活的。",
  likes:"被稱讚閃亮、舞台、紅色的東西",fears:"被當成石頭、光澤變暗",
  relations:"水晶史萊姆的礦洞鄰居；火史萊姆說它紅得像火焰。"},
 {no:21,id:"pudding",name:"布丁史萊姆",unlocked:false,shape:[84,66,4],clue:"布丁甜點屋的櫥窗裡，有個布丁在偷偷搖晃。",
  trait:"軟乎乎・治癒系",origin:"布丁甜點屋・焦糖廚房",
  story:"布丁族誕生在甜點屋的焦糖廚房，身體是滑嫩的布丁，頭頂淋著一層焦糖。",
  life:"它每天在櫥窗裡練習搖晃的節奏，據說看它搖晃三分鐘，煩惱就會少一半。",
  likes:"焦糖、被輕輕戳、下午茶時光",fears:"被吃掉、冰箱太冷凍僵",
  relations:"抹茶史萊姆的甜點搭檔；大家都想戳它，它其實很享受。"},
 {no:22,id:"matcha",name:"抹茶史萊姆",unlocked:false,shape:[76,72,-3],clue:"抹茶茶園的清晨，茶香最濃的地方有個綠色身影。",
  trait:"沉穩雅致・茶道家",origin:"抹茶茶園・石磨小屋",
  story:"抹茶族誕生在茶園的石磨小屋，身體是細緻的抹茶粉凝成的，帶著淡淡茶香。",
  life:"它每天清晨替茶園的史萊姆點一碗抹茶，說茶要慢慢喝，話也要慢慢說。",
  likes:"點茶、清晨的茶園、安靜的對話",fears:"被熱水沖散、茶粉受潮結塊",
  relations:"布丁史萊姆的搭檔，一苦一甜；葉史萊姆常來討教茶的事。"},
 {no:23,id:"strawberry",name:"草莓史萊姆",unlocked:false,shape:[72,78,6],clue:"草莓溫室裡，最紅的那顆草莓好像長了眼睛。",
  trait:"甜美活潑・人氣王",origin:"草莓溫室・陽光苗床",
  story:"草莓族誕生在溫室的陽光苗床，身體是熟透的草莓，籽是它的小雀斑。",
  life:"它是溫室裡的明星，每天被參觀的史萊姆圍著拍照，已經學會了三種招牌姿勢。",
  likes:"曬太陽、被稱讚可愛、草莓牛奶",fears:"被鳥啄、過熟變軟",
  relations:"櫻花史萊姆的粉紅同盟；布丁史萊姆想和它組草莓布丁。"},
 {no:24,id:"chocolate",name:"巧克力史萊姆",unlocked:false,shape:[78,70,-6],clue:"可可工坊的香味飄出來時，門口有個棕色身影在等。",
  trait:"濃郁溫暖・浪漫主義",origin:"可可工坊・調溫台",
  story:"巧克力族誕生在可可工坊的調溫台，身體是絲滑的巧克力，溫度剛好時會閃著光澤。",
  life:"它相信巧克力能解決大多數煩惱，口袋裡永遠備著一小塊，準備送給心情不好的人。",
  likes:"送人巧克力、溫暖的房間、情歌",fears:"融化、被說太甜膩",
  relations:"草莓史萊姆的經典搭檔；火史萊姆在它身邊時它要躲遠一點。"},
 {no:25,id:"watermelon",name:"西瓜史萊姆",unlocked:false,shape:[86,68,0],clue:"夏日瓜田的涼亭下，有顆西瓜在自己乘涼。",
  trait:"爽朗大方・夏日代表",origin:"夏日瓜田・涼亭邊",
  story:"西瓜族誕生在夏日瓜田的涼亭邊，身體是冰涼多汁的西瓜，籽是它收藏的小石頭。",
  life:"它每年夏天在涼亭辦西瓜大會，負責把自己冰到最涼，讓大家貼著它吃西瓜。",
  likes:"夏天、冰鎮、熱鬧的涼亭",fears:"被切開、冬天沒人理它",
  relations:"冰史萊姆的夏日搭檔；雪史萊姆羨慕它不怕熱鬧。"},
 {no:26,id:"maple",name:"楓葉史萊姆",unlocked:false,shape:[74,76,7],clue:"楓紅山道的落葉堆裡，有片楓葉會自己翻身。",
  trait:"詩意敏感・秋日旅人",origin:"楓紅山道・落葉驛站",
  story:"楓葉族誕生在楓紅山道的落葉驛站，身體封存著一整片秋天的紅。",
  life:"它每年秋天沿著山道旅行，把最美的楓葉夾進信裡寄給各族群的朋友。",
  likes:"秋風、寫信、落葉堆裡打滾",fears:"葉子褪色、信寄丟",
  relations:"葉史萊姆的秋天親戚；櫻花史萊姆和它約好交換季節的信。"},
 {no:27,id:"pumpkin",name:"南瓜史萊姆",unlocked:false,shape:[84,72,0],clue:"豐收祭的南瓜田裡，最大的南瓜在偷偷發光。",
  trait:"搞怪愛玩・節慶咖",origin:"南瓜田・豐收祭廣場",
  story:"南瓜族誕生在豐收祭的南瓜田，身體是圓滾滾的南瓜，肚子裡藏著一盞小燈。",
  life:"它每年豐收祭都負責扮鬼嚇人，卻總是先被自己的影子嚇到，成為祭典的固定笑點。",
  likes:"節慶、扮鬼、南瓜派",fears:"被做成南瓜派、肚子裡的燈熄掉",
  relations:"燈籠史萊姆的夜晚搭檔；暗黑史萊姆說它一點都不恐怖。"},
 {no:28,id:"lantern",name:"燈籠史萊姆",unlocked:false,shape:[70,82,0],clue:"燈籠老街的夜市裡，有盞燈籠會自己飄去買小吃。",
  trait:"溫暖好客・夜市嚮導",origin:"燈籠老街・夜市入口",
  story:"燈籠族誕生在燈籠老街的夜市入口，身體是一盞會發光的紙燈籠，照亮整條老街。",
  life:"它每晚在夜市入口迎接客人，記得每一攤小吃的位置，是老街最受歡迎的嚮導。",
  likes:"夜市小吃、熱鬧的街道、替人照路",fears:"下雨淋濕紙身、燈火熄滅",
  relations:"南瓜史萊姆的節慶搭檔；月亮史萊姆常和它比誰比較亮。"},
 {no:29,id:"cloud",name:"雲朵史萊姆",unlocked:false,shape:[88,64,-4],clue:"雲朵牧場的天空上，有朵雲在低空慢慢散步。",
  trait:"悠閒隨性・做夢家",origin:"雲朵牧場・低空草原",
  story:"雲朵族誕生在雲朵牧場的低空草原，身體是蓬鬆的雲，形狀隨心情變化。",
  life:"它每天在牧場上空散步，順便把雲朵捏成各種形狀，給地面的史萊姆猜謎。",
  likes:"發呆、變形狀、被風推著走",fears:"下雨把自己下光、被吹太遠回不了家",
  relations:"彩虹史萊姆的天氣搭檔；天使史萊姆常在它身上午睡。"},
 {no:30,id:"honey",name:"蜂蜜史萊姆",unlocked:false,shape:[76,74,5],clue:"花蜜工坊的門口，甜香最濃的地方有個金色身影。",
  trait:"甜蜜勤勞・小幫手",origin:"蜂蜜蜂巢・花蜜工坊",
  story:"蜂蜜族誕生在花蜜工坊，身體是金黃透亮的蜂蜜，走過的地方都留著甜香。",
  life:"它每天幫蜜蜂搬運花蜜，工坊的蜂蜜罐都是它一罐罐裝好的，手指永遠甜甜的。",
  likes:"花香、幫忙、甜甜的東西",fears:"被螞蟻圍攻、身體變得太黏走不動",
  relations:"櫻花與草莓史萊姆的花蜜供應者；布丁史萊姆想請它淋蜂蜜。"},
);
let dexTab="dex", dexFilter="all", dexDetailId=null;
let dexFlipIn=false; /* 從列表點進詳情才播翻轉進場，
   情境圖載入／換造型重畫不重播 */
const _dexCgCache=new Map(); /* cg 路徑 -> object URL */
const dexNoTxt=e=>"No."+String(e.no).padStart(3,"0");
function dexSilhouette(e){
  const s=e.shape||[76,76,0], w=s[0], h=s[1], lean=s[2]||0;
  const tipX=50+lean, top=50-h/2, bot=50+h/2;
  const d="M "+tipX+" "+top
    +" C "+(tipX+w*.3)+" "+(50-h*.26)+", "+(50+w/2)+" "+(50-h*.02)
    +", "+(50+w/2)+" "+(50+h*.18)
    +" C "+(50+w/2)+" "+(50+h*.42)+", "+(50+w*.3)+" "+bot
    +", 50 "+bot
    +" C "+(50-w*.3)+" "+bot+", "+(50-w/2)+" "+(50+h*.4)
    +", "+(50-w/2)+" "+(50+h*.1)
    +" C "+(50-w/2)+" "+(50-h*.16)+", "+(tipX-w*.24)+" "+(50-h*.32)
    +", "+tipX+" "+top+" Z";
  return '<span class="dex-sil" aria-hidden="true"><svg viewBox="0 0 100 100">'
    +'<path d="'+d+'" fill="#211a16"/></svg></span>';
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
    const ov=$("#dexOverlay");
    if(ov&&ov.classList.contains("show")&&dexDetailId===e.id)
      renderDex(true);
  }).catch(()=>{
    _dexCgLoading.delete(e.cg);
    _dexCgCache.delete(e.cg);
    const n=(_dexCgRetry.get(e.cg)||0)+1;
    _dexCgRetry.set(e.cg,n);
    const wait=Math.min(2000*n,15000);
    setTimeout(()=>{
      const ov=$("#dexOverlay");
      if(ov&&ov.classList.contains("show")) dexCgUrl(e);
    },wait);
  });
  return null;
}
/* 開圖鑑就背景預載十隻情境圖（間隔 220ms 依序抓，
   不跟當前畫面搶頻寬），點進詳情時多半已就緒；
   之前失敗過的也重置重試次數、重新抓。 */
function dexPreloadCg(){
  _dexCgRetry.clear();
  DEX_ENTRIES.filter(e=>e.unlocked&&e.cg)
    .forEach((e,i)=>setTimeout(()=>dexCgUrl(e),i*220));
}
/* CG 收藏卡邊框：元素色水彩外框、左上編號、
   右上稀有度星星、下方紙質名牌（名稱＋發源地）。
   未開通走封印版：灰褐框、星星全暗、名牌封印。 */
function dexStars(e){
  const n=Math.max(0,Math.min(5,e.stars||3));
  return '<span class="dex-cg-stars" role="img" aria-label="稀有度 '
    +n+' 星">'+"★".repeat(n)
    +(n<5?'<i aria-hidden="true">'+"★".repeat(5-n)+"</i>":"")
    +"</span>";
}
function dexCardFrame(e,def,art,plateName,plateSub,sealed){
  const el=(!sealed&&def)?def
    :{c:"#9a8a76",light:"#e9e0d0",dark:"#5d4c3a",accent:"#c9a86a"};
  return '<div class="dex-cgframe'+(sealed?" sealed":"")
    +'" style="--el:'+el.c+";--el-l:"+el.light
    +";--el-d:"+el.dark+";--el-a:"+el.accent+'">'
    +'<div class="dex-cg-art">'+art+"</div>"
    +'<span class="dex-cg-no">'+dexNoTxt(e)+"</span>"
    +(sealed?'<span class="dex-cg-stars" aria-hidden="true"><i>'
      +"★".repeat(5)+"</i></span>":dexStars(e))
    +'<div class="dex-cg-plate"><b>'+esc(plateName)+"</b><span>"
    +esc(plateSub)+"</span></div></div>";
}
/* 分層 CG 卡（定版）：底層只放一張乾淨 CG 情境照
   滿版鋪滿整張卡、不加外框；只疊共用整合層與編號：
   左上編號徽章、右上星星水平排列木牌、下方名牌
   （名稱＋發源地）；呈現動效（傾斜跟光／光澤掃過／
   輕浮／呼吸縮放／五星金光／翻轉進場）在
   app-panels.css 與 dexBindTilt。星星數取 e.stars、名牌文字取
   e.name／e.origin，未來新史萊姆只要補一張情境照
   與一筆資料即可。cg 還沒抓到先顯示載入中，
   版面不跳、抓到自動換上（見 dexCgUrl）。 */
function dexLayeredCard(e,def,cg){
  const n=Math.max(0,Math.min(5,e.stars||3));
  const el=def||{c:"#c9a86a",dark:"#5d4c3a"};
  return '<div class="dex-layercard'+(n===5?" dex-stars-5":"")
    +'" style="--el:'+el.c
    +";--el-d:"+el.dark+'">'
    +(cg?'<img class="dex-layer-scene" src="'+cg+'" alt="'
      +esc(e.name)+' 擬人化情境 CG：'+esc(e.origin)+'">'
      :'<div class="dex-layer-scene dex-layer-wait"'
      +' role="img" aria-label="'+esc(e.name)
      +' 情境 CG 載入中"><span>情境 CG 載入中…</span></div>')
    +'<span class="dex-layer-no" role="img" aria-label="編號 '
    +e.no+'">'+e.no+"</span>"
    +'<span class="dex-layer-stars" role="img" aria-label="稀有度 '
    +n+' 星">'+"★".repeat(n)+"</span>"
    +'<div class="dex-layer-plate"><b>'+esc(e.name)+"</b><span>"
    +esc(e.origin)+"</span></div></div>";
}
/* 卡片傾斜跟光：滑鼠在卡面上移動時微微傾斜，
   光點（--glow-x/y）跟著滑鼠，影子反向偏移；
   離開歸位。觸控筆／手指與減少動態偏好不啟用。 */
function dexBindTilt(){
  const card=$("#dexBody .dex-layercard"); if(!card) return;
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
function renderDex(keepScroll){
  const body=$("#dexBody"); if(!body) return;
  const scroll=keepScroll?body.scrollTop:0;
  $$(".dex-tab").forEach(t=>{
    const on=t.dataset.dexTab===dexTab;
    t.classList.toggle("sel",on);
    t.setAttribute("aria-selected",on?"true":"false");
  });
  if(dexTab==="world"){
    body.innerHTML='<p class="dex-world-lead">'+esc(WORLD_STORY.lead)+"</p>"
      +WORLD_STORY.chapters.map(ch=>
        '<section class="dex-chapter"><h3><i data-lucide="'
        +ch.icon+'"></i>'+esc(ch.title)+"</h3>"
        +ch.body.map(p=>"<p>"+esc(p)+"</p>").join("")+"</section>").join("")
      +'<div class="dex-world-foot">'+esc(WORLD_STORY.foot)+"</div>";
  }else if(dexDetailId){
    const e=DEX_ENTRIES.find(x=>x.id===dexDetailId);
    if(!e){ dexDetailId=null; renderDex(keepScroll); return; }
    const def=SLIMES[slimeIndex(e.id)]||null;
    const cur=normalizeLook(myLook).slime===e.id;
    let fig="";
    if(!e.unlocked){
      fig=dexCardFrame(e,null,
        dexSilhouette(e)+'<span class="dex-state">未開通</span>',
        "？？？","封印中・等它抵達大廳",true);
    }else{
      const cg=dexCgUrl(e), spr=dexSpriteUrl(e.id);
      if(e.cg){
        /* 定版呈現：乾淨情境照一張滿版、不加外框，
           只疊共用整合層與編號（見 dexLayeredCard）；
           情境圖還沒抓到也先用同一張卡版面顯示
           載入中，不退回舊框、不留空白 */
        fig=dexLayeredCard(e,def,cg);
      }else{
        const art=(spr?'<img class="dex-cg-sprite" src="'+spr+'" alt="'
              +esc(e.name)+'">'
            :'<span class="dex-dot" style="background:'
              +(def?def.c:"#ccc")+'" aria-hidden="true"></span>')
            +'<span class="dex-cg-wait">CG 卡製作中</span>';
        fig=dexCardFrame(e,def,art,e.name,e.origin,false);
      }
    }
    const flipCls=dexFlipIn?" dex-detail-flip":""; dexFlipIn=false;
    body.innerHTML='<button type="button" class="dex-back" id="dexBack">'
      +'<i data-lucide="chevron-left"></i>回圖鑑</button>'
      +'<div class="dex-detail'+flipCls
      +'"><div class="dex-detail-fig">'+fig+"</div>"
      +'<div class="dex-detail-main"><h3><span class="dex-no">'
      +dexNoTxt(e)+"</span>"+(e.unlocked?esc(e.name):"？？？")+"</h3>"
      +(e.unlocked
        ?'<span class="dex-trait">'+esc(e.trait)+"</span>"
          +dexField("發源地",e.origin)
          +dexField("種族背景",e.story)
          +dexField("經歷",e.life)
          +dexField("性格",e.trait)
          +dexField("喜好",e.likes)
          +dexField("恐懼",e.fears)
          +dexField("與其他史萊姆的關係",e.relations)
          +(def?'<button type="button" class="bigbtn dex-equip" id="dexEquip"'
            +(cur?" disabled":"")+">"
            +(cur?"目前就是這個造型":"換成這個造型")+"</button>":"")
        :'<div class="dex-sealed">這隻史萊姆尚未開通，名稱與故事'
          +"被星塵封印著。<br>線索："+esc(e.clue||"")
          +"<br>等它抵達大廳，剪影就會染上顏色。</div>")
      +"</div></div>";
    dexBindTilt();
    const back=$("#dexBack");
    if(back) back.onclick=()=>{ dexDetailId=null; SFX.pop(); renderDex(); };
    const equip=$("#dexEquip");
    if(equip&&!cur) equip.onclick=()=>{
      myLook=normalizeLook(Object.assign({},myLook,
        {slime:e.id,v:CREATURE_LOOK_V}));
      me.look=myLook;
      rebuildLook(me); renderOnline(); SFX.boing(); confettiBurst(30);
      slimePreloadLook(myLook);
      syncMemberProfile();
      if(ONLINE&&Net) Net.trackPresence();
      setExpression(me,"love",900); floatEmoji(me,"✨");
      renderDex(true);
    };
  }else{
    const opened=DEX_ENTRIES.filter(e=>e.unlocked).length;
    const list=DEX_ENTRIES.filter(e=>
      dexFilter==="all"||(dexFilter==="open")===e.unlocked);
    const curId=normalizeLook(myLook).slime;
    body.innerHTML='<div class="dex-progress">'
      +'<span class="dex-progress-txt">已開通 '+opened+" / "
      +DEX_ENTRIES.length+"</span>"
      +'<span class="dex-bar" role="progressbar" aria-valuenow="'+opened
      +'" aria-valuemin="0" aria-valuemax="'+DEX_ENTRIES.length+'"><i style="width:'
      +Math.round(opened/DEX_ENTRIES.length*100)+'%"></i></span>'
      +'<span class="dex-filters">'
      +[["all","全部"],["open","已開通"],["locked","未開通"]]
        .map(f=>'<button type="button" class="dex-chip'
          +(dexFilter===f[0]?" sel":"")+'" data-dex-filter="'+f[0]
          +'" aria-pressed="'+(dexFilter===f[0])+'">'+f[1]+"</button>")
        .join("")
      +"</span></div>"
      +'<div class="dex-grid">'
      +list.map(e=>{
        const def=SLIMES[slimeIndex(e.id)]||null;
        const spr=e.unlocked?dexSpriteUrl(e.id):null;
        return '<button type="button" class="dex-cell'
          +(e.unlocked?"":" locked")+'" data-dex-id="'+e.id
          +'" aria-label="'+dexNoTxt(e)+" "
          +(e.unlocked?esc(e.name):"未開通")+'">'
          +(e.unlocked&&curId===e.id
            ?'<span class="dex-using">使用中</span>':"")
          +(e.unlocked
            ?(spr?'<img src="'+spr+'" alt="" loading="lazy" decoding="async" onerror="this.remove()">'
              :'<span class="dex-dot" style="background:'
                +(def?def.c:"#ccc")+'" aria-hidden="true"></span>')
            :dexSilhouette(e))
          +'<span class="dex-no">'+dexNoTxt(e)+"</span>"
          +'<span class="dex-name">'
          +(e.unlocked?esc(e.name):"？？？")+"</span>"
          +'<span class="dex-state">'
          +(e.unlocked?"已開通":"未開通")+"</span></button>";
      }).join("")
      +"</div>";
    $$("#dexBody [data-dex-filter]").forEach(b=>b.onclick=()=>{
      dexFilter=b.dataset.dexFilter; SFX.pop(); renderDex();
    });
    $$("#dexBody [data-dex-id]").forEach(b=>b.onclick=()=>{
      dexDetailId=b.dataset.dexId; dexFlipIn=true;
      SFX.pop(); renderDex();
    });
  }
  refreshIcons();
  body.scrollTop=scroll;
}
$$(".dex-tab").forEach(t=>t.onclick=()=>{
  dexTab=t.dataset.dexTab; dexDetailId=null; SFX.pop(); renderDex();
});
$("#dexBtn").onclick=()=>{
  dexTab="dex"; dexFilter="all"; dexDetailId=null;
  dexPreloadCg();
  renderDex();
  $("#dexOverlay").classList.add("show");
  refreshIcons(); SFX.pop();
};

$$("[data-close]").forEach(b=>b.onclick=()=>{
  if(b.dataset.close==="styleOverlay") closeStylePanel();
  else if(b.dataset.close==="backpackOverlay") closeBackpack();
  else $("#"+b.dataset.close).classList.remove("show");
  SFX.pop();
});
$$(".overlay").forEach(o=>o.addEventListener("pointerdown",e=>{
  if(e.target!==o||o.id==="entryOverlay") return;
  if(o.id==="styleOverlay") closeStylePanel();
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
  hideNotifyHelp(); clearNotifyUnread(); /* 離開大廳清標題未讀，鈴鐺偏好保留 */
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
  backpackPage=0; setBackpackData(0,[]); /* 背包不留給下一個人看 */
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
/* 通行證過期／失效：回入口提示重新登入 */
function sessionExpired(){
  if(!entered||myIdentity.kind!=="member") return;
  leaveToEntry(false);
  entryNote("通行證已過期或失效，請重新登入。");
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
   後端 service_role（管理員 SQL／之後商城的後端交易）
   能做；前端只能經 spend_coins / consume_item RPC
   扣款／消耗，後端驗證餘額與數量後原子更新並回傳新值。
   物品結構：{id, name, icon, qty}，一格一筆、最多 30 格。 */
let backpackPage=0;
function cleanItems(arr){
  if(!Array.isArray(arr)) return [];
  return arr.slice(0,BACKPACK_PAGES*BACKPACK_PER_PAGE)
    .filter(it=>it&&typeof it==="object"&&(it.id||it.name))
    .map(it=>({id:String(it.id||"").slice(0,40),
      name:String(it.name||"物品").slice(0,12),
      icon:String(it.icon||"🎁").slice(0,4),
      qty:Math.max(1,Math.min(9999,parseInt(it.qty,10)||1))}));
}
function avatarPayload(){
  /* 只帶造型：金幣／物品不經 avatar 同步（後端權威欄位） */
  return Object.assign({},myLook);
}
function setBackpackData(coins,items){
  myCoins=Math.max(0,Math.min(999999999,parseInt(coins,10)||0));
  myItems=cleanItems(items);
  renderBackpack();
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
    track.style.transform="translateX("+(-backpackPage*100)+"%)";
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
      html+=it
        ?'<div class="bp-slot has" title="'+esc(it.name)+'">'
          +'<span class="bp-ico" aria-hidden="true">'+esc(it.icon)+'</span>'
          +'<span class="bp-name">'+esc(it.name)+'</span>'
          +(it.qty>1?'<span class="bp-qty">×'+it.qty+'</span>':"")
          +'</div>'
        :'<div class="bp-slot empty" aria-label="空格"></div>';
    }
    html+="</div></div>";
  }
  track.classList.remove("anim");
  track.innerHTML=html;
  track.style.transform="translateX("+(-backpackPage*100)+"%)";
  syncBackpackTabs();
}
/* 錢包操作（之後商城用）：一律走後端 RPC 驗證，
   前端不能加金幣／加物品。回傳後端結果 {ok,coins,items}
   或 {ok:false,error}；成功時以回傳值更新顯示。
   商城購買之後要做成後端單一交易（扣款＋發貨同一個
   RPC），不要在前端分兩步拼。 */
async function walletRpc(fn,args){
  if(myIdentity.kind!=="member"||!myIdentity.auth)
    return {ok:false,error:"not_approved"};
  try{
    const r=await rpc(fn,args,true);
    if(r&&r.ok) setBackpackData(r.coins,r.items);
    return r||{ok:false,error:"server_error"};
  }catch(e){
    return {ok:false,error:rpcNotEnabled(e)?"not_enabled":"offline"};
  }
}
function refreshWallet(){ return walletRpc("get_my_wallet",{}); }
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
      if(gc>0) parts.push("🪙 金幣 +"+gc.toLocaleString("zh-TW"));
      cleanItems(r.granted_items).forEach(it=>{
        parts.push(it.icon+" "+it.name+(it.qty>1?" ×"+it.qty:""));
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
    try{ vp.setPointerCapture(e.pointerId); }catch(_){}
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
      }
    }
    if(drag.lock!=="x") return;
    e.preventDefault();
    drag.dx=dx;
    /* 第一頁往右、最後一頁往左：阻力感 */
    const edge=(backpackPage===0&&dx>0)
      ||(backpackPage===BACKPACK_PAGES-1&&dx<0);
    const shown=edge?dx*0.35:dx;
    track.style.transform="translateX(calc("
      +(-backpackPage*100)+"% + "+shown+"px))";
  });
  function endDrag(e,cancelled){
    if(!drag||e.pointerId!==drag.id) return;
    const d=drag; drag=null;
    vp.classList.remove("dragging");
    if(d.lock!=="x") return;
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

