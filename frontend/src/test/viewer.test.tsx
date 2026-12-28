import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { openFile } from '../components/viewer/file'
import { forgetModels } from '../components/viewer/model'
import { digitsOf, pointsOf, ticksUpTo } from '../components/viewer/scale'
import { handOverFile } from '../lib/pickedFile'
import { EngineOption, HealthResponse, JobMetrics, JobOptions, JobResult, JobSummary } from '../types'

/* The stage without WebGL. It remembers what it was asked to draw. */

interface Drawn {
  url: string
  format: string
  manifestUrl?: string | null
  alive: boolean
  turning: boolean
}
const lab = vi.hoisted(() => ({ drawn: [] as Drawn[], broken: false }))

vi.mock('../components/stage/engine', () => ({
  StageEngine: class {
    up = '+y'
    drawn: Drawn
    constructor(_host: HTMLElement, { url, format, manifestUrl }: Drawn) {
      this.drawn = { url, format, manifestUrl, alive: true, turning: false }
      lab.drawn.push(this.drawn)
    }
    open = async () => {
      if (lab.broken) throw new Error('Could not load file')
    }
    dispose = () => void (this.drawn.alive = false)
    setTurning = (turning: boolean) => void (this.drawn.turning = turning)
    setRing() {}
    setColours() {}
    setGuides() {}
    frame() {}
    press = () => true
    takePicture = async () => null
  },
}))

/** What is on the stage now. More than one thing would be a mistake. */
const onStage = () => {
  const alive = lab.drawn.filter((drawn) => drawn.alive)
  expect(alive.length).toBeLessThanOrEqual(1)
  return alive[0]
}

/* The server */

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({ id, available: true, name: id, license: 'MIT', ...more })
const HEALTH: HealthResponse = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  access: 'granted',
  engines: {
    trainers: [engine('3dgut'), engine('brush'), engine('mine', { name: 'Lab splats', custom: true })],
    camera_methods: [engine('sift')],
    object_engines: [engine('triposr')],
  },
}
const VISITOR: HealthResponse = { ...HEALTH, access: 'token_required' }

const metrics = (more: Partial<JobMetrics> = {}): JobMetrics => ({
  input_count: 67,
  registered_views: 60,
  processing_time_s: 2172,
  iterations: 30000,
  artifact_format: 'gaussian_ply',
  pipeline_mode: '3dgut',
  camera_method: 'sift',
  device: 'cuda:0',
  ...more,
})
const OPTIONS: JobOptions = { engine: '3dgut', camera_method: 'sift', iterations: 30000, cutout: false, detail: 'balanced', one_photo: false }
const FILES = {
  gaussian_ply: '/outputs/a/scene.ply',
  mesh_glb: '/outputs/a/model.glb',
  scene_manifest: '/outputs/a/manifest.json',
  loss_curve: '/outputs/a/loss.json',
}
const job = (id: string, more: Partial<JobSummary> = {}): JobSummary => ({
  job_id: id,
  status: 'ready',
  created_at: '2026-12-26T08:00:00Z',
  original_filename: 'buddha-head.jpg',
  input_count: 67,
  files: FILES,
  metrics: metrics(),
  error: null,
  thumbnail: `/outputs/${id}/thumbnail.webp`,
  ply_bytes: 5396436,
  has_artifact: true,
  options: OPTIONS,
  source_id: id,
  cameras_from: null,
  ...more,
})
const SCENE = job('a')
const LAB_SCENE = job('b', { source_id: 'a', cameras_from: 'a', metrics: metrics({ pipeline_mode: 'mine' }) })
const COFFEE = job('c', {
  original_filename: 'coffee.jpg',
  input_count: 1,
  files: { mesh_glb: '/outputs/c/model.glb' },
  metrics: metrics({ input_count: 1, registered_views: null, iterations: null, camera_method: null, pipeline_mode: 'triposr' }),
  options: { ...OPTIONS, engine: 'triposr', one_photo: true },
})
const withoutModel = (scene: JobSummary): JobSummary => {
  const files: JobSummary['files'] = { ...scene.files }
  delete files.mesh_glb
  return { ...scene, files }
}
/** As `/api/result` gives it, which lacks some fields of the list. */
const resultOf = ({ job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from }: JobSummary): JobResult => ({
  job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from,
})
const CURVE = { schema_version: 1, metric: 'loss', points: [0, 10000, 20000, 30000].map((step, i) => ({ step, loss: [0.2, 0.05, 0.0201, 0.0213][i] })) }

