// Getting around, the Hạ Long way: hop on a streetcar at a stop, take a Bike Share bike from a real dock, or call a
// taxi that drives to you and takes you somewhere. This module decides what the player can do right now (the HUD's
// action buttons) and carries out the choice; Player.tsx moves the player while riding.

import { BOUNDS, FURNITURE, MARKERS } from './level'
import { cam, nav, player } from './runtime'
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

const docks = FURNITURE.filter((f) => f.prop === 'bikeshare')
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

/** What the player can do right now, most relevant first. */
export function availableActions(): RideAction[] {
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
  if (docks.some((d) => near(d.x!, d.z!, DOCK_REACH))) out.push({ id: 'bike', label: 'Take a Bike Share bike' })
  if (lockedBike.at && near(lockedBike.at.x, lockedBike.at.z, DOCK_REACH)) out.push({ id: 'unlock', label: 'Ride your bike' })
  if (!taxi) out.push({ id: 'taxi-call', label: 'Call a taxi', secondary: true })
  return out
}

/** A one-line status for the ride banner. */
export function rideStatus(): { title: string; sub: string } | null {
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
      const v = traffic.vehicles.find((q) => q.type === 'streetcar' && q.active && q.dwell > 0.6 && besideVehicle(q).side < BOARD_REACH && traffic.nextStop(q))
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
    case 'taxi-where':
      ui.set({ taxiSheet: true })
      break
    case 'taxi-go': {
      if (r?.kind !== 'taxi' || !arg) return
      const m = MARKERS.find((q) => q.id === arg)
      if (!m) return
      r.dest = m.id
      r.v.hold = false
      if (!traffic.routeTo(r.v, m.x, m.z)) ui.set({ toast: 'The taxi can’t get there' })
      ui.set({ taxiSheet: false })
      break
    }
  }
  refresh(true)
}

const offMap = (v: Vehicle) => v.x < BOUNDS.minX + 4 || v.x > BOUNDS.maxX - 4 || v.z < BOUNDS.minZ + 4 || v.z > BOUNDS.maxZ - 4

let last = ''
/** Called every frame by the ride system: rides that end on their own, and the HUD's state. */
export function refresh(force = false) {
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
