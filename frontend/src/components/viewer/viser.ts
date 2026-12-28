import { useCallback, useEffect, useRef, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { getViserStatus, getViserUrl, startViser, stopViser } from '../../services/api'
import { HealthResponse, ViserStatus } from '../../types'
import { AnyJob, engineOf, findEngine } from '../job'

/** Trainers that leave a checkpoint viser can open. */
const TRAINERS = ['3dgrt', '3dgut', '3dgrut']

const BUSY_MS = 1500
const CALM_MS = 6000

/** Whether NVIDIA's own viewer can open this scene at all. The first jobs do not say what built them, and that was 3DGRUT. */
export const canUseViser = (job: AnyJob) => Boolean(job.files.gaussian_ply) && TRAINERS.includes(engineOf(job) ?? '3dgrut')

/** It is a part of 3DGRUT, so without that it is not there. */
export function viserMissing(health: HealthResponse | null): string | null {
  const engine = findEngine('3dgut', health)
  return engine && !engine.available ? (engine.reason ?? '3DGRUT is not installed on your computer.') : null
}

/**
 * A page with https must not show one without, and an isolated page shows others only in a frame
 * without credentials, which not every browser has. A new tab always works.
 */
export function canEmbedViser(): boolean {
  if (window.location.protocol === 'https:') return false
  return !window.crossOriginIsolated || 'credentialless' in HTMLIFrameElement.prototype
}

export interface Viser {
  /** `other`: it shows another scene. There is only one viser on a computer. */
  state: 'off' | 'starting' | 'live' | 'failed' | 'other'
  /** The job it runs for, and for `other` the one that would be stopped. */
  jobId: string | null
  /** Its address, which changes with every session, so that no old page is shown again. */
  url: string | null
  error: string | null
  busy: boolean
  start: () => Promise<void>
  stop: () => Promise<void>
}

/** Follows viser on the computer. `enabled` is false for scenes that it cannot open. */
export function useViser(jobId: string, enabled: boolean): Viser {
  const { canManage } = useBackend()
  const [status, setStatus] = useState<ViserStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // An answer to a question from before Start or Stop says nothing any more.
  const latest = useRef(0)
  const open = useRef(0)
  const on = enabled && canManage

  const running = status?.status === 'starting' || status?.status === 'running'
  const mine = status?.job_id === jobId
  const live = mine && status?.status === 'running' && Boolean(status.listening)

  const check = useCallback(async () => {
    const question = ++latest.current
    open.current += 1
    const answer = await getViserStatus().catch(() => null)
    open.current -= 1
    // It is an extra, so a lost connection is not worth a message.
    if (answer && question === latest.current) setStatus(answer)
  }, [])

  useEffect(() => {
    if (!on) return
    void check()
    const timer = setInterval(
      () => {
        // Asked again too early, a slow answer would always be an old one.
        if (!document.hidden && !open.current) void check()
      },
      mine && running && !live ? BUSY_MS : CALM_MS,
    )
    return () => clearInterval(timer)
  }, [on, check, mine, running, live])

  async function act(what: () => Promise<ViserStatus>, fallback: string) {
    setBusy(true)
    setError(null)
    latest.current += 1
    try {
      const answer = await what()
      latest.current += 1
      setStatus(answer)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : fallback)
    } finally {
      setBusy(false)
    }
  }

  const port = mine && live ? status?.port : null
  const session = status?.started_at ? `?session=${encodeURIComponent(jobId)}&t=${Math.floor(status.started_at * 1000)}` : ''
  // After a stop it says "exited", which is no failure.
  const failure = error ?? (mine && (status?.status === 'failed' || status?.status === 'exited') ? (status.error ?? null) : null)

  return {
    state: live ? 'live' : mine && running ? 'starting' : failure ? 'failed' : running ? 'other' : 'off',
    jobId: status?.job_id ?? null,
    url: port ? `${getViserUrl(port)}/${session}` : null,
    error: failure,
    busy,
    start: () => act(() => startViser(jobId), 'Could not start viser.'),
    stop: () =>
      act(async () => {
        await stopViser()
        return { status: 'idle' }
      }, 'Could not stop viser.'),
  }
}
