// Line 1 stations under University Ave: Osgoode (Queen) and St Andrew (King). Geometry from the real platform
// outlines, trains at each station's real departure times (TTC GTFS) in Toronto time. Pure logic; Station.tsx draws
// them, rides.ts lets the player on and off, physics and the nav grids use the walkable platforms.

import raw from './data/subway.json'
import pathRaw from './data/path.json'
import type { Pt, Ring } from './geom'

export type Dir = 'sb' | 'nb'
type Times = Record<'weekday' | 'saturday' | 'sunday', Record<Dir, number[]>>
type SubwayData = {
  station: string
  entrances: { name: string; at: Pt }[]
  platform: Pt[]
  tracks: Pt[][]
  towards: Record<Dir, string>
  next: Record<Dir, string[]>
  times: Times
  standrew: { next: Record<Dir, string[]>; times: Times }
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

const mid = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]

/** A station's frame: u along the platform (south = +), v across it (east = +), from its platform outline. */
function makeStation(name: string, outline: Pt[], times: Times, next: Record<Dir, string[]>) {
  const ring = outline.slice(0, 4) // closed outline: drop the repeated last point
  // the platform's two short edges are its ends
  const edges = ring.map((p, i) => [p, ring[(i + 1) % 4]] as [Pt, Pt])
  const len = (e: [Pt, Pt]) => Math.hypot(e[1][0] - e[0][0], e[1][1] - e[0][1])
  const [northEnd, southEnd] = edges
    .filter((e) => len(e) < 20)
    .map((e) => mid(e[0], e[1]))
    .sort((a, b) => a[1] - b[1]) // north end first (-z is north)
  const L = Math.hypot(southEnd[0] - northEnd[0], southEnd[1] - northEnd[1])
  const U: Pt = [(southEnd[0] - northEnd[0]) / L, (southEnd[1] - northEnd[1]) / L]
  /** across the platform, pointing east (the perpendicular with +x) */
  const V: Pt = U[1] >= 0 ? [U[1], -U[0]] : [-U[1], U[0]]
  const centre = mid(northEnd, southEnd)
  const halfW = Math.min(...[0, 1, 2, 3].map((i) => Math.abs((ring[i][0] - centre[0]) * V[0] + (ring[i][1] - centre[1]) * V[1])))
  /** World point from station coordinates (u: metres south of the centre, v: metres east). */
  const at = (u: number, v: number): Pt => [centre[0] + U[0] * u + V[0] * v, centre[1] + U[1] * u + V[1] * v]
  const rect = (u0: number, u1: number, v0: number, v1: number): Ring => [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)]
  return {
    name,
    times,
    next,
    northEnd,
    southEnd,
    at,
    rect,
    /** Station coordinates of a world point. */
    toStation(x: number, z: number) {
      const dx = x - centre[0]
      const dz = z - centre[1]
      return { u: dx * U[0] + dz * U[1], v: dx * V[0] + dz * V[1] }
    },
    heading: Math.atan2(U[1], U[0]),
    /** Half-width of the island platform. */
    halfW,
    /** The station box: platform, both tracks, a little gap to each wall. */
    halfBoxW: halfW + TRACK_W + WALL_GAP,
    halfBoxL: PLATFORM_LEN / 2 + 8,
    /** Track centre lines across the station: southbound runs on the west side (right-hand running), northbound east. */
    trackV: { sb: -(halfW + TRACK_W / 2), nb: halfW + TRACK_W / 2 } as Record<Dir, number>,
    /** Where the player can walk: the island platform (stairs at each end lead up). */
    platformRing: rect(-PLATFORM_LEN / 2, PLATFORM_LEN / 2, -halfW, halfW),
    stairs: [
      { end: 'north', u: -PLATFORM_LEN / 2 + 6 },
      { end: 'south', u: PLATFORM_LEN / 2 - 6 },
    ] as { end: 'north' | 'south'; u: number }[],
  }
}
export type Station = ReturnType<typeof makeStation>

export const OSGOODE = makeStation('Osgoode', SUBWAY.platform, SUBWAY.times, SUBWAY.next)
/** St Andrew's island platform: the subway platform OpenStreetMap has under King & University. */
const stAndrewOutline = (pathRaw as unknown as { platforms: { ring: Pt[] }[] }).platforms.find(({ ring }) => {
  const [cx, cz] = ring.slice(0, 4).reduce(([x, z], [px, pz]) => [x + px / 4, z + pz / 4], [0, 0])
  return Math.abs(cx - 1500) < 30 && Math.abs(cz - 340) < 40
})!.ring
export const ST_ANDREW = makeStation('St Andrew', stAndrewOutline, SUBWAY.standrew.times, SUBWAY.standrew.next)

// Osgoode's frame under its old names (the street entrances and the first station code use them)
export const { northEnd: NORTH_END, southEnd: SOUTH_END, at, rect, toStation, halfW: PLATFORM_HALF_W, halfBoxW: HALF_BOX_W, halfBoxL: HALF_BOX_L } = OSGOODE
export const STATION_HEADING = OSGOODE.heading
export const TRACK_V = OSGOODE.trackV
export const PLATFORM_RING = OSGOODE.platformRing
export const STAIRS = OSGOODE.stairs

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

export type Clock = { secs: number; day: keyof Times }
/** Departures around now: today's, plus yesterday's that run past midnight (GTFS times > 24:00). */
function departures(dir: Dir, clock: Clock, times: Times = SUBWAY.times) {
  const prev: Record<string, keyof Times> = { weekday: 'sunday', saturday: 'weekday', sunday: 'saturday' }
  const today = times[clock.day][dir]
  const late = times[prev[clock.day]][dir].filter((t) => t >= 86400).map((t) => t - 86400)
  return [...late, ...today]
}

export type TrainState = { dir: Dir; u: number; doorsOpen: boolean; departsIn: number } | null

/**
 * Where the train for direction `dir` is at this moment (u of its front, along the platform), if one is in or near
 * the station: it rolls in, stops for DWELL_S with its doors open, and leaves at its departure time.
 */
export function trainAt(dir: Dir, clock: Clock, station: Station = OSGOODE): TrainState {
  const deps = departures(dir, clock, station.times)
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
export function nextDepartures(clock: Clock, station: Station = OSGOODE) {
  const out: Record<Dir, number | null> = { sb: null, nb: null }
  for (const dir of ['sb', 'nb'] as const) {
    const d = departures(dir, clock, station.times).find((t) => t >= clock.secs)
    out[dir] = d === undefined ? null : d - clock.secs
  }
  return out
}

/** Seconds from now until a train that leaves `from` at `dep` (clock seconds) stops at `to`, the next station. */
export function arrivalAt(dir: Dir, dep: number, clock: Clock, to: Station) {
  // the same trip leaves the next station a minute or two later: the first departure there after a short run
  const d = departures(dir, clock, to.times).find((t) => t > dep + 30)
  return d === undefined ? null : d - DWELL_S - clock.secs
}
