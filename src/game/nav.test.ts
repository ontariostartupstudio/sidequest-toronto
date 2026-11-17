import { describe, expect, it } from 'vitest'
import { BOUNDS, MARKERS, OBSTACLES, SPAWN } from './level'
import { NavGrid, pathLength } from './nav'
import { PLAYER_RADIUS } from './runtime'

const nav = new NavGrid(BOUNDS, OBSTACLES, PLAYER_RADIUS + 0.15, 0.5)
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
        prev = p
      }
      const end = path![path!.length - 1]
      expect(Math.hypot(end.x - m.x, end.z - m.z)).toBeLessThan(0.01)
      console.log(
        `${JSON.stringify(path!.map((q) => [+q.x.toFixed(2), +q.z.toFixed(2)]))} ${m.id}: straight ${Math.hypot(m.x - spawn.x, m.z - spawn.z).toFixed(1)} m, path ${pathLength(spawn, path!).toFixed(1)} m, ${path!.length} waypoints, ${ms.toFixed(1)} ms`,
      )
      expect(ms).toBeLessThan(30)
    }
  })

  it('the laneway marker is reached through the walkway, not through buildings', () => {
    const lane = MARKERS.find((m) => m.id === 'lane')!
    const path = nav.findPath(spawn, lane)!
    expect(pathLength(spawn, path)).toBeGreaterThan(Math.hypot(lane.x - spawn.x, lane.z - spawn.z))
  })

  it('a tap inside a building resolves to the nearest walkable spot outside it', () => {
    const b = OBSTACLES.find((o) => o.kind === 'building' && o.id.startsWith('n-b'))!
    const p = nav.nearestWalkable({ x: b.x, z: b.z + b.hz - 0.5 })
    expect(p).not.toBeNull()
    expect(nav.walkableAt(p!)).toBe(true)
    expect(Math.abs(p!.x - b.x) <= b.hx + 2 && Math.abs(p!.z - b.z) <= b.hz + 2).toBe(true)
  })

  it('a tap outside the block clamps to the nearest edge', () => {
    const q = nav.nearestWalkable({ x: BOUNDS.maxX + 200, z: 0 }, 30)
    expect(q).not.toBeNull()
    expect(q!.x).toBeGreaterThan(BOUNDS.maxX - 2)
  })

  it('line of sight respects clearance at building corners', () => {
    // walkway between two north-side rows: a diagonal that shaves the corner must be rejected
    expect(nav.lineClear({ x: -20, z: -9 }, { x: -17.6, z: -29 })).toBe(false)
    expect(nav.lineClear({ x: -20, z: -9 }, { x: -20, z: -30 })).toBe(true)
  })
})
