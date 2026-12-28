import { CSSProperties, ReactNode } from 'react'
import { AlertIcon } from '../icons'
import { Button } from '../ui'
import Dial from './Dial'
import StageTools from './StageTools'
import Turntable from './Turntable'
import type { SceneStage } from './useSceneStage'
import './stage.css'

/** The ring that waits stands about where the ring of the scene will be. */
const WAITING_ROOM = '44cqh 14cqw 46px'

/**
 * The stage itself: the scene, the ring around it, and what stands in for it while it loads.
 * It fills the element around it, which needs a height.
 */
export default function StageView({
  stage,
  label = '3D view',
  className = '',
  children,
}: {
  stage: SceneStage
  /** Names the scene for screen readers. */
  label?: string
  className?: string
  /**
   * Lies above the scene, in the colours of the theme. Place it yourself. The backdrop can be white,
   * grey or dark, so give words a surface of their own.
   */
  children?: ReactNode
}) {
  const { phase, progress, backdrop } = stage
  return (
    <div
      ref={stage.root}
      data-ready={phase === 'ready' ? 'true' : undefined}
      className={`relative flex h-full min-h-0 flex-col overflow-hidden ${className}`}
    >
      <div className="relative min-h-0 flex-1 overflow-hidden text-ink">
        {/* Another backdrop has its own colours, but only for what is drawn on it. */}
        <div className={`absolute inset-0 text-ink backdrop-${backdrop}`} style={{ '--light': stage.light } as CSSProperties}>
          <div
            ref={stage.host}
            tabIndex={phase === 'ready' ? 0 : -1}
            role="application"
            aria-label={`${label}. Use the arrow keys to turn, plus and minus to zoom.`}
            onKeyDown={stage.onKeyDown}
            className="absolute inset-0 cursor-grab select-none active:cursor-grabbing focus-visible:-outline-offset-4"
          />
          <Dial dial={stage.dial} hidden={phase !== 'ready' || !stage.ring} />
        </div>
        {phase === 'loading' && (
          <Turntable
            state="waiting"
            numbers={false}
            room={WAITING_ROOM}
            className="!absolute inset-0"
            label={<p role="status">{progress > 0 && progress < 100 ? `Loading the scene, ${progress}%` : 'Preparing the scene'}</p>}
          />
        )}
        {phase === 'error' && (
          <div
            role="alert"
            className="backdrop-stage absolute inset-0 grid [--light:50%] content-center justify-items-center gap-1 p-4 text-center"
          >
            <AlertIcon className="h-6 w-6 text-bad" />
            <p className="text-title">The scene could not be opened</p>
            <p className="max-w-sm text-ink-2">{stage.error}</p>
            <Button onClick={stage.retry} className="mt-3">
              Try again
            </Button>
          </div>
        )}
        {children}
        <p role="status" className="stage-note corner-sm" data-shown={stage.note !== ''}>
          {stage.note}
        </p>
      </div>
      {stage.fullscreen && (
        <div className="stage-dock">
          <StageTools stage={stage} align="center" inStage />
        </div>
      )}
    </div>
  )
}
