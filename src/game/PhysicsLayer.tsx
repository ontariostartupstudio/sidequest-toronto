// Everything that needs the physics engine. Loaded lazily so the scene and input are live before the WASM arrives.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ConvexHullCollider, CuboidCollider, Physics, RigidBody, useAfterPhysicsStep, useBeforePhysicsStep, useRapier, type RapierRigidBody } from '@react-three/rapier'
import { camQuery as query } from './camQuery'
import { CAM_QUERY_GROUPS, G_BUILDING, G_GROUND, G_PROP, groups } from './constants'

import { BOUNDS, REGIONS } from './level'
import { outline } from './regions'
import type { TileData } from './tiling'
import { tileData, tileState, useSolidTiles } from './world/tiles'
import { Player } from './Player'
import { traffic } from './world/Traffic'
import { PATH_CEILING, pathWorld } from './path'
import { CEILING, OSGOODE, PLATFORM_LEN, ST_ANDREW, UNDER_Y, type Station } from './subway'
import type { Ring } from './geom'
import type { VehicleType } from './traffic'
import { physicsReady, player } from './runtime'
import { ui, useStore } from './store'

/** Scene queries before the world's first step panic inside Rapier and poison every later call. */
function FirstStep() {
  useAfterPhysicsStep(() => {
    physicsReady.stepped = true
  })
  useEffect(
    () => () => {
      physicsReady.stepped = false
    },
    [],
  )
  return null
}

export default function PhysicsLayer() {
  const tilesReady = useStore(tileState).ready
  return (
    <Physics timeStep="vary" interpolate={false} gravity={[0, -20, 0]}>
      <WorldColliders />
      <TileColliders />
      <StationColliders st={OSGOODE} />
      <StationColliders st={ST_ANDREW} />
      <PathColliders />
      <TrafficBodies />
      <FirstStep />
      <CameraCollision />
      {/* the player (and with it the game) starts once the tiles around it are drawn and solid: nobody can walk
          into a building before its colliders exist */}
      {tilesReady && <Player />}
    </Physics>
  )
}

/** Distance from target to the first point along `dir` where the camera would no longer be inside a building. */

/** Mount inside <Physics>: gives the camera a wall query backed by Rapier. */
function CameraCollision() {
  const { world, rapier } = useRapier()
  useEffect(() => {
    const MARGIN = 0.3
    query.allowed = (target, dir, dist) => {
      if (!physicsReady.stepped) return dist
      // walk from the desired camera spot back toward the target until it is outside every building
      let d = dist
      for (let i = 0; i < 16 && d > 0; i++) {
        const p = { x: target.x + dir.x * d, y: target.y + dir.y * d, z: target.z + dir.z * d }
        const proj = world.projectPoint(p, true, undefined, CAM_QUERY_GROUPS)
        if (!proj) return d
        const near = Math.hypot(proj.point.x - p.x, proj.point.y - p.y, proj.point.z - p.z)
        if (!proj.isInside && near >= MARGIN) return d
        if (!proj.isInside) {
          d -= MARGIN - near + 0.02
          continue
        }
        const back = { x: -dir.x, y: -dir.y, z: -dir.z }
        const hit = world.castRay(new rapier.Ray(p, back), d, false, undefined, CAM_QUERY_GROUPS)
        if (!hit) return 0
        d -= hit.timeOfImpact + MARGIN
      }
      // still inside after every step: sit right behind the player rather than inside a wall
      return Math.min(Math.max(0, d), 0.8)
    }
    return () => {
      query.allowed = null
    }
  }, [world, rapier])
  return null
}


/** A tile's footprints as convex prisms (baked): convex shapes keep "is the camera inside a building" exact. */
function TileHulls({ t }: { t: TileData }) {
  const hulls = useMemo(
    () =>
      t.hulls.map((h) => {
        const pts = new Float32Array(h.ring.length * 6)
        h.ring.forEach(([x, z], i) => {
          pts.set([x, h.y, z, x, h.y + h.h, z], i * 6)
        })
        return { points: pts, groups: groups([h.camera ? G_BUILDING : G_PROP]) }
      }),
    [t],
  )
  return (
    <RigidBody type="fixed" colliders={false}>
      {hulls.map((h, i) => (
        <ConvexHullCollider key={i} args={[h.points]} collisionGroups={h.groups} />
      ))}
    </RigidBody>
  )
}

