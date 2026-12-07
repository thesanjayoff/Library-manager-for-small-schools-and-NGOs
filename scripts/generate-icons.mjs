// Generates the PWA app icons as plain PNGs, pixel-by-pixel, with no image
// library and no network call — just Node's built-in zlib for PNG's deflate
// compression. Draws a simple open-book glyph on a solid background.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

function crc32(buf) {
  let c;
  const table = crc32.table ?? (crc32.table = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * Simple closed-book glyph: a plain rounded cover with a spine line down the
 * middle and a couple of "page" lines — legible even at 32px, unlike a more
 * detailed drawing would be.
 */
function isInsideBook(x, y, size) {
  const u = x / size;
  const v = y / size;
  const left = 0.22, right = 0.78, top = 0.2, bottom = 0.8;
  if (u < left || u > right || v < top || v > bottom) return false;
  // Rounded corners: cut the four corners with a small radius test.
  const radius = 0.05;
  const corners = [
    [left + radius, top + radius],
    [right - radius, top + radius],
    [left + radius, bottom - radius],
    [right - radius, bottom - radius],
  ];
  const inCornerBox =
    (u < left + radius && v < top + radius) ||
    (u > right - radius && v < top + radius) ||
    (u < left + radius && v > bottom - radius) ||
    (u > right - radius && v > bottom - radius);
  if (inCornerBox) {
    let nearestCorner = corners[0];
    let best = Infinity;
    for (const c of corners) {
      const d = (u - c[0]) ** 2 + (v - c[1]) ** 2;
      if (d < best) { best = d; nearestCorner = c; }
    }
    const dist = Math.sqrt((u - nearestCorner[0]) ** 2 + (v - nearestCorner[1]) ** 2);
    if (dist > radius) return false;
  }
  return true;
}

function isCutout(x, y, size) {
  const u = x / size;
  const v = y / size;
  // Spine line down the middle.
  if (Math.abs(u - 0.5) < 0.012 && v > 0.2 && v < 0.8) return true;
  // Two short "page" lines on each half, lower third of the cover.
  const lineY = [0.6, 0.68];
  for (const ly of lineY) {
    if (Math.abs(v - ly) < 0.015) {
      if ((u > 0.3 && u < 0.46) || (u > 0.54 && u < 0.7)) return true;
    }
  }
  return false;
}

function generatePng(size, { background, foreground, maskablePadding = 0 }) {
  const [br, bg, bb] = hexToRgb(background);
  const [fr, fg, fb] = hexToRgb(foreground);
  const rowBytes = size * 4;
  const raw = Buffer.alloc((rowBytes + 1) * size);

  for (let y = 0; y < size; y++) {
    raw[y * (rowBytes + 1)] = 0; // filter type: none
    for (let x = 0; x < size; x++) {
      const offset = y * (rowBytes + 1) + 1 + x * 4;
      const effSize = size * (1 - maskablePadding * 2);
      const ex = x - size * maskablePadding;
      const ey = y - size * maskablePadding;
      const inPadding = ex < 0 || ey < 0 || ex >= effSize || ey >= effSize;
      let r = br, g = bg, b = bb, a = 255;
      if (!inPadding) {
        if (isInsideBook(ex, ey, effSize) && !isCutout(ex, ey, effSize)) {
          r = fr; g = fg; b = fb;
        }
      }
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = deflateSync(raw);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([signature, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

const outDir = new URL('../app/public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const GREEN = '#0a5c36';
const WHITE = '#ffffff';

for (const size of [192, 512]) {
  writeFileSync(new URL(`icon-${size}.png`, outDir), generatePng(size, { background: GREEN, foreground: WHITE }));
}
// Maskable icons need safe-zone padding so Android's shape mask doesn't crop the glyph.
for (const size of [192, 512]) {
  writeFileSync(new URL(`icon-maskable-${size}.png`, outDir), generatePng(size, { background: GREEN, foreground: WHITE, maskablePadding: 0.1 }));
}
writeFileSync(new URL('favicon-32.png', outDir), generatePng(32, { background: GREEN, foreground: WHITE }));
writeFileSync(new URL('apple-touch-icon.png', outDir), generatePng(180, { background: GREEN, foreground: WHITE }));

console.log('Generated icons in', outDir.pathname);
