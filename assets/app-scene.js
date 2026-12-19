/* 聊聊基地 — app-scene.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ============ Three.js 真 3D 場景 ============
   大廳／單人房以 Three.js 即時建模（家具固定、不可搬移
   不可轉向），人物是面向鏡頭的 sprite 圖層在 3D 空間走動，
   前後遮擋由深度緩衝處理。每件家具另有一份隱形佔地資料
   （SCENE_PIECES）做碰撞／尋路／支撐面。走路用
   char-walk.webp 三方向（前／側／後）各 4 幀循環。
   World coords: x right-down, z left-down. */
const wrap=$("#sceneWrap"), sceneEl=$("#scene"), labelsEl=$("#labels");
let sceneOK=false, zoom=1;
/* false = 預設 fit：大廳自動填滿可用區（見 computeView），視窗
   resize、聊天面板收合／開啟都維持 fit；使用者手動縮放（+/−、
   滾輪、捏合）或拖曳平移後改 true，之後可用區變化只補償
   zoom/pan 保持絕對大小與位置，不強制拉回預設。雙擊場景
   （resetView）回到預設 fit 並清掉手動狀態。 */
let viewManual=false;
/* 等角投影：地板兩軸 (.866,.425)／(-.866,.425) 左右，
   viewTilt 依場景圖實際地板角度校準（大廳 .85／單人房 .89，
   applySceneSet 切換），人物腳下座標與圖面地板嚴密貼合。
   所有投影走 P()；逆運算在 app-actions.js 的 floorPoint
   用同一組函數。 */
const viewTilt=.85;
const tiltAxisX=()=>Math.SQRT1_2;
const tiltHeightScale=()=>.799;
let chatOpen=1; /* 1 = chat panel open, 0 = collapsed (animated) */
let S=40, ox=0, oy=0, viewW=800, viewH=600;
const isSmallScreen=()=>!floatWin&&(Math.min(innerWidth,innerHeight)<560
  ||/Mobi|Android|iPhone/.test(navigator.userAgent));
/* 大廳 17.16x17.16、單人房 13.2x13.2（世界單位）；
   wall／thick 是 3D 牆高／平台厚，供 fit 計算。 */
const HALL_ROOM={x:8.58,z:8.58,wall:4.7,thick:.68,bg:"#2a2438"};
const PERSONAL_ROOM={x:6.6,z:6.6,wall:4.3,thick:.68,bg:"#2a2438"};
let ROOM=HALL_ROOM;
/* Character-centre limit for the current scene (pad = clearance from
   the floor edge; .32 is the usual walking limit). */
const worldLimit=pad=>ROOM.x-(pad===undefined?.32:pad);
/* Hall coordinates arriving over the network are always hall-sized,
   even while I am looking at my personal room. */
const hallLimit=pad=>HALL_ROOM.x-(pad===undefined?.32:pad);
const CHAR_SCALE=1.72; /* 人物對 3D 家具的比例 */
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
/* ---- 場景圖家具的隱形資料（碰撞／支撐／遮擋）----
   每件一列：[名稱, x0,x1,z0,z1（佔地）, 高度, 支撐面高
   （0＝不能站）, 圖面輪廓多邊形（圖片比例座標）]。
   家具畫死在場景圖裡，這份資料只讓人物走路時繞開它、
   被抓起來時能放到沙發／桌／床上、走到它後面時被遮住。 */
const HALL_PIECES=[
 ["盆栽",-8.3,-6.8,6.7,8.3,2.6,0],
 ["電視櫃",-8.4,-6.9,1.5,6.0,2.6,0],
 ["書櫃",-8.2,-7.2,-4.5,-0.5,4.5,0],
 ["共用長桌",-7.0,-2.6,-7.4,-2.4,1.5,1.5],
 ["窗邊盆栽",-3.1,-1.7,-8.4,-7.1,2.8,0],
 ["沙發",-1.5,3.5,-8.4,-6.4,2.1,1.15],
 ["茶几",-0.6,2.6,-5.9,-3.9,.9,.9],
 ["唱片櫃",4.6,7.0,-8.4,-7.0,1.4,0],
 ["落地燈",3.7,4.4,-8.3,-7.5,3.5,0],
 ["扶手椅",6.2,8.3,-5.4,-3.3,2.0,1.1],
 ["邊几",5.0,6.2,-2.8,-1.6,1.1,1.08],
 ["扶手椅",3.9,5.8,-1.0,0.9,2.0,1.1],
 ["盆栽",7.0,8.4,-8.4,-7.0,2.2,0],
 ["盆栽",7.2,8.4,0.9,2.3,2.0,0],
 ["火盆",2.0,3.8,5.0,6.8,1.1,0],
];
const ROOM_PIECES=[
 ["床",-6.4,-3.2,-4.5,0.7,2.2,1.3],
 ["床頭櫃",-3.0,-1.9,-4.6,-3.5,1.2,0],
 ["盆栽",-1.7,-0.3,-6.5,-5.1,2.9,0],
 ["衣櫃",-6.4,-4.9,1.2,4.2,4.2,0],
 ["書櫃",-6.4,-5.5,4.5,6.5,4.5,0],
 ["落地燈",-4.9,-4.2,0.6,1.3,3.5,0],
 ["扶手椅",-4.3,-2.4,2.9,4.8,2.0,1.1],
 ["邊几",-4.1,-2.9,5.3,6.4,1.1,1.06],
 ["書桌",1.2,4.6,-6.4,-4.9,1.6,1.55],
 ["書桌椅",2.3,3.5,-4.6,-3.5,2.3,1.05],
 ["梳妝櫃",5.0,6.4,-4.2,-1.2,1.8,0],
 ["盆栽",4.7,5.9,-6.4,-5.1,2.1,0],
 ["盆栽",5.2,6.5,5.2,6.5,2.1,0],
 ["石缽",2.7,4.5,3.9,5.7,1.0,0],
];
function makePiece(row){
  const [name,x0,x1,z0,z1,h,top]=row;
  const item={name,x:(x0+x1)/2,z:(z0+z1)/2,w:x1-x0,d:z1-z0,h,rot:0,
    rect:{x0,x1,z0,z1},surfaces:[],extraSolids:[]};
  if(top) item.surfaces=[{name,h:top,w:item.w*.92,d:item.d*.92}];
  else item.extraSolids=[{name,h,w:item.w,d:item.d}];
  return item;
}
const HALL_ITEMS=HALL_PIECES.map(makePiece);
const ROOM_ITEMS=ROOM_PIECES.map(makePiece);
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
const STEP_UP=.45, CHAR_R=.42;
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
const markerObj={x:0,z:0,y:0,alpha:0};
const motionQuery=matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion=motionQuery.matches;
if(motionQuery.addEventListener) motionQuery.addEventListener("change",e=>{ reducedMotion=e.matches; });
const excelOpen=()=>$("#excel").classList.contains("show");
function P(x,y,z){ return [ox+(x-z)*tiltAxisX()*S,
  oy+(x+z)*0.5*S*viewTilt-(y||0)*S*tiltHeightScale()]; }
/* ---------- Three.js 真 3D 場景 ----------
   大廳／單人房以 Three.js 即時建模（家具固定、不可搬移），
   人物是面向鏡頭的 sprite 圖層（走路三方向 4 幀循環），
   前後遮擋由深度緩衝自然處理；碰撞／尋路／支撐面仍用
   SCENE_PIECES 的隱形佔地資料。鏡頭是等角正交投影，
   與 P() 座標公式完全一致（標籤／點擊逆運算共用）。 */
const CHAR_IMGS={};
["char-front","char-side","char-back","act-wave",
 "act-jump","act-slap","act-kick","act-throw"].forEach(name=>{
  const img=new Image();
  img.src=window.F2_DATA[name];
  CHAR_IMGS[name]=img;
});
/* ---- 二進位素材（base64 文字檔）----
   公開版 GitHub 只能推文字檔：3D 模型／PBR 貼圖／人物圖
   以 base64 存在 assets/bin-data-01.js…15.js（逐檔 <800KB，
   index.html 依序載入、大檔切段跨檔接續），這裡解回 Blob
   URL 給 Three.js 載入。原始二進位檔（models/*.glb、
   tex/*.webp、char-*.webp）已移除、不必推送；key 就是
   原本 assets/ 底下的相對路徑。 */
const _binURLCache={};
function binURL(key,mime){
  if(_binURLCache[key]) return _binURLCache[key];
  const b64=window.BIN_DATA&&window.BIN_DATA[key];
  if(!b64){ console.warn("bin data missing",key);
    return new URL("assets/"+key,document.baseURI).href; }
  const bin=atob(b64), bytes=new Uint8Array(bin.length);
  for(let i=0;i<bin.length;i++) bytes[i]=bin.charCodeAt(i);
  delete window.BIN_DATA[key]; /* 解完釋放 base64 字串 */
  const url=URL.createObjectURL(new Blob([bytes],
    {type:mime||"application/octet-stream"}));
  _binURLCache[key]=url; return url;
}
const WALK_SHEET_URL=binURL("char-walk.webp","image/webp");
let renderer=null, threeScene=null, camera=null;
let hallGroup=null, roomGroup=null, markerMesh=null, windMesh=null;
const projMeshes=[];
/* ---- CC0 資源（Poly Haven，免費 CC0 授權，來源清單見
   assets/CREDITS-cc0.txt）：真實掃描家具模型（models/*.glb，
   gltfpack meshopt 壓縮＋WebP 貼圖）與 PBR 貼圖（tex/*.webp，
   diffuse／normal／roughness），二進位以 base64 存在
   bin-data-*.js、經 binURL() 解回（見上）。模型非同步
   載入、逐件浮現，載入前場景骨架（地板牆面光影）已可
   走動，碰撞資料不變。 */
const _matCache={};
function mat(color,rough,emis){
  const key=color+"|"+(rough||.85)+"|"+(emis||"");
  if(!_matCache[key]) _matCache[key]=new THREE.MeshStandardMaterial({
    color,roughness:rough===undefined?.85:rough,metalness:0,
    emissive:emis||0x000000,emissiveIntensity:emis? .8:0,
    envMapIntensity:.5});
  return _matCache[key];
}
const brassMat=()=>new THREE.MeshStandardMaterial({color:0xc59a4a,
  roughness:.32,metalness:.92,envMapIntensity:1.15});
const blackMetalMat=()=>new THREE.MeshStandardMaterial({color:0x232120,
  roughness:.42,metalness:.75,envMapIntensity:.9});
