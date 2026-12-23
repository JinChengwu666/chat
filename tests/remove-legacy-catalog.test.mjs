/* s172 刪除舊預設殘留八列測試：布丁／蜂蜜史萊姆＋舊六種
   道具（烤棉花糖／熱可可／泡泡水／星星糖／焦糖布丁／
   幸運四葉草）從前端預設清單與後端種子刪除，增量 SQL
   只刪目錄八列、驗證 2 列。暱稱「布丁」保留。
   執行：node tests/remove-legacy-catalog.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const admin = read("assets/app-admin.js");
const auth = read("assets/app-auth.js");
const index = read("index.html");
const sql = read("assets/backend-canonical.sql");
const inc = read("assets/remove-pudding-honey-s172.sql");

const GONE_SLIMES = ["pudding", "honey"];
const GONE_ITEMS = ["marshmallow", "hot-cocoa", "bubble-water",
  "star-candy", "pudding-cup", "lucky-clover"];

/* 前端預設清單：八列都不在，11–20 與兩道具還在 */
for (const id of [...GONE_SLIMES, ...GONE_ITEMS])
  assert.ok(!admin.includes(`"${id}"`), `app-admin 已刪 ${id}`);
for (const id of ["moon", "ruby", "summon-ticket", "coin-jar-small"])
  assert.ok(admin.includes(`"${id}"`), `app-admin 保留 ${id}`);
/* 暱稱布丁不是商品，保留 */
assert.ok(auth.includes('"布丁"'), "暱稱布丁保留");

/* 後端總冊 v8：種子八列刪除（只剩 delete 語句提到 id） */
assert.ok(sql.includes("backend-canonical v10"), "後端總冊 v8");
for (const id of GONE_SLIMES)
  assert.ok(!sql.includes(`('slime', '${id}'`), `總冊種子已刪 ${id}`);
for (const id of GONE_ITEMS)
  assert.ok(!sql.includes(`('item', '${id}'`), `總冊種子已刪 ${id}`);
for (const id of ["wind", "shadow"])
  assert.ok(sql.includes(`('slime', '${id}'`), `總冊保留 ${id}`);
assert.ok(sql.includes("('item', 'summon-ticket'"), "總冊保留召喚券");
assert.ok(sql.includes("('item', 'coin-jar-small'"), "總冊保留金幣罐");

/* delete 語句：總冊與增量逐字一致，只刪八列 */
const DELETE = `delete from public.shop_catalog
where (kind = 'slime' and item_id in ('pudding', 'honey'))
   or (kind = 'item' and item_id in ('marshmallow', 'hot-cocoa',
       'bubble-water', 'star-candy', 'pudding-cup', 'lucky-clover'));`;
assert.ok(sql.includes(DELETE), "總冊有 s172 delete");
assert.ok(inc.includes(DELETE), "增量 delete 與總冊逐字一致");
assert.ok(!/delete from public\.(?!shop_catalog)/.test(inc),
  "增量只刪 shop_catalog");

/* 增量驗證：2 列（八列不存在、23–32＋兩道具共 12 列還在） */
assert.ok(inc.includes("舊預設殘留八列已刪除"), "驗證列 1");
assert.ok(inc.includes("23–32 十隻與召喚券／金幣罐目錄列還在（共 12 列）"),
  "驗證列 2");
assert.ok(inc.includes("= 12"), "驗證共 12 列");
assert.equal((inc.match(/'✅'/g) || []).length, 2, "驗證 2 列 ✅");

/* 版本戳 s172、舊戳零殘留（index） */
assert.ok((index.match(/20261223v120/g) || []).length >= 28,
  "版本戳 s172 全站一致");
assert.ok(!index.includes("20261222s171"), "舊版本戳無殘留");

console.log("remove-legacy-catalog: all ok");
