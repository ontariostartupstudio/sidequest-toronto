import { describe, expect, it } from 'vitest'
import { canPick, carry, HEAT_BANDS, heatAt, nextStop, PICK_REACH, resetCarry, stepDelivery, type Stop } from './errand'
import type { Spot } from './guide'
import { isOut, levelOf, MISSIONS, mission, missionById, pickUp, progress, rewardOf, startMission, stopMission, stopsOf, thanksOf, completeMission } from './missions'
import { planRoute } from './route'
import { navs } from './runtime'

const at = (x: number, z = 0, level: Spot['level'] = 'street'): Spot => ({ level, x, z })
const OUTFIT = { jacket: 0, pants: 0, hat: null, pack: null }
const stop = (x: number): Stop => ({ ...at(x), r: 3, label: `stop ${x}`, who: 'someone', outfit: OUTFIT })

describe('Find it: the meter', () => {
  it('reads Cold far off, warmer step by step, Hot within the last band', () => {
    const item = at(0)
    expect(heatAt(item, at(HEAT_BANDS[0] + 1))).toBe(0)
    expect(heatAt(item, at(HEAT_BANDS[0] - 1))).toBe(1)
    expect(heatAt(item, at(HEAT_BANDS[1] - 1))).toBe(2)
    expect(heatAt(item, at(HEAT_BANDS[2] - 1))).toBe(3)
    expect(heatAt(item, at(HEAT_BANDS[3] - 1))).toBe(4)
  })
  it('reads Cold from another level, but works across the two PATH floors', () => {
    expect(heatAt(at(0, 0, 'path'), at(1))).toBe(0)
    expect(heatAt(at(0, 0, 'path'), at(1, 0, 'pathLower'))).toBe(4)
  })
  it('can be picked up only within reach, on its own level', () => {
    expect(canPick(at(0), at(PICK_REACH - 0.1))).toBe(true)
    expect(canPick(at(0), at(PICK_REACH + 0.1))).toBe(false)
    expect(canPick(at(0, 0, 'path'), at(0))).toBe(false)
  })
})

describe('Delivery: handing over', () => {
  it('hands over to whoever is within reach, in any order, and finishes when all have theirs', () => {
    const stops = [stop(0), stop(50), stop(100)]
    resetCarry(3)
    let v = stepDelivery(stops, 0.1, at(100))
    expect(v.handed).toBe(1)
    expect(nextStop(stops, at(90))?.label).toBe('stop 50')
    v = stepDelivery(stops, 0.1, at(1))
    v = stepDelivery(stops, 0.1, at(49))
    expect(v).toMatchObject({ handed: 3, of: 3, allDone: true })
    expect(nextStop(stops, at(0))).toBeNull()
  })
  it('a timed one counts down in game time and goes cold at zero, still deliverable', () => {
    resetCarry(1, 2)
    let v = stepDelivery([stop(100)], 1, at(0))
    expect(v).toMatchObject({ left: 1, late: false })
    v = stepDelivery([stop(100)], 1.5, at(100))
    expect(v).toMatchObject({ left: 0, late: true, allDone: true })
    expect(carry.handed).toEqual([true])
  })
})

