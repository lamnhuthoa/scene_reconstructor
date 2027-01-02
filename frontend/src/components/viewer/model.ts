import { useSyncExternalStore } from 'react'
import { ApiError, getJobResult, makeModel } from '../../services/api'
import { Detail } from '../../types'

/** How the GLB model of a scene is getting on. */
export interface ModelState {
  /** It is being made now, since this time. */
  since: string | null
  /** Why the last try failed. */
  error: string | null
  /** What was asked for last. */
  detail: Detail | null
  /** The newest one that was made here. Its address stays the same, so `round` tells the browser to fetch it. */
  made: { round: number; detail: Detail; path: string | null } | null
}

const NONE: ModelState = { since: null, error: null, detail: null, made: null }

const CHECK_MS = 5000
/** The largest scenes take some minutes. */
const CHECKS = 120

// Outside the page, because the computer goes on when somebody looks at something else meanwhile.
const known = new Map<string, ModelState>()
const listeners = new Set<() => void>()

const stateOf = (jobId: string) => known.get(jobId) ?? NONE

function change(jobId: string, state: Partial<ModelState>) {
  known.set(jobId, { ...stateOf(jobId), ...state })
  listeners.forEach((listener) => listener())
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const useModel = (jobId: string) => useSyncExternalStore(subscribe, () => stateOf(jobId))
export const forgetModels = () => known.clear()

/** The connection ended before the answer. A tunnel does that after 100 seconds, but the work goes on. */
const isCut = (cause: unknown) => cause instanceof ApiError && (cause.status === 0 || cause.status === 408 || cause.status >= 502)

const pathIn = (answer: unknown): string | null => {
  const path = (answer as { files?: Record<string, unknown> } | null)?.files?.mesh_glb
  return typeof path === 'string' ? path : null
}

/** Asks for the model until it is there. */
async function lookFor(jobId: string): Promise<string | null> {
  for (let i = 0; i < CHECKS; i++) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_MS))
    const path = pathIn(await getJobResult(jobId).catch(() => null))
    if (path) return path
  }
  return null
}

async function make(jobId: string, detail: Detail, again: boolean): Promise<string | null> {
  try {
    return pathIn(await makeModel(jobId, detail))
  } catch (cause) {
    if (!isCut(cause)) throw cause
    // Nothing tells the new model from the old one.
    if (again) throw new Error('The connection ended before the model was done. Look at it again in a few minutes.', { cause })
    const path = await lookFor(jobId)
    if (!path) throw cause
    return path
  }
}

/** Makes the GLB of a scene. `again` when there is one that it replaces. */
export async function makeGlb(jobId: string, detail: Detail, again: boolean) {
  const { since, made } = stateOf(jobId)
  if (since) return
  change(jobId, { since: new Date().toISOString(), error: null, detail })
  try {
    const path = await make(jobId, detail, again)
    change(jobId, { since: null, made: { round: (made?.round ?? 0) + 1, detail, path } })
  } catch (cause) {
    change(jobId, { since: null, error: cause instanceof Error ? cause.message : 'Could not make the GLB model.' })
  }
}
