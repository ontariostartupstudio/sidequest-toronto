// Ambient traffic, the Hạ Long way: no timetable, just vehicles that live on the real road and track network around
// the player. Cars, taxis, buses and cyclists follow the OSM roads in the right-hand lane; streetcars follow the
// rails with their real route numbers and pause at the real stops. Simple rules: keep a gap to whoever is ahead, stop
// for the player, stop at red at signalised intersections, carry on (mostly straight) at the end of a road.
// Vehicles too far from the player are moved to a road out in the fog near them, so the street stays busy.

import stopsRaw from './data/stops.json'
import { hash } from './world/registry'
import type { Pt } from './geom'
import type { Road } from './level'

export type VehicleType = 'car' | 'taxi' | 'bus' | 'bike' | 'streetcar'

export type Lane = {
  id: number
  line: Pt[]
  /** cumulative length at each point */
  cum: number[]
  len: number
  kind: Road['kind'] | 'rail'
  name: string | null
  w: number
  /** the only direction allowed (1 along the line, -1 against it); undefined = both ways */
  oneway?: 1 | -1
  /** stops along this lane (distance from its start), with the routes that call there */
  stops: { s: number; routes: string[]; name: string }[]
}

export type Vehicle = {
  type: VehicleType
  lane: Lane
  dir: 1 | -1
  /** distance travelled along the lane in the travel direction */
  s: number
  v: number
  vmax: number
  len: number
  wid: number
  tint: number
  /** streetcars: route number and destination sign */
  route?: string
  sign?: string
  dwell: number
  active: boolean
  x: number
  z: number
  heading: number
  /** next stop index to check (in travel order) */
  stopAt: number
  /** the player is aboard: never recycled, never stops for the player */
  ridden?: boolean
  /** waiting at the kerb (a taxi that was called, or dropping off) */
  hold?: boolean
  /** a taxi's planned route: lanes still to drive after this one, and where on the last one to stop */
  plan?: { lane: Lane; dir: 1 | -1 }[]
  planEnd?: { lane: Lane; dir: 1 | -1; s: number }
  /** reached planEnd */
  arrived?: boolean
}

type End = { lane: Lane; atStart: boolean }

const SPEC: Record<VehicleType, { vmax: number; len: number; wid: number; accel: number; decel: number; gap: number; headway: number }> = {
  car: { vmax: 11, len: 4.3, wid: 1.8, accel: 2.4, decel: 5, gap: 2, headway: 1.1 },
  taxi: { vmax: 11.5, len: 4.3, wid: 1.8, accel: 2.6, decel: 5, gap: 2, headway: 1 },
  bus: { vmax: 9, len: 12, wid: 2.55, accel: 1.4, decel: 3.5, gap: 2.5, headway: 1.4 },
  bike: { vmax: 5, len: 1.8, wid: 0.7, accel: 1.5, decel: 3, gap: 1, headway: 0.7 },
  streetcar: { vmax: 10, len: 30.2, wid: 2.54, accel: 1.1, decel: 2.5, gap: 4, headway: 1.6 },
}

/** Which street each streetcar route runs on here, and its destination signs by direction of travel. */
const ROUTES: { route: string; street: string; signs: { dir: Pt; sign: string }[] }[] = [
  { route: '501', street: 'Queen Street West', signs: [{ dir: [1, 0], sign: '501 Neville Park' }, { dir: [-1, 0], sign: '501 Humber' }] },
  { route: '510', street: 'Spadina Avenue', signs: [{ dir: [0, -1], sign: '510 Spadina Stn' }, { dir: [0, 1], sign: '510 Union Stn' }] },
  { route: '511', street: 'Bathurst Street', signs: [{ dir: [0, -1], sign: '511 Bathurst Stn' }, { dir: [0, 1], sign: '511 Exhibition' }] },
]

const CAR_ROADS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified'])
const BUS_ROADS = new Set(['primary', 'secondary'])

/**
 * OSM often draws a street as one line straight through an intersection, sharing a point with the side street
 * instead of ending there. Split every line at any interior point another line also passes through, so junctions are
 * line ends and vehicles can turn there.
 */
