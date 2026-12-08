// The missions: what each one is, where its marker stands, when it's out, and how it plays. The game loop
// (world/Raccoon.tsx, world/Guide.tsx, world/Errand.tsx) and the HUD (mission card, objective line, hold pad, done card) read the
// `mission` store. Thanks and which missions are done today are kept on the phone until accounts arrive (P1-4).

import { createStore } from './store'
import type { MarkerDef, MarkerKind } from './level'
import { navs, type Level } from './runtime'
import { resetGuide, type FollowMode, type GuideDef, type Outfit, type Spot, type WaitWhy } from './guide'
import { canPick, resetCarry, type DeliveryDef, type FindDef, type Heat, type Stop } from './errand'
import { DOG, DOG_REACH, DOG_TROT, GOOSE, lastSpot, PODIUM_RACCOON, RACCOON, RACCOON_PATH, SQUIRREL, type ChaseDef } from './chases'
import { addCrumbs, seen, aimFlick, cleared, CLEAR_ENOUGH, crumbLanding, makeFlock, makeSnow, scrape, type CatDef, type Flick, type Flock, type PigeonDef, type RideDef, type ShovelDef, type Snow, type XZ } from './chores'
import { pointInRing } from './geom'
import { DATA } from './level'
import { gameNow, torontoHM } from './timeOfDay'
import { weatherNow, type Kind } from './weather'

export type MissionId =
  | 'raccoon'
  | 'path-visitor'
  | 'wrong-exit'
  | 'streetcar'
  | 'stay-dry'
  | 'courthouse'
  | 'walk-home'
  | 'lunch'
  | 'keys'
  | 'bouquet'
  | 'busker'
  | 'umbrellas'
  | 'mitten'
  | 'phone'
  | 'dog-tag'
  | 'off-leash'
  | 'bagel-thief'
  | 'bike-return'
  | 'cat'
  | 'shovel'
  | 'pigeons'
  | 'mayor-speech'
  | 'podium-raccoon'
  | 'leafs-night'
  | 'raptors-2019'
  | 'jays-short-turn'
  | 'rink-rescue'
  | 'goose'
  | 'toque'
  | 'pigeon-escalator'
  | 'proposal'

/**
 * When a mission is out: weekdays only, between two Toronto hours (wrapping past midnight), in some weather, at or
 * below a temperature (with no reading, snow or freezing rain counts as cold enough).
 */
export type When = {
  weekdays?: boolean
  from?: number
  to?: number
  weather?: Kind[]
  /** out in any weather but these */
  except?: Kind[]
  maxTemp?: number
  /** snowing, or snow on the ground */
  snowy?: boolean
  /** out when any of these is (after dark, or freezing) */
  any?: When[]
  /** only while the Nathan Phillips Square pool is a skating rink */
  rink?: boolean
}

export type MissionDef = MarkerDef & {
  id: MissionId
  kind: MarkerKind
  /** the level its marker (and whoever posted it) is on: the street unless it says */
  level?: Level
  when?: When
  /** a "Show the way" mission: who walks with you, and where to */
  guide?: GuideDef
  /** a Delivery: what you carry, and who to */
  delivery?: DeliveryDef
  /** a Find it: what's lost, and where */
  find?: FindDef
  /** a chase: the animal and its route */
  chase?: ChaseDef
  /** return a Bike Share bike to a dock with space */
  ride?: RideDef
  /** coax a cat down with tossed treats */
  cat?: CatDef
  /** scrape a stop clear of snow */
  shovel?: ShovelDef
  /** Feed the pigeons: the bench, and the flock on it */
  pigeons?: PigeonDef
  /** whoever posted it, waiting at the marker (a Show the way mission's is the guide's outfit) */
  figure?: Outfit
  /** who posted it, for the card's tag */
  poster: string
  /** where, in a few words */
  place: string
  minutes: number
  reward: number
  /** the card's button */
  verb: string
  /** the done card: who says thanks, and what */
  thanks: { quote: string; by: string }
}

