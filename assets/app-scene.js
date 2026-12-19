/* 聊聊基地 — app-scene.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= flat-vector isometric scene (Canvas 2D) =================
   Original artwork in the requested style: light walls, thick wood
   platform, a few rattan pendants and glass terrarium globes with
   short trailing vines scattered irregularly along the wall tops,
   colourful bookshelf, TV, night
   window, sofa,
   rugs, coffee table, floor lamp, plants and clock. Characters are simple
   front-facing little people (round face, dot eyes, smile, hoodie, white
   shoes) — no 3D clay look. World coords: x right-down, z left-down. */
const wrap=$("#sceneWrap"), sceneEl=$("#scene"), labelsEl=$("#labels");
let canvas=null, ctx=null, sceneOK=false, zoom=1;
/* false = 預設 fit：大廳自動填滿可用區（見 computeView），視窗
   resize、聊天面板收合／開啟都維持 fit；使用者手動縮放（+/−、
   滾輪、捏合）或拖曳平移後改 true，之後可用區變化只補償
   zoom/pan 保持絕對大小與位置，不強制拉回預設。雙擊場景
   （resetView）回到預設 fit 並清掉手動狀態。 */
let viewManual=false;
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
/* armchair centred (cx,cz), back on the -dir x side, facing dir x */
function armchairSurfaces(cx,cz,dir,depth){
  const bx0=cx+Math.min(dir*-.63,dir*-.27), bx1=cx+Math.max(dir*-.63,dir*-.27);
  const sx0=cx+Math.min(dir*-.36,dir*.49), sx1=cx+Math.max(dir*-.36,dir*.49);
  return [
    _rect("扶手椅靠背",1.3,depth,bx0,bx1,cz-.66,cz+.66),
    _rect("扶手椅扶手",1.05,depth,cx-.54,cx+.54,cz-.72,cz-.4),
    _rect("扶手椅扶手",1.05,depth,cx-.54,cx+.54,cz+.4,cz+.72),
    _rect("扶手椅座面",0.86,depth,sx0,sx1,cz-.42,cz+.42),
  ];
}
/* sofa centred (cx,cz), back on the dir z side, facing -dir z */
function sofaSurfaces(cx,cz,dir,length,depth){
  const bz0=cz+Math.min(dir*.41,dir*.79), bz1=cz+Math.max(dir*.41,dir*.79);
  const az0=cz+Math.min(dir*-.65,dir*.65), az1=cz+Math.max(dir*-.65,dir*.65);
  const sz0=cz+Math.min(dir*-.6,dir*.45), sz1=cz+Math.max(dir*-.6,dir*.45);
  const arm=length/2-.22, seatW=length>3.6?1.5:1.15, seatOff=length*.215;
  return [
    _rect("沙發靠背",1.42,depth,cx-length/2,cx+length/2,bz0,bz1),
    _rect("沙發扶手",1.12,depth,cx-arm-.22,cx-arm+.22,az0,az1),
    _rect("沙發扶手",1.12,depth,cx+arm-.22,cx+arm+.22,az0,az1),
    _rect("沙發座面",0.9,depth,cx-seatOff-seatW/2,cx-seatOff+seatW/2,sz0,sz1),
    _rect("沙發座面",0.9,depth,cx+seatOff-seatW/2,cx+seatOff+seatW/2,sz0,sz1),
  ];
}
/* plants / poufs / floor lamps: one list drives the pot-rim surface,
   the solid collider and the drawing, so they can never drift apart */
const HALL_PLANTS=[
  {x:-7.85,z:-7.85,scale:1.15,pot:"#c96f4a",rimH:.6,rimR:.26,solidH:1.35,solidR:.45},
  {x:-7.8,z:7.8,scale:1.25,pot:"#2e7d8a",rimH:.65,rimR:.28,solidH:1.4,solidR:.47},
  {x:-2.7,z:-8.0,scale:1.0,pot:"#c96f4a",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:-7.85,z:1.85,scale:.95,pot:"#5b7fc4",rimH:.5,rimR:.23,solidH:1.25,solidR:.4},
  {x:7.9,z:-6.55,scale:1.05,pot:"#c96f4a",rimH:.55,rimR:.25,solidH:1.35,solidR:.44},
  {x:7.85,z:-3.35,scale:1.0,pot:"#2e7d8a",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:7.8,z:4.9,scale:1.0,pot:"#5b7fc4",rimH:.52,rimR:.24,solidH:1.3,solidR:.42},
  {x:3.45,z:7.75,scale:.95,pot:"#c96f4a",rimH:.5,rimR:.23,solidH:1.25,solidR:.4},
  {x:7.85,z:7.75,scale:1.1,pot:"#5b7fc4",rimH:.57,rimR:.26,solidH:1.35,solidR:.45},
];
const HALL_POUFS=[
  {x:-4.9,z:4.9,color:"#e8a0a8"},
  {x:-1.35,z:6.9,color:"#8ecae6"},
  {x:5.05,z:4.85,color:"#7dbb6a"},
  {x:6.85,z:6.05,color:"#f2c14e"},
];
const HALL_LAMPS=[
  {x:5.12,z:-7.72,phase:0},
  {x:-6.85,z:-1.55,phase:2.1},
  {x:5.05,z:0.55,phase:4.2},
];
/* stools around the communal long table */
const HALL_STOOLS=[[-1.9,-1.5],[-0.8,-1.5],[0.3,-1.5],[-2.15,-3.9],[0.55,-3.9]];
const SURFACES=[
  _rect("書櫃頂部",3.15,-10.83,-8.48,-7.78,-4.3,-1.1),
  _rect("唱片櫃",0.82,-12.74,-5.55,-3.65,-8.51,-7.76),
  ...sofaSurfaces(2.8,-7.68,-1,3.95,-4.88),
  ...armchairSurfaces(-6.65,-0.2,1,-6.85),
  _rect("茶几",0.64,-3.15,1.63,3.98,-6.5,-5.4),
  _rect("電視櫃",0.6,-3.43,-8.48,-7.78,3.25,6.15),
  _disc("邊几",0.64,-13.55,-7.65,-5.9,0.36),
  _disc("邊桌",0.6,-6.45,0.25,-6.7,0.34),
  /* communal long table + stools (centre-back public zone) */
  _rect("長桌",0.95,-3.4,-2.5,0.9,-3.13,-2.08),
  ...HALL_STOOLS.map(([x,z])=>_disc("吧凳",0.58,x+z,x,z,0.32)),
  /* low game / book shelf along the far end of the right wall */
  _rect("矮書架",1.18,-1.58,5.45,7.65,-8.51,-7.76),
  /* second seating group: armchair pair + round table (front-right) */
  ...armchairSurfaces(3.45,2.35,1,5.8),
  ...armchairSurfaces(6.65,2.35,-1,9.0),
  _disc("圓茶几",0.62,7.4,5.05,2.35,0.58),
  /* front loveseat + its coffee table (bottom-centre public zone) */
  ...sofaSurfaces(1.15,7.55,1,3.2,8.7),
  _rect("茶几",0.64,7.1,0.15,2.15,5.48,6.43),
  ...HALL_POUFS.map(p=>_disc("坐墩",0.42,p.x+p.z,p.x,p.z,0.38)),
  ...HALL_PLANTS.map(p=>_disc("盆栽盆緣",p.rimH,p.x+p.z,p.x,p.z,p.rimR)),
];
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
const SOLIDS=SURFACES.filter(sf=>sf.name!=="盆栽盆緣").concat(
  HALL_PLANTS.map(p=>_disc("盆栽",p.solidH,0,p.x,p.z,p.solidR)),
  HALL_LAMPS.map(l=>_disc("落地燈",1.9,0,l.x,l.z,.26)),
  /* TV-wall speakers standing on the media console: solid, not a
     surface, so nobody can be placed inside one */
  [_rect("喇叭",1.12,0,-8.42,-7.84,3.32,3.72),
   _rect("喇叭",1.12,0,-8.42,-7.84,5.68,6.08)]);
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
function P(x,y,z){ return [ox+(x-z)*0.866*S, oy+(x+z)*0.5*S-(y||0)*S]; }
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
  ctx.strokeStyle="rgba(74,50,30,.16)";
  ctx.lineWidth=Math.max(1,S*.02); ctx.lineJoin="round"; ctx.stroke();
  seg(C[0],C[1],Cb[0],Cb[1],Math.max(1,S*.02),"rgba(74,50,30,.13)");
}
/* flat contact shadow on the floor under a rectangular footprint:
   grounds the piece so it never reads as floating or pasted on */
function groundShadow(x,z,w,d){
  const e=.09;
  poly([P(x-w/2-e,0,z-d/2-e),P(x+w/2+e,0,z-d/2-e),
        P(x+w/2+e+.05,0,z+d/2+e),P(x-w/2-e+.05,0,z+d/2+e)],
       "rgba(74,48,26,.15)");
}
/* draw in wall-plane coords: u along wall, v = height above y0.
   Left wall faces +x (u = z-z0), right wall faces +z (u = x-x0). */
