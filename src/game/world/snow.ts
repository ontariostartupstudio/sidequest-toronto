// Lying snow on a standard material: its colour is pulled towards snow by the sky's cover (shared uniform) times how
// much this surface holds (`weight`: sidewalks less than yards, roads hardly). Added when the material is made, so
// the shader is the same with or without snow and snow arriving mid-game compiles nothing.

import * as THREE from 'three'
import { SKY_UNIFORMS } from '../timeOfDay'

export const SNOW_GLSL = 'vec3(0.93, 0.95, 0.97)'

export function snowy(m: THREE.MeshStandardMaterial, weight: number) {
  const w = { value: weight }
  m.onBeforeCompile = (s) => {
    s.uniforms.uSnow = SKY_UNIFORMS.uSnow
    s.uniforms.uSnowW = w
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow;\nuniform float uSnowW;')
      .replace('#include <map_fragment>', `#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, ${SNOW_GLSL}, uSnow * uSnowW);`)
  }
  m.customProgramCacheKey = () => 'snowy'
  return m
}
