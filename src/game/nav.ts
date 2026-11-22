// Nav grid + A* for tap-to-walk. Built from the same footprints as the physics colliders.

import { bbox, distToRingEdges, pointInRing, segSegDist, type Pt, type Ring } from './geom'

type Obstacle = { poly: Ring }
type Prepared = { poly: Ring; minX: number; minZ: number; maxX: number; maxZ: number }

export type Vec2 = { x: number; z: number }
export type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number }

/** Per-search working memory for A*, indexed by cell id (r * cols + c). */
export interface SearchScratch {
  /** cost so far, Infinity if not reached in this search */
  g(i: number): number
  set(i: number, g: number, from: number): void
  from(i: number): number
  done(i: number): boolean
  finish(i: number): void
}

/**
 * A walkable grid and A* over it. Subclasses say which cells are walkable, whether a straight line is clear, and
 * where a search keeps its working memory: NavGrid is one dense grid (stations, the PATH's floors), TiledNav
 * (tiledNav.ts) a grid stored per map tile (the street).
 */
export abstract class GridNav {
  abstract readonly cell: number
  abstract readonly cols: number
  abstract readonly rows: number
  abstract readonly bounds: Bounds
  abstract walkable(c: number, r: number): boolean
  /** True if the straight segment keeps the player's clearance all the way. */
  abstract lineClear(a: Vec2, b: Vec2): boolean
  /** Fresh working memory for one search. */
  protected abstract scratch(): SearchScratch
  /** Corner of cell (0, 0); `bounds` is the walkable area taps are clamped to (they differ for TiledNav). */
  protected get originX() {
    return this.bounds.minX
  }
  protected get originZ() {
    return this.bounds.minZ
  }
  /** How much the search trusts its distance estimate over 1 (see findPath). */
  protected greed = 1.05
  /** Cost of stepping onto a walkable cell, per metre (1 = plain floor). */
  protected stepCost(_c: number, _r: number) {
    return 1
  }
  /** Cells the search may step onto (TiledNav narrows a long search to a corridor). */
  protected allowed(_c: number, _r: number) {
    return true
  }
  /** The search's distance estimate from cell (c, r) to the goal cell, in cells. */
  protected estimate(c: number, r: number, gc: number, gr: number) {
    return octile(c, r, gc, gr)
  }
  /** The nearest point of the walkable area to p (taps outside it are moved here first). */
  protected clampToArea(p: Vec2): Vec2 {
    return {
      x: Math.min(this.bounds.maxX - 0.01, Math.max(this.bounds.minX, p.x)),
      z: Math.min(this.bounds.maxZ - 0.01, Math.max(this.bounds.minZ, p.z)),
    }
  }

  toCell(p: Vec2): [number, number] {
    return [Math.floor((p.x - this.originX) / this.cell), Math.floor((p.z - this.originZ) / this.cell)]
  }

  toWorld(c: number, r: number): Vec2 {
    return { x: this.originX + (c + 0.5) * this.cell, z: this.originZ + (r + 0.5) * this.cell }
  }

  inside(c: number, r: number) {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows
  }

  walkableAt(p: Vec2) {
    const [c, r] = this.toCell(p)
    return this.walkable(c, r)
  }

