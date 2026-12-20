// HTML/CSS overlay. Thumb zones: actions in the bottom corners, mission card as a bottom sheet,
// nothing important at top centre. Everything sits at least 24 px from the screen edges.

import { useEffect, useMemo, useRef, useState } from 'react'
import { PLACES, streetNameAt } from '../game/level'
import { levelOf, type MissionState, liveMarkers, mission, missionById, MISSIONS, pickUp, progress, rewardOf, scrapeAt, setHolding, startMission, stopMission, stopsOf, targetOf, thanksOf, tossCrumbs, tossTreat } from '../game/missions'
import { CALM_SECONDS, CAT_WORDS } from '../game/chores'
import { HEAT_WORDS, nextStop } from '../game/errand'
import { lastSpot, RACCOON, type ChaseDef } from '../game/chases'
import { showWay } from '../game/guideWay'
import { CHARACTER_ZONE, THUMB_ZONE } from './layout'
import { KIND_COLOR } from '../game/Markers'
import * as THREE from 'three'
import { MARKER_Y } from '../game/Markers'
import { cam, input, perf, player, requests, type Level } from '../game/runtime'
import { doAction, goToPlace, pathPlaces, setBoost } from '../game/rides'
import { hintSeen, markHintSeen, settings, ui, useStore, type SkyPick, type TextSize } from '../game/store'
import { clockLabel, gameNow, onClockSet, pickSky, skyPick } from '../game/timeOfDay'
import { CREDIT, LICENCE_URL, pickWeather, weather, weatherLabel, weatherPick, windLabel } from '../game/weather'
import { tileState } from '../game/world/tiles'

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
const PILL_W = 130
/** Edge pills for at most this many markers: the nearest. */
export const MAX_PILLS = 6
const PILL_H = 52
const SIDE_L = 0
const SIDE_R = 1
const SIDE_T = 2
const SIDE_B = 3

function OffscreenMarkersOnStreet() {
  const { level } = useStore(ui)
  return level === 'street' ? <OffscreenMarkers /> : null
}

