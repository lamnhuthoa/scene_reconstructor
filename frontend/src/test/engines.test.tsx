import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, expect, test, vi } from 'vitest'
import App from '../App'
import { EngineOption } from '../types'

const engine = (id: string, more: Partial<EngineOption> = {}): EngineOption => ({
  id,
  available: true,
  reason: null,
  name: id,
  description: '',
  license: 'MIT',
  homepage: `https://example.com/${id}`,
  non_commercial: false,
  custom: false,
  ...more,
})
const LAB = engine('lab_splats', { name: 'Lab splats', description: 'Our own trainer.', custom: true })
const health = (own: EngineOption[] = [], more: Record<string, unknown> = {}) => ({
  status: 'healthy',
  inference_ready: true,
  access: 'granted',
  device: 'cuda:0',
  runtime_error: null,
  engines: {
    trainers: [
      engine('3dgut', { name: '3DGUT', license: 'Apache-2.0' }),
      engine('brush', { available: false, reason: 'Brush is not installed. Set BRUSH_PATH to its program.' }),
      ...own,
    ],
    camera_methods: [engine('sift', { name: 'COLMAP', license: 'BSD-3-Clause' })],
    object_engines: [
      engine('triposr', { name: 'TripoSR' }),
      engine('triposg', { name: 'TripoSG', available: false, reason: 'Not installed. See docs/setup.md.', non_commercial: true }),
    ],
  },
  engine_folder: '/home/me/app/engines',
  engine_problems: [],
  ...more,
})
const job = (id: string, engineId: string) => ({
  job_id: id,
  status: 'ready',
  original_filename: `${id}.jpg`,
  created_at: '2026-12-28T08:00:00Z',
  input_count: 20,
  files: {},
  metrics: { pipeline_mode: engineId },
  error: null,
  thumbnail: null,
  ply_bytes: null,
  has_artifact: true,
})

type Reply = { status?: number; body: unknown } | undefined
let now: () => Reply
let refreshed: () => Reply
let jobs: unknown[]
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()

function open(path = '/engines') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  )
}

/** Answers media queries for a window of this width. */
function windowOf(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width: (\d+)px/.exec(query)
    return { matches: min ? width >= Number(min[1]) : false, addEventListener: () => undefined, removeEventListener: () => undefined }
  })
}

const row = async (name: string) => (await screen.findByText(name, { selector: 'li span' })).closest('li')!
const check = async () => userEvent.click(await screen.findByRole('button', { name: 'Check again' }))

beforeEach(() => {
  now = () => ({ body: health([LAB]) })
  refreshed = () => now()
  jobs = []
  fetchMock.mockReset()
  fetchMock.mockImplementation(async (url, init) => {
    let reply: Reply
    if (url.endsWith('/api/engines/refresh') && init?.method === 'POST') reply = refreshed()
    else if (url.endsWith('/health')) reply = now()
    else if (url.endsWith('/api/jobs')) reply = { body: { jobs } }
    if (!reply) throw new TypeError('Failed to fetch')
    return new Response(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body), { status: reply.status ?? 200 })
  })
  vi.stubGlobal('fetch', fetchMock)
})

/* The list */

test('every engine stands in its group, with its licence and what is missing', async () => {
  open()
  const lab = await row('Lab splats')
  const scenes = screen.getByRole('region', { name: 'Scenes from many photos' })
  // Own engines come first, because this page is for them.
  await waitFor(() =>
    expect(within(scenes).getAllByRole('listitem').map((item) => item.querySelector('span')?.textContent)).toEqual([
      'Lab splatsYours',
      '3DGUT',
      'Brush',
    ]),
  )
  expect(lab).toHaveTextContent('Our own trainer.')
  expect(lab).toHaveTextContent('Ready')
  expect(within(lab).getByRole('link', { name: 'MIT' })).toHaveAttribute('href', 'https://example.com/lab_splats')

  const brush = await row('Brush')
  expect(brush).toHaveTextContent('Not ready')
  expect(brush).toHaveTextContent('Brush is not installed. Set BRUSH_PATH to its program.')
  expect(within(brush).queryByRole('link', { name: /Use it/ })).toBeNull()

  const one = await row('TripoSG')
  expect(one).toHaveTextContent('For non-commercial use only')
  expect(within(one).getByRole('link', { name: 'docs/setup.md' })).toHaveAttribute('href', expect.stringContaining('setup.md'))
  expect(screen.getByRole('region', { name: 'Finding the cameras' })).toHaveTextContent('StandardCOLMAP')
})

