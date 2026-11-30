import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { Square } from 'chess.js'
import { FILES, RANKS, squarePos, type Anim, type VisualPiece } from './layout'
import { PieceShape } from './pieces'
import { getBoardMaps, labelTexture } from './textures'

export type SceneProps = {
  pieces: VisualPiece[]
  anim: Anim | null
  selected: Square | null
  targets: Square[]
  captureTargets: Square[]
  check: Square | null
  lastMove: { from: Square; to: Square } | null
  hovered: Square | null
  onSquare: (square: Square) => void
  onHover: (square: Square | null) => void
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value))
const easeOut = (value: number) => 1 - Math.pow(1 - value, 3)
const easeInOut = (value: number) =>
  value < 0.5 ? 4 * value * value * value : 1 - Math.pow(-2 * value + 2, 3) / 2

function StudioEnvironment() {
  const gl = useThree((state) => state.gl)
  const scene = useThree((state) => state.scene)
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const environment = generator.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environment = environment
    scene.environmentIntensity = 0.4
    generator.dispose()
    return () => {
      scene.environment = null
      environment.dispose()
    }
  }, [gl, scene])
  return null
}

function CameraRig() {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera
  const gl = useThree((state) => state.gl)
  const size = useThree((state) => state.size)
  const controls = useMemo(() => new OrbitControls(camera, gl.domElement), [camera, gl])

  useEffect(() => {
    controls.enableDamping = true
    controls.dampingFactor = 0.07
    controls.enablePan = false
    controls.minDistance = 7.5
    controls.maxDistance = 24
    controls.minPolarAngle = 0.28
    controls.maxPolarAngle = 1.33
    controls.rotateSpeed = 0.75
    controls.zoomSpeed = 0.8
    return () => controls.dispose()
  }, [controls])

  useEffect(() => {
    const portrait = size.width / size.height < 1
    camera.fov = portrait ? 50 : 38.5
    camera.position.set(0, portrait ? 14.4 : 11.4, portrait ? 17.4 : 13.4)
    camera.updateProjectionMatrix()
    controls.target.set(0, 0.2, 0)
    controls.update()
  }, [camera, controls, size.width, size.height])

  useFrame(() => controls.update())

  return null
}

function Table() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.44, 0]} receiveShadow>
      <circleGeometry args={[26, 72]} />
      <meshStandardMaterial color="#101319" roughness={0.5} metalness={0.28} envMapIntensity={0.45} />
    </mesh>
  )
}

function LightShaft() {
  return (
    <mesh position={[0.6, 5.3, 3.2]} rotation={[0.05, 0, 0]}>
      <coneGeometry args={[4.5, 10.6, 64, 1, true]} />
      <meshBasicMaterial
        color="#ffcf93"
        transparent
        opacity={0.02}
        side={THREE.DoubleSide}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </mesh>
  )
}

function Dust() {
  const points = useRef<THREE.Points>(null)
  const positions = useMemo(() => {
    const values = new Float32Array(220 * 3)
    for (let i = 0; i < 220; i += 1) {
      values[i * 3] = (Math.random() - 0.5) * 13
      values[i * 3 + 1] = Math.random() * 7 + 0.5
      values[i * 3 + 2] = (Math.random() - 0.5) * 13
    }
    return values
  }, [])

  useFrame(({ clock }) => {
    if (!points.current) return
    const time = clock.elapsedTime
    points.current.rotation.y = time * 0.018
    points.current.position.y = Math.sin(time * 0.22) * 0.1
  })

  return (
    <points ref={points}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.045}
        color="#ffdcae"
        transparent
        opacity={0.5}
        depthWrite={false}
        blending={THREE.AdditiveBlending}
        sizeAttenuation
      />
    </points>
  )
}

const LABEL_POSITIONS = 4.555

