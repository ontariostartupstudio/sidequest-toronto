// Tiny external stores (no dependency). Game loop code reads `.get()` directly; React uses `useStore`.

import { useSyncExternalStore } from 'react'

export type Store<T> = {
  get: () => T
  set: (patch: Partial<T>) => void
  subscribe: (fn: () => void) => () => void
}

export function createStore<T extends object>(initial: T, onChange?: (v: T) => void): Store<T> {
  let state = initial
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set: (patch) => {
      state = { ...state, ...patch }
      onChange?.(state)
      subs.forEach((f) => f())
    },
    subscribe: (fn) => {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get)
}

// ---------- settings (persisted) ----------

export type TextSize = 's' | 'm' | 'l'
export type Graphics = 'high' | 'low'
/** Settings → Sky: Toronto's real time of day, or a pinned look */
export type SkyPick = 'toronto' | 'day' | 'dusk' | 'night'
/** Settings → Weather: Toronto's live weather, or a pinned one */
export type WeatherPick = 'toronto' | 'clear' | 'rain' | 'snow'
export type Settings = {
  leftHanded: boolean
  reduceMotion: boolean
  textSize: TextSize
  joystick: boolean
  showPerf: boolean
  /** high: sun shadows, people on the sidewalks; low: neither, and a lower resolution cap (older phones) */
  graphics: Graphics
  sky: SkyPick
  weather: WeatherPick
}

const KEY = 'sq.settings.v1'

function readSettings(): Settings {
  const prefersReduced =
    typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const base: Settings = {
    leftHanded: false,
    reduceMotion: prefersReduced,
    textSize: 'm',
    joystick: true,
    graphics: 'high',
    sky: 'toronto',
    weather: 'toronto',
    showPerf: typeof location !== 'undefined' && /[?&]debug\b/.test(location.search),
  }
  // URL overrides beat saved settings: ?debug shows the overlay, ?graphics=low|high picks the level
  const g = typeof location !== 'undefined' ? /[?&]graphics=(low|high)\b/.exec(location.search)?.[1] : undefined
  const overrides: Partial<Settings> = { ...(base.showPerf ? { showPerf: true } : {}), ...(g ? { graphics: g as Graphics } : {}) }
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...base, ...JSON.parse(raw), ...overrides }
  } catch {
    /* storage blocked: defaults are fine */
  }
  return { ...base, ...overrides }
}

export const settings = createStore<Settings>(readSettings(), (s) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    /* ignore */
  }
})

/** Graphics level for this session: read once at start, because shadows and scene contents are set up then. */
export const GRAPHICS: Graphics = settings.get().graphics

// ---------- one-time hints ----------

export function hintSeen(id: string): boolean {
  try {
    return localStorage.getItem(`sq.hint.${id}`) === '1'
  } catch {
    return false
  }
}
export function markHintSeen(id: string) {
  try {
    localStorage.setItem(`sq.hint.${id}`, '1')
  } catch {
    /* ignore */
  }
}

// ---------- game UI state ----------

/** A button the HUD shows for what the player can do here (board, take a bike, call a taxi…). */
export type RideAction = { id: string; label: string; secondary?: boolean; pressed?: boolean; /** acts while held down */ hold?: boolean }

export type GameUI = {
  ready: boolean
  /** riding something (or waiting for a taxi): the banner at the top */
  ride: { title: string; sub: string } | null
  actions: RideAction[]
  taxiSheet: boolean
  /** a short message shown for a few seconds */
  toast: string | null
  /** on the street, or underground: a station platform or the PATH */
  level: import('./runtime').Level
  /** riding Line 1: from where and where to, when it gets there (performance.now() ms), and whether it has */
  subway: { from: string; stops: string[]; towards: string; next: string; arrived: boolean; arriveAt: number } | null
  openMarker: string | null
  /** seconds from the tap that started the walk to arrival, for the open card */
  arrivedIn: number | null
  visited: string[]
  settingsOpen: boolean
  mapView: boolean
  /** in the map view underground: the PATH level a tap walks to (null: the one the player is on) */
  mapLevel: 'path' | 'pathLower' | null
  /** the PATH's "Where to?" list is open */
  whereTo: boolean
  hint: 'walk' | null
}

export const ui = createStore<GameUI>({
  ready: false,
  ride: null,
  actions: [],
  taxiSheet: false,
  toast: null,
  level: 'street',
  subway: null,
  openMarker: null,
  arrivedIn: null,
  visited: [],
  settingsOpen: false,
  mapView: false,
  mapLevel: null,
  whereTo: false,
  hint: null,
})
