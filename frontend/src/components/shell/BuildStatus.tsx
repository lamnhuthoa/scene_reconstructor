import { ReactNode, useEffect } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useJobs } from '../../hooks/useJobs'
import { formatElapsed, sceneName } from '../../lib/format'
import { isRunning, STATUS_WORDS } from '../../lib/status'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import { AlertIcon, ClockIcon } from '../icons'
import { useUploadNews } from '../create/draft'
import { Picture } from '../ui/picture'
import { BuildSign, TickRing } from '../ui/status'

/** The first unfinished job, in the words that the pill and the strip share. */
function useLeading() {
  const { active } = useJobs()
  const [job, ...others] = active
  if (!job) return null
  const time = formatElapsed(job.created_at)
  return {
    job,
    name: sceneName(job.original_filename),
    word: job.status === 'training' ? 'Building in 3D' : STATUS_WORDS[job.status],
    time,
    more: others.length ? `and ${others.length} waiting` : null,
  }
}

/** Photos on their way to the computer, for every page but the one that sends them. */
function useUpload(): { word: string; failed: boolean } | null {
  const news = useUploadNews()
  const { pathname } = useLocation()
  const { reload } = useJobs()
  const sending = typeof news === 'number'
  // Then the new build is in the list, and the bar goes on with that.
  useEffect(() => {
    if (!sending) return
    return () => void reload()
  }, [sending, reload])

  if (news === null || pathname === '/upload') return null
  if (news === 'failed') return { word: 'The upload failed', failed: true }
  return { word: news < 1 ? `Uploading, ${Math.round(news * 100)}%` : 'Checking the photos', failed: false }
}

function UploadSign({ failed, className }: { failed: boolean; className: string }) {
  return failed ? <AlertIcon className={`text-bad ${className}`} /> : <TickRing className={`text-now-edge ${className}`} />
}

/** A failure is read out. */
function UploadWord({ word, failed, className = '' }: { word: string; failed: boolean; className?: string }) {
  return (
    <span key={String(failed)} role={failed ? 'alert' : undefined} className={`${failed ? 'text-bad' : ''} ${className}`}>
      {word}
    </span>
  )
}

/** In the top bar, on `desk`, coral has to be darker to be seen. */
function Sign({ job, className, onDesk = false }: { job: JobSummary; className: string; onDesk?: boolean }) {
  if (!isRunning(job.status)) return <ClockIcon className={`text-ink-2 ${className}`} />
  return onDesk ? <TickRing className={`text-now-edge ${className}`} /> : <BuildSign className={className} />
}

/** From 1024 px, in the top bar: the upload, or what is being built now. The title beside it gives way, this does not. */
export function JobPill() {
  const leading = useLeading()
  const upload = useUpload()
  if (upload) {
    return (
      <Link
        to="/upload"
        className="corner flex h-9 shrink-0 items-center gap-2 whitespace-nowrap px-2 text-meta font-semibold transition-colors hover:bg-tint-2"
      >
        <UploadSign failed={upload.failed} className="h-5 w-5" />
        <UploadWord {...upload} />
      </Link>
    )
  }
  if (!leading) return null
  const { job, name, word, time, more } = leading
  return (
    <Link
      to={`/processing/${job.job_id}`}
      title={name}
      className="corner flex h-9 shrink-0 items-center gap-2 whitespace-nowrap px-2 text-meta transition-colors hover:bg-tint-2"
    >
      <Sign job={job} className="h-5 w-5" onDesk />
      <span className="max-w-28 truncate font-semibold xl:max-w-48">{name}</span>
      {/* The sign and the time say enough where there is little room. */}
      <span className="text-ink-2 max-xl:sr-only">
        {word}
        <span className="sr-only">,</span>
      </span>
      <span className="font-semibold">{time}</span>
      {more && <span className="text-ink-2">{more}</span>}
    </Link>
  )
}

/** The class tells index.css that the strip is there. Its height is in `--strip`. */
function Strip({ label, to, children }: { label: string; to: string; children: ReactNode }) {
  return (
    <aside aria-label={label}>
      <Link
        to={to}
        className="live-strip flex h-[var(--strip)] items-center gap-3 border-t bg-raise px-pad focus-visible:-outline-offset-4"
      >
        {children}
      </Link>
    </aside>
  )
}

/** Under 1024 px, at the bottom: the same. Not where the build is on the page already. */
export function LiveStrip() {
  const leading = useLeading()
  const { active } = useJobs()
  const { pathname } = useLocation()
  const upload = useUpload()
  if (upload) {
    return (
      <Strip label="Upload" to="/upload">
        <UploadWord {...upload} className="min-w-0 flex-1 truncate font-semibold" />
        <UploadSign failed={upload.failed} className="h-6 w-6" />
      </Strip>
    )
  }
  // The page of a build that waits says itself what runs before it.
  if (!leading || pathname === '/' || active.some((job) => pathname === `/processing/${job.job_id}`)) return null
  const { job, name, word, time, more } = leading
  return (
    <Strip label={isRunning(job.status) ? 'Running build' : 'Next build'} to={`/processing/${job.job_id}`}>
      <Picture src={job.thumbnail && getFileUrl(job.thumbnail)} className="h-11 w-11 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block truncate text-meta text-ink-2">{[`${word}, ${time}`, more].filter(Boolean).join(', ')}</span>
      </span>
      <Sign job={job} className="h-6 w-6" />
    </Strip>
  )
}
