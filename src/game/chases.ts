// The animals you chase and where they run: the raccoon down Perry Lane, the squirrel across the Osgoode Hall lawn,
// the puppy along Queen by Spadina, City Hall's raccoon round the rink, and the goose on Queen by the square. Data and rules only; missions.ts plays them, world/Critter.tsx draws them.

export type Way = { x: number; z: number; y?: number; spot?: number }
export type Animal = 'raccoon' | 'squirrel' | 'dog' | 'goose'

/**
 * A chase. The raccoon and the squirrel run their route from hiding spot to hiding spot; come within `bolt` metres
 * and they're off to the next; at the last one they're cornered, and holding still makes them give it up. The dog
 * (`comeBack`) runs laps of its route while you chase it, and comes back to you if you crouch and hold still nearby.
 */
export type ChaseDef = {
  animal: Animal
  path: Way[]
  /** metres a second when it runs (a little faster than you) */
  speed: number
  bolt: number
  cornered: number
  /** seconds of holding still to finish */
  holdSeconds: number
  /** the hold pad's words */
  hold: { label: string; sub: string; aria: string }
  /** the dog: it comes back to you instead of being cornered */
  comeBack?: boolean
}

/**
 * The raccoon's route, in the map's frame: from the ice chest at Lam's, across Queen with the light, down the east
 * side of Bathurst and along Perry Lane, the back lane behind the south side. It stops at three hiding spots: behind
 * a green bin, up on a garage roof, and cornered at the board fence where the lane bends south.
 */
export const RACCOON_PATH: Way[] = [
  { x: 14, z: -6 },
  { x: 11, z: 8 },
  { x: 9, z: 30 },
  { x: 13, z: 43 },
  { x: 40, z: 43.6, spot: 1 },
  { x: 72, z: 43 },
  { x: 97, z: 43.3 },
  { x: 100, z: 45.4, y: 2.7, spot: 2 },
  { x: 103, z: 43.5 },
  { x: 122, z: 44 },
  { x: 124, z: 50 },
  { x: 126, z: 63, spot: 3 },
]
/** Come this close and it bolts for the next spot (at the last one, it's cornered). */
export const BOLT = 6
export const CORNERED = 4.5
/** Seconds of holding still before it drops the lunch. */
export const HOLD_SECONDS = 2
export const RACCOON: ChaseDef = {
  animal: 'raccoon',
  path: RACCOON_PATH,
  speed: 7,
  bolt: BOLT,
  cornered: CORNERED,
  holdSeconds: HOLD_SECONDS,
  hold: { label: 'Hold until it drops the lunch', sub: 'let go and it runs about again', aria: 'Hold until the raccoon drops the lunch' },
}

/** The squirrel's trees on the Osgoode Hall lawn: it runs from the gate to each in turn, and the third it climbs. */
export const SQUIRREL_TREES = [
  { x: 1520, z: -45 },
  { x: 1560, z: -60 },
  { x: 1598, z: -38 },
]
export const SQUIRREL: ChaseDef = {
  animal: 'squirrel',
  path: [
    { x: 1506, z: -27 },
    { x: 1520, z: -44, spot: 1 },
    { x: 1540, z: -55 },
    { x: 1560, z: -59, spot: 2 },
    { x: 1585, z: -48 },
    { x: 1597.5, z: -38.5 },
    { x: 1598, z: -38, y: 3.2, spot: 3 },
  ],
  speed: 7.5,
  bolt: 7,
  cornered: 4,
  holdSeconds: 2.5,
  hold: { label: 'Hold still under the tree', sub: 'let go and it scolds you and stays put', aria: 'Hold still until the squirrel drops the bagel' },
}

/** The puppy's laps along the north side of Queen, east of Spadina (it stops to sniff at each spot). */
export const DOG: ChaseDef = {
  animal: 'dog',
  // (all east of Spadina: traffic doesn't stop for a dog)
  path: [
    { x: 668, z: -14, spot: 1 },
    { x: 700, z: -14 },
    { x: 735, z: -14, spot: 2 },
    { x: 700, z: -15 },
    { x: 656, z: -14, spot: 3 },
    { x: 668, z: -14 },
  ],
  speed: 8,
  // walk within 6 m and it's off; stop anywhere within 16 m and it can come to you
  bolt: 6,
  cornered: 16,
  holdSeconds: 0,
  hold: { label: 'Crouch and hold still', sub: 'move or let go and it bolts again', aria: 'Crouch and hold still until the puppy comes back' },
  comeBack: true,
}

/**
 * The raccoon that took the podium at City Hall: off the podium, round the west end of the rink, up the foot of the
 * north arch, and down again to be cornered against the rink boards on the east side.
 */
export const PODIUM_RACCOON: ChaseDef = {
  animal: 'raccoon',
  path: [
    { x: 1749, z: -136 },
    { x: 1735, z: -127 },
    { x: 1720, z: -117 },
    { x: 1716, z: -99, spot: 1 },
    { x: 1720, z: -114 },
    { x: 1745, z: -115 },
    { x: 1764.3, z: -112.5 },
    { x: 1764.4, z: -108.6, y: 2, spot: 2 },
    { x: 1764.3, z: -112.5 },
    { x: 1782, z: -113 },
    { x: 1786, z: -100 },
    { x: 1784, z: -92, spot: 3 },
  ],
  speed: 7,
  bolt: BOLT,
  cornered: CORNERED,
  holdSeconds: HOLD_SECONDS,
  hold: { label: 'Hold until it lets go of the notes', sub: 'let go and it runs about again', aria: 'Hold until the raccoon drops the speech notes' },
}

/**
 * The goose at the Queen St edge of the square in front of City Hall: it waddles up and down along the paving,
 * honking at the 501 (it keeps to the square: traffic doesn't stop for a goose). Like the puppy, chasing it only
 * keeps it going; stop close by, crouch and hold still, and it comes to you.
 */
export const GOOSE: ChaseDef = {
  animal: 'goose',
  path: [
    { x: 1730, z: -25, spot: 1 },
    { x: 1752, z: -27 },
    { x: 1782, z: -26, spot: 2 },
    { x: 1765, z: -28 },
    { x: 1745, z: -34 },
    { x: 1700, z: -26, spot: 3 },
    { x: 1715, z: -25 },
  ],
  speed: 6,
  bolt: 6,
  cornered: 14,
  holdSeconds: 0,
  hold: { label: 'Crouch and hold still', sub: 'move or let go and it waddles off again', aria: 'Crouch and hold still until the goose comes to you' },
  comeBack: true,
}

/** Close enough for the dog to sniff your hand: the leash goes on. */
export const DOG_REACH = 1.3
/** The dog trots back to you this fast. */
export const DOG_TROT = 2.6

/** The hiding spots on a route (the last is where it's cornered). */
export const lastSpot = (def: ChaseDef) => Math.max(...def.path.map((w) => w.spot ?? 0))
