// Shared constants with no physics-engine import, so the first paint doesn't wait for the physics WASM.

export const RUN = 6.0
export const WALK = 3.2

export const G_GROUND = 0
export const G_BUILDING = 1
export const G_PROP = 2
export const G_PLAYER = 3
const G_CAMERA_QUERY = 4

const mask = (groups: number[]) => groups.reduce((m, g) => m | (1 << g), 0)
/** Rapier interaction groups: upper 16 bits = memberships, lower 16 bits = filter (default: everything). */
export const groups = (memberships: number[], filters?: number[]) =>
  ((mask(memberships) << 16) | (filters ? mask(filters) : 0xffff)) >>> 0

/** query groups for the camera: only buildings block it */
export const CAM_QUERY_GROUPS = groups([G_CAMERA_QUERY], [G_BUILDING])

/**
 * The game's fiction on top of the real block: Lam's Variety, the corner store of the Step 3 missions, takes the
 * place of the real store on the Queen & Bathurst north-east corner (see streetLife.ts).
 */
export const LAMS = "Lam's Variety"
