import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { ApiError, checkHealth, setAccessKey } from '../services/api'
import { canUseOwnComputer, checkLocal, getLocalPort, LocalCheck, setLocalPort } from '../services/backend'
import { HealthResponse } from '../types'

export type BackendState =
  | 'checking'
  | 'offline'
  | 'starting'
  | 'locked'
  | 'local_only'
  | 'cannot_train'
  | 'ready'

export function describeHealth(health: HealthResponse): BackendState {
  // Backends from before access control existed do not send `access`.
  if (health.access === 'token_required') return 'locked'
  if (health.access === 'local_only') return 'local_only'
  if (health.inference_ready) return 'ready'
  return health.runtime_error ? 'cannot_train' : 'starting'
}

interface Backend {
  state: BackendState
  health: HealthResponse | null
  /** Whether this browser may list, upload, cancel and read logs. */
  canManage: boolean
  refresh: () => Promise<BackendState>
  unlock: (key: string) => Promise<boolean>
  /** Use the backend on this computer from now on, if it answers. */
  connectLocal: (port: number) => Promise<LocalCheck>
  disconnectLocal: () => void
}

const BackendContext = createContext<Backend | null>(null)

const POLL_MS: Record<BackendState, number> = {
  checking: 3000,
  starting: 3000,
  offline: 20000,
  locked: 60000,
  local_only: 60000,
  cannot_train: 30000,
  ready: 30000,
}

export function BackendProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<BackendState>('checking')
  const [health, setHealth] = useState<HealthResponse | null>(null)
  // The published website answers for itself, and no port was chosen. Asking it again changes nothing.
  const [onlyWebsite, setOnlyWebsite] = useState(false)

  const refresh = useCallback(async () => {
    let next: BackendState = 'offline'
    let data: HealthResponse | null = null
    let website = false
    try {
      data = await checkHealth()
      next = describeHealth(data)
    } catch (cause) {
      // Unreachable, or something else answered: offline either way.
      website = cause instanceof ApiError && cause.page && canUseOwnComputer() && getLocalPort() === null
    }
    setOnlyWebsite(website)
    setHealth(data)
    setState(next)
    return next
  }, [])

  const unlock = useCallback(
    async (key: string) => {
      setAccessKey(key.trim())
      const next = await refresh()
      if (next !== 'locked') return true
      setAccessKey('')
      return false
    },
    [refresh],
  )

  const connectLocal = useCallback(
    async (port: number) => {
      const result = await checkLocal(port)
      if (result === 'ok') {
        // A key belongs to one server and must not reach another.
        setAccessKey('')
        setLocalPort(port)
        await refresh()
      }
      return result
    },
    [refresh],
  )

  const disconnectLocal = useCallback(() => {
    setAccessKey('')
    setLocalPort(null)
    void refresh()
  }, [refresh])

  useEffect(() => {
    void refresh()
  }, [refresh])

  useEffect(() => {
    const look = () => {
      if (!document.hidden) void refresh()
    }
    const timer = onlyWebsite ? undefined : setInterval(look, POLL_MS[state])
    document.addEventListener('visibilitychange', look)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', look)
    }
  }, [state, onlyWebsite, refresh])

  const value = useMemo(
    () => ({
      state,
      health,
      canManage: state === 'ready' || state === 'starting' || state === 'cannot_train',
      refresh,
      unlock,
      connectLocal,
      disconnectLocal,
    }),
    [state, health, refresh, unlock, connectLocal, disconnectLocal],
  )
  return <BackendContext.Provider value={value}>{children}</BackendContext.Provider>
}

export function useBackend(): Backend {
  const value = useContext(BackendContext)
  if (!value) throw new Error('useBackend must be used inside BackendProvider')
  return value
}
