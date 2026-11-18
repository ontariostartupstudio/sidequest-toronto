// Shared state other systems need from the buildings: per-building fades (the camera fades whatever blocks the view
// of the player) and the meshes that sight lines and taps are tested against.

import * as THREE from 'three'

/**
 * Fade state of every playable building, by index into BUILDINGS. The batched building material reads `tex`
 * (one texel per building) and dithers a faded building away, so fading needs no per-building meshes.
 */
export const buildingFade = {
  n: 0,
  fade: new Float32Array(0),
  target: new Float32Array(0),
  /** stays faded until this time (ms) even if no sight line touches it any more, so it can't flicker */
  hold: new Float64Array(0),
  tex: null as THREE.DataTexture | null,
  /** batched meshes holding the playable buildings (triangle -> building in userData.bids) */
  meshes: [] as THREE.Mesh[],
}

export function initFades(n: number) {
  const w = Math.max(1, 2 ** Math.ceil(Math.log2(n)))
  const data = new Uint8Array(w * 4).fill(255)
  const tex = new THREE.DataTexture(data, w, 1, THREE.RGBAFormat)
  tex.magFilter = tex.minFilter = THREE.NearestFilter
  tex.needsUpdate = true
  Object.assign(buildingFade, {
    n,
    fade: new Float32Array(n).fill(1),
    target: new Float32Array(n).fill(1),
    hold: new Float64Array(n),
    tex,
  })
  return tex
}

/** The playable building a raycast hit landed on, or -1 (context blocks, or not a building mesh). */
export function buildingAt(hit: THREE.Intersection) {
  const bids = hit.object.userData.bids as Int32Array | undefined
  return bids && hit.faceIndex != null ? bids[hit.faceIndex] : -1
}

/** Solid-looking meshes a tap should land on but that never fade (the blocks around the playable area). */
export const tapTargets: THREE.Mesh[] = []

/** Stable 0..1 hash of a string or number (per-building variety that survives reloads). */
export function hash(s: string | number) {
  let h = 2166136261
  const str = String(s)
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}
