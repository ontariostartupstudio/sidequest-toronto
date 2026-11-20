// Facade textures. Wall colour is baked into each texture (so window frames stay white instead of being tinted),
// one per palette colour; the lit-window (emissive) layout is shared per facade kind.
//
// One tile = 4 bays × 8 floors = 12 m × 26.4 m; the bottom floor of low buildings is shopfronts.

import * as THREE from 'three'

export const TILE_W = 12
export const TILE_H = 26.4

export type FacadeKind = 'brick' | 'stucco' | 'tower' | 'house'

/** Queen West main street: reds, browns, cream and painted brick. */
export const BRICK = [0xb2553f, 0x9c4a3a, 0xc7704d, 0x8a4a3c, 0xd9c49a, 0xb98d6a, 0x7d8f95, 0xa86b5a, 0xcfa98a]
export const STUCCO = [0xe7dfd0, 0xd9d4c8, 0xc9b79c, 0xe2d6bf, 0xbfc6cc]
export const TOWER = [0x9fb3c8, 0x8ea2b6, 0xb3c0cc]
/** Victorian houses: red and buff ("Toronto yellow") brick, a few painted ones. */
export const HOUSE = [0xa9503c, 0xc06548, 0x8e4536, 0xd8c49a, 0xcdb68c, 0xb7a17c, 0x8f9a9c, 0xe3ddd0]

export const SIGN = ['#23423a', '#1f2f4a', '#5a2430', '#202226', '#e9e1cf', '#3d5a2a', '#7a4a1e']

export function facadeKind(h: number): FacadeKind {
  return h <= 16 ? 'brick' : h <= 32 ? 'stucco' : 'tower'
}

export function paletteFor(kind: FacadeKind) {
  return kind === 'brick' ? BRICK : kind === 'stucco' ? STUCCO : kind === 'house' ? HOUSE : TOWER
}

export const FACADE_PX = [256, 512] as const
const W = FACADE_PX[0]
const H = FACADE_PX[1]

function rng(seed: number) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

const css = (c: THREE.Color) => `#${c.getHexString()}`

function drawWindow(m: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  // white frame, glass that catches the sky (lighter at the top), a mullion, a sill
  m.fillStyle = '#f3f0e8'
  m.fillRect(x - 3, y - 3, w + 6, h + 6)
  const g = m.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, '#a9c1d6')
  g.addColorStop(0.55, '#6f879e')
  g.addColorStop(1, '#4b5d70')
  m.fillStyle = g
  m.fillRect(x, y, w, h)
  m.fillStyle = '#f3f0e8'
  m.fillRect(x + w / 2 - 1, y, 2, h)
  m.fillRect(x, y + h * 0.42, w, 2)
  m.fillStyle = 'rgba(0,0,0,0.18)'
  m.fillRect(x - 4, y + h + 3, w + 8, 3)
}

