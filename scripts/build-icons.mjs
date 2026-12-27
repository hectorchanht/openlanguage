// Draws the installable app icons: node scripts/build-icons.mjs (no dependencies).
// The mark is the one in favicon.svg (64-unit box: sun behind a horizon line), on one dark field to
// every edge. Launchers cut icons into a circle, so the maskable file has its own, smaller mark
// (W3C maskable safe zone: a circle of 40% radius). test/icons.test.mjs checks the result.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const FIELD = [10, 10, 11], SUN = [245, 200, 107], LINE = [245, 200, 107] // #0a0a0b, #f5c86b
export const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, scale: 1 },
  { file: 'icon-192.png', size: 192, scale: 1 },
  { file: 'icon-512.png', size: 512, scale: 1 },
  { file: 'icon-512-maskable.png', size: 512, scale: 0.9 },
]

// Colour at a point of the 64-unit box.
function at(x, y) {
  const dx = Math.max(11.5 - x, x - 52.5, 0)
  if (dx * dx + (y - 43.5) ** 2 <= 1.5 ** 2) return LINE
  return y < 42 && (x - 32) ** 2 + (y - 38) ** 2 <= 13 ** 2 ? SUN : FIELD
}

const SUB = 8 // SUB x SUB samples per pixel, for smooth edges
export function draw({ size, scale }) {
  const rgb = Buffer.alloc(size * size * 3)
  const unit = (p, s) => (((p + (s + 0.5) / SUB) / size - 0.5) / scale + 0.5) * 64
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const sum = [0, 0, 0]
    for (let j = 0; j < SUB; j++) for (let i = 0; i < SUB; i++) at(unit(x, i), unit(y, j)).forEach((v, c) => { sum[c] += v })
    sum.forEach((v, c) => { rgb[(y * size + x) * 3 + c] = Math.round(v / SUB ** 2) })
  }
  return rgb
}

function crc32(buf) {
  let c = ~0
  for (const b of buf) { c ^= b; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1 }
  return ~c >>> 0
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]), out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE(crc32(body), body.length + 4)
  return out
}
function png(size, rgb) {
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4)
  head[8] = 8; head[9] = 2 // 8-bit RGB, no alpha: nothing for a launcher to fill in
  const rows = Buffer.alloc(size * (size * 3 + 1)) // filter byte 0 per row
  for (let y = 0; y < size; y++) rgb.copy(rows, y * (size * 3 + 1) + 1, y * size * 3, (y + 1) * size * 3)
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) for (const i of ICONS) {
  writeFileSync(new URL('../' + i.file, import.meta.url), png(i.size, draw(i)))
  console.log('wrote ' + i.file)
}
