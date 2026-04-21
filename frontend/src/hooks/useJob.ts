import { useState, useEffect, useCallback } from 'react'
import { JobResponse, JobStatus } from '../types'
import { getJobStatus } from '../services/api'

interface UseJobOptions {
  pollInterval?: number
  onComplete?: () => void
  onError?: (error: string) => void
}

interface UseJobResult {
  status: JobStatus | null
  message: string
  isLoading: boolean
  error: string | null
  refetch: () => Promise<void>
}

export function useJob(
  jobId: string | undefined,
  options: UseJobOptions = {}
): UseJobResult {
  const { pollInterval = 2000, onComplete, onError } = options

  const [status, setStatus] = useState<JobStatus | null>(null)
  const [message, setMessage] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const fetchStatus = useCallback(async () => {
    if (!jobId) return

    try {
      const response: JobResponse = await getJobStatus(jobId)
      setStatus(response.status)
      setMessage(response.message)
      setError(null)

      if (response.status === 'ready') {
        onComplete?.()
      } else if (response.status === 'failed') {
        onError?.(response.message)
      }
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : 'Unknown error'
      setError(errorMessage)
      onError?.(errorMessage)
    } finally {
      setIsLoading(false)
    }
  }, [jobId, onComplete, onError])

  useEffect(() => {
    if (!jobId) return

    fetchStatus()

    const shouldPoll =
      status === 'uploaded' || status === 'posing' || status === 'training' || status === null
    
    if (shouldPoll) {
      const interval = setInterval(fetchStatus, pollInterval)
      return () => clearInterval(interval)
    }
  }, [jobId, status, pollInterval, fetchStatus])

  return {
    status,
    message,
    isLoading,
    error,
    refetch: fetchStatus,
  }
}
