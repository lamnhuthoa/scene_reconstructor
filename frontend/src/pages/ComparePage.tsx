import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import ChooseScene from '../components/compare/ChooseScene'
import DifferenceTable from '../components/compare/DifferenceTable'
import Message from '../components/compare/Message'
import { AddBuildTile, AddPhotosTile, AllSets, PartnerTile, SetTile, TileRow } from '../components/compare/PhotoSets'
import SidePanel from '../components/compare/SidePanel'
import SideStage from '../components/compare/SideStage'
import { drawnOf, finished, frameId, frameOf, hasBothKinds, Kind, Letter, photoSets, Side, useAnswers, useCurves } from '../components/compare/sides'
import { useSharedCamera, useStages } from '../components/compare/stages'
import { compareLink, engineName, engineOf, sameScenes } from '../components/job'
import ServerNotice from '../components/ServerNotice'
import { usePage } from '../components/shell/page'
import StageTools from '../components/stage/StageTools'
import { Button, ButtonLink, EmptyState, Loading, Panel, Region, Segmented, Tag, Toolbar, Work } from '../components/ui'
import { BackendState, useBackend } from '../hooks/useBackend'
import { useJobs } from '../hooks/useJobs'
import { useDesktop } from '../hooks/useMedia'
import { sceneName } from '../lib/format'

/** Quarters, so that the seam between the stages is also the middle of the table. */
const COLUMNS = 'minmax(0,1fr) minmax(286px,1fr) minmax(286px,1fr) minmax(0,1fr)'
const STAGES = '"bar bar bar bar" var(--tool) "a a b b" minmax(240px,1fr)'
const TWO = `${STAGES} "left middle middle right" minmax(0,max-content) / ${COLUMNS}`
const ONE = `${STAGES} "left low low low" var(--base) / ${COLUMNS}`
const NO_SCENES = `"a a b b" minmax(240px,1fr) "low low low low" var(--base) / ${COLUMNS}`

/** Sets of photos beside each other from 1024 px. */
const IN_ROW = 5

const PHONE_STAGE = 'max-lg:min-h-[var(--stage-least)]'
const empty = (letter: Letter): Side => ({ letter, id: null, result: null, problem: null, retry: () => undefined })

/** Two finished scenes side by side, so that people can judge what each engine made of their photos. */
export default function ComparePage() {
  const [params] = useSearchParams()
  const { state, canManage } = useBackend()
  // One scene always stands on the left, also when the address only names the right one.
  const ids = ['a', 'b'].map((side) => params.get(side)?.trim()).filter((id): id is string => Boolean(id))
  usePage({
    title: 'Compare',
    back: { to: '/jobs', label: 'Back to the scenes' },
    hint: 'Turn one scene and the other one follows. Arrow keys, plus and minus work too.',
  })

  if (ids.length > 0) return <Comparison ids={ids} />
  if (state !== 'ready' && !canManage) return <NoComputer state={state} />
  return <Start />
}

function NoComputer({ state }: { state: BackendState }) {
  return (
    <Work layout="whole">
      <Panel area="main" label="Your computer">
        {state !== 'ready' && <ServerNotice state={state} />}
      </Panel>
    </Work>
  )
}

