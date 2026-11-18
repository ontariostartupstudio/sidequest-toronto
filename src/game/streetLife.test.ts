import { describe, expect, it } from 'vitest'
import { bbox, distToRingEdges, pointInRing } from './geom'
import { BUILDINGS, FURNITURE, HOUSES, PROPS, ROADS, SIGNS } from './level'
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

describe('step 2b: houses, lanes, streetcar', () => {
  it('gives the Wolseley terrace gables, with bays in front of the wall and eaves below the ridge', () => {
    expect(HOUSES.size).toBeGreaterThanOrEqual(3)
    for (const [id, h] of HOUSES) {
      const b = BUILDINGS.find((q) => q.id === id)!
      expect(h.eave).toBeLessThan(b.h)
      expect(h.eave).toBeGreaterThanOrEqual(5)
      for (const bay of h.bays) {
        const [x, z] = bay.reduce(([sx, sz], [px, pz]) => [sx + px / bay.length, sz + pz / bay.length], [0, 0])
        expect(pointInRing(x, z, b.poly), `${id} bay inside its own walls`).toBe(false)
      }
    }
  })

  it('keeps garages and fences off every lane and street, clear of buildings', () => {
    const lane = FURNITURE.filter((f) => f.prop === 'garage' || f.prop === 'fence')
    expect(lane.filter((f) => f.prop === 'garage').length).toBeGreaterThan(20)
    const boxes = ROADS.map((r) => ({ r, b: bbox(r.line) }))
    const blds = BUILDINGS.map((b) => ({ b, box: bbox(b.poly) }))
    for (const f of lane)
      for (const [x, z] of f.poly) {
        for (const { b, box } of blds)
          if (x >= box.minX && x <= box.maxX && z >= box.minZ && z <= box.maxZ)
            expect(pointInRing(x, z, b.poly), `${f.id} corner inside ${b.id}`).toBe(false)
        for (const { r, b } of boxes) {
          if (x < b.minX - r.w || x > b.maxX + r.w || z < b.minZ - r.w || z > b.maxZ + r.w) continue
          const near = nearestRoad(x, z, [r])
          expect(near.d, `${f.id} on ${r.name ?? 'a lane'}`).toBeGreaterThan(r.w / 2)
        }
      }
  })

  it("puts Lam's Variety on the Queen & Bathurst corner, signed on both street walls", () => {
    const lams = SIGNS.filter((s) => s.name === "Lam's Variety")
    expect(lams).toHaveLength(2)
    expect(SIGNS.some((s) => s.name === 'Convenience Canada')).toBe(false)
    for (const s of lams) expect(Math.hypot(s.a[0], s.a[1])).toBeLessThan(25)
  })

  it('parks the streetcar on the track at the westbound Bathurst stop, clear of buildings', () => {
    const car = PROPS.find((p) => p.prop === 'streetcar')!
    expect(car).toBeDefined()
    for (const [x, z] of car.poly) for (const b of BUILDINGS) expect(pointInRing(x, z, b.poly)).toBe(false)
    const front = [car.x! + Math.cos(car.heading!) * 15.1, car.z! + Math.sin(car.heading!) * 15.1]
    expect(Math.hypot(front[0] - 21.6, front[1] + 1.6)).toBeLessThan(0.5)
  })
})
