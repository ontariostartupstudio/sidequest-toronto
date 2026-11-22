// The street's nav grid, stored a map tile at a time (baked by bake.ts navPages). Its cells and A* are the same as
// NavGrid's; what differs is memory: pages exist only for tiles with walkable ground, and a search allocates its
// working arrays only for the tiles it reaches, so a long walk costs what it explores, not the size of the map.

import { GridNav, MinHeap, type Bounds, type SearchScratch, type Vec2 } from './nav'
import { inRegions } from './regions'
import { PAGE, TILE, type NavPages } from './tiling'

const WALK = 1
const CLEAR = 2
/**
 * Stepping onto a cell that's walkable but not clear (close to a wall) costs this much more: routes keep to open
 * ground where they can, which is where straight lines are allowed, so a long walk straightens into a few legs
 * instead of hugging every shopfront.
 */
const NEAR_WALL = 3
/** Working-memory pages kept between searches (each ~0.75 MB): enough for a long walk without reallocating. */
const KEEP_SCRATCH = 24
/** Decoded pages kept (64 KB each); the rest stay run-length encoded until a search or a tap reaches them. */
const KEEP_DECODED = 64

/**
 * Long walks are planned twice: first on a coarse grid (CB × CB cells, 4 m), then on the real one inside a
 * corridor CORRIDOR coarse cells either side of the coarse route. Downtown's blocks are big: a plain search toward a
 * goal behind a tower floods everything in front of the tower first (200+ ms for 800 m); the corridor keeps it to
 * the ground the route actually uses.
 */
const CB = 8
const CPT = PAGE / CB
const CORRIDOR = 2
/** Inside the corridor the search aims this many coarse cells further along the coarse route. */
const LOOK = 3
/** Walks shorter than this (metres, straight line) skip the coarse pass. */
const COARSE_FROM = 120
/** coarse flags: walkable, open to the east neighbour, open to the south neighbour */
const C_WALK = 1
const C_EAST = 2
const C_SOUTH = 4

type ScratchPage = { g: Float32Array; from: Int32Array; mark: Uint32Array }

export class TiledNav extends GridNav {
  readonly cell: number
  readonly cols: number
  readonly rows: number
  readonly bounds: Bounds
  private readonly ox: number
  private readonly oz: number
  private readonly i0: number
  private readonly j0: number
  private readonly tilesX: number
  /** per tile (row-major over the tile grid): its run-length encoded cells, or null for solid rock */
  private readonly runs: (number[] | null)[]
  /** decoded pages (a flag byte per cell, WALK | CLEAR), least recently used first */
  private readonly decoded = new Map<number, Uint8Array>()
  private readonly spare: ScratchPage[] = []
  /** this search's working pages, by tile; `inUse` lists the tiles set, to clear before the next search */
  private live: (ScratchPage | undefined)[] = []
  private inUse: number[] = []
  private epoch = 0

  /** per tile: its coarse cells' flags (C_WALK | C_EAST | C_SOUTH), built the first time a coarse search reaches it */
  private coarse: (Uint8Array | undefined)[] = []
  private readonly ccols: number
  private coarseG = new Float32Array(0)
  private coarseFrom = new Int32Array(0)
  private coarseMark = new Uint32Array(0)
  private coarseEpoch = 0
  /** coarse cells in this search's corridor (marked with corridorEpoch), and whether the search is held to it */
  private corridor = new Uint32Array(0)
  private corridorEpoch = 0
  private useCorridor = false
  /** for each corridor cell, the furthest point of the coarse route within reach of it */
  private routeAt = new Int32Array(0)
  /** the coarse route, start to goal, its cells' centres (fine cells) and the distance left from each (fine cells) */
  private routeC: number[] = []
  private routeR: number[] = []
  private routeLeft: number[] = []
  /** where two rectangles of the walkable area overlap: the way from one to the other */
  private readonly joins: { a: number; b: number; o: Bounds }[] = []
  private readonly regions: Bounds[]