function wallL(x,z0,y0,fn){
  const o=P(x,y0,z0);
  ctx.save(); ctx.transform(-0.866*S,0.5*S,0,-S,o[0],o[1]); fn(); ctx.restore();
}
function wallR(z,x0,y0,fn){
  const o=P(x0,y0,z);
  ctx.save(); ctx.transform(0.866*S,0.5*S,0,-S,o[0],o[1]); fn(); ctx.restore();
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
  /* light page around the room: soft cream into blue-grey sage */
  const g=ctx.createRadialGradient(viewW/2,viewH*.16,60,viewW/2,viewH*.55,Math.max(viewW,viewH)*.85);
  g.addColorStop(0,"#f7f4ea"); g.addColorStop(.55,"#e9f0ec"); g.addColorStop(1,"#dbe6de");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  /* the room's light walls continue past the platform to the edges */
  const horizon=viewH*.76;
  const wg=ctx.createLinearGradient(0,0,0,horizon);
  wg.addColorStop(0,"rgba(255,255,255,.4)"); wg.addColorStop(1,"rgba(188,212,198,.14)");
  ctx.fillStyle=wg; ctx.fillRect(0,0,viewW,horizon);
  ctx.fillStyle="rgba(90,120,110,.06)";
  for(let x=46;x<viewW;x+=92) ctx.fillRect(x,0,2,horizon);
  ctx.fillStyle="rgba(214,196,166,.42)"; ctx.fillRect(0,horizon,viewW,viewH-horizon);
  seg(0,horizon,viewW,horizon,3,"rgba(120,95,60,.16)");
  [viewW*.07,viewW*.93].forEach(gx=>{
    const sg=ctx.createRadialGradient(gx,viewH*.3,4,gx,viewH*.3,Math.min(viewW,viewH)*.34);
    sg.addColorStop(0,"rgba(255,205,130,.2)"); sg.addColorStop(1,"rgba(255,205,130,0)");
    ctx.fillStyle=sg; ctx.fillRect(0,0,viewW,viewH);
  });
  _seed=1234;
  const starN=isSmallScreen()?36:70;
  for(let i=0;i<starN;i++){ const x=srand()*viewW,y=srand()*viewH,r=srand()*1.7+.5,base=.04+srand()*.09;
    ctx.globalAlpha=base*(0.65+0.35*Math.sin(ambientT*1.3+i*2.39));
    circ(x,y,r,"#9db8a9"); }
  ctx.globalAlpha=1;
}
function drawWalls(){
  const {x:X,z:Z,wall:H}=ROOM;
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,H,Z),P(-X,H,-Z)],"#c3d9cc");           // left wall
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,H,-Z),P(-X,H,-Z)],"#aecbbc");           // right wall
  // soft warm light wash from the rattan pendants
  const [lx,ly]=P(0,3.3,-2.2);
  const g=ctx.createRadialGradient(lx,ly,10,lx,ly,S*7);
  g.addColorStop(0,"rgba(255,205,130,.22)"); g.addColorStop(1,"rgba(255,205,130,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  // baseboards + top trim
  poly([P(-X,0,-Z),P(-X,0,Z),P(-X,.22,Z),P(-X,.22,-Z)],"#8fb3a6");
  poly([P(-X,0,-Z),P(X,0,-Z),P(X,.22,-Z),P(-X,.22,-Z)],"#7ea696");
  seg(...P(-X,H,Z),...P(-X,H,-Z),3,"rgba(255,255,255,.55)");
  seg(...P(-X,H,-Z),...P(X,H,-Z),3,"rgba(255,255,255,.45)");
  drawWallDecor();
  drawCeilingDecor();
}
function drawWallDecor(){
  // ---- clock on left wall (front, above TV): hands show the real time ----
  wallL(-8.54,2.85,3.05,()=>{
    wcirc(0,0,.4,"#8a5a33"); wcirc(0,0,.35,"#fdf6e9");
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
  // ---- TV wall: wood-slat panels flanking the screen ----
  [3.02,6.08].forEach(z0=>{
    wallL(-8.54,z0,.72,()=>{
      wrect(0,0,.26,2.05,"#a9743f",.02);
      for(let i=0;i<3;i++) wrect(.035+i*.085,.06,.04,1.93,"#8a5a33",.015);
      wrect(.02,1.98,.22,.035,"rgba(255,214,140,.85)",.015);
    });
  });
  // ---- TV on left wall: slow sunset drift, birds crossing, soft glow ----
  wallL(-8.5,3.35,1.02,()=>{
    wrect(0,0,2.65,1.52,"#22302e",.05);
    const drift=.5+.5*Math.sin(ambientT*.07);
    const g=ctx.createLinearGradient(0,0,0,1.52);
    g.addColorStop(0,drift>.5?"#5b4a8a":"#4a4a8a");
    g.addColorStop(.45,"#e2607a"); g.addColorStop(1,"#f7b267");
    ctx.save(); ctx.beginPath(); ctx.roundRect(.08,.08,2.49,1.36,.04); ctx.clip();
    ctx.fillStyle=g; ctx.fillRect(.08,.08,2.49,1.36);
    const sunY=.57+Math.sin(ambientT*.11)*.07, sunX=.9+Math.sin(ambientT*.05)*.05;
    const sg=ctx.createRadialGradient(sunX,sunY,.02,sunX,sunY,.55);
    sg.addColorStop(0,"rgba(253,240,213,.85)"); sg.addColorStop(1,"rgba(253,240,213,0)");
    ctx.fillStyle=sg; ctx.fillRect(0,0,2.65,1.52);
    wcirc(sunX,sunY,.31,"#fdf0d5");
    ctx.fillStyle="#3d3468"; ctx.beginPath(); ctx.moveTo(.08,.08);
    ctx.quadraticCurveTo(.75,.66,1.5,.22); ctx.quadraticCurveTo(2.08,.55,2.57,.14);
    ctx.lineTo(2.57,.08); ctx.closePath(); ctx.fill();
    ctx.strokeStyle="rgba(40,30,70,.8)"; ctx.lineWidth=.026; ctx.lineCap="round";
    for(let i=0;i<3;i++){
      const bx=((ambientT*.045+i*.62)%3.0)-.15, by=1.05-i*.15+Math.sin(ambientT*1.4+i*2)*.02;
      const flap=Math.sin(ambientT*5+i*1.7)*.03;
      ctx.beginPath(); ctx.arc(bx-.075,by+flap,.075,Math.PI*1.15,Math.PI*1.85); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx+.075,by+flap,.075,Math.PI*1.15,Math.PI*1.85); ctx.stroke();
    }
    ctx.globalAlpha=.05+.03*Math.sin(ambientT*.9);
    ctx.fillStyle="#fff"; ctx.fillRect(.08,.08,2.49,1.36);
    ctx.globalAlpha=1;
    ctx.restore();
  });
  // ---- picture + wall shelf on right wall ----
  wallR(-8.53,-7.45,2.05,()=>{
    wrect(0,0,1.2,1.42,"#8a5a33",.03); wrect(.09,.09,1.02,1.24,"#f2e3c2");
    const g=ctx.createLinearGradient(0,.09,0,1.33);
    g.addColorStop(0,"#a8d8c8"); g.addColorStop(1,"#f7d9a0");
    ctx.fillStyle=g; ctx.fillRect(.09,.09,1.02,1.24);
    wcirc(.78,1.0,.18,"#f2a65a");
    ctx.fillStyle="#2e7d6b"; ctx.beginPath(); ctx.moveTo(.09,.09);
    ctx.lineTo(.5,.72); ctx.lineTo(.82,.36); ctx.lineTo(1.11,.65); ctx.lineTo(1.11,.09);
    ctx.closePath(); ctx.fill();
  });
  wallR(-8.5,-5.55,1.9,()=>{
    const cols=["#e2607a","#5da9c4","#f2c14e","#7dbb6a","#8a7fd6","#ef8f3c"];
    _seed=42; let u=.04;
    for(let i=0;i<11;i++){ const w=.09+srand()*.05,h=.44+srand()*.17;
      wrect(u,.07,w,h,cols[i%6],.015); u+=w+.02; }
    wrect(-.06,0,1.82,.07,"#8a5a33",.02);
    const sway=Math.sin(ambientT*1.5)*.02;
    wcirc(1.58+sway,.22,.1,"#3e9b6a"); wcirc(1.49+sway,.33,.075,"#57b47e");
    wcirc(1.67+sway,.35,.065,"#57b47e");
    wrect(1.5,.07,.16,.14,"#e8e0d0",.02);
  });
  // ---- night window on right wall: twinkling stars, drifting clouds/moon ----
  wallR(-8.52,0.72,1.28,()=>{
    const W=4.15,H=2.52;
    wrect(-.1,-.08,W+.2,H+.16,"#e8dcc4",.04);
    const g=ctx.createLinearGradient(0,0,0,H);
    g.addColorStop(0,"#0d1f3c"); g.addColorStop(.6,"#1d3a5f"); g.addColorStop(1,"#2c4a6e");
    ctx.save(); ctx.beginPath(); ctx.rect(0,0,W,H); ctx.clip();
    ctx.fillStyle=g; ctx.fillRect(0,0,W,H);
    _seed=99;
    for(let i=0;i<68;i++){
      const sx=srand()*W, sy=srand()*H, sr=.014+srand()*.02, base=.35+srand()*.65;
      ctx.globalAlpha=base*(0.45+0.55*Math.abs(Math.sin(ambientT*(.7+(i%5)*.23)+i*1.91)));
      wcirc(sx,sy,sr,"#fff6d8");
    }
    ctx.globalAlpha=1;
    // slow clouds
    ctx.fillStyle="rgba(190,214,238,.20)";
    for(let i=0;i<3;i++){
      const cx=((ambientT*(.014+i*.006)+i*1.45)%(W+1.6))-.8, cy=H*(.62+i*.13);
      [[0,0,.42,.13],[.3,.05,.34,.11],[-.3,.04,.3,.1]].forEach(([dx,dy,rx,ry])=>{
        ctx.beginPath(); ctx.ellipse(cx+dx,cy+dy,rx,ry,0,0,Math.PI*2); ctx.fill(); });
    }
    // moon with gentle drift + halo
    const mx=W-.68+Math.sin(ambientT*.05)*.07, my=H-.46+Math.cos(ambientT*.04)*.045;
    const mg=ctx.createRadialGradient(mx,my,.05,mx,my,.62);
    mg.addColorStop(0,"rgba(253,240,213,.4)"); mg.addColorStop(1,"rgba(253,240,213,0)");
    ctx.fillStyle=mg; ctx.fillRect(mx-.62,my-.62,1.24,1.24);
    wcirc(mx,my,.24,"#fdf0d5"); wcirc(mx-.11,my+.07,.2,"#16304f");
    ctx.fillStyle="#12283f"; ctx.beginPath(); ctx.moveTo(0,0);
    ctx.quadraticCurveTo(1.0,.55,2.05,.2); ctx.quadraticCurveTo(3.15,.5,W,.15);
    ctx.lineTo(W,0); ctx.closePath(); ctx.fill();
    ctx.restore();
    wrect(W/2-.04,0,.08,H,"#e8dcc4"); wrect(0,H/2-.035,W,.07,"#e8dcc4");
    // curtains swaying gently at the hem
    [[-.18,0],[W-.2,2.4]].forEach(([u,ph])=>{
      const sway=Math.sin(ambientT*1.05+ph)*.045;
      ctx.beginPath();
      ctx.moveTo(u,H+.02); ctx.lineTo(u+.38,H+.02);
      ctx.quadraticCurveTo(u+.36+sway,H*.5,u+.34+sway*1.6,-.04);
      ctx.lineTo(u+.04+sway*1.6,-.04);
      ctx.quadraticCurveTo(u+.02+sway,H*.5,u,H+.02);
      ctx.closePath(); ctx.fillStyle="#c96f4a"; ctx.fill();
      ctx.strokeStyle="rgba(0,0,0,.16)"; ctx.lineWidth=.07; ctx.lineCap="round";
      ctx.beginPath(); ctx.moveTo(u+.13,H); ctx.quadraticCurveTo(u+.13+sway,H*.5,u+.15+sway*1.6,0); ctx.stroke();
      ctx.strokeStyle="rgba(255,255,255,.14)"; ctx.lineWidth=.06;
      ctx.beginPath(); ctx.moveTo(u+.26,H); ctx.quadraticCurveTo(u+.26+sway,H*.5,u+.27+sway*1.6,0); ctx.stroke();
    });
    wrect(-.26,H+.06,W+.52,.07,"#8a5a33",.03);
    wcirc(-.26,H+.1,.07,"#a9743f"); wcirc(W+.26,H+.1,.07,"#a9743f");
    // sill plant, leaves breathing
    const sway=Math.sin(ambientT*1.6+1)*.018;
    wrect(W-.85,-.17,.26,.17,"#4fb3a9",.03);
    wcirc(W-.72+sway,.07,.12,"#3e9b6a"); wcirc(W-.83+sway,.15,.085,"#57b47e");
    wcirc(W-.61+sway,.16,.085,"#57b47e");
  });
  // ---- notice board on the left wall (public hall, not a bedroom) ----
  wallL(-8.52,0.65,1.72,()=>{
    wrect(-.06,-.06,2.12,1.47,"#8a5a33",.04);
    wrect(0,0,2.0,1.35,"#d9b380",.03);
    wrect(.12,1.08,1.76,.18,"#2e7d6b",.03);
    wrect(.24,1.14,.5,.06,"rgba(255,255,255,.85)",.02);
    wrect(.86,1.14,.34,.06,"rgba(255,255,255,.55)",.02);
    const notes=[[.14,.58,.42,.4,"#fdf6e9"],[.66,.62,.38,.36,"#f7c4cc"],
      [1.14,.56,.44,.42,"#cfe8f5"],[1.66,.64,.26,.34,"#fde9a8"],
      [.2,.12,.36,.36,"#d8efd2"],[.68,.1,.44,.4,"#fdf6e9"],
      [1.24,.14,.34,.34,"#f7d9b8"],[1.68,.12,.24,.38,"#e3dcf7"]];
    notes.forEach(([u,v,w,h,col],i)=>{
      const sway=Math.sin(ambientT*1.3+i*1.7)*.006;
      ctx.save(); ctx.translate(u+w/2,v+h); ctx.rotate(sway+(i%3-1)*.025);
      wrect(-w/2,-h,w,h,col,.015);
      wrect(-w/2+.05,-h+.07,w-.1,.035,"rgba(90,70,50,.45)",.01);
      wrect(-w/2+.05,-h+.16,w-.16,.03,"rgba(90,70,50,.3)",.01);
      wrect(-w/2+.05,-h+.24,w-.22,.03,"rgba(90,70,50,.3)",.01);
      ctx.restore();
      wcirc(u+w/2,v+h+.015,.028,i%2?"#e2607a":"#f2c14e");
    });
  });
  // ---- wall shelf above the low game shelf (right wall far end) ----
  wallR(-8.5,5.75,2.02,()=>{
    const cols=["#5da9c4","#f2c14e","#e2607a","#7dbb6a","#8a7fd6"];
    _seed=123; let u=.05;
    for(let i=0;i<7;i++){ const w=.09+srand()*.05,h=.4+srand()*.16;
      wrect(u,.07,w,h,cols[i%5],.015); u+=w+.02; }
    const sway=Math.sin(ambientT*1.5+2)*.02;
    wcirc(1.42+sway,.24,.11,"#3e9b6a"); wcirc(1.32+sway,.35,.08,"#57b47e");
    wcirc(1.53+sway,.36,.07,"#57b47e");
    wrect(1.34,.07,.17,.15,"#e8a0a8",.02);
    wrect(-.05,0,1.78,.07,"#8a5a33",.02);
  });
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
    circ(0,0,Math.max(2,S*.05),"#8a5a33");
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
    rrect(-.085*u,top-.02*u,.17*u,.16*u,.05*u,"#a9743f");   /* brass socket */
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
    ctx.strokeStyle="rgba(122,74,32,.5)";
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
    rrect(-.07*u,cy-r*1.06,.14*u,.13*u,.04*u,"#a9743f");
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
  vine(0.1,-8.0,.52,5.2);
  pendant(3.1,-8.0,1.05,.9,.98);
  terrarium(6.4,-8.0,.82,1.8,.88);
  /* Two pendants over the communal long table. */
  pendant(-1.7,-2.6,1.18,2.2,.85);
  pendant(0.1,-2.6,1.18,4.6,.85);
}
function drawPlatformAndFloor(){
  const {x:X,z:Z,thick:T}=ROOM;
  // thick platform sides
  poly([P(-X,0,Z),P(X,0,Z),P(X,-T,Z),P(-X,-T,Z)],"#9a6535");       // front-left face (z+)
  poly([P(X,0,-Z),P(X,0,Z),P(X,-T,Z),P(X,-T,-Z)],"#7d4f27");       // front-right face (x+)
  seg(...P(-X,-T,Z),...P(X,-T,Z),2,"rgba(0,0,0,.18)");
  seg(...P(X,-T,Z),...P(X,-T,-Z),2,"rgba(0,0,0,.22)");
  // floor top with planks
  const corners=[P(-X,0,-Z),P(X,0,-Z),P(X,0,Z),P(-X,0,Z)];
  poly(corners,"#cf9a5f");
  ctx.save(); ctx.beginPath();
  corners.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));
  ctx.closePath(); ctx.clip();
  /* 24 plank rows over the bigger floor keeps each plank the same
     width it had in the 13.2 hall (18 rows) */
  for(let i=0;i<24;i++){ const z=-Z+i*(2*Z/24);
    if(i%2) poly([P(-X,0,z),P(X,0,z),P(X,0,z+2*Z/24),P(-X,0,z+2*Z/24)],"rgba(255,220,170,.10)");
    seg(...P(-X,0,z),...P(X,0,z),Math.max(1,S*.028),"rgba(122,74,32,.5)");
  }
  _seed=555;
  for(let i=0;i<24;i++){ const z=-Z+i*(2*Z/24);
    for(let j=0;j<6;j++){ const x=-X+((i*3.7+j*2.9)%(2*X));
      seg(...P(x,0,z),...P(x,0,z+2*Z/24),Math.max(1,S*.024),"rgba(122,74,32,.45)"); }
    for(let j=0;j<7;j++){ const x=-X+srand()*2*X, zz=z+srand()*(2*Z/24);
      const a=P(x,0,zz),b=P(x+.5+srand()*.8,0,zz);
      seg(a[0],a[1],b[0],b[1],Math.max(.8,S*.016),"rgba(150,95,45,.35)"); }
  }
  // warm pool of light centre room
  const [cx,cy]=P(.3,0,.4);
  const breathe=.17+.035*Math.sin(ambientT*.6);
  const g=ctx.createRadialGradient(cx,cy,10,cx,cy,S*9.8);
  g.addColorStop(0,"rgba(255,214,150,"+breathe+")"); g.addColorStop(1,"rgba(255,214,150,0)");
  ctx.fillStyle=g; ctx.fillRect(0,0,viewW,viewH);
  ctx.restore();
  /* rugs mark out the public zones: main sofa (right wall), communal
     long table (centre-back), reading corner, round gathering rug
     (left-centre), armchair pair (front-right), front loveseat and
     the front-left runner */
  const rugRect=(x0,x1,z0,z1,outer,inner)=>{
    poly([P(x0,0,z0),P(x1,0,z0),P(x1,0,z1),P(x0,0,z1)],outer);
    poly([P(x0+.25,0,z0+.25),P(x1-.25,0,z0+.25),
          P(x1-.25,0,z1-.25),P(x0+.25,0,z1-.25)],inner);
  };
  const rugRound=(x,z,r,cols)=>{
    const [px,py]=P(x,0,z);
    cols.forEach((col,i)=>{
      const rr=r*(1-i*.2);
      ell(px,py,rr*1.225*S,rr*.707*S,0,col);
    });
  };
  rugRect(-0.05,5.65,-8.4,-4.7,"#c97b5a","#d98d68");
  rugRect(-3.0,1.4,-4.15,-1.05,"#7fae9d","#9cc4b2");
  rugRound(-6.55,-0.2,1.6,["#b8d4c8","#d3e7dc","#b8d4c8"]);
  rugRound(-2.3,3.0,2.5,["#1d6a63","#22776d","#1d6a63"]);
  rugRound(5.05,2.65,2.35,["#c97b8a","#dda3ad","#c97b8a"]);
  rugRect(-0.85,3.15,5.35,8.35,"#8aa8b8","#a8c2d0");
  poly([P(-8.0,0,7.3),P(-2.5,0,7.3),P(-2.5,0,8.25),P(-8.0,0,8.25)],"rgba(201,123,90,.55)");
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
/* ---------- furniture (flat iso boxes + screen-space details) ---------- */
function plant(x,z,sc,pot){
  const [bx,by]=P(x,0,z), u=S*sc;
  ell(bx,by,.34*u,.13*u,0,"rgba(0,0,0,.22)");
  poly([[bx-.3*u,by-.42*u],[bx+.3*u,by-.42*u],[bx+.23*u,by],[bx-.23*u,by]],pot);
  rrect(bx-.33*u,by-.52*u,.66*u,.14*u,.05*u,shade(pot,.88));
  const leaves=[[-.4,-1.02,-.65],[.4,-1.05,.65],[0,-1.28,0],[-.52,-.78,-1.05],[.52,-.8,1.05],[-.2,-1.2,-.32],[.2,-1.22,.32]];
  const ph=x*1.7+z*2.3;
  leaves.forEach(([dx,dy,rot],i)=>{
    const sway=Math.sin(ambientT*1.25+ph+i*.85)*.035;
    seg(bx,by-.48*u,bx+(dx+sway)*u*.75,by+dy*u*.8,Math.max(1.4,.045*u),"#2e7d55");
    ell(bx+(dx+sway)*u,by+dy*u,.155*u,.34*u,rot+sway*.9,i%2?"#57b47e":"#3e9b6a");
    ell(bx+(dx+sway)*u*.92,by+dy*u-.04*u,.07*u,.22*u,rot+sway*.9,"rgba(255,255,255,.16)");
  });
}
function pouf(x,z,col){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.5*S,.19*S,0,"rgba(0,0,0,.2)");
  rrect(bx-.48*S,by-.42*S,.96*S,.42*S,.18*S,shade(col,.9));
  ell(bx,by-.42*S,.48*S,.18*S,0,col);
  circ(bx,by-.44*S,.05*S,shade(col,.75));
}
/* Shared hall furniture painters. Geometry matches the SURFACES /
   SOLIDS entries above exactly; sizes are the original hall sizes —
   only positions (and the extra public pieces) are new. */
