// Batch 3's hand-made missions, the rules only (world/Chores.tsx plays them and the HUD takes the gestures):
// returning a Bike Share bike to a dock with space, coaxing a cat off a porch roof with flicked treats, and
// scraping a streetcar stop clear of snow before the sidewalk plow comes back.

export type XZ = { x: number; z: number }

/** Return the bike: the docks the mission marks as full (they won't take it) and the one with space. */
export type RideDef = { full: XZ[]; free: XZ & { spots: number }; label: string; way: string }
/** Within this many metres of a marked dock, it's that dock (the game's own dock reach). */
export const DOCK_MATCH = 6
export const isFullDock = (def: RideDef, p: XZ) => def.full.some((d) => Math.hypot(d.x - p.x, d.z - p.z) < DOCK_MATCH)

/** The cat: where it sits (up on a porch roof), where you stand to toss treats, and its way down, one treat a step. */
export type CatDef = { stand: XZ; steps: (XZ & { y: number })[] }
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
