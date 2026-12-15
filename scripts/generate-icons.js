import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

function crc32(buf) {
  let table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      if (c & 1) c = 0xedb88320 ^ (c >>> 1);
      else c = c >>> 1;
    }
    table[n] = c >>> 0;
  }
  let crc = 0 ^ -1;
  for (let i = 0; i < buf.length; i++) {
    crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
  }
  return (crc ^ -1) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type);
  const body = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crcBuf]);
}

function createPng(width, height, isMaskable = false) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type: RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const rawRows = [];
  const cx = width / 2;
  const cy = height / 2;
  const radius = width * (isMaskable ? 0.38 : 0.44);

  for (let y = 0; y < height; y++) {
    const row = Buffer.alloc(1 + width * 4);
    row[0] = 0; // Filter: None
    const ny = (y - cy) / cy;

    for (let x = 0; x < width; x++) {
      const nx = (x - cx) / cx;
      const d = Math.hypot(x - cx, y - cy);
      const off = 1 + x * 4;

      // Deep midnight indigo gradient background: #090e1d -> #1e1b4b
      let r = Math.round(9 + (y / height) * 21);
      let g = Math.round(14 + (y / height) * 13);
      let b = Math.round(29 + (y / height) * 46);
      let a = 255;

      // Stylized neon emblem ring
      const ringDist = Math.abs(d - radius);
      if (ringDist < width * 0.035) {
        // Cyan / Magenta neon glow
        const glowFactor = 1 - (ringDist / (width * 0.035));
        r = Math.round(r * (1 - glowFactor) + 34 * glowFactor);
        g = Math.round(g * (1 - glowFactor) + 211 * glowFactor);
        b = Math.round(b * (1 - glowFactor) + 238 * glowFactor);
      }

      // Stylized sports car silhouette / drift badge in center
      // Body hood & roof line
      const carW = width * (isMaskable ? 0.52 : 0.62);
      const carH = height * (isMaskable ? 0.24 : 0.28);
      const inCarBox = Math.abs(x - cx) < carW / 2 && Math.abs(y - (cy + height * 0.04)) < carH / 2;
      if (inCarBox) {
        const lx = (x - cx) / (carW / 2);
        const ly = (y - (cy + height * 0.04)) / (carH / 2);
        // Sleek aerodynamic coupe shape: ly between -0.8 and 0.8
        const roofPeak = -0.7 + Math.abs(lx) * 0.9;
        if (ly > roofPeak && ly < 0.8) {
          // Vibrant magenta / cyan sports coupe
          const isCabin = ly < -0.1 && Math.abs(lx) < 0.6;
          if (isCabin) {
            r = 15; g = 23; b = 42; // dark glass
          } else {
            // Neon pink / magenta car paint #ec4899 with cyan accents
            r = 236; g = 72; b = 153;
          }
        }
      }

      // Speed streaks & headlights
      if (Math.abs(y - (cy + height * 0.12)) < width * 0.016 && Math.abs(x - cx) < carW * 0.44) {
        // Cyan headlights
        r = 56; g = 189; b = 248;
      }

      row[off] = r;
      row[off + 1] = g;
      row[off + 2] = b;
      row[off + 3] = a;
    }
    rawRows.push(row);
  }

  const rawData = Buffer.concat(rawRows);
  const compressed = zlib.deflateSync(rawData);

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', compressed);
  const iendChunk = makeChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdrChunk, idatChunk, iendChunk]);
}

const outDir = path.resolve(process.cwd(), 'public');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

// Generate required PWA icons
fs.writeFileSync(path.join(outDir, 'pwa-192x192.png'), createPng(192, 192, false));
fs.writeFileSync(path.join(outDir, 'pwa-512x512.png'), createPng(512, 512, false));
fs.writeFileSync(path.join(outDir, 'pwa-maskable-512x512.png'), createPng(512, 512, true));
fs.writeFileSync(path.join(outDir, 'apple-touch-icon.png'), createPng(180, 180, false));

console.log('Successfully generated PWA PNG icons in public/');
