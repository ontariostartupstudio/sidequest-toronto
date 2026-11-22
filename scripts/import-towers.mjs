#!/usr/bin/env node
// Builds src/game/data/towers.json: the named buildings over the first slice of the PATH (St Andrew to Union), from
// OpenStreetMap contributors (ODbL). The bake places each over the PATH walkway beneath it, for the junction signs
// and the "Where to?" list. Names are the buildings' own, in plain text (no logos).
//
// Usage: node scripts/import-towers.mjs [osm-cache.json]

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const [, , osmCache = 'osm-path-towers.json'] = process.argv
const BBOX = '43.6430,-79.3885,43.6495,-79.3770' // the same box as import-path.mjs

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
  const q = `[out:json][timeout:90];(way["building"]["name"](${BBOX});relation["building"]["name"](${BBOX}););out tags center;`
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const r = await fetch(ep, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'map-prototype/0.1' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(120_000),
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

// not a building anyone heads for: parts of a complex with no name of their own, structures, car parks, walkways
const SKIP = /^(north|south|east|west) tower$|^studio \d|^to |skywalk|impark|signal house|station d|^enwave$|^td$/i
/**
 * A complex's parts go by the complex's name: "Royal Bank Plaza North Tower", "Commerce Court East", "Metro Toronto
 * Convention Centre - North Building" (but "1 King West" and "TD North Tower" stay as they are).
 */
function complexName(name) {
  const m = /^(.* (?:Court|Plaza|Place|Centre|Square))(?: -)? (?:North|South|East|West)(?: Tower| Building)?$/.exec(name)
  return m ? m[1] : name
}
const seen = new Map()
for (const e of osm.elements) {
  const raw = e.tags?.name?.trim()
  const c = e.center
  if (!raw || !c || raw.length < 4 || SKIP.test(raw)) continue
  const name = complexName(raw)
  const [x, z] = local(c.lon, c.lat)
  // one entry per name: a complex mapped as several buildings sits in the middle of its parts
  const had = seen.get(name)
  if (had) had.parts.push([x, z])
  else seen.set(name, { name, parts: [[x, z]] })
}
const towers = [...seen.values()]
  .map(({ name, parts }) => ({
    name,
    x: +(parts.reduce((a, p) => a + p[0], 0) / parts.length).toFixed(1),
    z: +(parts.reduce((a, p) => a + p[1], 0) / parts.length).toFixed(1),
  }))
  .sort((a, b) => a.name.localeCompare(b.name))
writeFileSync(
  fileURLToPath(new URL('../src/game/data/towers.json', import.meta.url)),
  JSON.stringify({ source: '© OpenStreetMap contributors (ODbL)', towers }),
)
console.log(`${towers.length} named buildings: ${towers.map((t) => t.name).join(', ')}`)
