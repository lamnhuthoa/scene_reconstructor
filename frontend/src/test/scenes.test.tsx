import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { filterJobs, readFilters, versionOf } from '../components/scenes/library'
import { EngineOption, HealthResponse, JobMetrics, JobOptions, JobStatus, JobSummary } from '../types'

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({
  id,
  available: true,
  name: id,
  license: 'MIT',
  homepage: `https://example.com/${id}`,
  ...more,
})
const HEALTH: HealthResponse = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  runtime_error: null,
  access: 'granted',
  photo_guard: true,
  engines: {
    trainers: [engine('3dgut'), engine('brush'), engine('lab', { name: 'Lab splats', custom: true })],
    camera_methods: [engine('sift')],
    object_engines: [engine('triposr')],
  },
}

const OPTIONS: JobOptions = {
  engine: '3dgut',
  camera_method: 'sift',
  iterations: 30000,
  cutout: false,
  detail: 'balanced',
  photo_angle: 'level',
  one_photo: false,
}
const metrics = (more: Partial<JobMetrics> = {}): JobMetrics => ({
  input_count: 67,
  registered_views: 67,
  processing_time_s: 2172,
  iterations: 30000,
  artifact_format: 'ply',
  pipeline_mode: '3dgut',
  camera_method: 'sift',
  device: 'cuda:0',
  ...more,
})

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()

/** A scene that is ready, or a build in another state. */
function job(id: string, name: string, hours: number, more: Partial<JobSummary> = {}): JobSummary {
  const status: JobStatus = more.status ?? 'ready'
  const ready = status === 'ready'
  const files = `/outputs/${id}/artifacts/`
  return {
    job_id: id,
    status,
    created_at: hoursAgo(hours),
    original_filename: `${name}.jpg`,
    input_count: 67,
    files: ready
      ? { gaussian_ply: `${files}scene.ply`, mesh_glb: `${files}model.glb`, scene_manifest: `${files}scene_manifest.json` }
      : {},
    metrics: ready ? metrics() : metrics({ registered_views: null, processing_time_s: null }),
    error: null,
    thumbnail: `/outputs/${id}/thumbnail.webp`,
    ply_bytes: ready ? 5 * 1024 * 1024 : null,
    has_artifact: ready,
    options: OPTIONS,
    source_id: id,
    cameras_from: null,
    ...more,
  }
}

const REASON = 'COLMAP could not place enough photos. Take more photos with more overlap.'
const CASTLE = job('castle', 'castle', 0.2, { status: 'training', input_count: 48 })
const BUDDHA = job('buddha', 'buddha-head', 2)
const LAB = job('lab', 'buddha-head', 1, {
  metrics: metrics({ pipeline_mode: 'lab', processing_time_s: 1322, registered_views: 60 }),
  options: { ...OPTIONS, engine: 'lab' },
  source_id: 'buddha',
  cameras_from: 'buddha',
})
const COFFEE = job('coffee', 'coffee', 30, {
  input_count: 1,
  files: { mesh_glb: '/outputs/coffee/artifacts/model.glb' },
  metrics: metrics({ input_count: 1, registered_views: null, iterations: null, camera_method: null, pipeline_mode: 'triposr', processing_time_s: 52 }),
  options: { ...OPTIONS, engine: 'triposr', one_photo: true },
})
const ROOM = job('room', 'living-room', 40, { status: 'failed', input_count: 14, error: REASON })
const PAD = job('pad', 'launch-pad', 60, { status: 'cancelled', input_count: 22 })
const ALL = [CASTLE, LAB, BUDDHA, COFFEE, ROOM, PAD]

let jobs: JobSummary[]
let health: HealthResponse | null
/** Status and detail of the list while it cannot be read. */
let broken: string | null
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

/** Answers media queries for a window of this width. */
function windowOf(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width: (\d+)px/.exec(query)
    const max = /max-width: (\d+)px/.exec(query)
    const matches = min ? width >= Number(min[1]) && width <= Number(max?.[1] ?? Infinity) : false
    return { matches, addEventListener: () => undefined, removeEventListener: () => undefined }
  })
}

