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
  /** only roads with a point inside this box carry traffic */
  region: { minX: number; maxX: number; minZ: number; maxZ: number }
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

  constructor(opts: TrafficOptions) {
    let seed = opts.seed ?? 12345
    this.rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const r = opts.region
    const inside = (line: Pt[]) => line.some(([x, z]) => x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ)
    for (const road of opts.roads) {
      if (!CAR_ROADS.has(road.kind) || road.line.length < 2 || !inside(road.line)) continue
      this.lanes.push(makeLane(this.lanes.length, road.line, road.kind, road.name, road.w, road.oneway))
    }
    const roadLanes = this.lanes.slice()
    for (const t of opts.tracks) {
      if (t.length < 2 || !inside(t)) continue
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
    for (const l of this.lanes) {
      if (l.kind !== 'rail') continue
      for (const s of stops) {
        const p = project(l, s.x, s.z)
        if (p.d < 9) l.stops.push({ s: p.s, routes: s.routes, name: s.name })
      }
      l.stops.sort((a, b) => a.s - b.s)
    }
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
    if (v.type === 'streetcar') return l.kind === 'rail' && !!v.route && l.name === ROUTES.find((r) => r.route === v.route)?.street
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
      // a dead end (or the edge of the mapped area): the vehicle is recycled out in the fog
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
   * One step. `player` is avoided (vehicles stop short of them); vehicles further than `range` from the player are
   * moved out into the fog near them.
   */
  update(dt: number, player: { x: number; z: number }, range = 480) {
    this.time += dt
    for (const v of this.vehicles) {
      if (!v.active) {
        // at the start, fill the whole neighbourhood; after that, new vehicles appear out in the fog
        const near = this.time < 0.5 ? 25 : range * 0.6
        if (this.time < 0.5 || Math.floor(this.time * 2) % 2 === 0) this.place(v, player.x, player.z, near, range)
        continue
      }
      if (Math.hypot(v.x - player.x, v.z - player.z) > range + 40) this.place(v, player.x, player.z, range * 0.55, range)
    }
    // leaders: vehicles on the same lane in the same direction, by distance travelled
    const groups = new Map<string, Vehicle[]>()
    for (const v of this.vehicles) {
      if (!v.active) continue
      // bikes share the lane with cars (no room to pass on Queen): one queue per lane and direction
      const k = `${v.lane.id}:${v.dir}`
      const g = groups.get(k) ?? []
      g.push(v)
      groups.set(k, g)
    }
    for (const g of groups.values()) g.sort((a, b) => a.s - b.s)
    for (const g of groups.values())
      for (let i = 0; i < g.length; i++) {
        const v = g[i]
        const spec = SPEC[v.type]
        if (v.dwell > 0) {
          v.dwell -= dt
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
        // the player: stop short of anyone standing in the lane ahead
        const hx = Math.cos(v.heading)
        const hz = Math.sin(v.heading)
        const ax = player.x - v.x
        const az = player.z - v.z
        const ahead = ax * hx + az * hz
        const side = Math.abs(-ax * hz + az * hx)
        if (ahead > 0 && ahead < 16 + v.len / 2 && side < v.wid / 2 + 0.9) gap = Math.min(gap, ahead - v.len / 2 - 1.2)
        const want = Math.max(0, Math.min(v.vmax, (gap - spec.gap) / spec.headway))
        v.v = want > v.v ? Math.min(want, v.v + spec.accel * dt) : Math.max(want, v.v - spec.decel * dt)
        if (gap < spec.gap * 0.5) v.v = 0
        v.s += v.v * dt
        if (v.s > v.lane.len) this.advance(v, v.s - v.lane.len)
        if (v.active) this.pose(v)
      }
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
