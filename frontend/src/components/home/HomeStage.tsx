import { useSnapshot } from '../../lib/snapshots'
import { countOf, sceneName } from '../../lib/format'
import { getFileUrl } from '../../services/api'
import { JobSummary } from '../../types'
import Turntable, { PagodaStage } from '../stage/Turntable'
import { DockedAction, Region } from '../ui'
import './home.css'

/** The stage lies under the words too, so it is the region that has the floor and not the turntable. */
const STAGE = 'home-stage bg-floor'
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
    <Region area="stage" aria-labelledby="newest" className={`${STAGE} ${tall ? 'is-tall' : ''}`}>
      {TITLE}
      <div className="home-words">
        <h2 id="newest" title={name} className="truncate text-name">
          {name}
        </h2>
        <p className="text-ink sm:text-ink-2">
          Newest scene{job.input_count > 0 && `, from ${countOf(job.input_count, 'photo')}`}
        </p>
      </div>
      <Turntable
        picture={snapshot}
        photo={photo}
        room="var(--room)"
        label={snapshot === null && !photo && <p className="text-ink">Open it once to see it here.</p>}
        className="!bg-none"
      />
      <DockedAction place="stage" to={`/view/${job.job_id}`}>
        Open scene
      </DockedAction>
    </Region>
  )
}

/** The demo scene: for visitors, and as long as there is no scene of one's own. */
export function DemoStage({ text }: { text: string }) {
  return (
    <Region area="stage" aria-label="Demo scene" className={`${STAGE} has-headline`}>
      <div className="home-words">
        <h1 className="text-display">Turn your photos into 3D</h1>
        <p className="mt-1 max-w-xl sm:text-[1rem] sm:leading-[1.375rem]">{text}</p>
      </div>
      <PagodaStage room="var(--room)" className="!bg-none" />
      <DockedAction place="stage" to="/demo">
        Explore the demo scene
      </DockedAction>
    </Region>
  )
}

/** Until it is known what can stand there. */
export function WaitingStage({ label }: { label: string }) {
  return (
    <Region area="stage" aria-label="Newest scene" className={STAGE}>
      {TITLE}
      <Turntable state="waiting" numbers={false} label={<p className="text-ink">{label}</p>} className="!bg-none" />
    </Region>
  )
}
