// Flat ground: grass in the yards, paved sidewalks with a kerb, asphalt with lane lines and crosswalks,
// laneways, streetcar rails, parks. All from OSM centrelines; textures are tiled in world space. Built in chunks of
// 2 × 2 map tiles as the tiles stream in (world/tiles.ts): each chunk draws the ground of the streets near it, clipped
// to its own square, so neighbouring chunks meet exactly. The lawn under everything follows the camera.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { bbox, distSqPointSeg, triangulate, type Pt } from '../geom'
import { DATA, ROADS, type Road } from '../level'
import { GRAPHICS } from '../store'
import { onSky, type SkyState } from '../timeOfDay'
import { snowy } from './snow'
import { TILE } from '../tiling'
import { FOG_FAR, useDistanceCull } from './cull'
import { tiledTexture } from './facades'

// ---------- textures ----------
function textures() {
  const grass = tiledTexture(128, (c, rnd) => {
    c.fillStyle = '#7fa35a'
    c.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = rnd() < 0.5 ? 'rgba(60,95,40,0.35)' : 'rgba(170,200,110,0.3)'
      c.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 1 + rnd() * 3)
    }
  }, 3)
  const paving = tiledTexture(256, (c, rnd) => {
    c.fillStyle = '#bdb8b0'
    c.fillRect(0, 0, 256, 256)
    const n = 8 // 8 × 8 slabs per tile (tile = 4 m, slab = 0.5 m)
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const k = 214 + Math.floor(rnd() * 20)
        c.fillStyle = `rgb(${k},${k - 2},${k - 7})`
        c.fillRect(x * 32 + 1, y * 32 + 1, 30, 30)
      }
  }, 5)
  const asphalt = tiledTexture(128, (c, rnd) => {
    c.fillStyle = '#585d64'
    c.fillRect(0, 0, 128, 128)
    for (let i = 0; i < 2600; i++) {
      const k = rnd() < 0.5 ? 0 : 255
      c.fillStyle = `rgba(${k},${k},${k},${0.05 + rnd() * 0.06})`
      c.fillRect(rnd() * 128, rnd() * 128, 1, 1)
    }
  }, 7)
  // sharp ground at grazing angles costs fill rate: worth it on High, not on Low (or on GPU-less test runners)
  for (const t of [grass, paving, asphalt]) t.anisotropy = GRAPHICS === 'high' ? 4 : 1
  return { grass, paving, asphalt }
}

// ---------- geometry helpers ----------
type Buf = { pos: number[] }

/** Triangle facing up (+y), whatever order the corners come in. */
function upTri(out: Buf, a: number[], b: number[], c: number[]) {
  const cross = (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])
  const [p, q] = cross < 0 ? [b, c] : [c, b]
  out.pos.push(a[0], a[1], a[2], p[0], p[1], p[2], q[0], q[1], q[2])
}

function quad(out: Buf, A: number[], B: number[], C: number[], D: number[]) {
  upTri(out, A, B, C)
  upTri(out, A, C, D)
}

/** Strip of constant width along a polyline, with round joins where the gap on the outside of a bend would show. */
function ribbon(out: Buf, line: Pt[], width: number, y: number, caps = true) {
  const hw = width / 2
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    const len = Math.hypot(bx - ax, bz - az)
    if (len < 1e-3) continue
    const px = (-(bz - az) / len) * hw
    const pz = ((bx - ax) / len) * hw
    quad(out, [ax + px, y, az + pz], [ax - px, y, az - pz], [bx - px, y, bz - pz], [bx + px, y, bz + pz])
  }
  if (!caps) return
  for (let i = 0; i < line.length; i++) {
    const [x, z] = line[i]
    if (i > 0 && i < line.length - 1) {
      const [ax, az] = line[i - 1]
      const [bx, bz] = line[i + 1]
      const t1 = Math.atan2(z - az, x - ax)
      const t2 = Math.atan2(bz - z, bx - x)
      const turn = Math.abs(Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1)))
      if (hw * turn < 0.03) continue
    }
    const N = 8
    for (let k = 0; k < N; k++) {
      const a0 = (k / N) * Math.PI * 2
      const a1 = ((k + 1) / N) * Math.PI * 2
      upTri(out, [x, y, z], [x + Math.cos(a0) * hw, y, z + Math.sin(a0) * hw], [x + Math.cos(a1) * hw, y, z + Math.sin(a1) * hw])
    }
  }
}

