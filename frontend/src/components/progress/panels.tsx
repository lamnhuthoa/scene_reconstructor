import { ReactNode, useMemo } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useMedia } from '../../hooks/useMedia'
import { countOf, formatElapsed, sceneName } from '../../lib/format'
import { isRunning, STATUS_WORDS } from '../../lib/status'
import { JobSummary } from '../../types'
import { AlertIcon, CheckIcon, NextIcon } from '../icons'
import { BuildAgain, CancelBuild, compareLink, JobPicture, sameScenes, useJobFacts } from '../job'
import { BuildSign, Button, ButtonLink, FactRows, Panel, Steps } from '../ui'
import { useNotice } from './notify'
import { Build } from './useBuild'
import { nameOf, stepNotes, stepOf } from './words'

/** What was done, what happens now in the server's words, and what comes. */
export function StepsPanel({ build }: { build: Build }) {
  const { health } = useBackend()
  // A build that waits has no step yet, and a status without one leaves them all open.
  const step = build.status === 'uploaded' ? 'cancelled' : stepOf(build)
  return (
    <Panel title="Steps" area="top" half>
      <Steps
        status={step}
        onePhoto={build.onePhoto}
        message={build.message}
        notes={stepNotes(build, health)}
        className="px-pad pb-5 pt-1.5"
      />
    </Panel>
  )
}

function Waiter({ job }: { job: JobSummary }) {
  const name = sceneName(job.original_filename)
  const running = isRunning(job.status)
  const word = job.status === 'training' ? 'Building in 3D' : STATUS_WORDS[job.status]
  return (
    <li>
      <Link
        to={`/processing/${job.job_id}`}
        className="flex min-h-[72px] items-center gap-3.5 border-t px-pad py-2 transition-colors hover:bg-tint focus-visible:-outline-offset-4"
      >
        <JobPicture job={job} />
        <span className="min-w-0 flex-1">
          <span title={name} className="block truncate font-semibold">
            {name}
          </span>
          <span className="flex items-center gap-1.5 text-meta text-ink-2">
            {running && <BuildSign className="h-4 w-4" />}
            {word}, {running ? '' : 'for '}
            {formatElapsed(job.created_at)}
          </span>
        </span>
        <NextIcon className="-mr-1.5 h-5 w-5 text-ink-3" />
      </Link>
    </li>
  )
}

const SHOWN = 3

/** The builds that come first. The computer makes one at a time. */
export function QueuePanel({ before }: { before: JobSummary[] }) {
  const more = before.length - SHOWN
  return (
    <Panel title="Before it" area="top" half>
      <ul className="pt-1">
        {before.slice(0, SHOWN).map((job) => (
          <Waiter key={job.job_id} job={job} />
        ))}
      </ul>
      {more > 0 && <p className="border-t px-pad py-3 text-meta text-ink-2">And {countOf(more, 'more build')}</p>}
    </Panel>
  )
}

/** Licences are for the engine, and this panel is for what was chosen. */
const NOT_CHOSEN = ['Licence', 'Use', 'Computed on']

export function DetailsPanel({ build, half }: { build: Build & { job: NonNullable<Build['job']> }; half: boolean }) {
  // In a low window there is room for the first few, so those come first that say most.
  const short = useMedia('(min-width: 1024px) and (max-height: 839px)')
  const { job, status, before, manages } = build
  const facts = useJobFacts(job, { short: (status === 'ready' && manages) || (short && !before.length) })
  const rows = useMemo(() => facts.filter(([label]) => !NOT_CHOSEN.includes(label)), [facts])
  return (
    <Panel title="Details" area="side" half={half} className="flex-1 lg:!min-h-[148px]">
      <div className="build-facts">
        <FactRows fill rows={rows} />
      </div>
    </Panel>
  )
}

/** Two actions of the same width, and one under them. */
function Actions({ children }: { children: ReactNode }) {
  return <div className="mt-auto grid grid-cols-2 gap-2 pt-3 [&>:not(dialog)]:!px-2 [&>:nth-child(3)]:col-span-2">{children}</div>
}

