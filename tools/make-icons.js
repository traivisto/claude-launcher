// Draws the app and tray icons: a rounded square with a ">" and a cursor line.
const fs = require('node:fs')
const path = require('node:path')
const zlib = require('node:zlib')

const OUT = path.join(__dirname, '..', 'assets')
const BACK = [60, 52, 137]
const FRONT = [255, 255, 255]

function distanceToLine(x, y, x1, y1, x2, y2) {
  const t = ((x - x1) * (x2 - x1) + (y - y1) * (y2 - y1)) / ((x2 - x1) ** 2 + (y2 - y1) ** 2)
  const c = Math.min(1, Math.max(0, t))
  return Math.hypot(x - x1 - c * (x2 - x1), y - y1 - c * (y2 - y1))
}

function colorAt(x, y) {
  const dx = Math.max(Math.abs(x - 0.5) - 0.28, 0)
  const dy = Math.max(Math.abs(y - 0.5) - 0.28, 0)
  if (Math.hypot(dx, dy) > 0.2) return null
  const mark = Math.min(
    distanceToLine(x, y, 0.28, 0.3, 0.48, 0.5),
    distanceToLine(x, y, 0.48, 0.5, 0.28, 0.7),
    distanceToLine(x, y, 0.55, 0.7, 0.74, 0.7)
  )
  return mark < 0.05 ? FRONT : BACK
}

function png(size) {
  const samples = 4
  const raw = Buffer.alloc(size * (size * 4 + 1))
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0]
      let hits = 0
      for (let i = 0; i < samples ** 2; i++) {
        const color = colorAt(
          (x + ((i % samples) + 0.5) / samples) / size,
          (y + (Math.floor(i / samples) + 0.5) / samples) / size
        )
        if (!color) continue
        hits++
        color.forEach((value, c) => (sum[c] += value))
      }
      const at = y * (size * 4 + 1) + 1 + x * 4
      if (hits) sum.forEach((value, c) => (raw[at + c] = Math.round(value / hits)))
      raw[at + 3] = Math.round((hits / samples ** 2) * 255)
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(zlib.crc32(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  header.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

function ico(sizes) {
  const images = sizes.map(png)
  const header = Buffer.alloc(6 + 16 * sizes.length)
  header.writeUInt16LE(1, 2)
  header.writeUInt16LE(sizes.length, 4)
  let offset = header.length
  images.forEach((image, i) => {
    const at = 6 + 16 * i
    header[at] = header[at + 1] = sizes[i] % 256
    header.writeUInt16LE(1, at + 4)
    header.writeUInt16LE(32, at + 6)
    header.writeUInt32LE(image.length, at + 8)
    header.writeUInt32LE(offset, at + 12)
    offset += image.length
  })
  return Buffer.concat([header, ...images])
}

function icns(images) {
  const entries = Object.entries(images).map(([type, size]) => {
    const image = png(size)
    const header = Buffer.alloc(8)
    header.write(type, 0, 'latin1')
    header.writeUInt32BE(image.length + 8, 4)
    return Buffer.concat([header, image])
  })
  const body = Buffer.concat(entries)
  const header = Buffer.alloc(8)
  header.write('icns', 0, 'latin1')
  header.writeUInt32BE(body.length + 8, 4)
  return Buffer.concat([header, body])
}

fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(path.join(OUT, 'icon.icns'), icns({ ic07: 128, ic08: 256, ic09: 512 }))
fs.writeFileSync(path.join(OUT, 'icon.png'), png(256))
fs.writeFileSync(path.join(OUT, 'icon.ico'), ico([16, 24, 32, 48, 256]))
fs.writeFileSync(path.join(OUT, 'tray.png'), png(16))
fs.writeFileSync(path.join(OUT, 'tray@2x.png'), png(32))
