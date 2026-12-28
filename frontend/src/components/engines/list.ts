import { engineText } from '../../lib/engines'
import { EngineOption, HealthResponse, JobSummary } from '../../types'

type Engines = NonNullable<HealthResponse['engines']>

/**
 * What the app can work with, for a visitor whose computer is not connected. The licences are
 * those of backend/app/domain/engine.py.
 */
const BUILT_IN: Engines = {
  trainers: [
    { id: '3dgut', available: false, name: '3DGUT', license: 'Apache-2.0', homepage: 'https://github.com/nv-tlabs/3dgrut' },
    { id: 'brush', available: false, name: 'Brush', license: 'Apache-2.0', homepage: 'https://github.com/ArthurBrussee/brush' },
  ],
  camera_methods: [
    { id: 'sift', available: false, name: 'COLMAP', license: 'BSD-3-Clause', homepage: 'https://github.com/colmap/colmap' },
    {
      id: 'aliked_lightglue',
      available: false,
      name: 'COLMAP with ALIKED and LightGlue',
      license: 'BSD-3-Clause and Apache-2.0',
      homepage: 'https://github.com/colmap/colmap',
    },
  ],
  object_engines: [
    { id: 'triposr', available: false, name: 'TripoSR', license: 'MIT', homepage: 'https://github.com/VAST-AI-Research/TripoSR' },
    {
      id: 'stable_fast_3d',
      available: false,
      name: 'Stable Fast 3D',
      license: 'Stability AI Community License',
      homepage: 'https://github.com/Stability-AI/stable-fast-3d',
    },
    {
      id: 'triposg',
      available: false,
      name: 'TripoSG',
      license: 'MIT, with a non-commercial background remover',
      homepage: 'https://github.com/VAST-AI-Research/TripoSG',
      non_commercial: true,
    },
  ],
}

export interface EngineGroup {
  title: string
  /** What these engines do, in one sentence. */
  text: string
  engines: EngineOption[]
  /** They are chosen as the engine of a build. The way to find the cameras is a setting of its own. */
  builds: boolean
}

/** Those that people added come first: they are what this page is for. */
const ownFirst = (engines: EngineOption[] = []) =>
  [...engines].sort((a, b) => Number(b.custom ?? false) - Number(a.custom ?? false))

export function engineGroups(engines: Engines = BUILT_IN): EngineGroup[] {
  return [
    {
      title: 'Scenes from many photos',
      text: 'They train Gaussian splats on your photos.',
      engines: ownFirst(engines.trainers),
      builds: true,
    },
    {
      title: 'Finding the cameras',
      text: 'Works out where each photo was taken, before a scene is built.',
      engines: engines.camera_methods,
      builds: false,
    },
    {
      title: 'Models from one photo',
      text: 'They make a GLB model of one object, without cameras.',
      engines: ownFirst(engines.object_engines),
      builds: true,
    },
  ].filter((group) => group.engines.length > 0)
}

export const allEngines = (health: HealthResponse | null): EngineOption[] => {
  const { trainers = [], camera_methods = [], object_engines = [] } = health?.engines ?? {}
  return [...trainers, ...camera_methods, ...object_engines]
}

export const engineOf = (job: JobSummary) => job.options?.engine ?? job.metrics?.pipeline_mode ?? null

const names = (engines: EngineOption[]) => engines.map((engine) => engine.name || engineText(engine.id).name).join(', ')
const count = (number: number, word: string) => `${number} ${word}${number === 1 ? '' : 's'}`

/** What the server says about an engine, to notice a change. */
const facts = ({ name, description, license, homepage, non_commercial, reason }: EngineOption) =>
  JSON.stringify([name, description, license, homepage, non_commercial ?? false, reason ?? null])

export interface Changes {
  text: string
  /** Ids of the engines that were not there before. */
  added: string[]
}

/** What is different after the engines were checked again. */
export function whatChanged(before: HealthResponse | null, after: HealthResponse): Changes {
  const old = new Map(allEngines(before).map((engine) => [engine.id, engine]))
  const now = allEngines(after)
  const added = now.filter((engine) => !old.has(engine.id))
  const kept = now.filter((engine) => old.has(engine.id))
  const gone = [...old.values()].filter((engine) => !now.some(({ id }) => id === engine.id))
  const ready = kept.filter((engine) => engine.available && !old.get(engine.id)?.available)
  const lost = kept.filter((engine) => !engine.available && old.get(engine.id)?.available)
  const changed = kept.filter(
    (engine) => engine.available === old.get(engine.id)?.available && facts(engine) !== facts(old.get(engine.id)!),
  )
  const problems = (health: HealthResponse | null) => health?.engine_problems ?? []
  const wrong = problems(after).filter(
    ({ folder, problem }) => !problems(before).some((known) => known.folder === folder && known.problem === problem),
  )
  const solved = problems(before).filter(({ folder }) => !problems(after).some((known) => known.folder === folder))
  const notReady = added.filter((engine) => !engine.available)

  const news = [
    added.length && `Found ${count(added.length, 'new engine')}: ${names(added)}.`,
    notReady.length &&
      (added.length === 1 ? 'It cannot be used yet, see the list.' : `Not ready yet: ${names(notReady)}.`),
    ready.length && `Ready now: ${names(ready)}.`,
    lost.length && `Cannot be used any more: ${names(lost)}.`,
    changed.length && `Changed: ${names(changed)}.`,
    gone.length && `No longer there: ${names(gone)}.`,
    wrong.length && `${count(wrong.length, 'description')} could not be read, see below.`,
    solved.length && !added.length && `Solved or removed: ${solved.map(({ folder }) => folder).join(', ')}.`,
  ].filter(Boolean)
  return {
    text: news.join(' ') || 'Nothing changed in the list. A changed command counts from the next build.',
    added: added.map((engine) => engine.id),
  }
}
