import { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useJobs } from '../../hooks/useJobs'
import { useDesktop, useMedia, useWide } from '../../hooks/useMedia'
import { countOf, formatDateShort } from '../../lib/format'
import { JobSummary } from '../../types'
import { PlusIcon } from '../icons'
import { Button, ErrorNote, Panel, SceneTile, StateTag, TextLink } from '../ui'

/** How many tiles have enough room beside each other. On phones they are three rows. */
function useColumns(): number {
  const tablet = useMedia('(min-width: 900px)')
  const desktop = useDesktop()
  const laptop = useMedia('(min-width: 1280px)')
  const large = useMedia('(min-width: 1400px)')
  if (large) return 5
  if (laptop) return 4
  return desktop || !tablet ? 3 : 4
}

/** A tile has no room for more. */
const facts = (job: JobSummary) =>
  [job.input_count > 0 && countOf(job.input_count, 'photo'), formatDateShort(job.created_at)].filter(Boolean).join(', ')

const ROW = 'grid min-h-0 flex-1 gap-3 px-pad pb-3 pt-1 max-sm:pb-5'

function Tiles({ columns, empty, children }: { columns: number; empty?: boolean; children: ReactNode }) {
  const wide = useWide()
  return (
    <ul
      aria-hidden={empty}
      className={`${ROW} sm:max-lg:grid-rows-[176px] lg:grid-rows-[minmax(124px,1fr)]`}
      style={wide ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : undefined}
    >
      {children}
    </ul>
  )
}

/** The newest builds, without the one that is shown as building now. */
export default function RecentScenes({ jobs, count }: { jobs: JobSummary[]; count: number }) {
  const { error } = useJobs()
  const wide = useWide()
  const columns = useColumns()
  const shown = jobs.slice(0, columns)
  const free = columns - shown.length
  return (
    <Panel
      title="Recent scenes"
      area="low"
      action={
        <>
          {error && (
            <span title={error} className="mr-3 !my-0">
              <StateTag tone="warn">Not up to date</StateTag>
            </span>
          )}
          <TextLink to="/jobs" alone>
            {count === 1 ? 'All scenes' : `All ${count} scenes`}
          </TextLink>
        </>
      }
    >
      <Tiles columns={columns}>
        {shown.map((job) => (
          <li key={job.job_id} className="min-h-0 min-w-0">
            <SceneTile job={job} facts={facts(job)} showProblem={false} fill={wide} row />
          </li>
        ))}
        {/* The places that are free make one tile, so the row always reaches the end. */}
        {free > 0 && (
          <li className="min-h-0 min-w-0" style={wide ? { gridColumn: `span ${free}` } : undefined}>
            <Link
              to="/upload"
              className="corner-lg flex h-full items-center gap-3 bg-well px-4 py-3 transition-colors hover:bg-tint-2 sm:flex-col sm:justify-center sm:gap-2 sm:text-center"
            >
              <PlusIcon className="h-6 w-6 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold">Build another scene</span>
                <span className="block text-meta text-ink-2">From many photos, or from one</span>
              </span>
            </Link>
          </li>
        )}
      </Tiles>
    </Panel>
  )
}

/** While the list is on its way. The stage says so in words. */
export function RecentLoading() {
  const columns = useColumns()
  return (
    <Panel title="Recent scenes" area="low">
      <Tiles columns={columns} empty>
        {Array.from({ length: columns }, (_, index) => (
          <li key={index} className="corner-lg min-h-16 bg-well" />
        ))}
      </Tiles>
    </Panel>
  )
}

/** The list was never received. */
export function RecentFailed() {
  const { error, reload } = useJobs()
  return (
    <Panel title="Recent scenes" area="low">
      <div className="flex-1 px-pad pb-5 pt-1">
        <ErrorNote
          action={
            <Button size="sm" onClick={() => void reload()}>
              Try again
            </Button>
          }
        >
          {error}
        </ErrorNote>
      </div>
    </Panel>
  )
}