function OffscreenMarkers() {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})
  useEffect(() => {
    let raf = 0
    // which missions are out changes with the clock and the weather: checked once a second, not every frame
    let live = liveMarkers()
    let liveAt = -1
    const v = new THREE.Vector3()
    const p = new THREE.Vector3()
    // per-frame layout state, allocated once (this runs every frame on low-end phones)
    const n = MISSIONS.length
    const slotBtn: (HTMLButtonElement | null)[] = new Array(n).fill(null)
    const slotX = new Float64Array(n)
    const slotY = new Float64Array(n)
    const slotSide = new Uint8Array(n)
    const doneX = new Float64Array(n)
    const doneY = new Float64Array(n)
    let placedCount = 0
    let doneCount = 0
    const box = { l: 0, r: 0, t: 0, b: 0 }
    const charZone = { x0: 0, x1: 0, y0: 0, y1: 0 }
    const clampX = (x: number) => Math.min(box.r - PILL_W / 2, Math.max(box.l + PILL_W / 2, x))
    const clampY = (y: number) => Math.min(box.b - PILL_H / 2, Math.max(box.t + PILL_H / 2, y))
    /** A pill centred at x/y overlaps no placed pill and not the character. */
    const free = (x: number, y: number) => {
      if (x + PILL_W / 2 > charZone.x0 && x - PILL_W / 2 < charZone.x1 && y + PILL_H / 2 > charZone.y0 && y - PILL_H / 2 < charZone.y1)
        return false
      for (let i = 0; i < doneCount; i++) if (Math.abs(doneX[i] - x) < PILL_W && Math.abs(doneY[i] - y) < PILL_H) return false
      return true
    }
    /** The best free spot so far for a crowded pill (nearestFree keeps it). */
    const spare = { d: Infinity, x: 0, y: 0 }
    const nearestFree = (x: number, y: number, x0: number, y0: number) => {
      const d = Math.hypot(x - x0, y - y0)
      if (d < spare.d && free(x, y)) {
        spare.d = d
        spare.x = x
        spare.y = y
      }
    }
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const camera = cam.camera
      const el = document.getElementById('game')
      if (!camera || !el) return
      const W = el.clientWidth
      const H = el.clientHeight
      const s = ui.get()
      // Keep clear of the top chips, of the character, and of the thumb zone: the lower part of the screen is
      // where the joystick and look thumbs rest, so a drag must never start on a pill.
      const floor = H - Math.max(H * THUMB_ZONE, 104, s.openMarker ? H * 0.45 : 0)
      box.l = 24
      box.r = W - 24
      box.t = 92
      box.b = Math.max(box.t + 2 * PILL_H, floor)
      charZone.x0 = W / 2 - CHARACTER_ZONE.halfWidth
      charZone.x1 = W / 2 + CHARACTER_ZONE.halfWidth
      charZone.y0 = H * CHARACTER_ZONE.top
      charZone.y1 = H * CHARACTER_ZONE.bottom
      placedCount = 0
      // no pills while a mission is on (the objective line says where to go), for missions done today or not out now,
      // or for ones down in the PATH
      const playing = mission.get().stage !== null
      // (straight after one ends too, so the one just done is gone the moment its card closes)
      if (playing) liveAt = -1
      // (no pills at all while one's on, so nothing to work out)
      if (!playing && (liveAt < 0 || performance.now() - liveAt > 1000)) {
        // only the nearest few on the street get a pill: with thirty missions out at rush hour, a pill for every one
        // buries the view (the rest are still pins in the world, and on the map)
        live = liveMarkers()
          .filter((m) => levelOf(m) === 'street')
          .map((m) => ({ m, d: Math.hypot(m.x - player.pos.x, m.z - player.pos.z) }))
          .sort((a, b) => a.d - b.d)
          .slice(0, MAX_PILLS)
          .map((e) => e.m)
        liveAt = performance.now()
      }
      for (const m of MISSIONS) {
        const btn = refs.current[m.id]
        if (!btn) continue
        v.set(m.x, MARKER_Y, m.z).applyMatrix4(camera.matrixWorldInverse)
        let onScreen = false
        if (v.z < 0) {
          p.copy(v).applyMatrix4(camera.projectionMatrix)
          onScreen = Math.abs(p.x) <= 0.97 && Math.abs(p.y) <= 0.97
        }
        const here = Math.hypot(m.x - player.pos.x, m.z - player.pos.z) < 4
        if (onScreen || here || playing || !live.includes(m) || levelOf(m) !== 'street' || s.settingsOpen || s.openMarker) {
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
        slotBtn[placedCount] = btn
        slotX[placedCount] = cx + ux * k
        slotY[placedCount] = cy + uy * k
        slotSide[placedCount] = kx <= ky ? (ux > 0 ? SIDE_R : SIDE_L) : uy > 0 ? SIDE_B : SIDE_T
        placedCount++
        const dist = Math.round(Math.hypot(m.x - player.pos.x, m.z - player.pos.z))
        btn.style.display = 'flex'
        const arrow = btn.firstElementChild as HTMLElement
        const rot = `rotate(${Math.round((Math.atan2(uy, ux) * 180) / Math.PI / 5) * 5}deg)`
        if (arrow.style.transform !== rot) arrow.style.transform = rot
        const label = btn.lastElementChild as HTMLElement
        const text = `${dist} m`
        if (label.textContent !== text) label.textContent = text
        const aria = `Walk to ${m.title}, ${dist} metres`
        if (btn.getAttribute('aria-label') !== aria) btn.setAttribute('aria-label', aria)
      }
      // Lay pills out inside the band without overlapping each other or the character: try the natural spot,
      // then slide along the pill's own edge, then spill onto the top edge, then take the nearest free spot on any
      // edge (never into the thumb zone).
      doneCount = 0
      for (let i = 0; i < placedCount; i++) {
        const x0 = clampX(slotX[i])
        const y0 = clampY(slotY[i])
        const vertical = slotSide[i] === SIDE_L || slotSide[i] === SIDE_R
        let hx = x0
        let hy = y0
        let found = free(x0, y0)
        for (let step = 1; !found && step <= 6; step++) {
          for (let sgn = 1; sgn >= -1 && !found; sgn -= 2) {
            const x = vertical ? x0 : clampX(x0 + sgn * step * PILL_W)
            const y = vertical ? clampY(y0 + sgn * step * PILL_H) : y0
            if (free(x, y)) {
              hx = x
              hy = y
              found = true
            }
          }
        }
        const fromLeft = slotX[i] < W / 2
        for (let step = 0; !found && step <= 6; step++) {
          const x = clampX(fromLeft ? box.l + PILL_W / 2 + step * PILL_W : box.r - PILL_W / 2 - step * PILL_W)
          const y = box.t + PILL_H / 2
          if (free(x, y)) {
            hx = x
            hy = y
            found = true
          }
        }
        // still crowded: any free spot on the left, right or top edge, the nearest to the natural one
        if (!found) {
          spare.d = Infinity
          spare.x = hx
          spare.y = hy
          for (let y = box.t + PILL_H / 2; y <= box.b - PILL_H / 2; y += PILL_H / 2) {
            nearestFree(box.l + PILL_W / 2, y, x0, y0)
            nearestFree(box.r - PILL_W / 2, y, x0, y0)
          }
          for (let x = box.l + PILL_W / 2; x <= box.r - PILL_W / 2; x += PILL_W / 2) nearestFree(x, box.t + PILL_H / 2, x0, y0)
          hx = spare.x
          hy = spare.y
        }
        slotX[i] = hx
        slotY[i] = hy
        doneX[doneCount] = hx
        doneY[doneCount] = hy
        doneCount++
      }
      for (let i = 0; i < placedCount; i++) {
        const btn = slotBtn[i]!
        const pos = `translate(${Math.round(slotX[i])}px, ${Math.round(slotY[i])}px) translate(-50%, -50%)`
        if (btn.style.transform !== pos) btn.style.transform = pos
      }
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [])
  return (
    <>
      {MISSIONS.map((m) => (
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
          <b>{m.glyph === 'raccoon' ? <RaccoonFace /> : m.glyph}</b>
          <span />
        </button>
      ))}
    </>
  )
}

/**
 * The pointer to what you're after (the animal in a chase, the cat or toque up high) when it's off screen: an edge
 * pill with an arrow and the distance, like a marker's. Tapping it walks you there. On screen, the arrow over it
 * (world/Beacon.tsx) does the job.
 */
function TargetPill() {
  const btn = useRef<HTMLButtonElement | null>(null)
  const s = useStore(mission)
  const { level } = useStore(ui)
  const on = level === 'street' && (s.stage === 'chase' || s.stage === 'hold' || s.stage === 'coax')
  useEffect(() => {
    if (!on) return
    let raf = 0
    const v = new THREE.Vector3()
    const p = new THREE.Vector3()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const b = btn.current
      const camera = cam.camera
      const el = document.getElementById('game')
      const t = targetOf()
      if (!b || !camera || !el) return
      if (!t || ui.get().settingsOpen) {
        b.style.display = 'none'
        return
      }
      const W = el.clientWidth
      const H = el.clientHeight
      v.set(t.x, t.y + 0.4, t.z).applyMatrix4(camera.matrixWorldInverse)
      let onScreen = false
      if (v.z < 0) {
        p.copy(v).applyMatrix4(camera.projectionMatrix)
        onScreen = Math.abs(p.x) <= 0.92 && Math.abs(p.y) <= 0.92
      }
      if (onScreen) {
        b.style.display = 'none'
        return
      }
      // the markers' band, but starting below the mission's objective line (however many lines it wraps to), and
      // above the thumb zone
      const l = 24
      const r = W - 24
      const obj = document.querySelector('[data-testid="objective"]')
      const top = Math.max(92, obj ? obj.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 8 : 92)
      const bottom = Math.max(top + 2 * PILL_H, H - Math.max(H * THUMB_ZONE, 104))
      const len = Math.hypot(v.x, v.z) || 1
      const ux = v.x / len
      const uy = v.z / len
      const cx = W / 2
      const cy = (top + bottom) / 2
      const kx = ux > 0 ? (r - PILL_W / 2 - cx) / ux : ux < 0 ? (l + PILL_W / 2 - cx) / ux : Infinity
      const ky = uy > 0 ? (bottom - PILL_H / 2 - cy) / uy : uy < 0 ? (top + PILL_H / 2 - cy) / uy : Infinity
      const k = Math.min(kx, ky)
      let x = Math.min(r - PILL_W / 2, Math.max(l + PILL_W / 2, cx + ux * k))
      const y = Math.min(bottom - PILL_H / 2, Math.max(top + PILL_H / 2, cy + uy * k))
      // never over the character: slide it aside
      if (Math.abs(x - cx) < CHARACTER_ZONE.halfWidth + PILL_W / 2 && y + PILL_H / 2 > H * CHARACTER_ZONE.top && y - PILL_H / 2 < H * CHARACTER_ZONE.bottom)
        x = cx + (ux >= 0 ? 1 : -1) * (CHARACTER_ZONE.halfWidth + PILL_W / 2 + 4)
      b.style.display = 'flex'
      const pos = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -50%)`
      if (b.style.transform !== pos) b.style.transform = pos
      const arrow = b.firstElementChild as HTMLElement
      const rot = `rotate(${Math.round((Math.atan2(uy, ux) * 180) / Math.PI / 5) * 5}deg)`
      if (arrow.style.transform !== rot) arrow.style.transform = rot
      const dist = Math.round(Math.hypot(t.x - player.pos.x, t.z - player.pos.z))
      const label = b.lastElementChild as HTMLElement
      const text = `${dist} m`
      if (label.textContent !== text) label.textContent = text
      const aria = `Walk towards ${t.what}, ${dist} metres`
      if (b.getAttribute('aria-label') !== aria) b.setAttribute('aria-label', aria)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [on])
  if (!on) return null
  const m = missionById(s.id)
  return (
    <button
      type="button"
      className="edge-marker target-pill"
      data-testid="target-pill"
      style={{ display: 'none', ['--k' as string]: '#ffb020' }}
      ref={btn}
      onClick={() => {
        // up high, the place to stand is on the sidewalk below; an animal, wherever it is now
        const t = targetOf()
        const to = m?.cat ? m.cat.stand : t
        if (to) requests.walkTo = { x: to.x, z: to.z }
      }}
    >
      <i aria-hidden="true" />
      <b>{m?.chase?.animal === 'raccoon' ? <RaccoonFace /> : '!'}</b>
      <span />
    </button>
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
      <p>{s.level === 'street' ? 'Tap the street to walk' : 'Tap the floor to walk'}</p>
    </div>
  )
}

/** The mission card: who posted it, what to do, how long, the reward, one button. */
function MissionSheet() {
  const s = useStore(ui)
  const m = missionById(s.openMarker)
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
        {KIND_LABEL[m.kind]} · {m.poster}
      </p>
      <h2 id="sheet-title">{m.title}</h2>
      <p className="desc">{m.desc}</p>
      <p className="meta">
        <span>
          {m.place} · about {m.minutes} min
        </span>
        <b>+{m.reward} Thanks</b>
      </p>
      {s.arrivedIn != null && (
        <p className="stat" data-testid="arrived-in">
          Walked here in <b>{s.arrivedIn.toFixed(1)} s</b>
        </p>
      )}
      <div className="row">
        <button
          ref={btn}
          className="primary"
          type="button"
          data-testid="mission-start"
          onClick={() => {
            ui.set({ openMarker: null })
            startMission(m.id, { level: player.level, x: player.pos.x, z: player.pos.z })
            // returning a bike: it's handed to you
            if (m.ride) doAction('bike')
          }}
        >
          {m.verb}
        </button>
      </div>
      <button className="link" type="button" onClick={() => ui.set({ openMarker: null })}>
        Not now
      </button>
    </section>
  )
}

/** While a mission is on: one line under the place chip says what to do next, with a way out. */
function ObjectiveLine() {
  const s = useStore(mission)
  const m = missionById(s.id)
  if (!m || !objectiveShowing(s)) return null
  const g = m.guide
  const d = m.delivery
  const f = m.find
  const text = g
    ? s.late
      ? `${g.to.label} · missed it, keep going`
      : g.to.label
    : s.stage === 'ride'
      ? m.ride!.label
      : s.stage === 'coax'
        ? s.treats >= m.cat!.steps.length - 1
          ? (m.cat!.words ?? CAT_WORDS).done
          : `${s.near ? (m.cat!.words ?? CAT_WORDS).near : (m.cat!.words ?? CAT_WORDS).far} · ${s.treats} of ${m.cat!.steps.length - 1}`
        : s.stage === 'scrape'
          ? s.near
            ? `Drag across the snow · ${Math.round(s.clear * 100)} % clear${s.late ? ' · the plow came, keep going' : ''}`
            : 'The westbound stop at Augusta'
          : s.stage === 'feed'
            ? s.near
              ? `Keep the bench clear · ${s.calm} of ${CALM_SECONDS} s`
              : 'The bench by the pool'
    : s.stage === 'find'
      ? f!.label
      : s.stage === 'deliver'
        ? s.late
          ? `${d ? d.label : f!.back} · gone cold, keep going`
          : d
            ? d.label
            : f!.back
        : chaseLine(m.chase ?? RACCOON, s)
  const seconds = g?.seconds ?? d?.seconds ?? m.shovel?.seconds
  /** "Which way?": to where they're going, or the nearest person still waiting (not to a lost thing: that's the game) */
  const way = () => {
    const p = { level: player.level, x: player.pos.x, z: player.pos.z }
    const to = g ? g.to : m.ride ? { level: 'street' as const, ...m.ride.free } : nextStop(stopsOf(m), p)
    const words = to ? showWay(to, g?.way ?? d?.way ?? m.ride?.way ?? f!.way) : null
    if (words) ui.set({ toast: words })
  }
  const wayButton = (
    <button type="button" className="way" data-testid="which-way" style={{ ['--k' as string]: KIND_COLOR[m.kind] }} onClick={way}>
      Which way?
    </button>
  )
  return (
    <>
      <div className="objective" role="status" data-testid="objective" style={{ ['--k' as string]: KIND_COLOR[m.kind] }}>
        {seconds && s.left !== null && <TimeLeft left={s.left} of={seconds} />}
        <span>
          <i>{m.title}</i>
          <b>{text}</b>
        </span>
        <button type="button" aria-label={`Stop ${m.title}`} onClick={() => stopMission()}>
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </button>
      </div>
      {g && (
        <div className="guide-row">
          <FollowChip />
          {wayButton}
        </div>
      )}
      {s.stage === 'deliver' && (
        <div className="guide-row">
          <CarryChip />
          {wayButton}
        </div>
      )}
      {s.stage === 'find' && <HeatMeter />}
      {s.stage === 'ride' && <div className="guide-row">{wayButton}</div>}
    </>
  )
}

/** The cat: flick up from the pad towards her to toss a treat; a toss that goes wide says which way. */
function FlickPad() {
  const s = useStore(mission)
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  if (s.stage !== 'coax' || !s.near) return null
  const m = missionById(s.id)!.cat!
  if (s.treats >= m.steps.length - 1) return null
  const catOnScreen = () => {
    const at = m.steps[s.treats]
    const camera = cam.camera
    const el = document.getElementById('game')
    if (!camera || !el) return null
    const v = new THREE.Vector3(at.x, at.y + 0.2, at.z).project(camera)
    const r = el.getBoundingClientRect()
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height }
  }
  return (
    <div className="flick-pad">
      <div
        className="flick"
        data-testid="flick"
        role="button"
        aria-label={(m.words ?? CAT_WORDS).aria}
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = { x: e.clientX, y: e.clientY, t: performance.now() }
        }}
        onPointerUp={(e) => {
          const a = start.current
          start.current = null
          const cat = catOnScreen()
          if (!a || !cat) return
          tossTreat({ dx: e.clientX - a.x, dy: e.clientY - a.y, ms: performance.now() - a.t }, { dx: cat.x - a.x, dy: cat.y - a.y })
        }}
        onKeyDown={(e) => {
          // keyboard: a straight toss at her
          if (e.key !== 't' && e.key !== 'T' && e.key !== 'Enter') return
          const cat = catOnScreen()
          const el = e.currentTarget.getBoundingClientRect()
          if (!cat) return
          const a = { x: el.left + el.width / 2, y: el.top + el.height / 2 }
          const k = 120 / Math.max(1, Math.hypot(cat.x - a.x, cat.y - a.y))
          tossTreat({ dx: (cat.x - a.x) * k, dy: (cat.y - a.y) * k, ms: 200 }, { dx: cat.x - a.x, dy: cat.y - a.y })
        }}
      >
        <span aria-hidden="true">↑</span>
      </div>
      <p>
        <b>{s.wide === 'short' ? 'Flick harder' : s.wide ? `A little to the ${s.wide === 'left' ? 'right' : 'left'}` : (m.words ?? CAT_WORDS).aim}</b>
        <span>{(m.words ?? CAT_WORDS).sub}</span>
      </p>
    </div>
  )
}

/** The pigeons: flick from the pad to toss crumbs that way (up the screen is straight ahead); further for a longer flick. */
function CrumbPad() {
  const s = useStore(mission)
  const start = useRef<{ x: number; y: number; t: number } | null>(null)
  if (s.stage !== 'feed' || !s.near) return null
  const toss = (dx: number, dy: number, ms: number) => tossCrumbs({ dx, dy, ms }, cam.yaw, { x: player.pos.x, z: player.pos.z })
  return (
    <div className="flick-pad">
      <div
        className="flick"
        data-testid="crumbs"
        role="button"
        aria-label="Toss crumbs ahead (or press T; arrow keys aim left and right)"
        tabIndex={0}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          start.current = { x: e.clientX, y: e.clientY, t: performance.now() }
        }}
        onPointerUp={(e) => {
          const a = start.current
          start.current = null
          if (a) toss(e.clientX - a.x, e.clientY - a.y, performance.now() - a.t)
        }}
        onKeyDown={(e) => {
          // keyboard: a long toss straight ahead, or off to either side
          const side = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : e.key === 't' || e.key === 'T' || e.key === 'Enter' ? 0 : null
          if (side === null) return
          // (not a walk: the arrows move you everywhere else)
          e.preventDefault()
          e.stopPropagation()
          toss(side * 90, -110, 200)
        }}
      >
        <span aria-hidden="true">↑</span>
      </div>
      <p>
        <b>{s.wide === 'short' ? 'Flick harder' : s.wide === 'pool' ? 'Splash! Not in the pool' : s.wide === 'far' ? "Too far: they didn't see that" : 'Flick crumbs away from the bench'}</b>
        <span>the flock goes for crumbs it can see; keep the bench clear {CALM_SECONDS} seconds</span>
      </p>
    </div>
  )
}

/** The shovel: drag across the snow on screen to scrape it off (while you're at the stop). */
function ScrapeLayer() {
  const s = useStore(mission)
  const down = useRef(false)
  /** where the last sample of this drag hit the ground: the blade scrapes the whole way from there */
  const last = useRef<{ x: number; z: number } | null>(null)
  if (s.stage !== 'scrape' || !s.near) return null
  const at = (x: number, y: number) => {
    const camera = cam.camera
    const el = document.getElementById('game')
    if (!camera || !el) return
    const r = el.getBoundingClientRect()
    const ndc = new THREE.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1)
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, camera)
    const hit = new THREE.Vector3()
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit)) return
    // a quick swipe reports the finger only every few dozen pixels: scrape every quarter metre along the way
    const from = last.current ?? { x: hit.x, z: hit.z }
    const n = Math.max(1, Math.ceil(Math.hypot(hit.x - from.x, hit.z - from.z) / 0.25))
    for (let i = 1; i <= n; i++) scrapeAt({ x: from.x + ((hit.x - from.x) * i) / n, z: from.z + ((hit.z - from.z) * i) / n })
    last.current = { x: hit.x, z: hit.z }
  }
  return (
    <div
      className="scrape-layer"
      data-testid="scrape"
      aria-label="Drag across the snow to scrape it"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        down.current = true
        last.current = null
        at(e.clientX, e.clientY)
      }}
      onPointerMove={(e) => down.current && at(e.clientX, e.clientY)}
      onPointerUp={() => (down.current = false)}
      onPointerCancel={() => (down.current = false)}
    />
  )
}

/** Delivery: what you're carrying, and for several stops, how many are still waiting. */
function CarryChip() {
  const s = useStore(mission)
  const m = missionById(s.id)
  const color = (m?.delivery ?? m?.find)?.color ?? 0
  const left = s.of - s.handed
  return (
    <div className="chip follow" data-testid="carrying">
      <span className="dot" style={{ background: `#${color.toString(16).padStart(6, '0')}` }} aria-hidden="true" />
      {/* one line of text, so a narrow chip wraps it as words */}
      <span data-testid="carry-count">{s.of > 1 ? `${left} of ${s.of} to hand out · ${s.carrying}` : `Carrying · ${s.carrying}`}</span>
    </div>
  )
}

/** On the other PATH floor from the lost thing (the meter reads through the floors; picking up doesn't). */
const floorOff = (at: { level: string }) => at.level !== player.level

/** Find it: the warmer/colder meter, its clue, and once it's within reach, a button to pick it up. */
function HeatMeter() {
  const s = useStore(mission)
  const m = missionById(s.id)
  if (!m?.find || s.heat === null) return null
  const f = m.find
  return (
    <>
      <div className="heat" data-testid="heat" style={{ ['--h' as string]: s.heat }}>
        <b role="status">{HEAT_WORDS[s.heat]}</b>
        <span className="bars" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <i key={i} className={i <= s.heat! ? 'on' : ''} />
          ))}
        </span>
        <small>{s.heat === 4 && !s.near && floorOff(f.at) ? "It's right here, on the PATH's other floor" : f.hint}</small>
      </div>
      {s.near && (
        <button
          type="button"
          className="pick"
          data-testid="pick-up"
          onClick={() => pickUp({ level: player.level, x: player.pos.x, z: player.pos.z })}
        >
          Pick up {f.item}
        </button>
      )}
    </>
  )
}

