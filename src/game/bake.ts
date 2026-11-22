// Bakes the street world for the game: runs the placement in place.ts once, then cuts everything into map tiles the
// game loads as the player gets near (world/tiles.ts). Called by scripts/bake-world.mjs at build time and by the
// unit tests; never shipped to the game.

import { createHash } from 'node:crypto'
import { bbox, convexPieces, distSqPointSeg, pointInRing, signedArea, type Pt, type Ring } from './geom'
import { hash } from './hash'
import { houseFor, onSideStreet, type House } from './houses'
import type { Footprint, Road } from './level'
import { NAV_CELL, NAV_INFLATE, PAGE, TILE, tileKey, type Awning, type Hull, type Mural, type NavPages, type PathDoor, type TileBuilding, type TileData, type WorldIndex } from './tiling'
import { NavGrid } from './nav'
import { BOUNDS, BUILDINGS, DATA, FURNITURE, HOUSES, isDowntown, OBSTACLES, OUTSIDE, PROPS, REGIONS, ROADS, SIGNS } from './place'
import { PATH, pathWorld, type FloorId, type PathFloor } from './path'
import { inRegions } from './regions'
import { namedStreets, shortName, streetName } from './streets'
import { nearestRoad, readable, STREET_LIFE } from './streetLife'

const r2 = (v: number) => Math.round(v * 100) / 100
const ring2 = (r: Ring): Ring => r.map(([x, z]) => [r2(x), r2(z)])
const centroid = (poly: Ring): Pt => {
  let cx = 0
  let cz = 0
  for (const [x, z] of poly) {
    cx += x / poly.length
    cz += z / poly.length
  }
  return [cx, cz]
}
const keyAt = (x: number, z: number) => tileKey(Math.floor(x / TILE), Math.floor(z / TILE))

// ---------- Graffiti Alley: Rush Lane east of Portland is painted floor to roof ----------
const ALLEY = ROADS.filter((r) => r.name === 'Rush Lane' || r.name === 'Graffiti Alley')
const ALLEY_FROM_X = 160

function muralWalls(b: Footprint): Mural[] {
  const out: Mural[] = []
  if (b.h < 2.5 || !ALLEY.length) return out
  const r = b.poly
  for (let i = 0; i < r.length; i++) {
    const a = r[i]
    const c = r[(i + 1) % r.length]
    const len = Math.hypot(c[0] - a[0], c[1] - a[1])
    if (len < 1.5) continue
    const mx = (a[0] + c[0]) / 2
    const mz = (a[1] + c[1]) / 2
    if (mx < ALLEY_FROM_X) continue
    const near = nearestRoad(mx, mz, ALLEY)
    if (near.d > near.road.w / 2 + 4.5) continue
    let nx = (c[1] - a[1]) / len
    let nz = -(c[0] - a[0]) / len
    if (pointInRing(mx + nx * 0.05, mz + nz * 0.05, r)) {
      nx = -nx
      nz = -nz
    }
    if ((nx * (near.q[0] - mx) + nz * (near.q[1] - mz)) / (near.d || 1) < 0.5) continue
    // painted 4 cm off the wall, left to right as seen from the lane
    const off = (p: Pt): Pt => [r2(p[0] + nx * 0.04), r2(p[1] + nz * 0.04)]
    const [left, right] = readable(off(a), off(c), [nx, nz])
    // which of the four murals the wall starts with
    const k0 = Math.floor(hash(b.id + a[0]) * 4)
    out.push({ a: left, c: right, n: [r2(nx), r2(nz)], len: r2(len), top: r2(Math.min(b.h - 0.4, 7)), k0 })
  }
  return out
}

// ---------- shop awnings on main-street frontages ----------
const AWNING_COLORS = [0x3f8a63, 0xc8473e, 0x2f6a9e, 0xe0a33f, 0xe8e2d0, 0x4f9aa1, 0xb85a8a, 0x5f6b78]
const MAIN = ROADS.filter((r) => r.kind === 'secondary')

function distToMain(x: number, z: number) {
  let best = Infinity
  let w = 0
  for (const r of MAIN)
    for (let i = 1; i < r.line.length; i++) {
      const d = Math.sqrt(distSqPointSeg(x, z, r.line[i - 1][0], r.line[i - 1][1], r.line[i][0], r.line[i][1]))
      if (d < best) {
        best = d
        w = r.w
      }
    }
  return best - w / 2
}