function splitAtJunctions<T>(items: (readonly [T, Pt[]])[], key: (p: Pt) => string): [T, Pt[]][] {
  const count = new Map<string, number>()
  for (const [, line] of items) for (const k of new Set(line.map(key))) count.set(k, (count.get(k) ?? 0) + 1)
  const out: [T, Pt[]][] = []
  for (const [item, line] of items) {
    let start = 0
    for (let i = 1; i < line.length - 1; i++)
      if ((count.get(key(line[i])) ?? 0) > 1) {
        out.push([item, line.slice(start, i + 1)])
        start = i
      }
    out.push([item, line.slice(start)])
  }
  return out.filter(([, l]) => l.length >= 2)
}

const byS = (a: Vehicle, b: Vehicle) => a.s - b.s

function makeLane(id: number, line: Pt[], kind: Lane['kind'], name: string | null, w: number, oneway?: 1 | -1): Lane {
  const cum = [0]
  for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]))
  return { id, line, cum, len: cum[cum.length - 1], kind, name, w, oneway, stops: [] }
}

/** Point and unit direction at distance d from the lane's start. */
export function laneAt(l: Lane, d: number): { x: number; z: number; hx: number; hz: number } {
  const t = Math.max(0, Math.min(l.len, d))
  let lo = 0
  let hi = l.cum.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (l.cum[mid] <= t) lo = mid
    else hi = mid
  }
  const a = l.line[lo]
  const b = l.line[hi]
  const seg = l.cum[hi] - l.cum[lo] || 1
  const k = (t - l.cum[lo]) / seg
  return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, hx: (b[0] - a[0]) / seg, hz: (b[1] - a[1]) / seg }
}

/** Nearest point of a lane to (x, z): distance along it and distance off it. */
function project(l: Lane, x: number, z: number) {
  let best = { s: 0, d: Infinity }
  for (let i = 1; i < l.line.length; i++) {
    const [ax, az] = l.line[i - 1]
    const [bx, bz] = l.line[i]
    const vx = bx - ax
    const vz = bz - az
    const L2 = vx * vx + vz * vz || 1
    const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2))
    const d = Math.hypot(ax + vx * t - x, az + vz * t - z)
    if (d < best.d) best = { s: l.cum[i - 1] + Math.sqrt(L2) * t, d }
  }
  return best
}

export type TrafficOptions = {
  roads: Road[]
  tracks: Pt[][]
  /** signal positions (intersections that have lights) */
  signals: Pt[]
  /** only roads with a point inside one of these boxes carry traffic */
  regions: { minX: number; maxX: number; minZ: number; maxZ: number }[]
  counts: Partial<Record<VehicleType, number>>
  seed?: number
}

export class Traffic {
  lanes: Lane[] = []
  vehicles: Vehicle[] = []
  private ends = new Map<string, End[]>()
  private signalNodes = new Set<string>()
  private rnd: () => number
  time = 0
  /** how much faster the vehicle the player rides runs (the "hold to go faster" button) */
  boost = 1
  private queues = new Map<number, Vehicle[]>()

