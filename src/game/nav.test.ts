import { describe, expect, it } from 'vitest'
import { PLACES, SPAWN } from './level'
import { levelOf, MISSIONS } from './missions'

/** Markers on the street (the PATH's are checked on their own floors in guide.test.ts). */
const MARKERS = [...MISSIONS.filter((m) => levelOf(m) === 'street'), ...PLACES]
import { convexPieces, pointInRing, signedArea } from './geom'
import { NavGrid, pathLength } from './nav'
import { BOUNDS, OBSTACLES, OUTSIDE } from './place'
import { navs, PLAYER_RADIUS } from './runtime'

/** The street's grid as the game loads it (baked, stored per tile). */
const nav = navs.street
/** Exact outlines at the player's own radius: no straight segment of a path may bring the body into a wall. */
const body = new NavGrid(BOUNDS, [...OBSTACLES, ...OUTSIDE], PLAYER_RADIUS, 0.5)
const spawn = { x: SPAWN.x, z: SPAWN.z }

describe('nav grid', () => {
  it('spawn and every marker are walkable', () => {
    expect(nav.walkableAt(spawn)).toBe(true)
    for (const m of MARKERS) expect(nav.walkableAt(m), m.id).toBe(true)
  })

  it('finds a path to every marker that never crosses a blocked cell', () => {
    for (const m of MARKERS) nav.findPath(spawn, m) // warm up the JIT so the timing below is steady-state
    for (const m of MARKERS) {
      const runs: number[] = []
      let path: ReturnType<typeof nav.findPath> = null
      for (let i = 0; i < 5; i++) {
        const t0 = performance.now()
        path = nav.findPath(spawn, m)
        runs.push(performance.now() - t0)
      }
      const ms = runs.sort((a, b) => a - b)[2] // median: one slow run on a shared CI machine is not a regression
      expect(path, m.id).not.toBeNull()
      let prev = spawn
      for (const p of path!) {
        expect(nav.lineClear(prev, p), `${m.id} segment`).toBe(true)
        expect(body.lineClear(prev, p), `${m.id} segment keeps the player off the walls`).toBe(true)
        prev = p
      }
      const end = path![path!.length - 1]
      expect(Math.hypot(end.x - m.x, end.z - m.z)).toBeLessThan(0.01)
      console.log(
        `${JSON.stringify(path!.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2)]))} ${m.id}: straight ${Math.hypot(m.x - spawn.x, m.z - spawn.z).toFixed(1)} m, path ${pathLength(spawn, path!).toFixed(1)} m, ${path!.length} waypoints, ${ms.toFixed(1)} ms`,
      )
      // 30 ms, except the walk to Wolseley St: its coarse route cuts through fenced back yards behind the houses
      // there, the corridor search finds no way, and the whole-map search runs (see PLAN.md, Known limits)
      // GitHub's shared runners are about 3x slower than a laptop (cat 41 ms, union 36 ms there on 2026-12-08)
      expect(ms, m.id).toBeLessThan((m.id === 'cat' ? 40 : 30) * (process.env.CI ? 3 : 1))
    }
  })

  it('the laneway marker is reached through the walkway, not through buildings', () => {
    const lane = MARKERS.find((m) => m.id === 'lane')!
    const path = nav.findPath(spawn, lane)!
    expect(pathLength(spawn, path)).toBeGreaterThan(Math.hypot(lane.x - spawn.x, lane.z - spawn.z))
  })

  it('a tap inside a building resolves to the nearest walkable spot outside it', () => {
    const b = OBSTACLES.find((o) => o.kind === 'building' && pointInRing(100, -20, o.poly))!
    expect(b, 'a building on the north side of Queen').toBeTruthy()
    const p = nav.nearestWalkable({ x: 100, z: -20 })
    expect(p).not.toBeNull()
    expect(nav.walkableAt(p!)).toBe(true)
    expect(pointInRing(p!.x, p!.z, b.poly)).toBe(false)
  })

  it('a tap outside the playable area clamps to its nearest edge', () => {
    // east of Bay, on Queen
    const q = nav.nearestWalkable({ x: BOUNDS.maxX + 200, z: 0 }, 30)
    expect(q).not.toBeNull()
    expect(q!.x).toBeGreaterThan(BOUNDS.maxX - 10)
    // between the two rectangles (south of Queen West, west of John St): onto John's west side
    const h = nav.nearestWalkable({ x: 1040, z: 400 }, 30)
    expect(h).not.toBeNull()
    expect(h!.x).toBeGreaterThan(1059)
    expect(Math.abs(h!.z - 400)).toBeLessThan(30)
  })

  it('agrees with a grid rasterised straight from the outlines, cell for cell', () => {
    const exact = new NavGrid(BOUNDS, [...OBSTACLES, ...OUTSIDE], PLAYER_RADIUS + 0.15, 0.5)
    let differ = 0
    let walk = 0
    for (let z = BOUNDS.minZ + 0.25; z < BOUNDS.maxZ; z += 0.5)
      for (let x = BOUNDS.minX + 0.25; x < BOUNDS.maxX; x += 0.5) {
        const p = { x, z }
        if (exact.walkableAt(p)) walk++
        if (exact.walkableAt(p) !== nav.walkableAt(p)) differ++
      }
    expect(walk).toBeGreaterThan(50000)
    expect(differ).toBe(0)
  })

  it('line of sight is blocked by real buildings and clear along the sidewalk', () => {
    expect(nav.lineClear(spawn, { x: 226, z: 43.2 })).toBe(false) // straight through the Queen frontage
    expect(nav.lineClear(spawn, { x: 203, z: 9 })).toBe(true)
  })
})

describe('convex pieces (physics colliders)', () => {
  it('splits an L-shaped footprint into convex pieces with the same area', () => {
    const L: [number, number][] = [
      [0, 0],
      [10, 0],
      [10, 4],
      [4, 4],
      [4, 10],
      [0, 10],
    ]
    const pieces = convexPieces(L)
    expect(pieces.length).toBeGreaterThanOrEqual(2)
    const total = pieces.reduce((s, p) => s + Math.abs(signedArea(p)), 0)
    expect(total).toBeCloseTo(Math.abs(signedArea(L)))
  })

  it('every real building splits into pieces that add up to its footprint', () => {
    for (const b of OBSTACLES.filter((o) => o.kind === 'building')) {
      const pieces = convexPieces(b.poly)
      const total = pieces.reduce((s, p) => s + Math.abs(signedArea(p)), 0)
      expect(total, b.id).toBeCloseTo(Math.abs(signedArea(b.poly)), 0)
    }
  })
})
