// Toronto bay-and-gable houses: footprints on the residential side streets get a steep gable facing the street
// (one per house in a terrace), a two-storey canted bay window on one side of the front and a porch over the door
// on the other. Pure geometry here; Buildings.tsx draws it and level.ts makes the bays solid.

import { pointInRing, signedArea, type Pt, type Ring } from './geom'
import type { Road } from './level'
import { nearestRoad } from './streetLife'

export type House = {
  /** front wall: start point, unit direction along it, inward depth direction (away from the street) */
  o: Pt
  u: Pt
  v: Pt
  /** extent along u and depth along v, in that frame */
  u0: number
  u1: number
  depth: number
  /** wall top; the ridges reach the building's full height */
  eave: number
  units: number
  bays: Ring[]
  porches: { ring: Ring; posts: Pt[] }[]
  /** 0..1 per house, for colours */
  seed: number
}

const UNIT_W = 5.6
const BAY_W = 2.5
const BAY_D = 0.75

/**
 * A low building on a side street, away from any main-street frontage: drawn as housing (no shopfronts), whether
 * or not its footprint is simple enough for gables.
 */
export function onSideStreet(poly: Ring, h: number, roads: Road[]) {
  if (h > 13.5) return false
  let cx = 0
  let cz = 0
  for (const [x, z] of poly) {
    cx += x / poly.length
    cz += z / poly.length
  }
  const near = nearestRoad(cx, cz, roads.filter((r) => r.w >= 7))
  if (near.road.kind === 'secondary' || near.d > 30) return false
  // nothing on a main-street frontage is housing, whatever its nearest side street says
  const mains = roads.filter((r) => r.kind === 'secondary')
  return !poly.some(([x, z]) => {
    const m = nearestRoad(x, z, mains)
    return m.d - m.road.w / 2 < 12
  })
}

/** The bay-and-gable treatment for a footprint, or null if it isn't a simple house on a residential street. */
export function houseFor(poly: Ring, h: number, roads: Road[], key: number): House | null {
  if (h < 5 || h > 13.5) return null
  const area = Math.abs(signedArea(poly))
  if (area < 40 || area > 420 || !onSideStreet(poly, h, roads)) return null
  let cx = 0
  let cz = 0
  for (const [x, z] of poly) {
    cx += x / poly.length
    cz += z / poly.length
  }
  const streets = roads.filter((r) => r.w >= 7)
  const near = nearestRoad(cx, cz, streets)
  if (near.road.kind === 'secondary' || near.d > 22) return null
  const tx = (near.q[0] - cx) / (near.d || 1)
  const tz = (near.q[1] - cz) / (near.d || 1)
  // the front wall: the longest edge that faces the street
  let best = -1
  let bestLen = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 3) continue
    let nx = (b[1] - a[1]) / len
    let nz = -(b[0] - a[0]) / len
    if (pointInRing((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05, poly)) {
      nx = -nx
      nz = -nz
    }
    if (nx * tx + nz * tz > 0.8 && len > bestLen) {
      best = i
      bestLen = len
    }
  }
  if (best < 0) return null
  const a = poly[best]
  const b = poly[(best + 1) % poly.length]
  const u: Pt = [(b[0] - a[0]) / bestLen, (b[1] - a[1]) / bestLen]
  let v: Pt = [-u[1], u[0]]
  if (!pointInRing((a[0] + b[0]) / 2 + v[0] * 0.05, (a[1] + b[1]) / 2 + v[1] * 0.05, poly)) v = [-v[0], -v[1]]
  // the footprint in the front wall's frame; only near-rectangular ones get gables
  let u0 = Infinity
  let u1 = -Infinity
  let v0 = Infinity
  let v1 = -Infinity
  for (const [x, z] of poly) {
    const pu = (x - a[0]) * u[0] + (z - a[1]) * u[1]
    const pv = (x - a[0]) * v[0] + (z - a[1]) * v[1]
    u0 = Math.min(u0, pu)
    u1 = Math.max(u1, pu)
    v0 = Math.min(v0, pv)
    v1 = Math.max(v1, pv)
  }
  // (a notch would leave roof hanging over nothing, so keep to footprints that nearly fill their rectangle)
  if (v0 < -0.5 || area / ((u1 - u0) * (v1 - v0)) < 0.9) return null
  const width = u1 - u0
  const units = Math.max(1, Math.round(width / UNIT_W))
  const unitW = width / units
  // steep Toronto gables (about 55°), but always at least two storeys of wall below them
  const rise = Math.min((unitW / 2) * 1.4, h - 5)
  if (rise < 1.2) return null
  const at = (pu: number, pv: number): Pt => [a[0] + u[0] * pu + v[0] * pv, a[1] + u[1] * pu + v[1] * pv]
  const bays: Ring[] = []
  const porches: House['porches'] = []
  for (let k = 0; k < units && unitW >= 4.2; k++) {
    // alternate the bay side so a terrace reads as mirrored pairs, like the real ones
    const left = k % 2 === 0
    const s0 = u0 + k * unitW
    const b0 = left ? s0 + 0.35 : s0 + unitW - 0.35 - BAY_W
    const b1 = b0 + BAY_W
    const cant = 0.5
    const bay: Ring = [at(b0, 0), at(b1, 0), at(b1 - cant, -BAY_D), at(b0 + cant, -BAY_D)]
    bays.push(signedArea(bay) < 0 ? bay.reverse() : bay)
    const p0 = left ? b1 + 0.2 : s0 + 0.3
    const p1 = left ? s0 + unitW - 0.3 : b0 - 0.2
    if (p1 - p0 > 1.2) {
      const ring: Ring = [at(p0, 0), at(p1, 0), at(p1, -1.6), at(p0, -1.6)]
      porches.push({ ring, posts: [at(p0 + 0.12, -1.48), at(p1 - 0.12, -1.48)] })
    }
  }
  return { o: a, u, v, u0, u1, depth: v1, eave: h - rise, units, bays, porches, seed: (key * 0.618034) % 1 }
}
