// The block's real shops and street furniture (data: scripts/import-street-life.mjs), placed against the
// building footprints: each shop's sign goes on the facade it fronts, each piece of furniture where the City or
// OpenStreetMap has it, turned to face the street.

import raw from './data/street-life.json'
import { bbox, distSqPointSeg, distToRingEdges, pointInRing, segSegDist, type Pt, type Ring } from './geom'
import type { Footprint, Road } from './level'

export type ShopCat = 'food' | 'cafe' | 'night' | 'service' | 'grocery' | 'style' | 'shop' | 'vacant'
export type FurnitureKind =
  | 'bin'
  | 'shelter'
  | 'ring'
  | 'poster'
  | 'newsbox'
  | 'bench'
  | 'bikeshare'
  | 'hydrant'
  | 'signal'
  | 'patio'
  | 'produce'
  | 'garage'
  | 'fence'

type StreetLifeData = {
  source: { osm: string; city: string }
  shops: { name: string; cat: ShopCat; x: number; z: number }[]
  furniture: { k: Exclude<FurnitureKind, 'patio'>; x: number; z: number }[]
}
export const STREET_LIFE = raw as unknown as StreetLifeData

/**
 * The game's fiction on top of the real block: Lam's Variety, the corner store of the Step 3 missions, takes the
 * place of the real store on the Queen & Bathurst north-east corner, signed on both of its street walls.
 */
export const LAMS = "Lam's Variety"
const MISSION_SHOPS: { replaces: string; name: string; cat: ShopCat; also: Pt[] }[] = [
  { replaces: 'Convenience Canada', name: LAMS, cat: 'grocery', also: [[15, -11]] },
]
function shopsInGame() {
  const out = STREET_LIFE.shops.map((s) => {
    const m = MISSION_SHOPS.find((q) => q.replaces === s.name)
    return m ? { ...s, name: m.name, cat: m.cat } : s
  })
  for (const m of MISSION_SHOPS) for (const [x, z] of m.also) out.push({ name: m.name, cat: m.cat, x, z })
  return out
}

export type ShopSign = {
  name: string
  cat: ShopCat
  building: string
  /** sign ends, on the wall (already nudged out of it) */
  a: Pt
  b: Pt
  /** outward wall normal */
  n: Pt
  y0: number
  y1: number
}

type Near = { d: number; q: Pt; dir: Pt; road: Road }

/** Nearest point on any of `roads` (and that road's direction there). */
export function nearestRoad(x: number, z: number, roads: Road[]): Near {
  let best: Near = { d: Infinity, q: [x, z], dir: [1, 0], road: roads[0] }
  for (const r of roads)
    for (let i = 1; i < r.line.length; i++) {
      const [ax, az] = r.line[i - 1]
      const [bx, bz] = r.line[i]
      const vx = bx - ax
      const vz = bz - az
      const L2 = vx * vx + vz * vz
      if (L2 < 1e-6) continue
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2))
      const qx = ax + vx * t
      const qz = az + vz * t
      const d = Math.hypot(qx - x, qz - z)
      if (d < best.d) {
        const L = Math.sqrt(L2)
        best = { d, q: [qx, qz], dir: [vx / L, vz / L], road: r }
      }
    }
  return best
}