test('an engine leads to Create, and to its scenes when there are any', async () => {
  jobs = [job('a', 'lab_splats'), { ...job('b', 'x'), metrics: null, options: { engine: 'triposg' } }]
  open()
  const lab = await row('Lab splats')
  expect(await within(lab).findByRole('link', { name: 'Use it, Lab splats' })).toHaveAttribute('href', '/upload?engine=lab_splats')
  expect(await within(lab).findByRole('link', { name: 'Show its scenes, Lab splats' })).toHaveAttribute('href', '/jobs?engine=lab_splats')
  expect(within(await row('3DGUT')).queryByRole('link', { name: /Show its scenes/ })).toBeNull()
  // It cannot be used any more, but its scenes are still there.
  expect(within(await row('TripoSG')).getByRole('link', { name: /Show its scenes/ })).toHaveAttribute('href', '/jobs?engine=triposg')
  // The way to find cameras is a setting of its own on the Create page.
  expect(within(screen.getByRole('region', { name: 'Finding the cameras' })).queryByRole('link', { name: /Use it/ })).toBeNull()
})

test('without a computer the page shows the built-in engines, and how to connect', async () => {
  now = () => undefined
  open()
  expect(await screen.findAllByText('Runs on your computer')).toHaveLength(7)
  expect(screen.queryByText('Ready')).toBeNull()
  expect(screen.queryByRole('link', { name: /Use it/ })).toBeNull()
  expect(await row('TripoSG')).toHaveTextContent('For non-commercial use only')
  expect(screen.getByRole('heading', { name: 'Connect your computer' })).toBeVisible()
  expect(screen.queryByText('The engines folder')).toBeNull()
  expect(screen.getByRole('link', { name: /Describe an engine/ })).toHaveAttribute('href', '/engines/new')
  expect(screen.getByText('Add only what you trust.')).toBeVisible()
})

test('a page of a static host is not a computer', async () => {
  now = () => ({ body: '<!DOCTYPE html>' })
  open()
  expect(await screen.findAllByText('Runs on your computer')).toHaveLength(7)
})

test('a locked server shows its engines and asks for the key', async () => {
  now = () => ({ body: health([LAB], { access: 'token_required', engine_folder: null }) })
  open()
  expect(await row('Lab splats')).toHaveTextContent('Ready')
  expect(screen.getByLabelText('Access key')).toBeVisible()
  // The key comes first, because the steps need it.
  const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)
  expect(headings.indexOf('Unlock')).toBe(headings.indexOf('Add your own engine') - 1)
  expect(screen.queryByRole('link', { name: /Use it/ })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
})

