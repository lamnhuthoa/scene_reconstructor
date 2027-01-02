import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { comparisonRows } from '../components/compare/rows'
import { drawnOf, frameOf, hasBothKinds, namesOf, photoSets } from '../components/compare/sides'
import type { SceneStage, SceneStageOptions } from '../components/stage/useSceneStage'
import { EngineOption, HealthResponse, JobMetrics, JobOptions, JobResult, JobSummary, LossCurve } from '../types'

/** What the stages were asked to draw, by their address. */
const drawn = vi.hoisted(() => ({
  options: new Map<string, SceneStageOptions>(),
  starts: [] as string[],
  use: vi.fn<(tool: string, url: string) => void>(),
  broken: new Set<string>(),
}))

// There is no WebGL here, so the stage only says what it would draw.
vi.mock('../components/stage/useSceneStage', async (original) => {
  const real = await original<typeof import('../components/stage/useSceneStage')>()
  const { useEffect, useRef, useState } = await import('react')
  return {
    ...real,
    useSceneStage: (options: SceneStageOptions): SceneStage => {
      const { url } = options
      const [turning, setTurning] = useState(false)
      const [box, setBox] = useState(false)
      const [ring, setRing] = useState(true)
      const [backdrop, setBackdrop] = useState(0)
      const parts = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)]
      const phase = drawn.broken.has(url) ? 'error' : 'ready'
      useEffect(() => {
        drawn.starts.push(url)
        setBox(false)
      }, [url])
      drawn.options.set(url, options)
      const use = (tool: string, act?: () => void) => () => {
        drawn.use(tool, url)
        act?.()
      }
      return {
        phase, progress: 100, error: 'The file could not be read.', retry: use('retry'), note: '', light: undefined, model: null, setLook: () => undefined, picture: () => null, uvLines: () => null, exporter: () => Promise.reject(new Error()),
        onKeyDown: () => undefined, root: parts[0], host: parts[1], dial: parts[2],
        ready: phase === 'ready', turning, up: 'auto', box, ring, backdrop: real.BACKDROPS[backdrop % 4], fullscreen: false, canFullscreen: true,
        toggleTurning: use('turn', () => setTurning(!turning)),
        reset: use('reset'),
        nextUp: use('up'),
        toggleBox: use('box', () => setBox(!box)),
        toggleRing: use('ring', () => setRing(!ring)),
        nextBackdrop: use('backdrop', () => setBackdrop(backdrop + 1)),
        toggleFullscreen: use('full'),
      }
    },
  }
})

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({
  id, available: true, reason: null, name: id, license: 'MIT', homepage: `https://example.com/${id}`, non_commercial: false, custom: false, ...more,
})
const HEALTH: HealthResponse = {
  status: 'healthy', inference_ready: true, device: 'cuda:0', pipeline: '3dgrut', access: 'granted', cutout: true,
  engines: {
    trainers: [engine('3dgut', { license: 'Apache-2.0' }), engine('brush'), engine('my_splats', { name: 'Lab splats', custom: true, license: 'CC BY-NC 4.0', non_commercial: true })],
    camera_methods: [engine('sift'), engine('aliked_lightglue')],
    object_engines: [engine('triposr')],
  },
}
const metrics = (more: Partial<JobMetrics> = {}): JobMetrics => ({
  input_count: 67, registered_views: 67, processing_time_s: 2172, iterations: 30000, artifact_format: 'gaussian_ply', pipeline_mode: '3dgut', camera_method: 'sift', device: 'cuda:0', ...more,
})
const OPTIONS: JobOptions = { engine: '3dgut', camera_method: 'sift', iterations: 30000, cutout: false, detail: 'balanced', photo_angle: 'level', one_photo: false }
const files = (id: string) => ({
  gaussian_ply: `/outputs/${id}/artifacts/scene.ply`,
  mesh_glb: `/outputs/${id}/artifacts/model.glb`,
  scene_manifest: `/outputs/${id}/artifacts/scene_manifest.json`,
})
const job = (id: string, more: Partial<JobSummary> = {}): JobSummary => ({
  job_id: id, status: 'ready', created_at: '2026-12-26T08:00:00Z', original_filename: 'buddha-head.jpg', input_count: 67, files: files(id), metrics: metrics(),
  error: null, thumbnail: `/outputs/${id}/thumbnail.webp`, ply_bytes: 5396436, has_artifact: true, options: OPTIONS, source_id: id, cameras_from: null, ...more,
})
const SCENE = job('scene')
const LAB = job('lab', {
  created_at: '2026-12-27T08:00:00Z',
  metrics: metrics({ pipeline_mode: 'my_splats', registered_views: 60, processing_time_s: 1322 }),
  options: { ...OPTIONS, engine: 'my_splats' },
  ply_bytes: 4812034,
  source_id: 'scene',
  cameras_from: 'scene',
})
const APART = job('apart', {
  created_at: '2026-12-27T09:00:00Z',
  metrics: metrics({ pipeline_mode: 'brush', camera_method: 'aliked_lightglue' }),
  options: { ...OPTIONS, engine: 'brush', camera_method: 'aliked_lightglue', cutout: true },
  source_id: 'scene',
})
const COFFEE = job('coffee', {
  original_filename: 'coffee.jpg',
  input_count: 1,
  files: { mesh_glb: '/outputs/coffee/artifacts/model.glb' },
  metrics: metrics({ input_count: 1, registered_views: null, iterations: null, camera_method: null, artifact_format: 'glb', pipeline_mode: 'triposr', processing_time_s: 52 }),
  options: { ...OPTIONS, engine: 'triposr', one_photo: true },
  ply_bytes: 2411724,
})
const RUNNING = job('running', {
  status: 'training',
  original_filename: 'castle.jpg',
  input_count: 48,
  files: {},
  metrics: metrics({ input_count: 48, registered_views: null, processing_time_s: null }),
  ply_bytes: null,
  has_artifact: false,
})
const FAILED = job('failed', { ...RUNNING, job_id: 'failed', status: 'failed', source_id: 'failed', original_filename: 'cat.jpg', error: 'COLMAP could not place enough photos.' })