export const MISSIONS: MissionDef[] = [
  {
    id: 'raccoon',
    kind: 'nb',
    glyph: 'raccoon',
    title: 'Raccoon heist',
    poster: "Lam's Variety",
    place: 'Queen & Bathurst',
    desc: "A raccoon just grabbed the clerk's lunch off the ice chest. It knows the back lanes better than you. Get it back.",
    x: 10,
    z: -8,
    minutes: 2,
    reward: 20,
    verb: 'Chase it',
    thanks: { quote: 'My lunch! Come by for a hot chocolate, on us.', by: "the clerk at Lam's" },
    chase: RACCOON,
  },
  // ---- batch 1: Show the way ----
  {
    id: 'path-visitor',
    kind: 'nb',
    glyph: '?',
    title: 'Lost in the PATH',
    poster: 'A visitor',
    place: 'First Canadian Place',
    level: 'path',
    desc: "They have a train at Union in 15 minutes and have walked past the same shoe shop three times. Walk them to Union Station.",
    x: 1776.8,
    z: 315.6,
    minutes: 3,
    reward: 15,
    verb: 'Show the way',
    thanks: { quote: 'Made it with time for a coffee. Thank you!', by: 'the visitor, at Union' },
    guide: {
      to: { level: 'pathLower', x: 1839, z: 677, r: 16, label: 'Union Station', anyPath: true },
      who: 'the visitor',
      outfit: { jacket: 0xc9b48a, pants: 0x3d4452, hat: null, pack: 0x2f6f4f },
      way: 'South through the PATH: follow the signs for Union.',
    },
  },
  {
    id: 'wrong-exit',
    kind: 'nb',
    glyph: '?',
    title: 'Wrong exit',
    poster: 'A student',
    place: 'St Andrew · PATH',
    level: 'path',
    desc: 'Came up the wrong stairs at St Andrew with a job interview in ten minutes. Walk them to the Toronto-Dominion Bank Tower.',
    x: 1529.5,
    z: 388.5,
    minutes: 2,
    reward: 15,
    verb: 'Show the way',
    when: { weekdays: true, from: 8, to: 17 },
    thanks: { quote: 'Two minutes early. Wish me luck!', by: 'the student, in the lobby' },
    guide: {
      to: { level: 'path', x: 1788.3, z: 460.9, r: 9, label: 'Toronto-Dominion Bank Tower' },
      who: 'the student',
      outfit: { jacket: 0x2b2f3a, pants: 0x2b2f3a, hat: null, pack: 0x8a5a3c },
      way: 'East through the PATH to the TD Centre towers.',
    },
  },
  {
    id: 'streetcar',
    kind: 'nb',
    glyph: '?',
    title: 'Late for the streetcar',
    poster: 'A cook',
    place: 'Queen & Peter',
    desc: "Their shift starts soon and the next westbound streetcar pulls into the Spadina stop in under two minutes. They've never been on this stretch.",
    x: 866,
    z: -12,
    minutes: 2,
    reward: 25,
    verb: 'Show the way',
    thanks: { quote: 'Made it! Come by the kitchen some time.', by: 'the cook, at Spadina' },
    guide: {
      to: { level: 'street', x: 668, z: -14, r: 6, label: 'Westbound stop · Spadina' },
      who: 'the cook',
      outfit: { jacket: 0xf1efe8, pants: 0x2a2a2a, hat: 0x2a2a2a, pack: null },
      seconds: 100,
      late: { reward: 10, quote: "Missed it, but the next one's close behind. Thanks for the company!" },
      way: 'West along Queen to the stop just before Spadina.',
    },
  },
  {
    id: 'stay-dry',
    kind: 'nb',
    glyph: '?',
    title: 'Stay dry',
    poster: 'A commuter',
    place: 'Osgoode station',
    desc: "No umbrella, and a meeting at Royal Bank Plaza. Get them there without setting foot outside: there's a way underground.",
    x: 1433,
    z: 8,
    minutes: 4,
    reward: 20,
    verb: 'Show the way',
    when: { weather: ['rain', 'freezing', 'snow', 'storm'] },
    thanks: { quote: 'Not a drop on me. You know this city!', by: 'the commuter, at Royal Bank Plaza' },
    guide: {
      to: { level: 'path', x: 1837.5, z: 589.5, r: 10, label: 'Royal Bank Plaza' },
      who: 'the commuter',
      outfit: { jacket: 0x6b7f99, pants: 0x30343c, hat: null, pack: 0x1f2a36 },
      dry: true,
      way: 'Line 1 south one stop to St Andrew, then up into the PATH.',
    },
  },
  {
    id: 'courthouse',
    kind: 'nb',
    glyph: '?',
    title: 'The courthouse gate',
    poster: 'A tourist',
    place: 'Queen & John',
    desc: "A paper map, a camera, and no idea which way Osgoode Hall is. Walk them to its iron gate on Queen.",
    x: 1081,
    z: -14,
    minutes: 2,
    reward: 15,
    verb: 'Show the way',
    when: { from: 8, to: 19 },
    thanks: { quote: 'A fence to keep the cows out? Only in Toronto. Thank you!', by: 'the tourist, at Osgoode Hall' },
    guide: {
      to: { level: 'street', x: 1505, z: -24, r: 7, label: "Osgoode Hall's gate" },
      who: 'the tourist',
      outfit: { jacket: 0xe07a3a, pants: 0x5b6b4a, hat: 0xe8dcc0, pack: 0x3a5a8a },
      way: 'East along Queen, past University, to the iron fence.',
    },
  },
  {
    id: 'walk-home',
    kind: 'nb',
    glyph: '?',
    title: 'Walk them home',
    poster: 'A night-shift nurse',
    place: 'Osgoode station',
    desc: "Twelve hours on their feet, a dead phone, and a dark walk to Bulwer St. Walk them to their door.",
    x: 1440,
    z: -31,
    minutes: 4,
    reward: 20,
    verb: 'Walk with them',
    when: { from: 21, to: 1 },
    thanks: { quote: 'Home. Thank you, really.', by: 'your neighbour, on Bulwer St' },
    guide: {
      to: { level: 'street', x: 732, z: -58, r: 6, label: 'A house on Bulwer St' },
      who: 'the nurse',
      outfit: { jacket: 0x5aa39a, pants: 0x5aa39a, hat: null, pack: 0x3b3f46 },
      way: 'West along Queen to Spadina, then up Bulwer St.',
    },
  },
  // ---- batch 2: Delivery ----
  {
    id: 'lunch',
    kind: 'nb',
    glyph: '!',
    title: 'Lunch order',
    poster: 'A café',
    place: 'Queen & University',
    desc: "Two soups for an office in First Canadian Place, and the courier didn't show. Get them there while they're hot.",
    x: 1460,
    z: 12,
    minutes: 3,
    reward: 20,
    verb: 'Pick it up',
    when: { from: 11.5, to: 14 },
    figure: { jacket: 0x3d3a36, pants: 0x2a2a2a, hat: null, pack: null },
    thanks: { quote: "Hot soup on a cold day. You're a star.", by: 'the office, at First Canadian Place' },
    delivery: {
      item: 'two soups',
      color: 0xc9a46a,
      label: 'First Canadian Place · the lobby',
      stops: [{ level: 'path', x: 1765.5, z: 297.5, r: 3.5, label: 'First Canadian Place · the lobby', who: 'the office', outfit: { jacket: 0x2f4f6f, pants: 0x2a2a2a, hat: null, pack: null } }],
      seconds: 150,
      late: { reward: 8, quote: 'Still warm enough. Thank you!' },
      way: 'South to Adelaide St W, then down into the PATH and on to First Canadian Place.',
    },
  },
  {
    id: 'keys',
    kind: 'nb',
    glyph: '!',
    title: 'Left-behind keys',
    poster: "Lam's Variety",
    place: 'Queen & Bathurst',
    desc: "Someone left their keys on the counter and called from Osgoode station: they're locked out until they get them. The 501 gets you there.",
    x: -13.75,
    z: -11.25,
    minutes: 4,
    reward: 25,
    verb: 'Take the keys',
    figure: { jacket: 0x7a2f2f, pants: 0x2f3a4a, hat: null, pack: null },
    thanks: { quote: 'You saved my evening. Thank you!', by: 'the owner, at Osgoode' },
    delivery: {
      item: 'a set of keys',
      color: 0xb8bcc2,
      label: 'Osgoode station · by the exit',
      stops: [{ level: 'street', x: 1424, z: -12, r: 3.5, label: 'Osgoode station · by the exit', who: 'the owner', outfit: { jacket: 0x8c6d3f, pants: 0x30343c, hat: 0x2b4a6b, pack: null } }],
      way: 'East along Queen to University, about 1.4 km: the 501 streetcar gets you there.',
    },
  },
  {
    id: 'bouquet',
    kind: 'nb',
    glyph: '!',
    title: 'Closing-time bouquet',
    poster: 'A flower stall',
    place: 'Queen & John',
    desc: "A bouquet for a retirement party in Royal Bank Plaza, and the stall can't close up to take it. Get it there before the speeches.",
    x: 1085,
    z: 12,
    minutes: 4,
    reward: 20,
    verb: 'Take the bouquet',
    when: { from: 17, to: 20 },
    figure: { jacket: 0x5b7a4a, pants: 0x3a3a3a, hat: null, pack: null },
    thanks: { quote: "Perfect timing, they're just starting!", by: 'the party, at Royal Bank Plaza' },
    delivery: {
      item: 'a bouquet',
      color: 0xd9668a,
      label: 'Royal Bank Plaza',
      stops: [{ level: 'path', x: 1832.5, z: 593.5, r: 3.5, label: 'Royal Bank Plaza', who: 'the party', outfit: { jacket: 0x5a3f73, pants: 0x2a2a2a, hat: null, pack: null } }],
      way: 'South towards Front St, then down into the PATH to Royal Bank Plaza.',
    },
  },
  {
    id: 'busker',
    kind: 'nb',
    glyph: '!',
    title: 'Hot drinks for a busker',
    poster: 'A PATH café',
    place: 'PATH · TD Centre',
    level: 'path',
    desc: 'The busker by Union has been playing for two hours in a cold draft. Take them two hot drinks from the café, still hot.',
    x: 1733,
    z: 390,
    minutes: 3,
    reward: 15,
    verb: 'Pick them up',
    when: { maxTemp: 5 },
    figure: { jacket: 0x3d3a36, pants: 0x2a2a2a, hat: null, pack: null },
    thanks: { quote: 'That hits the spot. Any requests?', by: 'the busker, at Union' },
    delivery: {
      item: 'two hot drinks',
      color: 0xf2efe6,
      label: 'Union · the busker',
      stops: [{ level: 'pathLower', x: 1839, z: 677, r: 3.5, label: 'Union · the busker', who: 'the busker', outfit: { jacket: 0x8a3b2e, pants: 0x3b3f46, hat: 0x2a2a2a, pack: 0x5a3f2a } }],
      seconds: 100,
      late: { reward: 6, quote: 'Lukewarm, but the thought counts. Cheers!' },
      way: 'South through the PATH: follow the signs for Union.',
    },
  },
  {
    id: 'umbrellas',
    kind: 'nb',
    glyph: '!',
    title: 'Umbrella run',
    poster: "Lam's Variety",
    place: 'Queen & Bathurst',
    desc: 'Three spare umbrellas from the lost-and-found, and three people stuck at the stops in the rain. Hand them out.',
    x: 2,
    z: -20,
    minutes: 2,
    reward: 20,
    verb: 'Take the umbrellas',
    when: { weather: ['rain', 'storm', 'freezing'] },
    figure: { jacket: 0x7a2f2f, pants: 0x2f3a4a, hat: null, pack: null },
    thanks: { quote: 'Dry at last. Tell Lam thanks!', by: 'three people at the stops' },
    delivery: {
      item: 'three umbrellas',
      color: 0x2c4c7a,
      label: 'The stops at Queen & Bathurst',
      stops: [
        { level: 'street', x: -16.75, z: 10.75, r: 3.5, label: 'The Queen stop, west of Bathurst', who: 'someone at the stop', outfit: { jacket: 0x9a8a5a, pants: 0x30343c, hat: null, pack: 0x3b3f46 } },
        { level: 'street', x: 6, z: 20, r: 3.5, label: 'The Bathurst stop, south of Queen', who: 'someone at the stop', outfit: { jacket: 0x4a6b8a, pants: 0x2a2a2a, hat: 0xc9b48a, pack: null } },
        { level: 'street', x: 26.25, z: -8.25, r: 3.5, label: 'The Queen stop, east of Bathurst', who: 'someone at the stop', outfit: { jacket: 0x6b4a6b, pants: 0x3a3a3a, hat: null, pack: null } },
      ],
      way: "All three are within a block of Lam's: the stops on Queen, either side of Bathurst, and on Bathurst south of Queen.",
    },
  },
  // ---- batch 2: Find it ----
  {
    id: 'mitten',
    kind: 'nb',
    glyph: '*',
    title: 'A lost mitten',
    poster: 'A parent',
    place: 'Queen & Augusta',
    desc: "Their kid's red mitten fell off somewhere between here and Bathurst, and it's freezing out. Find it.",
    x: 374.25,
    z: -7.25,
    minutes: 3,
    reward: 15,
    verb: 'Look for it',
    when: { maxTemp: 0 },
    figure: { jacket: 0x2f5f4f, pants: 0x30343c, hat: 0xd9b44a, pack: null },
    thanks: { quote: 'Found it! Little hands are warm again.', by: 'the parent, at Augusta' },
    find: {
      item: 'the mitten',
      color: 0xc42539,
      at: { level: 'street', x: 300.25, z: 10.75 },
      label: 'Somewhere near Queen & Augusta',
      hint: 'last seen on the way from the Augusta stop',
      back: 'Back to Queen & Augusta',
      way: 'Back east along Queen to Augusta.',
    },
  },
  {
    id: 'phone',
    kind: 'nb',
    glyph: '*',
    title: 'A dropped phone',
    poster: 'Someone at the TD Centre',
    place: 'PATH · TD Centre',
    level: 'path',
    desc: 'Dropped their phone somewhere in the PATH on the way to a meeting, and they can hear it ringing. Find it before the battery goes.',
    x: 1790.5,
    z: 457.5,
    minutes: 2,
    reward: 15,
    verb: 'Look for it',
    when: { weekdays: true, from: 8, to: 18 },
    figure: { jacket: 0x2b2f3a, pants: 0x2b2f3a, hat: null, pack: null },
    thanks: { quote: 'My whole life is on that thing. Thank you!', by: 'the owner, at the TD Bank Tower' },
    find: {
      item: 'the phone',
      color: 0x1c1d20,
      at: { level: 'path', x: 1725, z: 401 },
      label: 'Somewhere in the PATH under the TD Centre',
      hint: 'they last heard it ring near the TD North Tower',
      back: 'Back to the Toronto-Dominion Bank Tower',
      way: 'Back east through the PATH to the Toronto-Dominion Bank Tower.',
    },
  },
  {
    id: 'dog-tag',
    kind: 'nb',
    glyph: '*',
    title: "The dog's tag",
    poster: 'A dog walker',
    place: 'Bathurst St',
    desc: "The dog's name tag fell off somewhere on their walk along Perry Lane. Find it before the street sweeper does.",
    x: 12,
    z: 30,
    minutes: 2,
    reward: 15,
    verb: 'Look for it',
    when: { from: 8, to: 19 },
    figure: { jacket: 0xb36f2e, pants: 0x3a4a5a, hat: null, pack: null },
    thanks: { quote: 'Good as new. Biscuit says thanks!', by: 'the dog walker, on Bathurst' },
    find: {
      item: 'the tag',
      color: 0xd9b44a,
      at: { level: 'street', x: 90, z: 44 },
      label: 'Somewhere along Perry Lane',
      hint: 'they walked the lane east from Bathurst',
      back: 'Back to Bathurst St',
      way: 'Back west along Perry Lane to Bathurst.',
    },
  },
  // ---- batch 3: Chase ----
  {
    id: 'off-leash',
    kind: 'nb',
    glyph: '!',
    title: 'Off the leash',
    poster: 'A dog owner',
    place: 'Queen & Spadina',
    desc: "Their puppy slipped its collar outside a shop and thinks it's a game. Chase it and it runs; stop close by, crouch, and let it come to you.",
    x: 630,
    z: -15,
    minutes: 2,
    reward: 20,
    verb: 'Help catch it',
    when: { from: 8, to: 19 },
    figure: { jacket: 0x3f6f8a, pants: 0x2f3a4a, hat: 0xd9b44a, pack: null },
    thanks: { quote: "Gotcha! Say thank you, Pickles. She's saying thank you.", by: 'the owner, at Spadina' },
    chase: DOG,
  },
  {
    id: 'bagel-thief',
    kind: 'nb',
    glyph: '!',
    title: 'Bagel thief',
    poster: 'A tourist',
    place: 'Osgoode Hall',
    desc: "A squirrel snatched a tourist's bagel and is off across the Osgoode Hall lawn. Chase it from tree to tree; when it's up a trunk, hold still underneath.",
    x: 1508,
    z: -26,
    minutes: 2,
    reward: 20,
    verb: 'Chase it',
    when: { from: 8, to: 17 },
    figure: { jacket: 0xe07a3a, pants: 0x5b6b4a, hat: 0xe8dcc0, pack: 0x3a5a8a },
    thanks: { quote: 'My breakfast! Toronto squirrels are something else.', by: 'the tourist, at Osgoode Hall' },
    chase: SQUIRREL,
  },
  // ---- batch 3: Ride and the two hand-made ones ----
  {
    id: 'bike-return',
    kind: 'nb',
    glyph: '!',
    title: 'Return the bike',
    poster: 'Someone with a train to catch',
    place: 'Queen & John',
    desc: "Their Bike Share trip runs out soon and the dock here is full. Ride it to a dock with space: each dock's sign says how many spots are free.",
    x: 1078,
    z: -24,
    minutes: 3,
    reward: 20,
    verb: 'Take the bike',
    when: { except: ['snow', 'freezing'] },
    figure: { jacket: 0x2f6f4f, pants: 0x30343c, hat: null, pack: 0x8a5a3c },
    thanks: { quote: 'No late fee. You saved me twenty bucks!', by: 'the rider, by text' },
    ride: {
      full: [
        { x: 1076.75, z: -30.75 },
        { x: 1433.75, z: 20.25 },
      ],
      free: { x: 618.75, z: -73.75, spots: 4 },
      label: 'A dock with space',
      way: "The docks by John and by Osgoode are full: try west along Queen, by Spadina.",
    },
  },
  {
    id: 'cat',
    kind: 'city',
    glyph: '!',
    title: 'Save the cat',
    poster: 'The City',
    place: 'Wolseley St',
    desc: "A cat's stuck on a porch roof on Wolseley St and won't jump. Toss treats up to coax it down, one hop at a time.",
    x: 90,
    z: -87,
    minutes: 2,
    reward: 25,
    verb: 'Get the treats',
    when: { any: [{ from: 17, to: 7 }, { maxTemp: 0 }] },
    figure: { jacket: 0x9a6b3e, pants: 0x3a3a3a, hat: 0x2f6f4f, pack: null },
    thanks: { quote: "There she is. She's never done that before. Thank you!", by: 'the owner, on Wolseley St' },
    cat: {
      stand: { x: 86.6, z: -86.5 },
      steps: [
        { x: 86.6, z: -80.3, y: 2.95 },
        { x: 86.6, z: -81.15, y: 2.95 },
        { x: 85.92, z: -81.4, y: 1.1 },
        { x: 86.6, z: -85.2, y: 0 },
      ],
    },
  },
  {
    id: 'shovel',
    kind: 'city',
    glyph: '!',
    title: 'Shovel for a stranger',
    poster: 'The City',
    place: 'Queen & Augusta',
    desc: 'The westbound stop at Augusta is buried and someone with a cane is waiting for the 501. Scrape it clear before the sidewalk plow comes back and buries it again.',
    x: 360,
    z: -8,
    minutes: 1,
    reward: 20,
    verb: 'Grab a shovel',
    when: { snowy: true },
    figure: { jacket: 0x6b4a6b, pants: 0x30343c, hat: 0xc42539, pack: null },
    thanks: { quote: 'Bless you. My knees thank you too.', by: 'the stranger at the stop' },
    shovel: { centre: { x: 364, z: -10 }, w: 6, d: 2.5, seconds: 60, late: { reward: 8, quote: 'The plow got some of it, but thank you, really.' } },
  },
  // ---- P1-4: Nathan Phillips Square ----
  {
    id: 'pigeons',
    kind: 'city',
    glyph: '!',
    title: 'Feed the pigeons',
    poster: 'The City',
    place: 'Nathan Phillips Square',
    desc: 'The pigeons have taken a bench by the pool, and a senior with a cane would like to sit down for lunch. Toss crumbs to draw the flock off and keep the bench clear.',
    x: 1753.6,
    z: -66,
    minutes: 2,
    reward: 15,
    verb: 'Get the crumbs',
    when: { from: 11.5, to: 14, except: ['rain', 'freezing', 'snow', 'storm'] },
    figure: { jacket: 0x8a7656, pants: 0x3b3f47, hat: 0x4d3f30, pack: null },
    thanks: { quote: 'Lovely. Now I can eat my sandwich in peace. Thank you!', by: 'the senior on the bench' },
    // a real bench, in the row along the south side of the pool, facing the arches
    pigeons: { bench: { x: 1751.95, z: -64.5, heading: -1.582 }, birds: 9 },
  },
  // ---- Toronto's own: the Mayor, the teams, the rink, a goose, a proposal. Real people and teams, in made-up,
  // light-hearted situations (the disclaimer is in Settings and the README). Kind to everyone named. ----
  {
    id: 'mayor-speech',
    kind: 'city',
    glyph: '*',
    title: "The Mayor's speech went flying",
    poster: 'Mayor Olivia Chow',
    place: 'Nathan Phillips Square',
    desc: "Mayor Chow is about to cut a ribbon in front of City Hall, and a gust just took page 3 of her speech. Pages 1 and 2 are back. Find page 3 before the crowd gets restless.",
    x: 1752,
    z: -140,
    minutes: 2,
    reward: 25,
    verb: 'Look for it',
    when: { weekdays: true, from: 9, to: 17 },
    figure: { jacket: 0xb5302f, pants: 0x2a2a2a, hat: null, pack: null },
    thanks: { quote: 'Page 3 was the funny one. Thank you! Stay for the ribbon?', by: 'Mayor Olivia Chow' },
    find: {
      item: 'page 3',
      color: 0xf6f3ea,
      at: { level: 'street', x: 1707, z: -48 },
      label: 'Somewhere on Nathan Phillips Square',
      hint: 'the wind was blowing south, towards Queen',
      back: 'Back to Mayor Chow at City Hall',
      way: 'Back north across the square to City Hall.',
    },
  },
  {
    id: 'podium-raccoon',
    kind: 'city',
    glyph: 'raccoon',
    title: 'Raccoon at the podium',
    poster: "The Mayor's office",
    place: 'City Hall',
    desc: "A raccoon has climbed the podium minutes before Mayor Chow's press conference, and it has her notes. The cameras are rolling. Chase it off and get the notes back.",
    x: 1772,
    z: -136,
    minutes: 2,
    reward: 25,
    verb: 'Chase it',
    when: { weekdays: true, from: 9, to: 17 },
    figure: { jacket: 0x2b2f3a, pants: 0x2b2f3a, hat: null, pack: null },
    thanks: { quote: "The notes are a bit chewed, but I know this one by heart. Thank you!", by: 'Mayor Olivia Chow' },
    chase: PODIUM_RACCOON,
  },
  {
    id: 'leafs-night',
    kind: 'nb',
    glyph: '?',
    title: 'Leafs night, wrong way',
    poster: 'A Leafs fan',
    place: 'Queen & York',
    desc: "Full jersey, face paint, and walking the wrong way: puck drop is soon and the arena is down by Union. Walk them to Union Station on Front St before the anthem.",
    x: 1650,
    z: -14,
    minutes: 4,
    reward: 25,
    verb: 'Show the way',
    when: { from: 17.5, to: 19.5 },
    thanks: { quote: 'Made the anthem! Go Leafs Go!', by: 'the fan, at Union' },
    guide: {
      to: { level: 'street', x: 1839, z: 680, r: 10, label: 'Union Station · Front St' },
      who: 'the fan',
      outfit: { jacket: 0x1d3f8f, pants: 0xf4f4f2, hat: 0x1d3f8f, pack: null },
      seconds: 330,
      late: { reward: 10, quote: 'Missed the anthem, made the first goal. Thanks!' },
      way: 'South down York or Bay St to Front St: Union is on the south side.',
    },
  },
  {
    id: 'raptors-2019',
    kind: 'nb',
    glyph: '?',
    title: 'Still celebrating 2019',
    poster: 'A park warden',
    place: 'Osgoode Hall lawn',
    desc: "A Raptors fan wrapped in a team flag has fallen asleep on the Osgoode Hall lawn, still celebrating 2019. Wake them gently and walk them to Osgoode station.",
    x: 1515,
    z: -40,
    minutes: 1,
    reward: 15,
    verb: 'Walk with them',
    when: { from: 6, to: 10 },
    thanks: { quote: 'We the North! ...Is it Tuesday?', by: 'the fan, at Osgoode station' },
    guide: {
      to: { level: 'street', x: 1424, z: -12, r: 5, label: 'Osgoode station' },
      who: 'the fan',
      outfit: { jacket: 0xb5302f, pants: 0x1c1b1a, hat: null, pack: 0xb5302f },
      way: 'Out through the gate and west along Queen to University.',
    },
  },
  {
    id: 'jays-short-turn',
    kind: 'nb',
    glyph: '?',
    title: 'Jays fan, short turn',
    poster: 'A Blue Jays fan',
    place: 'Queen W, east of Spadina',
    desc: "The streetcar short-turned and dropped everyone off. A Blue Jays fan heading for the ballpark needs the stop at John St, where the next car picks up. The sign says 2 minutes. It might be lying.",
    x: 760,
    z: -12,
    minutes: 2,
    reward: 20,
    verb: 'Show the way',
    when: { from: 11, to: 19 },
    thanks: { quote: 'Made it! First pitch is mine to miss another day.', by: 'the fan, at John St' },
    guide: {
      to: { level: 'street', x: 1075, z: -2, r: 6, label: 'The stop at Queen & John' },
      who: 'the fan',
      outfit: { jacket: 0x134a8e, pants: 0x30343c, hat: 0x134a8e, pack: null },
      seconds: 140,
      late: { reward: 8, quote: 'Missed that one, but here comes another. Thanks!' },
      way: 'East along Queen, past Peter, to John St.',
    },
  },
  {
    id: 'rink-rescue',
    kind: 'city',
    glyph: '?',
    title: 'Rink rescue',
    poster: 'The City',
    place: 'Nathan Phillips Square rink',
    desc: "A tourist on rental skates has been clinging to the boards for twenty minutes. Lend them an arm and get them round to the rink's west gate, where the benches are.",
    x: 1740,
    z: -113,
    minutes: 1,
    reward: 15,
    verb: 'Lend an arm',
    when: { rink: true, from: 10, to: 22 },
    thanks: { quote: 'Never again. Well, maybe tomorrow. Thank you!', by: 'the tourist, on the bench' },
    guide: {
      to: { level: 'street', x: 1712, z: -95, r: 4, label: "The rink's west gate" },
      who: 'the tourist',
      outfit: { jacket: 0xe8a33d, pants: 0x3a4a5a, hat: 0xc42539, pack: null },
      way: 'Along the boards, round the west end of the rink.',
    },
  },
  {
    id: 'goose',
    kind: 'city',
    glyph: '!',
    title: 'Goose standoff',
    poster: 'A streetcar driver',
    place: 'Nathan Phillips Square, by Queen',
    desc: 'A Canada goose is waddling up and down the edge of the square by Queen, honking at every 501 that goes by. Chasing it only makes it angrier. Stop close by, crouch and hold still, and it comes to you.',
    x: 1722,
    z: -24,
    minutes: 2,
    reward: 20,
    verb: 'Help with the goose',
    when: { from: 7, to: 19 },
    figure: { jacket: 0x3d4a5c, pants: 0x2a2a2a, hat: 0x3d4a5c, pack: null },
    thanks: { quote: "It hissed at me for ten minutes and walked off with you like an old friend. Thank you!", by: 'the streetcar driver' },
    chase: GOOSE,
  },
  {
    id: 'toque',
    kind: 'nb',
    glyph: '!',
    title: 'Toque on the traffic light',
    poster: 'A Leafs fan',
    place: 'Queen & Spadina',
    desc: "The wind took a Leafs fan's lucky toque and left it on top of the traffic light at Queen & Spadina. Knock it down with snowballs, one ledge at a time, before game time.",
    x: 621,
    z: -20,
    minutes: 2,
    reward: 20,
    verb: 'Make snowballs',
    when: { maxTemp: 5 },
    figure: { jacket: 0x1d3f8f, pants: 0x30343c, hat: null, pack: null },
    thanks: { quote: "It's back! We can't lose now. Thank you!", by: 'the fan, at Spadina' },
    cat: {
      stand: { x: 624, z: -18 },
      look: 'toque',
      // the signal pole on the north-east corner (as streetLife.ts plants it): on its cap, snagged on the signal
      // head, on the walk signal, then on the sidewalk
      steps: [
        { x: 620.02, z: -15.8, y: 4.22 },
        { x: 620.02, z: -15.66, y: 3.95 },
        { x: 620.02, z: -15.66, y: 2.72 },
        { x: 620.9, z: -17, y: 0 },
      ],
      words: {
        near: 'Flick a snowball at the toque',
        far: 'Stand on the corner by the traffic light',
        aim: 'Flick up at the toque',
        sub: 'each snowball that hits knocks it down a ledge',
        done: "Here it comes!",
        aria: 'Throw a snowball at the toque (or press T)',
      },
    },
  },
  {
    id: 'pigeon-escalator',
    kind: 'nb',
    glyph: '*',
    title: 'Pigeon on the escalator',
    poster: 'A PATH security guard',
    place: 'PATH · First Canadian Place',
    level: 'path',
    desc: 'A pigeon got into the PATH and has been riding the escalators like it has a meeting. Find it; the guard has a box to carry it back outside.',
    x: 1730.5,
    z: 291.5,
    minutes: 3,
    reward: 15,
    verb: 'Look for it',
    when: { weekdays: true, from: 7, to: 19 },
    figure: { jacket: 0x1f2a36, pants: 0x1f2a36, hat: 0x1f2a36, pack: null },
    thanks: { quote: "Out it goes. Third one this week. Thank you!", by: 'the security guard' },
    find: {
      item: 'the pigeon',
      color: 0x8a8f99,
      look: 'pigeon',
      at: { level: 'path', x: 1784.5, z: 427.5 },
      label: 'Somewhere in the PATH, towards the TD Centre',
      hint: 'last seen riding an escalator towards the TD Centre',
      back: 'Back to the guard at First Canadian Place',
      way: 'Back north through the PATH to First Canadian Place.',
    },
  },
  {
    id: 'proposal',
    kind: 'nb',
    glyph: '*',
    title: 'The proposal',
    poster: 'Someone very nervous',
    place: 'The TORONTO sign',
    desc: "They were about to propose in front of the TORONTO sign and dropped the ring box in the snow. Their partner arrives any minute. Find it, fast and quietly.",
    x: 1735,
    z: -72,
    minutes: 2,
    reward: 25,
    verb: 'Look for it',
    when: { from: 16, to: 22 },
    figure: { jacket: 0x2b2f3a, pants: 0x2b2f3a, hat: null, pack: null },
    thanks: { quote: 'They said yes!! You have to come to the wedding.', by: 'the happy couple' },
    find: {
      item: 'the ring box',
      color: 0xc42539,
      at: { level: 'street', x: 1808, z: -60 },
      label: 'Somewhere on Nathan Phillips Square',
      hint: 'they were pacing by the lawn on the east side',
      back: 'Back to the TORONTO sign',
      way: 'Back west along the rink to the TORONTO sign.',
    },
  },
]

