import { CSSProperties, ReactNode, useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { useMedia } from '../../hooks/useMedia'
import { countOf, formatElapsed, sceneName } from '../../lib/format'
import { getFileUrl } from '../../services/api'
import { LossCurvePoint } from '../../types'
import { AgainIcon, AlertIcon, ModelFileIcon } from '../icons'
import {
  AnyJob,
  DeleteJob,
  Downloads,
  downloadsOf,
  enginesFor,
  isOnePhoto,
  JobPicture,
  MeasuredPhotos,
  photoCount,
  psnrText,
  RebuildDialog,
  sameScenes,
  useJobFacts,
  useRebuildable,
} from '../job'
import { Button, Column, Dialog, DockedAction, Fact, FactRows, Panel, RowButton, Segmented, TickRing } from '../ui'
import CompareAction from './CompareAction'
import { ModelState } from './model'
import RenderedViews from './RenderedViews'
import TrainingChart from './TrainingChart'
import './viewer.css'

/** From here on the top bar cuts it off on most screens. */
const LONG_NAME = 30
/** The bars of the app, the actions at the foot, and the space around the panels. */
const AROUND = 84 + 72 + 8
const HEADING = 44
const TABS = 57
/** Rows of the smallest size. */
const FILE_ROW = 45
const FACT_ROW = 33
/** Panels that are always as high. */
const PHOTO = 296
const VIEWS = 124
const VISER = 112
const MEASURED = 58
/** The chart at its lowest, with three numbers under it. */
const CHART = HEADING + 156 + 108

/** Whether something of this height has room beside the stage. On phones the page scrolls, so everything has. */
const useRoom = (height: number) => useMedia(`(max-width: 639px), (min-width: 1024px) and (min-height: ${Math.ceil(height)}px)`)

/** The row under the downloads that makes the GLB, and says how that is getting on. */
function ModelRow({ exists, model, compact, onOpen }: { exists: boolean; model: ModelState; compact: boolean; onOpen: () => void }) {
  const { since, error } = model
  const look = `flex w-full items-center gap-3 border-t px-pad py-2 text-left ${compact ? 'min-h-11' : 'min-h-14'}`
  if (since) {
    return (
      <div role="status" className={look}>
        <TickRing />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Making the GLB model</span>
          {!compact && <span className="block text-meta text-ink-2">Up to a few minutes. You can leave this page.</span>}
        </span>
        <span className="text-meta text-ink-2">{formatElapsed(since)}</span>
      </div>
    )
  }
  const Icon = error ? AlertIcon : exists ? AgainIcon : ModelFileIcon
  return (
    <button type="button" aria-haspopup="dialog" onClick={onOpen} className={`${look} transition-colors hover:bg-tint focus-visible:-outline-offset-4`}>
      <Icon className={`h-5 w-5 shrink-0 ${error ? 'text-bad' : ''}`} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <span className="font-semibold">{error ? 'The GLB could not be made' : exists ? 'Make the GLB again' : 'Make the GLB model'}</span>
          <span className="text-meta text-ink-2">{error ? 'Try again' : exists && compact && 'Other triangles'}</span>
        </span>
        {error ? (
          <span role="alert" className="block break-words text-meta text-bad">
            {error}
          </span>
        ) : (
          !compact && <span className="block text-meta text-ink-2">{exists ? 'With another number of triangles' : 'For Blender, Three.js and 3D printing programs'}</span>
        )}
      </span>
    </button>
  )
}

/** Its rows, in the order of their use, and how much room they need. */
function useDetails(job: AnyJob) {
  const name = sceneName(job.original_filename)
  const long = name.length > LONG_NAME
  // The size stands beside the downloads.
  const useful = (rows: Fact[]) => rows.filter(([label]) => label !== 'Size')
  const facts = useful(useJobFacts(job))
  const all: Fact[] = long ? [['Name', name], ...facts] : facts
  const short = useful(useJobFacts(job, { short: true }))
  // A long name takes up to three lines.
  return { all, short, count: all.length + (long ? 2 : 0) }
}

/** What is known about the scene. Where there is little height, the most useful rows and a way to all of them. */
function Details({ job, details: { all, short, count }, above }: { job: AnyJob; details: ReturnType<typeof useDetails>; above: number }) {
  const { canManage } = useBackend()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const roomy = useRoom(above + HEADING + count * FACT_ROW)
  const folded = !roomy && all.length > short.length
  return (
    <Panel
      title="Details"
      half
      className="lg:flex-[1_1_0]"
      action={
        <>
          {folded && (
            <Button variant="word" edge={canManage ? undefined : 'end'} aria-haspopup="dialog" onClick={() => setOpen(true)}>
              Show all
            </Button>
          )}
          {/* The heading moves its children, which must not happen to the dialog. */}
          <div>
            <DeleteJob job={job} variant="word" edge="end" className="!text-bad" onDeleted={() => void navigate('/jobs')} />
          </div>
        </>
      }
    >
      <div className="scene-facts" style={{ '--count': folded ? short.length : count } as CSSProperties}>
        <FactRows rows={folded ? short : all} fill />
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title="Details" size="sm">
        <FactRows rows={all} className="pt-1" />
      </Dialog>
    </Panel>
  )
}

/** The photo a model was made from, to compare both. */
function ThePhoto({ job }: { job: AnyJob }) {
  return (
    <Panel title="The photo" half>
      <div className="scene-photo px-pad pb-4 pt-1">
        <JobPicture job={job} size="fill" alt="The photo it was made from" className="[&_img]:!object-center" />
      </div>
    </Panel>
  )
}

/** The main actions of the page, docked in its corner: the same photos again, and beside another build of them. */
function Foot({ job }: { job: AnyJob }) {
  const { health } = useBackend()
  const { jobs } = useJobs()
  const { offered, possible, reason } = useRebuildable(job)
  const [open, setOpen] = useState(false)
  const others = sameScenes(job, jobs).filter((other) => other.status === 'ready' && other.has_artifact)
  if (!offered) return null
  const photos = photoCount(job)
  const several = enginesFor(job, health).filter((engine) => engine.available).length > 1
  const what = several ? 'another engine' : 'other settings'
  const pair = others.length > 0
  return (
    <div className={`grid shrink-0 gap-px bg-line ${pair ? 'grid-cols-2' : ''}`}>
      {pair && <CompareAction job={job} others={others} main={!possible} />}
      <DockedAction
        place="slab"
        disabled={!possible}
        onClick={() => setOpen(true)}
        facts={reason ?? (pair ? `With ${what}` : `The same ${photos > 1 ? countOf(photos, 'photo') : isOnePhoto(job) ? 'photo' : 'photos'}, with ${what}`)}
      >
        Build again
      </DockedAction>
      <RebuildDialog job={job} open={open} onClose={() => setOpen(false)} pickEngine={several} />
    </div>
  )
}

type Tab = 'files' | 'training'

/** Everything about a scene, beside the stage. What is used rarely is behind the second tab. */
export default function SceneDock({
  job,
  model,
  onMake,
  points,
  viser,
}: {
  job: AnyJob
  model: ModelState
  /** Opens the choice of triangles. Missing where this person cannot make a GLB. */
  onMake?: () => void
  points: LossCurvePoint[]
  /** The panel of viser, for scenes that it can open. */
  viser?: ReactNode
}) {
  const id = useId()
  const { jobs } = useJobs()
  const [tab, setTab] = useState<Tab>('files')
  const compact = useMedia('(min-width: 1024px) and (max-height: 999px)')
  const { renders } = job.files
  const views = Array.isArray(renders) ? renders.map(getFileUrl) : []
  const chart = points.length > 1
  const { canManage } = useBackend()
  const [looking, setLooking] = useState(false)
  const score = typeof job.files.score === 'string' ? getFileUrl(job.files.score) : null
  const tabs = chart || views.length > 0 || score !== null
  const training = tabs && tab === 'training'
  const viewsRoom = views.length > 0 ? VIEWS : 0
  const numbersFit = useMedia(`(max-width: 1023px), (min-height: ${AROUND + TABS + CHART + viewsRoom + (viser ? VISER : 0) + (score ? MEASURED : 0)}px)`)
  const files = downloadsOf(job, jobs).length + (onMake ? 1 : 0)
  const above = AROUND + (tabs ? TABS : 0) + (files > 0 ? HEADING + files * FILE_ROW : 0)
  const details = useDetails(job)
  const photoFits = useRoom(above + PHOTO + HEADING + details.count * FACT_ROW)
  const tablet = useMedia('(min-width: 640px) and (max-width: 1023px)')
  const photo =
    isOnePhoto(job) && (photoFits || tablet) && jobs?.some(({ job_id, thumbnail }) => job_id === job.job_id && thumbnail)

  return (
    <Column>
      {tabs && (
        <div className="flex shrink-0 items-center bg-panel px-pad py-2 lg:h-[var(--tool)]">
          <Segmented<Tab>
            as="tabs"
            label="About this scene"
            controls={id}
            options={[
              { value: 'files', label: 'Files and details' },
              { value: 'training', label: 'Training' },
            ]}
            value={tab}
            onChange={setTab}
            className="w-full"
          />
        </div>
      )}
      <div
        id={id}
        role={tabs ? 'tabpanel' : undefined}
        aria-label={tabs ? (training ? 'Training' : 'Files and details') : undefined}
        className="column max-lg:contents lg:min-h-0 lg:flex-1"
      >
        {training ? (
          <>
            {score && (
              <Panel label="Measured">
                <RowButton
                  label={`Against ${countOf(job.metrics?.measured_photos ?? 0, 'photo')} it has not seen`}
                  value={job.metrics?.psnr != null ? psnrText(job.metrics.psnr) : 'See them'}
                  onClick={() => setLooking(true)}
                />
              </Panel>
            )}
            {looking && score && (
              <MeasuredPhotos builds={[{ url: score, label: 'The scene' }]} withPhotos={canManage} onClose={() => setLooking(false)} />
            )}
            {chart && <TrainingChart points={points} facts={numbersFit} more={viewsRoom} />}
            <RenderedViews views={views} />
            {viser}
          </>
        ) : (
          <>
            {files > 0 && (
              <Panel title="Download" half={!isOnePhoto(job)} className="pb-1">
                <Downloads job={job} compact={compact} />
                {onMake && <ModelRow exists={Boolean(job.files.mesh_glb)} model={model} compact={compact} onOpen={onMake} />}
              </Panel>
            )}
            {photo && <ThePhoto job={job} />}
            <Details job={job} details={details} above={above} />
            {!tabs && viser}
          </>
        )}
      </div>
      <Foot job={job} />
    </Column>
  )
}
