/* 聊聊基地 — app-slime.js（s88 史萊姆素材改走資料庫抓圖）
   十隻元素史萊姆（water／fire／leaf／angel／dark／
   earth／ice／lightning／forest／galaxy）以圖片素材
   呈現，不再用程式畫角色。素材放在 Supabase 公開
   儲存空間 slime-assets，網頁讀 manifest.json 清單
   抓圖：待機 idle 動畫、移動 hop 動畫、七表情
   （happy／blink／sleep／surprised／angry／heart／
   dizzy，依狀態與 Z/X/C/V 按鍵切換）、元素特效圖
   疊加在身體後方。look 存 slime id，經 presence 與
   身分證 avatar 即時同步（見 app-core normalizeLook）。
   素材未上傳或抓不到時不破圖：場景顯示友善佔位、
   造型面板顯示提示與重試，聊天／背包／個人房照常，
   背景每 20 秒自動重抓清單，上傳完成即自動換上。 */
"use strict";
const SLIME_MANIFEST_URL=
  "https://yogskwovfuusroplggvu.supabase.co/storage/v1/object/public/slime-assets/manifest.json";
const SLIME_EXPR_ORDER=["happy","blink","sleep","surprised",
  "angry","heart","dizzy"];
/* status: loading（抓清單中）／ready／error（未上傳或抓不到） */
const SlimeAssets={status:"loading",entries:{},order:[],
  error:"",retryTimer:0,notified:false};
const _slimeImgCache=new Map();   /* url -> {img,ok,err} */
const _slimeAnimCache=new Map();  /* url -> {frames,total,loading,failed} */
const _slimeFxCache=new Map();    /* url -> 徑向遮罩後的特效畫布 */

function slimeEntry(id){
  return SlimeAssets.entries[id]||null;
}
function slimeDef(look){
  const l=normalizeLook(look);
  return SLIMES[slimeIndex(l.slime)]||SLIMES[0];
}
function slimeResolveUrl(path){
  if(!path||typeof path!=="string") return null;
  try{ return new URL(path,SLIME_MANIFEST_URL).href; }
  catch(e){ return null; }
}
/* 清單格式：{characters:[{id,name,sprite,idle,hop,
   expressions:[happy,blink,sleep,surprised,angry,heart,
   dizzy],effect}]}，相對路徑以清單位置為基準；
   expressions 也接受 {happy:"...",...} 物件寫法 */
