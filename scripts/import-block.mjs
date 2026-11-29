#!/usr/bin/env node
// Builds src/game/data/queen-west.json: the playable streets from open data. Four rectangles: Queen St W from
// Bathurst to University (where Osgoode station is), downtown from John St to Yonge St, Queen down to Front (the
// streets above the PATH), Wolseley St from Bathurst to just past Ace Lane, and north of Queen from University to
// Bay up to City Hall (Nathan Phillips Square, see import-square.mjs).
//
//   Building footprints + heights: City of Toronto "3D Massing" (Open Government Licence – Toronto)
//     https://open.toronto.ca/dataset/3d-massing/  → 3DMassingShapefile_2025_WGS84.zip (unzip anywhere)
//   Streets, laneways, streetcar tracks: OpenStreetMap contributors (ODbL), via the Overpass API
//
// Usage: node scripts/import-block.mjs <path/to/3DMassingShapefile_2025_WGS84.shp> [osm-cache.json]
//
// Local frame: metres, origin at the Queen & Bathurst intersection, rotated so Queen St runs along +x (east).
// -z is north, matching the game's convention.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { open } from 'shapefile'

const [, , shpPath, osmCache = 'osm-queen-west.json'] = process.argv
if (!shpPath) {
  console.error('usage: node scripts/import-block.mjs <3DMassingShapefile_2025_WGS84.shp> [osm-cache.json]')
  process.exit(1)
}

// --- regions in the local frame ---
// playable (physics, nav, fading): the union of these
const REGIONS = [
  { minX: -40, maxX: 1500, minZ: -78, maxZ: 66 }, // Queen St W, Bathurst → University
  { minX: 1060, maxX: 2140, minZ: -78, maxZ: 745 }, // downtown, John → Yonge, Queen → Front
  { minX: -20, maxX: 120, minZ: -115, maxZ: -78 }, // up Bathurst to Wolseley St, east past Ace Lane (the cat's porch)
  { minX: 1430, maxX: 1830, minZ: -315, maxZ: -78 }, // north of Queen, University → Bay, up to Hagerman St behind City Hall
]
// drawn around the playable streets, no physics
const CONTEXTS = [
  { minX: -230, maxX: 1700, minZ: -240, maxZ: 230 },
  { minX: 900, maxX: 2330, minZ: -240, maxZ: 900 },
  { minX: 1330, maxX: 1930, minZ: -440, maxZ: -240 }, // behind City Hall, past the square's playable edge
]
const bboxOf = (rs) => ({
  minX: Math.min(...rs.map((r) => r.minX)),
  maxX: Math.max(...rs.map((r) => r.maxX)),
  minZ: Math.min(...rs.map((r) => r.minZ)),
  maxZ: Math.max(...rs.map((r) => r.maxZ)),
})
// downtown's blocks are offices and shops: no Victorian houses there (the game draws low side-street buildings
// elsewhere as bay-and-gable housing)
const DOWNTOWN = { minX: 900, maxX: 2330, minZ: 70, maxZ: 900 }
const CORE = bboxOf(REGIONS)
// the skyline and sky are laid out around the first two (the backdrop behind City Hall lies well inside their reach,
// and counting it would move the middle of everything 100 m north)
const CONTEXT = bboxOf(CONTEXTS.slice(0, 2))
// the middle of everything drawn: skyline distances are measured from here (and the far skyline is laid out around it)
const CENTRE = [(CONTEXT.minX + CONTEXT.maxX) / 2, (CONTEXT.minZ + CONTEXT.maxZ) / 2]
const SKYLINE_R = 3200 // tall buildings this far out become the skyline
const SKYLINE_MIN_H = 35
const OSM_BBOX = [43.6405, -79.4135, 43.6565, -79.372] // s, w, n, e

// --- OpenStreetMap ---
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
        })
        const t = await r.text()
        if (r.ok && t.startsWith('{')) return JSON.parse(t)
      } catch {
        /* try the next mirror */
      }
    }
    await new Promise((res) => setTimeout(res, 5000 * 2 ** attempt))
  }
  throw new Error('Overpass unavailable on every mirror')
}

