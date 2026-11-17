import { describe, expect, it } from 'vitest'
import { EDGE_GUARD, InputManager, JOY_RADIUS, type PointerLike } from './input'

function setup(opts: { leftHanded?: boolean; joystick?: boolean } = {}) {
  let views = 0
  const m = new InputManager({
    size: () => ({ width: 400, height: 800 }),
    leftHanded: () => !!opts.leftHanded,
    joystickEnabled: () => opts.joystick ?? true,
    now: () => 0,
  })
  m.onJoystickView = () => views++
  return { m, views: () => views }
}

const ev = (id: number, x: number, y: number, t = 0, type = 'touch'): PointerLike => ({
  pointerId: id,
  pointerType: type,
  clientX: x,
  clientY: y,
  timeStamp: t,
  button: 0,
})

describe('gesture classifier', () => {
  it('a quick touch with little movement is a tap (either half)', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 100, 500, 0))
    m.pointerMove(ev(1, 104, 503, 50))
    m.pointerUp(ev(1, 104, 503, 120))
    m.pointerDown(ev(2, 300, 500, 200))
    m.pointerUp(ev(2, 300, 500, 260))
    expect(m.consumeTaps()).toHaveLength(2)
    expect(m.motionInputAt).toBe(260)
  })

  it('a drag in the left half becomes a floating joystick anchored where the thumb landed', () => {
    const { m, views } = setup()
    m.pointerDown(ev(1, 120, 600))
    m.pointerMove(ev(1, 120, 590)) // past the 8 px slop
    m.pointerMove(ev(1, 120, 600 - JOY_RADIUS)) // full push forward
    expect(m.joy.active).toBe(true)
    expect(m.joy.y).toBeGreaterThan(0.95)
    expect(Math.abs(m.joy.x)).toBeLessThan(0.01)
    expect(views()).toBeGreaterThan(0)
    m.pointerUp(ev(1, 120, 544))
    expect(m.joy.mag).toBe(0)
    expect(m.consumeTaps()).toHaveLength(0)
  })

  it('small movements inside the dead zone do not move', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 120, 600))
    m.pointerMove(ev(1, 120, 591))
    m.pointerMove(ev(1, 120, 600 - JOY_RADIUS * 0.08))
    expect(m.joy.mag).toBe(0)
  })

  it('keeps the joystick base clear of the screen edge (swipe-back zone)', () => {
    const { m } = setup()
    let base = { x: 0, y: 0 }
    m.onJoystickView = (v) => {
      if (v) base = { x: v.baseX, y: v.baseY }
    }
    m.pointerDown(ev(1, 4, 600))
    m.pointerMove(ev(1, 4, 580))
    expect(base.x).toBeGreaterThanOrEqual(EDGE_GUARD + JOY_RADIUS)
  })

  it('a drag in the right half looks around and records when it ended', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 300, 400))
    m.pointerMove(ev(1, 330, 400))
    m.pointerMove(ev(1, 360, 410))
    expect(m.look.active).toBe(true)
    expect(m.consumeLook().dx).toBe(60)
    m.pointerUp(ev(1, 360, 410))
    expect(m.look.active).toBe(false)
    expect(m.look.lastEnd).toBe(0)
  })

  it('left-handed mode swaps the halves', () => {
    const { m } = setup({ leftHanded: true })
    m.pointerDown(ev(1, 300, 600))
    m.pointerMove(ev(1, 300, 580))
    expect(m.joy.active).toBe(true)
    m.pointerUp(ev(1, 300, 580))
    m.pointerDown(ev(2, 100, 400))
    m.pointerMove(ev(2, 140, 400))
    expect(m.look.active).toBe(true)
  })

  it('with the joystick off, a left-half drag looks instead', () => {
    const { m } = setup({ joystick: false })
    m.pointerDown(ev(1, 100, 600))
    m.pointerMove(ev(1, 130, 600))
    expect(m.joy.active).toBe(false)
    expect(m.look.active).toBe(true)
  })

  it('two fingers pinch-zoom, and the leftover finger never fires a tap', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 150, 400))
    m.pointerDown(ev(2, 250, 400))
    m.pointerMove(ev(2, 350, 400)) // fingers spread: zoom in
    expect(m.consumeZoom()).toBeLessThan(0)
    m.pointerUp(ev(2, 350, 400))
    m.pointerUp(ev(1, 150, 400))
    expect(m.consumeTaps()).toHaveLength(0)
  })

  it('joystick in one hand and look in the other work together', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 100, 600))
    m.pointerMove(ev(1, 100, 580))
    m.pointerDown(ev(2, 300, 400))
    m.pointerMove(ev(2, 340, 400))
    expect(m.joy.active).toBe(true)
    expect(m.look.active).toBe(true)
    expect(m.consumeZoom()).toBe(0)
  })

  it('mouse: click is a tap, drag looks, no joystick', () => {
    const { m } = setup()
    m.pointerDown(ev(1, 100, 400, 0, 'mouse'))
    m.pointerUp(ev(1, 101, 400, 80, 'mouse'))
    expect(m.consumeTaps()).toHaveLength(1)
    m.pointerDown(ev(1, 100, 400, 100, 'mouse'))
    m.pointerMove(ev(1, 140, 400, 120, 'mouse'))
    expect(m.joy.active).toBe(false)
    expect(m.look.active).toBe(true)
  })

  it('keyboard vector is camera-relative and normalised', () => {
    const { m } = setup()
    m.keyDown('KeyW', 10)
    m.keyDown('KeyD', 11)
    const v = m.keyVector()!
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1)
    expect(m.motionInputAt).toBe(10)
  })
})
