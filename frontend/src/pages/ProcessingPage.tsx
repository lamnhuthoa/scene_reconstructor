import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { AlertIcon, CamerasIcon, CloseIcon, PhotosIcon, SplatsIcon, UnpluggedIcon } from '../components/icons'
import LogPanel from '../components/LogPanel'
import { Button, ButtonLink, ErrorNote, Loading, Message, PageHeader, Spinner } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { useJob } from '../hooks/useJob'
import { ONE_PHOTO_ENGINES } from '../lib/engines'
import { cancelJob } from '../services/api'
import { JobStatus } from '../types'

const STEPS: { status: JobStatus; name: string; icon: typeof PhotosIcon }[] = [
  { status: 'uploaded', name: 'Prepare photos', icon: PhotosIcon },
  { status: 'posing', name: 'Find cameras', icon: CamerasIcon },
  { status: 'training', name: 'Build in 3D', icon: SplatsIcon },
]

function Steps({ status, onePhoto }: { status: JobStatus; onePhoto: boolean }) {
  const steps = onePhoto ? STEPS.filter((step) => step.status !== 'posing') : STEPS
  // One photo has no camera step, so that status belongs to preparation.
  const shown = onePhoto && status === 'posing' ? 'uploaded' : status
  const current = steps.findIndex((step) => step.status === shown)
  return (
    <ol className="mx-auto flex max-w-xl justify-center gap-2">
      {steps.map(({ name, icon: Icon }, index) => (
        <li
          key={name}
          aria-current={index === current ? 'step' : undefined}
          className={`flex flex-1 flex-col items-center gap-3 text-center text-sm ${
            index === current ? 'font-medium text-jade-dark' : index < current ? 'text-ink' : 'text-ink-soft opacity-60'
          }`}
        >
          <span className="relative flex h-16 w-16 items-center justify-center">
            {index === current ? (
              <Spinner className="absolute inset-0 h-16 w-16" />
            ) : (
              <span className={`absolute inset-0 rounded-full border-2 ${index < current ? 'border-jade' : 'border-line'}`} />
            )}
            <Icon className="h-7 w-7" />
          </span>
          {name}
        </li>
      ))}
    </ol>
  )
}

export default function ProcessingPage() {
  const { jobId } = useParams<{ jobId: string }>()
  const navigate = useNavigate()
  const { canManage } = useBackend()
  const { status, message, pipeline, notFound, connectionError, refetch } = useJob(jobId)
  const [cancelling, setCancelling] = useState(false)
  const [cancelError, setCancelError] = useState<string | null>(null)

  useEffect(() => {
    if (status === 'ready') navigate(`/view/${jobId}`, { replace: true })
  }, [status, jobId, navigate])

  if (notFound) {
    return (
      <Message icon={UnpluggedIcon} title="This job does not exist" actions={<ButtonLink to="/jobs">See all scenes</ButtonLink>}>
        <p>It may have been deleted, or the link is incomplete.</p>
      </Message>
    )
  }

  if (status === null || status === 'ready') {
    if (!connectionError) return <Loading label="Loading the job" />
    return (
      <Message icon={UnpluggedIcon} tone="error" title="The job could not be loaded" actions={<Button onClick={() => void refetch()}>Try again</Button>}>
        <p>{connectionError}</p>
      </Message>
    )
  }

  const log = canManage && <LogPanel jobId={jobId} title="Job log" className="mt-8" />

  if (status === 'failed' || status === 'cancelled') {
    const failed = status === 'failed'
    return (
      <>
        <Message
          icon={failed ? AlertIcon : CloseIcon}
          tone={failed ? 'error' : 'calm'}
          title={failed ? 'The scene could not be built' : 'The job was cancelled'}
          actions={
            <>
              <ButtonLink to="/upload" variant="primary">
                Upload photos again
              </ButtonLink>
              <ButtonLink to="/jobs">See all scenes</ButtonLink>
            </>
          }
        >
          {failed && <p className="whitespace-pre-line text-sm">{message}</p>}
        </Message>
        {log}
      </>
    )
  }

  async function cancel() {
    if (!jobId || !window.confirm('Cancel this job? The work done so far will be lost.')) return
    setCancelling(true)
    setCancelError(null)
    try {
      await cancelJob(jobId)
      await refetch()
    } catch (cause) {
      setCancelError(cause instanceof Error ? cause.message : 'Could not cancel the job.')
    } finally {
      setCancelling(false)
    }
  }

  return (
    <>
      <PageHeader title="Building in 3D">
        This can take from a minute to an hour. You can close this page and come back later.
      </PageHeader>
      <Steps status={status} onePhoto={ONE_PHOTO_ENGINES.includes(pipeline ?? '')} />
      <p aria-live="polite" className="mx-auto mt-8 max-w-xl break-words text-center text-ink-soft">
        {message}
      </p>
      <div className="mx-auto mt-6 flex max-w-xl flex-col items-center gap-4">
        {connectionError && <ErrorNote>{connectionError} The job may still be running. Trying again.</ErrorNote>}
        {cancelError && <ErrorNote>{cancelError}</ErrorNote>}
        {canManage && (
          <Button variant="danger" disabled={cancelling} onClick={() => void cancel()}>
            {cancelling ? 'Cancelling' : 'Cancel the job'}
          </Button>
        )}
      </div>
      {log}
    </>
  )
}
