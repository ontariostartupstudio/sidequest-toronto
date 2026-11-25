// "Show the way" missions: someone lost walks with you. They follow a few metres behind along the way you walked (a
// trail of your footsteps, so they take the same doors, stairs and crossings), call out when you get too far ahead,
// and stop and wait where they are if you leave them behind; walk back to them and they follow again. Stairs, a
// station's entrance and the subway take them along when they're with you. Pure logic: world/Guide.tsx draws them
// and steps this every frame, and the HUD shows what it returns.

import type { Vec2 } from './nav'
import type { Level } from './runtime'

export type Spot = { level: Level; x: number; z: number }

/** The look of the person you're walking with (the player's figure in other clothes). */
export type Outfit = { jacket: number; pants: number; hat: number | null; pack: number | null }

export type GuideDef = {
  /** where they want to go: within `r` metres of it (on either PATH floor with `anyPath`) and they're there */
  to: Spot & { r: number; label: string; anyPath?: boolean }
  /** who they are, for "Waiting for you" lines: "the visitor" */
  who: string
  outfit: Outfit
  /** a countdown (seconds of game time); at zero they're late, and arriving still counts at the `late` reward */
  seconds?: number
  late?: { reward: number; quote: string }
  /** in rain: they won't walk along the street, only the few metres from where they were waiting */
  dry?: boolean
  /** "Which way?" where no line can be drawn (a subway ride on the way): the way, in words */
  way: string
}

/** They stop this far behind you. */
export const KEEP = 2.2
/** Further than this and they call out ("Wait up!"). */
export const CALL = 12
/** Further than this (or out of sight on another level) and they stop and wait. */
export const LOSE = 30
/** Come back this close to someone waiting and they follow again. */
export const RESUME = 25
/** Stairs, a station entrance or a subway ride take them along when they're this close. */
export const CARRY = 15
/** In rain, how far from where they waited they'll step out onto the street. */
export const DRY_LEASH = 14
/** A hurried walk: faster than your walk, slower than your run. */
export const FOLLOW_MAX = 4.4
/** A move further than this in one frame is a jump (stairs, an entrance, a ride's end). */
const JUMP = 8
const TRAIL_STEP = 0.6

export type FollowMode = 'near' | 'behind' | 'waiting'
/** Why they're waiting: you went too far, or (in rain) out into it. */
export type WaitWhy = 'far' | 'dry' | null

export const guide = {
  level: 'street' as Level,
  x: 0,
  z: 0,
  heading: 0,
  /** metres a second, this frame (the figure's walk) */
  speed: 0,
  mode: 'near' as FollowMode,
  why: null as WaitWhy,
  /** where they were waiting when you met them */
  start: { level: 'street' as Level, x: 0, z: 0 },
  /** your footsteps since they last caught up, oldest first: they walk these */
  trail: [] as Vec2[],
  /** where you were last frame */
  last: { level: 'street' as Level, x: 0, z: 0 },
  left: null as number | null,
  /** seconds since the trail was last checked for a short cut */
  recheck: 0,
}

export function resetGuide(start: Spot, player: Spot, seconds?: number) {
  Object.assign(guide, {
    level: start.level,
    x: start.x,
    z: start.z,
    heading: Math.atan2(player.z - start.z, player.x - start.x),
    speed: 0,
    mode: 'near',
    why: null,
    start: { ...start },
    trail: [],
    last: { ...player },
    left: seconds ?? null,
    recheck: 0,
  })
}

/** What the HUD shows, and whether they've arrived. */
export type GuideView = { gap: number; follow: FollowMode; why: WaitWhy; left: number | null; late: boolean; arrived: boolean }

const isPath = (l: Level) => l === 'path' || l === 'pathLower'
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)

/** In rain, a dry walker won't go along the street this far from where they waited. */
const outInTheRain = (def: GuideDef, p: Spot) =>
  !!def.dry && p.level === 'street' && !(guide.start.level === 'street' && dist(p, guide.start) <= DRY_LEASH)

