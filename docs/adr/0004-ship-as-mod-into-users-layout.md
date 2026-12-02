# 以 mod 發佈，狀態列放進使用者自己顯示中的 layout

遊戲以 herdr.dev 的 mod 形式公開發佈（資料夾名暫定 `herdr-delve`），不發佈 layout。安裝由使用者自己的 agent 照 herdr `AGENTS.md` 的「add」流程與我們的 `RECIPE.md`／README 進行：複製 `mods/herdr-delve/`，再把狀態列 block 放進安裝當下顯示中的 layout；遊戲 tab 用 `tab.new` 開。理由：主角只有在「這次開啟 herdr 後遊戲出現過」才會行進（[ADR 0002](0002-progresser-lives-in-a-mod-copy.md)），而 herdr 唯一「app 啟動就跑」的入口是顯示中 layout 裡的 block；遊戲本身只需要一條狀態列待在 layout 裡，放進使用者每天用的那份 layout，「開 app 就跑」才在實務上成立（[#71](https://github.com/kaihg/herdr-reclaim/issues/71)，事實見 [#70](https://github.com/kaihg/herdr-reclaim/issues/70)）。

## Considered Options

- **發佈成 layout（遊戲附一份等同 `main` 加狀態列的完整日常 layout）**：gallery 上星數高的多是這種，但使用者得把它當日常 layout，切回自己的 layout 再重開 herdr 主角就不動；只為一條 440px 的狀態列換掉整個視窗，還要引用或 fork 內建 mod、自己追 herdr 升版時節點 id 與 props 的變動。
- **只做遊戲 tab**：重開 herdr 後 tab 會恢復，但不在前景的 tab 裡的 copy 不會啟動，等於每次開 herdr 都要記得點一次。
- **把狀態列注入內建 `main`**：`main` 唯讀，每次啟動整份替換，手改會被移到 `main-edited` 並還原。
- **依 `mod.json` 的 `place` 讓 herdr 自動 dock**：只作用在個人 layout，插入位置沒有文件保證，`right`／`bottom` 都放不到 tab 列右邊；因此 `place` 設 `"none"`，位置由安裝規則決定。
- **layout 與 mod 兩種都發**：兩份產物、兩倍維護。

## Consequences

- 放置規則寫死在 recipe，不讓安裝的 agent 自由發揮：layout 裡有放 `tabs` mod 的節點時，把它包成 `[tab 列 | 狀態列 440px]` 的 row（#65 原型在 herdr-app 0.1.18 驗證過）；沒有 tab 列才退到 root 上的浮動 block（`edge:"top"`、`align:"end"`），這條備援要先在沙箱實測才寫進 recipe。
- 只放進安裝當下顯示中的那一份 layout。切到沒有狀態列的 layout 後重開 herdr，主角要等這次開啟後打開遊戲 tab 才行進；要放進別份就請 agent 照同一規則再加。
- 顯示中的是內建 layout 時，先問過使用者再 `layout.clone` 成 `<原名>-delve`；clone 永不更新，herdr 之後改 `main` 它不會跟著改，`ctrl-shift-l` 可切回原本的。
- 不綁預設鍵、不碰 `keys.json`；入口是狀態列、指令面板（`palette` 走 `tab.new`／`mod.open`）與 `herdr-app do`。
- 升版不走「add」（名稱相撞會被改名成另一份）：README 的 Update 一節是直接覆蓋 `mods/herdr-delve/`，layout 與 `data/` 不動；存檔帶版本號，格式升級由 mod 讀檔時處理。
- 移除：從 layout 刪掉指向 `herdr-delve` 的 block、關掉遊戲 tab、刪 `mods/herdr-delve/`；`data/herdr-delve/` 預設保留，重裝即接回進度，要清除就手動刪。安裝時 clone 出的 layout 已屬於使用者，不跟著刪。
- 安裝會改使用者的 layout 檔，這是換取「留在自己的 layout」的代價；README 依 herdr 的 add 流程第 1 步，事先說明 mod 會讀什麼、跑什麼。
