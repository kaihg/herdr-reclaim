# 圖片來源紀錄

## 腳本產生

以下均由 [`tools/pixel-art/generate.js`](../../../tools/pixel-art/generate.js) 產生；從 repo 根目錄執行 `bun tools/pixel-art/generate.js`。

| 檔案（相對於 `assets/`） | 數量 |
|---|---:|
| `pixel/v1/{grass,scrub,rubble,water}-[0-2].png` | 12 |
| `pixel/v1/{cliff,fog,plaza}.png` | 3 |
| `pixel/v1/{road,bridge}-{0..15}.png` | 32 |

## AI 生成

每張圖片一列。AI 生成的圖沒有來源紀錄就不要放進 repo。

| 欄位 | 說明 |
|---|---|
| 檔案 | 相對於 `assets/` 的路徑 |
| 日期 | 生成日期（YYYY-MM-DD） |
| 工具／模型 | OpenAI 圖像模型（經 omp 的 `generate_image`）；填實際回傳的模型名稱 |
| 方案 | 當時的帳號方案（Free／Plus／Pro／Team…） |
| 條款版本 | 當時適用的 OpenAI Terms of Use 生效日 |
| prompt | `prompts/` 下的建物檔及共用 base 版本，或實際送出的完整原文 |
| 人工修改 | 預設「無」。作者不手動修改；調整是回頭下新 prompt，記在 prompt 檔裡 |
| 備註 | 例如參考了哪張既有素材、為何重生成 |

| 檔案 | 日期 | 工具／模型 | 方案 | 條款版本 | prompt | 人工修改 | 備註 |
|---|---|---|---|---|---|---|---|
| _（尚無圖片）_ | | | | | | | |

## 腳本後處理

每張正式建物一列。原圖先存入 repo 並在「AI 生成」登錄，再記成品如何由該原圖重建；不以成品覆寫原圖。若需轉 PNG，也記轉檔指令。腳本與色盤都在 [`tools/pixel-art/building.js`](../../../tools/pixel-art/building.js)。

| 輸出檔（相對 `assets/`） | 原圖（相對 `assets/`） | 腳本版本（commit） | 完整重建指令（含 `w h` 與翻轉選項） |
|---|---|---|---|