test('a server for its own computer only says so', async () => {
  now = () => ({ body: health([LAB], { access: 'local_only', engine_folder: null }) })
  open()
  expect(await screen.findByText(/This server only accepts its own computer/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Check again' })).toBeNull()
})

test('while the computer starts nothing is called missing', async () => {
  const starting = health()
  for (const group of Object.values(starting.engines)) {
    for (const item of group) Object.assign(item, { available: false, reason: 'The server is still starting.' })
  }
  now = () => ({ body: { ...starting, inference_ready: false } })
  open()
  const button = await screen.findByRole('button', { name: 'Your computer is starting' })
  expect(screen.getAllByText('Checking').length).toBeGreaterThanOrEqual(5)
  expect(screen.queryByText('Not ready')).toBeNull()
  await userEvent.click(button)
  expect(fetchMock.mock.calls.some(([url]) => url.endsWith('/refresh'))).toBe(false)
})

test('nothing shows until its place is known, but not longer than a second', async () => {
  now = () => ({ body: health([LAB]) })
  const answers = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation((url, init) => (url.endsWith('/api/jobs') ? new Promise(() => undefined) : answers(url, init)))
  open()
  await row('Lab splats')
  const list = screen.getByRole('region', { name: 'Engines' })
  expect(list).toHaveClass('invisible')
  await waitFor(() => expect(list).not.toHaveClass('invisible'), { timeout: 2000 })
})

test('a backend that does not list its engines yet still gets a full page', async () => {
  now = () => ({ body: { status: 'healthy', inference_ready: true, device: 'cuda:0', pipeline: '3dgrut' } })
  open()
  expect(await screen.findByRole('button', { name: 'Check again' })).toBeVisible()
  expect(screen.getAllByText('Runs on your computer')).toHaveLength(7)
  expect(screen.queryByText('Try the example')).toBeNull()
})

/* Adding one */

test('says where the folder is, and offers the example until there is an own engine', async () => {
  now = () => ({ body: health() })
  open()
  expect(await screen.findByText('/home/me/app/engines')).toBeVisible()
  expect(screen.getByRole('heading', { name: 'Try the example' })).toBeVisible()
  expect(screen.getByText('cp -r engines/examples/relief engines/relief')).toBeVisible()
})

test('Check again finds a new engine, and the whole app knows it', async () => {
  let body = health()
  now = () => ({ body })
  refreshed = () => {
    body = health([LAB])
    return { body }
  }
  open()
  await check()
  expect(await screen.findByText('Found 1 new engine: Lab splats.')).toBeVisible()
  const lab = await row('Lab splats')
  expect(lab).toHaveTextContent('New')
  expect(within(lab).getByRole('link', { name: /Use it/ })).toBeVisible()
  expect(screen.queryByText('Try the example')).toBeNull()

  await check()
  expect(await screen.findByText(/Nothing changed in the list/)).toBeVisible()
  expect(await row('Lab splats')).not.toHaveTextContent('New')
})

test.each<[string, ReturnType<typeof health>, ReturnType<typeof health>, string]>([
  [
    'two new ones, one of them not ready',
    health(),
    health([LAB, engine('b', { name: 'B', custom: true, available: false, reason: 'B needs an NVIDIA GPU with CUDA.' })]),
    'Found 2 new engines: Lab splats, B. Not ready yet: B.',
  ],
  ['one that is gone', health([LAB]), health(), 'No longer there: Lab splats.'],
  ['one that works now', health([{ ...LAB, available: false, reason: 'No program.' }]), health([LAB]), 'Ready now: Lab splats.'],
  ['one that stopped to work', health([LAB]), health([{ ...LAB, available: false }]), 'Cannot be used any more: Lab splats.'],
  ['another licence', health([LAB]), health([{ ...LAB, license: 'GPL-3.0' }]), 'Changed: Lab splats.'],
  [
    'a description with a mistake',
    health([LAB]),
    health([LAB], { engine_problems: [{ folder: 'nerf', problem: 'license is missing' }] }),
    '1 description could not be read, see below.',
  ],
  [
    'a mistake that is gone',
    health([LAB], { engine_problems: [{ folder: 'nerf', problem: 'license is missing' }] }),
    health([LAB]),
    'Solved or removed: nerf.',
  ],
])('Check again tells what changed: %s', async (_, before, after, text) => {
  let body = before
  now = () => ({ body })
  refreshed = () => {
    body = after
    return { body }
  }
  open()
  await check()
  expect(await screen.findByText(text)).toBeVisible()
})

test('descriptions that could not be read are listed with their folder and the reason', async () => {
  now = () => ({
    body: health([LAB], {
      engine_problems: [
        { folder: 'nerf-test', problem: 'command must use {output}' },
        { folder: 'two', problem: 'the id lab_splats is also used in engines/lab. Give one of them another id.' },
      ],
    }),
  })
  open()
  const panel = (await screen.findByRole('heading', { name: '2 could not be read' })).closest('section')!
  expect(within(panel).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
    'engines/nerf-testcommand must use {output}',
    'engines/twothe id lab_splats is also used in engines/lab. Give one of them another id.',
  ])
})

test.each<[string, Reply, RegExp]>([
  ['an older backend', { status: 404, body: { detail: 'Not Found' } }, /Restart the backend to find new ones/],
  ['the words of the server', { status: 503, body: { detail: 'The server is still starting. Try again in a moment.' } }, /still starting/],
  ['an error without words', { status: 500, body: 'x' }, /Could not check the engines again/],
  ['no answer', undefined, /did not answer/],
])('a check that fails says why: %s', async (_, reply, text) => {
  refreshed = () => reply
  open()
  await check()
  expect(await screen.findByText(text)).toBeVisible()
  // It can be tried again.
  expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled()
})

/* Describing one */

const file = () => screen.getByLabelText('The file').textContent
const field = (label: string) => screen.getByLabelText<HTMLInputElement>(label, { selector: 'input, textarea' })
const field2 = (label: string) => screen.getByLabelText(label, { selector: 'select' })
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } })

