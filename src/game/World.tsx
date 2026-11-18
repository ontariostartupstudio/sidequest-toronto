// The block's visible world. Rendered immediately; physics colliders mount separately once Rapier loads.

import { Buildings } from './world/Buildings'
import { Furniture } from './world/Furniture'
import { Ground } from './world/Ground'
import { Skyline } from './world/Skyline'
import { Street } from './world/Street'
import { Transit } from './world/Transit'
import { TrafficVisuals } from './world/Traffic'
import { DistanceCull } from './world/cull'

export { buildingAt, buildingFade, tapTargets } from './world/registry'

export function WorldVisuals() {
  return (
    <group>
      <DistanceCull />
      <Ground />
      <Buildings />
      <Street />
      <Furniture />
      <Transit />
      <TrafficVisuals />
      <Skyline />
    </group>
  )
}
