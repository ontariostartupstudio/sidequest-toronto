// Distant downtown skyline and the CN Tower, at their true angular size as seen from the block, pulled in so
// they sit inside the camera's range. Not fogged: the haze colour does that job.

import { useMemo } from 'react'
import * as THREE from 'three'
import { type Pt } from '../geom'
import { CENTRE, DATA, HALF_LENGTH } from '../level'
import { bindSky, type SkyState } from '../timeOfDay'

// ---------- skyline + CN Tower: true angular size from the block, pulled in so they sit inside the camera range ----------
const SKY_C: Pt = CENTRE
/** the shell the far towers are pulled into: just beyond every block that's drawn for real (world/FarTowers.tsx
 * stands in for the tall ones of those while they're out of range) */
const SHELL_IN = HALF_LENGTH + 100
const SHELL_OUT = SHELL_IN + 130
const SKY_MAX_D = 3300

/** Where a far-away point is drawn, and how much it is scaled, so it looks the same size from the block. */
function pullIn(x: number, z: number) {
  const dx = x - SKY_C[0]
  const dz = z - SKY_C[1]
  const d = Math.hypot(dx, dz)
  if (d <= SHELL_IN) return { x, z, s: 1 }
  const nd = SHELL_IN + ((SHELL_OUT - SHELL_IN) * Math.min(1, (d - SHELL_IN) / (SKY_MAX_D - SHELL_IN)))
  const s = nd / d
  return { x: SKY_C[0] + dx * s, z: SKY_C[1] + dz * s, s }
}

function skylineTexture() {
  const cv = document.createElement('canvas')
  cv.width = 64
  cv.height = 128
  const c = cv.getContext('2d')!
  c.fillStyle = '#000'
  c.fillRect(0, 0, 64, 128)
  let seed = 11
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let y = 4; y < 124; y += 8)
    for (let x = 4; x < 60; x += 8)
      if (rnd() < 0.3) {
        c.fillStyle = rnd() < 0.8 ? '#ffd890' : '#bfe0ff'
        c.fillRect(x, y, 4, 5)
      }
  const t = new THREE.CanvasTexture(cv)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

/** The far towers' look: haze-coloured, a scatter of lit windows, not fogged (the haze colour does that). */
/** In thick fog the far skyline is gone (it isn't fogged itself: its haze colour stands in for distance). */
const inFog = (s: SkyState) => s.fogFar < 200

export function skylineMaterial() {
  const m = new THREE.MeshStandardMaterial({
    emissive: 0xffffff,
    emissiveMap: skylineTexture(),
    roughness: 0.85,
    flatShading: true,
    fog: false,
  })
  bindSky(m, (s) => {
    m.color.copy(s.haze)
    m.emissiveIntensity = s.skyline
    m.visible = !inFog(s)
  })
  return m
}

