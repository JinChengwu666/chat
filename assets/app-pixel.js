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
   - 角色：s72 起舊人物全部刪除，改程式繪製生物
     （s73 改高清像素風＋暖木色調，顯示尺寸減半；s78 色盤常數 PALETTE 統一配色＋配件移除＋渲染解析度再提高，像素高清不模糊、不螢光不灰暗；s79 細筆畫同色系深描邊（不純黑不粗）＋表面色階紋理像素光影：左上高光、右下色階陰影，疊四季光線色與家具同光源，像素密度與家具一致）
     （18 種，見下方「生物角色」段）：圓滾滾一顆
     身體沒有接點，彈跳／擠壓／伸展做走跑揮手跳躍
     坐下抓掙扎與 Z打X踢C丟V抓，四方向＋表情 20 種，
     不再需要人物圖片素材（bin-data 已剔除舊人物圖）。
   - 擴充接口：PX_MAPS 每張地圖有 expansions（未開放
     區域，locked:true）；之後視人數開放新區域時，在
     這裡加 zone／換底圖即可，聊天與走動邏輯不動。
   - 日夜＋季節（s52）：夏日／夏夜／冬日／冬夜四張
     場景圖（大廳與個人房各四張，布置與碰撞遮擋幾何
     全同，只換窗外景、落雪與燈光：冬日關燈、壁爐
     不燃；夏夜為原底圖）。依系統時間自動切換、全員
     同步（s62 改制）：四景每 10 分鐘輪換一景，依序
     夏日→夏夜→冬日→冬夜→夏日……（以當日 00:00
     起算每 10 分鐘一格、格號 mod 4 對應順序，於
     :00／:10／:20… 整點切換），切換 2.8 秒交叉淡入。
     場景外深色背景＋漂浮粒子不變。無手動切換
     按鈕，玩家不能改自己畫面，只依系統時間同步。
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
   放在 assets/bin-data/pxart-01.txt … pxart-25.txt
   （每檔 <800KB，推送只需文字檔）。每行格式：
   key \t mime \t 片段序號 \t 片段總數 \t base64 片段，
   key 是原 pxart 相對路徑（如 hall-cozy.webp、
   occl/hall-長桌.png）。
   程式平行抓取文字檔，某張圖片段到齊就組回 data URL
   餵給先建好的 Image；繪製端 pxImgReady 判斷不變，
   底圖排在最前面幾批，先到先畫。 */
/* bin-data 內容沒變時不跟著 ?v= 版本戳換：保留瀏覽器
   快取，重載素材立刻到位、快照不用蓋太久（s65 只改
   程式，素材包維持 s64） */
const PX_BIN_VERSION="20261220s72"; /* s72 重打包：舊人物圖全刪，只剩場景＋遮擋 */
const PX_BIN_COUNT=11;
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
function pxPreload(){
  /* 四種狀態底圖＋各狀態遮擋層全預載，切換時不閃圖；
     bin-data 平行抓取，先到先畫（見 pixelDraw 的
     任一狀態底圖先行繪製） */
  [PX_MAPS.hall,PX_MAPS.courtyard].forEach(map=>
    PX_STATE_ORDER.forEach(id=>pxLoadImg(map.plates[id])));
  PX_STATE_ORDER.forEach(id=>PX_OCCL_KINDS.forEach(k=>
    pxLoadImg(pxOcclSrc({occl:k},id))));
  /* 生物角色是程式繪製，不需預載人物圖 */
}
function pxImgReady(img){
  return !!(img&&img.complete&&img.naturalWidth>0);
}

/* ================= 生物角色（s72 全面改版，s73 高清像素，s74 手腳一體式小擺動） =================
   舊人物（生圖像素骨骼）全部刪除，角色改為程式繪製
   的生物：史萊姆／毛球小精靈／貓耳糰子／幽靈小夥伴／
   小企鵝／小熊貓／小狐狸／小章魚／小機器人／小蘑菇人／
   小雪人／小火焰精靈／小水滴／小星星精靈／貓咪／狗狗／
   兔子／倉鼠共 18 種（資料在 app-core.js CREATURES）。
   身體是一整顆圓滾滾的形體、沒有手腳接點，不會破碎；
   動態靠彈跳、擠壓、伸展、前傾與小手小腳／觸手／
   翅膀／尾巴的連續擺動：走路依種類彈跳或搖擺、跑步
   前傾拉長、揮手、跳躍拉長、坐下壓扁攤開、被抓拉長
   掙扎、Z 巴（小手揮擊＋軌跡弧）、X 踢（腳掌伸出）、
   C 丟（舉起大便甩出）、V 抓（雙手抓＋甩圈前傾），
   表情 20 種（開心／大笑／愛心眼／害羞／驚訝／生氣／
   哭／暈眩／疼痛／打架／思考／睡著／得意酷／委屈／
   害怕／得意／翻白眼／吐舌／嘟嘴／興奮）畫在臉上，
   背面靠身體語言與特效。四方向：正面／背面／左側／
   右側依 faceX/faceY 判定，側面臉偏移＋尾巴／嘴喙
   輪廓、背面不畫臉只畫背部特徵，轉身時身體擠壓
   連續過渡不跳格。狀態欄位與舊版共用（act／waveT／
   gesture／grabbed／hurtT／expr…），真人靠 app-net
   既有廣播即時同步（presence 帶 look{creature,acc}、
   攻擊／揮手／跳躍／表情／待機動作廣播），不新增協定。
   繪製座標：原點＝腳底中心，單位 u＝生物全高
   （pxDrawCharSprite 以 hgt 傳入），身體約佔
   y -0.95..0、寬約 0.85u。 */
const crClamp=(v,a,b)=>v<a?a:v>b?b:v;
const crSmooth=(a,b,x)=>{ const t=crClamp((x-a)/(b-a),0,1);
  return t*t*(3-2*t); };
const crLerp=(a,b,t)=>a+(b-a)*t;
/* 每種生物的形體錨點：cy 身體中心、rx/ry 身體半徑、
   eyeY/eyeDX 眼睛、mouthY 嘴、topY 頭頂錨點、
   hop 走路彈跳幅度、waddle 搖擺幅度、float 漂浮、
   feet 有無小腳、arm 小手型態 */
const CR_SHAPE={
  slime:   {cy:-0.38,rx:0.45,ry:0.38,eyeY:-0.42,eyeDX:0.16,mouthY:-0.30,topY:-0.73,hop:1.25,waddle:0.3,float:0,feet:0,arm:"bump"},
  fluff:   {cy:-0.46,rx:0.42,ry:0.42,eyeY:-0.48,eyeDX:0.15,mouthY:-0.37,topY:-0.86,hop:0.8,waddle:0.5,float:0.5,feet:1,arm:"stub"},
  catear:  {cy:-0.44,rx:0.42,ry:0.40,eyeY:-0.46,eyeDX:0.16,mouthY:-0.35,topY:-0.80,hop:1.1,waddle:0.4,float:0,feet:1,arm:"stub"},
  ghost:   {cy:-0.50,rx:0.38,ry:0.44,eyeY:-0.56,eyeDX:0.14,mouthY:-0.45,topY:-0.92,hop:0.5,waddle:0.6,float:1,feet:0,arm:"bump"},
  penguin: {cy:-0.46,rx:0.37,ry:0.46,eyeY:-0.60,eyeDX:0.13,mouthY:-0.50,topY:-0.90,hop:0.45,waddle:1.3,float:0,feet:1,arm:"flipper"},
  redpanda:{cy:-0.44,rx:0.42,ry:0.40,eyeY:-0.48,eyeDX:0.16,mouthY:-0.36,topY:-0.82,hop:0.85,waddle:0.7,float:0,feet:1,arm:"stub"},
  fox:     {cy:-0.44,rx:0.40,ry:0.40,eyeY:-0.48,eyeDX:0.15,mouthY:-0.36,topY:-0.82,hop:0.9,waddle:0.6,float:0,feet:1,arm:"stub"},
  octopus: {cy:-0.54,rx:0.40,ry:0.38,eyeY:-0.56,eyeDX:0.15,mouthY:-0.45,topY:-0.90,hop:0.7,waddle:0.5,float:0.3,feet:0,arm:"tentacle"},
  robot:   {cy:-0.46,rx:0.38,ry:0.42,eyeY:-0.54,eyeDX:0.14,mouthY:-0.42,topY:-0.88,hop:0.35,waddle:0.4,float:0,feet:1,arm:"metal"},
  mushroom:{cy:-0.36,rx:0.31,ry:0.36,eyeY:-0.40,eyeDX:0.13,mouthY:-0.29,topY:-1.00,hop:0.95,waddle:0.9,float:0,feet:1,arm:"stub"},
  snowman: {cy:-0.44,rx:0.36,ry:0.44,eyeY:-0.70,eyeDX:0.11,mouthY:-0.56,topY:-0.94,hop:0.4,waddle:0.8,float:0,feet:0,arm:"stick"},
  flame:   {cy:-0.46,rx:0.36,ry:0.44,eyeY:-0.48,eyeDX:0.13,mouthY:-0.37,topY:-0.84,hop:0.6,waddle:0.5,float:1,feet:0,arm:"bump"},
  droplet: {cy:-0.42,rx:0.38,ry:0.42,eyeY:-0.44,eyeDX:0.14,mouthY:-0.33,topY:-0.82,hop:1.15,waddle:0.3,float:0,feet:1,arm:"bump"},
  star:    {cy:-0.48,rx:0.42,ry:0.42,eyeY:-0.50,eyeDX:0.14,mouthY:-0.39,topY:-0.92,hop:0.8,waddle:0.6,float:0.7,feet:1,arm:"stub"},
  cat:     {cy:-0.44,rx:0.42,ry:0.40,eyeY:-0.47,eyeDX:0.16,mouthY:-0.35,topY:-0.80,hop:0.85,waddle:0.6,float:0,feet:1,arm:"stub"},
  dog:     {cy:-0.44,rx:0.42,ry:0.40,eyeY:-0.50,eyeDX:0.16,mouthY:-0.35,topY:-0.82,hop:0.95,waddle:0.8,float:0,feet:1,arm:"stub"},
  rabbit:  {cy:-0.42,rx:0.38,ry:0.38,eyeY:-0.46,eyeDX:0.14,mouthY:-0.34,topY:-0.78,hop:1.35,waddle:0.3,float:0,feet:1,arm:"stub"},
  hamster: {cy:-0.42,rx:0.45,ry:0.40,eyeY:-0.46,eyeDX:0.16,mouthY:-0.34,topY:-0.80,hop:1.05,waddle:0.7,float:0,feet:1,arm:"stub"},
};
/* 姿勢求解：把人物狀態（移動／表情／待機動作／攻擊／
   受擊／被抓）換算成生物的擠壓伸展參數。包絡量
   （move/sit/wave…）以指數平滑追蹤，狀態切換連續
   不跳格；相位量（彈跳／擺手）直接由 walkPhase 與
   時間驅動，步頻跟著實際速度。狀態存 c.crRig。 */
