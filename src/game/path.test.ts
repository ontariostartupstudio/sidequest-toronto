import { describe, expect, it } from 'vitest'
import { DATA } from './level'
import { PATH, pathWorld } from './path'
import { navs } from './runtime'
import { planRoute } from './route'
import { arrivalAt, DWELL_S, KING, LINE, nextStation, OSGOODE, ST_ANDREW, stationById, UNDER_Y, UNION } from './subway'

describe('the PATH and its Line 1 stations', () => {
  const { floors: FLOORS, stationUp } = pathWorld()
  const ST_ANDREW_UP = stationUp.standrew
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

  it('walks from St Andrew’s stairs to the stairs down to Union’s Line 1 platform', () => {
    expect(ST_ANDREW_UP.length).toBeGreaterThan(0)
    const from = ST_ANDREW_UP[0]
    // OSM maps Union's concourse on the lower level, over its platform (the platform itself is beneath it)
    const down = FLOORS[-2].links.find((l) => l.to.level === 'union')!
    expect(down).toBeDefined()
    const route = planRoute('path', { x: from.x, z: from.z }, 'pathLower', down)
    expect(route).not.toBeNull()
    // the way round the towers' corridors is longer than the crow flies
    expect(route!.length).toBeGreaterThan(Math.hypot(down.x - from.x, down.z - from.z))
  })

  it('has Union and King where OpenStreetMap has their platforms, facing the way the trains run', () => {
    // Union under Front St between York and Bay, a floor below the PATH's lower level; Finch-bound trains run east
    const [ux, uz] = UNION.at(0, 0)
    expect(Math.hypot(ux - 1822, uz - 682)).toBeLessThan(5)
    expect(UNION.y).toBeLessThan(UNDER_Y)
    expect(Math.cos(UNION.heading)).toBeGreaterThan(0.99)
    // King under Yonge, between its two side platforms; Finch-bound trains run north (-z)
    const [kx, kz] = KING.at(0, 0)
    expect(Math.hypot(kx - 2088, kz - 382)).toBeLessThan(5)
    expect(Math.sin(KING.heading)).toBeLessThan(-0.99)
    for (const st of [UNION, KING]) {
      expect(st.times.weekday.sb.length, st.name).toBeGreaterThan(300)
      expect(st.times.weekday.nb.length, st.name).toBeGreaterThan(300)
      expect(navs[st.id].walkableAt({ x: st.at(-10, 0)[0], z: st.at(-10, 0)[1] }), st.name).toBe(true)
    }
    // Union's stairs stand mid-platform: walked round, not through
    const [up] = pathWorld().stationUp.union
    expect(navs.union.walkableAt({ x: UNION.at(up.u + 2, 0)[0], z: UNION.at(up.u + 2, 0)[1] })).toBe(false)
    expect(navs.union.walkableAt({ x: UNION.at(up.u + 2, UNION.halfW - 1)[0], z: UNION.at(up.u + 2, UNION.halfW - 1)[1] })).toBe(true)
    // King's own platform words: its Finch-bound side is the northbound one
    expect(KING.bound).toEqual({ sb: 'Northbound', nb: 'Southbound' })
  })

  it('runs Line 1 Osgoode → St Andrew → Union → King and back, the next station the train stops at', () => {
    expect(LINE.map((s) => s.name)).toEqual(['Osgoode', 'St Andrew', 'Union', 'King'])
    expect(nextStation(OSGOODE, 'sb')).toBe(ST_ANDREW)
    expect(nextStation(ST_ANDREW, 'sb')).toBe(UNION)
    expect(nextStation(UNION, 'sb')).toBe(KING)
    expect(nextStation(KING, 'sb')).toBeNull() // Queen, past the map
    expect(nextStation(KING, 'nb')).toBe(UNION)
    expect(nextStation(UNION, 'nb')).toBe(ST_ANDREW)
    expect(nextStation(OSGOODE, 'nb')).toBeNull() // St Patrick
  })

  it('takes a noon train from Osgoode to King in the real time, about five minutes', () => {
    const clock = { secs: 12 * 3600, day: 'weekday' as const }
    let dep = OSGOODE.times.weekday.sb.find((t) => t > clock.secs)!
    const start = dep
    for (const to of [ST_ANDREW, UNION, KING]) {
      const arrive = clock.secs + arrivalAt('sb', dep, clock, to)!
      expect(arrive - dep, to.name).toBeGreaterThan(30)
      expect(arrive - dep, to.name).toBeLessThan(200)
      dep = arrive + DWELL_S
    }
    expect((dep - DWELL_S - start) / 60).toBeGreaterThan(3)
    expect((dep - DWELL_S - start) / 60).toBeLessThan(8)
  })

  it('walks from King’s platform up into the PATH and out at King St E', () => {
    const ups = stationUp.king
    expect(ups.length).toBeGreaterThan(0)
    const door = DATA.pathDoors.filter((d) => d.name === 'King St E')
    expect(door.length).toBeGreaterThan(0)
    const best = Math.min(
      ...ups.flatMap((u) => door.filter((d) => d.level === u.level).map((d) => planRoute(u.level, u, d.level, { x: d.px, z: d.pz })?.length ?? Infinity)),
    )
    expect(best).toBeLessThan(150)
  })

  it('brings Union’s stairs up into its concourse on the lower level, right over the platform', () => {
    expect(stationUp.union.length).toBe(1)
    const [up] = stationUp.union
    expect(up.level).toBe('pathLower')
    const p = UNION.toStation(up.x, up.z)
    expect(Math.abs(p.v)).toBeLessThan(UNION.halfW + 2)
  })

  it('puts both ends of every stairway on walkable floor', () => {
    for (const f of Object.values(FLOORS)) {
      expect(f.links.length).toBeGreaterThan(0)
      for (const l of f.links) {
        expect(f.nav.walkableAt(l)).toBe(true)
        const st = stationById(l.to.level)
        if (st) {
          const p = st.toStation(l.to.x, l.to.z)
          expect(Math.abs(p.u)).toBeLessThan(st.halfBoxL)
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
