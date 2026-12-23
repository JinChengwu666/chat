/* v1.5.0 大廳書櫃內嵌小說自動測試：書櫃熱區判定
   （大廳底圖比例矩形、沙發／鋼琴不命中、縮放平移
   換算）、單擊／拖曳／長按判定、閱讀時按鍵隔離
   （動作鍵擋下、方向鍵捲動換章、Esc 先關面板）、
   章節資料完整性（第 1–8 章標題／卷名／字數與
   小說網站同步值一致、正文不含設定集內容）、
   假 DOM 實跑目錄→正文→上下章→重開續讀、接線
   守門（不開分享連結不跳新分頁、PiP 搬移、偽裝
   z-index、微軟正黑體、版號版本戳）。
   執行：node tests/novel-bookshelf.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const novel = read("assets/app-novel.js");
const novelCss = read("assets/app-novel.css");
const chaptersSrc = read("assets/app-novel-chapters.js");
const actions = read("assets/app-actions.js");
const floatJs = read("assets/app-float.js");
const index = read("index.html");

/* --- 純判定：熱區／單擊／按鍵／分組／上下章 --- */
const m = novel.match(
  /\/\* v150 pure:start[\s\S]*?\/\* v150 pure:end \*\//);
assert.ok(m, "v150 純判定存在");
const pctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__n={BOOKSHELF_RECT,bookshelfHitPoint,"
  + "novelTapOk,novelKeyAction,novelGroupChapters,"
  + "novelAdjacent};", pctx);
const N = pctx.__n;
assert.deepEqual([...N.BOOKSHELF_RECT],
  [0.5338, 0.295, 0.0575, 0.100],
  "v1.5.1 書櫃判定寬高縮小一半、中心不變（只認中央書格區）");

const hallMap = { plateW: 23.16, plateH: 19.524, offY: -3.36 };
function plateScreenRect(map, S, ox, oy) {
  const w = map.plateW * S, h = w * map.plateH / map.plateW;
  return { x0: ox - w / 2, y0: oy + (map.offY || 0) * S - h / 2, w, h };
}
const plate = plateScreenRect(hallMap, 40, 500, 400);
const at = (fx, fy, pl) => N.bookshelfHitPoint(
  pl.x0 + fx * pl.w, pl.y0 + fy * pl.h, pl);
assert.ok(at(0.562, 0.34, plate), "書櫃中央書格命中");
assert.ok(at(0.535, 0.30, plate), "縮小後熱區左上命中");
assert.ok(at(0.59, 0.39, plate), "縮小後熱區右下命中");
assert.ok(!at(0.51, 0.25, plate), "v1.5.0 熱區左上不再命中");
assert.ok(!at(0.615, 0.44, plate), "v1.5.0 熱區右下不再命中");
assert.ok(!at(0.562, 0.27, plate), "中央上方櫃層不再命中");
assert.ok(!at(0.562, 0.42, plate), "中央下方櫃層不再命中");
assert.ok(!at(0.44, 0.40, plate), "左邊沙發不命中");
assert.ok(!at(0.66, 0.42, plate), "右邊鋼琴不命中");
assert.ok(!at(0.562, 0.20, plate), "櫃頂植物／吊燈不命中");
assert.ok(!at(0.562, 0.52, plate), "櫃前地板／扶手椅不命中");
assert.ok(!at(0.782, 0.545, plate), "壁爐爐口不命中書櫃");
const plate2 = plateScreenRect(hallMap, 80, 900, 700);
assert.ok(at(0.562, 0.34, plate2), "縮放平移後書櫃仍命中");
assert.ok(!N.bookshelfHitPoint(
  plate.x0 + 0.562 * plate.w, plate.y0 + 0.34 * plate.h, plate2),
  "舊螢幕座標在新視角不命中");
const plate3 = plateScreenRect(hallMap, 18, 320, 260);
assert.ok(at(0.562, 0.34, plate3), "小視窗 PiP 尺寸仍命中");

assert.ok(N.novelTapOk(0, 120, 6), "原地輕點開啟");
assert.ok(N.novelTapOk(6, 800, 6), "門檻內開啟");
assert.ok(!N.novelTapOk(40, 200, 6), "拖曳經過不開啟");
assert.ok(!N.novelTapOk(2, 1500, 6), "長按放開不開啟");

/* 按鍵隔離：閱讀中動作鍵不觸發、方向鍵給閱讀 */
assert.equal(N.novelKeyAction("Escape", false, false, true),
  "close", "Esc 先關閱讀面板");
assert.equal(N.novelKeyAction("z", false, true, true), "block",
  "預設動作鍵閱讀時擋下");
assert.equal(N.novelKeyAction("q", false, true, true), "block",
  "自訂動作鍵閱讀時擋下");
assert.equal(N.novelKeyAction("Enter", false, false, true),
  "block", "Enter 不跳回聊天框");
assert.equal(N.novelKeyAction("Enter", true, false, true),
  "pass", "焦點在按鈕時 Enter 照常按按鈕");
assert.equal(N.novelKeyAction(" ", true, false, true), "pass");
assert.equal(N.novelKeyAction(" ", false, false, true),
  "page-down", "空白鍵下捲一頁不跳躍");
assert.equal(N.novelKeyAction("ArrowDown", false, false, true),
  "scroll-down");
assert.equal(N.novelKeyAction("ArrowUp", false, false, true),
  "scroll-up");
assert.equal(N.novelKeyAction("ArrowRight", false, false, true),
  "next", "正文右鍵下一章");
assert.equal(N.novelKeyAction("ArrowLeft", false, false, true),
  "prev", "正文左鍵上一章");
assert.equal(N.novelKeyAction("ArrowRight", false, false, false),
  "block", "目錄頁左右鍵不換章也不移動史萊姆");
assert.equal(N.novelKeyAction("r", false, false, true), "pass",
  "Ctrl+R 等瀏覽器快捷鍵不擋");

/* --- 章節資料：與小說網站同步值逐項核對 --- */
const cctx = vm.createContext({ console });
vm.runInContext(chaptersSrc
  + "\n;globalThis.__ch=NOVEL_CHAPTERS;", cctx);
const chapters = cctx.__ch;
const expected = [
  [1, "沒說完的話", 3406], [2, "影子井邊", 2631],
  [3, "紅線結的打法", 2529], [4, "回音館的空位", 2586],
  [5, "井水裡的影子", 2041], [6, "果樹下的空座位", 2257],
  [7, "不敢敲門的人", 2223], [8, "等他自己想說的時候", 2334],
];
assert.equal(chapters.length, 8, "收錄第 1–8 章");
for (const [i, [num, title, words]] of expected.entries()) {
  const ch = chapters[i];
  assert.equal(ch.number, num, "章號順序 " + num);
  assert.equal(ch.title, title, "第" + num + "章標題");
  assert.equal(ch.arc, "卷一・凝結之海", "第" + num + "章卷名");
  assert.equal(ch.body.replace(/\s/g, "").length, words,
    "第" + num + "章正文字數與小說網站一致（全文同步）");
  assert.ok(ch.body.split(/\n\s*\n/).length >= 25,
    "第" + num + "章段落完整");
  assert.ok(!/設定集|伏筆帳本|未揭露/.test(ch.body),
    "第" + num + "章正文不含設定集內容");
}
const groups = N.novelGroupChapters(chapters);
assert.equal(groups.length, 1, "目前一卷分組");
assert.equal(groups[0].arc, "卷一・凝結之海");
assert.equal(groups[0].chapters.length, 8);
assert.equal(N.novelAdjacent(chapters, 1, -1), null, "第一章無上一章");
assert.equal(N.novelAdjacent(chapters, 8, 1), null, "最新章無下一章");
assert.equal(N.novelAdjacent(chapters, 3, 1).number, 4);
assert.equal(N.novelAdjacent(chapters, 3, -1).number, 2);

/* --- 行為：假 DOM 實跑目錄→正文→換章→續讀 --- */
class El {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = []; this.dataset = {}; this.style = {};
    this.hidden = false; this.disabled = false;
    this.scrollTop = 0; this.scrollHeight = 5000;
    this.clientHeight = 600; this._text = ""; this._cls = new Set();
    const self = this;
    this.classList = {
      add: c => self._cls.add(c),
      remove: c => self._cls.delete(c),
      contains: c => self._cls.has(c),
    };
  }
  set className(v) { this._cls = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get className() { return [...this._cls].join(" "); }
  set textContent(v) { this.children = []; this._text = String(v); }
  get textContent() {
    return this._text + this.children.map(c => c.textContent).join("");
  }
  appendChild(c) { c.parent = this; this.children.push(c); return c; }
  focus() { this.focused = true; }
  closest(sel) {
    let el = this;
    while (el) {
      if (sel === "[data-novel-chapter]" && el.dataset
          && el.dataset.novelChapter) return el;
      if (sel.startsWith("#") && el.id === sel.slice(1)) return el;
      el = el.parent;
    }
    return null;
  }
}
const els = {};
for (const id of ["novelOverlay", "novelBody", "novelFoot",
    "novelPrev", "novelNext", "novelTocBtn", "novelCloseBtn",
    "novelCount", "bookshelfTip"]) {
  els["#" + id] = new El("div"); els["#" + id].id = id;
}
els["#novelFoot"].hidden = true;
const handlers = {};
const bctx = vm.createContext({
  console,
  $: s => els[s] || null,
  appDoc: () => ({
    createElement: t => new El(t), activeElement: null }),
  onDocument: (type, fn) => { handlers[type] = fn; },
  sceneEl: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
  inPersonalRoom: () => false,
  PX_MAPS: { hall: hallMap }, S: 40, ox: 500, oy: 400,
  plateScreenRect,
  /* v1.5.2 書籤存 localStorage＋pagehide 存檔的假環境 */
  window: { addEventListener: () => {} },
  requestAnimationFrame: fn => fn(),
  setTimeout, clearTimeout,
  document: { addEventListener: () => {}, hidden: false },
  localStorage: {
    _m: {},
    getItem(k) { return this._m[k] ?? null; },
    setItem(k, v) { this._m[k] = String(v); },
  },
});
vm.runInContext(chaptersSrc + "\n" + novel
  + "\n;globalThis.__api={openNovel,closeNovel,novelOpen,"
  + "novelState,bookshelfHitTest};", bctx);
const api = bctx.__api;
assert.ok(api.bookshelfHitTest({
  clientX: plate.x0 + 0.562 * plate.w,
  clientY: plate.y0 + 0.34 * plate.h }), "大廳書櫃座標命中");
api.openNovel();
assert.ok(api.novelOpen(), "點書櫃開閱讀面板");
assert.ok(els["#novelCount"].textContent.includes("8"),
  "標題列顯示已收錄章數");
function walk(el, out = []) {
  out.push(el);
  for (const c of el.children) walk(c, out);
  return out;
}
let chapterBtns = walk(els["#novelBody"])
  .filter(e => e.dataset && e.dataset.novelChapter);
assert.equal(chapterBtns.length, 8, "目錄 8 章按鈕");
assert.ok(els["#novelBody"].textContent.includes("卷一・凝結之海"),
  "目錄卷名分組");
assert.ok(els["#novelBody"].textContent.includes("第8章")
  && els["#novelBody"].textContent.includes("等他自己想說的時候"),
  "目錄第N章 標題");
assert.ok(els["#novelFoot"].hidden, "目錄頁不顯示上下章列");

/* 點第 3 章讀正文 */
handlers.click({ target: chapterBtns[2] });
assert.equal(api.novelState.number, 3, "點目錄進第 3 章");
assert.ok(els["#novelBody"].textContent.includes("紅線結的打法"));
assert.ok(els["#novelBody"].textContent.includes("三繞一收"),
  "正文內容正確");
assert.ok(!els["#novelFoot"].hidden, "正文顯示上下章列");
assert.ok(!els["#novelPrev"].disabled
  && els["#novelPrev"].textContent.includes("第2章"));
assert.ok(!els["#novelNext"].disabled
  && els["#novelNext"].textContent.includes("第4章"));

/* 下一章／回目錄／第一章上一章停用 */
handlers.click({ target: els["#novelNext"] });
assert.equal(api.novelState.number, 4, "下一章到第 4 章");
handlers.click({ target: els["#novelTocBtn"] });
assert.equal(api.novelState.view, "toc", "回目錄");
chapterBtns = walk(els["#novelBody"])
  .filter(e => e.dataset && e.dataset.novelChapter);
assert.ok(chapterBtns[3].textContent.includes("讀到這裡"),
  "目錄標示讀到哪一章");
handlers.click({ target: chapterBtns[0] });
assert.ok(els["#novelPrev"].disabled, "第一章上一章停用");

/* 關閉重開續讀同一章 */
els["#novelBody"].scrollTop = 321;
handlers.scroll({ target: els["#novelBody"] });
api.closeNovel();
assert.ok(!api.novelOpen(), "關閉回大廳");
api.openNovel();
assert.equal(api.novelState.number, 1, "重開續讀同一章");
assert.equal(els["#novelBody"].scrollTop, 321,
  "重開回到上次捲動位置");

/* --- 接線守門 --- */
assert.ok(index.includes('id="novelOverlay"'), "閱讀面板 DOM");
assert.ok(index.includes('id="bookshelfTip"'), "書櫃 hover 提示");
assert.ok(index.includes("📚 書櫃・被遺忘的角落"), "提示文字");
assert.ok(index.includes(">古老的歷史</h2>"),
  "面板大標題定版「古老的歷史」");
assert.ok(index.includes('href="assets/app-novel.css?v=20261223v153"'),
  "小說樣式載入＋版本戳");
assert.ok(index.includes('src="assets/app-novel-chapters.js?v=20261223v153"'),
  "章節資料載入＋版本戳");
assert.ok(index.includes('src="assets/app-novel.js?v=20261223v153"'),
  "小說程式載入＋版本戳");
assert.ok(index.indexOf("app-novel-chapters.js")
  < index.indexOf("app-novel.js"), "資料檔先於程式載入");
assert.ok(index.includes("點大廳書櫃讀史萊姆小說"),
  "說明面板書櫃列");
assert.ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.5.3</div>'),
  "登入口 v1.5.3 小字");
