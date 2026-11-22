// Buildings extruded from the City's real footprints: textured facades (shopfronts on the ground floor of the
// main street), a cornice at the roofline, flat gravel roofs, bay-and-gable houses on the side streets, and shop
// awnings on main-street frontages. Drawn a map tile at a time (world/tiles.ts streams them): each tile's buildings
// are one mesh with the one shared material (see buildingMaterial.ts); the playable ones still fade out of the
// camera's way, one by one, through the fade texture.

import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import { offsetRing, pointInRing, triangulate, type Pt, type Ring } from '../geom'
import type { House } from '../houses'
import { DATA } from '../level'
import type { TileData } from '../tiling'
import { bindSky, nightness } from '../timeOfDay'
import { batchedBuildingMaterial, facadeAtlas } from './buildingMaterial'
import { useDistanceCull } from './cull'
import { facadeKind, paletteFor, TILE_H, TILE_W, type FacadeKind } from './facades'
import { buildingFade, hash, initFades, tapTargets } from './registry'
import { decalAtlas, MURAL_TILE } from './signs'

const ROOF = new THREE.Color(0xb7b3ab)
const ROOF_BACK = new THREE.Color(0x7a5a4a)
const GLASS = new THREE.Color(0x3d4f60)
/** asphalt shingles */
const ROOFS = [0x4a4a4e, 0x5a4f48, 0x3f4650, 0x6a5e55].map((c) => new THREE.Color(c))
/** painted gable fronts: Toronto's cream, white, teal, oxblood and slate */
const GABLE_PAINT = [0xefe6d2, 0xf4f1ea, 0x5f8f8a, 0x7a2f2a, 0x6f7f8f, 0xd9b45a].map((c) => new THREE.Color(c))
const TRIM_LIGHT = new THREE.Color(0xeee7d9)
const TRIM_DARK = new THREE.Color(0x8d8a85)
const TRIM_HOUSE = new THREE.Color(0xf6f3ec)

function look(b: { h: number }, key: string, house: boolean) {
  const kind: FacadeKind = house ? 'house' : facadeKind(b.h)
  const pal = paletteFor(kind)
  const wall = pal[Math.floor(hash(key) * pal.length)]
  return { kind, wall }
}

/**
 * Builds a batch of buildings into one stream. Walls sample the current building's facade slot in the atlas; roofs,
 * cornices and trim sample the white slot and carry their colour per vertex. `begin` starts each building.
 */
class PrismBuilder {
  private pos: number[] = []
  private nrm: number[] = []
  private uvs: number[] = []
  private col: number[] = []
  private tiles: number[] = []
  private bidv: number[] = []
  private bidTri: number[] = []
  private bid = -1
  private tile: [number, number] = [0, 0]
  constructor(private white: [number, number]) {}

  begin(bid: number, tile: [number, number]) {
    this.bid = bid
    this.tile = tile
  }

  building(poly: Ring, h: number, u0: number, trim: THREE.Color) {
    this.walls(poly, 0, h, u0, true)
    const corniceH = h > 6 ? 0.45 : 0
    if (corniceH) {
      const out = offsetRing(poly, 0.22)
      this.walls(out, h - corniceH, h + 0.05, 0, false, trim)
      this.cap(out, h + 0.05, trim)
      this.cap(poly, h + 0.06, ROOF)
    } else this.cap(poly, h, ROOF)
  }

