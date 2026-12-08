// Feed the pigeons on Nathan Phillips Square (rules in chores.ts, mission state in missions.ts): the flock on the
// bench, the crumbs you toss and where they land, and the senior waiting beside the bench, who sits down once it has
// been clear long enough. Steps the flock and the "close enough to toss" flag every frame.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CALM_SECONDS, FEED_REACH, PILE_BITES, stepFlock } from '../chores'
import { completeMission, crumbToss, flock, mission, missionById, type MissionState } from '../missions'
import { player, PLAYER_HALF_HEIGHT, PLAYER_RADIUS } from '../runtime'
import { settings, useStore } from '../store'
import { lookFrom, Person } from './Figure'

const GREY = new THREE.MeshStandardMaterial({ color: 0x8d929c, roughness: 0.9, flatShading: true })
const DARK = new THREE.MeshStandardMaterial({ color: 0x4b5160, roughness: 0.9, flatShading: true })
const NECK = new THREE.MeshStandardMaterial({ color: 0x5f7f78, roughness: 0.6, metalness: 0.2, flatShading: true })
const CRUMB = new THREE.MeshStandardMaterial({ color: 0xe0c48c, roughness: 0.95, flatShading: true })
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0)
/** Crumbs drawn per handful. */
const SPECKS = 7
/** Drawn a little larger than life, so a flock reads from the street camera. */
const S = 1.5

export function Pigeons() {
  const s = useStore(mission)
  const def = missionById(s.id)
  if (!def?.pigeons || (s.stage !== 'feed' && s.stage !== 'done')) return null
  return (
    <>
      <Flock />
      <Senior />
    </>
  )
}

/** The pigeons and the crumbs: one instanced mesh for each body part, one for the crumbs. */
function Flock() {
  const def = missionById(mission.get().id)!.pigeons!
  const body = useRef<THREE.InstancedMesh>(null)
  const head = useRef<THREE.InstancedMesh>(null)
  const neck = useRef<THREE.InstancedMesh>(null)
  const crumbs = useRef<THREE.InstancedMesh>(null)
  const inAir = useRef<THREE.Mesh>(null)
  const geo = useMemo(() => ({ ball: new THREE.IcosahedronGeometry(1, 1), speck: new THREE.BoxGeometry(0.11, 0.04, 0.09) }), [])
  const done = useRef(0)
  const moved = useRef(false)
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = mission.get()
    const fl = flock.now
    if (!fl) return
    const still = settings.get().reduceMotion
    // once it's done the senior has the bench: the flock settles on the paving a few metres out instead, and keeps
    // pecking at what's left (stepped, but no longer counted)
    if (s.stage === 'done') {
      if (!moved.current) {
        moved.current = true
        const out = { x: Math.cos(def.bench.heading) * 3.5, z: Math.sin(def.bench.heading) * 3.5 }
        for (const b of fl.birds) b.home = { x: b.home.x + out.x, z: b.home.z + out.z }
      }
      stepFlock(fl, def, dt)
    }
    if (s.stage === 'feed') {
      const calm = stepFlock(fl, def, dt)
      const near = player.level === 'street' && Math.hypot(player.pos.x - def.bench.x, player.pos.z - def.bench.z) < FEED_REACH
      const patch: Partial<MissionState> = { near, calm: Math.min(CALM_SECONDS, Math.floor(fl.calm)) }
      const cur = s as Record<string, unknown>
      if (Object.entries(patch).some(([k, v]) => cur[k] !== v)) mission.set(patch)
      if (calm) {
        // a moment for the senior to sit, then the done card
        done.current += dt
        if (done.current > 0.6) {
          done.current = 0
          completeMission()
        }
      } else done.current = 0
    }
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const up = new THREE.Vector3(0, 1, 0)
    const t = clock.elapsedTime
    const { bench } = def
    const bx = Math.cos(bench.heading)
    const bz = Math.sin(bench.heading)
    fl.birds.forEach((b, i) => {
      // up on the seat when it's over the bench
      const front = (b.x - bench.x) * bx + (b.z - bench.z) * bz
      const along = -(b.x - bench.x) * bz + (b.z - bench.z) * bx
      const seat = Math.abs(front) < 0.3 && Math.abs(along) < 0.9 ? 0.46 : 0
      // a pigeon's bob as it walks, a peck when it eats, wings out (wider) when it flies
      const bob = seat + (still ? 0 : b.flying ? 0.5 + Math.sin(t * 9 + i) * 0.1 : Math.abs(Math.sin(t * 7 + i * 1.7)) * 0.03)
      const peck = !still && b.peck > 0 && !b.flying ? Math.max(0, Math.sin((b.peck / 0.7) * Math.PI)) * 0.08 : 0
      q.setFromAxisAngle(up, -b.heading)
      const wide = b.flying ? 1.6 : 1
      m.compose(new THREE.Vector3(b.x, 0.14 * S + bob, b.z), q, new THREE.Vector3(0.17 * S, 0.11 * S, 0.1 * S * wide))
      body.current?.setMatrixAt(i, m)
      const fx = Math.cos(b.heading)
      const fz = Math.sin(b.heading)
      m.compose(new THREE.Vector3(b.x + fx * (0.15 * S + peck), 0.26 * S + bob - peck * 1.4, b.z + fz * (0.15 * S + peck)), q, new THREE.Vector3(0.065 * S, 0.065 * S, 0.065 * S))
      head.current?.setMatrixAt(i, m)
      m.compose(new THREE.Vector3(b.x + fx * 0.1 * S, 0.2 * S + bob - peck * 0.7, b.z + fz * 0.1 * S), q, new THREE.Vector3(0.07 * S, 0.06 * S, 0.07 * S))
      neck.current?.setMatrixAt(i, m)
    })
    for (const im of [body.current, head.current, neck.current]) if (im) im.instanceMatrix.needsUpdate = true
    // each handful a scatter of specks, fewer as they're eaten
    const cm = crumbs.current
    if (cm) {
      for (let k = 0; k < 4 * SPECKS; k++) {
        const c = fl.crumbs[Math.floor(k / SPECKS)]
        const n = k % SPECKS
        if (!c || n >= Math.ceil((c.bites / PILE_BITES) * SPECKS)) {
          cm.setMatrixAt(k, HIDE)
          continue
        }
        const a = n * 2.4
        const r = 0.1 + (n % 3) * 0.14
        m.makeRotationY(a).setPosition(c.x + Math.cos(a) * r, 0.02, c.z + Math.sin(a) * r)
        cm.setMatrixAt(k, m)
      }
      cm.instanceMatrix.needsUpdate = true
    }
    // the handful in the air: from your hands to where it lands, in an arc
    const air = inAir.current
    if (air) {
      const k = (performance.now() - crumbToss.at) / 600
      air.visible = crumbToss.at > 0 && k >= 0 && k <= 1
      if (air.visible) {
        const y0 = player.pos.y - (PLAYER_HALF_HEIGHT + PLAYER_RADIUS) + 1.3
        air.position.set(
          crumbToss.from.x + (crumbToss.to.x - crumbToss.from.x) * k,
          y0 * (1 - k) + Math.sin(k * Math.PI) * 1.6,
          crumbToss.from.z + (crumbToss.to.z - crumbToss.from.z) * k,
        )
      }
    }
  })
  const n = def.birds
  return (
    <>
      <instancedMesh ref={body} args={[geo.ball, GREY, n]} castShadow frustumCulled={false} />
      <instancedMesh ref={neck} args={[geo.ball, NECK, n]} frustumCulled={false} />
      <instancedMesh ref={head} args={[geo.ball, DARK, n]} frustumCulled={false} />
      <instancedMesh ref={crumbs} args={[geo.speck, CRUMB, 4 * SPECKS]} frustumCulled={false} />
      <mesh ref={inAir} material={CRUMB} visible={false}>
        <icosahedronGeometry args={[0.08, 0]} />
      </mesh>
    </>
  )
}