function slimeParseManifest(data){
  const list=data&&Array.isArray(data.characters)
    ?data.characters:[];
  const entries={},order=[];
  list.forEach(ch=>{
    if(!ch||typeof ch.id!=="string") return;
    const exprs={};
    if(Array.isArray(ch.expressions))
      SLIME_EXPR_ORDER.forEach((k,i)=>{
        exprs[k]=slimeResolveUrl(ch.expressions[i]); });
    else if(ch.expressions&&typeof ch.expressions==="object")
      SLIME_EXPR_ORDER.forEach(k=>{
        exprs[k]=slimeResolveUrl(ch.expressions[k]); });
    entries[ch.id]={
      id:ch.id,
      name:typeof ch.name==="string"&&ch.name?ch.name:ch.id,
      sprite:slimeResolveUrl(ch.sprite),
      idle:slimeResolveUrl(ch.idle),
      hop:slimeResolveUrl(ch.hop),
      effect:slimeResolveUrl(ch.effect),
      expressions:exprs,
    };
    order.push(ch.id);
  });
  return {entries,order};
}
function slimeNotifyMissing(){
  if(SlimeAssets.notified) return;
  SlimeAssets.notified=true;
  try{
    if(typeof connToast==="function")
      connToast("史萊姆素材還沒上傳或暫時抓不到，先用佔位圖，聊天照常可用","warn",7000);
  }catch(e){}
}
function slimeRefreshPanels(){
  try{
    const ov=document.querySelector("#styleOverlay");
    if(ov&&ov.classList.contains("show")
        &&typeof buildStylePanel==="function")
      buildStylePanel();
    if(typeof updatePreviewSummary==="function")
      updatePreviewSummary();
  }catch(e){}
}
async function loadSlimeManifest(manual){
  if(SlimeAssets.status==="loading"&&!manual
      &&SlimeAssets._loading) return false;
  SlimeAssets._loading=true;
  if(manual) SlimeAssets.status="loading";
  let ok=false;
  try{
    const ctrl=(typeof AbortController!=="undefined")
      ?new AbortController():null;
    const timer=ctrl?setTimeout(()=>ctrl.abort(),9000):0;
    const res=await fetch(SLIME_MANIFEST_URL,
      {cache:"no-store",signal:ctrl?ctrl.signal:undefined});
    if(timer) clearTimeout(timer);
    if(!res.ok) throw new Error("manifest "+res.status);
    const data=await res.json();
    const parsed=slimeParseManifest(data);
    if(!parsed.order.length) throw new Error("manifest empty");
    SlimeAssets.entries=parsed.entries;
    SlimeAssets.order=parsed.order;
    SlimeAssets.status="ready";
    SlimeAssets.error="";
    SlimeAssets.notified=false;
    ok=true;
    /* 預載十隻單圖（造型面板縮圖）與自己那隻的
       動畫／表情／特效；其他人的進場才抓，不一次全下 */
    parsed.order.forEach(id=>{
      const e=parsed.entries[id];
      if(e.sprite) slimeImg(e.sprite);
    });
    try{ slimePreloadLook(myLook); }catch(e){}
  }catch(err){
    SlimeAssets.status="error";
    SlimeAssets.error=String(err&&err.message||err);
    slimeNotifyMissing();
    /* 背景自動重抓：素材上傳完成不用重新整理 */
    clearTimeout(SlimeAssets.retryTimer);
    SlimeAssets.retryTimer=setTimeout(
      ()=>loadSlimeManifest(false),20000);
  }
  SlimeAssets._loading=false;
  slimeRefreshPanels();
  return ok;
}
function slimePreloadLook(look){
  const e=slimeEntry(normalizeLook(look).slime);
  if(!e) return;
  [e.sprite,e.effect].forEach(u=>{ if(u) slimeImg(u); });
  SLIME_EXPR_ORDER.forEach(k=>{
    if(e.expressions[k]) slimeImg(e.expressions[k]); });
  [e.idle,e.hop].forEach(u=>{ if(u) slimeAnim(u); });
}
/* 圖片抓取：載好才回傳，抓不到回 null（不破圖） */
function slimeImg(url){
  if(!url) return null;
  let rec=_slimeImgCache.get(url);
  if(!rec){
    const img=new Image();
    img.decoding="async";
    rec={img,ok:false,err:false};
    img.onload=()=>{ rec.ok=true; slimeRefreshPanels(); };
    img.onerror=()=>{ rec.err=true; };
    img.src=url;
    _slimeImgCache.set(url,rec);
  }
  return rec.ok?rec.img:null;
}
/* 動畫 WebP：用 ImageDecoder 解出影格在畫布逐格播
   （canvas drawImage 對動畫圖多半只畫第一格）。
   影格縮到 288px 存，十隻全解也有限；不支援
   ImageDecoder 的瀏覽器退回 <img> 本身（能動就動，
   不能動至少是第一格，身體擠壓彈跳仍由程式補）。 */
