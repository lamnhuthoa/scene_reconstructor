import { ReactNode } from 'react'
import { useMedia } from '../../hooks/useMedia'
import StageTools from '../stage/StageTools'
import StageView from '../stage/StageView'
import { SceneStageOptions, useSceneStage } from '../stage/useSceneStage'
import { Region, Toolbar } from '../ui'
import './viewer.css'

const NOTHING: SceneStageOptions = { url: '', format: 'glb' }

/** For `rows` of `Work`: the stage takes what is left, under the toolbar when there is `lead`. */
export const STAGE_ROWS = { alone: 'minmax(min-content,1fr)', underLead: 'auto minmax(min-content,1fr)' }

/**
 * The stage of a page with layout `tool`, and its tools: from 1280 px in the toolbar, where they fit
 * beside `lead`, else under the stage. Only one scene is drawn at a time, and none while `children`
 * stand there.
 */
export default function ViewerStage({
  scene,
  label,
  lead,
  tools,
  children,
}: {
  scene: SceneStageOptions | null
  /** Names the scene for screen readers. */
  label: string
  /** At the start of the toolbar. Without it the tools stand in the middle. */
  lead?: ReactNode
  /** What stands in the place of the tools when there is no scene to use them on. */
  tools?: ReactNode
  /** Takes the place of the scene. */
  children?: ReactNode
}) {
  const stage = useSceneStage(scene ?? NOTHING)
  const beside = useMedia('(min-width: 1280px)')
  const align = lead && beside ? 'end' : 'center'
  const bar = lead || beside
  const shown = scene ? <StageTools stage={stage} align={align} /> : (tools || <StageTools stage={{ ...stage, ready: false }} align={align} />)

  return (
    <>
      {bar && (
        <Toolbar className="low:!py-1 lg:!py-1">
          {lead}
          {beside && shown}
        </Toolbar>
      )}
      {/* Without a toolbar it takes that place too. */}
      <Region area={bar ? 'main' : 'bar-start / main-start / main-end'} aria-label="3D view" className="flex flex-col">
        <div className="viewer-scene flex flex-1 flex-col lg:min-h-0">
          {scene ? <StageView stage={stage} label={label} className="flex-1" /> : children}
        </div>
        {!beside && <div className="stage-dock">{shown}</div>}
      </Region>
    </>
  )
}
