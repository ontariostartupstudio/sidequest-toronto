// Getting around, the Hạ Long way: hop on a streetcar at a stop, take a Bike Share bike from a real dock, or call a
// taxi that drives to you and takes you somewhere. This module decides what the player can do right now (the HUD's
// action buttons) and carries out the choice; Player.tsx moves the player while riding.

import { DATA, MARKERS, REGIONS } from './level'
import { inRegions } from './regions'
import { floorOfLevel, LANDMARKS, pathWorld, placeName, type Link } from './path'
import { cam, nav, player, requests, setLevel, type Level } from './runtime'
import { distancesFrom, isPathLevel, planRoute } from './route'
import { arrivalAt, nextDepartures, OSGOODE, ST_ANDREW, SUBWAY, TRAIN_LEN, trainAt, type Dir, type Station } from './subway'
import { ENTRANCES, subwayClock } from './world/Station'
import { ui, type RideAction } from './store'
import type { Vehicle } from './traffic'
import { traffic } from './world/Traffic'

export type Ride =
  | { kind: 'streetcar'; v: Vehicle; alightNext: boolean }
  | { kind: 'taxi'; v: Vehicle; dest: string | null }
  | { kind: 'bike' }

/** Where a locked (not docked) bike was left, so the player can ride on later. */
export const lockedBike = { at: null as { x: number; z: number } | null }
/** A taxi that was called and is on its way or waiting (and since when it's been waiting). */
const called = { v: null as Vehicle | null, waitingSince: 0 }
const TAXI_WAITS_S = 60
const TAXI_GIVES_UP_M = 200

// Queen cars stop in the middle of the road: riders board from the kerb, across the traffic lane
const BOARD_REACH = 6.5
const DOCK_REACH = 4.5
const TAXI_REACH = 4.5
export const BIKE_SPEED = 2.1 // times running speed

const docks = DATA.docks
const near = (x: number, z: number, d: number) => Math.hypot(player.pos.x - x, player.pos.z - z) < d

/** Distance from the player to a vehicle's side (0 inside its footprint) and along it. */
function besideVehicle(v: Vehicle) {
  const hx = Math.cos(v.heading)
  const hz = Math.sin(v.heading)
  const ax = player.pos.x - v.x
  const az = player.pos.z - v.z
  const along = Math.abs(ax * hx + az * hz)
  const side = Math.abs(-ax * hz + az * hx)
  return { along, side: Math.max(0, side - v.wid / 2) }
}

/** Put the player on the kerb side of a vehicle (right-hand side of travel), on walkable ground. */
function stepOut(v: Vehicle) {
  const hx = Math.cos(v.heading)
  const hz = Math.sin(v.heading)
  // out to the side until there's a walkable spot clear of the vehicle (parked cars line the kerb). Sidewalk first,
  // whichever side it's on (right-hand side of travel tried first); any walkable spot if there's no sidewalk near
  const onSidewalk = (x: number, z: number) => {
    const r = traffic.nearestRoadPoint(x, z, 30)
    return !r || r.d > r.lane.w / 2 + 0.3
  }
  let spot: { x: number; z: number } | null = null
  for (const pass of ['sidewalk', 'any'] as const)
    for (const side of [1, -1])
      for (const out of [1.6, 2.6, 3.8, 5, 6.5, 8])
        for (const fwd of [0, 3, -3, 6, -6]) {
          if (spot) break
          const x = v.x - hz * (v.wid / 2 + out) * side + hx * fwd
          const z = v.z + hx * (v.wid / 2 + out) * side + hz * fwd
          if (nav.walkableAt({ x, z }) && (pass === 'any' || onSidewalk(x, z))) spot = { x, z }
        }
  spot ??= nav.nearestWalkable({ x: v.x - hz * 8, z: v.z + hx * 8 }, 15) ?? { x: v.x, z: v.z }
  player.pos.set(spot.x, player.pos.y, spot.z)
  player.vel.set(0, 0, 0)
  player.walk = null
}

/** Riding a streetcar or taxi, the camera pulls back and up so the street ahead shows over the roof. */
const RIDE_ZOOM = 0.42
const camBefore = { zoom: null as number | null }
function rideCamera(on: boolean) {
  if (on && camBefore.zoom === null) {
    camBefore.zoom = cam.zoomTarget
    cam.zoomTarget = Math.max(cam.zoomTarget, RIDE_ZOOM)
    ui.set({ hint: null })
  } else if (!on && camBefore.zoom !== null) {
    cam.zoomTarget = camBefore.zoom
    camBefore.zoom = null
  }
}

