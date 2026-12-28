import { CSSProperties, ReactNode, useLayoutEffect, useRef } from 'react'
import { RING_REACH, shadowOf } from '../../lib/framing'
import {
  circlePath,
  drawnFloor,
  Floor,
  LONG_MARK,
  markLine,
  markPlate,
  onRing,
  placeFloor,
  Point,
  project,
  signedTurn,
  SMALL_MARK,
  Standing,
} from '../../lib/turntable'
import { Needle, NUMBERS } from './Dial'
import './stage.css'

/** The first view of the demo scene, as the viewer draws it. */
export const PAGODA: Standing = {
  url: `${import.meta.env.BASE_URL}demo-scene/pagoda.webp`,
  width: 960,
  height: 618,
  floor: [503.787, -161.772, 473.766, 0, 25.084, 400.756, 0, -0.34146, 1],
  foot: { x: 0, z: 0, reach: 0.75 },
}

/** The camera for a stage without a picture that has its own: a long lens, a little above the floor. */
const DRAWN = placeFloor(drawnFloor(1.7, 5.4), 100)
/** A photo stands in the middle of the ring. Its widest and highest size, in ring radii. */
const PRINT = { width: 1.4, height: 1.02 }
/** The whole ring gets dark and bright again in this time, in seconds. */
const WAVE = 4.8
/** Bright places on the ring at one time. More than one, so that it never looks like a share. */
const CRESTS = 3
/** Puts a mark into the wave. */
const inWave = (degrees: number): CSSProperties => ({
  animationDelay: `${(-(((degrees * CRESTS) / 360) % 1) * WAVE).toFixed(3)}s`,
  animationDuration: `${WAVE}s`,
})
const PLATE: Point = [1, 1.08]

interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

export interface TurntableProps {
  /** A picture without background, for example from `useSnapshot`. */
  picture?: Standing | null
  /** A photo. It stands on the ring as a print with a white frame. */
  photo?: string | null
  /** Describes the picture or the photo. Leave it out when the text beside it does. */
  alt?: string
  /** One mark for each photo of a build, instead of the scale in degrees. */
  marks?: number
  /**
   * `running`: coral runs around the marks of a build. `stopped`: the build failed or was cancelled.
   * `waiting`: something else takes a moment, so the scale swells in its own colours.
   */
  state?: 'still' | 'running' | 'stopped' | 'waiting'
  /** Numbers and needle. Only for the scale in degrees. */
  numbers?: boolean
  /** Free space around the ring and the picture, as CSS padding. */
  room?: string
  /** A few words in the middle of an empty ring. They stand under a ring that is too small for them. */
  label?: ReactNode
  className?: string
  /** Lies above the stage: a name, a button. */
  children?: ReactNode
}

function boxAround(points: (Point | null)[]): Box {
  const found = points.filter((point): point is Point => point !== null)
  const xs = found.map(([x]) => x)
  const ys = found.map(([, y]) => y)
  return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) }
}

/** Around a circle on the floor. */
const ringBox = (floor: Floor, reach: number, { x, z } = { x: 0, z: 0 }) =>
  boxAround(
    Array.from({ length: 72 }, (_, i) => {
      const angle = (i * Math.PI) / 36
      return project(floor, x + reach * Math.sin(angle), z + reach * Math.cos(angle))
    }),
  )

const percent = (value: number) => `${value.toFixed(3)}%`

/** What a ring can stand on: a stage of its own, or a region around it when that has none. */
const FLOOR = '.turntable, .bg-floor'

/** Turns the light of the floor to the ring. `level` is the middle of the ring, as a share of its box. */
function useLight(level: number) {
  const rig = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    let floor = rig.current?.closest<HTMLElement>(FLOOR)
    while (floor && getComputedStyle(floor).backgroundImage === 'none') {
      floor = floor.parentElement?.closest<HTMLElement>(FLOOR)
    }
    const { current } = rig
    if (!floor || !current || !('ResizeObserver' in window)) return
    const { style } = floor
    const observer = new ResizeObserver(() => {
      const [inside, around] = [current.getBoundingClientRect(), floor.getBoundingClientRect()]
      const middle = inside.top + inside.height * level - around.top
      if (around.height) style.setProperty('--light', percent((middle / around.height) * 100))
    })
    observer.observe(floor)
    observer.observe(current)
    return () => {
      observer.disconnect()
      style.removeProperty('--light')
    }
  }, [level])
  return rig
}

/**
 * A turntable that is drawn, not rendered: for pictures, for photos and for builds.
 * It fills the element around it, which needs a height.
 */
