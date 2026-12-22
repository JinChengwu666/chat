/* 聊聊基地 — app-core.js（由 index.html 拆出，載入順序見 index.html，勿調換） */
"use strict";
/* ================= CONFIG（上線前改這裡） =================
   入口只有兩種方式：身分證登入／申請身分證，所有人都要有
     身分證，暱稱／造型／狀態都存資料庫。後端見 members-setup.sql。
   通關密語只在後端驗證（members-setup.sql 的 v_pass_hash），
     前端不放密語也不放雜湊，避免被離線猜測。要換密語：
     算出新密語的 SHA-256（小寫 hex）換掉 SQL 裡的
     v_pass_hash 並重跑，再把新密語告訴要進來的人
     （不要寫在網頁畫面上）。
   supabase.url / anonKey：Supabase 專案的 Project URL 與
     publishable key（公開金鑰，可以放在前端；secret /
     service_role key 絕對不要放進來）。兩格都填 = 真人連線
     模式：Presence 在線名單／狀態／造型、Broadcast 同步
     位置朝向／聊天泡泡／貼圖／表情／ZXCV 互動／抓放／
     跟隨目標、messages 表存聊天紀錄與狀態通知（最近 100 則）。
     任一空白 = 本機 demo 模式（假人物陪聊，不連任何後端）。
   資安升級後：登入／申請只經 Edge Function「member-auth」
     驗證身分證、拿到 Auth session（通行證），聊天紀錄與
     私有即時頻道只放行已核准會員，沒登入的人拿公開金鑰
     讀不到；沒有通行證就進不了大廳，也沒有舊路徑可退。
     通關密語送出申請時由後端驗證（並計入猜錯鎖定），
     前端不作任何預檢。鎖定步驟見 assets/README.md。 */
const CONFIG = {
  supabase: { url: "https://yogskwovfuusroplggvu.supabase.co", anonKey: "sb_publishable_xRA5hK_54psAMuk8m0j8pA_Wn_CowNs" },
};
const ONLINE = !!(CONFIG.supabase.url && CONFIG.supabase.anonKey);
/* ================= 色盤（s78 定版） =================
   全站唯一色源：角色（生物／表情）、物件（特效／
   貼圖底／狀態／圖示）、背景（場景外深色底／窗外
   粒子／燈火光暈／介面底色）一律引用這裡，不再
   各自寫死色碼。明暗階用 palMix（兩色混）／
   palShade（同色加深加亮）／palAlpha（同色透明）
   衍生，不新增色票；鮮豔明亮、不螢光、不灰暗。
   CSS 端 --pal-* 由這裡寫入（app-base.css 同名
   變數只是首繪與浮動小視窗的 fallback，值一致）。
   之後開發新生物／物件／背景先從這裡挑色；要加
   新色，先加進 PALETTE 再引用。偽裝畫面（Excel／
   Google 新分頁）為擬真不套色盤。
   筆畫與光影規則（s83）：描邊用深棕色、清楚
   看得見筆畫（app-pixel.js crInk／crStroke，
   不純黑）；表面無網格乾淨色階＋色階筆觸＋
   像素光影，左上高光、
   右下色階陰影，疊四季光線色與家具同光源
   （crLight／crGrad／crPixelShade），像素密度
   與家具一致、高清不模糊。
   陰影規則（s78）：角色與物件的陰影用自身主色
   加深半透明（palShadow），不純黑、不灰；場景內
   再疊當季光線色（app-pixel.js pxShadowColor：
   夏日暖黃、夏夜暖棕、冬日冷白、冬夜冷藍），與
   家具陰影同光源和諧。像素呈現高清不模糊，
   陰影邊緣銳利、只留極小模糊。 */
const PALETTE=Object.freeze({
  warmWood:"#C68B4E",     /* 暖木 */
  deepWood:"#8B5A2B",     /* 深木 */
  tealSofa:"#2A9D8F",     /* 青沙發 */
  redCarpet:"#B23A48",    /* 紅毯 */
  cream:"#F1E3C6",        /* 奶油 */
  warmYellow:"#F4C95D",   /* 暖黃 */
  curtainBlue:"#3A7CA5",  /* 窗簾青 */
  snowWhite:"#EAF6FF",    /* 雪白 */
  peachPink:"#F2A0A8",    /* 粉桃 */
  mint:"#8FD0B2",         /* 薄荷 */
  skyBlue:"#7FB3D5",      /* 天空藍 */
  lavender:"#B8A9D9",     /* 薰衣草 */
  lemonYellow:"#F7DC6F",  /* 檸檬黃 */
  coralOrange:"#F1948A",  /* 珊瑚橘 */
  milkTeaBrown:"#C9A27E", /* 奶茶棕 */
  roseRed:"#D98880",      /* 玫瑰紅 */
  lakeTeal:"#76D7C4",     /* 湖水青 */
});
function palRGB(hex){
  const n=parseInt(String(hex).slice(1),16);
  return [n>>16&255,n>>8&255,n&255];
}
function palHex(r,g,b){
  return "#"+[r,g,b].map(v=>Math.max(0,
    Math.min(255,Math.round(v)))
    .toString(16).padStart(2,"0")).join("");
}
function palMix(a,b,t){
  const A=palRGB(a),B=palRGB(b);
  return palHex(A[0]+(B[0]-A[0])*t,
    A[1]+(B[1]-A[1])*t,A[2]+(B[2]-A[2])*t);
}
/* amt>0 往雪白加亮、amt<0 同色加深（色相不變，
   背景深色底與陰影用，不另開灰黑票） */
function palShade(hex,amt){
  return amt>=0?palMix(hex,PALETTE.snowWhite,amt)
    :palMix(hex,palHex(0,0,0),-amt);
}
function palAlpha(hex,a){
  const c=palRGB(hex);
  return "rgba("+c[0]+","+c[1]+","+c[2]+","+a+")";
}
/* 陰影色：自身主色加深半透明（色相跟著角色／物件
   走，例如青蛙薄荷綠陰影、企鵝窗簾青陰影），
   不純黑；之後新角色／新物件陰影一律走這裡 */
function palShadow(hex,a){
  return palAlpha(palShade(hex,-0.45),a);
}
/* CSS 變數同步：--pal-warm-wood 等，介面樣式引用
   變數，改色只改 PALETTE 一處 */
(function applyPalette(){
  const root=document.documentElement.style;
  for(const k in PALETTE)
    root.setProperty("--pal-"+k.replace(/[A-Z]/g,
      c=>"-"+c.toLowerCase()),PALETTE[k]);
})();
/* ================= 自製 SVG 圖示（s175） =================
   金幣／道具圖示不再用系統 emoji：公司電腦缺 emoji
   字型時會變方框（tofu）、每台電腦長相也不一致。
   全部改網站自帶的 SVG（48×48 座標、色盤色、深棕
   描邊），CSS .item-svg 以 1em 跟著所在位置字級縮放，
   每台電腦顯示完全一樣。後端目錄／背包傳回的舊
   emoji 字串只當對應鍵，永遠不直接畫到畫面上；
   不認識的一律用禮物盒，不把原始字串塞進 HTML。
   新增道具圖示：在 ITEM_ICON_SVG 加一筆、必要時在
   ITEM_ICON_ALIAS 加舊 emoji／id 對應。 */
