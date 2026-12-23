/* 聊聊基地 — app-novel.js（v1.5.0 大廳書櫃內嵌小說；v1.5.2 閱讀書籤存 localStorage、重開還原捲動修復）
   點大廳後牆書櫃就在基地裡讀史萊姆小說：章節目錄
   （卷名分組、第N章 標題）→ 點章節讀正文 →
   上一章／目錄／下一章 → 關閉回到大廳原位。
   不開小說網站分享連結、不跳新分頁；正文資料在
   assets/app-novel-chapters.js（只放已發布章節，
   不放設定集／伏筆／未揭露設定，新章 append 資料
   檔＋換版本戳同步，見該檔檔頭）。
   書櫃只在大廳（個人房書櫃不開小說，房內書桌的書
   是留言簿）；閱讀期間 presence／聊天／房間狀態
   照常連線，即時路徑完全不動。 */
"use strict";

/* v150 pure:start */
/* 書櫃熱區在大廳底圖上的比例矩形 [fx,fy,fw,fh]：
   依底圖 1720x1450 量測，後牆高書櫃約 x .502–.632、
   y .232–.482，四景同幾何。v1.5.1 使用者改定判定
   縮小一半：以 v1.5.0 熱區（x .505–.620、y .245–.445）
   中心不變，寬高各縮為一半，只認書櫃中央書格區，
   櫃邊與上下層不再命中、hover 提示同步縮小 */
const BOOKSHELF_RECT=[0.5338,0.295,0.0575,0.100];
function bookshelfHitPoint(px,py,plate){
  const b=BOOKSHELF_RECT;
  return px>=plate.x0+b[0]*plate.w
    &&px<=plate.x0+(b[0]+b[2])*plate.w
    &&py>=plate.y0+b[1]*plate.h
    &&py<=plate.y0+(b[1]+b[3])*plate.h;
}
/* 單擊判定：位移小、時間短才開書櫃；拖曳平移與
   長按放開都不開啟（比照壁爐） */
function novelTapOk(dist,ms,threshold){
  return dist<=(threshold||6)&&ms<=800;
}
/* 閱讀面板開啟期間的按鍵處置（app-actions keydown
   在偽裝／恐怖遊戲之後、一般遊戲鍵之前攔）：
   Esc → "close"（先關閱讀面板回大廳，下一次 Esc
   才切 Excel 偽裝，比照其他面板）；
   ↑↓／PageUp／PageDown／Home／End → 捲動正文；
   ←→ → 上一章／下一章（目錄頁不換章）；
   空白鍵 → 下捲一頁（焦點在按鈕上照常按按鈕）；
   Enter 與自訂動作鍵（isAtk，含預設 Z/X/C/V）→
   "block"，閱讀時絕不觸發攻擊、不跳回聊天框；
   其餘按鍵放行（Ctrl+R 等瀏覽器快捷鍵不擋） */
function novelKeyAction(key,buttonFocus,isAtk,inReader){
  if(key==="Escape") return "close";
  if(buttonFocus&&(key==="Enter"||key===" ")) return "pass";
  if(key==="ArrowDown") return "scroll-down";
  if(key==="ArrowUp") return "scroll-up";
  if(key==="PageDown") return "page-down";
  if(key==="PageUp") return "page-up";
  if(key==="Home") return "scroll-top";
  if(key==="End") return "scroll-bottom";
  if(key==="ArrowLeft") return inReader?"prev":"block";
  if(key==="ArrowRight") return inReader?"next":"block";
  if(key===" ") return "page-down";
  if(key==="Enter") return "block";
  if(isAtk) return "block";
  return "pass";
}
/* 章節依卷名分組（保持資料檔順序，卷名變了才開
   新組；之後新卷 append 資料檔自動多一組） */
function novelGroupChapters(chapters){
  const groups=[];
  for(const ch of chapters||[]){
    const arc=ch.arc||"";
    if(!groups.length||groups[groups.length-1].arc!==arc)
      groups.push({arc,chapters:[]});
    groups[groups.length-1].chapters.push(ch);
  }
  return groups;
}
/* 上一章／下一章以資料檔順序為準（章號不連續也
   不跳號找錯章）；找不到回 null */
function novelAdjacent(chapters,number,dir){
  const list=chapters||[];
  const i=list.findIndex(c=>c.number===number);
  if(i<0) return null;
  const j=i+(dir<0?-1:1);
  return j>=0&&j<list.length?list[j]:null;
}
/* v150 pure:end */

const novelState={view:"toc",number:null,scroll:{},ratio:{}};
function novelChapters(){
  return typeof NOVEL_CHAPTERS!=="undefined"
    ?NOVEL_CHAPTERS:[];
}
/* v1.5.2 閱讀書籤存自己瀏覽器 localStorage（比照
   按鍵綁定，走 app-core store 的 lobby_ 前綴）：
   讀到哪一章、目錄還是正文、每章捲到哪（像素＋
   比例，換視窗大小用比例還原不漂移）。關面板、
   重新整理、關掉瀏覽器再開書櫃，都回到上次
   閱讀的地方；存不到（無痕封鎖等）就退回只記
   記憶體，不擋閱讀 */
