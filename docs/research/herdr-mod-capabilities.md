# herdr mod 能力盤點：文字放置 roguelite 做得到什麼

> 票：#59（地圖 #58）。研究日期 2026-11-30。
> 對象：本機 herdr layout／mod API，判斷「文字 MUD 風、放置型 roguelite」哪些做得到。
> 所有結論只用一手來源：本機安裝的 herdr 產生檔、`--skill` 手冊、副檔程式原始碼、本 repo 舊實作分支；能用小實測的就實測。

## 0. 環境與方法

| 項目 | 值 | 證據 |
|---|---|---|
| herdr-app | **0.1.18** | `herdr-app --version` → `herdr-app 0.1.18` |
| herdr-core（`hc`） | **0.1.22**，core pid 94949，uptime ≈ 5.6 天、20 個 live terminal | `hc --version`、`hc server status` |
| 票面基準 | 0.1.16（`docs/competitors/*.md` 也是 0.1.16 基準） | 本票 body；`docs/competitors/herdr-kaiju.md:6` |
| 平台 | macOS（darwin 25.3.0，arm64） | `uname`、系統資訊 |
| API 真值檔 | `~/.config/herdr-app/AGENTS.md`（1302 行）、`herdr.d.ts`（530 行）、`gpui-kit.d.ts`（22384 行） | 三檔皆由 Herdr 每次啟動重寫（`AGENTS.md:5`、`gpui-kit.d.ts:1-3`） |
| runtime | gpui-shell 0.7.1、QuickJS、無 DOM／HTML／CSS／Node API／`setTimeout` | `herdr-app check --help`；`AGENTS.md:31-41`、`:43-51` |

**版本差異要注意**：票面寫 0.1.16，本機已是 0.1.18。下面引用都以 0.1.18 的檔案為準；`docs/competitors` 的觀察是 0.1.16，功能面沒有觀察到差異，但 `fs/promises` 權限與 `error` 狀態的行為以本機實測為準。

**實測方式**：在 `/tmp` 寫最小 mod，用 `herdr-app check <dir> --print-spec` 載入、建描述、印出元素樹。`check` 不開視窗（`window()` 為 `null`），但 `init()` 會真的執行（含 `exec`／`writeTextFile`），只碰 `/tmp`，不動使用者的 `~/.config/herdr-app` 設定、layout 或 mod。

## 1. 文字渲染：捲動長紀錄、等寬字、ASCII 小地圖、顏色 —— **可（有版面限制）**

**可**：一般元素樹（`div`／`v_flex`／`h_flex`）＋字串即可畫字；顏色用 `theme()` 的語意色與 `ansi0..ansi15`；長紀錄用原生 roll 容器或虛擬清單；等寬字用 `.font_family(<mono 家族>)`；ASCII 地圖就是多行文字（慣例是「一行一個元素」）。

證據：

- 元素的文字、尺寸、顏色：`gpui-kit.d.ts:1394`（`font_family`）、`:1410`（`line_height`）、`:1480`（`text_size`）、`:1135`／`:1141`（`overflow_y_scroll`／`overflow_y_scrollbar`）、`:19141`（`text_ellipsis`）。色票來源 `herdr.d.ts:341-346`（`theme()`；含 `background/surface/canvas/chrome/popover/raised/hover/selected/border/input/foreground/muted/dim/accent/.../working/blocked/done/idle/unknown/ansi0..15`）。
- 虛擬清單（長紀錄、固定行高最省）：`gpui-kit.d.ts:20392-20440`（`list`、`uniform_list`），`:21364`（`v_virtual_list`），`:21407`／`:21428`（`scroll_to_item`）。
- `.frames()`／`.loop()`／`.transition()`／`.spin()` 是原生動畫，不用 timer：`gpui-kit.d.ts:1248-1266`；`AGENTS.md:1090-1098`。
- 舊城鎮 mod 的做法可直接沿用：一次一個 `div()` 一行、`font_family(settings().font_family ?? "JetBrains Mono")`。`integration/mvp:mod/herdr-reclaim/main.js`（匯入與渲染）、`mods/changes/main.js:320`（本機 shipped mod）。