const ITEM_ICON_SVG={
  /* 金幣：暖黃圓幣＋內圈＋四芒星 */
  coin:'<circle cx="24" cy="24" r="19" fill="#F4C95D" stroke="#8B5A2B" stroke-width="3"/>'
    +'<circle cx="24" cy="24" r="13.5" fill="#F7DC6F" stroke="#C68B4E" stroke-width="2.5"/>'
    +'<path d="M24 15.5 L26.2 21.8 L32.5 24 L26.2 26.2 L24 32.5 L21.8 26.2 L15.5 24 L21.8 21.8 Z" fill="#C68B4E"/>'
    +'<ellipse cx="17" cy="14.5" rx="4.5" ry="2.6" fill="#FFF6DC" opacity=".85" transform="rotate(-32 17 14.5)"/>',
  /* 史萊姆召喚券：票券＋齒孔線＋史萊姆剪影 */
  ticket:'<path d="M6 14 a4 4 0 0 1 4-4 h28 a4 4 0 0 1 4 4 v5 a5 5 0 0 0 0 10 v5 a4 4 0 0 1-4 4 H10 a4 4 0 0 1-4-4 v-5 a5 5 0 0 0 0-10 Z" fill="#F2A0A8" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<line x1="33" y1="12" x2="33" y2="36" stroke="#FFF6DC" stroke-width="2.5" stroke-dasharray="3.5 4" stroke-linecap="round"/>'
    +'<path d="M19.5 13.5 C19.5 13.5 11.5 22 11.5 27 a8 7 0 0 0 16 0 C27.5 22 19.5 13.5 19.5 13.5 Z" fill="#7FB3D5" stroke="#8B5A2B" stroke-width="2.5" stroke-linejoin="round"/>'
    +'<circle cx="16.6" cy="27.5" r="1.5" fill="#4A3220"/><circle cx="22.4" cy="27.5" r="1.5" fill="#4A3220"/>'
    +'<path d="M37.5 19.5 l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1 Z" fill="#F7DC6F"/>',
  /* 小型金幣罐：陶罐＋蓋子＋肚子金幣紋 */
  jar:'<path d="M17 8 h14 l-1.6 5 H18.6 Z" fill="#C68B4E" stroke="#8B5A2B" stroke-width="2.8" stroke-linejoin="round"/>'
    +'<path d="M18.6 13 C13 16.5 10.5 21 10.5 27 a13.5 12.5 0 0 0 27 0 C37.5 21 35 16.5 29.4 13 Z" fill="#D98880" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<path d="M13.5 21.5 q10.5 4 21 0" fill="none" stroke="#B23A48" stroke-width="2.6" stroke-linecap="round"/>'
    +'<circle cx="24" cy="30" r="6" fill="#F4C95D" stroke="#8B5A2B" stroke-width="2.4"/>'
    +'<path d="M24 26.4 l1.1 2.5 2.5 1.1-2.5 1.1L24 33.6l-1.1-2.5-2.5-1.1 2.5-1.1 Z" fill="#C68B4E"/>'
    +'<ellipse cx="16.5" cy="25" rx="2.2" ry="4.6" fill="#FFF6DC" opacity=".55" transform="rotate(14 16.5 25)"/>',
  /* 禮物盒：不認識的道具圖示 fallback */
  gift:'<rect x="9" y="19" width="30" height="8" rx="2" fill="#B23A48" stroke="#8B5A2B" stroke-width="3"/>'
    +'<path d="M12 27 v12 a3 3 0 0 0 3 3 h18 a3 3 0 0 0 3-3 V27 Z" fill="#F1948A" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<rect x="21" y="19" width="6" height="23" fill="#F4C95D"/>'
    +'<path d="M24 19 C18 19 13.5 15.5 14.5 11 C15.4 7 21 7.5 24 13 C27 7.5 32.6 7 33.5 11 C34.5 15.5 30 19 24 19 Z" fill="#F7DC6F" stroke="#8B5A2B" stroke-width="2.6" stroke-linejoin="round"/>',
  /* 後台目錄造型小圖示（11–20） */
  moon:'<path d="M33 6 A19 19 0 1 0 42 33 A15 15 0 0 1 33 6 Z" fill="#F7DC6F" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<path d="M35 10 l1.2 3 3 1.2-3 1.2L35 18.4l-1.2-3-3-1.2 3-1.2 Z" fill="#F4C95D"/>',
  sun:'<g stroke="#C68B4E" stroke-width="3.4" stroke-linecap="round">'
    +'<line x1="24" y1="4" x2="24" y2="10"/><line x1="24" y1="38" x2="24" y2="44"/>'
    +'<line x1="4" y1="24" x2="10" y2="24"/><line x1="38" y1="24" x2="44" y2="24"/>'
    +'<line x1="9.9" y1="9.9" x2="14.1" y2="14.1"/><line x1="33.9" y1="33.9" x2="38.1" y2="38.1"/>'
    +'<line x1="38.1" y1="9.9" x2="33.9" y2="14.1"/><line x1="14.1" y1="33.9" x2="9.9" y2="38.1"/></g>'
    +'<circle cx="24" cy="24" r="11" fill="#F4C95D" stroke="#8B5A2B" stroke-width="3"/>'
    +'<circle cx="20.5" cy="23" r="1.6" fill="#4A3220"/><circle cx="27.5" cy="23" r="1.6" fill="#4A3220"/>'
    +'<path d="M20.5 27.5 q3.5 3 7 0" fill="none" stroke="#8B5A2B" stroke-width="2.2" stroke-linecap="round"/>',
  sakura:'<g fill="#F2A0A8" stroke="#8B5A2B" stroke-width="2.4">'
    +'<ellipse cx="24" cy="13" rx="6" ry="8.5"/>'
    +'<ellipse cx="24" cy="13" rx="6" ry="8.5" transform="rotate(72 24 24)"/>'
    +'<ellipse cx="24" cy="13" rx="6" ry="8.5" transform="rotate(144 24 24)"/>'
    +'<ellipse cx="24" cy="13" rx="6" ry="8.5" transform="rotate(216 24 24)"/>'
    +'<ellipse cx="24" cy="13" rx="6" ry="8.5" transform="rotate(288 24 24)"/></g>'
    +'<circle cx="24" cy="24" r="4.6" fill="#F7DC6F" stroke="#8B5A2B" stroke-width="2.2"/>',
  snow:'<g stroke="#7FB3D5" stroke-width="3.6" stroke-linecap="round">'
    +'<line x1="24" y1="5" x2="24" y2="43"/><line x1="7.5" y1="14.5" x2="40.5" y2="33.5"/>'
    +'<line x1="40.5" y1="14.5" x2="7.5" y2="33.5"/></g>'
    +'<g stroke="#7FB3D5" stroke-width="3" stroke-linecap="round" fill="none">'
    +'<path d="M17.5 10.5 L24 16 L30.5 10.5"/><path d="M17.5 37.5 L24 32 L30.5 37.5"/>'
    +'<path d="M10 22 L17.5 24.5 L15 31.5"/><path d="M38 26 L30.5 23.5 L33 16.5"/>'
    +'<path d="M38 22 L30.5 24.5 L33 31.5"/><path d="M10 26 L17.5 23.5 L15 16.5"/></g>'
    +'<circle cx="24" cy="24" r="3.4" fill="#EAF6FF" stroke="#7FB3D5" stroke-width="2.2"/>',
  rainbow:'<path d="M7 38 a17 17 0 0 1 34 0" fill="none" stroke="#B23A48" stroke-width="5.5"/>'
    +'<path d="M12.5 38 a11.5 11.5 0 0 1 23 0" fill="none" stroke="#F4C95D" stroke-width="5.5"/>'
    +'<path d="M18 38 a6 6 0 0 1 12 0" fill="none" stroke="#2A9D8F" stroke-width="5.5"/>'
    +'<ellipse cx="9" cy="39" rx="7" ry="4.6" fill="#EAF6FF" stroke="#8B5A2B" stroke-width="2.4"/>'
    +'<ellipse cx="39" cy="39" rx="7" ry="4.6" fill="#EAF6FF" stroke="#8B5A2B" stroke-width="2.4"/>',
  crystal:'<circle cx="24" cy="26" r="16" fill="#B8A9D9" stroke="#8B5A2B" stroke-width="3"/>'
    +'<ellipse cx="18" cy="19" rx="5.5" ry="3.4" fill="#EAF6FF" opacity=".8" transform="rotate(-30 18 19)"/>'
    +'<path d="M33 12 l1.3 3.2 3.2 1.3-3.2 1.3L33 21l-1.3-3.2-3.2-1.3 3.2-1.3 Z" fill="#F7DC6F"/>'
    +'<path d="M13 42 h22 l-3 4 H16 Z" fill="#C68B4E" stroke="#8B5A2B" stroke-width="2.6" stroke-linejoin="round"/>',
  magma:'<path d="M14 42 L21 16 h6 L34 42 Z" fill="#8B5A2B" stroke="#5C3A1A" stroke-width="3" stroke-linejoin="round"/>'
    +'<path d="M20 16 q4 5 8 0 l1.8 7 q-3-2.4-5.8 1 q-2.8-3.4-5.8-1 Z" fill="#F1948A"/>'
    +'<circle cx="18" cy="9" r="3" fill="#F1948A"/><circle cx="27" cy="6" r="2.4" fill="#F4C95D"/>'
    +'<circle cx="33" cy="11" r="2" fill="#F1948A"/>',
  steel:'<path d="M24 5 l3.4 6.2 6.9-1.8 1 7 6.7 2.4-3 6.4 4.6 5.4-6 3.8.6 7.1-7.1-.9L24 46l-3.4-6.2-6.9 1.8-1-7L6 32l3-6.4L4.4 20.2l6-3.8-.6-7.1 7.1.9Z" fill="#B9C6CC" stroke="#8B5A2B" stroke-width="2.6" stroke-linejoin="round" transform="translate(0 -1) scale(.96) translate(1 1)"/>'
    +'<circle cx="24" cy="24" r="7" fill="#EAF6FF" stroke="#8B5A2B" stroke-width="2.8"/>',
  pearl:'<path d="M24 8 C13 8 6 17 6 27 c0 8 6 13 12 13 l6-14 6 14 c6 0 12-5 12-13 C42 17 35 8 24 8 Z" fill="#F2A0A8" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<circle cx="24" cy="29" r="8" fill="#FFF6DC" stroke="#C68B4E" stroke-width="2.6"/>'
    +'<ellipse cx="21" cy="25.5" rx="2.8" ry="1.8" fill="#FFFFFF" transform="rotate(-28 21 25.5)"/>',
  ruby:'<path d="M14 9 h20 l7 11 L24 42 L7 20 Z" fill="#B23A48" stroke="#8B5A2B" stroke-width="3" stroke-linejoin="round"/>'
    +'<path d="M7 20 h34 M14 9 l6 11 4-11 4 11 6-11 M20 20 l4 22 4-22" fill="none" stroke="#F2A0A8" stroke-width="2.2" stroke-linejoin="round"/>'
    +'<ellipse cx="17" cy="14.5" rx="3" ry="1.8" fill="#FFF6DC" opacity=".85" transform="rotate(-24 17 14.5)"/>',
};
/* 舊 emoji／道具 id → 圖示鍵（後端目錄與背包資料
   存的還是舊 emoji，前端只拿來對應、不直接顯示） */