function offsetLine(line: Pt[], off: number): Pt[] {
  return line.map((p, i) => {
    const a = line[Math.max(0, i - 1)]
    const b = line[Math.min(line.length - 1, i + 1)]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    return [p[0] - ((b[1] - a[1]) / len) * off, p[1] + ((b[0] - a[0]) / len) * off]
  })
}

/** Dashes of `dash` metres every `period` metres along a polyline; `from`: metres along the line it was cut from. */
function dashes(out: Buf, line: Pt[], width: number, y: number, dash: number, period: number, from = 0) {
  let phase = from % period
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    const len = Math.hypot(bx - ax, bz - az)
    if (len < 1e-3) continue
    const tx = (bx - ax) / len
    const tz = (bz - az) / len
    for (let s = -phase; s < len; s += period) {
      const s0 = Math.max(0, s)
      const s1 = Math.min(len, s + dash)
      if (s1 > s0) ribbon(out, [[ax + tx * s0, az + tz * s0], [ax + tx * s1, az + tz * s1]], width, y, false)
    }
    phase = (phase + len) % period
  }
}

const MAIN = ROADS.filter((r) => r.kind === 'secondary')
/** The lawn under everything: a square this wide around the camera, reaching past the fog to the skyline shell. */
const LAWN = Math.ceil((FOG_FAR + 700) * 2)
/** The grass texture repeats every this many metres; the lawn moves in whole repeats so it never swims. */
const GRASS_TILE = 6

/** Whether a point is within `pad(r)` metres of any of `roads` (bounding boxes first, then the segments). */
function nearAny(roads: Road[], pad: (r: Road) => number) {
  const boxes = roads.map((r) => ({ r, b: bbox(r.line), d: pad(r) }))
  return ([x, z]: Pt) =>
    boxes.some(
      ({ r, b, d }) =>
        x > b.minX - d &&
        x < b.maxX + d &&
        z > b.minZ - d &&
        z < b.maxZ + d &&
        r.line.some((_, i) => i > 0 && distSqPointSeg(x, z, r.line[i - 1][0], r.line[i - 1][1], r.line[i][0], r.line[i][1]) < d * d),
    )
}

/** The parts of `line` (resampled every 2 m) that lie within `d` metres of one of `roads`. */
function runsNear(line: Pt[], roads: Road[], d: number): Pt[][] {
  const lb = bbox(line)
  const boxes = roads.map((r) => bbox(r.line))
  if (!boxes.some((b) => lb.minX < b.maxX + d && lb.maxX > b.minX - d && lb.minZ < b.maxZ + d && lb.maxZ > b.minZ - d)) return []
  return runs(line, nearAny(roads, () => d))
}

/** The parts of `line` (resampled every 2 m) where `keep` holds. */
function runs(line: Pt[], keep: (p: Pt) => boolean): Pt[][] {
  const near = keep
  const runs: Pt[][] = []
  let cur: Pt[] = []
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2))
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const p: Pt = [ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]
      if (near(p)) cur.push(p)
      else if (cur.length) {
        if (cur.length > 1) runs.push(cur)
        cur = []
      }
    }
  }
  if (cur.length > 1) runs.push(cur)
  return runs.map(straighten)
}

/** Drop the resampled points that lie on a straight stretch (keeps the ribbons' triangle count down). */
function straighten(line: Pt[]): Pt[] {
  if (line.length < 3) return line
  const out: Pt[] = [line[0]]
  for (let i = 1; i < line.length - 1; i++) {
    const a = out[out.length - 1]
    const b = line[i]
    const c = line[i + 1]
    const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const ac = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1
    if (Math.abs(cross) / ac > 0.05) out.push(b)
  }
  out.push(line[line.length - 1])
  return out
}

function segIntersect(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = [b[0] - a[0], b[1] - a[1]]
  const s = [d[0] - c[0], d[1] - c[1]]
  const den = r[0] * s[1] - r[1] * s[0]
  if (Math.abs(den) < 1e-9) return null
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [a[0] + r[0] * t, a[1] + r[1] * t] : null
}

