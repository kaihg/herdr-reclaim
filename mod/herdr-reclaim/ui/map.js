// 共用城市的地圖（#25–#27）：固定地形、已揭開的土地、建設佇列、已完工的建築，
// 以及選址時的合法位置與整棟預覽。
//
// 固定格大小＋原生雙軸捲動；邏輯座標與投影分開（core/grid.js），命中一律回到地面菱形。
// 只有已揭開的格子收點擊（迷霧裡不能選址）；每一格自己收事件，命中同樣回到地面菱形。
//
// 佇列裡的每一項都畫出自己的占地：排隊中（還沒開工）是強調色虛線、地面仍是原本的地形；
// 施工中（同時只有一項）是工作色虛線＋工地（植被、碎石讓位）；完工是完成色實線＋建築。
// `legal` 是選好建築之後全部合法錨點；`preview` 是 `siteCheck` 的結果——預覽與下令共用
// 同一份判準，所以畫成綠色的整片占地就是下令會成功的那一片。
//
// 地面按 x+y 由後往前畫；視野外的霧格不建圖元。向量格線只快取幾何，不含相機位置。
import { Background, PathBuilder, div, image } from "gpui-kit";

import { TERRAIN, completedRoad, roadMask, scrubHasTrees, terrainAt } from "../core/city-map.js";
import { CENTER_CELLS, MAP_RADIUS, TILE, cellAtEvent, cellAtOffset, contentSize, eventPoint, isCenterCell, keyOf, neighbors, originInContent, projectTile } from "../core/grid.js";
import { CITY_BUILDINGS } from "../core/rules.js";
import { frontCell, mapCells, sceneryInOrder } from "../core/map-style.js";
import { buildingSprite, sprites } from "./assets.js";

const PIXEL_ROOT = "mods/herdr-reclaim/assets/pixel/v2/";
const LABEL_SIZE = 10; // 邏輯字級固定，不隨地面縮放。
let gridCache = { key: null, outline: null };
const centerFront = frontCell(CENTER_CELLS);

/** 樣式 → gpui 的背景。 */
const paintOf = (style, t) => (style.kind === "slash"
  ? Background.pattern_slash(t[style.token], style.width, style.gap)
  : Background.solid(t[style.token]).opacity(style.opacity));

