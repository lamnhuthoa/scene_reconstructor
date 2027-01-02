import { ClipboardEvent as ReactClipboardEvent, ReactNode, useEffect, useState } from 'react'
import { FileRejection, useDropzone } from 'react-dropzone'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { readRequest, useChoices } from '../components/create/choices'
import DropArea from '../components/create/DropArea'
import {
  addPhotos,
  carryOver,
  forgetDraft,
  Mode,
  readError,
  removeAll,
  removePhoto,
  sendPhotos,
  stopUpload,
  useDraft,
} from '../components/create/draft'
import NoticeFrame from '../components/create/NoticeFrame'
import Prints from '../components/create/Prints'
import { describeProblems, refusedPhoto } from '../components/create/problems'
import Settings, { MissingEngines } from '../components/create/Settings'
import { TipsDock, TipsPanel } from '../components/create/Tips'
import { EmptyTray, OnePhoto, PhotoSheet } from '../components/create/Tray'
import { CloseIcon, EnginesIcon, InfoIcon } from '../components/icons'
import ServerNotice from '../components/ServerNotice'
import { usePage } from '../components/shell/page'
import {
  Button,
  ButtonLink,
  Column,
  DockedAction,
  IconButton,
  Notice,
  Panel,
  ScaleMeter,
  Segmented,
  Toolbar,
  Work,
} from '../components/ui'
import { BackendState, useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'
import { countOf, formatBytes } from '../lib/format'
import { SETUP_URL } from '../lib/links'
import { UploadLimits } from '../types'

const DEFAULT_LIMITS: UploadLimits = {
  min_images: 3,
  max_images: 100,
  max_image_bytes: 10 * 1024 * 1024,
  max_upload_bytes: 1000 * 1024 * 1024,
}

const ACCEPT = { 'image/jpeg': ['.jpg', '.jpeg'], 'image/png': ['.png'], 'image/webp': ['.webp'] }

const MODES: { value: Mode; label: string }[] = [
  { value: 'many', label: 'Many photos' },
  { value: 'one', label: 'One photo' },
]

const COLUMNS = 'minmax(0,1fr) var(--side)'
/** As the shared layout `form`, but the dock grows when an error in it needs the room. */
const FORM = `"bar side" var(--tool) "main side" minmax(0,1fr) "low end" minmax(var(--action),auto) / ${COLUMNS}`
const WAITING = `"main side" minmax(0,1fr) "main end" var(--action) / ${COLUMNS}`

/** A message above the photos. `undo` brings back what was just removed. */
interface Message {
  lines: string[]
  undo?: File[]
}

function TrayNote({
  icon,
  children,
  action,
  onClose,
}: {
  icon?: typeof InfoIcon
  children: ReactNode
  action?: ReactNode
  onClose: () => void
}) {
  return (
    <div className="px-pad pt-pad">
      <Notice tone={icon ? 'plain' : 'warn'} icon={icon}>
        <div className="-my-1 flex items-start gap-2 text-ink">
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-2">
            <div role="alert" className="min-w-0 flex-1 basis-56 space-y-1 py-1">
              {children}
            </div>
            {action}
          </div>
          <IconButton label="Close this message" icon={CloseIcon} edge="end" onClick={onClose} className="-my-2 lg:-my-1" />
        </div>
      </Notice>
    </div>
  )
}

function CreateForm() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { health } = useBackend()
  const { active } = useJobs()
  const draft = useDraft()
  const limits = health?.limits ?? DEFAULT_LIMITS
  const guarded = Boolean(health?.photo_guard)

  const [request] = useState(() => readRequest(params, health))
  const [picked, setPicked] = useState(request.mode)
  const [refused, setRefused] = useState(request.refused)
  const [message, setMessage] = useState<Message | null>(null)
  const [emptied, setEmptied] = useState(false)
  const sending = draft.sending !== null
  const mode = draft.sending ?? picked
  const choices = useChoices(mode, health, request)
  const { canBuild, facts } = choices

  const photos = draft.photos[mode]
  const refusedOne = refusedPhoto(draft.error, photos)
  const totalBytes = photos.reduce((sum, { file }) => sum + file.size, 0)
  const most = mode === 'one' ? 1 : limits.max_images
  const least = Math.max(limits.min_images, choices.measure ? (choices.measurable ?? 0) : 0)
  const missing = (mode === 'one' ? 1 : least) - photos.length
  const words = mode === 'one' ? 'one photo' : 'many photos'
  const rules = `JPG, PNG or WebP, up to ${formatBytes(limits.max_image_bytes)}${mode === 'one' ? '' : ' each'}`

  usePage({
    title: 'Create',
    hint: canBuild ? 'You can also drop photos anywhere on this page, or paste them.' : undefined,
  })

  function onDrop(files: File[], rejections: FileRejection[]) {
    const lines = describeProblems(rejections, addPhotos(mode, files, most), mode, limits)
    setMessage(lines.length ? { lines } : null)
  }

  const zone = useDropzone({
    onDrop,
    accept: ACCEPT,
    minSize: 1,
    maxSize: limits.max_image_bytes,
    noClick: true,
    noKeyboard: true,
    disabled: sending || !canBuild,
  })

  // A screenshot, or photos that were copied in a folder.
  const { onPaste } = zone.getRootProps()
  useEffect(() => {
    const paste = (event: ClipboardEvent) => onPaste?.(event as unknown as ReactClipboardEvent<HTMLElement>)
    document.addEventListener('paste', paste)
    return () => document.removeEventListener('paste', paste)
  }, [onPaste])

  useEffect(readError, [])

  const { started } = draft
  useEffect(() => {
    if (!started) return
    navigate(`/processing/${started}`)
    // Not before the page is gone, so that the photos do not vanish first.
    return forgetDraft
  }, [started, navigate])

  function choose(next: Mode) {
    setPicked(next)
    setMessage(null)
    setRefused(undefined)
    carryOver(next)
  }

  function clear() {
    const undo = removeAll(mode)
    setEmptied(true)
    setMessage({ lines: [undo.length === 1 ? 'The photo was removed.' : `${undo.length} photos were removed.`], undo })
  }

  function start() {
    choices.remember()
    setMessage(null)
    void sendPhotos(mode, choices.upload)
  }

  const percent = Math.round(draft.progress * 100)
  const sent = percent >= 100
  const tooMuch = totalBytes > limits.max_upload_bytes
  const problem = !canBuild
    ? 'It needs an engine first'
    : missing > 0
      ? mode === 'one'
        ? 'Add one photo'
        : `Add at least ${photos.length ? countOf(missing, 'more photo') : countOf(missing, 'photo')}`
      : tooMuch
        ? `Remove some photos. Together they have ${formatBytes(totalBytes)}, and the limit is ${formatBytes(limits.max_upload_bytes)}.`
        : null

  return (
    <Work template={FORM} rows="auto minmax(min-content,1fr)">
      <Toolbar className="justify-between sm:flex-nowrap">
        <Segmented
          label="What to build from"
          options={MODES}
          value={mode}
          onChange={choose}
          disabled={sending}
          className="w-full shrink-0 sm:w-64"
        />
        {photos.length > 0 && (
          <div className="flex min-w-0 items-center gap-3 max-sm:w-full lg:gap-5">
            {mode === 'many' && (
              <ScaleMeter value={photos.length} min={least} max={limits.max_images} className="!w-52 max-xl:hidden" />
            )}
            {mode === 'one' ? (
              <p title={photos[0].file.name} className="flex min-w-0 gap-2 max-sm:flex-1">
                <b className="min-w-0 truncate font-semibold">{photos[0].file.name}</b>
                <span className="shrink-0 text-ink-2">{formatBytes(totalBytes)}</span>
              </p>
            ) : (
              <p aria-live="polite" className="min-w-0 max-sm:flex-1 sm:truncate">
                <b className="font-semibold">{photos.length}</b> of {limits.max_images} photos, {formatBytes(totalBytes)}
              </p>
            )}
            <div className="flex shrink-0">
              {mode === 'one' && !sending && (
                <Button variant="word" onClick={zone.open}>
                  Change
                  <span className="sr-only"> the photo</span>
                </Button>
              )}
              {!sending ? (
                <Button key="remove" variant="word" edge="end" onClick={clear}>
                  {mode === 'one' ? 'Remove' : 'Remove all'}
                </Button>
              ) : (
                // Once everything was sent, the computer makes a build of it. That can be cancelled on its page.
                <Button key="stop" variant="word" edge="end" disabled={draft.progress >= 1} onClick={stopUpload}>
                  Stop
                  <span className="sr-only"> the upload</span>
                </Button>
              )}
            </div>
          </div>
        )}
      </Toolbar>

      <Panel area="main" label={mode === 'one' ? 'Your photo' : 'Your photos'}>
        <input {...zone.getInputProps({ 'aria-label': 'Photos', multiple: mode === 'many', className: 'hidden' })} />
        <DropArea zone={zone} mode={mode} rules={rules} />
        {/* What is inside a button is not read out by itself, so the upload is said here too. */}
        {sending && (
          <progress aria-label="Upload" value={Math.round(draft.progress * 100)} max={100} className="sr-only" />
        )}
        <p role="status" className="sr-only">
          {sending && (draft.progress < 1 ? 'Uploading the photos' : 'Checking the photos')}
        </p>
        {refused && (
          <TrayNote
            icon={EnginesIcon}
            onClose={() => setRefused(undefined)}
            action={
              <ButtonLink to="/engines" size="sm">
                See the engines
              </ButtonLink>
            }
          >
            {refused.known
              ? `${refused.name} cannot be used now. ${refused.reason ?? ''}`
              : `There is no engine “${refused.name}” on this computer.`}{' '}
            {facts.length > 0 && choices.engine && `${facts[facts.length - 1]} is chosen instead.`}
          </TrayNote>
        )}
        {message && (
          <TrayNote
            icon={message.undo && InfoIcon}
            onClose={() => setMessage(null)}
            action={
              message.undo && (
                <Button
                  size="sm"
                  onClick={() => {
                    addPhotos(mode, message.undo!, most)
                    setMessage(null)
                  }}
                >
                  Bring back
                </Button>
              )
            }
          >
            {message.lines.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </TrayNote>
        )}
        {!canBuild ? (
          <NoticeFrame
            icon={EnginesIcon}
            title={`No engine for ${words} is ready`}
            text="Install one, or add your own. The Engines page says what each of them needs."
          >
            <ButtonLink to="/engines" variant="dark" size="lg">
              See the engines
            </ButtonLink>
            <ButtonLink href={SETUP_URL} target="_blank" rel="noreferrer">
              Read the setup guide
            </ButtonLink>
          </NoticeFrame>
        ) : photos.length === 0 ? (
          <EmptyTray
            title={mode === 'one' ? 'Add one photo' : 'Add photos'}
            rules={[
              rules,
              mode === 'one'
                ? 'The sides that it does not show are guessed.'
                : `${least} to ${limits.max_images} photos become one scene.`,
            ]}
            picture={<Prints mode={mode} />}
            onAdd={zone.open}
            takeFocus={emptied}
          />
        ) : mode === 'one' ? (
          <OnePhoto key={photos[0].id} photo={photos[0]} />
        ) : (
          <PhotoSheet
            photos={photos}
            refused={refusedOne}
            rules={rules}
            onAdd={photos.length < most ? () => zone.open() : undefined}
            onRemove={(id) => {
              removePhoto(mode, id)
              setEmptied(true)
            }}
            disabled={sending}
          />
        )}
      </Panel>

      <Panel title={canBuild ? 'Settings' : `Engines for ${words}`} area="side" scroll>
        {canBuild ? <Settings mode={mode} choices={choices} disabled={sending} /> : <MissingEngines engines={choices.engines} />}
      </Panel>

      <TipsDock mode={mode} guarded={guarded} />

      {/* The same button before, during and after the upload, so that it keeps the focus. */}
      {sending ? (
        <DockedAction
          place="cell"
          area="end"
          busy
          progress={sent ? undefined : draft.progress}
          facts={sent ? 'All of them are on your computer.' : `${formatBytes(draft.progress * totalBytes)} of ${formatBytes(totalBytes)}`}
        >
          {/* Nobody knows how long the check takes. */}
          {sent ? 'Checking the photos' : `Uploading, ${percent}%`}
        </DockedAction>
      ) : (
        <DockedAction
          place="cell"
          area="end"
          disabled={problem !== null}
          error={draft.error}
          help={
            refusedOne && (
              <Button
                size="sm"
                onClick={({ currentTarget }) => {
                  // This button goes away with the photo.
                  currentTarget.closest('.dock-cell')?.querySelector<HTMLElement>(':scope > button')?.focus()
                  removePhoto(mode, refusedOne.id)
                }}
              >
                Remove this photo
              </Button>
            )
          }
          facts={
            problem ?? (
              <>
                {[mode === 'one' ? '1 photo' : countOf(photos.length, 'photo'), ...facts].join(', ')}
                {active.length > 0 && <span className="block max-sm:hidden">Your computer is busy, so it waits its turn.</span>}
              </>
            )
          }
          onClick={start}
        >
          {draft.error ? 'Try again' : 'Start building'}
        </DockedAction>
      )}
    </Work>
  )
}

/** No computer to build on. The photos can wait, so the page says how to take good ones. */
function NotReady({ state }: { state: Exclude<BackendState, 'ready'> }) {
  const { health } = useBackend()
  const soon = state === 'checking' || state === 'starting'
  usePage({ title: 'Create', hint: 'The demo and your own 3D files work without a computer.' })
  return (
    <Work template={WAITING} rows="minmax(min-content,1fr)">
      <Panel area="main" label="Your computer">
        <ServerNotice state={state} demo={false} />
      </Panel>
      <Column>
        <TipsPanel mode="many" title="Many photos for a scene" guarded={health?.photo_guard ?? true} />
        <TipsPanel mode="one" title="One photo for a model" guarded={health?.photo_guard ?? true} />
      </Column>
      {soon ? (
        <DockedAction place="cell" area="end" disabled facts={state === 'starting' ? 'When your computer is ready' : 'In a moment'}>
          Start building
        </DockedAction>
      ) : (
        <DockedAction place="cell" area="end" to="/demo" facts="It needs no computer">
          Explore the demo scene
        </DockedAction>
      )}
    </Work>
  )
}

export default function UploadPage() {
  const { state } = useBackend()
  const [params] = useSearchParams()
  // Another address asks for another engine, so the form starts again. The photos stay.
  return state === 'ready' ? <CreateForm key={params.toString()} /> : <NotReady state={state} />
}