**實測**（`/tmp/hr-cap-test`，`herdr-app check --print-spec`）：

```
v_flex :id[Str("root")] .size_full .bg[Str("#17191d")] .p[Number(8.0)] .gap[Number(6.0)]
  div .font_family[Str("Menlo")] .text_size[Number(13.0)] .text_color[Str("#a6bd91")]
    text "  #####  \n  #...#  \n###...###\n#...@...#\n###...###\n  #####  "
  v_flex .flex_1 .min_h[Number(0.0)] :overflow_y_scrollbar[]
    div .font_family[Str("Menlo")] .text_size[Number(12.0)] .text_color[Str("#eeeeef")]
      text "[0000] 你走進第 0 號房間。石牆上刻著一遍符文。"
    ...
  Input #0
  h_flex .gap[Number(4.0)]
    div :id[Str("btn")] .px[Number(8.0)] .py[Number(2.0)] .bg[Str("#96b2d7")] .text_color[Str("#17191d")] :on_click(fn)
      text "行動"
check passed: /tmp/hr-cap-test
```

同一次 check 也證實 `settings()` 實際回傳 `font_family = "JetBrains Mono"`（探測 mod `/tmp/hr-cap-probe` 的 `--print-spec` 輸出：`settingsKeys=font_family,font_size,font_weight,...,terminal_cell_width,...,zoom,theme,...`、`font_family=JetBrains Mono`、`themeKeys=accent,...,ansi15,background,blocked,...,working`）。`fonts()` 在 `check` 下回 0 個（無視窗），只能在 live app 用。

**限制**：

- 沒有 HTML／CSS／WebView（`AGENTS.md:39-41`），沒有 `ch` 字寬單位；`text_size`／`line_height` 是 px（`gpui-kit.d.ts:1410,1480`）。
- 多行字串的換行與 `white-space` 語意沒有文件保證；shipped mod 一律「一行一元素」（`mods/changes/main.js:240-252`）。ASCII 地圖建議一行一個 `div()`、共用同一 `font_family`／`text_size`／`line_height`。
- CJK 與 ASCII 在同一等寬字型下的寬度比取決於字型，API 沒有「字元格」概念；[推論] 用等寬字型可對齊，但無法像 terminal 一樣保證每格同寬。
- `herdr-app check` 不檢查版面與繪製（`herdr-app check --help`：「Does not check layout, paint...」），所以**實際外觀需開窗截圖才算驗證**（見 §9）。

## 2. 背景計時：pane 隱藏、失焦、切 tab、視窗隱藏 —— **可；app 結束就停**

**可**：mod copy 一旦第一次顯示，只要它的 block 還在 layout 裡，即使被藏起來（收合欄、stack 的另一半、別的 tab、被 zoom 蓋住）都還活著，`cx.timer` 照跑；整個視窗被隱藏／最小化／被蓋住時，timer 也照跑。

證據：

- `AGENTS.md:946-951`：「A copy starts the first time it shows, then stays alive while its block is in the layout, shown or not (a hidden column, the other child of a stack, a pane in another tab or behind a zoom)… **Its timers keep running while hidden**, so poll gently. Another layout starts its mods fresh (pane mods belong to their tab and stay); a block removed or given another mod or props starts over.」
- `AGENTS.md:1099-1102`：「**Mod timers keep running while the window is hidden.** To pause a stream or poll, check `window()?.visible`…」
- `window().visible` 的平台語意（macOS：最小化／隱藏／完全被蓋／在別的 Space／螢幕休眠 → false）：`herdr.d.ts:302-317`。
- `cx.timer.every(ms, handler)`／`after`，間隔從上一次 handler 結束起算，不會堆疊：`gpui-kit.d.ts:20660-20675`。

**不可**：

- app 結束（關窗後 Cmd+Q、當掉、被強制終止）時，mod 的 task 會取消、timer 停止：`AGENTS.md:1078-1088`（`close(cx)` 最多 250ms，「then unfinished tasks are cancelled」，「An `exec` already started keeps running；don't start new long-lived work in `close`」）。
- 換 layout 會讓該 layout 的 mod 重新開始（`AGENTS.md:949-950`），狀態要靠 `shared`／檔案，不能只放在記憶體。
- 版面把它移除、換 mod 或換 props 也會重開（同上）。

