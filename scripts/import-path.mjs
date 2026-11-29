#!/usr/bin/env node
// Builds src/game/data/path.json: the PATH under the playable downtown streets (John St to Yonge St, Queen St to
// Union), from OpenStreetMap
// contributors (ODbL): underground walkways and rooms by level, the stairs between levels and up to the street, and
// the shops, cafés and food courts down there.
//
// Usage: node scripts/import-path.mjs [osm-cache.json] [streets-osm.json]
//   streets-osm.json: any Overpass dump with the named streets around (import-block's OSM cache works); exits up to
//   the street are named after the nearest one.
// Levels: -1 is the PATH concourse level, -2 the subway platforms and lower concourses (-0.5 ramps count as -1).

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [, , osmCache = 'osm-path-slice.json', streetsCache = 'osm-queen-west.json'] = process.argv
const BBOX = '43.6410,-79.3930,43.6540,-79.3740' // John & Queen → Yonge & Queen → Union
// the box is a lat/lon rectangle around the streets, which are turned 15.6° from north: keep only what's under them
// in the game's frame (John → Yonge, Queen → Front, Union south of Front east of University, and under Nathan Phillips
// Square to City Hall; not the aquarium's tunnels south-west of Front, nor the Eaton Centre north of Queen). Keep in
// step with import-towers.mjs KEEP and path.ts AREA, which builds the floors from it
const KEEP = [
  { minX: 1040, maxX: 2180, minZ: -100, maxZ: 700 },
  { minX: 1400, maxX: 2180, minZ: 700, maxZ: 920 },
  { minX: 1430, maxX: 1830, minZ: -315, maxZ: -100 }, // under Nathan Phillips Square to City Hall
]
const kept = (pts) => pts.some(([x, z]) => KEEP.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ))

const block = JSON.parse(readFileSync(fileURLToPath(new URL('../src/game/data/queen-west.json', import.meta.url)), 'utf8'))
const { lat: LAT0, lon: LON0 } = block.source.origin
const A = (block.source.angleDeg * Math.PI) / 180
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110574
const local = (lon, lat) => {
  const e = (lon - LON0) * KX
  const n = (lat - LAT0) * KY
  return [+(e * Math.cos(-A) - n * Math.sin(-A)).toFixed(1), +(-(e * Math.sin(-A) + n * Math.cos(-A))).toFixed(1)]
}

let osm
if (existsSync(osmCache)) osm = JSON.parse(readFileSync(osmCache, 'utf8'))
else {
  const q = `[out:json][timeout:150];(way["level"](${BBOX});way["railway"="platform"](${BBOX});node["level"](${BBOX});node["railway"="subway_entrance"](${BBOX});node["entrance"](${BBOX}););out tags geom;`
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const r = await fetch(ep, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'map-prototype/0.1' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(180_000),
      })
      const t = await r.text()
      if (r.ok && t.startsWith('{')) {
        osm = JSON.parse(t)
        writeFileSync(osmCache, t)
        break
      }
    } catch {
      /* next mirror */
    }
  }
  if (!osm) throw new Error('Overpass unavailable on every mirror')
}

/** Chains in the PATH that OSM doesn't tag with a brand (they get a generic name, like the street's). */
const CHAINS = new Set([
  'Amaya Express', 'Calii Love', 'Cinnaholic', 'Danier', 'Dave’s Hot Chicken', 'Freshwest', 'Freshwest Grill', 'Hazukido',
  'Kupfert & Kim', 'La Durée', 'Laser Clinics Canada', 'MAC', 'Mr Souvlaki', 'Mr. Souvlaki', 'Nine West', 'Nutrition House',
  'Paramount', 'Pilot Coffee Roasters', 'Pinkberry', 'Rocky Mountain Soap Co.', 'Sansotei Ramen', 'The Alley',
  'The Great American Backrub', 'The Great Canadian Bagel', "The Market by Longo's", 'Uncle Tetsu’s Japanese Cheesecake',
  'Umi Sushi Express', 'Z-Teca',
  // John → Yonge
  'Frank & Oak', 'FreshWest Grill', 'Pumpernickel’s', 'Print Three', "Shopsy's", 'Refuel Juicery',
])
const SHOP_WORDS = {
  clothes: 'Clothing', shoes: 'Shoes', jewelry: 'Jewellery', chemist: 'Pharmacy', cosmetics: 'Cosmetics', beauty: 'Beauty',
  hairdresser: 'Hair Salon', dry_cleaning: 'Dry Cleaning', florist: 'Flowers', newsagent: 'News', supermarket: 'Grocery',
  greengrocer: 'Grocery', bakery: 'Bakery', confectionery: 'Sweets', mobile_phone: 'Phones', optician: 'Optician',
  books: 'Books', gift: 'Gifts', convenience: 'Convenience', massage: 'Massage', nutrition_supplements: 'Nutrition',
  telecommunication: 'Phones', bag: 'Bags',
}
const CUISINE_WORDS = { burger: 'Burgers', sandwich: 'Sandwiches', chicken: 'Chicken', noodle: 'Noodles' }
const words = (v) => v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
/** What a chain sells, as its sign: the kind of shop, or the food's cuisine. */
const generic = (t, cat) => {
  if (cat === 'service') return t.amenity === 'bank' ? 'Bank' : 'Pharmacy'
  if (cat === 'shop') return SHOP_WORDS[t.shop] ?? (t.shop && t.shop !== 'yes' ? words(t.shop) : 'Shop')
  const cuisine = String(t.cuisine ?? '').split(';')[0]
  if (cat === 'cafe') return t.amenity === 'ice_cream' || /ice_cream|frozen_yogurt/.test(cuisine) ? 'Frozen Yogurt' : cuisine === 'bubble_tea' ? 'Bubble Tea' : 'Coffee'
  return cuisine ? (CUISINE_WORDS[cuisine] ?? words(cuisine)) : 'Food Counter'
}