/* PBR 貼圖材質：同一張貼圖不同 repeat 各自 clone（共用圖片） */
const _texCache={};
function loadTex(file,srgb){
  if(!_texCache[file]){
    const t=new THREE.TextureLoader().load(
      binURL("tex/"+file,"image/webp"));
    t.wrapS=t.wrapT=THREE.RepeatWrapping;
    t.anisotropy=4;
    if(srgb) t.colorSpace=THREE.SRGBColorSpace;
    _texCache[file]=t;
  }
  return _texCache[file];
}
function pbrMat(name,rx,ry,tint,roughMul){
  const key=name+"|"+rx+"|"+ry+"|"+(tint||"")+"|"+(roughMul||1);
  if(_matCache[key]) return _matCache[key];
  const cloneTex=(file,srgb)=>{
    const t=loadTex(file,srgb).clone();
    t.repeat.set(rx,ry); t.needsUpdate=true; return t;
  };
  const m=new THREE.MeshStandardMaterial({
    map:cloneTex(name+"_Diffuse.webp",true),
    normalMap:cloneTex(name+"_nor_gl.webp",false),
    roughnessMap:cloneTex(name+"_Rough.webp",false),
    color:tint||0xffffff,roughness:roughMul||1,metalness:0,
    envMapIntensity:.45});
  m.normalScale=new THREE.Vector2(.85,.85);
  _matCache[key]=m; return m;
}
function fabricMat(rx,ry,tint){
  const key="fabric|"+rx+"|"+ry+"|"+tint;
  if(_matCache[key]) return _matCache[key];
  const cloneTex=file=>{
    const t=loadTex(file,false).clone();
    t.repeat.set(rx,ry); t.needsUpdate=true; return t;
  };
  const m=new THREE.MeshStandardMaterial({color:tint,roughness:.94,
    normalMap:cloneTex("fabric_pattern_05_nor_gl.webp"),
    roughnessMap:cloneTex("fabric_pattern_05_Rough.webp"),
    envMapIntensity:.3});
  _matCache[key]=m; return m;
}
function boxM(parent,w,h,d,material,x,y,z,ry,rz,rx){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material);
  m.position.set(x,y,z);
  if(ry)m.rotation.y=ry; if(rz)m.rotation.z=rz; if(rx)m.rotation.x=rx;
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
function box(parent,w,h,d,color,x,y,z,ry,rz){
  return boxM(parent,w,h,d,mat(color),x,y,z,ry,rz);
}
function rbox(parent,w,h,d,material,x,y,z,ry,rz,radius){
  const r=Math.min(radius===undefined?.09:radius,w/2.01,h/2.01,d/2.01);
  const m=new THREE.Mesh(
    new THREE.RoundedBoxGeometry(w,h,d,3,Math.max(.01,r)),material);
  m.position.set(x,y,z); if(ry)m.rotation.y=ry; if(rz)m.rotation.z=rz;
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
const _geoCache={};
function cylM(parent,rt,rb,h,material,x,y,z,seg){
  const key="c"+rt+"|"+rb+"|"+h+"|"+(seg||24);
  if(!_geoCache[key])
    _geoCache[key]=new THREE.CylinderGeometry(rt,rb,h,seg||24);
  const m=new THREE.Mesh(_geoCache[key],material);
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  parent.add(m); return m;
}
function cyl(parent,rt,rb,h,color,x,y,z,seg){
  return cylM(parent,rt,rb,h,mat(color),x,y,z,seg);
}
function sph(parent,r,color,x,y,z,sx,sy,sz){
  const key="s"+r;
  if(!_geoCache[key]) _geoCache[key]=new THREE.SphereGeometry(r,20,15);
  const m=new THREE.Mesh(_geoCache[key],mat(color));
  m.position.set(x,y,z); m.scale.set(sx||1,sy||1,sz||1);
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
let _seed3=7;
const rnd3=()=>{ _seed3=(_seed3*16807)%2147483647; return _seed3/2147483647; };

/* ---- CC0 模型載入／擺放 ----
   placeModel(parent,id,{x,y,z,ry,w,d,h,tint})：把模型縮放到
   指定佔地（與碰撞資料同一份尺寸），中心對齊 (x,z)、底面貼 y。
   同一模型多次使用共用幾何與材質（clone）。 */
const _modelCache={}, _modelWaiters={}, modelAnims=[];
const _deferredRoomModels=[];
let _gltfLoader=null;
const _modelQueue=[]; let _modelActive=0;
function _pumpModelQueue(){
  while(_modelActive<2&&_modelQueue.length){
    const job=_modelQueue.shift(); _modelActive++;
    job(()=>{ _modelActive--;
      setTimeout(_pumpModelQueue,24); });
  }
}
function loadModel(id,cb){
  if(_modelCache[id]){ cb(_modelCache[id]); return; }
  if(_modelWaiters[id]){ _modelWaiters[id].push(cb); return; }
  _modelWaiters[id]=[cb];
  if(!_gltfLoader){
    _gltfLoader=new THREE.GLTFLoader();
    if(window.MeshoptDecoder)
      _gltfLoader.setMeshoptDecoder(window.MeshoptDecoder);
  }
  _modelQueue.push(done=>{
  _gltfLoader.load(
    binURL("models/"+id+".glb","model/gltf-binary"),
    gltf=>{
      const root=gltf.scene;
      root.traverse(o=>{
        if(o.isMesh){ o.castShadow=true; o.receiveShadow=true;
          const ms=Array.isArray(o.material)?o.material:[o.material];
          ms.forEach(mm=>{ if(mm) mm.envMapIntensity=.55; }); }
      });
      _modelCache[id]=root;
      (_modelWaiters[id]||[]).forEach(fn=>fn(root));
      delete _modelWaiters[id];
      done();
    },
    undefined,
    err=>{ console.warn("model load failed",id,err);
      delete _modelWaiters[id]; done(); });
  });
  _pumpModelQueue();
}
function placeModel(parent,id,o){
  const holder=new THREE.Group();
  holder.position.set(o.x,o.y||0,o.z);
  holder.rotation.y=o.ry||0;
  parent.add(holder);
  const doLoad=()=>loadModel(id,root=>{
    const inst=root.clone(true);
    if(o.tint) inst.traverse(m=>{
      if(m.isMesh){
        m.material=(Array.isArray(m.material)?m.material:[m.material])
          .map(mm=>{ const c=mm.clone(); c.color=new THREE.Color(o.tint);
            return c; });
        if(m.material.length===1) m.material=m.material[0];
      }
    });
    const bb=new THREE.Box3().setFromObject(inst);
    const size=new THREE.Vector3(); bb.getSize(size);
    const ctr=new THREE.Vector3(); bb.getCenter(ctr);
    const sx=o.w?o.w/size.x:(o.s||1);
    const sy=o.h?o.h/size.y:(o.s||sx);
    const sz=o.d?o.d/size.z:(o.s||sx);
    const scaler=new THREE.Group();
    scaler.scale.set(sx,sy,sz);
    inst.position.set(-ctr.x,-bb.min.y,-ctr.z);
    scaler.add(inst); holder.add(scaler);
    holder.scale.setScalar(.92);
    modelAnims.push({holder,t0:performance.now()});
    if(renderer) renderer.shadowMap.needsUpdate=true;
  });
  /* 單人房模型等第一次進房才載入，大廳先開 */
  if(parent.userData&&parent.userData.deferModels)
    _deferredRoomModels.push(doLoad);
  else doLoad();
  return holder;
}
/* 模型浮現動畫＋塵埃微粒（drawScene 每幀呼叫） */
const dustGroups=[];
function updateSceneFx(){
  const now=performance.now();
  for(let i=modelAnims.length-1;i>=0;i--){
    const a=modelAnims[i], p=Math.min(1,(now-a.t0)/450);
    const e=1-Math.pow(1-p,3);
    a.holder.scale.setScalar(.92+.08*e);
    if(p>=1){ a.holder.scale.setScalar(1); modelAnims.splice(i,1); }
  }
  fireLights.forEach(f=>{
    const n=Math.sin(ambientT*11+f.phase)*.5
      +Math.sin(ambientT*23+f.phase*2)*.3
      +Math.sin(ambientT*5.3+f.phase)*.2;
    f.light.intensity=f.base*(1+n*.16);
    f.flames.forEach((fl,i)=>{
      fl.scale.set(1+n*.08,1+n*.14*(i+1)/2,1+n*.08);
      fl.rotation.y=ambientT*(1.2+i*.5)+f.phase;
    });
  });
  dustGroups.forEach((g,i)=>{
    g.position.y=Math.sin(ambientT*.16+i*1.7)*.14;
    g.rotation.y=ambientT*.008*(i? -1:1);
  });
}
function makeDust(parent,x0,x1,z0,z1){
  const n=200, pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    pos[i*3]=x0+rnd3()*(x1-x0);
    pos[i*3+1]=.3+rnd3()*3.6;
    pos[i*3+2]=z0+rnd3()*(z1-z0);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  const cv=document.createElement("canvas"); cv.width=cv.height=64;
  const cx=cv.getContext("2d");
  const gr=cx.createRadialGradient(32,32,0,32,32,32);
  gr.addColorStop(0,"rgba(255,236,200,1)");
  gr.addColorStop(.4,"rgba(255,220,170,.45)");
  gr.addColorStop(1,"rgba(255,220,170,0)");
  cx.fillStyle=gr; cx.fillRect(0,0,64,64);
  const tex=new THREE.CanvasTexture(cv);
  const pts=new THREE.Points(geo,new THREE.PointsMaterial({
    size:.085,map:tex,transparent:true,opacity:.32,
    depthWrite:false,blending:THREE.AdditiveBlending}));
  parent.add(pts); dustGroups.push(pts);
  return pts;
}
/* 燈光光暈 sprite */
let _glowTex=null;
function glowSprite(parent,x,y,z,scale,opacity){
  if(!_glowTex){
    const cv=document.createElement("canvas"); cv.width=cv.height=128;
    const cx=cv.getContext("2d");
    const gr=cx.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,"rgba(255,214,150,.9)");
    gr.addColorStop(.35,"rgba(255,190,110,.32)");
    gr.addColorStop(1,"rgba(255,180,100,0)");
    cx.fillStyle=gr; cx.fillRect(0,0,128,128);
    _glowTex=new THREE.CanvasTexture(cv);
  }
  const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:_glowTex,
    transparent:true,opacity:opacity===undefined?.75:opacity,
    depthWrite:false,blending:THREE.AdditiveBlending}));
  sp.position.set(x,y,z); sp.scale.set(scale,scale,1);
  sp.renderOrder=8; parent.add(sp); return sp;
}
/* 窗外黃昏景色／電視畫面：程序繪製的畫布貼圖（山巒＋落日） */
function landscapeTexture(w,h,seed,dusk){
  const cv=document.createElement("canvas"); cv.width=w; cv.height=h;
  const cx=cv.getContext("2d");
  let s=seed; const rnd=()=>{ s=(s*16807)%2147483647; return s/2147483647; };
  const sky=cx.createLinearGradient(0,0,0,h);
  if(dusk){ sky.addColorStop(0,"#2e4460"); sky.addColorStop(.45,"#7a6a72");
    sky.addColorStop(.72,"#d99a5b"); sky.addColorStop(1,"#f2c078"); }
  else{ sky.addColorStop(0,"#8fb8d8"); sky.addColorStop(.55,"#cfe0e2");
    sky.addColorStop(1,"#f4dcb0"); }
  cx.fillStyle=sky; cx.fillRect(0,0,w,h);
  const sunX=w*(.62+rnd()*.15), sunY=h*.66;
  const sg=cx.createRadialGradient(sunX,sunY,0,sunX,sunY,h*.55);
  sg.addColorStop(0,"rgba(255,240,205,.95)");
  sg.addColorStop(.18,"rgba(255,205,130,.55)");
  sg.addColorStop(1,"rgba(255,190,110,0)");
  cx.fillStyle=sg; cx.fillRect(0,0,w,h);
  cx.fillStyle="#fff3d4";
  cx.beginPath(); cx.arc(sunX,sunY,h*.055,0,7); cx.fill();
  const ridge=(base,amp,color)=>{
    cx.fillStyle=color; cx.beginPath(); cx.moveTo(0,h);
    let y=base;
    for(let x=0;x<=w;x+=w/28){
      y=base+(rnd()-.5)*amp;
      cx.lineTo(x,y);
    }
    cx.lineTo(w,h); cx.closePath(); cx.fill();
  };
  ridge(h*.58,h*.16,dusk?"#4a5468":"#7d97a8");
  ridge(h*.7,h*.15,dusk?"#37404e":"#5d7a72");
  ridge(h*.84,h*.12,dusk?"#232a30":"#3e5a4a");
  /* 近景樹影 */
  cx.fillStyle=dusk?"#171d20":"#2c4638";
  for(let i=0;i<26;i++){
    const x=rnd()*w, th=h*(.1+rnd()*.16), tw=th*.34;
    cx.beginPath();
    cx.moveTo(x-tw/2,h); cx.lineTo(x,h-th); cx.lineTo(x+tw/2,h);
    cx.closePath(); cx.fill();
  }
  const tex=new THREE.CanvasTexture(cv);
  tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}
/* 窗簾：波浪布面 */
/* ---- 無牆開放空間：黃昏露台／庭院 ----
   不做牆壁與正方形房間：不規則圓角木平台＋草地碎石＋樹籬
   花槽＋竹編屏風片段＋涼棚＋串燈＋遠山城市天際線。家具與
   碰撞座標不變，空間感靠地景與光影分區。 */
