import { beforeEach, describe, expect, it } from 'vitest'
import { GOOSE, PODIUM_RACCOON, lastSpot } from './chases'
import { TOSS_REACH } from './chores'
import { pointInRing } from './geom'
import { critter, isOut, levelOf, mission, missionById, MISSIONS, progress, setHolding, startMission, stepChase, stopMission, targetOf, tossTreat } from './missions'
import { PROPS, SQUARE } from './place'
import { planRoute } from './route'
import { navs } from './runtime'
import { SIGN, signBlocks } from './world/Square'

const nav = navs.street
const TORONTO = ['mayor-speech', 'podium-raccoon', 'leafs-night', 'raptors-2019', 'jays-short-turn', 'rink-rescue', 'goose', 'toque', 'pigeon-escalator', 'proposal'] as const

describe("Toronto's own: the ten missions on the map", () => {
  beforeEach(() => {
    stopMission()
    progress.set({ thanks: 0, done: {} })
  })

  it('all ten are in, each marker on walkable ground on its own level, someone waiting at each', () => {
    for (const id of TORONTO) {
      const m = missionById(id)
      expect(m, id).toBeTruthy()
      expect(navs[levelOf(m!)].walkableAt(m!), id).toBe(true)
      expect(m!.figure ?? m!.guide?.outfit, `${id}: someone at the marker`).toBeTruthy()
    }
    // no two markers on top of each other
    for (const a of MISSIONS)
      for (const b of MISSIONS)
        if (a !== b && levelOf(a) === levelOf(b)) expect(Math.hypot(a.x - b.x, a.z - b.z), `${a.id} / ${b.id}`).toBeGreaterThan(3)
  })

  it("the Mayor's missions name her, and only kindly (her own words are thanks)", () => {
    expect(missionById('mayor-speech')!.poster).toBe('Mayor Olivia Chow')
    expect(missionById('mayor-speech')!.thanks.by).toBe('Mayor Olivia Chow')
    expect(missionById('podium-raccoon')!.thanks.by).toBe('Mayor Olivia Chow')
  })

  it("City Hall's raccoon runs on walkable paving you can reach from the podium, except up the arch", () => {
    for (const w of PODIUM_RACCOON.path) {
      if (w.y) continue
      expect(nav.walkableAt(w), `${w.x},${w.z}`).toBe(true)
    }
    const arch = PODIUM_RACCOON.path.find((w) => w.y)!
    expect(arch.spot).toBe(2)
    const m = missionById('podium-raccoon')!
    for (const w of PODIUM_RACCOON.path.filter((p) => p.spot && !p.y)) expect(planRoute('street', m, 'street', w), `${w.x},${w.z}`).not.toBeNull()
    // close enough to the arch foot to make it bolt from the paving below
    const below = nav.nearestWalkable(arch, 6)!
    expect(Math.hypot(below.x - arch.x, below.z - arch.z)).toBeLessThan(PODIUM_RACCOON.bolt)
    expect(lastSpot(PODIUM_RACCOON)).toBe(3)
  })

  it('the goose walks the sidewalk and curb lane on Queen in front of City Hall', () => {
    for (const w of GOOSE.path) expect(nav.walkableAt(w), `${w.x},${w.z}`).toBe(true)
  })

  it('the toque: knocked down ledge by ledge, all within a throw of the corner, landing on the sidewalk', () => {
    const c = missionById('toque')!.cat!
    expect(c.look).toBe('toque')
    expect(nav.walkableAt(c.stand)).toBe(true)
    for (const st of c.steps) expect(Math.hypot(st.x - c.stand.x, st.z - c.stand.z)).toBeLessThan(TOSS_REACH)
    for (let i = 1; i < c.steps.length; i++) expect(c.steps[i].y).toBeLessThan(c.steps[i - 1].y)
    // it starts on a real signal pole's cap
    const pole = PROPS.find((p) => p.prop === 'signal' && Math.hypot(p.x! - c.steps[0].x, p.z! - c.steps[0].z) < 0.3)
    expect(pole, 'a signal pole under the toque').toBeTruthy()
    const last = c.steps[c.steps.length - 1]
    expect(last.y).toBe(0)
    expect(nav.walkableAt(last)).toBe(true)
  })

  it('the rink rescue is only out while the pool is a rink', () => {
    const m = missionById('rink-rescue')!
    expect(isOut(m, Date.parse('2026-12-08T17:00:00Z'), 'clear')).toBe(true) // noon in December
    expect(isOut(m, Date.parse('2027-03-10T17:00:00Z'), 'clear')).toBe(true)
    expect(isOut(m, Date.parse('2027-03-20T16:00:00Z'), 'clear')).toBe(false) // spring: water again
    expect(isOut(m, Date.parse('2027-07-10T16:00:00Z'), 'clear')).toBe(false)
  })

  it('the timed walks leave time to spare at a run', () => {
    for (const id of ['leafs-night', 'jays-short-turn'] as const) {
      const m = missionById(id)!
      const r = planRoute('street', m, 'street', m.guide!.to)!
      expect(r.length / 6, id).toBeLessThan(m.guide!.seconds! * 0.7)
    }
  })

  it('the TORONTO sign stands inside the pool outline, so the walkable paving is untouched', () => {
    const blocks = signBlocks()
    expect(blocks.length).toBeGreaterThan(100)
    for (const b of blocks) expect(pointInRing(b.x, SIGN.centre.z, SQUARE.pool), `${b.x}`).toBe(true)
    // and the proposal's marker is right in front of it
    const p = missionById('proposal')!
    expect(Math.abs(p.z - SIGN.centre.z)).toBeLessThan(10)
  })
})

