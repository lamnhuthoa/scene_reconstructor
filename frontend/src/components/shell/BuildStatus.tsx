import { Link, useLocation } from 'react-router-dom'
import { useJobs } from '../../hooks/useJobs'
import { formatElapsed, sceneName } from '../../lib/format'
import { isRunning, STATUS_WORDS } from '../../lib/status'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import { ClockIcon } from '../icons'
import { useUploadProgress } from '../create/draft'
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
function useUpload(): string | null {
  const progress = useUploadProgress()
  const { pathname } = useLocation()
  if (progress === null || pathname === '/upload') return null
  return progress < 1 ? `Uploading, ${Math.round(progress * 100)}%` : 'Checking the photos'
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
        <TickRing className="h-5 w-5 text-now-edge" />
        <span className="tabular-nums">{upload}</span>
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

/** Under 1024 px, at the bottom: the same. Not where the build is on the page already. */
export function LiveStrip() {
  const leading = useLeading()
  const { active } = useJobs()
  const { pathname } = useLocation()
  const upload = useUpload()
  if (upload) {
    return (
      <Link
        to="/upload"
        className="live-strip flex h-[57px] items-center gap-3 border-t bg-raise px-pad font-semibold focus-visible:-outline-offset-4"
      >
        <span className="min-w-0 flex-1 truncate tabular-nums">{upload}</span>
        <TickRing className="h-6 w-6 text-now-edge" />
      </Link>
    )
  }
  // The page of a build that waits says itself what runs before it.
  if (!leading || pathname === '/' || active.some((job) => pathname === `/processing/${job.job_id}`)) return null
  const { job, name, word, time, more } = leading
  return (
    // The class tells index.css that the strip is there. Its height is in `--strip`.
    <Link
      to={`/processing/${job.job_id}`}
      className="live-strip flex h-[57px] items-center gap-3 border-t bg-raise px-pad focus-visible:-outline-offset-4"
    >
      <Picture src={job.thumbnail && getFileUrl(job.thumbnail)} className="h-11 w-11 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{name}</span>
        <span className="block truncate text-meta text-ink-2">{[`${word}, ${time}`, more].filter(Boolean).join(', ')}</span>
      </span>
      <Sign job={job} className="h-6 w-6" />
    </Link>
  )
}