function crPose(c,dt){
  const look=normalizeLook(c.look);
  const def=CREATURES[look.creature], sh=CR_SHAPE[def.kind];
  const fx=c.faceX||0, fy=c.faceY===undefined?1:c.faceY;
  const view=fy<-0.38?"back"
    :(Math.abs(fx)>0.55&&Math.abs(fy)<=0.75)?"side":"front";
  const dir=fx<0?-1:1;
  const t=(c._t!==undefined?c._t:elapsed)+(c.phase||0);
  const amp=reducedMotion?0.35:1;
  dt=(isFinite(dt)&&dt>0)?Math.min(dt,0.06):0.016;
  if(!c.crRig||!isFinite(c.crRig.move))
    c.crRig={move:0,run:0,sit:0,bow:0,shrug:0,dance:0,clap:0,
      cheer:0,stretch:0,wave:0,struggle:0,hurt:0,air:0,
      armL:0,armR:0,lean:0};
  const R=c.crRig;
  const act=(c.act&&elapsed-c.act.start<c.act.dur)?c.act:null;
  if(c.act&&!act) c.act=null;
  const struggle=!!(c.grabbed||c.thrownBy||c.flyingThrow
    ||c.struggleT>0);
  const gesture=(c.gestureT>0&&c.gesture)?c.gesture:null;
  const gElapsed=gesture
    ?Math.max(0,(c.gestureDur||1.8)-c.gestureT):0;
  const gPulse=gesture?Math.sin(Math.PI*crClamp(
    gElapsed/(c.gestureDur||1.8),0,1)):0;
  const sitEnv=gesture==="sit"
    ?crSmooth(0,0.45,gElapsed)*crSmooth(0,0.45,c.gestureT):0;
  const speed=c.groundSpeed||0;
  const moving=!!c.moving&&!c.hop&&!c.falling&&!struggle;
  const tgt={
    move:moving?1:0,
    run:moving&&speed>3.15?1:0,
    sit:sitEnv,
    bow:gesture==="bow"?gPulse:0,
    shrug:gesture==="shrug"?gPulse:0,
    dance:gesture==="dance"?gPulse:0,
    clap:gesture==="clap"?gPulse:0,
    cheer:gesture==="cheer"?gPulse:0,
    stretch:gesture==="stretch"?gPulse:0,
    wave:c.waveT>0?crClamp(Math.min(c.waveT,1.6-c.waveT)*2.5,0,1):0,
    struggle:struggle?1:0,
    hurt:crClamp(Math.max(c.hurtT||0,c.hurtVisualT||0),0,1),
    air:(c.hop||c.falling||c.jumpVisualT>0)?1:0,
  };
  const rate=(act||struggle)?26:13;
  const k=1-Math.exp(-rate*dt);
  for(const n in tgt) R[n]+=(tgt[n]-R[n])*k;
  /* 表情：動作狀態優先，其餘用 c.expr（20 種） */
  let expr=c.expr||"normal";
  if(struggle) expr="scared";
  else if(act||c.fightT>0) expr="fight";
  else if(tgt.hurt>0.25) expr="pain";
  else if(R.wave>0.3||R.dance>0.3||R.clap>0.3||R.cheer>0.3)
    expr="happy";
  else if(R.sit>0.6&&expr==="normal") expr="sleepy";
  /* 小手擺幅目標（s74 一體式小擺動：0＝垂放身體兩側
     下半部，正＝小幅往上擺、負＝小幅往下擺；全部
     收斂在約 -0.5..0.9，不再大角度轉動舉到臉邊，
     手永遠留在身體兩側下半部上下小擺） */
  const ph=c.walkPhase||0;
  let armL=Math.sin(t*2.2)*0.08*amp;
  let armR=-Math.sin(t*2.2)*0.08*amp;
  if(R.move>0.03){
    const sw=Math.sin(ph)*(0.34+0.18*R.run)*amp;
    armL=crLerp(armL,-sw,R.move);
    armR=crLerp(armR,sw,R.move);
  }
  if(c.isMe&&typeof atkChase!=="undefined"&&atkChase){
    armR=0.72; armL=-0.32; /* 追人時小手小幅擺著跑 */
  }
  let clap=R.clap, grab=0, kickExt=0, slapArc=0, poopHand=false;
  if(R.sit>0.03){ armL=crLerp(armL,0.18,R.sit);
    armR=crLerp(armR,0.18,R.sit); }
  if(R.bow>0.03){ armL=crLerp(armL,-0.28,R.bow);
    armR=crLerp(armR,-0.28,R.bow); }
  if(R.shrug>0.03){ armL=crLerp(armL,0.62,R.shrug);
    armR=crLerp(armR,0.62,R.shrug); }
  if(R.stretch>0.03){ armL=crLerp(armL,0.8,R.stretch);
    armR=crLerp(armR,0.8,R.stretch); }
  if(R.cheer>0.03){
    const a=0.74+Math.sin(t*9)*0.16*amp;
    armL=crLerp(armL,a,R.cheer); armR=crLerp(armR,a,R.cheer);
  }
  if(R.dance>0.03){
    armL=crLerp(armL,0.55+Math.sin(t*7.5)*0.38*amp,R.dance);
    armR=crLerp(armR,0.55+Math.cos(t*7.5)*0.38*amp,R.dance);
  }
  if(R.wave>0.03){
    armR=crLerp(armR,0.74+Math.sin(t*11)*0.2*amp,R.wave);
    armL=crLerp(armL,0.15,R.wave);
  }
  if(c.fightT>0){
    const b=Math.sin(t*12);
    armR=0.42+Math.max(0,b)*0.38*amp;
    armL=0.42+Math.max(0,-b)*0.38*amp;
  }
  if(R.air>0.03){
    armL=crLerp(armL,0.72+Math.sin(t*15)*0.16*amp,R.air);
    armR=crLerp(armR,0.72-Math.sin(t*15)*0.16*amp,R.air);
  }
  if(R.hurt>0.03){
    armL=crLerp(armL,0.58,R.hurt);
    armR=crLerp(armR,0.58,R.hurt);
  }
  if(expr==="think"&&!act&&!struggle) armR=0.66;
  if(expr==="shy"&&!act&&!struggle) clap=Math.max(clap,0.55);
  if(act){
    const p=crClamp((elapsed-act.start)/act.dur,0,1);
    const s=Math.sin(Math.PI*p);
    if(act.kind==="slap"){
      armR=p<0.35?0.85*crSmooth(0,0.35,p)
        :p<0.55?0.85-1.35*crSmooth(0.35,0.55,p)
        :-0.5*(1-crSmooth(0.55,1,p));
      armL=0.3*s;
      if(p>0.3&&p<0.75) slapArc=p;
    }else if(act.kind==="kick"){
      armL=0.5*s; armR=0.5*s;
      kickExt=p<0.3?-0.25*crSmooth(0,0.3,p)
        :p<0.52?crLerp(-0.25,1,crSmooth(0.3,0.52,p))
        :1-crSmooth(0.52,1,p);
      if(p>0.26&&p<0.78) slapArc=p;
    }else if(act.kind==="poop"){
      armR=p<0.32?0.88*crSmooth(0,0.32,p)
        :p<0.46?0.88-0.75*crSmooth(0.32,0.46,p)
        :0.13*(1-crSmooth(0.46,1,p));
      armL=0.28*s;
      poopHand=p<0.42;
    }else if(act.kind==="throw"){
      const e=p*act.dur;
      if(e<0.38){ grab=crSmooth(0,0.38,e); }
      else if(e<1.6){ armL=0.62+Math.sin(t*11)*0.16*amp;
        armR=0.62+Math.cos(t*11)*0.16*amp; }
      else{ const a=1-crSmooth(1.6,act.dur,e);
        armL=0.8*a; armR=0.8*a; }
    }
  }
  if(struggle){
    const f=(13+crClamp(c.grabSpeed||0,0,26)*0.4)*amp;
    armL=0.6+Math.sin(t*f)*0.34*amp;
    armR=0.6+Math.cos(t*f*1.13)*0.34*amp;
  }
  armL=crClamp(armL,-0.55,0.95);
  armR=crClamp(armR,-0.55,0.95);
  const kArm=1-Math.exp(-((act||struggle)?30:17)*dt);
  R.armL+=(armL-R.armL)*kArm;
  R.armR+=(armR-R.armR)*kArm;
  /* 彈跳／擠壓／伸展：體積大致守恆，落地壓扁、
     騰空拉長；種類決定彈跳與搖擺幅度 */
  const bouncePh=Math.abs(Math.sin(ph));
  let lift=0;
  if(R.move>0.03)
    lift+=bouncePh*(0.045+0.05*R.run)*sh.hop*R.move*amp;
  if(sh.float&&!R.sit)
    lift+=(0.035+Math.sin(t*2.3)*0.022)*sh.float*amp
      *(1-R.move*0.5);
  lift+=Math.abs(Math.sin(t*7.5))*0.055*R.dance*amp;
  lift+=Math.abs(Math.sin(t*9))*0.07*R.cheer*amp;
  lift+=Math.abs(Math.sin(t*5.5))*0.035*R.wave*amp;
  let sy=1+Math.sin(t*2.2)*0.014*amp; /* 呼吸 */
  if(R.move>0.03)
    sy+=R.move*(-0.085+0.155*bouncePh)*sh.hop*amp
      +R.run*0.03;
  sy*=1-0.24*R.sit; sy*=1-0.13*R.bow;
  sy*=1+0.15*R.stretch; sy*=1+0.17*R.struggle;
  sy*=1-0.15*R.hurt; sy*=1+0.09*R.air;
  if(struggle) sy*=1+Math.sin(t*24)*0.045*amp;
  if(expr==="laugh") sy*=1+Math.abs(Math.sin(t*10))*0.05*amp;
  if(expr==="sleepy") sy*=1-0.05;
  let sx=1-(sy-1)*0.72;
  sx*=1+0.10*R.sit; sx*=1+0.05*R.bow;
  /* 外部擠壓（落地／被抓的 sx/sy tween）疊上去 */
  sx*=crClamp(c.sx||1,0.78,1.28);
  sy*=crClamp(c.sy||1,0.78,1.28);
  /* 轉身擠壓：換方向瞬間身體壓窄再彈回，不跳格 */
  if(c.turnT>0) sx*=1-0.22*Math.sin(Math.PI
    *crClamp(1-c.turnT/0.09,0,1));
  /* 前傾／搖擺 */
  let lean=fx*0.11*R.move*(0.55+R.run)
    +Math.sin(ph)*0.085*sh.waddle*R.move*amp
    +Math.sin(t*1.6)*0.028*amp*(1-R.move)
    +Math.sin(t*7.5)*0.15*R.dance*amp
    +0.34*R.bow*(view==="side"?dir:1)
    -dir*0.22*R.hurt;
  if(act&&(act.kind==="slap"||act.kind==="poop"))
    lean+=dir*0.18*Math.sin(Math.PI
      *crClamp((elapsed-act.start)/act.dur,0,1));
  if(act&&act.kind==="kick")
    lean-=dir*0.12*Math.sin(Math.PI
      *crClamp((elapsed-act.start)/act.dur,0,1));
  if(act&&act.kind==="throw"){
    const e=(elapsed-act.start);
    lean+=e<0.38?dir*0.15*crSmooth(0,0.38,e)
      :e<1.6?dir*0.18+Math.sin(t*11)*0.07*amp:dir*0.08;
  }
  if(struggle) lean+=Math.sin(t*13)*0.16*amp;
  if(expr==="dizzy") lean+=Math.sin(t*4.5)*0.13*amp;
  if(expr==="sleepy") lean+=0.06+Math.sin(t*1.6)*0.05*amp;
  R.lean+=(lean-R.lean)*(1-Math.exp(-16*dt));
  const tremble=(expr==="scared"||struggle)
    ?Math.sin(t*38)*0.008*amp:0;
  return {def,sh,look,view,dir,fx,t,expr,
    blink:c.blinkT<0,talk:c.talkT>0?1:0,
    move:R.move,run:R.run,sit:R.sit,bow:R.bow,shrug:R.shrug,
    dance:R.dance,clap,grab,cheer:R.cheer,stretch:R.stretch,
    wave:R.wave,struggle:R.struggle,hurt:R.hurt,air:R.air,
    armL:R.armL,armR:R.armR,lean:R.lean,lift,sx,sy,
    phase:ph,kickExt,slapArc,poopHand,
    actKind:act?act.kind:null,tremble,amp};
}

/* ---- 繪製小工具（座標單位＝生物全高 u） ---- */
/* s79 光影（與家具物件同一光源）：光從左上來——
   左上高光、右下色階陰影；高光／陰影再疊當季
   光線色（夏日暖黃陽光、夏夜暖棕燈火、冬日冷白
   雪光、冬夜冷藍月色，與 pxShadowColor 四季陰影
   同表同節奏交叉漸變），生物像住在同一房間受
   同一盞光。hl＝高光色、sh＝陰影色、dim＝夜晚
   整體略壓暗貼合場景。之後新角色／物件光影
   一律走 crLight／crGrad，不要各自平塗。 */
const CR_LIGHT={
  "summer-day":{hl:PALETTE.warmYellow,sh:PALETTE.warmWood,dim:0},
  "summer-night":{hl:palMix(PALETTE.warmYellow,PALETTE.cream,0.3),
    sh:PALETTE.deepWood,dim:0.07},
  "winter-day":{hl:PALETTE.snowWhite,
    sh:palMix(PALETTE.skyBlue,PALETTE.milkTeaBrown,0.4),dim:0},
  "winter-night":{hl:palMix(PALETTE.skyBlue,PALETTE.snowWhite,0.4),
    sh:palMix(PALETTE.curtainBlue,PALETTE.deepWood,0.35),dim:0.1},
};
function crLight(){
  let from=CR_LIGHT["summer-night"],to=from,p=1;
  try{ /* PX 在本檔後段定義，繪製時已就緒；
          預覽等早期呼叫拿不到就用夏夜燈火 */
    from=CR_LIGHT[PX.fromState]||from;
    to=CR_LIGHT[PX.state]||from; p=PX.fade;
  }catch(e){}
  const e=p*p*(3-2*p);
  return {hl:palMix(from.hl,to.hl,e),
    sh:palMix(from.sh,to.sh,e),
    dim:from.dim+(to.dim-from.dim)*e};
}
/* 細筆畫描邊色（s79）：同色系深一階——以部位
   自身填色加深、再混一點生物深色暖化，不純黑、
   不灰；填色是漸層時退回生物深色 */
