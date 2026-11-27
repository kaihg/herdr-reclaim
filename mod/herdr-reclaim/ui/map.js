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

import { completedRoad, roadMask, terrainAt } from "../core/city-map.js";
import { CENTER, CENTER_CELLS, MAP_RADIUS, cellAtEvent, cellAtOffset, contentSize, eventPoint, isCenterCell, keyOf, neighbors, originInContent, projectTile } from "../core/grid.js";
import { mapCells } from "../core/map-style.js";
import { buildingOf, buildingPolygons } from "./assets.js";

const PIXEL_ROOT = "mods/herdr-reclaim/assets/pixel/v1/";
const LABEL_SIZE = 10; // 邏輯字級固定，不隨地面縮放。
let gridCache = { key: null, outline: null };

/** 樣式 → gpui 的背景。 */
const paintOf = (style, t) => (style.kind === "slash"
  ? Background.pattern_slash(t[style.token], style.width, style.gap)
  : Background.solid(t[style.token]).opacity(style.opacity));

export function sharedMapView({
  revealed, queue = [], buildings = [], legal = [], preview = null, selected = null, theme: t, tile, camera,
  terrainVersion, terrainSeed, roadArmLength, roads, roadPicking = false,
  radius = MAP_RADIUS, onPick, onPan, viewport = null,
}) {
  const origin = originInContent(radius, tile);
  const outline = gridOutline(radius, tile);
  const city = { terrainVersion, terrainSeed, roadArmLength, roads };
  const layout = mapCells({ revealed, queue, buildings, ...city, legal, preview, selected, radius });
  const spotOf = (cell) => projectTile(cell, tile);
  const marks = layout.marks.map((mark) => {
    if (mark.kind === "building") {
      return buildingMarkAt(buildingOf({ building: mark.recipe }), tile, t.done, mark.spot, origin, camera);
    }
    // 預覽：可以放是完成色、不能放是阻擋色。
    const color = t[mark.blocked ? "blocked" : mark.bridge ? "ansi4" : "done"];
    const spot = spotOf(mark.spot);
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
  const click = layout.open.filter((spot) => !isCenterCell(spot)).map((spot) => cellBox(spot, tile, origin, radius, onPick, camera));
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
  const { ground, routes } = tileImages(revealed, radius, tile, origin, camera, viewport, city);
  const children = [
    ...ground,
    ...routes,
    ...layout.fills.map(({ cells, ...style }) => fullPath(filled(cells, tile, origin), paintOf(style, t), size, camera)),
    fullPath(outline, t.border, size, camera),
    ...layout.outlines.map(({ token, dash, cells }) => fullPath(stroked(cells, tile, origin, dash), t[token] ?? t.border, size, camera)),
    ...(roadPicking ? [div().absolute().size_full().on_mouse_down("left", (event, cx) => {
      const p = eventPoint(event.local_position, event.bounds, { w: viewport.width });
      if (!p) return;
      const spot = cellAtOffset({ x: p.x - camera.x - origin.left, y: p.y - camera.y - origin.top }, tile);
      if (Math.abs(spot.dx) <= radius && Math.abs(spot.dy) <= radius) onPick({ x: spot.dx, y: spot.dy }, cx);
    })] : []),
    ...centerBlock(t, tile, origin, radius, onPick, camera),
    ...marks,
    ...click,
    ...veil,
  ];
  // 預定地／工地與完工建築的標籤掛在錨點那一格（沒有事件，不擋點擊）。
  const label = (anchor, text, color) => {
    const spot = projectTile(anchor, tile);
    return div()
      .absolute()
      .left(Math.max(0, Math.min(camera.x + origin.left + spot.left - tile.w / 2, (viewport?.width ?? size.width) - tile.w * 2)))
      .top(camera.y + origin.top + spot.top + Math.round(tile.h * 0.6))
      .w(tile.w * 2)
      .text_center()
      .text_size(LABEL_SIZE)
      .text_color(color)
      .child(text);
  };
  for (const b of buildings) children.push(label(b, b.understaffed ? `${b.label}・缺人` : b.label, b.understaffed ? t.blocked : t.done));
  for (const item of queue) {
    if (!item.cells?.length) continue; // 升市鎮不占地。
    children.push(item.stage === "building"
      ? label(item, `施工·${item.label}`, t.working)
      : label(item, `預定·${item.label}`, t.accent));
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

/** 同一座標固定採用同一變體；未知格不查地形。峭壁比一格高一半，底部仍貼齊地面。 */
function tileImages(revealed, radius, tile, origin, camera, viewport, city) {
  const ground = [], routes = [];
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
        name = isCenterCell(cell) ? "plaza" : bridge ? "water" : terrainAt(cell, city.terrainVersion, city.terrainSeed);
        if (completedRoad(city, cell)) {
          const route = `${bridge ? "bridge" : "road"}-${roadMask(city, cell)}`;
          routes.push(image(`${PIXEL_ROOT}${route}.png`).absolute().left(left).top(top).w(tile.w).h(tile.h));
        }
        if (name !== "plaza" && name !== "cliff") {
          const hash = Math.imul(x, 73856093) ^ Math.imul(cell.y, 19349663);
          name += `-${(hash >>> 0) % 3}`;
        }
      } else if (viewport && (left + tile.w <= 0 || top + tile.h <= 0 || left >= viewport.width || top >= viewport.height)) {
        continue;
      }
      const lift = name === "cliff" ? tile.h / 2 : 0;
      ground.push(image(`${PIXEL_ROOT}${name}.png`).absolute().left(left).top(top - lift).w(tile.w).h(tile.h + lift));
    }
  }
  return { ground, routes };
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

/** 一格方框內的路徑（百分比座標的 mock 圖形用）。 */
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
 * mock 圖形（建築）的座標是格子方框的百分比（assets.js），但路徑吃的是像素：
 * 沒換算時 50 就是 50 px，圖形會比格子大、跑到菱形外面。
 */
function percentToBox(points, tile) {
  return points.map(([x, y]) => [(x * tile.w) / 100, (y * tile.h) / 100]);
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
function centerBlock(t, tile, origin, radius, onPick, camera) {
  const points = localDiamond(tile);
  const cells = CENTER_CELLS.map((spot) => {
    const box = cellBox(spot, tile, origin, radius, onPick, camera)
      .child(tilePath(PathBuilder.stroke(1).add_polygon(points).close().build(), t.muted, tile));
    neighbors(spot).forEach((neighbor, i) => {
      if (!isCenterCell(neighbor)) box.child(tilePath(
        PathBuilder.stroke(2.5).add_polygon([points[i], points[(i + 1) % 4]], false).build(), t.accent, tile,
      ));
    });
    return box;
  });
  const anchor = projectTile(CENTER, tile);
  const label = div()
    .absolute()
    .left(camera.x + origin.left + anchor.left)
    .top(camera.y + origin.top + anchor.top + (tile.h - LABEL_SIZE) / 2)
    .w(tile.w)
    .text_center()
    .text_size(LABEL_SIZE + 1)
    .font_semibold()
    .text_color(t.accent)
    .child("城鎮中心");
  return [...cells, label];
}

/** 建築 mock：牆＋屋頂（屋頂與牆用完成色）。沒有事件，所以不擋點擊。 */
function buildingMark(mock, tile, color) {
  if (!mock) return null;
  const { roof, body } = buildingPolygons(mock);
  const layers = [
    tilePath(fillPath(percentToBox(body, tile)), Background.solid(color).opacity(0.55), tile),
  ];
  if (mock.roof) {
    layers.push(tilePath(fillPath(percentToBox(roof, tile)), color, tile));
  } else {
    // 沒有屋頂的種類（哨站）：用上緣一條亮線表示。
    layers.push(tilePath(fillPath(percentToBox([[24, mock.eave], [76, mock.eave], [76, mock.top], [24, mock.top]], tile)), color, tile));
  }
  return div().absolute().left(0).top(0).w(tile.w).h(tile.h).children(layers);
}

/** 完工建築的 mark 定位在自己的格子上（內容座標）。 */
function buildingMarkAt(mock, tile, color, spot, origin, camera) {
  const projected = projectTile(spot, tile);
  return div()
    .absolute()
    .left(camera.x + origin.left + projected.left)
    .top(camera.y + origin.top + projected.top)
    .w(tile.w)
    .h(tile.h)
    .child(buildingMark(mock, tile, color));
}
