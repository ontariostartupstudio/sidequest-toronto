// Gesture classifier for the game canvas. Plain TypeScript so it can be unit-tested without a DOM.
//
// One finger in the "move" half: a quick tap walks there; once it slides 8 px it becomes a floating joystick.
// One finger in the "look" half: tap walks; drag looks around.
// Two fingers (not the joystick finger): pinch zoom.
// Mouse: click walks, drag looks, wheel zooms. Keyboard: WASD / arrows.

export type PointerLike = {
  pointerId: number
  pointerType: string
  clientX: number
  clientY: number
  timeStamp: number
  button?: number
}

export type Tap = { x: number; y: number; t: number }

export type JoystickView = { baseX: number; baseY: number; knobX: number; knobY: number } | null

type Role = 'pending' | 'joystick' | 'look' | 'pinch' | 'ignored'
type Ptr = {
  id: number
  type: string
  role: Role
  sx: number
  sy: number
  x: number
  y: number
  t0: number
  zone: 'move' | 'look'
}

export const JOY_RADIUS = 56
export const JOY_DEADZONE = 0.12
export const JOY_RUN = 0.85
export const EDGE_GUARD = 24
const TAP_SLOP_TOUCH = 10
const TAP_SLOP_MOUSE = 5
const DRAG_START_TOUCH = 8
const TAP_MAX_MS = 600

export type InputOptions = {
  size: () => { width: number; height: number }
  leftHanded: () => boolean
  joystickEnabled: () => boolean
  /** false while a modal sheet covers the game: drags and taps are ignored */
  enabled?: () => boolean
  now?: () => number
}

export class InputManager {
  private ptrs = new Map<number, Ptr>()
  private opts: InputOptions
  private now: () => number

  /** joystick vector, x right, y forward (up on screen), magnitude 0..1 after dead zone */
  joy = { x: 0, y: 0, mag: 0, active: false }
  private joyBase = { x: 0, y: 0 }
  look = { dx: 0, dy: 0, active: false, lastEnd: -Infinity }
  zoomDelta = 0
  taps: Tap[] = []
  keys = new Set<string>()
  /** timestamp of the latest input that should start motion (for input-to-motion latency) */
  motionInputAt: number | null = null
  onJoystickView?: (v: JoystickView) => void
  /** fired on any user input, used to dismiss hints */
  onAnyInput?: () => void

  constructor(opts: InputOptions) {
    this.opts = opts
    this.now = opts.now ?? (() => performance.now())
  }

  private zoneOf(x: number): 'move' | 'look' {
    const left = x < this.opts.size().width / 2
    const moveIsLeft = !this.opts.leftHanded()
    return left === moveIsLeft ? 'move' : 'look'
  }

  pointerDown(e: PointerLike) {
    if (this.opts.enabled && !this.opts.enabled()) return
    this.onAnyInput?.()
    const p: Ptr = {
      id: e.pointerId,
      type: e.pointerType,
      role: 'pending',
      sx: e.clientX,
      sy: e.clientY,
      x: e.clientX,
      y: e.clientY,
      t0: e.timeStamp,
      zone: this.zoneOf(e.clientX),
    }
    if (e.pointerType === 'mouse') {
      p.zone = 'look'
      if (e.button === 2 || e.button === 1) p.role = 'look'
    } else {
      // a second free finger turns the first one into a pinch
      const other = [...this.ptrs.values()].find((q) => q.role === 'pending' || q.role === 'look')
      if (other) {
        if (other.role === 'look') this.endLook()
        other.role = 'pinch'
        p.role = 'pinch'
      }
    }
    this.ptrs.set(p.id, p)
    if (p.role === 'look') this.look.active = true
  }

