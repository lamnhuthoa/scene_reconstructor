import { useCallback, useEffect, useMemo, useState } from 'react'
import { CameraLink } from '../stage/cameraLink'
import { pairStages, SceneStage, StageControls } from '../stage/useSceneStage'

const nothing = () => undefined

/** Tools that wait for a scene, so that the bar does not jump when it comes. */
const WAITING: StageControls = {
  ready: false,
  turning: false,
  up: 'auto',
  box: false,
  ring: true,
  backdrop: 'stage',
  fullscreen: false,
  canFullscreen: false,
  toggleTurning: nothing,
  reset: nothing,
  nextUp: nothing,
  toggleBox: nothing,
  toggleRing: nothing,
  nextBackdrop: nothing,
  toggleFullscreen: nothing,
}

/** One camera for as long as the scenes stand in the same coordinate frame. */
export function useSharedCamera(frame: string | null): CameraLink {
  return useMemo(() => new CameraLink(frame !== null), [frame])
}

function toolsFor(a: SceneStage, b: SceneStage): StageControls {
  // The one that turns leads, also after the sides were swapped.
  const lead = !a.turning && b.turning ? b : a
  return { ...pairStages(a, b), turning: lead.turning, toggleTurning: lead.toggleTurning }
}

/**
 * Collects the stages on the page and gives one set of tools for them. Each stage is a component
 * of its own, so that a change on one side never loads the other one again.
 */
export function useStages(ids: string[]) {
  const [stages, setStages] = useState<Record<string, SceneStage | null>>({})
  const report = useCallback((id: string, stage: SceneStage | null) => setStages((before) => ({ ...before, [id]: stage })), [])

  const [a, b] = ids.map((id) => stages[id]).filter((stage): stage is SceneStage => Boolean(stage))
  const both = a?.ready && b?.ready

  // A stage that comes later takes over what the tools already changed. Each round is one step.
  useEffect(() => {
    if (!both) return
    if (a.box !== b.box) b.toggleBox()
    if (a.ring !== b.ring) b.toggleRing()
    if (a.backdrop !== b.backdrop) b.nextBackdrop()
  }, [both, a, b])

  let tools = WAITING
  if (a && b) tools = a.phase === 'error' ? b : b.phase === 'error' ? a : toolsFor(a, b)
  else if (a) tools = a
  return { tools, report }
}
