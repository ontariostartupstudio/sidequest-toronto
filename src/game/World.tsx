// The block's visible world. Rendered immediately; physics colliders mount separately once Rapier loads.

import { Buildings } from './world/Buildings'
import { Furniture } from './world/Furniture'
import { Ground } from './world/Ground'
import { Skyline } from './world/Skyline'
import { Street } from './world/Street'
import { Transit } from './world/Transit'

export { occluders, tapTargets, type Occluder } from './world/registry'

export function WorldVisuals() {
  return (
    <group>
      <Ground />
      <Buildings />
      <Street />
      <Furniture />
      <Transit />
      <Skyline />
    </group>
  )
}
