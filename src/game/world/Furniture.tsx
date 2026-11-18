// The City's street furniture where it really stands: litter bins, transit shelters, post-and-ring bike stands,
// poster columns, newspaper boxes, bike-share docks, hydrants and traffic signals, plus café patio tables.
// One merged, vertex-coloured model per kind, instanced: a dozen draw calls for the lot.

import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { FURNITURE, type Footprint } from '../level'
import type { FurnitureKind } from '../streetLife'
import { GRAPHICS } from '../store'

// ---------- model building: every model faces +x, sits on y = 0 ----------
type Part = THREE.BufferGeometry
const painted = (g: THREE.BufferGeometry, hex: number | string) => {
  const c = new THREE.Color(hex)
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g.index ? g.toNonIndexed() : g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number | string, ry = 0): Part => {
  const g = new THREE.BoxGeometry(w, h, d)
  if (ry) g.rotateY(ry)
  g.translate(x, y, z)
  return painted(g, hex)
}
const cyl = (r: number, h: number, x: number, y: number, z: number, hex: number | string, seg = 8, rTop = r): Part => {
  const g = new THREE.CylinderGeometry(rTop, r, h, seg, 1, false)
  g.translate(x, y, z)
  return painted(g, hex)
}
/** Ring in the plane facing `axis` ('x': ring faces ±x, i.e. lies in the y–z plane). */
const ring = (R: number, r: number, x: number, y: number, z: number, hex: number | string, axis: 'x' | 'z'): Part => {
  const g = new THREE.TorusGeometry(R, r, 4, 12)
  if (axis === 'x') g.rotateY(Math.PI / 2)
  g.translate(x, y, z)
  return painted(g, hex)
}
const merge = (parts: Part[]) => {
  const g = mergeGeometries(parts, false)!
  g.computeBoundingSphere()
  return g
}

const DARK = 0x2c2f33
const STEEL = 0x8d949b

function bench(x: number, z: number, len: number, ry = 0) {
  const c = Math.cos(ry)
  const s = Math.sin(ry)
  const at = (lx: number, lz: number): [number, number] => [x + lx * c + lz * s, z - lx * s + lz * c]
  const parts: Part[] = []
  for (const k of [0, 1, 2]) {
    const [px, pz] = at(-0.06 + k * 0.13, 0)
    parts.push(box(0.11, 0.04, len, px, 0.45, pz, 0xa0703f, ry))
  }
  const [bx, bz] = at(-0.2, 0)
  parts.push(box(0.04, 0.32, len, bx, 0.72, bz, 0xa0703f, ry))
  for (const e of [-1, 1]) {
    const [lx, lz] = at(0.02, e * (len / 2 - 0.12))
    parts.push(box(0.42, 0.45, 0.05, lx, 0.225, lz, DARK, ry))
  }
  return parts
}

