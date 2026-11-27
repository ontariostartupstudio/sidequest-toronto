// The missions: what each one is, where its marker stands, when it's out, and how it plays. The game loop
// (world/Raccoon.tsx, world/Guide.tsx) and the HUD (mission card, objective line, hold pad, done card) read the
// `mission` store. Thanks and which missions are done today are kept on the phone until accounts arrive (P1-4).

import { createStore } from './store'
import type { MarkerDef, MarkerKind } from './level'
import type { Level } from './runtime'
import { resetGuide, type FollowMode, type GuideDef, type Spot, type WaitWhy } from './guide'
import { gameNow, torontoHM } from './timeOfDay'
import { weatherNow, type Kind } from './weather'

export type MissionId = 'raccoon' | 'path-visitor' | 'wrong-exit' | 'streetcar' | 'stay-dry' | 'courthouse' | 'walk-home'

/** When a mission is out: weekdays only, between two Toronto hours (wrapping past midnight), in some weather. */
export type When = { weekdays?: boolean; from?: number; to?: number; weather?: Kind[] }

export type MissionDef = MarkerDef & {
  id: MissionId
  kind: MarkerKind
  /** the level its marker (and whoever posted it) is on: the street unless it says */
  level?: Level
  when?: When
  /** a "Show the way" mission: who walks with you, and where to */
  guide?: GuideDef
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

const WEEKDAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', weekday: 'short' })

/** Whether a mission is out at this time (Toronto's clock) in this weather. */
export function isOut(m: MissionDef, ms: number, weather: Kind): boolean {
  const w = m.when
  if (!w) return true
  if (w.weather && !w.weather.includes(weather)) return false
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
  const kind = weatherNow().kind
  return MISSIONS.filter((m) => !doneToday(m.id) && isOut(m, ms, kind))
}

/** The level a mission's marker is on. */
export const levelOf = (m: MissionDef): Level => m.level ?? 'street'

// ---------- the mission being played ----------

export type Stage = 'chase' | 'hold' | 'guide' | 'done'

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
  mission.set({ ...IDLE, id, stage: 'chase', running: true, spot: 1 })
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
export const rewardOf = (def: MissionDef, late: boolean) => (late && def.guide?.late ? def.guide.late.reward : def.reward)
/** The done card's thank-you. */
export const thanksOf = (def: MissionDef, late: boolean) => (late && def.guide?.late ? { quote: def.guide.late.quote, by: def.thanks.by } : def.thanks)

// ---------- the raccoon ----------

type Way = { x: number; z: number; y?: number; spot?: number }

/**
 * Its route, in the map's frame: from the ice chest at Lam's, across Queen with the light, down the east side of
 * Bathurst and along Perry Lane, the back lane behind the south side. It stops at three hiding spots: behind a green
 * bin, up on a garage roof, and cornered at the board fence where the lane bends south.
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
export const LAST_SPOT = 3
/** It runs a little faster than you do. */
export const RACCOON_SPEED = 7
/** Come this close and it bolts for the next spot (at the last one, it's cornered). */
export const BOLT = 6
export const CORNERED = 4.5
/** Seconds of holding still before it drops the lunch. */
export const HOLD_SECONDS = 2

export const raccoon = { x: RACCOON_PATH[0].x, z: RACCOON_PATH[0].z, y: 0, heading: 0, seg: 0, t: 0, startle: 0 }

export function resetRaccoon() {
  Object.assign(raccoon, { x: RACCOON_PATH[0].x, z: RACCOON_PATH[0].z, y: 0, heading: 0, seg: 0, t: 0, startle: 0 })
}

/**
 * One step of the chase. `px, pz`: the player (null when they're underground: it waits). Moves the raccoon along its
 * route, and moves the mission on: running → waiting at a spot → bolting when you come close → cornered → held.
 */
export function stepRaccoon(dt: number, px: number | null, pz: number | null) {
  const s = mission.get()
  if (s.id !== 'raccoon' || !s.stage || s.stage === 'done') return
  const r = raccoon
  const patch: Partial<MissionState> = {}
  if (s.running) {
    let step = RACCOON_SPEED * dt
    while (step > 0 && r.seg < RACCOON_PATH.length - 1) {
      const a = RACCOON_PATH[r.seg]
      const b = RACCOON_PATH[r.seg + 1]
      const len = Math.hypot(b.x - a.x, b.z - a.z)
      const left = (1 - r.t) * len
      if (step < left) {
        r.t += step / len
        step = 0
      } else {
        step -= left
        r.seg++
        r.t = 0
        if (RACCOON_PATH[r.seg].spot === s.spot) {
          patch.running = false
          break
        }
      }
      r.heading = Math.atan2(b.z - a.z, b.x - a.x)
    }
    const a = RACCOON_PATH[r.seg]
    const b = RACCOON_PATH[Math.min(r.seg + 1, RACCOON_PATH.length - 1)]
    const t = patch.running === false ? 0 : r.t
    r.x = a.x + (b.x - a.x) * t
    r.z = a.z + (b.z - a.z) * t
    r.y = (a.y ?? 0) + ((b.y ?? 0) - (a.y ?? 0)) * t
  }
  const ahead = px === null || pz === null ? Infinity : Math.hypot(r.x - px, r.z - pz)
  patch.ahead = Math.round(ahead)
  const waiting = (patch.running ?? s.running) === false
  if (s.stage === 'chase' && waiting && ahead < (s.spot === LAST_SPOT ? CORNERED : BOLT)) {
    if (s.spot === LAST_SPOT) Object.assign(patch, { stage: 'hold' as Stage, hold: 0 })
    else Object.assign(patch, { running: true, spot: s.spot + 1 })
  }
  if (s.stage === 'hold') {
    r.startle = Math.max(0, r.startle - dt)
    // walk off and it slips away to its corner again: the chase picks up from there
    if (ahead > CORNERED * 2) {
      mission.set({ stage: 'chase', hold: 0, holding: false, startled: false, ahead: patch.ahead })
      return
    }
    if (s.holding && r.startle === 0) {
      const hold = Math.min(1, s.hold + dt / HOLD_SECONDS)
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

/** The thumb comes down on the hold pad, or lifts. Lifting too soon startles it: the hold starts again. */
export function setHolding(down: boolean) {
  const s = mission.get()
  if (s.stage !== 'hold') return
  if (!down && s.hold > 0 && s.hold < 1) {
    raccoon.startle = 1.2
    mission.set({ holding: false, hold: 0, startled: true })
    return
  }
  mission.set({ holding: down })
}
