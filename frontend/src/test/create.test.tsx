import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { CHOICES_STORAGE } from '../components/create/choices'
import { forgetDraft } from '../components/create/draft'

const engine = (id: string, more = {}) => ({ id, available: true, ...more })
const READY = {
  status: 'healthy',
  inference_ready: true,
  device: 'cuda:0',
  pipeline: '3dgrut',
  runtime_error: null,
  access: 'granted',
  cutout: true,
  photo_guard: true,
  limits: { min_images: 3, max_images: 100, max_image_bytes: 1000, max_upload_bytes: 20_000 },
  engines: {
    trainers: [
      engine('3dgut', { name: '3DGUT', license: 'Apache-2.0', homepage: 'https://example.com/g' }),
      engine('brush', { available: false, reason: 'Not installed. See docs/setup.md.' }),
      engine('lab', { name: 'Lab splats', license: 'MIT', homepage: 'https://example.com/l', custom: true }),
    ],
    camera_methods: [
      engine('sift', { name: 'COLMAP', license: 'BSD-3-Clause', homepage: 'https://example.com/c' }),
      engine('aliked_lightglue'),
    ],
    object_engines: [
      engine('triposr', { name: 'TripoSR', license: 'MIT', homepage: 'https://example.com/t' }),
      engine('mine', {
        name: 'My engine',
        description: 'Made at home.',
        license: 'CC BY-NC 4.0',
        homepage: 'https://example.com/m',
        non_commercial: true,
        custom: true,
      }),
    ],
  },
}

let health: Record<string, unknown> | null
let jobs: Record<string, unknown>[]
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

/** The upload that is on its way. */
let sent: {
  url: string
  form: FormData
  upload: { onprogress?: (event: { loaded: number }) => void }
  answer: (status: number, body: unknown) => void
}[]

class FakeRequest {
  upload = {}
  status = 0
  response: unknown = null
  onload?: () => void
  onerror?: () => void
  onabort?: () => void
  private url = ''
  open(_method: string, url: string) {
    this.url = url
  }
  setRequestHeader() {}
  abort() {
    this.onabort?.()
  }
  send(form: FormData) {
    sent.push({
      url: this.url,
      form,
      upload: this.upload,
      answer: (status, body) => {
        this.status = status
        this.response = body
        this.onload?.()
      },
    })
  }
}

/** Answers media queries for a window of this width. */
function windowOf(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width: (\d+)px/.exec(query)
    return { matches: min ? width >= Number(min[1]) : false, addEventListener: () => undefined, removeEventListener: () => undefined }
  })
}

const urls = { made: 0, open: new Set<string>() }

function open(path = '/upload') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

let made = 0
const photo = (name: string, size = 10, type = 'image/jpeg') =>
  new File(['x'.repeat(size)], name, { type, lastModified: ++made })
const photos = (count: number) => Array.from({ length: count }, (_, i) => photo(`IMG_${i + 1}.jpg`))
const add = async (files: File[]) => {
  const input = await screen.findByLabelText('Photos')
  // Like dropped files, which no chooser has filtered.
  await userEvent.setup({ applyAccept: false }).upload(input, files)
}
const start = () => screen.getByRole('button', { name: /Start building|Try again|Uploading|Checking the photos/ })
const radio = (name: string) => screen.getByRole('radio', { name })

beforeEach(() => {
  health = READY
  jobs = []
  sent = []
  urls.made = 0
  urls.open.clear()
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url) => {
    const json = (body: unknown) => new Response(JSON.stringify(body))
    if (url.endsWith('/health') && health) return json(health)
    if (url.endsWith('/api/jobs')) return json({ jobs })
    if (url.endsWith('/api/drafts')) return json({ draft_id: 'd1' })
    if (url.includes('/api/logs')) return json({ cursor: 0, records: [] })
    if (url.includes('/api/status/')) return json({ job_id: 'new', status: 'uploaded', message: 'The photos are here.' })
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('XMLHttpRequest', FakeRequest)
  URL.createObjectURL = () => {
    const url = `blob:${++urls.made}`
    urls.open.add(url)
    return url
  }
  URL.revokeObjectURL = (url) => void urls.open.delete(url)
})

afterEach(() => act(forgetDraft))

