#!/usr/bin/env node
// Builds src/game/data/subway.json: Osgoode station (Line 1) at Queen & University, and the departure times at the
// four stations the game has, Osgoode, St Andrew, Union and King (the other three's platforms come from path.json).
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

// --- GTFS: departures at each station the game has, by direction and day, and the stations after each ---
// A Line 1 trip runs one way or the other round the U: towards Finch (south down University, round Union, north up
// Yonge) or towards Vaughan. Keyed 'sb' and 'nb' after the University side, where the game's Line 1 began; the
// platforms' own names differ (King's Finch-bound platform is its northbound one).
const STATIONS = [
  { id: 'osgoode', name: 'Osgoode' },
  { id: 'standrew', name: 'St Andrew' },
  { id: 'union', name: 'Union' },
  { id: 'king', name: 'King' },
]
const csv = (l) => l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((x) => x.replace(/,$/, '').replace(/^"|"$/g, ''))
const table = (f) => {
  const [h, ...rows] = readFileSync(join(gtfs, f), 'utf8').trim().split(/\r?\n/)
  const H = csv(h)
  return rows.map((l) => Object.fromEntries(csv(l).map((v, i) => [H[i], v])))
}
const stops = new Map(table('stops.txt').map((s) => [s.stop_id, s]))
const line1 = table('routes.txt').find((r) => r.route_short_name === '1').route_id
const trips = new Map(table('trips.txt').filter((t) => t.route_id === line1).map((t) => [t.trip_id, t]))
const finchward = [...trips.values()].find((t) => /towards Finch/.test(t.trip_headsign)).direction_id
const dirOf = (trip) => (trip.direction_id === finchward ? 'sb' : 'nb')
const cal = table('calendar.txt')
const dayOf = (svc) => {
  const c = cal.find((x) => x.service_id === svc)
  if (!c) return null
  return c.monday === '1' ? 'weekday' : c.saturday === '1' ? 'saturday' : c.sunday === '1' ? 'sunday' : null
}
const secs = (t) => t.split(':').reduce((a, v) => a * 60 + +v, 0)
const station = (stopName) => stopName.replace(/ - .*$/, '').replace(/ Station$/, '')
const byName = new Map(STATIONS.map((s) => [s.name, s]))
const times = Object.fromEntries(STATIONS.map((s) => [s.id, { weekday: { sb: [], nb: [] }, saturday: { sb: [], nb: [] }, sunday: { sb: [], nb: [] } }]))
/** each station's platforms' own direction words, by trip direction ("Southbound", "Northbound") */
const bound = Object.fromEntries(STATIONS.map((s) => [s.id, { sb: new Set(), nb: new Set() }]))
const sequences = new Map() // trip -> [[seq, station name]]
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
  list.push([seq, station(stop.stop_name)])
  sequences.set(trip.trip_id, list)
  const st = byName.get(station(stop.stop_name))
  const day = dayOf(trip.service_id)
  if (!st || !day) continue
  times[st.id][day][dirOf(trip)].push(secs(c[H.indexOf('departure_time')]))
  const word = /- (North|South)bound/.exec(stop.stop_name)
  if (word) bound[st.id][dirOf(trip)].add(`${word[1]}bound`)
}
for (const t of Object.values(times)) for (const d of Object.values(t)) for (const k of ['sb', 'nb']) d[k] = [...new Set(d[k])].sort((a, b) => a - b)
// the stations after `name` each way, from the longest trip in that direction
const after = (dir, name) => {
  let best = []
  for (const [id, list] of sequences) {
    if (dirOf(trips.get(id)) !== dir) continue
    const names = list.sort((a, b) => a[0] - b[0]).map(([, n]) => n)
    const i = names.indexOf(name)
    if (i >= 0 && names.length - i > best.length) best = names.slice(i + 1)
  }
  return best
}
const headsign = (dir) =>
  [...trips.values()]
    .find((t) => dirOf(t) === dir)
    .trip_headsign.replace(/^.*towards /, '')
    .replace(/ Station$/, '')
    .replace(/ Metropolitan Centre$/, '')
// a platform word only where the station's two platforms have different ones (both of Union's are "Northbound")
const words = (id) => {
  const [sb] = bound[id].sb
  const [nb] = bound[id].nb
  return sb && nb && sb !== nb && bound[id].sb.size === 1 && bound[id].nb.size === 1 ? { sb, nb } : null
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
  stations: Object.fromEntries(STATIONS.map((s) => [s.id, { name: s.name, bound: words(s.id), next: { sb: after('sb', s.name), nb: after('nb', s.name) }, times: times[s.id] }])),
}
writeFileSync(fileURLToPath(new URL('../src/game/data/subway.json', import.meta.url)), JSON.stringify(out))
console.log(
  `${entrances.length} entrances · platform ${platform.length} pts · ${tracks.length} tracks · towards ${out.towards.sb} / ${out.towards.nb}`,
)
for (const [id, st] of Object.entries(out.stations))
  console.log(`  ${id}: weekday ${st.times.weekday.sb.length}/${st.times.weekday.nb.length} · ${JSON.stringify(st.bound)} · next sb ${st.next.sb.slice(0, 3).join(', ')} · nb ${st.next.nb.slice(0, 3).join(', ')}`)