/** Mission markers on the map: the missions not done today. */
export const missionById = (id: string | null) => MISSIONS.find((m) => m.id === id) ?? null

// ---------- progress, kept on the phone ----------

const KEY = 'sq.missions.v1'
type Saved = { thanks: number; done: Partial<Record<MissionId, string>> }

/** Toronto's date, "YYYY-MM-DD": a mission done today comes back tomorrow. */
export const torontoDay = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(ms)

function readSaved(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Saved | null
    if (s && typeof s.thanks === 'number') return { thanks: s.thanks, done: s.done ?? {} }
  } catch {
    /* storage blocked: start fresh */
  }
  return { thanks: 0, done: {} }
}

export const progress = createStore<Saved>(readSaved(), (s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
})

export const doneToday = (id: MissionId) => progress.get().done[id] === torontoDay()

/** Ice on the Nathan Phillips Square pool from December to mid-March, as the City runs the rink; water the rest of the year. */
export function rinkSeason(ms: number) {
  const [, m, d] = torontoDay(ms).split('-').map(Number)
  return m === 12 || m === 1 || m === 2 || (m === 3 && d <= 15)
}

const WEEKDAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short' })

/** Whether a mission is out at this time (Toronto's clock) in this weather. */
export function isOut(m: MissionDef, ms: number, weather: Kind, tempC: number | null = null, snowOnGround = false): boolean {
  return !m.when || whenOut(m.when, ms, weather, tempC, snowOnGround)
}

