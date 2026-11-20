// The street's nav grid, stored a map tile at a time (baked by bake.ts navPages). Its cells and A* are the same as
// NavGrid's; what differs is memory: pages exist only for tiles with walkable ground, and a search allocates its
// working arrays only for the tiles it reaches, so a long walk costs what it explores, not the size of the map.

import { GridNav, type Bounds, type SearchScratch, type Vec2 } from './nav'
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

  /** `bounds`: the walkable area (taps outside it are clamped to it). */
  constructor(nav: NavPages, bounds: Bounds) {
    super()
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
    this.runs = new Array(this.tilesX * tilesZ).fill(null)
    for (const [key, runs] of Object.entries(nav.pages)) {
      const [i, j] = key.split('_').map(Number)
      this.runs[(j - this.j0) * this.tilesX + (i - this.i0)] = runs
    }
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
