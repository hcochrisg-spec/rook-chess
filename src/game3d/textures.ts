import * as THREE from 'three'

function noiseFactory(seed: number) {
  let s = seed % 2147483647
  if (s <= 0) s += 2147483646
  return () => {
    s = (s * 16807) % 2147483647
    return (s - 1) / 2147483646
  }
}

const SIZE = 512

function marbleTexture(base: string, vein: string, shade: string, seed: number) {
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('A 2D canvas is required to paint the board.')
  const image = ctx.createImageData(SIZE, SIZE)
  const baseColor = new THREE.Color(base)
  const veinColor = new THREE.Color(vein)
  const shadeColor = new THREE.Color(shade)
  const mix = new THREE.Color()
  const random = noiseFactory(seed)
  const drift = random() * 30

  for (let y = 0; y < SIZE; y += 1) {
    const ny = y / SIZE
    for (let x = 0; x < SIZE; x += 1) {
      const nx = x / SIZE
      const turbulence =
        Math.sin(nx * 8.7 + drift) * 0.5 +
        Math.sin(ny * 6.1 - drift * 0.6) * 0.42 +
        Math.sin((nx + ny) * 3.7 + drift * 1.3) * 0.55 +
        Math.sin((nx - ny) * 13.1 + ny * 2.0) * 0.14
      const flow = Math.sin((nx * 2.4 + ny * 1.6 + turbulence * 0.32) * Math.PI * 2)
      const veins = Math.pow(Math.max(0, flow), 18)
      const cloud = 0.5 + 0.5 * Math.sin(ny * 2.6 + nx * 1.2 + turbulence * 0.9)
      mix.copy(shadeColor).lerp(baseColor, 0.35 + cloud * 0.65)
      mix.lerp(veinColor, veins * 0.55)
      const grain = (random() - 0.5) * 0.03
      const offset = (y * SIZE + x) * 4
      image.data[offset] = Math.max(0, Math.min(255, (mix.r + grain) * 255))
      image.data[offset + 1] = Math.max(0, Math.min(255, (mix.g + grain) * 255))
      image.data[offset + 2] = Math.max(0, Math.min(255, (mix.b + grain) * 255))
      image.data[offset + 3] = 255
    }
  }

  ctx.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.anisotropy = 8
  return texture
}

const labelCache = new Map<string, THREE.Texture>()

export function labelTexture(text: string) {
  const cached = labelCache.get(text)
  if (cached) return cached
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('A 2D canvas is required to engrave the border.')
  ctx.clearRect(0, 0, size, size)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 94px Lora, Georgia, "Times New Roman", serif'

  // A carved letter: a lit lower edge under a dark cut.
  ctx.fillStyle = 'rgba(255, 246, 218, 0.85)'
  ctx.fillText(text, 67, 69)
  ctx.fillStyle = 'rgba(26, 16, 3, 0.96)'
  ctx.fillText(text, 63, 64)
  ctx.strokeStyle = 'rgba(255, 232, 172, 0.45)'
  ctx.lineWidth = 1.5
  ctx.strokeText(text, 63, 64)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  labelCache.set(text, texture)
  return texture
}

let maps: {
  light: THREE.Texture
  dark: THREE.Texture
  ivory: THREE.Texture
} | null = null

export function getBoardMaps() {
  if (maps) return maps
  maps = {
    light: marbleTexture('#ece2cc', '#fdf9ef', '#cabca0', 11),
    dark: marbleTexture('#172440', '#3b5f92', '#0a1222', 29),
    ivory: marbleTexture('#f4ead5', '#fffaf0', '#d9c9aa', 53),
  }
  return maps
}