function endRide(note?: string) {
  traffic.boost = 1
  rideCamera(false)
  const r = player.ride
  if (r && r.kind !== 'bike') {
    stepOut(r.v)
    traffic.release(r.v)
  }
  player.ride = null
  ui.set({ ride: null, toast: note ?? null })
}

const ENTRANCE_REACH = 5
/** The PATH's doors to the street (baked: world/tiling.ts PathDoor), both ways. */
const DOORS = DATA.pathDoors
/** Standing this close (metres) to a PATH door on the street, the HUD offers the way down. */
const DOOR_STAND = 4

/**
 * Just through a door: the camera looks back at the player from (dx, dz), the open side (the street, or the PATH's
 * corridor), with the player facing it, the door behind them. Behind a player facing away from it, the camera would
 * be pressed into the doorway.
 */
function lookBackFrom(dx: number, dz: number) {
  cam.yaw = Math.atan2(dx, dz)
  player.facing = cam.yaw + Math.PI
}

/** The way along the walkway from a spot on the current level: the direction with the longest clear run (unit). */
function openWay(x: number, z: number) {
  let best = { x: 0, z: 1, run: -1 }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2
    const dx = Math.sin(a)
    const dz = Math.cos(a)
    let run = 0
    while (run < 12 && nav.walkableAt({ x: x + dx * (run + 0.5), z: z + dz * (run + 0.5) })) run += 0.5
    if (run > best.run) best = { x: dx, z: dz, run }
  }
  return best
}
const STAIRS_REACH = 8
const LINK_REACH = 5

const stationOf = (level: Level) => (level === 'osgoode' ? OSGOODE : level === 'standrew' ? ST_ANDREW : null)
const levelOf = (st: Station): Level => (st === OSGOODE ? 'osgoode' : 'standrew')
/** The next station a Line 1 train reaches from `st` going `dir`, when the game has it. */
const nextBuilt = (st: Station, dir: Dir) => (st === OSGOODE && dir === 'sb' ? ST_ANDREW : st === ST_ANDREW && dir === 'nb' ? OSGOODE : null)

/** A few steps onto the platform from the stairs at `u`, between two of the centre-line columns (every 10 m). */
const clearOfColumns = (u: number) => Math.sign(u) * (Math.floor(Math.abs(u) / 10 - 0.5) * 10 + 5)

/** Take stairs in the PATH: to the other floor, or down to St Andrew's platform (a few steps onto it). */
export function takeLink(l: Link) {
  if (l.to.level === 'standrew') {
    const [x, z] = ST_ANDREW.at(clearOfColumns(ST_ANDREW.toStation(l.to.x, l.to.z).u), 0)
    setLevel('standrew', x, z)
  } else setLevel(l.to.level, l.to.x, l.to.z)
}

/** Riding Line 1 (the HUD shows the ride; the player waits on the platform meanwhile). */
const subwayRide = { dir: null as Dir | null, from: OSGOODE, to: null as Station | null, arriveAt: 0 }

/** On a platform: a train with its doors open on the player's side, and the stairs. */
function stationActions(st: Station): RideAction[] {
  const out: RideAction[] = []
  const p = st.toStation(player.pos.x, player.pos.z)
  const clock = subwayClock()
  for (const dir of ['sb', 'nb'] as const) {
    const t = trainAt(dir, clock, st)
    if (!t?.doorsOpen) continue
    // southbound trains stop on the west side (v < 0), northbound on the east
    const nearEdge = dir === 'sb' ? p.v < -st.halfW + 2.5 : p.v > st.halfW - 2.5
    const [u0, u1] = dir === 'sb' ? [t.u - TRAIN_LEN, t.u] : [t.u, t.u + TRAIN_LEN]
    if (nearEdge && p.u > u0 && p.u < u1) out.push({ id: `board-${dir}`, label: `Board Line 1 to ${SUBWAY.towards[dir]}` })
  }
  if (st === OSGOODE && st.stairs.some((s) => Math.abs(p.u - s.u) < STAIRS_REACH)) out.push({ id: 'exit-station', label: 'Exit to Queen St W' })
  if (st === ST_ANDREW && pathWorld().standrewUp.some((s) => Math.abs(p.u - s.u) < STAIRS_REACH)) out.push({ id: 'station-up', label: 'Up to the PATH' })
  return out
}