describe('Pointing at what you are after', () => {
  beforeEach(() => stopMission())

  it('in a chase it is the animal, wherever it has run to', () => {
    startMission('goose', { level: 'street', x: 1722, z: -24 })
    critter.x = 1760
    critter.z = -18
    expect(targetOf()).toMatchObject({ x: 1760, z: -18, what: 'the goose' })
  })

  it('up high it is the cat or the toque, a ledge lower with each hit', () => {
    startMission('toque', { level: 'street', x: 624, z: -18 })
    const steps = missionById('toque')!.cat!.steps
    expect(targetOf()).toMatchObject({ y: steps[0].y, what: 'the toque' })
    tossTreat({ dx: 0, dy: -200, ms: 150 }, { dx: 0, dy: -300 })
    expect(targetOf()!.y).toBe(steps[1].y)
  })

  it('nothing for a Find it (the meter is the clue) or a walk with someone', () => {
    startMission('proposal', { level: 'street', x: 1735, z: -72 })
    expect(targetOf()).toBeNull()
    startMission('leafs-night', { level: 'street', x: 1650, z: -14 })
    expect(targetOf()).toBeNull()
  })
})

describe('The goose: hold still and it comes to you', () => {
  it('waddles off when you come at it, comes over when you crouch close by and hold still', () => {
    progress.set({ thanks: 0, done: {} })
    startMission('goose', { level: 'street', x: 1722, z: -24 })
    expect(mission.get()).toMatchObject({ stage: 'chase', running: false })
    stepChase(0.1, critter.x - 3, critter.z, false)
    expect(mission.get().running).toBe(true)
    for (let i = 0; i < 300 && mission.get().running; i++) stepChase(0.1, 1600, -14, false)
    expect(mission.get().running).toBe(false)
    const p = { x: critter.x - 8, z: critter.z }
    for (let i = 0; i < 10; i++) stepChase(0.1, p.x, p.z, true)
    expect(mission.get().stage).toBe('hold')
    setHolding(true)
    for (let i = 0; i < 100 && mission.get().stage === 'hold'; i++) stepChase(0.1, p.x, p.z, true)
    expect(mission.get().stage).toBe('done')
    expect(progress.get().thanks).toBe(missionById('goose')!.reward)
    stopMission()
  })
})
