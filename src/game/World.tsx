// Grey-box block: visible meshes (render immediately) and physics colliders (mount once Rapier loads).

import { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { BOUNDS, LEVEL, type Box } from './level'

export type Occluder = { mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; fade: number; target: number }
export const occluders: Occluder[] = []

const ROAD = new THREE.MeshStandardMaterial({ color: 0x5d6470, roughness: 0.95, flatShading: true })
const GROUND = new THREE.MeshStandardMaterial({ color: 0xe9edf1, roughness: 1, flatShading: true })
const SLAB = new THREE.MeshStandardMaterial({ color: 0xcfd5dc, roughness: 1, flatShading: true })
const COURT = new THREE.MeshStandardMaterial({ color: 0xb9a48f, roughness: 1, flatShading: true })
const PROP = new THREE.MeshStandardMaterial({ color: 0x8a919b, roughness: 0.9, flatShading: true })
const TRACK = new THREE.MeshStandardMaterial({ color: 0x3e444e, roughness: 0.6 })

function BuildingMesh({ b }: { b: Box }) {
  const ref = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => {
    const s = b.shade ?? 0.8
    return new THREE.MeshStandardMaterial({ color: new THREE.Color(s, s * 0.99, s * 0.97), roughness: 0.95, flatShading: true })
  }, [b.shade])
  useEffect(() => {
    const mesh = ref.current
    if (!mesh) return
    const o: Occluder = { mesh, mat, fade: 1, target: 1 }
    occluders.push(o)
    return () => {
      const i = occluders.indexOf(o)
      if (i >= 0) occluders.splice(i, 1)
    }
  }, [mat])
  return (
    <mesh ref={ref} position={[b.x, (b.y ?? 0) + b.h / 2, b.z]} material={mat} userData={{ building: b.id }}>
      <boxGeometry args={[b.hx * 2, b.h, b.hz * 2]} />
    </mesh>
  )
}

export function WorldVisuals() {
  const w = BOUNDS.maxX - BOUNDS.minX
  const d = BOUNDS.maxZ - BOUNDS.minZ
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} position={[0, -0.01, 0]} material={GROUND}>
        <planeGeometry args={[w + 400, d + 400]} />
      </mesh>
      {/* Queen St roadway and side street */}
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.005, 0]} material={ROAD}>
        <planeGeometry args={[w, 12]} />
      </mesh>
      <mesh rotation-x={-Math.PI / 2} position={[30, 0.004, -2]} material={ROAD}>
        <planeGeometry args={[8, d]} />
      </mesh>
      {/* streetcar tracks */}
      {[-2.6, -1.2, 1.2, 2.6].map((z) => (
        <mesh key={z} position={[0, 0.02, z]} material={TRACK}>
          <boxGeometry args={[w, 0.03, 0.12]} />
        </mesh>
      ))}
      {LEVEL.map((b) =>
        b.kind === 'building' ? (
          <BuildingMesh key={b.id} b={b} />
        ) : (
          <mesh
            key={b.id}
            position={[b.x, (b.y ?? 0) + b.h / 2, b.z]}
            material={b.kind === 'prop' ? PROP : b.id === 'court' ? COURT : SLAB}
          >
            <boxGeometry args={[b.hx * 2, b.h, b.hz * 2]} />
          </mesh>
        ),
      )}
    </group>
  )
}