/** Nothing is chosen yet: photos that have several scenes, ready to open. */
function Start() {
  const { jobs, error, reload } = useJobs()
  const desktop = useDesktop()
  const [choosing, setChoosing] = useState<Letter | null>(null)
  const [listing, setListing] = useState(false)
  const link = useSharedCamera(null)
  const { report } = useStages([])
  const sets = useMemo(() => photoSets(jobs), [jobs])

  if (!jobs || sets.length === 0) {
    return (
      <Work layout="whole">
        <Region area="main" aria-label="Compare" className="flex">
          {jobs ? (
            <Message
              title="There is nothing to compare yet"
              actions={
                <>
                  <ButtonLink to="/upload" variant="key">
                    Build a scene
                  </ButtonLink>
                  <ButtonLink to="/engines" size="lg">
                    See the engines
                  </ButtonLink>
                </>
              }
            >
              <p>Build a scene, then build the same photos again with another engine. Both then stand here side by side.</p>
            </Message>
          ) : error ? (
            <EmptyState
              alert
              title="The scenes could not be loaded"
              actions={<Button onClick={() => void reload()}>Try again</Button>}
              className="bg-panel"
            >
              <p>{error}</p>
            </EmptyState>
          ) : (
            <Loading label="Loading the scenes" className="bg-panel" />
          )}
        </Region>
      </Work>
    )
  }

  const several = sets.some((set) => set.length > 1)
  const stages = desktop ? (['A', 'B'] as const) : (['A'] as const)
  return (
    <Work template={NO_SCENES} rows="minmax(280px,1fr) auto">
      {stages.map((letter) => (
        <Region key={letter} area={letter.toLowerCase()} aria-label={`Scene ${letter}`} className="flex">
          <SideStage side={empty(letter)} kind="splats" link={link} report={report} onChoose={() => setChoosing(letter)} />
        </Region>
      ))}
      <Panel
        area="low"
        title={several ? 'Choose photos to compare' : 'Your photos'}
        action={
          desktop &&
          sets.length > IN_ROW && (
            <Button variant="word" edge="end" aria-haspopup="dialog" onClick={() => setListing(true)}>
              All {sets.length}
            </Button>
          )
        }
      >
        <TileRow most={IN_ROW}>
          {sets.map((set) => (
            <SetTile key={set[0].job_id} set={set} />
          ))}
          {sets.length < IN_ROW && <AddPhotosTile />}
        </TileRow>
      </Panel>
      {choosing && <ChooseScene letter={choosing} current={null} other={null} onClose={() => setChoosing(null)} />}
      {listing && <AllSets sets={sets} onClose={() => setListing(false)} />}
    </Work>
  )
}

