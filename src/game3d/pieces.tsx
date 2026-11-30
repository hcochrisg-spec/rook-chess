import * as THREE from 'three'
import type { Color, PieceSymbol } from 'chess.js'
import { getBoardMaps } from './textures'

type Materials = {
  ivory: THREE.MeshPhysicalMaterial
  black: THREE.MeshPhysicalMaterial
  gold: THREE.MeshPhysicalMaterial
}

let materials: Materials | null = null

function pieceMaterials(): Materials {
  if (materials) return materials
  const maps = getBoardMaps()
  materials = {
    ivory: new THREE.MeshPhysicalMaterial({
      color: '#f0e4cd',
      map: maps.ivory,
      roughness: 0.42,
      metalness: 0.02,
      clearcoat: 0.5,
      clearcoatRoughness: 0.38,
      sheen: 0.5,
      sheenColor: new THREE.Color('#ffdfae'),
      envMapIntensity: 0.7,
    }),
    black: new THREE.MeshPhysicalMaterial({
      color: '#151a21',
      roughness: 0.36,
      metalness: 0.08,
      clearcoat: 1,
      clearcoatRoughness: 0.16,
      envMapIntensity: 0.65,
    }),
    gold: new THREE.MeshPhysicalMaterial({
      color: '#d8a94a',
      metalness: 1,
      roughness: 0.24,
      envMapIntensity: 1.25,
    }),
  }
  return materials
}

const cache = new Map<string, THREE.BufferGeometry>()

function geo(key: string, make: () => THREE.BufferGeometry) {
  const found = cache.get(key)
  if (found) return found
  const created = make()
  cache.set(key, created)
  return created
}

function lathe(points: [number, number][]) {
  return new THREE.LatheGeometry(
    points.map(([x, y]) => new THREE.Vector2(x, y)),
    64,
  )
}

const PAWN: [number, number][] = [
  [0, 0],
  [0.29, 0],
  [0.3, 0.03],
  [0.27, 0.06],
  [0.22, 0.085],
  [0.17, 0.11],
  [0.13, 0.16],
  [0.115, 0.24],
  [0.13, 0.29],
  [0.175, 0.31],
  [0.185, 0.33],
  [0.145, 0.345],
  [0.115, 0.365],
  [0.1, 0.4],
  [0, 0.4],
]

const ROOK: [number, number][] = [
  [0, 0],
  [0.31, 0],
  [0.32, 0.03],
  [0.3, 0.07],
  [0.25, 0.1],
  [0.21, 0.13],
  [0.19, 0.2],
  [0.18, 0.34],
  [0.185, 0.46],
  [0.21, 0.5],
  [0.22, 0.53],
  [0.2, 0.56],
  [0.21, 0.58],
  [0, 0.58],
]

const KNIGHT_BASE: [number, number][] = [
  [0, 0],
  [0.31, 0],
  [0.32, 0.03],
  [0.29, 0.07],
  [0.23, 0.1],
  [0.18, 0.14],
  [0.16, 0.2],
  [0.17, 0.26],
  [0.2, 0.3],
  [0, 0.3],
]

const BISHOP: [number, number][] = [
  [0, 0],
  [0.3, 0],
  [0.31, 0.03],
  [0.28, 0.07],
  [0.22, 0.1],
  [0.17, 0.14],
  [0.13, 0.22],
  [0.115, 0.34],
  [0.14, 0.4],
  [0.19, 0.43],
  [0.2, 0.45],
  [0.15, 0.47],
  [0.115, 0.5],
  [0.11, 0.56],
  [0.14, 0.62],
  [0.155, 0.68],
  [0.13, 0.74],
  [0.075, 0.8],
  [0.02, 0.84],
  [0, 0.85],
]

const QUEEN: [number, number][] = [
  [0, 0],
  [0.32, 0],
  [0.33, 0.03],
  [0.3, 0.07],
  [0.24, 0.1],
  [0.185, 0.14],
  [0.15, 0.22],
  [0.13, 0.32],
  [0.12, 0.4],
  [0.15, 0.46],
  [0.2, 0.5],
  [0.21, 0.53],
  [0.16, 0.55],
  [0.12, 0.58],
  [0.15, 0.62],
  [0.21, 0.68],
  [0.25, 0.74],
  [0.255, 0.78],
  [0.22, 0.8],
  [0.17, 0.82],
  [0, 0.82],
]

const KING: [number, number][] = [
  [0, 0],
  [0.33, 0],
  [0.34, 0.03],
  [0.31, 0.07],
  [0.25, 0.1],
  [0.19, 0.14],
  [0.155, 0.22],
  [0.135, 0.34],
  [0.125, 0.44],
  [0.16, 0.5],
  [0.21, 0.54],
  [0.22, 0.57],
  [0.17, 0.59],
  [0.13, 0.62],
  [0.16, 0.66],
  [0.22, 0.72],
  [0.26, 0.79],
  [0.265, 0.84],
  [0.23, 0.87],
  [0.18, 0.89],
  [0, 0.89],
]

const KNIGHT_HEAD: [number, number][] = [
  [-0.16, 0],
  [-0.14, 0.14],
  [-0.09, 0.28],
  [-0.05, 0.4],
  [-0.085, 0.46],
  [-0.045, 0.6],
  [0.005, 0.47],
  [0.05, 0.61],
  [0.095, 0.47],
  [0.17, 0.43],
  [0.25, 0.36],
  [0.285, 0.3],
  [0.27, 0.245],
  [0.2, 0.225],
  [0.135, 0.27],
  [0.115, 0.19],
  [0.1, 0.09],
  [0.11, 0],
]

