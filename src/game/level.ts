// The playable block: Queen St W from Bathurst to Augusta, built from open data (see scripts/import-block.mjs).
// Coordinates are metres. Origin = Queen & Bathurst, +x = east along Queen, -z = north, y = up.
// The same footprints feed the physics colliders and the nav grid, so they can never disagree.

import raw from './data/queen-west.json'
import { distSqPointSeg, distToRingEdges, pointInRing, type Pt, type Ring } from './geom'

export type Footprint = {
  id: string
  poly: Ring
  /** height of the top above the base */
  h: number
  /** base height (props on a kerb, etc.) */
  y?: number
  kind: 'building' | 'prop'
  prop?: 'lamp' | 'tree' | 'car'
  /** facing on the ground plane, radians from +x (cars) */
  heading?: number
  /** palette index (cars) */
  tint?: number
}

export type RoadKind = 'primary' | 'secondary' | 'tertiary' | 'residential' | 'unclassified' | 'living_street' | 'service' | 'pedestrian'
export type Road = { kind: RoadKind; name: string | null; w: number; line: Pt[] }
type Region = { minX: number; maxX: number; minZ: number; maxZ: number }

type BlockData = {
  source: { massing: string; osm: string; origin: { lat: number; lon: number }; angleDeg: number }
  core: Region
  context: Region
  buildings: { h: number; poly: Ring }[]
  contextBuildings: { h: number; poly: Ring }[]
  skyline: { x: number; z: number; w: number; d: number; h: number }[]
  roads: Road[]
  tracks: Pt[][]
  parks: { name: string | null; poly: Ring }[]
  landmarks: { cnTower: Pt }
}

export const DATA = raw as unknown as BlockData
export const BOUNDS: Region = DATA.core
export const ROADS = DATA.roads

export type MarkerKind = 'city' | 'nb' | 'sp'

export type MarkerDef = {
  id: string
  kind: MarkerKind
  glyph: string
  title: string
  desc: string
  x: number
  z: number
}

/** South sidewalk of Queen, just west of Portland, looking east down Queen. */
export const SPAWN = { x: 190, z: 9, yaw: -Math.PI / 2 }

export const BUILDINGS: Footprint[] = DATA.buildings.map((b, i) => ({ id: `b${i}`, poly: b.poly, h: b.h, kind: 'building' }))

const square = (x: number, z: number, r: number): Ring => [
  [x - r, z - r],
  [x + r, z - r],
  [x + r, z + r],
  [x - r, z + r],
]

/**
 * Street lamps and trees along the main streets (Queen, Bathurst): one row on each sidewalk, a metre in from
 * the kerb, skipped where a side street crosses or a building comes too close.
 */
const CROSSING = ROADS.filter((r) => r.w >= 7)
/** Within `margin` of a different street (OSM splits one street into several ways; those don't count). */
const nearRoad = (x: number, z: number, self: Road, margin: number) =>
  CROSSING.some(
    (r) =>
      r !== self &&
      !(self.name && r.name === self.name) &&
      r.line.some((_, i) => i > 0 && segDist(x, z, r.line[i - 1], r.line[i]) < r.w / 2 + margin),
  )
const clearOfBuildings = (x: number, z: number, margin: number) =>
  BUILDINGS.every((b) => !pointInRing(x, z, b.poly) && distToRingEdges(x, z, b.poly) > margin)
const inCore = (x: number, z: number) => x > BOUNDS.minX + 2 && x < BOUNDS.maxX - 2 && z > BOUNDS.minZ + 2 && z < BOUNDS.maxZ - 2

