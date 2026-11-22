// The PATH's doors on the street: a free-standing sign at each one, facing the street, plain lettering (no logo).
// Standing by one, the HUD offers "Down to the PATH" (rides.ts). Two draw calls for all of them.

import { useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { DATA } from '../level'
import { bindSky, nightness } from '../timeOfDay'

const POST_H = 2.4
const PANEL_W = 1.1
const PANEL_H = 0.5

function panelTexture() {
  const cv = document.createElement('canvas')
  cv.width = 256
  cv.height = 120
  const c = cv.getContext('2d')!
  c.fillStyle = '#16324f'
  c.fillRect(0, 0, 256, 120)
  c.strokeStyle = '#ffffff'
  c.lineWidth = 6
  c.strokeRect(8, 8, 240, 104)
  c.fillStyle = '#ffffff'
  c.font = 'bold 64px system-ui, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.fillText('PATH', 128, 64)
  const t = new THREE.CanvasTexture(cv)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

export function PathDoors() {
  const posts = useRef<THREE.InstancedMesh>(null)
  const panels = useRef<THREE.InstancedMesh>(null)
  const doors = DATA.pathDoors
  const { postGeo, postMat, panelGeo, panelMat } = useMemo(() => {
    const tex = panelTexture()
    const panelMat = new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, roughness: 0.5 })
    // backlit from dusk: 0.15 by day, 0.9 at night
    bindSky(panelMat, (s) => {
      panelMat.emissiveIntensity = 0.15 + 0.75 * nightness(s)
    })
    return {
      postGeo: new THREE.CylinderGeometry(0.05, 0.05, POST_H, 8).translate(0, POST_H / 2, 0),
      postMat: new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.6, metalness: 0.4 }),
      panelGeo: new THREE.PlaneGeometry(PANEL_W, PANEL_H),
      panelMat,
    }
  }, [])
  useLayoutEffect(() => {
    const o = new THREE.Object3D()
    doors.forEach((d, i) => {
      // beside the door, clear of the walls (the bake picks the spot)
      const x = d.sx
      const z = d.sz
      const yaw = Math.atan2(d.nx, d.nz)
      o.position.set(x, 0, z)
      o.rotation.set(0, yaw, 0)
      o.updateMatrix()
      posts.current!.setMatrixAt(i, o.matrix)
      // a panel each way at the top of the post, the front one facing the street
      for (const side of [0, 1]) {
        o.position.set(x + d.nx * (side ? -0.01 : 0.01), POST_H - PANEL_H / 2, z + d.nz * (side ? -0.01 : 0.01))
        o.rotation.set(0, yaw + side * Math.PI, 0)
        o.updateMatrix()
        panels.current!.setMatrixAt(i * 2 + side, o.matrix)
      }
    })
    posts.current!.instanceMatrix.needsUpdate = true
    panels.current!.instanceMatrix.needsUpdate = true
    posts.current!.computeBoundingSphere()
    panels.current!.computeBoundingSphere()
  }, [doors])
  return (
    <group>
      <instancedMesh ref={posts} args={[postGeo, postMat, doors.length]} castShadow />
      <instancedMesh ref={panels} args={[panelGeo, panelMat, doors.length * 2]} />
    </group>
  )
}
