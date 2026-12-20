/* 聊聊基地 — app-scene.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ============ 高清像素場景（邏輯層） ============
   大廳／單人房與人物全部自己產：程序幾何＋程序貼圖，
   不下載現成模型。人物是骨骼 rig（五官情緒＋肢體動作），
   家具固定不可搬移；每件家具另有一份隱形佔地資料做
   碰撞／尋路／支撐面。
   World coords: x right-down, z left-down. */
const wrap=$("#sceneWrap"), sceneEl=$("#scene"), labelsEl=$("#labels");
let sceneOK=false, zoom=1;
/* false = 預設 fit：場景放大填滿、上下緣貼邊（見 computeView），視窗
   resize、聊天面板收合／開啟都維持 fit；使用者手動縮放（+/−、
   滾輪、捏合）或拖曳平移後改 true，之後可用區變化只補償
   zoom/pan 保持絕對大小與位置，不強制拉回預設。雙擊場景
   （resetView）回到預設 fit 並清掉手動狀態。 */
let viewManual=false;
/* 等角投影（2026-12-20 室內手繪像素地圖）：
   x 往右下、z 往左下，ISO_X=.62、ISO_Y=.283、
   高度 .92，與大廳／個人房場景圖的地板菱形
   （半寬:半高＝790:360）對齊，人物腳下座標貼合
   圖面地面、不穿地板。所有投影走 P()；逆運算在
   app-actions.js 的 floorPoint／screenToWorld 用同一組
   基底。viewTilt／PROJ_SKEW 留給舊把手相容。 */
const ISO_X=.62, ISO_Y=.283;
const viewTilt=ISO_Y*2;
const tiltAxisX=()=>1;
const tiltHeightScale=()=>.92;
const PROJ_SKEW=0;
let chatOpen=1; /* 1 = chat panel open, 0 = collapsed (animated) */
let S=40, ox=0, oy=0, viewW=800, viewH=600;
const isSmallScreen=()=>!floatWin&&(Math.min(innerWidth,innerHeight)<560
  ||/Mobi|Android|iPhone/.test(navigator.userAgent));
/* 大廳 17.16x17.16、個人房 13.2x13.2（世界單位）；
   plateW／plateH／oyOff 與 app-pixel.js PX_MAPS 同步：
   底圖寬高（世界單位）與地板中心相對底圖中心的偏移，
   fit 讓場景可見邊緣填滿畫面、oy 對齊地板中心。
   底圖為大廳 1720x1450、個人房 s61 核准四景
   1800x1446（薄牆頂／薄地板邊，室內與 s56 同倍率、
   地板中心與碰撞世界座標不變），這裡必須用現行
   plate 尺寸算 fit：
   oyOff＝-PX_MAPS.offY（地板中心在底圖中心下方）。
   舊版 fit 仍用擴圖前的寬扁尺寸（26.93x15.08／
   20.72x11.6），算出的 S 太大，實際畫的底圖比可用區
   高出約三成、上下被裁，視角也與底圖比例脫節；
   若再混到舊快取的 app-pixel（舊 plate 尺寸）配新圖，
   整張場景就被壓進寬扁矩形拉伸壓扁、遮擋層位置全錯。
   兩邊尺寸務必同版同步，改圖必改這裡。 */
/* visW／visH／visCX／visCY：底圖實際可見內容（alpha 量測
   bbox）佔整張 plate 的比例與中心——大廳 1720x1450 可見
   x 65–1654、y 42–1412，個人房 1800x1446 可見 x 106–1695、
   y 79–1374（四景 alpha 輪廓相同）。預設 fit 以可見邊緣
   為準貼齊畫面上下緣，透明邊不算黑底。 */
const HALL_ROOM={x:8.58,z:8.58,wall:4.6,thick:.68,bg:palShade(PALETTE.deepWood,-0.72),
  plateW:23.16,plateH:19.524,oyOff:3.36,
  visW:.9238,visH:.9448,visCX:.4997,visCY:.5014};