function Comparison({ ids }: { ids: string[] }) {
  const navigate = useNavigate()
  const { state, health, canManage } = useBackend()
  const { jobs } = useJobs()
  const desktop = useDesktop()
  const [kind, setKind] = useState<Kind>('splats')
  const [shown, setShown] = useState<Letter>('A')
  const [choosing, setChoosing] = useState<Letter | null>(null)

  const [idA, idB = null] = ids
  const twice = idA === idB
  const { answers, retry } = useAnswers(twice ? [idA] : ids, state !== 'checking' && state !== 'offline')
  const sideOf = (letter: Letter, id: string | null): Side =>
    id ? { ...empty(letter), id, ...answers[id], retry: () => retry(id) } : empty(letter)
  const a = sideOf('A', idA)
  const b = sideOf('B', twice ? null : idB)
  const two = b.id !== null
  const known = [a, b].flatMap(({ result }) => (result ? [result] : []))

  const both = a.result && b.result ? ([a.result, b.result] as const) : null
  const frame = both && frameOf(...both, kind)
  const link = useSharedCamera(both && frame?.shared ? frameId(both[0]) : null)
  const onStage = desktop || !two ? [a, b] : [shown === 'A' ? a : b]
  const { tools, report } = useStages(
    onStage.flatMap(({ id, result }) => (id && drawnOf(result, kind) ? [id] : [])),
  )

  const curves = useCurves(known)
  const curveOf = ({ id, result }: Side) => {
    const points = id && curves[id]
    if (!points || !result) return undefined
    // The errors of one engine can be compared, those of two engines cannot.
    const together = known.filter((job) => job === result || engineOf(job) === engineOf(result)).flatMap((job) => curves[job.job_id] ?? [])
    const all = known.flatMap((job) => curves[job.job_id] ?? [])
    return { points, steps: Math.max(...all.map(({ step }) => step)), top: Math.max(...together.map(({ loss }) => loss)) }
  }

  // Finished scenes are open for everybody who has their address, so only these two stand in the way.
  const refused = [a, b].some(({ problem }) => problem?.refused)
  if (known.length === 0 && (state === 'offline' || (refused && !canManage && state !== 'checking'))) return <NoComputer state={state} />

  // Only people who may see the list can choose from it.
  const choose = (letter: Letter) => (canManage ? () => setChoosing(letter) : undefined)
  const swap = () => {
    if (idB) navigate(compareLink(idB, idA), { replace: true })
  }

  const drawable = known.filter((result) => drawnOf(result, 'splats'))
  const kinds = hasBothKinds(drawable) && (
    <Segmented<Kind>
      label="What to show"
      options={[
        { value: 'splats', label: 'Splats' },
        { value: 'glb', label: 'GLB models' },
      ]}
      value={kind}
      onChange={setKind}
      className="w-full sm:w-48 sm:shrink-0"
    />
  )
  const words = frame && drawnOf(both![0], kind) && drawnOf(both![1], kind) && (
    <p role="status" className="min-w-0 text-balance text-meta text-ink-2 lg:max-xl:flex-[1_0_226px] xl:w-[390px] xl:shrink-0 wide:w-[640px]">
      {frame.text}
    </p>
  )

  const listed = !two && jobs?.find(({ job_id }) => job_id === idA)
  const alone = listed && finished(sameScenes(listed, jobs)).length === 0 ? listed : null

  const stage = (side: Side) =>
    twice && side.letter === 'B' ? (
      <Message
        title="This is the same scene"
        actions={canManage && <Button onClick={() => setChoosing('B')}>Choose another scene</Button>}
      >
        <p>The address names scene A twice.</p>
      </Message>
    ) : (
      <SideStage side={side} kind={kind} link={link} report={report} onChoose={choose(side.letter)} alone={alone} />
    )

  const good = [a, b].find(({ result }) => result)
  const lost = [a, b].some(({ problem }) => problem)
  const details = both ? (
    <Panel area="middle" label="Differences" scroll>
      <DifferenceTable a={both[0]} b={both[1]} curves={curves} onSwap={swap} />
    </Panel>
  ) : lost && good ? (
    <Partners side={good} area="middle" />
  ) : (
    <Panel area="middle" label="Differences" className="min-h-60">
      {lost ? (
        <EmptyState title="Neither scene can be opened" actions={<ButtonLink to="/compare">Choose other photos</ButtonLink>} />
      ) : (
        <Loading label="Loading the details" />
      )}
    </Panel>
  )

  const dialog = choosing && (
    <ChooseScene
      letter={choosing}
      current={choosing === 'A' ? a.id : b.id}
      other={choosing === 'A' ? b.id : a.id}
      onClose={() => setChoosing(null)}
    />
  )

  if (!desktop) {
    const engine = ({ result }: Side) => {
      const id = result && engineOf(result)
      return id ? ` ${engineName(id, health)}` : ''
    }
    return (
      <Work layout="whole" rows="auto">
        {two && (
          <Toolbar className="low:!py-1">
            <Segmented<Letter>
              label="Scene on the stage"
              options={[a, b].map((side) => ({ value: side.letter, label: `${side.letter}${engine(side)}` }))}
              value={shown}
              onChange={setShown}
              className="w-full [&>*]:!min-w-0 [&_[data-label]]:min-w-0 [&_[data-label]]:truncate"
            />
          </Toolbar>
        )}
        <Region aria-label={two ? `Scene ${shown}` : 'Scene A'} className="flex flex-col">
          <div className={`relative flex ${PHONE_STAGE}`}>{stage(two ? onStage[0] : a)}</div>
          <div className="stage-dock">
            <StageTools stage={tools} align="center" />
          </div>
        </Region>
        {(kinds || words) && (
          <Toolbar>
            {kinds}
            {words}
          </Toolbar>
        )}
        {!two && (
          <Region aria-label="Scene B" className={`flex ${PHONE_STAGE}`}>
            {stage(b)}
          </Region>
        )}
        {two ? (
          <>
            {details}
            <div className="grid grid-cols-2 gap-px bg-line">
              <SidePanel side={a} onChoose={choose('A')} />
              <SidePanel side={b} onChoose={choose('B')} />
            </div>
          </>
        ) : (
          <Partners side={a} />
        )}
        {dialog}
      </Work>
    )
  }

  return (
    <Work template={two ? TWO : ONE}>
      <Toolbar className="lg:gap-x-5">
        {kinds}
        {words}
        {/* The words beside them give way first, so that the tools keep their names. */}
        <StageTools stage={tools} className="lg:max-xl:basis-[444px]" />
      </Toolbar>
      {[a, b].map((side) => (
        // By the scene, so that swapping moves a loaded stage instead of loading it again.
        <Region
          key={side.id ?? 'empty'}
          area={side.letter.toLowerCase()}
          aria-label={`Scene ${side.letter}`}
          className="relative flex"
        >
          {stage(side)}
          {side.id && <Badge side={side} />}
        </Region>
      ))}
      <SidePanel side={a} area="left" curve={curveOf(a)} onChoose={choose('A')} />
      {two ? (
        <>
          {details}
          <SidePanel side={b} area="right" curve={curveOf(b)} onChoose={choose('B')} />
        </>
      ) : (
        <Partners side={a} />
      )}
      {dialog}
    </Work>
  )
}