function Place() {
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  return (
    <>
      <output aria-label="Address">{pathname + search}</output>
      <button onClick={() => navigate(-1)}>Browser back</button>
    </>
  )
}

function open(path = '/jobs') {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Place />
      <App />
    </MemoryRouter>,
  )
}

const address = () => screen.getByLabelText('Address').textContent
const library = () => screen.findByRole('list', { name: 'Scenes, newest first' })
/** The links of the tiles, without the ones to other versions and to a new scene. */
const tiles = async () =>
  within(await library())
    .getAllByRole('link')
    .filter((link) => /^\/(view|processing)\//.test(link.getAttribute('href')!))
const names = async () => (await tiles()).map((link) => link.getAttribute('href')!.split('/')[2])
const tile = async (id: string) => (await tiles()).find((link) => link.getAttribute('href')!.endsWith(`/${id}`))!
/** An option of the status filter, for example `Ready 3`. */
const status = (word: string, count: number) => screen.getByRole('radio', { name: new RegExp(`^${word} ?${count}$`) })
const inspector = () => screen.getByRole('complementary', { name: /^Chosen scene/ })
/** Loads the list again, as the poll does. */
const poll = () => fireEvent(document, new Event('visibilitychange'))
const user = userEvent.setup()

beforeEach(() => {
  jobs = ALL
  health = HEALTH
  broken = null
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url, init) => {
    if (url.endsWith('/health') && health) return json(health)
    if (url.endsWith('/api/jobs')) return broken ? json({ detail: broken }, 500) : json({ jobs })
    if (init?.method === 'DELETE') {
      jobs = jobs.filter(({ job_id }) => !url.endsWith(`/${job_id}`))
      return json({})
    }
    if (url.includes('/api/logs')) return json({ cursor: 0, records: [] })
    const known = jobs.find(({ job_id }) => url.endsWith(`/${job_id}`))
    if (known) return json({ ...known, message: 'Step 100', pipeline: '3dgut' })
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
  windowOf(1440)
})

test('an HTML page from a static host does not count as a server', async () => {
  fetchMock.mockImplementation(async () => new Response('<!DOCTYPE html>'))
  open()
  expect(await screen.findByText('No reconstruction server is connected')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Demo scene' })).toBeVisible()
  expect(screen.getByRole('link', { name: /Explore the demo scene/ })).toHaveAttribute('href', '/demo')
  expect(screen.queryByRole('searchbox')).toBeNull()
})

test('a private server asks for its key and sends it from then on', async () => {
  const allowed = (init?: RequestInit) => (init?.headers as Record<string, string>)?.Authorization === 'Bearer right key'
  fetchMock.mockImplementation(async (url, init) =>
    url.endsWith('/health')
      ? json({ ...HEALTH, access: allowed(init) ? 'granted' : 'token_required' })
      : allowed(init)
        ? json({ jobs: [] })
        : json({}, 401),
  )
  open()
  await user.type(await screen.findByLabelText('Access key'), 'wrong{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('did not accept')
  expect(sessionStorage).toHaveLength(0)
  await user.clear(screen.getByLabelText('Access key'))
  await user.type(screen.getByLabelText('Access key'), 'right key{Enter}')
  expect(await screen.findByText('No scenes yet')).toBeVisible()
})

test('every scene has a tile with its name, state, facts and date', async () => {
  open()
  expect(await names()).toEqual(['castle', 'lab', 'buddha', 'coffee', 'room', 'pad'])
  expect(await tile('buddha')).toHaveTextContent('buddha-headReady67 photos, 3DGUT, 36 min 12 s')
  expect(await tile('castle')).toHaveTextContent('castleBuilding48 photos, 3DGUT, started 12 min agoStep 3 of 3, build in 3D')
  expect(await tile('room')).toHaveTextContent(REASON)
  expect(await tile('pad')).toHaveTextContent('Cancelled')
  expect(screen.getByText('6 scenes')).toBeInTheDocument()
})

test('free places at the end of the last row lead to the next scene', async () => {
  open()
  await library()
  // Six scenes are two whole rows.
  expect(screen.queryByRole('link', { name: /Build another scene/ })).toBeNull()
  jobs = [BUDDHA]
  poll()
  expect(await screen.findByRole('link', { name: /Build another scene/ })).toHaveAttribute('href', '/upload')
  // A short library says how to take the next photos.
  expect(screen.getByRole('heading', { name: 'Many photos for a scene' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'One photo for a model' })).toBeVisible()
})

test('filters by status, with counts, and the way back keeps the filter', async () => {
  open()
  await library()
  expect(screen.getAllByRole('radio').map((input) => input.closest('label')!.textContent)).toEqual([
    'All6',
    'Ready3',
    'In progress1',
    'Cancelled1',
    'Failed1',
  ])
  await user.click(status('Ready', 3))
  await waitFor(async () => expect(await names()).toEqual(['lab', 'buddha', 'coffee']))
  expect(address()).toBe('/jobs?status=ready')
  expect(screen.getByText('3 of 6 scenes')).toBeInTheDocument()

  await user.click(screen.getByRole('link', { name: /^Open scene/ }))
  await waitFor(() => expect(address()).toBe('/view/lab'))
  await user.click(screen.getByRole('button', { name: 'Browser back' }))
  await waitFor(async () => expect(await names()).toEqual(['lab', 'buddha', 'coffee']))
  expect(status('Ready', 3)).toBeChecked()
})

test('a status that no scene has any more does not hide the others', async () => {
  open('/jobs?status=failed')
  expect(await names()).toEqual(['room'])
  jobs = ALL.filter((one) => one !== ROOM)
  poll()
  await waitFor(async () => expect(await names()).toHaveLength(5))
})

test('search finds names without accents, and says when there is nothing', async () => {
  jobs = [job('market', 'Chợ Bến Thành', 1), ...ALL]
  open()
  await library()
  const search = screen.getByRole('searchbox', { name: 'Search scenes' })
  await user.type(search, 'ben cho')
  expect(await names()).toEqual(['market'])
  await waitFor(() => expect(address()).toBe('/jobs?q=ben+cho'))
  expect(status('Ready', 1)).toBeInTheDocument()

  await user.clear(search)
  await user.type(search, 'zebra')
  expect(await screen.findByText('No scene is called “zebra”')).toBeVisible()
  expect(screen.getByText(/Your library has 7 scenes/)).toBeVisible()
  // The column beside it is not empty.
  expect(screen.getByRole('link', { name: /Many photos/ })).toBeVisible()
  await user.click(within(screen.getByRole('region', { name: 'Scenes' })).getByRole('button', { name: 'Clear the search' }))
  expect(await names()).toHaveLength(7)
  expect(search).toHaveValue('')
  await waitFor(() => expect(address()).toBe('/jobs'))
})

test('filters by engine, also from a link', async () => {
  open('/jobs?engine=lab')
  expect(await names()).toEqual(['lab'])
  const select = screen.getByRole('combobox', { name: 'Engine' })
  expect(select).toHaveDisplayValue('Lab splats')
  expect(within(select).getAllByRole('option').map((option) => option.textContent)).toEqual(['Every engine', '3DGUT', 'Lab splats', 'TripoSR'])
  await user.selectOptions(select, 'Every engine')
  await waitFor(async () => expect(await names()).toHaveLength(6))
  expect(address()).toBe('/jobs')
})

test('an engine without scenes is explained, and all filters go at once', async () => {
  open('/jobs?engine=brush&status=ready')
  expect(await screen.findByText('No scene matches')).toBeVisible()
  expect(screen.getByText('You see only scenes built with Brush, with this status. Your library has 6 scenes in all.')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Clear all filters' }))
  expect(await names()).toHaveLength(6)
})

test('one engine needs no filter', async () => {
  jobs = [BUDDHA]
  open()
  await library()
  expect(screen.queryByRole('combobox', { name: 'Engine' })).toBeNull()
})

test('the first click selects and the second one opens', async () => {
  open()
  expect(await tile('castle')).toHaveAttribute('aria-current', 'true')
  await user.click(await tile('buddha'))
  expect(address()).toBe('/jobs')
  expect(await tile('buddha')).toHaveAttribute('aria-current', 'true')
  expect(within(inspector()).getByRole('heading', { name: 'buddha-head' })).toBeVisible()
  await user.click(await tile('buddha'))
  await waitFor(() => expect(address()).toBe('/view/buddha'))

  // Back in the library, the same scene is chosen.
  await user.click(screen.getByRole('button', { name: 'Browser back' }))
  await waitFor(async () => expect(await tile('buddha')).toHaveAttribute('aria-current', 'true'))
})

test('the arrow keys go through the grid, and Enter opens', async () => {
  open()
  const [first] = await tiles()
  // Three tiles in a row. The Tab key stops at the chosen one only.
  expect((await tiles()).map((link) => link.tabIndex)).toEqual([0, -1, -1, -1, -1, -1])
  first.focus()
  await user.keyboard('{ArrowRight}')
  expect(await tile('lab')).toHaveFocus()
  expect(await tile('lab')).toHaveAttribute('aria-current', 'true')
  await user.keyboard('{ArrowDown}')
  expect(await tile('room')).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(await tile('room')).toHaveFocus()
  await user.keyboard('{ArrowLeft}{ArrowUp}')
  expect(await tile('castle')).toHaveFocus()
  await user.keyboard('{End}')
  expect(await tile('pad')).toHaveFocus()
  await user.keyboard('{Home}{ArrowRight}{ArrowRight}{Enter}')
  await waitFor(() => expect(address()).toBe('/view/buddha'))
})

test('down from a full row into a shorter one stops at the last scene', async () => {
  jobs = ALL.slice(0, 5)
  open()
  ;(await tiles())[0].focus()
  await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}')
  expect(await tile('room')).toHaveFocus()
})

test('the inspector shows facts, files and the way in', async () => {
  open()
  await user.click(await tile('lab'))
  const panel = within(inspector())
  expect(panel.getByText('Lab splats')).toBeVisible()
  expect(panel.getByText('Yours')).toBeVisible()
  expect(panel.getByText('60 of 67 placed')).toBeVisible()
  expect(panel.getByText('22 min 2 s')).toBeVisible()
  const files = within(panel.getByRole('group', { name: 'Downloads' })).getAllByRole('link')
  expect(files.map((link) => link.getAttribute('href'))).toEqual([
    '/api/download/lab?format=ply',
    '/api/download/lab?format=glb',
    '/api/download/lab?format=manifest',
  ])
  expect(files[0]).toHaveTextContent('Splat scenePLY, 5 MB')
  expect(panel.getByRole('button', { name: 'Try another engine' })).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Open sceneSplat scene and GLB model' })).toHaveAttribute('href', '/view/lab')
})

test('scenes of the same photos say so, and lead to all of them and to Compare', async () => {
  open()
  await user.click(await tile('lab'))
  expect(within(inspector()).getByRole('link', { name: 'Compare' })).toHaveAttribute('href', '/compare?a=lab&b=buddha')
  expect(await library()).toHaveTextContent('Version 1 of 2')
  expect(screen.getByRole('link', { name: 'Version 2 of 2. Show all scenes of these photos' })).toHaveAttribute('href', '/jobs?photos=buddha')

  await user.click(within(inspector()).getByRole('link', { name: '1 other scene' }))
  await waitFor(async () => expect(await names()).toEqual(['lab', 'buddha']))
  expect(address()).toBe('/jobs?photos=buddha')
  expect(screen.getByText('2 scenes of the same 67 photos')).toBeVisible()
  const table = within(screen.getByRole('region', { name: 'What is different' }))
  expect(table.getAllByText('Time taken')).toHaveLength(2)
  expect(table.getByText('36 min 12 s')).toBeVisible()
  // The free place offers the same photos again.
  await user.click(within(await library()).getByRole('button', { name: /Try another engine/ }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Build again with another engine')
  await user.click(screen.getByRole('button', { name: 'Close' }))

  await user.click(screen.getByRole('button', { name: 'Show all scenes' }))
  await waitFor(async () => expect(await names()).toHaveLength(6))
})

test('a scene with photos of its own offers no comparison', async () => {
  open()
  await user.click(await tile('coffee'))
  expect(within(inspector()).queryByRole('link', { name: 'Compare' })).toBeNull()
  expect(within(inspector()).queryByText('Same photos')).toBeNull()
  expect(screen.getByRole('link', { name: 'Open sceneGLB model' })).toHaveAttribute('href', '/view/coffee')
})

test('a running build shows its steps and can be cancelled', async () => {
  open()
  await library()
  const panel = within(inspector())
  expect(panel.getByRole('listitem', { current: 'step' })).toHaveTextContent('Build in 3D')
  expect(panel.getByRole('button', { name: 'Cancel the build' })).toBeVisible()
  expect(panel.queryByRole('group', { name: 'Downloads' })).toBeNull()
  expect(screen.getByRole('link', { name: 'Open the build12 min so far' })).toHaveAttribute('href', '/processing/castle')
})

test('a build that waits says for how many', async () => {
  jobs = [job('w2', 'stairs', 0.05, { status: 'uploaded' }), job('w1', 'garden', 0.1, { status: 'uploaded' }), ...ALL]
  open()
  // The newest one is chosen, and another click would open it.
  expect(await tile('w2')).toHaveAttribute('aria-current', 'true')
  expect(within(inspector()).getByText('It starts when the 2 builds before it are done.')).toBeVisible()
  expect(status('In progress', 3)).toBeInTheDocument()
})

test('a failed build says why, and the next scene is chosen when it is deleted', async () => {
  open()
  await user.click(await tile('room'))
  const panel = within(inspector())
  expect(panel.getByRole('heading', { name: 'Why it failed' })).toBeVisible()
  expect(panel.getByText(REASON)).toBeVisible()
  expect(panel.getByRole('link', { name: 'See its log' })).toHaveAttribute('href', '/processing/room')
  expect(screen.getByRole('button', { name: 'Build againFrom the same 14 photos' })).toBeEnabled()

  await user.click(panel.getByRole('button', { name: 'Delete' }))
  const question = screen.getByRole('alertdialog', { name: 'Delete living-room?' })
  await user.click(within(question).getByRole('button', { name: 'Delete' }))
  await waitFor(async () => expect(await names()).not.toContain('room'))
  expect(fetchMock).toHaveBeenCalledWith('/api/jobs/room', expect.objectContaining({ method: 'DELETE' }))
  expect(await tile('pad')).toHaveAttribute('aria-current', 'true')
  await waitFor(async () => expect(await tile('pad')).toHaveFocus())
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

test('a finished scene can be deleted, and a running one cannot', async () => {
  open()
  await library()
  expect(within(inspector()).queryByRole('button', { name: /^Delete/ })).toBeNull()
  await user.click(await tile('lab'))
  await user.click(within(inspector()).getByRole('button', { name: /^Delete/ }))
  const question = screen.getByRole('alertdialog')
  expect(question).toHaveTextContent('Other scenes of the same photos stay.')
  await user.click(within(question).getByRole('button', { name: 'Delete' }))
  await waitFor(async () => expect(await names()).toEqual(['castle', 'buddha', 'coffee', 'room', 'pad']))
})

test('a cancelled build can be built again or deleted', async () => {
  open()
  await user.click(await tile('pad'))
  expect(within(inspector()).getByText('This build was cancelled before it was done.')).toBeVisible()
  expect(within(inspector()).getByRole('button', { name: 'Delete' })).toBeVisible()
  await user.click(screen.getByRole('button', { name: /^Build again/ }))
  expect(screen.getByRole('dialog', { name: 'Build again' })).toHaveTextContent('The same 22 photos of launch-pad')
})

test('the chosen scene stays when others are added, and gives way when it is gone', async () => {
  open()
  await user.click(await tile('coffee'))
  jobs = [job('new', 'bicycle', 0), ...ALL]
  poll()
  await waitFor(async () => expect(await names()).toHaveLength(7))
  expect(await tile('coffee')).toHaveAttribute('aria-current', 'true')
  jobs = jobs.filter((one) => one !== COFFEE)
  poll()
  await waitFor(async () => expect(await names()).toHaveLength(6))
  expect(await tile('room')).toHaveAttribute('aria-current', 'true')
  expect(within(inspector()).getByRole('heading', { name: 'living-room' })).toBeVisible()
})

test('jobs of an older backend work without the newer fields', async () => {
  jobs = ALL.map((newer) => {
    const old = { ...newer }
    delete old.options
    delete old.source_id
    delete old.cameras_from
    return old
  })
  open()
  expect(await names()).toHaveLength(6)
  expect(screen.queryByText(/Version/)).toBeNull()
  await user.click(await tile('lab'))
  expect(within(inspector()).getByText('Lab splats')).toBeVisible()
  expect(within(inspector()).queryByRole('button', { name: 'Try another engine' })).toBeNull()
  await user.click(await tile('room'))
  expect(screen.getByRole('button', { name: /^Build again/ })).toBeDisabled()
  expect(screen.getByText('The backend on your computer is an older version. Update it to build again.')).toBeVisible()
})

test('a photo that is gone or cannot be shown is replaced', async () => {
  jobs = [{ ...BUDDHA, thumbnail: null }, COFFEE]
  open()
  expect((await tile('buddha')).querySelector('img')).toBeNull()
  expect(await within(inspector()).findByText('Open it once to see it here.')).toBeVisible()
  fireEvent.error((await tile('coffee')).querySelector('img')!)
  expect((await tile('coffee')).querySelector('img')).toBeNull()
})

test('the list that could not be loaded can be asked for again', async () => {
  broken = 'The list of jobs could not be read.'
  open()
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('The scenes could not be loaded')
  expect(alert).toHaveTextContent(broken)
  broken = null
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await names()).toHaveLength(6)
})

test('a list that fails later stays on screen', async () => {
  open()
  await library()
  broken = 'The list of jobs could not be read.'
  poll()
  expect(await screen.findByRole('alert')).toHaveTextContent('The list of jobs could not be read. This is the last known list.')
  expect(await names()).toHaveLength(6)
  broken = null
  await user.click(screen.getByRole('button', { name: 'Try again' }))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

test('it says that the list is on its way', async () => {
  let answer: (response: Response) => void = () => undefined
  const usual = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((url, init) =>
    url.endsWith('/api/jobs') ? new Promise<Response>((resolve) => (answer = resolve)) : usual(url, init),
  )
  open()
  expect(await screen.findByText('Loading your scenes')).toBeVisible()
  answer(json({ jobs }))
  expect(await names()).toHaveLength(6)
})

test('an empty library has the ways to start', async () => {
  jobs = []
  open()
  expect(await screen.findByRole('heading', { name: 'No scenes yet' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Start' })).toBeVisible()
  expect(screen.getByRole('link', { name: /Many photos/ })).toHaveAttribute('href', '/upload')
  expect(screen.getByRole('link', { name: /One photo/ })).toHaveAttribute('href', '/upload?mode=one')
  expect(screen.getByRole('link', { name: /^Start building/ })).toHaveAttribute('href', '/upload')
})

test.each([
  [390, ['Photos that work well']],
  // Two halves beside each other, so that neither side stays empty.
  [820, ['Many photos for a scene', 'One photo for a model']],
])('with a window of %i px it has these tips: %j', async (width, tips) => {
  windowOf(width)
  jobs = []
  open()
  await screen.findByRole('heading', { name: 'No scenes yet' })
  expect(screen.getAllByRole('heading', { name: /photos? (that|for)/i }).map((heading) => heading.textContent)).toEqual(tips)
})

test('a computer that cannot build still shows its scenes', async () => {
  health = { ...HEALTH, inference_ready: false, runtime_error: 'No CUDA' }
  jobs = ALL.slice(0, 5)
  open()
  expect(await names()).toHaveLength(5)
  expect(screen.getByRole('link', { name: /Your computer cannot build now/ })).toHaveAttribute('href', '/computer')
  await user.click(await tile('room'))
  expect(screen.getByRole('button', { name: 'Build againYour computer cannot build now.' })).toBeDisabled()
})

test.each([390, 820])('with a window of %i px a tap opens, and there is no inspector', async (width) => {
  windowOf(width)
  open()
  expect(await names()).toHaveLength(6)
  expect(screen.queryByRole('complementary', { name: /^Chosen scene/ })).toBeNull()
  expect(await tile('castle')).not.toHaveAttribute('aria-current')
  expect((await tiles()).every((link) => link.tabIndex === 0)).toBe(true)
  await user.click(await tile('buddha'))
  await waitFor(() => expect(address()).toBe('/view/buddha'))
})

test('on a phone a failed build opens a sheet with the reason, and can be deleted there', async () => {
  windowOf(390)
  open()
  await user.click(await tile('room'))
  expect(address()).toBe('/jobs')
  const sheet = within(screen.getByRole('dialog', { name: 'living-room' }))
  expect(sheet.getByText(REASON)).toBeVisible()
  expect(sheet.getByRole('button', { name: 'Build again' })).toBeEnabled()
  await user.click(sheet.getByRole('button', { name: 'Delete' }))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
  await waitFor(async () => expect(await names()).not.toContain('room'))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
})

test('the sheet says why a build cannot be tried again', async () => {
  windowOf(390)
  health = { ...HEALTH, inference_ready: false, runtime_error: 'No CUDA' }
  open()
  await user.click(await tile('room'))
  const sheet = within(screen.getByRole('dialog', { name: 'living-room' }))
  expect(sheet.getByRole('button', { name: 'Build again' })).toBeDisabled()
  expect(sheet.getByText('Your computer cannot build now.')).toBeVisible()
})

test('on a phone the versions of one photo set can be compared', async () => {
  windowOf(390)
  open('/jobs?photos=buddha')
  expect(await names()).toEqual(['lab', 'buddha'])
  expect(screen.getByRole('link', { name: 'Compare' })).toHaveAttribute('href', '/compare?a=lab&b=buddha')
})

test('the library is filtered by name, engine, photos and status together', () => {
  const read = (search: string) => filterJobs(ALL, readFilters(new URLSearchParams(search), ALL))
  expect(read('q=buddha&engine=3dgut').shown).toEqual([BUDDHA])
  expect(read('photos=buddha&status=ready').shown).toEqual([LAB, BUDDHA])
  expect(read('status=nonsense').shown).toEqual(ALL)
  expect(read('q=buddha').groups.map(({ value, count }) => [value, count])).toEqual([
    ['all', 2],
    ['ready', 2],
    ['active', 0],
    ['cancelled', 0],
    ['failed', 0],
  ])
  expect(read('engine=lab').engines).toEqual([
    { id: '3dgut', count: 4 },
    { id: 'lab', count: 1 },
    { id: 'triposr', count: 1 },
  ])
})

test('versions are counted from the first build on', () => {
  expect(versionOf(BUDDHA, ALL)).toEqual({ number: 1, count: 2 })
  expect(versionOf(LAB, ALL)).toEqual({ number: 2, count: 2 })
  expect(versionOf(COFFEE, ALL)).toBeNull()
  // Without the owner's rights the server does not say which photos are the same.
  const hidden = ALL.map((one) => ({ ...one, source_id: null }))
  expect(versionOf(hidden[0], hidden)).toBeNull()
})