function whenOut(w: When, ms: number, weather: Kind, tempC: number | null, snowOnGround: boolean): boolean {
  if (w.any && !w.any.some((v) => whenOut(v, ms, weather, tempC, snowOnGround))) return false
  if (w.except?.includes(weather)) return false
  if (w.snowy && weather !== 'snow' && !snowOnGround) return false
  if (w.weather && !w.weather.includes(weather)) return false
  if (w.maxTemp !== undefined && !(tempC !== null ? tempC <= w.maxTemp : weather === 'snow' || weather === 'freezing')) return false
  if (w.rink && !rinkSeason(ms)) return false
  if (w.weekdays && /Sat|Sun/.test(WEEKDAY.format(ms))) return false
  if (w.from !== undefined && w.to !== undefined) {
    const { h, m: min } = torontoHM(ms)
    const t = h + min / 60
    const inside = w.from <= w.to ? t >= w.from && t < w.to : t >= w.from || t < w.to
    if (!inside) return false
  }
  return true
}

/** The markers to show: missions out right now (the game's clock and weather) and not done today. */
export function liveMarkers(): MissionDef[] {
  const ms = gameNow()
  const now = weatherNow()
  return MISSIONS.filter((m) => !doneToday(m.id) && isOut(m, ms, now.kind, now.tempC, now.snowOnGround))
}