/** As `/api/result` gives it, which lacks some fields of the list. */
const result = ({ job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from }: JobSummary): JobResult => ({
  job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from,
})
/** A backend from before jobs told their options. */
const old = <T extends JobSummary | JobResult>(newer: T): T => {
  const copy = { ...newer }
  delete copy.options
  delete copy.source_id
  delete copy.cameras_from
  return copy
}

type Reply = { status?: number; body: unknown }
let jobs: JobSummary[]
let replies: Record<string, Reply>
const fetchMock = vi.fn(async (url: string) => {
  const path = url.replace(/\?.*/, '')
  const id = path.match(/^\/api\/result\/(.+)$/)?.[1]
  const listed = jobs.find(({ job_id }) => job_id === id)
  const { status = 200, body } = replies[path]
    ?? (path === '/health' ? { body: HEALTH } : path === '/api/jobs' ? { body: { jobs } } : listed ? { body: result(listed) } : { status: 404, body: { detail: 'Job not found' } })
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
})

beforeEach(() => {
  jobs = [LAB, SCENE, COFFEE]
  replies = {}
  drawn.options.clear()
  drawn.starts.length = 0
  drawn.broken.clear()
  drawn.use.mockClear()
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

function Address() {
  const { pathname, search } = useLocation()
  return <output data-testid="address">{pathname + search}</output>
}
const address = () => screen.getByTestId('address').textContent

function open(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Address />
    </MemoryRouter>,
  )
}

/** The window of these tests is 1024 px wide. This makes it narrower. */
function narrow() {
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (query) => ({ matches: query.includes('min-width: 640px'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }) as unknown as MediaQueryList,
  )
}

const row = (name: string | RegExp) => screen.getByRole('rowheader', { name }).closest('tr') as HTMLElement
const cells = (name: string | RegExp) => within(row(name)).getAllByRole('cell').map((cell) => cell.textContent)
const PLY = (id: string) => `/outputs/${id}/artifacts/scene.ply`
const GLB = (id: string) => `/outputs/${id}/artifacts/model.glb`

test('two scenes of the same photos stand side by side with one camera and one toolbar', async () => {
  open('/compare?a=scene&b=lab')
  expect(await screen.findByRole('application', { name: /^Scene A, buddha-head, 3DGUT, High quality/ })).toBeInTheDocument()
  expect(screen.getByRole('application', { name: /^Scene B, buddha-head, Lab splats, High quality/ })).toBeInTheDocument()
  expect(await screen.findAllByRole('toolbar')).toHaveLength(1)
  expect(screen.getByText('Same camera positions, so both show exactly the same view.')).toBeVisible()

  const [a, b] = [drawn.options.get(PLY('scene')), drawn.options.get(PLY('lab'))]
  expect(a?.link).toBe(b?.link)
  expect(a?.link?.sameFrame).toBe(true)
  expect(a).toMatchObject({ format: 'ply', manifestUrl: '/outputs/scene/artifacts/scene_manifest.json', snapshotKey: 'scene' })

  await userEvent.click(screen.getByRole('button', { name: 'Reset the view' }))
  expect(drawn.use.mock.calls).toEqual([['reset', PLY('scene')], ['reset', PLY('lab')]])
  // Only the leading one turns, the other follows its camera.
  await userEvent.click(screen.getByRole('button', { name: 'Turn by itself' }))
  expect(drawn.use.mock.calls.filter(([tool]) => tool === 'turn')).toHaveLength(1)
  expect(screen.getByRole('button', { name: 'Turn by itself' })).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('button', { name: 'Full screen' })).not.toBeInTheDocument()
})

