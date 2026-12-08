import { beforeEach, describe, expect, it } from 'vitest'
import { CALL, CARRY, DRY_LEASH, FOLLOW_MAX, guide, KEEP, LOSE, resetGuide, RESUME, stepGuide, type GuideDef, type Spot } from './guide'
import { dots, WAY_STEP } from './guideWay'
import { completeMission, isOut, levelOf, MISSIONS, mission, missionById, progress, rewardOf, startMission, stopMission, thanksOf } from './missions'
import type { Vec2 } from './nav'
import { distancesFrom, planRoute } from './route'
import { navs } from './runtime'
import { pathWorld } from './path'

/** An open floor: the straight line is the way. */
const straight = (_l: string, _a: Vec2, b: Vec2) => [{ x: b.x, z: b.z }]
const DEF: GuideDef = { to: { level: 'street', x: 200, z: 0, r: 5, label: 'There' }, who: 'the visitor', outfit: { jacket: 0, pants: 0, hat: null, pack: null }, way: 'East.' }
const at = (x: number, z = 0, level: Spot['level'] = 'street'): Spot => ({ level, x, z })

/** Walk the player from x0 to x1 along z = 0 at `speed`, stepping the guide each 1/30 s. */
function walk(def: GuideDef, x0: number, x1: number, speed: number) {
  const dt = 1 / 30
  let x = x0
  let v = stepGuide(def, 0, at(x), straight)
  while (Math.abs(x1 - x) > 1e-6) {
    x += Math.sign(x1 - x) * Math.min(Math.abs(x1 - x), speed * dt)
    v = stepGuide(def, dt, at(x), straight)
  }
  return v
}

describe('Show the way: the person walking with you', () => {
  beforeEach(() => resetGuide(at(0), at(2)))

  it('keeps a step behind at your walking pace, and stops when you stop', () => {
    const v = walk(DEF, 2, 60, 3.2)
    expect(v.follow).toBe('near')
    expect(v.gap).toBeLessThan(CALL)
    for (let i = 0; i < 90; i++) stepGuide(DEF, 1 / 30, at(60), straight)
    expect(Math.hypot(guide.x - 60, guide.z)).toBeGreaterThanOrEqual(KEEP - 0.05)
    expect(Math.hypot(guide.x - 60, guide.z)).toBeLessThan(KEEP + 0.5)
  })

  it('calls out when you run ahead, then stops and waits; walk back and they follow again', () => {
    const v = walk(DEF, 2, 40, 6)
    expect(6).toBeGreaterThan(FOLLOW_MAX)
    expect(v.follow).toBe('behind')
    const lost = walk(DEF, 40, 120, 6)
    expect(lost.follow).toBe('waiting')
    expect(lost.why).toBe('far')
    const waitedAt = guide.x
    // they don't move while waiting
    for (let i = 0; i < 60; i++) stepGuide(DEF, 1 / 30, at(120), straight)
    expect(guide.x).toBe(waitedAt)
    // back within RESUME metres of them, and they follow
    const back = walk(DEF, 120, waitedAt + RESUME - 1, 3.2)
    expect(back.follow).not.toBe('waiting')
    expect(LOSE).toBeGreaterThan(RESUME)
  })

  it('comes along down stairs or into a station when with you, and not when left behind', () => {
    walk(DEF, 2, 10, 3.2)
    let v = stepGuide(DEF, 1 / 30, at(500, 300, 'path'), straight)
    expect(guide.level).toBe('path')
    expect(v.follow).not.toBe('waiting')
    // now leave them: run off, then take stairs while they wait more than CARRY metres back
    resetGuide(at(0), at(2))
    walk(DEF, 2, 80, 6)
    expect(Math.hypot(guide.x - 80, guide.z)).toBeGreaterThan(CARRY)
    v = stepGuide(DEF, 1 / 30, at(500, 300, 'path'), straight)
    expect(guide.level).toBe('street')
    expect(v.follow).toBe('waiting')
    expect(v.gap).toBe(Infinity)
  })

  it('in rain, won’t walk along the street, but goes underground with you', () => {
    const dry: GuideDef = { ...DEF, dry: true, to: { level: 'path', x: 900, z: 300, r: 5, label: 'Plaza' } }
    const v = walk(dry, 2, DRY_LEASH + 10, 3.2)
    expect(v.follow).toBe('waiting')
    expect(v.why).toBe('dry')
    // back by the door and down the stairs together
    resetGuide(at(0), at(2))
    walk(dry, 2, 6, 3.2)
    const down = stepGuide(dry, 1 / 30, at(500, 300, 'osgoode'), straight)
    expect(guide.level).toBe('osgoode')
    expect(down.follow).not.toBe('waiting')
    // and back up to the street, far from where they waited: they stay below
    const up = stepGuide(dry, 1 / 30, at(800, 40, 'street'), straight)
    expect(guide.level).toBe('osgoode')
    expect(up.why).toBe('dry')
  })

  it('arrives when they (not just you) reach the place', () => {
    let v = walk(DEF, 2, 199, 3.2)
    for (let i = 0; i < 120 && !v.arrived; i++) v = stepGuide(DEF, 1 / 30, at(199), straight)
    expect(v.arrived).toBe(true)
    expect(Math.hypot(guide.x - 200, guide.z)).toBeLessThanOrEqual(DEF.to.r)
  })

  it('a timed one counts down in game time and goes late at zero', () => {
    const timed: GuideDef = { ...DEF, seconds: 3, late: { reward: 10, quote: 'Next one.' } }
    resetGuide(at(0), at(2), 3)
    let v = stepGuide(timed, 1, at(2), straight)
    expect(v.left).toBe(2)
    expect(v.late).toBe(false)
    v = stepGuide(timed, 2.5, at(2), straight)
    expect(v.left).toBe(0)
    expect(v.late).toBe(true)
  })
})

