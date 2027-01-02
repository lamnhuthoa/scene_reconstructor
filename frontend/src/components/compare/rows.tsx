import { ReactNode } from 'react'
import { formatBytes, formatDuration } from '../../lib/format'
import { HealthResponse, JobResult, JobSummary } from '../../types'
import { engineOf, findEngine, isOnePhoto, jobFacts, ownFacts, sharesCameras } from '../job'
import { TextLink } from '../ui'
import { Curve } from './sides'

export interface Cell {
  text: string
  /** Instead of the text, for example with a link. */
  node?: ReactNode
  /** There is no value, and the text says why. */
  empty?: boolean
}

export interface Row {
  name: string
  a: Cell
  b: Cell
  differs: boolean
  /** Two amounts of the same kind, drawn as bars. */
  amounts?: [number, number]
}

interface Context {
  health: HealthResponse | null
  /** For the sizes, which only the list has. */
  jobs: JobSummary[] | null
  curves?: Record<string, Curve | null>
}

const none = (text: string): Cell => ({ text, empty: true })
const plain = (text: string | null | undefined, otherwise: Cell): Cell => (text ? { text } : otherwise)

function licence(job: JobResult, health: Context['health']): Cell {
  const engine = findEngine(engineOf(job), health)
  if (!engine?.license) return none('Not known')
  const limits = engine.non_commercial ? ', non-commercial only' : ''
  return {
    text: engine.license + limits,
    node: engine.homepage && (
      <>
        <TextLink href={engine.homepage}>{engine.license}</TextLink>
        {limits}
      </>
    ),
  }
}

function cameras(job: JobResult, other: JobResult, shared: boolean): Cell {
  if (isOnePhoto(job)) return none('None')
  if (shared) return { text: job.cameras_from ? 'Shared, reused' : 'Shared, found here' }
  if (job.status !== 'ready' && !job.cameras_from) return none('Not finished')
  if (job.source_id === null) return none('Not known')
  if (job.cameras_from) return { text: 'Reused from another build' }
  return { text: isOnePhoto(other) || job.source_id !== other.source_id ? 'Found for this scene' : 'Found separately' }
}

/**
 * What the two builds have in common and what not. A row stays when one side has a value, and
 * settings that hardly ever differ are only listed when they do.
 */
export function comparisonRows(a: JobResult, b: JobResult, { health, jobs, curves = {} }: Context): Row[] {
  const sides = [a, b].map((job) => {
    const facts = new Map(jobFacts(job, { health, jobs, own: false }))
    return {
      job,
      own: new Map(ownFacts(job, health)),
      fact: (name: string) => facts.get(name) as string | undefined,
      // A build that runs, failed or was cancelled has no results.
      missing: none(job.status === 'ready' ? 'Not known' : 'Not finished'),
      seconds: job.metrics?.processing_time_s,
      splats: Boolean(job.files?.gaussian_ply),
      bytes: job.status === 'ready' ? jobs?.find(({ job_id }) => job_id === job.job_id)?.ply_bytes : null,
    }
  })
  type One = (typeof sides)[number]
  const shared = sharesCameras(a, b)
  const rows: Row[] = []

  interface Options {
    amount?: (side: One) => number | null | undefined
    /** Only listed when both sides have a value and the values differ. */
    rare?: boolean
    /** Keeps its place while the values load. */
    keep?: boolean
    differs?: boolean
  }
  const add = (name: string, cell: (side: One) => Cell, { amount, rare, keep, differs }: Options = {}) => {
    const [first, second] = sides.map(cell)
    if (first.empty && second.empty && !keep) return
    const changed = differs ?? first.text !== second.text
    if (rare && (!changed || first.empty || second.empty)) return
    const [one, two] = sides.map((side) => amount?.(side))
    rows.push({ name, a: first, b: second, differs: changed, amounts: one && two ? [one, two] : undefined })
  }

  add('Licence', ({ job }) => licence(job, health))
  add('Quality', ({ job, fact }) => (isOnePhoto(job) ? none('No training') : plain(fact('Quality'), none('Not known'))))
  // Settings that only the engines have. Two engines with one of the same name share its row.
  for (const name of new Set(sides.flatMap(({ own }) => [...own.keys()]))) {
    add(name, ({ own }) => plain(own.get(name) as string | undefined, none('No such setting')))
  }
  // Only the same photos give numbers that can be compared, and they are the same with shared cameras.
  const both = [a, b].every((job) => job.metrics?.psnr != null)
  for (const name of ['PSNR', 'SSIM']) {
    add(both && !shared ? `${name}, other photos` : name, ({ job, fact, missing }) =>
      plain(fact(name), job.status === 'ready' ? none('Not measured') : missing),
    )
  }
  // The row about the cameras tells who got them for free, and was faster because of that.
  add('Time taken', ({ seconds, missing }) => (seconds == null ? missing : { text: formatDuration(seconds) }), {
    amount: ({ seconds }) => seconds,
  })
  if (sides.some(({ splats }) => splats)) {
    add(
      'Splat file',
      ({ splats, bytes, missing, job }) =>
        splats || job.status !== 'ready' ? plain(bytes ? formatBytes(bytes) : null, missing) : none('None'),
      { amount: ({ splats, bytes }) => (splats ? bytes : null) },
    )
  } else {
    add('GLB file', ({ bytes, missing }) => plain(bytes ? formatBytes(bytes) : null, missing), { amount: ({ bytes }) => bytes })
  }
  add('Triangles', ({ job, fact, missing }) =>
    job.status !== 'ready' ? missing : job.files?.mesh_glb ? plain(fact('Triangles'), missing) : none('No GLB model'),
  )
  add('Photos', ({ fact }) => plain(fact('Photos'), none('Not known')))
  add('Photo matching', ({ fact }) => plain(fact('Photo matching'), none('Not known')), { rare: true })
  add('Kept', ({ fact }) => plain(fact('Kept'), none('Not known')), { rare: true })
  add('Camera angle', ({ fact }) => plain(fact('Camera angle'), none('Not known')), { rare: true })
  add('Cameras', ({ job }) => cameras(job, job === a ? b : a, shared), { differs: isOnePhoto(a) !== isOnePhoto(b) })
  if (a.files?.loss_curve && b.files?.loss_curve) {
    add(
      // Every engine has its own way to measure it.
      engineOf(a) === engineOf(b) ? 'Training error' : 'Training error, own scale',
      ({ job }) => {
        const curve = curves[job.job_id]
        return curve ? { text: curve[curve.length - 1].loss.toFixed(4) } : none(curve === null ? 'Not known' : 'Loading')
      },
      { keep: true },
    )
  }
  return rows
}