const ITEM_ICON_ALIAS={
  "coin":"coin","summon-ticket":"ticket",
  "coin-jar-small":"jar","gift":"gift",
  "\u{1FA99}":"coin","\u{1F39F}":"ticket",
  "\u{1F3FA}":"jar","\u{1F381}":"gift",
  "\u{1F319}":"moon","☀":"sun","\u{1F338}":"sakura",
  "❄":"snow","\u{1F308}":"rainbow","\u{1F52E}":"crystal",
  "\u{1F30B}":"magma","⚙":"steel","\u{1F9AA}":"pearl",
  "♦":"ruby",
  "moon":"moon","sun":"sun","sakura":"sakura",
  "snow":"snow","rainbow":"rainbow","crystal":"crystal",
  "magma":"magma","steel":"steel","pearl":"pearl",
  "ruby":"ruby","ticket":"ticket","jar":"jar",
};
function itemIconSvg(key){
  const k=ITEM_ICON_ALIAS[String(key==null?"":key)
    .replace(/️/g,"").trim()]||"gift";
  return '<svg class="item-svg" viewBox="0 0 48 48"'
    +' aria-hidden="true" focusable="false">'
    +ITEM_ICON_SVG[k]+"</svg>";
}
let Net = null; /* Supabase 即時連線模組，定義在下方，ONLINE 時啟用 */
const BackendAdapter = {
  mode: ONLINE ? "supabase" : "local-simulation",
  client:null,
  async connect(){ if(ONLINE&&Net) return Net.connect(); return null; },
  send(){}, onMessage(){}, presence(){}
};
/* Lazy module loader: heavy optional modules load after entering the lobby,
   so the first screen stays fast. All files are local (assets/), no CDN. */
const _moduleCache={};
function loadModule(src){
  if(_moduleCache[src]) return _moduleCache[src];
  _moduleCache[src]=new Promise(resolve=>{
    const s=document.createElement("script"); s.src=src;
    s.onload=()=>resolve(true); s.onerror=()=>resolve(false);
    document.head.appendChild(s);
  });
  return _moduleCache[src];
}
const MODULES={ gsap:"bundled", lucide:"bundled", confetti:"bundled",
  tone:"lazy", nipplejs:"lazy", supabase:"packaged (loads only when configured)" };

/* ---- Supabase client（全站共用一個，含 Auth session）----
   4 個數字存雲端但加密（members.pin_cipher，member-auth
   以伺服器金鑰 AES-GCM 加密，見 assets/pin-cloud.sql），
   本機不存明碼：登入後經 member-auth 解密取回、只放
   記憶體供個人資料卡整組顯示，不進 presence/broadcast/
   聊天訊息。登入狀態（通行證
   access/refresh token＋暱稱／造型／狀態快照）依「記住我」
   存兩個地方之一，重新整理／強制更新都直接回
   原所在房間（大廳／個人房／參觀房）、
   背景驗證通行證，不出現跳轉頁面：
   勾記住我 → localStorage，關閉瀏覽器後下次開啟還在；
   沒勾 → sessionStorage，只限同一個分頁，關閉分頁／
   瀏覽器就清除，下次開啟要重新登入。
   登出／通行證失效時兩種都清掉；被同身分證的新登入
   踢下線時保留贏家的記住我（見 clearSavedLoginForKick）。
   authSession 是 member-auth 函數發的通行證。 */
let sbClient=null, sbClientPromise=null, authSession=null;
let authHealing=false; /* s153 自癒中暫緩 SIGNED_OUT 踢回入口 */
const REMEMBER_KEY="lobby_remember"; /* localStorage：記住我 */
const SESSION_KEY="lobby_session";   /* sessionStorage：同分頁 */
let savedLoginStore=null; /* "local" | "session" | null：這次登入存哪 */
function savedLoginStorage(kind){
  return kind==="session"?sessionStorage:localStorage;
}
function validPin(pin){ return /^[0-9]{4}$/.test(pin||"")?pin:null; }
function readSavedLoginFrom(kind){
  try{
    const key=kind==="session"?SESSION_KEY:REMEMBER_KEY;
    const v=JSON.parse(savedLoginStorage(kind).getItem(key)||"null");
    if(!(v&&v.refresh_token&&/^[A-Z]$/.test(v.letter||""))) return null;
    /* 舊版快照曾存 4 個數字明碼：數字已改加密存雲端，
       讀到就刪掉並寫回，本機不再留明碼 */
    if("pin" in v){ delete v.pin; writeSavedLogin(v,kind); }
    return Object.assign(v,{store:kind});
  }catch(e){ return null; }
}
/* 先看同分頁的（這個分頁自己的登入），再看記住我的 */
function readSavedLogin(){
  return readSavedLoginFrom("session")||readSavedLoginFrom("local");
}
/* 目前這次登入的那一份（續期／快照更新只動它，不碰另一種） */
function readCurrentSavedLogin(){
  return savedLoginStore?readSavedLoginFrom(savedLoginStore)
    :readSavedLogin();
}
function writeSavedLogin(v,kind){
  try{
    const key=kind==="session"?SESSION_KEY:REMEMBER_KEY;
    const data=Object.assign({},v); delete data.store;
    savedLoginStorage(kind).setItem(key,JSON.stringify(data));
  }catch(e){}
}
function clearSavedLogin(){
  savedLoginStore=null;
  try{ localStorage.removeItem(REMEMBER_KEY); }catch(e){}
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  clearTabClaim(); clearKickedFlag();
}
/* ---- 同一張身分證只能一處登入：分頁主張（claim）----
   每個分頁進大廳時主張一個登入時間 myIdentity.loginAt，
   後主張的踢掉先主張的（presence／kick 廣播／同瀏覽器
   storage 事件三路判定，見 app-net.js 與下方監聽）。
   主張時間來源：手動登入／申請用後端 server_time；
   自動登入（記住我）分兩種——
   * 同分頁重新整理／自動更新重載：sessionStorage 的
     分頁主張還在，沿用舊主張時間，不會把別處較新的
     登入踢下線（重載不是新登入）。
   * 新分頁／新裝置開啟（sessionStorage 是空的）：用
     get_my_member 的 server_time 當新主張，踢掉先前
     那個分頁。舊版自動登入沿用存下的舊 loginAt、兩邊
     一樣大誰都踢不掉誰，就是雙分頁能同時在線的 bug。
   複製分頁會連 sessionStorage 一起複製、主張時間相同，
   用 SESSION_ID（開頭是載入時間）決勝：較晚開的贏，
   兩邊算出同一個結果，不會互踢或雙留。 */
const TAB_CLAIM_KEY="lobby_tab_claim"; /* sessionStorage：本分頁主張 */
const KICKED_KEY="lobby_kicked";       /* sessionStorage：本分頁被踢 */
function readTabClaim(){
  try{
    const v=JSON.parse(sessionStorage.getItem(TAB_CLAIM_KEY)||"null");
    return (v&&/^[A-Z]$/.test(v.letter||"")&&v.claimAt>0)?v:null;
  }catch(e){ return null; }
}
function writeTabClaim(letter,at){
  try{ sessionStorage.setItem(TAB_CLAIM_KEY,
    JSON.stringify({letter,claimAt:at})); }catch(e){}
}
function clearTabClaim(){
  try{ sessionStorage.removeItem(TAB_CLAIM_KEY); }catch(e){}
}
function readKickedFlag(){
  try{
    const v=JSON.parse(sessionStorage.getItem(KICKED_KEY)||"null");
    return (v&&/^[A-Z]$/.test(v.letter||""))?v:null;
  }catch(e){ return null; }
}
function clearKickedFlag(){
  try{ sessionStorage.removeItem(KICKED_KEY); }catch(e){}
}
/* 對方的主張是否贏過我：主張時間較晚者贏；相同（複製
   分頁／同秒登入）比 SESSION_ID，較晚載入的贏。at 為
   null 是舊版 kick 廣播沒帶時間，視為新登入。 */
function claimWins(at,session){
  if(at==null) return true;
  const mine=myIdentity.loginAt||0;
  if(at!==mine) return at>mine;
  return !!session&&session>SESSION_ID;
}
/* 進大廳時把主張蓋進存下的登入（claimAt／claimSession）：
   同瀏覽器的舊分頁靠 storage 事件立刻知道被踢（背景
   分頁即時頻道被節流也擋不住），被踢方也靠它分辨
   localStorage 那份是贏家的、不可以清掉。主張比存下的
   舊（我是輸家、等著被踢）就不蓋，免得蓋掉贏家的章。 */
function stampSavedClaim(){
  if(myIdentity.kind!=="member") return;
  const cur=readCurrentSavedLogin();
  if(!cur||cur.letter!==myIdentity.letter) return;
  const at=myIdentity.loginAt||0;
  const prevAt=cur.claimAt||cur.loginAt||0;
  if(at<prevAt) return;
  if(at===prevAt&&cur.claimSession
     &&cur.claimSession>SESSION_ID) return;
  cur.claimAt=at; cur.claimSession=SESSION_ID; cur.loginAt=at;
  writeSavedLogin(cur,cur.store);
}
/* 被踢下線時清存下登入：同分頁那份（sessionStorage）
   一律清；localStorage 那份若已蓋上贏家的章就保留，
   贏家重新整理還能自動登入（舊版被踢方把贏家的
   記住我一起清掉，贏家一重新整理就被登出）。
   另外在同分頁留被踢旗標：被踢分頁重新整理／自動
   更新重載時停在登入口提示，不自動登入回去搶
   （手動登入成功會清旗標，並以新主張踢回對方）。 */
