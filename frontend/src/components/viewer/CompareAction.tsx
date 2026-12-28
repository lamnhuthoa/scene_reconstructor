import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { formatDate } from '../../lib/format'
import { JobSummary } from '../../types'
import { NextIcon } from '../icons'
import { AnyJob, buildLabel, compareLink, engineName, engineOf, JobPicture, sharesCameras } from '../job'
import { Dialog, DockedAction } from '../ui'

/** Puts this scene beside another one from the same photos. With several of them, it asks which. */
export default function CompareAction({
  job,
  others,
  main,
}: {
  job: AnyJob
  others: JobSummary[]
  /** Nothing else can be done here now. */
  main: boolean
}) {
  const { health } = useBackend()
  const [open, setOpen] = useState(false)
  const [only] = others
  // Quieter than the action beside it, because a screen has only one main action.
  const variant = main ? 'key' : 'tint'
  if (others.length === 1) {
    const engine = engineOf(only)
    return (
      <DockedAction
        place="slab"
        variant={variant}
        to={compareLink(job, only)}
        facts={`With ${engine ? engineName(engine, health) : 'the other build'}`}
      >
        Compare
      </DockedAction>
    )
  }
  return (
    <>
      <DockedAction
        place="slab"
        variant={variant}
        asks
        onClick={() => setOpen(true)}
        facts={`With ${others.length} other builds`}
      >
        Compare
      </DockedAction>
      <Dialog open={open} onClose={() => setOpen(false)} title="Compare with" description="Other builds of the same photos. Both stand side by side.">
        <ul>
          {others.map((other) => (
            <li key={other.job_id} className="border-t first:border-t-0">
              <Link
                to={compareLink(job, other)}
                className="flex min-h-[72px] items-center gap-3.5 px-pad py-2 transition-colors hover:bg-tint focus-visible:-outline-offset-4"
              >
                <JobPicture job={other} prefer="snapshot" />
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{buildLabel(other, health) || 'Another build'}</span>
                  <span className="block text-meta text-ink-2">
                    {formatDate(other.created_at)}
                    {!sharesCameras(job, other) && ', with cameras of its own, so the views only look alike'}
                  </span>
                </span>
                <NextIcon className="h-5 w-5 text-ink-3" />
              </Link>
            </li>
          ))}
        </ul>
      </Dialog>
    </>
  )
}
