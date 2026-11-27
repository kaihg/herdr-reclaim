import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { encodePng } from "./png.js";

const WIDTH = 64, HEIGHT = 32, RISE = 16;
const PALETTE = {
  grass: [0x3f6a40, 0x55834a, 0x63914d, 0x92ae62],
  scrub: [0x384b32, 0x425537, 0x4c603d, 0x766640],
  rubble: [0x6e513d, 0x87674d, 0x927057, 0xac8866],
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

// 字模只描述不透明像素；空格保留底圖。樹的座標是樹幹落地點，不是樹冠頂點。
function stamp(rgba, rows, colors, left, top) {
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      if (row[x] !== " ") rgba.writeUInt32BE(colors[row[x]] * 256 + 255, ((top + y) * WIDTH + left + x) * 4);
    }
  });
}

const ROCKS = [
  ["   0000", "  033210", " 03322210", "032221110", " 02211110", "  000000"],
  ["  000", " 03220", "0322110", "0221110", " 00000"],
  [" 000", "03210", "02110", " 000"],
];
const ROCK_COLORS = [0x454646, 0x666969, 0x919692, 0xc6c9b8];
const PILES = [
  [[26, 6, 1], [15, 13, 0], [39, 12, 2], [30, 20, 1]],
  [[19, 10, 2], [34, 7, 0], [23, 18, 0], [43, 17, 2]],
  [[28, 5, 2], [12, 14, 1], [32, 12, 0], [39, 19, 1], [24, 21, 2]],
];
const TUFT = [" 1 1", " 121", " 21 "], LITTER = [" 1 ", "12 "];
const UNDERGROWTH = [
  [[19, 10], [40, 13], [28, 22]], [[24, 6], [11, 15], [36, 19]], [[36, 8], [23, 16], [38, 22]],
];

const CROWN = [
  "       00000", "     00333330", "    03333332200", "   0333332222220",
  "   03223222222210", "  002222233322210", " 033322233332211100", "03333323333222112210",
  "03333222332222212210", "03332222222211122210", " 0222211122111222110", "  022112222122221110",
  "  01222222222221110", "   011222211221110", "    0111111111110", "     00111111000", "       000000",
];
const LEAVES = [0x253d32, 0x34583c, 0x53814a, 0x8da85b];
const WOOD = [0x463525, 0x715035];
const TRUNK = ["0   00", "10  0 ", " 1010 ", "  10  ", "  10  ", "  110 ", "  110 ", "  100 "];
const TREE_RISE = 24;
// 每棵由後往前，樹冠寬、高（px）分開指定，避免相鄰林地輪廓重複。
const GROVES = [
  [[29, 9, 23, 25], [45, 17, 18, 19], [16, 20, 19, 20]],
  [[37, 10, 24, 26], [17, 18, 20, 20]],
  [[29, 8, 21, 24], [47, 16, 18, 21], [17, 21, 22, 22]],
];

function trees(variant) {
  const height = HEIGHT + TREE_RISE, rgba = Buffer.alloc(WIDTH * height * 4);
  const grove = GROVES[variant];
  for (const [x, y, w] of grove) {
    const rx = Math.floor(w / 2);
    for (let dy = -2; dy <= 2; dy++) for (let dx = -rx; dx <= rx; dx++) {
      if ((dx / rx) ** 2 + (dy / 2.5) ** 2 <= 1)
        rgba.writeUInt32BE(0x293e30a8, ((TREE_RISE + y + dy) * WIDTH + x + 2 + dx) * 4);
    }
  }
  for (const [x, y, w, h] of grove) {
    const root = TREE_RISE + y;
    stamp(rgba, TRUNK, WOOD, x - 2, root - TRUNK.length + 1);
    const left = x - Math.floor(w / 2), top = root - 6 - h;
    for (let j = 0; j < h; j++) {
      const row = CROWN[Math.floor(j * CROWN.length / h)];
      for (let i = 0; i < w; i++) {
        const shade = row[Math.floor(i * 20 / w)];
        if (shade !== undefined && shade !== " ")
          rgba.writeUInt32BE(LEAVES[shade] * 256 + 255, ((top + j) * WIDTH + left + i) * 4);
      }
    }
  }
  return encodePng(WIDTH, height, rgba);
}

function ground(kind, variant, x, y, a, b) {
  const colors = PALETTE[kind];
  const n = grain(x >> 1, y, variant);
  switch (kind) {
    case "scrub": return colors[n < 26 ? 0 : n < 183 ? 1 : n < 246 ? 2 : 3];
    case "grass": return PALETTE.grass[n < 16 ? 0 : n < 181 ? 1 : n < 247 ? 2 : 3];
    case "rubble": return colors[n < 18 ? 0 : n < 203 ? 1 : n < 248 ? 2 : 3];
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
  if (kind === "rubble") {
    for (const [x, y] of UNDERGROWTH[variant]) stamp(rgba, [" 1", "20"], [0x62574b, 0xa59c85, 0x817867], 62 - x, y);
    for (const [x, y, shape] of PILES[variant]) stamp(rgba, ROCKS[shape], ROCK_COLORS, x, y);
  } else if (kind === "scrub") {
    for (const [x, y] of UNDERGROWTH[variant]) {
      stamp(rgba, TUFT, [0, 0x63834e, 0x354c32], x, y);
      stamp(rgba, LITTER, [0, 0xa48a53, 0x78633e], 62 - x, y);
    }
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
  for (let i = 0; i < GROVES.length; i++) writeFileSync(join(directory, `trees-${i}.png`), trees(i));
  for (const kind of ["cliff", "fog", "plaza"]) save(kind, kind);
  for (const kind of ["road", "bridge"]) {
    for (let mask = 0; mask < 16; mask++) save(`${kind}-${mask}`, kind, mask);
  }
}

if (import.meta.main) generate(fileURLToPath(new URL("../../mod/herdr-reclaim/assets/pixel/v2/", import.meta.url)));
