# 參考作品研究：放置 RPG／roguelite／MUD 的自動推進、卡關與介入

> 對應票：#60「參考作品：放置 RPG／roguelite／MUD 如何自動推進與處理卡關」
> 地圖：#58（文字 MUD 風、放置型 roguelite 的 herdr layout 遊戲）
> 用語依 `CONTEXT.md`：**主角**、**一局**。
> 本檔只提供選項與證據，不做最終設計決定（那是 #61–#63 的 grilling 票）。

## 研究問題

1. 這些作品怎麼讓冒險「自己往前走」？
2. 它們怎麼定義「卡關」？沒有卡關的作品長什麼樣？
3. 玩家在哪裡介入？介入的形式是什麼（決策、數值、佈置、指令）？
4. 死亡／失敗的代價怎麼算？
5. 永久成長保留什麼？
6. 純文字（或近乎純文字）的呈現，怎麼讓紀錄好看？

目標情境（來自 #58 的前提）：**一局約對應 1 小時 agent 實際工作量**、主角自動冒險、玩家**只在卡關或一局結束時介入**、文字優先。

## 方法與證據等級

- 優先一手來源：官方網站／官方手冊、開發者 FAQ、開源專案的原始碼與手冊、官方 wiki。
- 少數規則（例如 Loop Hero 死亡的資源保留比例）只有媒體報導可查，會標明 **[二手]**。
- 由多個一手事實推出、但沒有直接陳述的結論，標 **[推論]**。
- 原始碼引用格式：`檔案:行號`，並附上 commit。

---

## 1. Progress Quest（2002；零輸入 RPG）

**一局怎麼構成**：沒有「局」。單一角色從 1 級一路往上，遊戲自己接任務、自己殺怪、自己回城賣裝、自己接續任務（官方手冊：*"Progress Quest supplies your character with an endless series of victims, as well as exciting quests which keep your quest log full to the brim at all times."*）。首頁顯示 20 週年時 Hall of Fame 有 11 位 99 級、1 位 100 級角色——一局就是「一個角色的餘生」。

**什麼算卡關**：沒有。怪物永遠供應，任務永遠有下一件；也沒有「打不贏」的狀態。

**玩家在哪裡介入**：只有開局——選名字、種族、職業，`Roll` 屬性（還可以 `Unroll` 退回上一次）。手冊明說：*"There is no need to interact with it at all; it will make progress with you or without you."* 這是一款「fire and forget」RPG。

**死亡／失敗的代價**：抽象化掉了。手冊：角色會被太強的怪殺死，但*"this concept has been abstracted out of the game and takes effect simply by somewhat reducing the experience accumulated for each successful murder."* 也就是「失敗」只剩「經驗少一點」。

**永久成長保留什麼**：全部。單一存檔，升級與完成任務時自動存檔；關掉程式就不推進（*"Your character will make no progress once you quit the program"*）。

**純文字呈現怎麼讓紀錄好看**：單一畫面同時有：怪物、戰利品、任務清單、經驗條、負重條。每個擊殺／掉落／任務完成都是**一行**事件；長期進度用進度條承載。負重滿了自動回城賣裝、有錢就自動換裝備——把「重複的雜事」寫成玩家不用看的自動段落。

**對我們的意義**：它是「自動推進」的極端值：**完全沒有介入點**，遊戲變成螢幕保護程式；但它的「一行一事件 + 進度條」是文字紀錄的最小漂亮單位。
- 證據：<https://progressquest.com/info.php>、<https://progressquest.com/>、原始碼 <https://bitbucket.org/grumdrig/pq>（Delphi，2024-02-11 仍有更新）。

---

## 2. Loop Hero（2021；自動戰鬥＋玩家佈置）

**一局怎麼構成**：一次「expedition」。出發前選職業與牌組，沿隨機生成的環路自動戰鬥；玩家在環路上放卡片（地形、建築、敵人）改變難度與產出；每走完一圈，敵人與裝備等級上升；地圖完成度滿了，章節 Boss 在營火生成（官方 About 頁；wiki〈Campfire (tile)〉）。

**什麼算卡關**：不是「停住」，是**曲線壓過來**。每次經過營火 loop counter +1，敵人與裝備等級上升；牌放太多會把自己淹掉（官方：*"Find balance between the cards to increase your chances of survival"*）。真正的關卡是「Boss 打不贏」或「血線撐不住」，此時只剩撤退或死亡。

