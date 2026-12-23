# 大廳聊天室 — 上線步驟（GitHub Pages + Supabase，全部免費）

> s164（2026-12-21）：修「一般玩家有後台按鈕」（使用者 s163 上線後實測截圖：一般玩家工具列看得到「後台」鈕）。根因：按鈕本來就有 `hidden`、`syncAdminBtn` 也只對管理員取消隱藏，但 `.toolbtn{display:inline-flex}` 蓋掉了瀏覽器對 `[hidden]` 的 `display:none`，hidden 設了也照樣顯示給所有人（後端 `admin_*` 有驗 is_admin、點了進不去，但不該看得到）。修法：`assets/app-admin.css` 補 `#adminBtn[hidden]{display:none!important}`；同版拿掉 s162「後端未啟用自動切本機預覽模擬」（後端已啟用，模擬入口會讓所有登入者看到後台鈕），按鈕只認後端 `admin_whoami` 回的 `is_admin===true`，非管理員／問不到／未啟用一律完全隱藏，`openAdmin` 同步只認管理員。`assets/正規化總冊.md` 管理員權限條款同步，測試 `tests/admin-backup-health.test.mjs` 新增 s164 接線檢查（hidden CSS、只認 is_admin、無自動模擬）。版本戳 `20261221s164`。預覽版，未推送公開版；即時路徑完全未動，不用跑 SQL。
>
> s163（2026-12-21）：修「按了立即備份，健康分頁還說還沒有任何備份，按重新整理沒反應」（使用者 s162 上線後實測回報：22:21 手動備份成功 16 表 213 列，健康頁停在 22:20 檢查「最後備份 —」）。根因：健康摘要 `admin_health_summary` 只讀 pg_cron 每 10 分鐘寫的 `health_checks` 紀錄，重新整理只是重讀同一筆舊紀錄、且按鈕零回饋，看起來像沒反應，要等下一個 10 分鐘排程才更新。修法：後端新增 `admin_refresh_health`（後端驗 is_admin、即時重跑 `run_health_check` 再回摘要，`run_health_check` 本身仍不給前端），手動備份 `admin_run_backup` 成功後自動重跑健康檢查；前端開健康分頁、按重新整理、備份／解鎖／改市集後都即時重查，備份成功另把本機健康狀態（最後備份時間、備份警告、紅點）即時對齊；重新整理鈕按下變「重新整理中…」並停用、完成明講「已更新 HH:MM:SS」，處理中按會提示稍等；每 5 分鐘異常輪詢維持只讀摘要，不掩蓋排程停擺。⚠️ 需使用者親手跑一小段 SQL：Supabase SQL Editor 貼 `assets/admin-health-refresh.sql` 整段 Run（冪等、不刪資料，尾巴唯讀驗證應回兩列）；SQL 未跑前前端退回摘要並明講可能落後最多 10 分鐘、備份警告仍靠本機對齊立刻消失。`backend-canonical.sql` B18／B19 與 C 段權限重申已同步，測試 `tests/admin-backup-health.test.mjs` 新增 s163 純判定（備份後警告消失、其他異常不洗掉）與接線檢查。版本戳 `20261221s163`。預覽版，未推送公開版；即時路徑完全未動。
>
> s162（2026-12-21）：備份＋監控＋管理員後台三項一次做（先正規化規格再開發：`assets/正規化總冊.md` 升 v2、後端 `assets/backend-canonical.sql` 升 v2 新增 B17 管理員／B18 備份／B19 監控，前端版本戳 `20261221s162`）。**預覽版，未推送公開版；SQL 尚未跑，啟用順序見下，順序不可顛倒。**
>
> 管理員後台：工具列新增「後台」鈕（只對管理員顯示），四分頁——市集（上架／下架／改價，改完玩家重開市集就看到新價與上下架；市集顯示價改讀後端 `shop_catalog`，不再只看前端寫死價）、會員（清單：暱稱／身分證英文／核准／鎖定狀態／金幣／造型，不顯示密碼相關欄位；解鎖兩段確認）、備份（立即備份＋下載最新備份 JSON）、健康（目前狀態／異常清單／最近檢查／排程／管理操作紀錄）。權限後端驗證：`members.is_admin` 預設全員 false、沒人自動變管理員，每支 `admin_*` RPC 都在後端驗 `auth.uid()` 綁定＋核准＋`is_admin`，非管理員呼叫一律 `not_admin` 不做事；前端藏按鈕只是介面。所有管理操作寫 `admin_audit_log`。
>
> 備份（免費、不刪正式資料）：pg_cron 每日台北 03:37 自動快照 16 張表（會員／市集／訊息／金幣帳本／序號／房間／果樹／NPC／管理紀錄）存 JSONB＋筆數＋MD5 校驗，保留最近 30 份（輪替只刪舊備份副本）；後台可立即備份與下載 JSON 匯出（檔名 `liaoliao-backup-日期時間.json`，含密碼雜湊欄位＝等同密碼檔，只能自己私下保管、不可上傳公開儲存庫或傳給任何人）。還原 `restore_backup` 只能在 SQL Editor 親手跑、前端叫不動，只補缺漏列、不覆蓋不刪現有資料。
>
> 監控：pg_cron 每 10 分鐘健康檢查（會員表空／無核准會員／帳號被鎖／市集無上架商品／無備份或備份逾 26 小時／排程遺失停用／訊息接近上限），結果存 `health_checks` 保留 30 天；管理員在線時前端每 5 分鐘查一次，有異常「後台」鈕亮紅點＋站內提示。不寄 email、不註冊外部服務（免費＋不透露個資規則），人不在網站上不會收到推播，這是已知限制。
>
> 同版追加（使用者要求）：**移除鈴鐺按鈕與通知功能**——工具列鈴鐺、系統通知、標題未讀數、通知教學視窗全移除，舊偏好自動清除；Excel 標題偽裝與聊天未讀徽章保留不動，管理員異常通知改紅點＋站內提示。即時路徑（presence／房頻道／進出房／聊天）完全未動。
>
> ⚠️ 啟用順序（SQL 分段、使用者確認後親手跑）：① 先跑 backend-canonical **A 段盤點**（唯讀），截圖確認；② 確認後跑 **B＋C 段**，C 段驗證全 ✅；③ 跑 B17 段尾註解的**指定管理員**兩行（把 `'?'` 換成自己的身分證英文），截圖確認管理員名單；④ 實測後台四分頁、立即備份與下載、改價上下架、解鎖、非管理員看不到也叫不動；⑤ 全部確認後才推送前端。**前端不可先推**：SQL 未跑時後台是本機預覽模擬（畫面有標示、只改本頁、重整還原），先推會讓同事看到模擬後台入口。另注意：重跑 B10 會把市集目錄同步回檔案值、蓋掉後台改的價與上下架，長期調整要同步改 B10。
>
> s161（2026-12-21）：紅色參觀按鈕文字改回「參觀中」——s159 把小標籤「參觀中」改「個人房」時，連正在參觀某人時名單上他的紅色按鈕也一起改成「個人房」；紅色按鈕是顯示「我正在幹嘛」，應維持「參觀中」。只改 `assets/app-chat.js` `renderOnline()` 按鈕文字一處（`visitingThis?"參觀中":…`），小標籤一律「個人房」不變（上鎖仍「個人房 🔒」），presence／room 值／參觀判定等即時邏輯完全不動。版本戳 `20261221s161`。預覽版，未推送公開版。
>
> s160（2026-12-21）：抓取主體判定調整——有時想抓人卻變成拖場景。根因：舊判定橢圓只涵蓋腳底上約 1.06S，身體實際高約 1.44S，點到頭頂／上半身邊緣就落空改判平移。現在 `assets/app-actions.js` `pickChar()` 判定放大為全身體橢圓（中心腳底上 .72S、rx .62S、ry .92S，小畫面最小 30×42px 保底，涵蓋全身體加四周餘裕與腳下名牌上緣），重疊時取正規化距離最近者、前排小幅優先不抓錯人；按下當下鎖定候選，之後拖曳不論速度／方向／距離一律抓人、永不改判平移場景（人物移動中也抓按下那隻，抓取門檻滑鼠 4px／觸控 7px 比平移略小）；被甩中／NPC 不列入抓取候選但不擋住後方可抓的人，右鍵選單與游標提示同步用放大判定（NPC 右鍵照常）。場景拖曳保留：沒按到人物、中鍵、留言簿熱區拖曳照舊平移。只改指標判定，即時同步（presence／broadcast／進出房）完全不動。新增 `tests/grab-pick.test.mjs`。版本戳 `20261221s160`。預覽版，未推送公開版。
>
> s159（2026-12-21）：在線名單小標籤「參觀中」全部改「個人房」——不管在誰的介面、自己或別人那列，只要人在個人房（自己房或參觀別人房）小標籤一律顯示「個人房」（上鎖仍「個人房 🔒」、大廳未進房上鎖仍「🔒 已鎖定」）；正在參觀某人時名單上他的參觀按鈕文字也由「參觀中」改「個人房」。只改 `assets/app-chat.js` `renderOnline()` 顯示文字，presence／room 值／參觀判定等即時邏輯完全不動。版本戳 `20261221s159`（s157／s158 日誌已先行登錄，故跳號升 s159 避免同號）。
>
> s155（2026-12-21）：送訊息 42501 前端身分對齊修復（s154 後實測仍 42501，使用者跑診斷 SQL 回報：診斷一 4 個帳號綁定＋核准全正常、綁定信箱一致；診斷三函數／政策單一版本）——後端判定沒壞，42501 來自前端送出時 session 不是綁定帳號。另查出診斷三一個真漂移：`my_member_letter()` 的 EXECUTE 只給 postgres／service_role、沒給 authenticated，前端 s153／s154 的綁定驗證（myBindingOk／歷史空清單判定）每次呼叫都吃 42501 被當「問不到」，救援驗證與回登入口判定全空轉。修法（只動登入鏈，即時路徑未動）：綁定驗證改走診斷三確認有權限的 `get_my_member`（只認 auth.uid 綁定＋approved、回傳 letter）；新增送出前身分閘門 ensureBoundSessionForSend——聊天／貼圖 insert 前先向後端確認目前 session 綁的就是我這張身分證，身分不對先救援重新綁定再驗、驗過才送，驗不過不 insert、誠實回登入口（文字留輸入框），驗證以 access token 為鍵快取 5 分鐘不拖慢連續聊天，救援前先跳「登入身分確認中」不讓第一下沒反應；登入／申請／救援裝 session 時核對帳號信箱就是綁定帳號 member-&lt;英文&gt;@example.com 才算成功；自動登入存下紀錄 letter 與 token 不同人不進大廳；ensureFreshAuth 新鮮但別人的 session 不算自癒成功、採用到混合紀錄 token 卸掉走救援；updateSavedSession 認 session 自己的帳號信箱，登入當下不再把新帳號 token 寫進舊紀錄形成混合紀錄；RPC／my_pin 只用 client 目前 session 的 token，不退回 authSession 殘值，驗證與送出同一張通行證；my_pin 回傳英文對不上不收別人的數字。⚠️ 後端還差一步需使用者親手跑：messages insert 政策本身也呼叫 my_member_letter()，authenticated 缺 EXECUTE 很可能就是 insert 直接 42501 的原因——到 Supabase SQL Editor 跑 assets/account-rescue.sql 的「修復 D」段（重申函數＋grant＋政策，冪等不刪資料），或至少跑其中 grant execute on function public.my_member_letter() to authenticated, service_role; 一行。版本戳 `20261221s155`。
>
> s152（2026-12-21）：帳號脫鉤／假送出修復（以 s151 五顆星版為底，即時路徑未動）——症狀：縮放／最小化／子母畫面後聊天紀錄消失、自己打字自己看得到別人看不到、重登無痕回家都救不回。根因：背景計時器被節流時通行證自動續期沒跑，過期 token 讀歷史被 RLS 擋成空清單（跳歡迎假裝沒事）、寫訊息被拒；前端先畫訊息再寫入造成假送出；重連拿同一張過期 token 加入私有頻道永遠被拒；多分頁共用存下登入時舊 refresh token 重用可能整串註銷。修法：大廳聊天／貼圖改確認制（寫入成功才顯示與跳泡泡，失敗文字留輸入框、誠實提示）；ensureFreshAuth 自癒（採用別分頁已續期 token、主動續期），讀寫歷史、加入大廳／房頻道前先確保新鮮，寫入被拒自癒重試一次（msg_id 重複鍵當已送出）；歷史空清單先向後端驗身分，異常誠實提示不跳歡迎、不清既有紀錄；回前景 wakeHeal（visibility／focus／pageshow）自癒通行證、token 曾過期拆連線以新 token 重連、補載歷史與 presence。鈴鐺開關仍是瀏覽器層級（預設開啟＋通知權限綁網站），未改。新增 tests/chat-confirm-send.test.mjs，全測試通過。版本戳 `20261221s152`。
>
> s153（2026-12-21）：訊息仍送不出去修復（s152 發布後實測：歷史空白、送「123」跳「訊息沒存進資料庫，沒有送出；文字還在輸入框」）——查出 s152 自癒兩個漏洞：ensureFreshAuth 只呼叫 getSession()，它只在 token 已過期時才續期，快過期／force 重試回傳的還是同一張舊 token，卻被當自癒成功，寫入拿同一張被拒 token 再失敗一次；綁定脫鉤（auth_uid 與通行證對不上）時續期換到的還是未核准 uid，永遠救不回，只能靠使用者關分頁手動重登。修法：ensureFreshAuth 改 refreshSession() 真續期（不帶參數用目前 session，避免舊 refresh token 重用整串註銷）、分清通行證已死與暫時網路錯誤、自癒中暫緩 SIGNED_OUT 踢回入口（不然記憶體數字被清、救援沒機會）；新增 rescueAuthBinding 用記憶體裡的身分證靜默重跑 member-auth login 重新綁定核准（單飛＋15 秒冷卻、數字不存本機不寫 log、uid 換了拆即時連線重連）；訊息寫入被拒三段救（真續期重試→自動重新綁定重試→才提示，附錯誤代碼，msg_id 去重防重送）；歷史空清單身分異常同樣先救援再重讀；救不回誠實回登入口，不留殭屍狀態。即時路徑（presence／broadcast／進出房）未動。版本戳 `20261221s153`。
>
> s154（2026-12-21，新版，與凌晨退版的舊 s154 房頻道 watchdog 同號不同版）：訊息送出仍跳錯誤代碼 42501（RLS 拒絕寫入）修復——查出 s153 救援鏈三個斷點：自動登入時 4 個數字不在記憶體、要從雲端取回，但取回（my_pin）本身要綁定正常，綁定壞了就永遠拿不到、救援永遠不跑；15 秒冷卻的成功快取讓送出救援最後一段變空轉（歷史補載剛救援過、送出又被拒時直接回上次結果不重登）；救援登入成功沒驗綁定，後端沒綁上也假成功、留在大廳無限跳 42501。修法：救援前先等雲端取回數字再判斷；送出／補載最後一段 force 強制救援繞過成功快取（憑證錯誤／鎖定類失敗 60 秒不重打，避免救援觸發登入鎖定）；救援裝上新通行證後向後端驗 my_member_letter 對得上才算成功；經救援送出成功補載空白歷史；三段救援都失敗且確認綁定對不上，誠實回登入口請手動輸入身分證重新綁定（輸入框文字保留），不再殭屍狀態；綁定對得上卻仍被拒才留大廳提示附錯誤代碼。只動送出救援鏈，即時路徑（presence／broadcast／進出房）未動，後端 SQL／Edge Function 不用重跑重部署。版本戳 `20261221s154`。
>
> s158（2026-12-21）：個人房頻道連不上修復——s157 實測進自己房跳「個人房頻道連不上，房內活動暫時同步不了」。根因組合：背景分頁計時器被節流時 auth 自動續期沒跑，加入私有房頻道用已過期 token 被後端拒絕（大廳頻道是過期前加入的還活著，看起來只有個人房斷）；同 topic 重建只等舊頻道拆除 250ms 就加入，舊頻道還沒離開就同 topic 互踢；watchdog 每 2 秒看到未訂閱就重建並把重試計數歸零，與 Phoenix 自動 rejoin、退避重試三方打架。現在加入房頻道（與大廳重連）前先 getSession 續期拿最新 token 再 setAuth；同 topic 重建等舊頻道離開確認最多 1.5 秒，換 epoch／換房不同 topic 維持 250ms 快速拆除、進出即時感不變；watchdog 不重建 joining（卡逾 8 秒才重建，含背景分頁計時器節流）、errored 交給單一退避重試（卡逾 6 秒且無重試排程才兜底）；加入被拒時後端 epoch 強制對齊本機（本機 epoch 比後端高也能回復，不永久連不上）；第一次短暫失敗靜默重連、連續失敗才跳提示。版本戳 `20261221s158`。
>
> s157（2026-12-21）：請離即時消失修復——s156 被請離者已回大廳、房主畫面卻留著他的主體殘影很久甚至不離開，根因是房主端從沒立刻移除、只靠 presence 掉線加換 epoch 後 6 秒寬限，寬限校正計時器又綁舊頻道可能失效。現在請離當下房主與留下的人立刻移出被請離者主體並抑制舊頻道 presence 殘留加回（換新頻道／解鎖／逾時解除，合法再進房照常出現），roomkick 廣播補送兩次防漏接，被請離者收到後向後端確認 kicked 才回大廳（廣播 payload 可偽造，不作身分證明；確認與房主登記平行重試，約一次 RPC 往返，偽造廣播不生效），寬限校正改綁目前頻道且 watchdog 每 2 秒主動校正過期寬限。一併優化單人房進出延遲（等待點量測：參觀進房舊版先等 enter_room_visit RPC 才切畫面、進房後再重複 get_room_locked 核對、換房頻道等舊頻道拆除最久 1200ms、watchdog 等 epoch 對帳 RPC 才校正）：參觀改先切畫面、核對背景化（被拒立刻回大廳提示；房頻道與留言簿仍由後端授權把關，安全性不降），不重複核對 RPC，拆除舊頻道先送 presence leave 且最多等 250ms，舊頻道殘留事件以頻道身分丟棄，watchdog 每 2 秒校正且對帳 RPC 背景跑。另加輕量計時 log（主控台篩選 `[room-timing]` 或讀 `window.__roomTiming`，記進房／離房／參觀場景與 RPC、頻道加入／拆除、presence 成員變化、請離廣播與 RPC 毫秒數，不打網路不增加延遲），下次實測可直接看各等待點秒數。版本戳 `20261221s157`。
>
> s156（2026-12-21）：請離延遲優化——房主點請離先即時廣播 `roomkick` 到目前房頻道，被請離者立刻回大廳並看到提示，後端 `kick_room_guest` RPC 改背景確認不阻塞畫面；成功後新 epoch 再廣播一次給留下的人換頻道，失敗只提示房主、不還原已回大廳結果，上鎖擋新進規則不變。只改請離路徑，其他即時邏輯不碰。版本戳 `20261221s156`。
>
> s155（2026-12-21）：好友功能拿掉——沒有加好友／邀請／好友標籤／解除／離線好友列，名單變回在線名單只顯示在線的人；房主離線不能新進他的個人房留言，房主在線未上鎖可參觀並在留言簿留言。後端停用需使用者親手跑 `assets/friends-disable.sql`（刪好友 RPC、room_access_state 無好友分支、version 4）；舊 `assets/friends.sql` 與 `assets/app-friends.js` 已刪除，不要再跑舊版好友 SQL。保留 s154 房頻道 watchdog 同房互看修復、隱藏參觀去向（名單只有大廳／個人房）、取消跟隨、上鎖留人、右鍵請離、全站鎖右鍵、房內對話。版本戳 `20261221s155`。

