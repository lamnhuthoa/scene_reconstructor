import type { SceneFormat } from './stage/load'
import StageTools from './stage/StageTools'
import StageView from './stage/StageView'
import { SceneStageOptions, useSceneStage } from './stage/useSceneStage'

export type { SceneFormat }

/** A stage with its tools under it, for pages that do not place the tools themselves. */
export default function SceneViewer({ className = '', ...options }: SceneStageOptions & { className?: string }) {
  const stage = useSceneStage(options)
  return (
    <div className={`flex flex-col bg-panel ${className}`}>
      <StageView stage={stage} className="flex-1" />
      <div className="stage-dock">
        <StageTools stage={stage} align="center" />
      </div>
    </div>
  )
}
