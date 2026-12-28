import { act, createEvent, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { expect, test, vi } from 'vitest'
import html from '../../index.html?raw'
import StageTools from '../components/stage/StageTools'
import type { StageControls } from '../components/stage/useSceneStage'
import { Button, ConfirmDialog, Dialog, DockedAction, EnginePicker, OptionList, Segmented, StartRows } from '../components/ui'
import { BackendProvider } from '../hooks/useBackend'
import { THEME_STORAGE } from '../hooks/useTheme'
import { takePickedFile } from '../lib/pickedFile'
import { EngineOption } from '../types'

const cancel = (element: Element) => {
  const event = createEvent('cancel', element, { bubbles: true, cancelable: true })
  fireEvent(element, event)
}

function Opener({ onClose = () => undefined, stays = false }: { onClose?: () => void; stays?: boolean }) {
  const [open, setOpen] = useState(false)
  const [gone, setGone] = useState(false)
  return (
    <main id="content" tabIndex={-1}>
      {!gone && <button onClick={() => setOpen(true)}>Open</button>}
      <Dialog
        open={open}
        title="Settings"
        onClose={() => {
          onClose()
          if (!stays) setOpen(false)
        }}
      >
        <input type="file" aria-label="File" />
        <button
          onClick={() => {
            setGone(true)
            setOpen(false)
          }}
        >
          Delete
        </button>
      </Dialog>
    </main>
  )
}

test('a dialog closes with Escape and beside it, but not with events of what is in it', async () => {
  const user = userEvent.setup()
  render(<Opener />)
  await user.click(screen.getByRole('button', { name: 'Open' }))
  const dialog = screen.getByRole('dialog', { name: 'Settings' })

  // Closing the file chooser without a file sends the same event, and it bubbles.
  cancel(screen.getByLabelText('File'))
  await user.click(screen.getByRole('heading', { name: 'Settings' }))
  expect(dialog).toBeInTheDocument()
  // A drag from the inside to the outside, for example while selecting text.
  fireEvent.pointerDown(screen.getByRole('heading', { name: 'Settings' }))
  fireEvent.click(dialog)
  expect(dialog).toBeInTheDocument()

  cancel(dialog)
  expect(dialog).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Open' }))
  await user.click(screen.getByRole('dialog'))
  expect(screen.queryByRole('dialog')).toBeNull()
})

test('a dialog that the browser closed opens again when the page needs it', async () => {
  const onClose = vi.fn()
  render(<Opener stays onClose={onClose} />)
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  const dialog = screen.getByRole<HTMLDialogElement>('dialog')
  dialog.open = false
  fireEvent(dialog, new Event('close'))
  expect(onClose).toHaveBeenCalledOnce()
  await waitFor(() => expect(dialog.open).toBe(true))
})

test('when the button behind a dialog is gone, the focus goes to the page', async () => {
  render(<Opener />)
  await userEvent.click(screen.getByRole('button', { name: 'Open' }))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  await waitFor(() => expect(screen.getByRole('main')).toHaveFocus())
})

test('a confirmation cannot be sent twice', async () => {
  const onConfirm = vi.fn()
  const ask = (busy: boolean, error?: string) => (
    <ConfirmDialog
      open
      onClose={() => undefined}
      title="Delete the scene?"
      confirm="Delete"
      cancel="Keep it"
      onConfirm={onConfirm}
      busy={busy}
      error={error}
    />
  )
  const { rerender } = render(ask(false))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  rerender(ask(true))
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }))
  expect(onConfirm).toHaveBeenCalledOnce()
  rerender(ask(false, 'The server did not answer.'))
  expect(screen.getByRole('alert')).toHaveTextContent('The server did not answer.')
})

test('a busy button keeps the focus and does nothing', async () => {
  const onClick = vi.fn()
  const onSubmit = vi.fn((event: { preventDefault: () => void }) => event.preventDefault())
  render(
    <form onSubmit={onSubmit}>
      <Button busy onClick={onClick}>
        Saving
      </Button>
      <Button type="submit" busy>
        Sending
      </Button>
      <DockedAction place="slab" type="submit" busy onClick={onClick}>
        Uploading
      </DockedAction>
    </form>,
  )
  for (const name of ['Saving', 'Sending', 'Uploading']) {
    const button = screen.getByRole('button', { name })
    await userEvent.click(button)
    expect(button).toHaveFocus()
  }
  expect(onClick).not.toHaveBeenCalled()
  expect(onSubmit).not.toHaveBeenCalled()
})

