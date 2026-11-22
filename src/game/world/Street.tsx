// Street life: lamps, leafy trees, parked cars, and people strolling the main-street sidewalks.
// Everything here is instanced, so a hundred objects cost a handful of draw calls.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { type Pt } from '../geom'
import { REGIONS, ROADS, SPAWN, type Footprint } from '../level'
import type { TileData } from '../tiling'
import { navs } from '../runtime'
import { GRAPHICS, settings } from '../store'
import { onSky } from '../timeOfDay'
import { useDistanceCull } from './cull'
import { hash } from './registry'

const centre = (p: Footprint): Pt => {
  const xs = p.poly.map((q) => q[0])
  const zs = p.poly.map((q) => q[1])
  return [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2]
}

const MAIN = ROADS.filter((r) => r.kind === 'secondary')

/** Heading (rotation about y) that points from (x, z) towards the nearest main-street centreline. */
function towardRoad(x: number, z: number) {
  let best = Infinity
  let dir: Pt = [1, 0]
  for (const r of MAIN)
    for (let i = 1; i < r.line.length; i++) {
      const [ax, az] = r.line[i - 1]
      const [bx, bz] = r.line[i]
      const vx = bx - ax
      const vz = bz - az
      const L = vx * vx + vz * vz || 1
      const t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L))
      const d = Math.hypot(ax + vx * t - x, az + vz * t - z)
      if (d < best) {
        best = d
        dir = [(ax + vx * t - x) / (d || 1), (az + vz * t - z) / (d || 1)]
      }
    }
  return Math.atan2(dir[0], dir[1])
}

function useInstances(ref: React.RefObject<THREE.InstancedMesh | null>, set: (m: THREE.InstancedMesh, o: THREE.Object3D, c: THREE.Color) => void, deps: unknown[]) {
  useEffect(() => {
    const m = ref.current
    if (!m) return
    set(m, new THREE.Object3D(), new THREE.Color())
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
  }, deps)
}

// ---------- lamps ----------
const POLE = new THREE.MeshStandardMaterial({ color: 0x3a4352, roughness: 0.6, metalness: 0.3 })
const BULB = new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xffd58a })
onSky((s) => {
  BULB.emissiveIntensity = s.lamps
})

function Lamps({ items: lamps }: { items: Footprint[] }) {
  const pole = useRef<THREE.InstancedMesh>(null)
  const arm = useRef<THREE.InstancedMesh>(null)
  const head = useRef<THREE.InstancedMesh>(null)
  useInstances(pole, (m, o) => lamps.forEach((p, i) => {
    const [x, z] = centre(p)
    o.position.set(x, 2.7, z)
    o.updateMatrix()
    m.setMatrixAt(i, o.matrix)
  }), [lamps])
  const place = (m: THREE.InstancedMesh, o: THREE.Object3D, out: number, y: number) =>
    lamps.forEach((p, i) => {
      const [x, z] = centre(p)
      const yaw = towardRoad(x, z)
      o.position.set(x + Math.sin(yaw) * out, y, z + Math.cos(yaw) * out)
      o.rotation.set(0, yaw, 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
    })
  useInstances(arm, (m, o) => place(m, o, 0.6, 5.35), [lamps])
  useInstances(head, (m, o) => place(m, o, 1.15, 5.22), [lamps])
  useDistanceCull(() => [pole.current, arm.current, head.current], [lamps])
  return (
    <group>
      <instancedMesh ref={pole} args={[undefined, POLE, lamps.length]} castShadow>
        <cylinderGeometry args={[0.07, 0.1, 5.4, 8]} />
      </instancedMesh>
      <instancedMesh ref={arm} args={[undefined, POLE, lamps.length]} castShadow>
        <boxGeometry args={[0.08, 0.08, 1.3]} />
      </instancedMesh>
      <instancedMesh ref={head} args={[undefined, BULB, lamps.length]}>
        <boxGeometry args={[0.34, 0.14, 0.55]} />
      </instancedMesh>
    </group>
  )
}

// ---------- leafy trees ----------
const BARK = new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.95 })
const LEAVES = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true })
const LEAF_TONES = [0x5f8f3e, 0x6f9e44, 0x507f36, 0x7aa64c]