  pointerMove(e: PointerLike) {
    const p = this.ptrs.get(e.pointerId)
    if (!p) return
    const px = p.x
    const py = p.y
    if (p.role === 'pinch') {
      const mate = [...this.ptrs.values()].find((q) => q !== p && q.role === 'pinch')
      if (mate) {
        const before = Math.hypot(px - mate.x, py - mate.y)
        const after = Math.hypot(e.clientX - mate.x, e.clientY - mate.y)
        if (before > 1 && after > 1) this.zoomDelta -= Math.log(after / before) * 1.15
      }
      p.x = e.clientX
      p.y = e.clientY
      return
    }
    p.x = e.clientX
    p.y = e.clientY
    if (p.role === 'pending') {
      const moved = Math.hypot(p.x - p.sx, p.y - p.sy)
      const slop = p.type === 'mouse' ? TAP_SLOP_MOUSE : DRAG_START_TOUCH
      if (moved < slop) return
      if (p.zone === 'move' && p.type !== 'mouse' && this.opts.joystickEnabled()) {
        p.role = 'joystick'
        this.startJoystick(p)
      } else {
        p.role = 'look'
        this.look.active = true
        // count the slop distance too so the drag doesn't feel sticky
        this.look.dx += p.x - p.sx
        this.look.dy += p.y - p.sy
        return
      }
    }
    if (p.role === 'joystick') this.updateJoystick(p, e.timeStamp)
    else if (p.role === 'look') {
      this.look.dx += p.x - px
      this.look.dy += p.y - py
    }
  }

  pointerUp(e: PointerLike, cancelled = false) {
    const p = this.ptrs.get(e.pointerId)
    if (!p) return
    this.ptrs.delete(e.pointerId)
    if (p.role === 'pending' && !cancelled) {
      const moved = Math.hypot(e.clientX - p.sx, e.clientY - p.sy)
      const slop = p.type === 'mouse' ? TAP_SLOP_MOUSE : TAP_SLOP_TOUCH
      if (moved <= slop && e.timeStamp - p.t0 <= TAP_MAX_MS) {
        this.taps.push({ x: p.sx, y: p.sy, t: e.timeStamp })
        this.motionInputAt = e.timeStamp
      }
    } else if (p.role === 'joystick') {
      this.joy = { x: 0, y: 0, mag: 0, active: false }
      this.onJoystickView?.(null)
    } else if (p.role === 'look') {
      if (![...this.ptrs.values()].some((q) => q.role === 'look')) this.endLook()
    } else if (p.role === 'pinch') {
      // the remaining pinch finger is ignored until it lifts, so it can't fire a stray tap or look
      for (const q of this.ptrs.values()) if (q.role === 'pinch') q.role = 'ignored'
      this.look.lastEnd = this.now()
    }
  }

  private endLook() {
    this.look.active = false
    this.look.lastEnd = this.now()
  }

  private clampBase() {
    const { width, height } = this.opts.size()
    const m = EDGE_GUARD + JOY_RADIUS
    this.joyBase.x = Math.min(width - m, Math.max(m, this.joyBase.x))
    this.joyBase.y = Math.min(height - m, Math.max(m, this.joyBase.y))
  }

  private startJoystick(p: Ptr) {
    this.joyBase = { x: p.sx, y: p.sy }
    this.clampBase()
    this.joy.active = true
  }

  private updateJoystick(p: Ptr, t: number) {
    let dx = p.x - this.joyBase.x
    let dy = p.y - this.joyBase.y
    let len = Math.hypot(dx, dy)
    // floating: if the thumb drifts well past the rim, drag the base along behind it
    const maxLen = JOY_RADIUS * 1.25
    if (len > maxLen) {
      const k = (len - maxLen) / len
      this.joyBase.x += dx * k
      this.joyBase.y += dy * k
      this.clampBase()
      dx = p.x - this.joyBase.x
      dy = p.y - this.joyBase.y
      len = Math.hypot(dx, dy)
    }
    const raw = Math.min(1, len / JOY_RADIUS)
    const mag = raw < JOY_DEADZONE ? 0 : (raw - JOY_DEADZONE) / (1 - JOY_DEADZONE)
    const wasMoving = this.joy.mag > 0
    if (len > 0) {
      this.joy = { x: (dx / len) * mag, y: (-dy / len) * mag, mag, active: true }
    }
    if (!wasMoving && mag > 0) this.motionInputAt = t
    const k = Math.min(len, JOY_RADIUS) / (len || 1)
    this.onJoystickView?.({ baseX: this.joyBase.x, baseY: this.joyBase.y, knobX: this.joyBase.x + dx * k, knobY: this.joyBase.y + dy * k })
  }

