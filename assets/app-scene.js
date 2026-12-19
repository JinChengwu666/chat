/* 聊聊基地 — app-scene.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ============ 厚塗插圖等角場景（Canvas 2D＋F01–F65 家具圖） ============
   正式大廳與個人房已換上厚塗新風格：每件家具是 F01–F65
   厚塗圖（assets/f2/，item.f2 指定編號、f2flip 方向、
   f2scale 微調，照單位盒投影 fit，見 drawF2Item），地板
   F45／F47、雙色牆紙 F61／F62 與上下分段、地毯 F17／F41／
   F42、壁掛 F54／F55／F57／F59 同步換上。舊 SVG／圖片素材
   （assets/furniture/）只作 F 圖載入失敗時的退路。底下有一
   份隱形立體方塊資料（佔地長寬 w/d、
   高度 h、碰撞／支撐面 surfaces、深度錨點 depth=x+z），並
   預留四方向旋轉 rot（0–3，每次 90°，佔地長寬互換、支撐面
   跟著轉），供之後商城家具自由擺放。材質由 MATERIALS 統一
   表現：木紋、布料車線、金屬高光、玻璃半透明反光、藤編織紋、
   陶瓷光澤，新增家具只要選材質＋顏色。畫風照使用者指定的乾淨向量參考圖：暖米色牆、蜂蜜木地板
   與厚平台、深棕細描邊、柔和漸層光影、拱形大窗看城市藍天、
   薄荷綠沙發＋橘扶手椅、圖案地毯、大量綠植，無手繪感／紙紋／
   素描線；人物同風格（頭部約全身 1/3、細緻眼睛與頭髮、
   腮紅），換裝系統與舊造型資料相容。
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
/* 扶手椅支撐面（局部座標：u 背→前、v 橫向；rot0 面向 +x） */
function armchairSpecs(){
  return [
    {name:"扶手椅靠背",h:1.3,dx:-.45,dz:0,w:.36,d:1.32},
    {name:"扶手椅扶手",h:1.05,dx:0,dz:-.56,w:1.08,d:.32},
    {name:"扶手椅扶手",h:1.05,dx:0,dz:.56,w:1.08,d:.32},
    {name:"扶手椅座面",h:.86,dx:.065,dz:0,w:.85,d:.84},
  ];
}
/* 沙發支撐面（局部座標：u 長邊、v 深，靠背在 +v；rot0 靠背朝 +z） */
function sofaSpecs(length){
  const arm=length/2-.22, seatW=length>3.6?1.5:1.15, seatOff=length*.215;
  return [
    {name:"沙發靠背",h:1.42,dx:0,dz:.6,w:length,d:.38},
    {name:"沙發扶手",h:1.12,dx:-arm,dz:0,w:.44,d:1.3},
    {name:"沙發扶手",h:1.12,dx:arm,dz:0,w:.44,d:1.3},
    {name:"沙發座面",h:.9,dx:-seatOff,dz:-.075,w:seatW,d:1.05},
    {name:"沙發座面",h:.9,dx:seatOff,dz:-.075,w:seatW,d:1.05},
  ];
}
/* plants / poufs / floor lamps: one list drives the pot-rim surface,
   the solid collider and the drawing, so they can never drift apart */
const HALL_PLANTS=[
  {x:-7.85,z:-7.85,scale:1.15,pot:"#e08a5f",rimH:.6,rimR:.26,solidH:1.35,solidR:.45},
  {x:-7.8,z:7.8,scale:1.25,pot:"#f2e3c2",rimH:.65,rimR:.28,solidH:1.4,solidR:.47},
  {x:-2.7,z:-8.0,scale:1.0,pot:"#e08a5f",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:-7.85,z:1.85,scale:.95,pot:"#9dbb8f",rimH:.5,rimR:.23,solidH:1.25,solidR:.4},
  {x:7.9,z:-6.55,scale:1.05,pot:"#e08a5f",rimH:.55,rimR:.25,solidH:1.35,solidR:.44},
  {x:7.85,z:-3.35,scale:1.0,pot:"#f2e3c2",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:7.8,z:4.9,scale:1.0,pot:"#9dbb8f",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:3.45,z:7.75,scale:.95,pot:"#e08a5f",rimH:.5,rimR:.23,solidH:1.25,solidR:.4},
  {x:7.85,z:7.75,scale:1.1,pot:"#9dbb8f",rimH:.57,rimR:.26,solidH:1.35,solidR:.45},
];
const HALL_POUFS=[
  {x:-4.9,z:4.9,color:"#f0a8bc"},
  {x:-1.35,z:6.9,color:"#8fc7dd"},
  {x:5.05,z:4.85,color:"#c9bce8"},
  {x:6.85,z:6.05,color:"#eec25e"},
];
const HALL_LAMPS=[
  {x:5.12,z:-7.72,phase:0},
  {x:-6.85,z:-1.55,phase:2.1},
  {x:5.05,z:0.55,phase:4.2},
];
/* stools around the communal long table */
const HALL_STOOLS=[[-1.9,-1.5],[-0.8,-1.5],[0.3,-1.5],[-2.15,-3.9],[0.55,-3.9]];
/* 大廳家具清單：位置／尺寸／支撐高度與改版前完全相同，
   只是改成資料驅動＋日系咖啡館多色配色。rot：扶手椅面向
   +x=0、-x=2；沙發靠背朝 +z=0、-z=2。 */
const HALL_ITEMS=[
  {id:"bookshelf",kind:"bookshelf",svg:"bookshelf",f2:"F06",x:-8.13,z:-2.7,w:.7,d:3.2,h:3.15,rot:0,
   material:"wood",color:"#c98a4b",
   surfaces:[{name:"書櫃頂部",h:3.15}]},
  {id:"record-cabinet",kind:"recordCabinet",svg:"record-cabinet",f2:"F25",f2flip:true,f2scale:1.1,x:-4.6,z:-8.13,w:1.9,d:.75,h:.82,rot:0,
   material:"wood",color:"#d29a58",
   surfaces:[{name:"唱片櫃",h:.82}]},
  {id:"sofa-main",kind:"sofa",svg:"img-sofa",f2:"F01",f2flip:true,f2rot:2,x:2.8,z:-7.68,w:3.95,d:1.65,h:1.42,rot:2,baseRot:2,baseFlip:true,
   material:"fabric",colors:{body:"#71b886",cushion:"#a2d8ae"},
   pillows:["#fff3d6","#f79c42"],withBook:true,surfaces:sofaSpecs(3.95)},
  {id:"armchair-reading",kind:"armchair",svg:"armchair-lavender",f2:"F02",x:-6.65,z:-0.2,w:1.44,d:1.44,h:1.3,rot:0,
   material:"fabric",colors:{body:"#8fbf97",cushion:"#b7dcbc",back:"#cde9d0"},
   feet:"wood",surfaces:armchairSpecs()},
  {id:"coffee-main",kind:"coffeeTable",svg:"img-table",f2:"F03",f2flip:true,f2scale:1.05,x:2.8,z:-5.95,w:2.35,d:1.45,h:.64,rot:0,baseRot:0,
   variant:"wood",phase:.71,surfaces:[{name:"茶几",h:.64}]},
  {id:"tv-console",kind:"tvConsole",svg:"tv-console",f2:"F05",f2scale:1.42,x:-8.13,z:4.7,w:.7,d:2.9,h:.6,rot:0,
   material:"wood",color:"#c98a4b",
   surfaces:[{name:"電視櫃",h:.6}],
   extraSolids:[
     {name:"喇叭",h:1.12,dx:0,dz:-1.18,w:.58,d:.4},
     {name:"喇叭",h:1.12,dx:0,dz:1.18,w:.58,d:.4}]},
  {id:"side-stool-teapot",kind:"sideStool",svg:"side-stool",f2:"F12",f2scale:1.1,x:-7.65,z:-5.9,w:.72,d:.72,h:.64,rot:0,
   surfaces:[{name:"邊几",shape:"disc",h:.64,r:.36}]},
  {id:"side-table-sofa",kind:"sideTable",svg:"side-table-glass",f2:"F12",f2flip:true,f2scale:1.05,x:0.25,z:-6.7,w:.68,d:.68,h:.6,rot:0,
   variant:"glass",surfaces:[{name:"邊桌",shape:"disc",h:.6,r:.34}]},
  {id:"long-table",kind:"longTable",svg:"long-table",f2:"F04",f2flip:true,x:-0.8,z:-2.6,w:3.4,d:1.05,h:.95,rot:0,
   surfaces:[{name:"長桌",h:.95}]},
  ...HALL_STOOLS.map(([x,z],i)=>({
    id:"stool-"+i,kind:"stool",x,z,w:.64,d:.64,h:.58,rot:0,f2:"F13",f2scale:.85,
    svg:["stool-pink","stool-blue","stool-mustard","stool-sage","stool-lavender"][i],
    color:["#f0a8bc","#8fc7dd","#eec25e","#a8d8b8","#c9bce8"][i],
    surfaces:[{name:"吧凳",shape:"disc",h:.58,r:.32}]})),
  {id:"low-shelf",kind:"lowShelf",svg:"low-shelf",f2:"F24",f2flip:true,f2scale:1.05,x:6.55,z:-8.13,w:2.2,d:.75,h:1.18,rot:0,
   material:"wood",color:"#d29a58",
   surfaces:[{name:"矮書架",h:1.18}]},
  {id:"armchair-pair-a",kind:"armchair",svg:"img-chair",f2:"F02",x:3.45,z:2.35,w:1.44,d:1.44,h:1.3,rot:0,baseRot:0,
   material:"fabric",colors:{body:"#f49a4e",cushion:"#ffb37a",back:"#ffc493"},
   surfaces:armchairSpecs()},
  {id:"armchair-pair-b",kind:"armchair",svg:"img-chair",f2:"F02",f2flip:true,f2rot:2,x:6.65,z:2.35,w:1.44,d:1.44,h:1.3,rot:2,baseRot:2,baseFlip:true,
   material:"fabric",colors:{body:"#f29a3e",cushion:"#ffb35c",back:"#ffc987"},
   feet:"wood",armTop:"#c99a63",surfaces:armchairSpecs()},
  {id:"round-table",kind:"roundTable",svg:"round-table-glass",f2:"F21",x:5.05,z:2.35,w:1.16,d:1.16,h:.62,rot:0,
   variant:"glass",surfaces:[{name:"圓茶几",shape:"disc",h:.62,r:.58}]},
  {id:"loveseat",kind:"sofa",svg:"sofa-pink",f2:"F18",f2flip:true,x:1.15,z:7.55,w:3.2,d:1.65,h:1.42,rot:0,
   material:"fabric",colors:{body:"#dd9268",cushion:"#eda87e"},
   pillows:["#fff3d6","#8fc7a8"],withBook:false,surfaces:sofaSpecs(3.2)},
  {id:"coffee-front",kind:"coffeeTable",svg:"coffee-glass",f2:"F03",f2flip:true,x:1.15,z:5.95,w:2.0,d:1.3,h:.64,rot:0,
   variant:"glass",phase:.29,surfaces:[{name:"茶几",h:.64}]},
  ...HALL_POUFS.map((pf,i)=>({
    id:"pouf-"+i,kind:"pouf",x:pf.x,z:pf.z,w:.76,d:.76,h:.42,rot:0,color:pf.color,f2:"F14",f2scale:.9,
    svg:["pouf-pink","pouf-blue","pouf-lavender","pouf-mustard"][i],
    surfaces:[{name:"坐墩",shape:"disc",h:.42,r:.38}]})),
  ...HALL_PLANTS.map((pl,i)=>({
    id:"plant-"+i,kind:"plant",x:pl.x,z:pl.z,scale:pl.scale,pot:pl.pot,rot:0,f2:"F15",
    svg:{"#e08a5f":"plant-pink","#f2e3c2":"plant-blue","#9dbb8f":"plant-lavender"}[pl.pot],
    surfaces:[{name:"盆栽盆緣",shape:"disc",h:pl.rimH,r:pl.rimR}],
    extraSolids:[{name:"盆栽",shape:"disc",h:pl.solidH,r:pl.solidR}]})),
  ...HALL_LAMPS.map((l,i)=>({
    id:"lamp-"+i,kind:"floorLamp",x:l.x,z:l.z,phase:l.phase,rot:0,svg:"floor-lamp",f2:"F16",f2scale:.95,surfaces:[],
    extraSolids:[{name:"落地燈",shape:"disc",h:1.9,r:.26}]})),
];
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
function box(x,z,w,d,h,top,left,right,y0){
  y0=y0||0;
  const A=P(x-w/2,y0+h,z-d/2),B=P(x+w/2,y0+h,z-d/2),C=P(x+w/2,y0+h,z+d/2),D=P(x-w/2,y0+h,z+d/2);
  const Cb=P(x+w/2,y0,z+d/2),Db=P(x-w/2,y0,z+d/2),Bb=P(x+w/2,y0,z-d/2);
  poly([D,C,Cb,Db],left); poly([B,C,Cb,Bb],right); poly([A,B,C,D],top);
  ctx.beginPath();
  [A,B,C,D].forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath();
  ctx.strokeStyle="rgba(82,52,30,.42)";
  ctx.lineWidth=Math.max(1.1,S*.026); ctx.lineJoin="round"; ctx.stroke();
  seg(C[0],C[1],Cb[0],Cb[1],Math.max(1.1,S*.026),"rgba(82,52,30,.36)");
}
/* flat contact shadow on the floor under a rectangular footprint:
   grounds the piece so it never reads as floating or pasted on */
function groundShadow(x,z,w,d){
  const e=.09;
  poly([P(x-w/2-e,0,z-d/2-e),P(x+w/2+e,0,z-d/2-e),
        P(x+w/2+e+.05,0,z+d/2+e),P(x-w/2-e+.05,0,z+d/2+e)],
       "rgba(96,58,28,.22)");
}
/* ---- 材質系統（可擴充）----
   每種材質定義三個受光面的明暗係數與表面 finish，matBox 依此
   把一塊方塊畫成該材質：wood 木紋、fabric 布料車線、metal
   金屬高光、glass 半透明＋斜向反光、rattan 藤編織紋、ceramic
   陶瓷光澤、matte 素面。之後商城新增金屬椅／玻璃桌／藤編椅
   等，只要在家具資料選 material＋color 即可。 */
const CAFE={cream:"#f8ecd6",creamD:"#f0dcba",wood:"#c98a4b",
  woodD:"#9e6b34",pink:"#f2a0a8",pinkD:"#e58a96",blue:"#8fc7dd",
  blueD:"#6fa8bc",mustard:"#f0b84e",lavender:"#b7a6dd",
  sage:"#8fc79a",mint:"#71b886",orange:"#f49a4e",ink:"#54371f"};
function rgbaOf(hex,a){
  const n=parseInt(hex.slice(1),16);
  return "rgba("+(n>>16&255)+","+(n>>8&255)+","+(n&255)+","+a+")";
}
const MATERIALS={
  wood:   {top:1.09,left:.86,right:.96,finish:"grain"},
  fabric: {top:1.07,left:.87,right:.96,finish:"stitch"},
  metal:  {top:1.28,left:.68,right:1.04,finish:"spec"},
  glass:  {top:1.12,left:.92,right:1.02,finish:"reflect",alpha:.45},
  rattan: {top:1.1,left:.84,right:.95,finish:"weave"},
  ceramic:{top:1.12,left:.88,right:.98,finish:"gloss"},
  matte:  {top:1.06,left:.88,right:.97,finish:null},
};
function matFaceColors(base,mat){
  const m=MATERIALS[mat]||MATERIALS.matte;
  const c=f=>m.alpha?rgbaOf(shade(base,f).startsWith("#")?shade(base,f):base,m.alpha)
                     :shade(base,f);
  /* shade() 回傳 rgb() 字串，glass 需要 rgba：直接由 base 算 */
  const ca=f=>{ const n=parseInt(base.slice(1),16);
    const r=clamp(Math.round((n>>16&255)*f),0,255),
          g=clamp(Math.round((n>>8&255)*f),0,255),
          b=clamp(Math.round((n&255)*f),0,255);
    return "rgba("+r+","+g+","+b+","+(m.alpha||1)+")"; };
  return m.alpha?[ca(m.top),ca(m.left),ca(m.right)]
                :[shade(base,m.top),shade(base,m.left),shade(base,m.right)];
}
/* 材質方塊：同 box() 的等角幾何，顏色由材質推導，再疊 finish。
   opts.noFinish 可關閉表面紋理（小零件用）。 */
function matBox(x,z,w,d,h,base,mat,y0,opts){
  y0=y0||0;
  const m=MATERIALS[mat]||MATERIALS.matte;
  const [top,left,right]=matFaceColors(base,mat);
  box(x,z,w,d,h,top,left,right,y0);
  if(!m.finish||(opts&&opts.noFinish)||S<14) return;
  const A=P(x-w/2,y0+h,z-d/2),B=P(x+w/2,y0+h,z-d/2),
        C=P(x+w/2,y0+h,z+d/2),D=P(x-w/2,y0+h,z+d/2);
  const Cb=P(x+w/2,y0,z+d/2),Db=P(x-w/2,y0,z+d/2),Bb=P(x+w/2,y0,z-d/2);
  const clipFace=pts=>{ ctx.save(); ctx.beginPath();
    pts.forEach((q,i)=>i?ctx.lineTo(q[0],q[1]):ctx.moveTo(q[0],q[1]));
    ctx.closePath(); ctx.clip(); };
  const lerp=(a,b,t)=>[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  const line=(a,b,wd,col)=>seg(a[0],a[1],b[0],b[1],wd,col);
  if(m.finish==="grain"){
    /* 頂面木紋：沿 x 方向的細線；正面沿 z／x 方向的橫紋 */
    clipFace([A,B,C,D]);
    for(let i=1;i<=3;i++){ const t=i/4;
      line(lerp(A,D,t),lerp(B,C,t),Math.max(.8,S*.016),"rgba(150,105,55,.28)"); }
    ctx.restore();
    clipFace([D,C,Cb,Db]);
    for(let i=1;i<=2;i++){ const t=i/3;
      line(lerp(D,Db,t),lerp(C,Cb,t),Math.max(.8,S*.014),"rgba(150,105,55,.2)"); }
    ctx.restore();
  }else if(m.finish==="stitch"){
    /* 布料車線：正面近頂緣的虛線縫線 */
    ctx.save(); ctx.setLineDash([S*.07,S*.055]);
    const seam=(p1,p2)=>{ ctx.beginPath(); ctx.moveTo(p1[0],p1[1]);
      ctx.lineTo(p2[0],p2[1]); ctx.strokeStyle="rgba(255,255,255,.55)";
      ctx.lineWidth=Math.max(1,S*.02); ctx.stroke(); };
    seam(lerp(D,Db,.16),lerp(C,Cb,.16));
    seam(lerp(B,Bb,.16),lerp(C,Cb,.16));
    ctx.restore();
  }else if(m.finish==="spec"){
    /* 金屬高光：正面斜向亮帶＋頂緣銳利亮線 */
    clipFace([D,C,Cb,Db]);
    const g1=ctx.createLinearGradient(D[0],D[1],C[0],Cb[1]);
    g1.addColorStop(0,"rgba(255,255,255,0)");
    g1.addColorStop(.38,"rgba(255,255,255,.5)");
    g1.addColorStop(.55,"rgba(255,255,255,.08)");
    g1.addColorStop(1,"rgba(255,255,255,.3)");
    ctx.fillStyle=g1; ctx.fillRect(Math.min(D[0],Cb[0])-2,D[1]-2,
      Math.abs(C[0]-D[0])+4,Math.abs(Cb[1]-D[1])+4);
    ctx.restore();
    clipFace([B,C,Cb,Bb]);
    const g2=ctx.createLinearGradient(B[0],B[1],C[0],Cb[1]);
    g2.addColorStop(0,"rgba(255,255,255,.42)");
    g2.addColorStop(.5,"rgba(255,255,255,.05)");
    g2.addColorStop(1,"rgba(255,255,255,.22)");
    ctx.fillStyle=g2; ctx.fillRect(Math.min(B[0],Cb[0])-2,B[1]-2,
      Math.abs(C[0]-B[0])+4,Math.abs(Cb[1]-B[1])+4);
    ctx.restore();
    line(D,C,Math.max(1.2,S*.03),"rgba(255,255,255,.75)");
    line(B,C,Math.max(1.2,S*.03),"rgba(255,255,255,.6)");
  }else if(m.finish==="reflect"){
    /* 玻璃反光：頂面與正面各一道斜向亮帶，邊緣高光 */
    clipFace([A,B,C,D]);
    poly([lerp(A,B,.18),lerp(A,B,.42),lerp(D,C,.62),lerp(D,C,.38)],
      "rgba(255,255,255,.34)");
    poly([lerp(A,B,.55),lerp(A,B,.66),lerp(D,C,.86),lerp(D,C,.75)],
      "rgba(255,255,255,.2)");
    ctx.restore();
    clipFace([D,C,Cb,Db]);
    poly([lerp(D,C,.15),lerp(D,C,.4),lerp(Db,Cb,.6),lerp(Db,Cb,.35)],
      "rgba(255,255,255,.26)");
    ctx.restore();
    line(D,C,Math.max(1.2,S*.032),"rgba(255,255,255,.85)");
    line(B,C,Math.max(1.2,S*.032),"rgba(255,255,255,.7)");
    line(C,Cb,Math.max(1,S*.026),"rgba(255,255,255,.55)");
  }else if(m.finish==="weave"){
    /* 藤編織紋：正面雙向交叉細線 */
    const weaveFace=(p1,p2,p3,p4)=>{
      clipFace([p1,p2,p3,p4]);
      const n=Math.max(3,Math.round(Math.hypot(p2[0]-p1[0],p2[1]-p1[1])/(S*.16)));
      for(let i=1;i<n;i++){ const t=i/n;
        line(lerp(p1,p2,t),lerp(p4,p3,t),Math.max(.8,S*.015),"rgba(140,95,45,.32)"); }
      const m2=Math.max(2,Math.round(Math.hypot(p4[0]-p1[0],p4[1]-p1[1])/(S*.16)));
      for(let i=1;i<m2;i++){ const t=i/m2;
        line(lerp(p1,p4,t),lerp(p2,p3,t),Math.max(.8,S*.015),"rgba(140,95,45,.26)"); }
      ctx.restore();
    };
    weaveFace(D,C,Cb,Db); weaveFace(B,C,Cb,Bb);
  }else if(m.finish==="gloss"){
    clipFace([A,B,C,D]);
    const c0=lerp(lerp(A,B,.35),lerp(D,C,.35),.4);
    ell(c0[0],c0[1],S*.16,S*.07,-.5,"rgba(255,255,255,.4)");
    ctx.restore();
  }
}
/* 家具局部座標方塊：(u,v) 中心、(du,dv) 尺寸，依 rot 旋轉後
   畫成世界座標的 matBox。所有方向性家具（椅／沙發／床／桌）
   都用它組裝，整件插圖＋四方向旋轉共用同一份畫法。 */
function localBox(cx,cz,rot,u,v,du,dv,h,base,mat,y0,opts){
  const [dx,dz]=rotOffset(u,v,rot);
  const [w,d]=rotSize(du,dv,rot);
  matBox(cx+dx,cz+dz,w,d,h,base,mat,y0,opts);
}
function localPoint(cx,cz,rot,u,v,y){
  const [dx,dz]=rotOffset(u,v,rot);
  return P(cx+dx,y||0,cz+dz);
}
/* draw in wall-plane coords: u along wall, v = height above y0.
   Left wall faces +x (u = z-z0), right wall faces +z (u = x-x0). */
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
/* 雙色牆紙（上下分段）：上段牆紙花色 tex、下段護牆板＋
   腰線，兩面牆各一種（照圖鑑試擺預設）：
   大廳 左 F61 鼠尾草綠＋象牙白／右 F51 米白條紋＋鼠尾草；
   個人房 左 F62 霧藍＋象牙白／右 F53 小花＋陶土粉。 */
const WALL_SCHEMES={
  hall:{left:{tex:"F49",base:"#b7c4a8",lower:"#f3efe4",line:"#cfc6b2"},
        right:{tex:"F51",base:"#efe8d8",lower:"#cfd8c2",line:"#a3b18c"}},
  room:{left:{tex:"F50",base:"#b9cdd6",lower:"#f3efe4",line:"#cfc6b2"},
        right:{tex:"F53",base:"#f3e9d8",lower:"#e8cdbd",line:"#c9a184"}},
};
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
  drawCeilingDecor();
}
/* 拱形大玻璃窗（參考圖招牌）：白天藍天白雲＋城市天際線＋
   綠樹前景，木窗框＋深棕描邊，窗簾奶油色。在 wallL/wallR
   座標裡畫（u 沿牆、v 高度），W 寬、H 高（含拱頂）。 */
