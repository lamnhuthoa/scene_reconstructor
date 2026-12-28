import { expect, test, vi } from 'vitest'
import { countOf, formatBytes, formatDate, formatDateShort, formatDuration, formatElapsed, sceneName } from '../lib/format'
import { plyProblem } from '../lib/ply'
import { local } from '../lib/storage'
import { activeJobs, buildSteps, jobPath, stepText } from '../lib/status'
import { batchFiles } from '../services/api'
import { JobSummary } from '../types'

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

test('dates are friendly', () => {
  const now = new Date(2026, 11, 28, 9, 30)
  const at = (...parts: [number, number, number, number, number]) => new Date(...parts).toISOString()
  expect(formatDate(at(2026, 11, 28, 6, 5), now)).toBe('Today, 06:05')
  expect(formatDate(at(2026, 11, 27, 23, 59), now)).toBe('Yesterday, 23:59')
  expect(formatDate(at(2026, 11, 26, 8, 10), now)).toBe('26 Dec, 08:10')
  expect(formatDate(at(2025, 11, 28, 8, 10), now)).toBe('28 Dec 2025, 08:10')
  expect(formatDate('not a date', now)).toBe('')
  // In a list of facts there is no capital letter and no comma.
  expect(formatDateShort(at(2026, 11, 28, 6, 5), now)).toBe('today 06:05')
  expect(formatDateShort(at(2026, 11, 27, 23, 59), now)).toBe('yesterday 23:59')
  expect(formatDateShort(at(2026, 11, 26, 8, 10), now)).toBe('26 Dec')
  expect(formatDateShort(at(2025, 11, 28, 8, 10), now)).toBe('28 Dec 2025')
  expect(formatDateShort('not a date', now)).toBe('')
})

test('time so far is short, and never negative', () => {
  const start = '2026-12-28T08:00:00Z'
  const after = (minutes: number) => formatElapsed(start, Date.parse(start) + minutes * 60_000)
  expect(after(-3)).toBe('under 1 min')
  expect(after(0.9)).toBe('under 1 min')
  expect(after(12.8)).toBe('12 min')
  expect(after(60)).toBe('1 h')
  expect(after(135)).toBe('2 h 15 min')
  expect(formatElapsed('not a date')).toBe('')
  expect(countOf(1, 'photo')).toBe('1 photo')
  expect(countOf(0, 'photo')).toBe('0 photos')
  expect(countOf(120000, 'triangle')).toBe('120,000 triangles')
})

test('steps are named, and one photo has no camera step', () => {
  expect(stepText('training')).toBe('Step 3 of 3, build in 3D')
  expect(stepText('posing')).toBe('Step 2 of 3, find cameras')
  expect(stepText('posing', true)).toBe('Step 1 of 2, prepare photos')
  expect(stepText('ready')).toBeNull()
  expect(buildSteps('posing').map((step) => step.state)).toEqual(['done', 'now', 'next'])
  expect(buildSteps('ready').every((step) => step.state === 'done')).toBe(true)
})

test('the running job leads, then the others in their order', () => {
  const job = (job_id: string, status: string, minute: number) =>
    ({ job_id, status, created_at: `2026-12-28T08:0${minute}:00Z`, has_artifact: status === 'ready' }) as JobSummary
  const jobs = [job('d', 'uploaded', 5), job('c', 'uploaded', 4), job('b', 'training', 3), job('a', 'ready', 1)]
  expect(activeJobs(jobs).map(({ job_id }) => job_id)).toEqual(['b', 'c', 'd'])
  expect(jobPath(jobs[3])).toBe('/view/a')
  expect(jobPath(jobs[2])).toBe('/processing/b')
})

test('storage that is blocked or full does not stop the app', () => {
  localStorage.setItem('theme', 'light')
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  local.write('theme', 'dark')
  expect(local.read('theme')).toBe('dark')
  full.mockRestore()
  local.write('theme', 'dark')
  expect(localStorage.getItem('theme')).toBe('dark')

  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  expect(local.read('theme')).toBeNull()
  local.write('theme', 'dark')
  expect(local.read('theme')).toBe('dark')
  local.remove('theme')
  expect(local.read('theme')).toBeNull()
})
