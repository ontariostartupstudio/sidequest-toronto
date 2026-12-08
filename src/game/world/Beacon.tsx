// The pointer over what you're after: a bobbing arrow above the animal in a chase, or above the cat (or toque) up
// high in a flick mission, drawn through walls and cars so a small, dark animal at night is never lost. The HUD's
// edge pill (TargetPill in hud/Hud.tsx) points the way when it's off screen.

import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mission, targetOf } from '../missions'
import { player } from '../runtime'
import { settings, useStore } from '../store'

/** How far above the target the arrow's tip floats. */
export const BEACON_LIFT = 1.1
const AMBER = new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false, transparent: true, opacity: 0.95 })
const RING = new THREE.MeshBasicMaterial({ color: 0xffb020, depthTest: false, transparent: true, opacity: 0.55, side: THREE.DoubleSide })

export function Beacon() {
  const s = useStore(mission)
  const g = useRef<THREE.Group>(null)
  const ring = useRef<THREE.Mesh>(null)
  useFrame(({ clock, camera }) => {
    const t = targetOf()
    const grp = g.current
    if (!grp) return
    grp.visible = !!t && player.level === 'street'
    if (!t) return
    const bob = settings.get().reduceMotion ? 0 : Math.sin(clock.elapsedTime * 3.2) * 0.15
    grp.position.set(t.x, t.y, t.z)
    // the same size on screen from a block away as close up (never smaller than its own size)
    const k = Math.max(1, camera.position.distanceTo(grp.position) / 14)
    grp.scale.setScalar(k)
    ;(grp.children[0] as THREE.Object3D).position.y = BEACON_LIFT + 0.35 + bob
    grp.children[0].rotation.y = clock.elapsedTime * 1.4
    if (ring.current) {
      const k = 1 + ((clock.elapsedTime * 0.8) % 1) * 0.6
      ring.current.scale.set(k, k, k)
      RING.opacity = 0.55 * (1 - ((clock.elapsedTime * 0.8) % 1))
    }
  })
  if (!s.stage || !['chase', 'hold', 'coax'].includes(s.stage)) return null
  return (
    <group ref={g} visible={false}>
      {/* the arrow, tip down */}
      <mesh material={AMBER} rotation={[Math.PI, 0, 0]} renderOrder={1000}>
        <coneGeometry args={[0.32, 0.7, 4]} />
      </mesh>
      {/* a ring pulsing out round it, so it reads from far off */}
      <mesh ref={ring} material={RING} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} renderOrder={999}>
        <ringGeometry args={[0.55, 0.75, 24]} />
      </mesh>
    </group>
  )
}