function clearSavedLoginForKick(){
  const letter=myIdentity.letter;
  try{ sessionStorage.removeItem(SESSION_KEY); }catch(e){}
  const cur=readSavedLoginFrom("local");
  const winnerSaved=cur&&cur.letter===letter&&cur.claimSession
    &&cur.claimSession!==SESSION_ID
    &&claimWins(cur.claimAt||cur.loginAt||0,cur.claimSession);
  if(!winnerSaved)
    try{ localStorage.removeItem(REMEMBER_KEY); }catch(e){}
  savedLoginStore=null;
  clearTabClaim();
  try{ sessionStorage.setItem(KICKED_KEY,
    JSON.stringify({letter,at:Date.now()})); }catch(e){}
}
/* 同瀏覽器另一分頁主張了同一張身分證（蓋章寫入
   localStorage）：這邊立刻下線，不等即時頻道。自己
   寫入不會觸發自己的 storage 事件；不同身分證的
   登入互不干擾。 */
window.addEventListener("storage",e=>{
  if(e.key!==REMEMBER_KEY||!e.newValue) return;
  if(!entered||myIdentity.kind!=="member") return;
  let v=null;
  try{ v=JSON.parse(e.newValue); }catch(_){ return; }
  if(!v||v.letter!==myIdentity.letter||!v.claimSession
     ||v.claimSession===SESSION_ID) return;
  if(claimWins(v.claimAt||v.loginAt||0,v.claimSession)
     &&typeof kickedOut==="function") kickedOut();
});
/* 背景驗證結束：拿掉 <head> 掛上的 class。成功時大廳
   本來就在畫面上、登入口已關閉，不會閃；失敗時呼叫端
   先把登入口打開再拿掉 class，登入口才露出來。 */
function endHallBoot(){
  if(window.__hallBootTimer){
    clearTimeout(window.__hallBootTimer);
    window.__hallBootTimer=null;
  }
  document.documentElement.classList.remove("hall-boot");
  /* 浮動中小視窗文件也有一份 hall-boot，一併拿掉，
     否則被踢回登入口時小視窗裡的登入口會被藏住 */
  if(typeof floatWin!=="undefined"&&floatWin&&!floatWin.closed){
    try{ floatWin.document.documentElement.classList.remove("hall-boot"); }
    catch(e){}
  }
}
/* 登入／申請成功：存通行證 + 資料快照（不含 4 個數字，
   數字加密存在雲端、登入後取回只放記憶體；
   登出／通行證失效時 clearSavedLogin 一併清除；被踢時
   走 clearSavedLoginForKick，保留贏家的記住我）。
   remember=true 存 localStorage，false 存 sessionStorage；
   另一種舊的清掉，同一時間只留一份。 */
function saveSavedLogin(profile,remember){
  if(!authSession||!authSession.refresh_token) return false;
  const kind=remember?"local":"session";
  writeSavedLogin({v:1,letter:profile.letter,
    nickname:profile.nickname||"",avatar:profile.avatar||{},
    coins:profile.coins||0,items:profile.items||[],
    /* s178：已買造型也進快照，自動登入首繪開圖鑑
       就正確，不等背景驗證（顯示快取，後端為準） */
    owned_slimes:Array.isArray(profile.owned_slimes)
      ?profile.owned_slimes:[],
    status:profile.status||"online",loginAt:profile.loginAt||0,
    access_token:authSession.access_token,
    refresh_token:authSession.refresh_token,
    expires_at:authSession.expires_at||0},kind);
  try{
    if(kind==="local") sessionStorage.removeItem(SESSION_KEY);
    else localStorage.removeItem(REMEMBER_KEY);
  }catch(e){}
  savedLoginStore=kind;
  return true;
}
/* s155 session 是哪個綁定帳號的：member-auth 發的
   通行證信箱固定 member-<英文>@example.com（診斷一
   確認綁定帳號信箱就是這個格式），以信箱為準、
   app_metadata 標記為輔。信箱不是這個格式＝不是
   綁定帳號的 session（別的帳號／殘留身分），回 null，
   不拿它送訊息。 */
function sessionLetter(session){
  const u=session&&session.user;
  if(!u) return null;
  const mail=/^member-([a-z])@example\.com$/i.exec(u.email||"");
  if(mail) return mail[1].toUpperCase();
  if(u.email) return null;
  const meta=String((u.app_metadata||{}).lobby_letter||"")
    .toUpperCase();
  return /^[A-Z]$/.test(meta)?meta:null;
}
/* 手上 session 明確是別張身分證綁定帳號的（畫面身分
   與通行證身分不一致）：這種 session 送訊息必被
   政策擋（member_letter 對不上，42501），續期也只
   會續到別人的帳號，必須重新綁定登入換回自己的。
   sessionLetter 判不出來（user 物件缺失）不算錯帳號，
   交給送出前的後端驗證（get_my_member）定案。 */
function authSessionWrongAccount(){
  if(!authSession||!myIdentity.letter) return false;
  const sl=sessionLetter(authSession);
  return !!sl&&sl!==myIdentity.letter;
}
/* 通行證自動續期時同步新 token，存下的登入才不會用到舊的 */
function updateSavedSession(session){
  if(!session||!session.refresh_token) return;
  const cur=readCurrentSavedLogin(); if(!cur) return;
  /* 同瀏覽器另一分頁登入了不同帳號、存下登入已換人：
     不把我的 token 蓋進對方的紀錄（letter 與 token
     混在一起會讓對方自動登入壞掉）。s155 再加一道：
     直接認 session 自己的帳號信箱——登入當下
     myIdentity 還沒設定（SIGNED_IN 先到），舊守衛
     在那一刻是空的，新帳號 token 會被寫進舊紀錄，
     形成 letter 與 token 不同人的混合紀錄，之後
     自動登入／採用 token 就裝上別人的 session。 */
  if(myIdentity.letter&&cur.letter!==myIdentity.letter) return;
  const sl=sessionLetter(session);
  if(sl&&cur.letter!==sl) return;
  cur.access_token=session.access_token;
  cur.refresh_token=session.refresh_token;
  cur.expires_at=session.expires_at||0;
  writeSavedLogin(cur,cur.store);
}
function updateSavedProfile(){
  const cur=readCurrentSavedLogin(); if(!cur) return;
  if(myIdentity.letter&&cur.letter!==myIdentity.letter) return;
  cur.nickname=me.name; cur.avatar=avatarPayload(); cur.status=myStatus;
  /* 商城預覽模擬中不把試玩金幣／示範物品寫進快照 */
  if(!window.__shopSim){
    cur.coins=myCoins; cur.items=myItems; /* 顯示快取，後端為準 */
    if(typeof myOwnedSlimes!=="undefined")
      cur.owned_slimes=[...myOwnedSlimes]; /* s178 同上 */
  }
  delete cur.pin; /* 數字加密存雲端，本機快照不留明碼 */
  writeSavedLogin(cur,cur.store);
}
async function getSbClient(){
  if(sbClient) return sbClient;
  if(!ONLINE) return null;
  if(!sbClientPromise) sbClientPromise=(async()=>{
    const ok=await loadModule("assets/supabase.min.js");
    if(!ok||!window.supabase) return null;
    sbClient=window.supabase.createClient(
      CONFIG.supabase.url,CONFIG.supabase.anonKey,
      {auth:{persistSession:false,autoRefreshToken:true,
        detectSessionInUrl:false,storageKey:"lobby-auth-main"}});
    /* 通行證自動續期時，同步給即時頻道，避免頻道被踢 */
    try{ sbClient.auth.onAuthStateChange((event,session)=>{
      authSession=session||null;
      if(session&&sbClient.realtime)
        try{ sbClient.realtime.setAuth(session.access_token); }catch(e){}
      if(event==="TOKEN_REFRESHED"||event==="SIGNED_IN")
        updateSavedSession(session);
      /* 通行證過期／被註銷（自己登出時 entered 已是 false，
         不會誤觸）：回入口提示重新登入，不要卡在大廳。
         s153：自癒進行中先不踢——續期失敗的 SIGNED_OUT
         若立刻回入口，會清掉記憶體裡的身分證數字，
         自動重新綁定救援就沒機會跑；自癒結束由
         ensureFreshAuth 自己決定救回或回入口。 */
      if(event==="SIGNED_OUT"&&typeof entered!=="undefined"&&entered
        &&!authHealing)
        setTimeout(sessionExpired,0);
    }); }catch(e){}
    BackendAdapter.client=sbClient;
    return sbClient;
  })();
  return sbClientPromise;
}
/* 把 member-auth 發的 session 裝進 client（登入通行證）。
   s155：expectLetter 是這次登入的身分證英文，裝上後
   核對 session 帳號信箱就是綁定帳號
   member-<英文>@example.com 才算登入成功；對不上
   就把剛裝上的 session 卸掉回 false，不帶著別人的
   身分進大廳（進去也送不了訊息、還會冒名）。 */
async function applyAuthSession(session,expectLetter){
  if(!session||!session.access_token||!session.refresh_token)
    return false;
  const client=await getSbClient();
  if(!client) return false;
  const {data,error}=await client.auth.setSession({
    access_token:session.access_token,
    refresh_token:session.refresh_token});
  if(error||!data||!data.session) return false;
  if(expectLetter&&sessionLetter(data.session)!==expectLetter){
    authSession=null;
    try{ await client.auth.signOut({scope:"local"}); }catch(e){}
    return false;
  }
  authSession=data.session;
  try{ client.realtime.setAuth(authSession.access_token); }catch(e){}
  return true;
}
async function clearAuthSession(){
  authSession=null;
  /* scope:"local" 只清這台的 session：預設 global 會把同一張
     身分證在別處的新登入也一起註銷，踢人邏輯就壞了 */
  if(sbClient){ try{ await sbClient.auth.signOut({scope:"local"}); }
    catch(e){} }
}

