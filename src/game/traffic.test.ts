import { describe, expect, it } from 'vitest'
import { DATA, REGIONS, ROADS, SPAWN } from './level'
import { STREET_LIFE } from './streetLife'
import { Traffic } from './traffic'

const make = () =>
  new Traffic({
    roads: ROADS,
    tracks: DATA.tracks,
    signals: STREET_LIFE.furniture.filter((f) => f.k === 'signal').map((f) => [f.x, f.z]),
    regions: REGIONS.map((r) => ({ minX: r.minX - 300, maxX: r.maxX + 300, minZ: r.minZ - 150, maxZ: r.maxZ + 150 })),
    counts: { car: 30, taxi: 8, bus: 3, bike: 8, streetcar: 6 },
  })

describe('ambient traffic', () => {
  it('fills the street around the player and keeps its distance', () => {
    const t = make()
    const player = { x: SPAWN.x, z: SPAWN.z }
    const t0 = performance.now()
    for (let i = 0; i < 1200; i++) t.update(1 / 20, player)
    const ms = (performance.now() - t0) / 1200
    const active = t.vehicles.filter((v) => v.active)
    expect(active.length).toBeGreaterThan(t.vehicles.length * 0.6)
    for (const v of active) expect(Math.hypot(v.x - player.x, v.z - player.z)).toBeLessThan(560)
    // one simulation step stays cheap
    // generous: CI runners are slow and shared; a real regression (an O(n²) step) blows well past this
    expect(ms).toBeLessThan(8)
  })

  it('never stacks two vehicles in the same lane', () => {
    const t = make()
    const player = { x: 600, z: 0 }
    for (let i = 0; i < 1600; i++) {
      t.update(1 / 20, player)
      if (i % 40) continue
      const byLane = new Map<string, typeof t.vehicles>()
      for (const v of t.vehicles) {
        if (!v.active) continue
        const k = `${v.lane.id}:${v.dir}`
        byLane.set(k, [...(byLane.get(k) ?? []), v])
      }
      for (const g of byLane.values()) {
        g.sort((a, b) => a.s - b.s)
        for (let j = 1; j < g.length; j++) expect(g[j].s - g[j - 1].s - (g[j].len + g[j - 1].len) / 2).toBeGreaterThan(-0.5)
      }
    }
  })

  it('runs streetcars on their own street’s rails, one way per track, with a route sign', () => {
    const t = make()
    for (let i = 0; i < 600; i++) t.update(1 / 20, { x: SPAWN.x, z: SPAWN.z })
    const cars = t.vehicles.filter((v) => v.type === 'streetcar' && v.active)
    expect(cars.length).toBeGreaterThan(0)
    for (const v of cars) {
      expect(v.lane.kind).toBe('rail')
      expect(v.sign).toMatch(/^5\d\d /)
      if (v.lane.oneway) expect(v.dir).toBe(v.lane.oneway)
    }
    // Queen's two tracks run in opposite directions
    const queen = t.lanes.filter((l) => l.kind === 'rail' && l.name === 'Queen Street West' && l.oneway && l.len > 20)
    expect(new Set(queen.map((l) => Math.sign((l.line[l.line.length - 1][0] - l.line[0][0]) * l.oneway!)))).toEqual(new Set([1, -1]))
  })

  it('respects one-way streets', () => {
    const t = make()
    for (let i = 0; i < 800; i++) {
      t.update(1 / 20, { x: 700, z: 60 })
      for (const v of t.vehicles) if (v.active && v.lane.oneway) expect(v.dir).toBe(v.lane.oneway)
    }
  })

  it('stops short of the player standing in the road', () => {
    const t = make()
    const v = t.vehicles.find((q) => q.type === 'car')!
    const lane = t.lanes.find((l) => l.name === 'Queen Street West' && l.kind === 'secondary' && l.len > 120)!
    for (const q of t.vehicles) q.active = false
    Object.assign(v, { active: true, lane, dir: 1, s: 10, v: 10, dwell: 0 })
    t.update(0, { x: 1e6, z: 1e6 }, 1e9)
    // stand 30 m ahead, in its lane
    const player = { x: v.x + Math.cos(v.heading) * 30, z: v.z + Math.sin(v.heading) * 30 }
    for (let i = 0; i < 200; i++) t.update(1 / 20, player, 1e9)
    expect(Math.hypot(v.x - player.x, v.z - player.z)).toBeGreaterThan(v.len / 2 + 0.5)
    expect(v.v).toBeLessThan(0.5)
  })

  it('sends a called taxi to the player along the streets, then drives it to a destination', () => {
    const t = make()
    const player = { x: SPAWN.x, z: SPAWN.z }
    for (let i = 0; i < 100; i++) t.update(1 / 20, player)
    const taxi = t.callTaxi(player.x, player.z)!
    expect(taxi).toBeTruthy()
    const start = Math.hypot(taxi.x - player.x, taxi.z - player.z)
    expect(start).toBeGreaterThan(100)
    for (let i = 0; i < 20 * 120 && !taxi.arrived; i++) t.update(1 / 20, player)
    expect(taxi.arrived).toBe(true)
    expect(Math.hypot(taxi.x - player.x, taxi.z - player.z)).toBeLessThan(15)
    // aboard: drive to Queen & University
    taxi.ridden = true
    taxi.hold = false
    expect(t.routeTo(taxi, 1430, 14)).toBeGreaterThan(1000)
    for (let i = 0; i < 20 * 300 && !taxi.arrived; i++) t.update(1 / 20, { x: taxi.x, z: taxi.z })
    expect(taxi.arrived).toBe(true)
    expect(Math.hypot(taxi.x - 1430, taxi.z - 14)).toBeLessThan(25)
  })
})
