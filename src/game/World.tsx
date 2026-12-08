// The street world's visuals. Rendered immediately; physics colliders mount separately once Rapier loads.
// Buildings, signs, furniture, street props and the ground come a map tile at a time (world/tiles.ts); transit,
// traffic, the skyline and the far towers' stand-ins are map-wide.

import { useMemo } from 'react'
import { GroundChunk, groundChunk, Lawn } from './world/Ground'
import { TileBuildings } from './world/Buildings'
import { TileFurniture } from './world/Furniture'
import { FarTowers } from './world/FarTowers'
import { Critter } from './world/Critter'
import { Guide } from './world/Guide'
import { Errand } from './world/Errand'
import { Chores } from './world/Chores'
import { Beacon } from './world/Beacon'
import { Square } from './world/Square'
import { Pigeons } from './world/Pigeons'
import { Precipitation } from './world/Precipitation'
import { PathDoors } from './world/PathDoors'
import { Skyline } from './world/Skyline'
import { Street, TileStreetProps } from './world/Street'
import { Transit } from './world/Transit'
import { TrafficVisuals } from './world/Traffic'
import { DistanceCull } from './world/cull'
import { Path } from './world/Path'
import { Station } from './world/Station'
import { prefetchAround, tileData, TileStreamer, useShownTiles } from './world/tiles'
import { player } from './runtime'
import { ui, useStore } from './store'

export { buildingAt, buildingFade, tapTargets } from './world/registry'

// the start's tiles are on their way while the rest of the game loads
if (typeof window !== 'undefined') prefetchAround(player.pos.x, player.pos.z)

function StreetTiles() {
  const shown = useShownTiles()
  const chunks = useMemo(() => [...new Set(shown.map(groundChunk))], [shown])
  return (
    <group>
      {chunks.map((k) => (
        <GroundChunk key={k} k={k} />
      ))}
      {shown.map((k) => {
        const t = tileData(k)
        return (
          <group key={k}>
            <TileBuildings t={t} />
            <TileFurniture t={t} />
            <TileStreetProps t={t} />
          </group>
        )
      })}
    </group>
  )
}

export function WorldVisuals() {
  // underground, the street is hidden (it still runs: traffic keeps moving overhead)
  const { level } = useStore(ui)
  return (
    <group>
      <DistanceCull />
      <TileStreamer player={player.pos} />
      <group visible={level === 'street'}>
        <Lawn />
        <StreetTiles />
        <Street />
        <Transit />
        <TrafficVisuals />
        <Skyline />
        <FarTowers />
        <PathDoors />
        <Square />
        <Precipitation />
        <Critter />
        <Chores />
        <Beacon />
        <Pigeons />
      </group>
      {/* on every level (each piece checks which level it's on): the people at the markers, the one you walk with,
          and a Find it's lost thing, which can be down in the PATH */}
      <Guide />
      <Errand />
      <Station />
      <Path />
    </group>
  )
}
