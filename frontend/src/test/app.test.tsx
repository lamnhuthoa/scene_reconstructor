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

test('a visitor without a server is led to the demo', async () => {
  serve({})
  open('/upload')
  expect(await screen.findByText('No reconstruction server is connected')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Explore the demo scene' })).toHaveAttribute('href', '/demo')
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

test('scenes need several photos, a model needs one', async () => {
  serve({ '/health': () => ({ body: READY }) })
  open('/upload')
  const user = userEvent.setup()
  const photo = (name: string) => new File(['x'], name, { type: 'image/jpeg' })

  await user.upload(await screen.findByLabelText('Photos'), [photo('a.jpg'), photo('b.jpg')])
  expect(await screen.findByRole('button', { name: 'Start training' })).toBeDisabled()
  expect(screen.getByText('Add at least 1 more photo to start.')).toBeVisible()
  expect(screen.getByText('Difficult photos')).toBeVisible()
  expect(screen.queryByText('Training method')).toBeNull()

  await user.click(screen.getByText('From one photo'))
  expect(screen.getByRole('button', { name: 'Build the model' })).toBeEnabled()
  expect(screen.getAllByRole('img')).toHaveLength(1)
})

test('a lost connection does not look like a failed job', async () => {
  let online = true
  serve({
    '/health': () => ({ body: READY }),
    '/api/logs': () => ({ body: { cursor: 0, records: [] } }),
    '/api/status/abc': () => {
      if (!online) throw new TypeError('Failed to fetch')
      return { body: { job_id: 'abc', status: 'training', message: 'Step 100', pipeline: '3dgrt' } }
    },
  })
  open('/processing/abc')
  expect(await screen.findByText('Step 100')).toBeVisible()
  online = false
  expect(await screen.findByText(/The job may still be running/, {}, { timeout: 4000 })).toBeVisible()
  expect(screen.queryByText('The scene could not be built')).toBeNull()
})

test('an unknown job is explained', async () => {
  serve({
    '/health': () => ({ body: READY }),
    '/api/status/nope': () => ({ status: 404, body: { detail: 'Job not found' } }),
  })
  open('/processing/nope')
  expect(await screen.findByText('This job does not exist')).toBeVisible()
})

test('engines people add are offered with their licence', async () => {
  serve({ '/health': () => ({ body: READY }) })
  render(<MemoryRouter initialEntries={['/upload']}><App /></MemoryRouter>)
  await userEvent.click(await screen.findByText('From one photo'))
  await userEvent.upload(screen.getByLabelText('Photos'), new File(['x'], 'a.jpg', { type: 'image/jpeg' }))
  expect(await screen.findByText(/licence: MIT/)).toBeInTheDocument()
  await userEvent.click(screen.getByText('Made at home.'))
  expect(screen.getByText('For non-commercial use only.')).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'My engine' })).toHaveAttribute('href', 'https://example.com/m')
  expect(screen.queryByText('Where was the camera?')).not.toBeInTheDocument()
})