const fireLights=[];
function skylineTexture(seed){
  const cv=document.createElement("canvas"); cv.width=1024; cv.height=256;
  const cx=cv.getContext("2d");
  let s=seed; const rnd=()=>{ s=(s*16807)%2147483647; return s/2147483647; };
  /* 遠山 */
  cx.fillStyle="rgba(52,58,84,.85)";
  cx.beginPath(); cx.moveTo(0,256);
  let y=120;
  for(let x=0;x<=1024;x+=64){ y=95+rnd()*70; cx.lineTo(x,y); }
  cx.lineTo(1024,256); cx.closePath(); cx.fill();
  /* 城市剪影＋燈火 */
  let x=-10;
  while(x<1024){
    const bw=34+rnd()*70, bh=60+rnd()*120;
    cx.fillStyle=`rgba(${26+rnd()*14|0},${30+rnd()*12|0},${48+rnd()*16|0},.96)`;
    cx.fillRect(x,256-bh,bw,bh);
    for(let wy=256-bh+10;wy<246;wy+=13)
      for(let wx=x+6;wx<x+bw-8;wx+=11)
        if(rnd()<.42){
          cx.fillStyle=rnd()<.8?"rgba(255,205,130,.95)"
            :"rgba(190,220,255,.9)";
          cx.fillRect(wx,wy,4.5,6);
        }
    x+=bw+4+rnd()*16;
  }
  const tex=new THREE.CanvasTexture(cv);
  tex.colorSpace=THREE.SRGBColorSpace;
  return tex;
}
function backdrop(parent,X,seed){
  const mat1=new THREE.MeshBasicMaterial({
    map:skylineTexture(seed),transparent:true,depthWrite:false,fog:false});
  const north=new THREE.Mesh(new THREE.PlaneGeometry(96,17),mat1);
  north.position.set(0,4.2,-X-21); parent.add(north);
  const west=new THREE.Mesh(new THREE.PlaneGeometry(96,17),
    new THREE.MeshBasicMaterial({
      map:skylineTexture(seed+7),transparent:true,depthWrite:false,
      fog:false}));
  west.position.set(-X-21,4.2,0); west.rotation.y=Math.PI/2;
  parent.add(west);
  /* 星空 */
  const n=420,pos=new Float32Array(n*3);
  for(let i=0;i<n;i++){
    const a=Math.PI*(0.65+rnd3()*0.95), r=58+rnd3()*14;
    pos[i*3]=Math.cos(a)*r;
    pos[i*3+1]=13+rnd3()*30;
    pos[i*3+2]=Math.sin(a)*r-8;
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(pos,3));
  const stars=new THREE.Points(geo,new THREE.PointsMaterial({
    color:0xfff2d8,size:.16,transparent:true,opacity:.85,
    depthWrite:false,fog:false}));
  parent.add(stars);
  /* 月亮 */
  const mcv=document.createElement("canvas"); mcv.width=mcv.height=128;
  const mc=mcv.getContext("2d");
  const mg=mc.createRadialGradient(64,64,20,64,64,64);
  mg.addColorStop(0,"rgba(255,246,220,1)");
  mg.addColorStop(.42,"rgba(255,240,205,.95)");
  mg.addColorStop(.5,"rgba(255,236,190,.35)");
  mg.addColorStop(1,"rgba(255,236,190,0)");
  mc.fillStyle=mg; mc.fillRect(0,0,128,128);
  mc.fillStyle="#fff8e2";
  mc.beginPath(); mc.arc(64,64,27,0,7); mc.fill();
  mc.fillStyle="rgba(220,205,175,.5)";
  [[52,54,6],[74,72,8],[66,46,4]].forEach(([a,b,r])=>{
    mc.beginPath(); mc.arc(a,b,r,0,7); mc.fill(); });
  const moonTex=new THREE.CanvasTexture(mcv);
  moonTex.colorSpace=THREE.SRGBColorSpace;
  const moon=new THREE.Sprite(new THREE.SpriteMaterial({
    map:moonTex,transparent:true,depthWrite:false,fog:false}));
  moon.position.set(-X-13,17.5,-X-16); moon.scale.set(9,9,1);
  parent.add(moon);
  /* 遠樹：圓蓬樹冠＋樹幹 */
  const treeMat=pbrMat("forest_leaves_02",2,2,0x5c7052);
  const trunkMat=mat(0x3d2c1e,1);
  const mkTree=(tx,tz,sc)=>{
    const g=new THREE.Group(); g.position.set(tx,-.7,tz);
    g.scale.setScalar(sc); parent.add(g);
    cylM(g,.14,.2,1.7,trunkMat,0,.85,0,8);
    [[0,2.6,0,1.35],[-.8,2.1,.2,.95],[.8,2.2,-.15,1.0],[.1,3.3,-.2,.9]]
      .forEach(([ox,oy,oz,r])=>{
        const b=sph(g,r,0x40543c,ox,oy,oz,1,.85,1);
        b.material=treeMat; b.castShadow=false;
      });
  };
  for(let i=0;i<9;i++){
    const along=-X-3+i*(2*X+6)/8+rnd3()*1.6;
    mkTree(along,-X-6.8-rnd3()*3.2,.95+rnd3()*.55);
    mkTree(-X-6.8-rnd3()*3.2,along,.95+rnd3()*.55);
  }
  /* 草叢與小花（instanced，平台外） */
  const tuft=new THREE.InstancedMesh(
    new THREE.ConeGeometry(.16,.5,6),mat(0x4e6a44,1),240);
  const flower=new THREE.InstancedMesh(
    new THREE.SphereGeometry(.07,8,6),mat(0xe8c8d8,.7),90);
  const dummy=new THREE.Object3D();
  let ti=0,fi=0,guard=0;
  while((ti<240||fi<90)&&guard++<3000){
    const a=rnd3()*Math.PI*2, r=X+2.2+rnd3()*13;
    const px=Math.cos(a)*r, pz=Math.sin(a)*r;
    if(ti<240){
      dummy.position.set(px,-.5,pz);
      dummy.scale.setScalar(.8+rnd3()*1.1);
      dummy.rotation.y=rnd3()*3; dummy.updateMatrix();
      tuft.setMatrixAt(ti++,dummy.matrix);
    }
    if(fi<90&&rnd3()<.5){
      dummy.position.set(px+.3,-.42,pz+.2);
      dummy.scale.setScalar(.8+rnd3()*.7);
      dummy.updateMatrix();
      flower.setMatrixAt(fi++,dummy.matrix);
    }
  }
  tuft.count=ti; flower.count=fi;
  tuft.instanceMatrix.needsUpdate=true;
  flower.instanceMatrix.needsUpdate=true;
  parent.add(tuft,flower);
}
function deckShape(half,radius,bulge){
  const s=new THREE.Shape(), h=half, r=radius;
  s.moveTo(-h+r,-h-bulge*.4);
  s.lineTo(h-r,-h-bulge*.4);
  s.quadraticCurveTo(h+bulge,-h-bulge*.4,h+bulge*.55,-h+r);
  s.lineTo(h+bulge*.55,h-r);
  s.quadraticCurveTo(h+bulge*.55,h+bulge,h-r,h+bulge);
  s.lineTo(-h+r,h+bulge);
  s.quadraticCurveTo(-h-bulge,h+bulge,-h-bulge*.55,h-r);
  s.lineTo(-h-bulge*.55,-h+r);
  s.quadraticCurveTo(-h-bulge*.55,-h-bulge*.4,-h+r,-h-bulge*.4);
  return s;
}
function buildOpenShell(parent,dims,kind){
  const X=dims.x;
  /* 草地＋碎石環 */
  const grass=new THREE.Mesh(new THREE.CircleGeometry(36,48),
    pbrMat("leafy_grass",24,24,0x48563f));
  grass.rotation.x=-Math.PI/2; grass.position.y=-.72;
  grass.receiveShadow=true; parent.add(grass);
  const gravel=new THREE.Mesh(new THREE.CircleGeometry(X*1.62,48),
    pbrMat("gravel_floor",14,14,0x8f7a5e));
  gravel.rotation.x=-Math.PI/2; gravel.position.y=-.68;
  gravel.receiveShadow=true; parent.add(gravel);
  /* 不規則圓角木平台 */
  const shape=deckShape(X+.55,3.4,.85);
  const deckGeo=new THREE.ExtrudeGeometry(shape,
    {depth:.68,bevelEnabled:true,bevelThickness:.07,bevelSize:.09,
     bevelSegments:2,curveSegments:20});
  const deck=new THREE.Mesh(deckGeo,[
    pbrMat("wood_floor_deck",.21,.21,0xb0987c),
    pbrMat("japanese_stone_wall",.5,.5,0x9a8f82)]);
  deck.rotation.x=-Math.PI/2;
  deck.position.y=.02;
  deck.castShadow=false; deck.receiveShadow=true; parent.add(deck);
  /* 平台邊緣燈帶（黃銅鑲邊） */
  const rimPts=shape.getPoints(72).map(p=>
    new THREE.Vector3(p.x,.045,-p.y));
  const rimGeo=new THREE.BufferGeometry().setFromPoints(rimPts);
  const rim=new THREE.LineLoop(rimGeo,new THREE.LineBasicMaterial({
    color:0xd8a85c,transparent:true,opacity:.55}));
  parent.add(rim);
  /* 前緣踏石小徑＋花槽（走道外，不擋路） */
  const stoneMat=pbrMat("japanese_stone_wall",1,1,0xb8aa98);
  for(let i=0;i<6;i++){
    const t=i/5, px=-2.6+t*5.2, pz=X-1.1-Math.sin(t*Math.PI)*1.5;
    const st=cylM(parent,.62,.7,.09,stoneMat,px,.05,pz,9);
    st.scale.z=.78; st.castShadow=false;
  }
  [[-X+.4,X+.35],[X-.4,X+.35]].forEach(([px,pz])=>{
    boxM(parent,2.6,.55,.8,stoneMat,px,.18,pz);
    const leaf=pbrMat("forest_leaves_02",2,1,0x8aa478);
    rbox(parent,2.5,.55,.75,leaf,px,.68,pz,0,0,.26);
    for(let i=0;i<7;i++)
      sph(parent,.09,[0xe8a8b8,0xf2d8a8,0xd88a7a][i%3],
        px-1+i*.34,.98,pz+(rnd3()-.5)*.4).castShadow=false;
  });
  backdrop(parent,X,kind==="hall"?31:97);
  /* 樹籬花槽：北／西兩側低矮綠籬（不擋視線） */
  hedgeRow(parent,0,-X-.95,2*X+1.6,0);
  hedgeRow(parent,-X-.95,0,2*X+1.6,Math.PI/2);
  makeDust(parent,-X+1,X-1,-X+1,X-1);
}
function hedgeRow(parent,x,z,len,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  boxM(g,len,.62,.95,pbrMat("japanese_stone_wall",len/2.2,.6,0xa89a8a),
    0,-.05,0);
  const leaf=pbrMat("forest_leaves_02",len/1.6,1,0x8aa478);
  rbox(g,len,.95,1.0,leaf,0,.62,0,0,0,.42);
  const n=Math.floor(len/2.6);
  const blob=new THREE.InstancedMesh(
    new THREE.SphereGeometry(.55,12,9),leaf,n);
  const dummy=new THREE.Object3D();
  for(let i=0;i<n;i++){
    dummy.position.set(-len/2+(i+.5)*(len/n),
      1.08+rnd3()*.14,(rnd3()-.5)*.3);
    dummy.scale.set(1.5,.72,1);
    dummy.updateMatrix();
    blob.setMatrixAt(i,dummy.matrix);
  }
  blob.instanceMatrix.needsUpdate=true;
  blob.castShadow=true; blob.receiveShadow=true; g.add(blob);
  return g;
}
function bambooScreen(parent,x,z,w,h,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  const frame=pbrMat("dark_wood",1,2,0xa87f5c);
  boxM(g,.16,h,.16,frame,-w/2,h/2,0);
  boxM(g,.16,h,.16,frame,w/2,h/2,0);
  boxM(g,w+.2,.16,.14,frame,0,h-.02,0);
  boxM(g,w+.2,.14,.14,frame,0,.32,0);
  const panel=boxM(g,w-.1,h-.55,.07,
    pbrMat("bamboo_wall_02",w/2.4,(h-.55)/2.4,0xd8c2a2),
    0,(h+.3)/2,0);
  panel.castShadow=true;
  return g;
}
function pergola(parent,x,z,w,d,h,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  const wood=pbrMat("dark_wood",1,3,0xb08a64);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>{
    boxM(g,.3,h,.3,wood,a*(w/2),h/2,b*(d/2));
    boxM(g,.52,.3,.52,pbrMat("japanese_stone_wall",1,1,0xa89a8a),
      a*(w/2),.15,b*(d/2));
  });
  boxM(g,w+.9,.24,.3,wood,0,h+.1,-d/2);
  boxM(g,w+.9,.24,.3,wood,0,h+.1,d/2);
  const slats=Math.floor(w/1.35);
  for(let i=0;i<=slats;i++)
    boxM(g,.15,.13,d+1.0,wood,-w/2+i*(w/slats),h+.3,0);
  return g;
}
function stringLights(parent,p0,p1,sag,bulbs){
  const pts=[];
  for(let i=0;i<=24;i++){
    const t=i/24;
    pts.push(new THREE.Vector3(
      p0[0]+(p1[0]-p0[0])*t,
      p0[1]+(p1[1]-p0[1])*t-Math.sin(t*Math.PI)*(sag||.55),
      p0[2]+(p1[2]-p0[2])*t));
  }
  const curve=new THREE.CatmullRomCurve3(pts);
  const wire=new THREE.Mesh(new THREE.TubeGeometry(curve,32,.022,5),
    mat(0x2a2420,.7));
  parent.add(wire);
  const n=bulbs||9;
  const bulbMesh=new THREE.InstancedMesh(
    new THREE.SphereGeometry(.105,12,9),mat(0xffe2ae,.35,0xffc98a),n-1);
  const dummy=new THREE.Object3D();
  for(let i=1;i<n;i++){
    const p=curve.getPoint(i/n);
    dummy.position.set(p.x,p.y-.2,p.z);
    dummy.updateMatrix();
    bulbMesh.setMatrixAt(i-1,dummy.matrix);
    if(i%4===0) glowSprite(parent,p.x,p.y-.2,p.z,1.15,.42);
  }
  bulbMesh.instanceMatrix.needsUpdate=true;
  parent.add(bulbMesh);
}
function stoneLantern(parent,x,z,scale,withLight){
  const g=new THREE.Group(); g.position.set(x,0,z);
  g.scale.setScalar(scale||1); parent.add(g);
  const stone=pbrMat("japanese_stone_wall",1,1,0xb0a294);
  boxM(g,.72,.22,.72,stone,0,.11,0);
  cylM(g,.17,.21,.85,stone,0,.64,0,10);
  boxM(g,.62,.16,.62,stone,0,1.14,0);
  const fire=boxM(g,.46,.44,.46,mat(0xffd9a0,.5,0xffbe78),0,1.44,0);
  fire.castShadow=false;
  boxM(g,.56,.1,.56,stone,0,1.7,0);
  const roof=new THREE.Mesh(new THREE.ConeGeometry(.62,.42,4),stone);
  roof.position.y=1.96; roof.rotation.y=Math.PI/4;
  roof.castShadow=true; g.add(roof);
  sph(g,.11,0x8a7f70,0,2.24,0).material=stone;
  glowSprite(g,0,1.44,0,2.0,.5);
  if(withLight){
    const pt=new THREE.PointLight(0xffbe78,9,9,1.9);
    pt.position.set(0,1.5,0); g.add(pt);
  }
  return g;
}
function fireBowl(parent,x,z){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  const stone=pbrMat("japanese_stone_wall",3,1,0xa89a8a);
  cylM(g,.85,.62,.62,stone,0,.31,0,18);
  const rim=new THREE.Mesh(new THREE.TorusGeometry(.82,.11,10,28),stone);
  rim.rotation.x=Math.PI/2; rim.position.y=.64;
  rim.castShadow=true; g.add(rim);
  cyl(g,.68,.68,.1,0x2a2019,0,.6,0,18);
  for(let i=0;i<5;i++){
    const log=cyl(g,.09,.11,.95,0x4a3220,
      (rnd3()-.5)*.5,.72,(rnd3()-.5)*.5,9);
    log.rotation.z=Math.PI/2.25; log.rotation.y=i*1.26;
  }
  const flames=[];
  [[0,1.25,0,.42,1.15,0xff8c3a,.75],
   [.18,1.12,.1,.3,.85,0xffb84e,.8],
   [-.16,1.08,-.08,.26,.75,0xffd97a,.85]].forEach(
    ([fx,fy,fz,fr,fh,fc,fo])=>{
      const fl=new THREE.Mesh(new THREE.ConeGeometry(fr,fh,12),
        new THREE.MeshBasicMaterial({color:fc,transparent:true,
          opacity:fo,depthWrite:false,
          blending:THREE.AdditiveBlending}));
      fl.position.set(fx,fy,fz); fl.renderOrder=7;
      g.add(fl); flames.push(fl);
    });
  glowSprite(g,0,1.25,0,3.6,.6);
  const pt=new THREE.PointLight(0xff9a4e,20,13,1.8);
  pt.position.set(0,1.5,0); g.add(pt);
  fireLights.push({light:pt,flames,base:20,phase:rnd3()*9});
  /* 圍坐的原木凳 */
  [[-1.55,.4],[1.55,.5],[.2,1.65]].forEach(([lx,lz])=>{
    const stump=cylM(g,.42,.46,.62,
      pbrMat("dark_wood",2,1,0xb08a64),lx,.31,lz,14);
    cylM(g,.4,.4,.05,pbrMat("wood_floor_deck",1,1,0xd8bfa4),
      lx,.65,lz,14);
  });
  return g;
}
function canopy(parent,x,z,w,d,h,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  const wood=pbrMat("dark_wood",1,3,0xb08a64);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    cylM(g,.09,.11,h,wood,a*w/2,h/2,b*d/2,12));
  const top=rbox(g,w+.25,.08,d+.25,fabricMat(5,5,0xcdb894),0,h+.05,0,0,0,.04);
  top.castShadow=true;
  boxM(g,w+.7,.09,.14,wood,0,h-.08,-d/2);
  boxM(g,w+.7,.09,.14,wood,0,h-.08,d/2);
  return g;
}
function curtainPanel(parent,x,y,z,w,h,ry,tint){
  const geo=new THREE.PlaneGeometry(w,h,24,1);
  const p=geo.attributes.position;
  for(let i=0;i<p.count;i++)
    p.setZ(i,Math.sin(p.getX(i)/w*Math.PI*6)*.08);
  geo.computeVertexNormals();
  const m=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({
    color:tint,roughness:.95,side:THREE.DoubleSide,transparent:true,
    opacity:.92,
    normalMap:loadTex("fabric_pattern_05_nor_gl.webp",false),
    envMapIntensity:.25}));
  m.position.set(x,y,z); m.rotation.y=ry||0;
  m.castShadow=true; parent.add(m);
  return m;
}