  /** Nearest walkable cell centre to p, searching rings out to maxRadius metres. */
  nearestWalkable(p: Vec2, maxRadius = 20): Vec2 | null {
    const clamped = this.clampToArea(p)
    const [c0, r0] = this.toCell(clamped)
    if (this.walkable(c0, r0)) return this.walkableAt(p) ? { x: p.x, z: p.z } : this.toWorld(c0, r0)
    const maxRing = Math.ceil(maxRadius / this.cell)
    for (let ring = 1; ring <= maxRing; ring++) {
      let best: [number, number] | null = null
      let bestD = Infinity
      for (let dr = -ring; dr <= ring; dr++) {
        for (let dc = -ring; dc <= ring; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== ring) continue
          const c = c0 + dc
          const r = r0 + dr
          if (!this.walkable(c, r)) continue
          const d = dc * dc + dr * dr
          if (d < bestD) {
            bestD = d
            best = [c, r]
          }
        }
      }
      if (best) return this.toWorld(best[0], best[1])
    }
    return null
  }

  /** A* (8-connected, no corner cutting) then string-pulled. Returns waypoints excluding the start. */
  findPath(start: Vec2, goal: Vec2): Vec2[] | null {
    const s = this.walkableAt(start) ? start : this.nearestWalkable(start, 3)
    const g = this.walkableAt(goal) ? goal : this.nearestWalkable(goal)
    if (!s || !g) return null
    if (this.lineClear(s, g)) return [g]
    const [sc, sr] = this.toCell(s)
    const [gc, gr] = this.toCell(g)
    const S = this.scratch()
    const cols = this.cols
    const heap = new MinHeap()
    const si = sr * cols + sc
    const gi = gr * cols + gc
    S.set(si, 0, -1)
    heap.push(si, this.estimate(sc, sr, gc, gr))
    const D = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
    ]
    let found = false
    while (heap.size) {
      const cur = heap.pop()
      if (cur === gi) {
        found = true
        break
      }
      if (S.done(cur)) continue
      S.finish(cur)
      const cc = cur % cols
      const cr = (cur - cc) / cols
      const gCur = S.g(cur)
      for (const [dc, dr, cost] of D) {
        const nc = cc + dc
        const nr = cr + dr
        if (!this.walkable(nc, nr) || !this.allowed(nc, nr)) continue
        if (dc && dr && (!this.walkable(cc + dc, cr) || !this.walkable(cc, cr + dr))) continue
        const ni = nr * cols + nc
        if (S.done(ni)) continue
        const t = gCur + cost * this.stepCost(nc, nr)
        if (t < S.g(ni)) {
          S.set(ni, t, cur)
          // heuristic weighted 5 % over 1: on a long open street plain A* expands a wide band of equally good cells
          // (50 ms for a 1.2 km walk); this keeps it to a narrow one (about 10 ms), and the two straightening passes
          // below remove the small zigzags it leaves
          heap.push(ni, t + this.estimate(nc, nr, gc, gr) * this.greed)
        }
      }
    }
    if (!found) return null
    const cells: Vec2[] = []
    for (let i = gi; i !== -1 && i !== si; i = S.from(i)) {
      const c = i % cols
      cells.push(this.toWorld(c, (i - c) / cols))
    }
    cells.reverse()
    cells[cells.length - 1] = g
    // string pulling: from each anchor, go as far along the cell path as the straight line stays clear. Galloping
    // (doubling the stride while the line is clear, halving it when it isn't) keeps a 1 km walk to a few dozen
    // sight-line checks instead of one per cell; every accepted segment is still checked clear.
    const out: Vec2[] = []
    let anchor = s
    let i = 0
    while (i < cells.length) {
      let j = i
      let step = 1
      while (step >= 1) {
        const k = Math.min(cells.length - 1, j + step)
        if (k > j && this.lineClear(anchor, cells[k])) {
          j = k
          step *= 2
        } else step = step === 1 ? 0 : step >> 1
      }
      out.push(cells[j])
      anchor = cells[j]
      i = j + 1
    }
    // second pass: drop any waypoint the previous one can already see past
    const straight: Vec2[] = []
    let from = s
    for (let k = 0; k < out.length; k++) {
      if (k + 1 < out.length && this.lineClear(from, out[k + 1])) continue
      straight.push(out[k])
      from = out[k]
    }
    return straight
  }
}

/** One dense grid, rasterised from obstacle outlines or from a floor mask. */
export class NavGrid extends GridNav {
  readonly cell: number
  readonly cols: number
  readonly rows: number
  readonly bounds: Bounds
  /** 1 = blocked */
  readonly blocked: Uint8Array
  private readonly obstacles: Prepared[]
  private readonly inflate: number
  /** built from a raster (fromMask): straight lines are checked against the grid itself */
  private sampled = false
  private gScore = new Float32Array(0)
  private came = new Int32Array(0)
  private seen = new Uint32Array(0)
  private closed = new Uint32Array(0)
  private epoch = 0

