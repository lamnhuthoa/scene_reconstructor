import { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { countOf, formatDateShort, formatDuration, formatElapsed, sceneName } from '../../lib/format'
import { isRunning, jobPath } from '../../lib/status'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import { ViewerIcon } from '../icons'
import { StatusTag } from './status'

/**
 * A cropped picture, or a plain sign when there is none. Set its size or its shape with a class,
 * and add `corner-lg` when it is wider than 160 px.
 */
export function Picture({ src, alt = '', className = '' }: { src: string | null | undefined; alt?: string; className?: string }) {
  return (
    <span className={`relative grid place-items-center corner overflow-hidden bg-well text-ink-3 ${className}`}>
      {src ? (
        <img src={src} alt={alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover object-[50%_30%]" />
      ) : (
        <ViewerIcon className="h-7 w-7" />
      )}
    </span>
  )
}

export interface PictureTileProps {
  src: string | null | undefined
  name: string
  /** Where it leads. */
  to: string
  /** Beside the name, for example a StatusTag. */
  status?: ReactNode
  /** Under the name, on one line. */
  facts?: ReactNode
  /** A longer text on two lines instead of the facts, for example why it failed. */
  problem?: string | null
  selected?: boolean
  /** Prevent the default to select instead of opening. */
  onClick?: (event: MouseEvent) => void
  /** The picture takes the height that is left, for rows that fill a region. */
  fill?: boolean
  /** Under 640 px: a row with a small picture instead of a tile. */
  row?: boolean
  /** For a list with one stop for the Tab key. */
  tabIndex?: number
  className?: string
}

/**
 * A picture with its name and state under it. The whole tile is one link. Wrap it in a list item.
 * The caption of the selected tile is inked in, and picture and caption then are one piece.
 */
export function PictureTile({
  src,
  name,
  to,
  status,
  facts,
  problem,
  selected = false,
  onClick,
  fill = false,
  row = false,
  tabIndex,
  className = '',
}: PictureTileProps) {
  return (
    <Link
      to={to}
      onClick={onClick}
      tabIndex={tabIndex}
      aria-current={selected || undefined}
      className={`group ${fill ? 'flex h-full min-h-0 flex-col' : 'block'} ${
        row ? 'max-sm:grid max-sm:grid-cols-[96px_minmax(0,1fr)] max-sm:items-center max-sm:gap-3' : ''
      } ${className}`}
    >
      <Picture
        src={src}
        className={`${row ? 'sm:corner-lg' : 'corner-lg'} ${selected ? 'sm:!rounded-b-none' : 'sm:group-hover:!rounded-b-none'} ${
          fill ? 'min-h-0 flex-1' : 'aspect-[16/10] w-full'
        }`}
      />
      <span
        className={`block min-w-0 p-2 transition-colors [border-radius:0_0_3px_16px] ${
          selected ? 'inked' : 'sm:group-hover:bg-tint'
        } ${row ? (selected ? 'max-sm:corner' : 'max-sm:p-0') : ''}`}
      >
        <span className={`flex items-center justify-between gap-2 ${row ? 'max-sm:flex-col max-sm:items-start max-sm:gap-0' : ''}`}>
          <span title={name} className="min-w-0 max-w-full truncate font-semibold">
            {name}
          </span>
          {status}
        </span>
        {problem ? (
          <span className="mt-0.5 line-clamp-2 break-words text-meta text-ink-2">{problem}</span>
        ) : (
          facts && <span className="mt-0.5 block truncate text-meta text-ink-2">{facts}</span>
        )}
      </span>
    </Link>
  )
}

/** Photos, time and date of a job, for the line under its name. */
export function tileFacts(job: JobSummary): string {
  const seconds = job.metrics?.processing_time_s
  return [
    job.input_count > 0 && countOf(job.input_count, 'photo'),
    isRunning(job.status) ? `started ${formatElapsed(job.created_at)} ago` : seconds != null && formatDuration(seconds),
    !isRunning(job.status) && formatDateShort(job.created_at),
  ]
    .filter(Boolean)
    .join(', ')
}

/** The tile of a job, used on Home and in the library. */
export function SceneTile({
  job,
  showProblem = true,
  ...props
}: {
  job: JobSummary
  /** Say on two lines why it failed. */
  showProblem?: boolean
} & Partial<PictureTileProps>) {
  return (
    <PictureTile
      src={job.thumbnail && getFileUrl(job.thumbnail)}
      name={sceneName(job.original_filename)}
      to={jobPath(job)}
      status={<StatusTag status={job.status} />}
      facts={tileFacts(job)}
      problem={showProblem ? job.error : null}
      {...props}
    />
  )
}
