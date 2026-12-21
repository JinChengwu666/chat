/* 聊聊基地 — app-slime.js（s91 史萊姆素材改放 GitHub 同站＋程式粒子特效）
   十隻元素史萊姆（water／fire／leaf／angel／dark／
   earth／ice／lightning／forest／galaxy）以圖片素材
   呈現，不再用程式畫角色。素材放在同站
   assets/slime/（單主體版，空間快用完再搬
   Supabase；推送工具只收文字檔，圖檔比照
   bin-data 以 base64 文字 .txt 存放、網頁解碼），
   網頁讀 assets/slime/manifest.json 清單
   抓圖：待機 idle 動畫、移動 hop 動畫、表情圖
   （平常只用開心臉不眨眼，sleep／surprised／
   angry／heart／dizzy 只在 Z/X/C/V 判定、睡覺、
   揮手、被抓時切換，見 slimeExprFor）。元素特效不用
   圖、改程式粒子（水泡／火星／落葉／羽毛光圈／紫霧／
   土石／雪花／電光／花瓣螢火／星塵），待機淡淡、
   開心爆發、被打散開；清單裡的 effect 圖不再載入。look 存 slime id，經 presence 與
   身分證 avatar 即時同步（見 app-core normalizeLook）。
   素材未上傳或抓不到時不破圖：場景顯示友善佔位、
   造型面板顯示提示與重試，聊天／背包／個人房照常，
   背景每 20 秒自動重抓清單，上傳完成即自動換上。 */
"use strict";
const SLIME_MANIFEST_URL="assets/slime/manifest.json";
const SLIME_EXPR_ORDER=["happy","blink","sleep","surprised",
  "angry","heart","dizzy"];
/* status: loading（抓清單中）／ready／error（未上傳或抓不到） */
const SlimeAssets={status:"loading",entries:{},order:[],
  error:"",retryTimer:0,notified:false};
const _slimeImgCache=new Map();   /* url -> {img,ok,err} */
const _slimeAnimCache=new Map();  /* url -> {frames,total,loading,failed} */

function slimeEntry(id){
  return SlimeAssets.entries[id]||null;
}
function slimeDef(look){
  /* 顏色查詢允許 NPC（姆德／老萊本體與圖鑑預覽要用）；
     玩家造型清洗仍由 normalizeLook 預設拒絕 NPC */
  const l=normalizeLook(look,{allowNpc:true});
  return SLIMES[slimeIndex(l.slime)]||SLIMES[0];
}
function slimeResolveUrl(path){
  if(!path||typeof path!=="string") return null;
  try{ return new URL(path,
    new URL(SLIME_MANIFEST_URL,document.baseURI)).href; }
  catch(e){ return null; }
}
/* 清單格式：{characters:[{id,name,sprite,idle,hop,
   expressions:[happy,blink,sleep,surprised,angry,heart,
   dizzy]}]}，相對路徑以清單位置為基準（effect 欄位
   忽略，特效改程式粒子）；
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
      buildStylePanel(true,true);
    /* 造型・圖鑑合一面板開著時素材到齊自動換上
       （buildStylePanel 已在上面重畫列表與詳情） */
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
       動畫／表情；其他人的進場才抓，不一次全下 */
    parsed.order.forEach(id=>{
      const e=parsed.entries[id];
      if(e.sprite) slimeImg(e.sprite);
    });
    try{ slimePreloadLook(myLook);
      /* 清單晚到時，場上真人的表情圖一併補載 */
      chars.forEach(c=>{ if(c.remote)
        slimePreloadExpressions(c.look); });
    }catch(e){}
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
/* 只預載判定／狀態表情圖（真人進場／換造型時）：
   Z 暈眩、X 驚訝、V 驚訝、C 生氣、揮手愛心、睡覺，
   命中當下立刻切臉，不被載圖延遲蓋回開心臉（s130） */
