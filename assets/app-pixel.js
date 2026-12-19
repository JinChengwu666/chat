/* 聊聊基地 — app-pixel.js
   高清手繪像素風（2026-12-20 定版）：大廳與個人房同
   一套筆觸的室內場景圖，家具畫在場景圖裡、場景本身
   不更動；程式只負責碰撞、遮擋、光影與日夜。
   - 地圖底圖：hall-cozy.webp（大廳）／room-bedroom.webp
     （個人房臥室版：粉色雙人床、衣櫃、梳妝台、書桌；
     s50 換上使用者核准的拼布蕾絲棉被版：枕頭 4 個、
     無兔子玩偶），原圖家具不更動，僅上下擴圖補齊被切
     的窗頂／牆角／書櫃頂植物／地板前角／前景植物，
     場景外黑底已去背透明融入頁面背景；裁切後大廳
     1720x1450、個人房 s61 正式四景 1800x1446，plateW/H/offY
     s50 新圖 2000x1120 黑底上下被切，與舊底圖同幾何
     （原尺寸對齊偏移 -139,+104，不縮放不壓扁），只換
     中段、保留舊擴圖的窗頂尖塔／牆角／地板前角／前景
     植物補齊完整性，黑底以連通背景去背、接縫處保留舊
     像素不留黑塊；個人房遮擋層已從新底圖同位置重切
     （同遮罩、不含地板牆面，人物不被切），碰撞／
     occlRect／plate 尺寸全不變。
     已換算保持原圖位置與縮放不變。fit 尺寸在
     app-scene.js HALL_ROOM／PERSONAL_ROOM，必須與這裡
     的 plateW/H/offY 同版同步（oyOff=-offY）：舊版 fit
     用擴圖前的寬扁尺寸，底圖畫出來比可用區高約三成
     上下被裁；混到舊快取程式配新圖時更會整張壓扁
     拉伸。繪製端另外以圖片 naturalWidth/Height 鎖定
     寬高比，plate／occlRect 尺寸就算日後漂移也不拉伸。
   - 碰撞：每件家具一份隱形碰撞盒（w/d）＋可站高度
     （top，抓人物可放上沙發／桌椅），走路繞開、不穿模。
   - 遮擋：前景家具另有從原圖逐件貼合輪廓切出的
     遮擋層（occl/*.png，像素與底圖相同、畫面不變；
     2026-12-20 重切：舊版橢圓羽毛塊含周邊地板牆面，
     會蓋掉站在家具旁的人物身體造成破圖），重畫在
     原位做前後遮擋。前後判斷逐對比（pxCharInFrontOfProp：
     人物位置對家具佔地矩形的最近點比 x+z），不可只比
     家具中心深度：長桌／沙發這類長形家具，站在前緣
     靠端點的人 x+z 比中心小，舊版會被整件家具蓋住
     切掉身體（2026-12-20 使用者截圖紅色區）。
   - 人物：chars2 Q版大頭小身體生圖素材，情緒
     五官與走路／奔跑／揮手動作換圖播放。
   - 擴充接口：PX_MAPS 每張地圖有 expansions（未開放
     區域，locked:true）；之後視人數開放新區域時，在
     這裡加 zone／換底圖即可，聊天與走動邏輯不動。
   - 日夜＋季節（s52）：夏日／夏夜／冬日／冬夜四張
     場景圖（大廳與個人房各四張，布置與碰撞遮擋幾何
     全同，只換窗外景、落雪與燈光：冬日關燈、壁爐
     不燃；夏夜為原底圖）。依系統時間自動切換、全員
     同步：日夜每 10 分鐘交替（:00–:09 白天、
     :10–:19 夜晚、依此類推），夏冬每 1 小時交替
     （偶數時夏、奇數時冬），切換 2.8 秒交叉淡入。
     場景外深色背景＋漂浮粒子不變。工具列有「季節
     變化」按鈕可手動預覽四種狀態（只改自己畫面，
     其他玩家不受影響），再點一次回到自動同步。
     s53 八態邊緣清理：六張變體圖 alpha 還原夏夜輪廓
     （去冬夜雪堆上方白殘影）、外圈石邊還原深色
     （去淺灰框、冬景地板雪線）、單人房 y=104 接縫
     與尖塔黑楔修復、大廳冬日桁架開口還原深色陰影。
     s54 單人房四景邊緣再修：冬日牆頂轉角雪補齊連續
     （原轉角露石、雪被切斷）、冬夜牆頂／尖塔雪改與
     冬日同形狀同厚度（夜色調，去除薄雪斑駁與窗拱
     雪線）、冬景地板前緣／左右側邊／家具頂白斑殘影
     以夏日／夏夜同位置像素還原色調；冬景遮擋層由
     修復後底圖同位置重切。大廳四景不動。
     s55 單人房冬日／冬夜屋頂牆頂雪整條重畫滿：
     尖塔雙坡（尖飾本體保留木色）、牆頂左坡→轉角
     尖點→右坡至右端角、左窗框外緣，雪帶連續不
     斷、不缺角（植栽葉片保留不覆蓋）；夏日牆頂
     瓦片與三景地板／側邊經八景全檢查完整不動，
     大廳四景不動。alpha 輪廓與遮擋層不變。
     s56 單人房原四景補被切部分（不換新房、室內原圖
     像素不動）：畫布 1720x1302 擴為 1940x1502（原圖
     置於 +110,+84），外圈補屋頂瓦面（冬景積雪）、左右
     外牆面與前方石基＋木甲板，完整三面露出；plate
     尺寸／offY／窗多邊形／遮擋 occlRect 依擴圖比例
     同步換算，家具碰撞與人物位置不變。大廳四景不動。
     四景預覽 assets/room4-preview-s56.jpg。
     s57 薄牆頂／薄地板邊版經 s59 屋頂色差修復、s60
     夏日／冬日左右坡木色統一（棕木色、冬日雪層保留）
     後核准；s61 正式換上個人房四景：夏日／冬日用
     room-s60-*-day.png、夏夜／冬夜用
     room-s59-*-night.png（各 1800x1446 透明底），
     轉 WebP 打包進 bin-data，index 審核層移除。
     四景室內與 s56 正式底圖同倍率，像素對位為舊圖
     座標減 (70,12)；plate 改 18.5567x14.9072、
     offY -2.0722（97px／世界單位、地板中心不變），
     窗多邊形與 13 件家具 occlRect 依新畫布換算，
     四態遮擋層由核准圖同位置重切（沿用原輪廓 alpha，
     RGB 取新底圖）；家具世界座標碰撞／支撐面不變，
     人物走位與前後遮擋維持原判法。大廳四景不動。
   素材打包：以上圖片全部 base64 內嵌在
   assets/bin-data/pxart-*.txt（每檔 <800KB），
   不再放二進位圖檔，載入方式見「素材載入」段。
   聊天、登入、連線完全不動；本檔只負責畫面與地圖資料
   （碰撞／支撐面與 app-scene.js 共用同一份 items）。 */
