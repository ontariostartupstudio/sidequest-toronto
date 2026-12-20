// The player: kinematic character controller + tap-to-walk + joystick/keyboard steering.

import { useEffect, useRef, type RefObject } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { CapsuleCollider, RigidBody, useRapier, type RapierRigidBody } from '@react-three/rapier'
import type { Collider, KinematicCharacterController } from '@dimforge/rapier3d-compat'
import * as THREE from 'three'
import { JOY_RUN } from './input'
import { pickMarker, toScreen } from './Markers'
import { pathLength, type Vec2 } from './nav'
import type { Link } from './path'
import { cam, feedback, input, LEVEL_Y, nav, navs, perf, physicsReady, player, PLAYER_HALF_HEIGHT, PLAYER_RADIUS, requests, setLevel } from './runtime'
import { levelOf, mission, missionById, pickUp, raccoon } from './missions'
import { markHintSeen, settings, ui } from './store'
import { G_PLAYER, groups, RUN, WALK } from './constants'
import { buildingAt, buildingFade, tapTargets } from './World'
import { BIKE_SPEED, lockedBike, refresh as refreshRides, takeLink } from './rides'
import { isPathLevel, planRoute, type Leg, type Route } from './route'
import { traffic } from './world/Traffic'
import { FigureBody, SHADOW, type FigureLook } from './world/Figure'
import { ASIDE_MAX_WAIT, passed, whenBlocked } from './giveWay'

/** A walk blocked by traffic waits this long (seconds, in all) before it gives up. */
const MAX_WAIT = 30
/** A walk steps out of the way of vehicles stopped for the player at most this many times before it gives up. */
const MAX_ASIDES = 8
/** Said when a walk gives up: the pill or marker is still there to try again. */
const NO_WAY = "Can't get through here. Try another way"

const ACCEL = 38 // m/s² — reaches full run in ~0.16 s, so the first frame after input already moves
const DECEL = 30
const GRAVITY = 20
const ARRIVE_MARKER = 0.9
const OPEN_NEAR = 2.5

const ray = new THREE.Raycaster()
const ndc = new THREE.Vector2()
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0)
const hitPoint = new THREE.Vector3()

function angleDelta(a: number, b: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}

/**
 * Walk to a spot on this level. Inside a route (route.ts), `leg` carries the walk as planned and what comes after it:
 * the stairs at the end and the legs on the next level.
 */
export function startWalkTo(
  goalX: number,
  goalZ: number,
  markerId: string | null,
  startedAt: number,
  elapsed = 0,
  silent = false,
  leg?: { path?: Vec2[]; link?: Link; next?: Leg[] },
): boolean {
  const path = leg?.path ?? nav.findPath({ x: player.pos.x, z: player.pos.z }, { x: goalX, z: goalZ })
  if (!path || !path.length) {
    if (!silent) feedback.ring = { x: goalX, z: goalZ, t: performance.now(), ok: false }
    return false
  }
  const end = path[path.length - 1]
  // short hops walk, anything longer runs (but walking someone somewhere, you walk); the arrival ease-out is handled
  // per frame
  const cruise = mission.get().stage !== 'guide' && pathLength({ x: player.pos.x, z: player.pos.z }, path) > 6 ? RUN : WALK
  player.walk = { path, index: 0, markerId, startedAt, elapsed, cruise, link: leg?.link, next: leg?.next }
  player.driver = 'path'
  if (!silent) feedback.ring = { x: end.x, z: end.z, t: performance.now(), ok: true }
  return true
}

/**
 * Walk a planned route (route.ts): its first leg now; at the end of each leg the stairs are taken and the next leg
 * starts on the new level.
 */
export function startRoute(route: Route, markerId: string | null, startedAt: number): boolean {
  const [leg, ...rest] = route.legs
  return startWalkTo(leg.x, leg.z, markerId, startedAt, 0, false, { ...leg, next: rest })
}