function novelPersist(){
  try{
    store.set("novelBookmark",{
      view:novelState.view,number:novelState.number,
      scroll:novelState.scroll,ratio:novelState.ratio});
  }catch(e){}
}
let novelPersistTimer=0;
function novelPersistSoon(){
  if(novelPersistTimer) return;
  novelPersistTimer=setTimeout(()=>{
    novelPersistTimer=0; novelPersist(); },300);
}
function novelLoadBookmark(){
  let saved=null;
  try{ saved=store.get("novelBookmark",null); }catch(e){}
  if(!saved||typeof saved!=="object") return;
  if(saved.scroll&&typeof saved.scroll==="object")
    novelState.scroll=saved.scroll;
  if(saved.ratio&&typeof saved.ratio==="object")
    novelState.ratio=saved.ratio;
  const num=Number(saved.number);
  if(Number.isFinite(num)
     &&novelChapters().some(c=>c.number===num)){
    novelState.number=num;
    novelState.view=saved.view==="reader"?"reader":"toc";
  }
}
novelLoadBookmark();
function novelOpen(){
  const ov=$("#novelOverlay");
  return !!(ov&&ov.classList.contains("show"));
}
function novelInReader(){
  return novelState.view==="reader"&&novelState.number!=null;
}
/* 書櫃熱區：只在大廳（個人房沒有這個入口），
   四景同一熱區；換算走底圖矩形，縮放平移跟隨 */
