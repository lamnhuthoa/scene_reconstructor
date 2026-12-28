import { JobStatus, JobSummary } from '../types'

/** The same words everywhere in the app. */
export const STATUS_WORDS: Record<JobStatus, string> = {
  uploaded: 'Waiting',
  posing: 'Finding cameras',
  training: 'Building',
  ready: 'Ready',
  cancelled: 'Cancelled',
  failed: 'Failed',
}

export type StepState = 'done' | 'now' | 'next'

export interface BuildStep {
  name: string
  state: StepState
}

const STEPS: { status: JobStatus; name: string }[] = [
  { status: 'uploaded', name: 'Prepare photos' },
  { status: 'posing', name: 'Find cameras' },
  { status: 'training', name: 'Build in 3D' },
]

/** Uploaded, posing or training: the job is not finished. */
export function isActive(status: JobStatus): boolean {
  return status === 'uploaded' || isRunning(status)
}

/** The computer works on it right now. */
export function isRunning(status: JobStatus): boolean {
  return status === 'posing' || status === 'training'
}

/** The steps of a build. One photo has no camera step, so that status belongs to the first one. */
export function buildSteps(status: JobStatus, onePhoto = false): BuildStep[] {
  const steps = onePhoto ? STEPS.filter((step) => step.status !== 'posing') : STEPS
  const shown = onePhoto && status === 'posing' ? 'uploaded' : status
  const current = steps.findIndex((step) => step.status === shown)
  return steps.map(({ name }, index) => ({
    name,
    state: status === 'ready' || index < current ? 'done' : index === current ? 'now' : 'next',
  }))
}

/** "Step 3 of 3, build in 3D", or null when nothing runs. */
export function stepText(status: JobStatus, onePhoto = false): string | null {
  const steps = buildSteps(status, onePhoto)
  const index = steps.findIndex((step) => step.state === 'now')
  if (index < 0) return null
  const { name } = steps[index]
  return `Step ${index + 1} of ${steps.length}, ${name.charAt(0).toLowerCase()}${name.slice(1)}`
}

/** Unfinished jobs: the running one leads, then the others in the order they were added. */
export function activeJobs(jobs: JobSummary[]): JobSummary[] {
  return jobs
    .filter((job) => isActive(job.status))
    .sort(
      (a, b) =>
        Number(isRunning(b.status)) - Number(isRunning(a.status)) || a.created_at.localeCompare(b.created_at),
    )
}

/** Where a job opens: its scene when there is one, else its progress. */
export function jobPath(job: Pick<JobSummary, 'job_id' | 'has_artifact'>): string {
  return `/${job.has_artifact ? 'view' : 'processing'}/${job.job_id}`
}
