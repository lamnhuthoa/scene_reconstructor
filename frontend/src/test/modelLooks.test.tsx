import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, test, vi } from 'vitest'
import type { Layer } from '../components/stage/looks'
import type { ModelStage, SceneStage } from '../components/stage/useSceneStage'
import ModelLooks from '../components/viewer/ModelLooks'

const layer = (more: Partial<Layer>): Layer => ({ id: 'colour', name: 'Base color', look: 'unlit', preview: 'data:,', value: null, size: [2048, 2048], ...more })
const setLook = vi.fn()
const picture = vi.fn(() => null)
const stage = { setLook, picture, uvLines: () => null } as unknown as SceneStage
const model = (more: Partial<ModelStage> = {}): ModelStage => ({
  look: 'lit',
  wires: false,
  info: {
    triangles: 734390,
    vertices: 405802,
    materials: 1,
    hasUv: true,
    start: 'lit',
    layers: [
      layer({}),
      layer({ id: 'roughness', name: 'Roughness', look: 'roughness' }),
      layer({ id: 'metallic', name: 'Metallic', look: 'metallic', preview: null, value: 0.25, size: null }),
      layer({ id: 'normal', name: 'Normal', look: 'normal', preview: null, size: null }),
    ],
  },
  ...more,
})

beforeEach(() => vi.clearAllMocks())

test('a model can be drawn lit, unlit, solid and with its edges', async () => {
  render(<ModelLooks stage={stage} model={model()} />)
  expect(screen.getByRole('radio', { name: 'Lit' })).toBeChecked()
  await userEvent.click(screen.getByRole('radio', { name: 'Solid' }))
  expect(setLook).toHaveBeenLastCalledWith('solid', false)
  await userEvent.click(screen.getByRole('checkbox', { name: 'Wireframe' }))
  expect(setLook).toHaveBeenLastCalledWith('lit', true)
})

test('a layer is shown on the model, and a second click goes back', async () => {
  const { rerender } = render(<ModelLooks stage={stage} model={model()} />)
  await userEvent.click(screen.getByRole('button', { name: 'Roughness' }))
  expect(setLook).toHaveBeenLastCalledWith('roughness', false)
  rerender(<ModelLooks stage={stage} model={model({ look: 'roughness' })} />)
  expect(screen.getByRole('button', { name: 'Roughness', pressed: true })).toBeVisible()
  expect(screen.queryByRole('radio', { checked: true })).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'Roughness' }))
  expect(setLook).toHaveBeenLastCalledWith('lit', false)
  // One value everywhere can be shown, nothing at all cannot.
  expect(screen.getByRole('button', { name: 'Metallic' })).toHaveAttribute('title', '25% everywhere')
  expect(screen.getByRole('button', { name: 'Normal' })).toBeDisabled()
})

test('the dialog has the textures that are in the file', async () => {
  render(<ModelLooks stage={stage} model={model()} />)
  await userEvent.click(screen.getByRole('button', { name: 'UV' }))
  expect(screen.getByRole('dialog', { name: 'Textures and UV' })).toHaveTextContent('2048 x 2048 pixels')
  expect(screen.getByRole('checkbox', { name: 'UV lines' })).toBeChecked()
  expect(screen.queryByRole('radio', { name: 'Metallic' })).toBeNull()
  await userEvent.click(screen.getByRole('radio', { name: 'Roughness' }))
  expect(screen.getByRole('img', { name: 'Roughness texture with the UV lines' })).toBeVisible()
})
