// View 層：真的跑 `main.js` 的 `Town`，只用資料看畫面與互動。
//
// 這裡釘住的事：`herdr-app check` 只看得到 render 不炸，看不到「畫面上是哪些字、按下某個
// 東西之後狀態怎麼變、pane 變窄時欄寬怎麼算」。這三件都在這個檔案裡，不需要視窗、螢幕或
// 指標事件。
import { describe, expect, spyOn, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";

import { footprintCells, revealedCells, terrainAt } from "../core/city-map.js";
import { applyConstruction } from "../core/construction.js";
import { grossYield, productionBonus } from "../core/economy.js";
import { selectionOf } from "../core/selection.js";
import { SHARED_CITY_ID, readSharedCity } from "../core/shared-city.js";
import { CITY_BUILDINGS, RULES_VERSION } from "../core/rules.js";
import { createFileIo } from "./fs-io.js";
import {
  findByText, findById, installHost, makeCx, mapTiles, resize, text, texts, waitFor,
} from "./view-harness.js";

installHost({ checking: true });
const { default: Town } = await import("../main.js");
const { sharedMapView } = await import("../ui/map.js");

/** 每個測試都自己開一個實例：兩個實例共用同一份模組狀態（地圖的靜態路徑快取），但狀態互不影響。 */
function open() {
  const cx = makeCx();
  const town = new Town();
  town.init({}, cx);
  return { cx, town, tree: () => town.render(cx) };
}

// 列舉整棵 render 樹，而非只檢查預期藏起來的欄位；也抓沒有「座標」字樣的數字對。
function playerScreen(root) {
  const lines = texts(root);
  expect(lines.filter((line) =>
    /provider|session|agent|token|CLI|exit|omp usage|--json|openai-codex|shared-v2|帳本|座標|journal|序號|行會人力|額度|規則 v|量測|[（(]\s*-?\d+\s*[,，]\s*-?\d+\s*[)）]/i.test(line)
  )).toEqual([]);
  return lines.join("|");
}

test("回訪逐棟、玩家用語與雙窗界線", () => {
  const a = open(), b = open();
  const outpost = { building: "outpost", label: "哨站", x: 4, y: 1, w: 1, h: 1, reveal: 5, cells: [{ x: 4, y: 1 }] };
  const house = { building: "house", label: "民居", auto: true, x: 3, y: -2, w: 2, h: 1, reveal: 2,
    cells: [{ x: 3, y: -2 }, { x: 4, y: -2 }] };
  const model = (lastSeq, units, buildings) => readSharedCity({ lastSeq, work: { units }, buildings });
  const screen = (view, shared) => {
    if (shared) view.town.town.shared = shared;
    const root = view.tree();
    playerScreen(root);
    const sprites = findById(root, "map-view").kids.flatMap(node => {
      if (node.tag !== "image") return [];
      const match = node.src.match(/\/(outpost|house)\.png$/);
      return match ? [match[1]] : [];
    });
    return [text(findById(root, "visit-summary")), sprites.sort()];
  };
  expect(screen(a, model(0, 0, []))).toEqual(["", []]);
  expect(screen(b, model(5, 4, [outpost]))).toEqual(["", ["outpost"]]);
  const current = model(9, 19, [outpost, house]);
  const all = "上次查看後：進帳 19 份、完工 2 棟、揭開 67 格";
  const last = "上次查看後：進帳 15 份、完工 1 棟、揭開 0 格";
  expect(screen(a, current)).toEqual([all, []]);
  expect(screen(b, current)).toEqual([last, ["outpost"]]);
  a.cx.nextTimer();
  expect(screen(a)).toEqual([all, ["outpost"]]);
  expect(screen(b)).toEqual([last, ["outpost"]]);
  a.cx.nextTimer();
  expect(screen(a)).toEqual([all, ["house", "outpost"]]);
  b.cx.nextTimer();
  expect(screen(b)).toEqual([last, ["house", "outpost"]]);
});

test("無變化不顯示摘要", () => {
  const { town, tree, cx } = open();
  const show = (lastSeq, units) => {
    town.town.shared = readSharedCity({ lastSeq, work: { units } });
    return findById(tree(), "visit-summary");
  };
  expect(show(5, 3)).toBeNull(); // 第一次查看不播放以前的收入。
  expect(show(6, 3)).toBeNull(); // 位置前進，但沒有新份數、建築或土地。
  expect(text(show(7, 4))).toBe("上次查看後：進帳 1 份、完工 0 棟、揭開 0 格");
  cx.nextTimer();
  expect(findById(tree(), "visit-summary")).toBeNull();
  expect(show(7, 4)).toBeNull();
});

test("頂欄最缺與停工用語", () => {
  const { town, tree } = open();
  const house = { building: "house", label: "民居", x: 3, y: 1, w: 2, h: 1, cells: [{ x: 3, y: 1 }, { x: 4, y: 1 }] };
  for (const [buildings, amounts, hint, full] of [
    [[], [70, 35, 6], "缺人", false],
    [[house], [2598, 2599, 1299], "缺木", false], // 三材同分
    [[house], [2700, 2601, 1390], "缺石", true], // 皆有餘裕，石的緩衝最小
    [[house], [2600, 2600, 0], "缺鐵", false],
  ]) {
    const [wood, stone, iron] = amounts;
    town.town.shared = readSharedCity({ buildings, resources: { wood, stone, iron }, work: { roadsideFull: full } });
    const screen = tree();
    playerScreen(screen);
    const lines = texts(findById(screen, "top"));
    expect(lines.filter(s => /缺[人木石鐵]/.test(s))).toEqual([hint]);
    expect(lines.includes("路旁沒有可蓋的地")).toBe(full);
  }
});

test("最缺目標：村落、市鎮與手動隊首", () => {
  const { town, tree } = open();
  const house = { building: "house", label: "民居", x: 3, y: 1, w: 2, h: 1, cells: [{ x: 3, y: 1 }, { x: 4, y: 1 }] };
  const library = { building: "library", label: "書庫", x: 2, y: 2, w: 2, h: 2,
    cells: [{ x: 2, y: 2 }, { x: 3, y: 2 }, { x: 2, y: 3 }, { x: 3, y: 3 }], costs: { wood: 20, stone: 20, iron: 5 } };
  for (const [era, queue, expected] of [
    ["village", [], "缺石"], // 升市鎮：木、石、鐵需 40000/31、80320/31、41600/31 份。
    ["town", [], "缺鐵"],    // 第二棟民居：23 木、12 石、7 鐵。
    ["village", [library], "缺鐵"], // 隊首書庫只缺 5 鐵。
  ]) {
    town.town.shared = readSharedCity({ era, buildings: [house], queue, resources: { wood: 100, stone: 90, iron: 0 } });
    expect(texts(findById(tree(), "top")).filter(s => /^缺[人木石鐵]$/.test(s))).toEqual([expected]);
  }
});

test("新城外框與道路", () => {
  const { town, cx, tree } = open();
  town.town.shared = readSharedCity({ terrainVersion: 1 });
  const screen = tree();
  const tiles = mapTiles(screen);
  expect(tiles).toHaveLength(81);
  const map = findById(screen, "map-view");
  const roads = map.kids.filter((node) => node.tag === "image" && node.src.includes("/road-"));
  const roadCenters = roads.map(({ props }) => [props.left + props.w / 2, props.top]);
  const expectedRoads = [];
  const rim = map.kids.find(node => node.tag === "path" && node.color === "accent");
  const edges = [];
  for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) {
    const tile = findById(map, `map-${x}-${y}`);
    expect(tile).not.toBeNull();
    if (Math.abs(x) <= 1 && Math.abs(y) <= 1) {
      const { left, top, w, h } = tile.props;
      const dx = left - rim.props.left, dy = top - rim.props.top;
      const p = [[dx + w / 2, dy], [dx + w, dy + h / 2], [dx + w / 2, dy + h], [dx, dy + h / 2]];
      const exposed = [y === -1, x === 1, y === 1, x === -1];
      edges.push(...p.flatMap((point, i) => exposed[i] ? [[point, p[(i + 1) % 4]]] : []));
      town.picking = "house";
      tile.handlers.mouseDown.left({ local_position: { x: w / 2, y: h / 2 }, bounds: { width: w } }, cx);
      expect(text(tree())).toContain("不能放");
      expect(findByText(tree(), "預定這裡")).toBeNull();
    } else if (Math.abs(x) + Math.abs(y) === 2 && (x === 0 || y === 0)) {
      expectedRoads.push([tile.props.left + tile.props.w / 2, tile.props.top]);
    }
  }
  expect(rim.path.slice().sort()).toEqual(edges.sort());
  expect(roadCenters.sort()).toEqual(expectedRoads.sort());
});

