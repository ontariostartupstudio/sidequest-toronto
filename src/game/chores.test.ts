import { describe, expect, it } from 'vitest'
import { DOG, DOG_REACH, SQUIRREL, SQUIRREL_TREES, lastSpot } from './chases'
import { aimFlick, CELL, cleared, isFullDock, makeSnow, scrape, MIN_FLICK_PX, type ShovelDef } from './chores'
import { critter, isOut, levelOf, mission, missionById, progress, scrapeAt, setHolding, snow, startMission, stepChase, stopMission, tossTreat } from './missions'
import { navs } from './runtime'

const nav = navs.street

describe('Batch 3: the missions on the map', () => {
  it('every marker, route point, dock, porch stand and snowy stop is on walkable street', () => {
    for (const id of ['off-leash', 'bagel-thief', 'bike-return', 'cat', 'shovel'] as const) {
      const m = missionById(id)!
      expect(levelOf(m), id).toBe('street')
      expect(nav.walkableAt(m), id).toBe(true)
      expect(m.figure, id).toBeTruthy()
    }
    for (const w of [...DOG.path, ...SQUIRREL.path]) expect(nav.walkableAt(w), `${w.x},${w.z}`).toBe(true)
    const ride = missionById('bike-return')!.ride!
    for (const d of [...ride.full, ride.free]) expect(nav.nearestWalkable(d, 3), `dock ${d.x},${d.z}`).not.toBeNull()
    expect(nav.walkableAt(missionById('cat')!.cat!.stand)).toBe(true)
    const sh = missionById('shovel')!.shovel!
    // the patch is mostly sidewalk (a corner may touch the kerb)
    const s = makeSnow(sh)
    let ok = 0
    for (let r = 0; r < s.rows; r++) for (let c = 0; c < s.cols; c++) if (nav.walkableAt({ x: s.x0 + (c + 0.5) * CELL, z: s.z0 + (r + 0.5) * CELL })) ok++
    expect(ok / (s.rows * s.cols)).toBeGreaterThan(0.85)
  })

  it('the squirrel climbs the last of its trees, and the trees stand where it runs', () => {
    const top = SQUIRREL.path[SQUIRREL.path.length - 1]
    expect(top.spot).toBe(lastSpot(SQUIRREL))
    expect(top.y).toBeGreaterThan(2)
    const near = (t: { x: number; z: number }) => SQUIRREL.path.some((w) => Math.hypot(w.x - t.x, w.z - t.z) < 2)
    expect(SQUIRREL_TREES.every(near)).toBe(true)
  })

  it('come out with the dark, the cold, the snow, or anything but snow', () => {
    const noon = Date.parse('2026-11-25T17:00:00Z')
    const nine = Date.parse('2026-11-26T02:00:00Z') // 9 pm
    const m = (id: string) => missionById(id as never)!
    expect(isOut(m('cat'), nine, 'clear', 5)).toBe(true)
    expect(isOut(m('cat'), noon, 'clear', -2)).toBe(true)
    expect(isOut(m('cat'), noon, 'clear', 5)).toBe(false)
    expect(isOut(m('shovel'), noon, 'snow')).toBe(true)
    expect(isOut(m('shovel'), noon, 'clear', -5, true)).toBe(true)
    expect(isOut(m('shovel'), noon, 'clear', -5, false)).toBe(false)
    expect(isOut(m('bike-return'), noon, 'rain')).toBe(true)
    expect(isOut(m('bike-return'), noon, 'snow')).toBe(false)
    expect(isOut(m('off-leash'), nine, 'clear')).toBe(false)
  })
})

