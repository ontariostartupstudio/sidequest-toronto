// Line 1 stations: Osgoode (Queen) and St Andrew (King) under University Ave, Union under Front St and King under
// Yonge. Geometry from the real platform outlines, trains at each station's real departure times (TTC GTFS) in Toronto
// time. Pure logic; Station.tsx draws them, rides.ts lets the player on and off, physics and the nav grids use the
// walkable platforms.

import raw from './data/subway.json'
import pathRaw from './data/path.json'
import type { Pt, Ring } from './geom'

/**
 * Which way a train runs round Line 1's U: 'sb' towards Finch (south down University, round Union, north up Yonge),
 * 'nb' towards Vaughan. Named after the University side, where the game's Line 1 began; each platform's own word for
 * it is the station's `bound` (King's Finch-bound platform is its northbound one).
 */
export type Dir = 'sb' | 'nb'
type Times = Record<'weekday' | 'saturday' | 'sunday', Record<Dir, number[]>>
export type StationId = 'osgoode' | 'standrew' | 'union' | 'king'
type StationData = { name: string; bound: Record<Dir, string> | null; next: Record<Dir, string[]>; times: Times }
type SubwayData = {
  station: string
  entrances: { name: string; at: Pt }[]
  platform: Pt[]
  tracks: Pt[][]
  towards: Record<Dir, string>
  stations: Record<StationId, StationData>
}
export const SUBWAY = raw as unknown as SubwayData

/** Platform floor height below the street (m): the PATH's lower level, and Union's a floor further down. */
export const UNDER_Y = -12
const UNION_Y = -18
export const PLATFORM_LEN = 140
const TRACK_W = 4.6
const WALL_GAP = 0.6
export const CEILING = 4.6
export const TRAIN_LEN = 138 // six Toronto Rocket cars
export const DWELL_S = 25
const APPROACH_S = 14
const TOP_SPEED = 16
/** Half-width of an island platform drawn where OSM has two side platforms (King, Union): St Andrew's, about 8 m. */
const ISLAND_HALF_W = 4

/**
 * A station's frame from its platform outline(s): u along the platforms, positive the way a Finch-bound train runs
 * (`finchward`, roughly), and v across them, positive to that train's left. One outline is an island platform; two
 * are side platforms either side of the tracks, drawn as an island between them (the game's one platform model).
 */
function makeStation(id: StationId, outlines: Pt[][], finchward: Pt, y: number) {
  const { name, bound, next, times } = SUBWAY.stations[id]
  if (!outlines.length) throw new Error(`No platform outline for ${name} in the map data`)
  const pts = outlines.flatMap((r) => r.slice(0, -1)) // closed outlines: drop each repeated last point
  const mean: Pt = [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length]
  // the platforms' long axis (principal axis of their corners), pointed finchward
  let sxx = 0
  let sxz = 0
  let szz = 0
  for (const [x, z] of pts) {
    sxx += (x - mean[0]) ** 2
    sxz += (x - mean[0]) * (z - mean[1])
    szz += (z - mean[1]) ** 2
  }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz)
  let U: Pt = [Math.cos(a), Math.sin(a)]
  if (U[0] * finchward[0] + U[1] * finchward[1] < 0) U = [-U[0], -U[1]]
  /** across the platform, to the left of a Finch-bound train */
  const V: Pt = [U[1], -U[0]]
  const proj = (p: Pt, d: Pt) => (p[0] - mean[0]) * d[0] + (p[1] - mean[1]) * d[1]
  const us = pts.map((p) => proj(p, U))
  const vs = pts.map((p) => proj(p, V))
  const [u0, u1] = [Math.min(...us), Math.max(...us)]
  const [v0, v1] = [Math.min(...vs), Math.max(...vs)]
  const centre: Pt = [mean[0] + U[0] * (u0 + u1) / 2 + V[0] * (v0 + v1) / 2, mean[1] + U[1] * (u0 + u1) / 2 + V[1] * (v0 + v1) / 2]
  const halfW = outlines.length === 1 ? (v1 - v0) / 2 : ISLAND_HALF_W
  /** World point from station coordinates (u: metres finchward of the centre, v: metres to the left). */
  const at = (u: number, v: number): Pt => [centre[0] + U[0] * u + V[0] * v, centre[1] + U[1] * u + V[1] * v]
  const rect = (a0: number, a1: number, b0: number, b1: number): Ring => [at(a0, b0), at(a1, b0), at(a1, b1), at(a0, b1)]
  return {
    id,
    name,
    /** the platforms' own word for each direction ("Northbound"), where the two differ */
    bound,
    times,
    next,
    /** floor height */
    y,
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
    /** Track centre lines: trains keep right, so the Finch-bound one runs on the right (v < 0). */
    trackV: { sb: -(halfW + TRACK_W / 2), nb: halfW + TRACK_W / 2 } as Record<Dir, number>,
    /** Where the player can walk: the island platform (stairs at each end lead up). */
    platformRing: rect(-PLATFORM_LEN / 2, PLATFORM_LEN / 2, -halfW, halfW),
    /** The stairs at each end of the platform (`end`: which, -1 the end a Finch-bound train comes in at). */
    stairs: [
      { end: -1, u: -PLATFORM_LEN / 2 + 6 },
      { end: 1, u: PLATFORM_LEN / 2 - 6 },
    ] as { end: -1 | 1; u: number }[],
  }
}
export type Station = ReturnType<typeof makeStation>

/** OSM's subway platforms on the PATH's levels (path.json), whose middle is within `r` metres of (x, z). */
const platformsNear = (x: number, z: number, r: number) =>
  (pathRaw as unknown as { platforms: { ring: Pt[] }[] }).platforms
    .map(({ ring }) => ring)
    .filter((ring) => {
      const n = ring.length - 1
      const [cx, cz] = ring.slice(0, n).reduce(([sx, sz], [px, pz]) => [sx + px / n, sz + pz / n], [0, 0])
      return Math.hypot(cx - x, cz - z) < r
    })

const SOUTH: Pt = [0, 1]
export const OSGOODE = makeStation('osgoode', [SUBWAY.platform], SOUTH, UNDER_Y)
/** St Andrew's island platform under King & University. */
export const ST_ANDREW = makeStation('standrew', platformsNear(1500, 340, 40), SOUTH, UNDER_Y)
/** Union's two platforms under Front St, beneath its concourse; Finch-bound trains run east towards Yonge. */
export const UNION = makeStation('union', platformsNear(1830, 683, 40), [1, 0], UNION_Y)
/** King's side platforms under Yonge at King; Finch-bound trains run north. */
export const KING = makeStation('king', platformsNear(2088, 382, 40), [0, -1], UNDER_Y)
/** Line 1's stations in the game, in the order a Finch-bound train reaches them. */
export const LINE: Station[] = [OSGOODE, ST_ANDREW, UNION, KING]
export const stationById = (id: string) => LINE.find((s) => s.id === id) ?? null
/** The next station the game has from `st` going `dir`, if the train's next stop is one. */
export function nextStation(st: Station, dir: Dir) {
  const i = LINE.indexOf(st) + (dir === 'sb' ? 1 : -1)
  return LINE[i]?.name === st.next[dir][0] ? LINE[i] : null
}

// Osgoode's frame under its old names (the street entrances and the first station code use them)
export const { at, rect, toStation, halfW: PLATFORM_HALF_W, halfBoxW: HALF_BOX_W, halfBoxL: HALF_BOX_L } = OSGOODE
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
function departures(dir: Dir, clock: Clock, times: Times = OSGOODE.times) {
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
  // Finch-bound the train's front faces +u; Vaughan-bound, -u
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