let osm
if (existsSync(osmCache)) osm = JSON.parse(readFileSync(osmCache, 'utf8'))
else {
  const b = OSM_BBOX.join(',')
  osm = await overpass(`[out:json][timeout:90];(way["highway"](${b});way["railway"="tram"](${b});way["leisure"="park"](${b}););out body geom;`)
  writeFileSync(osmCache, JSON.stringify(osm))
}
const ways = osm.elements.filter((e) => e.type === 'way' && e.geometry)

// origin: the node Queen St W and Bathurst St share
const queen = ways.filter((w) => w.tags.name === 'Queen Street West' && w.tags.highway)
const bathurst = ways.filter((w) => w.tags.name === 'Bathurst Street' && w.tags.highway)
const qNodes = new Map()
for (const w of queen) w.nodes.forEach((n, i) => qNodes.set(n, w.geometry[i]))
let origin = null
for (const w of bathurst) for (const n of w.nodes) if (qNodes.has(n)) origin = qNodes.get(n)
if (!origin) throw new Error('no shared Queen/Bathurst node')
const LAT0 = origin.lat
const LON0 = origin.lon
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110574
const enu = (lon, lat) => [(lon - LON0) * KX, (lat - LAT0) * KY]

// Queen's bearing: least-squares line through its points within 600 m
const qp = queen.flatMap((w) => w.geometry.map((p) => enu(p.lon, p.lat))).filter(([x, y]) => Math.hypot(x, y) < 600)
const mx = qp.reduce((s, p) => s + p[0], 0) / qp.length
const my = qp.reduce((s, p) => s + p[1], 0) / qp.length
let sxx = 0
let sxy = 0
for (const [x, y] of qp) {
  sxx += (x - mx) ** 2
  sxy += (x - mx) * (y - my)
}
const ANGLE = Math.atan2(sxy, sxx) // radians north of east
const cosA = Math.cos(-ANGLE)
const sinA = Math.sin(-ANGLE)
const local = (lon, lat) => {
  const [e, n] = enu(lon, lat)
  const u = e * cosA - n * sinA
  const v = e * sinA + n * cosA
  return [+u.toFixed(2), +(-v).toFixed(2)] // x east-along-Queen, z = -north
}
const inRegion = (r, x, z, pad = 0) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad
const inAny = (rs, x, z, pad = 0) => rs.some((r) => inRegion(r, x, z, pad))

// --- City 3D Massing (Web Mercator metres) ---
const R = 6378137
const toLonLat = (x, y) => [(x / R) * (180 / Math.PI), (2 * Math.atan(Math.exp(y / R)) - Math.PI / 2) * (180 / Math.PI)]

function area(ring) {
  let a = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]
  return a / 2
}

/** Drop near-duplicate and nearly collinear vertices; returns counter-clockwise in x/z (viewed from above, -z north). */
function clean(ring) {
  let pts = ring.slice()
  if (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]) pts.pop()
  let changed = true
  while (changed && pts.length > 3) {
    changed = false
    for (let i = 0; i < pts.length && pts.length > 3; i++) {
      const a = pts[(i + pts.length - 1) % pts.length]
      const b = pts[i]
      const c = pts[(i + 1) % pts.length]
      const ab = Math.hypot(b[0] - a[0], b[1] - a[1])
      const cross = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]))
      const ac = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
      if (ab < 0.35 || cross / ac < 0.12) {
        pts.splice(i, 1)
        changed = true
        i--
      }
    }
  }
  if (area(pts) < 0) pts.reverse()
  return pts.map(([x, z]) => [+x.toFixed(1), +z.toFixed(1)])
}

