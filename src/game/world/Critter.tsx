// The animal being chased: the raccoon with the clerk's lunch (a paper bag) in its mouth, the squirrel with a
// tourist's bagel, the puppy trailing its leash, or a Canada goose with its neck out. Low-poly figures, +x is the nose. Their movement and the
// mission's progress are in missions.ts (stepChase, routes in chases.ts); this draws the one being chased, steps it
// every frame, and draws the squirrel's trees on the Osgoode Hall lawn.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { SQUIRREL_TREES, type Animal } from '../chases'
import { critter, mission, missionById, stepChase } from '../missions'
import { player } from '../runtime'
import { settings, useStore } from '../store'

const FUR = new THREE.MeshStandardMaterial({ color: 0x7b7570, roughness: 0.95, flatShading: true })
const DARK = new THREE.MeshStandardMaterial({ color: 0x2b2826, roughness: 0.9, flatShading: true })
const PALE = new THREE.MeshStandardMaterial({ color: 0xd8d2c8, roughness: 0.9, flatShading: true })
const BAG = new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 0.95 })
const SQ = new THREE.MeshStandardMaterial({ color: 0x8a6a4e, roughness: 0.95, flatShading: true })
const SQ_PALE = new THREE.MeshStandardMaterial({ color: 0xd8c4a8, roughness: 0.95, flatShading: true })
const BAGEL = new THREE.MeshStandardMaterial({ color: 0xc98f4a, roughness: 0.9, flatShading: true })
const PUP = new THREE.MeshStandardMaterial({ color: 0xc58b4e, roughness: 0.9, flatShading: true })
const PUP_DARK = new THREE.MeshStandardMaterial({ color: 0x6b4426, roughness: 0.9, flatShading: true })
const LEASH = new THREE.MeshStandardMaterial({ color: 0xc42539, roughness: 0.7 })
const GOOSE_BODY = new THREE.MeshStandardMaterial({ color: 0x8a7e6e, roughness: 0.95, flatShading: true })
const GOOSE_BLACK = new THREE.MeshStandardMaterial({ color: 0x1c1b1a, roughness: 0.9, flatShading: true })
const GOOSE_WHITE = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.9, flatShading: true })
const BARK = new THREE.MeshStandardMaterial({ color: 0x5a4030, roughness: 1, flatShading: true })
const LEAVES = new THREE.MeshStandardMaterial({ color: 0x4f7a3c, roughness: 1, flatShading: true })

export function Critter() {
  return (
    <>
      <Chased />
      <LawnTrees />
    </>
  )
}

/** Three trees on the Osgoode Hall lawn, where the squirrel runs (the lawn's own trees aren't in the open data). */
function LawnTrees() {
  return (
    <>
      {SQUIRREL_TREES.map((t, i) => (
        <group key={i} position={[t.x, 0, t.z]}>
          <mesh material={BARK} position={[0, 2, 0]} castShadow>
            <cylinderGeometry args={[0.18, 0.26, 4, 7]} />
          </mesh>
          <mesh material={LEAVES} position={[0, 5.2, 0]} castShadow>
            <icosahedronGeometry args={[2.2, 1]} />
          </mesh>
        </group>
      ))}
    </>
  )
}

