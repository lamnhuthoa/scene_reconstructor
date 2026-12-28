// @vitest-environment-options { "url": "https://app.example/" }
import { render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'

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
