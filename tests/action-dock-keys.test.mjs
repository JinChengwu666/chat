/* v1.3.0 畫面動作按鈕＋可自訂按鍵：繞過擴充功能
   攔 Z/X/V。純判定（綁定正規化／換鍵交換／保留鍵／
   改綁後舊鍵不觸發／注音與 CapsLock 不變）＋前端
   接線守門（按鈕共用 tryAttack、冷卻變灰、手機／
   浮動版面、鍵帽同步、版本戳）。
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
  + "atkKeyLabel};", ctx);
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
  "按鍵說明講明動作按鈕");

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
  '<div class="entry-version" aria-hidden="true">v1.3.0</div>'),
  "登入口 v1.3.0 小字");
ok((index.match(/20261223v130/g) || []).length >= 30,
  "版本戳 20261223v130 全站同步");
ok(!index.includes("20261223v123"), "index 無舊版本戳");

console.log(`action-dock-keys: ${n} 項通過`);
