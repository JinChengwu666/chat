/* 聊聊基地 — app-snapshot.js（由 index.html 拆出）
   重載保留畫面：解析到場景區就同步蓋上截圖，
   不等主程式；index 在 #scene 後同位置載入，
   勿移位、勿加 defer/async。 */
/* 重載保留畫面：解析到這裡就同步蓋上截圖，不等主程式 */(function(){try{var s=JSON.parse(sessionStorage.getItem("lobby_upd_snapshot")||"null");if(!s||!s.img||String(s.img).indexOf("data:image/")!==0||Date.now()-s.at>60000)return;var i=document.createElement("img");i.id="updSnapshot";i.alt="";i.setAttribute("aria-hidden","true");i.decoding="sync";i.src=s.img;document.getElementById("sceneWrap").appendChild(i);}catch(e){}})();