  /** A bay-and-gable house (terrace): walls to the eaves, a gable per house facing the street, bays and porches. */
  house(poly: Ring, h: number, H: House, u0: number, trim: THREE.Color) {
    this.walls(poly, 0, H.eave, u0, true)
    const at = (pu: number, pv: number, y: number): number[] => [
      H.o[0] + H.u[0] * pu + H.v[0] * pv,
      y,
      H.o[1] + H.u[1] * pu + H.v[1] * pv,
      0,
      0,
    ]
    const up = [0, 1, 0]
    const U = [H.u[0], 0, H.u[1]]
    const V = [H.v[0], 0, H.v[1]]
    const add = (a: number[], b: number[]) => a.map((x, i) => x + b[i])
    const neg = (a: number[]) => a.map((x) => -x)
    const roof = ROOFS[Math.floor(H.seed * ROOFS.length)]
    const paint = GABLE_PAINT[Math.floor(((H.seed * 7) % 1) * GABLE_PAINT.length)]
    const unitW = (H.u1 - H.u0) / H.units
    const ov = 0.3
    for (let k = 0; k < H.units; k++) {
      const uL = H.u0 + k * unitW - (k === 0 ? 0.2 : 0)
      const uR = H.u0 + (k + 1) * unitW + (k === H.units - 1 ? 0.2 : 0)
      const uc = H.u0 + (k + 0.5) * unitW
      const e = H.eave - (k === 0 || k === H.units - 1 ? 0.12 : 0)
      const f = -ov
      const bk = H.depth + ov
      this.face([at(uL, f, e), at(uc, f, h), at(uc, bk, h), at(uL, bk, e)], add(up, neg(U)), roof)
      this.face([at(uc, f, h), at(uR, f, e), at(uR, bk, e), at(uc, bk, h)], add(up, U), roof)
      // gable ends: painted at the front, brick-dark at the back
      this.face([at(uL + 0.2, 0, H.eave), at(uR - 0.2, 0, H.eave), at(uc, 0, h - 0.05)], neg(V), paint)
      this.face([at(uL + 0.2, H.depth, H.eave), at(uR - 0.2, H.depth, H.eave), at(uc, H.depth, h - 0.05)], V, ROOF_BACK)
      // white bargeboard along the front of the roof, and an attic window in the gable
      const bb = f - 0.02
      this.face([at(uL, bb, e - 0.2), at(uc, bb, h - 0.2), at(uc, bb, h + 0.02), at(uL, bb, e + 0.02)], neg(V), trim)
      this.face([at(uc, bb, h - 0.2), at(uR, bb, e - 0.2), at(uR, bb, e + 0.02), at(uc, bb, h + 0.02)], neg(V), trim)
      const rise = h - H.eave
      if (rise > 1.6) {
        const w0 = H.eave + 0.35
        const w1 = H.eave + Math.min(1.5, rise - 0.7)
        this.face([at(uc - 0.5, -0.03, w0 - 0.08), at(uc + 0.5, -0.03, w0 - 0.08), at(uc + 0.5, -0.03, w1 + 0.08), at(uc - 0.5, -0.03, w1 + 0.08)], neg(V), trim)
        this.face([at(uc - 0.38, -0.05, w0), at(uc + 0.38, -0.05, w0), at(uc + 0.38, -0.05, w1), at(uc - 0.38, -0.05, w1)], neg(V), GLASS)
      }
    }
    const bayTop = Math.min(H.eave - 0.15, 6.5)
    for (const bay of H.bays) {
      this.walls(bay, 0, bayTop, 0, true)
      this.cap(offsetRing(bay, 0.12), bayTop + 0.18, trim)
      this.walls(offsetRing(bay, 0.12), bayTop, bayTop + 0.18, 0, false, trim)
    }
    for (const p of H.porches) {
      this.walls(p.ring, 2.75, 2.95, 0, false, trim)
      this.cap(p.ring, 2.95, roof)
      for (const [x, z] of p.posts) {
        const r = 0.07
        this.walls([[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]], 0, 2.75, 0, false, trim)
      }
    }
  }

  /** A flat polygon (3 or 4 corners, any order) in the plain group, facing `hint`. */
  private face(pts: number[][], hint: number[], color: THREE.Color) {
    const [a, b, c] = pts
    const n = [
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    ]
    const l = Math.hypot(n[0], n[1], n[2]) || 1
    const s = n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0 ? -1 / l : 1 / l
    const nrm = n.map((x) => x * s)
    this.tri(pts[0], pts[1], pts[2], nrm, color)
    if (pts.length === 4) this.tri(pts[0], pts[2], pts[3], nrm, color)
  }

