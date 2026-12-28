import { ReactNode, RefObject, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { countOf, formatElapsed, sceneName } from '../../lib/format'
import { useSnapshot } from '../../lib/snapshots'
import { isActive, isRunning, jobPath } from '../../lib/status'
import { JobSummary } from '../../types'
import Turntable from '../stage/Turntable'
import {
  BuildAgain,
  CancelBuild,
  compareLink,
  DeleteJob,
  Downloads,
  downloadsOf,
  enginesFor,
  isOnePhoto,
  JobPicture,
  photoCount,
  RebuildDialog,
  sameScenes,
  useJobFacts,
  useRebuildable,
} from '../job'
import { ButtonLink, Column, DockedAction, Fact, FactRows, Panel, StatusTag, Steps, TextLink } from '../ui'
import { useHeight, usePhoto } from './hooks'
import { versionsLink } from './library'

/** The scan on the turntable when the viewer kept a view of it. A build stands there as a print. */
function Stage({ job }: { job: JobSummary }) {
  const snapshot = useSnapshot(job.job_id)
  const [photo, onError] = usePhoto(job)
  const photos = photoCount(job)
  if (isActive(job.status)) {
    return (
      <span className="contents" onErrorCapture={onError}>
        <Turntable
          photo={photo}
          // One mark for each photo, except that a single one would not look like a ring.
          marks={photos > 1 ? photos : 36}
          state={isRunning(job.status) ? 'running' : 'still'}
          room="18px 28px 12px"
        />
      </span>
    )
  }
  if (snapshot) return <Turntable picture={snapshot} numbers={false} room="16px 28px 14px" />
  if (photo || job.status !== 'ready') {
    return (
      <span className="contents" onErrorCapture={onError}>
        <JobPicture job={job} size="fill" className="!rounded-none" />
      </span>
    )
  }
  return <Turntable numbers={false} label={snapshot === null && <p className="text-ink">Open it once to see it here.</p>} />
}

/** What matters most when there is not enough height for everything. */
const FIRST = ['Same photos', 'Engine', 'Photos', 'Quality', 'Time taken', 'Built', 'Started', 'Added', 'Cameras from', 'Licence', 'Use']
const rank = ([label]: Fact) => {
  const place = FIRST.indexOf(label)
  return place < 0 ? FIRST.length : place
}

/** As many facts as there is height for, in their usual order. */
function Facts({ job }: { job: JobSummary }) {
  const { jobs } = useJobs()
  const room = useRef<HTMLDivElement>(null)
  const height = useHeight(room)
  const others = sameScenes(job, jobs).length
  // The list of downloads under it says the size already.
  const facts = useJobFacts(job).filter(([label]) => label !== 'Size' || downloadsOf(job).length === 0)
  const at = facts.findIndex(([label]) => label === 'Photos') + 1
  const rows: Fact[] = others
    ? [
        ...facts.slice(0, at),
        [
          'Same photos',
          <TextLink key="same" to={versionsLink(job.source_id!)} title="Show every scene of these photos">
            {countOf(others, 'other scene')}
          </TextLink>,
        ],
        ...facts.slice(at),
      ]
    : facts
  const fits = height === null ? rows.length : Math.max(2, Math.floor((height - 8) / 34))
  const kept = new Set([...rows].sort((a, b) => rank(a) - rank(b)).slice(0, fits))
  return (
    <div ref={room} className="flex min-h-[76px] flex-1 basis-0 flex-col overflow-hidden border-t">
      <FactRows fill rows={rows.filter((row) => kept.has(row))} className="!pb-0 !pt-1" />
    </div>
  )
}

export function Paragraph({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <div className="border-t px-pad py-3">
      {title && <h3 className="font-semibold">{title}</h3>}
      <p className="whitespace-pre-line break-words text-ink-2">{children}</p>
    </div>
  )
}

/** Why there is no scene, or how far it is. */
export function StateText({ job }: { job: JobSummary }) {
  const { active } = useJobs()
  if (job.status === 'failed') {
    return <Paragraph title="Why it failed">{job.error ?? 'The server gave no reason. Its log may say more.'}</Paragraph>
  }
  if (job.status === 'cancelled') return <Paragraph>This build was cancelled before it was done.</Paragraph>
  if (job.status === 'uploaded') {
    const before = active.findIndex(({ job_id }) => job_id === job.job_id)
    if (before < 1) return <Paragraph>It starts in a moment.</Paragraph>
    return (
      <Paragraph>
        {before === 1 ? 'It starts when the build before it is done.' : `It starts when the ${before} builds before it are done.`}
      </Paragraph>
    )
  }
  if (isRunning(job.status)) {
    return (
      <div className="border-t px-pad py-3.5">
        <Steps status={job.status} onePhoto={isOnePhoto(job)} layout="bar" />
      </div>
    )
  }
  return null
}

const FOOT = 'grid auto-cols-fr grid-flow-col gap-2 border-t px-pad py-2.5'

/** The second actions, always one row of equal buttons. */
function Actions({ job, current }: { job: JobSummary; current: RefObject<HTMLElement | null> }) {
  const { jobs } = useJobs()
  const { health } = useBackend()
  const { possible } = useRebuildable(job)
  if (isActive(job.status)) {
    return (
      <div className={FOOT}>
        <CancelBuild job={job} className="w-full" focus={current} />
      </div>
    )
  }
  if (job.status !== 'ready') {
    return (
      <div className={FOOT}>
        <ButtonLink to={jobPath(job)}>See its log</ButtonLink>
        <DeleteJob job={job} focus={current} className="w-full" />
      </div>
    )
  }
  const other = sameScenes(job, jobs).find(({ status }) => status === 'ready')
  const choice = enginesFor(job, health).filter((engine) => engine.available).length > 1
  if (!other && !possible) {
    return (
      <div className={FOOT}>
        <DeleteJob job={job} focus={current} className="w-full" />
      </div>
    )
  }
  return (
    <div className="flex gap-2 border-t px-pad py-2.5">
      {other && <ButtonLink to={compareLink(job, other)} className="flex-1 !px-2">Compare</ButtonLink>}
      {possible && (
        <BuildAgain job={job} pickEngine={choice} className="flex-1 !px-2">
          {choice ? 'Try another engine' : 'Build again'}
        </BuildAgain>
      )}
      <DeleteJob job={job} icon focus={current} />
    </div>
  )
}

/** Builds the photos of a job without a result again. */
export function AgainAction({ job, place }: { job: JobSummary; place: 'cell' | 'dialog' }) {
  const { offered, possible, reason } = useRebuildable(job)
  const [open, setOpen] = useState(false)
  const photos = photoCount(job)
  if (!offered) return null
  return (
    <>
      <DockedAction
        place={place}
        area="end"
        disabled={!possible}
        facts={place === 'dialog' ? undefined : (reason ?? (photos === 1 ? 'From the same photo' : `From the same ${photos || ''} photos`))}
        onClick={() => setOpen(true)}
      >
        Build again
      </DockedAction>
      <RebuildDialog job={job} open={open} onClose={() => setOpen(false)} />
    </>
  )
}

function MainAction({ job }: { job: JobSummary }) {
  if (job.status === 'failed' || job.status === 'cancelled') return <AgainAction job={job} place="cell" />
  const names = downloadsOf(job)
    .map(({ name }) => name)
    .filter((name) => name !== 'Viewer settings')
  return (
    <DockedAction
      place="cell"
      area="end"
      to={jobPath(job)}
      facts={
        isRunning(job.status)
          ? `${formatElapsed(job.created_at)} so far`
          : job.status === 'uploaded'
            ? 'It waits its turn'
            : names.length > 0 && `${names[0]}${names[1] ? ` and ${names[1]}` : ''}`
      }
    >
      {job.status === 'ready' ? 'Open scene' : 'Open the build'}
    </DockedAction>
  )
}

/** The chosen scene, beside the library: its picture, what is known about it, its files, and the way in. */
export default function Inspector({ job, current }: { job: JobSummary; current: RefObject<HTMLElement | null> }) {
  const name = sceneName(job.original_filename)
  const files = downloadsOf(job).length > 0
  return (
    <>
      <Column className="!overflow-hidden">
        <Panel as="aside" label={`Chosen scene, ${name}`} className="min-h-0 flex-1">
          <Link to={jobPath(job)} tabIndex={-1} aria-hidden="true" className="scene-stage relative block shrink-0 overflow-hidden">
            <Stage key={job.job_id} job={job} />
          </Link>
          <div className="flex min-h-[50px] items-center justify-between gap-3 border-t px-pad">
            <h2 title={name} className="min-w-0 truncate text-name">
              {name}
            </h2>
            <StatusTag status={job.status} />
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <StateText job={job} />
            <Facts job={job} />
          </div>
          {files && (
            <div role="group" aria-label="Downloads" className="border-t">
              <Downloads job={job} compact />
            </div>
          )}
          <Actions key={job.job_id} job={job} current={current} />
        </Panel>
      </Column>
      <MainAction key={job.job_id} job={job} />
    </>
  )
}
