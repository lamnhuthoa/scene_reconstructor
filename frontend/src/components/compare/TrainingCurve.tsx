import { Curve } from './sides'

const WIDTH = 300
const HEIGHT = 100

/** How the training error fell, in the little room of a side panel. The table has the last value. */
export default function TrainingCurve({
  points,
  steps,
  top,
}: {
  points: Curve
  /** The end of the scale, so that two charts beside each other can share it. */
  steps: number
  /** The highest error on the scale. */
  top: number
}) {
  // It starts at zero, which keeps the size of the drop honest.
  const line = points
    .map(({ step, loss }) => `${((step / Math.max(1, steps)) * WIDTH).toFixed(1)},${(HEIGHT - (loss / Math.max(top, 1e-9)) * HEIGHT).toFixed(1)}`)
    .join(' ')
  const [first, last] = [points[0], points[points.length - 1]]
  return (
    <figure className="flex h-full flex-col text-meta leading-4 text-ink-2">
      <figcaption className="flex justify-between gap-2">
        Training error
        <span aria-hidden="true">{steps.toLocaleString('en-GB')} steps</span>
      </figcaption>
      <div className="mb-1 mt-2 grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-x-2">
        <span aria-hidden="true" className="flex flex-col justify-between text-right">
          <span className="-mt-2">{top.toFixed(2)}</span>
          <span className="-mb-2">0</span>
        </span>
        <svg
          viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
          preserveAspectRatio="none"
          role="img"
          aria-label={`Training error fell from ${first.loss.toFixed(4)} to ${last.loss.toFixed(4)} in ${last.step.toLocaleString('en-GB')} steps`}
          className="h-full min-h-0 w-full overflow-visible"
        >
          {[0, HEIGHT / 2, HEIGHT].map((y) => (
            <path key={y} d={`M0 ${y}H${WIDTH}`} className="stroke-line" vectorEffect="non-scaling-stroke" />
          ))}
          <polyline points={line} fill="none" strokeWidth={2} strokeLinejoin="round" className="stroke-ink" vectorEffect="non-scaling-stroke" />
        </svg>
      </div>
    </figure>
  )
}