test("逐格地形、道路與橋的圖徑與重繪", () => {
  const { town, cx, tree } = open();
  town.town.shared = readSharedCity({ terrainVersion: 1, roads: { "1,-2": "road", "-2,-2": "road", "-2,-3": "bridge" } });
  resize(tree(), { width: 1600, height: 800 }, cx);
  const map = findById(tree(), "map-view");
  const images = map.kids.filter((el) => el.tag === "image");
  const root = "mods/herdr-reclaim/assets/pixel/v2/";
  for (const src of new Set(images.map(img => img.src))) {
    expect(src.startsWith(root)).toBe(true);
    expect(existsSync(new URL(`../${src.slice("mods/herdr-reclaim/".length)}`, import.meta.url))).toBe(true);
  }
  const { w, h, left, top } = findById(map, "map-0-0").props;
  const grass = new Set();
  const depths = [];
  const routes = {
    "0,-2": "road-6", "2,0": "road-8", "0,2": "road-1", "-2,0": "road-2",
    "1,-2": "road-12", "-2,-2": "road-1", "-2,-3": "bridge-4",
  };
  const firstRoute = images.findIndex((img) => /\/(?:road|bridge)-/.test(img.src));
  const afterRoutes = firstRoute + Object.keys(routes).length;
  expect(images.slice(firstRoute, afterRoutes).every(img => /\/(?:road|bridge)-/.test(img.src))).toBe(true);
  expect(images.slice(afterRoutes).every(img => /\/(?:cliff|trees-[0-2]|town-center)\.png$/.test(img.src))).toBe(true);
  for (let x = -5; x <= 5; x++) for (let y = -5; y <= 5; y++) {
    const r = Math.max(Math.abs(x), Math.abs(y));
    const route = routes[`${x},${y}`];
    const kind = r > 4 ? "fog" : r <= 1 ? "plaza" : terrainAt({ x, y }, 1);
    const matches = images.filter(({ props }) => props.w === w && props.left === left + (x - y) * w / 2
      && props.top + props.h === top + (x + y) * h / 2 + h);
    const overlay = route ? `${root}${route}.png` : kind === "scrub" ? matches[0].src.replace("/scrub-", "/trees-") : null;
    expect(matches.slice(1).map((img) => img.src)).toEqual(overlay ? [overlay] : []);
    if (!route && kind === "scrub") expect(matches[1].props.h).toBeCloseTo(h * 56 / 32);
    if (route) expect(matches[1].props).toMatchObject({ w, h, left: matches[0].props.left, top: matches[0].props.top });
    const [img] = matches;
    expect(img.props.w).toBe(w);
    expect(img.props.h).toBe(kind === "cliff" ? h * 1.5 : h);
    if (["cliff", "fog", "plaza"].includes(kind)) expect(img.src).toBe(`${root}${kind}.png`);
    else expect([0, 1, 2].map((i) => `${root}${kind}-${i}.png`)).toContain(img.src);
    if (kind === "grass") grass.add(img.src);
    if (kind === "cliff") expect(images.indexOf(img)).toBeGreaterThanOrEqual(afterRoutes);
    else depths[images.indexOf(img)] = x + y;
  }
  expect(grass.size).toBe(3);
  expect(depths).toEqual([...depths].sort((a, b) => a - b));
  expect(findById(tree(), "map-view").kids.filter((el) => el.tag === "image").map((el) => el.src))
    .toEqual(images.map((el) => el.src));
});

