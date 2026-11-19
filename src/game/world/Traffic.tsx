// Ambient traffic on screen: cars, taxis, buses, cyclists and streetcars driven by the simulation in traffic.ts.
// One instanced mesh per vehicle part (a few draw calls for all of them); streetcars are drawn one by one so each can
// carry its own destination sign.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { BOUNDS, DATA, ROADS } from '../level'
import { player } from '../runtime'
import { GRAPHICS } from '../store'
import { STREET_LIFE } from '../streetLife'
import { Traffic, type Vehicle, type VehicleType } from '../traffic'
import { CAR_BODY, CAR_COLORS, CAR_GLASS, TYRE, cabinGeometry, carBodyGeometry, wheelsGeometry } from './Street'
import { streetcarGeometry } from './Transit'

const COUNTS: Record<'high' | 'low', Partial<Record<VehicleType, number>>> = {
  high: { car: 40, taxi: 10, bus: 3, bike: 10, streetcar: 6 },
  low: { car: 16, taxi: 4, bus: 2, bike: 4, streetcar: 4 },
}

/** The one simulation (physics reads it too, to keep the player out of moving vehicles). */
export const traffic = new Traffic({
  roads: ROADS,
  tracks: DATA.tracks,
  signals: STREET_LIFE.furniture.filter((f) => f.k === 'signal').map((f) => [f.x, f.z]),
  region: { minX: BOUNDS.minX - 300, maxX: BOUNDS.maxX + 300, minZ: BOUNDS.minZ - 150, maxZ: BOUNDS.maxZ + 150 },
  counts: COUNTS[GRAPHICS],
})
// dev builds only: the simulation, for poking at in the console
if (import.meta.env.DEV) (window as unknown as { __traffic: Traffic }).__traffic = traffic

// ---------- models (facing +x, on the ground) ----------
type Part = THREE.BufferGeometry
const painted = (g: THREE.BufferGeometry, hex: number) => {
  const c = new THREE.Color(hex)
  const n = g.attributes.position.count
  const col = new Float32Array(n * 3)
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3)
  g.setAttribute('color', new THREE.BufferAttribute(col, 3))
  return g.index ? g.toNonIndexed() : g
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number): Part => {
  const g = new THREE.BoxGeometry(w, h, d)
  g.translate(x, y, z)
  return painted(g, hex)
}

/** A city bus: white with a red band and black windows (no operator branding). */
function busGeometry() {
  const parts: Part[] = [
    box(12, 0.5, 2.5, 0, 0.55, 0, 0x1f2226),
    box(12, 1.0, 2.55, 0, 1.25, 0, 0xc8102e),
    box(11.8, 1.1, 2.57, 0, 2.3, 0, 0x1d252d),
    box(12, 0.35, 2.55, 0, 3.02, 0, 0xeeeeee),
    box(6, 0.3, 1.6, -1.5, 3.32, 0, 0xcfd3d8),
    box(0.1, 0.3, 1.6, 6.02, 2.9, 0, 0x111111),
  ]
  for (const x of [-3.8, 4.2])
    for (const z of [-1.15, 1.15]) {
      const w = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 10)
      w.rotateX(Math.PI / 2)
      w.translate(x, 0.5, z)
      parts.push(painted(w, 0x1c1d20))
    }
  return mergeGeometries(parts)!
}

/** A cyclist on a bike, leaning nowhere in particular. */
function bikeGeometry() {
  const parts: Part[] = []
  for (const x of [-0.55, 0.55]) {
    const w = new THREE.TorusGeometry(0.33, 0.03, 4, 12)
    w.translate(x, 0.35, 0)
    parts.push(painted(w, 0x222222))
  }
  parts.push(
    box(1.1, 0.05, 0.05, 0, 0.62, 0, 0x2e86c1),
    box(0.06, 0.45, 0.06, -0.12, 0.62, 0, 0x2e86c1),
    box(0.32, 0.6, 0.34, -0.12, 1.22, 0, 0x34495e), // rider's torso
    box(0.22, 0.24, 0.22, -0.02, 1.62, 0, 0xd8a47f), // head
    box(0.12, 0.5, 0.12, -0.05, 0.75, 0.12, 0x2c3e50),
    box(0.12, 0.5, 0.12, -0.05, 0.75, -0.12, 0x2c3e50),
  )
  return mergeGeometries(parts)!
}

/** The TAXI roof light, drawn with the cars. */
function taxiSignGeometry() {
  const g = new THREE.BoxGeometry(0.6, 0.22, 0.32)
  g.translate(-0.25, 1.7, 0)
  return g
}

const VC = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2 })
const TAXI_PAINT = 0xf2b51e
const TAXI_SIGN = new THREE.MeshStandardMaterial({ color: 0xfff4c8, emissive: 0xffe08a, emissiveIntensity: 0.4 })

