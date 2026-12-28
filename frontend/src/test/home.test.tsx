// @vitest-environment-options { "url": "https://app.example/" }
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import Shell from '../components/shell/Shell'
import { BackendProvider } from '../hooks/useBackend'
import { JobsProvider } from '../hooks/useJobs'
import { takePickedFile } from '../lib/pickedFile'
import * as snapshots from '../lib/snapshots'
import HomePage from '../pages/HomePage'
import { EngineOption, HealthResponse, JobStatus, JobSummary } from '../types'

vi.mock('../lib/snapshots', async (original) => ({
  ...(await original<typeof snapshots>()),
  useSnapshot: vi.fn(),
}))

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({ id, available: true, ...more })
const OWN = engine('lab_splats', { name: 'Lab splats', custom: true })
const READY: HealthResponse = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  runtime_error: null,
  access: 'granted',
  engines: {
    trainers: [engine('3dgut'), engine('brush', { available: false }), OWN],
    camera_methods: [engine('sift')],
    object_engines: [engine('triposr')],
  },
}

type Answer = { status?: number; body: unknown } | Error | 'never'
let health: Answer
let list: Answer
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function reply(answer: Answer): Promise<Response> {
  if (answer === 'never') return new Promise(() => undefined)
  if (answer instanceof Error) return Promise.reject(answer)
  const { status = 200, body } = answer
  return Promise.resolve(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }))
}

const connected = (jobs: JobSummary[], more: Partial<HealthResponse> = {}) => {
  health = { body: { ...READY, ...more } }
  list = { body: { jobs } }
}

function job(id: string, status: JobStatus, more: Partial<JobSummary> = {}): JobSummary {
  return {
    job_id: id,
    status,
    original_filename: `${id}.jpg`,
    created_at: new Date(Date.now() - 12 * 60_000 - 5000).toISOString(),
    input_count: 48,
    files: {},
    metrics: null,
    error: null,
    thumbnail: `/outputs/${id}/thumbnail.webp`,
    ply_bytes: null,
    has_artifact: status === 'ready',
    ...more,
  }
}

const Place = () => {
  const { pathname, search } = useLocation()
  return <p data-testid="place">{pathname + search}</p>
}

function open() {
  return render(
    <MemoryRouter>
      <BackendProvider>
        <JobsProvider>
          <Shell>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="*" element={<Place />} />
            </Routes>
          </Shell>
        </JobsProvider>
      </BackendProvider>
    </MemoryRouter>,
  )
}

/** The region with this name, once it is there. */
const region = (name: string) => screen.findByRole('region', { name })
/** The recent scenes, and not the empty places for them. */
const recentScenes = async () => {
  await screen.findByRole('link', { name: /^All (\d+ )?scenes$/ })
  return region('Recent scenes')
}
const link = (name: string | RegExp, within_?: HTMLElement) =>
  (within_ ? within(within_) : screen).getByRole('link', { name })

function windowOf(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }))
}

beforeEach(() => {
  // A static host answers every address with its page.
  health = { body: '<!DOCTYPE html>' }
  list = { body: { jobs: [] } }
  vi.mocked(snapshots.useSnapshot).mockReturnValue(null)
  fetchMock.mockReset()
  fetchMock.mockImplementation((url) => {
    if (url.startsWith('http://127.')) return Promise.reject(new TypeError('Failed to fetch'))
    return reply(url.endsWith('/health') ? health : list)
  })
  vi.stubGlobal('fetch', fetchMock)
})

test('a visitor sees the demo, what the app does, and the way to an own computer', async () => {
  open()
  // No waiting for a computer that was never connected.
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Turn your photos into 3D')
  expect(await screen.findAllByText('Needs your computer')).toHaveLength(2)
  expect(link('Explore the demo scene')).toHaveAttribute('href', '/demo')
  expect(screen.getByAltText(/pagoda/)).toHaveAttribute('src', '/demo-scene/pagoda.webp')
  expect(within(await region('Connect your computer')).getByLabelText('Port')).toHaveValue('8002')

  const how = await region('How a scene is built')
  expect(within(how).getAllByRole('heading', { level: 3 }).map((step) => step.textContent)).toEqual([
    '1. Take photos',
    '2. Find cameras',
    '3. Build in 3D',
  ])
  expect(link('What you need', how)).toHaveAttribute('href', '/computer')

  const own = await region('Use your own engine')
  expect(link('Describe an engine', own)).toHaveAttribute('href', '/engines/new')
  expect(link('All engines', own)).toHaveAttribute('href', '/engines')
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/api/jobs'))).toBe(false)
})

