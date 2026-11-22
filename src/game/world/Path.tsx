// The PATH, drawn from path.ts: the floor the player is on (only that one: the others are behind rock), with its
// terrazzo floor, lit ceiling, tiled walls, and on the walls the real shops, cafés and food counters (their names on
// a sign band over a glass front) and the exit and stairs signs. Plain lettering, no logos.

import { useMemo } from 'react'
import * as THREE from 'three'
import { floorOfLevel, PATH_CEILING, type PathFloor, type SignKind } from '../path'
import { ui, useStore } from '../store'
import { DATA } from '../level'
import type { SignLine } from '../tiling'

function tileTexture(draw: (g: CanvasRenderingContext2D, n: number) => void, n = 256) {
  const c = document.createElement('canvas')
  c.width = c.height = n
  draw(c.getContext('2d')!, n)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

// world-space UVs: one texture repeat per TILE metres
const FLOOR_TILE = 4
const CEIL_TILE = 6
const WALL_TILE = 3

const materials = (() => {
  const floor = tileTexture((g, n) => {
    g.fillStyle = '#d9d4ca'
    g.fillRect(0, 0, n, n)
    // terrazzo flecks, and the joints of 1 m slabs
    for (let i = 0; i < 900; i++) {
      g.fillStyle = ['#b9b2a6', '#ece8e0', '#a8a196', '#c9b9a0'][i % 4]
      g.fillRect(((i * 97) % n) + ((i * 13) % 7), ((i * 61) % n) + ((i * 29) % 5), 2, 2)
    }
    g.strokeStyle = 'rgba(0,0,0,0.12)'
    for (let k = 0; k <= 4; k++) {
      g.beginPath()
      g.moveTo((k * n) / 4, 0)
      g.lineTo((k * n) / 4, n)
      g.moveTo(0, (k * n) / 4)
      g.lineTo(n, (k * n) / 4)
      g.stroke()
    }
  })
  const ceil = tileTexture((g, n) => {
    g.fillStyle = '#b8bcc0'
    g.fillRect(0, 0, n, n)
    g.strokeStyle = 'rgba(0,0,0,0.1)'
    for (let k = 0; k <= 8; k++) g.strokeRect((k * n) / 8, 0, n / 8, n)
    // one light panel per tile
    g.fillStyle = '#ffffff'
    g.fillRect(n * 0.35, n * 0.42, n * 0.3, n * 0.16)
  })
  const ceilGlow = tileTexture((g, n) => {
    g.fillStyle = '#000'
    g.fillRect(0, 0, n, n)
    g.fillStyle = '#fff'
    g.fillRect(n * 0.35, n * 0.42, n * 0.3, n * 0.16)
  })
  const wall = tileTexture((g, n) => {
    g.fillStyle = '#ebe5d8'
    g.fillRect(0, 0, n, n)
    g.strokeStyle = 'rgba(0,0,0,0.07)'
    for (let k = 0; k <= 8; k++) {
      g.strokeRect(0, (k * n) / 8, n, n / 8)
      g.strokeRect((k * n) / 4, 0, n / 4, n)
    }
    // a dark skirting along the floor
    g.fillStyle = '#5d5a55'
    g.fillRect(0, n - n * 0.04, n, n * 0.04)
  })
  return {
    floor: new THREE.MeshStandardMaterial({ map: floor, roughness: 0.55 }),
    ceil: new THREE.MeshStandardMaterial({ map: ceil, emissiveMap: ceilGlow, emissive: 0xfff6e6, emissiveIntensity: 1.1, roughness: 0.9 }),
    wall: new THREE.MeshStandardMaterial({ map: wall, roughness: 0.6 }),
    glass: new THREE.MeshStandardMaterial({ color: 0x2b3d45, emissive: 0x9fb8bf, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.2 }),
  }
})()

// ---------- signs: one atlas per floor ----------
const CELL_W = 256
const CELL_H = 48
const COLS = 8
const STYLE: Record<SignKind, { bg: string; fg: string }> = {
  shop: { bg: '#24272b', fg: '#f3f1ec' },
  food: { bg: '#7a2e1f', fg: '#fff3e2' },
  cafe: { bg: '#4a3326', fg: '#f6e7d2' },
  service: { bg: '#1f3a5f', fg: '#ffffff' },
  exit: { bg: '#2a6f3f', fg: '#ffffff' },
  stairs: { bg: '#1f3a5f', fg: '#ffffff' },
  station: { bg: '#1d2329', fg: '#d5c82b' },
}
/** Sign band height and how high its bottom edge is: storefronts carry theirs over the glass, the rest hang lower. */
const STOREFRONT = new Set<SignKind>(['shop', 'food', 'cafe', 'service'])
const GLASS_H = 2.4

function atlas(f: PathFloor) {
  const rows = Math.max(1, Math.ceil(f.signs.length / COLS))
  const c = document.createElement('canvas')
  c.width = CELL_W * COLS
  c.height = CELL_H * rows
  const g = c.getContext('2d')!
  f.signs.forEach((s, i) => {
    const x = (i % COLS) * CELL_W
    const y = Math.floor(i / COLS) * CELL_H
    const st = STYLE[s.kind]
    g.fillStyle = st.bg
    g.fillRect(x, y, CELL_W, CELL_H)
    g.fillStyle = st.fg
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    let size = 26
    g.font = `bold ${size}px "Helvetica Neue", Arial, sans-serif`
    while (g.measureText(s.text).width > CELL_W - 16 && size > 14) g.font = `bold ${--size}px "Helvetica Neue", Arial, sans-serif`
    g.fillText(s.text, x + CELL_W / 2, y + CELL_H / 2 + 1, CELL_W - 12)
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return { tex: t, rows }
}

/** Quads into one geometry: each is four corners (counter-clockwise seen from the front) and their UVs. */
function quads(list: { p: [number, number, number][]; uv: [number, number][] }[]) {
  const pos = new Float32Array(list.length * 12)
  const uv = new Float32Array(list.length * 8)
  const idx = new Uint32Array(list.length * 6)
  list.forEach((q, i) => {
    q.p.forEach((v, k) => pos.set(v, i * 12 + k * 3))
    q.uv.forEach((v, k) => uv.set(v, i * 8 + k * 2))
    idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6)
  })
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  geo.setIndex(new THREE.BufferAttribute(idx, 1))
  geo.computeVertexNormals()
  geo.computeBoundingSphere()
  return geo
}

// ---------- overhead signs at the junctions (baked: bake.ts pathSigns) ----------
const FACE_W = 256
const FACE_H = 96
const FACE_COLS = 8
/** Metres: a sign this close to the camera isn't drawn (the camera rides at sign height, under the ceiling). */
const CAMERA_CLEAR = 1.6
/** Metres: the panel's size, and how far its top hangs below the ceiling. */
const PANEL_W = 2.4
const PANEL_H = 0.9
const PANEL_DROP = 0.12
const ARROWS = ['↑', '→', '↓', '←']

/** One face per side of each of this floor's signs: navy, white lettering, an arrow and a distance per line. */
function overheadAtlas(faces: SignLine[][]) {
  const rows = Math.max(1, Math.ceil(faces.length / FACE_COLS))
  const c = document.createElement('canvas')
  c.width = FACE_W * FACE_COLS
  c.height = FACE_H * rows
  const g = c.getContext('2d')!
  const font = (px: number) => `600 ${px}px "Helvetica Neue", Arial, sans-serif`
  faces.forEach((lines, i) => {
    const x = (i % FACE_COLS) * FACE_W
    const y = Math.floor(i / FACE_COLS) * FACE_H
    g.fillStyle = '#16324f'
    g.fillRect(x, y, FACE_W, FACE_H)
    const lh = FACE_H / 3
    lines.forEach(([text, arrow, dist], k) => {
      const cy = y + lh * k + lh / 2 + 1
      if (k) {
        g.fillStyle = 'rgba(255,255,255,0.22)'
        g.fillRect(x + 8, y + lh * k, FACE_W - 16, 1)
      }
      g.fillStyle = '#ffffff'
      g.textBaseline = 'middle'
      g.textAlign = 'center'
      g.font = font(22)
      g.fillText(ARROWS[arrow], x + 18, cy)
      const d = `${Math.max(10, Math.round(dist / 10) * 10)} m`
      g.textAlign = 'right'
      g.font = font(14)
      g.fillText(d, x + FACE_W - 8, cy)
      const room = FACE_W - 36 - g.measureText(d).width - 14
      let px = 17
      g.font = font(px)
      while (g.measureText(text).width > room && px > 11) g.font = font(--px)
      g.textAlign = 'left'
      g.fillText(text, x + 34, cy, room)
    })
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return { tex: t, rows }
}

/** This floor's junction signs: two faces back to back, hanging from the ceiling across the corridor. */
function overheadSigns(f: PathFloor) {
  const signs = DATA.pathSigns.filter((s) => s.level === f.level)
  const faces = signs.flatMap((s) => [s.front, s.back])
  const { tex, rows } = overheadAtlas(faces)
  const y1 = f.y + PATH_CEILING - PANEL_DROP
  const y0 = y1 - PANEL_H
  const list = signs.flatMap((s, i) =>
    ([1, -1] as const).map((side, k) => {
      // a face looks along (nx, nz), read by someone looking along -n; their right is (nz, -nx), and running the
      // quad that way also winds it to face +n
      const nx = s.fx * side
      const nz = s.fz * side
      const tx = nz
      const tz = -nx
      const ox = s.x + nx * 0.02
      const oz = s.z + nz * 0.02
      const cell = i * 2 + k
      const u0 = (cell % FACE_COLS) / FACE_COLS
      const u1 = u0 + 1 / FACE_COLS
      const v1 = 1 - Math.floor(cell / FACE_COLS) / rows
      const v0 = v1 - 1 / rows
      return {
        p: [
          [ox - (tx * PANEL_W) / 2, y0, oz - (tz * PANEL_W) / 2],
          [ox + (tx * PANEL_W) / 2, y0, oz + (tz * PANEL_W) / 2],
          [ox + (tx * PANEL_W) / 2, y1, oz + (tz * PANEL_W) / 2],
          [ox - (tx * PANEL_W) / 2, y1, oz - (tz * PANEL_W) / 2],
        ] as [number, number, number][],
        uv: [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ] as [number, number][],
      }
    }),
  )
  const mat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
  // not drawn right by the camera: walking under a sign, the camera passes through it
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSignWorld;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvSignWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSignWorld;')
      .replace('void main() {', `void main() {\n  if (distance(vSignWorld, cameraPosition) < ${CAMERA_CLEAR.toFixed(1)}) discard;`)
  }
  mat.customProgramCacheKey = () => 'path-overhead-signs'
  return { geo: quads(list), mat }
}

const built = new Map<PathFloor, ReturnType<typeof build>>()
function build(f: PathFloor) {
  const y = f.y
  const top = y + PATH_CEILING
  const floor = quads(
    f.rects.map((r) => ({
      p: [
        [r.x0, y, r.z1],
        [r.x1, y, r.z1],
        [r.x1, y, r.z0],
        [r.x0, y, r.z0],
      ],
      uv: [
        [r.x0 / FLOOR_TILE, r.z1 / FLOOR_TILE],
        [r.x1 / FLOOR_TILE, r.z1 / FLOOR_TILE],
        [r.x1 / FLOOR_TILE, r.z0 / FLOOR_TILE],
        [r.x0 / FLOOR_TILE, r.z0 / FLOOR_TILE],
      ],
    })),
  )
  const ceil = quads(
    f.rects.map((r) => ({
      p: [
        [r.x0, top, r.z0],
        [r.x1, top, r.z0],
        [r.x1, top, r.z1],
        [r.x0, top, r.z1],
      ],
      uv: [
        [r.x0 / CEIL_TILE, r.z0 / CEIL_TILE],
        [r.x1 / CEIL_TILE, r.z0 / CEIL_TILE],
        [r.x1 / CEIL_TILE, r.z1 / CEIL_TILE],
        [r.x0 / CEIL_TILE, r.z1 / CEIL_TILE],
      ],
    })),
  )
  // walls face into the walkway: order each run's ends so the front is on the normal's side
  const walls = quads(
    f.walls.map((w) => {
      // (a → b) with the normal on the left when seen from above, so the quad faces it
      const flip = w.nx * (w.z1 - w.z0) - w.nz * (w.x1 - w.x0) > 0
      const [a, b] = flip ? [[w.x1, w.z1], [w.x0, w.z0]] : [[w.x0, w.z0], [w.x1, w.z1]]
      const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0)
      const u0 = (w.x0 + w.z0) / WALL_TILE
      return {
        p: [
          [a[0], y, a[1]],
          [b[0], y, b[1]],
          [b[0], top, b[1]],
          [a[0], top, a[1]],
        ],
        uv: [
          [u0, 0],
          [u0 + len / WALL_TILE, 0],
          [u0 + len / WALL_TILE, PATH_CEILING / WALL_TILE],
          [u0, PATH_CEILING / WALL_TILE],
        ],
      }
    }),
  )
  // signs and glass, a hair off the wall
  const { tex, rows } = atlas(f)
  const panel = (cx: number, cz: number, nx: number, nz: number, w: number, y0: number, y1: number, off: number) => {
    // seen from the walkway (looking along -n), "right" is (nz, -nx)... pick the tangent that keeps text unmirrored
    const tx = -nz
    const tz = nx
    const ox = cx + nx * off
    const oz = cz + nz * off
    return [
      [ox - (tx * w) / 2, y0, oz - (tz * w) / 2],
      [ox + (tx * w) / 2, y0, oz + (tz * w) / 2],
      [ox + (tx * w) / 2, y1, oz + (tz * w) / 2],
      [ox - (tx * w) / 2, y1, oz - (tz * w) / 2],
    ] as [number, number, number][]
  }
  const signs = quads(
    f.signs.map((s, i) => {
      const u0 = (i % COLS) / COLS
      const u1 = u0 + 1 / COLS
      const v1 = 1 - Math.floor(i / COLS) / rows
      const v0 = v1 - 1 / rows
      const [y0, y1] = STOREFRONT.has(s.kind) ? [y + GLASS_H + 0.05, y + GLASS_H + 0.05 + (s.w * CELL_H) / CELL_W] : [y + 2.2, y + 2.2 + (s.w * CELL_H) / CELL_W]
      return {
        p: panel(s.x, s.z, s.nx, s.nz, s.w, y0, y1, 0.04),
        uv: [
          [u0, v0],
          [u1, v0],
          [u1, v1],
          [u0, v1],
        ],
      }
    }),
  )
  const glass = quads(
    f.signs
      .filter((s) => STOREFRONT.has(s.kind))
      .map((s) => ({
        p: panel(s.x, s.z, s.nx, s.nz, s.w - 0.3, y + 0.05, y + GLASS_H, 0.03),
        uv: [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      })),
  )
  const signMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false })
  return { floor, ceil, walls, signs, glass, signMat, overhead: overheadSigns(f) }
}

function Floor({ f }: { f: PathFloor }) {
  const g = useMemo(() => {
    let b = built.get(f)
    if (!b) built.set(f, (b = build(f)))
    return b
  }, [f])
  return (
    <group>
      <mesh geometry={g.floor} material={materials.floor} receiveShadow />
      <mesh geometry={g.ceil} material={materials.ceil} />
      <mesh geometry={g.walls} material={materials.wall} />
      <mesh geometry={g.glass} material={materials.glass} />
      <mesh geometry={g.signs} material={g.signMat} />
      <mesh geometry={g.overhead.geo} material={g.overhead.mat} />
    </group>
  )
}

/** A floor's walkway as a flat plan (y = 0), and its stairs to the other floor as small squares. */
function plan(f: PathFloor) {
  const quad = (x0: number, z0: number, x1: number, z1: number) => [x0, 0, z0, x0, 0, z1, x1, 0, z1, x0, 0, z0, x1, 0, z1, x1, 0, z0]
  const walk = new THREE.BufferGeometry()
  walk.setAttribute('position', new THREE.Float32BufferAttribute(f.rects.flatMap((r) => quad(r.x0, r.z0, r.x1, r.z1)), 3))
  const S = 1.6
  const stairs = new THREE.BufferGeometry()
  const ends = f.links.filter((l) => l.to.level === 'path' || l.to.level === 'pathLower')
  stairs.setAttribute('position', new THREE.Float32BufferAttribute(ends.flatMap((l) => quad(l.x - S, l.z - S, l.x + S, l.z + S)), 3))
  return { walk, stairs }
}
const plans = new Map<PathFloor, ReturnType<typeof plan>>()
const planOf = (f: PathFloor) => plans.get(f) ?? (plans.set(f, plan(f)), plans.get(f)!)
const planMaterials = {
  other: new THREE.MeshBasicMaterial({ color: 0x5b8fc7, transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide }),
  picked: new THREE.MeshBasicMaterial({ color: 0x2f6fb3, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }),
  stairs: new THREE.MeshBasicMaterial({ color: 0xf2c230, depthWrite: false, side: THREE.DoubleSide }),
}

/**
 * The map view underground: the other level as a see-through plan laid over this one (stronger when the level
 * chips pick it, so taps go there), and both levels' stairs as yellow squares.
 */
function MapPlans({ f }: { f: PathFloor }) {
  const { mapLevel } = useStore(ui)
  const other = floorOfLevel(f.level === 'path' ? 'pathLower' : 'path')!
  const mine = planOf(f)
  const theirs = planOf(other)
  const y = f.y + 0.04
  return (
    <group position={[0, y, 0]} renderOrder={2}>
      <mesh geometry={theirs.walk} material={mapLevel === other.level ? planMaterials.picked : planMaterials.other} renderOrder={2} />
      <mesh geometry={mine.stairs} material={planMaterials.stairs} position={[0, 0.02, 0]} renderOrder={3} />
      <mesh geometry={theirs.stairs} material={planMaterials.stairs} position={[0, 0.02, 0]} renderOrder={3} />
    </group>
  )
}

/** The PATH floor the player is on (and, in the map view, the other one as a plan over it). */
export function Path() {
  const { level, mapView } = useStore(ui)
  const f = floorOfLevel(level)
  if (!f) return null
  return (
    <>
      <Floor key={f.level} f={f} />
      {mapView && <MapPlans f={f} />}
    </>
  )
}
