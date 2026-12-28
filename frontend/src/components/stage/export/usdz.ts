import * as THREE from 'three'
import { USDZExporter } from 'three/examples/jsm/exporters/USDZExporter.js'
import type { Vec3 } from '../../../lib/framing'
import type { Source } from '../looks'
import { Part, place, pointsOf, scaleTo, Work } from './parts'

/** For a picture in augmented reality on a phone. Larger ones take its memory. */
const PIXELS = 2048

/** The format knows only materials that are lit. */
function lit(material: Source): THREE.MeshStandardMaterial {
  if (material instanceof THREE.MeshStandardMaterial) return material
  return new THREE.MeshStandardMaterial({
    map: material.map,
    color: material.color,
    roughness: 0.85,
    metalness: 0,
    transparent: material.transparent,
    opacity: material.opacity,
    alphaTest: material.alphaTest,
  })
}

/** For AR on iPhone and iPad: the model at its real size, standing on the floor. */
export async function toUsdz(parts: Part[], up: Vec3, height: number, { pause }: Work): Promise<Blob> {
  const pieces = place(parts, up, [0, 1, 0])
  const box = new THREE.Box3()
  const point = new THREE.Vector3()
  for (const piece of pieces) {
    const points = pointsOf(piece)
    for (let i = 0; i < points.length; i += 3) box.expandByPoint(point.fromArray(points, i))
    await pause(0)
  }
  const metres = scaleTo(height, box.max.y - box.min.y) / 1000
  const middle = box.getCenter(new THREE.Vector3())
  const toFloor = new THREE.Matrix4()
    .makeScale(metres, metres, metres)
    .multiply(new THREE.Matrix4().makeTranslation(-middle.x, -box.min.y, -middle.z))

  const made = new Map<Source, THREE.MeshStandardMaterial>()
  const model = new THREE.Group()
  for (const { mesh, material, matrix } of pieces) {
    if (!made.has(material)) made.set(material, lit(material))
    const copy = new THREE.Mesh(mesh.geometry, made.get(material))
    copy.name = 'part'
    copy.matrixAutoUpdate = false
    copy.matrix.multiplyMatrices(toFloor, matrix)
    model.add(copy)
  }
  await pause(0)
  const bytes = await new USDZExporter().parseAsync(model, { maxTextureSize: PIXELS })
  await pause(1)
  for (const [own, copy] of made) if (own !== copy) copy.dispose()
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'model/vnd.usdz+zip' })
}