  private walls(poly: Ring, base: number, top: number, u0: number, textured: boolean, color?: THREE.Color) {
    let along = u0
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]
      const b = poly[(i + 1) % poly.length]
      const dx = b[0] - a[0]
      const dz = b[1] - a[1]
      const len = Math.hypot(dx, dz)
      if (len < 1e-3) continue
      let nx = dz / len
      let nz = -dx / len
      if (pointInRing((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05, poly)) {
        nx = -nx
        nz = -nz
      }
      const ua = along / TILE_W
      const ub = (along + len) / TILE_W
      const q = [
        [a[0], base, a[1], ua, base / TILE_H],
        [b[0], base, b[1], ub, base / TILE_H],
        [b[0], top, b[1], ub, top / TILE_H],
        [a[0], top, a[1], ua, top / TILE_H],
      ]
      for (const [i0, i1, i2] of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        if (textured) this.tri(q[i0], q[i1], q[i2], [nx, 0, nz], null)
        else this.tri(q[i0], q[i1], q[i2], [nx, 0, nz], color!)
      }
      along += len
    }
  }

  private cap(poly: Ring, y: number, color: THREE.Color) {
    for (const [i0, i1, i2] of triangulate(poly)) {
      const v = (k: number) => [poly[k][0], y, poly[k][1], 0, 0]
      this.tri(v(i0), v(i1), v(i2), [0, 1, 0], color)
    }
  }

  /** One triangle facing `nrm`: textured with the facade (color null) or plain in `color`. */
  private tri(a: number[], b: number[], c: number[], nrm: number[], color: THREE.Color | null) {
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1])
    const cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])
    const cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const order = cx * nrm[0] + cy * nrm[1] + cz * nrm[2] >= 0 ? [a, b, c] : [a, c, b]
    const tile = color ? this.white : this.tile
    for (const v of order) {
      this.pos.push(v[0], v[1], v[2])
      this.nrm.push(nrm[0], nrm[1], nrm[2])
      this.uvs.push(color ? 0 : v[3], color ? 0 : v[4])
      if (color) this.col.push(color.r, color.g, color.b)
      else this.col.push(1, 1, 1)
      this.tiles.push(tile[0], tile[1])
      this.bidv.push(this.bid)
    }
    this.bidTri.push(this.bid)
  }

  get empty() {
    return this.pos.length === 0
  }

  /** The geometry, and which playable building each triangle belongs to (-1: context). */
  build() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uvs, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3))
    g.setAttribute('aTile', new THREE.Float32BufferAttribute(this.tiles, 2))
    g.setAttribute('aBid', new THREE.Float32BufferAttribute(this.bidv, 1))
    g.computeBoundingSphere()
    return { geo: g, bids: Int32Array.from(this.bidTri) }
  }
}

// ---------- one material for every tile's buildings ----------
let shared: { atlas: ReturnType<typeof facadeAtlas>; material: THREE.Material } | null = null
function sharedMaterial() {
  if (!shared) {
    const atlas = facadeAtlas()
    shared = { atlas, material: batchedBuildingMaterial(atlas, initFades(DATA.buildingCount)) }
  }
  return shared
}