/** In the PATH: an exit up to the street, stairs to the other floor or down to the platform, and "Where to?". */
function pathActions(level: Level): RideAction[] {
  const f = floorOfLevel(level)
  if (!f) return []
  const up = DOORS.flatMap((d, i) => (d.level === level && near(d.px, d.pz, LINK_REACH) ? [{ id: `path-up-${i}`, label: `Up to ${d.name}` }] : []))
  return [
    ...up.slice(0, 1),
    ...f.links.flatMap((l, i) => (near(l.x, l.z, LINK_REACH) ? [{ id: `link-${i}`, label: l.label }] : [])),
    { id: 'where-to', label: 'Where to?', secondary: true },
  ]
}

/** A place the PATH's "Where to?" list offers: where to walk (on which level), and stairs to take on arrival. */
export type PathPlace = { id: string; group: 'Stations' | 'Towers' | 'Exits'; label: string; level: Level; x: number; z: number; link?: Link; dist: number }

/**
 * The PATH's destinations from where the player stands, with walking distances (across the stairs): Union and St
 * Andrew's platform, the towers above, then each exit's nearest door, nearest first in each group. Unreachable ones
 * are left out.
 */
export function pathPlaces(): PathPlace[] {
  if (!isPathLevel(player.level)) return []
  const dist = distancesFrom(player.level, { x: player.pos.x, z: player.pos.z })
  const out: PathPlace[] = []
  const add = (p: Omit<PathPlace, 'dist'>) => {
    const d = dist(p.level, p)
    if (d < Infinity) out.push({ ...p, dist: d })
  }
  // Union: the walkway nearest its Line 1 platform, on whichever level is nearer on foot
  const union = LANDMARKS.find((l) => l.name === 'Union')!
  const unionSpots = (['path', 'pathLower'] as const).flatMap((level) => {
    const q = floorOfLevel(level)!.nav.nearestWalkable(union, 30)
    return q ? [{ level, ...q, d: dist(level, q) }] : []
  })
  const u = unionSpots.sort((a, b) => a.d - b.d)[0]
  if (u) add({ id: 'union', group: 'Stations', label: 'Union', level: u.level, x: u.x, z: u.z })
  // St Andrew: the stairs down to its platform (taken on arrival)
  const down = floorOfLevel('path')!.links.filter((l) => l.to.level === 'standrew').sort((a, b) => dist('path', a) - dist('path', b))[0]
  if (down) add({ id: 'standrew', group: 'Stations', label: 'St Andrew · Line 1', level: 'path', x: down.x, z: down.z, link: down })
  // each exit once, its nearest door
  const exits = new Map<string, PathPlace>()
  DOORS.forEach((d, i) => {
    const dd = dist(d.level, { x: d.px, z: d.pz })
    const had = exits.get(d.name)
    if (dd < Infinity && (!had || dd < had.dist)) exits.set(d.name, { id: `exit-${i}`, group: 'Exits', label: `Exit · ${d.name}`, level: d.level, x: d.px, z: d.pz, dist: dd })
  })
  out.push(...exits.values())
  DATA.pathTowers.forEach((t, i) => add({ id: `tower-${i}`, group: 'Towers', label: t.name, level: t.level, x: t.x, z: t.z }))
  const order = { Stations: 0, Towers: 1, Exits: 2 }
  return out.sort((a, b) => order[a.group] - order[b.group] || a.dist - b.dist)
}

/** Walk to a place from the list (planned now, from wherever the player is). */
export function goToPlace(p: PathPlace) {
  ui.set({ whereTo: false })
  const route = planRoute(player.level, { x: player.pos.x, z: player.pos.z }, p.level, p, p.link)
  if (!route) {
    ui.set({ toast: 'No way there from here' })
    return
  }
  requests.route = route
}

