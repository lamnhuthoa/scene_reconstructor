import * as THREE from 'three'
import type { Vec3 } from '../../../lib/framing'
import type { LayerId, Source } from '../looks'
import { cornersOf, Part, place, pointsOf, Work } from './parts'
import { pictureOf } from './textures'
import { lines, zip, ZipEntry } from './zip'

/** What the material file calls the pictures. The last three are what Blender and others read. */
const MAPS: Record<LayerId, string> = { colour: 'map_Kd', roughness: 'map_Pr', metallic: 'map_Pm', normal: 'norm' }

const short = (value: number) => String(Math.round(value * 1e6) / 1e6)

/** Keeps seven digits, whatever the size of the model is. */
const exact = (value: number) => String(Number(value.toPrecision(7)))

async function describe(material: Source, name: string, folder: ZipEntry[]): Promise<string> {
  const { r, g, b } = material.color.clone().convertLinearToSRGB()
  const text = [`newmtl ${name}`, `Kd ${[r, g, b].map(short).join(' ')}`, `d ${short(material.opacity)}`]
  const standard = material instanceof THREE.MeshStandardMaterial
  text.push(`illum ${standard ? 2 : 0}`)
  for (const id of Object.keys(MAPS) as LayerId[]) {
    const picture = await pictureOf(material, id)
    if (picture) {
      const file = `textures/${name}_${id === 'colour' ? 'basecolor' : id}.${picture.extension}`
      folder.push({ name: file, content: picture.bytes })
      text.push(`${MAPS[id]} ${file}`)
    } else if (standard && id === 'roughness') text.push(`Pr ${short(material.roughness)}`)
    else if (standard && id === 'metallic') text.push(`Pm ${short(material.metalness)}`)
  }
  return `${text.join('\n')}\n`
}

/** The shape with its colours and other textures, as three kinds of files in one folder. Y is up. */
export async function toObj(parts: Part[], up: Vec3, name: string, { pause }: Work): Promise<Blob> {
  const pieces = place(parts, up, [0, 1, 0])
  const materials = [...new Set(pieces.map(({ material }) => material))]
  const pictures: ZipEntry[] = []
  const described: string[] = []
  for (const [i, material] of materials.entries()) {
    described.push(await describe(material, `material_${i + 1}`, pictures))
    await pause(0)
  }

  const total = pieces.reduce((sum, { mesh }) => sum + mesh.geometry.attributes.position.count * 2, 0)
  let written = 0
  function* model() {
    yield `# Scene Reconstructor\nmtllib ${name}.mtl\n`
    // Points, places on the texture and directions are each counted through the whole file.
    let [firstPoint, firstUv, firstNormal] = [1, 1, 1]
    for (const [number, piece] of pieces.entries()) {
      const { mesh, material, matrix } = piece
      const { attributes } = mesh.geometry
      const points = pointsOf(piece)
      const corners = cornersOf(piece)
      const { count } = attributes.position
      const colours = material.vertexColors ? attributes.color : undefined
      const uvs = attributes[material.map?.channel ? `uv${material.map.channel}` : 'uv']
      const normals = attributes.normal
      yield `o part_${number + 1}\n`

      const colour = new THREE.Color()
      const tint = (i: number) => {
        if (!colours) return ''
        colour.setRGB(colours.getX(i), colours.getY(i), colours.getZ(i)).convertLinearToSRGB()
        return ` ${short(colour.r)} ${short(colour.g)} ${short(colour.b)}`
      }
      for (const text of lines(count, (i) => `v ${exact(points[i * 3])} ${exact(points[i * 3 + 1])} ${exact(points[i * 3 + 2])}${tint(i)}\n`)) {
        written += 20_000
        yield text
      }
      if (uvs) {
        const uv = new THREE.Vector2()
        material.map?.updateMatrix()
        yield* lines(count, (i) => {
          uv.set(uvs.getX(i), uvs.getY(i))
          if (material.map) uv.applyMatrix3(material.map.matrix)
          // The first row of a picture is at the top here, and at the bottom in this format.
          return `vt ${short(uv.x)} ${short(1 - uv.y)}\n`
        })
      }
      if (normals) {
        const normal = new THREE.Vector3()
        const turn = new THREE.Matrix3().getNormalMatrix(matrix)
        yield* lines(count, (i) => {
          normal.fromBufferAttribute(normals, i).applyMatrix3(turn).normalize()
          return `vn ${normal.toArray().map((value) => String(Math.round(value * 1e4) / 1e4)).join(' ')}\n`
        })
      }
      yield `usemtl material_${materials.indexOf(material) + 1}\n`
      const corner = (i: number) => {
        const at = corners[i]
        const point = String(at + firstPoint)
        if (!uvs && !normals) return point
        return `${point}/${uvs ? at + firstUv : ''}${normals ? `/${at + firstNormal}` : ''}`
      }
      for (const text of lines(corners.length / 3, (i) => `f ${corner(i * 3)} ${corner(i * 3 + 1)} ${corner(i * 3 + 2)}\n`)) {
        written += 10_000
        yield text
      }
      firstPoint += count
      if (uvs) firstUv += count
      if (normals) firstNormal += count
    }
  }
  return zip(
    [{ name: `${name}.obj`, content: model }, { name: `${name}.mtl`, content: () => [described.join('\n')] }, ...pictures],
    'application/zip',
    () => pause(Math.min(1, written / total)),
  )
}