  /**
   * `bounds`: the bounding box of the walkable area; `regions`: the area itself, a union of rectangles (taps outside
   * it are moved to its nearest point; a search between two rectangles aims for where they join).
   */
  constructor(nav: NavPages, bounds: Bounds, regions: Bounds[] = [bounds]) {
    super()
    this.regions = regions
    regions.forEach((a, i) =>
      regions.forEach((b, k) => {
        if (k <= i) return
        const o = { minX: Math.max(a.minX, b.minX), maxX: Math.min(a.maxX, b.maxX), minZ: Math.max(a.minZ, b.minZ), maxZ: Math.min(a.maxZ, b.maxZ) }
        if (o.minX < o.maxX && o.minZ < o.maxZ) this.joins.push({ a: i, b: k, o })
      }),
    )
    this.cell = nav.cell
    const keys = Object.keys(nav.pages).map((k) => k.split('_').map(Number) as [number, number])
    const is = keys.map((k) => k[0])
    const js = keys.map((k) => k[1])
    this.i0 = Math.min(...is)
    this.j0 = Math.min(...js)
    this.tilesX = Math.max(...is) - this.i0 + 1
    const tilesZ = Math.max(...js) - this.j0 + 1
    this.cols = this.tilesX * PAGE
    this.rows = tilesZ * PAGE
    this.bounds = bounds
    this.ox = this.i0 * TILE
    this.oz = this.j0 * TILE
    this.ccols = this.tilesX * CPT
    this.runs = new Array(this.tilesX * tilesZ).fill(null)
    for (const [key, runs] of Object.entries(nav.pages)) {
      const [i, j] = key.split('_').map(Number)
      this.runs[(j - this.j0) * this.tilesX + (i - this.i0)] = runs
    }
  }

  protected clampToArea(p: Vec2): Vec2 {
    if (inRegions(this.regions, p.x, p.z)) return p
    let best = p
    let bestD = Infinity
    for (const r of this.regions) {
      const q = clampTo(r, p.x, p.z)
      const d = Math.hypot(q.x - p.x, q.z - p.z)
      if (d < bestD) {
        bestD = d
        best = { x: Math.min(q.x, r.maxX - 0.01), z: Math.min(q.z, r.maxZ - 0.01) }
      }
    }
    return best
  }

  /**
   * Straight-line distance, unless the cell and the goal are in different rectangles of the area: then the way
   * goes through where they join (otherwise a walk from Queen West to Front St explores every street of Queen West
   * that points at Front before turning the corner at University).
   */
  protected estimate(c: number, r: number, gc: number, gr: number) {
    if (this.useCorridor) {
      // along the coarse route: straight to a point a little further along it, then the route's length from there
      const k = Math.min(this.routeAt[(r >> 3) * this.ccols + (c >> 3)] + LOOK, this.routeC.length - 1)
      return Math.hypot(this.routeC[k] - c, this.routeR[k] - r) + this.routeLeft[k]
    }
    const straight = super.estimate(c, r, gc, gr)
    if (!this.joins.length) return straight
    const x = this.ox + (c + 0.5) * this.cell
    const z = this.oz + (r + 0.5) * this.cell
    const gx = this.ox + (gc + 0.5) * this.cell
    const gz = this.oz + (gr + 0.5) * this.cell
    let best = Infinity
    for (const j of this.joins) {
      const A = this.regions[j.a]
      const B = this.regions[j.b]
      const inA = inRegions([A], x, z)
      const inB = inRegions([B], x, z)
      const gA = inRegions([A], gx, gz)
      const gB = inRegions([B], gx, gz)
      // both in one rectangle: the straight estimate stands
      if ((inA && gA) || (inB && gB)) return straight
      if (!((inA && gB) || (inB && gA))) continue
      for (const q of [clampTo(j.o, x, z), clampTo(j.o, gx, gz)]) {
        const d = (Math.hypot(q.x - x, q.z - z) + Math.hypot(gx - q.x, gz - q.z)) / this.cell
        if (d < best) best = d
      }
    }
    return best === Infinity ? straight : Math.max(straight, best)
  }