function knightHeadGeometry() {
  return geo('knight:head', () => {
    const shape = new THREE.Shape()
    KNIGHT_HEAD.forEach(([x, y], index) => {
      if (index === 0) shape.moveTo(x, y)
      else shape.lineTo(x, y)
    })
    shape.closePath()
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth: 0.19,
      bevelEnabled: true,
      bevelThickness: 0.026,
      bevelSize: 0.026,
      bevelSegments: 2,
      curveSegments: 4,
    })
    geometry.translate(0, 0, -0.095)
    geometry.computeVertexNormals()
    return geometry
  })
}

function Trim({
  y,
  radius,
  tube = 0.018,
  material,
}: {
  y: number
  radius: number
  tube?: number
  material: THREE.Material
}) {
  return (
    <mesh
      geometry={geo(`trim:${radius}:${tube}`, () => new THREE.TorusGeometry(radius, tube, 12, 64))}
      material={material}
      position={[0, y, 0]}
      rotation={[Math.PI / 2, 0, 0]}
      castShadow
    />
  )
}

export function PieceShape({ type, color }: { type: PieceSymbol; color: Color }) {
  const mats = pieceMaterials()
  const body = color === 'w' ? mats.ivory : mats.black
  const trim = color === 'b' ? mats.gold : null
  const crown = color === 'b' ? mats.gold : mats.ivory

  switch (type) {
    case 'p':
      return (
        <group>
          <mesh geometry={geo('pawn:body', () => lathe(PAWN))} material={body} castShadow receiveShadow />
          <mesh
            geometry={geo('pawn:head', () => new THREE.SphereGeometry(0.145, 40, 28))}
            material={body}
            position={[0, 0.505, 0]}
            castShadow
          />
          {trim ? <Trim y={0.33} radius={0.19} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.297} material={trim} /> : null}
        </group>
      )
    case 'r':
      return (
        <group>
          <mesh geometry={geo('rook:body', () => lathe(ROOK))} material={body} castShadow receiveShadow />
          <mesh
            geometry={geo('rook:top', () => new THREE.CylinderGeometry(0.225, 0.225, 0.14, 48))}
            material={body}
            position={[0, 0.6, 0]}
            castShadow
          />
          {Array.from({ length: 6 }, (_, index) => {
            const angle = (index / 6) * Math.PI * 2
            return (
              <mesh
                key={angle}
                geometry={geo('rook:merlon', () => new THREE.BoxGeometry(0.115, 0.11, 0.11))}
                material={body}
                position={[Math.cos(angle) * 0.175, 0.71, Math.sin(angle) * 0.175]}
                rotation={[0, angle + Math.PI / 2, 0]}
                castShadow
              />
            )
          })}
          {trim ? <Trim y={0.55} radius={0.224} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.316} material={trim} /> : null}
        </group>
      )
    case 'n':
      return (
        <group>
          <mesh geometry={geo('knight:base', () => lathe(KNIGHT_BASE))} material={body} castShadow receiveShadow />
          <mesh
            geometry={knightHeadGeometry()}
            material={body}
            position={[0, 0.235, 0]}
            scale={[1.12, 1.12, 1.05]}
            castShadow
          />
          {trim ? <Trim y={0.285} radius={0.2} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.316} material={trim} /> : null}
        </group>
      )
    case 'b':
      return (
        <group>
          <mesh geometry={geo('bishop:body', () => lathe(BISHOP))} material={body} castShadow receiveShadow />
          {trim ? <Trim y={0.445} radius={0.205} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.306} material={trim} /> : null}
        </group>
      )
    case 'q':
      return (
        <group>
          <mesh geometry={geo('queen:body', () => lathe(QUEEN))} material={body} castShadow receiveShadow />
          {Array.from({ length: 6 }, (_, index) => {
            const angle = (index / 6) * Math.PI * 2 + 0.5
            return (
              <mesh
                key={angle}
                geometry={geo('queen:crown', () => new THREE.SphereGeometry(0.036, 16, 12))}
                material={crown}
                position={[Math.cos(angle) * 0.21, 0.805, Math.sin(angle) * 0.21]}
                castShadow
              />
            )
          })}
          <mesh
            geometry={geo('queen:orb', () => new THREE.SphereGeometry(0.075, 28, 20))}
            material={body}
            position={[0, 0.885, 0]}
            castShadow
          />
          {trim ? <Trim y={0.545} radius={0.205} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.326} material={trim} /> : null}
        </group>
      )
    case 'k':
      return (
        <group>
          <mesh geometry={geo('king:body', () => lathe(KING))} material={body} castShadow receiveShadow />
          <mesh
            geometry={geo('king:orb', () => new THREE.SphereGeometry(0.07, 24, 18))}
            material={body}
            position={[0, 0.945, 0]}
            castShadow
          />
          <mesh
            geometry={geo('king:cross-v', () => new THREE.BoxGeometry(0.07, 0.32, 0.07))}
            material={crown}
            position={[0, 1.11, 0]}
            castShadow
          />
          <mesh
            geometry={geo('king:cross-h', () => new THREE.BoxGeometry(0.23, 0.07, 0.07))}
            material={crown}
            position={[0, 1.16, 0]}
            castShadow
          />
          {trim ? <Trim y={0.6} radius={0.215} material={trim} /> : null}
          {trim ? <Trim y={0.018} radius={0.336} material={trim} /> : null}
        </group>
      )
  }
}
