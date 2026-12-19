/* 聊聊基地 — app-scene.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ============ 厚塗插圖等角場景（Canvas 2D＋F01–F65 新圖檔） ============
   舊家具（SVG 素材／向量繪製／img-* 舊圖）與舊人物畫法已全數刪除，
   場景裡只剩新圖檔：家具 F01–F40、地毯 F41–F44（F17 亦地毯）、
   地板 F45–F48、牆紙 F49–F53 與雙色牆紙 F61–F65（上段花色＋
   下段護牆板成套，無獨立圖檔）、壁掛 F54–F60，人物 char-／act-
   厚塗圖。F 圖載不到就留空，不退回任何舊家具。
   大廳與單人房的 F 編號以固定種子隨機放置（每台裝置同一佈局、
   多人畫面一致）：大廳放大廳屬性家具，單人房放個人房家具＋
   部分大廳家具（屬性規則：大廳家具兩處可放、個人房限單人房），
   隨機位置／方向／翻轉，彼此留走道、不壓出生點；高櫃類偏靠牆。
   隱形立體方塊（佔地 w/d、高度 h、支撐面 surfaces、深度錨點）
   由同一份 item 資料衍生，碰撞／尋路／擺放四方向旋轉共用。
   World coords: x right-down, z left-down. */
const wrap=$("#sceneWrap"), sceneEl=$("#scene"), labelsEl=$("#labels");
let canvas=null, ctx=null, sceneOK=false, zoom=1;
/* false = 預設 fit：大廳自動填滿可用區（見 computeView），視窗
   resize、聊天面板收合／開啟都維持 fit；使用者手動縮放（+/−、
   滾輪、捏合）或拖曳平移後改 true，之後可用區變化只補償
   zoom/pan 保持絕對大小與位置，不強制拉回預設。雙擊場景
   （resetView）回到預設 fit 並清掉手動狀態。 */
let viewManual=false;
/* 固定標準等角視角（30°）：不給玩家調整高低視角，擺設
   才不會看起來歪掉。viewTilt 恆為 1，地板兩軸為
   (.866,.5)／(-.866,.5)（與水平夾 30°、高度倍率 1），
   與家具素材本身的繪製角度一致，家具底邊正好貼齊
   等角格線。右鍵只開選單（app-place.js）。所有場景繪製都走
   P()／wallL／wallR；逆運算在 app-actions.js 的
   floorPoint／screenToWorld 用同一組函數。 */
const viewTilt=1;
const tiltAxisX=()=>Math.sqrt(Math.max(.25,1-.25*viewTilt*viewTilt));
const tiltHeightScale=()=>Math.sqrt(Math.max(.2,2-viewTilt*viewTilt));
let chatOpen=1; /* 1 = chat panel open, 0 = collapsed (animated) */
let S=40, ox=0, oy=0, viewW=800, viewH=600;
const isSmallScreen=()=>!floatWin&&(Math.min(innerWidth,innerHeight)<560
  ||/Mobi|Android|iPhone/.test(navigator.userAgent));
/* Square floor plans, same wall height / platform thickness and the
   same character + furniture scale in both places:
   - hall: 17.16 x 17.16 world units (13.2 enlarged by 30% per side,
     about 1.69x the floor area) — a public lounge with several
     seating groups, a TV wall, a communal long table and a notice
     board;
   - personal room: the original 13.2 x 13.2 bedroom / study,
     layout untouched (app-room.js).
   ROOM is the *current* scene's dimensions; applySceneSet() swaps it
   together with the surfaces / solids / furniture, so collision,
   pathfinding, grabbing, throwing, fit / pan / zoom and PiP all
   follow whichever room is on screen. */
const HALL_ROOM={x:8.58,z:8.58,wall:4.15,thick:.68};
const PERSONAL_ROOM={x:6.6,z:6.6,wall:4.15,thick:.68};
let ROOM=HALL_ROOM;
/* Character-centre limit for the current scene (pad = clearance from
   the floor edge; .32 is the usual walking limit). */
const worldLimit=pad=>ROOM.x-(pad===undefined?.32:pad);
/* Hall coordinates arriving over the network are always hall-sized,
   even while I am looking at my personal room. */
const hallLimit=pad=>HALL_ROOM.x-(pad===undefined?.32:pad);
const CHAR_SCALE=1.24;
/* Camera pan (screen px offset from the fitted full-bleed centre) and the
   active scene drag / pinch, declared early so computeView can clamp pan. */
const pan={x:0,y:0};
let viewBase={ox:0,oy:0,S:40,cx:0,cy:0};
let sceneDrag=null, pinchState=null;
const keysDown={};
let joyVec=null;
/* follow mode: my character keeps trailing followTarget at a polite
   distance until I take over (arrows / floor click / attack / menu) */
let followTarget=null, followPathing=false, followRepath=0;
/* ---- support surfaces: every furniture top in the room ----
   Each entry is the footprint (world x/z) plus the height of its top face,
   taken from the furniture geometry below. Floor-first rule: walking,
   click-to-move, arrow keys, NPC wandering, jumping and fighting all treat
   these tops as obstacles and stay on the floor. The only way onto one is
   the user grabbing a character and dropping it there (c.placedOn); then it
   may move a little on that same surface and falls off the edge to the
   floor, after which avoidance resumes. Walls, the window and the TV
   screen have no entry, so nobody can stand on them. depth = the
   furniture's draw-order key, so a placed character is drawn after (in
   front of) that piece. */
const FLOOR_SURFACE={name:"地板",h:0,depth:-999};
const _rect=(name,h,depth,x0,x1,z0,z1)=>({name,h,depth,x0,x1,z0,z1});
const _disc=(name,h,depth,cx,cz,r)=>({name,h,depth,cx,cz,rx:r,rz:r});
/* Hall layout (17.16 x 17.16): the original furniture keeps its exact
   size and is spread out to the new walls; the extra floor is filled
   with public-lounge pieces — a second armchair pair, a front
   loveseat, a communal long table with stools, a low game shelf —
   never bedroom furniture. Every piece below has a matching draw
   entry in FURNITURE and the same depth key, so standing on it,
   walking around it and draw order all agree. */
/* ---- 家具資料（隱形立體方塊）----
   每件家具一份純資料：{id,kind,x,z,w,d,h,rot,depth,material,
   color/colors,surfaces,extraSolids}。surfaces 是支撐／碰撞面，
   用家具自己的局部座標寫（dx=沿家具前方軸 u、dz=橫軸 v），
   rot 0–3（每次 90°）時由 itemSurfaces 統一旋轉：中心偏移跟著
   轉、長寬互換；繪製端 localBox 用同一套旋轉，所以之後商城
   家具任意方向擺放，畫面／碰撞／支撐永遠一致。depth 是深度
   錨點（預設 x+z），決定繪製先後與站在家具上的人物順序。 */
function rotOffset(dx,dz,rot){
  switch(((rot||0)%4+4)%4){
    case 1: return [-dz,dx];
    case 2: return [-dx,-dz];
    case 3: return [dz,-dx];
    default: return [dx,dz];
  }
}
function rotSize(w,d,rot){ return ((rot||0)%2)?[d,w]:[w,d]; }
function itemDepth(item){ return item.depth!==undefined?item.depth:item.x+item.z; }
/* 家具佔地矩形（世界座標）：有 w/d 直接用（rot 奇數長寬互換）；
   盆栽／坐墩／落地燈沒有 w/d，改用支撐面／實體的最大半徑。
   人物與家具的前後遮擋用這個矩形判，不用中心點——長形家具
   （床、沙發、書桌）若只比中心 x+z，站在床頭旁邊的人深度比
   床中心小，會被整張床圖蓋住只剩腳（2026-12-19 使用者截圖）。 */
function itemRect(item){
  if(item.w&&item.d){
    const [w,d]=rotSize(item.w,item.d,item.rot);
    return {x0:item.x-w/2,x1:item.x+w/2,z0:item.z-d/2,z1:item.z+d/2};
  }
  let r=.4;
  (item.surfaces||[]).concat(item.extraSolids||[]).forEach(sf=>{
    if(sf.r) r=Math.max(r,sf.r);
    if(sf.w) r=Math.max(r,sf.w/2);
    if(sf.d) r=Math.max(r,sf.d/2);
  });
  return {x0:item.x-r,x1:item.x+r,z0:item.z-r,z1:item.z+r};
}
/* 人物 vs 家具誰在前：拿人物位置對佔地矩形的「最近點」比深度。
   站在家具東邊（x 超過右緣）或南邊（z 超過前緣）＝在家具前面，
   不管站在長邊的哪一段；站在西／北邊＝在後面被遮；斜角落用
   最近角落的 x+z 分界。人站在家具上（被抓上去）或飛越家具
   高度時永遠畫在家具前面。回傳 >0 表示人物在前（後畫）。 */
function charVsFurniture(c,f){
  if(f.h!==undefined&&c.pos.y>f.h+.02) return 1;
  const r=f.rect;
  const near=clamp(c.pos.x,r.x0,r.x1)+clamp(c.pos.z,r.z0,r.z1);
  const diff=(c.pos.x+c.pos.z)-near;
  if(Math.abs(diff)<.0001) return 1; /* 站在佔地內（家具上） */
  return diff>0?1:-1;
}
function itemSurfaces(item){
  return (item.surfaces||[]).map(sf=>{
    const [dx,dz]=rotOffset(sf.dx||0,sf.dz||0,item.rot);
    const cx=item.x+dx, cz=item.z+dz;
    if(sf.shape==="disc")
      return _disc(sf.name,sf.h,itemDepth(item),cx,cz,sf.r);
    const [w,d]=rotSize(sf.w||item.w,sf.d||item.d,item.rot);
    return _rect(sf.name,sf.h,itemDepth(item),cx-w/2,cx+w/2,cz-d/2,cz+d/2);
  });
}
function itemSolids(item){
  const out=itemSurfaces(item).filter(sf=>sf.name!=="盆栽盆緣");
  (item.extraSolids||[]).forEach(sf=>{
    const [dx,dz]=rotOffset(sf.dx||0,sf.dz||0,item.rot);
    const cx=item.x+dx, cz=item.z+dz;
    if(sf.shape==="disc") out.push(_disc(sf.name,sf.h,0,cx,cz,sf.r));
    else{ const [w,d]=rotSize(sf.w||item.w,sf.d||item.d,item.rot);
      out.push(_rect(sf.name,sf.h,0,cx-w/2,cx+w/2,cz-d/2,cz+d/2)); }
  });
  return out;
}
/* ---- F01–F65 新圖檔目錄（名稱／單位盒 x×y×z／屬性）----
   尺寸以人物 1×1×2 為基準，正式場景放大 F_UNIT 倍。
   kind 只作分類標籤；繪製一律走 drawF2Item 新圖檔。 */
const F_UNIT=1.45;
const F_CATALOG={
 F01:["三人沙發",2.5,1,1,"hall"],F02:["扶手椅／閱讀椅",1,1,1,"hall"],
 F03:["茶几",1.5,1,.5,"hall"],F04:["共用長桌",3,1.5,1,"hall"],
 F05:["電視櫃（含電視）",2,1,1.5,"hall"],F06:["書櫃",1.5,1,2.5,"hall"],
 F07:["單人床",1,2.5,1,"room"],F08:["床頭櫃",.5,.5,.5,"room"],
 F09:["梳妝櫃（含鏡）",1.5,1,2,"room"],F10:["書桌",1.5,1,1,"room"],
 F11:["書桌椅",.5,.5,1,"room"],F12:["邊几",.5,.5,.5,"hall"],
 F13:["凳子",.5,.5,.5,"hall"],F14:["坐墩",.5,.5,.5,"hall"],
 F15:["盆栽",.5,.5,1,"hall"],F16:["落地燈",.5,.5,2,"hall"],
 F17:["地毯（抽象色塊）",2.5,2,0,"rug"],F18:["雙人沙發",2,1,1,"hall"],
 F19:["貴妃椅",2,1,1,"hall"],F20:["搖椅",1,1,1,"hall"],
 F21:["圓餐桌",1.5,1.5,1,"hall"],F22:["餐椅",.5,.5,1,"hall"],
 F23:["高腳椅",.5,.5,1.5,"hall"],F24:["鞋櫃",1.5,.5,1,"hall"],
 F25:["玄關邊櫃",2,.5,1,"hall"],F26:["玻璃展示櫃",1,.5,2,"hall"],
 F27:["餐邊櫃",1.5,.5,1.5,"hall"],F28:["屏風",2,.5,2,"hall"],
 F29:["吊椅",1,1,2,"hall"],F30:["雙人床",1.5,2.5,1,"room"],
 F31:["衣櫃",2,1,2.5,"room"],F32:["抽屜櫃",1.5,1,1.5,"room"],
 F33:["全身鏡",.5,.5,2,"room"],F34:["梳妝凳",.5,.5,.5,"room"],
 F35:["筆電書桌",2,1,1,"room"],F36:["遊戲椅",.5,.5,1.5,"room"],
 F37:["床尾凳",1.5,.5,.5,"room"],F38:["衣帽架",.5,.5,2,"hall"],
 F39:["寵物窩",1,1,.5,"hall"],F40:["貓跳台",1,1,2,"hall"],
 F41:["圓地毯",2,2,0,"rug"],F42:["長地毯",3,1,0,"rug"],
 F43:["方地毯",2,2,0,"rug"],F44:["小地墊",1.5,1,0,"rug"],
 F45:["淺灰白蠟木地板",2,2,0,"floor"],F46:["胡桃木地板",2,2,0,"floor"],
 F47:["魚骨拼地板",2,2,0,"floor"],F48:["棋盤格地磚",2,2,0,"floor"],
 F49:["鼠尾草綠牆紙",2.5,0,2.5,"wallpaper"],F50:["霧藍牆紙",2.5,0,2.5,"wallpaper"],
 F51:["米白條紋牆紙",2.5,0,2.5,"wallpaper"],F52:["陶土色牆紙",2.5,0,2.5,"wallpaper"],
 F53:["小花圖案牆紙",2.5,0,2.5,"wallpaper"],
 F54:["畫框（山景）",1.5,0,1,"wall"],F55:["畫框（抽象）",1.5,0,1,"wall"],
 F56:["掛鐘",.5,0,.5,"wall"],F57:["壁掛層板",1.5,0,1,"wall"],
 F58:["壁燈",.5,0,1,"wall"],F59:["掛毯",1,0,2,"wall"],
 F60:["壁掛鏡",1,0,1,"wall"],
 F61:["雙色牆紙（鼠尾草綠＋象牙白）",2.5,0,2.5,"wallpaper"],
 F62:["雙色牆紙（霧藍＋象牙白）",2.5,0,2.5,"wallpaper"],
 F63:["雙色牆紙（米白條紋＋淺灰藍）",2.5,0,2.5,"wallpaper"],
 F64:["雙色牆紙（陶土色＋象牙白）",2.5,0,2.5,"wallpaper"],
 F65:["雙色牆紙（小花圖案＋鼠尾草）",2.5,0,2.5,"wallpaper"],
};
/* 窄高件在單位盒裡會被寬度撐太寬，逐件微調顯示比例 */
const F_SCALE={F08:1.3,F11:1.25,F12:1.2,F13:1.15,F14:1.15,F15:.92,
 F16:.62,F22:1.25,F23:.82,F26:.9,F33:.8,F34:1.1,F36:1.08,F38:.68};