## 即時路徑架構凍結（s155 定案，之後改即時路徑必須遵守）

即時風險降到最低，路徑只留一條判定鏈，不再疊加：

- **房內成員判定只靠房頻道 presence＋watchdog 對帳**：`inMyScene` 只由私有房頻道 presence 名單（`syncRoomPresence`，含換 epoch 寬限）設定／清除；watchdog 每 2 秒校正頻道、每 12 秒向後端對帳 epoch、健康時重送 presence＋位置。不用大廳 presence、位置事件保活、好友狀態或任何額外過濾再判一次成員。
- **沒有好友輪詢、沒有 presence 續期判定**：`admitted` 由上鎖／請離當下的房頻道 presence 名單定案，不靠心跳續命，名單外舊登記一併清掉。v1.1.3 的 `touch_presence` 不是在線心跳：只在 `enterLobby` 成功後背景打卡一次（後端 1 小時節流、只更新自己 `last_seen_at`），供每週深度檢查活動閘門判斷，不判房主在線、不進即時路徑。
- **隱藏參觀去向不回退**：大廳 presence 只廣播大廳／個人房粗狀態，不帶房主識別、上鎖與 epoch。
- **改即時路徑必須跑回歸測試**：任何動到 `app-net.js`／`app-room.js`／`app-chat.js` 的 presence、房頻道、watchdog、進出房、房內對話、上鎖／請離的改動，交付前必須全跑並通過：`node tests/realtime-regression.test.mjs`（同房互看、移動、房內對話、上鎖留人、請離、回大廳再進房六情境）、`tests/room-occupants.test.mjs`、`tests/room-channel.test.mjs`、`tests/room-kick.test.mjs`、`tests/room-chat.test.mjs`、`tests/friends-disabled.test.mjs`。沒跑或沒過，不推送。

