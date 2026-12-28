import { CSSProperties, KeyboardEvent, MouseEvent, ReactNode, RefObject, useEffect, useLayoutEffect, useRef } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useDesktop, useWide } from '../../hooks/useMedia'
import { formatDate } from '../../lib/format'
import { useSnapshot } from '../../lib/snapshots'
import { isRunning, stepText } from '../../lib/status'
import { JobSummary } from '../../types'
import { isOnePhoto, jobLine } from '../job'
import { SceneTile } from '../ui'
import { useColumns, usePhoto, useRows } from './hooks'
import { Version, versionOf, versionsLink } from './library'
import './scenes.css'

/**
 * The rows of the library. With `rows` they share the height of the region, and more of them scroll.
 * Places without a scene at the end of the last row make one tile, so that every row is whole.
 */
function Shelf({
  count,
  columns,
  rows,
  list,
  free,
  onKeyDown,
  label,
  children,
}: {
  count: number
  columns: number
  rows?: number
  list?: RefObject<HTMLUListElement | null>
  /** In the free places. */
  free?: ReactNode
  onKeyDown?: (event: KeyboardEvent) => void
  /** Without it they are places for nobody. */
  label?: string
  children?: ReactNode
}) {
  const own = useRef<HTMLUListElement>(null)
  const ref = list ?? own
  // A phone has no places beside its rows, so a short list gets one more row.
  const span = columns === 1 ? Number(count < 4) : (columns - (count % columns)) % columns

  // The column line stays where it is when a scroll bar takes room beside the tiles.
  useLayoutEffect(() => {
    const { current } = ref
    current?.style.setProperty('--scrollbar', `${current.offsetWidth - current.clientWidth}px`)
  })

  return (
    <div className="flex min-h-0 flex-1 flex-col p-pad lg:px-0">
      <div className={`min-h-0 flex-1 ${rows ? 'library-room' : ''}`}>
        <ul
          ref={ref}
          aria-label={label}
          aria-hidden={!label || undefined}
          onKeyDown={onKeyDown}
          className={`library ${rows ? 'is-filling' : ''}`}
          style={{ '--cols': columns, '--rows': rows } as CSSProperties}
        >
          {children}
          {span > 0 && <li style={{ gridColumn: `span ${span}` }}>{free}</li>}
        </ul>
      </div>
    </div>
  )
}

/** "2 of 3" in the corner of the picture. It leads to all scenes of the same photos. */
function VersionTag({ job, version: { number, count }, link }: { job: JobSummary; version: Version; link: boolean }) {
  const look =
    'block whitespace-nowrap bg-[rgb(8_24_20/0.72)] px-2.5 py-1 text-meta font-medium text-white transition-colors [border-radius:3px_0_12px_0] max-sm:px-1.5 max-sm:py-0.5'
  const words = (
    <>
      <span className="max-sm:sr-only">Version </span>
      {number} of {count}
    </>
  )
  if (!link) return <span className={`pointer-events-none absolute left-0 top-0 ${look}`}>{words}</span>
  return (
    <Link
      to={versionsLink(job.source_id!)}
      title={`Show all ${count} scenes of these photos`}
      aria-label={`Version ${number} of ${count}. Show all scenes of these photos`}
      data-versions
      // Larger than it looks, for a finger.
      className="group absolute left-0 top-0 block pb-6 pr-4 outline-none lg:p-0"
    >
      <span
        className={`${look} group-hover:bg-[rgb(8_24_20/0.92)] group-focus-visible:outline group-focus-visible:outline-2 group-focus-visible:-outline-offset-[5px] group-focus-visible:outline-white`}
      >
        {words}
      </span>
    </Link>
  )
}

function Tile({
  job,
  version,
  tagged,
  selected,
  onClick,
}: {
  job: JobSummary
  version: Version | null
  /** The tag leads to the other versions. Not where they are shown already. */
  tagged: boolean
  selected: boolean
  onClick: (event: MouseEvent) => void
}) {
  const { health } = useBackend()
  const wide = useWide()
  const [photo, onError] = usePhoto(job)
  // Scenes of the same photos have the same first photo, so the view of the scene tells them apart.
  const snapshot = useSnapshot(version || !photo ? job.job_id : null)
  const when = isRunning(job.status) ? stepText(job.status, isOnePhoto(job)) : formatDate(job.created_at)
  return (
    <li className="relative" onErrorCapture={snapshot ? undefined : onError}>
      <SceneTile
        job={job}
        src={snapshot?.url ?? photo}
        facts={
          <>
            <span className="block truncate">{jobLine(job, health)}</span>
            <span className="block truncate">{when}</span>
          </>
        }
        row
        fill={wide}
        selected={selected}
        onClick={onClick}
        className={snapshot ? 'has-view' : ''}
      />
      {version && <VersionTag job={job} version={version} link={tagged} />}
    </li>
  )
}