/** What the player can do right now, most relevant first. */
export function availableActions(): RideAction[] {
  if (ui.get().subway) return []
  const st = stationOf(player.level)
  if (st) return stationActions(st)
  if (player.level !== 'street') return pathActions(player.level)
  const r = player.ride
  const fast: RideAction = { id: 'fast', label: 'Hold to go faster', secondary: true, hold: true }
  if (r?.kind === 'streetcar') {
    const v = r.v
    if (v.dwell > 0 || v.hold) return [{ id: 'alight', label: 'Get off here' }, fast]
    return [{ id: 'alight-next', label: r.alightNext ? 'Getting off next stop' : 'Get off next stop', pressed: r.alightNext }, fast]
  }
  if (r?.kind === 'taxi') {
    if (!r.dest) return [{ id: 'taxi-where', label: 'Where to?' }, { id: 'alight', label: 'Get out' }]
    if (r.v.arrived) return [{ id: 'alight', label: 'Get out' }]
    return [{ id: 'alight', label: 'Stop here' }, fast]
  }
  if (r?.kind === 'bike') {
    if (docks.some((d) => near(d.x!, d.z!, DOCK_REACH))) return [{ id: 'dock', label: 'Dock the bike' }]
    return [{ id: 'lock', label: 'Lock the bike here' }]
  }
  const out: RideAction[] = []
  for (const v of traffic.vehicles) {
    if (v.type !== 'streetcar' || !v.active || v.dwell <= 0.6) continue
    const b = besideVehicle(v)
    // only cars with another stop on this map: one about to leave it has nowhere to take the player
    if (b.along < v.len / 2 && b.side < BOARD_REACH && traffic.nextStop(v)) out.push({ id: 'board', label: `Board ${v.sign ?? v.route}` })
  }
  const taxi = called.v
  if (taxi && taxi.arrived) {
    const b = besideVehicle(taxi)
    if (b.along < taxi.len / 2 + 1 && b.side < TAXI_REACH) out.push({ id: 'taxi-in', label: 'Get in the taxi' })
  }
  if (ENTRANCES.some((e) => near(e.x, e.z, ENTRANCE_REACH))) out.push({ id: 'enter-station', label: 'Enter Osgoode station' })
  const door = DOORS.findIndex((d) => near(d.x, d.z, DOOR_STAND))
  if (door >= 0) out.push({ id: `path-down-${door}`, label: 'Down to the PATH' })
  if (docks.some((d) => near(d.x!, d.z!, DOCK_REACH))) out.push({ id: 'bike', label: 'Take a Bike Share bike' })
  if (lockedBike.at && near(lockedBike.at.x, lockedBike.at.z, DOCK_REACH)) out.push({ id: 'unlock', label: 'Ride your bike' })
  if (!taxi) out.push({ id: 'taxi-call', label: 'Call a taxi', secondary: true })
  return out
}

const minutes = (s: number | null) => (s === null ? 'no more today' : s < 45 ? 'now' : `${Math.max(1, Math.round(s / 60))} min`)

/** A one-line status for the ride banner. */
export function rideStatus(): { title: string; sub: string } | null {
  const st = stationOf(player.level)
  if (st) {
    const n = nextDepartures(subwayClock(), st)
    return { title: `${st.name} · Line 1`, sub: `To ${SUBWAY.towards.sb} ${minutes(n.sb)} · To ${SUBWAY.towards.nb} ${minutes(n.nb)}` }
  }
  const f = floorOfLevel(player.level)
  if (f) {
    const { x, z } = player.pos
    // tens of metres, as the crow flies: the PATH's own signs give direction, not distance
    const far = (l: (typeof LANDMARKS)[number]) => `${l.name} ${Math.max(10, Math.round(Math.hypot(l.x - x, l.z - z) / 10) * 10)} m`
    return { title: placeName(f, x, z), sub: LANDMARKS.map(far).join(' · ') }
  }
  const r = player.ride
  if (r?.kind === 'streetcar') {
    const next = traffic.nextStop(r.v)
    return { title: r.v.sign ?? `Route ${r.v.route}`, sub: r.v.dwell > 0 ? 'At the stop' : next ? `Next: ${next.replace(/^.* at /, '')}` : 'Last stop on this map' }
  }
  if (r?.kind === 'taxi') {
    const dest = MARKERS.find((m) => m.id === r.dest)
    return { title: 'Taxi', sub: r.v.arrived ? 'Arrived' : dest ? `To ${dest.title.replace(/^Test marker · /, '')}` : 'Where to?' }
  }
  if (r?.kind === 'bike') return { title: 'Bike Share', sub: 'Dock at any station, or lock it anywhere' }
  if (called.v && !called.v.arrived) {
    const d = Math.hypot(called.v.x - player.pos.x, called.v.z - player.pos.z)
    return { title: 'Taxi on its way', sub: `${Math.round(d)} m away` }
  }
  if (called.v?.arrived) return { title: 'Your taxi is here', sub: 'Walk up to it to get in' }
  return null
}

