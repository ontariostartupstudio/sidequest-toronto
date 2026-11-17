import type * as THREE from 'three'

/** Distance along `dir` from `target` at which the camera is outside every building. Set by the physics layer. */
export type CamBlock = (target: THREE.Vector3, dir: THREE.Vector3, dist: number) => number
export const camQuery: { allowed: CamBlock | null } = { allowed: null }
