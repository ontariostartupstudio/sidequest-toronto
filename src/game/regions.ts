// The playable area is a union of axis-aligned rectangles (Queen St W, and downtown above the PATH). Helpers for
// testing points against it, the rectangles of its bounding box that are outside it (the nav grid treats them as
// obstacles) and its outline (the invisible walls).

import type { Region } from './level'

export const inRegions = (rs: Region[], x: number, z: number, pad = 0) =>
  rs.some((r) => x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad)

/** The union cut on the grid of every rectangle's edges: `inside[j][i]` for the cell [xs[i], xs[i+1]] × [zs[j], zs[j+1]]. */
function cells(rs: Region[]) {
  const xs = [...new Set(rs.flatMap((r) => [r.minX, r.maxX]))].sort((a, b) => a - b)
  const zs = [...new Set(rs.flatMap((r) => [r.minZ, r.maxZ]))].sort((a, b) => a - b)
  const inside = zs.slice(0, -1).map((z0, j) =>
    xs.slice(0, -1).map((x0, i) => {
      const x = (x0 + xs[i + 1]) / 2
      const z = (z0 + zs[j + 1]) / 2
      return inRegions(rs, x, z)
    }),
  )
  return { xs, zs, inside }
}

/** Rectangles covering the parts of the bounding box outside the union (merged along x). */
export function outsideRects(rs: Region[]): Region[] {
  const { xs, zs, inside } = cells(rs)
  const out: Region[] = []
  inside.forEach((row, j) => {
    let i = 0
    while (i < row.length) {
      if (row[i]) {
        i++
        continue
      }
      let k = i
      while (k + 1 < row.length && !row[k + 1]) k++
      out.push({ minX: xs[i], maxX: xs[k + 1], minZ: zs[j], maxZ: zs[j + 1] })
      i = k + 1
    }
  })
  return out
}

/**
 * The outline of the union as straight walls: [x0, z0, x1, z1, out], where `out` (+1 or -1) is the side the outside
 * is on, along z for an edge that runs along x and along x for one that runs along z. Collinear pieces are merged
 * only while the outside stays on the same side.
 */
export function outline(rs: Region[]): [number, number, number, number, 1 | -1][] {
  const { xs, zs, inside } = cells(rs)
  const at = (i: number, j: number) => j >= 0 && j < inside.length && i >= 0 && i < inside[0].length && inside[j][i]
  const segs: [number, number, number, number, 1 | -1][] = []
  // edges along x, between row j-1 and row j: 0 = none, +1 = outside below (larger z), -1 = outside above
  for (let j = 0; j <= inside.length; j++) {
    let start = -1
    let side = 0
    for (let i = 0; i <= xs.length - 1; i++) {
      const s = i < xs.length - 1 && at(i, j - 1) !== at(i, j) ? (at(i, j - 1) ? 1 : -1) : 0
      if (s !== side) {
        if (side) segs.push([xs[start], zs[j], xs[i], zs[j], side as 1 | -1])
        start = i
        side = s
      }
    }
  }
  // edges along z, between column i-1 and column i
  for (let i = 0; i <= xs.length - 1; i++) {
    let start = -1
    let side = 0
    for (let j = 0; j <= zs.length - 1; j++) {
      const s = j < zs.length - 1 && at(i - 1, j) !== at(i, j) ? (at(i - 1, j) ? 1 : -1) : 0
      if (s !== side) {
        if (side) segs.push([xs[i], zs[start], xs[i], zs[j], side as 1 | -1])
        start = j
        side = s
      }
    }
  }
  return segs
}
