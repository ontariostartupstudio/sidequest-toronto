// Flat ground: grass in the yards, paved sidewalks with a kerb, asphalt with lane lines and crosswalks,
// laneways, streetcar rails, parks. All from OSM centrelines; textures are tiled in world space.

import { useMemo } from 'react'
import * as THREE from 'three'
import { bbox, distSqPointSeg, triangulate, type Pt } from '../geom'
import { CENTRE, DATA, HALF_LENGTH, ROADS, type Road } from '../level'
import { GRAPHICS } from '../store'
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

/** Dashes of `dash` metres every `period` metres along a polyline. */
function dashes(out: Buf, line: Pt[], width: number, y: number, dash: number, period: number) {
  let phase = 0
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
/** the lawn under everything reaches past the skyline shell */
const LAWN = Math.ceil((HALF_LENGTH + 700) * 2)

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

export function Ground() {
  const { meshes } = useMemo(() => {
    const tex = textures()
    const side: Buf = { pos: [] }
    const kerb: Buf = { pos: [] }
    const lane: Buf = { pos: [] }
    const road: Buf = { pos: [] }
    const white: Buf = { pos: [] }
    const yellow: Buf = { pos: [] }
    const rail: Buf = { pos: [] }
    const park: Buf = { pos: [] }
    const apron: Buf = { pos: [] }
    for (const r of ROADS) {
      if (r.kind === 'service' || r.kind === 'pedestrian') {
        // laneways: garage pads and back lots of concrete either side, not lawn
        ribbon(apron, r.line, r.w + 7, 0.008)
        ribbon(lane, r.line, r.w, 0.015)
        continue
      }
      // main streets: the sidewalk runs on into set-back shopfronts, plazas and lots, paved up to the buildings;
      // side streets get the same where they meet a main street (shops wrap the corner), lawns further along
      ribbon(side, r.line, r.w + (r.kind === 'secondary' ? 44 : 7), 0.01)
      if (r.kind !== 'secondary') for (const run of runsNear(r.line, MAIN, 32)) ribbon(side, run, r.w + 20, 0.01)
      ribbon(kerb, r.line, r.w + 0.5, 0.013)
      ribbon(road, r.line, r.w, 0.02)
      if (r.kind === 'secondary') {
        // double yellow centre line, dashed white lane lines
        // painted up to the crosswalks, not through the intersection
        const crossing = nearAny(
          ROADS.filter((o) => o.w >= 7 && o !== r && !(o.name && o.name === r.name)),
          (o) => o.w / 2 + 3,
        )
        for (const run of runs(r.line, (p) => !crossing(p))) {
          for (const o of [-0.16, 0.16]) ribbon(yellow, offsetLine(run, o), 0.11, 0.025, false)
          for (const o of [-r.w / 4, r.w / 4]) dashes(white, offsetLine(run, o), 0.12, 0.025, 3, 9)
        }
      }
    }
    // crosswalks where a main street meets another street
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
            const dm = dirAt(m, p)
            const dOther = dirAt(o, p)
            for (const sgn of [1, -1]) {
              const at = o.w / 2 + 2.2
              crosswalk(white, [p[0] + dm[0] * at * sgn, p[1] + dm[1] * at * sgn], dm, m.w, 0.026)
              const at2 = m.w / 2 + 2.2
              crosswalk(white, [p[0] + dOther[0] * at2 * sgn, p[1] + dOther[1] * at2 * sgn], dOther, o.w, 0.026)
            }
          }
      }
    for (const t of DATA.tracks) for (const off of [-0.72, 0.72]) ribbon(rail, offsetLine(t, off), 0.09, 0.03, false)
    for (const p of DATA.parks)
      for (const [a, b, c] of triangulate(p.poly))
        upTri(park, [p.poly[a][0], 0.012, p.poly[a][1]], [p.poly[b][0], 0.012, p.poly[b][1]], [p.poly[c][0], 0.012, p.poly[c][1]])
    const meshes = [
      { geo: geometry(apron, 4), mat: layer({ map: tex.paving, color: 0xb8b4ae }, 0.5) },
      { geo: geometry(park, 6), mat: layer({ map: tex.grass, color: 0xa8c98a }, 1) },
      { geo: geometry(side, 4), mat: layer({ map: tex.paving }, 1) },
      { geo: geometry(kerb, 4), mat: layer({ color: 0xd9dcdf }, 2) },
      { geo: geometry(lane, 8), mat: layer({ map: tex.asphalt, color: 0xc8c8c8 }, 2) },
      { geo: geometry(road, 8), mat: layer({ map: tex.asphalt }, 3) },
      { geo: geometry(rail, 1), mat: layer({ color: 0x9aa1aa, metalness: 0.6, roughness: 0.4 }, 4) },
      { geo: geometry(yellow, 1), mat: layer({ color: 0xe8c43a }, 4) },
      { geo: geometry(white, 1), mat: layer({ color: 0xf2f2ee }, 4) },
    ]
    return { meshes, tex }
  }, [])
  const grassMat = useMemo(() => {
    const t = textures().grass
    t.repeat.set(LAWN / 6, LAWN / 6)
    // pushed back in depth as well as down: paving 1 cm above it must always win
    return new THREE.MeshStandardMaterial({ map: t, roughness: 1, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 })
  }, [])
  return (
    <group>
      {/* the lawn sits below the paved layers, in small triangles and pushed back in depth: one huge quad has too
          little depth precision to lose to a sidewalk 1 cm above it, and showed through as grass strips */}
      {/* drawn after everything else opaque, so the depth test throws away the lawn wherever paving, roads or
          buildings already cover it instead of shading it and then painting over it */}
      <mesh rotation-x={-Math.PI / 2} position={[CENTRE[0], -0.04, CENTRE[1]]} material={grassMat} receiveShadow renderOrder={1}>
        <planeGeometry args={[LAWN, LAWN, 48, 48]} />
      </mesh>
      {meshes.map((m, i) => (
        <mesh key={i} geometry={m.geo} material={m.mat} receiveShadow />
      ))}
    </group>
  )
}
