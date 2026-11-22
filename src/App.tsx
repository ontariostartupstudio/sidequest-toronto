import { lazy, Suspense, useEffect, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { CameraRig, zoomToDist } from './game/CameraRig'
import { AdaptiveDpr, TapFeedback, TestHooks } from './game/Effects'
import { Markers } from './game/Markers'
import { cam, input, player } from './game/runtime'
import { WorldVisuals } from './game/World'
import { Hud } from './hud/Hud'
import { sky, skyCss } from './game/timeOfDay'
import { startWeather } from './game/weather'
import { Clouds, SkyDirector, SkyLights } from './game/Sky'
import { GRAPHICS } from './game/store'
import { HALF_LENGTH } from './game/level'
import { FOG_FAR } from './game/world/cull'

/** Far enough to see the skyline shell, and the far towers, from anywhere in the drawn area. */
const CAMERA_FAR = Math.ceil(HALF_LENGTH * 2 + 600)

const PhysicsLayer = lazy(() => import('./game/PhysicsLayer'))

export function App() {
  const wrap = useRef<HTMLDivElement>(null)
  useEffect(() => startWeather(), [])
  useEffect(() => {
    const el = wrap.current
    if (!el) return
    return input.attach(el)
  }, [])

  const d0 = zoomToDist(cam.zoom)
  const startPos: [number, number, number] = [
    player.pos.x + Math.sin(cam.yaw) * d0 * 0.95,
    player.pos.y + d0 * 0.35,
    player.pos.z + Math.cos(cam.yaw) * d0 * 0.95,
  ]

  return (
    <>
      <div id="game" ref={wrap} className="game" style={{ background: skyCss() }} aria-label="Game view. Tap the street to walk.">
        <Canvas
          shadows={GRAPHICS === 'high'}
          dpr={1}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance', toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: sky.exposure }}
          camera={{ fov: 50, near: 0.3, far: CAMERA_FAR, position: startPos }}
          scene={{ fog: new THREE.Fog(sky.fog.getHex(), 120, FOG_FAR) }}
        >
          <SkyDirector />
          <SkyLights />
          <Clouds />
          <WorldVisuals />
          <Markers />
          <TapFeedback />
          <CameraRig />
          <AdaptiveDpr />
          <TestHooks />
          {/* Physics (WASM) streams in; the scene and input are live before it arrives */}
          <Suspense fallback={null}>
            <PhysicsLayer />
          </Suspense>
        </Canvas>
      </div>
      <Hud />
    </>
  )
}
