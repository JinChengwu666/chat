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
const HALL_ROOM={x:8.58,z:8.58,wall:4.7,thick:.68,bg:"#c9cfa8"};
const PERSONAL_ROOM={x:6.6,z:6.6,wall:4.3,thick:.68,bg:"#d8dcc0"};
let ROOM=HALL_ROOM;
/* Character-centre limit for the current scene (pad = clearance from
   the floor edge; .32 is the usual walking limit). */
const worldLimit=pad=>ROOM.x-(pad===undefined?.32:pad);
/* Hall coordinates arriving over the network are always hall-sized,
   even while I am looking at my personal room. */
const hallLimit=pad=>HALL_ROOM.x-(pad===undefined?.32:pad);
const CHAR_SCALE=1.55; /* 人物對 3D 家具的比例 */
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
["char-front","char-side","char-back","act-walk","act-wave",
 "act-jump","act-slap","act-kick","act-throw","act-grab"].forEach(name=>{
  const img=new Image();
  img.src=window.F2_DATA[name];
  CHAR_IMGS[name]=img;
});
const WALK_SHEET_URL=new URL("assets/char-walk.webp",document.baseURI).href;
let renderer=null, threeScene=null, camera=null;
let hallGroup=null, roomGroup=null, markerMesh=null, windMesh=null;
const projMeshes=[];
const _matCache={};
function mat(color,rough,emis){
  const key=color+"|"+(rough||.85)+"|"+(emis||"");
  if(!_matCache[key]) _matCache[key]=new THREE.MeshStandardMaterial({
    color,roughness:rough||.85,metalness:0,
    emissive:emis||0x000000,emissiveIntensity:emis? .55:0});
  return _matCache[key];
}
function box(parent,w,h,d,color,x,y,z,ry,rz){
  const m=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),mat(color));
  m.position.set(x,y,z); if(ry)m.rotation.y=ry; if(rz)m.rotation.z=rz;
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
function cyl(parent,rt,rb,h,color,x,y,z,seg){
  const m=new THREE.Mesh(new THREE.CylinderGeometry(rt,rb,h,seg||20),mat(color));
  m.position.set(x,y,z); m.castShadow=true; m.receiveShadow=true;
  parent.add(m); return m;
}
function sph(parent,r,color,x,y,z,sx,sy,sz){
  const m=new THREE.Mesh(new THREE.SphereGeometry(r,20,16),mat(color));
  m.position.set(x,y,z); m.scale.set(sx||1,sy||1,sz||1);
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
function capsule(parent,r,len,color,x,y,z,rz,rx){
  const m=new THREE.Mesh(new THREE.CapsuleGeometry(r,len,6,14),mat(color));
  m.position.set(x,y,z); if(rz)m.rotation.z=rz; if(rx)m.rotation.x=rx;
  m.castShadow=true; m.receiveShadow=true; parent.add(m); return m;
}
let _seed3=7;
const rnd3=()=>{ _seed3=(_seed3*16807)%2147483647; return _seed3/2147483647; };
const BOOK_COLORS=[0xc65b4a,0xe0a458,0x7d9b6a,0x5b7fa6,0xd9c9a3,0x9a6aa8,0xe8e0cc,0x4a7a72];
function bookRow(parent,x,y,z,len,alongZ){
  let t=-len/2;
  while(t<len/2-.12){
    const w=.1+rnd3()*.12, h=.62+rnd3()*.3;
    const c=BOOK_COLORS[Math.floor(rnd3()*BOOK_COLORS.length)];
    if(alongZ) box(parent,.42,h,w,c,x,y+h/2,z+t+w/2);
    else box(parent,w,h,.42,c,x+t+w/2,y+h/2,z);
    t+=w+.015;
  }
}
function plant(parent,x,z,scale,tall){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  cyl(g,.42*scale,.32*scale,.62*scale,0xb56545,0,.31*scale,0);
  cyl(g,.46*scale,.46*scale,.12*scale,0xc9744f,0,.62*scale,0);
  if(tall) cyl(g,.07,.09,1.5*scale,0x7a5a3a,0,1.2*scale,0);
  const greens=[0x5d8a4a,0x6fa055,0x4a7a3e,0x7fae62];
  const cy=(tall?2.3:1.25)*scale;
  for(let i=0;i<8;i++){
    const a=i/8*Math.PI*2+rnd3()*.6, r=.42*scale*(0.4+rnd3()*.8);
    sph(g,(.34+rnd3()*.22)*scale,greens[i%4],
      Math.cos(a)*r,cy+(rnd3()-.3)*.7*scale,Math.sin(a)*r,1,.82,1);
  }
  sph(g,.5*scale,greens[1],0,cy+.35*scale,0,1,.9,1);
  return g;
}
function sofa(parent,x,z,len,color,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  box(g,len,.75,1.9,color,0,.55,0);
  box(g,len,1.35,.5,color,0,1.35,-.72);
  capsule(g,.34,1.15,color,-len/2+.1,1.15,0,0,Math.PI/2);
  capsule(g,.34,1.15,color,len/2-.1,1.15,0,0,Math.PI/2);
  const n=Math.max(2,Math.round(len/1.7));
  for(let i=0;i<n;i++){
    const cx=-len/2+(i+.5)*(len/n);
    box(g,len/n-.16,.34,1.35,0xf3e3c8,cx,.98,.12);
    box(g,len/n-.2,.85,.3,0xf7ecd4,cx,1.5,-.45);
  }
  box(g,.72,.72,.22,0xe8b84b,-len/2+.85,1.35,-.28,.2,.15);
  box(g,.72,.72,.22,0x8fae7a,len/2-.85,1.35,-.28,-.15,-.12);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    cyl(g,.07,.05,.22,0x6b4a2e,a*(len/2-.3),.11,b*.75));
  return g;
}
function armchair(parent,x,z,color,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  box(g,1.9,.72,1.8,color,0,.52,0);
  box(g,1.9,1.3,.48,color,0,1.3,-.68);
  capsule(g,.32,1.05,color,-.88,1.1,0,0,Math.PI/2);
  capsule(g,.32,1.05,color,.88,1.1,0,0,Math.PI/2);
  box(g,1.25,.32,1.25,0xf7ecd4,0,.95,.1);
  box(g,.66,.66,.2,0xe07a4a,0,1.32,-.35,.15,.1);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    cyl(g,.06,.05,.2,0x6b4a2e,a*.75,.1,b*.7));
  return g;
}
function bookshelf(parent,x,z,len,ry){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  const wood=0x9a6b42;
  box(g,.14,4.3,.85,wood,-len/2,2.15,0);
  box(g,.14,4.3,.85,wood,len/2,2.15,0);
  box(g,len+.14,.16,.9,wood,0,4.36,0);
  box(g,len,4.3,.08,0x7d5636,0,2.15,-.4);
  for(let i=0;i<4;i++){
    const y=.25+i*1.02;
    box(g,len,.1,.82,wood,0,y,0);
    bookRow(g,0,y+.05,.05,len-.35,false);
  }
  plant(g,len/2-.4,0,.55,false).position.y=4.44;
  return g;
}
function tableSet(parent,x,z,w,d){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  box(g,w,.16,d,0xa9743f,0,1.42,0);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    box(g,.16,1.42,.16,0x7d5636,a*(w/2-.25),.71,b*(d/2-.25)));
  return g;
}
function stool(parent,x,z){
  cyl(parent,.42,.42,.14,0xc98a4b,x,.92,z);
  [[-.26,-.26],[.26,-.26],[-.26,.26],[.26,.26]].forEach(([a,b])=>
    cyl(parent,.05,.04,.88,0x7d5636,x+a,.44,z+b));
}
function cabinet(parent,x,z,w,d,h,color,ry,doors){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  box(g,w,h,d,color,0,h/2,0);
  box(g,w+.12,.1,d+.12,0x8a5f36,0,h+.05,0);
  const n=doors||2;
  for(let i=0;i<n;i++){
    const cx=-w/2+(i+.5)*(w/n);
    box(g,w/n-.14,h-.3,.06,0x000000,cx,h/2,d/2+.01).material=mat(color,.7);
    sph(g,.06,0xd9a84b,cx+(i<n/2?.28:-.28),h/2,d/2+.09);
  }
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    cyl(g,.06,.05,.18,0x6b4a2e,a*(w/2-.2),.09,b*(d/2-.2)));
  return g;
}
function floorLamp(parent,x,z){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  cyl(g,.34,.4,.08,0x6b4a2e,0,.04,0);
  cyl(g,.045,.045,2.9,0x8a6a42,0,1.5,0);
  const shade=cyl(g,.34,.52,.72,0xf7e3bc,0,3.15,0);
  shade.material=mat(0xf7e3bc,.9,0xffd9a0);
  sph(g,.16,0xfff2cf,0,3.0,0).material=mat(0xfff2cf,.5,0xffe2ae);
  return g;
}
function rugRect(parent,x,z,w,d,c1,c2){
  box(parent,w,.05,d,c1,x,.025,z).castShadow=false;
  box(parent,w-.7,.06,d-.7,c2,x,.03,z).castShadow=false;
  box(parent,w-1.6,.07,d-1.6,c1,x,.035,z).castShadow=false;
}
function rugRound(parent,x,z,r){
  [[r,0xd9b48a],[r*.78,0xf0e2c8],[r*.55,0xc98a6a],[r*.34,0xf0e2c8]]
  .forEach(([rr,c],i)=>{
    const m=cyl(parent,rr,rr,.045+i*.008,c,x,.03+i*.006,z,36);
    m.castShadow=false;
  });
}
function picture(parent,x,y,z,w,h,ry,c1,c2){
  const g=new THREE.Group(); g.position.set(x,y,z); g.rotation.y=ry||0;
  parent.add(g);
  box(g,w+.14,h+.14,.07,0x8a5f36,0,0,0);
  box(g,w,h,.09,c1,0,0,0);
  sph(g,w*.2,c2,-w*.15,-h*.1,.06,1.4,.8,.25);
  sph(g,w*.13,0xf7e3bc,w*.22,h*.22,.06,1,1,.25);
  return g;
}
function archedWindow(parent,x,z,ry,w,h){
  const g=new THREE.Group(); g.position.set(x,0,z); g.rotation.y=ry||0;
  parent.add(g);
  const shape=new THREE.Shape();
  shape.moveTo(-w/2,0); shape.lineTo(-w/2,h-w/2);
  shape.absarc(0,h-w/2,w/2,Math.PI,0,true);
  shape.lineTo(w/2,0); shape.closePath();
  const sky=new THREE.Mesh(new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({color:0xbfe0f2}));
  sky.position.set(0,1.15,0); g.add(sky);
  sph(g,w*.3,0x7fae62,-w*.28,1.9,.03,1.2,1,.05).castShadow=false;
  sph(g,w*.36,0x5d8a4a,w*.3,1.7,.03,1.2,1.1,.05).castShadow=false;
  sph(g,w*.11,0xfff6da,w*.26,h+.5,.03,1,1,.05).castShadow=false;
  const frame=new THREE.Mesh(new THREE.TorusGeometry(w/2,.09,10,28,Math.PI),
    mat(0x8a5f36));
  frame.position.set(0,1.15+h-w/2,.05); g.add(frame);
  box(g,.16,h,0.14,0x8a5f36,-w/2,1.15+h/2,.05);
  box(g,.16,h,0.14,0x8a5f36,w/2,1.15+h/2,.05);
  box(g,.09,h,0.1,0x8a5f36,0,1.15+h/2,.05);
  box(g,w,.09,0.1,0x8a5f36,0,1.15+h*.45,.05);
  box(g,w+.5,.16,.4,0xa9743f,0,1.1,.1);
  [-1,1].forEach(a=>{
    const cur=cyl(g,.2,.26,h+.7,0xe9dcc0,a*(w/2+.24),1.15+(h+.7)/2-.3,.16);
    cur.scale.z=.55;
  });
  return g;
}
function pendant(parent,x,z,wallY){
  const g=new THREE.Group(); g.position.set(x,0,z); parent.add(g);
  cyl(g,.025,.025,1.5,0x4a3a2a,0,wallY-.75,0);
  const shade=cyl(g,.12,.4,.48,0x51665a,0,wallY-1.55,0);
  sph(g,.14,0xfff2cf,0,wallY-1.8,0).material=mat(0xfff2cf,.5,0xffe2ae);
  return g;
}
function buildRoomShell(parent,dims,wallColor,trimColor){
  const X=dims.x, H=dims.wall;
  /* 平台與木地板 */
  box(parent,2*X+.7,.68,2*X+.7,0x8a6a48,0,-.34,0).castShadow=false;
  const plankCols=[0xdbaf74,0xd8aa6c,0xdfb47c,0xd5a568];
  const rows=22, pw=2*X/rows;
  for(let i=0;i<rows;i++){
    const m=box(parent,2*X,.1,pw-.03,plankCols[i%4],0,-.05,-X+(i+.5)*pw);
    m.castShadow=false;
  }
  /* 兩面背牆＋護牆板＋踢腳線＋牆頂收邊 */
  box(parent,.36,H,2*X+.36,wallColor,-X-.18,H/2,0);
  box(parent,2*X+.36,H,.36,wallColor,0,H/2,-X-.18);
  box(parent,.1,1.5,2*X,trimColor,-X+.05,.75,0);
  box(parent,2*X,1.5,.1,trimColor,0,.75,-X+.05);
  box(parent,.14,.14,2*X,0xfbf6ea,-X+.07,1.56,0);
  box(parent,2*X,.14,.14,0xfbf6ea,0,1.56,-X+.07);
  box(parent,.5,.16,2*X+.5,0xfbf6ea,-X-.18,H+.08,0);
  box(parent,2*X+.5,.16,.5,0xfbf6ea,0,H+.08,-X-.18);
  const ground=new THREE.Mesh(new THREE.CircleGeometry(46,40),
    mat(dims.bg,1));
  ground.rotation.x=-Math.PI/2; ground.position.y=-.69;
  ground.receiveShadow=true; parent.add(ground);
}
function buildHall(){
  const g=new THREE.Group(); _seed3=11;
  buildRoomShell(g,HALL_ROOM,0xf3ead6,0x7d9b7a);
  const X=HALL_ROOM.x;
  rugRound(g,-.6,2.6,3.1);
  rugRect(g,.6,-5.1,6.4,3.6,0xd9b48a,0xf0e2c8);
  /* 左牆：電視櫃＋電視、書櫃、公告欄、時鐘 */
  cabinet(g,-7.65,3.75,4.5,1.4,1.25,0xa9743f,Math.PI/2,3);
  const tv=new THREE.Group(); tv.position.set(-7.85,1.32,3.75);
  tv.rotation.y=Math.PI/2; g.add(tv);
  box(tv,3.3,1.95,.14,0x2e2a26,0,1.15,0);
  box(tv,3.05,1.7,.16,0x9fd0e8,0,1.15,0).material=
    new THREE.MeshBasicMaterial({color:0x9fd0e8});
  sph(tv,.5,0x6fa055,-.85,.72,.09,1.7,.62,.06).castShadow=false;
  sph(tv,.42,0x5d8a4a,.9,.68,.09,1.6,.6,.06).castShadow=false;
  sph(tv,.26,0xfff6da,.95,1.62,.1,1,1,.15).castShadow=false;
  box(tv,.9,.12,.5,0x2e2a26,0,.06,0);
  bookshelf(g,-7.7,-2.5,4.0,Math.PI/2);
  const board=new THREE.Group(); board.position.set(-X+.12,3.1,7.15);
  board.rotation.y=Math.PI/2; g.add(board);
  box(board,2.5,1.7,.09,0xc98a4b,0,0,0);
  for(let i=0;i<8;i++)
    box(board,.42,.55,.11,[0xfff8ec,0xf2d8a8,0xd8e8d0,0xf7ecd4][i%4],
      -0.95+(i%4)*.62,.42-Math.floor(i/4)*.85,.01,(rnd3()-.5)*.2);
  const clock=cyl(g,.52,.52,.1,0xfbf6ea,-X+.14,3.6,.6);
  clock.rotation.z=Math.PI/2;
  cyl(g,.56,.56,.07,0x8a5f36,-X+.1,3.6,.6).rotation.z=Math.PI/2;
  picture(g,-X+.14,3.3,-5.6,1.15,1.45,Math.PI/2,0xd8e8d0,0x7fae62);
  /* 共用長桌＋凳子＋桌上小物 */
  tableSet(g,-4.8,-4.9,2.8,3.4);
  [[-6.6,-5.9],[-6.6,-4.2],[-3.0,-5.9],[-3.0,-4.2],[-4.8,-7.0]]
    .forEach(([x,z])=>stool(g,x,z));
  box(g,.8,.14,.6,0xc65b4a,-5.3,1.57,-5.4,.3);
  box(g,.7,.12,.55,0x5b7fa6,-5.25,1.7,-5.35,-.15);
  cyl(g,.16,.12,.3,0xfbf6ea,-4.2,1.65,-4.4);
  plant(g,-4.5,-6.1,.5,false).position.y=1.5;
  /* 右牆：窗、沙發、茶几、唱片櫃、落地燈 */
  archedWindow(g,.8,-X+.1,0,4.6,3.1);
  sofa(g,1.0,-7.4,5.0,0xd96f45,0);
  const coffee=cyl(g,1.55,1.55,.14,0xa9743f,1.0,.82,-4.9,28);
  coffee.scale.z=.62;
  [[-.9,-.5],[.9,-.5],[-.9,.5],[.9,.5]].forEach(([a,b])=>
    cyl(g,.06,.05,.78,0x7d5636,1.0+a,.39,-4.9+b*.62));
  cyl(g,.17,.13,.24,0xfbf6ea,.4,1.0,-5.0);
  box(g,.75,.13,.55,0xe0a458,1.55,.96,-4.8,.25);
  plant(g,1.0,-4.65,.42,false).position.y=.89;
  cabinet(g,5.8,-7.7,2.4,1.3,1.3,0xa9743f,0,2);
  cyl(g,.52,.52,.09,0x2e2a26,5.45,1.46,-7.7,28);
  cyl(g,.16,.16,.11,0xd96f45,5.45,1.47,-7.7,20);
  for(let i=0;i<5;i++)
    box(g,.07,.85,.85,BOOK_COLORS[i],6.35+i*.11,1.85,-7.7,0,(i-2)*.05);
  floorLamp(g,4.05,-7.9);
  picture(g,6.1,3.35,-X+.14,1.1,1.4,0,0xf0e2c8,0xd98a5a);
  picture(g,-4.9,3.4,-X+.14,1.25,1.0,0,0xd8e8d0,0x5d8a4a);
  /* 扶手椅組＋邊几 */
  armchair(g,7.25,-4.35,0xe8b84b,-Math.PI/2);
  armchair(g,4.85,-0.05,0xe8b84b,Math.PI);
  cyl(g,.62,.62,.12,0xa9743f,5.6,1.02,-2.2,24);
  cyl(g,.07,.09,1.0,0x7d5636,5.6,.5,-2.2);
  cyl(g,.16,.12,.22,0xfbf6ea,5.4,1.19,-2.3);
  plant(g,5.85,-2.05,.4,false).position.y=1.08;
  /* 盆栽與吊燈 */
  plant(g,-7.55,7.45,1.15,true);
  plant(g,7.7,-7.65,1.0,false);
  plant(g,-2.4,-7.8,1.05,true);
  plant(g,7.85,1.6,.9,false);
  pendant(g,-4.8,-4.9,HALL_ROOM.wall);
  pendant(g,1.0,-5.4,HALL_ROOM.wall);
  return g;
}
function buildRoom(){
  const g=new THREE.Group(); _seed3=23;
  buildRoomShell(g,PERSONAL_ROOM,0xf6efdc,0x8fae8a);
  const X=PERSONAL_ROOM.x;
  rugRect(g,.6,1.3,5.8,4.4,0xd9b48a,0xf0e2c8);
  /* 床（左牆）＋床頭櫃＋檯燈 */
  const bed=new THREE.Group(); bed.position.set(-4.8,0,-1.9); g.add(bed);
  box(bed,3.1,.55,5.2,0x9a6b42,0,.42,0);
  box(bed,3.1,1.9,.32,0xa9743f,0,1.25,-2.55);
  box(bed,2.9,.5,4.95,0xfbf3e2,0,.92,.05);
  box(bed,2.95,.34,3.3,0xd96f45,0,1.12,.85);
  box(bed,.16,.85,3.3,0xc65b3a,1.5,.78,.85);
  box(bed,1.15,.34,.85,0xfbf6ea,-.72,1.3,-2.0,.1);
  box(bed,1.15,.34,.85,0xf3e3c8,.72,1.3,-2.0,-.08);
  box(bed,.8,.3,.6,0xe8b84b,0,1.34,-1.55,.2);
  cabinet(g,-2.45,-4.05,1.1,1.1,1.15,0xa9743f,0,1);
  cyl(g,.07,.09,.62,0x8a6a42,-2.45,1.55,-4.05);
  cyl(g,.3,.44,.55,0xf7e3bc,-2.45,2.05,-4.05).material=
    mat(0xf7e3bc,.9,0xffd9a0);
  plant(g,-1.0,-5.8,1.15,true);
  picture(g,-X+.14,3.2,-3.4,1.05,1.35,Math.PI/2,0xf0e2c8,0xd98a5a);
  picture(g,-X+.14,3.35,-1.4,.95,1.2,Math.PI/2,0xd8e8d0,0x7fae62);
  /* 衣櫃＋書櫃＋扶手椅（左牆前段） */
  cabinet(g,-5.65,2.7,3.0,1.5,4.1,0xa9743f,Math.PI/2,2);
  bookshelf(g,-5.95,5.5,1.9,Math.PI/2);
  armchair(g,-3.35,3.85,0x9ab88a,Math.PI/2);
  cyl(g,.55,.55,.12,0xa9743f,-3.5,1.0,5.85,24);
  cyl(g,.07,.09,.98,0x7d5636,-3.5,.49,5.85);
  sph(g,.24,0xfbf6ea,-3.5,1.28,5.85,1,.82,1);
  floorLamp(g,-4.55,0.95);
  plant(g,5.9,5.9,.95,false);
  /* 三角旗串（左牆） */
  for(let i=0;i<9;i++){
    const z=-5.4+i*1.25, y=3.95-Math.sin(i/8*Math.PI)*.35;
    const tri=new THREE.Mesh(new THREE.ConeGeometry(.3,.62,3),
      mat([0xd96f45,0xe8b84b,0x8fae7a,0xf3e3c8][i%4]));
    tri.position.set(-X+.28,y,z); tri.rotation.x=Math.PI;
    tri.rotation.y=Math.PI/2; tri.scale.z=.25; g.add(tri);
  }
  /* 書桌＋椅＋窗（右牆） */
  archedWindow(g,2.9,-X+.1,0,3.6,2.9);
  tableSet(g,2.9,-5.65,3.4,1.5);
  box(g,1.15,.09,.8,0x3d444c,2.9,1.55,-5.75);
  const lap=box(g,1.15,.8,.07,0x2e343c,2.9,1.95,-6.12);
  lap.rotation.x=-.18;
  box(g,1.0,.65,.09,0xbfe0f2,2.9,1.96,-6.08).material=
    new THREE.MeshBasicMaterial({color:0xbfe0f2});
  box(g,.75,.14,.55,0xc65b4a,1.75,1.57,-5.7,.2);
  box(g,.68,.12,.5,0x5b7fa6,1.78,1.7,-5.68,-.1);
  cyl(g,.16,.12,.28,0xfbf6ea,4.05,1.64,-5.55);
  plant(g,4.35,-6.0,.42,false).position.y=1.5;
  const chair=new THREE.Group(); chair.position.set(2.9,0,-4.05);
  chair.rotation.y=Math.PI; g.add(chair);
  box(chair,1.05,.14,1.0,0x8fae7a,0,.98,0);
  box(chair,1.05,1.25,.13,0xa9743f,0,1.75,-.48);
  [[-1,-1],[1,-1],[-1,1],[1,1]].forEach(([a,b])=>
    cyl(chair,.055,.045,.95,0x7d5636,a*.44,.48,b*.42));
  /* 梳妝櫃＋圓鏡＋盆栽 */
  cabinet(g,5.7,-2.7,3.0,1.35,1.7,0xa9743f,-Math.PI/2,3);
  const mirror=cyl(g,.78,.78,.09,0xcfe4ee,6.32,3.05,-2.7,32);
  mirror.rotation.z=Math.PI/2;
  mirror.material=new THREE.MeshStandardMaterial({color:0xcfe4ee,
    roughness:.15,metalness:.55});
  const mring=new THREE.Mesh(new THREE.TorusGeometry(.8,.07,10,36),
    mat(0xa9743f));
  mring.position.set(6.3,3.05,-2.7); mring.rotation.y=Math.PI/2; g.add(mring);
  plant(g,5.35,-5.75,.95,false);
  picture(g,5.6,3.3,-X+.14,1.0,1.3,0,0xd8e8d0,0x7fae62);
  pendant(g,-4.8,-1.9,PERSONAL_ROOM.wall);
  pendant(g,2.9,-4.4,PERSONAL_ROOM.wall);
  return g;
}
function buildThree(){
  if(renderer) return true;
  try{
    renderer=new THREE.WebGLRenderer({antialias:true});
  }catch(e){ $("#fallback").style.display="flex"; return false; }
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFSoftShadowMap;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.08;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.domElement.className="scene-3d";
  sceneEl.appendChild(renderer.domElement);
  threeScene=new THREE.Scene();
  camera=new THREE.OrthographicCamera(-1,1,1,-1,-60,120);
  const hemi=new THREE.HemisphereLight(0xfff4e0,0x8a9a7a,1.15);
  threeScene.add(hemi);
  const sun=new THREE.DirectionalLight(0xffe8c4,2.4);
  sun.position.set(9,15,5); sun.castShadow=true;
  sun.shadow.mapSize.set(2048,2048);
  sun.shadow.camera.left=-15; sun.shadow.camera.right=15;
  sun.shadow.camera.top=15; sun.shadow.camera.bottom=-15;
  sun.shadow.camera.far=45; sun.shadow.bias=-0.0006;
  threeScene.add(sun);
  const fill=new THREE.DirectionalLight(0xd8e8ff,.55);
  fill.position.set(-8,7,-6); threeScene.add(fill);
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
function ensureCharSprite(c){
  if(c.sprite) return;
  const loader=new THREE.TextureLoader();
  c.texWalk=loader.load(WALK_SHEET_URL);
  c.texWalk.colorSpace=THREE.SRGBColorSpace;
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
}
function syncChar(c){
  ensureCharSprite(c);
  const walking=c.moving&&!c.grabbed&&!c.thrownBy&&!c.flyingThrow
    &&!c.hop&&!c.falling&&!c.atkKind&&c.waveT<=0&&c.fightT<=0;
  const hgt=2.08*CHAR_SCALE;
  let wid,flip;
  if(walking){
    const fY=c.faceY===undefined?1:c.faceY;
    let row;
    if(fY<-.35){ row=2; flip=(c.faceX||0)<-.12?-1:1; }
    else if(Math.abs(c.faceX||0)>.55){ row=1; flip=c.faceX<0?-1:1; }
    else{ row=0; flip=(c.faceX||0)<-.12?-1:1; }
    const frame=Math.floor((c.walkPhase||0)/(Math.PI/2))%4;
    const key="walk"+row+"-"+frame+"-"+flip;
    if(c._poseKey!==key){
      c._poseKey=key;
      if(c.spriteMat.map!==c.texWalk){ c.spriteMat.map=c.texWalk;
        c.spriteMat.needsUpdate=true; }
      c.texWalk.repeat.set(flip/4,1/3);
      c.texWalk.offset.set(flip>0?frame/4:(frame+1)/4,1-(row+1)/3);
    }
    wid=hgt/.95*400/600;
  }else{
    const name=charPoseName(c);
    flip=(c.faceX||0)<-.12?-1:1;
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
  const walkBob=c.moving&&!reducedMotion
    ?Math.abs(Math.sin(c.walkPhase||0))*.07:0;
  const spinX=Math.cos(c.spin||0);
  const turnScale=c.turnT>0
    ?1-.2*Math.sin(Math.PI*(1-c.turnT/.09)):1;
  const sx=(c.sx||1)*turnScale
    *(Math.abs(spinX)<.12?.12*Math.sign(spinX||1):spinX);
  const sy=(c.sy||1);
  c.sprite.scale.set(wid*sx,(walking?hgt/.95:hgt)*sy,1);
  c.sprite.position.set(c.pos.x,
    c.pos.y+(c.bob||0)*1.55+walkBob,c.pos.z);
  c.spriteMat.rotation=c.tilt||0;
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
}
function drawScene(){
  if(!sceneOK||!renderer) return;
  if(drawScene._bg!==ROOM.bg){
    drawScene._bg=ROOM.bg;
    threeScene.background=new THREE.Color(ROOM.bg);
    wrap.style.background=ROOM.bg;
    sceneEl.style.background=ROOM.bg;
  }
  const inRoom=typeof inPersonalRoom==="function"&&inPersonalRoom();
  hallGroup.visible=!inRoom; roomGroup.visible=inRoom;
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
      if(!vis) c.poopMesh.visible=false; }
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
    renderer.setPixelRatio(Math.min(devicePixelRatio||1,2));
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
