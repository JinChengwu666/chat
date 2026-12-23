/* v1.1.0 壁爐恐怖遊戲自動測試（v1.1.1 熱區縮到
   爐口孔洞火堆處；v1.1.2 hover 提示神秘化）：壁爐熱區判定（大廳底圖比例
   矩形只限孔洞、石牆／煙囪／檯面不命中、縮放
   平移換算、個人房無壁爐）、單擊／拖曳／長按判定、遊戲開啟時父頁
   按鍵隔離與 Esc 切偽裝、iframe lazy 建立／關閉
   移除／載入逾時錯誤、PiP 搬移接線。
   執行：node tests/horror-game.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const game = read("assets/app-game.js");
const gameCss = read("assets/app-game.css");
const actions = read("assets/app-actions.js");
const floatJs = read("assets/app-float.js");
const index = read("index.html");

/* --- 純判定：熱區／單擊／按鍵 --- */
const m = game.match(
  /\/\* v111 pure:start[\s\S]*?\/\* v111 pure:end \*\//);
assert.ok(m, "v111 純判定存在");
const pctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__g={FIREPLACE_RECT,HORROR_GAME_URL,"
  + "plateScreenRect,fireplaceHitPoint,fireplaceTapOk,"
  + "horrorGameKeyAction};", pctx);
const G = pctx.__g;
assert.equal(G.HORROR_GAME_URL,
  "https://sj1113qwe-art.github.io/escape-hospital/");
assert.deepEqual([...G.FIREPLACE_RECT],
  [0.752, 0.515, 0.060, 0.060],
  "壁爐熱區只限爐口孔洞火堆處（四景底圖量測）");

/* 大廳底圖 plateW 23.16／plateH 19.524／offY -3.36，
   與 app-pixel PX_MAPS.hall 同值 */
const hallMap = { plateW: 23.16, plateH: 19.524, offY: -3.36 };
const plate = G.plateScreenRect(hallMap, 40, 500, 400);
const at = (fx, fy, pl) => G.fireplaceHitPoint(
  pl.x0 + fx * pl.w, pl.y0 + fy * pl.h, pl);
assert.ok(at(0.782, 0.545, plate), "火堆中心命中");
assert.ok(at(0.756, 0.52, plate), "孔洞左上命中");
assert.ok(at(0.808, 0.57, plate), "孔洞右下柴堆命中");
assert.ok(!at(0.79, 0.40, plate), "壁爐石牆不命中");
assert.ok(!at(0.79, 0.32, plate), "煙囪不命中");
assert.ok(!at(0.79, 0.47, plate), "檯面不命中");
assert.ok(!at(0.72, 0.545, plate), "左石柱不命中");
assert.ok(!at(0.84, 0.545, plate), "右石柱不命中");
assert.ok(!at(0.782, 0.60, plate), "爐前石板不命中");
assert.ok(!at(0.71, 0.31, plate), "舊熱區左上不再命中");
assert.ok(!at(0.875, 0.595, plate), "舊熱區右下不再命中");
assert.ok(!at(0.65, 0.45, plate), "左邊鋼琴不命中");
assert.ok(!at(0.92, 0.50, plate), "右邊大盆栽不命中");
assert.ok(!at(0.40, 0.45, plate), "沙發區不命中");

/* 縮放＋平移換算：S 兩倍、ox/oy 平移後，同一底圖
   比例點仍命中、舊螢幕座標不再命中（不是固定像素） */
const plate2 = G.plateScreenRect(hallMap, 80, 900, 700);
assert.ok(at(0.782, 0.545, plate2), "縮放平移後火堆仍命中");
assert.ok(!G.fireplaceHitPoint(
  plate.x0 + 0.782 * plate.w, plate.y0 + 0.545 * plate.h, plate2),
  "舊螢幕座標在新視角不命中");
const plate3 = G.plateScreenRect(hallMap, 18, 320, 260);
assert.ok(at(0.782, 0.545, plate3), "小視窗 PiP 尺寸仍命中");

/* 單擊判定：位移小、時間短才開 */
assert.ok(G.fireplaceTapOk(0, 120, 6), "原地輕點開啟");
assert.ok(G.fireplaceTapOk(6, 800, 6), "門檻內開啟");
assert.ok(!G.fireplaceTapOk(40, 200, 6), "拖曳經過不開啟");
assert.ok(!G.fireplaceTapOk(2, 1500, 6), "長按放開不開啟");

/* 按鍵隔離判定 */
assert.equal(G.horrorGameKeyAction("Escape", "Escape", false),
  "excel", "Esc 老闆鍵優先切偽裝");
for (const [k, c] of [["z", "KeyZ"], ["x", "KeyX"],
    ["c", "KeyC"], ["v", "KeyV"], ["Z", "KeyZ"],
    ["ㄈ", "KeyZ"], ["ArrowLeft", "ArrowLeft"],
    ["ArrowDown", "ArrowDown"], [" ", "Space"],
    ["Enter", "Enter"]])
  assert.equal(G.horrorGameKeyAction(k, c, false), "block",
    k + " 遊戲中擋下不觸發史萊姆");
assert.equal(G.horrorGameKeyAction("Enter", "Enter", true),
  "pass", "焦點在關閉／全螢幕鈕時 Enter 照常按按鈕");
assert.equal(G.horrorGameKeyAction(" ", "Space", true), "pass");
assert.equal(G.horrorGameKeyAction("r", "KeyR", false), "pass",
  "Ctrl+R 等瀏覽器快捷鍵不擋");
assert.equal(G.horrorGameKeyAction("w", "KeyW", false), "pass",
  "WASD 父頁本來就沒綁、放行");

/* --- 行為：假 DOM 實跑 open/close --- */
function fakeEl(id) {
  const el = {
    id, hidden: false, children: [], style: {},
    attrs: {}, listeners: {}, removed: false,
    classList: {
      _s: new Set(),
      add(c) { this._s.add(c); },
      remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); },
    },
    setAttribute(k, v) { this.attrs[k] = v; },
    addEventListener(t, fn) { this.listeners[t] = fn; },
    appendChild(c) { c.parent = this; this.children.push(c); },
    remove() {
      this.removed = true;
      if (this.parent)
        this.parent.children =
          this.parent.children.filter(x => x !== this);
    },
    focus() { this.focused = true; },
    closest() { return null; },
  };
  return el;
}
const els = {};
for (const id of ["gameOverlay", "gameStage", "gameLoading",
    "gameError", "fireplaceTip"])
  els["#" + id] = fakeEl(id);
