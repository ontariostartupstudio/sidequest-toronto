// The block's visible meshes, in the pitch's art style (flat-shaded low-poly, brick main street, snow roofs,
// lit windows at dusk). Rendered immediately; physics colliders mount separately once Rapier loads.

import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { pointInRing, triangulate, type Pt, type Ring } from './geom'
import { BUILDINGS, DATA, PROPS, ROADS, type Footprint } from './level'
import { TOD } from './timeOfDay'

export type Occluder = {
  mesh: THREE.Mesh
  mats: THREE.MeshStandardMaterial[]
  fade: number
  target: number
  /** stays faded until this time (ms) even if the camera ray stops touching it, so it can't flicker */
  holdUntil: number
}
export const occluders: Occluder[] = []
/** Solid-looking meshes a tap should land on but that never fade (the blocks around the playable area). */
export const tapTargets: THREE.Mesh[] = []

// ---------- palette ----------
const BRICK = [0xa4493d, 0xe0cfaa, 0x7e93a6, 0x6e3b32, 0x8da38a, 0xb5654a, 0xc98a5a, 0x9c5b4a, 0xd9c49a]
const MIDRISE = [0xcfc6b4, 0xa9aeb5, 0xbfa58a, 0xd6d2c8]
const TOWER = [0x8696ab, 0x9aa3ad, 0x7c8796]
const SNOW = new THREE.Color(0xf2f6fa)

function hash(s: string | number) {
  let h = 2166136261
  const str = String(s)
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}

function buildingColor(h: number, key: string | number) {
  const r = hash(key)
  const list = h <= 16 ? BRICK : h <= 32 ? MIDRISE : TOWER
  return new THREE.Color(list[Math.floor(r * list.length)])
}

// ---------- window texture: 4 bays × 8 floors per tile, bottom floor = storefronts ----------
const TILE_W = 12 // m (4 bays of 3 m)
const TILE_H = 26.4 // m (8 floors of 3.3 m)

function windowTextures() {
  const W = 256
  const H = 512
  const map = document.createElement('canvas')
  const emi = document.createElement('canvas')
  map.width = emi.width = W
  map.height = emi.height = H
  const m = map.getContext('2d')!
  const e = emi.getContext('2d')!
  m.fillStyle = '#ffffff'
  m.fillRect(0, 0, W, H)
  e.fillStyle = '#000000'
  e.fillRect(0, 0, W, H)
  let seed = 7
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let floor = 0; floor < 8; floor++) {
    const y0 = H - (floor + 1) * 64
    for (let bay = 0; bay < 4; bay++) {
      const x0 = bay * 64
      if (floor === 0) {
        // storefront: wide glass, a sign band above it
        m.fillStyle = '#d8cfc2'
        m.fillRect(x0 + 4, y0 + 4, 56, 8)
        m.fillStyle = '#3a4352'
        m.fillRect(x0 + 6, y0 + 16, 52, 44)
        e.fillStyle = rnd() < 0.85 ? '#ffd9a0' : '#3a3020'
        e.fillRect(x0 + 8, y0 + 18, 48, 40)
      } else {
        m.fillStyle = '#3a4352'
        m.fillRect(x0 + 18, y0 + 14, 28, 36)
        m.fillStyle = '#e4ddd2'
        m.fillRect(x0 + 15, y0 + 50, 34, 4)
        const r = rnd()
        e.fillStyle = r < 0.55 ? '#ffc977' : r < 0.75 ? '#5f7896' : '#000000'
        e.fillRect(x0 + 20, y0 + 16, 24, 32)
      }
    }
  }
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c)
    t.wrapS = t.wrapT = THREE.RepeatWrapping
    t.anisotropy = 4
    if (srgb) t.colorSpace = THREE.SRGBColorSpace
    return t
  }
  return { map: tex(map, true), emissive: tex(emi, true) }
}

const WINDOWS = typeof document !== 'undefined' ? windowTextures() : null

function wallMaterial() {
  return new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: WINDOWS?.map ?? null,
    emissive: 0xffffff,
    emissiveMap: WINDOWS?.emissive ?? null,
    emissiveIntensity: TOD.windows,
    roughness: 0.92,
    flatShading: true,
  })
}
function roofMaterial() {
  return new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true })
}