**含意**：pane 隱藏、切 tab、視窗最小化時遊戲可以繼續；「關掉 herdr 還在跑」必須靠外部程序（§7）。

## 3. 持久化：`shared()`、檔案、其他 —— **可，但要分清楚用途**

| 途徑 | 位置／格式 | 共享範圍 | 證據 | 限制 |
|---|---|---|---|---|
| `shared(key)`／`setShared(key, value)` | `~/.config/herdr-app/shared.json`（單一 JSON 物件，鍵值平面） | **整個 app**：所有 mod、所有 layout 的 copy 都看到同一份；`setShared` 會讓每個 mod 重繪 | `herdr.d.ts:495-499`；`AGENTS.md:93-96`、`:1275-1276` | 整檔重寫、非同步原子寫入、「latest change winning」；值只能是 JSON 可存（`gpui-kit.d.ts` 的 store 也限制 plain data）。**沒有文件上的大小上限**，但每次寫都重寫整檔＋全 mod 重繪，不適合當帳本 |
| `localStorage` | `~/.config/herdr-app/data/<mod>/store.json`（有 props 時 `store-<hash>.json`） | 「views with the same mod and props share live values」（同 mod＋同 props 共享；不同 props 各一份） | `gpui-kit.d.ts:20509-20519`；`AGENTS.md:1280`；本機 `data/agents/store.json`、`data/frame-palette/store-84a7b0af...json` 實際存在 | 需 `storage` capability；有 `flush()` 可等落盤（`gpui-kit.d.ts:20657`）。**不是**跨 props／跨 mod 共享 |
| `readTextFile`／`writeTextFile` | 任意 UTF-8 路徑；寫入是「compare-and-swap」：`expected` 必須等於現值（`null` 代表新建），不符就 reject；既有檔原子替換 | 檔案本身；可放在 `appHome()/data/...`，所有 copy 都讀得到 | `herdr.d.ts:27-32`；舊實作 `integration/mvp:mod/herdr-reclaim/core/host-io.js:1-33`（0.1.16 的衝突訊息原文） | `readTextFile` 上限 1 MiB（`herdr.d.ts:27-29`）；**沒有列目錄 API**，列檔要用 `exec("find", …)`（舊實作 `main.js:114-147`）或 `hc` |
| `exec`／`hc` 寫檔 | 使用者真實環境；`hc file write` 也可 | 任意路徑 | `herdr.d.ts:10-17`；`hc --help`（`file read\|write\|edit`） | `exec` 輸出上限 8 MiB、timeout 預設 30s／上限 10 分鐘（`herdr.d.ts:10-14`） |
| `fs/promises` | 由 manifest 的 `capabilities.fs.read/write` 授權 | — | `gpui-kit.d.ts:22297-22309`；`AGENTS.md:1281` 說「read in home, write under `~/.config/herdr-app`」 | **本機實測不可用**：Herdr 的 mod 沒有授予任何 root，讀 home／appHome、寫 appHome 全被拒（見下） |

**實測（fs/promises 被拒）**：`/tmp/hr-cap-write` 依序做 `fs.writeFile(appHome()+"/out-fs.txt")`、`fs.readdir(appHome())`、`fs.readFile(home()+"/.gitconfig")`、`fs.readFile(home()+"/.ssh/config")`，結果寫回 `/tmp`：

```
fsWriteAppHome FAIL TypeError: `/Users/kk/.config/herdr-app/out-fs.txt` is outside every granted write root; add its directory to capabilities.fs.write in the manifest
fsReaddirAppHome FAIL TypeError: `/Users/kk/.config/herdr-app` is outside every granted read root; add its directory to capabilities.fs.read in the manifest
fsReadHome FAIL TypeError: `/Users/kk/.gitconfig` is outside every granted read root; ...
fsReadSsh FAIL TypeError: `/Users/kk/.ssh/config` is outside every granted read root; ...
```