test('a visitor without a server is led to the demo, and learns how to take photos', async () => {
  health = null
  open()
  expect(await screen.findByRole('heading', { name: 'No reconstruction server is connected' })).toBeVisible()
  expect(screen.getByRole('link', { name: /Explore the demo scene/ })).toHaveAttribute('href', '/demo')
  expect(screen.getByRole('button', { name: 'Check again' })).toBeVisible()
  expect(screen.getByText('Take 20 to 60 sharp photos from many sides.')).toBeVisible()
  expect(screen.getByText('A photo from above gives a leaning shape.')).toBeVisible()
  expect(screen.queryByLabelText('Photos')).toBeNull()
})

test.each([
  ['starting', { inference_ready: false }, 'Your computer is starting'],
  ['locked', { access: 'token_required' }, 'This server is private'],
  ['for its own computer only', { access: 'local_only' }, 'This server only accepts its own computer'],
  ['unable to build', { inference_ready: false, runtime_error: 'It needs an NVIDIA card.' }, 'Your computer cannot build now'],
])('a computer that is %s says so where the photos would be', async (_, change, title) => {
  health = { ...READY, ...change }
  open()
  expect(await screen.findByRole('heading', { name: title })).toBeVisible()
  expect(screen.getByText('Take 20 to 60 sharp photos from many sides.')).toBeVisible()
  if ('runtime_error' in change) {
    expect(screen.getByText('It needs an NVIDIA card.')).toBeVisible()
    expect(screen.getByRole('link', { name: 'Read the setup guide' })).toBeVisible()
  }
})

test('scenes need several photos, a model needs one', async () => {
  open()
  const user = userEvent.setup()
  await add([photo('a.jpg'), photo('b.jpg')])
  expect(start()).toBeDisabled()
  expect(start()).toHaveTextContent('Add at least 1 more photo')
  expect(radio('Difficult photos')).toBeEnabled()

  await user.click(radio('One photo'))
  expect(start()).toBeEnabled()
  expect(start()).toHaveTextContent('1 photo, Balanced, TripoSR')
  expect(screen.getAllByRole('img')).toHaveLength(1)
  expect(screen.queryByRole('radio', { name: 'Difficult photos' })).toBeNull()

  // Nothing was lost on the way.
  await user.click(radio('Many photos'))
  expect(screen.getByRole('list', { name: 'Chosen photos' }).querySelectorAll('img')).toHaveLength(2)
})

test('photos and settings go to the server, and then the build opens', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(radio('Quick'))
  await user.click(radio('Only the object'))
  await user.click(radio('Difficult photos'))
  await user.click(radio('Detailed'))
  expect(start()).toHaveTextContent('3 photos, Quick, 3DGUT')
  await user.click(start())

  const [{ url, form, upload, answer }] = sent
  expect(url).toBe('/api/upload')
  expect(form.getAll('files')).toHaveLength(3)
  expect(Object.fromEntries([...form].filter(([name]) => name !== 'files'))).toEqual({
    training_iterations: '7000',
    trainer: '3dgut',
    camera_method: 'aliked_lightglue',
    cutout: 'true',
    detail: 'detailed',
  })
  act(() => upload.onprogress?.({ loaded: 15 }))
  expect(start()).toHaveTextContent('Uploading, 50%')
  expect(screen.getByRole('progressbar', { name: 'Upload' })).toHaveValue(50)
  // Nothing can be changed or sent twice on the way.
  expect(radio('Quick')).toBeDisabled()
  expect(screen.queryByRole('button', { name: /^Remove IMG/ })).toBeNull()
  await user.click(start())
  expect(sent).toHaveLength(1)
  act(() => upload.onprogress?.({ loaded: 99 }))
  expect(start()).toHaveTextContent('Checking the photos')
  expect(screen.getByText('Checking the photos', { selector: '[role=status]' })).toBeInTheDocument()

  await act(async () => answer(200, { job_id: 'new', status: 'uploaded', message: '' }))
  await waitFor(() => expect(fetchMock.mock.calls.some(([asked]) => asked.includes('/api/status/new'))).toBe(true))
  expect(urls.open.size).toBe(0)
})