// ---------- extruded footprints (walls + roof in one geometry, two material groups) ----------
class PrismBuilder {
  private wp: number[] = []
  private wn: number[] = []
  private wuv: number[] = []
  private wc: number[] = []
  private rp: number[] = []
  private rn: number[] = []
  private rc: number[] = []

  add(poly: Ring, h: number, color: THREE.Color, u0 = 0, base = 0) {
    const top = base + h
    let along = u0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const len = Math.hypot(dx, dz)
      if (len < 1e-3) continue
      // outward normal: whichever perpendicular points out of the footprint
      let nx = dz / len
      let nz = -dx / len
      const mx = (a[0] + b[0]) / 2
      const mz = (a[1] + b[1]) / 2
      if (pointInRing(mx + nx * 0.05, mz + nz * 0.05, poly)) {
        nx = -nx
        nz = -nz
      }
      const u1 = (along + len) / TILE_W
      const ua = along / TILE_W
      const quad: [number, number, number, number, number][] = [
        [a[0], base, a[1], ua, base / TILE_H],
        [b[0], base, b[1], u1, base / TILE_H],
        [b[0], top, b[1], u1, top / TILE_H],
        [a[0], top, a[1], ua, top / TILE_H],
      ]
      for (const [i0, i1, i2] of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        this.tri(this.wp, this.wn, quad[i0], quad[i1], quad[i2], [nx, 0, nz], color, this.wc, this.wuv)
      }
      along += len
    }
    for (const [i0, i1, i2] of triangulate(poly)) {
      const v = (k: number): [number, number, number, number, number] => [poly[k][0], top, poly[k][1], 0, 0]
      this.tri(this.rp, this.rn, v(i0), v(i1), v(i2), [0, 1, 0], SNOW, this.rc, null)
    }
  }

  /** Push a triangle wound so its face points along n (front-facing from outside). */
  private tri(
    p: number[],
    n: number[],
    a: number[],
    b: number[],
    c: number[],
    nrm: [number, number, number],
    color: THREE.Color,
    col: number[],
    uv: number[] | null,
  ) {
    const ux = b[0] - a[0]
    const uy = b[1] - a[1]
    const uz = b[2] - a[2]
    const vx = c[0] - a[0]
    const vy = c[1] - a[1]
    const vz = c[2] - a[2]
    const cx = uy * vz - uz * vy
    const cy = uz * vx - ux * vz
    const cz = ux * vy - uy * vx
    const order = cx * nrm[0] + cy * nrm[1] + cz * nrm[2] >= 0 ? [a, b, c] : [a, c, b]
    for (const v of order) {
      p.push(v[0], v[1], v[2])
      n.push(nrm[0], nrm[1], nrm[2])
      col.push(color.r, color.g, color.b)
      if (uv) uv.push(v[3], v[4])
    }
  }

  build() {
    const g = new THREE.BufferGeometry()
    const nw = this.wp.length / 3
    const nr = this.rp.length / 3
    g.setAttribute('position', new THREE.Float32BufferAttribute([...this.wp, ...this.rp], 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute([...this.wn, ...this.rn], 3))
    g.setAttribute('color', new THREE.Float32BufferAttribute([...this.wc, ...this.rc], 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute([...this.wuv, ...new Array(nr * 2).fill(0)], 2))
    g.addGroup(0, nw, 0)
    g.addGroup(nw, nr, 1)
    g.computeBoundingSphere()
    return g
  }
}

function Building({ b }: { b: Footprint }) {
  const ref = useRef<THREE.Mesh>(null)
  const { geo, mats } = useMemo(() => {
    const pb = new PrismBuilder()
    pb.add(b.poly, b.h, buildingColor(b.h, b.id), Math.floor(hash(b.id + 'u') * 4) * 3)
    return { geo: pb.build(), mats: [wallMaterial(), roofMaterial()] }
  }, [b])
  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const o: Occluder = { mesh, mats, fade: 1, target: 1, holdUntil: 0 }
    occluders.push(o)
    return () => {
      const i = occluders.indexOf(o)
      if (i >= 0) occluders.splice(i, 1)
      geo.dispose()
      mats.forEach((m) => m.dispose())
    }
  }, [geo, mats])
  return <mesh ref={ref} geometry={geo} material={mats} userData={{ building: b.id }} />
}

