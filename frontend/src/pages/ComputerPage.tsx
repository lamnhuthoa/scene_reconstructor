import { ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import LogPanel from '../components/LogPanel'
import { IconType, KeyIcon, NextIcon, OutIcon, UnpluggedIcon } from '../components/icons'
import { KeyForm } from '../components/ServerNotice'
import ComputerSign from '../components/shell/ComputerSign'
import { usePage } from '../components/shell/page'
import { ComputerDrawing } from '../components/stage/ComputerPicture'
import Turntable from '../components/stage/Turntable'
import {
  Button,
  ButtonLink,
  CodeBlock,
  Column,
  ConnectForm,
  DockedAction,
  Fact,
  FactRows,
  Panel,
  Region,
  Segmented,
  Select,
  TextLink,
  Work,
} from '../components/ui'
import { BackendState, useBackend } from '../hooks/useBackend'
import { ThemeChoice, useTheme } from '../hooks/useTheme'
import { allDeviceChoices, deviceFacts, saveDevice, savedDevice, usableDevice } from '../lib/devices'
import { engineText } from '../lib/engines'
import { formatBytes } from '../lib/format'
import { DEPLOY_URL, REPO_URL, SETUP_URL } from '../lib/links'
import { refreshEngines } from '../services/api'
import { canUseOwnComputer, DEFAULT_PORT, getLocalPort } from '../services/backend'
import { EngineOption, HealthResponse } from '../types'

/** No row gets lower than its content, so in a low window both layouts scroll. */
const SCROLL = 'lg:overflow-y-auto'
const COLUMNS = 'minmax(0,1fr) minmax(0,1fr) var(--side)'
/** Connected: the log takes the height that is left, and at least that of the panels beside it. */
const CONNECTED = `"state state action" max-content "facts engines own" max-content "log log side" minmax(min-content,1fr) / ${COLUMNS}`
/** Not connected, or not ready yet: the stage does. Beside it comes first what the person can do, if anything. */
const alone = (way: boolean, low: string) =>
  `${way ? '"stage stage way" max-content ' : ''}"stage stage side" minmax(${way ? 5 : 16}rem,1fr) ${low} / ${COLUMNS}`

const THEMES: { value: ThemeChoice; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
]

function useWords(state: BackendState, health: HealthResponse | null): [title: string, text: string] {
  const own = canUseOwnComputer()
  const port = getLocalPort()
  const about = own
    ? 'Building in 3D runs on your own graphics card. Your photos go straight there, and never to this website.'
    : 'Start the backend to build from your own photos. The demo and your own 3D files work without it.'
  const words: Record<BackendState, [string, string]> = {
    // The text is that of the state which usually follows, so that nothing moves then.
    checking: ['Looking for your computer', about],
    offline:
      port === null
        ? [own ? 'Connect your computer' : 'No reconstruction server is connected', about]
        : [
            'Your computer does not answer',
            `Start the backend again on port ${port}. This page then connects by itself, and your scenes are still there.`,
          ],
    locked: ['This server is private', 'Enter its access key to upload photos and see its scenes. The demo needs no key.'],
    local_only: [
      'This server only accepts its own computer',
      'To use it from here, its owner has to set an access key on the server.',
    ],
    starting: [
      'Your computer is starting',
      'It is looking for your graphics card and engines. This page changes by itself when it is ready.',
    ],
    cannot_train: ['Your computer cannot build now', health?.runtime_error ?? 'The setup guide says what it needs.'],
    ready: ['Your computer is ready', 'It builds one scene at a time. Others wait their turn.'],
  }
  return words[state]
}

/** A connected computer: its state, and what to do next. */
function Statement({ state, health }: { state: BackendState; health: HealthResponse | null }) {
  const { disconnectLocal } = useBackend()
  const [title, text] = useWords(state, health)
  const port = getLocalPort()
  return (
    <>
      <Region area="state" className="flex flex-col justify-between gap-4 bg-panel px-pad py-5 sm:flex-row sm:items-center short:py-4">
        <div className="min-w-0">
          <h2 className="flex items-start gap-2 text-head">
            <span className="flex h-8 shrink-0 items-center">
              <ComputerSign state={state} size={28} edge="start" />
            </span>
            {title}
          </h2>
          <p className="mt-1.5 max-w-3xl break-words text-ink-2">
            {text}
            {port !== null && ` Connected to your computer on port ${port}.`}
          </p>
        </div>
        {port !== null && (
          <Button size="lg" onClick={disconnectLocal} className="shrink-0">
            Disconnect
          </Button>
        )}
      </Region>
      <Region area="action" className="flex">
        {state === 'ready' ? (
          <DockedAction place="slab" to="/upload" facts="From many photos, or from one">
            Start a build
          </DockedAction>
        ) : (
          <DockedAction place="slab" variant="dark" href={SETUP_URL} facts="What it needs, and how to install it">
            Read the setup guide
          </DockedAction>
        )}
      </Region>
    </>
  )
}

const SCREEN: Partial<Record<BackendState, IconType>> = {
  offline: UnpluggedIcon,
  locked: KeyIcon,
  local_only: KeyIcon,
}

/** Until a computer is ready, it stands on the stage and shows what is missing. */
function EmptyStage({ state, health }: { state: BackendState; health: HealthResponse | null }) {
  const [title, text] = useWords(state, health)
  return (
    <Region area="stage" className="relative flex flex-col bg-floor">
      <div className="px-pad pt-5">
        <h2 className="text-head">{title}</h2>
        <p className="mt-1.5 max-w-3xl text-ink-2">{text}</p>
      </div>
      {/* The action at the foot of the stage covers this much of it. */}
      <div className="relative mb-16 min-h-52 flex-1 sm:mb-[72px] lg:min-h-0">
        <div className="absolute inset-0 m-auto max-h-96 max-w-2xl">
          <div className="absolute inset-x-0 bottom-0 h-[48%]">
            <Turntable numbers={false} className="!bg-none" room="0 6% 16px" />
          </div>
          <ComputerDrawing
            icon={SCREEN[state]}
            className="absolute bottom-[21%] left-1/2 h-[68%] w-[44%] max-w-[280px] -translate-x-1/2"
          />
        </div>
      </div>
      <DockedAction place="stage" to="/demo">
        Explore the demo scene
      </DockedAction>
    </Region>
  )
}

/** The way in: the port or the access key. And the way out, also from a server that does not let this browser in. */
function WayIn({ state }: { state: BackendState }) {
  const { disconnectLocal } = useBackend()
  const port = getLocalPort()
  if (state === 'offline' || state === 'checking') {
    return (
      <Panel title="Your computer" area="way">
        <div inert={state === 'checking'} className="px-pad pb-5">
          <ConnectForm />
        </div>
      </Panel>
    )
  }
  return (
    <Panel title={state === 'locked' ? 'Unlock' : 'Your computer'} area="way">
      <div className="flex flex-col gap-3 px-pad pb-5">
        {state === 'locked' && <KeyForm />}
        {port !== null && (
          <>
            <p className="text-ink-2">This website uses your computer on port {port}.</p>
            <Button onClick={disconnectLocal}>Disconnect</Button>
          </>
        )}
      </div>
    </Panel>
  )
}

/** The ready ones. The page with all engines is one step away, so a long list does not take the room of the log. */
function names(engines: EngineOption[] | undefined): string | null {
  if (!engines) return null
  const ready = engines.filter((engine) => engine.available).map((engine) => engineText(engine.id, engine).name)
  if (ready.length <= 3) return ready.join(', ') || 'None yet'
  return `${ready.slice(0, 2).join(', ')} and ${ready.length - 2} more`
}

function machineFacts(health: HealthResponse): Fact[] {
  const { limits, cutout, photo_guard } = health
  const { cards, processor } = deviceFacts(health)
  const onOff = (value: boolean | undefined) => (value === undefined ? null : value ? 'On' : 'Off')
  return [
    ['Graphics card', cards],
    ['Processor', processor],
    ['Compute on', <DeviceSelect key="device" health={health} />],
    ['Photos for one scene', limits && `${limits.min_images} to ${limits.max_images}`],
    ['Size of one photo', limits && `Up to ${formatBytes(limits.max_image_bytes)}`],
    ['Background removal', onOff(cutout)],
    ['Check for nudity', onOff(photo_guard)],
  ]
}

/** What the next build computes on. It can still be changed there. */
function DeviceSelect({ health }: { health: HealthResponse }) {
  const options = allDeviceChoices(health)
  const [device, setDevice] = useState(savedDevice)
  if (!options.length) return 'Automatic'
  const chosen = usableDevice(device, options)
  return (
    <Select
      aria-label="Compute on"
      title={options.find(({ value }) => value === chosen)?.description}
      value={chosen}
      onChange={(event) => {
        setDevice(event.target.value)
        saveDevice(event.target.value)
      }}
      className="-my-1.5 w-44 text-left"
    >
      {options.map(({ value, label }) => (
        <option key={value} value={value}>
          {label}
        </option>
      ))}
    </Select>
  )
}

/** Looks for graphics cards and engines without a restart, for example after a driver was installed. */
function LookAgain() {
  const { refresh } = useBackend()
  const [state, setState] = useState<'busy' | 'done' | 'failed' | null>(null)
  async function look() {
    setState('busy')
    try {
      await refreshEngines()
      await refresh()
      setState('done')
    } catch {
      setState('failed')
    }
  }
  return (
    <Button variant="word" edge="end" busy={state === 'busy'} onClick={() => void look()}>
      <span aria-live="polite">
        {state === 'busy' ? 'Looking' : state === 'failed' ? 'No answer, try again' : state === 'done' ? 'Checked' : 'Detect again'}
      </span>
    </Button>
  )
}

function Machine({ health }: { health: HealthResponse }) {
  const { trainers, camera_methods, object_engines } = health.engines ?? {}
  const all = [trainers, camera_methods, object_engines].flatMap((group) => group ?? [])
  return (
    <>
      <Panel title="This computer" area="facts" half action={<LookAgain />}>
        <FactRows fill rows={machineFacts(health)} />
      </Panel>
      <Panel
        title="Engines"
        area="engines"
        half
        action={
          <TextLink to="/engines" alone>
            See all engines
          </TextLink>
        }
      >
        <FactRows
          fill
          rows={[
            ['Ready', all.length ? `${all.filter((engine) => engine.available).length} of ${all.length}` : null],
            ['Many photos', names(trainers)],
            ['Finding cameras', names(camera_methods)],
            ['One photo', names(object_engines)],
            ['Added by you', names(health.engines && all.filter((engine) => engine.custom))],
          ]}
        />
      </Panel>
    </>
  )
}

/** Bringing an own engine is a main feature, so the way there is on this page in every state. */
function OwnEngine({ area, folder }: { area?: string; folder?: string | null }) {
  return (
    <Panel title="Your own engine" area={area}>
      <div className="flex flex-1 flex-col justify-between gap-3 px-pad pb-5 short:pb-4">
        <p className="text-ink-2">
          Any program that turns photos into a PLY or GLB can build here. One small file describes it, and you can
          write that file in this app.
        </p>
        {folder && <CodeBlock label="It goes in this folder" code={folder} wrap />}
        <ButtonLink to="/engines/new">Describe an engine</ButtonLink>
      </div>
    </Panel>
  )
}

interface Row {
  title: string
  text: string
  /** A place in this app, or an address outside of it. */
  to?: string
  href?: string
}

/** Links as rows that reach the edges of a panel. They share the height that is left. */
function LinkRows({ rows }: { rows: Row[] }) {
  const look =
    'flex min-w-0 flex-1 items-center gap-3 border-t px-pad py-2 transition-colors hover:bg-tint focus-visible:-outline-offset-4'
  return (
    <ul className="flex flex-1 flex-col">
      {rows.map(({ title, text, to, href }) => {
        const words: ReactNode = (
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">{title}</span>
            <span className="block text-meta text-ink-2">{text}</span>
          </span>
        )
        return (
          <li key={title} className="flex max-h-28 min-h-14 flex-1 short:min-h-12">
            {to ? (
              <Link to={to} className={look}>
                {words}
                <NextIcon className="h-5 w-5 text-ink-3" />
              </Link>
            ) : (
              <a href={href} target="_blank" rel="noreferrer" className={look}>
                {words}
                <OutIcon className="h-5 w-5 text-ink-3" />
              </a>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function Requirements() {
  const own = canUseOwnComputer()
  return (
    <>
      <Panel title="What your computer needs" area="left" half>
        <FactRows
          fill
          rows={[
            ['The backend', 'Python 3.11 or newer'],
            ['Finding cameras', 'COLMAP'],
            ['3DGUT, best quality', 'NVIDIA with CUDA'],
            ['Brush', 'NVIDIA, AMD, Intel or Apple'],
            ['TripoSR, one photo', 'About 6 GB'],
            ['Your own engine', 'What it asks for'],
          ]}
        />
      </Panel>
      <Panel title="Start the backend" area="right" half>
        <div className="flex flex-col gap-3 px-pad pb-5">
          {own && (
            <CodeBlock
              label="Once, in backend/.env"
              code={`ALLOWED_ORIGINS=http://localhost:5173,${window.location.origin}`}
              wrap
            />
          )}
          <CodeBlock
            label="Each time, in a terminal"
            code={`cd backend\nuvicorn app.main:app --port ${DEFAULT_PORT}${own ? ' --env-file .env' : ''}`}
            wrap
          />
          <p className="text-meta text-ink-2">
            {own && 'The first line lets this website talk to your computer. '}
            The <TextLink href={SETUP_URL}>setup guide</TextLink> explains the first installation.
          </p>
        </div>
      </Panel>
    </>
  )
}

/** That server runs already, so what helps is its key, or something else to do. */
function WithoutKey({ state }: { state: BackendState }) {
  return (
    <>
      <Panel title="What works without a key" area="left" half>
        <LinkRows
          rows={[
            { to: '/demo', title: 'Demo scene', text: 'A small pagoda above a lotus pond' },
            { to: '/demo', title: 'Your own 3D files', text: 'PLY, SPLAT, KSPLAT or GLB, open them in the Viewer' },
            { to: '/engines/new', title: 'Describe an engine', text: 'Write its file here, for any computer' },
          ]}
        />
      </Panel>
      <Panel title="If this is your server" area="right" half>
        <div className="flex flex-col gap-3 px-pad pb-5">
          <p className="text-ink-2">
            {state === 'locked'
              ? 'The key is the one you gave it when you set it up:'
              : 'Give it a key of 16 characters or more, then start it again:'}
          </p>
          <CodeBlock label="In backend/.env" code="API_TOKEN=your-key" copy={state === 'local_only'} />
          <p className="text-meta text-ink-2">
            <TextLink href={DEPLOY_URL}>Deployment</TextLink> explains how to make a good key and to reach your server from
            anywhere.
          </p>
        </div>
      </Panel>
    </>
  )
}

function ThemePanel() {
  const { choice, setChoice } = useTheme()
  return (
    <Panel title="Theme" half>
      <div className="px-pad pb-5">
        <Segmented label="Theme" options={THEMES} value={choice} onChange={setChoice} />
        <p className="mt-2 text-meta text-ink-2 short:hidden">
          {choice === 'system' ? 'Light or dark, as your device is set.' : `Always ${choice}, in this browser.`}
        </p>
      </div>
    </Panel>
  )
}

function Help() {
  return (
    <Panel title="Help" half className="flex-1">
      <LinkRows
        rows={[
          { href: SETUP_URL, title: 'Setup guide', text: 'Install the backend and the engines' },
          { href: REPO_URL, title: 'Source code', text: 'The app and the backend, on GitHub' },
        ]}
      />
    </Panel>
  )
}

export default function ComputerPage() {
  const { state, health } = useBackend()
  const connected = state === 'ready' || state === 'cannot_train'
  usePage({
    title: 'Computer',
    hint:
      connected || state === 'starting'
        ? 'The log shows what the backend does right now.'
        : 'The demo and your own 3D files work without a computer.',
  })

  if (connected && health) {
    return (
      <Work template={CONNECTED} className={SCROLL}>
        <Statement state={state} health={health} />
        <Machine health={health} />
        <OwnEngine area="own" folder={health.engine_folder} />
        <LogPanel area="log" folded />
        <Column>
          <ThemePanel />
          <Help />
        </Column>
      </Work>
    )
  }

  const way = ['checking', 'offline', 'locked'].includes(state) || getLocalPort() !== null
  const starting = state === 'starting'
  return (
    <Work template={alone(way, starting ? '"log log side" var(--base)' : '"left right side" max-content')} className={SCROLL}>
      <EmptyStage state={state} health={health} />
      {way && <WayIn state={state} />}
      {starting ? (
        <LogPanel area="log" />
      ) : state === 'locked' || state === 'local_only' ? (
        <WithoutKey state={state} />
      ) : (
        <Requirements />
      )}
      <Column>
        <OwnEngine />
        <ThemePanel />
        <Help />
      </Column>
    </Work>
  )
}