type Reply = { status?: number; body: unknown } | 'wait' | 'cut'
type Routes = Record<string, (init?: RequestInit) => Reply>
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

/** Serves these jobs. `routes` come first, by method and address without the query. */
function serve(jobs: JobSummary[], routes: Routes = {}, health: HealthResponse | null = HEALTH) {
  fetchMock.mockImplementation(async (url, init) => {
    const [path] = url.split('?')
    const own = routes[`${init?.method ?? 'GET'} ${path}`]
    const answer = (): Reply => {
      if (own) return own(init)
      if (path === '/health') return health ? { body: health } : 'cut'
      if (path === '/api/jobs') return { body: { jobs } }
      if (path === '/api/viser/status') return { body: { status: 'idle' } }
      if (path === '/outputs/a/loss.json') return { body: CURVE }
      const found = path.startsWith('/api/result/') && jobs.find(({ job_id }) => path.endsWith(`/${job_id}`))
      return found ? { body: resultOf(found) } : { status: 404, body: { detail: 'Job not found' } }
    }
    const reply = answer()
    if (reply === 'wait') return new Promise<Response>(() => undefined)
    if (reply === 'cut') throw new TypeError('Failed to fetch')
    return new Response(JSON.stringify(reply.body), { status: reply.status ?? 200 })
  })
}

const asked = (key: string) => fetchMock.mock.calls.filter(([url, init]) => `${init?.method ?? 'GET'} ${url.split('?')[0]}` === key)

function open(path: string) {
  const router = createMemoryRouter([{ path: '*', element: <App /> }], { initialEntries: [path] })
  render(<RouterProvider router={router} />)
  return router
}

const tools = () => screen.findByRole('toolbar', { name: 'View' })
const show = (name: string) => userEvent.click(screen.getByRole('radio', { name }))

beforeEach(() => {
  lab.drawn.length = 0
  lab.broken = false
  forgetModels()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  let files = 0
  URL.createObjectURL = vi.fn(() => `blob:file-${++files}`)
  URL.revokeObjectURL = vi.fn()
})

/* A scene */