/** Outward unit normal of edge i of ring r. */
function outward(r: Ring, i: number): Pt {
  const a = r[i]
  const b = r[(i + 1) % r.length]
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  let nx = (b[1] - a[1]) / len
  let nz = -(b[0] - a[0]) / len
  if (pointInRing((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05, r)) {
    nx = -nx
    nz = -nz
  }
  return [nx, nz]
}

/** The two ends of a wall-mounted quad ordered left to right for someone facing the wall, so text never mirrors. */
export function readable(a: Pt, b: Pt, n: Pt): [Pt, Pt] {
  // facing the wall means looking along -n; with y up, "right" is then (n.z, -n.x)
  return (b[0] - a[0]) * n[1] - (b[1] - a[1]) * n[0] >= 0 ? [a, b] : [b, a]
}

const SIGN_MIN_W = 2.2
const SIGN_MAX_W = 5.2
const SIGN_GAP = 0.35
const SIGN_MARGIN = 0.3

/** Shop signs on the street-facing walls of the buildings the shops are in. */
export function placeSigns(buildings: Footprint[], roads: Road[]): ShopSign[] {
  const streets = roads.filter((r) => r.w >= 7)
  type Hit = { name: string; cat: ShopCat; b: Footprint; i: number; s: number; d: number }
  const groups = new Map<string, Hit[]>()
  const boxes = buildings.map((b) => bbox(b.poly))
  for (const shop of shopsInGame()) {
    const near = nearestRoad(shop.x, shop.z, streets)
    const tx = (near.q[0] - shop.x) / (near.d || 1)
    const tz = (near.q[1] - shop.z) / (near.d || 1)
    let best: Hit | null = null
    for (let bi = 0; bi < buildings.length; bi++) {
      const b = buildings[bi]
      const bb = boxes[bi]
      if (b.h < 3 || shop.x < bb.minX - 14 || shop.x > bb.maxX + 14 || shop.z < bb.minZ - 14 || shop.z > bb.maxZ + 14) continue
      const r = b.poly
      for (let i = 0; i < r.length; i++) {
        const a = r[i]
        const c = r[(i + 1) % r.length]
        const len = Math.hypot(c[0] - a[0], c[1] - a[1])
        if (len < SIGN_MIN_W + 2 * SIGN_MARGIN) continue
        const n = outward(r, i)
        if (n[0] * tx + n[1] * tz < 0.6) continue
        const d = Math.sqrt(distSqPointSeg(shop.x, shop.z, a[0], a[1], c[0], c[1]))
        if (d > 14 || (best && d >= best.d)) continue
        // only frontages: the wall has to be close to the street, not a back wall facing it across a lot
        const m = nearestRoad((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, streets)
        if (m.d - m.road.w / 2 > 9) continue
        const s = ((shop.x - a[0]) * (c[0] - a[0]) + (shop.z - a[1]) * (c[1] - a[1])) / len
        best = { name: shop.name, cat: shop.cat, b, i, s: Math.max(0, Math.min(len, s)), d }
      }
    }
    if (!best) continue
    const key = `${best.b.id}:${best.i}`
    const list = groups.get(key) ?? []
    list.push(best)
    groups.set(key, list)
  }

  const out: ShopSign[] = []
  for (const list of groups.values()) {
    const { b, i } = list[0]
    const r = b.poly
    const a = r[i]
    const c = r[(i + 1) % r.length]
    const len = Math.hypot(c[0] - a[0], c[1] - a[1])
    const t: Pt = [(c[0] - a[0]) / len, (c[1] - a[1]) / len]
    const n = outward(r, i)
    const room = len - 2 * SIGN_MARGIN + SIGN_GAP
    const fit = Math.floor(room / (SIGN_MIN_W + SIGN_GAP))
    // when a frontage can't hold every sign, open businesses win over vacant units
    const keep = [...list].sort((p, q) => Number(p.cat === 'vacant') - Number(q.cat === 'vacant') || p.d - q.d).slice(0, fit)
    if (!keep.length) continue
    keep.sort((p, q) => p.s - q.s)
    const w = Math.min(SIGN_MAX_W, room / keep.length - SIGN_GAP)
    const lo = SIGN_MARGIN + w / 2
    const hi = len - SIGN_MARGIN - w / 2
    const cs = keep.map((k) => Math.max(lo, Math.min(hi, k.s)))
    for (let k = 1; k < cs.length; k++) cs[k] = Math.max(cs[k], cs[k - 1] + w + SIGN_GAP)
    cs[cs.length - 1] = Math.min(cs[cs.length - 1], hi)
    for (let k = cs.length - 2; k >= 0; k--) cs[k] = Math.min(cs[k], cs[k + 1] - w - SIGN_GAP)
    const y0 = b.h >= 4.6 ? 3.34 : Math.max(2.3, b.h - 0.9)
    keep.forEach((k, j) => {
      const at = (s: number): Pt => [a[0] + t[0] * s + n[0] * 0.05, a[1] + t[1] * s + n[1] * 0.05]
      const [l, r] = readable(at(cs[j] - w / 2), at(cs[j] + w / 2), n)
      out.push({ name: k.name, cat: k.cat, building: b.id, a: l, b: r, n, y0, y1: y0 + 0.62 })
    })
  }
  return out
}

/** Rectangle centred on (x, z): `hf` half-size along `heading` (the way it faces), `hs` half-size across. */
export function rect(x: number, z: number, heading: number, hf: number, hs: number): Ring {
  const c = Math.cos(heading)
  const s = Math.sin(heading)
  const p = (f: number, w: number): Pt => [x + f * c - w * s, z + f * s + w * c]
  return [p(-hf, -hs), p(hf, -hs), p(hf, hs), p(-hf, hs)]
}

/** Half sizes (facing, across), height, and whether it blocks the player. */
const SIZE: Record<FurnitureKind, { hf: number; hs: number; h: number; solid: boolean }> = {
  bin: { hf: 0.3, hs: 0.55, h: 1.2, solid: true },
  shelter: { hf: 0.75, hs: 1.9, h: 2.5, solid: true },
  ring: { hf: 0.06, hs: 0.3, h: 1, solid: false },
  poster: { hf: 0.4, hs: 0.4, h: 2.7, solid: true },
  newsbox: { hf: 0.3, hs: 0.9, h: 1.2, solid: true },
  bench: { hf: 0.3, hs: 0.9, h: 0.85, solid: true },
  bikeshare: { hf: 0.9, hs: 3.4, h: 1.1, solid: true },
  hydrant: { hf: 0.2, hs: 0.2, h: 0.8, solid: true },
  signal: { hf: 0.12, hs: 0.12, h: 4.2, solid: true },
  patio: { hf: 0.6, hs: 1.1, h: 0.9, solid: true },
  produce: { hf: 0.5, hs: 1.1, h: 1.1, solid: true },
  garage: { hf: 3, hs: 1.7, h: 2.8, solid: true },
  fence: { hf: 0.05, hs: 1, h: 1.8, solid: true },
}

/**
 * Street furniture as footprints (so the solid ones feed physics and the nav grid like buildings do).
 * Things the data puts inside a building or on the carriageway are dropped.
 */
export function placeFurniture(buildings: Footprint[], roads: Road[], signs: ShopSign[], inCore: (x: number, z: number) => boolean): Footprint[] {
  const streets = roads.filter((r) => r.w >= 7)
  const out: Footprint[] = []
  const clearOfBuildings = (x: number, z: number, m: number) =>
    buildings.every((b) => {
      const bb = boxOf(b.poly)
      if (x < bb.minX - m || x > bb.maxX + m || z < bb.minZ - m || z > bb.maxZ + m) return true
      return !pointInRing(x, z, b.poly) && distToRingEdges(x, z, b.poly) > m
    })
  const onCarriageway = (x: number, z: number) => {
    const near = nearestRoad(x, z, streets)
    return near.d < near.road.w / 2 + 0.2
  }
  const add = (k: FurnitureKind, x: number, z: number, heading: number, minGap = 0.9) => {
    const sz = SIZE[k]
    if (!inCore(x, z) || !clearOfBuildings(x, z, Math.max(sz.hf, sz.hs) * 0.6 + 0.15)) return false
    if (onCarriageway(x, z)) return false
    // keep clear of what is already placed: centres apart, and this one's centre outside the others' footprints
    const clear = Math.min(sz.hf, sz.hs) + 0.1
    if (out.some((f) => Math.hypot(f.x! - x, f.z! - z) < minGap || pointInRing(x, z, f.poly) || distToRingEdges(x, z, f.poly) < clear))
      return false
    out.push({
      id: `${k}${out.length}`,
      poly: rect(x, z, heading, sz.hf, sz.hs),
      h: sz.h,
      kind: 'prop',
      prop: k,
      heading,
      x,
      z,
      solid: sz.solid,
    })
    return true
  }
  /** Facing the nearest street; null for a point on a centreline, where "towards the street" means nothing. */
  const facing = (x: number, z: number) => {
    const near = nearestRoad(x, z, streets)
    return near.d < 0.5 ? null : Math.atan2(near.q[1] - z, near.q[0] - x)
  }

  // traffic signals: a pole on each corner of the intersection (OSM puts the node in the middle of it)
  const nodes: Pt[] = []
  for (const f of STREET_LIFE.furniture) {
    // OSM often has one node per approach of the same intersection: treat signals this close as one
    if (f.k !== 'signal' || nodes.some(([x, z]) => Math.hypot(x - f.x, z - f.z) < 16)) continue
    nodes.push([f.x, f.z])
    const main = nearestRoad(f.x, f.z, streets)
    const others = streets.filter((r) => r !== main.road && !(r.name && r.name === main.road.name))
    const cross = nearestRoad(f.x, f.z, others)
    const [dx, dz] = main.dir
    const [nx, nz] = [-dz, dx]
    const along = cross.d < 12 ? cross.road.w / 2 + 1.1 : 0
    for (const s1 of along ? [1, -1] : [0])
      for (const s2 of [1, -1]) {
        const off = main.road.w / 2 + 0.75
        const x = main.q[0] + dx * along * s1 + nx * off * s2
        const z = main.q[1] + dz * along * s1 + nz * off * s2
        // the vehicle head faces traffic on the main street coming towards the intersection
        const face = s1 || -s2
        add('signal', x, z, Math.atan2(dz * face, dx * face), 0.3)
      }
  }
  for (const f of STREET_LIFE.furniture) {
    if (f.k === 'signal') continue
    const heading = facing(f.x, f.z)
    if (heading === null) continue
    if (f.k === 'shelter' || f.k === 'bikeshare') {
      // their long side runs along the kerb: keep them a little back from it
      const near = nearestRoad(f.x, f.z, streets)
      const back = near.road.w / 2 + SIZE[f.k].hf + 0.6
      const [ux, uz] = [Math.cos(heading), Math.sin(heading)]
      const x = near.q[0] - ux * back
      const z = near.q[1] - uz * back
      if (Math.hypot(x - f.x, z - f.z) < 4) add(f.k, x, z, heading, 2)
      continue
    }
    add(f.k, f.x, f.z, heading, f.k === 'ring' ? 0.5 : 0.9)
  }
  // a fruit and flower stand outside Lam's, the way Toronto corner stores set out their produce
  for (const s of signs) {
    if (s.name !== LAMS) continue
    const mx = (s.a[0] + s.b[0]) / 2 + s.n[0] * 1.3
    const mz = (s.a[1] + s.b[1]) / 2 + s.n[1] * 1.3
    add('produce', mx, mz, Math.atan2(s.n[1], s.n[0]), 1.6)
  }
  // café patios: a table and a bench in front of cafés and ice-cream shops
  for (const s of signs) {
    if (s.cat !== 'cafe') continue
    const mx = (s.a[0] + s.b[0]) / 2 + s.n[0] * 1.6
    const mz = (s.a[1] + s.b[1]) / 2 + s.n[1] * 1.6
    add('patio', mx, mz, Math.atan2(-s.n[1], -s.n[0]), 1.6)
  }
  return out
}

/** True when two rings are at least `margin` apart (neither inside the other, no edges closer than that). */
const boxCache = new WeakMap<Ring, ReturnType<typeof bbox>>()
/** Bounding box of a ring, computed once per ring (placement tests the same footprints thousands of times). */
function boxOf(r: Ring) {
  let b = boxCache.get(r)
  if (!b) {
    b = bbox(r)
    boxCache.set(r, b)
  }
  return b
}

function ringsApart(p: Ring, q: Ring, margin: number) {
  const bp = boxOf(p)
  const bq = boxOf(q)
  if (bp.minX > bq.maxX + margin || bq.minX > bp.maxX + margin || bp.minZ > bq.maxZ + margin || bq.minZ > bp.maxZ + margin) return true
  if (p.some(([x, z]) => pointInRing(x, z, q)) || q.some(([x, z]) => pointInRing(x, z, p))) return false
  for (let i = 0; i < p.length; i++)
    for (let j = 0; j < q.length; j++)
      if (segSegDist(p[i], p[(i + 1) % p.length], q[j], q[(j + 1) % q.length]) < margin) return false
  return true
}

/** Graffiti Alley's painted walls stay clear: no garages or fences in front of them. */
const paintedAlley = (r: Road, x: number) => r.name === 'Graffiti Alley' || (r.name === 'Rush Lane' && x > 160)

/**
 * Garages and board fences along the laneways, the way Toronto's lanes look: a garage wherever a back lot has room
 * for one, fence on the gaps between, all kept clear of buildings, streets, parks and each other.
 */
export function placeLaneStructures(
  buildings: Footprint[],
  roads: Road[],
  parks: Ring[],
  taken: Footprint[],
  inCore: (x: number, z: number) => boolean,
): Footprint[] {
  const out: Footprint[] = []
  let seed = 41
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const near = buildings.map((b) => ({ poly: b.poly }))
  const roadBoxes = roads.map((r) => ({ r, b: bbox(r.line) }))
  const clear = (ring: Ring, lane: Road, laneGap: number, margin: number) => {
    if (!ring.every(([x, z]) => inCore(x, z))) return false
    if (!near.every((b) => ringsApart(ring, b.poly, margin))) return false
    if (!parks.every((p) => ringsApart(ring, p, 0.2))) return false
    if (!taken.every((f) => ringsApart(ring, f.poly, 0.15)) || !out.every((f) => ringsApart(ring, f.poly, 0.15))) return false
    // corners and edge midpoints off every road: their own lane by `laneGap`, streets by their sidewalks too
    const probes: Pt[] = ring.flatMap((p, i) => {
      const q = ring[(i + 1) % ring.length]
      return [p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] as Pt]
    })
    const rb = bbox(ring)
    return roadBoxes.every(({ r, b }) => {
      const need = r === lane ? r.w / 2 + laneGap : r.w / 2 + (r.w >= 7 ? 4.5 : 1.2)
      if (rb.minX > b.maxX + need || rb.maxX < b.minX - need || rb.minZ > b.maxZ + need || rb.maxZ < b.minZ - need) return true
      return probes.every(([x, z]) => r.line.every((_, i) => i === 0 || distSqPointSeg(x, z, r.line[i - 1][0], r.line[i - 1][1], r.line[i][0], r.line[i][1]) >= need * need))
    })
  }
  const push = (k: 'garage' | 'fence', x: number, z: number, heading: number, ring: Ring) =>
    out.push({ id: `${k}${out.length}`, poly: ring, h: SIZE[k].h, kind: 'prop', prop: k, heading, x, z, solid: true, tint: Math.floor(rnd() * 6) })
  for (const lane of roads) {
    if (lane.kind !== 'service' || !lane.line.some(([x, z]) => inCore(x, z))) continue
    // the lane resampled every 0.5 m, with its direction
    const pts: { p: Pt; t: Pt }[] = []
    for (let i = 1; i < lane.line.length; i++) {
      const [ax, az] = lane.line[i - 1]
      const [bx, bz] = lane.line[i]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.01) continue
      const t: Pt = [(bx - ax) / len, (bz - az) / len]
      for (let s = 0; s < len; s += 0.5) pts.push({ p: [ax + t[0] * s, az + t[1] * s], t })
    }
    for (const side of [1, -1]) {
      for (let i = 0; i < pts.length; ) {
        const { p, t } = pts[i]
        if (paintedAlley(lane, p[0])) {
          i++
          continue
        }
        const n: Pt = [-t[1] * side, t[0] * side] // away from the lane
        const heading = Math.atan2(-n[1], -n[0]) // models face +x: towards the lane
        const step = (m: number) => Math.max(1, Math.round(m / 0.5))
        // a garage: door on the lane, half a metre back from its edge
        const gd = lane.w / 2 + 0.5 + SIZE.garage.hf
        const g: Pt = [p[0] + t[0] * SIZE.garage.hs + n[0] * gd, p[1] + t[1] * SIZE.garage.hs + n[1] * gd]
        const gr = rect(g[0], g[1], heading, SIZE.garage.hf, SIZE.garage.hs)
        if (rnd() < 0.6 && clear(gr, lane, 0.4, 0.3)) {
          push('garage', g[0], g[1], heading, gr)
          i += step(SIZE.garage.hs * 2 + 0.3)
          continue
        }
        // otherwise a 2 m run of board fence along the lane's edge
        const fd = lane.w / 2 + 0.35
        const f: Pt = [p[0] + t[0] * SIZE.fence.hs + n[0] * fd, p[1] + t[1] * SIZE.fence.hs + n[1] * fd]
        const fr = rect(f[0], f[1], heading, SIZE.fence.hf, SIZE.fence.hs)
        if (clear(fr, lane, 0.25, 0.2)) {
          push('fence', f[0], f[1], heading, fr)
          i += step(SIZE.fence.hs * 2)
          continue
        }
        i++
      }
    }
  }
  return out
}
