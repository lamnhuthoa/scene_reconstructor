// @vitest-environment-options { "url": "https://app.example/" }
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { CHOICES_STORAGE } from '../lib/devices'

const engine = (name: string, more = {}) => ({ id: name.toLowerCase(), name, available: true, custom: false, ...more })
const own = (count: number) => Array.from({ length: count }, (_, index) => engine(`Lab ${index + 1}`, { custom: true }))
const health = (trainers: object[]) => ({
  status: 'healthy',
  inference_ready: true,
  access: 'granted',
  device: 'cuda:0',
  engines: { trainers, camera_methods: [], object_engines: [] },
})

let answer: () => Promise<Response>

function open(path = '/computer') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}
const reply = (body: object) => async () => new Response(JSON.stringify(body))
const none = async () => {
  throw new TypeError('Failed to fetch')
}

beforeEach(() => {
  answer = none
  vi.stubGlobal('fetch', async (url: string) => {
    if (url.endsWith('/health')) return url.startsWith('http://127.0.0.1:8012') ? answer() : new Response('<!DOCTYPE html>')
    return new Response(JSON.stringify(url.endsWith('/api/jobs') ? { jobs: [] } : { cursor: 0, records: [] }))
  })
})

test.each([
  [1, '3DGUT, Lab 1', 'Lab 1'],
  [2, '3DGUT, Lab 1, Lab 2', 'Lab 1, Lab 2'],
  [14, '3DGUT, Lab 1 and 13 more', 'Lab 1, Lab 2 and 12 more'],
])('names a few engines, and counts the rest: %i own ones', async (count, many, mine) => {
  localStorage.setItem('scene-reconstructor.local-port', '8012')
  answer = reply(health([engine('3DGUT'), ...own(count)]))
  open()
  const panel = (await screen.findByRole('heading', { name: 'Engines' })).closest('section')!
  const value = (name: string) => within(panel).getByText(name).nextElementSibling
  expect(value('Ready')).toHaveTextContent(`${count + 1} of ${count + 1}`)
  expect(value('Many photos')).toHaveTextContent(new RegExp(`^${many}$`))
  expect(value('Added by you')).toHaveTextContent(new RegExp(`^${mine}$`))
})

const CARD = { id: 'cuda:0', kind: 'gpu', name: 'NVIDIA RTX A3000 Laptop GPU', memory_bytes: 6 * 1024 ** 3 }
const CHIP = { id: 'cpu', kind: 'cpu', name: '11th Gen Intel(R) Core(TM) i7-11800H @ 2.30GHz', cores: 16 }
const fact = async (name: string) => (await screen.findByText(name, { selector: 'dt' })).nextElementSibling

test('the devices of the computer are listed, and one can be chosen for the next build', async () => {
  localStorage.setItem('scene-reconstructor.local-port', '8012')
  localStorage.setItem(CHOICES_STORAGE, '{"quality":"7000"}')
  answer = reply({ ...health([engine('Brush', { devices: ['cuda:0', 'cpu'] })]), devices: [CARD, CHIP] })
  open()
  expect(await fact('Graphics card')).toHaveTextContent('RTX A3000, 6 GB')
  expect(await fact('Processor')).toHaveTextContent('11th Gen Core i7-11800H, 16 threads')
  const select = screen.getByRole('combobox', { name: 'Compute on' })
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Automatic', 'RTX A3000', 'Processor'])
  await userEvent.selectOptions(select, 'Processor')
  // The other settings stay.
  expect(JSON.parse(localStorage.getItem(CHOICES_STORAGE)!)).toEqual({ quality: '7000', device: 'cpu' })
})

test('after a driver was installed, the card appears without a restart', async () => {
  localStorage.setItem('scene-reconstructor.local-port', '8012')
  const found = (...devices: object[]) => reply({ ...health([engine('Brush', { devices: ['cpu'] })]), devices })
  answer = found(CHIP)
  open()
  expect(await fact('Graphics card')).toHaveTextContent('None found')
  expect(await fact('Compute on')).toHaveTextContent('Automatic')
  answer = found(CARD, CHIP)
  await userEvent.click(screen.getByRole('button', { name: 'Detect again' }))
  expect(await screen.findByText('RTX A3000, 6 GB')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Checked' })).toBeVisible()
})

test('a computer that does not answer any more is not a first visit', async () => {
  localStorage.setItem('scene-reconstructor.local-port', '8012')
  open()
  expect(await screen.findByRole('heading', { name: 'Your computer does not answer' })).toBeVisible()
  expect(screen.getByText(/Start the backend again on port 8012.*your scenes are still there/)).toBeVisible()
  expect(screen.getByLabelText('Port')).toHaveValue('8012')
  expect(screen.queryByText('Connect your computer')).toBeNull()
})

test('the way to connect has its place before it is known that nothing is connected', async () => {
  let website: (page: Response) => void = () => undefined
  vi.stubGlobal('fetch', () => new Promise<Response>((resolve) => (website = resolve)))
  open()
  expect(await screen.findByRole('heading', { name: 'Looking for your computer' })).toBeVisible()
  const connect = screen.getByRole('button', { name: 'Connect', hidden: true })
  expect(connect.closest('[inert]')).not.toBeNull()
  website(new Response('<!DOCTYPE html>'))
  expect(await screen.findByRole('heading', { name: 'Connect your computer' })).toBeVisible()
  await waitFor(() => expect(connect.closest('[inert]')).toBeNull())
})