// ---------- flat ground layers: roads, sidewalks, laneways, rails, parks ----------
function ribbon(out: number[], line: Pt[], width: number, y: number, caps: boolean) {
  const hw = width / 2
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    const len = Math.hypot(bx - ax, bz - az)
    if (len < 1e-3) continue
    const px = (-(bz - az) / len) * hw
    const pz = ((bx - ax) / len) * hw
    const A = [ax + px, y, az + pz]
    const B = [ax - px, y, az - pz]
    const C = [bx - px, y, bz - pz]
    const D = [bx + px, y, bz + pz]
    upTri(out, A, B, C)
    upTri(out, A, C, D)
  }
  if (!caps) return
  for (let i = 0; i < line.length; i++) {
    const [x, z] = line[i]
    if (i > 0 && i < line.length - 1) {
      const [ax, az] = line[i - 1]
      const [bx, bz] = line[i + 1]
      const t1 = Math.atan2(z - az, x - ax)
      const t2 = Math.atan2(bz - z, bx - x)
      const turn = Math.abs(Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1)))
      if (hw * turn < 0.03) continue // the gap on the outside of the bend would be under 3 cm
    }
    const N = 8
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2
      const a1 = ((k + 1) / N) * Math.PI * 2
      upTri(out, [x, y, z], [x + Math.cos(a0) * hw, y, z + Math.sin(a0) * hw], [x + Math.cos(a1) * hw, y, z + Math.sin(a1) * hw])
    }
  }
}

/** Triangle facing up (+y), whatever order the corners come in. */
function upTri(out: number[], a: number[], b: number[], c: number[]) {
  const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])
  const [p, q] = cross < 0 ? [b, c] : [c, b]
  out.push(a[0], a[1], a[2], p[0], p[1], p[2], q[0], q[1], q[2])
}

function flatGeometry(pos: number[]) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  const n = new Float32Array(pos.length)
  for (let i = 1; i < n.length; i += 3) n[i] = 1
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3))
  return g
}

const flatMat = (color: number, offset: number) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 1,
    flatShading: true,
    polygonOffset: true,
    polygonOffsetFactor: -offset,
    polygonOffsetUnits: -offset * 2,
  })

const GROUND = new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 1, flatShading: true })
const SIDEWALK = flatMat(0xcfd6dd, 1)
const PARK = flatMat(0xf4f7f9, 1)
const LANE = flatMat(0x8d949e, 2)
const ASPHALT = flatMat(0x4b5363, 3)
const RAIL = flatMat(0xa3abb6, 4)

function Ground() {
  const geos = useMemo(() => {
    const side: number[] = []
    const lane: number[] = []
    const road: number[] = []
    const rail: number[] = []
    const park: number[] = []
    for (const r of ROADS) {
      if (r.kind === 'service' || r.kind === 'pedestrian') ribbon(lane, r.line, r.w, 0.015, true)
      else {
        ribbon(side, r.line, r.w + (r.kind === 'secondary' ? 7 : 5), 0.01, true)
        ribbon(road, r.line, r.w, 0.02, true)
      }
    }
    for (const t of DATA.tracks) {
      for (const off of [-0.72, 0.72]) ribbon(rail, offsetLine(t, off), 0.09, 0.03, false)
    }
    for (const p of DATA.parks) {
      for (const [a, b, c] of triangulate(p.poly)) {
        upTri(park, [p.poly[a][0], 0.012, p.poly[a][1]], [p.poly[b][0], 0.012, p.poly[b][1]], [p.poly[c][0], 0.012, p.poly[c][1]])
      }
    }
    return { side: flatGeometry(side), lane: flatGeometry(lane), road: flatGeometry(road), rail: flatGeometry(rail), park: flatGeometry(park) }
  }, [])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[180, 0, 0]} material={GROUND}>
        <planeGeometry args={[2400, 2400]} />
      </mesh>
      <mesh geometry={geos.park} material={PARK} />
      <mesh geometry={geos.side} material={SIDEWALK} />
      <mesh geometry={geos.lane} material={LANE} />
      <mesh geometry={geos.road} material={ASPHALT} />
      <mesh geometry={geos.rail} material={RAIL} />
    </group>
  )
}