function BoardLabels() {
  const labels = useMemo(() => {
    const items: { text: string; position: [number, number, number] }[] = []
    FILES.forEach((file, index) => {
      items.push({ text: file, position: [index - 3.5, 0.297, LABEL_POSITIONS] })
      items.push({ text: file, position: [index - 3.5, 0.297, -LABEL_POSITIONS] })
    })
    RANKS.forEach((rank, index) => {
      items.push({ text: rank, position: [LABEL_POSITIONS, 0.297, -3.5 + index] })
      items.push({ text: rank, position: [-LABEL_POSITIONS, 0.297, -3.5 + index] })
    })
    return items
  }, [])

  return (
    <>
      {labels.map((label, index) => (
        <Label key={`${label.text}-${index}`} text={label.text} position={label.position} />
      ))}
    </>
  )
}

function Label({ text, position }: { text: string; position: [number, number, number] }) {
  const texture = useMemo(() => labelTexture(text), [text])
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <planeGeometry args={[0.46, 0.46]} />
      <meshStandardMaterial
        map={texture}
        transparent
        roughness={0.45}
        metalness={0.7}
        depthWrite={false}
      />
    </mesh>
  )
}

function BoardFrame() {
  const gold = useMemo(
    () =>
      new THREE.MeshPhysicalMaterial({
        color: '#c9a04b',
        metalness: 1,
        roughness: 0.24,
        clearcoat: 0.45,
        clearcoatRoughness: 0.18,
        envMapIntensity: 1.3,
      }),
    [],
  )
  const walnut = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: '#16110b',
        roughness: 0.62,
        metalness: 0.2,
        envMapIntensity: 0.4,
      }),
    [],
  )

  return (
    <group>
      <mesh position={[0, 0.02, 4.55]} material={gold} castShadow receiveShadow>
        <boxGeometry args={[10.2, 0.52, 1.1]} />
      </mesh>
      <mesh position={[0, 0.02, -4.55]} material={gold} castShadow receiveShadow>
        <boxGeometry args={[10.2, 0.52, 1.1]} />
      </mesh>
      <mesh position={[4.55, 0.02, 0]} material={gold} castShadow receiveShadow>
        <boxGeometry args={[1.1, 0.52, 8]} />
      </mesh>
      <mesh position={[-4.55, 0.02, 0]} material={gold} castShadow receiveShadow>
        <boxGeometry args={[1.1, 0.52, 8]} />
      </mesh>
      <mesh position={[0, 0.27, 4.55]} material={gold} castShadow>
        <boxGeometry args={[10.28, 0.05, 1.18]} />
      </mesh>
      <mesh position={[0, 0.27, -4.55]} material={gold} castShadow>
        <boxGeometry args={[10.28, 0.05, 1.18]} />
      </mesh>
      <mesh position={[4.55, 0.27, 0]} material={gold} castShadow>
        <boxGeometry args={[1.18, 0.05, 8]} />
      </mesh>
      <mesh position={[-4.55, 0.27, 0]} material={gold} castShadow>
        <boxGeometry args={[1.18, 0.05, 8]} />
      </mesh>
      <mesh position={[0, -0.34, 0]} material={walnut} castShadow receiveShadow>
        <boxGeometry args={[10.5, 0.2, 10.5]} />
      </mesh>
      <BoardLabels />
    </group>
  )
}

let tileMaterials: { light: THREE.MeshStandardMaterial; dark: THREE.MeshStandardMaterial } | null =
  null

function getTileMaterials() {
  if (tileMaterials) return tileMaterials
  const maps = getBoardMaps()
  const make = (map: THREE.Texture) =>
    new THREE.MeshStandardMaterial({ map, roughness: 0.38, metalness: 0.05, envMapIntensity: 0.5 })
  tileMaterials = { light: make(maps.light), dark: make(maps.dark) }
  return tileMaterials
}

