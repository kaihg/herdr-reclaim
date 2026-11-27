# assets/

herdr-reclaim 的圖片素材。**這個資料夾與 repo 其他部分授權不同。**

| 範圍 | 授權 |
|---|---|
| 程式碼（repo 其他部分） | [MIT](../../../LICENSE) |
| 本資料夾內的圖片與其來源紀錄 | [CC BY 4.0](LICENSE) |
| 本資料夾內的字型（若有） | 各自附 OFL 等授權檔，不適用上面兩者 |

使用圖片時請標示：`herdr-reclaim contributors, CC BY 4.0`，並附上 `https://github.com/kaihg/herdr-reclaim`。

## 這些圖怎麼來的

地形、迷霧、廣場、道路與橋由腳本產生。AI 圖片由圖像模型依文字 prompt 生成，作者不手動修圖。兩類來源都記在 [`SOURCES.md`](SOURCES.md)；AI 圖片的 prompt 保存在 [`prompts/`](prompts/)。

### 腳本產生：`pixel/v1/`

從 repo 根目錄執行 `bun tools/pixel-art/generate.js` 可重建下列 47 張透明底 PNG，不需安裝套件。

| 檔名 | 內容 |
|---|---|
| `{grass,scrub,rubble,water}-{0,1,2}.png` | 草地、疏林、碎石、深水；各三種變體 |
| `fog.png`、`plaza.png` | 迷霧、城鎮中心每格的廣場地面 |
| `cliff.png` | 64×48 的峭壁，高出地面 16 像素。底部 64×32 對齊地形格；圖片左上角比該格左上角高 16 像素，底部中點 `(32,48)` 對齊格子前端 |
| `road-{mask}.png`、`bridge-{mask}.png` | 土路、木橋；`mask` 是十進位 0–15，不補零。北（右上）＝1、東（右下）＝2、南（左下）＝4、西（左上）＝8 |

除峭壁外皆為 64×32。以像素中心決定菱形內部，輪廓再向上下左右複製一圈鄰色，裁在原圖尺寸內。道路、橋的中心與臂同寬（格寬的 3/8），疊在原地形上。改圖時換版本目錄，避免 `image()` 的路徑快取。

## 權利聲明

請先閱讀 [`NOTICE.md`](NOTICE.md)：AI 生成的圖片在許多法域可能不受著作權保護，授權只在「作者實際擁有權利的範圍內」成立，且不保證沒有第三方權利。

## 新增圖片時

1. 圖放在這個資料夾（可分子資料夾）。
2. 腳本產生：在 `SOURCES.md` 記檔名（可用 glob）、腳本路徑與重建指令。
3. AI 生成：在 `SOURCES.md` 記工具、模型、日期、prompt 檔、方案、人工修改與狀態；原文存成 `prompts/<圖片名稱>.prompt.txt`。prompt 規則見 `NOTICE.md`。