test('Connect on Home says what went wrong, and shows the scenes once it works', async () => {
  open()
  const connect = await screen.findByRole('button', { name: 'Connect' })
  await userEvent.click(connect)
  expect(await screen.findByRole('alert')).toHaveTextContent('Nothing answered on port 8002')

  fetchMock.mockImplementation((url) =>
    reply({ body: url.endsWith('/health') ? READY : { jobs: [job('buddha', 'ready')] } }),
  )
  await userEvent.click(connect)
  expect(await screen.findByRole('link', { name: 'Open scene' })).toHaveAttribute('href', '/view/buddha')
  expect(screen.queryByText('Connect your computer')).toBeNull()
})

test('a computer that was used before is waited for', async () => {
  localStorage.setItem('scene-reconstructor.local-port', '8002')
  fetchMock.mockReturnValue(new Promise(() => undefined))
  open()
  // On the stage, and at the two ways to start that need it.
  expect(await screen.findAllByText('Looking for your computer')).toHaveLength(3)
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull()
  expect(link(/^Demo scene/)).toHaveAttribute('href', '/demo')
})

test('a private server opens with its key', async () => {
  const allowed = (init?: RequestInit) =>
    (init?.headers as Record<string, string>)?.Authorization === 'Bearer right key'
  fetchMock.mockImplementation((url, init) =>
    url.endsWith('/health')
      ? reply({ body: { ...READY, access: allowed(init) ? 'granted' : 'token_required' } })
      : reply(allowed(init) ? { body: { jobs: [job('buddha', 'ready')] } } : { status: 401, body: {} }),
  )
  open()
  const panel = await region('This server is private')
  expect(link('Explore the demo scene')).toHaveAttribute('href', '/demo')
  await userEvent.type(within(panel).getByLabelText('Access key'), 'wrong{Enter}')
  expect(await within(panel).findByRole('alert')).toHaveTextContent('did not accept')
  await userEvent.clear(within(panel).getByLabelText('Access key'))
  await userEvent.type(within(panel).getByLabelText('Access key'), 'right key{Enter}')
  expect(await screen.findByRole('link', { name: 'Open scene' })).toBeVisible()
})

test('a server that accepts only its own computer says who can change that', async () => {
  health = { body: { ...READY, access: 'local_only' } }
  open()
  const panel = await region('Only for its own computer')
  expect(panel).toHaveTextContent('its owner has to set an access key')
  expect(link('How to set a key', panel)).toHaveAttribute('href', expect.stringContaining('deployment.md'))
})

test('the newest ready scene leads, and the running build has its own panel', async () => {
  connected([
    job('castle', 'training'),
    job('garden', 'failed'),
    job('buddha', 'ready', { input_count: 67 }),
    job('coffee', 'ready', { input_count: 1 }),
  ])
  open()
  const stage = await region('buddha')
  expect(stage).toHaveTextContent('Newest scene, from 67 photos')
  expect(link('Open scene', stage)).toHaveAttribute('href', '/view/buddha')
  expect(stage.querySelector('.turntable-print img')).toHaveAttribute('src', '/outputs/buddha/thumbnail.webp')
  expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)

  const now = await region('Building now')
  expect(link('Open the build', now)).toHaveAttribute('href', '/processing/castle')
  expect(link(/^castle/, now)).toHaveAttribute('href', '/processing/castle')
  expect(now).toHaveTextContent('48 photos, 12 min so far')
  expect(now).toHaveTextContent('Step 3 of 3, build in 3D')
  expect(within(now).getByText('Build in 3D').closest('li')).toHaveAttribute('aria-current', 'step')

  // The failed one is not the newest build, so it stands only among the recent ones.
  const recent = await recentScenes()
  expect(link('All 4 scenes', recent)).toHaveAttribute('href', '/jobs')
  expect(within(recent).queryByText('castle')).toBeNull()
  expect(link(/^garden/, recent)).toHaveAttribute('href', '/processing/garden')
  expect(link(/^garden/, recent)).toHaveTextContent('Failed')
  expect(link(/^buddha/, recent)).toHaveAttribute('href', '/view/buddha')
})

test('builds that wait are counted, and one that has not started has no steps yet', async () => {
  connected([job('stairs', 'uploaded'), job('garden', 'uploaded'), job('castle', 'posing')])
  const { unmount } = open()
  const now = await region('Building now')
  expect(link(/^castle/, now)).toHaveTextContent('Step 2 of 3, find cameras')
  expect(link('And 2 waiting', now)).toHaveAttribute('href', '/jobs')
  expect(within(await recentScenes()).getAllByText('Waiting')).toHaveLength(2)
  unmount()

  connected([job('garden', 'uploaded')])
  open()
  const next = await region('Next build')
  expect(next).toHaveTextContent('waiting to start')
  expect(within(next).queryByRole('list', { name: 'Steps' })).toBeNull()
})