function SquareTile({
  square,
  onSquare,
  onHover,
}: {
  square: Square
  onSquare: (square: Square) => void
  onHover: (square: Square | null) => void
}) {
  const mats = useMemo(getTileMaterials, [])
  const file = square.charCodeAt(0) - 97
  const rank = Number(square[1]) - 1
  const [x, , z] = squarePos(square)
  const spin = ((file * 3 + rank * 5) % 4) * (Math.PI / 2)

  return (
    <mesh
      position={[x, 0.09, z]}
      rotation={[0, spin, 0]}
      material={(file + rank) % 2 === 1 ? mats.light : mats.dark}
      receiveShadow
      onPointerUp={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation()
        onSquare(square)
      }}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation()
        onHover(square)
      }}
      onPointerOut={() => onHover(null)}
    >
      <boxGeometry args={[0.996, 0.18, 0.996]} />
    </mesh>
  )
}

function TileGlow({
  square,
  color,
  opacity,
  pulse = false,
}: {
  square: Square
  color: string
  opacity: number
  pulse?: boolean
}) {
  const [x, y, z] = squarePos(square)
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    [color, opacity],
  )
  useFrame(({ clock }) => {
    if (!pulse) return
    material.opacity = opacity * (0.65 + 0.35 * Math.sin(clock.elapsedTime * 3.1))
  })
  return (
    <mesh position={[x, y + 0.004, z]} rotation={[-Math.PI / 2, 0, 0]} material={material} renderOrder={4}>
      <planeGeometry args={[0.985, 0.985]} />
    </mesh>
  )
}

function MoveDot({ square }: { square: Square }) {
  const [x, y, z] = squarePos(square)
  const dot = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#e9b568',
        transparent: true,
        opacity: 0.8,
        depthWrite: false,
      }),
    [],
  )
  const halo = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#f2c98c',
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    [],
  )
  useFrame(({ clock }) => {
    dot.opacity = 0.68 + 0.16 * Math.sin(clock.elapsedTime * 3.4 + x * 2)
    halo.opacity = 0.18 + 0.06 * Math.sin(clock.elapsedTime * 3.4 + x * 2)
  })
  return (
    <group position={[x, y + 0.006, z]} rotation={[-Math.PI / 2, 0, 0]}>
      <mesh material={dot} renderOrder={5}>
        <circleGeometry args={[0.125, 40]} />
      </mesh>
      <mesh material={halo} renderOrder={5}>
        <ringGeometry args={[0.24, 0.29, 48]} />
      </mesh>
    </group>
  )
}

function CaptureRing({ square }: { square: Square }) {
  const [x, y, z] = squarePos(square)
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: '#f0a05a',
        transparent: true,
        opacity: 0.7,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    [],
  )
  useFrame(({ clock }) => {
    material.opacity = 0.55 + 0.2 * Math.sin(clock.elapsedTime * 3.6)
  })
  return (
    <mesh
      position={[x, y + 0.007, z]}
      rotation={[-Math.PI / 2, 0, 0]}
      material={material}
      renderOrder={5}
    >
      <ringGeometry args={[0.33, 0.44, 56]} />
    </mesh>
  )
}

function Board(props: SceneProps) {
  const squares = useMemo(
    () =>
      FILES.flatMap((file, fileIndex) =>
        RANKS.map((rank, rankIndex) => ({
          square: `${file}${rank}` as Square,
          key: fileIndex * 8 + rankIndex,
        })),
      ),
    [],
  )

  return (
    <group>
      <BoardFrame />
      {squares.map(({ square, key }) => (
        <SquareTile key={key} square={square} onSquare={props.onSquare} onHover={props.onHover} />
      ))}
      {props.lastMove ? (
        <>
          <TileGlow square={props.lastMove.from} color="#e9c682" opacity={0.06} />
          <TileGlow square={props.lastMove.to} color="#e9c682" opacity={0.12} />
        </>
      ) : null}
      {props.selected ? <TileGlow square={props.selected} color="#ffd9a0" opacity={0.16} /> : null}
      {props.hovered && props.hovered !== props.selected ? (
        <TileGlow square={props.hovered} color="#bcd4ff" opacity={0.05} />
      ) : null}
      {props.check ? <TileGlow square={props.check} color="#ff5d4d" opacity={0.34} pulse /> : null}
      {props.targets.map((square) =>
        props.captureTargets.includes(square) ? (
          <CaptureRing key={square} square={square} />
        ) : (
          <MoveDot key={square} square={square} />
        ),
      )}
    </group>
  )
}