export function sharedMapView({
  revealed, queue = [], buildings = [], legal = [], preview = null, selected = null, theme: t, tile, camera,
  terrainVersion, terrainSeed, roadArmLength, roads, roadPicking = false, devMode = false,
  radius = MAP_RADIUS, onPick, onPan, viewport = null,
}) {
  const origin = originInContent(radius, tile);
  const outline = gridOutline(radius, tile);
  const city = { terrainVersion, terrainSeed, roadArmLength, roads, buildings, queue };
  const layout = mapCells({ revealed, ...city, legal, preview, selected, radius });
  const marks = layout.marks.map((mark) => {
    // 預覽：可以放是完成色、不能放是阻擋色。
    const color = t[mark.blocked ? "blocked" : mark.bridge ? "ansi4" : "done"];
    const spot = projectTile(mark.spot, tile);
    return div()
      .id(`preview-${mark.spot.x}-${mark.spot.y}`)
      .absolute()
      .left(camera.x + origin.left + spot.left)
      .top(camera.y + origin.top + spot.top)
      .w(tile.w)
      .h(tile.h)
      .children([
        tilePath(fillPath(localDiamond(tile)), Background.solid(color).opacity(0.42), tile),
        tilePath(PathBuilder.stroke(1.5).add_polygon(localDiamond(tile)).close().build(), color, tile),
      ]);
  });
  // 預覽伸進迷霧的那一角：不揭開地形，只把「這一格不能放」畫出來（不建立點擊區）。
  const veil = [];
  for (const cell of layout.preview) {
    if (revealed.has(keyOf(cell))) continue;
    const spot = projectTile(cell, tile);
    veil.push(div()
      .absolute()
      .left(camera.x + origin.left + spot.left)
      .top(camera.y + origin.top + spot.top)
      .w(tile.w)
      .h(tile.h)
      .children([
        tilePath(fillPath(localDiamond(tile)), Background.solid(t.blocked).opacity(0.35), tile),
        tilePath(PathBuilder.stroke(1.5).add_polygon(localDiamond(tile)).close().build(), t.blocked, tile),
      ]));
  }
  const size = contentSize(radius, tile);
  const { ground, routes, terrainObjects } = tileImages(revealed, radius, tile, origin, camera, viewport, city);
  const completed = buildings.filter(b => b.cells.length).map(b => ({
    front: frontCell(b.cells), sprite: buildingSprite(b.building), building: b,
  }));
  const objects = sceneryInOrder(terrainObjects, { front: centerFront, sprite: "town-center" }, completed);
  const paths = { ground: [], overlay: [] };
  for (const { layer, cells, ...style } of layout.fills) {
    paths[layer].push(fullPath(filled(cells, tile, origin), paintOf(style, t), size, camera));
  }
  paths.ground.push(fullPath(outline, t.border, size, camera));
  for (const { layer, cells, dash, token } of layout.outlines) {
    paths[layer].push(fullPath(stroked(cells, tile, origin, dash), t[token] ?? t.border, size, camera));
  }
  const impactLabels = [];
  if (preview?.bonus) {
    const { reveal, production } = CITY_BUILDINGS[preview.building];
    const { ring } = preview.bonus;
    paths.overlay.push(fullPath(stroked(ring, tile, origin), t.ansi6, size, camera).id("preview-reveal"));
    if (production) {
      const { matches, amount } = preview.bonus;
      if (amount) paths.overlay.push(fullPath(filled(matches.slice(0, amount), tile, origin),
        Background.solid(t.ansi3).opacity(0.48), size, camera).id("preview-bonus"));
      const terrain = production.terrain.map(key => TERRAIN[key].label).join("或");
      impactLabels.push(`相鄰${terrain} ${matches.length} 格，上限 ${production.cap}（加成 +${amount}）`);
    }
    const fresh = ring.reduce((n, cell) => n + Number(!revealed.has(keyOf(cell))), 0);
    impactLabels.push(`占地外 ${reveal} 格，完工揭開 ${fresh} 格`);
  }
  const children = [
    ...ground,
    ...routes,
    ...paths.ground,
    ...centerPaths(t, tile, origin, size, camera),
    ...objects.map(({ front, sprite }) => {
      const [w, h, height] = sprites[sprite];
      const scale = tile.w / TILE.w;
      const spot = projectTile(front, tile);
      // 圖片的 (w×32, height) 貼齊最前一格底端，不是圖片底邊的中點。
      return image(`${PIXEL_ROOT}${sprite}.png`).absolute()
        .left(camera.x + origin.left + spot.left + (1 - w) * tile.w / 2)
        .top(camera.y + origin.top + spot.top + tile.h - height * scale)
        .w((w + h) * tile.w / 2).h(height * scale);
    }),
    ...paths.overlay,
    ...marks,
    ...veil,
  ];
  // 完工標籤放在占地前角下方、獨立於屋頂；施工與排隊維持原位。
  const label = (anchor, text, color, atFront = false) => {
    const spot = projectTile(anchor, tile);
    return div()
      .absolute()
      .left(Math.max(0, Math.min(camera.x + origin.left + spot.left - tile.w / 2, (viewport?.width ?? size.width) - tile.w * 2)))
      .top(camera.y + origin.top + spot.top + (atFront ? tile.h : Math.round(tile.h * 0.6)))
      .w(tile.w * 2)
      .text_center()
      .text_size(LABEL_SIZE)
      .text_color(color)
      .child(text);
  };
  if (devMode) children.push(label(centerFront, "城鎮中心", t.accent, true));
  for (const { front, building: b } of completed) {
    if (b.understaffed) children.push(label(front, devMode ? `${b.label}・缺人` : "缺人", t.blocked, true));
    else if (devMode) children.push(label(front, b.label, t.done, true));
  }
  if (devMode) {
    for (const item of queue) {
      if (!item.cells?.length) continue; // 升市鎮不占地。
      children.push(item.stage === "building"
        ? label(item, `施工·${item.label}`, t.working)
        : label(item, `預定·${item.label}`, t.accent));
    }
  }
  if (impactLabels.length) {
    children.push(div().id("preview-impact").absolute().left(4).bottom(4).bg(t.surface).px(5).py(3)
      .text_size(LABEL_SIZE).text_color(t.foreground).children(impactLabels.map(line => div().child(line))));
  }
  // 鋪路時的整片命中區接住迷霧上的點；已揭開的格子仍優先用自己的地面菱形命中。
  if (roadPicking) children.push(div().absolute().size_full().on_mouse_down("left", (event, cx) => {
    const p = eventPoint(event.local_position, event.bounds, { w: viewport.width });
    if (!p) return;
    const spot = cellAtOffset({ x: p.x - camera.x - origin.left, y: p.y - camera.y - origin.top }, tile);
    if (Math.abs(spot.dx) <= radius && Math.abs(spot.dy) <= radius) onPick({ x: spot.dx, y: spot.dy }, cx);
  }));
  for (const spot of CENTER_CELLS) children.push(cellBox(spot, tile, origin, radius, onPick, camera));
  for (const spot of layout.open) {
    if (!isCenterCell(spot)) children.push(cellBox(spot, tile, origin, radius, onPick, camera));
  }
  return div()
    .id("map")
    .size_full()
    .relative()
    .overflow_hidden()
    .bg(t.background)
    .on_scroll_wheel((event, cx) => onPan(event.delta, cx))
    .child(div().id("map-view").relative().size_full().children(children));
}