function streetFurniture(): Footprint[] {
  const out: Footprint[] = []
  const taken: Pt[] = []
  const free = (x: number, z: number) => taken.every(([tx, tz]) => Math.hypot(tx - x, tz - z) > 3)
  for (const road of ROADS) {
    if (road.kind !== 'secondary') continue
    let along = 0
    for (let i = 1; i < road.line.length; i++) {
      const [ax, az] = road.line[i - 1]
      const [bx, bz] = road.line[i]
      const len = Math.hypot(bx - ax, bz - az)
      if (len < 0.01) continue
      const tx = (bx - ax) / len
      const tz = (bz - az) / len
      for (let s = 0; s < len; s += 1) {
        const a = along + s
        const isLamp = Math.round(a) % 27 === 0
        const isTree = Math.round(a) % 27 === 13
        if (!isLamp && !isTree) continue
        for (const side of [1, -1]) {
          const off = road.w / 2 + 1.0
          const x = ax + tx * s - tz * off * side
          const z = az + tz * s + tx * off * side
          if (!inCore(x, z) || !free(x, z) || nearRoad(x, z, road, 1.2) || !clearOfBuildings(x, z, 1.4)) continue
          taken.push([x, z])
          const id = `${isLamp ? 'lamp' : 'tree'}${out.length}`
          out.push(
            isLamp
              ? { id, poly: square(x, z, 0.14), h: 5.4, kind: 'prop', prop: 'lamp' }
              : { id, poly: square(x, z, 0.24), h: 3.4, kind: 'prop', prop: 'tree' },
          )
        }
      }
      along += len
    }
  }
  return out
}

const segDist = (px: number, pz: number, a: Pt, b: Pt) => Math.sqrt(distSqPointSeg(px, pz, a[0], a[1], b[0], b[1]))

/** Cars parked in the kerb lane of the main streets, nose to tail with gaps, kept clear of intersections. */
function parkedCars(): Footprint[] {
  const out: Footprint[] = []
  let seed = 9
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const L = 2.2 // half length
  const W = 0.95 // half width
  for (const road of ROADS) {
    if (road.kind !== 'secondary') continue
    for (const side of [1, -1]) {
      let gap = 2 + rnd() * 8
      for (let i = 1; i < road.line.length; i++) {
        const [ax, az] = road.line[i - 1]
        const [bx, bz] = road.line[i]
        const len = Math.hypot(bx - ax, bz - az)
        if (len < 0.01) continue
        const tx = (bx - ax) / len
        const tz = (bz - az) / len
        const off = road.w / 2 - 1.25
        for (let s = gap; s < len - L; ) {
          const x = ax + tx * s - tz * off * side
          const z = az + tz * s + tx * off * side
          const ok = inCore(x, z) && !nearRoad(x, z, road, 7) && clearOfBuildings(x, z, 2)
          if (ok && rnd() < 0.75) {
            const heading = Math.atan2(tz, tx) + (side > 0 ? 0 : Math.PI)
            const c = Math.cos(heading)
            const n = Math.sin(heading)
            const corner = (lx: number, lz: number): Pt => [x + lx * c - lz * n, z + lx * n + lz * c]
            out.push({
              id: `car${out.length}`,
              poly: [corner(-L, -W), corner(L, -W), corner(L, W), corner(-L, W)],
              h: 1.5,
              kind: 'prop',
              prop: 'car',
              heading,
              tint: Math.floor(rnd() * 8),
            })
          }
          s += L * 2 + 1.2 + rnd() * 5
        }
        gap = 2
      }
    }
  }
  return out
}

export const PROPS: Footprint[] = [...streetFurniture(), ...parkedCars()]
export const OBSTACLES: Footprint[] = [...BUILDINGS, ...PROPS]

export const MARKERS: MarkerDef[] = [
  {
    id: 'near',
    kind: 'city',
    glyph: '1',
    title: 'Test marker · Queen & Portland',
    desc: 'A few doors east along the Queen sidewalk. Tap it from anywhere and the walk is automatic.',
    x: 203,
    z: 9,
  },
  {
    id: 'lane',
    kind: 'nb',
    glyph: '2',
    title: 'Test marker · Rush Lane, 50 m',
    desc: 'Down Portland and into the laneway behind the shops. This one tests pathfinding and the camera in a real lane.',
    x: 226,
    z: 43.2,
  },
  {
    id: 'corner',
    kind: 'sp',
    glyph: '3',
    title: "Test marker · Queen & Bathurst",
    desc: "The north-east corner, where Lam's Variety will be. Try the map view on the way: it's a long walk.",
    x: 10,
    z: -8,
  },
]