  wheel(deltaY: number) {
    this.onAnyInput?.()
    this.zoomDelta += Math.max(-0.25, Math.min(0.25, deltaY * 0.0012))
  }

  keyDown(code: string, t: number) {
    if (!MOVE_KEYS.has(code)) return
    this.onAnyInput?.()
    if (!this.keys.has(code) && !this.anyMoveKey()) this.motionInputAt = t
    this.keys.add(code)
  }

  keyUp(code: string) {
    this.keys.delete(code)
  }

  anyMoveKey() {
    for (const k of this.keys) if (MOVE_KEYS.has(k)) return true
    return false
  }

  /** keyboard vector, x right, y forward */
  keyVector() {
    let x = 0
    let y = 0
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) y += 1
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) y -= 1
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1
    const len = Math.hypot(x, y)
    return len ? { x: x / len, y: y / len, walk: this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') } : null
  }

  consumeLook() {
    const d = { dx: this.look.dx, dy: this.look.dy }
    this.look.dx = 0
    this.look.dy = 0
    return d
  }

  consumeZoom() {
    const z = this.zoomDelta
    this.zoomDelta = 0
    return z
  }

  consumeTaps() {
    const t = this.taps
    this.taps = []
    return t
  }

  /** release everything (window blur, page hidden) */
  reset() {
    this.ptrs.clear()
    this.keys.clear()
    this.joy = { x: 0, y: 0, mag: 0, active: false }
    this.look.active = false
    this.onJoystickView?.(null)
  }

  /** Wire DOM events on the canvas wrapper. Returns a detach function. */
  attach(el: HTMLElement): () => void {
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2 && e.button !== 1) return
      try {
        el.setPointerCapture(e.pointerId)
      } catch {
        /* not capturable */
      }
      this.pointerDown(rel(e, el))
    }
    const move = (e: PointerEvent) => {
      // coalesced events give smoother joystick/look on high-rate touch screens
      const list = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : []
      if (list.length > 1) for (const c of list) this.pointerMove(rel(c, el, e.timeStamp))
      else this.pointerMove(rel(e, el))
    }
    const up = (e: PointerEvent) => this.pointerUp(rel(e, el))
    const cancel = (e: PointerEvent) => this.pointerUp(rel(e, el), true)
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return // trackpad pinch / ctrl+wheel stays browser page zoom
      e.preventDefault()
      this.wheel(e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY)
    }
    const ctx = (e: Event) => e.preventDefault()
    const kd = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return
      if (MOVE_KEYS.has(e.code)) {
        this.keyDown(e.code, e.timeStamp)
        if (e.code.startsWith('Arrow')) e.preventDefault()
      } else if (e.code.startsWith('Shift')) this.keys.add(e.code)
    }
    const ku = (e: KeyboardEvent) => this.keyUp(e.code)
    const blur = () => this.reset()
    const vis = () => {
      if (document.hidden) this.reset()
    }
    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('lostpointercapture', cancel)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('contextmenu', ctx)
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('blur', blur)
    document.addEventListener('visibilitychange', vis)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('lostpointercapture', cancel)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', ctx)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('blur', blur)
      document.removeEventListener('visibilitychange', vis)
    }
  }
}

const MOVE_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

function rel(e: PointerEvent, el: HTMLElement, ts?: number): PointerLike {
  const r = el.getBoundingClientRect()
  return {
    pointerId: e.pointerId,
    pointerType: e.pointerType,
    clientX: e.clientX - r.left,
    clientY: e.clientY - r.top,
    timeStamp: ts ?? e.timeStamp,
    button: e.button,
  }
}
