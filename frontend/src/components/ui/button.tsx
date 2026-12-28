import { AnchorHTMLAttributes, ButtonHTMLAttributes, CSSProperties, MouseEvent, ReactNode, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertIcon, CheckIcon, CopyIcon, IconType } from '../icons'
import { TickRing } from './status'

/**
 * No button has a line around it: its surface and its words say what it is.
 * - `key`: the main action, in jade. When it is the main action of the whole screen, use DockedAction.
 * - `dark`: a strong second action.
 * - `tint`: every other action.
 * - `word`: no surface, for actions beside a heading or a count.
 * - `danger`: deletes or stops something.
 */
export type ButtonVariant = 'key' | 'dark' | 'tint' | 'word' | 'danger'
/** `lg` is for the main action. All sizes are at least 44 px high under 1024 px. */
export type ButtonSize = 'sm' | 'md' | 'lg'

const BASE =
  'inline-flex min-h-11 select-none items-center justify-center gap-2 whitespace-nowrap text-center transition-colors disabled:cursor-not-allowed disabled:opacity-50 aria-disabled:cursor-progress'

const SIZES: Record<ButtonSize, string> = {
  sm: 'corner-sm px-3 text-meta leading-none lg:min-h-8',
  md: 'corner px-4 text-base leading-none lg:min-h-9',
  lg: 'corner px-6 text-base leading-none',
}
const WORD_SIZES: Record<ButtonSize, string> = {
  sm: 'corner-sm px-2 text-meta leading-none lg:min-h-8',
  md: 'corner-sm px-2 text-base leading-none lg:min-h-8',
  lg: 'corner px-2 text-base leading-none',
}

const VARIANTS: Record<ButtonVariant, string> = {
  key: 'bg-key font-semibold text-on-key [&:not(:disabled):hover]:bg-key-hi',
  dark: 'bg-dark font-semibold text-on-dark [&:not(:disabled):hover]:bg-dark-hi',
  tint: 'bg-tint font-semibold text-ink [&:not(:disabled):hover]:bg-tint-2',
  word: 'font-[640] text-key [&:not(:disabled):hover]:bg-tint',
  danger: 'bg-bad-tint font-semibold text-bad [&:not(:disabled):hover]:bg-bad-hover',
}

function buttonClass(variant: ButtonVariant = 'tint', size: ButtonSize = variant === 'key' ? 'lg' : 'md') {
  return `${BASE} ${(variant === 'word' ? WORD_SIZES : SIZES)[size]} ${VARIANTS[variant]}`
}

/** Moves a `word` outwards, so that its text and not its hover surface ends on the column line. */
const WORD_EDGE = { start: '-ml-2', end: '-mr-2' }

interface Look {
  variant?: ButtonVariant
  /** `lg` for the key button, `md` for the others. */
  size?: ButtonSize
  /** For a `word` at this end of a row: its text stands on the column line. */
  edge?: 'start' | 'end'
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, Look {
  /** Shows a turning ring and ignores clicks. The button keeps the focus. Say in the text what happens. */
  busy?: boolean
}

export function Button({ variant, size, edge, busy = false, className = '', onClick, children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`${buttonClass(variant, size)} ${edge ? WORD_EDGE[edge] : ''} ${className}`}
      aria-disabled={busy || undefined}
      // Also stops the form of a submit button.
      onClick={busy ? (event) => event.preventDefault() : onClick}
      {...props}
    >
      {busy && <TickRing className="h-4 w-4" />}
      {children}
    </button>
  )
}

type Target = { to: string; href?: never } | { href: string; to?: never }
type LinkProps = Look & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> & Target

/** A link that looks like a button. `to` is a place in this app, `href` is an address or a file. */
export function ButtonLink({ variant, size, edge, className = '', to, href, ...props }: LinkProps) {
  const look = `${buttonClass(variant, size)} ${edge ? WORD_EDGE[edge] : ''} ${className}`
  return to !== undefined ? <Link to={to} className={look} {...props} /> : <a href={href} className={look} {...props} />
}

type TextLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href'> &
  Target & {
    /** Alone at the end of a heading: a word in jade instead of an underlined link. */
    alone?: boolean
  }

const LINK = 'underline decoration-strong underline-offset-[3px] transition-colors hover:text-key hover:decoration-current'

/** `href` opens in a new tab, because it leaves the app. */
export function TextLink({ to, href, alone = false, className = '', ...props }: TextLinkProps) {
  const look = `${alone ? `${buttonClass('word')} ${WORD_EDGE.end}` : LINK} ${className}`
  return to !== undefined ? (
    <Link to={to} className={look} {...props} />
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={look} {...props} />
  )
}

/** Moves the box outwards, so that the icon in it stands on the column line. */
const EDGE = { start: '-ml-3 lg:-ml-2', end: '-mr-3 lg:-mr-2' }

interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** Read out, and shown as a tip. */
  label: string
  icon: IconType
  /** `quiet` has no surface. */
  variant?: 'quiet' | Exclude<ButtonVariant, 'word'>
  /** Put the icon itself on the column line at this side. */
  edge?: 'start' | 'end'
  iconClass?: string
}

export function IconButton({
  label,
  icon: Icon,
  variant = 'quiet',
  edge,
  iconClass = 'h-5 w-5',
  className = '',
  ...props
}: IconButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={`corner grid h-11 w-11 shrink-0 place-items-center transition-colors disabled:cursor-not-allowed disabled:opacity-50 lg:h-9 lg:w-9 ${
        variant === 'quiet' ? 'text-ink [&:not(:disabled):hover]:bg-tint' : VARIANTS[variant]
      } ${edge ? EDGE[edge] : ''} ${className}`}
      {...props}
    >
      <Icon className={iconClass} />
    </button>
  )
}

interface DockedActionProps {
  /** What it does, in two or three words. */
  children: ReactNode
  /** One line under it: what it will work with. */
  facts?: ReactNode
  /**
   * - `cell`: fills its place in the layout of `Work`. Under 1024 px a slab that stays above the bars.
   * - `stage`: in the bottom right corner of the region around it, which must be `relative`. On phones
   *   a slab at the foot of it, so keep 64 px free there.
   * - `slab`: the full width, in the flow of a panel.
   * - `dialog`: for the `action` of a dialog.
   */
  place: 'cell' | 'stage' | 'slab' | 'dialog'
  /** `tint` is for a second one beside the main action. */
  variant?: 'key' | 'dark' | 'tint' | 'danger'
  /** With `cell`: the name of its place in the layout. */
  area?: string
  /** Shows a turning ring and ignores clicks. Say in the text what happens. */
  busy?: boolean
  /** From 0 to 1: a bar under the facts, over the full width. */
  progress?: number
  /** What went wrong, above it and instead of the facts. */
  error?: ReactNode
  /** A button under the error that solves it. */
  help?: ReactNode
  /** Leads to a place in this app. */
  to?: string
  /** Leads out of this app, in a new tab. */
  href?: string
  onClick?: () => void
  /** It opens a dialog that asks something first. */
  asks?: boolean
  disabled?: boolean
  type?: 'button' | 'submit'
}

const DOCKS: Record<DockedActionProps['place'], { around: string; look: string; words: string }> = {
  cell: {
    // The name tells index.css to keep what has the focus above it.
    around: 'dock-cell max-lg:sticky max-lg:bottom-[var(--bottom)] max-lg:z-10 low:static',
    look: 'min-h-16 w-full flex-1 justify-start px-pad py-2.5 text-left lg:min-h-12',
    words: 'text-name',
  },
  stage: {
    around: 'absolute bottom-0 right-0 z-10 max-sm:left-0',
    look: 'min-h-16 w-full justify-center px-pad sm:corner-dock sm:min-h-[var(--action-low)] sm:px-10',
    words: 'text-title',
  },
  slab: {
    around: 'dock-slab w-full',
    look: 'min-h-16 w-full flex-1 justify-start px-pad py-2.5 text-left lg:min-h-[var(--action-low)]',
    words: 'text-name',
  },
  dialog: {
    around: 'max-sm:w-full sm:ml-auto',
    look: 'min-h-16 w-full flex-1 justify-center px-pad sm:corner-dock sm:min-h-14 sm:px-8',
    words: 'text-title',
  },
}

