// The sky, driven by Toronto's clock. The sun's real position over Toronto (sun.ts) blends four looks: day, the
// pitch's dusk (evening), a cooler dawn (morning) and night. Settings → Sky can pin day, dusk or night instead, and
// `?time=day|dusk|night` does the same for one visit; `?clock=HH:MM` sets Toronto's clock (playtest links).
//
// Everything lit by the sky reads the live state below: the lights and fog every frame (SkyDirector, Sky.tsx), and
// emissive materials (windows, lamps, signs, the skyline) through onSky(). Values change by uniforms and material
// properties only, never by switching a feature on or off, so a whole day passes without compiling a shader.

import * as THREE from 'three'
import { DATA } from './level'
import { settings, type SkyPick } from './store'
import { sunPosition } from './sun'

export type TimeKey = 'day' | 'dusk' | 'dawn' | 'night'

type Look = {
  /** the sky behind the canvas, top to bottom */
  sky: [number, number, number]
  fog: number
  hemi: [number, number, number]
  sun: [number, number]
  /** the sun's direction when this look is pinned (the live sky uses the real sun) */
  sunPos: [number, number, number]
  /** how dark shadows are, 0..1 */
  shadow: number
  /** emissive strength of lit windows, street lamps, distant skyline */
  windows: number
  lamps: number
  skyline: number
  /** tint of the distant skyline silhouettes */
  haze: number
  cloud: number
  /** exposure for the filmic tone mapping */
  exposure: number
}

export const LOOKS: Record<TimeKey, Look> = {
  day: {
    sky: [0x6fa6dc, 0xb9d6ef, 0xe9f1f7],
    fog: 0xd2e2ef,
    hemi: [0xdcecff, 0xb3a68f, 1.15],
    sun: [0xfff0d8, 2.7],
    sunPos: [-38, 62, 26],
    shadow: 1,
    windows: 0.03,
    lamps: 0.1,
    skyline: 0,
    haze: 0xa7b9cc,
    cloud: 0xffffff,
    exposure: 1.0,
  },
  dusk: {
    sky: [0x2c3a5e, 0xb98a8a, 0xefc6a0],
    fog: 0xd9a592,
    hemi: [0xb9a6c9, 0x6d6a80, 0.75],
    sun: [0xffb380, 0.85],
    sunPos: [60, 18, 30],
    shadow: 0.85,
    windows: 0.45,
    lamps: 1,
    skyline: 0.35,
    haze: 0x8e8aa3,
    cloud: 0xe6b8a8,
    exposure: 1.1,
  },
  dawn: {
    sky: [0x34466e, 0xc4a2b4, 0xf1d6bc],
    fog: 0xd6bcb8,
    hemi: [0xbfb8d8, 0x6f7082, 0.8],
    sun: [0xffc6a0, 0.9],
    sunPos: [-60, 18, -30],
    shadow: 0.85,
    windows: 0.35,
    lamps: 0.9,
    skyline: 0.25,
    haze: 0x9a98b0,
    cloud: 0xebc8c2,
    exposure: 1.08,
  },
  night: {
    sky: [0x070c18, 0x18253f, 0x263a5c],
    fog: 0x1c2a45,
    hemi: [0x4d64a0, 0x1a1f2b, 0.45],
    sun: [0xa9c1ff, 0.35],
    sunPos: [30, 50, 20],
    shadow: 0,
    windows: 0.55,
    lamps: 1.6,
    skyline: 1,
    haze: 0x2a3550,
    cloud: 0x3a4660,
    exposure: 1.2,
  },
}

// ---------- Toronto's clock ----------

const TZ = 'America/Toronto'
const parts = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hourCycle: 'h23' })

/** Toronto's wall-clock hour and minute at `ms`. */
export function torontoHM(ms: number): { h: number; m: number } {
  const p = parts.formatToParts(ms)
  return { h: +p.find((q) => q.type === 'hour')!.value % 24, m: +p.find((q) => q.type === 'minute')!.value }
}

