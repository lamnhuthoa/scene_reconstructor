import { KeyboardEvent, useRef, useState } from 'react'
import { AxisIcon, ContrastIcon, ExpandIcon, GuidesIcon, IconType, OrbitIcon, ResetIcon, TurntableIcon } from '../icons'
import type { StageControls } from './useSceneStage'
import './stage.css'

interface Tool {
  icon: IconType
  label: string
  /** For a phone. */
  short: string
  /** Contains both, so that people who speak to their computer can say what they see. */
  name: string
  /** For tools that are on or off. */
  on?: boolean
  use: () => void
}

function toolsOf(stage: StageControls): Tool[] {
  const axis = stage.up === 'auto' ? 'auto' : stage.up.replace('+', '').toUpperCase()
  return [
    { icon: OrbitIcon, label: 'Turn', short: 'Turn', name: 'Turn by itself', on: stage.turning, use: stage.toggleTurning },
    { icon: ResetIcon, label: 'Reset', short: 'Reset', name: 'Reset the view', use: stage.reset },
    {
      icon: AxisIcon,
      label: `Up is ${axis}`,
      short: 'Up',
      name: `Up is ${axis === 'auto' ? 'auto, found from the photos' : axis}. Change it`,
      use: stage.nextUp,
    },
    { icon: GuidesIcon, label: 'Size box', short: 'Box', name: 'Size box and axes', on: stage.box, use: stage.toggleBox },
    { icon: TurntableIcon, label: 'Turntable', short: 'Ring', name: 'Turntable ring', on: stage.ring, use: stage.toggleRing },
    {
      icon: ContrastIcon,
      label: 'Backdrop',
      short: 'Backdrop',
      name: `Backdrop, now ${stage.backdrop}. Change it`,
      use: stage.nextBackdrop,
    },
    ...(stage.canFullscreen
      ? [{ icon: ExpandIcon, label: 'Full screen', short: 'Full', name: 'Full screen', on: stage.fullscreen, use: stage.toggleFullscreen }]
      : []),
  ]
}

/**
 * The tools of a stage, wherever the page has room for them. They fit themselves to the width of the
 * element around them: words beside the icons, then under them, then shorter ones. On a phone, give
 * them the whole width of the window.
 */
export default function StageTools({
  stage,
  align = 'end',
  inStage = false,
  className = '',
}: {
  stage: StageControls
  /** Where the tools stand when there is more room than they need. */
  align?: 'start' | 'center' | 'end'
  /** The ones that `StageView` shows in full screen. Those of the page are out of reach then. */
  inStage?: boolean
  className?: string
}) {
  const bar = useRef<HTMLDivElement>(null)
  // One stop for the Tab key. The arrow keys move inside.
  const [current, setCurrent] = useState(0)
  const tools = toolsOf(stage)

  function onKeyDown(event: KeyboardEvent) {
    const last = tools.length - 1
    const to = {
      ArrowRight: current === last ? 0 : current + 1,
      ArrowLeft: current === 0 ? last : current - 1,
      Home: 0,
      End: last,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setCurrent(to)
    bar.current?.querySelectorAll('button')[to]?.focus()
  }

  return (
    <div className={`stage-tools-room min-w-0 flex-1 ${className}`} inert={stage.fullscreen && !inStage}>
      <div
        ref={bar}
        // Not worth announcing before there is something to look at.
        role={stage.ready ? 'toolbar' : undefined}
        aria-label={stage.ready ? 'View' : undefined}
        aria-hidden={!stage.ready || undefined}
        onKeyDown={onKeyDown}
        data-align={align}
        className="stage-tools"
        style={{ '--tools': tools.length } as React.CSSProperties}
      >
        {tools.map(({ icon: Icon, label, short, name, on, use }, i) => (
          <button
            key={short}
            type="button"
            aria-label={name}
            aria-pressed={on}
            title={name}
            disabled={!stage.ready}
            tabIndex={i === Math.min(current, tools.length - 1) ? 0 : -1}
            onFocus={() => setCurrent(i)}
            onClick={use}
            className="stage-tool corner"
          >
            <Icon className="h-5 w-5" />
            {[label, short].map((word, short) => (
              <span key={short} data-word={word} className={short ? 'is-short' : 'is-long'}>
                {word}
              </span>
            ))}
          </button>
        ))}
      </div>
    </div>
  )
}
