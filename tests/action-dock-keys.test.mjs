/* v1.3.0 畫面動作按鈕＋可自訂按鍵、v1.4.0 按鍵
   鍵盤圖＋說明拆分：繞過擴充功能攔 Z/X/V。純判定
   （綁定正規化／換鍵交換／保留鍵／改綁後舊鍵不
   觸發／注音與 CapsLock 不變）＋前端接線守門
   （按鈕共用 tryAttack、冷卻變灰、手機／浮動版面、
   鍵盤圖點鍵位設定、改綁即時同步右下按鈕與右鍵
   選單鍵帽、版本戳）。
   執行：node tests/action-dock-keys.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const actions = read("assets/app-actions.js");
const index = read("index.html");
const style = read("assets/app-style.css");
const floatCss = read("assets/app-float.css");
const chat = read("assets/app-chat.js");
let n = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); n++; };

/* --- 純判定：抽 pure 段實跑 --- */
const pure = actions.slice(
  actions.indexOf("/* v1.0.0 預覽 pure:start"),
  actions.indexOf("/* v1.0.0 預覽 pure:end */"));
const ctx = vm.createContext({});
vm.runInContext(pure
  + "\n;globalThis.__f={ATK_DEFAULT_KEYS,attackKindForKey,"
  + "normalizeAtkKeys,rebindAtkKey,isBindableAtkCode,"
  + "atkKeyLabel,atkDiagVerdict};", ctx);
const F = ctx.__f;

/* 預設仍 Z/X/C/V，四鍵判定一致（含注音／CapsLock） */
assert.deepEqual({ ...F.ATK_DEFAULT_KEYS },
  { slap: "KeyZ", kick: "KeyX", poop: "KeyC", throw: "KeyV" });
n++;
for (const [code, key, kind] of [
    ["KeyZ", "z", "slap"], ["KeyX", "X", "kick"],
    ["KeyC", "ㄏ", "poop"], ["KeyV", "Process", "throw"],
    ["", "ㄈ", "slap"], ["", "v", "throw"]])
  assert.equal(F.attackKindForKey(code, key), kind,
    `預設判定 ${code}/${key}`), n++;

/* 改綁：新鍵觸發、舊鍵不觸發、其他招不受影響 */
const bound = F.rebindAtkKey(F.ATK_DEFAULT_KEYS, "slap", "KeyQ");
assert.equal(bound.slap, "KeyQ"); n++;
assert.equal(F.attackKindForKey("KeyQ", "q", bound), "slap"); n++;
assert.equal(F.attackKindForKey("KeyZ", "z", bound), null,
  "改綁後舊鍵 Z 不再巴頭"); n++;
assert.equal(F.attackKindForKey("", "z", bound), null,
  "改綁後舊字元也不觸發"); n++;
assert.equal(F.attackKindForKey("KeyX", "x", bound), "kick"); n++;

/* 撞鍵＝交換，不出現兩招同鍵 */
const swapped = F.rebindAtkKey(F.ATK_DEFAULT_KEYS, "slap", "KeyX");
assert.equal(swapped.slap, "KeyX"); n++;
assert.equal(swapped.kick, "KeyZ", "踹人換到巴頭的舊鍵"); n++;
assert.equal(new Set(Object.values(swapped)).size, 4); n++;

/* 保留鍵不能綁 */
for (const code of ["Escape", "Enter", "Space", "ArrowLeft",
    "ArrowUp", "Tab", "Backspace", "Delete", "F5",
    "ShiftLeft", "ControlLeft", "AltLeft", "MetaLeft", ""])
  assert.equal(F.rebindAtkKey(F.ATK_DEFAULT_KEYS, "slap", code),
    null, `保留鍵 ${code} 不收`), n++;
for (const code of ["KeyA", "Digit1", "Numpad3", "Comma",
    "Period", "Slash", "Semicolon"])
  ok(F.isBindableAtkCode(code), `可綁 ${code}`);

/* 壞資料正規化：重複／非法／缺招都補齊四顆不同鍵 */
const fixed = F.normalizeAtkKeys(
  { slap: "KeyQ", kick: "KeyQ", poop: "Escape" });
