// image() and svg() resolve from app home, not the module. Change directories
// when replacing a published asset: GPUI caches the contents by path.
const VERSION = 'v1';
export const noArt = () => null;

function stoneVariant(palette) {
  if (palette.appearance) return palette.appearance;
  // herdr.theme() exposes the active layout's hex colors even when the OS
  // appearance differs. Older hosts do not include an appearance token.
  const rgb = parseInt(palette.background.slice(1, 7), 16);
  return ((rgb >> 16) * 299 + ((rgb >> 8) & 255) * 587 + (rgb & 255) * 114) >= 128000 ? 'light' : 'dark';
}

// Snapshot the optional pack once at content load; renderers call the returned
// pure art(role, theme()) and omit the image element entirely on null.
export async function readArt(api, pack) {
  if (typeof pack !== 'string' || !pack || pack === '.' || pack === '..' || /[/\\\0]/.test(pack)) return noArt;
  const root = `mods/herdr-delve/art/${pack}/${VERSION}`;
  const dir = `${api.appHome()}/${root}`;
  let names;
  try {
    const entries = await api.readdir(dir, { withFileTypes: true });
    names = entries.filter(entry => !entry.isDirectory()).map(entry => entry.name);
  } catch (error) {
    // A custom app home can sit outside the read roots of QuickJS fs/promises.
    // Only use the release inventory for that case, never for a missing file.
    if (!String(error).includes('outside every granted read root')) return noArt;
    try { names = JSON.parse(await api.readTextFile(`${dir}/manifest.json`)); }
    catch { return noArt; }
    if (!Array.isArray(names)) return noArt;
  }
  const paths = new Map();
  for (const name of names) {
    const match = typeof name === 'string' && /^([^/\\\0]+)\.(png|svg)$/.exec(name);
    if (match) paths.set(match[1], `${root}/${name}`);
  }
  return (role, palette) => paths.get(role === 'stone' ? `stone-${stoneVariant(palette)}` : role) ?? null;
}

// GPUI sizes are logical pixels; avoid smooth resampling at fractional zoom.
export const rasterSize = (pixels, zoom) => pixels / zoom;
