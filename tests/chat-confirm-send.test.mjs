/* s152／s153 帳號脫鉤／假送出修復回歸測試：
   - 大廳聊天／貼圖先寫資料庫成功才顯示與跳泡泡
   - 送出失敗文字留在輸入框
   - 通行證自癒：採用別分頁已續期的 token、不重用舊
     refresh token；加入頻道與讀寫前先確保新鮮
   - 歷史讀到空清單先驗身分，不跳歡迎假裝沒事
   - 回前景 wakeHeal 補載／重連
   執行：node tests/chat-confirm-send.test.mjs */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = p => readFileSync(new URL(p, root), "utf8");
const chat = read("assets/app-chat.js");
const net = read("assets/app-net.js");
const core = read("assets/app-core.js");
const index = read("index.html");
const auth = read("assets/app-auth.js");

/* --- 確認制送出：insertMsg 在 addMsg 之前且 await --- */
const sendChatBody = chat.slice(chat.indexOf("async function sendChat"),
  chat.indexOf('$("#composer")'));
assert.ok(sendChatBody.indexOf("await Net.insertMsg")
  < sendChatBody.indexOf('addMsg("me"'),
  "大廳聊天寫入成功才畫訊息");
assert.match(sendChatBody, /if\(!ok\) return false;/,
  "寫入失敗不顯示、不假送出");
