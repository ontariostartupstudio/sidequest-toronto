// Rain and snow: one draw call each, in a box that follows the camera. Every drop is placed and moved on the GPU
// (its spot in the box, wrapped as it falls and drifts with the wind), so nothing is updated per drop on the CPU.
// How many fall is a draw range, not a rebuilt buffer, and both shaders are compiled at start, so rain or snow
// arriving mid-game compiles nothing.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { GRAPHICS, settings } from '../store'
import { sky } from '../timeOfDay'

/** The box of falling weather around the camera, metres (x and z, then height). */
const BOX = new THREE.Vector3(28, 22, 28)
const MAX = GRAPHICS === 'high' ? { rain: 1600, snow: 1100 } : { rain: 600, snow: 450 }

function seeds(n: number, perDrop: number) {
  const s = new Float32Array(n * perDrop * 3)
  let r = 7
  const rnd = () => ((r = (r * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < n; i++) {
    const x = rnd()
    const y = rnd()
    const z = rnd()
    for (let k = 0; k < perDrop; k++) s.set([x, y, z], (i * perDrop + k) * 3)
  }
  return s
}

const COMMON = /* glsl */ `
uniform float uTime;
uniform vec3 uOrigin;
uniform vec3 uBox;
uniform vec3 uVel;
attribute vec3 aSeed;
vec3 dropAt(float sway) {
  vec3 p = aSeed * uBox + uVel * uTime;
  p.x += sin(uTime * 0.9 + aSeed.y * 40.0) * sway;
  p.z += cos(uTime * 0.7 + aSeed.x * 40.0) * sway;
  // wrapped into the box around the camera, so drops never run out
  return uOrigin - uBox * 0.5 + mod(p - (uOrigin - uBox * 0.5), uBox);
}`

function rainMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uOrigin: { value: new THREE.Vector3() }, uBox: { value: BOX }, uVel: { value: new THREE.Vector3() }, uColor: { value: new THREE.Color() } },
    vertexShader: /* glsl */ `${COMMON}
attribute float aEnd;
varying float vEnd;
void main() {
  vec3 p = dropAt(0.0);
  // a streak along the drop's motion, as long as it falls in about 1/20 s
  p -= uVel * 0.05 * aEnd;
  vEnd = aEnd;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
varying float vEnd;
void main() { gl_FragColor = vec4(uColor, 0.75 * (1.0 - vEnd * 0.6)); }`,
    transparent: true,
    depthWrite: false,
  })
}

function snowMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uOrigin: { value: new THREE.Vector3() },
      uBox: { value: BOX },
      uVel: { value: new THREE.Vector3() },
      uColor: { value: new THREE.Color() },
      uSize: { value: 1 },
    },
    vertexShader: /* glsl */ `${COMMON}
uniform float uSize;
void main() {
  vec4 mv = viewMatrix * vec4(dropAt(0.6), 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aSeed.y) * 110.0 / max(1.0, -mv.z);
}`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(uColor, smoothstep(0.5, 0.2, d) * 0.9);
}`,
    transparent: true,
    depthWrite: false,
  })
}

export function Precipitation() {
  const { gl, camera, scene, size } = useThree()
  const rain = useRef<THREE.LineSegments>(null)
  const snow = useRef<THREE.Points>(null)
  const { rainGeo, rainMat, snowGeo, snowMat } = useMemo(() => {
    const rainGeo = new THREE.BufferGeometry()
    rainGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds(MAX.rain, 2), 3))
    rainGeo.setAttribute('aEnd', new THREE.BufferAttribute(new Float32Array(MAX.rain * 2).map((_, i) => i % 2), 1))
    // positions come from the shader; three still wants a position attribute to count vertices
    rainGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX.rain * 2 * 3), 3))
    const snowGeo = new THREE.BufferGeometry()
    snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds(MAX.snow, 1), 3))
    snowGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX.snow * 3), 3))
    return { rainGeo, rainMat: rainMaterial(), snowGeo, snowMat: snowMaterial() }
  }, [])
  useEffect(
    () => () => {
      rainGeo.dispose()
      snowGeo.dispose()
      rainMat.dispose()
      snowMat.dispose()
    },
    [rainGeo, snowGeo, rainMat, snowMat],
  )
  const compiled = useRef(false)
  useFrame(({ clock }) => {
    const r = rain.current
    const s = snow.current
    if (!r || !s) return
    // compile both the first time the street is on screen (a visit can start underground), so weather that
    // arrives mid-game never stalls a frame; until then, and after, only what's falling is drawn
    let shown = false
    if (!compiled.current) {
      let onScreen = true
      r.traverseAncestors((a) => {
        if (!a.visible) onScreen = false
      })
      if (onScreen) {
        r.visible = s.visible = true
        gl.compile(r.parent!, camera, scene)
        compiled.current = true
        shown = true
      }
    }
    const reduce = settings.get().reduceMotion ? 0.5 : 1
    const t = clock.elapsedTime * reduce
    // the box sits a little ahead of the camera, where the player looks
    const o = rainMat.uniforms.uOrigin.value as THREE.Vector3
    camera.getWorldDirection(o).multiplyScalar(8).add(camera.position)
    o.y = camera.position.y
    const nRain = Math.round(sky.rain * MAX.rain * reduce)
    r.visible = shown || nRain > 0
    rainGeo.setDrawRange(0, nRain * 2)
    rainMat.uniforms.uTime.value = t
    ;(rainMat.uniforms.uVel.value as THREE.Vector3).set(sky.windX, -9, sky.windZ)
    ;(rainMat.uniforms.uColor.value as THREE.Color).copy(sky.fog).lerp(WHITE, 0.7)
    const nSnow = Math.round(sky.snow * MAX.snow * reduce)
    s.visible = shown || nSnow > 0
    snowGeo.setDrawRange(0, nSnow)
    snowMat.uniforms.uTime.value = t
    ;(snowMat.uniforms.uOrigin.value as THREE.Vector3).copy(o)
    ;(snowMat.uniforms.uVel.value as THREE.Vector3).set(sky.windX * 0.6, -1.1, sky.windZ * 0.6)
    ;(snowMat.uniforms.uColor.value as THREE.Color).copy(WHITE).lerp(sky.fog, 0.15)
    snowMat.uniforms.uSize.value = size.height / 800
  })
  return (
    <group>
      <lineSegments ref={rain} geometry={rainGeo} material={rainMat} frustumCulled={false} renderOrder={3} />
      <points ref={snow} geometry={snowGeo} material={snowMat} frustumCulled={false} renderOrder={3} />
    </group>
  )
}

const WHITE = new THREE.Color(1, 1, 1)