/* 支撐面高度：座面／桌面取盒高六成半，高櫃取櫃頂；
   盆栽／落地燈／衣帽架／屏風只作實體碰撞、不站人 */
const F_TOP=new Set(["F05","F06","F09","F24","F25","F26","F27","F31","F32","F40"]);
const F_SOLID_ONLY=new Set(["F15","F16","F28","F33","F38"]);
function fSeedRand(seed){
  let a=seed>>>0;
  return ()=>{ a=(a+0x6D2B79F5)>>>0; let t=a;
    t=Math.imul(t^(t>>>15),t|1); t^=t+Math.imul(t^(t>>>7),t|61);
    return ((t^(t>>>14))>>>0)/4294967296; };
}
function fShuffle(arr,rng){
  const out=arr.slice();
  for(let i=out.length-1;i>0;i--){
    const j=Math.floor(rng()*(i+1)); [out[i],out[j]]=[out[j],out[i]];
  }
  return out;
}
function makeFItem(id,x,z,rot,flip){
  const [name,cx,cy,cz]=F_CATALOG[id];
  const w=cx*F_UNIT, d=cy*F_UNIT, h=Math.max(cz*F_UNIT,.3);
  const item={id:id.toLowerCase(),kind:"furniture",f2:id,name,
    x,z,w,d,h,rot,f2flip:!!flip,f2rot:rot,
    f2scale:F_SCALE[id]||1,phase:(parseInt(id.slice(1),10)%7)*.9};
  if(F_SOLID_ONLY.has(id)){
    item.surfaces=[];
    item.extraSolids=[{name,h,shape:"disc",
      r:Math.max(.24,Math.min(w,d)*.42)}];
  }else{
    const top=F_TOP.has(id)?h:Math.max(.34,Math.min(1.55,h*.65));
    item.surfaces=[{name,h:top}];
  }
  return item;
}
/* 種子隨機放置：大件先放、隨機位置與方向、彼此留走道、
   不壓出生點；高櫃與靠牆件偏貼牆，放不下逐步縮小間距。 */
function randomFItems(ids,half,seed,avoid){
  const rng=fSeedRand(seed);
  const order=fShuffle(ids,rng).sort((a,b)=>{
    const area=id=>F_CATALOG[id][1]*F_CATALOG[id][2];
    return area(b)*(0.72+rng()*0.56)-area(a)*(0.72+rng()*0.56);
  });
  const placed=avoid?(Array.isArray(avoid)?avoid.slice():[avoid]):[], items=[];
  const hits=(r,gap)=>placed.some(o=>
    !(r.x1+gap<=o.x0||r.x0-gap>=o.x1||r.z1+gap<=o.z0||r.z0-gap>=o.z1));
  for(const id of order){
    const [,cx,cy,cz]=F_CATALOG[id];
    const w=cx*F_UNIT, d=cy*F_UNIT, wallish=cz>=1.5
      ||["F24","F25","F27"].includes(id);
    let done=false;
    for(const gap of [.62,.42,.24]){
      for(let t=0;t<600&&!done;t++){
        const rot=Math.floor(rng()*4);
        const [fw,fd]=rotSize(w,d,rot);
        let x=(rng()*2-1)*(half-fw/2-.18);
        let z=(rng()*2-1)*(half-fd/2-.18);
        if(wallish&&t<420){ /* 偏靠一面牆（左牆 x=-half／右牆 z=-half） */
          if(rng()<.5) x=-half+fw/2+.18+rng()*1.1;
          else z=-half+fd/2+.18+rng()*1.1;
        }
        const r={x0:x-fw/2,x1:x+fw/2,z0:z-fd/2,z1:z+fd/2};
        if(hits(r,gap)) continue;
        placed.push(r);
        items.push(makeFItem(id,+x.toFixed(2),+z.toFixed(2),rot,rng()<.5));
        done=true;
      }
      if(done) break;
    }
  }
  return items;
}
/* 地毯隨機位置（貼地、不擋路，可壓在家具下） */
function randomFRugs(ids,half,seed){
  const rng=fSeedRand(seed);
  return ids.map(id=>{
    const [,cx,cy]=F_CATALOG[id];
    const w=cx*F_UNIT*1.55, d=cy*F_UNIT*1.55;
    return {f2:id,
      x:+((rng()*2-1)*(half-w/2-.3)).toFixed(2),
      z:+((rng()*2-1)*(half-d/2-.3)).toFixed(2),w,d};
  });
}
/* 壁掛隨機分配左右牆與沿牆位置（不重疊、留間距） */
function randomFWallItems(ids,half,seed){
  const rng=fSeedRand(seed), out=[];
  const slots={L:[],R:[]};
  fShuffle(ids,rng).forEach((id,i)=>{
    const side=i%2?"R":"L";
    const [,cx,,cz]=F_CATALOG[id];
    const w=Math.max(cx*F_UNIT,.85), h=Math.max(cz*F_UNIT,.85);
    let pos=-half+.7+rng()*1.6;
    for(const o of slots[side]) pos=Math.max(pos,o.pos+o.w+.8+rng()*2.1);
    if(pos+w>half-.5) return;
    const v0=Math.max(.75,Math.min(1.72+rng()*.75,3.95-h));
    const it={side,pos:+pos.toFixed(2),w,h,v0:+v0.toFixed(2),f2:id};
    slots[side].push(it); out.push(it);
  });
  return out;
}
const HALL_F_IDS=Object.keys(F_CATALOG)
  .filter(id=>F_CATALOG[id][4]==="hall");
const ROOM_F_IDS=Object.keys(F_CATALOG)
  .filter(id=>F_CATALOG[id][4]==="room")
  .concat(["F02","F06","F12","F15","F16"]);
/* 避開自己與 NPC 的出生／站位 */
const HALL_ITEMS=randomFItems(HALL_F_IDS,HALL_ROOM.x,20261219,
  [[-1.8,5.6],[-3.9,.9],[1.9,-1.5],[2.2,3.9],[-5.4,-5.3]]
    .map(([x,z])=>({x0:x-.85,x1:x+.85,z0:z-.85,z1:z+.85})));
const HALL_RUGS=randomFRugs(["F17","F41","F43","F44"],HALL_ROOM.x,20261221);
const HALL_WALL_ITEMS=randomFWallItems(
  ["F54","F55","F56","F57","F58","F59","F60"],HALL_ROOM.x,20261222);
const ROOM_RUGS=randomFRugs(["F17","F41","F42"],PERSONAL_ROOM.x,20261223);
const ROOM_WALL_ITEMS=randomFWallItems(
  ["F54","F55","F56","F57","F58","F60"],PERSONAL_ROOM.x,20261224);
/* 地板 F45–F48、雙色牆紙 F61–F65 種子隨機挑選（兩處不同） */
const F_DUAL={
 F61:{tex:"F49",base:"#b7c4a8",lower:"#f3efe4",line:"#cfc6b2"},
 F62:{tex:"F50",base:"#b9cdd6",lower:"#f3efe4",line:"#cfc6b2"},
 F63:{tex:"F51",base:"#efe8d8",lower:"#d7e0e4",line:"#a9bcc2"},
 F64:{tex:"F52",base:"#d9a184",lower:"#f3efe4",line:"#c9a184"},
 F65:{tex:"F53",base:"#f3e9d8",lower:"#cfd8c2",line:"#a3b18c"},
};
const _fPickRng=fSeedRand(20261225);
const _floorPicks=fShuffle(["F45","F46","F47","F48"],_fPickRng);
const HALL_FLOOR_TEX=_floorPicks[0], ROOM_FLOOR_TEX=_floorPicks[1];
const _wallPicks=fShuffle(Object.keys(F_DUAL),_fPickRng);
const WALL_SCHEMES={
  hall:{left:F_DUAL[_wallPicks[0]],right:F_DUAL[_wallPicks[1]]},
  room:{left:F_DUAL[_wallPicks[2]],right:F_DUAL[_wallPicks[3]]},
};
function randomRoomFItems(){
  return randomFItems(ROOM_F_IDS,PERSONAL_ROOM.x,20261220,
    {x0:-1.15,x1:1.45,z0:1.65,z1:4.35});
}
const SURFACES=HALL_ITEMS.flatMap(itemSurfaces);
function insideSurface(sf,x,z){
  if(sf.cx!==undefined){
    const dx=(x-sf.cx)/sf.rx, dz=(z-sf.cz)/sf.rz;
    return dx*dx+dz*dz<=1;
  }
  return x>=sf.x0&&x<=sf.x1&&z>=sf.z0&&z<=sf.z1;
}
function supportAt(x,z){
  let best=FLOOR_SURFACE;
  for(const sf of SURFACES) if(sf.h>best.h&&insideSurface(sf,x,z)) best=sf;
  return best;
}
/* ---- solid colliders: nothing can be walked through or stepped onto ----
   Same footprints as the support surfaces (plus plant foliage and the
   floor lamp). From the floor every solid is an obstacle with a CHAR_R
   clearance ring — even a low pouf is walked around, never stepped on.
   collidesAt() below is only the taller-than-feet physical check used for
   a character the user placed on a surface (and for drop placement);
   floor movement uses floorBlockedAt()/canMoveTo() instead. */
const STEP_UP=.45, CHAR_R=.32;
const SOLIDS=HALL_ITEMS.flatMap(itemSolids);
function solidDist(sf,x,z){
  if(sf.cx!==undefined) return Math.max(0,Math.hypot(x-sf.cx,z-sf.cz)-sf.rx);
  const dx=Math.max(sf.x0-x,0,x-sf.x1), dz=Math.max(sf.z0-z,0,z-sf.z1);
  return Math.hypot(dx,dz);
}
function collidesAt(x,z,y,pad){
  if(Math.abs(x)>worldLimit()||Math.abs(z)>worldLimit()) return true;
  for(const sf of SOLIDS){
    if(sf.h<=y+STEP_UP) continue;
    if(sf.name==="盆栽"&&y>=.5&&Math.hypot(x-sf.cx,z-sf.cz)<.34) continue; /* standing on its pot */
    if(solidDist(sf,x,z)<CHAR_R+(pad||0)) return true;
  }
  return false;
}
/* side collision while airborne: a taller top beside you is a wall */
function collidesSide(x,z,y){
  if(Math.abs(x)>worldLimit()||Math.abs(z)>worldLimit()) return true;
  for(const sf of SOLIDS)
    if(sf.h>y+.08&&solidDist(sf,x,z)<.26) return true;
  return false;
}
/* Is this point blocked for someone standing on the floor? Inside any
   furniture footprint, or within the clearance ring around one. `ignore`
   exempts one surface — the piece a placed character is stepping off, so
   its own ring does not trap them at the edge. */
function floorBlockedAt(x,z,ignore){
  if(Math.abs(x)>worldLimit()||Math.abs(z)>worldLimit()) return true;
  if(supportAt(x,z).h>0) return true;
  for(const sf of SOLIDS){
    if(sf===ignore) continue;
    if(solidDist(sf,x,z)<CHAR_R) return true;
  }
  return false;
}
/* A clean floor spot: on the floor itself, clear of every object. All
   walking destinations, NPC wander targets and jump landings use this. */
function isFloorSpot(x,z){
  return supportAt(x,z).h===0&&!floorBlockedAt(x,z);
}
/* True only while a character is standing on the exact surface the user
   grabbed and placed them on. This is the sole permission to be up there;
   it clears the moment they land back on the floor. */
function onPlacedSurface(c){
  return !!(c.placedOn&&c.pos.y>.05&&Math.abs(c.pos.y-c.placedOn.h)<.25
    &&supportAt(c.pos.x,c.pos.z)===c.placedOn);
}
function canStandAt(c,x,z){
  const sup=supportAt(x,z);
  if(sup.h===0) return !floorBlockedAt(x,z);
  return onPlacedSurface(c)&&sup===c.placedOn&&!collidesAt(x,z,c.pos.y);
}
/* Floor-first movement gate for walking, arrow keys, joystick, path
   following and character separation:
   - on the floor: only floor points, never into a footprint or its ring
     (a character who landed inside a ring may move out, never deeper);
   - placed on a surface: small moves on that same surface, or off its
     edge to the floor — never onto a neighbouring surface. */