function crInk(def,fill){
  if(typeof fill==="string"&&fill[0]==="#")
    return palMix(palShade(fill,-0.42),
      def?def.dark:PALETTE.deepWood,0.32);
  return def?palMix(def.dark,def.c,0.18):PALETTE.deepWood;
}
function crGrad(g,def,cx,cy,rx,ry){
  /* 色階光影：光心在左上，往右下分四階硬邊
     （高光階→亮階→主色階→陰影階），像家具的
     像素色塊，不用平滑漸層（平滑＝貼紙感） */
  const L=crLight();
  const hi=palMix(def.light,L.hl,0.3);
  const mid=palMix(def.light,def.c,0.55);
  const base=L.dim?palMix(def.c,L.sh,L.dim):def.c;
  const shade=palMix(palMix(def.c,def.dark,0.55),L.sh,0.22);
  const deep=palMix(def.dark,L.sh,0.3);
  const gr=g.createRadialGradient(cx-rx*0.42,cy-ry*0.5,
    Math.max(0.04,rx*0.12),cx+rx*0.18,cy+ry*0.22,
    Math.max(rx,ry)*1.45);
  gr.addColorStop(0,hi); gr.addColorStop(0.3,hi);
  gr.addColorStop(0.31,mid); gr.addColorStop(0.56,mid);
  gr.addColorStop(0.57,base); gr.addColorStop(0.8,base);
  gr.addColorStop(0.81,shade); gr.addColorStop(0.94,shade);
  gr.addColorStop(0.95,deep); gr.addColorStop(1,deep);
  return gr;
}
function crStroke(g,def,w,fill){
  /* s79 細筆畫描邊：同色系深色、線寬收細
     （約 1 像素格）、濃度足夠看得見筆觸，
     不純黑不粗，跟家具細描邊同一畫風 */
  g.save(); g.globalAlpha*=0.85;
  g.strokeStyle=crInk(def,fill);
  g.lineWidth=(w||0.03)*0.62;
  g.lineJoin="round"; g.lineCap="round"; g.stroke();
  g.restore();
}
/* 圓潤形體路徑：橢圓半徑以正弦調變出果凍／毛球感，
   flat＝底部壓平（史萊姆／糰子坐地感） */
function crBlob(g,cx,cy,rx,ry,wob,ph,flat){
  const N=28,pts=[];
  for(let i=0;i<N;i++){
    const a=i/N*Math.PI*2;
    const m=1+(wob||0)*Math.sin(a*5+(ph||0))
      +(wob||0)*0.6*Math.sin(a*9-(ph||0)*1.7);
    let x=cx+Math.cos(a)*rx*m, y=cy+Math.sin(a)*ry*m;
    if(flat&&y>cy+ry*flat) y=cy+ry*flat
      +(y-cy-ry*flat)*0.22;
    pts.push([x,y]);
  }
  g.beginPath();
  for(let i=0;i<N;i++){
    const p=pts[i], q=pts[(i+1)%N];
    const mx=(p[0]+q[0])/2, my=(p[1]+q[1])/2;
    if(i===0) g.moveTo(mx,my);
    else g.quadraticCurveTo(p[0],p[1],mx,my);
  }
  g.closePath();
}
function crEll(g,x,y,rx,ry,rot,fill,def,ow){
  g.beginPath(); g.ellipse(x,y,rx,ry,rot||0,0,7);
  if(fill){ g.fillStyle=fill; g.fill(); }
  if(def) crStroke(g,def,ow||0.03,fill);
}
function crCapsule(g,x1,y1,x2,y2,w,fill,def){
  g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2);
  g.strokeStyle=fill; g.lineWidth=w; g.lineCap="round";
  g.stroke();
  if(def){ /* 細描邊只描兩側：用較寬深色墊底再蓋主色 */
    g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2);
    g.strokeStyle=fill; g.lineWidth=w*0.72; g.stroke();
  }
}
function crLimb(g,x1,y1,x2,y2,w,fill,def){
  g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2);
  g.save(); g.globalAlpha*=0.85;
  g.strokeStyle=crInk(def,fill); g.lineWidth=w+0.024;
  g.lineCap="round"; g.stroke(); g.restore();
  g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2);
  g.strokeStyle=fill; g.lineWidth=w; g.stroke();
}
function crTri(g,x1,y1,x2,y2,x3,y3,fill,def){
  g.beginPath(); g.moveTo(x1,y1); g.lineTo(x2,y2);
  g.lineTo(x3,y3); g.closePath();
  g.fillStyle=fill; g.fill();
  if(def) crStroke(g,def,0.03,fill);
}
function crHighlight(g,x,y,rx,ry,rot,a){
  g.save(); g.globalAlpha=a===undefined?0.42:a;
  g.fillStyle=palMix(palMix(PALETTE.snowWhite,
    PALETTE.cream,0.35),crLight().hl,0.35);
  g.beginPath(); g.ellipse(x,y,rx,ry,rot||-0.5,0,7);
  g.fill(); g.restore();
}
function crHeart(g,x,y,s,fill){
  g.beginPath();
  g.moveTo(x,y+s*0.85);
  g.bezierCurveTo(x-s*1.25,y+s*0.1,x-s*0.72,y-s*0.95,x,y-s*0.3);
  g.bezierCurveTo(x+s*0.72,y-s*0.95,x+s*1.25,y+s*0.1,x,y+s*0.85);
  g.closePath(); g.fillStyle=fill; g.fill();
}
function crStarShape(g,cx,cy,R,r,rot){
  g.beginPath();
  for(let i=0;i<10;i++){
    const rad=i%2?r:R, a=(rot||0)+i/10*Math.PI*2-Math.PI/2;
    const x=cx+Math.cos(a)*rad, y=cy+Math.sin(a)*rad;
    if(i===0) g.moveTo(x,y); else g.lineTo(x,y);
  }
  g.closePath();
}
/* ---- 表情（20 種）：眼睛＋眉毛＋嘴＋腮紅 ----
   臉中心 (fx,fy)、s＝臉縮放；side 時 far 眼縮小變淡 */
function crEye(g,x,y,s,style,blink,t,side,inkCol){
  const ink=inkCol||palShade(PALETTE.deepWood,-0.55);
  g.save(); g.translate(x,y); g.scale(s,s);
  g.lineCap="round"; g.lineJoin="round";
  const dot=(dx,dy,r)=>{
    g.fillStyle=ink; g.beginPath();
    g.ellipse(dx||0,dy||0,r||0.032,(r||0.032)*1.25,0,0,7);
    g.fill();
    g.fillStyle=palMix(PALETTE.snowWhite,PALETTE.cream,0.45); g.beginPath();
    g.arc((dx||0)-0.011,(dy||0)-0.016,0.011,0,7); g.fill();
  };
  const arc=(up)=>{
    g.strokeStyle=ink; g.lineWidth=0.027; g.beginPath();
    if(up) g.arc(0,0.018,0.042,Math.PI*1.12,Math.PI*1.88);
    else g.arc(0,-0.03,0.042,Math.PI*0.14,Math.PI*0.86);
    g.stroke();
  };
  if(blink&&(style==="normal"||style==="cool"
      ||style==="smug"||style==="think"||style==="eyeroll"
      ||style==="pout"||style==="plead")){
    arc(false);
  }else switch(style){
    case "happy": case "laugh": case "tongue":
      arc(true); break;
    case "love": crHeart(g,0,0,0.045,palMix(PALETTE.roseRed,PALETTE.redCarpet,0.35)); break;
    case "excited":
      crStarShape(g,0,0,0.052,0.024,0);
      g.fillStyle=palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45); g.fill(); break;
    case "shy": dot(side*0.016,0.02,0.028); break;
    case "surprised": case "scared": {
      g.fillStyle=palMix(PALETTE.snowWhite,PALETTE.cream,0.45); g.beginPath();
      g.ellipse(0,0,0.045,0.055,0,0,7); g.fill();
      g.strokeStyle=ink; g.lineWidth=0.014; g.stroke();
      dot(0,style==="scared"?-0.012:0.004,0.02);
      break; }
    case "angry": case "fight": {
      g.strokeStyle=ink; g.lineWidth=0.022; g.beginPath();
      g.moveTo(-side*0.045,-0.045);
      g.lineTo(side*0.04,0.005); g.stroke();
      dot(side*0.008,0.028,0.026);
      break; }
    case "cry": case "pain": {
      g.strokeStyle=ink; g.lineWidth=0.021; g.beginPath();
      g.moveTo(-0.042,-0.038); g.lineTo(0.04,0.01);
      g.moveTo(-0.042,0.045); g.lineTo(0.04,0.005);
      g.stroke();
      break; }
    case "dizzy": {
      g.strokeStyle=ink; g.lineWidth=0.016; g.beginPath();
      for(let i=0;i<=26;i++){
        const a=i/26*Math.PI*4.4, r=0.004+i/26*0.042;
        const px=Math.cos(a)*r, py=Math.sin(a)*r;
        if(i===0) g.moveTo(px,py); else g.lineTo(px,py);
      }
      g.stroke();
      break; }
    case "sleepy": arc(false); break;
    case "cool": case "smug": {
      g.strokeStyle=ink; g.lineWidth=0.02; g.beginPath();
      g.moveTo(-0.045,-0.028); g.lineTo(0.045,-0.02);
      g.stroke(); dot(side*0.014,0.012,0.026);
      break; }
    case "plead": {
      dot(0,-0.008,0.042);
      g.fillStyle=palMix(PALETTE.snowWhite,PALETTE.cream,0.45); g.beginPath();
      g.arc(0.016,0.014,0.012,0,7); g.fill();
      break; }
    case "eyeroll": dot(0,-0.03,0.028); break;
    case "think": dot(side*0.02,0,0.03); break;
    case "pout": dot(side*0.018,0.012,0.028); break;
    default: dot(0,0,0.033);
  }
  g.restore();
}
function crMouth(g,x,y,s,expr,talk,t){
  const ink=palMix(PALETTE.deepWood,PALETTE.redCarpet,0.35);
  g.save(); g.translate(x,y); g.scale(s,s);
  g.lineCap="round"; g.lineJoin="round";
  const open=(w,h,tongue)=>{
    g.beginPath();
    g.moveTo(-w,0); g.quadraticCurveTo(0,h*1.5,w,0);
    g.quadraticCurveTo(0,h*0.35,-w,0); g.closePath();
    g.fillStyle=palMix(PALETTE.redCarpet,PALETTE.deepWood,0.3); g.fill();
    if(tongue){ g.fillStyle=palMix(PALETTE.peachPink,PALETTE.roseRed,0.25); g.beginPath();
      g.ellipse(0,h*0.52,w*0.55,h*0.34,0,0,7); g.fill(); }
  };
  const talkOpen=talk?0.5+0.5*Math.sin(t*13):0;
  switch(expr){
    case "laugh": case "excited": open(0.062,0.075,true); break;
    case "happy": case "love": case "cheer":
      if(talkOpen>0.45) open(0.045,0.05,true);
      else { g.strokeStyle=ink; g.lineWidth=0.027;
        g.beginPath(); g.arc(0,-0.012,0.042,
          Math.PI*0.15,Math.PI*0.85); g.stroke(); }
      break;
    case "surprised": case "scared": case "sleepy":
      g.fillStyle=palMix(PALETTE.redCarpet,PALETTE.deepWood,0.3); g.beginPath();
      g.ellipse(0,0.012,0.026,expr==="sleepy"?0.034:0.04,
        0,0,7); g.fill();
      break;
    case "angry": case "fight":
      open(0.05,0.055,false); break;
    case "cry": case "dizzy": case "pain": {
      g.strokeStyle=ink; g.lineWidth=0.019; g.beginPath();
      for(let i=0;i<=4;i++){
        const px=-0.045+i*0.0225;
        const py=(i%2?-0.016:0.012);
        if(i===0) g.moveTo(px,py); else g.lineTo(px,py);
      }
      g.stroke();
      break; }
    case "shy": case "plead":
      g.fillStyle=palMix(PALETTE.redCarpet,PALETTE.deepWood,0.3); g.beginPath();
      g.ellipse(0,0.01,0.018,0.022,0,0,7); g.fill();
      break;
    case "cool": case "smug":
      g.strokeStyle=ink; g.lineWidth=0.02; g.beginPath();
      g.moveTo(-0.04,0.012);
      g.quadraticCurveTo(0.02,0.03,0.048,-0.012); g.stroke();
      break;
    case "tongue": {
      g.strokeStyle=ink; g.lineWidth=0.02; g.beginPath();
      g.arc(0,-0.014,0.04,Math.PI*0.15,Math.PI*0.85);
      g.stroke();
      g.fillStyle=palMix(PALETTE.peachPink,PALETTE.roseRed,0.25); g.beginPath();
      g.ellipse(0.012,0.045,0.026,0.034,0.15,0,7); g.fill();
      g.strokeStyle=palMix(PALETTE.roseRed,PALETTE.peachPink,0.4); g.lineWidth=0.012; g.stroke();
      break; }
    case "pout":
      g.strokeStyle=ink; g.lineWidth=0.02; g.beginPath();
      g.arc(0,0.03,0.026,Math.PI*1.15,Math.PI*1.85);
      g.stroke();
      break;
    case "think": case "eyeroll":
      g.strokeStyle=ink; g.lineWidth=0.019; g.beginPath();
      g.moveTo(-0.036,0.008); g.lineTo(0.036,0.004);
      g.stroke();
      break;
    default:
      if(talkOpen>0.4) open(0.04,0.045,true);
      else { g.strokeStyle=ink; g.lineWidth=0.027;
        g.beginPath(); g.arc(0,-0.01,0.036,
          Math.PI*0.18,Math.PI*0.82); g.stroke(); }
  }
  g.restore();
}
function crFace(g,P,fx,fy,faceS){
  const def=P.def, sh=P.sh, expr=P.expr;
  const side=P.view==="side";
  const eyeDX=sh.eyeDX*(side?0.8:1)*faceS;
  const eyeY=fy+(sh.eyeY-sh.cy)*faceS;
  const mouthY=fy+(sh.mouthY-sh.cy)*faceS;
  /* 腮紅 */
  const blushA={shy:0.75,happy:0.45,love:0.7,excited:0.55,
    laugh:0.5,plead:0.55,pout:0.65,tongue:0.5}[expr];
  const blushBase=def.kind==="ghost"||def.kind==="snowman"
    ||def.kind==="robot"?0.4:0.32;
  g.save();
  g.globalAlpha=blushA!==undefined?blushA:blushBase;
  g.fillStyle=palMix(PALETTE.peachPink,PALETTE.roseRed,0.3);
  [-1,1].forEach(s=>{
    if(side&&s===-P.dir) g.globalAlpha*=0.45;
    g.beginPath();
    g.ellipse(fx+s*eyeDX*1.55,eyeY+0.085*faceS,
      0.052*faceS,0.032*faceS,0,0,7);
    g.fill();
  });
  g.restore();
  if(expr==="pout"){ /* 鼓起的臉頰 */
    [-1,1].forEach(s=>{
      crEll(g,fx+s*eyeDX*1.7,mouthY-0.01,
        0.07*faceS,0.06*faceS,0,def.light,def,0.02);
    });
  }
  /* 眉毛（驚訝／委屈／害怕上揚，思考一邊挑） */
  if(["surprised","plead","scared","think"].includes(expr)){
    g.strokeStyle=palShade(PALETTE.deepWood,-0.35); g.lineWidth=0.017*faceS;
    g.lineCap="round";
    [-1,1].forEach(s=>{
      const lift=expr==="think"&&s<0?0.028:0.012;
      g.beginPath();
      g.moveTo(fx+s*eyeDX-0.04*faceS,eyeY-(0.085+lift)*faceS);
      g.quadraticCurveTo(fx+s*eyeDX,eyeY-(0.115+lift)*faceS,
        fx+s*eyeDX+0.04*faceS,eyeY-(0.085+lift)*faceS);
      g.stroke();
    });
  }
  /* 眼睛：側面 far 眼縮小變淡，near 眼完整 */
  [-1,1].forEach(s=>{
    const far=side&&s===-P.dir;
    g.save();
    if(far) g.globalAlpha=0.5;
    crEye(g,fx+s*eyeDX,eyeY,faceS*(far?0.78:1),
      expr,P.blink,P.t,s);
    g.restore();
  });
  /* 哭：淚珠串 */
  if(expr==="cry"){
    g.fillStyle=palAlpha(palMix(PALETTE.lakeTeal,PALETTE.skyBlue,0.4),.9);
    [-1,1].forEach(s=>{
      for(let i=0;i<3;i++){
        const yy=eyeY+(0.07+i*0.075)*faceS
          +((P.t*0.55+i*0.33)%1)*0.03;
        g.beginPath();
        g.ellipse(fx+s*eyeDX*1.25,yy,0.02*faceS,
          0.032*faceS,s*0.25,0,7);
        g.fill();
      }
    });
  }
  if(expr==="scared"){ /* 冷汗 */
    g.fillStyle=palAlpha(palMix(PALETTE.mint,PALETTE.snowWhite,0.45),.95);
    g.beginPath();
    g.ellipse(fx+eyeDX*1.9,eyeY-0.1*faceS,
      0.024*faceS,0.04*faceS,0.35,0,7);
    g.fill();
  }
  /* 嘴（企鵝嘴喙／雪人胡蘿蔔在各自形體段畫，
     這裡跳過；機器人螢幕臉在形體段畫） */
  if(def.kind!=="penguin"&&def.kind!=="robot")
    crMouth(g,fx,mouthY,faceS,expr,P.talk,P.t);
}
/* ---- 小手／小腳（s74 一體式小擺動） ----
   手腳跟身體一體：根部藏在身體裡面（肢體先畫、
   身體後畫蓋住根部），手只錨在身體兩側下半部，
   依擺幅小幅度上下擺＋一點點外擺，不繞肩大角度
   轉動，手不會舉到臉邊、不會拚到臉上。手掌／
   爪尖在身體後畫，壓著身體邊緣，看起來像從
   身體長出來的一體小手。像素風／比例／色調不變。 */
