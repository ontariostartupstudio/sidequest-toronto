// Streetcar infrastructure: the overhead wire above every track, and a five-section low-floor streetcar waiting
// at the westbound Bathurst stop (red, black and white; no operator branding).

import { useMemo } from 'react'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { DATA, PROPS } from '../level'
import { GRAPHICS } from '../store'

const WIRE_Y = 5.7

function Wires() {
  const geo = useMemo(() => {
    const pos: number[] = []
    for (const t of DATA.tracks)
      for (let i = 1; i < t.length; i++) pos.push(t[i - 1][0], WIRE_Y, t[i - 1][1], t[i][0], WIRE_Y, t[i][1])
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    return g
  }, [])
  return (
    <lineSegments geometry={geo}>
      <lineBasicMaterial color={0x2a2d31} />
    </lineSegments>
  )
}

type Part = THREE.BufferGeometry
function part(g: THREE.BufferGeometry, hex: number, x: number, y: number, z: number, rz = 0): Part {
  if (rz) g.rotateZ(rz)
  g.translate(x, y, z)
  const c = new THREE.Color(hex)
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g.index ? g.toNonIndexed() : g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, rz = 0) =>
  part(new THREE.BoxGeometry(w, h, d), hex, x, y, z, rz)

const RED = 0xc8102e
const BLACK = 0x15191d
const GLASS = 0x22303b
const WHITE = 0xe9ecef
const GREY = 0x8c939a

/** Facing +x, 30.2 m long, 2.54 m wide, floor 0.36 m above the rail. */
function streetcarGeometry() {
  const L = 30.2
  const W = 2.54
  const parts: Part[] = [
    box(L - 1.2, 0.32, W - 0.16, 0, 0.26, 0, BLACK), // skirt over the bogies
    box(L - 1.2, 1.15, W, 0, 0.98, 0, RED),
    box(L - 1.4, 1.2, W + 0.02, 0, 2.15, 0, GLASS), // the long window band
    box(L - 1.2, 0.5, W, 0, 3.0, 0, WHITE),
    box(L - 2.4, 0.08, W - 0.4, 0, 3.29, 0, GREY),
  ]
  // the cabs: a red nose with a raked black windscreen at both ends
  for (const s of [1, -1]) {
    const x = s * (L / 2 - 0.45)
    parts.push(
      box(0.9, 1.35, W - 0.1, x, 1.0, 0, RED),
      box(0.9, 0.5, W - 0.1, x - s * 0.05, 3.0, 0, WHITE),
      box(0.12, 1.4, W - 0.3, x + s * 0.48, 2.2, 0, BLACK, s * 0.18),
      box(0.06, 0.18, 0.5, x + s * 0.48, 1.25, -0.8, 0xfff3c4), // headlights
      box(0.06, 0.18, 0.5, x + s * 0.48, 1.25, 0.8, 0xfff3c4),
      box(0.1, 0.32, 1.3, x + s * 0.32, 2.98, 0, BLACK), // destination sign
    )
  }
  // flexible joints between the five sections, and doors on both sides
  for (const x of [-9, -3, 3, 9]) parts.push(box(0.35, 3.0, W + 0.05, x, 1.75, 0, 0x30363c))
  for (const x of [-11.6, -6, 0, 6, 11.6])
    for (const z of [W / 2 + 0.012, -W / 2 - 0.012]) parts.push(box(1.3, 2.05, 0.02, x, 1.42, z, 0x3b444c))
  // roof equipment and the pantograph reaching up to the wire
  for (const x of [-12, -6, 6, 12]) parts.push(box(2.6, 0.35, 1.8, x, 3.42, 0, GREY))
  parts.push(box(1.4, 0.18, 1.0, 0, 3.4, 0, BLACK))
  const armL = 1.45
  parts.push(
    box(0.06, armL, 0.06, -0.35, 3.5 + armL / 2 * Math.cos(0.5), 0, BLACK, 0.5),
    box(0.06, armL, 0.06, -0.35 + Math.sin(0.5) * armL * 0.5 - 0.02, 3.5 + armL * Math.cos(0.5) + armL / 2 * Math.cos(0.5), 0, BLACK, -0.5),
    box(0.08, 0.06, 1.6, -0.35, WIRE_Y - 0.03, 0, GREY),
  )
  const g = mergeGeometries(parts, false)!
  g.computeBoundingSphere()
  return g
}

const BODY = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 })

function Streetcars() {
  const cars = useMemo(() => PROPS.filter((p) => p.prop === 'streetcar'), [])
  const geo = useMemo(streetcarGeometry, [])
  return (
    <group>
      {cars.map((c) => (
        <mesh key={c.id} geometry={geo} material={BODY} position={[c.x!, 0.02, c.z!]} rotation-y={-(c.heading ?? 0)} castShadow={GRAPHICS === 'high'} receiveShadow />
      ))}
    </group>
  )
}

export function Transit() {
  return (
    <group>
      <Wires />
      <Streetcars />
    </group>
  )
}
