import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { inflateSync } from "node:zlib";
import { generate } from "../../../tools/pixel-art/generate.js";

const variants = ["grass", "scrub", "rubble", "water", "trees"];
const paths = ["road", "bridge"];
const masks = Array.from({ length: 16 }, (_, mask) => mask);
const tiles = ["cliff", "plaza", "fog", ...variants.flatMap(k => [0,1,2].map(v => `${k}-${v}`)),
  ...paths.flatMap(k => masks.map(m => `${k}-${m}`))];
const asset = name => new URL(`../assets/pixel/v2/${name}.png`, import.meta.url);

// 產生器寫 RGBA8、無交錯、每列 filter 0。解開實際交付的 IDAT，不拿產生器的緩衝區當答案。
function decode(name) {
  const png = readFileSync(asset(name));
  expect(png.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  expect([...png.subarray(24, 29)]).toEqual([8, 6, 0, 0, 0]);
  const parts = [];
  for (let i = 8; i < png.length;) {
    const size = png.readUInt32BE(i);
    if (png.toString("ascii", i + 4, i + 8) === "IDAT") parts.push(png.subarray(i + 8, i + 8 + size));
    i += size + 12;
  }
  const rows = inflateSync(Buffer.concat(parts)), stride = width * 4 + 1;
  expect(rows.length).toBe(height * stride);
  for (let y = 0; y < height; y++) expect(rows[y * stride]).toBe(0);
  return { width, height, pixel: (x,y) => x < 0 || x >= width || y < 0 || y >= height ? 0 : rows.readUInt32BE(y * stride + 1 + x * 4) };
}

test("清單、尺寸與變體", () => {
  for (const name of tiles) {
    const {width, height} = decode(name);
    expect([width, height]).toEqual([64, name === "cliff" ? 48 : name.startsWith("trees-") ? 56 : 32]);
  }
  for (const kind of variants) {
    expect(new Set([0,1,2].map(v => readFileSync(asset(`${kind}-${v}`)).toString("hex"))).size).toBe(3);
  }
});

test("重跑逐檔同位元組", () => {
  const dir = mkdtempSync("/tmp/herdr-pixel-");
  try {
    generate(dir);
    expect(readdirSync(dir).sort()).toEqual(tiles.map(name => `${name}.png`).sort());
    for (const name of tiles) expect(readFileSync(join(dir, `${name}.png`)).equals(readFileSync(asset(name)))).toBe(true);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// 用掃描線的像素寬（2、6、…、62、62、…、2）判斷原始格子。
function diamond(x, y) {
  return y >= 0 && y < 32 && Math.abs(x - 31.5) < 2 * Math.min(y, 31 - y) + 1;
}
const steps = [[-1,0],[1,0],[0,-1],[0,1]];
function silhouette(name, x, y) {
  if (name === "cliff") {
    // 側面是連續立面，不是疊 17 張菱形：最外側兩欄也有側面像素。
    if (y < 16) return diamond(x,y);
    if (y < 32) return x >= 0 && x < 64;
    return diamond(x,y-16);
  }
  if (!diamond(x,y)) return false;
  const [kind, mask] = name.split("-");
  if (!paths.includes(kind)) return true;
  // 距中心的兩條對角座標（單位：1/64 格）；中心範圍各 ±12。
  const east = x + 2*y - 62.5, south = 2*y - x + 0.5;
  const hubE = Math.abs(east) < 12, hubS = Math.abs(south) < 12;
  return !!(hubE && hubS || hubE && (mask & (south < 0 ? 1 : 4)) || hubS && (mask & (east < 0 ? 8 : 2)));
}

test("輪廓只外擴一圈且複製鄰色", () => {
  for (const name of tiles.filter(name => !name.startsWith("trees-"))) {
    const {width, height, pixel} = decode(name);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const color = pixel(x,y);
      if (silhouette(name,x,y)) {
        expect(color & 255).toBe(255);
      } else {
        const nearest = steps.map(([dx,dy]) => [x+dx,y+dy]).filter(([u,v]) => silhouette(name,u,v));
        if (nearest.length) expect(nearest.some(([u,v]) => pixel(u,v) === color && (color & 255) === 255)).toBe(true);
        else expect(color & 255).toBe(0);
      }
    }
  }
});

test("樹根與石塊落在菱形內", () => {
  for (let v = 0; v < 3; v++) {
    const trees = decode(`trees-${v}`), rubble = decode(`rubble-${v}`);
    const roots = [];
    let crownTop = trees.height, lastTrunk = -2, root, stonePixels = 0;
    for (let x = 0; x < 64; x++) {
      for (let y = 0; y < trees.height; y++) {
        const p = trees.pixel(x,y);
        if (!p) continue;
        const r = p >>> 24, g = p >>> 16 & 255, b = p >>> 8 & 255;
        if (g > r && g > b && (p & 255) === 255) crownTop = Math.min(crownTop, y);
        if (r > g && g > b) { // 每棵獨立的褐色樹幹，取最低的像素作為落地點。
          if (x > lastTrunk + 1) roots.push(root = { x, y });
          if (y > root.y) Object.assign(root, { x, y });
          lastTrunk = x;
        }
      }
      for (let y = 0; y < 32; y++) {
        const p = rubble.pixel(x,y);
        // 灰石的綠值不低於紅值，和褐土分開；石頭本身不能靠外擴裁切。
        if (p && (p >>> 16 & 255) >= (p >>> 24)) {
          stonePixels++;
          expect(diamond(x,y)).toBe(true);
        }
      }
    }
    expect(stonePixels).toBeGreaterThan(0);
    expect(24 - crownTop).toBeWithin(20, 24);
    expect([2, 3]).toContain(roots.length);
    for (const { x, y } of roots) expect(diamond(x, y - 24)).toBe(true);
  }
});

test("四向接縫逐像素對齊", () => {
  // 以實際格距貼兩張（包含路接橋），跨邊掃過臂的整個截面。答案是連續的直帶，
  // 不靠另一張素材當標準：兩張都少一樣的像素時，測試仍應失敗。
  const edges = [[1,4,32,-16],[2,8,32,16],[4,1,-32,16],[8,2,-32,-16]];
  const sprites = new Map(paths.flatMap(k => masks.map(m => [`${k}-${m}`, decode(`${k}-${m}`).pixel])));
  for (const kind of paths) for (const mask of masks) for (const [bit, opposite, dx, dy] of edges) {
    if (!(mask & bit)) continue;
    for (const nextKind of paths) {
      const first = sprites.get(`${kind}-${mask}`), next = sprites.get(`${nextKind}-${opposite}`);
      const cx = 32 + dx/2, cy = 16 + dy/2;
      for (let y = cy-8; y < cy+8; y++) for (let x = cx-16; x < cx+16; x++) {
        const u = x+0.5-cx, v = y+0.5-cy, slope = dy/dx;
        if (Math.abs(v+slope*u) > 2) continue; // 只比較接面前後，不含其他分支。
        // 原始路寬 |v - slope*u| < 6；外擴最近一個正交像素讓截距再增加 1。
        expect(Boolean(first(x,y) || next(x-dx,y-dy))).toBe(Math.abs(v-slope*u) < 7);
      }
    }
  }
});
