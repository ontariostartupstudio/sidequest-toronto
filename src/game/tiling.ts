// How the street world is cut up and stored: the baked files' shapes (scripts/bake-world.mjs writes them, the game
// reads them) and the tile grid. No data imports here, so the bake can load it before any baked file exists.

import type { Pt, Ring } from './geom'
import type { House } from './houses'
import type { Footprint, Region, Road } from './level'
import type { ShopSign } from './streetLife'

/** Map tiles are TILE metres square, aligned to the local frame's origin. */
export const TILE = 128
/** Nav cells, in metres; a tile is PAGE × PAGE cells. */
export const NAV_CELL = 0.5
export const PAGE = TILE / NAV_CELL
/** How far a walkable cell's centre keeps from obstacles: the player's radius (0.35 m) and a margin. */
export const NAV_INFLATE = 0.5

export const tileKey = (i: number, j: number) => `${i}_${j}`
export const tileOf = (x: number, z: number): [number, number] => [Math.floor(x / TILE), Math.floor(z / TILE)]

/** Map-wide data, small enough to ship with the game. */
export type WorldIndex = {
  /** the bake's tile files are in public/world/<version>/ */
  version: string
  source: { massing: string; osm: string; origin: { lat: number; lon: number }; angleDeg: number }
  /** bounding box of `regions` */
  core: Region
  /** the playable area: the union of these */
  regions: Region[]
  context: Region
  centre: Pt
  roads: Road[]
  tracks: Pt[][]
  parks: { name: string | null; poly: Ring }[]
  skyline: { x: number; z: number; w: number; d: number; h: number }[]
  landmarks: { cnTower: Pt }
  /** playable buildings (their fades are indexed by `bid`) */
  buildingCount: number
  /** bike-share docks, map-wide (rides.ts offers the nearest) */
  docks: Footprint[]
  /** traffic signals (traffic.ts stops cars at them) */
  signals: Pt[]
  /** keys of the tiles that have a file */
  tiles: string[]
  /** for each of `tiles`, metres its things reach outside its square */
  reach: number[]
  /** each tile's tall blocks as boxes [x, z, width, depth, height], drawn while the tile itself isn't */
  far: Record<string, number[][]>
  /** the PATH's doors to the playable street, both ways */
  pathDoors: PathDoor[]
  /** the named buildings over the PATH, at the walkway beneath each */
  pathTowers: PathTower[]
  /** overhead signs at the PATH's junctions */
  pathSigns: PathSign[]
  /** Nathan Phillips Square: drawn by world/Ground.tsx (paving, lawns) and world/Square.tsx (the pool, the arches) */
  square: { name: string; plaza: Ring; lawns: Ring[]; pool: Ring; arches: number[][] }
}

/**
 * A PATH exit that works both ways: (x, z) is its door on the street, facing (nx, nz) towards the street, with its
 * sign at (sx, sz); (px, pz) is where it comes out on `level`, underground.
 */
export type PathDoor = {
  name: string
  x: number
  z: number
  nx: number
  nz: number
  sx: number
  sz: number
  level: 'path' | 'pathLower'
  px: number
  pz: number
}

/** A named building over the PATH, at the walkway beneath it on `level`. */
export type PathTower = { name: string; level: 'path' | 'pathLower'; x: number; z: number }
/** A line on a junction sign: its text, an arrow (0 ahead, 1 right, 2 behind, 3 left) and the walk's length (m). */
export type SignLine = [string, number, number]
/**
 * An overhead sign at a PATH junction, at (x, z) on `level`; its front faces (fx, fz), and each face's lines have
 * arrows for someone facing that face.
 */
export type PathSign = { level: 'path' | 'pathLower'; x: number; z: number; fx: number; fz: number; front: SignLine[]; back: SignLine[] }

/** The nav grid, one run-length encoded page per tile with any walkable cell (see bake.ts navPages). */
export type NavPages = { cell: number; pages: Record<string, number[]> }

export type TileBuilding = {
  /** index of a playable building (fades), or -1 for the blocks around the playable area */
  bid: number
  key: string
  poly: Ring
  h: number
  house?: House
  /** a low building on a side street: drawn as housing */
  side?: boolean
}
/** A Graffiti Alley wall: ends left to right as seen from the lane, already off the wall; `k0` is its first mural. */
export type Mural = { bid?: number; a: Pt; c: Pt; n: Pt; len: number; top: number; k0: number }
export type Awning = { x: number; z: number; yaw: number; width: number; color: number }
/** A convex prism for the colliders: `camera` ones also keep the camera out. */
export type Hull = { ring: Ring; y: number; h: number; camera: boolean }

export type TileData = {
  buildings: TileBuilding[]
  signs: ShopSign[]
  murals: Mural[]
  awnings: Awning[]
  props: Footprint[]
  hulls: Hull[]
}
