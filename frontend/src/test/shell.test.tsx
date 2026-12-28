import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { lazy, ReactNode, Suspense } from 'react'
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import PageGuard from '../components/shell/PageGuard'
import { BUSY_MS, IDLE_MS } from '../hooks/useJobs'
import { THEME_STORAGE } from '../hooks/useTheme'
import { JobStatus } from '../types'

const READY = { status: 'healthy', inference_ready: true, access: 'granted', device: 'cuda:0', engines: undefined }

let health: Record<string, unknown> | null
let jobs: Record<string, unknown>[]
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const listCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/api/jobs')).length

function job(id: string, status: JobStatus, name: string, minutesAgo = 12) {
  return {
    job_id: id,
    status,
    original_filename: name,
    created_at: new Date(Date.now() - minutesAgo * 60_000 - 5000).toISOString(),
    input_count: 48,
    files: {},
    metrics: null,
    error: null,
    thumbnail: null,
    ply_bytes: null,
    has_artifact: status === 'ready',
  }
}

/** Answers media queries for a window of this width. */
function windowOf(width: number, { dark = false } = {}) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width: (\d+)px/.exec(query)
    return {
      matches: min ? width >= Number(min[1]) : query.includes('dark') && dark,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }
  })
}

function open(path = '/computer') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

beforeEach(() => {
  health = READY
  jobs = []
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url) => {
    if (url.endsWith('/health') && health) return new Response(JSON.stringify(health))
    if (url.endsWith('/api/jobs')) return new Response(JSON.stringify({ jobs }))
    if (url.includes('/api/logs')) return new Response(JSON.stringify({ cursor: 0, records: [] }))
    if (url.includes('/api/status/')) return new Response(JSON.stringify({ ...jobs[0], message: 'Step 100' }))
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
})

test('the rail says where you are, and lights Scenes for a build', async () => {
  jobs = [job('a', 'training', 'castle.jpg')]
  open('/processing/a')
  const main = screen.getByRole('navigation', { name: 'Main' })
  expect(within(main).getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Home',
    'Create',
    'Scenes',
    'Engines',
    'Viewer',
    'ComputerChecking',
  ])
  expect(within(main).getByRole('link', { current: 'page' })).toHaveTextContent('Scenes')
  expect(await within(main).findByText('Ready')).toBeVisible()
})

test('on phones Create is in the middle, and the computer is in the top bar', async () => {
  windowOf(390)
  open('/engines/new')
  const main = screen.getByRole('navigation', { name: 'Main' })
  expect(within(main).getAllByRole('link').map((link) => link.textContent)).toEqual([
    'Home',
    'Scenes',
    'Create',
    'Engines',
    'Viewer',
  ])
  expect(within(main).getByRole('link', { current: 'page' })).toHaveTextContent('Engines')
  expect(await screen.findByRole('link', { name: 'Your computer is ready' })).toHaveAttribute('href', '/computer')
})

test.each<[string, Record<string, unknown> | null, string]>([
  ['ready', READY, 'Computer ready'],
  ['offline', null, 'Not connected'],
  ['starting', { ...READY, inference_ready: false }, 'Starting'],
  ['locked', { ...READY, access: 'token_required' }, 'Locked'],
  ['cannot build', { ...READY, inference_ready: false, runtime_error: 'No CUDA' }, 'Cannot build'],
])('the state of the computer is said in words: %s', async (_, answer, words) => {
  health = answer
  open()
  expect(await within(screen.getByRole('banner')).findByText(words)).toBeVisible()
})

test('a running build is one step away on every page', async () => {
  jobs = [
    job('w', 'uploaded', 'garden.jpg', 2),
    job('a', 'training', 'castle.jpg'),
    job('r', 'ready', 'buddha.jpg', 90),
  ]
  open('/engines')
  const pill = await screen.findByRole('link', { name: /castle/ })
  expect(pill).toHaveAttribute('href', '/processing/a')
  expect(pill).toHaveTextContent('Building in 3D')
  expect(pill).toHaveTextContent('12 min')
  expect(pill).toHaveTextContent('and 1 waiting')
})

