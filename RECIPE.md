# herdr-delve：主角冒險

日常 layout 多一行狀態列，告訴你主角正在做什麼；點開才看見整局冒險。它是 mod，不是要取代工作環境的新 layout。

![主角冒險](preview.png)

## What you see｜畫面

有 tab 列時，右邊 440 px 放一行狀態列：左側圖示在行進時動、歇息與營地時靜止；敘事旁的實心小格表示本局已走到第幾個區域。空間不足會先省略小格，保留敘事、卡關／重刷標記與「營地」或「出發」按鈕。沒有 tab 列時，狀態列浮在視窗右上角。遊戲 tab 依序呈現這一局的進度、當前場景、夥伴與最近紀錄；營地調整下一局，旅誌可翻局摘要、圖鑑與殘頁。字體與配色沿用 herdr 主題。

## How it behaves｜操作

主角只在有 agent 回報 `working` 時行進；全部在等回覆、閒置、完成或狀態未知就歇息，停在原處，不補算。即使有多個 agent 或同時開狀態列與遊戲 tab，仍只有一位主角。點狀態列文字開遊戲 tab；點旁邊的動作可進營地或出發。指令面板另有「主角冒險：遊戲 tab」和「主角冒險：營地頁」。不新增按鍵，也不修改 `keys.json`。

## Built from｜agent 安裝步驟

1. **寫入前**讀這份 recipe、隨附 mod、`herdr-app --skill` 的輸出，以及 app home 的 `AGENTS.md`（`$app_home/AGENTS.md`，`app_home` 見下一步）中「Layouts and mods other people made」的安裝流程。向使用者說明 [README 的安裝影響](README.md#install安裝)：mod 執行時讀取 herdr 的活動與視窗資訊、自己的內容與存檔；只執行 `mkdir -p` 和 `herdr-app do`，不讀專案、不連網。安裝 agent 則會複製 mod 檔案並修改一份 layout JSON。
2. 首次安裝先取得 app home 與目前顯示的 layout 名稱：

   ```sh
   app_home="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
   name=$(herdr-app status | jq -er '.layout | strings | select(length > 0)')
   ```

   若沒取得名稱就停止。以下路徑皆相對於 `$app_home`。讀取 `layouts/$name.json`；若宿主的 `installed.json` 含有 `layout:<原名>` 鍵，這就是內建 layout。**只裝到當下顯示的這一份**；不要遍歷修改其他 layout。若已裝本 mod，改走 README 的 Update；遇到無關的同名資料夾先停，不覆蓋、不自行改名。
3. 個人 layout 直接沿用。**內建 layout 要先問**：「是否要建立並切到 `<原名>-delve`？副本不會跟著內建版更新。」拒絕就停止，不寫檔。同意才執行 `herdr-app do layout.clone --name "$name" --as "${name}-delve"`（`name` 是步驟 2 取得的原名）。若同名副本已存在，停止，不覆蓋或自動切換。再用 `status` 確認顯示的是指定目標，若使用者已切換就停止。
4. 將 repo 的 `mods/herdr-delve/` 整個目錄複製成 app home 的 `mods/herdr-delve/`，包含 `mod.json`、內容表、主題包、`art/` 美術素材及 `THEME-NOTICE`。不用複製 repo 根目錄的說明或預覽，不裝 layout、hook、快捷鍵或外部程序。`place` 保持 `none`。
5. 編輯前，把目標 layout 的 JSON 備份到 `$app_home/backups/`（若不存在先建立），檔名用 `<目標 layout 名稱>-before-delve-<時間戳記>.json`；若剛才建立了副本，備份的是副本。**不要把備份放進 `layouts/`**，否則會多出一份可選的 layout。依下列分支局部修改；`content.mod` 才是 mod 名，不靠節點 `id` 猜用途。狀態列的 `content` 一律是 `{"mod":"herdr-delve","props":{"part":"status"}}`；無此 prop 的遊戲 tab 則顯示完整遊戲。確認可見位置若已有狀態列，就沿用，不重複加。
   - **有 tab 列 block（`content.mod` 是 `sheet-tabs`，或較舊版本的 `tabs`）：**在原位置包成 row，左子節點是原 tabs block（保留原 id、props 與外觀），右子節點是狀態列 block（`size: {"px":440}`）。把 tabs 原先從父節點取得的尺寸留在新 row 上，左側改 `size: {"weight":1}`。新增的 id 不可和現有 id 衝突；維持原本的可見性與 stack 選取關係。多條 tab 列只選目前顯示的一條；無法判斷哪條時先問，不全加。結構見 [可載入的最小範例](mods/herdr-delve/recipes/statusbar-example.json)（範例的最小 layout 兩側都可當起點），**不要把範例整份覆蓋原 layout**。
   - **沒有上述 tab 列 block，但畫面上方有別的 mod 在當 tab 列：**例如頂端一條細的 block，內容是名稱不同的自訂或衍生 tab 列 mod。浮動狀態列會蓋住它右端的按鈕，所以**不要直接走下一個分支，也不要靠名稱自行猜**；先問使用者：「這個 layout 的 tab 列是 `<mod 名>`，浮動狀態列會蓋住它右邊的按鈕。要把它包成 `[tab 列 | 狀態列 440px]` 的 row（建議），還是改用浮動 block？」同意包 row 就照上一個分支的做法處理（原 block 的 id、props、`window_drag` 等欄位都保留，尺寸留在新 row 上）；選浮動 block 就走下一個分支；沒有得到答覆就停止，不寫檔。無法判斷哪個 block 是 tab 列時也先問。
   - **沒有任何 tab 列：**在根節點的 `floating` 陣列追加下列一項；沒有陣列才建立，保留其餘浮動項目。id 若已被使用就換未使用的 id。這是隨內容決定寬度的浮動 block，不是 440 px 的 row，也不需 `peek`。

     ```json
     {"id":"delve-status","edge":"top","align":"end","content":{"mod":"herdr-delve","props":{"part":"status"}}}
     ```

## Watch out｜限制

指令要在已有 space 的 herdr 視窗中使用。`herdr-delve.openCampFromStatus` 是無參數的 mod 指令，需要畫面上有一份 mod 在接收；換到沒有狀態列的 layout 並重開 herdr，請先用「主角冒險：遊戲 tab」或 `tab.new` 開啟遊戲。主題包的名稱與文字權利見 [權利聲明](mods/herdr-delve/THEME-NOTICE)。公開發佈至 herdr.dev 使用 repo topic `herdr-mod`，安裝者不需設定 topic。

## Done when｜驗收

- 執行 `herdr-app check "$app_home/mods/herdr-delve"`（`app_home` 是步驟 2 的 app home）；`herdr-app status` 仍是目標 layout 且沒有新增錯誤。`check` 只驗 mod，不驗 layout。實際看畫面，確認原 tab 列可用且右邊只有一條狀態列；沒有 tab 列時，確認右上角顯示敘事，`status.floats` 回報 `edge: top`、`align: end`。
- 在已有 space 的視窗，用指令面板的「主角冒險：營地頁」從狀態列進入營地，應同時看見「下一局」與「倉庫」。切回工作 tab 後仍看得到狀態列。CLI 對應指令與更新、移除方式見 [README](README.md)。驗收不需出發或改動玩家進度。
