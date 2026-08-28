import { useState, useEffect, useRef, Suspense } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import {
  getJobResult,
  getDownloadUrl,
  getModelUrl,
  startViser,
  stopViser,
  getViserStatus,
  getViserUrl,
  getViserLog,
} from '../services/api'
import { JobResult, JobMetrics, ExportFormat, ViserStatus, LossCurve } from '../types'
import ModelViewer from '../components/ModelViewer'

const EXPORT_FORMATS: { format: ExportFormat; label: string; description: string }[] = [
  { format: 'ply', label: 'PLY', description: 'Gaussian splat scene artifact' },
  { format: 'manifest', label: 'Manifest', description: 'Viewer metadata for the splat scene' },
]

function MetricsPanel({ metrics }: { metrics: JobMetrics }) {
  const rows: { label: string; value: string }[] = [
    { label: 'Input Images', value: String(metrics.input_count) },
    {
      label: 'Registered Views',
      value: metrics.registered_views != null ? metrics.registered_views.toLocaleString() : '—',
    },
    {
      label: 'Processing Time',
      value: metrics.processing_time_s != null ? `${metrics.processing_time_s}s` : '—',
    },
    {
      label: 'Training Iterations',
      value: metrics.iterations != null ? metrics.iterations.toLocaleString() : '—',
    },
    { label: 'Pipeline', value: metrics.pipeline_mode },
    { label: 'Artifact', value: metrics.artifact_format },
    { label: 'Device', value: metrics.device },
  ]

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <h2 className="font-semibold text-gray-900 mb-4">Metrics</h2>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
        {rows.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-gray-500">{label}</dt>
            <dd className="text-gray-900 font-medium">{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function LossChartPanel({ curve }: { curve: LossCurve }) {
  if (!curve.points.length) return null

  const w = 760
  const h = 240
  const pad = 28
  const minStep = Math.min(...curve.points.map((p) => p.step))
  const maxStep = Math.max(...curve.points.map((p) => p.step))
  const minLoss = Math.min(...curve.points.map((p) => p.loss))
  const maxLoss = Math.max(...curve.points.map((p) => p.loss))
  const stepRange = Math.max(1, maxStep - minStep)
  const lossRange = Math.max(1e-9, maxLoss - minLoss)

  const points = curve.points
    .map((p) => {
      const x = pad + ((p.step - minStep) / stepRange) * (w - pad * 2)
      const y = h - pad - ((p.loss - minLoss) / lossRange) * (h - pad * 2)
      return `${x.toFixed(2)},${y.toFixed(2)}`
    })
    .join(' ')

  const final = curve.points[curve.points.length - 1]

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <h2 className="font-semibold text-gray-900">Training Loss</h2>
          <p className="text-sm text-gray-500">
            {curve.points.length.toLocaleString()} samples from this training run.
          </p>
        </div>
        <div className="text-right text-sm">
          <p className="text-gray-500">Final</p>
          <p className="font-medium text-gray-900">
            step {final.step.toLocaleString()} · loss {final.loss.toFixed(6)}
          </p>
        </div>
      </div>
      <div className="w-full overflow-x-auto">
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full min-w-[520px]">
          <line x1={pad} y1={h - pad} x2={w - pad} y2={h - pad} stroke="#d1d5db" strokeWidth="1" />
          <line x1={pad} y1={pad} x2={pad} y2={h - pad} stroke="#d1d5db" strokeWidth="1" />
          <polyline fill="none" stroke="#111827" strokeWidth="2" points={points} />
          <text x={pad} y={h - 8} className="fill-gray-500 text-[11px]">step {minStep}</text>
          <text x={w - pad - 80} y={h - 8} className="fill-gray-500 text-[11px]">step {maxStep}</text>
          <text x={pad + 6} y={pad + 12} className="fill-gray-500 text-[11px]">loss {maxLoss.toFixed(4)}</text>
          <text x={pad + 6} y={h - pad - 6} className="fill-gray-500 text-[11px]">loss {minLoss.toFixed(4)}</text>
        </svg>
      </div>
    </div>
  )
}

function ViserPanel({ jobId }: { jobId: string }) {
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
    <div className="bg-white rounded-xl border border-gray-200 p-6">
      <div className="flex items-center justify-between mb-3 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="font-semibold text-gray-900">NVIDIA Viser GUI</h2>
          {status?.job_id && (
            <span
              className={`text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border font-mono ${
                ownsSession
                  ? 'bg-gray-50 text-gray-700 border-gray-200'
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
          <span className="shrink-0 text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border bg-emerald-50 text-emerald-700 border-emerald-200">
            Live
          </span>
        )}
        {isStarting && (
          <span className="shrink-0 text-[11px] uppercase tracking-wide px-2 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">
            Starting
          </span>
        )}
      </div>
      <p className="text-sm text-gray-600 mb-4">
        Spins up NVIDIA's official viser interactive viewer from this job's
        checkpoint. Only one viser session can run at a time (upstream
        hard-codes port 8080).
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

      <div className="flex flex-wrap items-center gap-2 mb-4">
        {!isLive && !isStarting && (
          <button
            onClick={handleStart}
            disabled={busy}
            className="px-4 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800 disabled:opacity-50 text-sm"
          >
            {busy ? 'Launching...' : isFailed ? 'Retry' : 'Launch Viser GUI'}
          </button>
        )}
        {(isLive || isStarting) && (
          <>
            <button
              onClick={handleStop}
              disabled={busy}
              className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 disabled:opacity-50 text-sm"
            >
              Stop session
            </button>
            {isLive && (
              <button
                onClick={reloadIframe}
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm"
              >
                Reload iframe
              </button>
            )}
            {viserUrl && isLive && (
              <a
                href={viserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-2 border border-gray-300 text-gray-700 rounded-lg hover:bg-gray-50 text-sm"
              >
                Open in new tab ↗
              </a>
            )}
          </>
        )}
        <button
          onClick={() => setShowLog((v) => !v)}
          className="ml-auto px-3 py-2 text-xs border border-gray-300 text-gray-600 rounded-lg hover:bg-gray-50"
        >
          {showLog ? 'Hide log' : 'Show log'}
        </button>
      </div>

      {isStarting && (
        <div className="flex items-center gap-3 text-sm text-gray-600 mb-2">
          <div className="animate-spin h-4 w-4 border-2 border-gray-900 border-t-transparent rounded-full" />
          Warming up CUDA kernels and loading the checkpoint — this takes
          30&ndash;90s the first time.
        </div>
      )}

      {isLive && viserUrl && (
        <div className="rounded-lg overflow-hidden border border-gray-200">
          <iframe
            key={iframeKey}
            title="Viser GUI"
            src={viserUrl}
            className="w-full"
            style={{ height: 560, border: 0 }}
            allow="cross-origin-isolated"
          />
          <p className="text-xs text-gray-400 px-3 py-2 bg-gray-50 border-t border-gray-100">
            If the iframe shows &quot;refused to connect&quot;, click
            &quot;Reload iframe&quot; or &quot;Open in new tab&quot; — viser
            occasionally takes an extra second to bind the port after the
            backend reports it as listening.
          </p>
        </div>
      )}

      {(showLog || isFailed) && (
        <div className="mt-4 bg-gray-900 rounded-lg overflow-hidden border border-gray-800">
          <div className="px-3 py-1.5 bg-gray-800 border-b border-gray-700 flex items-center justify-between">
            <p className="text-xs text-gray-300 font-medium">
              Viser process log
            </p>
            <p className="text-[10px] text-gray-500">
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
    </div>
  )
}

export default function ViewerPage() {
  const { jobId } = useParams<{ jobId: string }>()
  const navigate = useNavigate()
  const [result, setResult] = useState<JobResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [lossCurve, setLossCurve] = useState<LossCurve | null>(null)

  useEffect(() => {
    if (!jobId) {
      navigate('/')
      return
    }

    async function fetchResult() {
      try {
        const data = await getJobResult(jobId!)
        if (data.status !== 'ready') {
          navigate(`/processing/${jobId}`)
          return
        }
        setResult(data)
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load result')
      } finally {
        setIsLoading(false)
      }
    }

    fetchResult()
  }, [jobId, navigate])

  useEffect(() => {
    if (!result) return
    const value = result.files.loss_curve
    if (typeof value !== 'string') {
      setLossCurve(null)
      return
    }
    let active = true
    async function fetchLossCurve() {
      try {
        const response = await fetch(getModelUrl(value as string))
        if (!response.ok) return
        const payload = (await response.json()) as LossCurve
        if (!active) return
        if (!Array.isArray(payload.points)) {
          setLossCurve(null)
          return
        }
        setLossCurve(payload)
      } catch {
        if (active) setLossCurve(null)
      }
    }
    void fetchLossCurve()
    return () => {
      active = false
    }
  }, [result])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin h-8 w-8 border-4 border-gray-900 border-t-transparent rounded-full" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="max-w-md mx-auto text-center py-12">
        <p className="text-red-600 mb-4">{error}</p>
        <button
          onClick={() => navigate('/')}
          className="px-6 py-2 bg-gray-900 text-white rounded-lg hover:bg-gray-800"
        >
          Start Over
        </button>
      </div>
    )
  }

  if (!result) return null

  const plyValue = result.files.gaussian_ply
  const manifestValue = result.files.scene_manifest
  const rendersValue = result.files.renders
  const modelUrl =
    typeof plyValue === 'string' ? getModelUrl(plyValue) : null
  const manifestUrl =
    typeof manifestValue === 'string' ? getModelUrl(manifestValue) : null
  const renderUrls = Array.isArray(rendersValue)
    ? rendersValue.map((r) => getModelUrl(r))
    : []

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
      <div className="lg:col-span-2 space-y-6">
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          <div className="bg-gray-100" style={{ height: '70vh', minHeight: 500 }}>
            {modelUrl ? (
              <Suspense
                fallback={
                  <div className="w-full h-full flex items-center justify-center">
                    <div className="animate-spin h-8 w-8 border-4 border-gray-900 border-t-transparent rounded-full" />
                  </div>
                }
              >
                <ModelViewer modelUrl={modelUrl} manifestUrl={manifestUrl} />
              </Suspense>
            ) : (
              <div className="w-full h-full flex items-center justify-center text-gray-400">
                No splat artifact available
              </div>
            )}
          </div>
          <div className="p-4 border-t border-gray-200 bg-gray-50">
            <p className="text-sm text-gray-600 text-center">
              Drag to orbit • Scroll to zoom • Right-click to pan
            </p>
          </div>
        </div>

        {renderUrls.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-semibold text-gray-900">Novel-view renders</h2>
                <p className="text-sm text-gray-500">
                  {renderUrls.length} frames rendered from the final checkpoint
                  (via <code className="bg-gray-100 px-1 rounded">render.py</code>).
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
              {renderUrls.map((src, idx) => (
                <a
                  key={src}
                  href={src}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block aspect-video bg-gray-100 rounded-lg overflow-hidden border border-gray-200 hover:border-gray-400 transition-colors"
                >
                  <img
                    src={src}
                    alt={`Rendered view ${idx + 1}`}
                    loading="lazy"
                    className="w-full h-full object-cover"
                  />
                </a>
              ))}
            </div>
          </div>
        )}

        {lossCurve && lossCurve.points.length > 1 && (
          <LossChartPanel curve={lossCurve} />
        )}

        <ViserPanel jobId={jobId!} />
      </div>

      <div className="space-y-6">
        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-900 mb-4">Model Info</h2>
          <dl className="space-y-3 text-sm">
            <div>
              <dt className="text-gray-500">Original File</dt>
              <dd className="text-gray-900 truncate">
                {result.original_filename || 'Unknown'}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">Created</dt>
              <dd className="text-gray-900">
                {new Date(result.created_at).toLocaleString()}
              </dd>
            </div>
            <div>
              <dt className="text-gray-500">Job ID</dt>
              <dd className="text-gray-900 font-mono text-xs truncate">
                {result.job_id}
              </dd>
            </div>
          </dl>
        </div>

        {result.metrics && <MetricsPanel metrics={result.metrics} />}

        <div className="bg-white rounded-xl border border-gray-200 p-6">
          <h2 className="font-semibold text-gray-900 mb-4">Download</h2>
          <div className="space-y-3">
            {EXPORT_FORMATS.map(({ format, label, description }) => {
              const fileKey = format === 'ply' ? 'gaussian_ply' : 'scene_manifest'
              const isAvailable = Boolean(result.files[fileKey])
              return (
                <a
                  key={format}
                  href={isAvailable ? getDownloadUrl(jobId!, format) : undefined}
                  download
                  className={`block p-3 rounded-lg border transition-colors ${
                    isAvailable
                      ? 'border-gray-200 hover:border-gray-300 hover:bg-gray-50'
                      : 'border-gray-100 bg-gray-50 opacity-50 cursor-not-allowed'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-gray-900">{label}</p>
                      <p className="text-xs text-gray-500">{description}</p>
                    </div>
                    <svg
                      className="w-5 h-5 text-gray-400"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeWidth={2}
                        d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
                      />
                    </svg>
                  </div>
                </a>
              )
            })}
          </div>
        </div>

        <button
          onClick={() => navigate('/')}
          className="w-full px-6 py-3 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
        >
          Reconstruct Another Scene
        </button>
      </div>
    </div>
  )
}