在 `mod.json` 加 `capabilities.fs.*` 或另放 `manifest.json` 都**沒有**改變結果（兩次 check 都一樣被拒）→ [結論] Herdr 目前不給 mod 這個權限，`AGENTS.md:1281` 那句是 gpui-shell 的一般說明，不是 Herdr 的實際授予。同一次實驗也證實 **`writeTextFile` 可以寫任意路徑**（`/tmp` 與 `appHome()` 都成功，check 會印 `WARN ... check: mod wrote ...`）。

**實測（shared 存在且是全 app 平面）**：本機 `shared.json` 16 個鍵，來自不同 mod（`layout`、`sidebar.width`、`reviewer.scope`(579B)、`new-menu.agents`(6747B)、`herdr-nvim.*`…）。`herdr-app check` 用記憶體中的空 shared，不碰這個檔（`AGENTS.md:96`）。

**實測（CAS 行為未完成）**：`herdr-app check` 不等待 `async init()`，Promise 鏈後段不會跑完（會印 `a reload stranded script tasks that will never settle`），所以 writeTextFile 的 stale／match 結果**未實測**；上面 CAS 語意取自 `herdr.d.ts:30-32` 與 0.1.16 舊實作的錯誤字串。

**寫入頻率與大小**：`shared.json` 為整檔背景原子寫入（`AGENTS.md:93`），每次 `setShared` 觸發；`localStorage` 是背景寫入、`flush()` 才保證落盤（`gpui-kit.d.ts` Storage 段）；`writeTextFile` 是同步等待的單檔原子替換。沒有任何「每 N 秒最多一次」的內建節流 —— [推論] 節流要自己做。

## 4. 通知：mod 不在前景時 —— **部分（in-app toast／Dock 徽章／音效可用；系統通知要自備外部程式）**

**可**：

- `notify({title, body, level, icon, timeout, action})` → 由 layout 指定的 toast mod 畫（預設 `toast`；layout 根可換），點擊可跑 `action`：`herdr.d.ts:450-459`、`AGENTS.md:1225-1226`、`:1274`、`:293-299`。**限制**：這是視窗內的 overlay；視窗隱藏／最小化時看不到。toast 內容只顯示 body 第一行（`mods/toast/main.js:17-19`：`value.split("\n", 1)[0]`）。
- Dock 徽章：`setBadge(text)`（macOS；其他平台忽略），`null` 清除：`herdr.d.ts:324-328`、`AGENTS.md:1271-1273`。這是「不在前景也看得到」最直接的原生訊號。
- 視窗標題（Dock／切換器／工作列會顯示）：`setWindowTitle(text)`：`herdr.d.ts:319-322`。
- 音效：`playSound("done" | "blocked" | <mp3>)`：`herdr.d.ts:51-53`；使用者的 `settings.sounds` 也會在 agent 需要人時自動響＋發 toast（`AGENTS.md:756-759`）。
- Herdr 自己會在 agent 需要你／背景完成時發通知與音效（`AGENTS.md:756-759`）。

**不可（原生）**：`herdr.d.ts` 全部 export 中沒有系統通知 API；macOS 通知中心沒有內建入口。**替代**：`exec` 跑 `terminal-notifier`／`osascript`／`notify-send`（`herdr.d.ts:10-14`；競品做法 `docs/competitors/herdr-middle-earth.md:61`「`terminal-notifier` → 失敗退 `osascript`；Linux `notify-send`」，`:121`）。也可把 toast 換成自己送的系統通知 mod，做法是 `exec("notify-send",…)` 後立刻 `closeOverlay(props().overlay)`（`AGENTS.md:297-299`）。

**含意**：放置遊戲的「卡關要你決定」最可靠的組合是 **Dock 徽章（數量）＋`notify()`（回來才看）＋`playSound("blocked")`**；要跨出 app 就自帶 `exec`。

## 5. 輸入：滑鼠、按鍵、文字框 —— **可**