  constructor(opts: TrafficOptions) {
    let seed = opts.seed ?? 12345
    this.rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const inside = (line: Pt[]) => line.some(([x, z]) => opts.regions.some((r) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ))
    const roads = opts.roads.filter((road) => CAR_ROADS.has(road.kind) && road.line.length >= 2 && inside(road.line))
    for (const [road, piece] of splitAtJunctions(roads.map((r) => [r, r.line] as const), (p) => this.key(p)))
      this.lanes.push(makeLane(this.lanes.length, piece, road.kind, road.name, road.w, road.oneway))
    const roadLanes = this.lanes.slice()
    const tracks = opts.tracks.filter((t) => t.length >= 2 && inside(t))
    for (const [, t] of splitAtJunctions(tracks.map((t) => [t, t] as const), (p) => this.key(p))) {
      // a track belongs to the street it runs down; with right-hand running, it carries the cars travelling the way
      // that keeps it on their right of the street's centreline
      const lane = makeLane(this.lanes.length, t, 'rail', null, 2.6)
      const mid = laneAt(lane, lane.len / 2)
      let best: { l: Lane; s: number; d: number } | null = null
      for (const l of roadLanes) {
        const p = project(l, mid.x, mid.z)
        if (!best || p.d < best.d) best = { l, ...p }
      }
      if (best && best.d < 12) {
        lane.name = best.l.name
        const rp = laneAt(best.l, best.s)
        const side = (mid.x - rp.x) * -rp.hz + (mid.z - rp.z) * rp.hx
        const same = mid.hx * rp.hx + mid.hz * rp.hz > 0
        if (Math.abs(side) > 0.3) lane.oneway = (side > 0) === same ? 1 : -1
      }
      // the curves at junctions (turning more than 45°) connect two routes' streets: cars go straight through
      const h0 = laneAt(lane, 0)
      const h1 = laneAt(lane, lane.len)
      if (h0.hx * h1.hx + h0.hz * h1.hz < 0.7) lane.name = null
      this.lanes.push(lane)
    }
    for (const l of this.lanes) {
      this.addEnd(l.line[0], { lane: l, atStart: true })
      this.addEnd(l.line[l.line.length - 1], { lane: l, atStart: false })
    }
    // a signalised node: a road junction within 18 m of a mapped traffic signal
    for (const [key, ends] of this.ends) {
      if (ends.filter((e) => e.lane.kind !== 'rail').length < 3) continue
      const [kx, kz] = key.split(':').map((v) => +v * 2)
      if (opts.signals.some(([x, z]) => Math.hypot(x - kx, z - kz) < 18)) this.signalNodes.add(key)
    }
    // stops onto the rails they serve
    const stops = (stopsRaw as { stops: { name: string; x: number; z: number; routes: string[] }[] }).stops
    // each stop on its nearest track only: the stop pole stands beside the track for its direction
    const rails = this.lanes.filter((l) => l.kind === 'rail' && l.name)
    // …and on its own street: "Queen St West at Spadina Ave" belongs to Queen's tracks, not Spadina's crossing them
    const streetOf = (stop: string) =>
      stop
        .split(' at ')[0]
        .replace(/\bSt\b/g, 'Street')
        .replace(/\bAve\b/g, 'Avenue')
        .replace(/\bW\b/g, 'West')
    for (const st of stops) {
      let best: { l: Lane; s: number; d: number } | null = null
      for (const l of rails) {
        if (l.name !== streetOf(st.name)) continue
        const p = project(l, st.x, st.z)
        if (!best || p.d < best.d) best = { l, ...p }
      }
      if (best && best.d < 9) best.l.stops.push({ s: best.s, routes: st.routes, name: st.name })
    }
    for (const l of rails) l.stops.sort((a, b) => a.s - b.s)
    for (const [type, n] of Object.entries(opts.counts) as [VehicleType, number][])
      for (let i = 0; i < n; i++) this.vehicles.push(this.blank(type))
    this.assignRoutes()
  }

  private key([x, z]: Pt) {
    return `${Math.round(x / 2)}:${Math.round(z / 2)}`
  }

  private addEnd(p: Pt, e: End) {
    const k = this.key(p)
    const list = this.ends.get(k) ?? []
    list.push(e)
    this.ends.set(k, list)
  }

  private blank(type: VehicleType): Vehicle {
    const s = SPEC[type]
    return {
      type,
      lane: this.lanes[0],
      dir: 1,
      s: 0,
      v: 0,
      vmax: s.vmax * (0.85 + this.rnd() * 0.3),
      len: s.len,
      wid: s.wid,
      tint: Math.floor(this.rnd() * 8),
      dwell: 0,
      active: false,
      x: 0,
      z: 0,
      heading: 0,
      stopAt: 0,
    }
  }

  /** Lanes a vehicle type may use. */
  private allowed(v: Vehicle, l: Lane) {
    // streetcars: their own street's rails, and only tracks with a known direction (not the crossovers between them)
    if (v.type === 'streetcar') return l.kind === 'rail' && !!l.oneway && !!v.route && l.name === ROUTES.find((r) => r.route === v.route)?.street
    if (l.kind === 'rail') return false
    if (v.type === 'bus') return BUS_ROADS.has(l.kind)
    return true
  }

