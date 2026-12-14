// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { must } from '../core/helpers';

// 14 (A8): zelená ikona a favicon. Farba sa číta z PNG, nie zo skriptu.

const ROOT = process.cwd();
const PUBLIC_DIR = join(ROOT, 'public');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface Png {
  w: number;
  h: number;
  colorType: number;
  at(x: number, y: number): [number, number, number, number];
}

function decodePng(file: string): Png {
  const buf = readFileSync(join(PUBLIC_DIR, file));
  expect(buf.subarray(0, 8).equals(PNG_SIGNATURE), `${file}: podpis PNG`).toBe(true);
  const w = buf.readUInt32BE(16);
  const h = buf.readUInt32BE(20);
  const bitDepth = buf.readUInt8(24);
  const colorType = buf.readUInt8(25);
  const interlace = buf.readUInt8(28);
  expect(bitDepth, `${file}: bitová hĺbka`).toBe(8);
  expect([2, 6], `${file}: typ farby ${colorType} nepodporuje dekodér testu`).toContain(colorType);
  expect(interlace, `${file}: prekladanie`).toBe(0);
  const idat: Buffer[] = [];
  for (let p = 8; p < buf.length; ) {
    const len = buf.readUInt32BE(p);
    const type = buf.toString('ascii', p + 4, p + 8);
    if (type === 'IDAT') idat.push(buf.subarray(p + 8, p + 8 + len));
    p += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = colorType === 6 ? 4 : 3;
  const stride = w * bpp;
  const out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)] ?? 0;
    const src = y * (stride + 1) + 1;
    for (let i = 0; i < stride; i++) {
      const x = raw[src + i] ?? 0;
      const a = i >= bpp ? (out[y * stride + i - bpp] ?? 0) : 0;
      const b = y > 0 ? (out[(y - 1) * stride + i] ?? 0) : 0;
      const c = y > 0 && i >= bpp ? (out[(y - 1) * stride + i - bpp] ?? 0) : 0;
      let v: number;
      switch (filter) {
        case 0: v = x; break;
        case 1: v = x + a; break;
        case 2: v = x + b; break;
        case 3: v = x + ((a + b) >> 1); break;
        case 4: {
          const pa = Math.abs(b - c);
          const pb = Math.abs(a - c);
          const pc = Math.abs(a + b - 2 * c);
          v = x + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c);
          break;
        }
        default: throw new Error(`${file}: neznámy filter ${filter}`);
      }
      out[y * stride + i] = v & 255;
    }
  }
  return {
    w,
    h,
    colorType,
    at: (x, y) => {
      const o = y * stride + x * bpp;
      return [out[o] ?? 0, out[o + 1] ?? 0, out[o + 2] ?? 0, colorType === 6 ? (out[o + 3] ?? 0) : 255];
    },
  };
}

const hex = ([r, g, b]: [number, number, number, number]): string =>
  '#' + [r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('');

const css = readFileSync(join(ROOT, 'src', 'app', 'style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const darkBlock = must(/:root\[data-theme=['"]dark['"]\]\s*\{([^}]*)\}/.exec(css))[1] ?? '';
const brand = must(/--accent\s*:\s*(#[0-9a-fA-F]{6})\s*;/.exec(darkBlock))[1]?.toLowerCase() ?? '';

interface IconSpec {
  file: string;
  size: number;
  alpha: boolean;
  rounded: boolean;
}

const ICONS: IconSpec[] = [
  { file: 'icons/favicon-32.png', size: 32, alpha: true, rounded: true },
  { file: 'icons/icon-192.png', size: 192, alpha: true, rounded: true },
  { file: 'icons/icon-512.png', size: 512, alpha: true, rounded: true },
  { file: 'icons/icon-maskable-512.png', size: 512, alpha: false, rounded: false },
  { file: 'icons/apple-touch-icon.png', size: 180, alpha: false, rounded: false },
];

describe('14 ikony: rozmery a typy', () => {
  it('farba značky z tmavej témy je platná zelená #19cc19', () => {
    expect(brand).toBe('#19cc19');
  });

  it.each(ICONS)('$file: $size × $size, alfa kanál: $alpha', ({ file, size, alpha }) => {
    expect(existsSync(join(PUBLIC_DIR, file))).toBe(true);
    const buf = readFileSync(join(PUBLIC_DIR, file));
    expect(buf.subarray(0, 8).equals(PNG_SIGNATURE)).toBe(true);
    expect(buf.readUInt32BE(16)).toBe(size);
    expect(buf.readUInt32BE(20)).toBe(size);
    const colorType = buf.readUInt8(25);
    if (alpha) expect(colorType).toBe(6);
    else expect([4, 6]).not.toContain(colorType);
  });
});

describe('14 ikony: farba podkladu a znak', () => {
  it.each(ICONS)('$file: podklad sa rovná --accent tmavej témy', ({ file }) => {
    const png = decodePng(file);
    const px = png.at(Math.floor(png.w / 2), Math.floor(png.h * 0.12));
    expect(hex(px)).toBe(brand);
    expect(px[3]).toBe(255);
  });

  it.each(ICONS)('$file: v strede je biely znak (#ffffff)', ({ file }) => {
    const png = decodePng(file);
    const from = Math.floor(png.w * 0.25);
    const to = Math.floor(png.w * 0.75);
    let white = 0;
    for (let y = from; y < to; y++) {
      for (let x = from; x < to; x++) {
        const px = png.at(x, y);
        if (hex(px) === '#ffffff' && px[3] === 255) white++;
      }
    }
    expect(white).toBeGreaterThan(0);
  });

  it.each(ICONS)('$file: rohový pixel zodpovedá druhu ikony', ({ file, rounded }) => {
    const png = decodePng(file);
    const corners = [png.at(0, 0), png.at(png.w - 1, 0), png.at(0, png.h - 1), png.at(png.w - 1, png.h - 1)];
    for (const px of corners) {
      if (rounded) expect(px[3]).toBe(0);
      else {
        expect(hex(px)).toBe(brand);
        expect(px[3]).toBe(255);
      }
    }
  });
});

describe('14 index.html a manifest', () => {
  const doc = new DOMParser().parseFromString(readFileSync(join(ROOT, 'index.html'), 'utf8'), 'text/html');
  const icons = [...doc.querySelectorAll('link[rel="icon"]')];

  it('presne dva <link rel="icon"> s atribútmi podľa 14.4, v tomto poradí', () => {
    expect(icons.map((l) => [l.getAttribute('type'), l.getAttribute('sizes'), l.getAttribute('href')])).toEqual([
      ['image/png', '32x32', './icons/favicon-32.png'],
      ['image/png', '192x192', './icons/icon-192.png'],
    ]);
  });

  it('oba sú pred apple-touch-icon', () => {
    const apple = must(doc.querySelector('link[rel="apple-touch-icon"]'));
    for (const l of icons) {
      expect(l.compareDocumentPosition(apple) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    }
  });

  it('odkazované súbory existujú', () => {
    for (const l of [...icons, must(doc.querySelector('link[rel="apple-touch-icon"]'))]) {
      const href = must(l.getAttribute('href')).replace(/^\.\//, '');
      expect(existsSync(join(PUBLIC_DIR, href)), href).toBe(true);
    }
  });

  it('manifest má nezmenené cesty ikon a neodkazuje na favicon', () => {
    const manifest = JSON.parse(readFileSync(join(PUBLIC_DIR, 'manifest.webmanifest'), 'utf8')) as {
      icons: Array<{ src: string; sizes: string; type: string; purpose: string }>;
    };
    expect(manifest.icons).toEqual([
      { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ]);
  });
});