/* ---- s152／s153 通行證自癒：背景／最小化／子母畫面期間
   瀏覽器節流計時器，supabase 自動續期沒跑，access
   token 過期後畫面還在大廳、連線燈還亮，但讀歷史被
   RLS 擋成空清單、寫訊息被拒（殭屍狀態）。任何讀寫
   聊天與加入私有頻道前先確保 token 還新鮮：快過期
   就主動續期，不等自動計時器。
   多分頁共用同一份存下登入時，別的分頁可能已續期並
   把新 token 寫回存下登入：先採用存下登入的新 token，
   不要拿自己手上舊的 refresh token 再續一次——舊
   token 重用會被後端判定異常、整串通行證一起註銷，
   那正是帳號跟聊天室脫鉤、重登也救不回的路徑。
   force=true：不管效期都重新確認一次（寫入被拒後
   自癒重試用）。回傳 true＝手上有可用通行證。 ---- */
let authHealPromise=null;
function authTokenFresh(){
  return !!(authSession&&authSession.access_token
    &&authSession.expires_at
    &&authSession.expires_at*1000>Date.now()+90000);
}
function authTokenAlive(){
  return !!(authSession&&authSession.access_token
    &&authSession.expires_at
    &&authSession.expires_at*1000>Date.now());
}
/* 續期錯誤是不是「通行證已死」（refresh token 被註銷／
   重用整串失效），與暫時網路錯誤分開：前者要重新綁定
   或回入口，後者不要把人踢下線。 */
function authErrorDead(e){
  if(!e) return false;
  const code=String(e.code||""), msg=String(e.message||e);
  return e.status===400||e.status===401||e.status===403
    ||/invalid_grant|refresh_token|session.*(not found|missing|expired)|invalid.*token/i
      .test(code+" "+msg);
}
async function ensureFreshAuth(force){
  if(!ONLINE) return false;
  /* s155：token 新鮮但身分是別人的不算可用——續期只會
     把別人的 session 續下去，送出照樣 42501。錯帳號
     一律進自癒：採用存下登入的正確 token，或救援
     重新綁定登入換回自己的 session。 */
  if(!force&&authTokenFresh()&&!authSessionWrongAccount())
    return true;
  if(authHealPromise) return authHealPromise;
  authHealPromise=(async()=>{
    const client=await getSbClient();
    if(!client) return false;
    if(!force&&authTokenFresh()&&!authSessionWrongAccount())
      return true;
    authHealing=true;
    let dead=false;
    try{
      const saved=readCurrentSavedLogin();
      const savedMine=saved&&saved.refresh_token
        &&(!myIdentity.letter||saved.letter===myIdentity.letter);
      /* 別的分頁已續期並寫回存下登入：採用它的新 token，
         不要拿自己手上舊的 refresh token 再續一次 */
      if(savedMine&&(!authSession
          ||saved.refresh_token!==authSession.refresh_token)){
        const r=await client.auth.setSession({
          access_token:saved.access_token,
          refresh_token:saved.refresh_token});
        if(r&&r.data&&r.data.session){
          authSession=r.data.session;
          if(authSessionWrongAccount()){
            /* 存下紀錄 letter 是我的、token 卻是別人的
               （混合紀錄）：採用到的不是綁定帳號
               session，卸掉走救援重新綁定，不拿它送 */
            dead=true; authSession=null;
            try{ await client.auth.signOut({scope:"local"}); }
            catch(e){}
          }else{
            try{ client.realtime.setAuth(
              authSession.access_token); }catch(e){}
            updateSavedSession(authSession);
            if(authTokenFresh()) return true;
            /* 採用後仍快過期：往下用目前 session 真續期 */
          }
        }else if(r&&r.error&&authErrorDead(r.error)){
          dead=true;
        }
      }
      /* s153 真續期：舊版只呼叫 getSession()，它只在
         token 已過期時才續期，快過期／force 時回傳的
         還是同一張舊 token，卻被當成自癒成功，寫入
         重試拿同一張被拒的 token 再失敗一次。改用
         refreshSession()（不帶參數、用 client 目前
         session under lock，避免拿舊 token 重用整串
         註銷）主動換新。 */
      if(!dead&&(force||!authTokenFresh()
          ||authSessionWrongAccount())){
        const {data,error}=await client.auth.refreshSession();
        if(data&&data.session){
          authSession=data.session;
          if(authSessionWrongAccount()){
            /* 續到的還是別人的 session：卸掉走救援 */
            dead=true; authSession=null;
            try{ await client.auth.signOut({scope:"local"}); }
            catch(e){}
          }else{
            try{ client.realtime.setAuth(
              authSession.access_token); }catch(e){}
            updateSavedSession(authSession);
            return true;
          }
        }
        if(error&&authErrorDead(error)) dead=true;
        else if(authTokenAlive()&&!authSessionWrongAccount())
          return true; /* 暫時連不上但 token 還活著 */
        else if(authSessionWrongAccount()) dead=true;
      }else if(authTokenFresh()&&!authSessionWrongAccount()){
        return true;
      }
      /* 通行證已死（或手上根本沒有）：用記憶體裡的
         身分證自動重新登入綁定救帳號（rescueAuthBinding
         在 app-auth.js）；救不回才誠實回登入口，不再
         留在大廳當殭屍（看得到畫面、訊息送不出去）。 */
      if(dead||!authSession||authSessionWrongAccount()){
        if(typeof rescueAuthBinding==="function"
            &&await rescueAuthBinding().catch(()=>false))
          return true;
        if(typeof entered!=="undefined"&&entered
            &&myIdentity.kind==="member"
            &&typeof sessionExpired==="function"){
          authHealing=false;
          setTimeout(sessionExpired,0);
        }
        return false;
      }
      return authTokenAlive()&&!authSessionWrongAccount();
    }catch(e){
      if(authErrorDead(e)&&typeof rescueAuthBinding==="function"
          &&await rescueAuthBinding().catch(()=>false))
        return true;
      return authTokenAlive()&&!authSessionWrongAccount();
    }finally{
      authHealing=false;
    }
  })();
  try{ return await authHealPromise; }
  finally{ authHealPromise=null; }
}

/* ================= utils / storage ================= */
/* 浮動（子母畫面）時大廳節點搬到另一個視窗文件，查詢要
   同時找原分頁與浮動視窗，否則搬過去後所有 $("#...") 都
   找不到。floatWin 由下方浮動邏輯維護；沒浮動時行為與
   原本完全相同。appDoc/appWin 是大廳目前所在的文件/視窗，
   焦點、可見性、視窗尺寸、rAF 都要以它為準（原分頁切走
   後 rAF 與計時器會被節流，浮動視窗的才持續跑）。 */
let floatWin=null, floatKind=null; /* "pip" | "popup" | null */
let floatMode=null; /* "float" 浮動大廳 | null */
const $ = s => document.querySelector(s)
  || (floatWin&&!floatWin.closed ? floatWin.document.querySelector(s) : null);
const $$ = s => {
  const a=[...document.querySelectorAll(s)];
  if(floatWin&&!floatWin.closed)
    a.push(...floatWin.document.querySelectorAll(s));
  return a;
};
const appDoc=()=>{ const a=$("#app"); return a?a.ownerDocument:document; };
const appWin=()=>appDoc().defaultView||window;
/* 掛在 document 上的處理器（鍵盤、點外面關選單等）：事件
   只會冒泡到節點所在的文件，所以登記一份清單，浮動開啟
   時把同一批處理器也掛到浮動文件，兩邊行為一致。 */
const docListeners=[];
function onDocument(type,fn,opts){
  docListeners.push({type,fn,opts});
  document.addEventListener(type,fn,opts);
  if(floatWin&&!floatWin.closed)
    floatWin.document.addEventListener(type,fn,opts);
}
/* Lucide 圖示：createIcons 只掃自己文件，浮動視窗另外載入
   一份 lucide 後兩邊都掃，搬過去後新產生的圖示（狀態、
   音效、在線名單）才不會變空白。 */
function refreshIcons(){
  if(window.lucide) lucide.createIcons();
  if(floatWin&&!floatWin.closed&&floatWin.lucide){
    try{ floatWin.lucide.createIcons(); }catch(e){}
  }
}
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const rand = (a,b)=>a+Math.random()*(b-a);
const pick = arr => arr[Math.floor(Math.random()*arr.length)];
const esc = s => s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const store = {
  get(k,d){ try{ const v=localStorage.getItem("lobby_"+k); return v==null?d:JSON.parse(v);}catch(e){return d;} },
  set(k,v){ try{ localStorage.setItem("lobby_"+k,JSON.stringify(v)); }catch(e){} },
  del(k){ try{ localStorage.removeItem("lobby_"+k); }catch(e){} }
};
/* stable per-browser identity for Supabase presence / message dedupe */
const MY_ID=(()=>{ let id=store.get("clientId","");
  if(!id){ id="u"+Date.now().toString(36)+Math.random().toString(36).slice(2,10);
    store.set("clientId",id); }
  return id; })();
