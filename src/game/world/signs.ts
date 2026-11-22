// One texture for everything painted on the block's walls: a slot per real shop sign (plain lettering, no logos)
// and, along the bottom, four Graffiti Alley murals. One texture means one material and one draw call for all of it.

import * as THREE from 'three'
import { LAMS } from '../constants'
import { hash } from '../hash'
import type { ShopCat, ShopSign } from '../streetLife'

const SLOT_W = 512
const SLOT_H = 64
const COLS = 4
const GUTTER = 4

type Style = { bg: string; fg: string; font: string; frame?: string }
const SANS = '"Helvetica Neue", Arial, sans-serif'
const SERIF = 'Georgia, "Times New Roman", serif'
const ROUND = 'Avenir, "Trebuchet MS", sans-serif'
const STYLES: Record<ShopCat, Style[]> = {
  food: [
    { bg: '#8e1f1f', fg: '#f7e7c4', font: `bold 38px ${SANS}` },
    { bg: '#1d3b2f', fg: '#f3d27a', font: `bold 36px ${SERIF}` },
    { bg: '#f4ead5', fg: '#9c2a1d', font: `bold 38px ${ROUND}`, frame: '#9c2a1d' },
  ],
  cafe: [
    { bg: '#3b2a20', fg: '#f1e2c4', font: `italic 38px ${SERIF}` },
    { bg: '#f1e6d0', fg: '#2c4a3f', font: `bold 36px ${ROUND}`, frame: '#2c4a3f' },
  ],
  night: [
    { bg: '#141414', fg: '#ff7aa8', font: `bold 38px ${ROUND}` },
    { bg: '#141414', fg: '#ffd36b', font: `bold 36px ${SERIF}` },
    { bg: '#1b1530', fg: '#8fe6ff', font: `bold 38px ${SANS}` },
  ],
  service: [{ bg: '#1f3c6e', fg: '#ffffff', font: `bold 34px ${SANS}` }],
  grocery: [
    { bg: '#2f6b34', fg: '#ffffff', font: `bold 36px ${SANS}` },
    { bg: '#f6d55c', fg: '#2a4a20', font: `bold 36px ${ROUND}` },
  ],
  style: [
    { bg: '#f2ede4', fg: '#1c1c1c', font: `italic 38px ${SERIF}`, frame: '#1c1c1c' },
    { bg: '#151515', fg: '#d8b878', font: `36px ${SERIF}` },
    { bg: '#e7c6c2', fg: '#3a1f24', font: `bold 34px ${ROUND}` },
  ],
  shop: [
    { bg: '#1f4a52', fg: '#ffffff', font: `bold 36px ${SANS}` },
    { bg: '#4a2f5a', fg: '#f6e7b0', font: `bold 36px ${ROUND}` },
    { bg: '#2b2b2b', fg: '#f2f2f2', font: `36px ${SERIF}` },
  ],
  vacant: [{ bg: '#fbfbf8', fg: '#c0392b', font: `bold 34px ${SANS}`, frame: '#c0392b' }],
}

/** The classic Toronto corner-store look: red lettering on a yellow box sign. */
const LAMS_STYLE: Style = { bg: '#f4c430', fg: '#b3261e', font: `bold 40px ${ROUND}`, frame: '#b3261e' }


type UV = [number, number, number, number]
export type DecalAtlas = {
  map: THREE.Texture
  /** lettering only, lit at night: drawn the first time it's asked for, since most visits start in daylight */
  glow: () => THREE.Texture
  /** per sign, in SIGNS order: u0, v0 (top), u1, v1 (bottom) */
  uv: UV[]
  /** mural tile k (0–3), `len` metres wide and `h` metres tall from its bottom edge (both ≤ MURAL_TILE) */
  mural: (k: number, len: number, h: number) => UV
}

/** Metres of wall one mural tile covers (square). */
export const MURAL_TILE = 8
const MURAL_PX = 512

/**
 * One slot per sign; a sign only uses as much of its slot as its own shape needs, so lettering never stretches.
 * `murals`: also paint the four Graffiti Alley murals along the bottom (only the tiles that have them need to).
 */
