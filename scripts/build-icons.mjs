// Draws every icon file of this site from the one MARK below: node scripts/build-icons.mjs (no dependencies).
// The mark: two voices, one of them a song. 64-unit box, one field colour to every edge (canon conv-686).
// Launchers cut icons into a circle, so the maskable file has its own, smaller mark (conv-687;
// W3C maskable safe zone: a circle of 40% radius). A test redraws the files and fails on any difference.
import { writeFileSync } from 'node:fs'
import { deflateSync } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const FIELD = '#0d141e'
// Painted in order. f: colour; c: circle [x, y, r]; r: box [x, y, w, h, corner]; p: polygon; l: line through points, w wide, round ends.
const MARK = [
  {f: '#2f9c95', r: [8,13.4,34,28,9.6]},
  {f: '#2f9c95', p: [[15.2,38],[15.2,52.4],[29,40]]},
  {f: '#ffb020', r: [26.8,22.2,30.2,26,7.6]},
  {f: '#ffb020', p: [[38.4,47.5],[48.2,56.8],[48.2,47]]},
  {f: '#101114', c: [38.9,40,3.5]},
  {f: '#101114', l: [[41.5,39.6],[41.5,30]], w: 2},
  {f: '#101114', p: [[40.5,26.8],[49.4,30],[49.4,35],[40.5,31.8]]},
]
export const ICONS = [
  { file: 'apple-touch-icon.png', size: 180, scale: 0.97 },
  { file: 'icon-192.png', size: 192, scale: 0.97 },
  { file: 'icon-512.png', size: 512, scale: 0.97 },
  { file: 'icon-512-maskable.png', size: 512, scale: 0.83 },
  { file: 'favicon-32.png', size: 32, scale: 1 },
]

/** favicon.svg: the same mark as a vector. */
export const svg = () => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${FIELD}"/>` + MARK.map(({ f, c, r, p, l, w }) =>
  c ? `<circle cx="${c[0]}" cy="${c[1]}" r="${c[2]}" fill="${f}"/>`
  : r ? `<rect x="${r[0]}" y="${r[1]}" width="${r[2]}" height="${r[3]}" rx="${r[4]}" fill="${f}"/>`
  : p ? `<polygon points="${p.join(' ')}" fill="${f}"/>`
  : `<polyline points="${l.join(' ')}" fill="none" stroke="${f}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`).join('') + '</svg>\n'

const toLine = (x, y, [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}
function hit({ c, r, p, l, w }, x, y) {
  if (c) return Math.hypot(x - c[0], y - c[1]) <= c[2]
  if (r) {
    const [rx, ry, rw, rh, k] = r
    if (x < rx || y < ry || x > rx + rw || y > ry + rh) return false
    return Math.hypot(Math.max(rx + k - x, x - rx - rw + k, 0), Math.max(ry + k - y, y - ry - rh + k, 0)) <= k
  }
  if (p) {
    let inside = false
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[i], [bx, by] = p[j]
      if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) inside = !inside
    }
    return inside
  }
  for (let i = 1; i < l.length; i++) if (toLine(x, y, l[i - 1], l[i]) <= w / 2) return true
  return false
}
const rgbOf = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))
// The box round a shape: most samples miss most shapes.
function box({ c, r, p, l, w = 0 }) {
  if (c) return [c[0] - c[2], c[1] - c[2], c[0] + c[2], c[1] + c[2]]
  if (r) return [r[0], r[1], r[0] + r[2], r[1] + r[3]]
  const xs = (p || l).map(q => q[0]), ys = (p || l).map(q => q[1])
  return [Math.min(...xs) - w / 2, Math.min(...ys) - w / 2, Math.max(...xs) + w / 2, Math.max(...ys) + w / 2]
}
const PAINT = MARK.map(s => ({ ...s, rgb: rgbOf(s.f), box: box(s) })).reverse(), GROUND = rgbOf(FIELD)
const at = (x, y) => {
  for (const s of PAINT) if (x >= s.box[0] && y >= s.box[1] && x <= s.box[2] && y <= s.box[3] && hit(s, x, y)) return s.rgb
  return GROUND
}

const SUB = 6 // SUB x SUB samples per pixel, for smooth edges
export function draw({ size, scale }) {
  const rgb = Buffer.alloc(size * size * 3)
  const unit = (p, s) => (((p + (s + 0.5) / SUB) / size - 0.5) / scale + 0.5) * 64
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // A large icon's pixel is smaller than any detail: one colour in its corners is one colour in all of it.
    if (size > 100) {
      const e = SUB - 1, one = at(unit(x, 0), unit(y, 0))
      if (one === at(unit(x, e), unit(y, 0)) && one === at(unit(x, 0), unit(y, e)) && one === at(unit(x, e), unit(y, e))) {
        one.forEach((v, c) => { rgb[(y * size + x) * 3 + c] = v })
        continue
      }
    }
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
// favicon.ico: the 32px PNG in an ICO container.
function ico(image) {
  const head = Buffer.alloc(22)
  head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4); head[6] = 32; head[7] = 32
  head.writeUInt16LE(1, 10); head.writeUInt16LE(24, 12); head.writeUInt32LE(image.length, 14); head.writeUInt32LE(22, 18)
  return Buffer.concat([head, image])
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const write = (file, data) => { writeFileSync(new URL('../' + file, import.meta.url), data); console.log('wrote ' + file) }
  write('favicon.svg', svg())
  for (const i of ICONS) write(i.file, png(i.size, draw(i)))
  write('favicon.ico', ico(png(32, draw({ size: 32, scale: 1 }))))
}