function awnings(b: Footprint): Awning[] {
  const out: Awning[] = []
  if (b.h > 22) return out
  const r = b.poly
  for (let i = 0; i < r.length; i++) {
    const a = r[i]
    const c = r[(i + 1) % r.length]
    const len = Math.hypot(c[0] - a[0], c[1] - a[1])
    if (len < 3.5) continue
    const tx = (c[0] - a[0]) / len
    const tz = (c[1] - a[1]) / len
    let nx = tz
    let nz = -tx
    const mx = (a[0] + c[0]) / 2
    const mz = (a[1] + c[1]) / 2
    if (pointInRing(mx + nx * 0.05, mz + nz * 0.05, r)) {
      nx = -nx
      nz = -nz
    }
    // a frontage: on the sidewalk side of a main street, facing it
    const d0 = distToMain(mx, mz)
    if (d0 > 7 || distToMain(mx + nx * 2, mz + nz * 2) > d0 - 1.5) continue
    const n = Math.max(1, Math.round(len / 6))
    const seg = len / n
    for (let k = 0; k < n; k++) {
      if (hash(`${b.id}-${i}-${k}`) < 0.3) continue
      const s = seg * (k + 0.5)
      out.push({
        x: r2(a[0] + tx * s + nx * 0.62),
        z: r2(a[1] + tz * s + nz * 0.62),
        yaw: r2(Math.atan2(nx, nz)),
        width: r2(Math.min(seg - 0.6, 4.6)),
        color: AWNING_COLORS[Math.floor(hash(`${b.id}-${i}-${k}c`) * AWNING_COLORS.length)],
      })
    }
  }
  return out
}

// ---------- colliders: each footprint split into convex prisms ----------
function hulls(o: Footprint): Hull[] {
  // a zero-area sliver has no convex hull (Rapier returns null and collider creation throws)
  return convexPieces(o.poly)
    .filter((piece) => Math.abs(signedArea(piece)) > 0.01)
    .map((piece) => ({ ring: ring2(piece), y: o.y ?? 0, h: r2(o.h), camera: o.kind === 'building' || !!o.blocksCamera }))
}

const roundHouse = (h: House): House => ({
  ...h,
  o: [r2(h.o[0]), r2(h.o[1])],
  bays: h.bays.map(ring2),
  porches: h.porches.map((p) => ({ ring: ring2(p.ring), posts: p.posts.map(([x, z]) => [r2(x), r2(z)] as Pt) })),
})

const roundProp = (p: Footprint): Footprint => ({
  ...p,
  poly: ring2(p.poly),
  ...(p.x != null ? { x: r2(p.x), z: r2(p.z!) } : {}),
  ...(p.heading != null ? { heading: r2(p.heading) } : {}),
})

// ---------- the nav grid, as one page per tile ----------
/**
 * Two flags per 0.5 m cell: 1 = walkable (the player's centre fits: the cell centre is NAV_INFLATE clear of every
 * obstacle), 2 = clear (every point of the cell is NAV_INFLATE clear, so a straight line through clear cells
 * never shaves a corner). Pages are run-length encoded: [value, run, value, run, ...] over the page's cells.
 */
function navPages(walk: NavGrid): NavPages {
  // the parts of the bounding box outside the playable area are obstacles too
  const clear = new NavGrid(BOUNDS, [...OBSTACLES, ...OUTSIDE], NAV_INFLATE + (NAV_CELL * Math.SQRT2) / 2, NAV_CELL)
  const pages: Record<string, number[]> = {}
  const i0 = Math.floor(BOUNDS.minX / TILE)
  const i1 = Math.floor((BOUNDS.maxX - 1e-6) / TILE)
  const j0 = Math.floor(BOUNDS.minZ / TILE)
  const j1 = Math.floor((BOUNDS.maxZ - 1e-6) / TILE)
  for (let j = j0; j <= j1; j++)
    for (let i = i0; i <= i1; i++) {
      const runs: number[] = []
      let any = false
      let v = -1
      let n = 0
      for (let r = 0; r < PAGE; r++) {
        const z = j * TILE + (r + 0.5) * NAV_CELL
        for (let c = 0; c < PAGE; c++) {
          const x = i * TILE + (c + 0.5) * NAV_CELL
          const p = { x, z }
          const val = walk.walkableAt(p) ? 1 | (clear.walkableAt(p) ? 2 : 0) : 0
          if (val) any = true
          if (val === v) n++
          else {
            if (n) runs.push(v, n)
            v = val
            n = 1
          }
        }
      }
      runs.push(v, n)
      if (any) pages[tileKey(i, j)] = runs
    }
  return { cell: NAV_CELL, pages }
}