/** The level a mission's marker is on. */
export const levelOf = (m: MissionDef): Level => m.level ?? 'street'

// ---------- the mission being played ----------

export type Stage = 'chase' | 'hold' | 'guide' | 'find' | 'deliver' | 'ride' | 'coax' | 'scrape' | 'feed' | 'done'

export type MissionState = {
  id: MissionId | null
  stage: Stage | null
  /** chase: the hiding spot it's at or running to (1–3), and whether it's running */
  spot: number
  running: boolean
  /** metres from the player to the raccoon */
  ahead: number
  /** hold: 0..1 */
  hold: number
  /** hold: the thumb is down */
  holding: boolean
  /** a let-go too early: the raccoon dashes about for a moment */
  startled: boolean
  /** Show the way: metres to the person walking with you (Infinity when they're on another level) */
  gap: number
  follow: FollowMode | null
  /** why they're waiting: you went too far, or out into the rain */
  why: WaitWhy
  /** a timed one: whole seconds left */
  left: number | null
  /** the countdown ran out: arriving still counts, for fewer Thanks */
  late: boolean
  /** Delivery: what you're carrying, and how many of the people waiting have theirs */
  carrying: string | null
  handed: number
  of: number
  /** Find it: the meter (0 Cold – 4 Hot), and whether it's within reach to pick up */
  heat: Heat | null
  near: boolean
  /** the cat: treats that reached it so far; the shovel: how much of the stop is clear (0..1) */
  treats: number
  clear: number
  /** the last toss that went wide, for the HUD (crumbs can also land in the pool) */
  wide: 'left' | 'right' | 'short' | 'pool' | 'far' | null
  /** the pigeons: whole seconds the bench has been clear */
  calm: number
}

