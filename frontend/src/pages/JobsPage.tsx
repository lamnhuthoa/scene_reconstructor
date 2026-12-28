import { useRef, useState } from 'react'
import { AlertIcon } from '../components/icons'
import { compareLink, JobPicture, photoCount } from '../components/job'
import { TipsDock } from '../components/create/Tips'
import { ExampleColumn, NextPhotos, StartColumn } from '../components/scenes/Beside'
import FailedSheet from '../components/scenes/FailedSheet'
import FreePlace from '../components/scenes/FreePlace'
import { useColumns, useRows } from '../components/scenes/hooks'
import Inspector from '../components/scenes/Inspector'
import { filterJobs, Group, readFilters, shownOf } from '../components/scenes/library'
import LibraryBar from '../components/scenes/LibraryBar'
import LibraryNote from '../components/scenes/LibraryNote'
import NoMatch from '../components/scenes/NoMatch'
import SceneGrid, { GridLoading } from '../components/scenes/SceneGrid'
import { useChosen, useFilters } from '../components/scenes/state'
import Versions from '../components/scenes/Versions'
import ServerNotice from '../components/ServerNotice'
import { usePage } from '../components/shell/page'
import Turntable from '../components/stage/Turntable'
import { Button, ButtonLink, DockedAction, EmptyState, Panel, Region, TickRing, Toolbar, Work } from '../components/ui'
import { BackendState, useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'
import { useDesktop } from '../hooks/useMedia'
import { countOf, sceneName } from '../lib/format'
import { JobSummary } from '../types'

const COLUMNS = 'minmax(0,1fr) var(--side)'
const END = 'minmax(var(--action),auto)'
/**
 * The main action stands at the end of the column at the side, as on every page. A library that does
 * not fill the window has tips under it: a dock under two rows, or two panels under one.
 */
const LIBRARY = {
  full: `"bar side" var(--tool) "main side" minmax(0,1fr) "main end" ${END} / ${COLUMNS}`,
  docked: `"bar side" var(--tool) "main side" minmax(0,1fr) "low end" ${END} / ${COLUMNS}`,
  short: `"bar bar side" var(--tool) "main main side" auto "many one side" minmax(0,1fr) "many one end" ${END} / minmax(0,1fr) minmax(0,1fr) var(--side)`,
  versions: `"bar side" var(--tool) "main side" auto "facts side" minmax(0,1fr) "facts end" ${END} / ${COLUMNS}`,
}
const WHOLE = `"main side" minmax(0,1fr) "main end" var(--action) / ${COLUMNS}`
/** Under 1024 px the first region takes what the others leave. */
const STAGE_FIRST = 'minmax(300px,1fr)'

function LibraryPage({ jobs }: { jobs: JobSummary[] }) {
  const { health } = useBackend()
  const { error, reload } = useJobs()
  const guarded = health?.photo_guard ?? true
  const desktop = useDesktop()
  const { params, change, clear } = useFilters()
  const [failed, setFailed] = useState<JobSummary | null>(null)
  const current = useRef<HTMLElement | null>(null)
  usePage({ title: 'Scenes', hint: 'Click a scene to see its details, and again to open it. Arrow keys and Enter work too.' })

  const filters = readFilters(params, jobs)
  const library = filterJobs(jobs, filters)
  const { shown } = library
  const filter = params.toString()
  const [chosen, choose] = useChosen(shown, filter)

  const columns = useColumns()
  const fitting = useRows(columns)
  // On a phone every scene is a row of its own.
  const rows = desktop ? Math.ceil(shown.length / columns) : Math.ceil(shown.length / Math.max(columns, 3))
  const shape = rows === 0 || (desktop && rows >= fitting) ? 'full' : rows === 1 ? 'short' : desktop ? 'docked' : 'full'

  const set = filters.photos ? jobs.filter((job) => job.source_id === filters.photos) : []
  const [first] = set
  // Beside each other there is room to say what is different.
  const compared = shape === 'short' && columns > 1 && shown.length > 1 && set.length > 1
  const [a, b] = set.filter((job) => job.status === 'ready')

  return (
    <Work template={LIBRARY[compared ? 'versions' : shape]}>
      <LibraryBar
        library={library}
        filters={filters}
        count={shownOf(shown.length, jobs.length)}
        onStatus={(status: Group) => change('status', status === 'all' ? null : status)}
        onEngine={(engine) => change('engine', engine)}
        onQuery={(query) => change('q', query)}
      />
      <Panel area="main" label="Scenes">
        {error && (
          <LibraryNote
            bad
            sign={<AlertIcon className="h-5 w-5 text-bad" />}
            actions={
              <Button size="sm" onClick={() => void reload()}>
                Try again
              </Button>
            }
          >
            {error} This is the last known list.
          </LibraryNote>
        )}
        {first && (
          <LibraryNote
            sign={<JobPicture job={first} size="sm" />}
            actions={
              <>
                {b && !desktop && (
                  <ButtonLink to={compareLink(a, b)} className="max-sm:flex-1">
                    Compare
                  </ButtonLink>
                )}
                <Button variant="word" edge={desktop ? 'end' : undefined} className="max-sm:flex-1" onClick={() => change('photos', null)}>
                  Show all scenes
                </Button>
              </>
            }
          >
            <p className="truncate font-semibold">{sceneName(first.original_filename)}</p>
            <p className="text-meta text-ink-2">
              {photoCount(first) === 1 ? `${countOf(set.length, 'model')} of the same photo` : `${countOf(set.length, 'scene')} of the same ${photoCount(first) || ''} photos`}
            </p>
          </LibraryNote>
        )}
        {shown.length > 0 ? (
          <SceneGrid
            jobs={shown}
            all={jobs}
            selected={desktop && chosen ? chosen.job_id : null}
            onSelect={choose}
            onFailed={setFailed}
            current={current}
            tagged={!filters.photos}
            rows={!desktop || shape === 'short' ? undefined : shape === 'docked' ? rows : fitting}
            filter={filter}
            free={<FreePlace again={a ?? first} />}
          />
        ) : (
          <NoMatch filters={filters} count={jobs.length} onClear={clear} />
        )}
      </Panel>
      {compared ? <Versions jobs={shown} /> : shape === 'short' && !first && <NextPhotos guarded={guarded} />}
      {shape === 'docked' && <TipsDock mode="many" guarded={guarded} />}
      {desktop && (chosen ? <Inspector job={chosen} current={current} /> : <Beginning />)}
      {!desktop && <FailedSheet job={failed} onClose={() => setFailed(null)} focus={current} />}
    </Work>
  )
}

/** The way to a new scene, in the column at the side. */
function Beginning() {
  return (
    <>
      <StartColumn />
      <DockedAction place="cell" area="end" to="/upload" facts="From many photos, or from one">
        Start building
      </DockedAction>
    </>
  )
}

function EmptyLibrary() {
  usePage({ title: 'Scenes', hint: 'Everything that your computer builds will be here.' })
  return (
    <Work template={WHOLE} rows={STAGE_FIRST}>
      <Region area="main" aria-label="Scenes">
        <Turntable
          numbers={false}
          label={
            <>
              <h2 className="text-name sm:text-head">No scenes yet</h2>
              <p className="mt-1">Your first one will stand here.</p>
            </>
          }
        />
      </Region>
      <Beginning />
    </Work>
  )
}

/** The list is on its way, or never came. */
function NoList() {
  const { error, reload } = useJobs()
  const desktop = useDesktop()
  usePage({ title: 'Scenes' })
  if (!error) {
    return (
      <Work template={LIBRARY.full}>
        <Toolbar>
          <p role="status" className="flex min-h-10 items-center gap-2.5 text-ink-2">
            <TickRing />
            Loading your scenes
          </p>
        </Toolbar>
        <Panel area="main" label="Scenes">
          <GridLoading />
        </Panel>
        {desktop && <Beginning />}
      </Work>
    )
  }
  return (
    <Work template={WHOLE} rows={STAGE_FIRST}>
      <Panel area="main" label="Scenes">
        <EmptyState
          alert
          icon={AlertIcon}
          title="The scenes could not be loaded"
          actions={
            <Button variant="dark" size="lg" onClick={() => void reload()}>
              Try again
            </Button>
          }
        >
          <p>{error}</p>
        </EmptyState>
      </Panel>
      <Beginning />
    </Work>
  )
}

/** Without a computer there is no library, so the page shows what a scene is. */
function NotConnected({ state }: { state: Exclude<BackendState, 'ready'> }) {
  usePage({ title: 'Scenes', hint: 'The demo and your own 3D files work without a computer.' })
  return (
    <Work template={WHOLE} rows="minmax(min-content,1fr)">
      <Panel area="main" label="Your computer">
        <ServerNotice state={state} demo={false} />
      </Panel>
      <ExampleColumn />
      <DockedAction place="cell" area="end" to="/demo" facts="It needs no computer">
        Explore the demo scene
      </DockedAction>
    </Work>
  )
}

export default function JobsPage() {
  const { state, canManage } = useBackend()
  const { jobs } = useJobs()
  if (!canManage && state !== 'ready') return <NotConnected state={state} />
  if (!jobs) return <NoList />
  return jobs.length > 0 ? <LibraryPage jobs={jobs} /> : <EmptyLibrary />
}