**玩家在哪裡介入**：放卡、換裝（官方：*"recover stronger loot to equip on the fly"*）、決定何時撤退、決定何時挑戰 Boss（Boss 生成在營火，wiki 明說仍可先撤退）。

**死亡／失敗的代價**：**分級**。
- 在營火（唯一安全點）撤退：全部帶走（wiki〈Campfire (tile)〉：*"The campfire is the only safe place to retreat"*）。
- 環路中途撤退：損失 40% 資源（同上）。
- 死亡：只保留 30% 資源 **[二手：Polygon、IGN 的攻略，兩者一致]**。

**永久成長保留什麼**：營地（建築、補給、生產設施）與解鎖（職業、卡片、守護者）。官方：*"Turn hard-earned resources into campsite upgrades and gain valuable reinforcements with each completed loop."*

**純文字呈現怎麼讓紀錄好看**：它不是文字遊戲；可借的是「每圈一個數字」（loop counter）與「一局結算」——用少量數字表達長期壓力，而不是流水帳。

**對我們的意義**：把「撤退」做成**玩家主動、可計算的決策**，並且用三檔保留比例讓「貪 vs 收」有張力。
- 證據：<https://loophero.com/about>、<https://store.steampowered.com/app/1282730>、<https://loophero.fandom.com/wiki/Campfire_(tile)>、[二手] <https://www.polygon.com/loop-hero-guides/22321767/beginners-tips-tricks-planning-adventure-camp-card-tile-place-path-build-upgrade>、<https://www.ign.com/wikis/loop-hero/Risk_Vs._Reward>。

---

## 3. A Dark Room（2013；文字放置）

**一局怎麼構成**：從村莊「embark」，帶著自己配的補給（outfit：水、食物、火把、武器）進入世界地圖探險；走到沒補給、或選擇回家（`goHome` 註解：*"Home safe! Commit the changes."*）為止。村莊本身是一個持續運轉的放置層：房間的火會隨時間冷卻（`script/room.js:6`，`_FIRE_COOL_DELAY: 5 * 60 * 1000`），要回來添柴；村民會自動採集。

**什麼算卡關**：資源與風險管理。補給耗盡、血量低、事件選錯——沒有明確的「等級牆」，而是「再深入一點就會死」。

**玩家在哪裡介入**：事件場景的 2–3 個按鈕（例：抓到的賊要吊死還是放走，`script/events/global.js:21`、`:25`）；出發前挑補給；決定繼續前進或回家。事件之外，遊戲自己跑。

**死亡／失敗的代價**：**清掉本局、保住村莊**。`script/world.js:918-927`：

```js
die: function() {
  ...
  // Dead! Discard any world changes and go home
  World.state = null;
  Path.outfit = {};
```

世界地圖上的改動與這趟帶出去的補給全部丟棄；村莊的 stores／建築不動。另有 prestige 機制把部分 stores 轉成新存檔的起點（`script/prestige.js`）。

**永久成長保留什麼**：村莊（人口、建築、科技）。這是「本局層 vs 永久層」最乾淨的示範之一。

**純文字呈現怎麼讓紀錄好看**：一行式通知（*"the fire is burning"*、*"a thief is caught"*）加上短句、全小寫、第二人稱的事件敘述；事件用「段落＋按鈕」而不是數值表。它證明：**文字只要有「事件」與「選擇」，就不需要美術**。

**對我們的意義**：「死亡只清本局」與「事件即介入點」都可以直接搬；火的 5 分鐘冷卻則是「回訪節奏」的具體機制。
- 證據：原始碼 <https://github.com/doublespeakgames/adarkroom>（commit `1fada4620b6c66bd07bf15a3f1eb8223df8bc1d7`）：`script/world.js:918-927`、`:948-949`、`script/room.js:6`、`script/events/global.js:6-25`、`script/prestige.js`；官網 <https://adarkroom.doublespeakgames.com/>。

---

## 4. Melvor Idle（2020；放置＋門檻）

**一局怎麼構成**：沒有「局」，只有單一角色與技能。戰鬥是一個「動作」：選怪 → 自動攻擊 → 自動吃食物；關掉遊戲後，回來時最多補算 24 小時（官方 wiki〈Offline Progression〉：*"allows the game to progress while closed ... up to a maximum of 24 hours"*）。

