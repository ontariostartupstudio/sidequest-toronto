// Delivery and Find it missions in the world: steps them every frame (errand.ts), and draws the people waiting for
// what you carry, the parcel in your hands, the lost thing on the ground (glinting once you're close; the PATH's
// pigeon pacing about), and the ring around you that beats faster the warmer you get.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { canPick, heatAt, stepDelivery } from '../errand'
import { completeMission, mission, missionById, stopsOf, type MissionState } from '../missions'
import { cam, LEVEL_Y, player, PLAYER_HALF_HEIGHT, PLAYER_RADIUS } from '../runtime'
import { settings, ui, useStore } from '../store'
import { lookFrom } from './Figure'
import { Pigeon } from './Pigeons'
import { Waiter } from './Guide'

export function Errand() {
  const s = useStore(mission)
  const def = missionById(s.id)
  const playing = s.stage === 'deliver' || s.stage === 'find'
  if (!def || !playing) return <Stepper />
  return (
    <>
      <Stepper />
      <Recipients id={def.id} />
      {s.carrying && <Held color={(def.delivery ?? def.find)!.color} />}
      {s.stage === 'find' && def.find && <Lost />}
    </>
  )
}

/** Moves the mission on: hand-overs and the countdown while delivering, the meter while looking. */
function Stepper() {
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = mission.get()
    const def = missionById(s.id)
    if (!def) return
    const p = { level: player.level, x: player.pos.x, z: player.pos.z }
    let patch: Partial<MissionState> | null = null
    if (s.stage === 'deliver') {
      const v = stepDelivery(stopsOf(def), dt, p)
      patch = { handed: v.handed, left: v.left, late: v.late }
      if (v.allDone) {
        mission.set(patch)
        completeMission()
        return
      }
    } else if (s.stage === 'find' && def.find) {
      patch = { heat: heatAt(def.find.at, p), near: canPick(def.find.at, p) }
    }
    // only tell the HUD when something it shows changed (not every frame)
    const cur = s as Record<string, unknown>
    if (patch && Object.entries(patch).some(([k, v]) => cur[k] !== v)) mission.set(patch)
  })
  return null
}

/** The people waiting for what you carry (on a Find it, its owner back at the marker). */
function Recipients({ id }: { id: string }) {
  const def = missionById(id)!
  const { level } = useStore(ui)
  const stops = useMemo(() => stopsOf(def).map((s) => ({ ...s, look: lookFrom(s.outfit) })), [def])
  return (
    <>
      {stops.map((s, i) => (s.level === level ? <Waiter key={i} x={s.x} z={s.z} y={LEVEL_Y[s.level]} look={s.look} /> : null))}
    </>
  )
}

/** What you carry, held in front of you (the character faces -z). */
function Held({ color }: { color: number }) {
  const group = useRef<THREE.Group>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true }), [color])
  useFrame(() => {
    const g = group.current
    if (!g) return
    g.position.set(player.pos.x, player.pos.y - (PLAYER_HALF_HEIGHT + PLAYER_RADIUS), player.pos.z)
    g.rotation.y = player.facing
    g.visible = cam.dist > 0.9
  })
  return (
    <group ref={group}>
      <mesh position={[0, 1.0, -0.36]} material={mat} castShadow>
        <boxGeometry args={[0.28, 0.22, 0.2]} />
      </mesh>
    </group>
  )
}

/** Within this many metres of the lost thing it glints. */
const GLINT_AT = 8
/** The ring's beat at each step of the meter, Cold to Hot (seconds). */
const BEAT = [2.4, 1.8, 1.2, 0.8, 0.45]
const GLINT = new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, depthWrite: false })
const RING = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false, side: THREE.DoubleSide })

/** The lost thing on the ground, its glint, and the beating ring around you. */
function Lost() {
  const def = missionById(mission.get().id)!.find!
  const item = useRef<THREE.Group>(null)
  const glint = useRef<THREE.Mesh>(null)
  const ring = useRef<THREE.Mesh>(null)
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.8, flatShading: true }), [def.color])
  useFrame(({ clock }) => {
    const t = clock.elapsedTime
    const still = settings.get().reduceMotion
    const here = player.level === def.at.level
    const d = Math.hypot(player.pos.x - def.at.x, player.pos.z - def.at.z)
    if (item.current) item.current.visible = here
    if (glint.current) {
      glint.current.visible = here && d < GLINT_AT
      glint.current.rotation.y = still ? 0.6 : t * 2
      glint.current.position.y = (def.look === 'pigeon' ? 0.95 : 0.45) + (still ? 0 : Math.sin(t * 3) * 0.06)
      GLINT.opacity = 0.6 + (still ? 0.3 : Math.abs(Math.sin(t * 4)) * 0.4)
    }
    const r = ring.current
    if (r) {
      const heat = mission.get().heat ?? 0
      r.position.set(player.pos.x, player.pos.y - (PLAYER_HALF_HEIGHT + PLAYER_RADIUS) + 0.05, player.pos.z)
      // a ring that swells and fades on each beat; with Reduce motion, a still ring that's brighter the warmer it is
      const k = still ? 0.5 : (t % BEAT[heat]) / BEAT[heat]
      r.scale.setScalar(0.8 + k * 1.6)
      RING.opacity = still ? 0.25 + heat * 0.15 : (1 - k) * (0.35 + heat * 0.12)
    }
  })
  return (
    <>
      <group ref={item} position={[def.at.x, LEVEL_Y[def.at.level], def.at.z]}>
        {def.look === 'pigeon' ? (
          <Pigeon />
        ) : (
          <mesh position={[0, 0.05, 0]} material={mat} rotation-y={0.5}>
            <boxGeometry args={[0.24, 0.08, 0.16]} />
          </mesh>
        )}
        <mesh ref={glint} material={GLINT}>
          <octahedronGeometry args={[0.22, 0]} />
        </mesh>
      </group>
      <mesh ref={ring} material={RING} rotation-x={-Math.PI / 2} renderOrder={2}>
        <ringGeometry args={[0.9, 1.05, 32]} />
      </mesh>
    </>
  )
}
