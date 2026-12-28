import { ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { BackendState } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { isActive, stepText } from '../../lib/status'
import { getFileUrl } from '../../services/api'
import { AnyJob, BuildAgain, DeleteJob, isOnePhoto, photoCount } from '../job'
import ServerNotice from '../ServerNotice'
import { Button, ButtonLink, Panel, Region, Work } from '../ui'
import StageMessage from './StageMessage'
import { ResultProblem } from './useResult'

function Whole({ children }: { children: ReactNode }) {
  return (
    <Work layout="whole">
      <Region area="main" className="flex flex-col">
        {children}
      </Region>
    </Work>
  )
}

/** While nothing is known about the scene yet. */
export function SceneWaiting() {
  return (
    <Whole>
      <StageMessage status state="waiting" numbers={false} title="Looking for the scene" />
    </Whole>
  )
}

/** No scene can be shown, because the server does not know it, does not answer, or does not let this browser in. */
export function SceneProblem({ problem, state, onRetry }: { problem: ResultProblem; state: BackendState; onRetry: () => void }) {
  if (state === 'checking') return <SceneWaiting />
  // A website without a server also answers 404, so that counts only when there is one.
  if (state !== 'offline' && (problem.status === 404 || problem.status === 422)) {
    return (
      <Whole>
        <StageMessage
          alert
          title="This scene does not exist"
          actions={
            <>
              <ButtonLink to="/jobs" variant="key">
                See all scenes
              </ButtonLink>
              <ButtonLink to="/demo" size="lg">
                Explore the demo scene
              </ButtonLink>
            </>
          }
        >
          <p>It may have been deleted, or the link is incomplete.</p>
        </StageMessage>
      </Whole>
    )
  }
  const closed = problem.status === 401 || problem.status === 403
  if (state === 'offline' || (closed && state !== 'ready')) {
    return (
      <Work layout="whole">
        <Panel area="main" label="Your computer">
          <p className="border-b px-pad py-3 text-center">
            {state === 'offline'
              ? 'This scene is on the computer that built it. It opens here when that computer is connected.'
              : 'This scene opens here as soon as the server lets you in.'}
          </p>
          <ServerNotice state={state} />
        </Panel>
      </Work>
    )
  }
  return (
    <Whole>
      <StageMessage
        alert
        title="The scene could not be loaded"
        actions={
          <Button variant="key" onClick={onRetry}>
            Try again
          </Button>
        }
      >
        <p>{problem.text}</p>
      </StageMessage>
    </Whole>
  )
}

/** A job that has no scene, or not yet. */
export function NoScene({ job }: { job: AnyJob }) {
  const { jobs } = useJobs()
  const navigate = useNavigate()
  const { status, error } = job
  const thumbnail = jobs?.find(({ job_id }) => job_id === job.job_id)?.thumbnail
  const photos = photoCount(job)
  const print = {
    photo: thumbnail ? getFileUrl(thumbnail) : null,
    marks: photos > 1 ? photos : undefined,
    numbers: false,
  }
  const running = isActive(status)
  const progress = (
    <ButtonLink to={`/processing/${job.job_id}`} variant={running ? 'key' : 'tint'} size="lg">
      {running ? 'See the progress' : 'See what happened'}
    </ButtonLink>
  )

  if (running) {
    return (
      <Whole>
        <StageMessage
          status
          {...print}
          state={status === 'uploaded' ? 'still' : 'running'}
          title={status === 'uploaded' ? 'This build waits its turn' : 'This scene is being built'}
          actions={progress}
        >
          <p>{status !== 'uploaded' && `${stepText(status, isOnePhoto(job))}. `}It opens here by itself when it is ready.</p>
        </StageMessage>
      </Whole>
    )
  }
  const failed = status === 'failed'
  const lost = status === 'ready'
  return (
    <Whole>
      <StageMessage
        {...print}
        state="stopped"
        alert={failed}
        title={lost ? 'This job has no 3D file' : failed ? 'This build failed' : 'This build was cancelled'}
        actions={
          <>
            <BuildAgain job={job} variant="key" size="lg" />
            {!lost && progress}
            <DeleteJob job={job} size="lg" onDeleted={() => navigate('/jobs')} />
          </>
        }
      >
        <p>
          {lost
            ? 'The file may have been moved or deleted on the server.'
            : failed
              ? (error ?? 'The server gave no reason.')
              : 'It has no scene. The same photos can be built again.'}
        </p>
      </StageMessage>
    </Whole>
  )
}
