/**
 * The mark follows `data-theme`. Lightness falls in even steps (lift, front, fold, back, window),
 * so the parts stay apart in greyscale and for people who see little difference between red and green.
 */
const COLOURS = `
.mark {
  --mark-lift: #55b9a6;
  --mark-front: #f0603a;
  --mark-fold: #cb4a23;
  --mark-back: #0b6b5d;
  --mark-window: #0c2f2a;
}
[data-theme='dark'] .mark {
  --mark-lift: #8fe0ce;
  --mark-front: #ff7a52;
  --mark-fold: #e16640;
  --mark-back: #1f8474;
}
`

const round = (value: number) => Math.round(value * 100) / 100

/**
 * The outlines for one size. Straight edges sit on whole pixels, so a small mark stays sharp.
 * Only the back photo is drawn here: the front one is the same shape turned by half a circle.
 */
function outlines(size: number, gap: number) {
  const small = size < 24
  // The overlap of the two photos, the window, runs from a to b in both directions.
  const a = Math.round((size * 20) / 56)
  const b = size - a
  const corner = round(size * (small ? 0.19 : 0.214))
  const bend = round((b - a) * (small ? 0.35 : 0.5))
  const cut = round(gap * 0.7)
  // Without a gap the lower shapes reach under the upper ones, so no background shows in between.
  const under = round(size / 40)

  return {
    photo:
      `M${a} 0H${size - corner}a${corner} ${corner} 0 0 1 ${corner} ${corner}V${b}` +
      `H${b + cut}L${b} ${b - cut}V${a + bend}a${bend} ${bend} 0 0 0 ${-bend} ${-bend}` +
      `H${a + cut}L${a} ${a - cut}z`,
    fold: gap
      ? `M${a - gap} ${gap}V${a - gap}H${gap}z`
      : `M0 ${a}L${a} 0l${under} ${under}V${a}H${a}v${under}H${under}z`,
    window: `M${a - under} ${a - under}H${b + under}V${b + under}H${a - under}z`,
  }
}

interface MarkProps {
  /** Width and height in pixels. The mark fills this box to its edges. */
  size?: number
  className?: string
  /** One colour, taken from the text around it. */
  mono?: boolean
}

/** Two photos folded into one solid. Decorative: the name or a label next to it says what it is. */
export function Mark({ size = 28, className = '', mono = false }: MarkProps) {
  const gap = mono ? Math.max(1, Math.round((size * 3) / 56)) : 0
  const { photo, fold, window } = outlines(size, gap)
  const turned = `matrix(-1 0 0 -1 ${size} ${size})`
  const fill = (part: string) => (mono ? 'currentColor' : `var(--mark-${part})`)

  return (
    <>
      {/* React moves this to the head and keeps one copy, but only from outside the drawing. */}
      <style href="mark" precedence="low">
        {COLOURS}
      </style>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-hidden="true"
        className={`mark shrink-0 ${className}`}
      >
        {!mono && <path d={window} fill={fill('window')} />}
        <path d={fold} fill={fill('lift')} />
        <path d={fold} fill={fill('fold')} transform={turned} />
        <path d={photo} fill={fill('back')} />
        <path d={photo} fill={fill('front')} transform={turned} />
      </svg>
    </>
  )
}

/** The name as live text. It takes its colour from the text around it. */
export function Wordmark({ className = '' }: { className?: string }) {
  return (
    <span
      translate="no"
      className={`whitespace-nowrap font-sans text-[15px] font-[680] tracking-[-0.005em] [font-stretch:120%] ${className}`}
    >
      Scene Reconstructor
    </span>
  )
}
