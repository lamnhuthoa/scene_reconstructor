import { SceneManifest } from '../types'

export type Vec3 = [number, number, number]
export type UpAxis = '+y' | '-y' | '+z' | '-z'

/** `auto` is the exact direction found from the photos. */
export type UpChoice = UpAxis | 'auto'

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

/** The vertical angle the camera sees, in degrees. A long lens, so that objects keep their shape. */
export const FIELD_OF_VIEW = 36

/** How far the marks of the turntable reach out, in ring radii. */
export const RING_REACH = 1.085

export const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

export const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]

/** `a` moved along `b`. */
export const along = (a: Vec3, b: Vec3, distance: number): Vec3 => [
  a[0] + b[0] * distance,
  a[1] + b[1] * distance,
  a[2] + b[2] * distance,
]

export const minus = (a: Vec3, b: Vec3): Vec3 => along(a, b, -1)

export function unit(v: Vec3): Vec3 {
  const length = Math.hypot(...v) || 1
  return [v[0] / length, v[1] / length, v[2] / length]
}

export function nextUpAxis(axis: UpChoice): UpAxis {
  // From `auto`, indexOf gives -1, so the first axis follows.
  return UP_AXES[(UP_AXES.indexOf(axis as UpAxis) + 1) % UP_AXES.length]
}

/** The up axis a manifest suggests, or Y when it says nothing usable. */
export function manifestUpAxis(manifest: SceneManifest | null): UpAxis {
  const hint = manifest?.viewer?.cameraUp
  return UP_AXES.find((axis) => UP_VECTORS[axis].every((v, i) => v === hint?.[i])) ?? '+y'
}

function direction(value: unknown): Vec3 | null {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite)) return null
  const vector = value as Vec3
  return Math.hypot(...vector) > 0.01 ? unit(vector) : null
}

/** The exact up direction in a manifest, as a unit vector. */
export const manifestUp = (manifest: SceneManifest | null) => direction(manifest?.viewer?.up)

/** The side the first photo was taken from, which is usually the front. */
export const manifestFront = (manifest: SceneManifest | null) => direction(manifest?.viewer?.front)

/** The box around most of the points. A few stray splats far away must not decide it. */
export function boundsOfPoints(points: Vec3[]): Bounds | null {
  const finite = points.filter((point) => point.every(Number.isFinite))
  if (finite.length === 0) return null
  const sides = [0, 1, 2].map((i) => {
    const sorted = finite.map((point) => point[i]).sort((a, b) => a - b)
    const cut = Math.floor(sorted.length / 100)
    return [sorted[cut], sorted[sorted.length - 1 - cut]]
  })
  const min = sides.map(([low]) => low) as Vec3
  const max = sides.map(([, high]) => high) as Vec3
  return {
    center: min.map((v, i) => (v + max[i]) / 2) as Vec3,
    radius: Math.max(Math.hypot(...minus(max, min)) / 2, 0.01),
    min,
    max,
  }
}

/** The direction from the scene to the first view: slightly raised, and to one side unless the front is known. */
export function viewDirection(up: Vec3, front: Vec3 | null = null): Vec3 {
  const ahead = front && along(front, up, -dot(front, up))
  if (ahead && Math.hypot(...ahead) > 0.1) return unit(along(unit(ahead), up, 0.42))
  const side: Vec3 = Math.abs(up[0]) > 0.9 ? [0, 1, 0] : [1, 0, 0]
  const right = unit(along(side, up, -dot(side, up)))
  return unit(along(along(along([0, 0, 0], cross(right, up), 0.9), up, 0.4), right, 0.3))
}

/** The turntable under a scene, in the units of the scene. */
export interface Table {
  /** The middle of the ring, on the floor. */
  center: Vec3
  up: Vec3
  /** From the middle to the 0 mark, where the first view stands. */
  front: Vec3
  /** From the middle to the 90 mark. */
  right: Vec3
  /** Of the ring. */
  radius: number
  /** Half the width of the scene. */
  reach: number
  /** Of the scene above the floor. */
  height: number
}

/** Something to put on a turntable. The points are a sample of its surface or its splats. */
export interface Subject {
  bounds: Bounds
  points: Vec3[]
}

