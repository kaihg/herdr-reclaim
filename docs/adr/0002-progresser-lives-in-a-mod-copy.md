# 推進器住在任一份 mod copy 上，單一 runtime 內用 `globalThis` 選主

遊戲的模擬、計時與存檔都在 herdr app 內的一份 mod copy 裡，不跑 `hc` 常駐程序、也不裝外部 hook。同一台機器上一個 app home 只服務一個視窗、只有一個 JS runtime，所以選主只在這個 runtime 內進行：各份 copy（完整的遊戲 tab、layout 裡的狀態列）每拍檢查一次 `globalThis` 上的註冊表，帶心跳的一位是推進器；它停超過幾拍、或在 `close()` 時主動讓出，下一份活著的 copy 接手。只有推進器寫存檔，其他 copy 的介入一律排隊交給它；`writeTextFile` 的 CAS 失敗時推進器不重試，直接退位重讀成 follower（[#66](https://github.com/kaihg/herdr-reclaim/issues/66)）。

## Considered Options

- **`hc` core 的常駐程序，或外部 hook，讓 herdr 關閉時照樣推進**：要另外管理一支程序的生命週期，而且 [#64](https://github.com/kaihg/herdr-reclaim/issues/64) 已定不補算關閉期間的活動，常駐失去唯一的價值。
- **把推進器的實例狀態放在 module scope**：module code 每個 source version 重跑一次、所有 copy 共用同一份，但官方要求把實例狀態與 host 呼叫放在 constructor／`init`；原始碼一存檔就 reload，實例不保留。
- **每份 copy 各自寫存檔、CAS 衝突就重試**：兩份推進器依序提交各自的節拍，速度會加倍；正確性不能靠存檔層的 CAS 換來。
- **用檔案 lease 跨程序選主**：同一個 app home 只允許一個視窗服務（`another Herdr is serving <home>`），跨程序的情況不存在，lease 只增加失敗模式。

## Consequences

- 推進器不是常駐的：herdr 這次啟動後，遊戲必須被顯示過一次才有 copy 在跑；因此「行進」的條件包含「這次開啟 herdr 後遊戲出現過」，而不是只有「app 開著」。狀態列放在使用者自己顯示中的 layout 裡，可以讓這件事在實務上等於「開 app 就跑」；內建 `main` 唯讀、無法放入（見 [ADR 0004](0004-ship-as-mod-into-users-layout.md)）。
- 推進器交接、原始碼 reload、`close()` 都只重設計時基準，不追趕；這與 [#64](https://github.com/kaihg/herdr-reclaim/issues/64) 的「中斷不追趕」同一個規則，所以交接不影響正確性，只影響流暢度。
- 依賴的 herdr 生命週期事實（版本 0.1.16）：隱藏的 copy 與非當前 tab 的 timer 照跑；`close(cx)` 在 pane／tab／layout slot 消失與 app quit 時各給一次，清理最多 250 ms；存檔寫入是內容 CAS，過期寫入以原生 `Error` 拒絕。
