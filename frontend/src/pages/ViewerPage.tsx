import { useCallback, useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { DownloadIcon, UnpluggedIcon } from '../components/icons'
import LossChart from '../components/LossChart'
import ModelPanel from '../components/ModelPanel'
import SceneViewer from '../components/SceneViewer'
import { Button, buttonClass, ButtonLink, Card, Loading, Message, PageHeader } from '../components/ui'
import ViserPanel from '../components/ViserPanel'
import { useBackend } from '../hooks/useBackend'
import { engineText } from '../lib/engines'
import { formatDuration, sceneName } from '../lib/format'
import { ApiError, getDownloadUrl, getFileUrl, getJobResult } from '../services/api'
import { ExportFormat, JobMetrics, JobResult, LossCurve } from '../types'

const DOWNLOADS: { format: ExportFormat; file: string; label: string }[] = [
  { format: 'ply', file: 'gaussian_ply', label: 'Download the scene (PLY)' },
  { format: 'glb', file: 'mesh_glb', label: 'Download the model (GLB)' },
  { format: 'manifest', file: 'scene_manifest', label: 'Viewer settings (JSON)' },
]

/** Trainers that leave a checkpoint viser can open. */
const VISER_TRAINERS = ['3dgrt', '3dgut', '3dgrut']

function fileUrl(result: JobResult, key: string): string | null {
  const value = result.files[key]
  return typeof value === 'string' ? getFileUrl(value) : null
}

function facts(result: JobResult, metrics: JobMetrics | null): [string, string][] {
  const rows: [string, string | null | undefined][] = [
    ['Created', new Date(result.created_at).toLocaleString()],
    ['Photos', metrics?.input_count ? String(metrics.input_count) : null],
    ['Time taken', metrics?.processing_time_s != null ? formatDuration(metrics.processing_time_s) : null],
    ['Training steps', metrics?.iterations?.toLocaleString()],
    ['Made with', metrics && engineText(metrics.pipeline_mode).name],
    ['Photo matching', metrics?.camera_method && engineText(metrics.camera_method).name],
    ['Computed on', metrics?.device],
  ]
  return rows.filter((row): row is [string, string] => Boolean(row[1]))
}

export default function ViewerPage() {
  const { jobId = '' } = useParams<{ jobId: string }>()
  const navigate = useNavigate()
  const { canManage } = useBackend()
  const [result, setResult] = useState<JobResult | null>(null)
  const [error, setError] = useState<{ text: string; missing: boolean } | null>(null)
  const [showModel, setShowModel] = useState(false)
  // Forces the browser to fetch a model that was made again.
  const [revision, setRevision] = useState(0)
  const [curve, setCurve] = useState<LossCurve | null>(null)

  const load = useCallback(async () => {
    setError(null)
    try {
      const data = await getJobResult(jobId)
      if (data.status === 'ready') setResult(data)
      else navigate(`/processing/${jobId}`, { replace: true })
    } catch (cause) {
      setError({
        text: cause instanceof Error ? cause.message : 'Could not load the scene.',
        missing: cause instanceof ApiError && [404, 422].includes(cause.status),
      })
    }
  }, [jobId, navigate])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    const url = result && fileUrl(result, 'loss_curve')
    if (!url) return
    let active = true
    // The chart is an extra, so the page works without it.
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: LossCurve | null) => {
        if (active && Array.isArray(data?.points)) setCurve(data)
      })
      .catch(() => undefined)
    return () => {
      active = false
    }
  }, [result])

  if (error) {
    return (
      <Message
        icon={UnpluggedIcon}
        tone="error"
        title={error.missing ? 'This scene does not exist' : 'The scene could not be loaded'}
        actions={
          error.missing ? (
            <ButtonLink to="/jobs">See all scenes</ButtonLink>
          ) : (
            <Button onClick={() => void load()}>Try again</Button>
          )
        }
      >
        <p>{error.missing ? 'It may have been deleted, or the link is incomplete.' : error.text}</p>
      </Message>
    )
  }

  if (!result) return <Loading label="Loading the scene" />

  const splats = fileUrl(result, 'gaussian_ply')
  const mesh = fileUrl(result, 'mesh_glb')
  const renders = Array.isArray(result.files.renders) ? result.files.renders.map(getFileUrl) : []
  const downloads = DOWNLOADS.filter(({ file }) => result.files[file])

  return (
    <>
      <PageHeader title={sceneName(result.original_filename)}>
        Drag to look around, and scroll or pinch to move closer.
      </PageHeader>

      {splats && mesh && (
        <div role="group" aria-label="What to show" className="mb-4 flex justify-center gap-2">
          {[false, true].map((model) => (
            <button
              key={String(model)}
              type="button"
              aria-pressed={showModel === model}
              onClick={() => setShowModel(model)}
              className="min-h-11 rounded-full border border-line bg-white px-5 text-sm font-medium text-ink-soft transition-colors hover:border-jade aria-pressed:border-jade aria-pressed:bg-jade-tint aria-pressed:text-jade-dark"
            >
              {model ? 'GLB model' : 'Splat scene'}
            </button>
          ))}
        </div>
      )}

      {splats || mesh ? (
        <SceneViewer
          url={splats && !(showModel && mesh) ? splats : `${mesh}?v=${revision}`}
          format={splats && !(showModel && mesh) ? 'ply' : 'glb'}
          manifestUrl={showModel ? null : fileUrl(result, 'scene_manifest')}
          className="h-[68svh] min-h-96"
        />
      ) : (
        <Message icon={UnpluggedIcon} title="This job has no 3D file">
          <p>The file may have been moved or deleted on the server.</p>
        </Message>
      )}

      <div className="mt-6 flex flex-wrap justify-center gap-3">
        {downloads.map(({ format, label }, index) => (
          <a key={format} href={getDownloadUrl(jobId, format)} download className={buttonClass(index === 0 ? 'primary' : 'secondary')}>
            <DownloadIcon />
            {label}
          </a>
        ))}
      </div>

      <div className="mt-10 space-y-6">
        <Card>
          <h2 className="text-center font-semibold">Details</h2>
          <dl className="mt-5 flex flex-wrap justify-center gap-x-10 gap-y-5 text-center text-sm">
            {facts(result, result.metrics).map(([label, value]) => (
              <div key={label}>
                <dt className="text-ink-soft">{label}</dt>
                <dd className="mt-1 font-medium">{value}</dd>
              </div>
            ))}
          </dl>
        </Card>

        {renders.length > 0 && (
          <Card>
            <h2 className="text-center font-semibold">Rendered views</h2>
            <p className="mt-1 text-center text-sm text-ink-soft">The scene seen from the position of each photo.</p>
            <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {renders.map((src, index) => (
                <li key={src}>
                  <a href={src} target="_blank" rel="noopener noreferrer" className="block aspect-video overflow-hidden rounded-lg bg-mist">
                    <img src={src} alt={`Rendered view ${index + 1}`} loading="lazy" className="h-full w-full object-cover" />
                  </a>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {canManage && splats && (
          <ModelPanel
            jobId={jobId}
            exists={mesh !== null}
            onMade={async () => {
              await load()
              setRevision((n) => n + 1)
              setShowModel(true)
            }}
          />
        )}

        {curve && <LossChart curve={curve} />}
        {canManage && splats && VISER_TRAINERS.includes(result.metrics?.pipeline_mode ?? '3dgrut') && <ViserPanel jobId={jobId} />}
      </div>
    </>
  )
}
