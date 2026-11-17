// Lighting presets, taken from the pitch's style sample. Step 3 drives this from Toronto time; until then
// it is dusk (the pitch default), and `?time=day|dusk|night` previews the others.

export type TimeKey = 'day' | 'dusk' | 'night'

export type TimePreset = {
  /** CSS background behind the canvas (the sky) */
  sky: string
  fog: number
  hemi: [number, number, number]
  sun: [number, number, [number, number, number]]
  /** emissive strength of lit windows, street lamps, distant skyline */
  windows: number
  lamps: number
  skyline: number
  /** tint of the distant skyline silhouettes */
  haze: number
}

export const PRESETS: Record<TimeKey, TimePreset> = {
  day: {
    sky: 'linear-gradient(#a9c6de, #e6eef5 70%)',
    fog: 0xdde7ef,
    hemi: [0xdfeaf5, 0x8a8f99, 1.05],
    sun: [0xfff3df, 1.15, [-40, 60, 30]],
    windows: 0.05,
    lamps: 0.15,
    skyline: 0,
    haze: 0xb7c3d0,
  },
  dusk: {
    sky: 'linear-gradient(#2c3a5e, #b98a8a 62%, #efc6a0)',
    fog: 0xd9a592,
    hemi: [0xb9a6c9, 0x6d6a80, 0.75],
    sun: [0xffb380, 0.85, [60, 18, 30]],
    windows: 0.9,
    lamps: 1,
    skyline: 0.35,
    haze: 0x8e8aa3,
  },
  night: {
    sky: 'linear-gradient(#070c18, #18253f 70%, #263a5c)',
    fog: 0x1c2a45,
    hemi: [0x4d64a0, 0x1a1f2b, 0.45],
    sun: [0xa9c1ff, 0.35, [30, 50, 20]],
    windows: 1.25,
    lamps: 1.6,
    skyline: 1,
    haze: 0x2a3550,
  },
}

function initial(): TimeKey {
  if (typeof location === 'undefined') return 'dusk'
  const m = /[?&]time=(day|dusk|night)\b/.exec(location.search)
  return (m?.[1] as TimeKey) ?? 'dusk'
}

export const TIME: TimeKey = initial()
export const TOD: TimePreset = PRESETS[TIME]
