import { useCallback, useEffect, useState } from 'react'
import { isActive } from '../../lib/status'
import { ApiError, getFileUrl, getJobResult } from '../../services/api'
import { HealthResponse, JobResult, JobSummary, LossCurve } from '../../types'
import { AnyJob, buildLabel, engineName, engineOf, isOnePhoto, sharesCameras } from '../job'
import type { SceneFormat } from '../stage/load'

export type Letter = 'A' | 'B'

/** One of the two scenes of the page: what the address names, and what the server said about it. */
export interface Side {
  letter: Letter
  /** Null when no scene is chosen for it. */
  id: string | null
  result: JobResult | null
  /** Why there is no result. `missing`: the server has no such job. */
  problem: { text: string; missing: boolean; refused: boolean } | null
  retry: () => void
}

type Answer = Pick<Side, 'result' | 'problem'>

/** How often to look at a scene that is still being built. */
const WATCH_MS = 4000

/**
 * Asks for the results of these jobs. Answers are kept by id, so that swapping the two scenes or
 * changing one of them does not load the other one again. Unfinished ones are followed.
 */
export function useAnswers(ids: string[], ask: boolean): { answers: Record<string, Answer>; retry: (id: string) => void } {
  const [answers, setAnswers] = useState<Record<string, Answer>>({})
  // As text, because the list is a new one each time.
  const wanted = JSON.stringify(ids)

  const load = useCallback(async (id: string) => {
    let answer: Answer
    try {
      answer = { result: await getJobResult(id), problem: null }
    } catch (cause) {
      const status = cause instanceof ApiError ? cause.status : 0
      const text = cause instanceof Error ? cause.message : 'Could not load the scene.'
      answer = { result: null, problem: { text, missing: [404, 422].includes(status), refused: [401, 403].includes(status) } }
    }
    setAnswers((before) =>
      // A lost connection does not take away what is already on screen.
      before[id]?.result && answer.problem && !answer.problem.missing ? before : { ...before, [id]: answer },
    )
  }, [])

  useEffect(() => {
    if (ask) for (const id of JSON.parse(wanted) as string[]) void load(id)
  }, [ask, wanted, load])

  const building = JSON.stringify(ids.filter((id) => isActive(answers[id]?.result?.status ?? 'ready')))
  useEffect(() => {
    const list = JSON.parse(building) as string[]
    if (!ask || list.length === 0) return
    const timer = setInterval(() => {
      if (!document.hidden) list.forEach((id) => void load(id))
    }, WATCH_MS)
    return () => clearInterval(timer)
  }, [ask, building, load])

  const retry = useCallback(
    (id: string) => {
      setAnswers((before) => ({ ...before, [id]: { result: null, problem: null } }))
      void load(id)
    },
    [load],
  )
  return { answers, retry }
}

/** What is drawn: the splats of a scene, or its GLB model. A model from one photo is always a GLB. */
export type Kind = 'splats' | 'glb'

export interface Drawn {
  url: string
  format: SceneFormat
  manifestUrl: string | null
}

const fileOf = (job: JobResult | null, key: string): string | null => {
  const path = job?.status === 'ready' ? job.files?.[key] : null
  return typeof path === 'string' ? getFileUrl(path) : null
}

export function drawnOf(job: JobResult | null, kind: Kind): Drawn | null {
  const splats = fileOf(job, 'gaussian_ply')
  const mesh = fileOf(job, 'mesh_glb')
  if (splats && !(kind === 'glb' && mesh)) return { url: splats, format: 'ply', manifestUrl: fileOf(job, 'scene_manifest') }
  return mesh ? { url: mesh, format: 'glb', manifestUrl: null } : null
}

/** There is a choice between splats and GLB models. */
export function hasBothKinds(jobs: JobResult[]): boolean {
  return jobs.length > 0 && jobs.every((job) => fileOf(job, 'mesh_glb')) && jobs.some((job) => fileOf(job, 'gaussian_ply'))
}