/** The chase's objective line, by animal. */
function chaseLine(c: ChaseDef, s: MissionState): string {
  const away = Number.isFinite(s.ahead) ? `${s.ahead} m` : 'up on the street'
  if (c.comeBack) {
    if (s.stage === 'hold') return s.holding ? `It's coming ${c.animal === 'goose' ? 'over' : 'back'} · ${away} · hold still` : 'Stop here, crouch and hold still'
    if (c.animal === 'goose') return s.running ? `Waddling off, honking · ${away} ahead` : `Hissing at traffic · ${away} · stop close by`
    return s.running ? `It thinks it's a game · ${away} ahead` : `Sniffing about · ${away} · stop close by`
  }
  if (s.stage === 'hold') return s.startled ? 'Too soon! Hold still' : c.animal === 'squirrel' ? 'Up the tree! Hold still under it' : 'Cornered! Hold still'
  if (s.running) return `It's running · ${Number.isFinite(s.ahead) ? `${s.ahead} m ahead` : 'up on the street'}`
  return `${c.animal === 'squirrel' ? 'At a tree' : 'Hiding'} · ${away} · spot ${s.spot} of ${lastSpot(c)}`
}

/** A timed one: the seconds left, as a ring that empties. */
function TimeLeft({ left, of }: { left: number; of: number }) {
  const r = 17
  const c = 2 * Math.PI * r
  const label = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  return (
    <div className={left === 0 ? 'countdown out' : 'countdown'} role="timer" aria-live="off" aria-label={`${label} left`} data-testid="countdown">
      <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
        <circle cx="20" cy="20" r={r} fill="none" stroke="#f1e2c8" strokeWidth="4" />
        <circle
          cx="20"
          cy="20"
          r={r}
          fill="none"
          stroke="var(--amber)"
          strokeWidth="4"
          strokeDasharray={`${(c * left) / of} ${c}`}
          transform="rotate(-90 20 20)"
        />
      </svg>
      <b>{label}</b>
    </div>
  )
}

