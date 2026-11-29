// The PATH, John St to Yonge St: Toronto's underground walkway from OpenStreetMap (path.json). Its two floors become
// walkable rasters (1 m cells) from the mapped corridors and their widths; floors, ceilings and walls are built from
// the raster, shops and exits go on the nearest wall, and stairs link the floors and the platforms of St Andrew, Union
// and King. Pure logic: world/Path.tsx draws it, PhysicsLayer gives it colliders, rides.ts offers the stairs.

import raw from './data/path.json'
import { distSqPointSeg, pointInRing, type Pt } from './geom'
import { NavGrid, type Bounds } from './nav'
import { KING, LINE, PLATFORM_LEN, ST_ANDREW, UNDER_Y, UNION, type Station, type StationId } from './subway'

export type FloorId = -1 | -2
/** The level each floor is in the game (runtime.ts). */
export type PathLevel = 'path' | 'pathLower'
type Data = {
  corridors: { floor: FloorId; line: Pt[]; w: number; name: string | null }[]
  areas: { floor: FloorId; ring: Pt[]; name: string | null }[]
  /** subway platforms, with their OSM level (-2, or -3 beneath a -2 concourse) */
  platforms: { ring: Pt[]; level?: number }[]
  stairs: { from: { at: Pt; floor: FloorId }; to: { at: Pt; floor: FloorId }; name: string | null }[]
  exits: { floor: FloorId; at: Pt; top: Pt; name: string | null }[]
  shops: { name: string; cat: 'shop' | 'food' | 'cafe' | 'service'; floor: FloorId; x: number; z: number }[]
}
export const PATH = raw as unknown as Data

const CELL = 1
/**
 * The PATH built so far: under the playable downtown streets, John St to Yonge St, City Hall to Union. Keep in step with
 * KEEP in scripts/import-path.mjs and scripts/import-towers.mjs, which decide what's imported.
 */
const AREA: Bounds = { minX: 1060, maxX: 2160, minZ: -320, maxZ: 900 }
export const PATH_CEILING = 3.6
/** Floor height of each PATH floor: the concourse 6 m down, the lower level with the subway platforms. */
export const PATH_Y: Record<FloorId, number> = { [-1]: -6, [-2]: UNDER_Y } as Record<FloorId, number>
/** Walkway pieces smaller than this (m²) are mapping fragments with no way in. */
const MIN_PIECE = 40

export type Rect = { x0: number; z0: number; x1: number; z1: number }
/** A straight run of wall; (nx, nz) points into the walkway. */
export type Wall = { x0: number; z0: number; x1: number; z1: number; nx: number; nz: number }
export type SignKind = 'shop' | 'food' | 'cafe' | 'service' | 'exit' | 'stairs' | 'station'
/** A panel on a wall: centre (x, z) on the wall line, facing (nx, nz), w metres wide. */
export type Sign = { x: number; z: number; nx: number; nz: number; w: number; text: string; kind: SignKind }
/** Stairs: standing near (x, z) on this floor the player can take them to `to`. */
export type Link = { x: number; z: number; label: string; to: { level: PathLevel | StationId; x: number; z: number } }
/** Line 1's stations whose stairs come up into the PATH (Osgoode's go up to Queen St). */
export const PATH_STATIONS: Station[] = [ST_ANDREW, UNION, KING]
const stationOfLink = (l: Link) => PATH_STATIONS.find((s) => s.id === l.to.level) ?? null
/** Half a platform's length, less room for the stairs at its end. */
const PLATFORM_HALF = PLATFORM_LEN / 2 - 6

export type PathFloor = {
  floor: FloorId
  level: PathLevel
  y: number
  bounds: Bounds
  cols: number
  rows: number
  /** 1 = walkway */
  mask: Uint8Array
  nav: NavGrid
  rects: Rect[]
  /** the rock between the corridors, merged into blocks (their colliders) */
  rock: Rect[]
  walls: Wall[]
  signs: Sign[]
  links: Link[]
  names: { x: number; z: number; name: string }[]
}

