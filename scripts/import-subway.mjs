#!/usr/bin/env node
// Builds src/game/data/subway.json: Osgoode station (Line 1) at Queen & University, and the departure times at
// St Andrew, the next station south (its platform comes from path.json).
//
//   Entrances, platform outline and the two tracks: OpenStreetMap contributors (ODbL), via Overpass
//   Departure times and the stations either way along the line: TTC Routes and Schedules (GTFS), City of Toronto open
//   data (Open Government Licence – Toronto)
//
// Usage: node scripts/import-subway.mjs <gtfs-dir (unzipped)> [osm-cache.json]

import { createReadStream, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'

const [, , gtfs, osmCache = 'osm-subway.json'] = process.argv
if (!gtfs) {
  console.error('usage: node scripts/import-subway.mjs <gtfs-dir> [osm-cache.json]')
  process.exit(1)
}

const block = JSON.parse(readFileSync(fileURLToPath(new URL('../src/game/data/queen-west.json', import.meta.url)), 'utf8'))
const { lat: LAT0, lon: LON0 } = block.source.origin
const A = (block.source.angleDeg * Math.PI) / 180
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180)
const KY = 110574
const local = (lon, lat) => {
  const e = (lon - LON0) * KX
  const n = (lat - LAT0) * KY
  return [+(e * Math.cos(-A) - n * Math.sin(-A)).toFixed(2), +(-(e * Math.sin(-A) + n * Math.cos(-A))).toFixed(2)]
}