  /** How far right of the centreline a vehicle drives on this lane. */
  private offset(v: Vehicle, l: Lane) {
    if (l.kind === 'rail') return 0
    // main streets: parking lane at the kerb, then the travel lane (clear of the rails in the middle)
    if (l.w >= 12) return v.type === 'bike' ? l.w / 2 - 2.7 : l.w / 2 - 3.4
    return v.type === 'bike' ? l.w / 2 - 1.1 : Math.max(1, l.w / 4 + 0.1)
  }

  /** Put a vehicle somewhere on its kind of lane, between `near` and `far` metres from (px, pz). */
  private place(v: Vehicle, px: number, pz: number, near: number, far: number) {
    // pick lanes by length, main streets four times as likely: that's where the traffic is
    const candidates = this.lanes.filter((l) => this.allowed(v, l))
    const weight = (l: Lane) => l.len * (l.kind === 'secondary' || l.kind === 'primary' ? 4 : 1)
    const total = candidates.reduce((a, l) => a + weight(l), 0)
    for (let tries = 0; tries < 30 && candidates.length; tries++) {
      let pick = this.rnd() * total
      let l = candidates[0]
      for (const c of candidates) if ((pick -= weight(c)) <= 0) {
        l = c
        break
      }
      const d = this.rnd() * l.len
      const p = laneAt(l, d)
      const dist = Math.hypot(p.x - px, p.z - pz)
      if (dist < near || dist > far) continue
      const dir = l.oneway ?? (this.rnd() < 0.5 ? 1 : -1)
      const s = dir > 0 ? d : l.len - d
      if (!this.roomAt(v, l, dir, s, s)) continue
      v.lane = l
      v.dir = dir
      v.s = s
      v.v = v.vmax * 0.6
      v.dwell = 0
      v.active = true
      if (v.type === 'streetcar') v.sign = this.signFor(v)
      v.stopAt = this.firstStopAhead(v)
      this.pose(v)
      return true
    }
    v.active = false
    return false
  }

  /** No other vehicle of the same stream overlaps [from - len/2 - gap, to + len/2 + gap] on this lane. */
  private roomAt(v: Vehicle, l: Lane, dir: 1 | -1, from: number, to: number) {
    const pad = v.len / 2 + SPEC[v.type].gap
    return this.vehicles.every(
      (o) =>
        o === v ||
        !o.active ||
        o.lane !== l ||
        o.dir !== dir ||
        o.s + o.len / 2 < from - pad ||
        o.s - o.len / 2 > to + pad,
    )
  }

  private signFor(v: Vehicle) {
    const r = ROUTES.find((q) => q.route === v.route)
    if (!r) return v.route
    const p = laneAt(v.lane, v.dir > 0 ? v.s : v.lane.len - v.s)
    const hx = p.hx * v.dir
    const hz = p.hz * v.dir
    let best = r.signs[0]
    for (const s of r.signs) if (s.dir[0] * hx + s.dir[1] * hz > best.dir[0] * hx + best.dir[1] * hz) best = s
    return best.sign
  }

  private firstStopAhead(v: Vehicle) {
    const st = v.lane.stops
    if (v.dir > 0) return st.findIndex((s) => s.s > v.s + 1) === -1 ? st.length : st.findIndex((s) => s.s > v.s + 1)
    // travelling backwards: stops in decreasing s; index into the reversed order
    const rev = st.map((s) => v.lane.len - s.s).reverse()
    const i = rev.findIndex((s) => s > v.s + 1)
    return i === -1 ? rev.length : i
  }

  private stopDistance(v: Vehicle, i: number) {
    const st = v.lane.stops
    if (i >= st.length) return Infinity
    return v.dir > 0 ? st[i].s : v.lane.len - st[st.length - 1 - i].s
  }