/** 同一座標固定採用同一變體；樹木與峭壁留給立體物層，未知格不查地形。 */
function tileImages(revealed, radius, tile, origin, camera, viewport, city) {
  const ground = [], routes = [], terrainObjects = [];
  for (let depth = -2 * radius; depth <= 2 * radius; depth++) {
    for (let x = Math.max(-radius, depth - radius); x <= Math.min(radius, depth + radius); x++) {
      const cell = { x, y: depth - x };
      const spot = projectTile(cell, tile);
      const left = camera.x + origin.left + spot.left;
      const top = camera.y + origin.top + spot.top;
      let name = "fog";
      const key = keyOf(cell);
      if (revealed.has(key)) {
        const bridge = city.roads?.[key] === "bridge";
        name = isCenterCell(cell) ? "plaza" : terrainAt(cell, city.terrainVersion, city.terrainSeed);
        if (completedRoad(city, cell)) {
          const route = `${bridge ? "bridge" : "road"}-${roadMask(city, cell)}`;
          routes.push(image(`${PIXEL_ROOT}${route}.png`).absolute().left(left).top(top).w(tile.w).h(tile.h));
        }
        if (name === "cliff") {
          terrainObjects.push({ front: cell, sprite: name });
          continue;
        }
        if (name !== "plaza") {
          const hash = Math.imul(x, 73856093) ^ Math.imul(cell.y, 19349663);
          const variant = (hash >>> 0) % 3;
          if (name === "scrub" && scrubHasTrees(city, cell)) {
            terrainObjects.push({ front: cell, sprite: `trees-${variant}` });
          }
          name += `-${variant}`;
        }
      } else if (viewport && (left + tile.w <= 0 || top + tile.h <= 0 || left >= viewport.width || top >= viewport.height)) {
        continue;
      }
      ground.push(image(`${PIXEL_ROOT}${name}.png`).absolute().left(left).top(top).w(tile.w).h(tile.h));
    }
  }
  return { ground, routes, terrainObjects };
}

// ---- 向量路徑