async function describeIt() {
  now = () => undefined
  open('/engines/new')
  await screen.findByRole('heading', { name: 'engine.toml' })
}

function fillIn() {
  type('Name', 'Lab splats')
  type('Command', '{python}\ntrain.py\n{dataset}\n{output}\n{steps}')
  type('Result', 'scene.ply')
  type('Licence', 'MIT')
  type('Web page', 'https://example.com')
}

test('the file is written while you type, and asks for nothing before that', async () => {
  await describeIt()
  expect(screen.queryByRole('alert')).toBeNull()
  fillIn()
  expect(file()).toContain('id = "lab_splats"')
  expect(file()).toContain('name = "Lab splats"')
  expect(file()).toContain('  "{dataset}",')
  expect(screen.getByRole('button', { name: /^Download/ })).toHaveTextContent('engines/lab-splats')
  // Nothing of it was sent.
  expect(fetchMock.mock.calls.every(([url]) => url.endsWith('/health'))).toBe(true)
})

test('the id follows the name until it gets one of its own', async () => {
  await describeIt()
  type('Name', 'One')
  expect(field('Id')).toHaveValue('one')
  type('Id', 'mine')
  type('Name', 'Two')
  expect(field('Id')).toHaveValue('mine')
})

test('shows what is missing at the fields, and goes to the first one', async () => {
  await describeIt()
  const action = screen.getByRole('button', { name: /Show what is missing/ })
  expect(action).toHaveTextContent('It needs: name, command, result, licence, web page')
  await userEvent.click(action)
  expect(field('Name')).toHaveFocus()
  expect(field('Name')).toBeInvalid()
  expect(screen.getByText('Give it a name.')).toBeVisible()
  expect(screen.getByText('Name the file that your program writes.')).toBeVisible()

  fillIn()
  expect(screen.queryByRole('alert')).toBeNull()
  type('Web page', 'example.com')
  expect(field('Web page')).toHaveAccessibleDescription('Start with https:// or http://.')
  expect(screen.getByRole('button', { name: /Show what to fix/ })).toHaveTextContent('Not right yet: web page')
})

test('a mistake is shown when you leave the field, not while you write', async () => {
  await describeIt()
  const user = userEvent.setup()
  await user.type(field('Web page'), 'exam')
  expect(field('Web page')).toBeValid()
  await user.tab()
  expect(field('Web page')).toBeInvalid()
  await user.clear(field('Web page'))
  await user.type(field('Web page'), 'https://a.b')
  expect(field('Web page')).toBeValid()
})

test('the lines of the field with the focus are marked in the file', async () => {
  await describeIt()
  fillIn()
  act(() => field('Command').focus())
  const marked = [...screen.getByLabelText('The file').querySelectorAll('[data-line]')].filter((line) => line.className.includes('bg-tint-2'))
  expect(marked.map((line) => line.getAttribute('data-line'))).toEqual(['command'])
})

test('a word goes to where the cursor is', async () => {
  await describeIt()
  const user = userEvent.setup()
  type('Command', 'run\n--out=\nlast')
  const command = field('Command') as unknown as HTMLTextAreaElement
  // Nobody was in the field yet, so it becomes the next argument.
  await user.click(screen.getByRole('button', { name: '{steps}' }))
  expect(command).toHaveValue('run\n--out=\nlast\n{steps}')
  expect(command).toHaveFocus()

  command.setSelectionRange(10, 10)
  await user.click(screen.getByRole('button', { name: '{output}' }))
  expect(command).toHaveValue('run\n--out={output}\nlast\n{steps}')
  expect(command.selectionStart).toBe(18)
})

