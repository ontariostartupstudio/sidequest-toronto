import { describe, expect, it } from 'vitest'
import { DATA, REGIONS, ROADS } from './level'
import { STREET_LIFE } from './streetLife'
import { Traffic, laneAt, type Vehicle } from './traffic'
import { ASIDE_MAX_WAIT, passed, stopsFor, whenBlocked } from './giveWay'
import type { Vec2 } from './nav'

const make = () =>
  new Traffic({
    roads: ROADS,
    tracks: DATA.tracks,
    signals: STREET_LIFE.furniture.filter((f) => f.k === 'signal').map((f) => [f.x, f.z]),
    regions: REGIONS.map((r) => ({ minX: r.minX - 300, maxX: r.maxX + 300, minZ: r.minZ - 150, maxZ: r.maxZ + 150 })),
    counts: { car: 30, taxi: 8, bus: 3, bike: 8, streetcar: 6 },
  })

/** The walker's body can't overlap a vehicle's (the kinematic colliders in PhysicsLayer.tsx). */
const hits = (v: Vehicle, x: number, z: number) => {
  const hx = Math.cos(v.heading)
  const hz = Math.sin(v.heading)
  const along = (x - v.x) * hx + (z - v.z) * hz
  const across = -(x - v.x) * hz + (z - v.z) * hx
  return Math.abs(along) < v.len / 2 + 0.35 && Math.abs(across) < v.wid / 2 + 0.35
}

/**
 * A walker heading for `goal` in a straight line at 1.4 m/s, with Player.tsx's rules when it can't move: checked
 * every half second, step aside / wait (30 s at most) / re-plan once, then give up. Returns the seconds it took, or
 * null if it gave up or ran out of time.
 */
function walk(t: Traffic, from: Vec2, goal: Vec2, limit = 180) {
  const me = { ...from }
  const dt = 1 / 20
  let stuck = 0
  let waited = 0
  let repaths = 0
  let aside: { v: Vehicle; to: Vec2; waited: number } | null = null
  for (let time = 0; time < limit; time += dt) {
    t.update(dt, me, 1e9)
    if (Math.hypot(goal.x - me.x, goal.z - me.z) < 0.5) return time
    if (aside) {
      aside.waited += dt
      if (passed(aside.v, me.x, me.z)) aside = null
      else if (aside.waited > ASIDE_MAX_WAIT) return null
    }
    const to = aside?.to ?? goal
    const d = Math.hypot(to.x - me.x, to.z - me.z)
    if (d < 0.05) continue
    const step = Math.min(d, 1.4 * dt)
    const next = { x: me.x + ((to.x - me.x) / d) * step, z: me.z + ((to.z - me.z) / d) * step }
    if (!t.vehicles.some((v) => v.active && hits(v, next.x, next.z))) {
      Object.assign(me, next)
      stuck = 0
      continue
    }
    if ((stuck += dt) <= 0.5) continue
    stuck = 0
    const b = whenBlocked(t.vehicles, me.x, me.z, () => true)
    if (b.kind === 'aside') aside = { v: b.v, to: b.to, waited: 0 }
    else if (b.kind === 'wait' && waited < 30) waited += 0.5
    else if (repaths++ >= 1) return null
  }
  return null
}

describe('giving way between a walker and a vehicle stopped for them', () => {
  it('a walker heading down the streetcar lane gets past the streetcar that stopped for them (no deadlock)', () => {
    // the review's repro: from spawn the Raccoon heist walk runs west along Queen's eastbound track, into a 501
    const t = make()
    const lane = t.lanes.find((l) => l.kind === 'rail' && l.name === 'Queen Street West' && l.oneway && l.len > 80)!
    const car = t.vehicles.find((v) => v.type === 'streetcar')!
    for (const v of t.vehicles) v.active = false
    Object.assign(car, { active: true, lane, dir: lane.oneway!, s: 20, v: 8, dwell: 0, stopAt: lane.stops.length + 1 })
    t.update(0, { x: 1e6, z: 1e6 }, 1e9)
    // 40 m ahead of it on the rails, walking back along them to 40 m behind where it started
    const along = (s: number) => {
      const p = laneAt(lane, car.dir > 0 ? s : lane.len - s)
      return { x: p.x, z: p.z }
    }
    const from = along(Math.min(lane.len - 1, 20 + 40))
    const goal = along(0)
    expect(Math.hypot(from.x - goal.x, from.z - goal.z)).toBeGreaterThan(40)
    // the streetcar does stop for the walker in its lane
    for (let i = 0; i < 20 * 20; i++) t.update(1 / 20, from, 1e9)
    expect(stopsFor(car, from.x, from.z)).not.toBeNull()
    expect(car.v).toBeLessThan(0.1)
    // the walk gets through, well inside the 30 s a walk used to wait before giving up
    const took = walk(t, from, goal)
    expect(took).not.toBeNull()
    expect(took!).toBeLessThan(60)
  })

  it('still waits for traffic that is not stopped for the walker', () => {
    const t = make()
    const lane = t.lanes.find((l) => l.name === 'Queen Street West' && l.kind === 'secondary' && l.len > 120)!
    const v = t.vehicles.find((q) => q.type === 'car')!
    for (const q of t.vehicles) q.active = false
    Object.assign(v, { active: true, lane, dir: 1, s: 60, v: 0, dwell: 0 })
    t.update(0, { x: 1e6, z: 1e6 }, 1e9)
    // standing right behind it: in the way, but not in front of it
    const me = { x: v.x - Math.cos(v.heading) * (v.len / 2 + 1), z: v.z - Math.sin(v.heading) * (v.len / 2 + 1) }
    expect(stopsFor(v, me.x, me.z)).toBeNull()
    expect(whenBlocked(t.vehicles, me.x, me.z, () => true).kind).toBe('wait')
  })

  it('steps aside out of every vehicle’s way, onto ground the walker can reach', () => {
    const t = make()
    const lane = t.lanes.find((l) => l.name === 'Queen Street West' && l.kind === 'secondary' && l.len > 120)!
    const v = t.vehicles.find((q) => q.type === 'car')!
    for (const q of t.vehicles) q.active = false
    Object.assign(v, { active: true, lane, dir: 1, s: 60, v: 0, dwell: 0 })
    t.update(0, { x: 1e6, z: 1e6 }, 1e9)
    const me = { x: v.x + Math.cos(v.heading) * (v.len / 2 + 1), z: v.z + Math.sin(v.heading) * (v.len / 2 + 1) }
    const b = whenBlocked(t.vehicles, me.x, me.z, () => true)
    expect(b.kind).toBe('aside')
    if (b.kind !== 'aside') return
    expect(stopsFor(v, b.to.x, b.to.z)).toBeNull()
    expect(Math.hypot(b.to.x - me.x, b.to.z - me.z)).toBeLessThan(v.wid / 2 + 3)
    // nowhere reachable to step to: not stuck waiting on it
    expect(whenBlocked(t.vehicles, me.x, me.z, () => false).kind).toBe('replan')
    const other = t.vehicles.find((q) => q.type === 'car' && q !== v)!
    Object.assign(other, { active: true, lane, dir: 1, s: v.s + v.len / 2 + 4, v: 0, dwell: 0 })
    t.update(0, { x: 1e6, z: 1e6 }, 1e9)
    expect(stopsFor(other, me.x, me.z)).toBeNull()
    // …but with other traffic about, room to step aside may open up: wait and look again (not a give-up)
    expect(whenBlocked(t.vehicles, me.x, me.z, () => false).kind).toBe('wait')
    expect(whenBlocked(t.vehicles, me.x, me.z, () => true).kind).toBe('aside')
  })
})
