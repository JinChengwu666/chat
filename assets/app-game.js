/* 聊聊基地 — app-game.js（v1.1.0 壁爐恐怖遊戲；
   v1.1.1 熱區縮到爐口孔洞火堆處；v1.1.2 hover 提示
   改「洞口裡好像隱藏著什麼...」，不加火焰 emoji、
   不提遊戲名，保留神秘感）
   點大廳壁爐爐口開單人恐怖遊戲《逃離廢棄醫院》：遊戲在
   公司那邊的 GitHub Pages 維護（sj1113qwe-art/
   escape-hospital），這裡只 iframe 內嵌、不複製遊戲
   檔案，存檔在玩家自己瀏覽器的 localStorage（遊戲
   網域那邊）。操作 WASD／方向鍵移動、E 調查、
   Shift 奔跑、C 蹲行。
   壁爐只在大廳（四景同幾何）；個人房四景是臥室、
   沒有壁爐，所以個人房／參觀房沒有這個熱區。
   即時路徑完全不動：玩遊戲期間 presence／聊天／
   房間狀態照常連線，關閉回到原畫面原位置。 */
"use strict";

/* v111 pure:start */
/* 壁爐熱區在大廳底圖上的比例矩形 [fx,fy,fw,fh]
   v1.1.1 使用者回報舊熱區太大（整座壁爐都算），
   改為只限爐口孔洞的火堆處：依底圖 1720x1450
   四景逐張量測，孔洞內火焰／柴堆約 x .752–.812、
   y .515–.575；石牆、煙囪、檯面、左右石柱與
   爐前石板都不命中，hover 提示也只在孔洞上出現
   （點擊與 hover 共用同一 fireplaceHitTest） */
const FIREPLACE_RECT=[0.752,0.515,0.060,0.060];
const HORROR_GAME_URL="https://sj1113qwe-art.github.io/escape-hospital/";
const HORROR_GAME_NAME="逃離廢棄醫院";
/* 底圖在畫面上的矩形（與 app-pixel plateRect、
   留言簿熱區同一公式）：跟隨縮放 S 與平移 ox/oy，
   不是螢幕固定像素 */
function plateScreenRect(map,S,ox,oy){
  const w=map.plateW*S, h=w*map.plateH/map.plateW;
  return {x0:ox-w/2,y0:oy+(map.offY||0)*S-h/2,w,h};
}
function fireplaceHitPoint(px,py,plate){
  const b=FIREPLACE_RECT;
  return px>=plate.x0+b[0]*plate.w
    &&px<=plate.x0+(b[0]+b[2])*plate.w
    &&py>=plate.y0+b[1]*plate.h
    &&py<=plate.y0+(b[1]+b[3])*plate.h;
}
/* 單擊判定：位移小、時間短才算點壁爐；拖曳平移
   （位移超過門檻）與長按放開都不開啟 */
function fireplaceTapOk(dist,ms,threshold){
  return dist<=(threshold||6)&&ms<=800;
}
/* 遊戲開啟期間父頁按鍵處置：
   Esc → "excel"（老闆鍵優先：關遊戲＋切偽裝）；
   Z/X/C/V、方向鍵、空白鍵、Enter → "block"
   （焦點回到父頁面也不觸發史萊姆動作／移動／
   回聊天框）；焦點在覆蓋層按鈕上時 Enter／空白鍵
   照常按按鈕（關閉／全螢幕可用鍵盤操作）；
   其餘按鍵放行（Ctrl+R 等瀏覽器快捷鍵不擋） */
function horrorGameKeyAction(key,code,buttonFocus){
  if(key==="Escape") return "excel";
  if(buttonFocus&&(key==="Enter"||key===" ")) return "pass";
  if(key==="Enter"||key===" ") return "block";
  if(key==="ArrowLeft"||key==="ArrowRight"
     ||key==="ArrowUp"||key==="ArrowDown") return "block";
  if(code==="KeyZ"||code==="KeyX"||code==="KeyC"||code==="KeyV")
    return "block";
  const k=String(key||"").toLowerCase();
  if(k==="z"||k==="x"||k==="c"||k==="v") return "block";
  return "pass";
}
/* v111 pure:end */