/** Plan the walk's current leg again from where the player is; the stairs and legs after it stay as they were. */
function replanLeg(w: NonNullable<typeof player.walk>) {
  const end = w.path[w.path.length - 1]
  const ok = startWalkTo(end.x, end.z, w.markerId, w.startedAt, w.elapsed, true, { link: w.link, next: w.next })
  if (ok && player.walk) player.walk.asides = w.asides
  return ok
}

/** The end of a leg with stairs: take them (saying so), and walk on from the other end (silently: no tap ring). */
function nextLeg(w: NonNullable<typeof player.walk>) {
  const l = w.link!
  takeLink(l)
  ui.set({ toast: l.label })
  const [leg, ...rest] = w.next ?? []
  if (leg) startWalkTo(leg.x, leg.z, w.markerId, w.startedAt, w.elapsed, true, { ...leg, next: rest })
}

function openMarker(id: string, arrivedIn: number | null) {
  const v = ui.get().visited
  ui.set({ openMarker: id, arrivedIn, visited: v.includes(id) ? v : [...v, id] })
}

export function Player() {
  const body = useRef<RapierRigidBody>(null)
  const collider = useRef<Collider>(null)
  const visual = useRef<THREE.Group>(null)
  const bodyMesh = useRef<THREE.Group>(null)
  const bike = useRef<THREE.Group>(null)
  const { world } = useRapier()
  const { camera, size } = useThree()
  const vy = useRef(0)
  const stuck = useRef({ t: 0, repaths: 0, waited: 0 })
  const phase = useRef(0)
  const rideClock = useRef(0)

  const ctl = useRef<KinematicCharacterController | null>(null)
  useEffect(() => {
    const c = world.createCharacterController(0.03)
    c.enableAutostep(0.32, 0.15, false)
    c.enableSnapToGround(0.35)
    c.setSlideEnabled(true)
    c.setMaxSlopeClimbAngle((50 * Math.PI) / 180)
    c.setApplyImpulsesToDynamicBodies(false)
    ctl.current = c
    return () => {
      ctl.current = null
      world.removeCharacterController(c)
    }
  }, [world])

  useEffect(() => {
    ui.set({ ready: true })
    return () => ui.set({ ready: false })
  }, [])

  function handleTap(x: number, y: number, t: number) {
    const s = ui.get()
    if (s.settingsOpen) return
    if (s.hint) {
      ui.set({ hint: null })
    }
    markHintSeen('walk')
    // markers win: generous screen-space hit radius
    const under = player.level !== 'street'
    // chasing the raccoon: a tap on (or near) it runs after it
    if (!under && mission.get().stage === 'chase') {
      const p = toScreen(new THREE.Vector3(raccoon.x, raccoon.y + 0.3, raccoon.z), camera, size.width, size.height)
      if (p && Math.hypot(p.x - x, p.y - y) < 70) {
        const goal = nav.nearestWalkable({ x: raccoon.x, z: raccoon.z }, 6)
        if (goal) startWalkTo(goal.x, goal.z, null, t)
        return
      }
    }
    // looking for something lost: a tap on it (once it glints within reach) picks it up
    const lost = mission.get().stage === 'find' && mission.get().near ? missionById(mission.get().id)?.find : null
    if (lost) {
      const p = toScreen(new THREE.Vector3(lost.at.x, LEVEL_Y[lost.at.level] + 0.3, lost.at.z), camera, size.width, size.height)
      if (p && Math.hypot(p.x - x, p.y - y) < 80 && pickUp({ level: player.level, x: player.pos.x, z: player.pos.z })) return
    }
    const m = pickMarker(x, y, camera, size.width, size.height)
    if (m) {
      const d = Math.hypot(m.x - player.pos.x, m.z - player.pos.z)
      if (d < OPEN_NEAR) {
        player.walk = null
        openMarker(m.id, null)
        return
      }
      if (s.openMarker) ui.set({ openMarker: null })
      startWalkTo(m.x, m.z, m.id, t)
      return
    }
    if (s.openMarker) ui.set({ openMarker: null })
    ndc.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    // tapping a building walks to the nearest reachable spot in front of it; faded buildings are see-through
    // underground the street's buildings are hidden overhead: taps go to the platform floor
    const hits = (under ? [] : ray.intersectObjects([...buildingFade.meshes, ...tapTargets], false)).filter((h) => {
      const b = buildingAt(h)
      return b < 0 || buildingFade.fade[b] > 0.6
    })
    let gx: number
    let gz: number
    if (hits.length) {
      gx = hits[0].point.x
      gz = hits[0].point.z
    } else if (((groundPlane.constant = -LEVEL_Y[player.level]), ray.ray.intersectPlane(groundPlane, hitPoint))) {
      if (hitPoint.distanceTo(ray.ray.origin) > 400) return // horizon / sky
      gx = hitPoint.x
      gz = hitPoint.z
    } else return
    // in the map view underground the level chips pick which PATH level the tap walks to, across the stairs
    const to = s.mapView && isPathLevel(player.level) && s.mapLevel ? s.mapLevel : player.level
    const goal = navs[to].nearestWalkable({ x: gx, z: gz }, 25)
    if (!goal) {
      feedback.ring = { x: gx, z: gz, t: performance.now(), ok: false }
      return
    }
    if (to === player.level) {
      startWalkTo(goal.x, goal.z, null, t)
      return
    }
    const route = planRoute(player.level, { x: player.pos.x, z: player.pos.z }, to, goal)
    if (route && startRoute(route, null, t)) {
      feedback.ring = { x: goal.x, z: goal.z, t: performance.now(), ok: true }
      ui.set({ toast: to === 'pathLower' ? 'Walking to the lower level' : 'Walking up to the concourse' })
    } else feedback.ring = { x: gx, z: gz, t: performance.now(), ok: false }
  }

  useFrame((_, rawDt) => {
    const rb = body.current
    const col = collider.current
    const controller = ctl.current
    if (!rb || !col || !controller || !physicsReady.stepped) return
    const dt = Math.min(rawDt, 0.1)

    // ---- riding a streetcar or taxi: the player is carried along inside it ----
    rideClock.current += dt
    if (rideClock.current > 0.2) {
      rideClock.current = 0
      refreshRides()
    }
    const ride = player.ride
    if (ride && ride.kind !== 'bike') {
      input.consumeTaps() // taps don't walk anyone out of a moving vehicle
      const before = player.pos.clone()
      player.pos.set(ride.v.x, player.pos.y, ride.v.z)
      rb.setNextKinematicTranslation(player.pos)
      const moved = Math.hypot(player.pos.x - before.x, player.pos.z - before.z)
      player.speed = moved / Math.max(dt, 1e-4)
      player.vel.set(0, 0, 0)
      player.walk = null
      player.travelDir = moved > 1e-3 ? new THREE.Vector3(Math.cos(ride.v.heading), 0, Math.sin(ride.v.heading)) : null
      player.facing = Math.atan2(-Math.cos(ride.v.heading), -Math.sin(ride.v.heading))
      if (visual.current) visual.current.visible = false
      return
    }

    const taps = input.consumeTaps()
    if (taps.length) {
      const t = taps[taps.length - 1]
      handleTap(t.x, t.y, t.t)
    }
    if (requests.jump) {
      const j = requests.jump
      requests.jump = null
      const level = j.level ?? 'street'
      const at = navs[level].nearestWalkable(j, 6) ?? j
      setLevel(level, at.x, at.z)
      rb.setNextKinematicTranslation(player.pos)
    }
    if (requests.walkTo) {
      const w = requests.walkTo
      requests.walkTo = null
      const goal = nav.nearestWalkable(w, 8)
      if (goal) startWalkTo(goal.x, goal.z, null, performance.now())
    }
    if (requests.route) {
      const r = requests.route
      requests.route = null
      if (ui.get().hint) ui.set({ hint: null })
      startRoute(r, null, performance.now())
    }
    if (requests.walkToMarker) {
      const m = missionById(requests.walkToMarker)
      requests.walkToMarker = null
      if (m) {
        if (ui.get().openMarker) ui.set({ openMarker: null })
        markHintSeen('walk')
        if (ui.get().hint) ui.set({ hint: null })
        const level = levelOf(m)
        if (level !== player.level) {
          // on the PATH's other floor: across the stairs
          const r = planRoute(player.level, { x: player.pos.x, z: player.pos.z }, level, m)
          if (r) startRoute(r, m.id, requests.at)
          else ui.set({ toast: 'No way there from here' })
        } else if (Math.hypot(m.x - player.pos.x, m.z - player.pos.z) < OPEN_NEAR) openMarker(m.id, null)
        else startWalkTo(m.x, m.z, m.id, requests.at)
      }
    }

    // ---- desired horizontal velocity ----
    const desired = new THREE.Vector3()
    const fwd = new THREE.Vector3(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw))
    const right = new THREE.Vector3(Math.cos(cam.yaw), 0, -Math.sin(cam.yaw))
    const keys = input.keyVector()
    if (input.joy.mag > 0 || keys) {
      player.walk = null
      player.driver = 'stick'
      if (ui.get().openMarker) ui.set({ openMarker: null })
      let sx: number
      let sy: number
      let speed: number
      if (input.joy.mag > 0) {
        sx = input.joy.x / input.joy.mag
        sy = input.joy.y / input.joy.mag
        speed = input.joy.mag >= JOY_RUN ? RUN : 1 + (WALK - 1) * (input.joy.mag / JOY_RUN)
      } else {
        sx = keys!.x
        sy = keys!.y
        speed = keys!.walk ? 2.5 : 5.5
      }
      desired.addScaledVector(right, sx).addScaledVector(fwd, sy).normalize().multiplyScalar(speed)
      if (player.ride?.kind === 'bike') desired.multiplyScalar(BIKE_SPEED)
    } else if (player.walk?.aside) {
      // stepped out of a vehicle's way: stand clear until it has gone by, then walk on
      const w = player.walk
      const a = w.aside!
      w.elapsed += dt
      a.waited += dt
      if (passed(a.v, player.pos.x, player.pos.z)) {
        w.aside = undefined
        replanLeg(w)
      } else if (a.waited > ASIDE_MAX_WAIT) {
        // it isn't going anywhere, and the walk's way runs through it
        player.walk = null
        player.driver = null
        ui.set({ toast: NO_WAY })
      } else {
        const to = new THREE.Vector3(a.to.x - player.pos.x, 0, a.to.z - player.pos.z)
        if (to.length() > 0.15) desired.copy(to).normalize().multiplyScalar(Math.min(RUN, Math.max(1.4, to.length() * 2.4)))
      }
    } else if (player.walk) {
      const w = player.walk
      w.elapsed += dt
      let target = w.path[w.index]
      const to = new THREE.Vector3(target.x - player.pos.x, 0, target.z - player.pos.z)
      // advance when this waypoint is reached, or early once the next one is in clear line of sight
      const here = { x: player.pos.x, z: player.pos.z }
      while (
        w.index < w.path.length - 1 &&
        (to.length() < 0.45 || (to.length() < 2.5 && nav.lineClear(here, w.path[w.index + 1])))
      ) {
        w.index++
        target = w.path[w.index]
        to.set(target.x - player.pos.x, 0, target.z - player.pos.z)
      }
      const last = w.index === w.path.length - 1
      const remaining = to.length() + pathLength(target, w.path.slice(w.index + 1))
      const arriveDist = w.markerId ? ARRIVE_MARKER : 0.12
      if (last && to.length() < arriveDist) {
        const id = w.markerId
        const elapsed = w.elapsed
        player.walk = null
        player.driver = null
        if (w.link) nextLeg(w)
        else if (id) openMarker(id, elapsed)
      } else {
        const dir = to.clone().normalize()
        const speed = Math.min(w.cruise, Math.max(1.4, remaining * 2.4))
        desired.copy(dir).multiplyScalar(speed * (player.ride?.kind === 'bike' ? BIKE_SPEED : 1))
      }
    } else {
      player.driver = null
    }

    // ---- accelerate toward desired (fast enough that input reads as instant) ----
    const dv = desired.clone().sub(player.vel)
    const rate = desired.lengthSq() > 0 ? ACCEL : DECEL
    const maxStep = rate * dt
    if (dv.length() > maxStep) dv.setLength(maxStep)
    player.vel.add(dv)

    vy.current = player.grounded ? -1 : Math.max(-30, vy.current - GRAVITY * dt)
    const move = { x: player.vel.x * dt, y: vy.current * dt, z: player.vel.z * dt }
    controller.computeColliderMovement(col, move)
    const m = controller.computedMovement()
    player.grounded = controller.computedGrounded()
    const before = player.pos.clone()
    player.pos.set(player.pos.x + m.x, player.pos.y + m.y, player.pos.z + m.z)
    // safety net: fell through the floor of whichever level they're on
    const floorY = LEVEL_Y[player.level]
    if (player.pos.y < floorY - 5) player.pos.set(player.pos.x, floorY + 2, player.pos.z)
    rb.setNextKinematicTranslation(player.pos)

    const moved = Math.hypot(player.pos.x - before.x, player.pos.z - before.z)
    const actualSpeed = moved / Math.max(dt, 1e-4)
    player.speed = actualSpeed
    // keep velocity honest when sliding along a wall
    if (desired.lengthSq() > 0 && actualSpeed < player.vel.length() * 0.5) player.vel.multiplyScalar(0.7)

    // input-to-motion latency
    if (input.motionInputAt != null && moved > 1e-4) {
      const lat = performance.now() - input.motionInputAt
      perf.lastLatencyMs = lat
      perf.latencies.push(lat)
      if (perf.latencies.length > 50) perf.latencies.shift()
      input.motionInputAt = null
    }

    // stuck on the path, checked every half second: a vehicle stopped for the player is stepped around (it waits
    // for the player, so waiting for it would never end); other traffic in the way (queued at a light across a side
    // street) is waited out, like a pedestrian would; anything else is re-planned once, then the walk gives up and
    // says so
    if (player.walk && desired.length() > 1 && actualSpeed < desired.length() * 0.25) {
      stuck.current.t += dt
      if (stuck.current.t > 0.5) {
        stuck.current.t = 0
        const w = player.walk
        const here = { x: player.pos.x, z: player.pos.z }
        // traffic is on the street only (underground the street's vehicles pass overhead)
        const b = player.level === 'street' ? whenBlocked(traffic.vehicles, here.x, here.z, (to) => nav.walkableAt(to) && nav.lineClear(here, to)) : ({ kind: 'replan' } as const)
        if (b.kind === 'aside' && (w.asides ?? 0) < MAX_ASIDES) {
          w.asides = (w.asides ?? 0) + 1
          w.aside = { v: b.v, to: b.to, waited: 0 }
        } else if (b.kind === 'wait' && stuck.current.waited < MAX_WAIT) {
          stuck.current.waited += 0.5
        } else if (stuck.current.repaths++ < 1) {
          replanLeg(w)
        } else {
          player.walk = null
          player.driver = null
          stuck.current.repaths = 0
          ui.set({ toast: NO_WAY })
        }
      }
    } else {
      stuck.current.t = 0
      if (!player.walk) {
        stuck.current.repaths = 0
        stuck.current.waited = 0
      }
    }

    // travel direction for the camera
    if (actualSpeed > 0.4) {
      player.travelDir = new THREE.Vector3(player.pos.x - before.x, 0, player.pos.z - before.z).normalize()
      const targetYaw = Math.atan2(-player.travelDir.x, -player.travelDir.z)
      player.facing += angleDelta(player.facing, targetYaw) * (1 - Math.exp(-dt * 14))
    } else {
      player.travelDir = null
    }

    // ---- visual ----
    const v = visual.current
    if (v) {
      v.position.set(player.pos.x, player.pos.y - (PLAYER_HALF_HEIGHT + PLAYER_RADIUS), player.pos.z)
      v.rotation.y = player.facing
      const k = Math.min(1, actualSpeed / RUN)
      phase.current += moved * 2.4
      if (bodyMesh.current) {
        const bob = settings.get().reduceMotion ? 0 : Math.abs(Math.sin(phase.current)) * 0.07 * k
        // on a bike the rider sits up on it
        bodyMesh.current.position.y = bob + (player.ride?.kind === 'bike' ? 0.32 : 0)
        bodyMesh.current.rotation.x = -k * 0.12
      }
      v.visible = cam.dist > 0.9
      if (bike.current) bike.current.visible = player.ride?.kind === 'bike'
    }
  }, -2)

  return (
    <>
      <RigidBody
        ref={body}
        type="kinematicPosition"
        colliders={false}
        position={[player.pos.x, player.pos.y, player.pos.z]}
        enabledRotations={[false, false, false]}
      >
        <CapsuleCollider ref={collider} args={[PLAYER_HALF_HEIGHT, PLAYER_RADIUS]} collisionGroups={groups([G_PLAYER])} />
      </RigidBody>
      <PlayerVisual group={visual} body={bodyMesh} bike={bike} />
      <LockedBike />
    </>
  )
}

