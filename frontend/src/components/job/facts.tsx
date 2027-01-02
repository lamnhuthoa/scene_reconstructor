import { useMemo } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { DETAILS } from '../../lib/detail'
import { changedTexts, settingsOf, valueText } from '../../lib/engineOptions'
import { engineText, ONE_PHOTO_ENGINES } from '../../lib/engines'
import { computedOn } from '../../lib/devices'
import { countOf, formatBytes, formatDate, formatDateShort, formatDuration, formatElapsed } from '../../lib/format'
import { isActive, isRunning, jobPath } from '../../lib/status'
import { EngineOption, HealthResponse, JobResult, JobSummary } from '../../types'
import { Fact, Tag, TextLink } from '../ui'
import { ANGLES, hasAngle, KEEPS, qualityName, TRIANGLES } from '../../lib/choices'

/** A job from the list or from its own page. Everything here takes both, also from an older backend. */
export type AnyJob = JobSummary | JobResult

type Health = HealthResponse | null | undefined

export function findEngine(id: string | null | undefined, health: Health): EngineOption | undefined {
  const { trainers = [], object_engines = [], camera_methods = [] } = health?.engines ?? {}
  return [...trainers, ...object_engines, ...camera_methods].find((engine) => engine.id === id)
}

/** Its name, also when it is not on this computer any more. */
export function engineName(id: string, health: Health): string {
  return engineText(id, findEngine(id, health)).name
}

/** The owner of the computer added it. */
export function engineIsYours(id: string | null | undefined, health: Health): boolean {
  return findEngine(id, health)?.custom ?? false
}

export function engineOf(job: AnyJob): string | null {
  return job.metrics?.pipeline_mode || job.options?.engine || null
}

/** 0 when it is not known. */
export function photoCount(job: AnyJob): number {
  return ('input_count' in job ? job.input_count : job.metrics?.input_count) || 0
}

/** A model from one photo. It has no steps, no cameras and no photo matching. */
export function isOnePhoto(job: AnyJob): boolean {
  // The server also says `false` for models from before it kept this.
  if (job.options?.one_photo) return true
  return ONE_PHOTO_ENGINES.includes(engineOf(job) ?? '') || photoCount(job) === 1
}

/** Other jobs with the same photos: ready ones first, then the newest first. */
export function sameScenes(job: AnyJob, jobs: JobSummary[] | null | undefined): JobSummary[] {
  if (!job.source_id) return []
  return (jobs ?? [])
    .filter((other) => other.job_id !== job.job_id && other.source_id === job.source_id)
    .sort(
      (a, b) =>
        Number(b.status === 'ready') - Number(a.status === 'ready') || b.created_at.localeCompare(a.created_at),
    )
}

const frameOf = (job: AnyJob) => job.cameras_from ?? job.job_id

/** Both scenes stand in one coordinate frame, so one camera shows the same view in both. */
export function sharesCameras(a: AnyJob, b: AnyJob): boolean {
  return !isOnePhoto(a) && !isOnePhoto(b) && frameOf(a) === frameOf(b)
}

type Id = string | Pick<JobSummary, 'job_id'>
const idOf = (job: Id) => encodeURIComponent(typeof job === 'string' ? job : job.job_id)

export function compareLink(a: Id, b: Id): string {
  return `/compare?a=${idOf(a)}&b=${idOf(b)}`
}

/** What was chosen for the settings that only this engine has, with their names when the engine still has them. */
export function ownFacts(job: AnyJob, health: Health): Fact[] {
  const settings = settingsOf(findEngine(engineOf(job), health))
  return Object.entries(job.options?.engine_options ?? {}).map(([name, value]) => [
    settings.find((setting) => setting.name === name)?.label ?? name,
    valueText(value),
  ])
}

/**
 * Tells scenes of the same photos apart, which all have the same name: "Lab splats, High quality",
 * and for one photo "TripoSR, Balanced". Settings that only the engine has are told when they are not the usual ones.
 */
export function buildLabel(job: AnyJob, health: Health): string {
  const engine = engineOf(job)
  const second = isOnePhoto(job)
    ? DETAILS.find(({ id }) => id === job.options?.detail)?.name
    : qualityName(job.metrics?.iterations ?? job.options?.iterations)
  const own = changedTexts(settingsOf(findEngine(engine, health)), job.options?.engine_options ?? {})
  return [engine && engineName(engine, health), second, ...own.slice(0, 2)].filter(Boolean).join(', ')
}

/** One line for a tile: "67 photos, Lab splats, 22 min 2 s". */
export function jobLine(job: AnyJob, health: Health): string {
  const engine = engineOf(job)
  const photos = photoCount(job)
  const seconds = job.metrics?.processing_time_s
  return [
    photos > 0 && countOf(photos, 'photo'),
    engine && engineName(engine, health),
    isRunning(job.status) ? `started ${formatElapsed(job.created_at)} ago` : seconds != null && formatDuration(seconds),
  ]
    .filter(Boolean)
    .join(', ')
}