/* One-piece armchair: base, back and arms are one solid shell in a
   single colour family (no gaps, no separate blocks), the back
   cushion is attached flat to the back and the seat cushion is
   embedded between the arms — no loose pillow. Local coords: u
   runs back(-) -> front(+) along the facing dir, v runs across.
   Footprint and heights match the collision surfaces: back top =
   backH, arm tops = armH, seat top = seatH. */
function drawOnePieceArmchair(cx,cz,dir,pal,o){
  const uB=o.uBack,uF=o.uFront,hD=o.halfD;
  const backH=o.backH,armH=o.armH,seatH=o.seatH;
  const depth=uF-uB, midU=(uB+uF)/2;
  const X=u=>cx+dir*u;
  groundShadow(cx,cz,depth,2*hD);
  /* one solid shell from shared bounds: plinth to just under the
     seat, full-width back, arms running the full depth and flush
     with the front — every face derived from uB/uF/hD so nothing
     protrudes past the footprint */
  box(X(midU),cz,depth,2*hD,seatH-.18,pal[0],pal[1],pal[2]);
  box(X(uB+.17),cz,.34,2*hD,backH,pal[0],pal[1],pal[2]);
  box(X(midU),cz-(hD-.15),depth,.3,armH,pal[0],pal[2],pal[1]);
  box(X(midU),cz+(hD-.15),depth,.3,armH,pal[0],pal[1],pal[2]);
  /* seat cushion embedded between the arms: rear edge tucked
     under the back cushion, front recessed behind the arm fronts */
  const s0=uB+.44,s1=uF-.08;
  box(X((s0+s1)/2),cz,s1-s0,2*hD-.64,.18,pal[3],shade(pal[3],.93),
      shade(pal[3],.88),seatH-.18);
  /* back cushion: thin panel flat against the back's inner face
     (uB+.34), drawn after the seat so its front face cleanly
     occludes the seat's rear edge; top below the back */
  box(X(uB+.42),cz,.16,2*hD-.62,backH-.16-(seatH-.12),
      shade(pal[4],.97),shade(pal[4],.9),pal[4],seatH-.12);
}
function drawArmchair(cx,cz,dir,pal){
  drawOnePieceArmchair(cx,cz,dir,pal,
    {uBack:-.63,uFront:.54,halfD:.72,backH:1.3,armH:1.05,seatH:.86});
}
/* One-piece moulded desk chair: seat and back are a single shell
   (back cushion attached flat to the back) on a
   central pedestal — no separate blocks and no stick legs. Faces
   -z (toward the desk); footprint and heights match its collision
   surfaces (back top 1.05, seat top .58). */
