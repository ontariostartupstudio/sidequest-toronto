import { describe, expect, it } from 'vitest'
import { pointInRing } from './geom'
import { navs } from './runtime'
import { at, DWELL_S, OSGOODE, PLATFORM_HALF_W, PLATFORM_RING, SUBWAY, TRACK_V, trainAt } from './subway'

describe('Osgoode station', () => {
  it('sits where OpenStreetMap has the platform, under Queen & University', () => {
    // the centre of the platform outline is inside our platform, and the platform is the real ~8 m island
    const [cx, cz] = SUBWAY.platform.slice(0, 4).reduce(([x, z], [px, pz]) => [x + px / 4, z + pz / 4], [0, 0])
    expect(pointInRing(cx, cz, PLATFORM_RING)).toBe(true)
    expect(PLATFORM_HALF_W * 2).toBeGreaterThan(6)
    expect(PLATFORM_HALF_W * 2).toBeLessThan(10)
    expect(SUBWAY.entrances.length).toBeGreaterThanOrEqual(3)
  })

  it('lets the player walk the platform but not onto the tracks', () => {
    const [px, pz] = at(10, 0)
    expect(navs.osgoode.walkableAt({ x: px, z: pz })).toBe(true)
    for (const dir of ['sb', 'nb'] as const) {
      const [tx, tz] = at(10, TRACK_V[dir])
      expect(navs.osgoode.walkableAt({ x: tx, z: tz })).toBe(false)
    }
  })

  it('runs trains in, holds them with doors open, and sends them off on time', () => {
    const dep = OSGOODE.times.weekday.sb.find((t) => t > 12 * 3600)!
    const clock = (secs: number) => ({ secs, day: 'weekday' as const })
    const rolling = trainAt('sb', clock(dep - DWELL_S - 6))!
    const stopped = trainAt('sb', clock(dep - DWELL_S / 2))!
    const leaving = trainAt('sb', clock(dep + 6))!
    expect(rolling.doorsOpen).toBe(false)
    expect(stopped.doorsOpen).toBe(true)
    expect(leaving.doorsOpen).toBe(false)
    // southbound: moving towards +u, stopped with its front at the south end
    expect(rolling.u).toBeLessThan(stopped.u)
    expect(leaving.u).toBeGreaterThan(stopped.u)
    // the real timetable runs Line 1 every few minutes at midday
    const gaps = OSGOODE.times.weekday.sb.filter((t) => t > 12 * 3600 && t < 13 * 3600)
    expect(gaps.length).toBeGreaterThan(8)
  })
})
