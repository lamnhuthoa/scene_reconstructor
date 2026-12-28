import { countOf, sceneName } from '../../lib/format'
import { isActive } from '../../lib/status'
import { JobSummary } from '../../types'
import { engineOf } from '../job'

/** The words of the status filter. The computer builds one scene at a time, so all that is not finished is one word. */
export type Group = 'all' | 'ready' | 'active' | 'cancelled' | 'failed'

const GROUPS: { value: Group; label: string; has: (job: JobSummary) => boolean }[] = [
  { value: 'ready', label: 'Ready', has: (job) => job.status === 'ready' },
  { value: 'active', label: 'In progress', has: (job) => isActive(job.status) },
  { value: 'cancelled', label: 'Cancelled', has: (job) => job.status === 'cancelled' },
  { value: 'failed', label: 'Failed', has: (job) => job.status === 'failed' },
]

/** What the address asks for. */
export interface Filters {
  status: Group
  query: string
  engine: string | null
  /** The `source_id` of a photo set, to see everything that was built from it. */
  photos: string | null
}

/** Letters without case and accents, so that "cho" finds "Chợ". */
const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()

export function readFilters(params: URLSearchParams, jobs: JobSummary[]): Filters {
  const group = GROUPS.find(({ value }) => value === params.get('status'))
  return {
    // The last job of a status can be gone after a while. Then the filter is, too.
    status: group && jobs.some(group.has) ? group.value : 'all',
    query: params.get('q') ?? '',
    engine: params.get('engine'),
    photos: params.get('photos'),
  }
}

export interface Library {
  /** In the order of the server, the newest first. */
  shown: JobSummary[]
  /** The words of the status filter, with how many scenes each of them would show. */
  groups: { value: Group; label: string; count: number }[]
  /** Every engine that built something, and how many scenes. */
  engines: { id: string; count: number }[]
}

export function filterJobs(jobs: JobSummary[], { status, query, engine, photos }: Filters): Library {
  const words = plain(query).split(/\s+/).filter(Boolean)
  const named = jobs.filter((job) => {
    const name = plain(sceneName(job.original_filename))
    return words.every((word) => name.includes(word)) && (!photos || job.source_id === photos)
  })
  const listed = named.filter((job) => !engine || engineOf(job) === engine)
  const chosen = GROUPS.find(({ value }) => value === status)

  const engines = new Map<string, number>()
  for (const job of jobs) {
    const id = engineOf(job)
    if (id) engines.set(id, (engines.get(id) ?? 0) + 1)
  }
  return {
    shown: chosen ? listed.filter(chosen.has) : listed,
    groups: [
      { value: 'all', label: 'All', count: listed.length },
      ...GROUPS.filter(({ has }) => jobs.some(has)).map(({ value, label, has }) => ({
        value,
        label,
        count: listed.filter(has).length,
      })),
    ],
    engines: [...engines].map(([id, count]) => ({ id, count })),
  }
}

export interface Version {
  /** 1 is the first build of these photos. */
  number: number
  count: number
}

/** Which build of its photos a job is. Null when it is the only one. */
export function versionOf(job: JobSummary, jobs: JobSummary[]): Version | null {
  if (!job.source_id) return null
  const all = jobs
    .filter((other) => other.source_id === job.source_id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
  return all.length > 1 ? { number: all.findIndex(({ job_id }) => job_id === job.job_id) + 1, count: all.length } : null
}

/** The address of the library with only the scenes of these photos. */
export const versionsLink = (source: string) => `/jobs?photos=${encodeURIComponent(source)}`

/** "7 scenes", or "2 of 7 scenes" when some are hidden. */
export function shownOf(shown: number, all: number): string {
  return shown === all ? countOf(all, 'scene') : `${shown} of ${countOf(all, 'scene')}`
}
