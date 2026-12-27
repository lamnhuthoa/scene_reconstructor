import { useCallback, useEffect, useState } from 'react'
import { ApiError, getJobStatus } from '../services/api'
import { ONE_PHOTO_ENGINES } from '../lib/engines'
import { JobStatus } from '../types'

const FINISHED: JobStatus[] = ['ready', 'failed', 'cancelled']

interface JobState {
  status: JobStatus | null
  message: string
  pipeline: string | null
  onePhoto: boolean
  /** The server has no such job. */
  notFound: boolean
  /** The last check failed, but the job may still be running. */
  connectionError: string | null
}

const INITIAL: JobState = { status: null, message: '', pipeline: null, onePhoto: false, notFound: false, connectionError: null }

/** Follow a job until it finishes. A lost connection does not end it. */
export function useJob(jobId: string | undefined, pollInterval = 2000) {
  const [job, setJob] = useState<JobState>(INITIAL)

  const refetch = useCallback(async () => {
    if (!jobId) return
    try {
      const { status, message, pipeline = null, one_photo } = await getJobStatus(jobId)
      setJob({ status, message, pipeline, onePhoto: one_photo ?? ONE_PHOTO_ENGINES.includes(pipeline ?? ''), notFound: false, connectionError: null })
    } catch (error) {
      const notFound = error instanceof ApiError && [404, 422].includes(error.status)
      const text = error instanceof Error ? error.message : 'Unknown error'
      setJob((previous) => ({ ...previous, notFound, connectionError: notFound ? null : text }))
    }
  }, [jobId])

  useEffect(() => {
    setJob(INITIAL)
  }, [jobId])

  const done = job.notFound || (job.status !== null && FINISHED.includes(job.status))
  useEffect(() => {
    if (done) return
    void refetch()
    const timer = setInterval(() => void refetch(), pollInterval)
    return () => clearInterval(timer)
  }, [done, pollInterval, refetch])

  return { ...job, refetch }
}
