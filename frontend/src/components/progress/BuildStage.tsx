import { ReactNode, RefObject, useEffect, useState } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { countOf, formatDateShort, formatDuration } from '../../lib/format'
import { isActive } from '../../lib/status'
import { AlertIcon, CheckIcon, StopIcon } from '../icons'
import Turntable from '../stage/Turntable'
import { Button, DockedAction, Region } from '../ui'
import { Build } from './useBuild'
import { expectation, titleOf } from './words'

/** One mark would look like a mistake, so for one photo the ring is only a sign that something turns. */
const ONE_PHOTO_MARKS = 36

/** Counts by itself, so that the page around it stays still. */
function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  // The clock of the server can be a little ahead of this one.
  return formatDuration(Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000)))
}

/** One or two sentences under the title: how long, and what to expect. */
function Facts({ build }: { build: Build }) {
  const { health } = useBackend()
  const { status, job, photos, before, lostSince } = build
  const from = photos > 0 ? `from ${countOf(photos, 'photo')}` : null

  if (lostSince !== null) {
    const since = new Date(lostSince).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
    return <>Your computer has not answered since {since}. The build may still be running. Trying again.</>
  }
  switch (status) {
    case 'uploaded':
      return before.length ? (
        <>{countOf(before.length, 'build is', 'builds are')} before it. It starts by itself.</>
      ) : (
        'It starts by itself.'
      )
    case 'posing':
    case 'training':
      return (
        <>
          {job && (
            <>
              <Elapsed since={job.created_at} /> so far.{' '}
            </>
          )}
          <span className="max-sm:block">{expectation(build, health)}</span>
        </>
      )
    case 'ready': {
      const seconds = job?.metrics?.processing_time_s
      return seconds != null && `Built in ${formatDuration(seconds)}${from ? `, ${from}` : ''}.`
    }
    case 'failed':
    case 'cancelled':
      return job ? [from && countOf(photos, 'photo'), formatDateShort(job.created_at)].filter(Boolean).join(', ') : null
  }
}

/** The first photo on the turntable, with one mark for each photo, and what happens in words. */
export default function BuildStage({
  build,
  left,
  stay,
  heading,
}: {
  build: Build
  /** Seconds until the finished scene opens by itself. */
  left: number | null
  stay: () => void
  heading: RefObject<HTMLHeadingElement | null>
}) {
  const { status, photos, photo, onePhoto, lostSince } = build
  const running = status === 'posing' || status === 'training'
  const state = status === 'failed' || status === 'cancelled' || lostSince !== null ? 'stopped' : running ? 'running' : 'still'

  let sign: ReactNode = null
  if (lostSince !== null) sign = <AlertIcon className="h-7 w-7 text-warn" />
  else if (status === 'ready') sign = <CheckIcon strokeWidth={2.2} className="h-7 w-7 text-good" />
  else if (status === 'failed') sign = <AlertIcon className="h-7 w-7 text-bad" />
  else if (status === 'cancelled') sign = <StopIcon className="h-7 w-7 text-ink-2" />

  return (
    <Region area="stage" aria-labelledby="state" className="relative">
      <Turntable
        photo={photo}
        alt={onePhoto ? 'The photo of this build' : 'The first photo of this build'}
        marks={onePhoto ? ONE_PHOTO_MARKS : photos || undefined}
        numbers={false}
        state={state}
        room="var(--room)"
      >
        <div className="absolute inset-x-pad top-4">
          <h2 id="state" ref={heading} tabIndex={-1} className="flex items-start gap-1.5 text-name outline-none sm:text-head">
            {sign && <span className="-ml-0.5 flex h-[1.625rem] shrink-0 items-center sm:h-8">{sign}</span>}
            {titleOf(build)}
          </h2>
          <p className="mt-0.5 max-w-xl text-ink">
            <Facts build={build} />
          </p>
        </div>
        {left !== null && (
          <div className="absolute inset-x-pad bottom-[73px] flex h-11 items-center gap-3 max-sm:justify-center sm:bottom-3.5">
            <p className="text-ink">It opens by itself in {left} s.</p>
            {/* On the stage a button needs the brightest surface to be seen. */}
            <Button size="sm" onClick={stay} className="!bg-raise">
              Stay here
            </Button>
          </div>
        )}
        {isActive(status) && !onePhoto && photos > 1 && (
          <p className="absolute inset-x-pad bottom-3 text-center text-meta text-ink">
            One mark on the ring for each of the {photos} photos
          </p>
        )}
      </Turntable>
      {status === 'ready' && (
        <DockedAction place="stage" to={`/view/${encodeURIComponent(build.id)}`}>
          Open scene
        </DockedAction>
      )}
    </Region>
  )
}
