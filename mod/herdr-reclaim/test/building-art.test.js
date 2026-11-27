import { expect, test } from "bun:test";
import { buildingPng, BUILDING_PALETTE } from "../../../tools/pixel-art/building.js";
import { decodePng, encodePng } from "../../../tools/pixel-art/png.js";

// 三倍尺寸、不對稱留白。後牆上方是屋頂，前角兩側牆腳斜率刻意不是 1/2。
function synthetic(w, h, { mirror = false, pad = 5, noise = true } = {}) {
  const scale = 3, span = (w+h)*32, rise = span/2+24;
  const width = span*scale+pad+17, height = rise*scale+29;
  const rgba = Buffer.alloc(width*height*4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = (x-pad+0.5)/scale, v = (y-9+0.5)/scale, dx = u-w*32;
    const n = noise ? ((x+2*y)%7)-3 : 0;
    const top = Math.abs(dx)/5, base = rise - Math.abs(dx)*(dx < 0 ? 0.35 : 0.62);
    let c = noise && (x+y)%2 ? 0xf818f4 : 0xff00ff;
    if (u >= 0 && u < span && v >= top && v < base) {
      c = (v < top+6 ? 0xb8543c : dx < 0 ? 0xd6c4a0 : 0xaa9676) + n*0x010101;
    } else if (noise && u >= 0 && u < span && v >= top-1 && v < top) c = 0x932b89; // 暗紫溢色
    const offset = (y*width+(mirror ? width-1-x : x))*4;
    rgba.writeUInt32BE(c*256+255, offset);
  }
  return encodePng(width,height,rgba);
}

const pixel = ({ width, rgba }, x, y) => rgba.readUInt32BE((y*width+x)*4);

test("去背、限色與重現", () => {
  const input = synthetic(2,1), output = buildingPng(input,2,1);
  expect(output.equals(buildingPng(input,2,1))).toBe(true);
  const clean = decodePng(buildingPng(synthetic(2,1,{ noise:false }),2,1));
  const img = decodePng(output), opaque = new Set();
  expect(img.height).toBe(clean.height);
  for (let i = 0; i < img.rgba.length; i+=4) {
    const value = img.rgba.readUInt32BE(i);
    // 壓縮雜訊不能把背景或輪廓邊的洋紅溢色留下來。
    expect(value & 255).toBe(clean.rgba[i+3]);
    if (value) { expect(value & 255).toBe(255); opaque.add(value >>> 8); }
  }
  expect([...opaque].every(c => BUILDING_PALETTE.includes(c))).toBe(true);
  expect(opaque.has(0xb8543c)).toBe(true);
  expect(pixel(img,16,img.height-29)).toBe(0xd6c4a0ff);
  expect(pixel(img,80,img.height-11)).toBe(0xaa9676ff);
  expect(pixel(img,0,0)).toBe(0);
});

test("占地尺寸與三角定位", () => {
  for (const [w,h] of [[1,1],[2,1],[2,2],[3,3]]) {
    const img = decodePng(buildingPng(synthetic(w,h),w,h));
    expect(img.width).toBe((w+h)*32);
    expect(img.height).toBeGreaterThan((w+h)*16); // 合成屋頂高於菱形後角
    const front = w*32, bottom = img.height-1;
    const foot = x => { let y = bottom; while (y >= 0 && !pixel(img,x,y)) y--; return y; };
    expect(foot(front)).toBe(bottom);
    expect(foot(front-1)).toBe(bottom);
    // 側牆離前角的距離由占地決定（短邊扣 4px），不是取畫布中央。
    const inset = w === h ? 4 : 8;
    for (const x of [inset+1,img.width-6]) {
      expect(Math.abs(foot(x) - (bottom-Math.abs(x+0.5-front)/2))).toBeLessThanOrEqual(1);
    }
    for (const x of [0,3,img.width-4,img.width-1]) expect(foot(x)).toBe(-1);
  }
});

test("翻轉與裁邊", () => {
  const expected = buildingPng(synthetic(2,1,{noise:false}),2,1);
  const mirrored = synthetic(2,1,{mirror:true,pad:27,noise:false});
  expect(buildingPng(mirrored,2,1,true).equals(expected)).toBe(true);
  expect(buildingPng(mirrored,2,1,false).equals(expected)).toBe(false);
});
