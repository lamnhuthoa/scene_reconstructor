import { Link } from 'react-router-dom'
import { useBackend } from '../../hooks/useBackend'
import { engineText } from '../../lib/engines'
import { countOf } from '../../lib/format'
import { EngineOption } from '../../types'
import { EnginesIcon, IconType, ModelFileIcon, PhotosIcon, PlusIcon } from '../icons'
import { ButtonLink, EngineName, Panel, StateTag, TextLink } from '../ui'

const LINK =
  'flex h-full min-h-12 items-center gap-3 bg-panel px-pad transition-colors hover:bg-tint focus-visible:-outline-offset-4 lg:min-h-10 short:min-h-[34px]'

const unread = (count: number) => `${countOf(count, 'engine')} could not be read`

interface Entry {
  engine: EngineOption
  kind: string
  to: string
}

/** Own engines first, also those that are not ready. Of the built-in ones only those that work. */
function useEntries(): { shown: Entry[]; all: number } {
  const { health } = useBackend()
  const { trainers = [], object_engines = [], camera_methods = [] } = health?.engines ?? {}
  const entry = (engine: EngineOption, kind: string, mode: string): Entry => ({
    engine,
    kind,
    to: engine.available ? `/upload?${mode}engine=${encodeURIComponent(engine.id)}` : '/engines',
  })
  const builders = [
    ...trainers.map((engine) => entry(engine, 'Many photos', '')),
    ...object_engines.map((engine) => entry(engine, 'One photo', 'mode=one&')),
  ]
  const own = builders.filter(({ engine }) => engine.custom)
  const others = builders.filter(({ engine }) => !engine.custom && engine.available)
  return { shown: own.length ? [...own, ...others] : [], all: builders.length + camera_methods.length }
}

/** With own engines, a list to start from. Without, how to bring one. */
export default function EnginesPanel() {
  const { health } = useBackend()
  const { shown, all } = useEntries()
  const problems = health?.engine_problems?.length ?? 0
  if (!shown.length) return <OwnEngine problems={problems} />
  return (
    <Panel
      title="Engines"
      area="end"
      action={
        <TextLink to="/engines" alone>
          All {all} engines
        </TextLink>
      }
    >
      <ul className="grid flex-1 auto-rows-fr grid-cols-1 gap-px border-t bg-line sm:max-lg:grid-cols-2">
        {shown.slice(0, problems ? 2 : 3).map(({ engine, kind, to }) => (
          <li key={engine.id}>
            <Link to={to} title={`Build with ${engineText(engine.id, engine).name}`} className={LINK}>
              <span className="min-w-0 flex-1">
                <EngineName engine={engine} />
              </span>
              {engine.available ? (
                <span className="shrink-0 text-meta text-ink-2">{kind}</span>
              ) : (
                <StateTag tone="warn">Not ready</StateTag>
              )}
            </Link>
          </li>
        ))}
        {problems > 0 && (
          <li>
            <Link to="/engines" className={LINK}>
              <span className="min-w-0 flex-1">{unread(problems)}</span>
              <StateTag tone="warn">See why</StateTag>
            </Link>
          </li>
        )}
        <li>
          <Link to="/engines/new" className={LINK}>
            <span className="min-w-0 flex-1 truncate font-[640] text-key">Describe an engine</span>
            <PlusIcon className="-mr-0.5 h-5 w-5 text-key" />
          </Link>
        </li>
      </ul>
    </Panel>
  )
}

/** Beside another panel there is no room for it yet. */
const NARROW = 'sm:max-md:hidden'

const WAY: { icon: IconType; label: string }[] = [
  { icon: PhotosIcon, label: 'Your photos' },
  { icon: EnginesIcon, label: 'Your program' },
  { icon: ModelFileIcon, label: 'PLY or GLB' },
]

/** Bringing an own engine is a main feature, so everybody sees it on the first page. */
export function OwnEngine({ problems = 0, half }: { problems?: number; half?: boolean }) {
  return (
    <Panel
      title="Use your own engine"
      area="end"
      half={half}
      action={
        <TextLink to="/engines" alone className={half ? NARROW : ''}>
          All engines
        </TextLink>
      }
    >
      <div className="flex flex-1 flex-col gap-3 px-pad pb-5 pt-1 short:pb-4">
        <p className="text-ink-2">
          Any program that turns photos into a PLY or GLB can run here. One small file describes it.
        </p>
        {problems > 0 ? (
          <ButtonLink to="/engines" variant="word" edge="start" className="self-start">
            {unread(problems)}
          </ButtonLink>
        ) : (
          <ol
            aria-hidden="true"
            className="is-extra flex min-h-0 flex-1 items-center gap-2 text-meta text-ink-2 max-md:hidden [@media(min-width:1024px)_and_(max-height:779px)]:hidden"
          >
            {WAY.map(({ icon: Icon, label }) => (
              <li
                key={label}
                className="corner flex h-full max-h-20 min-h-14 flex-1 flex-col items-center justify-center gap-1 bg-well lg:min-h-0"
              >
                <Icon className="h-5 w-5" />
                {label}
              </li>
            ))}
          </ol>
        )}
        <ButtonLink to="/engines/new" className={`mt-auto ${half ? '' : 'sm:max-lg:self-start'}`}>
          Describe an engine
        </ButtonLink>
      </div>
    </Panel>
  )
}
