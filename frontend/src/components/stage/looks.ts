import * as THREE from 'three'
import type { Part } from './export/parts'

/** How a model is drawn. The last three show one picture of its material on it. */
export type Look = 'lit' | 'unlit' | 'solid' | 'roughness' | 'metallic' | 'normal'

export type LayerId = 'colour' | 'roughness' | 'metallic' | 'normal'

/** One picture of a material, as every program for 3D knows it. */
export interface Layer {
  id: LayerId
  name: string
  /** What shows it on the model. The base colour alone is the model without light. */
  look: Look
  /** A small preview. Null when the file has no picture for it. */
  preview: string | null
  /** Without a picture: the one value that holds everywhere, from 0 to 1. */
  value: number | null
  /** Pixels on each side of the picture. */
  size: [number, number] | null
}

export interface ModelInfo {
  triangles: number
  vertices: number
  materials: number
  layers: Layer[]
  hasUv: boolean
  /** What the file asks for. Colours from photos contain their light, so such a model starts without. */
  start: Look
}

type Lit = THREE.MeshStandardMaterial
export type Source = Lit | THREE.MeshBasicMaterial

const NAMES: Record<LayerId, string> = { colour: 'Base color', roughness: 'Roughness', metallic: 'Metallic', normal: 'Normal' }
const LOOK_OF: Record<LayerId, Look> = { colour: 'unlit', roughness: 'roughness', metallic: 'metallic', normal: 'normal' }
/** Where glTF keeps a number inside a picture. */
const CHANNEL: Partial<Record<LayerId, number>> = { roughness: 1, metallic: 2 }

const isStandard = (material: Source): material is Lit => material instanceof THREE.MeshStandardMaterial
const trianglesOf = ({ geometry }: THREE.Mesh) => (geometry.index ?? geometry.attributes.position).count / 3

/** Up to this many triangles, the edges of each can be told apart. */
const FEW = 60_000

/** Every edge of every triangle as one number. The same edges stand next to each other. */
function edgeKeys(corners: ArrayLike<number>, points: number): Float64Array {
  const keys = new Float64Array(Math.floor(corners.length / 3) * 3)
  for (let i = 0; i < keys.length; i++) {
    const [a, b] = [corners[i], corners[i % 3 === 2 ? i - 2 : i + 1]]
    keys[i] = Math.min(a, b) * points + Math.max(a, b)
  }
  return keys.sort()
}

function eachEdge(keys: Float64Array, tell: (key: number, triangles: number) => void) {
  for (let i = 0, next; i < keys.length; i = next) {
    next = i + 1
    while (keys[next] === keys[i]) next += 1
    tell(keys[i], next - i)
  }
}

/** How many edges lie between exactly two triangles, and how many others there are. */
export function countEdges(corners: ArrayLike<number>, points: number): { shared: number; others: number } {
  let [shared, others] = [0, 0]
  eachEdge(edgeKeys(corners, points), (_, triangles) => (triangles === 2 ? shared++ : others++))
  return { shared, others }
}

/** The edges of a surface as pairs of points: those inside it, and those where it ends or is cut open. */
export function edgesOf({ index, attributes }: THREE.BufferGeometry): { inner: number[]; seams: number[] } {
  const points = attributes.position.count
  const corners = index?.array ?? Uint32Array.from({ length: points }, (_, i) => i)
  const [inner, seams]: number[][] = [[], []]
  eachEdge(edgeKeys(corners, points), (key, triangles) => {
    const low = Math.floor(key / points)
    ;(triangles > 1 ? inner : seams).push(low, key - low * points)
  })
  return { inner, seams }
}

export function textureOf(material: Source, id: LayerId): THREE.Texture | null {
  if (id === 'colour') return material.map
  if (!isStandard(material)) return null
  return { roughness: material.roughnessMap, metallic: material.metalnessMap, normal: material.normalMap }[id]
}

export function valueOf(material: Source, id: LayerId): number | null {
  if (!isStandard(material)) return null
  return id === 'roughness' ? material.roughness : id === 'metallic' ? material.metalness : null
}

/** What a flat drawing of a material needs from the first one. */
const shape = (material: Source) => ({
  side: material.side,
  shadowSide: material.shadowSide,
  vertexColors: material.vertexColors,
  transparent: material.transparent,
  opacity: material.opacity,
  alphaTest: material.alphaTest,
})