const PERSONAL_ROOM={x:6.6,z:6.6,wall:4.3,thick:.68,bg:palShade(PALETTE.deepWood,-0.72),
  plateW:18.5567,plateH:14.9072,oyOff:2.0722,
  visW:.8828,visH:.8956,visCX:.5003,visCY:.5024};
let ROOM=HALL_ROOM;
/* Character-centre limit for the current scene (pad = clearance from
   the floor edge; .32 is the usual walking limit). */
const worldLimit=pad=>ROOM.x-(pad===undefined?.32:pad);
/* Hall coordinates arriving over the network are always hall-sized,
   even while I am looking at my personal room. */
const hallLimit=pad=>HALL_ROOM.x-(pad===undefined?.32:pad);
const CHAR_SCALE=0.679; /* s75 生物放大 1.4 倍、高約 1.34S：名牌泡泡／狀態徽章跟著等比放大，標籤錨腳底跟隨不錯位 */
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
/* 廣場物件佔地：以廣場座標（u 橫向／v 縱深）定義，
   換算回世界座標的軸向包圍盒做碰撞／支撐。 */
/* 家具資料來自 app-pixel.js（畫面與碰撞共用同一份）：
   每件 {kind,name,x,z,w,d,h,top} 轉成佔地矩形＋支撐面。 */
function makePiece(it){
  const x0=it.x-it.w/2,x1=it.x+it.w/2,z0=it.z-it.d/2,z1=it.z+it.d/2;
  const baseY=it.baseY||0;
  const item={name:it.name,x:it.x,z:it.z,w:it.w,d:it.d,
    h:baseY+it.h,rot:0,rect:{x0,x1,z0,z1},surfaces:[],
    extraSolids:[]};
  if(it.top) item.surfaces=[{name:it.name,h:baseY+it.top,
    w:it.w*.92,d:it.d*.92}];
  else item.extraSolids=[{name:it.name,h:baseY+it.h,
    w:it.w,d:it.d}];
  return item;
}
const HALL_ITEMS=PX_HALL_ITEMS.map(makePiece);
const ROOM_ITEMS=PX_ROOM_ITEMS.map(makePiece);
const SURFACES=HALL_ITEMS.flatMap(itemSurfaces);
function insideSurface(sf,x,z){
  if(sf.cx!==undefined){
    const dx=(x-sf.cx)/sf.rx, dz=(z-sf.cz)/sf.rz;
    return dx*dx+dz*dz<=1;
  }
  return x>=sf.x0&&x<=sf.x1&&z>=sf.z0&&z<=sf.z1;
}
/* 地面支撐：家具頂面優先，否則地形高度（高台／樓梯／
   拱橋，app-pixel.js pxTerrainH）。terrain:true 表示這是
   地面本身、不是家具，人物可自由走在其上。 */
function terrainSurface(x,z){
  const inRoom=typeof inPersonalRoom==="function"
    &&inPersonalRoom();
  return {name:"地面",h:pxTerrainH(x,z,inRoom),
    depth:-999,terrain:true};
}
function supportAt(x,z){
  let best=null;
  for(const sf of SURFACES)
    if((!best||sf.h>best.h)&&insideSurface(sf,x,z)) best=sf;
  const ground=terrainSurface(x,z);
  return best&&best.h>ground.h?best:ground;
}
const isGroundSup=sf=>!!(sf&&sf.terrain);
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
  if(!isGroundSup(supportAt(x,z))) return true;
  for(const sf of SOLIDS){
    if(sf===ignore) continue;
    if(solidDist(sf,x,z)<CHAR_R) return true;
  }
  return false;
}
/* A clean floor spot: on the floor itself, clear of every object. All
   walking destinations, NPC wander targets and jump landings use this. */
