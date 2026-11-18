import { describe, expect, it } from 'vitest'
import { distToRingEdges, pointInRing } from './geom'
import { BUILDINGS, FURNITURE, PROPS, ROADS, SIGNS } from './level'
import { nearestRoad, STREET_LIFE } from './streetLife'

const STREETS = ROADS.filter((r) => r.w >= 7)

describe('street life placement', () => {
  it('puts most real shops on a facade, with readable non-overlapping signs', () => {
    expect(SIGNS.length).toBeGreaterThan(STREET_LIFE.shops.length * 0.6)
    for (const s of SIGNS) {
      // left-to-right for someone facing the wall: (b - a) points along (n.z, -n.x)
      expect((s.b[0] - s.a[0]) * s.n[1] - (s.b[1] - s.a[1]) * s.n[0]).toBeGreaterThan(0)
    }
    const byBuilding = new Map<string, typeof SIGNS>()
    for (const s of SIGNS) byBuilding.set(s.building, [...(byBuilding.get(s.building) ?? []), s])
    for (const list of byBuilding.values())
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) {
          const p = list[i]
          const q = list[j]
          const mid = (s: typeof p) => [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2]
          const half = (s: typeof p) => Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) / 2
          const [px, pz] = mid(p)
          const [qx, qz] = mid(q)
          // signs on the same wall must not overlap
          if (Math.abs((qx - px) * p.n[0] + (qz - pz) * p.n[1]) < 0.01) expect(Math.hypot(qx - px, qz - pz)).toBeGreaterThan(half(p) + half(q))
        }
  })

  it('keeps furniture out of buildings and off the carriageway', () => {
    expect(FURNITURE.length).toBeGreaterThan(50)
    for (const f of FURNITURE) {
      for (const b of BUILDINGS) expect(pointInRing(f.x!, f.z!, b.poly), `${f.id} inside ${b.id}`).toBe(false)
      const near = nearestRoad(f.x!, f.z!, STREETS)
      expect(near.d, `${f.id} on the road`).toBeGreaterThan(near.road.w / 2)
    }
  })

  it('never puts a lamp or tree inside a piece of furniture', () => {
    for (const p of PROPS.filter((q) => q.prop === 'lamp' || q.prop === 'tree')) {
      const [x, z] = p.poly.reduce(([sx, sz], [px, pz]) => [sx + px / p.poly.length, sz + pz / p.poly.length], [0, 0])
      for (const f of FURNITURE) {
        expect(pointInRing(x, z, f.poly), `${p.id} inside ${f.id}`).toBe(false)
        expect(distToRingEdges(x, z, f.poly), `${p.id} against ${f.id}`).toBeGreaterThan(0.5)
      }
    }
  })
})
