// Значок сайта: бордовый квадрат с белой монограммой.
//
// Зачем переделан. Прежний значок был почти целиком светлый — я измерил
// его на сайте: 77 % ярких точек и ни одной тёмной. На белой полосе
// вкладок такой значок сливается с фоном, и человек не находит нашу
// вкладку среди двадцати других. Отсюда «какая-то белая ерунда на вкладке».
//
// Теперь наоборот: заливка цветом бренда, монограмма белая. Значок узнаётся
// на светлой полосе вкладок и на тёмной, и это единственное место, где
// бордовый работает не как «нажми», а как «это мы».
//
// Запуск: node scripts/make-icons.mjs

import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const BRAND = [0x9f, 0x23, 0x2d];
const WHITE = [0xff, 0xff, 0xff];

/**
 * Монограмма «M» в координатах 100×100 — тремя штрихами, как в логотипе:
 * две ножки и галка между ними. Рисуем полигонами, чтобы не тащить шрифт
 * ради одной буквы.
 */
const GLYPH = [
  // левая ножка
  [[26, 70], [26, 30], [36, 30], [36, 70]],
  // правая ножка
  [[64, 70], [64, 30], [74, 30], [74, 70]],
  // галка между ними
  [[26, 30], [36, 30], [50, 52], [64, 30], [74, 30], [50, 68]],
];

const SUPERSAMPLE = 4;
/** Радиус скругления квадрата в тех же координатах. */
const RADIUS = 22;

function inPolygon(poly, px, py) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Скруглённый квадрат 0..100 — чтобы значок не выглядел вырезанным ножом. */
function inSquare(px, py) {
  const r = RADIUS;
  const cx = Math.min(Math.max(px, r), 100 - r);
  const cy = Math.min(Math.max(py, r), 100 - r);
  return Math.hypot(px - cx, py - cy) <= r + 0.001;
}

function render(side) {
  const rgba = Buffer.alloc(side * side * 4);

  for (let y = 0; y < side; y++) {
    for (let x = 0; x < side; x++) {
      let bg = 0;
      let glyph = 0;

      for (let sy = 0; sy < SUPERSAMPLE; sy++) {
        for (let sx = 0; sx < SUPERSAMPLE; sx++) {
          const px = ((x + (sx + 0.5) / SUPERSAMPLE) / side) * 100;
          const py = ((y + (sy + 0.5) / SUPERSAMPLE) / side) * 100;

          if (!inSquare(px, py)) continue;
          bg++;
          if (GLYPH.some((poly) => inPolygon(poly, px, py))) glyph++;
        }
      }

      const total = SUPERSAMPLE * SUPERSAMPLE;
      if (bg === 0) continue;

      const k = glyph / bg;
      const color = [0, 1, 2].map((c) => Math.round(WHITE[c] * k + BRAND[c] * (1 - k)));
      const at = (y * side + x) * 4;
      rgba[at] = color[0];
      rgba[at + 1] = color[1];
      rgba[at + 2] = color[2];
      rgba[at + 3] = Math.round((bg / total) * 255);
    }
  }

  return { side, rgba };
}

// ——— PNG вручную, без зависимостей (тот же приём, что в make-cursors) ———
function crc32(buf) {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, 'ascii'), data])), 0);
  return Buffer.concat([head, data, crc]);
}

function toPng({ side, rgba }) {
  const raw = Buffer.alloc(side * (side * 4 + 1));
  for (let y = 0; y < side; y++) {
    raw[y * (side * 4 + 1)] = 0;
    rgba.copy(raw, y * (side * 4 + 1) + 1, y * side * 4, (y + 1) * side * 4);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(side, 0);
  ihdr.writeUInt32BE(side, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [file, side] of [
  ['public/favicon-32.png', 32],
  ['public/favicon-64.png', 64],
  ['public/favicon-180.png', 180],
  ['public/apple-touch-icon.png', 180],
]) {
  writeFileSync(file, toPng(render(side)));
  console.log(file);
}