export function Skyline() {
  const { geo, mat, tower, towerMats } = useMemo(() => {
    const pos: number[] = []
    const uv: number[] = []
    const nrm: number[] = []
    const face = (corners: number[][], n: number[], uvs: number[][]) => {
      for (const k of [0, 1, 2, 0, 2, 3]) {
        pos.push(...corners[k])
        nrm.push(...n)
        uv.push(...uvs[k])
      }
    }
    // From the street only the tallest towers in each direction show; keep the 4 tallest (by angular height)
    // per 0.75° of bearing, and only the faces that turn towards the block.
    const bins = new Map<number, { b: (typeof DATA.skyline)[number]; k: number }[]>()
    for (const b of DATA.skyline) {
      const dx = b.x - SKY_C[0]
      const dz = b.z - SKY_C[1]
      const dist = Math.hypot(dx, dz)
      if (dist <= SHELL_IN) continue // close ones are already drawn as context blocks
      const key = Math.floor((Math.atan2(dz, dx) * 180) / Math.PI / 0.75)
      const list = bins.get(key) ?? []
      list.push({ b, k: b.h / dist })
      bins.set(key, list)
    }
    const kept = [...bins.values()].flatMap((l) => l.sort((a, c) => c.k - a.k).slice(0, 4).map((q) => q.b))
    for (const b of kept) {
      const p = pullIn(b.x, b.z)
      const w = (b.w / 2) * p.s
      const d = (b.d / 2) * p.s
      const h = b.h * p.s
      if (Math.max(w, d) < 0.6) continue
      const x0 = p.x - w
      const x1 = p.x + w
      const z0 = p.z - d
      const z1 = p.z + d
      const U = (len: number) => len / p.s / 30
      const V = h / p.s / 60
      const toBlockX = SKY_C[0] - p.x
      const toBlockZ = SKY_C[1] - p.z
      if (toBlockZ > 0) face([[x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1]], [0, 0, 1], [[0, 0], [U(2 * w), 0], [U(2 * w), V], [0, V]])
      else face([[x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0]], [0, 0, -1], [[0, 0], [U(2 * w), 0], [U(2 * w), V], [0, V]])
      if (toBlockX > 0) face([[x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1]], [1, 0, 0], [[0, 0], [U(2 * d), 0], [U(2 * d), V], [0, V]])
      else face([[x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0]], [-1, 0, 0], [[0, 0], [U(2 * d), 0], [U(2 * d), V], [0, V]])
      face([[x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0]], [0, 1, 0], [[0, 0], [0, 0], [0, 0], [0, 0]])
    }
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.computeBoundingSphere()
    const m = skylineMaterial()
    // CN Tower, in the same pulled-in frame
    const [tx, tz] = DATA.landmarks.cnTower
    const t = pullIn(tx, tz)
    const conc = new THREE.MeshStandardMaterial({ roughness: 0.8, flatShading: true, fog: false })
    bindSky(conc, (s) => conc.color.copy(s.haze))
    const pod = new THREE.MeshStandardMaterial({ color: 0x9aa6b4, roughness: 0.6, flatShading: true, fog: false })
    const ring = new THREE.MeshStandardMaterial({ color: 0x9fd9ff, emissive: 0x9fd9ff, fog: false })
    bindSky(ring, (s) => {
      ring.emissiveIntensity = s.skyline + 0.2
    })
    const tip = new THREE.MeshBasicMaterial({ color: 0xff3b3b, fog: false })
    for (const tm of [conc, pod, ring, tip]) bindSky(tm, (s) => {
      tm.visible = !inFog(s)
    })
    return { geo: g, mat: m, tower: { x: t.x, z: t.z, s: t.s }, towerMats: { conc, pod, ring, tip } }
  }, [])
  const s = tower.s
  return (
    <group>
      <mesh geometry={geo} material={mat} />
      {/* real CN Tower proportions in metres: shaft to the main pod at 342 m, SkyPod at 447 m, antenna tip at 553 m */}
      <group position={[tower.x, 0, tower.z]} scale={s}>
        <mesh position={[0, 170, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[7, 30, 340, 6]} />
        </mesh>
        <mesh position={[0, 342, 0]} material={towerMats.pod}>
          <cylinderGeometry args={[36, 26, 26, 16]} />
        </mesh>
        <mesh position={[0, 345, 0]} material={towerMats.ring}>
          <cylinderGeometry args={[36.5, 36.5, 6, 24]} />
        </mesh>
        <mesh position={[0, 400, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[6, 7, 110, 6]} />
        </mesh>
        <mesh position={[0, 447, 0]} material={towerMats.pod}>
          <cylinderGeometry args={[10, 10, 12, 12]} />
        </mesh>
        <mesh position={[0, 500, 0]} material={towerMats.conc}>
          <cylinderGeometry args={[2, 5, 106, 6]} />
        </mesh>
        <mesh position={[0, 554, 0]} material={towerMats.tip}>
          <sphereGeometry args={[3, 8, 6]} />
        </mesh>
      </group>
    </group>
  )
}