/** Names a stage, in its outer corner. Only the corner that touches nothing is round. */
function Badge({ side: { letter, result } }: { side: Side }) {
  const { health } = useBackend()
  const id = result && engineOf(result)
  return (
    <p
      className={`pointer-events-none absolute top-0 z-10 flex h-10 max-w-[60%] items-center gap-2 bg-panel px-pad font-semibold ${
        letter === 'A' ? 'left-0 [border-radius:0_0_16px]' : 'right-0 [border-radius:0_0_0_16px]'
      }`}
    >
      <Tag>{letter}</Tag>
      {id && <span className="truncate">{engineName(id, health)}</span>}
    </p>
  )
}

/** Scenes that could stand beside the only one that there is. */
function Partners({ side: { id, letter, result }, area = 'low' }: { side: Side; area?: 'low' | 'middle' }) {
  const { state, canManage } = useBackend()
  const { jobs, error, reload } = useJobs()
  if (!id) return null
  if (!canManage) {
    const locked = state === 'locked'
    return (
      <Panel area={area} label="Other scenes">
        <EmptyState
          title="Compare it with another scene"
          actions={locked && <ButtonLink to="/computer">Enter the access key</ButtonLink>}
        >
          <p>{locked ? 'The list of scenes is private. The access key of this computer opens it.' : 'Only the computer that runs the backend can list its scenes.'}</p>
        </EmptyState>
      </Panel>
    )
  }
  if (!jobs) {
    return (
      <Panel area={area} label="Other scenes">
        {error ? (
          <EmptyState alert title="The other scenes could not be loaded" actions={<Button onClick={() => void reload()}>Try again</Button>}>
            <p>{error}</p>
          </EmptyState>
        ) : (
          <Loading label="Loading your other scenes" />
        )}
      </Panel>
    )
  }
  const job = jobs.find(({ job_id }) => job_id === id) ?? result
  const same = job ? finished(sameScenes(job, jobs)) : []
  const others = finished(jobs).filter((other) => other.job_id !== id && !same.includes(other))
  const name = job && sceneName(job.original_filename)
  const shown = [...same, ...others].slice(0, area === 'low' ? 3 : 2)
  return (
    <Panel area={area} title={same.length ? `More scenes of ${name}` : 'Your other scenes'} className="lg:min-h-[var(--base)]">
      <TileRow most={4}>
        {shown.map((other) => (
          <PartnerTile
            key={other.job_id}
            job={other}
            to={letter === 'A' ? compareLink(id, other) : compareLink(other, id)}
            same={same.includes(other)}
          />
        ))}
        {/* Without a partner the empty stage already offers it. */}
        {job && (same.length > 0 || area === 'middle') ? <AddBuildTile job={job} /> : <AddPhotosTile />}
      </TileRow>
    </Panel>
  )
}