function photosFact(job: AnyJob): string | null {
  const all = photoCount(job)
  if (!all) return null
  const placed = job.metrics?.registered_views
  if (isOnePhoto(job) || job.status !== 'ready' || placed == null) return all.toLocaleString('en-GB')
  return placed >= all ? `${all}, all placed` : `${placed} of ${all} placed`
}

function stepsFact(job: AnyJob): string | null {
  const steps = job.metrics?.iterations ?? job.options?.iterations
  if (!steps) return null
  return [qualityName(steps), `${steps.toLocaleString('en-GB')} steps`].filter(Boolean).join(', ')
}

function trianglesFact(job: AnyJob): string | null {
  // The model is an extra of a scene and can be missing.
  if (job.status === 'ready' && Object.keys(job.files).length > 0 && !job.files.mesh_glb) return null
  const most = job.options?.detail && TRIANGLES[job.options.detail]
  return most ? `Up to ${most}` : null
}

/** Decibels, which grow as a scene comes closer to the photos. */
export const psnrText = (psnr: number) => `${psnr.toFixed(2)} dB`

export interface FactContext {
  health?: Health
  /** The list from useJobs, for the size and for the scene whose cameras were used again. */
  jobs?: JobSummary[] | null
  /** Only engine, quality, photos, time taken, size and date. */
  short?: boolean
  /** Without the settings that only its engine has. */
  own?: boolean
}

/** What is known about a job, as rows for FactRows. What is not known is left out. */
export function jobFacts(job: AnyJob, { health, jobs, short = false, own = true }: FactContext = {}): Fact[] {
  const id = engineOf(job)
  const engine = findEngine(id, health)
  const onePhoto = isOnePhoto(job)
  const ready = job.status === 'ready'
  const listed = jobs?.find((other) => other.job_id === job.job_id)
  const bytes = 'ply_bytes' in job ? job.ply_bytes : listed?.ply_bytes
  const matching = job.metrics?.camera_method ?? job.options?.camera_method
  const cutout = job.options?.cutout
  const seconds = job.metrics?.processing_time_s
  const lender = jobs?.find((other) => other.job_id === job.cameras_from)
  const lenderEngine = lender && engineOf(lender)

  const rows: (Fact | false | '' | null | undefined)[] = [
    id && [
      'Engine',
      engine?.custom ? (
        <span className="inline-flex flex-wrap items-center justify-end gap-x-2">
          {engineName(id, health)}
          <Tag>Yours</Tag>
        </span>
      ) : (
        engineName(id, health)
      ),
    ],
    !short &&
      engine?.license && [
        'Licence',
        engine.homepage ? (
          <TextLink href={engine.homepage} title={`Project page of ${engineName(engine.id, health)}`}>
            {engine.license}
          </TextLink>
        ) : (
          engine.license
        ),
      ],
    !short && engine?.non_commercial && ['Use', 'Non-commercial only'],
    !onePhoto && ['Quality', stepsFact(job)],
    ...(short || !own ? [] : ownFacts(job, health)),
    ['Photos', photosFact(job)],
    !onePhoto && job.metrics?.psnr != null && ['PSNR', psnrText(job.metrics.psnr)],
    !onePhoto && job.metrics?.ssim != null && ['SSIM', job.metrics.ssim.toFixed(3)],
    !short && !onePhoto && matching && ['Photo matching', engineName(matching, health)],
    !short && !onePhoto && cutout != null && ['Kept', KEEPS.find((keep) => keep.cutout === cutout)?.name],
    !short && onePhoto && hasAngle(id) && ['Camera angle', ANGLES.find((angle) => angle.id === job.options?.photo_angle)?.name],
    !short && ['Triangles', trianglesFact(job)],
    !short &&
      job.cameras_from && [
        'Cameras from',
        lender ? (
          <TextLink to={jobPath(lender)}>
            {[lenderEngine && engineName(lenderEngine, health), formatDateShort(lender.created_at)].filter(Boolean).join(', ')}
          </TextLink>
        ) : (
          'An earlier build'
        ),
      ],
    ['Time taken', seconds != null && formatDuration(seconds)],
    ['Size', bytes ? formatBytes(bytes) : null],
    [ready ? 'Built' : isActive(job.status) && !isRunning(job.status) ? 'Added' : 'Started', formatDate(job.created_at)],
    // Before a job is done the server only knows a default.
    !short && ready && ['Computed on', computedOn(job.metrics)],
  ]
  return rows.filter((row): row is Fact => Array.isArray(row) && Boolean(row[1]))
}

/** `<FactRows rows={useJobFacts(job)} />` */
export function useJobFacts(job: AnyJob, { short }: Pick<FactContext, 'short'> = {}): Fact[] {
  const { health } = useBackend()
  const { jobs } = useJobs()
  return useMemo(() => jobFacts(job, { health, jobs, short }), [job, health, jobs, short])
}