  protected allowed(c: number, r: number) {
    return !this.useCorridor || this.corridor[(r >> 3) * this.ccols + (c >> 3)] === this.corridorEpoch
  }

  findPath(start: Vec2, goal: Vec2): Vec2[] | null {
    if (Math.hypot(goal.x - start.x, goal.z - start.z) < COARSE_FROM) return super.findPath(start, goal)
    const s = this.walkableAt(start) ? start : this.nearestWalkable(start, 3)
    const g = this.walkableAt(goal) ? goal : this.nearestWalkable(goal)
    if (!s || !g) return null
    const [sc, sr] = this.toCell(s)
    const [gc, gr] = this.toCell(g)
    const route = this.coarseRoute(sc, sr, gc, gr)
    if (route) {
      const N = this.ccols * (this.rows / CB)
      if (this.corridor.length !== N) {
        this.corridor = new Uint32Array(N)
        this.routeAt = new Int32Array(N)
      }
      const e = ++this.corridorEpoch
      route.reverse()
      this.routeC = route.map((id) => (id % this.ccols) * CB + CB / 2)
      this.routeR = route.map((id) => Math.floor(id / this.ccols) * CB + CB / 2)
      // the last point is the goal itself
      this.routeC[route.length - 1] = gc
      this.routeR[route.length - 1] = gr
      this.routeLeft = new Array(route.length).fill(0)
      for (let k = route.length - 2; k >= 0; k--)
        this.routeLeft[k] = this.routeLeft[k + 1] + Math.hypot(this.routeC[k + 1] - this.routeC[k], this.routeR[k + 1] - this.routeR[k])
      route.forEach((id, k) => {
        const C = id % this.ccols
        const R = (id - C) / this.ccols
        for (let dr = -CORRIDOR; dr <= CORRIDOR; dr++)
          for (let dc = -CORRIDOR; dc <= CORRIDOR; dc++) {
            const cc = C + dc
            const rr = R + dr
            if (cc < 0 || rr < 0 || cc >= this.ccols || rr >= this.rows / CB) continue
            // walking the route in order, later points overwrite earlier ones: each cell aims at the furthest
            this.corridor[rr * this.ccols + cc] = e
            this.routeAt[rr * this.ccols + cc] = k
          }
      })
      this.useCorridor = true
      try {
        const path = super.findPath(s, g)
        if (path) return path
      } finally {
        this.useCorridor = false
      }
    }
    // the coarse grid only approximates who connects to whom: if its corridor has no way through, search it all
    return super.findPath(s, g)
  }

  /** Coarse cell flags, building the tile's on first use. */
  private coarseFlags(C: number, R: number) {
    if (C < 0 || R < 0 || C >= this.ccols || R >= this.rows / CB) return 0
    const p = Math.floor(R / CPT) * this.tilesX + Math.floor(C / CPT)
    if (!this.runs[p]) return 0
    let t = this.coarse[p]
    if (!t) {
      t = new Uint8Array(CPT * CPT)
      const c0 = (p % this.tilesX) * PAGE
      const r0 = Math.floor(p / this.tilesX) * PAGE
      for (let b = 0; b < CPT; b++)
        for (let a = 0; a < CPT; a++) {
          const x0 = c0 + a * CB
          const y0 = r0 + b * CB
          let f = 0
          for (let y = y0; y < y0 + CB && !f; y++) for (let x = x0; x < x0 + CB; x++) if (this.walkable(x, y)) (f = C_WALK), (x = x0 + CB)
          if (f) {
            for (let y = y0; y < y0 + CB; y++)
              if (this.walkable(x0 + CB - 1, y) && this.walkable(x0 + CB, y)) {
                f |= C_EAST
                break
              }
            for (let x = x0; x < x0 + CB; x++)
              if (this.walkable(x, y0 + CB - 1) && this.walkable(x, y0 + CB)) {
                f |= C_SOUTH
                break
              }
          }
          t[b * CPT + a] = f
        }
      this.coarse[p] = t
    }
    return t[(R % CPT) * CPT + (C % CPT)]
  }