一間可以走動、聊天、打鬧的客廳。網頁放 GitHub Pages，聊天與多人同步用
Supabase 免費方案。不用綁卡、不用買網域。

> s84（2026-12-20）：s83 七隻預覽驗收後微調去平滑貼紙感（只動像素量化階距、筆觸密度、描邊寬度，不重寫角色系統）：像素格約 2.6 顯示像素一格、最近鄰貼回成階梯邊（縮放 250% 格寬不變、邊緣銳利），色階量化 Q 18→26、對角光階收 4 階、漸層停點過渡放寬讓色階跟形體走；身體／衣服短筆觸加密加寬；深棕描邊加寬約兩成。七隻 id、look v:2、四方向表情動作 Z/X/C/V、手腳一體小擺動、即時同步、八景四季輪換、登入聊天背包個人房全不變。預覽 `~/workspace/liao-liao-character-objects/preview-s83-seven-creatures.png`（正面／側面／背面＋貓咪 250% 放大＋14 色色盤對照）。版本戳 `20261220s84`（bin-data 場景素材未變）。打包版本更新，未登入、未推送，等使用者看預覽確認。
>
> s83（2026-12-20）：七隻角色修像像素參考風格（原創不複製角色與搭配）：每隻衣服＋圍巾＋帽子／頭飾小物件穿身上（貓咪貝雷帽、兔子蝴蝶結、小熊／小企鵝毛帽、青蛙小芽、倉鼠橡實帽、小鴨子水手帽，衣服正面各有小圖案、袖口跟著小手），腮紅明顯、眼睛雙高光、深棕描邊清楚、色階筆觸（短筆畫紋理）、腳下彩色圓影（圍巾色外圈＋自身主色內圈）。不要網格、不要平滑貼紙感、不要單色大色塊、不要裸身。色盤 PALETTE、程式光影＋四季陰影、手腳一體小擺動、表情動作同步全保留，縮放 250% 高清晰。版本戳 `20261220s83`（bin-data 場景素材未變）。打包版本更新，未登入、未推送。

