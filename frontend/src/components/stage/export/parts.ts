import * as THREE from 'three'
import type { Vec3 } from '../../../lib/framing'
import type { Source } from '../looks'

/** A piece of a model with the material that its file gave it. */
export interface Part {
  mesh: THREE.Mesh
  material: Source
}

/** The same piece where it stands. A piece that the file repeats comes once for each copy. */
export interface Placed extends Part {
  matrix: THREE.Matrix4
}

/** What a writer needs from the page around it. */
export interface Work {
  /** Lets the page draw, and throws when nobody waits for the file any more. */
  pause: (done: number) => Promise<void>
}

/** Every piece as it stands when `up` points along `to`. */
export function place(parts: Part[], up: Vec3, to: Vec3): Placed[] {
  const turn = new THREE.Matrix4().makeRotationFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...up).normalize(), new THREE.Vector3(...to)),
  )
  return parts.flatMap(({ mesh, material }): Placed[] => {
    mesh.updateWorldMatrix(true, false)
    const world = turn.clone().multiply(mesh.matrixWorld)
    if (!(mesh instanceof THREE.InstancedMesh)) return [{ mesh, material, matrix: world }]
    return Array.from({ length: mesh.count }, (_, i) => {
      const matrix = new THREE.Matrix4()
      mesh.getMatrixAt(i, matrix)
      return { mesh, material, matrix: matrix.premultiply(world) }
    })
  })
}

/** How much larger a model has to be. A flat one that lies down can have no height. */
export function scaleTo(height: number, now: number): number {
  const scale = height / now
  if (!Number.isFinite(scale)) throw new Error('This model is flat, so it cannot be given a height.')
  return scale
}

/** All points of a piece, in the pose that is on the screen. */
export function pointsOf({ mesh, matrix }: Placed): Float32Array {
  const { count } = mesh.geometry.attributes.position
  const points = new Float32Array(count * 3)
  const point = new THREE.Vector3()
  for (let i = 0; i < count; i++) mesh.getVertexPosition(i, point).applyMatrix4(matrix).toArray(points, i * 3)
  return points
}

/** Three points for each triangle. A mirrored piece is turned, so that its outside stays outside. */
export function cornersOf({ mesh, matrix }: Placed): Uint32Array {
  const { index, attributes } = mesh.geometry
  const count = index?.count ?? attributes.position.count
  const corners = new Uint32Array(count - (count % 3))
  for (let i = 0; i < corners.length; i++) corners[i] = index ? index.getX(i) : i
  if (matrix.determinant() < 0) {
    for (let i = 0; i < corners.length; i += 3) [corners[i], corners[i + 1]] = [corners[i + 1], corners[i]]
  }
  return corners
}