/** Where to go meanwhile: to the own scenes, and before there is one to the demo. */
function LookAround({ build }: { build: Build }) {
  return build.jobs.some((job) => job.has_artifact) ? (
    <ButtonLink to="/jobs">See your scenes</ButtonLink>
  ) : (
    <ButtonLink to="/demo">See the demo</ButtonLink>
  )
}

/** Nobody has to wait here. This says so, and offers what else there is. */
export function MeanwhilePanel({ build, onCancelled }: { build: Build; onCancelled: () => Promise<void> }) {
  const { status, manages, id, lostSince } = build
  const { offered, on, blocked, toggle } = useNotice(id, build.job?.original_filename ? nameOf(build) : 'Your scene')
  const waits = status === 'uploaded'
  const goesOn = waits
    ? 'It starts by itself, also without this page.'
    : lostSince === null
      ? 'You can close this page, the build goes on.'
      : 'If the build still runs, it goes on without this page.'
  return (
    <Panel
      title={waits ? 'While it waits' : 'While it builds'}
      area="end"
      half
      action={
        offered && (
          <Button variant="word" size="sm" edge="end" aria-pressed={on} onClick={() => void toggle()}>
            Notify me
            {on && <CheckIcon strokeWidth={2.2} className="h-4 w-4" />}
          </Button>
        )
      }
    >
      <div className="flex flex-1 flex-col px-pad pb-5 tight:pb-3.5">
        <div role="status" className="text-ink-2">
          {blocked ? (
            <p className="flex items-start gap-2">
              <AlertIcon className="h-5 w-5 text-warn" />
              Your browser blocks notifications of this website. You can allow them in its settings.
            </p>
          ) : on ? (
            <p>You get a notification when it is done. Keep the app open in a tab for it, on any page.</p>
          ) : (
            <p>
              {goesOn} {!manages ? 'The same link brings you back.' : lostSince === null && 'Another build waits its turn.'}
            </p>
          )}
        </div>
        <Actions>
          {manages ? <ButtonLink to="/upload">Start another</ButtonLink> : <ButtonLink to="/">Go to Home</ButtonLink>}
          <LookAround build={build} />
          <CancelBuild job={{ ...(build.job ?? { job_id: id }), status }} onCancelled={onCancelled} />
        </Actions>
      </div>
    </Panel>
  )
}

/** For somebody who has the link to a build, but not the computer that made it. */
export function VisitorPanel({ text }: { text: string }) {
  return (
    <Panel title="What next" area="end" half>
      <div className="flex flex-1 flex-col px-pad pb-5">
        <p className="text-ink-2">{text}</p>
        <Actions>
          <ButtonLink to="/">Go to Home</ButtonLink>
          <ButtonLink to="/demo">See the demo</ButtonLink>
        </Actions>
      </div>
    </Panel>
  )
}

/** The scene is there. What people often want then, besides opening it. */
export function NextPanel({ build }: { build: Build & { job: NonNullable<Build['job']> } }) {
  const { job, jobs, onePhoto } = build
  const twin = sameScenes(job, jobs).find((other) => other.status === 'ready')
  return (
    <Panel title="What next" area="end" half>
      <div className="flex flex-1 flex-col px-pad pb-5">
        <p className="text-ink-2">
          {twin
            ? 'You have another scene of the same photos, so you can see both side by side.'
            : `Open the ${onePhoto ? 'model' : 'scene'} to look at it from all sides and to download its files.`}
        </p>
        <Actions>
          <ButtonLink to="/upload">Start another</ButtonLink>
          <LookAround build={build} />
          {twin ? <ButtonLink to={compareLink(twin, job)}>Compare both scenes</ButtonLink> : <BuildAgain job={job} pickEngine />}
        </Actions>
      </div>
    </Panel>
  )
}