/** Direction of a road at its point nearest p. */
function dirAt(road: Road, p: Pt): Pt {
  let best = Infinity
  let dir: Pt = [1, 0]
  for (let i = 1; i < road.line.length; i++) {
    const [ax, az] = road.line[i - 1]
    const [bx, bz] = road.line[i]
    const len = Math.hypot(bx - ax, bz - az) || 1
    const mx = (ax + bx) / 2
    const mz = (az + bz) / 2
    const d = Math.hypot(mx - p[0], mz - p[1]) - len / 2
    if (d < best) {
      best = d
      dir = [(bx - ax) / len, (bz - az) / len]
    }
  }
  return dir
}

/** Ladder crosswalk across `road` at `p`: bars along the road, laid out across its width. */
function crosswalk(out: Buf, p: Pt, dir: Pt, width: number, y: number) {
  const n: Pt = [-dir[1], dir[0]]
  const half = width / 2 - 0.4
  for (let o = -half; o <= half; o += 0.9) {
    const cx = p[0] + n[0] * o
    const cz = p[1] + n[1] * o
    ribbon(out, [[cx - dir[0] * 1.5, cz - dir[1] * 1.5], [cx + dir[0] * 1.5, cz + dir[1] * 1.5]], 0.45, y, false)
  }
}

function geometry(b: Buf, uvScale: number) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3))
  const n = new Float32Array(b.pos.length)
  const uv = new Float32Array((b.pos.length / 3) * 2)
  for (let i = 0, j = 0; i < b.pos.length; i += 3, j += 2) {
    n[i + 1] = 1
    uv[j] = b.pos[i] / uvScale
    uv[j + 1] = b.pos[i + 2] / uvScale
  }
  g.setAttribute('normal', new THREE.BufferAttribute(n, 3))
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2))
  return g
}

const layer = (opts: THREE.MeshStandardMaterialParameters, offset: number) =>
  new THREE.MeshStandardMaterial({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -offset, polygonOffsetUnits: -offset * 2, ...opts })

/** Keep only the parts of each triangle inside [x0, x1] × [z0, z1] (clipped polygons re-fanned into triangles). */
function clipTo(b: Buf, x0: number, z0: number, x1: number, z1: number): Buf {
  const out: Buf = { pos: [] }
  const P = b.pos
  type V = [number, number, number]
  const edge = (poly: V[], inside: (v: V) => boolean, cut: (a: V, c: V) => V) => {
    const res: V[] = []
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const c = poly[(i + 1) % poly.length]
      const ia = inside(a)
      const ic = inside(c)
      if (ia) res.push(a)
      if (ia !== ic) res.push(cut(a, c))
    }
    return res
  }
  const atX = (x: number) => (a: V, c: V): V => {
    const t = (x - a[0]) / (c[0] - a[0])
    return [x, a[1], a[2] + (c[2] - a[2]) * t]
  }
  const atZ = (z: number) => (a: V, c: V): V => {
    const t = (z - a[2]) / (c[2] - a[2])
    return [a[0] + (c[0] - a[0]) * t, a[1], z]
  }
  for (let i = 0; i < P.length; i += 9) {
    let poly: V[] = [
      [P[i], P[i + 1], P[i + 2]],
      [P[i + 3], P[i + 4], P[i + 5]],
      [P[i + 6], P[i + 7], P[i + 8]],
    ]
    const xs = [poly[0][0], poly[1][0], poly[2][0]]
    const zs = [poly[0][2], poly[1][2], poly[2][2]]
    if (Math.max(...xs) <= x0 || Math.min(...xs) >= x1 || Math.max(...zs) <= z0 || Math.min(...zs) >= z1) continue
    if (Math.min(...xs) < x0) poly = edge(poly, (v) => v[0] >= x0, atX(x0))
    if (Math.max(...xs) > x1) poly = edge(poly, (v) => v[0] <= x1, atX(x1))
    if (Math.min(...zs) < z0) poly = edge(poly, (v) => v[2] >= z0, atZ(z0))
    if (Math.max(...zs) > z1) poly = edge(poly, (v) => v[2] <= z1, atZ(z1))
    // the clipped polygon keeps the triangle's winding, so a fan keeps it facing up
    for (let k = 1; k + 1 < poly.length; k++) out.pos.push(...poly[0], ...poly[k], ...poly[k + 1])
  }
  return out
}