// ---------- a tile's buildings: the playable ones in one mesh (they fade), the blocks around in another ----------
function Batches({ t }: { t: TileData }) {
  const list = useMemo(() => {
    const { atlas } = sharedMaterial()
    const core = new PrismBuilder(atlas.white)
    const ctx = new PrismBuilder(atlas.white)
    for (const b of t.buildings) {
      const pb = b.bid >= 0 ? core : ctx
      const { kind, wall } = look(b, b.key, !!b.house || !!b.side)
      pb.begin(b.bid, atlas.slot(kind, wall))
      const u0 = Math.floor(hash(b.key + 'u') * 4) * 3
      if (b.house) pb.house(b.poly, b.h, b.house, u0, TRIM_HOUSE)
      else pb.building(b.poly, b.h, u0, kind === 'brick' ? TRIM_LIGHT : TRIM_DARK)
    }
    return [core, ctx].flatMap((pb, i) => (pb.empty ? [] : [{ core: i === 0, ...pb.build() }]))
  }, [t])
  const refs = useRef<(THREE.Mesh | null)[]>([])
  useDistanceCull(() => refs.current, [list])
  useEffect(() => {
    const meshes = refs.current.slice(0, list.length).filter((m): m is THREE.Mesh => !!m)
    const core = meshes.filter((m) => m.userData.core)
    const ctx = meshes.filter((m) => !m.userData.core)
    buildingFade.meshes.push(...core)
    tapTargets.push(...ctx)
    return () => {
      for (const m of core) buildingFade.meshes.splice(buildingFade.meshes.indexOf(m), 1)
      for (const m of ctx) tapTargets.splice(tapTargets.indexOf(m), 1)
      for (const b of list) b.geo.dispose()
    }
  }, [list])
  const { material } = sharedMaterial()
  return (
    <group>
      {list.map((b, i) => (
        <mesh
          key={i}
          ref={(m) => {
            refs.current[i] = m
          }}
          geometry={b.geo}
          material={material}
          castShadow={b.core}
          receiveShadow
          userData={{ core: b.core, bids: b.bids }}
        />
      ))}
    </group>
  )
}

// ---------- a tile's shop signs and Graffiti Alley murals: one mesh, one texture, one draw call ----------

/** The signs' glow layer in daylight: one black texel shared by every tile. */
const UNLIT = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1, THREE.RGBAFormat)
UNLIT.colorSpace = THREE.SRGBColorSpace
UNLIT.needsUpdate = true
function Decals({ t }: { t: TileData }) {
  const { geo, mat, ranges, rest } = useMemo(() => {
    const atlas = decalAtlas(t.signs, t.murals.length > 0)
    const pos: number[] = []
    const uv: number[] = []
    const nrm: number[] = []
    const ranges = new Map<number, [number, number]>() // building index -> [first float, end float) in `pos`
    const quad = (a: Pt, b: Pt, n: Pt, y0: number, y1: number, [u0, v0, u1, v1]: number[]) => {
      // a is left, b right for someone facing the wall (readable): counter-clockwise seen from outside
      const vs = [
        [a[0], y0, a[1], u0, v1],
        [b[0], y0, b[1], u1, v1],
        [b[0], y1, b[1], u1, v0],
        [a[0], y0, a[1], u0, v1],
        [b[0], y1, b[1], u1, v0],
        [a[0], y1, a[1], u0, v0],
      ]
      for (const v of vs) {
        pos.push(v[0], v[1], v[2])
        uv.push(v[3], v[4])
        nrm.push(n[0], 0, n[1])
      }
    }
    const bids = [...new Set([...t.signs.map((s) => +s.building.slice(1)), ...t.murals.map((m) => m.bid!)])]
    for (const bid of bids) {
      const start = pos.length
      t.signs.forEach((s, i) => {
        if (+s.building.slice(1) === bid) quad(s.a, s.b, s.n, s.y0, s.y1, atlas.uv[i])
      })
      for (const w of t.murals) {
        if (w.bid !== bid) continue
        // painted in 8 m panels, cycling through the four murals
        const panels = Math.ceil(w.len / MURAL_TILE)
        for (let k = 0; k < panels; k++) {
          const t0 = (k * MURAL_TILE) / w.len
          const t1 = Math.min(1, ((k + 1) * MURAL_TILE) / w.len)
          const at = (f: number): Pt => [w.a[0] + (w.c[0] - w.a[0]) * f, w.a[1] + (w.c[1] - w.a[1]) * f]
          quad(at(t0), at(t1), w.n, 0, w.top, atlas.mural((w.k0 + k) % 4, (t1 - t0) * w.len, w.top))
        }
      }
      if (pos.length > start) ranges.set(bid, [start, pos.length])
    }
    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3))
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    geo.computeBoundingSphere()
    // decals sit a few centimetres off the wall; polygonOffset keeps them from flickering against it at a distance
    const mat = new THREE.MeshStandardMaterial({
      map: atlas.map,
      emissive: 0xffffff,
      // black until it gets dark, then the lettering: swapping one texture for another keeps the same shader
      emissiveMap: UNLIT,
      roughness: 0.75,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    })
    bindSky(mat, (s) => {
      // signs light up from dusk
      const n = nightness(s)
      if (n > 0.25 && mat.emissiveMap === UNLIT) mat.emissiveMap = atlas.glow()
      mat.emissiveIntensity = mat.emissiveMap === UNLIT ? 0 : n * 1.75
    })
    return { geo, mat, ranges, rest: Float32Array.from(pos) }
  }, [t])
  // a building faded out of the camera's way takes its signs and murals with it (collapsed to nothing)
  const hidden = useMemo(() => new Set<number>(), [])
  useFrame(() => {
    let changed = false
    for (const [id, range] of ranges) {
      const hide = buildingFade.fade[id] < 0.98
      if (hide === hidden.has(id)) continue
      changed = true
      const arr = geo.attributes.position.array as Float32Array
      if (hide) {
        hidden.add(id)
        arr.fill(0, range[0], range[1])
      } else {
        hidden.delete(id)
        arr.set(rest.subarray(range[0], range[1]), range[0])
      }
    }
    if (changed) geo.attributes.position.needsUpdate = true
  })
  const ref = useRef<THREE.Mesh>(null)
  useDistanceCull(() => [ref.current], [geo])
  useEffect(
    () => () => {
      geo.dispose()
      mat.dispose()
      mat.map?.dispose()
      if (mat.emissiveMap !== UNLIT) mat.emissiveMap?.dispose()
    },
    [geo, mat],
  )
  return ranges.size ? <mesh ref={ref} geometry={geo} material={mat} receiveShadow /> : null
}