test("疏林清樹與前緣排序", () => {
  const grove = { x: 1, y: -3 };
  const lot = { building: "house", cells: [{ x: 0, y: -3 }, grove] };
  const scene = (changes = {}) => findById(sharedMapView({
    revealed: new Set(["1,-3", "4,-2", "0,-3", "-3,-3"]), radius: 4, terrainVersion: 1,
    buildings: [{ building: "outpost", cells: [{ x: -3, y: -3 }] }],
    tile: { w: 64, h: 32 }, camera: { x: 0, y: 0 }, theme: {}, ...changes,
  }), "map-view").kids.filter(el => el.tag === "image").map(el => el.src.split("/").pop());
  const names = scene();
  const soil = names.find(name => name.startsWith("scrub-"));
  const tree = soil.replace("scrub-", "trees-");
  expect(names.filter(n => [soil, "outpost.png", tree, "town-center.png", "cliff.png"].includes(n)))
    .toEqual([soil, "outpost.png", tree, "town-center.png", "cliff.png"]);
  for (const changes of [
    { roads: { "1,-3": "road" } }, { roads: { "1,-3": "bridge" } },
    { buildings: [lot] }, { queue: [{ ...lot, stage: "building", startedUnit: 0 }] },
  ]) {
    const occupied = scene(changes);
    expect(occupied).toContain(soil);
    expect(occupied).not.toContain(tree);
  }
  for (const building of ["house", "road"]) expect(scene({ queue: [{ ...lot, building, stage: "queued" }] })).toContain(tree);
});

test("地面、操作與點擊的遮擋順序", () => {
  const cell = { x: 3, y: 1 };
  const map = findById(sharedMapView({
    revealed: new Set(["0,0", "2,0", "3,1", "2,1", "3,0"]), radius: 4, terrainVersion: 1,
    devMode: true,
    buildings: [{ building: "outpost", label: "哨站", cells: [cell] }],
    selected: { x: 2, y: 1 }, preview: { cells: [{ x: 3, y: 0 }, { x: 4, y: 0 }] },
    tile: { w: 64, h: 32 }, camera: { x: 0, y: 0 }, roadPicking: true,
    theme: new Proxy({}, { get: (_, token) => token }),
  }), "map-view");
  // 讀取實際圖徑、筆色、文字與事件，不靠測試專用的圖層標籤。
  const order = map.kids.map(node => {
    if (node.tag === "image") {
      if (/\/road-/.test(node.src)) return "道路";
      return /\/(town-center|outpost)\.png$/.test(node.src) ? "立體物" : "地面";
    }
    if (node.handlers.mouseDown) return node.props.id ? "格子點擊" : "鋪路點擊";
    if (node.tag === "path") {
      // 中心外框用開放線段；選取用同色的封閉菱形。
      return node.color === "accent" && node.path[0].length === 4 ? "選取" : "地面標示";
    }
    if (node.kids.some(kid => typeof kid === "string")) return "標籤";
    return node.props.id === "preview-3-0" ? "預覽" : "迷霧預覽";
  });
  expect(order.filter((kind, i) => kind !== order[i - 1])).toEqual([
    "地面", "道路", "地面標示", "立體物", "選取", "預覽", "迷霧預覽", "標籤", "鋪路點擊", "格子點擊",
  ]);
});