> s81（2026-12-20）：舊 18 種生物全部刪除，只留 7 隻原創像素生物（貓咪、兔子、小熊、青蛙、小企鵝、倉鼠、小鴨子；像素可愛風、造型原創不複製參考圖、無配件）。色盤 PALETTE、細筆畫同色系深描邊、色階紋理、程式光影＋四季陰影、手腳一體小擺動、表情動作同步保留；「我的造型」只選這 7 隻。舊存檔編號自動對應到最接近的一隻（look 帶 v:2 標記，不二次轉換）。生物渲染密度提高（離屏像素約 1:1 對顯示像素、上限 640），縮放 250% 也高清不模糊、邊緣銳利。版本戳 `20261220s81`（bin-data 場景素材未變）。
>
> s72（2026-12-20）：角色全面改版——舊人物刪除，換成 18 種程式繪製
> 生物（史萊姆、毛球小精靈、貓耳糰子、幽靈小夥伴、小企鵝、小熊貓、
> 小狐狸、小章魚、小機器人、小蘑菇人、小雪人、小火焰精靈、小水滴、
> 小星星精靈、貓咪、狗狗、兔子、倉鼠），彈跳擠壓伸展、四方向、
> 21 種表情、走跑揮手跳躍坐下與 Z/X/C/V 互動。「我的造型」只留
> 生物選擇＋配件（無配件、圓框眼鏡、蝴蝶結、星星髮夾、耳機、小花、
> 漁夫帽、髮帶），髮型髮色膚色眼睛腮紅上衣下身鞋子等舊選項全刪。
> 舊存檔自動轉成一隻生物並保留原配件；bin-data 已重打包（11 檔，
> 只剩場景＋遮擋，人物圖全刪）。版本戳 `20261220s72`。

## 檔案清單（上傳到儲存庫的全部檔案）

| 檔案 | 說明 |
| --- | --- |
| `index.html` | 網頁骨架與畫面 DOM（程式與樣式在 `assets/app-*`） |
| `assets/app-*.js` / `assets/app-*.css` | 拆檔後的程式與樣式（場景／聊天／登入／造型／浮動等，見下方檔案地圖） |
| `assets/` 整個資料夾 | 程式庫（Supabase、圖示、音效等，全部本機打包） |
| `supabase-setup.sql` | Supabase 建表指令（備份用，網站本身不會讀它） |
| `assets/security-upgrade.sql` | 資安升級第 1 段 SQL（貼到 Supabase SQL Editor） |
| `assets/security-lock.sql` | 資安升級第 2 段 SQL（測試成功後才貼，鎖定 anon） |
| `assets/member-auth.ts` | 後端函數 member-auth（貼到 Supabase Edge Functions） |
| `assets/coins-security.sql` | 金幣／物品後端驗證（專用欄位＋錢包 RPC＋帳本，貼到 SQL Editor） |
| `assets/redeem-codes.sql` | 兌換序號（一次性序號表＋產生／兌換 RPC，貼到 SQL Editor） |
| `assets/messages-cleanup.sql` | 聊天訊息自動清理（保留 30 天、上限 5000 則、每日排程，貼到 SQL Editor） |
| `assets/pin-cloud.sql` | 4 個數字加密存雲端的加欄位 SQL（貼到 Supabase SQL Editor） |
| `assets/login-lock.sql` | 登入鎖定升級（當日鎖 3 次改管理員鎖定＋解鎖函數，貼到 SQL Editor） |
| `README.md` | 本說明 |