export function decalAtlas(signs: ShopSign[], murals = true): DecalAtlas {
  const rows = Math.max(1, Math.ceil(signs.length / COLS))
  const H = 2 ** Math.ceil(Math.log2(rows * SLOT_H + (murals ? MURAL_PX : 0)))
  const W = SLOT_W * COLS
  const mk = () => {
    const c = document.createElement('canvas')
    c.width = W
    c.height = H
    return c
  }
  const base = mk()
  const m = base.getContext('2d')!
  /** the lettering, to draw again on the glow layer */
  const lettering: { label: string; font: string; color: string; x: number; y: number }[] = []
  const uv: UV[] = []
  signs.forEach((s, i) => {
    // each sign sits inside a gutter of its own background colour, so mipmaps of a distant sign never pick up the
    // neighbouring slot's colours at its edges
    const w = Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1])
    const inH = SLOT_H - 2 * GUTTER
    const px = Math.min(SLOT_W - 2 * GUTTER, Math.round((inH * w) / (s.y1 - s.y0)))
    const pal = STYLES[s.cat]
    const st = s.name === LAMS ? LAMS_STYLE : pal[Math.floor(hash(s.name) * pal.length)]
    m.fillStyle = st.bg
    m.fillRect((i % COLS) * SLOT_W, Math.floor(i / COLS) * SLOT_H, px + 2 * GUTTER, SLOT_H)
    const x0 = (i % COLS) * SLOT_W + GUTTER
    const y0 = Math.floor(i / COLS) * SLOT_H + GUTTER
    if (st.frame) {
      m.strokeStyle = st.frame
      m.lineWidth = 3
      m.strokeRect(x0 + 5, y0 + 5, px - 10, inH - 10)
    }
    // a lighter top edge reads as a sign box catching the sky
    m.fillStyle = 'rgba(255,255,255,0.18)'
    m.fillRect(x0, y0, px, 3)
    m.fillStyle = 'rgba(0,0,0,0.25)'
    m.fillRect(x0, y0 + inH - 3, px, 3)
    const label = s.cat === 'vacant' ? 'FOR LEASE' : s.name
    let size = parseInt(/(\d+)px/.exec(st.font)![1], 10)
    const font = (n: number) => st.font.replace(/\d+px/, `${n}px`)
    m.font = font(size)
    while (size > 12 && m.measureText(label).width > px - 26) m.font = font(--size)
    const text = { label, font: font(size), color: st.fg, x: x0 + px / 2, y: y0 + inH / 2 + 2 }
    lettering.push(text)
    drawText(m, text)
    // flipY is off below, so v runs down the canvas
    uv.push([x0 / W, y0 / H, (x0 + px) / W, (y0 + inH) / H])
  })
  if (murals) drawMurals(m, H - MURAL_PX)
  const mural = (k: number, len: number, h: number): UV => {
    const x0 = k * MURAL_PX
    const px = MURAL_PX / MURAL_TILE
    // half a texel in from the tile's edges so neighbouring tiles don't bleed in
    return [(x0 + 0.5) / W, (H - h * px) / H, (x0 + len * px - 0.5) / W, (H - 0.5) / H]
  }
  const tex = (c: HTMLCanvasElement) => {
    const t = new THREE.CanvasTexture(c)
    t.flipY = false
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    t.generateMipmaps = true
    return t
  }
  let glow: THREE.Texture | null = null
  // a canvas this size costs real start-up time on slow phones: the glow layer is only drawn once it gets dark
  const glowLayer = () => {
    if (glow) return glow
    const c = mk()
    const g = c.getContext('2d')!
    g.fillStyle = '#000'
    g.fillRect(0, 0, W, H)
    for (const t of lettering) drawText(g, t)
    glow = tex(c)
    return glow
  }
  return { map: tex(base), glow: glowLayer, uv, mural }
}

function drawText(ctx: CanvasRenderingContext2D, t: { label: string; font: string; color: string; x: number; y: number }) {
  ctx.font = t.font
  ctx.fillStyle = t.color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(t.label, t.x, t.y)
}

const WORDS = ['QUEEN W', 'RUSH', '416', 'HELLO', 'T.O.', 'SIDE', 'QUEST', 'ALLEY']
const PAINT = ['#ff4f6d', '#ffb627', '#2ec4b6', '#3a86ff', '#8338ec', '#fb5607', '#06d6a0', '#ffe66d', '#f15bb5', '#00bbf9']

