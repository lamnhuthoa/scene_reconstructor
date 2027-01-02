import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ReactNode, useRef, useState } from 'react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import {
  BuildAgain,
  buildLabel,
  CancelBuild,
  compareLink,
  DeleteJob,
  Downloads,
  engineIsYours,
  engineName,
  isOnePhoto,
  jobFacts,
  jobLine,
  JobPicture,
  planCameras,
  sameScenes,
  sharesCameras,
  useJobFacts,
  useRebuildable,
  MeasuredPhotos,
} from '../components/job'
import type { AnyJob } from '../components/job'
import { startChoices } from '../components/job/rebuild'
import { FactRows } from '../components/ui'
import { BackendProvider } from '../hooks/useBackend'
import { JobsProvider, useJobs } from '../hooks/useJobs'
import { EngineOption, HealthResponse, JobMetrics, JobOptions, JobResult, JobSummary } from '../types'

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({
  id,
  available: true,
  reason: null,
  name: id,
  license: 'MIT',
  homepage: `https://example.com/${id}`,
  non_commercial: false,
  custom: false,
  ...more,
})
const LAB = engine('my_splats', { name: 'Lab splats', custom: true, license: 'CC BY-NC 4.0', non_commercial: true })
const HEALTH: HealthResponse = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  access: 'granted',
  cutout: true,
  engines: {
    trainers: [engine('3dgut'), engine('brush'), LAB],
    camera_methods: [engine('sift'), engine('aliked_lightglue')],
    object_engines: [engine('triposr'), engine('stable_fast_3d', { available: false, reason: 'Not installed.' }), engine('relief', { name: 'Relief lab', custom: true })],
  },
}

const metrics = (more: Partial<JobMetrics> = {}): JobMetrics => ({
  input_count: 67,
  registered_views: 67,
  processing_time_s: 2172,
  iterations: 30000,
  artifact_format: 'gaussian_ply',
  pipeline_mode: '3dgut',
  camera_method: 'sift',
  device: 'cuda:0',
  ...more,
})
const OPTIONS: JobOptions = {
  engine: '3dgut',
  camera_method: 'sift',
  iterations: 30000,
  cutout: false,
  detail: 'balanced',
  photo_angle: 'level',
  one_photo: false,
}
const FILES = {
  gaussian_ply: '/outputs/a/artifacts/scene.ply',
  mesh_glb: '/outputs/a/artifacts/model.glb',
  scene_manifest: '/outputs/a/artifacts/scene_manifest.json',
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
const LAB_SCENE = job('b', {
  created_at: '2026-12-27T08:00:00Z',
  metrics: metrics({ pipeline_mode: 'my_splats', registered_views: 60 }),
  options: { ...OPTIONS, engine: 'my_splats' },
  source_id: 'a',
  cameras_from: 'a',
})
const COFFEE = job('c', {
  original_filename: 'coffee.jpg',
  input_count: 1,
  files: { mesh_glb: '/outputs/c/artifacts/model.glb' },
  metrics: metrics({ input_count: 1, registered_views: null, iterations: null, camera_method: null, artifact_format: 'glb', pipeline_mode: 'triposr', processing_time_s: 52 }),
  options: { ...OPTIONS, engine: 'triposr', one_photo: true },
  ply_bytes: 2411724,
})
const FAILED = job('f', {
  status: 'failed',
  original_filename: 'living-room.jpg',
  input_count: 14,
  files: {},
  metrics: metrics({ input_count: 14, registered_views: null, processing_time_s: null, device: 'cpu' }),
  error: 'COLMAP could not place enough photos.',
  ply_bytes: null,
  has_artifact: false,
})
/** As `/api/result` gives it, which lacks some fields of the list. */
const result = ({ job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from }: JobSummary): JobResult => ({
  job_id, status, files, metrics, error, created_at, original_filename, options, source_id, cameras_from,
})
/** A backend from before jobs told their options. */
const old = <T extends AnyJob>(newer: T): T => {
  const copy = { ...newer }
  delete copy.options
  delete copy.source_id
  delete copy.cameras_from
  return copy
}

type Reply = { status?: number; body: unknown }
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function serve(jobs: () => JobSummary[], routes: Record<string, (init?: RequestInit) => Reply> = {}, health = HEALTH) {
  fetchMock.mockImplementation(async (url, init) => {
    const key = `${init?.method ?? 'GET'} ${url}`
    const { status = 200, body } =
      key in routes ? routes[key](init) : url === '/health' ? { body: health } : { body: { jobs: jobs() } }
    return new Response(JSON.stringify(body), { status })
  })
}

const sent = (path: string) => {
  const call = fetchMock.mock.calls.find(([url]) => url === path)
  return call && JSON.parse(String(call[1]?.body))
}

const Place = () => <output aria-label="Address">{useLocation().pathname}</output>

function show(children: ReactNode) {
  return render(
    <MemoryRouter initialEntries={['/jobs']}>
      <BackendProvider>
        <JobsProvider>
          <Place />
          <main id="content" tabIndex={-1}>
            {children}
          </main>
        </JobsProvider>
      </BackendProvider>
    </MemoryRouter>,
  )
}

const buildAgain = () => screen.findByRole('button', { name: 'Build again' })
const start = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Build again' })

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})

