import { BackendState, useBackend } from '../../hooks/useBackend'
import { ApiError } from '../../services/api'
import { Detail, EngineOption, HealthResponse, JobSummary, RebuildOptions } from '../../types'
import { AnyJob, engineOf, findEngine, isOnePhoto, photoCount, sameScenes, sharesCameras } from './facts'
import { hasAngle, QUALITIES } from '../../lib/choices'
import { AUTO } from '../../lib/devices'
import { settingsOf, valuesFor } from '../../lib/engineOptions'

/** Every engine for this number of photos, also those that are not ready. */
export function enginesFor(job: AnyJob, health: HealthResponse | null): EngineOption[] {
  return (isOnePhoto(job) ? health?.engines?.object_engines : health?.engines?.trainers) ?? []
}

export interface Rebuildable {
  /** This browser may build here. When not, leave the button out. */
  offered: boolean
  possible: boolean
  /** One or two sentences: why it is not possible now. */
  reason: string | null
}

const BLOCKED: Partial<Record<BackendState, string>> = {
  offline: 'Your computer is not connected.',
  locked: 'Enter the access key first.',
  local_only: 'Only the computer that runs the backend can build.',
  starting: 'Your computer is starting. Try again in a moment.',
  cannot_train: 'Your computer cannot build now.',
}

/**
 * Whether the photos of a job can be built again now. Only the server knows whether the photos
 * are still there, and RebuildDialog shows its answer.
 */
export function useRebuildable(job: AnyJob | null | undefined): Rebuildable {
  const { state, health, canManage } = useBackend()
  let reason = BLOCKED[state] ?? null
  if (!reason && job) {
    // Newer backends always send it, as null when it is not known.
    if (job.options === undefined) reason = 'The backend on your computer is an older version. Update it to build again.'
    else if (!enginesFor(job, health).some((engine) => engine.available)) {
      reason = `No engine for ${isOnePhoto(job) ? 'one photo' : 'many photos'} is ready on your computer.`
    }
  }
  return { offered: canManage && Boolean(job), possible: state === 'ready' && Boolean(job) && !reason, reason }
}

/** Everything that can be chosen for a build. */
export type Choices = Required<RebuildOptions>

const USUAL: Omit<Choices, 'engine'> = {
  camera_method: 'sift',
  iterations: 30000,
  cutout: false,
  measure: false,
  detail: 'balanced' as Detail,
  photo_angle: 'level',
  device: AUTO,
  engine_options: {},
}

/** What the server takes for everything that is not sent to it. */
function kept(job: AnyJob, health: HealthResponse | null): Partial<Choices> {
  const { options } = job
  // Without a record it would take the first engine for many photos, so the engine is always sent.
  if (!options) return USUAL
  // After a build this is the method that worked, which can differ from the chosen one.
  const method = job.metrics?.camera_method ?? options.camera_method
  return {
    engine: options.engine ?? undefined,
    camera_method: method && findEngine(method, health) ? method : USUAL.camera_method,
    iterations: options.iterations ?? USUAL.iterations,
    cutout: options.cutout ?? USUAL.cutout,
    measure: options.measure ?? USUAL.measure,
    detail: options.detail ?? USUAL.detail,
    photo_angle: options.photo_angle ?? USUAL.photo_angle,
    device: options.device ?? USUAL.device,
    engine_options: options.engine_options ?? USUAL.engine_options,
  }
}

/** It has enough photos to keep some out, and the backend knows how. */
export function canMeasure(job: AnyJob, health: HealthResponse | null): boolean {
  const least = health?.limits?.min_images_to_measure
  return least !== undefined && !isOnePhoto(job) && photoCount(job) >= least
}