test('a scene opens as splats, one thing at a time, and leaving frees the stage', async () => {
  serve([SCENE])
  open('/view/a')
  await tools()
  expect(screen.getByRole('heading', { level: 1, name: 'buddha-head' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to the scenes' })).toHaveAttribute('href', '/jobs')
  expect(onStage()).toMatchObject({ url: '/outputs/a/scene.ply', format: 'ply', manifestUrl: '/outputs/a/manifest.json' })
  expect(screen.getByRole('application', { name: /^buddha-head\. Use the arrow keys/ }).closest('[data-ready="true"]')).not.toBeNull()

  await show('GLB model')
  await tools()
  expect(onStage()).toMatchObject({ url: '/outputs/a/model.glb', format: 'glb' })
  await show('Splat scene')
  await tools()
  expect(onStage()).toMatchObject({ format: 'ply' })

  await userEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Viewer' }))
  await waitFor(() => expect(onStage()?.format).toBe('splat'))
  await userEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Home' }))
  await waitFor(() => expect(onStage()).toBeUndefined())
})

test('its files are plain links, and its facts stand beside the stage', async () => {
  serve([SCENE])
  open('/view/a')
  await tools()
  const link = (name: RegExp) => screen.getByRole('link', { name })
  expect(await screen.findByRole('link', { name: /Splat scene\s*PLY, 5.1 MB/ })).toHaveAttribute('href', '/api/download/a?format=ply')
  expect(link(/GLB model\s*GLB/)).toHaveAttribute('href', '/api/download/a?format=glb')
  expect(link(/Viewer settings\s*JSON/)).toHaveAttribute('download')
  expect(screen.getByText('60 of 67 placed')).toBeVisible()
  expect(screen.getByText('36 min 12 s')).toBeVisible()

  // The test window is low, so the rest is one step away.
  await userEvent.click(screen.getByRole('button', { name: 'Show all' }))
  const all = within(screen.getByRole('dialog', { name: 'Details' }))
  for (const fact of ['Licence', 'Photo matching', 'Kept', 'Triangles', 'Computed on']) expect(all.getByText(fact)).toBeVisible()
})

test('a long name is told in full', async () => {
  const name = 'a-toy-with-a-very-long-file-name-from-my-phone-IMG_20261227_183012'
  serve([job('a', { original_filename: `${name}.jpg` })])
  open('/view/a')
  await tools()
  await userEvent.click(screen.getByRole('button', { name: 'Show all' }))
  expect(within(screen.getByRole('dialog')).getByText(name)).toBeVisible()
})

test('a model from one photo has no switch, no training and nothing to make a GLB from', async () => {
  serve([COFFEE])
  open('/view/c')
  await tools()
  expect(onStage()).toMatchObject({ url: '/outputs/c/model.glb', format: 'glb' })
  expect(screen.queryByRole('radiogroup', { name: 'What to show' })).toBeNull()
  expect(screen.queryByRole('tablist')).toBeNull()
  expect(screen.queryByRole('button', { name: /Make the GLB/ })).toBeNull()
  expect(await screen.findByRole('link', { name: /GLB model\s*GLB, 5.1 MB/ })).toBeVisible()
  expect(screen.getByRole('button', { name: /Build again\s*The same photo/ })).toBeEnabled()
})

test('a scene that cannot be drawn says so, and can be tried again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined)
  lab.broken = true
  serve([SCENE])
  open('/view/a')
  expect(await screen.findByText('The scene could not be opened')).toBeVisible()
  // The files can still be downloaded.
  expect(screen.getByRole('link', { name: /Splat scene/ })).toBeVisible()
  lab.broken = false
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await tools()
})

test('a job from an older backend opens, and the reason why it cannot be built again is told', async () => {
  const old = job('a', { metrics: metrics({ pipeline_mode: '3dgrut', camera_method: null }) })
  delete old.options
  delete old.source_id
  delete old.cameras_from
  serve([old])
  open('/view/a')
  await tools()
  expect(screen.getByText('3DGRUT')).toBeVisible()
  expect(await screen.findByRole('button', { name: /Build again\s*The backend on your computer is an older version/ })).toBeDisabled()
})

/* The same photos again */

test('another build of the same photos is one step away', async () => {
  serve([SCENE, LAB_SCENE, job('f', { status: 'failed', source_id: 'a', has_artifact: false })])
  open('/view/a')
  await tools()
  expect(await screen.findByRole('link', { name: /^Compare\s*With Lab splats$/ })).toHaveAttribute('href', '/compare?a=a&b=b')

  await userEvent.click(screen.getByRole('button', { name: /^Build again\s*With another engine$/ }))
  expect(screen.getByRole('dialog', { name: 'Build again with another engine' })).toBeVisible()
})

test('with several builds of the same photos, it asks which one to compare', async () => {
  serve([SCENE, LAB_SCENE, job('d', { source_id: 'a', metrics: metrics({ pipeline_mode: 'brush', iterations: 7000 }) })])
  open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('button', { name: /^Compare\s*With 2 other builds$/ }))
  const dialog = within(screen.getByRole('dialog', { name: 'Compare with' }))
  expect(dialog.getByRole('link', { name: /^Lab splats, High quality/ })).toHaveAttribute('href', '/compare?a=a&b=b')
  // This one found its own cameras.
  expect(dialog.getByRole('link', { name: /^Brush, Quick.*cameras of its own/ })).toHaveAttribute('href', '/compare?a=a&b=d')
})

/* The GLB */

const makeIt = async (name: string, triangles: string) => {
  const dialog = within(screen.getByRole('dialog', { name }))
  await userEvent.click(dialog.getByRole('radio', { name: triangles }))
  await userEvent.click(dialog.getByRole('button', { name: /^Make it/ }))
  expect(screen.queryByRole('dialog')).toBeNull()
}

test('a scene without a GLB offers to make it, and shows it when it is done', async () => {
  let done = () => {}
  let scene = withoutModel(SCENE)
  const made = new Promise<void>((resolve) => (done = resolve))
  serve([], { 'GET /api/result/a': () => ({ body: resultOf(scene) }), 'GET /api/jobs': () => ({ body: { jobs: [scene] } }) })
  const plain = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url, init) => {
    if (!url.endsWith('/model')) return plain(url, init)
    await made
    scene = SCENE
    return new Response('{}')
  })
  open('/view/a')
  await tools()
  await show('GLB model')
  expect(screen.getByRole('heading', { name: 'This scene has no GLB model yet' })).toBeVisible()
  expect(onStage()).toBeUndefined()
  expect(screen.queryByRole('toolbar')).toBeNull()

  await userEvent.click(screen.getAllByRole('button', { name: /^Make the GLB model/ })[0])
  await makeIt('Make the GLB model', 'Light')
  expect(asked('POST /api/jobs/a/model')[0][1]?.body).toBe('{"detail":"light"}')
  expect(await screen.findByRole('heading', { name: 'Making the GLB model' })).toBeVisible()

  // One can look at the splats meanwhile. The model comes up when it is there.
  await show('Splat scene')
  expect(onStage()).toMatchObject({ format: 'ply' })
  await act(async () => done())
  await waitFor(() => expect(onStage()).toMatchObject({ url: '/outputs/a/model.glb?v=1', format: 'glb' }))
  expect(screen.getByRole('link', { name: /GLB model\s*GLB/ })).toBeVisible()
})

