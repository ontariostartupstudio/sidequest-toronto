#!/usr/bin/env node
// Builds src/game/data/stops.json: the real transit stops along the playable street and the routes that serve them,
// from the TTC's published GTFS ("TTC Routes and Schedules", City of Toronto open data, Open Government Licence –
// Toronto). Only positions, names and route numbers: the game's traffic is ambient, not run to the timetable.
//
// Usage: node scripts/import-transit-stops.mjs [cache-dir]   (downloads and unzips the ~29 MB GTFS once)

import { execFileSync } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const cache = process.argv[2] ?? 'transit-cache'
mkdirSync(cache, { recursive: true })
const URL_GTFS =
  'https://ckan0.cf.opendata.inter.prod-toronto.ca/dataset/7795b45e-e65a-4465-81fc-c36b9dfff169/resource/cfb6b2b8-6191-41e3-bda1-b175c51148cb/download/opendata_ttc_schedules.zip'
if (!existsSync(join(cache, 'stops.txt'))) {
  const zip = join(cache, 'gtfs.zip')
  if (!existsSync(zip)) {
    const r = await fetch(URL_GTFS)
    if (!r.ok) throw new Error(`GTFS download: HTTP ${r.status}`)
    writeFileSync(zip, Buffer.from(await r.arrayBuffer()))
  }
  execFileSync('unzip', ['-oq', zip, '-d', cache])
}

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
const { core } = block
const inCore = ([x, z]) => x > core.minX - 20 && x < core.maxX + 20 && z > core.minZ - 20 && z < core.maxZ + 20

const csv = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''))
const table = (f) => {
  const [h, ...rows] = readFileSync(join(cache, f), 'utf8').trim().split(/\r?\n/)
  const H = csv(h)
  return rows.map((l) => {
    const c = csv(l)
    return Object.fromEntries(H.map((k, i) => [k, c[i]]))
  })
}

const stops = new Map()
for (const s of table('stops.txt')) {
  const at = local(+s.stop_lon, +s.stop_lat)
  if (inCore(at)) stops.set(s.stop_id, { name: s.stop_name, x: at[0], z: at[1], routes: new Set() })
}
const routeName = new Map(table('routes.txt').map((r) => [r.route_id, { n: r.route_short_name, type: +r.route_type }]))
const tripRoute = new Map(table('trips.txt').map((t) => [t.trip_id, t.route_id]))

const rl = createInterface({ input: createReadStream(join(cache, 'stop_times.txt')) })
let H = null
for await (const l of rl) {
  if (!H) {
    H = csv(l)
    continue
  }
  const c = l.split(',')
  const s = stops.get(c[H.indexOf('stop_id')])
  if (!s) continue
  const r = routeName.get(tripRoute.get(c[H.indexOf('trip_id')]))
  // daytime streetcar routes only (5xx); night routes (3xx) and replacement buses share the same stops
  if (r && r.type === 0 && r.n.startsWith('5')) s.routes.add(r.n)
}

const out = [...stops.values()]
  .filter((s) => s.routes.size)
  .map((s) => ({ name: s.name, x: s.x, z: s.z, routes: [...s.routes].sort() }))
  .sort((a, b) => a.x - b.x)
writeFileSync(
  fileURLToPath(new URL('../src/game/data/stops.json', import.meta.url)),
  JSON.stringify({ source: 'TTC Routes and Schedules (GTFS), City of Toronto open data (Open Government Licence – Toronto)', stops: out }),
)
console.log(`${out.length} stops: ${out.map((s) => `${s.name} [${s.routes.join(',')}]`).join(' · ')}`)