test('a saved 3D view stands on the turntable, and nothing flashes while it is looked up', async () => {
  vi.mocked(snapshots.useSnapshot).mockReturnValue(undefined)
  connected([job('buddha', 'ready')])
  const { rerender, container } = open()
  await region('buddha')
  expect(container.querySelector('.turntable img')).toBeNull()

  vi.mocked(snapshots.useSnapshot).mockReturnValue({
    url: 'blob:view',
    width: 300,
    height: 500,
    floor: [120, 0, 150, 0, 20, 450, 0, -0.3, 1],
    foot: { x: 0, z: 0, reach: 0.5 },
  })
  rerender(<></>)
  open()
  const stage = await region('buddha')
  expect(stage.querySelector('.turntable img')).toHaveAttribute('src', 'blob:view')
  expect(stage.querySelector('.turntable-print')).toBeNull()
  expect(snapshots.useSnapshot).toHaveBeenLastCalledWith('buddha')
})

test('a scene without any picture says how to get one', async () => {
  connected([job('buddha', 'ready', { thumbnail: null, original_filename: null })])
  open()
  expect(await region('Untitled')).toHaveTextContent('Open it once to see it here.')
})

test('when the newest build failed, Home says why', async () => {
  connected([job('garden', 'failed', { error: 'COLMAP could not place enough photos.' }), job('buddha', 'ready')])
  open()
  const failed = await region('Last build failed')
  expect(failed).toHaveTextContent('COLMAP could not place enough photos.')
  expect(link('See why', failed)).toHaveAttribute('href', '/processing/garden')
  expect(link('Open scene')).toHaveAttribute('href', '/view/buddha')
})

test('nothing runs: facts of the scene, and the way to compare it with its twin', async () => {
  const metrics = {
    input_count: 67,
    registered_views: 66,
    processing_time_s: 1322,
    iterations: 30000,
    artifact_format: 'ply',
    pipeline_mode: 'lab_splats',
    device: 'cuda:0',
  }
  connected([
    job('second', 'ready', { metrics, input_count: 67, ply_bytes: 5_396_436, source_id: 'first' }),
    job('other', 'ready', { source_id: null }),
    job('first', 'ready', { source_id: 'first' }),
  ])
  const { unmount } = open()
  const facts = await region('About this scene')
  // The words that the other pages have for the same facts.
  expect(facts).toHaveTextContent('EngineLab splats')
  expect(facts).toHaveTextContent('QualityHigh quality, 30,000 steps')
  expect(facts).toHaveTextContent('Photos66 of 67 placed')
  expect(facts).toHaveTextContent('Time taken22 min 2 s')
  expect(facts).toHaveTextContent('Size5.1 MB')
  expect(link('Compare', facts)).toHaveAttribute('href', '/compare?a=second&b=first')
  unmount()

  // Unknown photos are not the same photos.
  connected([job('a', 'ready', { source_id: null }), job('b', 'ready', { source_id: null })])
  open()
  expect(within(await region('About this scene')).queryByRole('link', { name: 'Compare' })).toBeNull()
})

test('an empty library starts with the demo, tips for photos, and how it works', async () => {
  connected([])
  open()
  expect(await region('Photos that work well')).toHaveTextContent('20 to 60 sharp photos')
  expect(link('Explore the demo scene')).toHaveAttribute('href', '/demo')
  expect(screen.getByText(/Your first scene will stand here/)).toBeVisible()
  expect(await region('How a scene is built')).toBeVisible()
  expect(screen.queryByText('Recent scenes')).toBeNull()
  expect(link(/^Many photos/)).toHaveTextContent('3 to 100 photos')
})

test.each([
  [1440, 5],
  [1280, 4],
  [1024, 3],
  [820, 3],
  [390, 3],
])('at %i px Home shows the newest %i scenes, and a free place leads to a new one', async (width, places) => {
  windowOf(width)
  const jobs = Array.from({ length: 9 }, (_, i) => job(`scene-${i}`, 'ready'))
  connected(jobs)
  const { unmount } = open()
  const recent = await recentScenes()
  expect(within(recent).getAllByRole('listitem')).toHaveLength(places)
  expect(link('All 9 scenes', recent)).toBeVisible()
  expect(within(recent).queryByText('Build another scene')).toBeNull()
  unmount()

  connected(jobs.slice(0, 1))
  open()
  const few = await recentScenes()
  expect(within(few).getAllByRole('listitem')).toHaveLength(2)
  expect(link(/^Build another scene/, few)).toHaveAttribute('href', '/upload')
  expect(link('All scenes', few)).toHaveAttribute('href', '/jobs')
})