function offsetLine(line: Pt[], off: number): Pt[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]
    const b = line[Math.min(line.length - 1, i + 1)]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / len) * off, p[1] + ((b[0] - a[0]) / len) * off]
  })
}

// ---------- the blocks around the playable area (one merged mesh, no fading, no physics) ----------
function ContextBlocks() {
  const { geo, mats } = useMemo(() => {
    const pb = new PrismBuilder()
    DATA.contextBuildings.forEach((b, i) => pb.add(b.poly, b.h, buildingColor(b.h, `c${i}`), Math.floor(hash(`c${i}u`) * 4) * 3))
    return { geo: pb.build(), mats: [wallMaterial(), roofMaterial()] }
  }, [])
  const ref = useRef<THREE.Mesh>(null)
  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    tapTargets.push(mesh)
    return () => {
      tapTargets.splice(tapTargets.indexOf(mesh), 1)
    }
  }, [])
  return <mesh ref={ref} geometry={geo} material={mats} />
}

// ---------- skyline + CN Tower: true angular size from the block, pulled in so they sit inside the camera range ----------
const SKY_C: Pt = [180, 0]
const SHELL_IN = 560
const SHELL_OUT = 690
const SKY_MAX_D = 3300

/** Where a far-away point is drawn, and how much it is scaled, so it looks the same size from the block. */
function pullIn(x: number, z: number) {
  const dx = x - SKY_C[0]
  const dz = z - SKY_C[1]
  const d = Math.hypot(dx, dz)
  if (d <= SHELL_IN) return { x, z, s: 1 }
  const nd = SHELL_IN + ((SHELL_OUT - SHELL_IN) * Math.min(1, (d - SHELL_IN) / (SKY_MAX_D - SHELL_IN)))
  const s = nd / d
  return { x: SKY_C[0] + dx * s, z: SKY_C[1] + dz * s, s }
}