type Crossing = { p: Pt; dm: Pt; dOther: Pt; mw: number; ow: number }
let crossings: Crossing[] | null = null
/** Where a main street meets another street (map-wide, worked out once): each gets crosswalks on its four arms. */
function allCrossings() {
  if (crossings) return crossings
  crossings = []
  const others = ROADS.filter((r) => r.w >= 7)
  const done: Pt[] = []
  for (const m of MAIN)
    for (const o of others) {
      if (o === m || (o.name && o.name === m.name)) continue
      for (let i = 1; i < m.line.length; i++)
        for (let j = 1; j < o.line.length; j++) {
          const p = segIntersect(m.line[i - 1], m.line[i], o.line[j - 1], o.line[j])
          if (!p || done.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 6)) continue
          done.push(p)
          crossings.push({ p, dm: dirAt(m, p), dOther: dirAt(o, p), mw: m.w, ow: o.w })
        }
    }
  return crossings
}

let shared: { tex: ReturnType<typeof textures>; mats: THREE.Material[] } | null = null
/** One set of textures and materials for every tile, in layer order (see `layers` below). */
function sharedMaterials() {
  if (!shared) {
    const tex = textures()
    shared = {
      tex,
      mats: [
        layer({ map: tex.paving, color: 0xb8b4ae }, 0.5),
        layer({ map: tex.grass, color: 0xa8c98a }, 1),
        layer({ map: tex.paving }, 1),
        layer({ color: 0xd9dcdf }, 2),
        layer({ map: tex.asphalt, color: 0xc8c8c8 }, 2),
        layer({ map: tex.asphalt }, 3),
        layer({ color: 0x9aa1aa, metalness: 0.6, roughness: 0.4 }, 4),
        layer({ color: 0xe8c43a }, 4),
        layer({ color: 0xf2f2ee }, 4),
      ],
    }
    const mats = shared.mats as THREE.MeshStandardMaterial[]
    const base = mats.map((m, i) => {
      snowy(m, SNOW_ON[i])
      return { color: m.color.clone(), rough: m.roughness }
    })
    onSky((s) => mats.forEach((m, i) => groundWeather(m, base[i].color, base[i].rough, s)))
  }
  return shared
}

/** How much lying snow shows on each layer (frontage, yards, sidewalks, kerbs, lanes, roads, rails, lines). */
const SNOW_ON = [0.85, 1, 0.55, 1, 0.9, 0.25, 0, 0.3, 0.3]

/** Rain darkens the ground and makes it shine (colour and roughness); lying snow is in the shader (snowy()). */
function groundWeather(m: THREE.MeshStandardMaterial, color: THREE.Color, rough: number, s: SkyState) {
  m.color.copy(color).multiplyScalar(1 - 0.3 * s.wet * (1 - s.cover))
  m.roughness = rough + (Math.min(rough, 0.3) - rough) * s.wet * (1 - s.cover)
}
/** Texture repeat (metres) per layer, in the same order as the materials. */
const UV_SCALE = [4, 6, 4, 4, 8, 8, 1, 1, 1]

/** How far a street's ground reaches from its centreline (the widest: main-street sidewalks into the shopfronts). */
const REACH = 40

/** Ground chunks are this many map tiles square (fewer, bigger meshes: nine layers each is nine draw calls). */
const CHUNK = 2
/** The ground chunk a map tile belongs to. */
export const groundChunk = (tileKey: string) => {
  const [i, j] = tileKey.split('_').map(Number)
  return `${Math.floor(i / CHUNK)}_${Math.floor(j / CHUNK)}`
}

type Box = { minX: number; maxX: number; minZ: number; maxZ: number }

/**
 * The stretches of `line` that come near `box`: runs of whole segments that touch it, plus one segment either side
 * so every vertex inside keeps both its neighbours (offset lines and joins then come out exactly as for the whole
 * line, and neighbouring chunks meet). `from`: metres along `line` where the stretch starts.
 */
