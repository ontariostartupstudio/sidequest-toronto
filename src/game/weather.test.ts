import { describe, expect, it } from 'vitest'
import pages from './fixtures/citypage.json'
import { classify, parseCityPage, parseSnowDepth, weatherLabel, windLabel } from './weather'
import { skyAt } from './timeOfDay'

// Real Environment Canada city-page responses, trimmed to what the game reads (saved 2026-11-21 ~10 pm Toronto):
// Toronto, and places where it was snowing, raining or foggy at the time.
const page = (id: keyof typeof pages) => parseCityPage(pages[id])!

describe('Environment Canada conditions', () => {
  it("reads Toronto's current conditions", () => {
    const c = page('on-143')
    expect(c.kind).toBe('clear')
    expect(c.text).toBe('Clear')
    expect(c.tempC).toBeCloseTo(4.6)
    expect(c.feelsC).toBe(-4)
    expect(weatherLabel(c)).toBe('5°C · Clear')
    expect(windLabel(c)).toBe('wind N 3 km/h') // bearing 4°
  })

  it('maps snow, rain, fog and cloud', () => {
    expect(page('on-104')).toMatchObject({ kind: 'snow', intensity: 0.45, cloud: 1 }) // Light Snow
    expect(page('nu-18')).toMatchObject({ kind: 'snow', intensity: 1 }) // Heavy Snow
    expect(page('bc-5')).toMatchObject({ kind: 'rain', intensity: 0.45 }) // Light Rain
    expect(page('on-108')).toMatchObject({ kind: 'rain', fog: true }) // Rain and Fog
    expect(page('on-125')).toMatchObject({ kind: 'fog', fog: true }) // Fog
    expect(page('bc-25')).toMatchObject({ kind: 'cloudy', cloud: 1 }) // Cloudy
    expect(page('bc-34')).toMatchObject({ kind: 'cloudy', cloud: 0.75 }) // Mostly Cloudy
    expect(page('nt-3')).toMatchObject({ kind: 'clear', cloud: 0.1 }) // Sunny
  })

  it('falls back to the hourly forecast when no condition was observed', () => {
    const c = page('ns-6')
    expect(c.text.length).toBeGreaterThan(0)
    expect(c.tempC).not.toBeNull()
  })

  it('knows freezing rain, thunder and shallow fog from the words', () => {
    expect(classify('Freezing Rain').kind).toBe('freezing')
    expect(classify('Ice Pellets').kind).toBe('freezing')
    expect(classify('Thunderstorm with Light Rainshowers').kind).toBe('storm')
    expect(classify('Shallow Fog')).toMatchObject({ kind: 'fog', intensity: 0.45 })
    expect(classify('Partly Cloudy')).toMatchObject({ kind: 'clear', cloud: 0.5 })
    expect(classify('Mist')).toMatchObject({ kind: 'fog', intensity: 0.45 })
    expect(classify('Haze')).toMatchObject({ kind: 'fog', intensity: 0.45 })
    expect(classify('Fog')).toMatchObject({ kind: 'fog', intensity: 0.8 })
  })

  it('returns null for an empty response, and reads snow on the ground', () => {
    expect(parseCityPage({ features: [] })).toBeNull()
    const day = (d: string, cm: number | null) => ({ properties: { LOCAL_DATE: `${d} 00:00:00`, SNOW_ON_GROUND: cm } })
    // the latest reading from today or yesterday counts
    expect(parseSnowDepth({ features: [day('2026-11-22', null), day('2026-11-21', 3)] }, '2026-11-22')).toBe(true)
    expect(parseSnowDepth({ features: [day('2026-11-22', 0), day('2026-11-21', 4)] }, '2026-11-22')).toBe(false)
    // 1 cm two days ago (Toronto City, 20 Nov 2026) is not snow on the ground on the 22nd
    expect(parseSnowDepth({ features: [day('2026-11-21', null), day('2026-11-20', 1)] }, '2026-11-22')).toBe(false)
    expect(parseSnowDepth({ features: [] }, '2026-11-22')).toBe(false)
    // and a thaw melts it
    expect(parseCityPage(pages['on-143'], true)!.snowOnGround).toBe(false)
    expect(parseCityPage(pages['on-104'], true)!.snowOnGround).toBe(true)
  })
})

describe('the sky in that weather', () => {
  const noon = Date.parse('2026-11-21T17:30Z')
  it('rain: no sun shadows, streaks, wet streets, fog closer', () => {
    const s = skyAt(noon, 'toronto', undefined, { ...page('bc-5'), windFrom: 225, windKmh: 25 })
    expect(s.shadow).toBe(0)
    expect(s.rain).toBeCloseTo(0.45)
    expect(s.wet).toBe(1)
    expect(s.fogFar).toBeLessThan(400)
    // a south-west wind blows towards the north-east: +x (east along Queen) and -z (north)
    expect(s.windX).toBeGreaterThan(0)
    expect(s.windZ).toBeLessThan(0)
  })
  it('snow: flakes and lying snow; fog: the fog closes to 90 m', () => {
    expect(skyAt(noon, 'toronto', undefined, page('on-104'))).toMatchObject({ snow: 0.45, cover: 0.6 })
    expect(skyAt(noon, 'toronto', undefined, page('on-125')).fogFar).toBe(90)
    expect(skyAt(noon, 'toronto', undefined, page('on-143'))).toMatchObject({ rain: 0, snow: 0, cover: 0 })
  })
})
