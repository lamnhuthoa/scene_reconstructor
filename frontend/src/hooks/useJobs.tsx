import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { activeJobs } from '../lib/status'
import { ApiError, listJobs } from '../services/api'
import { JobSummary } from '../types'
import { useBackend } from './useBackend'

export const BUSY_MS = 4000
export const IDLE_MS = 15000

interface Jobs {
  /** Newest first. Null until the first answer, and while no computer is connected. */
  jobs: JobSummary[] | null
  /** Unfinished jobs, the running one first. */
  active: JobSummary[]
  /** The last request failed. `jobs` then still holds the last known list. */
  error: string | null
  /** Ask again now, for example after a job was deleted. */
  reload: () => Promise<void>
}

const JobsContext = createContext<Jobs | null>(null)

/** One poll of the job list for the whole app. */
export function JobsProvider({ children }: { children: ReactNode }) {
  const { canManage, refresh } = useBackend()
  const { pathname } = useLocation()
  const [jobs, setJobs] = useState<JobSummary[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Only the answer to the latest request counts.
  const latest = useRef(0)
  /** Requests without an answer. */
  const open = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latest.current
    open.current += 1
    try {
      const { jobs: list } = await listJobs()
      if (request !== latest.current) return
      setJobs(list)
      setError(null)
    } catch (cause) {
      if (request !== latest.current) return
      setError(cause instanceof Error ? cause.message : 'Could not load the scenes.')
      // Nothing answered: the bars must not say "ready" until their own next look.
      if (cause instanceof ApiError && cause.status === 0) void refresh()
    } finally {
      open.current -= 1
    }
  }, [refresh])

  const active = useMemo(() => activeJobs(jobs ?? []), [jobs])
  const busy = active.length > 0

  // Every page starts with a fresh list.
  useEffect(() => {
    if (canManage && !document.hidden) void reload()
  }, [canManage, pathname, reload])

  useEffect(() => {
    if (!canManage) return
    const timer = setInterval(
      () => {
        // A slow server would never be heard when each question makes the answer to the last one old.
        if (!document.hidden && !open.current) void reload()
      },
      busy ? BUSY_MS : IDLE_MS,
    )
    const onShow = () => {
      if (!document.hidden) void reload()
    }
    document.addEventListener('visibilitychange', onShow)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onShow)
    }
  }, [canManage, busy, reload])

  useEffect(() => {
    if (canManage) return
    // The list belongs to a computer that is not connected any more.
    latest.current += 1
    setJobs(null)
    setError(null)
  }, [canManage])

  const value = useMemo(() => ({ jobs, active, error, reload }), [jobs, active, error, reload])
  return <JobsContext.Provider value={value}>{children}</JobsContext.Provider>
}

export function useJobs(): Jobs {
  const value = useContext(JobsContext)
  if (!value) throw new Error('useJobs must be used inside JobsProvider')
  return value
}