function floorLamp(parent,x,z,withLight){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  cylM(g,.34,.4,.09,blackMetalMat(),0,.045,0);
  cylM(g,.035,.035,2.85,brassMat(),0,1.5,0);
  const shade=new THREE.Mesh(
    new THREE.CylinderGeometry(.42,.55,.78,28,1,true),
    new THREE.MeshStandardMaterial({color:0xe8d9bc,roughness:.9,
      side:THREE.DoubleSide,emissive:0xffc98a,emissiveIntensity:.55,
      normalMap:loadTex("fabric_pattern_05_nor_gl.webp",false)}));
  shade.position.y=3.18; shade.castShadow=true; g.add(shade);
  sph(g,.15,0xfff0d0,0,3.05,0).material=
    mat(0xfff0d0,.4,0xffd9a0);
  glowSprite(g,0,3.1,0,2.5,.55);
  if(withLight){
    const pt=new THREE.PointLight(0xffc98a,14,11,1.9);
    pt.position.set(0,3.05,0); g.add(pt);
  }
  return g;
}
function pendantLamp(parent,x,z,topY,withLight){
  placeModel(parent,"modern_ceiling_lamp_01",
    {x,y:topY-1.55,z,w:.72,d:.72,h:1.55});
  glowSprite(parent,x,topY-1.28,z,2.3,.5);
  if(withLight){
    const pt=new THREE.PointLight(0xffd2a0,16,13,1.9);
    pt.position.set(x,topY-1.35,z); parent.add(pt);
  }
}
function rugRect(parent,x,z,w,d){
  const m=boxM(parent,w,.055,d,
    pbrMat("quatrefoil_jacquard_fabric",5,4,0xa8766e),x,.028,z);
  m.castShadow=false;
  const border=boxM(parent,w+.24,.04,d+.24,
    pbrMat("dark_wood",3,3,0x8a6a52),x,.02,z);
  border.castShadow=false;
  return m;
}
function rugRound(parent,x,z,r){
  const m=cylM(parent,r,r,.05,
    pbrMat("dirty_carpet",4,4,0x9a8a74),x,.026,z,44);
  m.castShadow=false;
  const ring=new THREE.Mesh(new THREE.TorusGeometry(r-.06,.035,8,56),
    brassMat());
  ring.rotation.x=Math.PI/2; ring.position.set(x,.045,z);
  ring.receiveShadow=true; parent.add(ring);
  return m;
}
function bookStack(parent,x,y,z,n,ry){
  const cols=[0x6e3b2e,0x2e4a4a,0x8a6a3a,0x3a3f5a,0x71563a];
  let cy=y;
  for(let i=0;i<(n||3);i++){
    const h=.11+rnd3()*.05;
    rbox(parent,.78-i*.07,h,.56-i*.04,
      mat(cols[(i+Math.floor(rnd3()*3))%cols.length],.72),
      x,cy+h/2,z,(ry||0)+(rnd3()-.5)*.35,0,.025);
    box(parent,.7-i*.07,h*.72,.02,0xe8dcc0,
      x+Math.sin(ry||0)*.28,cy+h/2,z+Math.cos(ry||0)*.28,ry||0);
    cy+=h+.012;
  }
  return cy;
}
function mug(parent,x,y,z,color){
  cyl(parent,.13,.105,.24,color||0xe8e0d0,x,y+.12,z,20);
  const handle=new THREE.Mesh(new THREE.TorusGeometry(.085,.022,8,20),
    mat(color||0xe8e0d0,.5));
  handle.position.set(x+.15,y+.12,z); handle.castShadow=true;
  parent.add(handle);
  cyl(parent,.115,.115,.02,0x3a2418,x,y+.235,z,20);
}
function buildHall(){
  const g=new THREE.Group(); _seed3=11;
  buildOpenShell(g,HALL_ROOM,"hall");
  const X=HALL_ROOM.x;
  rugRound(g,-.6,2.6,3.05);
  /* 前區地墊座（低矮，可跨坐聊天） */
  [[-2.2,4.6,0x8a5a4a],[.4,5.4,0x5d6a58],[-.9,3.4,0xa87f5c]]
    .forEach(([px,pz,pc])=>{
      rbox(g,1.35,.34,1.35,fabricMat(2,2,pc),px,.17,pz,rnd3()*.6,0,.14);
    });
  rugRect(g,.7,-5.0,6.9,3.9);
  /* 竹編屏風片段（分區不圍牆）＋涼棚 */
  bambooScreen(g,-8.25,3.75,5.6,3.9,Math.PI/2);
  bambooScreen(g,-8.25,-2.5,5.0,4.6,Math.PI/2);
  pergola(g,1.0,-6.15,7.8,4.7,4.55);
  pergola(g,-4.8,-4.9,4.6,5.4,4.3);
  stringLights(g,[-2.9,4.62,-8.5],[4.9,4.62,-8.5],.6,11);
  stringLights(g,[-2.9,4.62,-3.8],[4.9,4.62,-3.8],.6,11);
  stringLights(g,[-7.1,4.38,-7.6],[-2.5,4.38,-7.6],.5,8);
  stringLights(g,[-7.1,4.38,-2.2],[4.9,4.62,-3.8],.85,13);
  stringLights(g,[4.9,4.62,-3.8],[8.1,3.4,1.6],.7,9);
  stoneLantern(g,-8.0,8.0,.95,false);
  stoneLantern(g,8.05,4.6,.85,false);
  stoneLantern(g,7.9,-1.9,.8,false);
  fireBowl(g,2.9,5.9);
  /* 電視櫃＋電視（屏風前） */
  placeModel(g,"modern_wooden_cabinet",
    {x:-7.65,z:3.75,ry:Math.PI/2,w:4.5,d:1.45,h:1.32});
  const tv=new THREE.Group(); tv.position.set(-7.8,1.34,3.75);
  tv.rotation.y=Math.PI/2; g.add(tv);
  rbox(tv,3.45,2.0,.13,blackMetalMat(),0,1.22,0,0,0,.04);
  const screen=new THREE.Mesh(new THREE.PlaneGeometry(3.28,1.84),
    new THREE.MeshBasicMaterial({
      map:landscapeTexture(768,432,99,false)}));
  screen.position.set(0,1.22,.075); tv.add(screen);
  boxM(tv,1.7,.13,.34,blackMetalMat(),0,.1,.05);
  glowSprite(tv,0,1.25,.5,4.6,.16);
  placeModel(g,"potted_plant_04",{x:-7.65,y:1.34,z:5.85,w:.5,d:.5,h:.8});
  placeModel(g,"ceramic_vase_01",{x:-7.65,y:1.34,z:1.75,w:.42,d:.42,h:.82});
  /* 書櫃＋百科全書列 */
  placeModel(g,"wooden_bookshelf_worn",
    {x:-7.72,z:-2.5,ry:Math.PI/2,w:4.0,d:1.05,h:4.45});
  [0.52,1.48,2.44,3.4].forEach((sy,row)=>{
    [-0.95,0.95].forEach((off,col)=>{
      if(row===1&&col===1){
        placeModel(g,"ceramic_vase_01",
          {x:-7.68,y:sy,z:-2.5+off,w:.4,d:.4,h:.78});
        return;
      }
      if(row===3&&col===0){
        placeModel(g,"potted_plant_04",
          {x:-7.68,y:sy,z:-2.5+off,w:.46,d:.46,h:.74});
        return;
      }
      placeModel(g,"book_encyclopedia_set_01",
        {x:-7.7,y:sy,z:-2.5+off,ry:Math.PI/2,w:1.75,d:.52,h:.8});
    });
  });
  /* 公告欄（深木框＋紙箋） */
  bambooScreen(g,-8.25,7.15,3.4,3.9,Math.PI/2);
  const board=new THREE.Group(); board.position.set(-8.05,2.75,7.15);
  board.rotation.y=Math.PI/2; g.add(board);
  boxM(board,2.6,1.8,.09,pbrMat("dark_wood",2,1),0,0,0);
  boxM(board,2.36,1.56,.11,mat(0x8a6f4d,.95),0,0,0);
  for(let i=0;i<8;i++){
    const px=-.87+(i%4)*.58, py=.4-Math.floor(i/4)*.8;
    box(board,.44,.58,.13,
      [0xf2ead8,0xe6d9bc,0xdfe4d2,0xead9c8][i%4],
      px,py,.01,(rnd3()-.5)*.14);
    sph(board,.035,0xc59a4a,px,py+.24,.09);
  }
  placeModel(g,"wall_clock",
    {x:-8.05,y:2.9,z:.6,ry:Math.PI/2,w:1.18,d:.2,h:1.18});
  placeModel(g,"hanging_picture_frame_02",
    {x:-8.05,y:2.6,z:-5.9,ry:Math.PI/2,w:1.55,d:.12,h:1.03});
  /* 共用長桌（深木桌面＋車旋桌腳）＋凳子 */
  const table=new THREE.Group(); table.position.set(-4.8,0,-4.9);
  g.add(table);
  rbox(table,2.85,.18,3.45,pbrMat("dark_wood",2,3,0xc09a76),
    0,1.44,0,0,0,.05);
  boxM(table,2.5,.22,3.1,pbrMat("dark_wood",2,2),0,1.24,0);
  const legProfile=[];
  [[.16,0],[.11,.12],[.08,.5],[.13,.85],[.09,1.15],[.12,1.36]]
    .forEach(p=>legProfile.push(new THREE.Vector2(p[0],p[1])));
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>{
    const leg=new THREE.Mesh(
      new THREE.LatheGeometry(legProfile,18),
      pbrMat("dark_wood",1,2,0xa87f5c));
    leg.position.set(a*1.18,0,b*1.48);
    leg.castShadow=true; leg.receiveShadow=true; table.add(leg);
  });
  [[-6.6,-5.9],[-6.6,-4.2],[-3.0,-5.9],[-3.0,-4.2],[-4.8,-7.0]]
    .forEach(([x,z])=>placeModel(g,"wooden_stool_01",
      {x,z,ry:rnd3()*3,w:.92,d:.92,h:.94}));
  placeModel(g,"book_encyclopedia_set_01",
    {x:-5.45,y:1.54,z:-5.7,ry:.25,w:.95,d:.5,h:.62});
  placeModel(g,"ceramic_vase_01",
    {x:-4.35,y:1.54,z:-4.25,w:.4,d:.4,h:.8});
  mug(g,-4.15,1.54,-5.65,0x74563e);
  mug(g,-5.5,1.54,-4.1,0xe8e0d0);
  /* 棋盤 */
  const chess=new THREE.Group(); chess.position.set(-4.75,1.54,-4.95);
  chess.rotation.y=.18; g.add(chess);
  boxM(chess,1.05,.07,1.05,pbrMat("marble_01",2,2,0xd8cbb2),0,.035,0);
  const chessCv=document.createElement("canvas");
  chessCv.width=chessCv.height=256;
  const ccx=chessCv.getContext("2d");
  for(let i=0;i<8;i++) for(let j=0;j<8;j++){
    ccx.fillStyle=(i+j)%2?"#3a332c":"#e8dcc4";
    ccx.fillRect(i*32,j*32,32,32);
  }
  const chessTex=new THREE.CanvasTexture(chessCv);
  chessTex.colorSpace=THREE.SRGBColorSpace;
  const chessTop=new THREE.Mesh(new THREE.PlaneGeometry(.98,.98),
    new THREE.MeshStandardMaterial({map:chessTex,roughness:.4}));
  chessTop.rotation.x=-Math.PI/2; chessTop.position.y=.075;
  chessTop.receiveShadow=true; chess.add(chessTop);
  [[-.35,-.35,0x2a2724],[.1,-.2,0x2a2724],[-.1,.15,0xe8e0d0],
   [.32,.3,0xe8e0d0],[.05,.38,0x2a2724]].forEach(([px,pz,c])=>{
    cyl(chess,.07,.09,.16,c,px,.16,pz,14);
    sph(chess,.06,c,px,.28,pz);
  });
  /* 沙發區（涼棚下，面對花園） */
  placeModel(g,"sofa_02",{x:1.0,z:-7.42,w:5.0,d:2.05,h:2.0});
  rbox(g,.78,.78,.24,pbrMat("brown_leather",1,1,0xd8b490),
    -.85,1.42,-7.62,.25,.14,.16);
  rbox(g,.78,.78,.24,fabricMat(2,2,0x5d6a58),
    2.85,1.42,-7.62,-.2,-.12,.16);
  rbox(g,1.15,.14,1.7,pbrMat("quatrefoil_jacquard_fabric",2,3,0xb98a7a),
    3.18,1.28,-7.3,.1,.06,.06);
  placeModel(g,"chinese_tea_table",
    {x:1.0,z:-4.9,w:2.75,d:1.9,h:.94});
  bookStack(g,.35,.96,-5.15,3,.3);
  mug(g,1.75,.96,-4.65,0xe8e0d0);
  placeModel(g,"ceramic_vase_01",
    {x:1.55,y:.96,z:-5.35,w:.34,d:.34,h:.66});
  /* 唱片櫃＋黑膠唱盤 */
  placeModel(g,"chinese_cabinet",
    {x:5.8,z:-7.72,w:2.4,d:1.35,h:1.62});
  const deck=new THREE.Group(); deck.position.set(5.42,1.64,-7.72);
  g.add(deck);
  rbox(deck,1.05,.14,.95,pbrMat("dark_wood",1,1,0xb08a64),0,.07,0,0,0,.04);
  cylM(deck,.4,.4,.06,blackMetalMat(),-.12,.17,0,36);
  cyl(deck,.13,.13,.075,0x8a3b2e,-.12,.175,0,24);
  const arm=cylM(deck,.022,.022,.62,brassMat(),.32,.24,-.28);
  arm.rotation.z=1.25; arm.rotation.y=.5;
  for(let i=0;i<4;i++)
    box(g,.06,.88,.88,[0x2a2724,0x6e3b2e,0x2e4a4a,0x8a6a3a][i],
      6.32+i*.1,2.08,-7.72,0,(i-1.5)*.06);
  floorLamp(g,4.05,-7.9,false);
  bambooScreen(g,6.6,-8.3,3.2,3.6,0);
  placeModel(g,"hanging_picture_frame_02",
    {x:6.6,y:2.15,z:-8.12,w:1.6,d:.12,h:1.07,tint:0xd8c4a8});
  /* 扶手椅組＋邊几 */
  placeModel(g,"mid_century_lounge_chair",
    {x:7.25,z:-4.35,ry:-Math.PI/2,w:2.05,d:2.1,h:2.0});
  placeModel(g,"mid_century_lounge_chair",
    {x:4.85,z:-0.05,ry:Math.PI,w:2.05,d:2.1,h:2.0});
  placeModel(g,"side_table_01",{x:5.6,z:-2.2,w:1.18,d:1.1,h:1.08});
  placeModel(g,"potted_plant_04",
    {x:5.85,y:1.1,z:-2.05,w:.48,d:.48,h:.76});
  bookStack(g,5.35,1.1,-2.42,2,-.3);
  /* 盆栽與吊燈 */
  placeModel(g,"potted_plant_02",{x:-7.55,z:7.45,w:1.65,d:1.55,h:2.65});
  placeModel(g,"potted_plant_02",{x:7.7,z:-7.65,w:1.35,d:1.28,h:2.1});
  placeModel(g,"potted_plant_02",{x:-2.4,z:-7.8,w:1.5,d:1.42,h:2.45});
  placeModel(g,"potted_plant_02",{x:7.85,z:1.6,w:1.35,d:1.28,h:2.1});
  pendantLamp(g,-4.8,-4.9,4.42,false);
  pendantLamp(g,1.0,-5.6,4.68,true);
  return g;
}
function buildRoom(){
  const g=new THREE.Group(); _seed3=23;
  g.userData.deferModels=true;
  buildOpenShell(g,PERSONAL_ROOM,"room");
  const X=PERSONAL_ROOM.x;
  rugRect(g,.5,1.1,6.0,4.6);
  /* 私人庭院：竹屏風片段＋床幔＋書桌涼棚＋串燈 */
  bambooScreen(g,-6.35,-1.9,6.4,4.0,Math.PI/2);
  bambooScreen(g,-6.35,4.1,5.6,4.4,Math.PI/2);
  bambooScreen(g,5.9,-6.35,3.4,3.4,0);
  canopy(g,-4.8,-1.9,3.9,5.9,3.9);
  curtainPanel(g,-6.55,1.95,-1.9,5.4,3.7,Math.PI/2,0xe2d2b2);
  curtainPanel(g,-4.8,1.95,-4.75,3.6,3.7,0,0xe2d2b2);
  pergola(g,2.9,-5.35,4.6,3.0,4.15);
  stringLights(g,[-6.6,3.95,-4.8],[-3.0,3.95,-4.8],.45,7);
  stringLights(g,[-3.0,3.95,1.0],[0.6,4.25,-3.85],.7,9);
  stringLights(g,[0.6,4.25,-3.85],[5.2,4.25,-3.85],.55,9);
  stringLights(g,[5.2,4.25,-3.85],[6.1,3.2,1.8],.65,8);
  stoneLantern(g,-6.1,6.2,.9,false);
  stoneLantern(g,6.25,3.4,.8,false);
  /* 石缽水景 */
  const basin=new THREE.Group(); basin.position.set(3.6,0,4.8); g.add(basin);
  cylM(basin,.95,.72,.72,pbrMat("japanese_stone_wall",3,1,0xa89a8a),0,.36,0,18);
  const water=cylM(basin,.82,.82,.06,new THREE.MeshPhysicalMaterial({
    color:0x39566b,roughness:.08,metalness:0,envMapIntensity:1.7}),
    0,.7,0,24);
  water.castShadow=false;
  cylM(basin,.09,.13,.85,pbrMat("bamboo_wall_02",1,1,0xc2a878),-.45,1.05,0,10);
  sph(basin,.16,0x5d7a52,.3,.78,.25,1.3,.4,1);
  sph(basin,.13,0x6a8a5c,-.25,.78,-.3,1.2,.4,1);
  glowSprite(basin,0,1.0,0,1.6,.3);
  /* 床：臥榻模型＋寢具（床幔下） */
  placeModel(g,"vintage_day_bed",
    {x:-4.8,z:-1.9,ry:Math.PI/2,w:5.05,d:3.05,h:2.15});
  rbox(g,2.75,.42,4.7,fabricMat(4,6,0xe6dcc4),-4.72,1.18,-1.75,0,0,.16);
  rbox(g,2.85,.3,3.1,pbrMat("quatrefoil_jacquard_fabric",4,4,0x9a6a5e),
    -4.68,1.34,-.85,0,0,.13);
  rbox(g,1.12,.34,.82,fabricMat(2,2,0xf2ead8),-5.45,1.52,-3.75,.12,0,.14);
  rbox(g,1.12,.34,.82,fabricMat(2,2,0xe2d4ba),-4.05,1.52,-3.75,-.1,0,.14);
  rbox(g,.72,.3,.58,pbrMat("brown_leather",1,1,0xd8b490),
    -4.75,1.56,-3.1,.22,0,.12);
  placeModel(g,"side_table_01",{x:-2.45,z:-4.05,w:1.12,d:1.05,h:1.16});
  placeModel(g,"industrial_pipe_lamp",
    {x:-2.55,y:1.18,z:-4.2,ry:.7,w:.5,d:.66,h:.92});
  glowSprite(g,-2.42,1.98,-4.05,1.7,.5);
  bookStack(g,-2.2,1.18,-3.78,2,.4);
  placeModel(g,"potted_plant_02",{x:-1.0,z:-5.8,w:1.55,d:1.45,h:2.55});
  placeModel(g,"hanging_picture_frame_02",
    {x:-6.15,y:2.35,z:-3.6,ry:Math.PI/2,w:1.5,d:.12,h:1.0});
  placeModel(g,"hanging_picture_frame_02",
    {x:-6.15,y:2.45,z:-.2,ry:Math.PI/2,w:1.35,d:.12,h:.9,
     tint:0xc4b294});
  /* 衣櫃＋書櫃＋扶手椅（左牆前段） */
  placeModel(g,"chinese_cabinet",
    {x:-5.65,z:2.7,ry:Math.PI/2,w:3.0,d:1.5,h:4.15});
  placeModel(g,"wooden_bookshelf_worn",
    {x:-5.95,z:5.5,ry:Math.PI/2,w:1.95,d:.95,h:4.45});
  [0.52,1.48,2.44,3.4].forEach((sy,row)=>{
    if(row===2)
      placeModel(g,"ceramic_vase_01",
        {x:-5.92,y:sy,z:5.5,w:.4,d:.4,h:.78});
    else
      placeModel(g,"book_encyclopedia_set_01",
        {x:-5.94,y:sy,z:5.5,ry:Math.PI/2,w:1.25,d:.5,h:.8});
  });
  placeModel(g,"modern_arm_chair_01",
    {x:-3.35,z:3.85,ry:Math.PI/2,w:1.95,d:2.0,h:1.95});
  placeModel(g,"side_table_01",{x:-3.5,z:5.85,w:1.1,d:1.02,h:1.06});
  placeModel(g,"ceramic_vase_01",
    {x:-3.5,y:1.08,z:5.85,w:.42,d:.42,h:.84});
  floorLamp(g,-4.55,.95,false);
  placeModel(g,"potted_plant_04",{x:5.9,z:5.9,w:1.0,d:1.0,h:1.6});
  /* 書桌＋椅（涼棚下） */
  const desk=new THREE.Group(); desk.position.set(2.9,0,-5.65);
  g.add(desk);
  rbox(desk,3.45,.17,1.55,pbrMat("dark_wood",3,1,0xc09a76),
    0,1.5,0,0,0,.05);
  [-1.32,1.32].forEach(dx=>{
    boxM(desk,.78,1.42,1.34,pbrMat("dark_paneled_wood",1,1,0xb08a6e),
      dx,.71,0);
    [.42,.86,1.24].forEach(dy=>{
      const knob=sph(desk,.05,0xc59a4a,dx,dy,.7);
      knob.material=brassMat();
    });
  });
  boxM(desk,1.9,.5,.08,pbrMat("dark_wood",2,1),0,1.16,-.66);
  const lap=new THREE.Group(); lap.position.set(2.9,1.59,-5.8);
  g.add(lap);
  rbox(lap,1.18,.07,.82,blackMetalMat(),0,.035,0,0,0,.03);
  const lapScreen=rbox(lap,1.18,.8,.06,blackMetalMat(),0,.42,-.42,0,0,.03);
  lapScreen.rotation.x=-.16;
  const lapView=new THREE.Mesh(new THREE.PlaneGeometry(1.06,.68),
    new THREE.MeshBasicMaterial({
      map:landscapeTexture(512,320,123,false)}));
  lapView.position.set(0,.43,-.375); lapView.rotation.x=-.16;
  lap.add(lapView);
  bookStack(g,1.7,1.59,-5.75,3,.2);
  mug(g,4.05,1.59,-5.45,0x74563e);
  placeModel(g,"industrial_pipe_lamp",
    {x:4.35,y:1.59,z:-6.05,ry:-.8,w:.5,d:.66,h:.92});
  glowSprite(g,4.22,2.4,-5.9,1.7,.5);
  placeModel(g,"dining_chair_02",
    {x:2.9,z:-4.05,ry:Math.PI,w:1.18,d:1.2,h:2.28});
  /* 梳妝櫃（復古餐櫃）＋盆栽 */
  placeModel(g,"vintage_cabinet_01",
    {x:5.7,z:-2.7,ry:-Math.PI/2,w:3.0,d:1.42,h:2.95});
  placeModel(g,"ceramic_vase_01",
    {x:5.75,y:2.97,z:-3.55,w:.4,d:.4,h:.8});
  placeModel(g,"potted_plant_04",
    {x:5.75,y:2.97,z:-1.85,w:.46,d:.46,h:.74});
  placeModel(g,"potted_plant_02",{x:5.35,z:-5.75,w:1.3,d:1.22,h:2.0});
  placeModel(g,"hanging_picture_frame_02",
    {x:5.9,y:2.05,z:-6.17,w:1.45,d:.12,h:.97,tint:0xd8c4a8});
  pendantLamp(g,-4.8,-1.9,4.02,false);
  pendantLamp(g,2.9,-4.6,4.28,true);
  return g;
}
function buildThree(){
  if(renderer) return true;
  try{
    renderer=new THREE.WebGLRenderer({antialias:true});
  }catch(e){ $("#fallback").style.display="flex"; return false; }
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  /* 家具全固定：陰影貼圖只在模型載入／切場景時重算，
     人物用假影子，平常每幀不重跑陰影（省效能） */
  renderer.shadowMap.autoUpdate=false;
  renderer.shadowMap.needsUpdate=true;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.0;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  /* 自適應畫質：軟體渲染／低階裝置降解析度、關陰影，
     避免卡頓；一般 GPU 維持全畫質 */
  try{
    const gl=renderer.getContext();
    const dbg=gl.getExtension("WEBGL_debug_renderer_info");
    const gpu=dbg?String(gl.getParameter(
      dbg.UNMASKED_RENDERER_WEBGL)):"";
    if(/swiftshader|software|llvmpipe/i.test(gpu)){
      renderer.shadowMap.enabled=false;
      renderer.setPixelRatio(.65);
      window.__lowFx=true;
    }
  }catch(e){}
  renderer.domElement.className="scene-3d";
  sceneEl.appendChild(renderer.domElement);
  threeScene=new THREE.Scene();
  /* 深暖色漸層背景：房間像攝影棚裡的精緻模型 */
  const bcv=document.createElement("canvas");
  bcv.width=16; bcv.height=256;
  const bcx=bcv.getContext("2d");
  const bg=bcx.createLinearGradient(0,0,0,256);
  bg.addColorStop(0,"#1d2440"); bg.addColorStop(.42,"#3d3a5c");
  bg.addColorStop(.72,"#8a5f63"); bg.addColorStop(1,"#2a211c");
  bcx.fillStyle=bg; bcx.fillRect(0,0,16,256);
  const bgTex=new THREE.CanvasTexture(bcv);
  bgTex.colorSpace=THREE.SRGBColorSpace;
  threeScene.background=bgTex;
  threeScene.fog=new THREE.Fog(0x37314e,64,122);
  camera=new THREE.OrthographicCamera(-1,1,1,-1,-60,120);
  /* 環境反射（金屬／皮革／玻璃的質感來源） */
  try{
    if(window.__lowFx) throw new Error("lowfx");
    const pmrem=new THREE.PMREMGenerator(renderer);
    threeScene.environment=pmrem.fromScene(
      new THREE.RoomEnvironment(),.04).texture;
  }catch(e){ console.warn("envmap failed",e); }
  const hemi=new THREE.HemisphereLight(0xbcc4e8,0x2e2a26,.34);
  threeScene.add(hemi);
  /* 黃昏主光：從窗邊斜射，長影子 */
  const sun=new THREE.DirectionalLight(0xffa866,1.75);
  sun.position.set(-13,11,-9); sun.castShadow=true;
  sun.shadow.mapSize.set(1536,1536);
  sun.shadow.camera.left=-16; sun.shadow.camera.right=16;
  sun.shadow.camera.top=16; sun.shadow.camera.bottom=-16;
  sun.shadow.camera.near=2; sun.shadow.camera.far=50;
  sun.shadow.bias=-0.0004; sun.shadow.normalBias=.03;
  threeScene.add(sun);
  const fill=new THREE.DirectionalLight(0xbfd0e2,.4);
  fill.position.set(-6,9,12); threeScene.add(fill);
  const rim=new THREE.DirectionalLight(0xffe2b8,.55);
  rim.position.set(-12,8,-4); threeScene.add(rim);
  hallGroup=buildHall(); roomGroup=buildRoom();
  roomGroup.visible=false;
  threeScene.add(hallGroup,roomGroup);
  markerMesh=new THREE.Mesh(new THREE.RingGeometry(.4,.5,36),
    new THREE.MeshBasicMaterial({color:0xffd166,transparent:true,
      opacity:.9,side:THREE.DoubleSide,depthWrite:false}));
  markerMesh.rotation.x=-Math.PI/2; markerMesh.visible=false;
  markerMesh.renderOrder=5; threeScene.add(markerMesh);
  windMesh=new THREE.Mesh(new THREE.TorusGeometry(1.75,.05,10,44),
    new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,
      opacity:.55,depthWrite:false}));
  windMesh.visible=false; windMesh.renderOrder=9; threeScene.add(windMesh);
  return true;
}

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
  const fY=c.faceY===undefined?1:c.faceY;
  if(fY<-.35) return "char-back";
  if(Math.abs(c.faceX||0)>.55) return "char-side";
  return "char-front";
}
/* ---- 情緒五官＋肢體動作 ----
   char-expr.webp：12 種表情（眉眼嘴＋手勢一起變）
   char-gesture.webp：8 種肢體動作（拍手／鞠躬／指人／攤手／
   跳舞／伸懶腰／盤腿坐／歡呼）。說話時比手畫腳、待機時隨機
   小動作（觸發在 app-actions 的更新迴圈），情緒另有身體律動
   （笑到抖、生氣震、哭到垂、暈到晃、睡到點頭）。 */