const MODELS: Record<FurnitureKind, () => { solid: Part[]; glass?: Part[] }> = {
  // Toronto's grey multi-stream street bin: litter on one side, recycling on the other
  bin: () => ({
    solid: [
      box(0.55, 1.05, 1.1, 0, 0.525, 0, 0x3c4248),
      box(0.6, 0.06, 1.15, 0, 1.08, 0, 0x2a2e33),
      box(0.02, 0.18, 0.42, 0.28, 0.86, -0.27, 0x111111),
      box(0.02, 0.18, 0.42, 0.28, 0.86, 0.27, 0x111111),
      box(0.02, 0.07, 0.42, 0.28, 0.68, -0.27, 0x6b7076),
      box(0.02, 0.07, 0.42, 0.28, 0.68, 0.27, 0x2f6fa0),
    ],
  }),
  // open to the street (+x), glass back and sides, an ad panel, a bench inside
  shelter: () => ({
    solid: [
      box(1.6, 0.1, 3.9, 0, 2.45, 0, 0x3a3f45),
      ...[-1.85, 1.85].flatMap((z) => [box(0.07, 2.4, 0.07, -0.72, 1.2, z, DARK), box(0.07, 2.4, 0.07, 0.6, 1.2, z, DARK)]),
      box(0.08, 1.75, 1.2, -0.72, 1.1, 1.2, 0xe9e4d8),
      box(0.02, 1.5, 1.0, -0.67, 1.1, 1.2, 0x3a86ff),
      box(0.025, 0.55, 0.9, -0.655, 1.45, 1.2, 0xffd166),
      ...bench(-0.45, -0.4, 1.8),
    ],
    glass: [box(0.03, 2.0, 2.4, -0.72, 1.25, -0.6, 0xbcd4e6), box(1.2, 2.0, 0.03, -0.1, 1.25, -1.85, 0xbcd4e6), box(1.2, 2.0, 0.03, -0.1, 1.25, 1.85, 0xbcd4e6)],
  }),
  // the post-and-ring bike stand, parallel to the kerb
  ring: () => ({ solid: [cyl(0.035, 0.95, 0, 0.475, 0, STEEL, 5), ring(0.24, 0.022, 0, 0.74, 0, STEEL, 'x')] }),
  poster: () => ({
    solid: [
      cyl(0.42, 0.25, 0, 0.125, 0, 0x2f4a3a, 14),
      cyl(0.38, 2.15, 0, 1.33, 0, 0xe9e2cf, 14),
      cyl(0.385, 0.6, 0, 0.75, 0, 0xd64545, 14),
      cyl(0.385, 0.45, 0, 1.6, 0, 0x2f7fbf, 14),
      cyl(0.385, 0.35, 0, 2.1, 0, 0xf2c14e, 14),
      cyl(0.48, 0.14, 0, 2.47, 0, 0x2f4a3a, 14, 0.3),
    ],
  }),
  newsbox: () => ({
    solid: [
      box(0.5, 1.1, 1.7, 0, 0.55, 0, 0x2a2d31),
      box(0.02, 0.32, 0.46, 0.26, 0.82, -0.55, 0xf4f1ea),
      box(0.02, 0.32, 0.46, 0.26, 0.82, 0, 0xc0392b),
      box(0.02, 0.32, 0.46, 0.26, 0.82, 0.55, 0x2e86c1),
    ],
  }),
  bench: () => ({ solid: bench(0, 0, 1.8) }),
  // a dock rail along the kerb with bikes nosed in, and a pay kiosk at one end (no branding)
  bikeshare: () => {
    const parts: Part[] = [box(0.18, 0.2, 6.6, -0.5, 0.1, 0, 0x3d4248), box(0.45, 1.65, 0.55, -0.5, 0.82, 3.0, 0x3d4248), box(0.02, 0.5, 0.4, -0.27, 1.25, 3.0, 0x9fc4e6)]
    for (let k = 0; k < 6; k++) {
      const z = -2.7 + k * 1.0
      parts.push(
        box(0.1, 0.55, 0.12, -0.45, 0.4, z, 0x3d4248),
        ring(0.33, 0.03, -0.25, 0.35, z, 0x222222, 'z'),
        ring(0.33, 0.03, 0.75, 0.35, z, 0x222222, 'z'),
        box(1.0, 0.05, 0.05, 0.25, 0.62, z, 0xc9ced4),
        box(0.05, 0.5, 0.05, 0.2, 0.62, z, 0xc9ced4),
        box(0.22, 0.05, 0.1, 0.18, 0.9, z, 0x222222),
        box(0.05, 0.05, 0.5, 0.75, 0.98, z, 0x222222),
      )
    }
    return { solid: parts }
  },
  hydrant: () => ({
    solid: [
      cyl(0.15, 0.08, 0, 0.04, 0, 0x9c2a22, 10),
      cyl(0.12, 0.55, 0, 0.35, 0, 0xc0392b, 10),
      cyl(0.13, 0.12, 0, 0.66, 0, 0xd9c24a, 10, 0.06),
      box(0.3, 0.09, 0.09, 0, 0.45, 0, 0xd9c24a),
      box(0.09, 0.11, 0.09, 0.15, 0.42, 0, 0xd9c24a),
    ],
  }),
  // pole with a vehicle head facing across the street and a pedestrian head lower down
  signal: () => ({
    solid: [
      cyl(0.09, 4.2, 0, 2.1, 0, DARK, 8),
      box(0.3, 0.95, 0.34, 0.22, 3.45, 0, 0xe0b12e),
      box(0.04, 0.2, 0.2, 0.39, 3.75, 0, 0x5a1414),
      box(0.04, 0.2, 0.2, 0.39, 3.45, 0, 0x5a4614),
      box(0.04, 0.2, 0.2, 0.39, 3.15, 0, 0x3ee07a),
      box(0.26, 0.32, 0.3, 0.2, 2.55, 0, 0xe0b12e),
      box(0.03, 0.24, 0.22, 0.34, 2.55, 0, 0xf2f2f2),
    ],
  }),
  // café table with two chairs, set out in front of the shop
  patio: () => ({
    solid: [
      cyl(0.4, 0.04, 0, 0.74, 0, 0xe8e6e0, 14),
      cyl(0.03, 0.72, 0, 0.36, 0, DARK, 6),
      cyl(0.22, 0.03, 0, 0.015, 0, DARK, 10),
      ...[-0.65, 0.65].flatMap((z) => [box(0.42, 0.04, 0.42, 0, 0.45, z, 0x2f6a5a), box(0.42, 0.42, 0.04, 0, 0.67, z + Math.sign(z) * 0.2, 0x2f6a5a), box(0.04, 0.45, 0.04, 0.17, 0.225, z, DARK), box(0.04, 0.45, 0.04, -0.17, 0.225, z, DARK)]),
    ],
  }),
}

const SOLID = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.15 })
const GLASS = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.3, roughness: 0.1, metalness: 0.2, depthWrite: false })
const TALL: FurnitureKind[] = ['shelter', 'signal', 'poster', 'bikeshare']

function Kind({ kind, items }: { kind: FurnitureKind; items: Footprint[] }) {
  const model = useMemo(() => {
    const m = MODELS[kind]()
    return { solid: merge(m.solid), glass: m.glass ? merge(m.glass) : null }
  }, [kind])
  const solid = useRef<THREE.InstancedMesh>(null)
  const glass = useRef<THREE.InstancedMesh>(null)
  useEffect(() => {
    const o = new THREE.Object3D()
    for (const m of [solid.current, glass.current]) {
      if (!m) continue
      items.forEach((f, i) => {
        o.position.set(f.x!, f.y ?? 0, f.z!)
        o.rotation.set(0, -(f.heading ?? 0), 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      })
      m.instanceMatrix.needsUpdate = true
      m.computeBoundingSphere()
    }
  }, [items])
  const shadow = GRAPHICS === 'high' && TALL.includes(kind)
  return (
    <group>
      <instancedMesh ref={solid} args={[model.solid, SOLID, items.length]} castShadow={shadow} receiveShadow />
      {model.glass && <instancedMesh ref={glass} args={[model.glass, GLASS, items.length]} />}
    </group>
  )
}

export function Furniture() {
  const byKind = useMemo(() => {
    const m = new Map<FurnitureKind, Footprint[]>()
    for (const f of FURNITURE) {
      const k = f.prop as FurnitureKind
      m.set(k, [...(m.get(k) ?? []), f])
    }
    return [...m.entries()]
  }, [])
  return (
    <group>
      {byKind.map(([k, items]) => (
        <Kind key={k} kind={k} items={items} />
      ))}
    </group>
  )
}
