import { RefObject } from 'react'
import { RING_REACH } from '../../lib/framing'
import { isCovered, onRing, Point, signedTurn } from '../../lib/turntable'
import type { SeenTable } from './engine'

export const NUMBERS = Array.from({ length: 12 }, (_, i) => i * 30)

/** Numbers this close to the needle would touch its reading. */
const NEEDLE_GAP = 14
/** A narrower stage only has room for 0, 90, 180 and 270. */
const NARROW = 420

/** The numbers and the needle of a turntable in a scene. `placeDial` moves them. */
export default function Dial({ dial, hidden }: { dial: RefObject<HTMLDivElement | null>; hidden: boolean }) {
  return (
    <div ref={dial} hidden={hidden} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {NUMBERS.map((degrees) => (
        <span key={degrees} data-degrees={degrees} className="dial-part text-meta font-medium text-ink-2 opacity-0">
          {degrees}
        </span>
      ))}
      <span data-needle className="dial-part">
        <Needle />
      </span>
      <span data-reading className="dial-part text-meta font-semibold text-ink" />
    </div>
  )
}

export function Needle() {
  return (
    <svg width="16" height="14" viewBox="0 0 16 14" className="block">
      <path d="M8 1.5 14.5 12.5H1.5z" fill="var(--now)" stroke="var(--now-edge)" strokeLinejoin="round" />
    </svg>
  )
}

function move(part: HTMLElement, at: Point | null, turn = 0) {
  part.style.opacity = at ? '1' : '0'
  if (at) {
    part.style.transform = `translate(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px) translate(-50%, -50%) rotate(${turn.toFixed(1)}deg)`
  }
}

/** Puts every number beside its mark. Called for each drawing in which the camera moved. */
export function placeDial(dial: HTMLElement | null, { floor, heading, eye, outline, width }: SeenTable) {
  if (!dial) return
  /** A place outside the ring, `gap` pixels from its marks, and the way that leads there. */
  const outside = (turn: number, gap: (way: Point) => number): { at: Point; way: Point } | null => {
    const from = onRing(floor, turn)
    const to = onRing(floor, turn, RING_REACH)
    if (!from || !to || isCovered(eye, turn, outline)) return null
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
    const way: Point = [(to[0] - from[0]) / length, (to[1] - from[1]) / length]
    return { at: [to[0] + way[0] * gap(way), to[1] + way[1] * gap(way)], way }
  }

  const needle = outside(0, () => 9)
  const reading = outside(0, () => 26)
  for (const part of dial.children) {
    if (!(part instanceof HTMLElement)) continue
    const { degrees } = part.dataset
    if (degrees !== undefined) {
      const turn = signedTurn(Number(degrees) - heading)
      const shown = Math.abs(turn) > NEEDLE_GAP && (width >= NARROW || Number(degrees) % 90 === 0)
      // Numbers are wider than high.
      move(part, shown ? (outside(turn, ([x]) => 11 + 8 * Math.abs(x))?.at ?? null) : null)
    } else if ('needle' in part.dataset) {
      move(part, needle?.at ?? null, needle ? (Math.atan2(needle.way[1], needle.way[0]) * 180) / Math.PI - 90 : 0)
    } else {
      const text = `${Math.round(heading) % 360}°`
      if (part.textContent !== text) part.textContent = text
      move(part, reading?.at ?? null)
    }
  }
}
