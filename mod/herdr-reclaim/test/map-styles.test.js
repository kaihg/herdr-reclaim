// 地圖每一格的填色、框線與記號（#25–#27）：純資料，不碰 gpui。
// 地形由點陣圖呈現；此處檢查其上覆蓋的填色、框線與記號。
import { describe, expect, test } from "bun:test";

import { footprintCells, legalSites, revealedCells, siteCheck } from "../core/city-map.js";
import { mapCells } from "../core/map-style.js";

const RADIUS = 6;
const PLAN = {
  building: "outpost", label: "哨站", x: 4, y: 1,
  cells: [{ x: 4, y: 1 }], stage: "queued",
};
const MARKET = { building: "market", cells: footprintCells("market", { x: -3, y: 2 }) };
const CITY = { queue: [PLAN], buildings: [MARKET] };
const REVEALED = revealedCells(CITY);

const bucketOf = (layout, key, spotKey) => layout[key].find((bucket) => bucket.cells.some((cell) => `${cell.x},${cell.y}` === spotKey));

describe("地圖樣式（mapCells）", () => {
  test("所有已揭開格都有點擊區與框線，迷霧沒有覆蓋色", () => {
    const layout = mapCells({ ...CITY, revealed: REVEALED, radius: RADIUS });
    expect(new Set(layout.open.map(({ x, y }) => `${x},${y}`))).toEqual(REVEALED);
    const outlined = layout.outlines.flatMap((bucket) => bucket.cells.map((cell) => `${cell.x},${cell.y}`));
    expect(new Set(outlined)).toEqual(new Set([...REVEALED]));
    // 迷霧裡沒有填色。
    const fog = [...layout.fills.flatMap((bucket) => bucket.cells)].filter((cell) => !REVEALED.has(`${cell.x},${cell.y}`));
    expect(fog).toEqual([]);
  });

  test("地形不疊純色，深水保留深水色框線", () => {
    const layout = mapCells({ ...CITY, revealed: REVEALED, radius: RADIUS });
    expect(bucketOf(layout, "fills", "-2,-3")).toBeUndefined();
    expect(bucketOf(layout, "fills", "1,3")).toBeUndefined();
    expect(bucketOf(layout, "outlines", "-2,-3").token).toBe("ansi4");
    expect(bucketOf(layout, "outlines", "0,0").token).toBe("border");
  });

  test("通車不填色，待建與施工道路保留標示", () => {
    const queue = [
      { building: "road", startedUnit: 1, cells: [{ x: 3, y: 1 }] },
      { building: "road", cells: [{ x: 3, y: 0 }] },
    ];
    const layout = mapCells({ queue, roads: { "-2,-3": "bridge" }, revealed: REVEALED, radius: RADIUS });
    for (const key of ["2,0", "-2,-3"]) expect(bucketOf(layout, "fills", key)).toBeUndefined();
    expect(bucketOf(layout, "outlines", "3,0")).toMatchObject({ token: "accent", dash: [4, 3] });
    expect(bucketOf(layout, "fills", "3,1")).toMatchObject({ kind: "slash", token: "working" });
  });

  test("預定地是強調色虛線、不在地形桶；完成建築是完成色並各自帶一個記號", () => {
    const layout = mapCells({ ...CITY, revealed: REVEALED, radius: RADIUS });
    const planFill = bucketOf(layout, "fills", "4,1");
    expect(planFill).toMatchObject({ kind: "solid", token: "accent", opacity: 0.22 });
    expect(bucketOf(layout, "outlines", "4,1")).toMatchObject({ token: "accent", dash: [4, 3] });
    expect(layout.marks.filter((mark) => mark.kind === "building").map((mark) => mark.recipe)).toEqual(["market", "market", "market", "market"]);
  });

  test("施工中（已開工）的預定地畫成工地斜線，不是預定地虛線", () => {
    const building = { ...PLAN, stage: "building", startedUnit: 1 };
    const layout = mapCells({ queue: [building], buildings: [], revealed: revealedCells({ queue: [building], buildings: [] }), radius: RADIUS });
    expect(bucketOf(layout, "fills", "4,1")).toMatchObject({ kind: "slash", token: "working" });
    expect(bucketOf(layout, "outlines", "4,1")).toMatchObject({ token: "working", dash: null });
  });

  test("合法錨點與選取用強調色；預覽格只出一個記號，不重複算成地形", () => {
    const preview = siteCheck(CITY, "market", { x: 2, y: 2 });
    const [anchor] = legalSites(CITY, "market");
    expect(anchor).toBeDefined();
    const layout = mapCells({
      ...CITY,
      revealed: REVEALED,
      legal: [anchor],
      preview,
      selected: { x: 0, y: 2 },
      radius: RADIUS,
    });
    expect(bucketOf(layout, "outlines", `${anchor.x},${anchor.y}`)).toMatchObject({ token: "accent", dash: [2, 4] });
    expect(bucketOf(layout, "outlines", "0,2")).toMatchObject({ token: "accent", dash: null });
    const previewCells = layout.marks.filter((mark) => mark.kind === "preview");
    expect(previewCells.map((mark) => `${mark.spot.x},${mark.spot.y}`).sort()).toEqual(["2,2", "2,3", "3,2", "3,3"]);
    for (const mark of previewCells) {
      expect(bucketOf(layout, "fills", `${mark.spot.x},${mark.spot.y}`)).toBeUndefined();
    }
  });
});
