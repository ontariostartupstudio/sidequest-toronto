// Follow camera: eases behind the direction of travel, pulls in out of walls, fades buildings that block the
// view, drag-to-look (the view stays where you turn it until you walk off), continuous zoom from street view to an
// overhead map.

import { useEffect } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RUN } from './constants'
import { mission, targetOf } from './missions'
import { cam, input, LEVEL_CEILING, LEVEL_Y, perf, player } from './runtime'
import { settings, ui } from './store'
import { buildingAt, buildingFade } from './World'

export const ZOOM_NEAR = 5.5
export const ZOOM_FAR = 90
/** A swipe across half a phone screen (about 200 px) turns the view about 125°. */
const LOOK_RAD_PER_PX = 0.011
const FADED = 0.16
const FADE_HOLD_MS = 600
const fadedNow = new Set<number>()
/** After a look drag, the tilt eases back after this long; the turn stays until you walk. */
const EASE_BACK_AFTER_MS = 2000

import { camQuery as query } from './camQuery'

function angleDelta(a: number, b: number) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return d
}
const smooth = (t: number) => t * t * (3 - 2 * t)
export const zoomToDist = (z: number) => ZOOM_NEAR * Math.pow(ZOOM_FAR / ZOOM_NEAR, z)

const ray = new THREE.Raycaster()
const look = new THREE.Vector3()
const lookAhead = new THREE.Vector3()
/** How far the view has turned to frame a target up high (the cat, the toque), 0..1. */
const frame = { k: 0, off: false, step: -1 }
const toward = new THREE.Vector3()
// scratch for the frame loop: reused every frame, so the camera makes no garbage (GC hitches on low-end Android)
const aheadV = new THREE.Vector3()
const dirV = new THREE.Vector3()
const headV = new THREE.Vector3()
const feetV = new THREE.Vector3()
const sightPts = [headV, feetV, look]
const sightV = new THREE.Vector3()
const hits: THREE.Intersection[] = []

