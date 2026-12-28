import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { SceneStage } from '../components/stage/useSceneStage'
import ExportModel from '../components/viewer/ExportModel'
import { saveFile } from '../lib/saveFile'

vi.mock('../lib/saveFile', () => ({ saveFile: vi.fn() }))

const solid = vi.fn()
const write = vi.fn()
const stage = { model: { info: { triangles: 734390 } }, exporter: () => Promise.resolve({ solid, write }) } as unknown as SceneStage

beforeEach(() => {
  vi.clearAllMocks()
  solid.mockResolvedValue({ size: [1, 2, 4], open: 0 })
  write.mockResolvedValue(new Blob(['x'.repeat(2048)]))
})

async function open() {
  render(<ExportModel stage={stage} title="Desk lamp.glb" />)
  await userEvent.click(screen.getByRole('button', { name: 'Export' }))
}

test('it tells the size for a printer and saves the chosen format', async () => {
  await open()
  expect(await screen.findByText('25 x 50 x 100 mm')).toBeVisible()
  expect(screen.getByText(/closed all around/)).toBeVisible()
  const height = screen.getByRole('textbox', { name: 'Height in millimetres' })
  await userEvent.clear(height)
  await userEvent.type(height, '40')
  expect(screen.getByText('10 x 20 x 40 mm')).toBeVisible()
  await userEvent.click(screen.getByRole('radio', { name: 'STL' }))
  await userEvent.click(screen.getByRole('button', { name: 'Export STL' }))
  await waitFor(() => expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), 'Desk_lamp.stl'))
  expect(write.mock.calls[0][0]).toEqual({ format: 'stl', height: 40, name: 'Desk_lamp' })
  expect(screen.getByRole('status')).toHaveTextContent('Saved Desk_lamp.stl')
})

test('gaps in the shape are said before anything is printed', async () => {
  solid.mockResolvedValue({ size: [1, 1, 1], open: 5843 })
  await open()
  expect(await screen.findByText(/5,843 edges are open or doubled/)).toBeVisible()
})

test('a height that makes no sense cannot be exported, but OBJ needs none', async () => {
  await open()
  await userEvent.clear(screen.getByRole('textbox'))
  expect(screen.getByRole('button', { name: 'Export 3MF' })).toBeDisabled()
  await userEvent.click(screen.getByRole('radio', { name: 'OBJ' }))
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.getByRole('button', { name: 'Export OBJ' })).toBeEnabled()
})

test('a failure is said, and a file that comes after closing is not saved', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  write.mockRejectedValueOnce(new RangeError('Invalid array length'))
  await open()
  await userEvent.click(screen.getByRole('radio', { name: 'USDZ' }))
  expect(screen.getByText(/a phone may be slow with it/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Export USDZ' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('too large for the memory')

  let finish: (file: Blob) => void = () => undefined
  write.mockReturnValueOnce(new Promise<Blob>((resolve) => (finish = resolve)))
  await userEvent.click(screen.getByRole('button', { name: 'Export USDZ' }))
  await userEvent.click(screen.getByRole('button', { name: 'Close' }))
  finish(new Blob(['x']))
  await Promise.resolve()
  expect(saveFile).not.toHaveBeenCalled()
})