function canMoveTo(c,x,z){
  if(Math.abs(x)>worldLimit()||Math.abs(z)>worldLimit()) return false;
  const sup=supportAt(x,z);
  if(onPlacedSurface(c)){
    if(sup===c.placedOn){
      if(!collidesAt(x,z,c.pos.y)) return true;
      /* inside a taller part's ring (sofa back beside the seat…):
         may slide along / away, never closer */
      return SOLIDS.every(sf=>sf.h<=c.pos.y+STEP_UP
        ||solidDist(sf,x,z)>=CHAR_R
        ||solidDist(sf,x,z)>=solidDist(sf,c.pos.x,c.pos.z)-.0005);
    }
    if(sup.h===0){
      /* stepping off the edge: own ring is fine, other objects are not
         approached and never entered */
      if(SOLIDS.some(sf=>sf!==c.placedOn&&solidDist(sf,x,z)===0)) return false;
      return SOLIDS.every(sf=>sf===c.placedOn
        ||solidDist(sf,x,z)>=CHAR_R
        ||solidDist(sf,x,z)>=solidDist(sf,c.pos.x,c.pos.z)-.0005);
    }
    return false; /* another surface: not without being grabbed there */
  }
  if(sup.h>0) return false;
  if(!floorBlockedAt(x,z)) return true;
  if(!floorBlockedAt(c.pos.x,c.pos.z)) return false; /* don't enter a ring */
  if(SOLIDS.some(sf=>solidDist(sf,x,z)===0)) return false;
  return SOLIDS.every(sf=>solidDist(sf,x,z)>=CHAR_R
    ||solidDist(sf,x,z)>=solidDist(sf,c.pos.x,c.pos.z)-.0005);
}
/* ---- A* over the floor: furniture is obstacle, never a shortcut ----
   The goal is first normalised to the nearest clean floor spot, so asking
   to walk to a point on / inside furniture walks to the floor beside it.
   Passable cells are clean floor cells. Clearance-ring cells (floor, but
   within CHAR_R of a piece) are passable only at a heavy cost, so routes
   detour around furniture and only use the ring to step off a surface the
   user placed the character on, or to escape a ring they landed in.
   Cells on that one placed surface are passable until the route reaches
   the floor; from the floor there is no way back up. */
/* One grid sized for the hall; the personal room simply leaves the
   outer cells blocked (cellKind checks the current scene's limit).
   The -8.7 origin keeps cell centres on the same lattice the
   13.2 room used, so personal-room pathfinding is unchanged. */
const GRID={min:-8.7,cell:.3,n:58};
const cellIdx=v=>clamp(Math.floor((v-GRID.min)/GRID.cell),0,GRID.n-1);
const cellCenter=i=>GRID.min+(i+.5)*GRID.cell;
/* Nearest clean floor spot to (x,z): the point itself when it already is
   one, otherwise the closest clean floor cell centre (beside the object). */
function nearestFloorSpot(x,z){
  const lim=worldLimit();
  x=clamp(x,-lim,lim); z=clamp(z,-lim,lim);
  if(isFloorSpot(x,z)) return {x,z};
  let best=null, bestD=Infinity;
  for(let ix=0;ix<GRID.n;ix++) for(let iz=0;iz<GRID.n;iz++){
    const cx=cellCenter(ix), cz=cellCenter(iz);
    if(!isFloorSpot(cx,cz)) continue;
    const d=Math.hypot(cx-x,cz-z);
    if(d<bestD){ bestD=d; best={x:cx,z:cz}; }
  }
  return best||{x:0,z:1.6};
}
/* Straight-line check for path smoothing: every sample must be clean
   floor, or on the character's own placed surface. Cutting through a
   clearance ring or across another top is rejected, keeping the detour. */
function segmentWalkable(c,x0,z0,x1,z1){
  const placed=onPlacedSurface(c)?c.placedOn:null;
  const d=Math.hypot(x1-x0,z1-z0), n=Math.max(1,Math.ceil(d/.1));
  for(let i=1;i<=n;i++){
    const x=x0+(x1-x0)*i/n, z=z0+(z1-z0)*i/n, sup=supportAt(x,z);
    if(placed&&sup===placed) continue;
    if(!isFloorSpot(x,z)) return false;
  }
  return true;
}
function findPath(c,tx,tz){
  const goal=nearestFloorSpot(tx,tz);
  const sx=cellIdx(c.pos.x), sz=cellIdx(c.pos.z);
  const gx=cellIdx(goal.x), gz=cellIdx(goal.z);
  const placed=onPlacedSurface(c)?c.placedOn:null;
  /* cell kinds: placed | floor | ring | blocked */
  const cellKind=(ix,iz)=>{
    const x=cellCenter(ix), z=cellCenter(iz), sup=supportAt(x,z);
    if(Math.abs(x)>worldLimit()||Math.abs(z)>worldLimit()) return "blocked";
    if(placed&&sup===placed) return "placed";
    if(sup.h>0) return "blocked";
    if(SOLIDS.some(sf=>solidDist(sf,x,z)===0)) return "blocked"; /* lamp / foliage footprint */
    return floorBlockedAt(x,z)?"ring":"floor";
  };
  const startKind=placed?"placed":cellKind(sx,sz);
  const canEnter=(fromKind,toKind)=>{
    if(toKind==="blocked") return false;
    if(toKind==="placed") return fromKind==="placed"; /* no climbing back up */
    return true;
  };
  const key=(ix,iz)=>iz*GRID.n+ix;
  const gScore=new Map(), came=new Map(), closed=new Set();
  const heap=[]; /* [f, ix, iz] min-heap */
  const push=(f,ix,iz)=>{ heap.push([f,ix,iz]); let i=heap.length-1;
    while(i>0){ const par=(i-1)>>1; if(heap[par][0]<=heap[i][0]) break;
      [heap[par],heap[i]]=[heap[i],heap[par]]; i=par; } };
  const pop=()=>{ const top=heap[0], last=heap.pop();
    if(heap.length){ heap[0]=last; let i=0;
      for(;;){ const l=2*i+1, r=l+1; let m=i;
        if(l<heap.length&&heap[l][0]<heap[m][0]) m=l;
        if(r<heap.length&&heap[r][0]<heap[m][0]) m=r;
        if(m===i) break; [heap[m],heap[i]]=[heap[i],heap[m]]; i=m; } }
    return top; };
  const heur=(ix,iz)=>Math.hypot(ix-gx,iz-gz)*GRID.cell;
  gScore.set(key(sx,sz),0); push(heur(sx,sz),sx,sz);
  let bestKey=key(sx,sz), bestDist=heur(sx,sz), reached=false;
  while(heap.length){
    const [,ix,iz]=pop(), k=key(ix,iz);
    if(closed.has(k)) continue;
    closed.add(k);
    const hd=heur(ix,iz);
    if(hd<bestDist){ bestDist=hd; bestKey=k; }
    if(ix===gx&&iz===gz){ reached=true; bestKey=k; break; }
    const fromKind=(ix===sx&&iz===sz)?startKind:cellKind(ix,iz);
    for(let dx=-1;dx<=1;dx++) for(let dz=-1;dz<=1;dz++){
      if(!dx&&!dz) continue;
      const nx=ix+dx, nz=iz+dz;
      if(nx<0||nz<0||nx>=GRID.n||nz>=GRID.n) continue;
      const toKind=cellKind(nx,nz);
      if(!canEnter(fromKind,toKind)) continue;
      if(dx&&dz&&(!canEnter(fromKind,cellKind(ix+dx,iz))
                 ||!canEnter(fromKind,cellKind(ix,iz+dz)))) continue;
      let cost=Math.hypot(dx,dz)*GRID.cell;
      if(toKind==="ring") cost+=2.4; /* hug furniture only when forced */
      if(toKind==="placed"&&collidesAt(cellCenter(nx),cellCenter(nz),placed.h))
        cost+=2.4; /* keep off a taller part's ring on the same piece */
      const nk=key(nx,nz), ng=gScore.get(k)+cost;
      if(ng<(gScore.get(nk)===undefined?Infinity:gScore.get(nk))){
        gScore.set(nk,ng); came.set(nk,k);
        push(ng+heur(nx,nz),nx,nz);
      }
    }
  }
  /* rebuild to the goal, or to the closest reachable cell if the goal
     floor spot itself cannot be reached (stop before the obstacle) */
  const cells=[]; let k=bestKey;
  while(k!==undefined){ cells.push(k); if(k===key(sx,sz)) break; k=came.get(k); }
  cells.reverse();
  let pts=cells.slice(1).map(kk=>({x:cellCenter(kk%GRID.n),z:cellCenter(Math.floor(kk/GRID.n))}));
  if(reached&&isFloorSpot(goal.x,goal.z)){
    const last=pts[pts.length-1];
    if(!last||Math.hypot(last.x-goal.x,last.z-goal.z)>.05) pts.push({x:goal.x,z:goal.z});
  }
  /* greedy line-of-sight smoothing, floor-clean segments only */
  const smooth=[]; let ax=c.pos.x, az=c.pos.z, i=0;
  while(i<pts.length){
    let j=pts.length-1;
    while(j>i&&!segmentWalkable(c,ax,az,pts[j].x,pts[j].z)) j--;
    smooth.push(pts[j]);
    ax=pts[j].x; az=pts[j].z; i=j+1;
  }
  return smooth;
}
function clampToSurface(sf,x,z,inset){
  inset=inset||0;
  if(sf.cx!==undefined){
    const dx=x-sf.cx, dz=z-sf.cz, d=Math.hypot(dx,dz), max=Math.max(0.02,sf.rx-inset);
    if(d<=max) return {x,z};
    return {x:sf.cx+dx/d*max, z:sf.cz+dz/d*max};
  }
  return {x:clamp(x,sf.x0+inset,sf.x1-inset), z:clamp(z,sf.z0+inset,sf.z1-inset)};
}
/* Spawn / reset positions are always clean floor spots, never on furniture. */
chars.forEach(c=>{
  if(!isFloorSpot(c.pos.x,c.pos.z)){
    const p=nearestFloorSpot(c.home[0],c.home[1]);
    c.pos.x=p.x; c.pos.z=p.z;
  }
  c.pos.y=0; c.placedOn=null;
});
/* Ambient-animation clock: frozen for prefers-reduced-motion, paused while
   the Excel boss key covers the scene. */
let ambientT=2.4;
const motionQuery=matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion=motionQuery.matches;
if(motionQuery.addEventListener) motionQuery.addEventListener("change",e=>{ reducedMotion=e.matches; });
const excelOpen=()=>$("#excel").classList.contains("show");
/* floating dust motes (fewer on small screens) */
const DUST=Array.from({length:44},(_,i)=>({
  x:-8+((i*37)%161)/10, z:-8+((i*53)%161)/10,
  y:.5+((i*29)%27)/10, r:.8+(i%4)*.45, ph:i*1.37, sp:.12+(i%5)*.035
}));
const markerObj={x:0,z:0,y:0,alpha:0};
let _seed=7;
function srand(){ _seed=(_seed*16807)%2147483647; return _seed/2147483647; }
function shade(hex,f){
  const n=parseInt(hex.slice(1),16);
  const r=clamp(Math.round((n>>16&255)*f),0,255), g=clamp(Math.round((n>>8&255)*f),0,255),
        b=clamp(Math.round((n&255)*f),0,255);
  return "rgb("+r+","+g+","+b+")";
}
function P(x,y,z){ return [ox+(x-z)*tiltAxisX()*S,
  oy+(x+z)*0.5*S*viewTilt-(y||0)*S*tiltHeightScale()]; }
function poly(pts,fill){ ctx.beginPath(); pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); }
function ell(cx,cy,rx,ry,rot,fill){ ctx.beginPath(); ctx.ellipse(cx,cy,Math.abs(rx),Math.abs(ry),rot||0,0,Math.PI*2);
  ctx.fillStyle=fill; ctx.fill(); }
function circ(cx,cy,r,fill){ ell(cx,cy,r,r,0,fill); }
function rrect(x,y,w,h,r,fill){ ctx.beginPath(); ctx.roundRect(x,y,w,h,r); ctx.fillStyle=fill; ctx.fill(); }
function seg(x1,y1,x2,y2,w,color){ ctx.beginPath(); ctx.moveTo(x1,y1); ctx.lineTo(x2,y2);
  ctx.strokeStyle=color; ctx.lineWidth=w; ctx.lineCap="round"; ctx.stroke(); }
/* iso box: centre (x,z), width along x, depth along z, height h, base y0.
   Every box shares the same P() iso basis, and gets the same soft edge
   definition (top outline + front corner, low-alpha warm brown) so
   adjoining faces of one piece read as one solid instead of pasted
   planes, without a hard cartoon outline. */
function wallL(x,z0,y0,fn){
  const o=P(x,y0,z0);
  ctx.save(); ctx.transform(-tiltAxisX()*S,0.5*S*viewTilt,0,-S*tiltHeightScale(),o[0],o[1]); fn(); ctx.restore();
}
function wallR(z,x0,y0,fn){
  const o=P(x0,y0,z);
  ctx.save(); ctx.transform(tiltAxisX()*S,0.5*S*viewTilt,0,-S*tiltHeightScale(),o[0],o[1]); fn(); ctx.restore();
}
function wrect(u,v,w,h,fill,r){ ctx.beginPath();
  if(r) ctx.roundRect(u,v,w,h,r); else ctx.rect(u,v,w,h);
  ctx.fillStyle=fill; ctx.fill(); }
function wcirc(u,v,r,fill){ ctx.beginPath(); ctx.arc(u,v,r,0,Math.PI*2); ctx.fillStyle=fill; ctx.fill(); }
/* soft rising steam wisps above a cup / teapot (screen coords) */
function drawSteam(x,y,sc,phase){
  for(let i=0;i<3;i++){
    const p=((ambientT*.22+i/3+phase)%1+1)%1;
    const yy=y-p*.62*S*sc, xx=x+Math.sin(ambientT*1.6+phase*7+i*2.1+p*4)*.07*S*sc;
    ctx.globalAlpha=Math.sin(p*Math.PI)*.5;
    seg(xx,yy,xx+Math.sin(p*5+phase)*.05*S*sc,yy-.16*S*sc,
        Math.max(1.4,.035*S*sc),"rgba(255,250,238,.9)");
  }
  ctx.globalAlpha=1;
}