test('a model that is made again is fetched again', async () => {
  serve([SCENE], { 'POST /api/jobs/a/model': () => ({ body: {} }) })
  open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('button', { name: /^Make the GLB again/ }))
  await makeIt('Make the GLB again', 'Detailed')
  await waitFor(() => expect(onStage()).toMatchObject({ url: '/outputs/a/model.glb?v=1' }))
  await userEvent.click(screen.getByRole('button', { name: 'Show all' }))
  expect(within(screen.getByRole('dialog')).getByText('Up to 120,000')).toBeVisible()
})

test('when a GLB cannot be made, the server says why', async () => {
  const busy = 'Another GLB model is being made. Try again in a minute.'
  let calls = 0
  serve([withoutModel(SCENE)], { 'POST /api/jobs/a/model': () => (calls++ ? 'wait' : { status: 429, body: { detail: busy } }) })
  open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('button', { name: /^Make the GLB model/ }))
  await makeIt('Make the GLB model', 'Balanced')
  expect(await screen.findByRole('button', { name: /^The GLB could not be made/ })).toHaveTextContent(busy)
  await show('GLB model')
  await userEvent.click(within(screen.getByRole('region', { name: '3D view' })).getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('heading', { name: 'Making the GLB model' })).toBeVisible()
  expect(calls).toBe(2)
})

test('a tunnel that ends the connection does not end the making', async () => {
  let scene = withoutModel(SCENE)
  serve([], { 'GET /api/result/a': () => ({ body: resultOf(scene) }), 'POST /api/jobs/a/model': () => ({ status: 524, body: 'timeout' }) })
  open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('button', { name: /^Make the GLB model/ }))
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Make it' }))
  await act(() => vi.advanceTimersByTimeAsync(5100))
  expect(screen.getByText('Making the GLB model')).toBeVisible()
  scene = SCENE
  await act(() => vi.advanceTimersByTimeAsync(5100))
  expect(onStage()).toMatchObject({ format: 'glb' })
  vi.useRealTimers()
})

/* Training */

test('the training error is read with the keys, and says what lower means', async () => {
  serve([SCENE])
  open('/view/a')
  await userEvent.click(await screen.findByRole('tab', { name: 'Training' }))
  expect(screen.getByText('Lower is closer to the photos')).toBeVisible()
  expect(screen.getByText('0.0201 at step 20,000')).toBeVisible()
  const chart = screen.getByRole('slider', { name: 'Training error at each step' })
  expect(chart).toHaveAttribute('aria-valuetext', 'Step 30,000, error 0.0213')
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart).toHaveAttribute('aria-valuetext', 'Step 10,000, error 0.0500')
  fireEvent.keyDown(chart, { key: 'Home' })
  fireEvent.keyDown(chart, { key: 'ArrowLeft' })
  expect(chart).toHaveAttribute('aria-valuenow', '0')
  // The common things are where they were.
  await userEvent.click(screen.getByRole('tab', { name: 'Files and details' }))
  expect(screen.getByRole('link', { name: /Splat scene/ })).toBeVisible()
})

test('a scene without a curve and views has no tab for them', async () => {
  serve([job('a', { metrics: metrics({ pipeline_mode: 'brush' }) })], { 'GET /outputs/a/loss.json': () => ({ status: 404, body: {} }) })
  open('/view/a')
  await tools()
  await waitFor(() => expect(asked('GET /outputs/a/loss.json')).toHaveLength(1))
  expect(screen.queryByRole('tablist')).toBeNull()
  // Only 3DGRUT leaves something that viser can open.
  expect(screen.queryByRole('heading', { name: 'NVIDIA viser' })).toBeNull()
})