els["#gameError"].hidden = true;
els["#fireplaceTip"].hidden = true;
let inRoom = false;
let timerCb = null;
const docListeners = {};
const fakeDoc = {
  createElement(tag) {
    const el = fakeEl("");
    el.tagName = tag.toUpperCase();
    el.contentWindow = { focus() {} };
    return el;
  },
};
els["#gameStage"].ownerDocument = fakeDoc;
const ctx = vm.createContext({
  console,
  document: fakeDoc,
  $: s => els[s] || null,
  onDocument: (t, fn) => { docListeners[t] = fn; },
  sceneEl: {
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
    focus() {},
  },
  inPersonalRoom: () => inRoom,
  PX_MAPS: { hall: hallMap },
  S: 40, ox: 500, oy: 400,
  setTimeout: cb => { timerCb = cb; return 1; },
  clearTimeout: () => { timerCb = null; },
});
vm.runInContext(game
  + "\n;globalThis.__api={fireplaceHitTest,openHorrorGame,"
  + "closeHorrorGame,horrorGameOpen};", ctx);
const A = ctx.__api;

/* 熱區：大廳命中、個人房（無壁爐）不命中 */
const firePt = { clientX: plate.x0 + 0.782 * plate.w,
  clientY: plate.y0 + 0.545 * plate.h };
assert.ok(A.fireplaceHitTest(firePt), "大廳點爐口火堆命中");
const wallPt = { clientX: plate.x0 + 0.79 * plate.w,
  clientY: plate.y0 + 0.40 * plate.h };
assert.ok(!A.fireplaceHitTest(wallPt),
  "大廳點壁爐石牆不命中（hover 提示也不出現）");
inRoom = true;
assert.ok(!A.fireplaceHitTest(firePt),
  "個人房沒有壁爐、同座標不命中");
inRoom = false;

/* lazy：開啟前沒有 iframe，點擊後才建立 */
assert.equal(els["#gameStage"].children.length, 0,
  "未點擊前不載入遊戲");
A.openHorrorGame();
assert.ok(A.horrorGameOpen(), "覆蓋層開啟");
assert.equal(els["#gameStage"].children.length, 1,
  "點擊後建立 iframe");
const frame = els["#gameStage"].children[0];
assert.equal(frame.src, G.HORROR_GAME_URL, "iframe 指向遊戲站");
assert.ok("allowfullscreen" in frame.attrs, "allowfullscreen");
assert.equal(els["#gameLoading"].hidden, false, "載入中提示");
A.openHorrorGame();
assert.equal(els["#gameStage"].children.length, 1,
  "重複開啟不疊第二個 iframe");
frame.listeners.load();
assert.equal(els["#gameLoading"].hidden, true, "載入完成收提示");
assert.equal(els["#gameError"].hidden, true);

