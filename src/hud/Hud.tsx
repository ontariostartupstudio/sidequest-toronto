// HTML/CSS overlay. Thumb zones: actions in the bottom corners, mission card as a bottom sheet,
// nothing important at top centre. Everything sits at least 24 px from the screen edges.

import { useEffect, useRef, useState } from 'react'
import { MARKERS } from '../game/level'
import { KIND_COLOR } from '../game/Markers'
import * as THREE from 'three'
import { MARKER_Y } from '../game/Markers'
import { cam, input, perf, player, requests } from '../game/runtime'
import { hintSeen, settings, ui, useStore, type TextSize } from '../game/store'

const KIND_LABEL = { city: 'City mission', nb: 'Neighbour mission', sp: 'Sponsored' } as const

function Joystick() {
  const base = useRef<HTMLDivElement>(null)
  const knob = useRef<HTMLDivElement>(null)
  useEffect(() => {
    input.onJoystickView = (v) => {
      const b = base.current
      const k = knob.current
      if (!b || !k) return
      if (!v) {
        b.style.opacity = '0'
        k.style.opacity = '0'
        return
      }
      b.style.opacity = '1'
      k.style.opacity = '1'
      b.style.transform = `translate(${v.baseX}px, ${v.baseY}px) translate(-50%, -50%)`
      k.style.transform = `translate(${v.knobX}px, ${v.knobY}px) translate(-50%, -50%)`
    }
    return () => {
      input.onJoystickView = undefined
    }
  }, [])
  return (
    <>
      <div ref={base} className="joy-base" aria-hidden="true" />
      <div ref={knob} className="joy-knob" aria-hidden="true" />
    </>
  )
}

/**
 * Edge indicators for markers that are off screen: an arrow pointing the way plus the distance.
 * Tapping one walks there, so a far marker is always one tap away.
 */
/** Lower share of the screen kept free for thumbs (joystick, look-drag). */
export const THUMB_ZONE = 0.42
const PILL_W = 130
const PILL_H = 52

