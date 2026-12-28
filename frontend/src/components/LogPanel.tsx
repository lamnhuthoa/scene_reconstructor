import { useEffect, useRef, useState } from 'react'
import { useDesktop } from '../hooks/useMedia'
import { getLogs } from '../services/api'
import { LogRecord } from '../types'
import { Button, Check, ErrorNote, Panel } from './ui'

interface LogPanelProps {
  jobId?: string
  pollInterval?: number
  maxLines?: number
  title?: string
  /** Under 1024 px only the heading shows until it is opened. */
  folded?: boolean
  area?: string
  half?: boolean
  className?: string
}

const LEVELS: Record<string, { word: string; look: string }> = {
  WARNING: { word: 'Warning', look: 'text-warn' },
  ERROR: { word: 'Error', look: 'text-bad' },
  CRITICAL: { word: 'Error', look: 'text-bad' },
}

function timeOf(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleTimeString('en-GB')
}

/** "pipeline.COLMAP" says no more than "COLMAP". */
function sourceOf(logger: string): string {
  return logger.split('.').pop() || logger
}

/** Lines of the server log as they come, for the whole server or one job. */
export default function LogPanel({
  jobId,
  pollInterval = 1500,
  maxLines = 300,
  title = 'Server log',
  folded = false,
  area,
  half,
  className = '',
}: LogPanelProps) {
  const [records, setRecords] = useState<LogRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const [paused, setPaused] = useState(false)
  const [follow, setFollow] = useState(true)
  const [open, setOpen] = useState(!folded)
  const desktop = useDesktop()
  const cursorRef = useRef<number>(-1)
  const lines = useRef<HTMLDivElement>(null)
  const shown = open || desktop

  useEffect(() => {
    // Reset when the job context changes.
    cursorRef.current = -1
    setRecords([])
  }, [jobId])

  useEffect(() => {
    if (paused || !shown) return

    let active = true

    async function fetchOnce() {
      if (document.hidden) return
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
        setError(err instanceof Error ? err.message : 'Could not load the logs.')
      }
    }

    void fetchOnce()
    const interval = setInterval(() => void fetchOnce(), pollInterval)
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [jobId, pollInterval, maxLines, paused, shown])

  useEffect(() => {
    if (!follow || !lines.current) return
    lines.current.scrollTop = lines.current.scrollHeight
  }, [records, follow, shown])

  return (
    <Panel
      title={title}
      area={area}
      half={half}
      className={className}
      action={
        shown ? (
          <>
            <Check checked={follow} onChange={(event) => setFollow(event.target.checked)} className="mr-2 text-meta text-ink-2">
              Follow
            </Check>
            <Button variant="word" size="sm" onClick={() => setPaused((value) => !value)}>
              {paused ? 'Resume' : 'Pause'}
            </Button>
            <Button variant="word" size="sm" edge={folded && !desktop ? undefined : 'end'} onClick={() => setRecords([])}>
              Clear
            </Button>
            {folded && !desktop && (
              <Button variant="word" size="sm" edge="end" aria-expanded onClick={() => setOpen(false)}>
                Hide
              </Button>
            )}
          </>
        ) : (
          <Button variant="word" size="sm" edge="end" aria-expanded={false} onClick={() => setOpen(true)}>
            Show
          </Button>
        )
      }
    >
      {shown && (
        <div
          ref={lines}
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget
            if (follow && scrollHeight - scrollTop - clientHeight >= 20) setFollow(false)
          }}
          tabIndex={0}
          role="log"
          aria-label={title}
          className="mb-3 h-64 overflow-y-auto px-pad text-meta leading-5 focus-visible:-outline-offset-2 lg:h-auto lg:min-h-0 lg:flex-1"
        >
          {error && (
            <div className="pb-2">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {records.length === 0 && !error ? (
            <p className="text-ink-2">
              {jobId ? 'Waiting for the first lines from this job.' : 'Nothing logged yet.'}
            </p>
          ) : (
            records.map((record) => {
              const level = LEVELS[record.level]
              return (
                <p
                  key={record.id}
                  className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-3 [text-wrap:wrap] sm:grid-cols-[3.75rem_5rem_minmax(0,1fr)]"
                >
                  <span className="text-ink-3">{timeOf(record.timestamp)}</span>
                  <span className="truncate text-ink-3 max-sm:hidden" title={record.logger}>
                    {sourceOf(record.logger)}
                  </span>
                  <span className={`whitespace-pre-wrap break-words ${level?.look ?? ''}`}>
                    {level && <strong className="font-semibold">{level.word} </strong>}
                    {record.message}
                  </span>
                </p>
              )
            })
          )}
        </div>
      )}
    </Panel>
  )
}
