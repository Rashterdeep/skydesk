// Pure Node.js PNG generator for assets/icon.png (256x256 RGBA glowing SkyDesk orb).
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const SIZE = 256;

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function clamp(v) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

function roundedMask(x, y, size, radius) {
  const qx = Math.max(radius - x, x - (size - 1 - radius), 0);
  const qy = Math.max(radius - y, y - (size - 1 - radius), 0);
  return Math.hypot(qx, qy) <= radius;
}

const raw = Buffer.alloc(SIZE * (1 + SIZE * 4));
const cx = SIZE / 2;
const cy = SIZE / 2;

for (let y = 0; y < SIZE; y++) {
  const row = y * (1 + SIZE * 4);
  raw[row] = 0; // filter none
  for (let x = 0; x < SIZE; x++) {
    const idx = row + 1 + x * 4;
    if (!roundedMask(x, y, SIZE, 56)) {
      raw[idx] = 0;
      raw[idx + 1] = 0;
      raw[idx + 2] = 0;
      raw[idx + 3] = 0;
      continue;
    }

    const d = Math.hypot(x - cx, y - cy);
    const bgT = Math.min(1, d / (SIZE * 0.7));
    let r = 24 * (1 - bgT) + 9 * bgT;
    let g = 28 * (1 - bgT) + 13 * bgT;
    let b = 66 * (1 - bgT) + 26 * bgT;

    // Soft outer halo
    if (d < 104) {
      const halo = Math.pow(1 - d / 104, 2) * 0.45;
      r = r * (1 - halo) + 56 * halo;
      g = g * (1 - halo) + 189 * halo;
      b = b * (1 - halo) + 248 * halo;
    }

    // Core orb sphere with top-left highlight
    const orbR = 68;
    if (d <= orbR) {
      const specD = Math.hypot(x - (cx - 20), y - (cy - 22)) / (orbR * 1.45);
      const t = Math.min(1, specD);
      let or = 224 * (1 - t) + 79 * t;
      let og = 242 * (1 - t) + 70 * t;
      let ob = 254 * (1 - t) + 229 * t;
      if (t < 0.35) {
        const s = 1 - t / 0.35;
        or = or * (1 - s * 0.5) + 255 * s * 0.5;
        og = og * (1 - s * 0.5) + 255 * s * 0.5;
        ob = ob * (1 - s * 0.5) + 255 * s * 0.5;
      }
      const edge = Math.min(1, (orbR - d) / 2.2);
      r = r * (1 - edge) + or * edge;
      g = g * (1 - edge) + og * edge;
      b = b * (1 - edge) + ob * edge;
    }

    raw[idx] = clamp(r);
    raw[idx + 1] = clamp(g);
    raw[idx + 2] = clamp(b);
    raw[idx + 3] = 255;
  }
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", zlib.deflateSync(raw)),
  chunk("IEND", Buffer.alloc(0)),
]);

const outPath = path.join(__dirname, "..", "assets", "icon.png");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, png);
console.log(`Generated ${outPath} (${png.length} bytes)`);
