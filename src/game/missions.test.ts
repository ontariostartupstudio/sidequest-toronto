import { beforeEach, describe, expect, it } from 'vitest'
import {
  BOLT,
  completeMission,
  doneToday,
  HOLD_SECONDS,
  liveMarkers,
  MISSIONS,
  mission,
  progress,
  RACCOON_PATH,
  raccoon,
  setHolding,
  startMission,
  stepRaccoon,
  stopMission,
} from './missions'
import { navs } from './runtime'

const nav = navs.street

describe('Raccoon heist: the route', () => {
  it('runs on walkable ground the player can reach from Lam’s, except up on the garage roof', () => {
    const lams = MISSIONS.find((m) => m.id === 'raccoon')!
    expect(nav.walkableAt(lams)).toBe(true)
    for (const w of RACCOON_PATH) {
      if (w.y) continue // the roof: you chase it from the lane below
      expect(nav.walkableAt(w), `${w.x},${w.z}`).toBe(true)
      expect(nav.findPath(lams, w), `${w.x},${w.z}`).not.toBeNull()
    }
    // and each hiding spot can be come within bolting distance of on foot
    for (const w of RACCOON_PATH.filter((q) => q.spot)) {
      const near = nav.nearestWalkable(w, BOLT)
      expect(near, `spot ${w.spot}`).not.toBeNull()
      expect(Math.hypot(near!.x - w.x, near!.z - w.z)).toBeLessThan(BOLT - 1)
    }
  })
})

describe('Raccoon heist: playing it', () => {
  beforeEach(() => {
    stopMission()
    progress.set({ thanks: 0, done: {} })
  })

  /** The raccoon cornered at the fence, the player next to it. */
  const cornered = () => {
    startMission('raccoon', { level: 'street', x: 10, z: -8 })
    const last = RACCOON_PATH[RACCOON_PATH.length - 1]
    Object.assign(raccoon, { x: last.x, z: last.z, y: 0, seg: RACCOON_PATH.length - 1, t: 0 })
    mission.set({ stage: 'hold', running: false, spot: 3 })
  }

  /** Step the chase with the player standing at x, z for `s` seconds. */
  const run = (s: number, x: number | null, z: number | null) => {
    for (let t = 0; t < s; t += 0.05) stepRaccoon(0.05, x, z)
  }

  it('bolts from spot to spot as you close in, is cornered at the fence, and drops the lunch after a hold', () => {
    startMission('raccoon', { level: 'street', x: 10, z: -8 })
    run(30, 300, 300) // far away: it runs to the first spot and hides
    expect(mission.get()).toMatchObject({ stage: 'chase', spot: 1, running: false })
    run(1, raccoon.x - 3, raccoon.z) // come close: off to the garage roof
    expect(mission.get()).toMatchObject({ spot: 2, running: true })
    run(30, 300, 300)
    expect(mission.get()).toMatchObject({ spot: 2, running: false })
    expect(raccoon.y).toBeGreaterThan(2) // up on the roof
    run(1, raccoon.x, raccoon.z - 2)
    run(30, 300, 300)
    expect(mission.get()).toMatchObject({ spot: 3, running: false })
    run(0.2, raccoon.x - 2, raccoon.z)
    expect(mission.get().stage).toBe('hold')
    setHolding(true)
    run(HOLD_SECONDS + 0.2, raccoon.x - 2, raccoon.z)
    expect(mission.get().stage).toBe('done')
    expect(progress.get().thanks).toBe(20)
    expect(doneToday('raccoon')).toBe(true)
    expect(liveMarkers().find((m) => m.id === 'raccoon')).toBeUndefined()
  })

  it('letting go too soon startles it and the hold starts again', () => {
    cornered()
    setHolding(true)
    run(HOLD_SECONDS / 2, 124, 63)
    expect(mission.get().hold).toBeGreaterThan(0.3)
    setHolding(false)
    expect(mission.get()).toMatchObject({ hold: 0, startled: true })
    setHolding(true)
    run(0.5, 124, 63) // still startled: the hold doesn't count yet
    expect(mission.get().hold).toBe(0)
    run(HOLD_SECONDS + 1, 124, 63)
    expect(mission.get().stage).toBe('done')
  })

  it('holding from a block away does nothing: walk off and the chase is back on', () => {
    cornered()
    setHolding(true)
    run(0.5, 124, 20)
    expect(mission.get()).toMatchObject({ stage: 'chase', hold: 0, holding: false })
    run(0.2, 124, 62) // come back: cornered again
    expect(mission.get().stage).toBe('hold')
  })

  it('waits while the player is underground, and a stopped mission leaves no trace', () => {
    startMission('raccoon', { level: 'street', x: 10, z: -8 })
    run(30, null, null)
    expect(mission.get()).toMatchObject({ spot: 1, running: false })
    stopMission()
    expect(mission.get().stage).toBeNull()
    expect(progress.get().thanks).toBe(0)
    completeMission() // nothing on: nothing counted
    expect(progress.get().thanks).toBe(0)
  })
})