/* 網路人物識別（presence id／broadcast from／messages
   client_id／遠端人物 id）一律用帳號 uid 衍生，不用
   MY_ID：MY_ID 是同瀏覽器共用的 localStorage 值，
   同一瀏覽器兩個分頁登入不同帳號時兩邊 MY_ID 相同，
   對方會被 upsertRemote 當成自己濾掉、大廳互看不到
   （在線人數也只剩 1）。uid 本來就隨 presence／room
   值送給所有成員，用它衍生不新增揭露；還沒拿到 uid
   （背景驗證中）才退回 MY_ID，連線建立時已是 uid 版。
   myIdentity 定義在下方，呼叫時才讀，不受順序影響。 */
function myNetId(){
  return (typeof myIdentity!=="undefined"&&myIdentity
    &&myIdentity.uid)?"m"+myIdentity.uid:MY_ID;
}
/* 攻擊／抓人目標是不是我：新版目標 id 是 myNetId()；
   舊版分頁送的是 MY_ID，一併認（過渡期，兩邊都更新
   後自然只剩 myNetId）。 */
function isMyNetId(id){ return id===myNetId()||id===MY_ID; }
/* 聊天訊息是不是我送的：只認 myNetId()／本機 "me"，
   不認 MY_ID——同瀏覽器另一帳號的舊版訊息 client_id
   也是 MY_ID，認了會把對方訊息當自己的（不通知、
   不計未讀）。自己訊息的即時回音另有 msg_id 去重。 */
function isMyClientId(id){ return id==="me"||id===myNetId(); }
const newMsgId=()=>MY_ID+"-"+Date.now().toString(36)
  +Math.random().toString(36).slice(2,8);
function tween(obj,to,dur,ease,onDone){
  /* 浮動中改用浮動視窗的 rAF 手動補間：GSAP 的 ticker 綁在
     原分頁，原分頁切走後會停，人物旋轉/縮放會凍住。 */
  if(window.gsap&&!floatWin){ gsap.to(obj,{...to,duration:dur,ease:ease||"power2.out",onComplete:onDone}); return; }
  const from={}, t0=performance.now();
  for(const k in to) from[k]=obj[k];
  (function step(){ const t=performance.now();
    const p=clamp((t-t0)/(dur*1000),0,1), e=1-Math.pow(1-p,3);
    for(const k in to) obj[k]=from[k]+(to[k]-from[k])*e;
    if(p<1) appWin().requestAnimationFrame(step); else if(onDone) onDone();
  })();
}
function confettiBurst(n){
  if(!window.confetti) return;
  confetti({particleCount:n||45,spread:65,startVelocity:32,origin:{y:.55},
    colors:[palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45),PALETTE.peachPink,PALETTE.mint,PALETTE.warmYellow,PALETTE.skyBlue,PALETTE.lavender],disableForReducedMotion:true});
}
refreshIcons();

/* ================= sound (Web Audio) ================= */
let audioCtx=null, soundOn=store.get("sound",true);
function ac(){ if(!audioCtx){ try{ audioCtx=new (window.AudioContext||window.webkitAudioContext)(); }catch(e){} }
  if(audioCtx && audioCtx.state==="suspended") audioCtx.resume(); return audioCtx; }
function tone(f0,f1,dur,type,vol,delay){
  if(!soundOn) return; const c=ac(); if(!c) return;
  const t=c.currentTime+(delay||0), o=c.createOscillator(), g=c.createGain();
  o.type=type||"sine"; o.frequency.setValueAtTime(f0,t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30,f1),t+dur);
  g.gain.setValueAtTime(vol||.12,t); g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  o.connect(g).connect(c.destination); o.start(t); o.stop(t+dur+.02);
}
const SFX={
  pop(){tone(520,880,.09,"sine",.1)},
  send(){tone(660,990,.1,"triangle",.1)},
  recv(){tone(880,660,.12,"triangle",.07)},
  squeak(){tone(900,1500,.16,"sine",.11);tone(1200,1700,.12,"sine",.07,.07)},
  drop(){tone(220,70,.18,"sine",.16)},
  boing(){tone(300,900,.22,"triangle",.12)},
  wave(){[523,659,784].forEach((f,i)=>tone(f,f,.16,"triangle",.09,i*.09))},
  fight(){[0,.12,.24].forEach((d,i)=>tone(500+i*160,900+i*160,.1,"square",.045,d))},
  err(){tone(200,140,.2,"square",.06)},
  whoosh(){noiseBurst(.16,1400,.1);tone(700,240,.16,"sine",.05)},
  slap(){noiseBurst(.07,2600,.16);tone(320,90,.12,"triangle",.16)},
  kick(){noiseBurst(.12,900,.14);tone(160,55,.22,"sine",.22);tone(500,180,.14,"triangle",.07,.02)},
  poopThrow(){tone(420,980,.28,"sine",.09);noiseBurst(.2,1100,.05,.05)},
  splat(){tone(240,60,.2,"sine",.2);noiseBurst(.14,500,.15);tone(520,180,.16,"triangle",.08,.03)},
  grab(){tone(300,620,.14,"triangle",.12);noiseBurst(.1,800,.07)},
  spinWhoosh(){noiseBurst(.3,1600,.09);tone(500,1100,.3,"sine",.045)},
  throwRelease(){noiseBurst(.34,1800,.13);tone(900,300,.34,"sine",.08)},
  thud(){tone(140,50,.24,"sine",.22);noiseBurst(.16,420,.13)},
};
function noiseBurst(dur,freq,vol,delay){
  if(!soundOn) return; const c=ac(); if(!c) return;
  const t=c.currentTime+(delay||0), n=Math.max(1,Math.floor(c.sampleRate*dur));
  const buf=c.createBuffer(1,n,c.sampleRate), d=buf.getChannelData(0);
  for(let i=0;i<n;i++) d[i]=(Math.random()*2-1)*(1-i/n);
  const src=c.createBufferSource(); src.buffer=buf;
  const f=c.createBiquadFilter(); f.type="bandpass"; f.frequency.value=freq||1000; f.Q.value=.8;
  const g=c.createGain(); g.gain.setValueAtTime(vol||.1,t);
  g.gain.exponentialRampToValueAtTime(.0001,t+dur);
  src.connect(f).connect(g).connect(c.destination); src.start(t);
}
function refreshSoundBtn(){
  const b=$("#soundBtn"); b.classList.toggle("on",soundOn);
  b.innerHTML='<i data-lucide="'+(soundOn?"volume-2":"volume-x")+'"></i>';
  refreshIcons();
}
/* ================= characters data ================= */
/* 造型（s88 史萊姆素材改走資料庫抓圖）：十隻元素
   史萊姆 water／fire／leaf／angel／dark／earth／
   ice／lightning／forest／galaxy，圖片素材在
   同站 assets/slime/，網頁讀 manifest.json
   清單抓圖（見 app-slime.js），
   不再用程式畫角色。look 存 slime id：
   {slime:"water",creature:0,acc:0,v:3,seed:0}，
   creature 是十隻編號（相容舊欄位／聊天頭像色），
   outfit 是史萊姆主色（由 normalizeLook 重算）。
   v:3 是史萊姆版標記：v:2 七隻生物與更舊存檔／
   presence 依顏色氛圍對應到一隻史萊姆，登入即是
   十隻之一，之後存回都帶 v:3＋slime id，經
   presence 與身分證 avatar 即時同步給所有人。 */
