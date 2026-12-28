import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import { readProblem } from '../components/progress/problem'
import { PageProvider, usePageInfo } from '../components/shell/page'
import { BackendProvider } from '../hooks/useBackend'
import { JobsProvider } from '../hooks/useJobs'
import ProcessingPage from '../pages/ProcessingPage'
import { JobOptions, JobStatus, JobSummary } from '../types'

const engine = (id: string, more = {}) => ({ id, available: true, name: id, license: 'MIT', ...more })
const READY = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  access: 'granted',
  engines: {
    trainers: [engine('3dgut'), engine('my_splats', { name: 'Lab splats', custom: true })],
    camera_methods: [engine('sift')],
    object_engines: [engine('triposr')],
  },
}
const OPTIONS: JobOptions = { engine: '3dgut', camera_method: 'sift', iterations: 30000, cutout: false, detail: 'balanced', one_photo: false }
const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

function job(id: string, status: JobStatus, more: Partial<JobSummary> = {}): JobSummary {
  const ready = status === 'ready'
  return {
    job_id: id,
    status,
    created_at: ago(12),
    original_filename: 'castle.jpg',
    input_count: 48,
    files: {},
    metrics: {
      input_count: 48,
      registered_views: ready ? 46 : null,
      processing_time_s: ready ? 1322 : null,
      iterations: 30000,
      artifact_format: 'ply',
      pipeline_mode: '3dgut',
      camera_method: 'sift',
      device: 'cuda:0',
    },
    error: null,
    thumbnail: `/outputs/${id}/thumbnail.webp`,
    ply_bytes: null,
    has_artifact: ready,
    options: OPTIONS,
    source_id: id,
    cameras_from: null,
    ...more,
  }
}

interface Server {
  health: object | null
  jobs: JobSummary[]
  /** What /api/status says about the job `a`. A number is an HTTP error, null is no answer. */
  answer: [JobStatus, string] | number | null
  onePhoto: boolean
  lines: string[]
}
let server: Server
const sent: string[] = []

function reply(url: string, method: string): Response {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
  if (method !== 'GET') sent.push(`${method} ${url}`)
  if (url.startsWith('/health')) {
    if (!server.health) throw new TypeError('Failed to fetch')
    return json(server.health)
  }
  if (url === '/api/status/a') {
    const { answer } = server
    if (answer === null) throw new TypeError('Failed to fetch')
    if (typeof answer === 'number') return json({ detail: answer === 404 ? 'Job not found' : 'No.' }, answer)
    return json({ job_id: 'a', status: answer[0], message: answer[1], one_photo: server.onePhoto })
  }
  if (url === '/api/cancel/a') {
    server.answer = ['cancelled', 'The job was cancelled.']
    return json({ job_id: 'a', status: 'cancelled', message: 'Stopping the job...' })
  }
  if (method === 'DELETE') {
    server.jobs = server.jobs.filter(({ job_id }) => !url.endsWith(`/${job_id}`))
    return json({ deleted: true })
  }
  if (url === '/api/jobs') return json({ jobs: server.jobs })
  if (url.startsWith('/api/result/')) {
    const found = server.jobs.find(({ job_id }) => url.endsWith(`/${job_id}`))
    return found ? json({ ...found, thumbnail: undefined, input_count: undefined }) : json({ detail: 'Job not found' }, 404)
  }
  if (url.startsWith('/api/logs')) {
    const since = Number(new URLSearchParams(url.split('?')[1]).get('since'))
    const records = server.lines.map((message, id) => ({ id, timestamp: 1798446000 + id, level: 'INFO', logger: 'pipeline.Training', message, job_id: 'a' }))
    return json({ cursor: records.length, records: records.filter(({ id }) => id > since) })
  }
  throw new TypeError('Failed to fetch')
}
const fetchMock = vi.fn(async (url: string, init?: RequestInit) => reply(url, init?.method ?? 'GET'))
const asked = (part: string) => fetchMock.mock.calls.filter(([url]) => url.includes(part)).length

