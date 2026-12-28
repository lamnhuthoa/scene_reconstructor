import { formatDuration, sceneName } from '../../lib/format'
import { isActive } from '../../lib/status'
import { HealthResponse, JobStatus, JobSummary } from '../../types'
import { AnyJob, engineName, engineOf, isOnePhoto } from '../job'
import { Build } from './useBuild'
import { OPENS_AFTER } from './useOpening'

type Health = HealthResponse | null

export const nameOf = (build: Build) => sceneName(build.job?.original_filename ?? null)

/** The step that runs. The server prepares the photos under the status of the next step. */
export function stepOf({ status, message }: Build): JobStatus {
  return status === 'posing' && /^Preparing the photos/.test(message) ? 'uploaded' : status
}

/** The state in two to five words, for the stage. */
export function titleOf(build: Build): string {
  switch (build.status) {
    case 'uploaded':
      return build.before.length ? 'Waiting for its turn' : 'Waiting to start'
    case 'posing':
      return stepOf(build) === 'uploaded' || build.onePhoto ? 'Preparing the photos' : 'Finding cameras'
    case 'training':
      return 'Building in 3D'
    case 'ready':
      return build.onePhoto ? 'Your model is ready' : 'Your scene is ready'
    case 'failed':
      return 'This build failed'
    case 'cancelled':
      return 'This build was cancelled'
  }
}

/** The newest finished build with the same engine and the same number of steps: how long it took. */
export function lastLike(job: AnyJob, jobs: JobSummary[]): JobSummary | undefined {
  const steps = (other: AnyJob) => other.metrics?.iterations ?? other.options?.iterations
  return jobs.find(
    (other) =>
      other.status === 'ready' &&
      other.metrics?.processing_time_s != null &&
      engineOf(other) === engineOf(job) &&
      isOnePhoto(other) === isOnePhoto(job) &&
      (isOnePhoto(job) || steps(other) === steps(job)),
  )
}

/** What to expect. Only from builds that were really made here, else in general. */
export function expectation({ job, jobs, onePhoto }: Build, health: Health): string {
  const last = job && lastLike(job, jobs)
  const engine = job && engineOf(job)
  if (last && engine) return `The last one with ${engineName(engine, health)} took ${formatDuration(last.metrics?.processing_time_s)}.`
  return onePhoto ? 'This can take some minutes.' : 'This can take up to an hour.'
}

const listOf = (count: number) => count.toLocaleString('en-GB')

/** Whose cameras are used again: "Uses the cameras of buddha-head, built with 3DGUT." */
export function lenderOf({ job, jobs }: Build, health: Health): string | null {
  if (!job?.cameras_from) return null
  const lender = jobs.find(({ job_id }) => job_id === job.cameras_from)
  if (!lender) return 'Uses the cameras of an earlier build.'
  const engine = engineOf(lender)
  return `Uses the cameras of ${sceneName(lender.original_filename)}${engine ? `, built with ${engineName(engine, health)}` : ''}.`
}

/** One sentence for each step that does not run now: what was done, or what comes. */
export function stepNotes(build: Build, health: Health): Record<string, string> {
  const { job, photos, onePhoto, status, manages } = build
  const id = job && engineOf(job)
  const engine = id ? engineName(id, health) : 'The engine'
  const steps = job?.metrics?.iterations ?? job?.options?.iterations
  const placed = status === 'ready' ? job?.metrics?.registered_views : null
  const step = stepOf(build)
  const over = (...at: JobStatus[]) => at.includes(step)

  const trained = steps ? `${listOf(steps)} steps` : 'the scene'
  return {
    'Prepare photos': `The ${onePhoto ? 'photo is' : 'photos are'} ${manages ? 'on your computer' : 'uploaded'}.`,
    'Find cameras':
      lenderOf(build, health) ??
      (over('training', 'ready')
        ? placed
          ? `COLMAP placed ${placed >= photos ? 'all' : `${listOf(placed)} of`} ${listOf(photos)} photos.`
          : 'COLMAP placed the cameras.'
        : 'COLMAP finds out where each photo was taken.'),
    'Build in 3D': over('ready')
      ? onePhoto
        ? `${engine} made the model.`
        : `${engine} trained ${trained}.`
      : onePhoto
        ? `${engine} makes the model.`
        : `${engine} trains ${trained}.`,
  }
}

/** For people who do not see the page change. */
export function newsOf(build: Build, step: string | null, opens: boolean): string {
  if (build.lostSince !== null) return 'Your computer does not answer. The build may still be running.'
  if (!isActive(build.status)) {
    return `${titleOf(build)}.${opens ? ` It opens by itself in ${OPENS_AFTER} seconds. Press any key to stay here.` : ''}`
  }
  return [titleOf(build), step, build.message].filter(Boolean).join('. ')
}