function isFloorSpot(x,z){
  return isGroundSup(supportAt(x,z))&&!floorBlockedAt(x,z);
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
  if(isGroundSup(sup)) return !floorBlockedAt(x,z);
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
    if(isGroundSup(sup)){
      /* stepping off the edge: own ring is fine, other objects are not
         approached and never entered */
      if(SOLIDS.some(sf=>sf!==c.placedOn&&solidDist(sf,x,z)===0)) return false;
      return SOLIDS.every(sf=>sf===c.placedOn
        ||solidDist(sf,x,z)>=CHAR_R
        ||solidDist(sf,x,z)>=solidDist(sf,c.pos.x,c.pos.z)-.0005);
    }
    return false; /* another surface: not without being grabbed there */
  }
  if(!isGroundSup(sup)) return false;
  /* 懸崖／高台邊：不能往上爬（樓梯與橋的坡度每步很小，
     不受影響），往下走則由 tryMove 觸發掉落 */
  if(sup.h>c.pos.y+STEP_UP) return false;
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
  let prevH=supportAt(x0,z0).h;
  for(let i=1;i<=n;i++){
    const x=x0+(x1-x0)*i/n, z=z0+(z1-z0)*i/n, sup=supportAt(x,z);
    if(placed&&sup===placed) continue;
    if(!isFloorSpot(x,z)) return false;
    if(sup.h-prevH>0.65) return false; /* 不切過懸崖往上 */
    prevH=sup.h;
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
    if(!isGroundSup(sup)) return "blocked";
    if(SOLIDS.some(sf=>solidDist(sf,x,z)===0)) return "blocked"; /* lamp / foliage footprint */
    return floorBlockedAt(x,z)?"ring":"floor";
  };
  const startKind=placed?"placed":cellKind(sx,sz);
  const canEnter=(fromKind,toKind,fromH,toH)=>{
    if(toKind==="blocked") return false;
    if(toKind==="placed") return fromKind==="placed";
    /* 高度差：樓梯／橋可走，懸崖往上不可（往下可掉，
       但加成本讓路線優先走樓梯） */
    if(fromH!==undefined&&toH!==undefined
       &&toH-fromH>0.65) return false;
    return true;
  };
  const cellH=(ix,iz)=>supportAt(cellCenter(ix),cellCenter(iz)).h;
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
      const fromH=cellH(ix,iz), toH=cellH(nx,nz);
      if(!canEnter(fromKind,toKind,fromH,toH)) continue;
      if(dx&&dz&&(!canEnter(fromKind,cellKind(ix+dx,iz),
                    fromH,cellH(ix+dx,iz))
                 ||!canEnter(fromKind,cellKind(ix,iz+dz),
                    fromH,cellH(ix,iz+dz)))) continue;
      let cost=Math.hypot(dx,dz)*GRID.cell
        +Math.max(0,fromH-toH-0.65)*2.2; /* 掉下懸崖是下策 */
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
  c.pos.y=pxTerrainH(c.pos.x,c.pos.z,false); c.placedOn=null;
});
/* Ambient-animation clock: frozen for prefers-reduced-motion, paused while
   the Excel boss key covers the scene. */
let ambientT=2.4;
const markerObj={x:0,z:0,y:0,alpha:0};
const motionQuery=matchMedia("(prefers-reduced-motion: reduce)");
let reducedMotion=motionQuery.matches;
if(motionQuery.addEventListener) motionQuery.addEventListener("change",e=>{ reducedMotion=e.matches; });
const excelOpen=()=>$("#excel").classList.contains("show");
function P(x,y,z){ return [ox+(x-z)*ISO_X*S,
  oy+(x+z)*ISO_Y*S-(y||0)*S*tiltHeightScale()]; }
/* ============================================================
   高清像素渲染層（2026-12-20 改版，見 app-pixel.js）
   大廳／單人房場景圖＋程式繪製生物，夏日／夏夜／
   冬日／冬夜依系統時間同步（四景每 10 分鐘輪換
   一景，無手動切換，見 app-pixel.js）。
   碰撞／尋路／支撐面與聊天排版不變。
   renderer／threeScene 保留為 null，給舊把手相容。 */
let renderer=null, threeScene=null, camera=null;
let hallGroup=null, roomGroup=null;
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
/* 生物繪製在 app-pixel.js；c.rig 只留相容空殼，
   讓 removeChar／rebuildLook 等既有呼叫照常運作。
   生物動畫狀態在 c.crRig（app-pixel.js）。 */
