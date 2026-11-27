// People in missions: whoever posted one waits at its marker, turned towards you; on a Show the way mission they then
// walk with you (guide.ts moves them, this steps it every frame and draws them); and "Which way?" draws the way on
// the ground for a few seconds.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { guide, stepGuide } from '../guide'
import { wayHint } from '../guideWay'
import { completeMission, levelOf, liveMarkers, mission, missionById, MISSIONS, progress, type MissionId, type MissionState } from '../missions'
import type { Vec2 } from '../nav'
import { LEVEL_Y, navs, player, type Level } from '../runtime'
import { settings, ui, useStore } from '../store'
import { lookFrom, Person, type FigureLook } from './Figure'

/** Whoever posted each mission that has a person at its marker (a Show the way mission's is the one who walks with you). */
const LOOKS = new Map<MissionId, FigureLook>(
  MISSIONS.flatMap((m) => {
    const outfit = m.guide?.outfit ?? m.figure
    return outfit ? [[m.id, lookFrom(outfit)] as const] : []
  }),
)
/** People waiting at markers further than this aren't drawn. */
export const SEEN = 120

const findPath = (level: Level, from: Vec2, to: Vec2) => navs[level].findPath(from, to)
/** The figure faces -z: the rotation that turns it to face along (dx, dz). */
const facing = (dx: number, dz: number) => Math.atan2(-dx, -dz)

export function Guide() {
  return (
    <>
      <Follower />
      <Waiting />
      <WayDots />
    </>
  )
}

/** The person you're walking with. */
function Follower() {
  const s = useStore(mission)
  const def = missionById(s.id)
  const look = def ? LOOKS.get(def.id) : undefined
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  const phase = useRef(0)
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const m = mission.get()
    const g = def?.guide
    if (!g) return
    if (m.stage === 'guide') {
      const v = stepGuide(g, dt, { level: player.level, x: player.pos.x, z: player.pos.z }, findPath)
      // the metres only matter once they fall behind (the chip shows them then); near you, it's just "With you"
      const patch: Partial<MissionState> = { gap: v.follow === 'near' ? 0 : v.gap, follow: v.follow, why: v.why, left: v.left, late: v.late }
      // only tell the HUD when something it shows changed (not every frame)
      const cur = m as Record<string, unknown>
      if (Object.entries(patch).some(([k, val]) => cur[k] !== val)) mission.set(patch)
      if (v.arrived) completeMission()
    }
    const grp = group.current
    const b = body.current
    if (!grp || !b) return
    grp.visible = guide.level === player.level
    grp.position.set(guide.x, LEVEL_Y[guide.level], guide.z)
    const still = settings.get().reduceMotion
    if (guide.speed > 0.3) {
      grp.rotation.y = facing(Math.cos(guide.heading), Math.sin(guide.heading))
      phase.current += guide.speed * dt * 2.4
      b.position.y = still ? 0 : Math.abs(Math.sin(phase.current)) * 0.06
    } else {
      // stopped: turned to you; waiting, a little hop now and then to catch your eye
      grp.rotation.y = facing(player.pos.x - guide.x, player.pos.z - guide.z)
      const hop = m.follow === 'waiting' && !still ? Math.max(0, Math.sin(clock.elapsedTime * 5)) * 0.08 : 0
      b.position.y = hop
    }
  })
  if (!def?.guide || !look || (s.stage !== 'guide' && s.stage !== 'done')) return null
  return <Person group={group} body={body} look={look} />
}

/** Whoever posted a Show the way mission, waiting beside its marker for someone to stop. */
function Waiting() {
  const { level } = useStore(ui)
  useStore(progress)
  const playing = useStore(mission).stage !== null
  // missions come out and go in with the clock
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000)
    return () => clearInterval(id)
  }, [])
  if (playing) return null
  return (
    <>
      {liveMarkers()
        .filter((m) => LOOKS.has(m.id) && levelOf(m) === level)
        .map((m) => {
          // beside the marker, on walkable ground (not in a wall of a narrow corridor)
          const at = navs[level].nearestWalkable({ x: m.x + 0.9, z: m.z }, 3) ?? m
          return <Waiter key={m.id} x={at.x} z={at.z} y={LEVEL_Y[level]} look={LOOKS.get(m.id)!} />
        })}
    </>
  )
}

export function Waiter({ x, z, y, look }: { x: number; z: number; y: number; look: FigureLook }) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.Group>(null)
  useFrame(({ clock }) => {
    const g = group.current
    if (!g || !body.current) return
    const dx = player.pos.x - x
    const dz = player.pos.z - z
    g.visible = Math.hypot(dx, dz) < SEEN
    if (!g.visible) return
    g.rotation.y = facing(dx, dz)
    // a hop every couple of seconds: "excuse me…"
    const t = clock.elapsedTime % 2.4
    body.current.position.y = !settings.get().reduceMotion && t < 0.5 ? Math.sin((t / 0.5) * Math.PI) * 0.1 : 0
  })
  return <Person group={group} body={body} look={look} position={[x, y, z]} />
}

const MAX_DOTS = 900
const DOT = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, depthWrite: false })

/** "Which way?": dots along the way on the ground, on this level, fading out after ten seconds. */
function WayDots() {
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.CircleGeometry(0.18, 10).rotateX(-Math.PI / 2), [])
  const drawn = useRef({ version: -1, level: '' as Level | '' })
  useFrame(() => {
    const im = mesh.current
    if (!im) return
    const left = wayHint.until - performance.now()
    const stage = mission.get().stage
    const on = left > 0 && (stage === 'guide' || stage === 'deliver')
    im.visible = on
    if (!on) return
    DOT.opacity = Math.min(1, left / 1500) * 0.9
    if (drawn.current.version === wayHint.version && drawn.current.level === player.level) return
    drawn.current = { version: wayHint.version, level: player.level }
    const m = new THREE.Matrix4()
    let n = 0
    for (const leg of wayHint.legs) {
      if (leg.level !== player.level) continue
      for (const p of leg.pts) {
        if (n >= MAX_DOTS) break
        m.makeTranslation(p.x, LEVEL_Y[leg.level] + 0.06, p.z)
        im.setMatrixAt(n++, m)
      }
    }
    im.count = n
    im.instanceMatrix.needsUpdate = true
  })
  return <instancedMesh ref={mesh} args={[geo, DOT, MAX_DOTS]} visible={false} renderOrder={2} frustumCulled={false} />
}

