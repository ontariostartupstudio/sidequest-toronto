// Mission markers: billboard pins visible through buildings, with a fat-finger screen-space hit test.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { MarkerKind } from './level'
import { levelOf, liveMarkers, mission, progress, type MissionDef } from './missions'
import { cam, LEVEL_Y, player } from './runtime'
import { settings, ui, useStore } from './store'

export const MARKER_Y = 2.7
export const MARKER_HIT_PX = 44

export const KIND_COLOR: Record<MarkerKind, string> = { city: '#1A6F80', nb: '#D98E1F', sp: '#C42539' }

/** A raccoon's face for the pin, drawn (an emoji glyph renders as an empty box on phones without that emoji). */
function drawRaccoonFace(c: CanvasRenderingContext2D, x: number, y: number) {
  c.fillStyle = '#fff'
  // ears
  for (const s of [-1, 1]) {
    c.beginPath()
    c.moveTo(x + s * 30, y - 8)
    c.lineTo(x + s * 26, y - 36)
    c.lineTo(x + s * 8, y - 22)
    c.fill()
  }
  // head
  c.beginPath()
  c.ellipse(x, y + 2, 32, 26, 0, 0, Math.PI * 2)
  c.fill()
  // the mask, then the eyes in it
  c.fillStyle = '#2b2826'
  c.beginPath()
  c.ellipse(x - 14, y - 2, 13, 9, -0.25, 0, Math.PI * 2)
  c.ellipse(x + 14, y - 2, 13, 9, 0.25, 0, Math.PI * 2)
  c.fill()
  c.fillStyle = '#fff'
  c.beginPath()
  c.arc(x - 13, y - 3, 3.5, 0, Math.PI * 2)
  c.arc(x + 13, y - 3, 3.5, 0, Math.PI * 2)
  c.fill()
  // nose
  c.fillStyle = '#2b2826'
  c.beginPath()
  c.ellipse(x, y + 14, 6, 4.5, 0, 0, Math.PI * 2)
  c.fill()
}

function pinTexture(kind: MarkerKind, glyph: string) {
  const cv = document.createElement('canvas')
  cv.width = 128
  cv.height = 168
  const c = cv.getContext('2d')!
  c.fillStyle = KIND_COLOR[kind]
  c.strokeStyle = '#fff'
  c.lineWidth = 7
  c.beginPath()
  c.moveTo(64, 160)
  c.lineTo(36, 98)
  c.lineTo(92, 98)
  c.closePath()
  c.fill()
  c.beginPath()
  c.arc(64, 62, 52, 0, Math.PI * 2)
  c.fill()
  c.stroke()
  if (glyph === 'raccoon') drawRaccoonFace(c, 64, 64)
  else {
    c.fillStyle = '#fff'
    c.font = '800 60px system-ui, -apple-system, "Segoe UI", sans-serif'
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.fillText(glyph, 64, 66)
  }
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Marker({ m, i }: { m: MissionDef; i: number }) {
  const sprite = useRef<THREE.Sprite>(null)
  const ring = useRef<THREE.Mesh>(null)
  const mat = useMemo(
    () => new THREE.SpriteMaterial({ map: pinTexture(m.kind, m.glyph), depthTest: false, transparent: true }),
    [m.kind, m.glyph],
  )
  useFrame(({ clock }) => {
    const s = sprite.current
    if (!s) return
    const visited = ui.get().visited.includes(m.id)
    const bob = settings.get().reduceMotion ? 0 : Math.sin(clock.elapsedTime * 2 + i) * 0.15
    // grow with camera distance so pins stay a thumb-sized target in the map view
    const k = Math.max(1, cam.dist / 14)
    s.scale.set(1.6 * k, 2.1 * k, 1)
    s.position.y = MARKER_Y + 0.4 + bob + (k - 1)
    // step aside when the player is standing on it, so it doesn't sit on their head
    const near = Math.hypot(player.pos.x - m.x, player.pos.z - m.z) < 2.5 && k < 1.5
    mat.opacity = near ? 0.25 : visited ? 0.45 : 1
    if (ring.current) ring.current.rotation.z = settings.get().reduceMotion ? 0 : clock.elapsedTime * 0.8
  })
  return (
    <group position={[m.x, LEVEL_Y[levelOf(m)], m.z]}>
      <sprite ref={sprite} material={mat} scale={[1.6, 2.1, 1]} renderOrder={10} />
      <mesh ref={ring} rotation-x={-Math.PI / 2} position={[0, 0.2, 0]}>
        <ringGeometry args={[0.7, 0.9, 24, 1, 0, Math.PI * 1.6]} />
        <meshBasicMaterial color={KIND_COLOR[m.kind]} transparent opacity={0.85} />
      </mesh>
    </group>
  )
}

export function Markers() {
  const { level } = useStore(ui)
  useStore(progress) // a mission done today takes its marker away
  // and brings it back after Toronto's midnight
  const [, tick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 60_000)
    return () => clearInterval(id)
  }, [])
  // while a mission is on, its marker (and the others) step back: the objective line leads the way
  const playing = useStore(mission).stage !== null
  return (
    <group visible={!playing}>
      {liveMarkers()
        .filter((m) => levelOf(m) === level)
        .map((m, i) => (
          <Marker key={m.id} m={m} i={i} />
        ))}
    </group>
  )
}

const tmp = new THREE.Vector3()

/** Screen position (CSS px within the canvas) of a world point, or null if behind the camera. */
export function toScreen(p: THREE.Vector3, camera: THREE.Camera, width: number, height: number) {
  tmp.copy(p).project(camera)
  if (tmp.z > 1) return null
  return { x: (tmp.x * 0.5 + 0.5) * width, y: (-tmp.y * 0.5 + 0.5) * height }
}

/** Height of the pin's centre, matching the scaling done per frame in <Marker>. */
const pinY = (m: MissionDef) => LEVEL_Y[levelOf(m)] + MARKER_Y + 0.4 + (Math.max(1, cam.dist / 14) - 1)

export function markerScreen(m: MissionDef, camera: THREE.Camera, width: number, height: number) {
  return toScreen(new THREE.Vector3(m.x, pinY(m), m.z), camera, width, height)
}

/** The marker whose pin or ground ring is within the hit radius of a tap, nearest first. */
export function pickMarker(x: number, y: number, camera: THREE.Camera, width: number, height: number): MissionDef | null {
  let best: MissionDef | null = null
  let bestD = Infinity
  if (mission.get().stage !== null) return null
  for (const m of liveMarkers()) {
    if (levelOf(m) !== player.level) continue
    const top = toScreen(new THREE.Vector3(m.x, pinY(m), m.z), camera, width, height)
    const base = toScreen(new THREE.Vector3(m.x, LEVEL_Y[levelOf(m)] + 0.2, m.z), camera, width, height)
    const d = Math.min(segDist(x, y, top, base), top ? Math.hypot(x - top.x, y - top.y) : Infinity)
    if (d < MARKER_HIT_PX && d < bestD) {
      bestD = d
      best = m
    }
  }
  return best
}

function segDist(x: number, y: number, a: { x: number; y: number } | null, b: { x: number; y: number } | null) {
  if (!a || !b) return Infinity
  const vx = b.x - a.x
  const vy = b.y - a.y
  const L = vx * vx + vy * vy
  const t = L ? Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / L)) : 0
  return Math.hypot(x - (a.x + vx * t), y - (a.y + vy * t))
}