test("伐木場點選與懸停預覽", () => {
  const site = { building: "lumberyard", x: 2, y: -3, w: 2, h: 2 };
  const ring = [];
  for (let x = 0; x <= 5; x++) for (let y = -5; y <= 0; y++) {
    if (!(x >= 2 && x <= 3 && y >= -3 && y <= -2)) ring.push({ x, y });
  }
  for (const auto of [false, true]) for (const devMode of [false, true]) {
    const { town, cx, tree } = open();
    const queue = auto ? [{ ...site, auto, at: 7, label: "伐木場", cells: footprintCells(site.building, site) }] : [];
    town.town.shared = readSharedCity({ terrainVersion: 1, queue });
    town.devMode = devMode;
    const assertAbsent = () => {
      const map = findById(tree(), "map-view");
      for (const id of ["preview-bonus", "preview-reveal", "preview-impact"]) expect(findById(map, id)).toBeNull();
    };
    assertAbsent();
    if (auto) findById(tree(), "auto-site-2--3").handlers.hover(true, cx);
    else {
      findById(tree(), "building-lumberyard").handlers.click({}, cx);
      const tile = findById(tree(), "map-2--3");
      tile.handlers.mouseDown.left({ local_position: { x: tile.props.w / 2, y: tile.props.h / 2 } }, cx);
    }
    const screen = tree(), map = findById(screen, "map-view");
    const center = findById(map, "map-0-0").props;
    // 從畫出的菱形頂點還原格座標（含 path 的相機偏移），不是讀預覽內部狀態。
    const drawn = id => {
      const node = findById(map, id);
      expect(map.kids.indexOf(node)).toBeGreaterThan(map.kids.findLastIndex(n => n.tag === "image"));
      expect(map.kids.indexOf(node)).toBeLessThan(map.kids.findIndex(n => n.handlers.mouseDown));
      return node.path.map(([[left, top]]) => {
        const u = (left + node.props.left - center.left - center.w / 2) / center.w;
        const v = (top + node.props.top - center.top) / center.h;
        return { x: u + v, y: v - u };
      });
    };
    const { matches, amount } = productionBonus(town.town.shared.city, site);
    expect(drawn("preview-bonus")).toEqual(matches.slice(0, amount));
    expect(drawn("preview-reveal")).toEqual(ring);
    expect(texts(findById(map, "preview-impact"))).toEqual(["相鄰疏林 4 格，上限 3（加成 +3）", "占地外 2 格，完工揭開 11 格"]);
    if (auto) {
      expect(findByText(screen, "預定這裡")).toBeNull();
      findById(screen, "auto-site-2--3").handlers.hover(false, cx);
    } else findByText(screen, "取消選址").handlers.click({}, cx);
    assertAbsent();
  }
});

test("霧邊伐木場預覽等於完工毛產增量", () => {
  const { town, tree, cx } = open();
  const state = { terrainVersion: 1, buildings: [], queue: [] };
  const site = { building: "lumberyard", x: 3, y: 2, ...CITY_BUILDINGS.lumberyard.footprint };
  town.town.shared = readSharedCity(state);
  findById(tree(), "building-lumberyard").handlers.click({}, cx);
  town.pickSite(site.x, site.y, cx);
  const screen = tree();
  expect(findByText(screen, "預定這裡")).not.toBeNull();
  const summary = text(findById(screen, "preview-impact"));
  const before = grossYield(state).wood, visible = revealedCells(state).size;
  expect(productionBonus(state, site).amount).toBe(0); // 自動選址仍只看目前已知的資源。
  state.queue.push({ ...site, cells: footprintCells(site.building, site) });
  applyConstruction(state, { kind: "manualComplete", reveal: CITY_BUILDINGS.lumberyard.reveal, unit: 9, rulesVersion: RULES_VERSION });
  const after = grossYield(state).wood;
  expect([before, after]).toEqual([2, 6]);
  expect(summary).toContain(`加成 +${after - before - 1}`); // 扣掉伐木場的基本木產。
  expect(summary).toContain(`完工揭開 ${revealedCells(state).size - visible} 格`);
});

