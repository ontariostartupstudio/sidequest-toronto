// The block's visible world. Rendered immediately; physics colliders mount separately once Rapier loads.

import { Buildings } from './world/Buildings'
import { Furniture } from './world/Furniture'
import { Ground } from './world/Ground'
import { Skyline } from './world/Skyline'
import { Street } from './world/Street'
import { Transit } from './world/Transit'
import { TrafficVisuals } from './world/Traffic'
import { DistanceCull } from './world/cull'
import { Path } from './world/Path'
import { Station } from './world/Station'
import { ui, useStore } from './store'

export { buildingAt, buildingFade, tapTargets } from './world/registry'

export function WorldVisuals() {
  // underground, the street is hidden (it still runs: traffic keeps moving overhead)
  const { level } = useStore(ui)
  return (
    <group>
      <DistanceCull />
      <group visible={level === 'street'}>
        <Ground />
        <Buildings />
        <Street />
        <Furniture />
        <Transit />
        <TrafficVisuals />
        <Skyline />
      </group>
      <Station />
      <Path />
    </group>
  )
}
