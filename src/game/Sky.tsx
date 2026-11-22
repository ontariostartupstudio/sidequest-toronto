// Sun (with shadows that follow the player), sky fill light, and clouds.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { CENTRE, HALF_LENGTH } from './level'
import { player } from './runtime'
import { GRAPHICS } from './store'
import { TOD } from './timeOfDay'

/** Shadows cover this many metres around the player; the shadow map is spent where the camera looks. */
const SHADOW_HALF = 38

export function SkyLights() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const [sc, si, sp] = TOD.sun
  const dir = useMemo(() => new THREE.Vector3(...sp).normalize(), [sp])
  const big = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) > 700
  useEffect(() => {
    const l = sun.current
    if (!l) return
    const c = l.shadow.camera
    c.left = -SHADOW_HALF
    c.right = SHADOW_HALF
    c.top = SHADOW_HALF
    c.bottom = -SHADOW_HALF
    c.near = 1
    c.far = 260
    c.updateProjectionMatrix()
    l.shadow.mapSize.set(big ? 2048 : 1024, big ? 2048 : 1024)
    l.shadow.bias = -0.0004
    l.shadow.normalBias = 0.04
  }, [big])
  useFrame(() => {
    const l = sun.current
    if (!l) return
    // follow the player in whole texels so shadow edges don't shimmer as the camera moves
    const texel = (SHADOW_HALF * 2) / l.shadow.mapSize.x
    const px = Math.round(player.pos.x / texel) * texel
    const pz = Math.round(player.pos.z / texel) * texel
    l.target.position.set(px, 0, pz)
    l.position.set(px + dir.x * 120, dir.y * 120, pz + dir.z * 120)
    l.target.updateMatrixWorld()
  })
  return (
    <>
      <hemisphereLight args={[TOD.hemi[0], TOD.hemi[1], TOD.hemi[2]]} />
      <directionalLight ref={sun} intensity={si} color={sc} castShadow={TOD.shadows && GRAPHICS === 'high'} />
    </>
  )
}

/** A few low-poly cumulus clouds high over the block. */
export function Clouds() {
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), [])
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ color: TOD.cloud, roughness: 1, flatShading: true, fog: false, emissive: TOD.cloud, emissiveIntensity: 0.25 }),
    [],
  )
  const puffs = useMemo(() => {
    let seed = 21
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const out: { p: [number, number, number]; s: [number, number, number] }[] = []
    for (let c = 0; c < 14; c++) {
      const ang = rnd() * Math.PI * 2
      const r = HALF_LENGTH * 0.4 + rnd() * (HALF_LENGTH + 330)
      const cx = CENTRE[0] + Math.cos(ang) * r
      const cz = CENTRE[1] + Math.sin(ang) * r
      const cy = 110 + rnd() * 70
      const n = 4 + Math.floor(rnd() * 4)
      for (let k = 0; k < n; k++) {
        const s = 9 + rnd() * 12
        out.push({ p: [cx + (k - n / 2) * s * 0.9, cy + rnd() * 4, cz + (rnd() - 0.5) * s], s: [s * 1.3, s * 0.7, s] })
      }
    }
    return out
  }, [])
  if (!TOD.clouds) return null
  return (
    <group>
      {puffs.map((q, i) => (
        <mesh key={i} geometry={geo} material={mat} position={q.p} scale={q.s} />
      ))}
    </group>
  )
}
