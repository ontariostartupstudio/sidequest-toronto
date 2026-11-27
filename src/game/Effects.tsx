// Tap feedback (destination ring + path dots), dynamic resolution, and the test/perf hooks.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { guide } from './guide'
import { liveMarkers, mission, missionById, progress, raccoon } from './missions'
import { planRoute } from './route'
import { markerScreen } from './Markers'
import { cam, feedback, navs, perf, player, requests, type Level } from './runtime'
import { GRAPHICS, ui } from './store'
import { clockLabel, gameNow, setClock, sky } from './timeOfDay'
import { weather, weatherNow } from './weather'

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

/**
 * Steps the pixel ratio down when fps stays below 50, and back up only when it holds 58+ for a while — and never
 * back up to a level that already proved too slow. Every change resizes the canvas, which can flash, so it has to
 * settle rather than oscillate.
 */
export function AdaptiveDpr() {
  const setDpr = useThree((s) => s.setDpr)
  const st = useRef({ frames: 0, t0: performance.now(), good: 0, bad: 0, ceiling: Infinity, start: performance.now() })
  const maxDpr = Math.min(window.devicePixelRatio || 1, GRAPHICS === 'high' ? 2 : 1.25)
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
    // a hidden tab pauses frames: that window says nothing. (A long window on a visible page is just a very slow
    // device: it has to count, or below ~0.3 fps the resolution would never come down.)
    if (document.hidden) {
      s.frames = 0
      s.t0 = now
      return
    }
    const fps = (s.frames * 1000) / el
    perf.fps = Math.round(fps)
    s.frames = 0
    s.t0 = now
    // the first seconds are loading and shader compiling: fps there says nothing about the steady state
    if (now - s.start < 3000) return
    const change = (next: number) => {
      perf.dpr = next
      perf.dprChanges++
      setDpr(next)
      s.good = 0
      s.bad = 0
    }
    if (fps < 50) {
      s.good = 0
      // two slow seconds in a row before stepping down; remember this level was too much
      if (++s.bad >= 2 && perf.dpr > minDpr) {
        s.ceiling = perf.dpr
        // fps scales with pixel count (dpr²): jump straight to the ratio that should hold ~55 fps, so the canvas
        // resizes once instead of stepping down several times
        const target = perf.dpr * Math.sqrt(Math.max(fps, 1) / 55)
        change(Math.max(minDpr, +Math.min(perf.dpr * 0.85, target).toFixed(2)))
      }
    } else if (fps >= 58) {
      s.bad = 0
      // one step back up, to just under the level that proved too slow (or +12% if nothing has failed yet)
      const up = Math.min(maxDpr, +(Number.isFinite(s.ceiling) ? s.ceiling * 0.9 : perf.dpr * 1.12).toFixed(2))
      if (up > perf.dpr * 1.03 && ++s.good >= 6) change(up)
    } else {
      s.good = 0
      s.bad = 0
    }
  })
  return null
}

declare global {
  interface Window {
    __sq?: {
      state: () => unknown
      markerScreen: (id: string) => { x: number; y: number } | null
      /** set Toronto's clock ("HH:MM"): the smoke test walks the sky through a day */
      setClock: (hhmm: string) => void
      /** put the player at x, z, on the street or another level (the smoke test starts missions without a long walk) */
      jump: (x: number, z: number, level?: Level) => void
      /** walk to x, z as a tap there would */
      walkTo: (x: number, z: number) => void
      /** walk to x, z on a level, across the PATH's stairs if need be (as "Where to?" would) */
      goTo: (level: Level, x: number, z: number) => boolean
      raccoon: () => { x: number; z: number }
      /** walk to a mission's marker and open its card, as its edge pill or "Go there" does */
      walkToMarker: (id: string) => void
      /** Show the way: where the person walking with you is */
      guide: () => { level: Level; x: number; z: number; mode: string }
    }
  }
}

/** Read-only hooks for the Playwright smoke test and the performance overlay. */
export function TestHooks() {
  const { camera, size, gl, scene } = useThree()
  useEffect(() => {
    // dev builds only: the scene graph, for poking at in the console
    if (import.meta.env.DEV) (window as unknown as { __scene: THREE.Scene }).__scene = scene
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
        /** shader programs compiled so far: the sky must change without adding any */
        programs: gl.info.programs?.length ?? 0,
        clock: clockLabel(gameNow()),
        mission: { ...mission.get(), thanks: progress.get().thanks },
        weather: { status: weather.get().status, showing: weatherNow().kind, rain: +sky.rain.toFixed(2), snow: +sky.snow.toFixed(2) },
        dprChanges: perf.dprChanges,
        fadeStarts: perf.fadeStarts,
      }),
      setClock,
      jump: (x, z, level) => {
        requests.jump = { x, z, level }
      },
      goTo: (level, x, z) => {
        const goal = navs[level].nearestWalkable({ x, z }, 8) ?? { x, z }
        const r = planRoute(player.level, { x: player.pos.x, z: player.pos.z }, level, goal)
        if (r) requests.route = r
        return !!r
      },
      walkToMarker: (id) => {
        requests.walkToMarker = id
        requests.at = performance.now()
      },
      guide: () => ({ level: guide.level, x: +guide.x.toFixed(2), z: +guide.z.toFixed(2), mode: guide.mode }),
      walkTo: (x, z) => {
        requests.walkTo = { x, z }
      },
      raccoon: () => ({ x: +raccoon.x.toFixed(2), z: +raccoon.z.toFixed(2) }),
      markerScreen: (id) => {
        const m = missionById(id)
        // a mission done today, or not out now, has no marker
        if (!m || !liveMarkers().includes(m)) return null
        const el = document.getElementById('game')
        const r = el?.getBoundingClientRect()
        const p = markerScreen(m, camera, size.width, size.height)
        return p && r ? { x: p.x + r.left, y: p.y + r.top } : null
      },
    }
  }, [camera, size, gl, scene])
  return null
}