test('the table says what differs, and names no winner', async () => {
  open('/compare?a=scene&b=lab')
  await screen.findByRole('table', { name: 'Both scenes in numbers' })
  const [a, b] = screen.getAllByRole('columnheader')
  expect(a).toHaveTextContent('A3DGUT')
  expect(b).toHaveTextContent('BLab splatsYours')
  expect(cells('Licence, different')).toEqual(['Apache-2.0', 'CC BY-NC 4.0, non-commercial only'])
  expect(within(row(/^Licence/)).getByRole('link', { name: 'Apache-2.0' })).toHaveAttribute('href', 'https://example.com/3dgut')
  expect(cells('Quality')).toEqual(['High quality, 30,000 steps', 'High quality, 30,000 steps'])
  expect(cells('Time taken, different')).toEqual(['36 min 12 s', '22 min 2 s'])
  await waitFor(() => expect(cells('Splat file, different')).toEqual(['5.1 MB', '4.6 MB']))
  expect(cells('Triangles')).toEqual(['Up to 50,000', 'Up to 50,000'])
  expect(cells('Photos, different')).toEqual(['67, all placed', '60 of 67 placed'])
  expect(cells('Cameras')).toEqual(['Shared, found here', 'Shared, reused'])
  // Settings that are the same, and what neither build has, are left out.
  for (const name of [/^Kept/, /^Photo matching/, /^Training error/]) expect(screen.queryByRole('rowheader', { name })).not.toBeInTheDocument()
  expect(screen.queryByText(/winner|better|best|faster/i)).not.toBeInTheDocument()
})

test('swapping exchanges the sides without loading a scene again', async () => {
  open('/compare?a=scene&b=lab')
  await screen.findByRole('table')
  await userEvent.click(screen.getByRole('button', { name: 'Swap' }))
  expect(address()).toBe('/compare?a=lab&b=scene')
  const [a, b] = screen.getAllByRole('application')
  expect(a).toHaveAccessibleName(/^Scene A, buddha-head, Lab splats/)
  expect(b).toHaveAccessibleName(/^Scene B, buddha-head, 3DGUT/)
  expect(drawn.starts.sort()).toEqual([PLY('lab'), PLY('scene')])
  expect(cells(/^Time taken/)).toEqual(['22 min 2 s', '36 min 12 s'])
})

test('scenes with cameras of their own are framed on their own, and the page says so', async () => {
  jobs = [APART, SCENE]
  open('/compare?a=scene&b=apart')
  expect(await screen.findByText('Their cameras were found separately, so each is framed on its own.')).toBeVisible()
  expect(drawn.options.get(PLY('apart'))?.link?.sameFrame).toBe(false)
  expect(cells('Cameras')).toEqual(['Found separately', 'Found separately'])
  // Now that they differ, these settings matter.
  expect(cells('Photo matching, different')).toEqual(['Standard', 'Difficult photos'])
  expect(cells('Kept, different')).toEqual(['Whole scene', 'Only the object'])
})

test('GLB models can be compared instead of the splats', async () => {
  open('/compare?a=scene&b=lab')
  await userEvent.click(await screen.findByRole('radio', { name: 'GLB models' }))
  expect(drawn.options.get(GLB('scene'))).toMatchObject({ format: 'glb', manifestUrl: null, snapshotKey: null })
  expect(drawn.options.get(GLB('lab'))?.link?.sameFrame).toBe(false)
  expect(screen.getByText(/^GLB models have no common position, so each/)).toBeVisible()
})

