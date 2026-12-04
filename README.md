# herdr-delve：主角冒險

herdr 裡的文字放置遊戲。有 agent 工作時，主角帶著夥伴冒險；沒有時就原地歇息。平常看狀態列，要看遭遇、介入或翻旅誌，再打開遊戲 tab。

![主角冒險的遊戲 tab 與狀態列](preview.png)

## Install｜安裝

**安裝前先看：**mod 讀取 herdr 回報的 agent 工作狀態、終端與子終端的關係、機器連線狀態、pane 和 tab 資訊；不讀終端輸出、對話或專案檔案，也不連網。計時與模擬在 herdr 視窗內執行。mod 讀取隨附的內容表與主題包，並在 `data/herdr-delve/` 讀寫存檔、備份與紀錄。**mod 執行時**只呼叫兩種外部指令：`mkdir -p` 建立存檔資料夾，`herdr-app do` 開啟或選取遊戲 tab、傳送遊戲指令。沒有外部 hook 或常駐程序，不綁預設快捷鍵，不碰 `keys.json`。

1. 在 herdr 顯示想放狀態列的 layout。請你的 agent：「依 herdr 的 add 流程和 [RECIPE.md](RECIPE.md) 安裝 [herdr-delve](https://github.com/kaihg/herdr-delve)，只放進現在這份 layout。」**安裝時**由 agent 複製 mod 檔案，並修改目標 layout 的 JSON；若是內建版，要先取得你的同意才建立並切到個人副本。
2. 在已開啟的 space 點狀態列文字，或在指令面板選「主角冒險：遊戲 tab」。第一次會停在營地，按「出發」。要調整下一局，選「主角冒險：營地頁」。
3. 遊戲 tab 先顯示當下場景、回城卷與撤退入口。遭遇中可直接看雙方的血量條、血量數字與目前動作；窄而矮的視窗會把撤退預約排在遭遇之後。要看經驗或這一局找到的貨幣，展開「路線與詳細資料」。

終端也能開啟這兩個入口：

```sh
herdr-app do tab.new --name 主角冒險 --mod herdr-delve
herdr-app do herdr-delve.openCampFromStatus
```

第一行會新增 tab；已有遊戲 tab 時，點狀態列文字會選回它。第二行需要目前畫面有狀態列或遊戲 tab 可接收指令。

## Update｜更新

直接用新版 `mods/herdr-delve/` 的內容覆蓋原本的 `mods/herdr-delve/`。不要重跑 add，不改 layout，也不動 `data/`。可請 agent 代做；若已取得新版 repo，在根目錄執行：

```sh
app_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
rsync -a mods/herdr-delve/ "$app_home/mods/herdr-delve/"
herdr-app check "$app_home/mods/herdr-delve"
```

herdr 會重新載入 mod。開啟遊戲 tab 確認進度接續。

## Remove｜移除

1. 從安裝過的 layout 移除 `herdr-delve` 狀態列。若為它包了一層 row，把原 tab 列連同原尺寸放回原位；若是浮動 block，只移除該筆 `floating` 項目。**保留個人 layout**，包括安裝時 clone 的副本。
2. 關閉所有「主角冒險」遊戲 tab，再刪除 app home 裡的 `mods/herdr-delve/`。若用 CLI，先用 `herdr-app ls` 找到各遊戲 tab 的 `id`，確認不是工作 tab，再逐一執行 `herdr-app do tab.close --id "$tab_id"`（`tab_id` 填入該遊戲 tab 的 `id`）。
3. **預設保留 `data/herdr-delve/`**，日後重裝即可接續。只有確定不要進度時，才另行手動刪除這個資料夾。

## Watch out｜什麼時候會歇息

切到**沒有狀態列**的 layout 並重開 herdr 後，要先選回或打開遊戲 tab，主角才有機會行進。背景裡有上次留下的 tab 不算。遊戲出現過、有 agent 正在工作，出發後才會行進；不在時不補算。多個 agent 同時工作也不加速。

狀態列說的是當下場景，不會逐擊播報。點敘事句直接回到這一幕；從「營地頁」或「旅誌」再開，會接回原本的閱讀位置。卡關、重刷另列在敘事旁，窄版也看得到。

遊戲 tab 的「最近紀錄」會突出最近一次捕捉、隊伍升級、守門者勝利或全隊倒下的結果。下一步的普通動作不會洗掉它，也不會另外發出提示。

發佈到 herdr.dev 的 GitHub repo topic 是 `herdr-mod`。暗黑破壞神為非官方主題包，權利歸屬見 [THEME-NOTICE](mods/herdr-delve/THEME-NOTICE)。