## 第一步：申請 Supabase（免費）

1. 到 <https://supabase.com>，用你現有的 GitHub 帳號登入（不用另外註冊密碼）。
2. 按 **New project**：
   - Name 隨意，例如 `lobby-chat`
   - Database Password 自己設一組記下來（之後用不到，但建立時必填）
   - Region 選 **Southeast Asia (Singapore)** 或 **Northeast Asia (Tokyo)**，離台灣近、比較順
   - Plan 選 **Free**
3. 等專案建立完成（約 1～2 分鐘）。
4. 左側選單 **SQL Editor** → 把 `supabase-setup.sql` 整份貼上 → 按 **Run**。
   成功後會多出一張 `messages` 表（聊天紀錄＋狀態通知都存這裡）。
5. 左側選單 **Project Settings → API**，複製兩個值：
   - **Project URL**（長得像 `https://xxxx.supabase.co`）
   - **anon public** key（一長串文字）
   - ⚠️ `service_role` key 千萬不要複製到任何網頁或給任何人。

## 第二步：把設定填進 assets/app-core.js

用記事本或 VS Code 開 `assets/app-core.js`，搜尋 `CONFIG`，改這幾格：

```js
const CONFIG = {
  requireEntry: true,
  passphraseHash: "…",           // ← 通關密語的 SHA-256 雜湊（不放明文）
  supabase: { url: "", anonKey: "" },  // ← 填上一步複製的 URL 與 anon key
};
```

- 通關密語只存 SHA-256 雜湊（`passphraseHash`），原始碼看不到明文；
  要換密語就把新密語的 SHA-256（小寫 hex）填進去，再告訴朋友。
  目前的暫定密語請向大廳主人索取，上線前務必換掉。
- `url`、`anonKey` 兩格都填 = 真人連線模式（只顯示真人，假人物消失）；
  任一空白 = 本機 demo 模式（假人物陪聊，不連任何後端）。
- anon key 本來就是設計給前端公開用的，放在網頁裡沒問題；
  資料庫權限用 RLS 鎖定：完成資安升級後只有已核准會員能讀＋新增，
  網頁端刪改不了別人的紀錄。

## 第三步：用現有 GitHub 開新儲存庫上線

1. 登入 GitHub → 右上 **+ → New repository**：
   - Repository name 隨意，例如 `lobby-chat`
   - 選 **Public**（免費帳號的 GitHub Pages 需要公開儲存庫）
   - 其他不用勾，按 **Create repository**
2. 在新儲存庫頁面按 **uploading an existing file**（或 Add file → Upload files），
   把 `index.html`、`assets` 資料夾、`supabase-setup.sql`、`README.md`
   全部拖進去 → 按 **Commit changes**。
   - 注意 `assets` 要整包上傳，裡面的檔案一個都不能少。
3. 儲存庫 **Settings → Pages**：
   - Source 選 **Deploy from a branch**
   - Branch 選 **main**、資料夾選 **/ (root)** → **Save**
4. 等 1～2 分鐘，網址就是：
   `https://你的GitHub帳號.github.io/儲存庫名/`
   把網址＋通關密語給朋友，就能一起進大廳。

之後要改密語或更新網頁：改好檔案後（記得換 `index.html` 裡的 `?v=` 版本戳，見檔案地圖）在儲存庫重新上傳覆蓋
（或直接在 GitHub 網頁上編輯 commit），Pages 會自動更新。

## 資安升級（鎖定聊天紀錄與即時頻道，全部免費）

升級前：沒登入的人只要懂一點技術，拿網頁裡的公開金鑰就能繞過入口
讀聊天紀錄、冒充發訊息、加入即時頻道。升級後：登入／申請身分證時
後端函數驗證身分證、發一張通行證（Auth session），聊天紀錄與私有
即時頻道只放行已核准會員；外人拿公開金鑰什麼都讀不到。
身分證格式與登入方式不變，同事無感，不用綁卡、不用提供任何金鑰。

照順序做，每一步做完網站都還能用：

1. **先更新網站**（新版 `index.html` 上線）。這時後端還沒升級，
   登入會自動用舊方式，功能照常。
2. **貼第一段 SQL**：Supabase 後台左側 **SQL Editor** → New query →
   把 `assets/security-upgrade.sql` 整份貼上 → **Run**。
   這段只新增欄位與已核准會員的權限，不拿掉舊權限，跑完照常運作，
   可重複執行、不刪資料。
3. **關閉公開註冊**：左側 **Authentication → Sign In / Providers** →
   找到 **User Signups** 區塊，把 **Allow new users to sign up**
   關閉 → **Save**。（Email provider 本身保持開啟，登入還要用；
   也不需要關 email 確認，帳號由函數建立時直接核准，不寄信。）
4. **建立後端函數**：左側 **Edge Functions** →
   **Deploy a new function → Via Editor** → 名稱填 `member-auth`
   （一字不差）→ 把編輯器裡的範例全選刪掉，貼上
   `assets/member-auth.ts` 整份 → **Deploy**。
   部署後點進 `member-auth` 函數，在 **Details / Settings** 把
   **Verify JWT** 關閉並 Save（登入時使用者還沒有通行證，
   函數自己驗身分證；不關的話所有登入都會被擋）。
   函數用的 secret key 是 Supabase 自動提供的環境變數，
   不用自己填、不要把任何金鑰貼給任何人。
5. **測試**：回網站重新整理，用身分證登入（或申請一張新的），
   確認能進大廳、看得到聊天紀錄、能發訊息、在線名單正常。
   這一步成功，代表通行證流程通了；不成功先不要做下一步，
   把畫面訊息告訴管理員（舊方式還在，不會被鎖在外面）。
6. **貼第二段 SQL 鎖定**：SQL Editor 開 New query，貼上
   `assets/security-lock.sql` 整份 → **Run**。
   這段拿掉沒登入者讀寫聊天、直接呼叫登入／申請函數的權限。
7. **關閉公開頻道**：左側 **Realtime → Settings**，把
   **Allow public access to channels** 關閉 → Save。
   關閉當下所有連線會斷一次，大家重新整理登入即可；
   之後即時頻道只放行已核准會員。
8. **最後驗證**：重新整理網站登入一次，聊天與在線名單正常，
   就完成了。之後沒登入的人讀不到聊天紀錄、不能冒充發訊息、
   不能加入頻道冒充在線。

注意事項：

- 順序不要顛倒：先測試成功（第 5 步）再鎖定（第 6、7 步）。
- 鎖定後不要重跑 `supabase-setup.sql` / `members-setup.sql`，
  那會把舊權限加回來（等於解鎖）。換通關密語需要重跑
  `members-setup.sql` 時，跑完務必再重跑 `security-upgrade.sql`
  與 `security-lock.sql`。