function drawArchedWindow(W,H,seed,curtainCol){
  const R=W/2, springY=H-R;               /* 拱起點高度 */
  const archPath=(inset)=>{
    const w=W-inset*2, r=w/2, sy=springY;
    ctx.beginPath();
    ctx.moveTo(inset,0); ctx.lineTo(inset,sy);
    ctx.arc(inset+r,sy,r,Math.PI,0,true);
    ctx.lineTo(inset+w,0); ctx.closePath();
  };
  /* 外框：木色厚框＋深棕描邊 */
  archPath(-.09); ctx.fillStyle="#c98a4b"; ctx.fill();
  ctx.strokeStyle="rgba(82,52,30,.65)"; ctx.lineWidth=.045; ctx.stroke();
  archPath(-.02); ctx.fillStyle="#f8ecd6"; ctx.fill();
  ctx.save(); archPath(.05); ctx.clip();
  /* 天空漸層＋太陽光暈 */
  const sky=ctx.createLinearGradient(0,H,0,0);
  sky.addColorStop(0,"#7ec3ee"); sky.addColorStop(.55,"#a8d8f5");
  sky.addColorStop(1,"#d8eefb");
  ctx.fillStyle=sky; ctx.fillRect(0,0,W,H);
  const sunX=W*.72, sunY=H*.82;
  const sg=ctx.createRadialGradient(sunX,sunY,.05,sunX,sunY,1.5);
  sg.addColorStop(0,"rgba(255,246,200,.95)"); sg.addColorStop(1,"rgba(255,246,200,0)");
  ctx.fillStyle=sg; ctx.fillRect(0,0,W,H);
  wcirc(sunX,sunY,.17,"#fff6d8");
  /* 漂移白雲 */
  ctx.fillStyle="rgba(255,255,255,.92)";
  for(let i=0;i<4;i++){
    const cx=((ambientT*(.03+i*.011)+i*1.7+seed)%(W+1.8))-.9;
    const cy=H*(.66+i*.09);
    [[0,0,.4,.15],[.3,.05,.3,.12],[-.3,.04,.28,.11],[.08,.1,.26,.12]]
    .forEach(([dx,dy,rx,ry])=>{
      ctx.beginPath(); ctx.ellipse(cx+dx,cy+dy,rx,ry,0,0,Math.PI*2); ctx.fill(); });
  }
  /* 遠山＋城市天際線（藍灰剪影，窗格亮點） */
  ctx.fillStyle="rgba(140,175,205,.55)";
  ctx.beginPath(); ctx.moveTo(0,H*.34);
  ctx.quadraticCurveTo(W*.3,H*.5,W*.55,H*.36);
  ctx.quadraticCurveTo(W*.8,H*.48,W,H*.38);
  ctx.lineTo(W,0); ctx.lineTo(0,0); ctx.closePath(); ctx.fill();
  _seed=seed*100+7;
  const towers=[];
  let tx=-.1;
  while(tx<W){ const tw=.22+srand()*.34, th=H*(.3+srand()*.34);
    towers.push([tx,tw,th]); tx+=tw+.04+srand()*.08; }
  towers.forEach(([x,w,h],i)=>{
    ctx.fillStyle=i%2?"#7d9db8":"#93b2c9";
    ctx.fillRect(x,0,w,h);
    ctx.fillStyle="rgba(255,255,255,.75)";
    for(let wy=.14;wy<h-.12;wy+=.17)
      for(let wx=x+.05;wx<x+w-.06;wx+=.11)
        if(srand()<.55) ctx.fillRect(wx,wy,.045,.07);
  });
  /* 前景樓群（深一階、屋頂水塔與亮窗） */
  _seed=seed*100+53;
  let fx=-.15;
  while(fx<W){ const fw=.4+srand()*.4, fh=H*(.16+srand()*.16);
    ctx.fillStyle=srand()<.5?"#6d93b5":"#7fa5c2";
    ctx.fillRect(fx,0,fw,fh);
    ctx.fillStyle="rgba(90,120,150,.9)"; ctx.fillRect(fx-.02,fh,fw+.04,.045);
    if(srand()<.5){ ctx.fillStyle="#8a6a4a";
      ctx.fillRect(fx+fw*.35,fh+.04,fw*.3,.14);
      ctx.beginPath(); ctx.moveTo(fx+fw*.3,fh+.18);
      ctx.lineTo(fx+fw*.5,fh+.3); ctx.lineTo(fx+fw*.7,fh+.18);
      ctx.closePath(); ctx.fill(); }
    ctx.fillStyle="rgba(255,246,200,.9)";
    for(let wy=.1;wy<fh-.08;wy+=.15)
      for(let wx=fx+.06;wx<fx+fw-.07;wx+=.13)
        if(srand()<.5) ctx.fillRect(wx,wy,.055,.08);
    fx+=fw+.06+srand()*.1; }
  /* 飛鳥 */
  ctx.strokeStyle="rgba(70,95,120,.75)"; ctx.lineWidth=.028; ctx.lineCap="round";
  for(let i=0;i<3;i++){
    const bx=W*(.24+i*.17)+Math.sin(ambientT*.5+i)*.05, by=H*(.74-i*.05);
    const flap=Math.sin(ambientT*4+i*2)*.025;
    ctx.beginPath(); ctx.arc(bx-.07,by+flap,.07,Math.PI*1.15,Math.PI*1.85); ctx.stroke();
    ctx.beginPath(); ctx.arc(bx+.07,by+flap,.07,Math.PI*1.15,Math.PI*1.85); ctx.stroke();
  }
  /* 近景綠樹冠（底部一排圓潤樹叢） */
  _seed=seed*100+31;
  for(let x=-.15;x<W+.2;x+=.3){
    const r=.2+srand()*.14, y=.1+srand()*.14;
    wcirc(x,y,r,srand()<.5?"#4c9259":"#5da868");
    wcirc(x-r*.4,y+r*.45,r*.55,"#6fb87e");
    wcirc(x+r*.35,y+r*.55,r*.42,"#7cc78d");
    wcirc(x-r*.3,y+r*.75,r*.3,"rgba(255,255,220,.35)");
  }
  ctx.fillStyle="#4c9259"; ctx.fillRect(0,0,W,.1);
  /* 玻璃反光斜帶 */
  ctx.fillStyle="rgba(255,255,255,.20)";
  ctx.beginPath(); ctx.moveTo(W*.16,H); ctx.lineTo(W*.4,H);
  ctx.lineTo(W*.14,0); ctx.lineTo(-.05,0); ctx.closePath(); ctx.fill();
  ctx.fillStyle="rgba(255,255,255,.12)";
  ctx.beginPath(); ctx.moveTo(W*.52,H); ctx.lineTo(W*.64,H);
  ctx.lineTo(W*.4,0); ctx.lineTo(W*.3,0); ctx.closePath(); ctx.fill();
  ctx.restore();
  /* 窗櫺：兩直櫺＋拱心放射櫺＋橫櫺，奶油木色深棕邊 */
  ctx.strokeStyle="#f3e2c2"; ctx.lineCap="round";
  [W/3,2*W/3].forEach(u=>{
    ctx.lineWidth=.075; ctx.beginPath();
    ctx.moveTo(u,0); ctx.lineTo(u,springY+R*.82); ctx.stroke();
  });
  ctx.lineWidth=.07; ctx.beginPath();
  ctx.moveTo(.05,springY); ctx.lineTo(W-.05,springY); ctx.stroke();
  ctx.lineWidth=.06;
  [.35,.65].forEach(t=>{
    const a=Math.PI*(1-t);
    ctx.beginPath(); ctx.moveTo(R,springY);
    ctx.lineTo(R+Math.cos(a)*(R-.06),springY+Math.sin(a)*(R-.06)); ctx.stroke();
  });
  archPath(.05); ctx.strokeStyle="rgba(82,52,30,.55)";
  ctx.lineWidth=.04; ctx.stroke();
  /* 奶油窗簾：兩側垂落、波浪下襬、綁帶 */
  [[-.14,0],[W-.22,2.4]].forEach(([u,ph])=>{
    const sway=Math.sin(ambientT*1.05+ph)*.035;
    ctx.beginPath();
    ctx.moveTo(u,H-.28); ctx.lineTo(u+.36,H-.28);
    ctx.quadraticCurveTo(u+.34+sway,H*.45,u+.3+sway*1.6,-.05);
    ctx.quadraticCurveTo(u+.18+sway*1.6,.06,u+.05+sway*1.6,-.05);
    ctx.quadraticCurveTo(u+.02+sway,H*.45,u,H-.28);
    ctx.closePath(); ctx.fillStyle=curtainCol; ctx.fill();
    ctx.strokeStyle="rgba(82,52,30,.35)"; ctx.lineWidth=.03; ctx.stroke();
    ctx.strokeStyle="rgba(160,120,80,.4)"; ctx.lineWidth=.045;
    ctx.beginPath(); ctx.moveTo(u+.12,H-.3);
    ctx.quadraticCurveTo(u+.12+sway,H*.45,u+.14+sway*1.6,0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(u+.25,H-.3);
    ctx.quadraticCurveTo(u+.25+sway,H*.45,u+.24+sway*1.6,0); ctx.stroke();
    wrect(u+.02,H*.34,.32,.07,"#c98a4b",.03);   /* 綁帶 */
  });
  /* 窗框木紋＋內側高光 bevel */
  ctx.strokeStyle="rgba(122,79,36,.45)"; ctx.lineWidth=.025;
  [.12,W-.12].forEach(u=>{
    ctx.beginPath(); ctx.moveTo(u,.1);
    ctx.quadraticCurveTo(u+.03,H*.5,u,springY); ctx.stroke(); });
  archPath(.11); ctx.strokeStyle="rgba(255,240,210,.7)";
  ctx.lineWidth=.035; ctx.stroke();
  /* 窗台＋小盆栽 */
  wrect(-.16,-.1,W+.32,.1,"#c98a4b",.03);
  ctx.strokeStyle="rgba(82,52,30,.45)"; ctx.lineWidth=.03;
  ctx.beginPath(); ctx.roundRect(-.16,-.1,W+.32,.1,.03); ctx.stroke();
  const sway=Math.sin(ambientT*1.6+1)*.018;
  wrect(W-.85,-.02,.26,.18,"#e08a5f",.03);
  wcirc(W-.72+sway,.26,.13,"#3d8a52"); wcirc(W-.84+sway,.34,.09,"#55a868");
  wcirc(W-.6+sway,.35,.09,"#55a868"); wcirc(W-.72+sway,.4,.08,"#6fb87e");
}
function drawWallDecor(){
  // ---- clock on left wall (front, above TV): hands show the real time ----
  wallL(-8.54,2.85,3.05,()=>{
    wcirc(0,0,.4,"#9e6b34"); wcirc(0,0,.35,"#fffaf0");
    for(let i=0;i<12;i++){ const a=i/12*Math.PI*2;
      wcirc(Math.sin(a)*.29,Math.cos(a)*.29,i%3?.016:.026,"#5a4632"); }
    const now=new Date();
    const sec=now.getSeconds()+(reducedMotion?0:now.getMilliseconds()/1000);
    const min=now.getMinutes()+sec/60, hr=(now.getHours()%12)+min/60;
    const hand=(ang,len,w,col)=>{ ctx.strokeStyle=col; ctx.lineWidth=w; ctx.lineCap="round";
      ctx.beginPath(); ctx.moveTo(0,0);
      ctx.lineTo(Math.sin(ang)*len,Math.cos(ang)*len); ctx.stroke(); };
    hand(hr/12*Math.PI*2,.18,.04,"#33413d");
    hand(min/60*Math.PI*2,.27,.03,"#33413d");
    hand(sec/60*Math.PI*2,.3,.012,"#e2607a");
    wcirc(0,0,.035,"#e2607a");
  });
  /* 電視已由 F05 電視櫃（含電視）本體承載，牆面不再另掛 */
  // ---- 右牆：F54 畫框（山景）＋F57 壁掛層板 ----
  drawWallF2("R",-7.45,2.05,1.5,1.15,"F54");
  drawWallF2("R",-5.55,1.9,1.9,1.25,"F57");
  // ---- 拱形大窗（右牆）：藍天白雲＋城市＋綠樹，沙發靠窗 ----
  wallR(-8.52,0.72,1.05,()=>{ drawArchedWindow(4.15,3.0,3,"#eef0e4"); });
  // ---- notice board on the left wall (public hall, not a bedroom) ----
  wallL(-8.52,0.65,1.72,()=>{
    wrect(-.06,-.06,2.12,1.47,"#a9763e",.04);
    wrect(0,0,2.0,1.35,"#d9b380",.03);
    wrect(.12,1.08,1.76,.18,"#6fa8bc",.03);
    wrect(.24,1.14,.5,.06,"rgba(255,255,255,.85)",.02);
    wrect(.86,1.14,.34,.06,"rgba(255,255,255,.55)",.02);
    const notes=[[.14,.58,.42,.4,"#fffaf0"],[.66,.62,.38,.36,"#f8c9d4"],
      [1.14,.56,.44,.42,"#cfe8f5"],[1.66,.64,.26,.34,"#fde9a8"],
      [.2,.12,.36,.36,"#d8efd2"],[.68,.1,.44,.4,"#fffaf0"],
      [1.24,.14,.34,.34,"#f7d9b8"],[1.68,.12,.24,.38,"#e3dcf7"]];
    notes.forEach(([u,v,w,h,col],i)=>{
      const sway=Math.sin(ambientT*1.3+i*1.7)*.006;
      ctx.save(); ctx.translate(u+w/2,v+h); ctx.rotate(sway+(i%3-1)*.025);
      wrect(-w/2,-h,w,h,col,.015);
      wrect(-w/2+.05,-h+.07,w-.1,.035,"rgba(90,70,50,.45)",.01);
      wrect(-w/2+.05,-h+.16,w-.16,.03,"rgba(90,70,50,.3)",.01);
      wrect(-w/2+.05,-h+.24,w-.22,.03,"rgba(90,70,50,.3)",.01);
      ctx.restore();
      wcirc(u+w/2,v+h+.015,.028,i%2?"#e2607a":"#eec25e");
    });
  });
  // ---- 右牆窗與矮櫃之間：F55 畫框（抽象）；矮櫃上方 F57 層板 ----
  drawWallF2("R",4.95,2.5,1.05,.9,"F55");
  drawWallF2("R",5.9,1.9,1.9,1.25,"F57");
  // ---- 左牆後段：F59 掛毯 ----
  drawWallF2("L",-7.85,1.8,1.55,2.05,"F59");
}
/* Ceiling decor (option D), kept sparse for the bigger hall: woven
   rattan pendants with a warm breathing glow, glass terrarium
   globes and short trailing vines along both walls, plus two
   pendants over the communal long table. Heights,
   spacing and sizes are deliberately irregular (no even row, plenty
   of empty wall between pieces). Everything hangs in front of the
   wall but is drawn with the walls — before furniture, characters and
   the HTML labels — so it never covers people, chat bubbles or UI.
   Each piece sways a couple of degrees around its cord anchor
   (ambientT freezes under reduced motion, so the sway stops too). */
function drawCeilingDecor(){
  const sway=(ph,amp)=>Math.sin(ambientT*.72+ph)*(amp||.035);
  const cord=(len)=>{
    seg(0,0,0,len,Math.max(1.2,S*.026),"rgba(96,68,40,.75)");
    circ(0,0,Math.max(2,S*.05),"#9e6b34");
  };
  const pendant=(x,z,drop,ph,scale)=>{
    const [ax,ay]=P(x,4.55,z);
    ctx.save(); ctx.translate(ax,ay); ctx.rotate(sway(ph));
    const u=S*(scale||1), top=drop*S, breathe=.5+.5*Math.sin(ambientT*.85+ph*2.1);
    /* warm halo + soft cone of light under the shade */
    const gr=u*(1.45+.22*breathe);
    const g=ctx.createRadialGradient(0,top+.42*u,2,0,top+.42*u,gr);
    g.addColorStop(0,"rgba(255,205,125,"+(.34+.2*breathe)+")");
    g.addColorStop(1,"rgba(255,205,125,0)");
    ctx.fillStyle=g; ctx.fillRect(-gr,top+.42*u-gr,gr*2,gr*2);
    const cone=ctx.createLinearGradient(0,top+.6*u,0,top+1.85*u);
    cone.addColorStop(0,"rgba(255,214,150,"+(.16+.07*breathe)+")");
    cone.addColorStop(1,"rgba(255,214,150,0)");
    poly([[-.5*u,top+.62*u],[.5*u,top+.62*u],[.95*u,top+1.85*u],[-.95*u,top+1.85*u]],cone);
    cord(top);
    rrect(-.085*u,top-.02*u,.17*u,.16*u,.05*u,"#c98a4b");   /* brass socket */
    /* woven rattan bell shade */
    const shadePath=()=>{
      ctx.beginPath();
      ctx.moveTo(-.1*u,top+.1*u);
      ctx.bezierCurveTo(-.42*u,top+.16*u,-.56*u,top+.42*u,-.57*u,top+.66*u);
      ctx.quadraticCurveTo(0,top+.82*u,.57*u,top+.66*u);
      ctx.bezierCurveTo(.56*u,top+.42*u,.42*u,top+.16*u,.1*u,top+.1*u);
      ctx.closePath();
    };
    const sg=ctx.createLinearGradient(-.57*u,top,.57*u,top+.8*u);
    sg.addColorStop(0,"#eebd7d"); sg.addColorStop(.55,"#dda253"); sg.addColorStop(1,"#c07f36");
    shadePath(); ctx.fillStyle=sg; ctx.fill();
    ctx.save(); shadePath(); ctx.clip();
    ctx.lineCap="round";
    /* horizontal weave bands */
    ctx.strokeStyle="rgba(160,115,65,.42)";
    [[.24,.4],[.38,.5],[.52,.55],[.65,.57]].forEach(([dy,rx])=>{
      ctx.lineWidth=Math.max(1,S*.03);
      ctx.beginPath(); ctx.ellipse(0,top+dy*u,rx*u,.13*u,0,Math.PI*.08,Math.PI*.92); ctx.stroke();
    });
    /* vertical ribs fanning from the socket to the rim */
    ctx.strokeStyle="rgba(110,64,26,.55)";
    for(let i=-4;i<=4;i++){
      ctx.lineWidth=Math.max(1,S*(i===0?.034:.026));
      ctx.beginPath(); ctx.moveTo(i*.035*u,top+.1*u);
      ctx.quadraticCurveTo(i*.13*u,top+.4*u,i*.135*u,top+.72*u); ctx.stroke();
    }
    /* warm light spilling through the weave, lower centre */
    const ig=ctx.createRadialGradient(0,top+.62*u,1,0,top+.62*u,.52*u);
    ig.addColorStop(0,"rgba(255,240,200,"+(.75+.25*breathe)+")");
    ig.addColorStop(1,"rgba(255,240,200,0)");
    ctx.fillStyle=ig; ctx.fillRect(-.6*u,top+.05*u,1.2*u,.85*u);
    ctx.restore();
    shadePath(); ctx.strokeStyle="rgba(110,64,26,.65)";
    ctx.lineWidth=Math.max(1.2,S*.03); ctx.stroke();
    /* glowing bulb peeking under the rim */
    ell(0,top+.72*u,.34*u,.1*u,0,"rgba(255,233,184,.95)");
    circ(0,top+.7*u,.11*u*(0.94+0.1*breathe),"#fff3d0");
    ctx.restore();
  };
  const terrarium=(x,z,drop,ph,scale)=>{
    const [ax,ay]=P(x,4.55,z);
    ctx.save(); ctx.translate(ax,ay); ctx.rotate(sway(ph,.045));
    const u=S*(scale||1), cy=drop*S, r=.35*u;
    cord(cy-r*.92);
    rrect(-.07*u,cy-r*1.06,.14*u,.13*u,.04*u,"#c98a4b");
    ctx.save(); ctx.beginPath(); ctx.arc(0,cy,r*.94,0,Math.PI*2); ctx.clip();
    /* soil + pebbles inside the globe */
    ell(0,cy+r*.72,r*.86,r*.42,0,"#7a5230");
    ell(0,cy+r*.6,r*.8,r*.34,0,"#96683c");
    [[-.4,.78],[.05,.86],[.42,.76]].forEach(([dx,dy])=>
      ell(dx*r,cy+dy*r,.11*r,.07*r,0,"#d9c8a8"));
    /* succulent rosette */
    const leaf=(dx,dy,rot,len,col)=>ell(dx*r,cy+dy*r,.16*r,len*r,rot,col);
    leaf(-.34,.34,-.85,.42,"#4d9a63"); leaf(.34,.34,.85,.42,"#4d9a63");
    leaf(-.17,.2,-.42,.5,"#63b577");  leaf(.17,.2,.42,.5,"#63b577");
    leaf(0,.12,0,.55,"#7cc78d");
    leaf(-.08,.34,-.2,.34,"#8fd29c"); leaf(.08,.34,.2,.34,"#8fd29c");
    circ(0,cy+.3*r,.1*r,"#a5ddae");
    /* trailing sprig over the rim */
    seg(r*.55,cy+r*.45,r*.82,cy+r*.78,Math.max(1.2,S*.03),"#4d9a63");
    ell(r*.86,cy+r*.86,.1*r,.17*r,.5,"#63b577");
    ell(r*.68,cy+r*.66,.09*r,.15*r,-.4,"#7cc78d");
    ctx.restore();
    /* glass shell + highlight */
    circ(0,cy,r,"rgba(205,232,226,.26)");
    ctx.beginPath(); ctx.arc(0,cy,r,0,Math.PI*2);
    ctx.strokeStyle="rgba(110,155,148,.8)"; ctx.lineWidth=Math.max(1.4,S*.032); ctx.stroke();
    ctx.beginPath(); ctx.arc(0,cy,r*.8,Math.PI*1.08,Math.PI*1.52);
    ctx.strokeStyle="rgba(255,255,255,.9)"; ctx.lineWidth=Math.max(1.6,S*.045);
    ctx.lineCap="round"; ctx.stroke();
    circ(-r*.42,cy-r*.5,.09*r,"rgba(255,255,255,.85)");
    ctx.restore();
  };
  const vine=(x,z,len,ph)=>{
    const [ax,ay]=P(x,4.5,z);
    ctx.save(); ctx.translate(ax,ay); ctx.rotate(sway(ph,.028));
    const u=S;
    [[0,1,0],[-.17,.78,2.1],[.17,.86,4.2]].forEach(([off,lf,seed])=>{
      const L=len*lf*u, bend=Math.sin(ambientT*.9+ph+seed)*.05*u;
      ctx.beginPath(); ctx.moveTo(off*u,-.05*u);
      ctx.quadraticCurveTo((off+.06)*u+bend,L*.55,off*u+bend*1.7,L);
      ctx.strokeStyle="rgba(62,120,76,.85)";
      ctx.lineWidth=Math.max(1.2,S*.03); ctx.lineCap="round"; ctx.stroke();
      const n=Math.max(4,Math.round(len*lf*5));
      for(let i=0;i<=n;i++){
        const t=i/n, ly=-.02*u+t*L;
        const lx=off*u+bend*1.7*t*t+Math.sin(t*5.2+seed)*.045*u;
        const side=i%2?1:-1, sc=(0.75+0.45*Math.sin(t*Math.PI))*(1-t*.25);
        ell(lx+side*.11*u*sc,ly,.075*u*sc,.13*u*sc,side*.75,
            i%3===0?"#35784c":(i%3===1?"#4d9a63":"#6cb87a"));
      }
    });
    ctx.restore();
  };
  /* Irregular layout spread over the longer walls — uneven gaps,
     drop heights and sizes, still plenty of empty wall between.
     Left wall: big high pendant toward the back, a terrarium past
     the notice board, then a pendant over the TV wall. */
  pendant(-8.0,-5.75,.8,1.3,1.12);
  terrarium(-8.0,0.7,1.14,4.0,.8);
  vine(-8.0,2.2,.55,3.1);
  pendant(-8.0,5.2,.95,.6,.92);
  /* Right wall: small low pendant near the corner, big terrarium
     over the record cabinet, a vine, a pendant in front of the
     window, and a terrarium over the low shelf. */
  pendant(-6.3,-8.0,1.24,2.6,.85);
  terrarium(-2.2,-8.0,.64,3.6,1.08);
  vine(-7.55,-8.0,1.15,5.2);
  vine(0.1,-8.0,.52,5.2);
  pendant(3.1,-8.0,1.05,.9,.98);
  terrarium(6.4,-8.0,.82,1.8,.88);
  /* Two pendants over the communal long table. */
  pendant(-1.7,-2.6,1.18,2.2,.85);
  pendant(0.1,-2.6,1.18,4.6,.85);
  /* 吊掛盆栽（拱窗兩側，參考圖招牌綠植） */
  const planter=(x,z,drop,ph)=>{
    const [ax,ay]=P(x,4.55,z);
    ctx.save(); ctx.translate(ax,ay); ctx.rotate(sway(ph,.03));
    const u=S, top=drop*u;
    seg(0,0,-.3*u,top,Math.max(1.1,S*.022),"rgba(150,115,75,.85)");
    seg(0,0,.3*u,top,Math.max(1.1,S*.022),"rgba(150,115,75,.85)");
    seg(0,0,0,top,Math.max(1.1,S*.022),"rgba(150,115,75,.7)");
    circ(0,0,Math.max(2,S*.045),"#9e6b34");
    const pg=ctx.createLinearGradient(-.34*u,top,.34*u,top+.4*u);
    pg.addColorStop(0,"#e89a6a"); pg.addColorStop(1,"#c96f3f");
    poly([[-.34*u,top],[.34*u,top],[.25*u,top+.38*u],[-.25*u,top+.38*u]],pg);
    rrect(-.37*u,top-.07*u,.74*u,.11*u,.04*u,"#d97f4a");
    ell(0,top-.02*u,.3*u,.07*u,0,"#7a5a3c");
    for(let i=0;i<9;i++){
      const a=(i/8-.5)*2.2, lx=Math.sin(a)*.34*u,
            ly=top-.1*u-Math.cos(a)*.16*u;
      ell(lx,ly,.09*u,.15*u,a*.7,i%3?"#4d9a63":"#6cb87a");
    }
    [[-.3,1.15],[0,1.35],[.3,1.05]].forEach(([dx,len],i)=>{
      const bend=Math.sin(ambientT*.9+ph+i*2)*.05*u;
      ctx.beginPath(); ctx.moveTo(dx*u,top+.05*u);
      ctx.quadraticCurveTo(dx*u+bend,top+len*.6*u,dx*u+bend*1.6,top+len*u);
      ctx.strokeStyle="rgba(62,120,76,.85)";
      ctx.lineWidth=Math.max(1.1,S*.026); ctx.lineCap="round"; ctx.stroke();
      for(let j=1;j<=5;j++){
        const t=j/5;
        ell(dx*u+bend*1.6*t*t+(j%2?1:-1)*.09*u,top+(.1+len*t)*u,
            .06*u,.1*u,(j%2?1:-1)*.7,j%2?"#4d9a63":"#6cb87a");
      }
    });
    ctx.restore();
  };
  planter(0.35,-8.05,.95,1.1);
  planter(5.15,-8.05,1.2,3.4);
  planter(-8.05,-4.6,1.05,5.0);
}
/* 編織圖案地毯：奶油底＋雙邊框＋菱格紋章＋小花點＋短邊流蘇，
   照參考圖的地毯語言；大廳與個人房共用。 */
function drawWovenRug(x0,x1,z0,z1,seed){
  const pts=[P(x0,0,z0),P(x1,0,z0),P(x1,0,z1),P(x0,0,z1)];
  poly(pts,"#f7ecd4");
  ctx.save(); ctx.beginPath();
  pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  const band=(inset,col,wd)=>{
    ctx.beginPath();
    [P(x0+inset,0,z0+inset),P(x1-inset,0,z0+inset),
     P(x1-inset,0,z1-inset),P(x0+inset,0,z1-inset)]
      .forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
    ctx.closePath(); ctx.strokeStyle=col;
    ctx.lineWidth=Math.max(1.2,S*wd); ctx.stroke();
  };
  band(.14,"rgba(201,138,75,.75)",.045);
  band(.3,"rgba(143,199,154,.8)",.035);
  band(.42,"rgba(226,150,90,.55)",.025);
  const cols=["rgba(226,150,90,.85)","rgba(111,168,188,.85)",
              "rgba(143,199,154,.9)","rgba(240,184,78,.85)"];
  const nx=Math.max(2,Math.round((x1-x0)/1.15)),
        nz=Math.max(2,Math.round((z1-z0)/1.15));
  for(let i=0;i<nx;i++) for(let j=0;j<nz;j++){
    const cx=x0+(i+.5)*(x1-x0)/nx, cz=z0+(j+.5)*(z1-z0)/nz;
    const r=Math.min((x1-x0)/nx,(z1-z0)/nz)*.3;
    const dia=(rr,col)=>poly([P(cx-rr,0,cz),P(cx,0,cz-rr),
                              P(cx+rr,0,cz),P(cx,0,cz+rr)],col);
    dia(r,cols[(i+j)%4]); dia(r*.62,"#f7ecd4"); dia(r*.34,cols[(i+j+2)%4]);
    const [px,py]=P(cx,0,cz);
    circ(px,py,Math.max(1.4,S*.035),"rgba(90,56,38,.65)");
    [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>{
      const [qx,qy]=P(cx+a*r*1.25,0,cz+b*r*1.25);
      circ(qx,qy,Math.max(1,S*.026),cols[(i+j+1)%4]);
    });
  }
  ctx.strokeStyle="rgba(180,140,90,.16)";
  ctx.lineWidth=Math.max(.7,S*.012);
  for(let x=x0+.2;x<x1;x+=.22){
    const a=P(x,0,z0),b=P(x,0,z1);
    ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]); ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  pts.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.strokeStyle="rgba(82,52,30,.45)";
  ctx.lineWidth=Math.max(1.2,S*.03); ctx.stroke();
  ctx.strokeStyle="rgba(243,226,194,.95)"; ctx.lineCap="round";
  ctx.lineWidth=Math.max(1.2,S*.028);
  const fringe=(xa,za,xb,zb,dx,dz)=>{
    const n=Math.max(6,Math.round(Math.hypot(xb-xa,zb-za)/.16));
    for(let i=0;i<=n;i++){
      const t=i/n, x=xa+(xb-xa)*t, z=za+(zb-za)*t;
      const a=P(x,0,z), b=P(x+dx,0,z+dz);
      ctx.beginPath(); ctx.moveTo(a[0],a[1]); ctx.lineTo(b[0],b[1]); ctx.stroke();
    }
  };
  if(x1-x0>=z1-z0){ fringe(x0,z0,x0,z1,-.17,0); fringe(x1,z0,x1,z1,.17,0); }
  else{ fringe(x0,z0,x1,z0,0,-.17); fringe(x0,z1,x1,z1,0,.17); }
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
  /* 地板整片換 F45 淺灰白蠟木（tex 鋪滿，圖未載入用底色） */
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  poly(corners,"#e6dfd0");
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  drawFloorTex("F45",3.4);
  /* 地板柔光：左上暖光暈、邊角轉冷影（同圖鑑） */
  const fl=ctx.createLinearGradient(P(-X,0,-Z)[0],P(-X,0,-Z)[1],
                                    P(X,0,Z)[0],P(X,0,Z)[1]);
  fl.addColorStop(0,"rgba(255,246,223,.20)");
  fl.addColorStop(.55,"rgba(255,255,255,0)");
  fl.addColorStop(1,"rgba(65,84,108,.14)");
  poly(corners,fl);
  /* 窗光斜灑：右牆拱窗投到地板的暖亮區（窗櫺影） */
  const sun=ctx.createLinearGradient(...P(2.8,0,-8.4),...P(2.8,0,-2.2));
  sun.addColorStop(0,"rgba(255,240,195,.34)"); sun.addColorStop(1,"rgba(255,240,195,0)");
  poly([P(.9,0,-8.45),P(4.7,0,-8.45),P(5.9,0,-2.0),P(1.9,0,-2.0)],sun);
  [.33,.66].forEach(t=>{
    const x0=.9+3.8*t, x1=1.9+4.0*t;
    seg(...P(x0,0,-8.45),...P(x1,0,-2.0),Math.max(2,S*.07),"rgba(160,105,50,.14)");
  });
  /* 室內暖燈光池 */
  const [cx,cy]=P(.3,0,.4);
  const breathe=.15+.03*Math.sin(ambientT*.6);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*9.8);
  g.addColorStop(0,"rgba(255,240,205,"+breathe+")"); g.addColorStop(1,"rgba(255,240,205,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* 地毯換 F17（抽象色塊）／F41（圓地毯），圖未載入退回編織畫法 */
  const rugRect=(x0,x1,z0,z1,seed)=>{
    if(!drawRugF2("F17",(x0+x1)/2,(z0+z1)/2,x1-x0,z1-z0))
      drawWovenRug(x0,x1,z0,z1,seed);
  };
  const rugRound=(x,z,r,seed)=>{
    if(!drawRugF2("F41",x,z,r*1.72,r*1.72))
      drawWovenRug(x-r,x+r,z-r,z+r,seed);
  };
  rugRect(-0.05,5.65,-8.4,-4.7,11);
  rugRect(-3.0,1.4,-4.15,-1.05,23);
  rugRound(-6.55,-0.2,1.6,37);
  rugRound(-2.3,3.0,2.5,41);
  rugRound(5.05,2.65,2.35,53);
  rugRect(-0.85,3.15,5.35,8.35,67);
  rugRect(-8.0,-2.5,7.3,8.25,71);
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
/* ---------- 家具整件插圖（日系咖啡館多色） ----------
   每件家具由同一份局部座標組裝成一整件：殼身／座墊／靠墊的
   邊界共用、互相咬合，不拼貼、不浮起、不凸出。方向性家具用
   localBox 依 rot 旋轉（四方向），材質用 matBox 統一表現。 */
function plant(x,z,sc,pot){
  const [bx,by]=P(x,0,z), u=S*sc;
  ell(bx,by,.36*u,.14*u,0,"rgba(90,64,36,.18)");
  ell(bx,by-.01*u,.32*u,.1*u,0,shade(pot,.82));            /* 陶瓷托盤 */
  poly([[bx-.3*u,by-.42*u],[bx+.3*u,by-.42*u],[bx+.23*u,by-.03*u],[bx-.23*u,by-.03*u]],pot);
  poly([[bx-.3*u,by-.42*u],[bx-.05*u,by-.42*u],[bx-.08*u,by-.03*u],[bx-.23*u,by-.03*u]],
    "rgba(255,255,255,.22)");                              /* 陶瓷光澤 */
  rrect(bx-.33*u,by-.52*u,.66*u,.14*u,.05*u,shade(pot,.9));
  ell(bx,by-.5*u,.27*u,.07*u,0,"#7a5a3c");                 /* 土壤 */
  const leaves=[[-.4,-1.02,-.65],[.4,-1.05,.65],[0,-1.28,0],[-.52,-.78,-1.05],[.52,-.8,1.05],[-.2,-1.2,-.32],[.2,-1.22,.32]];
  const ph=x*1.7+z*2.3;
  leaves.forEach(([dx,dy,rot],i)=>{
    const sway=Math.sin(ambientT*1.25+ph+i*.85)*.035;
    seg(bx,by-.48*u,bx+(dx+sway)*u*.75,by+dy*u*.8,Math.max(1.4,.045*u),"#4d9a63");
    ell(bx+(dx+sway)*u,by+dy*u,.155*u,.34*u,rot+sway*.9,i%2?"#6cb87a":"#4d9a63");
    ell(bx+(dx+sway)*u*.92,by+dy*u-.04*u,.07*u,.22*u,rot+sway*.9,"rgba(255,255,255,.18)");
  });
}
function pouf(x,z,col){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.5*S,.19*S,0,"rgba(90,64,36,.18)");
  rrect(bx-.48*S,by-.42*S,.96*S,.42*S,.18*S,shade(col,.9));
  ell(bx,by-.42*S,.48*S,.18*S,0,shade(col,1.06));
  /* 布料車線圈＋中央鈕扣 */
  ctx.save(); ctx.setLineDash([S*.06,S*.05]);
  ctx.beginPath(); ctx.ellipse(bx,by-.42*S,.36*S,.13*S,0,0,Math.PI*2);
  ctx.strokeStyle="rgba(255,255,255,.6)"; ctx.lineWidth=Math.max(1,S*.02);
  ctx.stroke(); ctx.restore();
  circ(bx,by-.44*S,.05*S,shade(col,.78));
}
/* 整件扶手椅：底座／靠背／扶手是同一殼身（共用 uB/uF/hD 邊界），
   座墊嵌入扶手之間、靠墊平貼靠背內側並壓住座墊後緣。
   colors={body,cushion,back}；o 可加 feet:"wood"|"metal"、
   armTop 木扶手面。局部座標 u 背(-)→前(+)、v 橫向。 */