/** Show the way: how far behind the person walking with you is, and when they've stopped to wait. */
function FollowChip() {
  const s = useStore(mission)
  const m = missionById(s.id)
  if (!m?.guide || s.stage !== 'guide') return null
  const who = cap(m.guide.who)
  // what's said aloud changes only when they stop or call out; the metres are for the eye
  const [said, metres] =
    s.follow === 'waiting'
      ? s.why === 'dry'
        ? [`Not out in this! ${who} is waiting under cover`, '']
        : Number.isFinite(s.gap)
          ? [`${who} is waiting`, ` · ${s.gap} m back`]
          : [`${who} is waiting where you left them`, '']
      : s.follow === 'behind'
        ? ['Wait up!', ` · ${s.gap} m behind`]
        : ['With you', '']
  return (
    <div className={s.follow === 'near' ? 'chip follow' : 'chip follow far'} data-testid="follow">
      <span className="dot" aria-hidden="true" />
      <span role="status">{said}</span>
      <span aria-hidden="true">{metres}</span>
    </div>
  )
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** Cornered (or, for the dog, crouched): hold a thumb down (or Space) until it's done. Letting go too soon starts it again. */
function HoldPad() {
  const s = useStore(mission)
  const words = (missionById(s.id)?.chase ?? RACCOON).hold
  const first = useRef(!hintSeen('hold'))
  useEffect(() => {
    if (s.stage !== 'hold') return
    const kd = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) {
        e.preventDefault()
        setHolding(true)
      }
    }
    const ku = (e: KeyboardEvent) => {
      if (e.code === 'Space') setHolding(false)
    }
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    return () => {
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
    }
  }, [s.stage])
  if (s.stage !== 'hold') return null
  const r = 34
  const c = 2 * Math.PI * r
  return (
    <div className="hold-pad">
      <button
        type="button"
        className="hold"
        data-testid="hold"
        aria-label={words.aria}
        aria-pressed={s.holding}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          if (first.current) {
            first.current = false
            markHintSeen('hold')
          }
          setHolding(true)
        }}
        onPointerUp={() => setHolding(false)}
        onPointerCancel={() => setHolding(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        <svg viewBox="0 0 80 80" width="80" height="80" aria-hidden="true">
          <circle cx="40" cy="40" r={r} fill="rgba(255,255,255,.18)" stroke="rgba(255,255,255,.9)" strokeWidth="2" />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke="var(--amber)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={`${c * s.hold} ${c}`}
            transform="rotate(-90 40 40)"
          />
        </svg>
        <span>Hold</span>
      </button>
      <p>
        <b>{first.current ? 'Press and hold here' : words.label}</b>
        <span>{words.sub}</span>
      </p>
    </div>
  )
}