**什麼算卡關**：兩種牆，都很明確。
1. **戰鬥牆**：`Auto Eat` 的門檻低於怪物最大傷害就不能放著打。wiki〈Combat〉：*"Upgrading this as quickly as possible is critical."*、*"you will be able to start idling if your Auto Eat threshold is higher than the monster's max hit."*
2. **進度牆**：Adventure 模式把技能鎖住，要用金幣買；而且*"Non-Combat skill levels cannot go above your Combat Level."*（wiki〈Adventure〉）。Hardcore 模式另有 bank 20 格上限。

**玩家在哪裡介入**：換動作、買升級、補食物、決定要不要離線掛。介入是「投資哪個缺口」，不是「打哪一招」。

**死亡／失敗的代價**：隨機選一個裝備欄位，該欄裝備**永久消失**（彈藥／召喚碑整疊消失）；Hardcore 角色死亡直接刪除（wiki〈Combat#Death〉、〈Hardcore〉）。

**永久成長保留什麼**：全部在同一存檔（技能、銀行、裝備、任務）。離線也照算。

**純文字呈現怎麼讓紀錄好看**：回來時的「Welcome Back」摘要（做了什麼、拿到什麼）＋戰鬥掉落清單＋技能進度。**摘要**是它讓「不在場的時間」變得可讀的關鍵。

**對我們的意義**：「卡關＝可命名的缺口（門檻）」比「隨機死亡」更適合放置遊戲；「回訪摘要」是文字紀錄的第一層。
- 證據：<https://melvoridle.com/>（meta：*"A web-based idle/incremental game."*）、<https://wiki.melvoridle.com/w/Offline_Progression>、<https://wiki.melvoridle.com/w/Combat>（Death、Auto Eat 段）、<https://wiki.melvoridle.com/w/Adventure>、<https://wiki.melvoridle.com/w/Hardcore>。

---

## 5. MUD 的自動練功機器人／trigger 腳本

**一局怎麼構成**：一次掛機／練功時段。典型迴圈：走到怪區 → 觸發戰鬥 → 補血 → 撿寶 → 等 repop → 重來。客戶端把這個迴圈拆成零件：
- `#action`：收到某行訊息就送出一串指令（trigger），<https://tintin.mudhalla.net/manual/action.php>。
- `#ticker`：每 N 秒送一次指令（*"Executes given command every # of seconds."*），<https://tintin.mudhalla.net/manual/ticker.php>。
- `#gag`：把含特定字串的行直接吃掉（*"Removes any line that contains the string."*），<https://tintin.mudhalla.net/manual/gag.php>；搭配 `#substitute`、`#highlight` 整理文字流。

**什麼算卡關**：對腳本而言，卡關＝「腳本沒寫到的狀況」：等級／任務／裝備門檻、突發 PvP、需要跟人交涉。腳本只會處理預期內的事。

**玩家在哪裡介入**：MUD 的營運規則把「人類決策」寫成規則核心。Aardwolf 的 ToS 第 7 條：*"No bot playing. The only trigger/client script you may have while not at your keyboard is one to simply keep you online."* 細則更清楚：*"If your scripts are playing the game for you, they are illegal whether or not you are at the screen or not."* 但允許 *"triggers that just help you play the game, quaff potions in combat, rewield after a disarm etc because if you walk away from the screen once your current fight is done you will no longer be playing the game"*（<https://www.aardwolf.com/mud/trigbot.html>）。

**死亡／失敗的代價**：各 MUD 規則不同（本檔不宣稱特定數值）。真正的「失敗」是**被管理者判定為 bot**：角色可能被移除。

**永久成長保留什麼**：角色、裝備、階級（各 MUD 不同；Aardwolf 的進程是 Superheroes → Remorts → Tiers，見 ToS 開頭）。

**純文字呈現怎麼讓紀錄好看**：MUD 是純文字流的極致。玩家的做法不是「寫得更長」，而是**壓縮**：`#gag` 吃掉重複行、`#substitute` 改寫、`#highlight` 標重點；`#ticker` 定時、`#action` 反應。這其實就是「自動推進＋文字整理」的手工業版本。

**對我們的意義**：這是**反例兼方法論**——自動化的合法邊界是「單一戰鬥內的反應」，不得跨越到下一個需要人決策的點。我們的「自動冒險」應該長得像「允許範圍內的 trigger」，而不是「全自動 bot」。
- 證據：TinTin++ 手冊（上列三頁）、Aardwolf ToS <https://www.aardwolf.com/rules.html> 與〈Triggers and Bots〉<https://www.aardwolf.com/mud/trigbot.html>。

---

## 6.（補充）Dungeon Crawl Stone Soup：斷路器式自動探索