/** One canopy = a few overlapping lumpy spheres, merged once and instanced per tree. */
function canopyGeometry() {
  const parts: THREE.BufferGeometry[] = []
  const blobs: [number, number, number, number][] = [
    [0, 4.7, 0, 1.75],
    [1.0, 4.2, 0.4, 1.3],
    [-0.9, 4.3, -0.5, 1.35],
  ]
  for (const [x, y, z, r] of blobs) {
    const g = new THREE.IcosahedronGeometry(r, 1)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const k = 0.88 + hash(i * 7 + r) * 0.2
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.9, p.getZ(i) * k)
    }
    g.translate(x, y, z)
    parts.push(g)
  }
  const g = mergeGeometries(parts)!
  g.computeVertexNormals()
  return g
}

let canopy: THREE.BufferGeometry | null = null

function Trees({ items: trees }: { items: Footprint[] }) {
  canopy ??= canopyGeometry()
  const trunk = useRef<THREE.InstancedMesh>(null)
  const crown = useRef<THREE.InstancedMesh>(null)
  useInstances(trunk, (m, o) => trees.forEach((p, i) => {
    const [x, z] = centre(p)
    o.position.set(x, 1.7, z)
    o.updateMatrix()
    m.setMatrixAt(i, o.matrix)
  }), [trees])
  useInstances(crown, (m, o, c) => trees.forEach((p, i) => {
    const [x, z] = centre(p)
    const s = 0.85 + hash(p.id) * 0.35
    o.position.set(x, 0, z)
    o.rotation.set(0, hash(p.id + 'r') * Math.PI * 2, 0)
    o.scale.set(s, s, s)
    o.updateMatrix()
    m.setMatrixAt(i, o.matrix)
    m.setColorAt(i, c.setHex(LEAF_TONES[Math.floor(hash(p.id + 'c') * LEAF_TONES.length)]))
  }), [trees])
  useDistanceCull(() => [trunk.current, crown.current], [trees])
  return (
    <group>
      <instancedMesh ref={trunk} args={[undefined, BARK, trees.length]} castShadow>
        <cylinderGeometry args={[0.14, 0.24, 3.4, 7]} />
      </instancedMesh>
      <instancedMesh ref={crown} args={[canopy, LEAVES, trees.length]} castShadow receiveShadow />
    </group>
  )
}

// ---------- parked cars ----------
export const CAR_COLORS = [0xd9dde2, 0x2b2f36, 0x9aa3ad, 0xb03a2e, 0x2e5a8a, 0xe8e6e0, 0x4a5a3a, 0x7a7f86]
export const CAR_BODY = new THREE.MeshStandardMaterial({ roughness: 0.35, metalness: 0.45 })
export const CAR_GLASS = new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 0.15, metalness: 0.6 })
export const TYRE = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.9 })

export function carBodyGeometry() {
  // a low body with a rounded-ish nose: box with the top edges pulled in
  const g = new THREE.BoxGeometry(4.3, 0.75, 1.8, 4, 1, 1)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i)
    const y = p.getY(i)
    if (y > 0 && Math.abs(x) > 1.8) p.setY(i, y - 0.12)
  }
  g.computeVertexNormals()
  g.translate(0, 0.62, 0)
  return g
}
export function cabinGeometry() {
  const g = new THREE.BoxGeometry(2.3, 0.62, 1.62, 2, 1, 1)
  const p = g.attributes.position
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setX(i, p.getX(i) * 0.78)
  g.computeVertexNormals()
  g.translate(-0.25, 1.28, 0)
  return g
}
export function wheelsGeometry() {
  const parts: THREE.BufferGeometry[] = []
  for (const x of [-1.35, 1.35])
    for (const z of [-0.82, 0.82]) {
      const w = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 8)
      w.rotateX(Math.PI / 2)
      w.translate(x, 0.34, z)
      parts.push(w)
    }
  return mergeGeometries(parts)!
}

