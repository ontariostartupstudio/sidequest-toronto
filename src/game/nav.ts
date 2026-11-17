// Nav grid + A* for tap-to-walk. Built from the same obstacle boxes as the physics colliders.

import type { Box } from './level'

export type Vec2 = { x: number; z: number }
export type Bounds = { minX: number; maxX: number; minZ: number; maxZ: number }

export class NavGrid {
  readonly cell: number
  readonly cols: number
  readonly rows: number
  readonly bounds: Bounds
  /** 1 = blocked */
  readonly blocked: Uint8Array
  private readonly obstacles: Box[]
  private readonly inflate: number

  constructor(bounds: Bounds, obstacles: Box[], inflate: number, cell = 0.5) {
    this.cell = cell
    this.bounds = bounds
    this.cols = Math.ceil((bounds.maxX - bounds.minX) / cell)
    this.rows = Math.ceil((bounds.maxZ - bounds.minZ) / cell)
    this.blocked = new Uint8Array(this.cols * this.rows)
    this.obstacles = obstacles
    this.inflate = inflate
    const edge = Math.ceil(inflate / cell)
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        if (r < edge || c < edge || r >= this.rows - edge || c >= this.cols - edge) this.blocked[r * this.cols + c] = 1
      }
    }
    // rasterise each obstacle's inflated footprint: a cell is blocked if its centre is inside it
    for (const o of obstacles) {
      const c0 = Math.max(0, Math.ceil((o.x - o.hx - inflate - bounds.minX) / cell - 0.5))
      const c1 = Math.min(this.cols - 1, Math.floor((o.x + o.hx + inflate - bounds.minX) / cell - 0.5))
      const r0 = Math.max(0, Math.ceil((o.z - o.hz - inflate - bounds.minZ) / cell - 0.5))
      const r1 = Math.min(this.rows - 1, Math.floor((o.z + o.hz + inflate - bounds.minZ) / cell - 0.5))
      for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) this.blocked[r * this.cols + c] = 1
    }
  }

  toCell(p: Vec2): [number, number] {
    return [
      Math.floor((p.x - this.bounds.minX) / this.cell),
      Math.floor((p.z - this.bounds.minZ) / this.cell),
    ]
  }

  toWorld(c: number, r: number): Vec2 {
    return { x: this.bounds.minX + (c + 0.5) * this.cell, z: this.bounds.minZ + (r + 0.5) * this.cell }
  }

  inside(c: number, r: number) {
    return c >= 0 && r >= 0 && c < this.cols && r < this.rows
  }

  walkable(c: number, r: number) {
    return this.inside(c, r) && this.blocked[r * this.cols + c] === 0
  }

  walkableAt(p: Vec2) {
    const [c, r] = this.toCell(p)
    return this.walkable(c, r)
  }

  /** Nearest walkable cell centre to p, searching rings out to maxRadius metres. */
  nearestWalkable(p: Vec2, maxRadius = 20): Vec2 | null {
    const clamped = {
      x: Math.min(this.bounds.maxX - 0.01, Math.max(this.bounds.minX, p.x)),
      z: Math.min(this.bounds.maxZ - 0.01, Math.max(this.bounds.minZ, p.z)),
    }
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

  /**
   * True if a straight segment keeps the full clearance from every obstacle and the world edge.
   * Exact segment-vs-inflated-box test, so smoothed paths never shave a building corner.
   */
  lineClear(a: Vec2, b: Vec2): boolean {
    const m = this.inflate - 0.02 // grid cell centres sit exactly on the inflated edge; allow for that
    const bd = this.bounds
    for (const p of [a, b]) {
      if (p.x < bd.minX + m || p.x > bd.maxX - m || p.z < bd.minZ + m || p.z > bd.maxZ - m) return false
    }
    const dx = b.x - a.x
    const dz = b.z - a.z
    for (const o of this.obstacles) {
      // slab test of the segment against the box grown by the clearance
      let t0 = 0
      let t1 = 1
      const axes: [number, number, number, number][] = [
        [a.x, dx, o.x - o.hx - m, o.x + o.hx + m],
        [a.z, dz, o.z - o.hz - m, o.z + o.hz + m],
      ]
      let hit = true
      for (const [p0, d, lo, hi] of axes) {
        if (Math.abs(d) < 1e-9) {
          if (p0 <= lo || p0 >= hi) {
            hit = false
            break
          }
        } else {
          let ta = (lo - p0) / d
          let tb = (hi - p0) / d
          if (ta > tb) [ta, tb] = [tb, ta]
          t0 = Math.max(t0, ta)
          t1 = Math.min(t1, tb)
          if (t0 >= t1) {
            hit = false
            break
          }
        }
      }
      if (hit) return false
    }
    return true
  }

  /** A* (8-connected, no corner cutting) then string-pulled. Returns waypoints excluding the start. */
  findPath(start: Vec2, goal: Vec2): Vec2[] | null {
    const s = this.walkableAt(start) ? start : this.nearestWalkable(start, 3)
    const g = this.walkableAt(goal) ? goal : this.nearestWalkable(goal)
    if (!s || !g) return null
    if (this.lineClear(s, g)) return [g]
    const [sc, sr] = this.toCell(s)
    const [gc, gr] = this.toCell(g)
    const N = this.cols * this.rows
    const gScore = new Float32Array(N).fill(Infinity)
    const came = new Int32Array(N).fill(-1)
    const closed = new Uint8Array(N)
    const heap = new MinHeap()
    const si = sr * this.cols + sc
    const gi = gr * this.cols + gc
    gScore[si] = 0
    heap.push(si, octile(sc, sr, gc, gr))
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
      if (closed[cur]) continue
      closed[cur] = 1
      const cc = cur % this.cols
      const cr = (cur - cc) / this.cols
      for (const [dc, dr, cost] of D) {
        const nc = cc + dc
        const nr = cr + dr
        if (!this.walkable(nc, nr)) continue
        if (dc && dr && (!this.walkable(cc + dc, cr) || !this.walkable(cc, cr + dr))) continue
        const ni = nr * this.cols + nc
        if (closed[ni]) continue
        const t = gScore[cur] + cost
        if (t < gScore[ni]) {
          gScore[ni] = t
          came[ni] = cur
          heap.push(ni, t + octile(nc, nr, gc, gr))
        }
      }
    }
    if (!found) return null
    const cells: Vec2[] = []
    for (let i = gi; i !== -1 && i !== si; i = came[i]) {
      const c = i % this.cols
      cells.push(this.toWorld(c, (i - c) / this.cols))
    }
    cells.reverse()
    cells[cells.length - 1] = g
    // string pulling: from each anchor, go as far along the cell path as the straight line stays clear
    const out: Vec2[] = []
    let anchor = s
    let i = 0
    while (i < cells.length) {
      let j = i
      while (j + 1 < cells.length && this.lineClear(anchor, cells[j + 1])) j++
      out.push(cells[j])
      anchor = cells[j]
      i = j + 1
    }
    return out
  }
}

function octile(c: number, r: number, gc: number, gr: number) {
  const dx = Math.abs(c - gc)
  const dy = Math.abs(r - gr)
  return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy)
}

class MinHeap {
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