test('a splat scene can stand beside a model from one photo', async () => {
  open('/compare?a=scene&b=coffee')
  await screen.findByRole('table')
  expect(drawn.options.get(PLY('scene'))?.format).toBe('ply')
  expect(drawn.options.get(GLB('coffee'))).toMatchObject({ format: 'glb', snapshotKey: 'coffee' })
  expect(screen.getByText(/^Made from different photos, so each/)).toBeVisible()
  expect(cells('Quality, different')).toEqual(['High quality, 30,000 steps', 'No training'])
  await waitFor(() => expect(cells('Splat file, different')).toEqual(['5.1 MB', 'None']))
  expect(cells('Cameras, different')).toEqual(['Found for this scene', 'None'])
})

test('two models from one photo have no choice between splats and GLB', async () => {
  jobs = [COFFEE, { ...COFFEE, job_id: 'cup', original_filename: 'cup.jpg', source_id: 'cup' }]
  open('/compare?a=coffee&b=cup')
  await screen.findByRole('table')
  expect(screen.queryByRole('radio', { name: 'GLB models' })).not.toBeInTheDocument()
  await waitFor(() => expect(cells('GLB file')).toEqual(['2.3 MB', '2.3 MB']))
  for (const name of [/^Quality/, /^Splat file/, /^Cameras/]) expect(screen.queryByRole('rowheader', { name })).not.toBeInTheDocument()
})

test('the training error is listed when both builds kept it, with the scale it belongs to', async () => {
  const curve = (last: number): LossCurve => ({ schema_version: 1, metric: 'training_loss', points: [{ step: 0, loss: 0.2 }, { step: 30000, loss: last }] })
  jobs = [LAB, SCENE].map((one) => ({ ...one, files: { ...one.files, loss_curve: `/outputs/${one.job_id}/artifacts/loss_curve.json` } }))
  replies['/outputs/scene/artifacts/loss_curve.json'] = { body: curve(0.0163) }
  replies['/outputs/lab/artifacts/loss_curve.json'] = { body: curve(0.0267) }
  open('/compare?a=scene&b=lab')
  await waitFor(() => expect(cells('Training error, own scale, different')).toEqual(['0.0163', '0.0267']))
})

test('a curve that cannot be read does not disturb the page', async () => {
  jobs = [LAB, SCENE].map((one) => ({ ...one, files: { ...one.files, loss_curve: `/outputs/${one.job_id}/artifacts/loss_curve.json` } }))
  replies['/outputs/lab/artifacts/loss_curve.json'] = { body: '<html>' }
  replies['/outputs/scene/artifacts/loss_curve.json'] = { status: 500, body: null }
  open('/compare?a=scene&b=lab')
  await waitFor(() => expect(cells(/^Training error/)).toEqual(['Not known', 'Not known']))
})