const SLIMES=[
 {id:"water",name:"水史萊姆",kind:"water",c:"#3FA7E0",light:"#BFE6F7",dark:"#1D6FA8",belly:"#EAF6FF",accent:"#7FB3D5"},
 {id:"fire",name:"火史萊姆",kind:"fire",c:"#F0732A",light:"#FFD9A8",dark:"#B23A1E",belly:"#FFF1DE",accent:"#F4C95D"},
 {id:"leaf",name:"葉史萊姆",kind:"leaf",c:"#7CC24A",light:"#D8F2C0",dark:"#3E7D2A",belly:"#F2FBE6",accent:"#8FD0B2"},
 {id:"angel",name:"天使史萊姆",kind:"angel",c:"#F1E3C6",light:"#FFF8EA",dark:"#C9A27E",belly:"#FFFDF6",accent:"#F4C95D"},
 {id:"dark",name:"暗黑史萊姆",kind:"dark",c:"#6B3FA0",light:"#C9A8E8",dark:"#3B2160",belly:"#EFE6FA",accent:"#E85FA2"},
 {id:"earth",name:"土史萊姆",kind:"earth",c:"#B07B4F",light:"#E8CCA8",dark:"#6E4525",belly:"#FAF0E0",accent:"#C68B4E"},
 {id:"ice",name:"冰史萊姆",kind:"ice",c:"#A8D8EA",light:"#EAF6FF",dark:"#5E97B8",belly:"#F4FBFF",accent:"#7FB3D5"},
 {id:"lightning",name:"雷電史萊姆",kind:"lightning",c:"#F7C948",light:"#FFF3C4",dark:"#C78F12",belly:"#FFFBEB",accent:"#F4C95D"},
 {id:"forest",name:"森林史萊姆",kind:"forest",c:"#4FA653",light:"#CDEECB",dark:"#2C6E35",belly:"#EEF9E8",accent:"#F2A0A8"},
 {id:"galaxy",name:"星空史萊姆",kind:"galaxy",c:"#5B4B9E",light:"#C9BFF2",dark:"#2E2560",belly:"#EDE9FB",accent:"#B8A9D9"},
 /* 11–20 商城史萊姆（s114 上架）：買了才認識，
    本體七表情靜態圖＋程式呼吸彈跳粒子，不做
    idle／hop 動畫檔 */
 {id:"moon",name:"月亮史萊姆",kind:"moon",c:"#B8A9D9",light:"#E6DEF5",dark:"#7A68A8",belly:"#F6F1E4",accent:"#F4C95D"},
 {id:"sun",name:"太陽史萊姆",kind:"sun",c:"#F4C95D",light:"#FBE8B0",dark:"#C98F1F",belly:"#FFF6DE",accent:"#F1948A"},
 {id:"sakura",name:"櫻花史萊姆",kind:"sakura",c:"#F2A0A8",light:"#FBD9DE",dark:"#C46A76",belly:"#FFF0F1",accent:"#D98880"},
 {id:"snow",name:"雪史萊姆",kind:"snow",c:"#EAF2F8",light:"#FFFFFF",dark:"#7FB3D5",belly:"#FFFFFF",accent:"#F2A0A8"},
 {id:"rainbow",name:"彩虹史萊姆",kind:"rainbow",c:"#F2A0A8",light:"#FDE3E7",dark:"#C46A76",belly:"#FFF6E8",accent:"#7FB3D5"},
 {id:"crystal",name:"水晶史萊姆",kind:"crystal",c:"#76D7C4",light:"#D2F2EA",dark:"#3E9C86",belly:"#EFFBF7",accent:"#B8A9D9"},
 {id:"magma",name:"熔岩史萊姆",kind:"magma",c:"#B23A48",light:"#F1948A",dark:"#6E1F2A",belly:"#FDE3D8",accent:"#F4C95D"},
 {id:"steel",name:"鋼鐵史萊姆",kind:"steel",c:"#7FB3D5",light:"#D6EAF8",dark:"#4A7CA5",belly:"#F1E3C6",accent:"#C68B4E"},
 {id:"pearl",name:"珍珠史萊姆",kind:"pearl",c:"#F1E3C6",light:"#FFF8EA",dark:"#C9A27E",belly:"#FFFFFF",accent:"#F2A0A8"},
 {id:"ruby",name:"紅寶石史萊姆",kind:"ruby",c:"#D98880",light:"#F5C6C0",dark:"#B23A48",belly:"#FDECEA",accent:"#F4C95D"},
 /* 21–22 NPC 史萊姆（s138）：只在場景互動，不能選造型、
    不進市集與召喚池；登記在這裡只為本體顏色／粒子，
    normalizeLook 預設拒絕玩家穿上（見下方）。 */
 {id:"mude",name:"怪盜姆德",kind:"mude",c:"#4B2E83",light:"#8B6FC7",dark:"#24143F",belly:"#EFE6FA",accent:"#B23A48"},
 {id:"laolai",name:"乞丐老萊",kind:"laolai",c:"#C9A27E",light:"#E8CCA8",dark:"#8B5A2B",belly:"#FAF0E0",accent:"#F4C95D"},
 /* 23–32 自然界・元素・概念型（s170 進站、預設下架）：
    裝扮型本體七表情靜態圖＋程式呼吸彈跳粒子，
    不做 idle／hop 動畫檔（照 11–20 方式） */
 {id:"wind",name:"風史萊姆",kind:"wind",c:"#8FD0B2",light:"#D8F2E4",dark:"#2A9D8F",belly:"#F2FBE6",accent:"#7FB3D5"},
 {id:"rain",name:"雨史萊姆",kind:"rain",c:"#7FB3D5",light:"#D6EAF8",dark:"#4A7CA5",belly:"#EFF6FC",accent:"#8FD0B2"},
 {id:"fog",name:"霧史萊姆",kind:"fog",c:"#B8A9D9",light:"#EDE9F5",dark:"#7A68A8",belly:"#FAF8FD",accent:"#F1E3C6"},
 {id:"dawn",name:"晨光史萊姆",kind:"dawn",c:"#F4C95D",light:"#FBE8B0",dark:"#C98F1F",belly:"#FFF6DE",accent:"#F2A0A8"},
 {id:"dusk",name:"黃昏史萊姆",kind:"dusk",c:"#F1948A",light:"#FBD9D3",dark:"#B23A48",belly:"#FDECEA",accent:"#F4C95D"},
 {id:"dream",name:"夢境史萊姆",kind:"dream",c:"#5B4B9E",light:"#C9BFF2",dark:"#2E2560",belly:"#EDE9FB",accent:"#F2A0A8"},
 {id:"memory",name:"記憶史萊姆",kind:"memory",c:"#76D7C4",light:"#D2F2EA",dark:"#3E9C86",belly:"#EFFBF7",accent:"#B8A9D9"},
 {id:"time",name:"時間史萊姆",kind:"time",c:"#C9A27E",light:"#E8CCA8",dark:"#8B5A2B",belly:"#FAF0E0",accent:"#76D7C4"},
 {id:"sound",name:"聲音史萊姆",kind:"sound",c:"#F2A0A8",light:"#FBD9DE",dark:"#C46A76",belly:"#FFF0F1",accent:"#7FB3D5"},
 {id:"shadow",name:"影子史萊姆",kind:"shadow",c:"#4B2E83",light:"#8B6FC7",dark:"#24143F",belly:"#EFE6FA",accent:"#B8A9D9"},
];
/* 相容別名：既有程式以 CREATURES[look.creature] 取
   名稱／主色，現在就是十隻史萊姆 */
const CREATURES=SLIMES;
const CREATURE_LOOK_V=3;
const slimeIndex=id=>SLIMES.findIndex(x=>x.id===id);
/* 舊版編號 → 史萊姆編號（只用於沒有 slime id 的
   舊存檔／舊 presence）：v:2 七隻（貓兔熊蛙企鵝
   倉鼠鴨）依顏色氛圍對應；更舊 18 種先對到七隻 */
const OLD7_TO_SLIME=[1,3,5,2,0,9,7];
const OLD18_TO_7=[3,5,0,1,4,2,0,3,4,3,1,6,6,6,0,2,1,5];
/* 統一清洗造型：登入載入、其他人的 presence、舊
   存檔都走這裡。優先認 slime id（未來新增史萊姆
   也保留 id，編號退回水史萊姆取色），其次 v>=3
   編號，再其次舊版對應；舊人物存檔依舊欄位固定
   對應一隻。outfit 一律重算為史萊姆主色。 */
const NPC_SLIME_IDS=new Set(["mude","laolai"]);
function normalizeLook(l,opts){
  l=(l&&typeof l==="object")?l:{};
  let creature=-1, slime=null;
  if(typeof l.slime==="string"
      &&/^[a-z0-9-]{1,32}$/.test(l.slime)
      &&(!NPC_SLIME_IDS.has(l.slime)
        ||(opts&&opts.allowNpc))){
    slime=l.slime; creature=slimeIndex(slime);
    if(creature<0) creature=0;
  }else if(typeof l.slime==="string"
      &&NPC_SLIME_IDS.has(l.slime)){
    /* NPC 不能變玩家造型：存檔／presence 就算寫了姆德或
       老萊，也退回水史萊姆，不讓玩家穿上 NPC。 */
    creature=0; slime=SLIMES[0].id;
  }else{
    const raw=parseInt(l.creature,10), v=parseInt(l.v,10);
    if(isFinite(raw)){
      if(v>=CREATURE_LOOK_V)
        creature=clamp(raw,0,SLIMES.length-1);
      else if(v===2)
        creature=OLD7_TO_SLIME[clamp(raw,0,6)];
      else
        creature=OLD7_TO_SLIME[
          OLD18_TO_7[clamp(raw,0,OLD18_TO_7.length-1)]];
    }else{
      const h=parseInt(l.hair,10), t=parseInt(l.top,10),
        a=parseInt(l.acc,10);
      creature=(isFinite(h)||isFinite(t))
        ? Math.abs((isFinite(h)?h:0)*7+(isFinite(t)?t:0)*3
            +(isFinite(a)?a:0))%10 /* 只對到免費十隻，商城造型不白送 */
        : 0;
    }
    slime=SLIMES[creature].id;
  }
  const rawSeed=parseInt(l.seed,10);
  const seed=isFinite(rawSeed)
    ? Math.min(999999,Math.max(0,rawSeed)) : 0;
  return {slime,creature,acc:0,v:CREATURE_LOOK_V,seed,
    outfit:SLIMES[creature].c};
}
const STATUS_DEFS={
  online:{label:"上線中",color:palMix(PALETTE.tealSofa,PALETTE.mint,0.3),icon:null,emoji:"🟢"},
  welcome:{label:"閒出屁來",color:PALETTE.roseRed,icon:null,emoji:"🍵"},
  away:{label:"暫離",color:palMix(PALETTE.skyBlue,PALETTE.lavender,0.45),icon:null,emoji:"🪑"},
  meeting:{label:"開會",color:palShade(PALETTE.lavender,-0.18),icon:null,emoji:"📝"},
  working:{label:"工作中",color:palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45),icon:null,emoji:"⌨️"},
  dnd:{label:"勿擾",color:PALETTE.redCarpet,icon:null,emoji:"🔕"},
};
const STATUS_TXT={}; for(const k in STATUS_DEFS) STATUS_TXT[k]=STATUS_DEFS[k].label;
/* older saved values map onto the new six */
const STATUS_ALIAS={chat:"welcome",busy:"working"};
const normStatus=v=>STATUS_DEFS[v]?v:(STATUS_ALIAS[v]||"online");
/* 狀態改名（會議→開會，key 不變）不回寫舊通知歷史：
   歷史通知顯示時優先用儲存文字裡當時的狀態名，
   沒有儲存名才用目前 label（新通知自然是新名） */