function bookshelfHitTest(e){
  if(typeof inPersonalRoom==="function"&&inPersonalRoom())
    return false;
  if(typeof PX_MAPS==="undefined"||!PX_MAPS.hall) return false;
  const r=sceneEl.getBoundingClientRect();
  const plate=plateScreenRect(PX_MAPS.hall,S,ox,oy);
  return bookshelfHitPoint(e.clientX-r.left,e.clientY-r.top,plate);
}
function novelSaveScroll(){
  const body=$("#novelBody");
  /* 面板沒顯示時 clientHeight 為 0、scrollTop 被
     瀏覽器歸零，這時存下去會把書籤洗掉，直接跳過 */
  if(!body||!body.clientHeight) return;
  const key=novelInReader()?"ch"+novelState.number:"toc";
  const max=body.scrollHeight-body.clientHeight;
  novelState.scroll[key]=body.scrollTop;
  novelState.ratio[key]=max>0?body.scrollTop/max:0;
  novelPersistSoon();
}
function novelRestoreScroll(){
  const body=$("#novelBody");
  if(!body||!body.clientHeight) return;
  const key=novelInReader()?"ch"+novelState.number:"toc";
  const max=body.scrollHeight-body.clientHeight;
  const ratio=novelState.ratio[key];
  body.scrollTop=(typeof ratio==="number"&&max>0)
    ?ratio*max:(novelState.scroll[key]||0);
}
function novelEl(tag,cls,text){
  const el=appDoc().createElement(tag);
  if(cls) el.className=cls;
  if(text!=null) el.textContent=text;
  return el;
}
function novelSyncFoot(){
  const foot=$("#novelFoot");
  if(!foot) return;
  const inReader=novelInReader();
  foot.hidden=!inReader;
  if(!inReader) return;
  const prev=novelAdjacent(novelChapters(),novelState.number,-1);
  const next=novelAdjacent(novelChapters(),novelState.number,1);
  const prevBtn=$("#novelPrev"), nextBtn=$("#novelNext");
  if(prevBtn){
    prevBtn.disabled=!prev;
    prevBtn.textContent=prev
      ?"上一章・第"+prev.number+"章":"上一章";
  }
  if(nextBtn){
    nextBtn.disabled=!next;
    nextBtn.textContent=next
      ?"下一章・第"+next.number+"章":"下一章";
  }
}
function novelRenderToc(){
  const body=$("#novelBody");
  if(!body) return;
  novelState.view="toc";
  body.textContent="";
  const chapters=novelChapters();
  body.appendChild(novelEl("p","novel-intro",
    "史萊姆是從情緒、季節與一句句沒說完的話裡，"
    +"凝結成形的小生物。這是他們在聊聊基地的故事。"));
  if(!chapters.length){
    body.appendChild(novelEl("p","novel-empty",
      "書櫃上還沒有書，之後再來看看。"));
  }
  for(const group of novelGroupChapters(chapters)){
    if(group.arc)
      body.appendChild(novelEl("h3","novel-arc",group.arc));
    const grid=novelEl("div","novel-toc");
    for(const ch of group.chapters){
      const btn=novelEl("button","novel-chapter"
        +(ch.number===novelState.number?" current":""));
      btn.type="button";
      btn.dataset.novelChapter=String(ch.number);
      btn.appendChild(novelEl("span","novel-chapter-no",
        "第"+ch.number+"章"));
      btn.appendChild(novelEl("span","novel-chapter-title",
        ch.title||""));
      if(ch.number===novelState.number)
        btn.appendChild(novelEl("span","novel-chapter-mark",
          "讀到這裡"));
      grid.appendChild(btn);
    }
    body.appendChild(grid);
  }
  novelSyncFoot();
  novelRestoreScroll();
  novelPersist();
}
function novelRenderChapter(number){
  const body=$("#novelBody");
  if(!body) return false;
  const ch=novelChapters().find(c=>c.number===number);
  if(!ch) return false;
  novelState.view="reader";
  novelState.number=ch.number;
  body.textContent="";
  if(ch.arc) body.appendChild(novelEl("p","novel-arc small",ch.arc));
  body.appendChild(novelEl("h3","novel-title",
    "第"+ch.number+"章　"+(ch.title||"")));
  const text=novelEl("div","novel-text");
  for(const para of String(ch.body||"").split(/\n\s*\n/)){
    const p=para.trim();
    if(p) text.appendChild(novelEl("p",null,p));
  }
  body.appendChild(text);
  const next=novelAdjacent(novelChapters(),ch.number,1);
  body.appendChild(novelEl("p","novel-end",
    next?"—— 第"+ch.number+"章完 ——"
        :"—— 目前最新章，之後的新章會同步到書櫃 ——"));
  novelSyncFoot();
  novelRestoreScroll();
  novelPersist();
  return true;
}
function openNovel(){
  const ov=$("#novelOverlay");
  if(!ov||novelOpen()) return;
  const tip=$("#bookshelfTip"); if(tip) tip.hidden=true;
  const count=$("#novelCount");
  if(count) count.textContent=novelChapters().length
    ?"已收錄 "+novelChapters().length+" 章":"";
  /* v1.5.2 先顯示面板再 render 還原捲動：舊版在
     面板 display:none 時就設 scrollTop，瀏覽器
     直接歸零，關掉重開永遠回到章首（使用者回報
     「關閉後無法儲存上次閱讀地方」）。書籤存
     localStorage，第一次開看目錄，之後重開回到
     上次讀的章節與捲動位置；同一同步段內不繪製，
     先加 show 不會閃舊內容 */
  ov.classList.add("show");
  if(novelInReader()) novelRenderChapter(novelState.number);
  else novelRenderToc();
  /* 下一幀版面定版後再還原一次，位置不漂移 */
  requestAnimationFrame(()=>novelRestoreScroll());
  const body=$("#novelBody");
  if(body){ try{ body.focus({preventScroll:true}); }catch(err){} }
}
function closeNovel(){
  const ov=$("#novelOverlay");
  novelSaveScroll();
  novelPersist();
  if(ov) ov.classList.remove("show");
}
function novelGoChapter(number){
  novelSaveScroll();
  /* 主動跳章從章首讀起；關掉面板重開才回到
     上次捲動位置（closeNovel 存的） */
  delete novelState.scroll["ch"+number];
  delete novelState.ratio["ch"+number];
  novelRenderChapter(number);
}
function novelScrollBy(dy){
  const body=$("#novelBody");
  if(body) body.scrollTop+=dy;
}
/* 面板控制用事件委派掛 document（onDocument 會同步
   掛到 PiP 文件），覆蓋層搬進浮動小視窗後目錄／
   上下章按鈕照常可用，不用重綁 */
/* 捲動位置隨捲隨記：Esc／點暗底／關閉鈕哪種關法
   重開都回到上次位置（capture 才收得到捲動事件，
   PiP 文件也同步掛） */
onDocument("scroll",e=>{
  if(e.target&&e.target.id==="novelBody") novelSaveScroll();
},true);
/* 讀到一半直接關分頁／切走：立刻把書籤寫進
   localStorage，不等捲動的延遲存檔 */
window.addEventListener("pagehide",()=>{
  novelSaveScroll(); novelPersist(); });
document.addEventListener("visibilitychange",()=>{
  if(document.visibilityState==="hidden"){
    novelSaveScroll(); novelPersist(); }
});
onDocument("click",e=>{
  const t=e.target;
  if(!t||!t.closest||!novelOpen()) return;
  const chapterBtn=t.closest("[data-novel-chapter]");
  if(chapterBtn){
    novelGoChapter(Number(chapterBtn.dataset.novelChapter));
    return;
  }
  if(t.closest("#novelTocBtn")){
    novelSaveScroll();
    novelRenderToc();
    return;
  }
  if(t.closest("#novelPrev")){
    const prev=novelAdjacent(novelChapters(),novelState.number,-1);
    if(prev) novelGoChapter(prev.number);
    return;
  }
  if(t.closest("#novelNext")){
    const next=novelAdjacent(novelChapters(),novelState.number,1);
    if(next) novelGoChapter(next.number);
    return;
  }
  if(t.closest("#novelCloseBtn")) closeNovel();
});
