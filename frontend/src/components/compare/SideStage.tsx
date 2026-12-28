import { ReactNode, useLayoutEffect, useRef } from 'react'
import { useBackend } from '../../hooks/useBackend'
import { useJobs } from '../../hooks/useJobs'
import { sceneName } from '../../lib/format'
import { isActive, stepText } from '../../lib/status'
import { getFileUrl } from '../../services/api'
import { AlertIcon, ClockIcon, StopIcon } from '../icons'
import { AnyJob, BuildAgain, buildLabel, isOnePhoto, photoCount, useRebuildable } from '../job'
import type { CameraLink } from '../stage/cameraLink'
import StageView from '../stage/StageView'
import Turntable from '../stage/Turntable'
import { SceneStage, useSceneStage } from '../stage/useSceneStage'
import { BuildSign, Button, ButtonLink } from '../ui'
import Message from './Message'
import { Drawn, drawnOf, Kind, Side } from './sides'

type Report = (id: string, stage: SceneStage | null) => void

/** One scene that can be turned. It tells the page about itself whenever its tools would look different. */
function LiveStage({ id, drawn, label, link, keepsPicture, report }: {
  id: string
  drawn: Drawn
  label: string
  link: CameraLink
  /** This is how the scene looks everywhere else, so its picture is worth keeping. */
  keepsPicture: boolean
  report: Report
}) {
  const stage = useSceneStage({ ...drawn, link, snapshotKey: keepsPicture ? id : null })
  const { phase, turning, up, box, ring, backdrop, fullscreen } = stage
  const news = [id, phase, turning, up, box, ring, backdrop, fullscreen].join()
  const told = useRef('')

  useLayoutEffect(() => {
    if (told.current === news) return
    told.current = news
    report(id, stage)
  })
  useLayoutEffect(
    () => () => {
      told.current = ''
      report(id, null)
    },
    [id, report],
  )

  return <StageView stage={stage} label={label} className="flex-1" />
}

/** Nothing else was made from the photos of the only scene. */
function NoPartner({ job, choose }: { job: AnyJob; choose: ReactNode }) {
  const { reason } = useRebuildable(job)
  return (
    <Message
      title="There is no second scene yet"
      actions={
        <>
          <BuildAgain job={job} pickEngine />
          {choose}
        </>
      }
    >
      <p>Build the same photos with another engine, or choose a scene of other photos.</p>
      {reason && <p className="mt-1 text-meta">{reason}</p>}
    </Message>
  )
}

/** What stands on one side: the scene, or why there is none. Fills the region around it. */
export default function SideStage({
  side,
  kind,
  link,
  report,
  onChoose,
  alone,
}: {
  side: Side
  kind: Kind
  link: CameraLink
  report: Report
  /** Opens the list of scenes. Missing for people who may not see it. */
  onChoose?: () => void
  /** For an empty side: the other scene, when nothing else was made from its photos. */
  alone?: AnyJob | null
}) {
  const { health } = useBackend()
  const { jobs } = useJobs()
  const { id, letter, result, problem, retry } = side
  const choose = onChoose && <Button onClick={onChoose}>{result || problem ? 'Choose another scene' : 'Choose a scene'}</Button>

  if (!id && alone) return <NoPartner job={alone} choose={choose} />

  if (!id) {
    return onChoose ? (
      <Message title={`Scene ${letter}`} actions={choose}>
        <p>Any finished scene can stand here.</p>
      </Message>
    ) : (
      <Message title="There is no second scene">
        <p>This address names only one scene.</p>
      </Message>
    )
  }

  if (problem) {
    return (
      <Message
        alert
        icon={AlertIcon}
        iconClass="text-bad"
        title={problem.missing ? 'This scene does not exist' : 'The scene could not be loaded'}
        actions={
          <>
            {!problem.missing && <Button onClick={retry}>Try again</Button>}
            {choose}
          </>
        }
      >
        <p>{problem.missing ? 'It may have been deleted, or the link is incomplete.' : problem.text}</p>
      </Message>
    )
  }

  if (!result) {
    return (
      <Turntable
        state="waiting"
        numbers={false}
        room="44cqh 14cqw 46px"
        className="flex-1"
        label={<p role="status">Loading the scene</p>}
      />
    )
  }

  const { status } = result
  const drawn = drawnOf(result, kind)
  if (drawn) {
    const label = [`Scene ${letter}`, sceneName(result.original_filename), buildLabel(result, health)].filter(Boolean).join(', ')
    const main = kind === 'splats' || !result.files.gaussian_ply
    return <LiveStage id={id} drawn={drawn} label={label} link={link} keepsPicture={main} report={report} />
  }

  const thumbnail = jobs?.find(({ job_id }) => job_id === id)?.thumbnail
  const picture = { photo: thumbnail ? getFileUrl(thumbnail) : null, marks: photoCount(result) || undefined }

  if (isActive(status)) {
    return (
      <Message
        {...picture}
        state={status === 'uploaded' ? 'still' : 'running'}
        title="Not finished yet"
        actions={
          <>
            <ButtonLink to={`/processing/${encodeURIComponent(id)}`}>Open the build</ButtonLink>
            {choose}
          </>
        }
      >
        <p className="flex items-center justify-center gap-1.5">
          {status === 'uploaded' ? <ClockIcon className="h-4 w-4" /> : <BuildSign className="h-4 w-4" />}
          {status === 'uploaded' ? 'It waits its turn.' : `${stepText(status, isOnePhoto(result))}.`} It appears here when it is ready.
        </p>
      </Message>
    )
  }

  const failed = status === 'failed'
  return (
    <Message
      {...picture}
      state="stopped"
      icon={status === 'cancelled' ? StopIcon : AlertIcon}
      iconClass={failed ? 'text-bad' : undefined}
      title={failed ? 'This build failed' : status === 'cancelled' ? 'This build was cancelled' : 'This scene has no 3D file'}
      actions={
        <>
          {status !== 'ready' && <BuildAgain job={result} />}
          {choose}
        </>
      }
    >
      {/* The whole text is on the page of the build. */}
      <p className="line-clamp-2">
        {failed
          ? (result.error ?? 'Nothing was made that can be compared.')
          : status === 'cancelled'
            ? 'It was stopped before there was anything to see.'
            : 'The file may have been moved or deleted on the server.'}
      </p>
    </Message>
  )
}