test('another scene is chosen from a list with the same photos first', async () => {
  jobs = [COFFEE, APART, LAB, SCENE, RUNNING, FAILED]
  open('/compare?a=scene&b=lab')
  await userEvent.click((await screen.findAllByRole('button', { name: 'Choose another' }))[1])
  const dialog = screen.getByRole('dialog', { name: 'Choose scene B' })
  expect(within(dialog).getAllByRole('heading', { level: 3 }).map((heading) => heading.textContent)).toEqual(['The same photos', 'Other photos'])
  // What stands there already cannot be chosen, and unfinished builds are not offered.
  expect(within(dialog).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/compare?a=scene&b=apart', '/compare?a=scene&b=coffee'])
  expect(within(dialog).getByText(/^On side A now/)).toBeVisible()
  expect(within(dialog).getByText(/^On side B now/)).toBeVisible()

  await userEvent.click(within(dialog).getByRole('link', { name: /Brush, High quality/ }))
  expect(address()).toBe('/compare?a=scene&b=apart')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(await screen.findByRole('application', { name: /^Scene B, buddha-head, Brush/ })).toBeInTheDocument()
  // Its partner was not loaded again.
  expect(drawn.starts.filter((url) => url === PLY('scene'))).toHaveLength(1)
})

test('a long list of scenes can be searched by name and engine', async () => {
  jobs = [SCENE, LAB, ...Array.from({ length: 9 }, (_, i) => job(`other${i}`, { original_filename: `garden-${i}.jpg` }))]
  open('/compare?a=scene&b=lab')
  await userEvent.click((await screen.findAllByRole('button', { name: 'Choose another' }))[0])
  const search = screen.getByRole('searchbox', { name: 'Search by name or engine' })
  await userEvent.type(search, 'garden-3')
  expect(within(screen.getByRole('dialog')).getAllByRole('link')).toHaveLength(1)
  expect(within(screen.getByRole('dialog')).getByRole('link')).toHaveAttribute('href', '/compare?a=other3&b=lab')
  await userEvent.clear(search)
  await userEvent.type(search, 'nothing')
  expect(screen.getByRole('heading', { name: 'No scene has that name' })).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Show all scenes' }))
  expect(within(screen.getByRole('dialog')).getAllByRole('link').length).toBeGreaterThan(5)
})

test('both scenes can be opened', async () => {
  open('/compare?a=scene&b=lab')
  const links = await screen.findAllByRole('link', { name: 'Open scene' })
  expect(links.map((link) => link.getAttribute('href'))).toEqual(['/view/scene', '/view/lab'])
})

test('without scenes in the address, photos with several finished scenes are offered first', async () => {
  jobs = [COFFEE, RUNNING, LAB, SCENE]
  open('/compare')
  const panel = await screen.findByRole('region', { name: 'Choose photos to compare' })
  const [first, second] = within(panel).getAllByRole('link')
  expect(first).toHaveTextContent('buddha-head2 scenes3DGUT and Lab splats')
  expect(first).toHaveAttribute('href', '/compare?a=scene&b=lab')
  expect(second).toHaveTextContent('coffee1 sceneOnly TripoSR so far')
  expect(second).toHaveAttribute('href', '/compare?a=coffee')
  expect(within(panel).getByRole('link', { name: 'Build a new scene' })).toHaveAttribute('href', '/upload')

  await userEvent.click(screen.getAllByRole('button', { name: 'Choose a scene' })[0])
  expect(within(screen.getByRole('dialog', { name: 'Choose scene A' })).getAllByRole('link')).toHaveLength(3)
})

test('photos that have no room in the row are in a list', async () => {
  jobs = Array.from({ length: 8 }, (_, i) => job(`one${i}`, { original_filename: `garden-${i}.jpg` }))
  open('/compare')
  await userEvent.click(await screen.findByRole('button', { name: 'All 8' }))
  expect(within(screen.getByRole('dialog', { name: 'Choose photos to compare' })).getAllByRole('link')).toHaveLength(8)
})

test('without any finished scene the page leads to a build', async () => {
  jobs = [RUNNING]
  open('/compare')
  expect(await screen.findByRole('heading', { name: 'There is nothing to compare yet' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Build a scene' })).toHaveAttribute('href', '/upload')
})

test('the list of scenes can fail and be asked for again', async () => {
  replies['/api/jobs'] = { status: 500, body: { detail: 'The disk is full.' } }
  open('/compare')
  expect(await screen.findByText('The disk is full.')).toBeVisible()
  delete replies['/api/jobs']
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('region', { name: 'Choose photos to compare' })).toBeVisible()
})

test('one scene alone offers another engine for its photos, and any other scene', async () => {
  jobs = [SCENE, COFFEE]
  open('/compare?a=scene')
  expect(await screen.findByRole('heading', { name: 'There is no second scene yet' })).toBeVisible()
  expect(within(screen.getByRole('region', { name: 'Your other scenes' })).getAllByRole('link')[0]).toHaveAttribute('href', '/compare?a=scene&b=coffee')
  await userEvent.click(screen.getByRole('button', { name: 'Build again with another engine' }))
  expect(screen.getByRole('dialog', { name: 'Build again with another engine' })).toBeVisible()
})

test('one scene with others of the same photos shows those first', async () => {
  open('/compare?b=scene')
  const panel = await screen.findByRole('region', { name: 'More scenes of buddha-head' })
  expect(await screen.findByRole('application', { name: /^Scene A/ })).toBeInTheDocument()
  const [same] = within(panel).getAllByRole('link')
  expect(same).toHaveTextContent('Lab splats, High quality')
  expect(same).toHaveAttribute('href', '/compare?a=scene&b=lab')
  expect(within(panel).getByRole('button', { name: 'Build these photos with another engine' })).toBeEnabled()
})

test('the same scene twice is explained and drawn once', async () => {
  open('/compare?a=scene&b=scene')
  expect(await screen.findByRole('heading', { name: 'This is the same scene' })).toBeVisible()
  await waitFor(() => expect(screen.getAllByRole('application')).toHaveLength(1))
  await userEvent.click(screen.getByRole('button', { name: 'Choose another scene' }))
  expect(screen.getByRole('dialog', { name: 'Choose scene B' })).toBeVisible()
})

test('an unknown scene is explained, and the other side still works', async () => {
  open('/compare?a=gone&b=scene')
  expect(await screen.findByRole('alert')).toHaveTextContent('This scene does not exist')
  expect(await screen.findByRole('toolbar')).toBeInTheDocument()
  expect(await screen.findByRole('button', { name: 'Full screen' })).toBeEnabled()
  // Partners for the scene that is there keep it on its side.
  const panel = await screen.findByRole('region', { name: 'More scenes of buddha-head' })
  expect(within(panel).getAllByRole('link')[0]).toHaveAttribute('href', '/compare?a=lab&b=scene')
})

test('two unknown scenes lead back to the choice', async () => {
  open('/compare?a=gone&b=lost')
  expect(await screen.findByRole('heading', { name: 'Neither scene can be opened' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Choose other photos' })).toHaveAttribute('href', '/compare')
})

test('a problem of the server is told in its own words and can be tried again', async () => {
  replies['/api/result/lab'] = { status: 500, body: { detail: 'The disk is full.' } }
  open('/compare?a=scene&b=lab')
  expect(await screen.findByText('The disk is full.')).toBeVisible()
  delete replies['/api/result/lab']
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByRole('application', { name: /^Scene B/ })).toBeInTheDocument()
})

test('a file that cannot be drawn leaves the tools to the other scene', async () => {
  drawn.broken.add(PLY('lab'))
  open('/compare?a=scene&b=lab')
  expect(await screen.findByText('The file could not be read.')).toBeVisible()
  await userEvent.click(await screen.findByRole('button', { name: 'Reset the view' }))
  expect(drawn.use.mock.calls).toEqual([['reset', PLY('scene')]])
})

test('a running build stands there until it is ready', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  jobs = [RUNNING, SCENE]
  open('/compare?a=scene&b=running')
  expect(await screen.findByRole('heading', { name: 'Not finished yet' })).toBeVisible()
  expect(screen.getByText(/Step 3 of 3, build in 3D\. It appears here when it is ready\./)).toBeVisible()
  expect(screen.getAllByRole('link', { name: 'Open the build' })[0]).toHaveAttribute('href', '/processing/running')
  expect(cells('Time taken, different')).toEqual(['36 min 12 s', 'Not finished'])
  // There is no view of it yet, so nothing is said about one.
  expect(screen.queryByText(/framed on its own/)).not.toBeInTheDocument()

  jobs = [{ ...RUNNING, status: 'ready', files: files('running'), has_artifact: true }, SCENE]
  await vi.advanceTimersByTimeAsync(4500)
  expect(await screen.findByRole('application', { name: /^Scene B, castle/ })).toBeInTheDocument()
  expect(screen.getByText(/framed on its own/)).toBeVisible()
})

test('a failed build says why and can be built again', async () => {
  jobs = [FAILED, SCENE]
  open('/compare?a=scene&b=failed')
  expect(await screen.findByRole('heading', { name: 'This build failed' })).toBeVisible()
  expect(screen.getByText('COLMAP could not place enough photos.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Build again' })).toBeEnabled()
  // Its cameras were never found.
  expect(cells(/^Cameras/)).toEqual(['Found for this scene', 'Not finished'])
})

test('cancelled builds and lost files are explained', async () => {
  jobs = [{ ...FAILED, status: 'cancelled', error: null }, { ...SCENE, files: {} }]
  open('/compare?a=scene&b=failed')
  expect(await screen.findByRole('heading', { name: 'This scene has no 3D file' })).toBeVisible()
  expect(screen.getByRole('heading', { name: 'This build was cancelled' })).toBeVisible()
})

test('without a computer the page asks to connect one', async () => {
  replies['/health'] = { body: '<!DOCTYPE html>' }
  open('/compare?a=scene&b=lab')
  expect(await screen.findByRole('heading', { name: /server is connected|Connect your computer/ })).toBeVisible()
  expect(fetchMock.mock.calls.some(([url]) => url.includes('/api/result'))).toBe(false)
})

test('a private server asks for its key when nothing is chosen', async () => {
  replies['/health'] = { body: { ...HEALTH, access: 'token_required' } }
  open('/compare')
  expect(await screen.findByLabelText('Access key')).toBeVisible()
})

test('a shared address opens for visitors, who cannot choose or build', async () => {
  replies['/health'] = { body: { ...HEALTH, access: 'token_required' } }
  for (const one of [SCENE, LAB]) replies[`/api/result/${one.job_id}`] = { body: { ...result(one), source_id: null, cameras_from: null } }
  open('/compare?a=scene&b=lab')
  expect(await screen.findByText('It is not known if they share cameras, so each is framed on its own.')).toBeVisible()
  expect(screen.getAllByRole('application')).toHaveLength(2)
  expect(screen.queryByRole('rowheader', { name: /^Cameras/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Choose|Build/ })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Swap' })).toBeEnabled()
  expect(fetchMock.mock.calls.some(([url]) => url === '/api/jobs')).toBe(false)
})

test('a visitor with one scene is told how to get a second one', async () => {
  replies['/health'] = { body: { ...HEALTH, access: 'token_required' } }
  open('/compare?a=scene')
  expect(await screen.findByRole('heading', { name: 'There is no second scene' })).toBeVisible()
  expect(screen.getByRole('link', { name: 'Enter the access key' })).toHaveAttribute('href', '/computer')
})

test('jobs of an older backend can be compared too', async () => {
  jobs = [old(LAB), old(SCENE)]
  open('/compare?a=scene&b=lab')
  await screen.findByRole('table')
  expect(screen.getByText(/^Their cameras were found separately, so each/)).toBeVisible()
  expect(cells(/^Quality/)).toEqual(['High quality, 30,000 steps', 'High quality, 30,000 steps'])
  expect(screen.queryByRole('rowheader', { name: /^Triangles/ })).not.toBeInTheDocument()
})

test('a narrow window has one stage, and A and B share the camera', async () => {
  narrow()
  open('/compare?a=scene&b=lab')
  expect(await screen.findByRole('application', { name: /^Scene A/ })).toBeInTheDocument()
  expect(screen.getAllByRole('application')).toHaveLength(1)
  const { link } = drawn.options.get(PLY('scene'))!
  await userEvent.click(screen.getByRole('radio', { name: 'B Lab splats' }))
  expect(await screen.findByRole('application', { name: /^Scene B, buddha-head, Lab splats/ })).toBeInTheDocument()
  expect(screen.getAllByRole('application')).toHaveLength(1)
  expect(drawn.options.get(PLY('lab'))?.link).toBe(link)
  await userEvent.click(screen.getByRole('button', { name: 'Reset the view' }))
  expect(drawn.use.mock.calls).toEqual([['reset', PLY('lab')]])
  expect(cells(/^Time taken/)).toEqual(['36 min 12 s', '22 min 2 s'])
})

test('a scene that comes later takes over what the tools changed', async () => {
  jobs = [APART, LAB, SCENE]
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/compare?a=scene&b=lab']}>
        <App />
      </MemoryRouter>
    </StrictMode>,
  )
  await userEvent.click(await screen.findByRole('button', { name: 'Size box and axes' }))
  const backdrop = () => screen.getByRole('button', { name: /^Backdrop/ })
  await userEvent.click(backdrop())
  await userEvent.click(backdrop())
  await userEvent.click(screen.getAllByRole('button', { name: 'Choose another' })[1])
  drawn.use.mockClear()
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: /Brush/ }))
  await waitFor(() =>
    expect(drawn.use.mock.calls).toEqual([['box', PLY('apart')], ['backdrop', PLY('apart')], ['backdrop', PLY('apart')]]),
  )
})