test('under 1024 px a strip says the same, but not where the build is on the page', async () => {
  windowOf(390)
  jobs = [job('a', 'posing', 'castle.jpg')]
  const { unmount } = open('/engines')
  const strip = await screen.findByRole('link', { name: /castle/ })
  expect(strip).toHaveAttribute('href', '/processing/a')
  expect(strip).toHaveTextContent('Finding cameras, 12 min')
  expect(screen.getByRole('complementary', { name: 'Running build' })).toContainElement(strip)
  unmount()

  open('/processing/a')
  expect(await screen.findByText('Step 100')).toBeVisible()
  await waitFor(() => expect(listCalls()).toBeGreaterThan(1))
  expect(document.querySelector('.live-strip')).toBeNull()
})

test('Home shows the build itself, so there is no strip', async () => {
  windowOf(390)
  jobs = [job('a', 'training', 'castle.jpg')]
  open('/')
  await screen.findByRole('link', { name: 'Your computer is ready' })
  await waitFor(() => expect(listCalls()).toBeGreaterThan(0))
  await act(async () => undefined)
  expect(document.querySelector('.live-strip')).toBeNull()

  await userEvent.click(screen.getByRole('link', { name: 'Engines' }))
  await waitFor(() => expect(document.querySelector('.live-strip')).toHaveTextContent('castle'))
})

test('a slow old answer does not replace a newer list', async () => {
  let answerFirst: (response: Response) => void = () => undefined
  let calls = 0
  const usual = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((url, init) => {
    if (!url.endsWith('/api/jobs')) return usual(url, init)
    calls += 1
    return calls === 1
      ? new Promise((resolve) => (answerFirst = resolve))
      : Promise.resolve(new Response(JSON.stringify({ jobs: [job('n', 'training', 'new.jpg')] })))
  })
  open('/engines')
  await waitFor(() => expect(calls).toBe(1))
  await userEvent.click(screen.getByRole('link', { name: 'Viewer' }))
  expect(await screen.findByRole('link', { name: /^new/ })).toBeVisible()
  await act(async () => answerFirst(new Response(JSON.stringify({ jobs: [job('o', 'training', 'old.jpg')] }))))
  expect(screen.getByRole('link', { name: /^new/ })).toBeVisible()
  expect(screen.queryByRole('link', { name: /^old/ })).toBeNull()
})

test('a server that answers more slowly than the app asks is still heard', async () => {
  vi.useFakeTimers()
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  jobs = [job('a', 'training', 'castle.jpg')]
  const usual = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url, init) => {
    const answer = await usual(url, init)
    if (url.endsWith('/api/jobs')) await new Promise((resolve) => setTimeout(resolve, BUSY_MS + 1000))
    return answer
  })
  open('/engines')
  await wait(100)
  await wait(BUSY_MS + 1000)
  expect(screen.getByRole('link', { name: /castle/ })).toBeVisible()
  jobs = [job('a', 'ready', 'castle.jpg')]
  await wait(BUSY_MS * 4)
  expect(screen.queryByRole('link', { name: /castle/ })).toBeNull()
})

test('when the server is gone, the bar says so as soon as the list is asked for', async () => {
  vi.useFakeTimers()
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  jobs = [job('a', 'training', 'castle.jpg')]
  open('/engines')
  await wait(100)
  expect(within(screen.getByRole('banner')).getByText('Computer ready')).toBeVisible()
  fetchMock.mockRejectedValue(new TypeError('Failed to fetch'))
  await wait(BUSY_MS)
  expect(within(screen.getByRole('banner')).getByText('Not connected')).toBeVisible()
  expect(screen.queryByRole('link', { name: /castle/ })).toBeNull()
})

test('nothing runs, so nothing is shown', async () => {
  jobs = [job('r', 'ready', 'buddha.jpg'), job('f', 'failed', 'room.jpg')]
  open('/engines')
  await waitFor(() => expect(listCalls()).toBe(1))
  await screen.findByText('Computer ready')
  expect(screen.queryByRole('link', { name: /buddha|room/ })).toBeNull()
})