/** The underground floor a single OSM level belongs to (null: street level or above). */
const floorOf = (v) => {
  const n = +v
  if (!Number.isFinite(n) || n >= 0) return null
  return n <= -1.5 ? -2 : -1
}
const levels = (t) => String(t.level ?? '').split(';').map((x) => x.trim()).filter(Boolean)

const corridors = []
const areas = []
const connectors = []
const shops = []
const platforms = []
for (const e of osm.elements) {
  const t = e.tags ?? {}
  if (!kept(e.type === 'way' ? (e.geometry ?? []).map((p) => local(p.lon, p.lat)) : [local(e.lon, e.lat)])) continue
  if (e.type === 'way' && t.railway === 'platform') {
    // subway platforms only (the GO / UP / VIA platforms at Union are above ground)
    if (t.subway !== 'yes' && t.level !== '-2') continue
    // a platform with no level isn't under the PATH (Osgoode's, under Queen & University)
    if (t.level == null) continue
    const f = floorOf(t.level ?? '-2')
    if (f !== -2) continue
    // its own level too: Union's Line 1 platforms (-3) lie beneath the subway concourse (-2), not in it
    platforms.push({ ring: e.geometry.map((p) => local(p.lon, p.lat)), level: +(t.level ?? -2) })
    continue
  }
  const lv = levels(t)
  if (e.type === 'way') {
    const line = e.geometry.map((p) => local(p.lon, p.lat))
    if (t.highway === 'steps' || t.highway === 'elevator' || t.conveying) {
      // stairs between two levels: each end is on one of them (OSM draws steps going up, so the first point is
      // the lower end; when they don't say, the order of the levels is used)
      if (lv.length === 1) {
        // a flight within one floor (between its -1 and -0.5 parts, say) is part of the walkway
        const f = floorOf(lv[0])
        if (f !== null) corridors.push({ floor: f, line, w: 3.5, name: null })
        continue
      }
      if (lv.length < 2) continue
      const nums = lv.map(Number).sort((a, b) => a - b)
      const lo = nums[0]
      const hi = nums[nums.length - 1]
      const up = t.incline === 'down' ? [line[line.length - 1], line[0]] : [line[0], line[line.length - 1]]
      const from = floorOf(lo)
      const to = hi >= 0 ? 0 : floorOf(hi)
      if (from === null || (to === 0 && hi > 0)) continue // stairs above the street
      // a few steps within one floor (a ramp between -1 and -0.5) are just part of the walkway
      if (from === to) corridors.push({ floor: from, line, w: 3.5, name: null })
      else connectors.push({ from: { at: up[0], floor: from }, to: { at: up[1], floor: to }, name: t.name ?? null })
      continue
    }
    if (lv.length !== 1) continue
    const f = floorOf(lv[0])
    if (f === null) continue
    const closed = line.length > 3 && line[0][0] === line[line.length - 1][0] && line[0][1] === line[line.length - 1][1]
    if (closed && (t.indoor === 'area' || t.indoor === 'room' || t.indoor === 'corridor' || t.area === 'yes' || t.highway === 'pedestrian'))
      areas.push({ floor: f, ring: line.slice(0, -1), name: t.name ?? null })
    else if (t.highway === 'footway' || t.highway === 'corridor' || t.indoor === 'corridor' || t.highway === 'pedestrian') {
      // PATH corridors are wide: the main route wider still, the narrow teamways narrower
      // place names only: the operator's name goes (no TTC branding, as on the platforms)
      const name = t.name ? t.name.replace(/^TTC Union$/, 'Union subway concourse') : null
      // (narrower mapped widths are side-by-side lanes of one corridor, or too tight to walk in a game: 3.5 m at least)
      const w = Math.max(3.5, +(t.width ?? 0) || (/Main Route|Concourse|Promenade/.test(name ?? '') ? 7 : /Teamway/.test(name ?? '') ? 4 : 5))
      corridors.push({ floor: f, line, w, name })
    }
    continue
  }
  if (e.type === 'node' && lv.length === 1) {
    const f = floorOf(lv[0])
    if (f === null) continue
    const name = t.name
    // an empty unit gets no sign
    if (!name || t.shop === 'vacant' || /^vacant$/i.test(name)) continue
    const at = local(e.lon, e.lat)
    if (t.shop || ['fast_food', 'cafe', 'restaurant', 'bar', 'pharmacy', 'bank', 'food_court', 'ice_cream'].includes(t.amenity)) {
      // same rules as the street (import-street-life.mjs): no adult, cannabis, vape or liquor shops, no transit
      // operators' names
      if (['cannabis', 'vape', 'e-cigarette', 'tobacco', 'alcohol', 'wine', 'adult', 'erotic'].includes(t.shop) || /cannabis|vape/i.test(name) || /^(GO Transit|TTC)$/.test(name)) continue
      const cat = ['fast_food', 'restaurant', 'food_court'].includes(t.amenity) ? 'food' : t.amenity === 'cafe' || t.amenity === 'ice_cream' ? 'cafe' : t.amenity === 'bank' || t.amenity === 'pharmacy' ? 'service' : 'shop'
      // chains are shown by what they sell, like on the street: tagged with a brand, or a chain OSM doesn't tag
      const chain = !!(t.brand || t['brand:wikidata']) || CHAINS.has(name)
      shops.push({ name: chain ? generic(t, cat) : name, cat, floor: f, x: at[0], z: at[1] })
    }
  }
}