test('frames: what one camera can show in both, and why not', () => {
  const [a, b, c, coffee] = [SCENE, LAB, APART, COFFEE].map(result)
  expect(frameOf(a, b, 'splats')).toMatchObject({ shared: true })
  expect(frameOf(a, b, 'glb')).toMatchObject({ shared: false })
  expect(frameOf(a, c, 'splats').text).toMatch(/^Their cameras were found separately/)
  expect(frameOf(a, coffee, 'splats').text).toMatch(/^Made from different photos/)
  expect(frameOf(a, { ...coffee, source_id: 'scene' }, 'splats').text).toMatch(/^One photo gives no camera positions/)
  expect(frameOf({ ...a, source_id: null }, { ...c, source_id: null }, 'splats').text).toMatch(/^It is not known if they share cameras/)
})

test('files: what is drawn for each kind', () => {
  expect(drawnOf(result(SCENE), 'splats')?.format).toBe('ply')
  expect(drawnOf(result(SCENE), 'glb')?.format).toBe('glb')
  expect(drawnOf({ ...result(SCENE), files: { gaussian_ply: PLY('scene') } }, 'glb')?.format).toBe('ply')
  expect(drawnOf(result(COFFEE), 'splats')?.format).toBe('glb')
  expect(drawnOf(result(RUNNING), 'splats')).toBeNull()
  expect(hasBothKinds([result(SCENE), result(COFFEE)])).toBe(true)
  expect(hasBothKinds([result(COFFEE)])).toBe(false)
})

