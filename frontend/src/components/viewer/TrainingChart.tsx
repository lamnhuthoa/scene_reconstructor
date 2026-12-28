import { CSSProperties, KeyboardEvent, PointerEvent, useState } from 'react'
import { LossCurvePoint } from '../../types'
import { FactRows, Panel } from '../ui'
import { digitsOf, ticksUpTo } from './scale'
import './viewer.css'

const exact = (loss: number) => loss.toFixed(4)
const stepText = (step: number) => `Step ${step.toLocaleString('en-GB')}`

/** How the training error fell over time. One line, read with the pointer or with the arrow keys. */
export default function TrainingChart({
  points,
  facts,
  more,
}: {
  points: LossCurvePoint[]
  /** Also show the numbers in rows. */
  facts: boolean
  /** How much room other panels take beside the stage, in pixels. */
  more: number
}) {
  const [at, setAt] = useState<number | null>(null)
  const [first, last] = [points[0], points[points.length - 1]]
  const ticks = ticksUpTo(Math.max(...points.map((point) => point.loss)))
  const top = ticks[ticks.length - 1]
  const digits = digitsOf(ticks[1])
  const lowest = points.reduce((best, point) => (point.loss < best.loss ? point : best))

  const x = (step: number) => ((step - first.step) / Math.max(1, last.step - first.step)) * 100
  // Starting at zero keeps the size of the drop honest.
  const y = (loss: number) => (1 - Math.max(0, loss) / top) * 100
  const line = points.map((point) => `${x(point.step).toFixed(2)},${y(point.loss).toFixed(2)}`).join(' ')
  const shown = at === null ? null : points[at]

  function point(event: PointerEvent<HTMLDivElement>) {
    const { left, width } = event.currentTarget.getBoundingClientRect()
    const step = first.step + ((event.clientX - left) / width) * (last.step - first.step)
    let nearest = 0
    points.forEach((candidate, index) => {
      if (Math.abs(candidate.step - step) < Math.abs(points[nearest].step - step)) nearest = index
    })
    setAt(nearest)
  }

  function move(event: KeyboardEvent) {
    const from = at ?? points.length - 1
    const jump = Math.max(1, Math.round(points.length / 10))
    const to = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      PageDown: from - jump,
      PageUp: from + jump,
      Home: 0,
      End: points.length - 1,
    }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setAt(Math.min(points.length - 1, Math.max(0, to)))
  }

  const read = shown ?? last
  return (
    <Panel
      title="Training error"
      action={<p className="text-meta text-ink-2">Lower is closer to the photos</p>}
    >
      <div className="chart px-pad pb-3 pt-2.5 text-meta text-ink-2" style={{ '--more': `${more}px` } as CSSProperties}>
        <div aria-hidden="true" className="relative text-right">
          {/* Keeps the room for the widest number. */}
          <span className="invisible">{top.toFixed(digits)}</span>
          {ticks.map((tick) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: `${y(tick)}%` }}>
              {tick === 0 ? 0 : tick.toFixed(digits)}
            </span>
          ))}
        </div>
        <div
          role="slider"
          tabIndex={0}
          aria-label="Training error at each step"
          aria-valuemin={first.step}
          aria-valuemax={last.step}
          aria-valuenow={read.step}
          aria-valuetext={`${stepText(read.step)}, error ${exact(read.loss)}`}
          onPointerMove={point}
          onPointerDown={point}
          onPointerLeave={(event) => event.pointerType === 'mouse' && setAt(null)}
          onFocus={(event) => event.currentTarget.matches(':focus-visible') && setAt(at ?? points.length - 1)}
          onBlur={() => setAt(null)}
          onKeyDown={move}
          className="relative cursor-crosshair touch-pan-y"
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
            {ticks.map((tick) => (
              <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} vectorEffect="non-scaling-stroke" className="stroke-line" />
            ))}
            <polyline
              points={line}
              fill="none"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
              className="stroke-ink"
            />
          </svg>
          {shown && (
            <>
              <span className="absolute inset-y-0 w-px bg-strong" style={{ left: `${x(shown.step)}%` }} />
              <Dot point={shown} left={x(shown.step)} top={y(shown.loss)} />
              <p
                className="corner-sm pointer-events-none absolute top-0 whitespace-nowrap bg-dark px-2.5 py-1 text-on-dark"
                style={x(shown.step) > 50 ? { right: `calc(${100 - x(shown.step)}% + 8px)` } : { left: `calc(${x(shown.step)}% + 8px)` }}
              >
                <strong className="font-semibold">{exact(shown.loss)}</strong> {stepText(shown.step)}
              </p>
            </>
          )}
          {!shown && <Dot point={last} left={100} top={y(last.loss)} />}
        </div>
        <span />
        <div aria-hidden="true" className="flex justify-between">
          <span>{stepText(first.step)}</span>
          <span>{stepText(last.step)}</span>
        </div>
      </div>
      {facts && (
        <FactRows
          fill
          rows={[
            ['At the start', exact(first.loss)],
            ['Lowest', lowest === last ? null : `${exact(lowest.loss)} at ${stepText(lowest.step).toLowerCase()}`],
            ['At the end', exact(last.loss)],
          ]}
        />
      )}
    </Panel>
  )
}

function Dot({ point, left, top }: { point: LossCurvePoint; left: number; top: number }) {
  return (
    <span
      key={point.step}
      className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel bg-ink"
      style={{ left: `${left}%`, top: `${top}%` }}
    />
  )
}
