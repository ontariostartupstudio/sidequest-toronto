// Streams the street world a map tile at a time (tiles are baked by scripts/bake-world.mjs into public/world/).
// Tiles within the fog of the camera are drawn, the next ring out is fetched ahead, and tiles well past the fog are
// dropped (their geometry disposed). Colliders exist only for tiles near the player. While walking, at most one tile
// is built per pass, so new ground never stalls a frame for long; the first view, and the view after a jump (back up
// from the subway, the end of a ride), is built all at once while nothing of it is on screen yet.

import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { DATA } from '../level'
import { createStore, useStore } from '../store'
import { TILE, type TileData } from '../tiling'
import { FOG_FAR } from './cull'

/**
 * Drawn: the tile's square is within this of the camera, plus the tile's reach. Things belong to the tile of their
 * centre and reach up to `reach` outside it, so this goes that much past the fog: nothing inside the fog is missing.
 */
const SHOW = FOG_FAR + 15
/** Fetched ahead, so a tile's data is here before it's needed. */
const FETCH = SHOW + 160
/** Dropped: geometry disposed (and the data forgotten) past this, well clear of SHOW so edges don't flap. */
const DROP = SHOW + 240
/** Colliders: tiles this close to the player, plus their reach (the player, camera and nearby vehicles are all that touch them). */
const PHYS = 120
/** Fetches in flight once the game has started (the first view's tiles are all asked for at once). */
const MAX_FETCHES = 6
/** More tiles than this missing at once means a jump, not a walk: build them all in one go. */
const JUMP = 6

type Tile = { key: string; x0: number; z0: number; reach: number }
const TILES: Tile[] = DATA.tiles.map((key, n) => {
  const [i, j] = key.split('_').map(Number)
  return { key, x0: i * TILE, z0: j * TILE, reach: DATA.reach[n] }
})
const data = new Map<string, TileData>()
const fetching = new Set<string>()
/** failed fetches: how many times in a row, and not to retry before (ms) */
const failed = new Map<string, { n: number; at: number }>()

/**
 * Tiles mounted for drawing and for physics (React subscribes). `settled`: every tile in view is drawn and every
 * tile near the player is solid; `ready` latches the first time that happens (the game starts then). `offline`:
 * a tile the view needs has failed to load three times running (the HUD says so; retries carry on).
 */
export const tileState = createStore({ shown: [] as string[], solid: [] as string[], settled: false, ready: false, offline: false })

export const tileData = (key: string) => data.get(key)!

/** Distance from (x, z) to the nearest point of a tile's things: its square, less how far they reach out of it. */
function dist(t: Tile, x: number, z: number) {
  const dx = Math.max(t.x0 - x, 0, x - t.x0 - TILE)
  const dz = Math.max(t.z0 - z, 0, z - t.z0 - TILE)
  return Math.hypot(dx, dz) - t.reach
}

function fetchTile(key: string) {
  fetching.add(key)
  fetch(`${import.meta.env.BASE_URL}world/${DATA.version}/${key}.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`)
      return r.json() as Promise<TileData>
    })
    .then((t) => {
      data.set(key, t)
      failed.delete(key)
    })
    .catch((e) => {
      // tried again after 1, 2, 4 … up to 15 s
      const n = (failed.get(key)?.n ?? 0) + 1
      failed.set(key, { n, at: performance.now() + Math.min(15_000, 1000 * 2 ** (n - 1)) })
      console.warn(`tile ${key}: ${e}`)
    })
    .finally(() => fetching.delete(key))
}

const fetchable = (key: string, now: number) => !data.has(key) && !fetching.has(key) && (failed.get(key)?.at ?? 0) <= now

/** Ask for the tiles around a spot straight away (the start: before the canvas has drawn a frame). */
export function prefetchAround(x: number, z: number) {
  const now = performance.now()
  for (const t of TILES) if (dist(t, x, z) < SHOW && fetchable(t.key, now)) fetchTile(t.key)
}

/**
 * One streaming pass from the camera's and the player's positions: fetch what's coming, mount tiles to draw
 * (nearest first) and to collide with, and unmount what's far away.
 */
export function streamTiles(camX: number, camZ: number, px: number, pz: number) {
  const s = tileState.get()
  const now = performance.now()
  const was = new Set(s.shown)
  const shown: string[] = []
  const missing: Tile[] = []
  const want: Tile[] = []
  const keepData = new Set<string>()
  const near: Tile[] = []
  for (const t of TILES) {
    const d = dist(t, camX, camZ)
    if (d >= DROP) continue
    keepData.add(t.key)
    if (was.has(t.key)) shown.push(t.key)
    else if (d < SHOW) missing.push(t)
    if (d < FETCH && fetchable(t.key, now)) want.push(t)
    if (dist(t, px, pz) < PHYS) near.push(t)
  }
  // fetch nearest first
  const byDist = (a: Tile, b: Tile) => dist(a, camX, camZ) - dist(b, camX, camZ)
  want.sort(byDist)
  for (const t of want.slice(0, s.ready ? Math.max(0, MAX_FETCHES - fetching.size) : Infinity)) fetchTile(t.key)

  // walking adds one tile per pass; the first view, or a jump, goes in all at once (whatever has arrived)
  missing.sort(byDist)
  const add = missing.filter((t) => data.has(t.key)).slice(0, !s.ready || missing.length > JUMP ? Infinity : 1)
  for (const t of add) shown.push(t.key)

  const isShown = new Set(shown)
  const solid = s.solid.filter((k) => isShown.has(k) && stillNear(k, px, pz))
  const isSolid = new Set(solid)
  const wantSolid = near.filter((t) => !isSolid.has(t.key))
  const makeSolid = wantSolid.filter((t) => isShown.has(t.key)).slice(0, !s.ready || wantSolid.length > JUMP ? Infinity : 1)
  for (const t of makeSolid) solid.push(t.key)

  for (const k of [...data.keys()]) if (!keepData.has(k)) data.delete(k)

  const settled = missing.length === add.length && wantSolid.length === makeSolid.length
  const offline = missing.some((t) => (failed.get(t.key)?.n ?? 0) >= 3)
  const changed = shown.length !== s.shown.length || solid.length !== s.solid.length || shown.some((k, i) => k !== s.shown[i])
  if (changed || settled !== s.settled || offline !== s.offline) tileState.set({ shown, solid, settled, ready: s.ready || settled, offline })
}

const BY_KEY = new Map(TILES.map((t) => [t.key, t]))
/** A solid tile stays solid until the player is well away from it (so walking along an edge doesn't flap). */
const stillNear = (k: string, px: number, pz: number) => dist(BY_KEY.get(k)!, px, pz) < PHYS + 60

/** Mount once inside the Canvas: streams tiles around the camera and the player. */
export function TileStreamer({ player }: { player: { x: number; z: number } }) {
  const frame = useRef(0)
  useFrame(({ camera }) => {
    // every frame until the game starts, then every fourth (walking 4 frames moves a few centimetres)
    if (tileState.get().ready && frame.current++ % 4) return
    streamTiles(camera.position.x, camera.position.z, player.x, player.z)
  })
  // dev builds only: the streamer's state, for poking at in the console
  useEffect(() => {
    if (import.meta.env.DEV) (window as unknown as { __tiles: unknown }).__tiles = { state: tileState, data }
  }, [])
  return null
}

export const useShownTiles = () => useStore(tileState).shown
export const useSolidTiles = () => useStore(tileState).solid