function crShoulder(P,side){
  const k=P.def.kind, sh=P.sh;
  const y=k==="snowman"?-0.52:k==="octopus"?-0.34
    :k==="penguin"?-0.44:k==="mushroom"?-0.3:sh.cy+0.14;
  return [side*sh.rx*0.45,y]; /* 根部在身體裡面 */
}
function crHandPos(P,side){
  const sh=P.sh;
  const a=crClamp(side<0?P.armL:P.armR,-0.55,0.95);
  const [sx,sy]=crShoulder(P,side);
  /* 型態差異只留一點外伸／下垂，位置一律在
     身體兩側下半部：擺幅只換算成小幅上下移 */
  const out={stub:0.01,bump:-0.01,flipper:0.03,
    tentacle:0.05,metal:0.01,stick:0.05}[sh.arm]||0.01;
  const drop={stub:0,bump:0.01,flipper:0.02,
    tentacle:0.05,metal:0,stick:0.04}[sh.arm]||0;
  let hx=side*(sh.rx*1.04+out+Math.max(0,a)*0.045);
  let hy=sy+0.17+drop-a*0.13;
  /* 保險：手不高于身體中心、不進到臉的範圍 */
  hy=Math.max(hy,sh.cy-0.02);
  if(P.clap>0.02){ /* 拍手／害羞：雙掌貼在肚子前小拍 */
    const osc=Math.abs(Math.sin(P.t*16))*0.07;
    hx=crLerp(hx,side*(0.08+osc),P.clap);
    hy=crLerp(hy,sh.cy+0.2,P.clap);
  }
  if(P.grab>0.02){ /* V 抓：雙掌往前低抓 */
    hx=crLerp(hx,side*0.17,P.grab);
    hy=crLerp(hy,sh.cy+0.24,P.grab);
  }
  return [hx,hy,sx,sy];
}
/* 肢體段：在身體之前畫，根部被身體蓋住藏起來 */
function crArmLimb(g,P,side,far){
  const def=P.def, sh=P.sh;
  const [hx,hy,sx,sy]=crHandPos(P,side);
  const col=far?def.dark:def.c;
  g.save();
  if(far) g.globalAlpha=0.75;
  if(sh.arm==="tentacle"){
    const mx=(sx+hx)/2+side*0.07;
    const my=(sy+hy)/2+Math.sin(P.t*6+side*2)*0.02*P.amp;
    g.beginPath(); g.moveTo(sx,sy);
    g.quadraticCurveTo(mx,my,hx,hy);
    g.strokeStyle=def.dark; g.lineWidth=0.165;
    g.lineCap="round"; g.stroke();
    g.beginPath(); g.moveTo(sx,sy);
    g.quadraticCurveTo(mx,my,hx,hy);
    g.strokeStyle=col; g.lineWidth=0.125; g.stroke();
  }else if(sh.arm==="stick"){
    crLimb(g,sx,sy,hx,hy,0.045,PALETTE.deepWood,
      {dark:palShade(PALETTE.deepWood,-0.25)});
  }else if(sh.arm==="metal"){
    crLimb(g,sx,sy,hx,hy,0.1,far?palMix(PALETTE.mint,PALETTE.milkTeaBrown,0.45):palMix(PALETTE.mint,PALETTE.cream,0.45),def);
  }else if(sh.arm==="stub"){
    crLimb(g,sx,sy,hx,hy,0.115,col,def);
  }
  /* flipper／bump 是整片貼在身體側邊的一體小手，
     不畫肢體段，整片在 crArmTip 錨在手位小擺 */
  g.restore();
  return [hx,hy];
}
/* 手掌／爪尖：在身體之後畫，壓著身體邊緣 */
function crArmTip(g,P,side,far){
  const def=P.def, sh=P.sh;
  const [hx,hy,sx,sy]=crHandPos(P,side);
  const a=crClamp(side<0?P.armL:P.armR,-0.55,0.95);
  const col=far?def.dark:def.c;
  g.save();
  if(far) g.globalAlpha=0.75;
  if(sh.arm==="flipper"){
    /* 鰭片錨在身體側邊，只小角度上下拍 */
    g.translate(hx,hy); g.scale(side,1);
    g.rotate(1.02-a*0.42);
    g.beginPath();
    g.moveTo(-0.2,0);
    g.quadraticCurveTo(0.05,-0.11,0.24,0.01);
    g.quadraticCurveTo(0.05,0.1,-0.2,0);
    g.closePath();
    g.fillStyle=col; g.fill();
    crStroke(g,def,0.024);
  }else if(sh.arm==="tentacle"){
    const mx=(sx+hx)/2+side*0.07;
    const my=(sy+hy)/2+Math.sin(P.t*6+side*2)*0.02*P.amp;
    g.fillStyle=def.belly;
    [0.72,0.92].forEach(u=>{
      const x=crLerp(crLerp(sx,mx,u),crLerp(mx,hx,u),u);
      const y=crLerp(crLerp(sy,my,u),crLerp(my,hy,u),u);
      g.beginPath(); g.arc(x,y,0.026,0,7); g.fill();
    });
    crEll(g,hx,hy,0.062,0.062,0,col,def,0.02);
  }else if(sh.arm==="stick"){
    g.strokeStyle=PALETTE.deepWood; g.lineWidth=0.038;
    g.lineCap="round";
    g.beginPath();
    g.moveTo(hx,hy); g.lineTo(hx+side*0.08,hy-0.05);
    g.moveTo(hx,hy); g.lineTo(hx+side*0.09,hy+0.04);
    g.stroke();
  }else if(sh.arm==="metal"){
    crEll(g,hx,hy,0.07,0.07,0,palMix(PALETTE.snowWhite,PALETTE.mint,0.25),def,0.02);
  }else if(sh.arm==="bump"){
    g.translate(hx,hy);
    g.rotate(side*(0.38-a*0.3));
    crEll(g,0,0,0.17,0.105,0,col,def,0.024);
    crHighlight(g,-0.05,-0.04,0.07,0.03,-0.4,0.4);
  }else{ /* stub 小手掌 */
    crEll(g,hx,hy,0.078,0.078,0,
      def.kind==="cat"||def.kind==="dog"
        ||def.kind==="fox"||def.kind==="redpanda"
        ?def.belly:def.light,def,0.022);
  }
  g.restore();
  return [hx,hy];
}
function crFeet(g,P){
  const def=P.def, sh=P.sh;
  if(!sh.feet&&P.kickExt<=0.02) return;
  const footCol={penguin:palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45),robot:palMix(PALETTE.tealSofa,PALETTE.milkTeaBrown,0.35),
    star:palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45),droplet:palMix(PALETTE.lakeTeal,PALETTE.curtainBlue,0.45),mushroom:palShade(PALETTE.warmWood,-0.15),
    catear:palMix(PALETTE.peachPink,PALETTE.milkTeaBrown,0.45),fluff:palMix(PALETTE.peachPink,PALETTE.milkTeaBrown,0.45),hamster:palMix(PALETTE.peachPink,PALETTE.milkTeaBrown,0.45),
    rabbit:palMix(PALETTE.cream,PALETTE.peachPink,0.4)}[def.kind]||def.dark;
  const ph=P.phase;
  [-1,1].forEach(side=>{
    const step=side<0?Math.max(0,Math.sin(ph))
      :Math.max(0,-Math.sin(ph));
    let x=side*0.19, y=-0.035, rx=0.13, ry=0.062, rot=0;
    if(def.kind==="rabbit") rx=0.165;
    if(P.view==="side") x=side*0.13+P.dir*0.03;
    y-=step*(0.05+0.035*P.run)*P.move*P.amp;
    x+=P.view==="side"
      ?P.dir*Math.cos(ph)*(side<0?1:-1)*0.045*P.move:0;
    if(P.sit>0.02){
      x=crLerp(x,side*0.31,P.sit);
      y=crLerp(y,-0.045,P.sit);
      rx*=1+0.25*P.sit; ry*=1+0.3*P.sit;
      rot=side*0.22*P.sit;
    }
    if(P.air>0.02){
      y=crLerp(y,-0.11,P.air);
      x=crLerp(x,side*0.16,P.air);
      rot=side*0.2*P.air;
    }
    if(P.struggle>0.02){
      const kick=Math.sin(P.t*17+(side<0?0:Math.PI));
      y-=Math.max(0,kick)*0.08*P.struggle;
      x+=side*Math.abs(kick)*0.035*P.struggle;
    }
    if(sh.feet) crEll(g,x,y,rx,ry,rot,footCol,def,0.024);
  });
  /* X 踢：小腳往側下方小伸（根部藏身體裡，
     不高踢、不大角度），腳掌只到身體側邊低處 */
  if(P.kickExt>0.02){
    const e=P.kickExt, dir=P.dir;
    const x=dir*(0.26+0.26*e), y=-0.08-0.13*e;
    crLimb(g,dir*0.16,-0.1,x,y,0.13,def.c,def);
    crEll(g,x+dir*0.05,y,0.15,0.1,dir*-0.22,
      sh.feet?footCol:def.light,def,0.026);
  }
}
/* ---- 尾巴／翅膀等身體後方特徵 ---- */
function crTail(g,P){
  const def=P.def, k=def.kind, t=P.t;
  const side=P.view==="side", back=P.view==="back";
  const wag=Math.sin(t*(P.wave>0.2||P.expr==="happy"
    ||P.expr==="excited"?13:5.5))*0.09*P.amp;
  const tx=side?-P.dir*0.36:0.34, ty=-0.14;
  if(k==="fluff"){ /* 小翅膀拍動 */
    const flap=Math.sin(t*(P.move>0.3?19:7))*0.35*P.amp;
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      g.save();
      g.translate(s*0.36,-0.56);
      g.rotate(s*(0.7+flap*(s<0?1:-1)*0.4));
      crEll(g,s*0.16,0,0.21,0.1,s*0.2,palMix(PALETTE.snowWhite,PALETTE.cream,0.45),def,0.022);
      crEll(g,s*0.12,0.055,0.15,0.07,s*0.2,palMix(PALETTE.cream,PALETTE.peachPink,0.3),null);
      g.restore();
    });
    return;
  }
  if(k==="star"){ /* 星光暈＋閃爍 */
    const gr=g.createRadialGradient(0,-0.48,0.1,0,-0.48,0.66);
    gr.addColorStop(0,palAlpha(palMix(PALETTE.lemonYellow,PALETTE.cream,0.4),.30));
    gr.addColorStop(1,palAlpha(palMix(PALETTE.lemonYellow,PALETTE.cream,0.4),0));
    g.fillStyle=gr;
    g.beginPath(); g.arc(0,-0.48,0.66,0,7); g.fill();
    g.fillStyle=palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.4),.9);
    for(let i=0;i<4;i++){
      const a=t*1.4+i*Math.PI/2;
      const x=Math.cos(a)*0.58, y=-0.48+Math.sin(a)*0.5;
      crStarShape(g,x,y,0.045,0.018,a);
      g.fill();
    }
    return;
  }
  if(k==="flame"){ /* 火星上飄 */
    for(let i=0;i<5;i++){
      const u=((t*0.45+i*0.23)%1);
      const x=Math.sin(i*7.3+t*2)*0.34;
      const y=-0.15-u*0.85;
      g.save(); g.globalAlpha=(1-u)*0.8;
      g.fillStyle=i%2?palMix(PALETTE.warmYellow,PALETTE.cream,0.35):palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45);
      g.beginPath(); g.arc(x,y,0.028*(1-u*0.5),0,7);
      g.fill(); g.restore();
    }
    return;
  }
  if(k==="catear"||k==="cat"){
    const bx=back?0.1:tx, by=-0.12;
    g.beginPath(); g.moveTo(bx*0.55,by);
    g.quadraticCurveTo(bx+wag,-0.3,bx*0.92+wag*1.6,-0.52);
    g.strokeStyle=crInk(def,def.c); g.lineWidth=0.142;
    g.lineCap="round"; g.stroke();
    g.beginPath(); g.moveTo(bx*0.55,by);
    g.quadraticCurveTo(bx+wag,-0.3,bx*0.92+wag*1.6,-0.52);
    g.strokeStyle=def.c; g.lineWidth=0.11; g.stroke();
    if(k==="cat"){
      g.strokeStyle=def.dark; g.lineWidth=0.045;
      [0.55,0.78].forEach(u=>{
        const x=crLerp(bx*0.55,bx*0.92+wag*1.6,u)+wag*u;
        const y=crLerp(by,-0.52,u)-0.04;
        g.beginPath(); g.moveTo(x-0.05,y+0.05);
        g.lineTo(x+0.05,y-0.03); g.stroke();
      });
    }
    crEll(g,bx*0.92+wag*1.6,-0.54,0.075,0.075,0,
      def.accent,def,0.02);
    return;
  }
  if(k==="dog"){
    const bx=back?0.12:tx;
    g.beginPath(); g.moveTo(bx*0.55,-0.14);
    g.quadraticCurveTo(bx+wag*1.8,-0.3,
      bx*0.95+wag*2.6,-0.46);
    g.strokeStyle=crInk(def,def.c); g.lineWidth=0.132;
    g.lineCap="round"; g.stroke();
    g.beginPath(); g.moveTo(bx*0.55,-0.14);
    g.quadraticCurveTo(bx+wag*1.8,-0.3,
      bx*0.95+wag*2.6,-0.46);
    g.strokeStyle=def.c; g.lineWidth=0.1; g.stroke();
    return;
  }
  if(k==="fox"||k==="redpanda"){
    /* 大尾巴：側面在身後、背面置中、正面側邊露出 */
    const bx=back?0.05:(side?-P.dir*0.42:0.4);
    const rot=(back?0.15:(side?P.dir:1)*0.65)+wag;
    g.save(); g.translate(bx,-0.3); g.rotate(rot);
    crEll(g,0,0,0.19,0.38,0,def.c,def,0.028);
    if(k==="fox"){
      crEll(g,0,0.3,0.17,0.2,0,palMix(PALETTE.cream,PALETTE.snowWhite,0.5),null);
    }else{
      g.strokeStyle=def.dark; g.lineWidth=0.07;
      [-0.18,0.02,0.22].forEach(yy=>{
        g.beginPath();
        g.moveTo(-0.19,yy); g.quadraticCurveTo(0,yy+0.07,0.19,yy);
        g.stroke();
      });
      crEll(g,0,0.36,0.14,0.13,0,def.belly,null);
    }
    g.restore();
    return;
  }
  if(k==="rabbit"||k==="hamster"){
    if(back||side)
      crEll(g,side?-P.dir*0.34:0,-0.16,
        k==="rabbit"?0.14:0.09,k==="rabbit"?0.14:0.09,
        0,palMix(PALETTE.snowWhite,PALETTE.cream,0.45),def,0.022);
    return;
  }
  if(k==="penguin"&&back){
    crTri(g,-0.12,-0.1,0.12,-0.1,0,0.02,def.dark,def);
  }
}