function Chased() {
  const s = useStore(mission)
  const animal: Animal = missionById(s.id)?.chase?.animal ?? 'raccoon'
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
    stepChase(dt, street ? player.pos.x : null, street ? player.pos.z : null, player.speed < 0.3 && !player.walk)
    const g = group.current
    const b = body.current
    if (!g || !b) return
    g.position.set(critter.x, critter.y, critter.z)
    // faces where it runs: +x of the model is its nose
    g.rotation.y = -critter.heading
    const m = mission.get()
    const still = settings.get().reduceMotion
    const t = clock.elapsedTime
    if (m.running) b.position.y = still ? 0 : Math.abs(Math.sin(t * 16)) * 0.08
    else if (m.startled) b.position.y = still ? 0 : Math.abs(Math.sin(t * 22)) * 0.14
    else b.position.y = 0
    // cornered, it turns to face you
    if (m.stage === 'hold') g.rotation.y = -Math.atan2(player.pos.z - critter.z, player.pos.x - critter.x)
  })
  if (!s.stage || (s.stage !== 'chase' && s.stage !== 'hold')) return null
  if (animal === 'squirrel')
    return (
      <group ref={group}>
        <group ref={body} scale={0.8}>
          <mesh geometry={geo.ball} material={SQ} position={[0, 0.16, 0]} scale={[0.16, 0.12, 0.11]} castShadow />
          <mesh geometry={geo.ball} material={SQ} position={[0.17, 0.24, 0]} scale={[0.08, 0.08, 0.08]} />
          <mesh geometry={geo.ball} material={SQ_PALE} position={[0.05, 0.12, 0]} scale={[0.09, 0.07, 0.08]} />
          <mesh geometry={geo.cone} material={SQ} position={[0.17, 0.33, 0.04]} scale={[0.025, 0.05, 0.025]} />
          <mesh geometry={geo.cone} material={SQ} position={[0.17, 0.33, -0.04]} scale={[0.025, 0.05, 0.025]} />
          {/* the big tail, curled up over its back */}
          <mesh geometry={geo.ball} material={SQ} position={[-0.17, 0.3, 0]} scale={[0.09, 0.2, 0.09]} rotation={[0, 0, -0.35]} castShadow />
          {/* the bagel */}
          <mesh material={BAGEL} position={[0.27, 0.22, 0]} rotation={[0, Math.PI / 2, 0]}>
            <torusGeometry args={[0.05, 0.025, 6, 10]} />
          </mesh>
        </group>
      </group>
    )
  if (animal === 'goose')
    return (
      <group ref={group}>
        <group ref={body}>
          {/* body, pale belly and tail, the long black neck, the head with its white chinstrap, the beak */}
          <mesh geometry={geo.ball} material={GOOSE_BODY} position={[0, 0.42, 0]} scale={[0.36, 0.2, 0.2]} castShadow />
          <mesh geometry={geo.ball} material={GOOSE_WHITE} position={[0.02, 0.32, 0]} scale={[0.26, 0.1, 0.15]} />
          <mesh geometry={geo.cone} material={GOOSE_BLACK} position={[-0.38, 0.47, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.08, 0.14, 0.08]} />
          <mesh geometry={geo.ring} material={GOOSE_BLACK} position={[0.32, 0.7, 0]} rotation={[0, 0, -0.35]} scale={[0.045, 0.42, 0.045]} castShadow />
          <mesh geometry={geo.ball} material={GOOSE_BLACK} position={[0.42, 0.92, 0]} scale={[0.09, 0.07, 0.07]} />
          <mesh geometry={geo.box} material={GOOSE_WHITE} position={[0.41, 0.89, 0]} scale={[0.05, 0.05, 0.145]} />
          <mesh geometry={geo.cone} material={GOOSE_BLACK} position={[0.53, 0.91, 0]} rotation={[0, 0, -Math.PI / 2]} scale={[0.035, 0.08, 0.035]} />
          {/* legs */}
          {[0.07, -0.07].map((z) => (
            <mesh key={z} geometry={geo.box} material={GOOSE_BLACK} position={[0, 0.12, z]} scale={[0.035, 0.24, 0.035]} />
          ))}
        </group>
      </group>
    )
  if (animal === 'dog')
    return (
      <group ref={group}>
        <group ref={body}>
          <mesh geometry={geo.ball} material={PUP} position={[0, 0.34, 0]} scale={[0.32, 0.17, 0.15]} castShadow />
          <mesh geometry={geo.ball} material={PUP} position={[0.32, 0.48, 0]} scale={[0.13, 0.12, 0.12]} castShadow />
          <mesh geometry={geo.box} material={PUP_DARK} position={[0.44, 0.45, 0]} scale={[0.1, 0.07, 0.09]} />
          <mesh geometry={geo.ball} material={PUP_DARK} position={[0.3, 0.5, 0.11]} scale={[0.06, 0.1, 0.03]} />
          <mesh geometry={geo.ball} material={PUP_DARK} position={[0.3, 0.5, -0.11]} scale={[0.06, 0.1, 0.03]} />
          <mesh geometry={geo.box} material={PUP} position={[-0.34, 0.46, 0]} scale={[0.14, 0.04, 0.04]} rotation={[0, 0, 0.7]} />
          {/* the loose leash, trailing */}
          <mesh geometry={geo.box} material={LEASH} position={[-0.05, 0.16, 0]} scale={[0.7, 0.02, 0.02]} rotation={[0, 0, 0.5]} />
          {[
            [0.2, 0.09],
            [0.2, -0.09],
            [-0.2, 0.09],
            [-0.2, -0.09],
          ].map(([x, z], k) => (
            <mesh key={k} geometry={geo.box} material={PUP_DARK} position={[x, 0.11, z]} scale={[0.06, 0.22, 0.06]} />
          ))}
        </group>
      </group>
    )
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
