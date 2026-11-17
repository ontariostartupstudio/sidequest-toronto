// Grey-box layout of one Queen St W–style block (Step 1 of Phase 0).
// Coordinates are metres. +x = east, -z = north, y = up. Queen St runs along x.
// The same obstacle list feeds the physics colliders and the nav grid, so they can never disagree.

export type Box = {
  id: string
  /** centre x/z and half sizes; y is the base height */
  x: number
  z: number
  hx: number
  hz: number
  h: number
  y?: number
  kind: 'building' | 'prop' | 'slab'
  shade?: number
}

export type MarkerKind = 'city' | 'nb' | 'sp'

export type MarkerDef = {
  id: string
  kind: MarkerKind
  glyph: string
  title: string
  desc: string
  x: number
  z: number
}

export const BOUNDS = { minX: -75, maxX: 75, minZ: -40, maxZ: 36 }
export const SPAWN = { x: -30, z: -8, yaw: -Math.PI / 2 } // facing east
export const SIDEWALK_H = 0.15

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function row(
  out: Box[],
  rnd: () => number,
  prefix: string,
  x0: number,
  x1: number,
  z0: number,
  z1: number,
  hMin: number,
  hMax: number,
) {
  let x = x0
  let i = 0
  while (x < x1 - 0.5) {
    let w = 6 + Math.floor(rnd() * 6)
    if (x1 - (x + w) < 5) w = x1 - x
    const h = hMin + Math.round(rnd() * (hMax - hMin))
    out.push({
      id: `${prefix}${i++}`,
      x: x + w / 2,
      z: (z0 + z1) / 2,
      hx: w / 2,
      hz: (z1 - z0) / 2,
      h,
      kind: 'building',
      shade: 0.72 + rnd() * 0.18,
    })
    x += w
  }
}

function buildLevel(): Box[] {
  const rnd = mulberry32(416)
  const out: Box[] = []
  // North side of Queen: frontage at z=-10, rear lane z -34..-28, walkway gap at x -21.5..-18.5
  row(out, rnd, 'n-a', -70, -21.5, -28, -10, 8, 14)
  row(out, rnd, 'n-b', -18.5, 22, -28, -10, 8, 15)
  row(out, rnd, 'n-c', 38, 70, -28, -10, 9, 16)
  // Garages across the rear lane
  row(out, rnd, 'g', -75, 22, -40, -34, 3, 4)
  row(out, rnd, 'g2', 38, 75, -40, -34, 3, 4)
  // South side: park on the west end, shops, a tall tower on the side-street corner
  row(out, rnd, 's-a', -40, 22, 10, 36, 7, 13)
  out.push({ id: 'tower', x: 44, z: 19, hx: 6, hz: 9, h: 34, kind: 'building', shade: 0.66 })
  row(out, rnd, 's-b', 50, 70, 10, 36, 8, 14)
  // West and east edges close the block visually
  out.push({ id: 'w-n', x: -72.5, z: -19, hx: 2.5, hz: 9, h: 10, kind: 'building', shade: 0.7 })
  out.push({ id: 'e-n', x: 72.5, z: -19, hx: 2.5, hz: 9, h: 10, kind: 'building', shade: 0.7 })

  // Sidewalk slabs (walkable, raised a kerb's height)
  const slab = (id: string, x0: number, x1: number, z0: number, z1: number) =>
    out.push({ id, x: (x0 + x1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hz: (z1 - z0) / 2, h: SIDEWALK_H, kind: 'slab' })
  slab('sw-n1', -75, 26, -10, -6)
  slab('sw-n2', 34, 75, -10, -6)
  slab('sw-s1', -75, 26, 6, 10)
  slab('sw-s2', 34, 75, 6, 10)
  slab('sw-x1', 22, 26, -28, -10)
  slab('sw-x2', 34, 38, -28, -10)
  slab('sw-x3', 22, 26, 10, 36)
  slab('sw-x4', 34, 38, 10, 36)

  // Street furniture (obstacles the player walks around)
  const prop = (id: string, x: number, z: number, hx: number, hz: number, h: number) =>
    out.push({ id, x, z, hx, hz, h, y: SIDEWALK_H, kind: 'prop' })
  for (let x = -66; x <= 66; x += 18) {
    if (Math.abs(x - 30) < 6) continue
    prop(`lamp-n${x}`, x, -6.6, 0.15, 0.15, 5.2)
    prop(`lamp-s${x + 9}`, x + 9, 6.6, 0.15, 0.15, 5.2)
  }
  for (let x = -60; x <= 60; x += 14) {
    if (Math.abs(x - 30) < 8) continue
    prop(`tree${x}`, x + 3, 7.6, 0.3, 0.3, 4.5)
  }
  prop('shelter', 2, -7.4, 1.6, 0.6, 2.6)
  prop('bench-1', -8, 8.8, 1.0, 0.3, 0.5)
  prop('bench-2', 12, -8.9, 1.0, 0.3, 0.5)
  prop('bin-1', -22.6, -9.2, 0.4, 0.4, 1.1)
  prop('bin-2', 18, 7.1, 0.4, 0.4, 1.1)
  // Park: a court and two benches
  out.push({ id: 'court', x: -58, z: 22, hx: 7, hz: 4.5, h: 0.05, kind: 'slab' })
  prop('park-bench-1', -48, 14, 1.0, 0.3, 0.5)
  prop('park-bench-2', -66, 30, 0.3, 1.0, 0.5)
  return out
}

export const LEVEL: Box[] = buildLevel()
export const OBSTACLES = LEVEL.filter((b) => b.kind !== 'slab')

export const MARKERS: MarkerDef[] = [
  {
    id: 'near',
    kind: 'city',
    glyph: '1',
    title: 'Test marker · 15 m',
    desc: 'The first marker, along the sidewalk. Tap it from anywhere and the walk is automatic.',
    x: -14,
    z: -8.2,
  },
  {
    id: 'lane',
    kind: 'nb',
    glyph: '2',
    title: 'Test marker · laneway, 50 m',
    desc: 'Behind the shops, through the walkway. This one tests pathfinding and the camera in a tight lane.',
    x: 14,
    z: -31,
  },
  {
    id: 'corner',
    kind: 'sp',
    glyph: '3',
    title: 'Test marker · across the street',
    desc: 'Across Queen and past the side street, under the tall tower. Try zooming out to the map view on the way.',
    x: 45,
    z: 8.4,
  },
]
