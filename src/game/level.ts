// The playable block: Queen St W from Bathurst to Augusta, built from open data (see scripts/import-block.mjs).
// Coordinates are metres. Origin = Queen & Bathurst, +x = east along Queen, -z = north, y = up.
// The same footprints feed the physics colliders and the nav grid, so they can never disagree.

import raw from './data/queen-west.json'
import { bbox, distSqPointSeg, distToRingEdges, pointInRing, type Pt, type Ring } from './geom'
import { houseFor } from './houses'
import { placeFurniture, placeLaneStructures, placeSigns, rect, type FurnitureKind } from './streetLife'

export type Footprint = {
  id: string
  poly: Ring
  /** height of the top above the base */
  h: number
  /** base height (props on a kerb, etc.) */
  y?: number
  kind: 'building' | 'prop'
  prop?: 'lamp' | 'tree' | 'car' | 'streetcar' | FurnitureKind
  /** facing on the ground plane, radians from +x (cars, furniture) */
  heading?: number
  /** palette index (cars) */
  tint?: number
  /** centre (furniture) */
  x?: number
  z?: number
  /** false: drawn, but the player walks through it (bike rings) */
  solid?: boolean
  /** also keeps the camera out, like a building (props big enough to swing the camera into) */
  blocksCamera?: boolean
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
  /** middle of the playable stretch (skyline and sky are laid out around it) */
  centre: Pt
}

export const DATA = raw as unknown as BlockData
export const BOUNDS: Region = DATA.core
export const ROADS = DATA.roads
export const CENTRE: Pt = DATA.centre
/** Half the playable stretch's length: anything meant to stay beyond it (skyline, clouds) starts further out. */
export const HALF_LENGTH = (BOUNDS.maxX - BOUNDS.minX) / 2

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

/** Bay-and-gable treatment for the houses on the side streets (see houses.ts); their bay windows are solid. */
export const HOUSES = new Map(
  BUILDINGS.flatMap((b, i) => {
    const h = houseFor(b.poly, b.h, ROADS, i)
    return h ? [[b.id, h] as const] : []
  }),
)
const BAYS: Footprint[] = [...HOUSES.entries()].flatMap(([id, h]) =>
  h.bays.map((poly, k) => ({ id: `${id}-bay${k}`, poly, h: Math.min(h.eave, 6.5), kind: 'prop' as const })),
)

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
const BUILDING_BOXES = BUILDINGS.map((b) => bbox(b.poly))
const clearOfBuildings = (x: number, z: number, margin: number) =>
  BUILDINGS.every((b, i) => {
    const bb = BUILDING_BOXES[i]
    if (x < bb.minX - margin || x > bb.maxX + margin || z < bb.minZ - margin || z > bb.maxZ + margin) return true
    return !pointInRing(x, z, b.poly) && distToRingEdges(x, z, b.poly) > margin
  })
const inCore = (x: number, z: number) => x > BOUNDS.minX + 2 && x < BOUNDS.maxX - 2 && z > BOUNDS.minZ + 2 && z < BOUNDS.maxZ - 2

/** Real shop signs and street furniture (see streetLife.ts). */
export const SIGNS = placeSigns(BUILDINGS, ROADS)
const STREET_FURNITURE = placeFurniture(BUILDINGS, ROADS, SIGNS, inCore)
/** Street furniture, then garages and fences along the laneways around it. */
export const FURNITURE = [
  ...STREET_FURNITURE,
  ...placeLaneStructures(BUILDINGS, ROADS, DATA.parks.map((p) => p.poly), [...STREET_FURNITURE, ...BAYS], inCore),
]
/** Within `d` metres of a piece of furniture's footprint (not its centre: a shelter is 3.8 m long, a dock 6.8 m). */
const nearFurniture = (x: number, z: number, d: number, kinds?: FurnitureKind[]) =>
  FURNITURE.some(
    (f) => (!kinds || kinds.includes(f.prop as FurnitureKind)) && (pointInRing(x, z, f.poly) || distToRingEdges(x, z, f.poly) < d),
  )

/** Lamps and trees fill the gaps the real furniture leaves. */
function streetFurniture(): Footprint[] {
  const out: Footprint[] = []
  const taken: Pt[] = []
  const free = (x: number, z: number) => taken.every(([tx, tz]) => Math.hypot(tx - x, tz - z) > 3) && !nearFurniture(x, z, 1.2)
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
          // no parking at transit stops, bike-share docks, hydrants or signals
          const ok =
            inCore(x, z) &&
            !nearRoad(x, z, road, 7) &&
            clearOfBuildings(x, z, 2) &&
            !nearFurniture(x, z, 5, ['shelter', 'bikeshare', 'hydrant', 'signal'])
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

/** Westbound Queen car stop just east of Bathurst (OSM stop position). */
const BATHURST_WB_STOP: Pt = [21.6, -1.6]
const STREETCAR_HALF = 15.1 // a 30 m, five-section low-floor car

/** A streetcar waiting at the stop: its front at the stop position, its body along the track behind it. */
function parkedStreetcar(): Footprint[] {
  let best: { d: number; dir: Pt } | null = null
  for (const t of DATA.tracks)
    for (let i = 1; i < t.length; i++) {
      const [ax, az] = t[i - 1]
      const [bx, bz] = t[i]
      const d = segDist(BATHURST_WB_STOP[0], BATHURST_WB_STOP[1], t[i - 1], t[i])
      const len = Math.hypot(bx - ax, bz - az)
      if (len > 0.5 && (!best || d < best.d)) best = { d, dir: [(bx - ax) / len, (bz - az) / len] }
    }
  if (!best || best.d > 1) return []
  const [dx, dz] = best.dir
  const x = BATHURST_WB_STOP[0] - dx * STREETCAR_HALF
  const z = BATHURST_WB_STOP[1] - dz * STREETCAR_HALF
  const heading = Math.atan2(dz, dx)
  return [
    { id: 'streetcar0', poly: rect(x, z, heading, STREETCAR_HALF, 1.32), h: 3.6, kind: 'prop', prop: 'streetcar', heading, x, z, blocksCamera: true },
  ]
}

export const PROPS: Footprint[] = [...FURNITURE, ...parkedStreetcar(), ...streetFurniture(), ...parkedCars()]
export const OBSTACLES: Footprint[] = [...BUILDINGS, ...BAYS, ...PROPS.filter((p) => p.solid !== false)]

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
    title: 'Test marker · Graffiti Alley, 50 m',
    desc: 'Down Portland and into Rush Lane, the painted laneway behind the shops. This one tests pathfinding and the camera in a real lane.',
    x: 226,
    z: 43.2,
  },
  {
    id: 'corner',
    kind: 'sp',
    glyph: '3',
    title: "Test marker · Queen & Bathurst",
    desc: "The north-east corner, outside Lam's Variety. Try the map view on the way: it's a long walk.",
    x: 10,
    z: -8,
  },
  {
    id: 'osgoode',
    kind: 'city',
    glyph: '4',
    title: 'Test marker · Osgoode station, 1.3 km',
    desc: 'Queen & University, where Line 1 runs underneath. The streetcar ride and the station come next; for now, walk it.',
    x: 1430,
    z: 14,
  },
]