/** Fast-forward the player's ride while the button is held. */
export function setBoost(k: number) {
  traffic.boost = player.ride && player.ride.kind !== 'bike' ? k : 1
}

export function doAction(id: string, arg?: string) {
  const r = player.ride
  switch (id) {
    case 'board': {
      // the same car the button was offered for: beside the player along its length, waiting, with a next stop
      const v = traffic.vehicles.find((q) => {
        if (q.type !== 'streetcar' || !q.active || q.dwell <= 0.6 || !traffic.nextStop(q)) return false
        const b = besideVehicle(q)
        return b.along < q.len / 2 && b.side < BOARD_REACH
      })
      if (!v) return
      v.ridden = true
      player.walk = null
      player.ride = { kind: 'streetcar', v, alightNext: false }
      rideCamera(true)
      break
    }
    case 'alight-next':
      if (r?.kind === 'streetcar') r.alightNext = !r.alightNext
      break
    case 'alight':
      endRide()
      break
    case 'bike':
      player.walk = null
      player.ride = { kind: 'bike' }
      break
    case 'unlock':
      lockedBike.at = null
      player.ride = { kind: 'bike' }
      break
    case 'dock':
      player.ride = null
      break
    case 'lock':
      lockedBike.at = { x: player.pos.x, z: player.pos.z }
      player.ride = null
      break
    case 'taxi-call':
      called.v = traffic.callTaxi(player.pos.x, player.pos.z)
      called.waitingSince = 0
      if (!called.v) ui.set({ toast: 'No taxi can reach you here — try from a street' })
      break
    case 'taxi-in': {
      const v = called.v
      if (!v) return
      called.v = null
      called.waitingSince = 0
      v.ridden = true
      v.arrived = false
      v.planEnd = undefined
      player.walk = null
      player.ride = { kind: 'taxi', v, dest: null }
      rideCamera(true)
      ui.set({ taxiSheet: true })
      break
    }
    case 'enter-station': {
      // down the stairs at the end of the platform nearest the entrance
      const e = ENTRANCES.reduce((a, b) => (Math.hypot(b.x - player.pos.x, b.z - player.pos.z) < Math.hypot(a.x - player.pos.x, a.z - player.pos.z) ? b : a))
      const st = OSGOODE.stairs.reduce((a, b) => {
        const pa = OSGOODE.at(a.u, 0)
        const pb = OSGOODE.at(b.u, 0)
        return Math.hypot(pb[0] - e.x, pb[1] - e.z) < Math.hypot(pa[0] - e.x, pa[1] - e.z) ? b : a
      })
      const [x, z] = OSGOODE.at(clearOfColumns(st.u), 0)
      if (player.ride?.kind === 'bike') lockedBike.at = { x: player.pos.x, z: player.pos.z }
      player.ride = null
      setLevel('osgoode', x, z)
      break
    }
    case 'exit-station': {
      const p = OSGOODE.toStation(player.pos.x, player.pos.z)
      const st = OSGOODE.stairs.reduce((a, b) => (Math.abs(b.u - p.u) < Math.abs(a.u - p.u) ? b : a))
      const [sx, sz] = OSGOODE.at(st.u, 0)
      const e = ENTRANCES.reduce((a, b) => (Math.hypot(b.x - sx, b.z - sz) < Math.hypot(a.x - sx, a.z - sz) ? b : a))
      setLevel('street', e.x, e.z)
      const spot = nav.nearestWalkable({ x: e.x + 2, z: e.z }, 10)
      if (spot) player.pos.set(spot.x, player.pos.y, spot.z)
      break
    }
    case 'station-up': {
      const p = ST_ANDREW.toStation(player.pos.x, player.pos.z)
      const up = pathWorld().standrewUp.reduce((a, b) => (Math.abs(b.u - p.u) < Math.abs(a.u - p.u) ? b : a))
      setLevel('path', up.x, up.z)
      break
    }
    case 'board-sb':
    case 'board-nb': {
      const from = stationOf(player.level)
      if (!from) return
      const dir = id === 'board-sb' ? 'sb' : 'nb'
      const clock = subwayClock()
      const t = trainAt(dir, clock, from)
      const to = nextBuilt(from, dir)
      // to a station the game has, the ride takes as long as the real trip: the same train pulls in there on time
      const secs = to && t ? arrivalAt(dir, clock.secs + t.departsIn, clock, to) : null
      Object.assign(subwayRide, { dir, from, to: secs === null ? null : to, arriveAt: performance.now() + Math.max(5, secs ?? 7) * 1000 })
      ui.set({ subway: { from: from.name, stops: [from.name, ...from.next[dir].slice(0, 4)], towards: SUBWAY.towards[dir], next: from.next[dir][0] ?? '', arrived: false, arriveAt: subwayRide.arriveAt } })
      break
    }
    case 'subway-back': {
      subwayRide.dir = null
      const from = subwayRide.from
      ui.set({ subway: null, toast: `Back at ${from.name}` })
      // between two of the centre-line columns (they stand every 10 m)
      const [x, z] = from.at(5, 0)
      setLevel(levelOf(from), x, z)
      break
    }
    case 'where-to':
      ui.set({ whereTo: true })
      break
    case 'taxi-where':
      ui.set({ taxiSheet: true })
      break
    case 'taxi-go': {
      if (r?.kind !== 'taxi' || !arg) return
      const m = MARKERS.find((q) => q.id === arg)
      if (!m) return
      ui.set({ taxiSheet: false })
      // route first: with no way there the taxi stays put and the player can pick somewhere else
      if (traffic.routeTo(r.v, m.x, m.z) === false) {
        ui.set({ toast: 'The taxi can’t get there' })
        break
      }
      r.dest = m.id
      r.v.hold = false
      break
    }
    default: {
      // a PATH door: down into the PATH from the street, or up to the street at its door
      const door = /^path-(up|down)-(\d+)$/.exec(id)
      if (door) {
        const d = DOORS[+door[2]]
        if (!d) return
        if (door[1] === 'down') {
          setLevel(d.level, d.px, d.pz)
          const open = openWay(d.px, d.pz)
          lookBackFrom(open.x, open.z)
        } else {
          // (the place chip names the street)
          setLevel('street', d.x, d.z)
          lookBackFrom(d.nx, d.nz)
        }
        break
      }
      // stairs in the PATH: to the other floor, or down to St Andrew's platform
      const m = /^link-(\d+)$/.exec(id)
      const l = m ? floorOfLevel(player.level)?.links[+m[1]] : null
      if (!l) return
      takeLink(l)
      break
    }
  }
  refresh(true)
}

