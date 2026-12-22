/* s178 剛登入圖鑑剪影修復測試：自動登入背景驗證
   期間開圖鑑，refreshWallet 因 auth 未就緒直接失敗，
   已買清單晚到後圖鑑沒重畫，停在剪影要關掉重開。
   修法：setBackpackData 已買清單變動且圖鑑開著就
   重畫；登入快照存 owned_slimes，首繪就正確。
   執行：node tests/dex-owned-refresh.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const panels = read("assets/app-panels.js");
const core = read("assets/app-core.js");
const auth = read("assets/app-auth.js");
const index = read("index.html");

/* setBackpackData：owned 變動偵測＋圖鑑開著重畫 */
const seg = panels.slice(panels.indexOf("function setBackpackData"),
  panels.indexOf("function syncBackpackTabs"));
assert.ok(seg.includes("ownedChanged"),
  "setBackpackData 偵測已買清單變動");
assert.ok(seg.includes('$("#styleOverlay").classList.contains("show")')
  && seg.includes("buildStylePanel(true,true)"),
  "已買清單晚到、圖鑑開著就重畫（不留剪影）");
assert.ok(seg.includes("updateSavedProfile()"),
  "已買清單變動同步進登入快照");

/* 快照存讀 owned_slimes */
assert.ok(core.includes("owned_slimes:Array.isArray(profile.owned_slimes)"),
  "saveSavedLogin 存 owned_slimes");
assert.ok(core.includes("cur.owned_slimes=[...myOwnedSlimes]"),
  "updateSavedProfile 同步 owned_slimes");
assert.ok(auth.includes("owned_slimes:saved.owned_slimes"),
  "自動登入首繪套用快照已買清單");
assert.ok(auth.includes("owned_slimes:[...myOwnedSlimes]"),
  "手動登入存快照帶已買清單");

assert.ok((index.match(/20261222s178/g) || []).length >= 28,
  "版本戳 s178");

console.log("dex-owned-refresh ok");