  /** World position and heading from lane, direction and distance. */
  private pose(v: Vehicle) {
    const d = v.dir > 0 ? v.s : v.lane.len - v.s
    const p = laneAt(v.lane, d)
    const hx = p.hx * v.dir
    const hz = p.hz * v.dir
    const off = this.offset(v, v.lane)
    // right-hand traffic: the right of heading (hx, hz) is (-hz, hx)
    v.x = p.x - hz * off
    v.z = p.z + hx * off
    v.heading = Math.atan2(hz, hx)
  }

  /** Green for traffic arriving at a signalised node along this heading? 40 s cycle, axis by heading. */
  private green(nodeKey: string, hx: number, hz: number) {
    const along = Math.abs(hx) >= Math.abs(hz)
    const t = (this.time + hash(nodeKey) * 40) % 40
    return along ? t < 18 : t >= 20 && t < 38
  }

  /** Pick the next lane at the end of the current one (mostly straight on), or turn around. */
  private advance(v: Vehicle, over: number) {
    // a planned route (taxi) overrides the random choice
    if (v.plan?.length) {
      const next = v.plan[0]
      if (!this.roomAt(v, next.lane, next.dir, 0, Math.min(over, next.lane.len))) {
        v.s = v.lane.len
        v.v = 0
        return
      }
      v.plan.shift()
      v.lane = next.lane
      v.dir = next.dir
      v.s = Math.min(over, next.lane.len)
      return
    }
    if (v.planEnd) {
      // planned, but the route ran out without reaching the stop: wait here
      v.s = v.lane.len
      v.v = 0
      v.arrived = true
      v.hold = true
      return
    }
    const atEnd = v.dir > 0 ? v.lane.line[v.lane.line.length - 1] : v.lane.line[0]
    const p = laneAt(v.lane, v.dir > 0 ? v.lane.len : 0)
    const hx = p.hx * v.dir
    const hz = p.hz * v.dir
    const options: { e: End; w: number }[] = []
    for (const e of this.ends.get(this.key(atEnd)) ?? []) {
      if (e.lane === v.lane || !this.allowed(v, e.lane)) continue
      // leaving the node along this lane means travelling +1 from its start or -1 from its end
      if (e.lane.oneway && e.lane.oneway !== (e.atStart ? 1 : -1)) continue
      const q = laneAt(e.lane, e.atStart ? 0 : e.lane.len)
      const dot = (e.atStart ? 1 : -1) * (q.hx * hx + q.hz * hz)
      if (dot < -0.5) continue
      options.push({ e, w: dot > 0.7 ? 4 : 1 })
    }
    if (!options.length) {
      // a dead end (or the edge of the mapped area): the vehicle is recycled out in the fog; one with the player
      // aboard waits instead (the ride code lets them off)
      if (v.ridden) {
        v.s = v.lane.len
        v.v = 0
        v.hold = true
        return
      }
      v.active = false
      return
    } else {
      let pick = this.rnd() * options.reduce((a, o) => a + o.w, 0)
      let e = options[0].e
      for (const o of options) if ((pick -= o.w) <= 0) {
        e = o.e
        break
      }
      const dir: 1 | -1 = e.atStart ? 1 : -1
      // wait at the junction until there's room on the next lane
      if (!this.roomAt(v, e.lane, dir, 0, Math.min(over, e.lane.len))) {
        v.s = v.lane.len
        v.v = 0
        return
      }
      v.lane = e.lane
      v.dir = dir
      v.s = Math.min(over, e.lane.len)
    }
    v.stopAt = this.firstStopAhead(v)
    if (v.type === 'streetcar') v.sign = this.signFor(v)
  }