test.each<[string, string, number, string, string]>([
  ['an empty field', '', 0, '{python}', '{python}'],
  ['another word', '{python}', 8, '{dataset}', '{python}\n{dataset}'],
  ['an argument', '{python}\ntrain.py', 17, '{dataset}', '{python}\ntrain.py\n{dataset}'],
  ['the next line', 'a\nb', 1, '{dataset}', 'a\n{dataset}\nb'],
  ['what follows it', 'train.py', 0, '{python}', '{python}\ntrain.py'],
  ['a path that goes on', 'a\n/model.glb', 2, '{output}', 'a\n{output}/model.glb'],
  ['a quote', 'a\n--name="', 10, '{steps}', 'a\n--name="{steps}'],
])('a word stays an argument of its own: beside %s', async (_, text, cursor, word, result) => {
  await describeIt()
  type('Command', text)
  const command = field('Command')
  command.focus()
  command.setSelectionRange(cursor, cursor)
  await userEvent.click(screen.getByRole('button', { name: word }))
  expect(command).toHaveValue(result)
})

test('a whole command line can be split into arguments', async () => {
  await describeIt()
  type('Command', 'python train.py --data "{dataset}"')
  expect(screen.getByText(/Line 1 has spaces/)).toBeVisible()
  await userEvent.click(screen.getByRole('button', { name: 'Split it' }))
  expect(field('Command')).toHaveValue('python\ntrain.py\n--data\n{dataset}')
  expect(screen.queryByText(/has spaces/)).toBeNull()
  // It can be read like this, but it is worth knowing.
  type('Command', 'python\ntrain.py\n{dataset}\n{output}\n{steps}')
  expect(screen.getByText(/the one in the .venv of this engine/)).toBeVisible()
})

test('the kind decides about the words and about what the program gets and writes', async () => {
  await describeIt()
  fillIn()
  expect(screen.getByRole('row', { name: /{dataset}.*COLMAP model/ })).toBeVisible()
  expect(screen.getByText('A PLY file of Gaussian splats')).toBeVisible()
  await userEvent.click(screen.getByRole('radio', { name: 'One photo' }))
  expect(field('Command')).toHaveValue('{python}\ntrain.py\n{photo}\n{output}\n{triangles}')
  expect(field('Result')).toHaveValue('model.glb')
  expect(screen.getByRole('button', { name: '{photo}' })).toBeVisible()
  expect(screen.queryByRole('button', { name: '{dataset}' })).toBeNull()
  expect(screen.getByRole('row', { name: /{photo}.*PNG/ })).toBeVisible()
  expect(screen.getByText('A GLB file')).toBeVisible()
  expect(screen.getByRole('button', { name: /^Download/ })).toBeVisible()
})

test('starts from an example, and asks before it replaces what you wrote', async () => {
  await describeIt()
  const user = userEvent.setup()
  await user.click(screen.getByRole('radio', { name: 'Photo relief' }))
  expect(file()).toContain('id = "relief"')
  expect(screen.queryByRole('button', { name: 'Start over' })).toBeNull()
  expect(screen.getByRole('link', { name: 'See the script' })).toHaveAttribute('href', expect.stringContaining('relief.py'))

  type('Name', 'Mine')
  await user.click(screen.getByRole('radio', { name: 'Small Brush' }))
  const question = screen.getByRole('alertdialog', { name: 'Replace what you wrote?' })
  await user.click(within(question).getByRole('button', { name: 'Keep it' }))
  expect(field('Name')).toHaveValue('Mine')

  await user.click(screen.getByRole('button', { name: 'Start over' }))
  await user.click(screen.getByRole('button', { name: 'Replace it' }))
  expect(field('Name')).toHaveValue('Photo relief')
  await user.click(screen.getByRole('radio', { name: 'Small Brush' }))
  expect(field('Name')).toHaveValue('Brush, small photos')
})