test("全城建物圖徑與前角", async () => {
  const zoom = 1.2;
  const settings = spyOn(await import("herdr"), "settings").mockReturnValue({ zoom });
  try {
    const { town, cx, tree } = open();
    const sites = { house: [-4, 2], workshop: [2, -3], lumberyard: [-4, -4], quarry: [2, 2],
      market: [-2, -4], library: [0, 3], mansion: [-4, -1], outpost: [4, -1] };
    const buildings = Object.entries(sites).map(([building, [x, y]]) => {
      const { label, footprint } = CITY_BUILDINGS[building];
      return { building, label, x, y, ...footprint, cells: footprintCells(building, { x, y }) };
    });
    town.town.shared = readSharedCity({ terrainVersion: 1, buildings });
    town.devMode = true;
    const map = findById(tree(), "map-view");
    const center = { building: "town-center", x: -1, y: -1, w: 3, h: 3 };
    for (const { building, x, y, w, h } of [...buildings, center]) {
      const file = `assets/pixel/v2/${building}.png`;
      const sprites = map.kids.filter(node => node.src === `mods/herdr-reclaim/${file}`);
      expect(sprites).toHaveLength(1);
      const [img] = sprites;
      const png = readFileSync(new URL(`../${file}`, import.meta.url));
      expect(img.props.w).toBeCloseTo(png.readUInt32BE(16) / zoom);
      expect(img.props.h).toBeCloseTo(png.readUInt32BE(20) / zoom);
      const front = findById(map, `map-${x + w - 1}-${y + h - 1}`).props;
      expect(img.props.left + w * 32 / zoom).toBeCloseTo(front.left + front.w / 2);
      expect(img.props.top + img.props.h).toBeCloseTo(front.top + front.h);
      expect(img.handlers).toEqual({});
    }
    const hall = map.kids.find(node => node.src === "mods/herdr-reclaim/assets/pixel/v2/town-center.png");
    const label = map.kids.find(node => node.kids.includes("城鎮中心"));
    expect(label.props.top).toBeCloseTo(hall.props.top + hall.props.h);
    // 屋頂後方的 (-2,-2) 不在廣場內；同一個畫面位置仍選到它的地面菱形。
    const back = findById(map, "map--2--2");
    const { left, top, w, h } = back.props;
    expect(left + w / 2).toBeWithin(hall.props.left, hall.props.left + hall.props.w);
    expect(top + h / 2).toBeWithin(hall.props.top, hall.props.top + hall.props.h);
    expect(map.kids.indexOf(back)).toBeGreaterThan(map.kids.indexOf(hall));
    back.handlers.mouseDown.left({ local_position: { x: w / 2, y: h / 2 }, bounds: { width: w } }, cx);
    expect(town.selection).toMatchObject({ x: -2, y: -2 });
  } finally {
    settings.mockRestore();
  }
});

test("未知建築仍可看圖與點選", () => {
  const { town, cx, tree } = open();
  const cell = { x: 3, y: 1 };
  town.town.shared = readSharedCity({ buildings: [{ ...cell, building: "castle", label: "古堡", cells: [cell] }] });
  const map = findById(tree(), "map-view");
  expect(map.kids.filter(el => el.src === "mods/herdr-reclaim/assets/pixel/v2/house.png")).toHaveLength(1);
  town.pickSite(3, 1, cx);
  expect(text(findById(tree(), "detail"))).toContain("古堡|用途|用途不明");
});

test("縮放、字級與相機命中", async () => {
  const settings = spyOn(await import("herdr"), "settings");
  try {
    const { town, cx, tree } = open();
    town.devMode = true;
    for (const zoom of [1, 1.2]) {
      settings.mockReturnValue({ zoom });
      for (const width of [400, 480]) {
        resize(tree(), { width, height: 260 }, cx);
        const map = findById(tree(), "map");
        const center = findById(map, "map-0-0").props;
        expect(center.w).toBe(64 / zoom);
        expect(center.h).toBe(32 / zoom);
        expect(Math.abs(center.left + center.w / 2 - town.viewport.width / 2)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(center.top + center.h / 2 - town.viewport.height / 2)).toBeLessThanOrEqual(0.5);
        const layers = findById(map, "map-view").kids;
        expect(layers.find((el) => el.kids.includes("預定·民居")).props.text_size).toBeGreaterThanOrEqual(10);
        map.handlers.wheel({ delta: { x: -20, y: -10 } }, cx);
        const panned = tree();
        const moved = findById(panned, "map-0-0");
        expect(moved.props.left).toBeCloseTo(center.left - 20);
        expect(moved.props.top).toBeCloseTo(center.top - 10);
        findById(panned, "map-0-1").handlers.mouseDown.left({ bounds: { width: 64 }, local_position: { x: 63, y: 1 } }, cx);
        expect(town.selection).toMatchObject({ x: 0, y: 0 });
      }
    }
  } finally {
    settings.mockRestore();
  }
});

test("道路文字", () => {
  const { town, cx, tree } = open();
  town.town.shared = readSharedCity({ terrainVersion: 1 });
  const tile = findById(tree(), "map-0--2");
  tile.handlers.mouseDown.left({ local_position: { x: tile.props.w / 2, y: tile.props.h / 2 }, bounds: {} }, cx);
  expect(text(tree())).toContain("地面|道路");
  findById(tree(), "building-house").handlers.click({}, cx);
  town.pickSite(0, -2, cx);
  const screen = text(tree());
  expect(screen).toContain("道路");
  expect(screen).toContain("不能放");
  expect(screen).not.toMatch(/provider|session|token|shared-v2|帳本|座標|\(-?\d+, ?-?\d+\)/i);
});

