import { ReactNode, RefObject, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { sceneName } from '../../lib/format'
import { isActive } from '../../lib/status'
import { removeSnapshot } from '../../lib/snapshots'
import { ApiError, cancelJob, deleteJob } from '../../services/api'
import { JobStatus } from '../../types'
import { TrashIcon } from '../icons'
import { Button, ButtonSize, ButtonVariant, ConfirmDialog, IconButton } from '../ui'
import { sameScenes } from './facts'
import { useHere } from './useHere'

/** So little is needed that a page which only knows the id and the status can use it too. */
export interface JobRef {
  job_id: string
  status: JobStatus
  original_filename?: string | null
}

/** One that waits or runs has to be cancelled first. */
export const canDelete = (job: Pick<JobRef, 'status'>) => !isActive(job.status)

/** After the dialog gave the focus back to a button that is gone by now, or will be soon. */
function moveFocus(place?: RefObject<HTMLElement | null>) {
  setTimeout(() => {
    const target = place?.current ?? document.getElementById('content')
    target?.focus({ preventScroll: true })
  })
}

interface AskProps {
  open: boolean
  onClose: () => void
  /** What gets the focus when it is done, because the button that was pressed is gone. Without it the content of the page. */
  focus?: RefObject<HTMLElement | null>
}

/** Asks, deletes a job that is over, and loads the list again. */
export function DeleteDialog({
  job,
  open,
  onClose,
  onDeleted,
  focus,
}: AskProps & {
  job: JobRef
  /** After the list was loaded again without it. A page about this job leaves here. */
  onDeleted?: (jobId: string) => void
}) {
  const { jobs, reload } = useJobs()
  const here = useHere()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const listed = jobs?.find(({ job_id }) => job_id === job.job_id)
  const shared = listed ? sameScenes(listed, jobs).length > 0 : false
  const name = sceneName(job.original_filename ?? null)
  const ready = job.status === 'ready'

  function close() {
    // Too late to keep it, so the dialog stays until there is an answer.
    if (busy) return
    setError(null)
    onClose()
  }

  async function remove() {
    setBusy(true)
    setError(null)
    try {
      await deleteJob(job.job_id).catch((cause) => {
        // Somebody else was faster.
        if (!(cause instanceof ApiError && cause.status === 404)) throw cause
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not delete it.')
      setBusy(false)
      return
    }
    void removeSnapshot(job.job_id)
    // Asked before the list is loaded, because that can take this dialog away too.
    const left = !here.current
    await reload()
    if (left) return
    setBusy(false)
    moveFocus(focus)
    onClose()
    onDeleted?.(job.job_id)
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={close}
      title={name === 'Untitled' ? `Delete this ${ready ? 'scene' : 'build'}?` : `Delete ${name}?`}
      confirm={busy ? 'Deleting' : 'Delete'}
      cancel="Keep it"
      onConfirm={() => void remove()}
      busy={busy}
      error={error}
    >
      <p>
        {shared
          ? `${ready ? 'The scene and its' : 'Its'} files are removed from your computer. Other scenes of the same photos stay.`
          : `${ready ? 'The scene, its' : 'Its'} photos and files are removed from your computer.`}{' '}
        This cannot be undone.
      </p>
    </ConfirmDialog>
  )
}

interface ActionProps {
  size?: ButtonSize
  edge?: 'start' | 'end'
  className?: string
  focus?: AskProps['focus']
}

/** Deletes a job after a question. Nothing for one that waits or runs, and for people who only look on. */
export function DeleteJob({
  job,
  onDeleted,
  focus,
  icon = false,
  variant = 'danger',
  size,
  edge,
  className,
  children = 'Delete',
}: ActionProps & {
  job: JobRef
  onDeleted?: (jobId: string) => void
  /** Only the sign, for a narrow place. Its name is then "Delete living-room". */
  icon?: boolean
  variant?: ButtonVariant
  children?: ReactNode
}) {
  const { canManage } = useBackend()
  const [open, setOpen] = useState(false)
  if (!canManage || !canDelete(job)) return null
  const name = sceneName(job.original_filename ?? null)
  return (
    <>
      {icon ? (
        <IconButton
          label={`Delete ${name}`}
          icon={TrashIcon}
          variant={variant === 'word' ? 'quiet' : variant}
          edge={edge}
          className={className}
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        />
      ) : (
        <Button variant={variant} size={size} edge={edge} className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
          {children}
        </Button>
      )}
      <DeleteDialog job={job} open={open} onClose={() => setOpen(false)} onDeleted={onDeleted} focus={focus} />
    </>
  )
}

/** Asks, cancels a job that waits or runs, and loads the list again. */
export function CancelDialog({
  job,
  open,
  onClose,
  onCancelled,
  focus,
}: AskProps & {
  job: JobRef
  /** For a page that asks for the state of the job itself. */
  onCancelled?: (jobId: string) => void | Promise<void>
}) {
  const { reload } = useJobs()
  const here = useHere()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function close() {
    if (busy) return
    setError(null)
    onClose()
  }

  async function cancel() {
    setBusy(true)
    setError(null)
    try {
      await cancelJob(job.job_id)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not cancel the build.')
      setBusy(false)
      return
    }
    const left = !here.current
    await Promise.all([reload(), onCancelled?.(job.job_id)])
    if (left) return
    setBusy(false)
    moveFocus(focus)
    onClose()
  }

  return (
    <ConfirmDialog
      open={open}
      onClose={close}
      title="Cancel this build?"
      confirm={busy ? 'Cancelling' : 'Cancel the build'}
      cancel="Keep building"
      onConfirm={() => void cancel()}
      busy={busy}
      error={error}
    >
      <p>
        {job.status === 'uploaded' ? 'It has not started yet.' : 'The work done so far is lost.'} The photos stay on your computer.
      </p>
    </ConfirmDialog>
  )
}

/** Cancels a job after a question. Nothing for jobs that are done, and for people who only look on. */
export function CancelBuild({
  job,
  onCancelled,
  focus,
  variant = 'danger',
  size,
  edge,
  className,
  children = 'Cancel the build',
}: ActionProps & {
  job: JobRef
  onCancelled?: (jobId: string) => void | Promise<void>
  variant?: ButtonVariant
  children?: ReactNode
}) {
  const { canManage } = useBackend()
  const [open, setOpen] = useState(false)
  if (!canManage || !isActive(job.status)) return null
  return (
    <>
      <Button variant={variant} size={size} edge={edge} className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {children}
      </Button>
      <CancelDialog job={job} open={open} onClose={() => setOpen(false)} onCancelled={onCancelled} focus={focus} />
    </>
  )
}