"use strict";

/* ================= 地圖資料（擴充接口） =================
   windows：窗玻璃在底圖上的比例多邊形
   [x0,topL,topR,x1,botR,botL]，季節窗外景只畫在
   玻璃內（依底圖深藍玻璃像素量測後內縮，不蓋
   窗簾／窗框／家具）。 */
const PX_MAPS={
  hall:{
    id:"hall",name:"大廳",plate:"assets/pxart/hall-cozy.webp",
    plates:{"summer-day":"assets/pxart/hall-summer-day.webp",
      "summer-night":"assets/pxart/hall-cozy.webp",
      "winter-day":"assets/pxart/hall-winter-day.webp",
      "winter-night":"assets/pxart/hall-winter-night.webp"},
    plateW:23.16,plateH:19.524,offY:-3.36,
    windows:[[0.072,0.398,0.368,0.132,0.505,0.555],
      [0.196,0.318,0.298,0.250,0.432,0.485],
      [0.318,0.248,0.230,0.368,0.358,0.368]],
    expansions:[
      {id:"east-wing",name:"東側擴充區",locked:true,x:7.8,z:-7.8,
       note:"視人數開放"},
      {id:"west-wing",name:"西側擴充區",locked:true,x:-7.8,z:7.8,
       note:"視人數開放"},
    ],
    glows:[[-8.19,1.9,5.0],[-8.2,1.9,-2.67],[-3.5,3.4,-6.5],
      [-1.59,1.8,-7.0],[2.2,1.4,-6.8],[-0.75,1.3,5.04],
      [-5.59,1.2,-5.23]],
  },
  courtyard:{
    id:"courtyard",name:"個人房",
    plate:"assets/pxart/room-bedroom.webp",
    plates:{"summer-day":"assets/pxart/room-summer-day.webp",
      "summer-night":"assets/pxart/room-bedroom.webp",
      "winter-day":"assets/pxart/room-winter-day.webp",
      "winter-night":"assets/pxart/room-winter-night.webp"},
    plateW:18.5567,plateH:14.9072,offY:-2.0722,
    windows:[[0.1063,0.2191,0.1867,0.2095,0.4027,0.4864]],
    expansions:[
      {id:"room-wing",name:"房間擴充區",locked:true,
       x:-5.8,z:-5.8,note:"之後擴充"},
    ],
    glows:[[-4.98,1.65,4.07],[-6.2,2.7,-1.6],[0.9,1.6,-6.0],
      [4.7,1.9,-5.9],[-6.3,2.8,2.2],[-6.2,2.2,-3.2]],
  },
};
/* 四種日夜季節狀態（s52）：夏夜是原底圖，其餘三張
   由核准預覽圖對齊合成（同幾何、只換窗景／落雪／
   燈光，冬日關燈）。遮擋層各狀態一份（夏夜用原
   occl/*.png，其餘 occl/<狀態>-*.webp）。 */
const PX_STATES={
  "summer-day":{id:"summer-day",label:"夏日",season:"summer",night:0},
  "summer-night":{id:"summer-night",label:"夏夜",season:"summer",night:1},
  "winter-day":{id:"winter-day",label:"冬日",season:"winter",night:0},
  "winter-night":{id:"winter-night",label:"冬夜",season:"winter",night:1},
};
const PX_STATE_ORDER=["summer-day","summer-night",
  "winter-day","winter-night"];
function pxOcclSrc(it,stateId){
  return stateId==="summer-night"
    ?"assets/pxart/occl/"+it.occl+".png"
    :"assets/pxart/occl/"+stateId+"-"+it.occl+".webp";
}

/* ================= 物件（碰撞／支撐／遮擋共用） =================
   家具畫在場景圖裡，每件一份隱形資料：
   {kind:"block",name,x,z,w,d,h,top,baseY,occl,occlRect}
   x/z 中心、w/d 碰撞盒、h 物件高、top 可站高度
   （0＝不可站，抓人物放上去用）、occl 遮擋層圖名
   （occl/<occl>.png，occlRect 是它在底圖上的
   比例矩形 [fx,fy,fw,fh]，重畫在原位做前後遮擋）。 */