/** The lowest and highest place of a subject, measured from the middle of its bounds. */
function extent({ bounds: { min, max, center }, points }: Subject, up: Vec3): [low: number, high: number] {
  const rise = up.reduce((sum, v, i) => sum + (Math.abs(v) * (max[i] - min[i])) / 2, 0)
  if (points.length < 100 || up.some((v) => Math.abs(v) > 0.9999)) return [-rise, rise]
  // The box does not lean with the scene, so its corners stick out. The points know better.
  const levels = points.map((point) => dot(minus(point, center), up)).sort((a, b) => a - b)
  const cut = Math.floor(levels.length / 100)
  return [Math.max(-rise, levels[cut]), Math.min(rise, levels[levels.length - 1 - cut])]
}

/** The turntable for a subject. `view` is the direction from the subject to the first view. */
export function tableUnder(subject: Subject, up: Vec3, view: Vec3): Table {
  const { min, max, center } = subject.bounds
  const [low, high] = extent(subject, up)
  const height = Math.max(high - low, 0.001)
  // A side counts by how flat it lies on the floor.
  const widths = up.map((v, i) => ((max[i] - min[i]) / 2) * Math.sqrt(Math.max(0, 1 - v * v)))
  const reach = Math.max(...widths, height * 0.05)
  const flatten = (v: Vec3) => along(v, up, -dot(v, up))
  const flat = flatten(view)
  const front = unit(Math.hypot(...flat) > 1e-3 ? flat : flatten(viewDirection(up)))
  return { center: along(center, up, low), up, front, right: cross(up, front), radius: reach * 1.3, reach, height }
}

/** How wide a subject is at each height, as pairs of height and distance from the middle.
 * It covers every side, so nothing leaves the picture when the scene turns. */
export type Outline = [height: number, reach: number][]

export function outline(table: Table, points: Vec3[], levels = 32): Outline {
  const found: number[][] = Array.from({ length: levels }, () => [])
  const above: number[] = []
  for (const point of points) {
    const offset = minus(point, table.center)
    const height = dot(offset, table.up)
    const reach = Math.hypot(...along(offset, table.up, -height))
    const level = Math.floor((height / table.height) * levels)
    if (level < 0 || reach > table.radius) continue
    if (level < levels) found[level].push(reach)
    else if (height < table.height * 1.2) above.push(height)
  }
  const shape = found.flatMap((reaches, i): Outline => {
    if (reaches.length === 0) return []
    // Stray splats do not count.
    const reach = reaches.sort((a, b) => a - b)[Math.ceil(reaches.length * 0.98) - 1]
    return [[(table.height * i) / levels, reach], [(table.height * (i + 1)) / levels, reach]]
  })
  // The bounds of a splat scene leave out its outermost splats, and with them the tip of a roof.
  const tip = above.sort((a, b) => b - a)[Math.floor(points.length / 1000)]
  if (tip) shape.push([tip, table.reach * 0.1])
  return shape.length ? shape : [[0, table.reach], [table.height, table.reach]]
}

/** Where a subject touches the floor: a circle around `x`, `z`, in ring radii, with z towards the first view. */
export interface Foot {
  x: number
  z: number
  reach: number
}

/** The soft shadow ends this far outside the foot. */
const SHADOW_EDGE = 0.32

export function footOf(table: Table, points: Vec3[]): Foot {
  const low = points.flatMap((point) => {
    const offset = minus(point, table.center)
    const height = dot(offset, table.up) / table.height
    const [x, z] = [dot(offset, table.right) / table.radius, dot(offset, table.front) / table.radius]
    return Math.abs(height) < 0.1 && Math.hypot(x, z) < 1 ? [[x, z]] : []
  })
  if (low.length < 20) return { x: 0, z: 0, reach: 0.5 }
  const [across, ahead] = [0, 1].map((side) => {
    const sorted = low.map((place) => place[side]).sort((a, b) => a - b)
    // Without the few splats that lie around the foot.
    const cut = Math.floor(sorted.length * 0.03)
    const [from, to] = [sorted[cut], sorted[sorted.length - 1 - cut]]
    return { middle: (from + to) / 2, half: (to - from) / 2 }
  })
  return { x: across.middle, z: ahead.middle, reach: Math.max(across.half, ahead.half, 0.1) }
}

/** The contact shadow for a foot: how far it reaches, and up to which share of that it is dark. */
export function shadowOf({ x, z, reach }: Foot): { reach: number; dark: number } {
  // It ends before the marks begin.
  const outer = Math.max(0.1, Math.min(reach + SHADOW_EDGE, 0.98 - Math.hypot(x, z)))
  return { reach: outer, dark: Math.min(0.8, (reach * 0.72) / outer) }
}

