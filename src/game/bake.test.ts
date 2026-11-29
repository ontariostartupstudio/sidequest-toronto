import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bakeWorld } from './bake'
import { BUILDINGS, DATA, OBSTACLES, PROPS, SIGNS } from './place'
import { floorOfLevel } from './path'
import { navs } from './runtime'
import towersData from './data/towers.json'
import { TILE } from './tiling'

const { index, nav, tiles, exits } = bakeWorld()
const json = (v: unknown) => JSON.parse(JSON.stringify(v))
const read = (path: string) => JSON.parse(readFileSync(path, 'utf8'))

describe('the baked street world', () => {
  it('matches what the importers and placement produce now (run `node scripts/bake-world.mjs` if not)', () => {
    expect(read('src/game/data/world/index.json')).toEqual(json(index))
    expect(read('src/game/data/world/nav.json')).toEqual(json(nav))
    expect(readdirSync('public/world')).toEqual([index.version])
    const dir = `public/world/${index.version}`
    expect(readdirSync(dir).sort()).toEqual([...tiles.keys()].map((k) => `${k}.json`).sort())
    for (const [k, t] of tiles) expect(read(`${dir}/${k}.json`), k).toEqual(json(t))
  })

  it('puts every building, sign, prop and collider in exactly one tile', () => {
    const all = [...tiles.values()]
    const bids = all.flatMap((t) => t.buildings.filter((b) => b.bid >= 0).map((b) => b.bid))
    expect(bids.sort((a, b) => a - b)).toEqual(BUILDINGS.map((_, i) => i))
    expect(all.reduce((n, t) => n + t.buildings.length, 0)).toBe(BUILDINGS.length + DATA.contextBuildings.length)
    expect(all.reduce((n, t) => n + t.signs.length, 0)).toBe(SIGNS.length)
    expect(all.reduce((n, t) => n + t.props.length, 0)).toBe(PROPS.length)
    // every obstacle's hulls are in the tile of its centre, and nothing is lost to slivers but slivers
    expect(all.reduce((n, t) => n + t.hulls.length, 0)).toBeGreaterThanOrEqual(OBSTACLES.length * 0.98)
  })

  it('keeps each tile’s things within the reach the streamer allows for it', () => {
    expect(index.reach).toHaveLength(index.tiles.length)
    // most tiles stay close to their square (only a few long footprints reach far)
    expect(index.reach.filter((r) => r > 100).length).toBeLessThan(5)
    for (const [k, t] of tiles) {
      const [i, j] = k.split('_').map(Number)
      const o = index.reach[index.tiles.indexOf(k)]
      const near = (x: number, z: number) => x >= i * TILE - o && x <= (i + 1) * TILE + o && z >= j * TILE - o && z <= (j + 1) * TILE + o
      for (const b of t.buildings) for (const [x, z] of b.poly) expect(near(x, z), `${k} building ${b.key}`).toBe(true)
      for (const h of t.hulls) for (const [x, z] of h.ring) expect(near(x, z), `${k} hull`).toBe(true)
    }
  })

  it('stays small enough to ship the map-wide part with the game', () => {
    // raw JSON; both compress 4-9× (P1-4 4a, downtown John → Yonge: index ~96 KB, the nav grid's runs ~71 KB gzipped)
    expect(JSON.stringify(index).length).toBeLessThan(400_000)
    expect(JSON.stringify(nav).length).toBeLessThan(750_000)
  })

  it('opens every PATH exit on the playable street that can be reached underground onto that street (P1-2)', () => {
    // the rest are corridor pieces OSM doesn't connect, or past the part of the PATH built so far: no way to them
    const ok = new Set(['door', 'shares a door', 'not connected underground', 'not in the PATH built so far'])
    expect(exits.filter((e) => !ok.has(e.outcome)).map((e) => `${e.exit.name} ${e.exit.top}: ${e.outcome}`)).toEqual([])
    expect(exits.filter((e) => e.outcome === 'door' || e.outcome === 'shares a door').length).toBeGreaterThanOrEqual(45)
    expect(index.pathDoors.length).toBe(exits.filter((e) => e.outcome === 'door').length)
  })

  it('puts each PATH door on walkable ground at both ends, and in reach of a walk from Osgoode', () => {
    const osgoode = { x: 1430, z: 14 }
    for (const d of index.pathDoors) {
      expect(navs.street.walkableAt(d), `${d.name} street`).toBe(true)
      expect(floorOfLevel(d.level)!.nav.walkableAt({ x: d.px, z: d.pz }), `${d.name} below`).toBe(true)
      expect(navs.street.findPath(osgoode, d), `${d.name} from Osgoode`).not.toBeNull()
      expect(Math.hypot(d.nx, d.nz)).toBeCloseTo(1, 1)
      // its sign stands clear of every wall
      expect(navs.street.walkableAt({ x: d.sx, z: d.sz }), `${d.name} sign`).toBe(true)
    }
  })

  it('signs the PATH junctions with two or three lines whose arrows agree front and back (P1-3)', () => {
    expect(index.pathSigns.length).toBeGreaterThan(40)
    for (const sg of index.pathSigns) {
      expect(sg.front.length, `${sg.x},${sg.z}`).toBeGreaterThanOrEqual(2)
      expect(sg.front.length).toBeLessThanOrEqual(3)
      expect(floorOfLevel(sg.level)!.nav.walkableAt(sg), `${sg.x},${sg.z} on the walkway`).toBe(true)
      sg.front.forEach(([text, arrow, dist], i) => {
        const [btext, barrow, bdist] = sg.back[i]
        expect(btext).toBe(text)
        expect(bdist).toBe(dist)
        // the same way, seen from the other side: ahead becomes behind, right becomes left
        expect(barrow).toBe((arrow + 2) % 4)
      })
    }
  })

  it('puts the named towers over the PATH on its walkway', () => {
    expect(index.pathTowers.length).toBeGreaterThanOrEqual(20)
    for (const t of index.pathTowers) {
      expect(floorOfLevel(t.level)!.nav.walkableAt(t), t.name).toBe(true)
      // right beneath it, not the nearest bit of the PATH to a building blocks away
      const o = towersData.towers.find((q) => q.name === t.name)!
      expect(Math.hypot(o.x - t.x, o.z - t.z), t.name).toBeLessThanOrEqual(45)
    }
    expect(index.pathTowers.map((t) => t.name)).toEqual(expect.arrayContaining(['Royal Bank Plaza', 'First Canadian Place', 'Commerce Court']))
  })
})
