// v1 素材的占地寬、深與 PNG 原圖高度。圖寬與前角依 assets/README.md 換算。
const buildings = {
  house: [2, 1, 73],
  workshop: [2, 1, 66],
  lumberyard: [2, 2, 116],
  quarry: [2, 2, 99],
  market: [2, 2, 109],
  library: [2, 2, 111],
  mansion: [2, 2, 130],
  outpost: [1, 1, 89],
};

export const sprites = { ...buildings, cliff: [1, 1, 48], "town-center": [3, 3, 167] };
export const buildingSprite = (kind) => Object.hasOwn(buildings, kind) ? kind : "house";
