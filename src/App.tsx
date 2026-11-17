import { lazy, Suspense, useEffect, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { CameraRig, zoomToDist } from './game/CameraRig'
import { AdaptiveDpr, TapFeedback, TestHooks } from './game/Effects'
import { Markers } from './game/Markers'
import { cam, input, player } from './game/runtime'
import { WorldVisuals } from './game/World'
import { Hud } from './hud/Hud'

const PhysicsLayer = lazy(() => import('./game/PhysicsLayer'))

const SKY = new THREE.Color(0xc9d6e2)

function Lights() {
  return (
    <>
      <hemisphereLight args={[0xe8eef6, 0x7d8290, 1.15]} />
      <directionalLight position={[-40, 60, 25]} intensity={1.35} color={0xfff1de} />
    </>
  )
}

export function App() {
  const wrap = useRef<HTMLDivElement>(null)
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
      <div id="game" ref={wrap} className="game" aria-label="Game view. Tap the street to walk.">
        <Canvas
          flat
          dpr={1}
          gl={{ antialias: true, powerPreference: 'high-performance' }}
          camera={{ fov: 50, near: 0.1, far: 700, position: startPos }}
          scene={{ background: SKY, fog: new THREE.Fog(SKY, 80, 420) }}
        >
          <Lights />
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
