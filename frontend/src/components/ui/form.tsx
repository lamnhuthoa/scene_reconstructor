import {
  InputHTMLAttributes,
  KeyboardEvent,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
  useId,
  useRef,
} from 'react'
import { AlertIcon, CheckIcon, CloseIcon, DownIcon, IconType, SearchIcon } from '../icons'

export interface Choice<T extends string> {
  value: T
  label: string
  /** A number after the word, for example how many scenes have this status. */
  count?: number
  icon?: IconType
  disabled?: boolean
  /** Shown as a tip, for example why it is disabled. */
  title?: string
}

interface SegmentedProps<T extends string> {
  /** What is being chosen. Read out before the options. */
  label: string
  options: Choice<T>[]
  value: T
  onChange: (value: T) => void
  /** `tabs` when each option shows other content in the same place. */
  as?: 'radio' | 'tabs'
  /** With `tabs`: the id of the region that changes. */
  controls?: string
  /** `content` shares the room by the length of the words, for many options with counts. */
  fit?: 'equal' | 'content'
  disabled?: boolean
  className?: string
}

/** Equal cells. One grows only when its word would not fit. */
const EQUAL = 'grid auto-cols-[minmax(max-content,1fr)] grid-flow-col'
/** Narrower on phones, so that five words with counts fit in 360 px. They wrap only at 400% zoom. */
const CONTENT = 'flex flex-wrap [&>*]:flex-auto'
const CELL =
  'corner flex h-11 w-full items-center justify-center whitespace-nowrap leading-none transition-colors lg:h-10'
const CHOSEN = 'bg-dark font-semibold text-on-dark'
const OPEN = 'font-medium text-ink-2'

function Words({ option, chosen }: { option: Choice<string>; chosen: boolean }) {
  const Icon = option.icon
  return (
    <>
      {Icon && <Icon className="h-[18px] w-[18px]" />}
      {/* The bold word keeps its room, so that nothing moves when it is chosen. */}
      <span
        data-label={option.label}
        className="after:block after:h-0 after:overflow-hidden after:font-semibold after:content-[attr(data-label)] after:invisible"
      >
        {option.label}
      </span>
      {option.count !== undefined && <span className={`font-normal ${chosen ? '' : 'text-ink-3'}`}>{option.count}</span>}
    </>
  )
}

