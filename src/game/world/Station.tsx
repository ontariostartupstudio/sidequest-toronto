// Line 1: Osgoode's entrances on the street at their real corners, and underground the platform of Osgoode, St
// Andrew, Union or King with trains arriving at each station's real departure times. Plain lettering only (no operator
// logos); Line 1's yellow is its route colour in the open data.

import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { navs } from '../runtime'
import { ui, useStore } from '../store'
import { pathWorld } from '../path'
import { CEILING, OSGOODE, PLATFORM_LEN, stationById, SUBWAY, torontoClock, trainAt, type Station as StationFrame } from '../subway'

const YELLOW = 0xd5c82b // Line 1's route colour (GTFS)

/** Where each entrance stands on the street: its mapped spot, moved onto walkable sidewalk if it's inside a building. */
export const ENTRANCES = SUBWAY.entrances.map((e) => {
  const p = navs.street.walkableAt({ x: e.at[0], z: e.at[1] }) ? { x: e.at[0], z: e.at[1] } : navs.street.nearestWalkable({ x: e.at[0], z: e.at[1] }, 12)
  return { name: e.name, x: p?.x ?? e.at[0], z: p?.z ?? e.at[1] }
})

function textTexture(lines: { text: string; font: string; color: string; y: number }[], w: number, h: number, bg: string) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')!
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  for (const l of lines) {
    g.fillStyle = l.color
    g.font = l.font
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(l.text, w / 2, l.y, w - 20)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

// ---------- on the street ----------
const RAIL = new THREE.MeshStandardMaterial({ color: 0x5b6470, metalness: 0.6, roughness: 0.4 })
const HOLE = new THREE.MeshBasicMaterial({ color: 0x0b0d10 })

function Entrance({ x, z }: { x: number; z: number }) {
  const sign = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: textTexture(
          [
            { text: 'Osgoode', font: 'bold 64px "Helvetica Neue", Arial, sans-serif', color: '#ffffff', y: 52 },
            { text: 'Station · Line 1', font: '30px "Helvetica Neue", Arial, sans-serif', color: '#d5c82b', y: 110 },
          ],
          256,
          140,
          '#1d2329',
        ),
        toneMapped: false,
      }),
    [],
  )
  return (
    <group position={[x, 0, z]} rotation-y={-OSGOODE.heading}>
      {/* the stairwell opening and its railing */}
      <mesh position={[0, 0.03, 0]} rotation-x={-Math.PI / 2} material={HOLE}>
        <planeGeometry args={[3.2, 1.5]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.5, s * 0.8]} material={RAIL}>
          <boxGeometry args={[3.3, 1, 0.05]} />
        </mesh>
      ))}
      <mesh position={[1.65, 0.5, 0]} material={RAIL}>
        <boxGeometry args={[0.05, 1, 1.6]} />
      </mesh>
      {/* the sign post */}
      <mesh position={[-1.9, 1.5, 0]} material={RAIL}>
        <cylinderGeometry args={[0.05, 0.05, 3, 8]} />
      </mesh>
      {[1, -1].map((s) => (
        <mesh key={s} position={[-1.9, 2.75, s * 0.03]} rotation-y={s > 0 ? 0 : Math.PI} material={sign}>
          <planeGeometry args={[1.3, 0.72]} />
        </mesh>
      ))}
      <mesh position={[-1.9, 3.15, 0]}>
        <boxGeometry args={[1.3, 0.08, 0.08]} />
        <meshBasicMaterial color={YELLOW} toneMapped={false} />
      </mesh>
    </group>
  )
}

