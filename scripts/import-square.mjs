#!/usr/bin/env node
// Builds src/game/data/square.json: Nathan Phillips Square, in front of City Hall. The square's paving and lawns,
// the pool that is a skating rink in winter, the three arches over it, and the benches.
//
//   OpenStreetMap contributors (ODbL), via the Overpass API
//
// Usage: node scripts/import-square.mjs [osm-cache.json]
// Run after import-block.mjs (it uses that file's frame). The download is cached, so re-runs are offline.

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const cache = process.argv[2] ?? 'osm-square.json'
const block = JSON.parse(readFileSync(fileURLToPath(new URL('../src/game/data/queen-west.json', import.meta.url)), 'utf8'))
const { lat: LAT0, lon: LON0 } = block.source.origin
const ANGLE = (block.source.angleDeg * Math.PI) / 180
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110574
const local = (lon, lat) => {
  const e = (lon - LON0) * KX
  const n = (lat - LAT0) * KY
  const c = Math.cos(-ANGLE)
  const s = Math.sin(-ANGLE)
  return [+(e * c - n * s).toFixed(2), +(-(e * s + n * c)).toFixed(2)]
}
const BBOX = '43.6510,-79.3872,43.6548,-79.3808'

async function overpass(query) {
  const eps = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.private.coffee/api/interpreter',
  ]
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const ep of eps) {
      try {
        const r = await fetch(ep, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'map-prototype/0.1' },
          body: 'data=' + encodeURIComponent(query),
          signal: AbortSignal.timeout(100_000),
        })
        const t = await r.text()
        if (r.ok && t.startsWith('{')) return JSON.parse(t)
      } catch {
        /* next mirror */
      }
    }
    await new Promise((res) => setTimeout(res, 5000 * 2 ** attempt))
  }
  throw new Error('Overpass unavailable on every mirror')
}

let osm
if (existsSync(cache)) osm = JSON.parse(readFileSync(cache, 'utf8'))
else {
  osm = await overpass(
    `[out:json][timeout:60];(way["place"="square"](${BBOX});way["landuse"="grass"](${BBOX});way["natural"="water"](${BBOX});way["man_made"="arch"](${BBOX});node["amenity"="bench"](${BBOX}););out body geom;`,
  )
  writeFileSync(cache, JSON.stringify(osm))
}

const ways = osm.elements.filter((e) => e.type === 'way' && e.geometry)
const ring = (w) => {
  const pts = w.geometry.map((p) => local(p.lon, p.lat))
  const [a, b] = [pts[0], pts[pts.length - 1]]
  if (a[0] === b[0] && a[1] === b[1]) pts.pop()
  return pts
}
const inside = (pt, poly) => {
  let c = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]
    const [xj, zj] = poly[j]
    if (zi > pt[1] !== zj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - zi)) / (zj - zi) + xi) c = !c
  }
  return c
}
const centre = (poly) => [poly.reduce((s, p) => s + p[0], 0) / poly.length, poly.reduce((s, p) => s + p[1], 0) / poly.length]

const sq = ways.find((w) => w.tags.place === 'square' && w.tags.name === 'Nathan Phillips Square')
if (!sq) throw new Error('Nathan Phillips Square is not in the download')
const plaza = ring(sq)
const inSquare = (poly) => inside(centre(poly), plaza)

// the pool that is the rink in winter (OSM tags it for hockey); the square's fountains are water too
const pools = ways.filter((w) => w.tags.natural === 'water' && w.tags.sport).map(ring).filter(inSquare)
if (pools.length !== 1) throw new Error(`expected one pool on the square, found ${pools.length}`)
const pool = pools[0]
const lawns = ways.filter((w) => w.tags.landuse === 'grass').map(ring).filter(inSquare)
// each arch is a line across the pool, foot to foot
const arches = ways
  .filter((w) => w.tags.man_made === 'arch')
  .map((w) => {
    const pts = w.geometry.map((p) => local(p.lon, p.lat))
    return [...pts[0], ...pts[pts.length - 1]]
  })
  .filter(([x0, z0, x1, z1]) => inside([(x0 + x1) / 2, (z0 + z1) / 2], plaza))
  .sort((a, b) => a[0] - b[0])

// benches stand in rows: each lies along the line to its nearest neighbour, facing away from the row's open side
// (towards the middle of the pool when it rings the pool, else towards the middle of the square)
const pts = osm.elements
  .filter((e) => e.type === 'node' && e.tags?.amenity === 'bench')
  .map((e) => ({ p: local(e.lon, e.lat), back: e.tags.backrest !== 'no' }))
  .filter((b) => inside(b.p, plaza))
const poolMid = centre(pool)
const plazaMid = centre(plaza)
const benches = pts.map((b, i) => {
  let best = null
  for (let j = 0; j < pts.length; j++) {
    if (j === i) continue
    const d = Math.hypot(pts[j].p[0] - b.p[0], pts[j].p[1] - b.p[1])
    if (d < 12 && (!best || d < best.d)) best = { d, q: pts[j].p }
  }
  // along the row (or east–west when it stands alone)
  const along = best ? Math.atan2(best.q[1] - b.p[1], best.q[0] - b.p[0]) : 0
  const to = Math.hypot(poolMid[0] - b.p[0], poolMid[1] - b.p[1]) < 40 ? poolMid : plazaMid
  let heading = along + Math.PI / 2
  if (Math.cos(heading) * (to[0] - b.p[0]) + Math.sin(heading) * (to[1] - b.p[1]) < 0) heading += Math.PI
  heading = Math.atan2(Math.sin(heading), Math.cos(heading))
  return { x: b.p[0], z: b.p[1], heading: +heading.toFixed(3), back: b.back }
})

const out = {
  source: { osm: '© OpenStreetMap contributors (ODbL)' },
  name: 'Nathan Phillips Square',
  plaza,
  lawns,
  pool,
  arches,
  benches,
}
writeFileSync(fileURLToPath(new URL('../src/game/data/square.json', import.meta.url)), JSON.stringify(out))
console.log(`square: plaza ${plaza.length} pts, ${lawns.length} lawns, pool ${pool.length} pts, ${arches.length} arches, ${benches.length} benches`)