function OffscreenMarkers() {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  useEffect(() => {
    let raf = 0
    const v = new THREE.Vector3()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const camera = cam.camera
      const el = document.getElementById('game')
      if (!camera || !el) return
      const W = el.clientWidth
      const H = el.clientHeight
      const s = ui.get()
      // Keep clear of the top chips, and of the thumb zone: the lower part of the screen is where the
      // joystick and look thumbs rest, so a drag must never start on a pill. Pills live in the upper band.
      const thumbZone = Math.max(H * THUMB_ZONE, 104)
      const box = { l: 24, r: W - 24, t: 92, b: Math.max(92 + 3 * PILL_H, H - Math.max(thumbZone, s.openMarker ? H * 0.45 : 0)) }
      const placed: { btn: HTMLButtonElement; x: number; y: number; side: 'l' | 'r' | 't' | 'b' }[] = []
      for (const m of MARKERS) {
        const btn = refs.current[m.id]
        if (!btn) continue
        v.set(m.x, MARKER_Y, m.z).applyMatrix4(camera.matrixWorldInverse)
        let onScreen = false
        if (v.z < 0) {
          const p = v.clone().applyMatrix4(camera.projectionMatrix)
          onScreen = Math.abs(p.x) <= 0.97 && Math.abs(p.y) <= 0.97
        }
        if (onScreen || s.visited.includes(m.id) || s.settingsOpen) {
          btn.style.display = 'none'
          continue
        }
        // bearing on the ground plane, seen from the camera: ahead = up, behind = down
        const len = Math.hypot(v.x, v.z) || 1
        const ux = v.x / len
        const uy = v.z / len
        const cx = W / 2
        const cy = (box.t + box.b) / 2
        const kx = ux > 0 ? (box.r - PILL_W / 2 - cx) / ux : ux < 0 ? (box.l + PILL_W / 2 - cx) / ux : Infinity
        const ky = uy > 0 ? (box.b - PILL_H / 2 - cy) / uy : uy < 0 ? (box.t + PILL_H / 2 - cy) / uy : Infinity
        const k = Math.min(kx, ky)
        const side = kx <= ky ? (ux > 0 ? 'r' : 'l') : uy > 0 ? 'b' : 't'
        if (side === 'b') {
          // behind the player: the bottom of the band is mid-screen, right where the character stands, so
          // put the pill low on the side it turns towards instead
          const right = ux >= 0
          placed.push({ btn, x: right ? box.r - PILL_W / 2 : box.l + PILL_W / 2, y: box.b - PILL_H / 2, side: right ? 'r' : 'l' })
        } else placed.push({ btn, x: cx + ux * k, y: cy + uy * k, side })
        const dist = Math.round(Math.hypot(m.x - player.pos.x, m.z - player.pos.z))
        btn.style.display = 'flex'
        const arrow = btn.firstElementChild as HTMLElement
        const rot = `rotate(${Math.round((Math.atan2(uy, ux) * 180) / Math.PI / 5) * 5}deg)`
        if (arrow.style.transform !== rot) arrow.style.transform = rot
        const label = btn.lastElementChild as HTMLElement
        const text = `${dist} m`
        if (label.textContent !== text) label.textContent = text
        btn.setAttribute('aria-label', `Walk to ${m.title}, ${dist} metres`)
      }
      // Lay pills out without overlap, all inside the band: try the natural spot, then slide along the
      // pill's own edge, then spill onto the top edge (never down into the thumb zone).
      const done: { x: number; y: number }[] = []
      const free = (x: number, y: number) => done.every((d) => Math.abs(d.x - x) >= PILL_W || Math.abs(d.y - y) >= PILL_H)
      const clampX = (x: number) => Math.min(box.r - PILL_W / 2, Math.max(box.l + PILL_W / 2, x))
      const clampY = (y: number) => Math.min(box.b - PILL_H / 2, Math.max(box.t + PILL_H / 2, y))
      for (const q of placed) {
        const cands: [number, number][] = []
        const x0 = clampX(q.x)
        const y0 = clampY(q.y)
        cands.push([x0, y0])
        for (let n = 1; n <= 6; n++) {
          for (const sgn of [1, -1]) {
            if (q.side === 'l' || q.side === 'r') cands.push([x0, clampY(y0 + sgn * n * PILL_H)])
            else cands.push([clampX(x0 + sgn * n * PILL_W), y0])
          }
        }
        // spill: top edge, starting at the corner on the pill's side and working inwards
        const fromLeft = q.x < W / 2
        for (let n = 0; n <= 6; n++) {
          cands.push([clampX(fromLeft ? box.l + PILL_W / 2 + n * PILL_W : box.r - PILL_W / 2 - n * PILL_W), box.t + PILL_H / 2])
        }
        const hit = cands.find(([x, y]) => free(x, y)) ?? [x0, y0]
        q.x = hit[0]
        q.y = hit[1]
        done.push({ x: q.x, y: q.y })
      }
      for (const q of placed) {
        const pos = `translate(${Math.round(q.x)}px, ${Math.round(q.y)}px) translate(-50%, -50%)`
        if (q.btn.style.transform !== pos) q.btn.style.transform = pos
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <>
      {MARKERS.map((m) => (
        <button
          key={m.id}
          type="button"
          className="edge-marker"
          data-testid={`edge-${m.id}`}
          style={{ display: 'none', ['--k' as string]: KIND_COLOR[m.kind] }}
          ref={(b) => {
            refs.current[m.id] = b
          }}
          onClick={(e) => {
            requests.walkToMarker = m.id
            requests.at = e.timeStamp
          }}
        >
          <i aria-hidden="true" />
          <b>{m.glyph}</b>
          <span />
        </button>
      ))}
    </>
  )
}

function Hint() {
  const s = useStore(ui)
  useEffect(() => {
    if (!s.ready || hintSeen('walk')) return
    const h = setTimeout(() => {
      if (!player.walk && !hintSeen('walk')) ui.set({ hint: 'walk' })
    }, 1500)
    return () => clearTimeout(h)
  }, [s.ready])
  useEffect(() => {
    input.onAnyInput = () => {
      if (ui.get().hint) ui.set({ hint: null })
    }
    return () => {
      input.onAnyInput = undefined
    }
  }, [])
  if (s.hint !== 'walk') return null
  return (
    <div className="hint" role="status">
      <div className="ghost-hand" aria-hidden="true">
        <span className="ripple" />
        <svg viewBox="0 0 48 48" width="48" height="48">
          <path
            d="M18 26V10a3 3 0 0 1 6 0v12l2-1a3 3 0 0 1 3 1l1 1a3 3 0 0 1 4 0l1 1a3 3 0 0 1 4 1v8c0 6-4 11-10 11h-3c-4 0-7-2-9-5l-5-8a3 3 0 0 1 5-3z"
            fill="rgba(255,255,255,.92)"
            stroke="#16202f"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <p>Tap the street to walk</p>
    </div>
  )
}

function MissionSheet() {
  const s = useStore(ui)
  const m = MARKERS.find((q) => q.id === s.openMarker)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (m) btn.current?.focus({ preventScroll: true })
  }, [m])
  if (!m) return null
  return (
    <section className="sheet" data-testid="mission-card" aria-labelledby="sheet-title" role="dialog">
      <div className="grab" aria-hidden="true" />
      <p className="tag" style={{ color: KIND_COLOR[m.kind] }}>
        <span className="dot" style={{ background: KIND_COLOR[m.kind] }} />
        {KIND_LABEL[m.kind]} · test marker
      </p>
      <h2 id="sheet-title">{m.title}</h2>
      <p className="desc">{m.desc}</p>
      {s.arrivedIn != null && (
        <p className="stat" data-testid="arrived-in">
          Walked here in <b>{s.arrivedIn.toFixed(1)} s</b>
        </p>
      )}
      <div className="row">
        <button ref={btn} className="primary" type="button" onClick={() => ui.set({ openMarker: null })}>
          Got it
        </button>
      </div>
    </section>
  )
}