function drawOnePieceArmchair(cx,cz,rot,colors,o){
  const uB=o.uBack,uF=o.uFront,hD=o.halfD;
  const backH=o.backH,armH=o.armH,seatH=o.seatH;
  const depth=uF-uB, midU=(uB+uF)/2;
  const [fw,fd]=rotSize(depth,2*hD,rot);
  groundShadow(cx,cz,fw,fd);
  if(o.feet) [[uB+.14,-hD+.16],[uB+.14,hD-.16],[uF-.14,-hD+.16],[uF-.14,hD-.16]]
    .forEach(([u,v])=>localBox(cx,cz,rot,u,v,.13,.13,.14,
      o.feet==="metal"?"#b9c4cc":"#9e6b34",o.feet,0,{noFinish:true}));
  const baseY=o.feet?.1:0;
  /* 一體殼身：底座＋全寬靠背＋全深扶手，全部同色布料 */
  localBox(cx,cz,rot,midU,0,depth,2*hD,seatH-.18-baseY,colors.body,"fabric",baseY);
  localBox(cx,cz,rot,uB+.17,0,.34,2*hD,backH-baseY,colors.body,"fabric",baseY);
  localBox(cx,cz,rot,midU,-(hD-.15),depth,.3,armH-baseY,colors.body,"fabric",baseY);
  localBox(cx,cz,rot,midU,(hD-.15),depth,.3,armH-baseY,colors.body,"fabric",baseY);
  if(o.armTop) [-1,1].forEach(sd=>
    localBox(cx,cz,rot,midU,sd*(hD-.15),depth-.04,.32,.07,o.armTop,"wood",armH-.02));
  /* 座墊嵌入：後緣藏在靠墊下、前緣退在扶手前端之後 */
  const s0=uB+.44,s1=uF-.08;
  localBox(cx,cz,rot,(s0+s1)/2,0,s1-s0,2*hD-.64,.18,colors.cushion,"fabric",seatH-.18);
  /* 靠墊平貼靠背內面，頂低於靠背，兩顆包釦 */
  localBox(cx,cz,rot,uB+.42,0,.16,2*hD-.62,backH-.16-(seatH-.12),
    colors.back||colors.cushion,"fabric",seatH-.12);
  [-.22,.22].forEach(dv=>{
    const [px,py]=localPoint(cx,cz,rot,uB+.52,dv,(seatH+backH)/2+.02);
    circ(px,py,Math.max(1.6,S*.035),shade(colors.body,.8));
  });
}
/* 整件沙發：同扶手椅的殼身邏輯。局部座標 u 長邊、v 深（靠背 +v）。
   高度同 sofaSpecs：靠背 1.42、扶手 1.12、座面 .9。 */
function drawSofa(cx,cz,rot,length,colors,pillows,withBook){
  const arm=length/2-.22, seatW=length>3.6?1.5:1.15, seatOff=length*.215;
  const [fw,fd]=rotSize(length,1.3,rot);
  groundShadow(cx,cz,fw,fd);
  [[-length/2+.22,-.48],[length/2-.22,-.48],[-length/2+.22,.48],[length/2-.22,.48]]
    .forEach(([u,v])=>localBox(cx,cz,rot,u,v,.13,.13,.12,"#9e6b34","wood",0,{noFinish:true}));
  localBox(cx,cz,rot,0,0,length,1.3,.6,colors.body,"fabric",.08);        /* 底座 */
  localBox(cx,cz,rot,0,.46,length,.38,1.34,colors.body,"fabric",.08);    /* 靠背 */
  localBox(cx,cz,rot,-arm,0,.44,1.3,1.04,colors.body,"fabric",.08);      /* 扶手 */
  localBox(cx,cz,rot,arm,0,.44,1.3,1.04,colors.body,"fabric",.08);
  [-seatOff,seatOff].forEach(off=>
    localBox(cx,cz,rot,off,-.14,seatW,1.0,.24,colors.cushion,"fabric",.66));
  [-seatOff,seatOff].forEach(off=>
    localBox(cx,cz,rot,off,.2,seatW-.04,.16,.46,colors.cushion,"fabric",.82));
  /* 抱枕楔進靠背／扶手角落，底落在座面 .9 */
  const pillow=(u,col)=>{
    localBox(cx,cz,rot,u,.06,.58,.34,.42,col,"fabric",.88);
    localBox(cx,cz,rot,u,.06,.48,.26,.07,shade(col,1.12),"fabric",1.28,{noFinish:true});
  };
  pillow(-(length/2-.72),pillows[0]);
  pillow(length/2-.72,pillows[1]);
  if(!withBook) return;
  localBox(cx,cz,rot,.62,-.22,.52,.38,.05,"#e58aa5","matte",.9,{noFinish:true});
  localBox(cx,cz,rot,.62,-.22,.46,.32,.035,"#fffaf0","matte",.945,{noFinish:true});
}
/* 整件書桌椅：座面與靠背一體殼身＋金屬中央底座（metal 高光）。
   局部座標 u 橫向、v 前(-)→背(+)；rot0 靠背朝 +z（面向書桌）。
   高度同碰撞面：靠背 1.05、座面 .58。 */