assert.ok(!/https?:\/\//.test(novel + chaptersSrc),
  "小說程式與資料不連外部連結（不開分享連結）");
assert.ok(!index.includes('id="novelOverlay"')
  || !/novelOverlay[\s\S]{0,2000}target="_blank"/.test(index),
  "閱讀面板不跳新分頁");
assert.ok(actions.includes('onShelf?"bookshelf"'),
  "場景點擊書櫃模式接線");
assert.ok(actions.includes("bookshelfHitTest")
  && actions.includes("openNovel"), "書櫃熱區與開啟接線");
assert.ok(actions.includes("novelKeyAction"),
  "閱讀按鍵隔離接線");
assert.ok(actions.includes("novelOpen()")
  && actions.includes("meInputVector")
  || actions.includes("閱讀小說期間方向鍵"),
  "閱讀期間史萊姆不移動");
assert.ok(floatJs.includes('"#novelOverlay"'),
  "PiP 搬移清單含小說面板");
assert.ok(novelCss.includes('"Microsoft JhengHei"'),
  "正文微軟正黑體優先");
assert.ok(/\.novel-text\{[^}]*line-height:1\.9/.test(novelCss),
  "正文長文行高");
assert.ok(/#novelOverlay\{z-index:65/.test(novelCss),
  "覆蓋層低於 Excel 偽裝 90");

console.log("novel-bookshelf.test.mjs OK");
