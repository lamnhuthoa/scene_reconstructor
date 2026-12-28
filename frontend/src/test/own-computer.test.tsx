// @vitest-environment-options { "url": "https://app.example/" }
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { setAccessKey } from '../services/api'

const READY = { status: 'healthy', inference_ready: true, access: 'granted', engines: {} }
const LOCAL = 'http://127.0.0.1:8002'
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const asked = () => fetchMock.mock.calls.map(([url]) => url).filter((url) => url.startsWith('http://127.'))

function open(path = '/jobs') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** A static host without a backend, and `local` as the answer of this computer. */
function serve(local: (init?: RequestInit) => Response | null) {
  fetchMock.mockImplementation(async (url, init) => {
    if (!url.startsWith(LOCAL)) return new Response('<!DOCTYPE html>')
    const answer = url.endsWith('/api/jobs') ? new Response('{"jobs":[]}') : local(init)
    if (!answer) throw new TypeError('Failed to fetch')
    return answer
  })
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

test('a published copy uses the visitor’s computer only after they ask for it', async () => {
  serve(() => new Response(JSON.stringify(READY)))
  setAccessKey('key of another server')
  open()
  const connect = await screen.findByRole('button', { name: 'Connect' })
  expect(asked()).toHaveLength(0)

  await userEvent.click(connect)
  expect(await screen.findByText('No scenes yet')).toBeVisible()
  await userEvent.click(screen.getByRole('link', { name: 'Computer ready' }))
  expect(await screen.findByText(/Connected to your computer on port 8002/)).toBeVisible()
  for (const [, init] of fetchMock.mock.calls.filter(([url]) => url.startsWith(LOCAL))) {
    expect(init?.headers ?? {}).not.toHaveProperty('Authorization')
  }

  await userEvent.click(screen.getByRole('button', { name: 'Disconnect' }))
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeVisible()
  // The button is gone, and a keyboard goes on in the page instead of at its start.
  expect(screen.getByRole('main')).toHaveFocus()
  expect(localStorage).toHaveLength(0)
})

test.each(['local_only', 'token_required'])('a server that does not let this browser in can be left: %s', async (access) => {
  serve(() => new Response(JSON.stringify({ ...READY, access })))
  localStorage.setItem('scene-reconstructor.local-port', '8002')
  open('/computer')
  await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeVisible()
  expect(localStorage).toHaveLength(0)
})

test('a backend that does not list this website is told apart from none at all', async () => {
  serve((init) => (init?.mode === 'no-cors' ? new Response('') : null))
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Connect' }))
  expect(await screen.findByText('ALLOWED_ORIGINS=https://app.example')).toBeVisible()

  serve(() => null)
  await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
  expect(await screen.findByText(/Nothing answered on port 8002/)).toBeVisible()
  expect(localStorage).toHaveLength(0)
})

test('only a port can be chosen, never another host', async () => {
  serve(() => null)
  open()
  const port = await screen.findByLabelText('Port')
  for (const value of ['evil.example', '8002@evil.example', '0', '70000']) {
    await userEvent.clear(port)
    await userEvent.type(port, value)
    expect(screen.getByRole('button', { name: 'Connect' })).toBeDisabled()
  }
  localStorage.setItem('scene-reconstructor.local-port', '80@evil.example')
  expect(asked()).toHaveLength(0)
})

test('disconnecting leaves nothing on screen of a job that is on that computer', async () => {
  const status = { job_id: 'abc', status: 'training', message: 'Step 100' }
  fetchMock.mockImplementation(async (url) => {
    if (!url.startsWith(LOCAL)) return new Response('<!DOCTYPE html>')
    const body = url.includes('/api/status/')
      ? status
      : url.includes('/api/logs')
        ? { cursor: 0, records: [] }
        : url.endsWith('/api/jobs')
          ? { jobs: [{ ...status, original_filename: 'castle.jpg', created_at: new Date().toISOString(), input_count: 48 }] }
          : READY
    return new Response(JSON.stringify(body))
  })
  localStorage.setItem('scene-reconstructor.local-port', '8002')
  open('/processing/abc')
  expect(await screen.findByText('Step 100')).toBeVisible()
  // The job is in the top bar too, on every page.
  expect(await screen.findByRole('link', { name: /^castle/ })).toHaveAttribute('href', '/processing/abc')
  await userEvent.click(screen.getByRole('link', { name: 'Computer ready' }))
  await userEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeVisible()
  expect(screen.queryByText('Step 100')).toBeNull()
  expect(screen.queryByRole('link', { name: /^castle/ })).toBeNull()
})