/** Colliders for the map tiles near the player (world/tiles.ts picks them). */
function TileColliders() {
  const solid = useSolidTiles()
  return (
    <>
      {solid.map((k) => (
        <TileHulls key={k} t={tileData(k)} />
      ))}
    </>
  )
}

/**
 * A metre-thick wall along each edge of the playable area's outline, on its outer side. Walls end flush with their
 * edge: at an outer corner the two walls meet end to end, and at an inner corner nothing pokes into the street.
 */
const WALLS = outline(REGIONS).map(([x0, z0, x1, z1, out]) => {
  const mx = (x0 + x1) / 2
  const mz = (z0 + z1) / 2
  const alongX = z0 === z1
  return {
    half: (alongX ? [Math.abs(x1 - x0) / 2, 10, 0.5] : [0.5, 10, Math.abs(z1 - z0) / 2]) as [number, number, number],
    at: (alongX ? [mx, 10, mz + out * 0.5] : [mx + out * 0.5, 10, mz]) as [number, number, number],
  }
})

function WorldColliders() {
  const { minX, maxX, minZ, maxZ } = BOUNDS
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const hw = (maxX - minX) / 2
  const hd = (maxZ - minZ) / 2
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[hw + 20, 0.5, hd + 20]} position={[cx, -0.5, cz]} collisionGroups={groups([G_GROUND])} />
      {/* invisible walls just outside the edge of the playable area */}
      {WALLS.map((w, i) => (
        <CuboidCollider key={i} args={w.half} position={w.at} collisionGroups={groups([G_PROP])} />
      ))}
    </RigidBody>
  )
}

/**
 * Moving vehicles near the player get kinematic colliders so the player can't walk through them: a few pooled
 * bodies per vehicle size, handed to the nearest vehicles each step and parked under the ground when unused.
 * Buses and streetcars also keep the camera out, like buildings.
 */
const POOLS: { types: VehicleType[]; n: number; half: [number, number, number]; camera: boolean }[] = [
  { types: ['car', 'taxi'], n: 8, half: [2.15, 0.75, 0.9], camera: false },
  { types: ['bus'], n: 2, half: [6, 1.6, 1.28], camera: true },
  { types: ['streetcar'], n: 3, half: [15.1, 1.8, 1.27], camera: true },
]
const PARKED = { x: 0, y: -60, z: 0 }

function TrafficBodies() {
  const bodies = useRef<(RapierRigidBody | null)[][]>(POOLS.map(() => []))
  useBeforePhysicsStep(() => {
    const p = player.pos
    POOLS.forEach((pool, k) => {
      const near = traffic.vehicles
        .filter((v) => v.active && !v.ridden && pool.types.includes(v.type) && Math.hypot(v.x - p.x, v.z - p.z) < 45)
        .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
      bodies.current[k].forEach((b, i) => {
        if (!b) return
        const v = near[i]
        if (!v) {
          b.setNextKinematicTranslation(PARKED)
          return
        }
        b.setNextKinematicTranslation({ x: v.x, y: pool.half[1], z: v.z })
        const h = -v.heading / 2
        b.setNextKinematicRotation({ x: 0, y: Math.sin(h), z: 0, w: Math.cos(h) })
      })
    })
  })
  return (
    <>
      {POOLS.map((pool, k) =>
        Array.from({ length: pool.n }, (_, i) => (
          <RigidBody
            key={`${k}-${i}`}
            ref={(b) => {
              bodies.current[k][i] = b
            }}
            type="kinematicPosition"
            colliders={false}
            position={[PARKED.x, PARKED.y, PARKED.z]}
          >
            <CuboidCollider args={pool.half} collisionGroups={groups([pool.camera ? G_BUILDING : G_PROP])} />
          </RigidBody>
        )),
      )}
    </>
  )
}

/**
 * A station, underground: the island platform's floor, a rail along its edges and ends (no walking onto the
 * tracks), and the station's walls and ceiling, which also keep the camera inside.
 */
