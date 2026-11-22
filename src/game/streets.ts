// Street names as the signs abbreviate them. Pure: the game passes the map's streets, the bake the importer's.

import { distSqPointSeg } from './geom'
import type { Road } from './level'

const SHORT: [RegExp, string][] = [
  [/ Street West$/, ' St W'],
  [/ Street East$/, ' St E'],
  [/ Street$/, ' St'],
  [/ Avenue$/, ' Ave'],
]

/** A street's name as the signs abbreviate it ("King Street West" → "King St W"). */
export function shortName(name: string) {
  for (const [re, to] of SHORT) name = name.replace(re, to)
  return name
}

/** The named streets worth naming a spot after (not lanes or driveways). */
export const namedStreets = (roads: Road[]) => roads.filter((r) => r.name && r.w >= 7 && r.kind !== 'service')

/** The street a spot is on: the nearest named street ("King St W"). */
export function streetName(streets: Road[], x: number, z: number) {
  let best = Infinity
  let name = ''
  for (const r of streets)
    for (let i = 1; i < r.line.length; i++) {
      const [ax, az] = r.line[i - 1]
      const [bx, bz] = r.line[i]
      const d = Math.sqrt(distSqPointSeg(x, z, ax, az, bx, bz)) - r.w / 2
      if (d < best) {
        best = d
        name = r.name!
      }
    }
  return shortName(name)
}