test("產場清單與詳情只用玩家用語", () => {
  for (const [type, label, purpose] of [
    ["lumberyard", "伐木場", /木材.*疏林/], ["quarry", "採石場", /石材.*碎石/], ["workshop", "工坊", /鐵料.*碎石.*峭壁/],
  ]) {
    const { town, cx, tree } = open();
    town.town.shared = readSharedCity({ terrainVersion: 1, buildings: Array.from({ length: 5 }, (_, i) =>
      ({ building: "house", label: "民居", x: -4 + i, y: 4, cells: [{ x: -4 + i, y: 4 }] })) });
    const card = findById(tree(), `building-${type}`);
    expect(playerScreen(card)).toContain(label);
    expect(playerScreen(card)).toMatch(purpose);
    card.handlers.click({}, cx);
    town.pickSite(3, 1, cx);
    expect(playerScreen(findById(tree(), "detail"))).toMatch(purpose);
    expect(playerScreen(tree())).toContain("預定這裡");
    town.town.shared = readSharedCity({ buildings: [{ building: type, label, x: 3, y: 1, cells: [{ x: 3, y: 1 }] }] });
    town.picking = null;
    town.pickSite(3, 1, cx);
    expect(playerScreen(findById(tree(), "detail"))).toMatch(purpose);
  }
});

test("人口門檻與換料用語", () => {
  const { town, cx, tree } = open();
  for (const [type, houses, gap] of [["market", 2, 4], ["workshop", 4, 4], ["library", 9, 4]]) {
    for (const n of [houses, houses + 1]) {
      const buildings = Array.from({ length: n }, (_, x) => ({ building: "house", x, y: 4, cells: [{ x, y: 4 }] }));
      town.town.shared = readSharedCity({ buildings, work: { marketTrades: [{ from: "wood", spent: 8, to: "stone", received: 4 }] } });
      const screen = tree(), card = findById(screen, `building-${type}`);
      expect(playerScreen(screen)).toContain("市場換料：木材 8 換石材 4");
      expect(text(screen)).toContain("升市鎮：人口 86、書庫運作中");
      expect(text(screen)).toContain("大宅：升為市鎮後解鎖");
      expect(text(card).includes(`還差 ${gap} 人解鎖`)).toBe(n === houses);
      card.handlers.click?.({}, cx);
      expect(town.picking).toBe(n === houses ? null : type);
      town.picking = null;
    }
  }
});

test("地圖標籤切換與缺人復工", () => {
  const { town, tree, cx } = open();
  const building = (type, label, x, y) => ({ building: type, label, x, y, w: 2, h: 2, cells: [{ x, y }], reveal: 2 });
  const buildings = [building("market", "市場", 2, 1), building("library", "書庫", -3, 2)];
  const { queue, work } = town.town.shared.city;
  town.town.shared = readSharedCity({ buildings, queue, work });
  const map = () => findById(tree(), "map-view");
  const toggle = () => findByText(tree(), "開發模式").handlers.click({}, cx);
  expect(playerScreen(findById(tree(), "top"))).toContain("人口 2/2|維護 5.88%");
  const warningOnly = () => {
    const layer = map();
    expect(texts(layer)).toEqual(["缺人"]);
    expect(layer.kids.find(node => node.kids.includes("缺人")).props.text_color).toBe("blocked");
  };
  warningOnly();
  toggle();
  expect(texts(map()).sort()).toEqual(["城鎮中心", "市場", "書庫・缺人", "施工·哨站", "預定·民居"].sort());
  toggle();
  warningOnly();
  buildings.push(building("house", "民居", 2, 3));
  town.town.shared = readSharedCity({ buildings });
  expect(playerScreen(findById(tree(), "top"))).toContain("人口 5/6|維護 8.33%");
  expect(texts(map())).toEqual([]);
});

test("沿線預覽", () => {
  const { town, tree, cx } = open();
  town.town.shared = readSharedCity({ terrainVersion: 1 });
  findById(tree(), "building-house").handlers.click({}, cx);
  town.pickSite(3, 4, cx); // 一格離路三格，另一格四格。
  expect(playerScreen(findById(tree(), "detail"))).toContain("離通車的道路超過 3 格，請先鋪路");
  expect(findByText(tree(), "預定這裡")).toBeNull();
  findById(tree(), "building-outpost").handlers.click({}, cx);
  town.pickSite(4, 4, cx);
  expect(playerScreen(findById(tree(), "detail"))).toContain("預定這裡");
  expect(playerScreen(findById(tree(), "detail"))).toContain("預計 8 份");
});

