/* s170 23–32 自然界・元素・概念型進站下架測試：
   圖鑑換新十隻、職業欄位、市集下架守衛（市集清單／
   召喚模擬池／揭曉輪轉池）、素材 manifest 與檔案、
   後端目錄十列下架。執行：node tests/slime-23-32.test.mjs */
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const panels = read("assets/app-panels.js");
const slime = read("assets/app-slime.js");
const core = read("assets/app-core.js");
const index = read("index.html");
const sql = read("assets/backend-canonical.sql");
const inc = read("assets/slime-23-32-catalog-s170.sql");
const manifest = JSON.parse(read("assets/slime/manifest.json"));

const NEW = [
  [23,"wind","風史萊姆",3],[24,"rain","雨史萊姆",3],
  [25,"fog","霧史萊姆",3],[26,"dawn","晨光史萊姆",4],
  [27,"dusk","黃昏史萊姆",4],[28,"dream","夢境史萊姆",5],
  [29,"memory","記憶史萊姆",5],[30,"time","時間史萊姆",5],
  [31,"sound","聲音史萊姆",3],[32,"shadow","影子史萊姆",5],
];

/* 圖鑑：新十隻、舊食物名單整批換掉 */
for (const [no,id,name,stars] of NEW) {
  assert.ok(panels.includes(`{no:${no},id:"${id}",price:100,listed:false`),
    `${no} ${id} 預設下架＋價格100佔位`);
  assert.ok(panels.includes(`name:"${name}"`), `${name} 在圖鑑`);
  assert.ok(panels.includes(`cg:"assets/slime/cg/${id}.webp.txt?v=20261223v130",stars:${stars}`),
    `${id} CG 路徑與星級 ${stars}`);
  assert.ok(core.includes(`{id:"${id}",name:"${name}"`), `${id} 本體顏色定義`);
}
for (const old of ["pudding","matcha","strawberry","chocolate",
    "watermelon","maple","pumpkin","lantern","cloud","honey"])
  assert.ok(!panels.includes(`id:"${old}"`), `舊名單 ${old} 已換掉`);

