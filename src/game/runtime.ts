// Shared mutable game state read and written inside the frame loop (not React state).

import * as THREE from 'three'
import { InputManager } from './input'
import { BOUNDS, OBSTACLES, SPAWN } from './level'
import { NavGrid, type Vec2 } from './nav'
import { settings, ui } from './store'

export const PLAYER_RADIUS = 0.35
export const PLAYER_HALF_HEIGHT = 0.5 // capsule cylinder half height; total height 1.7 m

export const nav = new NavGrid(BOUNDS, OBSTACLES, PLAYER_RADIUS + 0.15, 0.5)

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
}

/** Dev builds only: `?at=x,z[,yaw]` starts somewhere else (for looking at a spot without walking there). */
const AT = import.meta.env.DEV && typeof location !== 'undefined' ? /[?&]at=(-?[\d.]+),(-?[\d.]+)(?:,(-?[\d.]+))?/.exec(location.search) : null
const START = AT ? { x: +AT[1], z: +AT[2], yaw: AT[3] ? +AT[3] : SPAWN.yaw } : SPAWN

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
export const requests = { walkToMarker: null as string | null, at: 0 }