function drawOnePieceDeskChair(cx,cz,rot,colors){
  const [bx,by]=P(cx,0,cz);
  ell(bx,by+.02*S,.5*S,.18*S,0,"rgba(90,64,36,.16)");
  ell(bx,by,.44*S,.15*S,0,"#6e4525");                       /* 金屬底盤 */
  ell(bx,by-.05*S,.38*S,.13*S,0,"#c98a4b");
  ell(bx-.1*S,by-.07*S,.16*S,.05*S,-.3,"rgba(255,255,255,.65)");
  localBox(cx,cz,rot,0,.04,.2,.2,.42,"#c08a4a","metal",.03);
  localBox(cx,cz,rot,0,-.06,.92,.92,.18,colors.body,"fabric",.4);   /* 座殼 */
  localBox(cx,cz,rot,0,.42,.92,.26,.65,colors.body,"fabric",.4);    /* 背殼與座殼重疊連體 */
  localBox(cx,cz,rot,0,.27,.68,.12,.4,colors.cushion,"fabric",.58); /* 靠墊平貼 */
}
/* 茶几：wood 淺木桌面＋金屬腳，或 glass 玻璃桌面＋金屬框。
   桌面高度 .64 同支撐面；小物（書／馬克杯／花瓶）坐在桌面上。 */
function drawCoffeeTable(cx,cz,rot,w,d,phase,variant){
  const [fw,fd]=rotSize(w,d,rot);
  groundShadow(cx,cz,fw,fd);
  [[-w/2+.17,-d/2+.15],[w/2-.17,-d/2+.15],[-w/2+.17,d/2-.15],[w/2-.17,d/2-.15]]
    .forEach(([u,v])=>localBox(cx,cz,rot,u,v,.1,.1,.52,"#c08a4a","metal",0));
  if(variant==="glass"){
    localBox(cx,cz,rot,0,0,w-.06,d-.06,.06,"#9e6b34","wood",.46);   /* 木框 */
    localBox(cx,cz,rot,0,0,w,d,.08,"#bfe0ea","glass",.54);          /* 玻璃面 */
  }else{
    localBox(cx,cz,rot,0,0,w,d,.12,"#d29a58","wood",.52);
  }
  const prop=(u,v)=>localPoint(cx,cz,rot,u,v,.64);
  const [bx,by]=prop(-.5,.05);
  rrect(bx-.28*S,by-.1*S,.56*S,.1*S,.03*S,"#8fc7dd");
  rrect(bx-.24*S,by-.19*S,.48*S,.09*S,.03*S,"#f0a8bc");
  const [mx,my]=prop(.5,-.23);
  rrect(mx-.12*S,my-.21*S,.24*S,.21*S,.05*S,"#fffaf0");
  ctx.beginPath(); ctx.arc(mx+.16*S,my-.11*S,.085*S,-1.2,1.2);
  ctx.strokeStyle="#fffaf0"; ctx.lineWidth=.04*S; ctx.stroke();
  drawSteam(mx,my-.23*S,.75,phase);
  const [vx,vy]=prop(.1,.35);
  rrect(vx-.075*S,vy-.26*S,.15*S,.26*S,.04*S,"#a8d8b8");
  const sway=Math.sin(ambientT*1.7+phase*3)*.02*S;
  circ(vx+sway,vy-.37*S,.095*S,"#f0a8bc"); circ(vx-.11*S+sway,vy-.29*S,.075*S,"#f8c9d4");
  circ(vx+.11*S+sway,vy-.29*S,.075*S,"#f8c9d4"); circ(vx+sway,vy-.37*S,.038*S,"#eec25e");
}
/* 落地燈：金屬桿＋藤編燈罩（weave 紋理＋暖光呼吸） */
function drawFloorLamp(x,z,phase,shadeCol){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.32*S,.12*S,0,"rgba(90,64,36,.18)");
  ell(bx,by-.03*S,.28*S,.11*S,0,"#6e4525");
  ell(bx-.07*S,by-.05*S,.12*S,.04*S,-.3,"rgba(255,255,255,.6)");
  seg(bx,by-.04*S,bx,by-1.98*S,.05*S,"#c08a4a");
  seg(bx-.012*S,by-.04*S,bx-.012*S,by-1.98*S,.016*S,"rgba(255,255,255,.7)");
  const breathe=.5+.5*Math.sin(ambientT*.85+phase);
  const gr=S*(1.55+.35*breathe);
  const g=ctx.createRadialGradient(bx,by-1.98*S,4,bx,by-1.98*S,gr);
  g.addColorStop(0,"rgba(255,214,140,"+(.32+.22*breathe)+")");
  g.addColorStop(1,"rgba(255,214,140,0)");
  ctx.fillStyle=g; ctx.fillRect(bx-gr,by-1.98*S-gr,gr*2,gr*2);
  const sc=shadeCol||"#dba45f";
  poly([[bx-.45*S,by-1.72*S],[bx+.45*S,by-1.72*S],[bx+.33*S,by-2.28*S],[bx-.33*S,by-2.28*S]],sc);
  poly([[bx-.45*S,by-1.72*S],[bx,by-1.72*S],[bx,by-2.28*S],[bx-.33*S,by-2.28*S]],shade(sc,.9));
  /* 藤編橫紋 */
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(bx-.45*S,by-1.72*S); ctx.lineTo(bx+.45*S,by-1.72*S);
  ctx.lineTo(bx+.33*S,by-2.28*S); ctx.lineTo(bx-.33*S,by-2.28*S);
  ctx.closePath(); ctx.clip();
  ctx.strokeStyle="rgba(150,105,55,.45)"; ctx.lineWidth=Math.max(1,S*.018);
  for(let i=1;i<=4;i++){ const t=i/5, yy=by-(1.72+.56*t)*S, hw=(.45-.12*t)*S;
    ctx.beginPath(); ctx.ellipse(bx,yy,hw,.07*S,0,Math.PI*.06,Math.PI*.94); ctx.stroke(); }
  for(let i=-3;i<=3;i++){
    ctx.beginPath(); ctx.moveTo(bx+i*.11*S,by-1.74*S);
    ctx.lineTo(bx+i*.085*S,by-2.26*S); ctx.stroke(); }
  ctx.restore();
  ell(bx,by-2.28*S,.33*S,.09*S,0,"#fdf0d5");
  ell(bx,by-1.72*S,.45*S,.1*S,0,"rgba(253,240,213,.55)");
}
/* 金屬吧凳：金屬腳＋腳踏圈＋彩色布面座墊（之後金屬椅的同款畫法） */
function drawStool(x,z,col){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.36*S,.13*S,0,"rgba(90,64,36,.18)");
  [[-.17,-.05],[.17,-.05],[-.13,.07],[.13,.07]].forEach(([dx,dy])=>{
    seg(bx+dx*S,by+dy*S,bx+dx*.62*S,by-.5*S,.042*S,"#c08a4a");
    seg(bx+(dx-.012)*S,by+dy*S,bx+(dx*.62-.012)*S,by-.5*S,.014*S,"rgba(255,255,255,.65)");
  });
  ctx.beginPath(); ctx.ellipse(bx,by-.2*S,.21*S,.075*S,0,0,Math.PI*2);
  ctx.strokeStyle="#c98a4b"; ctx.lineWidth=Math.max(1.4,S*.032); ctx.stroke();
  rrect(bx-.34*S,by-.58*S,.68*S,.14*S,.06*S,shade(col,.9));
  ell(bx,by-.58*S,.34*S,.13*S,0,shade(col,1.07));
  ctx.save(); ctx.setLineDash([S*.05,S*.045]);
  ctx.beginPath(); ctx.ellipse(bx,by-.58*S,.25*S,.09*S,0,0,Math.PI*2);
  ctx.strokeStyle="rgba(255,255,255,.6)"; ctx.lineWidth=Math.max(1,S*.018);
  ctx.stroke(); ctx.restore();
}
/* 書櫃／櫃體共用的彩色書列（牆面座標） */
function bookRow(u0,u1,base,seed,cols){
  _seed=seed; let u=u0;
  while(u<u1){ const w=.09+srand()*.07,h=.46+srand()*.2;
    if(srand()<.1){ u+=.16; continue; }
    wrect(u,base,w,h,cols[Math.floor(srand()*cols.length)],.015);
    wrect(u,base+h-.09,w,.035,"rgba(255,255,255,.4)");
    u+=w+.022; }
}
const BOOK_COLS=["#ef9db2","#7fb8d4","#f0b84e","#8fc79a","#b7a6dd","#eda06e","#5da894","#f7ecd4"];
/* 大廳家具繪製：kind → 整件插圖，吃 HALL_ITEMS 的資料 */
const HALL_DRAWERS={
  plant(it){ plant(it.x,it.z,it.scale,it.pot); },
  pouf(it){ pouf(it.x,it.z,it.color); },
  floorLamp(it){ drawFloorLamp(it.x,it.z,it.phase); },
  stool(it){ drawStool(it.x,it.z,it.color); },
  armchair(it){
    drawOnePieceArmchair(it.x,it.z,it.rot,it.colors,
      {uBack:-.63,uFront:.54,halfD:.72,backH:1.3,armH:1.05,seatH:.86,
       feet:it.feet,armTop:it.armTop});
  },
  sofa(it){ drawSofa(it.x,it.z,it.rot,it.w,it.colors,it.pillows,it.withBook); },
  coffeeTable(it){ drawCoffeeTable(it.x,it.z,it.rot,it.w,it.d,it.phase,it.variant); },
  sideStool(it){ /* 淺木邊几＋陶瓷茶壺 */
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.42*S,.16*S,0,"rgba(90,64,36,.16)");
    ell(bx,by-.02*S,.3*S,.11*S,0,"#9e6b34");
    seg(bx,by-.04*S,bx,by-.62*S,.09*S,"#a9763e");
    ell(bx,by-.64*S,.46*S,.18*S,0,"#d29a58");
    ell(bx-.12*S,by-.66*S,.18*S,.06*S,-.4,"rgba(255,255,255,.35)");
    circ(bx-.05*S,by-.88*S,.22*S,"#8fc7dd");
    ell(bx-.13*S,by-.95*S,.08*S,.05*S,-.6,"rgba(255,255,255,.55)");
    seg(bx+.14*S,by-.94*S,bx+.34*S,by-1.04*S,.07*S,"#8fc7dd");
    circ(bx-.05*S,by-1.1*S,.06*S,"#eec25e");
    drawSteam(bx+.3*S,by-1.06*S,.8,.13);
    rrect(bx+.16*S,by-.8*S,.3*S,.09*S,.02*S,"#f0a8bc");
  },
  sideTable(it){ /* 玻璃邊桌：玻璃面＋金屬腳＋馬克杯 */
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.38*S,.14*S,0,"rgba(90,64,36,.16)");
    ell(bx,by-.02*S,.27*S,.1*S,0,"#6e4525");
    ell(bx-.07*S,by-.04*S,.11*S,.04*S,-.3,"rgba(255,255,255,.6)");
    seg(bx,by-.04*S,bx,by-.56*S,.07*S,"#c08a4a");
    seg(bx-.012*S,by-.04*S,bx-.012*S,by-.56*S,.02*S,"rgba(255,255,255,.7)");
    ell(bx,by-.6*S,.44*S,.17*S,0,"rgba(150,200,218,.5)");
    ell(bx,by-.63*S,.42*S,.16*S,0,"rgba(205,235,245,.55)");
    poly([[bx-.3*S,by-.72*S],[bx-.05*S,by-.76*S],[bx+.18*S,by-.55*S],[bx-.02*S,by-.52*S]],
      "rgba(255,255,255,.4)");
    ctx.beginPath(); ctx.ellipse(bx,by-.62*S,.43*S,.165*S,0,0,Math.PI*2);
    ctx.strokeStyle="rgba(255,255,255,.8)"; ctx.lineWidth=Math.max(1.2,S*.026); ctx.stroke();
    rrect(bx-.24*S,by-.74*S,.34*S,.09*S,.02*S,"#8a7fd6");
    rrect(bx+.08*S,by-.82*S,.2*S,.18*S,.05*S,"#fffaf0");
    drawSteam(bx+.18*S,by-.84*S,.65,.47);
  },
  bookshelf(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallL(it.x+it.w/2+.01,it.z-it.d/2+.08,.12,()=>{
      wrect(0,0,it.d-.16,it.h-.25,"#9e6b34",.03);
      [.14,1.05,1.96].forEach((base,row)=>{
        bookRow(.1,2.78,base,2024+row*17,BOOK_COLS);
        wrect(.05,base-.07,2.94,.07,"#c98a4b",.02);
      });
      wrect(.05,2.78,2.94,.07,"#c98a4b",.02);
    });
    const [px,py]=P(it.x,it.h,it.z-.85);
    const sway=Math.sin(ambientT*1.4)*.02*S;
    rrect(px-.15*S,py-.25*S,.3*S,.25*S,.04*S,"#f0a8bc");
    circ(px+sway,py-.38*S,.18*S,"#6cb87a"); circ(px-.16*S+sway,py-.3*S,.13*S,"#4d9a63");
    circ(px+.16*S+sway,py-.3*S,.13*S,"#4d9a63");
  },
  recordCabinet(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.12,.12,()=>{
      wrect(0,0,.8,.54,"#c08a4a",.02); wrect(.9,0,.8,.54,"#c08a4a",.02);
      wcirc(.4,.27,.035,"#9e6b34"); wcirc(1.3,.27,.035,"#9e6b34");
    });
    const [bx,by]=P(it.x-.23,it.h,it.z);
    ell(bx,by,.52*S,.21*S,0,"#5a4632");
    ell(bx,by-.02*S,.47*S,.19*S,0,"#3d4750");
    ell(bx,by-.02*S,.16*S,.065*S,0,"#f0a8bc");
    const a=ambientT*2.4;
    circ(bx+Math.cos(a)*.34*S,by-.02*S+Math.sin(a)*.135*S,.045*S,"rgba(255,255,255,.8)");
    circ(bx,by-.02*S,.035*S,"#fffaf0");
    const [ax,ay]=P(it.x+.47,it.h,it.z-.23);
    circ(ax,ay-.06*S,.07*S,"#6e4525");
    seg(ax,ay-.06*S,bx+.3*S,by-.1*S+Math.sin(ambientT*2.4)*.012*S,.035*S,"#c98a4b");
    const [vx,vy]=P(it.x+.63,it.h,it.z+.2);
    rrect(vx-.09*S,vy-.26*S,.18*S,.26*S,.04*S,"#8a7fd6");
    circ(vx,vy-.36*S,.09*S,"#f0a8bc"); circ(vx-.1*S,vy-.29*S,.07*S,"#f8c9d4");
    circ(vx+.1*S,vy-.29*S,.07*S,"#f8c9d4");
  },
  tvConsole(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallL(it.x+it.w/2+.01,it.z-it.d/2+.17,.1,()=>{
      wrect(0,0,1.05,.38,"#c08a4a",.02); wrect(1.22,0,1.05,.38,"#c08a4a",.02);
      wcirc(.52,.19,.035,"#9e6b34"); wcirc(1.74,.19,.035,"#9e6b34");
    });
    [-1.18,1.18].forEach(dz=>{
      matBox(it.x,it.z+dz,.58,.4,.52,"#6e4525","metal",it.h);
      const [sx,sy]=P(it.x+.31,it.h+.28,it.z+dz);
      circ(sx,sy,.11*S,"#3d4750"); circ(sx,sy,.05*S,"#8fc7dd");
      circ(sx,sy-.24*S,.07*S,"#3d4750");
      circ(sx-.04*S,sy-.04*S,.03*S,"rgba(255,255,255,.6)");
    });
    matBox(it.x-.07,it.z,.34,1.5,.16,"#5a4632","metal",it.h);   /* soundbar */
  },
  longTable(it){ /* 淺木長桌＋金屬腳：筆電／馬克杯／共享盆栽 */
    groundShadow(it.x,it.z,it.w,it.d);
    [[-1.5,-.35],[1.5,-.35],[-1.5,.35],[1.5,.35]].forEach(([u,v])=>
      localBox(it.x,it.z,it.rot,u,v,.11,.11,.83,"#c08a4a","metal",0));
    localBox(it.x,it.z,it.rot,0,0,it.w,it.d,.12,"#d8a35f","wood",.83);
    [[-1.15,-.18],[.45,.18],[1.25,-.2]].forEach(([u,v],i)=>{
      const [lx,ly]=localPoint(it.x,it.z,it.rot,u,v,.95);
      ell(lx,ly+.02*S,.36*S,.1*S,0,"rgba(90,64,36,.16)");
      rrect(lx-.3*S,ly-.09*S,.6*S,.09*S,.03*S,"#6e4525");
      rrect(lx-.28*S,ly-.46*S,.56*S,.38*S,.04*S,i%2?"#8fc7dd":"#8a7fd6");
      rrect(lx-.22*S,ly-.4*S,.44*S,.26*S,.02*S,"rgba(255,255,255,.8)");
      poly([[lx-.2*S,ly-.4*S],[lx-.02*S,ly-.4*S],[lx-.14*S,ly-.16*S],[lx-.26*S,ly-.16*S]],
        "rgba(255,255,255,.35)");                                /* 螢幕玻璃反光 */
    });
    [[-.45,.3],[.85,-.28]].forEach(([u,v],i)=>{
      const [mx,my]=localPoint(it.x,it.z,it.rot,u,v,.95);
      rrect(mx-.11*S,my-.2*S,.22*S,.2*S,.05*S,i?"#f0a8bc":"#fffaf0");
      drawSteam(mx,my-.22*S,.6,.3+i*.4);
    });
    const [px,py]=localPoint(it.x,it.z,it.rot,-.05,-.02,.95);
    rrect(px-.13*S,py-.2*S,.26*S,.2*S,.04*S,"#a8d8b8");
    const sway=Math.sin(ambientT*1.5)*.02*S;
    circ(px+sway,py-.34*S,.15*S,"#6cb87a");
    circ(px-.14*S+sway,py-.27*S,.11*S,"#4d9a63");
    circ(px+.14*S+sway,py-.27*S,.11*S,"#4d9a63");
  },
  lowShelf(it){
    groundShadow(it.x,it.z,it.w,it.d);
    matBox(it.x,it.z,it.w,it.d,it.h,it.color,"wood");
    wallR(it.z+it.d/2+.01,it.x-it.w/2+.13,.1,()=>{
      wrect(0,0,1.94,.92,"#9e6b34",.03);
      bookRow(.08,1.05,.08,314,BOOK_COLS);
      wrect(.05,.02,1.84,.06,"#c98a4b",.02);
      [[1.22,.08,.6,.2,"#8fc7dd"],[1.26,.3,.52,.18,"#f0a8bc"],
       [1.3,.5,.44,.18,"#eec25e"]].forEach(([u,v,w,h,col])=>{
        wrect(u,v,w,h,col,.02);
        wrect(u+.06,v+h/2-.025,w-.2,.05,"rgba(255,255,255,.75)",.01);
      });
      wrect(.05,.56,1.84,.06,"#c98a4b",.02);
      bookRow(.1,1.7,.64,987,BOOK_COLS);
    });
    const [px,py]=P(it.x+.7,it.h,it.z);
    rrect(px-.14*S,py-.22*S,.28*S,.22*S,.04*S,"#fffaf0");
    const sway=Math.sin(ambientT*1.4+1)*.02*S;
    circ(px+sway,py-.35*S,.16*S,"#6cb87a");
    circ(px-.14*S+sway,py-.28*S,.11*S,"#4d9a63");
    circ(px+.14*S+sway,py-.28*S,.11*S,"#4d9a63");
  },
  roundTable(it){ /* 玻璃圓茶几＋金屬腳 */
    const [bx,by]=P(it.x,0,it.z);
    ell(bx,by,.62*S,.22*S,0,"rgba(90,64,36,.16)");
    ell(bx,by-.02*S,.34*S,.12*S,0,"#6e4525");
    ell(bx-.1*S,by-.04*S,.13*S,.045*S,-.3,"rgba(255,255,255,.6)");
    seg(bx,by-.04*S,bx,by-.58*S,.09*S,"#c08a4a");
    seg(bx-.014*S,by-.04*S,bx-.014*S,by-.58*S,.022*S,"rgba(255,255,255,.7)");
    ell(bx,by-.6*S,.68*S,.26*S,0,"rgba(150,200,218,.45)");
    ell(bx,by-.64*S,.65*S,.24*S,0,"rgba(205,235,245,.5)");
    poly([[bx-.48*S,by-.78*S],[bx-.12*S,by-.84*S],[bx+.3*S,by-.5*S],[bx+.02*S,by-.46*S]],
      "rgba(255,255,255,.38)");
    ctx.beginPath(); ctx.ellipse(bx,by-.63*S,.66*S,.25*S,0,0,Math.PI*2);
    ctx.strokeStyle="rgba(255,255,255,.85)"; ctx.lineWidth=Math.max(1.2,S*.028); ctx.stroke();
    rrect(bx-.42*S,by-.78*S,.5*S,.09*S,.02*S,"#8a7fd6");
    rrect(bx+.08*S,by-.86*S,.2*S,.18*S,.05*S,"#fffaf0");
    drawSteam(bx+.18*S,by-.88*S,.6,.85);
  },
};
/* ---- 家具素材（SVG＋圖片）----
   每件家具先畫成完整素材檔放在 assets/furniture/，網站載入後
   以錨點（佔地中心地面點）貼到等角場景，不靠瀏覽器現場拼
   座標。方向性 SVG 家具備 rot0／rot2 兩份素材，rot1／rot3
   水平翻轉共用（四方向旋轉預留）。img-* 是圖片素材方向的
   驗收四件（沙發／茶几／扶手椅／床）：透明底 WebP、陰影畫進
   圖裡、每件 80–100KB，單張素材以水平鏡像涵蓋相對方向，
   隱形立體方塊（佔地／碰撞／支撐）與 SVG 版共用不變。素材
   還沒載入或載入失敗時，退回上面的向量畫法，畫面永遠完整。 */
