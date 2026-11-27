import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng } from "./png.js";

const WIDTH = 64, HEIGHT = 32, RISE = 16;
const PALETTE = {
  grass: [0x3f6a40, 0x55834a, 0x63914d, 0x92ae62],
  scrub: [0x624a35, 0x314d39, 0x426740, 0x6a914d, 0x8ea85d],
  rubble: [0x635f57, 0x827c6d, 0x999380, 0xb4ac97],
  water: [0x294768, 0x31577a, 0x497799, 0x72a2b5],
  cliff: [0x696350, 0x827b67, 0x98917b, 0x57564a, 0x656255],
  fog: [0x242934, 0x292e39], plaza: [0x77766c, 0x99988a, 0xa7a496],
  road: [0x845f43, 0xa98156, 0xb68e61, 0xc3a378],
  bridge: [0x604634, 0x9d724e, 0xb68a5c, 0xc09768],
};

// 依座標取樣的整數雜湊，與素材生成順序無關。
function grain(x, y, seed) {
  let n = Math.imul(x + 1, 0x1b873593) ^ Math.imul(y + 1, 0x85ebca6b) ^ Math.imul(seed + 1, 0x27d4eb2d);
  n = Math.imul(n ^ n >>> 16, 0x7feb352d);
  return (n ^ n >>> 15) & 255;
}

const TREE = ["  43  ", " 4332 ", "433322", " 3221 ", "  11  ", "  0   "];
const GROVES = [[[18,12],[29,6],[37,15],[25,20]], [[13,13],[23,9],[35,12],[30,20]], [[21,9],[34,8],[15,15],[39,15]]];

function ground(kind, variant, x, y, a, b) {
  const colors = PALETTE[kind];
  const n = grain(x >> 1, y, variant);
  switch (kind) {
    case "scrub":
      for (const [left, top] of GROVES[variant]) {
        const leaf = TREE[y - top]?.[x - left];
        if (leaf !== undefined && leaf !== " ") return colors[Number(leaf)];
      }
      // 疏林的樹下仍是草地。
    case "grass": return PALETTE.grass[n < 16 ? 0 : n < 181 ? 1 : n < 247 ? 2 : 3];
    case "rubble": {
      const stone = grain(x >> 2, y >> 1, variant);
      return colors[stone > 180 ? (y % 2 ? 0 : 3) : n > 160 ? 2 : 1];
    }
    case "water": {
      const ripple = grain(x >> 3, y, variant);
      return colors[(y + variant) % 3 === 0 && ripple > 125 ? (n > 231 ? 3 : 2) : ripple < 45 ? 0 : 1];
    }
    case "plaza": {
      const course = Math.floor(b * 6), slab = a * 6 + (course % 2) / 2;
      return colors[slab % 1 < 0.12 || (b * 6) % 1 < 0.12 ? 0 : 1 + (grain(Math.floor(slab), course, 0) & 1)];
    }
    case "fog": return colors[grain(x >> 2, y >> 1, 0) > 170 ? 1 : 0];
    case "cliff": return colors[n < 30 ? 0 : n < 180 ? 1 : 2];
    default: throw new Error(`Unknown terrain: ${kind}`);
  }
}

// 邏輯格寬 3/8。先取中心方塊，再向已接的邊延長，中線都穿過邊的中點。
function pathColor(kind, mask, x, y, a, b) {
  const acrossA = Math.abs(a - 0.5) < 3/16, acrossB = Math.abs(b - 0.5) < 3/16;
  const ns = acrossA && (mask & (b < 0.5 ? 1 : 4));
  const ew = acrossB && (mask & (a < 0.5 ? 8 : 2));
  if (!(acrossA && acrossB || ns || ew)) return;
  const colors = PALETTE[kind];
  const n = grain(x >> 1, y, 0);
  if (kind === "road") return colors[n < 20 ? 0 : n < 170 ? 1 : n < 242 ? 2 : 3];
  const along = ns || (!ew && !(mask & 10)) ? b : a;
  const board = Math.floor(along * 32) % 4;
  return colors[board === 0 ? 0 : board === 1 ? 3 : n < 185 ? 1 : 2];
}

function raster(kind, variant = 0) {
  const height = HEIGHT + (kind === "cliff" ? RISE : 0);
  const rgba = Buffer.alloc(WIDTH * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < WIDTH; x++) {
    const dx = (x + 0.5 - WIDTH / 2) / WIDTH, dy = (y + 0.5) / HEIGHT;
    const a = dy + dx, b = dy - dx;
    let rgb;
    if (a >= 0 && b >= 0 && a < 1 && b < 1) {
      rgb = kind === "road" || kind === "bridge" ? pathColor(kind, variant, x, y, a, b) : ground(kind, variant, x, y, a, b);
    } else if (kind === "cliff" && Math.min(a,b) >= 0 && Math.max(a,b) < 1 + RISE / HEIGHT) {
      const seam = (y + Math.floor(Math.abs(dx) * HEIGHT)) % 6 === 0;
      rgb = PALETTE.cliff[x < WIDTH / 2 ? (seam ? 0 : 1) : (seam ? 3 : 4)];
    }
    if (rgb !== undefined) rgba.writeUInt32BE(rgb * 256 + 255, (y * WIDTH + x) * 4);
  }
  // 只從原始輪廓讀取，避免外擴結果繼續向外傳播。
  const bled = Buffer.from(rgba);
  for (let y = 0; y < height; y++) for (let x = 0; x < WIDTH; x++) {
    const i = (y * WIDTH + x) * 4;
    if (rgba[i + 3]) continue;
    const source = x > 0 && rgba[i - 1] ? i - 4 : x + 1 < WIDTH && rgba[i + 7] ? i + 4
      : y > 0 && rgba[i - 4 * WIDTH + 3] ? i - 4 * WIDTH : y + 1 < height && rgba[i + 4 * WIDTH + 3] ? i + 4 * WIDTH : -1;
    if (source >= 0) rgba.copy(bled, i, source, source + 4);
  }
  return encodePng(WIDTH, height, bled);
}

export function generate(directory) {
  mkdirSync(directory, { recursive: true });
  const save = (stem, kind, variant) => writeFileSync(join(directory, `${stem}.png`), raster(kind, variant));
  for (const kind of ["grass", "scrub", "rubble", "water"]) {
    for (let i = 0; i < 3; i++) save(`${kind}-${i}`, kind, i);
  }
  for (const kind of ["cliff", "fog", "plaza"]) save(kind, kind);
  for (const kind of ["road", "bridge"]) {
    for (let mask = 0; mask < 16; mask++) save(`${kind}-${mask}`, kind, mask);
  }
}

if (import.meta.main) generate(fileURLToPath(new URL("../../mod/herdr-reclaim/assets/pixel/v1/", import.meta.url)));
