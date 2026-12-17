import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'assets', 'icons');

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buffer) {
  let c = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) c = CRC_TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crc]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function roundedRectSdf(px, py, x0, y0, x1, y1, r) {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const hx = (x1 - x0) / 2 - r;
  const hy = (y1 - y0) / 2 - r;
  const dx = Math.abs(px - cx) - hx;
  const dy = Math.abs(py - cy) - hy;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - r;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function sample(nx, ny) {
  // Background: rounded square with diagonal teal -> indigo gradient.
  const bg = roundedRectSdf(nx, ny, 0.02, 0.02, 0.98, 0.98, 0.22);
  if (bg > 0) return null;
  const t = Math.min(1, Math.max(0, (nx + ny) / 2));
  let r = mix(0, 99, t);
  let g = mix(196, 71, t);
  let b = mix(204, 255, t);
  let a = 1;

  // Three-page motif.
  const top = 0.235;
  const bottom = 0.765;
  const pages = [
    [0.185, 0.405],
    [0.43, 0.57],
    [0.655, 0.815],
  ];
  for (const [x0, x1] of pages) {
    const d = roundedRectSdf(nx, ny, x0, top, x1, bottom, 0.045);
    if (d < 0) {
      r = 255;
      g = 255;
      b = 255;
      a = 1;
    }
  }
  // Subtle bottom shade for small-size definition.
  const shade = Math.max(0, Math.min(1, (ny - 0.78) / 0.2));
  r *= 1 - shade * 0.14;
  g *= 1 - shade * 0.14;
  b *= 1 - shade * 0.14;
  return [r, g, b, a];
}

function render(size) {
  const out = Buffer.alloc(size * size * 4);
  const ss = 4;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let pr = 0;
      let pg = 0;
      let pb = 0;
      let pa = 0;
      for (let sy = 0; sy < ss; sy += 1) {
        for (let sx = 0; sx < ss; sx += 1) {
          const nx = (x + (sx + 0.5) / ss) / size;
          const ny = (y + (sy + 0.5) / ss) / size;
          const c = sample(nx, ny);
          if (c) {
            pr += c[0] * c[3];
            pg += c[1] * c[3];
            pb += c[2] * c[3];
            pa += c[3];
          }
        }
      }
      const idx = (y * size + x) * 4;
      if (pa > 0) {
        out[idx] = Math.round(pr / pa);
        out[idx + 1] = Math.round(pg / pa);
        out[idx + 2] = Math.round(pb / pa);
        out[idx + 3] = Math.round((pa / (ss * ss)) * 255);
      }
    }
  }
  return encodePng(size, size, out);
}

await fs.mkdir(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const png = render(size);
  await fs.writeFile(path.join(outDir, `icon${size}.png`), png);
  console.log(`icons/icon${size}.png (${png.length} bytes)`);
}