const offMap = (v: Vehicle) => !inRegions(REGIONS, v.x, v.z, -4)

let last = ''
/** Called every frame by the ride system: rides that end on their own, and the HUD's state. */
export function refresh(force = false) {
  // a Line 1 ride reaches the next station: onto its platform beside the train, or (a station the game doesn't have
  // yet) the HUD says so and offers the ride back
  const sw = ui.get().subway
  if (sw && !sw.arrived && performance.now() >= subwayRide.arriveAt) {
    const to = subwayRide.to
    if (to && subwayRide.dir) {
      const v = subwayRide.dir === 'sb' ? -to.halfW + 1.2 : to.halfW - 1.2
      const [x, z] = to.at(5, v)
      subwayRide.dir = null
      setLevel(levelOf(to), x, z)
      ui.set({ subway: null, toast: to.name })
    } else ui.set({ subway: { ...sw, arrived: true } })
  }
  const r = player.ride
  // a streetcar that's at a stop when the player asked to get off; or at the end of what's mapped
  if (r?.kind === 'streetcar' && r.v.dwell > 0 && r.alightNext) endRide()
  else if (r?.kind === 'streetcar' && (r.v.hold || offMap(r.v))) endRide('End of the line on this map')
  else if (r?.kind === 'taxi' && offMap(r.v)) endRide('The taxi drops you at the edge of the map')
  // a called taxi that was recycled; or that waited a minute, or that the player walked away from
  const c = called.v
  if (c && !c.active) called.v = null
  else if (c) {
    const now = performance.now() / 1000
    if (c.arrived && !called.waitingSince) called.waitingSince = now
    const far = Math.hypot(c.x - player.pos.x, c.z - player.pos.z) > TAXI_GIVES_UP_M
    if (far || (called.waitingSince && now - called.waitingSince > TAXI_WAITS_S)) {
      traffic.release(c)
      called.v = null
      called.waitingSince = 0
      ui.set({ toast: 'Your taxi left' })
    }
  }
  const actions = availableActions()
  const status = rideStatus()
  const key = JSON.stringify([actions, status])
  if (!force && key === last) return
  last = key
  ui.set({ actions, ride: status })
}
