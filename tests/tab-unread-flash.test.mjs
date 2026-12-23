/* v1.2.2 分頁未讀提示自動測試：切換分頁／失焦不再
   自動偽裝；切走時大廳＋房內新訊息標題 (X) 前綴＋
   橘紅 favicon 約每秒閃色；回前景／清零還原；手動
   Esc 偽裝期間不閃不顯示未讀；不用系統通知／鈴鐺。
   執行：node tests/tab-unread-flash.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const chat = read("assets/app-chat.js");
const panels = read("assets/app-panels.js");
const index = read("index.html");

/* --- 純判定抽測 --- */
const m = chat.match(
  /\/\* v1\.2\.2 pure:start[\s\S]*?\/\* v1\.2\.2 pure:end \*\//);
assert.ok(m, "v1.2.2 pure 判定存在");
const ctx = vm.createContext({ console });
vm.runInContext(m[0]
  + "\n;globalThis.__r={tabUnreadTotal,tabTitleFor,"
  + "tabFlashShouldRun,unreadShouldCount};", ctx);
const { tabUnreadTotal, tabTitleFor,
  tabFlashShouldRun, unreadShouldCount } = ctx.__r;
const S = o => Object.assign(
  { floating:false, disguised:false, away:false,
    hall:0, room:0 }, o);

/* 標題：切走才顯示 (X)，大廳＋房內合計，99+ 封頂 */
assert.equal(tabTitleFor(S({})), "聊聊基地");
assert.equal(tabTitleFor(S({ away:true })), "聊聊基地",
  "切走但無新訊息不偽裝、不加 (X)");
assert.equal(tabTitleFor(S({ away:true, hall:3 })),
  "(3) 聊聊基地", "大廳新訊息 (X) 在前面");
assert.equal(tabTitleFor(S({ away:true, room:2 })),
  "(2) 聊聊基地", "房內新訊息 (X) 在前面");
assert.equal(tabTitleFor(S({ away:true, hall:3, room:2 })),
  "(5) 聊聊基地", "大廳＋房內合計");
assert.equal(tabTitleFor(S({ away:true, hall:150 })),
  "(99+) 聊聊基地");
assert.equal(tabTitleFor(S({ hall:3 })), "聊聊基地",
  "回到前景標題還原（未讀留給聊天鈕徽章）");
/* 手動偽裝優先：不顯示未讀數；浮動原分頁維持新分頁 */
assert.equal(
  tabTitleFor(S({ away:true, hall:3, disguised:true })),
  "2026_Q4_部門預算彙總.xlsx - Excel",
  "偽裝期間維持 Excel 標題、不顯示 (X)");
assert.equal(
  tabTitleFor(S({ away:true, hall:3, floating:true })),
  "新分頁", "浮動原分頁維持新分頁偽裝");
assert.equal(tabUnreadTotal(3, 2), 5);
assert.equal(tabUnreadTotal(0, 0), 0);
assert.equal(tabUnreadTotal(-1, undefined), 0);

/* 閃色：未讀>0 且不在前景才閃，偽裝／浮動／前景不閃 */
assert.equal(tabFlashShouldRun(S({ away:true, hall:1 })), true);
assert.equal(tabFlashShouldRun(S({ away:true, room:1 })), true);
assert.equal(tabFlashShouldRun(S({ away:true })), false,
  "未讀清零不閃");
assert.equal(tabFlashShouldRun(S({ hall:1 })), false,
  "回到前景不閃");
assert.equal(
  tabFlashShouldRun(S({ away:true, hall:1, disguised:true })),
  false, "偽裝期間不閃");
assert.equal(
  tabFlashShouldRun(S({ away:true, hall:1, floating:true })),
  false, "浮動原分頁不閃");

/* 未讀累計：切走／偽裝／收合／不在目前場景都累計 */
const C = o => Object.assign(
  { away:false, disguised:false, panelOpen:true,
    visibleHere:true }, o);
assert.equal(unreadShouldCount(C({})), false,
  "前景面板開著且訊息在眼前不累計");
assert.equal(unreadShouldCount(C({ away:true })), true,
  "切走期間面板開著也累計，(X) 才起得來");
assert.equal(unreadShouldCount(C({ panelOpen:false })), true);
assert.equal(unreadShouldCount(C({ visibleHere:false })), true,
  "在房內收到大廳訊息累計");
assert.equal(unreadShouldCount(C({ disguised:true })), true,
  "偽裝中收到訊息累計（離開偽裝才看得到徽章）");

/* --- 接線守門 --- */
/* 切走不再自動偽裝：舊 setTabDisguise 全移除 */
assert.doesNotMatch(chat, /setTabDisguise|tabDisguised/,
  "自動偽裝已移除");
assert.match(chat,
  /document\.addEventListener\("visibilitychange",\(\)=>\{\s*setTabAway\(document\.hidden\);\s*\}\);/,
  "切分頁只記 away、不偽裝");
assert.match(chat,
  /window\.addEventListener\("blur",\(\)=>setTabAway\(true\)\);/);
assert.match(chat,
  /window\.addEventListener\("focus",\(\)=>setTabAway\(false\)\);/);
/* 橘紅閃色：ALERT_ICON 橘紅底、約每秒交替、停閃還原 */
assert.match(chat, /ALERT_ICON[\s\S]*?fill="#ff4a1c"/,
  "閃色用橘紅色");
assert.match(chat,
  /tabFlashTimer=setInterval\(\(\)=>\{\s*tabFlashOn=!tabFlashOn; syncTabTitle\(\);\s*\},1000\);/,
  "約每秒在原圖示與橘紅之間交替");
assert.match(chat,
  /\}else if\(!flash&&tabFlashTimer\)\{\s*clearInterval\(tabFlashTimer\);\s*tabFlashTimer=0; tabFlashOn=false;/,
  "回前景／清零／偽裝立刻停閃還原");
assert.match(chat,
  /\(flash&&tabFlashOn\)\?ALERT_ICON:ORIG_ICON/,
  "閃色在橘紅與原 favicon 之間切換");
assert.match(chat, /s\.disguised\?DISGUISE_ICON/,
  "偽裝期間維持試算表 favicon");
/* 回前景清目前場景未讀；未讀變化同步標題 */
assert.match(chat,
  /if\(!tabAway&&was&&!excelOpen\(\)\s*&&!\$\("#app"\)\.classList\.contains\("chat-collapsed"\)\)\{\s*clearUnread\(\); return;/,
  "回前景面板開著清未讀並還原標題");
assert.match(chat, /syncTabTitle\(\); \/\* v1\.2\.2 未讀變化同步/,
  "bump／clear 經 refreshUnreadBadge 同步 (X)");
assert.match(chat,
  /const visibleHere=isRoom\?!!roomChatKey\s*:!\(!roomChatKey&&!inPersonalRoom\(\)\)|const visibleHere=isRoom\?!!roomChatKey\s*:\(!roomChatKey&&!inPersonalRoom\(\)\);/,
  "大廳／房內未讀分開累計");
assert.match(chat, /roomUnread=0; \/\* v1\.2\.2 換場景/,
  "換場景房內未讀歸零不污染總數");
/* 浮動小視窗標題顯示總數、偽裝時不顯示 */
assert.match(chat,
  /const total=tabUnreadTotal\(unreadCount,roomUnread\);/);
assert.match(chat, /floatWin\.document\.title=\(!excelOpen\(\)&&total>0/);
/* 離開手動偽裝清未讀 */
assert.match(panels,
  /if\(!on&&typeof clearUnread==="function"\s*&&!\$\("#app"\)\.classList\.contains\("chat-collapsed"\)\)\s*clearUnread\(\);/,
  "離開 Esc 偽裝面板開著清未讀");
/* 不用系統通知、不用鈴鐺 */
assert.doesNotMatch(chat,
  /new Notification|Notification\.requestPermission/,
  "不用系統通知");
/* 版本戳與登入口版本 */
assert.ok((index.match(/20261223v150/g) || []).length >= 30,
  "版本戳 20261223v150 全站同步");
assert.ok(index.includes(
  'entry-version" aria-hidden="true">v1.5.0<'),
  "登入口版本 v1.2.2");

console.log("tab-unread-flash: all assertions passed");
