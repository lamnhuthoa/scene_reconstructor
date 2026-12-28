import { cross, dot, Foot, minus, Outline, RING_REACH, Table, Vec3 } from './framing'

/**
 * How a camera sees the floor: a 3 x 3 matrix, row by row. It turns a place on the floor, with x to
 * the right and z towards the viewer in ring radii, into a place in a picture, in pixels.
 */
export type Floor = readonly number[]

export type Point = [x: number, y: number]

/** Where the numbers and the needle of the ring stand, and what they read. */
export interface FloorView {
  floor: Floor
  /** Degrees between the first view and this one. */
  heading: number
  /** The camera, in ring radii: to the right of the middle, above the floor and in front. */
  eye: Vec3
}

/** A picture of a subject without its background, and the floor it stands on. */
export interface Standing {
  url: string
  width: number
  height: number
  /** Null when the picture is cut off at its edges, so that it cannot stand by itself. */
  floor: Floor | null
  /** Where the subject touches the floor, for its shadow. */
  foot: Foot
}

/** The lengths of the marks, in ring radii. */
export const SMALL_MARK: Point = [1.012, 1.055]
export const LONG_MARK: Point = [1, RING_REACH]

/** The place `x`, `z` of the floor in the picture, or null when it is behind the camera. */
export function project(floor: Floor, x: number, z: number): Point | null {
  const depth = floor[6] * x + floor[7] * z + floor[8]
  if (depth <= 1e-6) return null
  return [(floor[0] * x + floor[1] * z + floor[2]) / depth, (floor[3] * x + floor[4] * z + floor[5]) / depth]
}

/** The same for a place on the ring: degrees from the viewer to the right, and ring radii. */
export function onRing(floor: Floor, degrees: number, reach = 1): Point | null {
  const angle = (degrees * Math.PI) / 180
  return project(floor, reach * Math.sin(angle), reach * Math.cos(angle))
}

/** Moves and scales the picture under a floor. */
export function placeFloor(floor: Floor, scale: number, left = 0, top = 0): Floor {
  const row = (at: number, offset: number) => [0, 1, 2].map((i) => scale * (floor[at + i] - offset * floor[6 + i]))
  return [...row(0, left), ...row(3, top), ...floor.slice(6)]
}

/** The floor for a drawn camera at this height and distance. All in ring radii: the middle of the
 * ring is at 0, 0 and its radius there is 1. */
export function drawnFloor(height: number, distance: number): Floor {
  const length = Math.hypot(height, distance)
  return [1, 0, 0, 0, height / length, 0, 0, -distance / length ** 2, 1]
}

/** Degrees from 0 to 360. */
export const turnOf = (degrees: number) => ((degrees % 360) + 360) % 360

/** Degrees from -180 to 180. */
export const signedTurn = (degrees: number) => turnOf(degrees + 180) - 180

/** Which mark of the ring faces a camera. `right` is the camera's own right. */
export function headingOf(table: Table, right: Vec3): number {
  const front = cross(right, table.up)
  return turnOf((Math.atan2(dot(front, table.right), dot(front, table.front)) * 180) / Math.PI)
}

/**
 * How the camera of a scene sees its turntable. `matrix` is projection times view, column by column.
 */
export function floorView(
  table: Table,
  camera: { matrix: ArrayLike<number>; position: Vec3; right: Vec3 },
  width: number,
  height: number,
): FloorView {
  const { matrix } = camera
  const front = cross(camera.right, table.up)
  const flat = Math.hypot(...front) || 1
  // Three places on the floor, as the columns of the matrix.
  const columns = [
    [...cross(table.up, front).map((v) => (v / flat) * table.radius), 0],
    [...front.map((v) => (v / flat) * table.radius), 0],
    [...table.center, 1],
  ].map((v) => [0, 1, 3].map((row) => v.reduce((sum, part, i) => sum + part * matrix[i * 4 + row], 0)))
  const [across, up, depth] = [0, 1, 2].map((row) => columns.map((column) => column[row]))
  const offset = minus(camera.position, table.center)
  return {
    floor: [
      ...across.map((v, i) => ((v + depth[i]) * width) / 2),
      ...up.map((v, i) => ((depth[i] - v) * height) / 2),
      ...depth,
    ],
    heading: headingOf(table, camera.right),
    eye: [
      dot(offset, cross(table.up, front)) / flat / table.radius,
      dot(offset, table.up) / table.radius,
      dot(offset, front) / flat / table.radius,
    ],
  }
}

/** Whether a subject hides a place on the ring. `outline` is its outline in ring radii. */
export function isCovered(eye: Vec3, degrees: number, outline: Outline): boolean {
  const angle = (degrees * Math.PI) / 180
  const [x, z] = [RING_REACH * Math.sin(angle), RING_REACH * Math.cos(angle)]
  return outline.some(([height, reach]) => {
    // Where the line of sight passes this height, from 0 at the camera to 1 on the floor.
    const at = 1 - height / eye[1]
    return at > 0 && at < 1 && Math.hypot(eye[0] + (x - eye[0]) * at, eye[2] + (z - eye[2]) * at) < reach
  })
}

const path = (points: (Point | null)[]) =>
  points.map((point, i) => (point ? `${i && points[i - 1] ? 'L' : 'M'}${point[0].toFixed(2)} ${point[1].toFixed(2)}` : '')).join('')

/** The outline of a circle on the floor, as an SVG path. */
export function circlePath(floor: Floor, reach = 1): string {
  return `${path(Array.from({ length: 120 }, (_, i) => onRing(floor, i * 3, reach)))}Z`
}

/** One line of the ring that points away from its middle. */
export function markLine(floor: Floor, degrees: number, [from, to]: Point): string {
  return path([onRing(floor, degrees, from), onRing(floor, degrees, to)])
}

/** The same as a flat plate with a width in degrees, for marks that stand for a photo. */
export function markPlate(floor: Floor, degrees: number, [from, to]: Point, width: number): string {
  const corner = (side: number, reach: number) => onRing(floor, degrees + side * width * 0.5, reach)
  return `${path([corner(-1, from), corner(-1, to), corner(1, to), corner(1, from)])}Z`
}