/** The bar over the page and the place in the app. */
function Around() {
  const { title } = usePageInfo()
  const { pathname, search } = useLocation()
  return (
    <>
      <h1>{title}</h1>
      <output aria-label="Place">{pathname + search}</output>
    </>
  )
}
const place = () => screen.getByLabelText('Place').textContent

function open() {
  return render(
    <MemoryRouter initialEntries={['/processing/a']}>
      <BackendProvider>
        <JobsProvider>
          <PageProvider>
            <Around />
            <Routes>
              <Route path="/processing/:jobId" element={<ProcessingPage />} />
              <Route path="*" element={null} />
            </Routes>
          </PageProvider>
        </JobsProvider>
      </BackendProvider>
    </MemoryRouter>,
  )
}
const title = (name: string) => screen.findByRole('heading', { level: 2, name })
const later = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  server = { health: READY, jobs: [job('a', 'training')], answer: ['training', 'Step 100'], onePhoto: false, lines: [] }
  sent.length = 0
  fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
})

test('a running build tells its step in words, the time so far, and never a share of the work', async () => {
  server.jobs.push(job('old', 'ready', { created_at: ago(300) }))
  open()
  expect(await screen.findByText('Step 100')).toBeVisible()
  expect(await screen.findByRole('heading', { level: 1, name: 'castle' })).toBeVisible()
  expect(screen.getByRole('heading', { level: 2, name: 'Building in 3D' })).toBeVisible()
  const steps = within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')
  expect(steps.map((step) => step.querySelector('p')?.textContent)).toEqual(['Prepare photos, done', 'Find cameras, done', 'Build in 3D, now'])
  expect(steps[2]).toHaveTextContent('Step 100')
  expect(screen.getByText(/^12 min \d+ s so far\./)).toHaveTextContent('The last one with 3DGUT took 22 min 2 s.')
  expect(screen.getByText('One mark on the ring for each of the 48 photos')).toBeVisible()
  expect(screen.getByText('High quality, 30,000 steps')).toBeVisible()
  expect(screen.queryByRole('progressbar')).toBeNull()
  expect(document.body).not.toHaveTextContent('%')
})

test('the time counts by itself', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  server.jobs = [job('a', 'training', { created_at: ago(1) })]
  open()
  const time = await screen.findByText(/so far\. This can take up to an hour\.|so far\./)
  const seconds = () => Number(/1 min (\d+) s/.exec(time.textContent!)?.[1])
  const before = seconds()
  await later(5000)
  expect(seconds()).toBeGreaterThanOrEqual(before + 4)
  // Nothing was finished here before, so nothing is promised.
  expect(time).toHaveTextContent('This can take up to an hour.')
})

test('the server prepares the photos under the status of the next step', async () => {
  server.answer = ['posing', 'Preparing the photos...']
  open()
  await title('Preparing the photos')
  expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Prepare photos')
  server.answer = ['posing', 'Finding where each photo was taken...']
  await waitFor(() => expect(screen.getByRole('listitem', { current: 'step' })).toHaveTextContent('Find cameras'))
})

test('one photo has two steps and no cameras', async () => {
  const options = { ...OPTIONS, engine: 'triposr', photo_angle: 'level', one_photo: true }
  server.jobs = [job('a', 'training', { input_count: 1, options, metrics: { ...job('a', 'training').metrics!, input_count: 1, pipeline_mode: 'triposr' } })]
  server.answer = ['training', 'Building the model with TripoSR...']
  server.onePhoto = true
  open()
  expect(await screen.findByText('Building the model with TripoSR...')).toBeVisible()
  expect(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('listitem')).toHaveLength(2)
  expect(screen.queryByText('Find cameras')).toBeNull()
  expect(screen.queryByText(/One mark on the ring/)).toBeNull()
  // Quality is about training steps, which one photo does not have.
  expect(await screen.findByText('TripoSR')).toBeVisible()
  expect(screen.queryByText('Quality')).toBeNull()
})