  /**
   * One step. `player` is avoided (vehicles stop short of them) unless `aboard` (they're riding something); vehicles
   * further than `range` from the player are moved out into the fog near them.
   */
  update(dt: number, player: { x: number; z: number }, range = 480, aboard = false) {
    this.time += dt
    for (const v of this.vehicles) {
      if (!v.active) {
        // at the start, fill the whole neighbourhood; after that, new vehicles appear out in the fog
        const near = this.time < 0.5 ? 25 : range * 0.6
        if (this.time < 0.5 || Math.floor(this.time * 2) % 2 === 0) this.place(v, player.x, player.z, near, range)
        continue
      }
      if (!v.ridden && !v.hold && !v.planEnd && Math.hypot(v.x - player.x, v.z - player.z) > range + 40)
        this.place(v, player.x, player.z, range * 0.55, range)
    }
    // leaders: vehicles on the same lane in the same direction, by distance travelled
    // queues reused across frames (no per-frame garbage): emptied, refilled, sorted
    const groups = this.queues
    for (const g of groups.values()) g.length = 0
    for (const v of this.vehicles) {
      if (!v.active) continue
      // bikes share the lane with cars (no room to pass on Queen): one queue per lane and direction
      const k = v.lane.id * 2 + (v.dir > 0 ? 1 : 0)
      let g = groups.get(k)
      if (!g) groups.set(k, (g = []))
      g.push(v)
    }
    for (const g of groups.values()) if (g.length > 1) g.sort(byS)
    for (const g of groups.values())
      for (let i = 0; i < g.length; i++) {
        const v = g[i]
        const spec = SPEC[v.type]
        // the player's own ride can be fast-forwarded (stops and lights included)
        const vdt = v.ridden ? dt * this.boost : dt
        if (v.dwell > 0 || v.hold) {
          v.dwell -= vdt
          v.v = 0
          continue
        }
        let gap = Infinity
        const lead = g[i + 1]
        if (lead) gap = lead.s - v.s - (lead.len + v.len) / 2
        // the end of the lane: red light at a signalised junction
        const remaining = v.lane.len - v.s
        const endPt = v.dir > 0 ? v.lane.line[v.lane.line.length - 1] : v.lane.line[0]
        const nodeKey = this.key(endPt)
        if (remaining < 40 && this.signalNodes.has(nodeKey)) {
          const p = laneAt(v.lane, v.dir > 0 ? v.lane.len : 0)
          if (!this.green(nodeKey, p.hx, p.hz)) gap = Math.min(gap, remaining - v.len / 2 - 9)
        }
        // streetcar stops on its route
        if (v.type === 'streetcar') {
          const ds = this.stopDistance(v, v.stopAt) - v.s
          if (ds < 0.5 && ds > -2) {
            v.dwell = 9 + this.rnd() * 6
            v.stopAt++
            v.v = 0
            continue
          }
          if (ds >= 0.5) gap = Math.min(gap, ds + v.len / 2)
        }
        // a taxi's destination on this lane
        if (v.planEnd && v.planEnd.lane === v.lane && v.planEnd.dir === v.dir && !v.plan?.length) {
          const left = v.planEnd.s - v.s
          if (left < 0.6) {
            v.arrived = true
            v.hold = true
            v.v = 0
            continue
          }
          gap = Math.min(gap, left + spec.gap)
        }
        // the player: stop short of anyone standing in the lane ahead (unless they're aboard)
        const hx = Math.cos(v.heading)
        const hz = Math.sin(v.heading)
        const ax = player.x - v.x
        const az = player.z - v.z
        const ahead = ax * hx + az * hz
        const side = Math.abs(-ax * hz + az * hx)
        if (!aboard && !v.ridden && ahead > 0 && ahead < 16 + v.len / 2 && side < v.wid / 2 + 0.9) gap = Math.min(gap, ahead - v.len / 2 - 1.2)
        const want = Math.max(0, Math.min(v.vmax, (gap - spec.gap) / spec.headway))
        v.v = want > v.v ? Math.min(want, v.v + spec.accel * vdt) : Math.max(want, v.v - spec.decel * vdt)
        if (gap < spec.gap * 0.5) v.v = 0
        v.s += Math.min(v.v * vdt, Math.max(0, gap))
        if (v.s > v.lane.len) this.advance(v, v.s - v.lane.len)
        if (v.active) this.pose(v)
      }
  }

  // ---------- rides ----------