function drawOnePieceDeskChair(cx,cz,pal){
  /* pedestal: floor disc + iso column rising into the seat underside,
     all centred on the same (cx,cz) axis as the shell */
  const [bx,by]=P(cx,0,cz+.04);
  ell(bx,by+.02*S,.5*S,.18*S,0,"rgba(74,48,26,.16)");
  ell(bx,by,.44*S,.15*S,0,shade(pal[1],.85));
  ell(bx,by-.05*S,.38*S,.13*S,0,pal[1]);
  box(cx,cz+.04,.2,.2,.44,pal[2],pal[1],shade(pal[1],.92),.02);
  /* one shell: seat slab (top .58) flowing into the back panel
     (top 1.05) — the panel's lower half overlaps the seat's rear
     edge, so seat and back are visibly one moulded piece */
  box(cx,cz-.06,.92,.92,.18,pal[3],shade(pal[3],.88),shade(pal[3],.8),.4);
  box(cx,cz+.42,.92,.26,.65,pal[2],pal[1],pal[2],.4);
  /* back cushion flat against the panel, inset on every side */
  box(cx,cz+.27,.68,.12,.4,pal[4],pal[3],shade(pal[3],.92),.58);
}
/* One-piece sofa, same construction as the armchair: plinth, back
   and arms are one shell from shared bounds (back top 1.42, arm
   tops 1.12, seat top .9 — matching sofaSurfaces), seat and back
   cushions embedded between the arms, throw pillows as iso
   cushions wedged into the back/arm corners, resting on the seat. */
