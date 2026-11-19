// Osgoode station (Line 1) under Queen & University: geometry from the real platform outline and tracks, trains at
// Osgoode's real departure times (TTC GTFS) in Toronto time. Pure logic; Station.tsx draws it, rides.ts lets the
// player in and out, physics and the nav grid use the walkable platform.

import raw from './data/subway.json'
import type { Pt, Ring } from './geom'

type Dir = 'sb' | 'nb'
type SubwayData = {
  station: string
  entrances: { name: string; at: Pt }[]
  platform: Pt[]
  tracks: Pt[][]
  towards: Record<Dir, string>
  next: Record<Dir, string[]>
  times: Record<'weekday' | 'saturday' | 'sunday', Record<Dir, number[]>>
}
export const SUBWAY = raw as unknown as SubwayData

/** Platform floor height below the street (m). */
export const UNDER_Y = -12
export const PLATFORM_LEN = 140
const TRACK_W = 4.6
const WALL_GAP = 0.6
export const CEILING = 4.6
export const TRAIN_LEN = 138 // six Toronto Rocket cars
export const DWELL_S = 25
const APPROACH_S = 14
const TOP_SPEED = 16

// ---------- the station's frame: u along the platform (south = +), v across it (east = +) ----------
const ring = SUBWAY.platform.slice(0, 4) // closed outline: drop the repeated last point
const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const ends = (() => {
  // the platform's two short edges are its ends
  const edges = ring.map((p, i) => [p, ring[(i + 1) % 4]] as [Pt, Pt])
  const len = (e: [Pt, Pt]) => Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1])
  const short = edges.filter((e) => len(e) < 20).map((e) => mid(e[0], e[1]))
  return short.sort((a, b) => a[1] - b[1]) // north end first (-z is north)
})()
export const NORTH_END = ends[0]
export const SOUTH_END = ends[1]
const L = Math.hypot(SOUTH_END[0] - NORTH_END[0], SOUTH_END[1] - NORTH_END[1])
const U: Pt = [(SOUTH_END[0] - NORTH_END[0]) / L, (SOUTH_END[1] - NORTH_END[1]) / L]
/** across the platform, pointing east (the perpendicular with +x) */
const V: Pt = U[1] >= 0 ? [U[1], -U[0]] : [-U[1], U[0]]
const CENTRE = mid(NORTH_END, SOUTH_END)
const HALF_W = Math.min(...[0, 1, 2, 3].map((i) => Math.abs((ring[i][0] - CENTRE[0]) * V[0] + (ring[i][1] - CENTRE[1]) * V[1])))
/** Half-width of the island platform. */
export const PLATFORM_HALF_W = HALF_W

/** World point from station coordinates (u: metres south of the centre, v: metres east). */
export function at(u: number, v: number): Pt {
  return [CENTRE[0] + U[0] * u + V[0] * v, CENTRE[1] + U[1] * u + V[1] * v]
}
export const STATION_HEADING = Math.atan2(U[1], U[0])
/** The station box: platform, both tracks, a little gap to each wall. */
export const HALF_BOX_W = HALF_W + TRACK_W + WALL_GAP
export const HALF_BOX_L = PLATFORM_LEN / 2 + 8

/** Track centre lines across the station: southbound runs on the west side (right-hand running), northbound east. */
export const TRACK_V: Record<Dir, number> = { sb: -(HALF_W + TRACK_W / 2), nb: HALF_W + TRACK_W / 2 }

export function rect(u0: number, u1: number, v0: number, v1: number): Ring {
  return [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]
}
/** Where the player can walk underground: the island platform (stairs at each end lead up). */
export const PLATFORM_RING: Ring = rect(-PLATFORM_LEN / 2, PLATFORM_LEN / 2, -HALF_W, HALF_W)
export const STAIRS: { end: 'north' | 'south'; u: number }[] = [
  { end: 'north', u: -PLATFORM_LEN / 2 + 6 },
  { end: 'south', u: PLATFORM_LEN / 2 - 6 },
]

/** Station coordinates of a world point. */
export function toStation(x: number, z: number) {
  const dx = x - CENTRE[0]
  const dz = z - CENTRE[1]
  return { u: dx * U[0] + dz * U[1], v: dx * V[0] + dz * V[1] }
}

// ---------- trains at the real departure times ----------
/** Toronto local time: seconds since midnight and which timetable applies. */
export function torontoClock(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Toronto',
    hour12: false,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(now)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '0'
  const secs = (+get('hour') % 24) * 3600 + +get('minute') * 60 + +get('second')
  const wd = get('weekday')
  const day = wd === 'Sat' ? 'saturday' : wd === 'Sun' ? 'sunday' : 'weekday'
  return { secs, day: day as 'weekday' | 'saturday' | 'sunday' }
}

/** Departures around now: today's, plus yesterday's that run past midnight (GTFS times > 24:00). */
function departures(dir: Dir, clock: { secs: number; day: keyof SubwayData['times'] }) {
  const prev: Record<string, keyof SubwayData['times']> = { weekday: 'sunday', saturday: 'weekday', sunday: 'saturday' }
  const today = SUBWAY.times[clock.day][dir]
  const late = SUBWAY.times[prev[clock.day]][dir].filter((t) => t >= 86400).map((t) => t - 86400)
  return [...late, ...today]
}

export type TrainState = { dir: Dir; u: number; doorsOpen: boolean; departsIn: number } | null

/**
 * Where the train for direction `dir` is at this moment (u of its front, along the platform), if one is in or near
 * the station: it rolls in, stops for DWELL_S with its doors open, and leaves at its departure time.
 */
export function trainAt(dir: Dir, clock: { secs: number; day: keyof SubwayData['times'] }): TrainState {
  const deps = departures(dir, clock)
  // travelling south the train's front faces +u; north, -u
  const sgn = dir === 'sb' ? 1 : -1
  const stopFront = (sgn * TRAIN_LEN) / 2 // front of a stopped train, centred on the platform
  for (const dep of deps) {
    const arrive = dep - DWELL_S
    const t = clock.secs
    if (t < arrive - APPROACH_S || t > dep + APPROACH_S) continue
    let off: number // how far behind (negative) or past (positive) the stopping point the front is
    if (t < arrive) {
      const k = (arrive - t) / APPROACH_S // 1 → 0 while braking in
      off = -0.5 * TOP_SPEED * APPROACH_S * k * k
    } else if (t <= dep) off = 0
    else {
      const k = (t - dep) / APPROACH_S
      off = 0.5 * TOP_SPEED * APPROACH_S * k * k
    }
    return { dir, u: stopFront + sgn * off, doorsOpen: t >= arrive + 2 && t <= dep - 2, departsIn: dep - t }
  }
  return null
}

/** Seconds until the next departure each way (for the platform's "next train" line). */
export function nextDepartures(clock: { secs: number; day: keyof SubwayData['times'] }) {
  const out: Record<Dir, number | null> = { sb: null, nb: null }
  for (const dir of ['sb', 'nb'] as const) {
    const d = departures(dir, clock).find((t) => t >= clock.secs)
    out[dir] = d === undefined ? null : d - clock.secs
  }
  return out
}