const IDLE: MissionState = {
  id: null,
  stage: null,
  spot: 0,
  running: false,
  ahead: 0,
  hold: 0,
  holding: false,
  startled: false,
  gap: 0,
  follow: null,
  why: null,
  left: null,
  late: false,
  carrying: null,
  handed: 0,
  of: 0,
  heat: null,
  near: false,
  treats: 0,
  clear: 0,
  wide: null,
  calm: 0,
}
export const mission = createStore<MissionState>({ ...IDLE })

/** Start a mission. `at`: where the player is (whoever posted a Show the way mission turns to face them). */
export function startMission(id: MissionId, at: Spot) {
  resetRaccoon()
  const def = missionById(id)
  if (def?.guide) {
    resetGuide({ level: levelOf(def), x: def.x, z: def.z }, at, def.guide.seconds)
    mission.set({ ...IDLE, id, stage: 'guide', follow: 'near', left: def.guide.seconds ?? null })
    return
  }
  if (def?.delivery) {
    const d = def.delivery
    resetCarry(d.stops.length, d.seconds)
    mission.set({ ...IDLE, id, stage: 'deliver', carrying: d.item, of: d.stops.length, left: d.seconds ?? null })
    return
  }
  if (def?.find) {
    resetCarry(1)
    mission.set({ ...IDLE, id, stage: 'find', heat: 0, of: 1 })
    return
  }
  if (def?.ride) {
    mission.set({ ...IDLE, id, stage: 'ride' })
    return
  }
  if (def?.cat) {
    mission.set({ ...IDLE, id, stage: 'coax', of: def.cat.steps.length - 1 })
    return
  }
  if (def?.pigeons) {
    flock.now = makeFlock(def.pigeons)
    mission.set({ ...IDLE, id, stage: 'feed' })
    return
  }
  if (def?.shovel) {
    snow.now = makeSnow(def.shovel)
    mission.set({ ...IDLE, id, stage: 'scrape', left: def.shovel.seconds })
    return
  }
  const chase = def?.chase ?? RACCOON
  resetCritter(chase)
  // the dog is sniffing about when you arrive; the others are already off
  mission.set({ ...IDLE, id, stage: 'chase', running: !chase.comeBack, spot: 1 })
}

