import { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { engineText } from '../../lib/engines'
import { countOf, formatBytes, formatDate, formatDateShort, formatDuration, formatElapsed, sceneName } from '../../lib/format'
import { DEPLOY_URL, SETUP_URL } from '../../lib/links'
import { isRunning } from '../../lib/status'
import { canUseOwnComputer } from '../../services/backend'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import { IconType, LightIcon, OverlapIcon, WalkIcon } from '../icons'
import { KeyForm } from '../ServerNotice'
import { ButtonLink, ConnectForm, Fact, FactRows, Panel, Picture, Steps, TextLink, TickRing } from '../ui'

const thumbnail = (job: JobSummary) => job.thumbnail && getFileUrl(job.thumbnail)

/** A job as one link: beside a small picture, or under a wide one where there is room. */
function JobLink({ job, to, facts, children }: { job: JobSummary; to: string; facts: string; children?: ReactNode }) {
  const name = sceneName(job.original_filename)
  return (
    <Link
      to={to}
      className="grid flex-1 grid-cols-[88px_minmax(0,1fr)] items-center gap-3.5 px-pad pb-4 pt-1 transition-colors hover:bg-tint focus-visible:-outline-offset-4 lg:grid-cols-1 lg:grid-rows-[minmax(72px,1fr)_auto] lg:gap-2.5 lg:pb-5 short:grid-cols-[88px_minmax(0,1fr)] short:grid-rows-1 short:gap-3.5 short:pb-4"
    >
      <Picture src={thumbnail(job)} className="h-16 w-full lg:h-full lg:corner-lg short:h-16" />
      <div className="min-w-0">
        <div className="sm:flex sm:items-baseline sm:justify-between sm:gap-3 short:block">
          <span title={name} className="block min-w-0 truncate font-semibold">
            {name}
          </span>
          <span className="block shrink-0 truncate text-meta text-ink-2">{facts}</span>
        </div>
        {children}
      </div>
    </Link>
  )
}

const photosOf = (job: JobSummary) => job.input_count > 0 && countOf(job.input_count, 'photo')
const listed = (...facts: (string | false)[]) => facts.filter(Boolean).join(', ')

/** What the computer works on. The build that runs leads, and the others are counted. */
export function BuildingNow({ job, others }: { job: JobSummary; others: number }) {
  const path = `/processing/${job.job_id}`
  const running = isRunning(job.status)
  const onePhoto = job.options?.one_photo ?? job.input_count === 1
  return (
    <Panel
      title={running ? 'Building now' : 'Next build'}
      area="side"
      action={
        <TextLink to={others > 0 ? '/jobs' : path} alone>
          {others > 0 ? `And ${others} waiting` : 'Open the build'}
        </TextLink>
      }
    >
      <JobLink
        job={job}
        to={path}
        facts={listed(photosOf(job), running ? `${formatElapsed(job.created_at)} so far` : 'waiting to start')}
      >
        {/* Coral is for what happens now, so a build that waits has no steps yet. */}
        {running && (
          <>
            <Steps status={job.status} onePhoto={onePhoto} layout="line" className="sm:hidden short:block" />
            <Steps status={job.status} onePhoto={onePhoto} layout="bar" className="mt-2.5 max-sm:hidden short:hidden" />
          </>
        )}
      </JobLink>
    </Panel>
  )
}

/** Nothing runs, and the newest build failed. */
export function LastFailed({ job }: { job: JobSummary }) {
  const path = `/processing/${job.job_id}`
  return (
    <Panel
      title="Last build failed"
      area="side"
      action={
        <TextLink to={path} alone>
          See why
        </TextLink>
      }
    >
      <JobLink job={job} to={path} facts={listed(photosOf(job), formatDateShort(job.created_at))}>
        {job.error && (
          <p title={job.error} className="line-clamp-2 break-words text-meta text-bad sm:mt-1 short:mt-0">
            {job.error}
          </p>
        )}
      </JobLink>
    </Panel>
  )
}

/** Nothing runs: what the scene on the stage was made with, and the way to compare it. */
export function SceneFacts({ job, twin }: { job: JobSummary; twin?: JobSummary }) {
  const { health } = useBackend()
  const { metrics } = job
  const known = [health?.engines?.trainers, health?.engines?.object_engines].flatMap((group) => group ?? [])
  const engine = metrics?.pipeline_mode
  const rows: Fact[] = [
    ['Made with', engine && engineText(engine, known.find(({ id }) => id === engine)).name],
    ['Time taken', metrics?.processing_time_s != null && formatDuration(metrics.processing_time_s)],
    ['Built', formatDate(job.created_at)],
    ['Size', job.ply_bytes != null && formatBytes(job.ply_bytes)],
    ['Training steps', metrics?.iterations?.toLocaleString('en-GB')],
    ['Photos placed', metrics?.registered_views],
  ]
  return (
    <Panel
      title="About this scene"
      area="side"
      className="max-lg:hidden"
      action={
        twin && (
          <TextLink to={`/compare?a=${job.job_id}&b=${twin.job_id}`} alone title="Another scene has the same photos">
            Compare
          </TextLink>
        )
      }
    >
      <FactRows fill rows={rows.filter(([, value]) => value)} className="home-facts" />
    </Panel>
  )
}

const TIPS: { icon: IconType; text: string }[] = [
  { icon: WalkIcon, text: '20 to 60 sharp photos, from all sides' },
  { icon: OverlapIcon, text: 'Each overlaps the last by more than half' },
  { icon: LightIcon, text: 'The same light, and no glass or mirrors' },
]

/** Before the first build. */
export function GoodPhotos() {
  return (
    <Panel title="Photos that work well" area="side">
      <ul className="flex flex-1 flex-col px-pad pb-3">
        {TIPS.map(({ icon: Icon, text }) => (
          <li key={text} className="flex min-h-11 flex-1 items-center gap-3 border-t first:border-t-0 lg:max-h-16 short:min-h-[35px]">
            <Icon className="h-5 w-5 text-ink-2" />
            {text}
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function Note({ title, half, children }: { title: string; half?: boolean; children: ReactNode }) {
  return (
    <Panel title={title} area="side" half={half}>
      <div className="home-note flex flex-1 flex-col gap-3 px-pad pb-5 short:pb-4">{children}</div>
    </Panel>
  )
}

/** Something takes a moment. */
function Wait({ children }: { children: ReactNode }) {
  return (
    <p className="flex gap-3 text-ink-2">
      <TickRing className="mt-0.5 h-5 w-5" />
      {children}
    </p>
  )
}

/** The computer is ready, but its list of scenes is not here. */
export function NoList({ failed }: { failed: boolean }) {
  return (
    <Note title="Your computer">
      {failed ? (
        <>
          <p className="text-ink-2">It is connected, but it did not send its list of scenes. The server log may say why.</p>
          <ButtonLink to="/computer">Open the server log</ButtonLink>
        </>
      ) : (
        <Wait>It is ready. Your scenes are on their way.</Wait>
      )}
    </Note>
  )
}

/** The computer is there, but does not build now, or not yet. */
export function CannotBuild() {
  const { state, health } = useBackend()
  if (state === 'starting') {
    return (
      <Note title="Your computer is starting">
        <Wait>It looks for its graphics card and engines. This page changes by itself when it is ready.</Wait>
      </Note>
    )
  }
  const reason = health?.runtime_error ?? 'The setup guide says what it needs.'
  return (
    <Note title="Your computer cannot build now">
      <p title={reason} className="line-clamp-3 break-words text-ink-2 short:line-clamp-2">
        {reason}
      </p>
      <div className="mt-auto flex gap-2">
        <ButtonLink href={SETUP_URL} target="_blank" rel="noreferrer" className="flex-1">
          Setup guide
        </ButtonLink>
        <ButtonLink to="/computer" className="flex-1">
          See the details
        </ButtonLink>
      </div>
    </Note>
  )
}

/** It is not known yet whether the computer is there. */
export function Looking() {
  return (
    <Note half title="Your computer">
      <Wait>Looking for it. The demo and your own 3D files work without it.</Wait>
    </Note>
  )
}

/** The way to a computer: its port, its key, or why neither helps. On tablets OwnEngine stands beside it. */
export function Connect() {
  const { state } = useBackend()
  switch (state) {
    case 'locked':
      return (
        <Note half title="This server is private">
          <p className="text-ink-2 short:hidden">Enter its access key to upload photos and see its scenes.</p>
          <KeyForm />
        </Note>
      )
    case 'local_only':
      return (
        <Note half title="Only for its own computer">
          <p className="text-ink-2">
            This server accepts no other computer. To use it from here, its owner has to set an access key.
          </p>
          <ButtonLink href={DEPLOY_URL} target="_blank" rel="noreferrer" className="mt-auto">
            How to set a key
          </ButtonLink>
        </Note>
      )
  }
  return (
    <Note half title="Connect your computer">
      <p className="is-extra text-ink-2 short:hidden">
        {canUseOwnComputer()
          ? 'Building in 3D runs on your own graphics card. Your photos go straight there, and never to this website.'
          : 'No server answers. Start the backend to build from your own photos.'}
      </p>
      <ConnectForm />
    </Note>
  )
}