const buildings = []
const context = []
const seenRings = new Set()
const skyline = []
const source = await open(shpPath)
for (;;) {
  const { done, value } = await source.read()
  if (done) break
  const p = value.properties
  const [cx, cz] = local(p.LONGITUDE, p.LATITUDE)
  const d = Math.hypot(cx - CENTRE[0], cz - CENTRE[1])
  const h = +(p.AVG_HEIGHT || 0).toFixed(1)
  if (h < 2) continue
  const near = inAny(CONTEXTS, cx, cz, 150)
  if (!near && !(d < SKYLINE_R && h >= SKYLINE_MIN_H)) continue
  const g = value.geometry
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates
  for (const poly of polys) {
    const ring = clean(poly[0].map(([x, y]) => local(...toLonLat(x, y))))
    if (ring.length < 3 || Math.abs(area(ring)) < 4) continue
    // playable if any of it is in the playable area (so a big block straddling the edge is solid where it's reachable)
    const inCore = ring.some(([x, z]) => inAny(REGIONS, x, z))
    const inCtx = !inCore && inAny(CONTEXTS, cx, cz)
    if (!inCore && !inCtx && !(d < SKYLINE_R && h >= SKYLINE_MIN_H)) continue
    // the massing data has some footprints twice: keep one
    const key = JSON.stringify(ring)
    if (seenRings.has(key)) continue
    seenRings.add(key)
    if (inCore) buildings.push({ h, poly: ring })
    else if (inCtx) context.push({ h, poly: ring })
    else {
      const xs = ring.map((q) => q[0])
      const zs = ring.map((q) => q[1])
      skyline.push({
        x: +((Math.min(...xs) + Math.max(...xs)) / 2).toFixed(1),
        z: +((Math.min(...zs) + Math.max(...zs)) / 2).toFixed(1),
        w: +(Math.max(...xs) - Math.min(...xs)).toFixed(1),
        d: +(Math.max(...zs) - Math.min(...zs)).toFixed(1),
        h,
      })
    }
  }
}

// --- streets ---
const WIDTH = { primary: 14, secondary: 13, tertiary: 10, residential: 7.5, unclassified: 7, living_street: 6, service: 4, pedestrian: 4 }
const roads = []
for (const w of ways) {
  const kind = w.tags.highway
  if (!WIDTH[kind] || w.tags.service === 'parking_aisle' || w.tags.area === 'yes') continue
  const line = w.geometry.map((q) => local(q.lon, q.lat))
  if (!line.some(([x, z]) => inAny(CONTEXTS, x, z, 20))) continue
  // wide avenues (University, Spadina) are wider than their class: use the lane count when OSM has it
  const lanes = +(w.tags.lanes ?? 0)
  const wid = lanes ? Math.max(WIDTH[kind], lanes * 3.2 + 1) : WIDTH[kind]
  // one-way streets (Richmond, Adelaide…): 1 = along the line's direction, -1 = against it
  const oneway = w.tags.oneway === 'yes' || w.tags.oneway === '1' ? 1 : w.tags.oneway === '-1' ? -1 : undefined
  roads.push({ kind, name: w.tags.name ?? null, w: +wid.toFixed(1), line, ...(oneway ? { oneway } : {}) })
}
const tracks = []
for (const w of ways) {
  if (w.tags.railway !== 'tram') continue
  const line = w.geometry.map((q) => local(q.lon, q.lat))
  if (line.some(([x, z]) => inAny(CONTEXTS, x, z, 20))) tracks.push(line)
}
const parks = []
for (const w of ways) {
  if (w.tags.leisure !== 'park' || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue
  const ring = clean(w.geometry.map((q) => local(q.lon, q.lat)))
  if (ring.length >= 3 && ring.some(([x, z]) => inAny(CONTEXTS, x, z))) parks.push({ name: w.tags.name ?? null, poly: ring })
}

// the CN Tower, as a landmark only (its true position in the local frame)
const cnTower = local(-79.387057, 43.642566)

const out = {
  source: {
    massing: 'City of Toronto, 3D Massing 2025 (Open Government Licence – Toronto)',
    osm: '© OpenStreetMap contributors (ODbL)',
    origin: { lat: LAT0, lon: LON0 },
    angleDeg: +((ANGLE * 180) / Math.PI).toFixed(2),
  },
  core: CORE,
  regions: REGIONS,
  downtown: DOWNTOWN,
  context: CONTEXT,
  centre: CENTRE,
  buildings,
  contextBuildings: context,
  skyline,
  roads,
  tracks,
  parks,
  landmarks: { cnTower },
}
writeFileSync(fileURLToPath(new URL('../src/game/data/queen-west.json', import.meta.url)), JSON.stringify(out))
console.log(
  `core ${buildings.length} · context ${context.length} · skyline ${skyline.length} · roads ${roads.length} · tracks ${tracks.length} · parks ${parks.length} · angle ${out.source.angleDeg}° · CN Tower at ${cnTower}`,
)
