/* s171 市集消耗品一次買多數量測試：卡片數量選擇
   － N ＋、購買鈕顯示總價、後端 p_qty 一次扣總價
   入帳 N 個、金幣不足／單格超 9999 不扣款、造型限購
   1 不變、召喚券敘述全站新規則。增量小段 buy_shop_item
   須與總冊逐字一致。執行：node tests/shop-multi-buy.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const panels = read("assets/app-panels.js");
const css = read("assets/app-panels.css");
const sql = read("assets/backend-canonical.sql");
const inc = read("assets/shop-multi-buy-s171.sql");
const index = read("index.html");

/* 前端：數量選擇＋總價＋p_qty */
assert.ok(panels.includes("data-shop-qty-minus")
  && panels.includes("data-shop-qty-plus")
  && panels.includes("data-shop-qty-input"), "卡片數量選擇 － N ＋");
assert.ok(panels.includes("total:it.price*qty")
  && panels.includes('total.toLocaleString("zh-TW")+" 買 "+qty+" 個？</span>"'),
  "購買鈕／確認顯示總價與數量");
assert.ok(panels.includes("{p_kind:kind,p_item_id:id,p_qty:qty}"),
  "多數量走 p_qty 後端交易");
assert.ok(panels.includes("{p_kind:kind,p_item_id:id}"),
  "買 1 個走舊簽名（SQL 跑完前照常）");
assert.ok(panels.includes("multi_not_enabled"),
  "SQL 未跑多數量擋下不假裝買到");
assert.ok(css.includes(".shop-qty"), "數量選擇樣式");

/* 模擬購買同規則：總價扣款、疊 N、不足／超上限擋 */
assert.ok(panels.includes("myCoins<it.price*qty")
  && panels.includes("myCoins-=it.price*qty")
  && panels.includes("(slot?slot.qty:0)+qty>9999"),
  "模擬：總價扣款、單格 9999 上限");

/* 後端：p_qty 驗證、總價、造型限 1、wrapper */
assert.ok(sql.includes("backend-canonical v10"), "後端總冊 v8");
assert.ok(sql.includes("p_kind text, p_item_id text, p_qty int"),
  "buy_shop_item 三參數");
assert.ok(sql.includes("coalesce(p_qty, 0) < 1 or p_qty > 9999")
  && sql.includes("p_kind = 'slime' and p_qty <> 1"),
  "數量範圍＋造型必須買 1");
assert.ok(sql.includes("v_total := c.price::bigint * p_qty")
  && sql.includes("if r.coins < v_total")
  && sql.includes("coins = coins - v_total"),
  "一次扣總價、金幣不足擋下");
assert.ok(sql.includes("coalesce((e->>'qty')::int, 0) + p_qty > 9999")
  && sql.includes("'qty', p_qty"),
  "入帳 N 個、單格超 9999 擋下");
assert.ok(sql.includes(
  "select public.buy_shop_item(p_kind, p_item_id, 1)"),
  "舊兩參數 wrapper 保留");
assert.ok(sql.includes(
  "grant execute on function public.buy_shop_item(text, text, int)"),
  "三參數 grant authenticated");

/* 增量小段與總冊函數逐字一致 */
const fnOf = s => {
  const start = s.indexOf(
    "create or replace function public.buy_shop_item(\n"
    + "  p_kind text, p_item_id text, p_qty int)");
  const marker = "as $$ select public.buy_shop_item(p_kind, p_item_id, 1) $$;";
  return s.slice(start, s.indexOf(marker, start) + marker.length).trim();
};
assert.equal(fnOf(inc), fnOf(sql), "增量 buy_shop_item 與總冊一致");
assert.ok(inc.includes("2 列都 ✅"), "增量尾巴驗證 2 列");

/* 召喚券敘述全站新規則、舊敘述清除 */
assert.ok(panels.includes(
  'desc:"隨機召喚1史萊姆，已擁有則給予1.5倍身價金"'),
  "召喚券敘述新規則（市集卡／背包共用 desc）");
assert.ok(!panels.includes("尚未擁有的市集史萊姆")
  && !panels.includes("市集史萊姆都已經擁有了"),
  "舊未擁有敘述清除");

/* 版本戳 s172 */
assert.ok((index.match(/20261223v120/g) || []).length >= 28,
  "版本戳 s172 全站一致");
assert.ok(!index.includes("20261222s171"), "舊版本戳無殘留");

console.log("shop-multi-buy: all ok");
