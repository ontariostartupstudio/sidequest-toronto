// Toronto's weather, live from Environment Canada (Meteorological Service of Canada open data: no key, free for
// commercial use with the credit "Data Source: Environment and Climate Change Canada"). The game reads the Toronto
// city page's current conditions, and the Toronto City station's daily climate record for snow on the ground.
// Fetched from the phone (the service allows any origin), once at start and every 15 minutes, kept on the device
// for 15 minutes. If it fails the sky is clear and the chip shows the time only.

import { createStore, settings, type WeatherPick } from './store'

export type Kind = 'clear' | 'cloudy' | 'rain' | 'freezing' | 'snow' | 'fog' | 'storm'

export type Conditions = {
  kind: Kind
  /** Environment Canada's words ("Light Snow"), for the chip */
  text: string
  /** 0..1: light 0.45, moderate 0.7, heavy 1 */
  intensity: number
  /** 0..1 cloud cover, from the words */
  cloud: number
  /** fog, mist or haze as well (rain and fog) */
  fog: boolean
  tempC: number | null
  /** wind chill or humidex */
  feelsC: number | null
  windKmh: number
  /** compass bearing the wind blows from, degrees; null when calm or variable */
  windFrom: number | null
  /** snow lying on the ground */
  snowOnGround: boolean
}

const CITY_PAGE = 'https://api.weather.gc.ca/collections/citypageweather-realtime/items?f=json&lang=en&identifier=on-143'
const SNOW_DEPTH =
  'https://api.weather.gc.ca/collections/climate-daily/items?f=json&CLIMATE_IDENTIFIER=6158355&sortby=-LOCAL_DATE&limit=3'
export const CREDIT = 'Data Source: Environment and Climate Change Canada'
export const LICENCE_URL = 'https://eccc-msc.github.io/open-data/licence/readme_en/'

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW']

/** What the game draws for Environment Canada's words. */
export function classify(text: string): Pick<Conditions, 'kind' | 'intensity' | 'cloud' | 'fog'> {
  const t = text.toLowerCase()
  const intensity = /heavy/.test(t) ? 1 : /light|drizzle|flurr/.test(t) ? 0.45 : 0.7
  const fog = /fog|mist|haze|smoke/.test(t)
  const precip = (kind: Kind) => ({ kind, intensity, cloud: 1, fog })
  if (/thunder/.test(t)) return precip('storm')
  if (/freezing|ice pellet/.test(t)) return precip('freezing')
  if (/snow|flurr|ice crystal/.test(t)) return precip('snow')
  if (/rain|drizzle|shower/.test(t)) return precip('rain')
  // fog closes in; mist, haze and smoke, shallow fog and fog patches only soften the distance
  if (fog) return { kind: 'fog', intensity: /\bfog\b/.test(t) && !/shallow|patch/.test(t) ? 0.8 : 0.45, cloud: 0.9, fog }
  const cloud = /mostly cloudy/.test(t)
    ? 0.75
    : /partly/.test(t)
      ? 0.5
      : /mainly|a few clouds/.test(t)
        ? 0.3
        : /cloud|overcast/.test(t)
          ? 1
          : 0.1
  return { kind: cloud >= 0.75 ? 'cloudy' : 'clear', intensity: 0, cloud, fog: false }
}

type Obj = Record<string, unknown>
const at = (o: unknown, ...path: string[]): unknown => path.reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Obj)[k] : undefined), o)
const num = (v: unknown): number | null => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v))

/** Current conditions from a city page response, or null if it has none. */
export function parseCityPage(json: unknown, snowOnGround = false): Conditions | null {
  const p = at(json, 'features', '0', 'properties')
  if (!p) return null
  const cc = at(p, 'currentConditions')
  // about half of the city pages carry no observed condition; the first hourly forecast says what it's doing
  const text = String(at(cc, 'condition', 'en') ?? at(p, 'hourlyForecastGroup', 'hourlyForecasts', '0', 'condition', 'en') ?? '').trim()
  const tempC = num(at(cc, 'temperature', 'value', 'en'))
  if (!text && tempC === null) return null
  const dir = String(at(cc, 'wind', 'direction', 'value', 'en') ?? '')
  const bearing = num(at(cc, 'wind', 'bearing', 'value', 'en'))
  const compass = COMPASS.indexOf(dir)
  return {
    ...classify(text),
    text: text || 'Clear',
    tempC,
    feelsC: num(at(cc, 'windChill', 'value', 'en')) ?? num(at(cc, 'humidex', 'value', 'en')),
    windKmh: num(at(cc, 'wind', 'speed', 'value', 'en')) ?? 0,
    windFrom: bearing ?? (compass >= 0 ? compass * 22.5 : null),
    // lying snow doesn't last a thaw: above 3°C the record is taken as melted
    snowOnGround: snowOnGround && (tempC === null || tempC < 3),
  }
}

/**
 * Snow on the ground (cm > 0) in the latest record from today or yesterday (Toronto's date, `todayIso`
 * "YYYY-MM-DD"). Older readings don't count: snow two days ago may well be gone.
 */