/** The settings of the old job, as far as this computer can still do them. */
export function startChoices(job: AnyJob, health: HealthResponse | null): Choices {
  const before = kept(job, health)
  const usable = (engines: EngineOption[] = []) => engines.filter((engine) => engine.available).map(({ id }) => id)
  const engines = usable(enginesFor(job, health))
  const methods = usable(health?.engines?.camera_methods)
  // Jobs without a record of the choices still tell these three.
  const engine = before.engine ?? engineOf(job) ?? ''
  const steps = job.options ? before.iterations : job.metrics?.iterations
  const method = (job.options ? null : job.metrics?.camera_method) ?? before.camera_method ?? ''
  return {
    ...USUAL,
    ...before,
    engine: engines.includes(engine) ? engine : (engines[0] ?? ''),
    camera_method: methods.includes(method) ? method : (methods[0] ?? USUAL.camera_method),
    iterations: QUALITIES.some(({ iterations }) => iterations === steps) ? (steps as number) : USUAL.iterations,
    cutout: Boolean(before.cutout && health?.cutout),
    measure: Boolean(before.measure && canMeasure(job, health)),
    device: before.device ?? USUAL.device,
    engine_options: USUAL.engine_options,
  }
}

/** What the server takes for the settings of this engine: those of the old build, when it was the same one. */
export function engineValues(job: AnyJob, health: HealthResponse | null, engine: string) {
  const before = kept(job, health)
  return valuesFor(settingsOf(findEngine(engine, health)), before.engine === engine ? before.engine_options : undefined)
}

/** What to send: only what differs from what the server takes by itself. */
export function changesOf(job: AnyJob, health: HealthResponse | null, chosen: Choices): RebuildOptions {
  const before = kept(job, health)
  const used: (keyof Choices)[] = isOnePhoto(job)
    ? ['engine', 'detail', 'device', ...(hasAngle(chosen.engine) ? (['photo_angle'] as const) : [])]
    : ['engine', 'camera_method', 'iterations', 'cutout', 'detail', 'device', ...(canMeasure(job, health) ? (['measure'] as const) : [])]
  const changes = Object.fromEntries(used.filter((key) => chosen[key] !== before[key]).map((key) => [key, chosen[key]]))
  const usual = engineValues(job, health, chosen.engine)
  const own = Object.entries(chosen.engine_options).filter(([name, value]) => name in usual && value !== usual[name])
  return own.length ? { ...changes, engine_options: Object.fromEntries(own) } : changes
}

/**
 * Whether the server will use cameras that are already there (backend/app/pipeline/reuse.py):
 * - `this`: those of this job, so both scenes share one coordinate frame
 * - `other`: those of another job with these photos
 * - `maybe`: a stopped or unfinished job does not tell whether it has them
 * - `again`: it has to find them
 */
export type CameraPlan = 'this' | 'other' | 'maybe' | 'again'

export function planCameras(job: AnyJob, jobs: JobSummary[] | null, chosen: Choices, health: HealthResponse | null): CameraPlan {
  const wish = chosen.camera_method
  const free = wish === kept(job, health).camera_method
  const builds = [job, ...sameScenes(job, jobs)]
    .filter((build) => !isOnePhoto(build))
    .sort((a, b) => a.created_at.localeCompare(b.created_at))
    .map((build) => ({
      build,
      done: build.status === 'ready' || build.status === 'training' || Boolean(build.cameras_from),
      method: build.metrics?.camera_method,
      wished: build.options?.camera_method,
    }))
  const known = builds.filter(({ done, method }) => done && method)
  const lender = known.find(({ method }) => method === wish) ?? known.find(({ wished }) => free && wished === wish)
  if (lender) return sharesCameras(lender.build, job) ? 'this' : 'other'
  return builds.some(({ done, method, wished }) => !done && (method ?? wished) === wish) ? 'maybe' : 'again'
}

export interface RebuildProblem {
  text: string
  /** The way on is to choose the photos again. */
  photos: boolean
}

export function rebuildProblem(cause: unknown): RebuildProblem {
  const text = cause instanceof Error ? cause.message : 'Could not build it again.'
  if (!(cause instanceof ApiError)) return { text, photos: false }
  if (cause.status === 409) return { text, photos: true }
  if (cause.status === 404 && text === 'Job not found') {
    return { text: 'This build is no longer on your computer. Add its photos again.', photos: true }
  }
  // An older backend does not know the address.
  if (cause.status === 404 || cause.status === 405) {
    return { text: 'The backend on your computer is an older version. Update it to build again, or add the photos again.', photos: true }
  }
  return { text, photos: false }
}
