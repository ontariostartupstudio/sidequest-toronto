// Where the sun is over Toronto at a given moment, worked out on the device (no network): the standard low-precision
// solar position (the Astronomical Almanac's, good to about 0.01° this century), and sunrise and sunset from it.

const RAD = Math.PI / 180

/** The sun's height above the horizon and its compass bearing (from north, clockwise), both in degrees. */
export function sunPosition(ms: number, lat: number, lon: number): { elevation: number; azimuth: number } {
  const d = ms / 86400000 + 2440587.5 - 2451545.0 // days since J2000.0
  const g = (357.529 + 0.98560028 * d) * RAD // mean anomaly
  const q = 280.459 + 0.98564736 * d // mean longitude, degrees
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD // ecliptic longitude
  const e = (23.439 - 0.00000036 * d) * RAD // obliquity
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L))
  const dec = Math.asin(Math.sin(e) * Math.sin(L))
  const gmst = (280.46061837 + 360.98564736629 * d) * RAD
  const ha = gmst + lon * RAD - ra // local hour angle
  const phi = lat * RAD
  const sinEl = Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(ha)
  const el = Math.asin(Math.max(-1, Math.min(1, sinEl)))
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(phi) - Math.sin(phi) * Math.cos(ha))
  return { elevation: el / RAD, azimuth: ((az / RAD) % 360 + 360) % 360 }
}

/** The sun's centre is this far below the horizon at sunrise and sunset (refraction plus its radius). */
const HORIZON = -0.833

/** The first sunrise after `fromMs` and the sunset after it (ms). Searched minute by minute, then to the second. */
export function sunTimes(fromMs: number, lat: number, lon: number): { rise: number; set: number } {
  const crossing = (start: number, up: boolean) => {
    const above = (t: number) => sunPosition(t, lat, lon).elevation > HORIZON
    let t = start
    for (let i = 0; i < 48 * 60; i++, t += 60000) {
      if (above(t) !== above(t + 60000) && above(t + 60000) === up) {
        let a = t
        let b = t + 60000
        while (b - a > 1000) {
          const m = (a + b) / 2
          if (above(m) === up) b = m
          else a = m
        }
        return b
      }
    }
    return NaN
  }
  const rise = crossing(fromMs, true)
  return { rise, set: crossing(rise, false) }
}