test("時代與解鎖", () => {
  const { town, cx, tree } = open();
  const houses = Array.from({ length: 21 }, (_, x) => ({ building: "house", x, y: 4, cells: [{ x, y: 4 }] }));
  const library = { building: "library", x: -3, y: -3, cells: [{ x: -3, y: -3 }] };
  for (const [buildings, blocker] of [[houses, "需要一座有人力運作的書庫"], [[...houses.slice(1), library], "還差 4 人"]]) {
    town.town.shared = readSharedCity({ buildings });
    expect(playerScreen(tree())).toContain(blocker);
    expect(findByText(tree(), "預定升市鎮")).toBeNull();
    expect(findById(tree(), "building-mansion")).toBeNull();
  }
  town.town.shared = readSharedCity({ buildings: [...houses, library] });
  expect(playerScreen(findById(tree(), "top"))).toContain("時代：村落");
  expect(findByText(tree(), "預定升市鎮")).not.toBeNull();
  town.town.shared = readSharedCity({ buildings: [...houses, library], era: "town" });
  expect(playerScreen(findById(tree(), "top"))).toContain("時代：市鎮");
  findById(tree(), "building-mansion").handlers.click({}, cx);
  town.pickSite(2, 1, cx);
  expect(playerScreen(findById(tree(), "detail"))).toContain("可多住 10 人");
  expect(findByText(tree(), "預定這裡")).not.toBeNull();
});

describe("固定情境的分區與庫存", () => {
  test("三個區塊都在，庫存、佇列與施工中的那一項照模型顯示", () => {
    const { tree } = open();
    const screen = text(tree());
    expect(screen).toContain("共用倉庫|12|木材|8|石材|3|鐵料");
    expect(screen).toContain("建設佇列（2/3）");
    expect(screen).toContain("施工中：哨站");
    expect(screen).toContain("選址與建設");
    // 地圖真的有格子（菱形命中由 core/grid.js 的測試釘住，這裡只確認它們被接到畫面上）。
    expect(mapTiles(tree()).length).toBeGreaterThan(20);
  });

  test("工期用份，不顯示時刻或工程詞", () => {
    const { tree } = open();
    const screen = text(tree());
    expect(screen).toContain("#1 哨站");
    expect(screen).toContain("#2 民居");
    expect(screen).toContain("施工中：哨站・還要 3 份");
    expect(screen).toContain("工期|還要 3 份");
    expect(screen).not.toMatch(/預計開工|\d{1,2}:\d{2}|provider|session|token|shared-v2|帳本|座標|\(-?\d+, ?-?\d+\)/i);
    // 第一棟民居缺木 8、石 2、鐵 3。
    expect(screen).toContain("備料中");
    expect(screen).toContain("還缺|木材 8・石材 2");
    // 只有還沒開工的那一項有取消按鈕；按鈕文字就是「取消」（施工中的哨站沒有）。
    expect(text(findByText(tree(), "取消"))).toBe("取消");
  });

  test("空城指引", () => {
    const { town, cx, tree } = open();
    town.town = null;
    expect(playerScreen(tree())).toContain("開始工作，第一批建材就會進倉");
    findByText(tree(), "開發模式").handlers.click({}, cx);
    expect(text(tree())).toContain("互動的 agent session");
  });

  test("全畫面模式切換與缺料", () => {
    const { town, cx, tree } = open();
    town.town.quotas = { unknowns: [{ provider: "openai-codex", reason: "尚未回報" }] };
    const toggle = () => findByText(tree(), "開發模式").handlers.click({}, cx);
    const queued = playerScreen(tree());
    expect(queued).toContain("下一份進帳|40%");
    expect(queued).toContain("還缺|木材 8・石材 2・鐵料 3；繼續工作就會進帳");
    expect(text(findById(tree(), "building-house"))).toContain("還缺 木材 11・石材 4・鐵料 4；繼續工作就會進帳");
    toggle();
    const dev = text(tree());
    for (const detail of ["provider 回報", "openai-codex", "更新額度", `帳本 ${SHARED_CITY_ID}`, "(4, 1)", "4000/10000 token"]) {
      expect(dev).toContain(detail);
    }
    toggle();
    findById(tree(), "building-house").handlers.click({}, cx);
    town.pickSite(-2, -2, cx);
    expect(playerScreen(tree())).toMatch(/排在目前佇列之後還缺 [^|]+繼續工作就會進帳/);
    toggle();
    expect(text(findById(tree(), "detail"))).toContain("民居 (-2, -2)");
    toggle();
    town.town.shared = readSharedCity({ terrainVersion: 1, roadArmLength: 3 });
    town.picking = null;
    town.pickSite(-2, -2, cx);
    expect(playerScreen(tree())).toContain("選取的土地");
    toggle();
    expect(text(tree())).toContain("選取的土地 (-2, -2)");
  });

  test("更新途中切換模式", async () => {
    const { cx, town, tree } = open();
    town.io = createFileIo();
    const toggle = () => findByText(tree(), "開發模式").handlers.click({}, cx);
    const reply = Promise.withResolvers();
    const command = spyOn(await import("herdr"), "exec").mockImplementation(() => reply.promise);
    try {
      toggle();
      findByText(tree(), "更新額度").handlers.click({}, cx);
      await waitFor(() => command.mock.calls.length > 0);
      expect(text(tree())).toContain("omp usage");
      toggle();
      playerScreen(tree());
      reply.resolve({ code: 7, stderr: "CLI provider unavailable" });
      await Promise.all(cx.running);
      playerScreen(tree());
      toggle();
      expect(text(tree())).toContain("exit 7）：CLI provider unavailable");
    } finally {
      reply.resolve({ code: 7, stderr: "" });
      command.mockRestore();
    }
  });
});