/** "9:30 pm" */
export function clockLabel(ms: number): string {
  const { h, m } = torontoHM(ms)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`
}

/** Milliseconds to add to the real clock so Toronto reads `hhmm` ("21:30") now; 0 if it doesn't parse. */
export function clockOffset(hhmm: string | undefined, nowMs: number): number {
  const m = /^(\d{1,2}):?(\d{2})$/.exec(hhmm ?? '')
  if (!m || +m[1] > 23 || +m[2] > 59) return 0
  const cur = torontoHM(nowMs)
  let diff = (+m[1] * 60 + +m[2] - (cur.h * 60 + cur.m)) % 1440
  if (diff > 720) diff -= 1440
  if (diff <= -720) diff += 1440
  return diff * 60000
}

const search = typeof location === 'undefined' ? '' : location.search
let offset = clockOffset(/[?&]clock=([\d:]+)/.exec(search)?.[1], Date.now())
/** Toronto's time as the game shows it (the real time, or the playtest link's `?clock=`). */
export const gameNow = () => Date.now() + offset
/** Set Toronto's clock to "HH:MM" from now on (the smoke test walks it through a day). */
export function setClock(hhmm: string) {
  offset = clockOffset(hhmm, Date.now())
  since = Infinity
  clockListeners.forEach((f) => f())
}
const clockListeners = new Set<() => void>()
/** Called when the clock is set (not as it ticks). */
export function onClockSet(fn: () => void): () => void {
  clockListeners.add(fn)
  return () => clockListeners.delete(fn)
}

/** `?time=` pins the sky for this visit, over the saved setting. */
const URL_PICK = (/[?&]time=(day|dusk|night)\b/.exec(search)?.[1] as SkyPick | undefined) ?? null
let urlPick: SkyPick | null = URL_PICK
/** The sky in use: the visit's `?time=`, else Settings → Sky. */
export function skyPick(): SkyPick {
  return urlPick ?? settings.get().sky
}
/** Picking in Settings replaces the link's `?time=` for the rest of the visit. */
export function pickSky(p: SkyPick) {
  urlPick = null
  settings.set({ sky: p })
}

// ---------- the look at a given moment ----------

const RAD = Math.PI / 180
const { lat, lon } = DATA.source.origin
const ANGLE = DATA.source.angleDeg * RAD

/** A direction towards the sun in the map's frame (+x east along Queen, -z north), from compass bearing and height. */
export function sunDirection(azimuthDeg: number, elevationDeg: number, out = new THREE.Vector3()): THREE.Vector3 {
  const az = azimuthDeg * RAD
  const el = elevationDeg * RAD
  const e = Math.cos(el) * Math.sin(az)
  const n = Math.cos(el) * Math.cos(az)
  return out.set(e * Math.cos(ANGLE) + n * Math.sin(ANGLE), Math.sin(el), e * Math.sin(ANGLE) - n * Math.cos(ANGLE)).normalize()
}

/** How many windows are lit at this Toronto hour, 0..1 (full in the evening, fewer after 11 pm, fewest before dawn). */
export function occupancy(h: number): number {
  if (h >= 17 && h < 23) return 1
  if (h >= 23) return 1 - (h - 23) * 0.25
  if (h < 2) return 0.75 - h * 0.15
  if (h < 5) return 0.45
  if (h < 7) return 0.45 + (h - 5) * 0.2
  return 0.85
}

type Mix = { a: TimeKey; b: TimeKey; t: number }

/** Which looks to blend, by the sun's height (and whether it's morning). */
export function mixFor(elevation: number, morning: boolean): Mix {
  const low: TimeKey = morning ? 'dawn' : 'dusk'
  if (elevation >= 12) return { a: 'day', b: 'day', t: 0 }
  if (elevation >= 2) return { a: low, b: 'day', t: (elevation - 2) / 10 }
  if (elevation >= -6) return { a: 'night', b: low, t: (elevation + 6) / 8 }
  return { a: 'night', b: 'night', t: 0 }
}

export type SkyState = {
  skyTop: THREE.Color
  skyMid: THREE.Color
  skyBottom: THREE.Color
  fog: THREE.Color
  hemiSky: THREE.Color
  hemiGround: THREE.Color
  hemiI: number
  sunColor: THREE.Color
  sunI: number
  /** towards the sun (or the moon), unit length */
  sunDir: THREE.Vector3
  shadow: number
  windows: number
  lamps: number
  skyline: number
  haze: THREE.Color
  cloud: THREE.Color
  exposure: number
}

const blank = (): SkyState => ({
  skyTop: new THREE.Color(),
  skyMid: new THREE.Color(),
  skyBottom: new THREE.Color(),
  fog: new THREE.Color(),
  hemiSky: new THREE.Color(),
  hemiGround: new THREE.Color(),
  hemiI: 0,
  sunColor: new THREE.Color(),
  sunI: 0,
  sunDir: new THREE.Vector3(0, 1, 0),
  shadow: 0,
  windows: 0,
  lamps: 0,
  skyline: 0,
  haze: new THREE.Color(),
  cloud: new THREE.Color(),
  exposure: 1,
})

const NUMS = ['hemiI', 'sunI', 'shadow', 'windows', 'lamps', 'skyline', 'exposure'] as const
const COLS = ['skyTop', 'skyMid', 'skyBottom', 'fog', 'hemiSky', 'hemiGround', 'sunColor', 'haze', 'cloud'] as const

const ca = new THREE.Color()
const cb = new THREE.Color()
const va = new THREE.Vector3()
const vb = new THREE.Vector3()
const MOON = new THREE.Vector3(...LOOKS.night.sunPos).normalize()

function lookInto(out: SkyState, a: Look, b: Look, t: number) {
  const mixc = (k: (l: Look) => number, o: THREE.Color) => o.copy(ca.setHex(k(a))).lerp(cb.setHex(k(b)), t)
  mixc((l) => l.sky[0], out.skyTop)
  mixc((l) => l.sky[1], out.skyMid)
  mixc((l) => l.sky[2], out.skyBottom)
  mixc((l) => l.fog, out.fog)
  mixc((l) => l.hemi[0], out.hemiSky)
  mixc((l) => l.hemi[1], out.hemiGround)
  mixc((l) => l.sun[0], out.sunColor)
  mixc((l) => l.haze, out.haze)
  mixc((l) => l.cloud, out.cloud)
  const n = (x: number, y: number) => x + (y - x) * t
  out.hemiI = n(a.hemi[2], b.hemi[2])
  out.sunI = n(a.sun[1], b.sun[1])
  out.shadow = n(a.shadow, b.shadow)
  out.windows = n(a.windows, b.windows)
  out.lamps = n(a.lamps, b.lamps)
  out.skyline = n(a.skyline, b.skyline)
  out.exposure = n(a.exposure, b.exposure)
  out.sunDir.copy(va.set(...a.sunPos).normalize()).lerp(vb.set(...b.sunPos).normalize(), t).normalize()
}

/** The sky for Toronto at `ms`, or the pinned look. */
export function skyAt(ms: number, pick: SkyPick, out: SkyState = blank()): SkyState {
  if (pick !== 'toronto') {
    const l = LOOKS[pick]
    lookInto(out, l, l, 0)
    return out
  }
  const { elevation, azimuth } = sunPosition(ms, lat, lon)
  const m = mixFor(elevation, azimuth < 180)
  lookInto(out, LOOKS[m.a], LOOKS[m.b], m.t)
  // the light comes from the real sun while it's up (never lower than 10°, or the shadows would cross the whole map);
  // from the moon's fixed spot once it's dark, turning across as the sun goes
  const sun = sunDirection(azimuth, Math.max(elevation, 10), va)
  const k = Math.min(1, Math.max(0, (elevation + 6) / 6))
  out.sunDir.copy(MOON).lerp(sun, k).normalize()
  const { h, m: min } = torontoHM(ms)
  out.windows *= occupancy(h + min / 60)
  return out
}

// ---------- the live state ----------

/** The sky as drawn now: eased towards skyAt() so changes (a pick in Settings, dusk) never jump. */
export const sky: SkyState = skyAt(gameNow(), skyPick())
const target = blank()
/** Shared with the building material's shader, so lit windows follow the sky without touching each material. */
export const SKY_UNIFORMS = { uWin: { value: sky.windows } }

const listeners = new Set<(s: SkyState) => void>()
/** Called now and whenever the sky changes. Returns the unsubscribe. */
export function onSky(fn: (s: SkyState) => void): () => void {
  listeners.add(fn)
  fn(sky)
  return () => listeners.delete(fn)
}

/**
 * A material's emissive strength from the sky; it unsubscribes itself when the material is disposed (tiles come
 * and go).
 */
export function bindSky(mat: THREE.Material, fn: (s: SkyState) => void) {
  const off = onSky(fn)
  mat.addEventListener('dispose', off)
}

let since = Infinity
/** Advance the sky by `dt` seconds of frame time. Recomputes the target every 2 s; eases at about a second. */
export function stepSky(dt: number) {
  since += dt
  if (since >= 2) {
    since = 0
    skyAt(gameNow(), skyPick(), target)
  }
  const k = 1 - Math.exp(-dt * 2.5)
  let moved = 0
  for (const c of COLS) {
    const from = sky[c]
    const to = target[c]
    moved = Math.max(moved, Math.abs(from.r - to.r), Math.abs(from.g - to.g), Math.abs(from.b - to.b))
    from.lerp(to, k)
  }
  for (const n of NUMS) {
    moved = Math.max(moved, Math.abs(sky[n] - target[n]))
    sky[n] += (target[n] - sky[n]) * k
  }
  moved = Math.max(moved, sky.sunDir.distanceTo(target.sunDir))
  sky.sunDir.lerp(target.sunDir, k).normalize()
  if (moved < 0.0005) return
  SKY_UNIFORMS.uWin.value = sky.windows
  listeners.forEach((f) => f(sky))
}

/** Settings changed: take the new target at the next frame. */
settings.subscribe(() => {
  since = Infinity
})

/** How dark it is, for things lit all night (signs, the PATH door panels, hiding the clouds): 0 by day, 1 at night. */
export function nightness(s: SkyState): number {
  // from the lamps, which (unlike the windows) don't thin out after midnight
  const d = LOOKS.day.lamps
  return Math.min(1, Math.max(0, (s.lamps - d) / (LOOKS.night.lamps - d)))
}

/** The CSS gradient behind the canvas. */
export function skyCss(s: SkyState = sky): string {
  return `linear-gradient(#${s.skyTop.getHexString()}, #${s.skyMid.getHexString()} 60%, #${s.skyBottom.getHexString()})`
}