assert.equal(fixed.slap, "KeyQ"); n++;
assert.equal(new Set(Object.values(fixed)).size, 4,
  "正規化後四招不同鍵"); n++;
assert.deepEqual({ ...F.normalizeAtkKeys(null) },
  { ...F.ATK_DEFAULT_KEYS }); n++;
assert.deepEqual({ ...F.normalizeAtkKeys("junk") },
  { ...F.ATK_DEFAULT_KEYS }); n++;

/* 鍵帽標籤 */
assert.equal(F.atkKeyLabel("KeyQ"), "Q"); n++;
assert.equal(F.atkKeyLabel("Digit1"), "1"); n++;
assert.equal(F.atkKeyLabel("Numpad3"), "Num3"); n++;
assert.equal(F.atkKeyLabel("Comma"), ","); n++;

/* --- 前端接線 --- */
for (const kind of ["slap", "kick", "poop", "throw"]) {
  ok(index.includes(`class="act-btn" data-atk="${kind}"`),
    `動作按鈕 ${kind}`);
  ok(index.includes(`data-atk-keycap="${kind}"`),
    `鍵帽同步 ${kind}`);
  ok(index.includes(`data-atk-rebind="${kind}"`),
    `換鍵鍵帽 ${kind}`);
}
ok(actions.includes("ac(); tryAttack(b.dataset.atk);"),
  "按鈕共用 tryAttack（與鍵盤同一套）");
ok(actions.includes('store.get("atkKeys",null)')
  && actions.includes('store.set("atkKeys",atkKeys)'),
  "綁定存自己瀏覽器");
ok(actions.includes(
  "const atkKey=attackKindForKey(e.code,e.key,atkKeys);"),
  "鍵盤走目前綁定");
ok(actions.includes("if(atkRebindKind){"),
  "換鍵等待中攔截下一顆鍵");
ok(actions.includes('b.classList.toggle("cooling",busy)')
  && actions.includes('b.classList.toggle("queued"'),
  "冷卻變灰／排隊亮框");
ok(actions.includes("syncActionDock(); /* v1.3.0"),
  "updateAttacks 同步按鈕狀態");
ok(index.includes('id="atkKeysReset"'), "還原預設按鈕");
ok(index.includes("畫面右下四顆動作按鈕點了就出招"),
  "說明講明動作按鈕");

/* v1.4.0：按鍵開鍵盤圖、原說明獨立成「說明」 */
ok(index.includes('id="keysBtn"') && index.includes('id="keysPanel"')
  && index.includes('id="vKeyboard"'), "按鍵入口開鍵盤圖面板");
ok(index.includes('id="guideBtn"') && index.includes('id="guidePanel"')
  && index.includes("拖曳移動大廳") && index.includes("留言簿"),
  "說明入口含原操作說明");
ok(!index.includes('id="helpPanel"') && !index.includes('id="helpBtn"'),
  "舊按鍵說明合併面板已拆掉");
for (const kind of ["slap", "kick", "poop", "throw"])
  ok((index.match(new RegExp(`data-atk-keycap="${kind}"`, "g")) || [])
      .length >= 3,
    `鍵帽三處同步 ${kind}（右下按鈕／右鍵選單／說明）`);
ok(actions.includes("const ATK_VKEY_ROWS=[")
  && actions.includes("function buildVKeyboard()")
  && actions.includes("function onVKeyClick(code,label)"),
  "鍵盤圖產生與點鍵位設定");
ok(actions.includes("function assignAtkKey(kind,code)")
  && actions.includes("assignAtkKey(atkRebindKind,code)")
  && actions.includes("assignAtkKey(atkRebindKind,e.code)"),
  "鍵盤圖點鍵與實體鍵盤共用改綁路徑");
ok(actions.includes('$$("[data-atk-keycap]")')
  && actions.includes('$$("#actionDock [data-atk]")'),
  "改綁即時同步右下按鈕與右鍵選單鍵帽");
ok(actions.includes("ATK_VKEY_RESERVED")
  && actions.includes('Space:"空白鍵保留給跳躍，不能綁。"'),
  "保留鍵灰色不可綁並講原因");