// ---------- the PATH's doors to the street ----------
/**
 * How far (metres) from where OSM maps an exit's top its street door may be: many come up inside a tower's lobby, and
 * the door is out at the tower's frontage (one lobby in the First Canadian Place block is 70 m from its street).
 */
const LOBBY_REACH = 80
/** Exits whose street ends are this close (metres) share one door. */
const DOOR_MERGE = 6

/**
 * Which cells of each PATH floor can be walked to from St Andrew (across the stairs between the floors): OSM leaves
 * a few corridor pieces unconnected, and a door down into one would strand the player.
 */
function reachableFromStAndrew(floors: Record<FloorId, PathFloor>, standrewUp: { x: number; z: number }[]) {
  const seen = { [-1]: new Uint8Array(floors[-1].cols * floors[-1].rows), [-2]: new Uint8Array(floors[-2].cols * floors[-2].rows) } as Record<FloorId, Uint8Array>
  const queue: [FloorId, number][] = []
  const seed = (id: FloorId, x: number, z: number) => {
    const n = floors[id].nav
    const [c, r] = n.toCell({ x, z })
    if (!n.walkable(c, r) || seen[id][r * n.cols + c]) return
    seen[id][r * n.cols + c] = 1
    queue.push([id, r * n.cols + c])
  }
  for (const u of standrewUp) seed(-1, u.x, u.z)
  for (;;) {
    while (queue.length) {
      const [id, i] = queue.pop()!
      const n = floors[id].nav
      const c = i % n.cols
      const r = (i - c) / n.cols
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const cc = c + dc
        const rr = r + dr
        if (!n.walkable(cc, rr) || seen[id][rr * n.cols + cc]) continue
        seen[id][rr * n.cols + cc] = 1
        queue.push([id, rr * n.cols + cc])
      }
    }
    // stairs from reached ground take the search to the other floor
    for (const id of [-1, -2] as FloorId[])
      for (const l of floors[id].links) {
        if (l.to.level !== 'path' && l.to.level !== 'pathLower') continue
        const n = floors[id].nav
        const [c, r] = n.toCell(l)
        if (seen[id][r * n.cols + c]) seed(l.to.level === 'path' ? -1 : -2, l.to.x, l.to.z)
      }
    if (!queue.length) break
  }
  return (id: FloorId, x: number, z: number) => {
    const n = floors[id].nav
    const [c, r] = n.toCell({ x, z })
    return n.walkable(c, r) && seen[id][r * n.cols + c] === 1
  }
}

/**
 * Where an exit whose top OSM maps at (x, z) opens onto the street: out from there towards the street it's named
 * after, or the nearest street if it has no name: the first walkable spot on the way, the building's frontage.
 */
function doorOnStreet(walk: NavGrid, named: Road[], x: number, z: number, name: string | null) {
  const here = walk.walkableAt({ x, z }) ? { x, z } : null
  if (here) return here
  // towards its own street, or (unnamed, or a name no street here has) the nearest one
  const own = name ? named.filter((r) => shortName(r.name!) === name) : []
  const on = own.length ? own : named
  const [qx, qz] = nearestRoad(x, z, on).q
  const len = Math.hypot(qx - x, qz - z)
  if (len > LOBBY_REACH) return null
  for (let t = 0; t <= len; t += 0.5) {
    const p = { x: x + ((qx - x) * t) / len, z: z + ((qz - z) * t) / len }
    if (walk.walkableAt(p)) return p
  }
  return walk.nearestWalkable({ x: qx, z: qz }, 10)
}

/**
 * Every PATH exit whose door is on the playable street becomes a door both ways: its walkable spot on the street
 * (nearest to where OSM maps it, often inside a tower's lobby) and its spot underground, connected to St Andrew.
 */
