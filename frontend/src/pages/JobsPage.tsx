import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { deleteFailedJob, listJobs } from '../services/api'
import { JobStatus, JobSummary } from '../types'
import LogPanel from '../components/LogPanel'

type FilterOption = 'all' | JobStatus

const FILTERS: { value: FilterOption; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'ready', label: 'Ready' },
  { value: 'training', label: 'Training' },
  { value: 'posing', label: 'Posing' },
  { value: 'uploaded', label: 'Queued' },
  { value: 'cancelled', label: 'Cancelled' },
  { value: 'failed', label: 'Failed' },
]

const STATUS_BADGE: Record<JobStatus, string> = {
  uploaded: 'bg-gray-100 text-gray-700 border-gray-200',
  posing: 'bg-blue-50 text-blue-700 border-blue-200',
  training: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  cancelled: 'bg-amber-50 text-amber-700 border-amber-200',
  ready: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  failed: 'bg-red-50 text-red-700 border-red-200',
}

function formatBytes(n: number | null): string {
  if (n == null) return '—'
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

export default function JobsPage() {
  const navigate = useNavigate()
  const [jobs, setJobs] = useState<JobSummary[]>([])
  const [filter, setFilter] = useState<FilterOption>('all')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [showLogs, setShowLogs] = useState(false)
  const [deletingJobId, setDeletingJobId] = useState<string | null>(null)

  const fetchJobs = useCallback(async (activeRef = true) => {
    try {
      const data = await listJobs()
      if (!activeRef) return
      setJobs(data.jobs)
      setError(null)
    } catch (err) {
      if (!activeRef) return
      setError(err instanceof Error ? err.message : 'Failed to load jobs')
    } finally {
      if (activeRef) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    let active = true
    const poll = () => {
      void fetchJobs(active)
    }
    poll()
    const interval = setInterval(poll, 4000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [fetchJobs])

  const filtered = filter === 'all' ? jobs : jobs.filter((j) => j.status === filter)
  const counts = jobs.reduce<Record<string, number>>((acc, j) => {
    acc[j.status] = (acc[j.status] || 0) + 1
    return acc
  }, {})

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
        <div>
          <h1 className="text-3xl font-bold text-gray-900 mb-1">Trained Scenes</h1>
          <p className="text-gray-600">
            Every 3DGRUT reconstruction you've ever launched, discovered from
            the outputs directory.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowLogs((v) => !v)}
            className="px-3 py-2 text-sm border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
          >
            {showLogs ? 'Hide server logs' : 'Show server logs'}
          </button>
          <Link
            to="/"
            className="px-3 py-2 text-sm bg-gray-900 text-white rounded-lg hover:bg-gray-800"
          >
            + New Reconstruction
          </Link>
        </div>
      </div>

      {showLogs && (
        <div className="mb-6">
          <LogPanel title="All backend logs" />
        </div>
      )}

      <div className="flex flex-wrap gap-2 mb-6">
        {FILTERS.map(({ value, label }) => {
          const count =
            value === 'all'
              ? jobs.length
              : counts[value] || 0
          const isActive = filter === value
          return (
            <button
              key={value}
              onClick={() => setFilter(value)}
              className={`px-3 py-1.5 rounded-full text-sm border transition-colors ${
                isActive
                  ? 'bg-gray-900 text-white border-gray-900'
                  : 'bg-white text-gray-700 border-gray-200 hover:border-gray-400'
              }`}
            >
              {label}
              <span
                className={`ml-2 text-xs ${
                  isActive ? 'text-gray-300' : 'text-gray-500'
                }`}
              >
                {count}
              </span>
            </button>
          )
        })}
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-20">
          <div className="animate-spin h-8 w-8 border-4 border-gray-900 border-t-transparent rounded-full" />
        </div>
      ) : error ? (
        <div className="p-4 bg-red-50 border border-red-200 rounded-lg text-red-700">
          {error}
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-20 text-center text-gray-500">
          <p className="mb-2">No jobs match this filter.</p>
          <Link to="/" className="text-gray-900 underline">
            Start your first reconstruction →
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((job) => {
            const created = new Date(job.created_at).toLocaleString()
            const canOpen = job.has_artifact
            const inner = (
              <div
                className={`h-full flex flex-col bg-white border rounded-xl overflow-hidden transition-shadow ${
                  canOpen
                    ? 'border-gray-200 hover:shadow-md hover:border-gray-300'
                    : 'border-gray-200'
                }`}
              >
                <div className="aspect-video bg-gray-100 flex items-center justify-center overflow-hidden">
                  {job.thumbnail ? (
                    <img
                      src={job.thumbnail}
                      alt={`Thumbnail for ${job.job_id}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <svg
                      className="w-10 h-10 text-gray-300"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={1.5}
                        d="M20 7l-8-4-8 4m16 0l-8 4m8-4v10l-8 4m0-10L4 7m8 4v10M4 7v10l8 4"
                      />
                    </svg>
                  )}
                </div>
                <div className="p-4 flex-1 flex flex-col">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <p className="font-medium text-gray-900 truncate">
                      {job.original_filename || 'Untitled capture'}
                    </p>
                    <span
                      className={`shrink-0 text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border ${
                        STATUS_BADGE[job.status]
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 font-mono truncate mb-3">
                    {job.job_id}
                  </p>
                  <dl className="grid grid-cols-2 gap-y-1 text-xs text-gray-600 mb-3">
                    <dt className="text-gray-400">Created</dt>
                    <dd className="text-right">{created}</dd>
                    <dt className="text-gray-400">Inputs</dt>
                    <dd className="text-right">{job.input_count || '—'}</dd>
                    <dt className="text-gray-400">PLY size</dt>
                    <dd className="text-right">{formatBytes(job.ply_bytes)}</dd>
                    {job.metrics?.processing_time_s != null && (
                      <>
                        <dt className="text-gray-400">Train time</dt>
                        <dd className="text-right">
                          {job.metrics.processing_time_s}s
                        </dd>
                      </>
                    )}
                    {job.metrics?.device && (
                      <>
                        <dt className="text-gray-400">Device</dt>
                        <dd className="text-right truncate">
                          {job.metrics.device}
                        </dd>
                      </>
                    )}
                  </dl>
                  {job.error && (
                    <p className="text-xs text-red-600 mb-3 line-clamp-3">
                      {job.error}
                    </p>
                  )}
                  <div className="mt-auto flex items-center gap-2 text-sm">
                    {canOpen ? (
                      <span className="text-gray-900 font-medium">
                        Open viewer →
                      </span>
                    ) : job.status === 'failed' ? (
                      <span className="text-red-600">View logs →</span>
                    ) : (
                      <span className="text-gray-500">Track progress →</span>
                    )}
                  </div>
                </div>
              </div>
            )

            return (
              <div
                key={job.job_id}
                className="block relative"
              >
                {job.status === 'failed' && (
                  <button
                    onClick={async (e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      if (deletingJobId) return
                      const confirmed = window.confirm(
                        `Delete failed job ${job.job_id}? This removes its output folder permanently.`
                      )
                      if (!confirmed) return
                      setDeletingJobId(job.job_id)
                      try {
                        await deleteFailedJob(job.job_id)
                        await fetchJobs(true)
                      } catch (err) {
                        setError(err instanceof Error ? err.message : 'Failed to delete failed job')
                      } finally {
                        setDeletingJobId(null)
                      }
                    }}
                    disabled={deletingJobId === job.job_id}
                    className="absolute top-2 right-2 z-10 px-2.5 py-1 text-xs rounded-md border border-red-300 text-red-700 bg-white hover:bg-red-50 disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {deletingJobId === job.job_id ? 'Deleting...' : 'Delete'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const href = canOpen ? `/view/${job.job_id}` : `/processing/${job.job_id}`
                    navigate(href)
                  }}
                  className="w-full text-left"
                >
                  {inner}
                </button>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
