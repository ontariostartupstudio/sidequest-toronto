// Lighting presets. Day is the default look (bright, sun shadows, like the reference game Bach picked);
// dusk and night come from the pitch's style sample. Step 3 drives this from Toronto time; until then
// `?time=day|dusk|night` previews them.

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
  shadows: boolean
  clouds: boolean
  cloud: number
  /** exposure for the filmic tone mapping */
  exposure: number
}

export const PRESETS: Record<TimeKey, TimePreset> = {
  day: {
    sky: 'linear-gradient(#6fa6dc, #b9d6ef 55%, #e9f1f7)',
    fog: 0xd2e2ef,
    hemi: [0xdcecff, 0xb3a68f, 1.15],
    sun: [0xfff0d8, 2.7, [-38, 62, 26]],
    windows: 0.03,
    lamps: 0.1,
    skyline: 0,
    haze: 0xa7b9cc,
    shadows: true,
    clouds: true,
    cloud: 0xffffff,
    exposure: 1.0,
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
    shadows: true,
    clouds: true,
    cloud: 0xe6b8a8,
    exposure: 1.1,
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
    shadows: false,
    clouds: false,
    cloud: 0x3a4660,
    exposure: 1.2,
  },
}

function initial(): TimeKey {
  if (typeof location === 'undefined') return 'day'
  const m = /[?&]time=(day|dusk|night)\b/.exec(location.search)
  return (m?.[1] as TimeKey) ?? 'day'
}

export const TIME: TimeKey = initial()
export const TOD: TimePreset = PRESETS[TIME]
