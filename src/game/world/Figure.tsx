// A person: the player's low-poly figure (legs, jacket, head, a toque with a pom-pom, a backpack that shows which way
// they face; forward is -z). The player wears the game's colours; the people in missions wear their own.

import type { RefObject } from 'react'
import * as THREE from 'three'

export type FigureLook = {
  jacket: THREE.Material
  pants: THREE.Material
  skin: THREE.Material
  /** a toque (with a white pom-pom), or bare-headed */
  hat: THREE.Material | null
  pack: THREE.Material | null
}

/** The soft shadow under a person. */
export const SHADOW = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false })

const POMPOM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, flatShading: true })

/** Flat-shaded materials for a look from colours (made once per look, shared by every figure wearing it). */
export function lookFrom(c: { jacket: number; pants: number; hat: number | null; pack: number | null; skin?: number }): FigureLook {
  const m = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, flatShading: true })
  return { jacket: m(c.jacket), pants: m(c.pants), skin: m(c.skin ?? 0xc99a78), hat: c.hat === null ? null : m(c.hat), pack: c.pack === null ? null : m(c.pack) }
}

export function FigureBody({ look }: { look: FigureLook }) {
  return (
    <>
      <mesh position={[0, 0.42, 0]} material={look.pants}>
        <cylinderGeometry args={[0.2, 0.22, 0.84, 8]} />
      </mesh>
      <mesh position={[0, 1.08, 0]} material={look.jacket}>
        <cylinderGeometry args={[0.26, 0.3, 0.62, 10]} />
      </mesh>
      <mesh position={[0, 1.55, 0]} material={look.skin}>
        <sphereGeometry args={[0.2, 12, 10]} />
      </mesh>
      {look.hat && (
        <>
          <mesh position={[0, 1.76, 0]} material={look.hat}>
            <coneGeometry args={[0.21, 0.3, 10]} />
          </mesh>
          <mesh position={[0, 1.93, 0]} material={POMPOM}>
            <sphereGeometry args={[0.07, 8, 6]} />
          </mesh>
        </>
      )}
      {look.pack && (
        <mesh position={[0, 1.1, 0.3]} material={look.pack}>
          <boxGeometry args={[0.36, 0.42, 0.18]} />
        </mesh>
      )}
    </>
  )
}

/**
 * A person standing on the ground: their shadow, and the figure in `body` (bob it for a walk). `group` places and
 * turns them.
 */
export function Person({
  group,
  body,
  look,
  position,
}: {
  group: RefObject<THREE.Group | null>
  body: RefObject<THREE.Group | null>
  look: FigureLook
  position?: [number, number, number]
}) {
  return (
    <group ref={group} position={position}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.02, 0]} material={SHADOW} renderOrder={1}>
        <circleGeometry args={[0.45, 20]} />
      </mesh>
      <group ref={body}>
        <FigureBody look={look} />
      </group>
    </group>
  )
}