test('rendered views open large, one after the other', async () => {
  serve([job('a', { files: { ...FILES, renders: [1, 2, 3, 4, 5].map((n) => `/outputs/a/renders/${n}.png`) } })])
  open('/view/a')
  await userEvent.click(await screen.findByRole('tab', { name: 'Training' }))
  expect(screen.getAllByRole('button', { name: /^Rendered view / })).toHaveLength(4)
  await userEvent.click(screen.getByRole('button', { name: 'All 5' }))
  const dialog = within(screen.getByRole('dialog', { name: 'Rendered views' }))
  await userEvent.click(dialog.getByRole('button', { name: 'Previous' }))
  expect(dialog.getByRole('img')).toHaveAttribute('src', '/outputs/a/renders/5.png')
  await userEvent.click(dialog.getByRole('button', { name: 'Next' }))
  expect(dialog.getByText('1 of 5 views')).toBeVisible()
  expect(dialog.getByRole('link', { name: 'Open the picture' })).toHaveAttribute('href', '/outputs/a/renders/1.png')

  // The arrow keys work wherever the focus is.
  await userEvent.keyboard('{ArrowLeft}')
  expect(dialog.getByText('5 of 5 views')).toBeVisible()
  dialog.getByRole('button', { name: 'Close' }).focus()
  await userEvent.keyboard('{ArrowRight}{ArrowRight}')
  expect(dialog.getByText('2 of 5 views')).toBeVisible()
  // With Alt they belong to the browser.
  await userEvent.keyboard('{Alt>}{ArrowLeft}{/Alt}')
  expect(dialog.getByText('2 of 5 views')).toBeVisible()
})

/* Viser */

const VISER = { job_id: 'a', port: 8080, pid: 7, started_at: 5, status: 'running', listening: true }
const openTraining = async () => {
  open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('tab', { name: 'Training' }))
}

test('viser takes the stage when it is ready, and gives it back', async () => {
  let status: object = { status: 'idle' }
  serve([SCENE], {
    'GET /api/viser/status': () => ({ body: status }),
    'POST /api/viser/a/start': () => ({ body: (status = { ...VISER, status: 'starting', listening: false }) }),
    'POST /api/viser/stop': () => ({ body: (status = { status: 'idle' }) }),
  })
  await openTraining()
  vi.useFakeTimers()
  fireEvent.click(screen.getByRole('button', { name: 'Start viser' }))
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(screen.getByText(/The first start takes 30 to 90 seconds/)).toBeVisible()
  // The scene stays until then.
  expect(onStage()).toMatchObject({ format: 'ply' })
  status = VISER
  await act(() => vi.advanceTimersByTimeAsync(1600))
  expect(screen.getByTitle('NVIDIA viser with buddha-head')).toHaveAttribute('src', 'http://localhost:8080/?session=a&t=5000')
  expect(onStage()).toBeUndefined()
  expect(screen.getByRole('link', { name: 'Open in a new tab' })).toHaveAttribute('target', '_blank')

  fireEvent.click(screen.getAllByRole('button', { name: 'Stop viser' })[0])
  await act(() => vi.advanceTimersByTimeAsync(100))
  expect(screen.queryByTitle(/viser/)).toBeNull()
  expect(onStage()).toMatchObject({ format: 'ply' })
  vi.useRealTimers()
})

