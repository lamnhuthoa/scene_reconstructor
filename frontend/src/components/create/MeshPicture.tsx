type Vector = [number, number, number]
type Triangle = [Vector, Vector, Vector]

const unit = ([x, y, z]: Vector): Vector => {
  const length = Math.hypot(x, y, z)
  return [x / length, y / length, z / length]
}
const between = (a: Vector, b: Vector): Vector => unit([a[0] + b[0], a[1] + b[1], a[2] + b[2]])

const G = (1 + Math.sqrt(5)) / 2
const CORNERS = (
  [
    [-1, G, 0], [1, G, 0], [-1, -G, 0], [1, -G, 0], [0, -1, G], [0, 1, G],
    [0, -1, -G], [0, 1, -G], [G, 0, -1], [G, 0, 1], [-G, 0, -1], [-G, 0, 1],
  ] as Vector[]
).map(unit)
const FACES = [
  [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
  [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
]

const divide = ([a, b, c]: Triangle): Triangle[] => {
  const [ab, bc, ca] = [between(a, b), between(b, c), between(c, a)]
  return [[a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]]
}

/** Turned a little, so that no edge is upright. */
function look([x, y, z]: Vector): Vector {
  const [s, c] = [Math.sin(0.5), Math.cos(0.5)]
  const [u, w] = [x * c + z * s, z * c - x * s]
  return [u, y * 0.94 - w * 0.34, w * 0.94 + y * 0.34]
}

/** The front of a ball, as lines. */
function ball(times: number): string {
  let triangles = FACES.map((face) => face.map((corner) => CORNERS[corner]) as Triangle)
  for (let i = 0; i < times; i++) triangles = triangles.flatMap(divide)
  return triangles
    .map((triangle) => triangle.map(look) as Triangle)
    .filter(([a, b, c]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0)
    .map((triangle) => `M${triangle.map(([x, y]) => `${(60 + x * 36).toFixed(1)} ${(46 - y * 36).toFixed(1)}`).join('L')}z`)
    .join('')
}

const BALLS: Record<string, { path: string; width: number }> = {
  light: { path: ball(0), width: 1.8 },
  balanced: { path: ball(1), width: 1.4 },
  detailed: { path: ball(2), width: 1 },
}

/** Few, more or many triangles on the same shape. */
export default function MeshPicture({ detail, className = '' }: { detail: string; className?: string }) {
  const { path, width } = BALLS[detail] ?? BALLS.balanced
  return (
    <svg viewBox="0 0 120 92" aria-hidden="true" className={className}>
      <path d={path} fill="currentColor" fillOpacity="0.14" stroke="currentColor" strokeWidth={width} strokeLinejoin="round" />
    </svg>
  )
}