// --- OpenStreetMap: entrances, platform, tracks around Queen & University ---
let osm
if (existsSync(osmCache)) osm = JSON.parse(readFileSync(osmCache, 'utf8'))
else {
  const q = `[out:json][timeout:60];(
    node["railway"="subway_entrance"](43.6480,-79.3900,43.6540,-79.3830);
    way["railway"="platform"](43.6480,-79.3900,43.6540,-79.3830);
    way["railway"="subway"](43.6470,-79.3900,43.6550,-79.3830);
  );out body geom;`
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      const r = await fetch(ep, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': 'map-prototype/0.1' },
        body: 'data=' + encodeURIComponent(q),
        signal: AbortSignal.timeout(90_000),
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
const near = ([x, z]) => Math.abs(x - 1460) < 120 && Math.abs(z) < 160
const entrances = osm.elements
  .filter((e) => e.type === 'node' && e.tags?.railway === 'subway_entrance')
  .map((e) => ({ name: e.tags.name ?? 'Entrance', at: local(e.lon, e.lat) }))
  .filter((e) => near(e.at))
const platformWay = osm.elements.find((e) => e.type === 'way' && e.tags?.railway === 'platform' && e.geometry.map((p) => local(p.lon, p.lat)).some(([x, z]) => near([x, z]) && Math.abs(z) < 80))
const platform = platformWay.geometry.map((p) => local(p.lon, p.lat))
const tracks = osm.elements
  .filter((e) => e.type === 'way' && e.tags?.railway === 'subway' && e.tags?.name)
  .map((e) => e.geometry.map((p) => local(p.lon, p.lat)).filter(([, z]) => z > -200 && z < 200))

// --- GTFS: Osgoode departures by direction and day, and the stations each way ---
const csv = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''))
const table = (f) => {
  const [h, ...rows] = readFileSync(join(gtfs, f), 'utf8').trim().split(/\r?\n/)
  const H = csv(h)
  return rows.map((l) => Object.fromEntries(csv(l).map((v, i) => [H[i], v])))
}
const stops = new Map(table('stops.txt').map((s) => [s.stop_id, s]))
const line1 = table('routes.txt').find((r) => r.route_short_name === '1').route_id
const trips = new Map(table('trips.txt').filter((t) => t.route_id === line1).map((t) => [t.trip_id, t]))
const cal = table('calendar.txt')
const dayOf = (svc) => {
  const c = cal.find((x) => x.service_id === svc)
  if (!c) return null
  return c.monday === '1' ? 'weekday' : c.saturday === '1' ? 'saturday' : c.sunday === '1' ? 'sunday' : null
}
const secs = (t) => t.split(':').reduce((a, v) => a * 60 + +v, 0)
const emptyTimes = () => ({ weekday: { sb: [], nb: [] }, saturday: { sb: [], nb: [] }, sunday: { sb: [], nb: [] } })
const times = emptyTimes()
const timesStAndrew = emptyTimes()
const sequences = new Map() // trip -> [[seq, stop name]]
const rl = createInterface({ input: createReadStream(join(gtfs, 'stop_times.txt')) })
let H = null
for await (const l of rl) {
  if (!H) {
    H = csv(l)
    continue
  }
  const c = l.split(',')
  const trip = trips.get(c[H.indexOf('trip_id')])
  if (!trip) continue
  const stop = stops.get(c[H.indexOf('stop_id')])
  const seq = +c[H.indexOf('stop_sequence')]
  const list = sequences.get(trip.trip_id) ?? []
  list.push([seq, stop.stop_name])
  sequences.set(trip.trip_id, list)
  const at = /^Osgoode Station - (South|North)bound/.test(stop.stop_name) ? times : /^St Andrew Station - (South|North)bound/.test(stop.stop_name) ? timesStAndrew : null
  if (at) {
    const day = dayOf(trip.service_id)
    if (!day) continue
    at[day][/Southbound/.test(stop.stop_name) ? 'sb' : 'nb'].push(secs(c[H.indexOf('departure_time')]))
  }
}
for (const t of [times, timesStAndrew]) for (const d of Object.values(t)) for (const k of ['sb', 'nb']) d[k] = [...new Set(d[k])].sort((a, b) => a - b)
// the stations after Osgoode, each way, from the longest trip in each direction
const after = (dirName, station = 'Osgoode') => {
  let best = []
  for (const [id, list] of sequences) {
    const names = list.sort((a, b) => a[0] - b[0]).map(([, n]) => n.replace(/ - .*$/, '').replace(/ Station$/, ''))
    const i = names.indexOf(station)
    if (i < 0) continue
    const sb = list.find(([, n]) => n.startsWith(`${station} Station - Southbound`))
    if ((dirName === 'sb') !== !!sb) continue
    if (names.length - i > best.length) best = names.slice(i + 1)
    void id
  }
  return best
}
const headsign = (dirName) => {
  for (const t of trips.values()) {
    const list = sequences.get(t.trip_id) ?? []
    if (list.some(([, n]) => (dirName === 'sb' ? /^Osgoode Station - Southbound/ : /^Osgoode Station - Northbound/).test(n)))
      return t.trip_headsign.replace(/^.*towards /, '').replace(/ Station$/, '').replace(/ Metropolitan Centre$/, '')
  }
  return ''
}

const out = {
  source: {
    osm: '© OpenStreetMap contributors (ODbL)',
    gtfs: 'TTC Routes and Schedules (GTFS), City of Toronto open data (Open Government Licence – Toronto)',
  },
  station: 'Osgoode',
  entrances,
  platform,
  tracks,
  towards: { sb: headsign('sb'), nb: headsign('nb') },
  next: { sb: after('sb'), nb: after('nb') },
  times,
  standrew: { next: { sb: after('sb', 'St Andrew'), nb: after('nb', 'St Andrew') }, times: timesStAndrew },
}
writeFileSync(fileURLToPath(new URL('../src/game/data/subway.json', import.meta.url)), JSON.stringify(out))
console.log(
  `${entrances.length} entrances · platform ${platform.length} pts · ${tracks.length} tracks · towards ${out.towards.sb} / ${out.towards.nb} · weekday ${times.weekday.sb.length}/${times.weekday.nb.length} departures · St Andrew weekday ${timesStAndrew.weekday.sb.length}/${timesStAndrew.weekday.nb.length} · next sb ${out.next.sb.slice(0, 4).join(', ')} · nb ${out.next.nb.slice(0, 4).join(', ')}`,
)
