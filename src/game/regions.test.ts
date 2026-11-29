import { describe, expect, it } from 'vitest'
import { REGIONS } from './level'
import { inRegions, outline, outsideRects } from './regions'

// an L: a long strip and a tall block overlapping at its east end (like Queen West and downtown)
const L = [
  { minX: 0, maxX: 100, minZ: 0, maxZ: 10 },
  { minX: 90, maxX: 120, minZ: 0, maxZ: 60 },
]

describe('playable area made of rectangles', () => {
  it('outlines an L with six walls, each with the outside on the right side', () => {
    const segs = outline(L)
    expect(segs).toHaveLength(6)
    for (const [x0, z0, x1, z1, out] of segs) {
      const mx = (x0 + x1) / 2
      const mz = (z0 + z1) / 2
      const step = z0 === z1 ? [0, out * 0.5] : [out * 0.5, 0]
      expect(inRegions(L, mx + step[0], mz + step[1]), `outside of ${[x0, z0, x1, z1]}`).toBe(false)
      expect(inRegions(L, mx - step[0], mz - step[1]), `inside of ${[x0, z0, x1, z1]}`).toBe(true)
    }
  })

  it('keeps walls apart where the outside switches sides along one line', () => {
    // two blocks touching along z = 10: one above it on the left, one below it on the right
    const segs = outline([
      { minX: 0, maxX: 10, minZ: 0, maxZ: 10 },
      { minX: 10, maxX: 20, minZ: 10, maxZ: 20 },
    ]).filter(([, z0, , z1]) => z0 === 10 && z1 === 10)
    expect(segs.map((s) => s[4]).sort()).toEqual([-1, 1])
  })

  it('covers the bounding box outside the area with rectangles, and nothing inside it', () => {
    const out = outsideRects(L)
    const area = out.reduce((n, r) => n + (r.maxX - r.minX) * (r.maxZ - r.minZ), 0)
    expect(area).toBe(120 * 60 - (100 * 10 + 30 * 60 - 10 * 10))
    for (const r of out) expect(inRegions(L, (r.minX + r.maxX) / 2, (r.minZ + r.maxZ) / 2)).toBe(false)
  })

  it('joins Queen West, downtown, Wolseley St and Nathan Phillips Square into one area', () => {
    expect(REGIONS.length).toBe(4)
    // Queen West's rectangle with downtown hanging off its east end, Wolseley off its west end, north side, and the
    // square standing on the north side of Queen between University and Bay
    expect(outline(REGIONS)).toHaveLength(14)
    // Osgoode (Queen & University) is in both Queen West and downtown: the way from one to the other
    expect(REGIONS.slice(0, 2).every((r) => inRegions([r], 1450, 0))).toBe(true)
    // and up Bathurst from Queen onto Wolseley (the walk to the cat's porch)
    expect(inRegions([REGIONS[0]], 0, -78) && inRegions([REGIONS[2]], 0, -78)).toBe(true)
    // and from Queen's north sidewalk into the square, in front of City Hall
    expect(inRegions([REGIONS[1]], 1750, -78) && inRegions([REGIONS[3]], 1750, -78) && inRegions(REGIONS, 1750, -140)).toBe(true)
  })
})
