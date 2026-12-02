# herdr 的 layout、tab 與 mod 生命週期

研究票：[#70](https://github.com/kaihg/herdr-reclaim/issues/70)。只查事實，不做設計決定（決定在「遊戲 layout 的交付與共存」）。

## 版本與方法

- `herdr-app --version` → **0.1.18**；預設 session 的 `hc server status` → **herdr-core 0.1.22**。ADR 0002 記錄的是 0.1.16 的觀測；本文的實測在 0.1.18。
- 一手來源：`~/.config/herdr-app/AGENTS.md`（每次啟動重寫，行號指本文寫作時的版本）、`herdr.d.ts`、`herdr-app --skill`、`hc --skill`、內建 mod 原始碼 `mods/<name>/main.js`。
- 實測在拋棄式沙箱：`HOME=/tmp/hr-sandbox`、`HERDR_APP_HOME=/tmp/hr-sandbox/app`、`HERDR_TELEMETRY=0`，並有**私有 herdr-core**（`HOME=/tmp/hr-sandbox hc ls` 只看到沙箱自己的 `t1`，cwd 為 `/tmp/hr-sandbox`）。使用者的 `~/.config/herdr-app` 只讀取、未寫入；使用者的 herdr 未收到 `layout.switch`、`tab.new` 等指令。沙箱測完已刪除。
- 沙箱裡的探針 mod（`place`、`hidden`、pane、kept window）以 `cx.timer.every(1000, …)` 把 tick 寫進 `appHome()` 下的檔案，用行數判斷「這份 copy 是否在跑」。

## 結論（四問）

| 問題 | 結論 |
|---|---|
| 1. 不改 layout 檔就把 mod block 放進既有 layout（含內建 `main`） | **不可**（內建 `main`）。`layout.set` 對 shipped layout 只改 click／look；自動 docking 不作用於 shipped layout；直接改 `main.json` 會被移到 `main-edited.json` 並還原。**可以**（personal layout）：新 mod 資料夾首次被看到時，Herdr 會把一份 copy 插進「當時顯示中的 personal layout」**檔案**；或使用者自己編輯 `layouts/<name>.json`（通常先 `layout.clone`）。 |
| 2. 重開後 tab 是否恢復；非前景 tab 的 pane mod 是否啟動 | tab／splits **會恢復**（core 的文件＋`view.json` 的選取）。pane mod copy **不會**在非前景 tab 啟動；要等該 tab 這次 app run 第一次被顯示。之後切走仍活著。 |
| 3. app 啟動即執行、不必顯示的 mod 入口 | **沒有**。`place:"none"`、從未顯示的 hidden block、palette 指令、`link.js` 都不會在啟動時跑；kept window 只跟著它的 layout 回來，而且仍需先有一份 copy 開過它。唯一在啟動時跑的是「顯示中 layout 裡的 block」。 |
| 4. 遊戲 layout 當日常工作 layout 的最小內建 mod 集；引用或 clone；升版風險 | 終端不是 mod（`{"tab":"active"}`）。最小工作集＝`spaces`＋`agents`＋`tabs`＋`menu`＋`new-menu`＋`machine-add`（＋`toast`、`prompt`／`confirm`／`help`）。可直接引用內建 mod（不必 clone）；升版風險在「沒有介面版本承諾」（節點 id、props、外觀會跟著變），clone 則鎖死在 `cloned_from` 版本。 |

---

## 1. 把 mod block 放進既有 layout

### 1.1 內建 layout 是唯讀，注入不進去

- 「**Herdr's own layouts and mods are read-only.** They are replaced whole on every start.」（`AGENTS.md:198-199`）。要改結構就用 `layout.clone`（`AGENTS.md:203-208`）。
- `layout.set {layout}` 是「personal tree edits; on shipped layouts only click/look fields change」（`AGENTS.md:701-702`）；`layout.show`／`hide`／`resize`／`toggle` 只能操作已存在的節點 id（`AGENTS.md:700-704`）。
- **實測（shipped `main`）**：在沙箱 `mods/` 放一個新資料夾 `probe-dock2`（`{"place":"bottom","size":180}`），以 `main` 為顯示 layout 重新啟動。結果：
  - `layouts/main.json` 的 sha 前後都是 `c1895754f6fc49e9bf355550f0dce48a89a619af`（未變）。
  - 沒有產生 `layouts/.state/`，也沒有 `probe-dock2` 的日誌（copy 沒被放進 layout）。
- **實測（改 shipped 檔）**：手動把一個 `probe-dock3` block 加進 `layouts/main.json` 再重啟。結果：出現 `layouts/main-edited.json`（被移到旁邊的版本），`layouts/main.json` 還原成原 sha，新增的 block 沒有生效。對應 `AGENTS.md:219-223`。

### 1.2 personal layout 會被「自動 docking」改檔

- 文件：「The first time Herdr sees a folder, it docks one copy per `mod.json` into the shown layout (`"none"`: only where a layout or another mod puts it).」（`AGENTS.md:938-940`）
- 它寫入的是 **layout JSON 檔本身**，不是 `.state`。**實測**（顯示中 layout 為 personal 的 `probe-lifecycle.json`）：
  - `place:"right"` 的 `probe-dock` → 被追加成 root `row` 的第三個子節點（`{ "id": "b51d3298…", "type": "block", "content": {"mod":"probe-dock"}, "size": {"px":240} }`）。
  - `place:"bottom"` 的 `probe-dock2` → 把原本的 root 包進一個新的 `column`（合成 id `r40a6b4e…`），再追加在下面。
  - `place:"left"` 的 `probe-dock3`（在 app 啟動時第一次被看到）→ 同樣在啟動時插入該檔。
  - `place:"none"` 的 `probe-none` → 完全沒插入、也從未啟動。
- 插入只做一次（`installed.json` 是 hot-reload 的檔案雜湊簿記，但不含新 mod 的 docking 紀錄；實測重啟後不重插）。只有在「該 personal layout 正被顯示」時才會發生；顯示 shipped layout 時不會插進任何地方。

### 1.3 使用者自己加 block 的位置與升版覆蓋風險

- 位置：`~/.config/herdr-app/layouts/<name>.json`（一個檔就是整個視窗，`AGENTS.md:82`、`AGENTS.md:180-182`）。節點型別與 `content`：`block`（`{mod, props}`／`{terminal}`／`{tab:"active"}`／`{agent:"focused"}`）、`row`、`column`、`stack`（`AGENTS.md:232-243`）；浮動 block 用節點的 `floating`（`AGENTS.md:428-452`）。
- 要動內建 layout 的結構就先 clone：`layout.clone` 會**切換到 clone**、記 `cloned_from: {name, version}`、且「Clones are yours and never updated.」（`AGENTS.md:210-217`）。**實測**：`layout.clone {"name":"main","as":"probe-clone"}` → `layouts/probe-clone.json` 的 `cloned_from` 為 `{name:"main", version:"0.1.18"}`，`herdr-app status` 的 `layout` 立即變成 `probe-clone`。
- 升版覆蓋風險：
  - shipped layout／mod：每次啟動整份替換（`AGENTS.md:198-199`），所以改了一定被還原（1.1 實測）。
  - personal layout 與 clone：Herdr 不更新（`AGENTS.md:212`）；不會被升版覆蓋，但也不會拿到上游修正。
  - `keys.json`：未編輯過的檔案升版會換成新預設；只要編輯過（連空白也算），整份保留，新預設鍵要自己補（`AGENTS.md:535-537`）。
- 另一個自動加入 personal layout 的機制：`mod.json` 的 `link_handlers` 首次出現在 personal layout 時，Herdr 會把它加進該 layout（`AGENTS.md:985-986`）。**未實測**。

## 2. 重開後的 tab 與 pane mod

### 2.1 tab 會恢復

- 結構存在 core 的文件：spaces／tabs／splits 由 core 保存；terminal pane 由 core `keep: true` 保存，app 重開不會重跑原本的程式，遺失的終端在同一個資料夾給一個 shell、位址不變（`AGENTS.md:100-105`、`AGENTS.md:139-143`）。這台螢幕的選取（space／tab／pane、zoom）存在 `view.json`（`AGENTS.md:90`）。
- **實測**：沙箱開 `tab.new {mod:"probe-pane"}` 之後 `window.close`，再啟動。`herdr-app ls` 仍列出兩個 tab（`1` active、`probe` inactive，id 與關窗前相同）；`view.json` 的 active space／tab 回到關窗前選的那個。

### 2.2 非前景 tab 的 pane mod 不會啟動

- 文件語意：「A copy starts the first time it shows, then stays alive while its block is in the layout, shown or not (a hidden column, the other child of a stack, a pane in another tab or behind a zoom)… Another layout starts its mods fresh (pane mods belong to their tab and stay)」（`AGENTS.md:946-951`）。
- **實測**：關窗前 probe tab 的 timer 有 18 行；重開後 8 秒仍是 18 行（沒有啟動）；`herdr-app do tab.select {"id":"tbab55…"}` 之後 `init()` 第二次執行、timer 從 21 行繼續；再切回 tab 1，timer 仍持續（21→24）。→ 「first time it shows」是**這次 app run 內第一次顯示**；一旦顯示過，非前景 tab 不再停它。
- 隱藏欄位的實測（同一份 copy 的「顯示過」門檻）：`hidden: true` 的欄位裡的 `probe-hidden` 在啟動後 6 秒 0 行；`layout.show {id:"hidden-col"}` 後才 `init`、開始 tick；再 `layout.hide` 後 timer 照跑（3→6 行）。→ 重開後「藏在 layout 裡但從未顯示」的 block 不會跑。

## 3. app 啟動即執行的入口

- **沒有**背景／不必顯示的 mod 入口：
  - `place:"none"` 的 mod 在整個沙箱實驗中沒有產生任何日誌（只在被 layout／overlay 實際用到時才會有 copy）。
  - 從未顯示的 hidden block 不啟動（2.2 實測）。
  - `<mod>.<command>` 只送到已顯示的 copy（`AGENTS.md:951`）；`mod.json` 的 `palette` 條目也需要一份已顯示的 copy 在 `nextCommand()` 監聽（`AGENTS.md:929-936`）。
  - `link.js` 只在使用者 Ctrl／Cmd-click 終端連結時啟動，而且「starts without opening a view」（`AGENTS.md:999-1001`）——不是啟動時執行。
- kept window（`openOverlay({kind:"window", key, keep:true})`）：「With `key`: the window also reopens on the next start (and when its layout shows again), until it's closed. Only the window comes back」（`herdr.d.ts:433-435`；`AGENTS.md:1227-1233`）。**實測**：在顯示中的 personal layout 開一個 kept window，重啟後 window copy 回來並重啟 timer；先切到 `main` 再重啟，overlay 清單為空、window copy 也沒有啟動。→ 它跟著自己的 layout，而且最初仍要有一份 copy 呼叫 `openOverlay`。
- toast 是 app 在通知發生時打開的 `toast` mod（可由 layout 的 `toast` 欄位替換；`AGENTS.md:293-299`、`AGENTS.md:1225-1226`），不是常駐入口。
- 因此「app 開著就跑」等於「**顯示中的 layout 裡有一個 block**」。視窗最小化或被遮住時 copy 的 timer 照跑（`AGENTS.md:946-951`）；要不要暫停由 mod 依 `window().visible` 自己決定（`herdr.d.ts:298-309`、`herdr-app --skill`）。

## 4. 日常工作 layout 的最小內建 mod 集

### 4.1 終端不是 mod

- layout 的 block 內容可以是 `{ "tab": "active" }`（顯示中 tab 的終端與分割）、`{ "terminal": "t7" }`、`{ "agent": "focused" }`，由 app 直接畫（`AGENTS.md:234-239`）。不需要任何 mod 就能有終端。

### 4.2 內建 `main` 用了哪些 mod（`layouts/main.json` 實測節點樹）

`workspace-chrome`（品牌列／頁尾）、`spaces`、`agents`、`tabs`、`pane`（pane header）、`files`、`changes`、`workspace-status`。

內建 mod 之間的相依（原始碼掃描）：

- `tabs` → `new-menu`（+ 按鈕）、`menu`（tab 右鍵）；也會找 layout 裡的 `panel`／`panel-body` 節點，並用 `shared("workspace.panels")` 決定 Files／Changes 按鈕（`mods/tabs/main.js:62-75,131-152`；`AGENTS.md:186-190`）。
- `spaces` → `menu`（space 右鍵）、`machine-add`（加機器對話框）（`mods/spaces/main.js:303-305,395`）。
- `menu`／`new-menu` → `worktree`（New／Open／Remove worktree 對話框）（`mods/menu/main.js:67-68,116-117`、`mods/new-menu/main.js`）。

最小可工作集（有終端、space 列表、tab 列、agent 列表）：

| 必要 | 原因 |
|---|---|
| `spaces` | space 列表與切換 |
| `agents` | agent 列表、選取與跳轉 |
| `tabs` | tab 列、切換、關閉、+ 選單 |
| `menu` | 右鍵選單（tabs／spaces 都會開它） |
| `new-menu` | `tabs` 的 + 按鈕 |
| `machine-add` | `spaces` 的加機器 |

建議一起帶（否則功能半殘）：`toast`（Herdr 與遊戲的 `notify()`）、`prompt`／`confirm`／`help`（缺參數對話框、確認、說明；沒有就只能走「參數齊全」的指令與鍵）。

選配：`pane`（pane header）、`files`／`changes`＋`panel`／`panel-body`（`tabs` 的側欄按鈕；不想要就把 `shared("workspace.panels")` 設 `[]`，按鈕會消失）、`workspace-status`（狀態列）、`workspace-chrome`（`titlebar:"none"` 時的品牌列／頁尾／視窗按鈕與拖曳區）。

### 4.3 引用 vs clone

- layout 的 `content.mod` 直接寫 mod 資料夾名即可（`main.json`、`pokedex.json` 都這樣做）；shipped mod 每次啟動整份替換（`AGENTS.md:198-203`），所以**引用會自動跟上版本**。
- clone 只在要改 code 時用：clone 永不更新、記 `cloned_from: {name, version}`（`AGENTS.md:210-217`）。升版時要自己比對差異。競品報告的同一結論：traveler、middle-earth 的 clone 都鎖死在特定 herdr 版本，升版需重新比對（`docs/competitor-analysis.md` §3.1 第 4 點）。
- 引用 shipped mod 的升版風險（沒有版本化介面）：
  1. shipped mod 假設 layout 的節點 id／props（上表的 `panel`／`panel-body`、`workspace.panels`、`workspace-chrome` 的 `props.footer`、`menu` 期待的 `worktree`）——升版一改，自訂 layout 的按鈕可能失效或行為改變。
  2. 外觀與互動跟著版本變；想固定就只能 clone，代價是停止收到修正。
  3. `keys.json`：編輯過的檔案不會自動拿到新預設鍵（`AGENTS.md:535-537`），安裝腳本要負責合併。

### 4.4 參考：pokemon-herdr 的 pokedex

- `layouts/pokedex.json` 是**單一完整 layout**（不是插進 `main`）：sidebar 用自製 `pokedex-spaces`／`pokedex-agents`，tab 列 `pokedex-tabs`，pane header `pokedex-pane`，狀態列 `pokedex-console`，右側 `floating` 抽屜 `pokedex-alerts`；終端是 `{"tab":"active"}` 的 block；`files`／`changes` **直接引用內建 mod**。
- README 把 `files`、`changes`、`menu`、`new-menu`、`worktree`、`workspace-chrome` 列為「Herdr 供應的依賴」（`README.md` 「What's in the box」段），安裝是複製 `layouts/`、`mods/`、合併 `keys.json`，再 `layout.switch --name pokedex`。也就是「整個視窗接管」而非「共存」。

## 5. 對 #71 的事實限制（不是決定）

- 「重開 herdr 後主角會動」⇔「重開後**顯示中的 layout** 裡有遊戲 block」。shipped `main` 不可能被注入；所以只有兩條路：使用者把遊戲 layout 選成顯示中（`layout.switch` 後 `shared("layout")` 會記住，重開回來），或使用者在自己的 personal layout 裡有遊戲 block（自動 docking 或手動加）。
- 「狀態列放在遊戲 layout」（#65 的前提）在重開情境下成立，僅當遊戲 layout 就是重開後顯示的那一個；否則要等使用者切過去，主角才會開始行進。
- 自動 docking 會直接改使用者的 personal layout 檔（含把 root 包一層 column），且只在該 layout 顯示時發生；插入位置／尺寸沒有文件保證，不應依賴。
- 遊戲若要當日常工作 layout，等於接管整個視窗：終端用 tab block，space／tab／agent 列表引用內建 mod，pane／files／changes／status 可省。升版時要跟著 shipped mod 的節點 id 與 props 調整。

## 6. 後續問題（超出本票）

- 遊戲 block 若要出現在使用者的 `main`：上游沒有 hook；只能請使用者 clone／自建 layout。是否需要安裝腳本代為 clone 並加 block（會切換 layout、改使用者的檔），屬交付方式的決定。
- docking 的插入規則（right → row 追加、bottom → root 包 column）沒有文件保證，不能用來精準擺放狀態列。
- 浮動 block（`floating` 與 `peek` 抽屜）能否當「可見但不佔空間」的常駐狀態列（**未實測**）。
- `keys.json` 合併與升版策略（新預設鍵不會進到已編輯檔案）。

## 7. 未實測與驗證步驟

| 項目 | 驗證步驟 |
|---|---|
| `link_handlers` 自動加入 personal layout（`AGENTS.md:985-986`） | 沙箱放一個只有 `link.js` 的 mod 與 `link_handlers` 規則，切到 personal layout，觀察 layout 檔是否被加節點 |
| 視窗最小化／被遮住時的推進 | 沙箱顯示遊戲 layout 後最小化，觀察 timer；再以 `window().visible` 驗證暫停策略 |
| 浮動 block 當狀態列 | 在 personal layout 加 `floating` 的 probe block，重開後看是否啟動、`peek` 是否仍跑 |
| herdr-core 0.1.23 | 沙箱只看到「0.1.23 is ready」toast，未套用；套用後重跑本文 2、3 節 |
| 遠端 machine 的 layout 行為 | 以 `hc machine add` 加一台沙箱機器，重跑 2、3 節 |

## 8. 證據索引

- `~/.config/herdr-app/AGENTS.md`：82（layout 是整個視窗）、100-105（core 文件）、139-143（terminal pane keep）、180-243（layout 樹與四種節點）、198-223（唯讀／clone／改 shipped 檔的處理）、293-299（toast 選擇）、428-452（floating）、535-537（keys 升版）、700-704（layout 指令）、929-951（mod 生命週期、palette、`<mod>.<command>`）、985-986（link_handlers 自動加入）、999-1001（handleLink 無 view）、1225-1233（notify／kept window）。
- `~/.config/herdr-app/herdr.d.ts`：298-309（`window().visible` 平台差異）、411-437（`OverlaySpec`：window、key、keep、layout switch 關窗）、452-460（notify 由 toast 畫）。
- `herdr-app --skill`：mods 章節（personal layout 的 `link_handlers`、`focusable`、`window().visible` 暫停）。
- 內建 mod：`mods/tabs/main.js:62-75,131-152`、`mods/spaces/main.js:303-305,395`、`mods/menu/main.js:67-68,116-117`、`mods/new-menu/main.js`。
- 沙箱實測（2026-12-02，herdr-app 0.1.18、herdr-core 0.1.22）：
  - shipped `main` 不 dock：`main.json` sha `c1895754…` 前後一致，無 `.state`、無 probe 日誌。
  - 改 `main.json` → `main-edited.json` 出現、`main.json` 還原同 sha。
  - personal layout dock：`probe-lifecycle.json` 被追加 `probe-dock`（right）、`probe-dock2`（bottom，root 包 column）、`probe-dock3`（left，啟動時）。
  - pane mod：重開後 18 行不變 8 秒；`tab.select` 後 init 第二次、21 行；切走 21→24。
  - hidden block：啟動 6 秒 0 行；`layout.show` 後啟動；`layout.hide` 後 3→6。
  - kept window：同 layout 重開時回來；切到 `main` 重開則無 overlay、無 copy。
  - `layout.clone`：`cloned_from {name:"main", version:"0.1.18"}`，立即切換。