/**
 * One frame. `p`: where the player is. `findPath`: the walk between two spots on a level (used when they pick up
 * following again, and to cut a trail that loops back on itself).
 */
export function stepGuide(def: GuideDef, dt: number, p: Spot, findPath: (level: Level, from: Vec2, to: Vec2) => Vec2[] | null): GuideView {
  const g = guide
  // ---- you took stairs, an entrance or a train: they come along if they were with you ----
  const jumped = p.level !== g.last.level || dist(p, g.last) > JUMP
  if (jumped) {
    const withYou = g.mode !== 'waiting' && g.level === g.last.level && dist(g, g.last) <= CARRY
    if (withYou && !outInTheRain(def, p)) {
      g.level = p.level
      g.x = p.x
      g.z = p.z
    } else if (withYou) {
      g.mode = 'waiting'
      g.why = 'dry'
    }
    g.trail = []
  }
  g.last = { level: p.level, x: p.x, z: p.z }

  const same = g.level === p.level
  let d = same ? dist(g, p) : Infinity
  if (g.mode === 'waiting') {
    if (same && d <= RESUME && !outInTheRain(def, p)) {
      g.mode = 'near'
      g.why = null
      g.trail = findPath(g.level, g, p) ?? []
    }
  } else if (d > LOSE) {
    g.mode = 'waiting'
    g.why = 'far'
    g.trail = []
  } else if (outInTheRain(def, p) && dist(p, g) > KEEP + 1) {
    // they stop at the door and won't come out
    g.mode = 'waiting'
    g.why = 'dry'
    g.trail = []
  }

  g.speed = 0
  if (g.mode !== 'waiting') {
    // your footsteps, for them to walk
    const tail = g.trail[g.trail.length - 1] ?? g
    if (!jumped && dist(tail, p) >= TRAIL_STEP) g.trail.push({ x: p.x, z: p.z })
    // a trail much longer than the way between you (you doubled back): walk the short way instead
    g.recheck += dt
    if (g.recheck > 1 && g.trail.length > 4) {
      g.recheck = 0
      let len = dist(g, g.trail[0])
      for (let i = 1; i < g.trail.length; i++) len += dist(g.trail[i - 1], g.trail[i])
      if (len > d * 1.6 + 6) {
        const short = findPath(g.level, g, p)
        if (short) g.trail = short
      }
    }
    // keep a step behind: hurry when you pull ahead, ease in as they catch up
    const speed = Math.min(FOLLOW_MAX, Math.max(0, (d - KEEP) * 1.5))
    let budget = speed * dt
    while (budget > 1e-6) {
      const t = g.trail[0] ?? p
      const left = dist(g, t)
      if (left < 1e-3) {
        if (!g.trail.length) break
        g.trail.shift()
        continue
      }
      const step = Math.min(budget, left)
      g.heading = Math.atan2(t.z - g.z, t.x - g.x)
      g.x += ((t.x - g.x) / left) * step
      g.z += ((t.z - g.z) / left) * step
      budget -= step
      if (step === left && g.trail.length) g.trail.shift()
      if (!g.trail.length && dist(g, p) <= KEEP) break
    }
    g.speed = dt > 0 ? speed : 0
    d = dist(g, p)
    g.mode = d > CALL ? 'behind' : 'near'
  }

  if (g.left !== null) g.left = Math.max(0, g.left - dt)
  const to = def.to
  const onLevel = to.anyPath ? isPath(g.level) : g.level === to.level
  return {
    gap: Number.isFinite(d) ? Math.round(d) : Infinity,
    follow: g.mode,
    why: g.why,
    left: g.left === null ? null : Math.ceil(g.left),
    late: g.left === 0,
    arrived: g.mode !== 'waiting' && onLevel && dist(g, to) <= to.r,
  }
}