function drawBackground(){
  /* 新風格中性底色（鼠尾草灰）：中央微亮、邊緣沉一點，
     讓房間像擺在桌面上的等角小模型 */
  const g=ctx.createRadialGradient(viewW/2,viewH*.3,60,viewW/2,viewH*.55,Math.max(viewW,viewH)*.85);
  g.addColorStop(0,"#f4f6f0"); g.addColorStop(.55,"#e9ede6"); g.addColorStop(1,"#d8dfd2");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  /* 平台下方的柔和投影，讓厚平台落地 */
  const [px,py]=P(0,-ROOM.thick,0);
  const sg=ctx.createRadialGradient(px,py+ROOM.x*.42*S,10,px,py+ROOM.x*.42*S,ROOM.x*1.5*S);
  sg.addColorStop(0,"rgba(70,85,95,.20)"); sg.addColorStop(1,"rgba(70,85,95,0)");
  ctx.fillStyle=sg;
  ctx.beginPath(); ctx.ellipse(px,py+ROOM.x*.42*S,ROOM.x*1.5*S,ROOM.x*.5*S,0,0,Math.PI*2);
  ctx.fill();
  /* 窗邊自然光暈（右牆方向）＋室內暖燈暈 */
  [[viewW*.8,viewH*.22,"rgba(170,215,245,.18)"],[viewW*.18,viewH*.3,"rgba(255,240,205,.16)"]]
  .forEach(([gx,gy,col])=>{
    const lg=ctx.createRadialGradient(gx,gy,4,gx,gy,Math.min(viewW,viewH)*.42);
    lg.addColorStop(0,col); lg.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=lg; ctx.fillRect(0,0,viewW,viewH);
  });
}
/* ---------- 牆體（厚度＋可更換牆面） ----------
   牆不是薄片：左牆佔 x[-X-WALL_THICK,-X]、右牆佔
   z[-Z-WALL_THICK,-Z]（轉角方塊歸左牆），牆頂有厚度
   頂面、兩端有切面，平台底座同步往外擴一圈托住牆
   （drawPlatformAndFloor／drawRoomFloor）。大廳與個人
   房共用 drawWallShell，各自只疊光影、線板與裝飾。
   之後商城換牆面／壁紙：往 WALL_STYLES 加一筆樣式
   （內牆漸層、牆頂、切面、踢腳板顏色；pattern 可選，
   在牆面座標 (u 沿牆 0..牆長, v 高度 0..牆高) 裡畫
   壁紙圖案，side="left"|"right"，已 clip 好），再呼叫
   setWallStyle(id) 即可，厚度結構不動。 */
