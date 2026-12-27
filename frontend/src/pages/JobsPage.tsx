import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertIcon, SplatsIcon, TrashIcon } from '../components/icons'
import LogPanel from '../components/LogPanel'
import ServerNotice from '../components/ServerNotice'
import { Button, ButtonLink, ErrorNote, Loading, Message, PageHeader, StatusBadge, statusLabel } from '../components/ui'
import { useBackend } from '../hooks/useBackend'
import { engineText } from '../lib/engines'
import { formatBytes, formatDuration, sceneName } from '../lib/format'
import { deleteFailedJob, getFileUrl, listJobs } from '../services/api'
import { JobStatus, JobSummary } from '../types'

const STATUSES: JobStatus[] = ['ready', 'training', 'posing', 'uploaded', 'cancelled', 'failed']

function JobCard({ job, onDelete }: { job: JobSummary; onDelete: (job: JobSummary) => void }) {
  const name = sceneName(job.original_filename)
  const facts = [
    job.input_count ? `${job.input_count} ${job.input_count === 1 ? 'photo' : 'photos'}` : null,
    job.ply_bytes ? formatBytes(job.ply_bytes) : null,
    job.metrics?.processing_time_s ? formatDuration(job.metrics.processing_time_s) : null,
  ].filter(Boolean)

  return (
    <li className="relative flex flex-col overflow-hidden rounded-xl border border-line bg-white transition-colors focus-within:border-jade hover:border-jade">
      <div className="relative flex aspect-video items-center overflow-hidden justify-center bg-jade-tint text-jade">
        {job.thumbnail ? (
          <img src={getFileUrl(job.thumbnail)} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        ) : (
          <SplatsIcon className="h-10 w-10" />
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-5">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate font-medium">
            <Link to={job.has_artifact ? `/view/${job.job_id}` : `/processing/${job.job_id}`} className="after:absolute after:inset-0">
              {name}
            </Link>
          </h2>
          <StatusBadge status={job.status} />
        </div>
        <p className="text-sm text-ink-soft">{new Date(job.created_at).toLocaleString()}</p>
        {facts.length > 0 && <p className="text-sm text-ink-soft">{facts.join(', ')}</p>}
        {job.metrics && job.status === 'ready' && (
          <p className="text-sm text-ink-soft">Made with {engineText(job.metrics.pipeline_mode).name}</p>
        )}
        {job.error && <p className="line-clamp-3 break-words text-sm text-red-700">{job.error}</p>}
      </div>
      {job.status === 'failed' && (
        <button
          type="button"
          aria-label={`Delete ${name}`}
          title="Delete"
          onClick={() => onDelete(job)}
          className="absolute right-3 top-3 z-10 flex h-11 w-11 items-center justify-center rounded-lg border border-red-200 bg-white text-red-700 hover:border-red-400"
        >
          <TrashIcon />
        </button>
      )}
    </li>
  )
}

function JobList() {
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [filter, setFilter] = useState<JobStatus | 'all'>('all')
  const [error, setError] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [showLogs, setShowLogs] = useState(false)

  const load = useCallback(async () => {
    try {
      setJobs((await listJobs()).jobs)
      setError(null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not load the scenes.')
    }
  }, [])

  useEffect(() => {
    void load()
    const timer = setInterval(() => {
      if (!document.hidden) void load()
    }, 4000)
    return () => clearInterval(timer)
  }, [load])

  async function remove(job: JobSummary) {
    const name = sceneName(job.original_filename)
    if (!window.confirm(`Delete "${name}" and its photos from the server? This cannot be undone.`)) return
    try {
      await deleteFailedJob(job.job_id)
      setDeleteError(null)
      await load()
    } catch (cause) {
      setDeleteError(cause instanceof Error ? cause.message : 'Could not delete the job.')
    }
  }

  if (!jobs) {
    if (!error) return <Loading label="Loading your scenes" />
    return (
      <Message icon={AlertIcon} tone="error" title="The scenes could not be loaded" actions={<Button onClick={() => void load()}>Try again</Button>}>
        <p>{error}</p>
      </Message>
    )
  }

  if (jobs.length === 0) {
    return (
      <Message
        icon={SplatsIcon}
        title="No scenes yet"
        actions={
          <ButtonLink to="/upload" variant="primary">
            Upload photos
          </ButtonLink>
        }
      >
        <p>Upload photos to build your first one. It will show up here.</p>
      </Message>
    )
  }

  const present = STATUSES.filter((status) => jobs.some((job) => job.status === status))
  // The last job of a status may be gone after a refresh.
  const active = filter !== 'all' && present.includes(filter) ? filter : 'all'
  const shown = active === 'all' ? jobs : jobs.filter((job) => job.status === active)

  return (
    <div className="space-y-6">
      {(error || deleteError) && <ErrorNote>{deleteError ?? `${error} Showing the last known list.`}</ErrorNote>}
      <div role="group" aria-label="Filter by status" className="flex flex-wrap justify-center gap-2">
        {(['all', ...present] as const).map((status) => (
          <button
            key={status}
            type="button"
            aria-pressed={active === status}
            onClick={() => setFilter(status)}
            className="min-h-11 rounded-full border border-line bg-white px-4 text-sm font-medium text-ink-soft transition-colors hover:border-jade aria-pressed:border-jade aria-pressed:bg-jade-tint aria-pressed:text-jade-dark"
          >
            {status === 'all' ? 'All' : statusLabel(status)}{' '}
            {status === 'all' ? jobs.length : jobs.filter((job) => job.status === status).length}
          </button>
        ))}
      </div>
      <ul className="flex flex-wrap justify-center gap-5 [&>li]:w-full sm:[&>li]:w-[calc(50%-0.625rem)] lg:[&>li]:w-[calc(33.333%-0.84rem)]">
        {shown.map((job) => (
          <JobCard key={job.job_id} job={job} onDelete={(target) => void remove(target)} />
        ))}
      </ul>
      <div className="flex justify-center">
        <Button aria-expanded={showLogs} onClick={() => setShowLogs((v) => !v)}>
          {showLogs ? 'Hide the server log' : 'Show the server log'}
        </Button>
      </div>
      {showLogs && <LogPanel title="Server log" />}
    </div>
  )
}

export default function JobsPage() {
  const { state, canManage } = useBackend()
  return (
    <>
      <PageHeader title="Scenes">Everything built on this server, newest first.</PageHeader>
      {canManage || state === 'ready' ? <JobList /> : <ServerNotice state={state} />}
    </>
  )
}