test('one photo sends its angle only to the engine that uses it', async () => {
  open('/upload?mode=one')
  const user = userEvent.setup()
  await add([photo('cup.jpg')])
  await user.click(radio('High above'))
  await user.click(start())
  expect(sent[0].form.get('photo_angle')).toBe('high')
  expect(sent[0].form.get('trainer')).toBe('triposr')
  expect(sent[0].form.get('camera_method')).toBeNull()
})

test('an upload that fails says why and can be tried again', async () => {
  open()
  await add(photos(3))
  await userEvent.click(start())
  await act(async () => sent[0].answer(429, { detail: 'Too many jobs are running.' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Too many jobs are running.')
  expect(screen.queryByRole('button', { name: 'Remove this photo' })).toBeNull()
  expect(start()).toHaveTextContent('Try again')
  await userEvent.click(start())
  expect(sent).toHaveLength(2)
  expect(screen.queryByRole('alert')).toBeNull()
})

test('the start button keeps the focus while the photos are sent, and when that fails', async () => {
  open()
  await add(photos(3))
  act(() => start().focus())
  await userEvent.keyboard('{Enter}')
  expect(start()).toHaveTextContent('Uploading')
  expect(start()).toHaveFocus()
  await act(async () => sent[0].answer(429, { detail: 'Too many jobs are running.' }))
  expect(start()).toHaveTextContent('Try again')
  expect(start()).toHaveFocus()
})

test('a photo that the server refuses is marked, stands first, and can be removed at once', async () => {
  windowOf(390)
  open()
  const user = userEvent.setup()
  await add(photos(24))
  await user.click(start())
  await act(async () => sent[0].answer(400, { detail: 'IMG_20.jpg: This is not a valid photo.' }))

  // It was behind "18 more", where nobody would find it.
  const [first] = screen.getAllByRole('button', { name: /^Remove IMG/ })
  expect(first).toHaveAccessibleName('Remove IMG_20.jpg')
  const chosen = screen.getByRole('list', { name: 'Chosen photos' })
  expect(within(first.closest('li')!).getByText('Refused')).toBeVisible()
  expect(within(chosen).getAllByText('Refused')).toHaveLength(1)

  await user.click(screen.getByRole('button', { name: 'Remove this photo' }))
  expect(within(chosen).queryByText('Refused')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  expect(start()).toHaveTextContent('Start building')
  expect(start()).toHaveTextContent('23 photos')
  expect(start()).toHaveFocus()
  await user.click(start())
  expect(sent[1].form.getAll('files').map((file) => (file as File).name)).not.toContain('IMG_20.jpg')
})

test('the photos and the upload stay when another page is opened', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /Start building/ })).toBeNull())
  await user.click(screen.getByRole('link', { name: 'Create' }))
  await user.click(await screen.findByRole('button', { name: /Start building/ }))

  // The build does not pull somebody out of another page.
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /Uploading/ })).toBeNull())
  await act(async () => sent[0].answer(200, { job_id: 'new', status: 'uploaded', message: '' }))
  expect(fetchMock.mock.calls.some(([asked]) => asked.includes('/api/status/'))).toBe(false)
  expect(urls.open.size).toBe(0)
})

test('other pages say how far the upload is, and lead back to it', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(4))
  await user.click(start())
  expect(screen.queryByRole('link', { name: /^Uploading/ })).toBeNull()
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  act(() => sent[0].upload.onprogress?.({ loaded: 20 }))
  await user.click(await screen.findByRole('link', { name: 'Uploading, 50%' }))
  expect(await screen.findByRole('button', { name: /^Uploading, 50%/ })).toBeVisible()
  expect(screen.queryByRole('link', { name: /^Uploading/ })).toBeNull()
})