let carGeos: { body: THREE.BufferGeometry; cabin: THREE.BufferGeometry; wheels: THREE.BufferGeometry } | null = null

function Cars({ items: cars }: { items: Footprint[] }) {
  const geos = (carGeos ??= { body: carBodyGeometry(), cabin: cabinGeometry(), wheels: wheelsGeometry() })
  const body = useRef<THREE.InstancedMesh>(null)
  const cabin = useRef<THREE.InstancedMesh>(null)
  const wheels = useRef<THREE.InstancedMesh>(null)
  const place = (m: THREE.InstancedMesh, o: THREE.Object3D, c?: THREE.Color) =>
    cars.forEach((p, i) => {
      const [x, z] = centre(p)
      o.position.set(x, 0, z)
      o.rotation.set(0, -(p.heading ?? 0), 0)
      o.updateMatrix()
      m.setMatrixAt(i, o.matrix)
      if (c) m.setColorAt(i, c.setHex(CAR_COLORS[(p.tint ?? 0) % CAR_COLORS.length]))
    })
  useInstances(body, (m, o, c) => place(m, o, c), [cars])
  useInstances(cabin, (m, o) => place(m, o), [cars])
  useInstances(wheels, (m, o) => place(m, o), [cars])
  useDistanceCull(() => [body.current, cabin.current, wheels.current], [cars])
  return (
    <group>
      <instancedMesh ref={body} args={[geos.body, CAR_BODY, cars.length]} castShadow receiveShadow />
      <instancedMesh ref={cabin} args={[geos.cabin, CAR_GLASS, cars.length]} castShadow />
      <instancedMesh ref={wheels} args={[geos.wheels, TYRE, cars.length]} />
    </group>
  )
}

// ---------- people strolling the sidewalks ----------
const SHIRTS = [0xc0392b, 0x2e86c1, 0xf2c14e, 0x27ae60, 0x8e44ad, 0xecf0f1, 0x34495e, 0xe67e22]
const PANTS = [0x2c3e50, 0x34495e, 0x5d4037, 0x1f2a36, 0x6d7b8a]
const SKIN = [0xf1c9a5, 0xd8a47f, 0xa86f4c, 0x7a4a2e, 0xe8b996]

type Walker = { ax: number; az: number; bx: number; bz: number; len: number; t: number; speed: number; dir: 1 | -1; k: number }

/** Sidewalk spans on the main streets that are clear of buildings and props for their whole length. */
function walkers(count: number): Walker[] {
  const out: Walker[] = []
  let seed = 31
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let tries = 0; tries < count * 25 && out.length < count; tries++) {
    const r = MAIN[Math.floor(rnd() * MAIN.length)]
    const i = 1 + Math.floor(rnd() * (r.line.length - 1))
    const [ax, az] = r.line[i - 1]
    const [bx, bz] = r.line[i]
    const len = Math.hypot(bx - ax, bz - az)
    if (len < 16) continue
    const tx = (bx - ax) / len
    const tz = (bz - az) / len
    const side = rnd() < 0.5 ? 1 : -1
    const off = (r.w / 2 + 3.3) * side
    const s0 = rnd() * (len - 14)
    const s1 = Math.min(len, s0 + 12 + rnd() * 26)
    const P = (s: number): Pt => [ax + tx * s - tz * off, az + tz * s + tx * off]
    let ok = true
    for (let s = s0; s <= s1 && ok; s += 1) {
      const [x, z] = P(s)
      // keep them out of the first view: not between the spawn point and the camera behind it
      ok = navs.street.walkableAt({ x, z }) && Math.hypot(x - SPAWN.x, z - SPAWN.z) > 14
    }
    if (!ok) continue
    const [x0, z0] = P(s0)
    const [x1, z1] = P(s1)
    out.push({ ax: x0, az: z0, bx: x1, bz: z1, len: s1 - s0, t: rnd(), speed: 1.0 + rnd() * 0.5, dir: rnd() < 0.5 ? 1 : -1, k: out.length })
  }
  return out
}

