// Distance culling for the tiled city: anything wholly inside the fog is invisible anyway, so a tile whose nearest
// point is past the fog's far end isn't drawn at all. (The skyline isn't fogged and isn't registered here.)

import { useEffect } from 'react'
import { useFrame } from '@react-three/fiber'
import type * as THREE from 'three'

/** Where the fog becomes solid (App's scene fog far), plus a margin. */
export const FOG_FAR = 520
const CULL_DIST = FOG_FAR + 20

type Cullable = { obj: THREE.Object3D; x: number; z: number; r: number }
const cullables: Cullable[] = []

/** Register a mesh by its geometry's bounding sphere (world space; tiles are never moved). */
export function useDistanceCull(meshes: () => (THREE.Mesh | null)[], deps: unknown[]) {
  useEffect(() => {
    const added: Cullable[] = []
    for (const m of meshes()) {
      if (!m) continue
      const g = m.geometry
      if (!g.boundingSphere) g.computeBoundingSphere()
      const s = g.boundingSphere!
      const inst = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh) : null
      if (inst && !inst.boundingSphere) inst.computeBoundingSphere()
      const bs = inst?.boundingSphere ?? s
      const c = { obj: m, x: bs.center.x + m.position.x, z: bs.center.z + m.position.z, r: bs.radius }
      cullables.push(c)
      added.push(c)
    }
    return () => {
      for (const c of added) cullables.splice(cullables.indexOf(c), 1)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}

/** Mount once: shows or hides every registered tile by its distance from the camera. */
export function DistanceCull() {
  useFrame(({ camera }) => {
    const { x, z } = camera.position
    for (const c of cullables) c.obj.visible = Math.hypot(c.x - x, c.z - z) - c.r < CULL_DIST
  })
  return null
}