function storedStatusLabel(m,d){
  const hit=/切換為「(?:\S+\s+)?([^」]+)」/.exec(String((m&&m.text)||""));
  return hit?hit[1]:d.label;
}
/* Status glyph for button / menu: 上線中 is a single glossy green
   ball (.online-ball); every other status follows 閒出屁來 🍵 — a coloured dot
   plus the full-colour emoji (📝🪑🔕), no line icons. 工作中 still
   means a keyboard, but the grey flat ⌨️ emoji was hard to see, so
   it is a hand-drawn colourful keyboard (inline SVG: 粉桃底、雪白鍵帽） shown everywhere the glyph appears —
   menu, status button, online list, character badge, speech
   bubble and status-change notice. Stored notice text may keep
   the ⌨️ character; it is swapped for this SVG at display time. */
const KEYBOARD_SVG='<svg viewBox="0 0 36 24" aria-hidden="true" focusable="false">'
  +'<rect x="1.2" y="2.2" width="33.6" height="19.6" rx="4.5" fill="'+PALETTE.peachPink+'" stroke="'+PALETTE.roseRed+'" stroke-width="1.6"/>'
  +'<rect x="4.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="10.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="16.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="22.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="28.2" y="5.2" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="4.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="10.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="16.2" y="11.6" width="10.4" height="4.4" rx="1.6" fill="'+PALETTE.snowWhite+'"/>'
  +'<rect x="28.2" y="11.6" width="4.4" height="4.4" rx="1.3" fill="'+PALETTE.snowWhite+'"/>'
  +'</svg>';
function statusGlyphHTML(key){
  if(key==="online")
    return '<span class="sico online-ball" aria-hidden="true"></span>';
  if(key==="working")
    return '<span class="sico kb-ico" aria-hidden="true">'+KEYBOARD_SVG+'</span>';
  return '<span class="sico emoji-ico" aria-hidden="true">'
    +STATUS_DEFS[key].emoji+'</span>';
}
/* display-time swap for text records that still carry the old
   glyphs (🎧→📝, 💤→🪑, 💼/⌨️→彩色鍵盤); input must already be escaped */
function statusTextHTML(escaped){
  return escaped.replace(/🎧/g,"📝").replace(/💤/g,"🪑")
    .replace(/🟢/g,statusGlyphHTML("online"))
    .replace(/💼|⌨️?/g,statusGlyphHTML("working"));
}
function statusIconHTML(key){
  const s=STATUS_DEFS[key];
  /* 上線中：單顆綠色圓球，不再加實心點＋同心圓 */
  if(key==="online") return statusGlyphHTML(key);
  return '<span class="sdot" style="background:'+s.color+'"></span>'
    +statusGlyphHTML(key);
}
/* 角色種類 kind 三選一：free 免費預設開通（十隻元素
   史萊姆，圖鑑 DEX_ENTRIES）、npc NPC 史萊姆（場景
   裡互動、不能變造型、不進市集與召喚池，圖鑑標 NPC
   且遇過才解鎖，見 app-npc.js）、shop 商城付費開通
   （買了才已認識，見 app-panels 商城段）。
   下方 NPC_DEFS 是未連線 demo 的假夥伴，與圖鑑 NPC
   史萊姆（姆德／老萊）是兩回事，不要混用。 */
const NPC_DEFS=[
 {id:"npc1",kind:"npc",name:"小葵",status:"welcome", pos:[-5.2,-2.9], look:{slime:"leaf"}},
 {id:"npc2",kind:"npc",name:"阿哲",status:"online",pos:[3.4,-1.3],look:{slime:"ice"}},
 {id:"npc3",kind:"npc",name:"咪咪",status:"online",pos:[3.1,1.42], look:{slime:"fire"}},
 {id:"npc4",kind:"npc",name:"老陳",status:"working",  pos:[-5.6,1.8],look:{slime:"earth"}},
];
/* 用戶資料一律以資料庫（身分證）為準，不再讀本機舊資料；
   順手清掉舊版留在這台電腦的暱稱／造型／狀態。 */
["nick","look","status"].forEach(k=>store.del(k));
const DEFAULT_LOOK={slime:"water",creature:0,acc:0,v:CREATURE_LOOK_V,seed:0,outfit:SLIMES[0].c};
let myLook = {...DEFAULT_LOOK};
let myName = "";
let myStatus = "online";
/* 背包：金幣 + 物品 [{id,name,icon,qty}]，每頁 15 格、共 2 頁。
   金幣／物品是後端權威資料（members.coins / members.items，
   見 assets/coins-security.sql）：前端只能讀（登入／
   get_my_member 回傳）與經後端驗證扣款／消耗（spendCoins／
   consumeItem），不能直接寫入或增加——增加金幣／發物品
   只有後端（service_role）能做。myCoins/myItems 只是
   後端數值的本機顯示副本；登入快照裡的也只是顯示快取，
   背景驗證完成後一律以後端回傳為準。 */
let myCoins=0;
let myItems=[];
const BACKPACK_PAGES=2, BACKPACK_PER_PAGE=15;
let entered=false;
/* 重新整理直達大廳：有存下的登入狀態時，先用快照把大廳
   畫出來（provisionalHall），通行證在背景驗證，成功才
   entered=true 連線補上聊天／在線，失敗才回登入口。
   這段期間可以走動、換造型／狀態（驗證成功後同步），
   但聊天訊息要等連線完成才送得出去。 */
let provisionalHall=false;
let provisionalDirty=false; /* 背景驗證期間改過暱稱／造型／狀態 */
let savedLoginGen=0; /* 登出時 +1，取消還在跑的背景驗證 */
const inHall=()=>entered||provisionalHall;
/* 聊聊身分證身分：member = 已用身分證登入。英文與 4 個數字
   都不公開：只在自己的個人資料卡整組顯示，pin 加密存
   雲端（pin_cipher）、登入後取回只放記憶體；兩者都不進 presence/broadcast/聊天訊息，內部識別改用
   不公開的 uid（Auth 使用者編號）與 client_id。
   none = 尚未登入（入口畫面，進不了大廳）。 */
let myIdentity={kind:"none",letter:null,pin:null,uid:null,loginAt:0,auth:false};
/* per-tab session id（同身分證重複登入踢下線用，client_id 比對） */
const SESSION_ID="s"+Date.now().toString(36)
  +Math.random().toString(36).slice(2,10);

/* my movement is 1.3x the original speeds (click-to-walk, arrow keys /
   joystick, and attack chase alike); other characters keep the old base
   speed and still never walk around on their own */
const WALK_SPEED=2.1, ME_WALK_SPEED=WALK_SPEED*1.3;
const ME_KEY_SPEED=2.7*1.3, ME_CHASE_SPEED=4.4*1.3;
const chars=[]; // {id,name,isMe,status,look,group,parts,target,state,...}
function makeChar(def,isMe){
  const c={...def,isMe:!!isMe,state:"idle",target:null,speed:isMe?ME_WALK_SPEED:WALK_SPEED,phase:rand(0,6),walkPhase:0,
    waveT:0,fightT:0,grabbed:false,grabSpeed:0,expr:"normal",exprT:0,blinkT:rand(1,4),bubbleTimer:null,
    atkKind:null,atkTarget:null,atkT:0,atkDur:0,atkElapsed:0,atkCool:0,atkHitDone:false,atkWhiff:false,
    atkDirX:1,atkDirY:0,atkPhase:null,atkAngle0:0,atkAngle:0,atkSpinDir:1,
    hurtT:0,hurtKind:null,hurtExpr2:null,poopT:0,knockT:0,knockVel:{x:0,z:0},
    atkFace:null,atkFaceT:0,atkFace2:null,atkFace2T:0,
    thrownBy:null,thrownDirX:1,flyingThrow:false,throwBounced:false,kicked:false,
    talkT:0,fx:[],fxCool:0,fxTick:0,bumpCool:0,
    vy:0,hop:null,falling:false,surface:null,placedOn:null,dropTargetY:null,dropFromGrab:false,
    faceX:0,faceY:1,turnT:0,path:null,blockT:0,kbVel:{x:0,z:0},
    home:def.pos?def.pos.slice():[0,1.6],
    sx:1,sy:1,spin:0,tilt:0,bob:0,moving:false,legSwing:0,armSwing:0,face:1};
  c.look=normalizeLook(def.look,
    {allowNpc:def.kind==="npc-slime"}); /* 生物造型統一清洗（舊存檔轉生物）；NPC 本體才准用 NPC 造型 */
  c.pos={x:c.home[0],y:0,z:c.home[1]};
  chars.push(c); return c;
}
const me = makeChar({id:"me",name:myName||"我",status:myStatus,pos:[1.8,1.8],look:myLook},true);
me.uid=null; /* 內部識別（不公開顯示） */
if(!ONLINE) NPC_DEFS.forEach(d=>makeChar(d,false)); /* 真人模式只顯示真人 */
const charById=id=>chars.find(c=>c.id===id);

