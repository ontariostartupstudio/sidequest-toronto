// Shared mutable game state read and written inside the frame loop (not React state).

import * as THREE from 'three'
import { InputManager } from './input'
import navPages from './data/world/nav.json'
import { BOUNDS, REGIONS, SPAWN } from './level'
import { NavGrid, type GridNav, type Vec2 } from './nav'
import { TiledNav } from './tiledNav'
import type { NavPages } from './tiling'
import { settings, ui } from './store'
import { PATH_CEILING, PATH_Y, pathWorld, type Link } from './path'
import type { Leg } from './route'
import { CEILING, KING, OSGOODE, PLATFORM_LEN, ST_ANDREW, UNION, type Station } from './subway'

export const PLAYER_RADIUS = 0.35
export const PLAYER_HALF_HEIGHT = 0.5 // capsule cylinder half height; total height 1.7 m

/** Walkable grids per level: the street, Line 1's four station platforms, and the PATH's two floors. */
export const navs = {
  street: new TiledNav(navPages as NavPages, BOUNDS, REGIONS),
  osgoode: stationNav(OSGOODE),
  standrew: stationNav(ST_ANDREW),
  king: stationNav(KING),
  // Union's stairs come up mid-platform, where the PATH above lies over it: its grid waits for the PATH, which is
  // built the first time it's needed, as are the PATH's floors
  get union() {
    return (unionNav ??= stationNav(UNION, pathWorld().stationUp.union))
  },
  get path() {
    return pathWorld().floors[-1].nav
  },
  get pathLower() {
    return pathWorld().floors[-2].nav
  },
}
let unionNav: NavGrid | null = null
/** The grid for the level the player is on (a live binding: importers always see the current one). */
export let nav: GridNav = navs.street

export type Level = keyof typeof navs
/** Floor height of each level. */
export const LEVEL_Y: Record<Level, number> = { street: 0, osgoode: OSGOODE.y, standrew: ST_ANDREW.y, union: UNION.y, king: KING.y, path: PATH_Y[-1], pathLower: PATH_Y[-2] }
/** Ceiling height above each level's floor (the camera stays under it). */
export const LEVEL_CEILING: Record<Level, number> = { street: Infinity, osgoode: CEILING, standrew: CEILING, union: CEILING, king: CEILING, path: PATH_CEILING, pathLower: PATH_CEILING }

/** Move the player between levels: the street, a station platform, or the PATH. */
export function setLevel(level: Level, x: number, z: number) {
  player.level = level
  nav = navs[level]
  player.pos.set(x, LEVEL_Y[level] + PLAYER_HALF_HEIGHT + PLAYER_RADIUS + 0.05, z)
  player.vel.set(0, 0, 0)
  player.walk = null
  ui.set({ level, hint: null })
}

/**
 * On a station's platform the only walkable ground is the island: everything around it is blocked, and so are
 * stairs standing on it (`stairs`: their foot at u, climbing towards `end`).
 */
function stationNav(st: Station, stairs: { u: number; end: -1 | 1 }[] = []) {
  const big = 80
  const { rect, halfBoxL: BL, halfBoxW: BW, halfW: W } = st
  const blocked = [
    rect(-BL - big, BL + big, -BW - big, -W),
    rect(-BL - big, BL + big, W, BW + big),
    rect(-BL - big, -PLATFORM_LEN / 2, -W, W),
    rect(PLATFORM_LEN / 2, BL + big, -W, W),
    ...stairs.map((s) => rect(Math.min(s.u - s.end * 0.6, s.u + s.end * 4.6), Math.max(s.u - s.end * 0.6, s.u + s.end * 4.6), -1.4, 1.4)),
  ].map((poly) => ({ poly }))
  const pts = rect(-BL, BL, -BW, BW)
  const xs = pts.map((p) => p[0])
  const zs = pts.map((p) => p[1])
  const bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) }
  return new NavGrid(bounds, blocked, PLAYER_RADIUS + 0.15, 0.5)
}