type PieceViewProps = {
  piece: VisualPiece
  anim: Anim | null
  onSquare: (square: Square) => void
  onHover: (square: Square | null) => void
}

function facingFor(type: string, color: 'w' | 'b') {
  // Knights turn their carved profiles toward the room so they read as horses
  // from the player's side; the other pieces are rotationally symmetric.
  if (type === 'n') return color === 'w' ? 0.52 : Math.PI + 0.52
  return color === 'w' ? Math.PI / 2 : -Math.PI / 2
}

function PieceView({ piece, anim, onSquare, onHover }: PieceViewProps) {
  const group = useRef<THREE.Group>(null)
  const base = useMemo(() => new THREE.Vector3(...squarePos(piece.square)), [piece.square])
  const vectors = useMemo(
    () => ({
      from: new THREE.Vector3(),
      to: new THREE.Vector3(),
      attack: new THREE.Vector3(),
      approach: new THREE.Vector3(),
      dir: new THREE.Vector3(),
    }),
    [],
  )
  const mover = anim?.movers.find((entry) => entry.id === piece.id)
  const defender = anim?.defender?.id === piece.id ? anim.defender : undefined

  useFrame(() => {
    const groupRef = group.current
    if (!groupRef) return
    groupRef.position.copy(base)
    groupRef.rotation.set(0, 0, 0)
    if (!anim) return
    const time = (performance.now() - anim.since) / 1000

    if (mover) {
      vectors.from.set(...squarePos(mover.from))
      vectors.to.set(...squarePos(mover.to))
      const target = anim.defender
      if (target) {
        vectors.attack.set(...squarePos(target.square))
        vectors.approach.copy(vectors.from).lerp(vectors.attack, 0.5)
        vectors.dir.copy(vectors.attack).sub(vectors.from).setY(0).normalize()
      }

      if (anim.phase === 'approach' && target) {
        const progress = easeOut(clamp01(time / 0.3))
        groupRef.position.lerpVectors(vectors.from, vectors.approach, progress)
        groupRef.position.y += Math.sin(progress * Math.PI) * 0.12
      } else if (anim.phase === 'clash' && target) {
        groupRef.position.copy(vectors.approach)
        const strike = Math.max(0, Math.sin(time * 19))
        groupRef.position.addScaledVector(vectors.dir, strike * 0.13)
        groupRef.position.y += strike * 0.03
        groupRef.rotation.z = Math.sin(time * 19) * 0.07
        groupRef.rotation.y = Math.atan2(vectors.dir.x, vectors.dir.z) * 0.12
      } else if (anim.phase === 'travel') {
        const start = target ? vectors.approach : vectors.from
        const progress = easeInOut(clamp01(time / 0.42))
        groupRef.position.lerpVectors(start, vectors.to, progress)
        groupRef.position.y += Math.sin(progress * Math.PI) * (target ? 0.2 : 0.32)
        groupRef.rotation.y = Math.sin(progress * Math.PI) * 0.16
      } else if (anim.phase === 'fall' && target) {
        groupRef.position.copy(vectors.approach)
      }
    } else if (defender) {
      if (anim.phase === 'clash') {
        groupRef.position.x += Math.sin(time * 71) * 0.014
        groupRef.position.z += Math.cos(time * 59) * 0.014
        groupRef.rotation.z = Math.sin(time * 53) * 0.03
      } else if (anim.phase === 'fall') {
        const progress = easeInOut(clamp01(time / 0.62))
        const rest = defender.rest
        groupRef.position.set(
          THREE.MathUtils.lerp(base.x, rest.position[0], progress),
          THREE.MathUtils.lerp(base.y, rest.position[1], progress) +
            Math.sin(progress * Math.PI) * 1.15,
          THREE.MathUtils.lerp(base.z, rest.position[2], progress),
        )
        groupRef.rotation.set(
          THREE.MathUtils.lerp(0, rest.rotation[0], progress),
          THREE.MathUtils.lerp(0, rest.rotation[1], progress),
          THREE.MathUtils.lerp(0, rest.rotation[2], progress),
        )
      } else if (anim.phase === 'travel') {
        groupRef.position.set(...defender.rest.position)
        groupRef.rotation.set(...defender.rest.rotation)
      }
    }
  })

  return (
    <group
      ref={group}
      position={[base.x, base.y, base.z]}
      onPointerUp={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation()
        onSquare(piece.square)
      }}
      onPointerOver={(event: ThreeEvent<PointerEvent>) => {
        event.stopPropagation()
        onHover(piece.square)
      }}
      onPointerOut={() => onHover(null)}
    >
      <group rotation={[0, facingFor(piece.type, piece.color), 0]} scale={1.06}>
        <PieceShape type={piece.type} color={piece.color} />
      </group>
    </group>
  )
}

