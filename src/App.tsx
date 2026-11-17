import { lazy, Suspense, useEffect, useRef } from 'react'
import { Canvas } from '@react-three/fiber'
import * as THREE from 'three'
import { CameraRig, zoomToDist } from './game/CameraRig'
import { AdaptiveDpr, TapFeedback, TestHooks } from './game/Effects'
import { Markers } from './game/Markers'
import { cam, input, player } from './game/runtime'
import { WorldVisuals } from './game/World'
import { Hud } from './hud/Hud'
import { TOD } from './game/timeOfDay'

const PhysicsLayer = lazy(() => import('./game/PhysicsLayer'))


function Lights() {
  const [sc, si, sp] = TOD.sun
  return (
    <>
      <hemisphereLight args={[TOD.hemi[0], TOD.hemi[1], TOD.hemi[2]]} />
      <directionalLight position={sp} intensity={si} color={sc} />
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
      <div id="game" ref={wrap} className="game" style={{ background: TOD.sky }} aria-label="Game view. Tap the street to walk.">
        <Canvas
          flat
          dpr={1}
          gl={{ antialias: true, alpha: true, powerPreference: 'high-performance' }}
          camera={{ fov: 50, near: 0.3, far: 800, position: startPos }}
          scene={{ fog: new THREE.Fog(TOD.fog, 120, 520) }}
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