function skylineTexture() {
  const cv = document.createElement('canvas')
  cv.width = 64
  cv.height = 128
  const c = cv.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, 64, 128)
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let y = 4; y < 124; y += 8)
    for (let x = 4; x < 60; x += 8)
      if (rnd() < 0.3) {
        c.fillStyle = rnd() < 0.8 ? '#ffd890' : '#bfe0ff'
        c.fillRect(x, y, 4, 5)
      }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Skyline() {
  const { geo, mat, tower, towerMats } = useMemo(() => {
    const pos: number[] = []
    const uv: number[] = []
    const nrm: number[] = []
    const face = (corners: number[][], n: number[], uvs: number[][]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...corners[k])
        nrm.push(...n)
        uv.push(...uvs[k])
      }
    }
    // From the street only the tallest towers in each direction show; keep the 4 tallest (by angular height)
    // per 0.75° of bearing, and only the faces that turn towards the block.
    const bins = new Map<number, { b: (typeof DATA.skyline)[number]; k: number }[]>()
    for (const b of DATA.skyline) {
      const dx = b.x - SKY_C[0]
      const dz = b.z - SKY_C[1]
      const dist = Math.hypot(dx, dz)
      if (dist <= SHELL_IN) continue // close ones are already drawn as context blocks
      const key = Math.floor((Math.atan2(dz, dx) * 180) / Math.PI / 0.75)
      const list = bins.get(key) ?? []
      list.push({ b, k: b.h / dist })
      bins.set(key, list)
    }
    const kept = [...bins.values()].flatMap((l) => l.sort((a, c) => c.k - a.k).slice(0, 4).map((q) => q.b))
    for (const b of kept) {
      const p = pullIn(b.x, b.z)
      const w = (b.w / 2) * p.s
      const d = (b.d / 2) * p.s
      const h = b.h * p.s
      if (Math.max(w, d) < 0.6) continue
      const x0 = p.x - w
      const x1 = p.x + w
      const z0 = p.z - d
      const z1 = p.z + d
      const U = (len: number) => len / p.s / 30
      const V = h / p.s / 60
      const toBlockX = SKY_C[0] - p.x
      const toBlockZ = SKY_C[1] - p.z
      if (toBlockZ > 0) face([[x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]], [0, 0, 1], [[0, 0], [U(2 * w), 0], [U(2 * w), V], [0, V]])
      else face([[x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]], [0, 0, -1], [[0, 0], [U(2 * w), 0], [U(2 * w), V], [0, V]])
      if (toBlockX > 0) face([[x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]], [1, 0, 0], [[0, 0], [U(2 * d), 0], [U(2 * d), V], [0, V]])
      else face([[x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]], [-1, 0, 0], [[0, 0], [U(2 * d), 0], [U(2 * d), V], [0, V]])
      face([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], [[0, 0], [0, 0], [0, 0], [0, 0]])
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.computeBoundingSphere()
    const m = new THREE.MeshStandardMaterial({
      color: TOD.haze,
      emissive: 0xffffff,
      emissiveMap: skylineTexture(),
      emissiveIntensity: TOD.skyline,
      roughness: 0.85,
      flatShading: true,
      fog: false,
    })
    // CN Tower, in the same pulled-in frame
    const [tx, tz] = DATA.landmarks.cnTower
    const t = pullIn(tx, tz)
    const conc = new THREE.MeshStandardMaterial({ color: TOD.haze, roughness: 0.8, flatShading: true, fog: false })
    const pod = new THREE.MeshStandardMaterial({ color: 0x9aa6b4, roughness: 0.6, flatShading: true, fog: false })
    const ring = new THREE.MeshStandardMaterial({ color: 0x9fd9ff, emissive: 0x9fd9ff, emissiveIntensity: TOD.skyline + 0.2, fog: false })
    const tip = new THREE.MeshBasicMaterial({ color: 0xff3b3b, fog: false })
    return { geo: g, mat: m, tower: { x: t.x, z: t.z, s: t.s }, towerMats: { conc, pod, ring, tip } }
  }, [])
  const s = tower.s
  return (
    <group>
      <mesh geometry={geo} material={mat} />
      {/* real CN Tower proportions in metres: shaft to the main pod at 342 m, SkyPod at 447 m, antenna tip at 553 m */}
      <group position={[tower.x, 0, tower.z]} scale={s}>
        <mesh position={[0, 170, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[7, 30, 340, 6]} />
        </mesh>
        <mesh position={[0, 342, 0]} material={towerMats.pod}>
          <cylinderGeometry args={[36, 26, 26, 16]} />
        </mesh>
        <mesh position={[0, 345, 0]} material={towerMats.ring}>
          <cylinderGeometry args={[36.5, 36.5, 6, 24]} />
        </mesh>
        <mesh position={[0, 400, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[6, 7, 110, 6]} />
        </mesh>
        <mesh position={[0, 447, 0]} material={towerMats.pod}>
          <cylinderGeometry args={[10, 10, 12, 12]} />
        </mesh>
        <mesh position={[0, 500, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[2, 5, 106, 6]} />
        </mesh>
        <mesh position={[0, 554, 0]} material={towerMats.tip}>
          <sphereGeometry args={[3, 8, 6]} />
        </mesh>
      </group>
    </group>
  )
}

// ---------- street lamps and bare trees ----------
const LAMP = new THREE.MeshStandardMaterial({ color: 0x3a4352, roughness: 0.7, flatShading: true })
const BULB = new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffd58a, emissiveIntensity: TOD.lamps })
const BARK = new THREE.MeshStandardMaterial({ color: 0x5a4636, roughness: 0.95, flatShading: true })