describe('Show the way: the ten missions', () => {
  const guides = MISSIONS.filter((m) => m.guide)

  it('ten of them, each marker on walkable ground on its own level', () => {
    expect(guides.map((m) => m.id)).toEqual(['path-visitor', 'wrong-exit', 'streetcar', 'stay-dry', 'courthouse', 'walk-home', 'leafs-night', 'raptors-2019', 'jays-short-turn', 'rink-rescue'])
    for (const m of guides) expect(navs[levelOf(m)].walkableAt(m), m.id).toBe(true)
  })

  it('every destination can be walked to from its marker, at about the minutes the card says', () => {
    for (const m of guides) {
      const g = m.guide!
      if (g.dry) continue // a train ride on the way: checked below
      const r = planRoute(levelOf(m), m, g.to.level, g.to)
      expect(r, m.id).not.toBeNull()
      // walked at their pace (between your walk and theirs), the card's minutes are about right
      const min = r!.length / 3.5 / 60
      expect(Math.abs(min - m.minutes), `${m.id}: ${r!.length.toFixed(0)} m`).toBeLessThan(1.5)
    }
  })

  it('Stay dry: from the top of St Andrew’s stairs to Royal Bank Plaza without going up to the street', () => {
    const m = missionById('stay-dry')!
    const up = pathWorld().stationUp.standrew[0]
    const d = distancesFrom('path', up)(m.guide!.to.level, m.guide!.to)
    expect(d).toBeLessThan(700)
  })

  it('come out with the clock and the weather', () => {
    const at = (iso: string) => Date.parse(iso)
    const m = (id: string) => missionById(id as never)!
    // a Wednesday at 10 am Toronto time (15:00 UTC in November)
    expect(isOut(m('wrong-exit'), at('2026-11-25T15:00:00Z'), 'clear')).toBe(true)
    expect(isOut(m('wrong-exit'), at('2026-11-28T15:00:00Z'), 'clear')).toBe(false) // Saturday
    expect(isOut(m('wrong-exit'), at('2026-11-25T23:30:00Z'), 'clear')).toBe(false) // 6:30 pm
    expect(isOut(m('walk-home'), at('2026-11-26T03:30:00Z'), 'clear')).toBe(true) // 10:30 pm
    expect(isOut(m('walk-home'), at('2026-11-26T05:30:00Z'), 'clear')).toBe(true) // 12:30 am
    expect(isOut(m('walk-home'), at('2026-11-26T07:00:00Z'), 'clear')).toBe(false) // 2 am
    expect(isOut(m('stay-dry'), at('2026-11-25T15:00:00Z'), 'rain')).toBe(true)
    expect(isOut(m('stay-dry'), at('2026-11-25T15:00:00Z'), 'cloudy')).toBe(false)
    expect(isOut(m('courthouse'), at('2026-11-25T15:00:00Z'), 'clear')).toBe(true)
    expect(isOut(m('courthouse'), at('2026-11-26T03:00:00Z'), 'clear')).toBe(false)
  })

  it('starting one puts them at the marker; arriving late earns fewer Thanks and its own thank-you', () => {
    progress.set({ thanks: 0, done: {} })
    startMission('streetcar', { level: 'street', x: 867, z: -12 })
    expect(mission.get().stage).toBe('guide')
    expect(mission.get().left).toBe(100)
    expect(guide.x).toBe(866)
    const def = missionById('streetcar')!
    mission.set({ late: true })
    expect(rewardOf(def, true)).toBe(10)
    expect(thanksOf(def, true).quote).toMatch(/next one/)
    completeMission()
    expect(progress.get().thanks).toBe(10)
    expect(mission.get().stage).toBe('done')
    stopMission()
  })
})

describe('"Which way?" dots', () => {
  it('a dot every WAY_STEP metres along the way, round corners', () => {
    const pts = dots({ x: 0, z: 0 }, [
      { x: 10, z: 0 },
      { x: 10, z: 10 },
    ])
    expect(pts.length).toBe(Math.floor(20 / WAY_STEP))
    for (let i = 1; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)
      expect(d).toBeLessThanOrEqual(WAY_STEP + 1e-9)
    }
  })
})
