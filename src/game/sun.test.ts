import { describe, expect, it } from 'vitest'
import { sunPosition, sunTimes } from './sun'

// Queen & Bathurst, the map's origin
const LAT = 43.6472
const LON = -79.404

// Reference times in UTC. Environment Canada's Toronto city page (riseSet, read 2026-11-21) and the US Naval
// Observatory's rise/set service (aa.usno.navy.mil/api/rstt, for the same coordinates) for the solstices and equinoxes.
const REF: [string, string, string, string][] = [
  ['Environment Canada', '2026-11-22T05:00Z', '2026-11-22T12:20Z', '2026-11-22T21:47Z'],
  ['USNO', '2026-03-20T05:00Z', '2026-03-20T11:21Z', '2026-03-20T23:30Z'],
  ['USNO', '2026-06-21T05:00Z', '2026-06-21T09:36Z', '2026-06-22T01:03Z'],
  ['USNO', '2026-09-22T05:00Z', '2026-09-22T11:05Z', '2026-09-22T23:15Z'],
  ['USNO', '2026-12-21T05:00Z', '2026-12-21T12:48Z', '2026-12-21T21:44Z'],
]

describe('sun over Toronto', () => {
  for (const [src, from, rise, set] of REF) {
    it(`rise and set on ${from.slice(0, 10)} within 2 minutes of ${src}`, () => {
      const t = sunTimes(Date.parse(from), LAT, LON)
      expect(Math.abs(t.rise - Date.parse(rise)) / 60000).toBeLessThan(2)
      expect(Math.abs(t.set - Date.parse(set)) / 60000).toBeLessThan(2)
    })
  }

  it('stands due south, at about 23° up, at winter-solstice noon', () => {
    // solar noon in Toronto on 21 Dec is about 12:17 EST (17:17 UTC)
    const p = sunPosition(Date.parse('2026-12-21T17:17Z'), LAT, LON)
    expect(Math.abs(p.azimuth - 180)).toBeLessThan(2)
    expect(p.elevation).toBeGreaterThan(22)
    expect(p.elevation).toBeLessThan(24)
  })

  it('rises north of east in June and south of east in December', () => {
    expect(sunPosition(Date.parse('2026-06-21T09:40Z'), LAT, LON).azimuth).toBeLessThan(65)
    expect(sunPosition(Date.parse('2026-12-21T12:52Z'), LAT, LON).azimuth).toBeGreaterThan(115)
  })
})
