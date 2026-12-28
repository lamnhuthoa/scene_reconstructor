import { computedOn } from '../../lib/devices'
import { formatDate, sceneName } from '../../lib/format'
import { STATUS_WORDS } from '../../lib/status'
import { JobPicture } from '../job'
import { Button, ButtonLink, FactRows, Panel, Tag } from '../ui'
import TrainingCurve from './TrainingCurve'
import { Curve, Side } from './sides'

/** Under each stage: which scene it is, and what can be done with this side. */
export default function SidePanel({
  side,
  area,
  curve,
  onChoose,
}: {
  side: Side
  area?: string
  curve?: { points: Curve; steps: number; top: number }
  onChoose?: () => void
}) {
  const { id, letter, result, problem } = side
  const name = result ? sceneName(result.original_filename) : problem ? 'No scene' : 'Loading'
  const ready = result?.status === 'ready'
  return (
    <Panel
      area={area}
      title={
        <span className="flex items-center gap-2">
          {/* In the narrow panels of a small window the name needs the room, and the stage has the letter too. */}
          <Tag className="lg:max-xl:hidden">{letter}</Tag>
          <span title={result ? name : undefined} className="min-w-0 truncate">
            {name}
          </span>
        </span>
      }
    >
      {result && (
        <FactRows
          // Half a phone is too narrow for a name and a value beside each other.
          className="max-sm:[&>div]:flex-col max-sm:[&>div]:items-start max-sm:[&>div]:gap-0 max-sm:[&_dd]:text-left"
          rows={[
            !ready && ['State', STATUS_WORDS[result.status]],
            [ready ? 'Built' : 'Started', formatDate(result.created_at)],
            ready && ['Computed on', computedOn(result.metrics)],
          ]}
        />
      )}
      {result && (
        // Takes the room that the table beside it leaves, and nothing when that is too little.
        <div className="min-h-0 flex-1 px-pad [container-type:size] max-lg:hidden">
          <div className="hidden h-full pb-3 pt-0.5 [@container(min-height:84px)]:block">
            {curve ? <TrainingCurve {...curve} /> : <JobPicture job={result} size="fill" alt="First photo" />}
          </div>
        </div>
      )}
      <div className="mt-auto flex flex-col gap-2 px-pad pb-4 pt-0.5 sm:max-lg:flex-row-reverse xl:flex-row-reverse short:pb-3 [&>*]:flex-1 [&>*]:px-2">
        {onChoose && <Button onClick={onChoose}>Choose another</Button>}
        {result && id && (
          <ButtonLink to={`/${ready ? 'view' : 'processing'}/${encodeURIComponent(id)}`}>{ready ? 'Open scene' : 'Open the build'}</ButtonLink>
        )}
      </div>
    </Panel>
  )
}