/** Whoever posted a Find it, if the mission names no outfit for them. */
const OWNER: Outfit = { jacket: 0x5b6676, pants: 0x2f3a4a, hat: null, pack: null }

// ---------- the cat and the shovel ----------

/** A treat in the air (world/Chores.tsx draws it): when it was tossed, and whether it reaches the cat. */
export const toss = { at: -1, hit: false, wide: null as 'left' | 'right' | 'short' | null }

/** Toss a treat up at the cat. `toCat`: from where the flick started to the cat on screen. One that reaches it brings it a hop closer. */
export function tossTreat(f: Flick, toCat: { dx: number; dy: number }) {
  const s = mission.get()
  const def = missionById(s.id)?.cat
  if (s.stage !== 'coax' || !def || s.treats >= def.steps.length - 1) return
  const r = aimFlick(f, toCat)
  Object.assign(toss, { at: performance.now(), hit: r === 'hit', wide: r === 'hit' ? null : r })
  if (r === 'hit') mission.set({ treats: s.treats + 1, wide: null })
  else mission.set({ wide: r })
}

/** The pigeons and the crumbs on the ground, made when the mission starts (world/Pigeons.tsx steps and draws them). */
export const flock = { now: null as Flock | null }
/** A handful of crumbs in the air: from your hands to where it lands. */
export const crumbToss = { at: -1, from: { x: 0, z: 0 } as XZ, to: { x: 0, z: 0 } as XZ }

/**
 * Toss crumbs where the flick points (`yaw`: the camera's). A toss into the pool, one too weak to go anywhere, or one
 * landing too far from every pigeon to be seen, says so (the last still lands: they may wander near it later).
 */
export function tossCrumbs(f: Flick, yaw: number, from: XZ) {
  const s = mission.get()
  if (s.stage !== 'feed' || !s.near || !flock.now) return
  const aim = crumbLanding(f, yaw, from)
  if (!aim) return mission.set({ wide: 'short' })
  const pool = DATA.square?.pool
  const wet = !!pool && pointInRing(aim.x, aim.z, pool)
  // crumbs that would land on a bench, a wall or past the edge fall on the nearest open paving instead
  const to = wet ? aim : (navs.street.nearestWalkable(aim, 4) ?? aim)
  Object.assign(crumbToss, { at: performance.now(), from: { ...from }, to })
  if (wet) return mission.set({ wide: 'pool' })
  const far = !seen(flock.now, to)
  addCrumbs(flock.now, to)
  if (far) mission.set({ wide: 'far' })
  else if (s.wide) mission.set({ wide: null })
}

/** The snow on the stop being shovelled (cells left), made when the mission starts. */
export const snow = { now: null as Snow | null }

/** Scrape where the shovel is dragged over the ground; clear enough and the stop is done. */
export function scrapeAt(p: XZ) {
  const s = mission.get()
  if (s.stage !== 'scrape' || !snow.now || !s.near) return
  if (!scrape(snow.now, p)) return
  const c = Math.round(cleared(snow.now) * 100) / 100
  mission.set({ clear: c })
  if (c >= CLEAR_ENOUGH) completeMission()
}

/**
 * What you're after right now, so the game can point at it: the animal in a chase, or the cat (or toque) up high in a
 * flick mission. Null for everything else: a Find it is found with its hot-and-cold meter, and the people you walk
 * with or deliver to have their own markers.
 */
export function targetOf(s: MissionState = mission.get()): { x: number; y: number; z: number; what: string } | null {
  const def = missionById(s.id)
  if (!def) return null
  if ((s.stage === 'chase' || s.stage === 'hold') && def.chase) return { x: critter.x, y: critter.y, z: critter.z, what: `the ${def.chase.animal}` }
  if (s.stage === 'coax' && def.cat) {
    const at = def.cat.steps[Math.min(s.treats, def.cat.steps.length - 1)]
    return { x: at.x, y: at.y, z: at.z, what: def.cat.look === 'toque' ? 'the toque' : 'the cat' }
  }
  return null
}

/** The people a delivery goes to: its stops, or for a Find it, whoever posted it (back at the marker). */
export function stopsOf(def: MissionDef): Stop[] {
  if (def.delivery) return def.delivery.stops
  if (def.find) return [{ level: levelOf(def), x: def.x, z: def.z, r: 3.5, label: def.find.back, who: def.poster, outfit: def.figure ?? OWNER }]
  return []
}

/** Find it: pick up the lost thing (a tap on it, or the HUD's button) when it's within reach; then take it back. */
export function pickUp(p: Spot): boolean {
  const s = mission.get()
  const def = missionById(s.id)
  if (s.stage !== 'find' || !def?.find || !canPick(def.find.at, p)) return false
  resetCarry(1)
  mission.set({ stage: 'deliver', carrying: def.find.item, heat: null, near: false, handed: 0, of: 1 })
  return true
}

export function stopMission() {
  resetRaccoon()
  mission.set({ ...IDLE })
}

/** The mission's done: Thanks counted, marked done for today, the done card shows. */
export function completeMission() {
  const id = mission.get().id
  if (!id) return
  const def = missionById(id)!
  const p = progress.get()
  progress.set({ thanks: p.thanks + rewardOf(def, mission.get().late), done: { ...p.done, [id]: torontoDay() } })
  mission.set({ stage: 'done', holding: false, running: false })
}

/** The Thanks a mission earns: fewer for a timed one that ran out. */
const lateOf = (def: MissionDef) => def.guide?.late ?? def.delivery?.late ?? def.shovel?.late
export const rewardOf = (def: MissionDef, late: boolean) => (late && lateOf(def) ? lateOf(def)!.reward : def.reward)
/** The done card's thank-you. */
export const thanksOf = (def: MissionDef, late: boolean) => (late && lateOf(def) ? { quote: lateOf(def)!.quote, by: def.thanks.by } : def.thanks)

// ---------- the chases: the raccoon, the squirrel, the dog (routes and rules in chases.ts) ----------

export { BOLT, CORNERED, HOLD_SECONDS, RACCOON_PATH } from './chases'