let horrorGameFrame=null, horrorGameTimer=null;
function horrorGameOpen(){
  const ov=$("#gameOverlay");
  return !!(ov&&ov.classList.contains("show"));
}
/* 壁爐熱區：只在大廳（個人房沒有壁爐），四景同
   一熱區；換算走底圖矩形，縮放平移自動跟隨 */
function fireplaceHitTest(e){
  if(typeof inPersonalRoom==="function"&&inPersonalRoom())
    return false;
  if(typeof PX_MAPS==="undefined"||!PX_MAPS.hall) return false;
  const r=sceneEl.getBoundingClientRect();
  const plate=plateScreenRect(PX_MAPS.hall,S,ox,oy);
  return fireplaceHitPoint(e.clientX-r.left,e.clientY-r.top,plate);
}
function horrorGameSetState(state){
  const loading=$("#gameLoading"), error=$("#gameError");
  if(loading) loading.hidden=state!=="loading";
  if(error) error.hidden=state!=="error";
}
function openHorrorGame(){
  const ov=$("#gameOverlay"), stage=$("#gameStage");
  if(!ov||!stage||horrorGameOpen()) return;
  const tip=$("#fireplaceTip"); if(tip) tip.hidden=true;
  ov.classList.add("show");
  horrorGameSetState("loading");
  /* iframe 只在點擊後才建立載入（lazy）：沒玩的人
     不下載遊戲、不跑聲音與運算 */
  const doc=stage.ownerDocument;
  const frame=doc.createElement("iframe");
  frame.src=HORROR_GAME_URL;
  frame.title="《"+HORROR_GAME_NAME+"》";
  frame.setAttribute("allowfullscreen","");
  frame.setAttribute("allow","fullscreen");
  frame.addEventListener("load",()=>{
    if(horrorGameFrame!==frame) return;
    clearTimeout(horrorGameTimer); horrorGameTimer=null;
    horrorGameSetState("ready");
    /* 焦點交給遊戲，WASD／E／Shift／C 直接生效 */
    try{ frame.focus(); }catch(err){}
    try{ frame.contentWindow.focus(); }catch(err){}
  });
  horrorGameFrame=frame;
  stage.appendChild(frame);
  /* 載入逾時（跨網域讀不到錯誤頁內容，只能等 load
     事件）：15 秒沒載完顯示錯誤與新分頁連結，
     不空白卡死；iframe 留著，晚到仍會自己出現 */
  clearTimeout(horrorGameTimer);
  horrorGameTimer=setTimeout(()=>{
    if(horrorGameFrame===frame&&horrorGameOpen())
      horrorGameSetState("error");
  },15000);
  try{ stage.focus({preventScroll:true}); }catch(err){}
}
function closeHorrorGame(){
  const ov=$("#gameOverlay");
  clearTimeout(horrorGameTimer); horrorGameTimer=null;
  /* 移除 iframe 立刻停止遊戲聲音與運算 */
  if(horrorGameFrame){
    horrorGameFrame.remove();
    horrorGameFrame=null;
  }
  if(ov) ov.classList.remove("show");
  horrorGameSetState("loading");
}
/* 覆蓋層控制：關閉鈕、全螢幕鈕、點暗底（卡片外）
   關閉、載入失敗重試。用事件委派掛在 document 層
   （onDocument 會同步掛到 PiP 文件），覆蓋層搬進
   PiP 小視窗後按鈕照常可用，不用重綁 */
onDocument("click",e=>{
  const t=e.target;
  if(!t||!t.closest) return;
  if(t.closest("#gameCloseBtn")){
    closeHorrorGame();
    try{ sceneEl.focus({preventScroll:true}); }catch(err){}
    return;
  }
  if(t.closest("#gameFsBtn")){
    const stage=$("#gameStage");
    if(stage&&stage.requestFullscreen){
      const p=stage.requestFullscreen();
      if(p&&p.catch) p.catch(()=>{});
    }
    return;
  }
  if(t.closest("#gameRetryBtn")){
    closeHorrorGame();
    openHorrorGame();
    return;
  }
  if(t.id==="gameOverlay"){
    closeHorrorGame();
    try{ sceneEl.focus({preventScroll:true}); }catch(err){}
  }
});