  /** Can the coarse search step from (C, R) one cell along x (dc) or z (dr)? */
  private coarseOpen(C: number, R: number, dc: number, dr: number) {
    if (dc === 1) return (this.coarseFlags(C, R) & C_EAST) !== 0
    if (dc === -1) return (this.coarseFlags(C - 1, R) & C_EAST) !== 0
    if (dr === 1) return (this.coarseFlags(C, R) & C_SOUTH) !== 0
    return (this.coarseFlags(C, R - 1) & C_SOUTH) !== 0
  }

  /** A* on the coarse grid between the coarse cells of two cells; the route's coarse cell ids, or null. */
  private coarseRoute(sc: number, sr: number, gc: number, gr: number): number[] | null {
    const cols = this.ccols
    const N = cols * (this.rows / CB)
    if (this.coarseG.length !== N) {
      this.coarseG = new Float32Array(N)
      this.coarseFrom = new Int32Array(N)
      this.coarseMark = new Uint32Array(N)
      this.coarseEpoch = 0
    }
    const reached = ++this.coarseEpoch * 2
    const S = (sr >> 3) * cols + (sc >> 3)
    const G = (gr >> 3) * cols + (gc >> 3)
    const est = (id: number) => {
      const C = id % cols
      const R = (id - C) / cols
      return this.estimate(C * CB + CB / 2, R * CB + CB / 2, gc, gr) / CB
    }
    const heap = new MinHeap()
    this.coarseG[S] = 0
    this.coarseFrom[S] = -1
    this.coarseMark[S] = reached
    heap.push(S, est(S))
    while (heap.size) {
      const cur = heap.pop()
      if (cur === G) {
        const out: number[] = []
        for (let i = G; i !== -1; i = this.coarseFrom[i]) out.push(i)
        return out
      }
      if (this.coarseMark[cur] === reached + 1) continue
      this.coarseMark[cur] = reached + 1
      const C = cur % cols
      const R = (cur - C) / cols
      for (let dr = -1; dr <= 1; dr++)
        for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue
          const ok =
            dc && dr
              ? this.coarseOpen(C, R, dc, 0) && this.coarseOpen(C + dc, R, 0, dr) && this.coarseOpen(C, R, 0, dr) && this.coarseOpen(C, R + dr, dc, 0)
              : this.coarseOpen(C, R, dc, dr)
          if (!ok) continue
          const n = cur + dr * cols + dc
          if (this.coarseMark[n] === reached + 1) continue
          const t = this.coarseG[cur] + (dc && dr ? Math.SQRT2 : 1)
          if (this.coarseMark[n] !== reached || t < this.coarseG[n]) {
            this.coarseG[n] = t
            this.coarseFrom[n] = cur
            this.coarseMark[n] = reached
            heap.push(n, t + est(n) * this.greed)
          }
        }
    }
    return null
  }

  private page(p: number): Uint8Array | null {
    const runs = this.runs[p]
    if (!runs) return null
    let page = this.decoded.get(p)
    if (page) {
      // most recently used goes last
      this.decoded.delete(p)
    } else {
      page = new Uint8Array(PAGE * PAGE)
      let at = 0
      for (let k = 0; k < runs.length; k += 2) {
        if (runs[k]) page.fill(runs[k], at, at + runs[k + 1])
        at += runs[k + 1]
      }
      if (this.decoded.size >= KEEP_DECODED) this.decoded.delete(this.decoded.keys().next().value!)
    }
    this.decoded.set(p, page)
    return page
  }

  protected get originX() {
    return this.ox
  }
  protected get originZ() {
    return this.oz
  }
  // greedier than NavGrid: the near-wall cost widens the band of equally good cells; 1.15 plans a 1.2 km walk in
  // about 11 ms (1.05 took 26 ms) for a path under 1 % longer
  protected greed = 1.15
  protected stepCost(c: number, r: number) {
    return this.flags(c, r) & CLEAR ? 1 : NEAR_WALL
  }

  // the last page looked up: A* asks about a cell's neighbours, nearly always on the same tile
  private lastP = -1
  private lastPage: Uint8Array | null = null

  private flags(c: number, r: number) {
    if (c < 0 || r < 0 || c >= this.cols || r >= this.rows) return 0
    const p = (r >> 8) * this.tilesX + (c >> 8)
    if (p !== this.lastP) {
      this.lastP = p
      this.lastPage = this.page(p)
    }
    const page = this.lastPage
    return page ? page[((r & 255) << 8) | (c & 255)] : 0
  }

  walkable(c: number, r: number) {
    return (this.flags(c, r) & WALK) !== 0
  }

  /**
   * Every quarter cell along the line is on a clear cell (one whose every point keeps the player's clearance), so
   * the line never shaves a corner. Within a metre of either end, walkable is enough: the ends are where the player
   * stands or a cell centre the search chose, and those can sit closer to a wall than a clear cell.
   */
  lineClear(a: Vec2, b: Vec2): boolean {
    const len = Math.hypot(b.x - a.x, b.z - a.z)
    const n = Math.max(1, Math.ceil(len / (this.cell / 4)))
    for (let i = 0; i <= n; i++) {
      const t = i / n
      const x = a.x + (b.x - a.x) * t
      const z = a.z + (b.z - a.z) * t
      const f = this.flags(Math.floor((x - this.ox) / this.cell), Math.floor((z - this.oz) / this.cell))
      const nearEnd = Math.min(t, 1 - t) * len < 1
      if (!(f & (nearEnd ? WALK : CLEAR))) return false
    }
    return true
  }

  protected scratch(): SearchScratch {
    // pages from earlier searches are reused; a page's entries only count if it was touched in this search
    const { cols, tilesX, spare, inUse } = this
    if (this.live.length !== this.runs.length) this.live = new Array(this.runs.length)
    for (const p of inUse) {
      if (spare.length < KEEP_SCRATCH) spare.push(this.live[p]!)
      this.live[p] = undefined
    }
    inUse.length = 0
    const pages = this.live
    const epoch = ++this.epoch
    let k = 0
    let lastP = -1
    let last: ScratchPage | undefined
    const page = (i: number, make: boolean) => {
      const c = i % cols
      const r = (i - c) / cols
      const p = (r >> 8) * tilesX + (c >> 8)
      k = ((r & 255) << 8) | (c & 255)
      if (p === lastP && last) return last
      let s = pages[p]
      if (!s && make) {
        s = spare.pop() ?? { g: new Float32Array(PAGE * PAGE), from: new Int32Array(PAGE * PAGE), mark: new Uint32Array(PAGE * PAGE) }
        pages[p] = s
        inUse.push(p)
      }
      lastP = p
      last = s
      return s
    }
    // mark: epoch * 2 once reached in this search, epoch * 2 + 1 once finished
    const reached = epoch * 2
    return {
      g: (i) => {
        const s = page(i, false)
        return s && s.mark[k] >= reached ? s.g[k] : Infinity
      },
      set: (i, g, from) => {
        const s = page(i, true)!
        s.g[k] = g
        s.from[k] = from
        s.mark[k] = reached
      },
      from: (i) => {
        const s = page(i, false)
        return s ? s.from[k] : -1
      },
      done: (i) => {
        const s = page(i, false)
        return !!s && s.mark[k] === reached + 1
      },
      finish: (i) => {
        page(i, true)!.mark[k] = reached + 1
      },
    }
  }
}

const clampTo = (r: Bounds, x: number, z: number) => ({ x: Math.min(r.maxX, Math.max(r.minX, x)), z: Math.min(r.maxZ, Math.max(r.minZ, z)) })
