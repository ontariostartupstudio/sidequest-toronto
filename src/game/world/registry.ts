// Meshes other systems need to find: buildings that fade out of the camera's way, and solid meshes a tap lands on.

import type * as THREE from 'three'

export type Occluder = {
  mesh: THREE.Mesh
  mats: THREE.MeshStandardMaterial[]
  fade: number
  target: number
  /** stays faded until this time (ms) even if the camera ray stops touching it, so it can't flicker */
  holdUntil: number
}

export const occluders: Occluder[] = []

/** Solid-looking meshes a tap should land on but that never fade (the blocks around the playable area). */
export const tapTargets: THREE.Mesh[] = []

/** Stable 0..1 hash of a string or number (per-building variety that survives reloads). */
export function hash(s: string | number) {
  let h = 2166136261
  const str = String(s)
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619)
  return (h >>> 0) / 4294967296
}
