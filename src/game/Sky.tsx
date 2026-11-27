// Sun (with shadows that follow the player), sky fill light, clouds, and the director that moves the sky on.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { CENTRE, HALF_LENGTH } from './level'
import { player } from './runtime'
import { GRAPHICS, settings } from './store'
import { FOG_CLEAR, LOOKS, nightness, sky, skyCss, stepSky } from './timeOfDay'

/** Shadows cover this many metres around the player; the shadow map is spent where the camera looks. */
const SHADOW_HALF = 38

/**
 * Underground (the PATH, the station platforms) it's always lit like the middle of the day: indoor light doesn't
 * follow the sky, the night or the rain outside.
 */
const D = LOOKS.day
const INDOOR = {
  hemiSky: new THREE.Color(D.hemi[0]),
  hemiGround: new THREE.Color(D.hemi[1]),
  hemiI: D.hemi[2],
  sunColor: new THREE.Color(D.sun[0]),
  sunI: D.sun[1],
  sunDir: new THREE.Vector3(...D.sunPos).normalize(),
  fog: new THREE.Color(D.fog),
  exposure: D.exposure,
}
const indoors = () => player.level !== 'street'

export function SkyLights() {
  const sun = useRef<THREE.DirectionalLight>(null)
  const hemi = useRef<THREE.HemisphereLight>(null)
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
    const h = hemi.current
    if (!l || !h) return
    const lit = indoors() ? INDOOR : sky
    h.color.copy(lit.hemiSky)
    h.groundColor.copy(lit.hemiGround)
    h.intensity = lit.hemiI
    l.color.copy(lit.sunColor)
    l.intensity = lit.sunI
    l.shadow.intensity = indoors() ? D.shadow : sky.shadow
    const dir = lit.sunDir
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
      <hemisphereLight ref={hemi} />
      <directionalLight ref={sun} castShadow={GRAPHICS === 'high'} />
    </>
  )
}

/** A few low-poly cumulus clouds high over the block. */
export function Clouds() {
  const geo = useMemo(() => new THREE.IcosahedronGeometry(1, 1), [])
  const mat = useMemo(
    () => new THREE.MeshStandardMaterial({ roughness: 1, flatShading: true, fog: false, emissiveIntensity: 0.25 }),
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
  const group = useRef<THREE.Group>(null)
  const { gl, camera, scene } = useThree()
  // compile the clouds' shader now, while they're still visible: a visit that starts at night hides them on the
  // first frame, and dawn would otherwise compile it mid-game
  useEffect(() => {
    if (group.current) gl.compile(group.current, camera, scene)
  }, [gl, camera, scene])
  useFrame((_, dt) => {
    mat.color.copy(sky.cloud)
    mat.emissive.copy(sky.cloud)
    const g = group.current
    if (!g) return
    // no clouds in the night sky (they'd show as pale lumps); hiding them compiles nothing
    g.visible = nightness(sky) < 0.85
    // drift with the wind: the whole layer turns slowly about the middle of the map
    g.rotation.y += Math.hypot(sky.windX, sky.windZ) * dt * 0.0004
  })
  return (
    // turned about the middle of the map
    <group ref={group} position={[CENTRE[0], 0, CENTRE[1]]}>
      <group position={[-CENTRE[0], 0, -CENTRE[1]]}>
      {puffs.map((q, i) => (
        <mesh key={i} geometry={geo} material={mat} position={q.p} scale={q.s} />
      ))}
      </group>
    </group>
  )
}

/**
 * Moves the sky on every frame: eases it towards Toronto's time (or the pinned look), and applies what isn't a
 * light: fog colour, exposure, and the gradient behind the canvas.
 */
export function SkyDirector() {
  const scene = useThree((s) => s.scene)
  const gl = useThree((s) => s.gl)
  const bg = useRef({ t: 0, css: '' })
  const flash = useRef({ wait: 5, until: 0 })
  useFrame((_, dt) => {
    stepSky(Math.min(dt, 1))
    const fog = scene.fog as THREE.Fog | null
    if (fog) {
      const inside = indoors()
      fog.color.copy(inside ? INDOOR.fog : sky.fog)
      fog.near = inside ? FOG_CLEAR[0] : sky.fogNear
      fog.far = inside ? FOG_CLEAR[1] : sky.fogFar
    }
    // thunder: a distant flash every 8–20 s in a storm (never with Reduce motion)
    const f = flash.current
    f.wait -= dt
    if (sky.storm > 0.5 && !settings.get().reduceMotion && f.wait <= 0) {
      f.wait = 8 + Math.random() * 12
      f.until = performance.now() + 140
    }
    // (no thunder flash underground)
    gl.toneMappingExposure = indoors() ? INDOOR.exposure : sky.exposure * (performance.now() < f.until ? 1.9 : 1)
    // with no shadows to see (night), skip drawing the shadow map; switching the pass off compiles nothing
    gl.shadowMap.autoUpdate = indoors() ? D.shadow > 0.02 : sky.shadow > 0.02
    const b = bg.current
    b.t += dt
    if (b.t < 0.5) return
    b.t = 0
    const css = skyCss()
    if (css === b.css) return
    b.css = css
    const el = gl.domElement.parentElement?.closest<HTMLElement>('#game')
    if (el) el.style.background = css
  })
  return null
}