// ---------- a tile's shop awnings on main-street frontages ----------
function Awnings({ t }: { t: TileData }) {
  const items = t.awnings
  const ref = useRef<THREE.InstancedMesh>(null)
  const matrices = useMemo(() => {
    const o = new THREE.Object3D()
    return items.map((it) => {
      o.position.set(it.x, 3.05, it.z)
      o.rotation.set(0, it.yaw, 0)
      o.rotateX(0.38) // slopes down and away from the wall
      o.scale.set(it.width, 1, 1)
      o.updateMatrix()
      return o.matrix.clone()
    })
  }, [items])
  const hidden = useMemo(() => new Uint8Array(items.length), [items])
  const zero = useMemo(() => new THREE.Matrix4().makeScale(0, 0, 0), [])
  useEffect(() => {
    const m = ref.current
    if (!m) return
    const c = new THREE.Color()
    items.forEach((it, i) => {
      m.setMatrixAt(i, matrices[i])
      m.setColorAt(i, c.setHex(it.color))
    })
    m.instanceMatrix.needsUpdate = true
    if (m.instanceColor) m.instanceColor.needsUpdate = true
    m.computeBoundingSphere()
  }, [items, matrices])
  // the camera is not stopped by awnings: hide any it gets close to instead of drawing it across the screen
  useFrame(({ camera }) => {
    const m = ref.current
    if (!m) return
    let changed = false
    const near = camera.position.y < 6
    for (let i = 0; i < items.length; i++) {
      const it = items[i]
      const h = near && Math.hypot(camera.position.x - it.x, camera.position.z - it.z) < it.width / 2 + 2.5 ? 1 : 0
      if (h !== hidden[i]) {
        hidden[i] = h
        m.setMatrixAt(i, h ? zero : matrices[i])
        changed = true
      }
    }
    if (changed) m.instanceMatrix.needsUpdate = true
  })
  if (!items.length) return null
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, items.length]} castShadow receiveShadow>
      <boxGeometry args={[1, 0.07, 1.3]} />
      <meshStandardMaterial roughness={0.85} />
    </instancedMesh>
  )
}

/** One map tile's buildings, signs, murals and awnings. */
export function TileBuildings({ t }: { t: TileData }) {
  return (
    <group>
      <Batches t={t} />
      <Decals t={t} />
      <Awnings t={t} />
    </group>
  )
}