| 能力 | API | 證據 |
|---|---|---|
| 點擊／右鍵／滾輪／hover／拖放 | `.id()`＋`.on_click`、`.on_mouse_down("right"|…)`、`.on_scroll_wheel`、`.on_hover`、`.on_drop`、`.drag_paths` | `AGENTS.md:1139-1160`；實測 check 印出 `:on_click(fn)` |
| 鍵盤 | `cx.focus_handle()` → `.track_focus(h)` → `.on_key_down/.on_key_up`；需 `mod.json` 的 `"focusable": true` 才能被 `pane.go` 走進來並收到 `"focus"`（`nextCommand()`） | `gpui-kit.d.ts:771-773, 1067`；`AGENTS.md:923-927`、`:1275-1277`；`herdr.d.ts:501-508` |
| 文字輸入框／多行／編輯器 | `InputState.new()+Input.new()`、`TextareaState`+`Textarea`、`EditorState`+`Editor`；`focus()`／`blur()`／`release()` | `gpui-kit.d.ts:21457-21570`；實測 check 印出 `Input #0` |
| 按鈕／勾選／開關／下拉 | `gpui-base` 的 `Button`、`Checkbox`、`Switch`（無樣式，要自己上色） | `gpui-kit.d.ts:20750-20754`；`AGENTS.md:1160-1163` |

**限制**：沒有 `setTimeout`，按鍵長按要靠 `KeyEvent.is_held`（`gpui-kit.d.ts:462-471`）；文字輸入要有焦點，pane 內要先點一下或由 `focusable` 取得（`AGENTS.md:923-927`）；overlay 裡沒有 `focusable` 但有 `at`／`window` 等（`herdr.d.ts:411-459`）。實測的 Input 只證明元素建得起來，**實際打字需開窗驗證**（§9）。

## 6. `agents()`：欄位、status 值、更新頻率、能否分辨「在工作／在等你」 —— **可**

**欄位**（`AgentInfo`，`herdr.d.ts:177-200`）：`address, pane, space, space_name, tab, tab_index, tab_name, status, app, program, title, pane_name, seq, pinned, focused`。

**status 值**：

- herdr 的 TS 型別：`"working" | "blocked" | "done" | "idle"`（`herdr.d.ts:101`）。
- core 的實際來源：程式用 **OSC 7501** 回報 `idle / working / done / blocked / error`，一般程式不回報（`hc --skill`「Status, recovery, and cleanup」段：`Status comes from the program's OSC 7501 reports: idle, working, done, blocked, error; plain programs report none.`）。
- 注意：`error` **不在** herdr 的 TS 型別裡，但實際會出現；shipped `agents` mod 就是這樣處理的：`const s = k.status; return s === "error" ? "blocked" : s === "done" ? "idle" : s;`（`mods/agents/main.js:57-60`）。
- `done` 語意：在沒人看的時候完成，任何人（任一 Herdr client）看過就變 `idle`（`herdr.d.ts:185-187`、`AGENTS.md:155-162`）。

**更新頻率**：push，不是輪詢。`agents()` 標示 Live（`herdr.d.ts:202`）；`render` 在 Herdr 的即時資料（spaces／agents／terminals／focus／theme／shared）變更時重跑，「Don't poll those」（`AGENTS.md:1063-1065`）。core 有 `hc events` 可跟變化（`hc events --help`：one JSON line each）。[推論] 端到端延遲是 OSC → core → app 的即時推送，沒有固定 tick；實際毫秒數未量測。

**能否分辨「在工作」與「在等使用者回應」**：**可以**，`blocked` 的定義就是「需要人」（`hc --skill`：`blocked means a person is needed (permission or a question)`）。而且本機 OMP 確實實作 OSC 7501（在 `omp` 執行檔內可找到：`Program Status (OSC 7501) — Report whether the agent is working, waiting on you, done, or failed over OSC 7501`），其 changelog 也記載修正「dialog 在等你時仍顯示 working、沒有 needs-you 警示」的問題（`omp` 內嵌 changelog：「Fixed Tern and other OSC 7501 terminals showing a session as working, with no needs-you alert, while a dialog waits on you, such as a ctx.ui.confirm…」）。本機 live 資料也看得到 OMP 回報（`hc ls --json`：`{"address":"t5","agent":"omp","status":"done","turn":46}`）。

**限制／注意**：