function stretchesNear(line: Pt[], box: Box): { line: Pt[]; from: number }[] {
  const out: { line: Pt[]; from: number }[] = []
  const hits = (i: number) => {
    const [ax, az] = line[i - 1]
    const [bx, bz] = line[i]
    return Math.max(ax, bx) > box.minX && Math.min(ax, bx) < box.maxX && Math.max(az, bz) > box.minZ && Math.min(az, bz) < box.maxZ
  }
  let along = 0
  const at: number[] = [0]
  for (let i = 1; i < line.length; i++) at.push((along += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])))
  for (let i = 1; i < line.length; i++) {
    if (!hits(i)) continue
    let j = i
    while (j + 1 < line.length && hits(j + 1)) j++
    const a = Math.max(0, i - 2)
    const b = Math.min(line.length - 1, j + 1)
    out.push({ line: line.slice(a, b + 1), from: at[a] })
    i = j
  }
  return out
}

// worked out once per street, from the whole street: where its sidewalk widens near a main street, and where
// its lane markings run (not through intersections)
const sideRuns = new Map<Road, Pt[][]>()
const markingRuns = new Map<Road, Pt[][]>()
function sideRunsOf(r: Road) {
  let v = sideRuns.get(r)
  if (!v) sideRuns.set(r, (v = runsNear(r.line, MAIN, 32)))
  return v
}
function markingRunsOf(r: Road) {
  let v = markingRuns.get(r)
  if (!v) {
    const crossing = nearAny(
      ROADS.filter((o) => o.w >= 7 && o !== r && !(o.name && o.name === r.name)),
      (o) => o.w / 2 + 3,
    )
    markingRuns.set(r, (v = runs(r.line, (p) => !crossing(p))))
  }
  return v
}

/** The ground of one chunk: every layer, clipped to the chunk's square. Streets are cut to the stretches near it. */
export function chunkGround(ci: number, cj: number) {
  const x0 = ci * CHUNK * TILE
  const z0 = cj * CHUNK * TILE
  const x1 = x0 + CHUNK * TILE
  const z1 = z0 + CHUNK * TILE
  const box: Box = { minX: x0 - REACH, maxX: x1 + REACH, minZ: z0 - REACH, maxZ: z1 + REACH }
  const near = (b: Box) => b.maxX > box.minX && b.minX < box.maxX && b.maxZ > box.minZ && b.minZ < box.maxZ
  const [apron, park, side, kerb, lane, road, rail, yellow, white]: Buf[] = Array.from({ length: 9 }, () => ({ pos: [] }))
  for (const r of ROADS) {
    if (!near(bbox(r.line))) continue
    const parts = stretchesNear(r.line, box)
    if (r.kind === 'service' || r.kind === 'pedestrian') {
      // laneways: garage pads and back lots of concrete either side, not lawn
      for (const { line } of parts) {
        ribbon(apron, line, r.w + 7, 0.008)
        ribbon(lane, line, r.w, 0.015)
      }
      continue
    }
    // main streets: the sidewalk runs on into set-back shopfronts, plazas and lots, paved up to the buildings;
    // side streets get the same where they meet a main street (shops wrap the corner), lawns further along
    for (const { line } of parts) {
      ribbon(side, line, r.w + (r.kind === 'secondary' ? 44 : 7), 0.01)
      ribbon(kerb, line, r.w + 0.5, 0.013)
      ribbon(road, line, r.w, 0.02)
    }
    if (r.kind !== 'secondary')
      for (const run of sideRunsOf(r)) for (const { line } of stretchesNear(run, box)) ribbon(side, line, r.w + 20, 0.01)
    if (r.kind === 'secondary') {
      // double yellow centre line, dashed white lane lines, painted up to the crosswalks, not through intersections
      for (const run of markingRunsOf(r))
        for (const { line, from } of stretchesNear(run, box)) {
          for (const o of [-0.16, 0.16]) ribbon(yellow, offsetLine(line, o), 0.11, 0.025, false)
          for (const o of [-r.w / 4, r.w / 4]) dashes(white, offsetLine(line, o), 0.12, 0.025, 3, 9, from)
        }
    }
  }
  for (const c of allCrossings()) {
    const [px, pz] = c.p
    if (!near({ minX: px, maxX: px, minZ: pz, maxZ: pz })) continue
    for (const sgn of [1, -1]) {
      const at = c.ow / 2 + 2.2
      crosswalk(white, [px + c.dm[0] * at * sgn, pz + c.dm[1] * at * sgn], c.dm, c.mw, 0.026)
      const at2 = c.mw / 2 + 2.2
      crosswalk(white, [px + c.dOther[0] * at2 * sgn, pz + c.dOther[1] * at2 * sgn], c.dOther, c.ow, 0.026)
    }
  }
  for (const t of DATA.tracks)
    if (near(bbox(t)))
      for (const { line } of stretchesNear(t, box)) for (const off of [-0.72, 0.72]) ribbon(rail, offsetLine(line, off), 0.09, 0.03, false)
  for (const p of DATA.parks) {
    if (!near(bbox(p.poly))) continue
    for (const [a, b, c] of triangulate(p.poly))
      upTri(park, [p.poly[a][0], 0.012, p.poly[a][1]], [p.poly[b][0], 0.012, p.poly[b][1]], [p.poly[c][0], 0.012, p.poly[c][1]])
  }
  // Nathan Phillips Square: paved edge to edge, with its lawns on top
  const sq = DATA.square
  if (sq && near(bbox(sq.plaza))) {
    const flat = (out: Buf, r: Pt[], y: number) => {
      for (const [a, b, c] of triangulate(r)) upTri(out, [r[a][0], y, r[a][1]], [r[b][0], y, r[b][1]], [r[c][0], y, r[c][1]])
    }
    flat(side, sq.plaza, 0.0095)
    // (well above the paving: the two at nearly one height flicker in the overhead map)
    for (const l of sq.lawns) flat(park, l, 0.03)
  }
  return [apron, park, side, kerb, lane, road, rail, yellow, white].map((b, k) => {
    const clipped = clipTo(b, x0, z0, x1, z1)
    return clipped.pos.length ? geometry(clipped, UV_SCALE[k]) : null
  })
}