assert.match(chat, /if\(await sendChat\(text\)\)\{/,
  "composer 等確認才清輸入框");
assert.match(chat, /if\(inp\.value===text\) inp\.value="";/,
  "送出期間打的新文字不被清掉");
const sendStickerBody = chat.slice(
  chat.indexOf("async function sendSticker"),
  chat.indexOf("function setStickerOpen"));
assert.ok(sendStickerBody.indexOf("await Net.insertMsg")
  < sendStickerBody.indexOf('addMsg("me"'),
  "大廳貼圖寫入成功才顯示");

/* --- insertMsg 回傳成敗、自癒重試、防重複 --- */
assert.match(net, /if\(e&&e\.code==="23505"\) return true;/,
  "msg_id 重複鍵當已送出");
assert.match(net, /await ensureFreshAuth\(true\)/,
  "寫入被拒先真續期重試");
assert.match(net, /rescueAuthBinding\(true\)/,
  "續期救不回就自動重新綁定再重試");
assert.match(net, /錯誤代碼/,
  "最終失敗提示附錯誤代碼方便判斷");
assert.match(net, /文字還在輸入框/,
  "失敗提示誠實說明沒有送出");
assert.doesNotMatch(net, /insertWarned=true/,
  "不再一輩子只提示一次");

/* --- 通行證自癒 --- */
assert.match(core, /async function ensureFreshAuth\(force\)/);
assert.match(core, /saved\.refresh_token!==authSession\.refresh_token/,
  "採用別分頁已續期的 token，不重用舊 refresh token");
assert.match(core, /client\.auth\.refreshSession\(\)/,
  "s153 真續期：getSession 只在已過期時才續、force 回舊 token");
assert.doesNotMatch(core, /authTokenFresh\(\)\n?\s*\|\|!!authSession\.access_token/,
  "不再把舊 token 當自癒成功");
assert.match(core, /authHealing/,
  "自癒中暫緩 SIGNED_OUT 踢回入口，救援才有機會");
assert.match(auth, /async function rescueAuthBinding\(force\)/,
  "自動重新綁定救援存在");
assert.match(auth, /memberAuth\(\{action:"login",letter,pin\}\)/,
  "救援用記憶體身分證重跑 login 重新綁定核准");
assert.match(auth, /elapsed<15000&&!force/,
  "救援冷卻防狂打登入觸發鎖定");
/* --- s154：42501 救援鏈斷點 --- */
assert.match(auth, /await fetchMyPinFromCloud\(\)/,
  "自動登入數字不在記憶體時救援前先等雲端取回");
assert.match(net, /rescueAuthBinding\(true\)/,
  "送出最後一段強制救援，繞過冷卻成功快取不空轉");
assert.match(auth, /async function myBindingOk\(\)/,
  "向後端驗綁定對得上才算救回，不假成功");
assert.match(auth, /binding_mismatch/,
  "救援登入成功但綁定對不上不算成功");
assert.match(auth, /bad_pin\|locked\|admin_locked/,
  "憑證錯誤／鎖定類救援失敗不重打，避免觸發鎖定");
assert.match(net, /myBindingOk\(\)\.catch\(\(\)=>null\)===false/,
  "三段救援失敗先確認綁定真的對不上才回登入口");
assert.match(net, /登入綁定失效，訊息沒有送出/,
  "綁定救不回誠實回登入口手動重綁，不留殭屍狀態");
assert.match(net, /if\(attempt>0\) loadHistory\(true\)/,
  "經救援送出成功後補載空白歷史");
const panels = read("assets/app-panels.js");
assert.match(panels, /function sessionExpired\(msg\)/,
  "回登入口可帶自訂說明（文字還在輸入框）");
assert.ok((net.match(/await ensureFreshAuth\(false\)/g) || []).length >= 3,
  "大廳頻道／房頻道／讀歷史前都先自癒");

/* --- 歷史空清單先驗身分 --- */
assert.match(net, /myBindingOk\(\)\.catch/,
  "空清單向後端確認身分（s155 走 get_my_member）");
assert.match(net, /登入狀態異常，聊天紀錄讀不到/,
  "身分異常誠實提示，不跳歡迎假裝沒事");

/* --- s155：送出前確保是綁定帳號 session ---
   診斷一 4 帳號綁定核准全正常、診斷三函數政策單一
   版本，42501 來自前端 session 身分不對；且診斷三
   實測 my_member_letter 沒給 authenticated EXECUTE，
   舊驗證永遠 42501 空轉。 */
assert.doesNotMatch(auth + net, /rpc\("my_member_letter"/,
  "不再呼叫沒給 authenticated 權限的 my_member_letter");
assert.match(auth, /rpc\("get_my_member",\{\},true\)/,
  "綁定驗證改走有 EXECUTE 權限的 get_my_member");
assert.match(auth, /async function ensureBoundSessionForSend\(\)/,
  "送出前身分閘門存在");
assert.match(net, /ensureBoundSessionForSend\(\)/,
  "insert 前先過身分閘門，驗過才送");
assert.match(net, /登入身分對不上，訊息沒有送出/,
  "閘門驗不過誠實回登入口，不先送被拒跳 42501");
assert.match(core, /function sessionLetter\(session\)/,
  "session 帳號信箱核對（member-<英文>@example.com）");
assert.match(core, /applyAuthSession\(session,expectLetter\)/,
  "登入裝 session 核對是綁定帳號才算成功");
assert.match(auth, /applyAuthSession\(r\.session,m\[1\]\)/,
  "手動登入核對身分證英文");
assert.match(auth, /applyAuthSession\(r\.session,letter\)/,
  "救援登入核對身分證英文");
assert.match(core, /authSessionWrongAccount\(\)/,
  "新鮮但別人的 session 不算自癒成功");
assert.match(core, /const sl=sessionLetter\(session\);/,
  "存下登入不混入別帳號 token（letter 與 token 同人）");
assert.match(auth, /async function currentAccessToken\(\)/,
  "RPC 只用 client 目前 session，不退回舊 token 殘值");
assert.match(auth, /r\.letter===letter/,
  "my_pin 回傳英文對不上不收別人的數字");
assert.match(auth, /sessionLetter\(data\.session\)!==saved\.letter/,
  "自動登入存下紀錄 letter 與 token 不同人不進大廳");

/* --- 回前景自癒 --- */
assert.match(net, /async function wakeHeal\(\)/);
assert.match(net, /Net\.wakeHeal\(\)/,
  "visibility／focus／pageshow 回前景觸發自癒");
assert.match(net, /loadHistory\(true\)/,
  "回前景補載漏掉的歷史");

/* --- s156 歷史載入與連線標籤 --- */
assert.match(net, /presentIds/,
  "去重清單以畫面上現有訊息重建，登出重登歷史畫得回來");
assert.match(net, /seenMsgIds\.clear\(\)/,
  "斷線清去重清單");
assert.match(net, /historyPendingForce/,
  "載入中補載要求排隊不丟棄");
assert.match(net, /authOk===null/,
  "空清單問不到身分不當真的沒訊息");
const ui = read("assets/app-ui.js");
assert.match(ui, /connected:\{dot:"conn-green",text:""\}/,
  "已連線不顯示連線中標籤");
assert.match(read("assets/app-chat.css"),
  /data-conn="connected"\] \.conn-txt\{display:none\}/,
  "已連線標籤隱藏");

/* --- 版本戳 --- */
assert.match(index, /20261223v121/);
assert.doesNotMatch(index, /20261221s154/);
assert.doesNotMatch(index, /20261221s153/);

console.log("chat-confirm-send: all passed");