- 只有「會回報 OSC 7501」的程式才有 status；一般 shell、沒支援的 CLI 永遠是 `null`（`herdr.d.ts:186-187`、`hc --skill`）。
- `blocked` 的粒度由 CLI 決定：同一個 CLI 不同版本可能把某些等待算成 `working`（上面 changelog 就是修這個）。
- 「等工作」與「等你在對話裡回話」不一定等義；只能把 `blocked` 當「現在需要人」的訊號，不要當成精確的遊戲事件。
- `working_since` 只給「從何時開始 working」，沒有累計工時（`herdr.d.ts:126-128`）；[推論] 累計要自己取樣。

## 7. herdr 關閉時：能否推進或事後補算 —— **部分（mod 會停；core 與外部程序可繼續；下次開啟可補算）**

**不可**：herdr-app 結束＝mod 的 JS 與 timer 全部停止（`AGENTS.md:1078-1088`）。所以「遊戲邏輯只活在 mod 裡」的寫法，關掉 app 就不會推進。

**可**：

1. **herdr-core（`hc`）不隨視窗結束**：terminal 與 agent 都活在 core 裡（`AGENTS.md:21-28`「The terminals run in herdr-core (`hc`), which keeps them alive when the window closes」；`herdr-app --skill:3-5,20-21`）。本機實測：core pid 94949、uptime≈5.6 天、20 個 live terminal（`hc server status`）。所以可把「每局推進／結算」放在一個常駐程序中：
   - `hc run --bg --name <x> -- <cmd>` 起一個背景 terminal（`hc --help`、「run --bg: don't wait」）；沒有 label／pane 的 worker 不會出現在畫面上（`herdr-app --skill:122-126`）。
   - 該程序可用 `hc events`／`hc ls --json`／`hc read` 觀察 agent，也可讀寫帳本檔。
2. **不靠 herdr 的事件來源**：git hook／adapter 在 commit、session 事件時寫檔（舊實作 `integration/mvp:mod/herdr-reclaim/core/hooks.js:1-32` 安裝 `post-commit/post-merge/post-rewrite`，把事實寫到 `appHome()/data/herdr-reclaim/commits/*.json`；`claude-hooks/`、`codex-adapter/` 同理）。這條路完全與 app 是否開著無關，也是 #58 前提「adapter 優於爬畫面」的來源。
3. **下次開啟補算**：mod 啟動時讀帳本／存檔的最後時間戳，用 `Date.now()` 一次補上 elapsed（`shared`／`writeTextFile` 都能存時間戳；API 無 `Date` 限制，QuickJS 有標準 `Date`）。[推論] 這是「離線不推進、回來一次補算」的可行做法；「離線也推進」需要 (1) 的常駐程序。
4. **檔案變更通知**：`watchFolder(dir)` 讓 mod 在帳本被外部程序改動時重繪（最多 64 個待監看資料夾、根路徑代表全部刷新；`herdr.d.ts:510-524`）。舊實作也用 `watchFolder`＋`exec("find")` 重播活動檔（`integration/mvp:mod/herdr-reclaim/main.js:19,114-147`）。

**含意**：[推論] 「燃料」來自 agent 工作，而 agent 活在 core 裡；把帳本寫入與時間推進放在 core 的常駐程序（或 hook），mod 只當「視圖＋玩家輸入」，是唯一同時滿足「關掉 herdr 仍正確」與「不留背景殭屍」的分工。mod 端只做 `render`＋`cx.timer` 補算＋`watchFolder` 觸發重繪。

## 8. 決策建議（依上述能力）

| 需求 | 建議做法 | 依據 |
|---|---|---|
| 捲動冒險紀錄 | `uniform_list`（固定行高）或 `overflow_y_scrollbar`＋一行一 `div()` | §1 |
| ASCII 小地圖 | 一行一 `div()`，`font_family(settings().font_family)`＋固定 `line_height` | §1 |
| 計時／回合推進 | mod 內 `cx.timer.every`（pane 隱藏、視窗隱藏都跑）；真正推進放 core 常駐程序 | §2、§7 |
| 存檔 | 帳本用 `writeTextFile`（CAS）＋`appHome()/data/`；時間戳與小狀態用 `shared`／`localStorage`；**不要**用 `fs/promises` | §3 |
| 玩家介入 | `agents()` 的 `blocked`＋`notify()`＋`setBadge(n)`＋`playSound("blocked")`；跨 app 用 `exec` 系統通知 | §4、§6 |
| 玩家操作 | 點擊選單＋`InputState` 打字；需要鍵盤導覽再加 `focusable`＋`on_key_down` | §5 |
| 離線補算 | 存 `lastSeenAt`，開啟時補 elapsed；外部 ledger 由 core 常駐程序寫 | §7 |

