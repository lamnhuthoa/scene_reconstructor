import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'

const READY = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  runtime_error: null,
  access: 'granted',
  engines: {
    trainers: [{ id: '3dgut', available: true }, { id: 'brush', available: false }],
    camera_methods: [{ id: 'sift', available: true }, { id: 'aliked_lightglue', available: true }],
    object_engines: [
      { id: 'triposr', available: true, name: 'TripoSR', license: 'MIT', homepage: 'https://example.com/t' },
      { id: 'mine', available: true, name: 'My engine', description: 'Made at home.', license: 'CC BY-NC 4.0', homepage: 'https://example.com/m', non_commercial: true },
    ],
  },
}

type Reply = { status?: number; body: unknown }
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function serve(routes: Record<string, (init?: RequestInit) => Reply>) {
  fetchMock.mockImplementation(async (url, init) => {
    const path = Object.keys(routes).find((route) => url.startsWith(route))
    if (!path) throw new TypeError('Failed to fetch')
    const { status = 200, body } = routes[path](init)
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
  })
}

function open(path: string) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  URL.createObjectURL = () => 'blob:preview'
  URL.revokeObjectURL = () => undefined
})

test('an HTML page from a static host does not count as a server', async () => {
  serve({ '/health': () => ({ body: '<!DOCTYPE html>' }) })
  open('/jobs')
  expect(await screen.findByText('No reconstruction server is connected')).toBeVisible()
})

test('a private server asks for its key and sends it from then on', async () => {
  const allowed = (init?: RequestInit) =>
    (init?.headers as Record<string, string>)?.Authorization === 'Bearer right key'
  serve({
    '/health': (init) => ({ body: { ...READY, access: allowed(init) ? 'granted' : 'token_required' } }),
    '/api/jobs': (init) => (allowed(init) ? { body: { jobs: [] } } : { status: 401, body: {} }),
  })
  open('/jobs')
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Access key'), 'wrong{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('did not accept')
  expect(sessionStorage).toHaveLength(0)
  await user.clear(screen.getByLabelText('Access key'))
  await user.type(screen.getByLabelText('Access key'), 'right key{Enter}')
  expect(await screen.findByText('No scenes yet')).toBeVisible()
})
