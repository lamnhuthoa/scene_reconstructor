import { ButtonHTMLAttributes, ComponentType, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { JobStatus } from '../types'
import { AlertIcon } from './icons'

type Variant = 'primary' | 'secondary' | 'danger'

const BASE =
  'inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border px-5 py-2 text-center text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50'

const VARIANTS: Record<Variant, string> = {
  primary: 'border-jade bg-jade text-white enabled:hover:bg-jade-dark',
  secondary: 'border-line bg-white text-ink enabled:hover:border-jade',
  danger: 'border-red-200 bg-white text-red-700 enabled:hover:border-red-400',
}

const LINK_HOVER: Record<Variant, string> = {
  primary: 'hover:bg-jade-dark',
  secondary: 'hover:border-jade',
  danger: 'hover:border-red-400',
}

export function buttonClass(variant: Variant = 'secondary') {
  return `${BASE} ${VARIANTS[variant]} ${LINK_HOVER[variant]}`
}

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
}

export function Button({ variant = 'secondary', className = '', ...props }: ButtonProps) {
  return (
    <button type="button" className={`${BASE} ${VARIANTS[variant]} ${className}`} {...props} />
  )
}

export function ButtonLink({
  to,
  variant = 'secondary',
  children,
}: {
  to: string
  variant?: Variant
  children: ReactNode
}) {
  return (
    <Link to={to} className={buttonClass(variant)}>
      {children}
    </Link>
  )
}

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return (
    <section className={`rounded-xl border border-line bg-white p-5 sm:p-6 ${className}`}>
      {children}
    </section>
  )
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="mx-auto mb-8 max-w-2xl text-center">
      <h1 className="text-2xl font-semibold sm:text-3xl">{title}</h1>
      {children && <p className="mt-3 text-ink-soft">{children}</p>}
    </header>
  )
}

export function Spinner({ className = 'h-8 w-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 animate-spin ${className}`}>
      <circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="2.5" opacity="0.2" />
      <path d="M12 2.5a9.5 9.5 0 0 1 9.5 9.5" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

export function Loading({ label }: { label: string }) {
  return (
    <div role="status" className="flex flex-col items-center gap-4 py-24 text-ink-soft">
      <Spinner className="h-8 w-8 text-jade" />
      <p>{label}</p>
    </div>
  )
}

/** One centred message with the actions that lead out of it. */
export function Message({
  icon: Icon,
  title,
  children,
  actions,
  tone = 'calm',
}: {
  icon: ComponentType<{ className?: string }>
  title: string
  children?: ReactNode
  actions?: ReactNode
  tone?: 'calm' | 'error'
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : undefined}
      className="mx-auto flex max-w-xl flex-col items-center rounded-xl border border-line bg-white px-6 py-10 text-center"
    >
      <span
        className={`flex h-14 w-14 items-center justify-center rounded-full ${
          tone === 'error' ? 'bg-red-50 text-red-700' : 'bg-jade-tint text-jade'
        }`}
      >
        <Icon className="h-7 w-7" />
      </span>
      <h2 className="mt-5 text-lg font-semibold">{title}</h2>
      {children && (
        <div className="mt-2 max-w-md space-y-2 break-words text-ink-soft">{children}</div>
      )}
      {actions && <div className="mt-6 flex flex-wrap justify-center gap-3">{actions}</div>}
    </div>
  )
}

export function ErrorNote({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-800"
    >
      <AlertIcon className="h-5 w-5" />
      <div className="min-w-0 break-words">{children}</div>
    </div>
  )
}

const STATUS: Record<JobStatus, { label: string; className: string }> = {
  uploaded: { label: 'Waiting', className: 'bg-slate-100 text-slate-700' },
  posing: { label: 'Finding cameras', className: 'bg-sky-50 text-sky-800' },
  training: { label: 'Training', className: 'bg-amber-50 text-amber-800' },
  cancelled: { label: 'Cancelled', className: 'bg-slate-100 text-slate-700' },
  ready: { label: 'Ready', className: 'bg-jade-tint text-jade-dark' },
  failed: { label: 'Failed', className: 'bg-red-50 text-red-800' },
}

export function statusLabel(status: JobStatus) {
  return STATUS[status].label
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return (
    <span
      className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${STATUS[status].className}`}
    >
      {STATUS[status].label}
    </span>
  )
}