/**
 * The one main action of a screen. It is not a button on a panel but a part of the layout: it
 * reaches the edges of its place, and only a corner that touches nothing is round.
 */
export function DockedAction({
  children,
  facts,
  place,
  variant = 'key',
  area,
  busy = false,
  progress,
  error,
  help,
  to,
  href,
  onClick,
  asks,
  disabled,
  type = 'button',
}: DockedActionProps) {
  const { around, look, words } = DOCKS[place]
  const className = `flex items-center gap-3 transition-colors focus-visible:-outline-offset-4 focus-visible:outline-current disabled:cursor-not-allowed disabled:bg-tint disabled:text-ink-2 aria-disabled:cursor-progress ${VARIANTS[variant]} ${look}`
  const content = (
    <>
      {busy && <TickRing className="h-5 w-5" />}
      <span className={`min-w-0 ${progress !== undefined ? 'flex-1' : ''}`}>
        <span className={`block ${words}`}>{children}</span>
        {facts && !error && <span className="mt-1 block text-base font-normal">{facts}</span>}
        {progress !== undefined && (
          <span className="mt-2 block h-1 bg-[color-mix(in_srgb,currentColor_28%,transparent)]">
            <span
              className="block h-full origin-left bg-current transition-transform duration-200 ease-linear"
              style={{ transform: `scaleX(${progress})` }}
            />
          </span>
        )}
      </span>
    </>
  )
  return (
    <div className={`flex flex-col ${around}`} style={area ? ({ '--area': area } as CSSProperties) : undefined}>
      {error && (
        <div role="alert" className="flex items-start gap-2 break-words bg-bad-tint px-pad py-2.5 [--tint:var(--raise)]">
          <AlertIcon className="h-5 w-5 text-bad" />
          <div className="min-w-0">
            <p>{error}</p>
            {help && <div className="mt-2">{help}</div>}
          </div>
        </div>
      )}
      {to !== undefined ? (
        <Link to={to} className={className}>
          {content}
        </Link>
      ) : href !== undefined ? (
        <a href={href} target="_blank" rel="noreferrer" className={className}>
          {content}
        </a>
      ) : (
        <button
          type={type}
          aria-haspopup={asks ? 'dialog' : undefined}
          disabled={disabled}
          aria-disabled={busy || undefined}
          onClick={busy ? (event) => event.preventDefault() : onClick}
          className={className}
        >
          {content}
        </button>
      )}
    </div>
  )
}

/** Copies a text and says whether that worked. */
export function CopyButton({
  text,
  label = 'Copy',
  variant = 'tint',
  size = 'sm',
  edge,
  className = '',
}: {
  text: string
  label?: string
  className?: string
} & Look) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null)

  useEffect(() => {
    if (!result) return
    const timer = setTimeout(() => setResult(null), 2000)
    return () => clearTimeout(timer)
  }, [result])

  async function copy(event: MouseEvent) {
    event.preventDefault()
    try {
      await navigator.clipboard.writeText(text)
      setResult('copied')
    } catch {
      // No permission, or a page without https.
      setResult('failed')
    }
  }

  return (
    <Button variant={variant} size={size} edge={edge} onClick={(event) => void copy(event)} className={className}>
      {/* A text comes first, so that the button stands on the baseline of a heading beside it. */}
      <span aria-hidden="true" className="-mr-2">
        {'\u200b'}
      </span>
      {result === 'copied' ? <CheckIcon className="h-4 w-4 text-good" /> : <CopyIcon className="h-4 w-4" />}
      <span aria-live="polite">{result === 'copied' ? 'Copied' : result === 'failed' ? 'Not copied' : label}</span>
    </Button>
  )
}