export default function Turntable({
  picture,
  photo,
  alt = '',
  marks,
  state = 'still',
  numbers = marks === undefined,
  room,
  label,
  className = '',
  children,
}: TurntableProps) {
  const standing = picture?.floor ? picture : null
  // A picture that is cut off at its edges cannot stand by itself, so it becomes a print.
  const print = standing ? null : (photo ?? picture?.url ?? null)
  const floor = standing?.floor ?? DRAWN
  const [middleX, middleY] = project(floor, 0, 0) ?? [0, 0]
  const radius = (ringBox(floor, 1).right - ringBox(floor, 1).left) / 2

  const subject: Box | null = standing
    ? { left: 0, top: 0, right: standing.width, bottom: standing.height }
    : print
      ? {
          left: middleX - (radius * PRINT.width) / 2,
          top: middleY - radius * PRINT.height,
          right: middleX + (radius * PRINT.width) / 2,
          bottom: middleY,
        }
      : null
  const ring = ringBox(floor, RING_REACH)
  const box: Box = {
    left: Math.min(ring.left, subject?.left ?? ring.left),
    top: Math.min(ring.top, subject?.top ?? ring.top),
    right: Math.max(ring.right, subject?.right ?? ring.right),
    bottom: Math.max(ring.bottom, subject?.bottom ?? ring.bottom),
  }
  const width = box.right - box.left
  const height = box.bottom - box.top
  const x = (value: number) => ((value - box.left) / width) * 100
  const y = (value: number) => ((value - box.top) / height) * 100
  const place = ({ left, top, right, bottom }: Box): CSSProperties => ({
    left: percent(x(left)),
    top: percent(y(top)),
    width: percent(x(right) - x(left)),
    height: percent(y(bottom) - y(top)),
  })

  const scale = marks === undefined
  // A print is thin, so its shadow is flat.
  const foot = standing?.foot ?? { x: 0, z: 0, reach: 0.5 }
  const shadow = shadowOf(foot)
  const rig = useLight(y(middleY) / 100)

  return (
    <div className={`turntable ${className}`} data-state={state}>
      <div className="turntable-room" style={{ padding: room ?? (numbers ? '24px 40px 46px' : '24px 28px') }}>
        <div className="turntable-fit">
          <div ref={rig} className="turntable-rig" style={{ '--shape': width / height } as CSSProperties}>
            {subject && (
              <div
                className={`turntable-shadow${standing ? '' : ' is-flat'}`}
                style={{ ...place(ringBox(floor, shadow.reach, foot)), '--core': percent(shadow.dark * 100) } as CSSProperties}
              />
            )}
            <svg
              viewBox={`${box.left} ${box.top} ${width} ${height}`}
              aria-hidden="true"
              className="absolute inset-0 h-full w-full overflow-visible"
            >
              <path className="ring-rim" d={circlePath(floor)} />
              {state === 'waiting' ? <Swell floor={floor} /> : scale ? <Scale floor={floor} /> : <Marks floor={floor} count={marks} />}
            </svg>
            {numbers && (
              <Numbers floor={floor} behind={subject} placeAt={([px, py]) => ({ left: percent(x(px)), top: percent(y(py)) })} />
            )}
            {standing && <img src={standing.url} alt={alt} draggable={false} className="absolute" style={place(subject!)} />}
            {print && (
              <div className="turntable-print" style={place(subject!)}>
                <img src={print} alt={alt} draggable={false} />
              </div>
            )}
            {label && (
              <div className="turntable-label">
                <div>{label}</div>
              </div>
            )}
          </div>
        </div>
      </div>
      {children}
    </div>
  )
}

function Scale({ floor }: { floor: Floor }) {
  const lines = (every: number, length: Point) =>
    Array.from({ length: 360 / every }, (_, i) => markLine(floor, i * every, length)).join('')
  return (
    <>
      <path className="ring-tick" d={lines(5, SMALL_MARK)} />
      <path className="ring-tick is-long" d={lines(30, LONG_MARK)} />
    </>
  )
}

/** The scale in groups, so that a wave can run around it. */
function Swell({ floor }: { floor: Floor }) {
  const group = (every: number, length: Point, className: string) =>
    Array.from({ length: 360 / CRESTS / every }, (_, i) => (
      <path
        key={`${every} ${i}`}
        className={`${className} is-swelling`}
        // Marks at the same place of each crest move together.
        d={Array.from({ length: CRESTS }, (_, crest) => markLine(floor, i * every + (crest * 360) / CRESTS, length)).join('')}
        style={inWave(i * every)}
      />
    ))
  return [...group(5, SMALL_MARK, 'ring-tick'), ...group(30, LONG_MARK, 'ring-tick is-long')]
}

/** One mark for each photo. It says how many there are, and never how far the build is. */
function Marks({ floor, count }: { floor: Floor; count: number }) {
  const step = 360 / Math.max(1, count)
  return Array.from({ length: count }, (_, i) => (
    <path
      key={i}
      className="ring-mark"
      d={markPlate(floor, i * step, PLATE, Math.min(2.6, step * 0.46))}
      style={inWave(i * step)}
    />
  ))
}

function Numbers({
  floor,
  behind,
  placeAt,
}: {
  floor: Floor
  behind: Box | null
  placeAt: (point: Point) => CSSProperties
}) {
  const covers = ([px, py]: Point) =>
    behind !== null && px > behind.left && px < behind.right && py > behind.top && py < behind.bottom
  return (
    <div aria-hidden="true">
      {NUMBERS.map((degrees) => {
        const at = onRing(floor, degrees, RING_REACH)
        const from = onRing(floor, degrees)
        const across = onRing(floor, -degrees, RING_REACH)
        if (!at || !from || !across) return null
        // Both sides show the same numbers, also when the picture leans to one side.
        if (Math.abs(signedTurn(degrees)) > 90 && (covers(at) || covers(across))) return null
        const [px, py] = at
        const length = Math.hypot(px - from[0], py - from[1])
        const [wayX, wayY] = [(px - from[0]) / length, (py - from[1]) / length]
        const gap = degrees === 0 ? 0 : 11 + 8 * Math.abs(wayX)
        return (
          <span
            key={degrees}
            className={degrees === 0 ? 'turntable-reading' : degrees % 90 === 0 ? 'turntable-number' : 'turntable-number is-extra'}
            style={{ ...placeAt(at), marginLeft: wayX * gap, marginTop: wayY * gap }}
          >
            {degrees === 0 && <Needle />}
            {degrees === 0 ? '0°' : degrees}
          </span>
        )
      })}
    </div>
  )
}

/** The demo scene on its turntable. */
export function PagodaStage(props: Omit<TurntableProps, 'picture' | 'photo' | 'marks' | 'state'>) {
  return <Turntable alt="A small pagoda on one stone pillar above a lotus pond" {...props} picture={PAGODA} />
}
