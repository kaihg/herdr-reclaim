import { rasterSize } from './theme-art.js';

// The host reports measured width in pixels; only convert to layout units after
// deciding the tile counts. The two edge rows may overlap under the opaque art.
export function sceneBandLayout(run, art, palette, narrow, widthPx, zoom) {
  const scene = art(`scene-${run ? run.area : 'camp'}`, palette);
  const stone = scene && art('stone', palette);
  if (!stone) return null;
  const units = Math.min(narrow ? 10 : 14, widthPx > 0 ? Math.floor(widthPx / 16) : Infinity);
  const heightPx = 9 * units, picturePx = 16 * units;
  return { scene, stone, height: rasterSize(heightPx, zoom), pictureWidth: rasterSize(picturePx, zoom),
    tile: rasterSize(64, zoom), rows: Math.ceil(heightPx / 64), columns: Math.ceil(Math.max(0, widthPx - picturePx) / 128) };
}