/* ---- 身體形體（18 種） ---- */
function crEars(g,P){
  const def=P.def, k=def.kind, t=P.t;
  const side=P.view==="side";
  const flop=Math.sin(P.phase)*0.1*P.move
    +Math.sin(t*2.2)*0.04;
  if(k==="catear"||k==="cat"||k==="fox"){
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      const ex=s*0.24+(side?P.dir*0.05:0);
      const tall=k==="fox"?0.3:0.24;
      crTri(g,ex-0.13,-0.74,ex+0.13,-0.74,
        ex+s*0.03,-0.74-tall,def.c,def);
      crTri(g,ex-0.07,-0.76,ex+0.07,-0.76,
        ex+s*0.02,-0.76-tall*0.62,palMix(PALETTE.cream,PALETTE.peachPink,0.45),null);
      if(k==="fox")
        crTri(g,ex+s*0.03-0.055,-0.74-tall*0.72,
          ex+s*0.03+0.055,-0.74-tall*0.72,
          ex+s*0.03,-0.74-tall,def.accent,null);
    });
  }else if(k==="redpanda"||k==="hamster"){
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      const ex=s*0.28+(side?P.dir*0.04:0);
      crEll(g,ex,-0.8,0.13,0.13,0,
        k==="redpanda"?def.belly:def.c,def,0.026);
      crEll(g,ex,-0.8,0.07,0.07,0,
        k==="redpanda"?def.accent:palMix(PALETTE.cream,PALETTE.peachPink,0.45),null);
    });
  }else if(k==="rabbit"){
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      const ex=s*0.15+(side?P.dir*0.04:0);
      const lean=s*0.16+flop*(s<0?1:-0.7)
        +(P.struggle?Math.sin(t*17+s)*0.22:0)
        -(P.view==="side"?P.dir*0.12*P.move:0);
      g.save(); g.translate(ex,-0.76); g.rotate(lean);
      crEll(g,0,-0.17,0.085,0.21,0,def.c,def,0.026);
      crEll(g,0,-0.17,0.042,0.15,0,palMix(PALETTE.cream,PALETTE.peachPink,0.45),null);
      g.restore();
    });
  }else if(k==="dog"){
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      const ex=s*0.45+(side?P.dir*0.03:0);
      g.save(); g.translate(ex,-0.68);
      g.rotate(s*0.28+flop*s*0.6);
      crEll(g,0,0.17,0.125,0.26,0,def.accent,def,0.026);
      g.restore();
    });
  }
}
function crBody(g,P){
  const def=P.def, sh=P.sh, k=def.kind, t=P.t;
  const side=P.view==="side", back=P.view==="back";
  const rx=sh.rx*(side?0.94:1), ry=sh.ry, cy=sh.cy;
  const wob={fluff:0.05,slime:0.028,catear:0.016,
    hamster:0.02,ghost:0.014}[k]||0.012;
  const flat={slime:0.8,catear:0.9,hamster:0.92,
    droplet:0.9,cat:0.94,dog:0.94,fox:0.94,
    redpanda:0.94,rabbit:0.94}[k]||0;
  crEars(g,P);
  if(k==="ghost"){
    /* 幽靈：圓頂＋波浪裙襬，半透明 */
    g.save(); g.globalAlpha=0.94;
    g.beginPath();
    g.moveTo(-rx,-0.18);
    g.quadraticCurveTo(-rx-0.02,cy-ry,0,cy-ry);
    g.quadraticCurveTo(rx+0.02,cy-ry,rx,-0.18);
    const hemY=-0.1+Math.sin(t*3.2)*0.015*P.amp;
    for(let i=0;i<4;i++){
      const x0=rx-i*(rx*2/4), x1=rx-(i+1)*(rx*2/4);
      g.quadraticCurveTo((x0+x1)/2,
        hemY+(i%2?0.075:-0.045)
          +Math.sin(t*4.4+i*1.7)*0.018*P.amp,
        x1,hemY);
    }
    g.closePath();
    g.fillStyle=crGrad(g,def,0,cy,rx,ry); g.fill();
    crStroke(g,def,0.028);
    g.restore();
    crHighlight(g,-0.16,-0.72,0.11,0.06,-0.5,0.65);
    return;
  }
  if(k==="robot"){
    /* 圓角機身＋螢幕臉＋天線＋耳罩＋胸燈 */
    const rr=(x,y,w,h,r)=>{
      g.beginPath();
      g.moveTo(x+r,y); g.lineTo(x+w-r,y);
      g.quadraticCurveTo(x+w,y,x+w,y+r);
      g.lineTo(x+w,y+h-r);
      g.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
      g.lineTo(x+r,y+h);
      g.quadraticCurveTo(x,y+h,x,y+h-r);
      g.lineTo(x,y+r);
      g.quadraticCurveTo(x,y,x+r,y);
      g.closePath();
    };
    /* 天線（燈號呼吸閃爍） */
    const sway=Math.sin(t*3.4)*0.05*P.amp
      +Math.sin(P.phase)*0.08*P.move;
    crLimb(g,0,-0.86,sway,-1.04,0.04,palMix(PALETTE.mint,PALETTE.milkTeaBrown,0.45),def);
    const lit=0.55+0.45*Math.sin(t*4.2);
    g.save(); g.globalAlpha=0.35+0.4*lit;
    g.fillStyle=palMix(PALETTE.warmYellow,PALETTE.cream,0.35);
    g.beginPath(); g.arc(sway,-1.07,0.085,0,7); g.fill();
    g.restore();
    crEll(g,sway,-1.07,0.055,0.055,0,
      lit>0.5?palMix(PALETTE.warmYellow,PALETTE.cream,0.35):palMix(PALETTE.coralOrange,PALETTE.warmYellow,0.45),def,0.02);
    /* 耳罩 */
    [-1,1].forEach(s=>{
      if(side&&s===-P.dir) return;
      rr(s*0.38-0.055,-0.62,0.11,0.2,0.05);
      g.fillStyle=def.accent; g.fill(); crStroke(g,def,0.022);
    });
    rr(-rx,-0.88,rx*2,0.84,0.17);
    const L=crLight();
    const gr=g.createLinearGradient(-rx,-0.88,rx,-0.04);
    const rHi=palMix(def.light,L.hl,0.3);
    const rMid=palMix(def.light,def.c,0.55);
    const rSh=palMix(palMix(def.c,def.dark,0.55),L.sh,0.22);
    gr.addColorStop(0,rHi); gr.addColorStop(0.32,rHi);
    gr.addColorStop(0.33,rMid); gr.addColorStop(0.6,rMid);
    gr.addColorStop(0.61,def.c); gr.addColorStop(0.84,def.c);
    gr.addColorStop(0.85,rSh); gr.addColorStop(1,rSh);
    g.fillStyle=gr; g.fill(); crStroke(g,def,0.03);
    if(back){
      rr(-0.24,-0.74,0.48,0.44,0.08);
      g.fillStyle=palMix(PALETTE.mint,PALETTE.cream,0.35); g.fill(); crStroke(g,def,0.022);
      g.strokeStyle=def.dark; g.lineWidth=0.03;
      [-0.62,-0.52,-0.42].forEach(yy=>{
        g.beginPath(); g.moveTo(-0.16,yy);
        g.lineTo(0.16,yy); g.stroke();
      });
      crEll(g,0,-0.2,0.07,0.07,0,def.accent,def,0.02);
      return;
    }
    /* 螢幕臉 */
    const fx=side?P.dir*0.07:0;
    rr(fx-0.27,-0.78,0.54,0.44,0.13);
    g.fillStyle=palShade(PALETTE.tealSofa,-0.62); g.fill();
    g.strokeStyle=def.dark; g.lineWidth=0.024; g.stroke();
    crHighlight(g,fx-0.14,-0.7,0.12,0.045,-0.45,0.28);
    /* 發光眼睛＋嘴（表情同其他生物，換螢幕色） */
    g.save();
    g.shadowColor=PALETTE.warmYellow; g.shadowBlur=0.05;
    const eyeS=0.92;
    [-1,1].forEach(s=>{
      const far=side&&s===-P.dir;
      g.save(); if(far) g.globalAlpha=0.45;
      /* 以亮色重畫眼睛：先畫深色版再疊亮點太複雜，
         直接用 crEye 後以 screen 合成提亮 */
      crEye(g,fx+s*sh.eyeDX*(side?0.8:1),sh.eyeY,
        eyeS*(far?0.78:1),P.expr,P.blink,t,s,palMix(PALETTE.lemonYellow,PALETTE.snowWhite,0.45));
      g.restore();
    });
    g.restore();
    /* 螢幕嘴：亮色線條 */
    g.save();
    g.translate(fx,sh.mouthY); g.scale(0.95,0.95);
    g.strokeStyle=PALETTE.warmYellow; g.lineWidth=0.024;
    g.lineCap="round";
    const ex=P.expr;
    g.beginPath();
    if(["happy","laugh","love","excited","tongue"].includes(ex))
      g.arc(0,-0.015,0.05,Math.PI*0.12,Math.PI*0.88);
    else if(["angry","fight","cry","pain","dizzy"].includes(ex)){
      g.moveTo(-0.045,0.02);
      g.quadraticCurveTo(0,-0.025,0.045,0.02);
    }else if(["surprised","scared","sleepy","shy"].includes(ex)){
      g.arc(0,0.008,0.026,0,7);
    }else if(ex==="cool"||ex==="smug"){
      g.moveTo(-0.04,0.012);
      g.quadraticCurveTo(0.02,0.032,0.05,-0.012);
    }else{
      g.moveTo(-0.04,0.005); g.lineTo(0.04,0.005);
    }
    g.stroke();
    g.restore();
    /* 胸燈 */
    crEll(g,0,-0.2,0.075,0.075,0,def.accent,def,0.02);
    crHeart(g,0,-0.2,0.038,palMix(PALETTE.roseRed,PALETTE.redCarpet,0.35));
    return;
  }
  if(k==="mushroom"){
    /* 菌柄身體 */
    crBlob(g,0,cy,rx,ry,wob,t*2.2,0.9);
    g.fillStyle=crGrad(g,def,0,cy,rx,ry); g.fill();
    crStroke(g,def,0.028);
    crEll(g,0,-0.18,0.17,0.13,0,def.belly,null);
    /* 菇傘 */
    const capY=-0.6, capRx=0.52*(side?0.94:1);
    g.beginPath();
    g.moveTo(-capRx,capY);
    g.quadraticCurveTo(-capRx*0.92,capY-0.42,0,capY-0.44);
    g.quadraticCurveTo(capRx*0.92,capY-0.42,capRx,capY);
    g.quadraticCurveTo(0,capY+0.13,-capRx,capY);
    g.closePath();
    const gr=g.createRadialGradient(-0.18,capY-0.34,0.08,
      0,capY-0.1,0.62);
    const capHi=palMix(palMix(PALETTE.coralOrange,
      PALETTE.cream,0.35),crLight().hl,0.25);
    const capSh=palMix(PALETTE.redCarpet,PALETTE.deepWood,0.25);
    gr.addColorStop(0,capHi); gr.addColorStop(0.34,capHi);
    gr.addColorStop(0.35,def.accent);
    gr.addColorStop(0.72,def.accent);
    gr.addColorStop(0.73,capSh); gr.addColorStop(1,capSh);
    g.fillStyle=gr; g.fill();
    g.save(); g.globalAlpha*=0.85;
    g.strokeStyle=crInk(def,def.accent); g.lineWidth=0.019;
    g.lineJoin="round"; g.stroke(); g.restore();
    g.fillStyle=palAlpha(PALETTE.snowWhite,.92);
    [[-0.3,-0.82,0.075],[0.05,-0.95,0.09],[0.33,-0.8,0.065],
     [-0.08,-0.72,0.05],[0.22,-0.68,0.042]].forEach(([x,y,r])=>{
      g.beginPath(); g.ellipse(x,y,r,r*0.78,0,0,7); g.fill();
    });
    crHighlight(g,-0.24,-0.9,0.13,0.05,-0.45,0.45);
    return;
  }
  if(k==="snowman"){
    crEll(g,0,-0.27,0.36,0.31,0,
      crGrad(g,def,0,-0.27,0.36,0.31),def,0.028);
    crEll(g,0,-0.68,0.275,0.26,0,
      crGrad(g,def,0,-0.68,0.275,0.26),def,0.028);
    if(!back){
      /* 煤炭鈕扣 */
      g.fillStyle=palShade(PALETTE.milkTeaBrown,-0.55);
      [-0.36,-0.22].forEach(yy=>{
        g.beginPath(); g.arc(0,yy,0.032,0,7); g.fill();
      });
      /* 胡蘿蔔鼻 */
      if(side){
        crTri(g,P.dir*0.08,-0.66,P.dir*0.08,-0.56,
          P.dir*0.42,-0.6,def.accent,
          {dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
      }else{
        crTri(g,-0.045,-0.65,0.045,-0.65,0,-0.46,
          def.accent,{dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
      }
    }
    crHighlight(g,-0.13,-0.82,0.09,0.045,-0.5,0.7);
    return;
  }
  if(k==="flame"||k==="droplet"){
    const tipSway=Math.sin(t*(k==="flame"?9:3.4))*0.045*P.amp
      -(side?P.dir*0.1*P.move:0);
    const tipY=k==="flame"?-1.04:-1.0;
    g.beginPath();
    g.moveTo(tipSway,tipY);
    g.bezierCurveTo(rx*0.95,-0.72,rx,-0.34,rx*0.72,-0.12);
    g.quadraticCurveTo(0,0.04,-rx*0.72,-0.12);
    g.bezierCurveTo(-rx,-0.34,-rx*0.8,-0.7,tipSway,tipY);
    g.closePath();
    g.fillStyle=crGrad(g,def,0,cy,rx,ry+0.14); g.fill();
    crStroke(g,def,0.028);
    if(k==="flame"){
      /* 內焰 */
      g.beginPath();
      g.moveTo(tipSway*0.6,-0.82);
      g.bezierCurveTo(0.24,-0.6,0.26,-0.3,0.15,-0.13);
      g.quadraticCurveTo(0,-0.05,-0.13,-0.14);
      g.bezierCurveTo(-0.26,-0.3,-0.22,-0.58,tipSway*0.6,-0.82);
      g.closePath();
      g.fillStyle=palAlpha(palMix(PALETTE.lemonYellow,PALETTE.cream,0.4),.9); g.fill();
    }else{
      crEll(g,0.1,-0.24,0.07,0.09,0,
        palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.55),.4),null);
      crEll(g,-0.14,-0.36,0.04,0.05,0,
        palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.55),.5),null);
    }
    crHighlight(g,-0.15,-0.62,0.09,0.14,-0.35,0.55);
    return;
  }
  if(k==="star"){
    const rot=Math.sin(t*2.2)*0.05*P.amp
      +Math.sin(P.phase)*0.07*P.move;
    crStarShape(g,0,cy,0.52,0.315,rot);
    g.fillStyle=crGrad(g,def,0,cy,0.45,0.45); g.fill();
    g.strokeStyle=crInk(def,def.c); g.lineWidth=0.045;
    g.lineJoin="round"; g.stroke();
    crStarShape(g,0,cy,0.52,0.315,rot);
    g.fillStyle=crGrad(g,def,0,cy,0.45,0.45); g.fill();
    crHighlight(g,-0.14,-0.72,0.1,0.05,-0.5,0.55);
    return;
  }
  if(k==="octopus"){
    /* 觸手裙襬（身體下方一排波浪觸手） */
    for(let i=0;i<5;i++){
      const x=-0.3+i*0.15;
      const sway=Math.sin(t*5.2+i*1.3)*0.035*P.amp
        +Math.sin(P.phase+i)*0.03*P.move;
      g.beginPath(); g.moveTo(x,-0.26);
      g.quadraticCurveTo(x+sway,-0.12,x+sway*1.7,-0.03);
      g.strokeStyle=crInk(def,def.c); g.lineWidth=0.142;
      g.lineCap="round"; g.stroke();
      g.beginPath(); g.moveTo(x,-0.26);
      g.quadraticCurveTo(x+sway,-0.12,x+sway*1.7,-0.03);
      g.strokeStyle=def.c; g.lineWidth=0.115; g.stroke();
    }
    crBlob(g,0,cy,rx,ry,wob,t*2.2,0.72);
    g.fillStyle=crGrad(g,def,0,cy,rx,ry); g.fill();
    crStroke(g,def,0.028);
    g.fillStyle=palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.55),.45);
    [[-0.22,-0.76,0.05],[0.16,-0.84,0.04],[0.28,-0.66,0.035]]
      .forEach(([x,y,r])=>{
        g.beginPath(); g.arc(x,y,r,0,7); g.fill();
      });
    crHighlight(g,-0.17,-0.74,0.11,0.055,-0.5,0.55);
    return;
  }
  /* ---- 通用圓滾滾身體 ---- */
  crBlob(g,0,cy,rx,ry,wob,t*2.2,flat);
  g.fillStyle=crGrad(g,def,0,cy,rx,ry); g.fill();
  crStroke(g,def,0.03);
  if(k==="slime"){
    g.save(); g.globalAlpha=0.5;
    crEll(g,0.08,-0.3,0.17,0.13,0,def.light,null);
    g.restore();
    g.fillStyle=palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.55),.55);
    [[-0.2,-0.52,0.04],[0.24,-0.44,0.03],[-0.05,-0.64,0.026]]
      .forEach(([x,y,r])=>{
        g.beginPath(); g.arc(x,y,r,0,7); g.fill();
      });
  }
  /* 肚皮 */
  if(["penguin","redpanda","fox","cat","dog","rabbit",
      "hamster","catear","fluff"].includes(k)&&!back){
    const bellyY=k==="penguin"?-0.34:-0.24;
    crEll(g,side?P.dir*0.05:0,bellyY,
      k==="penguin"?0.24:0.23,k==="penguin"?0.3:0.2,
      0,def.belly,null);
  }
  if(k==="penguin"&&!back){
    /* 臉部白斑＋嘴喙 */
    const fx=side?P.dir*0.1:0;
    crEll(g,fx,-0.62,0.24,0.2,0,def.belly,null);
    const open=["laugh","excited","surprised","scared",
      "angry","fight"].includes(P.expr);
    if(side){
      crTri(g,fx+P.dir*0.14,-0.56,fx+P.dir*0.14,-0.44,
        fx+P.dir*0.38,-0.5,def.accent,{dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
    }else if(open){
      crTri(g,-0.07,-0.53,0.07,-0.53,0,-0.42,
        def.accent,{dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
      crTri(g,-0.055,-0.44,0.055,-0.44,0,-0.36,
        palMix(PALETTE.warmWood,PALETTE.cream,0.25),{dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
    }else{
      crTri(g,-0.075,-0.545,0.075,-0.545,0,-0.435,
        def.accent,{dark:palMix(PALETTE.warmWood,PALETTE.deepWood,0.35)});
    }
  }
  if(k==="redpanda"&&!back){
    /* 奶油臉罩＋淚紋 */
    const fx=side?P.dir*0.08:0;
    crEll(g,fx,-0.47,0.29,0.25,0,def.belly,null);
    g.strokeStyle=palAlpha(palShade(PALETTE.deepWood,-0.2),.65); g.lineWidth=0.026;
    g.lineCap="round";
    [-1,1].forEach(s=>{
      g.beginPath();
      g.moveTo(fx+s*0.15,-0.42);
      g.quadraticCurveTo(fx+s*0.185,-0.34,fx+s*0.165,-0.29);
      g.stroke();
    });
  }
  if((k==="fox"||k==="dog"||k==="hamster")&&!back){
    /* 口鼻部奶油斑 */
    const fx=side?P.dir*0.14:0;
    crEll(g,fx,-0.34,0.19,0.14,0,def.belly,null);
  }
  if(k==="hamster"&&!back){
    /* 鼓鼓頰囊 */
    [-1,1].forEach(s=>{
      crEll(g,s*0.3,-0.36,0.14,0.12,0,def.light,def,0.02);
    });
  }
  if(k==="cat"){
    /* 額頭虎斑 */
    g.save(); g.globalAlpha*=0.75;
    g.strokeStyle=crInk(def,def.c); g.lineWidth=0.034;
    g.lineCap="round";
    [-0.13,0,0.13].forEach((x,i)=>{
      g.beginPath();
      g.moveTo(x,-0.82);
      g.lineTo(x*0.85,-0.82+(i===1?0.13:0.1));
      g.stroke();
    }); g.restore();
  }
  if(k==="dog"&&!back){
    /* 眼罩斑 */
    crEll(g,side?P.dir*0.16:0.17,-0.52,0.13,0.12,0.2,
      palAlpha(PALETTE.warmWood,.55),null);
  }
  if(k==="fluff"){
    /* 頭頂小芽 */
    g.strokeStyle=palMix(PALETTE.mint,PALETTE.tealSofa,0.45); g.lineWidth=0.035;
    g.lineCap="round";
    g.beginPath(); g.moveTo(0,-0.86);
    g.quadraticCurveTo(0.02,-0.94,0.05,-0.97); g.stroke();
    crEll(g,0.1,-0.98,0.075,0.04,-0.5,palMix(PALETTE.mint,PALETTE.warmYellow,0.25),null);
    crEll(g,-0.03,-0.99,0.065,0.036,0.5,palMix(PALETTE.mint,PALETTE.lemonYellow,0.35),null);
  }
  crHighlight(g,-rx*0.42,cy-ry*0.52,0.11,0.055,-0.5,0.5);
  /* 鼻子（臉部特徵，背面不畫） */
  if(!back){
    const fx=side?P.dir*0.12:0;
    if(k==="cat"||k==="catear"||k==="rabbit"){
      crTri(g,fx-0.035,-0.42,fx+0.035,-0.42,fx,-0.375,
        palMix(PALETTE.roseRed,PALETTE.peachPink,0.4),null);
    }else if(k==="dog"||k==="fox"||k==="redpanda"
        ||k==="hamster"){
      crEll(g,fx+(side?P.dir*0.1:0),-0.41,0.05,0.038,0,
        palShade(PALETTE.deepWood,-0.55),null);
      crHighlight(g,fx+(side?P.dir*0.1:0)-0.015,-0.425,
        0.016,0.01,-0.4,0.8);
    }
    if(k==="rabbit"){
      /* 兔牙 */
      g.fillStyle=palMix(PALETTE.snowWhite,PALETTE.cream,0.45);
      g.strokeStyle=palMix(PALETTE.peachPink,PALETTE.milkTeaBrown,0.45); g.lineWidth=0.014;
      g.beginPath();
      g.rect(fx-0.032,-0.325,0.064,0.07);
      g.fill(); g.stroke();
      g.beginPath(); g.moveTo(fx,-0.325);
      g.lineTo(fx,-0.255); g.stroke();
    }
    if(k==="cat"||k==="catear"){
      /* 鬍鬚 */
      g.strokeStyle=palAlpha(palShade(PALETTE.milkTeaBrown,-0.35),.55);
      g.lineWidth=0.014; g.lineCap="round";
      [-1,1].forEach(s=>{
        if(side&&s===-P.dir) return;
        [-0.03,0.015].forEach(dy=>{
          g.beginPath();
          g.moveTo(fx+s*0.2,-0.38+dy);
          g.lineTo(fx+s*0.42,-0.4+dy*2.2);
          g.stroke();
        });
      });
    }
  }
}
/* ---- 生物主繪製：原點腳底、單位 u ----
   s73 高清像素風：先把同一套程式繪製（動作／表情／
   表情完全不變）畫進離屏畫布，再以最近鄰放大貼回，
   邊緣呈像素格。s78 再提高渲染解析度：像素格約
   1.55 畫布 px（密度上限 208→256，大預覽也不糊），
   邊緣銳利不模糊；不套 saturate/brightness 濾鏡
   （螢光感來源、也會讓邊緣發糊），顏色一律引用
   app-core.js 色盤常數 PALETTE（鮮豔明亮不螢光
   不灰暗）。s79 筆畫與光影：細筆畫同色系深描邊
   （crStroke／crInk，不純黑不粗）；身體色階漸層
   （crGrad 左上高光→右下陰影階）；離屏像素再做
   crPixelShade——左上高光、右下色階陰影疊四季
   光線色（與家具同光源），加 Bayer 抖動像素紋理
   與色階量化，表面像家具一樣有像素筆觸與光影
   層次，不再是平滑貼紙。像素格 1.55px 與場景圖
   家具像素密度一致、高清不模糊。投影只留極淡
   一層貼地分離感，不再用大 shadowBlur 糊住輪廓。
   手腳一體式小擺動與放大 1.4 倍的顯示比例
   （pxDrawCharSprite hgt）全保留不變。 */
function crDrawVector(g,P){
  const def=P.def, sh=P.sh;
  g.save();
  g.translate(P.tremble,-P.lift);
  g.rotate(P.lean);
  g.scale(P.sx,P.sy);
  const side=P.view==="side", back=P.view==="back";
  const fx=side?P.dir*0.12:P.fx*0.035;
  crTail(g,P);
  crFeet(g,P);
  /* 一體式小手：肢體段先畫、身體蓋住根部；
     手掌後畫壓著身體邊緣上下小擺 */
  if(side){
    crArmLimb(g,P,-P.dir,true); /* 遠側小手在身體後 */
    crArmLimb(g,P,P.dir,false);
  }else{
    crArmLimb(g,P,-1,false);
    crArmLimb(g,P,1,false);
  }
  crBody(g,P);
  let handR=null;
  if(side){
    crArmTip(g,P,-P.dir,true);
    const h=crArmTip(g,P,P.dir,false);
    if(P.dir>0) handR=h;
  }else{
    crArmTip(g,P,-1,false);
    handR=crArmTip(g,P,1,false);
  }
  if(!back&&def.kind!=="robot")
    crFace(g,P,fx,sh.cy,1);
  /* Z 巴／X 踢軌跡弧 */
  if(P.slapArc>0){
    const p=P.slapArc;
    g.save();
    g.strokeStyle=palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.5),
      0.85*(1-crSmooth(0.58,0.78,p)));
    g.lineWidth=0.045; g.lineCap="round";
    g.beginPath();
    if(P.actKind==="kick")
      g.arc(0,-0.14,0.55,-0.45,0.45);
    else
      g.arc(P.dir*0.3,-0.32,0.4,
        P.dir>0?-1.9:-1.2,P.dir>0?-0.5:-2.6);
    g.stroke();
    g.restore();
  }
  /* C 丟：出手前手上舉著大便 */
  if(P.poopHand&&handR){
    g.save();
    g.font="0.34px sans-serif";
    g.textAlign="center"; g.textBaseline="middle";
    g.fillText("💩",handR[0]+0.06,handR[1]-0.08);
    g.restore();
  }
  g.restore();
}
const CR_PX={main:null,density:0};
function crPxCanvas(key,w,h){
  let cv=CR_PX[key];
  if(!cv){ cv=document.createElement("canvas"); CR_PX[key]=cv; }
  if(cv.width!==w||cv.height!==h){ cv.width=w; cv.height=h; }
  return cv;
}
/* s79 像素光影＋紋理（離屏像素格上做，1 格＝
   1 像素點）：依位置分階——左上往當季高光色提亮、
   右下往當季陰影色壓深（階梯式色階、不是平滑
   漸層），再以 4x4 Bayer 抖動＋色階量化打出
   表面像素紋理，跟家具的色塊筆觸同一質感。
   只處理不透明的身體像素（alpha>=160），光暈／
   火星／邊緣半透明像素不動，不會糊邊或髒掉。 */
const CR_BAYER=[0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
function crPixelShade(og,w,h){
  let img;
  try{ img=og.getImageData(0,0,w,h); }catch(e){ return; }
  const d=img.data, L=crLight();
  const hl=palRGB(L.hl), sh=palRGB(L.sh), Q=26;
  /* 對角光階表：s=x+y 越小越靠左上（受光）、
     越大越靠右下（陰影），量化成 0.25 一階 */
  const band=new Float32Array(w+h);
  for(let sIdx=0;sIdx<w+h;sIdx++){
    const f=crClamp((0.46-sIdx/(w+h))*2.1,-1,1);
    band[sIdx]=Math.round(f*4)/4;
  }
  for(let y=0;y<h;y++){
    const brow=(y&3)*4;
    let i=y*w*4;
    for(let x=0;x<w;x++,i+=4){
      if(d[i+3]<160) continue;
      const f=band[x+y];
      let r=d[i],g=d[i+1],b=d[i+2];
      if(f>0){ const t=f*0.15;
        r+=(hl[0]-r)*t; g+=(hl[1]-g)*t; b+=(hl[2]-b)*t;
      }else if(f<0){ const t=-f*0.16;
        r+=(sh[0]-r)*t; g+=(sh[1]-g)*t; b+=(sh[2]-b)*t;
      }
      if(L.dim){ const t=L.dim*0.55;
        r+=(sh[0]-r)*t; g+=(sh[1]-g)*t; b+=(sh[2]-b)*t;
      }
      /* 抖動幅度隨亮度收：近白（雪人／幽靈／肚皮）
         不打出灰點，中间色保留像素紋理 */
      const dit=(CR_BAYER[brow+(x&3)]-7.5)/15*Q*0.85
        *(1-(r+g+b)/765*0.65);
      d[i]=crClamp(Math.round((r+dit)/Q)*Q,0,255);
      d[i+1]=crClamp(Math.round((g+dit)/Q)*Q,0,255);
      d[i+2]=crClamp(Math.round((b+dit)/Q)*Q,0,255);
    }
  }
  og.putImageData(img,0,0);
}
function crDraw(g,P){
  const m=(g.getTransform)?g.getTransform():null;
  const scale=m?Math.hypot(m.a,m.b):0;
  if(!scale||scale<8){ crDrawVector(g,P); return; }
  /* s78 高清細像素：像素格約 1.55 畫布 px，邊緣
     銳利不模糊；上限 256 讓大預覽也保持高清 */
  const density=Math.max(64,Math.min(256,
    Math.round(scale/1.55)));
  const bx=-1.02, by=-1.38, bw=2.04, bh=1.62;
  const w=Math.ceil(bw*density), h=Math.ceil(bh*density);
  const off=crPxCanvas("main",w,h),
    og=off.getContext("2d",{willReadFrequently:true});
  og.setTransform(1,0,0,1,0,0);
  og.clearRect(0,0,w,h);
  og.imageSmoothingEnabled=true;
  og.setTransform(density,0,0,density,
    -bx*density,-by*density);
  crDrawVector(og,P);
  crPixelShade(og,w,h);
  g.save();
  g.imageSmoothingEnabled=false;
  /* 描邊是細筆畫同色系深色（不純黑不粗，見
     crStroke）；投影只留極淡一層（舊版大
     shadowBlur 會糊住輪廓），腳底另有 pxShadow。
     不套 saturate/brightness 濾鏡，顏色由色盤
     PALETTE 本身決定（不螢光不灰暗） */
  /* 陰影規則：自身主色加深半透明、不純黑；
     模糊收極小，像素邊緣高清不糊 */
  g.shadowColor=pxShadowColor(P.def.c,.28);
  g.shadowBlur=Math.max(0.8,scale*0.01);
  g.shadowOffsetX=scale*0.006;
  g.shadowOffsetY=scale*0.012;
  g.drawImage(off,bx,by,bw,bh);
  g.restore();
}
function pxDrawCreature(g,c,dt,hgt){
  const P=crPose(c,dt);
  g.save();
  g.scale(hgt,hgt);
  crDraw(g,P);
  g.restore();
}
/* 預覽／縮圖：同一套繪製，假人物狀態驅動 */
function crPreviewChar(look,view,expr,t,blink){
  const face={front:[0,1],back:[0,-1],
    side:[1,0],sideL:[-1,0]}[view]||[0,1];
  return {look:normalizeLook(look),faceX:face[0],
    faceY:face[1],face:face[0]<0?-1:1,phase:0,_t:t,
    walkPhase:t*2,expr:expr||"normal",
    blinkT:blink?-1:2,talkT:0,moving:false,
    groundSpeed:0,waveT:0,fightT:0,gestureT:0,
    grabbed:false,hop:null,falling:false,sx:1,sy:1,
    turnT:0,crRig:null};
}
function drawCreatureCanvas(g,look,view,expr,t,blink,w,h){
  const c=crPreviewChar(look,view,expr,t,blink);
  const P=crPose(c,0.016);
  const u=Math.min(w,h)*0.86;
  g.save();
  g.translate(w/2,h*0.94);
  /* 地面影子：生物自身主色加深半透明 */
  g.fillStyle=pxShadowColor(
    CREATURES[normalizeLook(look).creature].c,.3);
  g.beginPath();
  g.ellipse(0,0,u*0.34,u*0.09,0,0,7);
  g.fill();
  g.scale(u,u);
  crDraw(g,P);
  g.restore();
}
function pxCharDataURL(look,view,expr,blink){
  const cv=document.createElement("canvas");
  cv.width=460; cv.height=700;
  drawCreatureCanvas(cv.getContext("2d"),look,view,
    expr||"normal",1.3,blink,460,700);
  return cv.toDataURL();
}
function drawCreatureThumb(cv,look){
  const g=cv.getContext("2d");
  g.clearRect(0,0,cv.width,cv.height);
  drawCreatureCanvas(g,look,"front","happy",1.3,false,
    cv.width,cv.height);
}
/* ============ 日夜＋季節（s52；s62 改制，依系統時間
   全員同步）四景每 10 分鐘輪換一景，依序夏日→
   夏夜→冬日→冬夜→夏日……：以當日 00:00 起算，
   每 10 分鐘一格（00:00 夏日、00:10 夏夜、00:20
   冬日、00:30 冬夜、00:40 回夏日），格號 mod 4
   對應 PX_STATE_ORDER。大家看同一時鐘，同一時間
   看到同一狀態；切換時新舊場景圖 2.8 秒交叉淡入。
   無手動切換按鈕，玩家不能改自己畫面。
   場景圖本身已畫好窗外景／落雪／燈光（冬日關燈），
   程式不再疊色調濾鏡；只保留窗外動態粒子（夏夜
   螢光／冬日窗外飄雪＋窗霜）、夜晚燈火光暈，與場
   景外深色背景＋漂浮粒子（不隨狀態改變）。 */
const PX={canvas:null,ctx:null,dpr:1,night:0,
  stars:[],motes:[],season:"summer",
  state:null,fromState:null,fade:1,readyFrames:0};
function pxAutoStateId(date){
  const slot=Math.floor(
    (date.getHours()*60+date.getMinutes())/10)
    %PX_STATE_ORDER.length;
  return PX_STATE_ORDER[slot];
}
function pxTargetStateId(){
  return pxAutoStateId(new Date());
}
function pxStatePlatesReady(id){
  return pxImgReady(pxLoadImg(PX_MAPS.hall.plates[id]))
    &&pxImgReady(pxLoadImg(PX_MAPS.courtyard.plates[id]));
}
function pxUpdateState(dt){
  const target=pxTargetStateId();
  if(!PX.state){
    PX.state=PX.fromState=target; PX.fade=1;
    PX.night=PX_STATES[target].night;
    PX.season=PX_STATES[target].season;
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
        g.fillStyle=palAlpha(PALETTE.snowWhite,
          (0.45+0.35*sz)*(1-0.25*night));
        g.beginPath();
        g.arc(x,y,(1.6+sz*1.8)*unit,0,7); g.fill();
      }else{
        const blink=0.55+0.45*Math.sin(t*2.2+ph*3);
        const a=(0.08+0.92*night)*blink;
        const col=i%2?palRGB(PALETTE.mint).join(",")
          :palRGB(PALETTE.lemonYellow).join(",");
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
      g.strokeStyle=palAlpha(PALETTE.snowWhite,.20);
      g.lineWidth=Math.max(6,16*unit);
      g.shadowColor=palAlpha(PALETTE.snowWhite,.55);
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
/* 四季陰影（s78）：角色／物件陰影＝自身主色加深
   半透明，再疊當季光線色，與場景圖家具陰影同
   光源和諧——夏日暖黃（陽光）、夏夜暖棕（燈火）、
   冬日冷白（雪光）、冬夜冷藍（月色）。t＝光線色
   混入比例、a＝陰影濃度倍率（夜晚略深、白天略淡）；
   四景切換交叉淡入時陰影色同步漸變，不跳色。
   之後新角色／新物件陰影一律走 pxShadowColor。 */
const PX_SHADOW_LIGHT={
  "summer-day":{c:PALETTE.warmYellow,t:0.30,a:0.92},
  "summer-night":{c:PALETTE.deepWood,t:0.34,a:1.08},
  "winter-day":{c:PALETTE.snowWhite,t:0.34,a:0.85},
  "winter-night":{c:palMix(PALETTE.curtainBlue,
    PALETTE.skyBlue,0.35),t:0.36,a:1.05},
};
function pxShadowColor(hex,alpha){
  const from=PX_SHADOW_LIGHT[PX.fromState]
    ||PX_SHADOW_LIGHT["summer-night"];
  const to=PX_SHADOW_LIGHT[PX.state]||from;
  const p=PX.fade,e=p*p*(3-2*p);
  const light=palMix(from.c,to.c,e);
  const t=from.t+(to.t-from.t)*e;
  const a=from.a+(to.a-from.a)*e;
  return palAlpha(palMix(palShade(hex,-0.45),light,t),
    Math.min(1,alpha*a));
}
/* 貼地陰影：自身主色加深＋當季光線色（color＝
   角色／物件主色，未給用深木），不純黑、邊緣銳利 */
function pxShadow(g,x,y,rx,alpha,color){
  g.fillStyle=pxShadowColor(color||PALETTE.deepWood,alpha);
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
function pxDrawCharSprite(g,c,dt){
  const sup=supportAt(c.pos.x,c.pos.z);
  const shadowY=Math.min(sup.h,c.pos.y);
  const above=Math.max(0,c.pos.y-shadowY);
  const sp=P(c.pos.x,shadowY+0.02,c.pos.z);
  const shScale=clamp(1-above*0.15,0.42,1);
  pxShadow(g,sp[0]+S*0.04,sp[1],S*0.36*shScale,0.34*shScale,
    CREATURES[normalizeLook(c.look).creature].c);
  const p=P(c.pos.x,c.pos.y,c.pos.z);
  const bobY=(c.bob||0)*S*0.7;
  /* 生物顯示尺寸（s73 減半、s75 再放大 1.4 倍）：
     全高約 1.34 世界單位（寬約 1.16S），腳底原點
     不變、踩地板與遮擋照舊，名牌泡泡跟著等比 */
  const hgt=1.34*S;
  g.save();
  g.translate(p[0],p[1]-bobY);
  g.rotate((c.tilt||0)+(c.spin||0));
  pxDrawCreature(g,c,dt||0.016,hgt);
  g.restore();
  if(c.poopT>0){
    g.save();
    g.font=Math.round(S*0.44)+"px sans-serif";
    g.textAlign="center";
    g.fillText("💩",p[0],p[1]-hgt-S*0.04);
    g.restore();
  }
  (c.fx||[]).forEach(pt=>{
    const tex=fxTexture(pt.type);
    const pr=clamp(pt.t/pt.dur,0,1);
    const fade=pr<0.15?pr/0.15:1-Math.max(0,(pr-0.65)/0.35);
    /* 特效偏移與大小跟著生物尺寸（spawn 數值不動） */
    const pos=P(c.pos.x+((pt.dx||0)+(pt.vx||0)*pt.t)*0.77,
      c.pos.y+((pt.dy||2)+(pt.vy||0)*pt.t)*0.74,c.pos.z);
    const size=S*0.48*(pt.s||1)*(1+(pt.grow||0)*pr);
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
      pxGlow(g,p[0],p[1],S*2.7,palRGB(PALETTE.warmYellow).join(","),
        0.38*night*flick);
      const fp=P(gl[0],pxTerrainH(gl[0],gl[2],
        map.id==="courtyard")+0.03,gl[2]+0.5);
      g.save();
      g.translate(fp[0],fp[1]); g.scale(1,0.42);
      pxGlow(g,0,0,S*1.9,palRGB(PALETTE.warmYellow).join(","),0.24*night*flick);
      g.restore();
    });
    g.restore();
  }
  const vg=g.createRadialGradient(viewW/2,viewH*0.46,
    Math.min(viewW,viewH)*0.44,viewW/2,viewH*0.52,
    Math.max(viewW,viewH)*0.8);
  vg.addColorStop(0,palAlpha(palShade(PALETTE.lavender,-0.78),0));
  vg.addColorStop(1,palAlpha(palShade(PALETTE.lavender,-0.78),0.12+0.12*night));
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
      ?palRGB(PALETTE.snowWhite).join(",")
      :palRGB(PALETTE.lemonYellow).join(","))+","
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
/* 生物（約寬 1.16S、高 1.34S，含邊距）與遮擋層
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
  return p[0]+0.64*S>px0&&p[0]-0.64*S<px1
    &&p[1]+0.08*S>py0&&p[1]-1.48*S<py1;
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
      if(Math.abs(pa[0]-pb[0])<0.86*S
        &&Math.abs(pa[1]-pb[1])<1.0*S) edge(i,j);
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
    ?[palShade(PALETTE.curtainBlue,-0.7),palShade(PALETTE.curtainBlue,-0.86)]:[palShade(PALETTE.tealSofa,-0.8),palShade(PALETTE.deepWood,-0.88)];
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
      draw:()=>pxDrawCharSprite(g,c,dt)});
  });
  ents.sort((a,b)=>a.depth-b.depth);
  /* 單一人物／家具繪製出錯只跳過它自己，不中斷整幀
     （s66 骨骼撞名拋錯曾連帶凍住名牌與後續繪製） */
  pxOrderEnts(ents,plateRect).forEach(e=>{
    try{ e.draw(); }catch(err){}
  });
  if(markerObj.alpha>0){
    const mh=pxTerrainH(markerObj.x,markerObj.z,inRoom);
    const p=P(markerObj.x,mh+0.03,markerObj.z);
    const r=S*(0.44+Math.sin(elapsed*8)*0.05);
    g.strokeStyle=palAlpha(PALETTE.warmYellow,markerObj.alpha*0.95);
    g.lineWidth=Math.max(2,S*0.055);
    g.beginPath(); g.ellipse(p[0],p[1],r,r*0.42,0,0,7);
    g.stroke();
    g.fillStyle=palAlpha(PALETTE.warmYellow,markerObj.alpha*0.5);
    g.beginPath(); g.ellipse(p[0],p[1],r*0.32,r*0.14,0,0,7);
    g.fill();
  }
  projectiles.forEach(pr=>{
    const p01=clamp(pr.t/pr.dur,0,1);
    const pos=projectilePos(pr,p01);
    const sp=P(pos.x,pxTerrainH(pos.x,pos.z,inRoom)+0.03,pos.z);
    pxShadow(g,sp[0],sp[1],S*0.18,0.3,PALETTE.deepWood); /* 投射物主色深木 */
    const p=P(pos.x,pos.y,pos.z);
    g.save();
    g.translate(p[0],p[1]);
    g.rotate(pr.rot+p01*7);
    g.font=Math.round(S*0.38)+"px sans-serif";
    g.textAlign="center"; g.textBaseline="middle";
    g.fillText("💩",0,0);
    g.restore();
  });
  if(me.atkKind==="throw"&&me.atkPhase==="spin"){
    const p=P(me.pos.x,me.pos.y+0.68,me.pos.z);
    g.strokeStyle=palAlpha(palMix(PALETTE.cream,PALETTE.snowWhite,0.55),.65);
    g.lineWidth=Math.max(1.5,S*0.035);
    for(let i=0;i<3;i++){
      g.beginPath();
      g.ellipse(p[0],p[1]+(i-1)*S*0.17,S*0.66,S*0.22,0,
        elapsed*9+i*2.1,elapsed*9+i*2.1+3.6);
      g.stroke();
    }
  }
  pxDrawLighting(g,night,map);
  pxDrawAmbient(g,night,dt);
  /* 重載快照淡出判定：當前場景（大廳／個人房）當前狀態
     底圖＋該場景遮擋層都到齊（生物程式繪製免等圖）、且已實際
     畫出完整畫面，才累計 readyFrames；任一素材未到
     就歸零，app-boot 的快照就繼續蓋著不淡出，
     場景與人物不消失再出現。 */
  const stateId=PX.state||pxTargetStateId();
  const sceneComplete=
    pxImgReady(pxLoadImg(map.plates[stateId]))
    &&items.every(it=>!it.occl
      ||pxImgReady(pxLoadImg(pxOcclSrc(it,stateId))));
  PX.readyFrames=sceneComplete?PX.readyFrames+1:0;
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
  pixelResize();
  return true;
}
window.__pixel={
  get night(){ return PX.night; },
  get season(){ return PX.season; },
  get state(){ return PX.state; },
  autoState:()=>pxAutoStateId(new Date()),
  autoStateAt:d=>pxAutoStateId(d),
  charDataURL:pxCharDataURL,
  maps:PX_MAPS,
  terrainH:pxTerrainH,
  /* 重載快照淡出判定：已連續畫出至少 2 幀完整場景
     （當前狀態底圖＋遮擋層＋可見人物，見 pixelDraw
     尾段），淡出後露出的就是完整即時場景 */
  sceneReady:()=>PX.readyFrames>=2,
  /* 場景可繪製判定（備援）：大廳與個人房各有任一狀態
     底圖載好即可（生物程式繪製，不必等素材） */
  assetsReady:()=>{
    const plateOk=map=>PX_STATE_ORDER.some(id=>
      pxImgReady(pxLoadImg(map.plates[id])));
    return plateOk(PX_MAPS.hall)&&plateOk(PX_MAPS.courtyard);
  },
};