function buildCharRig(c){
  return {root:{visible:true},shadowMesh:{visible:true},
    poopMesh:{visible:false},fxSprites:[]};
}
function ensureCharRig(c){
  if(!c.rig) c.rig=buildCharRig(c);
  return c.rig;
}
function rebuildLook(c){
  if(!c) return;
  c.rig=null; ensureCharRig(c);
}
function drawScene(){
  if(!sceneOK) return;
  pixelDraw();
}
const _fxTexCache={};
function fxTexture(type){
  if(_fxTexCache[type]) return _fxTexCache[type];
  /* s78 特效貼圖 192px 高清渲染（原 96 放大會糊），
     繪製座標不變、整體縮放 2 倍 */
  const cv=document.createElement("canvas"); cv.width=cv.height=192;
  const x=cv.getContext("2d"); x.translate(96,96); x.scale(2,2);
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
    x.fillStyle=palAlpha(PALETTE.snowWhite,.75);
    x.beginPath(); x.ellipse(-8,14,5,9,-.4,0,7); x.fill(); };
  const star=(c,n,r1,r2)=>{ x.fillStyle=c; x.beginPath();
    for(let i=0;i<n*2;i++){
      const r=i%2?r2:r1, a=i/(n*2)*Math.PI*2-Math.PI/2;
      const px=Math.cos(a)*r, py=Math.sin(a)*r;
      i?x.lineTo(px,py):x.moveTo(px,py);
    }
    x.closePath(); x.fill(); };
  switch(type){
    case "heart": x.fillStyle=palMix(PALETTE.roseRed,PALETTE.redCarpet,0.3); heart(); break;
    case "tear": drop(palMix(PALETTE.skyBlue,PALETTE.curtainBlue,0.25)); break;
    case "sweat": drop(palMix(PALETTE.skyBlue,PALETTE.snowWhite,0.4)); break;
    case "star": star(PALETTE.warmYellow,5,34,15); break;
    case "sparkle": star(palMix(PALETTE.lemonYellow,PALETTE.cream,0.4),4,36,9); break;
    case "anger": x.strokeStyle=PALETTE.redCarpet; x.lineWidth=11;
      [[-22,-22,22,22],[22,-22,-22,22]].forEach(([a,b,c2,d])=>{
        x.beginPath(); x.moveTo(a,b);
        x.quadraticCurveTo(0,0,c2,d); x.stroke(); }); break;
    case "steam": x.strokeStyle=palAlpha(palMix(PALETTE.snowWhite,PALETTE.skyBlue,0.3),.9); x.lineWidth=9;
      [-14,14].forEach(off=>{ x.beginPath();
        x.moveTo(off,30); x.bezierCurveTo(off-16,8,off+16,-8,off,-30);
        x.stroke(); }); break;
    case "zzz": x.fillStyle=palMix(PALETTE.lavender,PALETTE.curtainBlue,0.35);
      x.font="bold 44px sans-serif"; x.textAlign="center";
      x.fillText("Z",-8,16); x.font="bold 30px sans-serif";
      x.fillText("z",20,-12); break;
    case "note": x.fillStyle=palMix(PALETTE.mint,PALETTE.tealSofa,0.45);
      x.font="bold 62px sans-serif"; x.textAlign="center";
      x.fillText("♪",0,24); break;
    case "exclaim": x.fillStyle=palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45);
      x.font="bold 72px sans-serif"; x.textAlign="center";
      x.fillText("!",0,28); break;
    case "question": x.fillStyle=PALETTE.curtainBlue;
      x.font="bold 64px sans-serif"; x.textAlign="center";
      x.fillText("?",0,26); break;
    case "dots": x.fillStyle=PALETTE.milkTeaBrown;
      [-24,0,24].forEach(off=>{ x.beginPath();
        x.arc(off,8,8,0,7); x.fill(); }); break;
    case "impact": star(palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.35),8,38,16); break;
    case "speed": x.strokeStyle=palAlpha(PALETTE.snowWhite,.85); x.lineWidth=8;
      [-18,0,18].forEach(off=>{ x.beginPath();
        x.moveTo(-34,off); x.lineTo(30,off); x.stroke(); }); break;
    case "dust": x.fillStyle=palAlpha(palMix(PALETTE.cream,PALETTE.milkTeaBrown,0.4),.8);
      [[-14,8,20],[12,12,24],[0,-4,18]].forEach(([a,b,r])=>{
        x.beginPath(); x.arc(a,b,r,0,7); x.fill(); }); break;
    case "ring": x.strokeStyle=palAlpha(palMix(PALETTE.warmYellow,PALETTE.cream,0.4),.9); x.lineWidth=7;
      x.beginPath(); x.ellipse(0,0,38,15,0,0,7); x.stroke(); break;
    case "stink": x.strokeStyle=palAlpha(palMix(PALETTE.mint,PALETTE.tealSofa,0.35),.9); x.lineWidth=8;
      [-16,16].forEach(off=>{ x.beginPath();
        x.moveTo(off,30); x.bezierCurveTo(off+16,8,off-16,-8,off,-30);
        x.stroke(); }); break;
    case "splat": x.fillStyle=PALETTE.deepWood;
      [[0,0,20],[-24,10,11],[24,8,12],[6,-22,10]].forEach(([a,b,r])=>{
        x.beginPath(); x.arc(a,b,r,0,7); x.fill(); }); break;
    default: star(palMix(PALETTE.lemonYellow,PALETTE.cream,0.4),4,32,10);
  }
  _fxTexCache[type]=cv; return cv;
}
/* 3D 房間在世界單位下的投影寬高（fit／平移邊界共用） */
function sceneImageSizeUnits(){
  return {w:ROOM.plateW,h:ROOM.plateH};
}
function computeView(){
  viewW=wrap.clientWidth||800; viewH=wrap.clientHeight||600;
  /* 預設 fit（s64 放大填滿）：以場景可見邊緣（visW／visH，
     透明邊不算）為準放大到最上緣與下緣幾乎觸碰畫面上下
     邊界，只留 6–10px 極小邊距，減少黑底；寬度同時受
     可用區上限保護（桌面聊天面板左側、手機畫面寬），
     不裁牆尖、不裁平台底、也不被聊天面板蓋住——窄／直式
     畫面寬度先到頂時改以寬度填滿、上下留黑。寬度未到頂
     時場景置中於可用區（工具列與輸入列／聊天抽屜之間），
     高度填滿時中心被夾回畫面正中、上下緣貼邊，工具列與
     輸入列只疊在場景前後景上、尖端與底角仍露在邊緣。
     zoom=1 即這個預設比例；手動縮放／平移後 viewManual=true，
     可用區變化（resize、聊天收合、進出個人房、PiP 搬移）時
     補償 zoom/pan 保持絕對大小位置，不拉回預設；未手動時
     則自動重新 fit。雙擊回到預設填滿。 */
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
  /* 上下貼邊的極小邊距：可見最上緣／下緣距畫面邊界
     只留這麼多，不被邊界切掉。 */
  const edge=clamp(Math.round(Math.min(viewW,viewH)*.01),6,10);
  const availLeft=edge;
  const availTop=m.topBottom+Math.round(margin*.75);
  let availRight, availBottom;
  if(inPersonalRoom()){
    /* 個人房沒有聊天面板與輸入列：寬度用滿畫面，
       高度直接貼齊上下邊界。 */
    availRight=viewW-edge;
    availBottom=viewH-edge;
  }else if(mobile){
    /* 聊天面板是下方抽屜：寬度用滿畫面；可用區下緣
       （抽屜／輸入列上方）只在寬度先到頂、場景較矮時
       決定置中位置，不再壓縮預設大小。 */
    availRight=viewW-edge;
    availBottom=m.composerTop-margin-(m.chatH+margin)*chatOpen;
  }else{
    /* 聊天面板在右側：寬度上限是它左邊那塊（收合時用滿寬），
       場景不鑽到面板底下；下緣同上只決定置中位置。 */
    availRight=viewW-edge-(m.chatW+16)*chatOpen;
    availBottom=m.composerTop-margin;
  }
  const availW=Math.max(120,availRight-availLeft);
  const imgSize=sceneImageSizeUnits();
  const visW=ROOM.visW||1, visH=ROOM.visH||1;
  /* 高度填滿畫面（可見上下緣貼邊）與寬度塞進可用區取小者 */
  const fitS=Math.min(availW/(imgSize.w*visW),
    Math.max(120,viewH-edge*2)/(imgSize.h*visH));
  const centerX=(availLeft+availRight)/2;
  const visHpx=imgSize.h*visH*fitS;
  /* 先置中於可用區，再夾進畫面內：高度填滿時中心回到
     畫面正中、上下緣各留 edge；寬度到頂時維持可用區
     置中，不被工具列／輸入列／聊天抽屜蓋住。 */
  const centerY=clamp((availTop+availBottom)/2,
    edge+visHpx/2,Math.max(edge+visHpx/2,viewH-edge-visHpx/2));
  /* 可見內容中心與底圖中心差 visCX／visCY，先換回底圖
     中心；地板中心在底圖中心下方 oyOff 世界單位（等角
     地板菱形中心偏下）：oy 對齊地板中心（app-pixel 以
     offY=-oyOff 畫底圖）。 */
  const plateCX=centerX-((ROOM.visCX||.5)-.5)*imgSize.w*fitS;
  const plateCY=centerY-((ROOM.visCY||.5)-.5)*imgSize.h*fitS;
  const fitOy=plateCY+(ROOM.oyOff||0)*fitS*zoom;
  /* 手動縮放／平移後：可用區變了也保持絕對大小與位置，
     只換算 zoom/pan 的基準，不強制拉回預設 fit。 */
  const prevFit=computeView._fit;
  if(viewManual&&prevFit
     &&(Math.abs(prevFit.S-fitS)>.001
        ||Math.abs(prevFit.ox-centerX)>.01
        ||Math.abs(prevFit.oy-centerY)>.01)){
    zoom=zoom*prevFit.S/fitS;
    pan.x+=prevFit.ox-centerX;
    pan.y+=prevFit.oy-centerY;
  }
  computeView._fit={S:fitS,ox:centerX,oy:centerY};
  S=fitS*zoom;
  viewBase={ox:plateCX,oy:fitOy,S,cx:centerX,cy:centerY};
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
  const topExtent=ROOM.plateH/2*S0;
  const bottomExtent=ROOM.plateH/2*S0;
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
/* 切換場景時取消進行中的視角動畫（雙擊重置／平移回彈／
   造型面板還原）：舊場景的動畫目標不准寫進新場景，
   大廳與單人房的縮放平移互不影響。 */
function cancelViewAnim(){
  if(_viewAnim) appWin().cancelAnimationFrame(_viewAnim);
  _viewAnim=null;
}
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
   預設 zoom=1 是放大填滿（上下緣貼邊）；手動可縮到 .55
   看更多周邊黑底，也可放大到 2.5 近看。 */
function setZoomAt(newZoom,px,py){
  newZoom=clamp(newZoom,.55,2.5); /* 250% 上限，素材不放大糊化 */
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
  pixelResize();
  if(sceneOK){
    try{ drawScene(); }catch(e){ /* labels still follow */ }
    updateLabels();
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
function initScene(){
  if(!buildPixel()) return;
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
  c.rig=null;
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
    c.labelEl.setAttribute("aria-label",c.npcSlime
      ?c.name+"，NPC，右鍵互動"
      :c.name+(c.isMe?"（我）":"")+"，狀態："+d.label);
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
  cool:["sparkle"],plead:["heart"],scared:["sweat","exclaim"],
  smug:["sparkle","sparkle"],eyeroll:["dots"],tongue:["heart"],
  pout:["tear"],excited:["star","sparkle","note"]};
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
  if(/😱|害怕|好怕|救命啊/.test(t)) return "scared";
  if(/😏|得意|哼哼|我厲害吧/.test(t)) return "smug";
  if(/🙄|無奈|翻白眼|受不了/.test(t)) return "eyeroll";
  if(/😛|😜|吐舌/.test(t)) return "tongue";
  if(/🥺|委屈|嘟嘴/.test(t)) return "pout";
  if(/🤩|興奮|太棒了|衝啊/.test(t)) return "excited";
  if(/😵|暈眩|好暈/.test(t)) return "dizzy";
  if(/😭|哭|嗚嗚|好難過|傷心/.test(t)) return "cry";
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
  const p=project(c.pos,1.85); if(!p) return;
  const el=document.createElement("div"); el.className="float-emo"; el.textContent=emo;
  el.style.left=p.x+"px"; el.style.top=p.y+"px";
  wrap.appendChild(el); setTimeout(()=>el.remove(),1700);
  if(c.isMe&&ONLINE&&Net) Net.sendEmoji(emo);
}
/* original big-expression animated stickers (no visible text; the
   label only names them for screen readers), each with its own tint,
   looping motion class stk-<id> and matching face mood / effects */
const STICKERS=[
  {id:"laugh",emo:"😂",label:"開心大笑",mood:"laugh",bg:palMix(PALETTE.lemonYellow,PALETTE.cream,0.55)},
  {id:"love",emo:"❤️",label:"愛心",mood:"love",bg:palMix(PALETTE.peachPink,PALETTE.cream,0.55)},
  {id:"cry",emo:"😭",label:"哭哭",mood:"cry",bg:palMix(PALETTE.skyBlue,PALETTE.snowWhite,0.55)},
  {id:"surprised",emo:"😮",label:"驚訝",mood:"surprised",bg:palMix(PALETTE.warmYellow,PALETTE.cream,0.6)},
  {id:"angry",emo:"😡",label:"生氣",mood:"angry",bg:palMix(PALETTE.coralOrange,PALETTE.cream,0.55)},
  {id:"thumbs",emo:"👍",label:"讚",mood:"happy",bg:palMix(PALETTE.mint,PALETTE.cream,0.55)},
  {id:"ok",emo:"👌",label:"OK",mood:"cool",bg:palMix(PALETTE.lakeTeal,PALETTE.snowWhite,0.55)},
  {id:"fighting",emo:"💪",label:"加油",mood:"fight",bg:palMix(PALETTE.warmYellow,PALETTE.cream,0.5)},
  {id:"night",emo:"🌙",label:"晚安",mood:"sleepy",bg:palMix(PALETTE.lavender,PALETTE.snowWhite,0.55)},
  {id:"thanks",emo:"🙏",label:"謝謝",mood:"plead",bg:palMix(PALETTE.cream,PALETTE.snowWhite,0.4)},
  {id:"wave",emo:"👋",label:"哈囉",mood:"happy",bg:palMix(PALETTE.mint,PALETTE.snowWhite,0.5)},
  {id:"shy",emo:"😳",label:"害羞",mood:"shy",bg:palMix(PALETTE.peachPink,PALETTE.snowWhite,0.55)},
  {id:"scared",emo:"😱",label:"害怕",mood:"scared",bg:palMix(PALETTE.lavender,PALETTE.skyBlue,0.5)},
  {id:"smug",emo:"😏",label:"得意",mood:"smug",bg:palMix(PALETTE.cream,PALETTE.snowWhite,0.4)},
  {id:"eyeroll",emo:"🙄",label:"無奈",mood:"eyeroll",bg:palMix(PALETTE.snowWhite,PALETTE.lavender,0.35)},
  {id:"tongue",emo:"😛",label:"吐舌頭",mood:"tongue",bg:palMix(PALETTE.peachPink,PALETTE.snowWhite,0.55)},
  {id:"pout",emo:"🥺",label:"委屈",mood:"pout",bg:palMix(PALETTE.skyBlue,PALETTE.snowWhite,0.55)},
  {id:"excited",emo:"🤩",label:"興奮",mood:"excited",bg:palMix(PALETTE.lemonYellow,PALETTE.cream,0.55)},
  {id:"dizzy",emo:"😵",label:"暈眩",mood:"dizzy",bg:palMix(PALETTE.lavender,PALETTE.snowWhite,0.55)},
  {id:"think",emo:"🤔",label:"思考",mood:"think",bg:palMix(PALETTE.cream,PALETTE.snowWhite,0.4)},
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
    c.labelEl.style.zIndex=String(40+Math.round(c.pos.z*4));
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