/** The playable area's length of street, roughly: each rectangle's longer side. */
const PLAY_LENGTH = REGIONS.reduce((n, r) => n + Math.max(r.maxX - r.minX, r.maxZ - r.minZ), 0)

function People() {
  // about as busy as the first block was (16 people on 440 m of street), whatever the size of the playable area
  const list = useMemo(() => walkers(Math.round((16 * PLAY_LENGTH) / 440)), [])
  const legs = useRef<THREE.InstancedMesh>(null)
  const torso = useRef<THREE.InstancedMesh>(null)
  const head = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const c = new THREE.Color()
    list.forEach((_, i) => {
      legs.current!.setColorAt(i, c.setHex(PANTS[i % PANTS.length]))
      torso.current!.setColorAt(i, c.setHex(SHIRTS[(i * 3) % SHIRTS.length]))
      head.current!.setColorAt(i, c.setHex(SKIN[(i * 7) % SKIN.length]))
    })
    for (const m of [legs, torso, head]) m.current!.instanceColor!.needsUpdate = true
  }, [list])
  const o = useMemo(() => new THREE.Object3D(), [])
  useFrame((state, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const still = settings.get().reduceMotion
    list.forEach((w, i) => {
      if (!still) {
        w.t += (w.dir * w.speed * dt) / w.len
        if (w.t > 1 || w.t < 0) {
          w.dir = (w.dir * -1) as 1 | -1
          w.t = Math.min(1, Math.max(0, w.t))
        }
      }
      const x = w.ax + (w.bx - w.ax) * w.t
      const z = w.az + (w.bz - w.az) * w.t
      const yaw = Math.atan2((w.bx - w.ax) * w.dir, (w.bz - w.az) * w.dir)
      const bob = still ? 0 : Math.abs(Math.sin(state.clock.elapsedTime * 7 * w.speed + w.k)) * 0.05
      const put = (m: THREE.InstancedMesh, y: number) => {
        o.position.set(x, y + bob, z)
        o.rotation.set(0, yaw, 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      }
      put(legs.current!, 0.42)
      put(torso.current!, 1.06)
      put(head.current!, 1.52)
    })
    for (const m of [legs, torso, head]) m.current!.instanceMatrix.needsUpdate = true
  })
  return (
    <group>
      <instancedMesh ref={legs} args={[undefined, undefined, list.length]} castShadow frustumCulled={false}>
        <cylinderGeometry args={[0.17, 0.19, 0.84, 8]} />
        <meshStandardMaterial roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={torso} args={[undefined, undefined, list.length]} castShadow frustumCulled={false}>
        <cylinderGeometry args={[0.22, 0.26, 0.56, 10]} />
        <meshStandardMaterial roughness={0.85} />
      </instancedMesh>
      <instancedMesh ref={head} args={[undefined, undefined, list.length]} castShadow frustumCulled={false}>
        <sphereGeometry args={[0.18, 9, 7]} />
        <meshStandardMaterial roughness={0.8} />
      </instancedMesh>
    </group>
  )
}

/** One map tile's street lamps, trees and parked cars. */
export function TileStreetProps({ t }: { t: TileData }) {
  const items = useMemo(() => {
    const of = (kind: Footprint['prop']) => t.props.filter((p) => p.prop === kind)
    return { lamps: of('lamp'), trees: of('tree'), cars: of('car') }
  }, [t])
  return (
    <group>
      {items.lamps.length > 0 && <Lamps items={items.lamps} />}
      {items.trees.length > 0 && <Trees items={items.trees} />}
      {items.cars.length > 0 && <Cars items={items.cars} />}
    </group>
  )
}

/** People walking the sidewalks (map-wide, on the street's nav grid). */
export function Street() {
  return GRAPHICS === 'high' ? <People /> : null
}
