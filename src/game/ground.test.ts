import { describe, expect, it } from 'vitest'
import { DATA } from './level'
import { TILE } from './tiling'
import { chunkGround, groundChunk } from './world/Ground'

const CHUNKS = [...new Set(DATA.tiles.map(groundChunk))]

describe('ground, in chunks', () => {
  it('keeps every chunk’s triangles inside its own square, so chunks meet without overlapping', () => {
    for (const k of CHUNKS) {
      const [ci, cj] = k.split('_').map(Number)
      const x0 = ci * 2 * TILE
      const z0 = cj * 2 * TILE
      let [minX, maxX, minZ, maxZ] = [Infinity, -Infinity, Infinity, -Infinity]
      for (const g of chunkGround(ci, cj)) {
        if (!g) continue
        const p = g.attributes.position.array
        for (let i = 0; i < p.length; i += 3) {
          minX = Math.min(minX, p[i])
          maxX = Math.max(maxX, p[i])
          minZ = Math.min(minZ, p[i + 2])
          maxZ = Math.max(maxZ, p[i + 2])
        }
      }
      if (minX === Infinity) continue
      expect(minX, k).toBeGreaterThanOrEqual(x0 - 1e-3)
      expect(maxX, k).toBeLessThanOrEqual(x0 + 2 * TILE + 1e-3)
      expect(minZ, k).toBeGreaterThanOrEqual(z0 - 1e-3)
      expect(maxZ, k).toBeLessThanOrEqual(z0 + 2 * TILE + 1e-3)
    }
  })

  it('builds a chunk in a few milliseconds, whatever the length of the streets crossing it', () => {
    for (const k of CHUNKS) chunkGround(...(k.split('_').map(Number) as [number, number])) // warm up
    let worst = 0
    for (const k of CHUNKS) {
      const t0 = performance.now()
      chunkGround(...(k.split('_').map(Number) as [number, number]))
      worst = Math.max(worst, performance.now() - t0)
    }
    expect(worst).toBeLessThan(25)
  })
})
