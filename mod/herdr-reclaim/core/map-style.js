// 共用城市地圖每一格的樣式（#25–#27）：純資料，不碰 gpui，也不改任何數值。
//
// 地面、道路與橋由點陣圖呈現。工地等覆蓋色與框線各依樣式合併成路徑；
// 預覽逐格畫，建物、樹木與峭壁則依占地前緣排序。
//
// 顏色只給 token（主題色名），由畫面換成實際顏色；所以這一支可以在 bun 下直接測。
import { groundAt, TERRAIN } from "./city-map.js";
import { keyOf } from "./grid.js";

/** 形狀樣式：`solid` 是實心填色、`slash` 是斜線（工地）。 */
const solid = (token, opacity) => ({ kind: "solid", token, opacity });
const slash = (token, width, gap) => ({ kind: "slash", token, width, gap });

/** 等角地圖的繪製順序：深度相同時，較右的格子在前。 */
const compareDepth = (a, b) => (a.x + a.y) - (b.x + b.y) || a.x - b.x;
export const frontCell = (cells) => cells.reduce((a, b) => compareDepth(a, b) < 0 ? b : a);

export function sceneryInOrder(terrainObjects, center, buildings) {
  return terrainObjects.concat(center, buildings).sort((a, b) => compareDepth(a.front, b.front));
}

/**
 * 回傳 `{ open, fills, outlines, marks, preview }`：
 *   open     已揭開的格子（畫面用來建立點擊區）
 *   fills    同一種填色的格子（`cells` 是格座標）
 *   outlines 同一種框線的格子（`token`、`dash`，虛線用 `[on, off]`）
 *            fills 與 outlines 的 `layer` 決定畫在立體物之前（ground）或之後（overlay）
 *   marks    已揭開格上的預覽（含阻擋與橋的標示）
 *   preview  整片預覽（畫面用來把伸進迷霧的那一角畫成阻擋色）
 */
export function mapCells({ revealed, queue = [], buildings = [], terrainVersion, terrainSeed, roadArmLength, roads, legal = [], preview = null, selected = null, radius }) {
  const city = { queue, buildings, terrainVersion, terrainSeed, roadArmLength, roads };
  const planCells = new Set((queue ?? []).flatMap((item) => (item.cells ?? []).map((cell) => keyOf(cell))));
  const previewCells = new Map((preview?.cells ?? []).map((cell) => [keyOf(cell), cell]));
  const legalAnchors = new Set(legal.map((site) => keyOf(site)));
  const fills = new Map();
  const outlines = new Map();
  const open = [];
  const marks = [];
  const fillOf = (layer, key, style, spot) => {
    if (!fills.has(key)) fills.set(key, { layer, ...style, cells: [] });
    fills.get(key).cells.push(spot);
  };
  const outlineOf = (layer, key, token, dash, spot) => {
    if (!outlines.has(key)) outlines.set(key, { layer, token, dash, cells: [] });
    outlines.get(key).cells.push(spot);
  };
  for (let x = -radius; x <= radius; x++) {
    for (let y = -radius; y <= radius; y++) {
      const spot = { x, y };
      const key = keyOf(spot);
      if (!revealed.has(key)) continue;
      open.push(spot);
      const marked = previewCells.get(key);
      if (marked) {
        // 預覽最多一整棟（≤ 4 格），照舊一格一條，才能逐格顯示「為什麼不能放」。
        marks.push({ spot, blocked: Boolean(marked.problem), bridge: marked.terrain === "water" && !marked.problem });
        continue;
      }
      const ground = groundAt(city, spot);
      if (ground === "building") {
        fillOf("ground", "done", solid("done", 0.3), spot);
        outlineOf("ground", "done", "done", null, spot);
        continue;
      }
      if (ground === "site") {
        fillOf("overlay", "site", slash("working", 1, 5), spot);
        outlineOf("overlay", "site", "working", null, spot);
        continue;
      }
      if (planCells.has(key)) {
        fillOf("overlay", "plan", solid("accent", 0.22), spot);
        outlineOf("overlay", "plan", "accent", [4, 3], spot);
        continue;
      }
      const terrain = TERRAIN[ground];
      if (selected && selected.x === x && selected.y === y) outlineOf("overlay", "selected", "accent", null, spot);
      else if (legalAnchors.has(key)) outlineOf("overlay", "legal", "accent", [2, 4], spot);
      else outlineOf("ground", `border:${terrain?.token ?? "border"}`, terrain?.buildable === false ? terrain.token : "border", null, spot);
    }
  }
  return {
    open,
    fills: [...fills.values()],
    outlines: [...outlines.values()],
    marks,
    preview: [...previewCells.values()],
  };
}
