/* s170 召喚券機率測試：95% 原身型（11–20）／5% 裝扮型
   （23–32）先擲選型、型內平均隨機、一型空缺 fallback、
   兩型皆空不消耗、下架抽不到（池由 shopSlimes 守衛）。
   後端 SQL 與前端模擬同一套；增量小段 use_item 須與
   總冊 B11 逐字一致。執行：node tests/summon-rates.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const panels = read("assets/app-panels.js");
const sql = read("assets/backend-canonical.sql");
const inc = read("assets/slime-23-32-catalog-s170.sql");
const norm = read("assets/正規化總冊.md");
const readme = read("assets/README.md");

/* ---- 前端模擬邏輯：直接抽出 pickSummonSlime 實跑 ---- */
const fnSrc = panels.match(
  /const summonTypeOf=[\s\S]*?\n}\n(?=\/\* 本機預覽模擬使用)/)[0];
const origRandom = Math.random;
function pickWith(pool, rolls) {
  let i = 0;
  Math.random = () => rolls[Math.min(i++, rolls.length - 1)];
  try {
    return new Function(fnSrc + ";return pickSummonSlime;")()(pool);
  } finally { Math.random = origRandom; }
}
const E = no => ({ no, id: "s" + no });
const orig = [11,12,13,14,15,16,17,18,19,20].map(E);
const dressed = [23,24,25,26,27,28,29,30,31,32].map(E);
const pool = [...orig, ...dressed];

/* 95/5 分流：擲 <0.95 原身型、>=0.95 裝扮型（邊界含 0.95） */
assert.equal(pickWith(pool, [0, 0]).no, 11, "擲0選原身型");
assert.equal(pickWith(pool, [0.9499, 0]).no, 11, "擲0.9499選原身型");
assert.equal(pickWith(pool, [0.95, 0]).no, 23, "擲0.95選裝扮型");
assert.equal(pickWith(pool, [0.999, 0]).no, 23, "擲0.999選裝扮型");

/* 型內平均隨機：第二擲均勻映射型內每一隻 */
for (let i = 0; i < 10; i++) {
  assert.equal(pickWith(pool, [0, (i + 0.5) / 10]).no, 11 + i,
    `原身型第${i}隻可抽`);
  assert.equal(pickWith(pool, [0.99, (i + 0.5) / 10]).no, 23 + i,
    `裝扮型第${i}隻可抽`);
}
/* 統計：兩型齊全時裝扮型約 5%（固定種子 LCG，容忍 ±1.5%） */
{
  let seed = 123456789;
  Math.random = () => (seed = (seed * 1103515245 + 12345)
    & 0x7fffffff) / 0x80000000;
  const pick = new Function(fnSrc + ";return pickSummonSlime;")();
  let d = 0; const N = 20000;
  for (let i = 0; i < N; i++) if (pick(pool).no >= 23) d++;
  Math.random = origRandom;
  assert.ok(Math.abs(d / N - 0.05) < 0.015,
    `裝扮型占比約5%（實測 ${(d / N * 100).toFixed(2)}%）`);
}

/* 一型無上架 fallback：擲該型也抽另一型，反之亦然 */
assert.equal(pickWith(dressed, [0, 0]).no, 23, "原身空缺改抽裝扮");
assert.equal(pickWith(orig, [0.99, 0]).no, 11, "裝扮空缺改抽原身");
/* 兩型皆無上架（pool 為空）→ null 不消耗；全擁有仍可抽（pool 含已擁有） */
assert.equal(pickWith([], [0, 0]), null, "兩型皆空回 null");
assert.ok(panels.includes(
  "const e=pickSummonSlime(pool);\n    if(!e) return {ok:false,error:\"all_owned\"};"),
  "模擬皆空回 all_owned 不消耗");
/* 1–10 免費、21–22 NPC 不進池：分型回 null 被濾掉 */
assert.equal(pickWith([E(1), E(10), E(21), E(22)], [0, 0]), null,
  "免費與 NPC 不進召喚池");
/* 下架抽不到、全擁有可抽：模擬池 summonPool 只看上架不看擁有 */
assert.ok(panels.includes(
  'const summonPool=()=>DEX_ENTRIES.filter(e=>\n  e.kind==="shop"&&shopListed(e));'),
  "召喚池含已擁有、只限上架");
assert.ok(panels.includes("const pool=summonPool();"), "模擬用 summonPool");
assert.ok(panels.includes("return summonPool().length?held:0;"),
  "全擁有仍可用券（上限只看池非空）");
/* 已擁有折算市集價×1.5 無條件進位（95→143、90→135、100→150） */
assert.ok(panels.includes("Math.ceil(\n      shopEffectivePrice(\"slime\",e.id,e.price)*1.5)"),
  "前端折算×1.5進位");
