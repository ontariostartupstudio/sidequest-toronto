// Nathan Phillips Square's pool and its three arches (the paving and lawns are in world/Ground.tsx, the benches are
// street furniture, City Hall is a building from the massing data). The pool is a skating rink in winter, with the
// rink's boards for a rim; the rest of the year it's water. The TORONTO sign stands at the pool's south edge.

import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { triangulate } from '../geom'
import { DATA } from '../level'
import { rinkSeason } from '../missions'
import { gameNow } from '../timeOfDay'

export { rinkSeason }

/** How high the arches rise over the pool. */
export const ARCH_RISE = 9

const CONCRETE = new THREE.MeshStandardMaterial({ color: 0xe6e3dc, roughness: 0.85 })
const BOARDS = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.6 })
const WATER = new THREE.MeshStandardMaterial({ color: 0x4f86a8, roughness: 0.15, metalness: 0.2, side: THREE.DoubleSide })
const ICE = new THREE.MeshStandardMaterial({ color: 0xe4eef4, roughness: 0.25, metalness: 0.05, side: THREE.DoubleSide })
const RIM_H = 0.45
const RIM_W = 0.35

export function Square() {
  const sq = DATA.square
  const ice = rinkSeason(gameNow())
  const geo = useMemo(() => {
    if (!sq) return null
    // the surface: water a little below the rim, ice nearly level with it
    const pos: number[] = []
    const y = ice ? RIM_H - 0.1 : RIM_H - 0.2
    for (const [a, b, c] of triangulate(sq.pool)) for (const k of [a, c, b]) pos.push(sq.pool[k][0], y, sq.pool[k][1])
    const surface = new THREE.BufferGeometry()
    surface.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    surface.computeVertexNormals()
    // the rim: a low wall along each edge
    const rim = sq.pool.map((p, i) => {
      const q = sq.pool[(i + 1) % sq.pool.length]
      const len = Math.hypot(q[0] - p[0], q[1] - p[1])
      return { x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, len: len + RIM_W, ry: -Math.atan2(q[1] - p[1], q[0] - p[0]) }
    })
    // each arch: a shallow parabola foot to foot
    const arches = sq.arches.map(([x0, z0, x1, z1]) => {
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 24; i++) {
        const t = i / 24
        pts.push(new THREE.Vector3(x0 + (x1 - x0) * t, ARCH_RISE * 4 * t * (1 - t), z0 + (z1 - z0) * t))
      }
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.32, 6, false)
    })
    return { surface, rim, arches }
  }, [sq, ice])
  if (!sq || !geo) return null
  return (
    <group>
      <mesh geometry={geo.surface} material={ice ? ICE : WATER} receiveShadow />
      {geo.rim.map((r, i) => (
        <mesh key={i} position={[r.x, RIM_H / 2, r.z]} rotation={[0, r.ry, 0]} material={ice ? BOARDS : CONCRETE} castShadow receiveShadow>
          <boxGeometry args={[r.len, RIM_H, RIM_W]} />
        </mesh>
      ))}
      {geo.arches.map((g, i) => (
        <mesh key={i} geometry={g} material={CONCRETE} castShadow />
      ))}
      <TorontoSign />
    </group>
  )
}

/** The letters, 5 × 7 blocks each, top row first. */
const GLYPHS: Record<string, string[]> = {
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  N: ['#...#', '##..#', '##..#', '#.#.#', '#..##', '#..##', '#...#'],
}
/** Lit up in a run of colours, as the sign often is at night. */
const SIGN_COLOURS = [0xe8443a, 0xf28c28, 0xf2c43a, 0x4fae5a, 0x2fa3a8, 0x3a6fd9, 0x8a52c9]
export const SIGN = { word: 'TORONTO', cell: 0.42, gap: 0.5, depth: 0.5, centre: { x: 1751.5, z: -79.6 } }
/** Where each block of the sign sits (x along the sign, y up), and its letter's index. */
export function signBlocks() {
  const out: { x: number; y: number; letter: number }[] = []
  const pitch = 5 * SIGN.cell + SIGN.gap
  const x0 = SIGN.centre.x - (SIGN.word.length * pitch - SIGN.gap) / 2
  ;[...SIGN.word].forEach((ch, li) => {
    GLYPHS[ch].forEach((row, r) =>
      [...row].forEach((c, k) => {
        if (c === '#') out.push({ x: x0 + li * pitch + (k + 0.5) * SIGN.cell, y: (6 - r + 0.5) * SIGN.cell, letter: li })
      }),
    )
  })
  return out
}

const SIGN_MAT = new THREE.MeshBasicMaterial({ color: 0xffffff })

/** The TORONTO sign: block letters at the pool's south edge, facing Queen (inside the pool's outline, so off the walkable paving). */
function TorontoSign() {
  const blocks = useMemo(signBlocks, [])
  const geo = useMemo(() => new THREE.BoxGeometry(SIGN.cell * 0.98, SIGN.cell * 0.98, SIGN.depth), [])
  const ref = useRef<THREE.InstancedMesh>(null)
  useLayoutEffect(() => {
    const im = ref.current
    if (!im) return
    const m = new THREE.Matrix4()
    const c = new THREE.Color()
    blocks.forEach((b, i) => {
      im.setMatrixAt(i, m.makeTranslation(b.x, b.y, SIGN.centre.z))
      im.setColorAt(i, c.setHex(SIGN_COLOURS[b.letter % SIGN_COLOURS.length]))
    })
    im.instanceMatrix.needsUpdate = true
    if (im.instanceColor) im.instanceColor.needsUpdate = true
  }, [blocks])
  return <instancedMesh ref={ref} args={[geo, SIGN_MAT, blocks.length]} castShadow />
}