// ---------- the raster ----------
function rasterise(floor: FloorId) {
  const cols = Math.round((AREA.maxX - AREA.minX) / CELL)
  const rows = Math.round((AREA.maxZ - AREA.minZ) / CELL)
  const m = new Uint8Array(cols * rows)
  const each = (x0: number, z0: number, x1: number, z1: number, fn: (i: number, x: number, z: number) => void) => {
    const c0 = Math.max(0, Math.floor((x0 - AREA.minX) / CELL))
    const c1 = Math.min(cols - 1, Math.floor((x1 - AREA.minX) / CELL))
    const r0 = Math.max(0, Math.floor((z0 - AREA.minZ) / CELL))
    const r1 = Math.min(rows - 1, Math.floor((z1 - AREA.minZ) / CELL))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) fn(r * cols + c, AREA.minX + (c + 0.5) * CELL, AREA.minZ + (r + 0.5) * CELL)
  }
  for (const k of PATH.corridors) {
    if (k.floor !== floor) continue
    const h = k.w / 2
    for (let i = 1; i < k.line.length; i++) {
      const [ax, az] = k.line[i - 1]
      const [bx, bz] = k.line[i]
      each(Math.min(ax, bx) - h, Math.min(az, bz) - h, Math.max(ax, bx) + h, Math.max(az, bz) + h, (j, x, z) => {
        if (distSqPointSeg(x, z, ax, az, bx, bz) <= h * h) m[j] = 1
      })
    }
  }
  for (const a of PATH.areas) {
    if (a.floor !== floor) continue
    const xs = a.ring.map((p) => p[0])
    const zs = a.ring.map((p) => p[1])
    each(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), (j, x, z) => {
      if (pointInRing(x, z, a.ring)) m[j] = 1
    })
  }
  if (floor === -2) {
    // the subway platforms and their tracks are stations of their own, not walkway (those on this level: Union's
    // Line 1 platforms are beneath its concourse)
    for (const p of PATH.platforms) {
      if ((p.level ?? -2) < -2.5) continue
      const xs = p.ring.map((q) => q[0])
      const zs = p.ring.map((q) => q[1])
      each(Math.min(...xs) - 6, Math.min(...zs) - 6, Math.max(...xs) + 6, Math.max(...zs) + 6, (j) => (m[j] = 0))
    }
    // and the stations on this level, platform and tracks, each box clear of walkway
    for (const st of LINE) {
      if (st.y !== UNDER_Y) continue
      const box = st.rect(-st.halfBoxL - 2, st.halfBoxL + 2, -st.halfBoxW - 2, st.halfBoxW + 2)
      const bxs = box.map((q) => q[0])
      const bzs = box.map((q) => q[1])
      each(Math.min(...bxs), Math.min(...bzs), Math.max(...bxs), Math.max(...bzs), (j, x, z) => {
        const q = st.toStation(x, z)
        if (Math.abs(q.u) < st.halfBoxL + 2 && Math.abs(q.v) < st.halfBoxW + 2) m[j] = 0
      })
    }
  }
  dropFragments(m, cols, rows)
  // crop to what's there, with a margin of rock around it
  let c0 = cols
  let c1 = 0
  let r0 = rows
  let r1 = 0
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!m[r * cols + c]) continue
      c0 = Math.min(c0, c)
      c1 = Math.max(c1, c)
      r0 = Math.min(r0, r)
      r1 = Math.max(r1, r)
    }
  }
  c0 = Math.max(0, c0 - 2)
  r0 = Math.max(0, r0 - 2)
  c1 = Math.min(cols - 1, c1 + 2)
  r1 = Math.min(rows - 1, r1 + 2)
  const w = c1 - c0 + 1
  const h = r1 - r0 + 1
  const mask = new Uint8Array(w * h)
  for (let r = 0; r < h; r++) mask.set(m.subarray((r + r0) * cols + c0, (r + r0) * cols + c0 + w), r * w)
  const bounds = { minX: AREA.minX + c0 * CELL, maxX: AREA.minX + (c1 + 1) * CELL, minZ: AREA.minZ + r0 * CELL, maxZ: AREA.minZ + (r1 + 1) * CELL }
  return { mask, cols: w, rows: h, bounds }
}