/** The senior: beside the bench, turned to it, while the pigeons are on it; sitting on it once it's clear. */
function Senior() {
  const def = missionById(mission.get().id)!
  const look = useMemo(() => lookFrom(def.figure!), [def])
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  useFrame(() => {
    const g = group.current
    const b = body.current
    if (!g || !b) return
    const { bench } = def.pigeons!
    const sat = mission.get().stage === 'done'
    if (sat) {
      // on the seat, facing the way the bench faces (the figure faces -z)
      g.position.set(bench.x, 0, bench.z)
      g.rotation.y = Math.atan2(-Math.cos(bench.heading), -Math.sin(bench.heading))
      b.position.y = -0.4
    } else {
      g.position.set(def.x, 0, def.z)
      g.rotation.y = Math.atan2(-(bench.x - def.x), -(bench.z - def.z))
      b.position.y = 0
    }
  })
  return <Person group={group} body={body} look={look} />
}

/** The lone pigeon's body, neck and head, shared by every mount. */
const BALL = new THREE.IcosahedronGeometry(1, 1)

/**
 * One pigeon on its own, for a Find it whose lost thing is a bird (the one riding the PATH escalators): the flock's
 * body, neck and head, pacing a step or two each way and pecking now and then, a little larger again than the flock
 * so a single bird reads down a corridor. Still with Reduce motion.
 */
export function Pigeon() {
  const bird = useRef<THREE.Group>(null)
  const head = useRef<THREE.Mesh>(null)
  const geo = BALL
  useFrame(({ clock }) => {
    const g = bird.current
    if (!g) return
    const still = settings.get().reduceMotion
    const t = clock.elapsedTime
    // a slow back and forth along a metre, turning at each end
    g.position.x = still ? 0 : Math.sin(t * 0.5) * 0.5
    g.rotation.y = still || Math.cos(t * 0.5) >= 0 ? 0 : Math.PI
    g.position.y = still ? 0 : Math.abs(Math.sin(t * 7)) * 0.03
    // a peck every few seconds
    const peck = still ? 0 : Math.max(0, Math.sin(t * 1.3)) ** 8 * 0.08
    head.current?.position.set(0.15 * S + peck, 0.26 * S - peck * 1.4, 0)
  })
  return (
    <group scale={1.4}>
      <group ref={bird}>
        <mesh geometry={geo} material={GREY} position={[0, 0.14 * S, 0]} scale={[0.17 * S, 0.11 * S, 0.1 * S]} castShadow />
        <mesh geometry={geo} material={NECK} position={[0.1 * S, 0.2 * S, 0]} scale={[0.07 * S, 0.06 * S, 0.07 * S]} />
        <mesh ref={head} geometry={geo} material={DARK} position={[0.15 * S, 0.26 * S, 0]} scale={0.065 * S} />
      </group>
    </group>
  )
}