test('a setting is added to the file, and to the command with one click', async () => {
  await describeIt()
  fillIn()
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Add a setting' }))
  expect(field('Label')).toHaveFocus()
  expect(screen.queryByRole('alert')).toBeNull()
  await user.keyboard('Colour detail')
  expect(field('Word')).toHaveValue('colour_detail')
  type('Smallest', '0')
  type('Largest', '3')
  type('Usual value', '5')
  await user.click(screen.getByRole('button', { name: 'Put it in the command' }))
  expect(field('Command')).toHaveValue('{python}\ntrain.py\n{dataset}\n{output}\n{steps}\n--colour_detail\n{colour_detail}')
  expect(screen.getByRole('button', { name: '{colour_detail}' })).toBeVisible()
  expect(screen.getByRole('row', { name: /{colour_detail}.*chosen for “Colour detail”/ })).toBeVisible()

  await user.click(screen.getByRole('button', { name: /^Show what to fix/ }))
  expect(screen.getByRole('alert')).toHaveTextContent('The usual value does not fit. Write a whole number from 0 to 3.')
  await waitFor(() => expect(field('Label')).toHaveFocus())
  type('Usual value', '2')
  expect(screen.queryByRole('alert')).toBeNull()
  expect(file()).toContain('[[options]]\nname = "colour_detail"\nlabel = "Colour detail"\ntype = "integer"\nmin = 0\nmax = 3\ndefault = 2')
  expect(screen.getByRole('button', { name: /^Download/ })).toBeVisible()
  expect(screen.getByText('Engine settings: Colour detail')).toBeVisible()

  await user.selectOptions(field2('Kind of value'), 'switch')
  expect(field('When it is on')).toHaveValue('--colour_detail')
  await user.click(screen.getByRole('button', { name: /^Remove ?Colour detail/ }))
  expect(file()).not.toContain('[[options]]')
  expect(screen.getByRole('button', { name: 'Add a setting' })).toHaveFocus()
})

test('the draft is there again after leaving the page', async () => {
  now = () => undefined
  const { unmount } = open('/engines/new')
  await screen.findByRole('heading', { name: 'engine.toml' })
  type('Name', 'Lab splats')
  type('Web page', 'nowhere')
  unmount()
  open('/engines/new')
  await screen.findByRole('heading', { name: 'engine.toml' })
  expect(field('Name')).toHaveValue('Lab splats')
  // What was wrong before is still wrong, and what is empty is not called wrong.
  expect(field('Web page')).toBeInvalid()
  expect(field('Licence')).toBeValid()
  await userEvent.click(screen.getByRole('button', { name: 'Start over' }))
  await userEvent.click(screen.getByRole('button', { name: 'Replace it' }))
  expect(localStorage.getItem('scene-reconstructor.engine-draft')).toBeNull()
})

test('downloads and copies exactly what is shown', async () => {
  await describeIt()
  fillIn()
  let blob: Blob | undefined
  URL.createObjectURL = (saved) => {
    blob = saved as Blob
    return 'blob:file'
  }
  URL.revokeObjectURL = () => undefined
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    expect(this.download).toBe('engine.toml')
  })
  await userEvent.click(screen.getByRole('button', { name: /^Download/ }))
  expect(click).toHaveBeenCalledOnce()
  const text = await new Promise((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.readAsText(blob!)
  })
  expect(text).toMatch(/^# engines\/lab-splats\/engine.toml\nid = "lab_splats"\n/)
  expect(String(text).replace(/\n/g, '')).toBe(file()!.replace(/\n/g, ''))
  expect(screen.getAllByRole('status').map((status) => status.textContent)).toContain(
    'Downloaded. Now put it in engines/lab-splats',
  )
  expect(screen.getByRole('button', { name: /^Download/ })).toHaveTextContent('Downloaded. Now put it in engines/lab-splats')

  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: 'Copy' }))
  expect(await navigator.clipboard.readText()).toBe(text)
})

test('on phones a slab copies or downloads the finished file', async () => {
  windowOf(390)
  await describeIt()
  expect(screen.queryByRole('button', { name: 'Copy' })).toBeNull()
  expect(screen.getByRole('button', { name: /Show what is missing/ })).toBeVisible()
  fillIn()
  expect(screen.getByRole('button', { name: 'Copy' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Download' })).toBeVisible()
})

test('knows the folder of a connected computer, and an id that is taken there', async () => {
  open('/engines/new')
  await screen.findByRole('heading', { name: 'engine.toml' })
  fillIn()
  expect(await screen.findByText('/home/me/app/engines/lab-splats')).toBeVisible()
  expect(await screen.findByText(/Lab splats has this id already/)).toBeVisible()
})

test('a folder on Windows is joined the way Windows does', async () => {
  now = () => ({ body: health([], { engine_folder: 'C:\\app\\engines' }) })
  open('/engines/new')
  expect(await screen.findByText('C:\\app\\engines\\my-engine')).toBeVisible()
})