function towardRoad(x: number, z: number) {
  let best = Infinity
  let dir: Pt = [1, 0]
  for (const r of ROADS) {
    if (r.kind !== 'secondary') continue
    for (let i = 1; i < r.line.length; i++) {
      const [ax, az] = r.line[i - 1]
      const [bx, bz] = r.line[i]
      const vx = bx - ax
      const vz = bz - az
      const L = vx * vx + vz * vz || 1
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L))
      const px = ax + vx * t
      const pz = az + vz * t
      const d = Math.hypot(px - x, pz - z)
      if (d < best) {
        best = d
        dir = [(px - x) / (d || 1), (pz - z) / (d || 1)]
      }
    }
  }
  return Math.atan2(dir[0], dir[1])
}

function StreetFurniture() {
  const lamps = useMemo(() => PROPS.filter((p) => p.prop === 'lamp'), [])
  const trees = useMemo(() => PROPS.filter((p) => p.prop === 'tree'), [])
  const pole = useRef<THREE.InstancedMesh>(null)
  const arm = useRef<THREE.InstancedMesh>(null)
  const bulb = useRef<THREE.InstancedMesh>(null)
  const trunk = useRef<THREE.InstancedMesh>(null)
  const branch = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const o = new THREE.Object3D()
    const centre = (p: Footprint) => [(p.poly[0][0] + p.poly[2][0]) / 2, (p.poly[0][1] + p.poly[2][1]) / 2]
    lamps.forEach((p, i) => {
      const [x, z] = centre(p)
      const yaw = towardRoad(x, z)
      o.position.set(x, 2.7, z)
      o.rotation.set(0, 0, 0)
      o.updateMatrix()
      pole.current!.setMatrixAt(i, o.matrix)
      const fx = Math.sin(yaw)
      const fz = Math.cos(yaw)
      o.position.set(x + fx * 0.6, 5.35, z + fz * 0.6)
      o.rotation.set(0, yaw, 0)
      o.updateMatrix()
      arm.current!.setMatrixAt(i, o.matrix)
      o.position.set(x + fx * 1.15, 5.2, z + fz * 1.15)
      o.updateMatrix()
      bulb.current!.setMatrixAt(i, o.matrix)
    })
    let k = 0
    trees.forEach((p, i) => {
      const [x, z] = centre(p)
      o.position.set(x, 1.7, z)
      o.rotation.set(0, 0, 0)
      o.updateMatrix()
      trunk.current!.setMatrixAt(i, o.matrix)
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2 + hash(p.id) * 2
        const lean = 0.7
        o.position.set(x + Math.cos(ang) * 0.5, 3.4 + (b % 3) * 0.3, z + Math.sin(ang) * 0.5)
        o.rotation.set(Math.sin(ang) * lean, 0, -Math.cos(ang) * lean)
        o.updateMatrix()
        branch.current!.setMatrixAt(k++, o.matrix)
      }
    })
    for (const m of [pole, arm, bulb, trunk, branch]) m.current!.instanceMatrix.needsUpdate = true
  }, [lamps, trees])
  return (
    <group>
      <instancedMesh ref={pole} args={[undefined, LAMP, lamps.length]}>
        <cylinderGeometry args={[0.07, 0.1, 5.4, 6]} />
      </instancedMesh>
      <instancedMesh ref={arm} args={[undefined, LAMP, lamps.length]}>
        <boxGeometry args={[0.08, 0.08, 1.3]} />
      </instancedMesh>
      <instancedMesh ref={bulb} args={[undefined, BULB, lamps.length]}>
        <boxGeometry args={[0.32, 0.14, 0.5]} />
      </instancedMesh>
      <instancedMesh ref={trunk} args={[undefined, BARK, trees.length]}>
        <cylinderGeometry args={[0.14, 0.22, 3.4, 6]} />
      </instancedMesh>
      <instancedMesh ref={branch} args={[undefined, BARK, trees.length * 6]}>
        <cylinderGeometry args={[0.04, 0.09, 1.8, 5]} />
      </instancedMesh>
    </group>
  )
}

export function WorldVisuals() {
  return (
    <group>
      <Ground />
      <ContextBlocks />
      {BUILDINGS.map((b) => (
        <Building key={b.id} b={b} />
      ))}
      <StreetFurniture />
      <Skyline />
    </group>
  )
}
