import { BackendState } from '../../hooks/useBackend'
import { KeyIcon, UnpluggedIcon } from '../icons'
import ServerNotice from '../ServerNotice'
import { Panel, Work } from '../ui'

/** For the page of a job on a computer that cannot be asked. The way in comes first, because nothing else is known. */
export function JobElsewhere({ thing, state }: { thing: 'build' | 'scene'; state: Exclude<BackendState, 'ready'> }) {
  const offline = state === 'offline'
  const Icon = offline ? UnpluggedIcon : KeyIcon
  return (
    <Work layout="whole">
      <Panel area="main" label="Your computer">
        <div className="flex min-h-[var(--tool)] items-center gap-3 border-b px-pad py-2">
          <Icon className="h-5 w-5 text-ink-2" />
          <p className="min-w-0 flex-1">
            {offline
              ? `This ${thing} is on the computer that built it. It opens here when that computer is connected.`
              : `This ${thing} opens here as soon as the server lets you in.`}
          </p>
        </div>
        <ServerNotice state={state} />
      </Panel>
    </Work>
  )
}
