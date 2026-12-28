import { useRef } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { useDesktop } from '../../hooks/useMedia'
import { JobSummary } from '../../types'
import { CompareIcon } from '../icons'
import { qualityName } from '../../lib/choices'
import { compareLink, engineOf, jobFacts, sharesCameras } from '../job'
import { ButtonLink, Fact, FactRows, Panel } from '../ui'
import { useColumns, useHeight } from './hooks'

/** The first ones matter most, in case there is no room for all. */
const LABELS = ['Engine', 'Quality', 'Photos', 'Time taken', 'Size', 'Photo matching', 'Kept', 'Camera angle', 'Triangles']

/**
 * The versions of one photo set next to each other: under each tile its facts, in the same rows for
 * all, and what differs in bold. The free places at the end lead to the view side by side.
 */
export default function Versions({ jobs }: { jobs: JobSummary[] }) {
  const { health } = useBackend()
  const { jobs: all } = useJobs()
  const columns = useColumns()
  const desktop = useDesktop()
  const room = useRef<HTMLDivElement>(null)
  const height = useHeight(room)
  const facts = jobs.map((job) => {
    const known = new Map(jobFacts(job, { health, jobs: all }))
    // Without the number of steps, which has no room here.
    const quality = qualityName(job.metrics?.iterations ?? job.options?.iterations)
    return known.has('Quality') && quality ? known.set('Quality', quality) : known
  })
  // Only from 1024 px the height is given. Under that the panel is as high as its rows.
  const fits = desktop && height ? Math.max(3, Math.floor((height - 12) / 36)) : LABELS.length
  const labels = LABELS.filter((label) => facts.some((known) => known.has(label))).slice(0, fits)
  // The value of the engine is not only text, because it can have a tag.
  const text = (label: string, index: number) => (label === 'Engine' ? engineOf(jobs[index]) : facts[index].get(label))
  const differs = (label: string) => jobs.some((_, index) => text(label, index) !== text(label, 0))
  const [a, b] = jobs.filter((job) => job.status === 'ready')
  const free = (columns - (jobs.length % columns)) % columns

  return (
    <Panel area="facts" title="What is different">
      <div
        ref={room}
        className="grid min-h-0 flex-1 gap-3 px-pad pb-3"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {jobs.map((job, index) => (
          <FactRows
            key={job.job_id}
            fill
            className="!px-2 !pb-0"
            // A row that is missing would move the ones under it.
            rows={labels.map((label): Fact => {
              const value = facts[index].get(label)
              return [label, differs(label) && value ? value : <span className="font-normal text-ink-2">{value ?? 'Not known'}</span>]
            })}
          />
        ))}
        {free > 0 && a && b && (
          <div className="flex flex-col items-center justify-center gap-3 px-4 text-center" style={{ gridColumn: `span ${free}` }}>
            <CompareIcon className="h-6 w-6" />
            <p className="max-w-64 text-ink-2">
              {sharesCameras(a, b) ? 'Look at two of them side by side. One camera turns both.' : 'Look at two of them side by side.'}
            </p>
            <ButtonLink to={compareLink(a, b)}>Compare</ButtonLink>
          </div>
        )}
      </div>
    </Panel>
  )
}