function solid({ side, shadowSide }: Source) {
  return new THREE.MeshStandardMaterial({ color: 0xaeb8b5, roughness: 0.7, metalness: 0, side, shadowSide })
}

/** Shows numbers as they are in the picture, so nothing may convert them for the screen. */
function raw(material: Source, id: 'roughness' | 'metallic' | 'normal') {
  const map = textureOf(material, id)
  const { side, shadowSide } = material
  const value = valueOf(material, id) ?? 1
  const made = new THREE.MeshBasicMaterial({ map, side, shadowSide, toneMapped: false })
  if (!map) {
    if (id === 'normal') made.color.setRGB(0.5, 0.5, 1, THREE.SRGBColorSpace)
    else made.color.setRGB(value, value, value, THREE.SRGBColorSpace)
    return made
  }
  const channel = { roughness: 'vec3(pixel.g * strength)', metallic: 'vec3(pixel.b * strength)', normal: 'pixel.rgb' }[id]
  made.onBeforeCompile = (shader) => {
    shader.uniforms.strength = { value }
    shader.fragmentShader = `uniform float strength;\n${shader.fragmentShader}`.replace(
      '#include <map_fragment>',
      `vec4 pixel = texture2D(map, vMapUv);\n diffuseColor.rgb = sRGBTransferEOTF(vec4(${channel}, 1.0)).rgb;`,
    )
  }
  made.customProgramCacheKey = () => `layer ${id}`
  return made
}

function make(material: Source, look: Look): THREE.Material {
  if (look === 'solid') return solid(material)
  if (look === 'unlit') return new THREE.MeshBasicMaterial({ ...shape(material), map: material.map, color: material.color, toneMapped: false })
  if (look === 'lit') {
    return new THREE.MeshStandardMaterial({ ...shape(material), map: material.map, color: material.color, roughness: 0.85, metalness: 0 })
  }
  return raw(material, look)
}