/** One chunk's ground (key from groundChunk). */
export function GroundChunk({ k }: { k: string }) {
  const geos = useMemo(() => {
    const [i, j] = k.split('_').map(Number)
    return chunkGround(i, j)
  }, [k])
  const refs = useRef<(THREE.Mesh | null)[]>([])
  useDistanceCull(() => refs.current, [geos])
  useEffect(() => () => geos.forEach((g) => g?.dispose()), [geos])
  const { mats } = sharedMaterials()
  return (
    <group>
      {geos.map((g, n) =>
        g ? (
          <mesh
            key={n}
            ref={(m) => {
              refs.current[n] = m
            }}
            geometry={g}
            material={mats[n]}
            receiveShadow
          />
        ) : null,
      )}
    </group>
  )
}

/** The lawn under everything: a fixed square around the camera, moved in whole texture repeats. */
export function Lawn() {
  const grassMat = useMemo(() => {
    const t = textures().grass
    t.repeat.set(LAWN / GRASS_TILE, LAWN / GRASS_TILE)
    // pushed back in depth as well as down: paving 1 cm above it must always win
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 })
    const white = new THREE.Color(0xffffff)
    snowy(m, 1)
    onSky((s) => groundWeather(m, white, 1, s))
    return m
  }, [])
  const ref = useRef<THREE.Mesh>(null)
  useFrame(({ camera }) => {
    const m = ref.current
    if (!m) return
    m.position.x = Math.round(camera.position.x / GRASS_TILE) * GRASS_TILE
    m.position.z = Math.round(camera.position.z / GRASS_TILE) * GRASS_TILE
  })
  // the lawn sits below the paved layers, in small triangles and pushed back in depth: one huge quad has too
  // little depth precision to lose to a sidewalk 1 cm above it, and showed through as grass strips. Drawn after
  // everything else opaque, so the depth test throws away the lawn wherever paving, roads or buildings already
  // cover it instead of shading it and then painting over it.
  return (
    <mesh ref={ref} rotation-x={-Math.PI / 2} position-y={-0.04} material={grassMat} receiveShadow renderOrder={1} frustumCulled={false}>
      <planeGeometry args={[LAWN, LAWN, 48, 48]} />
    </mesh>
  )
}