export function facadeCanvas(kind: FacadeKind, wallHex: number, seed: number) {
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const m = cv.getContext('2d')!
  const wall = new THREE.Color(wallHex)
  m.fillStyle = css(wall)
  m.fillRect(0, 0, W, H)
  const rnd = rng(seed)
  if (kind === 'brick' || kind === 'house') {
    // brick courses: thin mortar lines and slightly varied bricks
    for (let y = 0; y < H; y += 4) {
      const off = (y / 4) % 2 ? 0 : 5
      for (let x = -off; x < W; x += 10) {
        const k = 0.92 + rnd() * 0.14
        m.fillStyle = css(wall.clone().multiplyScalar(k))
        m.fillRect(x, y, 9, 3)
      }
    }
  } else if (kind === 'stucco') {
    for (let i = 0; i < 900; i++) {
      m.fillStyle = `rgba(0,0,0,${rnd() * 0.035})`
      m.fillRect(rnd() * W, rnd() * H, 2, 2)
    }
  }
  for (let floor = 0; floor < 8; floor++) {
    const y0 = H - (floor + 1) * 64
    // floor band / string course
    if (kind !== 'tower') {
      m.fillStyle = 'rgba(255,255,255,0.18)'
      m.fillRect(0, y0, W, 2)
    }
    for (let bay = 0; bay < 4; bay++) {
      const x0 = bay * 64
      if (kind === 'tower') {
        drawWindow(m, x0 + 6, y0 + 8, 52, 46)
      } else if (kind === 'house') {
        // tall sash windows under a brick arch; a panelled front door in one bay of four
        m.fillStyle = css(wall.clone().multiplyScalar(0.8))
        m.beginPath()
        m.ellipse(x0 + 32, y0 + 14, 19, 8, 0, Math.PI, 0)
        m.fill()
        if (floor === 0 && bay === 2) {
          m.fillStyle = '#f3f0e8'
          m.fillRect(x0 + 19, y0 + 12, 26, 52)
          m.fillStyle = ['#2c4a3f', '#5a2430', '#1f2f4a', '#3a2e26'][Math.floor(rnd() * 4)]
          m.fillRect(x0 + 22, y0 + 15, 20, 49)
          m.fillStyle = 'rgba(255,255,255,0.15)'
          m.fillRect(x0 + 24, y0 + 18, 7, 18)
          m.fillRect(x0 + 33, y0 + 18, 7, 18)
        } else drawWindow(m, x0 + 18, y0 + 14, 28, 42)
      } else if (floor === 0) {
        // shopfront: sign band, big glass, a door in every other bay
        m.fillStyle = SIGN[Math.floor(rnd() * SIGN.length)]
        m.fillRect(x0 + 2, y0 + 2, 60, 11)
        m.fillStyle = '#2b2f35'
        m.fillRect(x0 + 4, y0 + 15, 56, 49)
        const g = m.createLinearGradient(0, y0 + 16, 0, y0 + 64)
        g.addColorStop(0, '#b9cddd')
        g.addColorStop(0.5, '#6d8399')
        g.addColorStop(1, '#3e4b59')
        m.fillStyle = g
        m.fillRect(x0 + 7, y0 + 17, bay % 2 ? 50 : 34, 45)
        if (bay % 2 === 0) {
          m.fillStyle = '#3a2e26'
          m.fillRect(x0 + 44, y0 + 22, 14, 42)
        }
      } else {
        drawWindow(m, x0 + 20, y0 + 14, 24, 36)
      }
    }
  }
  return cv
}

export function emissiveCanvas(kind: FacadeKind) {
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const e = cv.getContext('2d')!
  e.fillStyle = '#000'
  e.fillRect(0, 0, W, H)
  const rnd = rng(kind === 'tower' ? 3 : 7)
  for (let floor = 0; floor < 8; floor++) {
    const y0 = H - (floor + 1) * 64
    for (let bay = 0; bay < 4; bay++) {
      const x0 = bay * 64
      const r = rnd()
      if (kind === 'house') {
        e.fillStyle = floor === 0 && bay === 2 ? '#000' : r < 0.5 ? '#ffc977' : '#000'
        e.fillRect(x0 + 18, y0 + 14, 28, 42)
      } else if (kind !== 'tower' && floor === 0) {
        e.fillStyle = r < 0.85 ? '#ffd9a0' : '#3a3020'
        e.fillRect(x0 + 7, y0 + 17, 50, 45)
      } else if (kind === 'tower') {
        e.fillStyle = r < 0.45 ? '#ffe3b0' : r < 0.6 ? '#9fc4ff' : '#000'
        e.fillRect(x0 + 6, y0 + 8, 52, 46)
      } else {
        e.fillStyle = r < 0.55 ? '#ffc977' : r < 0.75 ? '#5f7896' : '#000'
        e.fillRect(x0 + 20, y0 + 14, 24, 36)
      }
    }
  }
  return cv
}

function toTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

const mapCache = new Map<string, THREE.Texture>()
const emiCache = new Map<FacadeKind, THREE.Texture>()

export function facadeMap(kind: FacadeKind, wallHex: number) {
  const key = `${kind}:${wallHex}`
  let t = mapCache.get(key)
  if (!t) {
    t = toTexture(facadeCanvas(kind, wallHex, wallHex % 9973))
    mapCache.set(key, t)
  }
  return t
}

export function facadeEmissive(kind: FacadeKind) {
  let t = emiCache.get(kind)
  if (!t) {
    t = toTexture(emissiveCanvas(kind))
    emiCache.set(kind, t)
  }
  return t
}

/** Small tiling canvas texture drawn by `draw` (ground surfaces). */
export function tiledTexture(size: number, draw: (c: CanvasRenderingContext2D, rnd: () => number) => void, seed = 1) {
  const cv = document.createElement('canvas')
  cv.width = cv.height = size
  draw(cv.getContext('2d')!, rng(seed))
  return toTexture(cv)
}
