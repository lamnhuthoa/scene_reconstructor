import EnginesPanel, { OwnEngine } from '../components/home/EnginesPanel'
import { DemoStage, SceneStage, WaitingStage } from '../components/home/HomeStage'
import HowItWorks from '../components/home/HowItWorks'
import RecentScenes, { RecentFailed, RecentLoading } from '../components/home/RecentScenes'
import {
  BuildingNow,
  CannotBuild,
  Connect,
  GoodPhotos,
  LastFailed,
  Looking,
  NoList,
  SceneFacts,
} from '../components/home/StatePanel'
import { usePage } from '../components/shell/page'
import { Panel, StartRows, Work } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'
import { canUseOwnComputer, getLocalPort } from '../services/backend'
import { JobSummary } from '../types'

/**
 * The hub, with rows that are never lower than what they hold. The dock gives way first when the
 * window is low. A panel with a picture or facts shares the height that is left with Start, and a
 * short note leaves it all to Start.
 */
const hub = (side: 'shares' | 'note') => ({
  template: [
    '"stage top" minmax(min-content,3fr)',
    `"stage side" ${side === 'note' ? 'min-content' : 'var(--side-row)'}`,
    '"low end" minmax(min-content,var(--base))',
    '/ minmax(0,1fr) var(--side)',
  ].join(' '),
  rows: 'var(--stage-rows)',
  className: 'home lg:overflow-y-auto',
})

function Start() {
  return (
    <Panel title="Start" area="top">
      <StartRows fill />
    </Panel>
  )
}

/** For visitors, and for a server that does not let this browser in. */
function Published() {
  usePage({ hint: 'The demo runs in this browser. Nothing is uploaded.' })
  return (
    <Work {...hub('note')}>
      <DemoStage text="On your own computer, with a built-in engine or your own." />
      <Start />
      <Connect />
      <OwnEngine half />
      <HowItWorks guide />
    </Work>
  )
}

function newestScene(jobs: JobSummary[]): JobSummary | undefined {
  return jobs.find((job) => job.status === 'ready' && job.has_artifact)
}

/** Another scene from the same photos. */
function twinOf(scene: JobSummary, jobs: JobSummary[]): JobSummary | undefined {
  return jobs.find(
    (job) =>
      job.job_id !== scene.job_id && job.status === 'ready' && job.has_artifact && job.source_id && job.source_id === scene.source_id,
  )
}

function Connected() {
  const { state } = useBackend()
  const { jobs, active, error } = useJobs()
  usePage({ hint: 'Your computer builds one scene at a time. Others wait their turn.' })

  const scene = newestScene(jobs ?? [])
  const [leader, ...others] = active
  // What is shown as building now is not repeated.
  const recent = jobs?.filter((job) => job !== leader) ?? []

  const side = () => {
    if (leader) return <BuildingNow job={leader} others={others.length} />
    if (state !== 'ready') return <CannotBuild />
    if (!jobs) return <NoList failed={error !== null} />
    if (jobs[0]?.status === 'failed') return <LastFailed job={jobs[0]} />
    return scene ? <SceneFacts job={scene} twin={twinOf(scene, jobs)} /> : <GoodPhotos />
  }

  return (
    <Work {...hub(leader || (jobs && state === 'ready') ? 'shares' : 'note')}>
      {scene ? (
        <SceneStage key={scene.job_id} job={scene} />
      ) : jobs || error ? (
        <DemoStage
          text={
            jobs
              ? 'Your first scene will stand here. Until then, look at the demo.'
              : 'Your scenes could not be loaded. The demo works without them.'
          }
        />
      ) : (
        <WaitingStage label="Loading your scenes" />
      )}
      <Start />
      {side()}
      {recent.length ? (
        <RecentScenes jobs={recent} count={jobs?.length ?? 0} />
      ) : jobs ? (
        <HowItWorks />
      ) : error ? (
        <RecentFailed />
      ) : (
        <RecentLoading />
      )}
      <EnginesPanel />
    </Work>
  )
}

/** A computer was used here before, so it is probably there again. */
function Checking() {
  usePage({ hint: 'The demo and your own 3D files work without a computer.' })
  return (
    <Work {...hub('note')}>
      <WaitingStage label="Looking for your computer" />
      <Start />
      <Looking />
      <OwnEngine half />
      <RecentLoading />
    </Work>
  )
}

export default function HomePage() {
  const { state, canManage } = useBackend()
  if (canManage) return <Connected />
  // Most visitors have no computer to connect, so they do not wait for an answer.
  const expected = !canUseOwnComputer() || getLocalPort() !== null
  return state === 'checking' && expected ? <Checking /> : <Published />
}
