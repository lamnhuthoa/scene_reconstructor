import { ReactNode } from 'react'
import { JobStatus } from '../../types'
import { STATUS_WORDS } from '../../lib/status'
import { IconType } from '../icons'
import { usePage } from '../shell/page'
import { EmptyState } from './notes'
import { StatusTag, TickRing } from './status'

// Parts from before the redesign. Delete each one with the last page that uses it.

export function Card({ className = '', children }: { className?: string; children: ReactNode }) {
  return <section className={`bg-panel p-5 sm:p-6 ${className}`}>{children}</section>
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  usePage({ title })
  return children ? <p className="mb-6 max-w-2xl text-ink-2">{children}</p> : null
}

export function Spinner({ className = 'h-8 w-8' }: { className?: string }) {
  return <TickRing className={className} />
}

export function Message({
  icon,
  title,
  children,
  actions,
  tone = 'calm',
}: {
  icon: IconType
  title: string
  children?: ReactNode
  actions?: ReactNode
  tone?: 'calm' | 'error'
}) {
  return (
    <EmptyState icon={icon} title={title} actions={actions} alert={tone === 'error'}>
      {children}
    </EmptyState>
  )
}

export function statusLabel(status: JobStatus) {
  return STATUS_WORDS[status]
}

export function StatusBadge({ status }: { status: JobStatus }) {
  return <StatusTag status={status} />
}