export interface Frame {
  /** One camera shows the same places in both. */
  shared: boolean
  /** Says it in words. */
  text: string
}

/** Whether one camera fits both scenes, and why not. */
export function frameOf(a: JobResult, b: JobResult, kind: Kind): Frame {
  const splats = [a, b].every((job) => drawnOf(job, kind)?.format !== 'glb')
  if (splats && sharesCameras(a, b)) {
    return { shared: true, text: 'Same camera positions, so both show exactly the same view.' }
  }
  const why = () => {
    if (a.source_id && b.source_id && a.source_id !== b.source_id) return 'They were made from different photos.'
    if (isOnePhoto(a) || isOnePhoto(b)) return 'A model from one photo has no camera positions.'
    // The export puts every model on a floor of its own.
    if (!splats) return 'GLB models have no common position.'
    // Visitors are not told which scenes belong together.
    if (a.source_id === null || b.source_id === null) return 'This browser cannot see if they share camera positions.'
    return 'Their cameras were found separately.'
  }
  return { shared: false, text: `${why()} Each is framed on its own, and both turn by the same angle.` }
}

/** The first scenes of a coordinate frame name it, so that a camera never moves on to another one. */
export const frameId = (job: JobResult) => job.cameras_from ?? job.job_id

/** Finished scenes that can be opened. */
export const finished = (jobs: JobSummary[] | null | undefined) => (jobs ?? []).filter((job) => job.status === 'ready' && job.has_artifact)

/** Finished scenes of the same photos, the oldest first. */
export type PhotoSet = JobSummary[]

/** Every set of photos with its finished scenes. Sets with several scenes come first, then the newest ones. */
export function photoSets(jobs: JobSummary[] | null | undefined): PhotoSet[] {
  const sets = new Map<string, PhotoSet>()
  for (const job of finished(jobs)) {
    const key = job.source_id ?? job.job_id
    sets.set(key, [job, ...(sets.get(key) ?? [])])
  }
  const newest = (set: PhotoSet) => set.reduce((last, { created_at }) => (created_at > last ? created_at : last), '')
  return [...sets.values()]
    .map((set) => [...set].sort((a, b) => a.created_at.localeCompare(b.created_at)))
    .sort((a, b) => Number(b.length > 1) - Number(a.length > 1) || newest(b).localeCompare(newest(a)))
}

/** What tells the scenes of one set apart: "3DGUT and Lab splats", or "3DGUT, Quick and 3DGUT, Ultra". */
export function namesOf(set: AnyJob[], health: HealthResponse | null): string {
  const engines = set.map((job) => engineName(engineOf(job) ?? 'Unknown engine', health))
  const names = new Set(engines).size === set.length ? engines : [...new Set(set.map((job) => buildLabel(job, health)))]
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : (names[0] ?? '')
}

export type Curve = LossCurve['points']

/** The training curves by job. Null when it could not be read, and nothing while it loads or when there is none. */
export function useCurves(jobs: JobResult[]): Record<string, Curve | null> {
  const [curves, setCurves] = useState<Record<string, Curve | null>>({})
  const wanted = JSON.stringify(jobs.map((job) => [job.job_id, fileOf(job, 'loss_curve')]).filter(([, url]) => url))

  useEffect(() => {
    let active = true
    for (const [id, url] of JSON.parse(wanted) as [string, string][]) {
      fetch(url)
        .then((response) => (response.ok ? (response.json() as Promise<LossCurve>) : null))
        .then((curve) => (Array.isArray(curve?.points) ? curve.points : []))
        // The curve is an extra, so the page works without it.
        .catch(() => [])
        .then((points) => points.filter(({ step, loss }) => Number.isFinite(step) && Number.isFinite(loss)))
        .then((points) => active && setCurves((before) => ({ ...before, [id]: points.length > 1 ? points : null })))
    }
    return () => {
      active = false
    }
  }, [wanted])
  return curves
}