test('sets: several scenes first, then the newest, and names that tell them apart', () => {
  const quick = job('quick', { source_id: 'scene', metrics: metrics({ iterations: 7000 }) })
  const sets = photoSets([COFFEE, LAB, SCENE, RUNNING, job('new', { created_at: '2026-12-28T08:00:00Z' })])
  expect(sets.map((set) => set.map(({ job_id }) => job_id))).toEqual([['scene', 'lab'], ['new'], ['coffee']])
  expect(namesOf([SCENE, LAB, APART], HEALTH)).toBe('3DGUT, Lab splats and Brush')
  expect(namesOf([SCENE, quick], HEALTH)).toBe('3DGUT, High quality and 3DGUT, Quick')
  expect(photoSets(null)).toEqual([])
})

test('amounts: only values of the same kind are drawn as bars', () => {
  const rows = (a: JobSummary, b: JobSummary) => comparisonRows(result(a), result(b), { health: HEALTH, jobs: [a, b] })
  const amounts = (a: JobSummary, b: JobSummary) => rows(a, b).filter((one) => one.amounts).map((one) => one.name)
  expect(amounts(SCENE, LAB)).toEqual(['Time taken', 'Splat file'])
  expect(amounts(SCENE, COFFEE)).toEqual(['Time taken'])
  expect(amounts(SCENE, RUNNING)).toEqual([])
})

