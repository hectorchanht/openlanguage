// App icons (canon conv-686 / conv-687): one field colour to every edge, and a circle crop never touches
// the mark. Measured on the pixels of the committed files. Run: node --test test/icons.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { inflateSync } from 'node:zlib'
import { ICONS, draw, svg } from '../scripts/build-icons.mjs'

const read = f => readFileSync(new URL('../' + f, import.meta.url))
const icons = JSON.parse(read('site.webmanifest')).icons
const maskable = i => /maskable/.test(i.purpose || '')

// Opaque 8-bit RGB PNG as scripts/build-icons.mjs writes it (filter 0); alpha is a finding here.
function decode(buf, file) {
  assert.ok(buf[24] === 8 && buf[25] === 2, `${file} has an alpha channel or is not 8-bit RGB: a launcher paints its own colour in the clear parts`)
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20), idat = []
  for (let o = 8; o < buf.length; o += buf.readUInt32BE(o) + 12) {
    if (buf.toString('latin1', o + 4, o + 8) === 'IDAT') idat.push(buf.subarray(o + 8, o + 8 + buf.readUInt32BE(o)))
  }
  const raw = inflateSync(Buffer.concat(idat)), row = w * 3, rgb = Buffer.alloc(row * h)
  for (let y = 0; y < h; y++) {
    assert.equal(raw[y * (row + 1)], 0, `${file} was not written by scripts/build-icons.mjs`)
    raw.copy(rgb, y * row, y * (row + 1) + 1, (y + 1) * (row + 1))
  }
  return { w, h, rgb }
}

test('the manifest lists 192, 512 and a maskable icon in a file of its own', () => {
  const plain = icons.filter(i => !maskable(i))
  for (const s of ['192x192', '512x512']) assert.ok(plain.some(i => i.sizes === s), `no ${s} icon`)
  assert.ok(icons.some(maskable), 'no maskable icon')
  for (const i of icons.filter(maskable)) assert.ok(!plain.some(p => p.src === i.src), `${i.src} is also a regular icon`)
})

const published = JSON.parse(read('_routes.json')).exclude
for (const i of [...icons, { src: '/apple-touch-icon.png', sizes: '180x180' }]) {
  const file = i.src.slice(1), limit = maskable(i) ? 0.4 : 0.46
  test(`${file}: one field to the edge, mark inside the crop circle`, () => {
    assert.ok(published.includes(i.src), `${file} is not published (_routes.json)`)
    const { w, h, rgb } = decode(read(file), file)
    assert.equal(`${w}x${h}`, i.sizes)
    let reach = 0
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const o = (y * w + x) * 3, off = Math.max(...[0, 1, 2].map(c => Math.abs(rgb[o + c] - rgb[c])))
      if (!x || !y || x === w - 1 || y === h - 1) assert.equal(off, 0, `${file} has another colour at the edge (${x},${y})`)
      if (off > 24) reach = Math.max(reach, Math.hypot((x + 0.5) / w - 0.5, (y + 0.5) / h - 0.5))
    }
    assert.ok(reach > 0.25 && reach <= limit, `${file}: mark reaches ${(reach * 100).toFixed(1)}% from the centre, limit ${limit * 100}%`)
    const src = ICONS.find(s => s.file === file)
    assert.ok(src && draw(src).equals(rgb), `${file} differs from the generator: run node scripts/build-icons.mjs`)
  })
}

test('favicon.svg, favicon-32.png and favicon.ico are the same drawing', () => {
  assert.equal(read('favicon.svg').toString(), svg(), 'favicon.svg differs from the generator: run node scripts/build-icons.mjs')
  const small = draw({ size: 32, scale: 1 })
  assert.ok(decode(read('favicon-32.png'), 'favicon-32.png').rgb.equals(small), 'favicon-32.png differs from the generator')
  assert.ok(decode(read('favicon.ico').subarray(22), 'favicon.ico').rgb.equals(small), 'favicon.ico differs from the generator')
})
