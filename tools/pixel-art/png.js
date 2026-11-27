import { crc32, deflateSync, inflateSync } from "node:zlib";

function chunk(type, bytes) {
  const out = Buffer.alloc(12 + bytes.length);
  out.writeUInt32BE(bytes.length);
  out.write(type, 4, 4, "ascii");
  bytes.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, -4)), out.length - 4);
  return out;
}

// PNG RGBA8，無交錯；每列的 filter byte 為 0，不寫時間或其他可變 metadata。
export function encodePng(width, height, rgba) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    rgba.copy(rows, (stride + 1) * y + 1, stride * y, stride * (y + 1));
  }
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", header),
    chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}

function paeth(a, b, c) {
  const p = a + b - c;
  const da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
  return da <= db && da <= dc ? a : db <= dc ? b : c;
}

// 只接受生成器的非交錯 RGB8 / RGBA8。IDAT 可跨 chunk，濾鏡依列選擇。
export function decodePng(png) {
  if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("輸入不是 PNG");
  const width = png.readUInt32BE(16), height = png.readUInt32BE(20);
  const channels = png[25] === 2 ? 3 : png[25] === 6 ? 4 : 0;
  if (png.toString("ascii", 12, 16) !== "IHDR" || png.readUInt32BE(8) !== 13 ||
      !width || !height || width * height > 16_777_216 || !channels || png[24] !== 8 ||
      png[26] || png[27] || png[28]) throw new Error("需要非交錯 RGB8 或 RGBA8 PNG（上限 16 MP）");
  const parts = [];
  let ended = false;
  for (let i = 8; i < png.length;) {
    const end = i + 8 + png.readUInt32BE(i);
    if (end + 4 > png.length || crc32(png.subarray(i + 4, end)) !== png.readUInt32BE(end))
      throw new Error("PNG chunk 損毀");
    const type = png.toString("ascii", i + 4, i + 8);
    if (type === "IDAT") parts.push(png.subarray(i + 8, end));
    if (type === "tRNS") throw new Error("請將透明色輸入轉成 RGBA8");
    if (type === "IEND") { ended = true; break; }
    i = end + 4;
  }
  if (!ended || !parts.length) throw new Error("PNG 不完整");
  const stride = width * channels, size = (stride + 1) * height;
  const rows = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
  if (rows.length !== size) throw new Error("PNG 列長錯誤");
  const rgba = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y++) {
    const start = y * (stride + 1) + 1, filter = rows[start - 1];
    if (filter > 4) throw new Error(`未知 PNG filter ${filter}`);
    for (let j = 0; j < stride; j++) {
      const i = start + j;
      const a = j >= channels ? rows[i - channels] : 0;
      const b = y ? rows[i - stride - 1] : 0;
      const c = y && j >= channels ? rows[i - stride - 1 - channels] : 0;
      rows[i] += filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth(a,b,c) : 0;
    }
    if (channels === 4) rows.copy(rgba, y * width * 4, start, start + stride);
    else for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4, src = start + x * 3;
      rgba[i] = rows[src]; rgba[i+1] = rows[src+1]; rgba[i+2] = rows[src+2]; rgba[i+3] = 255;
    }
  }
  return { width, height, rgba };
}
