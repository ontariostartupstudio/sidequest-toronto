// The raccoon of the Raccoon heist: a small low-poly figure with the clerk's lunch (a paper bag) in its mouth. Its
// movement and the mission's progress are in missions.ts (stepRaccoon); this draws it and steps it every frame.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { mission, raccoon, stepRaccoon } from '../missions'
import { player } from '../runtime'
import { settings, useStore } from '../store'

const FUR = new THREE.MeshStandardMaterial({ color: 0x7b7570, roughness: 0.95, flatShading: true })
const DARK = new THREE.MeshStandardMaterial({ color: 0x2b2826, roughness: 0.9, flatShading: true })
const PALE = new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.9, flatShading: true })
const BAG = new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 0.95 })

export function Raccoon() {
  const s = useStore(mission)
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const geo = useMemo(
    () => ({
      ball: new THREE.IcosahedronGeometry(1, 1),
      cone: new THREE.ConeGeometry(1, 1, 5),
      ring: new THREE.CylinderGeometry(1, 1, 1, 7),
      box: new THREE.BoxGeometry(1, 1, 1),
    }),
    [],
  )
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const street = player.level === 'street'
    stepRaccoon(dt, street ? player.pos.x : null, street ? player.pos.z : null)
    const g = group.current
    const b = body.current
    if (!g || !b) return
    g.position.set(raccoon.x, raccoon.y, raccoon.z)
    // faces where it runs: +x of the model is its nose
    g.rotation.y = -raccoon.heading
    const m = mission.get()
    const still = settings.get().reduceMotion
    const t = clock.elapsedTime
    if (m.running) b.position.y = still ? 0 : Math.abs(Math.sin(t * 16)) * 0.08
    else if (m.startled) b.position.y = still ? 0 : Math.abs(Math.sin(t * 22)) * 0.14
    else b.position.y = 0
    // cornered, it turns to face you
    if (m.stage === 'hold') g.rotation.y = -Math.atan2(player.pos.z - raccoon.z, player.pos.x - raccoon.x)
  })
  if (!s.stage || s.stage === 'done') return null
  return (
    <group ref={group}>
      <group ref={body}>
        {/* body, head, snout, mask, ears */}
        <mesh geometry={geo.ball} material={FUR} position={[0, 0.24, 0]} scale={[0.34, 0.2, 0.2]} castShadow />
        <mesh geometry={geo.ball} material={FUR} position={[0.34, 0.3, 0]} scale={[0.14, 0.13, 0.14]} castShadow />
        <mesh geometry={geo.ball} material={PALE} position={[0.47, 0.27, 0]} scale={[0.07, 0.06, 0.07]} />
        <mesh geometry={geo.box} material={DARK} position={[0.4, 0.32, 0]} scale={[0.1, 0.05, 0.26]} />
        <mesh geometry={geo.cone} material={FUR} position={[0.3, 0.45, 0.08]} scale={[0.05, 0.08, 0.05]} />
        <mesh geometry={geo.cone} material={FUR} position={[0.3, 0.45, -0.08]} scale={[0.05, 0.08, 0.05]} />
        {/* the lunch */}
        <mesh geometry={geo.box} material={BAG} position={[0.55, 0.22, 0]} scale={[0.12, 0.15, 0.1]} />
        {/* a ringed tail */}
        {[0, 1, 2, 3].map((k) => (
          <mesh
            key={k}
            geometry={geo.ring}
            material={k % 2 ? DARK : FUR}
            position={[-0.36 - k * 0.08, 0.27 + k * 0.025, 0]}
            rotation={[0, 0, Math.PI / 2 - 0.3]}
            scale={[0.06 - k * 0.006, 0.08, 0.06 - k * 0.006]}
          />
        ))}
        {/* legs */}
        {[
          [0.18, 0.08],
          [0.18, -0.08],
          [-0.18, 0.08],
          [-0.18, -0.08],
        ].map(([x, z], k) => (
          <mesh key={k} geometry={geo.box} material={DARK} position={[x, 0.07, z]} scale={[0.05, 0.14, 0.05]} />
        ))}
      </group>
    </group>
  )
}
