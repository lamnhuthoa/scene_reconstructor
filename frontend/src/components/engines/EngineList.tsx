import { CSSProperties, ReactNode } from 'react'
import { BackendState } from '../../hooks/useBackend'
import { engineText } from '../../lib/engines'
import { SETUP_URL } from '../../lib/links'
import { EngineOption } from '../../types'
import { AlertIcon, ComputerIcon } from '../icons'
import { ButtonLink, EngineLicence, EngineName, StateTag, Tag, TextLink, TickRing } from '../ui'
import { EngineGroup } from './list'
import './engines.css'

const GUIDE = 'docs/setup.md'

/** The words of the server. Where they name the setup guide, that is a link. */
function Reason({ text }: { text: string }) {
  const [before, ...after] = text.split(GUIDE)
  if (!after.length) return text
  return (
    <>
      {before}
      <TextLink href={SETUP_URL}>{GUIDE}</TextLink>
      {after.join(GUIDE)}
    </>
  )
}

/** Whether an engine can be used, and what is missing in the words of the server. */
function EngineState({ engine, state }: { engine: EngineOption; state: BackendState }) {
  if (state === 'checking' || state === 'starting') {
    return (
      <StateTag tone="plain" icon={TickRing}>
        Checking
      </StateTag>
    )
  }
  if (state === 'offline') {
    return (
      <StateTag tone="plain" icon={ComputerIcon}>
        Runs on your computer
      </StateTag>
    )
  }
  if (engine.available) return <StateTag tone="good">Ready</StateTag>
  return (
    <>
      <StateTag tone="warn" icon={AlertIcon}>
        Not ready
      </StateTag>
      {engine.reason && (
        <p className="w-full break-words text-meta text-ink-2">
          <Reason text={engine.reason} />
        </p>
      )}
    </>
  )
}

function EngineItem({
  engine,
  group,
  state,
  isNew,
  hasScenes,
}: {
  engine: EngineOption
  group: EngineGroup
  state: BackendState
  isNew: boolean
  hasScenes: boolean
}) {
  const { name, description } = engineText(engine.id, engine)
  const canUse = group.builds && engine.available && state === 'ready'
  const actions: ReactNode[] = []
  if (hasScenes) {
    actions.push(
      <ButtonLink
        key="scenes"
        to={`/jobs?engine=${encodeURIComponent(engine.id)}`}
        variant="word"
        size="sm"
        edge="start"
        className={`mr-auto ${canUse ? 'xl:mx-0' : 'xl:-mr-2 xl:ml-0'}`}
      >
        Show its scenes<span className="sr-only">, {name}</span>
      </ButtonLink>,
    )
  }
  if (canUse) {
    actions.push(
      <ButtonLink key="use" to={`/upload?engine=${encodeURIComponent(engine.id)}`} size="sm">
        Use it<span className="sr-only">, {name}</span>
      </ButtonLink>,
    )
  }
  const looking = state === 'checking' || state === 'starting'
  const wide = state === 'offline' || (!engine.available && !looking)
  const look = `${wide ? 'engine-wide' : ''} ${state === 'offline' ? 'engine-away' : ''}`

  return (
    <li className={`engine border-t px-pad py-3 lg:py-2 ${look}`}>
      <div className="engine-name flex min-w-0 items-center gap-2" title={name}>
        <span className={group.builds ? 'min-w-0' : 'shrink-0'}>
          <EngineName engine={engine} />
        </span>
        {isNew && <Tag className="inked">New</Tag>}
        {/* The settings for the cameras have names of their own, so say which program it is. */}
        {!group.builds && engine.name && engine.name !== name && (
          <span className="min-w-0 truncate text-meta text-ink-2" title={engine.name}>
            {engine.name}
          </span>
        )}
      </div>
      {description && <p className="engine-text text-meta text-ink-2">{description}</p>}
      <EngineLicence engine={engine} className="engine-licence" />
      <div className="engine-state flex min-w-0 flex-col items-start">
        <EngineState engine={engine} state={state} />
      </div>
      {actions.length > 0 && (
        <div className="engine-actions flex items-center justify-end gap-2 max-sm:pt-1">{actions}</div>
      )}
    </li>
  )
}

/** Every engine in three groups. The rows share the height of the region, and scroll when there are many. */
export default function EngineList({
  groups,
  state,
  added,
  used,
}: {
  groups: EngineGroup[]
  state: BackendState
  /** Found when the engines were last checked again. */
  added: string[]
  /** Ids of engines that some scene was built with. */
  used: Set<string>
}) {
  const rows = groups.map(({ engines }) => `auto repeat(${engines.length}, minmax(min-content, 8rem))`).join(' ')
  return (
    <div className="engine-groups" style={{ '--rows': rows } as CSSProperties}>
      {groups.map((group) => (
        <section
          key={group.title}
          aria-label={group.title}
          className="border-t first:border-t-0"
          style={{ '--span': group.engines.length + 1 } as CSSProperties}
        >
          <div className="flex flex-col justify-between gap-x-6 px-pad pb-2 pt-3.5 lg:flex-row lg:items-baseline">
            <h2 className="shrink-0 text-title">{group.title}</h2>
            <p className="min-w-0 text-meta text-ink-2 lg:truncate">{group.text}</p>
          </div>
          <ul style={{ '--span': group.engines.length } as CSSProperties}>
            {group.engines.map((engine) => (
              <EngineItem
                key={engine.id}
                engine={engine}
                group={group}
                state={state}
                isNew={added.includes(engine.id)}
                hasScenes={group.builds && used.has(engine.id)}
              />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}
