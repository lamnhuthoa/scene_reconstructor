import { SceneManifest } from '../types'

export type Vec3 = [number, number, number]
export type UpAxis = '+y' | '-y' | '+z' | '-z'

export const UP_VECTORS: Record<UpAxis, Vec3> = {
  '+y': [0, 1, 0],
  '-y': [0, -1, 0],
  '+z': [0, 0, 1],
  '-z': [0, 0, -1],
}

export const UP_AXES = Object.keys(UP_VECTORS) as UpAxis[]

export interface Bounds {
  center: Vec3
  radius: number
  min: Vec3
  max: Vec3
}

export const FALLBACK_BOUNDS: Bounds = {
  center: [0, 0, 0],
  radius: 8,
  min: [-8, -8, -8],
  max: [8, 8, 8],
}

export function nextUpAxis(axis: UpAxis): UpAxis {
  return UP_AXES[(UP_AXES.indexOf(axis) + 1) % UP_AXES.length]
}

/** The up axis a manifest suggests, or Y when it says nothing usable. */
export function manifestUpAxis(manifest: SceneManifest | null): UpAxis {
  const hint = manifest?.viewer?.cameraUp
  return UP_AXES.find((axis) => UP_VECTORS[axis].every((v, i) => v === hint?.[i])) ?? '+y'
}

/** A direction perpendicular to `up`, slightly raised and to one side. */
function viewDirection([ux, uy, uz]: Vec3): Vec3 {
  const right: Vec3 = Math.abs(ux) > 0.9 ? [0, 1, 0] : [1, 0, 0]
  const forward: Vec3 = [
    uy * right[2] - uz * right[1],
    uz * right[0] - ux * right[2],
    ux * right[1] - uy * right[0],
  ]
  return [
    -forward[0] * 0.9 + ux * 0.4 + right[0] * 0.3,
    -forward[1] * 0.9 + uy * 0.4 + right[1] * 0.3,
    -forward[2] * 0.9 + uz * 0.4 + right[2] * 0.3,
  ]
}

/** Camera position that shows the whole scene, further back on tall screens. */
export function cameraPosition(bounds: Bounds, up: Vec3, aspect: number): Vec3 {
  const distance = Math.max(bounds.radius, 0.1) * 2.1 * Math.max(1, 1.1 / aspect)
  const direction = viewDirection(up)
  return bounds.center.map((c, i) => c + direction[i] * distance) as Vec3
}
