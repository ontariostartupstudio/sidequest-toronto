// Mission markers: billboard pins visible through buildings, with a fat-finger screen-space hit test.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { MARKERS, type MarkerDef, type MarkerKind } from './level'
import { cam, player } from './runtime'
import { settings, ui, useStore } from './store'

export const MARKER_Y = 2.7
export const MARKER_HIT_PX = 44

export const KIND_COLOR: Record<MarkerKind, string> = { city: '#1A6F80', nb: '#D98E1F', sp: '#C42539' }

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
  c.fillStyle = '#fff'
  c.font = '800 60px system-ui, -apple-system, "Segoe UI", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText(glyph, 64, 66)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function Marker({ m, i }: { m: MarkerDef; i: number }) {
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
    <group position={[m.x, 0, m.z]}>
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
  return (
    <group visible={level === 'street'}>
      {MARKERS.map((m, i) => (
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
const pinY = () => MARKER_Y + 0.4 + (Math.max(1, cam.dist / 14) - 1)

export function markerScreen(m: MarkerDef, camera: THREE.Camera, width: number, height: number) {
  return toScreen(new THREE.Vector3(m.x, pinY(), m.z), camera, width, height)
}

/** The marker whose pin or ground ring is within the hit radius of a tap, nearest first. */
export function pickMarker(x: number, y: number, camera: THREE.Camera, width: number, height: number): MarkerDef | null {
  let best: MarkerDef | null = null
  let bestD = Infinity
  for (const m of MARKERS) {
    const top = toScreen(new THREE.Vector3(m.x, pinY(), m.z), camera, width, height)
    const base = toScreen(new THREE.Vector3(m.x, 0.2, m.z), camera, width, height)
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