function dropFragments(m: Uint8Array, cols: number, rows: number) {
  const seen = new Uint8Array(m.length)
  const stack: number[] = []
  const piece: number[] = []
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || seen[s]) continue
    piece.length = 0
    stack.push(s)
    seen[s] = 1
    while (stack.length) {
      const i = stack.pop()!
      piece.push(i)
      const c = i % cols
      for (const j of [c > 0 ? i - 1 : -1, c < cols - 1 ? i + 1 : -1, i - cols, i + cols]) {
        if (j < 0 || j >= m.length || !m[j] || seen[j]) continue
        seen[j] = 1
        stack.push(j)
      }
    }
    if (piece.length * CELL * CELL < MIN_PIECE) for (const i of piece) m[i] = 0
  }
  void rows
}

/** Floor cells merged into as few rectangles as possible (for the floor, ceiling and their colliders). */
function rectangles(mask: Uint8Array, cols: number, rows: number, b: Bounds): Rect[] {
  const used = new Uint8Array(mask.length)
  const out: Rect[] = []
  const free = (c: number, r: number) => mask[r * cols + c] === 1 && !used[r * cols + c]
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (!free(c, r)) continue
      let w = 1
      while (c + w < cols && free(c + w, r)) w++
      let h = 1
      grow: while (r + h < rows) {
        for (let k = 0; k < w; k++) if (!free(c + k, r + h)) break grow
        h++
      }
      for (let dr = 0; dr < h; dr++) used.fill(1, (r + dr) * cols + c, (r + dr) * cols + c + w)
      out.push({ x0: b.minX + c * CELL, z0: b.minZ + r * CELL, x1: b.minX + (c + w) * CELL, z1: b.minZ + (r + h) * CELL })
    }
  }
  return out
}

/** Every edge between walkway and rock, merged into straight runs. */
function wallRuns(mask: Uint8Array, cols: number, rows: number, b: Bounds): Wall[] {
  const at = (c: number, r: number) => (c >= 0 && r >= 0 && c < cols && r < rows ? mask[r * cols + c] : 0)
  const out: Wall[] = []
  // edges along z, at x = minX + c: walkway on the east side (normal +x) or the west side (normal -x)
  for (let c = 0; c <= cols; c++) {
    let run = 0
    let start = 0
    for (let r = 0; r <= rows; r++) {
      const side = r < rows ? at(c, r) - at(c - 1, r) : 0
      if (side !== run) {
        if (run) {
          const x = b.minX + c * CELL
          out.push({ x0: x, z0: b.minZ + start * CELL, x1: x, z1: b.minZ + r * CELL, nx: run, nz: 0 })
        }
        run = side
        start = r
      }
    }
  }
  // edges along x, at z = minZ + r
  for (let r = 0; r <= rows; r++) {
    let run = 0
    let start = 0
    for (let c = 0; c <= cols; c++) {
      const side = c < cols ? at(c, r) - at(c, r - 1) : 0
      if (side !== run) {
        if (run) {
          const z = b.minZ + r * CELL
          out.push({ x0: b.minX + start * CELL, z0: z, x1: b.minX + c * CELL, z1: z, nx: 0, nz: run })
        }
        run = side
        start = c
      }
    }
  }
  return out
}