function drawSofa(cx,cz,dir,length,pal,pillows,withBook){
  const arm=length/2-.22, seatW=length>3.6?1.5:1.15, seatOff=length*.215;
  groundShadow(cx,cz,length,1.3);
  box(cx,cz,length,1.3,.68,pal[3],pal[2],pal[1]);            /* plinth */
  box(cx,cz+dir*.46,length,.38,1.42,pal[0],pal[1],pal[2]);  /* back */
  box(cx-arm,cz,.44,1.3,1.12,pal[0],pal[1],pal[2]);         /* arms */
  box(cx+arm,cz,.44,1.3,1.12,pal[0],pal[2],pal[1]);
  /* seat cushions: rear edge tucked under the back cushions,
     front recessed just behind the arm fronts */
  [-seatOff,seatOff].forEach(off=>
    box(cx+off,cz-dir*.14,seatW,1.0,.24,pal[4],pal[0],pal[2],.66));
  /* back cushions flat against the back's inner face, drawn after
     the seats so they occlude the seat rear edges cleanly */
  [-seatOff,seatOff].forEach(off=>
    box(cx+off,cz+dir*.2,seatW-.04,.16,.46,pal[4],pal[0],pal[2],.82));
  /* throw pillows wedged in the corners, bottoms on the seat (.9) */
  const pillow=(x,col)=>{
    box(x,cz+dir*.06,.58,.34,.42,shade(col,1.05),shade(col,.92),col,.88);
    box(x,cz+dir*.06,.48,.26,.07,shade(col,1.14),shade(col,1.02),
        shade(col,1.08),1.28);
  };
  pillow(cx-(length/2-.72),pillows[0]);
  pillow(cx+(length/2-.72),pillows[1]);
  if(!withBook) return;
  /* closed book lying flat on the right seat cushion */
  box(cx+.62,cz-dir*.22,.52,.38,.05,"#e2607a","#c44a63","#d45570",.9);
  box(cx+.62,cz-dir*.22,.46,.32,.035,"#fdf6e9","#e8dcc8","#f0e2cc",.945);
}
function drawCoffeeTable(cx,cz,w,d,phase){
  groundShadow(cx,cz,w,d);
  [[cx-w/2+.17,cz-d/2+.15],[cx+w/2-.17,cz-d/2+.15],
   [cx-w/2+.17,cz+d/2-.15],[cx+w/2-.17,cz+d/2-.15]].forEach(([x,z])=>
    box(x,z,.11,.11,.52,"#8a5a33","#7c4f2a","#8a5a33"));
  box(cx,cz,w,d,.12,"#b9834c","#96653a","#a9743f",.52);
  const [bx,by]=P(cx-.5,.64,cz+.05);
  rrect(bx-.28*S,by-.1*S,.56*S,.1*S,.03*S,"#5da9c4");
  rrect(bx-.24*S,by-.19*S,.48*S,.09*S,.03*S,"#e2607a");
  const [mx,my]=P(cx+.5,.64,cz-.23);
  rrect(mx-.12*S,my-.21*S,.24*S,.21*S,.05*S,"#fdf6e9");
  ctx.beginPath(); ctx.arc(mx+.16*S,my-.11*S,.085*S,-1.2,1.2);
  ctx.strokeStyle="#fdf6e9"; ctx.lineWidth=.04*S; ctx.stroke();
  drawSteam(mx,my-.23*S,.75,phase);
  const [vx,vy]=P(cx+.1,.64,cz+.35);
  rrect(vx-.075*S,vy-.26*S,.15*S,.26*S,.04*S,"#4fb3a9");
  const sway=Math.sin(ambientT*1.7+phase*3)*.02*S;
  circ(vx+sway,vy-.37*S,.095*S,"#f2a0a8"); circ(vx-.11*S+sway,vy-.29*S,.075*S,"#f7c4cc");
  circ(vx+.11*S+sway,vy-.29*S,.075*S,"#f7c4cc"); circ(vx+sway,vy-.37*S,.038*S,"#f2c14e");
}
function drawFloorLamp(x,z,phase){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.32*S,.12*S,0,"rgba(74,48,26,.2)");
  ell(bx,by-.03*S,.28*S,.11*S,0,"#5a4632");
  seg(bx,by-.04*S,bx,by-1.98*S,.055*S,"#7c5a38");
  const breathe=.5+.5*Math.sin(ambientT*.85+phase);
  const gr=S*(1.55+.35*breathe);
  const g=ctx.createRadialGradient(bx,by-1.98*S,4,bx,by-1.98*S,gr);
  g.addColorStop(0,"rgba(255,214,140,"+(.34+.24*breathe)+")");
  g.addColorStop(1,"rgba(255,214,140,0)");
  ctx.fillStyle=g; ctx.fillRect(bx-gr,by-1.98*S-gr,gr*2,gr*2);
  /* drum shade, wider at the bottom rim than the top */
  poly([[bx-.45*S,by-1.72*S],[bx+.45*S,by-1.72*S],[bx+.33*S,by-2.28*S],[bx-.33*S,by-2.28*S]],"#f2d492");
  poly([[bx-.45*S,by-1.72*S],[bx,by-1.72*S],[bx,by-2.28*S],[bx-.33*S,by-2.28*S]],"#e8c47e");
  ell(bx,by-2.28*S,.33*S,.09*S,0,"#fdf0d5");
  ell(bx,by-1.72*S,.45*S,.1*S,0,"rgba(253,240,213,.55)");
}
function drawStool(x,z,col){
  const [bx,by]=P(x,0,z);
  ell(bx,by,.36*S,.13*S,0,"rgba(0,0,0,.2)");
  seg(bx-.16*S,by,bx-.1*S,by-.5*S,.05*S,"#7c4f2a");
  seg(bx+.16*S,by,bx+.1*S,by-.5*S,.05*S,"#7c4f2a");
  seg(bx-.14*S,by-.18*S,bx+.14*S,by-.18*S,.04*S,"#96653a");
  rrect(bx-.34*S,by-.58*S,.68*S,.14*S,.06*S,shade(col,.88));
  ell(bx,by-.58*S,.34*S,.13*S,0,col);
}
const FURNITURE=[
 ...HALL_PLANTS.map(p=>({d:p.x+p.z,f:()=>plant(p.x,p.z,p.scale,p.pot)})),
 ...HALL_POUFS.map(p=>({d:p.x+p.z,f:()=>pouf(p.x,p.z,p.color)})),
 ...HALL_LAMPS.map(l=>({d:l.x+l.z,f:()=>drawFloorLamp(l.x,l.z,l.phase)})),
 {d:-13.55,f:()=>{ /* side stool + steaming teapot */
    const [bx,by]=P(-7.65,0,-5.9);
    ell(bx,by,.42*S,.16*S,0,"rgba(74,48,26,.18)");
    ell(bx,by-.02*S,.3*S,.11*S,0,"#7c4f2a");
    seg(bx,by-.04*S,bx,by-.62*S,.09*S,"#7c4f2a");
    ell(bx,by-.64*S,.46*S,.18*S,0,"#a9743f");
    circ(bx-.05*S,by-.88*S,.22*S,"#4fb3a9");
    seg(bx+.14*S,by-.94*S,bx+.34*S,by-1.04*S,.07*S,"#4fb3a9");
    circ(bx-.05*S,by-1.1*S,.06*S,"#f2c14e");
    drawSteam(bx+.3*S,by-1.06*S,.8,.13);
    rrect(bx+.16*S,by-.8*S,.3*S,.09*S,.02*S,"#e2607a");
 }},
 {d:-10.83,f:()=>{ /* bookshelf against left wall */
    groundShadow(-8.13,-2.7,.7,3.2);
    box(-8.13,-2.7,.7,3.2,3.15,"#96653a","#7c4f2a","#8a5a33");
    wallL(-7.76,-4.22,.12,()=>{
      wrect(0,0,3.04,2.9,"#6e4525",.03);
      const cols=["#e2607a","#5da9c4","#f2c14e","#7dbb6a","#8a7fd6","#ef8f3c","#4fb3a9","#e8e0d0"];
      _seed=2024;
      [.14,1.05,1.96].forEach((base,row)=>{
        let u=.1;
        while(u<2.78){ const w=.09+srand()*.07,h=.5+srand()*.2;
          if(srand()<.1){ u+=.17; continue; }
          wrect(u,base,w,h,cols[Math.floor(srand()*8)],.015);
          wrect(u,base+h-.09,w,.035,"rgba(255,255,255,.35)");
          u+=w+.022; }
        wrect(.05,base-.07,2.94,.07,"#96653a",.02);
      });
      wrect(.05,2.78,2.94,.07,"#96653a",.02);
    });
    const [px,py]=P(-8.13,3.15,-3.55);
    const sway=Math.sin(ambientT*1.4)*.02*S;
    rrect(px-.15*S,py-.25*S,.3*S,.25*S,.04*S,"#e8e0d0");
    circ(px+sway,py-.38*S,.18*S,"#57b47e"); circ(px-.16*S+sway,py-.3*S,.13*S,"#3e9b6a");
    circ(px+.16*S+sway,py-.3*S,.13*S,"#3e9b6a");
 }},
 {d:-12.74,f:()=>{ /* record cabinet against right wall, vinyl spinning */
    groundShadow(-4.6,-8.13,1.9,.75);
    box(-4.6,-8.13,1.9,.75,.82,"#a9743f","#8a5a33","#96653a");
    wallR(-7.74,-5.43,.12,()=>{
      wrect(0,0,.8,.54,"#7c4f2a",.02); wrect(.9,0,.8,.54,"#7c4f2a",.02);
      wcirc(.4,.27,.035,"#f2c14e"); wcirc(1.3,.27,.035,"#f2c14e");
    });
    const [bx,by]=P(-4.83,.82,-8.13);
    ell(bx,by,.52*S,.21*S,0,"#3d4750");
    ell(bx,by-.02*S,.47*S,.19*S,0,"#232a30");
    ell(bx,by-.02*S,.16*S,.065*S,0,"#e2607a");
    const a=ambientT*2.4;
    circ(bx+Math.cos(a)*.34*S,by-.02*S+Math.sin(a)*.135*S,.045*S,"rgba(255,255,255,.75)");
    circ(bx,by-.02*S,.035*S,"#fdf6e9");
    const [ax,ay]=P(-4.13,.82,-8.36);
    circ(ax,ay-.06*S,.07*S,"#5a4632");
    seg(ax,ay-.06*S,bx+.3*S,by-.1*S+Math.sin(ambientT*2.4)*.012*S,.035*S,"#8a6a4f");
    const [vx,vy]=P(-3.97,.82,-7.93);
    rrect(vx-.09*S,vy-.26*S,.18*S,.26*S,.04*S,"#e8a0a8");
    circ(vx,vy-.36*S,.09*S,"#f2a0a8"); circ(vx-.1*S,vy-.29*S,.07*S,"#f7c4cc");
    circ(vx+.1*S,vy-.29*S,.07*S,"#f7c4cc");
 }},
 {d:-3.43,f:()=>{ /* TV-wall media console + speakers */
    groundShadow(-8.13,4.7,.7,2.9);
    box(-8.13,4.7,.7,2.9,.6,"#a9743f","#8a5a33","#96653a");
    wallL(-7.76,3.42,.1,()=>{
      wrect(0,0,1.05,.38,"#7c4f2a",.02); wrect(1.22,0,1.05,.38,"#7c4f2a",.02);
      wcirc(.52,.19,.035,"#f2c14e"); wcirc(1.74,.19,.035,"#f2c14e");
    });
    [3.52,5.88].forEach(z=>{
      box(-8.13,z,.58,.4,.52,"#3d4750","#2c343b","#343e46",.6);
      const [sx,sy]=P(-7.82,.88,z);
      circ(sx,sy,.11*S,"#232a30"); circ(sx,sy,.05*S,"#5da9c4");
      circ(sx,sy-.24*S,.07*S,"#232a30");
    });
    /* soundbar under the screen */
    box(-8.2,4.7,.34,1.5,.16,"#3d4750","#2c343b","#343e46",.6);
 }},
 {d:-6.85,f:()=>drawArmchair(-6.65,-0.2,1,
    ["#4f8a94","#3a6b73","#437a83","#5da0aa","#7db8c0"])},
 {d:-4.88,f:()=>drawSofa(2.8,-7.68,-1,3.95,
    ["#e3b356","#c98f36","#d9a441","#e8bc66","#f0c87e"],
    ["#2e7d8a","#e8a0a8"],true)},
 {d:-6.45,f:()=>{ /* side table by the sofa with a steaming mug */
    const [bx,by]=P(0.25,0,-6.7);
    ell(bx,by,.38*S,.14*S,0,"rgba(74,48,26,.18)");
    ell(bx,by-.02*S,.27*S,.1*S,0,"#7c4f2a");
    seg(bx,by-.04*S,bx,by-.58*S,.08*S,"#7c4f2a");
    ell(bx,by-.6*S,.42*S,.16*S,0,"#a9743f");
    rrect(bx-.24*S,by-.74*S,.34*S,.09*S,.02*S,"#5da9c4");
    rrect(bx+.08*S,by-.82*S,.2*S,.18*S,.05*S,"#fdf6e9");
    drawSteam(bx+.18*S,by-.84*S,.65,.47);
 }},
 {d:-3.15,f:()=>drawCoffeeTable(2.8,-5.95,2.35,1.1,.71)},
 {d:-3.4,f:()=>{ /* communal long table: laptops, mugs, shared plant */
    groundShadow(-0.8,-2.6,3.4,1.05);
    [[-2.3,-2.95],[0.7,-2.95],[-2.3,-2.25],[0.7,-2.25]].forEach(([x,z])=>
      box(x,z,.13,.13,.83,"#7c4f2a","#6e4525","#7c4f2a"));
    box(-0.8,-2.6,3.4,1.05,.12,"#c08a52","#96653a","#a9743f",.83);
    box(-0.8,-2.6,3.15,.8,.05,"#d9a86a","#b9834c","#c08a52",.95);
    [[-1.95,-2.78],[-0.35,-2.42],[0.45,-2.8]].forEach(([x,z],i)=>{
      const [lx,ly]=P(x,1.0,z);
      ell(lx,ly+.02*S,.36*S,.1*S,0,"rgba(74,48,26,.18)");
      rrect(lx-.3*S,ly-.09*S,.6*S,.09*S,.03*S,"#3d4750");
      rrect(lx-.28*S,ly-.46*S,.56*S,.38*S,.04*S,i%2?"#5da9c4":"#8ecae6");
      rrect(lx-.22*S,ly-.4*S,.44*S,.26*S,.02*S,"rgba(255,255,255,.75)");
    });
    [[-1.25,-2.3],[0.05,-2.88]].forEach(([x,z],i)=>{
      const [mx,my]=P(x,1.0,z);
      rrect(mx-.11*S,my-.2*S,.22*S,.2*S,.05*S,i?"#e8a0a8":"#fdf6e9");
      drawSteam(mx,my-.22*S,.6,.3+i*.4);
    });
    const [px,py]=P(-0.85,1.0,-2.62);
    rrect(px-.13*S,py-.2*S,.26*S,.2*S,.04*S,"#4fb3a9");
    const sway=Math.sin(ambientT*1.5)*.02*S;
    circ(px+sway,py-.34*S,.15*S,"#57b47e");
    circ(px-.14*S+sway,py-.27*S,.11*S,"#3e9b6a");
    circ(px+.14*S+sway,py-.27*S,.11*S,"#3e9b6a");
 }},
 ...HALL_STOOLS.map(([x,z],i)=>({d:x+z,
    f:()=>drawStool(x,z,["#e8a0a8","#8ecae6","#f2c14e","#7dbb6a","#c9b8e8"][i])})),
 {d:-1.58,f:()=>{ /* low game / book shelf, right wall far end */
    groundShadow(6.55,-8.13,2.2,.75);
    box(6.55,-8.13,2.2,.75,1.18,"#a9743f","#8a5a33","#96653a");
    wallR(-7.74,5.58,.1,()=>{
      wrect(0,0,1.94,.92,"#6e4525",.03);
      const cols=["#e2607a","#5da9c4","#f2c14e","#7dbb6a","#8a7fd6","#ef8f3c"];
      _seed=314; let u=.08;
      while(u<1.05){ const w=.09+srand()*.06,h=.34+srand()*.14;
        wrect(u,.08,w,h,cols[Math.floor(srand()*6)],.015); u+=w+.02; }
      wrect(.05,.02,1.84,.06,"#96653a",.02);
      /* stacked board-game boxes on the right half */
      [[1.22,.08,.6,.2,"#5da9c4"],[1.26,.3,.52,.18,"#e2607a"],
       [1.3,.5,.44,.18,"#f2c14e"]].forEach(([u,v,w,h,col])=>{
        wrect(u,v,w,h,col,.02);
        wrect(u+.06,v+h/2-.025,w-.2,.05,"rgba(255,255,255,.7)",.01);
      });
      wrect(.05,.56,1.84,.06,"#96653a",.02);
      let u2=.1;
      while(u2<1.7){ const w=.09+srand()*.05,h=.24+srand()*.08;
        wrect(u2,.64,w,h,cols[Math.floor(srand()*6)],.015); u2+=w+.02; }
    });
    const [px,py]=P(7.25,1.18,-8.13);
    rrect(px-.14*S,py-.22*S,.28*S,.22*S,.04*S,"#e8e0d0");
    const sway=Math.sin(ambientT*1.4+1)*.02*S;
    circ(px+sway,py-.35*S,.16*S,"#57b47e");
    circ(px-.14*S+sway,py-.28*S,.11*S,"#3e9b6a");
    circ(px+.14*S+sway,py-.28*S,.11*S,"#3e9b6a");
 }},
 {d:5.8,f:()=>drawArmchair(3.45,2.35,1,
    ["#c96f4a","#a85538","#b86240","#d98d68","#e8b08a"])},
 {d:9.0,f:()=>drawArmchair(6.65,2.35,-1,
    ["#7a9a5b","#5f7a45","#6b8a50","#93b374","#b5cf9a"])},
 {d:7.4,f:()=>{ /* round table between the armchair pair */
    const [bx,by]=P(5.05,0,2.35);
    ell(bx,by,.62*S,.22*S,0,"rgba(74,48,26,.18)");
    ell(bx,by-.02*S,.34*S,.12*S,0,"#7c4f2a");
    seg(bx,by-.04*S,bx,by-.58*S,.1*S,"#7c4f2a");
    ell(bx,by-.6*S,.68*S,.26*S,0,"#b9834c");
    ell(bx,by-.64*S,.62*S,.23*S,0,"#cfa06a");
    rrect(bx-.42*S,by-.78*S,.5*S,.09*S,.02*S,"#8a7fd6");
    rrect(bx+.08*S,by-.86*S,.2*S,.18*S,.05*S,"#fdf6e9");
    drawSteam(bx+.18*S,by-.88*S,.6,.85);
 }},
 {d:8.7,f:()=>drawSofa(1.15,7.55,1,3.2,
    ["#5da0aa","#437a83","#4f8a94","#7db8c0","#a8d0d8"],
    ["#f2c14e","#e8a0a8"],false)},
 {d:7.1,f:()=>drawCoffeeTable(1.15,5.95,2.0,.95,.29)},
];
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
  /* Original flat-vector little person with an upright posture: the head
     sits directly above the torso on a short visible neck, the shoulder
     line is flat and open (small corner radius, never sloping in), the
     hoodie sides / back line run straight down, the hood lies flat
     against the back below the shoulder line (no hump), and the arms
     hang near-vertically at the sides. The head barely shifts toward
     the heading in profile, so front / side / back frames and the turn
     squash never read as a forward hunch. */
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
  ctx.scale(c.sx*turnScale*(Math.abs(spinX)<.12?.12*Math.sign(spinX||1):spinX),c.sy);
  /* Completely flat colour blocks — no emboss / relief at all: no offset
     thickness layers, no dark side faces, no gradients, no highlight or
     shadow overlays, no drop-shadow outlines. shade() is only used for a
     few single flat tones that separate parts (pocket / hem / collar /
     cuff / hood), and any translucent overlay colour (alpha <= .36)
     renders fully transparent as a safety net, so no shading layer can
     creep back in. Stronger alphas (eyes, tears, blush, effects) pass
     through untouched, so expressions stay exactly as bold as before. */
  const shade=(col,f)=>{
    const k=f; let r,g,b;
    if(col[0]==="#"){ const n=parseInt(col.slice(1),16);
      r=n>>16&255; g=n>>8&255; b=n&255;
    }else{ const m=col.match(/\d+/g); r=+m[0]; g=+m[1]; b=+m[2]; }
    return "rgb("+clamp(Math.round(r*k),0,255)+","+clamp(Math.round(g*k),0,255)
      +","+clamp(Math.round(b*k),0,255)+")";
  };
  const softCol=col=>{
    if(typeof col!=="string") return col;
    const m=col.match(/^rgba\(([^,]+),([^,]+),([^,]+),([\d.]+)\)$/);
    if(!m||+m[4]>.36) return col;
    return "rgba(0,0,0,0)";
  };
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
  const outfitD=shade(outfit,.88); /* one flat tone for pocket/hem/collar/cuff/hood */
  const skinD=skin;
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
  /* one flat hair strand block */
  const hairStrand=(x,y,w,h,r)=>{ R(x,y,w,h,r,hair); };
  // long hair panel behind the body: one flat block, straight sides,
  // narrower than the shoulders, ending mid-back
  if(look.hair===1||look.hair===8){   /* long / centre-part back panel */
    const px=-.43+hairSway*.4+headShift*.5;
    R(px,.94,.86,.96,.24,hair);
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
    C(shX,shY+.015,.11,sleeveless?skin:outfit); /* flat shoulder cap */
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
    C(hx,hy,.118,skin);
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
    ctx.beginPath();
    ctx.moveTo((tx-hw+.1)*u,-shoulderY*u);
    ctx.lineTo((tx+hw-.1)*u,-shoulderY*u);
    ctx.quadraticCurveTo((tx+hw)*u,-shoulderY*u,(tx+hw)*u,-(shoulderY-.1)*u);
    ctx.lineTo((tx+hw)*u,-(hemY+.1)*u);
    ctx.quadraticCurveTo((tx+hw)*u,-hemY*u,(tx+hw-.09)*u,-hemY*u);
    ctx.lineTo((tx-hw+.09)*u,-hemY*u);
    ctx.quadraticCurveTo((tx-hw)*u,-hemY*u,(tx-hw)*u,-(hemY+.1)*u);
    ctx.lineTo((tx-hw)*u,-(shoulderY-.1)*u);
    ctx.quadraticCurveTo((tx-hw)*u,-shoulderY*u,(tx-hw+.1)*u,-shoulderY*u);
    ctx.closePath();
  };
  torsoPath();
  ctx.fillStyle=outfit;
  ctx.fill();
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
  });
  // big square-rounded face, centred over the torso (chin clear of the
  // shoulders, so the neck and shoulder line stay visible). One flat
  // skin colour, no cheek / jaw / forehead shading.
  ctx.save(); ctx.translate(headShift*u,0); ctx.rotate(fX*.02);
  const facePath=()=>{ ctx.beginPath(); ctx.roundRect(-.34*u,-1.96*u,.68*u,.6*u,.18*u); };
  facePath();
  ctx.fillStyle=skin;
  ctx.fill();
  // hair: top mass + side strands framing the face, ending at or above
  // the shoulder line instead of draping over the shoulders. The fringe
  // is one flat hair-colour shape.
  const fringe=(drop)=>{
    const path=(dy)=>{ ctx.beginPath();
      ctx.moveTo(-.47*u,-(1.6+dy)*u);
      ctx.quadraticCurveTo(-.48*u,-(2.04+dy)*u,0,-(2.05+dy)*u);
      ctx.quadraticCurveTo(.48*u,-(2.04+dy)*u,.47*u,-(1.6+dy)*u);
      ctx.quadraticCurveTo(.3*u,-(1.6+drop+dy)*u,0,-(1.64+drop+dy)*u);
      ctx.quadraticCurveTo(-.3*u,-(1.6+drop+dy)*u,-.47*u,-(1.6+dy)*u);
      ctx.closePath(); };
    path(0);
    ctx.fillStyle=hair;
    ctx.fill();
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
      C(bx,2.0,.06,"#f2c14e");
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
    C(.26+hairSway,2.02,.06,"#f2c14e");                       /* hair tie */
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
  } else {                                              // cap + side hair
    hairStrand(-.46+hairSway,1.36,.16,.46,.08);
    hairStrand(.3+hairSway,1.36,.16,.46,.08);
    E(0,1.8,.42,.26,0,"#e2607a");                             /* flat dome */
    E(0,1.74,.52,.1,0,"#cf5a72");                             /* flat brim */
    C(0,2.05,.065,"#f2c14e");
  }
  ctx.restore();
  if(back){
    /* back of the head: one opaque flat hair mass fully replaces the
       face and stops at the shoulder line, leaving neck, shoulders and
       the flat hood panel below it visible. */
    R(-.41+headShift,1.32,.82,.7,.3,hair);
    if(look.hair===2) [-1,1].forEach(sd=>{
      const bx=headShift+sd*.38;
      C(bx,2.0,.19,hair);
    });
    if(look.hair===3) [[-.34,1.9],[0,2.0],[.34,1.9],[-.42,1.62],[.42,1.62]]
      .forEach(([x,y])=>{ C(headShift+x,y,.18,hair); });
    if(look.hair===4){
      E(headShift,1.8,.42,.26,0,"#e2607a");
      C(headShift,2.05,.065,"#f2c14e");
    }
    if(look.hair===5){   /* ponytail down the back */
      E(headShift+.12,1.5,.16,.5,.12,hair);
      C(headShift+.05,1.98,.06,"#f2c14e");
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
  const ink="#3a2a20", mouthCol="#8a4a34";
  const eyeXs=[featShift-.16*featSpread,featShift+.16*featSpread];
  const eyeY=1.64, mx=featShift;
  /* blush strength follows the mood */
  const blushA={normal:.5,talk:.55,happy:.8,laugh:.85,love:.95,shy:1,surprised:.85,
    angry:.9,cry:.7,dizzy:.3,pain:.55,fight:.6,think:.35,sleepy:.45,cool:.4,plead:.75}[expr]||.5;
  const blushCol=expr==="angry"?"rgba(238,110,90,":"rgba(244,150,150,";
  if(blushOn) [-1,1].forEach(sd=>{
    const bx=mx+sd*.27*featSpread;
    const g=ctx.createRadialGradient(bx*u,-1.47*u,1,bx*u,-1.47*u,.1*u);
    g.addColorStop(0,blushCol+blushA+")"); g.addColorStop(1,blushCol+"0)");
    ctx.fillStyle=g; ctx.beginPath();
    ctx.ellipse(bx*u,-1.47*u,.1*u,.06*u,0,0,Math.PI*2); ctx.fill();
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
      curve([[x-w,browY],[x,browY+.028],[x+w,browY]],.028,"rgba(58,42,32,.75)");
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
      const far=side>.5&&((i===0)!==(fDir>0));
      const ew=.058*big*(far?.8:1), eh=.09*big;
      E(x,eyeY,ew,eh,0,eyeCol);
      if(expr==="angry") /* heavy angled lid */
        L(x-ew-.01,eyeY+eh*.55,x+ew+.01,eyeY+eh*.2,.045,skinD);
      if(expr==="cry"||expr==="plead"){ /* watery shine + lower lid */
        C(x+.02,eyeY+.04,.026,"#fff"); C(x-.018,eyeY-.035,.016,"rgba(255,255,255,.85)");
        curve([[x-ew,eyeY-eh*.8],[x,eyeY-eh*1.05],[x+ew,eyeY-eh*.8]],.02,"rgba(90,60,40,.55)");
      }else{
        C(x+lookX+.02,eyeY+lookY+.04,.02,"#fff");
        C(x+lookX-.016,eyeY+lookY-.038,.011,"rgba(255,255,255,.7)");
      }
    });
    if(expr==="cry") /* tear streams down both cheeks */
      eyeXs.forEach(x=>{
        curve([[x,1.545],[x+.012,1.47],[x,1.4]],.034,"rgba(140,190,235,.85)");
        E(x,1.385,.026,.04,0,"rgba(140,190,235,.9)");
        E(x-.01,1.4,.01,.018,-.4,"rgba(255,255,255,.8)");
      });
  }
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
    smile(.085,.04);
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
    C(-.17+headShift,2.01,.055,"#f2c14e");
  } else if(look.acc===3){                              // star clip
    const star=(cx,cy,r,rot,fill)=>{ ctx.save(); ctx.translate(cx*u,-cy*u); ctx.rotate(rot);
      ctx.beginPath();
      for(let i=0;i<10;i++){ const rr=(i%2?r*.45:r)*u,a=i*Math.PI/5-Math.PI/2;
        i?ctx.lineTo(Math.cos(a)*rr,Math.sin(a)*rr):ctx.moveTo(Math.cos(a)*rr,Math.sin(a)*rr); }
      ctx.closePath(); ctx.fillStyle=fill; ctx.fill(); ctx.restore(); };
    star(.32+headShift,1.84,.11,.25,"#f2c14e");
  } else if(look.acc===4){                              // headphones
    ctx.beginPath(); ctx.ellipse(headShift*u,-1.63*u,.52*u,.44*u,0,Math.PI*1.02,Math.PI*1.98);
    ctx.strokeStyle="#3d4750"; ctx.lineWidth=.07*u; ctx.stroke();
    [-1,1].forEach(sd=>{
      const px=sd<0?-.58+headShift:.43+headShift;
      R(px,1.44,.15,.28,.07,"#ef8f3c");                      /* flat pad */
      R(px+.035,1.485,.08,.19,.04,"#d97a2e");                /* flat cushion */
    });
  } else if(look.acc===5){                              // flower
    for(let i=0;i<5;i++){ const a=i/5*Math.PI*2;
      C(-.36+headShift+Math.cos(a)*.08,1.9+Math.sin(a)*.08,.062,"#f7a8c4"); }
    C(-.36+headShift,1.9,.045,"#f2c14e");
  } else if(look.acc===6){                              // bucket hat
    E(headShift,1.89,.4,.23,0,"#f2e3c9");                     /* dome */
    R(headShift-.4,1.85,.8,.09,.04,"#e8d3ac");                 /* band */
    E(headShift,1.81,.56,.1,0,"#e0c896");                     /* wide brim */
  } else if(look.acc===7){                              // headband
    ctx.beginPath();
    ctx.ellipse(headShift*u,-1.66*u,.47*u,.4*u,0,Math.PI*1.08,Math.PI*1.92);
    ctx.strokeStyle="#e2607a"; ctx.lineWidth=.075*u; ctx.lineCap="round";
    ctx.stroke();
    C(headShift+.4,1.82,.05,"#f2c14e");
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
        ctx.closePath(); shape(p.type==="star"?"#f2c14e":"#ffd166"); ctx.fill();
      }else if(p.type==="note"){
        E(-.03*s,-.06*s,.045*s,.034*s,-.4,"#5da9c4");
        L(.012*s,-.055*s,.012*s,.09*s,.022*s,"#5da9c4");
        curve([[.012*s,.09*s],[.07*s,.075*s],[.075*s,.03*s]],.026*s,"#5da9c4");
      }else if(p.type==="sweat"||p.type==="tear"){
        ctx.beginPath();
        ctx.moveTo(0,-.1*s*u);
        ctx.quadraticCurveTo(.07*s*u,.02*s*u,.05*s*u,.06*s*u);
        ctx.quadraticCurveTo(.02*s*u,.11*s*u,-.02*s*u,.11*s*u);
        ctx.quadraticCurveTo(-.07*s*u,.06*s*u,-.05*s*u,.0);
        ctx.quadraticCurveTo(-.03*s*u,-.05*s*u,0,-.1*s*u);
        shape(p.type==="sweat"?"#8ecae6":"#7ab8e8"); ctx.fill();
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
  const items=FURNITURE.map(f=>({d:f.d,f:f.f}));
  chars.filter(charVisibleInScene).forEach(c=>{
    const sup=supportAt(c.pos.x,c.pos.z);
    const d=(sup.h>0&&c.pos.y>=sup.h-.05)?Math.max(c.pos.x+c.pos.z,sup.depth)+.03
                                         :c.pos.x+c.pos.z+.02;
    items.push({d,f:()=>drawChar(c)});
  });
  items.sort((a,b)=>a.d-b.d).forEach(it=>it.f());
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
  // gentle vignette
  const g=ctx.createRadialGradient(viewW/2,viewH/2,Math.min(viewW,viewH)*.42,
                                   viewW/2,viewH/2,Math.max(viewW,viewH)*.78);
  g.addColorStop(0,"rgba(0,0,0,0)"); g.addColorStop(1,"rgba(90,80,60,.13)");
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
  const ROOM_W=span*1.732;                 /* 菱形寬（世界單位換算） */
  const ROOM_H=span+ROOM.wall+ROOM.thick;  /* 牆尖到平台底 */
  const fitS=Math.min(availW/ROOM_W,availH/ROOM_H);
  const centerX=(availLeft+availRight)/2;
  const roomH=ROOM_H*fitS;
  const roomTop=availTop+(availH-roomH)/2;
  const centerY=roomTop+roomH/2;
  const fitOy=centerY+fitS*(ROOM.wall-ROOM.thick)/2;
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
  const halfW=span*.866*S0, roomH=(span+ROOM.wall+ROOM.thick)*S0;
  const topExtent=(span/2+ROOM.wall)*S0;
  const bottomExtent=(span/2+ROOM.thick)*S0;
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
  if(reducedMotion){ zoom=toZoom; pan.x=toPanX; pan.y=toPanY; computeView(); return; }
  const z0=zoom,x0=pan.x,y0=pan.y,t0=performance.now(),ms=dur||420;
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
function resetView(){ viewManual=false; animateView(1,0,0,440); }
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
  if(c.isMe&&ONLINE&&Net&&!inPersonalRoom()) Net.sendBubble(text,m,ms);
}
function floatEmoji(c,emo){
  if(!sceneOK) return;
  const p=project(c.pos,2.12); if(!p) return;
  const el=document.createElement("div"); el.className="float-emo"; el.textContent=emo;
  el.style.left=p.x+"px"; el.style.top=p.y+"px";
  wrap.appendChild(el); setTimeout(()=>el.remove(),1700);
  if(c.isMe&&ONLINE&&Net&&!inPersonalRoom()) Net.sendEmoji(emo);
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
  if(c.isMe&&ONLINE&&Net&&!inPersonalRoom()) Net.sendSticker(def.id);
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
