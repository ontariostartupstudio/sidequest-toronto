// Placement of everything on the street, from the imported open data (scripts/import-block.mjs,
// import-street-life.mjs and import-square.mjs): houses, shop signs, City furniture, lamps, trees, parked cars, and the obstacles the nav
// grid and colliders are made from. Runs at build time in scripts/bake-world.mjs (and in the unit tests), not in the
// game: the game loads the baked result, a tile at a time (see world/tiles.ts).
// Coordinates are metres. Origin = Queen & Bathurst, +x = east along Queen, -z = north, y = up.

import raw from './data/queen-west.json'
import squareRaw from './data/square.json'
import { bbox, distSqPointSeg, distToRingEdges, pointInRing, type Pt, type Ring } from './geom'
import { houseFor } from './houses'
import type { BlockData, Footprint, Region, Road } from './level'
import { inRegions, outsideRects } from './regions'
import { placeFurniture, placeLaneStructures, placeSigns, rect, type FurnitureKind } from './streetLife'

export const DATA = raw as unknown as BlockData
/** The playable area's bounding box; the area itself is the union of REGIONS. */
export const BOUNDS: Region = DATA.core
export const REGIONS: Region[] = DATA.regions
/** The parts of BOUNDS outside the playable area: the nav grid treats them as obstacles. */
export const OUTSIDE: Footprint[] = outsideRects(REGIONS).map((r, i) => ({
  id: `out${i}`,
  poly: [
    [r.minX, r.minZ],
    [r.maxX, r.minZ],
    [r.maxX, r.maxZ],
    [r.minX, r.maxZ],
  ],
  h: 0,
  kind: 'prop',
}))
export const ROADS = DATA.roads
export const BUILDINGS: Footprint[] = DATA.buildings.map((b, i) => ({ id: `b${i}`, poly: b.poly, h: b.h, kind: 'building' }))

/** Downtown's blocks are offices and shops, never houses (by the footprint's centre). */
export const isDowntown = (poly: Ring) => {
  const [x, z] = poly.reduce(([sx, sz], [px, pz]) => [sx + px / poly.length, sz + pz / poly.length], [0, 0])
  return inRegions([DATA.downtown], x, z)
}

/** Bay-and-gable treatment for the houses on the side streets (see houses.ts); their bay windows are solid. */
export const HOUSES = new Map(
  BUILDINGS.flatMap((b, i) => {
    const h = isDowntown(b.poly) ? null : houseFor(b.poly, b.h, ROADS, i)
    return h ? [[b.id, h] as const] : []
  }),
)
const BAYS: Footprint[] = [...HOUSES.entries()].flatMap(([id, h]) =>
  h.bays.map((poly, k) => ({ id: `${id}-bay${k}`, poly, h: Math.min(h.eave, 6.5), kind: 'prop' as const })),
)

/** Nathan Phillips Square (import-square.mjs): its paving and lawns, the pool (the rink in winter), the arches, the benches. */
export type SquareData = {
  name: string
  plaza: Ring
  lawns: Ring[]
  pool: Ring
  /** each arch foot to foot across the pool: [x0, z0, x1, z1] */
  arches: number[][]
  benches: { x: number; z: number; heading: number; back: boolean }[]
}
export const SQUARE = squareRaw as unknown as SquareData
/** How high the pool's rim stands (the rink's boards in winter). */
export const POOL_RIM = 0.45
/** The arches' feet: square posts this wide. */
export const ARCH_FOOT = 0.7
/** The square's real benches, facing the pool or the square. */
const SQUARE_BENCHES: Footprint[] = SQUARE.benches.map((b, i) => ({
  id: `sqbench${i}`,
  poly: rect(b.x, b.z, b.heading, 0.3, 0.9),
  h: 0.85,
  kind: 'prop',
  prop: 'bench',
  heading: b.heading,
  x: b.x,
  z: b.z,
  solid: true,
}))
/** The pool and the arches' feet stand in the way (the arches themselves are high overhead). */
const SQUARE_SOLIDS: Footprint[] = [
  { id: 'pool', poly: SQUARE.pool, h: POOL_RIM, kind: 'prop' },
  ...SQUARE.arches.flatMap(([x0, z0, x1, z1], i) =>
    [
      [x0, z0],
      [x1, z1],
    ].map(([x, z], k) => ({ id: `arch${i}-${k}`, poly: rect(x, z, 0, ARCH_FOOT / 2, ARCH_FOOT / 2), h: 1, kind: 'prop' as const })),
  ),
]

const square = (x: number, z: number, r: number): Ring => [
  [x - r, z - r],
  [x + r, z - r],
  [x + r, z + r],
  [x - r, z + r],
]

/**
 * Street lamps and trees along the main streets (Queen, Bathurst, University, King…): one row on each sidewalk, a metre in from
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
const inCore = (x: number, z: number) => inRegions(REGIONS, x, z, -2)

/** Real shop signs and street furniture (see streetLife.ts). */
export const SIGNS = placeSigns(BUILDINGS, ROADS)
const STREET_FURNITURE = placeFurniture(BUILDINGS, ROADS, SIGNS, inCore)
/** Street furniture, then garages and fences along the laneways around it. */
export const FURNITURE = [
  ...STREET_FURNITURE,
  ...SQUARE_BENCHES,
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
    if (road.kind !== 'secondary' && road.kind !== 'primary') continue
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
    // each street's cars from its own seed (where it starts), so opening more of the map doesn't move the cars
    // already parked on the streets there were
    const [sx, sz] = road.line[0]
    seed = (Math.abs(Math.round(sx * 7919 + sz * 104729)) % 2147483646) + 1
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

export const PROPS: Footprint[] = [...FURNITURE, ...streetFurniture(), ...parkedCars()]
export const OBSTACLES: Footprint[] = [...BUILDINGS, ...BAYS, ...SQUARE_SOLIDS, ...PROPS.filter((p) => p.solid !== false)]
