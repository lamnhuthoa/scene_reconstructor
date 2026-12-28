import { ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { Navigate, useNavigate, useParams } from 'react-router-dom'
import BuildStage from '../components/progress/BuildStage'
import { DetailsPanel, MeanwhilePanel, NextPanel, QueuePanel, StepsPanel, VisitorPanel } from '../components/progress/panels'
import { readProblem, tipsAfterCancel } from '../components/progress/problem'
import { AgainPanels, ReasonPanel, TipsPanel } from '../components/progress/stopped'
import { Build, useBuild } from '../components/progress/useBuild'
import { useOpening } from '../components/progress/useOpening'
import { nameOf, newsOf, stepOf } from '../components/progress/words'
import '../components/progress/progress.css'
import { UnpluggedIcon } from '../components/icons'
import { engineIsYours, engineOf } from '../components/job'
import LogPanel from '../components/LogPanel'
import ServerNotice from '../components/ServerNotice'
import { usePage } from '../components/shell/page'
import Turntable from '../components/stage/Turntable'
import { Button, ButtonLink, Column, Panel, Region, Toolbar, Work } from '../components/ui'
import { BackendState, useBackend } from '../hooks/useBackend'
import { useDesktop, useWide } from '../hooks/useMedia'
import { isActive, stepText } from '../lib/status'

const BACK = { to: '/jobs', label: 'Back to the scenes' }
const HINTS = {
  active: 'The scene opens by itself when it is ready, unless you are using this page.',
  ready: 'The scene is on your computer now.',
  stopped: 'The photos of a build stay on your computer until you delete it.',
}

/** The height of the docked action, which the panel over it gives up. */
const ACTION = '88px'

/** An empty turntable: there is nothing to show, or not yet. */
function Empty({ title, text, action, alert }: { title?: string; text?: string; action?: ReactNode; alert?: boolean }) {
  usePage({ title: 'Build', back: BACK })
  return (
    <Work layout="whole">
      <Region area="main" className="flex flex-col items-center justify-center bg-floor px-pad py-8">
        <div className="aspect-[2.3/1] w-full max-w-2xl">
          <Turntable
            className="!bg-none"
            numbers={false}
            state={title ? 'still' : 'waiting'}
            label={
              !title && (
                <p role="status" className="text-ink">
                  Loading the build
                </p>
              )
            }
          />
        </div>
        {title && (
          <div role={alert ? 'alert' : undefined} className="mt-4 max-w-lg text-center">
            <h2 className="text-head">{title}</h2>
            <p className="mt-1.5 break-words">{text}</p>
          </div>
        )}
        {action && <div className="mt-5">{action}</div>}
      </Region>
    </Work>
  )
}

/** The way in comes first: without the computer or its key nothing is known about the build. */
function NoAccess({ state }: { state: Exclude<BackendState, 'ready'> }) {
  usePage({ title: 'Build', back: BACK, hint: 'The build goes on without this page.' })
  return (
    <Work template={`"bar" var(--tool) "main" minmax(0,1fr) / minmax(0,1fr)`}>
      <Toolbar>
        <UnpluggedIcon className="h-5 w-5 text-ink-2" />
        <p className="min-w-0 flex-1">
          {state === 'offline' ? 'This build is on a computer that is not connected.' : 'This build is on a server that does not know you yet.'}
        </p>
      </Toolbar>
      <Panel area="main" label="Your computer">
        <ServerNotice state={state} />
      </Panel>
    </Work>
  )
}

/** Marks the tab of the browser when a build ended there while somebody was elsewhere. */
function useTabTitle(build: Build, name: string) {
  const { status } = build
  const word = status === 'ready' ? 'Ready' : status === 'failed' ? 'Failed' : null
  useEffect(() => {
    if (!word) return
    const before = document.title
    document.title = `${word}: ${name}`
    return () => {
      document.title = before
    }
  }, [word, name])
}

function Progress({ build, refetch }: { build: Build; refetch: () => Promise<void> }) {
  const navigate = useNavigate()
  const { health } = useBackend()
  const wide = useWide()
  const desktop = useDesktop()
  const heading = useRef<HTMLHeadingElement>(null)
  const { id, status, job, message, onePhoto, manages, before, lostSince } = build
  const name = nameOf(build)
  const active = isActive(status)
  const stopped = status === 'failed' || status === 'cancelled'

  const own = job ? engineIsYours(engineOf(job), health) : false
  const problem = useMemo(() => readProblem(message, { onePhoto, own }), [message, onePhoto, own])

  usePage({
    title: name === 'Untitled' ? 'Build' : name,
    back: BACK,
    hint: active ? HINTS.active : manages ? HINTS[status === 'ready' ? 'ready' : 'stopped'] : undefined,
  })
  useTabTitle(build, name)
  const { left, stay } = useOpening(status === 'ready', () => void navigate(`/view/${encodeURIComponent(id)}`, { replace: true }))

  // The button that had the focus can be gone when the build moves on.
  const phase = active ? 'active' : status
  const shown = useRef(phase)
  useEffect(() => {
    if (shown.current === phase) return
    shown.current = phase
    if (document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [phase])

  const known = job && { ...build, job }
  const looks = [status === 'ready' && 'is-ready', stopped && 'is-stopped', lostSince !== null && 'is-lost']
  const log = manages && (
    <LogPanel
      key="log"
      jobId={id}
      title="Job log"
      area="low"
      folded={!wide}
      half={known !== null}
      state={lostSince !== null ? 'lost' : active ? 'live' : 'ended'}
      maxLines={500}
    />
  )
  const details = known && <DetailsPanel key="details" build={known} />

  let template: string
  let regions: ReactNode
  if (stopped) {
    const reason = status === 'failed' && <ReasonPanel problem={problem} message={message} />
    const tips =
      manages &&
      (status === 'failed' ? (
        <TipsPanel title="What can help" tips={problem.tips} />
      ) : (
        <TipsPanel title="When you build again" tips={tipsAfterCancel(onePhoto)} />
      ))
    const again = !manages ? (
      <VisitorPanel text="Only the owner of the computer that built it can see more." />
    ) : (
      <AgainPanels build={build} photosFirst={problem.photos && status === 'failed'} />
    )
    const under = reason ? ['"reason side" fit-content(45%)'] : []
    template = manages
      ? ['"stage side" minmax(128px,1fr)', ...under, `"low end" minmax(min-content,calc(var(--base) - ${ACTION})) "low action" ${ACTION}`].join(' ')
      : `"stage side" minmax(0,1fr) "${reason ? 'reason' : 'stage'} end" max-content`
    regions = desktop ? (
      <>
        {reason}
        <Column>
          {tips}
          {details}
        </Column>
        {again}
        {log}
      </>
    ) : (
      <>
        {reason}
        {tips}
        {again}
        {details}
        {log}
      </>
    )
  } else {
    const steps = before.length ? <QueuePanel key="steps" before={before} /> : <StepsPanel key="steps" build={build} />
    const meanwhile = active ? (
      <MeanwhilePanel key="next" build={build} onCancelled={refetch} />
    ) : (
      known &&
      (manages ? (
        <NextPanel key="next" build={known} />
      ) : (
        <VisitorPanel key="next" text="Whoever has the link to this page can look at the scene." />
      ))
    )
    template = `"stage top" max-content "stage side" minmax(148px,1fr) ${
      manages ? '"low end" minmax(min-content,var(--base))' : '"stage end" max-content'
    }`
    // The order that people see, for the keyboard too.
    regions = desktop ? [steps, details, meanwhile, log] : [steps, meanwhile, details, log]
  }

  return (
    <Work
      className={`build lg:overflow-y-auto ${looks.filter(Boolean).join(' ')}`}
      rows="var(--stage-rows)"
      template={`${template} / minmax(0,1fr) var(--side)`}
    >
      <BuildStage build={build} left={left} stay={stay} heading={heading} />
      {regions}
      <p role="status" className="sr-only">
        {newsOf(build, stepText(stepOf(build), onePhoto), left !== null)}
      </p>
    </Work>
  )
}

/** Everything about one build. Another one starts from the beginning. */
function BuildPage({ jobId }: { jobId: string }) {
  const { state } = useBackend()
  const { build, notFound, connectionError, refetch } = useBuild(jobId)
  // A build that was over before this page opened has nothing to tell here.
  const [followed, setFollowed] = useState(false)
  if (build && build.status !== 'ready' && !followed) setFollowed(true)

  if (notFound) {
    return (
      <Empty
        title="This build does not exist"
        text="It may have been deleted, or the link is incomplete."
        action={
          <ButtonLink to="/jobs" variant="key">
            See all scenes
          </ButtonLink>
        }
      />
    )
  }
  if (!build) {
    if (connectionError === null || state === 'checking') return <Empty />
    if (state === 'offline' || state === 'locked' || state === 'local_only') return <NoAccess state={state} />
    return (
      <Empty
        alert
        title="The build could not be loaded"
        text={connectionError}
        action={
          <Button variant="dark" size="lg" onClick={() => void refetch()}>
            Try again
          </Button>
        }
      />
    )
  }
  if (build.status === 'ready' && !followed) return <Navigate to={`/view/${encodeURIComponent(jobId)}`} replace />
  return <Progress build={build} refetch={refetch} />
}

export default function ProcessingPage() {
  const { jobId = '' } = useParams<{ jobId: string }>()
  return <BuildPage key={jobId} jobId={jobId} />
}