test('a build that waits shows what comes before it', async () => {
  server.jobs = [
    job('a', 'uploaded', { created_at: ago(2), original_filename: 'garden.jpg' }),
    job('w', 'uploaded', { created_at: ago(5), original_filename: 'shoe.jpg' }),
    job('later', 'uploaded', { created_at: ago(1), original_filename: 'cup.jpg' }),
    job('r', 'training'),
  ]
  server.answer = ['uploaded', 'Photos uploaded. Waiting to start.']
  open()
  await title('Waiting for its turn')
  expect(screen.getByText('2 builds are before it. It starts by itself.')).toBeVisible()
  const before = within(screen.getByRole('region', { name: 'Before it' })).getAllByRole('link')
  expect(before.map((link) => link.getAttribute('href'))).toEqual(['/processing/r', '/processing/w'])
  expect(before[0]).toHaveTextContent('Building in 3D, 12 min')
  await userEvent.click(screen.getByRole('button', { name: 'Cancel the build' }))
  expect(await screen.findByText(/It has not started yet\./)).toBeVisible()
})

test('a build of the same photos says whose cameras it uses', async () => {
  server.jobs = [job('a', 'training', { source_id: 'b', cameras_from: 'b' }), job('b', 'ready', { original_filename: 'buddha-head.jpg' })]
  open()
  expect(await screen.findByText('Uses the cameras of buddha-head, built with 3DGUT.')).toBeVisible()
})

test('meanwhile people can do something else', async () => {
  server.jobs.push(job('old', 'ready'))
  open()
  await screen.findByText('Step 100')
  const panel = within(screen.getByRole('region', { name: 'While it builds' }))
  expect(panel.getByText(/You can close this page, the build goes on\. Another build waits its turn\./)).toBeVisible()
  expect(panel.getByRole('link', { name: 'Start another' })).toHaveAttribute('href', '/upload')
  expect(await panel.findByRole('link', { name: 'See your scenes' })).toHaveAttribute('href', '/jobs')
})

test('without a scene of their own they can look at the demo', async () => {
  open()
  await screen.findByText('Step 100')
  expect(screen.getByRole('link', { name: 'See the demo' })).toHaveAttribute('href', '/demo')
})

test('a lost connection does not look like a failed build, and nothing on the page is lost', async () => {
  server.lines = ['step 6200 loss 0.0412']
  open()
  expect(await screen.findByText('Step 100')).toBeVisible()
  expect(await screen.findByText('step 6200 loss 0.0412')).toBeVisible()
  server.answer = null
  server.health = null
  expect(await screen.findByText(/^Your computer has not answered since \d\d:\d\d\. The build may still be running\./)).toBeVisible()
  // The list of jobs goes away with the computer. What was known stays.
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel the build' })).toBeNull())
  expect(screen.getByRole('heading', { level: 1, name: 'castle' })).toBeVisible()
  expect(screen.getByText('Step 100')).toBeVisible()
  expect(screen.getByText('step 6200 loss 0.0412')).toBeVisible()
  expect(screen.getByText('High quality, 30,000 steps')).toBeVisible()
  expect(screen.queryByText('This build failed')).toBeNull()

  server.answer = ['training', 'Step 200']
  server.health = READY
  expect(await screen.findByText('Step 200')).toBeVisible()
  // The computer is asked at once too, not only at its next turn.
  expect(await screen.findByRole('button', { name: 'Cancel the build' })).toBeVisible()
  expect(screen.queryByText(/has not answered/)).toBeNull()
}, 15000)

test('an unknown build is explained', async () => {
  server.answer = 404
  open()
  expect(await screen.findByText('This build does not exist')).toBeVisible()
  expect(screen.getByRole('link', { name: 'See all scenes' })).toHaveAttribute('href', '/jobs')
})

test('a build that cannot be loaded can be asked for again', async () => {
  server.answer = 500
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('The build could not be loaded')
  server.answer = ['training', 'Step 100']
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
  expect(await screen.findByText('Step 100')).toBeVisible()
})

