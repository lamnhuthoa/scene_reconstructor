import { LossCurve } from '../types'
import { Card } from './ui'

const WIDTH = 760
const HEIGHT = 260
const LEFT = 56
const RIGHT = 16
const TOP = 12
const BOTTOM = 32

/** How the training error fell over time. */
export default function LossChart({ curve }: { curve: LossCurve }) {
  const points = curve.points.filter((p) => Number.isFinite(p.step) && Number.isFinite(p.loss))
  if (points.length < 2) return null

  const first = points[0].step
  const last = points[points.length - 1]
  const highest = Math.max(...points.map((p) => p.loss))
  const x = (step: number) => LEFT + ((step - first) / Math.max(1, last.step - first)) * (WIDTH - LEFT - RIGHT)
  // Starting at zero keeps the size of the drop honest.
  const y = (loss: number) => HEIGHT - BOTTOM - (loss / Math.max(highest, 1e-9)) * (HEIGHT - TOP - BOTTOM)
  const line = points.map((p) => `${x(p.step).toFixed(1)},${y(p.loss).toFixed(1)}`).join(' ')

  return (
    <Card>
      <h2 className="text-center font-semibold">Training error</h2>
      <p className="mt-1 text-center text-sm text-ink-soft">
        Lower is closer to the photos. It ended at {last.loss.toFixed(4)} after{' '}
        {last.step.toLocaleString()} steps.
      </p>
      <svg
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={`Training error fell from ${points[0].loss.toFixed(4)} to ${last.loss.toFixed(4)}`}
        className="mt-4 w-full fill-ink-soft text-[13px]"
      >
        {[0, 0.5, 1].map((share) => (
          <g key={share}>
            <line x1={LEFT} x2={WIDTH - RIGHT} y1={y(highest * share)} y2={y(highest * share)} className="stroke-line" />
            <text x={LEFT - 8} y={y(highest * share) + 4} textAnchor="end">
              {(highest * share).toFixed(2)}
            </text>
          </g>
        ))}
        <text x={LEFT} y={HEIGHT - 8}>
          Step {first.toLocaleString()}
        </text>
        <text x={WIDTH - RIGHT} y={HEIGHT - 8} textAnchor="end">
          Step {last.step.toLocaleString()}
        </text>
        <polyline points={line} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-jade" />
      </svg>
    </Card>
  )
}
