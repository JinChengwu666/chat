/* 聊聊基地 — app-tree.js（s139 盆栽果樹經濟，載入順序見 index.html）
   每人個人房固定位置一盆盆栽（獨立圖層、個人房四景共用，
   不畫進底圖）：種子→幼苗→幼樹→大樹→果樹，每澆兩次進一階；
   果樹每次澆水獨立 20% 落果枯萎回種子，金幣給澆水的人。
   澆水機會每人上限 5、每 10 分鐘累積 1、離線也累積，
   全由後端 assets/tree.sql 結算與擲骰，前端不能偽造；
   SQL 未跑只提示、不扣機會、不發獎、不假裝成功。
   小動作全程式動畫：樹葉輕搖 sway、偶爾落葉、果實微光、
   澆水樹身晃動＋水滴、落果果實掉落彈跳入土＋枯萎淡出。
   同房即時同步走共用頻道 tree 事件（獨處不外流比照 NPC），
   獎勵金額只給澆水者本人，廣播不帶金額。 */
"use strict";

/* ---------- 純判定（自動測試直接載這份檔驗證） ---------- */
const TREE_STAGES=[
  {id:"seed",name:"種子"},{id:"sprout",name:"幼苗"},
  {id:"sapling",name:"幼樹"},{id:"tree",name:"大樹"},
  {id:"fruit",name:"果樹"}];
const TREE_POS={x:6.55,z:4.45}; /* 前景垂葉盆栽（x5.8,z5.0）正旁邊：同一前緣地板帶、兩盆緊鄰並排（中心螢幕間距約一盆寬），不擋走道 */
const TREE_WATER_MAX=5;
const TREE_WATER_INTERVAL_MS=10*60*1000;
const TREE_FRUIT_CHANCE=0.20;
/* 落果金幣權重（使用者原表合計 110，照比例正規化，後端同表） */
const TREE_REWARDS=[
  {coins:1,weight:25},{coins:3,weight:20},{coins:7,weight:15},
  {coins:9,weight:15},{coins:13,weight:13},{coins:16,weight:12},
  {coins:21,weight:10}];
const TREE_REWARD_TOTAL=TREE_REWARDS.reduce((a,r)=>a+r.weight,0);
/* roll01：果樹落果判定用（<0.20 落果）；非果樹忽略。
   回傳新階段（1-5）、階段內計數（0/1，果樹恆 0）、是否落果。 */
function treeAdvance(stage,count,roll01){
  stage=Math.min(5,Math.max(1,stage|0));
  count=Math.min(1,Math.max(0,count|0));
  if(stage===5){
    if(roll01<TREE_FRUIT_CHANCE)
      return {stage:1,count:0,fruited:true};
    return {stage:5,count:0,fruited:false};
  }
  count++;
  if(count>=2) return {stage:stage+1,count:0,fruited:false};
  return {stage,count,fruited:false};
}
/* roll110：[0,110) 依權重表選金幣 */
function treeRewardCoins(roll110){
  let r=Math.min(TREE_REWARD_TOTAL-1e-9,Math.max(0,roll110));
  for(const rw of TREE_REWARDS){
    if(r<rw.weight) return rw.coins;
    r-=rw.weight;
  }
  return TREE_REWARDS[TREE_REWARDS.length-1].coins;
}
/* 機會累積結算（與後端 tree.sql 同一套）：
   chances 現有、anchorMs 上次結算錨點、nowMs 現在。
   滿 5 不再累積、錨點歸到現在（花掉後重新計時）；
   未滿每滿 10 分鐘 +1，餘數保留在錨點裡不浪費。 */