describe("按下之後", () => {
  test("開發模式：按鈕翻狀態，重繪才出現工程資訊", () => {
    const { cx, town, tree } = open();
    expect(text(tree())).not.toContain("規則 v");
    const chip = findByText(tree(), "開發模式");
    expect(chip).not.toBeNull();
    chip.handlers.click({}, cx);
    expect(town.devMode).toBe(true);
    const after = text(tree());
    expect(after).toContain("開發模式 ✓");
    expect(after).toContain(`規則 v${RULES_VERSION}`);
  });

  test("地圖格：按自己的中心就選到自己，並存進 ui 狀態", () => {
    const { cx, town, tree } = open();
    const tile = mapTiles(tree()).find((node) => /^map-(-?\d+)-(-?\d+)$/.test(node.props.id));
    const [, x, y] = tile.props.id.match(/^map-(-?\d+)-(-?\d+)$/).map(Number);
    tile.handlers.mouseDown.left({ local_position: { x: tile.props.w / 2, y: tile.props.h / 2 }, bounds: {} }, cx);
    expect(town.selection).toEqual({ kind: "site", cityId: SHARED_CITY_ID, x, y });
    expect(selectionOf(town.ui, SHARED_CITY_ID)).toEqual({ kind: "site", cityId: SHARED_CITY_ID, x, y });
  });

  test("選地在佇列上方，合法起點可從這裡鋪路", () => {
    const { town, tree, cx } = open();
    const pick = (x, y) => {
      const tile = findById(tree(), `map-${x}-${y}`);
      tile.handlers.mouseDown.left({ local_position: { x: tile.props.w / 2, y: tile.props.h / 2 }, bounds: {} }, cx);
    };
    const detail = () => findById(tree(), "detail");
    pick(3, 1);
    expect(findByText(detail(), "從這裡鋪路")).toBeNull();
    for (const [x, y, ground] of [[0, -2, "道路"], [1, 1, "草地"]]) {
      pick(x, y);
      expect(playerScreen(detail())).toMatch(new RegExp(`選取的土地\\|地面\\|${ground}.*建設佇列 2/3.*#1 哨站.*#2 民居`));
      findByText(detail(), "從這裡鋪路").handlers.click({}, cx);
      expect(playerScreen(detail())).toContain("選終點");
      expect(town.roadFrom).toMatchObject({ x, y });
      findByText(detail(), "取消鋪路").handlers.click({}, cx);
    }
  });

  test("滿列鋪路可預覽但不能確認", () => {
    const { town, tree, cx } = open();
    const city = town.town.shared.city;
    city.queueLimit = city.queue.length;
    const detail = () => findById(tree(), "detail");
    findByText(findById(tree(), "city-panel"), "鋪路").handlers.click({}, cx);
    expect(playerScreen(detail())).toContain("選起點");
    town.pickSite(0, -2, cx);
    town.pickSite(-1, -3, cx);
    const panel = playerScreen(detail());
    expect(panel).toMatch(/道路預覽.*總成本\|木材 \d+・石材 \d+/);
    expect(panel).toMatch(/建設佇列已滿.*最前面那一項完工.*取消還沒開工/);
    expect(findByText(detail(), "確認鋪路")).toBeNull();
  });

  test("佇列還沒滿時點建築：進入選址（不用先等前一項蓋完）", () => {
    const { cx, town, tree } = open();
    const card = findById(tree(), "building-house");
    expect(card).not.toBeNull();
    card.handlers.click({}, cx);
    expect(town.picking).toBe("house");
    expect(town.toast).toBeNull();
  });

  test("佇列已滿時點建築：只給一句提示，不進入選址", () => {
    const { cx, town, tree } = open();
    const city = town.town.shared.city;
    city.queueLimit = city.queue.length; // 2/2：滿了
    const card = findById(tree(), "building-house");
    card.handlers.click({}, cx);
    expect(town.picking).toBeNull();
    expect(town.toast?.text).toContain("建設佇列已滿");
  });
});

describe("pane 寬度", () => {
  test("左右欄依 clamp 變寬，窄 pane 不會把地圖擠到沒有", () => {
    const { cx, town, tree } = open();
    const widths = [400, 640, 940, 1600].map((width) => {
      resize(tree(), { width, height: 800 }, cx);
      const screen = tree();
      return {
        width,
        left: findById(screen, "city-panel").props.w,
        right: findById(screen, "detail").props.w,
      };
    });
    expect(widths).toEqual([
      { width: 400, left: 96, right: 108 },
      { width: 640, left: 122, right: 166 },
      { width: 940, left: 179, right: 244 },
      { width: 1600, left: 240, right: 292 },
    ]);
  });
});
