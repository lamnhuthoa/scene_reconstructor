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
        } else if (response.cursor <= cursorRef.current) {
          // The server restarted and counts from zero again.
          cursorRef.current = -1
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
      className={`flex flex-col overflow-hidden rounded-xl bg-ink ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-b border-ink-soft px-4 py-1">
        <div className="flex items-center gap-2">
          <span className={`h-2 w-2 rounded-full ${error ? 'bg-red-400' : paused ? 'bg-gray-400' : 'bg-emerald-400'}`} />
          <h2 className="text-sm font-medium text-gray-100">{title}</h2>
        </div>
        <div className="flex items-center gap-3 text-xs text-gray-300">
          <label className="flex min-h-11 cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll(e.target.checked)}
              className="accent-gray-300"
            />
            Follow
          </label>
          <button
            onClick={() => setPaused((p) => !p)}
            type="button"
            className="min-h-11 px-1 font-medium underline-offset-4 hover:underline"
          >
            {paused ? 'Resume' : 'Pause'}
          </button>
          <button
            onClick={() => {
              setRecords([])
            }}
            type="button"
            className="min-h-11 px-1 font-medium underline-offset-4 hover:underline"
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
        tabIndex={0}
        role="log"
        aria-label={title}
        className="flex-1 overflow-y-auto px-4 py-2 font-mono text-xs leading-relaxed"
        style={{ minHeight: 240, maxHeight: 480 }}
      >
        {error && (
          <div className="text-red-400 mb-2">{error}</div>
        )}
        {records.length === 0 && !error ? (
          <div className="text-gray-400">
            {jobId
              ? 'Waiting for the first lines from this job.'
              : 'Nothing logged yet.'}
          </div>
        ) : (
          records.map((r) => (
            <div key={r.id} className="whitespace-pre-wrap break-words">
              <span className="text-gray-400">{formatTimestamp(r.timestamp)}</span>
              <span className={`ml-2 ${LEVEL_COLORS[r.level] || 'text-gray-200'}`}>
                {r.level.padEnd(7)}
              </span>
              <span className="text-gray-400">{r.logger}</span>
              <span className="ml-2 text-gray-100">{r.message}</span>
            </div>
          ))
        )}
      </div>
    </div>
  )
}
