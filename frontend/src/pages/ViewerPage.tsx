import { useEffect, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { AnyJob } from '../components/job'
import { usePage } from '../components/shell/page'
import type { SceneStageOptions } from '../components/stage/useSceneStage'
import { Segmented, Work } from '../components/ui'
import { useModel } from '../components/viewer/model'
import ModelDialog from '../components/viewer/ModelDialog'
import ModelStage from '../components/viewer/ModelStage'
import SceneDock from '../components/viewer/SceneDock'
import { NoScene, SceneProblem, SceneWaiting } from '../components/viewer/SceneState'
import { useCurve } from '../components/viewer/useCurve'
import { useResult } from '../components/viewer/useResult'
import ViewerStage, { STAGE_ROWS } from '../components/viewer/ViewerStage'
import { canUseViser, useViser } from '../components/viewer/viser'
import ViserPanel from '../components/viewer/ViserPanel'
import ViserStage, { ViserTools } from '../components/viewer/ViserStage'
import { useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'
import { sceneName } from '../lib/format'
import { getFileUrl } from '../services/api'

type View = 'splats' | 'model' | 'viser'

const canShow = (job: AnyJob) => job.status === 'ready' && Boolean(job.files.gaussian_ply || job.files.mesh_glb)

function fileUrl(job: AnyJob, key: string): string | null {
  const value = job.files[key]
  return typeof value === 'string' ? getFileUrl(value) : null
}

export default function ViewerPage() {
  const { jobId = '' } = useParams<{ jobId: string }>()
  // Another scene starts from the beginning.
  return <Scene key={jobId} jobId={jobId} />
}

function Scene({ jobId }: { jobId: string }) {
  const { state, canManage } = useBackend()
  const { jobs } = useJobs()
  const { result, problem, reload } = useResult(jobId)
  // The list knows the same about it, so a scene from there opens at once.
  const listed = jobs?.find((job) => job.job_id === jobId && canShow(job))
  const job: AnyJob | null = result ?? (problem ? null : (listed ?? null))
  const shown = job !== null && canShow(job)

  usePage({
    title: job ? sceneName(job.original_filename) : 'Scene',
    // Somebody who only has the link to a scene has no list to go back to.
    back: canManage || problem ? { to: '/jobs', label: 'Back to the scenes' } : undefined,
    hint: shown
      ? 'Drag to turn, scroll to move closer. Arrow keys, plus and minus work too.'
      : 'The demo and your own 3D files open in the Viewer.',
  })

  if (shown) return <ReadyScene job={job} reload={reload} />
  if (job) return <NoScene job={job} />
  return problem ? <SceneProblem problem={problem} state={state} onRetry={() => void reload()} /> : <SceneWaiting />
}

/** A scene with the GLB that was made on this page, until the result is loaded again. */
function withModel(job: AnyJob, made: ReturnType<typeof useModel>['made']): AnyJob {
  if (!made) return job
  return {
    ...job,
    files: made.path ? { ...job.files, mesh_glb: made.path } : job.files,
    options: job.options && { ...job.options, detail: made.detail },
  }
}

function ReadyScene({ job: loaded, reload }: { job: AnyJob; reload: () => Promise<void> }) {
  const { canManage } = useBackend()
  const jobId = loaded.job_id
  const model = useModel(jobId)
  const job = withModel(loaded, model.made)
  const splats = fileUrl(job, 'gaussian_ply')
  const mesh = fileUrl(job, 'mesh_glb')
  const name = sceneName(job.original_filename)
  const canMake = canManage && splats !== null

  const [chosen, setChosen] = useState<Exclude<View, 'viser'>>('splats')
  const [choosing, setChoosing] = useState(false)
  // Viser takes a while, so what is on the stage stays there until it answers.
  const [wantViser, setWantViser] = useState(false)
  const [viserRound, setViserRound] = useState(0)
  const viser = useViser(jobId, canUseViser(loaded))
  const live = viser.state === 'live'
  const points = useCurve(fileUrl(loaded, 'loss_curve'))

  const round = model.made?.round ?? 0
  const seen = useRef(round)
  useEffect(() => {
    if (round === seen.current) return
    seen.current = round
    setChosen('model')
    setWantViser(false)
    void reload()
  }, [round, reload])

  const view: View = !splats ? 'model' : wantViser && live ? 'viser' : chosen
  let scene: SceneStageOptions | null = null
  if (view === 'splats' && splats) {
    scene = { url: splats, format: 'ply', manifestUrl: fileUrl(job, 'scene_manifest'), snapshotKey: jobId }
  } else if (view === 'model' && mesh) {
    // Home shows the splats of a scene, and the model only where there is nothing else.
    scene = { url: round ? `${mesh}?v=${round}` : mesh, format: 'glb', snapshotKey: splats ? null : jobId }
  }

  const choice = splats && (
    <Segmented<View>
      label="What to show"
      options={[
        { value: 'splats', label: 'Splat scene' },
        {
          value: 'model',
          label: 'GLB model',
          disabled: !mesh && !canMake,
          title: mesh || canMake ? undefined : 'This scene has no GLB model',
        },
        ...(live ? [{ value: 'viser' as const, label: 'Viser' }] : []),
      ]}
      value={view}
      onChange={(next) => {
        setWantViser(next === 'viser')
        if (next !== 'viser') setChosen(next)
      }}
      className={`w-full shrink-0 ${live ? 'xl:w-80' : 'xl:w-56'}`}
    />
  )

  return (
    <>
      <Work layout="tool" rows={choice ? STAGE_ROWS.underLead : STAGE_ROWS.alone}>
        <ViewerStage
          scene={scene}
          label={name}
          lead={choice}
          tools={view === 'viser' && <ViserTools viser={viser} onReload={() => setViserRound(viserRound + 1)} />}
        >
          {view === 'viser' ? (
            <ViserStage viser={viser} name={name} round={viserRound} />
          ) : (
            <ModelStage jobId={jobId} model={model} onChoose={() => setChoosing(true)} />
          )}
        </ViewerStage>
        <SceneDock
          job={job}
          model={model}
          onMake={canMake ? () => setChoosing(true) : undefined}
          points={points}
          viser={canManage && canUseViser(job) && <ViserPanel viser={viser} shown={view === 'viser'} onShow={setWantViser} />}
        />
      </Work>
      <ModelDialog
        jobId={jobId}
        open={choosing}
        onClose={() => setChoosing(false)}
        exists={mesh !== null}
        detail={job.options?.detail}
      />
    </>
  )
}