test('one poll serves the whole app, faster while something runs and not in a hidden tab', async () => {
  vi.useFakeTimers()
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const setHidden = (hidden: boolean) => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(hidden)
    act(() => void document.dispatchEvent(new Event('visibilitychange')))
  }
  open('/engines')
  await wait(100)
  expect(listCalls()).toBe(1)

  // Idle.
  await wait(IDLE_MS - 1000)
  expect(listCalls()).toBe(1)
  jobs = [job('a', 'training', 'castle.jpg')]
  await wait(1000)
  expect(listCalls()).toBe(2)

  // Busy. The pill, the strip and the page share this poll.
  await wait(BUSY_MS * 3)
  expect(listCalls()).toBe(5)

  setHidden(true)
  await wait(BUSY_MS * 5)
  expect(listCalls()).toBe(5)

  setHidden(false)
  await wait(10)
  expect(listCalls()).toBe(6)
})

test('nobody asks for the jobs of a computer that is not connected', async () => {
  health = null
  open('/engines')
  expect(await screen.findByText('Not connected')).toBeVisible()
  expect(listCalls()).toBe(0)
})

test('the app is dark, a chosen theme stays, and System follows the device', async () => {
  const root = document.documentElement
  const user = userEvent.setup()
  open()
  expect(root.dataset.theme).toBe('dark')

  await user.click(screen.getByRole('button', { name: 'Use the light theme' }))
  expect(root.dataset.theme).toBe('light')
  expect(localStorage.getItem(THEME_STORAGE)).toBe('light')
  expect(screen.getByRole('radio', { name: 'Light' })).toBeChecked()

  await user.click(screen.getByRole('button', { name: 'Use the dark theme' }))
  expect(root.dataset.theme).toBe('dark')
  expect(localStorage.getItem(THEME_STORAGE)).toBeNull()

  // The device of the tests is light.
  await user.click(screen.getByRole('radio', { name: 'System' }))
  expect(root.dataset.theme).toBe('light')
  expect(localStorage.getItem(THEME_STORAGE)).toBe('system')
})

test('the page has one title, and the way to the content is short', async () => {
  open('/engines/new')
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('Describe an engine')
  expect(document.title).toBe('Describe an engine | Scene Reconstructor')
  expect(screen.getByRole('link', { name: 'Back to the engines' })).toHaveAttribute('href', '/engines')
  expect(screen.getByRole('link', { name: 'Skip to the content' })).toHaveAttribute('href', '#content')

  await userEvent.click(screen.getByRole('link', { name: 'Engines' }))
  await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1))
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Engines')
  expect(screen.getByRole('main')).toHaveFocus()
})

test('a wrong address has a name of its own in the tab', async () => {
  open('/nowhere')
  expect(await screen.findByRole('heading', { level: 1 })).toHaveTextContent('There is no page at this address')
  expect(document.title).toBe('Page not found | Scene Reconstructor')
  await userEvent.click(screen.getByRole('link', { name: 'Go to Home' }))
  await waitFor(() => expect(document.title).toBe('Scene Reconstructor'))
})

test('the Computer page shows the log, and Pause stops it', async () => {
  vi.useFakeTimers()
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const asked = () => fetchMock.mock.calls.filter(([url]) => url.includes('/api/logs')).length
  const usual = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url, init) =>
    url.includes('/api/logs')
      ? new Response(
          JSON.stringify({
            cursor: 1,
            records: [{ id: 1, timestamp: 0, level: 'INFO', logger: 'pipeline.COLMAP', message: 'Matching', job_id: null }],
          }),
        )
      : usual(url, init),
  )
  open()
  await wait(100)
  expect(within(screen.getByRole('log')).getAllByText('Matching')[0]).toBeVisible()
  const before = asked()
  await wait(1500)
  expect(asked()).toBe(before + 1)

  act(() => screen.getByRole('button', { name: 'Pause' }).click())
  await wait(6000)
  expect(asked()).toBe(before + 1)
  act(() => screen.getByRole('button', { name: 'Resume' }).click())
  await wait(10)
  expect(asked()).toBe(before + 2)
})

const engine = (id: string, extra = {}) => ({ id, available: true, name: id, license: 'MIT', ...extra })

