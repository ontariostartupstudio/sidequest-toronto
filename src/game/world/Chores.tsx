// Batch 3's hand-made missions in the world (rules in chores.ts, mission state in missions.ts): signs over the docks
// when you're returning a bike, the cat on its porch roof coming down a hop per treat (and the treat in the air) or
// the toque on a traffic light knocked down a step per snowball,
// and the snow on the Augusta stop that the shovel scrapes away. Steps the timers and "close enough" flags too.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CELL, SCRAPE_REACH, TOSS_REACH } from '../chores'
import { completeMission, mission, missionById, snow, toss, type MissionState } from '../missions'
import { player, PLAYER_HALF_HEIGHT, PLAYER_RADIUS } from '../runtime'
import { settings, useStore } from '../store'

export function Chores() {
  const s = useStore(mission)
  const def = missionById(s.id)
  return (
    <>
      <Stepper />
      {s.stage === 'ride' && def?.ride && <DockSigns />}
      {s.stage === 'coax' && def?.cat && <Cat />}
      {s.stage === 'scrape' && def?.shovel && <SnowPatch />}
    </>
  )
}

/** Close enough to toss or to scrape; the plow's countdown; the cat reaching the sidewalk. */
function Stepper() {
  const catAt = useRef({ t: 0 })
  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = mission.get()
    // a new attempt at the stop starts the plow's clock afresh
    if (s.stage !== 'scrape') snowClock.left = null
    const def = missionById(s.id)
    if (!def) return
    const patch: Partial<MissionState> = {}
    const street = player.level === 'street'
    if (s.stage === 'coax' && def.cat) {
      const c = def.cat.stand
      patch.near = street && Math.hypot(player.pos.x - c.x, player.pos.z - c.z) < TOSS_REACH
      // the last treat brings it down to you: a moment to hop down, then it's done
      if (s.treats >= def.cat.steps.length - 1) {
        catAt.current.t += dt
        if (catAt.current.t > 1.6) {
          catAt.current.t = 0
          completeMission()
          return
        }
      } else catAt.current.t = 0
    } else if (s.stage === 'scrape' && def.shovel) {
      const c = def.shovel.centre
      patch.near = street && Math.hypot(player.pos.x - c.x, player.pos.z - c.z) < SCRAPE_REACH
      if (s.left !== null) {
        const left = Math.max(0, (snowClock.left ?? s.left) - dt)
        snowClock.left = left
        patch.left = Math.ceil(left)
        patch.late = left === 0
      }
    }
    const cur = s as Record<string, unknown>
    if (Object.entries(patch).some(([k, v]) => cur[k] !== v)) mission.set(patch)
  })
  return null
}
/** The plow's countdown, in fractions of a second (the store keeps whole seconds). */
const snowClock = { left: null as number | null }

function label(text: string, color: string) {
  const cv = document.createElement('canvas')
  cv.width = 192
  cv.height = 80
  const c = cv.getContext('2d')!
  c.fillStyle = '#fff'
  c.strokeStyle = '#1b1a17'
  c.lineWidth = 8
  c.beginPath()
  c.roundRect(6, 6, 180, 68, 18)
  c.fill()
  c.stroke()
  c.fillStyle = color
  c.font = '800 40px system-ui, -apple-system, "Segoe UI", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(text, 96, 42)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return new THREE.SpriteMaterial({ map: t, depthTest: false, transparent: true })
}

/** A sign over each dock the mission marks: "Full", or how many spots are free. */
function DockSigns() {
  const def = missionById(mission.get().id)!.ride!
  const signs = useMemo(
    () => [...def.full.map((d) => ({ ...d, mat: label('Full', '#b3541e') })), { ...def.free, mat: label(`${def.free.spots} free`, '#1a6f80') }],
    [def],
  )
  return (
    <>
      {signs.map((d, i) => (
        <sprite key={i} material={d.mat} position={[d.x, 2.6, d.z]} scale={[1.9, 0.8, 1]} renderOrder={10} />
      ))}
    </>
  )
}

/** An orange tabby: easy to spot on a dark roof at night. */
const FUR = new THREE.MeshStandardMaterial({ color: 0xd9822b, roughness: 0.9, flatShading: true })
const BIB = new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.9, flatShading: true })
const TREAT = new THREE.MeshStandardMaterial({ color: 0xb36f2e, roughness: 0.8, flatShading: true })
/** A blue-and-white hockey toque (team colours, no crest) and the snowball that knocks it down. */
const KNIT = new THREE.MeshStandardMaterial({ color: 0x1d3f8f, roughness: 1, flatShading: true })
const KNIT_BAND = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 1, flatShading: true })
const SNOWBALL = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 1, flatShading: true })