test('without the computer the page asks for it, and shows the build when it is there', async () => {
  server.health = null
  server.answer = null
  open()
  expect(await screen.findByText(/^This build is on the computer that built it\. It opens here when that computer is connected/)).toBeVisible()
  server.health = READY
  server.answer = ['training', 'Step 100']
  expect(await screen.findByText('Step 100')).toBeVisible()
})

test('a private server that hides the build asks for its key', async () => {
  server.health = { ...READY, access: 'token_required' }
  server.answer = 401
  open()
  expect(await screen.findByLabelText('Access key')).toBeVisible()
})

test('visitors with the link see the build, but not its log or its buttons', async () => {
  server.health = { ...READY, access: 'local_only' }
  open()
  expect(await screen.findByText('Step 100')).toBeVisible()
  expect(await screen.findByRole('heading', { level: 1, name: 'castle' })).toBeVisible()
  expect(await screen.findByText('High quality, 30,000 steps')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Cancel the build' })).toBeNull()
  expect(screen.queryByText('Job log')).toBeNull()
  expect(asked('/api/logs') + asked('/api/jobs')).toBe(0)
})

test('Cancel asks first', async () => {
  open()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: 'Cancel the build' }))
  await user.click(await screen.findByRole('button', { name: 'Keep building' }))
  expect(sent).toEqual([])
  await user.click(screen.getByRole('button', { name: 'Cancel the build' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Cancel the build' }))
  await title('This build was cancelled')
  expect(sent).toEqual(['POST /api/cancel/a'])
  expect(screen.getByRole('button', { name: /^Build again/ })).toBeEnabled()
  expect(screen.getByRole('link', { name: 'Add other photos' })).toHaveAttribute('href', '/upload')
  // The server refuses to delete a cancelled build.
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull()
})

test('a build that was over before opens its scene at once', async () => {
  server.answer = ['ready', 'Ready for viewing and download.']
  server.jobs = [job('a', 'ready')]
  open()
  await waitFor(() => expect(place()).toBe('/view/a'))
})

/** Opens a running build and lets it finish. */
async function finish() {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  open()
  await screen.findByText('Step 100')
  server.answer = ['ready', 'Ready for viewing and download.']
  server.jobs = [job('a', 'ready')]
  await later(2500)
  await title('Your scene is ready')
}

test('a build that finishes tells so, and opens later when nobody is there', async () => {
  await finish()
  expect(await screen.findByText('Built in 22 min 2 s, from 48 photos.')).toBeVisible()
  expect(screen.getByRole('link', { name: 'Open scene' })).toHaveAttribute('href', '/view/a')
  expect(document.title).toBe('Ready: castle')
  expect(within(screen.getByRole('list', { name: 'Steps' })).getByText('COLMAP placed 46 of 48 photos.')).toBeVisible()
  expect(place()).toBe('/processing/a')
  await later(10_000)
  expect(place()).toBe('/processing/a')
  await later(11_000)
  expect(place()).toBe('/view/a')
  expect(document.title).not.toContain('Ready')
})

test.each([
  ['a key', () => fireEvent.keyDown(document.body, { key: 'ArrowDown' })],
  ['a touch', () => fireEvent.touchStart(document.body)],
  ['Stay here', () => fireEvent.click(screen.getByRole('button', { name: 'Stay here' }))],
])('nobody is taken away from a page they use: %s', async (_, sign) => {
  await finish()
  sign()
  expect(screen.queryByRole('button', { name: 'Stay here' })).toBeNull()
  await later(60_000)
  expect(place()).toBe('/processing/a')
  expect(screen.getByRole('link', { name: 'Open scene' })).toBeVisible()
})

test('somebody who did something just before it finished is not taken away either', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true })
  open()
  await screen.findByText('Step 100')
  fireEvent.wheel(document.body)
  server.answer = ['ready', 'Ready for viewing and download.']
  await later(2500)
  await title('Your scene is ready')
  expect(screen.queryByText(/It opens by itself in \d+ s/)).toBeNull()
  await later(60_000)
  expect(place()).toBe('/processing/a')
})

