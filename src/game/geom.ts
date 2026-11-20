// 2D polygon helpers on the ground plane (x, z). Rings are counter-clockwise in x/z and not closed.

import { ShapeUtils, Vector2 } from 'three'

export type Pt = [number, number]
export type Ring = Pt[]

export function signedArea(r: Ring) {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j][0] * r[i][1] - r[i][0] * r[j][1]
  return a / 2
}

export function bbox(r: Ring) {
  let minX = Infinity
  let minZ = Infinity
  let maxX = -Infinity
  let maxZ = -Infinity
  for (const [x, z] of r) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (z < minZ) minZ = z
    if (z > maxZ) maxZ = z
  }
  return { minX, minZ, maxX, maxZ }
}

export function pointInRing(x: number, z: number, r: Ring) {
  let inside = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i]
    const [xj, zj] = r[j]
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside
  }
  return inside
}

/** Squared distance from point p to segment ab. */
export function distSqPointSeg(px: number, pz: number, ax: number, az: number, bx: number, bz: number) {
  const vx = bx - ax
  const vz = bz - az
  const L = vx * vx + vz * vz
  const t = L ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / L)) : 0
  const dx = px - (ax + vx * t)
  const dz = pz - (az + vz * t)
  return dx * dx + dz * dz
}

export function distToRingEdges(x: number, z: number, r: Ring) {
  let best = Infinity
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const d = distSqPointSeg(x, z, r[j][0], r[j][1], r[i][0], r[i][1])
    if (d < best) best = d
  }
  return Math.sqrt(best)
}

function segsIntersect(a: Pt, b: Pt, c: Pt, d: Pt) {
  const o = (p: Pt, q: Pt, r: Pt) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
  const d1 = o(c, d, a)
  const d2 = o(c, d, b)
  const d3 = o(a, b, c)
  const d4 = o(a, b, d)
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
}

/** Minimum distance between segment ab and segment cd (0 if they cross). */
export function segSegDist(a: Pt, b: Pt, c: Pt, d: Pt) {
  if (segsIntersect(a, b, c, d)) return 0
  return Math.sqrt(
    Math.min(
      distSqPointSeg(a[0], a[1], c[0], c[1], d[0], d[1]),
      distSqPointSeg(b[0], b[1], c[0], c[1], d[0], d[1]),
      distSqPointSeg(c[0], c[1], a[0], a[1], b[0], b[1]),
      distSqPointSeg(d[0], d[1], a[0], a[1], b[0], b[1]),
    ),
  )
}

/** Triangulate a simple ring; returns index triples into the ring. */
export function triangulate(r: Ring): [number, number, number][] {
  const tris = ShapeUtils.triangulateShape(
    r.map(([x, z]) => new Vector2(x, z)),
    [],
  )
  return tris as [number, number, number][]
}

function isConvex(poly: Ring) {
  let sign = 0
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]
    const b = poly[(i + 1) % poly.length]
    const c = poly[(i + 2) % poly.length]
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])
    if (Math.abs(cr) < 1e-9) continue
    const s = Math.sign(cr)
    if (sign && s !== sign) return false
    sign = s
  }
  return true
}

/**
 * Split a simple ring into convex pieces (triangulate, then greedily merge neighbours while the union stays
 * convex — Hertel–Mehlhorn). Physics needs convex shapes so "is this point inside a building" stays exact.
 */
export function convexPieces(r: Ring): Ring[] {
  if (r.length <= 3 || isConvex(r)) return [r.slice()]
  let pieces: number[][] = triangulate(r).map((t) => [...t])
  let merged = true
  while (merged) {
    merged = false
    outer: for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const u = mergeAlongSharedEdge(pieces[i], pieces[j])
        if (u && isConvex(u.map((k) => r[k]))) {
          pieces[i] = u
          pieces.splice(j, 1)
          merged = true
          break outer
        }
      }
    }
  }
  pieces = pieces.map((p) => (signedArea(p.map((k) => r[k])) < 0 ? p.reverse() : p))
  return pieces.map((p) => p.map((k) => r[k]))
}

/** Union of two index polygons that share exactly one edge, or null. */
function mergeAlongSharedEdge(a: number[], b: number[]): number[] | null {
  for (let i = 0; i < a.length; i++) {
    const a0 = a[i]
    const a1 = a[(i + 1) % a.length]
    for (let j = 0; j < b.length; j++) {
      const b0 = b[j]
      const b1 = b[(j + 1) % b.length]
      if ((a0 === b1 && a1 === b0) || (a0 === b0 && a1 === b1)) {
        // walk a from a1 round to a0, then b's remaining vertices between the shared pair
        const out: number[] = []
        for (let k = 0; k < a.length; k++) out.push(a[(i + 1 + k) % a.length])
        // out ends with a0; insert b's vertices that are not a0/a1, in b's order after the shared edge
        const sameDir = a0 === b0
        const rest: number[] = []
        for (let k = 0; k < b.length; k++) {
          const v = b[(j + 1 + k) % b.length]
          if (v !== a0 && v !== a1) rest.push(v)
        }
        if (sameDir) rest.reverse()
        return [...out, ...rest]
      }
    }
  }
  return null
}

/** Ring grown outward by d metres (mitred corners, miter length capped at 3·d). */
export function offsetRing(r: Ring, d: number): Ring {
  const n = r.length
  const normals: Pt[] = []
  for (let i = 0; i < n; i++) {
    const a = r[i]
    const b = r[(i + 1) % n]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    let nx = (b[1] - a[1]) / len
    let nz = -(b[0] - a[0]) / len
    if (pointInRing((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05, r)) {
      nx = -nx
      nz = -nz
    }
    normals.push([nx, nz])
  }
  return r.map((p, i) => {
    const n0 = normals[(i + n - 1) % n]
    const n1 = normals[i]
    let mx = n0[0] + n1[0]
    let mz = n0[1] + n1[1]
    const ml = Math.hypot(mx, mz)
    if (ml < 1e-6) return [p[0] + n1[0] * d, p[1] + n1[1] * d]
    mx /= ml
    mz /= ml
    const cos = mx * n1[0] + mz * n1[1]
    const k = Math.min(3, 1 / Math.max(cos, 1e-3)) * d
    return [p[0] + mx * k, p[1] + mz * k]
  })
}