function treeAccrue(chances,anchorMs,nowMs){
  chances=Math.min(TREE_WATER_MAX,Math.max(0,chances|0));
  if(chances>=TREE_WATER_MAX)
    return {chances:TREE_WATER_MAX,anchorMs:nowMs,nextInMs:null};
  const elapsed=Math.max(0,nowMs-anchorMs);
  const gained=Math.floor(elapsed/TREE_WATER_INTERVAL_MS);
  const next=Math.min(TREE_WATER_MAX,chances+gained);
  if(next>=TREE_WATER_MAX)
    return {chances:TREE_WATER_MAX,anchorMs:nowMs,nextInMs:null};
  const anchor=anchorMs+gained*TREE_WATER_INTERVAL_MS;
  return {chances:next,anchorMs:anchor,
    nextInMs:anchor+TREE_WATER_INTERVAL_MS-nowMs};
}
function treeStageName(stage){
  const s=TREE_STAGES[Math.min(5,Math.max(1,stage|0))-1];
  return s?s.name:"種子";
}
/* s140 澆水機會定版文字：XX:XX 為下次累積即時倒計時（分:秒）。
   滿格不顯示倒計時；秒數未知（後端未回）顯示 --:--。 */
function treeFormatCountdown(sec){
  if(sec==null||!isFinite(sec)) return "--:--";
  sec=Math.max(0,Math.ceil(sec));
  const m=Math.floor(sec/60),s=sec%60;
  return String(m).padStart(2,"0")+":"
    +String(s).padStart(2,"0");
}
function treeWaterText(chances,nextInSec){
  chances=Math.min(TREE_WATER_MAX,Math.max(0,chances|0));
  if(chances>=TREE_WATER_MAX)
    return "澆水機會 (5/5) (離線可計)";
  return "澆水機會 ("+chances+"/5)  下次增加時間"
    +treeFormatCountdown(nextInSec)+" (離線可計)";
}

/* ---------- 執行期 ---------- */
const treeState={ownerUid:null,stage:1,count:0,loaded:false};
let treeBackendEnabled=null; /* null 未確認／true 可用／false SQL 未跑 */
let treeBackendWarned=false;
let treeMyChances=null;      /* null 未知（未登入／後端未啟用） */
let treeNextInSec=null;      /* 下次累積秒數（後端給，本地倒數） */
let treeNextAtMs=0;
let treeBusy=false;
let treeFetchFor=null,treeFetchPending=false,waterFetchPending=false;
let treeLastWaterFetch=0;
const treeAnim={waterUntil:0,shakeUntil:0,growUntil:0,
  fruitDropStart:0,prevStage:1,leaves:[],drops:[],
  lastLeafAt:0,lastDropSpawn:0};
const treeImgs={};
function treeLoadImgs(){
  if(typeof document==="undefined") return;
  TREE_STAGES.forEach(s=>{
    if(treeImgs[s.id]) return;
    const img=new Image(); img.decoding="async";
    treeImgs[s.id]=img;
    fetch("assets/tree/"+s.id+".webp.txt?v=20261221s154")
      .then(r=>{ if(!r.ok) throw new Error(r.status);
        return r.text(); })
      .then(t=>{ img.src="data:image/webp;base64,"+t.trim(); })
      .catch(()=>{});
  });
}
function treeImgReady(img){
  return !!(img&&img.complete&&img.naturalWidth>0);
}
/* 畫盆栽：pixelDraw 深度排序實體（人物前後遮擋正確）。
   sway 以盆底為軸輕搖；澆水晃動加大＋水滴；落葉偶爾飄；
   果樹微光閃爍；落果果實掉落彈跳入土、枯樹淡出換種子。 */
