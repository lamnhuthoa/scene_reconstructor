import { ReactNode, useCallback, useEffect, useState } from 'react'
import { checkHealth } from '../services/api'
import { HealthResponse } from '../types'

interface BackendStartupGateProps {
  children: ReactNode
}

type StartupPhase = 'connecting' | 'initializing' | 'error' | 'ready'

export default function BackendStartupGate({ children }: BackendStartupGateProps) {
  const [phase, setPhase] = useState<StartupPhase>('connecting')
  const [message, setMessage] = useState('Connecting to backend...')
  const [details, setDetails] = useState<string>('')
  const [health, setHealth] = useState<HealthResponse | null>(null)

  const pollHealth = useCallback(async () => {
    try {
      const data = await checkHealth()
      setHealth(data)

      if (data.inference_ready) {
        setPhase('ready')
        setMessage('Backend is ready.')
        setDetails('')
        return
      }

      if (data.runtime_error) {
        setPhase('error')
        setMessage('Backend reported a startup issue.')
        setDetails(data.runtime_error)
        return
      }

      setPhase('initializing')
      setMessage('Backend is starting up. Please wait...')
      setDetails('Validating runtime, repositories, and model environment.')
    } catch (err) {
      setPhase('connecting')
      setMessage('Waiting for backend server...')
      setDetails(
        err instanceof Error
          ? err.message
          : 'Could not reach backend health endpoint.'
      )
    }
  }, [])

  useEffect(() => {
    let active = true
    const run = async () => {
      if (!active) return
      await pollHealth()
    }
    void run()
    const interval = setInterval(run, 2000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [pollHealth])

  if (phase === 'ready') {
    return <>{children}</>
  }

  return (
    <div className="min-h-screen bg-gray-50 flex items-center justify-center px-4">
      <div className="w-full max-w-xl bg-white rounded-2xl border border-gray-200 p-8 shadow-sm">
        <div className="flex items-center gap-4 mb-4">
          <div className="h-10 w-10 rounded-full border-4 border-gray-900 border-t-transparent animate-spin" />
          <div>
            <h1 className="text-xl font-semibold text-gray-900">Starting backend</h1>
            <p className="text-sm text-gray-500">The app will open automatically once ready.</p>
          </div>
        </div>

        <p className="text-gray-800 font-medium mb-2">{message}</p>
        {details && (
          <p className="text-sm text-gray-600 whitespace-pre-line break-words mb-4">
            {details}
          </p>
        )}

        <div className="text-xs text-gray-500 space-y-1 mb-5">
          <p>Status: {phase}</p>
          {health && <p>Pipeline: {health.pipeline}</p>}
          {health && <p>Device: {health.device ?? 'unknown'}</p>}
        </div>

        <button
          onClick={() => void pollHealth()}
          className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50"
        >
          Retry now
        </button>
      </div>
    </div>
  )
}