ok(chat.includes("function setKeysOpen(open)")
  && chat.includes("function setGuideOpen(open)")
  && chat.includes("cancelAtkRebind()"),
  "兩面板互斥、關鍵盤圖取消等待改鍵");
ok(style.includes("#vKeyboard{") && style.includes(".vkey.bound{")
  && style.includes(".vkey.reserved{"),
  "鍵盤圖樣式（已綁標示／保留鍵灰色）");
ok(floatCss.includes(
  "body.float-mode #keysWrap,body.float-mode #guideWrap{display:none}"),
  "浮動小視窗藏按鍵／說明入口（比照舊版）");

/* 版面：桌面貼面板左側、收合回右緣、手機藏抽屜後、
   浮動縮小版 */
ok(style.includes("#actionDock{position:absolute;z-index:11;right:368px"),
  "桌面動作鈕在聊天面板左側");
ok(style.includes("#app.chat-collapsed #actionDock{right:16px}"),
  "收合聊天回右緣");
ok(style.includes("#app:not(.chat-collapsed) #actionDock{display:none}"),
  "手機聊天抽屜開著先藏");
ok(floatCss.includes("body.float-mode #actionDock{right:10px"),
  "浮動小視窗縮小版");
ok(floatCss.includes("grid-template-columns:repeat(2,48px)"),
  "浮動 48px 圓鈕");

/* 版本 */
ok(index.includes(
  '<div class="entry-version" aria-hidden="true">v1.4.1</div>'),
  "登入口 v1.4.1 小字");
ok((index.match(/20261223v141/g) || []).length >= 30,
  "版本戳 20261223v141 全站同步");
ok(!index.includes("20261223v140"), "index 無舊版本戳 v140");

/* v1.4.1 按鍵診斷：判定四招／非動作鍵／被輸入框擋，
   面板顯示 code/key、組字、焦點；保底接線在 index
   內先接兩顆按鈕（新舊 app-chat 不一致也不會沒反應），
   登入遮罩交付版必須照常顯示（只准本機測試暫關） */
assert.equal(F.atkDiagVerdict("KeyZ","z",false), "巴頭"); n++;
assert.equal(F.atkDiagVerdict("KeyX","X",false), "踹人"); n++;
assert.equal(F.atkDiagVerdict("KeyC","ㄏ",false), "丟大便"); n++;
assert.equal(F.atkDiagVerdict("KeyV","v",false), "抓起來甩"); n++;
assert.equal(F.atkDiagVerdict("KeyQ","q",false), "非動作鍵"); n++;
assert.equal(F.atkDiagVerdict("KeyZ","z",true), "被輸入框擋"); n++;
assert.equal(F.atkDiagVerdict("KeyQ","q",true), "非動作鍵"); n++;
assert.equal(F.atkDiagVerdict("KeyQ","q",false,bound), "巴頭",
  "診斷認目前綁定（改綁後 Q=巴頭）"); n++;
ok(index.includes('id="atkDiag"')
  && index.includes('id="atkDiagText"')
  && index.includes("按鍵診斷")
  && index.includes("完全沒顯示＝鍵被瀏覽器擴充功能攔截"),
  "鍵盤圖面板有按鍵診斷區塊與判讀說明");
ok(actions.includes("function atkDiagVerdict(code,key,typing,binds)")
  && actions.includes('el.textContent="最後按下：code="')
  && actions.includes("組字：")
  && actions.includes("焦點：")
  && actions.includes("判定："),
  "診斷顯示 code/key、組字、焦點、判定");
ok(index.includes("v1.4.1 保底接線")
  && index.includes('["keysBtn","keysPanel","keysWrap","keysClose"]')
  && index.includes('["guideBtn","guidePanel","guideWrap","guideClose"]'),
  "index 保底接線先接按鍵／說明兩顆按鈕");
ok(index.includes(
  '<div class="overlay show" id="entryOverlay"'),
  "登入遮罩交付版照常顯示（未推關閉遮罩版）");
ok(!index.includes('id="entryOverlay" style="display:none'),
  "遮罩無測試用隱藏 inline style 殘留");

console.log(`action-dock-keys: ${n} 項通過`);