  /** The name of the next stop a streetcar will call at, looking ahead along the rails it will take. */
  nextStop(v: Vehicle) {
    const st = v.lane.stops
    if (v.stopAt < st.length) return (v.dir > 0 ? st[v.stopAt] : st[st.length - 1 - v.stopAt]).name
    let lane = v.lane
    let dir = v.dir
    for (let hop = 0; hop < 40; hop++) {
      const end = dir > 0 ? lane.line[lane.line.length - 1] : lane.line[0]
      const h = laneAt(lane, dir > 0 ? lane.len : 0)
      // the way the car will go: the allowed continuation that runs most nearly straight on
      let next: End | null = null
      let bestDot = -2
      for (const e of this.ends.get(this.key(end)) ?? []) {
        if (e.lane === lane || !this.allowed(v, e.lane) || (e.lane.oneway && e.lane.oneway !== (e.atStart ? 1 : -1))) continue
        const q = laneAt(e.lane, e.atStart ? 0 : e.lane.len)
        const dot = (e.atStart ? 1 : -1) * (q.hx * h.hx + q.hz * h.hz) * dir
        if (dot > bestDot) {
          bestDot = dot
          next = e
        }
      }
      if (!next) return null
      lane = next.lane
      dir = next.atStart ? 1 : -1
      if (lane.stops.length) return (dir > 0 ? lane.stops[0] : lane.stops[lane.stops.length - 1]).name
    }
    return null
  }

  /** Nearest point on a car lane to (x, z), with the directions a car may travel it. */
  nearestRoadPoint(x: number, z: number, maxD = 60) {
    let best: { lane: Lane; s: number; d: number } | null = null
    for (const l of this.lanes) {
      if (l.kind === 'rail') continue
      const p = project(l, x, z)
      if (p.d < maxD && (!best || p.d < best.d)) best = { lane: l, ...p }
    }
    return best
  }