function slimePreloadExpressions(look){
  const e=slimeEntry(
    normalizeLook(look,{allowNpc:true}).slime);
  if(!e) return;
  ["dizzy","surprised","angry","heart","sleep"]
    .forEach(k=>{ if(e.expressions[k])
      slimeImg(e.expressions[k]); });
}
function slimePreloadLook(look){
  const e=slimeEntry(
    normalizeLook(look,{allowNpc:true}).slime);
  if(!e) return;
  if(e.sprite) slimeImg(e.sprite);
  SLIME_EXPR_ORDER.forEach(k=>{
    if(e.expressions[k]) slimeImg(e.expressions[k]); });
  [e.idle,e.hop].forEach(u=>{ if(u) slimeAnim(u); });
}
/* 素材檔是 base64 文字（.png.txt／.webp.txt）：
   抓回來解碼成 bytes，圖片與動畫共用同一份快取。
   解碼後驗證圖片檔頭（PNG／WebP）：快取拿到舊的
   錯誤回應（部署傳播中的 404 頁等）時不把壞資料
   當圖用，改繞過快取重抓一次，情境圖／角色圖
   才不會莫名不顯示。 */
const _slimeBytesCache=new Map(); /* url -> Promise<Uint8Array> */
function slimeDecodeBytes(text){
  const bin=atob(String(text||"").replace(/\s+/g,""));
  const bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  const isPng=bytes.length>8&&bytes[0]===0x89
    &&bytes[1]===0x50&&bytes[2]===0x4e&&bytes[3]===0x47;
  const isWebp=bytes.length>12
    &&String.fromCharCode(bytes[0],bytes[1],bytes[2],bytes[3])==="RIFF"
    &&String.fromCharCode(bytes[8],bytes[9],bytes[10],bytes[11])==="WEBP";
  if(!isPng&&!isWebp) throw new Error("slime asset not image");
  return bytes;
}
/* 抓素材加 15 秒逾時：連線卡住不讓情境圖永遠
   停在載入中，逾時走繞快取重抓／上層退避重試 */
function slimeFetchText(url,cacheMode){
  const opt={cache:cacheMode};
  let timer=null;
  if(typeof AbortController!=="undefined"){
    const ctl=new AbortController();
    opt.signal=ctl.signal;
    timer=setTimeout(()=>ctl.abort(),15000);
  }
  return fetch(url,opt).then(res=>{
    if(timer) clearTimeout(timer);
    if(!res.ok) throw new Error("slime asset "+res.status);
    return res.text();
  },err=>{ if(timer) clearTimeout(timer); throw err; });
}
function slimeFetchBytes(url){
  let p=_slimeBytesCache.get(url);
  if(!p){
    p=(async()=>{
      try{
        return slimeDecodeBytes(
          await slimeFetchText(url,"force-cache"));
      }catch(err){
        /* 繞過快取重抓一次（帶時間戳、no-store） */
        const u=new URL(url,document.baseURI);
        u.searchParams.set("_retry",Date.now().toString(36));
        return slimeDecodeBytes(
          await slimeFetchText(u.href,"no-store"));
      }
    })();
    p.catch(()=>_slimeBytesCache.delete(url));
    _slimeBytesCache.set(url,p);
  }
  return p;
}
/* 圖片抓取：載好才回傳，抓不到回 null（不破圖） */
function slimeImg(url){
  if(!url) return null;
  let rec=_slimeImgCache.get(url);
  if(!rec){
    const img=new Image();
    img.decoding="async";
    rec={img,ok:false,err:false,url:null};
    img.onload=()=>{ rec.ok=true; slimeRefreshPanels(); };
    img.onerror=()=>{ rec.err=true; };
    _slimeImgCache.set(url,rec);
    slimeFetchBytes(url).then(bytes=>{
      rec.url=URL.createObjectURL(new Blob([bytes],
        {type:url.includes(".png")?"image/png":"image/webp"}));
      img.src=rec.url;
    }).catch(()=>{ rec.err=true; });
  }
  return rec.ok?rec.img:null;
}
/* 造型面板縮圖用：解碼好的 object URL，沒好先回 null
   （載好會 slimeRefreshPanels 自動換上） */