// ---------- exits: named after the nearest street, one per stairway (several flights side by side are one exit) ----------
const SHORT = [[/ Street West$/, ' St W'], [/ Street East$/, ' St E'], [/ Street$/, ' St'], [/ Avenue$/, ' Ave'], [/ Boulevard$/, ' Blvd']]
const streets = []
if (existsSync(streetsCache)) {
  for (const e of JSON.parse(readFileSync(streetsCache, 'utf8')).elements) {
    const t = e.tags ?? {}
    if (e.type !== 'way' || !t.name || !['primary', 'secondary', 'tertiary', 'residential', 'unclassified'].includes(t.highway) || +(t.layer ?? 0) < 0) continue
    streets.push({ name: SHORT.reduce((n, [re, r]) => n.replace(re, r), t.name), line: e.geometry.map((p) => local(p.lon, p.lat)) })
  }
}
const segDist = (x, z, [ax, az], [bx, bz]) => {
  const dx = bx - ax
  const dz = bz - az
  const k = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)))
  return Math.hypot(x - ax - k * dx, z - az - k * dz)
}
const streetAt = ([x, z]) => {
  let best = null
  let bd = 45
  for (const s of streets) for (let i = 1; i < s.line.length; i++) {
    const d = segDist(x, z, s.line[i - 1], s.line[i])
    if (d < bd) [best, bd] = [s.name, d]
  }
  return best
}
const exits = []
for (const c of connectors.filter((c) => c.to.floor === 0)) {
  if (exits.some((e) => e.floor === c.from.floor && Math.hypot(e.at[0] - c.from.at[0], e.at[1] - c.from.at[1]) < 12)) continue
  exits.push({ floor: c.from.floor, at: c.from.at, top: c.to.at, name: (c.name && c.name !== 'PATH' ? c.name : null) ?? streetAt(c.to.at) })
}
const stairs = connectors.filter((c) => c.to.floor !== 0)
// where a concourse walkway ends on a lower-level one (or the other way round), there's a way between them that OSM
// tags on one level only (a few steps or a ramp drawn as part of one walkway): stairs there too. Only where one of
// them ends: two walkways sharing a point mid-way at different depths is more likely a mapping slip than a link
const ends = new Map()
for (const c of corridors)
  c.line.forEach(([x, z], i) => {
    const k = `${x},${z}`
    const e = ends.get(k) ?? { floors: new Set(), anEnd: false }
    e.floors.add(c.floor)
    if (i === 0 || i === c.line.length - 1) e.anEnd = true
    ends.set(k, e)
  })
for (const [k, { floors: fl, anEnd }] of ends) {
  if (!anEnd || !(fl.has(-1) && fl.has(-2))) continue
  const at = k.split(',').map(Number)
  if (stairs.some((s) => Math.hypot(s.from.at[0] - at[0], s.from.at[1] - at[1]) < 8)) continue
  stairs.push({ from: { at, floor: -2 }, to: { at, floor: -1 }, name: null })
}

const out = {
  source: '© OpenStreetMap contributors (ODbL)',
  corridors,
  areas,
  platforms,
  stairs,
  exits,
  shops,
}
writeFileSync(fileURLToPath(new URL('../src/game/data/path.json', import.meta.url)), JSON.stringify(out))
const by = (k) => (xs) => xs.reduce((a, x) => ((a[x[k]] = (a[x[k]] ?? 0) + 1), a), {})
console.log(
  `corridors ${JSON.stringify(by('floor')(corridors))} · areas ${JSON.stringify(by('floor')(areas))} · platforms ${platforms.length} · stairs ${stairs.length} · exits ${exits.length} (named ${exits.filter((e) => e.name).length}) · shops ${JSON.stringify(by('floor')(shops))}`,
)