  /**
   * Plan the shortest drive along car lanes from where the vehicle is to the road point nearest (x, z). Returns the
   * length of the drive in metres, or false when there's no way there.
   */
  routeTo(v: Vehicle, x: number, z: number): number | false {
    const target = this.nearestRoadPoint(x, z)
    if (!target) return false
    const out = new Map<string, { lane: Lane; dir: 1 | -1; to: string }[]>()
    for (const l of this.lanes) {
      if (l.kind === 'rail') continue
      const a = this.key(l.line[0])
      const b = this.key(l.line[l.line.length - 1])
      if (l.oneway !== -1) out.set(a, [...(out.get(a) ?? []), { lane: l, dir: 1, to: b }])
      if (l.oneway !== 1) out.set(b, [...(out.get(b) ?? []), { lane: l, dir: -1, to: a }])
    }
    // already on the target lane, heading the right way, short of the point
    const along = (dir: 1 | -1) => (dir > 0 ? target.s : target.lane.len - target.s)
    if (v.lane === target.lane && along(v.dir) > v.s + 2) {
      v.plan = []
      v.planEnd = { lane: target.lane, dir: v.dir, s: along(v.dir) }
      v.arrived = false
      return along(v.dir) - v.s
    }
    const start = this.key(v.dir > 0 ? v.lane.line[v.lane.line.length - 1] : v.lane.line[0])
    const dist = new Map<string, number>([[start, 0]])
    const prev = new Map<string, { from: string; lane: Lane; dir: 1 | -1 }>()
    const open = new Set([start])
    while (open.size) {
      let cur = ''
      let cd = Infinity
      for (const k of open) if (dist.get(k)! < cd) {
        cd = dist.get(k)!
        cur = k
      }
      open.delete(cur)
      for (const e of out.get(cur) ?? []) {
        const nd = cd + e.lane.len
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd)
          prev.set(e.to, { from: cur, lane: e.lane, dir: e.dir })
          open.add(e.to)
        }
      }
    }
    // arrive on the target lane from whichever end is cheaper
    let best: { node: string; dir: 1 | -1; cost: number } | null = null
    for (const dir of [1, -1] as const) {
      if (target.lane.oneway && target.lane.oneway !== dir) continue
      const node = this.key(dir > 0 ? target.lane.line[0] : target.lane.line[target.lane.line.length - 1])
      const c = (dist.get(node) ?? Infinity) + along(dir)
      if (c < Infinity && (!best || c < best.cost)) best = { node, dir, cost: c }
    }
    if (!best) return false
    const plan: { lane: Lane; dir: 1 | -1 }[] = []
    for (let k = best.node; k !== start; ) {
      const p = prev.get(k)!
      plan.unshift({ lane: p.lane, dir: p.dir })
      k = p.from
    }
    plan.push({ lane: target.lane, dir: best.dir })
    v.plan = plan
    v.planEnd = { lane: target.lane, dir: best.dir, s: along(best.dir) }
    v.arrived = false
    return best.cost + v.lane.len - v.s
  }

  /**
   * Bring a taxi to the kerb near (x, z): it appears about `upstream` metres back along the roads leading to the
   * pickup point (out of sight in the haze) and drives straight there.
   */
  callTaxi(x: number, z: number, upstream = 150) {
    const taxis = this.vehicles.filter((v) => v.type === 'taxi' && !v.ridden)
    if (!taxis.length) return null
    const v = taxis.sort((a, b) => Number(a.active) - Number(b.active) || Math.hypot(b.x - x, b.z - z) - Math.hypot(a.x - x, a.z - z))[0]
    const target = this.nearestRoadPoint(x, z)
    if (!target) return null
    const dir: 1 | -1 = target.lane.oneway ?? (this.rnd() < 0.5 ? 1 : -1)
    const along = dir > 0 ? target.s : target.lane.len - target.s
    // walk back against the traffic, preferring the road that leads straight on
    const chain: { lane: Lane; dir: 1 | -1 }[] = [{ lane: target.lane, dir }]
    let back = along
    while (back < upstream && chain.length < 12) {
      const first = chain[0]
      const entry = first.dir > 0 ? first.lane.line[0] : first.lane.line[first.lane.line.length - 1]
      const h = laneAt(first.lane, first.dir > 0 ? 0 : first.lane.len)
      let pick: { lane: Lane; dir: 1 | -1; dot: number } | null = null
      for (const e of this.ends.get(this.key(entry)) ?? []) {
        if (e.lane === first.lane || e.lane.kind === 'rail' || !this.allowed(v, e.lane)) continue
        // arriving at the node means travelling +1 into its end, or -1 into its start
        const pdir: 1 | -1 = e.atStart ? -1 : 1
        if (e.lane.oneway && e.lane.oneway !== pdir) continue
        if (chain.some((c) => c.lane === e.lane)) continue
        const q = laneAt(e.lane, e.atStart ? 0 : e.lane.len)
        const dot = pdir * (q.hx * h.hx * first.dir + q.hz * h.hz * first.dir)
        if (!pick || dot > pick.dot) pick = { lane: e.lane, dir: pdir, dot }
      }
      if (!pick || pick.dot < -0.2) break
      chain.unshift({ lane: pick.lane, dir: pick.dir })
      back += pick.lane.len
    }
    const start = chain[0]
    v.lane = start.lane
    v.dir = start.dir
    v.s = chain.length === 1 ? Math.max(0, along - upstream) : Math.max(0, start.lane.len - (upstream - (back - start.lane.len)))
    v.v = v.vmax * 0.6
    v.dwell = 0
    v.active = true
    v.hold = false
    v.plan = chain.slice(1)
    v.planEnd = { lane: target.lane, dir, s: along }
    v.arrived = false
    this.pose(v)
    return v
  }

  /** Back to ambient traffic. */
  release(v: Vehicle) {
    v.ridden = false
    v.hold = false
    v.plan = undefined
    v.planEnd = undefined
    v.arrived = false
  }

  /** Give a streetcar its route (by the street its track runs down). */
  assignRoutes() {
    const cars = this.vehicles.filter((v) => v.type === 'streetcar')
    const served = ROUTES.filter((r) => this.lanes.some((l) => l.kind === 'rail' && l.name === r.street))
    cars.forEach((v, i) => {
      // most of them on Queen, where the player is
      v.route = i % 3 === 2 && served.length > 1 ? served[1 + (i % (served.length - 1))].route : (served[0]?.route ?? '501')
    })
  }
}