// ---------- underground ----------
// Station-local frame: +x runs along the platform the way Finch-bound trains go (u), +z to their right (v = -z);
// floor at y 0.
const TERRAZZO = new THREE.MeshStandardMaterial({ color: 0xcfc9bd, roughness: 0.6 })
const TACTILE = new THREE.MeshStandardMaterial({ color: 0xe8c43a, roughness: 0.8 })
const BED = new THREE.MeshStandardMaterial({ color: 0x2a2b2e, roughness: 1 })
const STEEL = new THREE.MeshStandardMaterial({ color: 0x8d949b, metalness: 0.7, roughness: 0.35 })
const CEIL = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.9 })
const LIGHT = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xf4f7ff, emissiveIntensity: 1.2 })
const COLUMN = new THREE.MeshStandardMaterial({ color: 0xe9e3d6, roughness: 0.7 })
const TUNNEL = new THREE.MeshBasicMaterial({ color: 0x07080a, side: THREE.BackSide })
const SEAT = new THREE.MeshStandardMaterial({ color: 0x7a4a2e, roughness: 0.7 })
/** brushed stainless, lit by the platform lights (true metal would reflect nothing down here and read as black) */
const CARBODY = new THREE.MeshStandardMaterial({ color: 0xc9ced4, metalness: 0.15, roughness: 0.45 })