test('building again keeps the device while the engine can use it', async () => {
  const on = (devices: string[]) => ({ available: true, devices })
  const health: HealthResponse = {
    ...HEALTH,
    devices: [
      { id: 'cuda:0', kind: 'gpu', name: 'NVIDIA RTX A3000 Laptop GPU' },
      { id: 'cpu', kind: 'cpu', name: 'Some CPU' },
    ],
    engines: { ...HEALTH.engines!, trainers: [engine('3dgut', on(['cuda:0'])), engine('brush', on(['cuda:0', 'cpu']))] },
  }
  const built = job('a', { metrics: metrics({ pipeline_mode: 'brush' }), options: { ...OPTIONS, engine: 'brush', device: 'cpu' } })
  serve(() => [built], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) }, health)
  const user = userEvent.setup()
  show(<BuildAgain job={built} />)
  await user.click(await buildAgain())
  expect(screen.getByRole('radio', { name: 'Processor' })).toBeChecked()
  await user.click(screen.getByRole('radio', { name: 'RTX A3000' }))

  await user.click(screen.getByRole('button', { name: /^Change\s*engine$/ }))
  await user.click(screen.getByRole('radio', { name: /3DGUT/ }))
  await user.click(screen.getByRole('button', { name: /^Use / }))
  // It only works on the card, so there is nothing to choose.
  expect(screen.queryByRole('radiogroup', { name: 'Compute on' })).toBeNull()
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/a/rebuild')).toEqual({ engine: '3dgut', device: 'auto' }))
})

test('building again starts from the old settings and sends only what was changed', async () => {
  serve(() => [SCENE], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) })
  const user = userEvent.setup()
  show(<BuildAgain job={SCENE} />)
  await user.click(await buildAgain())

  expect(screen.getByText(/The same 67 photos of buddha-head/)).toBeVisible()
  expect(screen.getByRole('radio', { name: 'High quality' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Whole scene' })).toBeChecked()
  expect(screen.getByRole('radio', { name: 'Balanced' })).toBeChecked()
  expect(screen.getByText(/Uses the camera positions of this scene, so it is faster and both can be compared/)).toBeVisible()
  expect(screen.queryByRole('radiogroup', { name: 'Camera angle' })).toBeNull()

  await user.click(screen.getByRole('button', { name: /^Change\s*engine$/ }))
  await user.click(screen.getByRole('radio', { name: /Lab splats\s*Yours/ }))
  await user.click(screen.getByRole('button', { name: 'Use Lab splats' }))
  expect(screen.getByText('For non-commercial use only', { exact: false })).toBeVisible()
  await user.click(screen.getByRole('radio', { name: 'Quick' }))
  await user.click(start())

  await waitFor(() => expect(screen.getByLabelText('Address')).toHaveTextContent('/processing/new'))
  expect(sent('/api/jobs/a/rebuild')).toEqual({ engine: 'my_splats', iterations: 7000 })
  expect(screen.queryByRole('dialog')).toBeNull()
})

const OWN: EngineOption['options'] = [
  { name: 'sh_degree', label: 'Colour detail', type: 'integer', min: 0, max: 3, default: 2, description: 'More takes more memory.' },
  { name: 'mode', label: 'Strategy', type: 'choice', choices: ['default', 'mcmc'], default: 'default' },
  { name: 'masks', label: 'Use masks', type: 'switch', default: false },
]
const TUNED = { ...LAB, options: OWN }
const WITH_OWN: HealthResponse = { ...HEALTH, engines: { ...HEALTH.engines!, trainers: [engine('3dgut'), TUNED] } }
const TUNED_SCENE = job('a', {
  metrics: metrics({ pipeline_mode: 'my_splats' }),
  options: { ...OPTIONS, engine: 'my_splats', engine_options: { sh_degree: 3, mode: 'default', masks: false } },
})

test('building again keeps the settings of the engine, and sends those that changed', async () => {
  serve(() => [TUNED_SCENE], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) }, WITH_OWN)
  const user = userEvent.setup()
  show(<BuildAgain job={TUNED_SCENE} />)
  await user.click(await buildAgain())
  const row = screen.getByRole('button', { name: /^Engine settings/ })
  expect(row).toHaveTextContent('Colour detail 3')
  await user.click(row)
  const dialog = screen.getByRole('dialog', { name: 'Engine settings' })
  expect(within(dialog).getByLabelText('Colour detail')).toHaveValue('3')
  await user.click(within(dialog).getByRole('radio', { name: 'mcmc' }))
  await user.click(within(dialog).getByRole('button', { name: 'Use them' }))
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/a/rebuild')).toEqual({ engine_options: { mode: 'mcmc' } }))
})

