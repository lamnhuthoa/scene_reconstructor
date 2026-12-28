import { ReactNode } from 'react'
import { buildSteps, STATUS_WORDS, stepText } from '../../lib/status'
import { JobStatus } from '../../types'
import { AlertIcon, CheckIcon, ClockIcon, IconProps, IconType, StopIcon } from '../icons'

const MARKS = Array.from({ length: 12 }, (_, index) => index)

/** Twelve marks in the colour of the text, every third one longer. Turns, except with reduced motion. */
export function TickRing({ className = 'h-5 w-5', still = false, ...props }: IconProps & { still?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
      {...props}
    >
      <g className={still ? undefined : 'turning'}>
        {MARKS.map((mark) => (
          <path
            key={mark}
            d={mark % 3 ? 'M12 2.2v2.2' : 'M12 2.2v4.2'}
            strokeWidth={mark % 3 ? 1.9 : 2.3}
            transform={`rotate(${mark * 30} 12 12)`}
          />
        ))}
      </g>
    </svg>
  )
}

/** Something is being built now: a tiny turntable in coral. Always put words next to it. */
export function BuildSign({ className = 'h-5 w-5', still }: { className?: string; still?: boolean }) {
  return <TickRing className={`text-now ${className}`} still={still} />
}

export type Tone = 'good' | 'live' | 'warn' | 'bad' | 'plain'

const TONES: Record<Tone, { text: string; sign: string }> = {
  good: { text: 'text-ink-2', sign: 'text-good' },
  live: { text: 'text-live', sign: '' },
  warn: { text: 'text-warn', sign: '' },
  bad: { text: 'text-bad', sign: '' },
  plain: { text: 'text-ink-2', sign: 'text-ink-3' },
}

const TONE_ICONS: Partial<Record<Tone, IconType>> = { good: CheckIcon, warn: AlertIcon, bad: AlertIcon }

/** A state in one or two words, always with a sign, never by colour alone. */
export function StateTag({
  tone,
  icon,
  children,
  className = '',
}: {
  tone: Tone
  /** Instead of the usual sign for this tone. */
  icon?: IconType
  children: ReactNode
  className?: string
}) {
  const Icon = icon ?? TONE_ICONS[tone]
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-meta font-medium ${TONES[tone].text} ${className}`}
    >
      {tone === 'live' && !icon ? (
        <BuildSign className="h-4 w-4" />
      ) : (
        Icon && <Icon strokeWidth={2} className={`h-4 w-4 ${TONES[tone].sign}`} />
      )}
      {children}
    </span>
  )
}

const STATUS_LOOK: Record<JobStatus, { tone: Tone; icon?: IconType }> = {
  uploaded: { tone: 'plain', icon: ClockIcon },
  posing: { tone: 'live' },
  training: { tone: 'live' },
  ready: { tone: 'good' },
  cancelled: { tone: 'plain', icon: StopIcon },
  failed: { tone: 'bad' },
}

/** The status of a job, with the same sign and word everywhere. */
export function StatusTag({ status, className }: { status: JobStatus; className?: string }) {
  return (
    <StateTag {...STATUS_LOOK[status]} className={className}>
      {STATUS_WORDS[status]}
    </StateTag>
  )
}

/** A small label for a property, for example "Yours" on an engine someone added. */
export function Tag({ children, className = '' }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap bg-tint px-2 text-meta font-medium leading-5 text-ink-2 [border-radius:2px_7px] ${className}`}
    >
      {children}
    </span>
  )
}

const STEP_WORDS = { done: 'done', now: 'now', next: 'not yet' }

/**
 * The steps of a build, in words.
 * - `list`: under each other, with the server's `message` at the current one.
 * - `bar`: next to each other, for a small panel.
 * - `line`: one line of text, "Step 3 of 3, build in 3D".
 */
export function Steps({
  status,
  onePhoto = false,
  layout = 'list',
  message,
  notes = {},
  className = '',
}: {
  status: JobStatus
  onePhoto?: boolean
  layout?: 'list' | 'bar' | 'line'
  message?: ReactNode
  /** One sentence for a step that is done or still to come, by its name. */
  notes?: Record<string, ReactNode>
  className?: string
}) {
  if (layout === 'line') return <p className={`text-meta text-ink-2 ${className}`}>{stepText(status, onePhoto)}</p>

  const steps = buildSteps(status, onePhoto)

  if (layout === 'bar') {
    return (
      <ol aria-label="Steps" className={`flex gap-2 text-meta ${className}`}>
        {steps.map(({ name, state }) => (
          <li
            key={name}
            aria-current={state === 'now' ? 'step' : undefined}
            className={`flex-1 border-t-4 pt-1.5 ${
              { done: 'border-ink text-ink-2', now: 'border-now font-semibold text-ink', next: 'border-line text-ink-2' }[state]
            }`}
          >
            {name}
            <span className="sr-only">, {STEP_WORDS[state]}</span>
          </li>
        ))}
      </ol>
    )
  }

  return (
    <ol aria-label="Steps" className={className}>
      {steps.map(({ name, state }, index) => {
        const note = state === 'now' ? message : notes[name]
        return (
          <li
            key={name}
            aria-current={state === 'now' ? 'step' : undefined}
            className="relative flex gap-3.5 pb-5 last:pb-0"
          >
            {index < steps.length - 1 && (
              <span
                aria-hidden="true"
                className={`absolute bottom-1 left-[13px] top-8 w-0.5 ${state === 'done' ? 'bg-ink' : 'bg-line'}`}
              />
            )}
            {state === 'done' ? (
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-dark text-on-dark">
                <CheckIcon strokeWidth={2.2} className="h-4 w-4" />
              </span>
            ) : state === 'now' ? (
              <BuildSign className="h-7 w-7" />
            ) : (
              <span className="h-7 w-7 shrink-0 rounded-full border-2 border-strong" />
            )}
            <div className="min-w-0 pt-1">
              <p className={state === 'next' ? 'text-ink-2' : 'font-semibold'}>
                {name}
                <span className="sr-only">, {STEP_WORDS[state]}</span>
              </p>
              {note && <p className="mt-0.5 break-words text-ink-2">{note}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
