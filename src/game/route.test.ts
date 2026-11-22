import { describe, expect, it } from 'vitest'
import { pathLength } from './nav'
import { floorOfLevel } from './path'
import { distancesFrom, planRoute } from './route'
import { navs } from './runtime'

// a spot on the concourse by St Andrew, and one on the lower level by Union
const upper = floorOfLevel('path')!
const lower = floorOfLevel('pathLower')!
const stAndrewUp = upper.links.find((l) => l.to.level === 'standrew')!
const lowerSpot = lower.links.find((l) => l.to.level === 'path')!

describe('walking across the PATH levels', () => {
  it('plans a route to the other level through stairs, and each leg can be walked', () => {
    const from = { x: stAndrewUp.x, z: stAndrewUp.z }
    const goal = navs.pathLower.nearestWalkable({ x: lowerSpot.x + 20, z: lowerSpot.z }, 30) ?? lowerSpot
    const t0 = performance.now()
    const r = planRoute('path', from, 'pathLower', goal)
    const ms = performance.now() - t0
    expect(r).not.toBeNull()
    expect(r!.legs).toHaveLength(2)
    const [a, b] = r!.legs
    expect(a.level).toBe('path')
    expect(a.link?.to.level).toBe('pathLower')
    expect(b.level).toBe('pathLower')
    expect(navs.path.findPath(from, a)).not.toBeNull()
    expect(navs.pathLower.findPath(a.link!.to, b)).not.toBeNull()
    expect(ms).toBeLessThan(400)
  })

  it('stays on one level when the goal is on it', () => {
    const r = planRoute('path', { x: stAndrewUp.x, z: stAndrewUp.z }, 'path', { x: upper.links[0].x, z: upper.links[0].z })
    expect(r?.legs).toHaveLength(1)
  })

  it('measures walking distances on both levels that agree with a planned walk', () => {
    const from = { x: stAndrewUp.x, z: stAndrewUp.z }
    const dist = distancesFrom('path', from)
    const to = { x: upper.links[upper.links.length - 1].x, z: upper.links[upper.links.length - 1].z }
    const walked = pathLength(from, navs.path.findPath(from, to)!)
    // the flood goes cell by cell (a little longer than a string-pulled walk), never shorter than the straight line
    expect(dist('path', to)).toBeGreaterThanOrEqual(Math.hypot(to.x - from.x, to.z - from.z) - 2)
    expect(dist('path', to)).toBeLessThan(walked * 1.15 + 5)
    expect(dist('pathLower', lowerSpot)).toBeLessThan(Infinity)
  })
})