function StationColliders({ st }: { st: Station }) {
  const pieces = useMemo(() => {
    const prism = (ring: Ring, y0: number, y1: number) => {
      const pts = new Float32Array(ring.length * 6)
      ring.forEach(([x, z], i) => pts.set([x, y0, z, x, y1, z], i * 6))
      return pts
    }
    const l = PLATFORM_LEN / 2
    const w = st.halfW
    const BL = st.halfBoxL
    const BW = st.halfBoxW
    const rect = st.rect
    const top = UNDER_Y + CEILING
    return [
      { pts: prism(st.platformRing, UNDER_Y - 1, UNDER_Y), g: G_GROUND },
      { pts: prism(rect(-l, l, -w - 0.3, -w), UNDER_Y, UNDER_Y + 2.2), g: G_PROP },
      { pts: prism(rect(-l, l, w, w + 0.3), UNDER_Y, UNDER_Y + 2.2), g: G_PROP },
      { pts: prism(rect(-l - 0.3, -l, -w, w), UNDER_Y, UNDER_Y + 2.2), g: G_PROP },
      { pts: prism(rect(l, l + 0.3, -w, w), UNDER_Y, UNDER_Y + 2.2), g: G_PROP },
      { pts: prism(rect(-BL, BL, -BW, BW), top, top + 1), g: G_BUILDING },
      { pts: prism(rect(-BL, BL, -BW - 1, -BW), UNDER_Y - 3, top), g: G_BUILDING },
      { pts: prism(rect(-BL, BL, BW, BW + 1), UNDER_Y - 3, top), g: G_BUILDING },
      { pts: prism(rect(-BL - 1, -BL, -BW - 1, BW + 1), UNDER_Y - 3, top), g: G_BUILDING },
      { pts: prism(rect(BL, BL + 1, -BW - 1, BW + 1), UNDER_Y - 3, top), g: G_BUILDING },
    ]
  }, [st])
  return (
    <RigidBody type="fixed" colliders={false}>
      {pieces.map((p, i) => (
        <ConvexHullCollider key={i} args={[p.pts]} collisionGroups={groups([p.g])} />
      ))}
    </RigidBody>
  )
}

/**
 * The PATH's floors: a slab underfoot and one overhead (it keeps the camera in the corridor), and the rock between
 * the corridors as solid blocks, a floor's height tall.
 */
function PathColliders() {
  // built and mounted the first time the player goes underground (Osgoode is the way in), then kept
  const { level } = useStore(ui)
  const [on, setOn] = useState(false)
  useEffect(() => {
    if (level !== 'street') setOn(true)
  }, [level])
  return on ? <PathBoxes /> : null
}

/** How thick (metres) the rock around each PATH floor's edge is. */
const ROCK_EDGE = 20

function PathBoxes() {
  const boxes = useMemo(
    () =>
      Object.values(pathWorld().floors).flatMap((f) => {
        const { minX, maxX, minZ, maxZ } = f.bounds
        const cx = (minX + maxX) / 2
        const cz = (minZ + maxZ) / 2
        const hx = (maxX - minX) / 2
        const hz = (maxZ - minZ) / 2
        // solid rock all round the floor's edge too: an exit at the edge would otherwise let the camera out
        const E = ROCK_EDGE
        const yc = f.y + PATH_CEILING / 2
        return [
          { half: [hx + E, 0.5, hz + E], at: [cx, f.y - 0.5, cz], g: G_GROUND },
          { half: [hx + E, 0.5, hz + E], at: [cx, f.y + PATH_CEILING + 0.5, cz], g: G_BUILDING },
          { half: [E / 2, PATH_CEILING / 2, hz + E], at: [minX - E / 2, yc, cz], g: G_BUILDING },
          { half: [E / 2, PATH_CEILING / 2, hz + E], at: [maxX + E / 2, yc, cz], g: G_BUILDING },
          { half: [hx, PATH_CEILING / 2, E / 2], at: [cx, yc, minZ - E / 2], g: G_BUILDING },
          { half: [hx, PATH_CEILING / 2, E / 2], at: [cx, yc, maxZ + E / 2], g: G_BUILDING },
          ...f.rock.map((r) => ({
            half: [(r.x1 - r.x0) / 2, PATH_CEILING / 2, (r.z1 - r.z0) / 2],
            at: [(r.x0 + r.x1) / 2, f.y + PATH_CEILING / 2, (r.z0 + r.z1) / 2],
            g: G_BUILDING,
          })),
        ] as { half: [number, number, number]; at: [number, number, number]; g: number }[]
      }),
    [],
  )
  return (
    <RigidBody type="fixed" colliders={false}>
      {boxes.map((b, i) => (
        <CuboidCollider key={i} args={b.half} position={b.at} collisionGroups={groups([b.g])} />
      ))}
    </RigidBody>
  )
}