function slimeAnim(url){
  if(!url) return null;
  let rec=_slimeAnimCache.get(url);
  if(rec) return rec;
  rec={frames:null,total:0,loading:true,failed:false};
  _slimeAnimCache.set(url,rec);
  if(typeof ImageDecoder==="undefined"){
    rec.loading=false; rec.failed=true;
    slimeImg(url);
    return rec;
  }
  (async()=>{
    try{
      const res=await fetch(url,{cache:"force-cache"});
      if(!res.ok) throw new Error("anim "+res.status);
      const buf=await res.arrayBuffer();
      const dec=new ImageDecoder({data:buf,type:"image/webp"});
      await dec.tracks.ready;
      const track=dec.tracks.selectedTrack;
      const count=track?track.frameCount:0;
      if(!count) throw new Error("anim no frames");
      const frames=[];
      let total=0;
      for(let i=0;i<count;i++){
        const r=await dec.decode({frameIndex:i});
        const vf=r.image;
        const dur=Math.max(40,(vf.duration||100000)/1000);
        let bmp;
        try{
          bmp=await createImageBitmap(vf,
            {resizeWidth:288,resizeHeight:288,
             resizeQuality:"high"});
        }catch(e){ bmp=await createImageBitmap(vf); }
        vf.close();
        frames.push({bmp,dur});
        total+=dur;
      }
      dec.close();
      rec.frames=frames; rec.total=total; rec.loading=false;
    }catch(e){
      rec.loading=false; rec.failed=true;
      slimeImg(url); /* 退回靜態圖 */
    }
  })();
  return rec;
}
function slimeAnimFrame(url,tSec){
  const rec=slimeAnim(url);
  if(!rec) return null;
  if(rec.frames&&rec.total>0){
    let ms=((tSec*1000)%rec.total+rec.total)%rec.total;
    for(const f of rec.frames){
      if(ms<f.dur) return f.bmp;
      ms-=f.dur;
    }
    return rec.frames[0].bmp;
  }
  if(rec.failed) return slimeImg(url);
  return null; /* 解碼中：先用表情／單圖頂著 */
}
/* 元素特效：徑向遮罩柔邊（星空特效的方形星雲底
   不會露方角），快取遮罩後畫布 */
function slimeEffectCanvas(url){
  const img=slimeImg(url);
  if(!img) return null;
  let cv=_slimeFxCache.get(url);
  if(cv) return cv;
  cv=document.createElement("canvas");
  cv.width=cv.height=384;
  const g=cv.getContext("2d");
  g.drawImage(img,0,0,384,384);
  g.globalCompositeOperation="destination-in";
  const grad=g.createRadialGradient(192,192,90,192,192,192);
  grad.addColorStop(0,"rgba(0,0,0,1)");
  grad.addColorStop(0.72,"rgba(0,0,0,0.85)");
  grad.addColorStop(1,"rgba(0,0,0,0)");
  g.fillStyle=grad;
  g.fillRect(0,0,384,384);
  _slimeFxCache.set(url,cv);
  return cv;
}
/* 七表情對應（配合現有按鍵動作）：
   Z 被巴頭 dizzy／X 被踹飛 surprised、落地 dizzy／
   C 被丟中 angry／V 被抓 surprised 掙扎／揮手 heart／
   睡覺 sleep／平常 happy 偶爾 blink。
   既有表情系統（貼圖／待機／受擊）的 20 種表情
   一律收斂到這七種，不另外做圖。 */
function slimeExprFor(c){
  const struggle=!!(c.grabbed||c.thrownBy||c.flyingThrow
    ||c.struggleT>0);
  if(struggle) return "surprised";          /* V 被抓／X 飛出去 */
  if(c.poopT>0) return "angry";             /* C 被丟中 */
  if((c.hurtT>0||c.hurtVisualT>0)&&c.hurtKind==="slap")
    return "dizzy";                          /* Z 被巴頭 */
  if(c.hurtVisualT>0&&c.hurtKind==="kick")
    return "surprised";                      /* X 被踹（旁觀者畫面） */
  if(c.waveT>0) return "heart";             /* 揮手打招呼 */
  switch(c.expr){
    case "sleepy": return "sleep";
    case "dizzy": case "pain": return "dizzy";
    case "angry": case "fight": return "angry";
    case "surprised": case "scared": case "cry":
    case "plead": return "surprised";
    case "love": case "shy": return "heart";
    case "happy": case "laugh": case "excited":
    case "smug": case "cool": return "happy";
    default:
      return c.blinkT<0?"blink":"happy";    /* 平常開心、偶爾眨眼 */
  }
}
function slimeIsMoving(c){
  return !!(c.moving||c.netMoving)
    &&!c.grabbed&&!c.thrownBy&&!c.flyingThrow;
}
/* 畫一隻史萊姆：原點＝腳底中心，hgt＝舊生物全高
   （1.34S），素材圖 512 方圖、身體約佔中下段，
   圖寬取 hgt*1.48 讓身體大小與舊生物相近、名牌
   位置不跑。動作（擠壓／傾斜／彈跳）由狀態驅動
   疊在圖片上；圖片本身不被程式重畫或洗色。 */
