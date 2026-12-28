import * as THREE from 'three'
import { unzipSync } from 'three/examples/jsm/libs/fflate.module.js'
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js'
import { expect, test } from 'vitest'
import { Exporter } from '../components/stage/export'
import type { Part, Work } from '../components/stage/export/parts'
import { weld } from '../components/stage/export/solid'
import { fileNameOf } from '../components/stage/exporting'
import type { Vec3 } from '../lib/framing'

const work: Work = { pause: () => Promise.resolve() }
const lit = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1 })

/** A box of 1 x 2 x 4 that stands somewhere else. Its sides do not share points. */
function box(change?: (mesh: THREE.Mesh) => void): Part[] {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 4), lit)
  mesh.position.set(5, 6, 7)
  change?.(mesh)
  return [{ mesh, material: lit }]
}

const write = (format: 'stl' | '3mf' | 'obj' | 'usdz', parts = box(), up: Vec3 = [0, 1, 0]) => new Exporter(parts, up).write({ format, height: 100, name: 'box' }, work)
/** The blobs of the test environment have no `arrayBuffer`. */
const bytesOf = (file: Blob) =>
  new Promise<Uint8Array<ArrayBuffer>>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer).slice())
    reader.readAsArrayBuffer(file)
  })
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

async function readStl(file: Blob) {
  const geometry = new STLLoader().parse((await bytesOf(file)).buffer)
  geometry.computeBoundingBox()
  const { min, max } = geometry.boundingBox!
  const { position } = geometry.attributes
  let volume = 0
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i)
    volume += a.dot(b.fromBufferAttribute(position, i + 1).cross(c.fromBufferAttribute(position, i + 2))) / 6
  }
  return { min: min.toArray(), max: max.toArray(), triangles: position.count / 3, volume }
}

test('points at the same place become one, also when a zero has a sign', () => {
  const { points, numbers } = weld(new Float32Array([0, 1, 2, -0, 1, 2, 3, 4, 5, 0, 1, 2]))
  expect([...points]).toEqual([0, 1, 2, 3, 4, 5])
  expect([...numbers]).toEqual([0, 0, 1, 0])
})

test('an STL stands on zero with Z up and has the height in millimetres', async () => {
  const { min, max, triangles, volume } = await readStl(await write('stl'))
  expect(min).toEqual([-25, -100, 0])
  expect(max).toEqual([25, 100, 100])
  expect(triangles).toBe(12)
  expect(volume).toBeCloseTo(50 * 200 * 100, 0)
})

test('the side that is up on the stage is up in the file', async () => {
  const { min, max } = await readStl(await write('stl', box(), [0, 0, 1]))
  expect([0, 1, 2].map((i) => Math.round(max[i] - min[i]))).toEqual([25, 50, 100])
})

test('a mirrored piece keeps its outside, and every copy of a repeated one is there', async () => {
  const mirrored = await readStl(await write('stl', box((mesh) => mesh.scale.set(-1, 1, 1))))
  expect(mirrored.volume).toBeGreaterThan(0)

  const copies = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), lit, 2)
  copies.setMatrixAt(0, new THREE.Matrix4())
  copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(3, 0, 0))
  const { max, triangles } = await readStl(await write('stl', [{ mesh: copies, material: lit }]))
  expect(triangles).toBe(24)
  expect(max[0]).toBe(200)
})

test('it says whether the shape is closed', async () => {
  expect((await new Exporter(box(), [0, 1, 0]).solid(work)).open).toBe(0)
  const hole = box((mesh) => {
    const { index } = mesh.geometry
    mesh.geometry.setIndex([...index!.array].slice(3))
  })
  expect((await new Exporter(hole, [0, 1, 0]).solid(work)).open).toBe(3)
})

test('a 3MF says that it is in millimetres and shares its points', async () => {
  const files = unzipSync(await bytesOf(await write('3mf')))
  expect(Object.keys(files)).toEqual(['[Content_Types].xml', '_rels/.rels', '3D/3dmodel.model'])
  const model = new DOMParser().parseFromString(text(files['3D/3dmodel.model']), 'application/xml')
  expect(model.querySelector('parsererror')).toBeNull()
  expect(model.documentElement.getAttribute('unit')).toBe('millimeter')
  expect(model.querySelectorAll('vertex')).toHaveLength(8)
  expect(model.querySelectorAll('triangle')).toHaveLength(12)
  const shift = model.querySelector('item')!.getAttribute('transform')!.split(' ').slice(9).map(Number)
  for (const vertex of model.querySelectorAll('vertex')) {
    for (const [i, axis] of ['x', 'y', 'z'].entries()) expect(Number(vertex.getAttribute(axis)) + shift[i]).toBeGreaterThanOrEqual(0)
  }
})

test('an OBJ keeps its size and counts its points through all pieces', async () => {
  const files = unzipSync(await bytesOf(await write('obj', [...box(), ...box()])))
  expect(Object.keys(files)).toEqual(['box.obj', 'box.mtl'])
  const lines = text(files['box.obj']).split('\n')
  const points = lines.filter((line) => line.startsWith('v ')).map((line) => line.split(' ').slice(1).map(Number))
  expect(points).toHaveLength(48)
  expect(Math.max(...points.map(([, y]) => y))).toBe(7)
  const faces = lines.filter((line) => line.startsWith('f '))
  expect(faces).toHaveLength(24)
  expect(Math.max(...faces.flatMap((line) => line.match(/\d+/g)!.map(Number)))).toBe(48)
  // Pictures begin at the top in a GLB, and at the bottom here.
  const { uv } = box()[0].mesh.geometry.attributes
  expect(lines.find((line) => line.startsWith('vt '))).toBe(`vt ${uv.getX(0)} ${1 - uv.getY(0)}`)
  expect(text(files['box.mtl'])).toContain('newmtl material_1\nKd 1 1 1\nd 1\nillum 2\nPr 0.4\nPm 0.1\n')
})

test('a USDZ is in metres and takes materials without light', async () => {
  const parts = box().map(({ mesh }) => ({ mesh, material: new THREE.MeshBasicMaterial() }))
  const files = unzipSync(await bytesOf(await write('usdz', parts)))
  const model = text(files['model.usda'])
  expect(model).toContain('metersPerUnit = 1')
  // 100 mm for a height of 2, standing on the floor under its middle.
  expect(model).toMatch(/matrix4d xformOp:transform = \( \(0\.05, 0, 0, 0\), \(0, 0\.05, 0, 0\), \(0, 0, 0\.05, 0\), \(0, 0\.050*\d*, 0, 1\) \)/)
})

test('a flat model that lies down has no height, and work that nobody waits for ends', async () => {
  const flat = box((mesh) => (mesh.geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)))
  await expect(write('stl', flat)).rejects.toThrow('This model is flat')
  const stopped: Work = { pause: () => Promise.reject(new Error('stopped')) }
  const exporter = new Exporter(box(), [0, 1, 0])
  await expect(exporter.solid(stopped)).rejects.toThrow('stopped')
  expect((await exporter.solid(work)).open).toBe(0)
})

test('the file name comes from the title and is safe everywhere', () => {
  expect(fileNameOf('Desk lamp.glb')).toBe('Desk_lamp')
  expect(fileNameOf('Đèn bàn cổ / 2')).toBe('Den_ban_co_2')
  expect(fileNameOf('🙂')).toBe('model')
})