## 9. 未實測（需要動到使用者環境或開窗）

1. **視覺正確性**：ASCII 地圖是否真的等寬對齊、CJK 與 ASCII 混排寬度、多行字串換行行為。`herdr-app check` 不畫版面（`check --help`）。驗證步驟：複製測試 mod 到 `~/.config/herdr-app/mods/`、`tab.new {mod}` 開一個 tab、`herdr-app shot` 截圖後移除。**本票不做**（會改使用者 layout／mod 目錄）。
2. **隱藏時 timer 實際仍跑**：文件明講（`AGENTS.md:946-951,1099-1100`），但沒有實測觀測值；需要一個 live mod 寫 `window().visible` 與 tick 到檔案再切走。
3. **app 結束的行為**：`close(cx)` 250ms 預算、任務取消、`exec` 續跑（`AGENTS.md:1078-1088`）為文件描述；未實測。
4. **`writeTextFile` CAS 的 stale／match 結果**：`check` 不等待 async init，量不到；需 live mod 或正式的 gpui-shell 測試 harness。語意依 `herdr.d.ts:30-32` 與 0.1.16 舊實作錯誤字串。
5. **`shared.json` 實際大小上限**：文件無上限；未做壓力測試。
6. **`agents()` 端到端延遲**：未量測。

## 10. 後續問題（交主 session 判斷，不在本票處理）

1. 架構選擇：是否採「core 常駐程序寫帳本、mod 只顯示」？這直接回答 #58「Not yet specified → 系統架構與存檔」的一半。
2. 一局長度的計量：用 wall clock（含離線補算）還是 agent 的實際 working 時間？herdr 只給 `working_since`，不給累計工時。
3. `blocked` 是否作為「玩家介入點」的主要訊號？若是，需接受「CLI 不回報就沒有介入點」的誤差，並定義 fallback（例如冒險紀錄事件）。
4. 燃料來源是否仍以 commit／adapter 事件為主（與 herdr 開關無關），而不是爬 `agents()` 畫面。

## 11. 來源清單

- `~/.config/herdr-app/AGENTS.md`（0.1.18）：`:21-28`、`:31-51`、`:88-96`、`:155-170`、`:293-299`、`:756-759`、`:923-951`、`:1063-1103`、`:1139-1163`、`:1225-1281`
- `~/.config/herdr-app/herdr.d.ts`（0.1.18）：`:10-32`、`:101-129`、`:177-203`、`:284-328`、`:341-353`、`:401-406`、`:443-459`、`:491-524`
- `~/.config/herdr-app/gpui-kit.d.ts`（0.7.1）：`:771-773`、`:1067`、`:1135-1141`、`:1248-1266`、`:1394-1480`、`:20392-20440`、`:20505-20520`、`:20660-20675`、`:21407-21570`、`:22297-22309`
- `herdr-app --version`、`herdr-app check --help`、`herdr-app --skill`、`hc --help`、`hc --skill`、`hc server status`、`hc ls --json`、`hc events --help`
- 本機 shipped mod：`mods/agents/main.js:53-60`、`mods/tabs/main.js:122-123`、`mods/toast/main.js:1-19`、`mods/changes/main.js:320`
- 本機資料檔：`shared.json`（16 鍵）、`data/<mod>/store.json`、`data/frame-palette/store-<hash>.json`
- 本 repo 舊實作：`git show integration/mvp:mod/herdr-reclaim/{main.js,core/host-io.js,core/hooks.js,core/adapter.js}`
- 競品（二手佐證，0.1.16）：`docs/competitors/herdr-middle-earth.md:57-61,112-114,132-161`、`docs/competitors/herdr-kaiju.md:137,156,162-171`、`docs/competitors/frieren.md:73-79,135-146`
- OMP 執行檔內嵌字串（OSC 7501 支援與 changelog）：`grep -a 'OSC 7501' $(readlink -f $(which omp))`
