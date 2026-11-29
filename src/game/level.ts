// The street world the game plays in. Coordinates are metres. Origin = Queen & Bathurst, +x = east along Queen,
// -z = north, y = up. Everything placed on the street (buildings, signs, furniture, the nav grid) is baked ahead of
// time from open data (scripts/bake-world.mjs, see bake.ts) and loaded a map tile at a time (world/tiles.ts); this
// file has the map-wide part: streets, tracks, parks, skyline, the playable area, and the test markers.

import index from './data/world/index.json'
import type { Pt, Ring } from './geom'
import { namedStreets, streetName } from './streets'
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

const NAMED = namedStreets(ROADS)
/** The street a spot is on (the nearest named street, as the signs abbreviate it: "King St W"). */
export const streetNameAt = (x: number, z: number) => streetName(NAMED, x, z)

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

/** Named places on the map: where a taxi can take you (the mission markers are in missions.ts). */
export const PLACES: MarkerDef[] = [
  { id: 'lane', kind: 'nb', glyph: '', title: 'Graffiti Alley', desc: 'Rush Lane, the painted laneway behind the shops.', x: 226, z: 43.2 },
  { id: 'corner', kind: 'nb', glyph: '', title: "Queen & Bathurst · Lam's Variety", desc: 'The north-east corner.', x: 10, z: -8 },
  { id: 'osgoode', kind: 'city', glyph: '', title: 'Osgoode station', desc: 'Queen & University.', x: 1430, z: 14 },
  { id: 'union', kind: 'city', glyph: '', title: 'Front St at Union Station', desc: 'Across from Union Station.', x: 1758, z: 653.5 },
  { id: 'square', kind: 'city', glyph: '', title: 'Nathan Phillips Square', desc: 'In front of City Hall, by the pool.', x: 1750, z: -32 },
]
