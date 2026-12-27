import { expect, test } from 'vitest'
import { cameraPosition, FALLBACK_BOUNDS, manifestUp, manifestUpAxis, nextUpAxis, UP_AXES, UP_VECTORS } from '../lib/framing'
import { formatBytes, formatDuration, sceneName } from '../lib/format'
import { plyProblem } from '../lib/ply'
import { batchFiles } from '../services/api'
import { SceneManifest } from '../types'

test('the camera starts above the scene for every up axis', () => {
  for (const axis of UP_AXES) {
    const up = UP_VECTORS[axis]
    const position = cameraPosition(FALLBACK_BOUNDS, up, 1.5)
    const height = position.reduce((sum, value, i) => sum + value * up[i], 0)
    expect(height).toBeGreaterThan(0)
    expect(Math.hypot(...position)).toBeGreaterThan(FALLBACK_BOUNDS.radius)
  }
})

test('tall screens step back', () => {
  const wide = Math.hypot(...cameraPosition(FALLBACK_BOUNDS, [0, 1, 0], 1.5))
  expect(Math.hypot(...cameraPosition(FALLBACK_BOUNDS, [0, 1, 0], 0.5))).toBeGreaterThan(wide * 1.5)
})

test('the manifest can choose the up axis', () => {
  const manifest = (cameraUp?: [number, number, number]) => ({ viewer: { cameraUp } }) as SceneManifest
  expect(manifestUpAxis(manifest([0, -1, 0]))).toBe('-y')
  expect(manifestUpAxis(manifest([0, -1, -0.6]))).toBe('+y')
  expect(manifestUpAxis(null)).toBe('+y')
})

test('the manifest can give the exact up direction', () => {
  const manifest = (up: unknown) => ({ viewer: { up } }) as SceneManifest
  expect(manifestUp(manifest([0, -3, -4]))).toEqual([0, -0.6, -0.8])
  for (const up of [undefined, null, [0, 0, 0], [1, 2], ['a', 0, 1]]) expect(manifestUp(manifest(up))).toBeNull()
  expect(nextUpAxis('auto')).toBe('+y')
  // The camera looks slightly down, wherever up is.
  const [x, y, z] = cameraPosition(FALLBACK_BOUNDS, [0, -0.6, -0.8], 1.5)
  const height = y * -0.6 + z * -0.8
  expect(height / Math.hypot(x, y, z)).toBeCloseTo(0.4 / Math.hypot(0.9, 0.4, 0.3), 5)
})

test('formatting', () => {
  expect(formatBytes(0)).toBe('0 B')
  expect(formatBytes(1024 ** 2 * 10)).toBe('10 MB')
  expect(formatBytes(null)).toBe('Unknown')
  expect(formatDuration(59.6)).toBe('1 min 0 s')
  expect(formatDuration(3725)).toBe('1 h 2 min')
  expect(sceneName('IMG_01.JPG')).toBe('IMG_01')
  expect(sceneName(null)).toBe('Untitled')
})

test('damaged PLY files are explained', async () => {
  const header = (extra: string) => `ply\nformat binary_little_endian 1.0\nelement vertex 2\nproperty float x\n${extra}end_header\n`
  const splat = header('property float f_dc_0\n')
  expect(await plyProblem(new Blob([splat, new Uint8Array(16)]))).toBeNull()
  expect(await plyProblem(new Blob([splat]))).toContain('too early')
  expect(await plyProblem(new Blob([header('')]))).toContain('not Gaussian splats')
  expect(await plyProblem(new Blob(['hello']))).toContain('not a valid PLY')
})

test('large uploads are split without losing or reordering photos', () => {
  const file = (name: string, size: number) => new File([new Uint8Array(size)], name)
  const files = [file('a', 40), file('b', 50), file('c', 30), file('d', 200), file('e', 1)]
  const batches = batchFiles(files, 100)
  expect(batches.map((b) => b.map((f) => f.name).join(''))).toEqual(['ab', 'c', 'd', 'e'])
  expect(batchFiles(files, 1000)).toHaveLength(1)
})