export function CameraRig() {
  const { camera, size } = useThree()
  const pc = camera as THREE.PerspectiveCamera

  useEffect(() => {
    cam.camera = pc
  }, [pc])

  // map toggle from the HUD
  useEffect(
    () =>
      ui.subscribe(() => {
        const want = ui.get().mapView
        const isMap = cam.zoomTarget > 0.75
        if (want && !isMap) {
          cam.zoomBeforeMap = cam.zoomTarget
          cam.zoomTarget = 1
        } else if (!want && isMap) {
          cam.zoomTarget = cam.zoomBeforeMap > 0.75 ? 0.22 : cam.zoomBeforeMap
        }
      }),
    [],
  )

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1)
    const reduce = settings.get().reduceMotion
    const now = performance.now()

    // ---- look drag ----
    const d = input.consumeLook()
    if (d.dx || d.dy) {
      cam.yaw -= d.dx * LOOK_RAD_PER_PX
      cam.pitchOffset = THREE.MathUtils.clamp(cam.pitchOffset - d.dy * LOOK_RAD_PER_PX * 0.7, -0.9, 0.9)
    }

    // ---- zoom ----
    const zd = input.consumeZoom()
    if (zd) cam.zoomTarget = THREE.MathUtils.clamp(cam.zoomTarget + zd, 0, 1)
    cam.zoom = reduce ? cam.zoomTarget : cam.zoom + (cam.zoomTarget - cam.zoom) * (1 - Math.exp(-dt * 9))
    const isMap = cam.zoomTarget > 0.75
    if (isMap !== ui.get().mapView) ui.set({ mapView: isMap })

    // ---- auto-follow, and the tilt easing back ----
    const lookingRecently = input.look.active || now - input.look.lastEnd < EASE_BACK_AFTER_MS
    if (!lookingRecently) {
      const back = 1 - Math.exp(-dt * (reduce ? 30 : 2.5))
      cam.pitchOffset += (0 - cam.pitchOffset) * back
      const mapDamp = 1 - smooth(THREE.MathUtils.clamp((cam.zoom - 0.5) / 0.4, 0, 1))
      if (!reduce && player.travelDir && mapDamp > 0) {
        const dir = player.travelDir
        const desiredYaw = Math.atan2(-dir.x, -dir.z)
        let weight = 1
        if (player.driver === 'stick') {
          // only forward motion swings the camera, so strafing or backing up never spins it in circles
          const fx = -Math.sin(cam.yaw)
          const fz = -Math.cos(cam.yaw)
          weight = Math.max(0, dir.x * fx + dir.z * fz)
        }
        const speedK = Math.min(1, player.speed / RUN)
        const k = 1 - Math.exp(-dt * 1.8 * speedK * weight * mapDamp)
        cam.yaw += angleDelta(cam.yaw, desiredYaw) * k
      }
      // standing still, the view stays turned where you left it (it used to swing back behind you, which made
      // looking around a fight)
    }

    // ---- framing a target up high ----
    // At the cat's porch (or under the toque's traffic light), standing still, the view turns to face it and tilts
    // up so it's on screen: "flick up towards her" can't be followed if she's behind you or above the frame. A look
    // drag takes over at once.
    const m = mission.get()
    const t = m.stage === 'coax' && m.near ? targetOf(m) : null
    // a look drag means the player wants to look elsewhere: no framing again until they walk on or land a hit
    if (input.look.active && frame.k > 0.05) frame.off = true
    if (player.speed >= 0.3 || m.treats !== frame.step) frame.off = false
    frame.step = m.treats
    const framing = !!t && !frame.off && !lookingRecently && player.speed < 0.3 && cam.zoom < 0.5
    frame.k += ((framing ? 1 : 0) - frame.k) * (1 - Math.exp(-dt * (reduce ? 30 : 3)))
    if (t && framing) {
      const want = Math.atan2(-(t.x - player.pos.x), -(t.z - player.pos.z))
      cam.yaw += angleDelta(cam.yaw, want) * (1 - Math.exp(-dt * (reduce ? 30 : 3)))
      toward.set(t.x, t.y, t.z)
    }

    // ---- pose ----
    const z = cam.zoom
    const basePitch = THREE.MathUtils.lerp(0.26, 1.22, smooth(z))
    const pitch = THREE.MathUtils.clamp(basePitch + cam.pitchOffset, 0.06, 1.45)
    const dist = zoomToDist(z)

    const ahead = player.travelDir && !reduce ? aheadV.copy(player.travelDir).multiplyScalar(Math.min(1.6, player.speed * 0.28) * (1 - z)) : aheadV.set(0, 0, 0)
    lookAhead.lerp(ahead, 1 - Math.exp(-dt * 3))
    look.set(player.pos.x, player.pos.y + THREE.MathUtils.lerp(0.75, -0.85, z), player.pos.z).add(lookAhead)
    // framing: aim partway up towards the target, so both it and you are in view
    if (frame.k > 0.001) look.lerp(toward, 0.45 * frame.k)

    const dir = dirV.set(Math.sin(cam.yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(cam.yaw) * Math.cos(pitch))
    // never below the street, and underground never above the ceiling (except the map, which looks down through it:
    // ceilings are one-sided, so from above the corridors read as a plan). These come before the wall check, so it
    // checks where the camera will really be: underground, the full distance is often above the ceiling, clear of
    // everything, while the spot under the ceiling is inside the rock.
    let want = dist
    const floor = LEVEL_Y[player.level] + 0.35
    if (look.y + dir.y * want < floor && dir.y < 0) want = Math.max(0.5, (floor - look.y) / dir.y)
    const roof = LEVEL_Y[player.level] + LEVEL_CEILING[player.level] - 0.3
    if (cam.zoom <= 0.75 && look.y + dir.y * want > roof && dir.y > 0) want = Math.max(0.5, (roof - look.y) / dir.y)
    const allowed = query.allowed ? query.allowed(look, dir, want) : want
    // pull in instantly (never show a wall's inside), ease back out slowly
    cam.dist = allowed < cam.dist ? allowed : cam.dist + (allowed - cam.dist) * (1 - Math.exp(-dt * (reduce ? 30 : 3.5)))
    pc.position.copy(look).addScaledVector(dir, cam.dist)
    pc.lookAt(look)

    const fov = size.width / size.height < 0.8 ? 62 : 50
    if (pc.fov !== fov) {
      pc.fov = fov
      pc.updateProjectionMatrix()
    }

    // ---- fade buildings between the camera and the player ----
    // A building fades when a sight line to the player touches it and stays faded until the line has been clear
    // for FADE_HOLD_MS; without the hold, a wall right beside the sidewalk flickers as the camera moves.
    const F = buildingFade
    const wasFaded = fadedNow
    wasFaded.clear()
    for (let i = 0; i < F.n; i++) {
      if (F.target[i] < 1) wasFaded.add(i)
      F.target[i] = now < F.hold[i] ? FADED : 1
    }
    headV.set(player.pos.x, player.pos.y + 0.9, player.pos.z)
    feetV.set(player.pos.x, player.pos.y - 0.6, player.pos.z)
    for (const p of sightPts) {
      const to = sightV.copy(p).sub(pc.position)
      const len = to.length()
      ray.set(pc.position, to.normalize())
      ray.far = Math.max(0, len - 0.2)
      hits.length = 0
      for (const h of ray.intersectObjects(F.meshes, false, hits)) {
        const b = buildingAt(h)
        if (b >= 0) {
          F.target[b] = FADED
          F.hold[b] = now + FADE_HOLD_MS
        }
      }
    }
    for (let i = 0; i < F.n; i++) if (F.target[i] < 1 && !wasFaded.has(i)) perf.fadeStarts++
    // the batched building material reads each building's fade from one texel of F.tex
    const fk = 1 - Math.exp(-dt * (reduce ? 40 : 10))
    const texel = F.tex?.image.data as Uint8Array | undefined
    let changed = false
    for (let i = 0; i < F.n; i++) {
      if (Math.abs(F.fade[i] - F.target[i]) < 0.002) continue
      F.fade[i] += (F.target[i] - F.fade[i]) * fk
      if (Math.abs(F.fade[i] - F.target[i]) < 0.01) F.fade[i] = F.target[i]
      if (texel) texel[i * 4] = Math.round(F.fade[i] * 255)
      changed = true
    }
    if (changed && F.tex) F.tex.needsUpdate = true
  }, -1)

  return null
}