/** What became of each PATH exit whose top is on the playable street (the tests check every one is accounted for). */
export type ExitOutcome = 'door' | 'shares a door' | 'not in the PATH built so far' | 'not connected underground' | 'no street door'

function pathDoors(walk: NavGrid) {
  const { floors, standrewUp } = pathWorld()
  const reached = reachableFromStAndrew(floors, standrewUp)
  const named = namedStreets(ROADS)
  const doors: PathDoor[] = []
  const outcomes: { exit: (typeof PATH.exits)[number]; outcome: ExitOutcome }[] = []
  // the concourse's exits first: where two share a door, it opens onto the main level
  for (const e of [...PATH.exits].sort((a, b) => b.floor - a.floor)) {
    const [tx, tz] = e.top
    if (!inRegions(REGIONS, tx, tz)) continue
    const f = floors[e.floor]
    const out = (outcome: ExitOutcome) => outcomes.push({ exit: e, outcome })
    const below = f.nav.nearestWalkable({ x: e.at[0], z: e.at[1] }, 6)
    if (!below) {
      out('not in the PATH built so far')
      continue
    }
    if (!reached(e.floor, below.x, below.z)) {
      out('not connected underground')
      continue
    }
    const street = doorOnStreet(walk, named, tx, tz, e.name)
    if (!street) {
      out('no street door')
      continue
    }
    if (doors.some((d) => Math.hypot(d.x - street.x, d.z - street.z) < DOOR_MERGE)) {
      out('shares a door')
      continue
    }
    out('door')
    // the sign faces the street, beside the door (where the player comes out) on whichever side has room
    const q = nearestRoad(street.x, street.z, named).q
    const len = Math.hypot(q[0] - street.x, q[1] - street.z) || 1
    const nx = (q[0] - street.x) / len
    const nz = (q[1] - street.z) / len
    const spots = [1.3, -1.3, 2, -2].map((s) => ({ x: street.x + nx * 0.3 + nz * s, z: street.z + nz * 0.3 - nx * s }))
    const sign = spots.find((p) => walk.walkableAt(p)) ?? { x: street.x + nx * 1.2, z: street.z + nz * 1.2 }
    doors.push({
      name: e.name ?? streetName(named, street.x, street.z),
      x: r2(street.x),
      z: r2(street.z),
      nx: r2(nx),
      nz: r2(nz),
      sx: r2(sign.x),
      sz: r2(sign.z),
      level: f.level,
      px: r2(below.x),
      pz: r2(below.z),
    })
  }
  return { doors, outcomes }
}

/** Blocks this tall (metres) also get a far stand-in: from Queen West, downtown's towers are well past the tiles drawn. */
const FAR_MIN_H = 35