function slimeDrawChar(g,c,dt,hgt){
  const look=normalizeLook(c.look);
  const def=slimeDef(look);
  const entry=slimeEntry(look.slime);
  const t=performance.now()/1000+(c.phase||0);
  const amp=(typeof reducedMotion!=="undefined"
    &&reducedMotion)?0.35:1;
  const moving=slimeIsMoving(c);
  const expr=slimeExprFor(c);
  const D=hgt*1.48;                 /* 素材圖顯示邊長 */
  /* 身體動態：呼吸／走路彈跳／揮手傾斜／受擊壓扁／
     被抓掙扎／坐下攤開／攻擊前撲，皆小幅不變形臉 */
  let sx=1,sy=1,lean=0,lift=0,sway=0;
  sy*=1+Math.sin(t*2.2)*0.012*amp;
  if(moving){
    const ph=c.walkPhase||t*7;
    lift+=Math.abs(Math.sin(ph))*0.045*hgt*amp;
    lean+=(c.faceX||0)*0.05;
    sway+=Math.sin(ph)*0.012*hgt*amp;
  }
  if(c.waveT>0){
    const w=Math.min(1,c.waveT);
    lean+=Math.sin(t*7)*0.10*w*amp;
    lift+=Math.abs(Math.sin(t*7))*0.03*hgt*w*amp;
  }
  if(c.hurtT>0||c.hurtVisualT>0){
    sy*=0.90; sx*=1.07;
    lean-=((c.faceX||0)>=0?1:-1)*0.06;
  }
  if(c.grabbed||c.thrownBy){
    sy*=1.08+Math.sin(t*21)*0.03*amp;
    lean+=Math.sin(t*13)*0.08*amp;
    sway+=Math.sin(t*17)*0.014*hgt*amp;
  }
  if(c.gestureT>0&&c.gesture==="sit"){ sy*=0.86; sx*=1.08; }
  if(c.gestureT>0&&(c.gesture==="dance"||c.gesture==="clap"
      ||c.gesture==="cheer")){
    lift+=Math.abs(Math.sin(t*8))*0.04*hgt*amp;
    lean+=Math.sin(t*8)*0.06*amp;
  }
  if(c.gestureT>0&&c.gesture==="bow"){ sy*=0.92; lean+=0.10; }
  if(c.gestureT>0&&c.gesture==="stretch") sy*=1.10;
  const act=(c.act&&typeof elapsed!=="undefined"
    &&elapsed-c.act.start<c.act.dur)?c.act:null;
  if(act){
    const p=Math.max(0,Math.min(1,
      (elapsed-act.start)/act.dur));
    const s=Math.sin(Math.PI*p);
    const dir=(c.faceX||0)<0?-1:1;
    if(act.kind==="slap"){ lean+=dir*0.16*s; lift+=0.03*hgt*s*amp; }
    else if(act.kind==="kick"){
      if(p<0.3) sy*=1-0.10*(p/0.3);
      else{ lean+=dir*0.14*s; lift+=0.05*hgt*s*amp; }
    }
    else if(act.kind==="poop"){ lean+=dir*0.12*s; lift+=0.03*hgt*s*amp; }
    else if(act.kind==="throw"){
      lean+=dir*0.08+Math.sin(t*11)*0.06*amp;
      lift+=Math.abs(Math.sin(t*11))*0.02*hgt*amp;
    }
  }
  if(expr==="dizzy") lean+=Math.sin(t*4.5)*0.06*amp;
  if(expr==="sleep"){ sy*=0.96; lean+=0.03+Math.sin(t*1.6)*0.02*amp; }
  sx*=Math.max(0.78,Math.min(1.28,c.sx||1));
  sy*=Math.max(0.78,Math.min(1.28,c.sy||1));
  if(c.turnT>0)
    sx*=1-0.18*Math.sin(Math.PI
      *Math.max(0,Math.min(1,1-c.turnT/0.09)));
  const flip=(c.faceX||0)<-0.25?-1:1;
  g.save();
  g.translate(sway,-lift);
  g.rotate(lean);
  g.scale(flip*sx,sy);
  const drawImg=(src,scale,alpha,dy)=>{
    if(!src) return false;
    const d=D*(scale||1);
    g.save();
    if(alpha!==undefined) g.globalAlpha=alpha;
    g.drawImage(src,-d/2,-d*(492/512)+(dy||0),d,d);
    g.restore();
    return true;
  };
  let drawn=false;
  if(entry){
    /* 元素特效疊在身體後方，呼吸式明暗＋微浮；
       揮手／攻擊／受擊時更明顯 */
    const fxCv=entry.effect
      ?slimeEffectCanvas(entry.effect):null;
    if(fxCv){
      const boost=(c.waveT>0||act||c.hurtT>0
        ||expr==="heart"||expr==="angry")?0.25:0;
      const a=0.42+boost+0.14*Math.sin(t*2.6)*amp;
      drawImg(fxCv,1.14,Math.max(0.15,Math.min(0.9,a)),
        Math.sin(t*1.9)*0.02*hgt*amp);
    }
    /* 表情優先：特殊表情用表情圖；平常 happy／blink
       用 idle／hop 動畫（blink 瞬間換眨眼圖） */
    if(expr!=="happy"&&expr!=="blink")
      drawn=drawImg(slimeImg(entry.expressions[expr]));
    if(!drawn&&expr==="blink"&&!moving)
      drawn=drawImg(slimeImg(entry.expressions.blink));
    if(!drawn){
      const animUrl=moving?entry.hop:entry.idle;
      drawn=drawImg(slimeAnimFrame(animUrl,t));
    }
    if(!drawn)
      drawn=drawImg(slimeImg(entry.expressions[expr])
        ||slimeImg(entry.expressions.happy)
        ||slimeImg(entry.sprite));
  }
  if(!drawn){ g.scale(flip,1); /* 佔位文字不鏡像 */
    slimeDrawPlaceholder(g,def,hgt,t); }
  g.restore();
  return drawn;
}
/* 素材未上傳／抓不到／載入中：友善佔位，不破圖。
   只畫柔和圓角牌＋文字，不冒充史萊姆本體 */
