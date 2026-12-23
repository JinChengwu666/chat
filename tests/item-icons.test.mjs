/* s175 金幣／道具圖示改自製 SVG 測試：公司電腦缺
   emoji 字型時金幣、召喚券、金幣罐變方框，全部改
   網站自帶 SVG（app-core.js itemIconSvg），後端舊
   emoji 只當對應鍵、不直接顯示。執行：
   node tests/item-icons.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const core = read("assets/app-core.js");
const panels = read("assets/app-panels.js");
const admin = read("assets/app-admin.js");
const npc = read("assets/app-npc.js");
const index = read("index.html");
const baseCss = read("assets/app-base.css");

/* 圖示集齊全：金幣／召喚券／金幣罐／禮物盒＋
   後台目錄造型小圖示 */
for (const key of ["coin", "ticket", "jar", "gift",
  "moon", "sun", "sakura", "snow", "rainbow",
  "crystal", "magma", "steel", "pearl", "ruby"])
  assert.ok(core.includes("\n  " + key + ":"),
    "ITEM_ICON_SVG 有 " + key);
assert.ok(core.includes("function itemIconSvg(key)"),
  "共用 itemIconSvg");
assert.ok(baseCss.includes(".item-svg"),
  ".item-svg 以 1em 跟字級縮放");

/* 對應邏輯實測：抽出圖示段直接跑 */
const seg = core.slice(core.indexOf("const ITEM_ICON_SVG"),
  core.indexOf("let Net = null"));
const itemIconSvg = new Function(seg + ";return itemIconSvg;")();
for (const [input, marker] of [
  ["coin", "#F4C95D"], ["summon-ticket", "#F2A0A8"],
  ["coin-jar-small", "#D98880"], ["\u{1FA99}", "#F4C95D"],
  ["\u{1F39F}️", "#F2A0A8"], ["\u{1F3FA}", "#D98880"],
  ["\u{1F319}", "#F7DC6F"], ["☀️", "#F4C95D"],
  ["不認識的東西", "#B23A48"], ["", "#B23A48"],
  [null, "#B23A48"],
]) {
  const svg = itemIconSvg(input);
  assert.ok(svg.startsWith('<svg class="item-svg"'),
    "輸出 SVG：" + input);
  assert.ok(svg.includes(marker), "對應正確：" + input);
  if (input && input !== "coin")
    assert.ok(!svg.includes(String(input)),
      "不把原始字串塞進 HTML");
}

/* 顯示處全走 SVG，不再有金幣／道具 emoji */
const itemEmoji = /[\u{1FA99}\u{1F39F}\u{1F3FA}\u{1F381}]/u;
for (const [name, src] of [["panels", panels],
  ["admin", admin], ["npc", npc], ["index", index]])
  assert.ok(!itemEmoji.test(src),
    name + " 無金幣／召喚券／金幣罐／禮物 emoji");
assert.ok(panels.includes('itemIconSvg(it.id||it.icon)'),
  "背包格／市集卡走 itemIconSvg");
assert.ok(panels.includes('itemIconSvg("coin")'),
  "市集價格金幣走 SVG");
assert.ok(admin.includes("itemIconSvg(x.icon||x.item_id)"),
  "後台目錄圖示走 SVG（舊 emoji 自動對應）");
assert.ok(index.includes('class="item-svg"'),
  "金幣藥丸內嵌 SVG");
assert.ok((index.match(/20261223v140/g) || []).length >= 28,
  "版本戳 s175");

console.log("item-icons ok");