function ClashFX({ anim }: { anim: Anim }) {
  const defender = anim.defender
  const light = useRef<THREE.PointLight>(null)
  const spark = useRef<THREE.Mesh>(null)
  const position = useMemo<[number, number, number]>(() => {
    if (!defender) return [0, 1, 0]
    const from = squarePos(anim.movers[0].from)
    const to = squarePos(defender.square)
    return [from[0] + (to[0] - from[0]) * 0.7, 1.0, from[2] + (to[2] - from[2]) * 0.7]
  }, [anim.movers, defender])

  useFrame(({ clock }) => {
    const flicker = 0.55 + Math.abs(Math.sin(clock.elapsedTime * 37)) * 0.45
    if (light.current) light.current.intensity = 30 * flicker
    if (spark.current) spark.current.scale.setScalar(0.6 + flicker * 0.8)
  })

  return (
    <group position={position}>
      <pointLight ref={light} color="#ffcf8f" intensity={24} distance={3.4} decay={2} />
      <mesh ref={spark}>
        <sphereGeometry args={[0.1, 18, 14]} />
        <meshBasicMaterial
          color="#ffe3ae"
          transparent
          opacity={0.85}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  )
}

export function Scene(props: SceneProps) {
  return (
    <>
      <color attach="background" args={['#05070b']} />
      <fogExp2 attach="fog" args={['#05070b', 0.02]} />
      <StudioEnvironment />
      <CameraRig />

      <ambientLight intensity={0.16} color="#93a6c9" />
      <spotLight
        position={[1.2, 13, 4.6]}
        angle={0.44}
        penumbra={1}
        intensity={330}
        distance={42}
        decay={2}
        color="#ffd6a0"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-near={4}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
      />
      <pointLight position={[-7.5, 4.5, -5.5]} intensity={55} distance={24} decay={2} color="#3f5f9e" />
      <pointLight position={[8, 2.8, 6.5]} intensity={22} distance={20} decay={2} color="#ffb877" />
      <pointLight position={[0, 3.4, -8.6]} intensity={34} distance={18} decay={2} color="#ffbe83" />

      <LightShaft />
      <Dust />
      <Table />
      <Board {...props} />

      {props.pieces.map((piece) => (
        <PieceView
          key={piece.id}
          piece={piece}
          anim={props.anim}
          onSquare={props.onSquare}
          onHover={props.onHover}
        />
      ))}
      {props.anim?.phase === 'clash' && props.anim.defender ? <ClashFX anim={props.anim} /> : null}
    </>
  )
}