/** The mission's done: the thank-you, the Thanks, and what's next. */
function DoneSheet() {
  const s = useStore(mission)
  const m = missionById(s.id)
  const btn = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (s.stage === 'done') btn.current?.focus({ preventScroll: true })
  }, [s.stage])
  if (!m || s.stage !== 'done') return null
  const thanks = thanksOf(m, s.late)
  // the nearest mission out now on this level (one on another level is a different walk)
  const next = liveMarkers()
    .filter((q) => levelOf(q) === player.level)
    .map((q) => ({ q, d: Math.hypot(q.x - player.pos.x, q.z - player.pos.z) }))
    .sort((a, b) => a.d - b.d)[0]
  return (
    <section className="sheet" data-testid="done-card" aria-labelledby="done-title" role="dialog">
      <div className="grab" aria-hidden="true" />
      <p className="tag" style={{ color: KIND_COLOR[m.kind] }}>
        <span className="dot" style={{ background: KIND_COLOR[m.kind] }} />
        {m.title} · done
      </p>
      <h2 id="done-title" className="reward">
        +{rewardOf(m, s.late)} Thanks
      </h2>
      <blockquote>
        “{thanks.quote}”<cite>{thanks.by}</cite>
      </blockquote>
      {next && (
        <p className="next">
          <span>Next nearby</span>
          <b>
            {next.q.title} · {Math.max(10, Math.round(next.d / 10) * 10)} m
          </b>
        </p>
      )}
      <div className="row">
        {next ? (
          <button
            ref={btn}
            className="primary"
            type="button"
            onClick={() => {
              stopMission()
              requests.walkToMarker = next.q.id
              requests.at = performance.now()
            }}
          >
            Go there
          </button>
        ) : (
          <button ref={btn} className="primary" type="button" onClick={() => stopMission()}>
            Keep exploring
          </button>
        )}
      </div>
      {next && (
        <button className="link" type="button" onClick={() => stopMission()}>
          Keep exploring
        </button>
      )}
    </section>
  )
}