**一局怎麼構成**：一個角色、一次下潛，目標是 Orb of Zot；HP 歸零就死（手冊：*"You die if your health drops to zero or less"*，`crawl-ref/docs/crawl_manual.rst:170`）。

**什麼算卡關**：不是數值牆，是「遇到打不過的東西」。所以遊戲把「自動」做成**隨時會被危險打斷**：
- `o` 自動探索、`G` 跨層旅行；`Tab` 自動攻擊最近的敵人；`5` 休息到滿（`crawl_manual.rst:449-470`、`:2378-2383`、`:340-344`）。
- 休息*"stops if a monster appears or if you are otherwise interrupted"*（`:352-356`）。
- 自動探索會停下的條件是一份**明確清單**：`item, stair, portal, branch, shop, altar, runed_door, transporter, ...`（`crawl-ref/source/initfile.cc:565-571`）；玩家還能自訂哪些訊息要打斷、哪些不要（`runrest_stop_message`、`interrupt_<delay>`，`crawl-ref/docs/options_guide.txt:1015-1060`）。

**玩家在哪裡介入**：每一次中斷就是一次決策。玩家不在時，遊戲不會自己走下去——它會停在需要你的地方。

**死亡／失敗的代價**：permadeath。遊戲結束後存檔不再存在（`crawl-ref/source/files.cc:1592-1594` 的註解：*"the save no longer exists ... after the game end"*）。

**永久成長保留什麼**：**沒有**（只有分數與紀錄檔）**[推論：原始碼中沒有任何跨角色繼承機制]**。這讓一局的張力最大。

**純文字呈現怎麼讓紀錄好看**：message log，加上死亡後留下的 **morgue／character dump**：存檔時自動建立或更新（`dump_on_save = true`，`options_guide.txt:2718`），寫到 `morgues/`（`:529-531`），最後列出這局殺過的所有怪物（`:2723-2730`）。一局變成一封可讀的傳記——這是「文字紀錄好看」最強的範例。

**對我們的意義**：「自動推進」的正確形狀是**斷路器**：預設自己走，遇到清單上的事就停，停下的原因寫進紀錄。
- 證據：原始碼 <https://github.com/crawl/crawl>（手冊與程式碼行號如上）。

---

## 7.（補充，反例）Hades：永久層與「死亡即內容」

**一局怎麼構成**：一次逃脫嘗試，即時操作；每次重新組合奧林帕斯祝福（官方 FAQ：*"Each time you play, you'll combine the divine might of various Olympian gods with your own in new ways"*）。

**什麼算卡關**：技術牆（Boss／房型）。遊戲用兩個系統調節：God Mode *"makes you more resilient to damage (and a little tougher still each time you die)"*；後期用 Pact of Punishment 加難度（FAQ）。

**玩家在哪裡介入**：全程。這正是它**不適合**當我們的主要參考：它要求持續輸入，和「agent 在等回應時遊戲自己跑」相反。

**死亡／失敗的代價**：本局清空、回 House；永久層保留。官方 FAQ 說它提供 *"permanent progression systems"*；patch notes 顯示 Mirror of Night 用 Darkness／Keys 解鎖，且調整成本時會**退還** Darkness（*"You may receive a large surplus of Darkness, as a refund from adjusted Mirror of Night costs"*）。**[推論]** 本局祝福不跨局（FAQ 的「每次重新組合」＋永久層限於 Mirror of Night）。

**永久成長保留什麼**：Mirror of Night 天賦、武器解鎖、角色關係與故事。死亡本身是敘事內容（角色記得你）。

**純文字呈現怎麼讓紀錄好看**：對話、Codex、Fated List（清單式紀錄）；死亡被寫成故事，而不是錯誤訊息。

**對我們的意義**：**反例**（不要學它的操作密度），但永久層的設計值得借：永久成長要有上限感，並用「難度調節」把張力加回來。
- 證據：<https://www.supergiantgames.com/blog/hades-faq/>、<https://www.supergiantgames.com/games/hades/>、Hades 官方 patch notes（Steam news，appid 1145360）。

---

## 橫向對照

