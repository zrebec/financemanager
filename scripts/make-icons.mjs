// Vygeneruje ikony appky do public/icons (10.1). Spúšťa sa ručne: node scripts/make-icons.mjs.
// Bez závislostí: tvar sa počíta, PNG sa zapíše cez node:zlib. Build ikony negeneruje.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const OUT = fileURLToPath(new URL('../public/icons/', import.meta.url));
// Farba značky: rovnaká ako --accent tmavej témy v src/app/style.css (#19cc19, 13.1 a 14).
const BRAND = [0x19, 0xcc, 0x19];
const WHITE = [0xff, 0xff, 0xff];
// Vyhladené hrany: každý pixel sa meria v mriežke GRID × GRID bodov.
const GRID = 4;
// Polomer rohu zaobleného štvorca a výška znaku, podiel šírky ikony.
const CORNER = 0.22;
const GLYPH = 0.56;
// Maskovateľnú ikonu systém oreže až na stredný kruh s priemerom 80 % šírky.
const SAFE_ZONE = 0.8;

// Znak eura v jednotkách svojej výšky so stredom v (0, 0): oblúk otvorený vpravo a dve čiarky.
const RING_X = 0.136;
const RING_OUTER = 0.5;
const RING_INNER = 0.37;
const RING_OPENING = 0.8; // polovica otvoru oblúka v radiánoch
const BAR_Y = 0.1;
const BAR_HALF = 0.045;
const BAR_LEFT = RING_X - 0.62;
const BAR_RIGHT = RING_X + 0.16;

const ICONS = [
  { file: 'favicon-32.png', size: 32, rounded: true, glyph: GLYPH },
  { file: 'icon-192.png', size: 192, rounded: true, glyph: GLYPH },
  { file: 'icon-512.png', size: 512, rounded: true, glyph: GLYPH },
  { file: 'icon-maskable-512.png', size: 512, rounded: false, glyph: GLYPH * SAFE_ZONE },
  { file: 'apple-touch-icon.png', size: 180, rounded: false, glyph: GLYPH },
];

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const COLOR_RGB = 2;
const COLOR_RGBA = 6;

function inEuro(u, v) {
  const dx = u - RING_X;
  const radius = Math.hypot(dx, v);
  const inRing = radius <= RING_OUTER && radius >= RING_INNER && Math.abs(Math.atan2(v, dx)) >= RING_OPENING;
  const inBar = u >= BAR_LEFT && u <= BAR_RIGHT && Math.abs(Math.abs(v) - BAR_Y) <= BAR_HALF;
  return inRing || inBar;
}

function inRoundedSquare(x, y) {
  const dx = Math.max(CORNER - x, 0, x - (1 - CORNER));
  const dy = Math.max(CORNER - y, 0, y - (1 - CORNER));
  return dx * dx + dy * dy <= CORNER * CORNER;
}

// Podiel bodov pixela, ktoré ležia v tvare; súradnice tvaru sú 0 až 1.
function coverage(size, px, py, inside) {
  let hits = 0;
  for (let j = 0; j < GRID; j += 1) {
    for (let i = 0; i < GRID; i += 1) {
      if (inside((px + (i + 0.5) / GRID) / size, (py + (j + 0.5) / GRID) / size)) hits += 1;
    }
  }
  return hits / (GRID * GRID);
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

// 8 bitov na kanál, bez prekladania; každý riadok začína filtrom 0.
function encodePng(size, channels, rows) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = channels === 4 ? COLOR_RGBA : COLOR_RGB;
  return Buffer.concat([
    PNG_SIGNATURE,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Zaoblená ikona má priehľadné rohy; ostatné majú farbu až po okraj a žiadnu priehľadnosť.
function renderIcon({ size, rounded, glyph }) {
  const channels = rounded ? 4 : 3;
  const mark = (x, y) => inEuro((x - 0.5) / glyph, (y - 0.5) / glyph);
  const rowLength = 1 + size * channels;
  const rows = Buffer.alloc(size * rowLength);
  for (let py = 0; py < size; py += 1) {
    for (let px = 0; px < size; px += 1) {
      const white = coverage(size, px, py, mark);
      const offset = py * rowLength + 1 + px * channels;
      for (let c = 0; c < 3; c += 1) rows[offset + c] = Math.round(BRAND[c] + (WHITE[c] - BRAND[c]) * white);
      if (rounded) rows[offset + 3] = Math.round(255 * coverage(size, px, py, inRoundedSquare));
    }
  }
  return encodePng(size, channels, rows);
}

mkdirSync(OUT, { recursive: true });
for (const icon of ICONS) writeFileSync(join(OUT, icon.file), renderIcon(icon));
