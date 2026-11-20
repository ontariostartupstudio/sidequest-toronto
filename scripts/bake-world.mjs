// Bakes the street world into what the game loads (see src/game/bake.ts):
//   src/game/data/world/index.json  map-wide data, shipped in the game bundle
//   src/game/data/world/nav.json    the nav grid, one run-length encoded page per tile
//   public/world/<version>/<i>_<j>.json  one file per 128 m map tile, fetched when the player gets near (the
//                                        version is a hash of the tiles, so old pages never mix bakes)
// Run after any importer: node scripts/bake-world.mjs
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const vite = await createServer({ root, server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' })
try {
  const t0 = performance.now()
  const { bakeWorld } = await vite.ssrLoadModule('/src/game/bake.ts')
  const { index, nav, tiles } = bakeWorld()
  const dataDir = join(root, 'src/game/data/world')
  const tileDir = join(root, 'public/world')
  mkdirSync(dataDir, { recursive: true })
  rmSync(tileDir, { recursive: true, force: true })
  mkdirSync(join(tileDir, index.version), { recursive: true })
  writeFileSync(join(dataDir, 'index.json'), JSON.stringify(index))
  writeFileSync(join(dataDir, 'nav.json'), JSON.stringify(nav))
  let bytes = 0
  for (const [key, t] of tiles) {
    const s = JSON.stringify(t)
    bytes += s.length
    writeFileSync(join(tileDir, index.version, `${key}.json`), s)
  }
  const kb = (n) => `${Math.round(n / 1024)} KB`
  console.log(
    `baked ${tiles.size} tiles (${kb(bytes)}), index ${kb(JSON.stringify(index).length)}, nav ${Object.keys(nav.pages).length} pages (${kb(JSON.stringify(nav).length)}) in ${Math.round(performance.now() - t0)} ms`,
  )
  console.log(readdirSync(join(tileDir, index.version)).length, `files in public/world/${index.version}`)
} finally {
  await vite.close()
}
