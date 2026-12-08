// The hand-made missions, the rules only (world/Chores.tsx and world/Pigeons.tsx play them and the HUD takes the
// gestures): returning a Bike Share bike to a dock with space, coaxing a cat off a porch roof with flicked treats,
// scraping a streetcar stop clear of snow before the sidewalk plow comes back, and drawing a flock of pigeons off a
// bench on Nathan Phillips Square with flicked crumbs.

export type XZ = { x: number; z: number }

/** Return the bike: the docks the mission marks as full (they won't take it) and the one with space. */
export type RideDef = { full: XZ[]; free: XZ & { spots: number }; label: string; way: string }
/** Within this many metres of a marked dock, it's that dock (the game's own dock reach). */
export const DOCK_MATCH = 6
export const isFullDock = (def: RideDef, p: XZ) => def.full.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < DOCK_MATCH)

/** What the flick pad and the objective line say: the cat's, or a mission's own (a toque up a traffic light). */
export type FlickWords = { near: string; far: string; aim: string; sub: string; done: string; aria: string }
export const CAT_WORDS: FlickWords = {
  near: 'Flick a treat up to her',
  far: 'Stand in front of the porch',
  aim: 'Flick up towards her',
  sub: 'a treat that reaches her brings her a hop closer',
  done: 'Here she comes!',
  aria: 'Toss a treat up to the cat (or press T)',
}
/**
 * Something up high you flick at from the sidewalk, a step down for each hit: a cat on a porch roof (coaxed with
 * treats), or a toque caught on a traffic light (knocked down with snowballs).
 */
export type CatDef = { stand: XZ; steps: (XZ & { y: number })[]; look?: 'cat' | 'toque'; words?: FlickWords }
/** Close enough to the porch to toss treats up. */
export const TOSS_REACH = 9
/**
 * A flick hits when it goes up the screen fast enough and points at the cat: its direction (dx, dy, screen pixels,
 * up is negative y) within this many degrees of the direction from where it started to the cat on screen.
 */
export const AIM_DEG = 24
export const MIN_FLICK_PX = 50
export type Flick = { dx: number; dy: number; ms: number }

/** Whether a flick reaches the cat; or which way it went wide ('left', 'right', 'short'). */
export function aimFlick(f: Flick, toCat: { dx: number; dy: number }): 'hit' | 'left' | 'right' | 'short' {
  const len = Math.hypot(f.dx, f.dy)
  if (f.dy > -MIN_FLICK_PX * 0.6 || len < MIN_FLICK_PX || f.ms > 600) return 'short'
  const a = Math.atan2(f.dx, -f.dy)
  const b = Math.atan2(toCat.dx, -toCat.dy)
  const diff = ((a - b + Math.PI * 3) % (Math.PI * 2)) - Math.PI
  if (Math.abs(diff) <= (AIM_DEG * Math.PI) / 180) return 'hit'
  return diff < 0 ? 'left' : 'right'
}

/** The shovel: a patch of sidewalk at a stop, in cells; scraping clears the cells under the shovel. */
export type ShovelDef = { centre: XZ; w: number; d: number; seconds: number; late: { reward: number; quote: string } }
export const CELL = 0.5
/** How wide the shovel's blade clears (metres around where it's dragged). */
export const BLADE = 0.7
/** Clear this much of the patch and it's done. */
export const CLEAR_ENOUGH = 0.85
/** Close enough to the patch to scrape it. */
export const SCRAPE_REACH = 6

export type Snow = { cols: number; rows: number; left: Uint8Array; x0: number; z0: number }

export function makeSnow(def: ShovelDef): Snow {
  const cols = Math.round(def.w / CELL)
  const rows = Math.round(def.d / CELL)
  return { cols, rows, left: new Uint8Array(cols * rows).fill(1), x0: def.centre.x - def.w / 2, z0: def.centre.z - def.d / 2 }
}

/** Scrape at a point on the ground: clears the cells within the blade; returns how many it cleared. */
export function scrape(s: Snow, p: XZ): number {
  let n = 0
  for (let r = 0; r < s.rows; r++)
    for (let c = 0; c < s.cols; c++) {
      const i = r * s.cols + c
      if (!s.left[i]) continue
      const cx = s.x0 + (c + 0.5) * CELL
      const cz = s.z0 + (r + 0.5) * CELL
      if (Math.hypot(cx - p.x, cz - p.z) <= BLADE) {
        s.left[i] = 0
        n++
      }
    }
  return n
}

/** How much of the patch is clear, 0..1. */
export const cleared = (s: Snow) => 1 - s.left.reduce((a, v) => a + v, 0) / s.left.length

