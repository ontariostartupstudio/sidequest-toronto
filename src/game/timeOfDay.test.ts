import { describe, expect, it } from 'vitest'
import { clockLabel, clockOffset, mixFor, occupancy, skyAt, sunDirection, torontoHM } from './timeOfDay'

describe("Toronto's clock", () => {
  it('reads Toronto wall time in winter (EST) and summer (EDT)', () => {
    expect(torontoHM(Date.parse('2026-12-21T17:30Z'))).toEqual({ h: 12, m: 30 })
    expect(torontoHM(Date.parse('2026-07-01T17:30Z'))).toEqual({ h: 13, m: 30 })
    expect(clockLabel(Date.parse('2026-11-22T02:30Z'))).toBe('9:30 pm')
    expect(clockLabel(Date.parse('2026-11-22T05:05Z'))).toBe('12:05 am')
  })

  it('?clock= moves the clock to that Toronto time, the short way round', () => {
    const now = Date.parse('2026-11-22T02:30Z') // 9:30 pm in Toronto
    expect(clockLabel(now + clockOffset('22:15', now))).toBe('10:15 pm')
    expect(clockLabel(now + clockOffset('07:30', now))).toBe('7:30 am')
    expect(Math.abs(clockOffset('07:30', now))).toBeLessThanOrEqual(12 * 3600_000)
    expect(clockOffset('25:00', now)).toBe(0)
    expect(clockOffset(undefined, now)).toBe(0)
  })
})

describe('the sky', () => {
  it('blends by the sun height, dawn in the morning and dusk in the evening', () => {
    expect(mixFor(30, false)).toEqual({ a: 'day', b: 'day', t: 0 })
    expect(mixFor(-20, true)).toEqual({ a: 'night', b: 'night', t: 0 })
    expect(mixFor(2, true)).toMatchObject({ a: 'dawn', b: 'day', t: 0 })
    expect(mixFor(-2, false)).toMatchObject({ a: 'night', b: 'dusk', t: 0.5 })
  })

  it('points the light south at noon in the map frame (south is +z) and east in the morning (+x)', () => {
    const noon = sunDirection(180, 30)
    expect(noon.z).toBeGreaterThan(0.8)
    expect(noon.y).toBeCloseTo(0.5, 2)
    expect(sunDirection(90, 0).x).toBeGreaterThan(0.95)
  })

  it('is day at 1 pm and night at 10 pm in November, with fewer windows lit after midnight', () => {
    const day = skyAt(Date.parse('2026-11-21T18:00Z'), 'toronto') // 1 pm
    const night = skyAt(Date.parse('2026-11-22T03:00Z'), 'toronto') // 10 pm
    const late = skyAt(Date.parse('2026-11-22T08:00Z'), 'toronto') // 3 am
    expect(day.sunI).toBeGreaterThan(2)
    expect(day.lamps).toBeLessThan(0.2)
    expect(night.lamps).toBeGreaterThan(1.5)
    expect(night.windows).toBeGreaterThan(0.5)
    expect(late.windows).toBeLessThan(night.windows * 0.5)
    expect(occupancy(20)).toBe(1)
  })

  it('a pinned look ignores the clock', () => {
    const a = skyAt(Date.parse('2026-11-21T18:00Z'), 'night')
    const b = skyAt(Date.parse('2026-11-22T03:00Z'), 'night')
    expect(a.skyTop.getHex()).toBe(b.skyTop.getHex())
    expect(a.windows).toBe(b.windows)
  })
})