// ---------- signs on the walls ----------
/** Put a panel `w` wide on the wall nearest (x, z), where it fits and doesn't cover another one. */
function placer(walls: Wall[]) {
  const taken = new Map<Wall, [number, number][]>()
  return (x: number, z: number, w: number, maxD: number): Omit<Sign, 'text' | 'kind'> | null => {
    const near = walls
      .map((wl) => {
        // (walls are axis-aligned: a cheap box test first)
        if (Math.min(wl.x0, wl.x1) > x + maxD || Math.max(wl.x0, wl.x1) < x - maxD || Math.min(wl.z0, wl.z1) > z + maxD || Math.max(wl.z0, wl.z1) < z - maxD) return null
        const len = Math.hypot(wl.x1 - wl.x0, wl.z1 - wl.z0)
        if (len < w + 0.4) return null
        const t = ((x - wl.x0) * (wl.x1 - wl.x0) + (z - wl.z0) * (wl.z1 - wl.z0)) / (len * len)
        const k = Math.max((w / 2 + 0.2) / len, Math.min(1 - (w / 2 + 0.2) / len, t))
        const px = wl.x0 + (wl.x1 - wl.x0) * k
        const pz = wl.z0 + (wl.z1 - wl.z0) * k
        // only the side of the wall that faces the walkway
        const d = Math.hypot(px - x, pz - z)
        return d <= maxD ? { wl, len, s: k * len, d } : null
      })
      .filter((q) => q !== null)
      .sort((a, b) => a.d - b.d)
      .slice(0, 6)
    for (const { wl, len, s } of near) {
      const list = taken.get(wl) ?? []
      // the spot itself, else slide along the wall to the nearest free one
      for (const shift of [0, 1, -1, 2, -2, 3, -3].map((k) => k * (w + 0.4))) {
        const at = s + shift
        if (at < w / 2 + 0.2 || at > len - w / 2 - 0.2) continue
        if (list.some(([a, b]) => at + w / 2 > a && at - w / 2 < b)) continue
        list.push([at - w / 2 - 0.2, at + w / 2 + 0.2])
        taken.set(wl, list)
        const k = at / len
        return { x: wl.x0 + (wl.x1 - wl.x0) * k, z: wl.z0 + (wl.z1 - wl.z0) * k, nx: wl.nx, nz: wl.nz, w }
      }
    }
    return null
  }
}

// ---------- the floors ----------
function buildFloor(floor: FloorId): PathFloor {
  const { mask, cols, rows, bounds } = rasterise(floor)
  const walls = wallRuns(mask, cols, rows, bounds)
  return {
    floor,
    level: floor === -1 ? 'path' : 'pathLower',
    y: PATH_Y[floor],
    bounds,
    cols,
    rows,
    mask,
    nav: NavGrid.fromMask(bounds, CELL, mask),
    rects: rectangles(mask, cols, rows, bounds),
    rock: rectangles(mask.map((v) => 1 - v), cols, rows, bounds),
    walls,
    signs: [],
    links: [],
    names: PATH.corridors
      .filter((k) => k.floor === floor && k.name && k.name !== 'PATH')
      .flatMap((k) => k.line.map(([x, z]) => ({ x, z, name: k.name! }))),
  }
}

/** Where the player is headed in the PATH: the Line 1 platforms under it (the status line's distances). */
export const LANDMARKS = PATH_STATIONS.map((st) => ({ name: st.name, x: st.at(0, 0)[0], z: st.at(0, 0)[1] }))

/** The named part of the PATH nearest a point (a concourse, promenade or teamway), else just "PATH". */
export function placeName(f: PathFloor, x: number, z: number) {
  let best = 'PATH'
  let bd = 18 * 18
  for (const n of f.names) {
    const d = (n.x - x) ** 2 + (n.z - z) ** 2
    if (d < bd) [best, bd] = [n.name, d]
  }
  return best
}

/**
 * Builds the PATH's floors, stairs and signs (tens of milliseconds): on first use, when the player first goes
 * underground, so the street's start-up doesn't pay for it.
 */