/** Feed the pigeons: the bench the senior wants (facing `heading`, radians from +x), and how many pigeons are on it. */
export type PigeonDef = { bench: XZ & { heading: number }; birds: number }
/** The bench counts as clear when no pigeon is this close to its middle. */
export const BENCH_CLEAR = 2.5
/** Clear for this long and the senior sits down. */
export const CALM_SECONDS = 5
/** Close enough to the bench to toss crumbs. */
export const FEED_REACH = 12
/** The flock goes for crumbs this close to any of its pigeons, and ignores any further off. */
export const LURE = 11
/** Pecks in a handful of crumbs. */
export const PILE_BITES = 14
export const PECK_EVERY = 0.7
/** Walking, and flying when the crumbs (or the bench) are further than FLY_OVER. */
export const WALK = 2.2
export const FLY = 5
const FLY_OVER = 6
/** A toss lands this far from you per pixel of flick, between NEAREST and FURTHEST. */
const M_PER_PX = 1 / 14
const NEAREST = 3
const FURTHEST = 9

export type Bird = { x: number; z: number; home: XZ; peck: number; flying: boolean; heading: number }
export type Crumbs = XZ & { bites: number }
/** The flock: the pigeons, the crumbs on the ground, and how long the bench has been clear (seconds). */
export type Flock = { birds: Bird[]; crumbs: Crumbs[]; calm: number }

/** The pigeons at home: a row on the seat, and a loose row on the paving either side of the bench. */
export function makeFlock(def: PigeonDef): Flock {
  const { x, z, heading } = def.bench
  const fx = Math.cos(heading)
  const fz = Math.sin(heading)
  const ROWS = [0.05, 0.85, -0.8]
  const birds = Array.from({ length: def.birds }, (_, i) => {
    const along = ((i % 3) - 1) * 0.6 + ((i * 37) % 7) * 0.03
    const out = ROWS[Math.floor(i / 3) % ROWS.length] + ((i * 13) % 5) * 0.04
    const home = { x: x + fx * out - fz * along, z: z + fz * out + fx * along }
    return { ...home, home, peck: (i * 0.13) % PECK_EVERY, flying: false, heading: heading + Math.PI }
  })
  return { birds, crumbs: [], calm: 0 }
}

/**
 * Where a flick of crumbs lands: up the screen is the way the camera faces (`yaw`: 0 faces north, -π/2 east), and a
 * longer flick throws further. Null for a flick too weak or too slow to throw anything.
 */
export function crumbLanding(f: Flick, yaw: number, from: XZ): XZ | null {
  const len = Math.hypot(f.dx, f.dy)
  // (a slower drag still says which way and how far: only a long press that barely moves throws nothing)
  if (len < MIN_FLICK_PX || f.ms > 1500) return null
  const fwd = { x: -Math.sin(yaw), z: -Math.cos(yaw) }
  const right = { x: Math.cos(yaw), z: -Math.sin(yaw) }
  const dx = right.x * f.dx - fwd.x * f.dy
  const dz = right.z * f.dx - fwd.z * f.dy
  const k = Math.min(FURTHEST, Math.max(NEAREST, len * M_PER_PX)) / Math.hypot(dx, dz)
  return { x: from.x + dx * k, z: from.z + dz * k }
}

/** Whether any pigeon is close enough to see crumbs landing here. */
export const seen = (fl: Flock, p: XZ) => fl.birds.some((b) => Math.hypot(b.x - p.x, b.z - p.z) < LURE)

/** A handful of crumbs on the ground (the last few stay; older ones are eaten or blown away). */
export function addCrumbs(fl: Flock, p: XZ) {
  fl.crumbs.push({ x: p.x, z: p.z, bites: PILE_BITES })
  if (fl.crumbs.length > 4) fl.crumbs.shift()
}

/**
 * One step of the flock: a flock moves together, so crumbs any pigeon can see draw them all; each goes for the
 * nearest of those and pecks at it, or heads home to the bench when there are none. True once the bench has been
 * clear for CALM_SECONDS.
 */
export function stepFlock(fl: Flock, def: PigeonDef, dt: number): boolean {
  const piles = fl.crumbs.filter((c) => c.bites > 0 && seen(fl, c))
  for (const b of fl.birds) {
    let food: Crumbs | null = null
    let fd = Infinity
    for (const c of piles) {
      const d = Math.hypot(c.x - b.x, c.z - b.z)
      if (d < fd) {
        food = c
        fd = d
      }
    }
    const to = food ?? b.home
    const d = Math.hypot(to.x - b.x, to.z - b.z)
    const reach = food ? 0.4 : 0.05
    if (d > reach) {
      b.flying = d > (food ? FLY_OVER : 1.5)
      const step = Math.min(d - reach * 0.5, (b.flying ? FLY : WALK) * dt)
      b.heading = Math.atan2(to.z - b.z, to.x - b.x)
      b.x += ((to.x - b.x) / d) * step
      b.z += ((to.z - b.z) / d) * step
    } else {
      b.flying = false
      if (food) {
        b.peck += dt
        if (b.peck >= PECK_EVERY) {
          b.peck = 0
          food.bites--
        }
      }
    }
  }
  fl.crumbs = fl.crumbs.filter((c) => c.bites > 0)
  const clear = fl.birds.every((b) => Math.hypot(b.x - def.bench.x, b.z - def.bench.z) > BENCH_CLEAR)
  fl.calm = clear ? fl.calm + dt : 0
  return fl.calm >= CALM_SECONDS
}