test('long names stay whole for those who ask', async () => {
  const name = 'IMG_20261227_a-really-long-name-of-a-castle-courtyard-in-the-north-of-the-country'
  connected([job('a', 'training', { original_filename: `${name}.jpg` }), job('b', 'ready', { original_filename: `${name}.jpg` })])
  open()
  expect(await screen.findByRole('heading', { name, level: 2 })).toHaveAttribute('title', name)
  expect(within(await region('Building now')).getByTitle(name)).toBeVisible()
})

test('own engines come first and start a build, also from one photo', async () => {
  const { engines } = READY
  connected([], {
    engines: {
      ...engines!,
      object_engines: [
        engine('triposr'),
        engine('relief', { name: 'Relief lab', custom: true }),
        engine('mesh', { name: 'Mesh lab', custom: true, available: false, reason: 'No program' }),
      ],
    },
  })
  const { unmount } = open()
  const panel = await region('Engines')
  expect(within(panel).getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'Lab splatsYoursMany photos',
    'Relief labYoursOne photo',
    'Mesh labYoursNot ready',
    'Describe an engine',
  ])
  expect(link(/^Lab splats/, panel)).toHaveAttribute('href', '/upload?engine=lab_splats')
  expect(link(/^Relief lab/, panel)).toHaveAttribute('href', '/upload?mode=one&engine=relief')
  expect(link(/^Mesh lab/, panel)).toHaveAttribute('href', '/engines')
  expect(link('Describe an engine', panel)).toHaveAttribute('href', '/engines/new')
  expect(link('All 7 engines', panel)).toHaveAttribute('href', '/engines')
  unmount()

  // A description that cannot be read is said here, or its owner looks for the engine in vain.
  connected([], { engine_problems: [{ folder: 'nerf', problem: 'license is missing' }] })
  open()
  const list_ = await region('Engines')
  expect(link(/1 engine could not be read/, list_)).toHaveAttribute('href', '/engines')
  expect(link('Describe an engine', list_)).toBeVisible()
})

test('without own engines Home says how to bring one', async () => {
  connected([], { engines: { trainers: [engine('3dgut')], camera_methods: [], object_engines: [] } })
  open()
  expect(link('Describe an engine', await region('Use your own engine'))).toHaveAttribute('href', '/engines/new')
})

test('a computer that cannot build still shows its scenes, and says why', async () => {
  connected([job('buddha', 'ready')], { inference_ready: false, runtime_error: '3DGRUT needs an NVIDIA GPU with CUDA.' })
  const { unmount } = open()
  const panel = await region('Your computer cannot build now')
  expect(panel).toHaveTextContent('3DGRUT needs an NVIDIA GPU with CUDA.')
  expect(link('See the details', panel)).toHaveAttribute('href', '/computer')
  expect(await screen.findByRole('link', { name: 'Open scene' })).toHaveAttribute('href', '/view/buddha')
  unmount()

  connected([job('buddha', 'ready')], { inference_ready: false, engines: undefined })
  open()
  expect(await region('Your computer is starting')).toHaveTextContent('This page changes by itself')
  expect(await screen.findByRole('link', { name: 'Open scene' })).toBeVisible()
})

test('until the list of scenes is here, Home says that it is coming', async () => {
  connected([])
  list = 'never'
  open()
  expect(await screen.findByText('Loading your scenes')).toBeVisible()
  expect(screen.queryByText(/Your first scene/)).toBeNull()
})

test('a list that cannot be read is an error with a second try, not an empty library', async () => {
  connected([])
  list = { status: 500, body: { detail: 'The list of jobs could not be read.' } }
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('The list of jobs could not be read.')
  const recent = await region('Recent scenes')
  expect(screen.queryByText(/Your first scene/)).toBeNull()
  expect(link('Open the server log')).toHaveAttribute('href', '/computer')

  list = { body: { jobs: [job('buddha', 'ready')] } }
  await userEvent.click(within(recent).getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('link', { name: 'Open scene' })).toBeVisible()
  expect(screen.queryByRole('alert')).toBeNull()
})

test('when a later answer fails, the last known scenes stay, with a note', async () => {
  connected([job('buddha', 'ready')])
  open()
  const recent = await recentScenes()
  expect(within(recent).queryByText('Not up to date')).toBeNull()
  list = { status: 500, body: { detail: 'Busy' } }
  act(() => void document.dispatchEvent(new Event('visibilitychange')))
  expect(await within(recent).findByText('Not up to date')).toBeVisible()
  expect(link(/^buddha/, recent)).toBeVisible()
})

test('a 3D file chosen on Home goes to the viewer', async () => {
  open()
  const file = new File(['x'], 'castle.ply')
  await act(() => userEvent.upload(screen.getByLabelText('Choose a 3D file'), file))
  await waitFor(() => expect(screen.getByTestId('place')).toHaveTextContent('/demo'))
  expect(takePickedFile()).toBe(file)
})