/* 關閉移除 iframe 停聲音、覆蓋層收起 */
A.closeHorrorGame();
assert.ok(frame.removed, "關閉移除 iframe");
assert.equal(els["#gameStage"].children.length, 0);
assert.ok(!A.horrorGameOpen(), "覆蓋層關閉");

/* 載入逾時顯示錯誤，重試建立新 iframe */
A.openHorrorGame();
assert.equal(els["#gameStage"].children.length, 1, "重開新 iframe");
assert.ok(timerCb, "逾時計時器已排");
timerCb();
assert.equal(els["#gameError"].hidden, false, "逾時顯示錯誤");
assert.equal(els["#gameLoading"].hidden, true);
const retryBtn = fakeEl("gameRetryBtn");
retryBtn.closest = s => s === "#gameRetryBtn" ? retryBtn : null;
docListeners.click({ target: retryBtn });
assert.equal(els["#gameStage"].children.length, 1,
  "重新載入換新 iframe");
assert.equal(els["#gameError"].hidden, true, "重試收錯誤");

/* 點暗底關閉、關閉鈕關閉 */
docListeners.click({ target: els["#gameOverlay"] });
assert.ok(!A.horrorGameOpen(), "點暗底關閉");
A.openHorrorGame();
const closeBtn = fakeEl("gameCloseBtn");
closeBtn.closest = s => s === "#gameCloseBtn" ? closeBtn : null;
docListeners.click({ target: closeBtn });
assert.ok(!A.horrorGameOpen(), "關閉鈕關閉");
assert.equal(els["#gameStage"].children.length, 0,
  "關閉後 iframe 不留");

/* --- 接線守門 --- */
assert.match(actions, /const onFireplace=e\.button===0&&!onBook&&!onTree&&!c/,
  "左鍵＋沒按到人物才算點壁爐（抓史萊姆優先）");
assert.match(actions, /onFireplace\?"fireplace":onShelf\?"bookshelf":"pending"/,
  "壁爐按下進專屬模式、不走路不抓取");
assert.match(actions,
  /d\.mode==="guestbook"\|\|d\.mode==="tree"\|\|d\.mode==="fireplace"\|\|d\.mode==="bookshelf"/,
  "拖曳超過門檻改平移、不誤開");
assert.match(actions, /fireplaceTapOk\(dist,performance\.now\(\)-\(d\.startT\|\|0\),d\.threshold\)/,
  "放開時單擊判定（位移＋時間）");
assert.match(actions, /fireplaceTip/, "hover 提示接線");
assert.match(actions,
  /horrorGameOpen\(\)\)\{[\s\S]*?closeHorrorGame\(\);\s*\n\s*toggleExcel\(true\);/,
  "遊戲中 Esc 關遊戲＋切偽裝");
assert.match(actions, /function meInputVector\(\)\{[\s\S]*?horrorGameOpen/,
  "遊戲中方向鍵不移動史萊姆");
assert.match(floatJs, /"#gameOverlay"/, "PiP 搬移清單含遊戲覆蓋層");
assert.ok((floatJs.match(/closeHorrorGame/g) || []).length >= 2,
  "進出浮動先關遊戲（iframe 搬移重載）");
assert.match(index, /id="gameOverlay"/, "遊戲覆蓋層 DOM");
assert.match(index, /id="fireplaceTip" hidden>洞口裡好像隱藏著什麼\.\.\.<\/div>/,
  "爐口 hover 提示神秘化（無火焰 emoji、不提遊戲名）");
assert.ok(!/id="fireplaceTip"[^<]*逃離廢棄醫院/.test(index),
  "hover 提示不洩漏遊戲名");
assert.ok(!/<iframe/.test(index), "靜態 HTML 無 iframe（lazy）");
assert.match(index, /app-game\.js\?v=20261223v153/, "app-game 載入＋版本戳");
assert.match(index, /app-game\.css\?v=20261223v153/, "app-game 樣式＋版本戳");
assert.match(index,
  /<div class="entry-version" aria-hidden="true">v1\.5\.3<\/div>/,
  "登入口 v1.5.1 小字");
assert.ok((index.match(/20261223v153/g) || []).length >= 30,
  "版本戳 20261223v153 全站同步");
assert.ok(!index.includes("點大廳爐口"),
  "v1.4.2 說明面板爐口列已移除（入口保持神秘）");
assert.match(gameCss, /aspect-ratio:8\/5/, "遊戲框 8:5（960×600）");
assert.match(gameCss, /#gameOverlay\{z-index:70/,
  "覆蓋層低於 Excel 偽裝 z90");
assert.ok(!/trackPresence|sendPos|Net\./.test(game),
  "即時路徑不動（不碰 presence／廣播）");

console.log("horror-game.test.mjs 全過");
