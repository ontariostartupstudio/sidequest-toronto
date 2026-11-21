import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { bakeWorld } from './bake'
import { BUILDINGS, DATA, OBSTACLES, PROPS, SIGNS } from './place'
import { TILE } from './tiling'

const { index, nav, tiles } = bakeWorld()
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
    // raw JSON; both compress about 6× (the nav grid's runs to ~50 KB)
    expect(JSON.stringify(index).length).toBeLessThan(400_000)
    expect(JSON.stringify(nav).length).toBeLessThan(600_000)
  })
})
