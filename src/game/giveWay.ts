// Who gives way when a walker and a vehicle meet in the road. Vehicles stop short of anyone standing in their lane
// ahead (traffic.ts); a walk blocked by traffic queued at a light waits it out (Player.tsx). The two rules together
// deadlock when the vehicle in the walker's way is the one stopped *for* the walker: each waits for the other. So a
// vehicle held by the walker is never waited for: the walker steps out of its lane, lets it pass, then walks on.

import type { Vec2 } from './nav'
import type { Vehicle } from './traffic'

/** How far ahead of its front a vehicle stops for someone in its lane (metres), and the margin either side of it. */
export const STOP_AHEAD = 16
export const STOP_SIDE = 0.9
/** Extra room between a stepped-aside walker and the edge of a vehicle's stopping envelope. */
const ASIDE_MARGIN = 0.6
/** How far out of the lane a walker looks for room to step aside (metres past the envelope edge). */
const ASIDE_REACH = 8
/**
 * A walker stepped aside waits this long at most for the vehicle to go by: longer than a light cycle (40 s) or a
 * streetcar's dwell, so only a vehicle that isn't going anywhere (a taxi held at the kerb) outlasts it.
 */
export const ASIDE_MAX_WAIT = 45
/** A spot to step aside to must stay out of moving vehicles' way for this long (seconds at their current speed). */
const ASIDE_LOOKAHEAD = 4

/** Along the vehicle's heading from its centre, and across it (signed: + is to its left in x/z). */
function frame(v: Vehicle, x: number, z: number) {
  const hx = Math.cos(v.heading)
  const hz = Math.sin(v.heading)
  const ax = x - v.x
  const az = z - v.z
  return { hx, hz, along: ax * hx + az * hz, across: -ax * hz + az * hx }
}

/**
 * Distance from the vehicle's centre to (x, z) along its heading when (x, z) is inside its stopping envelope (in its
 * lane, ahead of it, close enough that it stops), or null.
 */
export function stopsFor(v: Vehicle, x: number, z: number, reach = STOP_AHEAD): number | null {
  const f = frame(v, x, z)
  return f.along > 0 && f.along < reach + v.len / 2 && Math.abs(f.across) < v.wid / 2 + STOP_SIDE ? f.along : null
}

/** A vehicle the walker can't share space with: active, not the one they're riding. */
const solid = (v: Vehicle) => v.active && !v.ridden

/** (x, z) is inside the vehicle's body, with room for the walker. */
function inBody(v: Vehicle, x: number, z: number, pad = 0.5) {
  const f = frame(v, x, z)
  return Math.abs(f.along) < v.len / 2 + pad && Math.abs(f.across) < v.wid / 2 + pad
}

/** A vehicle (not one being ridden) touching the space around the walker. */
export function vehiclesInTheWay(vehicles: Vehicle[], x: number, z: number) {
  return vehicles.filter((v) => solid(v) && Math.hypot(v.x - x, v.z - z) < v.len / 2 + 2)
}

/**
 * The nearest spot beside a vehicle's lane, level with the walker, that's out of every vehicle's way: outside every
 * body and every stopping envelope, including where moving vehicles' envelopes will be in the next few seconds (so
 * not in the path of one coming the other way). `clear` says whether the walker can walk there in a straight line.
 */
export function stepAside(v: Vehicle, x: number, z: number, vehicles: Vehicle[], clear: (to: Vec2) => boolean): Vec2 | null {
  const f = frame(v, x, z)
  // the walker's spot on the vehicle's centreline, and the unit vector to its left
  const bx = v.x + f.hx * f.along
  const bz = v.z + f.hz * f.along
  const nx = -f.hz
  const nz = f.hx
  const near = v.wid / 2 + STOP_SIDE + ASIDE_MARGIN
  const mine = f.across >= 0 ? 1 : -1
  const free = (p: Vec2) =>
    vehicles.every((o) => !solid(o) || (stopsFor(o, p.x, p.z, STOP_AHEAD + o.v * ASIDE_LOOKAHEAD) === null && !inBody(o, p.x, p.z))) &&
    clear(p)
  let best: Vec2 | null = null
  for (const side of [mine, -mine]) {
    for (let d = near; d <= near + ASIDE_REACH; d += 0.5) {
      const p = { x: bx + nx * side * d, z: bz + nz * side * d }
      if (!free(p)) continue
      if (!best || Math.hypot(p.x - x, p.z - z) < Math.hypot(best.x - x, best.z - z)) best = p
      break
    }
  }
  return best
}

export type Blocked =
  /** the vehicle in the way stopped for the walker: step out of its lane to `to` and let it pass */
  | { kind: 'aside'; v: Vehicle; to: Vec2 }
  /** traffic in the way that will move on its own (queued at a light), or traffic keeping the walker from stepping
   * aside: wait for it (the caller checks again every half second, and gives up after a while) */
  | { kind: 'wait' }
  /** nothing to wait for: plan the walk again (or give up) */
  | { kind: 'replan' }

/** What a walk that can't move does, given the traffic around the walker. */
export function whenBlocked(vehicles: Vehicle[], x: number, z: number, clear: (to: Vec2) => boolean): Blocked {
  const near = vehiclesInTheWay(vehicles, x, z)
  if (!near.length) return { kind: 'replan' }
  // a vehicle held by the walker never moves while they wait for it
  const held = near.filter((v) => stopsFor(v, x, z) !== null).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))
  for (const v of held) {
    const to = stepAside(v, x, z, vehicles, clear)
    if (to) return { kind: 'aside', v, to }
  }
  // held, with nowhere to step right now (traffic passing on the other side): wait for room, which is looked for
  // again at every check, never for the held vehicle itself; with no other traffic about, nothing will make room
  return held.length === near.length ? { kind: 'replan' } : { kind: 'wait' }
}

/** A walker stepped aside for `v` can walk on: it's gone, or it has driven past them (or off, away from them). */
export function passed(v: Vehicle, x: number, z: number) {
  if (!v.active) return true
  const f = frame(v, x, z)
  return f.along < -(v.len / 2 + 1) || Math.hypot(v.x - x, v.z - z) > v.len / 2 + STOP_AHEAD + 4
}