describe('The dog: hold still and it comes back', () => {
  const at = (x: number) => ({ x, z: -14 })
  it('runs off when you come at it, comes back when you crouch close by and hold still', () => {
    progress.set({ thanks: 0, done: {} })
    startMission('off-leash', { level: 'street', x: 630, z: -15 })
    expect(mission.get()).toMatchObject({ stage: 'chase', running: false })
    // walking at it: off it goes
    stepChase(0.1, at(664).x, at(664).z, false)
    expect(mission.get().running).toBe(true)
    for (let i = 0; i < 200 && mission.get().running; i++) stepChase(0.1, 664, -14, false)
    expect(mission.get().running).toBe(false)
    // walk up within reach, stop, and wait a moment: crouch
    const p = { x: critter.x - 8, z: critter.z }
    for (let i = 0; i < 10; i++) stepChase(0.1, p.x, p.z, true)
    expect(mission.get().stage).toBe('hold')
    setHolding(true)
    for (let i = 0; i < 100 && mission.get().stage === 'hold'; i++) stepChase(0.1, p.x, p.z, true)
    expect(mission.get().stage).toBe('done')
    expect(Math.hypot(critter.x - p.x, critter.z - p.z)).toBeLessThanOrEqual(DOG_REACH + 0.01)
    stopMission()
  })
  it('bolts again if you move while it comes', () => {
    startMission('off-leash', { level: 'street', x: 630, z: -15 })
    const p = { x: critter.x - 8, z: critter.z }
    for (let i = 0; i < 10; i++) stepChase(0.1, p.x, p.z, true)
    setHolding(true)
    stepChase(0.1, p.x, p.z, true)
    stepChase(0.1, p.x + 1, p.z, false)
    expect(mission.get()).toMatchObject({ stage: 'chase', running: true })
    stopMission()
  })
})

describe('The cat: flicked treats', () => {
  it('a flick up and at her hits; one off to the side says which side; a weak one falls short', () => {
    const toCat = { dx: 0, dy: -300 }
    expect(aimFlick({ dx: 10, dy: -150, ms: 200 }, toCat)).toBe('hit')
    expect(aimFlick({ dx: 150, dy: -150, ms: 200 }, toCat)).toBe('right')
    expect(aimFlick({ dx: -150, dy: -150, ms: 200 }, toCat)).toBe('left')
    expect(aimFlick({ dx: 0, dy: -MIN_FLICK_PX / 2, ms: 200 }, toCat)).toBe('short')
    expect(aimFlick({ dx: 0, dy: 120, ms: 200 }, toCat)).toBe('short')
  })
  it('each treat that reaches her brings her a hop closer', () => {
    startMission('cat', { level: 'street', x: 86.6, z: -86.5 })
    expect(mission.get()).toMatchObject({ stage: 'coax', treats: 0 })
    tossTreat({ dx: 200, dy: -100, ms: 150 }, { dx: 0, dy: -300 })
    expect(mission.get()).toMatchObject({ treats: 0, wide: 'right' })
    for (let i = 0; i < 3; i++) tossTreat({ dx: 0, dy: -200, ms: 150 }, { dx: 0, dy: -300 })
    expect(mission.get().treats).toBe(missionById('cat')!.cat!.steps.length - 1)
    stopMission()
  })
})

describe('The shovel: scraping the stop', () => {
  const def: ShovelDef = { centre: { x: 0, z: 0 }, w: 4, d: 2, seconds: 60, late: { reward: 1, quote: '' } }
  it('clears the cells under the blade, and reports how much is clear', () => {
    const s = makeSnow(def)
    expect(cleared(s)).toBe(0)
    expect(scrape(s, { x: 0, z: 0 })).toBeGreaterThan(0)
    for (let x = -2; x <= 2; x += 0.25) for (let z = -1; z <= 1; z += 0.25) scrape(s, { x, z })
    expect(cleared(s)).toBe(1)
  })
  it('a dragged-across stop finishes the mission once enough is clear (only while you stand at it)', () => {
    progress.set({ thanks: 0, done: {} })
    const m = missionById('shovel')!
    startMission('shovel', { level: 'street', x: m.x, z: m.z })
    const sh = m.shovel!
    scrapeAt(sh.centre)
    expect(mission.get().clear).toBe(0) // not at the stop yet (the world sets `near`)
    mission.set({ near: true })
    for (let x = -sh.w / 2; x <= sh.w / 2; x += 0.3) for (let z = -sh.d / 2; z <= sh.d / 2; z += 0.3) scrapeAt({ x: sh.centre.x + x, z: sh.centre.z + z })
    expect(mission.get().stage).toBe('done')
    expect(progress.get().thanks).toBe(m.reward)
    expect(snow.now).not.toBeNull()
    stopMission()
  })
})

describe('Return the bike', () => {
  it('the docks it marks full turn the bike away; the one with space takes it', () => {
    const ride = missionById('bike-return')!.ride!
    expect(isFullDock(ride, ride.full[0])).toBe(true)
    expect(isFullDock(ride, ride.free)).toBe(false)
  })
})
