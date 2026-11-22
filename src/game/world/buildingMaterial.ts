// One material for every building on the map. All facade looks (brick, stucco, tower and house, in each wall
// colour) share one atlas texture whose alpha channel holds the lit-window mask; roofs and trim use its white slot
// and their vertex colour. Per-vertex attributes pick the atlas slot (aTile) and the playable building (aBid); a
// faded building is dithered away using its texel in the fade texture, so fading needs no per-building meshes.

import * as THREE from 'three'
import { SKY_UNIFORMS } from '../timeOfDay'
import { BRICK, emissiveCanvas, FACADE_PX, facadeCanvas, HOUSE, STUCCO, TOWER, type FacadeKind } from './facades'

const COLS = 8
const ROWS = 4
const [SW, SH] = FACADE_PX
const AW = SW * COLS
const AH = SH * ROWS

export type FacadeAtlas = {
  texture: THREE.DataTexture
  /** atlas origin (u, v) of a facade look */
  slot: (kind: FacadeKind, wall: number) => [number, number]
  /** origin of the plain white slot (roofs and trim: vertex colour only) */
  white: [number, number]
}

const LOOKS: [FacadeKind, number[]][] = [
  ['brick', BRICK],
  ['stucco', STUCCO],
  ['tower', TOWER],
  ['house', HOUSE],
]

export function facadeAtlas(): FacadeAtlas {
  const base = document.createElement('canvas')
  base.width = AW
  base.height = AH
  const glow = document.createElement('canvas')
  glow.width = AW
  glow.height = AH
  const b = base.getContext('2d')!
  const g = glow.getContext('2d')!
  g.fillStyle = '#000'
  g.fillRect(0, 0, AW, AH)
  const index = new Map<string, number>()
  let n = 0
  for (const [kind, pal] of LOOKS) {
    const lit = emissiveCanvas(kind)
    for (const wall of pal) {
      const x = (n % COLS) * SW
      const y = Math.floor(n / COLS) * SH
      b.drawImage(facadeCanvas(kind, wall, wall % 9973), x, y)
      g.drawImage(lit, x, y)
      index.set(`${kind}:${wall}`, n++)
    }
  }
  const whiteSlot = n
  b.fillStyle = '#fff'
  b.fillRect((whiteSlot % COLS) * SW, Math.floor(whiteSlot / COLS) * SH, SW, SH)
  // compose RGB + lit mask (alpha 0.5..1, so the browser never premultiplies colour away), flipped so v=0 is the
  // bottom of each facade like a normal texture
  const rgb = b.getImageData(0, 0, AW, AH).data
  const lit = g.getImageData(0, 0, AW, AH).data
  const data = new Uint8Array(AW * AH * 4)
  for (let y = 0; y < AH; y++) {
    const src = (AH - 1 - y) * AW * 4
    const dst = y * AW * 4
    for (let x = 0; x < AW * 4; x += 4) {
      data[dst + x] = rgb[src + x]
      data[dst + x + 1] = rgb[src + x + 1]
      data[dst + x + 2] = rgb[src + x + 2]
      data[dst + x + 3] = 128 + (Math.max(lit[src + x], lit[src + x + 1], lit[src + x + 2]) >> 1)
    }
  }
  const texture = new THREE.DataTexture(data, AW, AH, THREE.RGBAFormat)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter
  texture.anisotropy = 4
  texture.needsUpdate = true
  const origin = (k: number): [number, number] => [(k % COLS) / COLS, (ROWS - 1 - Math.floor(k / COLS)) / ROWS]
  return {
    texture,
    slot: (kind, wall) => origin(index.get(`${kind}:${wall}`) ?? whiteSlot),
    white: origin(whiteSlot),
  }
}

/** The shared building material: atlas facades, lit windows at night, dithered fades. */
export function batchedBuildingMaterial(atlas: FacadeAtlas, fade: THREE.DataTexture) {
  const m = new THREE.MeshStandardMaterial({ map: atlas.texture, vertexColors: true, roughness: 0.85 })
  m.onBeforeCompile = (s) => {
    s.uniforms.uFade = { value: fade }
    s.uniforms.uFadeW = { value: fade.image.width }
    s.uniforms.uWin = SKY_UNIFORMS.uWin
    s.uniforms.uSnow = SKY_UNIFORMS.uSnow
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nattribute float aBid;\nvarying vec2 vTile;\nvarying float vBid;\nvarying float vUp;')
      .replace('#include <uv_vertex>', '#include <uv_vertex>\nvTile = aTile;\nvBid = aBid;')
      // how much a surface faces up (roofs, cornices), for lying snow
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = normalize((modelMatrix * vec4(objectNormal, 0.0)).xyz).y;')
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec2 vTile;
varying float vBid;
uniform sampler2D uFade;
uniform float uFadeW;
uniform float uWin;
uniform float uSnow;
varying float vUp;
float bayer4(vec2 p) {
  ivec2 q = ivec2(mod(p, 4.0));
  int i = q.x + q.y * 4;
  float m[16] = float[16](0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
  return (m[i] + 0.5) / 16.0;
}`,
      )
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
if (vBid >= 0.0) {
  float f = texture2D(uFade, vec2((vBid + 0.5) / uFadeW, 0.5)).r;
  if (f < 0.995 && bayer4(gl_FragCoord.xy) > f) discard;
}`,
      )
      .replace(
        '#include <map_fragment>',
        `vec2 tSize = vec2(${(1 / COLS).toFixed(6)}, ${(1 / ROWS).toFixed(6)});
vec4 facade = textureGrad(map, vTile + fract(vMapUv) * tSize, dFdx(vMapUv) * tSize, dFdy(vMapUv) * tSize);
diffuseColor.rgb *= facade.rgb;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.97), uSnow * smoothstep(0.55, 0.9, vUp));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance = vec3(1.0, 0.68, 0.36) * clamp((facade.a - 0.5) * 2.0, 0.0, 1.0) * uWin;',
      )
  }
  m.customProgramCacheKey = () => 'batched-building'
  return m
}