/** 一格的菱形四個角（內容座標）。 */
function diamondPoints({ x, y }, tile, origin) {
  const spot = projectTile({ x, y }, tile);
  const left = origin.left + spot.left;
  const top = origin.top + spot.top;
  return [
    [left + tile.w / 2, top],
    [left + tile.w, top + tile.h / 2],
    [left + tile.w / 2, top + tile.h],
    [left, top + tile.h / 2],
  ];
}

/** 整張格線只與格子幾何有關。 */
function gridOutline(radius, tile) {
  const key = `${radius}|${tile.w}|${tile.h}`;
  if (gridCache.key === key) return gridCache.outline;
  const origin = originInContent(radius, tile);
  const outline = PathBuilder.stroke(1);
  for (let x = -radius; x <= radius; x++) {
    for (let y = -radius; y <= radius; y++) {
      const points = diamondPoints({ x, y }, tile, origin);
      outline.add_polygon(points).close();
    }
  }
  gridCache = { key, outline: outline.build() };
  return gridCache.outline;
}

/** 已揭開的格子（少數）：每次重繪重建一條路徑。 */
function stroked(cells, tile, origin, dash) {
  const builder = dash ? PathBuilder.stroke(1).dash_array(dash) : PathBuilder.stroke(1);
  for (const spot of cells) builder.add_polygon(diamondPoints(spot, tile, origin)).close();
  return builder.build();
}

/** 將同一樣式的占地狀態合成一條覆蓋路徑。 */
function filled(cells, tile, origin) {
  const builder = PathBuilder.fill();
  for (const spot of cells) builder.add_polygon(diamondPoints(spot, tile, origin)).close();
  return builder.build();
}

/** 內容區大小的路徑（座標就是內容座標）。 */
function fullPath(path, color, size, camera) {
  return window.paint_path(path, color).absolute().left(camera.x).top(camera.y).w(size.width).h(size.height);
}

/** 一格方框內的向量標示。 */
function tilePath(path, color, tile) {
  return window.paint_path(path, color).absolute().left(0).top(0).w(tile.w).h(tile.h);
}

/** 一格自己的菱形（格子方框內的座標；方框由 cellBox 定位）。 */
function localDiamond(tile) {
  return [[tile.w / 2, 0], [tile.w, tile.h / 2], [tile.w / 2, tile.h], [0, tile.h / 2]];
}

function fillPath(points) {
  return PathBuilder.fill().add_polygon(points).close().build();
}

/**
 * 一格的方框（絕對定位在它的投影位置）＋它自己的點擊。
 * `cellAtOffset` 把方框內的點換成「相對這一格」的邏輯位移，所以角上的點會算給隔壁那一格。
 */
function cellBox(cell, tile, origin, radius, onPick, camera) {
  const spot = projectTile(cell, tile);
  return div()
    .id(`map-${cell.x}-${cell.y}`)
    .absolute()
    .left(camera.x + origin.left + spot.left)
    .top(camera.y + origin.top + spot.top)
    .w(tile.w)
    .h(tile.h)
    .on_mouse_down("left", (event, cx) => {
      const offset = cellAtEvent(event, tile);
      if (!offset) return;
      const x = cell.x + offset.dx;
      const y = cell.y + offset.dy;
      if (Math.abs(x) > radius || Math.abs(y) > radius) return;
      onPick({ x, y }, cx);
    });
}

/** 每格只描與中心以外的土地相接的邊；東西南北四個角各有兩條外框。 */
function centerPaths(t, tile, origin, size, camera) {
  const rim = PathBuilder.stroke(2.5);
  for (const spot of CENTER_CELLS) {
    const points = diamondPoints(spot, tile, origin);
    neighbors(spot).forEach((neighbor, i) => {
      if (!isCenterCell(neighbor)) rim.add_polygon([points[i], points[(i + 1) % 4]], false);
    });
  }
  return [
    fullPath(stroked(CENTER_CELLS, tile, origin), t.muted, size, camera),
    fullPath(rim.build(), t.accent, size, camera),
  ];
}