test('the time to open does not run in a hidden tab', async () => {
  await finish()
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
  await later(60_000)
  expect(place()).toBe('/processing/a')
  hidden.mockReturnValue(false)
  await later(21_000)
  expect(place()).toBe('/view/a')
})

const FOLDER = '/home/me/outputs/a'
const TOO_FEW = `COLMAP could not produce a sparse reconstruction from the uploaded views.
COLMAP registered 14 images but NO image pairs survived geometric verification.

You uploaded 14 images. Likely cause(s):
  - No pair of your images shared enough features to match.
    This means there is effectively no visual overlap between them.`

test('a failed build shows the whole reason, what can help, and the ways on', async () => {
  server.answer = ['failed', `${TOO_FEW}\nFiles so far: ${FOLDER}`]
  server.jobs = [job('a', 'failed', { error: TOO_FEW })]
  server.lines = ['Registering image #3']
  open()
  await title('This build failed')
  const wrong = screen.getByRole('region', { name: 'What went wrong' })
  for (const words of ['NO image pairs survived', 'effectively no visual overlap between them.', FOLDER]) expect(wrong).toHaveTextContent(words)
  expect(screen.getByText('More overlap')).toBeVisible()
  expect(await screen.findByText('Registering image #3')).toBeVisible()
  // More of the same photos cannot help, so other ones are the first way on.
  expect(screen.getByRole('link', { name: /^Add other photos/ })).toHaveAttribute('href', '/upload')
  expect(await screen.findByRole('button', { name: 'Build again' })).toBeEnabled()

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Delete' }))
  await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(place()).toBe('/jobs'))
  expect(sent).toEqual(['DELETE /api/jobs/a'])
})

test('after a restart of the server the same photos are the first way on', async () => {
  server.answer = ['failed', 'The server restarted before this job finished. Build it again to retry.']
  server.jobs = [job('a', 'failed')]
  open()
  await title('This build failed')
  await userEvent.click(await screen.findByRole('button', { name: /^Build again\s*The same 48 photos/ }))
  expect(await screen.findByRole('dialog', { name: 'Build again' })).toBeVisible()
  // There is no line of it, because the log is only in the memory of the server.
  expect(await screen.findByText(/The server has no lines of this job/)).toBeInTheDocument()
})

test('while the computer cannot build, the way on is to the computer', async () => {
  server.health = { ...READY, inference_ready: false, runtime_error: 'No CUDA' }
  server.answer = ['failed', 'Out of memory']
  server.jobs = [job('a', 'failed')]
  open()
  expect(await screen.findByRole('link', { name: /^See your computer/ })).toHaveAttribute('href', '/computer')
  // It comes with the job, which another request brings.
  expect(await screen.findByRole('button', { name: 'Build again' })).toBeDisabled()
})

test('one photo stays one photo when the server does not know it', async () => {
  // So it is for builds from before the server kept that.
  server.answer = ['failed', 'TripoSR did not write a model.']
  const options = { ...OPTIONS, engine: 'triposr', one_photo: false }
  server.jobs = [job('a', 'failed', { input_count: 1, options, metrics: { ...job('a', 'failed').metrics!, input_count: 1, pipeline_mode: 'triposr' } })]
  open()
  expect(await screen.findByText('Another photo')).toBeVisible()
  expect(await screen.findByText('TripoSR')).toBeVisible()
  expect(screen.queryByText('Quality')).toBeNull()
  expect(screen.queryByText(/overlap/)).toBeNull()
})

