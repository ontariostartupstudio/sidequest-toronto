#!/usr/bin/env node
// Builds src/game/data/street-life.json: the real shops and street furniture of the playable block.
//
//   Shops, cafés, restaurants, hydrants, traffic signals, bike-share docks: OpenStreetMap contributors (ODbL)
//   Litter bins, transit shelters, bike rings, poster columns, newspaper boxes: City of Toronto "Street furniture"
//     datasets (Open Government Licence – Toronto), https://open.toronto.ca/
//
// Usage: node scripts/import-street-life.mjs [cache-dir]
// Downloads are cached in cache-dir (default: ./street-life-cache) so re-runs are offline.
//
// Signs show independent businesses by their real name. Chains get a plain description instead of their name
// (no brand names or logos in the game), and age-restricted shops (cannabis, vape, liquor, adult venues) are
// left as unlabelled shopfronts. Vacant units get a "For Lease" sign.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cache = process.argv[2] ?? 'street-life-cache'
mkdirSync(cache, { recursive: true })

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
// the playable area is the union of block.regions; block.core is their bounding box
const CORE = block.core
const inCore = ([x, z], pad = 0) => block.regions.some((r) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad)

async function cached(name, fetcher) {
  const f = join(cache, name)
  if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
  const data = await fetcher()
  writeFileSync(f, JSON.stringify(data))
  return data
}

// --- OpenStreetMap points of interest ---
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

// a lat/lon box around the core (the core is a rotated rectangle; filter exactly in the local frame below)
const corners = [
  [CORE.minX, CORE.minZ],
  [CORE.maxX, CORE.minZ],
  [CORE.maxX, CORE.maxZ],
  [CORE.minX, CORE.maxZ],
].map(([x, z]) => {
  const c = Math.cos(ANGLE)
  const s = Math.sin(ANGLE)
  const e = x * c - -z * s
  const n = x * s + -z * c
  return [LON0 + e / KX, LAT0 + n / KY]
})
const pad = 0.0005
const bb = [
  Math.min(...corners.map((c) => c[1])) - pad,
  Math.min(...corners.map((c) => c[0])) - pad,
  Math.max(...corners.map((c) => c[1])) + pad,
  Math.max(...corners.map((c) => c[0])) + pad,
].join(',')

const osm = await cached('osm-poi.json', () =>
  overpass(`[out:json][timeout:90];(
    nwr["shop"](${bb});nwr["amenity"](${bb});nwr["craft"](${bb});nwr["leisure"="fitness_centre"](${bb});
    node["highway"="traffic_signals"](${bb});node["emergency"="fire_hydrant"](${bb});
  );out center tags;`),
)

