# 圖片來源紀錄

## 腳本產生

以下均由 [`tools/pixel-art/generate.js`](../../../tools/pixel-art/generate.js) 產生；從 repo 根目錄執行 `bun tools/pixel-art/generate.js`。

| 檔案（相對於 `assets/`） | 數量 |
|---|---:|
| `pixel/v2/{grass,scrub,rubble,water}-[0-2].png` | 12 |
| `pixel/v2/{cliff,fog,plaza}.png` | 3 |
| `pixel/v2/{road,bridge}-{0..15}.png` | 32 |
| `pixel/v2/trees-[0-2].png` | 3 |

## AI 建物原圖與腳本後處理

路徑相對於 `assets/`。九張皆採用首輪原圖，未翻轉、未重生成。送出的原文為 `prompts/base.prompt.txt` 加上下列 `prompts/` 內建物檔的第二行起；兩檔版本皆為 `6bf2a971d3`。`build` 參數依序為檔名、占地寬、占地深。

| 原圖 | 正式素材 | 日期 | 工具／模型 | 方案 | 條款版本 | prompt | 人工修改 | 後處理 |
|---|---|---|---|---|---|---|---|---|
| `raw/v1/house.webp` | `pixel/v2/house.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `house.prompt.txt` | 無 | `build house 2 1` |
| `raw/v1/workshop.webp` | `pixel/v2/workshop.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `workshop.prompt.txt` | 無 | `build workshop 2 1` |
| `raw/v1/lumberyard.webp` | `pixel/v2/lumberyard.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `lumberyard.prompt.txt` | 無 | `build lumberyard 2 2` |
| `raw/v1/quarry.webp` | `pixel/v2/quarry.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `quarry.prompt.txt` | 無 | `build quarry 2 2` |
| `raw/v1/market.webp` | `pixel/v2/market.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `market.prompt.txt` | 無 | `build market 2 2` |
| `raw/v1/library.webp` | `pixel/v2/library.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `library.prompt.txt` | 無 | `build library 2 2` |
| `raw/v1/mansion.webp` | `pixel/v2/mansion.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `mansion.prompt.txt` | 無 | `build mansion 2 2` |
| `raw/v1/outpost.webp` | `pixel/v2/outpost.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `outpost.prompt.txt` | 無 | `build outpost 1 1` |
| `raw/v1/town-center.webp` | `pixel/v2/town-center.png` | 2026-11-27 | generate_image / gpt-image-2-codex | ChatGPT Business | OpenAI Services Agreement 2026-01-01 | `town-center.prompt.txt` | 無 | `build town-center 3 3` |

### 在 repo 根目錄重建

工具回傳帶透明度的 WebP。直接轉 RGBA PNG 會留下肉眼看不見的半透明背景像素，干擾牆腳定位。轉檔時先合成到 prompt 指定的純洋紅底，原圖不動。以下使用 Python 3、Pillow 11.3.0 與 [`building.js`](../../../tools/pixel-art/building.js) `6bf2a971d3`（含固定色盤）；定義後執行上表的 `build` 指令即可重建正式素材。

```sh
assets=mod/herdr-reclaim/assets
out=$(mktemp -d /tmp/herdr-buildings-XXXXXX)
mkdir -p "$assets/pixel/v2"
build() {
  python3 - "$assets/raw/v1/$1.webp" "$out/$1.input.png" <<'PY' || return 1
import sys
from PIL import Image
im = Image.open(sys.argv[1]).convert("RGBA")
Image.alpha_composite(Image.new("RGBA", im.size, "#ff00ff"), im).convert("RGB").save(sys.argv[2])
PY
  bun tools/pixel-art/building.js "$out/$1.input.png" "$assets/pixel/v2/$1.png" "$2" "$3"
}
```