/** The cat, hopping down a step for each treat that reaches it, and the treat in the air (or the toque and the snowball). */
function Cat() {
  const def = missionById(mission.get().id)!.cat!
  const toque = def.look === 'toque'
  const g = useRef<THREE.Group>(null)
  const treat = useRef<THREE.Mesh>(null)
  const pos = useRef(new THREE.Vector3(def.steps[0].x, def.steps[0].y, def.steps[0].z))
  useFrame(({ clock }, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const s = mission.get()
    const still = settings.get().reduceMotion
    const step = def.steps[Math.min(s.treats, def.steps.length - 1)]
    const target = new THREE.Vector3(step.x, step.y, step.z)
    // it hops to the next step (an arc), or sits and twitches its tail
    const k = still ? 1 : 1 - Math.exp(-dt * 4)
    const d = pos.current.distanceTo(target)
    pos.current.lerp(target, k)
    const hop = !still && d > 0.05 ? Math.min(0.4, d) * Math.sin(Math.min(1, d) * Math.PI) : 0
    if (g.current) {
      g.current.position.set(pos.current.x, pos.current.y + hop, pos.current.z)
      if (!toque) g.current.rotation.y = -Math.atan2(player.pos.z - pos.current.z, player.pos.x - pos.current.x)
      // the cat's tail twitches; the toque's pompom wobbles in the wind
      g.current.children[0].rotation.z = still ? 0 : Math.sin(clock.elapsedTime * (toque ? 5 : 3)) * (toque ? 0.12 : 0.2)
    }
    // the treat: from your hands up towards the cat, half a second; one that misses falls short beside it
    const tr = treat.current
    if (tr) {
      const t = (performance.now() - toss.at) / 550
      tr.visible = toss.at > 0 && t >= 0 && t <= 1
      if (tr.visible) {
        const from = new THREE.Vector3(player.pos.x, player.pos.y - (PLAYER_HALF_HEIGHT + PLAYER_RADIUS) + 1.4, player.pos.z)
        const to = pos.current.clone().add(new THREE.Vector3(0, 0.2, 0))
        if (!toss.hit) to.add(new THREE.Vector3(toss.wide === 'left' ? -1.2 : toss.wide === 'right' ? 1.2 : 0, toss.wide === 'short' ? -1.6 : -0.4, 0))
        tr.position.lerpVectors(from, to, t)
        tr.position.y += Math.sin(t * Math.PI) * 1.2
      }
    }
  })
  if (toque)
    return (
      <>
        <group ref={g}>
          {/* the pompom (wobbles) first, so it's children[0] */}
          <group>
            <mesh material={KNIT_BAND} position={[0, 0.3, 0]}>
              <icosahedronGeometry args={[0.06, 1]} />
            </mesh>
          </group>
          <mesh material={KNIT} position={[0, 0.15, 0]} castShadow>
            <coneGeometry args={[0.13, 0.26, 8]} />
          </mesh>
          <mesh material={KNIT_BAND} position={[0, 0.04, 0]}>
            <cylinderGeometry args={[0.135, 0.135, 0.07, 10]} />
          </mesh>
        </group>
        <mesh ref={treat} material={SNOWBALL} visible={false}>
          <icosahedronGeometry args={[0.1, 0]} />
        </mesh>
      </>
    )
  return (
    <>
      <group ref={g}>
        {/* the tail (twitches) first, so it's children[0] */}
        <mesh material={FUR} position={[-0.2, 0.22, 0]} rotation={[0, 0, 0.6]} scale={[0.04, 0.22, 0.04]}>
          <cylinderGeometry args={[1, 1, 1, 5]} />
        </mesh>
        <mesh material={FUR} position={[0, 0.16, 0]} scale={[0.22, 0.13, 0.12]} castShadow>
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
        <mesh material={FUR} position={[0.2, 0.28, 0]} scale={[0.1, 0.09, 0.1]}>
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
        <mesh material={BIB} position={[0.16, 0.18, 0]} scale={[0.06, 0.07, 0.07]}>
          <icosahedronGeometry args={[1, 1]} />
        </mesh>
        {[0.05, -0.05].map((z) => (
          <mesh key={z} material={FUR} position={[0.2, 0.38, z]} scale={[0.035, 0.06, 0.035]}>
            <coneGeometry args={[1, 1, 4]} />
          </mesh>
        ))}
      </group>
      <mesh ref={treat} material={TREAT} visible={false}>
        <icosahedronGeometry args={[0.07, 0]} />
      </mesh>
    </>
  )
}

const SNOW = new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 1, flatShading: true })
const HIDE = new THREE.Matrix4().makeScale(0, 0, 0)

/** The snow on the stop: a cell of it per half metre, each gone once scraped. */
function SnowPatch() {
  const s = snow.now
  const mesh = useRef<THREE.InstancedMesh>(null)
  const geo = useMemo(() => new THREE.BoxGeometry(CELL * 1.02, 0.14, CELL * 1.02), [])
  const shown = useRef(-1)
  useFrame(() => {
    const im = mesh.current
    if (!im || !s) return
    const left = s.left.reduce((a, v) => a + v, 0)
    if (left === shown.current) return
    shown.current = left
    const m = new THREE.Matrix4()
    for (let r = 0; r < s.rows; r++)
      for (let c = 0; c < s.cols; c++) {
        const i = r * s.cols + c
        // a little lumpy: each cell a touch taller or shorter
        const h = 0.85 + (((c * 7 + r * 13) % 5) / 5) * 0.4
        m.makeScale(1, h, 1).setPosition(s.x0 + (c + 0.5) * CELL, 0.07 * h, s.z0 + (r + 0.5) * CELL)
        im.setMatrixAt(i, s.left[i] ? m : HIDE)
      }
    im.instanceMatrix.needsUpdate = true
  })
  if (!s) return null
  return <instancedMesh ref={mesh} args={[geo, SNOW, s.cols * s.rows]} receiveShadow frustumCulled={false} />
}
