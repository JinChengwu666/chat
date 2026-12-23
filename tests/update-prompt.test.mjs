/* v1.2.1：朋友一般視窗卡舊版（Z/X/V 無效、無痕才可以）
   修復測試。根因：無痕拿到新版，一般視窗停在快取／
   分頁還原的舊 index，新版提醒又被「同一版刷過 3 次
   永久不再提醒」擋住。覆蓋：不再永久封鎖、冷卻 2 分鐘、
   載入後 1.5 秒先檢查、bfcache 還原立刻檢查、index
   版本戳全部同一組且登入口版本一致、index 不被快取卡住。
   執行：node tests/update-prompt.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const update = read("assets/app-update.js");
const index = read("index.html");

/* 不再有次數上限永久封鎖 */
assert.ok(!update.includes("MAX_ATTEMPTS"),
  "app-update 不應再有 MAX_ATTEMPTS 永久封鎖");
const blocked = update.slice(update.indexOf("function attemptBlocked"));
assert.ok(!/count>=/.test(blocked.slice(0, 300)),
  "attemptBlocked 不應以次數封鎖");
assert.ok(update.includes("RETRY_AFTER_MS=120000"),
  "刷過冷卻應為 2 分鐘");
/* 仍只跳提示、不自動重整 */
assert.ok(update.includes("有新版本，點我重整更新"));
assert.ok(!/setInterval\([^)]*doReload/.test(update),
  "不可自動重整");

/* 載入後先檢查＋bfcache 還原立刻檢查 */
assert.ok(update.includes("setTimeout(check,1500)"));
assert.ok(update.includes("e.persisted||Date.now()-lastCheck>CHECK_MS"));

/* index：版本戳全部同一組、登入口版本 v1.2.2、不快取卡舊版 */
const stamps = [...index.matchAll(/assets\/app-[\w-]+\.(?:js|css)\?v=([\w-]+)/g)]
  .map(m => m[1]);
assert.ok(stamps.length >= 30, "app-* 版本戳應齊全");
assert.equal(new Set(stamps).size, 1, "版本戳必須同一組");
assert.equal(stamps[0], "20261223v140");
assert.ok(index.includes('entry-version" aria-hidden="true">v1.4.0<'));
assert.ok(index.includes('<meta http-equiv="Cache-Control" content="no-cache">'));

console.log("update-prompt.test.mjs OK");