function buildWorld() {
  const floors = { [-1]: buildFloor(-1), [-2]: buildFloor(-2) } as Record<FloorId, PathFloor>
  // stairs between the floors, both ends on walkable ground; flights side by side are one stairway
  const snap = (f: PathFloor, [x, z]: Pt) => f.nav.nearestWalkable({ x, z }, 6)
  const add = (f: PathFloor, l: Link) => {
    if (!f.links.some((o) => o.to.level === l.to.level && Math.hypot(o.x - l.x, o.z - l.z) < 10)) f.links.push(l)
  }
  for (const s of PATH.stairs) {
    if (s.from.floor !== -2 || s.to.floor !== -1) continue
    const lo = snap(floors[-2], s.from.at)
    const hi = snap(floors[-1], s.to.at)
    if (!lo || !hi) continue
    add(floors[-2], { x: lo.x, z: lo.z, label: 'Stairs up to the PATH', to: { level: 'path', x: hi.x, z: hi.z } })
    const below = placeName(floors[-2], lo.x, lo.z)
    add(floors[-1], { x: hi.x, z: hi.z, label: below === 'PATH' ? 'Stairs down' : `Stairs down to ${below}`, to: { level: 'pathLower', x: lo.x, z: lo.z } })
  }
  // each station's platform: the stairs at an end come up into the concourse above, where there's walkway near. A
  // platform a floor below the lower level (Union's) has its concourse right over it instead: one stairway up from
  // the middle of the longest stretch of walkway above the platform.
  const stationUp = {} as Record<StationId, StationUp[]>
  for (const st of PATH_STATIONS) {
    if (st.y < UNDER_Y) {
      const f = floors[-2]
      const over = (u: number) => [-1, 0, 1].some((k) => f.nav.walkableAt({ x: st.at(u, k * st.halfW)[0], z: st.at(u, k * st.halfW)[1] }))
      let best = { u0: 0, len: 0 }
      for (let u = -PLATFORM_HALF; u <= PLATFORM_HALF; ) {
        if (!over(u)) {
          u++
          continue
        }
        const u0 = u
        while (u <= PLATFORM_HALF && over(u)) u++
        if (u - u0 > best.len) best = { u0, len: u - u0 }
      }
      const u = Math.round(best.u0 + best.len / 2)
      const [x, z] = st.at(u, 0)
      const hi = best.len >= 4 ? f.nav.nearestWalkable({ x, z }, 6) : null
      stationUp[st.id] = hi ? [{ u, end: 1, level: f.level, x: hi.x, z: hi.z }] : []
    } else
      stationUp[st.id] = st.stairs.flatMap((s) => {
        const [x, z] = st.at(s.u, 0)
        const hi = floors[-1].nav.nearestWalkable({ x, z }, 25)
        return hi ? [{ u: s.u, end: s.end, level: floors[-1].level, x: hi.x, z: hi.z }] : []
      })
    for (const up of stationUp[st.id]) {
      const [x, z] = st.at(up.u, 0)
      add(floorOfId(floors, up.level), { x: up.x, z: up.z, label: `Down to ${st.name} · Line 1`, to: { level: st.id, x, z } })
    }
  }
  // shops, cafés and food on the wall of their unit; exits and stairs signed where they are
  for (const f of Object.values(floors)) {
    const place = placer(f.walls)
    for (const l of f.links) {
      const p = place(l.x, l.z, 2.6, 8)
      const st = stationOfLink(l)
      if (p) f.signs.push({ ...p, text: st ? `${st.name} · Line 1` : l.to.level === 'path' ? 'Up · PATH' : 'Down · lower level', kind: st ? 'station' : 'stairs' })
    }
    for (const e of PATH.exits) {
      if (e.floor !== f.floor) continue
      const [x, z] = e.at
      if (x < f.bounds.minX || x > f.bounds.maxX || z < f.bounds.minZ || z > f.bounds.maxZ) continue
      const p = place(x, z, 2.6, 6)
      if (p) f.signs.push({ ...p, text: e.name ? `Exit · ${e.name}` : 'Exit', kind: 'exit' })
    }
    for (const s of PATH.shops) {
      if (s.floor !== f.floor) continue
      const p = place(s.x, s.z, 4, 12)
      if (p) f.signs.push({ ...p, text: s.name, kind: s.cat })
    }
  }
  return { floors, stationUp }
}
/** Stairs up from a station's platform: from the platform end at `u` to (x, z) on the PATH's `level`. */
export type StationUp = { u: number; end: -1 | 1; level: PathLevel; x: number; z: number }
const floorOfId = (floors: Record<FloorId, PathFloor>, level: PathLevel) => (level === 'path' ? floors[-1] : floors[-2])
let world: ReturnType<typeof buildWorld> | null = null
/** The PATH's floors and the stations' stairs up into it (built on first use). */
export function pathWorld() {
  return (world ??= buildWorld())
}
export const floorOfLevel = (level: string): PathFloor | null => (level === 'path' ? pathWorld().floors[-1] : level === 'pathLower' ? pathWorld().floors[-2] : null)
