// Delivery and Find it missions. Delivery: you carry something to one or more people waiting for it (some go cold);
// walking up to one hands it over. Find it: something small is lost at a fixed real spot, a warmer/colder meter leads
// you there, you pick it up and take it back to its owner (then it's a delivery of one). Pure logic: world/Errand.tsx
// steps this every frame and draws it, and the HUD shows what it returns.

import type { Outfit, Spot } from './guide'

/** Someone waiting for what you carry. */
export type Stop = Spot & {
  /** walk within this many metres of them and it's handed over */
  r: number
  /** on the objective line: "First Canadian Place · lobby" */
  label: string
  who: string
  outfit: Outfit
}

export type DeliveryDef = {
  /** what you carry, for the chip: "two soups" */
  item: string
  /** the colour of the parcel in your hands */
  color: number
  /** where it goes, for the objective line (several stops: where they are) */
  label: string
  stops: Stop[]
  /** stays hot this many seconds of game time; after that it's still delivered, at the `late` reward */
  seconds?: number
  late?: { reward: number; quote: string }
  /** "Which way?" where no line can be drawn from where you are (up on the street, going to the PATH) */
  way: string
}

export type FindDef = {
  /** what's lost: "the mitten" */
  item: string
  color: number
  /** drawn as itself rather than a small parcel on the ground: a bird (the pigeon in the PATH) */
  look?: 'pigeon'
  /** where it lies (fixed, so it's fair to look for) */
  at: Spot
  /** the search area, for the objective line */
  label: string
  /** a clue under the meter */
  hint: string
  /** taking it back to whoever posted it (at the marker) */
  back: string
  way: string
}

/** Within this many metres of a lost thing, it glints and you can pick it up. */
export const PICK_REACH = 3
/** How close you are to a lost thing, as the meter reads it: further than each of these, one step colder. */
export const HEAT_BANDS = [120, 60, 30, 12] as const
export const HEAT_WORDS = ['Cold', 'Cool', 'Warm', 'Warmer', 'Hot'] as const
export type Heat = 0 | 1 | 2 | 3 | 4

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z)
const isPath = (l: string) => l === 'path' || l === 'pathLower'
/** On the same level (either PATH floor counts as the PATH: the meter works through its floors). */
const sameLevel = (a: Spot, b: Spot) => a.level === b.level || (isPath(a.level) && isPath(b.level))

/** The meter: 0 (Cold) to 4 (Hot). On another level (the street over the PATH, say) it reads Cold. */
export function heatAt(item: Spot, p: Spot): Heat {
  if (!sameLevel(item, p)) return 0
  const d = dist(item, p)
  return (HEAT_BANDS.filter((b) => d <= b).length as Heat)
}

/** Close enough to pick it up (same level, within reach). */
export const canPick = (item: Spot, p: Spot) => item.level === p.level && dist(item, p) <= PICK_REACH

export const carry = {
  /** which stops have had theirs */
  handed: [] as boolean[],
  /** seconds it stays hot, or null */
  left: null as number | null,
}

export function resetCarry(stops: number, seconds?: number) {
  carry.handed = new Array(stops).fill(false)
  carry.left = seconds ?? null
}

export type CarryView = { handed: number; of: number; left: number | null; late: boolean; allDone: boolean }

/** One frame of a delivery: the countdown, and handing over to anyone waiting within reach. */
export function stepDelivery(stops: Stop[], dt: number, p: Spot): CarryView {
  if (carry.left !== null) carry.left = Math.max(0, carry.left - dt)
  stops.forEach((s, i) => {
    if (!carry.handed[i] && s.level === p.level && dist(s, p) <= s.r) carry.handed[i] = true
  })
  const handed = carry.handed.filter(Boolean).length
  return {
    handed,
    of: stops.length,
    left: carry.left === null ? null : Math.ceil(carry.left),
    late: carry.left === 0,
    allDone: handed === stops.length,
  }
}

/** The nearest stop still waiting (for "Which way?"); null once all are done. */
export function nextStop(stops: Stop[], p: Spot): Stop | null {
  let best: Stop | null = null
  let bd = Infinity
  stops.forEach((s, i) => {
    if (carry.handed[i]) return
    const d = (s.level === p.level ? 0 : 1e6) + dist(s, p)
    if (d < bd) [best, bd] = [s, d]
  })
  return best
}