const PX_HALL_ITEMS=[
  {kind:"block",name:"前沙發",x:-7.8,z:2.13,w:2.8,d:4.6,h:1.9,top:0.85,baseY:0,occl:"hall-前沙發",occlRect:[0.1477,0.4649,0.1831,0.1773]},
  {kind:"block",name:"後沙發",x:-7.67,z:-5.34,w:2.8,d:4.6,h:1.9,top:0.85,baseY:0,occl:"hall-後沙發",occlRect:[0.3512,0.3614,0.1843,0.1773]},
  {kind:"block",name:"中央扶手椅",x:-2.93,z:-5.17,w:2.2,d:2.2,h:1.7,top:0.78,baseY:0,occl:"hall-中央扶手椅",occlRect:[0.5047,0.4607,0.1006,0.1441]},
  {kind:"block",name:"右扶手椅",x:5.07,z:-5.21,w:2.3,d:2.3,h:1.7,top:0.78,baseY:0,occl:"hall-右扶手椅",occlRect:[0.7198,0.5766,0.1041,0.1400]},
  {kind:"block",name:"長桌",x:-0.75,z:5.04,w:6.2,d:2.6,h:1.25,top:0.95,baseY:0,occl:"hall-長桌",occlRect:[0.2140,0.6193,0.2669,0.2172]},
  {kind:"block",name:"長桌凳前",x:1.84,z:8.03,w:6.0,d:1.1,h:0.8,top:0.55,baseY:0},
  {kind:"block",name:"長桌凳後",x:-3.44,z:3.3,w:5.4,d:1.0,h:0.8,top:0.55,baseY:0},
  {kind:"block",name:"左邊桌燈",x:-8.19,z:5.0,w:1.45,d:1.45,h:2.1,top:1.0,baseY:0,occl:"hall-左邊桌燈",occlRect:[0.1163,0.5393,0.0680,0.1234]},
  {kind:"block",name:"中邊桌",x:-5.59,z:-5.23,w:1.35,d:1.35,h:1.15,top:0.85,baseY:0,occl:"hall-中邊桌",occlRect:[0.4640,0.4538,0.0587,0.0848]},
  {kind:"block",name:"鋼琴",x:-1.59,z:-7.61,w:3.6,d:2.2,h:2.5,top:1.15,baseY:0,occl:"hall-鋼琴",occlRect:[0.6128,0.3766,0.1064,0.1773]},
  {kind:"block",name:"大盆栽",x:6.5,z:-8.55,w:1.6,d:1.6,h:3.0,top:0,baseY:0,occl:"hall-大盆栽",occlRect:[0.8674,0.4745,0.0797,0.1800]},
  {kind:"block",name:"花盆",x:7.12,z:-4.11,w:1.15,d:1.15,h:1.15,top:0,baseY:0,occl:"hall-花盆",occlRect:[0.7733,0.6607,0.0610,0.0752]},
  {kind:"block",name:"柴籃",x:6.66,z:-6.52,w:1.45,d:1.45,h:0.95,top:0.55,baseY:0,occl:"hall-柴籃",occlRect:[0.8233,0.6180,0.0669,0.0765]},
  {kind:"block",name:"桌邊盆栽",x:-4.84,z:4.22,w:1.55,d:1.55,h:2.0,top:0,baseY:0,occl:"hall-桌邊盆栽",occlRect:[0.2198,0.5752,0.0797,0.1069]},
  {kind:"block",name:"書櫃",x:-5.82,z:-8.15,w:3.6,d:1.7,h:4.6,top:0,baseY:0},
  {kind:"block",name:"壁爐",x:1.3,z:-9.88,w:4.4,d:1.9,h:3.6,top:0,baseY:0},
  {kind:"block",name:"爐邊坐墊",x:0.72,z:-6.3,w:2.3,d:1.7,h:0.55,top:0.38,baseY:0},
  {kind:"block",name:"地板書堆",x:-6.07,z:-0.27,w:1.15,d:1.15,h:0.7,top:0.5,baseY:0},
  {kind:"block",name:"右小邊桌",x:3.29,z:-5.68,w:1.25,d:1.25,h:1.1,top:0.8,baseY:0},
];
const PX_ROOM_ITEMS=[
  {kind:"block",name:"床",x:-2.6,z:1.2,w:5.2,d:4.2,h:1.6,top:0.8,baseY:0,occl:"room-床",occlRect:[0.2061,0.4012,0.3306,0.3284]},
  {kind:"block",name:"床頭櫃",x:-4.98,z:4.07,w:1.5,d:1.5,h:2.2,top:1.0,baseY:0,occl:"room-床頭櫃",occlRect:[0.1594,0.4889,0.0762,0.1715]},
  {kind:"block",name:"窗邊大盆栽",x:-5.64,z:5.64,w:1.6,d:1.6,h:2.4,top:0,baseY:0,occl:"room-窗邊大盆栽",occlRect:[0.0856,0.5429,0.0645,0.1308]},
  {kind:"block",name:"床邊書凳",x:-6.0,z:-2.35,w:1.2,d:1.2,h:1.25,top:0.8,baseY:0,occl:"room-床邊書凳",occlRect:[0.3422,0.4012,0.0539,0.0809]},
  {kind:"block",name:"書櫃",x:-5.85,z:-3.8,w:1.5,d:3.4,h:4.6,top:0,baseY:0},
  {kind:"block",name:"衣櫃",x:-3.2,z:-5.8,w:4.0,d:1.6,h:4.4,top:0,baseY:0},
  {kind:"block",name:"梳妝台",x:0,z:-5.75,w:3.2,d:1.7,h:1.9,top:1.05,baseY:0},
  {kind:"block",name:"梳妝凳",x:0.25,z:-4.35,w:1.3,d:1.3,h:0.95,top:0.72,baseY:0,occl:"room-梳妝凳",occlRect:[0.6256,0.4855,0.0689,0.0843]},
  {kind:"block",name:"書桌",x:3.35,z:-5.7,w:3.6,d:1.8,h:1.9,top:1.05,baseY:0},
  {kind:"block",name:"書桌椅",x:3.8,z:-3.95,w:1.5,d:1.5,h:1.9,top:0.78,baseY:0,occl:"room-書桌椅",occlRect:[0.7255,0.5271,0.0784,0.1349]},
  {kind:"block",name:"右大盆栽",x:5.75,z:-5.7,w:1.5,d:1.5,h:2.9,top:0,baseY:0,occl:"room-右大盆栽",occlRect:[0.8572,0.4786,0.0711,0.1881]},
  {kind:"block",name:"花盆",x:5.95,z:-4.05,w:1.15,d:1.15,h:1.15,top:0,baseY:0,occl:"room-花盆",occlRect:[0.8055,0.6169,0.0722,0.0843]},
  {kind:"block",name:"毛線籃",x:5.7,z:-2.35,w:1.45,d:1.45,h:0.85,top:0.55,baseY:0,occl:"room-毛線籃",occlRect:[0.7383,0.6604,0.0705,0.0705]},
  {kind:"block",name:"床尾毛線籃",x:1.05,z:3.1,w:1.35,d:1.35,h:0.85,top:0.55,baseY:0,occl:"room-床尾毛線籃",occlRect:[0.3994,0.6791,0.0695,0.0685]},
  {kind:"block",name:"床邊盆栽",x:-0.2,z:4.7,w:1.4,d:1.4,h:1.6,top:0,baseY:0,occl:"room-床邊盆栽",occlRect:[0.2983,0.6853,0.0695,0.1038]},
  {kind:"block",name:"前景花盆",x:4.1,z:5.8,w:1.1,d:1.1,h:1.1,top:0,baseY:0,occl:"room-前景花盆",occlRect:[0.4161,0.7870,0.0567,0.0754]},
  {kind:"block",name:"前景盆栽",x:5.8,z:5.0,w:1.5,d:1.5,h:1.7,top:0,baseY:0,occl:"room-前景盆栽",occlRect:[0.4739,0.8043,0.0967,0.1231]},
];

/* ================= 地形高度 ================= */
function pxSegDist(x,z,ax,az,bx,bz){
  const dx=bx-ax,dz=bz-az,L2=dx*dx+dz*dz;
  let t=L2?((x-ax)*dx+(z-az)*dz)/L2:0;
  t=clamp(t,0,1);
  return {d:Math.hypot(x-(ax+dx*t),z-(az+dz*t)),t};
}
function pxTerrainH(x,z,inRoom){
  /* 大廳／個人房都是平地板（場景圖無平台樓梯）；
     保留函式給支撐面／標記／投射物共用，之後擴充
     高度差區域時在這裡加地形。 */
  return 0;
}

/* ================= 素材載入（bin-data 內嵌） =================
   pxart 圖片不再放二進位圖檔：全部以 base64 文字分批
   放在 assets/bin-data/pxart-01.txt … pxart-24.txt
   （每檔 <800KB，推送只需文字檔）。每行格式：
   key \t mime \t 片段序號 \t 片段總數 \t base64 片段，
   key 是原 pxart 相對路徑（如 hall-cozy.webp、
   occl/hall-長桌.png、chars2/q0_idle.png）。
   程式平行抓取文字檔，某張圖片段到齊就組回 data URL
   餵給先建好的 Image；繪製端 pxImgReady 判斷不變，
   底圖排在最前面幾批，先到先畫。 */
