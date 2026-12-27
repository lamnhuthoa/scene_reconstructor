import { useEffect, useRef, useState } from 'react'
import { getViserLog, getViserStatus, getViserUrl, startViser, stopViser } from '../services/api'
import { ViserStatus } from '../types'
import { Button, buttonClass, Card } from './ui'

export default function ViserPanel({ jobId }: { jobId: string }) {
  const [status, setStatus] = useState<ViserStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  // Re-keying the iframe forces React to unmount/remount it, which makes the
  // browser drop its cached "ERR_CONNECTION_REFUSED" error page and try the
  // request again. We bump this whenever the listening state flips on, when
  // the user clicks "Reload iframe", or when they restart the session.
  const [iframeKey, setIframeKey] = useState(0)
  const [logTail, setLogTail] = useState<string>('')
  const [showLog, setShowLog] = useState(false)
  const lastListeningRef = useRef(false)

  // Track the last session identity we rendered so we can detect when the
  // backend has switched to a different job. We key on (job_id, started_at)
  // which changes on every new launch even if the same job relaunches.
  const lastSessionIdRef = useRef<string>('')

  useEffect(() => {
    let active = true
    async function poll() {
      try {
        const s = await getViserStatus()
        if (!active) return
        setStatus(s)

        // Force-reload the iframe whenever ANY of these happen:
        //   * listening flips false -> true (cures ECONNREFUSED race)
        //   * session identity changes (job_id or started_at)
        // Without the second case, navigating between job viewer pages while
        // viser is already live shows whichever job's scene the iframe
        // *first* connected to -- because the src URL is the same static
        // "http://localhost:8080" for every job.
        const nextSessionId = `${s.job_id || ''}@${s.started_at || ''}`
        const listeningFlipped = s.listening && !lastListeningRef.current
        const identityChanged =
          nextSessionId !== lastSessionIdRef.current && s.listening
        if (listeningFlipped || identityChanged) {
          setIframeKey((k) => k + 1)
        }
        lastListeningRef.current = !!s.listening
        lastSessionIdRef.current = nextSessionId
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to get viser status')
      }
    }
    poll()
    const interval = setInterval(poll, 1500)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [])

  const ownsSession = status?.job_id === jobId
  const isListening = !!(ownsSession && status?.listening)
  const isLive = isListening && status?.status === 'running'
  const isStarting =
    ownsSession && !status?.listening && status?.status === 'starting'
  const isFailed =
    ownsSession && (status?.status === 'failed' || status?.status === 'exited')
  // Append a cache-buster so switching sessions forces a fresh fetch even
  // though viser's port is a fixed :8080. The browser otherwise happily
  // reuses its cached page/websocket tied to the previous session.
  const viserBase =
    ownsSession && status?.port ? getViserUrl(status.port) : null
  const viserUrl =
    viserBase && status?.job_id && status?.started_at
      ? `${viserBase}?session=${encodeURIComponent(status.job_id)}&t=${Math.floor(status.started_at * 1000)}`
      : viserBase

  // Pull the viser log when the session is starting (so the user can see warm-
  // up progress) or when it failed (so they can see the traceback).
  useEffect(() => {
    if (!ownsSession) {
      setLogTail('')
      return
    }
    if (!(isStarting || isFailed || showLog)) return

    let active = true
    async function pull() {
      try {
        const { log } = await getViserLog(200)
        if (!active) return
        setLogTail(log)
      } catch {
        /* non-fatal */
      }
    }
    pull()
    const interval = setInterval(pull, 2000)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [ownsSession, isStarting, isFailed, showLog])

  async function handleStart() {
    setBusy(true)
    setError(null)
    setLogTail('')
    lastListeningRef.current = false
    try {
      const s = await startViser(jobId)
      setStatus(s)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to launch viser')
    } finally {
      setBusy(false)
    }
  }

  async function handleStop() {
    setBusy(true)
    setError(null)
    try {
      await stopViser()
      setStatus({ status: 'idle' })
      lastListeningRef.current = false
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to stop viser')
    } finally {
      setBusy(false)
    }
  }

  function reloadIframe() {
    setIframeKey((k) => k + 1)
  }

  return (
    <Card>
      <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-semibold">NVIDIA viser</h2>
          {status?.job_id && (
            <span
              className={`text-xs px-2 py-0.5 rounded-full border font-mono ${
                ownsSession
                  ? 'bg-mist text-ink border-line'
                  : 'bg-amber-50 text-amber-700 border-amber-200'
              }`}
              title={`Viser process is currently rendering job ${status.job_id}`}
            >
              rendering: {status.job_id.slice(0, 8)}
              {!ownsSession && ' (not this job)'}
            </span>
          )}
        </div>
        {isLive && (
          <span className="shrink-0 text-xs px-2 py-0.5 rounded-full border bg-jade-tint text-jade-dark border-jade-tint">
            Live
          </span>
        )}
        {isStarting && (
          <span className="shrink-0 text-xs px-2 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">
            Starting
          </span>
        )}
      </div>
      <p className="mx-auto mb-4 max-w-xl text-center text-sm text-ink-soft">
        Opens this scene in NVIDIA's own viewer, which runs on the server. Only one scene can use it
        at a time.
      </p>

      {status && status.job_id && status.job_id !== jobId && (
        <div className="mb-4 p-3 bg-amber-50 border border-amber-200 rounded-lg text-sm text-amber-800">
          Viser is currently running for another job ({status.job_id.slice(0, 8)}
          ). Starting a new session will stop it.
        </div>
      )}

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {error}
        </div>
      )}

      {status?.error && (!isLive && !isStarting) && ownsSession && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-lg text-sm text-red-700">
          {status.error}
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-center gap-3">
        {!isLive && !isStarting && (
          <Button onClick={handleStart} disabled={busy}>
            {busy ? 'Starting' : isFailed ? 'Try again' : 'Start viser'}
          </Button>
        )}
        {(isLive || isStarting) && (
          <>
            <Button onClick={handleStop} disabled={busy}>Stop session</Button>
            {isLive && (
              <Button onClick={reloadIframe}>Reload the view</Button>
            )}
            {viserUrl && isLive && (
              <a
                href={viserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonClass()}
              >
                Open in a new tab
              </a>
            )}
          </>
        )}
        <Button aria-expanded={showLog} onClick={() => setShowLog((v) => !v)}>
          {showLog ? 'Hide log' : 'Show log'}
        </Button>
      </div>

      {isStarting && (
        <div className="flex items-center gap-3 text-sm text-ink-soft mb-2">
          <div className="animate-spin h-4 w-4 border-2 border-gray-900 border-t-transparent rounded-full" />
          Loading the scene on the graphics card. The first start takes 30 to 90 seconds.
        </div>
      )}

      {isLive && viserUrl && (
        <div className="rounded-lg overflow-hidden border border-line">
          <iframe
            key={iframeKey}
            title="Viser GUI"
            src={viserUrl}
            className="w-full"
            style={{ height: 560, border: 0 }}
            allow="cross-origin-isolated"
          />
          <p className="text-xs text-ink-soft px-3 py-2 bg-mist border-t border-line">
            If it says &quot;refused to connect&quot;, click
            &quot;Reload the view&quot; or &quot;Open in a new tab&quot; . Viser
            sometimes needs another second after it reports that it is ready.
          </p>
        </div>
      )}

      {(showLog || isFailed) && (
        <div className="mt-4 bg-ink rounded-lg overflow-hidden border border-ink">
          <div className="px-3 py-1.5 bg-ink border-b border-ink-soft flex items-center justify-between">
            <p className="text-xs text-gray-300 font-medium">
              Viser process log
            </p>
            <p className="text-[10px] text-gray-300">
              {ownsSession && status?.pid ? `pid ${status.pid}` : ''}
            </p>
          </div>
          <pre
            className="text-[11px] leading-relaxed text-gray-200 px-3 py-2 overflow-auto whitespace-pre-wrap break-words"
            style={{ maxHeight: 240, minHeight: 80 }}
          >
            {logTail || '(no log output yet)'}
          </pre>
        </div>
      )}
    </Card>
  )
}