| 作品 | 一局單位 | 卡關是什麼 | 介入點 | 死亡代價 | 永久成長 | 文字紀錄 |
| --- | --- | --- | --- | --- | --- | --- |
| Progress Quest | 無（單一角色） | 不存在 | 只有開局 | 抽象成少拿經驗 | 全部 | 一行一事件＋進度條 |
| Loop Hero | 一次 expedition | 難度曲線壓過來 | 放卡、換裝、撤退 | 保留 30% 資源 **[二手]** | 營地、解鎖 | 非文字；每圈數字＋結算 |
| A Dark Room | 一次遠征 | 補給／血量 | 事件按鈕、出發補給、回家 | 丟本局世界改動與補給 | 村莊 | 一行通知＋短句事件 |
| Melvor Idle | 無（動作迴圈） | Auto Eat 門檻、技能解鎖上限 | 換動作、買升級 | 隨機掉一件裝備；Hardcore 刪角 | 全部 | 離線摘要＋掉落清單 |
| MUD bot | 一次掛機 | 腳本沒寫到的狀況 | 人類決策（規則要求） | 各 MUD 不同；被判定 bot 會失去角色 | 角色／階級 | 文字流＋gag 壓縮 |
| DCSS | 一個角色一次下潛 | 打不過的怪／樓層 | 每次中斷 | permadeath | 無 | message log＋morgue |
| Hades | 一次逃脫 | 技術牆 | 全程 | 清本局、留永久層 | Mirror of Night 等 | 對話／Codex |

---

## 可借用的設計模式（適用於「一局≈1 小時 agent 工作量、只在卡關或一局結束介入」）

### P1 斷路器式自動推進（interrupt-driven auto-advance）

**機制**：冒險以「事件」為單位自動推進；停下條件是一份有限、可調的清單（遇到危險、岔路、寶物、事件、一局結束）。每次停下在紀錄裡留一行「為什麼停」，並給 2–4 個有限選項。

**證據**：DCSS 的 `explore_stop` 清單與「休息遇怪即停」；DCSS 可自訂打斷訊息；ADR 事件會暫停並出按鈕；TinTin `#action` 是同一個概念的手寫版。

**優點**：不需要持續在場；決策密度可控；文字日誌天然就是事件流；雜訊可調。
**缺點**：斷點設計是調校工作——太密會煩、太少會錯過；需要「未回應時的安全預設」（例如自動撤退）。
**可借用**：把停點寫成規則檔（像 `explore_stop`），而不是散在程式裡；停點型別決定紀錄的句子模板。

### P2 卡關＝可命名的門檻，不是隨機死亡

**機制**：卡關表現為「推進率掉到 0，且缺口可以一句話說清楚」（火力不足、補給不足、抗性不足、路線不對）。此時給出「投資哪個缺口」的選項，而不是叫人重打。

**證據**：Melvor 的 Auto Eat 門檻與 Adventure 的技能上限；Loop Hero 的 loop counter 難度曲線（壓力可預期地上升）；Aardwolf 的階級進程。

**優點**：可解釋、可學習；不會因為沒看而永久失去；文字只需要寫一句「你的劍砍不穿牠的皮」。
**缺點**：需要清楚的數值語言；牆太軟就沒有張力。
**可借用**：卡關時生成「診斷句＋2–3 個投資選項」，並把診斷句寫進日誌（這也是「紀錄好看」的素材）。

### P3 三檔收場（安全收手／撤退／死亡）

**機制**：三種結束方式的保留比例固定且公開：安全收手 100%、中途撤退 60%、死亡 30%（數字可調，重點是**分級且可預期**）。死亡只動本局層。

**證據**：Loop Hero 的 100%／60%／30%（前兩者 wiki、第三者 **[二手]**）；ADR 死亡清本局、村莊不動；Melvor 死亡掉一件裝備；Hades 清本局留永久層。

**優點**：撤退本身成為主要介入點；失敗可預期，不會因為一次意外全毀。
**缺點**：比例失衡——保留太多死亡無感，太少則挫折。
**可借用**：把「撤退」做成需要玩家按一下的決策（而不是自動），並在日誌寫出「你帶著 60% 的成果回到營地」。

### P4 收成摘要／墓誌銘（digest & morgue）

**機制**：一局結束或回訪時，先給 3–5 行摘要（走到哪、殺了什麼、拿到什麼、為何結束），可展開完整紀錄；重複事件合併成一行（「你殺了 12 隻哥布林」）。

**證據**：Melvor 的 Welcome Back 摘要；DCSS 的 morgue（自動在存檔時更新、列出擊殺）；ADR 的一行通知；PQ 的一行一事件。

**優點**：文字遊戲也能「好看」；旁觀者 3 秒抓到重點；摘要本身就是記憶錨點。
**缺點**：摘要會膨脹；需要分層（ticker／一局摘要／長期年鑑）。
**可借用**：三層紀錄——即時一行 ticker、一局摘要、跨局年鑑（只記里程碑）。