const FURN_SVG_META={"armchair-lavender-r0":{"src":"assets/furniture/armchair-lavender-r0.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"armchair-pink-r0":{"src":"assets/furniture/armchair-pink-r0.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"armchair-mustard-r0":{"src":"assets/furniture/armchair-mustard-r0.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"reading-chair-r0":{"src":"assets/furniture/reading-chair-r0.svg","w":2.692,"h":3.09,"ax":1.346,"ay":2.22},"sofa-blue-r0":{"src":"assets/furniture/sofa-blue-r0.svg","w":4.987,"h":4.585,"ax":2.493,"ay":3.053},"sofa-pink-r0":{"src":"assets/furniture/sofa-pink-r0.svg","w":4.337,"h":4.21,"ax":2.169,"ay":2.865},"coffee-wood-r0":{"src":"assets/furniture/coffee-wood-r0.svg","w":3.428,"h":3.315,"ax":1.714,"ay":2.232},"coffee-glass-r0":{"src":"assets/furniture/coffee-glass-r0.svg","w":2.995,"h":3.065,"ax":1.497,"ay":2.107},"long-table-r0":{"src":"assets/furniture/long-table-r0.svg","w":4.294,"h":4.215,"ax":2.147,"ay":2.883},"bed-r0":{"src":"assets/furniture/bed-r0.svg","w":5.809,"h":5.29,"ax":2.905,"ay":3.52},"desk-r0":{"src":"assets/furniture/desk-r0.svg","w":4.251,"h":4.59,"ax":2.125,"ay":3.27},"desk-chair-r0":{"src":"assets/furniture/desk-chair-r0.svg","w":2.259,"h":2.74,"ax":1.129,"ay":1.995},"armchair-lavender-r2":{"src":"assets/furniture/armchair-lavender-r2.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"armchair-pink-r2":{"src":"assets/furniture/armchair-pink-r2.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"armchair-mustard-r2":{"src":"assets/furniture/armchair-mustard-r2.svg","w":2.7,"h":3.145,"ax":1.35,"ay":2.272},"reading-chair-r2":{"src":"assets/furniture/reading-chair-r2.svg","w":2.692,"h":3.09,"ax":1.346,"ay":2.22},"sofa-blue-r2":{"src":"assets/furniture/sofa-blue-r2.svg","w":4.987,"h":4.585,"ax":2.493,"ay":3.053},"sofa-pink-r2":{"src":"assets/furniture/sofa-pink-r2.svg","w":4.337,"h":4.21,"ax":2.169,"ay":2.865},"coffee-wood-r2":{"src":"assets/furniture/coffee-wood-r2.svg","w":3.428,"h":3.315,"ax":1.714,"ay":2.232},"coffee-glass-r2":{"src":"assets/furniture/coffee-glass-r2.svg","w":2.995,"h":3.065,"ax":1.497,"ay":2.107},"long-table-r2":{"src":"assets/furniture/long-table-r2.svg","w":4.294,"h":4.215,"ax":2.147,"ay":2.883},"bed-r2":{"src":"assets/furniture/bed-r2.svg","w":5.809,"h":5.29,"ax":2.905,"ay":3.52},"desk-r2":{"src":"assets/furniture/desk-r2.svg","w":4.251,"h":4.59,"ax":2.125,"ay":3.27},"desk-chair-r2":{"src":"assets/furniture/desk-chair-r2.svg","w":2.259,"h":2.74,"ax":1.129,"ay":1.995},"bookshelf":{"src":"assets/furniture/bookshelf.svg","w":3.817,"h":6.09,"ax":1.909,"ay":4.895},"room-bookshelf":{"src":"assets/furniture/room-bookshelf.svg","w":3.384,"h":5.44,"ax":1.692,"ay":4.37},"record-cabinet":{"src":"assets/furniture/record-cabinet.svg","w":2.735,"h":3.115,"ax":1.367,"ay":2.232},"tv-console":{"src":"assets/furniture/tv-console.svg","w":3.558,"h":3.59,"ax":1.779,"ay":2.47},"side-stool":{"src":"assets/furniture/side-stool.svg","w":2.033,"h":2.66,"ax":1.017,"ay":1.98},"side-table-glass":{"src":"assets/furniture/side-table-glass.svg","w":2.311,"h":2.64,"ax":1.155,"ay":1.88},"round-table-glass":{"src":"assets/furniture/round-table-glass.svg","w":2.796,"h":2.9,"ax":1.398,"ay":2.0},"low-shelf":{"src":"assets/furniture/low-shelf.svg","w":2.995,"h":3.665,"ax":1.497,"ay":2.708},"nightstand":{"src":"assets/furniture/nightstand.svg","w":1.912,"h":2.94,"ax":0.956,"ay":2.295},"dresser":{"src":"assets/furniture/dresser.svg","w":3.558,"h":4.49,"ax":1.779,"ay":3.37},"stool-pink":{"src":"assets/furniture/stool-pink.svg","w":1.826,"h":2.09,"ax":0.913,"ay":1.47},"stool-blue":{"src":"assets/furniture/stool-blue.svg","w":1.826,"h":2.09,"ax":0.913,"ay":1.47},"stool-mustard":{"src":"assets/furniture/stool-mustard.svg","w":1.826,"h":2.09,"ax":0.913,"ay":1.47},"stool-sage":{"src":"assets/furniture/stool-sage.svg","w":1.826,"h":2.09,"ax":0.913,"ay":1.47},"stool-lavender":{"src":"assets/furniture/stool-lavender.svg","w":1.826,"h":2.09,"ax":0.913,"ay":1.47},"pouf-pink":{"src":"assets/furniture/pouf-pink.svg","w":2.103,"h":2.08,"ax":1.051,"ay":1.38},"pouf-blue":{"src":"assets/furniture/pouf-blue.svg","w":2.103,"h":2.08,"ax":1.051,"ay":1.38},"pouf-lavender":{"src":"assets/furniture/pouf-lavender.svg","w":2.103,"h":2.08,"ax":1.051,"ay":1.38},"pouf-mustard":{"src":"assets/furniture/pouf-mustard.svg","w":2.103,"h":2.08,"ax":1.051,"ay":1.38},"plant-pink":{"src":"assets/furniture/plant-pink.svg","w":2.345,"h":3.29,"ax":1.173,"ay":2.52},"plant-blue":{"src":"assets/furniture/plant-blue.svg","w":2.345,"h":3.29,"ax":1.173,"ay":2.52},"plant-lavender":{"src":"assets/furniture/plant-lavender.svg","w":2.345,"h":3.29,"ax":1.173,"ay":2.52},"floor-lamp":{"src":"assets/furniture/floor-lamp.svg","w":2.172,"h":3.99,"ax":1.086,"ay":3.27},"floor-lamp-pink":{"src":"assets/furniture/floor-lamp-pink.svg","w":2.172,"h":3.99,"ax":1.086,"ay":3.27},"img-sofa":{"src":"assets/furniture/img-sofa.webp","w":4.9,"h":4.255,"ax":2.45,"ay":2.91},"img-table":{"src":"assets/furniture/img-table.webp","w":3.35,"h":2.702,"ax":1.675,"ay":1.76},"img-chair":{"src":"assets/furniture/img-chair.webp","w":2.5,"h":2.622,"ax":1.25,"ay":1.8},"img-bed":{"src":"assets/furniture/img-bed.webp","w":5.5,"h":4.904,"ax":2.75,"ay":3.25},"img-sofa-r2":{"src":"assets/furniture/img-sofa-r2.webp","w":4.9,"h":3.973,"ax":2.45,"ay":2.689},"img-table-r2":{"src":"assets/furniture/img-table-r2.webp","w":3.35,"h":2.609,"ax":1.675,"ay":1.688},"img-chair-r2":{"src":"assets/furniture/img-chair-r2.webp","w":2.5,"h":2.503,"ax":1.25,"ay":1.705},"img-bed-r2":{"src":"assets/furniture/img-bed-r2.webp","w":5.5,"h":4.383,"ax":2.75,"ay":2.55}};
/* img-* 圖片素材：優先用 app-furniture-img.js 內嵌的 data URI */
if(window.FURN_IMG_DATA) Object.keys(window.FURN_IMG_DATA).forEach(k=>{
  if(FURN_SVG_META[k]) FURN_SVG_META[k].src=window.FURN_IMG_DATA[k];
});
const FURN_SVG_IMGS={};
Object.keys(FURN_SVG_META).forEach(k=>{
  const img=new Image();
  const _src=FURN_SVG_META[k].src;
  img.src=_src.indexOf("data:")===0?_src:_src+"?v=20261219s13";
  FURN_SVG_IMGS[k]=img;
});
function furnitureSvgKey(item){
  if(!item.svg) return null;
  const rot=((item.rot||0)%4+4)%4;
  /* 圖片家具四方向：以 baseRot（原始擺放方向）為基準，
     轉 0° 正面、90° 正面鏡像、180° 背面素材（img-*-r2）、
     270° 背面鏡像；佔地長寬在奇數方向由 rotSize 互換，
     與鏡像後的長軸方向一致。 */
  if(item.svg.indexOf("img-")===0&&FURN_SVG_META[item.svg+"-r2"]){
    const view=((rot-(item.baseRot||0))%4+4)%4;
    const flip=!!item.baseFlip!==(view%2===1);
    return {key:view<2?item.svg:item.svg+"-r2",flip};
  }
  if(FURN_SVG_META[item.svg+"-r"+rot]) return {key:item.svg+"-r"+rot,flip:false};
  if(rot%2&&FURN_SVG_META[item.svg+"-r"+(rot-1)])
    return {key:item.svg+"-r"+(rot-1),flip:true};   /* 奇數方向翻轉共用 */
  if(FURN_SVG_META[item.svg]) return {key:item.svg,flip:rot===2};
  return null;
}
function drawFurnitureSVG(item){
  const sel=furnitureSvgKey(item);
  if(!sel) return false;
  const meta=FURN_SVG_META[sel.key], img=FURN_SVG_IMGS[sel.key];
  if(!img||!img.complete||!img.naturalWidth) return false;
  const sc=(item.scale||1)*S;
  const [px,py]=P(item.x,0,item.z);
  /* 家具圖高度跟牆高同向緩和縮放，錨點不離地（固定視角下倍率為 1） */
  const hs=1+(tiltHeightScale()-1)*.55;
  ctx.save();
  ctx.translate(px,py);
  if(sel.flip) ctx.scale(-1,1);
  ctx.drawImage(img,-meta.ax*sc,-meta.ay*sc*hs,
    meta.w*sc,meta.h*sc*hs);
  ctx.restore();
  /* 貓咪抱枕／藍蓋毯已畫進 SVG 素材本身 */
  /* 素材之上的即時小動畫：熱飲蒸氣／燈光呼吸 */
  if(item.kind==="coffeeTable"&&!(item.svg||"").startsWith("img-")){
    const [mx,my]=localPoint(item.x,item.z,item.rot,.5,-.23,.85);
    drawSteam(mx,my,.75,item.phase||0);
  }else if(item.kind==="roundTable"||item.kind==="sideTable"
      ||item.kind==="sideTableRoom"){
    const [mx,my]=P(item.x+.18,.82,item.z);
    drawSteam(mx,my,.6,.5);
  }else if(item.kind==="floorLamp"){
    const [lx,ly]=P(item.x,1.98,item.z);
    const breathe=.5+.5*Math.sin(ambientT*.85+(item.phase||0));
    const gr=S*(1.3+.3*breathe);
    const g=ctx.createRadialGradient(lx,ly,4,lx,ly,gr);
    g.addColorStop(0,"rgba(255,214,140,"+(.16+.12*breathe)+")");
    g.addColorStop(1,"rgba(255,214,140,0)");
    ctx.fillStyle=g; ctx.fillRect(lx-gr,ly-gr,gr*2,gr*2);
  }
  return true;
}
/* ---- 厚塗家具圖 F01–F65（正式大廳／個人房）----
   item.f2 指定編號，照單位盒投影 fit：盒寬 (w+d)×.866、
   盒高 (w+d)×.5+h，本體離盒邊留出血邊、底邊貼盒底；
   f2flip 是預設方向（f2rot）是否水平翻轉，轉 90° 翻轉
   跟著換邊（正面圖只有一面，轉 180° 沿用正面，待補背面）。
   小動態只加適合的物件：盆栽輕搖、落地燈光暈呼吸、
   電視螢幕微光、邊几／茶几熱杯蒸氣（同圖鑑規則）。 */
const F2_VER="?v=20261219s29";
const F2_IMGS={}, F2_TEX={};
["F01","F02","F03","F04","F05","F06","F07","F08","F09","F10",
 "F11","F12","F13","F14","F15","F16","F17","F18","F21","F24",
 "F25","F41","F42","F54","F55","F57","F59"].forEach(id=>{
  const img=new Image();
  img.src="assets/f2/"+id.toLowerCase()+".webp"+F2_VER;
  F2_IMGS[id]=img;
});
["F45","F46","F47","F48","F49","F50","F51","F52","F53"].forEach(id=>{
  const img=new Image();
  img.src="assets/f2/tex-"+id.toLowerCase()+".webp"+F2_VER;
  F2_TEX[id]=img;
});
function f2Layout(item){
  if(!item||!item.f2) return null;
  const img=F2_IMGS[item.f2];
  if(!img||!img.complete||!img.naturalWidth) return null;
  let fw,fd,fh;
  if(item.kind==="plant"){ const sc=item.scale||1;
    fw=fd=.95*sc; fh=1.45*sc;
  }else if(item.kind==="floorLamp"){ fw=fd=.62; fh=1.95;
  }else{ [fw,fd]=rotSize(item.w||1,item.d||1,item.rot);
    fh=item.h||1; }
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
/* 家具繪製入口：厚塗圖優先，載入失敗退回舊素材／向量 */
function drawFurnitureAny(item){
  return drawF2Item(item)||drawFurnitureSVG(item);
}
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
   圖未載入回傳 false，呼叫端退回編織地毯畫法。 */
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
  f:()=>{ if(!drawFurnitureAny(it)) HALL_DRAWERS[it.kind](it); }}));
/* ---------- characters: simple front-facing little people ---------- */
const PANTS={me:"#33415e",npc1:"#7a4a63",npc2:"#3c4a3a",npc3:"#4a3a6b",npc4:"#5a4632"};
/* Facing is a discrete frame, never a blend: the heading is snapped to the
   nearest of 8 directions and swapped in a single frame — no opacity
   crossfade, no features sliding across the face, no two faces at once.
   A frame change only triggers a ~90ms horizontal squash-and-release
   (fully opaque) so the swap reads as a quick turn of the body. */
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
function drawChar(c){
  /* 人物全新重繪（參考圖感覺）：頭部約全身 1/3，圓潤臉型、
     深棕細描邊、大眼睛（虹膜漸層／睫毛／雙高光）、腮紅、
     髮束層次與光澤帶、衣物柔和漸層與衣褶陰影，配色與房間
     同調；原創造型不模仿任何遊戲角色。姿勢維持直立：頭在
     軀幹正上方、短脖子、肩線柔和微斜、手臂自然垂放。 */
  const u=S*CHAR_SCALE, look=c.look;
  const sup=supportAt(c.pos.x,c.pos.z);
  const shadowY=Math.min(sup.h,c.pos.y);
  const [fx,fy]=P(c.pos.x,shadowY,c.pos.z);
  const above=Math.max(0,c.pos.y-shadowY);
  const shScale=clamp(1-above*.26,.4,1);
  ell(fx,fy+.03*u,.48*u*shScale,.16*u*shScale,0,"rgba(20,30,25,"+(.09*shScale)+")");
  const [cx,feetY]=P(c.pos.x,c.pos.y,c.pos.z);
  ctx.save();
  ctx.translate(cx,feetY-c.bob*u);
  ctx.rotate(c.tilt);
  const spinX=Math.cos(c.spin);
  /* turn squash: a gentle horizontal compress then release over ~90ms,
     fully opaque and shallow enough that the shoulders stay open */
  const turnScale=c.turnT>0?1-.2*Math.sin(Math.PI*(1-c.turnT/.09)):1;
  ctx.scale(c.sx*turnScale*(Math.abs(spinX)<.12?.12*Math.sign(spinX||1):spinX),
    c.sy*(1+(tiltHeightScale()-1)*.35));
  /* 柔和插圖上色：主色塊＋一階柔和陰影／高光（髮束、臉頰、
     衣褶），不用硬邊浮雕與投影描邊。shade() 推導同色系明暗，
     半透明疊色直接使用（腮紅／光澤／陰影）。 */
  const shade=(col,f)=>{
    const k=f; let r,g,b;
    if(col[0]==="#"){ const n=parseInt(col.slice(1),16);
      r=n>>16&255; g=n>>8&255; b=n&255;
    }else{ const m=col.match(/\d+/g); r=+m[0]; g=+m[1]; b=+m[2]; }
    return "rgb("+clamp(Math.round(r*k),0,255)+","+clamp(Math.round(g*k),0,255)
      +","+clamp(Math.round(b*k),0,255)+")";
  };
  const softCol=col=>col;
  const R=(x,y,w,h,r,fill)=>rrect(x*u,-(y+h)*u,w*u,h*u,r*u,softCol(fill));
  const C=(x,y,r,fill)=>circ(x*u,-y*u,r*u,softCol(fill));
  const E=(x,y,rx,ry,rot,fill)=>ell(x*u,-y*u,rx*u,ry*u,rot,softCol(fill));
  const L=(x1,y1,x2,y2,w,col)=>seg(x1*u,-y1*u,x2*u,-y2*u,w*u,softCol(col));
  const curve=(pts,w,col)=>{ /* smooth line through pts [[x,y],...] */
    ctx.beginPath(); ctx.moveTo(pts[0][0]*u,-pts[0][1]*u);
    for(let i=1;i<pts.length-1;i++){
      const mx=(pts[i][0]+pts[i+1][0])/2, my=(pts[i][1]+pts[i+1][1])/2;
      ctx.quadraticCurveTo(pts[i][0]*u,-pts[i][1]*u,mx*u,-my*u);
    }
    const last=pts[pts.length-1]; ctx.lineTo(last[0]*u,-last[1]*u);
    ctx.strokeStyle=softCol(col); ctx.lineWidth=w*u; ctx.lineCap="round"; ctx.lineJoin="round"; ctx.stroke();
  };
  /* one flat cartoon poop swirl, local coords (y up), sc = overall size */
  const drawPoop=(x,y,sc,rot)=>{
    ctx.save(); ctx.translate(x*u,-y*u); ctx.rotate(rot||0);
    const blob=(bx,by,rx,ry,col)=>{ ctx.beginPath();
      ctx.ellipse(bx*u,-by*u,rx*u,ry*u,0,0,Math.PI*2);
      ctx.fillStyle=col; ctx.fill(); };
    blob(0,-.17*sc,.35*sc,.2*sc,"#7a4a26");
    blob(-.02*sc,.01*sc,.27*sc,.17*sc,"#8a5a30");
    blob(.02*sc,.17*sc,.18*sc,.13*sc,"#96683a");
    blob(.11*sc,.29*sc,.09*sc,.07*sc,"#a4743f");
    blob(-.13*sc,.05*sc,.055*sc,.032*sc,"rgba(255,235,200,.55)");
    ctx.restore();
  };
  const hair=look.hairColor, skin=look.skin, outfit=look.outfit;
  const outfitD=shade(outfit,.88); /* 口袋／下襬／領口／袖口／帽兜的柔和暗面 */
  const outfitL=shade(outfit,1.1);
  const hairD=shade(hair,.8), hairL=shade(hair,1.32);
  const skinD=shade(skin,.93), skinL=shade(skin,1.05);
  /* 擴充造型欄位，舊造型缺值時退回舊版外觀（帽T＋長褲＋白運動鞋） */
  const topStyle=look.top||0, bottomStyle=look.bottom||0, shoeStyle=look.shoe||0;
  const pants=look.bottomColor||PANTS[c.id]||"#33415e";
  const shoeCol=look.shoeColor||"#fdfaf2";
  const eyeCol=look.eyeColor||"#2b1d16";
  const blushOn=look.blush!==0;
  const swing=c.legSwing, armSw=c.armSwing;
  /* grab struggle intensity: still wriggles when held still, flails
     harder the faster the pointer drags (grabSpeed decays in step) */
  const strug=c.grabbed?clamp(.62+(c.grabSpeed||0)*.045,.62,1.85):1;
  const hairSway=(c.grabbed?Math.sin(elapsed*(10+strug*4)+c.phase)*.055*strug
    :(c.moving?Math.sin(c.walkPhase||0)*.025:Math.sin(elapsed*1.8+c.phase)*.008));
  /* facing: faceX/faceY is one of 8 snapped screen-space headings (see
     setFacing). side = profile amount; back is binary — a frame either
     shows the face fully opaque or the back of the head fully opaque,
     never a crossfade between the two. The head stays over the torso:
     only the facial features travel toward the heading. */
  const fX=c.faceX||0, fY=(c.faceY===undefined?1:c.faceY);
  const side=Math.abs(fX), fDir=fX<0?-1:1, back=fY<-.35;
  const headShift=fX*.05, featShift=fX*.17, featSpread=1-side*.45;
  const torsoX=fX*.02, torsoW=.92-side*.2, hw=torsoW/2;
  const shoulderY=1.28, hemY=.58;
  /* 髮束：上寬下窄、髮尾圓潤收尖，內側一道髮絲線 */
  const hairStrand=(x,y,w,h,r)=>{
    ctx.beginPath();
    ctx.moveTo(x*u,-(y+h)*u);
    ctx.lineTo((x+w)*u,-(y+h)*u);
    ctx.quadraticCurveTo((x+w)*u,-(y+h*.45)*u,(x+w*.72)*u,-y*u);
    ctx.quadraticCurveTo((x+w*.5)*u,-(y-.045)*u,(x+w*.28)*u,-y*u);
    ctx.quadraticCurveTo(x*u,-(y+h*.45)*u,x*u,-(y+h)*u);
    ctx.closePath(); ctx.fillStyle=hair; ctx.fill();
    ctx.strokeStyle="rgba(60,38,22,.38)"; ctx.lineWidth=.022*u;
    ctx.lineJoin="round"; ctx.stroke();
    curve([[x+w*.5,y+h-.06],[x+w*.46,y+h*.5],[x+w*.5,y+.1]],.02,
      "rgba(0,0,0,.14)");
    curve([[x+w*.3,y+h-.08],[x+w*.27,y+h*.5],[x+w*.32,y+.14]],.028,
      "rgba(255,255,255,.2)");
  };
  // long hair panel behind the body: one flat block, straight sides,
  // narrower than the shoulders, ending mid-back
  if(look.hair===1||look.hair===8){   /* 長髮背片：下緣波浪髮尾＋髮束光澤 */
    const px=hairSway*.4+headShift*.5;
    ctx.beginPath();
    ctx.moveTo((px-.43)*u,-1.9*u);
    ctx.quadraticCurveTo(px*u,-2.02*u,(px+.43)*u,-1.9*u);
    ctx.quadraticCurveTo((px+.46)*u,-1.3*u,(px+.4)*u,-.98*u);
    ctx.quadraticCurveTo((px+.26)*u,-.88*u,(px+.13)*u,-.99*u);
    ctx.quadraticCurveTo(px*u,-.89*u,(px-.13)*u,-.99*u);
    ctx.quadraticCurveTo((px-.26)*u,-.88*u,(px-.4)*u,-.98*u);
    ctx.quadraticCurveTo((px-.46)*u,-1.3*u,(px-.43)*u,-1.9*u);
    ctx.closePath(); ctx.fillStyle=hair; ctx.fill();
    [-.26,-.09,.09,.26].forEach(o=>
      curve([[px+o,1.86],[px+o*1.08,1.4],[px+o,1.02]],.022,"rgba(0,0,0,.13)"));
    curve([[px-.3,1.8],[px-.34,1.35],[px-.3,1.05]],.05,
      "rgba(255,255,255,.16)");
  }
  if(look.hair===3){
    [-1,1].forEach(sd=>{ C(sd*.44+headShift,1.46,.2,hair); });
  }
  if(look.hair===5){   /* high ponytail: one tail falling behind one side */
    const tx2=.34+hairSway+headShift*.5;
    E(tx2,1.42,.17,.52,.16,hair);
    E(tx2+.05,.98,.13,.2,.1,hair);
  }
  if(look.hair===6){   /* twin tails behind both shoulders */
    [-1,1].forEach(sd=>{
      E(sd*.5+hairSway+headShift*.5,1.3,.16,.48,sd*.1,hair);
      E(sd*.53+hairSway+headShift*.5,.92,.12,.18,sd*.06,hair);
    });
  }
  // straight wide trousers + big round white shoes, all flat blocks:
  // one trouser colour, one flat cuff tone, one flat white shoe shape.
  const atkP=c.atkKind?clamp(c.atkElapsed/Math.max(.01,c.atkDur),0,1):0;
  const kickExt=c.atkKind==="kick"
    ?(atkP<.3?atkP/.3*.35:atkP<.5?.35+.65*((atkP-.3)/.2):1-(atkP-.5)/.5):0;
  const kickSd=side<.35?(c.atkDirX>=0?1:-1):-fDir;
  const legOrder=side<.35?[-1,1]:[fDir,-fDir]; /* far leg (sd=fDir) behind */
  /* 鞋子：運動鞋／帆布鞋／涼鞋／短靴／樂福鞋，顏色自選 */
  const drawShoe=(shX,shY,sd)=>{
    if(shoeStyle===2){            /* 涼鞋：腳背膚色＋兩條鞋帶 */
      E(shX,shY,.185,.085,0,skin);
      L(shX-.11,shY+.045,shX+.1,shY+.075,.05,shoeCol);
      L(shX-.02,shY+.02,shX+.13,shY+.05,.05,shoeCol);
      R(shX-.17,shY-.085,.35,.045,.02,shade(shoeCol,.85));
    }else if(shoeStyle===3){      /* 短靴：筒身包住腳踝 */
      R(shX-.125,shY-.02,.25,.3,.06,shoeCol);
      R(shX-.125,shY+.22,.25,.06,.03,shade(shoeCol,.85));
      E(shX+fDir*side*.04,shY,.2,.095,0,shoeCol);
      R(shX-.18,shY-.09,.37,.05,.02,shade(shoeCol,.75));
    }else if(shoeStyle===4){      /* 樂福鞋：扁平鞋身＋小鞋跟 */
      E(shX,shY+.01,.19,.075,0,shoeCol);
      R(shX-.16,shY-.085,.1,.07,.02,shade(shoeCol,.8));
      L(shX-.09,shY+.055,shX+.1,shY+.055,.035,shade(shoeCol,.8));
    }else if(shoeStyle===1){      /* 帆布鞋：白鞋頭＋白鞋底 */
      E(shX,shY,.195,.09,0,shoeCol);
      E(shX+(side>.35?fDir*.11:sd*.1),shY-.01,.09,.065,0,"#fdfaf2");
      R(shX-.185,shY-.09,.37,.05,.02,"#fdfaf2");
    }else{                        /* 運動鞋：鞋身＋鞋底色帶 */
      E(shX,shY+.015,.195,.09,0,shoeCol);
      R(shX-.185,shY-.085,.37,.055,.025,shade(shoeCol,.82));
      L(shX-.06,shY+.07,shX+.08,shY+.07,.032,"rgba(255,255,255,.75)");
    }
  };
  legOrder.forEach(sd=>{
    const near=side<.35||sd===-fDir;
    if(c.atkKind==="kick"&&sd===kickSd&&kickExt>.03){
      /* kicking leg: one straight segment hip -> foot, shoe at the end */
      const footX=clamp(c.atkDirX,-1,1)*.95*kickExt+sd*.14;
      const footY2=.22+.62*kickExt;
      const bareLeg=bottomStyle===1||bottomStyle===2||bottomStyle===5;
      L(sd*.17,.68,footX,footY2,.27,bareLeg?skin:pants);
      if(bareLeg){ /* 短褲／裙子：大腿上段仍是下身顏色 */
        const hx2=sd*.17+(footX-sd*.17)*.34, hy2=.68+(footY2-.68)*.34;
        L(sd*.17,.68,hx2,hy2,.29,pants);
      }else{
        const cux=sd*.17+(footX-sd*.17)*.8, cuy=.68+(footY2-.68)*.8;
        L(cux,cuy,footX,footY2,.29,shade(pants,.88));
      }
      E(footX+c.atkDirX*.1,footY2,.22,.105,c.atkDirX*.45,
        shoeStyle===2?skin:shoeCol);
      return;
    }
    const kick=(c.grabbed||c.flyingThrow)
      ?Math.sin(elapsed*(10+strug*3.5)+c.phase+sd*2.5):0;
    let step=(c.grabbed||c.flyingThrow)?kick*.95:(c.moving?swing*sd:0);
    let footY=(c.grabbed||c.flyingThrow)?Math.max(0,kick)*.17*strug
      :(c.moving?Math.max(0,step)*.1:0);
    if(c.thrownBy){ /* legs flung outward by the spin */
      step=sd*1.15; footY=.34+Math.sin(elapsed*15+sd*2)*.06;
    }
    const legCx=sd*.175+step*.15+fX*.04;
    const legY=.1+footY*.55;
    if(bottomStyle===1){          /* 短褲：褲管到大腿，露出小腿 */
      R(legCx-.115,legY,.23,.58,.07,skin);
      R(legCx-.145,.44+footY*.55,.29,.26,.06,pants);
      R(legCx-.145,.44+footY*.55,.29,.06,.03,shade(pants,.88));
    }else if(bottomStyle===2||bottomStyle===5){ /* 裙子／百褶裙：露出雙腿 */
      R(legCx-.115,legY,.23,.58,.07,skin);
    }else{                        /* 長褲／牛仔褲／運動褲 */
      R(legCx-.135,legY,.27,.58,.07,pants);
      R(legCx-.135,legY,.27,.075,.035,shade(pants,.88)); /* flat cuff band */
      if(bottomStyle===3)         /* 牛仔褲：側邊車線 */
        L(legCx+sd*.1,legY+.1,legCx+sd*.1,legY+.52,.028,shade(pants,1.35));
      if(bottomStyle===4)         /* 運動褲：側邊白條＋束口 */
        L(legCx+sd*.105,legY+.06,legCx+sd*.105,legY+.55,.055,"#fdfaf2");
    }
    const shX=legCx+.015+fDir*side*.07, shY=.075+footY;
    E(shX,shY-.045,.205,.075,"rgba(82,52,30,.35)");   /* 鞋描邊影 */
    drawShoe(shX,shY,sd);
  });
  if(bottomStyle===2||bottomStyle===5){
    /* 裙身在雙腿之上、上衣下襬之下：梯形裙襬，百褶裙加褶線 */
    const sway=(c.moving?swing*.03:0)+hairSway*.5;
    ctx.beginPath();
    ctx.moveTo((torsoX-.34)*u,-.72*u);
    ctx.lineTo((torsoX+.34)*u,-.72*u);
    ctx.quadraticCurveTo((torsoX+.52+sway)*u,-.5*u,(torsoX+.5+sway)*u,-.38*u);
    ctx.quadraticCurveTo(torsoX*u,-.31*u,(torsoX-.5+sway)*u,-.38*u);
    ctx.quadraticCurveTo((torsoX-.52+sway)*u,-.5*u,(torsoX-.34)*u,-.72*u);
    ctx.closePath(); ctx.fillStyle=pants; ctx.fill();
    R(torsoX-.36,.66,.72,.09,.04,shade(pants,.88));      /* 腰頭 */
    if(bottomStyle===5) [-.3,-.15,0,.15,.3].forEach(o=>
      L(torsoX+o*.8+sway*.4,.66,torsoX+o+sway,.4,.03,shade(pants,.82)));
    else L(torsoX-.46+sway,.42,torsoX+.46+sway,.42,.035,shade(pants,.88));
  }
  // short neck, centred under the head; the torso collar covers its base
  // and the chin its top, leaving a clear upright neck gap
  R(-.11+headShift*.6,1.18,.22,.26,.05,skin);
  R(-.11+headShift*.6,1.32,.22,.12,.05,skinD);   /* 下巴投在脖子的柔和陰影 */
  // Sleeves + round hands (wave / fight / grabbed poses). Anatomy:
  // sd -1 is the character's RIGHT arm, sd +1 the LEFT (front view).
  // Turning to face screen-right brings the right arm to the viewer
  // (near) and sends the left arm behind the torso (far), and vice
  // versa facing left — so in profile/diagonal the near arm is
  // sd === -fDir, never the arm on the facing side.
  // Shoulder anchors sit BELOW the head, inset from the torso's top
  // corners (front/back: x = ±(hw-.10), y = shoulderY-.10), never out
  // at the corner or up beside the cheek/hair; in profile the near
  // shoulder sits at the centre of the torso's top edge and the far
  // shoulder toward the back edge, drawn behind the torso with its
  // hand peeking past the back. Every pose — resting, walking swing,
  // waving, fighting, grabbed — rotates the sleeve around that fixed
  // shoulder joint, with the elbow easing outward as the hand rises,
  // so a raised arm clears the hair instead of growing out of it.
  // Walking swing pivots at the shoulder fore-aft, opposite the
  // same-side leg: the near hand moves +fDir*aSw while the near leg
  // (sd -fDir) steps -fDir*swing.
  const aSw=c.moving?armSw:armSw*.35;
  const resting=!c.grabbed&&c.waveT<=0&&c.fightT<=0&&!c.atkKind&&!c.thrownBy;
  const armPose=sd=>{
    const near=side<.35||sd===-fDir;
    let shX,hx,hy=.72;
    if(side<.35){                       // front / back: symmetric shoulders
      shX=torsoX+sd*(hw-.10); hx=torsoX+sd*.54; hy=.72-aSw*sd*.04;
    }else if(side<.9){                  // diagonal: both arms at the sides
      shX=torsoX+sd*(hw-.09);
      hx=torsoX+sd*(hw+.07)+(near?fDir*aSw*.05:-fDir*aSw*.05);
    }else if(near){                     // profile near shoulder: torso top centre
      shX=torsoX-fDir*.02;
      hx=torsoX+fDir*aSw*.17; hy=.7+Math.abs(aSw)*.04;
    }else{                              // profile far arm behind the back
      shX=torsoX-fDir*.20;
      hx=torsoX-fDir*.37-fDir*aSw*.15; hy=.7+Math.abs(aSw)*.04;
    }
    return {sd,near,shX,hx,hy};
  };
  const arms=[armPose(-1),armPose(1)];
  /* Raised-hand poses are placed relative to each arm's own shoulder
     anchor (never at fixed screen spots beside the head): front/back
     stays symmetric, diagonal raises the near arm outward, profile
     raises / punches the near arm forward and the far arm backward. */
  const nearIdx=side<.35?1:(fDir>0?0:1), farIdx=1-nearIdx;
  let atkArmIdx=null;
  if(c.thrownBy){
    /* both hands held by the thrower: arms stretched toward them */
    const dirX=c.thrownDirX||0;
    if(Math.abs(dirX)<.3){
      arms[0].hx=-.34; arms[0].hy=1.52;
      arms[1].hx=.34; arms[1].hy=1.52;
    }else{
      arms[0].hx=dirX*.72-.07; arms[0].hy=1.66;
      arms[1].hx=dirX*.64+.07; arms[1].hy=1.46;
    }
  }
  else if(c.atkKind==="slap"||c.atkKind==="poop"){
    const idx=side<.35?(c.atkDirX>=0?1:0):nearIdx;
    atkArmIdx=idx;
    let dir=c.atkDirX; if(Math.abs(dir)<.3) dir=.3*(dir<0?-1:1);
    const shX=arms[idx].shX, p=atkP;
    if(c.atkKind==="slap"){
      if(p<.3){ const q=p/.3;                       /* wind up back + up */
        arms[idx].hx=shX-dir*(.15+.32*q); arms[idx].hy=1.55+.37*q;
      }else if(p<.48){ const q=(p-.3)/.18, e=1-Math.pow(1-q,2);
        arms[idx].hx=shX+dir*(-.47+1.34*e); arms[idx].hy=1.92-.14*e;
      }else{ const q=(p-.48)/.52;
        arms[idx].hx=shX+dir*(.87-.57*q); arms[idx].hy=1.78-.7*q;
      }
    }else{
      if(p<.4){ const q=p/.4;                        /* poop raised overhead */
        arms[idx].hx=shX-dir*(.18+.34*q); arms[idx].hy=1.52+.46*q;
      }else if(p<.56){ const q=(p-.4)/.16, e=1-Math.pow(1-q,2);
        arms[idx].hx=shX+dir*(-.52+1.3*e); arms[idx].hy=1.98-.16*e;
      }else{ const q=(p-.56)/.44;
        arms[idx].hx=shX+dir*(.78-.5*q); arms[idx].hy=1.82-.78*q;
      }
    }
    const oi=1-idx;                                  /* other arm balances back */
    arms[oi].hx=arms[oi].shX-dir*.36; arms[oi].hy=.98;
  }
  else if(c.atkKind==="throw"){
    /* both hands gripping the target's hands, following them around */
    const open=atkP>.76?(atkP-.76)/.24:0;            /* let go at the end */
    arms.forEach(a=>{
      a.hx=a.shX+c.atkDirX*.68+a.sd*.34*open;
      a.hy=1.54-c.atkDirY*.2+.28*open;
    });
  }
  else if(c.atkKind==="kick"){
    arms.forEach(a=>{ a.hx=a.shX-c.atkDirX*.42+a.sd*.16; a.hy=1.06; });
  }
  else if(c.grabbed){
    /* continuous struggle: both hands high and flailing at mismatched
       rates around their fixed shoulder anchors, clear of the hair */
    const f1=Math.sin(elapsed*(13+strug*5)+c.phase),
          f2=Math.sin(elapsed*(15+strug*5)+c.phase+2.1);
    if(side<.9){                        // front / back / diagonal: both up-out
      arms[0].hx=arms[0].shX-.31-f1*.07*strug; arms[0].hy=1.78+f2*.11*strug;
      arms[1].hx=arms[1].shX+.31+f2*.07*strug; arms[1].hy=1.78+f1*.11*strug;
    }else{                              // profile: near forward, far back
      arms[nearIdx].hx=arms[nearIdx].shX+fDir*(.44+f1*.06*strug);
      arms[nearIdx].hy=1.78+f2*.11*strug;
      arms[farIdx].hx=arms[farIdx].shX-fDir*(.33+f2*.05*strug);
      arms[farIdx].hy=1.78+f1*.11*strug;
    }
  }
  else if(c.waveT>0){
    const waveBob=Math.sin(elapsed*14)*.08;
    if(side<.35){
      arms[0].hx=arms[0].shX-.18; arms[0].hy=.74;
      arms[1].hx=arms[1].shX+.36; arms[1].hy=1.68+waveBob;
    }else if(side<.9){
      arms[nearIdx].hx=arms[nearIdx].shX+arms[nearIdx].sd*.34;
      arms[nearIdx].hy=1.68+waveBob;
    }else{
      arms[nearIdx].hx=arms[nearIdx].shX+fDir*.44;
      arms[nearIdx].hy=1.70+waveBob;
    }
  }
  else if(c.fightT>0){
    const punch=Math.sin(elapsed*18+c.phase)*.22;
    if(side<.35){
      arms[0].hx=arms[0].shX-.28; arms[0].hy=1.22+punch;
      arms[1].hx=arms[1].shX+.28; arms[1].hy=1.22-punch;
    }else{
      arms[nearIdx].hx=arms[nearIdx].shX+fDir*.42; arms[nearIdx].hy=1.26+punch;
      arms[farIdx].hx=arms[farIdx].shX+(side<.9?arms[farIdx].sd*.30:-fDir*.30);
      arms[farIdx].hy=1.18-punch;
    }
  }
  const drawArm=i=>{
    const {sd,near,shX,hx,hy}=arms[i];
    const shY=shoulderY-.10;            // joint below the shoulder line
    /* elbow on the shoulder->hand line when hanging (one straight,
       naturally hanging arm, no inward/backward fold); as the hand
       rises the elbow eases outward and drops a touch, so the upper
       arm leaves the shoulder sideways and the forearm comes up clear
       of the cheek and hair — a real waving / flailing bend */
    const raised=clamp(hy-shY,0,.65);
    const bendDir=Math.sign(hx-shX)||sd;
    const elY=(shY+hy)/2-raised*.07;
    const elX=shX+(hx-shX)*.5+(resting?0:bendDir*(.02+raised*.17));
    /* 袖子依上衣款式：帽T／襯衫／毛衣／外套／條紋長袖＝長袖，
       T恤＝短袖（前臂露出），吊帶上衣＝無袖（整隻手臂膚色） */
    const sleeveless=topStyle===5, shortSleeve=topStyle===1;
    /* 深棕描邊底線：整隻手臂先描一圈，人物與家具同一套線條 */
    L(shX,shY,elX,elY,.265,"rgba(82,52,30,.4)");
    L(elX,elY,hx,hy,.235,"rgba(82,52,30,.4)");
    C(shX,shY+.015,.11,sleeveless?skin:outfit); /* shoulder cap */
    if(sleeveless){
      L(shX,shY,elX,elY,.2,skin);
      L(elX,elY,hx,hy,.185,skin);
    }else if(shortSleeve){
      const mx2=shX+(elX-shX)*.62, my2=shY+(elY-shY)*.62;
      L(shX,shY,mx2,my2,.235,outfit);
      L(shX+(elX-shX)*.5,shY+(elY-shY)*.5,mx2,my2,.245,outfitD);
      L(mx2,my2,elX,elY,.19,skin);
      L(elX,elY,hx,hy,.185,skin);
    }else{
      L(shX,shY,elX,elY,.225,outfit);            /* flat sleeve */
      L(elX,elY,hx,hy,.195,outfit);
      if(topStyle===6){ /* 條紋長袖：袖子兩道條紋 */
        [.3,.62].forEach(t=>{
          const ax=shX+(elX-shX)*t, ay=shY+(elY-shY)*t;
          const bx=shX+(elX-shX)*(t+.16), by=shY+(elY-shY)*(t+.16);
          L(ax,ay,bx,by,.232,outfitD);
        });
        const ax=elX+(hx-elX)*.35, ay=elY+(hy-elY)*.35;
        L(ax,ay,elX+(hx-elX)*.52,elY+(hy-elY)*.52,.202,outfitD);
      }
      // flat cuff band at the wrist (long sleeves only)
      const c1x=elX+(hx-elX)*.7, c1y=elY+(hy-elY)*.7;
      const c2x=elX+(hx-elX)*.86, c2y=elY+(hy-elY)*.86;
      L(c1x,c1y,c2x,c2y,.21,outfitD);
    }
    C(hx,hy,.125,"rgba(82,52,30,.4)");
    C(hx,hy,.112,skin);
    C(hx-sd*.085,hy+.015,.052,skin);           /* thumb */
  };
  // far arm first (behind the torso); near arm(s) after the torso below.
  // Far arm is sd === fDir (index 1 facing right, 0 facing left).
  if(side>=.35) drawArm(fDir>0?1:0);
  // hood resting flat: a thin strip behind the straight back line in
  // profile, a flat panel on the upper back from behind, and only a
  // shallow collar tab either side of the neck from the front — it
  // never rises above the shoulder line or bulges outward
  const hoodPanel=()=>{ /* flat hood panel on the back, one flat tone */
    R(torsoX-.28,.98,.56,.3,.1,outfitD);
    R(torsoX-.2,1.06,.4,.15,.07,shade(outfit,.8));            /* flat inner hood */
  };
  if(topStyle===0){ /* 帽T才有帽子；其他款式不畫 */
    if(back){
      hoodPanel();
    }else if(side>.5){
      R(torsoX-fDir*hw-.045,.94,.09,.34,.04,outfitD);
    }else{
      R(-.27+headShift*.6,1.22,.54,.09,.045,outfitD);
    }
  }
  // hoodie torso: flat open shoulder line, straight sides and back,
  // small corner radius only — no sloping, inward-rolled shoulders,
  // and one flat outfit colour inside the silhouette.
  const tx=torsoX;
  const torsoPath=()=>{
    /* 柔和肩線：肩角大圓角微斜，衣身下襬微收 */
    ctx.beginPath();
    ctx.moveTo((tx-hw+.17)*u,-shoulderY*u);
    ctx.lineTo((tx+hw-.17)*u,-shoulderY*u);
    ctx.quadraticCurveTo((tx+hw+.01)*u,-(shoulderY-.02)*u,(tx+hw)*u,-(shoulderY-.2)*u);
    ctx.quadraticCurveTo((tx+hw-.015)*u,-((shoulderY+hemY)/2)*u,(tx+hw-.03)*u,-(hemY+.12)*u);
    ctx.quadraticCurveTo((tx+hw-.03)*u,-hemY*u,(tx+hw-.13)*u,-hemY*u);
    ctx.lineTo((tx-hw+.13)*u,-hemY*u);
    ctx.quadraticCurveTo((tx-hw+.03)*u,-hemY*u,(tx-hw+.03)*u,-(hemY+.12)*u);
    ctx.quadraticCurveTo((tx-hw+.015)*u,-((shoulderY+hemY)/2)*u,(tx-hw)*u,-(shoulderY-.2)*u);
    ctx.quadraticCurveTo((tx-hw-.01)*u,-(shoulderY-.02)*u,(tx-hw+.17)*u,-shoulderY*u);
    ctx.closePath();
  };
  torsoPath();
  ctx.fillStyle=outfit;
  ctx.fill();
  torsoPath();
  ctx.strokeStyle="rgba(82,52,30,.38)"; ctx.lineWidth=.026*u;
  ctx.lineJoin="round"; ctx.stroke();
  /* 衣身柔和側面陰影＋胸前高光（同色系，不硬邊） */
  ctx.save(); torsoPath(); ctx.clip();
  const tg=ctx.createLinearGradient((tx-hw)*u,0,(tx+hw)*u,0);
  tg.addColorStop(0,"rgba(255,255,255,.14)");
  tg.addColorStop(.45,"rgba(255,255,255,0)");
  tg.addColorStop(1,"rgba(90,50,30,.13)");
  ctx.fillStyle=tg;
  ctx.fillRect((tx-hw-.05)*u,-(shoulderY+.05)*u,(torsoW+.1)*u,(shoulderY-hemY+.1)*u);
  ctx.restore();
  /* 衣身兩道柔和衣褶（參考圖布料陰影） */
  if(!back&&side<.9){
    curve([[tx-hw*.55,1.14],[tx-hw*.5,.92],[tx-hw*.55,hemY+.14]],.028,
      "rgba(90,50,30,.14)");
    curve([[tx+hw*.55,1.14],[tx+hw*.5,.92],[tx+hw*.55,hemY+.14]],.028,
      "rgba(90,50,30,.14)");
  }
  // (shoulder caps are drawn with each arm at its real joint, so in
  // profile they sit over the torso centre / behind the back edge
  // instead of bulging at the chest and back edges)
  /* 上衣細節依款式（正面／側面／背面都看得出差別，簡約日常） */
  if(topStyle===4&&!back){
    /* 外套：敞開前襟，裡面露出素色內搭，兩側門襟＋拉鍊線 */
    const innerW=.34*featSpread+.08;
    R(featShift-innerW/2,hemY+.02,innerW,shoulderY-hemY-.04,.04,"#fdfaf2");
    [-1,1].forEach(sd=>{
      const ex2=featShift+sd*(innerW/2+.015);
      L(ex2,shoulderY-.06,ex2,hemY+.05,.045,outfitD);
    });
    R(tx-hw+.02,hemY,torsoW-.04,.09,.045,outfitD);
  }else if(topStyle===6){
    /* 條紋長袖：軀幹橫條紋（背面也有） */
    [.72,.9,1.08].forEach(y=>R(tx-hw+.03,y,torsoW-.06,.075,.03,outfitD));
    R(tx-hw+.02,hemY,torsoW-.04,.09,.045,outfitD);
  }else if(topStyle===3){
    /* 毛衣：羅紋下襬＋高領 */
    R(tx-hw+.02,hemY,torsoW-.04,.14,.05,outfitD);
    [-.3,-.15,0,.15,.3].forEach(o=>
      L(tx+o*featSpread,hemY+.02,tx+o*featSpread,hemY+.12,.025,shade(outfit,.78)));
    R(-.19+headShift*.6,1.19,.38,.13,.05,outfitD);
  }else if(topStyle===5){
    /* 吊帶上衣：細肩帶＋平口領口（正面露一點鎖骨膚色） */
    R(tx-hw+.02,hemY,torsoW-.04,.09,.045,outfitD);
    if(!back) R(featShift-.24*featSpread,1.13,.48*featSpread,.15,.05,skin);
    [-1,1].forEach(sd=>{
      const sx2=tx+sd*(hw-.13);
      R(sx2-.035,1.1,.07,.2,.03,outfitD);
    });
    L(tx-hw+.04,1.1,tx+hw-.04,1.1,.04,outfitD);
  }else{
    // flat hem band + flat collar around the neck base
    R(tx-hw+.02,hemY,torsoW-.04,.11,.05,outfitD);
    if(topStyle!==2) R(-.21+headShift*.6,1.21,.42,.09,.045,outfitD);
  }
  if(back){
    if(topStyle===0) hoodPanel(); /* 帽T背面：帽子平貼背上 */
  }else if(topStyle===0){   /* 帽T正面：口袋＋抽繩 */
    const pkX=-.25+side*.08+featShift*.8, pkW=.5-side*.16;
    R(pkX,.64,pkW,.3,.11,outfitD);                           /* flat pocket */
    R(pkX,.87,pkW,.07,.035,shade(outfit,.8));                 /* flat opening band */
    [-1,1].forEach(sd=>{                                     /* flat drawstrings */
      const dx=featShift+sd*.11*featSpread;
      L(dx,1.2,dx+.004,.96,.06,"#fdfaf2");
      C(dx+.004,.94,.04,"#fdfaf2");
    });
  }else if(topStyle===1){   /* T恤：圓領＋胸前小口袋 */
    ctx.beginPath();
    ctx.ellipse(featShift*u,-1.24*u,.17*featSpread*u,.075*u,0,0,Math.PI);
    ctx.strokeStyle=outfitD; ctx.lineWidth=.045*u; ctx.stroke();
    R(featShift+.1*featSpread,.98,.15,.13,.03,outfitD);
  }else if(topStyle===2){   /* 襯衫：翻領＋門襟鈕扣＋胸前口袋 */
    [-1,1].forEach(sd=>{
      ctx.beginPath();
      ctx.moveTo((featShift+sd*.02)*u,-1.27*u);
      ctx.lineTo((featShift+sd*.24*featSpread)*u,-1.27*u);
      ctx.lineTo((featShift+sd*.1*featSpread)*u,-1.1*u);
      ctx.closePath(); ctx.fillStyle=outfitD; ctx.fill();
    });
    L(featShift,1.12,featShift,hemY+.06,.032,outfitD);
    [1.02,.88,.74].forEach(y=>C(featShift,y,.028,"#fdfaf2"));
    R(featShift-.27*featSpread,.96,.16,.15,.03,outfitD);
  }else if(topStyle===4){   /* 外套：領口＋兩側口袋 */
    [-1,1].forEach(sd=>{
      R(tx+sd*hw-(sd>0?.2:.02),.7,.18,.14,.04,outfitD);
      const cx2=featShift+sd*.17*featSpread;
      L(cx2,1.26,cx2+sd*.07*featSpread,1.12,.05,outfitD);
    });
  }
  // near arm(s) over the torso / pocket / hood panel, under the head:
  // sleeve, cuff and hand stay fully visible in every facing and are
  // never covered by the long-hair panel behind the body
  if(side<.35){ drawArm(0); drawArm(1); }
  else drawArm(fDir>0?0:1);   // near arm: sd === -fDir
  if(c.atkKind==="poop"&&!c.atkHitDone&&atkArmIdx!==null)
    drawPoop(arms[atkArmIdx].hx,arms[atkArmIdx].hy+.16,.52,
      Math.sin(elapsed*9)*.14);
  /* ears sit BEHIND the hair: drawn before the head mass so the side
     strands overlap their inner half and only the outer rim peeks out.
     Far ear shrinks in profile; headphone pads (accessory) cover them. */
  [-1,1].forEach(sd=>{
    const ex=sd*.465+headShift, er=.105*(sd===fDir?1:1-side*.45);
    C(ex,1.6,er,skin);
    C(ex+sd*.015,1.6,er*.52,skinD);          /* 耳廓內側 */
  });
  // big square-rounded face, centred over the torso (chin clear of the
  // shoulders, so the neck and shoulder line stay visible). One flat
  // skin colour, no cheek / jaw / forehead shading.
  ctx.save(); ctx.translate(headShift*u,0); ctx.rotate(fX*.02);
  const facePath=()=>{ /* 圓潤臉型：飽滿臉頰、柔和下巴 */
    ctx.beginPath();
    ctx.moveTo(-.35*u,-1.78*u);
    ctx.quadraticCurveTo(-.36*u,-1.98*u,0,-1.99*u);
    ctx.quadraticCurveTo(.36*u,-1.98*u,.35*u,-1.78*u);
    ctx.quadraticCurveTo(.34*u,-1.52*u,.2*u,-1.4*u);
    ctx.quadraticCurveTo(.08*u,-1.335*u,0,-1.335*u);
    ctx.quadraticCurveTo(-.08*u,-1.335*u,-.2*u,-1.4*u);
    ctx.quadraticCurveTo(-.34*u,-1.52*u,-.35*u,-1.78*u);
    ctx.closePath();
  };
  facePath();
  ctx.fillStyle=skin;
  ctx.fill();
  facePath();
  ctx.strokeStyle="rgba(82,52,30,.34)"; ctx.lineWidth=.024*u;
  ctx.lineJoin="round"; ctx.stroke();
  /* 臉頰柔和高光 */
  ctx.save(); facePath(); ctx.clip();
  const fg=ctx.createRadialGradient(-.13*u,-1.62*u,.02*u,-.13*u,-1.62*u,.42*u);
  fg.addColorStop(0,"rgba(255,255,255,.28)"); fg.addColorStop(1,"rgba(255,255,255,0)");
  ctx.fillStyle=fg; ctx.fillRect(-.4*u,-2.02*u,.8*u,.72*u);
  const jg=ctx.createLinearGradient(0,-1.55*u,0,-1.32*u);
  jg.addColorStop(0,"rgba(200,130,90,0)"); jg.addColorStop(1,"rgba(200,130,90,.16)");
  ctx.fillStyle=jg; ctx.fillRect(-.4*u,-1.58*u,.8*u,.28*u);
  ctx.restore();
  // hair: top mass + side strands framing the face, ending at or above
  // the shoulder line instead of draping over the shoulders. The fringe
  // is one flat hair-colour shape.
  const fringe=(drop)=>{
    /* 日系瀏海：圓潤髮頂＋三束波浪下緣，髮束分線與光澤帶 */
    ctx.beginPath();
    ctx.moveTo(-.47*u,-1.58*u);
    ctx.quadraticCurveTo(-.49*u,-2.03*u,0,-2.06*u);
    ctx.quadraticCurveTo(.49*u,-2.03*u,.47*u,-1.58*u);
    ctx.quadraticCurveTo(.38*u,-(1.66+drop)*u,.27*u,-1.6*u);
    ctx.quadraticCurveTo(.17*u,-(1.7+drop)*u,.06*u,-1.62*u);
    ctx.quadraticCurveTo(-.04*u,-(1.71+drop)*u,-.14*u,-1.62*u);
    ctx.quadraticCurveTo(-.25*u,-(1.69+drop)*u,-.35*u,-1.6*u);
    ctx.quadraticCurveTo(-.43*u,-(1.66+drop)*u,-.47*u,-1.58*u);
    ctx.closePath();
    ctx.fillStyle=hair;
    ctx.fill();
    ctx.strokeStyle="rgba(60,38,22,.4)"; ctx.lineWidth=.026*u;
    ctx.lineJoin="round"; ctx.stroke();
    ctx.save(); ctx.clip();
    const hg=ctx.createLinearGradient(0,-2.06*u,0,-1.58*u);
    hg.addColorStop(0,"rgba(255,255,255,.3)");
    hg.addColorStop(.45,"rgba(255,255,255,0)");
    hg.addColorStop(1,"rgba(0,0,0,.1)");
    ctx.fillStyle=hg; ctx.fillRect(-.5*u,-2.08*u,1.0*u,.52*u);
    ctx.restore();
    [-.3,-.12,.08,.28].forEach(x=>
      curve([[x+hairSway*.3,1.98],[x*1.06+hairSway*.3,1.82],
             [x*1.1+hairSway*.3,1.68]],.018,"rgba(0,0,0,.13)"));
    curve([[-.34,1.94],[-.1,2.0],[.18,1.97]],.055,"rgba(255,255,255,.38)");
    curve([[-.3,1.86],[-.05,1.92],[.22,1.89]],.03,"rgba(255,255,255,.22)");
  };
  if(look.hair===0){                                    // short
    hairStrand(-.46+hairSway,1.44,.16,.38,.08);
    hairStrand(.3+hairSway,1.44,.16,.38,.08);
    fringe(.14);
    [-.24,0,.24].forEach(x=>{ E(x+hairSway,1.78,.15,.12,0,hair); });
    E(.14+hairSway,1.98,.08,.14,-.45,hair);
  } else if(look.hair===1){                             // long, to the shoulders
    fringe(.16);
    hairStrand(-.47+hairSway,1.3,.2,.52,.1);
    hairStrand(.27+hairSway,1.3,.2,.52,.1);
  } else if(look.hair===2){                             // double buns
    [-1,1].forEach(sd=>{
      const bx=sd*.38+hairSway;
      C(bx,2.0,.19,hair);
      ctx.beginPath(); ctx.arc(bx*u,-2.0*u,.19*u,0,Math.PI*2);
      ctx.strokeStyle="rgba(60,38,22,.4)"; ctx.lineWidth=.024*u; ctx.stroke();
      curve([[bx-.12,2.1],[bx,2.16],[bx+.12,2.08]],.028,"rgba(255,255,255,.35)");
      curve([[bx-.14,1.96],[bx,1.9],[bx+.14,1.97]],.02,"rgba(0,0,0,.16)");
      C(bx,2.0,.06,"#f0b84e");
    });
    hairStrand(-.46+hairSway,1.4,.16,.44,.08);
    hairStrand(.3+hairSway,1.4,.16,.44,.08);
    fringe(.15);
  } else if(look.hair===3){                             // puffy curls
    [[-.4,1.78],[-.2,1.98],[.05,2.04],[.3,1.96],[.44,1.74],[-.46,1.58],[.46,1.56],[-.12,1.86],[.18,1.84]]
      .forEach(([x,y])=>{ C(x+hairSway,y,.19,hair); });
  } else if(look.hair===5){                             // high ponytail
    hairStrand(-.46+hairSway,1.42,.15,.4,.08);
    hairStrand(.31+hairSway,1.42,.15,.4,.08);
    fringe(.13);
    E(.3+hairSway,1.98,.13,.17,-.5,hair);                     /* tail root */
    C(.26+hairSway,2.02,.06,"#eec25e");                       /* hair tie */
  } else if(look.hair===6){                             // twin tails
    fringe(.15);
    [-1,1].forEach(sd=>{
      hairStrand(sd<0?-.47+hairSway:.3+hairSway,1.34,.17,.48,.08);
      C(sd*.42+hairSway,1.86,.062,"#f2728c");                 /* hair ties */
    });
  } else if(look.hair===7){                             // spiky
    hairStrand(-.46+hairSway,1.46,.14,.34,.07);
    hairStrand(.32+hairSway,1.46,.14,.34,.07);
    fringe(.1);
    [[-.34,1.98,-.5],[-.17,2.08,-.25],[.02,2.12,0],[.2,2.07,.28],[.36,1.96,.52]]
      .forEach(([x,y,r])=>E(x+hairSway,y,.085,.17,r,hair));   /* spikes */
  } else if(look.hair===8){                             // centre part, long
    hairStrand(-.48+hairSway,1.28,.2,.56,.1);
    hairStrand(.28+hairSway,1.28,.2,.56,.1);
    [-1,1].forEach(sd=>{                                      /* two fringe halves */
      ctx.beginPath();
      ctx.moveTo(sd*.02*u,-2.02*u);
      ctx.quadraticCurveTo(sd*.46*u,-2.03*u,sd*.47*u,-1.62*u);
      ctx.quadraticCurveTo(sd*.3*u,-1.7*u,sd*.05*u,-1.8*u);
      ctx.quadraticCurveTo(sd*.01*u,-1.92*u,sd*.02*u,-2.02*u);
      ctx.closePath(); ctx.fillStyle=hair; ctx.fill();
    });
  } else if(look.hair===9){                             // bob, chin length
    hairStrand(-.48+hairSway,1.32,.21,.52,.09);
    hairStrand(.27+hairSway,1.32,.21,.52,.09);
    fringe(.17);
    R(-.48+hairSway,1.3,.21,.07,.03,hair);                    /* straight ends */
    R(.27+hairSway,1.3,.21,.07,.03,hair);
  } else if(look.hair===10){                            // single bun（參考圖）
    hairStrand(-.46+hairSway,1.42,.16,.4,.08);
    hairStrand(.3+hairSway,1.42,.16,.4,.08);
    fringe(.15);
    const bx=hairSway*.6;
    C(bx,2.12,.21,hair);
    ctx.beginPath(); ctx.arc(bx*u,-2.12*u,.21*u,0,Math.PI*2);
    ctx.strokeStyle="rgba(60,38,22,.42)"; ctx.lineWidth=.026*u; ctx.stroke();
    curve([[bx-.14,2.22],[bx,2.29],[bx+.14,2.2]],.032,"rgba(255,255,255,.38)");
    curve([[bx-.16,2.08],[bx,2.0],[bx+.16,2.09]],.022,"rgba(0,0,0,.16)");
    curve([[bx-.1,2.26],[bx+.02,2.18],[bx+.12,2.24]],.02,"rgba(0,0,0,.13)");
    E(bx,1.94,.13,.06,0,"#f0b84e");                     /* 髮圈 */
  } else {                                              // cap + side hair
    hairStrand(-.46+hairSway,1.36,.16,.46,.08);
    hairStrand(.3+hairSway,1.36,.16,.46,.08);
    E(0,1.8,.42,.26,0,"#f0a8bc");                             /* flat dome */
    E(0,1.74,.52,.1,0,"#e58aa5");                             /* flat brim */
    C(0,2.05,.065,"#eec25e");
  }
  ctx.restore();
  if(back){
    /* back of the head: one opaque flat hair mass fully replaces the
       face and stops at the shoulder line, leaving neck, shoulders and
       the flat hood panel below it visible. */
    R(-.41+headShift,1.32,.82,.7,.3,hair);
    [-.26,-.09,.09,.26].forEach(o=>
      curve([[headShift+o,1.96],[headShift+o*1.1,1.66],[headShift+o,1.38]],
        .022,"rgba(0,0,0,.13)"));
    curve([[headShift-.3,1.9],[headShift-.34,1.6],[headShift-.3,1.4]],
      .05,"rgba(255,255,255,.16)");
    if(look.hair===2) [-1,1].forEach(sd=>{
      const bx=headShift+sd*.38;
      C(bx,2.0,.19,hair);
    });
    if(look.hair===3) [[-.34,1.9],[0,2.0],[.34,1.9],[-.42,1.62],[.42,1.62]]
      .forEach(([x,y])=>{ C(headShift+x,y,.18,hair); });
    if(look.hair===4){
      E(headShift,1.8,.42,.26,0,"#f0a8bc");
      C(headShift,2.05,.065,"#eec25e");
    }
    if(look.hair===10){  /* single bun from behind */
      C(headShift,2.12,.21,hair);
      ctx.beginPath(); ctx.arc(headShift*u,-2.12*u,.21*u,0,Math.PI*2);
      ctx.strokeStyle="rgba(60,38,22,.42)"; ctx.lineWidth=.026*u; ctx.stroke();
      curve([[headShift-.14,2.22],[headShift,2.29],[headShift+.14,2.2]],.032,
        "rgba(255,255,255,.38)");
    }
    if(look.hair===5){   /* ponytail down the back */
      E(headShift+.12,1.5,.16,.5,.12,hair);
      C(headShift+.05,1.98,.06,"#eec25e");
    }
    if(look.hair===6) [-1,1].forEach(sd=>{   /* twin tails + ties */
      E(headShift+sd*.48,1.32,.15,.46,sd*.08,hair);
      C(headShift+sd*.42,1.86,.062,"#f2728c");
    });
    if(look.hair===7)    /* spikes from behind */
      [[-.32,1.98,-.5],[-.15,2.08,-.25],[.03,2.12,0],[.2,2.07,.28],[.35,1.96,.52]]
        .forEach(([x,y,r])=>E(headShift+x,y,.085,.17,r,hair));
  }
  /* ---- expression system (front / diagonal / profile; never the back) ----
     One clear frame per expression, swapped instantly: brows, eyes, mouth
     and blush all change together. Grabbed or falling fast always reads
     surprised; talking animates the mouth in stepped open/close frames
     while the eyes keep the current mood. */
  const blinking=c.blinkT<0&&c.blinkT>-.13;
  const expr=(c.grabbed||(c.falling&&c.vy<-2.2))?"surprised":c.expr;
  const talking=c.talkT>0&&["normal","talk","happy","think","shy","love"].includes(expr);
  const talkOpen=talking?Math.round((.5+.5*Math.sin(elapsed*15+c.phase*3))*2)/2:0;
  if(!back){
  const ink="#4a3428", mouthCol="#a05a44";
  const eyeXs=[featShift-.16*featSpread,featShift+.16*featSpread];
  const eyeY=1.64, mx=featShift;
  /* blush strength follows the mood */
  const blushA={normal:.5,talk:.55,happy:.8,laugh:.85,love:.95,shy:1,surprised:.85,
    angry:.9,cry:.7,dizzy:.3,pain:.55,fight:.6,think:.35,sleepy:.45,cool:.4,plead:.75}[expr]||.5;
  const blushCol=expr==="angry"?"rgba(238,110,90,":"rgba(244,150,150,";
  if(blushOn) [-1,1].forEach(sd=>{
    const bx=mx+sd*.27*featSpread;
    const g=ctx.createRadialGradient(bx*u,-1.47*u,1,bx*u,-1.47*u,.125*u);
    g.addColorStop(0,blushCol+blushA+")"); g.addColorStop(1,blushCol+"0)");
    ctx.fillStyle=g; ctx.beginPath();
    ctx.ellipse(bx*u,-1.47*u,.125*u,.072*u,0,0,Math.PI*2); ctx.fill();
    if(expr==="shy"||expr==="angry") /* hatch lines on a deep blush */
      [-.03,0,.03].forEach(o=>L(bx+o-.018,1.445,bx+o+.018,1.495,.014,
        expr==="angry"?"rgba(200,70,50,.55)":"rgba(230,110,130,.55)"));
  });
  /* brows */
  const browY=1.762+(expr==="surprised"?.035:expr==="happy"||expr==="laugh"||expr==="love"?.018:0);
  eyeXs.forEach((x,i)=>{
    const sd=i===0?-1:1, w=.062*featSpread+.02;
    if(expr==="angry"||expr==="fight")
      L(x-sd*w,browY+.035,x+sd*w,browY-.03,.034,ink);
    else if(expr==="cry"||expr==="plead"||expr==="pain")
      L(x-sd*w,browY-.025,x+sd*w,browY+.04,.032,ink);
    else if(expr==="think"&&i===1)
      curve([[x-w,browY+.03],[x,browY+.055],[x+w,browY+.03]],.03,ink);
    else if(expr!=="cool")
      curve([[x-w,browY],[x,browY+.03],[x+w,browY]],.026,"rgba(90,64,48,.65)");
  });
  /* eyes */
  const arcEye=(x,flip,w)=>{ ctx.beginPath();
    ctx.arc(x*u,-(eyeY-.03)*u,.065*u,flip?Math.PI*.08:Math.PI*1.08,
      flip?Math.PI*.92:Math.PI*1.92);
    ctx.strokeStyle=ink; ctx.lineWidth=(w||.04)*u; ctx.lineCap="round"; ctx.stroke(); };
  const heartEye=(x,s)=>{ ctx.beginPath();
    ctx.moveTo(x*u,-(eyeY-.075*s)*u);
    ctx.bezierCurveTo((x-.09*s)*u,-(eyeY+.01*s)*u,(x-.055*s)*u,-(eyeY+.1*s)*u,x*u,-(eyeY+.045*s)*u);
    ctx.bezierCurveTo((x+.055*s)*u,-(eyeY+.1*s)*u,(x+.09*s)*u,-(eyeY+.01*s)*u,x*u,-(eyeY-.075*s)*u);
    ctx.fillStyle="#e2607a"; ctx.fill();
    E(x-.028*s,eyeY+.045*s,.02*s,.014*s,-.5,"rgba(255,255,255,.7)"); };
  if(expr==="dizzy"){
    eyeXs.forEach(x=>{ L(x-.055,1.7,x+.055,1.58,.038,ink);
                       L(x-.055,1.58,x+.055,1.7,.038,ink); });
  }else if(expr==="pain"||expr==="fight"){
    eyeXs.forEach((x,i)=>{ const sd=i===0?-1:1;      /* > < squeezed shut */
      L(x-sd*.06,1.7,x+sd*.045,1.64,.04,ink);
      L(x+sd*.045,1.64,x-sd*.06,1.58,.04,ink); });
  }else if(expr==="happy"||expr==="laugh"
      ||(blinking&&["normal","talk","think","shy","angry","plead"].includes(expr))){
    eyeXs.forEach(x=>arcEye(x,false,expr==="laugh"?.048:.04));
  }else if(expr==="sleepy"){
    eyeXs.forEach(x=>arcEye(x,true,.036));
  }else if(expr==="love"){
    eyeXs.forEach(x=>heartEye(x,1));
  }else if(expr==="cool"){
    R(mx-.27*featSpread-.03,1.585,.54*featSpread+.06,.13,.05,"#2e3438");
  }else if(expr==="surprised"){
    /* wide white eyes with a small pupil, like a startled shout */
    eyeXs.forEach(x=>{
      E(x,eyeY,.072,.105,0,"#ffffff");
      ctx.beginPath(); ctx.ellipse(x*u,-eyeY*u,.072*u,.105*u,0,0,Math.PI*2);
      ctx.strokeStyle="rgba(90,60,40,.5)"; ctx.lineWidth=.02*u; ctx.stroke();
      C(x+fX*.015,eyeY-.005,.034,eyeCol);
      C(x+fX*.015+.013,eyeY+.012,.012,"#fff");
    });
  }else{
    const lookX=expr==="think"?.028:expr==="shy"?-.02:0;
    const lookY=expr==="think"?.025:expr==="shy"?-.03:0;
    const big=expr==="plead"||expr==="cry"?1.18:1;
    eyeXs.forEach((x,i)=>{
      const sd=i===0?-1:1;
      const far=side>.5&&((i===0)!==(fDir>0));
      const ew=.07*big*(far?.78:1), eh=.11*big;
      const ix=x+lookX, iy=eyeY+lookY;
      /* 眼白（杏仁形） */
      E(x,eyeY,ew*1.08,eh*1.02,0,"#fffdf8");
      /* 虹膜：上深下淺漸層＋瞳孔＋雙高光 */
      ctx.save();
      ctx.beginPath(); ctx.ellipse(x*u,-eyeY*u,ew*1.08*u,eh*1.02*u,0,0,Math.PI*2);
      ctx.clip();
      const ig=ctx.createLinearGradient(0,-(iy+eh)*u,0,-(iy-eh)*u);
      ig.addColorStop(0,shade(eyeCol,.62));
      ig.addColorStop(.55,eyeCol);
      ig.addColorStop(1,shade(eyeCol,1.55));
      ctx.beginPath(); ctx.ellipse(ix*u,-iy*u,ew*.92*u,eh*.96*u,0,0,Math.PI*2);
      ctx.fillStyle=ig; ctx.fill();
      E(ix,iy-.012,ew*.42,eh*.5,0,"#2b1d16");                 /* 瞳孔 */
      C(ix+ew*.34,iy+eh*.42,.021*big,"#fff");                /* 主高光 */
      C(ix-ew*.3,iy-eh*.4,.012*big,"rgba(255,255,255,.85)"); /* 次高光 */
      ctx.restore();
      /* 上眼線＋眼尾小翅＋兩根睫毛，下眼瞼細線 */
      curve([[x-ew*1.05,eyeY+eh*.32],[x-ew*.4,eyeY+eh*.92],
             [x+ew*.45,eyeY+eh*.9],[x+ew*1.12,eyeY+eh*.42]],.034,ink);
      L(x+sd*ew*1.05,eyeY+eh*.45,x+sd*ew*1.34,eyeY+eh*.66,.026,ink);
      L(x+sd*ew*.55,eyeY+eh*.88,x+sd*ew*.72,eyeY+eh*1.14,.02,ink);
      curve([[x-ew*.85,eyeY-eh*.78],[x,eyeY-eh*1.02],[x+ew*.85,eyeY-eh*.78]],
        .018,"rgba(160,110,85,.55)");
      if(expr==="angry") /* heavy angled lid */
        L(x-ew-.01,eyeY+eh*.72,x+ew+.01,eyeY+eh*.38,.05,skinD);
      if(expr==="cry"||expr==="plead"){ /* watery shine */
        C(x+.02,eyeY+.045,.028,"rgba(255,255,255,.9)");
        C(x-.02,eyeY-.04,.017,"rgba(255,255,255,.85)");
      }
    });
    if(expr==="cry") /* tear streams down both cheeks */
      eyeXs.forEach(x=>{
        curve([[x,1.545],[x+.012,1.47],[x,1.4]],.034,"rgba(140,190,235,.85)");
        E(x,1.385,.026,.04,0,"rgba(140,190,235,.9)");
        E(x-.01,1.4,.01,.018,-.4,"rgba(255,255,255,.8)");
      });
  }
  /* 小鼻子：柔和一點 */
  if(expr!=="dizzy") curve([[mx+.012,1.565],[mx-.008,1.545],[mx+.014,1.532]],
    .02,"rgba(180,120,90,.65)");
  /* mouth */
  const smile=(r,w,col)=>{ ctx.beginPath();
    ctx.arc(mx*u,-1.52*u,r*u,Math.PI*.16,Math.PI*.84);
    ctx.strokeStyle=col||mouthCol; ctx.lineWidth=w*u; ctx.lineCap="round"; ctx.stroke(); };
  const openMouth=(w,h,teeth)=>{
    E(mx,1.475,w,h,0,"#7c3527");
    E(mx,1.475-h*.45,w*.62,h*.45,0,"#d97b6c");              /* tongue */
    if(teeth) R(mx-w*.85,1.475+h*.45,w*1.7,h*.5,.015,"#ffffff");
    ctx.beginPath(); ctx.ellipse(mx*u,-1.475*u,w*u,h*u,0,0,Math.PI*2);
    ctx.strokeStyle=mouthCol; ctx.lineWidth=.022*u; ctx.stroke();
  };
  if(talking&&talkOpen>0){
    openMouth(.042,.028+talkOpen*.04,false);
  }else if(expr==="surprised"){
    openMouth(.052,.082,false);                              /* tall O shout */
  }else if(expr==="laugh"){
    openMouth(.085,.07,true);
  }else if(expr==="happy"){
    if(c.waveT>0||talkOpen>0) openMouth(.068,.055,true);
    else smile(.1,.042);
  }else if(expr==="love"){
    smile(.075,.04); E(mx,1.452,.03,.02,0,"rgba(226,96,122,.55)");
  }else if(expr==="shy"){                                    /* small cat mouth */
    curve([[mx-.055,1.475],[mx-.028,1.45],[mx,1.472]],.03,mouthCol);
    curve([[mx,1.472],[mx+.028,1.45],[mx+.055,1.475]],.03,mouthCol);
  }else if(expr==="angry"||expr==="fight"||expr==="pain"){
    R(mx-.062,1.442,.124,.052,.018,"#ffffff");               /* gritted teeth */
    ctx.beginPath(); ctx.roundRect((mx-.062)*u,-1.494*u,.124*u,.052*u,.018*u);
    ctx.strokeStyle=mouthCol; ctx.lineWidth=.024*u; ctx.stroke();
    [-.031,0,.031].forEach(o=>L(mx+o,1.446,mx+o,1.49,.016,"rgba(140,100,80,.6)"));
    L(mx-.062,1.468,mx+.062,1.468,.016,"rgba(140,100,80,.6)");
  }else if(expr==="cry"){
    openMouth(.055,.06,false);                               /* wail */
  }else if(expr==="dizzy"){
    curve([[mx-.06,1.465],[mx-.03,1.49],[mx,1.465],[mx+.03,1.49],[mx+.06,1.465]],
      .03,mouthCol);                                         /* wavy */
  }else if(expr==="think"){
    L(mx-.01,1.462,mx+.055,1.47,.034,mouthCol);              /* pursed, off-centre */
  }else if(expr==="sleepy"){
    E(mx,1.465,.026,.034,0,"#7c3527");
  }else if(expr==="plead"){
    curve([[mx-.045,1.45],[mx,1.478],[mx+.045,1.45]],.032,mouthCol);
  }else if(expr==="cool"){
    curve([[mx-.05,1.462],[mx+.01,1.452],[mx+.065,1.472]],.034,mouthCol);
  }else{
    smile(.082,.038);
  }
  }
  // accessories (flat shapes, no shadow layer or highlight)
  if(look.acc===1&&!back){                              // glasses (front only)
    [featShift-.17*featSpread,featShift+.17*featSpread].forEach(x=>{
      ctx.beginPath(); ctx.arc(x*u,-1.64*u,.135*u,0,Math.PI*2);
      ctx.strokeStyle="#4a3a30"; ctx.lineWidth=.032*u; ctx.stroke();
    });
    L(featShift-.035,1.68,featShift+.035,1.68,.032,"#4a3a30");
    L(featShift-.3*featSpread,1.7,-.44+headShift,1.66,.028,"#4a3a30"); /* temples */
    L(featShift+.3*featSpread,1.7,.44+headShift,1.66,.028,"#4a3a30");
  } else if(look.acc===2){                              // bow
    E(-.3+headShift,2.0,.15,.09,-.5,"#f2728c"); E(-.04+headShift,2.04,.15,.09,.5,"#f2728c");
    C(-.17+headShift,2.01,.055,"#eec25e");
  } else if(look.acc===3){                              // star clip
    const star=(cx,cy,r,rot,fill)=>{ ctx.save(); ctx.translate(cx*u,-cy*u); ctx.rotate(rot);
      ctx.beginPath();
      for(let i=0;i<10;i++){ const rr=(i%2?r*.45:r)*u,a=i*Math.PI/5-Math.PI/2;
        i?ctx.lineTo(Math.cos(a)*rr,Math.sin(a)*rr):ctx.moveTo(Math.cos(a)*rr,Math.sin(a)*rr); }
      ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); ctx.restore(); };
    star(.32+headShift,1.84,.11,.25,"#eec25e");
  } else if(look.acc===4){                              // headphones
    ctx.beginPath(); ctx.ellipse(headShift*u,-1.63*u,.52*u,.44*u,0,Math.PI*1.02,Math.PI*1.98);
    ctx.strokeStyle="#8d9aa4"; ctx.lineWidth=.07*u; ctx.stroke();
    [-1,1].forEach(sd=>{
      const px=sd<0?-.58+headShift:.43+headShift;
      R(px,1.44,.15,.28,.07,"#eec25e");                      /* flat pad */
      R(px+.035,1.485,.08,.19,.04,"#d9a441");                /* flat cushion */
    });
  } else if(look.acc===5){                              // flower
    for(let i=0;i<5;i++){ const a=i/5*Math.PI*2;
      C(-.36+headShift+Math.cos(a)*.08,1.9+Math.sin(a)*.08,.062,"#f7a8c4"); }
    C(-.36+headShift,1.9,.045,"#eec25e");
  } else if(look.acc===6){                              // bucket hat
    E(headShift,1.89,.4,.23,0,"#f2e3c9");                     /* dome */
    R(headShift-.4,1.85,.8,.09,.04,"#e8d3ac");                 /* band */
    E(headShift,1.81,.56,.1,0,"#e0c896");                     /* wide brim */
  } else if(look.acc===7){                              // headband
    ctx.beginPath();
    ctx.ellipse(headShift*u,-1.66*u,.47*u,.4*u,0,Math.PI*1.08,Math.PI*1.92);
    ctx.strokeStyle="#e58aa5"; ctx.lineWidth=.075*u; ctx.lineCap="round";
    ctx.stroke();
    C(headShift+.4,1.82,.05,"#eec25e");
  }
  /* poop stuck on the head: swirl, drips, green stink waves, orbiting flies */
  if(c.poopT>0){
    ctx.save();
    ctx.globalAlpha=clamp(c.poopT/.5,0,1);
    drawPoop(headShift+.17,2.04,.6,.18);
    E(headShift+.35,1.8,.045,.13,0,"#7a4a26");
    E(headShift-.03,1.87,.04,.1,0,"#8a5a30");
    [-1,0,1].forEach(i=>{
      const wx=headShift+i*.23;
      curve([[wx,2.3],[wx+.07*Math.sin(elapsed*5+i*2),2.47],[wx,2.64]],
        .032,"rgba(110,180,90,.85)");
    });
    for(let i=0;i<3;i++){
      const a=elapsed*(3.1+i*.8)+i*2.1;
      const fx2=headShift+Math.cos(a)*.54, fy2=2.2+Math.sin(a*1.7)*.15;
      E(fx2-.055,fy2+.05,.055,.026,-.6,"rgba(255,255,255,.8)");
      E(fx2+.055,fy2+.05,.055,.026,.6,"rgba(255,255,255,.8)");
      C(fx2,fy2,.037,"#33302c");
    }
    ctx.restore();
  }
  /* ---- expression effects: small shapes floating beside the head ----
     Spawned by setExpression / showBubble (see spawnFx); they rise and
     fade beside the hair, never over the face or the chat bubble. */
  if(c.fx&&c.fx.length){
    c.fx.forEach(p=>{
      const t=1-p.t/p.dur;                       /* 0 → 1 over its life */
      const px=headShift+p.dx+p.vx*t, py=p.dy+p.vy*t;
      let s=p.s*(0.7+0.5*Math.min(1,t*3))*(t>.8?1-(t-.8)*2.2:1);
      if(p.grow) s*=0.55+t*p.grow;
      if(s<=0) return;
      ctx.save(); ctx.globalAlpha=clamp(1.15-t*1.15,0,1)*(p.alpha||1);
      ctx.translate(px*u,-py*u); ctx.rotate(p.rot+t*p.spin);
      const shape=(fill)=>{ ctx.fillStyle=fill; };
      if(p.type==="heart"){
        ctx.beginPath();
        ctx.moveTo(0,.07*s*u);
        ctx.bezierCurveTo(-.11*s*u,-.02*s*u,-.06*s*u,-.12*s*u,0,-.05*s*u);
        ctx.bezierCurveTo(.06*s*u,-.12*s*u,.11*s*u,-.02*s*u,0,.07*s*u);
        shape("#f2728c"); ctx.fill();
        E(-.035*s,.035*s,.025*s,.016*s,-.5,"rgba(255,255,255,.7)");
      }else if(p.type==="star"||p.type==="sparkle"){
        ctx.beginPath();
        const n=p.type==="star"?10:8;
        for(let i=0;i<n;i++){ const r=(i%2?.04:.1)*s*u,a=i*Math.PI/(n/2)-Math.PI/2;
          i?ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r):ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r); }
        ctx.closePath(); shape(p.type==="star"?"#eec25e":"#ffd166"); ctx.fill();
      }else if(p.type==="note"){
        E(-.03*s,-.06*s,.045*s,.034*s,-.4,"#8fc7dd");
        L(.012*s,-.055*s,.012*s,.09*s,.022*s,"#8fc7dd");
        curve([[.012*s,.09*s],[.07*s,.075*s],[.075*s,.03*s]],.026*s,"#8fc7dd");
      }else if(p.type==="sweat"||p.type==="tear"){
        ctx.beginPath();
        ctx.moveTo(0,-.1*s*u);
        ctx.quadraticCurveTo(.07*s*u,.02*s*u,.05*s*u,.06*s*u);
        ctx.quadraticCurveTo(.02*s*u,.11*s*u,-.02*s*u,.11*s*u);
        ctx.quadraticCurveTo(-.07*s*u,.06*s*u,-.05*s*u,.0);
        ctx.quadraticCurveTo(-.03*s*u,-.05*s*u,0,-.1*s*u);
        shape(p.type==="sweat"?"#8fc7dd":"#7ab8e8"); ctx.fill();
        E(-.02*s,-.03*s,.016*s,.03*s,-.3,"rgba(255,255,255,.8)");
      }else if(p.type==="anger"){
        ctx.strokeStyle="#e2604a"; ctx.lineWidth=.035*s*u; ctx.lineCap="round";
        [[0,.09,0,.02],[0,-.09,0,-.02],[.09,0,.02,0],[-.09,0,-.02,0]].forEach(([a,b,cc,d])=>{
          ctx.beginPath(); ctx.moveTo(a*s*u,-b*s*u);
          ctx.quadraticCurveTo((a+cc)*.7*s*u,-(b+d)*.7*s*u,cc*s*u,-d*s*u); ctx.stroke(); });
      }else if(p.type==="exclaim"||p.type==="question"){
        ctx.fillStyle=p.type==="exclaim"?"#ef8f3c":"#8a7fd6";
        ctx.font="900 "+(.24*s*u)+"px 'PingFang TC','Microsoft JhengHei',sans-serif";
        ctx.textAlign="center"; ctx.textBaseline="middle";
        ctx.fillText(p.type==="exclaim"?"!":"?",0,0);
      }else if(p.type==="dots"){
        [-.07,0,.07].forEach((o,i)=>C(o*s,.02*s-Math.abs(i-1)*-.01,.026*s,"#8a6a4f"));
      }else if(p.type==="dust"){          /* soft foot / landing dust puff */
        E(0,0,.13*s,.07*s,0,"rgba(216,186,146,.55)");
        E(-.07*s,.02*s,.08*s,.05*s,0,"rgba(228,204,168,.5)");
        E(.08*s,.015*s,.07*s,.045*s,0,"rgba(205,172,130,.45)");
      }else if(p.type==="ring"){          /* landing / takeoff shock ring */
        ctx.beginPath(); ctx.ellipse(0,0,.34*s*u,.12*s*u,0,0,Math.PI*2);
        ctx.strokeStyle="rgba(255,244,220,.9)"; ctx.lineWidth=.035*u; ctx.stroke();
        ctx.beginPath(); ctx.ellipse(0,0,.24*s*u,.085*s*u,0,0,Math.PI*2);
        ctx.strokeStyle="rgba(216,186,146,.7)"; ctx.lineWidth=.025*u; ctx.stroke();
      }else if(p.type==="speed"){         /* horizontal speed line */
        L(-.17*s,0,.17*s,0,.032*s,"rgba(255,255,255,.9)");
        L(-.1*s,.055*s,.12*s,.055*s,.02*s,"rgba(190,225,235,.8)");
      }else if(p.type==="steam"){         /* angry steam puff */
        C(0,0,.085*s,"rgba(255,255,255,.85)");
        C(-.07*s,-.03*s,.06*s,"rgba(255,255,255,.7)");
        C(.07*s,-.025*s,.065*s,"rgba(240,246,248,.75)");
      }else if(p.type==="impact"){        /* fight impact star burst */
        ctx.beginPath();
        for(let i=0;i<12;i++){ const r=(i%2?.045:.14)*s*u,a=i*Math.PI/6-Math.PI/2;
          i?ctx.lineTo(Math.cos(a)*r,Math.sin(a)*r):ctx.moveTo(Math.cos(a)*r,Math.sin(a)*r); }
        ctx.closePath(); shape("#ffb35c"); ctx.fill();
        C(0,0,.04*s,"#fff3d6");
      }else if(p.type==="stink"){         /* green stink wave */
        ctx.strokeStyle="rgba(110,180,90,.9)"; ctx.lineWidth=.038*s*u;
        ctx.lineCap="round"; ctx.beginPath();
        ctx.moveTo(0,.13*s*u);
        ctx.quadraticCurveTo(.09*s*u,.03*s*u,0,-.05*s*u);
        ctx.quadraticCurveTo(-.09*s*u,-.12*s*u,0,-.17*s*u);
        ctx.stroke();
      }else if(p.type==="splat"){         /* brown splat droplets */
        C(0,0,.075*s,"#7a4a26");
        C(.07*s,.05*s,.048*s,"#8a5a30");
        C(-.065*s,-.04*s,.042*s,"#96683a");
      }else if(p.type==="zzz"){
        ctx.fillStyle="#8a7fd6";
        ctx.font="900 "+(.17*s*u)+"px 'PingFang TC','Microsoft JhengHei',sans-serif";
        ctx.textAlign="center"; ctx.textBaseline="middle";
        ctx.fillText("Z",0,0);
      }
      ctx.restore();
    });
    ctx.globalAlpha=1;
  }
  ctx.restore();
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
function rebuildLook(c){ /* flat drawing reads c.look every frame */ }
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
