import { ReactNode, useId, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { DETAILS } from '../../lib/detail'
import { deviceChoices, usableDevice } from '../../lib/devices'
import { settingsOf, valuesFor } from '../../lib/engineOptions'
import { engineText } from '../../lib/engines'
import { countOf, sceneName } from '../../lib/format'
import { rebuildJob } from '../../services/api'
import { Detail } from '../../types'
import { AlertIcon } from '../icons'
import { Button, ButtonSize, ButtonVariant, Dialog, DockedAction, EngineLicence, EnginePicker, EngineRow, EngineSettingsRow, Notice, Segmented, TextLink } from '../ui'
import { AnyJob, engineName, engineOf, findEngine, isOnePhoto, photoCount } from './facts'
import { CameraPlan, canMeasure, changesOf, Choices, enginesFor, engineValues, planCameras, rebuildProblem, RebuildProblem, startChoices, useRebuildable } from './rebuild'
import { useHere } from './useHere'
import { ANGLES, hasAngle, KEEPS, MATCHING, QUALITIES } from '../../lib/choices'

interface RebuildDialogProps {
  job: AnyJob
  open: boolean
  onClose: () => void
  /** "Build again with another engine": the engine is chosen first, then the settings are shown. */
  pickEngine?: boolean
}

/** Build the photos of a job again, as a new job, with other settings. */
export function RebuildDialog({ open, ...props }: RebuildDialogProps) {
  // It starts with the settings of the old job every time.
  return open ? <OpenRebuildDialog key={props.job.job_id} {...props} /> : null
}

/**
 * A setting: its name, the choices, and one line about the chosen one. Under 768 px that line
 * stands beside the name, so that all settings fit in the sheet of a phone.
 */
function Setting({ title, aside, note, children }: { title: string; aside?: ReactNode; note?: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] content-start items-baseline gap-x-3 bg-panel px-pad pb-3 pt-2.5 md:pb-4 md:pt-3.5">
      <h3 className="font-semibold">{title}</h3>
      {aside && <div className="text-right">{aside}</div>}
      <div className="col-span-2 col-start-1 row-start-2 mt-1.5 min-w-0">{children}</div>
      {note && (
        <p
          className={`text-meta text-ink-2 max-md:text-right md:col-span-2 md:row-start-3 md:mt-2 ${aside ? 'max-md:hidden' : ''}`}
        >
          {note}
        </p>
      )}
    </div>
  )
}

/** Only a finished scene can be compared, so the others leave that part out. */
function cameraNews(plan: CameraPlan, ready: boolean): string {
  switch (plan) {
    case 'this':
      return ready
        ? 'Uses the camera positions of this scene, so it is faster and both can be compared side by side.'
        : 'Uses the camera positions of this build, so it is faster.'
    case 'other':
      return 'Uses the camera positions of an earlier build of these photos, so it is faster.'
    case 'maybe':
      return 'Camera positions that were already found are used again, which saves time.'
    case 'again':
      return ready
        ? 'Finds the camera positions again, so it takes longer and the two scenes do not line up side by side.'
        : 'Finds the camera positions again.'
  }
}