function wallTexture(name: string) {
  // cream tiles with a dark band, the station name repeated along it
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 512
  const g = c.getContext('2d')!
  g.fillStyle = '#e9e2cf'
  g.fillRect(0, 0, 1024, 512)
  g.strokeStyle = 'rgba(0,0,0,0.08)'
  for (let x = 0; x < 1024; x += 32) g.strokeRect(x, 0, 32, 512)
  for (let y = 0; y < 512; y += 32) g.strokeRect(0, y, 1024, 32)
  g.fillStyle = '#2b3a4a'
  g.fillRect(0, 200, 1024, 96)
  g.fillStyle = '#f4f1ea'
  g.font = 'bold 72px "Helvetica Neue", Arial, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(name.toUpperCase(), 512, 250)
  g.fillStyle = '#d5c82b'
  g.fillRect(0, 296, 1024, 10)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

function Train({ st, dir }: { st: StationFrame; dir: 'sb' | 'nb' }) {
  const g = useRef<THREE.Group>(null)
  const doors = useMemo(() => new THREE.MeshStandardMaterial({ color: 0xb8bec5, metalness: 0.5, roughness: 0.4 }), [])
  const geo = useMemo(() => {
    // one car, 23 m: stainless body, dark window band, red stripe, door panels (their own material)
    const body = new THREE.BoxGeometry(22.6, 3.4, 3.1)
    body.translate(11.5, 1.4, 0)
    const windows = new THREE.BoxGeometry(21.5, 0.9, 3.14)
    windows.translate(11.5, 1.9, 0)
    const stripe = new THREE.BoxGeometry(22.6, 0.18, 3.15)
    stripe.translate(11.5, 1.25, 0)
    const door = new THREE.BoxGeometry(1.4, 2.0, 3.16)
    const doorsGeo = [2.9, 8.6, 14.4, 20.1].map((x) => door.clone().translate(x, 0.95, 0))
    return { body, windows, stripe, doors: doorsGeo }
  }, [])
  useFrame(() => {
    const group = g.current
    if (!group) return
    const t = trainAt(dir, subwayClock(), st)
    group.visible = !!t
    if (!t) return
    // the group's origin is the train's front; cars trail behind it
    const sgn = dir === 'sb' ? 1 : -1
    group.position.set(t.u, 0, -st.trackV[dir])
    group.rotation.set(0, sgn > 0 ? Math.PI : 0, 0)
    doors.color.setHex(t.doorsOpen ? 0x1a1d21 : 0xb8bec5)
  })
  return (
    <group ref={g}>
      {Array.from({ length: 6 }, (_, k) => (
        <group key={k} position={[k * 23, 0, 0]}>
          <mesh geometry={geo.body} material={CARBODY} />
          <mesh geometry={geo.windows}>
            <meshStandardMaterial color={0x1d252d} roughness={0.2} metalness={0.4} />
          </mesh>
          <mesh geometry={geo.stripe}>
            <meshStandardMaterial color={0xc8102e} />
          </mesh>
          {geo.doors.map((d, i) => (
            <mesh key={i} geometry={d} material={doors} />
          ))}
        </group>
      ))}
    </group>
  )
}

/** Toronto time, read once a second and run forward smoothly in between. */
const clockBase = { at: -1e9, secs: 0, day: 'weekday' as ReturnType<typeof torontoClock>['day'] }
export function subwayClock() {
  const now = performance.now()
  if (now - clockBase.at > 1000) Object.assign(clockBase, torontoClock(), { at: now })
  return { secs: clockBase.secs + (now - clockBase.at) / 1000, day: clockBase.day }
}

/** Where a station's stairs lead, by platform end: Osgoode's up to Queen St, the others' into the PATH. */
const stationStairs = (st: StationFrame) =>
  st === OSGOODE ? OSGOODE.stairs.map((s) => ({ ...s, label: 'Exit · Queen St W' })) : pathWorld().stationUp[st.id].map((s) => ({ u: s.u, end: s.end, label: 'Up · PATH' }))

function Platform({ st }: { st: StationFrame }) {
  const HALF_BOX_L = st.halfBoxL
  const PLATFORM_HALF_W = st.halfW
  const TRACK_V = st.trackV
  const STAIRS = useMemo(() => stationStairs(st), [st])
  const wall = useMemo(() => {
    const t = wallTexture(st.name)
    t.repeat.set((HALF_BOX_L * 2) / 12, 1)
    return new THREE.MeshStandardMaterial({ map: t, roughness: 0.5 })
  }, [st, HALF_BOX_L])
  const signs = useMemo(
    () =>
      (['sb', 'nb'] as const).map(
        (dir) =>
          new THREE.MeshBasicMaterial({
            map: textTexture(
              [
                { text: st.bound ? `${st.bound[dir]} · to ${SUBWAY.towards[dir]}` : `Trains to ${SUBWAY.towards[dir]}`, font: 'bold 40px "Helvetica Neue", Arial, sans-serif', color: '#ffffff', y: 40 },
                { text: `via ${st.next[dir].slice(0, 2).join(', ')}`, font: '28px "Helvetica Neue", Arial, sans-serif', color: '#d5c82b', y: 92 },
              ],
              512,
              128,
              '#1d2329',
            ),
            toneMapped: false,
          }),
      ),
    [st],
  )
  const exitSign = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: textTexture([{ text: STAIRS[0]?.label ?? 'Exit', font: 'bold 44px "Helvetica Neue", Arial, sans-serif', color: '#ffffff', y: 50 }], 512, 100, '#2a6f3f'),
        toneMapped: false,
      }),
    [STAIRS],
  )
  const L = PLATFORM_LEN
  const W = PLATFORM_HALF_W
  const BL = HALF_BOX_L * 2
  const BW = st.halfBoxW
  const trackZ = (dir: 'sb' | 'nb') => -TRACK_V[dir]
  /** Whether something `half` metres long, centred at x along the platform, would stand on a stairway. */
  const onStairs = (x: number, half: number) =>
    STAIRS.some((s) => x + half > Math.min(s.u - s.end * 0.6, s.u + s.end * 4.6) && x - half < Math.max(s.u - s.end * 0.6, s.u + s.end * 4.6))
  return (
    <group>
      {/* platform, tactile edges */}
      <mesh position={[0, -0.5, 0]} material={TERRAZZO} receiveShadow>
        <boxGeometry args={[L, 1, W * 2]} />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.01, s * (W - 0.3)]} material={TACTILE}>
          <boxGeometry args={[L, 0.02, 0.6]} />
        </mesh>
      ))}
      {/* track beds and rails, out into the tunnels */}
      {(['sb', 'nb'] as const).map((dir) => (
        <group key={dir} position={[0, 0, trackZ(dir)]}>
          <mesh position={[0, -1.25, 0]} material={BED}>
            <boxGeometry args={[BL + 120, 0.2, 4.6]} />
          </mesh>
          {[-0.72, 0.72].map((r) => (
            <mesh key={r} position={[0, -1.08, r]} material={STEEL}>
              <boxGeometry args={[BL + 120, 0.15, 0.08]} />
            </mesh>
          ))}
        </group>
      ))}
      {/* walls with the station name, ceiling and its light strips */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, CEILING / 2 - 1, s * BW]} rotation-y={s > 0 ? Math.PI : 0} material={wall}>
          <planeGeometry args={[BL, CEILING + 2]} />
        </mesh>
      ))}
      <mesh position={[0, CEILING, 0]} rotation-x={Math.PI / 2} material={CEIL}>
        <planeGeometry args={[BL, BW * 2]} />
      </mesh>
      {Array.from({ length: Math.floor(L / 7) }, (_, i) => -L / 2 + 3.5 + i * 7).map((x) =>
        [-W + 1, W - 1].map((z) => (
          <mesh key={`${x}:${z}`} position={[x, CEILING - 0.05, z]} material={LIGHT}>
            <boxGeometry args={[5, 0.06, 0.25]} />
          </mesh>
        )),
      )}
      {/* columns down the middle of the island, benches between them, none where a stairway is (Union's comes up
          mid-platform) */}
      {Array.from({ length: Math.floor(L / 10) - 1 }, (_, i) => -L / 2 + 10 + i * 10).map((x) => (
        <group key={x}>
          {!onStairs(x, 0.3) && (
            <mesh position={[x, CEILING / 2, 0]} material={COLUMN}>
              <boxGeometry args={[0.6, CEILING, 0.6]} />
            </mesh>
          )}
          {Math.abs(x) < L / 2 - 15 && x % 20 === 0 && !onStairs(x + 5, 1) && (
            <mesh position={[x + 5, 0.45, 0]} material={SEAT}>
              <boxGeometry args={[2, 0.08, 0.5]} />
            </mesh>
          )}
        </group>
      ))}
      {/* the stairs up at each end, under an exit sign */}
      {STAIRS.map((st) => {
        const out = st.end
        return (
          <group key={st.end} position={[st.u, 0, 0]}>
            {Array.from({ length: 14 }, (_, k) => (
              <mesh key={k} position={[out * (k * 0.3 + 0.15), k * 0.3 + 0.15, 0]} material={TERRAZZO}>
                <boxGeometry args={[0.3, 0.3, 2.6]} />
              </mesh>
            ))}
            {[-1.35, 1.35].map((z) => (
              <mesh key={z} position={[out * 2.1, 1.2, z]} material={STEEL}>
                <boxGeometry args={[4.4, 0.06, 0.06]} />
              </mesh>
            ))}
            <mesh position={[-out * 0.4, 3.4, 0]} rotation-y={out > 0 ? -Math.PI / 2 : Math.PI / 2} material={exitSign}>
              <planeGeometry args={[2.4, 0.47]} />
            </mesh>
          </group>
        )
      })}
      {/* which way each track goes, hung over each edge */}
      {(['sb', 'nb'] as const).map((dir, i) =>
        [-L / 4, L / 4].map((x) => (
          <mesh key={`${dir}${x}`} position={[x, 3.3, trackZ(dir) * 0.55]} rotation-y={i === 0 ? Math.PI : 0} material={signs[i]}>
            <planeGeometry args={[2.6, 0.65]} />
          </mesh>
        )),
      )}
      {/* end walls around the tunnel mouths, and the dark tunnels beyond */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[s * HALF_BOX_L, CEILING / 2, 0]} rotation-y={s > 0 ? -Math.PI / 2 : Math.PI / 2} material={wall}>
            <planeGeometry args={[W * 2, CEILING]} />
          </mesh>
          <mesh position={[s * (HALF_BOX_L + 40), CEILING / 2 - 1, 0]} material={TUNNEL}>
            <boxGeometry args={[80, CEILING + 2, BW * 2]} />
          </mesh>
        </group>
      ))}
      <Train st={st} dir="sb" />
      <Train st={st} dir="nb" />
    </group>
  )
}

export function Station() {
  const s = useStore(ui)
  const st = stationById(s.level)
  const [cx, cz] = st ? st.at(0, 0) : [0, 0]
  return (
    <group>
      {ENTRANCES.map((e, i) => (
        <Entrance key={i} x={e.x} z={e.z} />
      ))}
      {st && (
        <group position={[cx, st.y, cz]} rotation-y={-st.heading}>
          <Platform key={st.name} st={st} />
        </group>
      )}
    </group>
  )
}