/** The raccoon's face, as on its map pin (an emoji would be an empty box on phones without it). */
function RaccoonFace() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" aria-label="Raccoon" role="img">
      <path d="M4 9 5 3l5 4M20 9l-1-6-5 4" fill="#fff" />
      <ellipse cx="12" cy="12.5" rx="8" ry="6.5" fill="#fff" />
      <ellipse cx="8.5" cy="11.5" rx="3.2" ry="2.2" fill="#2b2826" transform="rotate(-14 8.5 11.5)" />
      <ellipse cx="15.5" cy="11.5" rx="3.2" ry="2.2" fill="#2b2826" transform="rotate(14 15.5 11.5)" />
      <circle cx="8.8" cy="11.3" r="0.9" fill="#fff" />
      <circle cx="15.2" cy="11.3" r="0.9" fill="#fff" />
      <ellipse cx="12" cy="16" rx="1.5" ry="1.1" fill="#2b2826" />
    </svg>
  )
}

/** Thanks earned, kept on this phone. */
function ThanksPill() {
  const { thanks } = useStore(progress)
  return (
    <div className="thanks top-right-2" data-testid="thanks" aria-label={`${thanks} Thanks`}>
      Thanks <b>{thanks}</b>
    </div>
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
  const clock = useTorontoClock()
  const wx = useStore(weather)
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
      <div className="seg" role="group" aria-label="Time of day">
        <b>
          Time of day
          <small>Toronto now: {clock}</small>
        </b>
        <span>
          {(['toronto', 'day', 'dusk', 'night'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={skyPick() === k} onClick={() => pickSky(k)}>
              {PICK_LABEL[k]}
            </button>
          ))}
        </span>
      </div>
      <div className="seg" role="group" aria-label="Weather">
        <b>
          Weather
          <small>{wx.live ? `Toronto now: ${weatherLabel(wx.live)}, ${windLabel(wx.live)}` : wx.status === 'loading' ? 'Loading Toronto’s weather…' : 'Weather unavailable'}</small>
        </b>
        <span>
          {(['toronto', 'clear', 'rain', 'snow'] as const).map((k) => (
            <button key={k} type="button" aria-pressed={weatherPick() === k} onClick={() => pickWeather(k)}>
              {WEATHER_LABEL[k]}
            </button>
          ))}
        </span>
      </div>
      <div className="seg" role="group" aria-label="Graphics">
        <b>Graphics</b>
        <span>
          {(
            [
              ['high', 'High'],
              ['low', 'Low'],
            ] as const
          ).map(([k, l]) => (
            <button
              key={k}
              type="button"
              aria-pressed={s.graphics === k}
              onClick={() => {
                if (s.graphics === k) return
                settings.set({ graphics: k })
                location.reload() // shadows and scene contents are set up at start
              }}
            >
              {l}
            </button>
          ))}
        </span>
      </div>
      <p className="credits">
        Map, shops and places © OpenStreetMap contributors (ODbL). Buildings, street furniture and transit: contains
        information licensed under the Open Government Licence – Toronto (City of Toronto 3D Massing, Street
        furniture, TTC Routes and Schedules). Weather: {CREDIT} (
        <a href={LICENCE_URL} target="_blank" rel="noopener noreferrer">
          licence
        </a>
        ).
      </p>
      <p className="credits" data-testid="disclaimer">
        Sidequest Toronto is a fan-made game. Real people, teams and places appear in made-up, light-hearted
        situations. None of them made, endorse or are connected with this game. Team names belong to their owners; no
        logos are used.
      </p>
      <p className="credits">
        <a href="./privacy.html" target="_blank" rel="noopener" data-testid="privacy-link">
          Privacy
        </a>
        : what the game keeps on this device, and what it sends.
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

/** What the player can do here: board, get off, take a bike, call a taxi. Stacked above the Map button. */
function Actions() {
  const s = useStore(ui)
  if (s.openMarker || s.settingsOpen || s.mapView || s.taxiSheet || s.whereTo || !s.actions.length) return null
  return (
    <div className="actions" data-testid="actions">
      {s.actions.map((a) => (
        <button
          key={a.id}
          type="button"
          className={`round act${a.secondary ? ' secondary' : ''}`}
          aria-pressed={a.pressed}
          data-testid={`act-${a.id}`}
          onClick={a.hold ? undefined : () => doAction(a.id)}
          onPointerDown={a.hold ? () => setBoost(4) : undefined}
          onPointerUp={a.hold ? () => setBoost(1) : undefined}
          onPointerLeave={a.hold ? () => setBoost(1) : undefined}
          onPointerCancel={a.hold ? () => setBoost(1) : undefined}
        >
          {a.label}
        </button>
      ))}
    </div>
  )
}

/** Whether a mission's objective line is showing (the top stack then carries the ride banner too). */
const objectiveShowing = (s: MissionState) => !!missionById(s.id) && !!s.stage && s.stage !== 'done'

/**
 * Riding (or waiting for a taxi, or the PATH corridor you're in): what and where to. With a mission on it joins the
 * top stack under the objective line, so it can't cover it (and steps aside at the mission's spot, where the stack
 * carries its action instead, to stay clear of the character); otherwise it floats top centre.
 */
function RideBanner({ stacked = false }: { stacked?: boolean }) {
  const s = useStore(ui)
  const m = useStore(mission)
  if (!s.ride || objectiveShowing(m) !== stacked || (stacked && m.near)) return null
  return (
    <div className={stacked ? 'chip ride-banner stacked' : 'chip ride-banner'} role="status" data-testid="ride">
      <b>{s.ride.title}</b>
      <span>{s.ride.sub}</span>
    </div>
  )
}

/** A short note. With a mission on, it joins the top stack under the objective line (as the ride banner does), so on
 * a phone it never lands on top of the line. */
function Toast({ stacked = false }: { stacked?: boolean }) {
  const s = useStore(ui)
  const m = useStore(mission)
  useEffect(() => {
    // one timer, kept by the toast that is always mounted
    if (!s.toast || stacked) return
    const t = setTimeout(() => ui.set({ toast: null }), 3500)
    return () => clearTimeout(t)
  }, [s.toast, stacked])
  if (!s.toast || objectiveShowing(m) !== stacked) return null
  return (
    <div className={stacked ? 'chip toast stacked' : 'chip toast'} role="status" data-testid="toast">
      <b>{s.toast}</b>
    </div>
  )
}

/** Where the player is, for the chip at the top. */
const PLACE: Record<Exclude<Level, 'street'>, string> = { osgoode: 'Osgoode station', standrew: 'St Andrew station', union: 'Union station', king: 'King station', path: 'PATH', pathLower: 'PATH · lower level' }

/** On the street: the street the player is on, checked twice a second (not at all off the street). */
function useStreetName(onStreet: boolean) {
  const [name, setName] = useState(() => streetNameAt(player.pos.x, player.pos.z))
  useEffect(() => {
    if (!onStreet) return
    setName(streetNameAt(player.pos.x, player.pos.z))
    const id = setInterval(() => setName(streetNameAt(player.pos.x, player.pos.z)), 500)
    return () => clearInterval(id)
  }, [onStreet])
  return name
}

/** Toronto's time for the chip ("9:30 pm"), checked every 10 s. */
function useTorontoClock() {
  const [label, setLabel] = useState(() => clockLabel(gameNow()))
  useEffect(() => {
    const tick = () => setLabel(clockLabel(gameNow()))
    const id = setInterval(tick, 10_000)
    const off = onClockSet(tick)
    return () => {
      clearInterval(id)
      off()
    }
  }, [])
  return label
}

const PICK_LABEL: Record<SkyPick, string> = { toronto: 'Toronto', day: 'Day', dusk: 'Dusk', night: 'Night' }
const WEATHER_LABEL: Record<string, string> = { toronto: 'Toronto', clear: 'Clear', rain: 'Rain', snow: 'Snow', fog: 'Fog', storm: 'Storm' }

/** The chip's second line: Toronto's time and weather, and what's pinned if anything is. */
function chipLine(clock: string, live: ReturnType<typeof weather.get>['live']) {
  const parts = [clock]
  if (live) parts.push(weatherLabel(live))
  const pinned = [skyPick() !== 'toronto' ? `${PICK_LABEL[skyPick()]} sky` : null, weatherPick() !== 'toronto' ? WEATHER_LABEL[weatherPick()] : null].filter(Boolean)
  if (pinned.length) parts.push(`showing ${pinned.join(', ')}`)
  return parts.join(' · ')
}

/** m:ss until the ride gets in, ticking. */
function Countdown({ at }: { at: number }) {
  const [now, setNow] = useState(() => performance.now())
  useEffect(() => {
    const id = setInterval(() => setNow(performance.now()), 500)
    return () => clearInterval(id)
  }, [])
  const s = Math.max(0, Math.ceil((at - now) / 1000))
  return (
    <>
      {Math.floor(s / 60)}:{String(s % 60).padStart(2, '0')}
    </>
  )
}

/** Riding Line 1: through the tunnel to the next station (onto its platform, or, past the map, a ride back). */
function SubwayRide() {
  const s = useStore(ui)
  const r = s.subway
  if (!r) return null
  const stops = r.stops
  return (
    <section className="subway" role="dialog" aria-labelledby="subway-title" data-testid="subway">
      <p className="tag">
        <span className="line1">1</span> Line 1 · to {r.towards}
      </p>
      <ol className="strip">
        {stops.map((n, i) => (
          <li key={n} className={i === 0 ? 'from' : i === 1 ? 'to' : ''}>
            {n}
          </li>
        ))}
      </ol>
      {!r.arrived ? (
        <>
          <h2 id="subway-title">Next station: {r.next}</h2>
          <p className="desc" data-testid="subway-eta">
            Arriving in <Countdown at={r.arriveAt} />
          </p>
        </>
      ) : (
        <>
          <h2 id="subway-title">{r.next}</h2>
          <p className="desc">This station is past the edge of the map. Ride back to carry on.</p>
          <div className="row">
            <button className="primary" type="button" data-testid="subway-back" onClick={() => doAction('subway-back')}>
              Ride back to {r.from}
            </button>
          </div>
        </>
      )}
    </section>
  )
}

/** The PATH's "Where to?": stations and exits, nearest first, distances on foot; a tap walks there. */
function WhereToSheet() {
  const s = useStore(ui)
  // worked out when the list opens, from where the player stands
  const places = useMemo(() => (s.whereTo ? pathPlaces() : []), [s.whereTo])
  if (!s.whereTo) return null
  const groups = ['Stations', 'Towers', 'Exits'] as const
  return (
    <section className="sheet" role="dialog" aria-labelledby="where-title" data-testid="where-to">
      <div className="grab" aria-hidden="true" />
      <h2 id="where-title">Where to?</h2>
      {places.length === 0 && <p className="sheet-note">Nowhere to walk to from here.</p>}
      {groups.map((g) => {
        const list = places.filter((p) => p.group === g)
        if (!list.length) return null
        return (
          <div key={g} className="dest-group">
            <h3>{g}</h3>
            <div className="dest-list">
              {list.map((p) => (
                <button key={p.id} type="button" className="dest" data-testid={`place-${p.id}`} onClick={() => goToPlace(p)}>
                  <span className="dest-name">{p.label}</span>
                  <span className="dest-dist">{Math.max(10, Math.round(p.dist / 10) * 10)} m</span>
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <div className="row">
        <button className="primary" type="button" onClick={() => ui.set({ whereTo: false })}>
          Close
        </button>
      </div>
    </section>
  )
}

/** In the map view underground: which PATH level a tap walks to. */
function LevelChips() {
  const s = useStore(ui)
  useEffect(() => {
    // leaving the map, or changing level, starts from the level the player is on again
    if (s.mapLevel && (!s.mapView || s.mapLevel === s.level)) ui.set({ mapLevel: null })
  }, [s.mapView, s.mapLevel, s.level])
  if (!s.mapView || (s.level !== 'path' && s.level !== 'pathLower')) return null
  const picked = s.mapLevel ?? s.level
  const chips = [
    ['path', 'Concourse'],
    ['pathLower', 'Lower level'],
  ] as const
  return (
    <div className="level-chips" role="group" aria-label="Level to walk to" data-testid="level-chips">
      {chips.map(([level, label]) => (
        <button
          key={level}
          type="button"
          className="level-chip"
          aria-pressed={picked === level}
          data-testid={`level-${level}`}
          onClick={() => ui.set({ mapLevel: level === s.level ? null : level })}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/** Where should the taxi go: the places on the map. */
function TaxiSheet() {
  const s = useStore(ui)
  if (!s.taxiSheet) return null
  return (
    <section className="sheet" role="dialog" aria-labelledby="taxi-title" data-testid="taxi-sheet">
      <div className="grab" aria-hidden="true" />
      <h2 id="taxi-title">Where to?</h2>
      <div className="dest-list">
        {PLACES.map((m) => (
          <button key={m.id} type="button" className="dest" data-testid={`dest-${m.id}`} onClick={() => doAction('taxi-go', m.id)}>
            <span className="dot" style={{ background: KIND_COLOR[m.kind] }} />
            {m.title}
          </button>
        ))}
      </div>
      <div className="row">
        <button className="primary" type="button" onClick={() => ui.set({ taxiSheet: false })}>
          Not yet
        </button>
      </div>
    </section>
  )
}

export function Hud() {
  const { offline } = useStore(tileState)
  const st = useStore(settings)
  const s = useStore(ui)
  const street = useStreetName(s.level === 'street')
  const clock = useTorontoClock()
  const wx = useStore(weather)

  useEffect(() => {
    const px: Record<TextSize, string> = { s: '15px', m: '17px', l: '20px' }
    document.documentElement.style.fontSize = px[st.textSize]
    document.body.classList.toggle('lefty', st.leftHanded)
  }, [st.textSize, st.leftHanded])

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code === 'Escape') ui.set({ openMarker: null, settingsOpen: false, whereTo: false })
      else if (e.code === 'KeyM' && !(e.target as HTMLElement)?.closest?.('input,textarea')) ui.set({ mapView: !ui.get().mapView })
    }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [])

  return (
    <div className="hud">
      {/* first, so every other piece of the HUD sits above it */}
      <ScrapeLayer />
      <Joystick />
      <OffscreenMarkersOnStreet />
      <TargetPill />
      {/* the place chip, with the objective line under it however many lines the chip takes */}
      <div className="top-stack">
        <div className="chip">
          <b>{s.level === 'street' ? street : PLACE[s.level]}</b>
          <span data-testid="clock">
            {offline ? 'Map not loading · retrying' : s.ready ? chipLine(clock, wx.live) : 'Loading the block…'}
          </span>
        </div>
        <ObjectiveLine />
        <RideBanner stacked />
        <Toast stacked />
      </div>
      <ThanksPill />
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
      <Actions />
      <RideBanner />
      <Toast />
      <Hint />
      <TaxiSheet />
      <WhereToSheet />
      <LevelChips />
      <SubwayRide />
      <MissionSheet />
      <DoneSheet />
      <HoldPad />
      <FlickPad />
      <CrumbPad />
      <SettingsSheet />
    </div>
  )
}
