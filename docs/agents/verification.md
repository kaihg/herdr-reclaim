# 驗證階梯

| 層級 | 指令 | 驗什麼 |
| --- | --- | --- |
| 接縫 A：規則 | `bun test test/rules.test.js` | 固定種子與內容表，直接餵 `advance(state, input)`；斷言狀態、動作與步末收穫。 |
| 接縫 B：宿主 | `bun test test/host.test.js` | 假 herdr 的終端、機器、時鐘、計時器與檔案；驗證行進、歇息、錯誤、寫入邊界與重開。 |
| 原生載入與首次 render | `herdr-app check mods/herdr-delve` | 模組、manifest 與初次 render 能載入，不替代非同步初始化或畫面驗收。 |
| 實機 QA | `herdr-app --version`、`herdr-app status`、`herdr-app shot <檔名>.png` | 由沒有參與實作的 context 在隔離視窗操作，檢視實際截圖。 |

提交前執行 `bun test`。遊戲 tab 的文字、版面與原生點擊走實機 QA，不另造 render tree 測試接縫。

## 實機情境

使用獨立的 `HERDR_APP_HOME` 與 core，不改日常 layout、spaces 或玩家存檔。將 `mods/herdr-delve/` 複製到測試 home 的 `mods/`，在該視窗的 space 執行：

```sh
herdr-app do tab.new --name 主角冒險 --mod herdr-delve
herdr-app status
herdr-app shot /tmp/delve-camp.png
```

1. 從空白存檔開啟，看見「在營地，等你出發」，按「出發」。
2. 讓測試 agent 回報 `working`，檢查場景動作、步末貨幣及最近四行紀錄；停止工作後確認中途凍結，稍後才顯示「歇息」。
3. 關閉並重開同一個測試 home，確認從原位置接續。再於沙箱修改隨附內容表，檢查錯誤只有一行且不繼續推進。
4. 在寬版與窄版（560px 以下、380px、280px）檢查文字可讀性、按鈕與捲動；只驗收本票已實作的狀態。

票上記錄實際指令、`herdr-app --version`、結果與截圖位置；沒有看到的畫面標未驗，不能拿 `check` 代替。不得把測試中的存檔或改壞的內容表同步回使用者環境。