/** Room to keep free around the scene, in pixels. */
export interface Room {
  top: number
  side: number
  bottom: number
}

/** Space for the numbers and the reading, less of it on a small stage. */
export function roomAround(width: number, height: number, ring: boolean): Room {
  const top = Math.min(32, height * 0.06)
  if (!ring) return { top, side: Math.min(32, width * 0.05), bottom: top }
  return { top, side: Math.min(48, Math.max(36, width * 0.07)), bottom: Math.min(60, Math.max(44, height * 0.1)) }
}

export interface View {
  position: Vec3
  target: Vec3
}

/**
 * The closest view from `direction` that shows the whole scene, and the ring when there is one.
 * It stays on the axis of the turntable, so the scene turns in the middle of the picture.
 */
export function fitView(
  table: Table,
  shape: Outline,
  direction: Vec3,
  { width, height, ring }: { width: number; height: number; ring: boolean },
): View {
  const back = unit(direction)
  const right = unit(cross(table.up, back))
  const upward = cross(back, right)
  const room = roomAround(width, height, ring)
  const tall = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  const top = tall * (1 - (2 * room.top) / height)
  const bottom = tall * (1 - (2 * room.bottom) / height)
  const side = tall * (width / height) * (1 - (2 * room.side) / width)

  let nearest = Infinity
  let highest = -Infinity
  let lowest = -Infinity
  const circles = ring ? [...shape, [0, table.radius * RING_REACH]] : shape
  for (const [level, reach] of circles) {
    for (let i = 0; i < 36; i++) {
      const angle = (i * Math.PI) / 18
      const flat = along(along([0, 0, 0], table.right, reach * Math.sin(angle)), table.front, reach * Math.cos(angle))
      const point = along(flat, table.up, level)
      const depth = -dot(point, back)
      // What each edge of the picture allows, written for a camera at depth 0.
      nearest = Math.min(nearest, depth - Math.abs(dot(point, right)) / side)
      highest = Math.max(highest, dot(point, upward) - top * depth)
      lowest = Math.max(lowest, -dot(point, upward) - bottom * depth)
    }
  }
  const depth = Math.min(nearest, -(highest + lowest) / (top + bottom))
  // Free space goes above the scene rather than below it, so that it stands and does not float.
  const [floor, ceiling] = [highest + top * depth, -lowest - bottom * depth]
  const rise = floor + (ceiling - floor) * 0.6
  const position = along(along(table.center, back, -depth), upward, rise)
  // The camera looks at the axis of the turntable.
  const offset = minus(position, table.center)
  const level = dot(offset, table.up)
  const away = Math.hypot(...along(offset, table.up, -level))
  const slope = dot(back, table.up)
  const distance = away / Math.max(Math.sqrt(Math.max(0, 1 - slope ** 2)), 0.05)
  return { position, target: along(position, back, -distance) }
}

/** How high the middle of the turntable stands in a view: 0 is the top of the picture, 1 the bottom. */
export function floorLevel(table: Table, { position, target }: View): number {
  const ahead = unit(minus(target, position))
  const upward = cross(unit(cross(ahead, table.up)), ahead)
  const offset = minus(table.center, position)
  const tall = Math.tan((FIELD_OF_VIEW * Math.PI) / 360)
  return (1 - dot(offset, upward) / dot(offset, ahead) / tall) / 2
}

/** The first view of a scene as a frame of its own: what it looks at, its axes and its distance. */
export interface HomeFrame {
  target: Vec3
  axes: [right: Vec3, up: Vec3, front: Vec3]
  distance: number
}

/** A view in the frame of a scene, so that it means the same in a scene with another frame. */
export function intoFrame({ target, axes, distance }: HomeFrame, view: View): View {
  const convert = (place: Vec3) => axes.map((axis) => dot(minus(place, target), axis) / distance) as Vec3
  return { position: convert(view.position), target: convert(view.target) }
}

export function outOfFrame({ target, axes, distance }: HomeFrame, view: View): View {
  const convert = (place: Vec3) => axes.reduce((sum, axis, i) => along(sum, axis, place[i] * distance), target)
  return { position: convert(view.position), target: convert(view.target) }
}