const WALL_THICK=.34;
/* 雙色牆紙 F61–F65：挑選結果見上方 WALL_SCHEMES（種子隨機） */
function drawDualWallpaper(side,len,H){
  const room=typeof inPersonalRoom==="function"&&inPersonalRoom();
  const sch=(room?WALL_SCHEMES.room:WALL_SCHEMES.hall)[side];
  const split=1.5; /* 腰線高（牆高 4.15 的約 36%，同圖鑑） */
  /* 上段牆紙：tex 整片重複鋪滿（圖未載入先用底色） */
  ctx.fillStyle=sch.base; ctx.fillRect(0,split,len,H-split);
  const img=F2_TEX[sch.tex];
  if(img&&img.complete&&img.naturalWidth){
    const tw=3.4;
    for(let u=0;u<len;u+=tw)
      /* 裁掉 tex 邊緣漸層，接縫才不一條一條 */
      ctx.drawImage(img,48,48,416,416,u,H,
                    Math.min(tw,len-u),-(H-split));
    ctx.fillStyle="rgba(251,250,246,.14)";
    ctx.fillRect(0,split,len,H-split);
  }
  /* 下段護牆板：板面＋直板線＋上下橫線 */
  ctx.fillStyle=sch.lower; ctx.fillRect(0,0,len,split);
  ctx.strokeStyle=sch.line; ctx.lineWidth=.045; ctx.lineCap="round";
  for(let u=.6;u<len;u+=1.2){
    ctx.beginPath(); ctx.moveTo(u,.26); ctx.lineTo(u,split-.24); ctx.stroke();
  }
  [[.26],[split-.24]].forEach(([v])=>{
    ctx.beginPath(); ctx.moveTo(0,v); ctx.lineTo(len,v); ctx.stroke();
  });
  /* 腰線：白線＋下方柔影 */
  ctx.fillStyle="rgba(90,80,65,.30)"; ctx.fillRect(0,split-.1,len,.045);
  ctx.fillStyle="#fbfaf6"; ctx.fillRect(0,split-.055,len,.11);
}
const WALL_STYLES={
  cream:{name:"雙色牆紙",
    leftTop:"#eef0e6",leftBottom:"#e2e6d8",
    rightTop:"#e9ece0",rightBottom:"#dde2d2",
    capLeft:"#fbfaf6",capRight:"#f1f2ea",
    endLeft:"#d5dbc9",endRight:"#c9d1ba",
    skirtLeft:"#e8e2d2",skirtRight:"#ddd4c0",
    edge:"rgba(74,64,52,.45)",pattern:drawDualWallpaper},
};
let wallStyleId="cream";
function currentWallStyle(){
  return WALL_STYLES[wallStyleId]||WALL_STYLES.cream;
}
function setWallStyle(id){
  if(!WALL_STYLES[id]) return false;
  wallStyleId=id; return true;
}
/* overlay：在內牆面畫完、踢腳板之前疊場景專屬光影 */
function drawWallShell(overlay){
  const {x:X,z:Z,wall:H}=ROOM, W=WALL_THICK, st=currentWallStyle();
  /* 牆頂厚度面（受光最亮）＋牆端切面（稍深，讀得出厚度） */
  poly([P(-X,H,-Z),P(X,H,-Z),P(X,H,-Z-W),P(-X,H,-Z-W)],st.capRight);
  poly([P(-X,H,-Z-W),P(-X,H,Z),P(-X-W,H,Z),P(-X-W,H,-Z-W)],st.capLeft);
  const eg=ctx.createLinearGradient(0,P(0,H,0)[1],0,P(0,0,0)[1]);
  eg.addColorStop(0,st.endLeft); eg.addColorStop(1,st.endRight);
  poly([P(-X,0,Z),P(-X-W,0,Z),P(-X-W,H,Z),P(-X,H,Z)],eg);
  poly([P(X,0,-Z),P(X,0,-Z-W),P(X,H,-Z-W),P(X,H,-Z)],eg);
  /* 內牆面：左牆受窗光較亮、右牆稍深，由上而下暖漸層 */
  const lg=ctx.createLinearGradient(0,P(0,H,0)[1],0,P(0,0,0)[1]);
  lg.addColorStop(0,st.leftTop); lg.addColorStop(1,st.leftBottom);
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,H,Z),P(-X,H,-Z)],lg);
  const rg=ctx.createLinearGradient(0,P(0,H,0)[1],0,P(0,0,0)[1]);
  rg.addColorStop(0,st.rightTop); rg.addColorStop(1,st.rightBottom);
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,H,-Z),P(-X,H,-Z)],rg);
  /* 壁紙圖案接口（商城牆面用）：牆面座標、已 clip */
  if(st.pattern){
    wallL(-X,-Z,0,()=>{ ctx.save();
      ctx.beginPath(); ctx.rect(0,0,2*Z,H); ctx.clip();
      st.pattern("left",2*Z,H); ctx.restore(); });
    wallR(-Z,-X,0,()=>{ ctx.save();
      ctx.beginPath(); ctx.rect(0,0,2*X,H); ctx.clip();
      st.pattern("right",2*X,H); ctx.restore(); });
  }
  if(overlay) overlay();
  /* 木踢腳板＋牆頂／切面深棕描邊（細線收邊） */
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,.24,Z),P(-X,.24,-Z)],st.skirtLeft);
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,.24,-Z),P(-X,.24,-Z)],st.skirtRight);
  seg(...P(-X,.24,Z),...P(-X,.24,-Z),Math.max(1.2,S*.03),"rgba(120,105,85,.4)");
  seg(...P(-X,.24,-Z),...P(X,.24,-Z),Math.max(1.2,S*.03),"rgba(120,105,85,.4)");
  seg(...P(-X,H,Z),...P(-X,H,-Z),Math.max(1.4,S*.035),st.edge);
  seg(...P(-X,H,-Z),...P(X,H,-Z),Math.max(1.4,S*.035),st.edge);
  seg(...P(-X-W,H,Z),...P(-X-W,H,-Z-W),Math.max(1.4,S*.035),st.edge);
  seg(...P(-X-W,H,-Z-W),...P(X,H,-Z-W),Math.max(1.4,S*.035),st.edge);
  seg(...P(-X,H,Z),...P(-X-W,H,Z),Math.max(1.4,S*.035),st.edge);
  seg(...P(X,H,-Z),...P(X,H,-Z-W),Math.max(1.4,S*.035),st.edge);
  seg(...P(-X-W,H,Z),...P(-X-W,0,Z),Math.max(1.2,S*.03),"rgba(82,52,30,.4)");
  seg(...P(X,H,-Z-W),...P(X,0,-Z-W),Math.max(1.2,S*.03),"rgba(82,52,30,.4)");
  seg(...P(-X,H,-Z),...P(-X,0,-Z),Math.max(1.2,S*.03),"rgba(82,52,30,.35)");
}
function drawWalls(){
  const {x:X,z:Z,wall:H}=ROOM;
  drawWallShell(()=>{
  /* 牆角柔和陰影＋窗光在左牆的斜灑 */
  const [cx0,cy0]=P(-X,H,-Z),[cx1,cy1]=P(-X,0,-Z);
  const cg=ctx.createLinearGradient(cx0,cy0,cx0+S*2.6,cy0);
  cg.addColorStop(0,"rgba(70,85,95,.15)"); cg.addColorStop(1,"rgba(70,85,95,0)");
  ctx.fillStyle=cg;
  ctx.beginPath(); ctx.moveTo(cx0,cy0); ctx.lineTo(cx1,cy1);
  ctx.lineTo(cx1+S*2.6,cy1-S*1.3); ctx.lineTo(cx0+S*2.6,cy0-S*1.3);
  ctx.closePath(); ctx.fill();
  /* 室內暖燈光暈 */
  const [lx,ly]=P(0,3.3,-2.2);
  const g=ctx.createRadialGradient(lx,ly,10,lx,ly,S*7);
  g.addColorStop(0,"rgba(255,240,205,.18)"); g.addColorStop(1,"rgba(255,240,205,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  });
  /* 護牆板板線已由雙色牆紙畫出，這裡只疊牆面裝飾 */
  drawWallDecor();
}
/* 壁掛只用 F54–F60 新圖檔，位置由種子隨機分配（見
   HALL_WALL_ITEMS／ROOM_WALL_ITEMS）。舊時鐘、公告欄、拱窗、
   吊燈、吊掛植物等程式繪製裝飾已全數刪除。 */
function drawWallDecor(){
  HALL_WALL_ITEMS.forEach(it=>
    drawWallF2(it.side,it.pos,it.v0,it.w,it.h,it.f2));
}
function drawPlatformAndFloor(){
  const {x:X,z:Z,thick:T}=ROOM;
  /* 厚平台：胡桃木側面＋象牙收邊，模型底座感 */
  const pl=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pl.addColorStop(0,"#a98a68"); pl.addColorStop(1,"#8a6f52");
  poly([P(-X-WALL_THICK,0,Z),P(X,0,Z),P(X,-T,Z),P(-X-WALL_THICK,-T,Z)],pl);
  const pr=ctx.createLinearGradient(0,P(0,0,0)[1],0,P(0,-T,0)[1]);
  pr.addColorStop(0,"#9a7c5c"); pr.addColorStop(1,"#7d6247");
  poly([P(X,0,-Z-WALL_THICK),P(X,0,Z),P(X,-T,Z),P(X,-T,-Z-WALL_THICK)],pr);
  /* 平台側面木紋橫線 */
  [.35,.68].forEach(t=>{
    seg(...P(-X-WALL_THICK,-T*t,Z),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.35)");
    seg(...P(X,-T*t,-Z-WALL_THICK),...P(X,-T*t,Z),Math.max(1,S*.022),"rgba(110,69,37,.4)");
  });
  seg(...P(-X-WALL_THICK,0,Z),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,-Z-WALL_THICK),...P(X,0,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(-X-WALL_THICK,-T,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(X,-T,-Z-WALL_THICK),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.6)");
  seg(...P(-X-WALL_THICK,0,Z),...P(-X-WALL_THICK,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,-Z-WALL_THICK),...P(X,-T,-Z-WALL_THICK),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  seg(...P(X,0,Z),...P(X,-T,Z),Math.max(1.4,S*.035),"rgba(82,52,30,.55)");
  /* 平台奶油收邊（參考圖底座白邊）＋側面木紋 */
  poly([P(-X-WALL_THICK,-.02,Z),P(X,-.02,Z),P(X,-.13,Z),P(-X-WALL_THICK,-.13,Z)],"#fbfaf6");
  poly([P(X,-.02,-Z-WALL_THICK),P(X,-.02,Z),P(X,-.13,Z),P(X,-.13,-Z-WALL_THICK)],"#eef0e4");
  _seed=888;
  for(let i=0;i<14;i++){
    const x=-X+srand()*2*X, y=-.2-srand()*(T-.28);
    seg(...P(x,y,Z),...P(x+.7+srand()*.9,y,Z),Math.max(.8,S*.016),
        "rgba(110,69,37,.35)");
    const z=-Z+srand()*2*Z;
    seg(...P(X,y,z),...P(X,y,z+.7+srand()*.9),Math.max(.8,S*.016),
        "rgba(90,55,28,.38)");
  }
  /* 地板整片 F45–F48 種子隨機挑一（tex 鋪滿，圖未載入用底色） */
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  poly(corners,"#e6dfd0");
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  drawFloorTex(HALL_FLOOR_TEX,3.4);
  /* 地板柔光：左上暖光暈、邊角轉冷影（同圖鑑） */
  const fl=ctx.createLinearGradient(P(-X,0,-Z)[0],P(-X,0,-Z)[1],
                                    P(X,0,Z)[0],P(X,0,Z)[1]);
  fl.addColorStop(0,"rgba(255,246,223,.20)");
  fl.addColorStop(.55,"rgba(255,255,255,0)");
  fl.addColorStop(1,"rgba(65,84,108,.14)");
  poly(corners,fl);
  /* 室內暖燈光池 */
  const [cx,cy]=P(.3,0,.4);
  const breathe=.15+.03*Math.sin(ambientT*.6);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*9.8);
  g.addColorStop(0,"rgba(255,240,205,"+breathe+")"); g.addColorStop(1,"rgba(255,240,205,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* 地毯 F17／F41／F43／F44 隨機位置，只用新圖檔 */
  HALL_RUGS.forEach(r=>drawRugF2(r.f2,r.x,r.z,r.w,r.d));
  // walk marker
  if(markerObj.alpha>0){
    const [mx,my]=P(markerObj.x,markerObj.y||0,markerObj.z);
    const r=(.34+Math.sin(elapsed*8)*.045)*S;
    ctx.globalAlpha=markerObj.alpha;
    ctx.beginPath(); ctx.ellipse(mx,my,r*1.225,r*.707,0,0,Math.PI*2);
    ctx.strokeStyle="#ffd166"; ctx.lineWidth=Math.max(2,S*.05); ctx.stroke();
    ctx.globalAlpha=1;
  }
}
/* 家具繪製只有 F 新圖檔（drawF2Item，見下）；舊向量家具與
   SVG 素材繪製已刪除，圖未載入時留空、不退回舊家具。 */
/* ---- 厚塗家具圖 F01–F65（正式大廳／單人房，唯一家具來源）----
   item.f2 指定編號，照單位盒投影 fit：盒寬 (w+d)×.866、
   盒高 (w+d)×.5+h，本體離盒邊留出血邊、底邊貼盒底；
   f2flip 是預設方向（f2rot）是否水平翻轉，轉 90° 翻轉
   跟著換邊（正面圖只有一面，轉 180° 沿用正面，待補背面）。
   小動態只加適合的物件：盆栽輕搖、落地燈光暈呼吸、
   電視螢幕微光、邊几／茶几熱杯蒸氣（同圖鑑規則）。 */
/* 圖檔來源：app-f2data.js 內嵌 base64（window.F2_DATA），不讀外部圖檔 */
const F2_IMGS={}, F2_TEX={};
for(let i=1;i<=60;i++){
  const id="F"+String(i).padStart(2,"0");
  const img=new Image();
  img.src=window.F2_DATA[id.toLowerCase()];
  F2_IMGS[id]=img;
}
["F45","F46","F47","F48","F49","F50","F51","F52","F53"].forEach(id=>{
  const img=new Image();
  img.src=window.F2_DATA["tex-"+id.toLowerCase()];
  F2_TEX[id]=img;
});
function f2Layout(item){
  if(!item||!item.f2) return null;
  const img=F2_IMGS[item.f2];
  if(!img||!img.complete||!img.naturalWidth) return null;
  const [fw,fd]=rotSize(item.w||1,item.d||1,item.rot);
  const fh=item.h||1;
  const bw=(fw+fd)*.866*S, bh=((fw+fd)*.5+fh)*S;
  const bleed=Math.max(2,.05*S);
  let sc=Math.min((bw-2*bleed)/img.naturalWidth,
                  (bh-bleed)/img.naturalHeight);
  sc*=item.f2scale||1;
  const w=img.naturalWidth*sc, h=img.naturalHeight*sc;
  const c=P(item.x,0,item.z);
  const bottom=P(item.x+fw/2,0,item.z+fd/2)[1];
  const flip=!!item.f2flip
    !==(((item.rot||0)-(item.f2rot||0))%2!==0);
  return {img,flip,w,h,bw,cx:c[0],bottom,
          x:c[0]-w/2,y:bottom-h};
}
function drawF2Item(item){
  const lay=f2Layout(item);
  if(!lay) return false;
  /* 柔邊接觸陰影（照盒寬） */
  ell(lay.cx,lay.bottom-3,lay.bw*.34,Math.max(3,lay.bw*.065),0,
      "rgba(70,85,95,.18)");
  const glow=(cy,rx,ry,a)=>{
    const g=ctx.createRadialGradient(lay.cx,cy,4,lay.cx,cy,rx);
    g.addColorStop(0,"rgba(255,233,184,"+a+")");
    g.addColorStop(1,"rgba(255,233,184,0)");
    ctx.save(); ctx.translate(lay.cx,cy); ctx.scale(1,ry/rx);
    ctx.translate(-lay.cx,-cy);
    ctx.fillStyle=g; ctx.fillRect(lay.cx-rx,cy-rx,rx*2,rx*2);
    ctx.restore();
  };
  const breathe=.5+.5*Math.sin(ambientT*.85+(item.phase||0));
  if(item.f2==="F16") /* 落地燈光暈呼吸（畫在燈後） */
    glow(lay.y+lay.h*.16,lay.w*1.5,lay.h*.34,.16+.12*breathe);
  ctx.save();
  if(item.f2==="F15"&&!reducedMotion){ /* 盆栽輕搖 */
    const sway=Math.sin(ambientT*1.37
      +(item.x*1.7+item.z*2.3))*.019;
    ctx.translate(lay.cx,lay.bottom); ctx.rotate(sway);
    ctx.translate(-lay.cx,-lay.bottom);
  }
  if(lay.flip){
    ctx.translate(lay.x+lay.w,lay.y); ctx.scale(-1,1);
    ctx.drawImage(lay.img,0,0,lay.w,lay.h);
  }else ctx.drawImage(lay.img,lay.x,lay.y,lay.w,lay.h);
  ctx.restore();
  if(item.f2==="F05") /* 電視螢幕微光 */
    glow(lay.y+lay.h*.3,lay.w*.42,lay.h*.24,.1+.07*breathe);
  if(item.f2==="F12"||item.f2==="F03") /* 熱杯蒸氣 */
    drawSteam(lay.cx+lay.w*.16,lay.y+lay.h*.32,.7,
              item.phase||.3);
  return true;
}
/* 家具繪製入口：只畫 F 新圖檔，載入失敗留空 */
function drawFurnitureAny(item){ return drawF2Item(item); }
/* 壁掛 F 圖：貼牆面斜度（左牆原向、右牆翻轉，同圖鑑）。
   side "L" pos 是 z 起點、"R" pos 是 x 起點；w 沿牆寬、
   v0 底高、h 高，照盒 fit 置中。回傳是否畫出。 */
function drawWallF2(side,pos,v0,w,h,id){
  const img=F2_IMGS[id];
  if(!img||!img.complete||!img.naturalWidth) return false;
  const bw=w*.866*S, bh=(w*.5+h)*S;
  const sc=Math.min(bw/img.naturalWidth,bh/img.naturalHeight);
  const dw=img.naturalWidth*sc, dh=img.naturalHeight*sc;
  let bx,by;
  if(side==="L"){ bx=P(-ROOM.x,0,pos+w)[0];
    by=P(-ROOM.x,v0+h,pos)[1];
  }else{ bx=P(pos,0,-ROOM.z)[0];
    by=P(pos+w,v0+h,-ROOM.z)[1]; }
  const x=bx+(bw-dw)/2, y=by+(bh-dh)/2;
  ctx.save();
  if(side==="R"){ ctx.translate(x+dw,y); ctx.scale(-1,1);
    ctx.drawImage(img,0,0,dw,dh);
  }else ctx.drawImage(img,x,y,dw,dh);
  ctx.restore();
  return true;
}
/* 地毯 F 圖：等角菱形圖直接貼地板投影範圍，置中。
   圖未載入回傳 false，該處留空。 */
function drawRugF2(id,cx,cz,rw,rd){
  const img=F2_IMGS[id];
  if(!img||!img.complete||!img.naturalWidth) return false;
  const bw=(rw+rd)*.866*S, bh=(rw+rd)*.5*S;
  const sc=Math.min(bw/img.naturalWidth,bh/img.naturalHeight);
  const dw=img.naturalWidth*sc, dh=img.naturalHeight*sc;
  const c=P(cx,0,cz);
  ctx.drawImage(img,c[0]-dw/2,c[1]-dh/2,dw,dh);
  return true;
}
/* 地板整片材質：tex 照地板兩軸鋪滿（tile 邊長，世界單位）。
   呼叫前先 clip 好地板範圍；圖未載入回傳 false。 */
function drawFloorTex(id,tile){
  const img=F2_TEX[id];
  if(!img||!img.complete||!img.naturalWidth) return false;
  const {x:X,z:Z}=ROOM;
  const o=P(-X,0,-Z);
  ctx.save();
  ctx.transform(tiltAxisX()*S,.5*S*viewTilt,
                -tiltAxisX()*S,.5*S*viewTilt,o[0],o[1]);
  for(let a=0;a<2*X;a+=tile)
    for(let b=0;b<2*Z;b+=tile)
      ctx.drawImage(img,28,28,456,456,a,b,tile,tile);
  ctx.restore();
  return true;
}
const FURNITURE=HALL_ITEMS.map(it=>({d:itemDepth(it),rect:itemRect(it),h:it.h,
  f:()=>{ drawF2Item(it); }}));
/* ---------- 人物：厚塗新圖檔（char-／act-） ----------
   正面／側面／背面＋走路／揮手／跳／巴頭／踹／丟動作幀，
   舊向量人物已刪除。方向以翻轉呈現；被抓／被丟用跳躍幀
   加傾斜掙扎。造型資料（look）保留同步，圖檔本身固定。 */
const CHAR_IMGS={};
["char-front","char-side","char-back","act-walk","act-wave",
 "act-jump","act-slap","act-kick","act-throw"].forEach(name=>{
  const img=new Image();
  img.src=window.F2_DATA[name];
  CHAR_IMGS[name]=img;
});
function setFacing(c,tx,ty){
  const m=Math.hypot(tx,ty);
  if(m<.01) return;
  const sector=Math.round(Math.atan2(ty/m,tx/m)/(Math.PI/4));
  let qx=Math.cos(sector*Math.PI/4), qy=Math.sin(sector*Math.PI/4);
  if(Math.abs(qx)<.01) qx=0;
  if(Math.abs(qy)<.01) qy=0;
  if(qx===c.faceX&&qy===c.faceY) return;
  c.faceX=qx; c.faceY=qy;
  if(Math.abs(qx)>.25) c.face=qx>0?1:-1;
  if(!reducedMotion&&c.turnT<=0) c.turnT=.09;
}
function charPoseName(c){
  if(c.atkKind==="slap"||c.atkKind==="poop") return "act-slap";
  if(c.atkKind==="kick") return "act-kick";
  if(c.atkKind==="throw") return "act-throw";
  if(c.grabbed||c.thrownBy||c.flyingThrow||c.hop||c.falling)
    return "act-jump";
  if(c.waveT>0) return "act-wave";
  if(c.fightT>0) return Math.floor(elapsed*3+(c.phase||0))%2
    ?"act-kick":"act-slap";
  if(c.moving) return "act-walk";
  const fY=c.faceY===undefined?1:c.faceY;
  if(fY<-.35) return "char-back";
  if(Math.abs(c.faceX||0)>.55) return "char-side";
  return "char-front";
}
function drawChar(c){
  const u=S*CHAR_SCALE;
  const sup=supportAt(c.pos.x,c.pos.z);
  const shadowY=Math.min(sup.h,c.pos.y);
  const [fx,fy]=P(c.pos.x,shadowY,c.pos.z);
  const above=Math.max(0,c.pos.y-shadowY);
  const shScale=clamp(1-above*.26,.4,1);
  ell(fx,fy+.03*u,.48*u*shScale,.16*u*shScale,0,
    "rgba(20,30,25,"+(.09*shScale)+")");
  const img=CHAR_IMGS[charPoseName(c)];
  if(!img||!img.complete||!img.naturalWidth) return;
  const [cx,feetY]=P(c.pos.x,c.pos.y,c.pos.z);
  const hgt=2.08*u, wid=hgt*img.naturalWidth/img.naturalHeight;
  /* 走路小幅上下、被抓掙扎傾斜、轉向擠壓、旋轉翻面 */
  const walkBob=c.moving&&!reducedMotion
    ?Math.abs(Math.sin(c.walkPhase||0))*.045*u:0;
  const spinX=Math.cos(c.spin||0);
  const turnScale=c.turnT>0
    ?1-.2*Math.sin(Math.PI*(1-c.turnT/.09)):1;
  const flip=(c.faceX||0)<-.12?-1:1;
  ctx.save();
  ctx.translate(cx,feetY-(c.bob||0)*u-walkBob);
  ctx.rotate(c.tilt||0);
  ctx.scale(flip*(c.sx||1)*turnScale
    *(Math.abs(spinX)<.12?.12*Math.sign(spinX||1):spinX),
    (c.sy||1)*(1+(tiltHeightScale()-1)*.35));
  if(c.hurtT>0) ctx.globalAlpha=.82+.18*Math.sin(elapsed*40);
  ctx.drawImage(img,-wid/2,-hgt,wid,hgt);
  ctx.restore();
  if(c.poopT>0) drawPoopPx(cx,feetY-hgt*.97,S*.62,.4);
}
function drawPoopPx(x,y,sc,rot){
  ctx.save(); ctx.translate(x,y); ctx.rotate(rot||0);
  const blob=(bx,by,rx,ry,col)=>{ ctx.beginPath();
    ctx.ellipse(bx,-by,rx,ry,0,0,Math.PI*2); ctx.fillStyle=col; ctx.fill(); };
  blob(0,-.17*sc,.35*sc,.2*sc,"#7a4a26");
  blob(-.02*sc,.01*sc,.27*sc,.17*sc,"#8a5a30");
  blob(.02*sc,.17*sc,.18*sc,.13*sc,"#96683a");
  blob(.11*sc,.29*sc,.09*sc,.07*sc,"#a4743f");
  blob(-.13*sc,.05*sc,.055*sc,.032*sc,"rgba(255,235,200,.55)");
  ctx.restore();
}
function drawScene(){
  if(!ctx) return;
  const dpr=Math.min(((canvas&&canvas.ownerDocument.defaultView)
    ||window).devicePixelRatio||1,2);
  ctx.setTransform(dpr,0,0,dpr,0,0);
  /* 個人房：換臥室／書房的背景、牆面與地板（app-room.js），
     家具清單已由 applySceneSet 整組換過；人物只畫看得見的
     （我在個人房只畫自己，大廳不畫在個人房的人） */
  if(inPersonalRoom()){
    drawRoomBackground(); drawRoomWalls(); drawRoomFloor();
  }else{
    drawBackground(); drawWalls(); drawPlatformAndFloor();
  }
  const items=FURNITURE.map(f=>({d:f.d,rect:f.rect,h:f.h,f:f.f}));
  chars.filter(charVisibleInScene).forEach(c=>{
    items.push({d:c.pos.x+c.pos.z+.02,char:c,f:()=>drawChar(c)});
  });
  /* 前後排序：家具之間比中心深度；人物對家具改比佔地矩形最近點
     （charVsFurniture），站在長形家具旁邊不會被整件蓋住；
     人物之間比腳下深度。擺放模式的半透明預覽最後疊上。 */
  items.sort((a,b)=>{
    if(a.char&&b.rect) return charVsFurniture(a.char,b);
    if(b.char&&a.rect) return -charVsFurniture(b.char,a);
    return a.d-b.d;
  }).forEach(it=>it.f());
  if(typeof drawPlacementPreview==="function") drawPlacementPreview();
  /* poop in flight: floor shadow, motion trail, spinning swirl */
  projectiles.forEach(pr=>{
    const p=clamp(pr.t/pr.dur,0,1), pos=projectilePos(pr,p);
    const sh=P(pos.x,0,pos.z), hgt=clamp(1-pos.y/4.2,.35,1);
    ell(sh[0],sh[1]+.02*S,.3*S*hgt,.1*S*hgt,0,"rgba(20,30,25,.18)");
    for(let k=3;k>=1;k--){
      const tp=projectilePos(pr,Math.max(0,p-k*.055)), q=P(tp.x,tp.y,tp.z);
      circ(q[0],q[1],S*.085*(1-k*.2),"rgba(138,90,48,"+(.3-k*.08)+")");
    }
    const q=P(pos.x,pos.y,pos.z);
    drawPoopPx(q[0],q[1],S*.66,pr.rot+p*7);
  });
  /* wind ring while swinging someone around (V) */
  if(me.atkKind==="throw"&&me.atkPhase==="spin"){
    const c1=P(me.pos.x,me.pos.y+1.05,me.pos.z);
    ctx.lineCap="round";
    for(let i=0;i<3;i++){
      const a0=elapsed*11+i*2.1;
      ctx.beginPath();
      ctx.ellipse(c1[0],c1[1],1.38*S,.53*S,0,a0,a0+1.55);
      ctx.strokeStyle="rgba(255,255,255,.55)"; ctx.lineWidth=.055*S; ctx.stroke();
    }
    const c2=P(me.pos.x,me.pos.y+.1,me.pos.z);
    for(let i=0;i<3;i++){
      const a0=-elapsed*8+i*2.1;
      ctx.beginPath();
      ctx.ellipse(c2[0],c2[1],1.12*S,.42*S,0,a0,a0+1.3);
      ctx.strokeStyle="rgba(216,186,146,.4)"; ctx.lineWidth=.05*S; ctx.stroke();
    }
  }
  // floating dust motes catching the light (fewer on small screens)
  const dustN=isSmallScreen()?16:DUST.length;
  for(let i=0;i<dustN;i++){
    const m=DUST[i];
    const dx=Math.sin(ambientT*m.sp+m.ph)*.35, dy=Math.sin(ambientT*m.sp*.7+m.ph*1.7)*.22;
    const [px,py]=P(m.x+dx,m.y+dy,m.z+Math.cos(ambientT*m.sp*.8+m.ph)*.2);
    ctx.globalAlpha=.1+.22*Math.abs(Math.sin(ambientT*.8+m.ph*2.1));
    circ(px,py,m.r,"#ffe9bb");
  }
  ctx.globalAlpha=1;
  /* 窗邊自然光＋室內暖光的整體光影（參考圖柔和漸層） */
  const wl=ctx.createLinearGradient(viewW,0,0,viewH);
  wl.addColorStop(0,"rgba(190,225,250,.10)");
  wl.addColorStop(.45,"rgba(255,240,205,.05)");
  wl.addColorStop(1,"rgba(255,205,140,.09)");
  ctx.fillStyle=wl; ctx.fillRect(0,0,viewW,viewH);
  // gentle vignette
  const g=ctx.createRadialGradient(viewW/2,viewH/2,Math.min(viewW,viewH)*.42,
                                   viewW/2,viewH/2,Math.max(viewW,viewH)*.78);
  g.addColorStop(0,"rgba(0,0,0,0)"); g.addColorStop(1,"rgba(110,78,42,.14)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
}
function computeView(){
  viewW=wrap.clientWidth||800; viewH=wrap.clientHeight||600;
  /* 預設 fit：整間完整入鏡——扣除頂部工具列、底部輸入列，
     以及聊天面板（桌面／寬浮動在右側、手機／窄浮動在下方，
     含子母畫面預設展開的聊天面板上方區域）後，把目前場景
     （大廳 17.16 或個人房 13.2）的菱形完整塞進可用區，
     四周只留約 16–24px 小邊距，不裁牆尖也不裁平台底。
     zoom=1 即這個預設比例；手動縮放／平移後 viewManual=true，
     可用區變化（resize、聊天收合、進出個人房、PiP 搬移）時
     補償 zoom/pan 保持絕對大小位置，不拉回預設；未手動時
     則自動重新 fit。雙擊回到完整入鏡。 */
  const span=ROOM.x+ROOM.z;
  const mobile=appWin().innerWidth<=820; /* 浮動時以小視窗寬度為準，與 CSS 媒體查詢一致 */
  /* Measure the real overlays (the shell may add --bottom-padding for its
     own tab bar, so fixed reserves would under-count). Cached; refreshed
     a few times a second and whenever the layout changes. */
  if(!computeView._m||++computeView._n>180){
    computeView._n=0;
    const wr=wrap.getBoundingClientRect();
    const chatEl=$("#chat"), compEl=$("#composer"), topEl=$(".scene-top");
    const cr=compEl?compEl.getBoundingClientRect():null;
    const tr=topEl?topEl.getBoundingClientRect():null;
    computeView._m={
      chatW:chatEl?chatEl.offsetWidth:340,
      chatH:chatEl?chatEl.offsetHeight:340,
      composerTop:cr?cr.top-wr.top:viewH-80,
      topBottom:tr?tr.bottom-wr.top:50
    };
  }
  const m=computeView._m;
  const margin=clamp(Math.round(Math.min(viewW,viewH)*.032),16,24);
  const availLeft=margin;
  const availTop=m.topBottom+Math.round(margin*.75);
  let availRight, availBottom;
  if(inPersonalRoom()){
    /* 個人房沒有聊天面板與輸入列：可用區用滿（只扣工具列），
       預設完整入鏡（不放大裁切，整間房都看得到） */
    availRight=viewW-margin;
    availBottom=viewH-margin;
  }else if(mobile){
    /* 聊天面板是下方抽屜：可用區在它上方（收合時只扣輸入列）。
       chatOpen 動畫中逐步增減，預設 fit 會跟著平滑長大／縮小。 */
    availRight=viewW-margin;
    availBottom=m.composerTop-margin-(m.chatH+margin)*chatOpen;
  }else{
    /* 聊天面板在右側：可用區是它左邊那塊（收合時用滿寬）。 */
    availRight=viewW-margin-(m.chatW+16)*chatOpen;
    availBottom=m.composerTop-margin;
  }
  const availW=Math.max(120,availRight-availLeft);
  const availH=Math.max(120,availBottom-availTop);
  /* 菱形寬（含牆厚往外擴的 WALL_THICK，見 drawWallShell） */
  const ROOM_W=(span+WALL_THICK)*2*tiltAxisX();
  /* 牆尖到平台底 */
  const ROOM_H=span*viewTilt+WALL_THICK*viewTilt
    +(ROOM.wall+ROOM.thick)*tiltHeightScale();
  const fitS=Math.min(availW/ROOM_W,availH/ROOM_H);
  const centerX=(availLeft+availRight)/2;
  const roomH=ROOM_H*fitS;
  const roomTop=availTop+(availH-roomH)/2;
  const centerY=roomTop+roomH/2;
  const fitOy=centerY+fitS*(WALL_THICK*viewTilt
    +(ROOM.wall-ROOM.thick)*tiltHeightScale())/2;
  /* 手動縮放／平移後：可用區變了也保持絕對大小與位置，
     只換算 zoom/pan 的基準，不強制拉回預設 fit。 */
  const prevFit=computeView._fit;
  if(viewManual&&prevFit
     &&(Math.abs(prevFit.S-fitS)>.001
        ||Math.abs(prevFit.ox-centerX)>.01
        ||Math.abs(prevFit.oy-fitOy)>.01)){
    zoom=zoom*prevFit.S/fitS;
    pan.x+=prevFit.ox-centerX;
    pan.y+=prevFit.oy-fitOy;
  }
  computeView._fit={S:fitS,ox:centerX,oy:fitOy};
  S=fitS*zoom;
  viewBase={ox:centerX,oy:fitOy,S,cx:centerX,cy:centerY};
  /* keep a good chunk of the room on screen; while dragging allow a little
     overshoot, which springs back on release */
  const extra=((sceneDrag&&sceneDrag.mode==="pan")||pinchState)?84:0;
  const cp=clampPanValues(pan.x,pan.y,extra);
  pan.x=cp.x; pan.y=cp.y;
  ox=viewBase.ox+pan.x;
  oy=viewBase.oy+pan.y;
}
/* Clamp a pan offset so the room can never be dragged fully off screen. */
function clampPanValues(px,py,extra){
  /* extents of the current scene's diamond around the origin:
     halfW sideways, topExtent up to the wall corner, bottomExtent
     down to the platform's front corner */
  const S0=viewBase.S, span=ROOM.x+ROOM.z;
  const halfW=(span+WALL_THICK)*tiltAxisX()*S0;
  const roomH=(span*viewTilt+WALL_THICK*viewTilt
    +(ROOM.wall+ROOM.thick)*tiltHeightScale())*S0;
  const topExtent=((span/2+WALL_THICK)*viewTilt
    +ROOM.wall*tiltHeightScale())*S0;
  const bottomExtent=(span/2*viewTilt
    +ROOM.thick*tiltHeightScale())*S0;
  /* at least ~68% of the room (or of the viewport, when zoomed in)
     must stay on screen; dragging allows a little overshoot */
  const needX=Math.min(halfW*2,viewW)*.68-(extra||0);
  const needY=Math.min(roomH,viewH)*.68-(extra||0);
  let cx=viewBase.ox+px, cy=viewBase.oy+py;
  const cxMin=needX-halfW, cxMax=viewW-needX+halfW;
  if(cx<cxMin) px+=cxMin-cx;
  else if(cx>cxMax) px-=cx-cxMax;
  const cyMin=needY-bottomExtent, cyMax=viewH-needY+topExtent;
  if(cy<cyMin) py+=cyMin-cy;
  else if(cy>cyMax) py-=cy-cyMax;
  return {x:px,y:py};
}
let _viewAnim=null;
function animateView(toZoom,toPanX,toPanY,dur){
  appWin().cancelAnimationFrame(_viewAnim);
  if(reducedMotion){ zoom=toZoom; pan.x=toPanX; pan.y=toPanY;
    computeView(); return; }
  const z0=zoom,x0=pan.x,y0=pan.y,
    t0=performance.now(),ms=dur||420;
  (function step(){
    const t=performance.now(); /* rAF 時間戳跨視窗原點不同，一律用 performance.now */
    const p=clamp((t-t0)/ms,0,1), e=1-Math.pow(1-p,3);
    zoom=z0+(toZoom-z0)*e; pan.x=x0+(toPanX-x0)*e; pan.y=y0+(toPanY-y0)*e;
    /* view-only change: never resizeScene() here — resetting the canvas
       bitmap clears it, and the cleared frame paints before the loop's
       next draw, which is the scene flashing away and back */
    computeView();
    if(p<1) _viewAnim=appWin().requestAnimationFrame(step);
  })();
}
/* 雙擊／進浮動／縮小視窗：回到預設 fit（zoom=1、pan=0），
   之後 resize 與聊天收合都自動維持 fit。 */
function resetView(){ viewManual=false;
  animateView(1,0,0,440); }
/* Zoom keeping the world point under (px,py) fixed on screen.
   預設 zoom=1 是完整入鏡；可縮到 .55 看更多周邊，也可放大到
   3.25（大廳完整入鏡時人物較小，放大後能回到接近個人房的
   人物大小再近看）。 */
function setZoomAt(newZoom,px,py){
  newZoom=clamp(newZoom,.55,3.25);
  viewManual=true;
  if(Math.abs(newZoom-zoom)<.0001) return;
  appWin().cancelAnimationFrame(_viewAnim);
  const oldS=S,oldOx=ox,oldOy=oy;
  zoom=newZoom; computeView();
  pan.x+=px-(ox+(px-oldOx)*S/oldS);
  pan.y+=py-(oy+(py-oldOy)*S/oldS);
  computeView();
}
function springPan(){
  const t=clampPanValues(pan.x,pan.y,0);
  if(Math.abs(t.x-pan.x)>.5||Math.abs(t.y-pan.y)>.5) animateView(zoom,t.x,t.y,320);
}
function resizeScene(force){
  computeView._m=null; /* overlays may have resized with the viewport */
  computeView();
  if(canvas){
    /* DPR 以畫布所在文件為準：回原頁用原頁的、浮動用小視窗的
       （兩邊可能在不同螢幕／縮放比例） */
    const dpr=Math.min((canvas.ownerDocument.defaultView
      ||window).devicePixelRatio||1,2);
    const pw=Math.max(1,Math.round(viewW*dpr));
    const ph=Math.max(1,Math.round(viewH*dpr));
    /* Assigning canvas.width/height — even the same value — clears the
       bitmap to transparent. ResizeObserver + window resize both fire
       for one real resize (and the observer also fires once on observe
       and on every frame of the mini/float size transition), and their
       callbacks run after the loop's rAF draw but before paint, so an
       unconditional reset painted one blank frame: the scene flashing
       away and back. Only touch the bitmap on a real size change, and
       then redraw synchronously in the same task so the cleared canvas
       is never the frame that gets painted. force（跨文件搬移後）
       則無條件重設尺寸並同步重繪，確保新文件裡立刻有畫面。 */
    if(force||canvas.width!==pw||canvas.height!==ph){
      canvas.width=pw; canvas.height=ph;
      canvas.style.width=viewW+"px"; canvas.style.height=viewH+"px";
      if(ctx&&sceneOK){ drawScene(); updateLabels(); }
    }else if(canvas.style.width!==viewW+"px"||canvas.style.height!==viewH+"px"){
      canvas.style.width=viewW+"px"; canvas.style.height=viewH+"px";
    }
  }
}
/* ResizeObserver 要跟著大廳所在文件走：原頁建立的 observer
   觀察被搬到子母文件的節點可能失效，搬移後在新文件重建。 */
let sceneRO=null;
function observeScene(){
  try{
    if(sceneRO) sceneRO.disconnect();
    const RO=appWin().ResizeObserver||window.ResizeObserver;
    sceneRO=new RO(()=>resizeScene());
    sceneRO.observe(wrap);
  }catch(e){}
}
/* 跨文件搬移後的場景復活（進浮動／關小視窗
   回原頁／開啟失敗搬回都走這裡）：舊 canvas 跟著被銷毀的
   子母文件一起失效——drawScene 照跑、名字標籤照更新，
   但畫布永遠白（按 X 回原頁只剩名字與狀態泡泡就是這個）。
   所以每次搬移後換一張在目前文件建立的全新 canvas＋ctx，
   強制依目前視窗尺寸/DPR 重設畫布、同步重繪、重啟主迴圈；
   refit 時清掉跨視窗的視角補償基準、回到預設 fit。 */
let sceneVerifyTries=0, sceneVerifyTimer=0;
function reviveScene(refit,isRetry){
  if(!isRetry) sceneVerifyTries=0;
  try{
    if(sceneOK){
      const doc=sceneEl.ownerDocument;
      const fresh=doc.createElement("canvas");
      const fctx=fresh.getContext("2d");
      if(fctx){
        if(canvas&&canvas.parentNode) canvas.remove();
        canvas=fresh; ctx=fctx;
        sceneEl.appendChild(canvas);
        canvas.addEventListener("contextlost",e=>{
          e.preventDefault();
          setTimeout(()=>{ if(canvas===fresh) reviveScene(false,true); },50);
        });
      }else if(canvas&&!sceneEl.contains(canvas)){
        sceneEl.appendChild(canvas);
      }
    }
  }catch(e){}
  computeView._m=null;
  if(refit){
    computeView._fit=null; /* 不拿小視窗的 fit 基準補償原頁視角 */
    viewManual=false; zoom=1; pan.x=0; pan.y=0;
  }
  observeScene();
  restartLoop();
  resizeScene(true);
  scheduleSceneVerify();
}
/* 搬移後自我檢測：背景是整幅不透明漸層，畫布中心像素
   應該不透明；若還是全透明（畫布失效），自動再換一張
   重繪，最多 3 次。只在搬移後短暫檢查，不常駐讀像素。 */
function scheduleSceneVerify(){
  clearTimeout(sceneVerifyTimer);
  sceneVerifyTimer=setTimeout(()=>{
    if(!sceneOK||!canvas||!ctx) return;
    if(excelOpen()||appDoc().hidden){
      if(++sceneVerifyTries<=6) scheduleSceneVerify();
      return;
    }
    let alpha=255;
    try{
      const dpr=Math.min((canvas.ownerDocument.defaultView
        ||window).devicePixelRatio||1,2);
      const x=Math.max(0,Math.min(canvas.width-1,
        Math.round(viewW*dpr/2)));
      const y=Math.max(0,Math.min(canvas.height-1,
        Math.round(viewH*dpr/2)));
      alpha=ctx.getImageData(x,y,1,1).data[3];
    }catch(e){ return; }
    if(alpha>0){ sceneVerifyTries=0; return; }
    if(++sceneVerifyTries>3) return;
    reviveScene(false,true);
  },200);
}
function rebuildLook(c){ /* 人物圖檔固定，look 只作同步資料 */ }
function initScene(){
  try{
    canvas=document.createElement("canvas");
    ctx=canvas.getContext("2d");
    if(!ctx) throw new Error("no 2d context");
  }catch(e){ $("#fallback").style.display="flex"; return; }
  sceneOK=true;
  sceneEl.appendChild(canvas);
  resizeScene();
  observeScene();
  scheduleLoop();
}
window.addEventListener("resize",resizeScene);

/* name tags + bubbles (HTML overlay projected from 3D) */
function makeLabel(c,i){
  const el=document.createElement("div");
  el.className="nametag"+(c.isMe?" me":"");
  el.innerHTML='<div class="bubble"></div><div class="nm"><span class="nm-name"></span></div>'
    +'<div class="st-badge"><div class="st-float"><span class="st-ico"></span></div></div>';
  labelsEl.appendChild(el);
  c.labelEl=el; c.bubbleEl=el.querySelector(".bubble");
  c.nameEl=el.querySelector(".nm-name"); c.nmEl=el.querySelector(".nm"); c.labelDX=0; c.labelDY=0;
  c.statusBadgeEl=el.querySelector(".st-badge");
  c.statusIcoEl=el.querySelector(".st-ico");
  /* desync the float so badges don't bob in unison */
  const fl=el.querySelector(".st-float");
  fl.style.animationDelay=(-(i||0)*.83)+"s";
  fl.style.animationDuration=(3.1+((i||0)%3)*.35)+"s";
  c._labelStatus=null;
}
chars.forEach((c,i)=>makeLabel(c,i));
/* a real person left (presence): drop their character + label */
function removeChar(c){
  const i=chars.indexOf(c); if(i>=0) chars.splice(i,1);
  if(c.labelEl) c.labelEl.remove();
  if(followTarget===c) cancelFollow(true);
  if(selectedChar===c){ selectedChar=null; hidePops(); }
}
/* 英文不公開：名字旁／在線名單／聊天紀錄只顯示暱稱與狀態，
   自己的英文只在個人資料卡給自己看。 */
function refreshLabels(){
  let iconChanged=false;
  chars.forEach(c=>{
    c.nameEl.innerHTML=esc(c.name)+(c.isMe?"（我）":"");
    const key=normStatus(c.status), d=STATUS_DEFS[key];
    c.statusIcoEl.style.color=d.color;
    c.statusBadgeEl.dataset.status=key;
    /* 「上線中」不顯示漂浮泡泡；其他狀態才顯示 */
    c.statusBadgeEl.style.display=key==="online"?"none":"";
    c.statusBadgeEl.title="狀態："+d.label;
    c.labelEl.setAttribute("aria-label",c.name
      +(c.isMe?"（我）":"")+"，狀態："+d.label);
    if(c._labelStatus!==key){
      c._labelStatus=key;
      /* 徽章一律完整彩色圖案（🍵📝🪑🔕，工作中為自繪彩色鍵盤） */
      c.statusIcoEl.innerHTML=statusGlyphHTML(key);
      iconChanged=true;
    }
  });
  if(iconChanged) refreshIcons();
}
/* ---- expression effects + speech mood ----
   spawnFx drops a few small shapes beside the character's head (drawn in
   drawChar); they rise and fade without covering the face or bubble.
   Reduced-motion users get fewer, slower, non-rising effects. */
const FX_FOR={happy:["heart","note","sparkle"],laugh:["tear","sparkle"],love:["heart","heart"],
  shy:["heart","heart"],surprised:["sweat","sweat","exclaim"],angry:["anger","steam"],
  cry:["tear","tear"],dizzy:["star","star","star"],pain:["impact"],
  fight:["impact","speed"],think:["question","dots"],sleepy:["zzz"],
  cool:["sparkle"],plead:["heart"]};
const FX_CAP=26; /* hard particle cap per character */
function spawnParticle(c,type,o){
  if(!c.fx) c.fx=[];
  if(c.fx.length>=FX_CAP) c.fx.shift();
  c.fx.push(Object.assign({type,t:0,dur:rand(.7,1.1),dx:0,dy:2,vx:0,vy:.3,
    rot:0,spin:0,s:1,alpha:1,grow:0},o||{}));
}
/* action bursts: takeoff stardust, landing shock ring + dust,
   fight impact stars + speed lines, wave hearts + notes */
function burstFx(c,kind,impact){
  if(reducedMotion&&kind!=="wave") return;
  if(kind==="takeoff"){
    spawnParticle(c,"ring",{dy:.05,dur:.45,s:.7,grow:1.6,alpha:.55,vy:0});
    for(let i=0;i<5;i++) spawnParticle(c,i%2?"sparkle":"dust",
      {dx:rand(-.4,.4),dy:rand(.02,.16),vx:rand(-.35,.35),vy:rand(.15,.45),
       dur:rand(.45,.8),s:rand(.55,.95),alpha:.8});
  }else if(kind==="land"){
    const big=clamp((impact||1)/2.4,.45,1.25);
    spawnParticle(c,"ring",{dy:.05,dur:.55,s:.8*big+.35,grow:2.1,alpha:.7,vy:0});
    const n=Math.round(4+big*7);
    for(let i=0;i<n;i++){ const dir=i%2?1:-1;
      spawnParticle(c,"dust",{dx:dir*rand(.12,.4),dy:rand(.02,.12),
        vx:dir*rand(.45,.95)*big,vy:rand(.08,.3),dur:rand(.5,.95),
        s:rand(.8,1.5)*big,alpha:.75,grow:.9}); }
    if(big>.8) for(let i=0;i<3;i++) spawnParticle(c,"star",
      {dx:rand(-.55,.55),dy:rand(1.7,2.15),vx:rand(-.2,.2),vy:rand(.25,.5),
       dur:rand(.7,1.1),s:rand(.8,1.15),spin:rand(-2.4,2.4)});
  }else if(kind==="fight"){
    for(let i=0;i<3;i++) spawnParticle(c,"impact",
      {dx:rand(-.62,.62),dy:rand(1.05,1.6),vx:rand(-.3,.3),vy:rand(.15,.4),
       dur:rand(.4,.7),s:rand(.9,1.4),spin:rand(-3,3)});
    for(let i=0;i<3;i++){ const dir=i%2?1:-1;
      spawnParticle(c,"speed",{dx:dir*rand(.5,.72),dy:rand(.8,1.45),
        vx:dir*rand(.7,1.15),vy:0,dur:rand(.28,.45),s:rand(.9,1.3),alpha:.85}); }
  }else if(kind==="wave"){
    ["heart","note","heart"].forEach((tp,i)=>spawnParticle(c,tp,
      {dx:(i-1)*.34+rand(-.06,.06),dy:rand(1.95,2.2),vx:(i-1)*.12,
       vy:rand(.35,.55),dur:rand(1,1.5),s:rand(.9,1.15)}));
  }
}
function spawnFx(c,kind){
  if(!c.fx) c.fx=[];
  const types=FX_FOR[kind]||[kind];
  const n=reducedMotion?1:types.length;
  for(let i=0;i<n;i++){
    if(c.fx.length>=FX_CAP) c.fx.shift();
    const sideSign=i%2?1:-1;
    const dizzyRing=kind==="dizzy";
    c.fx.push({type:types[i%types.length],
      t:0,dur:reducedMotion?1.1:rand(1.15,1.6),
      dx:dizzyRing?Math.cos(i/3*Math.PI*2)*.42:sideSign*rand(.52,.68),
      dy:dizzyRing?2.22:rand(1.82,2.14),
      vx:reducedMotion?0:sideSign*rand(.04,.14),
      vy:reducedMotion?0:rand(.3,.48),
      rot:rand(-.3,.3),spin:reducedMotion?0:rand(-1.2,1.2),s:rand(.85,1.15)});
  }
}
/* Read the mood out of a chat line / bubble text so face, bubble style
   and effects all agree. Returns null for plain speech. */
function detectMood(text){
  const t=String(text||"");
  if(/😂|🤣|🥳|哈哈|呵呵|笑死|太好笑/.test(t)) return "laugh";
  if(/😭|🥺|哭|嗚嗚|好難過|傷心/.test(t)) return /🥺/.test(t)?"plead":"cry";
  if(/💢|😡|生氣|氣死|可惡|討厭啦/.test(t)) return "angry";
  if(/😮|哇啊|啊啊|被抓|放我下來|救命|哎喲|頭好暈/.test(t)) return "surprised";
  if(/❤️|♥|🥰|😍|🤩|愛你|喜歡你|好可愛/.test(t)) return "love";
  if(/😳|害羞|臉紅|不好意思/.test(t)) return "shy";
  if(/😴|好睏|想睡|晚安/.test(t)) return "sleepy";
  if(/😎/.test(t)) return "cool";
  if(/🤔|嗯…|想想|為什麼|怎麼會|[？?]/.test(t)) return "think";
  if(/😀|🥳|🤩|🎉|👍|👏|🙋|👋|🎵|⭐|✨|嗨|哈囉|你好|大家好|歡迎|太好了|好耶|嘿嘿/.test(t)) return "happy";
  if(/[!！]{2,}/.test(t)) return "surprised";
  return null;
}
const STRONG_EXPR=["surprised","angry","cry","dizzy","pain","fight","love","laugh"];
function showBubble(c,text,ms,mood){
  if(!c.bubbleEl) return;
  const m=mood||detectMood(text);
  const shown=text.length>42?text.slice(0,42)+"…":text;
  /* 狀態泡泡的 ⌨️ 換自繪彩色鍵盤、舊版 💤 換 🪑（傳輸文字不變） */
  if(/⌨|💤/.test(shown)) c.bubbleEl.innerHTML=statusTextHTML(esc(shown));
  else c.bubbleEl.textContent=shown;
  c.bubbleEl.className="bubble show"+(m?" mood-"+m:"");
  clearTimeout(c.bubbleTimer);
  c.bubbleTimer=setTimeout(()=>{ c.bubbleEl.classList.remove("show"); },
    ms||4200);
  /* speaking: mouth flaps for roughly as long as the line takes to say */
  c.talkT=Math.max(c.talkT,clamp(.7+String(text).length*.09,.8,3.2));
  if(m&&!STRONG_EXPR.includes(c.expr)) setExpression(c,m,Math.min(ms||2200,2600));
  else if(m&&m===c.expr) spawnFx(c,m);
  if(c.isMe&&ONLINE&&Net) Net.sendBubble(text,m,ms);
}
function floatEmoji(c,emo){
  if(!sceneOK) return;
  const p=project(c.pos,2.12); if(!p) return;
  const el=document.createElement("div"); el.className="float-emo"; el.textContent=emo;
  el.style.left=p.x+"px"; el.style.top=p.y+"px";
  wrap.appendChild(el); setTimeout(()=>el.remove(),1700);
  if(c.isMe&&ONLINE&&Net) Net.sendEmoji(emo);
}
/* original big-expression animated stickers (no visible text; the
   label only names them for screen readers), each with its own tint,
   looping motion class stk-<id> and matching face mood / effects */
const STICKERS=[
  {id:"laugh",emo:"😂",label:"開心大笑",mood:"laugh",bg:"#fff3c9"},
  {id:"love",emo:"❤️",label:"愛心",mood:"love",bg:"#ffe3ea"},
  {id:"cry",emo:"😭",label:"哭哭",mood:"cry",bg:"#e1eefb"},
  {id:"surprised",emo:"😮",label:"驚訝",mood:"surprised",bg:"#ffe9d2"},
  {id:"angry",emo:"😡",label:"生氣",mood:"angry",bg:"#ffe0d6"},
  {id:"thumbs",emo:"👍",label:"讚",mood:"happy",bg:"#e4f3d8"},
  {id:"ok",emo:"👌",label:"OK",mood:"cool",bg:"#e2f2ee"},
  {id:"fighting",emo:"💪",label:"加油",mood:"fight",bg:"#ffe8c9"},
  {id:"night",emo:"🌙",label:"晚安",mood:"sleepy",bg:"#e6e2f7"},
  {id:"thanks",emo:"🙏",label:"謝謝",mood:"plead",bg:"#fdf0da"},
  {id:"wave",emo:"👋",label:"哈囉",mood:"happy",bg:"#e8f4dc"},
  {id:"shy",emo:"😳",label:"害羞",mood:"shy",bg:"#ffe9ef"},
];
const stickerById=id=>STICKERS.find(s=>s.id===id);
/* big sticker bubble over the head + matching expression effects */
function showSticker(c,def){
  if(!c.bubbleEl||!def) return;
  c.bubbleEl.innerHTML='<span class="sticker-emo"><span class="se stk-'+def.id+'">'
    +def.emo+"</span></span>";
  c.bubbleEl.className="bubble show sticker-bubble mood-"+def.mood;
  clearTimeout(c.bubbleTimer);
  c.bubbleTimer=setTimeout(()=>{ c.bubbleEl.classList.remove("show"); },3000);
  setExpression(c,def.mood,2400);
  spawnFx(c,def.mood);
  if(def.id==="wave") wave(c);
  if(c.isMe&&ONLINE&&Net) Net.sendSticker(def.id);
}
function project(pos,yOff){
  if(!sceneOK) return null;
  const q=P(pos.x,pos.y+(yOff||1.8),pos.z);
  return {x:q[0],y:q[1]};
}
function updateLabels(){
  if(!sceneOK) return;
  /* Frosted-glass name capsule under the feet (status badge floats by
     the head as one translucent bubble): the capsule moves as one
     group. When characters cluster, capsules are nudged sideways
     first, then into lower lanes on the floor, so they never overlap
     each other or cover feet; offsets ease back to
     zero as the group disperses. Every visible chat bubble is also an
     obstacle rect (tail included): a name group that would
     slide under someone else's bubble is moved clear of it, and bubbles
     that would cover each other stack upward instead. */
  const bhBase=2.16*CHAR_SCALE*S+7;
  /* 看不見的人（我在個人房時的大家、在個人房的人）標籤藏起來 */
  chars.forEach(c=>{
    if(!charVisibleInScene(c)&&c.labelEl)
      c.labelEl.style.display="none";
  });
  const items=chars.filter(charVisibleInScene).map(c=>{
    const q=P(c.pos.x,c.pos.y,c.pos.z);
    const w=(c.nmEl?c.nmEl.offsetWidth:44)||44;
    const h=(c.nmEl?c.nmEl.offsetHeight:34)||34;
    /* bubble rect in label-layer px: centred on the character, its
       bottom edge bhBase above the tag's bottom (feet + name group),
       plus the little tail below it */
    const bub=c.bubbleEl, shown=bub&&bub.classList.contains("show");
    const bw=shown?(bub.offsetWidth||0):0, bh=shown?(bub.offsetHeight||0):0;
    const bubble=(shown&&bw&&bh)
      ? {cx:q[0],baseCy:q[1]+5+h-bhBase-bh/2+4,cy:0,w:bw,h:bh+8} : null;
    return {c,q,x:q[0],y:q[1]+5+h/2,w,h,dx:0,dy:0,bubble,liftTarget:0,
      bx:q[0],bTop:q[1]-2.12*CHAR_SCALE*S,bBot:q[1]+4,bHalf:.52*CHAR_SCALE*S};
  });
  /* stack overlapping bubbles: front characters keep their bubble where
     it is, a bubble behind them lifts above the one it would cover */
  const placed=[];
  items.filter(it=>it.bubble)
    .sort((a,b)=>(b.c.pos.x+b.c.pos.z)-(a.c.pos.x+a.c.pos.z))
    .forEach(it=>{
      const b=it.bubble;
      for(let guard=0;guard<8;guard++){
        const cy=b.baseCy-it.liftTarget;
        let lift=0;
        placed.forEach(p=>{
          if(Math.abs(b.cx-p.cx)>=(b.w+p.w)/2+4) return;
          if(Math.abs(cy-p.cy)>=(b.h+p.h)/2+4) return;
          lift=Math.max(lift,(cy+b.h/2)-(p.cy-p.h/2-4));
        });
        if(lift<=0||it.liftTarget>=150) break;
        it.liftTarget=Math.min(150,it.liftTarget+lift);
      }
      placed.push({cx:b.cx,cy:b.baseCy-it.liftTarget,w:b.w,h:b.h});
    });
  items.forEach(it=>{
    const c=it.c;
    c.bubbleLift=(c.bubbleLift||0)+(it.liftTarget-(c.bubbleLift||0))*.45;
    if(Math.abs(c.bubbleLift-it.liftTarget)<.2)c.bubbleLift=it.liftTarget;
    if(it.bubble) it.bubble.cy=it.bubble.baseCy-c.bubbleLift;
    /* transform, not left/top: no layout pass per label per frame,
       so the frosted name capsules composite without repaint churn */
    /* whole-pixel position: fractional offsets sub-pixel-blur the
       name text, rounding keeps the glyphs sharp */
    c.labelEl.style.transform=
      "translate("+Math.round(it.q[0])+"px,"+Math.round(it.q[1])+"px) translate(-50%,0)";
    c.labelEl.style.display="flex";
    c.labelEl.style.setProperty("--bh",(bhBase+c.bubbleLift)+"px");
    /* status thought-bubble badge scales / bobs with the character */
    c.labelEl.style.setProperty("--u",(CHAR_SCALE*S).toFixed(1)+"px");
    c.labelEl.style.setProperty("--bob",((c.bob||0)*CHAR_SCALE*S).toFixed(1)+"px");
    c.labelEl.style.zIndex=String(10+Math.round((c.pos.x+c.pos.z)*4));
  });
  for(let iter=0;iter<24;iter++){
    let moved=false;
    for(let i=0;i<items.length;i++) for(let j=i+1;j<items.length;j++){
      const a=items[i], b=items[j];
      const needX=(a.w+b.w)/2+10, needY=(a.h+b.h)/2+4;
      const dx=(b.x+b.dx)-(a.x+a.dx), dy=(b.y+b.dy)-(a.y+a.dy);
      if(Math.abs(dx)>=needX||Math.abs(dy)>=needY) continue;
      moved=true;
      const dir=dx>=0?1:-1, push=(needX-Math.abs(dx))/2+1;
      const roomA=dir>0?a.dx+98:98-a.dx, roomB=dir>0?98-b.dx:b.dx+98;
      const pa=Math.min(push,Math.max(0,roomA)), pb=Math.min(push,Math.max(0,roomB));
      a.dx-=dir*pa; b.dx+=dir*pb;
      if(pa+pb<push*1.6){ /* sideways room ran out: drop the front group a lane */
        const front=(a.c.pos.x+a.c.pos.z)>(b.c.pos.x+b.c.pos.z)?a:b;
        front.dy=Math.min(Math.max((front.h+3)*3,132),front.dy+front.h+3);
      }
    }
    /* also keep a name group off another character's body (the
       back person's label must not sit on the front person's head) */
    items.forEach(it=>{
      items.forEach(o=>{
        if(o===it) return;
        const nx=it.x+it.dx, ny=it.y+it.dy;
        if(ny+it.h/2<o.bTop||ny-it.h/2>o.bBot) return;
        const need=o.bHalf+it.w/2+4, d=nx-o.bx;
        if(Math.abs(d)>=need) return;
        moved=true;
        const dir=d>=0?1:-1;
        it.dx=clamp(it.dx+dir*(need-Math.abs(d)),-118,118);
        if(Math.abs(it.x+it.dx-o.bx)<need-6)
          it.dy=Math.min(Math.max((it.h+3)*3,132),it.dy+it.h+3);
      });
    });
    /* last, and with priority: keep every name group clear of
       every visible chat bubble (its own included). Escape by the
       shortest route — sideways, dropping below the bubble, or (only
       when the group sits above the bubble and barely clips it) a
       small step up — so the group stays as close to its owner as the
       bubble allows. Running this after the label/body passes means a
       crowded corner sacrifices those spacings before it lets a bubble
       cover a name. */
    items.forEach(it=>{
      items.forEach(o=>{
        const b=o.bubble; if(!b) return;
        const nx=it.x+it.dx, ny=it.y+it.dy;
        const needX=(it.w+b.w)/2+5, needY=(it.h+b.h)/2+5;
        const ddx=nx-b.cx, ddy=ny-b.cy;
        if(Math.abs(ddx)>=needX||Math.abs(ddy)>=needY) return;
        moved=true;
        const dir=ddx>=0?1:-1;
        const side=needX-Math.abs(ddx);
        const down=(b.cy+needY)-ny;
        const up=ny-(b.cy-needY);
        const roomSide=dir>0?118-it.dx:it.dx+118;
        const roomDown=132-it.dy, roomUp=it.dy+26;
        const opts=[
          {cost:side,ok:side<=roomSide,go:()=>{it.dx+=dir*side;}},
          {cost:down*.92,ok:down<=roomDown,go:()=>{it.dy+=down;}},
          {cost:up*1.5,ok:up<=roomUp,go:()=>{it.dy-=up;}},
        ].filter(op=>op.ok).sort((p,q)=>p.cost-q.cost);
        if(opts.length) opts[0].go();
        else{ /* boxed in: take whatever room exists, down first */
          it.dy+=Math.min(down,Math.max(0,roomDown));
          if(Math.abs(it.y+it.dy-b.cy)<needY)
            it.dx+=dir*Math.min(side,Math.max(0,roomSide));
        }
      });
    });
    if(!moved) break;
  }
  items.forEach(it=>{
    const c=it.c;
    c.labelDX+=(it.dx-c.labelDX)*.28;
    c.labelDY+=(it.dy-c.labelDY)*.28;
    if(Math.abs(c.labelDX)<.1)c.labelDX=0;
    if(Math.abs(c.labelDY)<.1)c.labelDY=0;
    if(c.nmEl)c.nmEl.style.transform="translate("+Math.round(c.labelDX)+"px,"+Math.round(c.labelDY)+"px)";
  });
}
