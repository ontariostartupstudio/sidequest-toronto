import { describe, expect, it } from 'vitest'
import { LANDMARKS, PATH, pathWorld } from './path'
import { navs } from './runtime'
import { planRoute } from './route'
import { arrivalAt, DWELL_S, OSGOODE, ST_ANDREW } from './subway'

describe('the PATH, St Andrew to Union', () => {
  const { floors: FLOORS, standrewUp: ST_ANDREW_UP } = pathWorld()
  it('has St Andrew where OpenStreetMap has its platform, with its own timetable', () => {
    const [cx, cz] = ST_ANDREW.at(0, 0)
    expect(Math.hypot(cx - 1500, cz - 341)).toBeLessThan(5)
    expect(ST_ANDREW.halfW * 2).toBeGreaterThan(6)
    expect(ST_ANDREW.halfW * 2).toBeLessThan(10)
    expect(ST_ANDREW.times.weekday.sb.length).toBeGreaterThan(300)
    expect(ST_ANDREW.next.sb[0]).toBe('Union')
    expect(ST_ANDREW.next.nb[0]).toBe('Osgoode')
  })

  it('runs the same train on to St Andrew a minute or two after it leaves Osgoode', () => {
    const dep = OSGOODE.times.weekday.sb.find((t) => t > 12 * 3600)!
    const clock = { secs: dep - 10, day: 'weekday' as const }
    const secs = arrivalAt('sb', dep, clock, ST_ANDREW)!
    // the real run is about a minute; the train then stands at St Andrew for its dwell
    expect(secs + 10).toBeGreaterThan(30)
    expect(secs + 10 + DWELL_S).toBeLessThan(180)
  })

  it('walks from St Andrew’s stairs to Union’s subway concourse, over its Line 1 platform', () => {
    expect(ST_ANDREW_UP.length).toBeGreaterThan(0)
    const from = ST_ANDREW_UP[0]
    const union = LANDMARKS.find((l) => l.name === 'Union')!
    // OSM maps the concourse over Union's platform on the lower level (the platform itself is beneath it)
    const goal = FLOORS[-2].nav.nearestWalkable({ x: union.x, z: union.z }, 25)!
    expect(Math.hypot(goal.x - union.x, goal.z - union.z)).toBeLessThan(25)
    const route = planRoute('path', { x: from.x, z: from.z }, 'pathLower', goal)
    expect(route).not.toBeNull()
    // the way round the towers' corridors is longer than the crow flies
    expect(route!.length).toBeGreaterThan(Math.hypot(goal.x - from.x, goal.z - from.z))
  })

  it('puts both ends of every stairway on walkable floor', () => {
    for (const f of Object.values(FLOORS)) {
      expect(f.links.length).toBeGreaterThan(0)
      for (const l of f.links) {
        expect(f.nav.walkableAt(l)).toBe(true)
        if (l.to.level === 'standrew') {
          const p = ST_ANDREW.toStation(l.to.x, l.to.z)
          expect(Math.abs(p.u)).toBeLessThan(ST_ANDREW.halfBoxL)
        } else expect(navs[l.to.level].walkableAt(l.to)).toBe(true)
      }
    }
  })

  it('hangs the shops and signs on walls that face the walkway', () => {
    const f = FLOORS[-1]
    const floorAt = (x: number, z: number) => {
      const c = Math.floor(x - f.bounds.minX)
      const r = Math.floor(z - f.bounds.minZ)
      return f.mask[r * f.cols + c] === 1
    }
    for (const s of f.signs) expect(floorAt(s.x + s.nx * 0.5, s.z + s.nz * 0.5)).toBe(true)
    const shops = f.signs.filter((s) => s.kind === 'food' || s.kind === 'cafe' || s.kind === 'shop')
    expect(shops.length).toBeGreaterThan(80)
    expect(f.signs.filter((s) => s.kind === 'exit').length).toBeGreaterThan(20)
    // signs don't overlap one another on a wall
    for (const a of f.signs)
      for (const b of f.signs) {
        if (a === b || a.nx !== b.nx || a.nz !== b.nz) continue
        const along = a.nx ? Math.abs(a.z - b.z) : Math.abs(a.x - b.x)
        const across = a.nx ? Math.abs(a.x - b.x) : Math.abs(a.z - b.z)
        if (across < 0.01) expect(along).toBeGreaterThanOrEqual((a.w + b.w) / 2)
      }
  })

  it('shows chains by what they sell, like on the street', () => {
    // the importer drops brand names; every shop name in the data is an independent's or a generic one
    const generic = new Set(['Food', 'Coffee', 'Bank', 'Pharmacy', 'Shop'])
    expect(PATH.shops.some((s) => generic.has(s.name))).toBe(true)
    expect(PATH.shops.some((s) => !generic.has(s.name))).toBe(true)
  })
})