export function parseSnowDepth(json: unknown, todayIso: string): boolean {
  const fs = at(json, 'features')
  if (!Array.isArray(fs)) return false
  const yesterday = new Date(Date.parse(`${todayIso}T12:00:00Z`) - 86400000).toISOString().slice(0, 10)
  for (const f of fs) {
    const day = String(at(f, 'properties', 'LOCAL_DATE') ?? '').slice(0, 10)
    if (day !== todayIso && day !== yesterday) continue
    const cm = num(at(f, 'properties', 'SNOW_ON_GROUND'))
    if (cm !== null) return cm > 0
  }
  return false
}

/** Toronto's date now, "YYYY-MM-DD". */
const torontoDate = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto' }).format(Date.now())

/** "4°C · Clear" */
export function weatherLabel(c: Conditions): string {
  return c.tempC === null ? c.text : `${Math.round(c.tempC)}°C · ${c.text}`
}

/** "wind NNW 8 km/h" */
export function windLabel(c: Conditions): string {
  if (c.windKmh < 1 || c.windFrom === null) return c.windKmh < 1 ? 'calm' : `wind ${Math.round(c.windKmh)} km/h`
  return `wind ${COMPASS[Math.round(c.windFrom / 22.5) % 16]} ${Math.round(c.windKmh)} km/h`
}

// ---------- pinned weather (Settings, `?weather=`) ----------

const PINNED: Record<Exclude<WeatherPick, 'toronto'> | 'fog' | 'storm', Conditions> = {
  clear: { kind: 'clear', text: 'Clear', intensity: 0, cloud: 0.15, fog: false, tempC: null, feelsC: null, windKmh: 8, windFrom: 270, snowOnGround: false },
  rain: { kind: 'rain', text: 'Rain', intensity: 0.7, cloud: 1, fog: false, tempC: null, feelsC: null, windKmh: 20, windFrom: 240, snowOnGround: false },
  snow: { kind: 'snow', text: 'Snow', intensity: 0.7, cloud: 1, fog: false, tempC: null, feelsC: null, windKmh: 12, windFrom: 300, snowOnGround: true },
  fog: { kind: 'fog', text: 'Fog', intensity: 0.8, cloud: 0.9, fog: true, tempC: null, feelsC: null, windKmh: 4, windFrom: 180, snowOnGround: false },
  storm: { kind: 'storm', text: 'Thunderstorm', intensity: 1, cloud: 1, fog: false, tempC: null, feelsC: null, windKmh: 35, windFrom: 250, snowOnGround: false },
}

const search = typeof location === 'undefined' ? '' : location.search
const URL_PICK = (/[?&]weather=(toronto|clear|rain|snow|fog|storm)\b/.exec(search)?.[1] ?? null) as keyof typeof PINNED | 'toronto' | null
let urlPick = URL_PICK

/** The weather in use: the visit's `?weather=`, else Settings. */
export function weatherPick(): keyof typeof PINNED | 'toronto' {
  return urlPick ?? settings.get().weather
}
export function pickWeather(p: WeatherPick) {
  urlPick = null
  settings.set({ weather: p })
}

// ---------- live state ----------

export type WeatherState = { live: Conditions | null; status: 'loading' | 'ok' | 'unavailable' }
export const weather = createStore<WeatherState>({ live: null, status: 'loading' })

/** What the sky shows: the pinned weather, or Toronto's (clear while it's loading or unavailable). */
export function weatherNow(): Conditions {
  const p = weatherPick()
  if (p !== 'toronto') return PINNED[p]
  return weather.get().live ?? PINNED.clear
}

const CACHE = 'sq.weather.v1'
const TTL = 15 * 60_000

async function getJson(url: string): Promise<unknown> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), 12_000)
  try {
    const r = await fetch(url, { signal: ctl.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally {
    clearTimeout(timer)
  }
}

async function refresh() {
  try {
    const [page, depth] = await Promise.all([getJson(CITY_PAGE), getJson(SNOW_DEPTH).catch(() => null)])
    const live = parseCityPage(page, depth ? parseSnowDepth(depth, torontoDate()) : false)
    if (!live) throw new Error('no current conditions')
    weather.set({ live, status: 'ok' })
    try {
      localStorage.setItem(CACHE, JSON.stringify({ t: Date.now(), live }))
    } catch {
      /* storage blocked: fine */
    }
  } catch {
    // keep the last good reading if there is one; otherwise the sky stays clear
    if (!weather.get().live) weather.set({ status: 'unavailable' })
  }
}

let started = false
/** Read the cache, fetch if it's stale, and refresh every 15 minutes. Call once. */
export function startWeather() {
  if (started || typeof window === 'undefined') return
  started = true
  let wait = 0
  try {
    const c = JSON.parse(localStorage.getItem(CACHE) ?? 'null') as { t: number; live: Conditions } | null
    const age = c ? Date.now() - c.t : Infinity
    if (c && c.live && age < TTL) {
      weather.set({ live: c.live, status: 'ok' })
      wait = TTL - age
    }
  } catch {
    /* no cache */
  }
  // refresh when the cached reading turns 15 minutes old (now, without one), then every 15 minutes
  setTimeout(() => {
    void refresh()
    setInterval(() => void refresh(), TTL)
  }, wait)
}