/** Instanced meshes for every vehicle of some types, updated each frame from the simulation. */
function Fleet({ types, parts }: { types: VehicleType[]; parts: { geo: THREE.BufferGeometry; mat: THREE.Material; tint?: boolean }[] }) {
  const list = useMemo(() => traffic.vehicles.filter((v) => types.includes(v.type)), [types])
  const refs = useRef<(THREE.InstancedMesh | null)[]>([])
  const o = useMemo(() => new THREE.Object3D(), [])
  const hidden = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), [])
  useEffect(() => {
    const c = new THREE.Color()
    parts.forEach((p, k) => {
      const m = refs.current[k]
      if (!m || !p.tint) return
      list.forEach((v, i) => m.setColorAt(i, c.setHex(v.type === 'taxi' ? TAXI_PAINT : CAR_COLORS[v.tint % CAR_COLORS.length])))
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    })
  }, [list, parts])
  useFrame(() => {
    list.forEach((v, i) => {
      for (const m of refs.current) {
        if (!m) continue
        if (!v.active) {
          m.setMatrixAt(i, hidden)
          continue
        }
        o.position.set(v.x, 0, v.z)
        o.rotation.set(0, -v.heading, 0)
        o.updateMatrix()
        m.setMatrixAt(i, o.matrix)
      }
    })
    for (const m of refs.current) if (m) m.instanceMatrix.needsUpdate = true
  })
  return (
    <group>
      {parts.map((p, k) => (
        <instancedMesh
          key={k}
          ref={(m) => {
            refs.current[k] = m
          }}
          args={[p.geo, p.mat, list.length]}
          castShadow={GRAPHICS === 'high'}
          frustumCulled={false}
        />
      ))}
    </group>
  )
}

/** Destination sign texture per sign text, cached. */
const signTex = new Map<string, THREE.Texture>()
function signTexture(text: string) {
  let t = signTex.get(text)
  if (!t) {
    const c = document.createElement('canvas')
    c.width = 256
    c.height = 48
    const g = c.getContext('2d')!
    g.fillStyle = '#111'
    g.fillRect(0, 0, 256, 48)
    g.fillStyle = '#ffb000'
    g.font = 'bold 30px "Helvetica Neue", Arial, sans-serif'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, 128, 26, 240)
    t = new THREE.CanvasTexture(c)
    t.colorSpace = THREE.SRGBColorSpace
    signTex.set(text, t)
  }
  return t
}

function Streetcar({ v, geo }: { v: Vehicle; geo: THREE.BufferGeometry }) {
  const group = useRef<THREE.Group>(null)
  const sign = useMemo(() => new THREE.MeshBasicMaterial({ map: signTexture(v.sign ?? v.route ?? ''), toneMapped: false }), [v])
  const shown = useRef('')
  useFrame(() => {
    const g = group.current
    if (!g) return
    g.visible = v.active
    if (!v.active) return
    g.position.set(v.x, 0.02, v.z)
    g.rotation.set(0, -v.heading, 0)
    if (v.sign && v.sign !== shown.current) {
      shown.current = v.sign
      sign.map = signTexture(v.sign)
      sign.needsUpdate = true
    }
  })
  return (
    <group ref={group}>
      <mesh geometry={geo} material={VC} castShadow={GRAPHICS === 'high'} receiveShadow />
      {[1, -1].map((s) => (
        <mesh key={s} position={[s * 15.12, 2.98, 0]} rotation-y={s > 0 ? Math.PI / 2 : -Math.PI / 2} material={sign}>
          <planeGeometry args={[1.25, 0.26]} />
        </mesh>
      ))}
    </group>
  )
}

export function TrafficVisuals() {
  const geos = useMemo(
    () => ({ body: carBodyGeometry(), cabin: cabinGeometry(), wheels: wheelsGeometry(), bus: busGeometry(), bike: bikeGeometry(), car: streetcarGeometry(), roof: taxiSignGeometry() }),
    [],
  )
  const cars = useMemo(
    () => [
      { geo: geos.body, mat: CAR_BODY, tint: true },
      { geo: geos.cabin, mat: CAR_GLASS },
      { geo: geos.wheels, mat: TYRE },
    ],
    [geos],
  )
  const roof = useMemo(() => [{ geo: geos.roof, mat: TAXI_SIGN }], [geos])
  const bus = useMemo(() => [{ geo: geos.bus, mat: VC }], [geos])
  const bike = useMemo(() => [{ geo: geos.bike, mat: VC }], [geos])
  const streetcars = useMemo(() => traffic.vehicles.filter((v) => v.type === 'streetcar'), [])
  // vehicles stop for the player only when they're actually on the street (not aboard something, not underground)
  useFrame((_, dt) => traffic.update(Math.min(dt, 0.1), player.pos, undefined, (!!player.ride && player.ride.kind !== 'bike') || player.level !== 'street'))
  return (
    <group>
      <Fleet types={CAR_TYPES} parts={cars} />
      <Fleet types={TAXI} parts={roof} />
      <Fleet types={BUS} parts={bus} />
      <Fleet types={BIKE} parts={bike} />
      {streetcars.map((v, i) => (
        <Streetcar key={i} v={v} geo={geos.car} />
      ))}
    </group>
  )
}
const CAR_TYPES: VehicleType[] = ['car', 'taxi']
const TAXI: VehicleType[] = ['taxi']
const BUS: VehicleType[] = ['bus']
const BIKE: VehicleType[] = ['bike']
