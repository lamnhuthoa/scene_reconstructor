import { ReactNode } from 'react'
import { AlertIcon, CheckIcon, IconType, InfoIcon } from '../icons'
import { CopyButton } from './button'
import { TickRing } from './status'

/** `tint` can hardly be seen on a well, so buttons in one get the brighter surface. */
const ON_WELL = '[--tint:var(--raise)]'

type NoticeTone = 'plain' | 'good' | 'warn' | 'bad'

const NOTICES: Record<NoticeTone, { look: string; sign: string; icon: IconType }> = {
  plain: { look: 'bg-well', sign: 'text-ink-2', icon: InfoIcon },
  good: { look: 'bg-well', sign: 'text-good', icon: CheckIcon },
  warn: { look: 'bg-well', sign: 'text-warn', icon: AlertIcon },
  bad: { look: 'bg-bad-tint', sign: 'text-bad', icon: AlertIcon },
}

/** A short message in the flow of a page. */
export function Notice({
  tone = 'plain',
  title,
  children,
  action,
  icon,
  className = '',
}: {
  tone?: NoticeTone
  title?: ReactNode
  children?: ReactNode
  /** A button or a link under the text. */
  action?: ReactNode
  icon?: IconType
  className?: string
}) {
  const { look, sign, icon: usual } = NOTICES[tone]
  const Icon = icon ?? usual
  return (
    <div role={tone === 'bad' ? 'alert' : undefined} className={`corner flex items-start gap-2.5 p-3 ${ON_WELL} ${look} ${className}`}>
      <Icon className={`h-5 w-5 ${sign}`} />
      <div className="min-w-0 flex-1 space-y-1 break-words">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className="space-y-2 text-ink-2">{children}</div>}
        {action && <div className="flex flex-wrap gap-2 pt-1.5">{action}</div>}
      </div>
    </div>
  )
}

/** Something went wrong. Read out at once. */
export function ErrorNote({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <Notice tone="bad" action={action}>
      <div className="text-ink">{children}</div>
    </Notice>
  )
}

/** Fills a region that has nothing to show, with the way on. */
export function EmptyState({
  icon: Icon,
  title,
  children,
  actions,
  level = 2,
  alert = false,
  className = '',
}: {
  icon?: IconType
  title: string
  children?: ReactNode
  actions?: ReactNode
  level?: 1 | 2 | 3
  /** Read it out at once, for an error. */
  alert?: boolean
  className?: string
}) {
  const Heading = `h${level}` as const
  return (
    <div className={`flex flex-1 flex-col items-center justify-center px-pad py-10 lg:py-6 ${className}`}>
      <div role={alert ? 'alert' : undefined} className="flex w-full max-w-md flex-col items-center text-center">
        {Icon && <Icon strokeWidth={1.3} className={`mb-3 h-10 w-10 ${alert ? 'text-bad' : 'text-ink-3'}`} />}
        <Heading className="text-name">{title}</Heading>
        {children && <div className="mt-1.5 w-full space-y-2 break-words text-ink-2">{children}</div>}
        {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
      </div>
    </div>
  )
}

/** While something loads. Give it a label that says what. */
export function Loading({ label, className = '' }: { label: string; className?: string }) {
  return (
    <div role="status" className={`flex flex-1 flex-col items-center justify-center gap-3 px-pad py-16 text-ink-2 ${className}`}>
      <TickRing className="h-8 w-8" />
      <p className="text-center">{label}</p>
    </div>
  )
}

/** Commands or a file, with a button that copies them. */
export function CodeBlock({
  code,
  label,
  copy = true,
  wrap = false,
  className = '',
}: {
  code: string
  /** What it is, for example "Start command". Shown above it. */
  label?: string
  copy?: boolean
  /** Break long lines instead of scrolling. */
  wrap?: boolean
  className?: string
}) {
  return (
    <figure className={`corner flex min-w-0 flex-col overflow-hidden bg-well ${ON_WELL} ${className}`}>
      {(label || copy) && (
        <figcaption className="flex items-center justify-between gap-3 pl-3 pr-1 pt-1 text-meta font-medium text-ink-2">
          <span className="min-w-0 truncate">{label}</span>
          {copy && <CopyButton text={code} variant="word" />}
        </figcaption>
      )}
      <pre
        tabIndex={0}
        aria-label={label}
        className={`min-h-0 flex-1 overflow-auto px-3 pb-3 font-sans text-meta leading-5 focus-visible:-outline-offset-4 ${
          label || copy ? 'pt-1' : 'pt-3'
        } ${wrap ? 'whitespace-pre-wrap break-words' : ''}`}
      >
        <code className="font-sans">{code}</code>
      </pre>
    </figure>
  )
}
