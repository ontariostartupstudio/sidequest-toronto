// "Which way?" on a mission: the way to where you're going, drawn on the ground for ten seconds (world/Guide.tsx
// draws it). Where the way goes between the street and the PATH or takes a train, there's no line to draw: it's said
// in words instead.

import type { Spot } from './guide'
import type { Vec2 } from './nav'
import { player, type Level } from './runtime'
import { isPathLevel, planRoute } from './route'

/** How long the way stays drawn. */
export const WAY_MS = 10_000
/** Dots along the way, a dot every this many metres. */
export const WAY_STEP = 1.6

export const wayHint = { until: 0, legs: [] as { level: Level; pts: Vec2[] }[], version: 0 }

/** Draw the way to `to` for ten seconds; or, where none can be drawn from here, `way` in words (for a toast). */
export function showWay(to: Spot, way: string): string | null {
  const from = { x: player.pos.x, z: player.pos.z }
  const same = player.level === to.level || (isPathLevel(player.level) && isPathLevel(to.level))
  const route = same ? planRoute(player.level, from, to.level, to) : null
  if (!route) return way
  let start: Vec2 = from
  wayHint.legs = route.legs.map((l) => {
    const pts = dots(start, l.path ?? [{ x: l.x, z: l.z }])
    start = l.link ? l.link.to : { x: l.x, z: l.z }
    return { level: l.level, pts }
  })
  wayHint.until = performance.now() + WAY_MS
  wayHint.version++
  return null
}

/** Points every WAY_STEP metres along a walk. */
export function dots(from: Vec2, path: Vec2[]): Vec2[] {
  const out: Vec2[] = []
  let a = from
  let carry = WAY_STEP
  for (const b of path) {
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    let t = carry
    while (t <= len) {
      out.push({ x: a.x + ((b.x - a.x) * t) / len, z: a.z + ((b.z - a.z) * t) / len })
      t += WAY_STEP
    }
    carry = t - len
    a = b
  }
  return out
}