function Toggle({ label, hint, on, onChange }: { label: string; hint?: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" className="toggle" aria-pressed={on} onClick={() => onChange(!on)}>
      <span>
        <b>{label}</b>
        {hint && <small>{hint}</small>}
      </span>
      <i aria-hidden="true" />
    </button>
  )
}

function SettingsSheet() {
  const s = useStore(settings)
  const open = useStore(ui).settingsOpen
  if (!open) return null
  const sizes: [TextSize, string][] = [
    ['s', 'S'],
    ['m', 'M'],
    ['l', 'L'],
  ]
  return (
    <section className="sheet settings" role="dialog" aria-labelledby="settings-title" data-testid="settings">
      <div className="grab" aria-hidden="true" />
      <h2 id="settings-title">Settings</h2>
      <Toggle
        label="Left-handed"
        hint="Joystick on the right, look on the left"
        on={s.leftHanded}
        onChange={(v) => settings.set({ leftHanded: v })}
      />
      <Toggle
        label="Reduce motion"
        hint="Camera only turns when you turn it"
        on={s.reduceMotion}
        onChange={(v) => settings.set({ reduceMotion: v })}
      />
      <Toggle
        label="Joystick"
        hint="Drag on your thumb's side of the screen"
        on={s.joystick}
        onChange={(v) => settings.set({ joystick: v })}
      />
      <Toggle label="Performance" hint="Show fps and input delay" on={s.showPerf} onChange={(v) => settings.set({ showPerf: v })} />
      <div className="seg" role="group" aria-label="Text size">
        <b>Text size</b>
        <span>
          {sizes.map(([k, l]) => (
            <button key={k} type="button" aria-pressed={s.textSize === k} onClick={() => settings.set({ textSize: k })}>
              {l}
            </button>
          ))}
        </span>
      </div>
      <p className="credits">
        Map data © OpenStreetMap contributors (ODbL). Buildings: contains information licensed under the Open
        Government Licence – Toronto (City of Toronto 3D Massing).
      </p>
      <div className="row">
        <button className="primary" type="button" onClick={() => ui.set({ settingsOpen: false })}>
          Done
        </button>
      </div>
    </section>
  )
}

function PerfOverlay() {
  const show = useStore(settings).showPerf
  const [, tick] = useState(0)
  useEffect(() => {
    if (!show) return
    const h = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(h)
  }, [show])
  if (!show) return null
  const lat = perf.latencies
  const avg = lat.length ? Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) : null
  return (
    <div className="perf" data-testid="perf">
      {perf.fps} fps · DPR {perf.dpr} · input→motion {avg == null ? '—' : `${avg} ms`}
    </div>
  )
}

export function Hud() {
  const st = useStore(settings)
  const s = useStore(ui)

  useEffect(() => {
    const px: Record<TextSize, string> = { s: '15px', m: '17px', l: '20px' }
    document.documentElement.style.fontSize = px[st.textSize]
    document.body.classList.toggle('lefty', st.leftHanded)
  }, [st.textSize, st.leftHanded])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape') ui.set({ openMarker: null, settingsOpen: false })
      else if (e.code === 'KeyM' && !(e.target as HTMLElement)?.closest?.('input,textarea')) ui.set({ mapView: !ui.get().mapView })
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  return (
    <div className="hud">
      <Joystick />
      <OffscreenMarkers />
      <div className="chip top-left">
        <b>Queen St W</b>
        <span>{s.ready ? 'Feel prototype' : 'Loading the block…'}</span>
      </div>
      <PerfOverlay />
      <button
        type="button"
        className="round top-right"
        aria-label="Settings"
        onClick={() => ui.set({ settingsOpen: !s.settingsOpen, openMarker: null })}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            fill="currentColor"
            d="M19.4 13a7.5 7.5 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-1.7-1L15 3.5h-4l-.4 2.5a7.4 7.4 0 0 0-1.7 1l-2.4-1-2 3.4L6.6 11a7.5 7.5 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 1.7 1l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 1.7-1l2.4 1 2-3.4zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"
            transform="translate(-1 0)"
          />
        </svg>
      </button>
      {!s.openMarker && !s.settingsOpen && (
        <button
          type="button"
          className="round action map-btn"
          aria-pressed={s.mapView}
          aria-label={s.mapView ? 'Back to street view' : 'Map view'}
          onClick={() => ui.set({ mapView: !s.mapView })}
        >
          {s.mapView ? (
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <circle cx="12" cy="7" r="3" fill="currentColor" />
              <path d="M6 21v-3a6 6 0 0 1 12 0v3z" fill="currentColor" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
              <path d="M3 6l6-2 6 2 6-2v14l-6 2-6-2-6 2z M9 4v14 M15 6v14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
            </svg>
          )}
          <span>{s.mapView ? 'Street' : 'Map'}</span>
        </button>
      )}
      <Hint />
      <MissionSheet />
      <SettingsSheet />
    </div>
  )
}