function slimeImgUrl(url){
  if(!url) return null;
  slimeImg(url);
  const rec=_slimeImgCache.get(url);
  return rec&&rec.ok?rec.url:null;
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
      const buf=(await slimeFetchBytes(url)).buffer;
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
/* ---- 元素特效：乾淨型程式粒子（裝扮型公開版主體
   特效畫進圖，s173 再疊程式高貴粒子，見下方
   SLIME_PREMIUM）----
   每隻一種粒子語言，位置由種子＋時間決定（不用存
   狀態、各人畫面一致）：water 水滴泡泡上飄、fire
   火苗火星跳動、leaf 葉子花瓣飄落、angel 羽毛＋
   光圈、dark 紫霧漂移、earth 土石環繞、ice 雪花
   落下、lightning 電光閃爍、forest 花瓣＋螢火、
   galaxy 星塵旋轉。mode：0 待機淡淡、1 開心爆發
   （揮手／愛心眼／跳舞歡呼）、2 被打散開（受擊／
   暈眩／被抓）。layer 0 畫身體後、1 畫身體前（較淡） */
const SLIME_FX={
  water:{motion:"rise",cols:["#7FD1F7","#3FA7E0","#DFF4FF"]},
  fire:{motion:"rise",cols:["#FFB03A","#F0732A","#FFD94D","#E8481F"]},
  leaf:{motion:"fall",cols:["#8FD14F","#5FA83C","#F2A0A8","#D8F2C0"]},
  angel:{motion:"orbit",cols:["#FFFFFF","#FFE9B8","#F4C95D"]},
  dark:{motion:"drift",cols:["#8B5CC7","#5B338F","#C9A8E8"]},
  earth:{motion:"orbit",cols:["#B07B4F","#8A5A33","#D9B98A"]},
  ice:{motion:"fall",cols:["#FFFFFF","#BFE9F7","#8FD1E8"]},
  lightning:{motion:"flicker",cols:["#FFD94D","#F7C948","#FFF3C4"]},
  forest:{motion:"fall",cols:["#F2A0A8","#FFE9A8","#8FD14F","#FFD1DC"]},
  galaxy:{motion:"orbit",cols:["#FFE9A8","#C9BFF2","#FFFFFF","#9F8FE8"]},
  /* 11–20 商城史萊姆粒子（依登記表） */
  moon:{motion:"orbit",cols:["#F1E3C6","#B8A9D9","#F4C95D","#FFFFFF"]},
  sun:{motion:"rise",cols:["#F4C95D","#F7DC6F","#F1948A","#FFF3C4"]},
  sakura:{motion:"fall",cols:["#F2A0A8","#FBD9DE","#F1E3C6","#D98880"]},
  snow:{motion:"fall",cols:["#FFFFFF","#F1E3C6","#A8D8EA","#F2A0A8"]},
  rainbow:{motion:"orbit",cols:["#F2A0A8","#F4C95D","#8FD14F","#7FB3D5","#B8A9D9"]},
  crystal:{motion:"orbit",cols:["#76D7C4","#B8A9D9","#FFFFFF","#D2F2EA"]},
  magma:{motion:"rise",cols:["#F1948A","#F4C95D","#E8481F","#FFB03A"]},
  steel:{motion:"drift",cols:["#7FB3D5","#F1E3C6","#D6EAF8","#C68B4E"]},
  pearl:{motion:"rise",cols:["#F1E3C6","#F2A0A8","#FFFFFF","#76D7C4"]},
  ruby:{motion:"orbit",cols:["#D98880","#F4C95D","#B23A48","#F5C6C0"]},
  /* 21–22 NPC 粒子：姆德紫霧＋紅圍巾色、老萊暖塵＋金幣光 */
  mude:{motion:"drift",cols:["#8B6FC7","#4B2E83","#B23A48","#EFE6FA"]},
  laolai:{motion:"orbit",cols:["#E8CCA8","#C9A27E","#F4C95D","#8B5A2B"]},
};
function slimeRand(n){
  const x=Math.sin(n*127.1+311.7)*43758.5453;
  return x-Math.floor(x);
}
function slimeFxShape(g,kind,s,rot,col,alpha){
  g.save(); g.rotate(rot); g.globalAlpha=alpha;
  g.fillStyle=col; g.strokeStyle=col;
  if(kind==="water"||kind==="pearl"){            /* 泡泡：空心圓＋高光 */
    g.lineWidth=Math.max(1,s*0.16);
    g.beginPath(); g.arc(0,0,s,0,6.283); g.stroke();
    g.globalAlpha=alpha*0.9;
    g.beginPath(); g.arc(-s*0.35,-s*0.35,s*0.22,0,6.283);
    g.fill();
  }else if(kind==="fire"||kind==="magma"){       /* 火苗：上尖下圓 */
    g.beginPath();
    g.moveTo(0,-s*1.7);
    g.quadraticCurveTo(s*0.95,-s*0.2,s*0.55,s*0.75);
    g.quadraticCurveTo(0,s*1.15,-s*0.55,s*0.75);
    g.quadraticCurveTo(-s*0.95,-s*0.2,0,-s*1.7);
    g.fill();
  }else if(kind==="leaf"||kind==="forest"||kind==="sakura"){
    /* 葉子／花瓣：兩弧成瓣＋中脈 */
    g.beginPath();
    g.moveTo(0,-s*1.3);
    g.quadraticCurveTo(s*0.95,0,0,s*1.3);
    g.quadraticCurveTo(-s*0.95,0,0,-s*1.3);
    g.fill();
    g.globalAlpha=alpha*0.55; g.strokeStyle="#FFFFFF";
    g.lineWidth=Math.max(0.8,s*0.12);
    g.beginPath(); g.moveTo(0,-s*1.1); g.lineTo(0,s*1.1);
    g.stroke();
  }else if(kind==="angel"){      /* 羽毛：長瓣＋羽軸 */
    g.beginPath();
    g.moveTo(0,-s*1.7);
    g.quadraticCurveTo(s*0.75,-s*0.4,s*0.3,s*1.2);
    g.quadraticCurveTo(0,s*1.55,-s*0.3,s*1.2);
    g.quadraticCurveTo(-s*0.75,-s*0.4,0,-s*1.7);
    g.fill();
    g.globalAlpha=alpha*0.6; g.strokeStyle="#E8C98A";
    g.lineWidth=Math.max(0.8,s*0.12);
    g.beginPath(); g.moveTo(0,-s*1.4); g.lineTo(0,s*1.5);
    g.stroke();
  }else if(kind==="dark"||kind==="mude"){ /* 紫霧：柔邊霧團 */
    const gr=g.createRadialGradient(0,0,0,0,0,s*2.1);
    gr.addColorStop(0,col); gr.addColorStop(1,"rgba(91,51,143,0)");
    g.fillStyle=gr;
    g.beginPath(); g.arc(0,0,s*2.1,0,6.283); g.fill();
  }else if(kind==="earth"||kind==="steel"||kind==="laolai"){ /* 土石／暖塵小石 */
    g.beginPath();
    g.moveTo(-s,-s*0.4); g.lineTo(-s*0.3,-s);
    g.lineTo(s*0.8,-s*0.7); g.lineTo(s,s*0.35);
    g.lineTo(s*0.25,s); g.lineTo(-s*0.75,s*0.7);
    g.closePath(); g.fill();
  }else if(kind==="ice"||kind==="snow"){        /* 雪花：六臂 */
    g.lineWidth=Math.max(1,s*0.18); g.lineCap="round";
    for(let k=0;k<3;k++){
      g.save(); g.rotate(k*1.047);
      g.beginPath(); g.moveTo(0,-s*1.25); g.lineTo(0,s*1.25);
      g.stroke(); g.restore();
    }
    g.beginPath(); g.arc(0,0,s*0.28,0,6.283); g.fill();
  }else if(kind==="lightning"){  /* 電光：閃電折線 */
    g.beginPath();
    g.moveTo(s*0.35,-s*1.6); g.lineTo(-s*0.55,s*0.15);
    g.lineTo(s*0.05,s*0.15); g.lineTo(-s*0.35,s*1.6);
    g.lineTo(s*0.65,-s*0.25); g.lineTo(s*0.02,-s*0.25);
    g.closePath(); g.fill();
  }else{                          /* galaxy 星塵：四芒星 */
    g.beginPath();
    g.moveTo(0,-s*1.5);
    g.quadraticCurveTo(s*0.22,-s*0.22,s*1.5,0);
    g.quadraticCurveTo(s*0.22,s*0.22,0,s*1.5);
    g.quadraticCurveTo(-s*0.22,s*0.22,-s*1.5,0);
    g.quadraticCurveTo(-s*0.22,-s*0.22,0,-s*1.5);
    g.fill();
  }
  g.restore();
}

/* ---- 裝扮型 23–32 高貴質感程式粒子（s173）----
   主體維持公開版 s172 特效版素材完全不換圖（特效
   畫進圖裡），程式只在周邊疊加：元素色光霧襯底、
   柔和金色光暈呼吸、腳下雙層淡金光圈脈動、細緻
   金粉微塵緩慢上升（柔光暈邊、數量少、透明度低、
   避開臉部）、偶爾四芒星芒閃爍。乾淨型 1–20 與
   NPC 粒子、CG 粒子不變。 */
const SLIME_PREMIUM={
  wind:"#5FC9A7",   /* 風：青綠 */
  rain:"#5B9BD5",   /* 雨：藍 */
  fog:"#E8DFCE",    /* 霧：乳白 */
  dawn:"#F4C95D",   /* 晨光：奶金 */
  dusk:"#F1948A",   /* 黃昏：橘粉 */
  dream:"#6B5BB5",  /* 夢境：靛紫 */
  memory:"#76D7C4", /* 記憶：透亮藍 */
  time:"#D9B36A",   /* 時間：香檳金 */
  sound:"#3FB8AF",  /* 聲音：青 */
  shadow:"#4B2E83", /* 影子：深紫 */
};
function slimeHexA(hex,a){
  const n=parseInt(hex.slice(1),16);
  return "rgba("+((n>>16)&255)+","+((n>>8)&255)+","
    +(n&255)+","+a+")";
}
function slimeDrawPremium(g,def,c,t,hgt,mode,layer,amp){
  const mist=SLIME_PREMIUM[def.kind];
  const gold="#E8C476";
  const breathe=0.5+0.5*Math.sin(t*1.4+(c.phase||0));
  const boost=mode===1?1.5:(mode===2?1.25:1);
  if(layer===0){
    g.save();
    /* 元素色光霧襯底（柔邊橢圓，緩慢呼吸） */
    const mr=hgt*(0.78+0.05*breathe*amp);
    const mg=g.createRadialGradient(0,-hgt*0.48,0,
      0,-hgt*0.48,mr);
    mg.addColorStop(0,slimeHexA(mist,0.30*boost));
    mg.addColorStop(0.6,slimeHexA(mist,0.14*boost));
    mg.addColorStop(1,slimeHexA(mist,0));
    g.fillStyle=mg;
    g.beginPath();
    g.ellipse(0,-hgt*0.48,mr,mr*0.88,0,0,6.283);
    g.fill();
    /* 柔和金色光暈呼吸（貼身一圈） */
    const hr=hgt*(0.58+0.04*breathe*amp);
    const hg=g.createRadialGradient(0,-hgt*0.46,hr*0.55,
      0,-hgt*0.46,hr);
    hg.addColorStop(0,slimeHexA(gold,0));
    hg.addColorStop(0.75,slimeHexA(gold,
      (0.10+0.08*breathe)*boost));
    hg.addColorStop(1,slimeHexA(gold,0));
    g.fillStyle=hg;
    g.beginPath(); g.arc(0,-hgt*0.46,hr,0,6.283); g.fill();
    /* 腳下雙層淡金光圈脈動 */
    for(let k=0;k<2;k++){
      const pulse=1+(0.05+0.04*k)
        *Math.sin(t*2.2-k*1.1+(c.phase||0))*amp;
      g.globalAlpha=(k===0?0.5:0.3)*boost
        *(0.75+0.25*breathe);
      g.strokeStyle=gold;
      g.lineWidth=Math.max(1,hgt*(k===0?0.016:0.011));
      g.shadowColor=gold; g.shadowBlur=hgt*0.05;
      g.beginPath();
      g.ellipse(0,-hgt*0.015,
        hgt*(0.44+0.10*k)*pulse,
        hgt*(0.115+0.028*k)*pulse,0,0,6.283);
      g.stroke();
    }
    g.restore();
    return;
  }
  /* 前層：金粉微塵緩慢上升（避開臉部，只走兩側） */
  const count=mode===1?16:(mode===2?13:10);
  const seedBase=(c.phase||0)*23.7;
  for(let i=0;i<count;i++){
    const r1=slimeRand(seedBase+i*3+1),
          r2=slimeRand(seedBase+i*3+2),
          r3=slimeRand(seedBase+i*3+3);
    const speed=(mode===2?0.16:0.045+r2*0.035)
      *(amp<1?0.55:1);
    const p=((t*speed+r1)%1+1)%1;
    const fade=Math.sin(Math.PI*p);
    const side=i%2===0?-1:1;
    const x=side*hgt*(0.34+r3*0.34)
      +Math.sin(t*(0.9+r3)+r1*9)*0.035*hgt*amp;
    const y=-hgt*(0.04+p*1.02);
    const size=hgt*(0.008+r3*0.010)*(0.7+0.5*fade);
    const alpha=fade*(mode===0?0.55:0.8);
    g.save();
    /* 柔光暈邊 */
    const dg=g.createRadialGradient(x,y,0,x,y,size*3.2);
    dg.addColorStop(0,slimeHexA("#F7DC6F",alpha));
    dg.addColorStop(0.4,slimeHexA(gold,alpha*0.45));
    dg.addColorStop(1,slimeHexA(gold,0));
    g.fillStyle=dg;
    g.beginPath(); g.arc(x,y,size*3.2,0,6.283); g.fill();
    g.globalAlpha=alpha;
    g.fillStyle="#FFF3C4";
    g.beginPath(); g.arc(x,y,size,0,6.283); g.fill();
    g.restore();
  }
  /* 偶爾四芒星芒閃爍（兩側，不擋臉） */
  for(let i=0;i<3;i++){
    const r1=slimeRand(seedBase+91+i*7),
          r2=slimeRand(seedBase+97+i*7);
    const tw=Math.sin(t*(0.7+i*0.23)+r1*6.283);
    if(tw<0.72) continue;
    const a=((tw-0.72)/0.28)*(mode===0?0.75:1);
    const side=i%2===0?-1:1;
    const x=side*hgt*(0.52+r2*0.22);
    const y=-hgt*(0.55+r1*0.5);
    const s=hgt*0.045*(0.6+0.4*a);
    g.save(); g.translate(x,y);
    g.shadowColor=gold; g.shadowBlur=hgt*0.06;
    slimeFxShape(g,"galaxy",s,t*0.6*amp,"#F7DC6F",a);
    g.restore();
  }
}
function slimeDrawParticles(g,def,c,t,hgt,mode,layer,amp){
  /* 裝扮型（23–32）：公開版主體＋程式高貴粒子疊加 */
  if(SLIME_PREMIUM[def.kind]){
    slimeDrawPremium(g,def,c,t,hgt,mode,layer,amp);
    return;
  }
  const fx=SLIME_FX[def.kind];
  if(!fx) return;
  const count=mode===1?26:(mode===2?22:14);
  const seedBase=(c.phase||0)*17.3;
  /* 乾淨型（1–20）淡淡粒子飄散，維持原樣。 */
  /* 天使光圈／星空軌道環／時間刻度環（只畫後層） */
  if(layer===0&&(def.kind==="angel"||def.kind==="galaxy")){
    g.save();
    const pulse=mode===1?1+0.10*Math.sin(t*7):1;
    g.globalAlpha=mode===0?0.55:0.9;
    g.strokeStyle=def.kind==="angel"?"#F4C95D":"#C9BFF2";
    g.lineWidth=Math.max(1.5,hgt*0.022);
    g.shadowColor=g.strokeStyle;
    g.shadowBlur=hgt*0.06;
    g.beginPath();
    if(def.kind==="angel")
      g.ellipse(0,-hgt*1.02,hgt*0.30*pulse,hgt*0.085*pulse,
        Math.sin(t*1.8)*0.06*amp,0,6.283);
    else
      g.ellipse(0,-hgt*0.46,hgt*0.66*pulse,hgt*0.24*pulse,
        -0.32,0,6.283);
    g.stroke(); g.restore();
  }
  for(let i=0;i<count;i++){
    if((i%3===0?1:0)!==layer) continue;
    const r1=slimeRand(seedBase+i*3+1),
          r2=slimeRand(seedBase+i*3+2),
          r3=slimeRand(seedBase+i*3+3);
    const speed=(mode===2?0.85:0.16+r2*0.14)
      *(amp<1?0.55:1);
    const p=((t*speed+r1)%1+1)%1;      /* 生命週期 0..1 */
    const fade=Math.sin(Math.PI*p);     /* 生滅淡入淡出 */
    let x=0,y=0;
    const spread=mode===1?1.22:1;
    if(mode===2){                        /* 被打：向外散開 */
      const ang=r1*6.283;
      const dist=(0.30+p*0.55)*hgt;
      x=Math.cos(ang)*dist;
      y=-hgt*0.48+Math.sin(ang)*dist*0.8-p*hgt*0.12;
    }else if(fx.motion==="rise"){        /* 上飄（泡泡／火星） */
      x=(r1-0.5)*1.15*hgt*spread
        +Math.sin(t*(1.6+r3)+r1*9)*0.05*hgt*amp;
      y=-p*hgt*1.12;
      if(def.kind==="fire")
        x+=(r1-0.5)*p*hgt*0.5;          /* 火星往外散 */
    }else if(fx.motion==="fall"){        /* 飄落（葉／雪／瓣） */
      x=(r1-0.5)*1.3*hgt*spread
        +Math.sin(t*(1.2+r3*1.6)+r1*9)*0.09*hgt*amp;
      y=-hgt*1.15+p*hgt*1.18;
    }else if(fx.motion==="orbit"){       /* 環繞旋轉 */
      const ang=t*(0.7+r3*0.5)*(amp<1?0.5:1)+r1*6.283;
      const rad=(0.52+r2*0.22)*hgt*spread;
      x=Math.cos(ang)*rad;
      y=-hgt*0.48+Math.sin(ang)*rad*0.42
        +Math.sin(t*2+r1*9)*0.03*hgt*amp;
    }else if(fx.motion==="drift"){       /* 紫霧緩漂 */
      x=(r1-0.5)*1.25*hgt*spread
        +Math.sin(t*0.7+r1*9)*0.10*hgt*amp;
      y=-hgt*(0.15+r2*0.85)+Math.cos(t*0.9+r3*9)*0.05*hgt*amp;
    }else{                               /* 電光閃爍定位 */
      const ang=r1*6.283, rad=(0.48+r2*0.30)*hgt*spread;
      x=Math.cos(ang)*rad;
      y=-hgt*0.5+Math.sin(ang)*rad*0.85;
    }
    let alpha=fade*(mode===0?0.5:(mode===1?0.95:0.9));
    if(fx.motion==="flicker")
      alpha*=(Math.sin(t*13+i*2.7)>0.25?1:0.12);
    if(def.kind==="forest"&&i%3===1)
      alpha*=0.55+0.45*Math.sin(t*3.4+i*1.9);  /* 螢火呼吸 */
    if(layer===1) alpha*=0.75;
    const size=hgt*(0.020+r3*0.026)
      *(mode===1?1.3:1)*(0.7+0.5*fade);
    const rot=(fx.motion==="fall"||fx.motion==="orbit")
      ?t*(0.8+r3)*amp+r1*6.283
      :Math.sin(t*2.4+i)*0.35*amp;
    const col=fx.cols[i%fx.cols.length];
    /* 螢火／星塵／電光帶光暈 */
    if((def.kind==="forest"&&i%3===1)
        ||def.kind==="galaxy"||def.kind==="lightning"){
      g.save(); g.globalAlpha=alpha*0.35; g.fillStyle=col;
      g.beginPath(); g.arc(x,y,size*2.2,0,6.283); g.fill();
      g.restore();
    }
    g.save(); g.translate(x,y);
    slimeFxShape(g,def.kind,size,rot,col,alpha);
    g.restore();
  }
}
/* 表情規則（s90 使用者定版）：平常只用開心臉，
   不眨眼；表情只在 Z／X／C／V 判定時切換，攻擊者
   與被攻擊者都有對應表情（動作在 slimeDrawChar 的
   act／受擊形變）：
   Z 攻擊者開心得意、被巴 dizzy 壓扁；
   X 攻擊者開心、被踹 surprised 飛出、落地 dizzy；
   C 丟者開心、被丟中 angry；
   V 抓者開心、被抓 surprised 掙扎、甩出 dizzy。
   判定表情由 setAtkFace 設定、時間到回開心臉。
   例外保留：睡覺 sleep、揮手 heart；被抓取（V／
   拖曳抓起放桌椅）期間 surprised 掙扎，放下回
   開心臉。貼圖／聊天／待機動作的 expr 不換臉。 */
function slimeExprFor(c){
  const struggle=!!(c.grabbed||c.thrownBy
    ||c.struggleT>0);
  if(struggle) return "surprised"; /* 被抓掙扎（V／拖曳） */
  if(c.atkFaceT>0&&c.atkFace) return c.atkFace;
  if(c.waveT>0) return "heart";    /* 揮手打招呼 */
  if(c.expr==="sleepy") return "sleep"; /* 睡覺狀態 */
  return "happy";                  /* 平常只用開心臉 */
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
  const look=normalizeLook(c.look,
    {allowNpc:!!c.npcSlime});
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
    if(c.hurtKind==="slap"){ sy*=0.80; sx*=1.16; } /* Z 被巴：壓扁 */
    else{ sy*=0.90; sx*=1.07; }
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
  /* 粒子模式：被打散開＞開心爆發＞待機淡淡 */
  const fxMode=(c.hurtT>0||c.hurtVisualT>0||expr==="dizzy"
      ||expr==="angry"||c.grabbed||c.thrownBy)?2
    :((c.waveT>0||expr==="heart"||act
      ||(c.gestureT>0&&(c.gesture==="dance"
        ||c.gesture==="clap"||c.gesture==="cheer")))?1:0);
  slimeDrawParticles(g,def,c,t,hgt,fxMode,0,amp);
  let drawn=false;
  if(entry){
    /* 表情優先：判定／睡覺／揮手／被抓用表情圖；
       平常開心臉用 idle／hop 動畫，不眨眼 */
    if(expr!=="happy")
      drawn=drawImg(slimeImg(entry.expressions[expr]));
    if(!drawn){
      const animUrl=moving?entry.hop:entry.idle;
      drawn=drawImg(slimeAnimFrame(animUrl,t));
    }
    if(!drawn)
      drawn=drawImg(slimeImg(entry.expressions[expr])
        ||slimeImg(entry.expressions.happy)
        ||slimeImg(entry.sprite));
  }
  if(drawn) slimeDrawParticles(g,def,c,t,hgt,fxMode,1,amp);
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
