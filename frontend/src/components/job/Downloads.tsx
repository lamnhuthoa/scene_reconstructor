import { useJobs } from '../../hooks/useJobs'
import { formatBytes } from '../../lib/format'
import { getDownloadUrl } from '../../services/api'
import { ExportFormat, JobSummary } from '../../types'
import { DownloadIcon } from '../icons'
import { AnyJob, isOnePhoto } from './facts'

interface Download {
  format: ExportFormat
  name: string
  /** What it is for. */
  use: string
  kind: 'GLB' | 'PLY' | 'JSON'
  bytes: number | null
}

const SPLATS = { format: 'ply', file: 'gaussian_ply', name: 'Splat scene', use: 'For viewers and editors of Gaussian splats', kind: 'PLY' } as const
const MODEL = { format: 'glb', file: 'mesh_glb', name: 'GLB model', use: 'For Blender, Three.js and 3D printing programs', kind: 'GLB' } as const
const SETTINGS = { format: 'manifest', file: 'scene_manifest', name: 'Viewer settings', use: 'The first view, and which way is up', kind: 'JSON' } as const

/** The files of a finished job, the most useful one first. Empty when there are none. */
export function downloadsOf(job: AnyJob, jobs?: JobSummary[] | null): Download[] {
  if (job.status !== 'ready') return []
  const bytes = 'ply_bytes' in job ? job.ply_bytes : jobs?.find(({ job_id }) => job_id === job.job_id)?.ply_bytes
  // The server tells the size of one file: the scene, or the model when there is no scene.
  const main = job.files.gaussian_ply ? 'ply' : 'glb'
  const order = isOnePhoto(job) ? [MODEL, SPLATS, SETTINGS] : [SPLATS, MODEL, SETTINGS]
  return order
    .filter(({ file }) => job.files[file])
    .map(({ format, name, use, kind }) => ({ format, name, use, kind, bytes: (format === main && bytes) || null }))
}

/** One row for each file, reaching the edges of the panel around it. */
export function Downloads({ job, compact = false, className = '' }: { job: AnyJob; compact?: boolean; className?: string }) {
  const { jobs } = useJobs()
  const files = downloadsOf(job, jobs)
  if (files.length === 0) return null
  return (
    <ul className={className}>
      {files.map(({ format, name, use, kind, bytes }) => (
        <li key={format} className="border-t first:border-t-0">
          <a
            href={getDownloadUrl(job.job_id, format)}
            download
            className={`flex items-center gap-3 px-pad py-2 transition-colors hover:bg-tint focus-visible:-outline-offset-4 ${
              compact ? 'min-h-11' : 'min-h-14'
            }`}
          >
            <DownloadIcon className="h-5 w-5 shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-semibold">{name}</span>
                <span className="text-meta text-ink-2">
                  {kind}
                  {bytes && `, ${formatBytes(bytes)}`}
                </span>
              </span>
              {!compact && <span className="block text-meta text-ink-2">{use}</span>}
            </span>
          </a>
        </li>
      ))}
    </ul>
  )
}