assert.equal(Math.ceil(95*1.5),143); assert.equal(Math.ceil(90*1.5),135);
/* 道具敘述寫明新機率；圖鑑不標類型（無 type 欄位呈現） */
assert.ok(panels.includes(
  'desc:"95%原身型、5%裝扮型平均隨機，已擁有折算市集價×1.5金幣"'),
  "道具敘述新機率");
assert.ok(!panels.includes('dexField("類型"'), "圖鑑不標類型");

/* ---- 後端總冊 v6 ---- */
assert.ok(sql.includes("backend-canonical v6"), "後端總冊 v6");
assert.ok(sql.includes("add column if not exists slime_type"),
  "目錄加 slime_type 欄位");
for (const id of ["moon","sun","sakura","snow","rainbow",
    "crystal","magma","steel","pearl","ruby"])
  assert.ok(new RegExp(`'${id}',[^\\n]*'original'\\)`).test(sql),
    `${id} 標 original`);
for (const id of ["wind","rain","fog","dawn","dusk","dream",
    "memory","time","sound","shadow"])
  assert.ok(new RegExp(`'${id}',[^\\n]*'dressed'\\)`).test(sql),
    `${id} 標 dressed`);
assert.ok(sql.includes(
  "v_type := case when random() < 0.95"), "後端擲 95/5 選型");
assert.equal((sql.match(/and c\.slime_type = /g) || []).length, 2,
  "後端兩段抽選都限型別（主抽＋fallback）");
assert.ok(sql.includes("when 'original' then 'dressed'"),
  "後端一型空缺 fallback 另一型");
assert.ok(sql.includes("where c.kind = 'slime' and c.active"),
  "後端只抽 active（下架抽不到）");
assert.ok(sql.includes("order by random()"), "型內平均隨機");
assert.ok(!sql.includes("not (r.owned_slimes @> jsonb_build_array(c.item_id))"),
  "後端抽選含已擁有（無未擁有過濾）");
assert.ok(sql.includes("ceil(coalesce(v_slime_price, 0) * 1.5)::int"),
  "後端折算市集價×1.5進位");
assert.ok(sql.includes("'duplicate', v_dup"), "回傳 duplicate");
assert.ok(inc.includes("ceil(coalesce(v_slime_price, 0) * 1.5)::int"),
  "增量折算×1.5");
assert.ok(!sql.includes("-ln(1 - random()) * c.price"),
  "舊價格反比抽選已移除");
/* 23–32 重跑不覆蓋 price/active 設計保留 */
const seg = sql.slice(sql.indexOf("'wind', '風史萊姆'"));
assert.ok(seg.slice(0, 2000).includes(
  "slime_type = excluded.slime_type;"), "23-32 同步型別");
assert.ok(!seg.slice(0, 2000).includes("price = excluded.price"),
  "23-32 重跑不覆蓋 price");

/* ---- 增量小段：目錄＋型別＋use_item 一次跑完 ---- */
assert.ok(inc.includes("add column if not exists slime_type"),
  "增量加型別欄位");
assert.ok(inc.includes("set slime_type = 'original'"),
  "增量標 11-20 original");
assert.ok(inc.includes("random() < 0.95"), "增量含新機率函數");
assert.ok(!inc.includes("price = excluded.price"),
  "增量不覆蓋 price/active");
assert.ok(inc.includes("4 列都 ✅"), "增量驗證 4 列");
const grabFn = s => s.slice(
  s.indexOf("create or replace function public.use_item"),
  s.indexOf("revoke execute on function public.use_item")).trim();
assert.equal(grabFn(inc), grabFn(sql),
  "增量 use_item 與總冊 B11 逐字一致");

/* ---- 文件同步、舊敘述清除 ---- */
assert.ok(norm.includes("正規化總冊 v5"), "正規化總冊 v5");
assert.ok(norm.includes("95% 原身型（11–20）／5% 裝扮型（23–32）"),
  "總冊召喚機率");
assert.ok(readme.includes("95% 原身型（11–20）／5% 裝扮型（23–32）"),
  "工作日誌召喚機率");
for (const [name, s] of [["panels", panels], ["sql", sql],
    ["norm", norm], ["readme", readme]]) {
  assert.ok(!/權重[＝=] ?1 ?[/／] ?價格/.test(s),
    `${name} 舊價格反比敘述已移除`);
  assert.ok(!s.includes("只抽未擁有") && !s.includes("全擁有時召喚券不消耗")
    && !s.includes("平均隨機召喚未擁有"),
    `${name} 舊只抽未擁有敘述已移除`);
}

console.log("summon-rates.test.mjs 全過");