describe('Batch 2: the eight missions', () => {
  const delivery = MISSIONS.filter((m) => m.delivery)
  const find = MISSIONS.filter((m) => m.find)

  it('five deliveries and six Find its, each marker on walkable ground on its own level', () => {
    expect(delivery.map((m) => m.id)).toEqual(['lunch', 'keys', 'bouquet', 'busker', 'umbrellas'])
    expect(find.map((m) => m.id)).toEqual(['mitten', 'phone', 'dog-tag', 'mayor-speech', 'pigeon-escalator', 'proposal'])
    for (const m of [...delivery, ...find]) {
      expect(navs[levelOf(m)].walkableAt(m), m.id).toBe(true)
      expect(m.figure, `${m.id}: someone waits at the marker`).toBeTruthy()
    }
  })

  it('everyone waiting stands on walkable ground, and can be walked to where no door or train is on the way', () => {
    for (const m of delivery) {
      for (const s of m.delivery!.stops) {
        expect(navs[s.level].walkableAt(s), `${m.id}: ${s.label}`).toBe(true)
        // street to the PATH goes through a door (not a planned walk): those are checked from First Canadian Place
        const from = levelOf(m) === 'street' && s.level !== 'street' ? at(1776.8, 315.6, 'path') : { level: levelOf(m), x: m.x, z: m.z }
        expect(planRoute(from.level, from, s.level, s), `${m.id}: ${s.label}`).not.toBeNull()
      }
    }
  })

  it('each lost thing lies on walkable ground, a walk from where its owner waits', () => {
    for (const m of find) {
      const f = m.find!
      expect(navs[f.at.level].walkableAt(f.at), m.id).toBe(true)
      const r = planRoute(levelOf(m), m, f.at.level, f.at)
      expect(r, m.id).not.toBeNull()
      expect(r!.length, m.id).toBeLessThan(200)
    }
  })

  it('timed deliveries leave time to spare at a run', () => {
    // walking distance at running pace (6 m/s), against the seconds it stays hot
    const lunchStreet = planRoute('street', at(1460, 12), 'street', at(1773.25, 242.25))!.length
    const lunchPath = planRoute('path', at(1776, 262, 'path'), 'path', at(1765.5, 297.5, 'path'))
    expect((lunchStreet + (lunchPath?.length ?? 0)) / 6).toBeLessThan(missionById('lunch')!.delivery!.seconds! * 0.7)
    const busker = missionById('busker')!
    const r = planRoute('path', busker, 'pathLower', busker.delivery!.stops[0])!
    expect(r.length / 6).toBeLessThan(busker.delivery!.seconds! * 0.7)
  })

  it('come out with the clock, the weather and the cold', () => {
    const t = (iso: string) => Date.parse(iso)
    const m = (id: string) => missionById(id as never)!
    const noonWed = t('2026-11-25T17:00:00Z')
    expect(isOut(m('lunch'), noonWed, 'clear')).toBe(true)
    expect(isOut(m('lunch'), t('2026-11-25T21:00:00Z'), 'clear')).toBe(false) // 4 pm
    expect(isOut(m('bouquet'), t('2026-11-25T23:00:00Z'), 'clear')).toBe(true) // 6 pm
    expect(isOut(m('umbrellas'), noonWed, 'rain')).toBe(true)
    expect(isOut(m('umbrellas'), noonWed, 'clear')).toBe(false)
    expect(isOut(m('mitten'), noonWed, 'clear', -3)).toBe(true)
    expect(isOut(m('mitten'), noonWed, 'clear', 2)).toBe(false)
    // pinned weather has no reading: snow counts as cold enough
    expect(isOut(m('mitten'), noonWed, 'snow', null)).toBe(true)
    expect(isOut(m('mitten'), noonWed, 'clear', null)).toBe(false)
    expect(isOut(m('busker'), noonWed, 'cloudy', 4)).toBe(true)
    expect(isOut(m('phone'), t('2026-11-28T17:00:00Z'), 'clear')).toBe(false) // Saturday
  })

  it('a Find it: pick it up only where it lies, then take it back to whoever posted it', () => {
    progress.set({ thanks: 0, done: {} })
    const m = missionById('mitten')!
    startMission('mitten', { level: 'street', x: m.x, z: m.z })
    expect(mission.get()).toMatchObject({ stage: 'find', heat: 0 })
    expect(pickUp({ level: 'street', x: m.x, z: m.z })).toBe(false)
    expect(pickUp(m.find!.at)).toBe(true)
    expect(mission.get()).toMatchObject({ stage: 'deliver', carrying: 'the mitten', of: 1 })
    expect(stopsOf(m)[0]).toMatchObject({ x: m.x, z: m.z, label: m.find!.back })
    stopMission()
  })

  it('a cold lunch still counts, for fewer Thanks and its own thank-you', () => {
    progress.set({ thanks: 0, done: {} })
    const def = missionById('lunch')!
    startMission('lunch', { level: 'street', x: def.x, z: def.z })
    expect(mission.get()).toMatchObject({ stage: 'deliver', carrying: 'two soups', left: 150 })
    mission.set({ late: true })
    expect(rewardOf(def, true)).toBe(8)
    expect(thanksOf(def, true).quote).toMatch(/warm enough/)
    completeMission()
    expect(progress.get().thanks).toBe(8)
    stopMission()
  })
})