const EXPR_CELL={happy:0,laugh:1,love:2,shy:3,plead:3,angry:4,fight:4,
  cry:5,surprised:6,sleepy:7,think:8,dizzy:9,pain:10,cool:11};
const GESTURE_CELL={clap:0,bow:1,point:2,shrug:3,dance:4,stretch:5,
  sit:6,cheer:7};
const EXPR_SHEET_URL=binURL("char-expr.webp","image/webp");
const GESTURE_SHEET_URL=binURL("char-gesture.webp","image/webp");
/* 情緒特效小圖（愛心／淚滴／星星…）：畫布手繪、快取共用 */
const _fxTexCache={};
function fxTexture(type){
  if(_fxTexCache[type]) return _fxTexCache[type];
  const cv=document.createElement("canvas"); cv.width=cv.height=96;
  const x=cv.getContext("2d"); x.translate(48,48);
  x.lineJoin="round"; x.lineCap="round";
  const heart=()=>{ x.beginPath();
    x.moveTo(0,26); x.bezierCurveTo(-34,2,-26,-26,-10,-26);
    x.bezierCurveTo(-3,-26,0,-20,0,-14);
    x.bezierCurveTo(0,-20,3,-26,10,-26);
    x.bezierCurveTo(26,-26,34,2,0,26); x.fill(); };
  const drop=(c)=>{ x.fillStyle=c; x.beginPath();
    x.moveTo(0,-30); x.bezierCurveTo(16,-6,22,6,22,16);
    x.bezierCurveTo(22,30,12,36,0,36);
    x.bezierCurveTo(-12,36,-22,30,-22,16);
    x.bezierCurveTo(-22,6,-16,-6,0,-30); x.fill();
    x.fillStyle="rgba(255,255,255,.75)";
    x.beginPath(); x.ellipse(-8,14,5,9,-.4,0,7); x.fill(); };
  const star=(c,n,r1,r2)=>{ x.fillStyle=c; x.beginPath();
    for(let i=0;i<n*2;i++){
      const r=i%2?r2:r1, a=i/(n*2)*Math.PI*2-Math.PI/2;
      const px=Math.cos(a)*r, py=Math.sin(a)*r;
      i?x.lineTo(px,py):x.moveTo(px,py);
    }
    x.closePath(); x.fill(); };
  switch(type){
    case "heart": x.fillStyle="#e8567a"; heart(); break;
    case "tear": drop("#6ab4e8"); break;
    case "sweat": drop("#9fd4f2"); break;
    case "star": star("#f2c14e",5,34,15); break;
    case "sparkle": star("#ffe9a8",4,36,9); break;
    case "anger": x.strokeStyle="#d94f3d"; x.lineWidth=11;
      [[-22,-22,22,22],[22,-22,-22,22]].forEach(([a,b,c2,d])=>{
        x.beginPath(); x.moveTo(a,b);
        x.quadraticCurveTo(0,0,c2,d); x.stroke(); }); break;
    case "steam": x.strokeStyle="rgba(220,228,235,.9)"; x.lineWidth=9;
      [-14,14].forEach(off=>{ x.beginPath();
        x.moveTo(off,30); x.bezierCurveTo(off-16,8,off+16,-8,off,-30);
        x.stroke(); }); break;
    case "zzz": x.fillStyle="#8a9ad8";
      x.font="bold 44px sans-serif"; x.textAlign="center";
      x.fillText("Z",-8,16); x.font="bold 30px sans-serif";
      x.fillText("z",20,-12); break;
    case "note": x.fillStyle="#7a9a5a";
      x.font="bold 62px sans-serif"; x.textAlign="center";
      x.fillText("♪",0,24); break;
    case "exclaim": x.fillStyle="#e8862e";
      x.font="bold 72px sans-serif"; x.textAlign="center";
      x.fillText("!",0,28); break;
    case "question": x.fillStyle="#5a8ab8";
      x.font="bold 64px sans-serif"; x.textAlign="center";
      x.fillText("?",0,26); break;
    case "dots": x.fillStyle="#9a8a76";
      [-24,0,24].forEach(off=>{ x.beginPath();
        x.arc(off,8,8,0,7); x.fill(); }); break;
    case "impact": star("#f28c4e",8,38,16); break;
    case "speed": x.strokeStyle="rgba(255,255,255,.85)"; x.lineWidth=8;
      [-18,0,18].forEach(off=>{ x.beginPath();
        x.moveTo(-34,off); x.lineTo(30,off); x.stroke(); }); break;
    case "dust": x.fillStyle="rgba(216,196,168,.8)";
      [[-14,8,20],[12,12,24],[0,-4,18]].forEach(([a,b,r])=>{
        x.beginPath(); x.arc(a,b,r,0,7); x.fill(); }); break;
    case "ring": x.strokeStyle="rgba(255,224,160,.9)"; x.lineWidth=7;
      x.beginPath(); x.ellipse(0,0,38,15,0,0,7); x.stroke(); break;
    case "stink": x.strokeStyle="rgba(140,170,110,.9)"; x.lineWidth=8;
      [-16,16].forEach(off=>{ x.beginPath();
        x.moveTo(off,30); x.bezierCurveTo(off+16,8,off-16,-8,off,-30);
        x.stroke(); }); break;
    case "splat": x.fillStyle="#7a4a26";
      [[0,0,20],[-24,10,11],[24,8,12],[6,-22,10]].forEach(([a,b,r])=>{
        x.beginPath(); x.arc(a,b,r,0,7); x.fill(); }); break;
    default: star("#ffe9a8",4,32,10);
  }
  const tex=new THREE.CanvasTexture(cv);
  tex.colorSpace=THREE.SRGBColorSpace;
  _fxTexCache[type]=tex; return tex;
}
function ensureCharSprite(c){
  if(c.sprite) return;
  const loader=new THREE.TextureLoader();
  c.texWalk=loader.load(WALK_SHEET_URL);
  c.texWalk.colorSpace=THREE.SRGBColorSpace;
  c.texExpr=loader.load(EXPR_SHEET_URL);
  c.texExpr.colorSpace=THREE.SRGBColorSpace;
  c.texGesture=loader.load(GESTURE_SHEET_URL);
  c.texGesture.colorSpace=THREE.SRGBColorSpace;
  c.texPose=new THREE.Texture();
  c.texPose.colorSpace=THREE.SRGBColorSpace;
  c.spriteMat=new THREE.SpriteMaterial({map:c.texWalk,transparent:true,
    alphaTest:.08,depthWrite:true});
  c.sprite=new THREE.Sprite(c.spriteMat);
  c.sprite.center.set(.5,0);
  c.sprite.renderOrder=6;
  threeScene.add(c.sprite);
  c.shadowMesh=new THREE.Mesh(new THREE.CircleGeometry(.62,26),
    new THREE.MeshBasicMaterial({color:0x14201a,transparent:true,
      opacity:.3,depthWrite:false}));
  c.shadowMesh.rotation.x=-Math.PI/2; c.shadowMesh.renderOrder=3;
  threeScene.add(c.shadowMesh);
  c.poopMesh=new THREE.Group();
  sph(c.poopMesh,.3,0x7a4a26,0,.12,0,1,.72,1);
  sph(c.poopMesh,.21,0x8a5a30,0,.34,0,1,.8,1);
  sph(c.poopMesh,.12,0x96683a,.05,.52,0,1,.9,1);
  c.poopMesh.visible=false; threeScene.add(c.poopMesh);
  c.fxSprites=[];
}
function syncFx(c){
  const list=c.fx||[];
  while(c.fxSprites.length<list.length){
    const sp=new THREE.Sprite(new THREE.SpriteMaterial({
      transparent:true,depthWrite:false}));
    sp.renderOrder=9; threeScene.add(sp); c.fxSprites.push(sp);
  }
  c.fxSprites.forEach((sp,i)=>{
    const p=list[i];
    if(!p){ sp.visible=false; return; }
    const tex=fxTexture(p.type);
    if(sp.material.map!==tex){ sp.material.map=tex;
      sp.material.needsUpdate=true; }
    const pr=clamp(p.t/p.dur,0,1);
    const fade=pr<.15?pr/.15:1-Math.max(0,(pr-.65)/.35);
    sp.visible=true;
    sp.material.opacity=(p.alpha===undefined?1:p.alpha)*fade;
    sp.material.rotation=(p.rot||0)+(p.spin||0)*p.t;
    const s=.62*(p.s||1)*(1+(p.grow||0)*pr);
    sp.scale.set(s,s,1);
    sp.position.set(
      c.pos.x+((p.dx||0)+(p.vx||0)*p.t)*1.25,
      c.pos.y+((p.dy||2)+(p.vy||0)*p.t)*1.38,
      c.pos.z);
  });
}
function syncChar(c){
  ensureCharSprite(c);
  const busy=c.grabbed||c.thrownBy||c.flyingThrow||c.hop||c.falling
    ||c.atkKind||c.waveT>0||c.fightT>0;
  const walking=c.moving&&!busy;
  const hgt=2.08*CHAR_SCALE;
  const fY=c.faceY===undefined?1:c.faceY;
  let wid,flip=(c.faceX||0)<-.12?-1:1,exprMotion=null;
  const setSheet=(tex,cols,rows,idx)=>{
    const col=idx%cols, row=Math.floor(idx/cols);
    if(c.spriteMat.map!==tex){ c.spriteMat.map=tex;
      c.spriteMat.needsUpdate=true; }
    tex.repeat.set(flip/cols,1/rows);
    tex.offset.set(flip>0?col/cols:(col+1)/cols,1-(row+1)/rows);
    wid=hgt*320/520;
  };
  if(walking){
    let row;
    if(fY<-.35){ row=2; }
    else if(Math.abs(c.faceX||0)>.55){ row=1; flip=c.faceX<0?-1:1; }
    else row=0;
    const frame=Math.floor((c.walkPhase||0)/(Math.PI/2))%4;
    const key="walk"+row+"-"+frame+"-"+flip;
    if(c._poseKey!==key){ c._poseKey=key;
      if(c.spriteMat.map!==c.texWalk){ c.spriteMat.map=c.texWalk;
        c.spriteMat.needsUpdate=true; }
      c.texWalk.repeat.set(flip/4,1/3);
      c.texWalk.offset.set(flip>0?frame/4:(frame+1)/4,1-(row+1)/3);
    }
    wid=hgt/.95*400/600;
  }else if(!busy&&fY>=-.35&&c.gestureT>0
      &&GESTURE_CELL[c.gesture]!==undefined){
    const key="gesture-"+c.gesture+"-"+flip;
    if(c._poseKey!==key){ c._poseKey=key;
      setSheet(c.texGesture,4,2,GESTURE_CELL[c.gesture]); }
    else wid=hgt*320/520;
    exprMotion=c.gesture;
  }else if(!busy&&fY>=-.35&&c.expr&&c.expr!=="normal"
      &&EXPR_CELL[c.expr]!==undefined){
    const key="expr-"+c.expr+"-"+flip;
    if(c._poseKey!==key){ c._poseKey=key;
      setSheet(c.texExpr,4,3,EXPR_CELL[c.expr]); }
    else wid=hgt*320/520;
    exprMotion=c.expr;
  }else if(!busy&&fY>=-.35&&c.talkT>0){
    /* 說話比手畫腳：指人／拍手交替 */
    const gname=Math.floor(elapsed*2.2+(c.phase||0))%2?"point":"clap";
    const key="talk-"+gname+"-"+flip;
    if(c._poseKey!==key){ c._poseKey=key;
      setSheet(c.texGesture,4,2,GESTURE_CELL[gname]); }
    else wid=hgt*320/520;
    exprMotion="talk";
  }else{
    const name=charPoseName(c);
    const key=name+"-"+flip;
    if(c._poseKey!==key){
      c._poseKey=key;
      if(c._poseName!==name){
        c._poseName=name;
        c.texPose.image=CHAR_IMGS[name];
        c.texPose.needsUpdate=true;
      }
      if(c.spriteMat.map!==c.texPose){ c.spriteMat.map=c.texPose;
        c.spriteMat.needsUpdate=true; }
      c.texPose.repeat.set(flip,1);
      c.texPose.offset.set(flip>0?0:1,0);
    }
    const img=CHAR_IMGS[name];
    wid=hgt*((img&&img.naturalWidth)?img.naturalWidth/img.naturalHeight:.56);
  }
  /* 情緒／動作的身體律動 */
  let mBob=0,mTilt=0,mSx=1,mSy=1;
  if(!reducedMotion&&exprMotion){
    const t=elapsed+(c.phase||0);
    switch(exprMotion){
      case "laugh": mBob=Math.abs(Math.sin(t*13))*.09;
        mTilt=Math.sin(t*13)*.045; break;
      case "happy": case "cheer": mBob=Math.abs(Math.sin(t*8))*.07; break;
      case "love": case "shy": case "plead":
        mTilt=Math.sin(t*3.2)*.05; mBob=Math.sin(t*3.2)*.02; break;
      case "angry": case "fight":
        mTilt=Math.sin(t*30)*.022; mBob=Math.abs(Math.sin(t*15))*.025;
        break;
      case "cry": mBob=-.05+Math.sin(t*9)*.018;
        mTilt=Math.sin(t*4.5)*.03; break;
      case "surprised": mSy=1.05; mBob=.05; break;
      case "sleepy": mTilt=Math.sin(t*1.4)*.07;
        mBob=Math.sin(t*1.4+1)*.025; break;
      case "think": mTilt=.045+Math.sin(t*2)*.012; break;
      case "dizzy": mTilt=Math.sin(t*5.5)*.11;
        mBob=Math.abs(Math.sin(t*5.5))*.03; break;
      case "pain": mTilt=Math.sin(t*22)*.05; mSx=1.03; mSy=.97; break;
      case "cool": mBob=Math.sin(t*4)*.02; mTilt=-.03; break;
      case "clap": mBob=Math.abs(Math.sin(t*11))*.05; break;
      case "bow": mBob=-.03+Math.sin(t*2.6)*.02; break;
      case "point": case "talk":
        mBob=Math.abs(Math.sin(t*9))*.035;
        mTilt=Math.sin(t*4.5)*.03; break;
      case "shrug": mBob=Math.sin(t*5)*.03;
        mTilt=Math.sin(t*5)*.035; break;
      case "dance": mBob=Math.abs(Math.sin(t*10))*.11;
        mTilt=Math.sin(t*10)*.09; break;
      case "stretch": mSy=1.045; mBob=.04; break;
      case "sit": mBob=Math.sin(t*2)*.012; break;
    }
  }
  const walkBob=c.moving&&!reducedMotion
    ?Math.abs(Math.sin(c.walkPhase||0))*.07:0;
  const spinX=Math.cos(c.spin||0);
  const turnScale=c.turnT>0
    ?1-.2*Math.sin(Math.PI*(1-c.turnT/.09)):1;
  const sx=(c.sx||1)*turnScale*mSx
    *(Math.abs(spinX)<.12?.12*Math.sign(spinX||1):spinX);
  const sy=(c.sy||1)*mSy;
  c.sprite.scale.set(wid*sx,(walking?hgt/.95:hgt)*sy,1);
  c.sprite.position.set(c.pos.x,
    c.pos.y+(c.bob||0)*1.55+walkBob+mBob,c.pos.z);
  c.spriteMat.rotation=(c.tilt||0)+mTilt;
  c.spriteMat.opacity=c.hurtT>0
    ?.82+.18*Math.sin(elapsed*40):1;
  const sup=supportAt(c.pos.x,c.pos.z);
  const shadowY=Math.min(sup.h,c.pos.y);
  const above=Math.max(0,c.pos.y-shadowY);
  const shScale=clamp(1-above*.16,.45,1);
  c.shadowMesh.position.set(c.pos.x,shadowY+.03,c.pos.z);
  c.shadowMesh.scale.set(shScale,shScale*.62,1);
  c.shadowMesh.material.opacity=.3*shScale;
  c.poopMesh.visible=c.poopT>0;
  if(c.poopT>0) c.poopMesh.position.set(c.pos.x,
    c.pos.y+hgt*.97,c.pos.z);
  syncFx(c);
}
function drawScene(){
  if(!sceneOK||!renderer) return;
  if(drawScene._bg!==ROOM.bg){
    drawScene._bg=ROOM.bg;
    wrap.style.background=ROOM.bg;
    sceneEl.style.background=ROOM.bg;
  }
  const inRoom=typeof inPersonalRoom==="function"&&inPersonalRoom();
  if(drawScene._inRoom!==inRoom){ drawScene._inRoom=inRoom;
    renderer.shadowMap.needsUpdate=true; }
  hallGroup.visible=!inRoom; roomGroup.visible=inRoom;
  if(inRoom&&_deferredRoomModels.length)
    _deferredRoomModels.splice(0).forEach(fn=>fn());
  /* 等角正交鏡頭：與 P() 同一投影，ox/oy 是原點的螢幕位置 */
  const halfW=viewW/(2*S), halfH=viewH/(2*S);
  camera.left=-halfW; camera.right=halfW;
  camera.top=halfH; camera.bottom=-halfH;
  camera.updateProjectionMatrix();
  const right=new THREE.Vector3(Math.SQRT1_2,0,-Math.SQRT1_2);
  const up=new THREE.Vector3(-.425,.799,-.425);
  const dir=new THREE.Vector3(.565,.601,.565);
  const center=new THREE.Vector3()
    .addScaledVector(right,-(ox-viewW/2)/S)
    .addScaledVector(up,(oy-viewH/2)/S);
  camera.position.copy(center).addScaledVector(dir,60);
  camera.up.copy(up);
  camera.lookAt(center);
  chars.forEach(c=>{
    const vis=charVisibleInScene(c);
    if(c.sprite){ c.sprite.visible=vis; c.shadowMesh.visible=vis;
      if(!vis){ c.poopMesh.visible=false;
        (c.fxSprites||[]).forEach(sp=>sp.visible=false); } }
    if(vis) syncChar(c);
  });
  if(markerObj.alpha>0){
    markerMesh.visible=true;
    markerMesh.position.set(markerObj.x,(markerObj.y||0)+.04,markerObj.z);
    const sc=1+Math.sin(elapsed*8)*.12;
    markerMesh.scale.set(sc,sc,1);
    markerMesh.material.opacity=markerObj.alpha*.9;
  }else markerMesh.visible=false;
  while(projMeshes.length<projectiles.length){
    const grp=new THREE.Group();
    sph(grp,.3,0x7a4a26,0,0,0,1,.72,1);
    sph(grp,.21,0x8a5a30,0,.22,0,1,.8,1);
    sph(grp,.12,0x96683a,.05,.4,0,1,.9,1);
    const sh=new THREE.Mesh(new THREE.CircleGeometry(.34,20),
      new THREE.MeshBasicMaterial({color:0x14201a,transparent:true,
        opacity:.3,depthWrite:false}));
    sh.rotation.x=-Math.PI/2; sh.renderOrder=3;
    threeScene.add(grp,sh); projMeshes.push({grp,sh});
  }
  projMeshes.forEach((pair,i)=>{
    const pr=projectiles[i];
    if(!pr){ pair.grp.visible=false; pair.sh.visible=false; return; }
    const p=clamp(pr.t/pr.dur,0,1), pos=projectilePos(pr,p);
    pair.grp.visible=true; pair.sh.visible=true;
    pair.grp.position.set(pos.x,pos.y,pos.z);
    pair.grp.rotation.set(pr.rot+p*7,0,pr.rot);
    pair.sh.position.set(pos.x,.04,pos.z);
    const sc=clamp(1-pos.y/4.2,.35,1);
    pair.sh.scale.set(sc,sc*.62,1);
  });
  if(me.atkKind==="throw"&&me.atkPhase==="spin"){
    windMesh.visible=true;
    windMesh.position.set(me.pos.x,me.pos.y+1.7,me.pos.z);
    windMesh.rotation.set(Math.PI/2.6,0,elapsed*9);
  }else windMesh.visible=false;
  updateSceneFx();
  renderer.render(threeScene,camera);
}