test('viser that failed says why and shows its log', async () => {
  serve([SCENE], {
    'GET /api/viser/status': () => ({ body: { ...VISER, status: 'failed', listening: false, error: 'viser process exited with code 1' } }),
    'GET /api/viser/log': () => ({ body: { log: 'CUDA out of memory' } }),
  })
  await openTraining()
  expect(await screen.findByText('viser process exited with code 1')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  await userEvent.click(screen.getByRole('button', { name: 'Show the log' }))
  expect(await screen.findByText('CUDA out of memory')).toBeVisible()
  // Spoken as it comes, a log would never end.
  expect(screen.getByRole('log', { name: 'Log of viser' })).toHaveAttribute('aria-live', 'off')
})

test('the log of viser is not asked for in a hidden tab', async () => {
  serve([SCENE], {
    'GET /api/viser/status': () => ({ body: { ...VISER, status: 'starting', listening: false } }),
    'GET /api/viser/log': () => ({ body: { log: 'Loading' } }),
  })
  await openTraining()
  const button = await screen.findByRole('button', { name: 'Show the log' })
  vi.useFakeTimers()
  fireEvent.click(button)
  const asks = () => asked('GET /api/viser/log').length
  await act(() => vi.advanceTimersByTimeAsync(4100))
  const before = asks()
  expect(before).toBeGreaterThan(1)
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await act(() => vi.advanceTimersByTimeAsync(10_000))
  expect(asks()).toBe(before)
  hidden.mockReturnValue(false)
  await act(() => vi.advanceTimersByTimeAsync(2100))
  expect(asks()).toBeGreaterThan(before)
})

test('viser that shows another scene is not taken for this one', async () => {
  serve([SCENE, LAB_SCENE], { 'GET /api/viser/status': () => ({ body: { ...VISER, job_id: 'b' } }) })
  await openTraining()
  expect(await screen.findByText(/It shows buddha-head, Lab splats, High quality now\. Starting it here\s+stops that one\./)).toBeVisible()
  expect(screen.queryByRole('radio', { name: 'Viser' })).toBeNull()
  expect(screen.getByRole('button', { name: 'Start viser' })).toBeEnabled()
})

test('without 3DGRUT there is no viser', async () => {
  const trainers = [engine('3dgut', { available: false, reason: 'Not installed.' }), engine('brush')]
  serve([SCENE], {}, { ...HEALTH, engines: { ...HEALTH.engines!, trainers } })
  await openTraining()
  expect(await screen.findByText(/a part of 3DGRUT, which this computer does not have\. Not installed\./)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Start viser' })).toBeNull()
})

test('a page that must not show viser inside itself opens it in a new tab', async () => {
  // As on an isolated page in a browser without frames that have no credentials.
  vi.stubGlobal('crossOriginIsolated', true)
  serve([SCENE], { 'GET /api/viser/status': () => ({ body: VISER }) })
  await openTraining()
  await userEvent.click(await screen.findByRole('radio', { name: 'Viser' }))
  expect(screen.queryByTitle(/viser/)).toBeNull()
  expect(screen.getByRole('link', { name: 'Open viser' })).toHaveAttribute('href', 'http://localhost:8080/?session=a&t=5000')
})

/* No scene */

test('a job that is not finished leads to its progress, and opens by itself when it is ready', async () => {
  let scene = job('a', { status: 'training', files: {}, has_artifact: false })
  serve([], { 'GET /api/result/a': () => ({ body: resultOf(scene) }) })
  open('/view/a')
  expect(await screen.findByRole('heading', { name: 'This scene is being built' })).toBeVisible()
  expect(screen.getByText(/^Step 3 of 3, build in 3D\./)).toBeVisible()
  expect(screen.getByRole('link', { name: 'See the progress' })).toHaveAttribute('href', '/processing/a')
  scene = SCENE
  await waitFor(() => expect(onStage()).toBeDefined(), { timeout: 6000 })
}, 10_000)

test('a failed job says why, and can be built again or deleted', async () => {
  serve([job('a', { status: 'failed', files: {}, has_artifact: false, error: 'COLMAP could not place enough photos.' })])
  open('/view/a')
  expect(await screen.findByRole('alert')).toHaveTextContent('This build failedCOLMAP could not place enough photos.')
  expect(await screen.findByRole('button', { name: 'Build again' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Delete' })).toBeEnabled()
  expect(screen.getByRole('link', { name: 'See what happened' })).toHaveAttribute('href', '/processing/a')
})

test('a finished scene can be deleted beside the stage, which leads back to the library', async () => {
  const jobs = [SCENE, COFFEE]
  serve(jobs, {
    'DELETE /api/jobs/a': () => {
      jobs.shift()
      return { body: { deleted: true, job_id: 'a' } }
    },
  })
  const router = open('/view/a')
  await tools()
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  const question = screen.getByRole('alertdialog', { name: 'Delete buddha-head?' })
  expect(asked('DELETE /api/jobs/a')).toHaveLength(0)
  await userEvent.click(within(question).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(router.state.location.pathname).toBe('/jobs'))
  expect(asked('DELETE /api/jobs/a')).toHaveLength(1)
})

test('somebody who only has the link cannot delete the scene', async () => {
  serve([SCENE], {}, VISITOR)
  open('/view/a')
  await tools()
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
})

test('a job whose files are gone says so', async () => {
  serve([job('a', { files: {} })])
  open('/view/a')
  expect(await screen.findByRole('heading', { name: 'This job has no 3D file' })).toBeVisible()
  expect(screen.queryByRole('link', { name: 'See what happened' })).toBeNull()
})

test('an unknown scene is explained', async () => {
  serve([])
  open('/view/gone')
  expect(await screen.findByRole('heading', { name: 'This scene does not exist' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'See all scenes' })).toHaveAttribute('href', '/jobs')
})

test('a scene that could not be loaded can be asked for again', async () => {
  let broken = true
  serve([], { 'GET /api/result/a': () => (broken ? { status: 500, body: { detail: 'The disk is full.' } } : { body: resultOf(SCENE) }) })
  open('/view/a')
  expect(await screen.findByText('The disk is full.')).toBeVisible()
  broken = false
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  await tools()
})

test.each(['cut', { status: 404, body: 'Not found' }] as Reply[])('without a computer the page asks for one', async (answer) => {
  serve([], { 'GET /api/result/a': () => answer }, null)
  open('/view/a')
  expect(await screen.findByText(/^This scene is on the computer that built it\. It opens here when that computer is connected/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Back to the scenes' })).toHaveAttribute('href', '/jobs')
  expect(screen.getByRole('link', { name: 'Explore the demo scene' })).toHaveAttribute('href', '/demo')
})

test('somebody with the link sees the scene without a key, but none of the actions', async () => {
  serve([], { 'GET /api/result/a': () => ({ body: { ...resultOf(SCENE), source_id: null } }), 'GET /api/jobs': () => ({ status: 401, body: {} }) }, VISITOR)
  open('/view/a')
  await tools()
  await screen.findAllByText('Locked')
  expect(screen.getByRole('link', { name: /Splat scene\s*PLY/ })).toBeVisible()
  expect(screen.queryByRole('button', { name: /Build again|Make the GLB/ })).toBeNull()
  // There is no list for them to go back to.
  expect(screen.queryByRole('link', { name: 'Back to the scenes' })).toBeNull()
  await userEvent.click(await screen.findByRole('tab', { name: 'Training' }))
  expect(screen.queryByRole('heading', { name: 'NVIDIA viser' })).toBeNull()
  expect(asked('GET /api/viser/status')).toHaveLength(0)
})

test('a server that keeps its scenes private asks for the key, and then opens the scene', async () => {
  const hasKey = (init?: RequestInit) => (init?.headers as Record<string, string>)?.Authorization === 'Bearer secret'
  serve([], {
    'GET /health': (init) => ({ body: hasKey(init) ? HEALTH : VISITOR }),
    'GET /api/result/a': (init) => (hasKey(init) ? { body: resultOf(SCENE) } : { status: 401, body: { detail: 'This server needs an access key.' } }),
    'GET /api/jobs': () => ({ body: { jobs: [SCENE] } }),
  })
  open('/view/a')
  await userEvent.type(await screen.findByLabelText('Access key'), 'secret')
  await userEvent.click(screen.getByRole('button', { name: 'Unlock' }))
  await tools()
  expect(await screen.findByRole('button', { name: /^Build again/ })).toBeEnabled()
})

/* The demo, and files from this device */

const splat = (name: string, bytes = 64) => new File([new Uint8Array(bytes)], name)
const choose = (file: File) => userEvent.upload(screen.getByLabelText('Choose a 3D file'), file, { applyAccept: false })

test('the demo turns by itself, and says what it is', async () => {
  serve([], {}, null)
  open('/demo')
  await tools()
  expect(screen.getByRole('heading', { level: 1, name: 'Demo scene' })).toBeVisible()
  expect(onStage()).toMatchObject({ url: '/demo-scene/pagoda-detailed.splat', format: 'splat', manifestUrl: '/demo-scene/scene_manifest.json' })
  await waitFor(() => expect(onStage()).toMatchObject({ turning: true }))
  expect(screen.getByText(/generated by code for this project, not trained from photos/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'Apache-2.0' })).toBeVisible()
  expect(screen.getByRole('link', { name: /^Many photos/ })).toHaveAttribute('href', '/upload')
  expect(screen.getByRole('link', { name: /^One photo/ })).toHaveAttribute('href', '/upload?mode=one')
})

test('a file chosen on another page opens here, and the way back leads to the demo', async () => {
  serve([], {}, null)
  handOverFile(splat('garden.splat'))
  open('/demo')
  expect(await screen.findByRole('heading', { level: 1, name: 'garden.splat' })).toBeVisible()
  await waitFor(() => expect(onStage()).toMatchObject({ url: 'blob:file-1', format: 'splat', turning: false }))
  expect(screen.getByText('It stays on this device. Nothing is uploaded.')).toBeVisible()
  expect(screen.getByText('64 B')).toBeVisible()
  expect(screen.getByText('Press Up until it stands')).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Back to the demo' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Demo scene' })).toBeVisible()
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file-1')
})

test('files can be opened one after the other, and the Viewer in the navigation is the demo again', async () => {
  serve([], {}, null)
  open('/demo')
  await tools()
  await choose(splat('one.splat'))
  await choose(splat('two.SPLAT'))
  expect(await screen.findByRole('heading', { level: 1, name: 'two.SPLAT' })).toBeVisible()
  await waitFor(() => expect(onStage()).toMatchObject({ url: 'blob:file-2' }))
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:file-1')
  await userEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Viewer' }))
  expect(await screen.findByRole('heading', { level: 1, name: 'Demo scene' })).toBeVisible()
})

test('a file that cannot be opened is explained, and the scene before it stays', async () => {
  serve([], {}, null)
  open('/demo')
  await tools()
  await choose(new File(['x'], 'holiday.mov'))
  expect(await screen.findByRole('alert')).toHaveTextContent('holiday.mov is not a PLY, SPLAT, KSPLAT or GLB file.')
  expect(onStage()).toMatchObject({ url: '/demo-scene/pagoda-detailed.splat' })
  await choose(new File(['ply\nelement vertex 3\nproperty float x\nend_header\n'], 'points.ply'))
  await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('points.ply: This PLY file holds points or a mesh, not Gaussian splats.'))
  await choose(splat('good.splat'))
  await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
})

test('a file can be dropped anywhere', async () => {
  serve([], {}, null)
  open('/demo')
  await tools()
  const file = splat('dropped.splat')
  const dataTransfer = { files: [file], items: [{ kind: 'file', type: '', getAsFile: () => file }], types: ['Files'] }
  fireEvent.dragEnter(document.body, { dataTransfer })
  const cover = await screen.findByText('Drop a 3D file here')
  await waitFor(() => expect(cover.closest('.fixed')).not.toHaveClass('hidden'))
  fireEvent.drop(cover, { dataTransfer })
  expect(await screen.findByRole('heading', { level: 1, name: 'dropped.splat' })).toBeVisible()
})

test('damaged files are found before the library waits for them', async () => {
  const problem = async (file: File) => {
    const opened = await openFile(file)
    return 'problem' in opened ? opened.problem : null
  }
  const glb = (size: number, told: number) => {
    const view = new DataView(new ArrayBuffer(size))
    view.setUint32(0, 0x46546c67, true)
    view.setUint32(8, told, true)
    return new File([view], 'a.glb')
  }
  expect(await problem(glb(40, 40))).toBeNull()
  expect(await problem(glb(40, 400))).toMatch(/ends too early/)
  expect(await problem(new File(['hello, this is text'], 'a.glb'))).toBe('a.glb: This is not a valid GLB file.')
  expect(await problem(new File([], 'a.ply'))).toBe('a.ply: This file is empty.')
  expect(await problem(splat('a.splat', 33))).toMatch(/not a valid SPLAT file/)
  expect(await problem(splat('a.ksplat', 9000))).toBe('a.ksplat: This is not a valid KSPLAT file.')
  // One section with 10 splats of 24 bytes in 2 buckets of 12.
  const ksplat = (size: number) => {
    const view = new DataView(new ArrayBuffer(size))
    view.setUint8(1, 1)
    view.setUint32(4, 1, true)
    view.setUint16(20, 1, true)
    view.setUint32(4096 + 4, 10, true)
    view.setUint32(4096 + 12, 2, true)
    view.setUint16(4096 + 20, 12, true)
    return new File([view], 'a.ksplat')
  }
  expect(await problem(ksplat(4096 + 1024 + 264))).toBeNull()
  expect(await problem(ksplat(4096 + 1024 + 263))).toMatch(/ends too early/)
  expect(await openFile(splat('a.splat', 96))).toMatchObject({ format: 'splat', size: 96, splats: 3 })
})

/* The scale of the chart */

test('the numbers beside the chart are round, start at zero and reach the highest value', () => {
  expect(ticksUpTo(0.2)).toHaveLength(5)
  for (const highest of [0.00031, 0.02, 0.0999, 0.19999999999999998, 0.2, 0.31, 1, 7.3, 120]) {
    const ticks = ticksUpTo(highest)
    const words = ticks.map((tick) => tick.toFixed(digitsOf(ticks[1])))
    expect(ticks[0]).toBe(0)
    expect(ticks[ticks.length - 1]).toBeGreaterThanOrEqual(highest - 1e-9)
    expect(ticks.length).toBeLessThanOrEqual(5)
    expect(new Set(words).size).toBe(ticks.length)
  }
  expect(ticksUpTo(0)).toHaveLength(5)
})

test('points that cannot be drawn are left out', () => {
  const points = [{ step: 500, loss: 0.1 }, { step: 0, loss: 0.2 }, { step: 900, loss: NaN }, null]
  expect(pointsOf({ schema_version: 1, metric: 'loss', points } as never)).toEqual([points[1], points[0]])
  expect(pointsOf(null)).toEqual([])
})
