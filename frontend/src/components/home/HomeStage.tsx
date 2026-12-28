import { useSnapshot } from '../../lib/snapshots'
import { countOf, sceneName } from '../../lib/format'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import Turntable, { PagodaStage } from '../stage/Turntable'
import { DockedAction, Region } from '../ui'
import './home.css'

const WORDS = 'absolute inset-x-pad top-4'
/** The stage names a scene, not the page. */
const TITLE = <h1 className="sr-only">Home</h1>

/** The newest scene: its saved 3D view, else its first photo as a print. */
export function SceneStage({ job }: { job: JobSummary }) {
  const snapshot = useSnapshot(job.job_id)
  const name = sceneName(job.original_filename)
  // While the 3D view is looked up nothing stands there, so that the photo does not flash.
  const photo = snapshot === null && job.thumbnail ? getFileUrl(job.thumbnail) : null
  const tall = snapshot?.floor && snapshot.width < snapshot.height * 0.8
  return (
    <Region area="stage" aria-labelledby="newest" className={`home-stage relative ${tall ? 'is-tall' : ''}`}>
      {TITLE}
      <Turntable
        picture={snapshot}
        photo={photo}
        room="var(--room)"
        label={snapshot === null && !photo && <p className="text-ink">Open it once to see it here.</p>}
      >
        <div className={`home-name ${WORDS}`}>
          <h2 id="newest" title={name} className="truncate text-name">
            {name}
          </h2>
          <p className="text-ink sm:text-ink-2">
            Newest scene{job.input_count > 0 && `, from ${countOf(job.input_count, 'photo')}`}
          </p>
        </div>
      </Turntable>
      <DockedAction place="stage" to={`/view/${job.job_id}`}>
        Open scene
      </DockedAction>
    </Region>
  )
}

/** The demo scene: for visitors, and as long as there is no scene of one's own. */
export function DemoStage({ text }: { text: string }) {
  return (
    <Region area="stage" aria-label="Demo scene" className="home-stage has-headline relative">
      <PagodaStage room="var(--room)">
        <div className={WORDS}>
          <h1 className="text-display">Turn your photos into 3D</h1>
          <p className="mt-1 max-w-xl sm:text-[1rem] sm:leading-[1.375rem]">{text}</p>
        </div>
      </PagodaStage>
      <DockedAction place="stage" to="/demo">
        Explore the demo scene
      </DockedAction>
    </Region>
  )
}

/** Until it is known what can stand there. */
export function WaitingStage({ label }: { label: string }) {
  return (
    <Region area="stage" aria-label="Newest scene" className="home-stage relative">
      {TITLE}
      <Turntable state="waiting" numbers={false} label={<p className="text-ink">{label}</p>} />
    </Region>
  )
}