test('a docked action says what it works with, or what went wrong', async () => {
  const onClick = vi.fn()
  const action = (props: { error?: string; disabled?: boolean }) => (
    <DockedAction place="cell" facts="24 photos" onClick={onClick} {...props}>
      Start building
    </DockedAction>
  )
  const { rerender } = render(action({}))
  await userEvent.click(screen.getByRole('button', { name: /Start building\s*24 photos/ }))
  expect(onClick).toHaveBeenCalledOnce()
  rerender(action({ error: 'The upload stopped.' }))
  expect(screen.getByRole('alert')).toHaveTextContent('The upload stopped.')
  expect(screen.queryByText('24 photos')).toBeNull()
  rerender(action({ disabled: true }))
  expect(screen.getByRole('button')).toBeDisabled()
})

const ENGINES: EngineOption[] = [
  { id: 'brush', available: false, reason: 'Not installed.', name: 'Brush', license: 'Apache-2.0' },
  { id: '3dgut', available: true, name: '3DGUT', license: 'Apache-2.0' },
  {
    id: 'my_splats',
    available: true,
    custom: true,
    name: 'Lab splats',
    description: 'Our own trainer.',
    license: 'CC BY-NC 4.0',
    non_commercial: true,
  },
]

test('an own engine is chosen in the picker, and the choice counts only when it is confirmed', async () => {
  const onChange = vi.fn()
  const onClose = vi.fn()
  const user = userEvent.setup()
  render(
    <MemoryRouter>
      <EnginePicker open onClose={onClose} engines={ENGINES} value="3dgut" onChange={onChange} />
    </MemoryRouter>,
  )
  // Those that are ready come first. The others say what they miss.
  const options = screen.getAllByRole('radio')
  expect(options.map((option) => (option as HTMLInputElement).value)).toEqual(['3dgut', 'my_splats', 'brush'])
  expect(options[0]).toBeChecked()
  expect(options[2]).toBeDisabled()
  expect(options[2]).toHaveAccessibleDescription(/Not installed\./)
  expect(screen.getByText('Yours')).toBeVisible()
  expect(options[1]).toHaveAccessibleDescription(/For non-commercial use only/)

  await user.click(screen.getByRole('radio', { name: /Lab splats/ }))
  expect(onChange).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Use Lab splats' }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith('my_splats')
  expect(onClose).toHaveBeenCalledOnce()
  expect(screen.getByRole('link', { name: 'Describe an engine' })).toHaveAttribute('href', '/engines/new')
})

test('one Tab stop for a row of tabs, and the arrow keys move in it', async () => {
  function Tabs() {
    const [value, setValue] = useState('splats')
    return (
      <Segmented
        label="What to show"
        as="tabs"
        value={value}
        onChange={setValue}
        options={[
          { value: 'splats', label: 'Splat scene' },
          { value: 'photos', label: 'Photos', disabled: true },
          { value: 'model', label: 'GLB model' },
        ]}
      />
    )
  }
  const user = userEvent.setup()
  render(<Tabs />)
  await user.tab()
  expect(screen.getByRole('tab', { name: 'Splat scene' })).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'GLB model', selected: true })).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'Splat scene', selected: true })).toHaveFocus()
  await user.keyboard('{End}{Home}')
  expect(screen.getByRole('tab', { name: 'Splat scene', selected: true })).toHaveFocus()
})

test('one Tab stop for the tools of the viewer, and the arrow keys move in them', async () => {
  const stage = { ready: true, up: 'auto', backdrop: 'stage', canFullscreen: false } as StageControls
  const user = userEvent.setup()
  render(<StageTools stage={stage} />)
  const tools = within(screen.getByRole('toolbar')).getAllByRole('button')
  await user.tab()
  expect(tools[0]).toHaveFocus()
  await user.keyboard('{ArrowRight}')
  expect(tools[1]).toHaveFocus()
  await user.keyboard('{ArrowLeft}{ArrowLeft}')
  expect(tools[tools.length - 1]).toHaveFocus()
})

test('a list of options hands over what was chosen, and links in it work', async () => {
  const onChange = vi.fn()
  render(
    <OptionList
      label="GLB model"
      value="light"
      onChange={onChange}
      options={[
        { value: 'light', title: 'Light' },
        { value: 'detailed', title: 'Detailed', extra: <a href="#licence">Licence</a> },
      ]}
    />,
  )
  await userEvent.click(screen.getByRole('link', { name: 'Licence' }))
  expect(onChange).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('radio', { name: 'Detailed' }))
  expect(onChange).toHaveBeenCalledExactlyOnceWith('detailed')
})

test('a 3D file chosen under Start is handed to the viewer', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
  render(
    <MemoryRouter>
      <BackendProvider>
        <StartRows />
      </BackendProvider>
    </MemoryRouter>,
  )
  expect(await screen.findAllByText('Needs your computer')).toHaveLength(2)
  const file = new File(['x'], 'castle.ply')
  await act(() => userEvent.upload(screen.getByLabelText('Choose a 3D file'), file))
  expect(takePickedFile()).toBe(file)
  expect(takePickedFile()).toBeNull()
})

test('index.html reads the theme from the same place as the app', () => {
  expect(html).toContain(`localStorage.getItem('${THEME_STORAGE}')`)
})