/** Where a key leads to from a tile. Null for every other key. */
function step(key: string, from: number, count: number, columns: number, rows: number): number | null {
  const last = count - 1
  // From the last full row down into a shorter one.
  const down = (by: number) => (Math.floor(from / columns) === Math.floor(last / columns) ? from : Math.min(from + by, last))
  const up = (by: number) => {
    const to = from - by
    return to >= 0 ? to : from % columns
  }
  switch (key) {
    case 'ArrowRight':
      return Math.min(from + 1, last)
    case 'ArrowLeft':
      return Math.max(from - 1, 0)
    case 'ArrowDown':
      return down(columns)
    case 'ArrowUp':
      return up(columns)
    case 'PageDown':
      return down(columns * rows)
    case 'PageUp':
      return up(columns * rows)
    case 'Home':
      return 0
    case 'End':
      return last
  }
  return null
}

/**
 * The scenes as tiles. From 1024 px the first click selects a tile and the second one opens it, and
 * the arrow keys move the selection. On touch screens a tap opens.
 */
export default function SceneGrid({
  jobs,
  all,
  selected,
  onSelect,
  onFailed,
  current,
  tagged,
  rows,
  free,
  filter,
}: {
  jobs: JobSummary[]
  all: JobSummary[]
  /** Id of the scene in the inspector. Null where there is no inspector. */
  selected: string | null
  onSelect: (job: JobSummary) => void
  /** A failed one was tapped. It has nothing to open. */
  onFailed: (job: JobSummary) => void
  /** Holds the link of the selected tile, to give it the focus. */
  current: RefObject<HTMLElement | null>
  /** Whether tiles lead to the other scenes of their photos. */
  tagged: boolean
  /** How many rows share the height of the region. Without it they are as high as their pictures. */
  rows?: number
  /** What stands in the free places at the end. */
  free: ReactNode
  /** Changes when the list is filtered in another way. */
  filter: string
}) {
  const list = useRef<HTMLUListElement>(null)
  const desktop = useDesktop()
  const columns = useColumns()
  const tiles = () => [...(list.current?.querySelectorAll<HTMLElement>('li > a:not([data-versions])') ?? [])].slice(0, jobs.length)

  // One stop for the Tab key, as in every list with an inspector beside it.
  useLayoutEffect(() => {
    tiles().forEach((link, index) => {
      const chosen = jobs[index].job_id === selected
      if (selected === null) link.removeAttribute('tabindex')
      else link.tabIndex = chosen ? 0 : -1
      if (chosen) current.current = link
    })
    list.current?.querySelectorAll<HTMLElement>('[data-versions]').forEach((link) => {
      if (selected === null) link.removeAttribute('tabindex')
      else link.tabIndex = -1
    })
  })

  // Coming back from a scene further down, or to a longer list.
  useEffect(() => {
    current.current?.scrollIntoView?.({ block: 'nearest' })
  }, [current, filter])

  function onKeyDown(event: KeyboardEvent) {
    if (selected === null || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const links = tiles()
    const from = links.indexOf(event.target as HTMLElement)
    const to = from < 0 ? null : step(event.key, from, jobs.length, columns, rows ?? 1)
    if (to === null) return
    event.preventDefault()
    links[to].focus()
    onSelect(jobs[to])
  }

  function onClick(event: MouseEvent, job: JobSummary) {
    if (event.metaKey || event.ctrlKey || event.shiftKey) return
    if (!desktop) {
      if (job.status !== 'failed') return
      event.preventDefault()
      onFailed(job)
      return
    }
    // The Enter key and screen readers click without a pointer. The tile then has the focus, so it is chosen already.
    if (event.detail === 0 || job.job_id === selected) return
    event.preventDefault()
    // Safari does not focus a link that is clicked, and the arrow keys start from there.
    ;(event.currentTarget as HTMLElement).focus({ preventScroll: true })
    onSelect(job)
  }

  return (
    <Shelf
      label="Scenes, newest first"
      count={jobs.length}
      columns={columns}
      rows={rows}
      list={list}
      onKeyDown={onKeyDown}
      free={free}
    >
      {jobs.map((job) => (
        <Tile
          key={job.job_id}
          job={job}
          version={versionOf(job, all)}
          tagged={tagged}
          selected={job.job_id === selected}
          onClick={(event) => onClick(event, job)}
        />
      ))}
    </Shelf>
  )
}

/** The same places while the list is on its way. The toolbar above says so in words. */
export function GridLoading() {
  const desktop = useDesktop()
  const columns = useColumns()
  const rows = useRows(columns)
  const places = columns * (desktop ? rows : 3)
  return (
    <Shelf count={places} columns={columns} rows={desktop ? rows : undefined}>
      {Array.from({ length: places }, (_, index) => (
        <li key={index} className="corner-lg min-h-20 bg-well sm:aspect-[16/14] lg:aspect-auto" />
      ))}
    </Shelf>
  )
}