function OpenRebuildDialog({ job, onClose, pickEngine = false }: Omit<RebuildDialogProps, 'open'>) {
  const { health } = useBackend()
  const { jobs, active, reload } = useJobs()
  const { possible, reason } = useRebuildable(job)
  const navigate = useNavigate()
  const [changes, setChanges] = useState<Partial<Choices>>({})
  // `first` shows only the picker, `change` shows it over the settings.
  const [picker, setPicker] = useState<'first' | 'change' | null>(pickEngine ? 'first' : null)
  const picked = useRef(false)
  const [sending, setSending] = useState(false)
  const [problem, setProblem] = useState<RebuildProblem | null>(null)
  const here = useHere()

  const engines = enginesFor(job, health)
  const before = engineOf(job)
  const start = startChoices(job, health)
  const chosen: Choices = { ...start, ...changes }
  // It can be gone since, for example after another look at the engine folder.
  if (!engines.some(({ id, available }) => available && id === chosen.engine)) chosen.engine = start.engine
  const engine = findEngine(chosen.engine, health)
  const devices = deviceChoices(engine, health)
  chosen.device = usableDevice(chosen.device, devices)
  chosen.engine_options = valuesFor(settingsOf(engine), changes.engine_options ?? engineValues(job, health, chosen.engine))
  const onePhoto = isOnePhoto(job)
  const methods = (health?.engines?.camera_methods ?? []).filter(({ available }) => available)
  const method = findEngine(chosen.camera_method, health)
  const old = before ? engines.find(({ id }) => id === before) : undefined
  const lost = before && !old?.available && chosen.engine !== before ? engineName(before, health) : null

  const photos = photoCount(job)
  const name = sceneName(job.original_filename)
  const thing = job.status === 'ready' ? (onePhoto ? 'model' : 'scene') : 'build'
  const same = photos > 1 ? `The same ${countOf(photos, 'photo')}` : onePhoto ? 'The same photo' : 'The same photos'

  function choose(change: Partial<Choices>) {
    setChanges((old) => ({ ...old, ...change }))
    setProblem(null)
  }

  async function send() {
    setSending(true)
    setProblem(null)
    try {
      const made = await rebuildJob(job.job_id, changesOf(job, health, chosen))
      void reload()
      // Closed meanwhile: the build runs, but the person went on with something else.
      if (!here.current) return
      onClose()
      navigate(`/processing/${made.job_id}`)
    } catch (cause) {
      if (!here.current) return
      setProblem(rebuildProblem(cause))
      setSending(false)
    }
  }

  const settings: ReactNode[] = onePhoto
    ? [
        hasAngle(chosen.engine) && (
          <Setting key="angle" title="Camera angle" note={ANGLES.find(({ id }) => id === chosen.photo_angle)?.note}>
            <Segmented
              label="Camera angle"
              options={ANGLES.map((angle) => ({ value: angle.id, label: angle.name }))}
              value={chosen.photo_angle}
              onChange={(photo_angle) => choose({ photo_angle })}
            />
          </Setting>
        ),
      ]
    : [
        <Setting key="quality" title="Quality" note={QUALITIES.find(({ iterations }) => iterations === chosen.iterations)?.note}>
          <Segmented
            label="Quality"
            options={QUALITIES.map((quality) => ({ value: String(quality.iterations), label: quality.name }))}
            value={String(chosen.iterations)}
            onChange={(iterations) => choose({ iterations: Number(iterations) })}
          />
        </Setting>,
        health?.cutout && (
          <Setting key="keep" title="What to keep" note={KEEPS.find(({ cutout }) => cutout === chosen.cutout)?.note}>
            <Segmented
              label="What to keep"
              options={KEEPS.map((keep) => ({ value: String(keep.cutout), label: keep.name }))}
              value={String(chosen.cutout)}
              onChange={(cutout) => choose({ cutout: cutout === 'true' })}
            />
          </Setting>
        ),
        methods.length > 1 && (
          <Setting
            key="matching"
            title="Photo matching"
            aside={method && <EngineLicence engine={method} />}
            note={MATCHING[chosen.camera_method] ?? engineText(chosen.camera_method).description}
          >
            <Segmented
              label="Photo matching"
              options={methods.map(({ id }) => ({ value: id, label: engineText(id).name }))}
              value={chosen.camera_method}
              onChange={(camera_method) => choose({ camera_method })}
            />
          </Setting>
        ),
      ]
  settings.push(
    <Setting key="detail" title="GLB model" note={DETAILS.find(({ id }) => id === chosen.detail)?.description}>
      <Segmented<Detail>
        label="GLB model"
        options={DETAILS.map((detail) => ({ value: detail.id, label: detail.name }))}
        value={chosen.detail}
        onChange={(detail) => choose({ detail })}
      />
    </Setting>,
  )
  settings.push(
    devices.length > 0 && (
      <Setting key="device" title="Compute on" note={devices.find(({ value }) => value === chosen.device)?.description}>
        <Segmented
          label="Compute on"
          options={devices.map(({ value, label, description }) => ({ value, label, title: description }))}
          value={chosen.device}
          onChange={(device) => choose({ device })}
        />
      </Setting>
    ),
  )
  settings.push(
    canMeasure(job, health) && (
      <Setting key="measure" title="Measure the scene" note={chosen.measure ? 'With every eighth photo, which the engine does not get.' : 'The engine gets all photos.'}>
        <Segmented
          label="Measure the scene"
          options={[
            { value: 'no', label: 'No' },
            { value: 'yes', label: 'Yes' },
          ]}
          value={chosen.measure ? 'yes' : 'no'}
          onChange={(measure) => choose({ measure: measure === 'yes' })}
        />
      </Setting>
    ),
  )
  const shown = settings.filter(Boolean)

  return (
    <>
      {picker !== 'first' && (
        <Dialog
          open
          onClose={onClose}
          title="Build again"
          description={`${same}${name === 'Untitled' ? '' : ` of ${name}`}, as a new ${onePhoto ? 'model' : 'scene'}. This ${thing} stays as it is.`}
          size={onePhoto ? 'md' : 'lg'}
          action={
            <div className="flex w-full flex-col sm:flex-row sm:items-end">
              {problem || !possible ? (
                <p role="alert" className="flex min-w-0 flex-1 items-start gap-2 self-stretch break-words bg-bad-tint px-pad py-2 sm:items-center">
                  <AlertIcon className="h-5 w-5 shrink-0 text-bad" />
                  <span className="min-w-0">
                    {problem?.text ?? reason}{' '}
                    {problem?.photos && <TextLink className="whitespace-nowrap" to={onePhoto ? '/upload?mode=one' : '/upload'}>Choose the photos</TextLink>}
                  </span>
                </p>
              ) : (
                <p role="status" className="flex min-w-0 flex-1 items-center self-stretch px-pad py-2.5 text-meta text-ink-2">
                  {[
                    !onePhoto && cameraNews(planCameras(job, jobs, chosen, health), job.status === 'ready'),
                    active.length > 0
                      ? 'Your computer is busy now, so the build waits its turn.'
                      : onePhoto && 'If your computer is busy, the build waits its turn.',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                </p>
              )}
              <div className="flex shrink-0 flex-col">
                <DockedAction place="dialog" busy={sending} disabled={!possible} onClick={() => void send()}>
                  {sending ? 'Starting' : 'Build again'}
                </DockedAction>
              </div>
            </div>
          }
        >
          {job.options == null && (
            <div className="border-b px-pad py-3">
              <Notice>Some settings of this {thing} were not kept. They have their usual values here.</Notice>
            </div>
          )}
          <div className={`grid gap-px bg-line ${onePhoto ? '' : 'md:grid-cols-2'}`}>
            <div className={onePhoto ? '' : 'md:col-span-2'}>
              <Setting title="Engine">
                {engine && <EngineRow engine={engine} onChange={() => setPicker('change')} />}
                {lost && (
                  <p className="mt-2 flex items-start gap-1.5 text-meta">
                    <AlertIcon className="mt-px h-4 w-4 shrink-0 text-warn" />
                    <span className="min-w-0 break-words">
                      {lost} is not ready on this computer{engine ? `, so ${engineName(engine.id, health)} is chosen` : ''}.
                      {old?.reason ? ` ${old.reason}` : ''}
                    </span>
                  </p>
                )}
              </Setting>
              <div className="bg-panel shadow-[0_-1px_0_var(--line)] empty:hidden">
                <EngineSettingsRow engine={engine} values={chosen.engine_options} onChange={(engine_options) => choose({ engine_options })} />
              </div>
            </div>
            {shown.map((setting, index) => (
              // Without a partner the first one takes the whole row, so no place stays empty.
              <div key={index} className={`grid ${!onePhoto && index === 0 && shown.length % 2 ? 'md:col-span-2' : ''}`}>
                {setting}
              </div>
            ))}
          </div>
        </Dialog>
      )}
      <EnginePicker
        open={picker !== null}
        title={picker === 'first' ? 'Build again with another engine' : undefined}
        description={picker === 'first' ? `${same}. You can change the other settings in the next step.` : undefined}
        engines={engines}
        value={chosen.engine}
        onChange={(id) => {
          picked.current = true
          // The settings of one engine mean nothing to another one.
          choose({ engine: id, engine_options: undefined })
        }}
        onClose={() => {
          if (picker === 'first' && !picked.current) onClose()
          else setPicker(null)
        }}
      />
    </>
  )
}

/**
 * The button and its dialog. Nothing for people who only look on, and disabled with the reason when
 * the computer cannot build now. Show `useRebuildable(job).reason` as text near it.
 */
export function BuildAgain({
  job,
  pickEngine = false,
  children = pickEngine ? 'Build again with another engine' : 'Build again',
  variant,
  size,
  edge,
  className,
}: {
  job: AnyJob
  /** Choose the engine first. */
  pickEngine?: boolean
  children?: ReactNode
  variant?: ButtonVariant
  size?: ButtonSize
  edge?: 'start' | 'end'
  className?: string
}) {
  const { offered, possible, reason } = useRebuildable(job)
  const [open, setOpen] = useState(false)
  const id = useId()
  if (!offered) return null
  return (
    <>
      <Button
        variant={variant}
        size={size}
        edge={edge}
        className={className}
        aria-haspopup="dialog"
        disabled={!possible}
        title={reason ?? undefined}
        aria-describedby={reason ? id : undefined}
        onClick={() => setOpen(true)}
      >
        {children}
      </Button>
      {reason && (
        <span id={id} hidden>
          {reason}
        </span>
      )}
      <RebuildDialog job={job} open={open} onClose={() => setOpen(false)} pickEngine={pickEngine} />
    </>
  )
}
