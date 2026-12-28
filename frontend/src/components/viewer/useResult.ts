import { useCallback, useEffect, useRef, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { isActive } from '../../lib/status'
import { ApiError, getJobResult } from '../../services/api'
import { JobResult } from '../../types'

const POLL_MS = 4000

export interface ResultProblem {
  text: string
  /** The HTTP status, or 0 when nothing answered. */
  status: number
}

/** The result of a job, asked again until the job is done and when another computer or key is used. */
export function useResult(jobId: string) {
  const { state } = useBackend()
  const [result, setResult] = useState<JobResult | null>(null)
  const [problem, setProblem] = useState<ResultProblem | null>(null)
  const latest = useRef(0)
  const open = useRef(0)

  const reload = useCallback(async () => {
    const request = ++latest.current
    open.current += 1
    try {
      const answer = await getJobResult(jobId)
      if (request !== latest.current) return
      setResult(answer)
      setProblem(null)
    } catch (cause) {
      if (request !== latest.current) return
      setProblem({
        text: cause instanceof Error ? cause.message : 'Could not load the scene.',
        status: cause instanceof ApiError ? cause.status : 0,
      })
    } finally {
      open.current -= 1
    }
  }, [jobId])

  // At once, because a scene opens for everybody who has its address, also without a key.
  useEffect(() => {
    void reload()
  }, [reload])

  // Only the owner is told which scenes belong together, and only a connected computer answers.
  const known = Boolean(result?.source_id)
  const before = useRef(state)
  useEffect(() => {
    if (before.current === state) return
    before.current = state
    if (known) return
    setProblem(null)
    void reload()
  }, [state, known, reload])

  const running = result !== null && isActive(result.status)
  useEffect(() => {
    if (!running) return
    const timer = setInterval(() => {
      // Asked again too early, a slow answer would always be an old one.
      if (!document.hidden && !open.current) void reload()
    }, POLL_MS)
    return () => clearInterval(timer)
  }, [running, reload])

  return { result, problem, reload }
}
