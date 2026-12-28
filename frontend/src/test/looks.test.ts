import * as THREE from 'three'
import { expect, test } from 'vitest'
import { edgesOf, ModelLooks } from '../components/stage/looks'

/** Two triangles that share an edge. */
function sheet() {
  const geometry = new THREE.PlaneGeometry(1, 1)
  return geometry
}

const model = (material: THREE.Material) => new THREE.Group().add(new THREE.Mesh(sheet(), material))
const drawn = (group: THREE.Group) => (group.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial

test('edges that two triangles share lie inside, the others are where the surface is cut', () => {
  const { inner, seams } = edgesOf(sheet())
  expect(inner).toHaveLength(2)
  expect(seams).toHaveLength(8)
  // Without an index no point is shared, so everything is an end.
  expect(edgesOf(sheet().toNonIndexed()).seams).toHaveLength(12)
})

test('a full material starts lit, and every look gives it back', () => {
  const own = new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.1, normalMap: new THREE.Texture() })
  const group = model(own)
  const looks = new ModelLooks(group)
  expect(looks.info).toMatchObject({ triangles: 2, vertices: 4, materials: 1, hasUv: true, start: 'lit' })
  expect(looks.info.layers.map(({ name, value }) => [name, value])).toEqual([
    ['Base color', null],
    ['Roughness', 0.4],
    ['Metallic', 0.1],
    ['Normal', null],
  ])
  for (const look of ['solid', 'unlit', 'roughness', 'metallic', 'normal'] as const) {
    looks.show(look)
    expect(drawn(group)).not.toBe(own)
  }
  looks.show('lit')
  expect(drawn(group)).toBe(own)
  looks.show('solid')
  looks.setWires(true, new THREE.Color())
  expect(group.children).toHaveLength(2)
  looks.dispose()
  expect(group.children).toHaveLength(1)
  expect(drawn(group)).toBe(own)
})

test('colours from photos start without light, but can be lit', () => {
  const own = new THREE.MeshBasicMaterial({ map: new THREE.Texture() })
  const group = model(own)
  const looks = new ModelLooks(group)
  expect(looks.look).toBe('unlit')
  expect(looks.info.layers.slice(1).every(({ value, preview }) => value === null && preview === null)).toBe(true)
  looks.show('lit')
  expect(drawn(group)).toBeInstanceOf(THREE.MeshStandardMaterial)
  expect(drawn(group).map).toBe(own.map)
  looks.show('unlit')
  expect(drawn(group)).toBe(own)
})

test('a full material whose colours contain light starts without light', () => {
  const own = new THREE.MeshStandardMaterial({ map: new THREE.Texture(), roughness: 0.6 })
  own.userData.lightInColors = true
  const group = model(own)
  const looks = new ModelLooks(group)
  expect(looks.info.start).toBe('unlit')
  // The stage of Compare has no switch, so this must hold from the start.
  expect(drawn(group)).toBeInstanceOf(THREE.MeshBasicMaterial)
  expect(looks.originals[0].material).toBe(own)
  looks.show('lit')
  expect(drawn(group)).toBe(own)
})
