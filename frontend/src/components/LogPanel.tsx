import { useEffect, useRef, useState } from 'react'
import { useDesktop } from '../hooks/useMedia'
import { getLogs } from '../services/api'
import { LogRecord } from '../types'
import { Button, Check, CopyButton, ErrorNote, Panel } from './ui'

interface LogPanelProps {
  jobId?: string
  pollInterval?: number
  maxLines?: number
  title?: string
  /** Under 1024 px only the heading shows until it is opened. */
  folded?: boolean
  /**
   * `ended`: the job is over, so its lines are read once and can be copied. `lost`: the server does
   * not answer. The page around says so, and the lines that are here stay.
   */
  state?: 'live' | 'ended' | 'lost'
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

function asText(records: LogRecord[]): string {
  return records.map(({ timestamp, logger, level, message }) => `${timeOf(timestamp)} ${sourceOf(logger)} ${level} ${message}`).join('\n')
}

/** Lines of the server log as they come, for the whole server or one job. */
export default function LogPanel({
  jobId,
  pollInterval = 1500,
  maxLines = 300,
  title = 'Server log',
  folded = false,
  state = 'live',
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
  const live = state === 'live'
  const hides = folded && !desktop

  useEffect(() => {
    // Reset when the job context changes.
    cursorRef.current = -1
    setRecords([])
  }, [jobId])

  useEffect(() => {
    if (state === 'lost' || (paused && state === 'live') || !shown) return

    let active = true
    let asking = false

    async function fetchOnce() {
      // Asked twice from the same place, every line would come twice.
      if (document.hidden || asking) return
      asking = true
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
        if (state === 'ended') clearInterval(interval)
      } catch (err) {
        if (!active) return
        setError(err instanceof Error ? err.message : 'Could not load the logs.')
      } finally {
        asking = false
      }
    }

    const interval = setInterval(() => void fetchOnce(), pollInterval)
    void fetchOnce()
    return () => {
      active = false
      clearInterval(interval)
    }
  }, [jobId, pollInterval, maxLines, paused, shown, state])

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
            {live ? (
              <>
                <Check checked={follow} onChange={(event) => setFollow(event.target.checked)} className="mr-2 text-meta text-ink-2">
                  Follow
                </Check>
                <Button variant="word" size="sm" onClick={() => setPaused((value) => !value)}>
                  {paused ? 'Resume' : 'Pause'}
                </Button>
                <Button variant="word" size="sm" edge={hides ? undefined : 'end'} onClick={() => setRecords([])}>
                  Clear
                </Button>
              </>
            ) : (
              records.length > 0 && (
                <CopyButton text={asText(records)} variant="word" edge={hides ? undefined : 'end'} />
              )
            )}
            {hides && (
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
          // Read on demand: spoken as they come, the lines would never end.
          aria-live="off"
          aria-label={title}
          className="mb-3 min-h-0 flex-[1_0_16rem] overflow-y-auto [container-type:inline-size] px-pad text-meta leading-5 focus-visible:-outline-offset-2 lg:flex-[1_1_0px]"
        >
          {error && state !== 'lost' && (
            <div className="pb-2">
              <ErrorNote>{error}</ErrorNote>
            </div>
          )}
          {records.length === 0 && (!error || state === 'lost') ? (
            <p className="text-ink-2">
              {!jobId
                ? 'Nothing logged yet.'
                : live
                  ? 'Waiting for the first lines from this job.'
                  : state === 'lost'
                    ? 'The lines come when your computer answers again.'
                    : 'The server has no lines of this job. It keeps the latest ones until it is restarted.'}
            </p>
          ) : (
            records.map((record) => {
              const level = LEVELS[record.level]
              return (
                <p
                  // After a restart the server counts from zero again.
                  key={`${record.id} ${record.timestamp}`}
                  className="grid grid-cols-[3.75rem_minmax(0,1fr)] gap-x-3 [text-wrap:wrap] [@container(min-width:480px)]:grid-cols-[3.75rem_5rem_minmax(0,1fr)]"
                >
                  <span className="text-ink-3">{timeOf(record.timestamp)}</span>
                  <span className="hidden truncate text-ink-3 [@container(min-width:480px)]:block" title={record.logger}>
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
