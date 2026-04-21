import { useEffect, useRef, useState } from 'react'
import { getLogs } from '../services/api'
import { LogRecord } from '../types'

interface LogPanelProps {
  jobId?: string
  pollInterval?: number
  maxLines?: number
  title?: string
  className?: string
}

const LEVEL_COLORS: Record<string, string> = {
  DEBUG: 'text-gray-400',
  INFO: 'text-gray-200',
  WARNING: 'text-amber-300',
  ERROR: 'text-red-400',
  CRITICAL: 'text-red-500',
}

function formatTimestamp(epochSeconds: number): string {
  const date = new Date(epochSeconds * 1000)
  return date.toLocaleTimeString(undefined, { hour12: false })
}

export default function LogPanel({
  jobId,
  pollInterval = 1500,
  maxLines = 300,
  title = 'Backend logs',
  className = '',
}: LogPanelProps) {
  const [records, setRecords] = useState<LogRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)
  const cursorRef = useRef<number>(-1)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    // Reset when the job context changes.
    cursorRef.current = -1
    setRecords([])
  }, [jobId])

  useEffect(() => {
    if (paused) return

    let active = true

    async function fetchOnce() {
      try {
        const response = await getLogs(cursorRef.current, jobId)
        if (!active) return
        if (response.records.length > 0) {
          setRecords((prev) => {
            const merged = [...prev, ...response.records]
            return merged.length > maxLines ? merged.slice(-maxLines) : merged
          })
          cursorRef.current = response.records[response.records.length - 1].id
        } else if (cursorRef.current < 0) {
          cursorRef.current = response.cursor
        }
        setError(null)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Failed to fetch logs')
      }
    }

    fetchOnce()
    const interval = setInterval(fetchOnce, pollInterval)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [jobId, pollInterval, maxLines, paused])

  useEffect(() => {
    if (!autoScroll || !containerRef.current) return
    containerRef.current.scrollTop = containerRef.current.scrollHeight
  }, [records, autoScroll])

  return (
    <div
      className={`bg-gray-900 rounded-xl border border-gray-800 overflow-hidden flex flex-col ${className}`}
    >
      <div className="flex items-center justify-between px-4 py-2 bg-gray-800 border-b border-gray-700">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
          <p className="text-sm font-medium text-gray-100">{title}</p>
          {jobId && (
            <span className="text-xs text-gray-400">
              · job {jobId.slice(0, 8)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-300">
          <label className="flex items-center gap-1 cursor-pointer">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-gray-300"
            />
            Auto-scroll
          </label>
          <button
            onClick={() => setPaused((p) => !p)}
            className="px-2 py-0.5 rounded border border-gray-600 hover:bg-gray-700"
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            onClick={() => {
              cursorRef.current = -1
              setRecords([])
            }}
            className="px-2 py-0.5 rounded border border-gray-600 hover:bg-gray-700"
          >
            Clear
          </button>
        </div>
      </div>
      <div
        ref={containerRef}
        onScroll={(e) => {
          const el = e.currentTarget
          const atBottom =
            el.scrollHeight - el.scrollTop - el.clientHeight < 20
          if (!atBottom && autoScroll) setAutoScroll(false)
        }}
        className="flex-1 overflow-y-auto px-4 py-2 font-mono text-xs leading-relaxed"
        style={{ minHeight: 240, maxHeight: 480 }}
      >
        {error && (
          <div className="text-red-400 mb-2">[log fetch failed] {error}</div>
        )}
        {records.length === 0 && !error ? (
          <div className="text-gray-500">
            {jobId
              ? 'Waiting for log output from this job...'
              : 'No log records yet.'}
          </div>
        ) : (
          records.map((r) => (
            <div key={r.id} className="whitespace-pre-wrap break-words">
              <span className="text-gray-500">{formatTimestamp(r.timestamp)}</span>
              <span className={`ml-2 ${LEVEL_COLORS[r.level] || 'text-gray-200'}`}>
                {r.level.padEnd(7)}
              </span>
              <span className="text-gray-500">{r.logger}</span>
              <span className="ml-2 text-gray-100">{r.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
