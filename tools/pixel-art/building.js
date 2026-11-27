import { readFileSync, writeFileSync } from "node:fs";
import { decodePng, encodePng } from "./png.js";

export const BUILDING_PALETTE = [
  0x241e1c, 0x46382e, 0x4e3222, 0x805334, 0xa8794d, 0xc79865, // 輪廓、木
  0x6e2c24, 0x8a3a2c, 0xb8543c, 0xd46b48,                    // 紅瓦
  0x383e50, 0x50566e, 0x6e748c, 0x9298a8,                    // 石板瓦
  0x88745e, 0xaa9676, 0xd6c4a0, 0xf0dfbd,                    // 灰泥
  0x494744, 0x706c66, 0x96928a, 0xbcb6a9,                    // 石
  0x92642c, 0xc79743, 0xf0d678, 0xffecaa,                    // 窗光
];

function nearest(r, g, b) {
  let distance = Infinity, best;
  for (const c of BUILDING_PALETTE) {
    const d = (r - (c >> 16)) ** 2 + (g - (c >> 8 & 255)) ** 2 + (b - (c & 255)) ** 2;
    if (d < distance) { distance = d; best = c; }
  }
  return best;
}

// 在內容輪廓找三個牆腳。左右各以斜向支撐線取最外且最低的點，避免把突出屋簷當牆腳。
function measure({ width, height, rgba }, flip) {
  let x0 = width, x1 = 0, y0 = height, bottom = -1, first, last;
  let left, right, min = Infinity, max = -Infinity;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + (flip ? width - 1 - x : x)) * 4;
    const r = rgba[i], g = rgba[i+1], b = rgba[i+2];
    if ((r > 150 && b > 150 && g < 110) || (Math.min(r,b) > g + 40 && Math.abs(r-b) < 80)) rgba[i+3] = 0;
    if (!rgba[i+3]) continue;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x+1); y0 = Math.min(y0, y);
    if (y !== bottom) { bottom = y; first = x; } last = x;
    if (2*x-y <= min) { min = 2*x-y; left = { x, y: y+1 }; }
    if (2*x+y >= max) { max = 2*x+y; right = { x: x+1, y: y+1 }; }
  }
  if (!left) throw new Error("去背後沒有建物");
  return { x0, x1, y0, left, right, fx: (first+last+1)/2, fy: bottom+1 };
}

// BOX 面積取樣。去背像素只計入覆蓋率，不污染邊色；輸出是全不透明或全透明。
function sample({ width, height, rgba }, x0, x1, y0, y1, flip) {
  let a = 0, r = 0, g = 0, b = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(height, y1); y++) {
    const dy = Math.min(y1, y+1) - Math.max(y0, y);
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(width, x1); x++) {
      const i = (y * width + (flip ? width-1-x : x))*4;
      const weight = dy * (Math.min(x1, x+1) - Math.max(x0, x)) * rgba[i+3]/255;
      a += weight; r += weight*rgba[i]; g += weight*rgba[i+1]; b += weight*rgba[i+2];
    }
  }
  return a >= (x1-x0)*(y1-y0)/2 ? nearest(r/a, g/a, b/a)*256+255 : 0;
}

export function buildingPng(png, w, h, flip = false) {
  if (![w,h].every(n => Number.isInteger(n) && n >= 1 && n <= 3)) throw new Error("占地各邊須為 1–3 格");
  const image = decodePng(png);
  const { x0, x1, y0, left, right, fx, fy } = measure(image, flip);
  const width = (w+h)*32, front = w*32;
  const leftRun = fx-left.x, rightRun = right.x-fx;
  if (leftRun <= 0 || rightRun <= 0) throw new Error("無法辨識前角兩側牆腳");
  // 分別把前角兩側映到 w:h，保留屋簷，整個剪影離左右圖邊至少 4 px。
  const fit = Math.min((front-4)*leftRun/((fx-x0)*front), (width-front-4)*rightRun/((x1-fx)*(width-front)));
  const sy = (width-8)/(x1-x0);
  const sides = [[leftRun, front, left], [rightRun, width-front, right]].map(([run, span, corner]) => ({
    sx: fit*span/run, span: fit*span, shift: sy*(fy-corner.y)-fit*span/2,
  }));
  // 以三個牆腳校正生成圖的底邊斜率。牆腳外（屋簷）只平移，不再增加剪切。
  const shiftAt = (side, dx) => side.shift * Math.min(1, Math.abs(dx)/side.span);
  const headroom = Math.ceil((fy-y0)*sy - Math.min(0, sides[0].shift, sides[1].shift));
  const height = Math.max(width/2, headroom);
  const rgba = Buffer.alloc(width*height*4);
  for (let x = 4; x < width-4; x++) {
    const dx = x-front, side = sides[dx < 0 ? 0 : 1];
    const u = fx + dx/side.sx, v = fx + (dx+1)/side.sx;
    const base = height + shiftAt(side, dx+0.5);
    for (let y = 0; y < height; y++) {
      const pixel = sample(image, u, v, fy+(y-base)/sy, fy+(y+1-base)/sy, flip);
      rgba.writeUInt32BE(pixel, (y*width+x)*4);
    }
  }
  return encodePng(width, height, rgba);
}

if (import.meta.main) {
  const [src, dest, w, h, flip, ...extra] = process.argv.slice(2);
  if (!h || (flip !== undefined && flip !== "--flip") || extra.length)
    throw new Error("用法：bun tools/pixel-art/building.js 原圖.png 輸出.png 寬格數 深格數 [--flip]");
  writeFileSync(dest, buildingPng(readFileSync(src), Number(w), Number(h), Boolean(flip)));
}