test('the reason of the server decides what is proposed', () => {
  const titles = (message: string, about = {}) => readProblem(message, about).tips.map((tip) => tip.title)
  expect(titles('3DGUT training was stopped, most likely because memory ran out.')).toContain('Free some memory')
  expect(titles('CUDA out of memory', { onePhoto: true })).not.toContain('A lower quality')
  expect(titles('OSError: [Errno 28] No space left on device')).toContain('Free some space')
  expect(titles('The server was stopped.')).toContain('Your photos are fine')
  expect(titles('COLMAP is not installed. Scenes need it.')).toContain('Look at the engines')
  expect(titles('Lab splats failed with exit code 1.\nFileNotFoundError: No such file', { own: true })).toContain('Try a built-in engine')
  expect(titles('TripoSR did not write a model.', { onePhoto: true })).toContain('Another photo')
  expect(readProblem(TOO_FEW)).toMatchObject({ photos: true, folder: null, output: null })
  expect(readProblem(`Lab splats failed with exit code -11.\nline 1\n  line 2\nFiles so far: ${FOLDER}`)).toMatchObject({
    reason: 'Lab splats failed with exit code -11.',
    output: 'line 1\n  line 2',
    folder: FOLDER,
  })
  // Nothing of the text is lost when its lines are joined.
  expect(readProblem(TOO_FEW).reason.replace(/\s+/g, ' ')).toBe(TOO_FEW.replace(/\s+/g, ' '))
})

test('the log of a finished build is read once', async () => {
  server.answer = ['failed', 'Out of memory']
  server.jobs = [job('a', 'failed')]
  server.lines = ['step 6200 loss 0.0412']
  vi.useFakeTimers({ shouldAdvanceTime: true })
  open()
  expect(await screen.findByText('step 6200 loss 0.0412')).toBeVisible()
  const before = asked('/api/logs')
  await later(10_000)
  expect(asked('/api/logs')).toBe(before)
  expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Job log' })).getByRole('button', { name: 'Copy' })).toBeVisible()
})

/** A browser that can notify. */
function browserSays(permission: NotificationPermission) {
  const shown: { title: string; click: () => void }[] = []
  class Fake {
    static requestPermission = vi.fn(async () => permission)
    onclick = () => undefined
    constructor(title: string) {
      shown.push({ title, click: () => this.onclick() })
    }
    close() {}
  }
  vi.stubGlobal('Notification', Fake)
  vi.stubGlobal('isSecureContext', true)
  return { shown, asks: Fake.requestPermission }
}

test('a notification comes only after somebody asked for it, and opens the scene', async () => {
  const { shown, asks } = browserSays('granted')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  open()
  const notify = await screen.findByRole('button', { name: 'Notify me', pressed: false })
  expect(asks).not.toHaveBeenCalled()
  fireEvent.click(notify)
  expect(await screen.findByRole('button', { name: 'Notify me', pressed: true })).toBeVisible()
  server.answer = ['ready', 'Ready for viewing and download.']
  await later(6000)
  expect(shown.map(({ title }) => title)).toEqual(['castle is ready'])
  act(() => shown[0].click())
  expect(place()).toBe('/view/a')
})

test.each([
  ['deleted', () => (server.answer = 404)],
  ['on another computer now', () => vi.stubGlobal('location', { ...window.location, hostname: 'app.example' }) && localStorage.setItem('scene-reconstructor.local-port', '8002')],
])('nobody waits for a build that is gone: %s', async (_, leave) => {
  const { shown } = browserSays('granted')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const { unmount } = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Notify me' }))
  expect(await screen.findByRole('button', { name: 'Notify me', pressed: true })).toBeVisible()
  unmount()
  leave()
  await later(6000)
  const before = asked('/api/status/a')
  await later(30_000)
  expect(asked('/api/status/a')).toBe(before)
  expect(shown).toEqual([])
})

test('a server that does not answer for a while does not end the wait', async () => {
  const { shown } = browserSays('granted')
  vi.useFakeTimers({ shouldAdvanceTime: true })
  const { unmount } = open()
  fireEvent.click(await screen.findByRole('button', { name: 'Notify me' }))
  await screen.findByRole('button', { name: 'Notify me', pressed: true })
  unmount()
  server.answer = null
  await later(11_000)
  server.answer = ['ready', 'Ready for viewing and download.']
  await later(6000)
  expect(shown.map(({ title }) => title)).toEqual(['castle is ready'])
})

test('it says so when the browser blocks notifications', async () => {
  const { shown } = browserSays('denied')
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Notify me' }))
  expect(await screen.findByText(/Your browser blocks notifications of this website/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Notify me', pressed: false })).toBeVisible()
  expect(shown).toEqual([])
})