/** The player's look: a teal jacket, a red toque, a yellow backpack. */
const LOOK: FigureLook = {
  jacket: new THREE.MeshStandardMaterial({ color: 0x1a6f80, roughness: 0.8, flatShading: true }),
  pants: new THREE.MeshStandardMaterial({ color: 0x2f3a4a, roughness: 0.9, flatShading: true }),
  skin: new THREE.MeshStandardMaterial({ color: 0xc99a78, roughness: 0.8, flatShading: true }),
  hat: new THREE.MeshStandardMaterial({ color: 0xc42539, roughness: 0.8, flatShading: true }),
  pack: new THREE.MeshStandardMaterial({ color: 0xf2b24e, roughness: 0.8, flatShading: true }),
}

/** A Bike Share bike: grey frame, black wheels, a basket; facing -z like the character. */
function BikeModel() {
  return (
    <group>
      {[-0.55, 0.55].map((z) => (
        <mesh key={z} position={[0, 0.35, z]} rotation-y={Math.PI / 2} material={TYRES}>
          <torusGeometry args={[0.33, 0.035, 6, 16]} />
        </mesh>
      ))}
      <mesh position={[0, 0.6, 0]} material={FRAME}>
        <boxGeometry args={[0.06, 0.06, 1.1]} />
      </mesh>
      <mesh position={[0, 0.55, 0.1]} material={FRAME}>
        <boxGeometry args={[0.06, 0.5, 0.06]} />
      </mesh>
      <mesh position={[0, 0.9, -0.55]} material={TYRES}>
        <boxGeometry args={[0.5, 0.05, 0.05]} />
      </mesh>
      <mesh position={[0, 0.78, -0.72]} material={BASKET}>
        <boxGeometry args={[0.32, 0.18, 0.24]} />
      </mesh>
    </group>
  )
}
const FRAME = new THREE.MeshStandardMaterial({ color: 0xc9ced4, roughness: 0.4, metalness: 0.5 })
const TYRES = new THREE.MeshStandardMaterial({ color: 0x1c1d20, roughness: 0.9 })
const BASKET = new THREE.MeshStandardMaterial({ color: 0x2b2f33, roughness: 0.7 })

/** A bike the player locked somewhere, waiting where they left it. */
function LockedBike() {
  const g = useRef<THREE.Group>(null)
  useFrame(() => {
    const at = lockedBike.at
    if (!g.current) return
    g.current.visible = !!at
    if (at) g.current.position.set(at.x, 0, at.z)
  })
  return (
    <group ref={g} visible={false}>
      <BikeModel />
    </group>
  )
}

function PlayerVisual({ group, body, bike }: { group: RefObject<THREE.Group | null>; body: RefObject<THREE.Group | null>; bike: RefObject<THREE.Group | null> }) {
  return (
    <group ref={group}>
      <group ref={bike} visible={false}>
        <BikeModel />
      </group>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]} material={SHADOW} renderOrder={1}>
        <circleGeometry args={[0.45, 20]} />
      </mesh>
      <group ref={body}>
        <FigureBody look={LOOK} />
      </group>
    </group>
  )
}

