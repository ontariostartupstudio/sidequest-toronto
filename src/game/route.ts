// Walks across the PATH's two levels: a route is a list of legs, each a walk on one level that may end by taking
// stairs (or the stairs down to St Andrew's platform). Player.tsx walks the legs one after another; the "Where to?"
// list (rides.ts) and the map view's taps plan them here.

import { MinHeap, pathLength, type GridNav, type Vec2 } from './nav'
import { floorOfLevel, type Link, type PathLevel } from './path'
import { navs, type Level } from './runtime'

/** One walk on one level; with `link`, it ends by taking those stairs. `path`: the walk as planned, when it was. */
export type Leg = { level: Level; x: number; z: number; link?: Link; path?: Vec2[] }
export type Route = { legs: Leg[]; length: number }

/** The PATH's two levels, which stairs join. */
export const isPathLevel = (l: string): l is PathLevel => l === 'path' || l === 'pathLower'
/** Stairs considered for a route between the levels (the best by straight-line distance, then walked for real). */
const STAIRS_TRIED = 3

/** A walk on one level and its length (Infinity when there's no way). */
const walk = (nav: GridNav, from: Vec2, to: Vec2) => {
  const path = nav.findPath(from, to)
  return { path: path ?? undefined, len: path ? pathLength(from, path) : Infinity }
}

/**
 * The way from `from` on `fromLevel` to `to` on `toLevel`: straight there on one level, or across the PATH's levels
 * by the stairs that make the walk shortest. `last` is taken at the end (the stairs down to a platform). Null when
 * there's no way.
 */
export function planRoute(fromLevel: Level, from: Vec2, toLevel: Level, to: Vec2, last?: Link): Route | null {
  if (fromLevel === toLevel) {
    const w = walk(navs[fromLevel], from, to)
    return w.len === Infinity ? null : { legs: [{ level: toLevel, x: to.x, z: to.z, link: last, path: w.path }], length: w.len }
  }
  const f = floorOfLevel(fromLevel)
  if (!f || !isPathLevel(toLevel)) return null
  const stairs = f.links
    .filter((l) => l.to.level === toLevel)
    .map((l) => ({ l, guess: Math.hypot(l.x - from.x, l.z - from.z) + Math.hypot(to.x - l.to.x, to.z - l.to.z) }))
    .sort((a, b) => a.guess - b.guess)
    .slice(0, STAIRS_TRIED)
  let best: Route | null = null
  for (const { l } of stairs) {
    const a = walk(navs[fromLevel], from, l)
    if (a.len === Infinity || (best && a.len >= best.length)) continue
    const b = walk(navs[toLevel], l.to, to)
    if (a.len + b.len < (best?.length ?? Infinity))
      best = {
        legs: [
          { level: fromLevel, x: l.x, z: l.z, link: l, path: a.path },
          { level: toLevel, x: to.x, z: to.z, link: last, path: b.path },
        ],
        length: a.len + b.len,
      }
  }
  return best
}

/**
 * Walking distance (metres) from one spot to every cell of both PATH levels, across the stairs: one search per level
 * (Dijkstra over the nav cells), so a list of destinations can show real distances without planning each walk.
 */
export function distancesFrom(level: PathLevel, from: Vec2) {
  const other: PathLevel = level === 'path' ? 'pathLower' : 'path'
  const here = flood(navs[level], [{ p: from, d: 0 }])
  const f = floorOfLevel(level)!
  const seeds = f.links.filter((l) => l.to.level === other).map((l) => ({ p: l.to, d: here(l) }))
  const there = flood(navs[other], seeds.filter((s) => s.d < Infinity))
  return (l: Level, p: Vec2) => (l === level ? here(p) : l === other ? there(p) : Infinity)
}

/** Dijkstra over a level's nav cells from several starting spots, each with a distance already walked. */
function flood(nav: GridNav, seeds: { p: Vec2; d: number }[]) {
  const { cols, rows, cell } = nav
  const dist = new Float32Array(cols * rows).fill(Infinity)
  const heap = new MinHeap()
  for (const s of seeds) {
    const q = nav.walkableAt(s.p) ? s.p : nav.nearestWalkable(s.p, 4)
    if (!q) continue
    const [c, r] = nav.toCell(q)
    const i = r * cols + c
    if (s.d < dist[i]) {
      dist[i] = s.d
      heap.push(i, s.d)
    }
  }
  const D = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
  ]
  const done = new Uint8Array(cols * rows)
  while (heap.size) {
    const i = heap.pop()
    if (done[i]) continue
    done[i] = 1
    const c = i % cols
    const r = (i - c) / cols
    for (const [dc, dr, k] of D) {
      const nc = c + dc
      const nr = r + dr
      if (!nav.walkable(nc, nr)) continue
      if (dc && dr && (!nav.walkable(c + dc, r) || !nav.walkable(c, r + dr))) continue
      const n = nr * cols + nc
      const d = dist[i] + k * cell
      if (d < dist[n]) {
        dist[n] = d
        heap.push(n, d)
      }
    }
  }
  return (p: Vec2) => {
    const q = nav.walkableAt(p) ? p : nav.nearestWalkable(p, 4)
    if (!q) return Infinity
    const [c, r] = nav.toCell(q)
    return dist[r * cols + c]
  }
}