/** Four original procedural murals side by side at canvas row `oy`: bubble letters, blobs, stripes, faces, drips. */
function drawMurals(m: CanvasRenderingContext2D, oy: number) {
  const T = MURAL_PX
  m.save()
  m.translate(0, oy)
  let seed = 77
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  const pick = <V,>(a: V[]) => a[Math.floor(rnd() * a.length)]
  for (let k = 0; k < 4; k++) {
    const x0 = k * T
    m.save()
    m.beginPath()
    m.rect(x0, 0, T, T)
    m.clip()
    // background wash
    const bg = m.createLinearGradient(x0, 0, x0 + T, T)
    bg.addColorStop(0, pick(PAINT))
    bg.addColorStop(1, pick(PAINT))
    m.fillStyle = bg
    m.fillRect(x0, 0, T, T)
    // big shapes
    for (let i = 0; i < 7; i++) {
      m.fillStyle = pick(PAINT)
      m.globalAlpha = 0.85
      const r = 40 + rnd() * 120
      m.beginPath()
      m.ellipse(x0 + rnd() * T, rnd() * T, r, r * (0.5 + rnd() * 0.7), rnd() * Math.PI, 0, Math.PI * 2)
      m.fill()
    }
    m.globalAlpha = 1
    // diagonal stripes in one corner
    m.strokeStyle = pick(PAINT)
    m.lineWidth = 14
    for (let s = -T; s < T; s += 36) {
      m.beginPath()
      m.moveTo(x0 + s, T)
      m.lineTo(x0 + s + T * 0.6, T * 0.4)
      m.stroke()
    }
    // a cartoon face
    if (k % 2 === 0) {
      const fx = x0 + 120 + rnd() * 260
      const fy = 150 + rnd() * 120
      m.fillStyle = pick(PAINT)
      m.strokeStyle = '#111'
      m.lineWidth = 8
      m.beginPath()
      m.arc(fx, fy, 90, 0, Math.PI * 2)
      m.fill()
      m.stroke()
      m.fillStyle = '#fff'
      for (const dx of [-32, 32]) {
        m.beginPath()
        m.arc(fx + dx, fy - 15, 22, 0, Math.PI * 2)
        m.fill()
        m.stroke()
        m.fillStyle = '#111'
        m.beginPath()
        m.arc(fx + dx + 6, fy - 12, 9, 0, Math.PI * 2)
        m.fill()
        m.fillStyle = '#fff'
      }
      m.beginPath()
      m.arc(fx, fy + 22, 40, 0.15 * Math.PI, 0.85 * Math.PI)
      m.stroke()
    }
    // bubble letters with an outline, a 3D shadow and a highlight
    const word = WORDS[(k * 3 + 1) % WORDS.length]
    m.font = `900 ${word.length > 4 ? 120 : 170}px "Arial Black", Impact, sans-serif`
    m.textAlign = 'center'
    m.textBaseline = 'middle'
    const wx = x0 + T / 2
    const wy = T * (0.55 + rnd() * 0.15)
    m.lineJoin = 'round'
    m.lineWidth = 26
    m.strokeStyle = '#111'
    m.strokeText(word, wx + 10, wy + 10)
    m.fillStyle = '#111'
    m.fillText(word, wx + 10, wy + 10)
    m.lineWidth = 18
    m.strokeStyle = '#fff'
    m.strokeText(word, wx, wy)
    const fill = m.createLinearGradient(0, wy - 80, 0, wy + 80)
    fill.addColorStop(0, pick(PAINT))
    fill.addColorStop(1, pick(PAINT))
    m.fillStyle = fill
    m.fillText(word, wx, wy)
    // drips and tags
    for (let i = 0; i < 18; i++) {
      m.fillStyle = pick(PAINT)
      const dx = x0 + rnd() * T
      const dy = rnd() * T * 0.7
      m.fillRect(dx, dy, 5, 30 + rnd() * 90)
      m.beginPath()
      m.arc(dx + 2.5, dy + 30 + rnd() * 90, 5, 0, Math.PI * 2)
      m.fill()
    }
    m.restore()
  }
  // a little brick texture showing through
  m.globalAlpha = 0.12
  m.fillStyle = '#000'
  for (let y = 0; y < T; y += 16) for (let x = (y / 16) % 2 ? 0 : 20; x < T * 4; x += 40) m.fillRect(x, y, 2, 16)
  for (let y = 0; y < T; y += 16) m.fillRect(0, y, T * 4, 2)
  m.globalAlpha = 1
  m.restore()
}