function treeDraw(g){
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom()) return;
  const now=performance.now();
  const p=P(TREE_POS.x,0,TREE_POS.z);
  const hgt=2.05*S, wid=hgt*512/640;
  /* 貼地圓影 */
  g.save();
  g.fillStyle="rgba(60,40,20,.28)";
  g.beginPath(); g.ellipse(p[0],p[1]+S*0.03,wid*0.34,wid*0.11,0,0,7);
  g.fill(); g.restore();
  const stage=treeState.stage;
  const img=treeImgs[TREE_STAGES[stage-1].id];
  const dropping=treeAnim.fruitDropStart
    &&now-treeAnim.fruitDropStart<1700;
  const sway=reducedMotion?0
    :Math.sin(now/1400)*0.012*(stage>=3?1:0.5);
  const shake=now<treeAnim.shakeUntil&&!reducedMotion
    ?Math.sin(now/45)*0.03*((treeAnim.shakeUntil-now)/900):0;
  const grow=now<treeAnim.growUntil&&!reducedMotion
    ?1+0.06*Math.sin((1-(treeAnim.growUntil-now)/650)*Math.PI):1;
  const drawStage=(st,alpha,filter)=>{
    const im=treeImgs[TREE_STAGES[st-1].id];
    if(!treeImgReady(im)) return;
    g.save();
    g.globalAlpha=alpha;
    if(filter&&typeof g.filter==="string") g.filter=filter;
    g.translate(p[0],p[1]);
    g.rotate(sway+shake);
    g.scale(grow,grow);
    g.drawImage(im,-wid/2,-hgt,wid,hgt);
    g.restore();
  };
  if(dropping){
    const t=(now-treeAnim.fruitDropStart)/1700;
    /* 枯萎：果樹去色變褐淡出，種子淡入 */
    drawStage(5,1-t*0.85,
      "saturate("+(1-t*0.8)+") sepia("+(t*0.7)+")");
    if(t>0.45) drawStage(1,(t-0.45)/0.55,null);
    /* 果實掉落彈跳入土 */
    if(!reducedMotion) for(let i=0;i<6;i++){
      const ft=Math.min(1,Math.max(0,t*1.25-i*0.07));
      if(ft<=0) continue;
      const fx=p[0]+(i-2.5)*wid*0.13;
      const startY=p[1]-hgt*(0.62+((i*37)%30)/100);
      const groundY=p[1]-hgt*0.16;
      let fy=startY+(groundY-startY)*ft*ft;
      if(ft>0.8) fy-=Math.sin((ft-0.8)/0.2*Math.PI)*S*0.09*(1-ft);
      const sink=ft>0.92?(ft-0.92)/0.08:0;
      g.save();
      g.globalAlpha=1-sink;
      g.fillStyle="#F4C95D";
      g.strokeStyle="#8a5a1e"; g.lineWidth=Math.max(1,S*0.02);
      g.beginPath();
      g.arc(fx,fy+sink*S*0.05,S*0.075,0,7); g.fill(); g.stroke();
      g.fillStyle="rgba(255,255,255,.75)";
      g.beginPath();
      g.arc(fx-S*0.025,fy-S*0.025,S*0.022,0,7); g.fill();
      g.restore();
    }
  }else{
    drawStage(stage,1,null);
    /* 果樹果實微光閃爍 */
    if(stage===5&&!reducedMotion){
      g.save();
      g.globalCompositeOperation="lighter";
      for(let i=0;i<7;i++){
        const ph=now/700+i*1.7;
        const a=Math.max(0,Math.sin(ph))*0.35;
        if(a<0.03) continue;
        const fx=p[0]+Math.sin(i*2.39)*wid*0.30;
        const fy=p[1]-hgt*(0.55+((i*29)%38)/100);
        g.fillStyle="rgba(247,220,111,"+a+")";
        g.beginPath(); g.arc(fx,fy,S*0.09,0,7); g.fill();
        g.strokeStyle="rgba(255,244,190,"+(a+0.15)+")";
        g.lineWidth=Math.max(1,S*0.018);
        const r=S*0.13;
        g.beginPath();
        g.moveTo(fx-r,fy); g.lineTo(fx+r,fy);
        g.moveTo(fx,fy-r); g.lineTo(fx,fy+r);
        g.stroke();
      }
      g.restore();
    }
  }
  /* 澆水水滴 */
  if(now<treeAnim.waterUntil&&!reducedMotion){
    if(now-treeAnim.lastDropSpawn>50){
      treeAnim.lastDropSpawn=now;
      for(let i=0;i<3;i++) treeAnim.drops.push({
        x:p[0]+(Math.random()-0.5)*wid*0.7,
        y:p[1]-hgt*(0.85+Math.random()*0.25),
        vy:S*(0.012+Math.random()*0.01),born:now});
    }
  }
  treeAnim.drops=treeAnim.drops.filter(d=>now-d.born<650);
  if(treeAnim.drops.length){
    g.save();
    g.fillStyle="rgba(127,179,213,.85)";
    treeAnim.drops.forEach(d=>{
      const y=d.y+d.vy*(now-d.born)/16;
      g.beginPath();
      g.ellipse(d.x,y,S*0.028,S*0.05,0,0,7); g.fill();
    });
    g.restore();
  }
  /* 偶爾落葉（幼樹以上） */
  if(stage>=3&&!reducedMotion&&!dropping
     &&now-treeAnim.lastLeafAt>2600+Math.random()*4000){
    treeAnim.lastLeafAt=now;
    treeAnim.leaves.push({x:p[0]+(Math.random()-0.5)*wid*0.6,
      y:p[1]-hgt*(0.7+Math.random()*0.25),born:now,
      ph:Math.random()*6.28});
  }
  treeAnim.leaves=treeAnim.leaves.filter(l=>now-l.born<3400);
  if(treeAnim.leaves.length){
    g.save();
    treeAnim.leaves.forEach(l=>{
      const t=(now-l.born)/3400;
      const x=l.x+Math.sin(l.ph+t*7)*S*0.16+t*S*0.22;
      const y=l.y+t*hgt*0.62;
      g.save();
      g.globalAlpha=Math.min(1,(1-t)*2);
      g.translate(x,y); g.rotate(l.ph+t*5);
      g.fillStyle="#8FD0B2";
      g.beginPath();
      g.ellipse(0,0,S*0.055,S*0.03,0,0,7); g.fill();
      g.restore();
    });
    g.restore();
  }
  /* 階段標籤（小字，盆栽上方） */
  if(treeState.loaded){
    g.save();
    g.font="700 "+Math.max(11,Math.round(S*0.30))+"px sans-serif";
    g.textAlign="center";
    const label=treeStageName(stage)
      +(stage<5?" "+treeState.count+"/2":"");
    const tw=g.measureText(label).width;
    g.fillStyle="rgba(70,45,25,.55)";
    const lx=p[0]-tw/2-7,ly=p[1]-hgt-S*0.34;
    g.beginPath();
    if(g.roundRect) g.roundRect(lx,ly,tw+14,S*0.42,S*0.21);
    else g.rect(lx,ly,tw+14,S*0.42);
    g.fill();
    g.fillStyle="#F1E3C6";
    g.textBaseline="middle";
    g.fillText(label,p[0],ly+S*0.22);
    g.restore();
  }
}
function treeHitTest(e){
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom())
    return false;
  const r=sceneEl.getBoundingClientRect();
  const x=e.clientX-r.left,y=e.clientY-r.top;
  const p=P(TREE_POS.x,0,TREE_POS.z);
  const hgt=2.05*S,wid=hgt*512/640;
  return Math.abs(x-p[0])<wid*0.52&&y<p[1]+S*0.15&&y>p[1]-hgt-S*0.4;
}
function treePlayWaterAnim(fruited,stageChanged){
  const now=performance.now();
  treeAnim.waterUntil=now+900;
  treeAnim.shakeUntil=now+900;
  if(fruited) treeAnim.fruitDropStart=now+250;
  else if(stageChanged) treeAnim.growUntil=now+650;
}
function treeApplyState(ownerUid,stage,count,opts){
  opts=opts||{};
  const prevStage=treeState.stage;
  treeState.ownerUid=ownerUid;
  treeState.stage=Math.min(5,Math.max(1,stage|0||1));
  treeState.count=Math.min(1,Math.max(0,count|0));
  treeState.loaded=true;
  if(opts.animate)
    treePlayWaterAnim(!!opts.fruited,
      treeState.stage!==prevStage);
}
/* ---------- 機會顯示 ---------- */
/* 倒計時以絕對時間推算（後端 next_in_sec 換算的到點時刻），
   每秒 tick 重算顯示；切分頁被節流、回來也正確，
   到點由 treeTick 重新查 get_my_water 校正機會數。 */
