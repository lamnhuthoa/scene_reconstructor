import type { Vec3 } from '../../../lib/framing'
import { countEdges } from '../looks'
import { cornersOf, Part, place, pointsOf, Work } from './parts'
import { lines, zip } from './zip'

/** Only the shape, as printers want it: Z is up, it stands on zero, and triangles share their points. */
export interface Solid {
  points: Float32Array
  corners: Uint32Array
  /** Width, depth and height, in the units of the file it came from. */
  size: Vec3
  /** Edges that do not lie between exactly two triangles. Without any, the shape is closed. */
  open: number
}

/** Gives points at the same place the same number. A UV map cuts surfaces open, and this closes them. */
export function weld(points: Float32Array): { points: Float32Array; numbers: Uint32Array } {
  const count = points.length / 3
  // Adding zero turns -0 into 0, which has other bits.
  for (let i = 0; i < points.length; i++) points[i] += 0
  const bits = new Uint32Array(points.buffer, points.byteOffset, points.length)
  let slots = 16
  while (slots < count * 2) slots *= 2
  const table = new Int32Array(slots).fill(-1)
  const kept = new Uint32Array(count)
  const numbers = new Uint32Array(count)
  let next = 0
  for (let i = 0; i < count; i++) {
    const [x, y, z] = [bits[i * 3], bits[i * 3 + 1], bits[i * 3 + 2]]
    let hash = Math.imul(Math.imul(Math.imul(x, 0x9e3779b1) ^ y, 0x85ebca6b) ^ z, 0xc2b2ae35)
    hash ^= hash >>> 15
    for (let slot = hash & (slots - 1); ; slot = (slot + 1) & (slots - 1)) {
      const found = table[slot]
      if (found < 0) {
        table[slot] = next
        kept[next] = i
        numbers[i] = next++
        break
      }
      const at = kept[found] * 3
      if (bits[at] === x && bits[at + 1] === y && bits[at + 2] === z) {
        numbers[i] = found
        break
      }
    }
  }
  const welded = new Float32Array(next * 3)
  for (let i = 0; i < next; i++) for (let k = 0; k < 3; k++) welded[i * 3 + k] = points[kept[i] * 3 + k]
  return { points: welded, numbers }
}

export async function solidOf(parts: Part[], up: Vec3, { pause }: Work): Promise<Solid> {
  const pieces = place(parts, up, [0, 0, 1])
  const shapes: { points: Float32Array; corners: Uint32Array }[] = []
  for (const piece of pieces) {
    shapes.push({ points: pointsOf(piece), corners: cornersOf(piece) })
    await pause(0)
  }
  const all = new Float32Array(shapes.reduce((sum, { points }) => sum + points.length, 0))
  const triangles = new Uint32Array(shapes.reduce((sum, { corners }) => sum + corners.length, 0))
  let [point, corner] = [0, 0]
  for (const { points, corners } of shapes) {
    all.set(points, point)
    for (let i = 0; i < corners.length; i++) triangles[corner + i] = corners[i] + point / 3
    point += points.length
    corner += corners.length
  }
  const { points, numbers } = weld(all)
  await pause(0)

  let kept = 0
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = [numbers[triangles[i]], numbers[triangles[i + 1]], numbers[triangles[i + 2]]]
    // A triangle without an area only confuses the program that cuts the layers.
    if (a === b || b === c || c === a) continue
    triangles[kept++] = a
    triangles[kept++] = b
    triangles[kept++] = c
  }
  const corners = triangles.slice(0, kept)
  if (kept === 0) throw new Error('This model has no surface.')

  const low = [Infinity, Infinity, Infinity]
  const high = [-Infinity, -Infinity, -Infinity]
  for (const i of corners) {
    for (let k = 0; k < 3; k++) {
      const value = points[i * 3 + k]
      if (value < low[k]) low[k] = value
      if (value > high[k]) high[k] = value
    }
  }
  for (let i = 0; i < points.length; i++) points[i] -= i % 3 === 2 ? low[2] : (low[i % 3] + high[i % 3]) / 2
  await pause(0)
  const { others } = countEdges(corners, points.length / 3)
  return { points, corners, size: [high[0] - low[0], high[1] - low[1], high[2] - low[2]], open: others }
}

/** Triangles alone, in millimetres. Every program for printing reads it. */
export async function toStl({ points, corners }: Solid, scale: number, { pause }: Work): Promise<Blob> {
  const count = corners.length / 3
  const bytes = new ArrayBuffer(84 + count * 50)
  const view = new DataView(bytes)
  // Must not begin with "solid", which would announce text.
  new Uint8Array(bytes).set(new TextEncoder().encode('Scene Reconstructor, in millimetres'))
  view.setUint32(80, count, true)
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [corners[i * 3] * 3, corners[i * 3 + 1] * 3, corners[i * 3 + 2] * 3]
    const [ux, uy, uz] = [points[b] - points[a], points[b + 1] - points[a + 1], points[b + 2] - points[a + 2]]
    const [vx, vy, vz] = [points[c] - points[a], points[c + 1] - points[a + 1], points[c + 2] - points[a + 2]]
    const normal = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
    const length = Math.hypot(...normal) || 1
    let at = 84 + i * 50
    for (const value of normal) {
      view.setFloat32(at, value / length, true)
      at += 4
    }
    for (const corner of [a, b, c]) {
      for (let k = 0; k < 3; k++) {
        view.setFloat32(at, points[corner + k] * scale, true)
        at += 4
      }
    }
    if (i % 50_000 === 49_999) await pause(i / count)
  }
  return new Blob([bytes], { type: 'model/stl' })
}

const TYPES = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`
const LINKS = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="model" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`

/** The newer format for printing: it says that it is in millimetres, and triangles share their points. */
export async function to3mf({ points, corners, size }: Solid, scale: number, { pause }: Work): Promise<Blob> {
  const [vertices, triangles] = [points.length / 3, corners.length / 3]
  // A tenth of a micrometre, far below what a printer can do.
  const mm = (at: number) => Math.round(points[at] * scale * 1e4) / 1e4
  // The whole shape has to lie at positive places.
  const [x, y] = [(size[0] * scale) / 2, (size[1] * scale) / 2].map((half) => Math.ceil(half + 1))
  let written = 0
  function* model() {
    yield '<?xml version="1.0" encoding="UTF-8"?>\n<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">Scene Reconstructor</metadata><resources><object id="1" type="model"><mesh><vertices>\n'
    for (const text of lines(vertices, (i) => `<vertex x="${mm(i * 3)}" y="${mm(i * 3 + 1)}" z="${mm(i * 3 + 2)}"/>\n`)) {
      written += 20_000
      yield text
    }
    yield '</vertices><triangles>\n'
    for (const text of lines(triangles, (i) => `<triangle v1="${corners[i * 3]}" v2="${corners[i * 3 + 1]}" v3="${corners[i * 3 + 2]}"/>\n`)) {
      written += 20_000
      yield text
    }
    yield `</triangles></mesh></object></resources><build><item objectid="1" transform="1 0 0 0 1 0 0 0 1 ${x} ${y} 0"/></build></model>`
  }
  return zip(
    [
      { name: '[Content_Types].xml', content: () => [TYPES] },
      { name: '_rels/.rels', content: () => [LINKS] },
      { name: '3D/3dmodel.model', content: model },
    ],
    'model/3mf',
    () => pause(Math.min(1, written / (vertices + triangles))),
  )
}