test('another engine begins with its own usual settings', async () => {
  const before = { ...SCENE, options: { ...OPTIONS, engine_options: {} } }
  serve(() => [before], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) }, WITH_OWN)
  const user = userEvent.setup()
  show(<BuildAgain job={before} />)
  await user.click(await buildAgain())
  expect(screen.queryByRole('button', { name: /^Engine settings/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Change\s*engine$/ }))
  await user.click(screen.getByRole('radio', { name: /Lab splats/ }))
  await user.click(screen.getByRole('button', { name: 'Use Lab splats' }))
  expect(screen.getByRole('button', { name: /^Engine settings/ })).toHaveTextContent('Usual')
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/a/rebuild')).toEqual({ engine: 'my_splats' }))
})

test('the settings of an engine are facts, also when it has lost them', () => {
  const rows = (health: HealthResponse) => jobFacts(TUNED_SCENE, { health }).map(([name, value]) => `${name}: ${value}`)
  expect(rows(WITH_OWN)).toEqual(expect.arrayContaining(['Colour detail: 3', 'Strategy: default', 'Use masks: Off']))
  expect(rows(HEALTH)).toEqual(expect.arrayContaining(['sh_degree: 3', 'masks: Off']))
  expect(jobFacts(TUNED_SCENE, { health: WITH_OWN, short: true }).map(([name]) => name)).not.toContain('Strategy')
  expect(buildLabel(TUNED_SCENE, WITH_OWN)).toBe('Lab splats, High quality, Colour detail 3')
})

test('another way of photo matching finds the cameras again, and the dialog says so', async () => {
  serve(() => [SCENE], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) })
  const user = userEvent.setup()
  show(<BuildAgain job={result(SCENE)} />)
  await user.click(await buildAgain())
  await user.click(screen.getByRole('radio', { name: 'Difficult photos' }))
  expect(screen.getByText(/Finds the camera positions again, so it takes longer/)).toBeVisible()
  expect(screen.queryByText(/Uses the camera positions/)).toBeNull()
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/a/rebuild')).toEqual({ camera_method: 'aliked_lightglue' }))
})