test('settings that only the engines have are compared too', () => {
  const settings: EngineOption['options'] = [{ name: 'rate', label: 'Learning rate', type: 'number', min: 0, max: 1, default: 0.1 }]
  const health = { ...HEALTH, engines: { ...HEALTH.engines!, trainers: [engine('3dgut'), engine('lab', { options: settings })] } }
  const build = (id: string, rate?: number) =>
    job(id, { metrics: metrics({ pipeline_mode: rate === undefined ? '3dgut' : 'lab' }), options: { ...OPTIONS, engine_options: rate === undefined ? {} : { rate } } })
  const row = (a: JobSummary, b: JobSummary) => comparisonRows(result(a), result(b), { health, jobs: [a, b] }).find(({ name }) => name === 'Learning rate')
  expect(row(build('a', 0.1), build('b', 0.00001))).toMatchObject({ a: { text: '0.1' }, b: { text: '0.00001' }, differs: true })
  expect(row(build('a', 0.1), build('b', 0.1))).toMatchObject({ differs: false })
  expect(row(build('a', 0.1), build('b'))).toMatchObject({ b: { text: 'No such setting', empty: true } })
  expect(row(build('a'), build('b'))).toBeUndefined()
})

test('the numbers are compared only when both used the same photos', () => {
  const build = (id: string, psnr: number | null, from = 'scene') =>
    job(id, { source_id: 'scene', cameras_from: id === from ? null : from, metrics: metrics({ psnr, ssim: psnr && 0.8 }) })
  const names = (a: JobSummary, b: JobSummary) => comparisonRows(result(a), result(b), { health: HEALTH, jobs: [a, b] }).filter(({ name }) => /PSNR|SSIM/.test(name))
  expect(names(build('scene', 20), build('b', 24.5))).toMatchObject([
    { name: 'PSNR', a: { text: '20.00 dB' }, b: { text: '24.50 dB' }, differs: true },
    { name: 'SSIM', differs: false },
  ])
  expect(names(build('scene', 20), build('b', null))[0]).toMatchObject({ name: 'PSNR', b: { text: 'Not measured', empty: true } })
  expect(names(build('scene', 20), build('b', 24, 'b')).map(({ name }) => name)).toEqual(['PSNR, other photos', 'SSIM, other photos'])
  expect(names(build('scene', null), build('b', null))).toEqual([])
})