/* 職業欄位：s177 全員豐富人設，非 NPC 30 隻都有 job（21/22 職責即本質不另開欄）、詳情照欄位風格呈現 */
assert.equal((panels.match(/job:"/g)||[]).length, 30, "非 NPC 三十隻都有職業");
assert.equal((panels.match(/personality:"/g)||[]).length, 32, "全員都有性格完整段");
assert.ok(panels.includes('dexField("職業",e.job)'), "詳情職業欄位");

/* 下架守衛：shopListed 共用於市集清單與揭曉輪轉池 */
assert.ok(panels.includes("e.listed!==false"), "listed:false 守衛");
assert.ok(panels.includes('e.kind==="shop"&&!myOwnedSlimes.has(e.id)&&shopListed(e)'),
  "市集清單走 shopListed");
assert.ok(panels.includes('&&shopListed(x)'), "揭曉輪轉池走 shopListed");
assert.ok(!panels.includes("(x.price||shopCatalogActive"), "舊輪轉池判定已移除");

/* 素材：manifest v8、十隻登記、檔案齊全且 base64 可解 */
assert.equal(manifest.version, 8, "manifest v8");
assert.equal(manifest.characters.length, 32, "manifest 32 隻");
for (const [,id] of NEW) {
  const c = manifest.characters.find(x=>x.id===id);
  assert.ok(c, `manifest 有 ${id}`);
  assert.equal(c.expressions.length, 7, `${id} 七表情`);
  const files = [`assets/slime/cg/${id}.webp.txt`,
    `assets/slime/sprites/${id}.png.txt`,
    ...c.expressions.map(p=>"assets/slime/"+p.split("?")[0])];
  for (const f of files) {
    assert.ok(existsSync(new URL(f, root)), `${f} 存在`);
    const raw = Buffer.from(read(f).trim(), "base64");
    const isPng = raw[0]===0x89 && raw[1]===0x50;
    const isWebp = raw.toString("ascii",0,4)==="RIFF"
      && raw.toString("ascii",8,12)==="WEBP";
    assert.ok(isPng||isWebp, `${f} 是圖片 bytes`);
  }
}

/* 後端：總冊 v5＋增量小段十列下架、召喚只抽 active */
assert.ok(sql.includes("backend-canonical v11"), "後端總冊 v5");
for (const [no,id,name] of NEW) {
  const row = `('slime', '${id}', '${name}'`;
  assert.ok(sql.includes(row), `總冊 B10 有 ${id}`);
  assert.ok(inc.includes(row), `增量 SQL 有 ${id}`);
  assert.ok(inc.includes(`, 100, 1, false, ${no}, 'dressed')`),
    `${id} 價格100佔位 active=false sort=${no} 裝扮型`);
}
assert.ok(sql.includes("where c.kind = 'slime' and c.active"),
  "召喚池只抽 active");
assert.ok(inc.includes("不覆蓋 price 與"), "增量重跑不打回下架說明");

/* 版本戳 */
assert.ok((index.match(/20261223v130/g)||[]).length >= 28,
  "版號 s170 全站一致");
assert.ok(!index.includes("20261221s169"), "舊版本戳無殘留");

/* 序號 GOLD5：總冊種子與增量段同步、9999 金幣 per_member、
   增量尾巴驗證含 GOLD5 一列（共 4 列） */
for (const [label,src] of [["總冊",sql],["增量",inc]]) {
  assert.ok(src.includes("p_code  => 'GOLD5'"), `${label} 有 GOLD5`);
  assert.ok(src.includes("p_mode  => 'per_member'"),
    `${label} GOLD5 每帳號一次`);
  assert.ok(src.includes("p_coins => 9999"), `${label} GOLD5 9999 金幣`);
}
assert.ok(inc.includes("序號 GOLD5 存在（9999 金幣、每帳號一次）"),
  "增量驗證含 GOLD5 列");
assert.ok(inc.includes("extensions.digest('GOLD5', 'sha256')"),
  "驗證以雜湊查 GOLD5");
assert.ok(inc.includes("應回 4 列都 ✅"), "增量驗證共 4 列");

/* 裝扮型 23–32（s174）：主體維持公開版特效版素材
   不換圖，程式只疊金色粒子（金粉微塵緩慢上升、
   柔光暈邊、數量少透明度低避開臉部）＋四芒星芒
   閃爍；無元素色光霧、金色光暈呼吸、腳下光圈；
   乾淨型 1–20 與 NPC 粒子不變 */
for (const id of ["wind","rain","fog","dawn","dusk","dream",
    "memory","time","sound","shadow"]) {
  assert.ok(!slime.includes(`${id}:{motion:`),
    `${id} 不走乾淨型粒子登記`);
  assert.ok(new RegExp(`${id}:true`).test(slime),
    `${id} 有金色粒子登記`);
}
assert.ok(slime.includes("SLIME_PREMIUM"), "金色粒子登記表");
assert.ok(slime.includes("slimeDrawPremium"), "金色粒子繪製函數");
assert.ok(slime.includes("if(SLIME_PREMIUM[def.kind])"),
  "裝扮型走金色粒子疊加");
assert.ok(slime.includes("if(layer===0) return;"),
  "後層不畫光霧光暈光圈");
assert.ok(!slime.includes("const mist="), "無元素色光霧");
assert.ok(!slime.includes("breathe"), "無光暈呼吸");
assert.ok(slime.includes("四芒星芒閃爍（兩側"), "有四芒星芒閃爍");
assert.ok(!slime.includes("slimeDrawGlowMist"), "無舊光霧繪製函數");
assert.ok(!slime.includes("mist-"), "無舊光霧 motion 殘留");
assert.ok(slime.includes("if(!fx) return;"),
  "無特效登記者不畫程式特效（不誤用預設粒子）");
assert.ok(slime.includes('water:{motion:"rise"'),
  "乾淨型粒子登記不變");
assert.ok(slime.includes('mude:{motion:"drift"'),
  "NPC 粒子登記不變");

console.log("slime-23-32.test.mjs 全過");
