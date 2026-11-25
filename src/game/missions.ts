// Step 3's missions: what each one is, where its marker stands, when it's out, and how it plays. The game loop
// (world/Raccoon.tsx) and the HUD (mission card, objective line, hold pad, done card) read the `mission` store.
// Thanks and which missions are done today are kept on the phone until accounts arrive (P1-4).

import { createStore } from './store'
import type { MarkerDef, MarkerKind } from './level'

export type MissionId = 'raccoon'

export type MissionDef = MarkerDef & {
  id: MissionId
  kind: MarkerKind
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

/** The markers to show: missions not done today. */
export function liveMarkers(): MissionDef[] {
  return MISSIONS.filter((m) => !doneToday(m.id))
}

// ---------- the mission being played ----------

export type Stage = 'chase' | 'hold' | 'done'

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
}

const IDLE: MissionState = { id: null, stage: null, spot: 0, running: false, ahead: 0, hold: 0, holding: false, startled: false }
export const mission = createStore<MissionState>({ ...IDLE })

export function startMission(id: MissionId) {
  resetRaccoon()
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
  progress.set({ thanks: p.thanks + def.reward, done: { ...p.done, [id]: torontoDay() } })
  mission.set({ stage: 'done', holding: false, running: false })
}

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