  constructor(bounds: Bounds, obstacles: Obstacle[], inflate: number, cell = 0.5) {
    super()
    this.cell = cell
    this.bounds = bounds
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell)
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell)
    this.blocked = new Uint8Array(this.cols * this.rows)
    this.obstacles = obstacles.map((o) => ({ poly: o.poly, ...bbox(o.poly) }))
    this.inflate = inflate
    const edge = Math.ceil(inflate / cell)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (r < edge || c < edge || r >= this.rows - edge || c >= this.cols - edge) this.blocked[r * this.cols + c] = 1
      }
    }
    // rasterise each obstacle's inflated footprint: a cell is blocked if its centre is inside the footprint
    // or closer than `inflate` to one of its edges
    for (const o of this.obstacles) {
      const c0 = Math.max(0, Math.floor((o.minX - inflate - bounds.minX) / cell))
      const c1 = Math.min(this.cols - 1, Math.ceil((o.maxX + inflate - bounds.minX) / cell))
      const r0 = Math.max(0, Math.floor((o.minZ - inflate - bounds.minZ) / cell))
      const r1 = Math.min(this.rows - 1, Math.ceil((o.maxZ + inflate - bounds.minZ) / cell))
      for (let r = r0; r <= r1; r++) {
        const z = bounds.minZ + (r + 0.5) * cell
        for (let c = c0; c <= c1; c++) {
          const i = r * this.cols + c
          if (this.blocked[i]) continue
          const x = bounds.minX + (c + 0.5) * cell
          if (pointInRing(x, z, o.poly) || distToRingEdges(x, z, o.poly) < inflate) this.blocked[i] = 1
        }
      }
    }
  }

  /**
   * A grid from a walkable raster (1 = floor, same cells as this grid) instead of obstacle outlines, for indoor
   * floors: only cells whose four neighbours are floor too are walkable, which keeps the player's centre off the walls.
   */
  static fromMask(bounds: Bounds, cell: number, floor: Uint8Array): NavGrid {
    const g = new NavGrid(bounds, [], 0, cell)
    g.sampled = true
    const { cols, rows } = g
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c
        const inner = c > 0 && r > 0 && c < cols - 1 && r < rows - 1
        g.blocked[i] = inner && floor[i] && floor[i - 1] && floor[i + 1] && floor[i - cols] && floor[i + cols] ? 0 : 1
      }
    }
    return g
  }

  walkable(c: number, r: number) {
    return this.inside(c, r) && this.blocked[r * this.cols + c] === 0
  }

  // search buffers are reused: a cell's entries only count if it was touched in this search (stamp === epoch),
  // so a long walk doesn't pay for clearing three grid-sized arrays every time
  protected scratch(): SearchScratch {
    const N = this.cols * this.rows
    if (this.gScore.length !== N) {
      this.gScore = new Float32Array(N)
      this.came = new Int32Array(N)
      this.seen = new Uint32Array(N)
      this.closed = new Uint32Array(N)
      this.epoch = 0
    }
    const epoch = ++this.epoch
    const { gScore, came, seen, closed } = this
    return {
      g: (i) => (seen[i] === epoch ? gScore[i] : Infinity),
      set: (i, g, from) => {
        gScore[i] = g
        came[i] = from
        seen[i] = epoch
      },
      from: (i) => came[i],
      done: (i) => closed[i] === epoch,
      finish: (i) => {
        closed[i] = epoch
      },
    }
  }

  /**
   * True if a straight segment keeps the full clearance from every obstacle and the world edge.
   * Exact segment-vs-polygon distance, so smoothed paths never shave a building corner.
   */
  lineClear(a: Vec2, b: Vec2): boolean {
    if (this.sampled) {
      // every quarter cell along the line must be on a walkable cell
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (this.cell / 4)))
      for (let i = 0; i <= n; i++) {
        const c = Math.floor((a.x + ((b.x - a.x) * i) / n - this.bounds.minX) / this.cell)
        const r = Math.floor((a.z + ((b.z - a.z) * i) / n - this.bounds.minZ) / this.cell)
        if (!this.walkable(c, r)) return false
      }
      return true
    }
    const m = this.inflate - 0.02 // grid cell centres sit right at the inflated edge; allow for that
    const bd = this.bounds
    for (const p of [a, b]) {
      if (p.x < bd.minX + m || p.x > bd.maxX - m || p.z < bd.minZ + m || p.z > bd.maxZ - m) return false
    }
    const A: Pt = [a.x, a.z]
    const B: Pt = [b.x, b.z]
    const sx0 = Math.min(a.x, b.x) - m
    const sx1 = Math.max(a.x, b.x) + m
    const sz0 = Math.min(a.z, b.z) - m
    const sz1 = Math.max(a.z, b.z) + m
    for (const o of this.obstacles) {
      if (o.maxX < sx0 || o.minX > sx1 || o.maxZ < sz0 || o.minZ > sz1) continue
      if (pointInRing(a.x, a.z, o.poly)) return false
      const r = o.poly
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        if (segSegDist(A, B, r[j], r[i]) < m) return false
      }
    }
    return true
  }
}

function octile(c: number, r: number, gc: number, gr: number) {
  const dx = Math.abs(c - gc)
  const dy = Math.abs(r - gr)
  return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)
}

export class MinHeap {
  private ids: number[] = []
  private keys: number[] = []
  get size() {
    return this.ids.length
  }
  push(id: number, key: number) {
    const ids = this.ids
    const keys = this.keys
    let i = ids.length
    ids.push(id)
    keys.push(key)
    while (i > 0) {
      const p = (i - 1) >> 1
      if (keys[p] <= key) break
      ids[i] = ids[p]
      keys[i] = keys[p]
      i = p
    }
    ids[i] = id
    keys[i] = key
  }
  pop(): number {
    const ids = this.ids
    const keys = this.keys
    const top = ids[0]
    const lastId = ids.pop()!
    const lastKey = keys.pop()!
    const n = ids.length
    if (n) {
      let i = 0
      for (;;) {
        const l = 2 * i + 1
        if (l >= n) break
        const r = l + 1
        const m = r < n && keys[r] < keys[l] ? r : l
        if (keys[m] >= lastKey) break
        ids[i] = ids[m]
        keys[i] = keys[m]
        i = m
      }
      ids[i] = lastId
      keys[i] = lastKey
    }
    return top
  }
}

export function pathLength(from: Vec2, path: Vec2[]) {
  let d = 0
  let p = from
  for (const q of path) {
    d += Math.hypot(q.x - p.x, q.z - p.z)
    p = q
  }
  return d
}