const SKIP_SHOP = new Set(['cannabis', 'headshop', 'magic_mushrooms', 'e-cigarette', 'vape', 'tobacco', 'alcohol', 'wine', 'erotic'])
// adult venues, and transit operators (no operator names in the game)
const SKIP_NAME = /sex|cabaret|via rail|\bttc\b|presto|go transit|up express|metrolinx/i
const AMENITY_SIGNS = new Set(['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'ice_cream', 'bank', 'pharmacy', 'food_court', 'events_venue', 'theatre', 'post_office', 'clinic', 'social_facility', 'community_centre', 'library'])
// chains OSM doesn't tag with a brand
const UNTAGGED_CHAINS = new Set([
  'CB2', 'Moscot', 'Paris Saint Germain', 'Knix', 'Club Med', 'Timbuk2', 'Icebreaker', 'Ollie Quinn', 'Reigning Champ',
  'Umbra', 'Clearly', 'Planta Queen', 'Big Way Hot Pot', 'Cotti Coffee', 'Atomy', 'QB House', 'Penguin Pickup',
  'Kinton Ramen', 'Getoutside Shoes',
  // downtown
  'MAC', 'Pret A Manger', 'Nine West', 'Danier', 'Laser Clinics Canada', 'Pinkberry', 'Rocky Mountain Soap Co.', 'Myodetox',
  'Myo Brookfield Place', "The Market by Longo's", 'The Great Canadian Bagel', "Druxy's Famous Deli", "Michel's Baguette",
  'Michel’s Bakery Café', 'Print Three', 'Freshwest', 'FreshWest Grill', 'Chop Steakhouse Bar', 'LOCAL Public Eatery Adelaide',
  "Hy's Steakhouse", 'Paramount', 'Z-Teca', 'Nutrition House', 'True North Mortgage', 'Momofuku', 'La Durée', 'Cafe Landwer',
  'Columbus Cafe & Co', 'Danish Pastry House', 'Chotto Matte', 'Calii Love', "Pumpernickel's", 'Kupfert & Kim',
  'Pizzeria Libretto', 'Mercatto Restaurant', 'Greenhouse', 'Fast Fresh Foods', 'Sultan’s Mediterranean Grill', 'Mr. Souvlaki',
  // downtown, John → Yonge
  'Amaya Express', 'Au Pain Doré', 'Burrito Boys', 'Columbus Café & Co', 'Copacabana', 'Craft Beer Market', 'Dave’s Hot Chicken',
  "Dave's Hot Chicken", "Dunn's Famous", 'Duke of Richmond', 'Elephant & Castle', 'Equinox', 'Frank & Oak', 'Freshwest Grill',
  'Gateway Newsstands', 'International News', 'Kwik Kopy Design and Print Centre', 'La Diperie', 'Mad Radish', 'Mado',
  'Mamma’s Pizza', 'Marlin Travel', 'Mr Souvlaki', 'O&B Canteen', 'Oxygen Yoga & Fitness', 'Pizzaiolo', 'Pumpernickel’s',
  'Rabba Marché', 'Sandro', 'Soup Nutsy', 'The Dapper Doughnut', 'The Fox & Fiddle', 'Tutti Frutti', 'Umi Sushi Express',
  'Industrial and Commercial Bank of China (Canada)', 'DUCA Credit Union',
])
// names that aren't a sign (placeholder text in the source data)
const NOT_A_NAME = new Set(['te koop'])
// typos in the source data
const FIX = { 'The Paddock Traven': 'The Paddock Tavern' }

/** What a sign for a chain says instead of its name. */
function generic(t) {
  const c = t.cuisine ?? ''
  if (t.amenity === 'fast_food') return c.includes('burger') ? 'Burgers' : c.includes('shawarma') || c.includes('middle') ? 'Shawarma' : 'Takeout'
  if (t.amenity === 'cafe') return 'Coffee'
  if (t.amenity === 'bank') return 'Bank'
  if (t.amenity === 'pharmacy') return 'Pharmacy'
  if (t.amenity === 'restaurant') return c.includes('steak') ? 'Steakhouse' : c.includes('burger') ? 'Burgers' : 'Restaurant'
  if (t.amenity === 'bar' || t.amenity === 'pub') return 'Bar'
  if (t.amenity === 'ice_cream') return 'Frozen Yogurt'
  const byShop = {
    supermarket: 'Grocery',
    department_store: 'Department Store',
    clothes: 'Clothing',
    second_hand: 'Thrift Store',
    bicycle: 'Bike Shop',
    nutrition_supplements: 'Vitamins',
    furniture: 'Furniture',
    convenience: 'Convenience',
    bakery: 'Bakery',
    deli: 'Deli',
    cosmetics: 'Cosmetics',
    beauty: 'Beauty',
    shoes: 'Shoes',
    copyshop: 'Print Shop',
    nutrition: 'Vitamins',
  }
  return byShop[t.shop] ?? null
}

/** Sign colour family. */
function category(t) {
  if (t.shop === 'vacant') return 'vacant'
  if (['restaurant', 'fast_food', 'food_court'].includes(t.amenity)) return 'food'
  if (['cafe', 'ice_cream'].includes(t.amenity)) return 'cafe'
  if (['bar', 'pub', 'events_venue', 'theatre'].includes(t.amenity)) return 'night'
  if (['bank', 'pharmacy', 'clinic', 'social_facility', 'post_office', 'community_centre', 'library'].includes(t.amenity)) return 'service'
  if (['greengrocer', 'supermarket', 'convenience', 'health_food', 'variety_store'].includes(t.shop)) return 'grocery'
  if (['clothes', 'jewelry', 'beauty', 'hairdresser', 'tailor', 'optician', 'bead', 'fabric', 'sewing'].includes(t.shop)) return 'style'
  return 'shop'
}

const shops = []
const furniture = []
for (const el of osm.elements) {
  const p = el.type === 'node' ? el : el.center
  if (!p) continue
  const at = local(p.lon, p.lat)
  if (!inCore(at, 4)) continue
  const t = el.tags ?? {}
  if (t.highway === 'traffic_signals') {
    furniture.push({ k: 'signal', x: at[0], z: at[1] })
    continue
  }
  if (t.emergency === 'fire_hydrant') {
    furniture.push({ k: 'hydrant', x: at[0], z: at[1] })
    continue
  }
  if (t.amenity === 'bicycle_rental') {
    furniture.push({ k: 'bikeshare', x: at[0], z: at[1] })
    continue
  }
  const isShop = !!t.shop || !!t.craft || t.leisure === 'fitness_centre' || AMENITY_SIGNS.has(t.amenity)
  if (!isShop || SKIP_SHOP.has(t.shop) || !t.name || SKIP_NAME.test(t.name) || NOT_A_NAME.has(t.name)) continue
  let name = FIX[t.name] ?? t.name
  if (t.shop === 'vacant') name = 'For Lease'
  else if (t.brand || t['brand:wikidata'] || UNTAGGED_CHAINS.has(t.name)) {
    name = generic(t)
    if (!name) continue
  }
  shops.push({ name, cat: category(t), x: at[0], z: at[1] })
}

// --- City of Toronto street furniture ---
const CKAN = 'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset'
const CITY = {
  bin: `${CKAN}/394435b5-e408-45f0-8ec7-43b14252d0a1/resource/faf7de61-da28-4270-9677-9f1495d58c2c/download/street-furniture-litter-receptacle-data-4326.geojson`,
  shelter: `${CKAN}/1db34737-ffad-489d-a590-9171d500d453/resource/e4bdd549-dc39-4a3e-85d9-fcac195b00d7/download/transit-shelter-data-4326.geojson`,
  ring: `${CKAN}/71e6c206-96e1-48f1-8f6f-0e804687e3be/resource/b0739c29-33f2-49bd-9dcf-406b71a0edb8/download/street-bicycle-parking-data-4326.geojson`,
  poster: `${CKAN}/ccfdb139-b54f-44f9-a1d7-2dde870baaaa/resource/8adeb133-0f6f-4734-9223-a0d5854f0ca4/download/poster-structure-data-4326.geojson`,
  newsbox: `${CKAN}/74f6369f-a987-4f83-bab1-df66bacc82d7/resource/767a0756-fea5-4f7b-8155-5abf24a4dbe7/download/publication-structure-data-4326.geojson`,
  bench: `${CKAN}/20e06199-c6a6-4846-9a0c-2b6375283a0c/resource/269cae59-3ff0-4f42-880c-2554e76a2e95/download/street-furniture-bench-data-4326.geojson`,
}
for (const [k, url] of Object.entries(CITY)) {
  const g = await cached(`city-${k}.geojson`, async () => {
    const r = await fetch(url)
    if (!r.ok) throw new Error(`${k}: HTTP ${r.status}`)
    return r.json()
  })
  for (const f of g.features) {
    let c = f.geometry?.coordinates
    if (!c) continue
    while (Array.isArray(c[0])) c = c[0]
    const at = local(c[0], c[1])
    if (inCore(at, 2)) furniture.push({ k, x: at[0], z: at[1] })
  }
}

shops.sort((a, b) => a.x - b.x)
const out = {
  source: {
    osm: '© OpenStreetMap contributors (ODbL)',
    city: 'City of Toronto, Street furniture datasets (Open Government Licence – Toronto)',
  },
  shops,
  furniture,
}
writeFileSync(fileURLToPath(new URL('../src/game/data/street-life.json', import.meta.url)), JSON.stringify(out))
const count = {}
for (const f of furniture) count[f.k] = (count[f.k] ?? 0) + 1
console.log(`shops ${shops.length} · ${Object.entries(count).map(([k, n]) => `${k} ${n}`).join(' · ')}`)