- 萬一鎖定後進不去：重跑 `supabase-setup.sql` 與
  `members-setup.sql` 可暫時復原舊權限，修好函數後再重跑
  升級兩段 SQL 重新鎖定，並確認 Realtime 公開頻道開關狀態。
- 4 個數字連續猜錯 5 次鎖 10 分鐘自動解、同一台北曆日鎖達
  3 次改管理員鎖定不自動解（後端計數，見「登入鎖定升級」）；申請時通關密語
  連續猜錯 10 次鎖 10 分鐘。Auth 帳號密碼由後端用專案 secret
  衍生，外人無法繞過函數直接登入 Auth 猜數字。
- 已核准會員之間仍是互相信任的小圈子：政策會核對發話者英文
  防冒名，但同事本人能看到全部聊天紀錄，這是聊天室本來的設計。

## 4 個數字加密存雲端（個人資料卡整組顯示、跨裝置）

暱稱、造型、狀態、背包本來就存在雲端（`members` 表）；這次把
4 個數字也存進雲端，但加密：登入／申請成功時，後端函數
`member-auth` 用專案 secret key 衍生的金鑰以 AES-GCM 加密，
存進 `members.pin_cipher`，資料庫裡只有密文、沒有明碼
（驗證用的 bcrypt 雜湊 `pin_hash` 照舊不變）。之後自動登入、
換裝置登入，個人資料卡都直接整組顯示；數字只經函數解密
回傳給已登入的本人（函數驗通行證、只認自己綁定的身分證），
不進 presence／broadcast／聊天訊息，大廳裡其他人看不到。
本機也不再存數字明碼（舊快照裡的會自動清除）。

照順序做，每一步做完網站都還能用：

1. **貼 SQL 加欄位**：Supabase 後台左側 **SQL Editor** →
   New query → 把 `assets/pin-cloud.sql` 整份貼上 → **Run**。
   只加 `pin_cipher` 欄位並確認權限，可重複執行、不刪資料。
2. **更新後端函數**：左側 **Edge Functions** → 點進
   `member-auth` → 把編輯器內容全選刪掉，貼上新版
   `assets/member-auth.ts` 整份 → **Deploy**。部署後確認
   **Details / Settings** 的 **Verify JWT** 維持關閉
   （函數自己驗身分證與通行證）。
3. **更新網站**：新版 `index.html`（與 `assets/`）上線。
4. **每個人手動登入一次**：用身分證打英文＋4 個數字登入
   （或新申請）成功的那一刻，數字就加密存進雲端。
   在那之前個人資料卡暫時顯示圓點（雲端還沒存過）；
   存過之後，自動登入、換電腦／手機登入都整組顯示。

注意事項：

- 順序不要顛倒：先跑 SQL、再部署函數。萬一先更新了函數，
  登入也不會壞，只是數字暫時存不進去，補跑 SQL 後
  下次手動登入自動補上。
- 加密金鑰由專案 secret key 在函數內衍生，不存在資料庫、
  不寫在任何檔案，不要把 secret key 貼給任何人。
  secret key 若輪替，舊密文解不開，下次手動登入成功會
  用新金鑰重新加密存回，自動修復。
- 管理員幫人重設數字時，順手把 `pin_cipher` 清掉
  （`assets/pin-cloud.sql` 檔尾有現成指令），避免自動
  登入顯示舊數字；他用新數字登入後會自動補上新密文。
- 忘記數字又已登出，還是只能找管理員重設；還登入著的
  人可以在個人資料卡直接看到整組。

## 登入鎖定升級（當日鎖 3 次 → 管理員解鎖）

4 個數字連續錯 5 次鎖 10 分鐘、時間到自動解；同一天
（Asia/Taipei 台北曆日）累計鎖定達 3 次，改「管理員
鎖定」，不自動解、隔天也不解，登入頁只顯示「這張
身分證已鎖定，請聯絡管理員解鎖」（不顯示次數等細節）。
成功登入只清連續失敗次數，當日鎖定次數保留到隔日
自動重新計數；計數全在後端，前端改不了。

啟用步驟（順序照這樣，每一步做完網站都還能用；
任一步先做也不會壞，只是新提示／新規則等補齊才完整）：

1. **先跑 SQL**：Supabase 後台左側 **SQL Editor** →
   New query → 貼上 `assets/login-lock.sql` 整份 →
   **Run**。它加當日鎖定計數欄位、換上新版登入函數、
   建立管理員解鎖函數 `unlock_member`。可重複執行，
   不刪資料、不清現有鎖定狀態。
2. **再更新後端函數**：左側 **Edge Functions** →
   點進 `member-auth` → 全選刪掉，貼上新版
   `assets/member-auth.ts` 整份 → **Deploy**。
   確認 **Details / Settings** 的 **Verify JWT**
   維持關閉。
3. **最後推送新版前端**（`index.html`＋`assets/app-*`，
   版本戳已換新）。推送後用自己的身分證登入一次確認
   正常即可，不用真的錯 15 次測試。
   （只跑 SQL、還沒更新函數／前端時，管理員鎖定已
   生效，只是登入頁暫時顯示一般錯誤訊息；先更新
   函數／前端、SQL 還沒跑時，維持舊規則照常登入，
   補跑 SQL 後新規則立刻生效。舊版函數在 SQL 未跑前
   不會壞。）

之後有人被管理員鎖定：同事會來找你，你只要對助理說
「解鎖 X」（X 是他的身分證英文），助理會給你一行指令；
你到 Supabase **SQL Editor** 貼上執行即可：

```sql
select public.unlock_member('X');
```

把 X 換成對方英文（例如 `select public.unlock_member('K');`）。
回 `{ok:true, ...}` 就是解好了，請他重新登入；解鎖
同時清失敗次數與當日鎖定次數，當日重新計數。回
`not_found` 代表這個英文沒有身分證，確認英文再試。
查看鎖定狀態（自己看就好，不要貼給同事）：
`select letter, fail_count, locked_until, daily_lock_count, daily_lock_date, admin_locked from public.members where letter = 'K';`
解鎖函數只有後端／管理員 SQL 能執行，前端任何角色
都呼叫不了，同事無法自己解鎖。

## 拆檔後的檔案地圖（2026-12-19）

`index.html` 只留骨架與畫面 DOM；樣式與程式拆在 `assets/app-*`，
依 index 裡的順序載入、不可調換（傳統 script 共用全域作用域）：