test('an upload that fails on another page is said there, until somebody has read why', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(start())
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  await screen.findByRole('link', { name: 'Uploading, 0%' })
  await act(async () => sent[0].answer(422, { detail: 'IMG_1.jpg looks like nudity.' }))
  expect(await screen.findByText('The upload failed')).toHaveAttribute('role', 'alert')

  await user.click(screen.getByRole('link', { name: 'The upload failed' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('IMG_1.jpg looks like nudity.')
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  await waitFor(() => expect(screen.queryByText(/looks like nudity/)).toBeNull())
  expect(screen.queryByRole('link', { name: 'The upload failed' })).toBeNull()
})

test('after an upload on another page the new build is in the bar at once', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(start())
  await user.click(screen.getByRole('link', { name: 'Viewer' }))
  await screen.findByRole('link', { name: 'Uploading, 0%' })
  jobs = [{ job_id: 'new', status: 'uploaded', original_filename: 'garden.jpg', created_at: new Date().toISOString() }]
  await act(async () => sent[0].answer(200, { job_id: 'new', status: 'uploaded', message: '' }))
  expect(await screen.findByRole('link', { name: /^garden/ })).toHaveAttribute('href', '/processing/new')
})

test('an upload can be stopped until everything was sent, and the photos stay', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(start())
  expect(screen.queryByRole('button', { name: 'Remove all' })).toBeNull()
  await user.click(screen.getByRole('button', { name: /^Stop ?the upload/ }))
  await waitFor(() => expect(start()).toHaveTextContent('Start building'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(screen.getAllByRole('button', { name: /^Remove IMG/ })).toHaveLength(3)

  await user.click(start())
  act(() => sent[1].upload.onprogress?.({ loaded: 30 }))
  expect(screen.getByRole('button', { name: /^Stop ?the upload/ })).toBeDisabled()
})

test('files that cannot be used are left out with the reason', async () => {
  open()
  const twice = photo('a.jpg')
  await add([twice, photo('IMG_1.HEIC', 10, ''), photo('big.jpg', 1001), photo('notes.pdf', 10, 'application/pdf'), photo('none.jpg', 0)])
  const alert = await screen.findByRole('alert')
  expect(alert).toHaveTextContent('IMG_1.HEIC is a HEIC photo. Save it as JPG first.')
  expect(alert).toHaveTextContent('big.jpg is larger than 1000 B.')
  expect(alert).toHaveTextContent('notes.pdf is not a JPG, PNG or WebP photo.')
  expect(alert).toHaveTextContent('none.jpg is an empty file.')
  expect(screen.getAllByRole('button', { name: /^Remove / }).map((button) => button.getAttribute('aria-label') ?? button.textContent)).toEqual([
    'Remove all',
    'Remove a.jpg',
  ])

  await add([twice, photo('b.jpg')])
  expect(await screen.findByText('1 photo was here already.')).toBeVisible()
  expect(screen.getAllByRole('button', { name: /^Remove .*jpg/ })).toHaveLength(2)

  await userEvent.click(screen.getByRole('button', { name: 'Close this message' }))
  expect(screen.queryByRole('alert')).toBeNull()
})

test('the limits come from the server', async () => {
  health = { ...READY, limits: { min_images: 2, max_images: 4, max_image_bytes: 1000, max_upload_bytes: 1500 } }
  open()
  expect(await screen.findByText('2 to 4 photos become one scene.')).toBeVisible()
  await add(photos(6))
  expect(await screen.findByRole('alert')).toHaveTextContent('2 photos were left out. One scene takes 4 at most.')
  expect(screen.queryByRole('button', { name: 'Add photos' })).toBeNull()

  await userEvent.click(screen.getByRole('button', { name: 'Remove all' }))
  await add([photo('a.jpg', 900), photo('b.jpg', 900)])
  expect(start()).toBeDisabled()
  expect(start()).toHaveTextContent('Remove some photos.')
})

test('photos can be removed one by one with the keyboard, or all at once and brought back', async () => {
  open()
  const user = userEvent.setup()
  await add(photos(3))
  await user.click(screen.getByRole('button', { name: 'Remove IMG_2.jpg' }))
  expect(screen.getByRole('button', { name: 'Remove IMG_3.jpg' })).toHaveFocus()
  expect(urls.open.size).toBe(2)

  await user.click(screen.getByRole('button', { name: 'Remove all' }))
  expect(urls.open.size).toBe(0)
  expect(screen.getByRole('button', { name: /^Add photos/ })).toHaveFocus()
  expect(start()).toHaveTextContent('Add at least 3 photos')
  await user.click(screen.getByRole('button', { name: 'Bring back' }))
  expect(screen.getAllByRole('button', { name: /^Remove IMG/ })).toHaveLength(2)
})

test('the sheet is always full, and after the first page only the last row is filled up', async () => {
  open()
  const places = () => within(screen.getByRole('list', { name: 'Chosen photos' })).getAllByRole('listitem', { hidden: true }).length
  await add(photos(1))
  expect(places()).toBe(25)
  await add(photos(23))
  expect(places()).toBe(25)
  await add(photos(1))
  expect(places()).toBe(30)
})

test('files that are dragged over the page can be dropped anywhere, and pasted', async () => {
  open()
  await screen.findByRole('button', { name: /^Add photos/ })
  const data = (files: File[]) => ({ types: ['Files'], files, items: files.map((file) => ({ kind: 'file', type: file.type, getAsFile: () => file })) })
  const area = screen.getByText('Drop your photos here').closest('[role=presentation]')!
  expect(area).toHaveClass('hidden')
  fireEvent.dragEnter(screen.getByRole('heading', { name: 'Settings' }), { dataTransfer: data([photo('a.jpg')]) })
  expect(area).not.toHaveClass('hidden')
  fireEvent.drop(area, { dataTransfer: data([photo('a.jpg'), photo('b.jpg')]) })
  await waitFor(() => expect(start()).toHaveTextContent('Add at least 1 more photo'))
  expect(area).toHaveClass('hidden')
  fireEvent.paste(document.body, { clipboardData: data([photo('image.png', 10, 'image/png')]) })
  await waitFor(() => expect(start()).toBeEnabled())
})

test('engines people add are offered with their licence', async () => {
  open('/upload?mode=one')
  const user = userEvent.setup()
  await user.click(await screen.findByRole('button', { name: /^Change ?engine/ }))
  const dialog = screen.getByRole('dialog', { name: 'Engine for one photo' })
  expect(within(dialog).getByText('Yours')).toBeVisible()
  expect(within(dialog).getByRole('link', { name: 'Describe an engine' })).toHaveAttribute('href', '/engines/new')
  await user.click(within(dialog).getByText('My engine'))
  await user.click(within(dialog).getByRole('button', { name: 'Use My engine' }))

  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Yours')).toBeVisible()
  expect(screen.getByText(/For non-commercial use only/)).toBeVisible()
  expect(screen.getByRole('link', { name: 'CC BY-NC 4.0' })).toHaveAttribute('href', 'https://example.com/m')
  // This engine does not ask where the camera was.
  expect(screen.queryByRole('radiogroup', { name: 'Camera angle' })).toBeNull()
})

test('an address chooses the engine, and the way to build with it', async () => {
  open('/upload?engine=mine')
  expect(await screen.findByRole('radio', { name: 'One photo' })).toBeChecked()
  expect(screen.getByText('My engine')).toBeVisible()
})

test.each([
  ['brush', 'Brush cannot be used now. Not installed. See docs/setup.md. 3DGUT is chosen instead.'],
  ['nerf', 'There is no engine “nerf” on this computer. 3DGUT is chosen instead.'],
])('an address with an engine that cannot be used is explained: %s', async (id, text) => {
  open(`/upload?engine=${id}`)
  expect(await screen.findByRole('alert')).toHaveTextContent(text)
  expect(screen.getByRole('link', { name: 'See the engines' })).toHaveAttribute('href', '/engines')
  expect(screen.getByText('3DGUT')).toBeVisible()
})

test('the last settings are remembered, but an engine that is gone is not chosen', async () => {
  const { unmount } = open()
  const user = userEvent.setup()
  await user.click(await screen.findByRole('radio', { name: 'Ultra' }))
  await user.click(screen.getByRole('button', { name: /^Change ?engine/ }))
  await user.click(within(screen.getByRole('dialog')).getByText('Lab splats'))
  await user.click(screen.getByRole('button', { name: 'Use Lab splats' }))
  unmount()

  const again = open()
  expect(await screen.findByText('Lab splats')).toBeVisible()
  expect(radio('Ultra')).toBeChecked()
  again.unmount()

  health = { ...READY, engines: { ...READY.engines, trainers: READY.engines.trainers.slice(0, 1) } }
  const without = open()
  expect(await screen.findByText('3DGUT')).toBeVisible()
  expect(screen.queryByText('Lab splats')).toBeNull()
  without.unmount()

  localStorage.setItem(CHOICES_STORAGE, '{"quality":"99","keep":')
  open()
  expect(await screen.findByRole('radio', { name: 'High quality' })).toBeChecked()
})

const CARDS = [
  { id: 'cuda:0', kind: 'gpu', name: 'NVIDIA RTX A3000 Laptop GPU', memory_bytes: 6 * 1024 ** 3 },
  { id: 'cpu', kind: 'cpu', name: 'Intel(R) Core(TM) i7-11800H @ 2.30GHz', cores: 16 },
]
const onCards = {
  ...READY,
  devices: CARDS,
  engines: {
    ...READY.engines,
    trainers: [
      { ...READY.engines.trainers[0], devices: ['cuda:0'] },
      { ...READY.engines.trainers[2], devices: ['cuda:0', 'cpu'] },
    ],
  },
}

test('a build computes on the chosen device, when its engine can use it', async () => {
  health = onCards
  const { unmount } = open()
  const user = userEvent.setup()
  // 3DGUT only works on the card, so there is nothing to choose.
  expect(await screen.findByText('3DGUT')).toBeVisible()
  expect(screen.queryByText('Compute on')).toBeNull()

  await user.click(screen.getByRole('button', { name: /^Change ?engine/ }))
  await user.click(within(screen.getByRole('dialog')).getByText('Lab splats'))
  await user.click(screen.getByRole('button', { name: 'Use Lab splats' }))
  expect(radio('Automatic')).toBeChecked()
  expect(radio('RTX A3000')).toBeVisible()
  await user.click(radio('Processor'))
  expect(screen.getByTitle(/Takes many times longer/)).toBeVisible()
  await add(photos(3))
  await user.click(start())
  expect(sent[0].form.get('device')).toBe('cpu')
  unmount()

  // The card and the choice of another day.
  open()
  expect(await screen.findByRole('radio', { name: 'Processor' })).toBeChecked()
})

test('a device that is gone is not sent', async () => {
  localStorage.setItem(CHOICES_STORAGE, '{"many":"lab","device":"cuda:7"}')
  health = onCards
  open()
  expect(await screen.findByRole('radio', { name: 'Automatic' })).toBeChecked()
  await add(photos(3))
  await userEvent.click(start())
  expect(sent[0].form.has('device')).toBe(false)
})

const OWN = [
  { name: 'sh_degree', label: 'Colour detail', type: 'integer', min: 0, max: 3, default: 2, description: 'More takes more memory.' },
  { name: 'mode', label: 'Strategy', type: 'choice', choices: ['default', 'mcmc'], default: 'default' },
  { name: 'masks', label: 'Use masks', type: 'switch', default: false },
]

test('the settings of an own engine are checked, sent and remembered', async () => {
  const [first, , lab] = READY.engines.trainers
  health = { ...READY, engines: { ...READY.engines, trainers: [first, { ...lab, options: OWN }] } } as typeof health
  const builtIn = open()
  expect(await screen.findByText('3DGUT')).toBeVisible()
  expect(screen.queryByRole('button', { name: /^Engine settings/ })).toBeNull()
  builtIn.unmount()

  const { unmount } = open('/upload?engine=lab')
  const user = userEvent.setup()
  const row = await screen.findByRole('button', { name: /^Engine settings/ })
  expect(row).toHaveTextContent('Usual')
  await user.click(row)
  const dialog = screen.getByRole('dialog', { name: 'Engine settings' })
  const detail = within(dialog).getByLabelText('Colour detail')
  await user.clear(detail)
  await user.type(detail, '2 --x{Enter}')
  expect(within(dialog).getByRole('alert')).toHaveTextContent('Write a whole number from 0 to 3.')
  await waitFor(() => expect(detail).toHaveFocus())
  await user.clear(detail)
  await user.type(detail, '3')
  await user.click(within(dialog).getByRole('checkbox', { name: /Use masks/ }))
  await user.click(within(dialog).getByRole('button', { name: 'Use them' }))
  expect(row).toHaveTextContent('Colour detail 3, Use masks On')

  await add(photos(3))
  await user.click(start())
  expect(JSON.parse(String(sent[0].form.get('engine_options')))).toEqual({ sh_degree: 3, mode: 'default', masks: true })
  unmount()

  // Another day the engine has lost a setting, and takes less of another one.
  health = { ...READY, engines: { ...READY.engines, trainers: [first, { ...lab, options: [{ ...OWN[0], max: 2 }, OWN[1]] }] } } as typeof health
  open('/upload?engine=lab')
  expect(await screen.findByRole('button', { name: /^Engine settings/ })).toHaveTextContent('Usual')
})

test('settings that this computer does not offer are left out', async () => {
  health = {
    ...READY,
    cutout: false,
    photo_guard: false,
    engines: { trainers: READY.engines.trainers.slice(0, 1), camera_methods: READY.engines.camera_methods.slice(0, 1), object_engines: [] },
  }
  open()
  const user = userEvent.setup()
  expect(await screen.findByRole('radiogroup', { name: 'Quality' })).toBeVisible()
  expect(screen.queryByRole('radiogroup', { name: 'What to keep' })).toBeNull()
  expect(screen.queryByRole('radiogroup', { name: 'Photo matching' })).toBeNull()
  expect(screen.getByRole('link', { name: 'BSD-3-Clause' })).toHaveAttribute('href', 'https://example.com/c')
  expect(screen.queryByText('Photos with nudity or sexual content.')).toBeNull()

  await user.click(radio('One photo'))
  expect(screen.getByRole('heading', { name: 'No engine for one photo is ready' })).toBeVisible()
  expect(start()).toBeDisabled()
})

test('a backend from before engines still builds scenes', async () => {
  health = { status: 'healthy', inference_ready: true, access: 'granted' }
  open()
  await add(photos(3))
  await userEvent.click(start())
  expect(sent[0].form.get('trainer')).toBeNull()
  expect(sent[0].form.get('training_iterations')).toBe('30000')
})

test('on a phone the settings are rows with a sheet, and all photos have one too', async () => {
  windowOf(390)
  open()
  const user = userEvent.setup()
  await add(photos(24))
  expect(screen.getAllByRole('button', { name: /^Remove IMG/ })).toHaveLength(6)
  await user.click(screen.getByRole('button', { name: '18 more' }))
  const all = screen.getByRole('dialog', { name: '24 photos' })
  // A finger cannot ask for the tip of a picture, so the names are there to read.
  expect(within(all).getByText('IMG_20.jpg')).toBeVisible()
  await user.click(within(all).getByRole('button', { name: 'Remove IMG_20.jpg' }))
  expect(screen.getByRole('dialog', { name: '23 photos' })).toBeVisible()
  await user.click(within(all).getByRole('button', { name: 'Done' }))

  await user.click(screen.getByRole('button', { name: /^Quality/ }))
  const sheet = screen.getByRole('dialog', { name: 'Quality' })
  await user.click(within(sheet).getByRole('radio', { name: 'Ultra' }))
  await user.click(within(sheet).getByRole('button', { name: 'Done' }))
  expect(screen.getByRole('button', { name: /^Quality/ })).toHaveTextContent('Ultra')
  expect(start()).toHaveTextContent('23 photos, Ultra, 3DGUT')
})

test('a scene is measured with photos that are kept out, when the computer can do that', async () => {
  const before = open()
  await screen.findByText('3DGUT')
  expect(screen.queryByText('Measure the scene')).toBeNull()
  before.unmount()

  health = { ...READY, limits: { min_images: 3, max_images: 100, max_image_bytes: 1e7, max_upload_bytes: 1e9, min_images_to_measure: 12 } } as typeof health
  const one = open('/upload?mode=one')
  expect(await screen.findByText('GLB model')).toBeVisible()
  expect(screen.queryByText('Measure the scene')).toBeNull()
  one.unmount()

  const { unmount } = open()
  const user = userEvent.setup()
  const box = await screen.findByRole('checkbox', { name: /Measure the scene/ })
  expect(box).not.toBeChecked()
  expect(screen.getByText('3 to 100 photos become one scene.')).toBeVisible()
  await user.click(box)
  expect(screen.getByText('12 to 100 photos become one scene.')).toBeVisible()
  await add(photos(11))
  expect(screen.getByText('Add at least 1 more photo')).toBeVisible()
  await add([photo('last.jpg')])
  await user.click(start())
  expect(sent[0].form.get('measure')).toBe('true')
  unmount()
  // It is remembered.
  open()
  expect(await screen.findByRole('checkbox', { name: /Measure the scene/ })).toBeChecked()
})