function slimeDrawPlaceholder(g,def,hgt,t){
  const w=hgt*0.92,h=hgt*0.72;
  g.save();
  g.globalAlpha=0.92;
  g.fillStyle="rgba(255,251,240,0.92)";
  g.strokeStyle=def.c;
  g.lineWidth=Math.max(1.5,hgt*0.02);
  g.setLineDash([hgt*0.05,hgt*0.04]);
  const r=hgt*0.16,x=-w/2,y=-h;
  g.beginPath();
  g.moveTo(x+r,y);
  g.lineTo(x+w-r,y); g.quadraticCurveTo(x+w,y,x+w,y+r);
  g.lineTo(x+w,y+h-r); g.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  g.lineTo(x+r,y+h); g.quadraticCurveTo(x,y+h,x,y+h-r);
  g.lineTo(x,y+r); g.quadraticCurveTo(x,y,x+r,y);
  g.closePath(); g.fill(); g.stroke();
  g.setLineDash([]);
  g.fillStyle=def.dark;
  g.textAlign="center";
  g.font="700 "+Math.round(hgt*0.17)+"px sans-serif";
  g.fillText(def.name,0,-h*0.58);
  g.font="600 "+Math.round(hgt*0.13)+"px sans-serif";
  g.globalAlpha=0.75+0.25*Math.sin(t*3);
  g.fillText(SlimeAssets.status==="error"
    ?"素材還沒上傳":"素材載入中…",0,-h*0.30);
  g.restore();
}
/* 造型面板用：十隻清單（清單未到先用內建十隻，
   名稱與顏色都在，可先選、素材到自動換上） */
function slimePanelList(){
  if(SlimeAssets.status==="ready"&&SlimeAssets.order.length)
    return SlimeAssets.order.map(id=>{
      const e=SlimeAssets.entries[id];
      const def=SLIMES[slimeIndex(id)]||SLIMES[0];
      return {id,name:e.name||def.name,c:def.c,
        sprite:e.sprite};
    });
  return SLIMES.map(d=>({id:d.id,name:d.name,c:d.c,
    sprite:null}));
}
loadSlimeManifest(false);