| 檔案 | 內容 |
| --- | --- |
| `assets/app-boot.js` | 首繪前：直達大廳判斷／重新整理鍵／更新參數清理 |
| `assets/app-base.css` | 變數／場景／名牌泡泡 |
| `assets/app-chat.css` | 聊天／面板／偽裝／在線／輸入列 |
| `assets/app-style.css` | 造型面板／貼圖／按鍵說明 |
| `assets/app-auth.css` | 身分證入口／個人資料卡 |
| `assets/app-panels.css` | 背包／偽裝鍵 |
| `assets/app-float.css` | 浮動子母畫面 |
| `assets/app-room.css` | 個人房按鈕／房內隱藏聊天面板與輸入列 |
| `assets/app-core.js` | CONFIG／連線底層／工具／音效／造型資料／狀態 |
| `assets/app-scene.js` | 場景繪製／人物／標籤／表情 |
| `assets/app-actions.js` | 移動／攻擊／指標／鍵盤 |
| `assets/app-room.js` | 個人房（房間狀態／場景／進出／presence room 值） |
| `assets/app-chat.js` | 聊天／通知／貼圖／在線狀態 |
| `assets/app-ui.js` | UI 動作／連線燈／聊天面板開合 |
| `assets/app-float.js` | 浮動子母畫面 |
| `assets/app-panels.js` | 造型／離開／個人資料／兌換序號／背包／Excel 偽裝 |
| `assets/app-net.js` | Supabase 即時連線 |
| `assets/app-auth.js` | 身分證登入／申請／入口 |
| `assets/app-admin.js`／`app-admin.css` | 管理員後台（s162：市集上下架改價／會員解鎖／備份下載／健康監控，權限後端驗證） |
| `assets/app-init.js` | 初始化 |
| `assets/app-update.js` | 新版自動更新（檢查 index＋全部 app-* 檔） |

改任何 `app-*` 檔後推送前，務必把 `index.html` 裡所有
`?v=` 版本戳一起換新（同一組字串）：自動更新靠它判斷
新版、也靠它繞過瀏覽器快取拿到新版檔案。只改單一
`app-*` 檔、沒換版本戳，線上的人要等下次換戳或手動
重新整理才會拿到新版。

## 大廳放大＋個人房（2026-12-19）

大廳邊長放大約三成（13.2 → 17.16，面積約 1.7 倍），人物與
家具尺寸不變：既有家具分散到新牆面，再加公共區擺件填補
（第二組扶手椅區、前方雙人沙發、中央長桌＋吧凳、公告板、
矮書架、大地毯、落地燈與盆栽），不放床／衣櫃／梳妝台等
個人房家具。碰撞、尋路、出生點、站家具、抓人丟人邊界、
預設完整入鏡、縮放平移與 PiP 都配合新大廳；新增家具都有
正確碰撞與可站支撐。扶手椅（大廳＋個人房）與書桌椅改為
一體成型椅身：連體圓潤扶手與椅背、座墊嵌入、無分離靠枕。
家具全面精修（同日）：沙發／扶手椅／書桌椅整件一體繪製
（共用等角邊界、座墊與靠墊嵌入、抱枕貼合座面），所有
家具加一致柔和邊緣與接地陰影；個人房床／床頭櫃／梳妝櫃
拉開間距不再互相穿插，檯燈底座落在櫃面，椅上小書移除；
大廳落地燈移離書櫃、長桌後排吧凳移到桌端、筆電貼合
桌面。畫風、配色、家具尺寸與碰撞高度不變。

大廳上方工具列「個人房」進自己的房間（臥室／書房，尺寸與
佈置維持 13.2 不變，只有自己的角色，可走動／碰撞／縮放
平移），房內「返回大廳」恢復大廳位置、視角與聊天面板開合。
進個人房時別人在大廳看不到你的角色，但你仍算在線（在線
名單標示「個人房」），聊天連線與通知不中斷，房內先隱藏
大廳聊天面板與輸入列（未讀顯示在「返回大廳」按鈕上），
角色旁的狀態懸浮泡泡在房內也不顯示（名字保留，回大廳
恢復）；造型／背包／個人資料／通知鈴鐺／Esc 偽裝在房內
照常，浮動 PiP 在個人房顯示個人房內容。本版不開放參觀／
拜訪，也沒有寵物／生命樹／妖獸／商城，房間右前方留空地
給之後擴充。

預留的擴充結構：房間狀態以 owner 為單位、整份可序列化
（`app-room.js` 的 `createPersonalRoomState(ownerUid)`，
家具／碰撞面都由這份資料衍生）；presence 的 `room` 欄位
用通用值（大廳 `hall`、個人房 `room:<ownerUid>`），之後
加開放參觀與訪客同步時不用重寫房間。presence 是前端即時
中繼資料，**不需要新增 SQL 或後端設定**。注意：還沒更新
到新版的舊客戶端不認得 `room` 值，可能暫時看到停在大廳
原地不動的角色，自動更新／重新整理後就正常。

## 金幣／物品後端驗證（防前端竄改）

金幣與物品存在後端專用欄位 `members.coins` /
`members.items`，前端只能顯示與經後端驗證扣款／消耗，
不能直接寫入或增加；加金幣／發物品只有後端
（service_role）能做，每筆都進 `wallet_ledger` 帳本。

啟用步驟（順序不要顛倒）：

1. **先跑 SQL**：Supabase 後台左側 **SQL Editor** →
   New query → 貼上 `assets/coins-security.sql` 整份 →
   **Run**。它會加欄位、把舊 avatar 裡的金幣／物品
   遷移過去、封死前端寫入路徑、建立錢包 RPC 與帳本。
   可重複執行，不刪會員資料。
2. **再推送新版前端**（`index.html`＋`assets/app-*`）。
   反過來先推前端，舊後端還把金幣存在 avatar 裡，
   新前端同步造型時會把舊金幣洗掉。
3. **驗證**：登入確認背包金幣／物品還在；改造型或
   狀態後重新登入，餘額保持不變。SQL Editor 查：
   `select letter, nickname, coins, items from public.members;`

管理員發金幣／物品（SQL Editor 執行，換成對方英文）：

```sql
select public.grant_coins('K', 100, '活動獎勵');
select public.grant_item('K',
  '{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}'::jsonb,
  '活動獎勵');
```

之後開商城：購買必須做成後端單一交易 RPC（驗餘額→
扣款→發貨同一交易），不要讓前端分兩步拼，更不要把
`grant_coins` / `grant_item` 開放給前端角色。

## 兌換序號（個人資料兌換，一次性）

管理員在後端產生一組序號（綁金幣＋物品），同事在
「個人資料」輸入兌換，獎勵直接進背包。發獎勵、
補償、把舊帳號背包搬給新帳號都用它。序號文字可
自訂任意文字（含中文），不給就由系統隨機產生；
兌換不分大小寫、空白與連字號可省略。兩種模式
產生時選：`once` 一次性（全站只能領一次）、
`per_member` 每人一次（每張身分證各領一次，活動
發放用）。資料庫只存雜湊不存明碼，兌換失敗
1 小時 10 次會暫停，防亂猜；好記的自訂序號容易
被猜，私人用途用隨機產生或指定只有某人能兌換。

