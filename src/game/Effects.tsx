// Tap feedback (destination ring + path dots), dynamic resolution, and the test/perf hooks.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { MARKERS } from './level'
import { markerScreen } from './Markers'
import { cam, feedback, perf, player } from './runtime'
import { ui } from './store'

const MAX_DOTS = 80

export function TapFeedback() {
  const ring = useRef<THREE.Mesh>(null)
  const ringMat = useMemo(() => new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false }), [])
  const dots = useRef<THREE.InstancedMesh>(null)
  const m4 = useMemo(() => new THREE.Matrix4(), [])

  useFrame(() => {
    const r = ring.current
    const f = feedback.ring
    if (r) {
      if (!f) r.visible = false
      else {
        const age = (performance.now() - f.t) / 1000
        const life = f.ok ? 0.7 : 0.9
        if (age > life) {
          r.visible = false
          if (!player.walk || !f.ok) feedback.ring = null
        } else {
          r.visible = true
          const k = age / life
          r.position.set(f.x, 0.22, f.z)
          const s = f.ok ? 0.5 + k * 0.9 : 1 + Math.sin(age * 40) * 0.08
          r.scale.set(s, s, s)
          ringMat.color.set(f.ok ? 0xffffff : 0xe2552a)
          ringMat.opacity = (1 - k) * 0.95
        }
      }
    }
    // dotted trail along the remaining path, spaced 1.2 m
    const im = dots.current
    if (!im) return
    let n = 0
    const w = player.walk
    if (w) {
      let px = player.pos.x
      let pz = player.pos.z
      let carry = 0.8
      for (let i = w.index; i < w.path.length && n < MAX_DOTS; i++) {
        const q = w.path[i]
        const seg = Math.hypot(q.x - px, q.z - pz)
        let t = carry
        while (t < seg && n < MAX_DOTS) {
          const a = t / seg
          m4.makeTranslation(px + (q.x - px) * a, 0.2, pz + (q.z - pz) * a)
          im.setMatrixAt(n++, m4)
          t += 1.2
        }
        carry = t - seg
        px = q.x
        pz = q.z
      }
    }
    im.count = n
    im.instanceMatrix.needsUpdate = true
  })

  return (
    <>
      <mesh ref={ring} rotation-x={-Math.PI / 2} material={ringMat} visible={false} renderOrder={2}>
        <ringGeometry args={[0.55, 0.75, 32]} />
      </mesh>
      <instancedMesh ref={dots} args={[undefined, undefined, MAX_DOTS]} frustumCulled={false} renderOrder={2}>
        <cylinderGeometry args={[0.09, 0.09, 0.02, 8]} />
        <meshBasicMaterial color={0xffffff} transparent opacity={0.85} depthWrite={false} />
      </instancedMesh>
    </>
  )
}

/** Steps the pixel ratio down when fps drops below 50 and back up when it holds 58+. */
export function AdaptiveDpr() {
  const setDpr = useThree((s) => s.setDpr)
  const st = useRef({ frames: 0, t0: performance.now(), good: 0 })
  const maxDpr = Math.min(window.devicePixelRatio || 1, 2)
  const minDpr = Math.min(0.6, maxDpr)
  useEffect(() => {
    perf.dpr = maxDpr
    setDpr(maxDpr)
  }, [maxDpr, setDpr])
  useFrame(() => {
    const s = st.current
    const now = performance.now()
    s.frames++
    perf.frameTimes.push(now)
    while (perf.frameTimes.length && now - perf.frameTimes[0] > 1000) perf.frameTimes.shift()
    const el = now - s.t0
    if (el < 1000) return
    if (document.hidden || el > 3000) {
      s.frames = 0
      s.t0 = now
      return
    }
    const fps = (s.frames * 1000) / el
    perf.fps = Math.round(fps)
    s.frames = 0
    s.t0 = now
    if (fps < 50 && perf.dpr > minDpr) {
      perf.dpr = Math.max(minDpr, +(perf.dpr * 0.85).toFixed(2))
      setDpr(perf.dpr)
      s.good = 0
    } else if (fps >= 58 && perf.dpr < maxDpr) {
      if (++s.good >= 2) {
        perf.dpr = Math.min(maxDpr, +(perf.dpr * 1.12).toFixed(2))
        setDpr(perf.dpr)
        s.good = 0
      }
    } else s.good = 0
  })
  return null
}

declare global {
  interface Window {
    __sq?: {
      state: () => unknown
      markerScreen: (id: string) => { x: number; y: number } | null
    }
  }
}

/** Read-only hooks for the Playwright smoke test and the performance overlay. */
export function TestHooks() {
  const { camera, size, gl } = useThree()
  useEffect(() => {
    window.__sq = {
      state: () => ({
        ready: ui.get().ready,
        player: { x: +player.pos.x.toFixed(2), z: +player.pos.z.toFixed(2) },
        walking: !!player.walk,
        openMarker: ui.get().openMarker,
        arrivedIn: ui.get().arrivedIn,
        zoom: +cam.zoom.toFixed(3),
        camDist: +cam.dist.toFixed(2),
        fps: perf.fps,
        dpr: perf.dpr,
        latencyMs: perf.latencies.length ? perf.latencies.slice() : [],
        render: { calls: gl.info.render.calls, triangles: gl.info.render.triangles },
      }),
      markerScreen: (id) => {
        const m = MARKERS.find((q) => q.id === id)
        if (!m) return null
        const el = document.getElementById('game')
        const r = el?.getBoundingClientRect()
        const p = markerScreen(m, camera, size.width, size.height)
        return p && r ? { x: p.x + r.left, y: p.y + r.top } : null
      },
    }
  }, [camera, size, gl])
  return null
}