export function bakeWorld() {
  // the street's walkable cells (the parts of the bounding box outside the playable area are obstacles too)
  const walk = new NavGrid(BOUNDS, [...OBSTACLES, ...OUTSIDE], NAV_INFLATE, NAV_CELL)
  const doors = pathDoors(walk)
  const tiles = new Map<string, TileData>()
  const tile = (k: string) => {
    let t = tiles.get(k)
    if (!t) tiles.set(k, (t = { buildings: [], signs: [], murals: [], awnings: [], props: [], hulls: [] }))
    return t
  }
  const add = (b: { poly: Ring; h: number }, key: string, bid: number, house: House | null | undefined) => {
    const [cx, cz] = centroid(b.poly)
    const t = tile(keyAt(cx, cz))
    const tb: TileBuilding = { bid, key, poly: ring2(b.poly), h: r2(b.h) }
    if (house) tb.house = roundHouse(house)
    else if (!isDowntown(b.poly) && onSideStreet(b.poly, b.h, ROADS)) tb.side = true
    t.buildings.push(tb)
    return t
  }
  BUILDINGS.forEach((b, i) => {
    const t = add(b, b.id, i, HOUSES.get(b.id))
    for (const s of SIGNS) if (s.building === b.id) t.signs.push(s)
    for (const m of muralWalls(b)) t.murals.push({ ...m, bid: i })
    t.awnings.push(...awnings(b))
  })
  DATA.contextBuildings.forEach((b, i) => add(b, `c${i}`, -1, isDowntown(b.poly) ? null : houseFor(b.poly, b.h, ROADS, 1000 + i)))
  for (const p of PROPS) {
    const [x, z] = p.x != null ? [p.x, p.z!] : centroid(p.poly)
    tile(keyAt(x, z)).props.push(roundProp(p))
  }
  for (const o of OBSTACLES) {
    const [x, z] = centroid(o.poly)
    tile(keyAt(x, z)).hulls.push(...hulls(o))
  }
  // tiles that only have ground (streets, rails, parks: drawn by world/Ground.tsx) get a file too, empty but listed
  const ground = (b: { minX: number; maxX: number; minZ: number; maxZ: number }, reach: number) => {
    for (let j = Math.floor((b.minZ - reach) / TILE); j <= Math.floor((b.maxZ + reach) / TILE); j++)
      for (let i = Math.floor((b.minX - reach) / TILE); i <= Math.floor((b.maxX + reach) / TILE); i++) tile(tileKey(i, j))
  }
  for (const r of ROADS) ground(bbox(r.line), (r.w + 44) / 2)
  for (const t of DATA.tracks) ground(bbox(t), 1)
  for (const p of DATA.parks) ground(bbox(p.poly), 0)
  const tileList = [...tiles.keys()].sort()
  // how far each tile's things reach outside its square (things belong to the tile of their centre): the streamer
  // draws and collides with a tile this much further out, so nothing inside the fog is ever left out. Per tile, so
  // one long footprint (Union Station's train shed) doesn't widen every other tile's reach.
  const reach = tileList.map((k) => {
    const [i, j] = k.split('_').map(Number)
    const t = tiles.get(k)!
    const out = ([x, z]: Pt) => Math.hypot(Math.max(i * TILE - x, 0, x - (i + 1) * TILE), Math.max(j * TILE - z, 0, z - (j + 1) * TILE))
    let m = 0
    for (const ring of [...t.buildings.map((b) => b.poly), ...t.hulls.map((h) => h.ring), ...t.props.map((p) => p.poly)])
      for (const p of ring) m = Math.max(m, out(p))
    return Math.ceil(m)
  })
  // tall blocks as plain boxes, by tile: world/FarTowers.tsx draws them while their tile is out of range
  const far: Record<string, number[][]> = {}
  for (const k of tileList) {
    const boxes = tiles
      .get(k)!
      .buildings.filter((b) => b.h >= FAR_MIN_H)
      .map((b) => {
        const { minX, maxX, minZ, maxZ } = bbox(b.poly)
        const r1 = (v: number) => Math.round(v * 10) / 10
        return [r1((minX + maxX) / 2), r1((minZ + maxZ) / 2), r1(maxX - minX), r1(maxZ - minZ), r1(b.h)]
      })
    if (boxes.length) far[k] = boxes
  }
  // the tile files live in a folder named after their content, so a game page loaded before a deploy never mixes
  // its own index with a newer bake's tiles
  const hash = createHash('sha1')
  for (const k of tileList) hash.update(k).update(JSON.stringify(tiles.get(k)))
  const index: WorldIndex = {
    version: hash.digest('hex').slice(0, 10),
    source: DATA.source,
    core: DATA.core,
    regions: DATA.regions,
    context: DATA.context,
    centre: DATA.centre,
    roads: DATA.roads.map((r: Road) => ({ ...r, line: r.line.map(([x, z]) => [r2(x), r2(z)] as Pt) })),
    tracks: DATA.tracks.map((t) => t.map(([x, z]) => [r2(x), r2(z)] as Pt)),
    parks: DATA.parks,
    skyline: DATA.skyline.map((b) => ({ x: r2(b.x), z: r2(b.z), w: r2(b.w), d: r2(b.d), h: Math.round(b.h * 10) / 10 })),
    landmarks: DATA.landmarks,
    buildingCount: BUILDINGS.length,
    docks: FURNITURE.filter((f) => f.prop === 'bikeshare').map(roundProp),
    signals: STREET_LIFE.furniture.filter((f) => f.k === 'signal').map((f) => [r2(f.x), r2(f.z)] as Pt),
    tiles: tileList,
    reach,
    far,
    pathDoors: doors.doors,
  }
  return { index, nav: navPages(walk), tiles, exits: doors.outcomes }
}