啟用步驟（順序不要顛倒）：

1. **先確認金幣 SQL 已跑過**（上一節的
   `coins-security.sql`），再到 SQL Editor 貼上
   `assets/redeem-codes.sql` 整份 → **Run**。
   可重複執行，不刪序號與兌換紀錄。
2. **再推送新版前端**。先推也沒關係，兌換區會顯示
   「尚未啟用」，補跑 SQL 後立刻可用。
3. **驗證**：產生一組測試序號（下例），登入後到
   「個人資料」兌換，確認金幣／物品進背包；同一組
   再兌換一次應顯示「已經兌換過了」（per_member
   換另一個帳號還能領）。

管理員產生序號（SQL Editor 執行，回傳的 `code`
只出現這一次，抄下來給對方；弄丟只能作廢重發）：

```sql
-- 自訂中文序號，每人各領一次，7 天內有效（活動用）
select public.create_redeem_code(
  p_code => '聖誕快樂', p_mode => 'per_member',
  p_coins => 500, p_note => '聖誕活動', p_expires_days => 7);
-- 自訂序號，一次性（p_mode 不給就是 once）
select public.create_redeem_code(
  p_code => 'welcome2026', p_coins => 300, p_note => '新人禮');
-- 隨機序號（不給 p_code），金幣＋物品，
-- 指定只有 M 能兌換、永不過期
select public.create_redeem_code(
  p_coins => 1200,
  p_items => '[{"id":"hat-red","name":"紅帽子","icon":"🎩","qty":1}]'::jsonb,
  p_note => '補償', p_for_letter => 'M');
```

把 G 的背包搬給新帳號 M（忘記 4 個數字、已創
新帳號時）：先查
`select letter, nickname, coins, items from public.members where letter = 'G';`
把查到的 `coins` / `items` 填進 `create_redeem_code`
並指定 `p_for_letter => 'M'`，序號給她兌換；她確認
成功後再清空 G，避免同一份資產兩邊都有：
`update public.members set coins = 0, items = '[]'::jsonb where letter = 'G';`
（序號只搬金幣與物品，暱稱／造型不含在內。）

查看序號狀態與已領人數（看不到明碼）：
`select c.id, c.mode, c.coins, c.note, c.for_letter, c.expires_at, c.used_by, count(r.letter) as claimed from public.redeem_codes c left join public.redeem_redemptions r on r.code_id = c.id group by c.id order by c.id desc;`
作廢序號（停止再領，已領到的人不受影響）：
`delete from public.redeem_codes where id = 123;`
（換成序號 id）。兌換入帳也寫進 `wallet_ledger`
（kind 為 `redeem_coins` / `redeem_item`）。
不要把 `create_redeem_code` 開放給前端角色——
前端能產生序號就等於能自己印金幣。

## 聊天訊息自動清理（保留 30 天、上限 5000 則）

1. Supabase 後台左側 **SQL Editor** → New query →
   貼上 `assets/messages-cleanup.sql` 整份 → **Run**。
   它會建立 `cleanup_messages()`、用 pg_cron 排程每天
   台北時間 03:17 自動清理，並立刻先清一次
   （⚠️ 30 天前／超過 5000 則的最舊訊息會被刪，
   不能復原；不想立刻刪就先把檔尾 `select` 註解掉）。
2. 驗證排程：`select jobname, schedule, active from cron.job;`
   若 pg_cron 啟用失敗，照 SQL 檔尾的替代做法處理
   （後台 Extensions 啟用 pg_cron 後重跑，或手動執行
   `select public.cleanup_messages();`）。
3. 前端本來就只載入最近 100 則，清理不影響使用；
   清理函數只開放後端，前端刪不了任何人的紀錄。

## 本機資料盤點（哪些在雲端、哪些只在本機）

| 資料 | 位置 | 說明 |
| --- | --- | --- |
| 暱稱／造型／狀態／金幣／物品 | 雲端 `members` | 換裝置登入還在（金幣／物品在專用欄位 `coins`/`items`，前端不能直接改，見「金幣／物品後端驗證」） |
| 聊天紀錄 | 雲端 `messages` | 線上模式只存雲端 |
| 身分證英文／數字雜湊／數字密文 | 雲端 `members` | 數字只有密文 `pin_cipher`，本人登入才解密顯示 |
| 登入通行證＋暱稱造型快照（`lobby_remember`／`lobby_session`） | 本機 localStorage／sessionStorage | 勾「記住我」存前者、沒勾存後者（關分頁清除）；只是這台裝置的登入憑證＋開場快照，雲端才是正本，不含數字明碼 |
| 裝置識別碼（`lobby_clientId`） | 本機 localStorage | 分辨這台瀏覽器的連線用，本來就該每台不同，不存雲端 |
| 音效開關（`lobby_sound`） | 本機 localStorage | 唯一未存雲端的個人偏好，每台裝置各自記 |
| 本機聊天（`lobby_msgs`） | 本機 localStorage | 只有未連 Supabase 的 demo 模式才寫；線上模式不寫 |
| 舊版暱稱／造型／狀態（`lobby_nick` 等） | 本機 localStorage | 已改存雲端，載入時自動清除舊資料 |

Supabase 通行證本身不另存（`persistSession: false`），
只用上面那份登入快照還原；沒有用 cookie 或 IndexedDB。

## 上線後自我測試（2 分鐘）

1. 用兩個不同的瀏覽器（或一個正常視窗＋一個無痕視窗）開網址。
2. 兩邊各取不同暱稱、輸入通關密語進入。
3. 確認：看得到對方人物、走動位置同步、聊天泡泡與紀錄即時出現、
   貼圖／表情／狀態切換同步、Z/X/C/V 互動與抓人放下都正常、
   右上角連線燈是綠色「連線中」。
4. 重新整理一邊：最近 100 則聊天紀錄還在。

## 注意事項

- **免費方案久未使用會暫停**：Supabase 免費專案閒置約一週會自動暫停，
  到 Supabase 後台按 **Restore** 即可恢復，資料不會不見。
- **通關密語＋身分證是帳號系統**：完成上面「資安升級」後，
  沒登入的人拿公開金鑰也讀不到聊天紀錄。升級完成前仍是前端門檻，
  網址只給朋友、不要聊敏感內容。想換密語：改 `CONFIG.passphraseHash`、
  同步改 `members-setup.sql` 的 `v_pass_hash` 重跑，再重跑升級兩段 SQL。
- **清理聊天紀錄**：登入 Supabase 後台 → Table Editor → `messages` 表，
  可以直接看／刪紀錄。
- 暱稱、造型、狀態會記在各自的瀏覽器裡，下次進來按「快速回大廳」即可。
