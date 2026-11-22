// Stand-ins for the tall blocks of map tiles that aren't drawn: from Queen West, downtown's towers are a kilometre
// and more away, well past the tiles streamed in around the camera. Plain boxes in the skyline's look (haze colour,
// a few lit windows, not fogged), all in one draw call; a tile's boxes are hidden (collapsed in the vertex shader)
// while the tile's real buildings are drawn.

import { useEffect, useMemo } from 'react'
import * as THREE from 'three'
import { DATA } from '../level'
import { TOD } from '../timeOfDay'
import { useShownTiles } from './tiles'
import { skylineMaterial } from './Skyline'

const KEYS = Object.keys(DATA.far)

/** Every tile's boxes in one geometry; `slot` says which tile (its index in KEYS) each vertex belongs to. */
function boxes() {
  const pos: number[] = []
  const nrm: number[] = []
  const uv: number[] = []
  const slot: number[] = []
  let k = 0
  const quad = (a: number[], b: number[], c: number[], d: number[], n: number[], u: number, v: number) => {
    const uvs = [
      [0, 0],
      [u, 0],
      [u, v],
      [0, v],
    ]
    const p = [a, b, c, d]
    for (const q of [0, 1, 2, 0, 2, 3]) {
      pos.push(...p[q])
      nrm.push(...n)
      uv.push(...uvs[q])
      slot.push(k)
    }
  }
  for (; k < KEYS.length; k++)
    for (const [x, z, w, d, h] of DATA.far[KEYS[k]]) {
      const x0 = x - w / 2
      const x1 = x + w / 2
      const z0 = z - d / 2
      const z1 = z + d / 2
      const V = h / 60
      quad([x0, 0, z1], [x1, 0, z1], [x1, h, z1], [x0, h, z1], [0, 0, 1], w / 30, V)
      quad([x1, 0, z0], [x0, 0, z0], [x0, h, z0], [x1, h, z0], [0, 0, -1], w / 30, V)
      quad([x1, 0, z1], [x1, 0, z0], [x1, h, z0], [x1, h, z1], [1, 0, 0], d / 30, V)
      quad([x0, 0, z0], [x0, 0, z1], [x0, h, z1], [x0, h, z0], [-1, 0, 0], d / 30, V)
      quad([x0, h, z1], [x1, h, z1], [x1, h, z0], [x0, h, z0], [0, 1, 0], 0, 0)
    }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('slot', new THREE.Float32BufferAttribute(slot, 1))
  g.computeBoundingSphere()
  return g
}

/** The skyline's material, plus a one-row texture of which tiles are hidden (1) that the vertex shader reads. */
function farMaterial() {
  const hidden = new THREE.DataTexture(new Uint8Array(KEYS.length * 4), KEYS.length, 1, THREE.RGBAFormat)
  const m = skylineMaterial(TOD.skyline)
  m.onBeforeCompile = (sh) => {
    sh.uniforms.hiddenTiles = { value: hidden }
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nattribute float slot;\nuniform sampler2D hiddenTiles;`)
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>\nif (texture2D(hiddenTiles, vec2((slot + 0.5) / ${KEYS.length}.0, 0.5)).r > 0.5) gl_Position = vec4(0.0, 0.0, 2.0, 1.0);`,
      )
  }
  m.customProgramCacheKey = () => 'far-towers'
  return { m, hidden }
}

export function FarTowers() {
  const shown = useShownTiles()
  const geo = useMemo(boxes, [])
  const { m, hidden } = useMemo(farMaterial, [])
  useEffect(() => {
    const on = new Set(shown)
    const px = hidden.image.data as Uint8Array
    KEYS.forEach((k, i) => (px[i * 4] = on.has(k) ? 255 : 0))
    hidden.needsUpdate = true
  }, [shown, hidden])
  return <mesh geometry={geo} material={m} frustumCulled={false} />
}