/** The chase being played (or the raccoon's, so tests and tools that ask before a mission get an answer). */
const chaseNow = () => missionById(mission.get().id)?.chase ?? RACCOON
export const LAST_SPOT = lastSpot(RACCOON)

/** Where the animal is (for drawing, the camera and taps): one at a time. */
export const critter = { x: RACCOON_PATH[0].x, z: RACCOON_PATH[0].z, y: 0, heading: 0, seg: 0, t: 0, startle: 0, still: 0, from: 0 }
/** The raccoon's old name for the animal being chased (tests and test hooks). */
export const raccoon = critter

export function resetCritter(def: ChaseDef = RACCOON) {
  Object.assign(critter, { x: def.path[0].x, z: def.path[0].z, y: def.path[0].y ?? 0, heading: 0, seg: 0, t: 0, startle: 0, still: 0, from: 0 })
}
export const resetRaccoon = () => resetCritter(RACCOON)

/** Run along the route (looping for the dog) until the next hiding spot; returns true when it got there. */
function run(def: ChaseDef, dt: number, spot: number): boolean {
  const r = critter
  const n = def.path.length
  const loop = !!def.comeBack
  let step = def.speed * dt
  let arrived = false
  while (step > 0 && (loop || r.seg < n - 1)) {
    const a = def.path[r.seg]
    const b = def.path[(r.seg + 1) % n]
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1e-6
    const left = (1 - r.t) * len
    r.heading = Math.atan2(b.z - a.z, b.x - a.x)
    if (step < left) {
      r.t += step / len
      step = 0
    } else {
      step -= left
      r.seg = (r.seg + 1) % n
      r.t = 0
      if (def.path[r.seg].spot === spot) {
        arrived = true
        break
      }
    }
  }
  const a = def.path[r.seg]
  const b = def.path[(r.seg + 1) % n]
  const t = arrived || (!loop && r.seg >= n - 1) ? 0 : r.t
  r.x = a.x + (b.x - a.x) * t
  r.z = a.z + (b.z - a.z) * t
  r.y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t
  return arrived
}

/**
 * One step of the chase. `px, pz`: the player (null when they're underground: it waits); `still`: they're standing
 * still (the dog only comes back to someone who isn't chasing it). Moves the animal along its route and moves the
 * mission on: running → waiting at a spot → bolting when you come close → cornered → held (the dog: → crouch →
 * it trots back → leash on).
 */
export function stepChase(dt: number, px: number | null, pz: number | null, still = false) {
  const s = mission.get()
  if (!s.stage || (s.stage !== 'chase' && s.stage !== 'hold')) return
  const def = chaseNow()
  if (def.comeBack) return stepDog(def, dt, px, pz, still)
  const r = critter
  const patch: Partial<MissionState> = {}
  if (s.running && run(def, dt, s.spot)) patch.running = false
  const ahead = px === null || pz === null ? Infinity : Math.hypot(r.x - px, r.z - pz)
  patch.ahead = Math.round(ahead)
  const waiting = (patch.running ?? s.running) === false
  const last = lastSpot(def)
  if (s.stage === 'chase' && waiting && ahead < (s.spot === last ? def.cornered : def.bolt)) {
    if (s.spot === last) Object.assign(patch, { stage: 'hold' as Stage, hold: 0 })
    else Object.assign(patch, { running: true, spot: s.spot + 1 })
  }
  if (s.stage === 'hold') {
    r.startle = Math.max(0, r.startle - dt)
    // walk off and it slips away to its corner again: the chase picks up from there
    if (ahead > def.cornered * 2) {
      mission.set({ stage: 'chase', hold: 0, holding: false, startled: false, ahead: patch.ahead })
      return
    }
    if (s.holding && r.startle === 0) {
      const hold = Math.min(1, s.hold + dt / def.holdSeconds)
      patch.hold = hold
      if (hold >= 1) {
        mission.set(patch)
        completeMission()
        return
      }
    }
    patch.startled = r.startle > 0
  }
  // only tell the HUD when something it shows changed (not every frame)
  const cur = mission.get() as Record<string, unknown>
  if (Object.entries(patch).some(([k, v]) => cur[k] !== v)) mission.set(patch)
}
/** The raccoon heist's name for it (the tests). */
export const stepRaccoon = stepChase

/** The dog: laps while you chase it; crouch within reach of it and hold still, and it trots back to you. */
function stepDog(def: ChaseDef, dt: number, px: number | null, pz: number | null, still: boolean) {
  const s = mission.get()
  const r = critter
  const patch: Partial<MissionState> = {}
  const ahead = px === null || pz === null ? Infinity : Math.hypot(r.x - px, r.z - pz)
  r.still = still ? r.still + dt : 0
  if (s.stage === 'chase') {
    if (s.running) {
      if (run(def, dt, s.spot)) patch.running = false
    } else if (ahead < def.bolt && !still) {
      // you came at it: it's a game, and it's off to its next spot
      Object.assign(patch, { running: true, spot: (s.spot % lastSpot(def)) + 1 })
    } else if (ahead < def.cornered && r.still > 0.6) {
      // you stopped nearby: crouch, and it may come
      Object.assign(patch, { stage: 'hold' as Stage, hold: 0 })
      r.from = ahead
    }
  } else if (s.stage === 'hold') {
    if (!still || ahead > def.cornered + 3) {
      // you moved (or wandered off): it bolts again
      Object.assign(patch, { stage: 'chase' as Stage, running: true, holding: false, hold: 0, spot: (s.spot % lastSpot(def)) + 1 })
    } else if (s.holding) {
      const k = Math.min(1, (DOG_TROT * dt) / Math.max(ahead, 1e-6))
      r.heading = Math.atan2((pz ?? r.z) - r.z, (px ?? r.x) - r.x)
      r.x += ((px ?? r.x) - r.x) * k
      r.z += ((pz ?? r.z) - r.z) * k
      const d = Math.hypot(r.x - (px ?? r.x), r.z - (pz ?? r.z))
      patch.hold = Math.max(0, Math.min(1, 1 - (d - DOG_REACH) / Math.max(1e-6, r.from - DOG_REACH)))
      if (d <= DOG_REACH) {
        mission.set({ ...patch, hold: 1 })
        completeMission()
        return
      }
    }
  }
  patch.ahead = Math.round(ahead)
  const cur = mission.get() as Record<string, unknown>
  if (Object.entries(patch).some(([k, v]) => cur[k] !== v)) mission.set(patch)
}

/** The thumb comes down on the hold pad, or lifts. Lifting too soon startles it: the hold starts again. */
export function setHolding(down: boolean) {
  const s = mission.get()
  if (s.stage !== 'hold') return
  if (!down && s.hold > 0 && s.hold < 1) {
    if (chaseNow().comeBack) {
      // the dog bolts again
      mission.set({ stage: 'chase', running: true, holding: false, hold: 0, startled: false, spot: (s.spot % lastSpot(chaseNow())) + 1 })
      return
    }
    critter.startle = 1.2
    mission.set({ holding: false, hold: 0, startled: true })
    return
  }
  mission.set({ holding: down })
}