/* 3D 房間在世界單位下的投影寬高（fit／平移邊界共用） */
function sceneImageSizeUnits(){
  return {w:4*ROOM.x*tiltAxisX()+.8,
          h:2*ROOM.x*viewTilt+(ROOM.wall+ROOM.thick)*tiltHeightScale()+.5};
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
  const imgSize=sceneImageSizeUnits();
  const fitS=Math.min(availW/imgSize.w,availH/imgSize.h);
  const centerX=(availLeft+availRight)/2;
  const roomH=imgSize.h*fitS;
  const roomTop=availTop+(availH-roomH)/2;
  const centerY=roomTop+roomH/2;
  const fitOy=centerY+fitS*((ROOM.wall-ROOM.thick)
    *tiltHeightScale()/2);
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
  const S0=viewBase.S, imgSize=sceneImageSizeUnits();
  const halfW=imgSize.w/2*S0;
  const roomH=imgSize.h*S0;
  const topExtent=(ROOM.x*viewTilt
    +ROOM.wall*tiltHeightScale()+.25)*S0;
  const bottomExtent=(ROOM.x*viewTilt
    +ROOM.thick*tiltHeightScale()+.25)*S0;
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
    /* view-only change: computeView only, DOM layers follow next frame */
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
  if(renderer){
    renderer.setPixelRatio(window.__lowFx?.65
      :Math.min(devicePixelRatio||1,1.6));
    renderer.setSize(viewW,viewH,false);
  }
  if(sceneOK){ drawScene(); updateLabels(); }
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
/* 跨文件搬移後（進浮動／回原頁）：WebGL 畫布跟著 #app 一起搬，
   不用重建；重算視角、重啟主迴圈、同步重繪即可。 */
function reviveScene(refit){
  computeView._m=null;
  if(refit){
    computeView._fit=null;
    viewManual=false; zoom=1; pan.x=0; pan.y=0;
  }
  observeScene();
  restartLoop();
  resizeScene(true);
}
function rebuildLook(c){ /* 人物圖檔固定，look 只作同步資料 */ }
function initScene(){
  if(!buildThree()) return;
  const walk=new Image(); walk.src=WALK_SHEET_URL;
  sceneOK=true;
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
  if(c.sprite){ threeScene.remove(c.sprite,c.shadowMesh,c.poopMesh); }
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
  const p=project(c.pos,4.35); if(!p) return;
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
  const stickerGesture={thumbs:"cheer",fighting:"cheer",thanks:"bow",
    night:"stretch",wave:null,laugh:"clap"}[def.id];
  if(stickerGesture&&typeof setGesture==="function")
    setGesture(c,stickerGesture,1800);
  if(def.id==="wave") wave(c);
  if(c.isMe&&ONLINE&&Net) Net.sendSticker(def.id);
}
function project(pos,yOff){
  if(!sceneOK) return null;
  const q=P(pos.x,pos.y+(yOff||3.4),pos.z);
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