/**
 * Two to five words in one row, and the chosen one is inked in. It never wraps or scrolls, so
 * keep the words short.
 */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  as = 'radio',
  controls,
  fit = 'equal',
  disabled = false,
  className = '',
}: SegmentedProps<T>) {
  const name = useId()
  const row = useRef<HTMLDivElement>(null)
  const look = `${fit === 'equal' ? `${EQUAL} text-base` : `${CONTENT} text-meta sm:text-base`} ${className}`
  const cell = `${CELL} ${fit === 'equal' ? 'gap-1.5 px-2' : 'gap-1 px-1.5 sm:gap-1.5 sm:px-2'}`

  if (as === 'tabs') {
    const enabled = options.filter((option) => !option.disabled)
    const move = (event: KeyboardEvent) => {
      const index = enabled.findIndex((option) => option.value === value)
      const next = {
        ArrowRight: enabled[(index + 1) % enabled.length],
        ArrowLeft: enabled[(index - 1 + enabled.length) % enabled.length],
        Home: enabled[0],
        End: enabled[enabled.length - 1],
      }[event.key]
      if (!next) return
      event.preventDefault()
      onChange(next.value)
      row.current?.querySelector<HTMLElement>(`[data-value="${next.value}"]`)?.focus()
    }
    return (
      <div ref={row} role="tablist" aria-label={label} onKeyDown={move} className={look}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="tab"
            data-value={option.value}
            aria-selected={option.value === value}
            aria-controls={controls}
            tabIndex={option.value === value ? 0 : -1}
            disabled={disabled || option.disabled}
            title={option.title}
            onClick={() => onChange(option.value)}
            className={`${cell} disabled:cursor-not-allowed disabled:opacity-50 ${
              option.value === value ? CHOSEN : `${OPEN} enabled:hover:bg-tint enabled:hover:text-ink`
            }`}
          >
            <Words option={option} chosen={option.value === value} />
          </button>
        ))}
      </div>
    )
  }

  return (
    <div role="radiogroup" aria-label={label} className={look}>
      {options.map((option) => {
        const chosen = option.value === value
        const off = disabled || option.disabled
        return (
          <label
            key={option.value}
            title={option.title}
            className={`relative ${off ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={chosen}
              disabled={off}
              onChange={() => onChange(option.value)}
              className="peer absolute inset-0 h-full w-full cursor-[inherit] opacity-0"
            />
            <span
              className={`${cell} pointer-events-none peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
                chosen ? CHOSEN : `${OPEN} peer-enabled:peer-hover:bg-tint peer-enabled:peer-hover:text-ink`
              }`}
            >
              <Words option={option} chosen={chosen} />
            </span>
          </label>
        )
      })}
    </div>
  )
}

export interface Option<T extends string> {
  value: T
  title: ReactNode
  description?: ReactNode
  /** Something else about it that may hold links, for example a licence. */
  extra?: ReactNode
  disabled?: boolean
}

/** Options under each other, each with a full description. The chosen row is inked in. For a sheet or a dialog. */
export function OptionList<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: Option<T>[]
  value: T | undefined
  onChange: (value: T) => void
}) {
  const id = useId()
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-col">
      {options.map((option, index) => {
        const chosen = option.value === value
        return (
          <div
            key={option.value}
            className={`relative flex gap-3 border-t px-pad py-3 transition-colors first:border-t-0 ${
              chosen ? 'inked' : option.disabled ? '' : 'hover:bg-tint'
            } has-[input:focus-visible]:outline has-[input:focus-visible]:outline-2 has-[input:focus-visible]:-outline-offset-4 has-[input:focus-visible]:outline-ink`}
          >
            <input
              type="radio"
              id={`${id}${index}`}
              name={id}
              value={option.value}
              checked={chosen}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              aria-describedby={`${id}${index}d`}
              className="sr-only"
            />
            <div className="min-w-0 flex-1">
              <label
                htmlFor={`${id}${index}`}
                className={`flex min-h-6 flex-wrap items-center gap-x-2 font-semibold after:absolute after:inset-0 after:content-[''] ${
                  option.disabled ? 'cursor-not-allowed text-ink-2' : 'cursor-pointer'
                }`}
              >
                {option.title}
              </label>
              <div id={`${id}${index}d`} className="text-meta text-ink-2">
                {option.description && <p>{option.description}</p>}
                {/* Above the area of the label, so that links in it work. */}
                {option.extra && <div className="mt-1 [&_a]:relative [&_a]:z-10">{option.extra}</div>}
              </div>
            </div>
            <CheckIcon strokeWidth={2.2} className={`mt-0.5 h-5 w-5 ${chosen ? '' : 'invisible'}`} />
          </div>
        )
      })}
    </div>
  )
}

/** A filled well without a line. Where a field stands on a well itself, give it `!bg-raise`. */
const CONTROL =
  'corner w-full bg-well px-3 text-ink transition-colors enabled:hover:bg-tint disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:bg-bad-tint'

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={`${CONTROL} h-11 lg:h-9 ${className}`} {...props} />
}

export function TextArea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={`${CONTROL} block min-h-20 resize-y py-2 ${className}`} {...props} />
}

export function Select({ className = '', children, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <span className={`relative block ${className}`}>
      <select className={`${CONTROL} h-11 appearance-none pr-10 lg:h-9`} {...props}>
        {children}
      </select>
      <DownIcon className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-2" />
    </span>
  )
}

/** A checkbox with its text. The empty text before it puts it on the baseline of a heading. */
export function Check({
  children,
  className = '',
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { children: ReactNode }) {
  return (
    <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 lg:min-h-8 ${className}`}>
      <span aria-hidden="true" className="-mr-2">
        {'\u200b'}
      </span>
      <span className="relative grid shrink-0 place-items-center">
        <input
          type="checkbox"
          className="peer h-5 w-5 appearance-none bg-tint-2 transition-colors [border-radius:2px_7px] checked:bg-dark disabled:opacity-50"
          {...props}
        />
        <CheckIcon strokeWidth={2.4} className="pointer-events-none absolute h-3.5 w-3.5 text-on-dark opacity-0 peer-checked:opacity-100" />
      </span>
      {children}
    </label>
  )
}

interface ControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

/**
 * A control with its label, a hint and an error. Spread what it gives you on the control:
 * `<Field label="Port">{(props) => <Input {...props} />}</Field>`
 */
export function Field({
  label,
  hint,
  error,
  action,
  children,
  className = '',
}: {
  label: ReactNode
  hint?: ReactNode
  /** Replaces the hint, and marks the control. */
  error?: ReactNode
  /** Beside the label, for example a link. */
  action?: ReactNode
  children: (props: ControlProps) => ReactNode
  className?: string
}) {
  const id = useId()
  const note = error || hint
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="font-medium">
          {label}
        </label>
        {action && <span className="text-meta text-ink-2">{action}</span>}
      </div>
      {children({ id, 'aria-describedby': note ? `${id}n` : undefined, 'aria-invalid': error ? true : undefined })}
      <p
        id={`${id}n`}
        role={error ? 'alert' : undefined}
        className={`text-meta empty:hidden ${error ? 'flex items-start gap-1.5 text-bad' : 'text-ink-2'}`}
      >
        {error && <AlertIcon strokeWidth={2} className="mt-px h-4 w-4" />}
        {error ? <span className="min-w-0">{error}</span> : hint}
      </p>
    </div>
  )
}

/** A search box with a button that clears it. */
export function SearchField({
  label,
  value,
  onChange,
  placeholder = label,
  className = '',
}: {
  label: string
  value: string
  onChange: (value: string) => void
  placeholder?: string
  className?: string
}) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <div className={`relative ${className}`}>
      <SearchIcon className="pointer-events-none absolute left-2.5 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-2" />
      <input
        ref={input}
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className={`${CONTROL} h-11 pl-9 pr-11 lg:h-10`}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear the search"
          onClick={() => {
            onChange('')
            input.current?.focus()
          }}
          className="corner absolute right-0 top-0 grid h-full w-11 place-items-center text-ink-2 hover:text-ink focus-visible:-outline-offset-4"
        >
          <CloseIcon className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