test('with another engine, the engine comes first, and leaving it leaves everything', async () => {
  serve(() => [SCENE])
  const user = userEvent.setup()
  show(<BuildAgain job={SCENE} pickEngine />)
  const button = await screen.findByRole('button', { name: 'Build again with another engine' })
  await user.click(button)
  await user.click(within(screen.getByRole('dialog', { name: 'Build again with another engine' })).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()

  await user.click(button)
  await user.click(screen.getByRole('radio', { name: 'Brush' }))
  await user.click(screen.getByRole('button', { name: 'Use Brush' }))
  const settings = screen.getByRole('dialog', { name: 'Build again' })
  expect(within(settings).getByText('Brush')).toBeVisible()
  // Closing the settings does not lead back to the picker.
  await user.click(within(settings).getByRole('button', { name: 'Close' }))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('one photo has other settings, and only its engines are offered', async () => {
  serve(() => [COFFEE], { 'POST /api/jobs/c/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) })
  const user = userEvent.setup()
  show(<BuildAgain job={COFFEE} />)
  await user.click(await buildAgain())
  expect(screen.queryByRole('radiogroup', { name: 'Quality' })).toBeNull()
  expect(screen.queryByText(/camera positions/)).toBeNull()
  await user.click(screen.getByRole('radio', { name: 'High above' }))

  await user.click(screen.getByRole('button', { name: /^Change\s*engine$/ }))
  expect(screen.queryByRole('radio', { name: 'Brush' })).toBeNull()
  expect(screen.getByRole('radio', { name: /Stable Fast 3D/ })).toBeDisabled()
  await user.click(screen.getByRole('radio', { name: /Relief lab/ }))
  await user.click(screen.getByRole('button', { name: 'Use Relief lab' }))
  // Only TripoSR turns its model by the camera angle, so it is not sent either.
  expect(screen.queryByRole('radiogroup', { name: 'Camera angle' })).toBeNull()
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/c/rebuild')).toEqual({ engine: 'relief' }))
})

test('a job without a record of its settings says so and sends its engine', async () => {
  const unknown = { ...COFFEE, options: null }
  serve(() => [unknown], { 'POST /api/jobs/c/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) })
  show(<BuildAgain job={unknown} />)
  await userEvent.click(await buildAgain())
  expect(screen.getByText(/Some settings of this model were not kept/)).toBeVisible()
  await userEvent.click(start())
  // Without it the server would take an engine for many photos.
  await waitFor(() => expect(sent('/api/jobs/c/rebuild')).toEqual({ engine: 'triposr' }))
})

test('an engine that is gone is replaced, with the reason', async () => {
  const health = structuredClone(HEALTH)
  Object.assign(health.engines!.trainers[2], { available: false, reason: '.venv has no Python.' })
  serve(() => [LAB_SCENE], { 'POST /api/jobs/b/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) }, health)
  show(<BuildAgain job={LAB_SCENE} />)
  await userEvent.click(await buildAgain())
  expect(screen.getByText('Lab splats is not ready on this computer, so 3DGUT is chosen. .venv has no Python.')).toBeVisible()
  await userEvent.click(start())
  await waitFor(() => expect(sent('/api/jobs/b/rebuild')).toEqual({ engine: '3dgut' }))
})

test.each([
  [409, { detail: 'The photos of this build are no longer on the server. Upload them again.' }, /no longer on the server/, true],
  [404, { detail: 'Not Found' }, /older version/, true],
  [404, { detail: 'Job not found' }, /no longer on your computer/, true],
  [429, { detail: 'Too many jobs are running.' }, /Too many jobs are running/, false],
  [422, { detail: [{ msg: 'extra field' }] }, /Could not build it again/, false],
])('a refused build stays in the dialog and says why: %i %j', async (status, body, text, link) => {
  serve(() => [SCENE], { 'POST /api/jobs/a/rebuild': () => ({ status, body }) })
  show(<BuildAgain job={SCENE} />)
  await userEvent.click(await buildAgain())
  await userEvent.click(start())
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(screen.queryAllByRole('link', { name: 'Choose the photos' })).toHaveLength(link ? 1 : 0)
  expect(screen.getByLabelText('Address')).toHaveTextContent('/jobs')
  // A change is a new try.
  await userEvent.click(screen.getByRole('radio', { name: 'Quick' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(start()).toBeEnabled()
})

function Possible({ job }: { job: AnyJob }) {
  return <p>{JSON.stringify(useRebuildable(job))}</p>
}

test.each<[string, Partial<HealthResponse>, AnyJob, string]>([
  ['ready', {}, SCENE, '{"offered":true,"possible":true,"reason":null}'],
  ['an older backend', {}, old(SCENE), 'older version. Update it'],
  ['starting', { inference_ready: false }, SCENE, 'Your computer is starting'],
  ['cannot build', { inference_ready: false, runtime_error: 'No GPU' }, SCENE, 'Your computer cannot build now'],
  ['no engine for one photo', { engines: { ...HEALTH.engines!, object_engines: [] } }, COFFEE, 'No engine for one photo is ready'],
  ['a visitor', { access: 'token_required' }, SCENE, '"offered":false,"possible":false'],
])('whether a build is possible: %s', async (_name, health, job, text) => {
  serve(() => [SCENE], {}, { ...HEALTH, ...health })
  show(
    <>
      <Possible job={job} />
      <BuildAgain job={job} />
    </>,
  )
  expect(await screen.findByText((shown) => shown.includes(text), { selector: 'p' })).toBeVisible()
  const button = screen.queryByRole('button', { name: 'Build again' })
  if (text.includes('"offered":false')) expect(button).toBeNull()
  else if (text.includes('"possible":true')) expect(button).toBeEnabled()
  else {
    expect(button).toBeDisabled()
    expect(button).toHaveAccessibleDescription(new RegExp(text))
  }
})

/** A list as on the Scenes page: a deleted job is gone from it. */
function List({ onDeleted }: { onDeleted?: (id: string) => void }) {
  const { jobs } = useJobs()
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <>
      <h1 ref={heading} tabIndex={-1}>
        Scenes
      </h1>
      {jobs?.map((one) => <DeleteJob key={one.job_id} job={one} icon onDeleted={onDeleted} focus={onDeleted && heading} />)}
    </>
  )
}

test('every job that is over can be deleted, after a question, and the list is loaded again', async () => {
  let jobs = [
    SCENE,
    FAILED,
    job('x', { status: 'cancelled', original_filename: 'launch-pad.jpg' }),
    job('w', { status: 'uploaded', original_filename: 'waits.jpg' }),
    job('r', { status: 'training', original_filename: 'runs.jpg' }),
  ]
  const remove = vi.fn(() => {
    jobs = jobs.filter(({ job_id }) => job_id !== 'f')
    return { body: { deleted: true, job_id: 'f' } }
  })
  serve(() => jobs, { 'DELETE /api/jobs/f': remove })
  const onDeleted = vi.fn()
  const user = userEvent.setup()
  show(<List onDeleted={onDeleted} />)
  await user.click(await screen.findByRole('button', { name: 'Delete living-room' }))
  expect(screen.getByRole('button', { name: 'Delete launch-pad' })).toBeVisible()
  expect(screen.getAllByRole('button', { name: /^Delete / })).toHaveLength(3)
  const dialog = screen.getByRole('alertdialog', { name: 'Delete living-room?' })
  expect(dialog).toHaveTextContent('Its photos and files are removed')
  await user.click(within(dialog).getByRole('button', { name: 'Keep it' }))
  expect(remove).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Delete living-room' }))
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Delete living-room' })).toBeNull())
  expect(screen.queryByRole('alertdialog')).toBeNull()
  expect(onDeleted).toHaveBeenCalledExactlyOnceWith('f')
  await waitFor(() => expect(screen.getByRole('heading', { name: 'Scenes' })).toHaveFocus())
})

test('when a job cannot be deleted, the text of the server is shown and the job stays', async () => {
  const detail = 'Some files of this job are in use. Try again when the running job is done.'
  serve(() => [FAILED], { 'DELETE /api/jobs/f': () => ({ status: 400, body: { detail } }) })
  show(<List />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete living-room' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(detail)
  await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete living-room' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('the question says that a finished scene is lost', async () => {
  serve(() => [SCENE, COFFEE, LAB_SCENE])
  show(<List />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete coffee' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('The scene, its photos and files are removed from your computer. This cannot be undone.')
  await userEvent.click(screen.getByRole('button', { name: 'Keep it' }))
  await userEvent.click(screen.getAllByRole('button', { name: 'Delete buddha-head' })[0])
  expect(screen.getByRole('alertdialog')).toHaveTextContent('The scene and its files are removed from your computer. Other scenes of the same photos stay.')
})

test('the photos of other scenes stay when a build of the same photos is deleted', async () => {
  serve(() => [SCENE, { ...FAILED, source_id: 'a' }])
  show(<List />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete living-room' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('Other scenes of the same photos stay.')
})

test('a job that is already gone counts as deleted, and the focus goes to the page', async () => {
  let jobs = [FAILED]
  serve(() => jobs, {
    'DELETE /api/jobs/f': () => {
      jobs = []
      return { status: 404, body: { detail: 'Job not found' } }
    },
  })
  show(<List />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete living-room' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
  expect(screen.queryByRole('alertdialog')).toBeNull()
})

/** A server that takes its time to delete. `answer` ends the wait. */
function serveSlowly() {
  let jobs = [FAILED]
  serve(() => jobs)
  const plain = fetchMock.getMockImplementation()!
  let answer = () => {}
  fetchMock.mockImplementation(async (url, init) => {
    if (init?.method !== 'DELETE') return plain(url, init)
    await new Promise<void>((resolve) => (answer = resolve))
    jobs = []
    return new Response('{"deleted":true}')
  })
  return () => act(async () => answer())
}

test('once the deletion has begun, nothing pretends to stop it', async () => {
  const answer = serveSlowly()
  show(<List />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete living-room' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  const dialog = screen.getByRole('alertdialog')
  await userEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }))
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(screen.getByRole('button', { name: 'Deleting' })).toBeVisible()
  await answer()
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
})

test('whoever left the page while a job was deleted is not moved again', async () => {
  const answer = serveSlowly()
  const onDeleted = vi.fn()
  function Page() {
    const [here, setHere] = useState(true)
    return here ? (
      <>
        <button onClick={() => setHere(false)}>Leave</button>
        <DeleteJob job={FAILED} onDeleted={onDeleted} />
      </>
    ) : (
      <input aria-label="Elsewhere" />
    )
  }
  show(<Page />)
  await userEvent.click(await screen.findByRole('button', { name: 'Delete' }))
  await userEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
  fireEvent.click(screen.getByText('Leave'))
  await userEvent.click(screen.getByLabelText('Elsewhere'))
  const asked = fetchMock.mock.calls.length
  await answer()
  await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThan(asked))
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
  expect(onDeleted).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Elsewhere')).toHaveFocus()
})

test('a build is cancelled only after a question', async () => {
  const cancel = vi.fn(() => ({ body: { job_id: 'r', status: 'cancelled', message: '' } }))
  serve(() => [], { 'POST /api/cancel/r': cancel })
  function Page() {
    const [status, setStatus] = useState<'training' | 'cancelled'>('training')
    return <CancelBuild job={{ job_id: 'r', status }} onCancelled={() => setStatus('cancelled')} />
  }
  const user = userEvent.setup()
  show(<Page />)
  await user.click(await screen.findByRole('button', { name: 'Cancel the build' }))
  expect(screen.getByRole('alertdialog')).toHaveTextContent('The work done so far is lost.')
  await user.click(screen.getByRole('button', { name: 'Keep building' }))
  expect(cancel).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Cancel the build' }))
  await user.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Cancel the build' }))
  // It is done, so there is nothing left to cancel.
  await waitFor(() => expect(screen.queryByRole('button')).toBeNull())
  expect(cancel).toHaveBeenCalledOnce()
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
})

test('downloads are plain links, the most useful one first, with the size that is known', async () => {
  serve(() => [SCENE, COFFEE])
  const { rerender } = render(<div />)
  const page = (shown: AnyJob) => (
    <MemoryRouter>
      <BackendProvider>
        <JobsProvider>
          <Downloads job={shown} />
        </JobsProvider>
      </BackendProvider>
    </MemoryRouter>
  )
  rerender(page(result(SCENE)))
  // The page of a scene does not tell the size, but the list does.
  expect(await screen.findByText('PLY, 5.1 MB')).toBeVisible()
  const links = screen.getAllByRole('link')
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    '/api/download/a?format=ply',
    '/api/download/a?format=glb',
    '/api/download/a?format=manifest',
  ])
  expect(links[1]).toHaveTextContent('For Blender, Three.js and 3D printing programs')
  for (const link of links) expect(link).toHaveAttribute('download')

  rerender(page(COFFEE))
  expect(screen.getByRole('link')).toHaveTextContent('GLB modelGLB, 2.3 MB')
  rerender(page(FAILED))
  expect(screen.queryByRole('list')).toBeNull()
})

const facts = (shown: AnyJob, more = {}) =>
  Object.fromEntries(jobFacts(shown, { health: HEALTH, jobs: [SCENE, LAB_SCENE, COFFEE], ...more }))

test('the facts of a job use the words of the app and leave out what is not known', () => {
  expect(facts(SCENE)).toMatchObject({
    Engine: '3DGUT',
    Quality: 'High quality, 30,000 steps',
    Photos: '67, all placed',
    'Photo matching': 'Standard',
    Kept: 'Whole scene',
    Triangles: 'Up to 50,000',
    'Time taken': '36 min 12 s',
    Size: '5.1 MB',
    'Computed on': 'NVIDIA graphics card',
  })
  expect(facts(SCENE)).not.toHaveProperty('Cameras from')
  expect(facts(result(LAB_SCENE))).toMatchObject({ Photos: '60 of 67 placed', Use: 'Non-commercial only', Size: '5.1 MB' })

  const coffee = facts(COFFEE)
  expect(coffee).toMatchObject({ Photos: '1', 'Camera angle': 'Level', Size: '2.3 MB' })
  // The record holds defaults for these, which mean nothing for one photo.
  for (const name of ['Quality', 'Photo matching', 'Kept']) expect(coffee).not.toHaveProperty(name)

  // The device is only a default until a job is done.
  expect(facts(FAILED)).not.toHaveProperty('Computed on')
  expect(facts(FAILED)).toMatchObject({ Photos: '14', Started: expect.any(String) })
  expect(jobFacts(SCENE, { health: HEALTH, short: true }).map(([name]) => name)).toEqual([
    'Engine', 'Quality', 'Photos', 'Time taken', 'Size', 'Built',
  ])
})

test('the facts of an older backend, and of an engine that is gone', () => {
  expect(facts(old(SCENE))).toMatchObject({ Engine: '3DGUT', Quality: 'High quality, 30,000 steps', Photos: '67, all placed' })
  expect(facts(old(SCENE))).not.toHaveProperty('Kept')
  expect(facts(old(COFFEE))).not.toHaveProperty('Quality')
  const gone = job('g', { metrics: metrics({ pipeline_mode: '3dgrt', iterations: 12000 }), options: null, cameras_from: 'deleted' })
  expect(jobFacts(gone)).toEqual(expect.arrayContaining([['Engine', '3DGRT'], ['Quality', '12,000 steps'], ['Cameras from', 'An earlier build']]))
  expect(jobFacts({ ...result(gone), metrics: null })).toEqual([['Cameras from', 'An earlier build'], ['Built', expect.any(String)]])
})

test('own engines, licences and borrowed cameras are shown with the facts', async () => {
  serve(() => [SCENE, LAB_SCENE])
  const Facts = () => <FactRows rows={useJobFacts(LAB_SCENE)} />
  show(<Facts />)
  expect(await screen.findByText('Yours')).toBeVisible()
  expect(screen.getByRole('link', { name: 'CC BY-NC 4.0' })).toHaveAttribute('href', 'https://example.com/my_splats')
  expect(await screen.findByRole('link', { name: /^3DGUT, / })).toHaveAttribute('href', '/view/a')
})

test('names of engines and lines about a job', () => {
  expect(engineName('my_splats', HEALTH)).toBe('Lab splats')
  expect(engineName('my_splats', null)).toBe('My splats')
  expect(engineName('3dgrut', HEALTH)).toBe('3DGRUT')
  expect(engineIsYours('my_splats', HEALTH)).toBe(true)
  expect(engineIsYours('3dgut', HEALTH)).toBe(false)
  expect(jobLine(LAB_SCENE, HEALTH)).toBe('67 photos, Lab splats, 36 min 12 s')
  expect(buildLabel(LAB_SCENE, HEALTH)).toBe('Lab splats, High quality')
  expect(buildLabel(COFFEE, HEALTH)).toBe('TripoSR, Balanced')
  expect(buildLabel(old(COFFEE), HEALTH)).toBe('TripoSR')
  expect([COFFEE, old(COFFEE), result(COFFEE), SCENE, old(SCENE)].map(isOnePhoto)).toEqual([true, true, true, false, false])
  // For models from before it kept that, the server says that they are not from one photo.
  expect(isOnePhoto({ ...COFFEE, options: { ...COFFEE.options!, one_photo: false } })).toBe(true)
})

test('scenes of the same photos', () => {
  const failed = job('d', { status: 'failed', source_id: 'a', created_at: '2026-12-28T08:00:00Z' })
  const jobs = [failed, SCENE, LAB_SCENE, COFFEE]
  expect(sameScenes(SCENE, jobs).map(({ job_id }) => job_id)).toEqual(['b', 'd'])
  expect(sameScenes(result(LAB_SCENE), jobs).map(({ job_id }) => job_id)).toEqual(['a', 'd'])
  // Unknown is not the same as equal.
  expect(sameScenes({ ...SCENE, source_id: null }, jobs.map((other) => ({ ...other, source_id: null })))).toEqual([])
  expect(sameScenes(SCENE, null)).toEqual([])
  expect(sharesCameras(SCENE, LAB_SCENE)).toBe(true)
  expect(sharesCameras(SCENE, { ...LAB_SCENE, cameras_from: null })).toBe(false)
  expect(sharesCameras(COFFEE, { ...COFFEE, cameras_from: 'c' })).toBe(false)
  expect(compareLink(SCENE, 'b')).toBe('/compare?a=a&b=b')
})

test('which cameras a new build will use', () => {
  const plan = (from: AnyJob, jobs: JobSummary[], change = {}) =>
    planCameras(from, jobs, { ...startChoices(from, HEALTH), ...change }, HEALTH)
  expect(plan(SCENE, [SCENE])).toBe('this')
  expect(plan(LAB_SCENE, [SCENE, LAB_SCENE])).toBe('this')
  expect(plan(SCENE, [SCENE], { camera_method: 'aliked_lightglue' })).toBe('again')
  // The first scene lends its cameras, and this one stands in another frame.
  expect(plan({ ...LAB_SCENE, cameras_from: null }, [SCENE, { ...LAB_SCENE, cameras_from: null }])).toBe('other')
  const failed = { ...FAILED, source_id: 'a' }
  expect(plan(FAILED, [FAILED])).toBe('maybe')
  expect(plan(failed, [SCENE, failed])).toBe('other')
  expect(plan({ ...FAILED, cameras_from: 'gone' }, [])).toBe('this')
  // The chosen method failed there and another one worked. The same happens here.
  const fell = { ...SCENE, metrics: metrics({ camera_method: 'aliked_lightglue' }) }
  expect(plan({ ...failed, status: 'cancelled' }, [fell, failed])).toBe('other')
})

test('the picture of a job is its first photo, and a sign when that is gone', async () => {
  serve(() => [SCENE])
  const { container } = show(<JobPicture job={result(SCENE)} alt="First photo" />)
  const photo = await screen.findByRole('img', { name: 'First photo' })
  expect(photo).toHaveAttribute('src', '/outputs/a/thumbnail.webp')
  fireEvent.error(photo)
  expect(screen.queryByRole('img')).toBeNull()
  expect(container.querySelector('main svg')).toBeInTheDocument()
})

const MEASURABLE: HealthResponse = { ...HEALTH, limits: { min_images: 3, max_images: 100, max_image_bytes: 1, max_upload_bytes: 1, min_images_to_measure: 12 } }

test('a build can be repeated with measuring, when there are enough photos', async () => {
  serve(() => [SCENE], { 'POST /api/jobs/a/rebuild': () => ({ body: { job_id: 'new', status: 'uploaded', message: '' } }) }, MEASURABLE)
  const user = userEvent.setup()
  const { unmount } = show(<BuildAgain job={SCENE} />)
  await user.click(await buildAgain())
  const choice = within(screen.getByRole('radiogroup', { name: 'Measure the scene' }))
  expect(choice.getByRole('radio', { name: 'No' })).toBeChecked()
  await user.click(choice.getByRole('radio', { name: 'Yes' }))
  await user.click(start())
  await waitFor(() => expect(sent('/api/jobs/a/rebuild')).toEqual({ measure: true }))
  unmount()

  const few = job('few', { input_count: 8, metrics: metrics({ input_count: 8 }), options: { ...OPTIONS, measure: true } })
  serve(() => [few], {}, MEASURABLE)
  show(<BuildAgain job={few} />)
  await user.click(await buildAgain())
  expect(screen.queryByRole('radiogroup', { name: 'Measure the scene' })).toBeNull()
})

test('the numbers of a measured scene are facts', () => {
  const measured = job('m', { metrics: metrics({ psnr: 24.314, ssim: 0.81249, measured_photos: 9 }) })
  for (const short of [true, false]) {
    const rows = new Map(jobFacts(measured, { health: HEALTH, short }))
    expect([rows.get('PSNR'), rows.get('SSIM')]).toEqual(['24.31 dB', '0.812'])
  }
  expect(jobFacts(SCENE, { health: HEALTH }).map(([name]) => name)).not.toContain('PSNR')
})

const SCORE = (psnr: number) => ({
  psnr,
  ssim: 0.8,
  photos: [0, 1].map((index) => ({ name: `view_${index}.jpg`, psnr: psnr + index, ssim: 0.8, scene: `score/00${index}_scene.jpg`, photo: `score/00${index}_photo.jpg` })),
})

test('the photos that were kept out stand beside what the scenes show', async () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:mine', revokeObjectURL: () => undefined }))
  sessionStorage.setItem('scene-reconstructor.access-key', 'secret')
  const asked: [string, string | undefined][] = []
  fetchMock.mockImplementation(async (url, init) => {
    asked.push([url, (init?.headers as Record<string, string> | undefined)?.Authorization])
    return new Response(JSON.stringify(url.includes('/a/') ? SCORE(20) : SCORE(25)))
  })
  const builds = ['a', 'b'].map((id) => ({ url: `http://pc/outputs/${id}/artifacts/score.json`, label: `Build ${id}` }))
  const { rerender } = render(<MeasuredPhotos builds={builds} withPhotos onClose={() => undefined} />)
  const dialog = screen.getByRole('dialog', { name: 'Photos they have not seen' })
  expect(await within(dialog).findByText('PSNR 26.00, SSIM 0.800')).toBeVisible()
  expect(within(dialog).getByAltText('Build b from the place of photo 2')).toHaveAttribute('src', 'http://pc/outputs/b/artifacts/score/001_scene.jpg')
  // Photos are private, so they are asked for with the key. The drawings are not.
  expect(await within(dialog).findByAltText('Photo 1')).toHaveAttribute('src', 'blob:mine')
  expect(asked).toContainEqual(['http://pc/outputs/a/artifacts/score/000_photo.jpg', 'Bearer secret'])
  sessionStorage.clear()

  rerender(<MeasuredPhotos builds={builds.slice(0, 1)} withPhotos={false} onClose={() => undefined} />)
  await waitFor(() => expect(within(dialog).queryByText('Build b')).toBeNull())
  expect(within(dialog).queryByAltText('Photo 1')).toBeNull()
})