export const input = new InputManager({
  size: () => {
    const el = document.getElementById('game')
    return { width: el?.clientWidth ?? window.innerWidth, height: el?.clientHeight ?? window.innerHeight }
  },
  leftHanded: () => settings.get().leftHanded,
  joystickEnabled: () => settings.get().joystick,
  enabled: () => !ui.get().settingsOpen,
})

export type Walk = {
  path: Vec2[]
  index: number
  markerId: string | null
  startedAt: number
  /** seconds of game time spent walking (frame dt, so slow devices don't inflate it) */
  elapsed: number
  cruise: number
  /** stairs taken at the end of this walk, and the walks after them on the next level (route.ts) */
  link?: Link
  next?: Leg[]
  /** stepped out of the way of a vehicle that stopped for the player: walking to (or waiting at) `to` (giveWay.ts) */
  aside?: { v: import('./traffic').Vehicle; to: Vec2; waited: number }
  /** times this walk has stepped aside */
  asides?: number
}

/** Dev builds only: `?at=x,z[,yaw]` starts somewhere else (for looking at a spot without walking there). */
const AT = import.meta.env.DEV && typeof location !== 'undefined' ? /[?&]at=(-?[\d.]+),(-?[\d.]+)(?:,(-?[\d.]+))?/.exec(location.search) : null
const START = AT ? { x: +AT[1], z: +AT[2], yaw: AT[3] ? +AT[3] : SPAWN.yaw } : SPAWN
/** Dev builds only: `&level=path` (or pathLower, or a station: osgoode, standrew, union, king) starts underground at `at`. */
const LEVEL = import.meta.env.DEV && typeof location !== 'undefined' ? /[?&]level=(\w+)/.exec(location.search)?.[1] : null
if (AT && LEVEL && LEVEL in navs) queueMicrotask(() => setLevel(LEVEL as Level, START.x, START.z))

export const player = {
  pos: new THREE.Vector3(START.x, 0.85, START.z),
  vel: new THREE.Vector3(),
  facing: START.yaw,
  speed: 0,
  walk: null as Walk | null,
  /** world-space travel direction this frame (unit, horizontal) or null when still */
  travelDir: null as THREE.Vector3 | null,
  /** 'path' when following a tap, 'stick' for joystick/keys */
  driver: null as 'path' | 'stick' | null,
  grounded: true,
  /** the street, or underground: a station platform or the PATH */
  level: 'street' as Level,
  /** riding a streetcar, taxi or bike (see rides.ts) */
  ride: null as import('./rides').Ride | null,
}

export const cam = {
  yaw: START.yaw,
  pitchOffset: 0,
  zoom: 0.22,
  zoomTarget: 0.22,
  zoomBeforeMap: 0.22,
  dist: 10,
  camera: null as THREE.PerspectiveCamera | null,
}

export const perf = {
  fps: 0,
  dpr: 1,
  lastLatencyMs: null as number | null,
  latencies: [] as number[],
  frameTimes: [] as number[],
  /** how often the pixel ratio changed (each change resizes the canvas, which can flash) */
  dprChanges: 0,
  /** how often a building started fading out of the way */
  fadeStarts: 0,
}

/** Tap feedback rings drawn on the ground */
export const feedback = {
  ring: null as { x: number; z: number; t: number; ok: boolean } | null,
}

/** true once the physics world has stepped at least once (scene queries are safe) */
export const physicsReady = { stepped: false }

/** Requests from the HUD to the player (the HUD can't import the physics chunk) */
export const requests = {
  walkToMarker: null as string | null,
  at: 0,
  /** a planned walk to start (route.ts) */
  route: null as import('./route').Route | null,
  /** test hooks: put the player at a spot (on the street unless a level is given), or walk there */
  jump: null as { x: number; z: number; level?: Level } | null,
  walkTo: null as { x: number; z: number } | null,
}
