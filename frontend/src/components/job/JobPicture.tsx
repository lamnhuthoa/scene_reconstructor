import { useState } from 'react'
import { useJobs } from '../../hooks/useJobs'
import { useSnapshot } from '../../lib/snapshots'
import { getFileUrl } from '../../services/api'
import { Picture } from '../ui'
import { AnyJob } from './facts'

const SIZES = {
  sm: 'h-10 w-[52px] shrink-0 !rounded-[3px_10px]',
  md: 'h-14 w-[72px] shrink-0',
  lg: 'corner-lg aspect-[16/10] w-full',
  fill: 'corner-lg h-full w-full',
}

/**
 * The first photo of a job, else the picture its viewer kept, else a drawn sign. Scenes of the same
 * photos have the same first photo, so `prefer="snapshot"` tells them apart.
 */
export function JobPicture({
  job,
  size = 'md',
  prefer = 'photo',
  alt = '',
  className = '',
}: {
  job: AnyJob
  /** `sm` 52x40, `md` 72x56, `lg` the full width at 16:10, `fill` the box around it. */
  size?: keyof typeof SIZES
  prefer?: 'photo' | 'snapshot'
  /** Only when no name stands beside it. */
  alt?: string
  className?: string
}) {
  const { jobs } = useJobs()
  // The file can be gone on the server.
  const [broken, setBroken] = useState<string | null>(null)
  const thumbnail = 'thumbnail' in job ? job.thumbnail : jobs?.find(({ job_id }) => job_id === job.job_id)?.thumbnail
  const url = thumbnail ? getFileUrl(thumbnail) : null
  const photo = url === broken ? null : url
  const snapshot = useSnapshot(prefer === 'snapshot' || !photo ? job.job_id : null)?.url
  const drawn = snapshot && (prefer === 'snapshot' || !photo)

  return (
    <span className="contents" onErrorCapture={() => !drawn && setBroken(url)}>
      <Picture
        src={drawn ? snapshot : photo}
        alt={alt}
        className={`${SIZES[size]} ${drawn ? '[&_img]:!object-contain [&_img]:p-[6%]' : ''} ${className}`}
      />
    </span>
  )
}
