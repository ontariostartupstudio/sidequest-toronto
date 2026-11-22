// The street world the game plays in. Coordinates are metres. Origin = Queen & Bathurst, +x = east along Queen,
// -z = north, y = up. Everything placed on the street (buildings, signs, furniture, the nav grid) is baked ahead of
// time from open data (scripts/bake-world.mjs, see bake.ts) and loaded a map tile at a time (world/tiles.ts); this
// file has the map-wide part: streets, tracks, parks, skyline, the playable area, and the test markers.

import index from './data/world/index.json'
import { distSqPointSeg, type Pt, type Ring } from './geom'
import type { FurnitureKind } from './streetLife'
import type { WorldIndex } from './tiling'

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
export type Road = { kind: RoadKind; name: string | null; w: number; line: Pt[]; /** one-way: 1 along the line, -1 against it */ oneway?: 1 | -1 }
export type Region = { minX: number; maxX: number; minZ: number; maxZ: number }

export type BlockData = {
  source: { massing: string; osm: string; origin: { lat: number; lon: number }; angleDeg: number }
  /** bounding box of `regions` */
  core: Region
  /** the playable area: the union of these */
  regions: Region[]
  /** offices and shops: no houses drawn here */
  downtown: Region
  context: Region
  buildings: { h: number; poly: Ring }[]
  contextBuildings: { h: number; poly: Ring }[]
  skyline: { x: number; z: number; w: number; d: number; h: number }[]
  roads: Road[]
  tracks: Pt[][]
  parks: { name: string | null; poly: Ring }[]
  landmarks: { cnTower: Pt }
  /** middle of the drawn area (skyline and sky are laid out around it) */
  centre: Pt
}

export const DATA = index as unknown as WorldIndex
/** The playable area's bounding box; the area itself is the union of REGIONS. */
export const BOUNDS: Region = DATA.core
export const REGIONS: Region[] = DATA.regions
export const ROADS = DATA.roads
export const CENTRE: Pt = DATA.centre
/** How far the drawn area reaches from CENTRE (to its furthest corner): the far skyline and clouds start beyond it. */
export const HALF_LENGTH = Math.max(
  ...[DATA.context.minX, DATA.context.maxX].flatMap((x) => [DATA.context.minZ, DATA.context.maxZ].map((z) => Math.hypot(x - CENTRE[0], z - CENTRE[1]))),
)

const NAMED = ROADS.filter((r) => r.name && r.w >= 7 && r.kind !== 'service')
const SHORT: [RegExp, string][] = [
  [/ Street West$/, ' St W'],
  [/ Street East$/, ' St E'],
  [/ Street$/, ' St'],
  [/ Avenue$/, ' Ave'],
]
/** The street a spot is on (the nearest named street, as the signs abbreviate it: "King St W"). */
export function streetNameAt(x: number, z: number) {
  let best = Infinity
  let name = ''
  for (const r of NAMED)
    for (let i = 1; i < r.line.length; i++) {
      const [ax, az] = r.line[i - 1]
      const [bx, bz] = r.line[i]
      const d = Math.sqrt(distSqPointSeg(x, z, ax, az, bx, bz)) - r.w / 2
      if (d < best) {
        best = d
        name = r.name!
      }
    }
  for (const [re, to] of SHORT) name = name.replace(re, to)
  return name
}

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
  {
    id: 'union',
    kind: 'nb',
    glyph: '5',
    title: 'Test marker · Front St at Union Station, 1.9 km',
    desc: 'Down University and along Front to the north sidewalk across from Union Station. The PATH runs underneath the whole way.',
    x: 1758,
    z: 653.5,
  },
]