const PX_BIN_VERSION="20261220s61";
const PX_BIN_COUNT=24;
const PX_IMG={};
const PX_BIN_PARTS={};
const PX_BIN_URL={};
let pxBinStarted=false;
function pxBinKey(src){
  return src.replace(/^assets\/pxart\//,"");
}
function pxBinApply(key){
  const url=PX_BIN_URL[key];
  const img=PX_IMG["assets/pxart/"+key];
  if(url&&img&&!img.src) img.src=url;
}
function pxBinFetch(i,retry){
  const name="assets/bin-data/pxart-"
    +String(i).padStart(2,"0")+".txt?v="+PX_BIN_VERSION;
  fetch(name).then(r=>{
    if(!r.ok) throw new Error("bin-data "+r.status);
    return r.text();
  }).then(text=>{
    text.split("\n").forEach(line=>{
      if(!line) return;
      const f=line.split("\t");
      if(f.length<5) return;
      const key=f[0];
      let rec=PX_BIN_PARTS[key];
      if(!rec) rec=PX_BIN_PARTS[key]
        ={mime:f[1],total:+f[3],got:0,parts:[]};
      if(rec.parts[+f[2]]===undefined){
        rec.parts[+f[2]]=f[4]; rec.got++;
      }
      if(rec.got>=rec.total&&!PX_BIN_URL[key]){
        PX_BIN_URL[key]="data:"+rec.mime+";base64,"
          +rec.parts.join("");
        delete PX_BIN_PARTS[key];
        pxBinApply(key);
      }
    });
  }).catch(()=>{
    if(retry<2) setTimeout(()=>pxBinFetch(i,retry+1),2000);
  });
}
function pxBinStart(){
  if(pxBinStarted) return;
  pxBinStarted=true;
  for(let i=1;i<=PX_BIN_COUNT;i++) pxBinFetch(i,0);
}
function pxLoadImg(src){
  if(PX_IMG[src]) return PX_IMG[src];
  const img=new Image();
  img.decoding="async";
  PX_IMG[src]=img;
  pxBinStart();
  pxBinApply(pxBinKey(src));
  return img;
}
const PX_OCCL_KINDS=PX_HALL_ITEMS.concat(PX_ROOM_ITEMS)
  .filter(it=>it.occl).map(it=>it.occl);
const PX_CHAR_POSES=["idle","walkf","walks","back","run",
  "happy","angry","cry"];
function pxPreload(){
  /* 四種狀態底圖＋各狀態遮擋層全預載，切換時不閃圖；
     bin-data 平行抓取，先到先畫（見 pixelDraw 的
     任一狀態底圖先行繪製） */
  [PX_MAPS.hall,PX_MAPS.courtyard].forEach(map=>
    PX_STATE_ORDER.forEach(id=>pxLoadImg(map.plates[id])));
  PX_STATE_ORDER.forEach(id=>PX_OCCL_KINDS.forEach(k=>
    pxLoadImg(pxOcclSrc({occl:k},id))));
  for(let r=0;r<4;r++) PX_CHAR_POSES.forEach(p=>
    pxLoadImg("assets/pxart/chars2/q"+r+"_"+p+".png"));
}
function pxImgReady(img){
  return !!(img&&img.complete&&img.naturalWidth>0);
}

/* ================= 人物造型對應 =================
   Q版四種生圖角色對應髮型大類：0 長髮、1 短髮、
   2 雙丸子、3 捲髮眼鏡；之後逐件補齊其他造型。
   姿勢：idle／walkf（正面走）／walks（側面走）／
   back（背面走）／run（側面奔跑），走路依 walkPhase
   在 idle↔walkf、walks 左右翻面交替，手腳動作看得見；
   情緒五官：happy／angry／cry 直接換整張情緒圖。 */
function pxCharVariant(look){
  const L=normalizeLook(look);
  if(L.acc===1||L.hair===3) return 3;
  if(L.hair===2||L.hair===10) return 2;
  if(L.hair===0||L.hair===4||L.hair===7) return 1;
  return 0;
}
const PX_EXPR_POSE={happy:"happy",laugh:"happy",love:"happy",
  angry:"angry",fight:"angry",cry:"cry",dizzy:"cry",
  shy:"happy",surprised:"happy",pain:"cry"};
function pxCharSprite(c){
  const v=pxCharVariant(c.look);
  const fx=c.faceX||0, fy=c.faceY===undefined?1:c.faceY;
  const step=Math.sin(c.walkPhase||0)>0;
  let pose,flip=1;
  const exprPose=!c.moving&&PX_EXPR_POSE[c.expr];
  if(exprPose&&fy>-0.38){ pose=exprPose; flip=fx<-0.38?-1:1; }
  else if(fy<-0.38){ pose="back"; flip=step?-1:1; }
  else if(Math.abs(fx)>0.55&&Math.abs(fy)<=0.75){
    flip=fx<0?-1:1;
    if(c.moving&&(c.groundSpeed||0)>3.3) pose="run";
    else pose=c.moving&&!step?"idle":"walks";
    if(pose==="idle") flip=fx<0?-1:1;
  }else{
    flip=fx<-0.38?-1:1;
    if(c.moving&&(c.groundSpeed||0)>3.3&&Math.abs(fx)>0.25){
      pose="run"; flip=fx<0?-1:1;
    }else pose=c.moving?(step?"walkf":"idle"):"idle";
  }
  if(c.waveT>0) pose="happy";
  return {img:pxLoadImg("assets/pxart/chars2/q"+v+"_"+pose+".png"),
    flip};
}
function pxCharDataURL(look,view){
  const v=pxCharVariant(look);
  const pose=view==="back"?"back":view==="side"||view==="sideL"
    ?"walks":"idle";
  const img=pxLoadImg("assets/pxart/chars2/q"+v+"_"+pose+".png");
  const cv=document.createElement("canvas");
  cv.width=460; cv.height=700;
  if(pxImgReady(img)){
    const g=cv.getContext("2d");
    const h=660,w=h*img.naturalWidth/img.naturalHeight;
    g.imageSmoothingEnabled=true;
    g.imageSmoothingQuality="high";
    if(view==="sideL"){ g.translate(460,0); g.scale(-1,1); }
    g.drawImage(img,(460-w)/2,700-h-8,w,h);
  }
  return cv.toDataURL();
}

/* ============ 日夜＋季節（s52，依系統時間全員同步） ============
   日夜每 10 分鐘交替：:00–:09 白天、:10–:19 夜晚、
   :20–:29 白天……（分鐘十位數偶白奇夜）。
   季節只有夏、冬，每 1 小時交替：偶數時（0、2、4…
   時）夏、奇數時冬。大家看同一時鐘，同一時間看到
   同一狀態；切換時新舊場景圖 2.8 秒交叉淡入。
   工具列「季節變化」按鈕可手動預覽四種狀態（只改
   自己畫面、其他玩家不受影響），依序點夏日→夏夜
   →冬日→冬夜→回到自動同步。
   場景圖本身已畫好窗外景／落雪／燈光（冬日關燈），
   程式不再疊色調濾鏡；只保留窗外動態粒子（夏夜
   螢光／冬日窗外飄雪＋窗霜）、夜晚燈火光暈，與場
   景外深色背景＋漂浮粒子（不隨狀態改變）。 */
const PX={canvas:null,ctx:null,dpr:1,night:0,
  stars:[],motes:[],season:"summer",
  state:null,fromState:null,fade:1,preview:null,
  btnLabel:""};
function pxAutoStateId(date){
  const season=date.getHours()%2===0?"summer":"winter";
  const night=Math.floor(date.getMinutes()/10)%2===1;
  return season+(night?"-night":"-day");
}
function pxTargetStateId(){
  return PX.preview||pxAutoStateId(new Date());
}
function pxStatePlatesReady(id){
  return pxImgReady(pxLoadImg(PX_MAPS.hall.plates[id]))
    &&pxImgReady(pxLoadImg(PX_MAPS.courtyard.plates[id]));
}
function pxRefreshSeasonBtn(){
  const btn=document.getElementById("seasonBtn");
  if(!btn) return;
  const target=pxTargetStateId();
  const label=PX_STATES[target].label
    +(PX.preview?"預覽":"・自動");
  if(label===PX.btnLabel) return;
  PX.btnLabel=label;
  const lab=document.getElementById("seasonLabel");
  if(lab) lab.textContent=label;
  btn.classList.toggle("on",!!PX.preview);
  btn.setAttribute("aria-pressed",PX.preview?"true":"false");
  btn.querySelectorAll(".season-ico").forEach(el=>{
    el.hidden=el.getAttribute("data-state")!==target;
  });
}
function pxCyclePreview(){
  const order=[null].concat(PX_STATE_ORDER);
  const i=order.indexOf(PX.preview);
  PX.preview=order[(i+1)%order.length];
  try{ SFX.pop(); }catch(e){}
  pxRefreshSeasonBtn();
}
function pxUpdateState(dt){
  const target=pxTargetStateId();
  if(!PX.state){
    PX.state=PX.fromState=target; PX.fade=1;
    PX.night=PX_STATES[target].night;
    PX.season=PX_STATES[target].season;
    pxRefreshSeasonBtn();
    return;
  }
  /* 新狀態底圖還沒載好就先維持舊圖，載好才淡入，
     不閃空白場景 */
  if(target!==PX.state&&pxStatePlatesReady(target)){
    PX.fromState=PX.state;
    PX.state=target;
    PX.fade=reducedMotion?1:0;
  }
  if(PX.fade<1) PX.fade=Math.min(1,PX.fade+dt/2.8);
  const p=PX.fade,e=p*p*(3-2*p);
  const from=PX_STATES[PX.fromState],to=PX_STATES[PX.state];
  PX.night=from.night+(to.night-from.night)*e;
  PX.season=p<0.5?from.season:to.season;
  pxRefreshSeasonBtn();
}
function pxSeed(n){
  const x=Math.sin(n*127.1+311.7)*43758.5453;
  return x-Math.floor(x);
}
function pxWindowPath(g,x0,yTL,yTR,x1,yBR,yBL){
  g.beginPath();
  g.moveTo(x0,yTL);
  g.quadraticCurveTo((x0+x1)/2,
    Math.min(yTL,yTR)-(x1-x0)*0.34,x1,yTR);
  g.lineTo(x1,yBR); g.lineTo(x0,yBL); g.closePath();
}
/* 窗外動態粒子：只畫在窗玻璃多邊形內，底圖之後、
   人物家具之前，站在窗前的人自然遮住它。窗外景
   本身已畫在各狀態場景圖裡，這裡只加動態：夏夜
   螢光（白天幾乎看不見）、冬日飄雪＋窗霜。粒子
   位置由系統時間推算，大家看到的飄落大致同步。 */
function pxDrawSeasonWindow(g,map,plateRect,night){
  if(!plateRect||!map.windows) return;
  const winter=PX.season==="winter";
  const t=reducedMotion?0:Date.now()/1000;
  const unit=plateRect[2]/(map.id==="courtyard"?1800:1720);
  const base=map.id==="courtyard"?5000:1000;
  map.windows.forEach((win,wi)=>{
    const x0=plateRect[0]+win[0]*plateRect[2];
    const x1=plateRect[0]+win[3]*plateRect[2];
    const yTL=plateRect[1]+win[1]*plateRect[3];
    const yTR=plateRect[1]+win[2]*plateRect[3];
    const yBR=plateRect[1]+win[4]*plateRect[3];
    const yBL=plateRect[1]+win[5]*plateRect[3];
    const w=x1-x0, top=Math.min(yTL,yTR)-w*0.18;
    const bot=Math.max(yBL,yBR);
    g.save();
    pxWindowPath(g,x0,yTL,yTR,x1,yBR,yBL);
    g.clip();
    const n=Math.max(14,Math.min(46,
      Math.round(w*(bot-top)/240)));
    for(let i=0;i<n;i++){
      const seed=base+wi*1000+i;
      const u=pxSeed(seed), v=pxSeed(seed+0.37);
      const sp=0.7+pxSeed(seed+0.73)*0.7;
      const ph=pxSeed(seed+1.13)*6.283;
      const sz=0.7+pxSeed(seed+1.71)*0.9;
      let prog=(v+t*(winter?0.07:-0.04)*sp)%1;
      if(prog<0) prog+=1;
      const x=x0+u*w
        +Math.sin(t*(0.6+sp*0.5)+ph)*(winter?9:10)*unit;
      const y=top+prog*(bot-top);
      if(winter){
        g.fillStyle="rgba(255,255,255,"
          +((0.45+0.35*sz)*(1-0.25*night)).toFixed(3)+")";
        g.beginPath();
        g.arc(x,y,(1.6+sz*1.8)*unit,0,7); g.fill();
      }else{
        const blink=0.55+0.45*Math.sin(t*2.2+ph*3);
        const a=(0.08+0.92*night)*blink;
        const col=i%2?"210,255,180":"255,240,170";
        g.fillStyle="rgba("+col+","+(a*0.16).toFixed(3)+")";
        g.beginPath();
        g.arc(x,y,5*sz*unit,0,7); g.fill();
        g.fillStyle="rgba("+col+","+(a*0.9).toFixed(3)+")";
        g.beginPath();
        g.arc(x,y,1.9*sz*unit,0,7); g.fill();
      }
    }
    if(winter){
      pxWindowPath(g,x0,yTL,yTR,x1,yBR,yBL);
      g.strokeStyle="rgba(235,245,255,.20)";
      g.lineWidth=Math.max(6,16*unit);
      g.shadowColor="rgba(235,245,255,.55)";
      g.shadowBlur=18*unit;
      g.stroke();
      g.shadowBlur=0;
    }
    g.restore();
  });
}

/* ================= 繪製 ================= */
function pxGlow(g,x,y,r,color,alpha){
  const grad=g.createRadialGradient(x,y,0,x,y,r);
  grad.addColorStop(0,"rgba("+color+",.95)");
  grad.addColorStop(0.35,"rgba("+color+",.34)");
  grad.addColorStop(1,"rgba("+color+",0)");
  g.globalAlpha=alpha;
  g.fillStyle=grad;
  g.beginPath(); g.arc(x,y,r,0,7); g.fill();
  g.globalAlpha=1;
}
function pxShadow(g,x,y,rx,alpha){
  g.fillStyle="rgba(43,32,54,"+alpha+")";
  g.beginPath();
  g.ellipse(x,y,rx,rx*0.36,0,0,7);
  g.fill();
}
/* 遮擋層：把從原圖切出的家具像素重畫在底圖原位，
   與底圖逐像素相同；深度排序決定它蓋住站在後面的人，
   或被站在前面的人蓋住。plateRect 是底圖在畫布上的
   矩形 [x,y,w,h]。 */
function pxDrawProp(g,it,plateRect,fromId,toId,fadeE){
  if(!it.occl||!it.occlRect||!plateRect) return;
  const r=it.occlRect;
  const dw=r[2]*plateRect[2];
  const layers=fadeE<1&&fromId!==toId
    ?[[fromId,1-fadeE],[toId,fadeE]]:[[toId,1]];
  layers.forEach(([stateId,alpha])=>{
    const img=pxLoadImg(pxOcclSrc(it,stateId));
    if(!pxImgReady(img)||alpha<=0.01) return;
    /* 高度由切圖原寬高比推，不用 occlRect 的 fh 硬拉：
       rect 與切圖尺寸同源時兩者相等，漂移時也不壓扁 */
    const dh=dw*img.naturalHeight/img.naturalWidth;
    g.globalAlpha=alpha;
    g.drawImage(img,plateRect[0]+r[0]*plateRect[2],
      plateRect[1]+r[1]*plateRect[3],dw,dh);
    g.globalAlpha=1;
  });
}
function pxDrawCharSprite(g,c){
  const sup=supportAt(c.pos.x,c.pos.z);
  const shadowY=Math.min(sup.h,c.pos.y);
  const above=Math.max(0,c.pos.y-shadowY);
  const sp=P(c.pos.x,shadowY+0.02,c.pos.z);
  const shScale=clamp(1-above*0.15,0.42,1);
  pxShadow(g,sp[0]+S*0.08,sp[1],S*0.42*shScale,0.34*shScale);
  const spr=pxCharSprite(c);
  if(!pxImgReady(spr.img)) return;
  const p=P(c.pos.x,c.pos.y,c.pos.z);
  const busy=c.grabbed||c.thrownBy||c.flyingThrow;
  const bobY=(c.bob||0)*S*1.4
    +(busy&&!reducedMotion?Math.sin(elapsed*13+(c.phase||0))*S*0.03:0);
  const hgt=2.35*S*clamp(c.sy||1,0.55,1.5);
  const wid=hgt*spr.img.naturalWidth/spr.img.naturalHeight
    *clamp(c.sx||1,0.55,1.5);
  g.save();
  g.translate(p[0],p[1]-bobY);
  g.rotate((c.tilt||0)+(c.spin||0));
  if(c.waveT>0&&!reducedMotion)
    g.rotate(Math.sin(elapsed*11)*0.05);
  g.scale(spr.flip,1);
  g.drawImage(spr.img,-wid/2,-hgt,wid,hgt);
  g.restore();
  if(c.poopT>0){
    g.save();
    g.font=Math.round(S*0.62)+"px sans-serif";
    g.textAlign="center";
    g.fillText("💩",p[0],p[1]-hgt-S*0.08);
    g.restore();
  }
  (c.fx||[]).forEach(pt=>{
    const tex=fxTexture(pt.type);
    const pr=clamp(pt.t/pt.dur,0,1);
    const fade=pr<0.15?pr/0.15:1-Math.max(0,(pr-0.65)/0.35);
    const pos=P(c.pos.x+((pt.dx||0)+(pt.vx||0)*pt.t)*1.1,
      c.pos.y+((pt.dy||2)+(pt.vy||0)*pt.t)*1.35,c.pos.z);
    const size=S*0.62*(pt.s||1)*(1+(pt.grow||0)*pr);
    g.save();
    g.globalAlpha=(pt.alpha===undefined?1:pt.alpha)*fade;
    g.translate(pos[0],pos[1]);
    g.rotate((pt.rot||0)+(pt.spin||0)*pt.t);
    g.drawImage(tex,-size/2,-size/2,size,size);
    g.restore();
  });
}
function pxDrawLighting(g,night,map){
  /* 場景圖已畫好各狀態燈光（冬日關燈、夜晚燈火），
     這裡只補夜晚燈火光暈與暗角，不再疊色罩調光 */
  if(night>0.02){
    g.save();
    g.globalCompositeOperation="lighter";
    map.glows.forEach((gl,i)=>{
      const p=P(gl[0],gl[1],gl[2]);
      const flick=0.92+0.08*Math.sin(elapsed*7+i*2.3);
      pxGlow(g,p[0],p[1],S*2.7,"255,196,110",
        0.38*night*flick);
      const fp=P(gl[0],pxTerrainH(gl[0],gl[2],
        map.id==="courtyard")+0.03,gl[2]+0.5);
      g.save();
      g.translate(fp[0],fp[1]); g.scale(1,0.42);
      pxGlow(g,0,0,S*1.9,"255,196,122",0.24*night*flick);
      g.restore();
    });
    g.restore();
  }
  const vg=g.createRadialGradient(viewW/2,viewH*0.46,
    Math.min(viewW,viewH)*0.44,viewW/2,viewH*0.52,
    Math.max(viewW,viewH)*0.8);
  vg.addColorStop(0,"rgba(30,18,44,0)");
  vg.addColorStop(1,"rgba(30,18,44,"+(0.12+0.12*night)+")");
  g.fillStyle=vg; g.fillRect(0,0,viewW,viewH);
}
function pxDrawAmbient(g,night,dt){
  if(reducedMotion) return;
  if(!PX.motes.length){
    let s=70707;
    const rnd=()=>{ s=(s*1664525+1013904223)>>>0;
      return s/4294967296; };
    for(let i=0;i<70;i++) PX.motes.push(
      {x:rnd(),y:rnd(),s:0.5+rnd(),ph:rnd()*6.28,
       v:0.012+rnd()*0.024});
  }
  PX.motes.forEach(p=>{
    p.y+=p.v*dt*(night>0.5?0.5:1);
    p.x+=Math.sin(elapsed*0.9+p.ph)*0.00035;
    if(p.y>1.04){ p.y=-0.04; p.x=Math.random(); }
    const x=p.x*viewW,y=p.y*viewH;
    g.fillStyle="rgba("+(PX.season==="winter"
      ?"208,228,255":"255,232,150")+","
      +(night>0.5?0.85:0.7)+")";
    const s=p.s*Math.max(1.6,S*0.035);
    g.beginPath(); g.arc(x,y,s,0,7); g.fill();
  });
}
/* 人物在這件家具前面（後畫）還是後面（先畫、被遮擋層
   蓋住）？拿人物位置對家具佔地矩形的「最近點」比
   x+z 深度（同 app-scene.js charVsFurniture 的判法）：
   站南／東側＝前面，站北／西側＝後面，斜角用最近角落
   分界，站在佔地內（被抓上家具）＝前面。不可只比家具
   中心 x+z：長桌（w 6.2）前緣靠西端、沙發（d 4.6／5.0）
   東側靠北端的人，中心深度都比家具小，舊版整個人被
   遮擋層蓋掉只剩頭。被抓／被甩／跳躍高過家具也算前面。 */
function pxCharInFrontOfProp(c,it){
  if(c.grabbed||c.thrownBy||c.flyingThrow) return true;
  if(c.pos.y>it.h+0.02) return true;
  if(c.placedOn&&c.placedOn.name===it.name) return true;
  const nearX=clamp(c.pos.x,it.x-it.w/2,it.x+it.w/2);
  const nearZ=clamp(c.pos.z,it.z-it.d/2,it.z+it.d/2);
  return (c.pos.x+c.pos.z)-(nearX+nearZ)>=-0.0001;
}
/* 人物精靈（約寬 1.7S、高 2.35S，含邊距）與遮擋層
   矩形在畫面上是否重疊。不重疊的物件畫前畫後都看不
   出來，不強制順序，避免遠處物件（例如站在沙發旁卻
   被要求排在另一頭花盆前面）與近處物件形成無解的
   順序循環，把真正重疊的那件擠錯邊。 */
function pxCharOverlapsProp(c,it,plateRect){
  if(!plateRect||!it.occlRect) return true;
  const p=P(c.pos.x,c.pos.y,c.pos.z);
  const r=it.occlRect;
  const px0=plateRect[0]+r[0]*plateRect[2];
  const py0=plateRect[1]+r[1]*plateRect[3];
  const px1=px0+r[2]*plateRect[2];
  const py1=py0+r[3]*plateRect[3];
  return p[0]+0.9*S>px0&&p[0]-0.9*S<px1
    &&p[1]+0.15*S>py0&&p[1]-2.5*S<py1;
}
/* 繪製順序：深度排序打底，再用拓撲排序滿足每一對
   「畫面上真的重疊」的人物／家具前後判斷。只對重疊的
   配對加約束（家具-家具看 occlRect 是否重疊、人物-人物
   看精靈是否重疊、人物-家具看 pxCharOverlapsProp），
   不重疊的配對不加邊——否則遠處物件的深度順序會與
   近處判斷形成無解循環（例如站在個人房沙發東側北端，
   要在沙發前、茶几後，卻被另一頭花盆的深度卡住）。
   真出現循環時以深度小者先畫打破，不會卡死。 */
function pxOrderEnts(ents,plateRect){
  const n=ents.length;
  const adj=[],indeg=new Array(n).fill(0);
  for(let i=0;i<n;i++) adj.push([]);
  const edge=(a,b)=>{ adj[a].push(b); indeg[b]++; };
  const rectHit=(a,b)=>a&&b&&a[0]<b[0]+b[2]&&b[0]<a[0]+a[2]
    &&a[1]<b[1]+b[3]&&b[1]<a[1]+a[3];
  for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
    const a=ents[i],b=ents[j];
    if(a.prop&&b.prop){
      if(rectHit(a.prop.occlRect,b.prop.occlRect)) edge(i,j);
      continue;
    }
    if(a.char&&b.char){
      const pa=P(a.char.pos.x,a.char.pos.y,a.char.pos.z);
      const pb=P(b.char.pos.x,b.char.pos.y,b.char.pos.z);
      if(Math.abs(pa[0]-pb[0])<1.7*S
        &&Math.abs(pa[1]-pb[1])<2.35*S) edge(i,j);
      continue;
    }
    const charEnt=a.char?a:b, propEnt=a.prop?a:b;
    const ci=a.char?i:j, pi=a.prop?i:j;
    if(!pxCharOverlapsProp(charEnt.char,propEnt.prop,plateRect))
      continue;
    if(pxCharInFrontOfProp(charEnt.char,propEnt.prop))
      edge(pi,ci);
    else edge(ci,pi);
  }
  const done=new Array(n).fill(false),out=[];
  for(let k=0;k<n;k++){
    let pick=-1;
    for(let i=0;i<n;i++)
      if(!done[i]&&indeg[i]===0){ pick=i; break; }
    if(pick<0)
      for(let i=0;i<n;i++) if(!done[i]){ pick=i; break; }
    done[pick]=true; out.push(ents[pick]);
    adj[pick].forEach(m=>{ indeg[m]--; });
  }
  return out;
}
function pixelDraw(){
  const g=PX.ctx;
  if(!g) return;
  const now=performance.now();
  const dt=pixelDraw._last
    ?Math.min(0.06,(now-pixelDraw._last)/1000):0.016;
  pixelDraw._last=now;
  pxUpdateState(dt);
  const night=PX.night;
  const inRoom=typeof inPersonalRoom==="function"
    &&inPersonalRoom();
  const map=inRoom?PX_MAPS.courtyard:PX_MAPS.hall;
  g.setTransform(PX.dpr,0,0,PX.dpr,0,0);
  g.imageSmoothingEnabled=true;
  g.imageSmoothingQuality="high";
  /* 場景外深色背景不隨狀態改變（白天也保留暗色＋
     漂浮粒子），只依季節微調冷暖 */
  const bg=g.createLinearGradient(0,0,0,viewH);
  const bgCols=PX.season==="winter"
    ?["#161c2c","#0b101e"]:["#191a24","#0e1016"];
  bg.addColorStop(0,bgCols[0]);
  bg.addColorStop(1,bgCols[1]);
  g.fillStyle=bg; g.fillRect(0,0,viewW,viewH);
  /* 目前狀態場景圖（切換時與前一狀態交叉淡入）；
     目標圖還沒載好時先畫任一已載好的狀態圖，
     不留空白場景 */
  const fadeP=PX.fade,fadeE=fadeP*fadeP*(3-2*fadeP);
  let toId=PX.state||pxTargetStateId();
  let fromId=PX.fromState||toId;
  if(!pxImgReady(pxLoadImg(map.plates[toId]))){
    const readyId=PX_STATE_ORDER.find(id=>
      pxImgReady(pxLoadImg(map.plates[id])));
    if(readyId){ toId=fromId=readyId; }
  }
  const plate=pxLoadImg(map.plates[toId]);
  let plateRect=null;
  if(pxImgReady(plate)){
    /* 寬高比鎖定原圖：h 由 natural 比例推，不用
       plateH 硬拉（plateH 只供 fit 計算，兩者同源時
       相等；就算日後換圖忘了同步尺寸也不會壓扁） */
    const w=map.plateW*S;
    const h=w*plate.naturalHeight/plate.naturalWidth;
    plateRect=[ox-w/2,oy+(map.offY||0)*S-h/2,w,h];
    if(fadeE<1&&fromId!==toId){
      const fromPlate=pxLoadImg(map.plates[fromId]);
      if(pxImgReady(fromPlate))
        g.drawImage(fromPlate,plateRect[0],plateRect[1],w,h);
      g.globalAlpha=fadeE;
      g.drawImage(plate,plateRect[0],plateRect[1],w,h);
      g.globalAlpha=1;
    }else{
      g.drawImage(plate,plateRect[0],plateRect[1],w,h);
    }
    pxDrawSeasonWindow(g,map,plateRect,night);
  }
  const items=inRoom?PX_ROOM_ITEMS:PX_HALL_ITEMS;
  const ents=[];
  items.forEach(it=>{
    if(!it.occl) return;
    ents.push({prop:it,depth:it.x+it.z+(it.d+it.w)*0.12,
      draw:()=>pxDrawProp(g,it,plateRect,fromId,toId,fadeE)});
  });
  chars.forEach(c=>{
    if(!charVisibleInScene(c)) return;
    ents.push({char:c,depth:c.pos.x+c.pos.z,
      draw:()=>pxDrawCharSprite(g,c)});
  });
  ents.sort((a,b)=>a.depth-b.depth);
  pxOrderEnts(ents,plateRect).forEach(e=>e.draw());
  if(markerObj.alpha>0){
    const mh=pxTerrainH(markerObj.x,markerObj.z,inRoom);
    const p=P(markerObj.x,mh+0.03,markerObj.z);
    const r=S*(0.44+Math.sin(elapsed*8)*0.05);
    g.strokeStyle="rgba(255,209,102,"+(markerObj.alpha*0.95)+")";
    g.lineWidth=Math.max(2,S*0.055);
    g.beginPath(); g.ellipse(p[0],p[1],r,r*0.42,0,0,7);
    g.stroke();
    g.fillStyle="rgba(255,209,102,"+(markerObj.alpha*0.5)+")";
    g.beginPath(); g.ellipse(p[0],p[1],r*0.32,r*0.14,0,0,7);
    g.fill();
  }
  projectiles.forEach(pr=>{
    const p01=clamp(pr.t/pr.dur,0,1);
    const pos=projectilePos(pr,p01);
    const sp=P(pos.x,pxTerrainH(pos.x,pos.z,inRoom)+0.03,pos.z);
    pxShadow(g,sp[0],sp[1],S*0.3,0.3);
    const p=P(pos.x,pos.y,pos.z);
    g.save();
    g.translate(p[0],p[1]);
    g.rotate(pr.rot+p01*7);
    g.font=Math.round(S*0.66)+"px sans-serif";
    g.textAlign="center"; g.textBaseline="middle";
    g.fillText("💩",0,0);
    g.restore();
  });
  if(me.atkKind==="throw"&&me.atkPhase==="spin"){
    const p=P(me.pos.x,me.pos.y+1.3,me.pos.z);
    g.strokeStyle="rgba(255,255,255,.65)";
    g.lineWidth=Math.max(2,S*0.06);
    for(let i=0;i<3;i++){
      g.beginPath();
      g.ellipse(p[0],p[1]+(i-1)*S*0.32,S*1.25,S*0.4,0,
        elapsed*9+i*2.1,elapsed*9+i*2.1+3.6);
      g.stroke();
    }
  }
  pxDrawLighting(g,night,map);
  pxDrawAmbient(g,night,dt);
}
function pixelResize(){
  if(!PX.canvas) return;
  let dpr=Math.min(window.devicePixelRatio||1,3);
  while(viewW*dpr>4400||viewH*dpr>4400) dpr-=0.25;
  PX.dpr=Math.max(1,dpr);
  PX.canvas.width=Math.round(viewW*PX.dpr);
  PX.canvas.height=Math.round(viewH*PX.dpr);
  PX.canvas.style.width=viewW+"px";
  PX.canvas.style.height=viewH+"px";
}
function buildPixel(){
  if(PX.canvas) return true;
  try{
    PX.canvas=document.createElement("canvas");
    PX.canvas.className="scene-px";
    PX.canvas.setAttribute("aria-hidden","true");
    sceneEl.appendChild(PX.canvas);
    PX.ctx=PX.canvas.getContext("2d");
    if(!PX.ctx) throw new Error("no 2d context");
  }catch(e){
    $("#fallback").style.display="flex";
    return false;
  }
  pxPreload();
  /* 季節變化按鈕：手動預覽四種狀態（只改自己畫面），
     再點一次回到依系統時間自動同步 */
  const seasonBtn=document.getElementById("seasonBtn");
  if(seasonBtn&&!seasonBtn._pxBound){
    seasonBtn._pxBound=true;
    seasonBtn.addEventListener("click",pxCyclePreview);
  }
  pxRefreshSeasonBtn();
  pixelResize();
  return true;
}
window.__pixel={
  get night(){ return PX.night; },
  get season(){ return PX.season; },
  get state(){ return PX.state; },
  get preview(){ return PX.preview; },
  autoState:()=>pxAutoStateId(new Date()),
  autoStateAt:d=>pxAutoStateId(d),
  cyclePreview:pxCyclePreview,
  charDataURL:pxCharDataURL,
  maps:PX_MAPS,
  terrainH:pxTerrainH,
  /* 場景可繪製判定：大廳與個人房各有任一狀態底圖
     載好、人物圖到齊（更新重載快照淡出用，不必等
     全部四種狀態素材） */
  assetsReady:()=>{
    const plateOk=map=>PX_STATE_ORDER.some(id=>
      pxImgReady(pxLoadImg(map.plates[id])));
    if(!plateOk(PX_MAPS.hall)||!plateOk(PX_MAPS.courtyard))
      return false;
    for(let r=0;r<4;r++)for(const p of PX_CHAR_POSES)
      if(!pxImgReady(pxLoadImg(
        "assets/pxart/chars2/q"+r+"_"+p+".png"))) return false;
    return true;
  },
};