function treeNextInSecNow(){
  if(treeNextAtMs)
    return Math.max(0,Math.ceil((treeNextAtMs-Date.now())/1000));
  return treeNextInSec;
}
function treeNextText(){
  if(treeMyChances===null) return "";
  return treeWaterText(treeMyChances,treeNextInSecNow());
}
/* s140：澆水機會只顯示在右鍵盆栽選單（底部晶片已移除）；
   選單開著時每秒 tick 更新倒計時，到點刷新後機會數與
   澆水鈕可用狀態一起更新。 */
function treeSyncPopInfo(){
  if(typeof document==="undefined") return;
  const pop=document.querySelector("#treePop");
  if(!pop||!pop.classList.contains("show")) return;
  const info=document.querySelector("#treePopInfo");
  if(info) info.textContent=treeBackendEnabled===false
    ?"盆栽後端尚未啟用（待管理員跑 tree.sql）"
    :treeNextText()||"澆水機會載入中…";
  const btn=document.querySelector("#treeWaterBtn");
  if(btn) btn.disabled=treeBusy||treeMyChances===0
    ||treeBackendEnabled===false;
}
function treeApplyWater(r){
  if(!r) return;
  if(r.chances!=null) treeMyChances=r.chances|0;
  if(r.next_in_sec!=null){
    treeNextInSec=r.next_in_sec;
    treeNextAtMs=Date.now()+r.next_in_sec*1000;
  }else{ treeNextInSec=null; treeNextAtMs=0; }
  treeSyncPopInfo();
}
function treeWarnBackend(){
  if(treeBackendWarned) return;
  treeBackendWarned=true;
  connToast("盆栽後端尚未啟用：請管理員跑 assets/backend-canonical.sql 整理段；"
    +"在那之前澆水不會扣機會、也不會發金幣。","warn",7200);
}
/* ---------- 後端查詢 ---------- */
async function treeFetchWater(force){
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth)
    return;
  const now=Date.now();
  if(waterFetchPending) return;
  if(!force&&now-treeLastWaterFetch<25000) return;
  waterFetchPending=true; treeLastWaterFetch=now;
  try{
    const r=await rpc("get_my_water",{},true);
    if(r&&r.ok){ treeBackendEnabled=true; treeApplyWater(r); }
  }catch(e){
    if(rpcNotEnabled(e)){ treeBackendEnabled=false;
      treeMyChances=null; treeSyncPopInfo(); }
  }finally{ waterFetchPending=false; }
}
async function treeFetchRoomState(force){
  if(typeof inPersonalRoom!=="function"||!inPersonalRoom()){
    treeFetchFor=null; return;
  }
  const ownerUid=currentRoomOwnerUid();
  if(!ownerUid) return;
  if(!force&&treeFetchFor===ownerUid&&treeState.loaded) return;
  if(treeFetchPending) return;
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth){
    /* 未登入完成先顯示種子，登入後 tick 會補抓 */
    if(treeState.ownerUid!==ownerUid)
      treeApplyState(ownerUid,1,0,{});
    return;
  }
  treeFetchPending=true;
  try{
    const r=await rpc("get_tree_state",
      {p_owner_uid:ownerUid},true);
    if(r&&r.ok){
      treeBackendEnabled=true;
      treeFetchFor=ownerUid;
      if(currentRoomOwnerUid()===ownerUid)
        treeApplyState(ownerUid,r.stage,r.water_count,{});
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      treeBackendEnabled=false; treeFetchFor=ownerUid;
      if(treeState.ownerUid!==ownerUid)
        treeApplyState(ownerUid,1,0,{});
    }
  }finally{ treeFetchPending=false; }
}
function treeTick(){
  if(typeof inPersonalRoom!=="function") return;
  if(inPersonalRoom()){
    treeFetchRoomState(false);
    treeFetchWater(false);
  }
  treeSyncPopInfo();
  /* 機會倒數到點自動刷新顯示 */
  if(treeMyChances!==null&&treeMyChances<TREE_WATER_MAX
     &&treeNextAtMs&&Date.now()>=treeNextAtMs)
    treeFetchWater(true);
}
/* ---------- 右鍵選單與澆水 ---------- */
function openTreePop(x,y){
  const pop=$("#treePop"); if(!pop) return;
  const mine=myIdentity.uid
    &&currentRoomOwnerUid()===myIdentity.uid;
  $("#treePopName").textContent=(mine?"我的":"房主的")+"盆栽・"
    +treeStageName(treeState.stage)
    +(treeState.stage<5?"（"+treeState.count+"/2）":"");
  $("#treeWaterLabel").textContent=treeBusy?"澆水中…"
    :treeState.stage===5?"澆水（20% 落果）":"澆水";
  placePop(pop,x,y);
  treeSyncPopInfo();
  treeFetchWater(true);
}
async function treeWater(){
  if(treeBusy||typeof inPersonalRoom!=="function"
     ||!inPersonalRoom()) return;
  const ownerUid=currentRoomOwnerUid();
  if(!ownerUid) return;
  if(!ONLINE||myIdentity.kind!=="member"||!myIdentity.auth){
    connToast("登入驗證完成後才能澆水；這次沒有扣機會。",
      "warn",5200);
    return;
  }
  if(treeMyChances===0){
    connToast(treeNextText()+"，先等等再澆。","warn",5200);
    SFX.err(); return;
  }
  treeBusy=true; hidePops();
  try{
    const r=await rpc("water_tree",{p_owner_uid:ownerUid},true);
    if(r&&r.ok){
      treeBackendEnabled=true;
      treeApplyWater(r);
      treeFetchFor=ownerUid;
      const fruited=!!r.fruited;
      treeApplyState(ownerUid,r.stage,r.water_count,
        {animate:true,fruited});
      if(r.coins!=null&&typeof setBackpackData==="function")
        setBackpackData(r.coins,r.items,r.owned_slimes);
      /* 同房同步：只播階段與動畫，不帶獎勵金額 */
      if(ONLINE&&Net&&Net.sendTree)
        Net.sendTree({room:presenceRoomValue(),
          ownerUid,stage:r.stage,water_count:r.water_count,
          fruited});
      if(fruited){
        connToast("🍎 落果了！獲得金幣 ×"+(r.reward_coins||0)
          +"，果樹枯萎落土，回到種子重新成長。",
          null,6400);
        SFX.wave();
        if(typeof confettiBurst==="function") confettiBurst(30);
      }else if(r.stage_changed){
        connToast("💧 澆水成功，盆栽長成「"
          +treeStageName(r.stage)+"」了！",null,4600);
        SFX.pop();
      }else{
        connToast("💧 澆水成功（"+treeStageName(r.stage)
          +" "+r.water_count+"/2），澆水機會剩 ("
          +treeMyChances+"/5)。",null,4200);
        SFX.pop();
      }
      return;
    }
    const err=r&&r.error;
    if(r) treeApplyWater(r);
    if(err==="no_chances"){
      connToast(treeNextText()+"，機會用完了。","warn",5600);
      SFX.err();
    }else if(err==="not_approved"){
      connToast("登入狀態已失效，請重新登入後再澆水。",
        "err",5600);
    }else if(err==="invalid"){
      connToast("這間房的盆栽找不到房主，先回大廳再進來試試。",
        "warn",5600);
    }else{
      connToast("澆水連不上伺服器，請稍後再試；"
        +"若金幣已變動，以背包顯示為準。","err",6200);
    }
  }catch(e){
    if(rpcNotEnabled(e)){
      treeBackendEnabled=false; treeMyChances=null;
      treeSyncPopInfo(); treeWarnBackend();
    }else{
      connToast("澆水連不上伺服器，請稍後再試；"
        +"沒有確認成功前，不會假裝扣機會或發金幣。",
        "err",6200);
    }
  }finally{ treeBusy=false; }
}
/* 同房別人澆水：播動畫＋新階段（金額不廣播、看不到） */
function treeReceive(p){
  if(!p||typeof inPersonalRoom!=="function"
     ||!inPersonalRoom()) return;
  if(p.room!==presenceRoomValue()) return;
  if(p.ownerUid!==currentRoomOwnerUid()) return;
  treeFetchFor=p.ownerUid;
  treeApplyState(p.ownerUid,p.stage,p.water_count,
    {animate:true,fruited:!!p.fruited});
  if(p.fruited)
    connToast("🍎 盆栽落果了，回到種子重新成長。",null,4600);
}

if(typeof document!=="undefined"){
  treeLoadImgs();
  setInterval(treeTick,1000);
  document.addEventListener("visibilitychange",()=>{
    if(!document.hidden){ treeFetchWater(true); treeTick(); }
  });
  const wb=document.querySelector("#treeWaterBtn");
  if(wb) wb.onclick=()=>{ ac(); treeWater(); };
}