test('the Computer page names own engines, their folder, and the way to describe one', async () => {
  health = {
    ...READY,
    device: 'cpu',
    engine_folder: '/home/me/engines',
    engines: { trainers: [engine('brush'), engine('lab', { name: 'Lab splats', custom: true })], camera_methods: [] },
  }
  open()
  const own = (await screen.findByText('Added by you')).parentElement
  expect(own).toHaveTextContent('Lab splats')
  expect(own).not.toHaveTextContent('Brush')
  expect(screen.getByText('/home/me/engines')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Describe an engine' })).toHaveAttribute('href', '/engines/new')
  expect(screen.getByText('None, it uses the processor')).toBeVisible()
})

test('while the computer starts, nothing is said about it that is not known yet', async () => {
  health = {
    status: 'healthy',
    inference_ready: false,
    access: 'granted',
    device: null,
    engines: { trainers: [], camera_methods: [] },
  }
  open()
  expect(await screen.findByRole('heading', { name: 'Your computer is starting' })).toBeVisible()
  expect(screen.queryByText('Graphics card')).toBeNull()
  expect(screen.queryByText(/None/)).toBeNull()
  expect(screen.getByRole('log')).toBeVisible()
})

test('a change of the computer is said to people who do not see it', async () => {
  vi.useFakeTimers()
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const news = () => [...document.querySelectorAll('p.sr-only[role=status]')].map((node) => node.textContent)
  health = { ...READY, inference_ready: false }
  open('/engines')
  await wait(100)
  // The first answer is what the page shows anyway.
  expect(news()).toEqual([''])
  health = READY
  await wait(3000)
  expect(news()).toEqual(['Your computer is ready'])
})

test.each([
  [new TypeError('Failed to fetch dynamically imported module: /assets/HomePage.js'), 'This page could not be loaded'],
  [new Error('x is undefined'), 'This page stopped working'],
])('a page that fails says so, and the others still open', async (cause, title) => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  let broken = true
  function Page() {
    if (broken) throw cause
    return <p>Works</p>
  }
  render(
    <MemoryRouter initialEntries={['/bad']}>
      <Link to="/good">Another page</Link>
      <PageGuard>
        <Page />
      </PageGuard>
    </MemoryRouter>,
  )
  expect(screen.getByRole('alert')).toHaveTextContent(title)
  expect(screen.getByRole('button', { name: 'Load it again' })).toBeVisible()
  broken = false
  await userEvent.click(screen.getByRole('link', { name: 'Another page' }))
  expect(screen.getByText('Works')).toBeVisible()
})

test('the last page stays until the next one is loaded', async () => {
  let arrive: () => void = () => undefined
  const Late = lazy(() => new Promise<{ default: () => ReactNode }>((done) => (arrive = () => done({ default: () => <p>Second</p> }))))
  render(
    <MemoryRouter>
      <Link to="/late">Next</Link>
      <PageGuard>
        <Suspense fallback={<p>Opening</p>}>
          <Routes>
            <Route path="/" element={<p>First</p>} />
            <Route path="/late" element={<Late />} />
          </Routes>
        </Suspense>
      </PageGuard>
    </MemoryRouter>,
  )
  await userEvent.click(screen.getByRole('link', { name: 'Next' }))
  expect(screen.getByText('First')).toBeVisible()
  expect(screen.queryByText('Opening')).toBeNull()
  await act(async () => arrive())
  expect(await screen.findByText('Second')).toBeVisible()
})

test('a page that is missing right after opening the app is tried again, but not for ever', async () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.spyOn(performance, 'now').mockReturnValue(1000)
  const Broken = () => {
    throw new TypeError('Failed to fetch dynamically imported module')
  }
  const open = () =>
    render(
      <MemoryRouter>
        <PageGuard>
          <Broken />
        </PageGuard>
      </MemoryRouter>,
    )
  const { unmount } = open()
  act(() => void vi.advanceTimersByTime(3000))
  expect(sessionStorage.getItem('scene-reconstructor.tries')).toBe('1')
  unmount()
  sessionStorage.setItem('scene-reconstructor.tries', '5')
  open()
  act(() => void vi.advanceTimersByTime(3000))
  expect(sessionStorage.getItem('scene-reconstructor.tries')).toBe('5')
})

test('the foot of the page names who made the app', async () => {
  open('/engines')
  expect(await screen.findByRole('link', { name: 'lamnhuthoa' })).toHaveAttribute('href', 'https://github.com/lamnhuthoa')
})