### P5 兩層成長硬分離（本局層 vs 永久層）

**機制**：本局層（裝備、狀態、深度）一局結束清空；永久層（主角等級、稱號、解鎖）只進不退。永久層要搭配「難度補償」，否則後期沒有張力。

**證據**：Loop Hero 營地；ADR 村莊；Hades Mirror of Night ＋ Pact of Punishment／God Mode；Melvor 單存檔但技能永久成長。

**優點**：失敗有價值；長期目標明確；「一局」可以被犧牲。
**缺點**：永久層過強會讓本局失去意義（Hades 用 Heat/Pact 補，Loop Hero 用章節 Boss 補）。
**可借用**：永久層只管「解鎖與少量加成」，不要讓它能直接跳過本局的核心決策。

### P6 反例：零輸入與全自動

**證據**：PQ 完全沒有介入點（*"There is no need to interact with it at all"*），遊戲變螢幕保護程式；Aardwolf 明文禁止「替玩家玩」的 trigger，只允許單場戰鬥內的反應；Hades 需要全程即時輸入。

**結論**：自動化的定義應該是「**在你不在時，把冒險推進到下一個需要你的點**」，而不是「替你玩完」。卡關必須要求一個只有玩家能給的選擇，否則它就不是卡關，只是延遲。

---

## 對本專案的直接含意（選項，不是決定）

- **一局長度用「事件數」定義**，而不是牆上時間：把「1 小時 agent 實際工作量」換算成 N 個冒險事件（N 由 #61–#63 定），比較好調校，也不受 agent 等待時間影響。
- **卡關要有三種來源**：數值牆（打不穿）、資源牆（補給不足）、選擇牆（岔路／事件）。三者都能用一句話寫進日誌。
- **介入必須是有限選項**：2–4 個按鈕，能在文字裡一句話說完；沒有回應時要有保守預設（例如自動撤退）。
- **死亡要能寫成一句墓誌銘**：如果寫不出來，代表死因設計不清楚。
- **旁觀者模式**：一行 ticker ＋ 暫停時的「需要你決定」提示；不看也不會漏掉需要決定的事（與 #58 的前提一致）。

## 留給 #61–#63 的問題

1. 一局的結束條件有哪些（死亡／撤退／達成目標）？各自對應多少 agent 工作量？
2. 斷點清單要多長？未回應時的安全預設是什麼？
3. 三檔保留比例與永久層的內容、成長上限？
4. 文字紀錄要分幾層（即時／一局／長期）？哪一層要能重播？

## 來源清單

- Progress Quest：<https://progressquest.com/>、<https://progressquest.com/info.php>、<https://progressquest.com/faq.php>、原始碼 <https://bitbucket.org/grumdrig/pq>
- Loop Hero：<https://loophero.com/about>、<https://store.steampowered.com/app/1282730>、<https://loophero.fandom.com/wiki/Campfire_(tile)>、<https://loophero.fandom.com/wiki/Materials>；[二手] <https://www.polygon.com/loop-hero-guides/22321767/beginners-tips-tricks-planning-adventure-camp-card-tile-place-path-build-upgrade>、<https://www.ign.com/wikis/loop-hero/Risk_Vs._Reward>
- A Dark Room：<https://adarkroom.doublespeakgames.com/>、<https://github.com/doublespeakgames/adarkroom>（`1fada4620b6c66bd07bf15a3f1eb8223df8bc1d7`）
- Melvor Idle：<https://melvoridle.com/>、<https://wiki.melvoridle.com/w/Offline_Progression>、<https://wiki.melvoridle.com/w/Combat>、<https://wiki.melvoridle.com/w/Adventure>、<https://wiki.melvoridle.com/w/Hardcore>、<https://wiki.melvoridle.com/w/Game_Mode>
- MUD：<https://tintin.mudhalla.net/manual/action.php>、<https://tintin.mudhalla.net/manual/ticker.php>、<https://tintin.mudhalla.net/manual/gag.php>、<https://www.aardwolf.com/rules.html>、<https://www.aardwolf.com/mud/trigbot.html>
- DCSS：<https://github.com/crawl/crawl>（`crawl-ref/docs/crawl_manual.rst`、`crawl-ref/docs/options_guide.txt`、`crawl-ref/source/initfile.cc`、`crawl-ref/source/files.cc`）
- Hades：<https://www.supergiantgames.com/games/hades/>、<https://www.supergiantgames.com/blog/hades-faq/>、Steam 官方 patch notes（appid 1145360）
