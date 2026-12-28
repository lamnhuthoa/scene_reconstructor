import { ReactNode, useState } from 'react'
import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { formatDate, formatDateShort, formatDuration, sceneName } from '../../lib/format'
import { JobSummary } from '../../types'
import { BuildAgain, buildLabel, compareLink, engineIsYours, engineOf, JobPicture } from '../job'
import { Button, Dialog, EmptyState, Loading, SearchField, Tag } from '../ui'
import { finished, Letter } from './sides'

/** With fewer scenes everything is in view anyway. */
const SEARCH_FROM = 8

/**
 * Chooses the scene for one side. Scenes of the same photos as the other side come first. Every
 * scene is a link, so the choice counts at once.
 */
export default function ChooseScene({
  letter,
  current,
  other,
  onClose,
}: {
  letter: Letter
  /** The scene that stands there now. */
  current: string | null
  /** The scene on the other side. */
  other: string | null
  onClose: () => void
}) {
  const { jobs, error, reload } = useJobs()
  const { health } = useBackend()
  const [search, setSearch] = useState('')

  const all = finished(jobs)
  const partner = jobs?.find(({ job_id }) => job_id === other)
  const text = search.trim().toLowerCase()
  const found = all.filter(
    (job) => !text || `${sceneName(job.original_filename)} ${buildLabel(job, health)}`.toLowerCase().includes(text),
  )
  const same = partner?.source_id ? found.filter(({ source_id }) => source_id === partner.source_id) : []
  const rest = found.filter((job) => !same.includes(job))
  const alone = partner && !all.some((job) => job !== partner && job.source_id && job.source_id === partner.source_id)

  const list = (scenes: JobSummary[]) => (
    <ul>
      {scenes.map((job) => (
        <li key={job.job_id} className="border-t first:border-t-0">
          <Scene
            job={job}
            note={job.job_id === other ? `On side ${letter === 'A' ? 'B' : 'A'} now` : job.job_id === current ? `On side ${letter} now` : null}
            to={other ? (letter === 'A' ? compareLink(job, other) : compareLink(other, job)) : `/compare?a=${encodeURIComponent(job.job_id)}`}
            onClick={onClose}
          />
        </li>
      ))}
    </ul>
  )

  return (
    <Dialog
      open
      onClose={onClose}
      title={`Choose scene ${letter}`}
      description={partner ? `To stand beside ${sceneName(partner.original_filename)}, ${buildLabel(partner, health)}.` : 'Any finished scene.'}
      footer={
        partner && (
          <BuildAgain job={partner} pickEngine variant="word" edge="start">
            Build these photos with another engine
          </BuildAgain>
        )
      }
    >
      {!jobs ? (
        error ? (
          <EmptyState alert title="The scenes could not be loaded" actions={<Button onClick={() => void reload()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : (
          <Loading label="Loading the scenes" />
        )
      ) : (
        <>
          {all.length >= SEARCH_FROM && (
            <div className="border-b px-pad py-3">
              <SearchField label="Search by name or engine" value={search} onChange={setSearch} />
            </div>
          )}
          {found.length === 0 && (
            <EmptyState
              title={text ? 'No scene has that name' : 'There are no finished scenes yet'}
              actions={text && <Button onClick={() => setSearch('')}>Show all scenes</Button>}
            />
          )}
          {partner && !text && alone && (
            <p className="px-pad pt-3 text-ink-2">There is no other scene of these photos yet.</p>
          )}
          {same.length > 0 && <Group title="The same photos">{list(same)}</Group>}
          {rest.length > 0 && (partner ? <Group title={partner.source_id ? 'Other photos' : 'All scenes'}>{list(rest)}</Group> : list(rest))}
        </>
      )}
    </Dialog>
  )
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t pt-3 first:border-t-0">
      <h3 className="px-pad pb-1 font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function Scene({ job, note, to, onClick }: { job: JobSummary; note: string | null; to: string; onClick: () => void }) {
  const { health } = useBackend()
  const name = sceneName(job.original_filename)
  const seconds = job.metrics?.processing_time_s
  const content = (
    <>
      {/* The first photo of the same photos is the same, so the kept picture of the scene comes first. */}
      <JobPicture job={job} prefer="snapshot" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2">
          <span className="min-w-0 break-words font-semibold">{buildLabel(job, health) || 'Unknown engine'}</span>
          {engineIsYours(engineOf(job), health) && <Tag>Yours</Tag>}
        </span>
        <span title={name} className="block truncate">
          {name}
        </span>
        <span className="block truncate text-meta text-ink-2">
          {note && <strong className="font-semibold text-ink">{note}, </strong>}
          {[note ? formatDateShort(job.created_at) : formatDate(job.created_at), seconds != null && `took ${formatDuration(seconds)}`].filter(Boolean).join(', ')}
        </span>
      </span>
    </>
  )
  const look = 'flex min-h-[76px] items-center gap-3 px-pad py-2'
  return note ? (
    <div className={look}>{content}</div>
  ) : (
    <Link to={to} onClick={onClick} className={`${look} transition-colors hover:bg-tint focus-visible:-outline-offset-4`}>
      {content}
    </Link>
  )
}