/** A picture of a material as a canvas, not larger than `most` on its long side. */
export function draw(texture: THREE.Texture, id: LayerId, value: number, most: number): HTMLCanvasElement | null {
  const image = texture.image as (CanvasImageSource & { width: number; height: number }) | null
  if (!image?.width) return null
  const scale = Math.min(1, most / Math.max(image.width, image.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(image.width * scale)
  canvas.height = Math.round(image.height * scale)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return null
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  const channel = CHANNEL[id]
  if (channel !== undefined) {
    const picture = context.getImageData(0, 0, canvas.width, canvas.height)
    const { data } = picture
    for (let i = 0; i < data.length; i += 4) {
      data[i] = data[i + 1] = data[i + 2] = data[i + channel] * value
      data[i + 3] = 255
    }
    context.putImageData(picture, 0, 0)
  }
  return canvas
}

/** Draws a loaded model in other ways, and shows what its material is made of. */
export class ModelLooks {
  readonly info: ModelInfo
  look: Look
  private readonly parts: { mesh: THREE.Mesh; own: THREE.Material | THREE.Material[] }[] = []
  private readonly made = new Map<string, THREE.Material>()
  /** The material that covers most of the model. Its pictures are shown. */
  private readonly main: Source | null
  private wires: THREE.Mesh[] = []

  constructor(model: THREE.Object3D) {
    const covered = new Map<THREE.Material, number>()
    model.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return
      this.parts.push({ mesh: object, own: object.material })
      const own = [object.material].flat()
      for (const material of own) covered.set(material, (covered.get(material) ?? 0) + trianglesOf(object) / own.length)
    })
    this.main = ([...covered].sort((a, b) => b[1] - a[1])[0]?.[0] as Source | undefined) ?? null
    const sum = (read: (mesh: THREE.Mesh) => number) => this.parts.reduce((total, { mesh }) => total + read(mesh), 0)
    // This app says in the file that the colours came from photos.
    this.look = this.main && (!isStandard(this.main) || this.main.userData.lightInColors) ? 'unlit' : 'lit'
    this.info = {
      triangles: Math.round(sum(trianglesOf)),
      vertices: sum(({ geometry }) => geometry.attributes.position.count),
      materials: covered.size,
      layers: (Object.keys(NAMES) as LayerId[]).map((id) => this.layer(id)),
      hasUv: this.parts.some(({ mesh }) => mesh.geometry.attributes.uv !== undefined),
      start: this.look,
    }
    this.show(this.look)
  }

  private layer(id: LayerId): Layer {
    const { main } = this
    const texture = main && textureOf(main, id)
    const preview = texture ? draw(texture, id, valueOf(main, id) ?? 1, 96) : null
    const image = texture?.image as { width: number; height: number } | null | undefined
    return {
      id,
      name: NAMES[id],
      look: LOOK_OF[id],
      preview: preview?.toDataURL('image/webp', 0.8) ?? null,
      value: main && !texture ? valueOf(main, id) : null,
      size: image ? [image.width, image.height] : null,
    }
  }

  show(look: Look) {
    this.look = look
    for (const { mesh, own } of this.parts) {
      mesh.material = Array.isArray(own) ? own.map((material) => this.drawn(material, look)) : this.drawn(own, look)
    }
  }

  private drawn(own: THREE.Material, look: Look): THREE.Material {
    if (look === (isStandard(own as Source) ? 'lit' : 'unlit')) return own
    const key = `${own.uuid} ${look}`
    const drawn = this.made.get(key) ?? make(own as Source, look)
    this.made.set(key, drawn)
    return drawn
  }

  /** Many thin lines on top of each other would hide the model. */
  private strength() {
    return Math.min(0.5, Math.max(0.03, 6_000 / this.info.triangles))
  }

  /** The edges of all triangles, over whatever look there is. */
  setWires(visible: boolean, colour: THREE.Color) {
    if (visible && this.wires.length === 0) {
      const material = new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: this.strength(), toneMapped: false, depthWrite: false })
      material.color = colour
      // A hair in front of the surface that the edges lie on.
      material.onBeforeCompile = (shader) => {
        shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n gl_Position.z -= 0.0004 * gl_Position.w;')
      }
      this.made.set('wires', material)
      this.wires = this.parts.map(({ mesh }) => {
        const wire = mesh.clone(false)
        wire.material = material
        wire.castShadow = wire.receiveShadow = false
        mesh.parent?.add(wire)
        return wire
      })
    }
    for (const wire of this.wires) wire.visible = visible
  }

  /** A picture of the material laid flat, or null when the file has none. */
  picture(id: LayerId, most = 2048): HTMLCanvasElement | null {
    const texture = this.main && textureOf(this.main, id)
    return texture ? draw(texture, id, valueOf(this.main!, id) ?? 1, most) : null
  }

  /** Where the surface is cut to lay it flat, and all triangles too when there are few enough to see. */
  uvLines(size: number, colour: string): HTMLCanvasElement | null {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    if (!context || !this.info.hasUv) return null
    context.strokeStyle = colour
    const parts = this.parts.filter(({ mesh, own }) => mesh.geometry.attributes.uv && [own].flat().includes(this.main!))
    const few = parts.reduce((sum, { mesh }) => sum + trianglesOf(mesh), 0) < FEW
    for (const { mesh } of parts) {
      const { uv } = mesh.geometry.attributes
      const { inner, seams } = edgesOf(mesh.geometry)
      const stroke = (edges: ArrayLike<number>, width: number, strength: number) => {
        context.beginPath()
        for (let i = 0; i < edges.length; i += 2) {
          context.moveTo(uv.getX(edges[i]) * size, uv.getY(edges[i]) * size)
          context.lineTo(uv.getX(edges[i + 1]) * size, uv.getY(edges[i + 1]) * size)
        }
        context.lineWidth = width
        context.globalAlpha = strength
        context.stroke()
      }
      if (few) stroke(inner, size / 2000, 0.5)
      stroke(seams, size / 700, 1)
    }
    return canvas
  }

  /** The pieces with the materials of the file, whatever is shown now. */
  get originals(): Part[] {
    return this.parts.map(({ mesh, own }) => ({ mesh, material: [own].flat()[0] as Source }))
  }

  dispose() {
    for (const wire of this.wires) wire.removeFromParent()
    for (const { mesh, own } of this.parts) mesh.material = own
    for (const material of this.made.values()) material.dispose()
  }
}
